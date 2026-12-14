---
"@tinycloud/operations": patch
"@tinycloud/cli": patch
"@tinycloud/sdk-core": patch
---

Reading a secret takes one approval. `tinycloud.secrets.get`, `tc secrets get` and a manifest `secrets` block now ask for decrypt on each named secret's own key (`urn:tinycloud:encryption:<owner>:default/secrets/<name>`) together with the read, so the owner approves once and the read goes straight through. `composeManifestRequest` and `resolveManifest` take an `ownerDid` option for this. A session that already reads with the network decrypt keeps it.

Details: TC-4685
