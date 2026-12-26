---
"@tinycloud/sdk-core": patch
---

`space(...).sharing.generate()` refuses a space other than the session's instead of sharing from the session's space, and returns the sharing service's own error.

Details: TC-2561
