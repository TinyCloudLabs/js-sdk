/**
 * Typed signing resources and canonical Ed25519 `did:key` utilities for
 * `tinycloud.signing/*`:
 *
 *   key:    urn:tinycloud:signing:<ownerDid>:credentials/<path>
 *   prefix: urn:tinycloud:signing:<ownerDid>:credentials/<prefix>/
 */

import { ed25519 } from "@noble/curves/ed25519";
import { sha512 } from "@noble/hashes/sha512";
import { pkhDid } from "@tinycloud/bootstrap";

export const SIGNING_SERVICE = "tinycloud.signing" as const;
export const SIGNING_SERVICE_SHORT = "signing" as const;
export const SIGNING_URN_PREFIX = "urn:tinycloud:signing:" as const;
export const SIGNING_NAMESPACE = "credentials" as const;
export const SIGNING_FEATURE = "signing-keys-v1" as const;
export const SIGNING_KEY_PURPOSE = "sd-jwt-kb/v1" as const;

export const SIGNING_KEY_CREATE_ABILITY = "tinycloud.signing/key.create" as const;
export const SIGNING_SIGN_KB_JWT_ABILITY = "tinycloud.signing/sign.kb-jwt" as const;
export const SIGNING_KEY_BLOCK_ABILITY = "tinycloud.signing/key.block" as const;
export const SIGNING_KEY_UNBLOCK_ABILITY = "tinycloud.signing/key.unblock" as const;
export const SIGNING_KEY_DELETE_ABILITY = "tinycloud.signing/key.delete" as const;

/** Delegable signing abilities; `key.delete` is direct-owner only. */
export const DELEGABLE_SIGNING_ABILITIES: readonly string[] = Object.freeze([
  SIGNING_KEY_CREATE_ABILITY,
  SIGNING_SIGN_KB_JWT_ABILITY,
  SIGNING_KEY_BLOCK_ABILITY,
  SIGNING_KEY_UNBLOCK_ABILITY,
]);

const SEGMENT_SOURCE = "[a-z0-9][a-z0-9._-]{0,63}";
const PATH_SOURCE = `${SEGMENT_SOURCE}(?:/${SEGMENT_SOURCE}){0,7}`;
const KEY_PATH_RE = new RegExp(`^${PATH_SOURCE}$`);
const MAX_PATH_BYTES = 255;
const PKH_EIP155_PREFIX = "did:pkh:eip155:";
const MAX_U64 = 18446744073709551615n;

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_INDEX = (() => {
  const map = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE58_ALPHABET.length; i += 1) {
    map[BASE58_ALPHABET.charCodeAt(i)] = i;
  }
  return map;
})();
const B64URL_RE = /^[A-Za-z0-9_-]*$/;

export type SigningResourceErrorCode =
  | "not_signing_urn"
  | "malformed"
  | "bad_owner"
  | "non_canonical_owner"
  | "empty_path"
  | "bad_path"
  | "path_too_long";

export class SigningResourceError extends Error {
  readonly code: SigningResourceErrorCode;
  constructor(code: SigningResourceErrorCode, message: string) {
    super(message);
    this.name = "SigningResourceError";
    this.code = code;
  }
}

export interface SigningEd25519PublicJwk {
  readonly kty: "OKP";
  readonly crv: "Ed25519";
  readonly x: string;
}

export interface ParsedSigningDidKey {
  readonly did: string;
  readonly publicKey: Uint8Array;
  readonly jwk: SigningEd25519PublicJwk;
}

export interface ParsedSigningKeyResource {
  readonly kind: "key";
  readonly ownerDid: string;
  readonly namespace: typeof SIGNING_NAMESPACE;
  readonly scopeId: string;
  readonly path: string;
}

export interface ParsedSigningPrefixResource {
  readonly kind: "prefix";
  readonly ownerDid: string;
  readonly namespace: typeof SIGNING_NAMESPACE;
  readonly scopeId: string;
  readonly prefix: string;
}

