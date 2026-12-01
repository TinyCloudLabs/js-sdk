---
"@tinycloud/cli": minor
"@tinycloud/courier": minor
---

Add unified `tinycloud watch` profile watcher and background service daemon covering `feed`, `courier`, and `auth` event sources through a single versioned event envelope, durable metadata-only SQLite ledger, and shared stdout, runner, or signed webhook sink.

- `tinycloud watch` auto-includes configured sources when `--sources` is omitted (`auth` when the profile is configured, `feed` when `--agent` is provided, and `courier` when `$COURIER_HOME` / `~/.courier` or `--courier-home` is initialized) and fails fast with setup guidance when an unconfigured source is explicitly requested.
- `auth` monitors local session renewal ceilings (`renewsUntil`) and delegation expirations read-only on startup and every 15 minutes, emitting deduplicated `24h` (skipped when initial lifetime is under 24 hours), `2h`, and `expired` milestones, and optionally publishing a metadata-only `information` warning card to the agent's Feed on the `24h` milestone when Feed output is configured and authorized.
- `courier` runs `@tinycloud/courier`'s read-only event stream (`watchCourierEvents` with `notifyOnly: true`) in its own `$COURIER_HOME` trust domain and emits metadata-only event summaries without spawning nested wake commands or copying message bodies.
- `tinycloud watch --install-service` / `--uninstall-service` / `--service-status` installs and manages `systemd --user` (`tinycloud-watch-<name>.service`) or `launchd` (`xyz.tinycloud.watch.<name>`) daemons with hardened `0600`/`0700` state and log files. On first run for an agent, `feed` performs a one-time non-destructive import of delivered/unconfirmed rows from any legacy `feed-<agent>.sqlite` ledger to prevent duplicate redeliveries across cutover while keeping `tinycloud feed watch` backwards-compatible.

Details: TC-2205
