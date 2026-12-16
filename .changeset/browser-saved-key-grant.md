---
"@tinycloud/web-sdk-wasm": patch
"@tinycloud/web-sdk": patch
---

Restore signed permissions for individual encryption keys after a page reload. The browser now verifies these grants with the same grant verifier as the Node SDK. Sign-in still requires a valid session for the requested space.

Details: TC-3823
