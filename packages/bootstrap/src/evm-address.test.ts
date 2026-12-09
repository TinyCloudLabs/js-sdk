import { describe, expect, test } from "bun:test";
import { getAddress as viemGetAddress, isAddress as viemIsAddress } from "viem";
import { getAddress, isAddress } from "./evm-address.js";

const VECTORS = [
  "0x0000000000000000000000000000000000000000",
  "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed",
  "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
  "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359",
  "0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB",
  "0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb",
  "0xd8da6bf26964af9d7eed9e03e53415d37aa96045",
  "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
  "0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "0x1234567890abcdef1234567890abcdef12345678",
];

describe("bootstrap evm-address helpers match viem", () => {
  test("getAddress produces exact EIP-55 checksummed addresses", () => {
    for (const addr of VECTORS) {
      expect(getAddress(addr)).toBe(viemGetAddress(addr));
    }
    for (const invalid of ["", "0x", "0x1234", "1234567890abcdef1234567890abcdef12345678", "0xzzzz567890abcdef1234567890abcdef12345678", "0x1234567890abcdef1234567890abcdef1234567890"]) {
      expect(() => getAddress(invalid)).toThrow();
      expect(() => viemGetAddress(invalid)).toThrow();
    }
  });

  test("isAddress matches viem for strict and non-strict modes", () => {
    const candidates = [
      ...VECTORS,
      "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaeD",
      "0x1234",
      "not-an-address",
      "",
    ];
    for (const candidate of candidates) {
      expect(isAddress(candidate)).toBe(viemIsAddress(candidate));
      expect(isAddress(candidate, { strict: true })).toBe(viemIsAddress(candidate, { strict: true }));
      expect(isAddress(candidate, { strict: false })).toBe(viemIsAddress(candidate, { strict: false }));
    }
  });
});
