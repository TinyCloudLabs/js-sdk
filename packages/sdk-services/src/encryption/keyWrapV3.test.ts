import { describe, expect, test } from "bun:test";
import { x25519 } from "@noble/curves/ed25519";
import { gcm } from "@noble/ciphers/aes";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha256";
import { ml_kem768 } from "@noble/post-quantum/ml-kem";
import { base64Decode, base64Encode, canonicalize, utf8Encode } from "./canonical";
import { KEY_WRAP_V2_ALG, assertKeyWrapAlgorithm, isKeyWrapV2, isKeyWrapV3, openKeyV1, openKeyV2, readKeyWrapV2, type KeyWrapContext } from "./keyWrap";
import {
  KEY_WRAP_V3_ALG, ML_KEM_768_CIPHERTEXT_BYTES, ML_KEM_768_PUBLIC_KEY_BYTES, assertKeyWrapV3KemPublicKey, generateKeyWrapV3KemSeed, mlKem768PublicKeyIsReduced, keyWrapRecipientOf, keyWrapV3KemKeyId, keyWrapV3KemPublicKey, openKeyV3, readKeyWrapV3, sealKeyForRecipient, sealKeyV3, sealKeyV3WithRandomness,
} from "./keyWrapV3";
import v3 from "./fixtures/key-wrap-v3.json";
import v2 from "./fixtures/key-wrap-v2.json";
import acvp from "./fixtures/ml-kem-768-acvp.json";

const d = base64Decode;
// Fixture JSON widens metadata to a union of shapes: the context is checked at run time by the code under test.
const contextOf = (vector: { purpose: string; context: unknown }): KeyWrapContext =>
  ({ ...(vector.context as Omit<KeyWrapContext, "purpose">), purpose: vector.purpose as KeyWrapContext["purpose"] });
const fixtureRecipient = (vector: (typeof v3.vectors)[number]) => ({ x25519PrivateKey: d(vector.recipientX25519PrivateKey), kemSeed: d(vector.recipientKemSeed) });

const secret = { x25519PrivateKey: new Uint8Array(32).fill(7), kemSeed: new Uint8Array(64).fill(9) };
const recipient = { x25519PublicKey: x25519.getPublicKey(secret.x25519PrivateKey), kemPublicKey: keyWrapV3KemPublicKey(secret.kemSeed) };
const plaintext = new Uint8Array(32).fill(42);
const context: KeyWrapContext = { purpose: "network-key", networkId: "", keyPath: "share/test", keyVersion: 1, metadata: { contentType: "text/plain" } };

function replaceHeader(wrapped: Uint8Array, change: (h: Record<string, unknown>) => void): Uint8Array {
  const length = new DataView(wrapped.buffer, wrapped.byteOffset).getUint32(4);
  const header = JSON.parse(new TextDecoder().decode(wrapped.subarray(8, 8 + length)));
  change(header);
  const bytes = utf8Encode(canonicalize(header));
  const out = new Uint8Array(8 + bytes.length + wrapped.length - 8 - length);
  out.set(wrapped.subarray(0, 4));
  new DataView(out.buffer).setUint32(4, bytes.length);
  out.set(bytes, 8);
  out.set(wrapped.subarray(8 + length), 8 + bytes.length);
  return out;
}

describe("ML-KEM-768 matches FIPS 203 (NIST ACVP vectors)", () => {
  for (const vector of acvp.keyGen) {
    test(`keyGen tc ${vector.tcId}`, () => {
      const { publicKey, secretKey } = ml_kem768.keygen(new Uint8Array([...d(vector.d), ...d(vector.z)]));
      expect(publicKey).toEqual(d(vector.ek));
      expect(secretKey).toEqual(d(vector.dk));
    });
  }
  for (const vector of acvp.encapsulation) {
    test(`encapsulation tc ${vector.tcId}`, () => {
      const { cipherText, sharedSecret } = ml_kem768.encapsulate(d(vector.ek), d(vector.m));
      expect(cipherText).toEqual(d(vector.c));
      expect(sharedSecret).toEqual(d(vector.k));
    });
  }
  for (const vector of acvp.decapsulation) {
    test(`decapsulation tc ${vector.tcId} (${vector.reason})`, () => {
      expect(ml_kem768.decapsulate(d(vector.c), d(vector.dk))).toEqual(d(vector.k));
    });
  }
  for (const vector of acvp.encapsulationKeyCheck) {
    test(`encapsulation key check tc ${vector.tcId} (${vector.reason})`, () => {
      if (vector.testPassed) assertKeyWrapV3KemPublicKey(d(vector.ek));
      else expect(() => assertKeyWrapV3KemPublicKey(d(vector.ek))).toThrow("Invalid recipient ML-KEM public key");
    });
  }
});

