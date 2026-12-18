import { blake3 } from "@noble/hashes/blake3";
import { bytesToHex } from "@noble/hashes/utils";

import { ReplicaError, ReplicaErrorCode, isReplicaError } from "./errors.js";
import { assertReadable, effectiveAuthority, hashFromEtag, isInstant, kvPrefixCovers } from "./scope.js";
import {
  shouldApplyStampedChange,
  type AuthorityState,
  type AuthorityWindow,
  type Coverage,
  type FetchedContent,
  type GrantRecord,
  type LeaseToken,
  type ListOpts,
  type LocalEntry,
  type ReplicaLastError,
  type ReplicaState,
  type ReplicaStatus,
  type ReplicaStore,
  type ReplicaTransport,
  type SyncPage,
  type VerifiedChange,
} from "./types.js";

/** Metadata every local read carries: the replica reports observed state, never finality. */
export type ReadMeta = {
  consistency: "observed";
  source: { host: string; nodeDid: string | null; space: string; prefix: string };
  asOf: string | null;
  coverage: Coverage;
  /** `expired` while reads continue under a node-attested retention. */
  authority: AuthorityState;
};

export type ReplicaReadResult =
  | { status: "present"; key: string; value: Uint8Array; etag: string; metadata: Record<string, string>; meta: ReadMeta }
  | { status: "content_missing"; key: string; etag: string; metadata: Record<string, string>; meta: ReadMeta }
  | { status: "deleted" | "absent"; key: string; meta: ReadMeta }
  | { status: "coverage_incomplete" | "not_covered"; key: string; meta: ReadMeta };

export type ReplicaListEntry = { key: string; etag: string; metadata: Record<string, string>; content: boolean };

export type ReplicaListResult = { entries: ReplicaListEntry[]; meta: ReadMeta };

export type SyncReport = {
  pages: number;
  changes: number;
  deleted: number;
  fetched: number;
  contentMissing: number;
  repaired: number;
  resets: number;
  coverage: Coverage;
  cursorAdvanced: boolean;
  promotedGrant: boolean;
  blobsCollected: number;
  /** Multi-host only: unstamped changes skipped because the key holds a stamped entry, which wins. */
  skippedUnstamped: number;
};

export type ReplicaOptions = {
  store: ReplicaStore;
  /** One transport for whichever grant the replica syncs under (tests, single-grant hosts). */
  transport?: ReplicaTransport;
  /**
   * A transport that invokes with exactly `grant`. Lets the engine try a
   * pending grant and fall back to the active one if the node refuses it.
   */
  transportFor?: (grant: GrantRecord) => ReplicaTransport;
  now?: () => number;
  leaseTtlMs?: number;
  /**
   * Called after every committed page and repair batch — also those of a sync
   * that later fails. Lets the caller report partial progress immediately.
   */
  onCommit?: () => void;
  /**
   * Multi-host only: called at most once per page whose unstamped changes were skipped because their keys hold a
   * stamped entry (one that is stored, or earlier in the page). The stamped entry wins; the rest of the page applies.
   */
  onSkippedUnstamped?: (skipped: { nodeDid: string; keys: string[] }) => void;
  /**
   * `"eager"` (default) downloads each changed value while syncing. `"lazy"` syncs entry names only:
   * no value is fetched while syncing or repairing, a value not already held is committed without
   * content, and a read of it reports `content_missing`.
   */
  contentFetch?: "eager" | "lazy";
  /**
   * Enable multi-host cursor switching (`cursorsByHost`) and LWW failover instead of
   * raising `SOURCE_CHANGED` when syncing across replicated hosts.
   */
  multiHostFailover?: boolean;
};

const DEFAULT_PAGE_LIMIT = 500;
const DEFAULT_LEASE_TTL_MS = 120_000;
const FETCH_CHUNK = 100;
const REPAIR_BATCH = 100;
/** A value that cannot be verified is fetched for repair at most this many times per `Replica`. */
export const REPAIR_MAX_TRIES = 5;
/**
 * The wait before the next repair fetch of a key after its n-th failure: none
 * after the first (the value usually only moved between the feed page and the
 * fetch), then this base doubling per failure: 1, 2, 4 minutes.
 */
