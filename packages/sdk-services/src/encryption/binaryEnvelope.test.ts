/** The binary envelope: pinned bytes, an independent implementation, and what a record is bound to. */
import { describe, expect, test } from "bun:test";
import { createCipheriv, createHash, hkdfSync } from "node:crypto";

import {
  BINARY_ENVELOPE_OVERHEAD,
  isBinaryEnvelope,
  openBinaryEnvelope,
  readBinaryEnvelope,
  sealBinaryEnvelope,
  sealBinaryEnvelopeWithSalt,
  type ScopeKey,
} from "./binaryEnvelope";
import { hexEncode, utf8Encode } from "./canonical";

const SCOPE: ScopeKey = {
  key: Uint8Array.from({ length: 32 }, (_, i) => i),
  epoch: 2,
  spaceId: "tinycloud:pkh:eip155:1:0xabc:applications",
  prefix: "xyz.tinycloud.notes/audio/",
};
const SALT = Uint8Array.from({ length: 32 }, (_, i) => 0xa0 + i);
const RECORD = { path: "xyz.tinycloud.notes/audio/one.m4a", aad: utf8Encode("part 1") };
const PLAINTEXT = utf8Encode("binary envelope known answer");

/** magic, algorithm, reserved | epoch | scope tag | salt | ciphertext and tag */
const KNOWN_ANSWER = 
  "54434231" + "01" + "00" + "00000002" + "fa98f6a2806ba58dff3375c24ef5ba5a" +
  "a0a1a2a3a4a5a6a7a8a9aaabacadaeafb0b1b2b3b4b5b6b7b8b9babbbcbdbebf" +
  "45d0ed9f760ebe83b476ad890bf73176beed0c4ba303b92f8c4e1bc1" + "5d8651bf99e88d37651976573d76a15b";

