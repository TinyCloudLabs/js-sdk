import {
  canonicalReplicationIdentity,
  replicationIdentityKey,
  type PendingWriteState,
  type PendingWriteStore,
  type ReplicaDevice,
  type ReplicaGateAccess,
  type ReplicaGrantPolicy,
  type ReplicaPartitionIndexEntry,
  type ReplicaQuotaSpec,
  type ReplicaSessionStamp,
  type ReplicationIdentity,
} from "@tinycloud/sdk-services/kv/replication";
import { REPLICA_KV_STORES as KV_STORES } from "@tinycloud/sdk-services/kv/replication/contractConstants";
import { clampConsentAnchor, consentDeadlineMs, effectiveGrantExpiry } from "@tinycloud/sdk-services/kv/replication/grantPolicy";

import type { GrantPolicyView } from "../browser/store.js";
import { principalOf } from "../did.js";
import { ReplicaError, ReplicaErrorCode, gatedError } from "../errors.js";
import { parseUcanGrant } from "../grant.js";
import { assertReadable, effectiveAuthority, isInstant } from "../scope.js";
import type {
  GrantRecord,
  LeaseToken,
  ListOpts,
  LocalEntry,
  ReplicaConfig,
  ReplicaLastError,
  ReplicaState,
  ReplicaStatus,
  ReplicaStore,
  VerifiedPage,
} from "../types.js";
import { AsyncMutex, type ReplicaBackendWriteOp, type ReplicaStorageBackendHandle } from "./backend.js";
import { decodeBlob, decodeJson, encodeBlob, encodeJson } from "./codec.js";
import { nativeRowBytes, type NativeGateContext, type NativeGateGuard, type NativeGateRecord } from "./nativeLifecycle.js";
import {
  DEVICE_QUOTA_PARTITION_ID,
  FIRST_INSTALL_KEY_PREFIX,
  GRANT_INSTALL_KEY_PREFIX,
  assertQuotaAdmitted,
  checkedQuotaBytes,
  checkedQuotaDelta,
  compareKeyBytes,
  emptyPendingWriteState,
  hasUtf8Prefix,
  nativeGateHash,
  parsePendingWriteState,
} from "./shared.js";

export const NATIVE_DURABILITY = "native-sqlite";
const DEVICE_KEY = "device";
const QUOTA_TOTAL_KEY = "total";

type Entry = LocalEntry & { size?: number | null };

type LiveState = ReplicaState & {
  leaseToken: number;
  leaseHolder: string | null;
  leaseExpiresAt: number | null;
  writerEpoch: number;
  writerHolder: string | null;
  serial: number;
  purgePending: boolean;
  syncedThroughEpoch: number;
  syncCompletedAt: string | null;
};

type Counters = {
  keys: number;
  contentMissing: number;
  tombstones: number;
  contentBytes: number;
};

export type NativeMetaRow =
  | (Counters & {
      pid: string;
      revision: number;
      generation: number;
      coverageCode: 0 | 1 | 2;
      syncedThroughEpoch: number;
      purged: false;
      state: LiveState;
    })
  | (Counters & {
      pid: string;
      revision: number;
      generation: number;
      coverageCode: 0;
      syncedThroughEpoch: 0;
      purged: true;
    });

type Snap = { row: NativeMetaRow | undefined; state: LiveState | undefined; rawSize: number };

function coverageCode(coverage: ReplicaState["coverage"]): 0 | 1 | 2 {
  return coverage === "empty" ? 0 : coverage === "bootstrapping" ? 1 : 2;
}

function quotaKeyForPartition(partitionId: string): string {
  return `partition:${partitionId}`;
}

function decodeQuotaUsage(raw: Uint8Array | null): number {
  if (raw === null) return 0;
  const parsed: unknown = decodeJson(raw);
  if (parsed === null || typeof parsed !== "object" || !("bytes" in parsed)) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica quota ledger has invalid byte accounting.");
  }
  return checkedQuotaBytes((parsed as { bytes: unknown }).bytes);
}

async function planQuotaUpdate(
  handle: ReplicaStorageBackendHandle,
  quota: ReplicaQuotaSpec | undefined,
  input: {
    partitionId: string;
    partitionDeltaBytes: number;
    deviceDeltaBytes: number;
    admitPositive: boolean;
  },
): Promise<ReplicaBackendWriteOp[]> {
  const partitionDelta = checkedQuotaDelta(input.partitionDeltaBytes);
  const deviceDelta = checkedQuotaDelta(input.deviceDeltaBytes);
  if (partitionDelta === 0 && deviceDelta === 0) return [];
  if (partitionDelta !== 0 && input.partitionId === DEVICE_QUOTA_PARTITION_ID) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The device quota bucket cannot contain partition rows.");
  }
  const combined = checkedQuotaDelta(partitionDelta + deviceDelta);
  const keysToRead: string[] = [];
  if (combined !== 0 || input.admitPositive) keysToRead.push(QUOTA_TOTAL_KEY);
  const partKey = quotaKeyForPartition(input.partitionId);
  const deviceQuotaKey = quotaKeyForPartition(DEVICE_QUOTA_PARTITION_ID);
  if (partitionDelta !== 0) keysToRead.push(partKey);
  if (deviceDelta !== 0) keysToRead.push(deviceQuotaKey);

  const uniqueKeys = [...new Set(keysToRead)];
  const rows = await handle.getMany(KV_STORES.quota, uniqueKeys);
  const byKey = new Map<string, number>();
  for (let i = 0; i < uniqueKeys.length; i += 1) {
    byKey.set(uniqueKeys[i]!, decodeQuotaUsage(rows[i] ?? null));
  }

  const totalCurrent = byKey.get(QUOTA_TOTAL_KEY) ?? 0;
  if (input.admitPositive && combined > 0) {
    const estimate = await handle.estimate();
    assertQuotaAdmitted({
      totalBytes: totalCurrent,
      deltaBytes: combined,
      maxBytes: quota?.maxBytes,
      freeBytes: estimate.freeBytes,
      minFreeBytes: quota?.minFreeBytes,
    });
  }

  const ops: ReplicaBackendWriteOp[] = [];
  if (combined !== 0) {
    const nextTotal = totalCurrent + combined;
    if (!Number.isSafeInteger(nextTotal) || nextTotal < 0) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica quota ledger would become negative or imprecise.");
    }
    ops.push({ op: "put", store: KV_STORES.quota, key: QUOTA_TOTAL_KEY, value: encodeJson({ bytes: nextTotal }) });
  }
  if (partitionDelta !== 0) {
    const nextPartition = (byKey.get(partKey) ?? 0) + partitionDelta;
    if (!Number.isSafeInteger(nextPartition) || nextPartition < 0) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica quota ledger would become negative or imprecise.");
    }
    if (nextPartition === 0) ops.push({ op: "delete", store: KV_STORES.quota, key: partKey });
    else ops.push({ op: "put", store: KV_STORES.quota, key: partKey, value: encodeJson({ bytes: nextPartition }) });
  }
  if (deviceDelta !== 0) {
    const nextDevice = (byKey.get(deviceQuotaKey) ?? 0) + deviceDelta;
    if (!Number.isSafeInteger(nextDevice) || nextDevice < 0) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica quota ledger would become negative or imprecise.");
    }
    if (nextDevice === 0) ops.push({ op: "delete", store: KV_STORES.quota, key: deviceQuotaKey });
    else ops.push({ op: "put", store: KV_STORES.quota, key: deviceQuotaKey, value: encodeJson({ bytes: nextDevice }) });
  }
  return ops;
}

