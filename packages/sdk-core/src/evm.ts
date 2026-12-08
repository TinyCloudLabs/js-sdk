import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";
import { sha256 as nobleSha256 } from "@noble/hashes/sha256";
import { bytesToHex as nobleBytesToHex } from "@noble/hashes/utils";

export type Hex = `0x${string}`;

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const textEncoder = new TextEncoder();

function hexToBytesStrict(hex: string): Uint8Array {
  if (!hex.startsWith("0x")) {
    throw new Error("Expected 0x-prefixed hex string");
  }
  const body = hex.slice(2);
  if (body.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(body)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(body.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(body.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function hexToBytesFlexible(hex: string): Uint8Array {
  if (!hex.startsWith("0x")) {
    throw new Error("Expected 0x-prefixed hex string");
  }
  const body = hex.slice(2);
  if (!/^[0-9a-fA-F]*$/.test(body)) {
    throw new Error("Invalid hex string");
  }
  const padded = body.length % 2 === 1 ? `0${body}` : body;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): Hex {
  return `0x${nobleBytesToHex(bytes)}` as Hex;
}

export function sha256Bytes(bytes: Uint8Array): Uint8Array {
  return nobleSha256(bytes);
}

export function sha256(value: Uint8Array | Hex): Hex;
export function sha256(value: Uint8Array | Hex, to: "bytes"): Uint8Array;
export function sha256(value: Uint8Array | Hex, to: "hex"): Hex;
export function sha256(value: Uint8Array | Hex, to: "bytes" | "hex" = "hex"): Uint8Array | Hex {
  const input = typeof value === "string" ? hexToBytesFlexible(value) : value;
  const digest = nobleSha256(input);
  return to === "bytes" ? digest : bytesToHex(digest);
}

export function getAddress(address: string): Hex {
  if (!ADDRESS_RE.test(address)) {
    throw new Error(`Address "${address}" is invalid.`);
  }
  const lower = address.slice(2).toLowerCase();
  const hash = keccak_256(textEncoder.encode(lower));
  let out = "0x";
  for (let i = 0; i < 40; i += 1) {
    const nibble = (hash[i >> 1]! >> (i % 2 === 0 ? 4 : 0)) & 0x0f;
    out += nibble >= 8 ? lower[i]!.toUpperCase() : lower[i]!;
  }
  return out as Hex;
}

export function isAddress(value: string, options?: { strict?: boolean }): value is Hex {
  if (typeof value !== "string" || !ADDRESS_RE.test(value)) {
    return false;
  }
  if (value.toLowerCase() === value) {
    return true;
  }
  if (options?.strict !== false) {
    return getAddress(value) === value;
  }
  return true;
}

function hashEip191Message(message: string | { raw: Uint8Array | Hex }): Uint8Array {
  const rawBytes = typeof message === "string"
    ? textEncoder.encode(message)
    : typeof message.raw === "string"
      ? hexToBytesStrict(message.raw)
      : message.raw;
  const prefix = textEncoder.encode(`\x19Ethereum Signed Message:\n${rawBytes.length}`);
  const prefixed = new Uint8Array(prefix.length + rawBytes.length);
  prefixed.set(prefix, 0);
  prefixed.set(rawBytes, prefix.length);
  return keccak_256(prefixed);
}

function normalizeRecoveryBit(v: number): 0 | 1 {
  if (v === 0 || v === 1) return v;
  if (v === 27) return 0;
  if (v === 28) return 1;
  if (v >= 35) return ((v - 35) % 2) as 0 | 1;
  throw new Error(`Invalid recovery byte v: ${v}`);
}

export async function recoverMessageAddress({
  message,
  signature,
}: {
  message: string | { raw: Uint8Array | Hex };
  signature: Hex | Uint8Array;
}): Promise<Hex> {
  const digest = hashEip191Message(message);
  const sigBytes = typeof signature === "string" ? hexToBytesStrict(signature) : signature;

  let compact: Uint8Array;
  let recovery: 0 | 1;

  if (sigBytes.length === 65) {
    compact = sigBytes.subarray(0, 64);
    recovery = normalizeRecoveryBit(sigBytes[64]!);
  } else if (sigBytes.length === 64) {
    // EIP-2098 compact signature: yParity encoded in bit 255 of s.
    compact = new Uint8Array(sigBytes);
    recovery = (compact[32]! & 0x80) !== 0 ? 1 : 0;
    compact[32] = compact[32]! & 0x7f;
  } else {
    throw new Error(`Invalid signature length: ${sigBytes.length}`);
  }

  const publicKey = secp256k1.Signature.fromCompact(compact)
    .addRecoveryBit(recovery)
    .recoverPublicKey(digest)
    .toRawBytes(false);
  const addressHash = keccak_256(publicKey.subarray(1));
  return getAddress(bytesToHex(addressHash.subarray(12)));
}

export async function verifyMessage({
  address,
  message,
  signature,
}: {
  address: Hex | string;
  message: string | { raw: Uint8Array | Hex };
  signature: Hex | Uint8Array;
}): Promise<boolean> {
  try {
    const recovered = await recoverMessageAddress({ message, signature });
    return recovered === getAddress(address);
  } catch {
    return false;
  }
}
