import { gcm } from "@noble/ciphers/aes";
import { x25519 } from "@noble/curves/ed25519";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";
import { randomBytes } from "@noble/hashes/utils";
import { ml_kem768 } from "@noble/post-quantum/ml-kem";
import { base64Decode, base64Encode, canonicalize, utf8Encode } from "./canonical";
import { parseEncryptionResource } from "./networkId";

export const KEY_WRAP_V2_ALG = "x25519-hkdf-aes256gcm/v2" as const;
const MAGIC = utf8Encode("TCW2");
const INFO = utf8Encode("tinycloud.encryption.key-wrap/v2");
const MAX_HEADER = 65536;

export interface KeyWrapContext {
  purpose: "network-key" | "receiver-key";
  networkId: string;
  keyPath: string;
  keyVersion: number;
  metadata: Record<string, string>;
}

export interface KeyWrapV2Header extends KeyWrapContext {
  v: 2;
  alg: typeof KEY_WRAP_V2_ALG;
  kdf: "hkdf-sha256";
  aead: "aes-256-gcm";
  salt: string;
  ephemeralPublicKey: string;
  recipientPublicKey: string;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

function decode32(value: unknown): Uint8Array {
  if (typeof value !== "string") throw new Error("Invalid key wrap encoding");
  const decoded = base64Decode(value);
  if (decoded.length !== 32 || base64Encode(decoded) !== value) throw new Error("Invalid key wrap encoding");
  return decoded;
}

/** ES2020-compatible UTF-16 well-formedness check without replacement or allocation. */
function isWellFormed(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) return false;
  }
  return true;
}

function validateContext(context: KeyWrapContext): void {
  if ((context.purpose !== "network-key" && context.purpose !== "receiver-key") ||
      typeof context.networkId !== "string" || typeof context.keyPath !== "string" ||
      !isWellFormed(context.networkId) || !isWellFormed(context.keyPath) ||
      !Number.isSafeInteger(context.keyVersion) || context.keyVersion <= 0 ||
      !context.metadata || typeof context.metadata !== "object" || Array.isArray(context.metadata) ||
      Object.entries(context.metadata).some(([key, value]) => !isWellFormed(key) || typeof value !== "string" || !isWellFormed(value))) {
    throw new Error("Invalid key wrap context");
  }
  if (context.networkId !== "") {
    const resource = parseEncryptionResource(context.keyPath === "" ? context.networkId : `${context.networkId}/${context.keyPath}`);
    if (resource.networkId !== context.networkId || (resource.keyPath ?? "") !== context.keyPath || context.keyPath.endsWith("/")) {
      throw new Error("Invalid key wrap resource");
    }
  }
}

export function isKeyWrapV2(wrapped: Uint8Array): boolean {
  return wrapped.length >= 4 && MAGIC.every((byte, index) => wrapped[index] === byte);
}

/** Parse the closed canonical header. Authentication occurs when the node or recipient opens it. */
export function readKeyWrapV2(wrapped: Uint8Array): {
  header: KeyWrapV2Header; aad: Uint8Array; nonce: Uint8Array; ciphertext: Uint8Array;
} {
  if (!isKeyWrapV2(wrapped) || wrapped.length < 8) throw new Error("Invalid v2 key wrap frame");
  const length = new DataView(wrapped.buffer, wrapped.byteOffset, wrapped.byteLength).getUint32(4);
  if (length === 0 || length > MAX_HEADER || wrapped.length < 8 + length + 12 + 16) throw new Error("Invalid v2 key wrap length");
  const bytes = wrapped.subarray(8, 8 + length);
  const header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as KeyWrapV2Header;
  const fields = ["v", "alg", "kdf", "aead", "salt", "ephemeralPublicKey", "recipientPublicKey", "purpose", "networkId", "keyPath", "keyVersion", "metadata"].sort();
  if (!header || typeof header !== "object" || Array.isArray(header) ||
      Object.keys(header).sort().join(",") !== fields.join(",") ||
      header.v !== 2 || header.alg !== KEY_WRAP_V2_ALG || header.kdf !== "hkdf-sha256" || header.aead !== "aes-256-gcm") {
    throw new Error("Invalid v2 key wrap header");
  }
  validateContext(header);
  decode32(header.salt); decode32(header.ephemeralPublicKey); decode32(header.recipientPublicKey);
  if (!equal(bytes, utf8Encode(canonicalize({ ...header })))) throw new Error("Non-canonical v2 key wrap header");
  const end = 8 + length;
  return { header, aad: wrapped.subarray(0, end), nonce: wrapped.subarray(end, end + 12), ciphertext: wrapped.subarray(end + 12) };
}

