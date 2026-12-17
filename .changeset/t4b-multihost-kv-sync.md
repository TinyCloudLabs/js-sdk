---
"@tinycloud/replica": minor
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
"@tinycloud/cli": minor
---

Add symmetric multi-host KV replication client support across replica stores, resource routing, and CLI inspection.

- `@tinycloud/replica`: Persist per-host sync cursors (`cursorsByHost`) and HLC `stamp` metadata across SQLite and IndexedDB replica stores, switch cleanly across hosts without `SOURCE_CHANGED` resets when multi-host failover is enabled, and resolve concurrent updates with deterministic `(l, c, h)` last-writer-wins stamp comparison. An unstamped change follows feed order in single-host mode; in multi-host mode a sync page that sends one for a key holding a stamped entry fails with `PROTOCOL_ERROR` and commits nothing.
- `@tinycloud/sdk-services` & `@tinycloud/node-sdk`: Inspect `/info` `features` for `"kv-host-replication-v1"` and `mode` to fail over KV writes to the first reachable `read-write` host instead of raising `PartialNodeWriteError`, while pinning `tinycloud.sql/*` writes strictly to a single host and preserving legacy fanout when replication is not advertised.
- `@tinycloud/cli`: Add `tinycloud node sync status [--space <space>] [--json]` and `tinycloud node sync now --space <space> [--json]` subcommands backed by `/admin/replication/status` and `/admin/replication/sync/<space>`.

Details: TC-503
