import type {
  ReplicaConsentAnchor,
  ReplicaDeliveryDecision,
  ReplicaDenyInput,
  ReplicaDenyOutcome,
  ReplicaEraseReport,
  ReplicaGateAccess,
  ReplicaGateReason,
  ReplicaLifecycleGate,
  ReplicaLocalEraseOutcome,
  ReplicaPartitionIndexEntry,
  ReplicaPurgeIntent,
  ReplicaSessionStamp,
} from "@tinycloud/sdk-services/kv/replication";
import { CONSENT_WINDOW_MS, REPLICA_KV_STORES as KV_STORES } from "@tinycloud/sdk-services/kv/replication/contractConstants";

import { ReplicaError, ReplicaErrorCode, gatedError } from "../errors.js";
import {
  AsyncMutex,
  NativeBackendSession,
  type ReplicaBackendWriteOp,
  type ReplicaStorageBackend,
  type ReplicaStorageBackendHandle,
} from "./backend.js";
import { decodeJson, encodeJson } from "./codec.js";
import {
  DEVICE_QUOTA_PARTITION_ID,
  FIRST_INSTALL_KEY_PREFIX,
  GRANT_INSTALL_KEY_PREFIX,
  REPLICA_NATIVE_GATE_POINTER,
  assertTombstoneWritable,
  assertValidConsentAnchor,
  browserMarkerStore,
  checkedQuotaBytes,
  clearLogoutMarker,
  denyFloor,
  errorCodeOf,
  hexToBytes,
  isValidPersistedStamp,
  logoutMarkerSet,
  nativeGateHash,
  nativePrincipalDigest,
  randomHex,
  readTombstone,
  setLogoutMarker,
  utf8ByteLength,
  writeTombstone,
  type DenyTombstone,
  type NativeLifecycleMarkerStore,
} from "./shared.js";

const GATE_KEY = "account";
const DEVICE_KEY = "device";
const GATE_HMAC_KEY = "gateHmac";
const POINTER_HEX_64 = /^[0-9a-f]{64}$/;
const HEX_32 = /^[0-9a-f]{32}$/;
export const NATIVE_LIFECYCLE_BRAND = Symbol.for("tinycloud.replica.nativeLifecycle");

/** Stored inside the backend `gate` store under `"account"`. */
export interface NativeGateRecord {
  incarnation: string;
  salt: string;
  principalHash: string | null;
  lifecycleEpoch: number;
  deniedAt: number | null;
  keyId: string;
  consentDeadline: number | null;
}

/** Stored inside the backend `device` store under `"gateHmac"`. */
export interface NativeGateHmacRecord {
  v: 1;
  incarnation: string;
  keyId: string;
  secretHex: string;
}

/**
 * Non-secret out-of-DB gate pointer kept in `markers`. Allows unauthenticated
 * preflight checks (`activationAllowed`, `restoreSessionStamp`, `inspectStatus`,
 * cold `recover`, `eraseLocalCopy`) to inspect gate existence and incarnation-scoped
 * principal binding via `principalDigest` without storing plaintext principal
 * strings or creating SQLite databases eagerly.
 */
export interface NativeGatePointer {
  v: 1;
  incarnation: string;
  lifecycleEpoch: number;
  principalDigest: string | null;
  deniedAt: number | null;
  consentDeadline: number | null;
  pendingIntents: boolean;
}

export interface NativeGateSnapshot {
  incarnation: string;
  salt: string;
  lifecycleEpoch: number;
  keyId: string;
  hmacSecret: Uint8Array;
  consentDeadline: number;
}

export interface NativeGateContext {
  handle: ReplicaStorageBackendHandle;
  gate: NativeGateRecord;
  hmacSecret: Uint8Array;
}

export interface NativeGateGuard {
  snapshot(account: string, options?: { stamp?: ReplicaSessionStamp }): Promise<NativeGateSnapshot | null>;
  run<T>(
    account: string,
    access: ReplicaGateAccess & { keyId: string },
    fn: (context: NativeGateContext) => Promise<T>,
  ): Promise<T>;
  readDeviceRecord<T>(account: string, access: ReplicaGateAccess & { keyId: string }, key: string): Promise<T | undefined>;
}

export interface NativeReplicaLifecycleOptions {
  backend: ReplicaStorageBackend;
  session?: NativeBackendSession;
  markers?: NativeLifecycleMarkerStore;
  now?: () => number;
  onConsentExpired?: (stamp: ReplicaSessionStamp) => void;
  defaultMaxBytes?: number;
}

export interface NativeReplicaLifecycle extends ReplicaLifecycleGate {
  readonly session: NativeBackendSession;
  readonly guard: NativeGateGuard;
  readonly markers: NativeLifecycleMarkerStore;
  consentDeadline(stamp: ReplicaSessionStamp): number | null;
  subscribeConsentExpired(listener: (stamp: ReplicaSessionStamp) => void): () => void;
  expireConsent(): Promise<ReplicaDenyOutcome>;
  dispose(): void;
}

type View = {
  incarnation: string;
  lifecycleEpoch: number;
  consentDeadline: number;
  principal: string;
};

function refusal(reason: ReplicaGateReason): Error {
  return gatedError(reason, `The replica gate refused: ${reason}.`);
}

export function nativeRowBytes(store: string, key: string, value: Uint8Array): number {
  return utf8ByteLength(store) + utf8ByteLength(key) + value.byteLength;
}

export function readNativeGateRecord(raw: Uint8Array | null): NativeGateRecord | undefined {
  if (raw === null) return undefined;
  const decoded: unknown = decodeJson(raw);
  if (
    decoded === null ||
    typeof decoded !== "object" ||
    !("incarnation" in decoded) ||
    typeof decoded.incarnation !== "string" ||
    decoded.incarnation.length === 0 ||
    !("salt" in decoded) ||
    typeof decoded.salt !== "string" ||
    !("lifecycleEpoch" in decoded) ||
    typeof decoded.lifecycleEpoch !== "number" ||
    !Number.isSafeInteger(decoded.lifecycleEpoch) ||
    decoded.lifecycleEpoch < 0 ||
    !("keyId" in decoded) ||
    typeof decoded.keyId !== "string" ||
    !HEX_32.test(decoded.keyId)
  ) {
    throw gatedError("gate_unavailable", "The native replica gate record is corrupt.");
  }
  const record = decoded as NativeGateRecord;
  if (record.principalHash !== null && typeof record.principalHash !== "string") {
    throw gatedError("gate_unavailable", "The native replica gate principal hash is invalid.");
  }
  if (
    record.deniedAt !== null &&
    (typeof record.deniedAt !== "number" || !Number.isSafeInteger(record.deniedAt) || record.deniedAt < 0)
  ) {
    throw gatedError("gate_unavailable", "The native replica gate deny timestamp is invalid.");
  }
  if (
    record.consentDeadline !== null &&
    (typeof record.consentDeadline !== "number" || !Number.isSafeInteger(record.consentDeadline) || record.consentDeadline < 0)
  ) {
    throw gatedError("gate_unavailable", "The native replica gate consent deadline is invalid.");
  }
  return record;
}

