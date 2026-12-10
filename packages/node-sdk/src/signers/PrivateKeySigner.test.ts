import { describe, expect, test } from "bun:test";
import { PrivateKeySigner } from "./PrivateKeySigner";

// Hardhat / Anvil default account #0.
const HARDHAT_KEY = "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const HARDHAT_ADDRESS = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const CURVE_ORDER = "fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141";

describe("PrivateKeySigner.getAddress", () => {
  test("derives the checksummed address for a 0x-prefixed key", async () => {
    expect(await new PrivateKeySigner(`0x${HARDHAT_KEY}`).getAddress()).toBe(HARDHAT_ADDRESS);
  });

  test("derives the same address for an unprefixed key", async () => {
    expect(await new PrivateKeySigner(HARDHAT_KEY).getAddress()).toBe(HARDHAT_ADDRESS);
  });

  test("returns the cached address on repeat calls", async () => {
    const signer = new PrivateKeySigner(HARDHAT_KEY);
    expect(await signer.getAddress()).toBe(await signer.getAddress());
  });

  test("address is derived from the public key, not taken from the key bytes", async () => {
    for (const key of [HARDHAT_KEY, "11".repeat(32), "4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f"]) {
      const address = await new PrivateKeySigner(key).getAddress();
      expect(address).toMatch(/^0x[0-9a-fA-F]{40}$/);
      expect(address.toLowerCase()).not.toBe(`0x${key.slice(0, 40)}`.toLowerCase());
    }
  });

  test("rejects the all-zero key", async () => {
    await expect(new PrivateKeySigner("00".repeat(32)).getAddress()).rejects.toThrow();
  });

  test("rejects a key equal to the curve order", async () => {
    await expect(new PrivateKeySigner(`0x${CURVE_ORDER}`).getAddress()).rejects.toThrow();
  });

  test("rejects non-hex input of the right length", async () => {
    await expect(new PrivateKeySigner("zz".repeat(32)).getAddress()).rejects.toThrow();
    await expect(new PrivateKeySigner(`0x${"g".repeat(64)}`).getAddress()).rejects.toThrow();
  });

  test("rejects keys of the wrong length at construction", () => {
    expect(() => new PrivateKeySigner(HARDHAT_KEY.slice(2))).toThrow();
    expect(() => new PrivateKeySigner(`${HARDHAT_KEY}00`)).toThrow();
  });
});
