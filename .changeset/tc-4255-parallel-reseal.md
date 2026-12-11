---
"@tinycloud/sdk-services": patch
"@tinycloud/cli": patch
---

`tinycloud secrets migrate` now reads and reseals up to 6 secrets at a time instead of one by one, so moving many secrets onto their own keys finishes much sooner. Counts, approvals and reruns are unchanged. SDK callers can set `concurrency` (1 to 16) on `migrateSecrets`.

Details: TC-4255
