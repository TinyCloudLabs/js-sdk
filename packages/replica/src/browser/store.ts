/**
 * `IndexedDbReplicaStore`: the browser `ReplicaStore` (TC-19).
 *
 * One IndexedDB database per replica, `tinycloud-replica/<replicaId>`, with
 * three object stores:
 *   meta     — `state` (ReplicaState + lease/writer fence + commit serial)
 *   entries  — keyPath `key`, index `byHash`, value includes `size`
 *   blobs    — keyPath `hash`, value `{bytes: Uint8Array, size}`
 *
 * Commit discipline (the design's one-transaction rule): `applyPage` runs a
 * single `readwrite` transaction over all three stores — fence check, blobs,
 * entries, tombstones, cursor and authority — and resolves on `tx.oncomplete`.
 * The engine fetches and blake3-verifies every byte before that transaction
 * opens, so nothing inside it awaits the network or WebCrypto.
 *
 * Fencing: the worker takes the Web Lock `tinycloud-replica:<replicaId>`
 * before syncing, calls `claimWriterLock` once, then the engine's lease
 * acquire bumps `writerEpoch` and stamps this worker as the writer. Every
 * commit re-checks lease token and writer holder under the same transaction,
 * so a paused or crashed former holder can never commit over the new
 * holder's state.
 */
import { ReplicaError, ReplicaErrorCode, isReplicaError } from "../errors.js";
import { assertFolderPrefix, assertReadable, effectiveAuthority, isInstant } from "../scope.js";
import { parseUcanGrant } from "../grant.js";
import {
  shouldApplyStampedChange,
  type GrantRecord,
  type HlcStamp,
  type LeaseToken,
  type ListOpts,
  type LocalEntry,
  type ReplicaConfig,
  type ReplicaLastError,
  type ReplicaState,
  type ReplicaStatus,
  type ReplicaStore,
  type VerifiedChange,
  type VerifiedPage,
} from "../types.js";
import { compareKeyBytes, idbError, openDatabase, requestAsPromise, transactionDone } from "./idb.js";
import { principalOf } from "../did.js";
import type { ReplicaConsentAnchor, ReplicaGrantPolicy, ReplicaPageAdmission, ReplicaQuotaLedger } from "@tinycloud/sdk-services/kv/replication";
import { clampConsentAnchor, consentDeadlineMs, effectiveGrantExpiry } from "@tinycloud/sdk-services/kv/replication/grantPolicy";

export const DURABILITY = "indexeddb-strict";

const STORE_META = "meta";
const STORE_ENTRIES = "entries";
const STORE_BLOBS = "blobs";
const ALL_STORES: readonly string[] = [STORE_META, STORE_ENTRIES, STORE_BLOBS];

export const DEVICE_DATABASE = "tinycloud-replica-device";

/** The browser device identity: one Ed25519 session key per origin profile. */
export type DeviceIdentity = { jwk: object; did: string };

/** Storage-owned grant policy metadata is returned on open, not stored as a fresh TTL. */
export type GrantPolicyView = {
  anchor: ReplicaConsentAnchor | null;
  consentDeadline: number;
  grants: Record<string, { installedAt: number | undefined; effectiveExpiresAt: number }>;
};

/** The `meta` record: `ReplicaState` plus writer/lease fencing fields. */
type LiveMetaState = ReplicaState & {
  leaseToken: number;
  leaseHolder: string | null;
  leaseExpiresAt: number | null;
  writerEpoch: number;
  writerHolder: string | null;
  /** Monotonic commit counter; broadcast as `committed{serial}`. */
  serial: number;
  /** True while a revocation purge is recorded but unfinished. */
  purgePending: boolean;
  /** Live rows always carry `purged: false`. */
  purged: false;
  /**
   * The caller's epoch persisted by the last completed sync
   * (`completeSync`); absent on rows written before it existed.
   */
  syncedThroughEpoch?: number;
  /** When `completeSync` last committed. */
  syncCompletedAt?: string | null;
};

/**
 * The row a `reset --purge` commit writes: deliberately minimal. A purge
 * erases the replica's *contents* — the config (name, host, space, prefix,
 * retention CID), grant, authority, timestamps and error text are user data
 * and must not survive in the file. `generation` is the fence every older
 * connection checks; `purged` is the marker `open()`/`init` reinitialize
 * past; `writerEpoch` keeps the epoch monotonic for anything still holding
 * a lease token; `purgePending` stays `false` — the erase already committed.
 */
type TombstoneMeta = {
  purged: true;
  generation: number;
  writerEpoch: number;
  purgePending: false;
};

type MetaState = LiveMetaState | TombstoneMeta;

type EntryRecord =
  | { key: string; deleted: true; stamp?: HlcStamp }
  | {
      key: string;
      deleted: false;
      etag: string;
      hash: string;
      metadata: Record<string, string>;
      content: boolean;
      size: number | null;
      stamp?: HlcStamp;
    };

type BlobRecord = { hash: string; bytes: Uint8Array; size: number };

/**
 * Where one replica's rows live. The RC1 layout is a database per replica
 * (`tinycloud-replica/<id>`): `meta` holds one `state` row, `entries` and
 * `blobs` are keyed by key and hash alone. The read-through layout
 * (`@tinycloud/replica/kv-storage`) keeps every partition in one origin
 * database: `meta` is keyed by partition id, `entries` by `[pid, key]`,
 * `blobs` by `[pid, hash]`, and every transaction also spans the origin's
 * control stores so lifecycle and quota checks commit with it.
 */
export type ReplicaStoreLayout = {
  /** The partition id (the RC1 layout uses its replica id). */
  readonly partitionId: string;
  /** Extra stores every read transaction spans (the lifecycle gate). */
  readonly readScope: readonly string[];
  /** Extra stores every write transaction spans (gate, partition index, purge intents, quota ledger). */
  readonly writeScope: readonly string[];
  readonly metaKey: IDBValidKey;
  /** True when `entries`/`blobs` take out-of-line keys (`put(record, key)`); RC1 keys inline. */
  readonly outOfLineKeys: boolean;
  entryKey(key: string): IDBValidKey;
  blobKey(hash: string): IDBValidKey;
  /** The hash a `blobs` primary key names. */
  blobHashOf(key: IDBValidKey): string | undefined;
  /** Every row of this replica in `entries`, `blobs` and their indexes; null = the whole store. */
  readonly range: IDBKeyRange | null;
  /** Fields stamped on every `entries`/`blobs` record (the partition id, for the indexes). */
  readonly tag: Readonly<Record<string, string>>;
  /** The `blobs` index keyed by `[…, size]`, when the layout keeps one (byte accounting). */
  readonly blobSizeIndex: string | null;
};

/** The RC1 layout: one database per replica, inline keys, no control stores. */
export function rc1Layout(replicaId: string): ReplicaStoreLayout {
  return {
    partitionId: replicaId,
    readScope: [],
    writeScope: [],
    metaKey: "state",
    outOfLineKeys: false,
    entryKey: (key) => key,
    blobKey: (hash) => hash,
    blobHashOf: (key) => (typeof key === "string" ? key : undefined),
    range: null,
    tag: {},
    blobSizeIndex: null,
  };
}

/**
 * Seams other layers plug into this store's transactions: the quota ledger
 * (`ReplicaQuotaLedger`) and the lifecycle gate (`ReplicaGateTx.run`), bound
 * to one handle. Every hook runs inside the transaction it is given and may
 * await only IndexedDB requests issued on it — any other await lets it
 * auto-commit.
 */
