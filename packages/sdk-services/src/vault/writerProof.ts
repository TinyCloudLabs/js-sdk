/**
 * Writer proofs for network-encrypted vault values (TC-2944).
 *
 * The network envelope is sealed to the network's public key, so anyone can
 * produce one. A writer proof binds the stored value to a writer the space
 * owner authorized: the writer's session key signs the space, the entry name,
 * a per-entry version and the envelope digest, and the proof carries the
 * owner-signed delegation to that key. Readers check it before decrypting and
 * refuse a forged entry, or a version older than one they have already seen.
 */

import { base64Decode, base64Encode, canonicalHashHex, canonicalize, utf8Encode, type Json } from "../encryption/canonical";
import type { InlineEncryptedEnvelope } from "../encryption";

export const VAULT_WRITE_PROOF_TYPE = "tinycloud.vault.write/1";

/** Stored beside the envelope fields of a vault value. */
export interface VaultWriterProof {
  /** Per-entry version: milliseconds since the epoch at the writer, increasing per write. */
  readonly version: number;
  /** The writer's delegation exactly as its session presents it. */
  readonly delegation: string;
  /** Base64 signature by the delegated key over {@link vaultWriteProofPayload}. */
  readonly signature: string;
}

/** The stored value body of a network-encrypted vault entry. */
export type StoredVaultValue = InlineEncryptedEnvelope & { writer?: VaultWriterProof };

/** The highest version a reader has accepted for one entry, and its envelope digest. */
export interface VaultVersionRecord {
  readonly version: number;
  readonly digest: string;
}

/** Remembers accepted versions so an older one is refused later. Keyed by space and entry name. */
export interface VaultVersionStore {
  get(scope: string): VaultVersionRecord | undefined | Promise<VaultVersionRecord | undefined>;
  set(scope: string, record: VaultVersionRecord): void | Promise<void>;
}

/** What one signed write proves, as checked by {@link VaultWriterAuthority.verify}. */
export interface VaultWriteClaim {
  readonly spaceId: string;
  readonly key: string;
  readonly version: number;
  readonly payload: Uint8Array;
  readonly delegation: string;
  readonly signature: Uint8Array;
}

export interface VaultWriterAuthority {
  /** The session's writer, or undefined when it cannot produce a proof readers accept. */
  signer(spaceId: string, key: string): Promise<{
    readonly delegation: string;
    sign(payload: Uint8Array): Promise<Uint8Array>;
  } | undefined>;
  /** True when the delegation authorizes its key to write the entry and the signature is that key's. */
  verify(claim: VaultWriteClaim): Promise<boolean>;
  readonly versions: VaultVersionStore;
  /** Refuse entries without a writer proof. Off by default. */
  readonly requireSigned?: boolean;
}

/** Why a stored value was refused before decryption. */
export type VaultWriterRefusal = "forged" | "rollback" | "unsigned";

/** A value as stored, and the version to remember once the write lands. */
export interface SignedVaultValue {
  readonly value: StoredVaultValue;
  readonly accepted?: VaultVersionRecord;
}

/** The pre-decryption verdict; `verified` is absent when no writer proofs are configured. */
export type VaultValueCheck =
  | { ok: true; envelope: InlineEncryptedEnvelope; verified?: boolean; accepted?: VaultVersionRecord }
  | { ok: false; refusal: VaultWriterRefusal };

/** Writers and readers may spell the owner address in different cases. */
const canonicalSpace = (spaceId: string): string =>
  spaceId.replace(/0x[0-9a-fA-F]{40}/g, (address) => address.toLowerCase());

export function vaultVersionScope(spaceId: string, key: string): string {
  return `${canonicalSpace(spaceId)}\u0000${key}`;
}

/** An in-memory store; the default when no durable store is configured. */
export function createMemoryVaultVersionStore(): VaultVersionStore {
  const records = new Map<string, VaultVersionRecord>();
  return {
    get: (scope) => records.get(scope),
    set: (scope, record) => {
      const current = records.get(scope);
      if (current === undefined || record.version > current.version) records.set(scope, record);
    },
  };
}

/** Hex SHA-256 of the canonical envelope, without any writer proof. */
export function vaultEnvelopeDigest(sha256: (bytes: Uint8Array) => Uint8Array, envelope: InlineEncryptedEnvelope): string {
  const { writer: _writer, ...bare } = envelope as StoredVaultValue;
  return canonicalHashHex(sha256, bare as unknown as Json);
}

/** The exact bytes a writer signs. */
export function vaultWriteProofPayload(spaceId: string, key: string, version: number, digest: string): Uint8Array {
  return utf8Encode(canonicalize({ type: VAULT_WRITE_PROOF_TYPE, space: canonicalSpace(spaceId), key, version, envelope: digest }));
}

/** Sign a new envelope, or return it unchanged when this session has no writer. */
export async function signVaultValue(
  authority: VaultWriterAuthority,
  sha256: (bytes: Uint8Array) => Uint8Array,
  spaceId: string,
  key: string,
  envelope: InlineEncryptedEnvelope,
  now = Date.now(),
): Promise<SignedVaultValue> {
  const signer = await authority.signer(spaceId, key);
  if (signer === undefined) return { value: envelope };
  const seen = await authority.versions.get(vaultVersionScope(spaceId, key));
  const version = Math.max(now, (seen?.version ?? 0) + 1);
  const digest = vaultEnvelopeDigest(sha256, envelope);
  const signature = await signer.sign(vaultWriteProofPayload(spaceId, key, version, digest));
  return {
    value: { ...envelope, writer: { version, delegation: signer.delegation, signature: base64Encode(signature) } },
    accepted: { version, digest },
  };
}

/**
 * Check a stored value before decryption. A value without a proof is accepted
 * as unverified unless strict mode is on or a signed version of the entry was
 * already seen. The accepted version is returned for {@link VaultVersionStore.set}
 * once the value has decrypted.
 */
export async function checkVaultValue(
  authority: VaultWriterAuthority,
  sha256: (bytes: Uint8Array) => Uint8Array,
  spaceId: string,
  key: string,
  stored: StoredVaultValue,
): Promise<VaultValueCheck> {
  const { writer, ...envelope } = stored;
  const seen = await authority.versions.get(vaultVersionScope(spaceId, key));
  if (writer === undefined) {
    return authority.requireSigned === true || seen !== undefined
      ? { ok: false, refusal: "unsigned" }
      : { ok: true, envelope, verified: false };
  }
  if (typeof writer !== "object" || writer === null || !Number.isSafeInteger(writer.version) || writer.version < 0 ||
      typeof writer.delegation !== "string" || typeof writer.signature !== "string") {
    return { ok: false, refusal: "forged" };
  }
  const digest = vaultEnvelopeDigest(sha256, envelope);
  let signature: Uint8Array;
  try {
    signature = base64Decode(writer.signature);
  } catch {
    return { ok: false, refusal: "forged" };
  }
  const payload = vaultWriteProofPayload(spaceId, key, writer.version, digest);
  let valid = false;
  try {
    valid = await authority.verify({ spaceId, key, version: writer.version, payload, delegation: writer.delegation, signature });
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, refusal: "forged" };
  if (seen !== undefined) {
    if (writer.version < seen.version) return { ok: false, refusal: "rollback" };
    if (writer.version === seen.version && digest !== seen.digest) return { ok: false, refusal: "forged" };
  }
  return { ok: true, envelope, verified: true, accepted: { version: writer.version, digest } };
}
