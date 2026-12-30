---
"@tinycloud/cli": patch
---

Coordinate concurrent identical `secrets request --with-access` OpenKey approval starts per canonical request match so overlapping starts share one pending approval without holding the profile store lock across network calls, recover pre-existing duplicate pending records cleanly, preserve overlapping terminal decline/expiry outcomes without blocking later serial retries, clear coordination state on logout, and report `accessGranted: false` when post-approval secret read verification is denied by the node.

Details: TC-4910
