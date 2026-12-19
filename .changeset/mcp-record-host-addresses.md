---
"@tinycloud/mcp": patch
"@tinycloud/node-sdk": minor
"@tinycloud/operations": patch
---

The hosted MCP server checks every recorded node before use. On Node and Bun it resolves the name of a node taken from an owner's location record or an approval (all addresses) and does not use the node when any address is loopback, private, link-local, unspecified, shared (CGNAT), benchmarking (198.18.0.0/15), IETF protocol (192.0.0.0/24) or multicast, an IPv4-mapped, NAT64 or 6to4 form of one, or IPv4-translated (::ffff:0:0:0/96), local-use NAT64 (64:ff9b:1::/48) or Teredo (2001::/32). The configured node and `allowPrivateNodeHosts` work as before, and the name checks on literal addresses stay.

- A native grant is accepted only when every node the owner's record lists for the grant's space passes this check, whichever node the grant names, the server's own included. When the record cannot be read or a node name cannot be resolved, the grant is refused as `native_grant_validation_unavailable`.
- Tool calls, grant activation and grant imports check each node routing picks before contacting it, so a node that fails the check is not contacted, even when the record changes after the grant was accepted.
- An approval whose node no longer passes the check is refused instead of being stored for the configured node. When the node's name cannot be resolved, the approval is kept and stored on a later collection.
- Retirement checks each node before every request, as before.

`@tinycloud/node-sdk`: new `TinyCloudNodeConfig.acceptDestination` option, called for each node a route lists before it is used; a node it refuses is left out of the route and not contacted. Without it routing is unchanged.

`@tinycloud/operations`: new `withNodeDestinationCheck` and `currentNodeDestinationCheck` in `@tinycloud/operations/state`. Runtimes an invocation creates inside `withNodeDestinationCheck` pass the check to node-sdk as `acceptDestination`.

Details: TC-4675
