---
"@tinycloud/operations": patch
"@tinycloud/cli": patch
---

Stream-filter `knowledge list` across pages past 10k non-knowledge keys, add a cursor-cycle guard and registry prefix fallback when truncated, and always warn on `stderr` when truncated.

Details: TC-4506
