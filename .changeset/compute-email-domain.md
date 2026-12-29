---
"@tinycloud/sdk-core": minor
"@tinycloud/sdk-services": patch
---

Use `emailDomainRequest` and `askEmailDomain` from sdk-core to ask about the domain of the owner's chosen credential. A match needs the signed node receipt and the issuer and holder proof for the exact call and site. A nonmatch returns only `{ answer: "no" }`; an unavailable credential or unverified reply throws. Matches remain unavailable until the authorized dated issuer entry is published.

Details: TC-4907
