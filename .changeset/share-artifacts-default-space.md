---
"@tinycloud/operations": patch
"@tinycloud/mcp": patch
---

On the hosted server, `open_share` with an `artifactId` and `manage_shares` with `versions` read artifacts from the space the owner approved, and return a new approval link after an approval was withdrawn. Local profiles read the same space as before. What approvals ask for and how long they last are unchanged.

Details: TC-1469
