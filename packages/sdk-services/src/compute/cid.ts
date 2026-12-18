import { blake3 } from "@noble/hashes/blake3";
import { sha256 } from "@noble/hashes/sha2";
import { canonicalize, type Json } from "../encryption/canonical";
import { assertOpaqueBindingId } from "../signing/rebind";

const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const CID_PREFIX = new Uint8Array([0x01, 0x55, 0x1e, 0x20]);
const DIGEST_LEN = 32;
const CID_BYTE_LEN = CID_PREFIX.length + DIGEST_LEN;

export const COMPUTE_SPACE_ALIAS_RE = /^ca_[0-9a-f]{32}$/;
export const CREDENTIAL_SPACE_ALIAS_RE = /^tcsa_[a-z2-7]{32}$/;

function encodeBase32LowerNoPad(bytes: Uint8Array): string {
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    buffer = (buffer << 8) | bytes[i]!;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET[(buffer >> bits) & 0x1f]!;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(buffer << (5 - bits)) & 0x1f]!;
  }
  return out;
}

function decodeBase32LowerNoPad(encoded: string): Uint8Array | null {
  if (typeof encoded !== "string" || encoded.length === 0) return null;
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < encoded.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(encoded[i]!);
    if (idx === -1) return null;
    buffer = (buffer << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  if (bits >= 5 || (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0)) {
    return null;
  }
  return Uint8Array.from(out);
}

/**
 * Computes the canonical compute function CID (`CIDv1`, raw `0x55`, Blake3-256 `0x1e`,
 * lowercase base32 multibase `b...`) matching `FunctionCid::of` on `tinycloud-node`.
 */
export function functionCidFromWasm(wasm: Uint8Array): string {
  if (!(wasm instanceof Uint8Array)) {
    throw new TypeError("wasm must be a Uint8Array");
  }
  const digest = blake3(wasm);
  const full = new Uint8Array(CID_BYTE_LEN);
  full.set(CID_PREFIX, 0);
  full.set(digest, CID_PREFIX.length);
  return `b${encodeBase32LowerNoPad(full)}`;
}

/**
 * Parses a canonical compute function CID (`b...`) and returns its 32-byte Blake3 digest.
 * Throws a TypeError when the CID is malformed or uses a different multicodec/hash.
 */
export function parseFunctionCid(cid: string): Uint8Array {
  if (typeof cid !== "string" || !cid.startsWith("b")) {
    throw new TypeError("functionCid must use lowercase base32 multibase prefix 'b'");
  }
  const bytes = decodeBase32LowerNoPad(cid.slice(1));
  if (!bytes || bytes.length !== CID_BYTE_LEN) {
    throw new TypeError("functionCid must be a CIDv1 raw Blake3-256 identifier");
  }
  for (let i = 0; i < CID_PREFIX.length; i += 1) {
    if (bytes[i] !== CID_PREFIX[i]) {
      throw new TypeError("functionCid must use CIDv1 raw codec (0x55) and Blake3-256 (0x1e)");
    }
  }
  const digest = bytes.slice(CID_PREFIX.length);
  if (`b${encodeBase32LowerNoPad(bytes)}` !== cid) {
    throw new TypeError("functionCid must be canonical lowercase base32");
  }
  return digest;
}

/** Returns true when `cid` is valid and `wasm` hashes to that exact digest. */
export function verifyFunctionCid(cid: string, wasm: Uint8Array): boolean {
  if (!(wasm instanceof Uint8Array)) return false;
  let expected: Uint8Array;
  try {
    expected = parseFunctionCid(cid);
  } catch {
    return false;
  }
  const actual = blake3(wasm);
  let diff = expected.length ^ actual.length;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected[i]! ^ actual[i]!;
  }
  return diff === 0;
}

/**
 * Computes lowercase SHA-256 hex of canonical JSON for `schema`, matching
 * `Schema::hash_hex()` in `tinycloud-compute`.
 */
export function hashOutputSchemaHex(schema: Json): string {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
    throw new TypeError("schema must be a JSON object");
  }
  const canonical = canonicalize(schema);
  const digest = sha256(new TextEncoder().encode(canonical));
  let hex = "";
  for (let i = 0; i < digest.length; i += 1) {
    hex += digest[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export function assertComputeSpaceAlias(alias: string): string {
  if (typeof alias !== "string" || !COMPUTE_SPACE_ALIAS_RE.test(alias)) {
    throw new TypeError("spaceAlias must match ^ca_[0-9a-f]{32}$");
  }
  return alias;
}

export function assertCredentialSpaceAlias(alias: string): string {
  if (typeof alias !== "string" || !CREDENTIAL_SPACE_ALIAS_RE.test(alias)) {
    throw new TypeError("spaceAlias must match ^tcsa_[a-z2-7]{32}$");
  }
  return alias;
}

export function assertComputeBindingId(bindingId: string): string {
  return assertOpaqueBindingId(bindingId);
}
