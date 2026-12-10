// Regenerates fixtures/key-wrap-v3.json (deterministic known-answer and negative vectors for key wrap v3).
// Run from packages/sdk-services:  bun src/encryption/fixtures/generate-key-wrap-v3.ts > src/encryption/fixtures/key-wrap-v3.json
// The output must not change unless the v3 format changes; keyWrapV3.test.ts re-derives every value from it.
import { x25519 } from "@noble/curves/ed25519";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { base64Decode, base64Encode, canonicalize, utf8Encode } from "../canonical";
import { type KeyWrapContext } from "../keyWrap";
import {
  keyWrapV3KemKeyId, keyWrapV3KemPublicKey, readKeyWrapV3, sealKeyV3WithRandomness,
} from "../keyWrapV3";

const fill = (length: number, byte: number) => new Uint8Array(length).fill(byte);
const run = (length: number, start: number) => Uint8Array.from({ length }, (_, i) => (start + i) & 0xff);
const b64 = base64Encode;
const NETWORK = "urn:tinycloud:encryption:did:key:z6MkWrapFixture:default";

const recipient = { x25519PrivateKey: fill(32, 0x51), kemSeed: fill(64, 0x52) };
const other = { x25519PrivateKey: fill(32, 0x61), kemSeed: fill(64, 0x62) };
const pub = (r: typeof recipient) => ({ x25519PublicKey: x25519.getPublicKey(r.x25519PrivateKey), kemPublicKey: keyWrapV3KemPublicKey(r.kemSeed) });

interface Spec { name: string; purpose: KeyWrapContext["purpose"]; context: Omit<KeyWrapContext, "purpose">; base: number }
const specs: Spec[] = [
  { name: "network-root-v3", purpose: "network-key", context: { networkId: NETWORK, keyPath: "", keyVersion: 1, metadata: { app: "fixture", contentType: "application/octet-stream" } }, base: 0x71 },
  { name: "named-v3", purpose: "network-key", context: { networkId: NETWORK, keyPath: "apps/fixture/key", keyVersion: 3, metadata: { label: "caf\u0000é", order: "✓", "𐀀": "astral", "": "bmp" } }, base: 0x81 },
  { name: "receiver-v3", purpose: "receiver-key", context: { networkId: NETWORK, keyPath: "apps/fixture/key", keyVersion: 3, metadata: {} }, base: 0x91 },
];

const vectors = specs.map((spec) => {
  const randomness = { ephemeralPrivateKey: fill(32, spec.base), salt: fill(32, spec.base + 1), nonce: fill(12, spec.base + 2), kemMessage: fill(32, spec.base + 3) };
  const plaintext = run(32, spec.base + 4);
  const context = { ...spec.context, purpose: spec.purpose };
  const wrapped = sealKeyV3WithRandomness(pub(recipient), plaintext, context, randomness);
  readKeyWrapV3(wrapped); // the frame parses strictly
  // Intermediate values, so another implementation can check each step.
  const kemPublicKey = keyWrapV3KemPublicKey(recipient.kemSeed);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(kemPublicKey, randomness.kemMessage);
  const ephemeral = x25519.getPublicKey(randomness.ephemeralPrivateKey);
  const recipientX = x25519.getPublicKey(recipient.x25519PrivateKey);
  const ssX = x25519.getSharedSecret(randomness.ephemeralPrivateKey, recipientX);
  const kemKeyId = keyWrapV3KemKeyId(kemPublicKey);
  const info = new Uint8Array([...utf8Encode("tinycloud.encryption.key-wrap/v3"), ...cipherText, ...ephemeral, ...recipientX, ...kemKeyId]);
  const wrapKey = hkdf(sha256, new Uint8Array([...sharedSecret, ...ssX]), randomness.salt, info, 32);
  return {
    name: spec.name, version: 3, purpose: spec.purpose,
    recipientX25519PrivateKey: b64(recipient.x25519PrivateKey), recipientKemSeed: b64(recipient.kemSeed),
    recipientX25519PublicKey: b64(recipientX), recipientKemPublicKey: b64(kemPublicKey), recipientKemKeyId: b64(kemKeyId),
    ephemeralPrivateKey: b64(randomness.ephemeralPrivateKey), ephemeralPublicKey: b64(ephemeral),
    salt: b64(randomness.salt), nonce: b64(randomness.nonce), kemMessage: b64(randomness.kemMessage),
    kemCiphertext: b64(cipherText), kemSharedSecret: b64(sharedSecret), x25519SharedSecret: b64(ssX),
    kdfInfo: b64(info), wrapKey: b64(wrapKey),
    plaintext: b64(plaintext), context: spec.context,
    wrappedKey: b64(wrapped),
  };
});