export type ParsedSigningResource = ParsedSigningKeyResource | ParsedSigningPrefixResource;

/** Unpadded base64url encoder safe for both browser and Node 20+. */
export function encodeBase64UrlBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Strict canonical unpadded base64url decoder, returning null on non-canonical input. */
export function decodeBase64UrlBytes(value: string): Uint8Array | null {
  if (typeof value !== "string" || !B64URL_RE.test(value) || value.length % 4 === 1) {
    return null;
  }
  const standard = value.replace(/-/g, "+").replace(/_/g, "/");
  let binary: string;
  try {
    binary = atob(standard + "=".repeat((4 - (standard.length % 4)) % 4));
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return encodeBase64UrlBytes(bytes) === value ? bytes : null;
}

function encodeBase58Btc(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i += 1) {
    let carry = bytes[i]!;
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j]! << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    out += BASE58_ALPHABET[digits[i]!]!;
  }
  return out;
}

function decodeBase58Btc(value: string): Uint8Array | null {
  if (typeof value !== "string" || value.length === 0) return null;
  let zeros = 0;
  while (zeros < value.length && value[zeros] === "1") zeros += 1;
  const bytes: number[] = [];
  for (let i = zeros; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 128) return null;
    const digit = BASE58_INDEX[code]!;
    if (digit === -1) return null;
    let carry = digit;
    for (let j = 0; j < bytes.length; j += 1) {
      carry += bytes[j]! * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    out[out.length - 1 - i] = bytes[i]!;
  }
  return out;
}

function bytesToNumberLE(bytes: Uint8Array): bigint {
  let out = 0n;
  for (let i = bytes.length - 1; i >= 0; i -= 1) {
    out = (out << 8n) | BigInt(bytes[i]!);
  }
  return out;
}

export function isStrictEd25519PublicKey(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) return false;
  try {
    return !ed25519.ExtendedPoint.fromHex(bytes, false).isSmallOrder();
  } catch {
    return false;
  }
}

/**
 * RFC 8032 strict Ed25519 verification matching dalek `verify_strict`: canonical `S`,
 * canonical encodings, no small-order public key or `R`, and cofactorless verification.
 */
export function verifyStrictEd25519(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array,
): boolean {
  if (
    !(signature instanceof Uint8Array) ||
    !(message instanceof Uint8Array) ||
    !(publicKey instanceof Uint8Array) ||
    signature.length !== 64 ||
    !isStrictEd25519PublicKey(publicKey) ||
    !isStrictEd25519PublicKey(signature.subarray(0, 32))
  ) {
    return false;
  }
  try {
    if (!ed25519.verify(signature, message, publicKey, { zip215: false })) {
      return false;
    }
    const Point = ed25519.ExtendedPoint;
    const R = Point.fromHex(signature.subarray(0, 32), false);
    const A = Point.fromHex(publicKey, false);
    const S = bytesToNumberLE(signature.subarray(32));
    const input = new Uint8Array(32 + 32 + message.length);
    input.set(signature.subarray(0, 32), 0);
    input.set(publicKey, 32);
    input.set(message, 64);
    const k = bytesToNumberLE(sha512(input)) % ed25519.CURVE.n;
    return Point.BASE.multiplyUnsafe(S).equals(R.add(A.multiply(k)));
  } catch {
    return false;
  }
}

export function signingDidKeyFromPublicKey(publicKey: Uint8Array): string {
  if (!isStrictEd25519PublicKey(publicKey)) {
    throw new TypeError("Ed25519 public key must be a strict 32-byte point");
  }
  const prefixed = new Uint8Array(34);
  prefixed[0] = 0xed;
  prefixed[1] = 0x01;
  prefixed.set(publicKey, 2);
  return `did:key:z${encodeBase58Btc(prefixed)}`;
}

