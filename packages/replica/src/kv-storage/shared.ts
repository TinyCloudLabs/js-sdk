import { ed25519 } from "@noble/curves/ed25519";
import { hmac } from "@noble/hashes/hmac";
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import {
  canonicalReplicationIdentity,
  replicationIdentityKey,
  type PendingWriteState,
  type ReplicaAccountGate,
  type ReplicaConsentAnchor,
  type ReplicaDevice,
  type ReplicaGrantPolicy,
  type ReplicaLifecycleGate,
  type ReplicaSessionStamp,
  type ReplicationIdentity,
} from "@tinycloud/sdk-services/kv/replication";
import {
  DEFAULT_MIN_FREE_BYTES,
  MAX_GRANT_TTL_MS,
  REPLICA_DENY_TOMBSTONE,
  REPLICA_LOGOUT_MARKER,
} from "@tinycloud/sdk-services/kv/replication/contractConstants";

import { ReplicaError, ReplicaErrorCode, gatedError } from "../errors.js";

export const DEVICE_QUOTA_PARTITION_ID = "device";
export const FIRST_INSTALL_KEY_PREFIX = "firstInstall:";
export const GRANT_INSTALL_KEY_PREFIX = "grantInstall:";
export const REPLICA_NATIVE_GATE_POINTER = "tinycloud-replica:native-gate-pointer";

export type DenyTombstone = { epoch: number; deniedAt: number };

export interface NativeLifecycleMarkerStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const encoder = new TextEncoder();
const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export { bytesToHex, hexToBytes };

/** Generate `byteLength` cryptographically random bytes encoded as lowercase hex. */
export function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/** Adapter over `Storage` (such as `localStorage`) that fails closed when storage is missing or throws. */
export function browserMarkerStore(storage?: Storage): NativeLifecycleMarkerStore {
  const resolveStorage = (): Storage => {
    if (storage !== undefined) return storage;
    if (typeof globalThis.localStorage !== "undefined") return globalThis.localStorage;
    throw new Error("Lifecycle marker storage is unavailable.");
  };
  return {
    getItem(key) {
      return resolveStorage().getItem(key);
    },
    setItem(key, value) {
      resolveStorage().setItem(key, value);
    },
    removeItem(key) {
      resolveStorage().removeItem(key);
    },
  };
}

/** In-memory `NativeLifecycleMarkerStore` for tests and non-DOM hosts, with a read-only fault switch. */
export function createMemoryMarkerStore(): NativeLifecycleMarkerStore & {
  entries(): Map<string, string>;
  setReadOnly(readOnly: boolean): void;
} {
  const data = new Map<string, string>();
  let readOnly = false;
  return {
    getItem(key) {
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      if (readOnly) throw new Error("Marker storage is read-only.");
      data.set(key, value);
    },
    removeItem(key) {
      if (readOnly) throw new Error("Marker storage is read-only.");
      data.delete(key);
    },
    entries() {
      return new Map(data);
    },
    setReadOnly(next) {
      readOnly = next;
    },
  };
}

export function errorCodeOf(error: unknown): string {
  if (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "REPLICA_GATED" &&
    "gate" in error &&
    typeof error.gate === "string"
  ) {
    return error.gate;
  }
  return error !== null && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? error.code
    : "STORAGE_ERROR";
}

/** Fail closed: unreadable marker storage is treated as a pending logout. */
export function logoutMarkerSet(markers: NativeLifecycleMarkerStore): boolean {
  try {
    return markers.getItem(REPLICA_LOGOUT_MARKER) !== null;
  } catch {
    return true;
  }
}

export function setLogoutMarker(markers: NativeLifecycleMarkerStore, now: () => number = Date.now): boolean {
  try {
    const marker = String(now());
    markers.setItem(REPLICA_LOGOUT_MARKER, marker);
    return markers.getItem(REPLICA_LOGOUT_MARKER) === marker;
  } catch {
    return false;
  }
}

export function clearLogoutMarker(markers: NativeLifecycleMarkerStore): boolean {
  try {
    markers.removeItem(REPLICA_LOGOUT_MARKER);
    return markers.getItem(REPLICA_LOGOUT_MARKER) === null;
  } catch {
    return false;
  }
}

