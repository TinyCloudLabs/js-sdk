---
"@tinycloud/bootstrap": minor
"@tinycloud/web-sdk": patch
"@tinycloud/sdk-services": patch
"@tinycloud/cli": patch
---

Align `@tinycloud/web-sdk`'s bundled WASM and the vendored capability registry with tinycloud-node release v1.26.41 (commit `f8463322`).

- `@tinycloud/web-sdk`: bundles the v1.26.41 browser WASM (`dist/index.mjs` drops from 4,437,463 to 4,071,839 raw bytes; 1,380,526 to 1,269,012 bytes gzip -9 under Node zlib). `invoke` signs invocations with a 120-second default expiry (was 60), and session signatures with recovery id 0/1 produce the same delegation CID as 27/28.
- `@tinycloud/bootstrap`: re-vendors `CAPABILITY_REGISTRY` from `tinycloud-node@f8463322` and adds the `tinycloud.encryption/key.*`, `tinycloud.encryption/member.admit`, `tinycloud.space/delete`, `tinycloud.space/retire-owner` and `tinycloud.resource/*` actions (typed on `ENCRYPTION` and `SPACE`).
- `@tinycloud/sdk-services`: isolates and lazily initializes `grantableActions` and `capabilityServices` in `capabilityErrors.ts` so entrypoints that do not call `validatedCapabilityOf` or `parseCapabilityResource` tree-shake `CAPABILITY_REGISTRY`.
- `@tinycloud/cli`: updates `GRANTABLE_ACTIONS` and `CAPABILITY_SERVICES` in `output/errors.ts` (and rebuilt `dist/`) to match the v1.26.41 capability registry.

Details: TC-4681
