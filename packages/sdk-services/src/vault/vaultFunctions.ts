/**
 * Vault crypto primitives in JS.
 *
 * Drop-in replacements for the `vault_*` exports of `tinycloud-sdk-wasm`
 * (`src/vault.rs`). They return the same bytes for the same inputs, so the
 * WASM module no longer has to carry AES-GCM, HKDF, SHA-2 and X25519 code.
 *
 * They are synchronous, like the WASM exports they replace. They use the
 * `@noble/*` packages that `keyWrap.ts` already bundles, plus
 * `crypto.getRandomValues`, which (unlike `crypto.subtle`) also exists on
 * plain-http origins.
 *
 * Parity notes, all pinned by `vaultFunctions.kat.test.ts`:
 * - The WASM threw plain strings; these throw `Error`s with the same messages.
 * - `x25519-dalek`'s `StaticSecret::to_bytes()` returns the secret unclamped,
 *   so `privateKey` is the seed itself (or SHA-512(seed)[0..32] for the
 *   Ed25519 conversion). Clamping happens inside each scalar multiplication,
 *   exactly as in noble.
 * - `x25519Dh` matches the previous WASM output for every 32-byte public
 *   key, including the all-zero result that noble reports as an error.
 *   Details: TC-4656.
 * - Every byte argument must be a `Uint8Array` (a `Buffer` is one). Anything
 *   else throws `<name> must be a Uint8Array`.
 * - `curve25519-dalek` decompresses Edwards points without rejecting
 *   non-canonical `y` or a negative zero `x`; that is ZIP-215 decoding.
 */
import { gcm } from "@noble/ciphers/aes";
import { ed25519, x25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import { sha512 } from "@noble/hashes/sha512";

const NONCE_LEN = 12;
const TAG_LEN = 16;
/** `crypto.getRandomValues` fills at most 65536 bytes per call. */
const MAX_RANDOM_CHUNK = 65536;
const P = 2n ** 255n - 19n;

export interface VaultX25519KeyPair {
  publicKey: Uint8Array;
  privateKey: Uint8Array;
}

/** noble's message for an all-zero X25519 result. */
const NOBLE_X25519_ZERO_RESULT = "invalid private or public key received";

function requireBytes(value: unknown, name: string): asserts value is Uint8Array {
  // Same rule as noble's `abytes`: also accepts a Uint8Array from another JS context.
  if (
    !(value instanceof Uint8Array) &&
    !(ArrayBuffer.isView(value) && value.constructor?.name === "Uint8Array")
  ) {
    throw new Error(`${name} must be a Uint8Array`);
  }
}

function requireLength(value: unknown, length: number, name: string): asserts value is Uint8Array {
  requireBytes(value, name);
  if (value.length !== length) {
    throw new Error(`${name} must be ${length} bytes`);
  }
}

/** Cryptographically secure random bytes. */
export function vaultRandomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let offset = 0; offset < length; offset += MAX_RANDOM_CHUNK) {
    globalThis.crypto.getRandomValues(
      out.subarray(offset, Math.min(length, offset + MAX_RANDOM_CHUNK))
    );
  }
  return out;
}

/**
 * AES-256-GCM with a caller-supplied nonce. Output: nonce || ciphertext || tag.
 * Exposed for known-answer tests; production code uses `vaultEncrypt`.
 */
export function vaultEncryptWithNonce(
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array,
  aad?: Uint8Array
): Uint8Array {
  requireLength(key, 32, "key");
  requireLength(nonce, NONCE_LEN, "nonce");
  requireBytes(plaintext, "plaintext");
  if (aad !== undefined) requireBytes(aad, "aad");
  const sealed = gcm(key, nonce, aad).encrypt(plaintext);
  const out = new Uint8Array(NONCE_LEN + sealed.length);
  out.set(nonce, 0);
  out.set(sealed, NONCE_LEN);
  return out;
}

/**
 * AES-256-GCM with a random nonce. Output: nonce(12) || ciphertext || tag(16).
 * `aad` is authenticated, not encrypted: decrypting needs the same bytes.
 */
export function vaultEncrypt(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): Uint8Array {
  requireLength(key, 32, "key");
  requireBytes(plaintext, "plaintext");
  return vaultEncryptWithNonce(key, vaultRandomBytes(NONCE_LEN), plaintext, aad);
}

/** AES-256-GCM decrypt of nonce(12) || ciphertext || tag(16), with the `aad` it was encrypted with. */
export function vaultDecrypt(key: Uint8Array, blob: Uint8Array, aad?: Uint8Array): Uint8Array {
  requireLength(key, 32, "key");
  requireBytes(blob, "blob");
  if (aad !== undefined) requireBytes(aad, "aad");
  if (blob.length < NONCE_LEN + TAG_LEN) {
    throw new Error("blob too short: need at least 28 bytes (12 nonce + 16 tag)");
  }
  try {
    return gcm(key, blob.subarray(0, NONCE_LEN), aad).decrypt(blob.subarray(NONCE_LEN));
  } catch {
    // Same message the `aes-gcm` crate's opaque error rendered as.
    throw new Error("aead::Error");
  }
}

