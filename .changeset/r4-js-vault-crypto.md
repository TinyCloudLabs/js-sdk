---
"@tinycloud/sdk-services": minor
"@tinycloud/sdk-core": minor
"@tinycloud/web-sdk": patch
"@tinycloud/node-sdk": patch
---

Vault crypto (AES-256-GCM, HKDF-SHA256, SHA-256, X25519, random bytes) now runs in JavaScript with the `@noble/*` libraries the SDK already ships, instead of the `vault_*` exports of the WASM module. The output bytes are the same; known-answer tests recorded from the WASM check this on Bun, Node, Chromium and WebKit. It also works on plain-http origins, where `crypto.subtle` is missing. Byte arguments must be `Uint8Array`s (a `Buffer` is one); other values throw. New export: `jsVaultFunctions`. This lets the next `tinycloud-sdk-wasm` release drop its vault code.

Details: TC-4656
