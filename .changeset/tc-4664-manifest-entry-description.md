---
"@tinycloud/cli": patch
---

`auth request --grant --manifest` and `auth login --manifest` now accept manifests whose secrets or permissions carry a `description`. An entry's own `expiry` sets the approval's lifetime when it is shorter than the requested one, on every sign-in path: approval links, paste links, device login and local-key grants. A `--renew` lease is measured against that lifetime, and a sign-in an entry's own `expiry` bounds gets no default renewal lease unless `--renew` names one. An entry's `expiry` must be at least 1 minute; a manifest with a shorter one is refused before any approval link is created.

Details: TC-4664
