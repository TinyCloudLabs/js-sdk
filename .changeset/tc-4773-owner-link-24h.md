---
"@tinycloud/cli": minor
"@tinycloud/courier": minor
---

An OpenKey approval link now stays open for 24 hours when the request names its owner: a CLI profile or `--owner` that names the owner account, or a Courier agent already bound to its owner. The owner can approve any time that day, and only that owner's approval is accepted. A request without a named owner keeps the one-hour link. The links service maximum stays 24 hours.

Details: TC-4773
