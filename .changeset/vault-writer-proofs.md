---
"@tinycloud/sdk-services": minor
"@tinycloud/node-sdk": minor
"@tinycloud/server": minor
"@tinycloud/operations": patch
"@tinycloud/cli": patch
---

Network-encrypted vault values are signed by their writer when the space owner delegated to that writer directly, and readers check the signature and the owner's delegation before decrypting. A value with an invalid signature, or older than a version the reader already accepted, is refused (`WRITER_REFUSED`, `writer_refused`). Once a reader has accepted a signed version of an entry, an unsigned value for that entry is refused too. Other unsigned values are returned flagged as unverified: `verified: false` on vault entries, `unverified: true` on secret reads (SDK, `secrets.get`, CLI JSON output, and a note on stderr for raw output), or refused with `vaultRequireWriterProofs: true`. `vaultVersionStore` keeps accepted versions across restarts; CLI and MCP profiles keep them per profile. `TinyCloudNode.openVaultValue` applies the same check for readers that fetch a value themselves, and `@tinycloud/server` adds `readSecret`, which reports `unverified`.

Details: TC-3370
