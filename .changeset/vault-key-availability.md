---
"@tinycloud/sdk-services": minor
"@tinycloud/share-sdk": patch
"@tinycloud/replica": patch
"@tinycloud/cli": patch
---

Vault reads and deletes report unavailable storage, timeouts and permission refusals as such. When the node confirms that a key doesn't exist, it is reported as missing. An older node doesn't send that confirmation for reads, so a missing key is reported there as before. Share cleanup says when it could not confirm a deletion. In a local replica, a delete without a confirmed outcome counts as unknown.

Besides `KEY_NOT_FOUND`, vault reads and deletes can now return, for example, `NETWORK_ERROR`, `TIMEOUT`, `NODE_BUSY`, `PERMISSION_DENIED` or `AUTH_UNAUTHORIZED`. Code that only expects `KEY_NOT_FOUND` should handle these too. An error with `keyAbsent: true` means that the node, or a complete local replica, confirmed that the key doesn't exist. Without it, a missing key isn't confirmed.

Outside the vault, `kv.get` and `kv.head` return a different error in one case: if the node says that a key exists but its value can't be read, the error is now `NETWORK_ERROR` with `meta.nodeStatus: 404` and `meta.nodeCode: "kv_value_unavailable"`. To replace such a value, call `kv.head`. If it returns an `etag`, write with that as `ifMatch`. The node refuses the write if the key no longer has that ETag. Every other `404` keeps `KV_NOT_FOUND`; `keyAbsent: true` is added when the node confirms that the key doesn't exist. A `batchGet` of one key behaves like `kv.get`; with several keys, nothing changes.

Details: TC-4895