export function assertKeyWrapContext(header: KeyWrapContext, expected: KeyWrapContext): void {
  validateContext(expected);
  for (const field of ["purpose", "networkId", "keyPath", "keyVersion"] as const) {
    if (header[field] !== expected[field]) throw new Error("Key wrap context mismatch");
  }
  if (canonicalize(header.metadata) !== canonicalize(expected.metadata)) throw new Error("Key wrap metadata mismatch");
}

function deriveKey(secret: Uint8Array, ephemeral: Uint8Array, recipient: Uint8Array, salt: Uint8Array): Uint8Array {
  const shared = x25519.getSharedSecret(secret, ephemeral);
  if (shared.every(byte => byte === 0)) throw new Error("Invalid key agreement");
  try { return hkdf(sha256, shared, salt, concat(INFO, ephemeral, recipient), 32); }
  finally { shared.fill(0); }
}

export function sealKeyV2(recipientPublicKey: Uint8Array, plaintext: Uint8Array, context: KeyWrapContext): Uint8Array {
  validateContext(context);
  if (recipientPublicKey.length !== 32) throw new Error("Invalid recipient public key");
  const secret = randomBytes(32);
  const ephemeral = x25519.getPublicKey(secret);
  const salt = randomBytes(32);
  const header: KeyWrapV2Header = {
    ...context, v: 2, alg: KEY_WRAP_V2_ALG, kdf: "hkdf-sha256", aead: "aes-256-gcm",
    salt: base64Encode(salt), ephemeralPublicKey: base64Encode(ephemeral), recipientPublicKey: base64Encode(recipientPublicKey),
  };
  const bytes = utf8Encode(canonicalize({ ...header }));
  if (bytes.length > MAX_HEADER) throw new Error("Key wrap header too large");
  const prefix = new Uint8Array(8);
  prefix.set(MAGIC);
  new DataView(prefix.buffer).setUint32(4, bytes.length);
  const aad = concat(prefix, bytes);
  const nonce = randomBytes(12);
  // The info always orders the ephemeral key before the recipient key.
  let key: Uint8Array | undefined;
  try {
    const shared = x25519.getSharedSecret(secret, recipientPublicKey);
    try {
      if (shared.every(byte => byte === 0)) throw new Error("Invalid key agreement");
      key = hkdf(sha256, shared, salt, concat(INFO, ephemeral, recipientPublicKey), 32);
    }
    finally { shared.fill(0); }
    return concat(aad, nonce, gcm(key, nonce, aad).encrypt(plaintext));
  } finally { secret.fill(0); key?.fill(0); }
}

export function openKeyV2(recipientPrivateKey: Uint8Array, wrapped: Uint8Array, expected: KeyWrapContext): Uint8Array {
  const { header, aad, nonce, ciphertext } = readKeyWrapV2(wrapped);
  assertKeyWrapContext(header, expected);
  const recipient = x25519.getPublicKey(recipientPrivateKey);
  if (!equal(recipient, decode32(header.recipientPublicKey))) throw new Error("Key wrap recipient mismatch");
  const key = deriveKey(recipientPrivateKey, decode32(header.ephemeralPublicKey), recipient, decode32(header.salt));
  try { return gcm(key, nonce, aad).decrypt(ciphertext); }
  finally { key.fill(0); }
}