describe("key wrap v3 known-answer vectors", () => {
  for (const vector of v3.vectors) {
    test(`${vector.name}: every intermediate value, the exact frame, and the plaintext`, () => {
      const r = fixtureRecipient(vector);
      const kemPublicKey = keyWrapV3KemPublicKey(r.kemSeed);
      expect(kemPublicKey.length).toBe(ML_KEM_768_PUBLIC_KEY_BYTES);
      expect(base64Encode(kemPublicKey)).toBe(vector.recipientKemPublicKey);
      expect(base64Encode(keyWrapV3KemKeyId(kemPublicKey))).toBe(vector.recipientKemKeyId);
      expect(base64Encode(x25519.getPublicKey(r.x25519PrivateKey))).toBe(vector.recipientX25519PublicKey);
      const { cipherText, sharedSecret } = ml_kem768.encapsulate(kemPublicKey, d(vector.kemMessage));
      expect(base64Encode(cipherText)).toBe(vector.kemCiphertext);
      expect(base64Encode(sharedSecret)).toBe(vector.kemSharedSecret);
      const ssX = x25519.getSharedSecret(d(vector.ephemeralPrivateKey), d(vector.recipientX25519PublicKey));
      expect(base64Encode(ssX)).toBe(vector.x25519SharedSecret);
      const info = new Uint8Array([...utf8Encode("tinycloud.encryption.key-wrap/v3"), ...cipherText, ...d(vector.ephemeralPublicKey), ...d(vector.recipientX25519PublicKey), ...d(vector.recipientKemKeyId)]);
      expect(base64Encode(info)).toBe(vector.kdfInfo);
      expect(info.length).toBe(32 + 1088 + 32 + 32 + 32);
      expect(base64Encode(hkdf(sha256, new Uint8Array([...sharedSecret, ...ssX]), d(vector.salt), info, 32))).toBe(vector.wrapKey);

      const wrapped = sealKeyV3WithRandomness({ x25519PublicKey: d(vector.recipientX25519PublicKey), kemPublicKey }, d(vector.plaintext), contextOf(vector), {
        ephemeralPrivateKey: d(vector.ephemeralPrivateKey), salt: d(vector.salt), nonce: d(vector.nonce), kemMessage: d(vector.kemMessage),
      });
      expect(base64Encode(wrapped)).toBe(vector.wrappedKey);
      expect(openKeyV3(r, d(vector.wrappedKey), contextOf(vector))).toEqual(d(vector.plaintext));
      const { header, nonce } = readKeyWrapV3(wrapped);
      expect(header).toMatchObject({ v: 3, alg: KEY_WRAP_V3_ALG, kem: "x25519+ml-kem-768", kdf: "hkdf-sha256", aead: "aes-256-gcm", salt: vector.salt, ephemeralPublicKey: vector.ephemeralPublicKey, recipientPublicKey: vector.recipientX25519PublicKey, recipientKemKeyId: vector.recipientKemKeyId, kemCiphertext: vector.kemCiphertext });
      expect(base64Encode(nonce)).toBe(vector.nonce);
    });
  }

  test("every negative vector fails to open", () => {
    const root = v3.vectors[0]!;
    const recipients = {
      fixture: fixtureRecipient(root),
      other: { x25519PrivateKey: d(v3.otherRecipient.x25519PrivateKey), kemSeed: d(v3.otherRecipient.kemSeed) },
      "other-kem": { x25519PrivateKey: d(root.recipientX25519PrivateKey), kemSeed: d(v3.otherRecipient.kemSeed) },
      "other-x25519": { x25519PrivateKey: d(v3.otherRecipient.x25519PrivateKey), kemSeed: d(root.recipientKemSeed) },
    };
    expect(v3.negative.length).toBeGreaterThanOrEqual(20);
    // Each vector must fail at its own layer, so a vector caught by an earlier check cannot hide a missing later one.
    const AEAD = "aes/gcm: invalid ghash tag";
    const layer: Record<string, string> = {
      "tampered-header-key-version": AEAD, "tampered-header-salt": AEAD, "tampered-header-metadata": AEAD,
      "non-canonical-header": "Non-canonical v3 key wrap header",
      "header-claims-v2": "Invalid v3 key wrap header", "unknown-header-field": "Invalid v3 key wrap header",
      "tampered-mlkem-ciphertext-first-byte": AEAD, "tampered-mlkem-ciphertext-last-byte": AEAD,
      "truncated-mlkem-ciphertext": "Invalid key wrap encoding",
      "tampered-x25519-ephemeral": AEAD, "tampered-x25519-ephemeral-bit": AEAD,
      "tampered-recipient-x25519": "Key wrap recipient mismatch", "tampered-recipient-kem-key-id": "Key wrap recipient mismatch",
      "tampered-aead-tag": AEAD, "tampered-aead-ciphertext": AEAD, "tampered-nonce": AEAD,
      "swapped-recipient": "Key wrap recipient mismatch", "swapped-recipient-kem-only": "Key wrap recipient mismatch",
      "swapped-recipient-x25519-only": "Key wrap recipient mismatch",
      "truncated-tag": "Invalid v3 key wrap length", "truncated-after-nonce": "Invalid v3 key wrap length",
      "truncated-mid-header": "Invalid v3 key wrap length", "truncated-prefix": "Invalid v3 key wrap frame",
      "header-length-overflow": "Invalid v3 key wrap length",
    };
    expect(Object.keys(layer).sort()).toEqual(v3.negative.map((vector) => vector.name).sort());
    for (const vector of v3.negative) {
      const expected = { ...contextOf(root), ...((vector as { context?: Partial<KeyWrapContext> }).context ?? {}) };
      let message = "opened";
      try { openKeyV3(recipients[vector.recipient as keyof typeof recipients], d(vector.wrappedKey), expected); }
      catch (error) { message = (error as Error).message; }
      expect(`${vector.name}: ${message}`).toBe(`${vector.name}: ${layer[vector.name]}`);
    }
  });

  test("the negative vectors cover the required cases", () => {
    const names = v3.negative.map((vector) => vector.name);
    for (const prefix of ["tampered-header", "tampered-mlkem-ciphertext", "tampered-x25519", "swapped-recipient", "truncated"]) {
      expect(names.some((name) => name.startsWith(prefix))).toBe(true);
    }
  });
});

