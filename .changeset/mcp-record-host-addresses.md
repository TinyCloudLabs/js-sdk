---
"@tinycloud/mcp": patch
---

Refuse record hosts that resolve to private addresses. On Node and Bun, the hosted MCP server now resolves a node name taken from an owner's location record, a native grant or an approval (all addresses) and does not use it when any address is loopback, private, link-local, unspecified, shared (CGNAT) or multicast, or an IPv4-mapped or NAT64 form of one. The check runs before node info, activation and retirement requests to such a node; the configured node and `allowPrivateNodeHosts` work as before, and the name checks on literal addresses stay. A native grant for another node is now activated only on the node activation itself resolves from the owner's record, after that node passes the same check; when the record cannot be read the grant is refused as `native_grant_validation_unavailable` instead of being activated unchecked.

Details: TC-4675
