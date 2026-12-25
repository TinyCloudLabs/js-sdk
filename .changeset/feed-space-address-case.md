---
"@tinycloud/cli": patch
---

`tinycloud feed watch` and `tinycloud watch` work for agents set up with `feed connect` and `auth import`. The node refused them with 403 "requested hook scope is not authorized", although their grant allows the watch, because the CLI sent the owner's address in lowercase and the node compares it exactly. Existing grants work as they are; no agent has to be connected again.

The watchers send the owner's Ethereum address in EIP-55 format, whether it comes from `--space` or the saved session. `feed connect` also prints space IDs with the address in that format.

Details: TC-4874
