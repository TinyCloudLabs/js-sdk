---
"@tinycloud/mcp": minor
---

Support single-approval OpenKey OAuth sign-in and bootstrap delegation: expose JWKS-authenticated `POST /oauth/session-key` (and per-surface `POST /<surface>/oauth/session-key`) returning only the tenant's public Ed25519 session key, and automatically pull and verify pre-approved bootstrap delegations from OpenKey's `/api/oauth/resource/mcp-grant` on the first authenticated MCP request.

Details: TC-2170, TC-1366
