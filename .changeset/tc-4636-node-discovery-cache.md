---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
---

Signed requests to a registered node reuse that node's verified identity for 30 seconds instead of fetching `/info` and `/.well-known/tinycloud/node-keys` before every request. The reuse is per signed-in client and keyed on the exact node origin and its registered DID. A transport failure, an identity or renewal-key mismatch, or a registry refusal of that node discards it so the next request verifies again; nothing is replayed.

Details: TC-4636
