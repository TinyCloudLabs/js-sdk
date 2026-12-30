# @tinycloud/replica

## 0.6.11

### Patch Changes

- Updated dependencies [729e507]
  - @tinycloud/sdk-services@3.43.1

## 0.6.10

### Patch Changes

- Updated dependencies [29df917]
  - @tinycloud/sdk-services@3.43.0

## 0.6.9

### Patch Changes

- 8572fc6: Vault reads and deletes report unavailable storage, timeouts and permission refusals as such. When the node confirms that a key doesn't exist, it is reported as missing. An older node doesn't send that confirmation for reads, so a missing key is reported there as before. Share cleanup says when it could not confirm a deletion. In a local replica, a delete without a confirmed outcome counts as unknown.

  Besides `KEY_NOT_FOUND`, vault reads and deletes can now return, for example, `NETWORK_ERROR`, `TIMEOUT`, `NODE_BUSY`, `PERMISSION_DENIED` or `AUTH_UNAUTHORIZED`. Code that only expects `KEY_NOT_FOUND` should handle these too. An error with `keyAbsent: true` means that the node, or a complete local replica, confirmed that the key doesn't exist. Without it, a missing key isn't confirmed.

  Outside the vault, `kv.get` and `kv.head` return a different error in one case: if the node says that a key exists but its value can't be read, the error is now `NETWORK_ERROR` with `meta.nodeStatus: 404` and `meta.nodeCode: "kv_value_unavailable"`. To replace such a value, call `kv.head`. If it returns an `etag`, write with that as `ifMatch`. The node refuses the write if the key no longer has that ETag. Every other `404` keeps `KV_NOT_FOUND`; `keyAbsent: true` is added when the node confirms that the key doesn't exist. A `batchGet` of one key behaves like `kv.get`; with several keys, nothing changes.

  Details: TC-4895

- Updated dependencies [8572fc6]
  - @tinycloud/sdk-services@3.42.0

## 0.6.8

### Patch Changes

- e8e2af8: Bundle replica profile-gate imports for browsers without Node.js shims. Part of TC-2587.

  Details: TC-2587

## 0.6.7

### Patch Changes

- Updated dependencies [4d778af]
- Updated dependencies [4d778af]
  - @tinycloud/sdk-services@3.40.0

## 0.6.6

### Patch Changes

- eb3ef2b: Inline the same WebAssembly module in `@tinycloud/web-sdk` and `@tinycloud/replica`: both now carry the bytes of the published `@tinycloud/web-sdk-wasm`, so an app that bundles both can ship one copy.

  Details: TC-4776

## 0.6.5

### Patch Changes

- Updated dependencies [7ad9a1d]
  - @tinycloud/sdk-services@3.37.0

## 0.6.4

### Patch Changes

- c06ab0f: In multi-host mode, skip unstamped changes that lose to stamped entries instead of stopping the sync. A sync page that sends a change without an HLC stamp for a key that holds a stamped entry (stored, or earlier in the same page) now skips that change, applies the rest of the page and advances the cursor, so a host that does not stamp yet no longer stops sync from that host. The stamped entry wins in both the SQLite and IndexedDB stores. `SyncReport.skippedUnstamped` counts the skipped changes, and the new `onSkippedUnstamped` option is called at most once per page with the skipped keys. Single-host mode is unchanged: unstamped changes follow feed order.

  Details: TC-503

## 0.6.3

### Patch Changes

- Updated dependencies [2e86471]
  - @tinycloud/sdk-services@3.34.0

## 0.6.2

### Patch Changes

- Updated dependencies [35a4618]
  - @tinycloud/sdk-services@3.33.0

## 0.6.1

### Patch Changes

- Updated dependencies [c2a4735]
  - @tinycloud/sdk-services@3.32.0

## 0.6.0

### Minor Changes

- cc78bd3: Add symmetric multi-host KV replication client support across replica stores, resource routing, and CLI inspection.
  - `@tinycloud/replica`: Persist per-host sync cursors (`cursorsByHost`) and HLC `stamp` metadata across SQLite and IndexedDB replica stores, switch cleanly across hosts without `SOURCE_CHANGED` resets when multi-host failover is enabled, and resolve concurrent updates with deterministic `(l, c, h)` last-writer-wins stamp comparison. An unstamped change follows feed order in single-host mode; in multi-host mode a sync page that sends one for a key holding a stamped entry fails with `PROTOCOL_ERROR` and commits nothing.
  - `@tinycloud/sdk-services` & `@tinycloud/node-sdk`: Inspect `/info` `features` for `"kv-host-replication-v1"` and `mode` to fail over KV writes to the first reachable `read-write` host instead of raising `PartialNodeWriteError`, while pinning `tinycloud.sql/*` writes strictly to a single host and preserving legacy fanout when replication is not advertised.
  - `@tinycloud/cli`: Add `tinycloud node sync status [--space <space>] [--json]` and `tinycloud node sync now --space <space> [--json]` subcommands backed by `/admin/replication/status` and `/admin/replication/sync/<space>`.

  Details: TC-503

### Patch Changes

- Updated dependencies [cc78bd3]
- Updated dependencies [cc78bd3]
  - @tinycloud/sdk-services@3.31.0

## 0.5.0

### Minor Changes

- 6a531d0: Add the `@tinycloud/replica/kv-storage/native` storage-backend seam and `nativeReplicaStorage()` adapter implementing `ReplicaGatedStorage` over native platform storage backends.

  Details: TC-2861, TC-2862

## 0.4.23

### Patch Changes

- Updated dependencies [49130af]
  - @tinycloud/sdk-services@3.28.1

## 0.4.22

### Patch Changes

- Updated dependencies [3fa46e3]
  - @tinycloud/sdk-services@3.28.0

## 0.4.21

### Patch Changes

- Updated dependencies [deeb2cb]
  - @tinycloud/sdk-services@3.27.1

## 0.4.20

### Patch Changes

- @tinycloud/sdk-services@3.27.0

## 0.4.19

### Patch Changes

- Updated dependencies [ee11fa0]
  - @tinycloud/sdk-services@3.26.0

## 0.4.18

### Patch Changes

- Updated dependencies [776a5fc]
  - @tinycloud/sdk-services@3.25.2

## 0.4.17

### Patch Changes

- Updated dependencies [271a097]
  - @tinycloud/sdk-services@3.25.1

## 0.4.16

### Patch Changes

- Updated dependencies [590ca82]
  - @tinycloud/sdk-services@3.25.0

## 0.4.15

### Patch Changes

- Updated dependencies [9d81d31]
  - @tinycloud/sdk-services@3.24.0

## 0.4.14

### Patch Changes

- @tinycloud/sdk-services@3.23.0

## 0.4.13

### Patch Changes

- Updated dependencies [4ec4a43]
  - @tinycloud/sdk-services@3.22.0

## 0.4.12

### Patch Changes

- Updated dependencies [8ff062f]
  - @tinycloud/sdk-services@3.21.1

## 0.4.11

### Patch Changes

- Updated dependencies [3f4ef10]
  - @tinycloud/sdk-services@3.21.0

## 0.4.10

### Patch Changes

- Updated dependencies [fc157ea]
- Updated dependencies [c518f6d]
  - @tinycloud/sdk-services@3.20.0

## 0.4.9

### Patch Changes

- Updated dependencies [77c3305]
  - @tinycloud/sdk-services@3.19.2

## 0.4.8

### Patch Changes

- Updated dependencies [a3ec199]
  - @tinycloud/sdk-services@3.15.0

## 0.4.7-beta.6

### Patch Changes

- Updated dependencies [f2ce056]
  - @tinycloud/sdk-services@3.14.0-beta.20

## 0.4.7-beta.5

### Patch Changes

- @tinycloud/sdk-services@3.14.0-beta.19

## 0.4.7-beta.4

### Patch Changes

- Updated dependencies [532d5eb]
  - @tinycloud/sdk-services@3.14.0-beta.18

## 0.4.7-beta.3

### Patch Changes

- Updated dependencies [52f7d4c]
  - @tinycloud/sdk-services@3.14.0-beta.17

## 0.4.7-beta.2

### Patch Changes

- Updated dependencies [171a7b3]
  - @tinycloud/sdk-services@3.14.0-beta.15

## 0.4.7-beta.1

### Patch Changes

- 979145a: A replica reads a revoked grant from the node's JSON refusal (`{"code": "delegation_revoked", "error": "delegation-revoked: <cid>"}`, sent by nodes 1.25.17 and later) as well as from the plain-text refusal of earlier nodes. A sync or a read under a revoked grant raises `GRANT_REVOKED`, and the replica clears its local copy. `KVService.changes` reports the JSON refusal as `AUTH_DELEGATION_REVOKED` or `AUTH_DELEGATION_ANCESTOR_REVOKED`. Only the whole envelope is opened: a body whose code is not a revocation code, or whose `error` is not exactly the node's revocation text, is `GRANT_UNAUTHORIZED` (replica) or `AUTH_UNAUTHORIZED` (`KVService`).

  Details: TC-3947

- Updated dependencies [979145a]
  - @tinycloud/sdk-services@3.14.0-beta.14

## 0.4.7-beta.0

### Patch Changes

- @tinycloud/sdk-services@3.14.0-beta.5

## 0.4.6

### Patch Changes

- Updated dependencies [0490f71]
- Updated dependencies [400cf7f]
- Updated dependencies [7399b14]
  - @tinycloud/sdk-services@3.13.0

## 0.4.6-beta.2

### Patch Changes

- Updated dependencies [7399b14]
  - @tinycloud/sdk-services@3.13.0-beta.8

## 0.4.6-beta.1

### Patch Changes

- Updated dependencies [0490f71]
  - @tinycloud/sdk-services@3.13.0-beta.6

## 0.4.6-beta.0

### Patch Changes

- Updated dependencies [400cf7f]
  - @tinycloud/sdk-services@3.13.0-beta.3

## 0.4.5

### Patch Changes

