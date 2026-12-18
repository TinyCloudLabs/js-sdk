---
"@tinycloud/cli": patch
"@tinycloud/sdk-services": patch
---

Validate raw and non-URN `tinycloud.encryption` actions and network URNs upfront in CLI manifest loading, `--cap` parsing, and `manifest resolve` aligned with `@tinycloud/sdk-core` so unsupported actions (including `"tinycloud.encryption/encrypt"`, which is not grantable because encryption uses the public key directly) fail before opening OpenKey without breaking reserved bot-history key error ordering or valid delegated named-key paths.

Extend CLI manifest path validation to refuse un-skipped `vault/` paths for `tinycloud.kv` across spaces and leading `vault/` paths on `tinycloud.vault` unconditionally (as well as un-skipped `secrets/` paths on `tinycloud.vault` in `secrets` space), expand `tinycloud.vault` entries consistently in `app_id` manifests and `manifest resolve`, preserve `AUTH_UNAUTHORIZED` and `PERMISSION_DENIED` verdicts in `DataVaultService.list`, attach actionable `--no-popup` sign-in and `--scope`-aware `auth request --grant --cap` hints when `tinycloud secrets list` fails with `AUTH_REQUIRED` or `PERMISSION_DENIED` without overwriting posture-specific expired-session hints, and document `"secrets"` manifests alongside raw encryption and `vault/` prefix rules in CLI docs.

Details: TC-4765, TC-1389, TC-3537, TC-4707
