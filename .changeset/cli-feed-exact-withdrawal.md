---
"@tinycloud/cli": patch
---

Speed up `feed withdraw` and `feed publish --supersedes` on large Feeds by reading only the named card at each check.

Details: TC-4107