/** X25519 key pair whose private key is the (unclamped) 32-byte seed. */
export function vaultX25519FromSeed(seed: Uint8Array): VaultX25519KeyPair {
  requireLength(seed, 32, "seed");
  return { publicKey: x25519.getPublicKey(seed), privateKey: Uint8Array.from(seed) };
}

/** X25519 Diffie-Hellman. */
export function vaultX25519Dh(privateKey: Uint8Array, publicKey: Uint8Array): Uint8Array {
  requireLength(privateKey, 32, "private_key");
  requireLength(publicKey, 32, "public_key");
  try {
    return x25519.getSharedSecret(privateKey, publicKey);
  } catch (e) {
    // Matches the previous WASM output for an all-zero result. Details: TC-4656.
    if (e instanceof Error && e.message === NOBLE_X25519_ZERO_RESULT) {
      return new Uint8Array(32);
    }
    throw e;
  }
}

/** SHA-256. */
export function vaultSha256(data: Uint8Array): Uint8Array {
  requireBytes(data, "data");
  return sha256(data);
}

/** Ed25519 seed -> X25519 key pair (private key = SHA-512(seed)[0..32], unclamped). */
export function vaultEd25519SeedToX25519(ed25519Seed: Uint8Array): VaultX25519KeyPair {
  requireLength(ed25519Seed, 32, "ed25519_seed");
  const hash = sha512(ed25519Seed);
  const privateKey = hash.slice(0, 32);
  hash.fill(0);
  return { publicKey: x25519.getPublicKey(privateKey), privateKey };
}

/** Ed25519 public key -> X25519 public key, u = (1 + y) / (1 - y). */
export function vaultEd25519PubToX25519(ed25519Pub: Uint8Array): Uint8Array {
  requireLength(ed25519Pub, 32, "ed25519_pub");
  let y = 0n;
  for (let i = 31; i >= 0; i--) {
    y = (y << 8n) | BigInt(i === 31 ? ed25519Pub[i] & 0x7f : ed25519Pub[i]);
  }
  y %= P;
  // Validate with the reduced y (same field element) and the original sign bit.
  const canonical = new Uint8Array(32);
  for (let i = 0, v = y; i < 32; i++, v >>= 8n) canonical[i] = Number(v & 0xffn);
  canonical[31] |= ed25519Pub[31] & 0x80;
  try {
    ed25519.Point.fromHex(canonical, true);
  } catch {
    throw new Error("failed to decompress Ed25519 public key");
  }
  // curve25519-dalek inverts with a^(p-2), which maps 0 to 0 (the identity, y = 1).
  const denominator = (1n - y + P) % P;
  const u = denominator === 0n ? 0n : ((1n + y) * modPow(denominator, P - 2n)) % P;
  const out = new Uint8Array(32);
  for (let i = 0, v = u; i < 32; i++, v >>= 8n) out[i] = Number(v & 0xffn);
  return out;
}

function modPow(base: bigint, exponent: bigint): bigint {
  let result = 1n;
  let b = base % P;
  let e = exponent;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % P;
    b = (b * b) % P;
    e >>= 1n;
  }
  return result;
}

/**
 * The `vault_*` functions with the WASM export names and signatures, for
 * `IWasmBindings` implementations.
 */
export const jsVaultFunctions: {
  vault_encrypt(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): Uint8Array;
  vault_decrypt(key: Uint8Array, blob: Uint8Array, aad?: Uint8Array): Uint8Array;
  vault_x25519_from_seed(seed: Uint8Array): { publicKey: Uint8Array; privateKey: Uint8Array };
  vault_x25519_dh(privateKey: Uint8Array, publicKey: Uint8Array): Uint8Array;
  vault_random_bytes(length: number): Uint8Array;
  vault_sha256(data: Uint8Array): Uint8Array;
  vault_ed25519_seed_to_x25519(ed25519Seed: Uint8Array): VaultX25519KeyPair;
  vault_ed25519_pub_to_x25519(ed25519Pub: Uint8Array): Uint8Array;
} = {
  vault_encrypt: vaultEncrypt,
  vault_decrypt: vaultDecrypt,
  vault_x25519_from_seed: vaultX25519FromSeed,
  vault_x25519_dh: vaultX25519Dh,
  vault_random_bytes: vaultRandomBytes,
  vault_sha256: vaultSha256,
  vault_ed25519_seed_to_x25519: vaultEd25519SeedToX25519,
  vault_ed25519_pub_to_x25519: vaultEd25519PubToX25519,
};
