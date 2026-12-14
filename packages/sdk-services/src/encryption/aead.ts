/**
 * AES-256-GCM for envelope payloads: `nonce(12) || ciphertext || tag(16)`,
 * with optional additional authenticated data (AAD).
 *
 * Uses WebCrypto (Node 20+, Bun, browsers). Where `crypto.subtle` is absent,
 * such as a plain-http origin, `@noble/ciphers` produces the same bytes.
 */
import { gcm } from "@noble/ciphers/aes";
import type { EncryptionCrypto } from "./types";

export const AEAD_NONCE_LENGTH = 12;
export const AEAD_TAG_LENGTH = 16;

/** DOM and Node typings disagree on `BufferSource`; every value here is a plain byte view. */
type Bytes = Uint8Array<ArrayBuffer>;

const subtle = (): SubtleCrypto | undefined => globalThis.crypto?.subtle;

const gcmParams = (nonce: Uint8Array, aad: Uint8Array | undefined) => ({
  name: "AES-GCM" as const,
  iv: nonce as Bytes,
  tagLength: AEAD_TAG_LENGTH * 8,
  ...(aad === undefined ? {} : { additionalData: aad as Bytes }),
});

const importAesKey = (api: SubtleCrypto, key: Uint8Array, usage: "encrypt" | "decrypt") =>
  api.importKey("raw", key as Bytes, "AES-GCM", false, [usage]);

function requireKey(key: Uint8Array): void {
  if (key.length !== 32) throw new Error("key must be 32 bytes");
}

/** Encrypt with a caller-supplied nonce. Output: `ciphertext || tag`, without the nonce. */
export async function aeadEncryptWithNonce(
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  requireKey(key);
  const api = subtle();
  if (api === undefined) return gcm(key, nonce, aad).encrypt(plaintext);
  return new Uint8Array(
    await api.encrypt(gcmParams(nonce, aad), await importAesKey(api, key, "encrypt"), plaintext as Bytes),
  );
}

/** Decrypt `ciphertext || tag` under an explicit nonce. Throws when the key, nonce, bytes or AAD differ. */
export async function aeadDecryptWithNonce(
  key: Uint8Array,
  nonce: Uint8Array,
  sealed: Uint8Array,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  requireKey(key);
  const api = subtle();
  if (api === undefined) return gcm(key, nonce, aad).decrypt(sealed);
  return new Uint8Array(
    await api.decrypt(gcmParams(nonce, aad), await importAesKey(api, key, "decrypt"), sealed as Bytes),
  );
}

/** Encrypt under a random nonce. Output: `nonce || ciphertext || tag`. */
export async function aeadEncrypt(
  key: Uint8Array,
  plaintext: Uint8Array,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(AEAD_NONCE_LENGTH));
  const sealed = await aeadEncryptWithNonce(key, nonce, plaintext, aad);
  const out = new Uint8Array(nonce.length + sealed.length);
  out.set(nonce);
  out.set(sealed, nonce.length);
  return out;
}

/** Decrypt `nonce || ciphertext || tag`. `aad` must be exactly what `aeadEncrypt` was given. */
export async function aeadDecrypt(
  key: Uint8Array,
  blob: Uint8Array,
  aad?: Uint8Array,
): Promise<Uint8Array> {
  if (blob.length < AEAD_NONCE_LENGTH + AEAD_TAG_LENGTH) {
    throw new Error("blob too short: need at least 28 bytes (12 nonce + 16 tag)");
  }
  return aeadDecryptWithNonce(key, blob.subarray(0, AEAD_NONCE_LENGTH), blob.subarray(AEAD_NONCE_LENGTH), aad);
}

/** Encrypt an envelope payload, asynchronously when the host can. */
export async function sealPayload(
  crypto: EncryptionCrypto,
  key: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array | undefined,
): Promise<Uint8Array> {
  return crypto.authEncryptAsync === undefined
    ? crypto.authEncrypt(key, plaintext, aad)
    : crypto.authEncryptAsync(key, plaintext, aad);
}

/**
 * Decrypt an envelope payload with the envelope's AAD. Stored envelopes whose
 * payload was sealed without AAD still open.
 */
export async function openPayload(
  crypto: EncryptionCrypto,
  key: Uint8Array,
  ciphertext: Uint8Array,
  aad: Uint8Array | undefined,
): Promise<Uint8Array> {
  const open = async (data?: Uint8Array): Promise<Uint8Array> =>
    crypto.authDecryptAsync === undefined
      ? crypto.authDecrypt(key, ciphertext, data)
      : crypto.authDecryptAsync(key, ciphertext, data);
  try {
    return await open(aad);
  } catch (error) {
    if (aad === undefined) throw error;
    return open().catch(() => Promise.reject(error));
  }
}

/** {@link openPayload} over the synchronous primitives. */
export function openPayloadSync(
  crypto: EncryptionCrypto,
  key: Uint8Array,
  ciphertext: Uint8Array,
  aad: Uint8Array | undefined,
): Uint8Array {
  try {
    return crypto.authDecrypt(key, ciphertext, aad);
  } catch (error) {
    if (aad === undefined) throw error;
    try {
      return crypto.authDecrypt(key, ciphertext);
    } catch {
      throw error;
    }
  }
}