// ---------------------------------------------------------------------------------------------------------------
// v3: hybrid X25519 + ML-KEM-768 (FIPS 203). Additive: v1 and v2 read and write exactly as before.
//
// Frame:   "TCW3" || u32be(headerLength) || canonical JSON header || nonce (12) || AES-256-GCM ciphertext+tag
// AAD:     "TCW3" || u32be(headerLength) || canonical JSON header
// Secrets: ssX = X25519(ephemeral, recipientX25519)          (all-zero rejected)
//          (ctM, ssM) = ML-KEM-768.Encaps(recipientKem)
// KDF:     key = HKDF-SHA256(ikm = ssM || ssX, salt = header.salt,
//                            info = "tinycloud.encryption.key-wrap/v3" || ctM || ephemeral || recipientX25519
//                                   || SHA-256(recipientKem), L = 32)
// Every info part has a fixed length, so the concatenation is unambiguous. The recipient's ML-KEM key is bound by its
// SHA-256 (header.recipientKemKeyId), as ML-KEM also binds H(ek) into ssM; both ciphertexts and both recipient keys are
// in the transcript (X-Wing style), and the whole header is the AEAD's associated data.
// ---------------------------------------------------------------------------------------------------------------

export const KEY_WRAP_V3_ALG = "x25519-mlkem768-hkdf-aes256gcm/v3" as const;
const MAGIC_V3 = utf8Encode("TCW3");
const INFO_V3 = utf8Encode("tinycloud.encryption.key-wrap/v3");
/** ML-KEM-768 sizes (FIPS 203, Table 3). */
export const ML_KEM_768_PUBLIC_KEY_BYTES = 1184;
export const ML_KEM_768_CIPHERTEXT_BYTES = 1088;
/** The recipient's stored ML-KEM secret: the 64-byte FIPS 203 key-generation seed d || z. */
export const ML_KEM_768_SEED_BYTES = 64;

export interface KeyWrapV3Header extends KeyWrapContext {
  v: 3;
  alg: typeof KEY_WRAP_V3_ALG;
  kem: "x25519+ml-kem-768";
  kdf: "hkdf-sha256";
  aead: "aes-256-gcm";
  salt: string;
  ephemeralPublicKey: string;
  recipientPublicKey: string;
  /** base64(SHA-256(recipient ML-KEM-768 encapsulation key)). */
  recipientKemKeyId: string;
  /** base64 ML-KEM-768 ciphertext (1088 bytes). */
  kemCiphertext: string;
}

/** A v3 recipient's public keys, as published (see NetworkDescriptor.publicKemKey). */
export interface KeyWrapV3RecipientPublic {
  x25519PublicKey: Uint8Array;
  kemPublicKey: Uint8Array;
}

/**
 * A v3 recipient's secrets. `kemSeed` is a fresh random 64-byte seed stored (sealed) next to the X25519 secret. It is
 * never derived from the X25519 secret or from anything an elliptic-curve break would expose: a quantum attacker who
 * recovers the X25519 scalar from its public key must learn nothing about the ML-KEM key.
 */
export interface KeyWrapV3RecipientSecret {
  x25519PrivateKey: Uint8Array;
  kemSeed: Uint8Array;
}

const V3_FIELDS = ["v", "alg", "kem", "kdf", "aead", "salt", "ephemeralPublicKey", "recipientPublicKey", "recipientKemKeyId", "kemCiphertext",
  "purpose", "networkId", "keyPath", "keyVersion", "metadata"].sort().join(",");

function decodeExact(value: unknown, length: number): Uint8Array {
  if (typeof value !== "string") throw new Error("Invalid key wrap encoding");
  const decoded = base64Decode(value);
  if (decoded.length !== length || base64Encode(decoded) !== value) throw new Error("Invalid key wrap encoding");
  return decoded;
}

/** A fresh ML-KEM-768 key-generation seed for a v3 recipient. Store it sealed beside the X25519 secret. */
export function generateKeyWrapV3KemSeed(): Uint8Array {
  return randomBytes(ML_KEM_768_SEED_BYTES);
}

/** The ML-KEM-768 encapsulation (public) key for a stored seed. */
export function keyWrapV3KemPublicKey(kemSeed: Uint8Array): Uint8Array {
  if (!(kemSeed instanceof Uint8Array) || kemSeed.length !== ML_KEM_768_SEED_BYTES) throw new Error("Invalid ML-KEM seed");
  const { publicKey, secretKey } = ml_kem768.keygen(kemSeed);
  secretKey.fill(0);
  return publicKey;
}