describe("key wrap v3", () => {
  test("round trips root and named contexts with fresh randomness every time", () => {
    for (const keyPath of ["", "share/test"]) {
      const expected = { ...context, keyPath };
      const first = sealKeyV3(recipient, plaintext, expected);
      const second = sealKeyV3(recipient, plaintext, expected);
      expect(openKeyV3(secret, first, expected)).toEqual(plaintext);
      expect(first).not.toEqual(second);
      const [a, b] = [readKeyWrapV3(first).header, readKeyWrapV3(second).header];
      expect(a.salt).not.toBe(b.salt);
      expect(a.ephemeralPublicKey).not.toBe(b.ephemeralPublicKey);
      expect(a.kemCiphertext).not.toBe(b.kemCiphertext);
      expect(d(a.kemCiphertext).length).toBe(ML_KEM_768_CIPHERTEXT_BYTES);
    }
  });

  test("checks every expected context field", () => {
    const wrapped = sealKeyV3(recipient, plaintext, context);
    for (const changed of [{ purpose: "receiver-key" as const }, { networkId: "other" }, { keyPath: "share/other" }, { keyVersion: 2 }, { metadata: {} }]) {
      expect(() => openKeyV3(secret, wrapped, { ...context, ...changed })).toThrow();
    }
  });

  test("rejects malformed closed headers and frames", () => {
    const wrapped = sealKeyV3(recipient, plaintext, context);
    for (const change of [
      (h: Record<string, unknown>) => { h.extra = 1; },
      (h: Record<string, unknown>) => { delete h.kemCiphertext; },
      (h: Record<string, unknown>) => { delete h.recipientKemKeyId; },
      (h: Record<string, unknown>) => { h.v = 2; },
      (h: Record<string, unknown>) => { h.alg = KEY_WRAP_V2_ALG; },
      (h: Record<string, unknown>) => { h.kem = "x25519"; },
      (h: Record<string, unknown>) => { h.kdf = "hkdf-sha512"; },
      (h: Record<string, unknown>) => { h.kemCiphertext = base64Encode(new Uint8Array(1089)); },
      (h: Record<string, unknown>) => { h.kemCiphertext = (h.kemCiphertext as string).replace(/=*$/, ""); },
      (h: Record<string, unknown>) => { h.recipientKemKeyId = base64Encode(new Uint8Array(31)); },
      (h: Record<string, unknown>) => { h.keyVersion = 0; },
    ]) expect(() => readKeyWrapV3(replaceHeader(wrapped, change))).toThrow();
    for (const length of [0, 4, 7, 8, 100, wrapped.length - 17]) expect(() => openKeyV3(secret, wrapped.subarray(0, length), context)).toThrow();
    const huge = wrapped.slice();
    new DataView(huge.buffer).setUint32(4, 65537);
    expect(() => readKeyWrapV3(huge)).toThrow();
    const notJson = wrapped.slice();
    notJson[8] = 0xff;
    expect(() => readKeyWrapV3(notJson)).toThrow("Invalid v3 key wrap header");
  });

  test("refuses non-contributory X25519 recipients and malformed ML-KEM keys", () => {
    expect(() => sealKeyV3({ ...recipient, x25519PublicKey: new Uint8Array(32) }, plaintext, context)).toThrow();
    expect(() => sealKeyV3({ ...recipient, kemPublicKey: recipient.kemPublicKey.subarray(1) }, plaintext, context)).toThrow("Invalid recipient ML-KEM public key");
    const invalid = acvp.encapsulationKeyCheck.find((vector) => !vector.testPassed)!;
    expect(() => sealKeyV3({ ...recipient, kemPublicKey: d(invalid.ek) }, plaintext, context)).toThrow("Invalid recipient ML-KEM public key");
  });

  test("v3 frames are not v2 frames, and v2 readers refuse them", () => {
    const wrapped = sealKeyV3(recipient, plaintext, context);
    expect(isKeyWrapV3(wrapped)).toBe(true);
    expect(isKeyWrapV2(wrapped)).toBe(false);
    expect(() => readKeyWrapV2(wrapped)).toThrow();
    expect(() => openKeyV2(secret.x25519PrivateKey, wrapped, context)).toThrow();
    // Envelopes don't carry v3 yet: the envelope algorithm check is unchanged and refuses it.
    expect(() => assertKeyWrapAlgorithm(wrapped, KEY_WRAP_V3_ALG)).toThrow("Unsupported key wrap algorithm");
  });

  test("a fresh ML-KEM seed is 64 random bytes and gives a valid key", () => {
    const a = generateKeyWrapV3KemSeed();
    const b = generateKeyWrapV3KemSeed();
    expect(a.length).toBe(64);
    expect(a).not.toEqual(b);
    assertKeyWrapV3KemPublicKey(keyWrapV3KemPublicKey(a));
    expect(() => keyWrapV3KemPublicKey(new Uint8Array(32))).toThrow("Invalid ML-KEM seed");
  });
});