- ccf3347: Refuse live routing when storage settings cannot be reached and none are saved on the device, instead of selecting a configured or default server. Preserve first-time onboarding after a reachable, genuine no-entry response and the existing verified-cache fallback strictly younger than one hour. Keep the registry-unavailable error code and provide a value-free explanation for the cold-device refusal.

  Compatibility: applications that previously continued on a default server during a cold outage must retry after storage settings are reachable. Offline session inspection remains local-only; this change does not add network access to restore or relax server-side verification.

  Preserve typed routing failures through vault deletion and listing instead of reporting missing keys or generic storage errors. Secret get, put, delete and list now share the value-free `REGISTRY_UNAVAILABLE` CLI projection for unreachable storage settings, including the cold-device explanation; genuine HTTP authorization refusals, missing keys and other storage failures retain their existing classification.

  Restore validated local replicas from the persisted session and host hints, retaining the existing capability check. Actual network operations still use current storage settings, including the cold-device refusal.

  Classify the explicit no-saved-settings refusal as offline for replica synchronization, after HTTP and authority denials. Complete local reads retain consent, installed-grant and committed-write checks; unverifiable settings and revocation signals still prevent stale local delivery.

  Details: TC-2481

- b32f52e: Routing now reads a verified, owner-signed copy of each owner's registry record and refreshes it before each decision. A device with no saved settings no longer falls back to a default host when the registry is unreachable; it refuses with `RegistryUnavailableError`.

  Details of the change:

  Persist exact owner-signed v2 registry responses with separate fetch metadata, verify every cached read, and replace signed bytes only with strictly higher sequences. Every owner routing decision awaits a bounded refresh; overlapping requests coalesce, while subsequent decisions refresh again. Successful equal-sequence checks may renew fetch time without replacing signed bytes. Node and browser SDKs accept matching cache adapters; browser updates and deletion serialize across tabs.

  The CLI and canonical Operations runtime share an owner-only, readable profile cache and atomic profile-store updates. Add read-only `tc registry show [did]` for owner, sequence, fetch age, full space placement, modes, hostnames and encryption destination, without sign-in, grant activation or network access.

  Verified restored entries establish independent sequence history before direct refresh. Each caller enforces its own captured and current sequence history when joining an in-flight refresh, including registered results shared through a cache with independent sequence adapters. Profile registry transactions serialize within an already-held profile lock, and browser sequence maxima merge under one storage-key Web Lock across owners and tabs. Persistent browser sequence writes require Web Locks; callers without it must supply a transactional sequence adapter. Ordinary accepted-sequence writes retain best-effort semantics. Non-replicating session hydration performs local canonical verification without routing I/O; later live operations still refresh routing. Verified wallet-owner background prefetch starts at the live routing boundary independently of the requested resource owner, while real held-grant activation derives additional owners from verified signed permissions. Explicitly enabled replication retains preflight.

  Changed behavior: warm fallback requires a canonically verified cached entry strictly younger than one hour and a transport error, timeout or HTTP 502/503/504. HTTP 500 and every other status refuse warm fallback. Authoritative HTTP4xx and fresh signed results without the required route invalidate cached settings while preserving known-owner evidence. Custom adapters now require `getRevision`, `update` callbacks receiving the locked revision, and atomic `delete(ownerKey, expectedRevision?, maximumSequence?)` guard semantics; wrappers must forward these arguments. A cold device (no saved settings for the owner) no longer falls back to a configured or default host on HTTP 5xx, a transport error or a timeout: live routing is refused with `RegistryUnavailableError` (see the cold-device refusal entry). Actual route selection invokes `onRegistryFallback(reason, code?)` with `using_default_node` or `using_cached_settings`, or logs the corresponding value-free SDK warning; background lookups alone do not warn. Node-side registry admission is unchanged.

  Single-host worker contexts no longer import unused resource-routing construction or transport-error constructors. Structured routing errors retain their stable codes, dependency messages, causes and partial-write/host metadata, including existing HTTP status and reason fields so authoritative refusals never become network fallbacks.

  Equal-sequence refreshes renew fetch time only when the verified canonical signed payload is unchanged. Conflicting equal-sequence payloads refuse and invalidate cached routing while retaining known-owner sequence history; unchanged payloads preserve exact cached response bytes even when response formatting differs.

  Durable per-owner invalidation revisions fence older in-flight results across adapter instances and reloads. Deletion atomically stores a metadata-only tombstone in the same cache value/file, advances even when empty, and never changes signed sequence history. Positive revisions retain known-owner evidence without a sequence adapter. Revision or signed-sequence guard mismatches refuse without deleting newer state; updates cannot reset the counter. Existing live entries without revision remain valid revision zero.

  Metadata-only tombstones require a positive invalidation revision; revision-zero tombstones refuse as corrupt state. Legacy live entries without revision remain valid revision zero.

  Current-runtime invalidation attempts retain their local fence across overlapping lookups independently of persisted revision writes. Only a successful online lookup started after the latest attempt may recover that local state.

  Preserve covered offline replica reads when the data node is unreachable, while registry and identity refusals remain fail-closed.

  Registry v2 and v1 lookups bypass the browser HTTP cache so browser-cached HTTP 200 responses cannot count as new online freshness checks. The separate signed-response cache retains its existing outage age limit.

  Non-replicating restore installs host hints with the replacement session graph for subsequent public delegation preparation. Request-bound imports capture signed transport once, inspect it locally, stage additional-grant rows, and check signed expiry after the store write before live activation. Completion rechecks the stored request, session, host, requested scope and signed expiry. Unsuccessful completion restores prior additional-grant rows or reports the local persistence error; network activation remains a separate operation.

  Changed behavior: request-bound imports hold the profile lock through staging and live activation, so cooperating profile writers wait within the existing profile-lock wait/timeout bounds instead of running alongside activation.

  Independent profile lock acquisitions use their own directory pin when inheriting a completed acquisition's pin; borrowed live lexical scopes retain their original binding.

  Details: TC-2481

- Updated dependencies [1c9206b]
- Updated dependencies [18288bf]
- Updated dependencies [f859fb3]
- Updated dependencies [ccf3347]
- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
- Updated dependencies [593f051]
- Updated dependencies [c070c4b]
- Updated dependencies [0080686]
- Updated dependencies [b00ad0b]
  - @tinycloud/sdk-services@3.12.0

## 0.4.5-beta.11

### Patch Changes

- @tinycloud/sdk-services@3.12.0-beta.37

## 0.4.5-beta.10

### Patch Changes

- @tinycloud/sdk-services@3.12.0-beta.34

## 0.4.5-beta.9

### Patch Changes

- Updated dependencies [b00ad0b]
  - @tinycloud/sdk-services@3.12.0-beta.33

## 0.4.5-beta.8

### Patch Changes

- Updated dependencies [0080686]
  - @tinycloud/sdk-services@3.12.0-beta.28

## 0.4.5-beta.7

### Patch Changes

- @tinycloud/sdk-services@3.12.0-beta.27

## 0.4.5-beta.6

### Patch Changes

- Updated dependencies [1c9206b]
  - @tinycloud/sdk-services@3.12.0-beta.20

## 0.4.5-beta.5

### Patch Changes

- Updated dependencies [f859fb3]
  - @tinycloud/sdk-services@3.12.0-beta.16

## 0.4.5-beta.4

### Patch Changes

- Updated dependencies [593f051]
  - @tinycloud/sdk-services@3.12.0-beta.10

## 0.4.5-beta.3

### Patch Changes

- Updated dependencies [c070c4b]
  - @tinycloud/sdk-services@3.12.0-beta.8

## 0.4.5-beta.2

### Patch Changes

- Updated dependencies [18288bf]
  - @tinycloud/sdk-services@3.12.0-beta.7

## 0.4.5-beta.1

### Patch Changes

- ccf3347: Refuse live routing when storage settings cannot be reached and none are saved on the device, instead of selecting a configured or default server. Preserve first-time onboarding after a reachable, genuine no-entry response and the existing verified-cache fallback strictly younger than one hour. Keep the registry-unavailable error code and provide a value-free explanation for the cold-device refusal.

  Compatibility: applications that previously continued on a default server during a cold outage must retry after storage settings are reachable. Offline session inspection remains local-only; this change does not add network access to restore or relax server-side verification.

  Preserve typed routing failures through vault deletion and listing instead of reporting missing keys or generic storage errors. Secret get, put, delete and list now share the value-free `REGISTRY_UNAVAILABLE` CLI projection for unreachable storage settings, including the cold-device explanation; genuine HTTP authorization refusals, missing keys and other storage failures retain their existing classification.

  Restore validated local replicas from the persisted session and host hints, retaining the existing capability check. Actual network operations still use current storage settings, including the cold-device refusal.

  Classify the explicit no-saved-settings refusal as offline for replica synchronization, after HTTP and authority denials. Complete local reads retain consent, installed-grant and committed-write checks; unverifiable settings and revocation signals still prevent stale local delivery.

  Details: TC-2481

- Updated dependencies [ccf3347]
  - @tinycloud/sdk-services@3.12.0-beta.4

## 0.4.5-beta.0

### Patch Changes

