---
"@tinycloud/mcp": minor
---

Upgrade `@modelcontextprotocol/server` and `@modelcontextprotocol/client` to `2.6.0` (`@modelcontextprotocol/node` to `2.1.3`) and add SEP-3415 MCP Events (`io.modelcontextprotocol/events`).

- Register three delegated TinyCloud event types on hosted `/mcp` and local `stdio`: `tinycloud.record.changed`, `tinycloud.feed.responded`, and `tinycloud.grant.expiring`.
- Support all three SEP-3415 delivery modes (`poll`, `push`, and Standard Webhooks signed `webhook` via `nodeWebhookSender()`) with per-principal subscription isolation.
- Advertise `io.modelcontextprotocol/events` on `/.well-known/mcp/server-card.json` and allow `Mcp-Param` in MCP CORS preflight headers.

Details: TC-4783
