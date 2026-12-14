---
"@tinycloud/sdk-services": patch
"@tinycloud/sdk-core": patch
"@tinycloud/node-sdk": patch
"@tinycloud/web-sdk": patch
"@tinycloud/cli": patch
---

Support the reserved `biometrics/voiceprint/v1` deletable named key across `@tinycloud/sdk-services`, `@tinycloud/sdk-core`, `@tinycloud/node-sdk`, `@tinycloud/web-sdk`, and `@tinycloud/cli`.

- `NamedKeyClient` treats `biometrics/...` paths as seeded (`deletable`) keys and fetches descriptors through authenticated key-describe calls rather than unauthenticated public gets.
- Manifest expansion permits `tinycloud.encryption/decrypt` and `tinycloud.encryption/key.create` on exact `urn:tinycloud:encryption:<owner>:default/biometrics/voiceprint/v1` entries while refusing broader `biometrics/` prefixes or paths.
- `tc --keys` refuses `biometrics` prefixes so CLI named-key grants cannot target the biometrics namespace.

Details: TC-4655