/** Validate redacted metadata controls without decrypting or reading entry/blob data. */
export function inspectNativeMetaRow(
  raw: Uint8Array,
  partitionId: string,
): Pick<NativeMetaRow, "pid" | "coverageCode" | "syncedThroughEpoch" | "keys" | "contentMissing" | "tombstones" | "contentBytes" | "purged"> {
  const row = decodeJson<NativeMetaRow>(raw);
  if (row === null || typeof row !== "object" || row.pid !== partitionId) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica metadata belongs to another partition.");
  }
  if (
    typeof row.purged !== "boolean" ||
    ![0, 1, 2].includes(row.coverageCode) ||
    ![row.syncedThroughEpoch, row.keys, row.contentMissing, row.tombstones, row.contentBytes].every(
      (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
    )
  ) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The redacted replica status controls are invalid.");
  }
  return row;
}

/** Load or mint+persist the account's owner device keypair inside a guarded backend transaction. */
export async function ensureNativeOwnerDevice(options: {
  guard: NativeGateGuard;
  account: string;
  access: ReplicaGateAccess & { keyId: string };
  createDevice: () => Promise<ReplicaDevice> | ReplicaDevice;
  quota?: ReplicaQuotaSpec;
}): Promise<ReplicaDevice> {
  return options.guard.run(options.account, options.access, async ({ handle }) => {
    const existingRaw = await handle.get(KV_STORES.device, DEVICE_KEY);
    if (existingRaw !== null) {
      const device = decodeJson<ReplicaDevice>(existingRaw);
      if (device === null || typeof device !== "object" || typeof device.did !== "string" || device.jwk === null || typeof device.jwk !== "object") {
        throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The stored owner device is invalid.");
      }
      return device;
    }
    const candidate = await options.createDevice();
    if (candidate === null || typeof candidate !== "object" || typeof candidate.did !== "string" || candidate.jwk === null || typeof candidate.jwk !== "object") {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The generated owner device is invalid.");
    }
    const encoded = encodeJson(candidate);
    const deltaBytes = nativeRowBytes(KV_STORES.device, DEVICE_KEY, encoded);
    const quotaOps = await planQuotaUpdate(handle, options.quota, {
      partitionId: DEVICE_QUOTA_PARTITION_ID,
      partitionDeltaBytes: 0,
      deviceDeltaBytes: deltaBytes,
      admitPositive: true,
    });
    await handle.write([
      { op: "put", store: KV_STORES.device, key: DEVICE_KEY, value: encoded },
      ...quotaOps,
    ]);
    return candidate;
  });
}

/** Durable identity-scoped pending writes backed by `NativeGateGuard` and the `pending` backend store. */
export class NativePendingWriteStore implements PendingWriteStore {
  readonly durable = true;
  readonly identity: ReplicationIdentity;
  readonly #identityKey: string;
  readonly #account: string;
  readonly #guard: NativeGateGuard | undefined;
  readonly #stamp: ReplicaSessionStamp | undefined;
  readonly #mutex: AsyncMutex;

  constructor(
    identity: ReplicationIdentity,
    options: { guard?: NativeGateGuard; stamp?: ReplicaSessionStamp; mutex?: AsyncMutex } = {},
  ) {
    this.identity = canonicalReplicationIdentity(identity);
    this.#identityKey = replicationIdentityKey(this.identity);
    this.#account = this.identity.principal.toLowerCase();
    this.#guard = options.guard;
    this.#stamp = options.stamp;
    this.#mutex = options.mutex ?? new AsyncMutex();
  }

