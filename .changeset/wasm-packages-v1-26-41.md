---
"@tinycloud/web-sdk-wasm": major
"@tinycloud/node-sdk-wasm": major
---

BREAKING: `@tinycloud/web-sdk-wasm` and `@tinycloud/node-sdk-wasm` are built from tinycloud-node release v1.26.41 (was v1.4.10) and no longer export the nine raw `vault_*` WASM functions (`vault_encrypt`, `vault_decrypt`, `vault_derive_key`, `vault_x25519_from_seed`, `vault_x25519_dh`, `vault_ed25519_seed_to_x25519`, `vault_ed25519_pub_to_x25519`, `vault_random_bytes`, `vault_sha256`; six of which were explicitly re-exported on `@tinycloud/web-sdk-wasm`'s `tinycloud` namespace). For eight of them, `jsVaultFunctions` from `@tinycloud/sdk-core` has the same names, signatures and output bytes, and the web and Node SDKs already use it. `vault_derive_key` (HKDF-SHA256) has no SDK replacement; nothing in the SDKs calls it since DataVault moved to the encryption network. Use `hkdf` from `@noble/hashes/hkdf` with `sha256` from `@noble/hashes/sha256`.

Other changes from the new release: `invoke` signs invocations that expire after 120 seconds (was 60), and a session signature with recovery id 0/1 produces the same delegation CID as the same signature with 27/28.

Upgrading: replace imports of `vault_*` from `@tinycloud/web-sdk-wasm` or `@tinycloud/node-sdk-wasm` with `jsVaultFunctions.vault_*` from `@tinycloud/sdk-core`, and `vault_derive_key` with `hkdf(sha256, ikm, salt, info, 32)` using `hkdf` from `@noble/hashes/hkdf` and `sha256` from `@noble/hashes/sha256`, where `ikm` is the old second argument.

Details: TC-4681
