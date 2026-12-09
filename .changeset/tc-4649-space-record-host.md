---
"@tinycloud/bootstrap": minor
"@tinycloud/sdk-core": minor
---

Space registry records can name the node that serves the space. `AccountSpace.host` holds the node's base URL as a bare origin (for example `https://node.tinycloud.xyz`). It is written to and read from the `host` field of `spaces/<spaceId>` records. `normalizeSpaceHost` and `isSpaceHost` from `@tinycloud/bootstrap` define a valid host: an `https` origin with no path, query, fragment or credentials, or a plain `http` origin on a loopback host for local development. Invalid values are dropped. Records without `host` were written before this field existed, and readers treat them as served by their configured default node.

Details: TC-4649
