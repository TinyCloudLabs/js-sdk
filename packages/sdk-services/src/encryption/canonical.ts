/**
 * Canonical JSON serialization and content hashing for TinyCloud
 * encryption requests/responses.
 *
 * The node and SDK must agree byte-for-byte on the canonical form so
 * that body-hash bindings (`bodyHash`, `encryptedSymmetricKeyHash`,
 * `receiverPublicKeyHash`) verify on both sides.
 *
 * Canonical rules:
 * - Object keys are sorted lexicographically by code point.
 * - Strings are encoded with the JSON.stringify default (RFC 8259).
 * - Numbers are emitted via JSON.stringify; callers should restrict to
 *   integers or use string fields for high-precision values.
 * - `undefined` properties are dropped. `null` is preserved.
 * - Arrays preserve element order.
 *
 * Hashing uses SHA-256 supplied by the caller (via an `EncryptionCrypto`
 * binding) so this module stays platform-agnostic.
 */

export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json | undefined };

/**
 * Produce the canonical JSON string for {@link value}. Object keys are
 * sorted, `undefined` properties are dropped, and primitive types are
 * encoded by `JSON.stringify`.
 */
export function canonicalize(value: Json | undefined): string {
  if (value === undefined) {
    return "";
  }
  return stringify(value);
}

function stringify(value: Json): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
    case "number":
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "object": {
      if (Array.isArray(value)) {
        return `[${value.map(stringify).join(",")}]`;
      }
      const keys = Object.keys(value).sort();
      const parts: string[] = [];
      for (const k of keys) {
        const v = value[k];
        if (v === undefined) continue;
        parts.push(`${JSON.stringify(k)}:${stringify(v)}`);
      }
      return `{${parts.join(",")}}`;
    }
    default:
      throw new TypeError(
        `canonicalize: unsupported value type ${typeof value}`,
      );
  }
}

const HEX = "0123456789abcdef";

export function hexEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out += HEX[(b >> 4) & 0xf] + HEX[b & 0xf];
  }
  return out;
}

export function hexDecode(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error("hex string must have even length");
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const hi = parseInt(hex[i * 2], 16);
    const lo = parseInt(hex[i * 2 + 1], 16);
    if (Number.isNaN(hi) || Number.isNaN(lo)) {
      throw new Error("invalid hex character");
    }
    out[i] = (hi << 4) | lo;
  }
  return out;
}

const B64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Byte -> alphabet char code, built once. */
const B64_ENCODE_LUT: Uint8Array = (() => {
  const lut = new Uint8Array(64);
  for (let i = 0; i < 64; i++) lut[i] = B64_ALPHABET.charCodeAt(i);
  return lut;
})();

/**
 * Char code -> 6-bit value, built once. `=` maps to 0, which is exactly what
 * the decoder has always produced for a pad (or a stray `=`) in any position.
 */
const B64_DECODE_LUT: Uint8Array = (() => {
  const lut = new Uint8Array(128);
  for (let i = 0; i < 64; i++) lut[B64_ALPHABET.charCodeAt(i)] = i;
  return lut;
})();

const B64_NON_ALPHABET = /[^A-Za-z0-9+/=]/;
const B64_NON_ALPHABET_ALL = /[^A-Za-z0-9+/=]/g;
/** Standard, padded base64: the only shape the native decoders get. */
const B64_CANONICAL = /^[A-Za-z0-9+/]*={0,2}$/;

/** Largest argument list passed to `String.fromCharCode`. */
const CHAR_CHUNK = 0x8000;

interface NodeBufferLike {
  toString(encoding: "base64"): string;
  readonly length: number;
  [index: number]: number;
}
interface NodeBufferCtor {
  from(data: ArrayBufferLike, byteOffset: number, length: number): NodeBufferLike;
  from(data: string, encoding: "base64"): Uint8Array;
}

type Base64Backend = "buffer" | "btoa" | "js";

function hostBuffer(): NodeBufferCtor | undefined {
  const candidate = (globalThis as { Buffer?: { from?: unknown } }).Buffer;
  return candidate !== undefined && typeof candidate.from === "function"
    ? (candidate as unknown as NodeBufferCtor)
    : undefined;
}

function detectBackend(): Base64Backend {
  if (hostBuffer() !== undefined) return "buffer";
  if (typeof globalThis.btoa === "function" && typeof globalThis.atob === "function") return "btoa";
  return "js";
}

let backend: Base64Backend = detectBackend();

/**
 * Test hook: force a base64 backend (or `undefined` to re-detect). Every
 * backend produces identical output; this exists so each one can be checked.
 *
 * @internal
 */
export function __setBase64BackendForTests(next: Base64Backend | undefined): void {
  backend = next ?? detectBackend();
}

