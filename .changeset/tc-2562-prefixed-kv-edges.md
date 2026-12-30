---
"@tinycloud/sdk-services": patch
---

Fix the remaining `kv.withPrefix(...)` round-trip edge cases from TC-2562:

- An empty-prefix view (`kv.withPrefix("")` or `kv.withPrefix("/")`) no longer prepends a leading `/` on key operations or nested `withPrefix(...)` calls, so `put` -> `list` / `list({ path })` -> `get` round-trips cleanly.
- A stored key equal to the view prefix (or to the listed path when `removePrefix: true` on `KVService.list`) now strips to `""`, and `view.get("")` / `view.put("")` resolve to the prefix itself (matching `KVService`), so the exact-prefix key round-trips without colliding with a same-named child key.

Details: TC-2562
