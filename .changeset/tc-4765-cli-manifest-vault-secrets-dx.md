---
"@tinycloud/cli": patch
"@tinycloud/sdk-services": patch
---

Validate raw `tinycloud.encryption` actions and network URNs upfront in CLI manifest loading, `--cap` parsing, and `manifest resolve` so unsupported actions (including `"tinycloud.encryption/encrypt"`, which is not grantable because encryption uses the public key directly) fail before opening OpenKey.

Extend CLI manifest path validation to refuse un-skipped `vault/` paths for `tinycloud.kv` across spaces and `tinycloud.vault` paths that would be double-prefixed or target secrets without `skipPrefix: true` or `prefix: ""`, expand `tinycloud.vault` entries consistently in `app_id` manifests and `manifest resolve`, preserve `AUTH_UNAUTHORIZED` and `PERMISSION_DENIED` verdicts in `DataVaultService.list`, attach actionable `--no-popup` sign-in and `--scope`-aware list grant hints when `tinycloud secrets list` fails with `AUTH_REQUIRED` or `PERMISSION_DENIED`, and document `"secrets"` manifests alongside raw encryption and `vault/` prefix rules in CLI docs.

Details: TC-4765, TC-1389, TC-3537, TC-4707
