---
"@tinycloud/mcp": patch
---

- Advertise `offline_access` alongside `tinycloud:mcp` in protected-resource metadata (`scopes_supported`) and 401/403 `WWW-Authenticate` challenges on `/mcp`, `/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, and `/muse/mcp` so clients such as Grok receive OpenKey refresh tokens instead of disconnecting every 12 hours, while continuing to require only `tinycloud:mcp`.
- Emit a fixed-enum `surface` (`hosted`, `chatgpt`, `claude`, `grok`, `muse`, `native`) on structured `mcp_tool_call` logs and allowlist it in the Phala Vector log shipper for per-assistant usage visibility with zero PII.

Details: TC-3186, TC-3311
