---
"@tinycloud/cli": patch
---

`account apps list --live` and `account spaces list --live` no longer refuse with `ACCOUNT_ACCESS_REQUIRED` after a normal `tinycloud onboard`. They check only what the live read uses, kv get and list on the `account` space's `applications/` or `spaces/`, which onboarding already grants. The refusal text no longer says a session holds only the `default` space when it lacks those abilities. No grant changes.

Details: TC-4437
