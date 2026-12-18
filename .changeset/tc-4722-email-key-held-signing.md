---
"@tinycloud/sdk-core": minor
"@tinycloud/sdk-services": minor
---

Add key-bound held email credential verification (`tinycloud.email-key-held/v1` with RFC 9901 `kb+jwt`, single-use session nonces, and 1:1 account key pinning) in `@tinycloud/sdk-core/held-credentials`, and add node-custodied signing key lifecycle (`SigningKeyClient` for `tinycloud.signing/*` including `signKbJwt` and `rebindProof`), signing caveat clamping, opaque per-app alias helpers, and witness credential re-bind request/response helpers in `@tinycloud/sdk-services/signing`.

Details: TC-4722
