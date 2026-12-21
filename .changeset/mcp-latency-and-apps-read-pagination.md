---
"@tinycloud/node-sdk": patch
"@tinycloud/operations": patch
"@tinycloud/mcp": patch
---

Reduce hosted MCP latency and eliminate oversized `tinycloud_apps_read` failures:

- Replay distinct stored delegations concurrently in `replayStoredDelegationRecords` while preserving deterministic order and duplicate-CID checks.
- Coalesce pre-write catalog/discovery reads in `tinycloud.apps.write` into a single `batchGet`, deduplicate `existingLayout` lookups in `tinycloud.apps.context`, and parallelize independent prefix lists and layout reads in `tinycloud.apps.read` and `tinycloud.apps.context`.
- Reuse a shared compiled JSON Schema validator cache and per-surface `RegistryVerdictCache` across hosted MCP requests.
- Return a complete bounded prefix with `truncated: true` and `remainingKeys` when a multi-record hosted `tinycloud_apps_read` batch exceeds the 100,000-character limit instead of discarding the batch with `KV_RESPONSE_TOO_LARGE`.

Details: TC-4783
