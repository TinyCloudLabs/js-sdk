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

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

type Base64Backend = "buffer" | "btoa" | "js";

/** `Buffer` (Node/Bun), else `btoa`/`atob` (browsers), else the portable JS codec. */
const detectBackend = (): Base64Backend =>
  typeof (globalThis as { Buffer?: { from?: unknown } }).Buffer?.from === "function"
    ? "buffer"
    : typeof btoa === "function" && typeof atob === "function" ? "btoa" : "js";

let backend = detectBackend();

/**
 * Test hook: force a base64 backend (or `undefined` to re-detect). Every
 * backend produces identical output; this exists so each one can be checked.
 *
 * @internal
 */
export function __setBase64BackendForTests(next: Base64Backend | undefined): void {
  backend = next ?? detectBackend();
}

/** The host `Buffer` while the `buffer` backend is selected and still present. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const hostBuffer = (): any => backend === "buffer" ? (globalThis as any).Buffer : undefined;

/** Standard (not url-safe), padded base64 so envelopes pass through JSON cleanly. */
export function base64Encode(bytes: Uint8Array): string {
  // Plain arrays (non-views) keep the portable path.
  if (ArrayBuffer.isView(bytes)) {
    const B = hostBuffer();
    if (B) return B.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
    if (backend === "btoa") {
      // Chunked so `fromCharCode` never sees an argument list large enough to overflow the stack.
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return btoa(binary);
    }
  }
  // Portable path, unchanged output: three bytes (missing ones read as 0) -> four chars.
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64_CHARS[(n >> 18) & 63] + B64_CHARS[(n >> 12) & 63] +
      (i + 1 < bytes.length ? B64_CHARS[(n >> 6) & 63] : "=") +
      (i + 2 < bytes.length ? B64_CHARS[n & 63] : "=");
  }
  return out;
}

const WELL_FORMED_BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Decode standard base64. Characters outside `A-Za-z0-9+/=` are ignored;
 * the remaining length must be a multiple of four. Well-formed padded input
 * goes to the platform decoder; anything else keeps the historical lenient
 * decoding byte for byte.
 */
export function base64Decode(s: string): Uint8Array {
  // Well-formed input, the usual case, is scanned once and not copied.
  const wellFormed = WELL_FORMED_BASE64.test(s);
  const clean = wellFormed ? s : s.replace(/[^A-Za-z0-9+/=]/g, "");
  const len = clean.length;
  if (len % 4 !== 0) {
    throw new Error("invalid base64 input");
  }
  if (backend !== "js" && (wellFormed || WELL_FORMED_BASE64.test(clean))) {
    const B = hostBuffer();
    // Copied into an owned buffer: Node's small Buffers share a pool, and
    // callers may hand `.buffer` to APIs that read the whole ArrayBuffer.
    if (B) return new Uint8Array(B.from(clean, "base64"));
    if (backend === "btoa") return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
  }
  // The historical lenient decoder: `=` reads as 0 wherever it appears, and
  // writes past the padded length are dropped (typed arrays ignore them).
  const out = new Uint8Array((len / 4) * 3 - (clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0));
  for (let i = 0, o = 0; i < len; i += 4) {
    let n = 0;
    for (let j = i; j < i + 4; j++) n = (n << 6) | Math.max(0, B64_CHARS.indexOf(clean[j]));
    out[o++] = n >> 16;
    out[o++] = n >> 8;
    out[o++] = n;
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
