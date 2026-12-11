---
"@tinycloud/sdk-services": minor
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
---

Envelope payloads are encrypted with WebCrypto AES-256-GCM and bind the envelope's `aad`: decrypting needs the same `aad`. Where `crypto.subtle` is missing, such as a plain-http origin, `@noble/ciphers` produces the same bytes. `EncryptionCrypto` gains optional `authEncryptAsync` and `authDecryptAsync`, and `aeadEncrypt` / `aeadDecrypt` are exported.

Upgrading: envelopes already stored still open. An envelope written with `aad` by this version opens with this version or later, so upgrade everything that reads it.

`encryptDescriptorCacheTtlMs` (new, on `TinyCloudNode`, `TinyCloudWeb`, `createNamedKeyClient` and `EncryptionService`) lets a run of encrypts reuse the key or network descriptor they last read, for up to one minute. The default, `0`, reads it for every encrypt.

`@tinycloud/sdk-services/encryption` adds scope keys, opt-in: `ScopeKeyCache` unwraps one key for all the records under a path prefix and keeps it in memory for at most an hour, and `sealBinaryEnvelope` / `openBinaryEnvelope` store each record as raw bytes with a fixed 74-byte overhead. A scope key belongs to one delegation, space and prefix and carries an epoch for rotation. Secrets keep their own keys.

Details: TC-1441
