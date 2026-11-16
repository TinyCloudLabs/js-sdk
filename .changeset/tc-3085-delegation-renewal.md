---
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/cli": minor
---

Renew the delegations you issued with one call, or on a schedule. `node.delegations.renew(cid)` signs a new delegation to the same delegate with the same authority and a later expiry; `renewAll({ within })` does it for everything ending soon; `scheduleRenewal({ before: "3d", onRenewed })` keeps doing it ahead of expiry, with backoff, typed failure codes (`signer-required`, `parent-expiring`, `node-unreachable`, `refused`, `not-found`, `revoked`) and a one-time "at risk" signal. The old delegation is left to expire unless `revokePrevious` is set, and a restart adopts an existing successor instead of signing a second one. State is kept in memory by default; `FileRenewalStateStore` (`@tinycloud/node-sdk/delegation-renewal-file-store`) shares it across restarts and processes. Secret and decryption delegations are never renewed this way, and a new delegation never outlives the session that signs it. The renewer loads on first use from `@tinycloud/node-sdk/delegation-renewal`. `TinyCloudWeb` exposes the same calls as `delegationRenewal`, and the CLI adds `tinycloud delegation renew <cid> | --all | --watch` with `--deliver-to` and `--exec` to hand each new delegation to its holder.

Details: TC-3085
