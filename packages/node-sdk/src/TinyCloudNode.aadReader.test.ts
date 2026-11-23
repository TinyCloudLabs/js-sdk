import { describe, expect, test } from "bun:test";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gcm } from "@noble/ciphers/aes";
import type { EncryptionCrypto } from "@tinycloud/sdk-services";
import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { decryptEnvelopeWithKey, encryptToNetwork, openEnvelopePayload } from "../../sdk-services/src/encryption/envelope";
import { authenticatedAadBytes } from "../../sdk-services/src/encryption/aead";
import { AAD_AUTH_GCM_V1, type InlineEncryptedEnvelope, type LegacyBindingReason } from "../../sdk-services/src/encryption/types";
import { ENCRYPTION_NETWORK_URN_PREFIX } from "../../sdk-services/src/encryption/networkId";
import { base64Encode } from "../../sdk-services/src/encryption/canonical";

const wasm = new NodeWasmBindings();
const node = new TinyCloudNode({ wasmBindings: wasm });
const crypto: EncryptionCrypto = Reflect.get(node, "createEncryptionCrypto").call(node);

const NETWORK_ID = `${ENCRYPTION_NETWORK_URN_PREFIX}did:key:z6MkfPN4DefaultPrincipalAaaaaaaaaaaaaaaaaaaaaaaaa:default`;
const bytes = (text: string) => new TextEncoder().encode(text);
const KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const AAD = bytes("tinycloud.vault:space:secrets/example");
const OTHER_AAD = bytes("tinycloud.vault:space:secrets/other");
const PLAINTEXT = bytes("synthetic payload");

/** Independent AES-256-GCM (node:crypto) so the associated data is checked against a second implementation. */
function nodeSeal(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): Uint8Array {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  if (aad) cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Uint8Array.from(Buffer.concat([nonce, body, cipher.getAuthTag()]));
}

function nodeOpen(key: Uint8Array, blob: Uint8Array, aad?: Uint8Array): Uint8Array {
  const decipher = createDecipheriv("aes-256-gcm", key, blob.subarray(0, 12));
  if (aad) decipher.setAAD(aad);
  decipher.setAuthTag(blob.subarray(blob.length - 16));
  return Uint8Array.from(Buffer.concat([decipher.update(blob.subarray(12, blob.length - 16)), decipher.final()]));
}

/** A value sealed the way a future writer will: the tag covers `aad`. */
function authenticatedEnvelope(aad: Uint8Array): { envelope: InlineEncryptedEnvelope; key: Uint8Array } {
  const receiver = wasm.vault_x25519_from_seed(new Uint8Array(32).fill(9));
  const { envelope, symmetricKey } = encryptToNetwork(crypto, {
    networkId: NETWORK_ID, networkPublicKey: receiver.publicKey, plaintext: PLAINTEXT, aad,
  });
  const nonce = randomBytes(12);
  const sealed = gcm(symmetricKey, nonce, authenticatedAadBytes(aad)).encrypt(PLAINTEXT);
  const ciphertext = Uint8Array.from([...nonce, ...sealed]);
  return { envelope: { ...envelope, ciphertext: base64Encode(ciphertext), aadAuth: AAD_AUTH_GCM_V1 }, key: symmetricKey };
}

describe("default adapter authDecrypt", () => {
  test("opens a value sealed with associated data by an independent AES-GCM", () => {
    expect(crypto.authDecrypt(KEY, nodeSeal(KEY, PLAINTEXT, AAD), AAD)).toEqual(PLAINTEXT);
  });

  test("wrong, different or missing associated data fails", () => {
    const blob = nodeSeal(KEY, PLAINTEXT, AAD);
    expect(() => crypto.authDecrypt(KEY, blob, OTHER_AAD)).toThrow();
    expect(() => crypto.authDecrypt(KEY, blob, new Uint8Array(0))).toThrow();
    expect(() => crypto.authDecrypt(KEY, blob)).toThrow();
  });

  test("supplied associated data does not open a value sealed without it", () => {
    expect(() => crypto.authDecrypt(KEY, nodeSeal(KEY, PLAINTEXT), AAD)).toThrow();
  });

  test("no-AAD values stay interoperable with the WASM vault in both directions", () => {
    expect(crypto.authDecrypt(KEY, wasm.vault_encrypt(KEY, PLAINTEXT))).toEqual(PLAINTEXT);
    expect(nodeOpen(KEY, crypto.authEncrypt(KEY, PLAINTEXT))).toEqual(PLAINTEXT);
    expect(wasm.vault_decrypt(KEY, nodeSeal(KEY, PLAINTEXT))).toEqual(PLAINTEXT);
  });

  test("rejects a short blob and a bad key when associated data is supplied", () => {
    expect(() => crypto.authDecrypt(KEY, new Uint8Array(27), AAD)).toThrow();
    expect(() => crypto.authDecrypt(new Uint8Array(16), nodeSeal(KEY, PLAINTEXT, AAD), AAD)).toThrow();
  });
});