export function validNativeGateHmac(
  raw: Uint8Array | null,
  gate: NativeGateRecord,
): { record: NativeGateHmacRecord; secret: Uint8Array } | undefined {
  if (raw === null) return undefined;
  const decoded: unknown = decodeJson(raw);
  if (
    decoded === null ||
    typeof decoded !== "object" ||
    !("v" in decoded) ||
    decoded.v !== 1 ||
    !("incarnation" in decoded) ||
    decoded.incarnation !== gate.incarnation ||
    !("keyId" in decoded) ||
    decoded.keyId !== gate.keyId ||
    !HEX_32.test(String(decoded.keyId)) ||
    !("secretHex" in decoded) ||
    typeof decoded.secretHex !== "string" ||
    !POINTER_HEX_64.test(decoded.secretHex)
  ) {
    return undefined;
  }
  const record = decoded as NativeGateHmacRecord;
  return { record, secret: hexToBytes(record.secretHex) };
}

export function readGatePointer(markers: NativeLifecycleMarkerStore): NativeGatePointer | null {
  try {
    const raw = markers.getItem(REPLICA_NATIVE_GATE_POINTER);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== "object") throw new Error("Invalid gate pointer.");
    const pointer = value as Partial<NativeGatePointer>;
    if (
      pointer.v !== 1 ||
      typeof pointer.incarnation !== "string" ||
      pointer.incarnation.length === 0 ||
      typeof pointer.lifecycleEpoch !== "number" ||
      !Number.isSafeInteger(pointer.lifecycleEpoch) ||
      pointer.lifecycleEpoch < 0 ||
      (pointer.principalDigest !== null &&
        (typeof pointer.principalDigest !== "string" || !POINTER_HEX_64.test(pointer.principalDigest))) ||
      (pointer.deniedAt !== null &&
        (typeof pointer.deniedAt !== "number" || !Number.isSafeInteger(pointer.deniedAt) || pointer.deniedAt < 0)) ||
      (pointer.consentDeadline !== null &&
        (typeof pointer.consentDeadline !== "number" ||
          !Number.isSafeInteger(pointer.consentDeadline) ||
          pointer.consentDeadline < 0)) ||
      typeof pointer.pendingIntents !== "boolean"
    ) {
      throw new Error("Invalid gate pointer fields.");
    }
    if (pointer.principalDigest !== null && pointer.consentDeadline === null) {
      throw new Error("Active gate pointer requires a consent deadline.");
    }
    return pointer as NativeGatePointer;
  } catch (error) {
    if (error instanceof Error && error.message.includes("tombstone")) throw error;
    throw gatedError("gate_unavailable", "The native replica gate pointer cannot be read.");
  }
}

function writeGatePointer(markers: NativeLifecycleMarkerStore, pointer: NativeGatePointer): void {
  try {
    const serialized = JSON.stringify(pointer);
    markers.setItem(REPLICA_NATIVE_GATE_POINTER, serialized);
    if (markers.getItem(REPLICA_NATIVE_GATE_POINTER) !== serialized) {
      throw new Error("The native replica gate pointer was not persisted.");
    }
  } catch {
    throw gatedError("gate_unavailable", "The native replica gate pointer cannot be written.");
  }
}

function clearGatePointer(markers: NativeLifecycleMarkerStore): void {
  try {
    markers.removeItem(REPLICA_NATIVE_GATE_POINTER);
    if (markers.getItem(REPLICA_NATIVE_GATE_POINTER) !== null) {
      throw new Error("The native replica gate pointer was not cleared.");
    }
  } catch {
    throw gatedError("gate_unavailable", "The native replica gate pointer cannot be cleared.");
  }
}

function quotaUsageOf(raw: Uint8Array | null): number {
  if (raw === null) return 0;
  const parsed: unknown = decodeJson(raw);
  if (parsed === null || typeof parsed !== "object" || !("bytes" in parsed)) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The native replica quota row is corrupt.");
  }
  return checkedQuotaBytes((parsed as { bytes: unknown }).bytes);
}

/**
 * Shared atomic partition erase operation builder used by both `purge()` and
 * lifecycle `erasePending()`. Erases all entries and blobs matching `${partitionId}\0`
 * (requiring `ReplicaStorageBackendHandle.list()` byte-exact UTF-8 prefix matching with
 * embedded NUL support), replaces live metadata with a `purged: true` tombstone,
 * removes the partition index entry, updates quota accounting, and optionally removes
 * a purge intent in ONE backend `write(ops)` transaction.
 */
