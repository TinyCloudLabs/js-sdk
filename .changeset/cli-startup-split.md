---
"@tinycloud/cli": patch
---

The CLI starts about ten times faster. From an npm global install, `tinycloud --version`, `--help`, `profile list` and command help finish in 80 to 120 ms instead of about 950 ms, in a terminal and with piped output. Each command now loads only its own code. Before switching to a new version, background updates also check that its commands load.

Details: TC-4680