describe("sender choice: v3 when the recipient has an ML-KEM key; v2 only by explicit fallback", () => {
  test("a known ML-KEM key always means v3, whatever the fallback policy", () => {
    for (const v2Fallback of ["forbid", "allow-when-recipient-has-no-kem-key"] as const) {
      const sealed = sealKeyForRecipient(recipient, plaintext, context, { v2Fallback });
      expect(sealed.alg).toBe(KEY_WRAP_V3_ALG);
      expect(sealed.fallback).toBe(false);
      expect(openKeyV3(secret, sealed.wrapped, context)).toEqual(plaintext);
    }
  });

  test("a malformed ML-KEM key throws; it never downgrades", () => {
    for (const kemPublicKey of [new Uint8Array(0), recipient.kemPublicKey.subarray(0, 100), d(acvp.encapsulationKeyCheck.find((v) => !v.testPassed)!.ek)]) {
      expect(() => sealKeyForRecipient({ ...recipient, kemPublicKey }, plaintext, context, { v2Fallback: "allow-when-recipient-has-no-kem-key" })).toThrow();
    }
  });

  test("no ML-KEM key: forbidden by default policy, v2 with fallback: true only when allowed", () => {
    for (const kemPublicKey of [undefined, null]) {
      expect(() => sealKeyForRecipient({ x25519PublicKey: recipient.x25519PublicKey, kemPublicKey }, plaintext, context, { v2Fallback: "forbid" })).toThrow("v2 fallback is forbidden");
      const sealed = sealKeyForRecipient({ x25519PublicKey: recipient.x25519PublicKey, kemPublicKey }, plaintext, context, { v2Fallback: "allow-when-recipient-has-no-kem-key" });
      expect(sealed).toMatchObject({ alg: KEY_WRAP_V2_ALG, fallback: true });
      expect(openKeyV2(secret.x25519PrivateKey, sealed.wrapped, context)).toEqual(plaintext);
    }
  });

  test("the fallback policy is required, never assumed", () => {
    expect(() => sealKeyForRecipient(recipient, plaintext, context, {} as never)).toThrow("Key wrap fallback policy required");
    expect(() => sealKeyForRecipient(recipient, plaintext, context, undefined as never)).toThrow("Key wrap fallback policy required");
  });

  test("a network descriptor's ML-KEM key is read strictly", () => {
    const publicEncryptionKey = base64Encode(recipient.x25519PublicKey);
    expect(keyWrapRecipientOf({ publicEncryptionKey }).kemPublicKey).toBeUndefined();
    expect(keyWrapRecipientOf({ publicEncryptionKey, publicKemKey: null }).kemPublicKey).toBeUndefined();
    expect(keyWrapRecipientOf({ publicEncryptionKey, publicKemKey: base64Encode(recipient.kemPublicKey) }).kemPublicKey).toEqual(recipient.kemPublicKey);
    for (const publicKemKey of ["", "AAAA", base64Encode(recipient.kemPublicKey).replace(/=*$/, ""), base64Encode(recipient.kemPublicKey.subarray(1)), acvp.encapsulationKeyCheck.find((v) => !v.testPassed)!.ek]) {
      expect(() => keyWrapRecipientOf({ publicEncryptionKey, publicKemKey })).toThrow();
    }
  });
});

