---
"@tinycloud/sdk-core": minor
"@tinycloud/sdk-services": patch
---

Use `emailDomainRequest` and `askEmailDomain` from `@tinycloud/sdk-core` to request and run email-domain checks against one owner-chosen credential. A `{ answer: "yes", proof }` match requires both the signed node receipt and the issuer and holder proof for the exact call and site. A nonmatch returns `{ answer: "no" }` for that chosen credential only; an unavailable credential, failed check, or unverified reply throws instead of returning no. This version ships without a trusted production issuer entry, so production matches require a later `@tinycloud/sdk-core` release carrying the authorized published issuer.

Details: TC-4907