/** Missing is valid only before the first deny; malformed or unreadable storage fails closed. */
export function readTombstone(markers: NativeLifecycleMarkerStore): DenyTombstone | null {
  try {
    const stored = markers.getItem(REPLICA_DENY_TOMBSTONE);
    if (stored === null) return null;
    const value: unknown = JSON.parse(stored);
    if (
      value === null ||
      typeof value !== "object" ||
      !("epoch" in value) ||
      typeof value.epoch !== "number" ||
      !Number.isSafeInteger(value.epoch) ||
      value.epoch < 1 ||
      !("deniedAt" in value) ||
      typeof value.deniedAt !== "number" ||
      !Number.isSafeInteger(value.deniedAt) ||
      value.deniedAt < 0 ||
      Object.keys(value).length !== 2
    ) {
      throw new Error("Invalid deny tombstone.");
    }
    return value as DenyTombstone;
  } catch {
    throw gatedError("gate_unavailable", "The origin deny tombstone cannot be read.");
  }
}

export function writeTombstone(markers: NativeLifecycleMarkerStore, value: DenyTombstone): void {
  try {
    const serialized = JSON.stringify(value);
    markers.setItem(REPLICA_DENY_TOMBSTONE, serialized);
    if (markers.getItem(REPLICA_DENY_TOMBSTONE) !== serialized) {
      throw new Error("The deny tombstone was not persisted.");
    }
  } catch {
    throw gatedError("gate_unavailable", "The origin deny tombstone cannot be written.");
  }
}

/** A read-only marker store must not establish a session it could not later deny. */
export function assertTombstoneWritable(markers: NativeLifecycleMarkerStore): void {
  try {
    const stored = markers.getItem(REPLICA_DENY_TOMBSTONE);
    if (stored === null) {
      const probe = `${REPLICA_DENY_TOMBSTONE}:probe`;
      markers.setItem(probe, "1");
      if (markers.getItem(probe) !== "1") throw new Error("The deny tombstone probe was not persisted.");
      markers.removeItem(probe);
    } else {
      markers.setItem(REPLICA_DENY_TOMBSTONE, stored);
      if (markers.getItem(REPLICA_DENY_TOMBSTONE) !== stored) {
        throw new Error("The deny tombstone was not persisted.");
      }
    }
  } catch {
    throw gatedError("gate_unavailable", "The origin deny tombstone cannot be written.");
  }
}

export function denyFloor(
  gate: Pick<ReplicaAccountGate, "lifecycleEpoch" | "deniedAt"> | undefined,
  tombstone: DenyTombstone | null,
): { epoch: number; deniedAt: number | null } {
  if (gate !== undefined && tombstone === null && (gate.lifecycleEpoch > 0 || gate.deniedAt !== null)) {
    throw gatedError("gate_unavailable", "A denied gate has no origin deny tombstone.");
  }
  if (gate !== undefined && tombstone !== null && gate.lifecycleEpoch < tombstone.epoch) {
    throw gatedError("gate_unavailable", "The gate is behind the origin deny tombstone.");
  }
  return {
    epoch: Math.max(gate?.lifecycleEpoch ?? 0, tombstone?.epoch ?? 0),
    deniedAt:
      gate?.deniedAt === null || gate?.deniedAt === undefined
        ? tombstone?.deniedAt ?? null
        : Math.max(gate.deniedAt, tombstone?.deniedAt ?? 0),
  };
}

export function sameStamp(a: ReplicaSessionStamp | undefined, b: ReplicaSessionStamp): boolean {
  return a !== undefined && a.incarnation === b.incarnation && a.lifecycleEpoch === b.lifecycleEpoch;
}

