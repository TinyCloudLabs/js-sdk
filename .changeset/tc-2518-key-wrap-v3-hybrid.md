---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
"@tinycloud/share-sdk": minor
"@tinycloud/web-sdk": minor
---

BREAKING: Key wrap v3 (hybrid X25519 + ML-KEM-768, `TCW3`) is now the only format the SDK writes, for the network root key and for named keys. v1 and v2 wraps and envelopes still open.

SDK secrets now need a node with per-secret keys (v1.26.42+); older nodes are not supported.

- Writes need an attested ML-KEM-768 half. A network descriptor, or a named-key descriptor, must carry `publicKemKey`, `publicKemKeyHash` and a node-signed `keyAttestation` (`tinycloud.encryption.network-key-attestation/v1`). The SDK checks the attestation and the key hash before it wraps, and refuses to write when they are missing or do not match. It does not fall back to v1 or v2.
- Decrypt requests send a hybrid receiver key (`receiverKemPublicKey`). The response is a v3 wrap with `receiverKemPublicKeyHash`, and the SDK accepts only that. The share recipient (`@tinycloud/share-sdk`) does the same and opens v3-wrapped shared content.
- Re-wrap helpers are on by default. `upgradeKeyWrapToV3` (one stored key wrap, atomic compare-and-swap) and `rewrapEnvelopesToV3` (a resumable, checkpointed batch over KV envelopes, with `kvEnvelopeRewrapStore`) move v1 and v2 data to v3. Both are idempotent and safe to restart. Pass `enabled: false` to switch them off.
- `@noble/post-quantum` moves from 0.4.1 to 0.8.0.

Migration:

1. Deploy a tinycloud-node release with TC-2518 first. It publishes the attested ML-KEM half for new networks and named keys (`network_kem_v3`, on by default). For existing networks, turn on `network_kem_backfill` once. Until a network has an attested half, SDK writes to it fail with a clear error, while reads keep working.
2. If you build envelopes yourself, `encryptToNetwork` now takes `recipient` (the verified X25519 + ML-KEM public key, from `verifyKeyAttestation`) in place of a bare X25519 key.
3. `sealKeyForRecipient` and `keyWrapRecipientOf` were removed. Use `verifyKeyAttestation` with `sealKeyV3` from `@tinycloud/sdk-services/encryption/key-wrap-v3`.
4. The deprecated `keyWrapV2` option on `EncryptionServiceConfig`, `EncryptToNetworkOptions`, `NamedKeyClientConfig`, `KeyEncryptOptions`, `TinyCloudNode`, the node-sdk encryption keys, and `TinyCloudWeb`, along with `EncryptionCrypto.sealToNetworkKey` and the `sealKeyV2` export from `@tinycloud/sdk-services/encryption`, were removed. Remove any remaining `keyWrapV2` flags from your config and encrypt calls.
5. `@noble/post-quantum` 0.8.0 is ESM-only. CommonJS consumers need Node 20.19 or later, so that `require` can load ES modules.

Details: TC-2518