export type ReplicaStoreHooks = Omit<Partial<ReplicaQuotaLedger<IDBTransaction>>, "admitPage"> & {
  /** RC1's original blob/count admission shape; the origin-wide sealed store uses deltaBytes. */
  admitPage?(tx: IDBTransaction, page: ReplicaPageAdmission): Promise<void>;
  /**
   * Open every transaction through the gate: it opens `stores` plus its
   * control stores in `mode`, asserts the handle's access first, then runs
   * `fn`, aborting the transaction on any rejection. Without it the store
   * opens its own transactions over the layout's scope.
   */
  run?<T>(stores: readonly string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T>): Promise<T>;
  /** In the transaction that creates the replica's state row. */
  indexPartition?(tx: IDBTransaction): Promise<void>;
  /** Present only for the Phase 2, gated, origin-wide database. */
  grantPolicy?: { policy: ReplicaGrantPolicy; firstInstallKey: string; installedAtKey(cid: string): string };
};

export function replicaDatabaseName(replicaId: string): string {
  return `tinycloud-replica/${replicaId}`;
}

function createStores(db: IDBDatabase): void {
  db.createObjectStore(STORE_META);
  const entries = db.createObjectStore(STORE_ENTRIES, { keyPath: "key" });
  entries.createIndex("byHash", "hash", { unique: false });
  db.createObjectStore(STORE_BLOBS, { keyPath: "hash" });
}

/** Remove every `entries`/`blobs` row of the layout's replica, inside `tx`. */
function clearReplicaRows(tx: IDBTransaction, layout: ReplicaStoreLayout): void {
  for (const name of [STORE_ENTRIES, STORE_BLOBS]) {
    const store = tx.objectStore(name);
    if (layout.range === null) store.clear();
    else store.delete(layout.range);
  }
}

/**
 * The replica's blobs as hash → size, read from the size index's keys so no
 * blob bytes load. Layouts without that index report no sizes.
 */
async function blobSizes(tx: IDBTransaction, layout: ReplicaStoreLayout): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  if (layout.blobSizeIndex === null) return sizes;
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const request = tx.objectStore(STORE_BLOBS).index(layout.blobSizeIndex).openKeyCursor(layout.range);
  request.onsuccess = () => {
    const cursor = request.result;
    if (cursor === null) {
      resolve();
      return;
    }
    const hash = layout.blobHashOf(cursor.primaryKey);
    const key = cursor.key;
    const size = Array.isArray(key) ? key[key.length - 1] : undefined;
    if (hash !== undefined && typeof size === "number") sizes.set(hash, size);
    cursor.continue();
  };
  request.onerror = () => reject(request.error);
  await promise;
  return sizes;
}

function sumSizes(sizes: Map<string, number>): number {
  let total = 0;
  for (const size of sizes.values()) total += size;
  return total;
}

/**
 * Erase one replica inside `tx` (which must span `meta`, `entries`, `blobs`):
 * entries and blobs go, and the state row — config, grant, authority,
 * cursor — becomes a contentless tombstone at `generation + 1`, which every
 * handle opened before it refuses with RESET_REQUIRED. Returns the blob
 * bytes removed. No lease: the caller has already fenced writers.
 */
export async function eraseReplicaRows(tx: IDBTransaction, layout: ReplicaStoreLayout): Promise<{ blobBytes: number }> {
  const state = await requestAsPromise<MetaState | undefined>(tx.objectStore(STORE_META).get(layout.metaKey));
  const blobBytes = sumSizes(await blobSizes(tx, layout));
  clearReplicaRows(tx, layout);
  if (state !== undefined && state.purged !== true) {
    const tombstone: TombstoneMeta = {
      purged: true,
      generation: state.generation + 1,
      writerEpoch: state.writerEpoch + 1,
      purgePending: false,
    };
    tx.objectStore(STORE_META).put(tombstone, layout.metaKey);
  }
  return { blobBytes };
}


/**
 * The per-origin device identity lives in its own database because the
 * replicaId (hence the database name) already contains the device DID.
 */