describe("v1 and v2 still open (existing fixtures)", () => {
  for (const vector of v2.vectors) {
    test(`opens ${vector.name}`, () => {
      const wrapped = d(vector.wrappedKey);
      const privateKey = d(vector.recipientPrivateKey);
      const opened = vector.version === 2
        ? openKeyV2(privateKey, wrapped, contextOf(vector))
        : openKeyV1(privateKey, wrapped);
      expect(opened).toEqual(d(vector.plaintext));
      expect(() => openKeyV3({ x25519PrivateKey: privateKey, kemSeed: new Uint8Array(64) }, wrapped, contextOf(vector))).toThrow();
    });
  }

  test("openKeyV1 refuses v2 and v3 frames and short input", () => {
    const v2Wrapped = d(v2.vectors[1]!.wrappedKey);
    expect(() => openKeyV1(d(v2.vectors[1]!.recipientPrivateKey), v2Wrapped)).toThrow();
    expect(() => openKeyV1(secret.x25519PrivateKey, sealKeyV3(recipient, plaintext, context))).toThrow();
    expect(() => openKeyV1(secret.x25519PrivateKey, new Uint8Array(60))).toThrow();
  });
});

describe("our own FIPS 203 §7.2 encapsulation-key check", () => {
  // Sets coefficient `index` (0..767) of t̂ to `value` in a copy of a valid key.
  function withCoefficient(ek: Uint8Array, index: number, value: number): Uint8Array {
    const out = new Uint8Array(ek);
    const offset = Math.floor(index / 2) * 3;
    if (index % 2 === 0) { out[offset] = value & 0xff; out[offset + 1] = (out[offset + 1]! & 0xf0) | (value >> 8); }
    else { out[offset + 1] = (out[offset + 1]! & 0x0f) | ((value & 0x0f) << 4); out[offset + 2] = value >> 4; }
    return out;
  }

  test("a coefficient of q or more anywhere in t̂ is refused; q − 1 is accepted", () => {
    const ek = recipient.kemPublicKey;
    expect(mlKem768PublicKeyIsReduced(ek)).toBe(true);
    for (const index of [0, 1, 2, 255, 256, 511, 512, 766, 767]) {
      for (const value of [3329, 3330, 4095]) {
        const bad = withCoefficient(ek, index, value);
        expect(mlKem768PublicKeyIsReduced(bad)).toBe(false);
        expect(() => assertKeyWrapV3KemPublicKey(bad)).toThrow("Invalid recipient ML-KEM public key");
      }
      expect(mlKem768PublicKeyIsReduced(withCoefficient(ek, index, 3328))).toBe(true);
    }
    // The last 32 bytes are the seed ρ, not coefficients: any value is fine there.
    const seedChanged = new Uint8Array(ek); seedChanged.fill(0xff, ML_KEM_768_PUBLIC_KEY_BYTES - 32);
    expect(mlKem768PublicKeyIsReduced(seedChanged)).toBe(true);
    expect(mlKem768PublicKeyIsReduced(ek.subarray(1))).toBe(false);
  });

  test("it rejects the NIST ACVP invalid keys on its own", () => {
    for (const vector of acvp.encapsulationKeyCheck) expect(mlKem768PublicKeyIsReduced(d(vector.ek))).toBe(vector.testPassed);
  });
});

