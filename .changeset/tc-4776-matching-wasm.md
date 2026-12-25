---
"@tinycloud/web-sdk": patch
"@tinycloud/replica": patch
---

Inline the same WebAssembly module in `@tinycloud/web-sdk` and `@tinycloud/replica`: both now carry the bytes of the published `@tinycloud/web-sdk-wasm`, so an app that bundles both can ship one copy.

Details: TC-4776
