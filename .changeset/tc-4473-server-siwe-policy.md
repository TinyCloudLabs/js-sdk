---
"@tinycloud/server": major
---

`createSiweSession` now refuses a SIWE login that isn't addressed to your server, and `verify` throws a `SiwePolicyError` (a `ServerAuthError` with a `code`) before it spends the nonce. It refuses a message whose domain isn't the host of an allowed origin, whose `URI:` isn't that origin (or appears twice), whose `Expiration Time` is missing or past, or whose `Not Before` is more than 60 s ahead. The validity window isn't capped. The rules match billing's `checkSiwePolicy` (TC-4470), except that billing tolerates a missing `Expiration Time` and this does not.

Upgrading: `allowedOrigins` is a new required option on `createSiweSession`, a non-empty list of bare origins such as `["https://app.example.com"]`. There is no default; without it `createSiweSession` throws a `TypeError`. A sign-in that previously worked now also needs its SIWE message to state an `Expiration Time` and to carry your origin as its domain and `URI:`. `verifySiweMessage` is unchanged and checks the signature only; new exports `checkSiwePolicy`, `resolveAllowedOrigins`, `SiwePolicyError`, `SiwePolicy` and `SiweRejection` cover direct callers.

This is `major` because a required option breaks every existing `createSiweSession` call, in types and at runtime; it can't ship as a default-off check without leaving the hole open. A maintainer signs off on the actual version bump.

Details: TC-4473
