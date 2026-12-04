---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": patch
---

Adds key wrap v3: a hybrid X25519 + ML-KEM-768 wrap (`TCW3`), opt-in and never the default. It has its own entry point, `@tinycloud/sdk-services/encryption/key-wrap-v3`, so code that only uses v1 and v2 never bundles ML-KEM; `@tinycloud/sdk-services/encryption` adds only `isKeyWrapV3` and `openKeyV1`. A v3 wrap carries exactly one 32-byte key. A sender chooses v3 only when the recipient advertises an ML-KEM public key (`publicKemKey` on the network descriptor), through `sealKeyForRecipient`, which needs an explicit v2 fallback policy, so there is no silent downgrade. v1 and v2 wraps keep working. An optional re-wrap helper (`upgradeKeyWrapToV3`) moves a stored v1 or v2 wrap to v3; it is off unless the caller passes `enabled: true`, and it is idempotent and crash-safe. Envelopes and `assertKeyWrapAlgorithm` still accept only v1 and v2 until nodes support v3, and `assertKeyWrapAlgorithm` now refuses a wrap that carries the `TCW3` marker under any algorithm. Key-wrap contexts refuse a `__proto__` metadata key. The Node adapter's v1 writer never starts a wrap with the `TCW3` marker, and its receiver-key path refuses a v3 wrap.

Details: TC-2518