export function signingJwkFromPublicKey(publicKey: Uint8Array): SigningEd25519PublicJwk {
  if (!isStrictEd25519PublicKey(publicKey)) {
    throw new TypeError("Ed25519 public key must be a strict 32-byte point");
  }
  return Object.freeze({
    kty: "OKP" as const,
    crv: "Ed25519" as const,
    x: encodeBase64UrlBytes(publicKey),
  });
}

export function parseSigningDidKey(did: unknown): ParsedSigningDidKey | null {
  if (typeof did !== "string" || !did.startsWith("did:key:z")) return null;
  const identifier = did.slice("did:key:z".length);
  if (identifier.length !== 47) return null;
  const bytes = decodeBase58Btc(identifier);
  if (!bytes || bytes.length !== 34 || bytes[0] !== 0xed || bytes[1] !== 0x01) return null;
  const publicKey = bytes.slice(2);
  if (!isStrictEd25519PublicKey(publicKey)) return null;
  if (`did:key:z${encodeBase58Btc(bytes)}` !== did) return null;
  return {
    did,
    publicKey,
    jwk: Object.freeze({
      kty: "OKP" as const,
      crv: "Ed25519" as const,
      x: encodeBase64UrlBytes(publicKey),
    }),
  };
}

export function parseSigningEd25519Jwk(value: unknown): ParsedSigningDidKey | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join() !== "crv,kty,x") return null;
  if (record.kty !== "OKP" || record.crv !== "Ed25519" || typeof record.x !== "string") return null;
  const publicKey = decodeBase64UrlBytes(record.x);
  if (!publicKey || !isStrictEd25519PublicKey(publicKey)) return null;
  return {
    did: signingDidKeyFromPublicKey(publicKey),
    publicKey,
    jwk: Object.freeze({
      kty: "OKP" as const,
      crv: "Ed25519" as const,
      x: record.x,
    }),
  };
}

/**
 * Validates that `ownerDid` uses an allowed, canonical sovereign owner DID:
 * EIP-55 `did:pkh:eip155:<chainId>:<address>` or canonical Ed25519 `did:key:z6Mk...`.
 */
export function assertCanonicalSigningOwner(ownerDid: string): string {
  if (typeof ownerDid !== "string" || ownerDid.length === 0) {
    throw new SigningResourceError("bad_owner", "owner DID must be a non-empty string");
  }
  if (ownerDid.startsWith(PKH_EIP155_PREFIX)) {
    const rest = ownerDid.slice(PKH_EIP155_PREFIX.length);
    const colon = rest.indexOf(":");
    const chain = colon === -1 ? "" : rest.slice(0, colon);
    const address = colon === -1 ? "" : rest.slice(colon + 1);
    if (!/^\d+$/.test(chain) || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
      throw new SigningResourceError("bad_owner", "owner DID is not a valid did:pkh:eip155");
    }
    const chainId = BigInt(chain);
    if (chainId === 0n || chainId > MAX_U64) {
      throw new SigningResourceError("bad_owner", "did:pkh:eip155 chain id must be a positive u64");
    }
    const checksummed = pkhDid(address, 1).slice(PKH_EIP155_PREFIX.length + 2);
    const canonical = `${PKH_EIP155_PREFIX}${chainId}:${checksummed}`;
    if (canonical !== ownerDid) {
      throw new SigningResourceError("non_canonical_owner", "owner DID is not in canonical EIP-55 form");
    }
    return ownerDid;
  }
  if (ownerDid.startsWith("did:key:")) {
    if (parseSigningDidKey(ownerDid) === null) {
      throw new SigningResourceError("bad_owner", "owner DID is not a canonical Ed25519 did:key");
    }
    return ownerDid;
  }
  throw new SigningResourceError(
    "bad_owner",
    "owner DID method is not supported for signing keys",
  );
}

function assertSigningPath(path: string, what: "key path" | "prefix"): void {
  if (path.length === 0) {
    throw new SigningResourceError("empty_path", `${what} must not be empty`);
  }
  if (new TextEncoder().encode(path).length > MAX_PATH_BYTES) {
    throw new SigningResourceError("path_too_long", `${what} exceeds ${MAX_PATH_BYTES} bytes`);
  }
  if (!KEY_PATH_RE.test(path)) {
    throw new SigningResourceError(
      "bad_path",
      `${what} must match ${KEY_PATH_RE.source}`,
    );
  }
}

