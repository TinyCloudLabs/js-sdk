---
"@tinycloud/sdk-services": minor
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": patch
"@tinycloud/cli": patch
"@tinycloud/server": patch
---

Secret reads accept only an envelope bound to the secret's own space and name. A stored value copied from another secret name or another space is refused before it is decrypted. `checkVaultEnvelopeAad` is exported for readers that fetch envelopes themselves.