export const REPAIR_BACKOFF_BASE_MS = 60_000;
const RETENTION_REVOKED = new Set(["retention-grant-revoked", "retention-grant-ancestor-revoked"]);
/** Refusals of a pending grant that leave the active grant to serve. */
const PENDING_REFUSALS = new Set<string>([
  ReplicaErrorCode.GRANT_UNAUTHORIZED,
  ReplicaErrorCode.GRANT_EXPIRED,
  ReplicaErrorCode.GRANT_NOT_YET_VALID,
]);

/** `"blake3-" + hex(blake3(bytes))`, the strong ETag the node attests for content. */
export function contentHash(bytes: Uint8Array): string {
  return bytesToHex(blake3(bytes));
}

/** Retry state is per value, not per key: a rewritten key starts afresh. */
function repairId(entry: { key: string; hash: string }): string {
  return `${entry.hash}\u0000${entry.key}`;
}

function sameEtag(a: string, b: string): boolean {
  return a.replace(/^"|"$/g, "") === b.replace(/^"|"$/g, "");
}

function lastErrorOf(error: unknown, at: number): ReplicaLastError {
  return {
    at: new Date(at).toISOString(),
    code: isReplicaError(error) ? error.code : "ERROR",
    message: error instanceof Error ? error.message : String(error),
  };
}

/** One sync attempt under one grant. */
type Attempt = {
  lease: LeaseToken;
  grant: GrantRecord;
  transport: ReplicaTransport;
  /** The pending grant until the first page under it commits (and promotes it). */
  promote: GrantRecord | null;
  signal: AbortSignal | undefined;
};

/**
 * A durable, read-only local replica of one KV prefix. Reads never touch the
 * network; `sync` pulls `tinycloud.kv/sync` pages, verifies every byte
 * against the node-attested ETag, and commits each page with its cursor.
 */
export class Replica {
  readonly #store: ReplicaStore;
  readonly #transportFor: ((grant: GrantRecord) => ReplicaTransport) | undefined;
  readonly #now: () => number;
  readonly #leaseTtlMs: number;
  readonly #onCommit: (() => void) | undefined;
  readonly #onSkippedUnstamped: ReplicaOptions["onSkippedUnstamped"];
  readonly #contentFetch: "eager" | "lazy";
  readonly #multiHostFailover: boolean | undefined;

  /** Failed repair fetches of this session, by key and ETag hash. Never persisted: a new `Replica` retries afresh. */
  readonly #repairTries = new Map<string, { tries: number; nextAttemptAt: number }>();

  constructor(options: ReplicaOptions) {
    this.#store = options.store;
    const transport = options.transport;
    this.#transportFor = options.transportFor ?? (transport === undefined ? undefined : () => transport);
    this.#now = options.now ?? Date.now;
    this.#leaseTtlMs = options.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;
    this.#onCommit = options.onCommit;
    this.#onSkippedUnstamped = options.onSkippedUnstamped;
    this.#contentFetch = options.contentFetch ?? "eager";
    this.#multiHostFailover = options.multiHostFailover;
  }