- b32f52e: Persist exact owner-signed v2 registry responses with separate fetch metadata, verify every cached read, and replace signed bytes only with strictly higher sequences. Every owner routing decision awaits a bounded refresh; overlapping requests coalesce, while subsequent decisions refresh again. Successful equal-sequence checks may renew fetch time without replacing signed bytes. Node and browser SDKs accept matching cache adapters; browser updates and deletion serialize across tabs.

  The CLI and canonical Operations runtime share an owner-only, readable profile cache and atomic profile-store updates. Add read-only `tc registry show [did]` for owner, sequence, fetch age, full space placement, modes, hostnames and encryption destination, without sign-in, grant activation or network access.

  Verified restored entries establish independent sequence history before direct refresh. Each caller enforces its own captured and current sequence history when joining an in-flight refresh, including registered results shared through a cache with independent sequence adapters. Profile registry transactions serialize within an already-held profile lock, and browser sequence maxima merge under one storage-key Web Lock across owners and tabs. Persistent browser sequence writes require Web Locks; callers without it must supply a transactional sequence adapter. Ordinary accepted-sequence writes retain best-effort semantics. Non-replicating session hydration performs local canonical verification without routing I/O; later live operations still refresh routing. Verified wallet-owner background prefetch starts at the live routing boundary independently of the requested resource owner, while real held-grant activation derives additional owners from verified signed permissions. Explicitly enabled replication retains preflight.

  Changed behavior: warm fallback requires a canonically verified cached entry strictly younger than one hour and a transport error, timeout or HTTP 502/503/504. HTTP 500 and every other status refuse warm fallback. Authoritative HTTP4xx and fresh signed results without the required route invalidate cached settings while preserving known-owner evidence. Custom adapters now require `getRevision`, `update` callbacks receiving the locked revision, and atomic `delete(ownerKey, expectedRevision?, maximumSequence?)` guard semantics; wrappers must forward these arguments. Cold unknown-owner HTTP5xx, transport errors and timeouts retain configured/default-host compatibility. Actual route selection invokes `onRegistryFallback(reason, code?)` with `using_default_node` or `using_cached_settings`, or logs the corresponding value-free SDK warning; background lookups alone do not warn. Node-side registry admission is unchanged.

  Single-host worker contexts no longer import unused resource-routing construction or transport-error constructors. Structured routing errors retain their stable codes, dependency messages, causes and partial-write/host metadata, including existing HTTP status and reason fields so authoritative refusals never become network fallbacks.

  Equal-sequence refreshes renew fetch time only when the verified canonical signed payload is unchanged. Conflicting equal-sequence payloads refuse and invalidate cached routing while retaining known-owner sequence history; unchanged payloads preserve exact cached response bytes even when response formatting differs.

  Durable per-owner invalidation revisions fence older in-flight results across adapter instances and reloads. Deletion atomically stores a metadata-only tombstone in the same cache value/file, advances even when empty, and never changes signed sequence history. Positive revisions retain known-owner evidence without a sequence adapter. Revision or signed-sequence guard mismatches refuse without deleting newer state; updates cannot reset the counter. Existing live entries without revision remain valid revision zero.

  Metadata-only tombstones require a positive invalidation revision; revision-zero tombstones refuse as corrupt state. Legacy live entries without revision remain valid revision zero.

  Current-runtime invalidation attempts retain their local fence across overlapping lookups independently of persisted revision writes. Only a successful online lookup started after the latest attempt may recover that local state.

  Preserve covered offline replica reads when the data node is unreachable, while registry and identity refusals remain fail-closed.

  Registry v2 and v1 lookups bypass the browser HTTP cache so browser-cached HTTP 200 responses cannot count as new online freshness checks. The separate signed-response cache retains its existing outage age limit.

  Non-replicating restore installs host hints with the replacement session graph for subsequent public delegation preparation. Request-bound imports capture signed transport once, inspect it locally, stage additional-grant rows, and check signed expiry after the store write before live activation. Completion rechecks the stored request, session, host, requested scope and signed expiry. Unsuccessful completion restores prior additional-grant rows or reports the local persistence error; network activation remains a separate operation.

  Changed behavior: request-bound imports hold the profile lock through staging and live activation, so cooperating profile writers wait within the existing profile-lock wait/timeout bounds instead of running alongside activation.

  Independent profile lock acquisitions use their own directory pin when inheriting a completed acquisition's pin; borrowed live lexical scopes retain their original binding.

  Details: TC-2481

- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
  - @tinycloud/sdk-services@3.12.0-beta.3

## 0.4.4

### Patch Changes

- Updated dependencies [dc48089]
  - @tinycloud/sdk-services@3.11.0

## 0.4.4-beta.0

### Patch Changes

- Updated dependencies [dc48089]
  - @tinycloud/sdk-services@3.11.0-beta.2

## 0.4.3

### Patch Changes

- 81fe64e: Move the sdk-services pin to the version published with this release (3.8.3) so installs get one copy.

  Details: TC-2263
  - @tinycloud/sdk-services@3.8.3

## 0.4.3-beta.0

### Patch Changes

- 81fe64e: Move the sdk-services pin to the version published with this release (3.8.3) so installs get one copy.

  Details: TC-2263

## 0.4.2

### Patch Changes

- 29fd1f9: Re-pin `@tinycloud/sdk-services` to 3.8.2, the version published in this release (a linked-group bump of identical code), so installs get one copy.

  Details: TC-2263
  - @tinycloud/sdk-services@3.8.2

## 0.4.2-beta.0

### Patch Changes

- 29fd1f9: Re-pin `@tinycloud/sdk-services` to 3.8.2, the version published in this release (a linked-group bump of identical code), so installs get one copy.

  Details: TC-2263

## 0.4.1

### Patch Changes

- a04807f: Move the sdk-services pin to the version published with this release so installs get one copy.

  Details: TC-2263
  - @tinycloud/sdk-services@3.8.1

## 0.4.1-beta.0

### Patch Changes

- a04807f: Move the sdk-services pin to the version published with this release so installs get one copy.

  Details: TC-2263

## 0.4.0

### Minor Changes

- 92e4bd0: Replication accepts contentFetch "lazy", which syncs entry names without downloading values; reads of values not held go to the network.

  Details: TC-2096

- 4a19c47: Signing out erases the local copy before `signOut()` resolves: the browser replica database is deleted under the origin gate lock after the deny commit, and the same erase runs when a different account signs in on a live session. The deny floor and logout marker in `localStorage` are kept.

  If the delete is blocked or the deny kept the keys (`marker`, `unguarded`), the erase is retried three times in total (150 ms, then 450 ms apart), the logout marker makes the next load finish it, and `signOut()` still resolves for `marker`. `unguarded` still rejects, now with `code: "REPLICA_PURGE_FAILED"` unless the erase completed. After the retries `replica.purge.failed` fires (`TinyCloudWeb.on` / `TinyCloudNode.on`) with `trigger`, a typed `reason` and `retryNow`.

  `tcw.replication.purgeLocalCopy()` runs the erase on demand and returns `{ ok: true }` or `{ ok: false, retryNow }`; it never touches a live session. New exported types: `ReplicaPurgeFailedEvent`, `ReplicaPurgeLocalCopyResult`, `ReplicaPurgeTrigger`, `ReplicaLocalEraseOutcome`, `ReplicaPurgeError`. `ReplicaLifecycleGate` gains the optional browser method `eraseLocalCopy`.

  A restore with replication configured and no wallet provider stays gated, now with the gate reason `wallet_provider_required` instead of `gate_unavailable`. A read-only provider (silent `eth_accounts`, signing methods that throw) still restores.

  Details: TC-1888

### Patch Changes

- c6b4703: The replica retries a value it could not verify with growing gaps and gives up after five tries until the next session.

  Details: TC-2096

- Updated dependencies [92e4bd0]
- Updated dependencies [812a818]
- Updated dependencies [4a19c47]
- Updated dependencies [2789240]
- Updated dependencies [3daddbb]
- Updated dependencies [a83e55c]
  - @tinycloud/sdk-services@3.8.0

## 0.4.0-beta.6

### Patch Changes

- Updated dependencies [a83e55c]
  - @tinycloud/sdk-services@3.8.0-beta.22

## 0.4.0-beta.5

### Patch Changes

- Updated dependencies [3daddbb]
  - @tinycloud/sdk-services@3.8.0-beta.18

## 0.4.0-beta.4

### Patch Changes

- Updated dependencies [812a818]
  - @tinycloud/sdk-services@3.8.0-beta.16

## 0.4.0-beta.3

### Minor Changes

- 92e4bd0: Replication accepts contentFetch "lazy", which syncs entry names without downloading values; reads of values not held go to the network.

  Details: TC-2096

### Patch Changes

- Updated dependencies [92e4bd0]
  - @tinycloud/sdk-services@3.8.0-beta.9

## 0.4.0-beta.2

### Patch Changes

- c6b4703: The replica retries a value it could not verify with growing gaps and gives up after five tries until the next session.

  Details: TC-2096

## 0.4.0-beta.1

### Minor Changes

- 4a19c47: Signing out erases the local copy before `signOut()` resolves: the browser replica database is deleted under the origin gate lock after the deny commit, and the same erase runs when a different account signs in on a live session. The deny floor and logout marker in `localStorage` are kept.

  If the delete is blocked or the deny kept the keys (`marker`, `unguarded`), the erase is retried three times in total (150 ms, then 450 ms apart), the logout marker makes the next load finish it, and `signOut()` still resolves for `marker`. `unguarded` still rejects, now with `code: "REPLICA_PURGE_FAILED"` unless the erase completed. After the retries `replica.purge.failed` fires (`TinyCloudWeb.on` / `TinyCloudNode.on`) with `trigger`, a typed `reason` and `retryNow`.

  `tcw.replication.purgeLocalCopy()` runs the erase on demand and returns `{ ok: true }` or `{ ok: false, retryNow }`; it never touches a live session. New exported types: `ReplicaPurgeFailedEvent`, `ReplicaPurgeLocalCopyResult`, `ReplicaPurgeTrigger`, `ReplicaLocalEraseOutcome`, `ReplicaPurgeError`. `ReplicaLifecycleGate` gains the optional browser method `eraseLocalCopy`.

  A restore with replication configured and no wallet provider stays gated, now with the gate reason `wallet_provider_required` instead of `gate_unavailable`. A read-only provider (silent `eth_accounts`, signing methods that throw) still restores.

  Details: TC-1888

### Patch Changes

- Updated dependencies [4a19c47]
  - @tinycloud/sdk-services@3.8.0-beta.2

## 0.3.5-beta.0

### Patch Changes

- Updated dependencies [2789240]
  - @tinycloud/sdk-services@3.8.0-beta.1

## 0.3.4

### Patch Changes

- 14c685e: The replica package depends on the current @tinycloud/sdk-services release.

  Details: TC-2014

- Updated dependencies [c142537]
- Updated dependencies [4c3d073]
- Updated dependencies [279c8e9]
- Updated dependencies [147bb78]
  - @tinycloud/sdk-services@3.7.0

## 0.3.4-beta.3

### Patch Changes

- Updated dependencies [c142537]
- Updated dependencies [4c3d073]
  - @tinycloud/sdk-services@3.7.0-beta.4

## 0.3.4-beta.2

### Patch Changes

- Updated dependencies [279c8e9]
  - @tinycloud/sdk-services@3.7.0-beta.3

## 0.3.4-beta.1

### Patch Changes

- Updated dependencies [147bb78]
  - @tinycloud/sdk-services@3.7.0-beta.2

## 0.3.4-beta.0

### Patch Changes

- 14c685e: The replica package depends on the current @tinycloud/sdk-services release.

  Details: TC-2014

## 0.3.3

### Patch Changes

- dc61583: The replica workers import only the sdk-services modules they use, so the kv-storage and replica worker bundles no longer include the SQL, DuckDB, vault, and hooks services. Adds a `./context` subpath export to `@tinycloud/sdk-services`.

  Details: TC-1827

