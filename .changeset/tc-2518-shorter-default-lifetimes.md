---
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": patch
"@tinycloud/web-sdk": patch
"@tinycloud/cli": minor
"@tinycloud/courier": minor
"@tinycloud/mcp": minor
---

Shorter default lifetimes. Each applies only when no lifetime is given; an explicit one still works as before, up to the same limits.

- The SDK's default session (`EXPIRY.SESSION_MS`) is 24 hours instead of 7 days. Delegations and runtime grants that name no expiry follow it, and stay capped at the session's end. The web SDK's permission prompt states the same default.
- A CLI login, grant or delegation that names no `--expiry` lasts 7 days instead of 30.
- Courier's agent grant defaults to 7 days instead of 30. `courier init --expiry` still accepts up to `30d`, and the default 90-day renewal lease still outlasts both.
- The hosted MCP's connection grant (`TC_MCP_BOOTSTRAP_DELEGATION_EXPIRY`) defaults to `7d` instead of `30d`. A deployment that sets the variable keeps its value.

Details: TC-2518
