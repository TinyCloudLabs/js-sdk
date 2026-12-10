import { describe, expect, test } from "bun:test";
import vectors from "./vault-kat-vectors.json";
import { createVaultCrypto } from "./createVaultCrypto";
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

  test("createVaultCrypto keeps the WASM argument order", () => {
    const crypto = createVaultCrypto(jsVaultFunctions);
    const t = v.deriveKey[1];
    expect(
      bytesToHex(crypto.deriveKey(hexToBytes(t.signature), hexToBytes(t.salt), hexToBytes(t.info)))
    ).toBe(t.key);
  });
});
