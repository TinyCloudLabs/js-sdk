---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
"@tinycloud/sdk-core": patch
"@tinycloud/web-sdk": patch
---

Readers can now authenticate an envelope's `aad`, and say whether a secret's context was authenticated. Writers are unchanged: nothing the SDK writes today is authenticated, and every record it wrote still reads.

- A new optional envelope field `aadAuth: "aes-256-gcm/aad-v1"` marks an envelope whose `aad` is authenticated. The SDK opens a marked envelope itself with AES-256-GCM over a framed `aad`, never through an injected `EncryptionCrypto`, so an adapter cannot make an envelope look verified. A marked envelope that fails, has an unknown marker or has no `aad` is an error; the reader never retries it without the `aad`.
- A markerless envelope keeps opening as before. Its `aad` is stored but never authenticated; `openedBinding(envelope, plaintext)` reports `legacy_unverified` with a reason (`aad_unbound`, `no_aad`, `network_key`, or `unattested` for a marked envelope the SDK did not open) and `keyBound`.
- `EncryptionCrypto` gains an optional `authDecryptLegacy(key, ciphertext)`, supplied only by the default adapter. A custom adapter without it keeps receiving `authDecrypt(key, ciphertext, aad)` exactly as before. Do not spread the default adapter into your own (`{ ...defaultCrypto, authDecrypt }`): that copies the hook, and legacy data would then skip your `authDecrypt`. Leave it out when wrapping. The default adapter's `authDecrypt` now authenticates an `aad` it is given instead of ignoring it.
- `readSecretWithBinding` on `TinyCloudNode` and `DelegatedAccess`, `SecretsService.getWithBinding` and `DataVaultService.getWithBinding` return `ok` with `binding: "authenticated"`, or `legacy_unverified` with the value. `authenticated` comes only from the SDK's own open of a marked envelope, carried back with its plaintext; an injected service or client that opened the envelope never earns it and reads as `legacy_unverified` (`unattested`). `VaultNetworkReadResult`'s `ok` variant gains `binding`. `readSecret`, `get` and `SecretReadResult` are unchanged, and `namedKeyOnly` still blocks only network-key records.
- An older reader cannot open a marked envelope. Nothing writes one yet, so rolling this reader out first is what makes a later writer change safe. The Share v3 recipient and `addressed-content` envelope checks still refuse an envelope with `aadAuth`; allowing it there is a prerequisite for a later writer change, not part of this one.
