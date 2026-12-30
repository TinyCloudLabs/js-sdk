---
"@tinycloud/sdk-core": patch
"@tinycloud/node-sdk": patch
"@tinycloud/web-sdk": patch
---

On nodes with per-secret keys, sign-in with an app manifest now also asks to decrypt each secret the manifest reads, using only that secret's own key. The app can then read those secrets without a second approval.

People already signed in to a web app whose manifest reads secrets are asked to approve once more on their next visit.

A secret in the older format returns `LEGACY_ENVELOPE`, unless the session may also decrypt with the network key. Its owner can move it with `tinycloud secrets migrate NAME`.

Details: TC-2777
