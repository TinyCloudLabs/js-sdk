---
"@tinycloud/cli": patch
"@tinycloud/node-sdk": minor
---

`tinycloud feed disconnect` cancels all of an agent's Feed connection grants that it finds and that this profile's sign-in key can cancel. It leaves separate grants in place. If it finds Feed access that remains, including from a separate grant, it reports it with the expiry date, if known. It exits with an error if such access remains or a check can't finish. Access given with a sign-in key that has since been replaced may not appear.

The Node SDK's opt-in `preferNewestDelegations` option uses the newest covering imported SQL or hook grant and tries one alternative if the node confirms that grant was cancelled. The CLI uses this option when it publishes to or reads from the Feed, and for `tinycloud watch --agent`.

Details: TC-3150