export function isValidPersistedStamp(persisted: unknown): persisted is ReplicaSessionStamp {
  return (
    typeof persisted === "object" &&
    persisted !== null &&
    !Array.isArray(persisted) &&
    Object.keys(persisted).length === 2 &&
    Object.prototype.hasOwnProperty.call(persisted, "incarnation") &&
    Object.prototype.hasOwnProperty.call(persisted, "lifecycleEpoch") &&
    typeof (persisted as ReplicaSessionStamp).incarnation === "string" &&
    (persisted as ReplicaSessionStamp).incarnation.length > 0 &&
    typeof (persisted as ReplicaSessionStamp).lifecycleEpoch === "number" &&
    Number.isSafeInteger((persisted as ReplicaSessionStamp).lifecycleEpoch) &&
    (persisted as ReplicaSessionStamp).lifecycleEpoch >= 0
  );
}

export function assertValidConsentAnchor(anchor: unknown): asserts anchor is ReplicaConsentAnchor {
  if (
    anchor === null ||
    anchor === undefined ||
    typeof anchor !== "object" ||
    !("source" in anchor) ||
    (anchor.source !== "siwe" && anchor.source !== "delegation_iat" && anchor.source !== "delegation_nbf") ||
    !("at" in anchor) ||
    typeof anchor.at !== "number" ||
    !Number.isSafeInteger(anchor.at) ||
    anchor.at < 0
  ) {
    throw gatedError("not_established", "A verified finite consent anchor is required.");
  }
}

export function assertValidGrantPolicy(grantPolicy: unknown): asserts grantPolicy is ReplicaGrantPolicy {
  if (
    grantPolicy === undefined ||
    grantPolicy === null ||
    typeof grantPolicy !== "object" ||
    !("grantTtlMs" in grantPolicy) ||
    typeof grantPolicy.grantTtlMs !== "number" ||
    !Number.isFinite(grantPolicy.grantTtlMs) ||
    grantPolicy.grantTtlMs <= 0 ||
    grantPolicy.grantTtlMs > MAX_GRANT_TTL_MS
  ) {
    throw new ReplicaError(
      ReplicaErrorCode.INVALID_ARGUMENT,
      "A finite, positive grantPolicy.grantTtlMs within the grant TTL limit is required.",
    );
  }
}

export function emptyPendingWriteState(identity: ReplicationIdentity): PendingWriteState {
  return { v: 2, identity: canonicalReplicationIdentity(identity), committedEpoch: 0, seq: 0, records: [] };
}

/** Validate a stored v2 pending-write record and verify it belongs to `expectedIdentityKey`. */
export function parsePendingWriteState(value: unknown, expectedIdentityKey: string): PendingWriteState {
  if (
    value === null ||
    typeof value !== "object" ||
    !("v" in value) ||
    value.v !== 2 ||
    !("identity" in value) ||
    !("committedEpoch" in value) ||
    typeof value.committedEpoch !== "number" ||
    !("seq" in value) ||
    typeof value.seq !== "number" ||
    !("records" in value) ||
    !Array.isArray(value.records)
  ) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The pending-write state is corrupt.");
  }
  let storedKey: string | undefined;
  try {
    storedKey = replicationIdentityKey(value.identity as ReplicationIdentity);
  } catch {
    storedKey = undefined;
  }
  if (storedKey !== expectedIdentityKey) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The pending-write state belongs to a different identity.");
  }
  return value as PendingWriteState;
}

export function checkedQuotaBytes(value: unknown): number {
  if (value === undefined) return 0;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica quota ledger has invalid byte accounting.");
  }
  return value;
}

export function checkedQuotaDelta(delta: number): number {
  if (typeof delta !== "number" || !Number.isSafeInteger(delta)) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica quota delta is not a safe integer.");
  }
  return delta;
}

export function assertQuotaAdmitted(input: {
  totalBytes: number;
  deltaBytes: number;
  maxBytes?: number;
  freeBytes: number | null;
  minFreeBytes?: number;
}): void {
  const delta = checkedQuotaDelta(input.deltaBytes);
  const total = checkedQuotaBytes(input.totalBytes);
  if (delta <= 0) return;
  if (!Number.isSafeInteger(total + delta)) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica quota total overflows safe integer bounds.");
  }
  if (input.maxBytes !== undefined && total + delta > input.maxBytes) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_BUDGET, "The replica page exceeds the origin's byte budget.");
  }
  const minFreeBytes = input.minFreeBytes ?? DEFAULT_MIN_FREE_BYTES;
  if (input.freeBytes !== null && input.freeBytes - delta < minFreeBytes) {
    throw new ReplicaError(ReplicaErrorCode.STORAGE_BUDGET, "The replica page would cross the free-space floor.");
  }
}

