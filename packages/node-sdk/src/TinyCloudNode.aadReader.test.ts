import { describe, expect, test } from "bun:test";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { gcm } from "@noble/ciphers/aes";
import type { EncryptionCrypto } from "@tinycloud/sdk-services";
import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { authenticatedAadBytes, decryptEnvelopeWithKey, encryptToNetwork, openEnvelopePayload } from "../../sdk-services/src/encryption/envelope";
import { AAD_AUTH_GCM_V1, type InlineEncryptedEnvelope } from "../../sdk-services/src/encryption/types";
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

describe("envelope reader", () => {
  test("a legacy envelope (aad stored, never authenticated) opens as legacy-unverified", () => {
    const receiver = wasm.vault_x25519_from_seed(new Uint8Array(32).fill(9));
    // Written by the unchanged default adapter: `aad` is stored beside the ciphertext.
    const { envelope, symmetricKey } = encryptToNetwork(crypto, {
      networkId: NETWORK_ID, networkPublicKey: receiver.publicKey, plaintext: PLAINTEXT, aad: AAD,
    });
    expect(envelope.aad).toBeDefined();
    expect(envelope.aadAuth).toBeUndefined();
    expect(nodeOpen(symmetricKey, Buffer.from(envelope.ciphertext, "base64"))).toEqual(PLAINTEXT);
    expect(openEnvelopePayload(crypto, envelope, symmetricKey)).toEqual({ plaintext: PLAINTEXT, aad: "legacy-unverified" });
    expect(decryptEnvelopeWithKey(crypto, envelope, symmetricKey)).toEqual(PLAINTEXT);
  });

  test("an envelope without aad opens unchanged and reports none", () => {
    const receiver = wasm.vault_x25519_from_seed(new Uint8Array(32).fill(9));
    const { envelope, symmetricKey } = encryptToNetwork(crypto, {
      networkId: NETWORK_ID, networkPublicKey: receiver.publicKey, plaintext: PLAINTEXT,
    });
    expect(openEnvelopePayload(crypto, envelope, symmetricKey)).toEqual({ plaintext: PLAINTEXT, aad: "none" });
  });

  test("a marked envelope opens as authenticated", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    expect(openEnvelopePayload(crypto, envelope, key)).toEqual({ plaintext: PLAINTEXT, aad: "authenticated" });
  });

  test("authenticated bytes are the fixed prefix, a u32be length and the context", () => {
    const prefix = "74696e79636c6f75642e656e6372797074696f6e2e6161642f763100";
    expect(Buffer.from(authenticatedAadBytes(new Uint8Array(0))).toString("hex")).toBe(`${prefix}00000000`);
    expect(Buffer.from(authenticatedAadBytes(bytes("abc"))).toString("hex")).toBe(`${prefix}00000003616263`);
  });

  test("empty caller context is still authenticated: stripping the marker fails", () => {
    const { envelope, key } = authenticatedEnvelope(new Uint8Array(0));
    expect(openEnvelopePayload(crypto, envelope, key)).toEqual({ plaintext: PLAINTEXT, aad: "authenticated" });
    const { aadAuth: _marker, ...stripped } = envelope;
    expect(() => openEnvelopePayload(crypto, stripped, key)).toThrow();
  });

  test("a marked envelope sealed with bare (unprefixed) associated data is refused", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    const nonce = randomBytes(12);
    const bare = Uint8Array.from([...nonce, ...gcm(key, nonce, AAD).encrypt(PLAINTEXT)]);
    expect(() => openEnvelopePayload(crypto, { ...envelope, ciphertext: base64Encode(bare) }, key)).toThrow();
  });

  test("a marked envelope with altered aad fails and is not retried without it", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    expect(() => openEnvelopePayload(crypto, { ...envelope, aad: base64Encode(OTHER_AAD) }, key)).toThrow();
  });

  test("removing the marker from an authenticated envelope fails", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    const { aadAuth: _marker, ...stripped } = envelope;
    expect(() => openEnvelopePayload(crypto, stripped, key)).toThrow();
  });

  test("a marker on a legacy-sealed value fails, with no fallback to the legacy open", () => {
    const receiver = wasm.vault_x25519_from_seed(new Uint8Array(32).fill(9));
    const { envelope, symmetricKey } = encryptToNetwork(crypto, {
      networkId: NETWORK_ID, networkPublicKey: receiver.publicKey, plaintext: PLAINTEXT, aad: AAD,
    });
    expect(() => openEnvelopePayload(crypto, { ...envelope, aadAuth: AAD_AUTH_GCM_V1 }, symmetricKey)).toThrow();
  });

  test("an unknown marker value or a marker without aad is refused", () => {
    const { envelope, key } = authenticatedEnvelope(AAD);
    expect(() => openEnvelopePayload(crypto, { ...envelope, aadAuth: "future/v9" as never }, key)).toThrow();
    const { aad: _aad, ...noAad } = envelope;
    expect(() => openEnvelopePayload(crypto, noAad, key)).toThrow();
  });
});
