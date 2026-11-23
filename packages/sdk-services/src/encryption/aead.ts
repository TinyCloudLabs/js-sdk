import { gcm } from "@noble/ciphers/aes";
import { utf8Encode } from "./canonical";

const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const AAD_DOMAIN = utf8Encode("tinycloud.encryption.aad/v1\0");

/**
 * AES-256-GCM open of `nonce(12) || ciphertext || tag(16)` with `aad` bound
 * into the tag. This is the SDK's own implementation: it never delegates to an
 * injected adapter, so a verified result cannot be conferred from outside.
 * Authentication failure throws; there is no retry without `aad`.
 */
export function aesGcmOpen(key: Uint8Array, blob: Uint8Array, aad: Uint8Array): Uint8Array {
  if (key.length !== 32) throw new Error("key must be 32 bytes");
  if (blob.length < NONCE_LENGTH + TAG_LENGTH) {
    throw new Error("blob too short: need at least 28 bytes (12 nonce + 16 tag)");
  }
  return gcm(key, blob.subarray(0, NONCE_LENGTH), aad).decrypt(blob.subarray(NONCE_LENGTH));
}

/**
 * The bytes an `aadAuth` envelope's tag covers, always nonempty:
 *
 *   utf8("tinycloud.encryption.aad/v1") || 0x00 || u32be(len(aad)) || aad
 *
 * AES-GCM treats empty associated data as absent, so binding `aad` bare would
 * let an empty caller context strip the marker's guarantee. The fixed prefix
 * domain-separates these bytes; the length keeps them unambiguous if fields
 * are ever appended after `aad`.
 */
export function authenticatedAadBytes(aad: Uint8Array): Uint8Array {
  const out = new Uint8Array(AAD_DOMAIN.length + 4 + aad.length);
  out.set(AAD_DOMAIN, 0);
  new DataView(out.buffer).setUint32(AAD_DOMAIN.length, aad.length, false);
  out.set(aad, AAD_DOMAIN.length + 4);
  return out;
}
