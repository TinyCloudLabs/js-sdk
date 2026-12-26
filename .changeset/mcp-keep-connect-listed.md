---
"@tinycloud/mcp": patch
---

Keep `tinycloud_connect` in `tools/list` on `/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp` and `/muse/mcp` after the account is connected, as before 0.17.0. `/mcp` still hides `connect_account` once connected, and `?read_only=true` and `?toolsets=` still narrow the list.

Details: TC-4783
