---
"@tinycloud/sdk-services": minor
"@tinycloud/courier": minor
---

Add conditional ETag (`ifNoneMatch`) support with HTTP `304 Not Modified` handling for `KVService.get`, `batchGet`, and multi-key `batchHead`, and return batch `etag` headers on `200` responses without calling `response.json()` on `304`. Single-key `head` and 1-key `batchHead` omit `if-none-match` because `tinycloud-node` currently rejects non-`*` `If-None-Match` on single-key `tinycloud.kv/metadata`.

Update `@tinycloud/courier` watcher fallback syncs (`syncPeer`, `syncApprovals`, `syncPaused`) to use cursor-based `kv.changes()` incremental sync with automatic fallback to `listAll(kv, prefix)` when `changes()` is absent, unsupported, lacks `tinycloud.kv/sync`, requires a reset (410), or hits the 100-page cap while tracking live state, preserving `HEALTHY_RECONCILE_MS`, revocation metadata propagation, and exact delivery/pairing semantics.

Details: TC-3217
