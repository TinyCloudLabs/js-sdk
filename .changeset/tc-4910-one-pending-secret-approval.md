---
"@tinycloud/cli": patch
---

Identical `secrets request --with-access` runs started at the same time in one profile now share one OpenKey approval link.

If the approval is saved but the node refuses the read, or the read can't be checked, the command reports `accessGranted: false` with `secretStatus: "unreadable"`.

Details: TC-4910
