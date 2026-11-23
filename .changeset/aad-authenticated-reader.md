---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
"@tinycloud/sdk-core": patch
"@tinycloud/web-sdk": patch
---

Readers can now authenticate an envelope's `aad`, and say whether a secret's context was authenticated. Writers are unchanged: nothing the SDK writes today is authenticated, and every record it wrote still reads.

- A new optional envelope field `aadAuth: "aes-256-gcm/aad-v1"` marks an envelope whose `aad` is authenticated. The SDK opens a marked envelope itself with AES-256-GCM over a framed `aad`, never through an injected `EncryptionCrypto`, so an adapter cannot make an envelope look verified. A marked envelope that fails, has an unknown marker or has no `aad` is an error; the reader never retries it without the `aad`.
- A markerless envelope keeps opening as before. Its `aad` is stored but never authenticated; `envelopeBinding(envelope)` reports `legacy_unverified` with a reason (`aad_unbound`, `no_aad`, `network_key`) and `keyBound`.
- `EncryptionCrypto` gains an optional `authDecryptLegacy(key, ciphertext)`, supplied by the default adapter. A custom adapter without it keeps receiving `authDecrypt(key, ciphertext, aad)` exactly as before. The default adapter's `authDecrypt` now authenticates an `aad` it is given instead of ignoring it.
- `readSecretWithBinding` on `TinyCloudNode` and `DelegatedAccess`, `SecretsService.getWithBinding` and `DataVaultService.getWithBinding` return `ok` with `binding: "authenticated"`, or `legacy_unverified` with the value. `VaultNetworkReadResult`'s `ok` variant gains `binding`. `readSecret`, `get` and `SecretReadResult` are unchanged, and `namedKeyOnly` still blocks only network-key records.
- An older reader cannot open a marked envelope. Nothing writes one yet, so rolling this reader out first is what makes a later writer change safe. A Share v3 recipient and `addressed-content` still refuse an envelope with `aadAuth`; they need it allowed before any writer flip.
