---
"@tinycloud/mcp": minor
---

The hosted MCP server now works with spaces hosted on any node the owner lists in their signed location record, not only the configured node. A native grant whose host is one of the owner's recorded nodes for that space is accepted, and the space is reached through that node. OpenKey approval links and renewals name the owner's recorded node for the requested spaces, and when a connection is removed its grants are revoked on the nodes the record lists for its spaces, on every node a grant was activated on, and on the configured node. Only node addresses on public hosts are used from a record or a native grant; the configured node is always used, and `allowPrivateNodeHosts` admits loopback and private addresses for local development and tests. The registry is read from `TC_REGISTRY_URL` (default: the public registry). Owners without a location record keep the current behaviour and use the configured node.

Details: TC-4675