- Updated dependencies [82cbd43]
- Updated dependencies [dc61583]
  - @tinycloud/sdk-services@3.6.0

## 0.3.3-beta.1

### Patch Changes

- Updated dependencies [82cbd43]
  - @tinycloud/sdk-services@3.6.0-beta.3

## 0.3.3-beta.0

### Patch Changes

- dc61583: The replica workers import only the sdk-services modules they use, so the kv-storage and replica worker bundles no longer include the SQL, DuckDB, vault, and hooks services. Adds a `./context` subpath export to `@tinycloud/sdk-services`.

  Details: TC-1827

- Updated dependencies [dc61583]
  - @tinycloud/sdk-services@3.6.0-beta.2

## 0.3.2

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/sdk-services@3.5.0

## 0.3.2-beta.0

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/sdk-services@3.5.0-beta.0

## 0.3.1

### Patch Changes

- 6139879: Depend on `@tinycloud/sdk-services` 3.3.1. The 3.3.1 stable release left replica pinned to 3.3.0, so installs of replica pulled a second copy of sdk-services and the kv-storage worker bundled that older copy.

  Details: TC-1789
  - @tinycloud/sdk-services@3.3.2

## 0.3.1-beta.0

### Patch Changes

- 6139879: Depend on `@tinycloud/sdk-services` 3.3.1. The 3.3.1 stable release left replica pinned to 3.3.0, so installs of replica pulled a second copy of sdk-services and the kv-storage worker bundled that older copy.

## 0.3.0

### Minor Changes

- 0c4c6b2: `ProfileReplicaPurge.deny` with `{ deferErase: true }` now accepts only `reason: "sign_out"` and returns `ProfileReplicaDeferredDenyOutcome`, whose committed `denied` always carries `resumeToken`. `ReplicaEraseReport.deferred: true` marks a pass held by a deferred denial, so `remaining: 0` there is not completion. node-sdk exports the full contract `ProfileReplicaPurge`, requires the displayed `approval` in `prepareLogoutPending`, and reports `purgePending` from inspected status while a deferred denial or any intent remains.

  A v1 logout marker records the epoch its denial actually committed (`deniedEpoch`) in the same locked section as the deny, and every later check compares with it. A sign-out interrupted between its deny floor and gate writes is completed by the next `auth logout` (`@tinycloud/replica/profile-gate` adds `readLogoutGate`, `advanceInactiveGate` and `REPLICA_DENY_FLOOR_FILE`); reads report "a previous sign-out was interrupted; re-running `tc auth logout` completes it". A restored older gate under a recorded denial refuses with the `tc profile delete` route.

  `auth logout` by an account other than the one whose replicas the profile holds writes no marker and leaves that account's gate, floor and replicas untouched: it signs out, removes its own session and key, and erases the profile's legacy `replicas/` mirror (replayed at startup after a crash). `--revoke` there revokes only grants on the signed-in account's spaces.

  When startup recovery refuses a pending logout because a credential file is unreadable, the message now names that file (`session.json` or `profile.json`).

  CLI-bound storage and purge name the CLI's `replication/events.jsonl` and `events.jsonl.1` diagnostics logs (`diagnosticFiles`). With a readable gate, those exact names count as known only while they are regular files, so a fully synced profile signs out without `--discard-local-changes`; a symlink there stays unknown.

### Patch Changes

- 38980b0: Stamp replica sessions only from a fully verified owner SIWE with finite signed expiry and exact-space KV get+sync authority; missing proof refuses only the replica, not network sign-in. Restore validates the persisted stamp without repairing it. Browser IndexedDB sign-in, restore, and sign-out use its lifecycle without a Node profile directory; sign-out denies the gate and shreds replica keys. Replication-disabled sign-in does not inspect replica SIWE metadata.

  Node exports `createProfileReplicaPurge({ profileDir, guard })` for profile-locked CLI cleanup. A failed online revoke can durably deny local reads with `deny({ reason: "sign_out", principal }, { deferErase: true })` while retaining the network session, key, and replica files. The returned epoch/principal token resumes erasure after remote success; recovery leaves deferred files untouched and retries ordinary erasure after resume. `TinyCloudNode.signOut()` awaits durable denial before registry cleanup.
  `logoutPrincipalDigest(principal)` exposes the owner binding stored as a logout marker's `principalDigest` (advisory; not authority), so callers can check a marker against the current session before recovery.
  Node denial reads the gate snapshot and hashes the principal under the same profile lock as `denyGate`; partition and pending intents use that snapshot's salt. A gate established while denial waits for the lock is included rather than producing an empty-salt intent inventory.
  `ProfileReplica*` facade types now come from `@tinycloud/sdk-services/kv/replication`; Node SDK retains the runtime factory and marker exports without duplicate type declarations or aliases.
  Node direct sign-out and account-switch denial emits one `replication.lifecycle` event after a committed `denied`, `database_deleted`, or `marker_set` outcome to both `replication.onEvent` and the leaving service context. Stale and unguarded outcomes cannot claim a committed denial; the event carries no raw principal or space.

  CLI logout uses a profile-locked, fsynced opaque `replica-logout-pending.json` marker before deleting either `session.json` or `key.json`. CLI-bound replica reads, pending writes, restores, and already-open handles refuse while it exists. Startup recovery verifies the marker's gate incarnation/epoch/principal hash, commits full purge intents or resumes a deferred denial, removes and fsyncs both credentials, then removes the marker before retrying erase. Generic SQLite storage does not infer CLI session files; CLI callers opt in with `logoutPendingFile`. A successful remote revoke follows this same credential-shredding path; failed revoke keeps its deferred gate and credentials for retry. `recoverLogoutPending().remaining` counts durable intents only; `failed` or the marker indicates incomplete logout even when that count is zero. If writing the marker fails, an ordinary gate denial can still fence replica reads but cannot by itself recover a crash before credential unlink.
  For an active v1 plain logout, recovery commits the full generation-fenced denial and opaque intent inventory under the profile lock before calling `clearCredentials`. A denied gate write leaves the marker, both credentials, and replica files intact for retry. After a BUSY plain cleanup, reapproval recognizes that marker's same incarnation and next denied epoch with a null `deferredPrincipalHash`; the existing deferred-owner path remains intact. Remote-pending, successor, and stale markers remain fenced.

  `recoverLogoutPending` requires an idempotent `eraseLegacyReplicas` callback for the CLI's separate `<profile>/replicas` root. It runs only after the gate's full intent/generation commit, while the marker still blocks reads; the facade verifies the legacy root is gone and fsyncs the profile before clearing the marker. Failure or interruption retains the marker for retry. The callback must never delete S3's `<profile>/replication` root.
  On retry after a busy legacy SQLite lease, only source-created `replica.db-wal`, `replica.db-shm`, and `replica.db-journal` sidecars may be regenerated. Recovery still requires the originally approved database and replica directory identities; a path approved as unknown never acquires the known-sidecar exception.

  An inactive gate also gets an epoch-bound logout marker while opaque intents or legacy replicas remain. Recovery retains it until legacy-only cleanup completes; a successor gate cannot replay the old marker.

  An already-deferred v1 gate cannot mint a missing pre-denial logout marker or authorize remote revoke from its later denied epoch. Explicitly approved corrupt gates use a v2 orphan marker: after that marker is durable, the still-corrupt gate file is removed and fsynced before remote work; remote completion still requires the gate to be absent. Because that marker has no original gate-file identity, a later retry or reapproval never unlinks an unreadable gate; it fails closed with the marker and any not-yet-erased credentials or replica files intact until the gate is absent. Orphan recovery also refuses a newly corrupt or valid replacement gate before credential cleanup and again before marker removal; failures retain the marker for retry. Failed initial removal retains the marker and credentials.

  When the CLI profile's gate is missing or corrupt, scoped intents cannot be reconstructed. `prepareLogoutPending({ principal, discardLocalChanges? })` instead writes a distinct opaque orphan-profile marker before credential unlink. Without explicit `discardLocalChanges`, unsynced `pending.json` records, an unrecognized flag-owned layout, an unknown legacy child or SQLite schema, or a corrupt/unreadable gate refuse with sync-first/`--discard-local-changes` guidance. Recovery under the profile lock shreds and fsyncs both credentials, wipes only validated real `<profile>/replication` and `<profile>/replicas` roots, confirms absence and fsyncs the profile, then removes the marker. Root deletion failure leaves the marker; neither scoped intents nor a replacement gate are fabricated. CLI sign-in must check the marker before persisting a new session.

  The orphan wipe accepts the CLI lock's exact Linux `/proc/self/fd/<n>` directory pin as well as a real profile directory. It validates each replica root against that pinned directory, refuses arbitrary profile symlinks and closed pins even when roots are absent, and never redirects a wipe to a replacement profile-name symlink. With a missing gate, only a validated identity record plus an inspected empty `pending.json` and no other identity children prove a flag-owned partition has no unsynced writes; a missing index, replica files, device key, or unknown child format requires explicit discard.

  `TinyCloudNode.replicaStamp` exposes a defensive copy of the active verified stamp after sign-in or validated restore; sign-out clears it. `TinyCloudNode.signInWithOpenKey(authorizeFn, options?)` prepares the original SIWE before OpenKey approval and verifies the signed result through the existing authorization flow before committing the network session and replica stamp. The callback receives the SDK-prepared `verificationMethod` for local session-DID handoff, not as an OpenKey wire field. Optional `retryResult(error, originalRequest, attempt)` retries rejected callback transport or signed results against that same SIWE and key without retrying network activation.

  Prefix-scoped, uncaveated signed KV get+sync authority now anchors replica consent as well as root authority. Node SQLite reads pair rows with a fence captured before their SQLite snapshot. A CID's original grant installation time survives targeted partition purge; an expired effective grant refuses synchronization before transport and refuses a page that expires before commit.

