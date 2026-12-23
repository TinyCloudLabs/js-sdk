---
"@tinycloud/courier": patch
---

Tighten how room invites are checked and finished. A device that joins reads the room's history by the same rules as its members. A one-person invite is closed after its first use, and its ticket ends once the guest has one of its own; links for anyone are unchanged. A join that was cut short can be repeated while its proof is valid, an approved device of the same account joins without a separate proof, and device identifiers in invites must be canonical `did:key` values.

Details: TC-4813
