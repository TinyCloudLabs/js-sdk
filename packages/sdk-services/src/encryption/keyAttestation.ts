/**
 * Network key attestation (TC-2518).
 *
 * A node publishes, beside a network or named key's X25519 and ML-KEM-768 public keys, a `keyAttestation`: the hex
 * SHA-256 of both keys with the network, key path, key version and v3 algorithm, signed (Ed25519) by a node of the
 * network over the canonical JSON of the attestation without `nodeSignature`. A client checks it before sealing a v3
 * wrap and uses the keys only when every check passes. There is no classical fallback: a key without a valid
 * attestation is refused.
 */

import { base64Decode, canonicalize, hexEncode, type Json } from "./canonical";
import { decode32 } from "./keyWrap";
import {
  KEY_WRAP_V3_ALG,
  ML_KEM_768_PUBLIC_KEY_BYTES,
  assertKeyWrapV3KemPublicKey,
  type KeyWrapV3RecipientPublic,
} from "./keyWrapV3";
import type { EncryptionCrypto } from "./types";

export const NETWORK_KEY_ATTESTATION_TYPE = "tinycloud.encryption.network-key-attestation/v1" as const;

/** The signed statement a node publishes for a key's two public halves. */
export interface NetworkKeyAttestation {
  type: typeof NETWORK_KEY_ATTESTATION_TYPE;
  networkId: string;
  /** The named key's path; absent for the network key. */
  keyPath?: string;
  keyVersion: number;
  alg: typeof KEY_WRAP_V3_ALG;
  /** Hex SHA-256 of the X25519 public key. */
  publicEncryptionKeyHash: string;
  /** Hex SHA-256 of the ML-KEM-768 encapsulation key. */
  publicKemKeyHash: string;
  /** The signing node's `did:key`. */
  nodeId: string;
  /** Base64 Ed25519 signature by `nodeId`. */
  nodeSignature: string;
}

/** The fields a published key carries for a v3 sender. */
export interface AttestedKeyFields {
  publicEncryptionKey: string;
  publicKemKey?: unknown;
  publicKemKeyHash?: unknown;
  keyAttestation?: unknown;
}

export interface VerifyKeyAttestationInput {
  crypto: Pick<EncryptionCrypto, "sha256" | "verifyNodeSignature">;
  key: AttestedKeyFields;
  networkId: string;
  /** The named key's path; omitted for the network key. */
  keyPath?: string;
  keyVersion: number;
  /** Nodes whose signature is accepted: the network's members, or the identity-checked node for a named key. */
  trustedNodeIds: ReadonlyArray<string>;
}

export class KeyAttestationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyAttestationError";
  }
}

const ATTESTATION_FIELDS = [
  "type", "networkId", "keyVersion", "alg", "publicEncryptionKeyHash", "publicKemKeyHash", "nodeId", "nodeSignature",
];

function decodeKemKey(value: unknown): Uint8Array {
  if (typeof value !== "string") throw new KeyAttestationError("the key has no ML-KEM-768 public key");
  let decoded: Uint8Array;
  try { decoded = base64Decode(value); } catch { throw new KeyAttestationError("the ML-KEM-768 public key is malformed"); }
  if (decoded.length !== ML_KEM_768_PUBLIC_KEY_BYTES) throw new KeyAttestationError("the ML-KEM-768 public key is malformed");
  try { assertKeyWrapV3KemPublicKey(decoded); } catch { throw new KeyAttestationError("the ML-KEM-768 public key is malformed"); }
  return decoded;
}

/**
 * Checks a key's attestation and returns its v3 recipient keys. Throws {@link KeyAttestationError} when the key has
 * no ML-KEM half, its hash or attestation does not match, or the signature is not by a trusted node.
 */
export function verifyKeyAttestation(input: VerifyKeyAttestationInput): KeyWrapV3RecipientPublic {
  const { crypto, key } = input;
  let x25519PublicKey: Uint8Array;
  try { x25519PublicKey = decode32(key.publicEncryptionKey); } catch { throw new KeyAttestationError("the X25519 public key is malformed"); }
  const kemPublicKey = decodeKemKey(key.publicKemKey);
  const kemHash = hexEncode(crypto.sha256(kemPublicKey));
  if (key.publicKemKeyHash !== kemHash) throw new KeyAttestationError("publicKemKeyHash does not match the ML-KEM-768 public key");

  const raw = key.keyAttestation;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new KeyAttestationError("the key has no attestation");
  const attestation = raw as Record<string, unknown>;
  const expectedFields = input.keyPath === undefined ? ATTESTATION_FIELDS : [...ATTESTATION_FIELDS, "keyPath"];
  const fields = Object.keys(attestation);
  if (fields.length !== expectedFields.length || !expectedFields.every((field) => Object.prototype.hasOwnProperty.call(attestation, field))) {
    throw new KeyAttestationError("the attestation has unexpected fields");
  }
  if (
    attestation.type !== NETWORK_KEY_ATTESTATION_TYPE ||
    attestation.alg !== KEY_WRAP_V3_ALG ||
    attestation.networkId !== input.networkId ||
    attestation.keyPath !== input.keyPath ||
    attestation.keyVersion !== input.keyVersion ||
    attestation.publicEncryptionKeyHash !== hexEncode(crypto.sha256(x25519PublicKey)) ||
    attestation.publicKemKeyHash !== kemHash
  ) {
    throw new KeyAttestationError("the attestation does not match the key");
  }
  if (typeof attestation.nodeId !== "string" || !input.trustedNodeIds.includes(attestation.nodeId)) {
    throw new KeyAttestationError("the attestation is not signed by a node of the network");
  }
  if (typeof attestation.nodeSignature !== "string") throw new KeyAttestationError("the attestation signature is invalid");
  const { nodeSignature, ...unsigned } = attestation;
  let signature: Uint8Array;
  try { signature = base64Decode(nodeSignature); } catch { throw new KeyAttestationError("the attestation signature is invalid"); }
  const signed = new TextEncoder().encode(canonicalize(unsigned as Json));
  let valid = false;
  try { valid = crypto.verifyNodeSignature(attestation.nodeId, signed, signature); } catch { valid = false; }
  if (!valid) throw new KeyAttestationError("the attestation signature is invalid");
  return { x25519PublicKey, kemPublicKey };
}
