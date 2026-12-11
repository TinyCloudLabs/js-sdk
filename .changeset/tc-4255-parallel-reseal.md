---
"@tinycloud/sdk-services": patch
"@tinycloud/cli": patch
---

`tinycloud secrets migrate` now reads and reseals up to 6 secrets at a time instead of one by one, so moving many secrets onto their own keys finishes much sooner. Counts and approvals are unchanged, and a rerun still moves exactly what is left. If a move stops on an error, a few secrets already in progress may finish moving first; a rerun then counts them as already moved. SDK callers can set `concurrency` (1 to 16) on `migrateSecrets`.

Details: TC-4255