- 7578ee6: SQLite replica grant installs and recomputes keep each grant's stored consent deadline and anchor from ever moving later. A compact session reopen with no owner anchor falls back to the first-install anchor, which could otherwise raise the deadline by up to the grant TTL and keep serving local reads past the owner's consent deadline.
- 94566db: Add `@tinycloud/replica/kv-storage`: `indexedDbReplicaStorage()`, the browser `ReplicaGatedStorage` for read-through replication. All replicas live in one IndexedDB database per origin (`tinycloud-replica-kv`) and are synced by a dedicated worker (`kv-storage.worker.js`) that runs the existing engine. Reads carry `LocalReadMeta`; grants report CID, parent, state, expiry and `unconstrained`, and caveated get/sync grants are refused; `sync({ signal })` cancels in the worker and commits nothing past the last complete page; `syncStartEpoch` is persisted with the sync's completion only after pages, repairs and GC; injected and stored devices get separate partitions and `purge` covers both without opening; pending writes are durable and serialised across tabs; other tabs' commits reach `onPeerCommit`. Test-only fault seams are in `@tinycloud/replica/kv-storage/testing`. The `openReplica` API (`@tinycloud/replica/browser`) and its per-replica databases are unchanged.

  Policy-only expiry returns `GRANT_EXPIRED` without deleting the account keys; only the fixed durable gate deadline returns `CONSENT_EXPIRED` and triggers key shredding.

- 94566db: Expose a post-commit browser consent-expiry subscription for bound replication controllers. Recover expired origin keys before a direct replica open so a browser closed at the deadline cannot serve local data on return. Keep the web bundle replica-free by importing grant TTL policy from the narrow policy entry.
- 86815bd: The Node profile gate keeps a durable deny floor (`replica-deny-floor.json`) beside `replica-gate.json`. After a sign-out, a missing gate file is no longer silently recreated, and a gate behind the floor fails closed with `gate_unavailable`.
- 2d491f0: Guard the published tarball: a pack check (`scripts/check-pack-exports.ts`, run in CI) fails when any `exports` target (`types`, `import`, `require`) is missing from `npm pack`. 0.2.3 shipped without `dist/browser.d.ts`, leaving `@tinycloud/replica/browser` untyped; the current build already emits it, and this check keeps that from regressing.
- 94566db: Add profile and browser replica lifecycle gates with strict persisted-stamp validation, origin-wide denial tombstones, mandatory serialization, private browser HMAC/account keys, and seven-day consent crypto-shredding. Browser denial records opaque purge intents, erases device/install anchors and their reserved quota usage, and preserves the deny floor through database deletion and v1 migration. Node gate mutations require a caller-supplied profile lock; denial advances pending-write generations with intents in one durable gate-file update. A refused replica stamp no longer rejects a valid network sign-in or restore; replication remains gated.

  Node deferred sign-out records complete opaque purge intents and pending generations with an `eraseDeferred` gate marker in the same atomic profile-file rewrite. Ordinary recovery does not erase deferred files; a profile-locked epoch/principal token clears the marker before idempotent replay. A successor account cannot reuse the token.

  The signed WASM SIWE generator preserves millisecond `Issued At` precision. Post-deny establishment requires that timestamp to be strictly later than `deniedAt`; externally generated second-precision SIWE can be refused within the same second and needs a newly signed SIWE after the next second.

  Browser startup recovery passes its abort signal to the origin Web Lock request. Aborting while queued reports unfinished recovery without changing the gate or encryption keys, allowing network sessions to continue with local replication gated.

- 86815bd: The kv-storage worker reports a start-up failure (for example WebAssembly blocked by a CSP) to the main thread, so replica calls fail at once and reads fall back to the network instead of timing out.
- 5827d70: Share a verified writable SQLite handle across concurrent controllers for the same replica directory until the last controller closes. A changed database inode is refused while a controller remains open; independent processes continue to open the replica normally.
- baca422: Pin profile and replica directories before SQLite opens during reset and sync, and for local report reads and logout cleanup. Reject whole-profile aliases, symlinked replica roots, entries, database files and persisted report descendants, changed SQLite identities, and expired profile descriptors before access. Gate legacy replica reads on pending logout, including aliases and in-flight reads. Resume cleanup of verified empty legacy replica directories after an interrupted purge without deleting unknown files.

  `@tinycloud/operations` resolves user-owned symlinked TinyCloud home directories to a pinned real directory while refusing aliases inside a profile; profile JSON reads verify leaf identity. `@tinycloud/replica` creates SQLite database files exclusively for concurrent openers and checks their identity before migration; on macOS and Windows, replica removal checks each known file and directory before nonrecursive deletion and stops on a changed or unknown entry.

  Breaking change (beta feature): `tc replica report` now reads persisted events and identity partitions without starting a replication runtime. `--purge` and `--clear-pending` refuse with exit 2 `REPORT_READ_ONLY`. Use `tc replica reset --replica <name> --purge` only as a partial alternative for named local replicas. Flag-owned purge and pending clearing have no equivalent yet; TC-1309 tracks safe replacement commands.

- 8c95ddd: Add the Chromium browser acceptance harness for read-through replication: `TinyCloudWeb` with the real IndexedDB adapter against the pinned node, covering sign-in, replica and network reads, offline fallback, sign-out and deny failure paths, account switch, two-tab behaviour and the flag-off byte-identical check. CI runs it with `TC858_ACCEPTANCE_STRICT=1`, which fails on any todo or skip.
- e99a127: Replication: enforce `maxBytes` on node/CLI replica storage. A page is admitted inside the guarded commit, before any write; when the profile's stored content plus the page's new blob bytes would exceed the budget, the page is refused with `STORAGE_BUDGET` and nothing is committed. Admission charges a page its net bytes (replaced or deleted content is credited) against the content actually on disk, and orphaned blobs are collected inside the same hold so on-disk content stays within the budget. `maxBytes` bounds the committed replica content (blob bytes); during a page commit the previous blobs of replaced entries remain until the commit completes, so on-disk bytes can transiently reach cap + bytes replaced by the page; the database file, WAL, rows and the pending store are not counted. Orphaned blobs left by a crash are collected on open, under the profile guard. Without `maxBytes`, storage behaves as before.
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [9891ed9]
- Updated dependencies [87a137e]
- Updated dependencies [370a8e4]
- Updated dependencies [ef49c14]
- Updated dependencies [90bc0ae]
- Updated dependencies [0c4c6b2]
- Updated dependencies [2292db7]
  - @tinycloud/sdk-services@3.3.0

## 0.3.0-beta.11

### Patch Changes

- Updated dependencies [ef49c14]
  - @tinycloud/sdk-services@3.3.0-beta.39

## 0.3.0-beta.10

### Patch Changes

- 2d491f0: Guard the published tarball: a pack check (`scripts/check-pack-exports.ts`, run in CI) fails when any `exports` target (`types`, `import`, `require`) is missing from `npm pack`. 0.2.3 shipped without `dist/browser.d.ts`, leaving `@tinycloud/replica/browser` untyped; the current build already emits it, and this check keeps that from regressing.

## 0.3.0-beta.9

### Patch Changes

- 8c95ddd: Add the Chromium browser acceptance harness for read-through replication: `TinyCloudWeb` with the real IndexedDB adapter against the pinned node, covering sign-in, replica and network reads, offline fallback, sign-out and deny failure paths, account switch, two-tab behaviour and the flag-off byte-identical check. CI runs it with `TC858_ACCEPTANCE_STRICT=1`, which fails on any todo or skip.

## 0.3.0-beta.8

### Patch Changes

- e99a127: Replication: enforce `maxBytes` on node/CLI replica storage. A page is admitted inside the guarded commit, before any write; when the profile's stored content plus the page's new blob bytes would exceed the budget, the page is refused with `STORAGE_BUDGET` and nothing is committed. Admission charges a page its net bytes (replaced or deleted content is credited) against the content actually on disk, and orphaned blobs are collected inside the same hold so on-disk content stays within the budget. `maxBytes` bounds the committed replica content (blob bytes); during a page commit the previous blobs of replaced entries remain until the commit completes, so on-disk bytes can transiently reach cap + bytes replaced by the page; the database file, WAL, rows and the pending store are not counted. Orphaned blobs left by a crash are collected on open, under the profile guard. Without `maxBytes`, storage behaves as before.

## 0.3.0-beta.7

### Patch Changes

- 7578ee6: SQLite replica grant installs and recomputes keep each grant's stored consent deadline and anchor from ever moving later. A compact session reopen with no owner anchor falls back to the first-install anchor, which could otherwise raise the deadline by up to the grant TTL and keep serving local reads past the owner's consent deadline.

## 0.3.0-beta.6

### Patch Changes

- Updated dependencies [87a137e]
  - @tinycloud/sdk-services@3.3.0-beta.25

## 0.3.0-beta.5

### Patch Changes

- Updated dependencies [2292db7]
  - @tinycloud/sdk-services@3.3.0-beta.11

## 0.3.0-beta.4

### Minor Changes

- 0c4c6b2: `ProfileReplicaPurge.deny` with `{ deferErase: true }` now accepts only `reason: "sign_out"` and returns `ProfileReplicaDeferredDenyOutcome`, whose committed `denied` always carries `resumeToken`. `ReplicaEraseReport.deferred: true` marks a pass held by a deferred denial, so `remaining: 0` there is not completion. node-sdk exports the full contract `ProfileReplicaPurge`, requires the displayed `approval` in `prepareLogoutPending`, and reports `purgePending` from inspected status while a deferred denial or any intent remains.

  A v1 logout marker records the epoch its denial actually committed (`deniedEpoch`) in the same locked section as the deny, and every later check compares with it. A sign-out interrupted between its deny floor and gate writes is completed by the next `auth logout` (`@tinycloud/replica/profile-gate` adds `readLogoutGate`, `advanceInactiveGate` and `REPLICA_DENY_FLOOR_FILE`); reads report "a previous sign-out was interrupted; re-running `tc auth logout` completes it". A restored older gate under a recorded denial refuses with the `tc profile delete` route.

  `auth logout` by an account other than the one whose replicas the profile holds writes no marker and leaves that account's gate, floor and replicas untouched: it signs out, removes its own session and key, and erases the profile's legacy `replicas/` mirror (replayed at startup after a crash). `--revoke` there revokes only grants on the signed-in account's spaces.

  When startup recovery refuses a pending logout because a credential file is unreadable, the message now names that file (`session.json` or `profile.json`).

  CLI-bound storage and purge name the CLI's `replication/events.jsonl` and `events.jsonl.1` diagnostics logs (`diagnosticFiles`). With a readable gate, those exact names count as known only while they are regular files, so a fully synced profile signs out without `--discard-local-changes`; a symlink there stays unknown.

### Patch Changes