  async #state(): Promise<ReplicaState> {
    const state = await this.#store.open();
    if (state === null) throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, "The replica has not been created.");
    return state;
  }

  /** Throws unless local reads are allowed now; returns the meta every read reports. */
  #readMeta(state: ReplicaState): ReadMeta {
    const now = this.#now();
    const authority = assertReadable(
      effectiveAuthority({
        window: state.authority,
        grant: state.grant,
        revoked: state.revoked,
        retentionRevoked: state.retentionRevoked,
        policy: state.config.localReadPolicy,
        now,
      }),
      now,
    );
    return {
      consistency: "observed",
      source: { host: state.config.host, nodeDid: state.nodeDid, space: state.config.space, prefix: state.config.prefix },
      asOf: state.lastSyncAt,
      coverage: state.coverage,
      authority,
    };
  }

  /**
   * Authority again, from the store's current state and the clock, once the
   * read has its data: a revocation (and its purge) or an expiry that landed
   * while the read ran wins, and the caller gets the error, not the data.
   */
  async #confirmedMeta(): Promise<ReadMeta> {
    return this.#readMeta(await this.#state());
  }

  async get(key: string, options: { verify?: boolean } = {}): Promise<ReplicaReadResult> {
    const state = await this.#state();
    this.#readMeta(state);
    if (!kvPrefixCovers(state.config.prefix, key)) return { status: "not_covered", key, meta: await this.#confirmedMeta() };
    // Readers take no lock: a sync may replace this entry and collect its old
    // blob between the two reads below. One re-read sees the new entry.
    for (let attempt = 0; ; attempt += 1) {
      const entry = await this.#store.get(key);
      if (entry === undefined) {
        const status = state.coverage === "complete" ? "absent" : "coverage_incomplete";
        return { status, key, meta: await this.#confirmedMeta() };
      }
      if (entry.deleted) return { status: "deleted", key, meta: await this.#confirmedMeta() };
      if (!entry.content) {
        return { status: "content_missing", key, etag: entry.etag, metadata: entry.metadata, meta: await this.#confirmedMeta() };
      }
      const value = await this.#store.readContent(entry.hash);
      const intact = value !== undefined && (options.verify === false || contentHash(value) === entry.hash);
      if (intact) {
        return { status: "present", key, value, etag: entry.etag, metadata: entry.metadata, meta: await this.#confirmedMeta() };
      }
      if (attempt === 0) continue;
      // A purge that ran under this read surfaces as its revocation, not as corruption.
      await this.#confirmedMeta();
      throw new ReplicaError(
        ReplicaErrorCode.INTEGRITY_ERROR,
        value === undefined
          ? `The stored content for ${JSON.stringify(key)} is missing.`
          : `The stored content for ${JSON.stringify(key)} does not match its hash.`,
        { key },
      );
    }
  }

  /** Live keys under `prefix` (a plain string prefix within the replica's scope). */
  async list(options: ListOpts = {}): Promise<ReplicaListResult> {
    const state = await this.#state();
    this.#readMeta(state);
    const scope = state.config.prefix;
    const prefix = options.prefix ?? "";
    if (prefix !== "" && !scope.startsWith(prefix) && !kvPrefixCovers(scope, prefix)) {
      throw new ReplicaError(
        ReplicaErrorCode.NOT_COVERED,
        `${JSON.stringify(prefix)} is outside the replica's prefix ${JSON.stringify(scope)}.`,
      );
    }
    const rows = await this.#store.list(options);
    const entries: ReplicaListEntry[] = [];
    for (const row of rows) {
      if (row.deleted) continue;
      entries.push({ key: row.key, etag: row.etag, metadata: row.metadata, content: row.content });
    }
    return { entries, meta: await this.#confirmedMeta() };
  }

  async status(): Promise<ReplicaStatus> {
    await this.#state();
    return this.#store.status(this.#now());
  }

  /** Clear entries, blobs, cursor and the source pin; keep the configuration and grant. */
  async reset(reason: string): Promise<void> {
    await this.#state();
    const lease = await this.#store.acquireSyncLease(this.#leaseTtlMs);
    if (lease === null) throw new ReplicaError(ReplicaErrorCode.BUSY, "Another process is syncing this replica.");
    try {
      await this.#store.reset(lease, reason);
    } finally {
      await this.#store.releaseLease(lease);
    }
  }

  /**
   * Sync under the pending grant if there is one, else the active grant. If
   * the node refuses a pending grant before anything committed under it, the
   * active grant serves: a revoked pending grant is discarded, any other
   * refusal is recorded on it. A revocation of the grant serving the replica,
   * learned anywhere in the sync, purges the replica before this returns.
   *
   * `signal` cancels between commits: an aborted sync commits nothing past
   * its last complete page. `finish` runs once every feed page, repair batch
   * and the GC have committed, still under the sync lease — a sync that fails
   * or aborts earlier never reaches it.
   */
  async sync(
    options: { limit?: number; signal?: AbortSignal; finish?: (lease: LeaseToken) => Promise<void> } = {},
  ): Promise<SyncReport> {
    const transportFor = this.#transportFor;
    if (transportFor === undefined) throw new Error("Replica.sync needs a transport");
    const initial = await this.#state();
    if (initial.revoked !== null) {
      throw new ReplicaError(ReplicaErrorCode.GRANT_REVOKED, `The replica's grant was revoked: ${initial.revoked}`);
    }
    const candidates = [initial.pendingGrant, initial.grant].filter((grant): grant is GrantRecord => grant !== null);
    if (candidates.length === 0) throw new ReplicaError(ReplicaErrorCode.GRANT_MISSING, "No grant is installed for this replica.");

    const lease = await this.#store.acquireSyncLease(this.#leaseTtlMs);
    if (lease === null) throw new ReplicaError(ReplicaErrorCode.BUSY, "Another process is syncing this replica.");
    try {
      for (const [index, grant] of candidates.entries()) {
        const pending = grant.cid === initial.pendingGrant?.cid;
        const attempt: Attempt = {
          lease,
          grant,
          transport: transportFor(grant),
          promote: pending ? grant : null,
          signal: options.signal,
        };
        try {
          const report = await this.#syncUnder(attempt, options.limit ?? DEFAULT_PAGE_LIMIT);
          if (options.finish !== undefined) {
            options.signal?.throwIfAborted();
            await options.finish(lease);
          }
          return report;
        } catch (error) {
          const canFallBack = pending && attempt.promote !== null && index < candidates.length - 1;
          if (canFallBack && isReplicaError(error, ReplicaErrorCode.GRANT_REVOKED)) {
            await this.#store.discardPendingGrant(grant.cid, error.message);
            continue;
          }
          if (canFallBack && isReplicaError(error) && PENDING_REFUSALS.has(error.code)) {
            await this.#store.recordPendingGrantError(grant.cid, lastErrorOf(error, this.#now()));
            continue;
          }
          throw error;
        }
      }
      throw new Error("unreachable: the last candidate either returns or throws");
    } catch (error) {
      await this.#learn(error);
      throw error;
    } finally {
      await this.#store.releaseLease(lease).catch(() => undefined);
    }
  }

  /** Persist what a failed sync taught us before the error reaches the caller. */
  async #learn(error: unknown): Promise<void> {
    if (isReplicaError(error, ReplicaErrorCode.GRANT_REVOKED)) {
      // Already revoked (the store refused a commit): nothing more to learn.
      if ((await this.#store.open())?.revoked != null) return;
      // Persisted before the error returns: later reads raise GRANT_REVOKED, also after restart.
      await this.#store.markRevoked(error.message);
      return;
    }
    if (isReplicaError(error, ReplicaErrorCode.RETENTION_GRANT_REFUSED)) {
      const cid = error.detail?.retentionGrantCid;
      const reason = error.detail?.reason;
      if (typeof cid === "string" && typeof reason === "string" && RETENTION_REVOKED.has(reason)) {
        // Bound to the grant the refused request presented: a replacement installed meanwhile stays.
        await this.#store.markRetentionRevoked(cid, error.message);
        return;
      }
    }
    await this.#store.recordError(lastErrorOf(error, this.#now())).catch(() => undefined);
  }

  /** The effective window for `grant` under `window`; throws unless it holds now (no retention for syncing). */
  #syncWindow(window: AuthorityWindow | null, grant: GrantRecord): { notBefore: string | null; expiresAt: string | null } {
    const now = this.#now();
    const authority = effectiveAuthority({ window, grant, revoked: null, policy: "whileGrantValid", now });
    if (authority.state !== "valid") assertReadable({ ...authority, retainUntil: null }, now);
    return { notBefore: authority.notBefore, expiresAt: authority.expiresAt };
  }

  async #syncUnder(attempt: Attempt, limit: number): Promise<SyncReport> {
    const state = await this.#state();
    const { config } = state;
    // A replacement grant is judged on its own leaf window until the node attests it.
    this.#syncWindow(attempt.promote === null ? state.authority : null, attempt.grant);
    const report: SyncReport = {
      pages: 0,
      changes: 0,
      deleted: 0,
      fetched: 0,
      contentMissing: 0,
      repaired: 0,
      resets: 0,
      coverage: state.coverage,
      cursorAdvanced: false,
      promotedGrant: false,
      blobsCollected: 0,
      skippedUnstamped: 0,
    };
    const multiHost = this.#multiHostFailover ?? config.multiHostFailover ?? false;
    const cursorsByHost = state.cursorsByHost ?? {};
    const hintedHost = typeof attempt.transport.nodeDid === "function"
      ? attempt.transport.nodeDid()
      : attempt.transport.nodeDid;
    let cursor = multiHost
      ? (hintedHost !== undefined && hintedHost !== null
          ? (cursorsByHost[hintedHost] ?? null)
          : state.cursor)
      : state.cursor;
    // The source pin survives an automatic reset; only an explicit reset clears it.
    let pinned = state.nodeDid;
    let coverage = state.coverage;
    let retriedFailoverNullCursor = false;
    // The retention CID this request presents: captured once so every page
    // commits under the same presented CID even if `setRetentionGrant` races.
    const retentionGrantCid = config.retentionGrantCid;

    for (;;) {
      let page: SyncPage;
      const retentionGrant = retentionGrantCid;
      try {
        page = await attempt.transport.syncPage({
          prefix: config.prefix,
          ...(cursor === null ? {} : { cursor }),
          limit,
          ...(retentionGrant === null ? {} : { retentionGrant }),
          ...(attempt.signal === undefined ? {} : { signal: attempt.signal }),
        });
      } catch (error) {
        if (isReplicaError(error, ReplicaErrorCode.RESET_REQUIRED)) {
          if (multiHost && cursor !== null && !retriedFailoverNullCursor) {
            // Failover to a different host invalidates another host's sealed
            // cursor; switch cleanly to an empty cursor without wiping local
            // LWW state unless an empty cursor itself fails.
            retriedFailoverNullCursor = true;
            cursor = null;
            continue;
          }
          if (report.resets === 0) {
            const reason = typeof error.detail?.reason === "string" ? error.detail.reason : "reset-required";
            await this.#store.reset(attempt.lease, `node: ${reason}`, { keepSource: true });
            report.resets += 1;
            cursor = null;
            coverage = "empty";
            continue;
          }
        }
        if (isReplicaError(error, ReplicaErrorCode.RETENTION_GRANT_REFUSED) && retentionGrant !== null) {
          throw new ReplicaError(error.code, error.message, { ...error.detail, retentionGrantCid: retentionGrant }, { cause: error });
        }
        throw error;
      }

      this.#checkPage(page, config.space, config.prefix, pinned, multiHost);
      // Fetch only while the attested window holds; the store re-checks it at commit.
      const window = this.#syncWindow(page.authority, attempt.grant);
      const verified = await this.#verify(page, attempt, multiHost);
      coverage = page.more ? (coverage === "complete" ? "complete" : "bootstrapping") : "complete";
      const at = new Date(this.#now()).toISOString();
      // The store checks `window` against its clock inside the commit transaction.
      attempt.signal?.throwIfAborted();
      await this.#store.applyPage(attempt.lease, {
        changes: verified.changes,
        blobs: verified.blobs,
        cursor: page.cursor,
        source: page.source,
        authority: page.authority,
        coverage,
        at,
        retentionGrantCid: retentionGrant,
        window,
        complete: !page.more,
        promoteGrant: attempt.promote,
      });
      if (attempt.promote !== null) {
        report.promotedGrant = true;
        attempt.promote = null;
      }
      report.pages += 1;
      this.#onCommit?.();
      report.changes += page.changes.length;
      report.deleted += page.changes.filter((change) => change.deleted).length;
      report.fetched += verified.fetched;
      if (verified.skipped.length > 0) {
        report.skippedUnstamped += verified.skipped.length;
        this.#onSkippedUnstamped?.({ nodeDid: page.source.nodeDid, keys: verified.skipped });
      }
      if (page.cursor !== cursor) report.cursorAdvanced = true;
      cursor = page.cursor;
      pinned = page.source.nodeDid;
      await this.#store.renewLease(attempt.lease, this.#leaseTtlMs);
      if (!page.more) break;
    }
    report.repaired = await this.#repair(attempt, cursor, pinned, coverage, retentionGrantCid);
    report.blobsCollected = await this.#store.collectGarbage(attempt.lease);
    report.coverage = coverage;
    report.contentMissing = (await this.#store.pendingRepairs(Number.MAX_SAFE_INTEGER)).length;
    return report;
  }

  #checkPage(page: SyncPage, space: string, prefix: string, pinnedNodeDid: string | null, multiHost = false): void {
    if (page.source.space !== space || page.source.prefix !== prefix) {
      throw new ReplicaError(
        ReplicaErrorCode.PROTOCOL_ERROR,
        `The node answered for ${page.source.space}/${page.source.prefix}, not ${space}/${prefix}.`,
      );
    }
    // A bound that does not parse would widen the window (NaN compares false): fail closed.
    for (const [name, value] of Object.entries(page.authority)) {
      if (value !== null && (typeof value !== "string" || !isInstant(value))) {
        throw new ReplicaError(
          ReplicaErrorCode.PROTOCOL_ERROR,
          `The node attested authority.${name} = ${JSON.stringify(value)}, which is not a timestamp; nothing was committed.`,
        );
      }
    }
    if (!multiHost && pinnedNodeDid !== null && page.source.nodeDid !== pinnedNodeDid) {
      throw new ReplicaError(
        ReplicaErrorCode.SOURCE_CHANGED,
        `The feed now comes from ${page.source.nodeDid}, not the pinned source ${pinnedNodeDid}. Reset the replica to follow a new source.`,
        { pinned: pinnedNodeDid, received: page.source.nodeDid },
      );
    }
    for (const change of page.changes) {
      if (!kvPrefixCovers(prefix, change.key)) {
        throw new ReplicaError(
          ReplicaErrorCode.SCOPE_VIOLATION,
          `The feed delivered ${JSON.stringify(change.key)}, outside the prefix ${JSON.stringify(prefix)}.`,
          { key: change.key },
        );
      }
    }
  }

  async #verify(
    page: SyncPage,
    attempt: Attempt,
    multiHost: boolean,
  ): Promise<{ changes: VerifiedChange[]; blobs: Map<string, Uint8Array>; fetched: number; skipped: string[] }> {
    const blobs = new Map<string, Uint8Array>();
    const changes: VerifiedChange[] = [];
    const candidates: Array<{ index: number; key: string; etag: string; hash: string }> = [];
    const stamped = new Set<string>();
    const skipped: string[] = [];

    for (const change of page.changes) {
      const extra = {
        ...(change.stamp === undefined ? {} : { stamp: change.stamp }),
        ...(change.originHost === undefined ? {} : { originHost: change.originHost }),
      };
      const previous = await this.#store.get(change.key);
      // Across hosts only stamps order a key's changes: an unstamped one (from a host that does not stamp) loses to a
      // stamped entry, stored or earlier in this page, and is skipped; the rest of the page applies.
      if (multiHost && !change.stamp && (previous?.stamp || stamped.has(change.key))) {
        skipped.push(change.key);
        continue;
      }
      if (change.stamp) stamped.add(change.key);
      if (change.deleted) {
        changes.push({ key: change.key, deleted: true, ...extra });
        continue;
      }
      const hash = hashFromEtag(change.etag);
      if (hash === undefined) {
        throw new ReplicaError(ReplicaErrorCode.PROTOCOL_ERROR, `The feed sent an ETag that is not blake3: ${change.etag}`, {
          key: change.key,
        });
      }
      // A change that loses to the stored stamp commits without content and fetches none.
      const applies = shouldApplyStampedChange(previous, { deleted: false, hash, content: false, ...extra });
      // A metadata-only change moves position without changing the ETag.
      const unchanged = applies && previous !== undefined && !previous.deleted && previous.etag === change.etag && previous.content;
      changes.push({ key: change.key, deleted: false, etag: change.etag, hash, metadata: change.metadata, content: unchanged, ...extra });
      if (applies && !unchanged) candidates.push({ index: changes.length - 1, key: change.key, etag: change.etag, hash });
    }

    const held = await this.#store.hasContent([...new Set(candidates.map((candidate) => candidate.hash))]);
    const needed = candidates.filter((candidate) => {
      if (!held.has(candidate.hash)) return true;
      (changes[candidate.index] as Extract<VerifiedChange, { deleted: false }>).content = true;
      return false;
    });

    // Lazy: commit the names with content=0; reads of those values go to the network.
    if (this.#contentFetch === "lazy") return { changes, blobs, fetched: 0, skipped };
    let fetched = 0;
    for (let start = 0; start < needed.length; start += FETCH_CHUNK) {
      const chunk = needed.slice(start, start + FETCH_CHUNK);
      const contents = await attempt.transport.fetchContent(
        chunk.map((candidate) => candidate.key),
        attempt.signal === undefined ? undefined : { signal: attempt.signal },
      );
      for (const candidate of chunk) {
        const ok = acceptContent(candidate, contents.get(candidate.key));
        if (ok === undefined) continue; // stale or gone: commit with content=0, repaired later
        blobs.set(candidate.hash, ok);
        (changes[candidate.index] as Extract<VerifiedChange, { deleted: false }>).content = true;
        fetched += 1;
      }
      await this.#store.renewLease(attempt.lease, this.#leaseTtlMs);
    }
    return { changes, blobs, fetched, skipped };
  }
  async #repair(attempt: Attempt, cursor: string | null, nodeDid: string | null, coverage: Coverage, retentionGrantCid: string | null): Promise<number> {
    // Lazy: entries committed without content are not failed fetches; never download them in the background.
    if (this.#contentFetch === "lazy") return 0;
    const all = await this.#store.pendingRepairs(Number.MAX_SAFE_INTEGER);
    const now = this.#now();
    // A value that stopped being pending (verified by a feed page, rewritten, deleted) leaves the map.
    const pendingIds = new Set(all.map((entry) => repairId(entry)));
    for (const id of this.#repairTries.keys()) if (!pendingIds.has(id)) this.#repairTries.delete(id);
    const pending = all.filter((entry) => {
      const state = this.#repairTries.get(repairId(entry));
      return state === undefined || (state.tries < REPAIR_MAX_TRIES && now >= state.nextAttemptAt);
    });
    let repaired = 0;
    for (let start = 0; start < pending.length; start += REPAIR_BATCH) {
      const chunk = pending.slice(start, start + REPAIR_BATCH);
      const contents = await attempt.transport.fetchContent(
        chunk.map((entry) => entry.key),
        attempt.signal === undefined ? undefined : { signal: attempt.signal },
      );
      const blobs = new Map<string, Uint8Array>();
      const changes: VerifiedChange[] = [];
      for (const entry of chunk) {
        const bytes = acceptContent(entry, contents.get(entry.key));
        const id = repairId(entry);
        if (bytes === undefined) {
          const tries = (this.#repairTries.get(id)?.tries ?? 0) + 1;
          const wait = tries === 1 ? 0 : REPAIR_BACKOFF_BASE_MS * 2 ** (tries - 2);
          this.#repairTries.set(id, { tries, nextAttemptAt: this.#now() + wait });
          continue;
        }
        this.#repairTries.delete(id);
        blobs.set(entry.hash, bytes);
        changes.push({ ...entry, content: true });
      }
      await this.#store.renewLease(attempt.lease, this.#leaseTtlMs);
      if (changes.length === 0) continue;
      const state = await this.#state();
      attempt.signal?.throwIfAborted();
      await this.#store.applyPage(attempt.lease, {
        changes,
        blobs,
        cursor,
        source: { nodeDid: nodeDid ?? "", space: state.config.space, prefix: state.config.prefix },
        authority: null,
        coverage,
        at: new Date(this.#now()).toISOString(),
        retentionGrantCid,
        window: this.#syncWindow(state.authority, attempt.grant),
        complete: false,
        promoteGrant: null,
      });
      repaired += changes.length;
      this.#onCommit?.();
    }
    return repaired;
  }
}

/**
 * Accept bytes only if they hash to the change row's ETag. A fetch that saw a
 * newer ETag (or none) is stale, not an attack: the next feed page carries
 * the newer state. Bytes that claim the attested ETag but hash differently are.
 */
function acceptContent(
  expected: { key: string; etag: string; hash: string },
  fetched: FetchedContent | undefined,
): Uint8Array | undefined {
  if (fetched === undefined || "missing" in fetched) return undefined;
  if (contentHash(fetched.bytes) === expected.hash) return fetched.bytes;
  if (sameEtag(fetched.etag, expected.etag)) {
    throw new ReplicaError(
      ReplicaErrorCode.CONTENT_MISMATCH,
      `The content of ${JSON.stringify(expected.key)} does not hash to its ETag ${expected.etag}.`,
      { key: expected.key },
    );
  }
  return undefined;
}

export type { LocalEntry };