function seal(options: { aad?: Uint8Array; keyPath?: string; crypto?: EncryptionCrypto }) {
  const receiver = wasm.vault_x25519_from_seed(new Uint8Array(32).fill(9));
  return encryptToNetwork(options.crypto ?? crypto, {
    networkId: NETWORK_ID,
    networkPublicKey: receiver.publicKey,
    plaintext: PLAINTEXT,
    ...(options.aad === undefined ? {} : { aad: options.aad }),
    ...(options.keyPath === undefined ? {} : { keyPath: options.keyPath }),
  });
}

const legacy = (reason: LegacyBindingReason, keyBound: boolean) => ({ binding: "legacy_unverified", reason, keyBound });

describe("envelope reader with the default adapter", () => {
  test("tonight's named envelope (aad stored, never authenticated) opens as legacy_unverified, key bound", () => {
    // Written by the unchanged default adapter.
    const { envelope, symmetricKey } = seal({ aad: AAD, keyPath: "secrets/example" });
    expect(envelope.aad).toBeDefined();
    expect(envelope.aadAuth).toBeUndefined();
    expect(nodeOpen(symmetricKey, Buffer.from(envelope.ciphertext, "base64"))).toEqual(PLAINTEXT);
    expect(openEnvelopePayload(crypto, envelope, symmetricKey)).toEqual({ plaintext: PLAINTEXT, ...legacy("aad_unbound", true) });
    expect(decryptEnvelopeWithKey(crypto, envelope, symmetricKey)).toEqual(PLAINTEXT);
  });

  test("a named envelope with no aad is legacy no_aad, key bound", () => {
    const { envelope, symmetricKey } = seal({ keyPath: "secrets/example" });
    expect(openEnvelopePayload(crypto, envelope, symmetricKey)).toEqual({ plaintext: PLAINTEXT, ...legacy("no_aad", true) });
  });

  test("a network-root envelope is legacy network_key, not key bound, with or without aad", () => {
    for (const aad of [AAD, undefined]) {
      const { envelope, symmetricKey } = seal({ ...(aad === undefined ? {} : { aad }) });
      expect(openEnvelopePayload(crypto, envelope, symmetricKey)).toEqual({ plaintext: PLAINTEXT, ...legacy("network_key", false) });
    }
  });

  test("a marked envelope opens as authenticated", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    expect(openEnvelopePayload(crypto, envelope, key)).toEqual({ plaintext: PLAINTEXT, binding: "authenticated" });
  });

  test("authenticated bytes are the fixed prefix, a u32be length and the context", () => {
    const prefix = "74696e79636c6f75642e656e6372797074696f6e2e6161642f763100";
    expect(Buffer.from(authenticatedAadBytes(new Uint8Array(0))).toString("hex")).toBe(`${prefix}00000000`);
    expect(Buffer.from(authenticatedAadBytes(bytes("abc"))).toString("hex")).toBe(`${prefix}00000003616263`);
  });

  test("empty caller context is still authenticated: stripping the marker fails", () => {
    const { envelope, key } = authenticatedEnvelope(new Uint8Array(0));
    expect(openEnvelopePayload(crypto, envelope, key)).toEqual({ plaintext: PLAINTEXT, binding: "authenticated" });
    const { aadAuth: _marker, ...stripped } = envelope;
    expect(() => openEnvelopePayload(crypto, stripped, key)).toThrow();
  });

  test("a marked envelope sealed with bare (unprefixed) associated data is refused", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    const nonce = randomBytes(12);
    const bare = Uint8Array.from([...nonce, ...gcm(key, nonce, AAD).encrypt(PLAINTEXT)]);
    expect(() => openEnvelopePayload(crypto, { ...envelope, ciphertext: base64Encode(bare) }, key)).toThrow();
  });

  test("a marked envelope with altered aad fails", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    expect(() => openEnvelopePayload(crypto, { ...envelope, aad: base64Encode(OTHER_AAD) }, key)).toThrow();
  });

  test("removing the marker from an authenticated envelope fails", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    const { aadAuth: _marker, ...stripped } = envelope;
    expect(() => openEnvelopePayload(crypto, stripped, key)).toThrow();
  });

  test("a marker on a legacy-sealed value fails", () => {
    const { envelope, symmetricKey } = seal({ aad: AAD, keyPath: "secrets/example" });
    expect(() => openEnvelopePayload(crypto, { ...envelope, aadAuth: AAD_AUTH_GCM_V1 }, symmetricKey)).toThrow();
  });

  test("an unknown marker value or a marker without aad is refused", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    expect(() => openEnvelopePayload(crypto, { ...envelope, aadAuth: "future/v9" as never }, key)).toThrow();
    const { aad: _aad, ...noAad } = envelope;
    expect(() => openEnvelopePayload(crypto, noAad, key)).toThrow();
  });
});

