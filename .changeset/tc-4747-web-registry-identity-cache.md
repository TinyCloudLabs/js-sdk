---
"@tinycloud/sdk-core": patch
"@tinycloud/sdk-services": patch
"@tinycloud/node-sdk": patch
"@tinycloud/web-sdk": patch
"@tinycloud/cli": patch
---

Coalesce concurrent in-flight node identity verifications and registry lookups, and cache signed data-read `registered` registry verdicts for 30 seconds in `@tinycloud/web-sdk`.

- `createNodeIdentityCache` now shares one in-flight verification per exact `[canonicalOrigin, nodeDid]` pair while keeping failures uncached and clearing both cached and in-flight entries on `evict()` or `clear()`. `TinyCloudNode` routes `resolveNodeDestination` and `encryptionDestination` through `nodeIdentityCache`.
- `createRegistryVerdictCache` now shares in-flight `registered` results with concurrent `dataRead` waiters (running `usableFor` per waiter), adds `clear()`, and adds `mode: "reads"` (`30_000` ms default TTL for `dataRead` `registered` verdicts, capped at `60_000` ms, non-sliding, monotonic clock). Non-`dataRead` lookups (`write`, `host`, `encryption`, unmarked) remain uncached and drop the entry.
- `@tinycloud/web-sdk` selects `mode: "reads"`, invalidates cached verdicts and retries once with a fresh lookup on routed read failures, and clears both caches on sign-in, sign-out, session restore, runtime signer change, and registry URL change.

Details: TC-4747
