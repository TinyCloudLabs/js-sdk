---
"@tinycloud/operations": patch
"@tinycloud/mcp": patch
---

On the hosted server, `open_share` with an `artifactId` and `manage_shares` with `versions` read artifacts from the default space, which the owner approved, and return a new approval link after an approval was withdrawn. Local profiles keep reading their session's own space. What approvals ask for and how long they last are unchanged.

Details: TC-1469