// A reference v3 sealer written from the spec, so a test can change one input of the KDF or the frame and nothing else.
function referenceSeal(options: {
  headerEphemeral?: (ephemeral: Uint8Array) => Uint8Array;
  plaintext?: Uint8Array;
  pad?: number;
} = {}): Uint8Array {
  const e = new Uint8Array(32).fill(11);
  const salt = new Uint8Array(32).fill(12);
  const nonce = new Uint8Array(12).fill(13);
  const ephemeral = x25519.getPublicKey(e);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipient.kemPublicKey, new Uint8Array(32).fill(14));
  const ssX = x25519.getSharedSecret(e, recipient.x25519PublicKey);
  const kemKeyId = keyWrapV3KemKeyId(recipient.kemPublicKey);
  const metadata = options.pad === undefined ? context.metadata : { ...context.metadata, pad: "x".repeat(options.pad) };
  const header = {
    ...context, metadata, v: 3, alg: KEY_WRAP_V3_ALG, kem: "x25519+ml-kem-768", kdf: "hkdf-sha256", aead: "aes-256-gcm",
    salt: base64Encode(salt), ephemeralPublicKey: base64Encode((options.headerEphemeral ?? ((x) => x))(ephemeral)),
    recipientPublicKey: base64Encode(recipient.x25519PublicKey), recipientKemKeyId: base64Encode(kemKeyId),
    kemCiphertext: base64Encode(cipherText),
  };
  const bytes = utf8Encode(canonicalize(header));
  const aad = new Uint8Array(8 + bytes.length);
  aad.set(utf8Encode("TCW3"));
  new DataView(aad.buffer).setUint32(4, bytes.length);
  aad.set(bytes, 8);
  // The KDF always binds the ephemeral key the sealer really used.
  const info = new Uint8Array([...utf8Encode("tinycloud.encryption.key-wrap/v3"), ...cipherText, ...ephemeral, ...recipient.x25519PublicKey, ...kemKeyId]);
  const key = hkdf(sha256, new Uint8Array([...sharedSecret, ...ssX]), salt, info, 32);
  const sealed = gcm(key, nonce, aad).encrypt(options.plaintext ?? plaintext);
  return new Uint8Array([...aad, ...nonce, ...sealed]);
}

const headerLength = (wrapped: Uint8Array) => new DataView(wrapped.buffer, wrapped.byteOffset).getUint32(4);

