/** AES-256-GCM payloads with bound AAD: known answers, runtime parity and AAD mismatch. */
import { afterEach, describe, expect, test } from "bun:test";
import { createCipheriv, createDecipheriv } from "node:crypto";

import { vaultDecrypt, vaultEncrypt, vaultEncryptWithNonce } from "../vault/vaultFunctions";
import { aeadDecrypt, aeadDecryptWithNonce, aeadEncrypt, aeadEncryptWithNonce, openPayload, openPayloadSync, sealPayload } from "./aead";
import { hexDecode, hexEncode, utf8Encode } from "./canonical";
import type { EncryptionCrypto } from "./types";

const realCrypto = globalThis.crypto;
const setCrypto = (value: unknown) =>
  Object.defineProperty(globalThis, "crypto", { value, configurable: true, writable: true });
afterEach(() => setCrypto(realCrypto));

/** A plain-http origin: random bytes, no `subtle`. */
const withoutSubtle = () =>
  setCrypto({ getRandomValues: realCrypto.getRandomValues.bind(realCrypto) });

// The AES-256-GCM specification's test case 16 (McGrew & Viega).
const KAT = {
  key: hexDecode("feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308"),
  nonce: hexDecode("cafebabefacedbaddecaf888"),
  aad: hexDecode("feedfacedeadbeeffeedfacedeadbeefabaddad2"),
  plaintext: hexDecode(
    "d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72" +
      "1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39",
  ),
  sealed:
    "522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa" +
    "8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662" +
    "76fc6ece0f4e1768cddf8853bb2d551b",
};

const KEY = new Uint8Array(32).fill(7);
const AAD = utf8Encode("tinycloud.vault:space:key");
const PLAINTEXT = utf8Encode("a record");

describe("AES-256-GCM known answers", () => {
  test("WebCrypto matches the specification's vector with AAD", async () => {
    const sealed = await aeadEncryptWithNonce(KAT.key, KAT.nonce, KAT.plaintext, KAT.aad);
    expect(hexEncode(sealed)).toBe(KAT.sealed);
    expect(await aeadDecryptWithNonce(KAT.key, KAT.nonce, sealed, KAT.aad)).toEqual(KAT.plaintext);
  });

  test("without crypto.subtle the result is the same", async () => {
    withoutSubtle();
    const sealed = await aeadEncryptWithNonce(KAT.key, KAT.nonce, KAT.plaintext, KAT.aad);
    expect(hexEncode(sealed)).toBe(KAT.sealed);
    expect(await aeadDecryptWithNonce(KAT.key, KAT.nonce, sealed, KAT.aad)).toEqual(KAT.plaintext);
  });

  test("the synchronous vault functions match it too", () => {
    const blob = vaultEncryptWithNonce(KAT.key, KAT.nonce, KAT.plaintext, KAT.aad);
    expect(hexEncode(blob)).toBe(hexEncode(KAT.nonce) + KAT.sealed);
    expect(vaultDecrypt(KAT.key, blob, KAT.aad)).toEqual(KAT.plaintext);
  });
});

describe("AES-256-GCM across implementations", () => {
  const node = {
    open(blob: Uint8Array, aad?: Uint8Array): Uint8Array {
      const cipher = createDecipheriv("aes-256-gcm", KEY, blob.subarray(0, 12));
      if (aad) cipher.setAAD(aad);
      cipher.setAuthTag(blob.subarray(-16));
      return new Uint8Array(Buffer.concat([cipher.update(blob.subarray(12, -16)), cipher.final()]));
    },
    seal(aad?: Uint8Array) {
      const nonce = new Uint8Array(12).fill(3);
      const cipher = createCipheriv("aes-256-gcm", KEY, nonce);
      if (aad) cipher.setAAD(aad);
      return new Uint8Array(Buffer.concat([nonce, cipher.update(PLAINTEXT), cipher.final(), cipher.getAuthTag()]));
    },
  };

  for (const aad of [undefined, AAD]) {
    test(`WebCrypto, noble and node:crypto open each other (${aad ? "with" : "no"} AAD)`, async () => {
      const web = await aeadEncrypt(KEY, PLAINTEXT, aad);
      expect(vaultDecrypt(KEY, web, aad)).toEqual(PLAINTEXT);
      expect(node.open(web, aad)).toEqual(PLAINTEXT);
      expect(await aeadDecrypt(KEY, vaultEncrypt(KEY, PLAINTEXT, aad), aad)).toEqual(PLAINTEXT);
      expect(await aeadDecrypt(KEY, node.seal(aad), aad)).toEqual(PLAINTEXT);
      withoutSubtle();
      expect(await aeadDecrypt(KEY, web, aad)).toEqual(PLAINTEXT);
    });
  }

  test("an empty plaintext and a subarray view round-trip", async () => {
    expect(await aeadDecrypt(KEY, await aeadEncrypt(KEY, new Uint8Array(0), AAD), AAD)).toEqual(new Uint8Array(0));
    const view = utf8Encode("xx a record xx").subarray(3, 11);
    expect(new TextDecoder().decode(await aeadDecrypt(KEY, await aeadEncrypt(KEY, view, AAD), AAD))).toBe("a record");
  });

  test("each encryption uses a fresh nonce", async () => {
    const [a, b] = await Promise.all([aeadEncrypt(KEY, PLAINTEXT), aeadEncrypt(KEY, PLAINTEXT)]);
    expect(hexEncode(a.subarray(0, 12))).not.toBe(hexEncode(b.subarray(0, 12)));
  });
});

