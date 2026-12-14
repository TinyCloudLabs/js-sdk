---
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": patch
"@tinycloud/web-sdk": minor
---

Add optional `resource` and `access` details to `NodeNotFoundError` and export `unregisteredSpaceNameFromError` in `@tinycloud/sdk-core` (and propagate route context from `@tinycloud/node-sdk`) so callers can identify owner-scoped spaces missing from a registered owner's v2 location record. In `@tinycloud/web-sdk`, `TinyCloudWeb` now recovers automatically on managed OpenKey sign-in and owned-space operations (`config.openkey.client` and `OpenKeyProvider`-compatible `config.provider`) by invoking `registerSpace`, invalidating cached registry verdicts/records, and retrying once.

Details: TC-4650