/** The format built from its documentation with node:crypto only. */
function reference(scope: ScopeKey, record: { path: string; aad?: Uint8Array }, plaintext: Uint8Array, salt: Uint8Array): Buffer {
  const lp = (value: string | Uint8Array) => {
    const bytes = Buffer.from(value as Uint8Array);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  const epoch = Buffer.alloc(4);
  epoch.writeUInt32BE(scope.epoch);
  const tag = createHash("sha256")
    .update(Buffer.concat([Buffer.from("tinycloud/scope/v1"), lp(scope.spaceId), lp(scope.prefix)]))
    .digest().subarray(0, 16);
  const header = Buffer.concat([Buffer.from("TCB1"), Buffer.from([1, 0]), epoch, tag, salt]);
  const info = Buffer.concat([Buffer.from("tinycloud/record/v1"), lp(scope.spaceId), lp(record.path)]);
  const derived = Buffer.from(hkdfSync("sha256", scope.key, salt, info, 44));
  const cipher = createCipheriv("aes-256-gcm", derived.subarray(0, 32), derived.subarray(32));
  cipher.setAAD(Buffer.concat([header, lp(record.aad ?? new Uint8Array(0))]));
  return Buffer.concat([header, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
}

describe("known answers", () => {
  test("the sealed bytes are pinned", async () => {
    const sealed = await sealBinaryEnvelopeWithSalt(SCOPE, RECORD, PLAINTEXT, SALT);
    expect(hexEncode(sealed)).toBe(KNOWN_ANSWER);
    expect(await openBinaryEnvelope(SCOPE, RECORD, sealed)).toEqual(PLAINTEXT);
  });

  test("they match an independent implementation of the documented format", async () => {
    for (const record of [RECORD, { path: RECORD.path }]) {
      const sealed = await sealBinaryEnvelopeWithSalt(SCOPE, record, PLAINTEXT, SALT);
      expect(Buffer.from(sealed).equals(reference(SCOPE, record, PLAINTEXT, SALT))).toBe(true);
    }
  });
});

describe("round trip", () => {
  for (const size of [0, 1, 1024, 1024 * 1024 + 1]) {
    test(`${size} bytes cost a fixed ${BINARY_ENVELOPE_OVERHEAD} bytes more`, async () => {
      const plaintext = new Uint8Array(size).map((_, i) => i * 31);
      const sealed = await sealBinaryEnvelope(SCOPE, RECORD, plaintext);
      expect(sealed.length).toBe(size + BINARY_ENVELOPE_OVERHEAD);
      expect(BINARY_ENVELOPE_OVERHEAD).toBe(74);
      expect(await openBinaryEnvelope(SCOPE, RECORD, sealed)).toEqual(plaintext);
    });
  }

  test("an envelope inside a larger buffer opens", async () => {
    const sealed = await sealBinaryEnvelope(SCOPE, RECORD, PLAINTEXT);
    const buffer = new Uint8Array(sealed.length + 9);
    buffer.set(sealed, 5);
    expect(await openBinaryEnvelope(SCOPE, RECORD, buffer.subarray(5, 5 + sealed.length))).toEqual(PLAINTEXT);
  });

  test("each record gets its own salt", async () => {
    const [a, b] = await Promise.all([sealBinaryEnvelope(SCOPE, RECORD, PLAINTEXT), sealBinaryEnvelope(SCOPE, RECORD, PLAINTEXT)]);
    expect(hexEncode(readBinaryEnvelope(a).salt)).not.toBe(hexEncode(readBinaryEnvelope(b).salt));
  });
});

describe("what a record is bound to", () => {
  const other: ReadonlyArray<[string, Partial<ScopeKey>, Partial<typeof RECORD>]> = [
    ["key", { key: new Uint8Array(32).fill(9) }, {}],
    ["epoch", { epoch: 3 }, {}],
    ["space", { spaceId: `${SCOPE.spaceId}2` }, {}],
    ["prefix", { prefix: "xyz.tinycloud.notes/" }, {}],
    ["path", {}, { path: "xyz.tinycloud.notes/audio/two.m4a" }],
    ["AAD", {}, { aad: utf8Encode("part 2") }],
    ["missing AAD", {}, { aad: undefined }],
  ];
  for (const [name, scope, record] of other) {
    test(`another ${name} does not open it`, async () => {
      const sealed = await sealBinaryEnvelope(SCOPE, RECORD, PLAINTEXT);
      await expect(openBinaryEnvelope({ ...SCOPE, ...scope }, { ...RECORD, ...record }, sealed)).rejects.toThrow();
    });
  }

  test("every byte is authenticated", async () => {
    const sealed = await sealBinaryEnvelope(SCOPE, RECORD, PLAINTEXT);
    for (let index = 0; index < sealed.length; index++) {
      const changed = Uint8Array.from(sealed);
      changed[index]! ^= 1;
      await expect(openBinaryEnvelope(SCOPE, RECORD, changed)).rejects.toThrow();
    }
    await expect(openBinaryEnvelope(SCOPE, RECORD, sealed.subarray(0, -1))).rejects.toThrow();
  });
});

test("only binary envelopes are recognised", async () => {
  expect(isBinaryEnvelope(await sealBinaryEnvelope(SCOPE, RECORD, new Uint8Array(0)))).toBe(true);
  expect(isBinaryEnvelope(utf8Encode(JSON.stringify({ v: 1, ciphertext: "x".repeat(100) })))).toBe(false);
  expect(isBinaryEnvelope(utf8Encode("TCB1"))).toBe(false);
  expect(() => readBinaryEnvelope(new Uint8Array(200))).toThrow("not a supported binary envelope");
});

test("a malformed scope key is refused", async () => {
  await expect(sealBinaryEnvelope({ ...SCOPE, key: new Uint8Array(16) }, RECORD, PLAINTEXT)).rejects.toThrow("32 bytes");
  for (const epoch of [0, -1, 1.5, 2 ** 32]) {
    await expect(sealBinaryEnvelope({ ...SCOPE, epoch }, RECORD, PLAINTEXT)).rejects.toThrow("epoch");
  }
});