export async function buildErasePartitionOps(
  handle: ReplicaStorageBackendHandle,
  partitionId: string,
  options: { intentId?: string } = {},
): Promise<{ ops: ReplicaBackendWriteOp[]; removedBytes: number }> {
  // Relies on the ReplicaStorageBackendHandle.list() byte-exact UTF-8 prefix contract for embedded NUL keys.
  const [metaRaw, partitionEntries, partitionBlobs, totalQuotaRaw, partitionQuotaRaw] = await Promise.all([
    handle.get(KV_STORES.meta, partitionId),
    handle.list(KV_STORES.entries, { prefix: `${partitionId}\0` }),
    handle.list(KV_STORES.blobs, { prefix: `${partitionId}\0` }),
    handle.get(KV_STORES.quota, "total"),
    handle.get(KV_STORES.quota, `partition:${partitionId}`),
  ]);

  let oldMeta:
    | { pid: string; revision: number; generation: number; purged?: boolean }
    | undefined;
  let oldMetaBytes = 0;
  if (metaRaw !== null) {
    const parsed: unknown = decodeJson(metaRaw);
    if (
      parsed === null ||
      typeof parsed !== "object" ||
      !("pid" in parsed) ||
      parsed.pid !== partitionId ||
      !("revision" in parsed) ||
      typeof parsed.revision !== "number" ||
      !Number.isSafeInteger(parsed.revision) ||
      parsed.revision < 0 ||
      !("generation" in parsed) ||
      typeof parsed.generation !== "number" ||
      !Number.isSafeInteger(parsed.generation) ||
      parsed.generation < 0
    ) {
      throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The native replica metadata is invalid.");
    }
    oldMeta = parsed as { pid: string; revision: number; generation: number; purged?: boolean };
    oldMetaBytes = nativeRowBytes(KV_STORES.meta, partitionId, metaRaw);
  }

  let erasedRowsBytes = 0;
  const ops: ReplicaBackendWriteOp[] = [];
  for (const row of partitionEntries) {
    erasedRowsBytes += nativeRowBytes(KV_STORES.entries, row.key, row.value);
    ops.push({ op: "delete", store: KV_STORES.entries, key: row.key });
  }
  for (const row of partitionBlobs) {
    erasedRowsBytes += nativeRowBytes(KV_STORES.blobs, row.key, row.value);
    ops.push({ op: "delete", store: KV_STORES.blobs, key: row.key });
  }

  let removedBytes = erasedRowsBytes;
  if (oldMeta !== undefined) {
    if (oldMeta.purged === true) {
      if (erasedRowsBytes !== 0) {
        throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "An erased replica still owns rows.");
      }
      removedBytes = 0;
    } else {
      const tombstoneMeta = {
        pid: partitionId,
        revision: oldMeta.revision + 1,
        generation: oldMeta.generation + 1,
        coverageCode: 0 as const,
        syncedThroughEpoch: 0,
        keys: 0,
        contentMissing: 0,
        tombstones: 0,
        contentBytes: 0,
        purged: true as const,
      };
      const encodedTombstone = encodeJson(tombstoneMeta);
      const tombstoneBytes = nativeRowBytes(KV_STORES.meta, partitionId, encodedTombstone);
      removedBytes = oldMetaBytes + erasedRowsBytes - tombstoneBytes;
      ops.push({ op: "put", store: KV_STORES.meta, key: partitionId, value: encodedTombstone });
    }
  }

  ops.push({ op: "delete", store: KV_STORES.partitions, key: partitionId });

  if (partitionQuotaRaw !== null && removedBytes !== 0) {
    const partitionUsed = quotaUsageOf(partitionQuotaRaw);
    const totalUsed = quotaUsageOf(totalQuotaRaw);
    const credit = Math.min(partitionUsed, Math.max(0, removedBytes));
    if (credit > 0) {
      const nextPartition = partitionUsed - credit;
      const nextTotal = Math.max(0, totalUsed - credit);
      ops.push({ op: "put", store: KV_STORES.quota, key: "total", value: encodeJson({ bytes: nextTotal }) });
      if (nextPartition === 0) {
        ops.push({ op: "delete", store: KV_STORES.quota, key: `partition:${partitionId}` });
      } else {
        ops.push({
          op: "put",
          store: KV_STORES.quota,
          key: `partition:${partitionId}`,
          value: encodeJson({ bytes: nextPartition }),
        });
      }
    }
  }

  if (options.intentId !== undefined) {
    ops.push({ op: "delete", store: KV_STORES.purgeIntents, key: options.intentId });
  }

  return { ops, removedBytes };
}

/**
 * Main-thread `ReplicaLifecycleGate` and `NativeGateGuard` backed by a native
 * `ReplicaStorageBackend` and an out-of-DB `NativeLifecycleMarkerStore`.
 */
