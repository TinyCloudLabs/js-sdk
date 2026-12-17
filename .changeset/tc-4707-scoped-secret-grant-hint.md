---
"@tinycloud/cli": patch
---

Update headless secret permission hints to emit working grant commands (the manifest `"secrets"` block with `auth request --grant --manifest <manifest.json> --secrets-only` for `get`/`delete`, and exact `auth request --grant --cap ...` commands for `list`/`put`), honor `manifest.prefix` (including `""`) across app-manifest resolution and `manifest resolve`, refuse un-skipped `vault/secrets/...` entries in the `secrets` space before owner approval, warn when an explicit whole-network `:default` decrypt accompanies a named-secret read, and align bundled CLI skill guides with per-secret keys and `--secrets-only`.

Details: TC-4707, TC-4685, TC-1389, TC-2806
