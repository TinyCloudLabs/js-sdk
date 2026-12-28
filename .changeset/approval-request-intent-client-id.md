---
"@tinycloud/share-envelope": minor
---

Approval requests accept two optional signed fields. `intent: { kind: "public-links", version: 1 }` says the approval is for making public links; it goes only with `requesterDid` and `permissions`, never with a `context`, a `renewal` or a standing purpose. `clientId` names the OAuth client the requester asks for (1 to 512 characters) and goes only with `requesterDid`; `isApprovalClientId(value)` says whether an ID may be sent. Neither field grants access. A request without them is unchanged. Parsers before this version refuse a request that carries either field, so approvers must upgrade before requesters send them.

Details: TC-1469
