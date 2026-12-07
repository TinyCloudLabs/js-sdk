---
"@tinycloud/mcp": patch
---

A hosted native call forgets a stored grant that the node refuses as revoked (or as derived from a revoked grant) and repeats the call on the owner's remaining grants. After an owner disconnects and reconnects, calls succeed on the new grant and no later call presents the revoked one. Only the node's revoked refusal of that grant removes it: an expiry, a 5xx, a network error or any other refusal removes nothing, and another owner's grants are never tried or removed. When the owner's current grant is the revoked one, the call is refused with `AUTH_REQUIRED` as it was.

Details: TC-4625
