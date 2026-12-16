---
"@tinycloud/operations": patch
---

A stored grant for a space the owner's storage settings no longer list is now skipped instead of stopping every command. Before, one such grant made each CLI and MCP call fail with `NODE_NOT_FOUND` ("No storage server is set for this data."), even calls to spaces that still had a server. Now the other grants are used as normal and the skipped grant is reported as a `STORED_GRANT_SKIPPED` warning with the new reason `unrouted`. Code that lists `STORED_GRANT_SKIP_REASONS` sees the new value, and `generated/operations.json` includes it. Failures that may pass, such as storage settings that can't be reached or a server that isn't responding, still fail the command as before.

When a delegate-session profile's runtime fails before it signs in, the error's context no longer shows the profile's session key as `principalDid`. It shows `principalDid` only when the stored value is the owner. A successful call still shows the signed-in principal, and `tinycloud.status` is unchanged.

Details: TC-4702
