---
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/cli": minor
---

Renew the delegations you issued with one call, or on a schedule. `node.delegations.renew(cid)` signs a new delegation to the same delegate with the same authority and a later expiry; the old one stays valid until its own expiry, and revoking it is a separate call. `markRenewable(cid, { until, maxRenewals })` marks a delegation for renewal (default horizon 30 days; the mark passes to each new delegation), and `renewAll({ within })` and `scheduleRenewal({ before: "3d", onRenewed })` act only on marked delegations, with backoff, typed failure codes (`signer-required`, `parent-expiring`, `node-unreachable`, `refused`, `not-found`, `revoked`, `sensitive-needs-approval`) and a one-time "at risk" signal. A schedule ends itself at its own `until` (default 30 days) or `maxRenewals`. A delegation the node lists as revoked is never renewed, a successor found on the node is adopted only after its issuer, delegate and authority are checked, and a restart adopts it instead of signing a second one. State holds CIDs, times and codes only, never delegation bytes; it is in memory by default, and `FileRenewalStateStore` (`@tinycloud/node-sdk/delegation-renewal-file-store`) shares it across restarts and processes. Secret and decryption delegations are never renewed this way, and a new delegation never outlives the session whose key signs it. The renewer loads on first use from `@tinycloud/node-sdk/delegation-renewal`. `TinyCloudWeb` exposes the same calls as `delegationRenewal`, and the CLI adds `tinycloud delegation renew <cid> [--keep|--stop] | --all | --watch` with `--until`, `--max-renewals`, `--deliver-to` and `--exec`.

Details: TC-3085
