import { gcm } from "@noble/ciphers/aes";
import type { IWasmBindings } from "@tinycloud/sdk-core";

const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;

/**
 * AES-256-GCM open with the caller's associated data bound into the tag.
 *
 * The WASM `vault_decrypt` ABI has no associated-data parameter, so a supplied
 * `aad` must not go through it: it would be dropped and the tag would not
 * cover it. Without `aad` the WASM path is used unchanged. Both paths read
 * `nonce(12) || ciphertext || tag(16)`.
 *
 * There is no fallback: a value sealed without `aad`, or with different `aad`,
 * fails authentication. Legacy envelopes are opened by the reader without
 * `aad` (see `openEnvelopePayload`), chosen by the envelope, not by a failure.
 */
export function authDecrypt(
  wasm: Pick<IWasmBindings, "vault_decrypt">,
  key: Uint8Array,
  ciphertext: Uint8Array,
  aad?: Uint8Array,
): Uint8Array {
  if (aad === undefined) return wasm.vault_decrypt(key, ciphertext);
  if (key.length !== 32) throw new Error("key must be 32 bytes");
  if (ciphertext.length < NONCE_LENGTH + TAG_LENGTH) {
    throw new Error("blob too short: need at least 28 bytes (12 nonce + 16 tag)");
  }
  return gcm(key, ciphertext.subarray(0, NONCE_LENGTH), aad).decrypt(ciphertext.subarray(NONCE_LENGTH));
}
