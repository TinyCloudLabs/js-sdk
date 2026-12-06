---
"@tinycloud/cli": minor
---

`tinycloud watch` sends credential expiry milestones only to its sink (stdout, `--runner` or `--webhook`) and no longer publishes a Feed warning card at the 24-hour milestone. Each milestone event still carries a `reauthCommand` hint, and `--agent` now only selects the feed source.

`tinycloud watch --install-service` is the recommended background service per profile or agent. With `--agent`, install now prints the `feed watch --uninstall-service` command on stderr when a `feed watch` service for the same profile and agent is still installed, because both would deliver the same responses. When an agent's `feed-<agent>.sqlite` ledger only has deliveries for other recipients, `watch` now says on stderr to pass the same `--recipient`, without printing recipient IDs. `tinycloud feed watch` is unchanged and remains a single-agent alias.

Details: TC-4557