- 38980b0: Stamp replica sessions only from a fully verified owner SIWE with finite signed expiry and exact-space KV get+sync authority; missing proof refuses only the replica, not network sign-in. Restore validates the persisted stamp without repairing it. Browser IndexedDB sign-in, restore, and sign-out use its lifecycle without a Node profile directory; sign-out denies the gate and shreds replica keys. Replication-disabled sign-in does not inspect replica SIWE metadata.

  Node exports `createProfileReplicaPurge({ profileDir, guard })` for profile-locked CLI cleanup. A failed online revoke can durably deny local reads with `deny({ reason: "sign_out", principal }, { deferErase: true })` while retaining the network session, key, and replica files. The returned epoch/principal token resumes erasure after remote success; recovery leaves deferred files untouched and retries ordinary erasure after resume. `TinyCloudNode.signOut()` awaits durable denial before registry cleanup.
  `logoutPrincipalDigest(principal)` exposes the owner binding stored as a logout marker's `principalDigest` (advisory; not authority), so callers can check a marker against the current session before recovery.
  Node denial reads the gate snapshot and hashes the principal under the same profile lock as `denyGate`; partition and pending intents use that snapshot's salt. A gate established while denial waits for the lock is included rather than producing an empty-salt intent inventory.
  `ProfileReplica*` facade types now come from `@tinycloud/sdk-services/kv/replication`; Node SDK retains the runtime factory and marker exports without duplicate type declarations or aliases.
  Node direct sign-out and account-switch denial emits one `replication.lifecycle` event after a committed `denied`, `database_deleted`, or `marker_set` outcome to both `replication.onEvent` and the leaving service context. Stale and unguarded outcomes cannot claim a committed denial; the event carries no raw principal or space.

  CLI logout uses a profile-locked, fsynced opaque `replica-logout-pending.json` marker before deleting either `session.json` or `key.json`. CLI-bound replica reads, pending writes, restores, and already-open handles refuse while it exists. Startup recovery verifies the marker's gate incarnation/epoch/principal hash, commits full purge intents or resumes a deferred denial, removes and fsyncs both credentials, then removes the marker before retrying erase. Generic SQLite storage does not infer CLI session files; CLI callers opt in with `logoutPendingFile`. A successful remote revoke follows this same credential-shredding path; failed revoke keeps its deferred gate and credentials for retry. `recoverLogoutPending().remaining` counts durable intents only; `failed` or the marker indicates incomplete logout even when that count is zero. If writing the marker fails, an ordinary gate denial can still fence replica reads but cannot by itself recover a crash before credential unlink.
  For an active v1 plain logout, recovery commits the full generation-fenced denial and opaque intent inventory under the profile lock before calling `clearCredentials`. A denied gate write leaves the marker, both credentials, and replica files intact for retry. After a BUSY plain cleanup, reapproval recognizes that marker's same incarnation and next denied epoch with a null `deferredPrincipalHash`; the existing deferred-owner path remains intact. Remote-pending, successor, and stale markers remain fenced.

  `recoverLogoutPending` requires an idempotent `eraseLegacyReplicas` callback for the CLI's separate `<profile>/replicas` root. It runs only after the gate's full intent/generation commit, while the marker still blocks reads; the facade verifies the legacy root is gone and fsyncs the profile before clearing the marker. Failure or interruption retains the marker for retry. The callback must never delete S3's `<profile>/replication` root.
  On retry after a busy legacy SQLite lease, only source-created `replica.db-wal`, `replica.db-shm`, and `replica.db-journal` sidecars may be regenerated. Recovery still requires the originally approved database and replica directory identities; a path approved as unknown never acquires the known-sidecar exception.

  An inactive gate also gets an epoch-bound logout marker while opaque intents or legacy replicas remain. Recovery retains it until legacy-only cleanup completes; a successor gate cannot replay the old marker.

  An already-deferred v1 gate cannot mint a missing pre-denial logout marker or authorize remote revoke from its later denied epoch. Explicitly approved corrupt gates use a v2 orphan marker: after that marker is durable, the still-corrupt gate file is removed and fsynced before remote work; remote completion still requires the gate to be absent. Because that marker has no original gate-file identity, a later retry or reapproval never unlinks an unreadable gate; it fails closed with the marker and any not-yet-erased credentials or replica files intact until the gate is absent. Orphan recovery also refuses a newly corrupt or valid replacement gate before credential cleanup and again before marker removal; failures retain the marker for retry. Failed initial removal retains the marker and credentials.

  When the CLI profile's gate is missing or corrupt, scoped intents cannot be reconstructed. `prepareLogoutPending({ principal, discardLocalChanges? })` instead writes a distinct opaque orphan-profile marker before credential unlink. Without explicit `discardLocalChanges`, unsynced `pending.json` records, an unrecognized flag-owned layout, an unknown legacy child or SQLite schema, or a corrupt/unreadable gate refuse with sync-first/`--discard-local-changes` guidance. Recovery under the profile lock shreds and fsyncs both credentials, wipes only validated real `<profile>/replication` and `<profile>/replicas` roots, confirms absence and fsyncs the profile, then removes the marker. Root deletion failure leaves the marker; neither scoped intents nor a replacement gate are fabricated. CLI sign-in must check the marker before persisting a new session.

  The orphan wipe accepts the CLI lock's exact Linux `/proc/self/fd/<n>` directory pin as well as a real profile directory. It validates each replica root against that pinned directory, refuses arbitrary profile symlinks and closed pins even when roots are absent, and never redirects a wipe to a replacement profile-name symlink. With a missing gate, only a validated identity record plus an inspected empty `pending.json` and no other identity children prove a flag-owned partition has no unsynced writes; a missing index, replica files, device key, or unknown child format requires explicit discard.

  `TinyCloudNode.replicaStamp` exposes a defensive copy of the active verified stamp after sign-in or validated restore; sign-out clears it. `TinyCloudNode.signInWithOpenKey(authorizeFn, options?)` prepares the original SIWE before OpenKey approval and verifies the signed result through the existing authorization flow before committing the network session and replica stamp. The callback receives the SDK-prepared `verificationMethod` for local session-DID handoff, not as an OpenKey wire field. Optional `retryResult(error, originalRequest, attempt)` retries rejected callback transport or signed results against that same SIWE and key without retrying network activation.

  Prefix-scoped, uncaveated signed KV get+sync authority now anchors replica consent as well as root authority. Node SQLite reads pair rows with a fence captured before their SQLite snapshot. A CID's original grant installation time survives targeted partition purge; an expired effective grant refuses synchronization before transport and refuses a page that expires before commit.

- 94566db: Add `@tinycloud/replica/kv-storage`: `indexedDbReplicaStorage()`, the browser `ReplicaGatedStorage` for read-through replication. All replicas live in one IndexedDB database per origin (`tinycloud-replica-kv`) and are synced by a dedicated worker (`kv-storage.worker.js`) that runs the existing engine. Reads carry `LocalReadMeta`; grants report CID, parent, state, expiry and `unconstrained`, and caveated get/sync grants are refused; `sync({ signal })` cancels in the worker and commits nothing past the last complete page; `syncStartEpoch` is persisted with the sync's completion only after pages, repairs and GC; injected and stored devices get separate partitions and `purge` covers both without opening; pending writes are durable and serialised across tabs; other tabs' commits reach `onPeerCommit`. Test-only fault seams are in `@tinycloud/replica/kv-storage/testing`. The `openReplica` API (`@tinycloud/replica/browser`) and its per-replica databases are unchanged.

  Policy-only expiry returns `GRANT_EXPIRED` without deleting the account keys; only the fixed durable gate deadline returns `CONSENT_EXPIRED` and triggers key shredding.

- 94566db: Expose a post-commit browser consent-expiry subscription for bound replication controllers. Recover expired origin keys before a direct replica open so a browser closed at the deadline cannot serve local data on return. Keep the web bundle replica-free by importing grant TTL policy from the narrow policy entry.
- 86815bd: The Node profile gate keeps a durable deny floor (`replica-deny-floor.json`) beside `replica-gate.json`. After a sign-out, a missing gate file is no longer silently recreated, and a gate behind the floor fails closed with `gate_unavailable`.
- 94566db: Add profile and browser replica lifecycle gates with strict persisted-stamp validation, origin-wide denial tombstones, mandatory serialization, private browser HMAC/account keys, and seven-day consent crypto-shredding. Browser denial records opaque purge intents, erases device/install anchors and their reserved quota usage, and preserves the deny floor through database deletion and v1 migration. Node gate mutations require a caller-supplied profile lock; denial advances pending-write generations with intents in one durable gate-file update. A refused replica stamp no longer rejects a valid network sign-in or restore; replication remains gated.

  Node deferred sign-out records complete opaque purge intents and pending generations with an `eraseDeferred` gate marker in the same atomic profile-file rewrite. Ordinary recovery does not erase deferred files; a profile-locked epoch/principal token clears the marker before idempotent replay. A successor account cannot reuse the token.

  The signed WASM SIWE generator preserves millisecond `Issued At` precision. Post-deny establishment requires that timestamp to be strictly later than `deniedAt`; externally generated second-precision SIWE can be refused within the same second and needs a newly signed SIWE after the next second.

  Browser startup recovery passes its abort signal to the origin Web Lock request. Aborting while queued reports unfinished recovery without changing the gate or encryption keys, allowing network sessions to continue with local replication gated.

- 86815bd: The kv-storage worker reports a start-up failure (for example WebAssembly blocked by a CSP) to the main thread, so replica calls fail at once and reads fall back to the network instead of timing out.
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [90bc0ae]
- Updated dependencies [0c4c6b2]
  - @tinycloud/sdk-services@3.3.0-beta.7

## Unreleased

### Patch Changes

- Ship the KV storage worker and its inlined WASM under a SHA-256 content-hashed
  filename for immutable caching; retain the stable worker export for explicit
  custom-worker imports without immutable caching.
- Ratchet the content-hashed KV worker to its GitHub-measured Bun 1.3.14 /
  Rust 1.99.0 gzip size, with zero headroom and a toolchain check.

## 0.2.4-beta.3

### Patch Changes

- 5827d70: Share a verified writable SQLite handle across concurrent controllers for the same replica directory until the last controller closes. A changed database inode is refused while a controller remains open; independent processes continue to open the replica normally.

## 0.2.4-beta.2

### Patch Changes

