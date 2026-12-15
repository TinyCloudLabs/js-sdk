---
"@tinycloud/sdk-services": patch
"@tinycloud/cli": patch
---

Name skipped secrets (name and optional scope, never values) by skip reason under `skippedKeys` in `tinycloud secrets migrate` JSON output for both `--dry-run` and real runs (opt-in via `includeSkippedKeys` on `migrateSecrets` in `@tinycloud/sdk-services/secrets/migrate`), include ready-to-run scoped `cleanup` delete grant and delete commands for `read_failed` entries, and document the DataVault `{data, metadata}` `read_failed` migration rule in the CLI reference.

Details: TC-4404
