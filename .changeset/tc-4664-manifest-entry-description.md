---
"@tinycloud/cli": patch
---

`auth request --grant --manifest` and `auth login --manifest` now accept manifests whose secrets or permissions carry a `description`. An entry's own `expiry` sets the approval's lifetime when it is shorter than the requested one.

Details: TC-4664
