import { describe, expect, it } from "bun:test";
import {
  bytesToHex as viemBytesToHex,
  getAddress as viemGetAddress,
  isAddress as viemIsAddress,
  recoverMessageAddress as viemRecoverMessageAddress,
  sha256 as viemSha256,
  verifyMessage as viemVerifyMessage,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  bytesToHex,
  getAddress,
  isAddress,
  recoverMessageAddress,
  sha256,
  sha256Bytes,
  verifyMessage,
  type Hex,
} from "./evm";

const TEST_ACCOUNTS = [
  privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"),
  privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"),
  privateKeyToAccount("0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
];

function toEip2098Compact(sig: Hex): Hex {
  const rHex = sig.slice(2, 66);
  let s = BigInt(`0x${sig.slice(66, 130)}`);
  const v = Number.parseInt(sig.slice(130), 16);
  const yParity = v >= 27 ? v - 27 : v;
  if (yParity === 1) {
    s |= 1n << 255n;
  }
  return `0x${rHex}${s.toString(16).padStart(64, "0")}`;
}

function withV(sig: Hex, v: number): Hex {
  return `${sig.slice(0, 130)}${v.toString(16).padStart(2, "0")}` as Hex;
}

describe("evm helpers", () => {
  it("matches viem getAddress and isAddress across valid and invalid inputs", () => {
    const validLower = TEST_ACCOUNTS[0]!.address.toLowerCase();
    const validUpper = `0x${validLower.slice(2).toUpperCase()}`;
    const validChecksum = TEST_ACCOUNTS[0]!.address;
    // Flip case of first hex alpha character to corrupt EIP-55 checksum.
    const alphaIdx = validChecksum.slice(2).search(/[a-fA-F]/);
    const ch = validChecksum[2 + alphaIdx]!;
    const badMixed =
      validChecksum.slice(0, 2 + alphaIdx) +
      (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()) +
      validChecksum.slice(3 + alphaIdx);

    for (const addr of [validLower, validUpper, validChecksum, badMixed]) {
      expect(getAddress(addr)).toBe(viemGetAddress(addr));
      expect(isAddress(addr)).toBe(viemIsAddress(addr));
      expect(isAddress(addr, { strict: true })).toBe(viemIsAddress(addr, { strict: true }));
      expect(isAddress(addr, { strict: false })).toBe(viemIsAddress(addr, { strict: false }));
    }

    for (const invalid of ["", "0x", "0x1234", validLower.slice(2), "0x" + "zz".repeat(20)]) {
      expect(isAddress(invalid)).toBe(viemIsAddress(invalid));
      expect(isAddress(invalid, { strict: false })).toBe(viemIsAddress(invalid, { strict: false }));
      expect(() => getAddress(invalid)).toThrow();
    }
  });

  it("matches viem bytesToHex and sha256", () => {
    const inputs = [
      new Uint8Array([]),
      new Uint8Array([0, 1, 15, 16, 255]),
      new TextEncoder().encode("TinyCloud policy digest\0{\"a\":1}"),
    ];
    for (const bytes of inputs) {
      expect(bytesToHex(bytes)).toBe(viemBytesToHex(bytes));
      expect(sha256(bytes)).toBe(viemSha256(bytes));
      expect(sha256(bytes, "bytes")).toEqual(viemSha256(bytes, "bytes"));
      expect(sha256Bytes(bytes)).toEqual(viemSha256(bytes, "bytes"));
      const hex = bytesToHex(bytes);
      expect(sha256(hex)).toBe(viemSha256(hex));
      expect(sha256(hex, "bytes")).toEqual(viemSha256(hex, "bytes"));
    }
  });

  it("matches viem recoverMessageAddress and verifyMessage for ASCII, UTF-8 multibyte, and raw messages", async () => {
    const messages: Array<string | { raw: Uint8Array | Hex }> = [
      "",
      "hello tinycloud",
      "Hello 🌍 café — UTF-8 multibyte 日本語 🚀",
      { raw: new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01]) },
      { raw: "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" },
    ];

    for (const account of TEST_ACCOUNTS) {
      const other = TEST_ACCOUNTS.find((a) => a.address !== account.address)!;
      for (const message of messages) {
        const signature = await account.signMessage({ message });

        expect(await recoverMessageAddress({ message, signature })).toBe(
          await viemRecoverMessageAddress({ message, signature }),
        );
        expect(await verifyMessage({ address: account.address, message, signature })).toBe(
          await viemVerifyMessage({ address: account.address, message, signature }),
        );
        // Lowercase and uppercase expected addresses
        expect(
          await verifyMessage({ address: account.address.toLowerCase(), message, signature }),
        ).toBe(true);
        expect(
          await verifyMessage({
            address: `0x${account.address.slice(2).toUpperCase()}`,
            message,
            signature,
          }),
        ).toBe(true);
        // Wrong signer returns false
        expect(await verifyMessage({ address: other.address, message, signature })).toBe(
          await viemVerifyMessage({ address: other.address, message, signature }),
        );
      }
    }
  });

  it("handles v=0/1, v=27/28, EIP-155 v>=35, and EIP-2098 64-byte compact signatures", async () => {
    const account = TEST_ACCOUNTS[0]!;
    const message = "variant-test-message";
    const sig = await account.signMessage({ message });
    const rawV = Number.parseInt(sig.slice(130), 16);
    const yParity = rawV - 27;

    // v in {0, 1} and {27, 28}
    const sigY = withV(sig, yParity);
    const sig27 = withV(sig, 27 + yParity);
    expect(await recoverMessageAddress({ message, signature: sigY })).toBe(
      await viemRecoverMessageAddress({ message, signature: sigY }),
    );
    expect(await recoverMessageAddress({ message, signature: sig27 })).toBe(
      await viemRecoverMessageAddress({ message, signature: sig27 }),
    );
    expect(await verifyMessage({ address: account.address, message, signature: sigY })).toBe(true);
    expect(await verifyMessage({ address: account.address, message, signature: sig27 })).toBe(true);

    // EIP-155 v >= 35 (fitting in 1 byte v <= 255)
    for (const chainId of [0, 1, 10, 100]) {
      const sig155 = withV(sig, chainId * 2 + 35 + yParity);
      expect(await recoverMessageAddress({ message, signature: sig155 })).toBe(account.address);
      expect(await verifyMessage({ address: account.address, message, signature: sig155 })).toBe(
        true,
      );
    }

    // EIP-2098 64-byte compact signature (both yParity=0 and yParity=1)
    for (const acct of TEST_ACCOUNTS) {
      for (const msg of ["msg-a", "msg-b", "msg-c", "msg-d"]) {
        const s65 = await acct.signMessage({ message: msg });
        const s64 = toEip2098Compact(s65);
        expect(s64.length).toBe(130); // "0x" + 128 hex chars
        expect(await recoverMessageAddress({ message: msg, signature: s64 })).toBe(acct.address);
        expect(await verifyMessage({ address: acct.address, message: msg, signature: s64 })).toBe(
          true,
        );
      }
    }
  });

  it("rejects invalid signatures in recoverMessageAddress and returns false in verifyMessage", async () => {
    const account = TEST_ACCOUNTS[0]!;
    const invalidSigs = [
      "0x",
      "0x1234",
      `0x${"00".repeat(65)}`, // r=0, s=0
      `0x${"5".padStart(64, "0")}${"1".padStart(64, "0")}1b`, // unrecoverable x=5
      `0x${"11".repeat(64)}1d`, // invalid v=29
      `0x${"11".repeat(66)}`, // 66 bytes
      "0xzzzz",
    ];

    for (const signature of invalidSigs) {
      await expect(recoverMessageAddress({ message: "test", signature: signature as Hex })).rejects.toThrow();
      expect(await verifyMessage({ address: account.address, message: "test", signature: signature as Hex })).toBe(false);
    }
  });
});