export async function deviceIdentity(getKey: () => Promise<DeviceIdentity> | DeviceIdentity): Promise<DeviceIdentity> {
  let db: IDBDatabase;
  try {
    db = await openDatabase(DEVICE_DATABASE, (creating) => creating.createObjectStore(STORE_META));
  } catch (error) {
    throw idbError(error, "Opening the device store");
  }
  try {
    const stored = await requestAsPromise<DeviceIdentity | undefined>(
      db.transaction(STORE_META).objectStore(STORE_META).get("device"),
    );
    if (stored !== undefined) return stored;
    // Generate the candidate outside the transaction, then make the
    // read-write transaction the sole arbiter of a concurrent first open:
    // re-read, insert only when still absent, return the winner.
    const candidate = await getKey();
    const tx = db.transaction(STORE_META, "readwrite", { durability: "strict" });
    const done = transactionDone(tx);
    const existing = await requestAsPromise<DeviceIdentity | undefined>(tx.objectStore(STORE_META).get("device"));
    if (existing === undefined) tx.objectStore(STORE_META).put(candidate, "device");
    await done;
    return existing ?? candidate;
  } catch (error) {
    throw idbError(error, "Storing the device key");
  } finally {
    db.close();
  }
}
function isHash(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function entryOf(record: EntryRecord): LocalEntry {
  const stamp = record.stamp;
  if (record.deleted) return { key: record.key, deleted: true, ...(stamp === undefined ? {} : { stamp }) };
  return {
    key: record.key,
    deleted: false,
    etag: record.etag,
    hash: record.hash,
    metadata: { ...record.metadata },
    content: record.content,
    ...(stamp === undefined ? {} : { stamp }),
  };
}

export class IndexedDbReplicaStore implements ReplicaStore {
  readonly #db: IDBDatabase;
  readonly #holder: string;
  readonly #now: () => number;
  readonly #layout: ReplicaStoreLayout;
  readonly #hooks: ReplicaStoreHooks;
  /** False when the connection is shared (the origin database): close() leaves it open. */
  readonly #ownsDb: boolean;
  #closed = false;
  /**
   * The generation this connection opened under, read from `meta` at open.
   * A purge commits `purged: true` and bumps `generation`; a reopen's init
   * bumps it again — every later transaction on this store then refuses
   * with RESET_REQUIRED, checked durably inside the transaction itself.
   */
  #generation = 0;

  private constructor(
    db: IDBDatabase,
    options: { holder: string; now: () => number; layout: ReplicaStoreLayout; hooks: ReplicaStoreHooks; ownsDb: boolean },
  ) {
    this.#db = db;
    this.#holder = options.holder;
    this.#now = options.now;
    this.#layout = options.layout;
    this.#hooks = options.hooks;
    this.#ownsDb = options.ownsDb;
  }

  static async open(
    replicaId: string,
    options: { holder: string; now?: () => number },
  ): Promise<IndexedDbReplicaStore> {
    let db: IDBDatabase;
    try {
      db = await openDatabase(replicaDatabaseName(replicaId), createStores);
    } catch (error) {
      if (isReplicaError(error)) throw error;
      throw idbError(error, "Opening the replica");
    }
    const store = new IndexedDbReplicaStore(db, {
      holder: options.holder,
      now: options.now ?? Date.now,
      layout: rc1Layout(replicaId),
      hooks: {},
      ownsDb: true,
    });
    await store.#start({ finishPurge: true });
    return store;
  }

  /**
   * One replica inside an already-open shared database (the origin
   * database of `@tinycloud/replica/kv-storage`). `ownsDb` hands the
   * connection to the store, which then closes it on `close()`. With
   * `inspect` the store never writes: a torn revocation purge is left for
   * the next writable open.
   */
  static async openIn(
    db: IDBDatabase,
    options: {
      holder: string;
      layout: ReplicaStoreLayout;
      hooks?: ReplicaStoreHooks;
      now?: () => number;
      ownsDb?: boolean;
      inspect?: boolean;
    },
  ): Promise<IndexedDbReplicaStore> {
    const store = new IndexedDbReplicaStore(db, {
      holder: options.holder,
      now: options.now ?? Date.now,
      layout: options.layout,
      hooks: options.hooks ?? {},
      ownsDb: options.ownsDb === true,
    });
    await store.#start({ finishPurge: options.inspect !== true });
    return store;
  }

  async #start(options: { finishPurge: boolean }): Promise<void> {
    try {
      // Record the durable generation first — it is the fence every later
      // transaction runs against — then finish a torn revocation purge.
      const state = await this.#transact("readonly", [], "Opening the replica", async (_tx, row) => row, { skipFence: true });
      this.#generation = state?.generation ?? 0;
      if (options.finishPurge) await this.finishPurgeIfPending();
    } catch (error) {
      // Any failure closes an owned connection — an open error never leaks
      // a db. #transact already mapped it (gate refusals keep their code).
      if (this.#ownsDb) this.#db.close();
      throw error;
    }
  }

  /**
   * The fence: the durable `meta` row must match the generation this store
   * opened with. Runs inside every transaction, so an old connection that
   * never saw `versionchange` still refuses — the check is durable, not
   * cached. The tombstone case is fenced here too; `init` (skipFence) and
   * the static open-time read are the only paths that may see it.
   */
  #assertLive(state: MetaState | undefined): void {
    // A tombstone refuses whatever the generation: a connection opened
    // *after* a purge records the marker's own generation, so generation
    // alone cannot fence it — only `init` and the static open-time read may
    // see a tombstone.
    if (state !== undefined && (state.generation !== this.#generation || state.purged === true)) {
      throw new ReplicaError(ReplicaErrorCode.RESET_REQUIRED, "The replica was purged or reopened; open it again to continue.");
    }
  }
  /**
   * Reads the durable CID timestamp and identity anchor inside the caller's
   * guarded transaction. Never uses the current time as a substitute for a
   * missing/corrupt install timestamp: reopening cannot renew a grant.
   */
  async #policyView(tx: IDBTransaction, state: LiveMetaState): Promise<GrantPolicyView | undefined> {
    const binding = this.#hooks.grantPolicy;
    if (binding === undefined) return undefined;
    const device = tx.objectStore("device");
    const stored = await requestAsPromise<{ at: number } | undefined>(device.get(binding.firstInstallKey));
    const now = this.#now();
    const anchor = clampConsentAnchor(binding.policy.consentAnchor, now)
      ?? (stored === undefined ? null : clampConsentAnchor({ at: stored.at, source: "first_install" }, now));
    const consentDeadline = anchor === null ? Number.NEGATIVE_INFINITY : consentDeadlineMs(anchor);
    const grants: GrantPolicyView["grants"] = {};
    for (const record of [state.grant, state.pendingGrant]) {
      if (record === null || grants[record.cid] !== undefined) continue;
      const installed = await requestAsPromise<{ at: number } | undefined>(device.get(binding.installedAtKey(record.cid)));
      const installedAt = installed?.at;
      grants[record.cid] = {
        installedAt,
        effectiveExpiresAt: effectiveGrantExpiry({
          signedExpiresAt: record.expiresAt === null ? null : record.expiresAt * 1000,
          installedAt: installedAt ?? Number.NEGATIVE_INFINITY,
          grantTtlMs: binding.policy.grantTtlMs,
          consentDeadline,
        }),
      };
    }
    return { anchor, consentDeadline, grants };
  }

  #cappedGrant(record: GrantRecord | null, view: GrantPolicyView | undefined): GrantRecord | null {
    if (record === null || view === undefined) return record;
    const expiry = view.grants[record.cid]?.effectiveExpiresAt;
    return { ...record, expiresAt: expiry !== undefined && Number.isFinite(expiry) ? expiry / 1000 : 0 };
  }

  async #assertServing(tx: IDBTransaction, state: LiveMetaState): Promise<void> {
    const view = await this.#policyView(tx, state);
    if (view === undefined) return;
    const now = this.#now();
    if (!Number.isFinite(view.consentDeadline) || !Number.isFinite(now) || now >= view.consentDeadline) {
      throw new ReplicaError(ReplicaErrorCode.CONSENT_EXPIRED, "The replica consent window ended; local reads are blocked.");
    }
    const grant = this.#cappedGrant(state.grant, view);
    if (grant !== null && (!Number.isFinite(view.grants[grant.cid]?.effectiveExpiresAt) || now >= view.grants[grant.cid]!.effectiveExpiresAt)) {
      throw new ReplicaError(ReplicaErrorCode.GRANT_EXPIRED, "The effective grant expired; local reads are blocked.");
    }
    assertReadable(effectiveAuthority({
      window: state.authority, grant, revoked: state.revoked, retentionRevoked: state.retentionRevoked,
      policy: "whileGrantValid", now,
    }), now);
  }


  /**
   * One transaction over `stores` plus `meta`. With a gate (`hooks.run`) the
   * gate opens it — adding its control stores and asserting the handle's
   * access before anything else; otherwise this store opens it over the
   * layout's scope. Inside, the state row is read and, unless `skipFence`,
   * fenced against this store's generation before `body` runs. `body` may
   * only await IDB requests issued on `tx`. Write transactions use `strict`
   * durability and settle after the commit; any failure aborts them.
   * `skipFence` is for `init` and the open-time reads, which handle the
   * tombstone and generation themselves.
   */
  async #transact<T>(
    mode: IDBTransactionMode,
    stores: readonly string[],
    action: string,
    body: (tx: IDBTransaction, state: MetaState | undefined) => Promise<T>,
    options: { skipFence?: boolean; serving?: boolean } = {},
  ): Promise<T> {
    if (this.#closed) throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica store is closed.");
    // Errors that already carry a contract code (gate refusals, quota) pass through unchanged.
    const mapped = (error: unknown): unknown =>
      typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error : idbError(error, action);
    const data = [...new Set([STORE_META, ...stores])];
    const execute = async (tx: IDBTransaction): Promise<T> => {
      const done = mode === "readwrite" ? transactionDone(tx) : undefined;
      try {
        const state = await requestAsPromise<MetaState | undefined>(tx.objectStore(STORE_META).get(this.#layout.metaKey));
        if (options.skipFence !== true) this.#assertLive(state);
        if (options.serving === true) await this.#assertServing(tx, this.#requireMeta(state));
        const result = await body(tx, state);
        await done;
        return result;
      } catch (error) {
        if (done !== undefined) {
          try {
            tx.abort();
          } catch {
            // already finished
          }
          await done.catch(() => undefined);
        }
        throw mapped(error);
      }
    };
    const run = this.#hooks.run;
    if (run !== undefined) {
      try {
        return await run(data, mode, execute);
      } catch (error) {
        throw mapped(error);
      }
    }
    let tx: IDBTransaction;
    try {
      const scope = [...new Set([...data, ...(mode === "readonly" ? this.#layout.readScope : this.#layout.writeScope)])];
      tx = mode === "readonly" ? this.#db.transaction(scope, mode) : this.#db.transaction(scope, mode, { durability: "strict" });
    } catch (error) {
      throw idbError(error, action);
    }
    return execute(tx);
  }

  /** A fenced read transaction; serving reads assert grant policy before entries or bytes. */
  #readTx<T>(stores: readonly string[], body: (tx: IDBTransaction, state: MetaState | undefined) => Promise<T>, options: { serving?: boolean } = {}): Promise<T> {
    return this.#transact("readonly", options.serving && this.#hooks.grantPolicy ? [...stores, "device"] : stores, "Reading the replica", body, options);
  }

  /** A fenced write transaction (`skipFence` for `init`); `body` receives the already-read state row. */
  #writeTx<T>(
    stores: readonly string[],
    action: string,
    body: (tx: IDBTransaction, state: MetaState | undefined) => Promise<T>,
    options: { skipFence?: boolean } = {},
  ): Promise<T> {
    return this.#transact("readwrite", stores, action, body, options);
  }

  #requireMeta(state: MetaState | undefined): LiveMetaState {
    if (state === undefined) throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, "The replica has not been created.");
    // A `purged` marker with this store's generation still matching is the
    // tombstone case (`#assertLive` covers a generation that moved on):
    // reads, leases and fences all surface RESET_REQUIRED — never resurrect
    // a tombstoned replica. `init` alone can clear it.
    if (state.purged === true) {
      throw new ReplicaError(ReplicaErrorCode.RESET_REQUIRED, "The replica was purged; open it again to continue.");
    }
    return state;
  }


  #putMeta(tx: IDBTransaction, state: MetaState): IDBRequest<IDBValidKey> {
    return tx.objectStore(STORE_META).put(state, this.#layout.metaKey);
  }

  async open(): Promise<(ReplicaState & { grantPolicyView?: GrantPolicyView }) | null> {
    // The generation fence still runs inside the transaction: a purge or a
    // reopen that moved the generation on is RESET_REQUIRED — but the
    // tombstone itself is read rather than fenced, because open()'s null is
    // the not-created signal init needs to reinitialize the database.
    const { state, view } = await this.#transact("readonly", this.#hooks.grantPolicy ? ["device"] : [], "Reading the replica", async (tx, row) => ({
      state: row, view: row !== undefined && row.purged === false ? await this.#policyView(tx, row) : undefined,
    }), { skipFence: true });
    if (state !== undefined && state.generation !== this.#generation) {
      throw new ReplicaError(ReplicaErrorCode.RESET_REQUIRED, "The replica was purged or reopened; open it again to continue.");
    }
    if (state === undefined || state.purged === true) return null;
    assertFolderPrefix(state.config.prefix);
    return {
      config: state.config,
      grant: this.#cappedGrant(state.grant, view),
      pendingGrant: this.#cappedGrant(state.pendingGrant, view),
      ...(view === undefined ? {} : { grantPolicyView: view }),
      nodeDid: state.nodeDid,
      authority: state.authority,
      revoked: state.revoked,
      retentionRevoked: state.retentionRevoked,
      pendingGrantError: state.pendingGrantError,
      cursor: state.cursor,
      ...(state.cursorsByHost !== undefined && Object.keys(state.cursorsByHost).length > 0
        ? { cursorsByHost: { ...state.cursorsByHost } }
        : {}),
      coverage: state.coverage,
      generation: state.generation,
      createdAt: state.createdAt,
      lastSyncAt: state.lastSyncAt,
      lastCompleteAt: state.lastCompleteAt,
      lastError: state.lastError,
      lastReset: state.lastReset,
    };
  }

  async init(c: ReplicaConfig): Promise<void> {
    assertFolderPrefix(c.prefix);
    const generation = await this.#writeTx<number>(
      [STORE_META],
      "Creating the replica",
      async (tx, existing) => {
        if (existing !== undefined) {
          if (existing.purged === true) {
            // A purge marker whose generation this store opened under is a
            // wiped database: reinitialize in place — fresh skeleton, marker
            // cleared, generation bumped past the marker so any stale
            // connection from before the purge stays fenced out.
            if (existing.generation !== this.#generation) {
              throw new ReplicaError(
                ReplicaErrorCode.RESET_REQUIRED,
                "The replica was purged or reopened; open it again to continue.",
              );
            }
            const next = existing.generation + 1;
            await this.#hooks.indexPartition?.(tx);
            this.#putMeta(tx, this.#freshMeta(c, next));
            return next;
          }
          // The marker check is the fence: a generation this store did not
          // open with means a purge or reopen landed under it.
          if (existing.generation !== this.#generation) {
            throw new ReplicaError(
              ReplicaErrorCode.RESET_REQUIRED,
              "The replica was purged or reopened; open it again to continue.",
            );
          }
          // Concurrent first opens race here: an identical stored config is
          // the winner's init — this init is a no-op. A real difference
          // still refuses; the device key is compared by principal so
          // equivalent DID forms agree.
          const e = existing.config;
          const same =
            e.replicaId === c.replicaId &&
            e.name === c.name &&
            e.host === c.host &&
            e.space === c.space &&
            e.prefix === c.prefix &&
            principalOf(e.deviceDid) === principalOf(c.deviceDid) &&
            e.allowSecrets === c.allowSecrets &&
            e.localReadPolicy === c.localReadPolicy &&
            e.retentionGrantCid === c.retentionGrantCid;
          if (same) return existing.generation;
          throw new ReplicaError(ReplicaErrorCode.CONFIG_MISMATCH, `Replica ${c.name} already exists.`);
        }
        await this.#hooks.indexPartition?.(tx);
        this.#putMeta(tx, this.#freshMeta(c, 0));
        return 0;
      },
      { skipFence: true },
    );
    // Adopt the committed generation only after the transaction commits.
    this.#generation = generation;
  }

  /** The initial `meta` row for `init` — fresh or reinitialized in place. */
  #freshMeta(c: ReplicaConfig, generation: number): LiveMetaState {
    return {
      config: c,
      grant: null,
      pendingGrant: null,
      nodeDid: null,
      authority: null,
      revoked: null,
      retentionRevoked: null,
      pendingGrantError: null,
      cursor: null,
      coverage: "empty",
      generation,
      createdAt: new Date(this.#now()).toISOString(),
      lastSyncAt: null,
      lastCompleteAt: null,
      lastError: null,
      lastReset: null,
      leaseToken: 0,
      leaseHolder: null,
      leaseExpiresAt: null,
      writerEpoch: 0,
      writerHolder: null,
      serial: 0,
      purgePending: false,
      purged: false,
    };
  }

  /** Worker-facing (not part of `ReplicaStore`): the retention opt-in. */
  async setRetentionGrant(cid: string | null): Promise<void> {
    await this.#writeTx([STORE_META], "Updating the retention grant", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      if (state.config.retentionGrantCid === cid) return;
      state.config = {
        ...state.config,
        retentionGrantCid: cid,
        localReadPolicy: cid === null ? "whileGrantValid" : "retainAfterExpiry",
      };
      // The attested retainUntil belongs to the previous retain grant: only a
      // fresh sync under the new CID may re-establish it.
      if (state.authority !== null) state.authority = { ...state.authority, retainUntil: null };
      this.#putMeta(tx, state);
    });
  }

  async installGrant(g: GrantRecord): Promise<void> {
    await this.#writeTx(this.#hooks.grantPolicy ? [STORE_META, "device"] : [STORE_META], "Installing the grant", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      const binding = this.#hooks.grantPolicy;
      if (binding !== undefined) {
        const device = tx.objectStore("device");
        const timestampKey = binding.installedAtKey(g.cid);
        const existing = await requestAsPromise<{ at: number } | undefined>(device.get(timestampKey));
        const now = this.#now();
        if (existing === undefined) {
          if (state.grant?.cid === g.cid || state.pendingGrant?.cid === g.cid) {
            throw new ReplicaError(ReplicaErrorCode.GRANT_EXPIRED, "The original install time for this grant is missing.");
          }
          device.put({ at: now }, timestampKey);
        }
        const anchor = await requestAsPromise<{ at: number } | undefined>(device.get(binding.firstInstallKey));
        if (anchor === undefined) device.put({ at: now }, binding.firstInstallKey);
      }
      // The grant installs as pending regardless of issuer: `principal`
      // already partitions this database, and the node judges a pending
      // grant when it first signs a page under it (promotion is CID-bound).
      if (state.grant?.cid === g.cid || state.pendingGrant?.cid === g.cid) return;
      state.pendingGrant = g;
      state.pendingGrantError = null;
      this.#putMeta(tx, state);
    });
  }

  /**
   * Worker-facing, not part of `ReplicaStore`: called once under the Web Lock
   * before the engine syncs or resets. Bumps `writerEpoch` (fencing a paused
   * or crashed former holder's in-flight commits) and clears a foreign lease
   * row — under the lock its holder can only be dead or lockless.
   */
  async claimWriterLock(): Promise<void> {
    await this.#writeTx([STORE_META], "Claiming the writer lock", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      state.writerEpoch += 1;
      state.writerHolder = this.#holder;
      if (state.leaseHolder !== null && state.leaseHolder !== this.#holder) {
        state.leaseHolder = null;
        state.leaseExpiresAt = null;
      }
      this.#putMeta(tx, state);
    });
  }

  /**
   * Take the sync lease. A live lease — foreign or our own — returns null, so
   * a crashed holder's lease is first cleared by {@link claimWriterLock} under
   * the Web Lock. Every acquire bumps `writerEpoch` and stamps the holder:
   * that is the storage fence every later commit re-checks.
   */
  async acquireSyncLease(ttlMs: number): Promise<LeaseToken | null> {
    return this.#writeTx([STORE_META], "Taking the sync lease", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      const now = this.#now();
      if (state.leaseHolder !== null && state.leaseExpiresAt !== null && state.leaseExpiresAt > now) return null;
      state.writerEpoch += 1;
      state.writerHolder = this.#holder;
      state.leaseToken += 1;
      state.leaseHolder = this.#holder;
      state.leaseExpiresAt = now + ttlMs;
      this.#putMeta(tx, state);
      return { token: state.leaseToken, holder: this.#holder };
    });
  }

  /**
   * Inside a write transaction: the replica must not be revoked, the caller's
   * lease must still be held and unexpired, and the writer epoch must match.
   * Revocation is checked first so fenced writes, GC and resets surface
   * GRANT_REVOKED rather than a stale BUSY.
   */
  #checkFence(state: LiveMetaState, t: LeaseToken, options: { allowRevoked?: boolean } = {}): void {
    if (state.revoked !== null && options.allowRevoked !== true) {
      throw new ReplicaError(ReplicaErrorCode.GRANT_REVOKED, `The replica's grant was revoked: ${state.revoked}`);
    }
    if (state.leaseToken !== t.token || state.leaseHolder !== t.holder) {
      throw new ReplicaError(ReplicaErrorCode.BUSY, "Another process took over this replica's sync lease.");
    }
    if (state.leaseExpiresAt === null || state.leaseExpiresAt <= this.#now()) {
      throw new ReplicaError(ReplicaErrorCode.BUSY, "This replica's sync lease expired.");
    }
    if (state.writerHolder !== this.#holder) {
      throw new ReplicaError(ReplicaErrorCode.BUSY, "Another tab took over this replica's writer lock.");
    }
  }

  async renewLease(t: LeaseToken, ttlMs = 120_000): Promise<void> {
    await this.#writeTx([STORE_META], "Renewing the sync lease", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      this.#checkFence(state, t);
      state.leaseExpiresAt = this.#now() + ttlMs;
      this.#putMeta(tx, state);
    });
  }

  async releaseLease(t: LeaseToken): Promise<void> {
    await this.#writeTx([STORE_META], "Releasing the sync lease", async (tx, meta) => {
      const state = meta === undefined ? undefined : this.#requireMeta(meta);
      if (state === undefined || state.leaseToken !== t.token || state.leaseHolder !== t.holder) return;
      state.leaseHolder = null;
      state.leaseExpiresAt = null;
      this.#putMeta(tx, state);
    });
  }

  /** Scan `byHash` once and keep hashes referenced by a live, content-backed entry. */
  async #hashesWithEntries(tx: IDBTransaction, wanted: Set<string> | null): Promise<Set<string>> {
    const found = new Set<string>();
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const request = tx.objectStore(STORE_ENTRIES).index("byHash").openCursor(this.#layout.range);
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor === null) {
        resolve();
        return;
      }
      const record = cursor.value as EntryRecord;
      if (!record.deleted && record.content && (wanted === null || wanted.has(record.hash))) found.add(record.hash);
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
    await promise;
    return found;
  }

  async hasContent(hashes: string[]): Promise<Set<string>> {
    const wanted = new Set(hashes);
    // Even an empty query must run the fence: a tombstoned or stale store
    // refuses every call, including trivial ones.
    return this.#readTx([STORE_ENTRIES], (tx) => this.#hashesWithEntries(tx, wanted));
  }

  async applyPage(t: LeaseToken, p: VerifiedPage): Promise<void> {
    // Blob writes share the commit transaction, so unlike the file store a
    // fenced writer cannot leave orphans: the check below fences the whole
    // commit atomically.
    const layout = this.#layout;
    const freeBytes = (await this.#hooks.freeBytes?.()) ?? null;
    const signedPromotion = this.#hooks.grantPolicy && p.promoteGrant !== null ? parseUcanGrant(p.promoteGrant.bytes) : p.promoteGrant;
    await this.#writeTx(ALL_STORES, "Committing a sync page", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      this.#checkFence(state, t);
      // Malformed node-attested timestamps are a protocol violation: refuse
      // without touching state. RFC 3339 only — the transport enforces this
      // too; the store re-checks it inside the commit transaction.
      if (
        (p.window.notBefore !== null && !isInstant(p.window.notBefore)) ||
        (p.window.expiresAt !== null && !isInstant(p.window.expiresAt))
      ) {
        throw new ReplicaError(
          ReplicaErrorCode.PROTOCOL_ERROR,
          `The node's authority window is not an RFC 3339 instant: ${JSON.stringify(p.window)}.`,
        );
      }
      const nbf = p.window.notBefore === null ? null : Date.parse(p.window.notBefore);
      const exp = p.window.expiresAt === null ? null : Date.parse(p.window.expiresAt);
      // Re-check the window inside the commit transaction, on the injected
      // clock: a page fetched across the expiry instant never commits.
      const now = this.#now();
      if (nbf !== null && now < nbf) {
        throw new ReplicaError(ReplicaErrorCode.GRANT_NOT_YET_VALID, `The grant is not valid before ${p.window.notBefore}; nothing was committed.`);
      }
      if (exp !== null && now >= exp) {
        throw new ReplicaError(ReplicaErrorCode.GRANT_EXPIRED, `The grant expired at ${p.window.expiresAt}; nothing was committed.`);
      }
      const entries = tx.objectStore(STORE_ENTRIES);
      const blobs = tx.objectStore(STORE_BLOBS);

      const previewByKey = new Map<string, EntryRecord | undefined>();
      const readPrevious = async (key: string): Promise<EntryRecord | undefined> => {
        if (previewByKey.has(key)) return previewByKey.get(key);
        const existing = await requestAsPromise<EntryRecord | undefined>(entries.get(layout.entryKey(key)));
        previewByKey.set(key, existing);
        return existing;
      };
      const winningByKey = new Map<string, VerifiedChange>();
      for (const change of p.changes) {
        const previous = await readPrevious(change.key);
        if (!shouldApplyStampedChange(previous, change)) continue;
        winningByKey.set(change.key, change);
        previewByKey.set(
          change.key,
          change.deleted
            ? { key: change.key, deleted: true, ...(change.stamp === undefined ? {} : { stamp: change.stamp }) }
            : {
                key: change.key,
                deleted: false,
                etag: change.etag,
                hash: change.hash,
                metadata: change.metadata,
                content: change.content,
                size: null,
                ...(change.stamp === undefined ? {} : { stamp: change.stamp }),
              },
        );
      }
      const winningChanges = [...winningByKey.values()];
      const winningBlobs = new Map<string, Uint8Array>();
      for (const change of winningChanges) {
        if (change.deleted || !change.content) continue;
        const bytes = p.blobs.get(change.hash);
        if (bytes !== undefined) winningBlobs.set(change.hash, bytes);
      }

      // Resolve every held-blob reference before mutating anything: content
      // reused within one page (same hash, several keys) must find its size
      // without relying on an earlier row's put having landed.
      const sizes = new Map<string, number>();
      for (const change of winningChanges) {
        if (change.deleted || !change.content) continue;
        const bytes = winningBlobs.get(change.hash);
        if (bytes !== undefined) {
          sizes.set(change.hash, bytes.length);
          continue;
        }
        const previous = await requestAsPromise<EntryRecord | undefined>(entries.get(layout.entryKey(change.key)));
        if (previous !== undefined && !previous.deleted && previous.content && previous.hash === change.hash && previous.size !== null) {
          sizes.set(change.hash, previous.size);
          continue;
        }
        const held = await requestAsPromise<BlobRecord | undefined>(blobs.get(layout.blobKey(change.hash)));
        if (held !== undefined) sizes.set(change.hash, held.size);
      }
      for (const change of winningChanges) {
        if (change.deleted || !change.content) continue;
        if (sizes.get(change.hash) === undefined) {
          throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, `No stored content backs ${JSON.stringify(change.key)}.`);
        }
      }

      // Bytes this page adds: a blob already stored under the same key is
      // rewritten in place and counts nothing.
      let blobBytes = 0;
      if (this.#hooks.admitPage !== undefined || this.#hooks.accountCommit !== undefined) {
        for (const [hash, bytes] of winningBlobs) {
          if ((await requestAsPromise(blobs.count(layout.blobKey(hash)))) === 0) blobBytes += bytes.length;
        }
      }
      await this.#hooks.admitPage?.(tx, { partitionId: layout.partitionId, blobBytes, entries: winningChanges.length, freeBytes });

      for (const [hash, bytes] of winningBlobs) {
        const record = { ...layout.tag, hash, bytes, size: bytes.length } satisfies BlobRecord;
        if (layout.outOfLineKeys) blobs.put(record, layout.blobKey(hash));
        else blobs.put(record);
      }
      for (const change of winningChanges) {
        const record: EntryRecord = change.deleted
          ? {
              ...layout.tag,
              key: change.key,
              deleted: true,
              ...(change.stamp === undefined ? {} : { stamp: change.stamp }),
            }
          : {
              ...layout.tag,
              key: change.key,
              deleted: false,
              etag: change.etag,
              hash: change.hash,
              metadata: change.metadata,
              content: change.content,
              size: change.content ? (sizes.get(change.hash) ?? null) : null,
              ...(change.stamp === undefined ? {} : { stamp: change.stamp }),
            };
        if (layout.outOfLineKeys) entries.put(record, layout.entryKey(change.key));
        else entries.put(record);
      }
      await this.#hooks.accountCommit?.(tx, { partitionId: layout.partitionId, deltaBytes: blobBytes });
      state.cursor = p.cursor;
      const nextHostCursors = { ...(state.cursorsByHost ?? {}) };
      if (p.cursor === null) delete nextHostCursors[p.source.nodeDid];
      else nextHostCursors[p.source.nodeDid] = p.cursor;
      state.cursorsByHost = nextHostCursors;
      state.coverage = p.coverage;
      state.serial += 1;
      if (p.authority !== null) {
        state.nodeDid = p.source.nodeDid;
        // The attested retainUntil belongs to the retention grant the request
        // presented: if a setRetentionGrant raced the page, the stored CID no
        // longer matches and retainUntil stays untouched (null after the CID
        // change) instead of reviving the previous grant's window under a
        // new CID.
        const retainUntil =
          state.config.retentionGrantCid === p.retentionGrantCid ? p.authority.retainUntil : state.authority?.retainUntil ?? null;
        state.authority = { ...p.authority, retainUntil };
        state.lastSyncAt = p.at;
        // A node-attested retention under a new retain grant supersedes a
        // learned revocation of the old one.
        if (retainUntil !== null) state.retentionRevoked = null;
      }
      if (p.complete) {
        state.lastCompleteAt = p.at;
        state.lastError = null;
      }
      // Promotion is bound to the grant the node just validated for this
      // page: it becomes active from the record carried on the page. A
      // different grant installed as pending meanwhile stays pending.
      if (signedPromotion !== null) {
        // The engine may have capped its in-memory grant at open. Persist the
        // original signed window, not that handle's policy-specific cap.
        state.grant = state.pendingGrant?.cid === signedPromotion.cid
          ? state.pendingGrant
          : state.grant?.cid === signedPromotion.cid ? state.grant : signedPromotion;
        if (state.pendingGrant?.cid === signedPromotion.cid) {
          state.pendingGrant = null;
          state.pendingGrantError = null;
        }
      }
      this.#putMeta(tx, state);
    });
  }

  /** The serial of the last committed page (the worker broadcasts it). */
  async commitSerial(): Promise<number> {
    const state = await this.#readTx([STORE_META], async (tx, meta) =>
      meta === undefined ? undefined : this.#requireMeta(meta),
    );
    return state?.serial ?? 0;
  }

  async collectGarbage(t: LeaseToken): Promise<number> {
    const layout = this.#layout;
    return this.#writeTx(ALL_STORES, "Collecting unused content", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      this.#checkFence(state, t);
      const keep = await this.#hashesWithEntries(tx, null);
      // Layouts with a size index learn each blob's size from its key alone;
      // the RC1 layout has none and walks the primary keys.
      const sizes =
        layout.blobSizeIndex === null
          ? new Map(
              (await requestAsPromise<IDBValidKey[]>(tx.objectStore(STORE_BLOBS).getAllKeys(layout.range))).flatMap((key) => {
                const hash = layout.blobHashOf(key);
                return hash === undefined ? [] : [[hash, 0] as const];
              }),
            )
          : await blobSizes(tx, layout);
      let removed = 0;
      let bytes = 0;
      for (const [hash, size] of sizes) {
        if (keep.has(hash)) continue;
        tx.objectStore(STORE_BLOBS).delete(layout.blobKey(hash));
        removed += 1;
        bytes += size;
      }
      if (removed > 0) await this.#hooks.accountErase?.(tx, { partitionId: layout.partitionId, bytes });
      return removed;
    });
  }

  /** Clear this replica's entries and blobs inside `tx`, accounting the erased bytes. */
  async #clearRows(tx: IDBTransaction): Promise<void> {
    const bytes = this.#hooks.accountErase === undefined ? 0 : sumSizes(await blobSizes(tx, this.#layout));
    clearReplicaRows(tx, this.#layout);
    await this.#hooks.accountErase?.(tx, { partitionId: this.#layout.partitionId, bytes });
  }

  async reset(t: LeaseToken, reason: string, options?: { keepSource?: boolean }): Promise<void> {
    const generation = await this.#writeTx<number>(ALL_STORES, "Resetting the replica", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      this.#checkFence(state, t);
      await this.#clearRows(tx);
      state.cursor = null;
      delete state.cursorsByHost;
      // An automatic 410 reset keeps the source pin; a manual reset drops it.
      if (options?.keepSource !== true) state.nodeDid = null;
      state.coverage = "empty";
      state.lastSyncAt = null;
      state.lastCompleteAt = null;
      state.lastError = null;
      state.lastReset = { at: new Date(this.#now()).toISOString(), reason };
      // The generation bump fences every *other* connection under it; this
      // connection adopts it once the commit lands.
      state.generation += 1;
      this.#putMeta(tx, state);
      return state.generation;
    });
    this.#generation = generation;
  }


  /**
   * Wipe this replica in place (the worker's `reset --purge`). No file
   * deletion exists: under the caller's Web Lock and live lease `t` (fenced
   * like a commit, revocation allowed) one readwrite transaction clears
   * `entries` and `blobs`, drops authority and the grant state, releases
   * the lease, bumps `writerEpoch`, and stamps the durable `purged` marker
   * at `generation + 1`. From that commit the replica is logically gone:
   * the generation bump fences every older connection (this store's own
   * next call included) with RESET_REQUIRED, and `init` reinitializes the
   * same database in place under a later generation — a wiped database can
   * never bury a replica created after it.
   *
   * `onPurged` fires once after the commit; its errors are swallowed —
   * nothing after the commit may change the purge's result.
   */
  async destroy(t: LeaseToken, options: { onPurged?: () => void } = {}): Promise<void> {
    await this.#writeTx(ALL_STORES, "Removing the replica", async (tx, state) => {
      if (state === undefined) {
        // The database we opened is already gone or was replaced.
        throw new ReplicaError(ReplicaErrorCode.BUSY, "This replica was already removed or replaced.");
      }
      if (state.purged === true) return; // already wiped at this generation
      this.#checkFence(state, t, { allowRevoked: true });
      await this.#eraseContents(tx, state);
      // The tombstone is minimal on purpose: config, grant, authority,
      // timestamps and error text are user data and must not survive the
      // purge. `generation + 1` fences every connection that opened under
      // `n` (this one included) by the durable generation check, and `init`
      // reinitializes in place past it.
      const tombstone: TombstoneMeta = {
        purged: true,
        generation: state.generation + 1,
        writerEpoch: state.writerEpoch,
        purgePending: false,
      };
      this.#putMeta(tx, tombstone);
    });
    try {
      options.onPurged?.();
    } catch {
      // Post-commit notification failures never reject the purge.
    }
  }

  /**
   * The erase shared by `destroy` (purge) and `markRevoked` (learned
   * revocation): entries and blobs cleared, cursor/coverage/timestamps
   * reset, and every outstanding writer fenced — the lease-token bump kills
   * the lease and the epoch bump kills the writer identity, so an in-flight
   * commit, GC or reset aborts before touching a row.
   */
  async #eraseContents(tx: IDBTransaction, state: LiveMetaState): Promise<void> {
    await this.#clearRows(tx);
    state.cursor = null;
    delete state.cursorsByHost;
    state.coverage = "empty";
    state.lastSyncAt = null;
    state.lastCompleteAt = null;
    state.writerEpoch += 1;
    state.writerHolder = null;
    state.leaseToken += 1;
    state.leaseHolder = null;
    state.leaseExpiresAt = null;
  }

  /** Record a learned grant revocation: purge the content and fence every writer. */
  async markRevoked(detail: string): Promise<void> {
    await this.#writeTx(ALL_STORES, "Recording the revocation", async (tx, meta) => {
      if (meta === undefined) {
        // No replica row yet: purge the content anyway so a torn create
        // can't serve bytes whose grant was revoked.
        await this.#clearRows(tx);
        return;
      }
      // A tombstone is fenced like any mutation: the replica is already
      // wiped, nothing further can be recorded.
      const state = this.#requireMeta(meta);
      // The shared erase clears entries/blobs and resets cursor, coverage,
      // sync timestamps, writer epoch and lease — then the durable
      // revocation fields land in the same commit.
      await this.#eraseContents(tx, state);
      state.revoked = detail;
      state.lastError = { at: new Date(this.#now()).toISOString(), code: ReplicaErrorCode.GRANT_REVOKED, message: detail };
      // `purgePending` makes the intent durable so a torn open re-purges on
      // the next open.
      state.purgePending = true;
      this.#putMeta(tx, state);
    });
  }

  /** The node revoked the pending grant: discard it without a purge — the active grant keeps serving. */
  async discardPendingGrant(cid: string, detail: string): Promise<void> {
    await this.#writeTx([STORE_META], "Discarding the revoked pending grant", async (tx, meta) => {
      const state = meta === undefined ? undefined : this.#requireMeta(meta);
      if (state === undefined || state.pendingGrant?.cid !== cid) return;
      state.pendingGrant = null;
      state.pendingGrantError = null;
      state.lastError = {
        at: new Date(this.#now()).toISOString(),
        code: ReplicaErrorCode.GRANT_REVOKED,
        message: `The pending grant ${cid} was revoked and discarded: ${detail}`,
      };
      this.#putMeta(tx, state);
    });
  }

  /** The node refused the pending grant (not a revocation): keep it pending, with the reason. */
  async recordPendingGrantError(cid: string, e: ReplicaLastError): Promise<void> {
    await this.#writeTx([STORE_META], "Recording the pending grant's refusal", async (tx, meta) => {
      const state = meta === undefined ? undefined : this.#requireMeta(meta);
      if (state === undefined || state.pendingGrant?.cid !== cid) return;
      state.pendingGrantError = e;
      this.#putMeta(tx, state);
    });
  }

  /**
   * The node revoked the retention grant `cid`: drop it and its retainUntil,
   * so post-expiry reads raise GRANT_REVOKED. Bound to the configured retain
   * CID — the only CID the sync invocation could have used; a different one
   * installed meanwhile is kept.
   */
  async markRetentionRevoked(cid: string, detail: string): Promise<void> {
    await this.#writeTx([STORE_META], "Recording the retention grant's revocation", async (tx, meta) => {
      const state = meta === undefined ? undefined : this.#requireMeta(meta);
      if (state === undefined) return;
      if (state.config.retentionGrantCid === cid) {
        state.config = { ...state.config, retentionGrantCid: null, localReadPolicy: "whileGrantValid" };
        if (state.authority !== null) state.authority = { ...state.authority, retainUntil: null };
        state.retentionRevoked = detail;
      }
      state.lastError = {
        at: new Date(this.#now()).toISOString(),
        code: ReplicaErrorCode.RETENTION_GRANT_REFUSED,
        message: detail,
      };
      this.#putMeta(tx, state);
    });
  }


  /**
   * Finish a revocation purge whose `purgePending` marker survived a torn
   * open — the clears commit here, atomically. A `purged` marker is *not*
   * pending work: it is the final state of a `reset --purge`, and only
   * `init` consumes it (reinitialize in place at the next generation).
   */
  async finishPurgeIfPending(): Promise<void> {
    await this.#writeTx(
      ALL_STORES,
      "Finishing a revocation purge",
      async (tx, meta) => {
        const state = meta;
        // skipFence covers the two fences inline, generation first: a
        // foreign generation is refused even when the stored row is a
        // tombstone — A opened under G must not sail through a purge that
        // stamped G+1. Only *then* is a same-generation tombstone a no-op.
        if (state !== undefined && state.generation !== this.#generation) {
          throw new ReplicaError(
            ReplicaErrorCode.RESET_REQUIRED,
            "The replica was purged or reopened; open it again to continue.",
          );
        }
        if (state === undefined || state.purged === true) return;
        if (state.purgePending !== true) return;
        await this.#clearRows(tx);
        state.purgePending = false;
        this.#putMeta(tx, state);
      },
      { skipFence: true },
    );
  }

  async recordError(e: ReplicaLastError): Promise<void> {
    await this.#writeTx([STORE_META], "Recording the sync error", async (tx, meta) => {
      const state = meta === undefined ? undefined : this.#requireMeta(meta);
      if (state === undefined) return;
      state.lastError = e;
      this.#putMeta(tx, state);
    });
  }

  /**
   * Finish a sync under its live lease: persist the epoch the caller
   * captured before the sync began (`syncedThroughEpoch`) together with the
   * completion marker, in one transaction. Call it only after the feed's
   * last page, repairs and GC have all committed — a sync that fails
   * earlier never reaches it, so its fence stays where it was.
   */
  async completeSync(t: LeaseToken, syncStartEpoch: number): Promise<void> {
    await this.#writeTx([STORE_META], "Finishing the sync", async (tx, meta) => {
      const state = this.#requireMeta(meta);
      this.#checkFence(state, t);
      state.syncedThroughEpoch = syncStartEpoch;
      state.syncCompletedAt = new Date(this.#now()).toISOString();
      this.#putMeta(tx, state);
    });
  }

  /** The epoch persisted by the last completed sync (0 before the first). */
  async syncFence(): Promise<{ syncedThroughEpoch: number; syncCompletedAt: string | null }> {
    const state = await this.#readTx([], async (_tx, meta) => this.#requireMeta(meta));
    return { syncedThroughEpoch: state.syncedThroughEpoch ?? 0, syncCompletedAt: state.syncCompletedAt ?? null };
  }

  async get(key: string): Promise<LocalEntry | undefined> {
    try {
      return await this.#readTx([STORE_ENTRIES], async (tx) => {
        const record = await requestAsPromise<EntryRecord | undefined>(tx.objectStore(STORE_ENTRIES).get(this.#layout.entryKey(key)));
        return record === undefined ? undefined : entryOf(record);
      }, { serving: true });
    } catch (error) {
      throw idbError(error, "Reading the replica");
    }
  }

  async list(o: ListOpts): Promise<LocalEntry[]> {
    try {
      const records = await this.#readTx([STORE_ENTRIES], (tx) =>
        requestAsPromise<EntryRecord[]>(tx.objectStore(STORE_ENTRIES).getAll(this.#layout.range)),
      { serving: true });
      let rows = records.filter((record) => !record.deleted);
      if (o.prefix !== undefined && o.prefix !== "") rows = rows.filter((record) => record.key.startsWith(o.prefix!));
      if (o.after !== undefined) rows = rows.filter((record) => compareKeyBytes(record.key, o.after!) > 0);
      rows.sort((a, b) => compareKeyBytes(a.key, b.key));
      if (o.limit !== undefined) rows = rows.slice(0, o.limit);
      return rows.map(entryOf);
    } catch (error) {
      throw idbError(error, "Listing the replica");
    }
  }

  async pendingRepairs(limit: number): Promise<Array<Extract<LocalEntry, { deleted: false }>>> {
    try {
      const records = await this.#readTx([STORE_ENTRIES], (tx) =>
        requestAsPromise<EntryRecord[]>(tx.objectStore(STORE_ENTRIES).getAll(this.#layout.range)),
      );
      return records
        .filter((record) => !record.deleted && !record.content)
        .sort((a, b) => compareKeyBytes(a.key, b.key))
        .slice(0, limit)
        .map(entryOf) as Array<Extract<LocalEntry, { deleted: false }>>;
    } catch (error) {
      throw idbError(error, "Reading the replica");
    }
  }

  async readContent(hash: string): Promise<Uint8Array | undefined> {
    try {
      // The fence runs before the hash-shape check: a purged or stale store
      // refuses with RESET_REQUIRED for every call, including trivial ones.
      return await this.#readTx([STORE_BLOBS], async (tx) => {
        if (!isHash(hash)) return undefined;
        const record = await requestAsPromise<BlobRecord | undefined>(tx.objectStore(STORE_BLOBS).get(this.#layout.blobKey(hash)));
        return record?.bytes;
      }, { serving: true });
    } catch (error) {
      throw idbError(error, "Reading replica content");
    }
  }

  async status(now = this.#now()): Promise<ReplicaStatus> {
    let state: MetaState;
    let records: EntryRecord[];
    let view: GrantPolicyView | undefined;
    try {
      ({ state, records, view } = await this.#readTx(this.#hooks.grantPolicy ? [STORE_ENTRIES, "device"] : [STORE_ENTRIES], async (tx, meta) => {
        const s = this.#requireMeta(meta);
        const rs = await requestAsPromise<EntryRecord[]>(tx.objectStore(STORE_ENTRIES).getAll(this.#layout.range));
        return { state: s, records: rs, view: await this.#policyView(tx, s) };
      }));
    } catch (error) {
      throw idbError(error, "Reading the replica");
    }
    let keys = 0;
    let missing = 0;
    let tombstones = 0;
    let bytes = 0;
    for (const record of records) {
      if (record.deleted) {
        tombstones += 1;
      } else {
        keys += 1;
        if (record.content) bytes += record.size ?? 0;
        else missing += 1;
      }
    }
    const { retentionRevoked: _retentionRevoked, ...authority } = effectiveAuthority({
      window: state.authority,
      grant: this.#cappedGrant(state.grant, view),
      revoked: state.revoked,
      retentionRevoked: state.retentionRevoked,
      policy: state.config.localReadPolicy,
      now,
    });
    return {
      name: state.config.name,
      replicaId: state.config.replicaId,
      source: { host: state.config.host, nodeDid: state.nodeDid, space: state.config.space, prefix: state.config.prefix },
      device: {
        did: state.config.deviceDid,
        delegationCid: state.grant?.cid ?? null,
        pendingDelegationCid: state.pendingGrant?.cid ?? null,
        pendingDelegationError: state.pendingGrantError,
      },
      authority: {
        ...authority,
        localReadPolicy: state.config.localReadPolicy,
        retentionGrantCid: state.config.retentionGrantCid,
        revokedDetail: state.revoked,
        retentionRevokedDetail: state.retentionRevoked,
      },
      consistency: "observed",
      coverage: state.coverage,
      purgePending: state.purgePending,
      lastSyncAt: state.lastSyncAt,
      lastCompleteAt: state.lastCompleteAt,
      counts: { keys, contentMissing: missing, tombstones },
      bytes,
      durability: DURABILITY,
      syncing: state.leaseHolder !== null && state.leaseExpiresAt !== null && state.leaseExpiresAt > now,
      lastError: state.lastError,
      lastReset: state.lastReset,
    };
  }

  async close(): Promise<void> {
    this.#closed = true;
    if (this.#ownsDb) this.#db.close();
  }
}