describe("key wrap v3 hardening", () => {
  test("the reference sealer matches openKeyV3", () => {
    expect(openKeyV3(secret, referenceSeal(), context)).toEqual(plaintext);
  });

  test("an equivalent ephemeral key with the top bit flipped fails at the KDF, not at a parser", () => {
    const flip = (ephemeral: Uint8Array) => { const out = ephemeral.slice(); out[31]! ^= 0x80; return out; };
    const flipped = flip(x25519.getPublicKey(new Uint8Array(32).fill(11)));
    // X25519 ignores the top bit, so both encodings give the same shared secret...
    expect(x25519.getSharedSecret(secret.x25519PrivateKey, flipped)).toEqual(x25519.getSharedSecret(secret.x25519PrivateKey, x25519.getPublicKey(new Uint8Array(32).fill(11))));
    // ...and the frame is well formed with a consistent AAD; only the KDF input (the exact ephemeral bytes) differs.
    const wrapped = referenceSeal({ headerEphemeral: flip });
    expect(readKeyWrapV3(wrapped).header.ephemeralPublicKey).toBe(base64Encode(flipped));
    expect(() => openKeyV3(secret, wrapped, context)).toThrow("aes/gcm: invalid ghash tag");
  });

  test("a low-order or non-canonical X25519 ephemeral key is refused on open", () => {
    const p = (1n << 255n) - 19n;
    const le = (value: bigint) => { const out = new Uint8Array(32); for (let i = 0; i < 32; i++) { out[i] = Number(value & 0xffn); value >>= 8n; } return out; };
    const points = [0n, 1n, 325606250916557431795983626356110631294008115727848805560023387167927233504n,
      39382357235489614581723060781553021112529911719440698176882885853963445705823n, p - 1n, p, p + 1n];
    for (const point of points) {
      const wrapped = referenceSeal({ headerEphemeral: () => le(point) });
      expect(() => openKeyV3(secret, wrapped, context)).toThrow(/Invalid key agreement|invalid private or public key received/);
    }
  });

  test("frame edges: the declared header length, the 64 KiB header limit, a trailing byte and a swapped marker", () => {
    const wrapped = referenceSeal();
    const length = headerLength(wrapped);
    for (const declared of [length - 1, length + 1]) {
      const changed = wrapped.slice();
      new DataView(changed.buffer).setUint32(4, declared);
      expect(() => openKeyV3(secret, changed, context)).toThrow();
    }
    for (const declared of [65536, 65537]) {
      const changed = wrapped.slice();
      new DataView(changed.buffer).setUint32(4, declared);
      expect(() => openKeyV3(secret, changed, context)).toThrow("Invalid v3 key wrap length");
    }
    // A header of exactly 64 KiB is accepted by both sealer and reader; one byte more is refused by both.
    const base = headerLength(referenceSeal({ pad: 0 }));
    const atLimit = referenceSeal({ pad: 65536 - base });
    expect(headerLength(atLimit)).toBe(65536);
    expect(openKeyV3(secret, atLimit, { ...context, metadata: { ...context.metadata, pad: "x".repeat(65536 - base) } })).toEqual(plaintext);
    const overLimit = referenceSeal({ pad: 65537 - base });
    expect(() => readKeyWrapV3(overLimit)).toThrow("Invalid v3 key wrap length");
    expect(() => sealKeyV3(recipient, plaintext, { ...context, metadata: { ...context.metadata, pad: "x".repeat(65537 - base) } })).toThrow("Key wrap header too large");
    expect(sealKeyV3(recipient, plaintext, { ...context, metadata: { ...context.metadata, pad: "x".repeat(65536 - base) } }).length).toBe(wrapped.length + 65536 - length);
    const trailing = new Uint8Array([...wrapped, 0]);
    expect(() => openKeyV3(secret, trailing, context)).toThrow("Invalid v3 key wrap length");
    const swapped = wrapped.slice();
    swapped.set(utf8Encode("TCW2"));
    expect(() => openKeyV3(secret, swapped, context)).toThrow("Invalid v3 key wrap frame");
    expect(() => readKeyWrapV2(swapped)).toThrow("Invalid v2 key wrap header");
  });

  test("a v3 wrap carries exactly one 32-byte key", () => {
    for (const length of [0, 16, 31, 33, 64]) {
      expect(() => sealKeyV3(recipient, new Uint8Array(length), context)).toThrow("Invalid wrapped key length");
      // Correctly sealed and tagged, but not 32 bytes: refused before decryption.
      expect(() => openKeyV3(secret, referenceSeal({ plaintext: new Uint8Array(length) }), context)).toThrow("Invalid v3 key wrap length");
    }
  });

  test("a v1-declared wrap that carries a TCW3 marker is refused, as a v2 marker is", () => {
    const wrapped = sealKeyV3(recipient, plaintext, context);
    expect(() => assertKeyWrapAlgorithm(wrapped, "x25519-aes256gcm/v1")).toThrow("Key wrap algorithm mismatch");
    expect(() => assertKeyWrapAlgorithm(wrapped, KEY_WRAP_V2_ALG)).toThrow("Key wrap algorithm mismatch");
  });

  test("a __proto__ metadata key is refused when sealing and opening", () => {
    const metadata = JSON.parse('{"__proto__":"x"}') as Record<string, string>;
    expect(Object.keys(metadata)).toEqual(["__proto__"]);
    expect(() => sealKeyV3(recipient, plaintext, { ...context, metadata })).toThrow("Invalid key wrap context");
    const wrapped = replaceHeader(sealKeyV3(recipient, plaintext, context), (h) => { h.metadata = metadata; });
    expect(() => openKeyV3(secret, wrapped, { ...context, metadata })).toThrow("Invalid key wrap context");
  });
});