/** The identifier a v3 header carries for the recipient's ML-KEM key: SHA-256 of the encapsulation key. */
export function keyWrapV3KemKeyId(kemPublicKey: Uint8Array): Uint8Array {
  return sha256(kemPublicKey);
}

/**
 * Validates a recipient ML-KEM-768 encapsulation key (length and the FIPS 203 modulus check). Throws when malformed:
 * a malformed key is an error, never a reason to fall back to v2.
 */
const ML_KEM_Q = 3329;
/** The encoded polynomial vector t̂ in an ML-KEM-768 encapsulation key: k = 3 polynomials × 256 coefficients × 12 bits. */
const ML_KEM_768_T_BYTES = 3 * 384;

/**
 * FIPS 203 §7.2 encapsulation-key modulus check, done here rather than left to the library: ByteDecode12 of the first
 * 1152 bytes must give coefficients that are all already reduced mod q (each < 3329), i.e. ByteEncode12(ByteDecode12(t̂))
 * equals t̂. @noble/post-quantum 0.4.1's own check does not reject every such key (NIST ACVP encapsulationKeyCheck
 * tcId 136 and 137 pass it), so this check is the one that counts.
 */
export function mlKem768PublicKeyIsReduced(kemPublicKey: Uint8Array): boolean {
  if (kemPublicKey.length !== ML_KEM_768_PUBLIC_KEY_BYTES) return false;
  for (let offset = 0; offset < ML_KEM_768_T_BYTES; offset += 3) {
    const b0 = kemPublicKey[offset]!, b1 = kemPublicKey[offset + 1]!, b2 = kemPublicKey[offset + 2]!;
    if ((b0 | ((b1 & 0x0f) << 8)) >= ML_KEM_Q) return false;
    if (((b1 >> 4) | (b2 << 4)) >= ML_KEM_Q) return false;
  }
  return true;
}

export function assertKeyWrapV3KemPublicKey(kemPublicKey: unknown): asserts kemPublicKey is Uint8Array {
  if (!(kemPublicKey instanceof Uint8Array) || kemPublicKey.length !== ML_KEM_768_PUBLIC_KEY_BYTES) throw new Error("Invalid recipient ML-KEM public key");
  if (!mlKem768PublicKeyIsReduced(kemPublicKey)) throw new Error("Invalid recipient ML-KEM public key");
  // The library's own checks run too (a trial encapsulation with a fixed message; its secret is discarded).
  try { ml_kem768.encapsulate(kemPublicKey, new Uint8Array(32)).sharedSecret.fill(0); }
  catch { throw new Error("Invalid recipient ML-KEM public key"); }
}

export function isKeyWrapV3(wrapped: Uint8Array): boolean {
  return wrapped.length >= 4 && MAGIC_V3.every((byte, index) => wrapped[index] === byte);
}

/** Parse the closed canonical v3 header. Fails closed on any unknown field, size, encoding or canonical mismatch. */
export function readKeyWrapV3(wrapped: Uint8Array): {
  header: KeyWrapV3Header; aad: Uint8Array; nonce: Uint8Array; ciphertext: Uint8Array;
} {
  if (!isKeyWrapV3(wrapped) || wrapped.length < 8) throw new Error("Invalid v3 key wrap frame");
  const length = new DataView(wrapped.buffer, wrapped.byteOffset, wrapped.byteLength).getUint32(4);
  if (length === 0 || length > MAX_HEADER || wrapped.length < 8 + length + 12 + 16) throw new Error("Invalid v3 key wrap length");
  const bytes = wrapped.subarray(8, 8 + length);
  let header: KeyWrapV3Header;
  try { header = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as KeyWrapV3Header; }
  catch { throw new Error("Invalid v3 key wrap header"); }
  if (!header || typeof header !== "object" || Array.isArray(header) ||
      Object.keys(header).sort().join(",") !== V3_FIELDS ||
      header.v !== 3 || header.alg !== KEY_WRAP_V3_ALG || header.kem !== "x25519+ml-kem-768" ||
      header.kdf !== "hkdf-sha256" || header.aead !== "aes-256-gcm") {
    throw new Error("Invalid v3 key wrap header");
  }
  validateContext(header);
  decode32(header.salt); decode32(header.ephemeralPublicKey); decode32(header.recipientPublicKey); decode32(header.recipientKemKeyId);
  decodeExact(header.kemCiphertext, ML_KEM_768_CIPHERTEXT_BYTES);
  if (!equal(bytes, utf8Encode(canonicalize({ ...header })))) throw new Error("Non-canonical v3 key wrap header");
  const end = 8 + length;
  return { header, aad: wrapped.subarray(0, end), nonce: wrapped.subarray(end, end + 12), ciphertext: wrapped.subarray(end + 12) };
}

