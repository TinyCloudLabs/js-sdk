---
"@tinycloud/sdk-core": minor
"@tinycloud/web-sdk": patch
---

The held-credential store helpers now live in `@tinycloud/sdk-core/held-credentials` as a shared module, so any service with an `IKVService` can read and write held email credentials under the same `v1/held/<address>/<recordId>` layout. `@tinycloud/web-sdk` re-exports them from there; its public exports, stored records and presentation wire format are unchanged.

New exports from `@tinycloud/sdk-core/held-credentials`:

- The store helpers `storeHeldCredential`, `findHeldCredential`, `listHeldEmailCredentials`, `deleteHeldCredential`, `probeHeldStoreAccess`, `pruneHeldCredentials`, `createHeldStorageReceipt`, `verifyHeldStorageReceipt`, `heldAccountOwner`, `HeldListingLimitError` and their types, with `HELD_REUSE_MARGIN_MS` (10 minutes) and `HELD_STORE_PERMISSION_DENIED_STATE`.
- Key builders `heldPrefix(ownerDid)` and `heldRecordKey(ownerDid, recordId)`, which lowercase the address and accept only an Ethereum mainnet `did:pkh` owner and a 43-character base64url `recordId` (`isHeldRecordId`).
- `createHeldCredentialRecord`, which verifies a credential and returns the record and exact key `storeHeldCredential` writes, without writing.
- `selectValidHeldRecords` and `readValidHeldRecords`, which return an account's valid held records (held by that account, from an issuer in the pinned issuer set the caller accepts, not expiring within the reuse margin, well formed), newest first. They read at most `HELD_READ_MAX_RECORDS` (16) records, skip any record over `HELD_RECORD_MAX_BYTES` (16 KiB), stop at `HELD_READ_MAX_TOTAL_BYTES` (48 KiB) in total, and skip records they cannot read or that are not valid.

Details: TC-4764