- baca422: Pin profile and replica directories before SQLite opens during reset and sync, and for local report reads and logout cleanup. Reject whole-profile aliases, symlinked replica roots, entries, database files and persisted report descendants, changed SQLite identities, and expired profile descriptors before access. Gate legacy replica reads on pending logout, including aliases and in-flight reads. Resume cleanup of verified empty legacy replica directories after an interrupted purge without deleting unknown files.

  `@tinycloud/operations` resolves user-owned symlinked TinyCloud home directories to a pinned real directory while refusing aliases inside a profile; profile JSON reads verify leaf identity. `@tinycloud/replica` creates SQLite database files exclusively for concurrent openers and checks their identity before migration; on macOS and Windows, replica removal checks each known file and directory before nonrecursive deletion and stops on a changed or unknown entry.

  Breaking change (beta feature): `tc replica report` now reads persisted events and identity partitions without starting a replication runtime. `--purge` and `--clear-pending` refuse with exit 2 `REPORT_READ_ONLY`. Use `tc replica reset --replica <name> --purge` only as a partial alternative for named local replicas. Flag-owned purge and pending clearing have no equivalent yet; TC-1309 tracks safe replacement commands.

## 0.2.4-beta.1

### Patch Changes

- Updated dependencies [9891ed9]
  - @tinycloud/sdk-services@3.2.6-beta.4

## 0.2.4-beta.0

### Patch Changes

- Updated dependencies [370a8e4]
  - @tinycloud/sdk-services@3.2.6-beta.2

## 0.2.3

### Patch Changes

- Updated dependencies [0b02662]
  - @tinycloud/sdk-services@3.2.5

## 0.2.3-beta.0

### Patch Changes

- Updated dependencies [0b02662]
  - @tinycloud/sdk-services@3.2.5-beta.0

## 0.2.2

### Patch Changes

- 364a679: Depend on `@tinycloud/sdk-services` 3.2.3, the version the rest of the 1.2.3 release uses, instead of the stale 3.2.2 pin.
  - @tinycloud/sdk-services@3.2.4

## 0.2.2-beta.0

### Patch Changes

- 364a679: Depend on `@tinycloud/sdk-services` 3.2.3, the version the rest of the 1.2.3 release uses, instead of the stale 3.2.2 pin.

## 0.2.1

### Patch Changes

- a007d43: Declare `@tinycloud/sdk-services` as a runtime dependency used by the replica package.
  - @tinycloud/sdk-services@3.2.2

## 0.2.1-beta.0

### Patch Changes

- a007d43: Declare `@tinycloud/sdk-services` as a runtime dependency used by the replica package.

## 0.2.0

### Minor Changes

- 47eb547: Replication prefixes are folders such as `notes/`, or `/` for the whole space (requires a node advertising `kv-sync-root`). Bare paths and `""` are rejected.

  For local-key and eligible owner OpenKey sign-ins with unrestricted whole-space KV get coverage, replication adds sync once to the existing whole-space KV entry. Narrower owner coverage and delegated/device grants retain per-prefix scope.

  Published `@tinycloud/replica` declarations, including `./browser` and `./worker`, are self-contained; consumers do not need `@tinycloud/sdk-services`.

  `kvSyncTransport(kv)` discovers the node host exposed by the KV service for whole-space feature checks. If the service does not expose a host, pass `{ host }`; root sync refuses early with a clear error rather than skipping the `kv-sync-root` check.

### Patch Changes

- 8b56ee8: Republish. The 0.1.1-beta.0 release was reported as published but never reached the npm registry, so `@tinycloud/node-sdk@3.2.0-beta.3` and `@tinycloud/cli@1.2.0-beta.3` failed to install (`ETARGET`). This release publishes the same code under a new version, and moves the dependents onto it.
- df18325: Exact-key grants cannot cover folders under sdk-core capability containment. Local LIST keeps the exact-only network fallback and nested-LIST pending-write protection.
- df18325: Replica status reads existing SQLite state read-only without creating a replica, identity, device, or blob directories, and never recreates a database that does not exist or was purged. Existing databases use normal read-only WAL mode so committed revocation and reset state is visible; SQLite may create its own WAL or shared-memory sidecars. Missing databases remain untouched, and open/read failures report unavailable rather than healthy. Inspection explicitly finalizes prepared statements before closing both inspection and ordinary store handles. Status inspection is bounded and cancelled on controller close or purge; in-process grant revocation remains visible after the handle is generation-fenced.

## 0.2.0-beta.2

### Minor Changes

- 47eb547: Replication prefixes are folders such as `notes/`, or `/` for the whole space (requires a node advertising `kv-sync-root`). Bare paths and `""` are rejected.

  For local-key and eligible owner OpenKey sign-ins with unrestricted whole-space KV get coverage, replication adds sync once to the existing whole-space KV entry. Narrower owner coverage and delegated/device grants retain per-prefix scope.

  Published `@tinycloud/replica` declarations, including `./browser` and `./worker`, are self-contained; consumers do not need `@tinycloud/sdk-services`.

  `kvSyncTransport(kv)` discovers the node host exposed by the KV service for whole-space feature checks. If the service does not expose a host, pass `{ host }`; root sync refuses early with a clear error rather than skipping the `kv-sync-root` check.

## 0.1.1-beta.1

### Patch Changes

- 8b56ee8: Republish. The 0.1.1-beta.0 release was reported as published but never reached the npm registry, so `@tinycloud/node-sdk@3.2.0-beta.3` and `@tinycloud/cli@1.2.0-beta.3` failed to install (`ETARGET`). This release publishes the same code under a new version, and moves the dependents onto it.

## 0.1.1-beta.0

### Patch Changes

- df18325: Keep published segment-aware replica selection unchanged while using sdk-core capability containment only for authority. Bare selectors now request get/sync grants for the exact path and slash descendants through the shared public `grantPathsForSelector` helper; root and trailing-slash selectors remain single-path grants. LIST local serving requires complete selection coverage, and nested LIST pending writes force network fallback or cursor restart.
- df18325: Replica status reads existing SQLite state read-only without creating a replica, identity, device, or blob directories, and never recreates a database that does not exist or was purged. Existing databases use normal read-only WAL mode so committed revocation and reset state is visible; SQLite may create its own WAL or shared-memory sidecars. Missing databases remain untouched, and open/read failures report unavailable rather than healthy. Inspection explicitly finalizes prepared statements before closing both inspection and ordinary store handles. Status inspection is bounded and cancelled on controller close or purge; in-process grant revocation remains visible after the handle is generation-fenced.

## 0.1.0

### Minor Changes

- 37123c3: New package `@tinycloud/replica` (first beta): a durable, read-only local replica of one KV prefix, kept current over the node's `tinycloud.kv/sync` change feed (`kv-sync-v1`, TinyCloud Node with TC-732). It verifies every value against the node-attested blake3 ETag before committing, commits each feed page with its cursor in one transaction, enforces the node-attested authority window offline (optionally extended by a `tinycloud.kv/retain` grant), purges itself when it learns of a revocation, and resets in place on `410 RESET_REQUIRED`. `.` exports the engine, the frozen `ReplicaTransport`/`ReplicaStore` contracts, `kvSyncTransport(kv)` over `KVService.changes()` and the worker-safe `parseUcanGrant`; `./sqlite` is the Node/Bun store (built-in `node:sqlite` on Node 22.13+, `bun:sqlite` under Bun; no native addon).

  `tc replica sync|get|list|status|reset` (CLI): sync a prefix under a device grant carrying `tinycloud.kv/sync` and `tinycloud.kv/get`, then read it with the host offline. `get`, `list`, `status` and `reset` never touch the network. On Node.js older than 22.13 every `tc replica` command exits 1 with `RUNTIME_UNSUPPORTED`; other commands keep working on Node 20.

- ada86ed: Browser local replica (TC-19): `@tinycloud/replica/browser` ships `openReplica(options)`, a main-thread client that runs the replica engine in a dedicated module worker (`dist/replica.worker.js`, a self-contained ESM bundle with the KV service and the WASM session manager inlined — no `@tinycloud/web-sdk` or `@tinycloud/node-sdk` imports). The `IndexedDbReplicaStore` keeps `meta`, `entries` and `blobs` in one `tinycloud-replica/<id>` database: one `readwrite` transaction per feed page and cursor, content-addressed blobs under `strict` durability, an in-transaction authority re-check on every commit, a `writerEpoch` fence, CID-bound grant promotion, and a fencing `markRevoked` that purges entries and blobs atomically.

  A Web Lock (`navigator.locks`, `tinycloud-replica:<replicaId>`) makes one tab the sync writer — `sync()` returns `{status:"busy"}` to other tabs — while `BroadcastChannel` relays `committed` serials to sibling workers; the lock dies with its tab. The client asks for durable storage (`navigator.storage.persist()`) and `status()` reports the result.

  `openReplica({host, space, prefix, principal, allowSecrets?, worker?})` partitions the local database as `sha256(host, space, prefix, deviceDid, principal)[:26]` (spec §8). `principal` is required — the signed-in user's identity DID, an app-asserted partition label, not an authorization check: the trust boundary is the browser origin and the node authorizes at sync time. Two principals ⇒ two replicas ⇒ two IndexedDB databases; signing in again under a rotated session key installs the new grant into the same partition and continues from its cursor. A malformed or missing `principal` throws `REPLICA_INVALID_ARGUMENT` before a worker spawns. The `worker` option accepts a `Worker`, `URL` or string for bundler layouts where `new URL("./replica.worker.js", import.meta.url)` is not visible (Vite `optimizeDeps.exclude` note in the module docs).

  Local `get`/`list`/`status` never touch the network — Chromium e2e verifies sync, blake3-identical reads, offline reload behind a fixture service worker with zero node requests, re-convergence after owner updates and deletes, out-of-scope exclusion from IndexedDB, cross-tab busy/commit/lock-release, grant expiry, revocation purge, session-key rotation into the same partition, and per-principal partition isolation.

### Patch Changes

