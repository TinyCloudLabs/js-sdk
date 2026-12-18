---
"@tinycloud/share-envelope": minor
---

Approval requests gain an optional signed `resultDelivery: "code"` field. With it, OpenKey shows a short approval code after Approve, and the requester's user pastes that code back to collect the same answer. `approvalResultDelivery(request)` reads the field and returns `"poll"` when it is absent. The field is for permission requests and is refused beside a `context`. A request without it is unchanged.

Details: TC-4774
