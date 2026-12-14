---
"@tinycloud/cli": minor
---

Add `tinycloud node link auth` and `tinycloud node link revoke` commands, wire OpenKey approval and renewal flows (`1-3650` days, default `365` days) across `setup`, `node link`, and `node remote`, and surface approval expiry and one-click renewal in the macOS and Linux tray utilities.

Details: TC-4675