- ada86ed: Review fixes (TC-19): `openReplica` requires `principal` — the signed-in user's identity DID — as an app-asserted partition label; the replica database key becomes `sha256(host, space, prefix, deviceDid, principal)`. Session-key rotation (every `delegateTo` signs with the session key) lands as a pending grant in the same partition and the node promotes it on the next attested page, continuing from the stored cursor. Grants are no longer issuer-bound at install: `installGrant` accepts any grant addressed to this device that covers this replica's scope in its validity window; the node authorizes at sync time. `open()` and `status()` now always return the full replica status (the `authorized` flag and restricted-status gate are gone). A malformed `principal` throws `REPLICA_INVALID_ARGUMENT` before a worker spawns.

  Second review round (TC-19): `openReplica`'s `worker` option also accepts a `() => Worker` factory, evaluated after `principal` validation so a rejected open never spawns a worker; `principal` is now validated before the worker spawns at all. `purgeReplicaStore` takes the Web Lock before the durable lease — the same order `handleReset` uses — and releases every acquired resource on failure so a BUSY purge never leaks a lease. The Chromium fixture now includes a `/default.html` importmap page that loads the packaged `dist/` verbatim, so the real `new URL("./replica.worker.js", import.meta.url)` path is exercised without a bundler-emitted worker asset masking it.

  Fourth review round (TC-19): `reset --purge` no longer deletes the IndexedDB database at all — a queued `deleteDatabase` could fire after a new replica was created under the same name, so the purge is now a wipe in place. One `readwrite` commit clears `entries` and `blobs`, drops authority and the grant, releases the lease, bumps `writerEpoch`, and stamps a durable `{purged, generation+1}` marker in `meta`; the reset resolves `{ purged: true }` the moment that commit lands and nothing after it can change the result. Every store transaction re-checks the marker and its opening generation inside the transaction itself — a tombstoned connection gets `RESET_REQUIRED` on any read or write, even if it never saw a `versionchange` — and the next `openReplica` reinitializes the same database under the next generation, so no replica created after a purge can ever be lost. The file left behind is a small empty database named by the replica's hash, holding no user data, which the next open reuses. `DeletionOutcome`, `deleteReplicaDatabase`, `deleteWaitMs`, `onDeleteBlocked` and the `deletion` result field are gone.

  Concurrent first opens can no longer race to write two device keys — `deviceIdentity` re-reads inside the write transaction and returns the stored identity — and `init` accepts an identical stored config instead of raising `REPLICA_CONFIG_MISMATCH`. `setRetentionGrant` clears the attested `retainUntil` when the retain grant CID changes (or is cleared), and a committed page only persists `retainUntil` while the stored `retentionGrantCid` still equals the CID the request presented — an in-flight sync cannot revive the previous grant's window. Both affect the SQLite store bundled into `tc replica` and the IndexedDB store. `BrowserReplica.close()` rejects in-flight and later calls with `REPLICA_CLOSED` before the close handshake is sent, so a reply arriving mid-close is ignored. Commits broadcast `committed` per page and per repair batch (not only per sync); `reset --purge` and manual `reset` broadcast to sibling tabs, whose stores surface `RESET_REQUIRED` after a sibling purge. **Breaking-ish:** `openReplica` requires `principal`; `open()`/`status()` no longer return `authorized`; `REPLICA_CLOSED` replaces `STORAGE_ERROR` for post-close calls.

- bfeb5bb: Add a package README (usage, requirements, security model) for the local replicas release candidate.
- b5b8161: Mark local replicas as a beta feature in the README for the stable release; fix the install instructions.

## 0.1.0-beta.3

### Patch Changes

- b5b8161: Mark local replicas as a beta feature in the README for the stable release; fix the install instructions.

## 0.1.0-beta.2

### Patch Changes

- bfeb5bb: Add a package README (usage, requirements, security model) for the local replicas release candidate.

## 0.1.0-beta.1

### Minor Changes

- ada86ed: Browser local replica (TC-19): `@tinycloud/replica/browser` ships `openReplica(options)`, a main-thread client that runs the replica engine in a dedicated module worker (`dist/replica.worker.js`, a self-contained ESM bundle with the KV service and the WASM session manager inlined — no `@tinycloud/web-sdk` or `@tinycloud/node-sdk` imports). The `IndexedDbReplicaStore` keeps `meta`, `entries` and `blobs` in one `tinycloud-replica/<id>` database: one `readwrite` transaction per feed page and cursor, content-addressed blobs under `strict` durability, an in-transaction authority re-check on every commit, a `writerEpoch` fence, CID-bound grant promotion, and a fencing `markRevoked` that purges entries and blobs atomically.

  A Web Lock (`navigator.locks`, `tinycloud-replica:<replicaId>`) makes one tab the sync writer — `sync()` returns `{status:"busy"}` to other tabs — while `BroadcastChannel` relays `committed` serials to sibling workers; the lock dies with its tab. The client asks for durable storage (`navigator.storage.persist()`) and `status()` reports the result.

  `openReplica({host, space, prefix, principal, allowSecrets?, worker?})` partitions the local database as `sha256(host, space, prefix, deviceDid, principal)[:26]` (spec §8). `principal` is required — the signed-in user's identity DID, an app-asserted partition label, not an authorization check: the trust boundary is the browser origin and the node authorizes at sync time. Two principals ⇒ two replicas ⇒ two IndexedDB databases; signing in again under a rotated session key installs the new grant into the same partition and continues from its cursor. A malformed or missing `principal` throws `REPLICA_INVALID_ARGUMENT` before a worker spawns. The `worker` option accepts a `Worker`, `URL` or string for bundler layouts where `new URL("./replica.worker.js", import.meta.url)` is not visible (Vite `optimizeDeps.exclude` note in the module docs).

  Local `get`/`list`/`status` never touch the network — Chromium e2e verifies sync, blake3-identical reads, offline reload behind a fixture service worker with zero node requests, re-convergence after owner updates and deletes, out-of-scope exclusion from IndexedDB, cross-tab busy/commit/lock-release, grant expiry, revocation purge, session-key rotation into the same partition, and per-principal partition isolation.

### Patch Changes

- ada86ed: Review fixes (TC-19): `openReplica` requires `principal` — the signed-in user's identity DID — as an app-asserted partition label; the replica database key becomes `sha256(host, space, prefix, deviceDid, principal)`. Session-key rotation (every `delegateTo` signs with the session key) lands as a pending grant in the same partition and the node promotes it on the next attested page, continuing from the stored cursor. Grants are no longer issuer-bound at install: `installGrant` accepts any grant addressed to this device that covers this replica's scope in its validity window; the node authorizes at sync time. `open()` and `status()` now always return the full replica status (the `authorized` flag and restricted-status gate are gone). A malformed `principal` throws `REPLICA_INVALID_ARGUMENT` before a worker spawns.

  Second review round (TC-19): `openReplica`'s `worker` option also accepts a `() => Worker` factory, evaluated after `principal` validation so a rejected open never spawns a worker; `principal` is now validated before the worker spawns at all. `purgeReplicaStore` takes the Web Lock before the durable lease — the same order `handleReset` uses — and releases every acquired resource on failure so a BUSY purge never leaks a lease. The Chromium fixture now includes a `/default.html` importmap page that loads the packaged `dist/` verbatim, so the real `new URL("./replica.worker.js", import.meta.url)` path is exercised without a bundler-emitted worker asset masking it.

  Fourth review round (TC-19): `reset --purge` no longer deletes the IndexedDB database at all — a queued `deleteDatabase` could fire after a new replica was created under the same name, so the purge is now a wipe in place. One `readwrite` commit clears `entries` and `blobs`, drops authority and the grant, releases the lease, bumps `writerEpoch`, and stamps a durable `{purged, generation+1}` marker in `meta`; the reset resolves `{ purged: true }` the moment that commit lands and nothing after it can change the result. Every store transaction re-checks the marker and its opening generation inside the transaction itself — a tombstoned connection gets `RESET_REQUIRED` on any read or write, even if it never saw a `versionchange` — and the next `openReplica` reinitializes the same database under the next generation, so no replica created after a purge can ever be lost. The file left behind is a small empty database named by the replica's hash, holding no user data, which the next open reuses. `DeletionOutcome`, `deleteReplicaDatabase`, `deleteWaitMs`, `onDeleteBlocked` and the `deletion` result field are gone.

  Concurrent first opens can no longer race to write two device keys — `deviceIdentity` re-reads inside the write transaction and returns the stored identity — and `init` accepts an identical stored config instead of raising `REPLICA_CONFIG_MISMATCH`. `setRetentionGrant` clears the attested `retainUntil` when the retain grant CID changes (or is cleared), and a committed page only persists `retainUntil` while the stored `retentionGrantCid` still equals the CID the request presented — an in-flight sync cannot revive the previous grant's window. Both affect the SQLite store bundled into `tc replica` and the IndexedDB store. `BrowserReplica.close()` rejects in-flight and later calls with `REPLICA_CLOSED` before the close handshake is sent, so a reply arriving mid-close is ignored. Commits broadcast `committed` per page and per repair batch (not only per sync); `reset --purge` and manual `reset` broadcast to sibling tabs, whose stores surface `RESET_REQUIRED` after a sibling purge. **Breaking-ish:** `openReplica` requires `principal`; `open()`/`status()` no longer return `authorized`; `REPLICA_CLOSED` replaces `STORAGE_ERROR` for post-close calls.

## 0.1.0-beta.0

### Minor Changes

- 37123c3: New package `@tinycloud/replica` (first beta): a durable, read-only local replica of one KV prefix, kept current over the node's `tinycloud.kv/sync` change feed (`kv-sync-v1`, TinyCloud Node with TC-732). It verifies every value against the node-attested blake3 ETag before committing, commits each feed page with its cursor in one transaction, enforces the node-attested authority window offline (optionally extended by a `tinycloud.kv/retain` grant), purges itself when it learns of a revocation, and resets in place on `410 RESET_REQUIRED`. `.` exports the engine, the frozen `ReplicaTransport`/`ReplicaStore` contracts, `kvSyncTransport(kv)` over `KVService.changes()` and the worker-safe `parseUcanGrant`; `./sqlite` is the Node/Bun store (built-in `node:sqlite` on Node 22.13+, `bun:sqlite` under Bun; no native addon).

  `tc replica sync|get|list|status|reset` (CLI): sync a prefix under a device grant carrying `tinycloud.kv/sync` and `tinycloud.kv/get`, then read it with the host offline. `get`, `list`, `status` and `reset` never touch the network. On Node.js older than 22.13 every `tc replica` command exits 1 with `RUNTIME_UNSUPPORTED`; other commands keep working on Node 20.
