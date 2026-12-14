---
"@tinycloud/operations": patch
---

The tc-apps skill shows the faster ways to read and write app data: a SQLite index for collections, `batchGet()` (`tinycloud_apps_read`), the ETag a `put()` returns in place of a read-back, `tc.kv.changes()` for deltas, and `hooks` or `watch` in place of polling loops.

Details: TC-4678
