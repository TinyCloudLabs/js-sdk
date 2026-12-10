/*
 * TC-2518. The share recipient's per-request hybrid receiver key (X25519 + ML-KEM-768) and the opener for the node's
 * key wrap v3 response. The frame and key schedule are those of `@tinycloud/sdk-services` keyWrapV3.ts and the node:
 *
 *   "TCW3" || u32be(headerLength) || canonical JSON header || nonce (12) || AES-256-GCM(content key) + tag
 *   key = HKDF-SHA256(ikm = ssM || ssX, salt = header.salt,
 *                     info = "tinycloud.encryption.key-wrap/v3" || ctM || ephemeral || recipientX25519 || SHA-256(recipientKem))
 *
 * The whole prefix and header are the AEAD's associated data.
 */
import { x25519 } from "@noble/curves/ed25519";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { canonicalize, fromBase64Url, toBase64Url } from "@tinycloud/share-envelope";

export const KEY_WRAP_V3_ALG = "x25519-mlkem768-hkdf-aes256gcm/v3";

const MAGIC_V3 = new TextEncoder().encode("TCW3");
const INFO_V3 = new TextEncoder().encode("tinycloud.encryption.key-wrap/v3");
const MAX_HEADER = 65536;
const KEM_SEED_BYTES = 64;
const KEM_CIPHERTEXT_BYTES = 1088;
const HEADER_FIELDS = ["aead", "alg", "ephemeralPublicKey", "kdf", "kem", "kemCiphertext", "keyPath", "keyVersion", "metadata",
  "networkId", "purpose", "recipientKemKeyId", "recipientPublicKey", "salt", "v"].join(",");

/** A one-request hybrid receiver key. Wipe it with {@link wipeHybridReceiverKey} once the response is opened. */
export interface HybridReceiverKey {
  readonly x25519PrivateKey: Uint8Array;
  readonly x25519PublicKey: Uint8Array;
  readonly kemSeed: Uint8Array;
  readonly kemPublicKey: Uint8Array;
}

export function generateHybridReceiverKey(): HybridReceiverKey {
  const x25519PrivateKey = crypto.getRandomValues(new Uint8Array(32));
  const kemSeed = crypto.getRandomValues(new Uint8Array(KEM_SEED_BYTES));
  const { publicKey: kemPublicKey, secretKey } = ml_kem768.keygen(kemSeed);
  secretKey.fill(0);
  return { x25519PrivateKey, x25519PublicKey: x25519.getPublicKey(x25519PrivateKey), kemSeed, kemPublicKey };
}

export function wipeHybridReceiverKey(key: HybridReceiverKey): void {
  key.x25519PrivateKey.fill(0);
  key.kemSeed.fill(0);
}

function toBase64(bytes: Uint8Array): string {
  return toBase64Url(bytes).replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(bytes.length / 3) * 4, "=");
}

function decodeExact(value: unknown, length: number): Uint8Array {
  if (typeof value !== "string") throw new Error("v3 wrapped content key is malformed");
  let decoded: Uint8Array;
  try { decoded = fromBase64Url(value.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")); }
  catch { throw new Error("v3 wrapped content key is malformed"); }
  if (decoded.length !== length || toBase64(decoded) !== value) throw new Error("v3 wrapped content key is malformed");
  return decoded;
}

function equal(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) diff |= left[index]! ^ right[index]!;
  return diff === 0;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

/** The context the node binds into its response wrap: the request's key, as a receiver-key wrap with no metadata. */
export interface ReceiverWrapContext {
  readonly networkId: string;
  readonly keyPath: string;
  readonly keyVersion: number;
}

/** Open the node's v3 response wrap with the request's hybrid receiver key. Fails closed on any header or context mismatch. */
export async function openReceiverWrapV3(key: HybridReceiverKey, wrapped: Uint8Array, expected: ReceiverWrapContext): Promise<Uint8Array> {
  if (wrapped.length < 8 || !MAGIC_V3.every((byte, index) => wrapped[index] === byte)) throw new Error("v3 wrapped content key is malformed");
  const length = new DataView(wrapped.buffer, wrapped.byteOffset, wrapped.byteLength).getUint32(4);
  if (length === 0 || length > MAX_HEADER || wrapped.length !== 8 + length + 12 + 32 + 16) throw new Error("v3 wrapped content key is malformed");
  const headerBytes = wrapped.subarray(8, 8 + length);
  let header: Record<string, unknown>;
  try { header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(headerBytes)) as Record<string, unknown>; }
  catch { throw new Error("v3 wrapped content key is malformed"); }
  if (header === null || typeof header !== "object" || Array.isArray(header)
    || Object.keys(header).sort().join(",") !== HEADER_FIELDS
    || header.v !== 3 || header.alg !== KEY_WRAP_V3_ALG || header.kem !== "x25519+ml-kem-768"
    || header.kdf !== "hkdf-sha256" || header.aead !== "aes-256-gcm"
    || header.purpose !== "receiver-key" || header.networkId !== expected.networkId || header.keyPath !== expected.keyPath
    || header.keyVersion !== expected.keyVersion
    || header.metadata === null || typeof header.metadata !== "object" || Array.isArray(header.metadata) || Object.keys(header.metadata).length !== 0
    || !equal(headerBytes, new TextEncoder().encode(canonicalize(header)))) {
    throw new Error("v3 wrapped content key binding is invalid");
  }
  const salt = decodeExact(header.salt, 32);
  const ephemeral = decodeExact(header.ephemeralPublicKey, 32);
  const kemCiphertext = decodeExact(header.kemCiphertext, KEM_CIPHERTEXT_BYTES);
  const kemKeyId = sha256(key.kemPublicKey);
  if (!equal(decodeExact(header.recipientPublicKey, 32), key.x25519PublicKey) || !equal(decodeExact(header.recipientKemKeyId, 32), kemKeyId)) {
    throw new Error("v3 wrapped content key is not for this receiver key");
  }
  const end = 8 + length;
  const aad = wrapped.subarray(0, end);
  const nonce = wrapped.subarray(end, end + 12);
  const { secretKey } = ml_kem768.keygen(key.kemSeed);
  let ssM: Uint8Array | undefined;
  let ssX: Uint8Array | undefined;
  let ikm: Uint8Array | undefined;
  let wrapKey: Uint8Array | undefined;
  try {
    ssM = ml_kem768.decapsulate(kemCiphertext, secretKey);
    ssX = x25519.getSharedSecret(key.x25519PrivateKey, ephemeral);
    if (ssX.every((byte) => byte === 0)) throw new Error("v3 wrapped content key is malformed");
    ikm = concat(ssM, ssX);
    wrapKey = hkdf(sha256, ikm, salt, concat(INFO_V3, kemCiphertext, ephemeral, key.x25519PublicKey, kemKeyId), 32);
    const cryptoKey = await crypto.subtle.importKey("raw", wrapKey as unknown as BufferSource, "AES-GCM", false, ["decrypt"]);
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce.slice() as unknown as BufferSource, additionalData: aad.slice() as unknown as BufferSource },
      cryptoKey,
      wrapped.slice(end + 12) as unknown as BufferSource,
    ));
  } finally {
    secretKey.fill(0); ssM?.fill(0); ssX?.fill(0); ikm?.fill(0); wrapKey?.fill(0);
  }
}
