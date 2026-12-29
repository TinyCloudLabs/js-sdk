---
"@tinycloud/sdk-services": minor
---

Build an exact-domain Compute approval request and call its opaque alias without an owner address or space. A verified nonmatch returns only `{ answer: "no" }` for the chosen credential. A match currently throws until presentation verification is available; errors never count as a nonmatch.

Details: TC-4907
