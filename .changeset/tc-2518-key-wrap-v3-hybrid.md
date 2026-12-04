---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": patch
---

Adds key wrap v3: a hybrid X25519 + ML-KEM-768 wrap (`TCW3`), opt-in and never the default. A sender chooses v3 only when the recipient advertises an ML-KEM public key (`publicKemKey` on the network descriptor), through `sealKeyForRecipient`, which needs an explicit v2 fallback policy, so there is no silent downgrade. v1 and v2 wraps keep working. An optional re-wrap helper (`upgradeKeyWrapToV3`) moves a stored v1 or v2 wrap to v3; it is off unless the caller passes `enabled: true`, and it is idempotent and crash-safe. Envelopes and `assertKeyWrapAlgorithm` still accept only v1 and v2 until nodes support v3. The Node adapter's v1 writer never starts a wrap with the `TCW3` marker, and its receiver-key path refuses a v3 wrap.

Details: TC-2518
