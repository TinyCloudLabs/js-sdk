---
"@tinycloud/sdk-core": patch
"@tinycloud/node-sdk": patch
"@tinycloud/web-sdk": patch
"@tinycloud/cli": patch
"@tinycloud/courier": patch
---

credentials.org starts using its next signing key on 29 December 2026 at 14:00 UTC. To confirm email addresses and X accounts from then on, update to this version. If you use the SDK in your own app, update it there too.

After the change, confirm your saved credentials once more. Existing rooms, shares and files stay as they are.

Credential checks now support a series of signing keys for one issuer. Each key has its own dates, and only one is valid at a time.

Details: TC-2640
