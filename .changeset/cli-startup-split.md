---
"@tinycloud/cli": patch
---

The CLI now starts in about a tenth of the time. `tinycloud --version`, `--help` and command help print in under 100 ms instead of about a second, and every command loads only its own code. Background updates also check that a new version's commands load before switching to it.
