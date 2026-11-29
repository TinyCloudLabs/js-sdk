---
"@tinycloud/web-sdk": patch
"@tinycloud/cli": patch
---

Delegation listings and `auth logout --revoke` no longer treat a renewed grant as ended because its signed expiry has passed. For each granted row the account query lists as expired, or as active with its signed end passed, they ask the node for that exact CID's status, at most four reads at a time.

- Web Delegations panel: a grant the node confirms active shows as active with its renewed end and offers Revoke as before. One the node confirms expired or revoked shows that. One the node cannot confirm shows as unknown and offers no Revoke. Received grants are unchanged.
- `delegation list` and `delegation info`: such a row's `status` is the node's answer, and a renewed grant also gets `effectiveExpiry`. `expiry` stays the signed end. A row the node cannot confirm shows `status: "unknown"` where it used to show `expired`, which changes the output for callers that read it.
- `auth logout --revoke`: an owner grant the query lists as expired is revoked before the session if the node confirms it renewed. If the node cannot confirm it, logout stops with `REVOKE_INVENTORY_UNVERIFIED` before any revoke and keeps the session for a retry. It used to skip such a grant as expired.

Details: TC-4047
