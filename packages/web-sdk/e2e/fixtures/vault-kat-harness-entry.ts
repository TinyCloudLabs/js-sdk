// Browser harness for the vault known-answer spec (vault-kat.pw.ts). Bundled by `build:e2e-vault-kat` into
// e2e/.build/vault-kat.bundle.js. It runs the shared KAT runner from sdk-services against the vectors recorded from the
// tinycloud-sdk-wasm `vault_*` exports, plus the same vectors through `crypto.subtle` when the page has it.
import vectors from "../../../sdk-services/src/vault/vault-kat-vectors.json";
import { runVaultKats, runWebCryptoKats, type VaultKatVectors } from "../../../sdk-services/src/vault/vaultKat";

const v = vectors as VaultKatVectors;

(window as unknown as { __vaultKat: () => Promise<unknown> }).__vaultKat = async () => {
  const subtle = globalThis.crypto?.subtle;
  return {
    secureContext: window.isSecureContext,
    sync: runVaultKats(v),
    webCrypto: subtle ? await runWebCryptoKats(subtle, v) : null,
  };
};
