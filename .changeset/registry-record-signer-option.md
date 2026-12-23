---
"@tinycloud/web-sdk": minor
---

`repairOwnerRegistryRecord` and `clearOwnerRegistryRecord` take an optional `{ signer }`, as `ensureOwnerRegistryRecord` does. The signer signs the record for that one call, so an app whose restored wallet provider cannot sign can repair or clear the owner's record without a new sign-in.

Details: TC-4833
