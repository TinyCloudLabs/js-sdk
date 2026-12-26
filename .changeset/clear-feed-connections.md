---
"@tinycloud/cli": patch
"@tinycloud/node-sdk": minor
---

`tinycloud feed disconnect` cancels the Feed connection grants it finds and tells you what access remains and when it expires, if known. It leaves separate grants in place. The Node SDK's opt-in `preferNewestDelegations` option uses the newest covering imported SQL or hook grant and tries one alternative if the node confirms that grant was cancelled.

Details: TC-3150
