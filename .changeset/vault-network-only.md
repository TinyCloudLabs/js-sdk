---
"@tinycloud/sdk-services": minor
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/cli": minor
"@tinycloud/node-sdk-wasm": minor
"@tinycloud/web-sdk-wasm": minor
---

BREAKING: DataVault always uses your encryption network; `vault.unlock(signer)` and key grants via `.well-known/vault-pubkey` are removed.

The vault is ready as soon as you sign in: `put`, `get`, `head`, `list`, `delete` and `getShared` work with no extra step. `DataVaultService` takes `{ spaceId, encryption, tc: { kv } }`, and `encryption` is required.

Removed from the public API:

- `vault.unlock`, `vault.lock`, `vault.clearCache`, `vault.isUnlocked`, `vault.publicKey`, `vault.grant`, `vault.reencrypt`, `vault.revoke`, `vault.listGrants` and `vault.resolvePublicKey`.
- `secrets.unlock`, `secrets.lock` and `secrets.isUnlocked`, and the `getUnlockSigner` option of the Node and web secrets services.
- `createVaultCrypto`, `VaultCrypto`, `WasmVaultFunctions`, `VaultGrantOptions`, `VaultPublicSpaceKVActions`, `VaultVersionConfig` and `CURRENT_VAULT_VERSION`, and the `keyRotation` option of `DataVaultConfig`.
- The `vault_derive_key` WASM binding.
- The `tc vault unlock` CLI command; the other `tc vault` commands no longer unlock first.

Reading a `vault/<key>` entry stored as a `{ data, metadata }` record returns an `UNSUPPORTED_FORMAT` error that names the entry. Delete it and store the value again with `vault.put`.

Upgrading: remove `vault.unlock(...)` and `secrets.unlock(...)` calls. To share an entry, give the reader a delegation that covers the entry and decrypt on your encryption network; the reader opens it with `vault.getShared`.

Details: TC-2518
