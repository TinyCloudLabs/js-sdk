---
"@tinycloud/web-sdk": patch
---

The owner registry record that `ensureOwnerRegistryRecord` creates on TinyCloud One or Home lists every account space (`default`, `applications`, `account`, `secrets`, `public` and `agents`) on the active node and names that node as the encryption node, as OpenKey's account setup does. It listed only the signed-in session's space and no encryption node. The router treats a registered record as complete, so for an account whose first record came from this path, every other space and encryption failed with `NodeNotFoundError`. If the session's space is not one of those six it is listed too.

Accounts that already got a one-space record need it republished with the full space list; this change does not repair existing records.

Details: TC-3891