  async #access(): Promise<{
    guard: NativeGateGuard;
    access: ReplicaGateAccess & { keyId: string; identityKeyHash: string };
    id: string;
  }> {
    const guard = this.#guard;
    if (guard === undefined) throw gatedError("gate_unavailable", "No lifecycle gate is wired into the pending-write store.");
    const stamp = this.#stamp;
    if (stamp === undefined) throw gatedError("not_established", "The pending-write store has no session stamp.");
    const snapshot = await guard.snapshot(this.#account, { stamp });
    if (snapshot === null) throw gatedError("not_established", "No replica gate exists on this origin yet.");
    const id = nativeGateHash(snapshot.hmacSecret, "identity", this.#identityKey);
    const principalHash = nativeGateHash(snapshot.hmacSecret, "principal", this.#account);
    return {
      guard,
      id,
      access: {
        stamp,
        incarnation: snapshot.incarnation,
        keyId: snapshot.keyId,
        principalHash,
        identityKeyHash: id,
      },
    };
  }

  async #stored(): Promise<PendingWriteState | undefined> {
    const { guard, access, id } = await this.#access();
    const raw = await guard.run(this.#account, access, ({ handle }) => handle.get(KV_STORES.pending, id));
    if (raw === null) return undefined;
    return parsePendingWriteState(decodeJson(raw), this.#identityKey);
  }

  async read(): Promise<PendingWriteState> {
    return (await this.#stored()) ?? emptyPendingWriteState(this.identity);
  }

  async readExisting(): Promise<PendingWriteState | undefined> {
    return this.#stored();
  }

  async update<T>(mutate: (state: PendingWriteState) => T): Promise<T> {
    const { guard, access, id } = await this.#access();
    return this.#mutex.run(() =>
      guard.run(this.#account, access, async ({ handle }) => {
        const oldRaw = await handle.get(KV_STORES.pending, id);
        const state =
          oldRaw === null
            ? emptyPendingWriteState(this.identity)
            : parsePendingWriteState(decodeJson(oldRaw), this.#identityKey);
        const result = mutate(state);
        const encoded = encodeJson(state);
        await handle.write([{ op: "put", store: KV_STORES.pending, key: id, value: encoded }]);
        return result;
      }),
    );
  }
}

export interface NativeReplicaStoreOptions {
  partitionId: string;
  account: string;
  holder: string;
  now?: () => number;
  guard: NativeGateGuard;
  access: ReplicaGateAccess & { keyId: string; partitionId: string; identityKeyHash: string };
  identityKeyHash: string;
  policy: ReplicaGrantPolicy;
  quota?: ReplicaQuotaSpec;
  index: ReplicaPartitionIndexEntry;
}

/**
 * Gated `ReplicaStore` running over the native `ReplicaStorageBackend` seam.
 * Uses batched `getMany`, partition-scoped prefix `list`, and single-atomic
 * `handle.write(ops)` commits for every mutation.
 */
export class NativeReplicaStore implements ReplicaStore {
  readonly #pid: string;
  readonly #account: string;
  readonly #holder: string;
  readonly #now: () => number;
  readonly #guard: NativeGateGuard;
  readonly #access: ReplicaGateAccess & { keyId: string; partitionId: string; identityKeyHash: string };
  readonly #identityKeyHash: string;
  readonly #policy: ReplicaGrantPolicy;
  readonly #quota: ReplicaQuotaSpec | undefined;
  readonly #index: ReplicaPartitionIndexEntry;
  #generation = 0;
  #closed = false;

  private constructor(options: NativeReplicaStoreOptions) {
    this.#pid = options.partitionId;
    this.#account = options.account.toLowerCase();
    this.#holder = options.holder;
    this.#now = options.now ?? Date.now;
    this.#guard = options.guard;
    this.#access = options.access;
    this.#identityKeyHash = options.identityKeyHash;
    this.#policy = options.policy;
    this.#quota = options.quota;
    this.#index = options.index;
  }

  static async openIn(options: NativeReplicaStoreOptions): Promise<NativeReplicaStore> {
    const store = new NativeReplicaStore(options);
    await store.#run(({ handle }) => {
      return store.#snapshot(handle).then((snap) => {
        store.#generation = snap.row?.generation ?? 0;
      });
    });
    return store;
  }

  #checkOpen(): void {
    if (this.#closed) throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica store is closed.");
  }

  #run<T>(fn: (context: NativeGateContext) => Promise<T>): Promise<T> {
    this.#checkOpen();
    return this.#guard.run(this.#account, this.#access, fn);
  }

  #entryKey(key: string): string {
    return `${this.#pid}\0${key}`;
  }

  #blobKey(hash: string): string {
    return `${this.#pid}\0${hash}`;
  }

  async #snapshot(handle: ReplicaStorageBackendHandle): Promise<Snap> {
    const raw = await handle.get(KV_STORES.meta, this.#pid);
    if (raw === null) return { row: undefined, state: undefined, rawSize: 0 };
    const row = decodeJson<NativeMetaRow>(raw);
    if (row === null || typeof row !== "object" || row.pid !== this.#pid) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica metadata belongs to another partition.");
    }
    const rawSize = nativeRowBytes(KV_STORES.meta, this.#pid, raw);
    if (row.purged) return { row, state: undefined, rawSize };
    const state = row.state;
    if (
      state === null ||
      typeof state !== "object" ||
      state.generation !== row.generation ||
      coverageCode(state.coverage) !== row.coverageCode ||
      state.syncedThroughEpoch !== row.syncedThroughEpoch
    ) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica metadata controls do not match their state.");
    }
    return { row, state, rawSize };
  }

  #live(snap: Snap): LiveState {
    const state = snap.state;
    if (snap.row?.purged === true || (state !== undefined && state.generation !== this.#generation)) {
      throw new ReplicaError(ReplicaErrorCode.RESET_REQUIRED, "The replica was purged or reopened; open it again to continue.");
    }
    if (state === undefined) throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, "The replica has not been created.");
    return state;
  }

  #encodeMeta(
    state: LiveState,
    old: NativeMetaRow | undefined,
    counters?: Counters,
  ): { row: NativeMetaRow; encoded: Uint8Array; size: number } {
    const row: NativeMetaRow = {
      pid: this.#pid,
      revision: (old?.revision ?? 0) + 1,
      generation: state.generation,
      coverageCode: coverageCode(state.coverage),
      syncedThroughEpoch: state.syncedThroughEpoch,
      keys: counters?.keys ?? old?.keys ?? 0,
      contentMissing: counters?.contentMissing ?? old?.contentMissing ?? 0,
      tombstones: counters?.tombstones ?? old?.tombstones ?? 0,
      contentBytes: counters?.contentBytes ?? old?.contentBytes ?? 0,
      purged: false,
      state,
    };
    const encoded = encodeJson(row);
    return { row, encoded, size: nativeRowBytes(KV_STORES.meta, this.#pid, encoded) };
  }

  #fence(state: LiveState, token: LeaseToken, allowRevoked = false): void {
    if (state.revoked !== null && !allowRevoked) {
      throw new ReplicaError(ReplicaErrorCode.GRANT_REVOKED, "The replica's grant was revoked.");
    }
    if (
      state.leaseToken !== token.token ||
      state.leaseHolder !== token.holder ||
      state.writerHolder !== this.#holder ||
      state.leaseExpiresAt === null ||
      state.leaseExpiresAt <= this.#now()
    ) {
      throw new ReplicaError(ReplicaErrorCode.BUSY, "Another writer took over the replica's sync lease.");
    }
  }

  #parseStamp(raw: Uint8Array | null): number | undefined {
    if (raw === null) return undefined;
    const stamp: unknown = decodeJson(raw);
    if (
      stamp === null ||
      typeof stamp !== "object" ||
      !("at" in stamp) ||
      typeof stamp.at !== "number" ||
      !Number.isSafeInteger(stamp.at) ||
      stamp.at < 0
    ) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The grant install time is corrupt.");
    }
    return stamp.at;
  }

  async #policyView(
    handle: ReplicaStorageBackendHandle,
    hmacSecret: Uint8Array,
    gate: NativeGateRecord,
    state: LiveState,
  ): Promise<GrantPolicyView> {
    const anchorKey = FIRST_INSTALL_KEY_PREFIX + this.#identityKeyHash;
    const grantRecords = [state.grant, state.pendingGrant];
    const grantKeys = grantRecords.map((grant) =>
      grant === null
        ? null
        : `${GRANT_INSTALL_KEY_PREFIX}${this.#identityKeyHash}:${nativeGateHash(hmacSecret, "grantInstall", `${this.#identityKeyHash}\0${grant.cid}`)}`,
    );
    const keysToFetch = [anchorKey, ...grantKeys.filter((k): k is string => k !== null)];
    const rows = await handle.getMany(KV_STORES.device, keysToFetch);
    const byKey = new Map<string, Uint8Array | null>();
    for (let i = 0; i < keysToFetch.length; i += 1) {
      byKey.set(keysToFetch[i]!, rows[i] ?? null);
    }

    const firstInstalledAt = this.#parseStamp(byKey.get(anchorKey) ?? null);
    const now = this.#now();
    const anchor =
      clampConsentAnchor(this.#policy.consentAnchor, now) ??
      (firstInstalledAt === undefined ? null : clampConsentAnchor({ at: firstInstalledAt, source: "first_install" }, now));
    const gateDeadline = gate.consentDeadline;
    if (typeof gateDeadline !== "number" || !Number.isSafeInteger(gateDeadline) || gateDeadline < 0) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica account consent deadline is invalid.");
    }
    const consentDeadline = gateDeadline;
    const policyDeadline = anchor === null ? Number.NEGATIVE_INFINITY : consentDeadlineMs(anchor);
    const grants: GrantPolicyView["grants"] = {};
    for (let i = 0; i < grantRecords.length; i += 1) {
      const record = grantRecords[i];
      const key = grantKeys[i];
      if (record === null || record === undefined || key === null || key === undefined || grants[record.cid] !== undefined) {
        continue;
      }
      const installedAt = this.#parseStamp(byKey.get(key) ?? null);
      grants[record.cid] = {
        installedAt,
        effectiveExpiresAt: effectiveGrantExpiry({
          signedExpiresAt: record.expiresAt === null ? null : record.expiresAt * 1000,
          installedAt: installedAt ?? Number.NEGATIVE_INFINITY,
          grantTtlMs: this.#policy.grantTtlMs,
          consentDeadline: Math.min(policyDeadline, consentDeadline),
        }),
      };
    }
    return { anchor, consentDeadline, grants };
  }

  #cappedGrant(grant: GrantRecord | null, view: GrantPolicyView): GrantRecord | null {
    if (grant === null) return null;
    const expiry = view.grants[grant.cid]?.effectiveExpiresAt;
    return { ...grant, expiresAt: expiry !== undefined && Number.isFinite(expiry) ? expiry / 1000 : 0 };
  }

  async #serving(context: NativeGateContext): Promise<LiveState> {
    const snap = await this.#snapshot(context.handle);
    const state = this.#live(snap);
    const view = await this.#policyView(context.handle, context.hmacSecret, context.gate, state);
    const now = this.#now();
    if (!Number.isFinite(now) || ((state.grant !== null || state.pendingGrant !== null) && now >= view.consentDeadline)) {
      throw new ReplicaError(ReplicaErrorCode.CONSENT_EXPIRED, "The replica consent window ended.");
    }
    const grant = this.#cappedGrant(state.grant, view);
    if (grant !== null && now >= (view.grants[grant.cid]?.effectiveExpiresAt ?? Number.NEGATIVE_INFINITY)) {
      throw new ReplicaError(ReplicaErrorCode.GRANT_EXPIRED, "The replica's effective grant expired.");
    }
    assertReadable(
      effectiveAuthority({
        window: state.authority,
        grant,
        revoked: state.revoked,
        retentionRevoked: state.retentionRevoked,
        policy: state.config.localReadPolicy,
        now,
      }),
      now,
    );
    return state;
  }

  #decodeEntry(storageKey: string, raw: Uint8Array): Entry {
    const expectedPrefix = `${this.#pid}\0`;
    if (!storageKey.startsWith(expectedPrefix)) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "A replica entry has the wrong partition prefix.");
    }
    const entry = decodeJson<Entry>(raw);
    if (
      entry === null ||
      typeof entry !== "object" ||
      typeof entry.key !== "string" ||
      typeof entry.deleted !== "boolean" ||
      `${expectedPrefix}${entry.key}` !== storageKey
    ) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "A replica entry is corrupt or mismatched.");
    }
    return entry;
  }

  async #commitMeta<T>(
    change: (state: LiveState | undefined, snap: Snap, context: NativeGateContext) => T | Promise<T>,
    options: {
      initial?: boolean;
      admitPositive?: boolean;
      apply?: (state: LiveState | undefined, result: T, snap: Snap) => LiveState | null | undefined;
      check?: (state: LiveState, result: T) => void;
      extraOps?: (
        context: NativeGateContext,
        result: T,
      ) => Promise<{ ops: ReplicaBackendWriteOp[]; deviceDeltaBytes: number }> | undefined;
    } = {},
  ): Promise<T> {
    return this.#run(async (context) => {
      const snap = await this.#snapshot(context.handle);
      const state = options.initial ? snap.state : this.#live(snap);
      const result = await change(state, snap, context);
      const next = options.apply === undefined ? state : options.apply(state, result, snap);
      if (next === null || next === undefined) return result;
      options.check?.(next, result);
      const { encoded, size } = this.#encodeMeta(next, snap.row);
      const partitionDeltaBytes = size - snap.rawSize;
      const extra = await options.extraOps?.(context, result);
      const deviceDeltaBytes = extra?.deviceDeltaBytes ?? 0;
      const quotaOps = await planQuotaUpdate(context.handle, this.#quota, {
        partitionId: this.#pid,
        partitionDeltaBytes,
        deviceDeltaBytes,
        admitPositive: options.admitPositive ?? true,
      });
      await context.handle.write([
        { op: "put", store: KV_STORES.meta, key: this.#pid, value: encoded },
        ...(extra?.ops ?? []),
        ...quotaOps,
      ]);
      return result;
    });
  }

  async open(): Promise<(ReplicaState & { grantPolicyView: GrantPolicyView }) | null> {
    return this.#run(async ({ handle, hmacSecret, gate }) => {
      const snap = await this.#snapshot(handle);
      if (snap.state === undefined) {
        if (snap.row?.purged === true && snap.row.generation !== this.#generation) {
          throw new ReplicaError(ReplicaErrorCode.RESET_REQUIRED, "The replica was purged; open it again to continue.");
        }
        return null;
      }
      const state = this.#live(snap);
      const view = await this.#policyView(handle, hmacSecret, gate, state);
      if ((state.grant !== null || state.pendingGrant !== null) && this.#now() >= view.consentDeadline) {
        throw new ReplicaError(ReplicaErrorCode.CONSENT_EXPIRED, "The replica consent window ended.");
      }
      return {
        ...state,
        grant: this.#cappedGrant(state.grant, view),
        pendingGrant: this.#cappedGrant(state.pendingGrant, view),
        grantPolicyView: view,
      };
    });
  }

  async init(config: ReplicaConfig): Promise<void> {
    const created = await this.#commitMeta(
      (state, snap) => {
        if (state !== undefined) return null;
        const at = new Date(this.#now()).toISOString();
        const generation = snap.row?.purged === true ? snap.row.generation + 1 : 0;
        return {
          config,
          grant: null,
          pendingGrant: null,
          nodeDid: null,
          authority: null,
          revoked: null,
          retentionRevoked: null,
          pendingGrantError: null,
          cursor: null,
          coverage: "empty" as const,
          generation,
          createdAt: at,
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
          syncedThroughEpoch: 0,
          syncCompletedAt: null,
        } satisfies LiveState;
      },
      {
        initial: true,
        apply: (_state, result) => result,
        extraOps: async (_context, result) =>
          result === null
            ? { ops: [], deviceDeltaBytes: 0 }
            : {
                ops: [
                  {
                    op: "put",
                    store: KV_STORES.partitions,
                    key: this.#index.partitionId,
                    value: encodeJson(this.#index),
                  },
                ],
                deviceDeltaBytes: 0,
              },
      },
    );
    if (created !== null) this.#generation = created.generation;
  }

  async setRetentionGrant(cid: string | null): Promise<void> {
    await this.#commitMeta(
      (state) => {
        const current = state!;
        if (current.config.retentionGrantCid === cid) return false;
        current.config = {
          ...current.config,
          retentionGrantCid: cid,
          localReadPolicy: cid === null ? "whileGrantValid" : "retainAfterExpiry",
        };
        if (current.authority !== null) current.authority = { ...current.authority, retainUntil: null };
        return true;
      },
      { apply: (state, changed) => (changed ? state : null) },
    );
  }

  async installGrant(grant: GrantRecord): Promise<void> {
    await this.#run(async ({ handle, hmacSecret }) => {
      const snap = await this.#snapshot(handle);
      const state = this.#live(snap);
      const timestampKey = `${GRANT_INSTALL_KEY_PREFIX}${this.#identityKeyHash}:${nativeGateHash(hmacSecret, "grantInstall", `${this.#identityKeyHash}\0${grant.cid}`)}`;
      const anchorKey = FIRST_INSTALL_KEY_PREFIX + this.#identityKeyHash;
      const [existingStampRaw = null, existingAnchorRaw = null] = await handle.getMany(KV_STORES.device, [
        timestampKey,
        anchorKey,
      ]);

      if (state.grant?.cid === grant.cid || state.pendingGrant?.cid === grant.cid) {
        if (this.#parseStamp(existingStampRaw) === undefined) {
          throw new ReplicaError(ReplicaErrorCode.GRANT_EXPIRED, "The original install time for this grant is missing.");
        }
        return;
      }

      state.pendingGrant = grant;
      state.pendingGrantError = null;
      const installedAt = this.#now();
      const stampValue = encodeJson({ at: installedAt });
      const anchorValue = encodeJson({ at: installedAt });
      const extraOps: ReplicaBackendWriteOp[] = [];
      let deviceDeltaBytes = 0;
      if (existingStampRaw === null) {
        deviceDeltaBytes += nativeRowBytes(KV_STORES.device, timestampKey, stampValue);
        extraOps.push({ op: "put", store: KV_STORES.device, key: timestampKey, value: stampValue });
      }
      if (existingAnchorRaw === null) {
        deviceDeltaBytes += nativeRowBytes(KV_STORES.device, anchorKey, anchorValue);
        extraOps.push({ op: "put", store: KV_STORES.device, key: anchorKey, value: anchorValue });
      }

      const { encoded, size } = this.#encodeMeta(state, snap.row);
      const quotaOps = await planQuotaUpdate(handle, this.#quota, {
        partitionId: this.#pid,
        partitionDeltaBytes: size - snap.rawSize,
        deviceDeltaBytes,
        admitPositive: true,
      });
      await handle.write([
        { op: "put", store: KV_STORES.meta, key: this.#pid, value: encoded },
        ...extraOps,
        ...quotaOps,
      ]);
    });
  }

  async claimWriterLock(): Promise<void> {
    await this.#commitMeta((state) => {
      const current = state!;
      current.writerEpoch += 1;
      current.writerHolder = this.#holder;
      if (current.leaseHolder !== null && current.leaseHolder !== this.#holder) {
        current.leaseHolder = null;
        current.leaseExpiresAt = null;
      }
    });
  }

  async acquireSyncLease(ttlMs: number): Promise<LeaseToken | null> {
    return this.#commitMeta(
      (state) => {
        const current = state!;
        if (current.leaseHolder !== null && current.leaseExpiresAt !== null && current.leaseExpiresAt > this.#now()) {
          return null;
        }
        current.writerEpoch += 1;
        current.writerHolder = this.#holder;
        current.leaseToken += 1;
        current.leaseHolder = this.#holder;
        current.leaseExpiresAt = this.#now() + ttlMs;
        return { token: current.leaseToken, holder: this.#holder };
      },
      { apply: (state, lease) => (lease === null ? null : state) },
    );
  }

  async renewLease(token: LeaseToken, ttlMs = 120_000): Promise<void> {
    await this.#commitMeta((state) => {
      this.#fence(state!, token);
      state!.leaseExpiresAt = this.#now() + ttlMs;
    });
  }

  async releaseLease(token: LeaseToken): Promise<void> {
    await this.#commitMeta(
      (state) => {
        const current = state!;
        if (current.leaseToken !== token.token || current.leaseHolder !== token.holder) return false;
        current.leaseHolder = null;
        current.leaseExpiresAt = null;
        return true;
      },
      { apply: (state, released) => (released ? state : null), admitPositive: false },
    );
  }

  async completeSync(token: LeaseToken, syncStartEpoch: number): Promise<void> {
    await this.#commitMeta(
      async (state, _snap, context) => {
        this.#fence(state!, token);
        const view = await this.#policyView(context.handle, context.hmacSecret, context.gate, state!);
        const cid = state!.grant?.cid;
        state!.syncedThroughEpoch = syncStartEpoch;
        state!.syncCompletedAt = new Date(this.#now()).toISOString();
        return {
          consentDeadline: view.consentDeadline,
          grantDeadline:
            cid === undefined ? Number.NEGATIVE_INFINITY : view.grants[cid]?.effectiveExpiresAt ?? Number.NEGATIVE_INFINITY,
        };
      },
      {
        check: (_state, deadlines) => {
          const at = this.#now();
          if (at >= deadlines.consentDeadline) {
            throw new ReplicaError(ReplicaErrorCode.CONSENT_EXPIRED, "Consent expired before sync completed.");
          }
          if (at >= deadlines.grantDeadline) {
            throw new ReplicaError(ReplicaErrorCode.GRANT_EXPIRED, "The grant expired before sync completed.");
          }
        },
      },
    );
  }

  async syncFence(): Promise<{ syncedThroughEpoch: number; syncCompletedAt: string | null }> {
    return this.#run(async ({ handle }) => {
      const state = this.#live(await this.#snapshot(handle));
      return { syncedThroughEpoch: state.syncedThroughEpoch, syncCompletedAt: state.syncCompletedAt };
    });
  }

  async recordError(error: ReplicaLastError): Promise<void> {
    await this.#commitMeta(
      (state) => {
        state!.lastError = error;
      },
      { admitPositive: false },
    );
  }

  async recordPendingGrantError(cid: string, error: ReplicaLastError): Promise<void> {
    await this.#commitMeta(
      (state) => {
        if (state!.pendingGrant?.cid !== cid) return false;
        state!.pendingGrantError = error;
        return true;
      },
      { apply: (state, changed) => (changed ? state : null), admitPositive: false },
    );
  }

  async discardPendingGrant(cid: string, detail: string): Promise<void> {
    await this.#commitMeta(
      (state) => {
        if (state!.pendingGrant?.cid !== cid) return false;
        state!.pendingGrant = null;
        state!.pendingGrantError = null;
        state!.lastError = { at: new Date(this.#now()).toISOString(), code: ReplicaErrorCode.GRANT_REVOKED, message: detail };
        return true;
      },
      { apply: (state, changed) => (changed ? state : null), admitPositive: false },
    );
  }

  async markRetentionRevoked(cid: string, detail: string): Promise<void> {
    await this.#commitMeta(
      (state) => {
        const current = state!;
        if (current.config.retentionGrantCid === cid) {
          current.config = { ...current.config, retentionGrantCid: null, localReadPolicy: "whileGrantValid" };
          if (current.authority !== null) current.authority = { ...current.authority, retainUntil: null };
          current.retentionRevoked = detail;
        }
        current.lastError = { at: new Date(this.#now()).toISOString(), code: ReplicaErrorCode.RETENTION_GRANT_REFUSED, message: detail };
      },
      { admitPositive: false },
    );
  }

  async hasContent(hashes: string[]): Promise<Set<string>> {
    return this.#run(async ({ handle }) => {
      this.#live(await this.#snapshot(handle));
      if (hashes.length === 0) return new Set<string>();
      const keys = hashes.map((hash) => this.#blobKey(hash));
      const rows = await handle.getMany(KV_STORES.blobs, keys);
      return new Set(hashes.filter((_hash, index) => (rows[index] ?? null) !== null));
    });
  }

  async applyPage(token: LeaseToken, page: VerifiedPage): Promise<void> {
    const signedPromotion = page.promoteGrant === null ? null : parseUcanGrant(page.promoteGrant.bytes);
    await this.#run(async ({ handle, hmacSecret, gate }) => {
      const snap = await this.#snapshot(handle);
      const state = this.#live(snap);
      this.#fence(state, token);
      const view = await this.#policyView(handle, hmacSecret, gate, state);
      const servingCid = signedPromotion?.cid ?? state.grant?.cid;
      const grantDeadline =
        servingCid === undefined ? Number.NEGATIVE_INFINITY : view.grants[servingCid]?.effectiveExpiresAt ?? Number.NEGATIVE_INFINITY;

      if (
        (page.window.notBefore !== null && !isInstant(page.window.notBefore)) ||
        (page.window.expiresAt !== null && !isInstant(page.window.expiresAt))
      ) {
        throw new ReplicaError(ReplicaErrorCode.PROTOCOL_ERROR, "Invalid node-attested authority window.");
      }
      const atNow = this.#now();
      if (atNow >= view.consentDeadline) {
        throw new ReplicaError(ReplicaErrorCode.CONSENT_EXPIRED, "The replica consent window ended before the feed page committed.");
      }
      if (atNow >= grantDeadline) {
        throw new ReplicaError(ReplicaErrorCode.GRANT_EXPIRED, "The replica's effective grant expired before the feed page committed.");
      }
      if (page.window.notBefore !== null && atNow < Date.parse(page.window.notBefore)) {
        throw new ReplicaError(ReplicaErrorCode.GRANT_NOT_YET_VALID, "The grant is not yet valid; no page was committed.");
      }
      if (page.window.expiresAt !== null && atNow >= Date.parse(page.window.expiresAt)) {
        throw new ReplicaError(ReplicaErrorCode.GRANT_EXPIRED, "The grant expired; no page was committed.");
      }

      const latest = new Map(page.changes.map((change) => [change.key, change]));
      const changes = [...latest.values()];
      const entryKeys = changes.map((change) => this.#entryKey(change.key));
      const blobHashesToRead = [
        ...new Set([
          ...changes.filter((change) => !change.deleted && change.content).map((change) => (change as { hash: string }).hash),
          ...page.blobs.keys(),
        ]),
      ];
      const blobKeys = blobHashesToRead.map((hash) => this.#blobKey(hash));

      const [oldEntryRaws, oldBlobRaws] = await Promise.all([
        entryKeys.length === 0 ? Promise.resolve([] as (Uint8Array | null)[]) : handle.getMany(KV_STORES.entries, entryKeys),
        blobKeys.length === 0 ? Promise.resolve([] as (Uint8Array | null)[]) : handle.getMany(KV_STORES.blobs, blobKeys),
      ]);

      const oldEntryByKey = new Map<string, { entry: Entry; rawSize: number }>();
      for (let i = 0; i < changes.length; i += 1) {
        const raw = oldEntryRaws[i];
        if (raw === null || raw === undefined) continue;
        const storageKey = entryKeys[i]!;
        oldEntryByKey.set(changes[i]!.key, {
          entry: this.#decodeEntry(storageKey, raw),
          rawSize: nativeRowBytes(KV_STORES.entries, storageKey, raw),
        });
      }

      const oldBlobSizeByHash = new Map<string, number>();
      const oldBlobRawByHash = new Map<string, Uint8Array>();
      for (let i = 0; i < blobHashesToRead.length; i += 1) {
        const raw = oldBlobRaws[i];
        if (raw === null || raw === undefined) continue;
        const hash = blobHashesToRead[i]!;
        oldBlobSizeByHash.set(hash, nativeRowBytes(KV_STORES.blobs, blobKeys[i]!, raw));
        oldBlobRawByHash.set(hash, raw);
      }

      const counters: Counters = {
        keys: snap.row!.keys,
        contentMissing: snap.row!.contentMissing,
        tombstones: snap.row!.tombstones,
        contentBytes: snap.row!.contentBytes,
      };

      const ops: ReplicaBackendWriteOp[] = [];
      let rowsDeltaBytes = 0;
      const availableLength = new Map<string, number>();

      for (const [hash, bytes] of page.blobs.entries()) {
        const storageKey = this.#blobKey(hash);
        const encoded = encodeBlob(hash, bytes);
        const nextSize = nativeRowBytes(KV_STORES.blobs, storageKey, encoded);
        rowsDeltaBytes += nextSize - (oldBlobSizeByHash.get(hash) ?? 0);
        availableLength.set(hash, bytes.length);
        ops.push({ op: "put", store: KV_STORES.blobs, key: storageKey, value: encoded });
      }

      for (const change of changes) {
        const prev = oldEntryByKey.get(change.key);
        if (prev !== undefined) {
          if (prev.entry.deleted) counters.tombstones -= 1;
          else {
            counters.keys -= 1;
            if (prev.entry.content) counters.contentBytes -= prev.entry.size ?? 0;
            else counters.contentMissing -= 1;
          }
        }

        let nextEntry: Entry;
        if (change.deleted) {
          nextEntry = { key: change.key, deleted: true };
          counters.tombstones += 1;
        } else {
          let length = availableLength.get(change.hash);
          if (change.content && length === undefined) {
            const oldBlobRaw = oldBlobRawByHash.get(change.hash);
            if (oldBlobRaw !== undefined) {
              const decoded = decodeBlob(oldBlobRaw);
              if (decoded.hash !== change.hash) {
                throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "Stored content hash differs from the feed.");
              }
              length = decoded.bytes.length;
              availableLength.set(change.hash, length);
            }
          }
          if (change.content && length === undefined) {
            throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "No committed content backs a feed entry.");
          }
          nextEntry = { ...change, size: change.content ? length! : null };
          counters.keys += 1;
          if (change.content) counters.contentBytes += length!;
          else counters.contentMissing += 1;
        }

        const storageKey = this.#entryKey(change.key);
        const encoded = encodeJson(nextEntry);
        const nextSize = nativeRowBytes(KV_STORES.entries, storageKey, encoded);
        rowsDeltaBytes += nextSize - (prev?.rawSize ?? 0);
        ops.push({ op: "put", store: KV_STORES.entries, key: storageKey, value: encoded });
      }

      state.cursor = page.cursor;
      state.coverage = page.coverage;
      state.serial += 1;
      if (page.authority !== null) {
        state.nodeDid = page.source.nodeDid;
        const retainUntil =
          state.config.retentionGrantCid === page.retentionGrantCid
            ? page.authority.retainUntil
            : state.authority?.retainUntil ?? null;
        state.authority = { ...page.authority, retainUntil };
        state.lastSyncAt = page.at;
        if (retainUntil !== null) state.retentionRevoked = null;
      }
      if (page.complete) {
        state.lastCompleteAt = page.at;
        state.lastError = null;
      }
      if (signedPromotion !== null) {
        state.grant =
          state.pendingGrant?.cid === signedPromotion.cid
            ? state.pendingGrant
            : state.grant?.cid === signedPromotion.cid
              ? state.grant
              : signedPromotion;
        if (state.pendingGrant?.cid === signedPromotion.cid) {
          state.pendingGrant = null;
          state.pendingGrantError = null;
        }
      }

      const meta = this.#encodeMeta(state, snap.row, counters);
      const totalDeltaBytes = meta.size - snap.rawSize + rowsDeltaBytes;
      const quotaOps = await planQuotaUpdate(handle, this.#quota, {
        partitionId: this.#pid,
        partitionDeltaBytes: totalDeltaBytes,
        deviceDeltaBytes: 0,
        admitPositive: true,
      });

      ops.push({ op: "put", store: KV_STORES.meta, key: this.#pid, value: meta.encoded });
      await handle.write([...ops, ...quotaOps]);
    });
  }

  async #eraseRows(change: (state: LiveState) => void, token?: LeaseToken, adoptGeneration = false): Promise<void> {
    await this.#run(async ({ handle }) => {
      const snap = await this.#snapshot(handle);
      if (snap.state === undefined && token === undefined) return;
      const state = this.#live(snap);
      if (token !== undefined) this.#fence(state, token);
      change(state);

      const [entries, blobs] = await Promise.all([
        handle.list(KV_STORES.entries, { prefix: `${this.#pid}\0` }),
        handle.list(KV_STORES.blobs, { prefix: `${this.#pid}\0` }),
      ]);
      const meta = this.#encodeMeta(state, snap.row, { keys: 0, contentMissing: 0, tombstones: 0, contentBytes: 0 });
      let deltaBytes = meta.size - snap.rawSize;
      const ops: ReplicaBackendWriteOp[] = [];
      for (const row of entries) {
        deltaBytes -= nativeRowBytes(KV_STORES.entries, row.key, row.value);
        ops.push({ op: "delete", store: KV_STORES.entries, key: row.key });
      }
      for (const row of blobs) {
        deltaBytes -= nativeRowBytes(KV_STORES.blobs, row.key, row.value);
        ops.push({ op: "delete", store: KV_STORES.blobs, key: row.key });
      }

      const quotaOps = await planQuotaUpdate(handle, this.#quota, {
        partitionId: this.#pid,
        partitionDeltaBytes: deltaBytes,
        deviceDeltaBytes: 0,
        admitPositive: false,
      });
      ops.push({ op: "put", store: KV_STORES.meta, key: this.#pid, value: meta.encoded });
      await handle.write([...ops, ...quotaOps]);
      if (adoptGeneration) this.#generation = state.generation;
    });
  }

  async reset(token: LeaseToken, reason: string, options?: { keepSource?: boolean }): Promise<void> {
    await this.#eraseRows(
      (state) => {
        state.cursor = null;
        if (options?.keepSource !== true) state.nodeDid = null;
        state.coverage = "empty";
        state.lastSyncAt = null;
        state.lastCompleteAt = null;
        state.lastError = null;
        state.lastReset = { at: new Date(this.#now()).toISOString(), reason };
        state.generation += 1;
      },
      token,
      true,
    );
  }

  async markRevoked(detail: string): Promise<void> {
    await this.#eraseRows((state) => {
      state.cursor = null;
      state.coverage = "empty";
      state.lastSyncAt = null;
      state.lastCompleteAt = null;
      state.writerEpoch += 1;
      state.writerHolder = null;
      state.leaseToken += 1;
      state.leaseHolder = null;
      state.leaseExpiresAt = null;
      state.revoked = detail;
      state.lastError = { at: new Date(this.#now()).toISOString(), code: ReplicaErrorCode.GRANT_REVOKED, message: detail };
      state.purgePending = false;
    });
  }

  async collectGarbage(token: LeaseToken): Promise<number> {
    return this.#run(async ({ handle }) => {
      const snap = await this.#snapshot(handle);
      const state = this.#live(snap);
      this.#fence(state, token);
      const [entries, blobs] = await Promise.all([
        handle.list(KV_STORES.entries, { prefix: `${this.#pid}\0` }),
        handle.list(KV_STORES.blobs, { prefix: `${this.#pid}\0` }),
      ]);
      const keep = new Set<string>();
      for (const row of entries) {
        const entry = this.#decodeEntry(row.key, row.value);
        if (!entry.deleted && entry.content) keep.add(this.#blobKey(entry.hash));
      }
      const remove = blobs.filter((row) => !keep.has(row.key));
      if (remove.length === 0) return 0;

      const meta = this.#encodeMeta(state, snap.row);
      let deltaBytes = meta.size - snap.rawSize;
      const ops: ReplicaBackendWriteOp[] = [];
      for (const row of remove) {
        deltaBytes -= nativeRowBytes(KV_STORES.blobs, row.key, row.value);
        ops.push({ op: "delete", store: KV_STORES.blobs, key: row.key });
      }
      const quotaOps = await planQuotaUpdate(handle, this.#quota, {
        partitionId: this.#pid,
        partitionDeltaBytes: deltaBytes,
        deviceDeltaBytes: 0,
        admitPositive: true,
      });
      ops.push({ op: "put", store: KV_STORES.meta, key: this.#pid, value: meta.encoded });
      await handle.write([...ops, ...quotaOps]);
      return remove.length;
    });
  }

  async get(key: string): Promise<LocalEntry | undefined> {
    return this.#run(async (context) => {
      await this.#serving(context);
      const storageKey = this.#entryKey(key);
      const raw = await context.handle.get(KV_STORES.entries, storageKey);
      return raw === null ? undefined : this.#decodeEntry(storageKey, raw);
    });
  }

  async list(options: ListOpts): Promise<LocalEntry[]> {
    return this.#run(async (context) => {
      await this.#serving(context);
      const rows = await context.handle.list(KV_STORES.entries, {
        prefix: `${this.#pid}\0${options.prefix ?? ""}`,
      });
      const entries: Entry[] = [];
      for (const row of rows) {
        const entry = this.#decodeEntry(row.key, row.value);
        if (
          !entry.deleted &&
          (options.prefix === undefined || hasUtf8Prefix(entry.key, options.prefix)) &&
          (options.after === undefined || compareKeyBytes(entry.key, options.after) > 0)
        ) {
          entries.push(entry);
        }
      }
      entries.sort((a, b) => compareKeyBytes(a.key, b.key));
      return options.limit === undefined ? entries : entries.slice(0, options.limit);
    });
  }

  async pendingRepairs(limit: number): Promise<Array<Extract<LocalEntry, { deleted: false }>>> {
    return this.#run(async ({ handle }) => {
      this.#live(await this.#snapshot(handle));
      const rows = await handle.list(KV_STORES.entries, { prefix: `${this.#pid}\0` });
      const entries: Array<Extract<Entry, { deleted: false }>> = [];
      for (const row of rows) {
        const entry = this.#decodeEntry(row.key, row.value);
        if (!entry.deleted && !entry.content) entries.push(entry);
      }
      entries.sort((a, b) => compareKeyBytes(a.key, b.key));
      return entries.slice(0, limit);
    });
  }

  async readContent(hash: string): Promise<Uint8Array | undefined> {
    return this.#run(async (context) => {
      await this.#serving(context);
      if (!/^[0-9a-f]{64}$/.test(hash)) return undefined;
      const storageKey = this.#blobKey(hash);
      const raw = await context.handle.get(KV_STORES.blobs, storageKey);
      if (raw === null) return undefined;
      const content = decodeBlob(raw);
      if (content.hash !== hash) {
        throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica blob hash does not match its key.");
      }
      return content.bytes;
    });
  }

  async status(now = this.#now()): Promise<ReplicaStatus> {
    return this.#run(async ({ handle, hmacSecret, gate }) => {
      const snap = await this.#snapshot(handle);
      const state = this.#live(snap);
      const view = await this.#policyView(handle, hmacSecret, gate, state);
      const { retentionRevoked: _retentionRevoked, ...authority } = effectiveAuthority({
        window: state.authority,
        grant: this.#cappedGrant(state.grant, view),
        revoked: state.revoked,
        retentionRevoked: state.retentionRevoked,
        policy: state.config.localReadPolicy,
        now,
      });
      const row = snap.row!;
      return {
        name: state.config.name,
        replicaId: this.#pid,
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
        lastSyncAt: state.lastSyncAt,
        lastCompleteAt: state.lastCompleteAt,
        counts: { keys: row.keys, contentMissing: row.contentMissing, tombstones: row.tombstones },
        bytes: row.contentBytes,
        durability: NATIVE_DURABILITY,
        syncing: state.leaseHolder !== null && state.leaseExpiresAt !== null && state.leaseExpiresAt > now,
        purgePending: state.purgePending,
        lastError: state.lastError,
        lastReset: state.lastReset,
      };
    });
  }

  async close(): Promise<void> {
    this.#closed = true;
  }
}
