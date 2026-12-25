---
"@tinycloud/courier": patch
"@tinycloud/cli": patch
---

When Courier can't write to its mailbox because the owner's TinyCloud storage is full, for example when it starts a thread or saves a task or an approval request, the error now also shows how much is used, the limit, and a link to the storage page, if the storage server sends valid totals. The error codes stay `STORAGE_QUOTA_EXCEEDED` and `STORAGE_LIMIT_REACHED`. Rooms and invites are unchanged.

Details: TC-4715
