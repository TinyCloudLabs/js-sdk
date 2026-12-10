import { keccak_256 } from "@noble/hashes/sha3";

export type Hex = `0x${string}`;

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const utf8 = (value: string): Uint8Array => new TextEncoder().encode(value);

export function getAddress(address: string): Hex {
  if (!ADDRESS_RE.test(address)) {
    throw new Error(`Address "${address}" is invalid.`);
  }
  const lower = address.slice(2).toLowerCase();
  const hash = keccak_256(utf8(lower));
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
