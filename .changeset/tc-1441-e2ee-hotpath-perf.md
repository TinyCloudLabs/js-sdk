---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
---

Encryption makes fewer node requests and spends less time in base64.

Encrypt reads the key or network descriptor from the node rather than reusing a descriptor from a previous write. Concurrent writes to the same destination can share a pending read. Authenticated named-key reads (seeded keys and `ensureKey: true`) refuse blocked keys. The unauthenticated deterministic-key endpoint still does not reveal key state. `ensureKey: true` still creates a missing key. The public `discoverNetwork` always reads the node.

`EncryptionService.decryptEnvelope` can reuse an active network descriptor for up to 5 minutes. A failed operation or a newer envelope key version makes it read again. Set `descriptorCacheTtlMs` on `EncryptionService` to change the lifetime; `0` turns the cache off. `clearDescriptorCache()` clears stored network descriptors or detaches pending named-key reads. Nothing is persisted.

`NamedKeyClient.decryptMany` runs up to 8 decrypts at once instead of one at a time. Results keep the input order, and one failure still never stops the others. Pass `{ concurrency }` as the second argument to change the limit.

`base64Encode` and `base64Decode` use the platform's native base64 (`Buffer` on Node and Bun, `btoa`/`atob` in browsers) and return exactly what they returned before, including for non-canonical input.

Details: TC-1441