export async function purgePendingFor(
  lifecycle: Pick<ReplicaLifecycleGate, "pendingPurge">,
  partitionId: string | null,
  identityKeyHash: string | null,
): Promise<boolean> {
  return (await lifecycle.pendingPurge()).some((intent) =>
    intent.kind === "partition" ? intent.partitionId === partitionId : intent.identityKeyHash === identityKeyHash,
  );
}

export async function recoverLifecycleWithTimeout(
  lifecycle: Pick<ReplicaLifecycleGate, "recover">,
  timeoutMs = 3_000,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const timedOut = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => reject(gatedError("gate_unavailable", "Replica startup recovery timed out; local reads remain unavailable.")),
      { once: true },
    );
  });
  try {
    const report = await Promise.race([lifecycle.recover({ signal: controller.signal }), timedOut]);
    if (report.failed.length > 0 || report.remaining > 0) {
      throw gatedError("purge_pending", "Replica startup recovery did not finish; local reads remain unavailable.");
    }
  } finally {
    clearTimeout(timer);
  }
}

/** UTF-8 byte order for keys, matching SQLite and node `batchGet`. */
export function compareKeyBytes(a: string, b: string): number {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  const limit = Math.min(x.length, y.length);
  for (let index = 0; index < limit; index += 1) {
    if (x[index] !== y[index]) return x[index]! - y[index]!;
  }
  return x.length - y.length;
}

/** Byte-exact UTF-8 prefix match supporting embedded NUL bytes. */
export function hasUtf8Prefix(value: string, prefix: string): boolean {
  if (prefix.length === 0) return true;
  const valueBytes = encoder.encode(value);
  const prefixBytes = encoder.encode(prefix);
  if (valueBytes.length < prefixBytes.length) return false;
  for (let index = 0; index < prefixBytes.length; index += 1) {
    if (valueBytes[index] !== prefixBytes[index]) return false;
  }
  return true;
}

/** Count canonical UTF-8 byte length without allocating an encoded copy. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      i + 1 < value.length &&
      value.charCodeAt(i + 1) >= 0xdc00 &&
      value.charCodeAt(i + 1) <= 0xdfff
    ) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** Domain-separated lowercase-hex HMAC-SHA-256 keyed by the gate's stored HMAC secret. */
export function nativeGateHash(
  secret: Uint8Array,
  domain: "principal" | "identity" | "partition" | "lookup" | "grantInstall",
  material: string,
): string {
  return bytesToHex(hmac(sha256, secret, encoder.encode(`${domain}\0${material}`)));
}

/** Non-secret incarnation-scoped owner digest used by out-of-DB gate pointers. */
export function nativePrincipalDigest(incarnation: string, account: string): string {
  return bytesToHex(sha256(encoder.encode(`native-gate-principal\0${incarnation}\0${account.toLowerCase()}`)));
}

function base58Encode(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let out = "";
  while (value > 0n) {
    out = BASE58_ALPHABET[Number(value % 58n)] + out;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = `1${out}`;
  }
  return out;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Pure-JS Ed25519 replica owner device keypair (`did:key` + OKP JWK). */
export function createEd25519ReplicaDevice(): ReplicaDevice {
  const secret = ed25519.utils.randomPrivateKey();
  const pub = ed25519.getPublicKey(secret);
  const multicodec = new Uint8Array(2 + pub.length);
  multicodec[0] = 0xed;
  multicodec[1] = 0x01;
  multicodec.set(pub, 2);
  const did = `did:key:z${base58Encode(multicodec)}`;
  return {
    did,
    jwk: {
      kty: "OKP",
      crv: "Ed25519",
      x: base64UrlEncode(pub),
      d: base64UrlEncode(secret),
    },
  };
}
