---
"@tinycloud/vfs": patch
---

A value that an app saved as `application/json` opens as a file with its stored text. Before, opening it failed with `ENOENT`, and one such value made listing its whole folder fail with `unsupported file payload`. `kv.put` saves objects with that type since the SDK release that contains TC-1001; `kv.batchPut` always did.

Details: TC-1001