function v3Info(kemCiphertext: Uint8Array, ephemeral: Uint8Array, recipient: Uint8Array, kemKeyId: Uint8Array): Uint8Array {
  return concat(INFO_V3, kemCiphertext, ephemeral, recipient, kemKeyId);
}

function deriveKeyV3(ssM: Uint8Array, ssX: Uint8Array, salt: Uint8Array, info: Uint8Array): Uint8Array {
  if (ssX.every(byte => byte === 0)) throw new Error("Invalid key agreement");
  const ikm = concat(ssM, ssX);
  try { return hkdf(sha256, ikm, salt, info, 32); }
  finally { ikm.fill(0); }
}

/** Randomness for one v3 seal. Only for known-answer test vectors; production seals draw fresh randomness. */
export interface KeyWrapV3SealRandomness {
  ephemeralPrivateKey: Uint8Array;
  salt: Uint8Array;
  nonce: Uint8Array;
  /** The 32-byte ML-KEM encapsulation message m. */
  kemMessage: Uint8Array;
}

function sealV3(recipient: KeyWrapV3RecipientPublic, plaintext: Uint8Array, context: KeyWrapContext, random: KeyWrapV3SealRandomness): Uint8Array {
  validateContext(context);
  if (!(recipient.x25519PublicKey instanceof Uint8Array) || recipient.x25519PublicKey.length !== 32) throw new Error("Invalid recipient public key");
  assertKeyWrapV3KemPublicKey(recipient.kemPublicKey);
  const { ephemeralPrivateKey: secret, salt, nonce, kemMessage } = random;
  if (secret.length !== 32 || salt.length !== 32 || nonce.length !== 12 || kemMessage.length !== 32) throw new Error("Invalid key wrap randomness");
  const ephemeral = x25519.getPublicKey(secret);
  const kemKeyId = keyWrapV3KemKeyId(recipient.kemPublicKey);
  const { cipherText: kemCiphertext, sharedSecret: ssM } = ml_kem768.encapsulate(recipient.kemPublicKey, kemMessage);
  const header: KeyWrapV3Header = {
    ...context, v: 3, alg: KEY_WRAP_V3_ALG, kem: "x25519+ml-kem-768", kdf: "hkdf-sha256", aead: "aes-256-gcm",
    salt: base64Encode(salt), ephemeralPublicKey: base64Encode(ephemeral), recipientPublicKey: base64Encode(recipient.x25519PublicKey),
    recipientKemKeyId: base64Encode(kemKeyId), kemCiphertext: base64Encode(kemCiphertext),
  };
  const bytes = utf8Encode(canonicalize({ ...header }));
  if (bytes.length > MAX_HEADER) { ssM.fill(0); throw new Error("Key wrap header too large"); }
  const prefix = new Uint8Array(8);
  prefix.set(MAGIC_V3);
  new DataView(prefix.buffer).setUint32(4, bytes.length);
  const aad = concat(prefix, bytes);
  let ssX: Uint8Array | undefined;
  let key: Uint8Array | undefined;
  try {
    ssX = x25519.getSharedSecret(secret, recipient.x25519PublicKey);
    key = deriveKeyV3(ssM, ssX, salt, v3Info(kemCiphertext, ephemeral, recipient.x25519PublicKey, kemKeyId));
    return concat(aad, nonce, gcm(key, nonce, aad).encrypt(plaintext));
  } finally { ssM.fill(0); ssX?.fill(0); key?.fill(0); }
}

