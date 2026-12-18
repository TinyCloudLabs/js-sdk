---
"@tinycloud/sdk-core": patch
---

`readValidHeldRecords` now passes `{ maxResponseBytes: HELD_RECORD_MAX_BYTES }` on each `kv.get` call, enforces the `HELD_READ_MAX_TOTAL_BYTES` (48 KiB) cumulative UTF-8 byte budget incrementally while reading so it stops before issuing additional `kv.get` calls once the cap is reached, and validates `kv` (`list` and `get` methods) and `acceptedIssuers` entries upfront before issuing any KV calls. `HeldStoreReader` declares the optional `options?: { maxResponseBytes?: number }` parameter on `get` while remaining compatible with 1-argument readers and `IKVService`.

Details: TC-4764
