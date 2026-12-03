---
"@tinycloud/courier": patch
---

Retry idempotent Courier reads when the SDK returns `NODE_NOT_RESPONDING` without an HTTP status. The existing retry limit and delay apply to both get and list operations.

Details: TC-1684
