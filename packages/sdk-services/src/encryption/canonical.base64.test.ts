/**
 * base64 parity (TC-1441): every backend (Node/Bun `Buffer`, browser
 * `btoa`/`atob`, portable JS) must produce byte-for-byte what the previous
 * pure-JS implementation produced, including its lenient decoding of
 * non-canonical input and its errors.
 */
import { afterEach, describe, expect, test } from "bun:test";

import { __setBase64BackendForTests, base64Decode, base64Encode } from "./canonical";

// The implementation this change replaced, kept verbatim as the reference.
function legacyEncode(bytes: Uint8Array): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += chars[(b0 >> 2) & 0x3f];
    out += chars[((b0 << 4) | (b1 >> 4)) & 0x3f];
    out += i + 1 < bytes.length ? chars[((b1 << 2) | (b2 >> 6)) & 0x3f] : "=";
    out += i + 2 < bytes.length ? chars[b2 & 0x3f] : "=";
  }
  return out;
}

function legacyDecode(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/=]/g, "");
  const len = clean.length;
  if (len % 4 !== 0) {
    throw new Error("invalid base64 input");
  }
  const padding =
    clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const outLen = (len / 4) * 3 - padding;
  const out = new Uint8Array(outLen);
  const lookup: Record<string, number> = {};
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < chars.length; i++) lookup[chars[i]] = i;

  let outIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const v0 = lookup[clean[i]] ?? 0;
    const v1 = lookup[clean[i + 1]] ?? 0;
    const v2 = clean[i + 2] === "=" ? 0 : (lookup[clean[i + 2]] ?? 0);
    const v3 = clean[i + 3] === "=" ? 0 : (lookup[clean[i + 3]] ?? 0);
    const b0 = (v0 << 2) | (v1 >> 4);
    const b1 = ((v1 & 0x0f) << 4) | (v2 >> 2);
    const b2 = ((v2 & 0x03) << 6) | v3;
    if (outIdx < outLen) out[outIdx++] = b0;
    if (outIdx < outLen) out[outIdx++] = b1;
    if (outIdx < outLen) out[outIdx++] = b2;
  }
  return out;
}

let seed = 0x9e3779b9;
function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out[i] = seed >>> 24;
  }
  return out;
}