/** Seal a key to a v3 recipient (X25519 + ML-KEM-768). */
export function sealKeyV3(recipient: KeyWrapV3RecipientPublic, plaintext: Uint8Array, context: KeyWrapContext): Uint8Array {
  const random = { ephemeralPrivateKey: randomBytes(32), salt: randomBytes(32), nonce: randomBytes(12), kemMessage: randomBytes(32) };
  try { return sealV3(recipient, plaintext, context, random); }
  finally { random.ephemeralPrivateKey.fill(0); random.kemMessage.fill(0); }
}

/** Known-answer vectors only: a v3 seal with caller-supplied randomness. Never use for real keys. */
export function sealKeyV3WithRandomness(recipient: KeyWrapV3RecipientPublic, plaintext: Uint8Array, context: KeyWrapContext, random: KeyWrapV3SealRandomness): Uint8Array {
  return sealV3(recipient, plaintext, context, random);
}

export function openKeyV3(recipientSecret: KeyWrapV3RecipientSecret, wrapped: Uint8Array, expected: KeyWrapContext): Uint8Array {
  const { header, aad, nonce, ciphertext } = readKeyWrapV3(wrapped);
  assertKeyWrapContext(header, expected);
  const recipient = x25519.getPublicKey(recipientSecret.x25519PrivateKey);
  if (!equal(recipient, decode32(header.recipientPublicKey))) throw new Error("Key wrap recipient mismatch");
  if (!(recipientSecret.kemSeed instanceof Uint8Array) || recipientSecret.kemSeed.length !== ML_KEM_768_SEED_BYTES) throw new Error("Invalid ML-KEM seed");
  const { publicKey: kemPublicKey, secretKey: kemSecretKey } = ml_kem768.keygen(recipientSecret.kemSeed);
  let ssM: Uint8Array | undefined;
  let ssX: Uint8Array | undefined;
  let key: Uint8Array | undefined;
  try {
    const kemKeyId = keyWrapV3KemKeyId(kemPublicKey);
    if (!equal(kemKeyId, decode32(header.recipientKemKeyId))) throw new Error("Key wrap recipient mismatch");
    const kemCiphertext = decodeExact(header.kemCiphertext, ML_KEM_768_CIPHERTEXT_BYTES);
    const ephemeral = decode32(header.ephemeralPublicKey);
    // ML-KEM decapsulation rejects implicitly: a tampered ciphertext yields an unrelated secret, so the AEAD fails.
    ssM = ml_kem768.decapsulate(kemCiphertext, kemSecretKey);
    ssX = x25519.getSharedSecret(recipientSecret.x25519PrivateKey, ephemeral);
    key = deriveKeyV3(ssM, ssX, decode32(header.salt), v3Info(kemCiphertext, ephemeral, recipient, kemKeyId));
    return gcm(key, nonce, aad).decrypt(ciphertext);
  } finally { kemSecretKey.fill(0); ssM?.fill(0); ssX?.fill(0); key?.fill(0); }
}

// ---------------------------------------------------------------------------------------------------------------
// Sender choice: v3 whenever the recipient has an ML-KEM key. v2 only by an explicit, reported fallback.
// ---------------------------------------------------------------------------------------------------------------

export type KeyWrapV2Fallback = "forbid" | "allow-when-recipient-has-no-kem-key";

export interface KeyWrapRecipientKeys {
  x25519PublicKey: Uint8Array;
  /** The recipient's ML-KEM-768 key, when it has published one. `undefined`/`null`: it has none. */
  kemPublicKey?: Uint8Array | null;
}

export interface SealedKey {
  alg: typeof KEY_WRAP_V2_ALG | typeof KEY_WRAP_V3_ALG;
  wrapped: Uint8Array;
  /** True only when v2 was used because the recipient has no ML-KEM key and the caller allowed that. */
  fallback: boolean;
}

/**
 * Seals to the strongest format the recipient supports. A known ML-KEM key always means v3: there is no option to
 * force v2 then, and a malformed ML-KEM key throws instead of downgrading. Without one, v2 is used only when the
 * caller passes `v2Fallback: "allow-when-recipient-has-no-kem-key"`, and the result says `fallback: true`.
 */
