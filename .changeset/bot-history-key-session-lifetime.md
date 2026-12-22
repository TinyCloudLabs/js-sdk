---
"@tinycloud/node-sdk": patch
"@tinycloud/web-sdk": patch
---

Allow runtime grants on the exact reserved `default/secrets/scoped/tinychat-bot-history/bot-history` encryption key with only `decrypt` and/or `key.create` actions to match the session lifetime (up to 30d/90d) instead of being capped at 7 days in `@tinycloud/node-sdk` and in `@tinycloud/web-sdk`'s derived permission lifetime. Every other key, prefix, action, or owner format keeps the existing 1-hour default and 7-day cap.

Raise `RESTORE_GRANT_BUDGET_MS` from 4 seconds to 12 seconds and activate stored runtime grants concurrently in `reuseRuntimeGrants`.

Details: TC-3823, TC-3801