export function createNativeReplicaLifecycle(options: NativeReplicaLifecycleOptions): NativeReplicaLifecycle {
  if (options.backend.kind !== "native-sqlite") {
    throw new ReplicaError(
      ReplicaErrorCode.INVALID_ARGUMENT,
      'createNativeReplicaLifecycle requires an encrypted "native-sqlite" backend.',
    );
  }
  if (options.session !== undefined && options.session.backend !== options.backend) {
    throw new ReplicaError(
      ReplicaErrorCode.INVALID_ARGUMENT,
      "createNativeReplicaLifecycle requires options.session to share options.backend.",
    );
  }
  const markers = options.markers ?? browserMarkerStore();
  const now = options.now ?? Date.now;
  const session =
    options.session ??
    new NativeBackendSession(options.backend, {
      ...(options.defaultMaxBytes === undefined ? {} : { defaultMaxBytes: options.defaultMaxBytes }),
    });
  const gateMutex = new AsyncMutex();
  const expiryObservers = new Set<(stamp: ReplicaSessionStamp) => void>();

  let view: View | undefined;
  let activeAccount: string | null = null;
  let lastDeniedAccount: string | null = null;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let expiryFlight: Promise<ReplicaDenyOutcome> | undefined;

  function checkedNow(): number {
    const at = now();
    if (!Number.isSafeInteger(at) || at < 0) {
      throw gatedError("gate_unavailable", "The replica clock is unavailable.");
    }
    return at;
  }

  function clearExpiryTimer(): void {
    if (expiryTimer !== undefined) {
      clearTimeout(expiryTimer);
      expiryTimer = undefined;
    }
  }

  function deadlineOf(gate: Pick<NativeGateRecord, "consentDeadline">): number {
    const deadline = gate.consentDeadline;
    if (typeof deadline !== "number" || !Number.isSafeInteger(deadline) || deadline < 0) {
      throw gatedError("gate_unavailable", "The account gate has no valid consent deadline.");
    }
    return deadline;
  }

  function armExpiryTimer(): void {
    clearExpiryTimer();
    if (view === undefined) return;
    const delay = Math.max(0, Math.min(view.consentDeadline - checkedNow(), 2_147_483_647));
    expiryTimer = setTimeout(() => {
      expiryTimer = undefined;
      if (view === undefined) return;
      try {
        if (checkedNow() < view.consentDeadline) armExpiryTimer();
        else void expireConsent();
      } catch {
        view = undefined;
      }
    }, delay);
    if (typeof (expiryTimer as { unref?: () => void }).unref === "function") {
      (expiryTimer as { unref: () => void }).unref();
    }
  }

  function adopt(gate: NativeGateRecord, principal: string): ReplicaSessionStamp {
    const normalized = principal.toLowerCase();
    const deadline = deadlineOf(gate);
    const stamp = { incarnation: gate.incarnation, lifecycleEpoch: gate.lifecycleEpoch };
    view = { ...stamp, consentDeadline: deadline, principal: normalized };
    activeAccount = normalized;
    armExpiryTimer();
    return stamp;
  }

  async function readIntentsLocked(account: string): Promise<ReplicaPurgeIntent[]> {
    return session.withHandle(
      account,
      async (handle) => {
        const rows = await handle.list(KV_STORES.purgeIntents);
        return rows.map((row) => decodeJson<ReplicaPurgeIntent>(row.value));
      },
      { action: "Reading replica purge intents" },
    );
  }

  async function wipeFallback(account: string | null): Promise<Extract<ReplicaDenyOutcome, { status: "deleted" | "marker" | "unguarded" }>> {
    try {
      if (account !== null) await session.wipe(account);
      else await session.wipeAll();
      clearGatePointer(markers);
      activeAccount = null;
      lastDeniedAccount = null;
      return { status: "deleted" };
    } catch (error) {
      const code = errorCodeOf(error);
      return setLogoutMarker(markers, now) ? { status: "marker", code } : { status: "unguarded", code };
    }
  }

  async function commitDeny(
    account: string,
    expectedGate: NativeGateRecord,
    callerHash: string,
    tombstone: DenyTombstone,
  ): Promise<ReplicaDenyOutcome> {
    return session.withHandle(
      account,
      async (handle) => {
        const [gateRaw, partitionRows, pendingRows, deviceRaw, firstRows, grantRows, deviceQuotaRaw, totalQuotaRaw] =
          await Promise.all([
            handle.get(KV_STORES.gate, GATE_KEY),
            handle.list(KV_STORES.partitions),
            handle.list(KV_STORES.pending),
            handle.get(KV_STORES.device, DEVICE_KEY),
            handle.list(KV_STORES.device, { prefix: FIRST_INSTALL_KEY_PREFIX }),
            handle.list(KV_STORES.device, { prefix: GRANT_INSTALL_KEY_PREFIX }),
            handle.get(KV_STORES.quota, `partition:${DEVICE_QUOTA_PARTITION_ID}`),
            handle.get(KV_STORES.quota, "total"),
          ]);
        const current = readNativeGateRecord(gateRaw);
        if (
          current === undefined ||
          current.incarnation !== expectedGate.incarnation ||
          current.principalHash !== callerHash ||
          current.lifecycleEpoch !== expectedGate.lifecycleEpoch ||
          current.keyId !== expectedGate.keyId
        ) {
          return { status: "stale" } as const;
        }

        const intents: ReplicaPurgeIntent[] = [];
        const identities = new Set<string>();
        for (const row of partitionRows) {
          const entry = decodeJson<ReplicaPartitionIndexEntry>(row.value);
          if (entry.principalHash !== callerHash) continue;
          intents.push({
            id: entry.partitionId,
            kind: "partition",
            partitionId: entry.partitionId,
            principalHash: callerHash,
            recordedAt: tombstone.deniedAt,
          });
          identities.add(entry.identityKeyHash);
        }
        for (const row of pendingRows) {
          identities.add(row.key);
        }
        for (const identityKeyHash of identities) {
          intents.push({
            id: `pending:${identityKeyHash}`,
            kind: "pending",
            identityKeyHash,
            principalHash: callerHash,
            recordedAt: tombstone.deniedAt,
          });
        }

        const ops: ReplicaBackendWriteOp[] = [];
        for (const intent of intents) {
          ops.push({ op: "put", store: KV_STORES.purgeIntents, key: intent.id, value: encodeJson(intent) });
        }

        let releasedDeviceBytes = 0;
        if (deviceRaw !== null) {
          releasedDeviceBytes += nativeRowBytes(KV_STORES.device, DEVICE_KEY, deviceRaw);
          ops.push({ op: "delete", store: KV_STORES.device, key: DEVICE_KEY });
        }
        ops.push({ op: "delete", store: KV_STORES.device, key: GATE_HMAC_KEY });
        for (const row of firstRows) {
          releasedDeviceBytes += nativeRowBytes(KV_STORES.device, row.key, row.value);
          ops.push({ op: "delete", store: KV_STORES.device, key: row.key });
        }
        for (const row of grantRows) {
          releasedDeviceBytes += nativeRowBytes(KV_STORES.device, row.key, row.value);
          ops.push({ op: "delete", store: KV_STORES.device, key: row.key });
        }

        if (deviceQuotaRaw !== null && releasedDeviceBytes > 0) {
          const deviceUsed = quotaUsageOf(deviceQuotaRaw);
          const totalUsed = quotaUsageOf(totalQuotaRaw);
          const credit = Math.min(deviceUsed, releasedDeviceBytes);
          if (credit > 0) {
            const nextDevice = deviceUsed - credit;
            const nextTotal = Math.max(0, totalUsed - credit);
            ops.push({ op: "put", store: KV_STORES.quota, key: "total", value: encodeJson({ bytes: nextTotal }) });
            if (nextDevice === 0) {
              ops.push({ op: "delete", store: KV_STORES.quota, key: `partition:${DEVICE_QUOTA_PARTITION_ID}` });
            } else {
              ops.push({
                op: "put",
                store: KV_STORES.quota,
                key: `partition:${DEVICE_QUOTA_PARTITION_ID}`,
                value: encodeJson({ bytes: nextDevice }),
              });
            }
          }
        }

        const nextGate: NativeGateRecord = {
          ...current,
          principalHash: null,
          consentDeadline: null,
          lifecycleEpoch: tombstone.epoch,
          deniedAt: tombstone.deniedAt,
        };
        ops.push({ op: "put", store: KV_STORES.gate, key: GATE_KEY, value: encodeJson(nextGate) });

        await handle.write(ops);

        writeGatePointer(markers, {
          v: 1,
          incarnation: nextGate.incarnation,
          lifecycleEpoch: nextGate.lifecycleEpoch,
          principalDigest: null,
          deniedAt: nextGate.deniedAt,
          consentDeadline: null,
          pendingIntents: intents.length > 0,
        });
        activeAccount = null;
        lastDeniedAccount = account;
        return { status: "denied", lifecycleEpoch: nextGate.lifecycleEpoch, intents: intents.length } as const;
      },
      { action: "Committing replica gate denial" },
    );
  }

  async function advanceDeny(
    account: string,
    gate: NativeGateRecord,
    callerHash: string,
    floor: { epoch: number; deniedAt: number | null },
  ): Promise<ReplicaDenyOutcome> {
    const tombstone: DenyTombstone = {
      epoch: floor.epoch + 1,
      deniedAt: Math.max(checkedNow(), (floor.deniedAt ?? -1) + 1),
    };
    if (!Number.isSafeInteger(tombstone.epoch) || !Number.isSafeInteger(tombstone.deniedAt)) {
      throw gatedError("gate_unavailable", "The origin deny tombstone cannot advance.");
    }
    writeTombstone(markers, tombstone);
    try {
      return await commitDeny(account, gate, callerHash, tombstone);
    } catch {
      return wipeFallback(account);
    }
  }

  function notifyConsentExpired(stamp: ReplicaSessionStamp): void {
    try {
      options.onConsentExpired?.(stamp);
    } catch {
      // Observer failures never undo a committed denial.
    }
    for (const observer of expiryObservers) {
      try {
        observer(stamp);
      } catch {
        // Other subscribers continue observing this committed denial.
      }
    }
  }

  async function expireConsentLocked(accountHint?: string): Promise<ReplicaDenyOutcome> {
    const pointer = readGatePointer(markers);
    const tombstone = readTombstone(markers);
    if (pointer === null || pointer.principalDigest === null) return { status: "stale" };
    const deadline = pointer.consentDeadline;
    if (deadline === null || checkedNow() < deadline) return { status: "stale" };
    const stamp: ReplicaSessionStamp = { incarnation: pointer.incarnation, lifecycleEpoch: pointer.lifecycleEpoch };
    view = undefined;
    clearExpiryTimer();

    const account = accountHint?.toLowerCase() ?? activeAccount ?? session.currentAccount();
    if (account === null || nativePrincipalDigest(pointer.incarnation, account) !== pointer.principalDigest) {
      const nextTombstone: DenyTombstone = {
        epoch: Math.max(pointer.lifecycleEpoch, tombstone?.epoch ?? 0) + 1,
        deniedAt: Math.max(checkedNow(), (pointer.deniedAt ?? -1) + 1, (tombstone?.deniedAt ?? -1) + 1),
      };
      writeTombstone(markers, nextTombstone);
      const outcome = await wipeFallback(null);
      if (outcome.status === "deleted") notifyConsentExpired(stamp);
      return outcome;
    }

    const dbState = await session.withHandle(
      account,
      async (handle) => {
        const gate = readNativeGateRecord(await handle.get(KV_STORES.gate, GATE_KEY));
        if (gate === undefined || gate.principalHash === null) return undefined;
        const hmac = validNativeGateHmac(await handle.get(KV_STORES.device, GATE_HMAC_KEY), gate);
        if (hmac === undefined) {
          throw gatedError("gate_unavailable", "The account gate HMAC secret is missing or mismatched.");
        }
        return { gate, callerHash: nativeGateHash(hmac.secret, "principal", account) };
      },
      { action: "Reading expiring replica gate" },
    );
    if (dbState === undefined || dbState.gate.principalHash === null) return { status: "stale" };
    const floor = denyFloor(dbState.gate, tombstone);
    const outcome = await advanceDeny(account, dbState.gate, dbState.callerHash, floor);
    if (outcome.status === "denied" || outcome.status === "deleted") {
      notifyConsentExpired(stamp);
    }
    return outcome;
  }

  async function runExpireConsent(accountHint?: string): Promise<ReplicaDenyOutcome> {
    if (expiryFlight !== undefined) return expiryFlight;
    const flight = gateMutex
      .run(() => expireConsentLocked(accountHint))
      .catch((error: unknown): ReplicaDenyOutcome => ({ status: "unguarded", code: errorCodeOf(error) }))
      .finally(() => {
        if (expiryFlight === flight) expiryFlight = undefined;
      });
    expiryFlight = flight;
    return flight;
  }

  function expireConsent(): Promise<ReplicaDenyOutcome> {
    return runExpireConsent();
  }

  async function erasePendingLocked(signal: AbortSignal): Promise<ReplicaEraseReport> {
    const pointer = readGatePointer(markers);
    const targetAccount = lastDeniedAccount ?? activeAccount ?? session.currentAccount();
    if (targetAccount === null) {
      if (pointer !== null && pointer.principalDigest === null && pointer.pendingIntents) {
        await session.wipeAll();
        clearGatePointer(markers);
        return { erased: ["pending-wipe"], failed: [], remaining: 0 };
      }
      return { erased: [], failed: [], remaining: 0 };
    }

    const intents = await readIntentsLocked(targetAccount);
    const erased: string[] = [];
    const failed: Array<{ id: string; code: string }> = [];
    for (const intent of intents) {
      if (signal.aborted) break;
      try {
        await session.withHandle(
          targetAccount,
          async (handle) => {
            if (intent.kind === "partition") {
              const { ops } = await buildErasePartitionOps(handle, intent.partitionId, { intentId: intent.id });
              await handle.write(ops);
            } else {
              await handle.write([
                { op: "delete", store: KV_STORES.pending, key: intent.identityKeyHash },
                { op: "delete", store: KV_STORES.purgeIntents, key: intent.id },
              ]);
            }
          },
          { signal, action: `Erasing purge intent ${intent.id}` },
        );
        erased.push(intent.id);
      } catch (error) {
        failed.push({ id: intent.id, code: errorCodeOf(error) });
      }
    }

    const remainingIntents = await readIntentsLocked(targetAccount);
    const currentPointer = readGatePointer(markers);
    if (currentPointer !== null && currentPointer.pendingIntents !== (remainingIntents.length > 0)) {
      writeGatePointer(markers, { ...currentPointer, pendingIntents: remainingIntents.length > 0 });
    }
    if (remainingIntents.length === 0 && lastDeniedAccount === targetAccount) {
      lastDeniedAccount = null;
    }
    return { erased, failed, remaining: remainingIntents.length };
  }

  async function establishSessionStamp(
    principal: string,
    o: { consentAnchor: ReplicaConsentAnchor },
  ): Promise<ReplicaSessionStamp> {
    return gateMutex.run(async () => {
      const account = principal.toLowerCase();
      const tombstone = readTombstone(markers);
      if (logoutMarkerSet(markers)) {
        throw gatedError("logout_pending", "A logout is still pending on this origin.");
      }
      assertValidConsentAnchor(o.consentAnchor);
      const issuedAt = Math.min(o.consentAnchor.at, checkedNow());
      const pointer = readGatePointer(markers);
      if (pointer !== null) {
        denyFloor(pointer, tombstone);
        if (pointer.pendingIntents) {
          throw gatedError("purge_pending", "A purge is still pending on this origin.");
        }
        if (
          pointer.principalDigest !== null &&
          nativePrincipalDigest(pointer.incarnation, account) !== pointer.principalDigest
        ) {
          throw gatedError("principal_mismatch", "The origin is bound to another account.");
        }
      }
      if (tombstone !== null && issuedAt <= tombstone.deniedAt) {
        throw gatedError("stamp_stale", "This sign-in predates the last sign-out.");
      }
      assertTombstoneWritable(markers);

      const established = await session.withHandle(
        account,
        async (handle) => {
          const intents = await handle.list(KV_STORES.purgeIntents);
          if (intents.length > 0) {
            throw gatedError("purge_pending", "A purge is still pending on this origin.");
          }
          const current = readNativeGateRecord(await handle.get(KV_STORES.gate, GATE_KEY));
          const floor = denyFloor(current, tombstone);
          if (floor.deniedAt !== null && issuedAt <= floor.deniedAt) {
            throw gatedError("stamp_stale", "This sign-in predates the last sign-out.");
          }

          if (current === undefined || current.principalHash === null) {
            const incarnation = crypto.randomUUID();
            const keyId = randomHex(16);
            const secretHex = randomHex(32);
            const secret = hexToBytes(secretHex);
            const principalHash = nativeGateHash(secret, "principal", account);
            const deadline = issuedAt + CONSENT_WINDOW_MS;
            if (!Number.isSafeInteger(deadline)) {
              throw gatedError("not_established", "The consent deadline is invalid.");
            }
            const created: NativeGateRecord = {
              incarnation,
              salt: randomHex(32),
              principalHash,
              lifecycleEpoch: floor.epoch,
              deniedAt: floor.deniedAt,
              keyId,
              consentDeadline: deadline,
            };
            const hmacRecord: NativeGateHmacRecord = {
              v: 1,
              incarnation,
              keyId,
              secretHex,
            };
            await handle.write([
              { op: "put", store: KV_STORES.device, key: GATE_HMAC_KEY, value: encodeJson(hmacRecord) },
              { op: "put", store: KV_STORES.gate, key: GATE_KEY, value: encodeJson(created) },
            ]);
            return { status: "active" as const, gate: created };
          }

          const hmac = validNativeGateHmac(await handle.get(KV_STORES.device, GATE_HMAC_KEY), current);
          if (hmac === undefined) {
            throw gatedError("gate_unavailable", "The account gate encryption keys are missing or mismatched.");
          }
          const expectedHash = nativeGateHash(hmac.secret, "principal", account);
          if (current.principalHash !== expectedHash) {
            throw gatedError("principal_mismatch", "The origin is bound to another account.");
          }
          if (checkedNow() >= deadlineOf(current)) {
            return { status: "expired" as const, gate: current };
          }
          return { status: "active" as const, gate: current };
        },
        { action: "Establishing replica session stamp" },
      );

      if (established.status === "expired") {
        await expireConsentLocked(account);
        throw new ReplicaError(ReplicaErrorCode.CONSENT_EXPIRED, "The account consent has expired.");
      }

      const gate = established.gate;
      writeGatePointer(markers, {
        v: 1,
        incarnation: gate.incarnation,
        lifecycleEpoch: gate.lifecycleEpoch,
        principalDigest: nativePrincipalDigest(gate.incarnation, account),
        deniedAt: gate.deniedAt,
        consentDeadline: deadlineOf(gate),
        pendingIntents: false,
      });
      return adopt(gate, account);
    });
  }

  async function restoreSessionStamp(
    principal: string,
    persisted: ReplicaSessionStamp | undefined,
  ): Promise<ReplicaSessionStamp> {
    return gateMutex.run(async () => {
      const account = principal.toLowerCase();
      const tombstone = readTombstone(markers);
      const pointer = readGatePointer(markers);
      if (pointer !== null) {
        denyFloor(pointer, tombstone);
      }
      if (pointer === null || persisted === undefined) {
        throw gatedError("not_established", "No session stamp is established for this origin.");
      }
      if (!isValidPersistedStamp(persisted)) {
        throw gatedError("stamp_stale", "The persisted replica stamp is malformed.");
      }
      if (persisted.incarnation !== pointer.incarnation || persisted.lifecycleEpoch !== pointer.lifecycleEpoch) {
        throw gatedError("stamp_stale", "The persisted session stamp is stale.");
      }
      if (pointer.principalDigest === null) {
        throw gatedError("principal_mismatch", "The origin has no active account.");
      }
      if (nativePrincipalDigest(pointer.incarnation, account) !== pointer.principalDigest) {
        throw gatedError("principal_mismatch", "The origin is bound to another account.");
      }
      if (logoutMarkerSet(markers)) {
        throw gatedError("logout_pending", "A logout is still pending on this origin.");
      }
      if (pointer.pendingIntents) {
        throw gatedError("purge_pending", "A purge is still pending on this origin.");
      }
      assertTombstoneWritable(markers);

      const gate = await session.withHandle(
        account,
        async (handle) => {
          const record = readNativeGateRecord(await handle.get(KV_STORES.gate, GATE_KEY));
          denyFloor(record, tombstone);
          if (record === undefined) {
            throw gatedError("not_established", "No session stamp is established for this origin.");
          }
          if (record.incarnation !== persisted.incarnation || record.lifecycleEpoch !== persisted.lifecycleEpoch) {
            throw gatedError("stamp_stale", "The persisted session stamp is stale.");
          }
          if (record.principalHash === null) {
            throw gatedError("principal_mismatch", "The origin has no active account.");
          }
          const hmac = validNativeGateHmac(await handle.get(KV_STORES.device, GATE_HMAC_KEY), record);
          if (hmac === undefined) {
            throw gatedError("gate_unavailable", "The account gate encryption keys are missing or mismatched.");
          }
          if (nativeGateHash(hmac.secret, "principal", account) !== record.principalHash) {
            throw gatedError("principal_mismatch", "The origin is bound to another account.");
          }
          const intents = await handle.list(KV_STORES.purgeIntents);
          if (intents.length > 0) {
            throw gatedError("purge_pending", "A purge is still pending on this origin.");
          }
          return record;
        },
        { action: "Restoring replica session stamp" },
      );

      if (checkedNow() >= deadlineOf(gate)) {
        await expireConsentLocked(account);
        throw new ReplicaError(ReplicaErrorCode.CONSENT_EXPIRED, "The account consent has expired.");
      }
      return adopt(gate, account);
    });
  }

  async function activationAllowed(next: string): Promise<boolean> {
    try {
      if (logoutMarkerSet(markers)) return false;
      const tombstone = readTombstone(markers);
      const pointer = readGatePointer(markers);
      if (pointer === null || pointer.principalDigest === null) return false;
      denyFloor(pointer, tombstone);
      const account = next.toLowerCase();
      if (pointer.consentDeadline !== null && checkedNow() >= pointer.consentDeadline) {
        await expireConsent();
        return false;
      }
      if (nativePrincipalDigest(pointer.incarnation, account) !== pointer.principalDigest) return false;
      if (pointer.pendingIntents) return false;

      return await session.withHandle(
        account,
        async (handle) => {
          const gate = readNativeGateRecord(await handle.get(KV_STORES.gate, GATE_KEY));
          denyFloor(gate, tombstone);
          if (gate === undefined || gate.principalHash === null) return false;
          if (checkedNow() >= deadlineOf(gate)) return false;
          const hmac = validNativeGateHmac(await handle.get(KV_STORES.device, GATE_HMAC_KEY), gate);
          if (hmac === undefined) return false;
          const hash = nativeGateHash(hmac.secret, "principal", account);
          if (hash !== gate.principalHash) return false;
          const rows = await handle.list(KV_STORES.purgeIntents);
          return rows.every((row) => decodeJson<ReplicaPurgeIntent>(row.value).principalHash === hash);
        },
        { action: "Checking replica activation" },
      );
    } catch {
      return false;
    }
  }

  function checkDelivery(stamp: ReplicaSessionStamp): ReplicaDeliveryDecision {
    if (stamp === undefined) return { status: "gated", gate: "not_established" };
    if (view === undefined) return { status: "gated", gate: "stamp_stale" };
    if (view.incarnation !== stamp.incarnation || view.lifecycleEpoch !== stamp.lifecycleEpoch) {
      return { status: "gated", gate: "stamp_stale" };
    }
    try {
      const tombstone = readTombstone(markers);
      if (logoutMarkerSet(markers)) return { status: "gated", gate: "logout_pending" };
      const pointer = readGatePointer(markers);
      if (
        pointer === null ||
        pointer.principalDigest === null ||
        pointer.incarnation !== stamp.incarnation ||
        pointer.lifecycleEpoch !== stamp.lifecycleEpoch
      ) {
        return { status: "gated", gate: "stamp_stale" };
      }
      if (pointer.pendingIntents) return { status: "gated", gate: "purge_pending" };
      if (tombstone === null && stamp.lifecycleEpoch !== 0) return { status: "gated", gate: "gate_unavailable" };
      if (tombstone !== null && stamp.lifecycleEpoch < tombstone.epoch) return { status: "gated", gate: "stamp_stale" };
      if (checkedNow() >= view.consentDeadline) return { status: "consent_expired", code: "CONSENT_EXPIRED" };
      return { status: "allow" };
    } catch {
      return { status: "gated", gate: "gate_unavailable" };
    }
  }

  function consentDeadline(stamp: ReplicaSessionStamp): number | null {
    return view !== undefined && checkDelivery(stamp).status === "allow" ? view.consentDeadline : null;
  }

  function deliverable(stamp: ReplicaSessionStamp): boolean {
    return checkDelivery(stamp).status === "allow";
  }

  async function denyLocked(input: ReplicaDenyInput): Promise<ReplicaDenyOutcome> {
    if (input.reason === "account_switch" && input.next === undefined) {
      throw new Error("account_switch requires the next principal");
    }
    const account = input.principal.toLowerCase();
    const tombstone = readTombstone(markers);
    const pointer = readGatePointer(markers);
    if (pointer === null || pointer.principalDigest === null) return { status: "stale" };
    if (nativePrincipalDigest(pointer.incarnation, account) !== pointer.principalDigest) {
      return { status: "stale" };
    }
    const state = await session.withHandle(
      account,
      async (handle) => {
        const gate = readNativeGateRecord(await handle.get(KV_STORES.gate, GATE_KEY));
        if (gate === undefined || gate.principalHash === null) return undefined;
        const floor = denyFloor(gate, tombstone);
        const hmac = validNativeGateHmac(await handle.get(KV_STORES.device, GATE_HMAC_KEY), gate);
        if (hmac === undefined) {
          throw gatedError("gate_unavailable", "The account gate encryption keys are missing or mismatched.");
        }
        const callerHash = nativeGateHash(hmac.secret, "principal", account);
        if (callerHash !== gate.principalHash) return undefined;
        return { gate, callerHash, floor };
      },
      { action: "Reading replica gate for denial" },
    );
    if (state === undefined) return { status: "stale" };
    return advanceDeny(account, state.gate, state.callerHash, state.floor);
  }

  async function deny(input: ReplicaDenyInput): Promise<ReplicaDenyOutcome> {
    if (view?.principal === input.principal.toLowerCase()) {
      view = undefined;
      clearExpiryTimer();
    }
    try {
      return await gateMutex.run(() => denyLocked(input));
    } catch (error) {
      return { status: "unguarded", code: errorCodeOf(error) };
    }
  }

  function erasePending(o: { signal: AbortSignal }): Promise<ReplicaEraseReport> {
    return gateMutex.run(() => erasePendingLocked(o.signal), o.signal);
  }

  async function eraseLocalCopyLocked(signal: AbortSignal): Promise<ReplicaLocalEraseOutcome> {
    const marker = logoutMarkerSet(markers);
    const tombstone = readTombstone(markers);
    if (marker && tombstone === null) {
      return { status: "refused", code: "gate_unavailable" };
    }
    if (!marker) {
      const pointer = readGatePointer(markers);
      const denied =
        pointer === null ||
        pointer.principalDigest === null ||
        (tombstone !== null && pointer.lifecycleEpoch < tombstone.epoch);
      if (!denied) return { status: "refused", code: "principal_active" };
      if (pointer !== null && pointer.pendingIntents && lastDeniedAccount !== null) {
        try {
          await erasePendingLocked(signal);
        } catch {
          // wipeAll below deletes all backend storage cleanly.
        }
      }
    }
    if (signal.aborted) {
      return { status: "failed", code: "ABORTED", marker: logoutMarkerSet(markers) };
    }
    try {
      await session.wipeAll();
    } catch (error) {
      const code = errorCodeOf(error);
      return {
        status: "failed",
        code,
        marker: marker || (tombstone !== null && setLogoutMarker(markers, now)),
      };
    }
    activeAccount = null;
    lastDeniedAccount = null;
    try {
      clearGatePointer(markers);
    } catch {
      return { status: "failed", code: "STORAGE_ERROR", marker: marker };
    }
    if (marker && !clearLogoutMarker(markers)) {
      return { status: "failed", code: "STORAGE_ERROR", marker: true };
    }
    return { status: "erased" };
  }

  async function eraseLocalCopy(o: { signal: AbortSignal }): Promise<ReplicaLocalEraseOutcome> {
    try {
      return await gateMutex.run(() => eraseLocalCopyLocked(o.signal), o.signal);
    } catch (error) {
      const code = errorCodeOf(error);
      return error !== null && typeof error === "object" && "code" in error && error.code === ReplicaErrorCode.GATED
        ? { status: "refused", code }
        : { status: "failed", code, marker: logoutMarkerSet(markers) };
    }
  }

  async function recover({ signal }: { signal: AbortSignal }): Promise<ReplicaEraseReport> {
    try {
      return await gateMutex.run(async () => {
        if (logoutMarkerSet(markers)) {
          if (readTombstone(markers) === null) {
            throw gatedError("gate_unavailable", "The pending logout has no deny tombstone.");
          }
          const wiped = await wipeFallback(null);
          if (wiped.status !== "deleted") {
            return { erased: [], failed: [{ id: "database", code: wiped.code }], remaining: 1 };
          }
          if (!clearLogoutMarker(markers)) {
            return { erased: [], failed: [{ id: "marker", code: "STORAGE_ERROR" }], remaining: 1 };
          }
          return { erased: ["database"], failed: [], remaining: 0, consentExpired: false };
        }

        const tombstone = readTombstone(markers);
        const pointer = readGatePointer(markers);
        if (pointer !== null && tombstone !== null && pointer.lifecycleEpoch < tombstone.epoch) {
          const wiped = await wipeFallback(activeAccount ?? lastDeniedAccount ?? session.currentAccount());
          if (wiped.status !== "deleted") {
            return { erased: [], failed: [{ id: "database", code: wiped.code }], remaining: 1 };
          }
        }

        const expiry = await expireConsentLocked();
        if (expiry.status === "marker" || expiry.status === "unguarded") {
          return { erased: [], failed: [{ id: "expiry", code: expiry.code }], remaining: 1 };
        }

        const pass = await erasePendingLocked(signal);
        return {
          erased: pass.erased,
          failed: pass.failed,
          remaining: pass.remaining,
          consentExpired: expiry.status === "denied" || expiry.status === "deleted",
        };
      }, signal);
    } catch (error) {
      return { erased: [], failed: [{ id: "recover", code: errorCodeOf(error) }], remaining: 1 };
    }
  }

  async function pendingPurge(): Promise<ReplicaPurgeIntent[]> {
    const pointer = readGatePointer(markers);
    const account = lastDeniedAccount ?? activeAccount ?? session.currentAccount();
    if (account !== null) {
      const intents = await readIntentsLocked(account);
      if (intents.length > 0) return intents;
    }
    if (pointer !== null && pointer.principalDigest === null && pointer.pendingIntents) {
      return [
        {
          id: "pending-wipe",
          kind: "pending",
          identityKeyHash: "pending-wipe",
          principalHash: "",
          recordedAt: pointer.deniedAt ?? 0,
        },
      ];
    }
    return [];
  }

  const guard: NativeGateGuard = {
    async snapshot(account, snapshotOptions) {
      const normalized = account.toLowerCase();
      const pointer = readGatePointer(markers);
      if (pointer === null) return null;
      const expectedStamp = snapshotOptions?.stamp;
      if (expectedStamp !== undefined) {
        if (
          pointer.incarnation !== expectedStamp.incarnation ||
          pointer.lifecycleEpoch !== expectedStamp.lifecycleEpoch ||
          pointer.principalDigest === null
        ) {
          throw refusal("stamp_stale");
        }
      } else if (pointer.principalDigest === null) {
        return null;
      }
      if (nativePrincipalDigest(pointer.incarnation, normalized) !== pointer.principalDigest) {
        throw refusal("principal_mismatch");
      }
      return session.withHandle(
        normalized,
        async (handle) => {
          const gate = readNativeGateRecord(await handle.get(KV_STORES.gate, GATE_KEY));
          if (gate === undefined) return null;
          if (expectedStamp !== undefined) {
            if (
              gate.incarnation !== expectedStamp.incarnation ||
              gate.lifecycleEpoch !== expectedStamp.lifecycleEpoch ||
              gate.principalHash === null
            ) {
              throw refusal("stamp_stale");
            }
          } else if (gate.principalHash === null) {
            return null;
          }
          const deadline = deadlineOf(gate);
          const hmac = validNativeGateHmac(await handle.get(KV_STORES.device, GATE_HMAC_KEY), gate);
          if (hmac === undefined) throw refusal("gate_unavailable");
          if (nativeGateHash(hmac.secret, "principal", normalized) !== gate.principalHash) {
            throw refusal("principal_mismatch");
          }
          return {
            incarnation: gate.incarnation,
            salt: gate.salt,
            lifecycleEpoch: gate.lifecycleEpoch,
            keyId: gate.keyId,
            hmacSecret: hmac.secret,
            consentDeadline: deadline,
          };
        },
        { action: "Snapshotting native replica gate" },
      );
    },

    async run(account, access, fn) {
      if (access === null || typeof access !== "object" || access.stamp === null || typeof access.stamp !== "object") {
        throw refusal("not_established");
      }
      if (
        typeof access.principalHash !== "string" ||
        typeof access.keyId !== "string" ||
        !HEX_32.test(access.keyId)
      ) {
        throw refusal("gate_unavailable");
      }
      const normalized = account.toLowerCase();
      try {
        return await session.withHandle(
          normalized,
          async (handle) => {
            if (logoutMarkerSet(markers)) throw refusal("logout_pending");
            const tombstone = readTombstone(markers);
            const [gateRaw, hmacRaw, partitionIntentRaw, identityIntentRaw] = await Promise.all([
              handle.get(KV_STORES.gate, GATE_KEY),
              handle.get(KV_STORES.device, GATE_HMAC_KEY),
              access.partitionId === undefined
                ? Promise.resolve(null)
                : handle.get(KV_STORES.purgeIntents, access.partitionId),
              access.identityKeyHash === undefined
                ? Promise.resolve(null)
                : handle.get(KV_STORES.purgeIntents, `pending:${access.identityKeyHash}`),
            ]);
            const gate = readNativeGateRecord(gateRaw);
            if (gate === undefined) throw refusal("not_established");
            if (
              gate.incarnation !== access.incarnation ||
              gate.incarnation !== access.stamp.incarnation ||
              gate.lifecycleEpoch !== access.stamp.lifecycleEpoch ||
              gate.keyId !== access.keyId ||
              gate.principalHash === null
            ) {
              throw refusal("stamp_stale");
            }
            denyFloor(gate, tombstone);
            if (gate.principalHash !== access.principalHash) throw refusal("principal_mismatch");
            const hmac = validNativeGateHmac(hmacRaw, gate);
            if (hmac === undefined) throw refusal("gate_unavailable");
            if (partitionIntentRaw !== null || identityIntentRaw !== null) throw refusal("purge_pending");
            if (checkedNow() >= deadlineOf(gate)) {
              throw new ReplicaError(ReplicaErrorCode.CONSENT_EXPIRED, "The account consent has expired.");
            }
            return fn({ handle, gate, hmacSecret: hmac.secret });
          },
          { action: "Running guarded native replica operation" },
        );
      } catch (error) {
        if (error !== null && typeof error === "object" && "code" in error && error.code === ReplicaErrorCode.CONSENT_EXPIRED) {
          const outcome = await runExpireConsent(normalized);
          if (outcome.status === "marker" || outcome.status === "unguarded") {
            throw refusal("gate_unavailable");
          }
          if (outcome.status === "stale") {
            const pointer = readGatePointer(markers);
            if (
              pointer !== null &&
              pointer.incarnation === access.incarnation &&
              (pointer.lifecycleEpoch <= access.stamp.lifecycleEpoch || pointer.principalDigest !== null)
            ) {
              throw refusal("gate_unavailable");
            }
          }
        }
        throw error;
      }
    },

    readDeviceRecord<T>(account: string, access: ReplicaGateAccess & { keyId: string }, key: string): Promise<T | undefined> {
      return guard.run(account, access, async ({ handle }) => {
        const raw = await handle.get(KV_STORES.device, key);
        return raw === null ? undefined : decodeJson<T>(raw);
      });
    },
  };

  const lifecycle: NativeReplicaLifecycle = {
    kind: "indexeddb",
    session,
    guard,
    markers,
    recover,
    expireConsent,
    checkDelivery,
    consentDeadline,
    subscribeConsentExpired(listener) {
      expiryObservers.add(listener);
      return () => {
        expiryObservers.delete(listener);
      };
    },
    establishSessionStamp,
    restoreSessionStamp,
    activationAllowed,
    deliverable,
    deny,
    erasePending,
    eraseLocalCopy,
    pendingPurge,
    dispose: clearExpiryTimer,
  };
  Object.defineProperty(lifecycle, NATIVE_LIFECYCLE_BRAND, { value: true });
  return lifecycle;
}