const TAMPERED: ReadonlyArray<[string, Uint8Array | undefined]> = [
  ["changed", utf8Encode("tinycloud.vault:space:other")],
  ["missing", undefined],
  ["empty", new Uint8Array(0)],
  ["longer", utf8Encode("tinycloud.vault:space:key ")],
];

describe("a different AAD is refused", () => {
  for (const [name, aad] of TAMPERED) {
    test(`${name} AAD`, async () => {
      const sealed = await aeadEncrypt(KEY, PLAINTEXT, AAD);
      await expect(aeadDecrypt(KEY, sealed, aad)).rejects.toThrow();
      expect(() => vaultDecrypt(KEY, sealed, aad)).toThrow("aead::Error");
      withoutSubtle();
      await expect(aeadDecrypt(KEY, sealed, aad)).rejects.toThrow();
    });
  }

  test("a changed byte, a short blob or a wrong-size key", async () => {
    const sealed = await aeadEncrypt(KEY, PLAINTEXT, AAD);
    for (const index of [0, 12, sealed.length - 1]) {
      const changed = Uint8Array.from(sealed);
      changed[index]! ^= 1;
      await expect(aeadDecrypt(KEY, changed, AAD)).rejects.toThrow();
    }
    await expect(aeadDecrypt(KEY, new Uint8Array(27), AAD)).rejects.toThrow("blob too short");
    await expect(aeadEncrypt(new Uint8Array(16), PLAINTEXT, AAD)).rejects.toThrow("32 bytes");
  });
});

describe("envelope payloads", () => {
  const sync = { authEncrypt: vaultEncrypt, authDecrypt: vaultDecrypt } as unknown as EncryptionCrypto;
  const both = { ...sync, authEncryptAsync: aeadEncrypt, authDecryptAsync: aeadDecrypt } as EncryptionCrypto;

  for (const [name, crypto] of [["synchronous", sync], ["asynchronous", both]] as const) {
    test(`${name} primitives bind the AAD`, async () => {
      const sealed = await sealPayload(crypto, KEY, PLAINTEXT, AAD);
      expect(await openPayload(crypto, KEY, sealed, AAD)).toEqual(PLAINTEXT);
      expect(openPayloadSync(crypto, KEY, sealed, AAD)).toEqual(PLAINTEXT);
      for (const [, aad] of TAMPERED) {
        await expect(openPayload(crypto, KEY, sealed, aad)).rejects.toThrow();
        expect(() => openPayloadSync(crypto, KEY, sealed, aad)).toThrow();
      }
    });

    test(`${name} primitives still open a stored payload sealed without AAD`, async () => {
      const sealed = await sealPayload(crypto, KEY, PLAINTEXT, undefined);
      expect(await openPayload(crypto, KEY, sealed, AAD)).toEqual(PLAINTEXT);
      expect(openPayloadSync(crypto, KEY, sealed, AAD)).toEqual(PLAINTEXT);
    });
  }

  test("the asynchronous primitives are preferred", async () => {
    const calls: string[] = [];
    const crypto = {
      authEncrypt: () => { calls.push("sync"); return new Uint8Array(28); },
      authEncryptAsync: async () => { calls.push("async"); return new Uint8Array(28); },
    } as unknown as EncryptionCrypto;
    await sealPayload(crypto, KEY, PLAINTEXT, AAD);
    expect(calls).toEqual(["async"]);
  });
});
