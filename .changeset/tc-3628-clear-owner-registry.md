---
"@tinycloud/sdk-core": minor
"@tinycloud/web-sdk": minor
---

`@tinycloud/sdk-core/registry-publication` adds `clearLocationRecordV2`, which replaces an owner's signed v2 registry record with an empty one (no servers, spaces or encryption service) at the next sequence. It signs and writes once, and returns the record only after an independent uncached read returns the same signed record. It returns `null` when the registry has no v2 record and none is remembered, and the existing record, unsigned, when it is already empty. A record that changed during review, a remembered sequence or revision that moved, a failed or mismatched write or read-back, and an abort all throw; nothing is retried.

`@tinycloud/web-sdk` adds `TinyCloudWeb.clearOwnerRegistryRecord()`, returning `"cleared"`, `"already-empty"`, `"absent"`, `"needs-one"` or `"unavailable"` (exported as `RegistryClearOutcome`). It signs only from TinyCloud One and Home, with the wallet or OpenKey owner key, and refuses a sign-out or account switch that happens before the write. It changes only the v2 record; v1 records and copies already made elsewhere are not affected.

Details: TC-3628