/** An adapter that counts calls; `authDecryptLegacy` is added only when asked for. */
function countingAdapter(base: EncryptionCrypto, withLegacy: boolean) {
  const calls = { authDecrypt: 0, authDecryptLegacy: 0 };
  const adapter: EncryptionCrypto = {
    ...base,
    authDecrypt: (key, ciphertext, aad) => { calls.authDecrypt++; return base.authDecrypt(key, ciphertext, aad); },
  };
  if (withLegacy) {
    adapter.authDecryptLegacy = (key, ciphertext) => { calls.authDecryptLegacy++; return base.authDecrypt(key, ciphertext); };
  }
  return { adapter, calls };
}

describe("envelope reader with injected adapters", () => {
  /** An AAD-honoring adapter of the kind an integrator may have injected: it sealed markerless data with `aad` authenticated. */
  const { authDecryptLegacy: _defaultLegacy, ...withoutLegacy } = crypto;
  const aadHonoring: EncryptionCrypto = {
    ...withoutLegacy,
    authEncrypt: (key, plaintext, aad) => nodeSeal(key, plaintext, aad),
    authDecrypt: (key, ciphertext, aad) => nodeOpen(key, ciphertext, aad),
  };

  test("an AAD-honoring adapter without authDecryptLegacy still opens its own markerless data, once, with the raw aad", () => {
    const { envelope, symmetricKey } = seal({ aad: AAD, keyPath: "secrets/example", crypto: aadHonoring });
    const { adapter, calls } = countingAdapter(aadHonoring, false);
    expect(openEnvelopePayload(adapter, envelope, symmetricKey)).toEqual({ plaintext: PLAINTEXT, ...legacy("aad_unbound", true) });
    expect(calls).toEqual({ authDecrypt: 1, authDecryptLegacy: 0 });
    expect(() => nodeOpen(symmetricKey, Buffer.from(envelope.ciphertext, "base64"))).toThrow();
  });

  test("an adapter with authDecryptLegacy is dispatched to it exactly once and authDecrypt is not called", () => {
    const { envelope, symmetricKey } = seal({ aad: AAD, keyPath: "secrets/example" });
    const { adapter, calls } = countingAdapter(crypto, true);
    expect(openEnvelopePayload(adapter, envelope, symmetricKey).plaintext).toEqual(PLAINTEXT);
    expect(calls).toEqual({ authDecrypt: 0, authDecryptLegacy: 1 });
  });

  test("an adapter that accepts anything cannot confer a verified result", () => {
    const acceptAll: EncryptionCrypto = {
      ...crypto,
      authDecrypt: () => PLAINTEXT,
      authDecryptLegacy: () => PLAINTEXT,
    };
    const { envelope, key } = authenticatedEnvelope(AAD);
    expect(() => openEnvelopePayload(acceptAll, { ...envelope, ciphertext: base64Encode(new Uint8Array(40)) }, key)).toThrow();
    const markerless = seal({ aad: AAD, keyPath: "secrets/example" });
    expect(openEnvelopePayload(acceptAll, markerless.envelope, markerless.symmetricKey).binding).toBe("legacy_unverified");
  });

  test("a strict failure never falls back to the adapter", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    const { adapter, calls } = countingAdapter(crypto, true);
    expect(() => openEnvelopePayload(adapter, { ...envelope, aad: base64Encode(OTHER_AAD) }, key)).toThrow();
    expect(calls).toEqual({ authDecrypt: 0, authDecryptLegacy: 0 });
  });
});
