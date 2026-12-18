import { isStrictEd25519Point, keccak_256 } from "./crypto";
import { asciiBytes, decodeBase64Url, encodeBase64Url, isObject } from "./encoding";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_INDEX = (() => {
  const map = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE58_ALPHABET.length; i += 1) {
    map[BASE58_ALPHABET.charCodeAt(i)] = i;
  }
  return map;
})();

export interface Ed25519PublicJwk {
  readonly kty: "OKP";
  readonly crv: "Ed25519";
  readonly x: string;
}

export interface Ed25519KeyDid {
  readonly did: string;
  readonly publicKey: Uint8Array;
  readonly jwk: Ed25519PublicJwk;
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

/** Builds a frozen RFC 7800/8037 OKP Ed25519 public JWK from a strict 32-byte public key. */
export function ed25519JwkFromPublicKey(publicKey: Uint8Array): Ed25519PublicJwk {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32 || !isStrictEd25519Point(publicKey)) {
    throw new TypeError("Ed25519 public key must be a strict 32-byte point");
  }
  return Object.freeze({
    kty: "OKP" as const,
    crv: "Ed25519" as const,
    x: encodeBase64Url(publicKey),
  });
}

/** Encodes a strict 32-byte Ed25519 public key as canonical `did:key:z6Mk...`. */
export function didKeyFromEd25519PublicKey(publicKey: Uint8Array): string {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32 || !isStrictEd25519Point(publicKey)) {
    throw new TypeError("Ed25519 public key must be a strict 32-byte point");
  }
  const prefixed = new Uint8Array(34);
  prefixed[0] = 0xed;
  prefixed[1] = 0x01;
  prefixed.set(publicKey, 2);
  return `did:key:z${encodeBase58Btc(prefixed)}`;
}

/** Parses canonical Ed25519 `did:key:z6Mk...` (strict RFC 8032 point and multicodec [0xed, 0x01]). */
export function parseEd25519DidKey(did: unknown): Ed25519KeyDid | null {
  if (typeof did !== "string" || !did.startsWith("did:key:z")) return null;
  const identifier = did.slice("did:key:z".length);
  if (identifier.length !== 47) return null;
  const bytes = decodeBase58Btc(identifier);
  if (!bytes || bytes.length !== 34 || bytes[0] !== 0xed || bytes[1] !== 0x01) return null;
  const publicKey = bytes.slice(2);
  if (!isStrictEd25519Point(publicKey)) return null;
  if (`did:key:z${encodeBase58Btc(bytes)}` !== did) return null;
  return {
    did,
    publicKey,
    jwk: Object.freeze({
      kty: "OKP" as const,
      crv: "Ed25519" as const,
      x: encodeBase64Url(publicKey),
    }),
  };
}

/** Parses a strict RFC 7800/8037 OKP Ed25519 public JWK (`{ kty: "OKP", crv: "Ed25519", x }`). */
export function parseEd25519PublicJwk(value: unknown): Ed25519KeyDid | null {
  if (!isObject(value)) return null;
  if (Object.keys(value).sort().join() !== "crv,kty,x") return null;
  if (value.kty !== "OKP" || value.crv !== "Ed25519" || typeof value.x !== "string") return null;
  let publicKey: Uint8Array;
  try {
    publicKey = decodeBase64Url(value.x, "bad-cnf");
  } catch {
    return null;
  }
  if (publicKey.length !== 32 || !isStrictEd25519Point(publicKey)) return null;
  return {
    did: didKeyFromEd25519PublicKey(publicKey),
    publicKey,
    jwk: Object.freeze({
      kty: "OKP" as const,
      crv: "Ed25519" as const,
      x: value.x,
    }),
  };
}

/** Principal equality for canonical Ed25519 `did:key` holders. */
export function keyDidPrincipalsEqual(a: unknown, b: unknown): boolean {
  const left = parseEd25519DidKey(a);
  const right = parseEd25519DidKey(b);
  return left !== null && right !== null && left.did === right.did;
}

export interface PkhDid {
  chainId: string;
  /** Lowercase `0x` + 40 hex. */
  address: string;
}

/** EIP-55 checksummed form of a `0x` + 40 hex address. */
export function toChecksumAddress(address: string): string {
  const lower = address.slice(2).toLowerCase();
  const hash = keccak_256(asciiBytes(lower));
  let out = "0x";
  for (let i = 0; i < 40; i += 1) {
    const nibble = (hash[i >> 1]! >> (i % 2 === 0 ? 4 : 0)) & 0xf;
    out += nibble >= 8 ? lower[i]!.toUpperCase() : lower[i]!;
  }
  return out;
}

/** All-lowercase or correctly checksummed. An all-uppercase address, or a mixed-case one with a wrong EIP-55 checksum, is refused. */
export function isValidAddress(address: string): boolean {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) return false;
  const body = address.slice(2);
  if (body === body.toLowerCase()) return true;
  return toChecksumAddress(address) === address;
}

/** Canonical `did:pkh:eip155:<chainId>:<EIP-55 address>` of a valid pkh DID, or null. */
export function canonicalPkhDid(did: unknown): string | null {
  const parsed = parsePkhDid(did);
  return parsed ? `did:pkh:eip155:${parsed.chainId}:${toChecksumAddress(parsed.address)}` : null;
}

/** Parses `did:pkh:eip155:<chainId>:<address>`; null for anything else (no byte fallback). */
export function parsePkhDid(did: unknown): PkhDid | null {
  if (typeof did !== "string") return null;
  const match = /^did:pkh:eip155:(0|[1-9][0-9]{0,15}):(0x[0-9a-fA-F]{40})$/.exec(did);
  if (!match || !isValidAddress(match[2]!)) return null;
  return { chainId: match[1]!, address: match[2]!.toLowerCase() };
}

/** Principal equality: the exact eip155 chain id and the same address bytes. Never compares strings. */
export function pkhPrincipalsEqual(a: unknown, b: unknown): boolean {
  const left = parsePkhDid(a);
  const right = parsePkhDid(b);
  return left !== null && right !== null && left.chainId === right.chainId && left.address === right.address;
}

/**
 * The one key billing, Exo and credentials.org use for a verified subject: the lowercase 20-byte
 * address. It is chain-independent because v1 accepts only externally owned accounts (their control
 * does not depend on the chain). Accepting contract wallets or other chains would require adding
 * the chain here.
 */
export function registryKey(subject: string): string {
  const parsed = parsePkhDid(subject);
  if (!parsed) throw new TypeError("registryKey needs a did:pkh:eip155 subject");
  return parsed.address;
}
