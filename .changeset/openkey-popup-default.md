---
"@tinycloud/web-sdk": patch
---

Default `TinyCloudWeb` OpenKey flows to `popup` mode so authenticated users share their first-party OpenKey session across tabs and apps, while continuing to support explicit `mode: "iframe"` and `mode: "redirect"`.

Details: TC-4603
