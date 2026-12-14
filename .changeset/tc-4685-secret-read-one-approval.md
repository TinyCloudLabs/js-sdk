---
"@tinycloud/operations": minor
"@tinycloud/cli": minor
"@tinycloud/sdk-core": minor
---

Each secret has its own key, and reading one takes one approval. `tc secrets put` seals every secret to its own key on the default network (`urn:tinycloud:encryption:<owner>:default/secrets/<name>`), and its one approval covers the record and `key.create` and `decrypt` on that key. A node without per-secret keys returns `NAMED_KEYS_UNSUPPORTED`. `tinycloud.secrets.get`, `tc secrets get` and a manifest `secrets` block ask for decrypt on each named secret's own key together with the read, so the owner approves once and the read goes straight through. `composeManifestRequest` and `resolveManifest` take an `ownerDid` option for this. A session that already reads with the network decrypt keeps it.

Details: TC-4685
