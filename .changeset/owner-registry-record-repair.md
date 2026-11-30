---
"@tinycloud/web-sdk": minor
---

Add `tcw.inspectOwnerRegistryRecord()` and `tcw.repairOwnerRegistryRecord()` for an owner whose registry record is missing account spaces or the encryption node, such as a first record published by an earlier `ensureOwnerRegistryRecord` that listed only the session's space. The router treats a registered record as complete, so every space it leaves out stops working.

`inspectOwnerRegistryRecord()` only reads the record and returns `"complete"`, `"incomplete"`, `"absent"` or `"unavailable"`. `repairOwnerRegistryRecord()` asks for one owner signature, and only on TinyCloud One or Home, when something is missing. It adds each missing account space, read-write, on the record's node, and sets that node as the encryption node if the record has none. Nothing already in the record is removed or changed. If the record changed since it was read, nothing is signed. It returns `"repaired"`, `"already-complete"`, `"absent"`, `"needs-one"` or `"unavailable"`. The new `OwnerRegistryRecordState` and `RegistryRepairOutcome` types are exported from the package root. Neither method throws.

Details: TC-3891
