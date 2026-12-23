---
"@tinycloud/sdk-core": patch
"@tinycloud/web-sdk": patch
---

`@tinycloud/sdk-core` now parses and validates EIP-4361 Sign-In with Ethereum messages with a built-in browser-native parser instead of `@spruceid/siwe-parser`, so browser bundles using `@tinycloud/sdk-core` work without a Node `Buffer` polyfill. `@tinycloud/web-sdk` drops `@spruceid/siwe-parser` and `apg-js` from its bundled output.

Details: TC-4807
