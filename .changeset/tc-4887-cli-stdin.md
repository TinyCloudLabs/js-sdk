---
"@tinycloud/cli": patch
"@tinycloud/courier": patch
---

Preserve bytes from redirected stdin files when running under Bun. Empty input remains valid for commands that accept it.

Details: TC-4887
