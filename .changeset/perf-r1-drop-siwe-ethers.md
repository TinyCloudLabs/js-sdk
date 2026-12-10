---
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": patch
"@tinycloud/web-sdk": patch
"@tinycloud/cli": patch
---

The SDKs no longer load `siwe` or `ethers`. `SiweMessage` now comes from `@tinycloud/sdk-core`, which builds and parses messages with `@spruceid/siwe-parser` and verifies signatures with the noble code it already ships. Its messages are byte-identical to `siwe` 3.0.0's, and a test compares the two. `verify()` keeps the same options and error types. `sdk-core` also exports `generateNonce`.

Effect: importing `@tinycloud/sdk-core` or `@tinycloud/node-sdk` no longer pulls in ethers (about 170 ms of module loading in Node), the web-sdk bundle drops its ethers v5 copy (about 357 KB raw, 123 KB gzip), and node-sdk's dist roughly halves. `PrivateKeySigner` derives its address with noble, and an invalid private key now throws.

Details: TC-4653
