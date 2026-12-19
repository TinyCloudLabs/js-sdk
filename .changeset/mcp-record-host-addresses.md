---
"@tinycloud/mcp": patch
"@tinycloud/node-sdk": minor
"@tinycloud/operations": patch
---

The hosted MCP server checks the nodes it takes from an owner's location record or an approval before it uses them. On Node and Bun it resolves the node's name (all addresses) and does not use the node when any address is loopback, private, link-local, unspecified, shared (CGNAT), benchmarking (198.18.0.0/15), IETF protocol (192.0.0.0/24) or multicast, an IPv4-mapped, NAT64 or 6to4 form of one, or IPv4-translated (::ffff:0:0:0/96), local-use NAT64 (64:ff9b:1::/48) or Teredo (2001::/32). The configured node and `allowPrivateNodeHosts` work as before, and the name checks on literal addresses stay.

- A native grant is accepted only when every node the owner's record lists for the grant's space passes this check, whichever node the grant names, the server's own included. When the record cannot be read or a node name cannot be resolved, the grant is refused as `native_grant_validation_unavailable`.
- Tool calls, grant activation, grant imports, the stored session check and approval restore check each node a route lists before contacting it, so a node that fails the check is not contacted through that route, even when the record changes after the grant was accepted. The configured node and the hosts a session or delegation names directly are used as before.
- An approval whose node no longer passes the check is refused instead of being stored for the configured node. When the node's name cannot be resolved, the approval is kept and stored on a later collection.
- Retirement checks each node before every request, as before.

`@tinycloud/node-sdk`: new `TinyCloudNodeConfig.acceptDestination` routing filter, called for each node a resource route lists (registry, no-entry host or share placement) before it is used; a node it refuses is left out of the route and not contacted through it. It does not apply to `host`, `hosts` or a delegation's own `host`. Without it routing is unchanged.

`@tinycloud/operations`: new `withNodeDestinationCheck` and `currentNodeDestinationCheck` in `@tinycloud/operations/state`. Runtimes an invocation creates inside `withNodeDestinationCheck` pass the check to node-sdk as `acceptDestination`.

Details: TC-4675