export function sealKeyForRecipient(recipient: KeyWrapRecipientKeys, plaintext: Uint8Array, context: KeyWrapContext, options: { v2Fallback: KeyWrapV2Fallback }): SealedKey {
  if (options?.v2Fallback !== "forbid" && options?.v2Fallback !== "allow-when-recipient-has-no-kem-key") throw new Error("Key wrap fallback policy required");
  if (recipient.kemPublicKey !== undefined && recipient.kemPublicKey !== null) {
    return { alg: KEY_WRAP_V3_ALG, wrapped: sealKeyV3({ x25519PublicKey: recipient.x25519PublicKey, kemPublicKey: recipient.kemPublicKey }, plaintext, context), fallback: false };
  }
  if (options.v2Fallback !== "allow-when-recipient-has-no-kem-key") throw new Error("Recipient has no ML-KEM key and v2 fallback is forbidden");
  return { alg: KEY_WRAP_V2_ALG, wrapped: sealKeyV2(recipient.x25519PublicKey, plaintext, context), fallback: true };
}

/**
 * The key-wrap recipient a network descriptor publishes. `kemPublicKey` is present exactly when the descriptor has a
 * well-formed `publicKemKey`; a malformed one throws, so a bad or truncated key can never cause a silent v2 downgrade.
 */
export function keyWrapRecipientOf(descriptor: { publicEncryptionKey: string; publicKemKey?: string | null }): KeyWrapRecipientKeys {
  const x25519PublicKey = decode32(descriptor.publicEncryptionKey);
  if (descriptor.publicKemKey === undefined || descriptor.publicKemKey === null) return { x25519PublicKey };
  const kemPublicKey = decodeExact(descriptor.publicKemKey, ML_KEM_768_PUBLIC_KEY_BYTES);
  assertKeyWrapV3KemPublicKey(kemPublicKey);
  return { x25519PublicKey, kemPublicKey };
}

/** Opens a legacy v1 wrap: ephemeral (32) || 0x01 || nonce (12) || AES-256-GCM under the raw X25519 secret. */
export function openKeyV1(recipientPrivateKey: Uint8Array, wrapped: Uint8Array): Uint8Array {
  if (wrapped.length < 32 + 1 + 12 + 16 || wrapped[32] !== 1 || isKeyWrapV2(wrapped) || isKeyWrapV3(wrapped)) throw new Error("Invalid v1 key wrap frame");
  const shared = x25519.getSharedSecret(recipientPrivateKey, wrapped.subarray(0, 32));
  try {
    if (shared.every(byte => byte === 0)) throw new Error("Invalid key agreement");
    return gcm(shared, wrapped.subarray(33, 45)).decrypt(wrapped.subarray(45));
  } finally { shared.fill(0); }
}

/** Match the declared algorithm without falling back after a TCW2 marker. */
export function assertKeyWrapAlgorithm(wrapped: Uint8Array, alg: string, requireV2 = false): void {
  if (alg !== "x25519-aes256gcm/v1" && alg !== KEY_WRAP_V2_ALG) throw new Error("Unsupported key wrap algorithm");
  if (requireV2 && alg !== KEY_WRAP_V2_ALG) throw new Error("V2 network key wrap required");
  if (isKeyWrapV2(wrapped) !== (alg === KEY_WRAP_V2_ALG)) throw new Error("Key wrap algorithm mismatch");
  if (alg === KEY_WRAP_V2_ALG) readKeyWrapV2(wrapped);
}

export type ColumnFormat = "encrypted" | "legacy-plaintext";

/** Stored format, not input bytes, determines whether a column is plaintext. */
export function decryptColumn(
  decrypt: (key: Uint8Array, ciphertext: Uint8Array) => Uint8Array,
  key: Uint8Array, blob: Uint8Array, expectedFormat: ColumnFormat, strictEncryption = false,
): Uint8Array {
  if (expectedFormat === "legacy-plaintext") {
    if (strictEncryption) throw new Error("Legacy plaintext is disabled");
    return blob;
  }
  if (expectedFormat !== "encrypted" || blob.length < 1 + 12 + 16 || blob[0] !== 1) throw new Error("Invalid encrypted column frame");
  return decrypt(key, blob.subarray(1));
}
