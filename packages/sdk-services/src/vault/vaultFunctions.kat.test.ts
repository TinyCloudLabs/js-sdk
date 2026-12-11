import { describe, expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import vectors from "./vault-kat-vectors.json";
import { jsVaultFunctions } from "./vaultFunctions";
import { hexToBytes, bytesToHex, runVaultKats, runWebCryptoKats, type VaultKatVectors } from "./vaultKat";

const v = vectors as VaultKatVectors;

describe("JS vault primitives match the tinycloud-sdk-wasm vault_* outputs", () => {
  test("known-answer vectors", () => {
    const report = runVaultKats(v);
    expect(report.failures).toEqual([]);
    expect(report.passed).toBeGreaterThan(150);
  });

  test("WebCrypto reproduces the same vectors", async () => {
    const report = await runWebCryptoKats(globalThis.crypto.subtle, v);
    expect(report.failures).toEqual([]);
    expect(report.unsupported).toEqual([]);
    expect(report.passed).toBeGreaterThan(40);
  });
});

describe("vault byte inputs", () => {
  test("a Uint8Array from another JS context is accepted, a plain array is not", () => {
    const foreign = runInNewContext("new Uint8Array([1, 2, 3])") as Uint8Array;
    expect(foreign instanceof Uint8Array).toBe(false);
    expect(bytesToHex(jsVaultFunctions.vault_sha256(foreign))).toBe(
      bytesToHex(jsVaultFunctions.vault_sha256(new Uint8Array([1, 2, 3]))),
    );
    expect(() => jsVaultFunctions.vault_sha256([1, 2, 3] as unknown as Uint8Array)).toThrow("must be a Uint8Array");
  });
});