/**
 * Parses `urn:tinycloud:signing:<ownerDid>:credentials/<path>` or prefix `.../<prefix>/`.
 * Non-canonical owners or paths are refused.
 */
export function parseSigningResource(uri: string): ParsedSigningResource {
  if (typeof uri !== "string" || !uri.startsWith(SIGNING_URN_PREFIX)) {
    throw new SigningResourceError(
      "not_signing_urn",
      `resource must start with ${SIGNING_URN_PREFIX}`,
    );
  }
  const body = uri.slice(SIGNING_URN_PREFIX.length);
  const marker = `:${SIGNING_NAMESPACE}/`;
  const sep = body.indexOf(marker);
  if (sep <= 0) {
    throw new SigningResourceError(
      "malformed",
      `resource is not <ownerDid>:${SIGNING_NAMESPACE}/<path>`,
    );
  }
  const ownerDid = assertCanonicalSigningOwner(body.slice(0, sep));
  const rawPath = body.slice(sep + marker.length);
  const scopeId = `${SIGNING_URN_PREFIX}${ownerDid}:${SIGNING_NAMESPACE}`;
  if (rawPath.endsWith("/")) {
    const prefix = rawPath.slice(0, -1);
    assertSigningPath(prefix, "prefix");
    return { kind: "prefix", ownerDid, namespace: SIGNING_NAMESPACE, scopeId, prefix };
  }
  assertSigningPath(rawPath, "key path");
  return { kind: "key", ownerDid, namespace: SIGNING_NAMESPACE, scopeId, path: rawPath };
}

/** Builds `urn:tinycloud:signing:<ownerDid>:credentials/<path>` in canonical form. */
export function formatSigningKeyResource(ownerDid: string, path: string): string {
  const canonicalOwner = assertCanonicalSigningOwner(ownerDid);
  assertSigningPath(path, "key path");
  const resource = `${SIGNING_URN_PREFIX}${canonicalOwner}:${SIGNING_NAMESPACE}/${path}`;
  if (parseSigningResource(resource).kind !== "key") {
    throw new SigningResourceError("malformed", "built resource is not a key");
  }
  return resource;
}

/** Builds `urn:tinycloud:signing:<ownerDid>:credentials/<prefix>/` in canonical form. */
export function formatSigningPrefixResource(ownerDid: string, prefix: string): string {
  const canonicalOwner = assertCanonicalSigningOwner(ownerDid);
  assertSigningPath(prefix, "prefix");
  const resource = `${SIGNING_URN_PREFIX}${canonicalOwner}:${SIGNING_NAMESPACE}/${prefix}/`;
  if (parseSigningResource(resource).kind !== "prefix") {
    throw new SigningResourceError("malformed", "built resource is not a prefix");
  }
  return resource;
}

/** True when `granted` signing resource covers `requested` signing resource without prefix confusion. */
export function signingResourceContains(granted: string, requested: string): boolean {
  let g: ParsedSigningResource;
  let r: ParsedSigningResource;
  try {
    g = parseSigningResource(granted);
    r = parseSigningResource(requested);
  } catch {
    return false;
  }
  if (g.ownerDid !== r.ownerDid) return false;
  if (g.kind === "key") {
    return r.kind === "key" && r.path === g.path;
  }
  if (r.kind === "key") {
    return r.path.startsWith(`${g.prefix}/`);
  }
  return `${r.prefix}/`.startsWith(`${g.prefix}/`);
}

/** True only when node `/info` features explicitly include `"signing-keys-v1"`. */
export function nodeSupportsSigningKeys(
  info: { features?: unknown } | null | undefined,
): boolean {
  const features = info?.features;
  return Array.isArray(features) && features.includes(SIGNING_FEATURE);
}
