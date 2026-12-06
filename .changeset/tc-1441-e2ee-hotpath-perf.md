---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
---

Encryption makes fewer node requests and spends less time in base64.

`NamedKeyClient.encrypt` keeps each key's public-key descriptor in memory for 5 minutes, so repeated writes to one key, including `ensureKey: true` writes such as `DataVaultService.putNetworkEncrypted`, read the key from the node once instead of on every call. `ensureKey: true` still creates a missing key. Concurrent writes to the same key share one read. `EncryptionService.encryptToNetwork` and `decryptEnvelope` likewise keep an `active` network descriptor for 5 minutes instead of running discovery on every call; the public `discoverNetwork` still always reads the node. Nothing is persisted.

A cached descriptor is dropped when a decrypt or encrypt fails, when an envelope carries a newer key version, when `blockKey`, `unblockKey` or `createKey` runs, and on `refreshNodeInfo()`. Call `clearDescriptorCache()` (new, on `NamedKeyClient`, `EncryptionService` and `TinyCloudNode.keys`) to drop everything. Set `descriptorCacheTtlMs` in the client or service config to change the lifetime; `0` turns the cache off.

`NamedKeyClient.decryptMany` runs up to 8 decrypts at once instead of one at a time. Results keep the input order, and one failure still never stops the others. Pass `{ concurrency }` as the second argument to change the limit.

`base64Encode` and `base64Decode` use the platform's native base64 (`Buffer` on Node and Bun, `btoa`/`atob` in browsers) and return exactly what they returned before, including for non-canonical input.

Details: TC-1441