// Negative vectors: every one must fail to open with the stated recipient and context.
const root = vectors[0]!;
const rootWrapped = base64Decode(root.wrappedKey);
function withHeader(wrapped: Uint8Array, change: (h: Record<string, unknown>) => void, pretty = false): Uint8Array {
  const length = new DataView(wrapped.buffer, wrapped.byteOffset).getUint32(4);
  const header = JSON.parse(new TextDecoder().decode(wrapped.subarray(8, 8 + length)));
  change(header);
  const bytes = utf8Encode(pretty ? JSON.stringify(header, null, 1) : canonicalize(header));
  const out = new Uint8Array(8 + bytes.length + wrapped.length - 8 - length);
  out.set(wrapped.subarray(0, 4));
  new DataView(out.buffer).setUint32(4, bytes.length);
  out.set(bytes, 8);
  out.set(wrapped.subarray(8 + length), 8 + bytes.length);
  return out;
}
const flipB64 = (value: string, index: number) => { const bytes = base64Decode(value); bytes[index] ^= 0x01; return b64(bytes); };
const headerLength = new DataView(rootWrapped.buffer, rootWrapped.byteOffset).getUint32(4);
const negatives = [
  { name: "tampered-header-key-version", why: "header changed after sealing (opened with the context the header now claims): AAD and KDF no longer match", wrapped: withHeader(rootWrapped, (h) => { h.keyVersion = 2; }), context: { ...root.context, keyVersion: 2 } },
  { name: "tampered-header-salt", why: "salt changed", wrapped: withHeader(rootWrapped, (h) => { h.salt = flipB64(h.salt as string, 0); }) },
  { name: "tampered-header-metadata", why: "metadata changed (opened with the changed metadata)", wrapped: withHeader(rootWrapped, (h) => { h.metadata = { app: "other", contentType: "application/octet-stream" }; }), context: { ...root.context, metadata: { app: "other", contentType: "application/octet-stream" } } },
  { name: "non-canonical-header", why: "the same header, not in canonical form", wrapped: withHeader(rootWrapped, () => {}, true) },
  { name: "header-claims-v2", why: "v:2 / v2 alg inside a TCW3 frame", wrapped: withHeader(rootWrapped, (h) => { h.v = 2; h.alg = "x25519-hkdf-aes256gcm/v2"; }) },
  { name: "unknown-header-field", why: "a field outside the closed set", wrapped: withHeader(rootWrapped, (h) => { h.extra = "x"; }) },
  { name: "tampered-mlkem-ciphertext-first-byte", why: "ML-KEM ciphertext changed: implicit rejection gives an unrelated secret", wrapped: withHeader(rootWrapped, (h) => { h.kemCiphertext = flipB64(h.kemCiphertext as string, 0); }) },
  { name: "tampered-mlkem-ciphertext-last-byte", why: "ML-KEM ciphertext changed at the end", wrapped: withHeader(rootWrapped, (h) => { h.kemCiphertext = flipB64(h.kemCiphertext as string, 1087); }) },
  { name: "truncated-mlkem-ciphertext", why: "ML-KEM ciphertext one byte short", wrapped: withHeader(rootWrapped, (h) => { h.kemCiphertext = b64(base64Decode(h.kemCiphertext as string).subarray(0, 1087)); }) },
  { name: "tampered-x25519-ephemeral", why: "X25519 ephemeral key replaced by another valid key", wrapped: withHeader(rootWrapped, (h) => { h.ephemeralPublicKey = b64(x25519.getPublicKey(fill(32, 0x33))); }) },
  { name: "tampered-x25519-ephemeral-bit", why: "one bit of the X25519 ephemeral key flipped", wrapped: withHeader(rootWrapped, (h) => { h.ephemeralPublicKey = flipB64(h.ephemeralPublicKey as string, 5); }) },
  { name: "tampered-recipient-x25519", why: "recipient X25519 key in the header changed", wrapped: withHeader(rootWrapped, (h) => { h.recipientPublicKey = b64(x25519.getPublicKey(other.x25519PrivateKey)); }) },
  { name: "tampered-recipient-kem-key-id", why: "recipient ML-KEM key id changed", wrapped: withHeader(rootWrapped, (h) => { h.recipientKemKeyId = flipB64(h.recipientKemKeyId as string, 0); }) },
  { name: "tampered-aead-tag", why: "last byte of the GCM tag flipped", wrapped: (() => { const w = rootWrapped.slice(); w[w.length - 1] ^= 1; return w; })() },
  { name: "tampered-aead-ciphertext", why: "first byte of the GCM ciphertext flipped", wrapped: (() => { const w = rootWrapped.slice(); w[8 + headerLength + 12] ^= 1; return w; })() },
  { name: "tampered-nonce", why: "nonce changed", wrapped: (() => { const w = rootWrapped.slice(); w[8 + headerLength] ^= 1; return w; })() },
  { name: "swapped-recipient", why: "opened by a different recipient (both keys)", wrapped: rootWrapped, recipient: "other" as const },
  { name: "swapped-recipient-kem-only", why: "right X25519 key, wrong ML-KEM key", wrapped: rootWrapped, recipient: "other-kem" as const },
  { name: "swapped-recipient-x25519-only", why: "right ML-KEM key, wrong X25519 key", wrapped: rootWrapped, recipient: "other-x25519" as const },
  { name: "truncated-tag", why: "frame cut inside the GCM tag", wrapped: rootWrapped.subarray(0, rootWrapped.length - 1) },
  { name: "truncated-after-nonce", why: "frame cut right after the nonce", wrapped: rootWrapped.subarray(0, 8 + headerLength + 12) },
  { name: "truncated-mid-header", why: "frame cut inside the header", wrapped: rootWrapped.subarray(0, 8 + Math.floor(headerLength / 2)) },
  { name: "truncated-prefix", why: "only the magic and part of the length", wrapped: rootWrapped.subarray(0, 6) },
  { name: "header-length-overflow", why: "declared header length above the limit", wrapped: (() => { const w = rootWrapped.slice(); new DataView(w.buffer).setUint32(4, 65537); return w; })() },
].map(({ wrapped, ...rest }) => ({ ...rest, recipient: rest.recipient ?? "fixture", wrappedKey: b64(wrapped) }));

console.log(JSON.stringify({
  description: "Key wrap v3 (x25519-mlkem768-hkdf-aes256gcm/v3) known-answer and negative vectors. Static public test material from fixed seeds: generated by generate-key-wrap-v3.ts with sealKeyV3WithRandomness. Each positive vector lists its intermediate values (ML-KEM ciphertext and shared secret, X25519 shared secret, HKDF info and key). Negative vectors open the network-root-v3 wrap with the stated recipient (fixture | other | other-kem | other-x25519) and context (default: network-root-v3's) and must fail.",
  otherRecipient: { x25519PrivateKey: b64(other.x25519PrivateKey), kemSeed: b64(other.kemSeed) },
  vectors,
  negative: negatives,
}, null, 2));
