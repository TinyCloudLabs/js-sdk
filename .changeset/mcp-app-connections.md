---
"@tinycloud/mcp": minor
---

Approvals on the hosted MCP server belong to one connected MCP app.

- When a person disconnects an MCP app in OpenKey, the server ends that MCP app's approvals and closes its open streams. Connected again, it asks for new approvals.
- Approvals that reach secrets or decryption last at most one hour and are not renewed. `TC_MCP_SECRET_DELEGATION_EXPIRY` accepts at most `1h`.

Upgrading: connected MCP apps ask for their approvals again, each when it is next needed. Saved data is not touched.

Details: TC-2088