function decodeOutcome(decode: (s: string) => Uint8Array, s: string): { bytes: number[] } | { error: string } {
  try {
    const out = decode(s);
    expect(out).toBeInstanceOf(Uint8Array);
    return { bytes: Array.from(out) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

const SIZES = [0, 1, 2, 3, 4, 5, 6, 7, 31, 32, 33, 44, 63, 64, 65, 255, 256, 1023, 1024, 4096, 0x8000 - 1, 0x8000, 0x8000 + 1, 65_537];

const NON_CANONICAL_INPUTS = [
  "",
  "=",
  "==",
  "===",
  "====",
  "A",
  "AB",
  "ABC",
  "ABCD",
  "AB==",
  "ABC=",
  "QQ==",
  "QR==", // non-zero padding bits
  "QUI=",
  "QUJ=", // non-zero padding bits
  "A===",
  "=AAA",
  "A=AA",
  "AA=A",
  "AA==AA==", // padding mid-string
  "AAAA====",
  "AAA=AAAA",
  "QUJD\nREVG",
  " QUJD REVG ",
  "QUJD\r\nREVG\t",
  "QU-JD_REVG", // url-safe chars are stripped, not translated
  "-_-_",
  "QUJD!!!!",
  "QUJ",
  "QUJDR",
  "ÿQUJD", // non-ASCII stripped
  "😀QUJD",
  "QUJDREVGR0g=",
  "QUJDREVGR0hJ",
  "AAECAwQFBgcICQ==",
];

const BACKENDS = ["buffer", "btoa", "js"] as const;

afterEach(() => {
  __setBase64BackendForTests(undefined);
});

describe.each(BACKENDS)("base64 (%s backend)", (backend) => {
  test("encodes every size exactly as the previous implementation", () => {
    __setBase64BackendForTests(backend);
    for (const size of SIZES) {
      const bytes = randomBytes(size);
      expect(base64Encode(bytes)).toBe(legacyEncode(bytes));
    }
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(base64Encode(all)).toBe(legacyEncode(all));
    expect(base64Encode(new Uint8Array(1000).fill(0xff))).toBe(legacyEncode(new Uint8Array(1000).fill(0xff)));
  });

  test("encodes a subarray view without reading outside it", () => {
    __setBase64BackendForTests(backend);
    const backing = randomBytes(100);
    const view = backing.subarray(7, 50);
    expect(base64Encode(view)).toBe(legacyEncode(view));
    expect(base64Encode(view)).toBe(legacyEncode(Uint8Array.from(view)));
  });

  test("round-trips and decodes canonical input exactly as the previous implementation", () => {
    __setBase64BackendForTests(backend);
    for (const size of SIZES) {
      const bytes = randomBytes(size);
      const encoded = legacyEncode(bytes);
      const decoded = base64Decode(encoded);
      expect(Array.from(decoded)).toEqual(Array.from(bytes));
      expect(Array.from(decoded)).toEqual(Array.from(legacyDecode(encoded)));
    }
  });

  test("keeps the lenient decoding and errors of non-canonical input", () => {
    __setBase64BackendForTests(backend);
    for (const input of NON_CANONICAL_INPUTS) {
      expect({ input, outcome: decodeOutcome(base64Decode, input) })
        .toEqual({ input, outcome: decodeOutcome(legacyDecode, input) });
    }
  });

  test("matches the previous decoder on random strings over the alphabet, pads and noise", () => {
    __setBase64BackendForTests(backend);
    const pool = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/====  \n-_.";
    for (let round = 0; round < 2000; round++) {
      const length = randomBytes(1)[0]! % 24;
      const picks = randomBytes(length);
      let input = "";
      for (const pick of picks) input += pool[pick % pool.length];
      expect({ input, outcome: decodeOutcome(base64Decode, input) })
        .toEqual({ input, outcome: decodeOutcome(legacyDecode, input) });
    }
  });

  test("returns a plain Uint8Array that owns its whole ArrayBuffer", () => {
    __setBase64BackendForTests(backend);
    const decoded = base64Decode(legacyEncode(randomBytes(32)));
    expect(Object.getPrototypeOf(decoded)).toBe(Uint8Array.prototype);
    expect(decoded.byteOffset).toBe(0);
    expect(decoded.buffer.byteLength).toBe(32);
    const empty = base64Decode("");
    expect(empty.length).toBe(0);
  });
});

describe("base64 backend selection", () => {
  test("defaults to the native Buffer backend on Bun/Node", () => {
    // Forcing `undefined` re-detects; on Bun the Buffer path is chosen, which
    // the parity suite above already pins to the reference output.
    __setBase64BackendForTests(undefined);
    const bytes = randomBytes(10);
    expect(base64Encode(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  });

  test("falls back to the portable path when the Buffer global disappears", () => {
    const original = globalThis.Buffer;
    try {
      __setBase64BackendForTests("buffer");
      // @ts-expect-error simulate a runtime without Buffer
      globalThis.Buffer = undefined;
      const bytes = randomBytes(40);
      expect(base64Encode(bytes)).toBe(legacyEncode(bytes));
      expect(Array.from(base64Decode(legacyEncode(bytes)))).toEqual(Array.from(bytes));
    } finally {
      globalThis.Buffer = original;
    }
  });
});

describe("base64 performance", () => {
  function time(fn: () => void): number {
    const start = performance.now();
    fn();
    return performance.now() - start;
  }

  test("1 MiB encode and decode are faster than the previous implementation", () => {
    const bytes = randomBytes(1024 * 1024);
    const encoded = legacyEncode(bytes);
    // Warm both paths once so JIT tiering doesn't decide the comparison.
    base64Encode(bytes);
    base64Decode(encoded);
    legacyDecode(encoded.slice(0, 4096));

    const legacyEncodeMs = time(() => legacyEncode(bytes));
    const legacyDecodeMs = time(() => legacyDecode(encoded));
    const encodeMs = time(() => base64Encode(bytes));
    const decodeMs = time(() => base64Decode(encoded));

    expect(encodeMs).toBeLessThan(legacyEncodeMs);
    expect(decodeMs).toBeLessThan(legacyDecodeMs);
  });

  test.each(["btoa", "js"] as const)("the %s backend handles 4 MiB without a stack overflow", (backend) => {
    __setBase64BackendForTests(backend);
    const bytes = randomBytes(4 * 1024 * 1024);
    const encoded = base64Encode(bytes);
    expect(encoded.length).toBe(Math.ceil(bytes.length / 3) * 4);
    const decoded = base64Decode(encoded);
    expect(decoded.length).toBe(bytes.length);
    expect(decoded[12345]).toBe(bytes[12345]);
    expect(decoded[bytes.length - 1]).toBe(bytes[bytes.length - 1]);
  });
});