/** Standard (not url-safe), padded base64 so envelopes pass through JSON cleanly. */
export function base64Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  // A plain array (or other non-view) keeps the portable path.
  if (!ArrayBuffer.isView(bytes)) return encodeJs(bytes);
  if (backend === "buffer") {
    const B = hostBuffer();
    if (B !== undefined) return B.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  } else if (backend === "btoa") {
    return globalThis.btoa(binaryString(bytes));
  }
  return encodeJs(bytes);
}

/**
 * Decode standard base64. Characters outside `A-Za-z0-9+/=` are ignored;
 * the remaining length must be a multiple of four. Well-formed padded input
 * goes to the platform decoder; anything else keeps the historical lenient
 * decoding byte for byte.
 */
export function base64Decode(s: string): Uint8Array {
  const clean = B64_NON_ALPHABET.test(s) ? s.replace(B64_NON_ALPHABET_ALL, "") : s;
  const len = clean.length;
  if (len % 4 !== 0) {
    throw new Error("invalid base64 input");
  }
  if (len === 0) return new Uint8Array(0);
  if (backend !== "js" && B64_CANONICAL.test(clean)) {
    if (backend === "buffer") {
      const B = hostBuffer();
      if (B !== undefined) {
        // Copy into an owned buffer: Node's small Buffers share a pool, and
        // callers may hand `.buffer` to APIs that read the whole ArrayBuffer.
        const decoded = B.from(clean, "base64");
        const out = new Uint8Array(decoded.length);
        out.set(decoded);
        return out;
      }
    } else {
      const binary = globalThis.atob(clean);
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
      return out;
    }
  }
  return decodeJs(clean);
}

function binaryString(bytes: Uint8Array): string {
  if (bytes.length <= CHAR_CHUNK) {
    return String.fromCharCode.apply(null, bytes as unknown as number[]);
  }
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHAR_CHUNK) {
    parts.push(
      String.fromCharCode.apply(null, bytes.subarray(i, i + CHAR_CHUNK) as unknown as number[]),
    );
  }
  return parts.join("");
}

function encodeJs(bytes: ArrayLike<number>): string {
  const n = bytes.length;
  const out = new Uint8Array(Math.ceil(n / 3) * 4);
  const lut = B64_ENCODE_LUT;
  let o = 0;
  let i = 0;
  for (; i + 2 < n; i += 3) {
    const v = ((bytes[i]! & 0xff) << 16) | ((bytes[i + 1]! & 0xff) << 8) | (bytes[i + 2]! & 0xff);
    out[o++] = lut[(v >> 18) & 0x3f]!;
    out[o++] = lut[(v >> 12) & 0x3f]!;
    out[o++] = lut[(v >> 6) & 0x3f]!;
    out[o++] = lut[v & 0x3f]!;
  }
  if (i < n) {
    const b0 = bytes[i]! & 0xff;
    const b1 = i + 1 < n ? bytes[i + 1]! & 0xff : 0;
    out[o++] = lut[b0 >> 2]!;
    out[o++] = lut[((b0 << 4) | (b1 >> 4)) & 0x3f]!;
    out[o++] = i + 1 < n ? lut[(b1 << 2) & 0x3f]! : 0x3d;
    out[o++] = 0x3d;
  }
  return binaryString(out);
}

/** The historical decoder: `clean` holds only alphabet chars and `=`; length is a multiple of 4. */
function decodeJs(clean: string): Uint8Array {
  const len = clean.length;
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const outLen = (len / 4) * 3 - padding;
  const out = new Uint8Array(outLen);
  const lut = B64_DECODE_LUT;
  let outIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const v0 = lut[clean.charCodeAt(i)]!;
    const v1 = lut[clean.charCodeAt(i + 1)]!;
    const v2 = lut[clean.charCodeAt(i + 2)]!;
    const v3 = lut[clean.charCodeAt(i + 3)]!;
    const b0 = (v0 << 2) | (v1 >> 4);
    const b1 = ((v1 & 0x0f) << 4) | (v2 >> 2);
    const b2 = ((v2 & 0x03) << 6) | v3;
    if (outIdx < outLen) out[outIdx++] = b0;
    if (outIdx < outLen) out[outIdx++] = b1;
    if (outIdx < outLen) out[outIdx++] = b2;
  }
  return out;
}

export function utf8Encode(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

export function utf8Decode(b: Uint8Array): string {
  return new TextDecoder().decode(b);
}

/**
 * Compute `hexEncode(sha256(canonicalize(value)))`. The SHA-256 binding
 * is injected so the module remains usable in both the WASM and pure-JS
 * paths.
 */
export function canonicalHashHex(
  sha256: (bytes: Uint8Array) => Uint8Array,
  value: Json,
): string {
  const canonical = canonicalize(value);
  return hexEncode(sha256(utf8Encode(canonical)));
}
