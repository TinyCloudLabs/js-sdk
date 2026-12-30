# @tinycloudlabs/web-sdk

## 3.43.3

### Patch Changes

- bcf18b9: On nodes with per-secret keys, sign-in with an app manifest now also asks to decrypt each secret the manifest reads, using only that secret's own key. The app can then read those secrets without a second approval.

  People already signed in to a web app whose manifest reads secrets are asked to approve once more on their next visit.

  A secret in the older format returns `LEGACY_ENVELOPE`, unless the session may also decrypt with the network key. Its owner can move it with `tinycloud secrets migrate NAME`.

  Details: TC-2777

- Updated dependencies [bcf18b9]
  - @tinycloud/sdk-core@3.43.3
  - @tinycloud/node-sdk@3.43.3

## 3.43.2

### Patch Changes

- a608c60: Fail fast with typed error code `WALLET_REQUIRED` before opening the approval modal when `TinyCloudWeb.requestPermissions()` is called on a signer-less restored session (no wallet provider, no `setRuntimePermissionSigner(...)`, and no OpenKey client with `signMessage`), and attach `code: "WALLET_REQUIRED"` to `TinyCloudNode.grantRuntimePermissions()` when called without a signer or `signMessage` callback.

  Details: TC-1805

- Updated dependencies [a608c60]
  - @tinycloud/node-sdk@3.43.2

## 3.43.1

### Patch Changes

- @tinycloud/node-sdk@3.43.1
- @tinycloud/replica@0.6.11
- @tinycloud/sdk-core@3.43.1

## 3.43.0

### Patch Changes

- Updated dependencies [29df917]
  - @tinycloud/sdk-core@3.43.0
  - @tinycloud/node-sdk@3.43.0
  - @tinycloud/replica@0.6.10

## 3.42.2

### Patch Changes

- Updated dependencies [1871f48]
  - @tinycloud/share-envelope@1.9.0
  - @tinycloud/node-sdk@3.42.2
  - @tinycloud/sdk-core@3.42.2
  - @tinycloud/share-sdk@1.9.3

## 3.42.1

### Patch Changes

- 2abbe5f: Remove the unused Node.js crypto polyfill from the browser bundle.
  Details: TC-4937

## 3.42.0

### Patch Changes

- Updated dependencies [8572fc6]
  - @tinycloud/share-sdk@1.9.2
  - @tinycloud/replica@0.6.9
  - @tinycloud/node-sdk@3.42.0
  - @tinycloud/sdk-core@3.42.0

## 3.41.0

### Patch Changes

- Updated dependencies [b311bc1]
  - @tinycloud/node-sdk@3.41.0

## 3.40.4

### Patch Changes

- Updated dependencies [1002fc8]
  - @tinycloud/share-sdk@1.9.1
  - @tinycloud/node-sdk@3.40.4
  - @tinycloud/sdk-core@3.40.4

## 3.40.3

### Patch Changes

- Updated dependencies [b70b872]
  - @tinycloud/sdk-core@3.40.3
  - @tinycloud/node-sdk@3.40.3

## 3.40.2

### Patch Changes

- e8e2af8: Bundle replica profile-gate imports for browsers without Node.js shims. Part of TC-2587.

  Details: TC-2587

- Updated dependencies [e8e2af8]
  - @tinycloud/replica@0.6.8
  - @tinycloud/node-sdk@3.40.2

## 3.40.1

### Patch Changes

- eda7d9f: The account panel shows Local TinyCloud only when it can turn local discovery on or off.

  Details: TC-2564

## 3.40.0

### Minor Changes

- 4d778af: `kv.put` saves an object, array, number, boolean or `null` as `application/json`, so `kv.get` and `kv.batchGet` return the value you saved instead of its JSON text. `batchPut` already saved it that way. Strings and bytes are saved as before. An object saved with its own `contentType` now keeps that type; for a type such as `application/vnd.example+json`, `get` returns the object and `batchGet` of several keys returns its JSON text.

  In the CLI, `data` in `tinycloud kv get <key> --json` is now a JSON value, not a string, for JSON saved with `tinycloud kv put <key> '<json>'` from this version on. `--raw` is unchanged.

  If you use `@tinycloud/vfs`, upgrade it together with the SDK, to 0.2.22 or later. Earlier versions, including every 0.2.22 beta, fail to read a value saved as `application/json`, and one such value makes listing its whole folder fail with `unsupported file payload`. Old mounts already fail on objects saved from Bun; with the new SDK, they also fail on objects saved from Node. The new `@tinycloud/vfs` also reads values saved before, so you can upgrade the mounts first. Where you can't upgrade a mount, save the values it must read as text: `kv.put(key, JSON.stringify(value), { contentType: "text/plain" })`.

  Upgrading:
  - If your app parses the result itself, read the stored text and parse that: `const r = await kv.get(key, { raw: true })`, then `JSON.parse(r.data.data)`. `raw: true` works for `batchGet` too. Both return the same text for values saved before and after this release. A bare `JSON.parse(data)` now throws on newly saved objects.
  - Don't decide by checking whether the result is a string. A saved `Date` or `URL` now comes back as a plain string, such as `2026-01-02T03:04:05.000Z`, and `JSON.parse` throws on it.
  - Objects saved before this release read as they did until they are saved again. Saved from Node or a browser, they are text in `get` and `batchGet`. Saved from Bun, `get` returns the object and `batchGet` of several keys returns text.
  - The type is stored with the value. Once a writer upgrades, readers on older SDK versions get objects for its new values too.
  - Saving the same value again changes its type but not its ETag, so a reader that calls `get` with `ifNoneMatch` gets "not modified" and keeps the old string.
  - If your tests use a fake `fetch`, the body of a `put` of an object is now a `Blob`, not a string. Read it with `await body.text()`.

  Details: TC-1001

- 4d778af: On a view made with `kv.withPrefix(...)`, `list({ path })` returns names that the same view can open. `kv.withPrefix("notes").list({ path: "sub" })` now returns `sub/k`; it used to return `k`, and `get("k")` found nothing.

  Two cases still list names that don't open the listed value, as before: a view with an empty prefix (`""` or `"/"`), and a key that is exactly the view's prefix.

  Upgrading: if your app adds the subfolder back to the listed names (`` `sub/${name}` ``), remove that step, or the subfolder appears twice. If your app shows names without the subfolder, cut it off for display. Listing a view without `path`, listing with `removePrefix: false`, and `kv.list({ path, removePrefix: true })` on a service that isn't a view are unchanged.

  `listMatching` from `@tinycloud/sdk-core/kv-list-matching` returns the same keys as before, but only together with the SDK it was released with. If your app depends on `@tinycloud/sdk-core` directly, update both at once. Mixed versions return missing or wrong names on a view:
  - An older `listMatching` on a view from this version misses keys, or repeats the subfolder: `sub/sub/k` instead of `sub/k`.
  - This version's `listMatching` on an older view loses a repeated subfolder: `qa/x` instead of `qa/qa/x`.

  Details: TC-2562

### Patch Changes

- Updated dependencies [4d778af]
- Updated dependencies [4d778af]
  - @tinycloud/node-sdk@3.40.0
  - @tinycloud/sdk-core@3.40.0
  - @tinycloud/replica@0.6.7

## 3.39.1

### Patch Changes

- eb3ef2b: Inline the same WebAssembly module in `@tinycloud/web-sdk` and `@tinycloud/replica`: both now carry the bytes of the published `@tinycloud/web-sdk-wasm`, so an app that bundles both can ship one copy.

  Details: TC-4776

- Updated dependencies [eb3ef2b]
  - @tinycloud/replica@0.6.6
  - @tinycloud/node-sdk@3.39.1

## 3.39.0

### Minor Changes

- 6734353: After `restoreSession()` reports `restored`, `tc.session()` returns the restored session and `tc.chainId()` returns its chain ID, even when no wallet is attached. An approved `requestPermissions()` result also includes the restored session. Right after a page reload without a wallet, `session()` and `chainId()` used to return `undefined`, so apps showed the user as signed out. After `signOut()` they return `undefined`, as before.

  The SDK's own client keeps the same sign-in checks. With no wallet attached, `tc.credentials` still refuses with `ACTIVE_SESSION_REQUIRED`, saving a received share still needs an active account session, and the SDK's own panel still shows its signed-out view. If you pass your own client object to `importInto` or `CredentialsService`, return the session from `tc.session()` as it is, or a `{ ...session }` copy. A copy made field by field or through JSON loses the mark that no wallet is attached, and these checks no longer refuse it. With automatic signing set up, the app can then get a credential without a wallet prompt. Apps could already reach the same result by returning `restoreSession().session` from their own client.

  Upgrading: if your app treats `tc.session()` as "a wallet is connected", use `tc.isWalletConnected` for that. It says that a wallet is connected, not whose session is active: after restoring account A and connecting a wallet with account B, `isWalletConnected` is `true` while `session()` and `chainId()` still report A. If your app attached a placeholder wallet provider only to make `session()` return a value, it no longer needs it for that. Keep it if your app also uses the features above.

  Details: TC-2563

## 3.38.0

### Minor Changes

- 6f82972: `repairOwnerRegistryRecord` and `clearOwnerRegistryRecord` take an optional `{ signer }`, as `ensureOwnerRegistryRecord` does. The signer signs the record for that one call, so an app whose restored wallet provider cannot sign can repair or clear the owner's record without a new sign-in.

  Details: TC-4833

## 3.37.1

### Patch Changes

- 016ead3: `@tinycloud/sdk-core` now parses and validates EIP-4361 Sign-In with Ethereum messages with a built-in browser-native parser instead of `@spruceid/siwe-parser`, so browser bundles using `@tinycloud/sdk-core` work without a Node `Buffer` polyfill. `@tinycloud/web-sdk` drops `@spruceid/siwe-parser` and `apg-js` from its bundled output.

  Details: TC-4807

- Updated dependencies [016ead3]
  - @tinycloud/sdk-core@3.37.1
  - @tinycloud/node-sdk@3.37.1

## 3.37.0

### Patch Changes

- @tinycloud/node-sdk@3.37.0
- @tinycloud/replica@0.6.5
- @tinycloud/sdk-core@3.37.0

## 3.36.2

### Patch Changes

- 6343226: Allow runtime grants on the exact reserved `default/secrets/scoped/tinychat-bot-history/bot-history` encryption key with only `decrypt` and/or `key.create` actions to match the session lifetime (up to 30d/90d) instead of being capped at 7 days in `@tinycloud/node-sdk` and in `@tinycloud/web-sdk`'s derived permission lifetime. Every other key, prefix, action, or owner format keeps the existing 1-hour default and 7-day cap.

  Raise `RESTORE_GRANT_BUDGET_MS` from 4 seconds to 12 seconds and activate stored runtime grants concurrently in `reuseRuntimeGrants`.

  Details: TC-3823, TC-3801

- Updated dependencies [6343226]
  - @tinycloud/node-sdk@3.36.2

## 3.36.1

### Patch Changes

- Updated dependencies [6d6f0b7]
  - @tinycloud/node-sdk@3.36.1

## 3.36.0

### Patch Changes

- 901e62c: The permission prompt states Courier room permissions in plain words, for example "Create, invite people to and post as you in any Courier room" or "Join the Courier room ch_1". Ending a delegation reads "end the delegations of".

  Details: TC-4778

- Updated dependencies [901e62c]
  - @tinycloud/sdk-core@3.36.0
  - @tinycloud/node-sdk@3.36.0

## 3.35.0

### Patch Changes

- Updated dependencies [c06ab0f]
- Updated dependencies [c06ab0f]
  - @tinycloud/node-sdk@3.35.0
  - @tinycloud/replica@0.6.4

## 3.34.0

### Minor Changes

- 2e86471: BREAKING: Key wrap v3 (hybrid X25519 + ML-KEM-768, `TCW3`) is now the only format the SDK writes, for the network root key and for named keys. v1 and v2 wraps and envelopes still open.

  SDK secrets now need a node with per-secret keys (v1.26.42+); older nodes are not supported.
  - Writes need an attested ML-KEM-768 half. A network descriptor, or a named-key descriptor, must carry `publicKemKey`, `publicKemKeyHash` and a node-signed `keyAttestation` (`tinycloud.encryption.network-key-attestation/v1`). The SDK checks the attestation and the key hash before it wraps, and refuses to write when they are missing or do not match. It does not fall back to v1 or v2.
  - Decrypt requests send a hybrid receiver key (`receiverKemPublicKey`). The response is a v3 wrap with `receiverKemPublicKeyHash`, and the SDK accepts only that. The share recipient (`@tinycloud/share-sdk`) does the same and opens v3-wrapped shared content.
  - Re-wrap helpers are on by default. `upgradeKeyWrapToV3` (one stored key wrap, atomic compare-and-swap) and `rewrapEnvelopesToV3` (a resumable, checkpointed batch over KV envelopes, with `kvEnvelopeRewrapStore`) move v1 and v2 data to v3. Both are idempotent and safe to restart. Pass `enabled: false` to switch them off.
  - `@noble/post-quantum` moves from 0.4.1 to 0.8.0.

  Migration:
  1. Deploy a tinycloud-node release with TC-2518 first. It publishes the attested ML-KEM half for new networks and named keys (`network_kem_v3`, on by default). For existing networks, turn on `network_kem_backfill` once. Until a network has an attested half, SDK writes to it fail with a clear error, while reads keep working.
  2. If you build envelopes yourself, `encryptToNetwork` now takes `recipient` (the verified X25519 + ML-KEM public key, from `verifyKeyAttestation`) in place of a bare X25519 key.
  3. `sealKeyForRecipient` and `keyWrapRecipientOf` were removed. Use `verifyKeyAttestation` with `sealKeyV3` from `@tinycloud/sdk-services/encryption/key-wrap-v3`.
  4. The deprecated `keyWrapV2` option on `EncryptionServiceConfig`, `EncryptToNetworkOptions`, `NamedKeyClientConfig`, `KeyEncryptOptions`, `TinyCloudNode`, the node-sdk encryption keys, and `TinyCloudWeb`, along with `EncryptionCrypto.sealToNetworkKey` and the `sealKeyV2` export from `@tinycloud/sdk-services/encryption`, were removed. Remove any remaining `keyWrapV2` flags from your config and encrypt calls.
  5. `@noble/post-quantum` 0.8.0 is ESM-only. CommonJS consumers need Node 20.19 or later, so that `require` can load ES modules.

  Details: TC-2518

### Patch Changes

- Updated dependencies [2e86471]
  - @tinycloud/node-sdk@3.34.0
  - @tinycloud/share-sdk@1.9.0
  - @tinycloud/replica@0.6.3
  - @tinycloud/sdk-core@3.34.0

## 3.33.1

### Patch Changes

- Updated dependencies [fbcbd0b]
- Updated dependencies [be88189]
- Updated dependencies [1ece379]
  - @tinycloud/share-envelope@1.8.0
  - @tinycloud/node-sdk@3.33.1
  - @tinycloud/sdk-core@3.33.1
  - @tinycloud/share-sdk@1.8.1

## 3.33.0

### Patch Changes

- Updated dependencies [35a4618]
  - @tinycloud/sdk-core@3.33.0
  - @tinycloud/node-sdk@3.33.0
  - @tinycloud/replica@0.6.2

## 3.32.0

### Patch Changes

- Updated dependencies [c2a4735]
  - @tinycloud/sdk-core@3.32.0
  - @tinycloud/node-sdk@3.32.0
  - @tinycloud/replica@0.6.1

## 3.31.1

### Patch Changes

- Updated dependencies [39859e5]
  - @tinycloud/sdk-core@3.31.1
  - @tinycloud/node-sdk@3.31.1

## 3.31.0

### Patch Changes

- cc78bd3: Use every node an owner's location record lists for a space, and make `tinycloud node sync` target only a node you name or your local node.
  - `@tinycloud/sdk-services`: Add `createHostHealthMemory`, `orderResourceDestinations` and `firstVerifiedDestination`. Resource routing can order the listed nodes (`orderDestinations`, reorder only, never adds a node) and report which nodes answered (`observeDestination`). A write where no listed node responded now reports `NodeNotRespondingError` instead of an empty `PartialNodeWriteError`. A KV write stops at the first accepting node only when every read-write node listed advertises `kv-host-replication-v1`; otherwise it is written to each listed node.
  - `@tinycloud/node-sdk`: Node identity and encryption lookups try each listed node until one verifies, instead of only the first. Routed requests try nodes in sign-in latency order and skip, for 30 seconds, a node that did not respond. SQL keeps the record's order.
  - `@tinycloud/sdk-core`: Add `verifyRegisteredOwnerNode`, which also accepts a verified v2 record that lists the node at that URL with that DID. `discoverLocalTinyCloudNode` reads the v2 record by default (`registryVersion: 1` keeps the v1 lookup). `resolveTinyCloudHosts` is deprecated in favour of `resolveRegistryResource`.
  - `@tinycloud/node-sdk` & `@tinycloud/web-sdk`: Addressed share receive checks the owner's node with `verifyRegisteredOwnerNode`, so owners with only a v2 record are supported.
  - `@tinycloud/cli`: `auth login --device` signs in to a node the owner's location record lists for the space when there is one (an explicit `--host` still wins). `node sync status|now` needs `--host` or a local node (`TINYCLOUD_HOST` is not used), accepts `https` or loopback `http` URLs, times out after 10 seconds, and does not follow redirects. A `TINYCLOUD_ADMIN_SECRET=<value>` line in the local node's `node.env` is accepted (and used only for the local node's own URL), kept on key rotation and passed to a spawned node.

  Details: TC-503

- f7ac521: The held-credential store helpers now live in `@tinycloud/sdk-core/held-credentials` as a shared module, so any service with an `IKVService` can read and write held email credentials under the same `v1/held/<address>/<recordId>` layout. `@tinycloud/web-sdk` re-exports them from there; its public exports, stored records and presentation wire format are unchanged.

  New exports from `@tinycloud/sdk-core/held-credentials`:
  - The store helpers `storeHeldCredential`, `findHeldCredential`, `listHeldEmailCredentials`, `deleteHeldCredential`, `probeHeldStoreAccess`, `pruneHeldCredentials`, `createHeldStorageReceipt`, `verifyHeldStorageReceipt`, `heldAccountOwner`, `HeldListingLimitError` and their types, with `HELD_REUSE_MARGIN_MS` (10 minutes) and `HELD_STORE_PERMISSION_DENIED_STATE`.
  - Key builders `heldPrefix(ownerDid)` and `heldRecordKey(ownerDid, recordId)`, which lowercase the address and accept only an Ethereum mainnet `did:pkh` owner and a 43-character base64url `recordId` (`isHeldRecordId`).
  - `createHeldCredentialRecord`, which verifies a credential and returns the record and exact key `storeHeldCredential` writes, without writing.
  - `selectValidHeldRecords` and `readValidHeldRecords`, which return an account's valid held records (held by that account, from an issuer in the pinned issuer set the caller accepts, not expiring within the reuse margin, well formed), newest first. They read at most `HELD_READ_MAX_RECORDS` (16) records, skip any record over `HELD_RECORD_MAX_BYTES` (16 KiB), stop at `HELD_READ_MAX_TOTAL_BYTES` (48 KiB) in total, and skip records they cannot read or that are not valid.

  Details: TC-4764

- Updated dependencies [cc78bd3]
- Updated dependencies [cc78bd3]
- Updated dependencies [f7ac521]
  - @tinycloud/sdk-core@3.31.0
  - @tinycloud/node-sdk@3.31.0
  - @tinycloud/replica@0.6.0

## 3.30.2

### Patch Changes

- Updated dependencies [6a531d0]
  - @tinycloud/replica@0.5.0
  - @tinycloud/node-sdk@3.30.2

## 3.30.1

### Patch Changes

- b4dbe07: Restore signed permissions for individual encryption keys after a page reload. The browser now verifies these grants with the same grant verifier as the Node SDK. Sign-in still requires a valid session for the requested space.

  Details: TC-3823

- Updated dependencies [b4dbe07]
  - @tinycloud/web-sdk-wasm@2.0.1

## 3.30.0

### Minor Changes

- 505d377: Team spaces: a space folder shared with every member of an org. `createTeamSpace({ org: { issuerDid, descriptorDigests: { paid, free } }, claims? })` on `TinyCloudNode` and the web SDK registers a credential policy over `shared/` of an owned space and returns a `TeamSpace` handle. A member calls `joinTeamSpace({ teamSpace, credential })` with their org-membership credential and then reads all of `shared/` and writes under `shared/<their EIP-55 address>/`. The admin keeps access through space ownership; claims such as `role` only narrow who is admitted.

  `grantCredentialAccess({ requirement, issuerDid, contentSource, capabilities })` is the general form: it signs a Policy/v2 for any credential requirement, publishes its two owner roots and registers it. Grants default to 30 days.

  `@tinycloud/sdk-core` adds `createOrgMembershipRequirement` (profile `tinycloud.org-membership/v1`, credential type `opencredentials.org-membership/v1`, 365-day freshness, paid and free admitted rows), `createXAccountCredentialRequirement` (`tinycloud.x-verification/v2`), the `writer-prefix` capability selector, `teamSpaceCapabilityCeiling`, `teamSpaceMemberCapabilities`, `signUnifiedPolicyV2` and `validateTeamSpace`. A policy's `issuerKid` is optional: without it any key of the issuer the node trusts is accepted. Org-membership credentials are admitted with an account (presentation v3); presentation v4 refuses them with `credential-profile-requires-account`. Capabilities naming one resource merge into one attenuation entry when their caveats match; overlapping actions are refused with `capability-duplicate`. Share recipients include `{ kind: "xAccount", xAccountId }`.

  Details: TC-1553

### Patch Changes

- Updated dependencies [505d377]
  - @tinycloud/sdk-core@3.30.0
  - @tinycloud/node-sdk@3.30.0

## 3.29.0

### Minor Changes

- 9886237: Add optional `resource` and `access` details to `NodeNotFoundError` and export `unregisteredSpaceNameFromError` in `@tinycloud/sdk-core` (and propagate route context from `@tinycloud/node-sdk`) so callers can identify owner-scoped spaces missing from a registered owner's v2 location record. In `@tinycloud/web-sdk`, `TinyCloudWeb` now recovers automatically on managed OpenKey sign-in and owned-space operations (`config.openkey.client` and `OpenKeyProvider`-compatible `config.provider`) by invoking `registerSpace`, invalidating cached registry verdicts/records, and retrying once.

  Details: TC-4650

### Patch Changes

- Updated dependencies [9886237]
  - @tinycloud/sdk-core@3.29.0
  - @tinycloud/node-sdk@3.29.0

## 3.28.2

### Patch Changes

- Updated dependencies [590ca82]
- Updated dependencies [776a5fc]
  - @tinycloud/web-sdk-wasm@2.0.0
  - @tinycloud/node-sdk@3.28.2

## 3.28.1

### Patch Changes

- 49130af: Support the reserved `biometrics/voiceprint/v1` deletable named key across `@tinycloud/sdk-services`, `@tinycloud/sdk-core`, `@tinycloud/node-sdk`, `@tinycloud/web-sdk`, and `@tinycloud/cli`.
  - `NamedKeyClient` treats `biometrics/...` paths as seeded (`deletable`) keys and fetches descriptors through authenticated key-describe calls rather than unauthenticated public gets.
  - Manifest expansion permits `tinycloud.encryption/decrypt` and `tinycloud.encryption/key.create` on exact `urn:tinycloud:encryption:<owner>:default/biometrics/voiceprint/v1` entries while refusing broader `biometrics/` prefixes or paths.
  - `tc --keys` refuses `biometrics` prefixes so CLI named-key grants cannot target the biometrics namespace.

  Details: TC-4655

- a77ec2b: Default `TinyCloudWeb` OpenKey flows to `popup` mode so authenticated users share their first-party OpenKey session across tabs and apps, while continuing to support explicit `mode: "iframe"` and `mode: "redirect"`.

  Details: TC-4603

- Updated dependencies [49130af]
  - @tinycloud/sdk-core@3.28.1
  - @tinycloud/node-sdk@3.28.1
  - @tinycloud/replica@0.4.23

## 3.28.0

### Minor Changes

- 3fa46e3: Envelope payloads are encrypted with WebCrypto AES-256-GCM and bind the envelope's `aad`: decrypting needs the same `aad`. Where `crypto.subtle` is missing, such as a plain-http origin, `@noble/ciphers` produces the same bytes. `EncryptionCrypto` gains optional `authEncryptAsync` and `authDecryptAsync`, and `aeadEncrypt` / `aeadDecrypt` are exported.

  Upgrading: envelopes already stored still open. An envelope written with `aad` by this version opens with this version or later, so upgrade everything that reads it.

  `encryptDescriptorCacheTtlMs` (new, on `TinyCloudNode`, `TinyCloudWeb`, `createNamedKeyClient` and `EncryptionService`) lets a run of encrypts reuse the key or network descriptor they last read, for up to one minute. The default, `0`, reads it for every encrypt.

  `@tinycloud/sdk-services/encryption` adds scope keys, opt-in: `ScopeKeyCache` unwraps one key for all the records under a path prefix and keeps it in memory for at most an hour, and `sealBinaryEnvelope` / `openBinaryEnvelope` store each record as raw bytes with a fixed 74-byte overhead. A scope key belongs to one delegation, space and prefix and carries an epoch for rotation. Secrets keep their own keys.

  Details: TC-1441

### Patch Changes

- Updated dependencies [3fa46e3]
- Updated dependencies [6154b4b]
  - @tinycloud/sdk-core@3.28.0
  - @tinycloud/node-sdk@3.28.0
  - @tinycloud/replica@0.4.22

## 3.27.1

### Patch Changes

- @tinycloud/node-sdk@3.27.1
- @tinycloud/replica@0.4.21
- @tinycloud/sdk-core@3.27.1

## 3.27.0

### Patch Changes

- be88189: Include `credentials`, `files-for-you`, and `messages` in `BOOTSTRAP_SPACE_NAMES` with canonical space manifests so v2 location records and TinyCloud One repair include all first-party spaces (`biometrics` remains excluded until explicit enrollment).

  Add `registry-publish` approval request support (`buildRegistryPublishApprovalSpec`, `checkRegistryPublishResultBinding`) to `@tinycloud/share-envelope/links` and wire OpenKey approval-link signing (including `--timeout` and pending-request resumption) into `tinycloud registry publish` so OpenKey profiles can sign and publish v2 location records from the CLI without raw private keys.

  Details: TC-4650, TC-4651

- Updated dependencies [be88189]
  - @tinycloud/sdk-core@3.27.0
  - @tinycloud/node-sdk@3.27.0
  - @tinycloud/replica@0.4.20

## 3.26.0

### Minor Changes

- ee11fa0: Align local-node defaults and fail-closed personal-node routing for web and desktop apps:
  - Change `DEFAULT_LOCAL_NODE_URL` to `http://127.0.0.1:8081` and add LAN HTTPS derivation and ranking helpers (`deriveLocalLinkCandidatesFromRemoteUrl`, `extractLocalLinkCandidatesFromRecordV2`, `rankReachableDestinations`, `classifyNodeTransport`, `DEFAULT_LOCAL_LINK_PORT`) for `*.tinycloud.link` and `*.local.tinycloud.link` nodes, plus v2 registry record discovery in `discoverLocalTinyCloudNode`.
  - Add `NodeUnreachableError` (`code: "node_unreachable"`) and `onChainResolver` support on registry lookup policy so registered owners and explicit local-node configurations fail closed when reachable hosts are offline instead of falling back to `node.tinycloud.xyz`.
  - Prefer verified `*.local.tinycloud.link` LAN HTTPS over remote `*.tinycloud.link` at sign-in and resource routing, allow multi-host sign-in when at least one verified host responds, evict stale LAN shortcuts on failure, and expose `activeNodeInfo` across `NodeUserAuthorization`, `TinyCloudNode`, and `TinyCloudWeb`.
  - Activate a session on every node it needs: redundant hosts of the same space fail over to each other (and a LAN shortcut falls back to its remote origin), each requested space and the encryption node must activate, a node serving several spaces is activated once, and a required space or encryption node that cannot be reached surfaces `PartialNodeWriteError`. Derived `*.local.tinycloud.link` probes are bounded by `LOCAL_LINK_PROBE_TIMEOUT_MS` at both sign-in and session activation.

  Details: TC-1443, TC-1444

### Patch Changes

- Updated dependencies [ee11fa0]
  - @tinycloud/sdk-core@3.26.0
  - @tinycloud/node-sdk@3.26.0
  - @tinycloud/replica@0.4.19

## 3.25.2

### Patch Changes

- 776a5fc: Align `@tinycloud/web-sdk`'s bundled WASM and the vendored capability registry with tinycloud-node release v1.26.41 (commit `f8463322`).
  - `@tinycloud/web-sdk`: bundles the v1.26.41 browser WASM (`dist/index.mjs` drops from 4,437,463 to 4,071,839 raw bytes; 1,380,526 to 1,269,012 bytes gzip -9 under Node zlib). `invoke` signs invocations with a 120-second default expiry (was 60), and session signatures with recovery id 0/1 produce the same delegation CID as 27/28.
  - `@tinycloud/bootstrap`: re-vendors `CAPABILITY_REGISTRY` from `tinycloud-node@f8463322` and adds the `tinycloud.encryption/key.*`, `tinycloud.encryption/member.admit`, `tinycloud.space/delete`, `tinycloud.space/retire-owner` and `tinycloud.resource/*` actions (typed on `ENCRYPTION` and `SPACE`).
  - `@tinycloud/sdk-services`: isolates and lazily initializes `grantableActions` and `capabilityServices` in `capabilityErrors.ts` so entrypoints that do not call `validatedCapabilityOf` or `parseCapabilityResource` tree-shake `CAPABILITY_REGISTRY`.
  - `@tinycloud/cli`: updates `GRANTABLE_ACTIONS` and `CAPABILITY_SERVICES` in `output/errors.ts` (and rebuilt `dist/`) to match the v1.26.41 capability registry.

  Details: TC-4681
  - @tinycloud/sdk-core@3.25.2
  - @tinycloud/node-sdk@3.25.2
  - @tinycloud/replica@0.4.18

## 3.25.1

### Patch Changes

- @tinycloud/node-sdk@3.25.1
- @tinycloud/replica@0.4.17
- @tinycloud/sdk-core@3.25.1

## 3.25.0

### Minor Changes

- 590ca82: BREAKING: DataVault always uses your encryption network; `vault.unlock(signer)` and key grants via `.well-known/vault-pubkey` are removed.

  The vault is ready as soon as you sign in: `put`, `get`, `head`, `list`, `delete` and `getShared` work with no extra step. `DataVaultService` takes `{ spaceId, encryption, tc: { kv } }`, and `encryption` is required.

  Removed from the public API:
  - `vault.unlock`, `vault.lock`, `vault.clearCache`, `vault.isUnlocked`, `vault.publicKey`, `vault.grant`, `vault.reencrypt`, `vault.revoke`, `vault.listGrants` and `vault.resolvePublicKey`.
  - `secrets.unlock`, `secrets.lock` and `secrets.isUnlocked`, and the `getUnlockSigner` option of the Node and web secrets services.
  - `createVaultCrypto`, `VaultCrypto`, `WasmVaultFunctions`, `VaultGrantOptions`, `VaultPublicSpaceKVActions`, `VaultVersionConfig` and `CURRENT_VAULT_VERSION`, and the `keyRotation` option of `DataVaultConfig`.
  - The `vault_derive_key` WASM binding.
  - The `tc vault unlock` CLI command; the other `tc vault` commands no longer unlock first.

  Reading a `vault/<key>` entry stored as a `{ data, metadata }` record returns an `UNSUPPORTED_FORMAT` error that names the entry. Delete it and store the value again with `vault.put`.

  Upgrading: remove `vault.unlock(...)` and `secrets.unlock(...)` calls. To share an entry, give the reader a delegation that covers the entry and decrypt on your encryption network; the reader opens it with `vault.getShared`.

  Details: TC-2518

### Patch Changes

- Updated dependencies [590ca82]
  - @tinycloud/sdk-core@3.25.0
  - @tinycloud/node-sdk@3.25.0
  - @tinycloud/replica@0.4.16

## 3.24.1

### Patch Changes

- 98332e0: Default `TinyCloudWeb` OpenKey flows to embedded (`iframe`) mode and forward `mode` through `beginTinyCloudSignIn` and `supportsTinyCloudSignIn`.

  Details: TC-4603, TC-1977

- Updated dependencies [98332e0]
  - @tinycloud/node-sdk@3.24.1

## 3.24.0

### Patch Changes

- 6ce2532: The SDKs no longer load `siwe` or `ethers`. `SiweMessage` now comes from `@tinycloud/sdk-core`, which builds and parses messages with `@spruceid/siwe-parser` and verifies signatures with the noble code it already ships. Its messages are byte-identical to `siwe` 3.0.0's, and a test compares the two. `verify()` keeps the same options and error types. `sdk-core` also exports `generateNonce`.

  Effect: importing `@tinycloud/sdk-core` or `@tinycloud/node-sdk` no longer pulls in ethers (about 170 ms of module loading in Node), the web-sdk bundle drops its ethers v5 copy (about 357 KB raw, 123 KB gzip), and node-sdk's dist roughly halves. `PrivateKeySigner` derives its address with noble, and an invalid private key now throws.

  Details: TC-4653

- 9d81d31: Vault crypto (AES-256-GCM, HKDF-SHA256, SHA-256, X25519, random bytes) now runs in JavaScript with the `@noble/*` libraries the SDK already ships, instead of the `vault_*` exports of the WASM module. The output bytes are the same; known-answer tests recorded from the WASM check this on Bun, Node, Chromium and WebKit. It also works on plain-http origins, where `crypto.subtle` is missing. Byte arguments must be `Uint8Array`s (a `Buffer` is one); other values throw. New export: `jsVaultFunctions`. This lets the next `tinycloud-sdk-wasm` release drop its vault code.

  Details: TC-4656

- Updated dependencies [6ce2532]
- Updated dependencies [9d81d31]
  - @tinycloud/sdk-core@3.24.0
  - @tinycloud/node-sdk@3.24.0
  - @tinycloud/replica@0.4.15

## 3.23.0

### Minor Changes

- 84e1233: Ask for voiceprint access when the user signs in with OpenKey, and call the biometrics API with the session key.
  - A manifest can carry a `biometrics` block: `modality: "voiceprint"`, `actions` (`"enroll"` and/or `"match"`), `purpose`, `retention`, `exported: false`, `audioStored: false`, an optional `durationSeconds` (60 to 31536000, default 2592000) and an optional `legalEntity`. `validateManifestBiometrics` checks it.
  - Biometric permission entries are not part of the sign-in ReCap. `splitManifestBiometrics` merges `tinycloud.biometrics.voiceprint/match` and `/enroll` into `biometrics.actions`.
  - The OpenKey `authorizeTinyCloud` request carries `biometrics` only when the manifest has the block. The result's `biometrics` is surfaced as `biometricsGrant` on `TinyCloudNode` and `TinyCloudWeb`. A declined grant, an error result or no grant leaves the sign-in unchanged.
  - `tcw.biometrics()` and `node.biometrics()` return a client with `enroll`, `match`, `status` and `revoke`. Each one POSTs JSON to the grant's `invokeUrl`, with a session-key invocation in `Authorization`. `createBiometricsClient` is the same client built from explicit inputs.
  - A grant's `invokeUrl` must be on the OpenKey API origin: `https://api.openkey.so` by default, or the one derived from `openkey.host` (web) or `openKeyHost` (node). `openKeyBiometricsInvokeOrigin(host)` returns it. Calls do not follow redirects. Each invocation's facts carry `audience`, the API origin. Requester text in the `biometrics` block must not contain control or format characters.
  - `@tinycloud/bootstrap`: `BIOMETRICS.VOICEPRINT_ENROLL` is added. `VOICEPRINT_MIN_DIM` is now 64.

  Details: TC-4603

### Patch Changes

- Updated dependencies [84e1233]
- Updated dependencies [4f50b13]
- Updated dependencies [58b3cf1]
- Updated dependencies [6f48ac3]
  - @tinycloud/sdk-core@3.23.0
  - @tinycloud/node-sdk@3.23.0
  - @tinycloud/replica@0.4.14

## 3.21.0

### Patch Changes

- a07a360: Grants last longer and renew on their own, while secrets stay short and renew only when the owner asks.
  - **Renewal leases on vault and secrets grants go to the end-to-end origin.** `admitOwnerRenewalLease` decided the origin from the lease, which only names the grant it renews (`urn:cid:...`), so a lease on a vault or secrets grant was admitted on `node.tinycloud.xyz`. It now decides from the renewed grant, and such a lease is checked and admitted only on `tee.node.tinycloud.xyz`.
  - **Scoped grants keep their renewal lease.** `tinycloud.auth.import` accepts an optional `renewal` (the owner lease OpenKey returns), checks that the owner signed it for exactly the imported grant, and stores it with the grant in `additional-delegations.json`. While the grant's signed term lasts nothing changes. Past it, replay installs the grant only until the end the node verifiably renewed it to (`activateValidatedRuntimeDelegation(..., { renewal })`, node-sdk `renewedRuntimeDelegationExpiry`); an ended or stopped renewal leaves the grant expired, not reported as broken. Installing a CACAO grant past its signed end needs a runtime that implements the new optional `verifySessionGrantForRenewal`; until `TinyCloudNode` does, such a grant is treated as expired.
  - **Hosted MCP per-tool grants last 30 days and renew.** `TC_MCP_DELEGATION_EXPIRY` now defaults to `30d` (production too), and a per-tool approval that reaches no secrets or decryption is signed as standing access with the 90-day lease, so OpenKey starts its renewal box ticked. The approved lease is admitted at the node and stored with the grant. A per-tool approval that reaches secrets or decryption (an encryption entry, or any entry in a `secrets` space, such as `tinycloud_secrets_get`) asks for `TC_MCP_SECRET_DELEGATION_EXPIRY` (new, default `1h`, at most `7d`) with no lease and no purpose; a lease its owner adds anyway is refused if longer than 30 days. A pending approval opened with the old ask is asked again.
  - **`tc auth login --manifest` lasts 7 days and renews.** Without `--expiry` a manifest sign-in asks for 7 days (was 1 hour) and the default 90-day lease. A leased sign-in that asks for no encryption or secrets is now signed as standing access, so OpenKey starts its renewal box ticked; beside encryption or secrets it stays a task with no default lease, and a named `--renew` is at most 30 days. A manifest that still asks for encryption (other than `builtin:share-publishing`'s Share decrypt) asks for 1 hour. `--device` sign-ins are unchanged (30 days, no renewal).
  - **A manifest's secrets are requested on their own.** `tc auth login --manifest` leaves the manifest's `secrets` block out of the sign-in and says how to ask for it, so one secret no longer makes the whole sign-in short and unrenewed. `tc auth request --grant --manifest <m> --secrets-only` asks for just that block. A `tc auth request --grant` that reaches secrets lasts 1 hour unless `--expiry` names longer, at most 7 days. The new `--renew <duration>` (approval links only; at most 30 days beside encryption or secrets) asks for a renewal lease, which is stored with the grant. Encryption entries in a manifest's `permissions`, such as Share publishing's `share/` decrypt, are not secrets and stay with the sign-in.
  - **OpenKey account setup's Skip is not a failure.** When `@openkey/sdk`'s `setupAccount` resolves `{ outcome: "skipped" }`, the Web SDK treats it like an owner who did not set the account up: a sign-in that needed setup ends with its `AccountSetupRequiredError` without asking OpenKey again, and `finishSetup()` resolves `false`. A signed-in session keeps working.

  Details: TC-4600

- Updated dependencies [a07a360]
- Updated dependencies [a07a360]
  - @tinycloud/sdk-core@3.21.0
  - @tinycloud/node-sdk@3.21.0
  - @tinycloud/share-sdk@1.8.0
  - @tinycloud/replica@0.4.11

## 3.20.0

### Minor Changes

- 089d081: `@tinycloud/sdk-core/registry-publication` adds `clearLocationRecordV2`, which replaces an owner's signed v2 registry record with an empty one (no servers, spaces or encryption service) at the next sequence. It signs and writes once, and returns the record only after an independent uncached read returns the same signed record. It returns `null` when the registry has no v2 record and none is remembered, and the existing record, unsigned, when it is already empty. A record that changed during review, a remembered sequence or revision that moved, a failed or mismatched write or read-back, and an abort all throw; nothing is retried.

  `@tinycloud/web-sdk` adds `TinyCloudWeb.clearOwnerRegistryRecord()`, returning `"cleared"`, `"already-empty"`, `"absent"`, `"needs-one"` or `"unavailable"` (exported as `RegistryClearOutcome`). It signs only from TinyCloud One and Home, with the wallet or OpenKey owner key, and refuses a sign-out or account switch that happens before the write. It changes only the v2 record; v1 records and copies already made elsewhere are not affected.

  Details: TC-3628

### Patch Changes

- 92638c2: `TinyCloudWeb.ensureOwnerRegistryRecord({ signer })` can publish from a restored session whose wallet provider cannot sign. The supplied callback signs the owner's record for this call only; it does not replace the session or change the usual wallet and OpenKey fallback when omitted.

  Details: TC-4577

- Updated dependencies [fc157ea]
- Updated dependencies [089d081]
  - @tinycloud/node-sdk@3.20.0
  - @tinycloud/sdk-core@3.20.0
  - @tinycloud/replica@0.4.10

## 3.19.1

### Patch Changes

- 065d32d: Skip the SDK permission request dialog whenever OpenKey is used, including OpenKey clients with external-wallet or unconnected keys, OpenKey EIP-1193 providers, OpenKey callback signing strategies, restored OpenKey sessions, and runtime permission signers bound on an OpenKey session. Plain injected wallets and custom non-OpenKey signers on non-OpenKey sessions continue to show the SDK permission request dialog.

  Details: TC-4343

## 3.19.0

### Minor Changes

- 29d492f: Add `tcw.inspectOwnerRegistryRecord()` and `tcw.repairOwnerRegistryRecord()` for an owner whose registry record is missing account spaces or the encryption node, such as a first record published by an earlier `ensureOwnerRegistryRecord` that listed only the session's space. The router treats a registered record as complete, so every space it leaves out stops working.

  `inspectOwnerRegistryRecord()` only reads the record and returns `"complete"`, `"incomplete"`, `"absent"` or `"unavailable"`. `repairOwnerRegistryRecord()` asks for one owner signature, and only on TinyCloud One or Home, when something is missing. It adds each missing account space, read-write, on the record's node, and sets that node as the encryption node if the record has none. Nothing already in the record is removed or changed. If the record changed since it was read, nothing is signed. It returns `"repaired"`, `"already-complete"`, `"absent"`, `"needs-one"` or `"unavailable"`. The new `OwnerRegistryRecordState` and `RegistryRepairOutcome` types are exported from the package root. Neither method throws.

  Details: TC-3891

### Patch Changes

- 29d492f: The owner registry record that `ensureOwnerRegistryRecord` creates on TinyCloud One or Home lists every account space (`default`, `applications`, `account`, `secrets`, `public` and `agents`) on the active node and names that node as the encryption node, as OpenKey's account setup does. It listed only the signed-in session's space and no encryption node. The router treats a registered record as complete, so for an account whose first record came from this path, every other space and encryption failed with `NodeNotFoundError`. If the session's space is not one of those six it is listed too.

  Accounts that already got a one-space record need it republished with the full space list; this change does not repair existing records.

  Details: TC-3891

## 3.18.0

### Minor Changes

- 9bdf39a: Offer account setup to an owner who signed in without an account record. When OpenKey sign-in succeeds through the hosted-owner check (the registry has no record for the owner, and the default node hosts their own space), the owner is offered a way to create a record:
  - **Toast:** web-sdk shows a toast, "Finish setting up your TinyCloud account", with a "Set up" button. The click opens OpenKey's account setup for the signing key.
  - **Never blocks:** nothing opens by itself, and the sign-in and its session are not held up. The toast stays until the owner clicks it or closes it.
  - **Event for apps with their own UI:** `on("account.setup.pending", handler)` gets `{ address, finishSetup() }`; call `finishSetup()` from the owner's click. While any handler is subscribed, the SDK shows no toast of its own.
  - **Who is offered it:** only a managed OpenKey key of the signed-in owner. Registered owners, and owners the hosted-owner check refuses, keep their current paths.

  node-sdk adds `accountSetupPending`: true while the session stands on a proven hosted-owner check.

  Details: TC-4344

### Patch Changes

- Updated dependencies [6335d4c]
- Updated dependencies [9bdf39a]
  - @tinycloud/node-sdk@3.18.0

## 3.17.0

### Minor Changes

- 472a401: On a third-party site, signing in with OpenKey no longer stops at `AccountSetupRequiredError` when the owner has no registry record and OpenKey can set the account up. `signIn()` opens OpenKey's account setup page, using `setupAccount()` from `@openkey/sdk` 0.13.0-beta.5 or later. The owner sets the account up there, and the sign-in then runs again: it reads the registry afresh and asks OpenKey to approve. In popup mode, if the browser blocks that approval popup (the owner's clicks went to OpenKey's window), the SDK asks once more in OpenKey's frame.

  Setup is offered for two refusals, and only for a managed OpenKey key that matches the account signing in:
  - the registry's refusal, which comes before OpenKey is asked to approve anything
  - the hosted-owner check's refusal, which comes after the approval: the app asks only for its own `applications` space, and the default node does not host that space. The sign-in after setup needs the owner's approval a second time.

  `signIn()` still rejects with the same `AccountSetupRequiredError` when:
  - the owner cancels, or setup doesn't finish
  - the key is a wallet key (those are set up in TinyCloud One)
  - the OpenKey client has no `setupAccount`
  - any other refusal comes after OpenKey's approval

  Details: TC-4344

### Patch Changes

- 1ff5441: Opening the permission prompt loads about 50 KB, because the prompt uses the copy of the SDK the page has loaded.

  Details: TC-4294

## 3.16.0

### Minor Changes

- 2cb453f: A sign-in that declares no `manifest`, `capabilityRequest` or `defaultActions` asks only for the app's own folder: KV (get, put, del, list, metadata) and SQL (read, write) under `applications/<app id>/`, plus capabilities read on `applications`, for 7 days. The app id is the sign-in domain reversed (`notes.example.com` → `com.example.notes`), or `node.app` for a Node client without a `domain`. It doesn't get the whole primary space, the secrets vault, account registry entries, the public space or the encryption network, and it logs one console warning per sign-in. `@tinycloud/server`'s `createServerIdentity` without a `manifest` gets the same folder.

  Sessions, app delegations and bootstrap sessions default to 7 days, with or without a manifest. A manifest's `expiry` doesn't set the session length; set `sessionExpirationMs` for a longer session.

  Upgrading: the default was 30 days. Apps that relied on it, including apps with a manifest such as Share's library sign-in, set `sessionExpirationMs` to keep 30 days.

  Owner tools that need every action on their own space pass `...ownerFullAccess(space)` (new, from `@tinycloud/sdk-core` and `@tinycloud/node-sdk`) in the `TinyCloudNode` config; `defaultActions` is a `TinyCloudNode` option.

  A wallet-mode `TinyCloudNode` runs its calls on its own session from the first sign-in: the sessions it signs to set up a new account are used only for that setup, so the manifest bounds what the app can do.

  `createEncryptionNetwork` returns a network that already exists without asking to create it, so calling it for the network account setup created needs no `network.create` in the manifest.

  Details: TC-3443

- 895bfdc: When OpenKey signs a permission request, `requestPermissions` shows no SDK prompt, and OpenKey's approval screen shows the request. The sign request carries the app's name and, for a request made for another app, that app's name (`onBehalfOf`). OpenKey shows them beside the requesting site as the app's own claim, and the signed message doesn't include them. `setRuntimePermissionSigner(signer, { openKey: true })` marks a custom signer as OpenKey's and passes it that display text as the second argument of `signMessage`. Set `openKey: true` only for a signer that shows its own approval screen for every request. The SDK prompt shows for wallets, for signers not marked as OpenKey, for OpenKey clients that don't accept the display text and for an OpenKey key held in an external wallet.

  Details: TC-3704

- d382af8: Signing out asks each TinyCloud node the session used to stop accepting its session key and the keys created while setting up the account. Sign-out on this device finishes without waiting for the nodes. A node counts as done only when it confirms it recorded this; a node that can't be reached or doesn't support it keeps accepting those keys until the latest grant they hold ends, which can be after the session expires if the session was renewed or holds a longer delegation. `nodeSignOutStatus()` on `TinyCloudNode` and the web SDK resolves when the node calls finish and lists the nodes that confirmed (`confirmed`), had nothing to record (`nothingToRecord`) and didn't confirm (`notConfirmed`, each with a reason: unreachable, refused, unsupported or failed).

  Only the instance that set up the account holds its setup keys. After a reload, sign-out can't send them, and they expire on their own (7 days by default). Access the user gave apps and agents before signing out stays until they remove it in Settings.

  Details: TC-3443

- ba48c9a: `tcw.ensureOwnerRegistryRecord()` publishes the owner's registry location record from TinyCloud One, so the owner's next sign-in to a third-party app accepts the account. The host app calls it, for example from TinyCloud One's `?finish-setup=registry` link. It asks the owner to sign, in their wallet or OpenKey, only when the registry has no record for them. On any other host, or when OpenKey refuses to sign the record, an owner with no record gets `"needs-one"`. Send them to `AccountSetupRequiredError.setupUrl`, then have them sign in to the app again. The record lists the SDK's verified active node for the owner's primary space. It's published only when the registry has no record for the owner, and an existing record is never overwritten. `onRegistryPublishError` is notified of failures.

  `AccountSetupRequiredError`'s default message names TinyCloud One and ends with the error's `setupUrl`, the address where the person finishes setting up their account.

  `setupUrl` is `https://tinycloud.one/?finish-setup=registry`, so TinyCloud One opens its finish-setup step.

  Upgrading: an app that matches the message text or compares `setupUrl` with a fixed address should check `instanceof AccountSetupRequiredError` and send the person to `setupUrl` as given.

  `signLocationRecordV2` accepts a wallet signature whose recovery byte is 0 or 1, as some hardware wallets return, and records it as 27 or 28.

  Details: TC-3547

- 2790836: Permissions an app asks for while it's open stay approved after the page reloads, for as long as each approval lasts. Each app keeps only what was approved for that app; another app asking for the same access gets its own request. Only approvals for key-value, SQL and file access in one space are kept; the app asks again for any other approval after a reload. Requests that decrypt data, create keys, touch the secrets space, carry conditions or use a service other than key-value, SQL, files or delegation don't offer "Don't ask again for 30 days"; each one is approved on OpenKey's screen. Sign-in permissions are unchanged.

  `hasPermissions(entries)` reports whether current approvals cover the given entries. With `{ onBehalfOf: appId }`, it counts only the session's sign-in permissions and approvals given for that app. `permissionsReady()` resolves once approvals kept before a reload are active again, or after 4 seconds at most; it never rejects, and an approval still being restored by then counts as not held.

  Details: TC-3549

- 778e1e2: A manifest permission path can hold the token `{owner}`, which resolves to the signing account's `did:pkh:eip155:<chain id>:<checksummed address>` at sign-in. The digest sent to OpenKey covers the manifest as published, with the token in place, so one published manifest serves every account. A manifest without the token sends the same request and digest as before. The token is accepted only inside `permissions[].path`; anywhere else (a name, a key, a space, an additional delegate) the sign-in is refused before OpenKey is asked. `@tinycloud/sdk-core` exports `resolveManifestOwner`, `manifestUsesOwnerPlaceholder` and `MANIFEST_OWNER_PLACEHOLDER`, and the presentation envelope may carry an `owner` hint that OpenKey checks against the owner it derives itself. A restored web session resolves the token with its own address and chain id.

  Details: TC-3731

- 171a7b3: Opted-in writes seal each secret to its own key, `secrets/<name>` (or `secrets/scoped/<scope>/<name>`), so one secret can be shared without the others. The content key is wrapped once, to that key only. Pass `{ namedKey: true }` to SDK `secrets.put`, or set `TC_SECRETS_NAMED_KEY_WRITES=1` for `tc secrets put`. Without opt-in, writes seal to the network key. Node support alone does not change the write format. Readers open both formats with the corresponding grant, including network-wrapped secrets written without AAD. A reader holding only one secret's key gets `legacy_envelope` / `LEGACY_ENVELOPE` for a network-wrapped copy. `secretKeyPath`, `parseSecretKeyPath` and `secretReadPermissions` build the exact key and grant.

  `vault.resealToKey(key, keyPath, { dryRun })` moves one record onto its own key: it seals a new copy, checks it opens to the same bytes, and overwrites only if the record is unchanged (`ifMatch`). Any failure keeps the old copy.

  Upgrading (node-sdk): `secrets.get` and `secrets.getEntry` ask the wallet for missing authority only with `requestPermission: true`. Pass it for a read the user started. Without a live grant on the secret's own key the read is `DECRYPT_DENIED` with `permissionHint` naming that key, and a node refusing that key gives the same code. `namedKeyOnly: true` opens only a copy sealed to the secret's own key. Both are on the new `SecretGetOptions`. `put`, `delete` and `list` ask without the flag.

  web-sdk keeps approved grants for one secret's own key across reloads, like panel grants. In web-sdk, `secrets.get` and `secrets.getEntry` with `requestPermission: true` ask the page's permission prompt for exactly that key on the space's own network, then read once more. That prompt always shows, even after "don't ask for 30 days". A declined or closed prompt returns `PERMISSION_DENIED`, and the next opted-in read shows the prompt. Without the flag they never ask. A node-sdk node restored without a signer reports that it can't ask for authority.

  A runtime grant or a `delegateTo` delegation on a secret's own key (or keys under `secrets`) lasts 1 hour unless an expiry is asked, is capped at 7 days, and ends no later than the session; the returned `delegation.expiry` is the expiry signed. Other `delegateTo` delegations, network-root decrypt included, keep the 7-day default. node-sdk exports the limits as `SECRET_KEY_GRANT_DEFAULT_MS` and `SECRET_KEY_GRANT_MAX_MS`, and `secretKeyGrantExpiryMs(expiry)` applies them. Secret names and scopes are limited to 64 characters (`MAX_SECRET_NAME_LENGTH`, `MAX_SECRET_SCOPE_LENGTH`); a longer one is `INVALID_INPUT`. `resealToKey` throws unless `keyPath` is the record's own secret key.

  `delegateTo` of a secret's key needs that key in the signed session: sign in with an explicit `capabilityRequest` that includes `<network>/secrets/` (decrypt, key.create). The default sign-in does not include it. `delegateTo` refuses any `secrets` path that is not one secret's exact key.

  An opted-in write to a node without `encryption-named-keys-v1` returns `NAMED_KEYS_UNSUPPORTED` (`service: "secrets"`) before any secret permission request, grant or write. An expired session's sign-in may run first. `tc secrets put` exits 11 for that code. Default network-wrapped writes and reads of existing secrets do not require the feature. `NAMED_KEYS_UNSUPPORTED`, `NAMED_KEYS_UNSUPPORTED_MESSAGE` and `namedKeysUnsupportedResult()` are exported from sdk-services and sdk-core, and `TinyCloudNode.namedKeysSupported()` reports the node's answer. A node without the feature receives a sign-in request without per-secret key entries; that request retains its other entries, including bare-network decrypt. Sign-in checks `/info` once before building a request that names secret keys.

  When the node's features can't be checked, an opted-in write returns `NAMED_KEYS_CHECK_FAILED` (`service: "secrets"`, `meta.retryable: true`) before any secret permission request, grant or write. An expired session's sign-in may run first. `tc secrets put` exits 6 for that code. `NAMED_KEYS_CHECK_FAILED`, `NAMED_KEYS_CHECK_FAILED_MESSAGE` and `namedKeysPutRefusal(supported)` are exported from sdk-services and sdk-core.

  Upgrading: a secret stored under a name or scope longer than 64 characters can't be read, written or deleted through `get`, `put` or `delete`. It is not hidden: `listAll()` returns it with `nameTooLong: true` and/or `scopeTooLong: true` (the scope as stored), and `list()` includes its name. A `put` of a name over 64 characters returns `INVALID_INPUT` ("This secret wasn't saved: its name is N characters, and names can be at most 64. Choose a shorter name.") before any secret permission request, grant or write, and `tc secrets put` prints the same words with exit 2. `parseStoredSecretCatalogKey`, `secretNameTooLongMessage` and `secretNameTooLongRefusal(name)` are exported from sdk-services and sdk-core; `parseSecretCatalogKey` returns nothing for such a key. Self-hosted owners who hold such a secret can rename it with the previous CLI first.

  The unscoped secret name `SCOPED` is reserved: its key, `secrets/scoped`, is the parent of every scoped key, so `secretKeyPath`, `resolveSecretPath` and the calls built on them throw `Secret name "SCOPED" is reserved.` and the services return `INVALID_INPUT`. Upgrading: a secret stored under the unscoped name `SCOPED` can't be read, written or deleted through `get`, `put` or `delete`. A secret named `SCOPED` inside a scope is not affected.

  Details: TC-3801

- 52f7d4c: `keys.encrypt` accepts a caller-verified public key descriptor for a named key and seals to it without contacting the node. The descriptor must match the network and key path. Seeded keys need a descriptor marked active and deletable. The caller verifies its origin and freshness. `descriptor` cannot be used with `ensureKey: true`.

  `BOT_HISTORY_KEY_PATH` is reserved for TinyChat bot history. The `tinychat-bot-history` scope cannot hold secrets. A runtime permission request can grant decrypt or key creation on that exact key, and the web SDK keeps an approved grant for that key across reloads in the same session.

  Details: TC-3823

- 24909ee: The permission prompt from `requestPermissions` says exactly what each requested permission grants, in one plain line built from the request itself: the exact resource, each action and how long it lasts. For example, a request for `decrypt` and `key.create` on one secret's key for 7 days reads "Create and decrypt with the key secrets/scoped/tinychat-bot-history/bot-history (only this key), for up to 7 days." A request on one key or key prefix shows only that key or prefix, without network-wide labels; a request on a whole encryption network says it is the whole network. An action the prompt has no words for is shown by its name.

  `requestPermissions` takes a new optional `caption` (a string): the app's own short label for the request, such as "TrustBot's chat history". The prompt shows it as plain text beneath the derived line, as "Label from <app>: …", and never in its place. It is folded to one line and cut to 120 characters. A signer that shows the request itself (OpenKey) does not show it.

  Details: TC-4222

### Patch Changes

- 7d438ee: Account index writes are sent only when the session can write the index (`tinycloud.sql` write and schema on the account database). A session without that access skips the index writes. Account reads and writes through the registry records don't depend on that access.

  Details: TC-3688

- acb3dd2: An app whose host contains a line break signs in and gets a folder named `o_` and 16 hex characters, like any other host that isn't a domain name.

  Details: TC-3930

- fbdbaa7: An app that signs in without a manifest gets a folder named by its domain and port: `notes.example.com:8443` gets `applications/com.example.notes_8443/`, and ports 80 and 443 add nothing. A host that isn't a domain name, such as an IPv6 address, gets a folder of its own named `o_` and 16 hex characters. Apps with no domain share one folder and log, once, how to get their own.

  An app that used 3.14.0-beta.5 on another port with no manifest gets a new folder: data it saved in that beta is in the folder without the port, such as `applications/com.example.notes/`.

  Details: TC-3443

- 88c6609: The permission prompt shows the description an app sets on each requested permission as the first line of that permission, in small muted text above the built-in text and the technical details. The description is shown as plain text, with line breaks and runs of spaces folded into single spaces, and cut to 140 characters; a longer one ends with "…" and is shown whole in the technical details. A permission without a description shows only the built-in text and the technical details.

  The prompt shows invisible operators (U+2060 to U+2064) and tag characters (U+E0000 to U+E007F) as visible escapes such as `\u{E0041}`, as it does for other hidden characters, and the app's caption drops them.

  Details: TC-4323

- 8bfd1d1: The permission prompt can name the app a request is for (`onBehalfOf`) and can hide the "Do not show me again for 30 days" option.

  Details: TC-3448

- 878291c: Successful sign-in results identify the secret key resources omitted when the node does not advertise `encryption-named-keys-v1`. Web sign-in preserves the existing session fields. Node sign-in methods still resolve to `undefined` when there is no warning; their return type is `Promise<SignInResult | void>`, so explicit `Promise<void>` annotations on the result need updating.

  Details: TC-3975

- 18a0e38: Browser sign-in through OpenKey's versioned approval works in bundles that do not provide Node's `Buffer`. `extractRecapAttenuations` decodes the signed message's recap with `atob` and `TextDecoder`; a recap payload that is not valid base64 is refused with the error "Failed to decode urn:recap: payload".

  Details: TC-3639

- 81884ce: A share link's host is used when the owner has no registry record and the host is a known TinyCloud node: a production node, or a host the recipient configured (`host`, `newUserHost` or `tinycloudFallbackHosts`). Share links to owners without a registry record open from recipients that have no `newUserHost`, including `TinyCloudWeb.receiveShare`. The owner's registry record decides whenever it exists, and v2 shares and receives that delegate to the current session don't use the link host. `@tinycloud/sdk-core` exports `isKnownTinyCloudNode`, and `SharingService` takes an optional `receivedHostHintTransport` callback that `TinyCloudNode` supplies.

  Details: TC-3661

- 71da2dd: Users can sign in to TinyCloud Explorer at `https://explorer.tinycloud.xyz` even if the owner has no location registry record. OpenKey handles account setup. Other origins do not gain this access.

  Details: TC-3862

- 9919d97: `hasPermissions` and `hasRuntimePermissions` recognize exact secret-key permissions signed in the session, even when the same session has a bare encryption-network grant. An exact key does not cover a different key, a broader prefix or an unsigned action.

  Details: TC-3969

- 9919d97: Secrets permission checks use the signed-in owner's resolved manifest when the app declares an encryption path with `{owner}`. The template remains unchanged for sign-in. Apps can read secrets sealed to the network key and write secrets without asking again for permissions already granted.

  Details: TC-3971

- f2ce056: Apps can request additional permissions after restoring a session with a verified renewal. The new permissions end by the time the restored session expires.

  Details: TC-4028

- 8347233: To check whether your app is affected by `ACCOUNT_SETUP_REQUIRED` on web-sdk 3.12.0 or 3.13.0, search your app's built JavaScript for `requireExistingAccount:!`. If you find it, look at the `FIRST_PARTY_ORIGINS` list beside it. If your app's own origin is not in that list, owners who have no registry record cannot sign in to your app. Your app's manifest and abilities make no difference. Upgrade to 3.16.0: owners whose account is hosted on the default node can then sign in, as long as your app asks only for its own `applications` space.

  Details: TC-4082

- 644ee1f: A third-party app can sign in for an owner whose account is hosted on the default node (`https://node.tinycloud.xyz`) but has no registry record, instead of failing with `ACCOUNT_SETUP_REQUIRED`. This applies only when the app asks for nothing beyond its own `applications` space and holds an uncaveated `tinycloud.kv/list` or `tinycloud.space/info` on it, with no other `tinycloud.space` ability and no ability ending in `create`. Data abilities such as `tinycloud.kv/put`, `tinycloud.kv/del` and `tinycloud.sql/write` don't stop it. After the owner's consent the SDK sends one `/delegate` to the default node and one read of that space (`kv/list` with limit 1, or `space/info`). A 2xx proves the space is hosted and sign-in continues. Any other answer returns `ACCOUNT_SETUP_REQUIRED`, clears the saved session and never sends a second `/delegate`; a network error, timeout or 5xx during the check fails with a non-setup error and the same cleanup. When the `/delegate` may have been accepted (it was accepted, or the answer was a 5xx, a network error or a timeout), the SDK also sends one `/session/retire` to the default node so the node does not keep that session; this is best effort, and overlapping sign-ins can misattribute it (TC-4154). A `/delegate` the node refused (4xx) is only discarded locally. No account, space or registry record is created; the node may keep the delegation until it is retired or reaches its signed expiry. The same read runs once when a restored session of such an owner first needs a route; a restored session the read refuses is removed from storage. Configured hosts are never used. Registered, first-party and unavailable-registry sign-ins are unchanged.

  Breaking for TinyChat's native webview origins: `https://app.tinycloud.one` and `tinycloudone://app.tinycloud.one` are not first-party origins, so they get the third-party sign-in policy.

  Details: TC-4082

- 8347233: The permission prompt downloads about 280 KB (gzip) the first time it opens. 3.16.1 is planned to make this download smaller.

  Details: TC-4341

- f4c3a74: When OpenKey signs, `requestPermissions` skips the SDK's own "requesting additional permissions" prompt, and OpenKey's approval screen is the only one. This covers older OpenKey clients. A key that signs in an external wallet gets no OpenKey screen, so the SDK prompt shows, with the name of the app the request is made for. OpenKey used as a plain injected wallet, without `openkey` configured, shows the SDK prompt.

  Details: TC-4343

- 628be3c: User-facing text in the CLI and SDK names the product TinyCloud One. `AccountSetupRequiredError` sends people to https://tinycloud.one/ to finish setting up their account. The CLI README's feed section is titled "TinyCloud One feed" (anchor `#tinycloud-one-feed`), and `tinycloud feed --help` and the CLI auth skill say TinyCloud One.

  Upgrading: `AccountSetupRequiredError.setupUrl` is "https://tinycloud.one/". Code that compared it with "https://home.tinycloud.xyz/" needs this value.

  Details: TC-3659

- Updated dependencies [1955e41]
- Updated dependencies [d382af8]
  - @tinycloud/node-sdk@3.16.0
  - @tinycloud/web-sdk-wasm@1.8.0

## 3.14.0-beta.21

### Patch Changes

- Updated dependencies [03d49fe]
  - @tinycloud/sdk-core@3.14.0-beta.21
  - @tinycloud/share-sdk@1.7.0-beta.0
  - @tinycloud/node-sdk@3.14.0-beta.21

## 3.14.0-beta.20

### Patch Changes

- f2ce056: Apps can request additional permissions after restoring a session with a verified renewal. The new permissions end by the time the restored session expires.

  Details: TC-4028

- Updated dependencies [f2ce056]
- Updated dependencies [f2ce056]
  - @tinycloud/sdk-core@3.14.0-beta.20
  - @tinycloud/node-sdk@3.14.0-beta.20
  - @tinycloud/replica@0.4.7-beta.6

## 3.14.0-beta.19

### Patch Changes

- 71da2dd: Users can sign in to TinyCloud Explorer at `https://explorer.tinycloud.xyz` even if the owner has no location registry record. OpenKey handles account setup. Other origins do not gain this access.

  Details: TC-3862
  - @tinycloud/sdk-core@3.14.0-beta.19
  - @tinycloud/node-sdk@3.14.0-beta.19
  - @tinycloud/replica@0.4.7-beta.5

## 3.14.0-beta.18

### Patch Changes

- Updated dependencies [532d5eb]
  - @tinycloud/sdk-core@3.14.0-beta.18
  - @tinycloud/node-sdk@3.14.0-beta.18
  - @tinycloud/replica@0.4.7-beta.4

## 3.14.0-beta.17

### Minor Changes

- 52f7d4c: `keys.encrypt` accepts a caller-verified public key descriptor for a named key and seals to it without contacting the node. The descriptor must match the network and key path. Seeded keys need a descriptor marked active and deletable. The caller verifies its origin and freshness. `descriptor` cannot be used with `ensureKey: true`.

  `BOT_HISTORY_KEY_PATH` is reserved for TinyChat bot history. The `tinychat-bot-history` scope cannot hold secrets. A runtime permission request can grant decrypt or key creation on that exact key, and the web SDK keeps an approved grant for that key across reloads in the same session.

  Details: TC-3823

### Patch Changes

- Updated dependencies [52f7d4c]
  - @tinycloud/sdk-core@3.14.0-beta.17
  - @tinycloud/node-sdk@3.14.0-beta.17
  - @tinycloud/replica@0.4.7-beta.3

## 3.14.0-beta.16

### Patch Changes

- 9919d97: `hasPermissions` and `hasRuntimePermissions` recognize exact secret-key permissions signed in the session, even when the same session has a bare encryption-network grant. An exact key does not cover a different key, a broader prefix or an unsigned action.

  Details: TC-3969

- 9919d97: Secrets permission checks use the signed-in owner's resolved manifest when the app declares an encryption path with `{owner}`. The template remains unchanged for sign-in. Apps can read secrets sealed to the network key and write secrets without asking again for permissions already granted.

  Details: TC-3971

- Updated dependencies [9919d97]
- Updated dependencies [9919d97]
  - @tinycloud/node-sdk@3.14.0-beta.16

## 3.14.0-beta.15

### Minor Changes

- 171a7b3: Opted-in writes seal each secret to its own key, `secrets/<name>` (or `secrets/scoped/<scope>/<name>`), so one secret can be shared without the others. The content key is wrapped once, to that key only. Pass `{ namedKey: true }` to SDK `secrets.put`, or set `TC_SECRETS_NAMED_KEY_WRITES=1` for `tc secrets put`. Without opt-in, writes seal to the network key. Node support alone does not change the write format. Readers open both formats with the corresponding grant, including network-wrapped secrets written without AAD. A reader holding only one secret's key gets `legacy_envelope` / `LEGACY_ENVELOPE` for a network-wrapped copy. `secretKeyPath`, `parseSecretKeyPath` and `secretReadPermissions` build the exact key and grant.

  `vault.resealToKey(key, keyPath, { dryRun })` moves one record onto its own key: it seals a new copy, checks it opens to the same bytes, and overwrites only if the record is unchanged (`ifMatch`). Any failure keeps the old copy.

  Upgrading (node-sdk): `secrets.get` and `secrets.getEntry` ask the wallet for missing authority only with `requestPermission: true`. Pass it for a read the user started. Without a live grant on the secret's own key the read is `DECRYPT_DENIED` with `permissionHint` naming that key, and a node refusing that key gives the same code. `namedKeyOnly: true` opens only a copy sealed to the secret's own key. Both are on the new `SecretGetOptions`. `put`, `delete` and `list` ask without the flag.

  web-sdk keeps approved grants for one secret's own key across reloads, like panel grants. In web-sdk, `secrets.get` and `secrets.getEntry` with `requestPermission: true` ask the page's permission prompt for exactly that key on the space's own network, then read once more. That prompt always shows, even after "don't ask for 30 days". A declined or closed prompt returns `PERMISSION_DENIED`, and the next opted-in read shows the prompt. Without the flag they never ask. A node-sdk node restored without a signer reports that it can't ask for authority.

  A runtime grant or a `delegateTo` delegation on a secret's own key (or keys under `secrets`) lasts 1 hour unless an expiry is asked, is capped at 7 days, and ends no later than the session; the returned `delegation.expiry` is the expiry signed. Other `delegateTo` delegations, network-root decrypt included, keep the 7-day default. node-sdk exports the limits as `SECRET_KEY_GRANT_DEFAULT_MS` and `SECRET_KEY_GRANT_MAX_MS`, and `secretKeyGrantExpiryMs(expiry)` applies them. Secret names and scopes are limited to 64 characters (`MAX_SECRET_NAME_LENGTH`, `MAX_SECRET_SCOPE_LENGTH`); a longer one is `INVALID_INPUT`. `resealToKey` throws unless `keyPath` is the record's own secret key.

  `delegateTo` of a secret's key needs that key in the signed session: sign in with an explicit `capabilityRequest` that includes `<network>/secrets/` (decrypt, key.create). The default sign-in does not include it. `delegateTo` refuses any `secrets` path that is not one secret's exact key.

  An opted-in write to a node without `encryption-named-keys-v1` returns `NAMED_KEYS_UNSUPPORTED` (`service: "secrets"`) before any secret permission request, grant or write. An expired session's sign-in may run first. `tc secrets put` exits 11 for that code. Default network-wrapped writes and reads of existing secrets do not require the feature. `NAMED_KEYS_UNSUPPORTED`, `NAMED_KEYS_UNSUPPORTED_MESSAGE` and `namedKeysUnsupportedResult()` are exported from sdk-services and sdk-core, and `TinyCloudNode.namedKeysSupported()` reports the node's answer. A node without the feature receives a sign-in request without per-secret key entries; that request retains its other entries, including bare-network decrypt. Sign-in checks `/info` once before building a request that names secret keys.

  When the node's features can't be checked, an opted-in write returns `NAMED_KEYS_CHECK_FAILED` (`service: "secrets"`, `meta.retryable: true`) before any secret permission request, grant or write. An expired session's sign-in may run first. `tc secrets put` exits 6 for that code. `NAMED_KEYS_CHECK_FAILED`, `NAMED_KEYS_CHECK_FAILED_MESSAGE` and `namedKeysPutRefusal(supported)` are exported from sdk-services and sdk-core.

  Upgrading: a secret stored under a name or scope longer than 64 characters can't be read, written or deleted through `get`, `put` or `delete`. It is not hidden: `listAll()` returns it with `nameTooLong: true` and/or `scopeTooLong: true` (the scope as stored), and `list()` includes its name. A `put` of a name over 64 characters returns `INVALID_INPUT` ("This secret wasn't saved: its name is N characters, and names can be at most 64. Choose a shorter name.") before any secret permission request, grant or write, and `tc secrets put` prints the same words with exit 2. `parseStoredSecretCatalogKey`, `secretNameTooLongMessage` and `secretNameTooLongRefusal(name)` are exported from sdk-services and sdk-core; `parseSecretCatalogKey` returns nothing for such a key. Self-hosted owners who hold such a secret can rename it with the previous CLI first.

  The unscoped secret name `SCOPED` is reserved: its key, `secrets/scoped`, is the parent of every scoped key, so `secretKeyPath`, `resolveSecretPath` and the calls built on them throw `Secret name "SCOPED" is reserved.` and the services return `INVALID_INPUT`. Upgrading: a secret stored under the unscoped name `SCOPED` can't be read, written or deleted through `get`, `put` or `delete`. A secret named `SCOPED` inside a scope is not affected.

  Details: TC-3801

### Patch Changes

- Updated dependencies [171a7b3]
  - @tinycloud/sdk-core@3.14.0-beta.15
  - @tinycloud/node-sdk@3.14.0-beta.15
  - @tinycloud/replica@0.4.7-beta.2

## 3.14.0-beta.14

### Patch Changes

- Updated dependencies [979145a]
  - @tinycloud/replica@0.4.7-beta.1
  - @tinycloud/node-sdk@3.14.0-beta.14
  - @tinycloud/sdk-core@3.14.0-beta.14

## 3.14.0-beta.13

### Patch Changes

- Updated dependencies [3d5cd63]
  - @tinycloud/sdk-core@3.14.0-beta.13
  - @tinycloud/node-sdk@3.14.0-beta.13

## 3.14.0-beta.12

### Minor Changes

- 2790836: Permissions an app asks for while it's open stay approved after the page reloads, for as long as each approval lasts. Each app keeps only what was approved for that app; another app asking for the same access gets its own request. Only approvals for key-value, SQL and file access in one space are kept; the app asks again for any other approval after a reload. Requests that decrypt data, create keys, touch the secrets space, carry conditions or use a service other than key-value, SQL, files or delegation don't offer "Don't ask again for 30 days"; each one is approved on OpenKey's screen. Sign-in permissions are unchanged.

  `hasPermissions(entries)` reports whether current approvals cover the given entries. With `{ onBehalfOf: appId }`, it counts only the session's sign-in permissions and approvals given for that app. `permissionsReady()` resolves once approvals kept before a reload are active again, or after 4 seconds at most; it never rejects, and an approval still being restored by then counts as not held.

  Details: TC-3549

### Patch Changes

- Updated dependencies [2790836]
  - @tinycloud/node-sdk@3.14.0-beta.12

## 3.14.0-beta.11

### Patch Changes

- acb3dd2: An app whose host contains a line break signs in and gets a folder named `o_` and 16 hex characters, like any other host that isn't a domain name.

  Details: TC-3930

- Updated dependencies [acb3dd2]
  - @tinycloud/sdk-core@3.14.0-beta.11
  - @tinycloud/node-sdk@3.14.0-beta.11

## 3.14.0-beta.10

### Minor Changes

- 778e1e2: A manifest permission path can hold the token `{owner}`, which resolves to the signing account's `did:pkh:eip155:<chain id>:<checksummed address>` at sign-in. The digest sent to OpenKey covers the manifest as published, with the token in place, so one published manifest serves every account. A manifest without the token sends the same request and digest as before. The token is accepted only inside `permissions[].path`; anywhere else (a name, a key, a space, an additional delegate) the sign-in is refused before OpenKey is asked. `@tinycloud/sdk-core` exports `resolveManifestOwner`, `manifestUsesOwnerPlaceholder` and `MANIFEST_OWNER_PLACEHOLDER`, and the presentation envelope may carry an `owner` hint that OpenKey checks against the owner it derives itself. A restored web session resolves the token with its own address and chain id.

  Details: TC-3731

### Patch Changes

- Updated dependencies [778e1e2]
  - @tinycloud/sdk-core@3.14.0-beta.10
  - @tinycloud/node-sdk@3.14.0-beta.10

## 3.14.0-beta.9

### Minor Changes

- 895bfdc: When OpenKey signs a permission request, `requestPermissions` shows no SDK prompt, and OpenKey's approval screen shows the request. The sign request carries the app's name and, for a request made for another app, that app's name (`onBehalfOf`). OpenKey shows them beside the requesting site as the app's own claim, and the signed message doesn't include them. `setRuntimePermissionSigner(signer, { openKey: true })` marks a custom signer as OpenKey's and passes it that display text as the second argument of `signMessage`. Set `openKey: true` only for a signer that shows its own approval screen for every request. The SDK prompt shows for wallets, for signers not marked as OpenKey, for OpenKey clients that don't accept the display text and for an OpenKey key held in an external wallet.

  Details: TC-3704

## 3.14.0-beta.8

### Patch Changes

- fbdbaa7: An app that signs in without a manifest gets a folder named by its domain and port: `notes.example.com:8443` gets `applications/com.example.notes_8443/`, and ports 80 and 443 add nothing. A host that isn't a domain name, such as an IPv6 address, gets a folder of its own named `o_` and 16 hex characters. Apps with no domain share one folder and log, once, how to get their own.

  An app that used 3.14.0-beta.5 on another port with no manifest gets a new folder: data it saved in that beta is in the folder without the port, such as `applications/com.example.notes/`.

  Details: TC-3443

- Updated dependencies [fbdbaa7]
- Updated dependencies [fbdbaa7]
  - @tinycloud/node-sdk@3.14.0-beta.8
  - @tinycloud/sdk-core@3.14.0-beta.8

## 3.14.0-beta.7

### Minor Changes

- d382af8: Signing out asks each TinyCloud node the session used to stop accepting its session key and the keys created while setting up the account. Sign-out on this device finishes without waiting for the nodes. A node counts as done only when it confirms it recorded this; a node that can't be reached or doesn't support it keeps accepting those keys until the latest grant they hold ends, which can be after the session expires if the session was renewed or holds a longer delegation. `nodeSignOutStatus()` on `TinyCloudNode` and the web SDK resolves when the node calls finish and lists the nodes that confirmed (`confirmed`), had nothing to record (`nothingToRecord`) and didn't confirm (`notConfirmed`, each with a reason: unreachable, refused, unsupported or failed).

  Only the instance that set up the account holds its setup keys. After a reload, sign-out can't send them, and they expire on their own (7 days by default). Access the user gave apps and agents before signing out stays until they remove it in Settings.

  Details: TC-3443

### Patch Changes

- Updated dependencies [d382af8]
- Updated dependencies [d382af8]
  - @tinycloud/node-sdk@3.14.0-beta.7
  - @tinycloud/sdk-core@3.14.0-beta.7
  - @tinycloud/web-sdk-wasm@1.8.0-beta.0

## 3.14.0-beta.6

### Patch Changes

- 7d438ee: Account index writes are sent only when the session can write the index (`tinycloud.sql` write and schema on the account database). A session without that access skips the index writes. Account reads and writes through the registry records don't depend on that access.

  Details: TC-3688

- Updated dependencies [7d438ee]
  - @tinycloud/sdk-core@3.14.0-beta.6
  - @tinycloud/node-sdk@3.14.0-beta.6

## 3.14.0-beta.5

### Minor Changes

- 2cb453f: A sign-in that declares no `manifest`, `capabilityRequest` or `defaultActions` asks only for the app's own folder: KV (get, put, del, list, metadata) and SQL (read, write) under `applications/<app id>/`, plus capabilities read on `applications`, for 7 days. The app id is the sign-in domain reversed (`notes.example.com` → `com.example.notes`), or `node.app` for a Node client without a `domain`. It doesn't get the whole primary space, the secrets vault, account registry entries, the public space or the encryption network, and it logs one console warning per sign-in. `@tinycloud/server`'s `createServerIdentity` without a `manifest` gets the same folder.

  Sessions, app delegations and bootstrap sessions default to 7 days, with or without a manifest. A manifest's `expiry` doesn't set the session length; set `sessionExpirationMs` for a longer session.

  Upgrading: the default was 30 days. Apps that relied on it, including apps with a manifest such as Share's library sign-in, set `sessionExpirationMs` to keep 30 days.

  Owner tools that need every action on their own space pass `...ownerFullAccess(space)` (new, from `@tinycloud/sdk-core` and `@tinycloud/node-sdk`) in the `TinyCloudNode` config; `defaultActions` is a `TinyCloudNode` option.

  A wallet-mode `TinyCloudNode` runs its calls on its own session from the first sign-in: the sessions it signs to set up a new account are used only for that setup, so the manifest bounds what the app can do.

  `createEncryptionNetwork` returns a network that already exists without asking to create it, so calling it for the network account setup created needs no `network.create` in the manifest.

  Details: TC-3443

### Patch Changes

- Updated dependencies [2cb453f]
  - @tinycloud/sdk-core@3.14.0-beta.5
  - @tinycloud/node-sdk@3.14.0-beta.5
  - @tinycloud/replica@0.4.7-beta.0

## 3.14.0-beta.4

### Patch Changes

- Updated dependencies [4e4d845]
  - @tinycloud/node-sdk@3.14.0-beta.4

## 3.14.0-beta.3

### Patch Changes

- 628be3c: User-facing text in the CLI and SDK names the product TinyCloud One. `AccountSetupRequiredError` sends people to https://tinycloud.one/ to finish setting up their account. The CLI README's feed section is titled "TinyCloud One feed" (anchor `#tinycloud-one-feed`), and `tinycloud feed --help` and the CLI auth skill say TinyCloud One.

  Upgrading: `AccountSetupRequiredError.setupUrl` is "https://tinycloud.one/". Code that compared it with "https://home.tinycloud.xyz/" needs this value.

  Details: TC-3659

- Updated dependencies [628be3c]
  - @tinycloud/sdk-core@3.14.0-beta.3
  - @tinycloud/node-sdk@3.14.0-beta.3

## 3.14.0-beta.2

### Patch Changes

- 18a0e38: Browser sign-in through OpenKey's versioned approval works in bundles that do not provide Node's `Buffer`. `extractRecapAttenuations` decodes the signed message's recap with `atob` and `TextDecoder`; a recap payload that is not valid base64 is refused with the error "Failed to decode urn:recap: payload".

  Details: TC-3639

- 81884ce: A share link's host is used when the owner has no registry record and the host is a known TinyCloud node: a production node, or a host the recipient configured (`host`, `newUserHost` or `tinycloudFallbackHosts`). Share links to owners without a registry record open from recipients that have no `newUserHost`, including `TinyCloudWeb.receiveShare`. The owner's registry record decides whenever it exists, and v2 shares and receives that delegate to the current session don't use the link host. `@tinycloud/sdk-core` exports `isKnownTinyCloudNode`, and `SharingService` takes an optional `receivedHostHintTransport` callback that `TinyCloudNode` supplies.

  Details: TC-3661

- Updated dependencies [18a0e38]
- Updated dependencies [81884ce]
  - @tinycloud/sdk-core@3.14.0-beta.2
  - @tinycloud/node-sdk@3.14.0-beta.2

## 3.14.0-beta.1

### Patch Changes

- Updated dependencies
  - @tinycloud/node-sdk@3.14.0-beta.1

## 3.13.1-beta.0

### Patch Changes

- 8bfd1d1: The permission prompt can name the app a request is for (`onBehalfOf`) and can hide the "Do not show me again for 30 days" option.

  Details: TC-3448

## 3.13.0

### Minor Changes

- 9f3ca26: `DelegatedAccess` (from `useDelegation`) can read Secrets-app secrets through the delegation: `access.encryption` and `access.readSecret({ name, scope? })`, which returns the same `SecretReadResult` as `TinyCloudNode.readSecret`. A read needs `tinycloud.kv/get` on the secret's record and `tinycloud.encryption/decrypt` in the delegation. The decrypt permission isn't limited to that secret: it covers the owner's default network.

  The new `@tinycloud/node-sdk/runtime-grants` and `@tinycloud/node-sdk/secret-read` entry points are internal: don't import them directly, as they can change in any release.

  Details: TC-3338

- 2395340: Share one item made of several resources with a single link, and open it in an app.
  - `sharing.generate({ resources: [{ path, actions? }, …] })` grants up to 16 distinct paths in one share, with one owner approval when a new root is needed. `path`/`actions` keep working for a single resource. `onRootDelegationNeeded` now also receives `resources`, and a root it returns must be the owner's signature over every resource.
  - `sharing.delegateReceivedShare` signs one child over every shared resource (or narrows to one with `path`), and reports a node refusal for a revoked chain as `REVOKED` and an expired one as `AUTH_EXPIRED`.
  - `inspectShareToken(token)` checks a share token offline against the owner's wallet signature and returns the owner, the exact resources, when access ends and the root delegation's CID. Use it for anything shown before a share is claimed.
  - `useDelegation` on a delegation of several resources gives a `kv` that takes full keys; `DelegatedAccess.resources` and `ShareAccess.resources` list every resource.
  - `@tinycloud/share-sdk/native-link` adds `publishNativeShareLink` and `openNativeShareLink`: a short link to a sealed record carrying the share and up to 8 KiB of app display data, opened without reading the owner's node. The display data is not signed by the owner.

  Details: TC-3194

- 634753d: `TinyCloudNode.delegateTo` accepts `notBefore?: Date`, signed into the delegation's UCAN as `nbf` (whole seconds, floored like the expiry) on both the session-key and the runtime-grant paths, so a delegation can be backdated to cover an issuer clock that runs ahead of the node's. Without it nothing changes and no `nbf` is signed. It is refused when it is in the future (the node checks a delegation against its own clock with no leeway, so a future `nbf` fails activation), when it is not before the expiry that will actually be signed (including the session and runtime-grant caps), when it is not a valid `Date`, or when combined with `forceWalletSign`, whose SIWE path cannot carry it. `@tinycloud/web-sdk` re-exports the extended `DelegateToOptions`.

  Details: TC-3172

- 9f3ca26: `grantRuntimePermissions` (and `TinyCloudWeb.requestPermissions`) asks for one approval for a request across several spaces and returns one `PortableDelegation` per space. A requested space that isn't set up is never created: the call throws `MissingSpacesError` (`code: "SPACE_NOT_FOUND"`, `missingSpaceIds`, and `delegations` for the spaces that were granted). A space this account doesn't own throws before any approval (`code: "SPACE_NOT_OWNED"`). `MissingSpacesError` is exported from `@tinycloud/node-sdk`, `@tinycloud/node-sdk/core` and `@tinycloud/web-sdk`.

  Details: TC-3338

- 400cf7f: A secret can carry an optional type: `secret` (the default), `totp`, `username` or `password`. `secrets.put(name, value, { type })` stores the type inside the encrypted secret. The new `secrets.getEntry(name)` returns `{ value, type, createdAt, updatedAt }`; a secret with no stored type, or with a type the client doesn't know, reads as `secret`.

  `secrets.get` is unchanged, and older clients still read typed secrets, since they only need `value`. Storing `secret`, or no type, writes the same payload as before.

  `@tinycloud/sdk-services/secrets/totp` (not exported from the package root) adds `parseTotpSeed` (an `otpauth://totp/` link or a bare base32 seed), `generateTotp` (RFC 6238, SHA1/SHA256/SHA512) and `totpSecondsRemaining`.

  `tinycloud secrets put --type <secret|totp|username|password>` sets the type. For `totp`, the value must be a valid seed: an `otpauth://totp/` link or a bare base32 seed.

  Details: TC-3285

### Patch Changes

- Updated dependencies [9f3ca26]
- Updated dependencies [2395340]
- Updated dependencies [634753d]
- Updated dependencies [b758e71]
- Updated dependencies [c7741ab]
- Updated dependencies [9f3ca26]
- Updated dependencies [1f961e4]
- Updated dependencies [313b056]
- Updated dependencies [400cf7f]
- Updated dependencies [7399b14]
  - @tinycloud/node-sdk@3.13.0
  - @tinycloud/sdk-core@3.13.0
  - @tinycloud/share-sdk@1.6.0
  - @tinycloud/replica@0.4.6

## 3.13.0-beta.9

### Patch Changes

- Updated dependencies [313b056]
  - @tinycloud/share-sdk@1.6.0-beta.1
  - @tinycloud/node-sdk@3.13.0-beta.9
  - @tinycloud/sdk-core@3.13.0-beta.9

## 3.13.0-beta.8

### Patch Changes

- Updated dependencies [7399b14]
  - @tinycloud/sdk-core@3.13.0-beta.8
  - @tinycloud/node-sdk@3.13.0-beta.8
  - @tinycloud/replica@0.4.6-beta.2

## 3.13.0-beta.7

### Minor Changes

- 9f3ca26: `DelegatedAccess` (from `useDelegation`) can read Secrets-app secrets through the delegation: `access.encryption` and `access.readSecret({ name, scope? })`, which returns the same `SecretReadResult` as `TinyCloudNode.readSecret`. A read needs `tinycloud.kv/get` on the secret's record and `tinycloud.encryption/decrypt` in the delegation. The decrypt permission isn't limited to that secret: it covers the owner's default network.

  The new `@tinycloud/node-sdk/runtime-grants` and `@tinycloud/node-sdk/secret-read` entry points are internal: don't import them directly, as they can change in any release.

  Details: TC-3338

- 9f3ca26: `grantRuntimePermissions` (and `TinyCloudWeb.requestPermissions`) asks for one approval for a request across several spaces and returns one `PortableDelegation` per space. A requested space that isn't set up is never created: the call throws `MissingSpacesError` (`code: "SPACE_NOT_FOUND"`, `missingSpaceIds`, and `delegations` for the spaces that were granted). A space this account doesn't own throws before any approval (`code: "SPACE_NOT_OWNED"`). `MissingSpacesError` is exported from `@tinycloud/node-sdk`, `@tinycloud/node-sdk/core` and `@tinycloud/web-sdk`.

  Details: TC-3338

### Patch Changes

- Updated dependencies [9f3ca26]
- Updated dependencies [9f3ca26]
  - @tinycloud/node-sdk@3.13.0-beta.7

## 3.13.0-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.13.0-beta.6
- @tinycloud/replica@0.4.6-beta.1
- @tinycloud/sdk-core@3.13.0-beta.6

## 3.13.0-beta.5

### Patch Changes

- Updated dependencies [c7741ab]
  - @tinycloud/sdk-core@3.13.0-beta.5
  - @tinycloud/node-sdk@3.13.0-beta.5

## 3.13.0-beta.4

### Patch Changes

- Updated dependencies [1f961e4]
  - @tinycloud/sdk-core@3.13.0-beta.4
  - @tinycloud/node-sdk@3.13.0-beta.4

## 3.13.0-beta.3

### Minor Changes

- 400cf7f: A secret can carry an optional type: `secret` (the default), `totp`, `username` or `password`. `secrets.put(name, value, { type })` stores the type inside the encrypted secret. The new `secrets.getEntry(name)` returns `{ value, type, createdAt, updatedAt }`; a secret with no stored type, or with a type the client doesn't know, reads as `secret`.

  `secrets.get` is unchanged, and older clients still read typed secrets, since they only need `value`. Storing `secret`, or no type, writes the same payload as before.

  `@tinycloud/sdk-services/secrets/totp` (not exported from the package root) adds `parseTotpSeed` (an `otpauth://totp/` link or a bare base32 seed), `generateTotp` (RFC 6238, SHA1/SHA256/SHA512) and `totpSecondsRemaining`.

  `tinycloud secrets put --type <secret|totp|username|password>` sets the type. For `totp`, the value must be a valid seed: an `otpauth://totp/` link or a bare base32 seed.

  Details: TC-3285

### Patch Changes

- Updated dependencies [400cf7f]
  - @tinycloud/sdk-core@3.13.0-beta.3
  - @tinycloud/node-sdk@3.13.0-beta.3
  - @tinycloud/replica@0.4.6-beta.0

## 3.13.0-beta.2

### Patch Changes

- Updated dependencies [b758e71]
  - @tinycloud/node-sdk@3.13.0-beta.2

## 3.13.0-beta.1

### Minor Changes

- 2395340: Share one item made of several resources with a single link, and open it in an app.
  - `sharing.generate({ resources: [{ path, actions? }, …] })` grants up to 16 distinct paths in one share, with one owner approval when a new root is needed. `path`/`actions` keep working for a single resource. `onRootDelegationNeeded` now also receives `resources`, and a root it returns must be the owner's signature over every resource.
  - `sharing.delegateReceivedShare` signs one child over every shared resource (or narrows to one with `path`), and reports a node refusal for a revoked chain as `REVOKED` and an expired one as `AUTH_EXPIRED`.
  - `inspectShareToken(token)` checks a share token offline against the owner's wallet signature and returns the owner, the exact resources, when access ends and the root delegation's CID. Use it for anything shown before a share is claimed.
  - `useDelegation` on a delegation of several resources gives a `kv` that takes full keys; `DelegatedAccess.resources` and `ShareAccess.resources` list every resource.
  - `@tinycloud/share-sdk/native-link` adds `publishNativeShareLink` and `openNativeShareLink`: a short link to a sealed record carrying the share and up to 8 KiB of app display data, opened without reading the owner's node. The display data is not signed by the owner.

  Details: TC-3194

### Patch Changes

- Updated dependencies [2395340]
  - @tinycloud/sdk-core@3.13.0-beta.1
  - @tinycloud/node-sdk@3.13.0-beta.1
  - @tinycloud/share-sdk@1.6.0-beta.0

## 3.13.0-beta.0

### Minor Changes

- 634753d: `TinyCloudNode.delegateTo` accepts `notBefore?: Date`, signed into the delegation's UCAN as `nbf` (whole seconds, floored like the expiry) on both the session-key and the runtime-grant paths, so a delegation can be backdated to cover an issuer clock that runs ahead of the node's. Without it nothing changes and no `nbf` is signed. It is refused when it is in the future (the node checks a delegation against its own clock with no leeway, so a future `nbf` fails activation), when it is not before the expiry that will actually be signed (including the session and runtime-grant caps), when it is not a valid `Date`, or when combined with `forceWalletSign`, whose SIWE path cannot carry it. `@tinycloud/web-sdk` re-exports the extended `DelegateToOptions`.

  Details: TC-3172

### Patch Changes

- Updated dependencies [634753d]
  - @tinycloud/node-sdk@3.13.0-beta.0

## 3.12.0

### Minor Changes

- 649bb18: Share publishing no longer creates the share key. `encryptAddressedShareContent` encrypts to the public key of the share's deterministic `share/<shareId>` key (read without authentication) and returns the stored bytes; the node records the key when the share policy is registered. Publishing an addressed share therefore requires a node that records the share key at policy registration. Each published share adds one key record, which counts toward the network's key limit.

  Breaking changes:
  - `@tinycloud/share-sdk`: `pathBoundSessionPermissions` now returns `decrypt` on `<network>/share/` only (no `key.create`); removed `PathBoundSharePlan.requiredPermissions` and `PathBoundSharePlan.sessionPermissions` (use `registrationPermissions`, decrypt on `<network>/share/`), the `key-not-authorized` and `key-receipt-mismatch` error codes, and `createKey` from `AddressedShareKeyClient` (it now needs only `encrypt`).
  - `@tinycloud/sdk-core`: removed `expandRuntimePermissionEntries`; the `<network>/share/` manifest prefix accepts `decrypt` only, so `key.create` there is an invalid manifest entry.
  - `@tinycloud/node-sdk`: sign-in accepts only `decrypt` on the `<network>/share/` prefix; runtime permission grants no longer accept `key.create` on an exact `share/<id>` key; removed `RuntimePermissionGrantOptions.expectedSessionKey`.
  - `@tinycloud/web-sdk`: `requestPermissions` no longer accepts `key.create` on an exact `share/<id>` key.

  `key.create` for `apps/<appId>/` keys (`manifest.keys`) and `NamedKeyClient.createKey` / `ensureKey` are unchanged.

  Details: TC-2525

- 55d52f7: `TinyCloudWeb.restoreSession()` now makes one bounded node read before it reports `"restored"`: it asks the node whether the restored session's primary space is hosted, waiting at most 5 seconds. It never prompts and never fails or delays the restore past that cap; an answer it cannot get is `"unknown"`. Read the result from the new `TinyCloudWeb.spaceHosting` getter (`"hosted"`, `"not-hosted"` or `"unknown"`). `signIn()` on a restored session whose space is not hosted returns the restored session, as before. Exports the `SpaceHosting` type.

  Details: TC-2380

- adfe9b5: `requestPermissions` on an OpenKey session now names the key it asks OpenKey to sign with. Every OpenKey sign request for a runtime grant carries the `keyId` of the connected account, and a client that is not connected is connected first (`connect()`, in the configured `mode`), so a restored session no longer opens a sign dialog that has no key. The signed message and the requested permissions are unchanged. This replaces the earlier refusal for a never-connected client: it now connects instead of falling back to the node's wallet signer.

  In popup mode (the default) a browser blocks a second popup opened after the user spent time in the connect popup, so the first Allow only connects: `requestPermissions` rejects with `OpenKeySigningKeyError` code `OPENKEY_CONNECTED_RETRY`, nothing is signed, and the second click signs with the connected key in one popup. Show your Allow button again on that code. `iframe` and `redirect` mode connect and sign in one click.

  New exported `OpenKeySigningKeyError` (with `OpenKeySigningKeyErrorCode`), thrown before any sign request: `OPENKEY_KEY_MISSING` (the client is not connected and cannot connect, or `connect()` returned no `keyId`), `OPENKEY_KEY_AMBIGUOUS` (the connected key is not the signed-in account's, or reports no address) and `OPENKEY_CONNECTED_RETRY`. The SDK never calls the client's `signMessage` without a `keyId`. If the session ends or changes while a connect or sign dialog is open, the grant is cancelled and the signature is not used. A signer set with `setRuntimePermissionSigner` still takes precedence.

  Details: TC-2281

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

- 66a03e0: Route full-space reads and writes using verified owner-signed registry v2 memberships, with independent encryption-node transport and invocation audiences. Verify advertised node identities, preserve typed unreachable-node failures through secret operations and the CLI, and report incomplete multi-node writes explicitly. Read-only members may register their listed replicas without receiving ordinary writes.

  Breaking: registry routing is now always v2-first and fail-closed. Explicit or saved hosts and local discovery are used only for genuine no-entry onboarding; registered resources without destinations do not fall back. An owner with only an older (v1) registry record keeps working when that record names only the default node, `https://node.tinycloud.xyz`: requests go there, as before. Any other v1-only record is refused until the owner saves a signed v2 record with `tinycloud registry publish`. The obsolete legacy-fallback policy is removed. Existing no-entry onboarding remains supported.

  Register original mixed grants on the union of their listed data and encryption destinations. Stored-grant replay preserves node availability, identity and registry failures instead of converting them into missing authority or new approval requests; operations expose distinct routing error codes and retain partial registration outcomes.

  Request-bound imports may follow a verified full-resource registry destination when the issuer's transport host differs from the saved request/profile hint. Request/profile/audience/signed-scope checks remain binding; genuine absence retains strict host matching, and registered encryption or inventory entries never imply data membership.

  Accept supported capabilities/read in compact signed grants using the same closed service allowlist. Request-bound raw encryption permissions compare their exact network URN without mistaking the legacy encryption service marker for an owned data-space; explicit full-space and foreign-network bindings remain strict.

  Network-only vault/secret reads now reject typed routing failures from KV or decrypt rather than misreporting ciphertext failure. Canonical secret operations preserve sanitized identity, registry and availability codes. Data-write partial outcomes stay distinct from retryable grant-registration availability.

  Distinguish unavailable decryption transport from unavailable data storage with `DECRYPTION_DEPENDENCY_UNAVAILABLE`, retaining CLI network exit6 and naming the decryption service. A reachable decrypt endpoint returning503 keeps `SECRET_DECRYPT_FAILED` and exit1, without automatic retry or partial output.

  Use clear owner-facing data-storage and decryption-service outage messages while preserving network exit6 and #865's omission of automatic technical permission-request reasons.

  Details: TC-2481, TC-3168

- 593f051: Add opt-in TCW2 key wraps (HKDF-SHA256, with authenticated key context and metadata). Readers accept both wrap versions whatever the writer is set to; new writes stay v1 unless `keyWrapV2` is enabled. Network descriptors and payload schemas are unchanged.

  Add the `requireKeyWrapV2` reader policy (off by default) across Node, Web, services and named-key clients. Writer defaults and signed receiver-response compatibility are unchanged.

  Column decryption now requires an explicit expected format. V1 wrapped keys require encrypted framing; callers that select legacy plaintext get the bytes unchanged unless `strictEncryption` is enabled. Both flags default to false.

  Details: TC-2518, TC-2517

- 728b25c: Use OpenKey's advertised continuation API from the public signIn click to reserve one window before asynchronous preparation. Prepare, verify and complete the session with the request-pinned identity, preserving the configured manifest and validating the signed result before activation. Older clients and servers retain the existing authorization path.

  Reject noncanonical SIWE and ReCap encodings during OpenKey verification. Custom WASM bindings must provide the strict parseVerifiedRecapFromSiwe verifier for ReCap sign-in.

  Details: TC-2913

- 6010858: Add opt-in wallet-owner-signed placement for native sharing envelopes. Receivers verify the share, space, destination and validity without publishing a registry entry; verified registry placement remains authoritative. Version-2 envelopes need an updated receiver. Managed OpenKey placement approval remains a separate integration.

  Details: TC-2937

- 9ff4cf2: Expose `ensureSpaceHosted()` and allow restored sessions to host a missing primary space from a user gesture. Signing out during approval dismisses the prompt and rejects with an explicit cancellation error.

  Details: TC-2380

### Patch Changes

- f859fb3: Restore persisted sessions from local state and initialize replication on demand. Explicit network KV reads bypass replica setup. Refresh browser hosting and panel grants after restore.

  Serialize panel-grant storage updates and sign-out cleanup so a delayed reactivation cannot overwrite a newly granted permission.

  Details: TC-2773

- 2139b24: Send only the public session key to OpenKey during sign-in.

  `sdk-core` adds `publicJwk(jwk)`, re-exported by `node-sdk`: it returns only the standard public members of a JWK (`{kty, crv, x}` for Ed25519, `{kty, crv, x, y}` for EC, `{kty, n, e}` for RSA) plus `kid` when present, and throws for a key type without a public form. The OpenKey sign-in request from `prepareOpenKeySignIn()` and `signInWithOpenKey()`, `wireOpenKeyAuthorize`, the CLI's OpenKey links and handoff, the MCP approval link and Courier's approval link and `request` output now use it. Other members such as `alg` or `use` are no longer sent.

  Details: TC-2582

- b669909: When the panel's lazy chunk fails to load, log the failure and offer a full-page reload instead of retrying the same chunk URL.

  Details: TC-2949

- 2a8edc2: `restoreSession()` and `restoreSessionWithRenewal()` check the session's expiry again just before installing it. A session that expired while the restore was waiting, for example on a pending account-registry sync, is now refused with `InvalidRestoredSessionError` instead of being installed and then failing every call against the node.

  In the web SDK, a restore whose session another instance on the same storage signed out while the node was restoring it now ends that node session and returns `"missing"` instead of `"restored"`.

  Details: TC-2936

- 5817c2b: `TinyCloudWeb.signOut()` clears local state first. The node's sign-out starts at once, but `signOut()` waits for it for at most 3 seconds after the persisted session is cleared, so a node call that never answers (for example after a revoked grant) no longer leaves the tab signed in. When the 3 seconds pass, `signOut()` resolves while the node's own cleanup may still be running; the local session is already gone, but callers should not assume the node-side cleanup has finished. Errors the node's sign-out raises within that time still reject `signOut()`, as before. A session whose stored record could not be removed is now fenced in `BrowserSessionStorage` (`markSignedOut` / `isSignedOut`), so a reload cannot restore it; a successful `clear` or a different saved session lifts the fence. Other `ISessionStorage` implementations keep only the in-memory block, and a sign-out with no live session (a restore still pending) fences nothing: only the in-memory block applies there.

  `signOut()` in both SDKs clears the stored session only when it is still the session being signed out (same signature): a sign-out that finishes after a newer sign-in for the same address no longer erases the newer saved copy.

  `FileSessionStorage.save` writes a temp file (mode 0600, so the saved file is owner-only) and renames it, so a failed write keeps the previous session. `FileSessionStorage.load` no longer deletes a file it cannot read or parse; it rejects with `Could not read session file <path>: <cause>` and leaves the file. Expired and schema-invalid files are still removed.

  Details: TC-2379

- e50dd6c: Signing out now starts clearing the saved session before it waits for background cleanup, in the Node and browser SDKs. Storage-adapter interfaces are unchanged.

  Details: TC-2379

- c070c4b: Use resource routing and destination identity checks for policy, delegation, sharing and identity operations on Node/Web-owned SDK objects. Preserve per-space write outcomes and bind newly issued proofs to the selected destination.

  Standalone Core objects and low-level policy functions still trust a host explicitly supplied by the caller; they do not consult the registry without a resource transport callback. Received-share and restored-data destinations require that callback. Node-local resource names without a routing owner are refused by the Node/Web transport rather than mapped to the current account.

  Keep new-user onboarding tied to constructor-supplied hosts or an explicit code-supplied sign-in override, independently of restored session hints; registered routes still take precedence. Bind hosting, policy delivery, publication and grant activation to the initiating service graph across asynchronous preparation, response validation and signing. Web wrapper calls refuse account/session replacement before dispatch, and static share receiving uses the verified parent and registry-routed share actor rather than the link's recorded host.

  Refuse redirects for credential- or body-bearing Core and Node requests, including encryption-network creation. Preserve typed routing failures and partial-write receipts, metadata and causes through delegation and sharing Result adapters rather than reporting a partial side effect as a generic network failure.

  The unauthenticated, bodyless replication-restoration `/info` hint preflight remains an explicit exception so local replica hydration does not wait for a registry lookup.

  Details: TC-2594

- 5f271e5: Optional sign-in setup follows the account's published storage settings.

  Details: TC-2687

- 693676e: Space-hosting delegations carry an explicit expiration one UTC calendar year after creation, with February 29 clamped to February 28. A caller's `siweConfig.expirationTime` may shorten that lifetime; later values are clamped to the hosting tier. Node and browser SDKs apply the expiration before signing.

  Keep host message construction deferred without loading the shared policy module in the hosting chunk.

  Details: TC-2691

- 766d27a: Renewal restores verify the full bounded stamp history and can find an expired saved session on provider-free reload.

  Details: TC-2872

- d4366f9: Expose verified SIWE ReCap proof CIDs and admit an already-signed owner renewal lease for an exact agent delegation through the lazy renewal subpath, without an agent private key. Ambiguous or malformed ReCap proof data is now refused.

  Return distinct renewal expiry/inactive error codes so clients can distinguish refusal from unavailable status.

  Keep renewal signature recovery inside its existing lazy web bundle so downstream bundlers do not scan declaration files as runtime modules.

  Details: TC-2904

- 0080686: Encryption-network calls for the production node always use `https://tee.node.tinycloud.xyz`, the origin whose TLS terminates inside the node's TEE, even when the session's host is `https://node.tinycloud.xyz`. This covers network descriptors, decrypt, network create and revoke, named keys, sign-in activation of encryption resources, share network admin and recipient decrypt, and the CLI named-key preflight. These calls never fall back to the other name and refuse redirects. Other hosts, including self-hosted and local nodes, are unchanged. `@tinycloud/sdk-core` exports `endToEndNodeHost()` for this mapping.

  Named-key clients created by `createNamedKeyClient(node)` resolve each network's registry route, and refuse a node whose `/info` identity differs from the verified one (`NODE_IDENTITY_MISMATCH`). `NamedKeyClientConfig` gains an optional `resolveNode`.

  Network discovery consults the advisory well-known descriptor only when the node reports no network, and never for an owner with a registry record. A failed node lookup now returns `TRANSPORT_ERROR` instead of falling back to the advisory record.

  Details: TC-2923

- f4220cf: Scope implicit sign-in bootstrap permissions to approved first-party page origins. Explicit bootstrap opt-out omits implicit account and capabilities-read rows; explicitly requested permissions remain intact. Third-party accounts with no registered route receive a setup-required error with the Home setup URL before signing.

  Details: TC-2931

- ce16ef6: Bind saved browser sign-ins to the requested account before restoration. DID and CAIP account requests also retain their chain selection.

  Details: TC-2934

- b00ad0b: Reuse confirmed absence for browser registry data reads for up to 60 seconds. Registered routes, writes, revocations, share delivery, node identity, sign-in and any other lookup not marked as a data read refresh registry routing before each operation. Continue uncached when the optional cache cannot load.

  Details: TC-2987

- 163f986: Remove one non-public origin from `FIRST_PARTY_ORIGINS`. Pages served from that origin no longer receive implicit first-party bootstrap permissions at sign-in. All other first-party origins and Pages projects are unchanged.

  Details: TC-3030

- c2fde3d: Treat `https://tinycloud.one` and two native webview origins, `https://app.tinycloud.one` and `tinycloudone://app.tinycloud.one`, as first-party origins. Pages served from those exact origins receive the implicit first-party bootstrap permissions at sign-in, like the other first-party app origins. Subdomains, other ports, `http://`, other schemes and other casings are still treated as third-party.

  Details: TC-3030

- 711903b: A session or delegation made under a parent that expires on a fractional second now ends at the parent's whole second. `useDelegation` activates its session, `createSubDelegation` defaults and caps its delegation, and `grantRuntimePermissions` ends its grants at the session, each rounded down to the whole second, so a node that reads the parent's expiry in whole seconds accepts them (it refused them as outliving the parent). A delegation with less than a second left is refused with a clear message.

  Details: TC-3076

- 2c9c7cc: In a browser without `crypto.getRandomValues`, the web SDK now throws when it needs random bytes (for keys and nonces) instead of falling back to a non-cryptographic source. Browsers and webviews that have WebCrypto are unaffected.

  Details: TC-3007

- Updated dependencies [85095e8]
- Updated dependencies [f859fb3]
- Updated dependencies [2139b24]
- Updated dependencies [2a8edc2]
- Updated dependencies [649bb18]
- Updated dependencies [5817c2b]
- Updated dependencies [55d52f7]
- Updated dependencies [e50dd6c]
- Updated dependencies [ccf3347]
- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
- Updated dependencies [593f051]
- Updated dependencies [c070c4b]
- Updated dependencies [e409bef]
- Updated dependencies [5f271e5]
- Updated dependencies [693676e]
- Updated dependencies [766d27a]
- Updated dependencies [f3df7de]
- Updated dependencies [d4366f9]
- Updated dependencies [e3cd63b]
- Updated dependencies [728b25c]
- Updated dependencies [56df81d]
- Updated dependencies [0080686]
- Updated dependencies [f4220cf]
- Updated dependencies [6010858]
- Updated dependencies [b00ad0b]
- Updated dependencies [163f986]
- Updated dependencies [c2fde3d]
- Updated dependencies [711903b]
- Updated dependencies [5fe6cff]
- Updated dependencies [88a5f28]
- Updated dependencies [e3e4bd7]
- Updated dependencies [273491d]
- Updated dependencies [7266493]
- Updated dependencies [9ff4cf2]
  - @tinycloud/sdk-core@3.12.0
  - @tinycloud/node-sdk@3.12.0
  - @tinycloud/share-sdk@1.5.0
  - @tinycloud/replica@0.4.5
  - @tinycloud/web-sdk-wasm@1.7.8
  - @tinycloud/share-envelope@1.6.0

## 3.12.0-beta.38

### Patch Changes

- 711903b: A session or delegation made under a parent that expires on a fractional second now ends at the parent's whole second. `useDelegation` activates its session, `createSubDelegation` defaults and caps its delegation, and `grantRuntimePermissions` ends its grants at the session, each rounded down to the whole second, so a node that reads the parent's expiry in whole seconds accepts them (it refused them as outliving the parent). A delegation with less than a second left is refused with a clear message.

  Details: TC-3076

- Updated dependencies [711903b]
  - @tinycloud/node-sdk@3.12.0-beta.38

## 3.12.0-beta.37

### Patch Changes

- c2fde3d: Treat `https://tinycloud.one` and two native webview origins, `https://app.tinycloud.one` and `tinycloudone://app.tinycloud.one`, as first-party origins. Pages served from those exact origins receive the implicit first-party bootstrap permissions at sign-in, like the other first-party app origins. Subdomains, other ports, `http://`, other schemes and other casings are still treated as third-party.

  Details: TC-3030

- Updated dependencies [c2fde3d]
  - @tinycloud/sdk-core@3.12.0-beta.37
  - @tinycloud/node-sdk@3.12.0-beta.37
  - @tinycloud/replica@0.4.5-beta.11

## 3.12.0-beta.36

### Patch Changes

- Updated dependencies [f3df7de]
  - @tinycloud/sdk-core@3.12.0-beta.36
  - @tinycloud/node-sdk@3.12.0-beta.36

## 3.12.0-beta.35

### Minor Changes

- 6010858: Add opt-in wallet-owner-signed placement for native sharing envelopes. Receivers verify the share, space, destination and validity without publishing a registry entry; verified registry placement remains authoritative. Version-2 envelopes need an updated receiver. Managed OpenKey placement approval remains a separate integration.

  Details: TC-2937

### Patch Changes

- Updated dependencies [6010858]
  - @tinycloud/sdk-core@3.12.0-beta.35
  - @tinycloud/node-sdk@3.12.0-beta.35
  - @tinycloud/share-sdk@1.5.0-beta.5

## 3.12.0-beta.34

### Patch Changes

- 163f986: Remove one non-public origin from `FIRST_PARTY_ORIGINS`. Pages served from that origin no longer receive implicit first-party bootstrap permissions at sign-in. All other first-party origins and Pages projects are unchanged.

  Details: TC-3030

- Updated dependencies [163f986]
  - @tinycloud/sdk-core@3.12.0-beta.34
  - @tinycloud/node-sdk@3.12.0-beta.34
  - @tinycloud/replica@0.4.5-beta.10

## 3.12.0-beta.33

### Patch Changes

- b00ad0b: Reuse confirmed absence for browser registry data reads for up to 60 seconds. Registered routes, writes, revocations, share delivery, node identity, sign-in and any other lookup not marked as a data read refresh registry routing before each operation. Continue uncached when the optional cache cannot load.

  Details: TC-2987

- Updated dependencies [b00ad0b]
  - @tinycloud/sdk-core@3.12.0-beta.33
  - @tinycloud/node-sdk@3.12.0-beta.33
  - @tinycloud/replica@0.4.5-beta.9

## 3.12.0-beta.32

### Patch Changes

- 2c9c7cc: In a browser without `crypto.getRandomValues`, the web SDK now throws when it needs random bytes (for keys and nonces) instead of falling back to a non-cryptographic source. Browsers and webviews that have WebCrypto are unaffected.

  Details: TC-3007

## 3.12.0-beta.31

### Minor Changes

- 728b25c: Use OpenKey's advertised continuation API from the public signIn click to reserve one window before asynchronous preparation. Prepare, verify and complete the session with the request-pinned identity, preserving the configured manifest and validating the signed result before activation. Older clients and servers retain the existing authorization path.

  Reject noncanonical SIWE and ReCap encodings during OpenKey verification. Custom WASM bindings must provide the strict parseVerifiedRecapFromSiwe verifier for ReCap sign-in.

  Details: TC-2913

### Patch Changes

- Updated dependencies [728b25c]
  - @tinycloud/sdk-core@3.12.0-beta.31
  - @tinycloud/node-sdk@3.12.0-beta.31

## 3.12.0-beta.30

### Patch Changes

- Updated dependencies [85095e8]
  - @tinycloud/sdk-core@3.12.0-beta.30
  - @tinycloud/node-sdk@3.12.0-beta.30

## 3.12.0-beta.29

### Patch Changes

- b669909: When the panel's lazy chunk fails to load, log the failure and offer a full-page reload instead of retrying the same chunk URL.

  Details: TC-2949

## 3.12.0-beta.28

### Patch Changes

- 0080686: Encryption-network calls for the production node always use `https://tee.node.tinycloud.xyz`, the origin whose TLS terminates inside the node's TEE, even when the session's host is `https://node.tinycloud.xyz`. This covers network descriptors, decrypt, network create and revoke, named keys, sign-in activation of encryption resources, share network admin and recipient decrypt, and the CLI named-key preflight. These calls never fall back to the other name and refuse redirects. Other hosts, including self-hosted and local nodes, are unchanged. `@tinycloud/sdk-core` exports `endToEndNodeHost()` for this mapping.

  Named-key clients created by `createNamedKeyClient(node)` resolve each network's registry route, and refuse a node whose `/info` identity differs from the verified one (`NODE_IDENTITY_MISMATCH`). `NamedKeyClientConfig` gains an optional `resolveNode`.

  Network discovery consults the advisory well-known descriptor only when the node reports no network, and never for an owner with a registry record. A failed node lookup now returns `TRANSPORT_ERROR` instead of falling back to the advisory record.

  Details: TC-2923

- Updated dependencies [0080686]
  - @tinycloud/sdk-core@3.12.0-beta.28
  - @tinycloud/node-sdk@3.12.0-beta.28
  - @tinycloud/share-sdk@1.5.0-beta.4
  - @tinycloud/replica@0.4.5-beta.8

## 3.12.0-beta.27

### Patch Changes

- f4220cf: Scope implicit sign-in bootstrap permissions to approved first-party page origins. Explicit bootstrap opt-out omits implicit account and capabilities-read rows; explicitly requested permissions remain intact. Third-party accounts with no registered route receive a setup-required error with the Home setup URL before signing.

  Details: TC-2931

- Updated dependencies [f4220cf]
  - @tinycloud/sdk-core@3.12.0-beta.27
  - @tinycloud/node-sdk@3.12.0-beta.27
  - @tinycloud/replica@0.4.5-beta.7

## 3.12.0-beta.26

### Patch Changes

- 2a8edc2: `restoreSession()` and `restoreSessionWithRenewal()` check the session's expiry again just before installing it. A session that expired while the restore was waiting, for example on a pending account-registry sync, is now refused with `InvalidRestoredSessionError` instead of being installed and then failing every call against the node.

  In the web SDK, a restore whose session another instance on the same storage signed out while the node was restoring it now ends that node session and returns `"missing"` instead of `"restored"`.

  Details: TC-2936

- Updated dependencies [2a8edc2]
  - @tinycloud/node-sdk@3.12.0-beta.26

## 3.12.0-beta.25

### Patch Changes

- ce16ef6: Bind saved browser sign-ins to the requested account before restoration. DID and CAIP account requests also retain their chain selection.

  Details: TC-2934

## 3.12.0-beta.24

### Patch Changes

- Updated dependencies [56df81d]
  - @tinycloud/sdk-core@3.12.0-beta.24
  - @tinycloud/node-sdk@3.12.0-beta.24

## 3.12.0-beta.23

### Patch Changes

- Updated dependencies [e3cd63b]
  - @tinycloud/share-envelope@1.6.0-beta.1
  - @tinycloud/node-sdk@3.12.0-beta.23
  - @tinycloud/sdk-core@3.12.0-beta.23
  - @tinycloud/share-sdk@1.5.0-beta.3

## 3.12.0-beta.22

### Patch Changes

- d4366f9: Expose verified SIWE ReCap proof CIDs and admit an already-signed owner renewal lease for an exact agent delegation through the lazy renewal subpath, without an agent private key. Ambiguous or malformed ReCap proof data is now refused.

  Return distinct renewal expiry/inactive error codes so clients can distinguish refusal from unavailable status.

  Keep renewal signature recovery inside its existing lazy web bundle so downstream bundlers do not scan declaration files as runtime modules.

  Details: TC-2904

- Updated dependencies [d4366f9]
  - @tinycloud/sdk-core@3.12.0-beta.22
  - @tinycloud/node-sdk@3.12.0-beta.22

## 3.12.0-beta.21

### Patch Changes

- 766d27a: Renewal restores verify the full bounded stamp history and can find an expired saved session on provider-free reload.

  Details: TC-2872

- Updated dependencies [766d27a]
  - @tinycloud/sdk-core@3.12.0-beta.21
  - @tinycloud/node-sdk@3.12.0-beta.21
  - @tinycloud/web-sdk-wasm@1.7.8-beta.0

## 3.12.0-beta.20

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.20
- @tinycloud/replica@0.4.5-beta.6
- @tinycloud/sdk-core@3.12.0-beta.20

## 3.12.0-beta.19

### Patch Changes

- Updated dependencies [5fe6cff]
  - @tinycloud/sdk-core@3.12.0-beta.19
  - @tinycloud/node-sdk@3.12.0-beta.19

## 3.12.0-beta.18

### Patch Changes

- Updated dependencies [7266493]
  - @tinycloud/share-sdk@1.5.0-beta.2
  - @tinycloud/node-sdk@3.12.0-beta.18
  - @tinycloud/sdk-core@3.12.0-beta.18

## 3.12.0-beta.17

### Patch Changes

- Updated dependencies [e3e4bd7]
- Updated dependencies [273491d]
  - @tinycloud/share-envelope@1.6.0-beta.0
  - @tinycloud/sdk-core@3.12.0-beta.17
  - @tinycloud/share-sdk@1.5.0-beta.1
  - @tinycloud/node-sdk@3.12.0-beta.17

## 3.12.0-beta.16

### Patch Changes

- f859fb3: Restore persisted sessions from local state and initialize replication on demand. Explicit network KV reads bypass replica setup. Refresh browser hosting and panel grants after restore.

  Serialize panel-grant storage updates and sign-out cleanup so a delayed reactivation cannot overwrite a newly granted permission.

  Details: TC-2773

- Updated dependencies [f859fb3]
  - @tinycloud/node-sdk@3.12.0-beta.16
  - @tinycloud/sdk-core@3.12.0-beta.16
  - @tinycloud/replica@0.4.5-beta.5

## 3.12.0-beta.15

### Patch Changes

- Updated dependencies [88a5f28]
  - @tinycloud/node-sdk@3.12.0-beta.15

## 3.12.0-beta.14

### Patch Changes

- e50dd6c: Signing out now starts clearing the saved session before it waits for background cleanup, in the Node and browser SDKs. Storage-adapter interfaces are unchanged.

  Details: TC-2379

- Updated dependencies [e50dd6c]
  - @tinycloud/sdk-core@3.12.0-beta.14
  - @tinycloud/node-sdk@3.12.0-beta.14

## 3.12.0-beta.13

### Minor Changes

- 649bb18: Share publishing no longer creates the share key. `encryptAddressedShareContent` encrypts to the public key of the share's deterministic `share/<shareId>` key (read without authentication) and returns the stored bytes; the node records the key when the share policy is registered. Publishing an addressed share therefore requires a node that records the share key at policy registration. Each published share adds one key record, which counts toward the network's key limit.

  Breaking changes:
  - `@tinycloud/share-sdk`: `pathBoundSessionPermissions` now returns `decrypt` on `<network>/share/` only (no `key.create`); removed `PathBoundSharePlan.requiredPermissions` and `PathBoundSharePlan.sessionPermissions` (use `registrationPermissions`, decrypt on `<network>/share/`), the `key-not-authorized` and `key-receipt-mismatch` error codes, and `createKey` from `AddressedShareKeyClient` (it now needs only `encrypt`).
  - `@tinycloud/sdk-core`: removed `expandRuntimePermissionEntries`; the `<network>/share/` manifest prefix accepts `decrypt` only, so `key.create` there is an invalid manifest entry.
  - `@tinycloud/node-sdk`: sign-in accepts only `decrypt` on the `<network>/share/` prefix; runtime permission grants no longer accept `key.create` on an exact `share/<id>` key; removed `RuntimePermissionGrantOptions.expectedSessionKey`.
  - `@tinycloud/web-sdk`: `requestPermissions` no longer accepts `key.create` on an exact `share/<id>` key.

  `key.create` for `apps/<appId>/` keys (`manifest.keys`) and `NamedKeyClient.createKey` / `ensureKey` are unchanged.

  Details: TC-2525

### Patch Changes

- Updated dependencies [649bb18]
  - @tinycloud/share-sdk@1.5.0-beta.0
  - @tinycloud/sdk-core@3.12.0-beta.13
  - @tinycloud/node-sdk@3.12.0-beta.13

## 3.12.0-beta.12

### Patch Changes

- 693676e: Space-hosting delegations carry an explicit expiration one UTC calendar year after creation, with February 29 clamped to February 28. A caller's `siweConfig.expirationTime` may shorten that lifetime; later values are clamped to the hosting tier. Node and browser SDKs apply the expiration before signing.

  Keep host message construction deferred without loading the shared policy module in the hosting chunk.

  Details: TC-2691

- Updated dependencies [693676e]
  - @tinycloud/sdk-core@3.12.0-beta.12
  - @tinycloud/node-sdk@3.12.0-beta.12

## 3.12.0-beta.11

### Patch Changes

- 5f271e5: Optional sign-in setup follows the account's published storage settings.

  Details: TC-2687

- Updated dependencies [5f271e5]
  - @tinycloud/node-sdk@3.12.0-beta.11

## 3.12.0-beta.10

### Minor Changes

- 593f051: Add opt-in TCW2 key wraps with HKDF-SHA256, authenticated key context and metadata, and support for reading both wrap versions independently of the configured writer. New writes remain v1 unless `keyWrapV2` is enabled. Network descriptors and payload schemas are unchanged.

  Add the default-off `requireKeyWrapV2` reader policy across Node, Web, services, and named-key clients without changing writer defaults or signed receiver-response compatibility. Reject lone UTF-16 surrogates in authenticated context strings and reroll reserved-prefix v1 ephemeral keys without changing the v1 format.

  Column decryption now requires an explicit expected format. V1 wrapped keys require encrypted framing; callers selecting legacy plaintext preserve all bytes unless `strictEncryption` is enabled. Both flags default to false.

  Details: TC-2518, TC-2517

### Patch Changes

- Updated dependencies [593f051]
  - @tinycloud/node-sdk@3.12.0-beta.10
  - @tinycloud/replica@0.4.5-beta.4
  - @tinycloud/sdk-core@3.12.0-beta.10

## 3.12.0-beta.9

### Patch Changes

- Updated dependencies [e409bef]
  - @tinycloud/sdk-core@3.12.0-beta.9
  - @tinycloud/node-sdk@3.12.0-beta.9

## 3.12.0-beta.8

### Patch Changes

- c070c4b: Policy, delegation, sharing and identity calls from Node and Web SDK objects now use the same storage-server routing as data calls. When only some writes in a multi-space operation succeed, the result now reports each one instead of a generic network error. Core objects you create directly keep using the host you pass in.

  Details: TC-2594

- Updated dependencies [c070c4b]
  - @tinycloud/sdk-core@3.12.0-beta.8
  - @tinycloud/node-sdk@3.12.0-beta.8
  - @tinycloud/replica@0.4.5-beta.3

## 3.12.0-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.7
- @tinycloud/replica@0.4.5-beta.2
- @tinycloud/sdk-core@3.12.0-beta.7

## 3.12.0-beta.6

### Minor Changes

- adfe9b5: `requestPermissions` on an OpenKey session now names the key it asks OpenKey to sign with. Every OpenKey sign request for a runtime grant carries the `keyId` of the connected account, and a client that is not connected is connected first (`connect()`, in the configured `mode`), so a restored session no longer opens a sign dialog that has no key. The signed message and the requested permissions are unchanged. This replaces the earlier refusal for a never-connected client: it now connects instead of falling back to the node's wallet signer.

  In popup mode (the default) a browser blocks a second popup opened after the user spent time in the connect popup, so the first Allow only connects: `requestPermissions` rejects with `OpenKeySigningKeyError` code `OPENKEY_CONNECTED_RETRY`, nothing is signed, and the second click signs with the connected key in one popup. Show your Allow button again on that code. `iframe` and `redirect` mode connect and sign in one click.

  New exported `OpenKeySigningKeyError` (with `OpenKeySigningKeyErrorCode`), thrown before any sign request: `OPENKEY_KEY_MISSING` (the client is not connected and cannot connect, or `connect()` returned no `keyId`), `OPENKEY_KEY_AMBIGUOUS` (the connected key is not the signed-in account's, or reports no address) and `OPENKEY_CONNECTED_RETRY`. The SDK never calls the client's `signMessage` without a `keyId`. If the session ends or changes while a connect or sign dialog is open, the grant is cancelled and the signature is not used. A signer set with `setRuntimePermissionSigner` still takes precedence.

  Details: TC-2281

## 3.12.0-beta.5

### Patch Changes

- 2139b24: Sign-in requests to OpenKey now include only the standard public members of the session key.

  Details: TC-2582

- Updated dependencies [2139b24]
  - @tinycloud/sdk-core@3.12.0-beta.5
  - @tinycloud/node-sdk@3.12.0-beta.5

## 3.12.0-beta.4

### Patch Changes

- Updated dependencies [ccf3347]
  - @tinycloud/sdk-core@3.12.0-beta.4
  - @tinycloud/node-sdk@3.12.0-beta.4
  - @tinycloud/replica@0.4.5-beta.1

## 3.12.0-beta.3

### Minor Changes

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

- 66a03e0: Route full-space reads and writes using verified owner-signed registry v2 memberships, with independent encryption-node transport and invocation audiences. Verify advertised node identities, preserve typed unreachable-node failures through secret operations and the CLI, and report incomplete multi-node writes explicitly. Read-only members may register their listed replicas without receiving ordinary writes.

  Breaking: registry routing is now always v2-first and fail-closed. Explicit or saved hosts and local discovery are used only for genuine no-entry onboarding; v1-only registrations and registered resources without destinations do not fall back. The obsolete legacy-fallback policy is removed. Existing no-entry onboarding remains supported.

  Register original mixed grants on the union of their listed data and encryption destinations. Stored-grant replay preserves node availability, identity and registry failures instead of converting them into missing authority or new approval requests; operations expose distinct routing error codes and retain partial registration outcomes.

  Request-bound imports may follow a verified full-resource registry destination when the issuer's transport host differs from the saved request/profile hint. Request/profile/audience/signed-scope checks remain binding; genuine absence retains strict host matching, and registered encryption or inventory entries never imply data membership.

  Accept supported capabilities/read in compact signed grants using the same closed service allowlist. Request-bound raw encryption permissions compare their exact network URN without mistaking the legacy encryption service marker for an owned data-space; explicit full-space and foreign-network bindings remain strict.

  Network-only vault/secret reads now reject typed routing failures from KV or decrypt rather than misreporting ciphertext failure. Canonical secret operations preserve sanitized identity, registry and availability codes. Data-write partial outcomes stay distinct from retryable grant-registration availability.

  Distinguish unavailable decryption transport from unavailable data storage with `DECRYPTION_DEPENDENCY_UNAVAILABLE`, retaining CLI network exit6 and naming the decryption service. A reachable decrypt endpoint returning503 keeps `SECRET_DECRYPT_FAILED` and exit1, without automatic retry or partial output.

  Use clear owner-facing data-storage and decryption-service outage messages while preserving network exit6 and #865's omission of automatic technical permission-request reasons.

  Details: TC-2481

### Patch Changes

- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
  - @tinycloud/sdk-core@3.12.0-beta.3
  - @tinycloud/node-sdk@3.12.0-beta.3
  - @tinycloud/replica@0.4.5-beta.0

## 3.12.0-beta.2

### Minor Changes

- 9ff4cf2: Expose `ensureSpaceHosted()` and allow restored sessions to host a missing primary space from a user gesture. Signing out during approval dismisses the prompt and rejects with an explicit cancellation error.

  Details: TC-2380

### Patch Changes

- Updated dependencies [9ff4cf2]
  - @tinycloud/node-sdk@3.12.0-beta.2

## 3.12.0-beta.1

### Minor Changes

- 55d52f7: `TinyCloudWeb.restoreSession()` now makes one bounded node read before it reports `"restored"`: it asks the node whether the restored session's primary space is hosted, waiting at most 5 seconds. It never prompts and never fails or delays the restore past that cap; an answer it cannot get is `"unknown"`. Read the result from the new `TinyCloudWeb.spaceHosting` getter (`"hosted"`, `"not-hosted"` or `"unknown"`). `signIn()` on a restored session whose space is not hosted returns the restored session, as before. Exports the `SpaceHosting` type.

  Details: TC-2380

### Patch Changes

- Updated dependencies [55d52f7]
  - @tinycloud/node-sdk@3.12.0-beta.1

## 3.11.1-beta.0

### Patch Changes

- 5817c2b: `TinyCloudWeb.signOut()` clears local state first. The node's sign-out starts at once, but `signOut()` waits for it for at most 3 seconds after the persisted session is cleared, so a node call that never answers (for example after a revoked grant) no longer leaves the tab signed in. When the 3 seconds pass, `signOut()` resolves while the node's own cleanup may still be running; the local session is already gone, but callers should not assume the node-side cleanup has finished. Errors the node's sign-out raises within that time still reject `signOut()`, as before. A session whose stored record could not be removed is now fenced in `BrowserSessionStorage` (`markSignedOut` / `isSignedOut`), so a reload cannot restore it; a successful `clear` or a different saved session lifts the fence. Other `ISessionStorage` implementations keep only the in-memory block, and a sign-out with no live session (a restore still pending) fences nothing: only the in-memory block applies there.

  `signOut()` in both SDKs clears the stored session only when it is still the session being signed out (same signature): a sign-out that finishes after a newer sign-in for the same address no longer erases the newer saved copy.

  `FileSessionStorage.save` writes a temp file (mode 0600, so the saved file is owner-only) and renames it, so a failed write keeps the previous session. `FileSessionStorage.load` no longer deletes a file it cannot read or parse; it rejects with `Could not read session file <path>: <cause>` and leaves the file. Expired and schema-invalid files are still removed.

  Details: TC-2379

- Updated dependencies [5817c2b]
  - @tinycloud/node-sdk@3.11.1-beta.0

## 3.11.1

### Patch Changes

- Sign-in requests to OpenKey now include only the standard public members of the session key.

  Details: TC-2582

- Updated dependencies
  - @tinycloud/sdk-core@3.11.1
  - @tinycloud/node-sdk@3.11.1

## 3.11.0

### Minor Changes

- 75c0432: `openkey.expiryChangeable` is a new TinyCloudWeb option. When true, the OpenKey request tells OpenKey the user may change the session expiry, and the session is built with the expiry the user signed. It is a pass-through: `@openkey/sdk` >= 0.13.0 (beta: 0.13.0-beta.0) forwards it and the option is inert on 0.12.x, so nothing changes until the app also updates `@openkey/sdk`.

  `openkey.maxExpiresAt` (epoch milliseconds, a `Date`, or a function read when the approval comes back) sets the latest expiry the app accepts; a later signed expiry is refused before the session is built or stored, and the value is never sent to OpenKey.

  Details: TC-2276

### Patch Changes

- cb0c6ce: When an app opts in with `openkey.expiryChangeable`, TinyCloudWeb now accepts a changed session expiry of any length up to 9999-12-31, including 11 or 100 years. It no longer refuses an expiry more than 10 years away. An expiry later than 9999-12-31, or one that is not a date, is refused with a message that names the date.

  Details: TC-2272

- Updated dependencies [dc48089]
- Updated dependencies [75c0432]
- Updated dependencies [75c0432]
- Updated dependencies [cb0c6ce]
- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0
  - @tinycloud/sdk-core@3.11.0
  - @tinycloud/replica@0.4.4

## 3.11.0-beta.2

### Patch Changes

- Updated dependencies [dc48089]
  - @tinycloud/node-sdk@3.11.0-beta.2
  - @tinycloud/replica@0.4.4-beta.0
  - @tinycloud/sdk-core@3.11.0-beta.2

## 3.11.0-beta.1

### Patch Changes

- cb0c6ce: When an app opts in with `openkey.expiryChangeable`, TinyCloudWeb now accepts a changed session expiry of any length up to 9999-12-31, including 11 or 100 years. It no longer refuses an expiry more than 10 years away. An expiry later than 9999-12-31, or one that is not a date, is refused with a message that names the date.

  Details: TC-2272

- Updated dependencies [cb0c6ce]
- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0-beta.1
  - @tinycloud/sdk-core@3.11.0-beta.1

## 3.11.0-beta.0

### Minor Changes

- 75c0432: `openkey.expiryChangeable` is a new TinyCloudWeb option. When true, the OpenKey request tells OpenKey the user may change the session expiry, and the session is built with the expiry the user signed. It is a pass-through: `@openkey/sdk` >= 0.13.0 (beta: 0.13.0-beta.0) forwards it and the option is inert on 0.12.x, so nothing changes until the app also updates `@openkey/sdk`.

  `openkey.maxExpiresAt` (epoch milliseconds, a `Date`, or a function read when the approval comes back) sets the latest expiry the app accepts; a later signed expiry is refused before the session is built or stored, and the value is never sent to OpenKey.

  Details: TC-2276

### Patch Changes

- Updated dependencies [75c0432]
- Updated dependencies [75c0432]
  - @tinycloud/node-sdk@3.11.0-beta.0
  - @tinycloud/sdk-core@3.11.0-beta.0

## 3.10.0

### Minor Changes

- d02c63e: `@tinycloud/web-sdk/credentials` exports two more held-credential functions. `probeHeldStoreAccess({ kv, ownerDid })` makes one `kv.list` of the account's `v1/held/` prefix and nothing else (no cursor, no read, no write): it resolves when the list is ok, throws `PERMISSION_DENIED` (the same text as the read functions) for a typed kv 401 or 403, and `OFFLINE` for any other failure; it checks list access only, so a session with list but not get passes it and fails later on get. `deleteHeldCredential({ kv, ownerDid, recordId })` (already built and tested in the held store, now public) deletes one record and returns `true`, `false` for a failed delete that is not a permission failure, or throws `PERMISSION_DENIED` for a delete the session may not make; it needs `kv del` on `v1/held/`. Both refuse a non-mainnet owner (`ACTIVE_SESSION_REQUIRED`) before any kv call. `pruneHeldCredentials` is not exported. `CREDENTIALS.md` documents both.

  Details: TC-1454

### Patch Changes

- Updated dependencies [1d688b3]
- Updated dependencies [81fe64e]
- Updated dependencies [7f81a1d]
  - @tinycloud/share-envelope@1.5.0
  - @tinycloud/replica@0.4.3
  - @tinycloud/share-sdk@1.4.4
  - @tinycloud/sdk-core@3.10.0
  - @tinycloud/node-sdk@3.10.0

## 3.10.0-beta.3

### Patch Changes

- Updated dependencies [81fe64e]
  - @tinycloud/replica@0.4.3-beta.0
  - @tinycloud/node-sdk@3.10.0-beta.3

## 3.10.0-beta.2

### Patch Changes

- Updated dependencies [7f81a1d]
  - @tinycloud/share-sdk@1.4.4-beta.1
  - @tinycloud/sdk-core@3.10.0-beta.2
  - @tinycloud/node-sdk@3.10.0-beta.2

## 3.10.0-beta.1

### Patch Changes

- Updated dependencies [1d688b3]
  - @tinycloud/share-envelope@1.5.0-beta.0
  - @tinycloud/node-sdk@3.10.0-beta.1
  - @tinycloud/sdk-core@3.10.0-beta.1
  - @tinycloud/share-sdk@1.4.4-beta.0

## 3.10.0-beta.0

### Minor Changes

- d02c63e: `@tinycloud/web-sdk/credentials` exports two more held-credential functions. `probeHeldStoreAccess({ kv, ownerDid })` makes one `kv.list` of the account's `v1/held/` prefix and nothing else (no cursor, no read, no write): it resolves when the list is ok, throws `PERMISSION_DENIED` (the same text as the read functions) for a typed kv 401 or 403, and `OFFLINE` for any other failure; it checks list access only, so a session with list but not get passes it and fails later on get. `deleteHeldCredential({ kv, ownerDid, recordId })` (already built and tested in the held store, now public) deletes one record and returns `true`, `false` for a failed delete that is not a permission failure, or throws `PERMISSION_DENIED` for a delete the session may not make; it needs `kv del` on `v1/held/`. Both refuse a non-mainnet owner (`ACTIVE_SESSION_REQUIRED`) before any kv call. `pruneHeldCredentials` is not exported. `CREDENTIALS.md` documents both.

  Details: TC-1454

## 3.9.1

### Patch Changes

- Updated dependencies [8d278fb]
- Updated dependencies [29fd1f9]
- Updated dependencies [8d278fb]
- Updated dependencies [e8d42b5]
  - @tinycloud/node-sdk@3.9.1
  - @tinycloud/replica@0.4.2
  - @tinycloud/sdk-core@3.9.1
  - @tinycloud/share-sdk@1.4.3

## 3.9.1-beta.1

### Patch Changes

- Updated dependencies [29fd1f9]
  - @tinycloud/replica@0.4.2-beta.0
  - @tinycloud/node-sdk@3.9.1-beta.1

## 3.9.1-beta.0

### Patch Changes

- Updated dependencies [8d278fb]
- Updated dependencies [8d278fb]
- Updated dependencies [e8d42b5]
  - @tinycloud/node-sdk@3.9.1-beta.0
  - @tinycloud/sdk-core@3.9.1-beta.0
  - @tinycloud/share-sdk@1.4.3-beta.0

## 3.9.0

### Minor Changes

- a9bc978: The SDK can acquire a `tinycloud.email-held/v1` credential from the witness, for a caller that opts in per call. Nothing is enabled by default: the held profile stays disabled, and a call without `allowHeldProfile: true` is refused `PROFILE_UNAVAILABLE` before any request. `@tinycloud/node-sdk`: `acquireEmailProof`, `requestEmailProofCode` and `completeEmailProof` take `allowHeldProfile: true`; the holder is a canonical `did:pkh:eip155:1` (EIP-55) account with `EIP191`; the address is trimmed, refused if non-ASCII, lowercased and checked against the witness's rules (`ADDRESS_INVALID` before any request); the account binding the witness serves is checked against the SDK's own values before the wallet is asked to sign; the result is verified with the held verifier against the pinned issuer and cross-checked against the request. New public error code `CLIENT_CLOCK_SKEW` (not recoverable; default message "Your device clock is more than 5 minutes behind. Correct it and try again."): a device clock more than 5 minutes behind the witness is refused after the create call and before the code is mailed. `DESCRIPTOR_MISMATCH` and `UNSUPPORTED_VERSION` from the witness map to `PROFILE_UNAVAILABLE`. `EmailProofResult.verified` is now the ticket or the held verifier's result (`isTicketEmailProofResult` narrows it), and `EMAIL_PROOF_PINS` is exported from `@tinycloud/node-sdk/credentials`. `@tinycloud/sdk-core`: the credential descriptor and holder binding accept the held account shape next to the ticket shape (`AccountHolderBinding`, `TicketHolderBinding`, `ACCOUNT_HOLDER_BINDING_DOMAIN`). `@tinycloud/web-sdk`: `createAccountHolderSigner` signs only an exact held account binding for its own account and refuses any other bytes with `HOLDER_INVALID` before the wallet is called; `acquireHeldCredential` takes `allowHeldProfile`, checks that the issuer policy accepts the pinned issuer and reads the member's storage strictly before any request (a failed read is `OFFLINE`), and stores at `max(client time, credential iat)`. `@tinycloud/courier` stores ticket credentials only (a held result is refused there).

  Only the email-proof functions (and the held source that forwards their `allowHeldProfile: true`) reach the held profile. `OpenCredentialsHttpTransport` (constructor option) and `interpretCredentialFlow` (input) refuse an account-bound descriptor with `UNSUPPORTED_PROFILE`, before any request, unless called with `allowAccountSubject: true`. That is a public option of both; the SDK's own callers pass it only for the held profile, after the per-call opt-in was accepted. The `CredentialsService` operations (`acquire`, `ensure`, `verify`) refuse a held requirement or descriptor with `UNSUPPORTED_PROFILE` and `publishEmailShareV3` refuses it; `validateCredentialFlowDescriptor` stays shape-only. A held request that stopped after a failed wallet prompt (`SIGNATURE_REJECTED`, recoverable, the pending kept) or a failed notice (`ISSUER_UNAVAILABLE`) is retried with the same pending: the SDK reads the binding again and checks it, does not ask the wallet again after the signature was accepted, and mails no second code. On the retry the `jti` of the binding is format-checked only (contract addendum A3): a witness that serves a different `jti` is detected only when the credential disagrees with it, after the notice was sent. The file pending store persists a held request's non-secret `serverExpiresAt` (a ticket file is unchanged) and adds no other secret. `HELD_ACCOUNT_BINDING_PINS` (exported from `@tinycloud/node-sdk/credentials`) holds the static fields of the account binding; the create request, the binding checks and the web-sdk account signer all use it, and the signer refuses a binding with free text in any field. In `@tinycloud/web-sdk` the account signer copies its input once and decodes it strictly (a byte-order mark is refused); a cache miss without the opt-in is `PROFILE_UNAVAILABLE`. `email-publish-v3` refuses a descriptor that is not a ticket descriptor.

  Details: TC-2254

### Patch Changes

- 614c1c2: Held credentials for the claim screen. `@tinycloud/sdk-core/held-credentials` adds `buildHeldPresentationSiwe` and `checkReturnedPresentation`, and `verifyHeldEmailCredential` now also returns the signed `issuedAt`. `@tinycloud/web-sdk/credentials` now exports `createAccountHolderSigner`, `storeHeldCredential`, `findHeldCredential`, `acquireHeldCredential` and a new `listHeldEmailCredentials`, which returns all of one account's valid held email credentials: owner only; expired, revoked, unverifiable and within-10-minutes-of-expiry records are left out (the same margin as `findHeldCredential`); newest `issuedAt` first. That entry now imports `@tinycloud/sdk-core` instead of bundling a copy, so parse the issuer set with `parseIssuerSet` from `@tinycloud/sdk-core/held-credentials` and `CredentialError` is sdk-core's own class. `HeldMatch` gains `recordId`, `email`, `issuedAt`, `expiresAt` and `issuer`, all read from the re-verified credential. `@tinycloud/node-sdk` keeps the held profile disabled and no longer resumes a pending code request of another profile for the same address.

  Details: TC-1454

- 9758dfd: A held-credential storage call the app session may not make is now `CredentialError` code `PERMISSION_DENIED`, not `OFFLINE`: `listHeldEmailCredentials`, `findHeldCredential`, `deleteHeldCredential`, `pruneHeldCredentials` and `acquireHeldCredential`'s read of the store throw it when kv answers 401 or 403 (`This app can't read held credentials: the session may lack kv get and list on v1/held/ (skipPrefix), or may need to sign in again.`, or the same shape for delete with kv del; the node answers 401 both for a missing capability and for a stale session, so the text names both). The decision reads the typed kv error status, never its message text; a real network failure stays `OFFLINE`, and a failed write after a successful issue stays `VERIFIED_NOT_SAVED` (a write or read-back refused by kv 401/403 adds the fixed marker `details.state === "permission_denied"`, nothing else from the kv error). `PERMISSION_DENIED` is an additive code in `@tinycloud/sdk-core`'s `CredentialErrorCode` and is not recoverable by retrying. `findHeldCredential` still reads a failed list that is not a permission failure as "not found". `@tinycloud/web-sdk` `CREDENTIALS.md` now lists the manifest grant the held functions need (`tinycloud.kv` get, list, put, del on `v1/held/`, `skipPrefix: true`). `@tinycloud/node-sdk`: the local refusal of the disabled held profile (`PROFILE_UNAVAILABLE`, no witness contacted) now says "This SDK build doesn't enable the email verification profile."; the code is unchanged, and the witness-side `PROFILE_UNAVAILABLE` keeps "The witness does not offer the email verification profile.". `@tinycloud/web-sdk`: the account signer's refusals of its input (`HOLDER_INVALID`, 0 sign calls, behaviour unchanged) now say "The wallet signer signs only the exact account binding for this request." instead of the generic "Holder must be a did:key Ed25519 identifier."; the refusal of a non-mainnet-account did and of a bad signature returned by the wallet keep the shared text, and so does the did:key holder refusal in `@tinycloud/node-sdk`.

  Details: TC-1454

- f1744fb: `requestPermissions` on an OpenKey session signs the runtime grant through the OpenKey client the session was established with, so the Delegations tab's "Allow delegation list" completes. New `TinyCloudWeb.setRuntimePermissionSigner(signer?)` sets a signer for runtime permission grants only, for apps whose sign-in is not the SDK's OpenKey flow; sign-out, a new sign-in, a restore or a session for another account clear it. `grantRuntimePermissions` accepts `signMessage` to sign the prepared SIWE in place of the connected signer, and refuses a message that is not in canonical form, or a signature that does not recover to the session's account from the exact message bytes.

  The permission prompt for `tinycloud.delegation/list` shows OpenKey's label and sentence for reading the delegation list; other delegation actions read "Manage your delegations (action)". When the panel's permission request throws, the error's name and code are written to the console and the SDK debug log; the panel text is unchanged.

  Details: TC-2113

- c523295: `requestPermissions` on a restored session whose OpenKey client was never connected no longer opens an OpenKey sign popup that hangs on "Please connect first to sign messages." It refuses before any popup and makes no OpenKey call. When no wallet provider is configured the node throws its usual "grantRuntimePermissions requires wallet mode with a signer or privateKey." error, as in 3.8.0; with a provider the grant falls through to the node's wallet signer exactly as in 3.8.0. The OpenKey client still signs the runtime grant when this instance's session was established through it, or when its `connect()` has run (the client's in-memory `lastAuth` is set); a client that does not expose `lastAuth` (an `@openkey/sdk` shape this SDK does not know) behaves as before. A signer set with `setRuntimePermissionSigner` still wins, and a wallet-mode session signs with its own signer. An app that connects through a different OpenKey instance than `config.openkey.client`, or restores after an authorize-only sign-in, must call `openkey.connect()` on the configured client or `setRuntimePermissionSigner`.

  Details: TC-2281

- 7d3f8df: README: `signIn()` restores a stored session only when it covers the app's current manifest. The check is local and does not contact the node, so a session the node rejects is still restored; call `signOut()` before `signIn()` to force a fresh consent.

  Details: TC-2267

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [9758dfd]
- Updated dependencies [a9bc978]
- Updated dependencies [a04807f]
- Updated dependencies [5e47629]
- Updated dependencies [b0da170]
- Updated dependencies [853774e]
- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.9.0
  - @tinycloud/sdk-core@3.9.0
  - @tinycloud/replica@0.4.1
  - @tinycloud/share-envelope@1.4.1
  - @tinycloud/share-sdk@1.4.2

## 3.9.0-beta.9

### Patch Changes

- c523295: `requestPermissions` on a restored session whose OpenKey client was never connected no longer opens an OpenKey sign popup that hangs on "Please connect first to sign messages." It refuses before any popup and makes no OpenKey call. When no wallet provider is configured the node throws its usual "grantRuntimePermissions requires wallet mode with a signer or privateKey." error, as in 3.8.0; with a provider the grant falls through to the node's wallet signer exactly as in 3.8.0. The OpenKey client still signs the runtime grant when this instance's session was established through it, or when its `connect()` has run (the client's in-memory `lastAuth` is set); a client that does not expose `lastAuth` (an `@openkey/sdk` shape this SDK does not know) behaves as before. A signer set with `setRuntimePermissionSigner` still wins, and a wallet-mode session signs with its own signer. An app that connects through a different OpenKey instance than `config.openkey.client`, or restores after an authorize-only sign-in, must call `openkey.connect()` on the configured client or `setRuntimePermissionSigner`.

  Details: TC-2281

## 3.9.0-beta.8

### Patch Changes

- Updated dependencies [b0da170]
  - @tinycloud/share-envelope@1.4.1-beta.1
  - @tinycloud/node-sdk@3.9.0-beta.8
  - @tinycloud/sdk-core@3.9.0-beta.8
  - @tinycloud/share-sdk@1.4.2-beta.2

## 3.9.0-beta.7

### Patch Changes

- 7d3f8df: README: `signIn()` restores a stored session only when it covers the app's current manifest. The check is local and does not contact the node, so a session the node rejects is still restored; call `signOut()` before `signIn()` to force a fresh consent.

  Details: TC-2267

## 3.9.0-beta.6

### Patch Changes

- Updated dependencies [a04807f]
  - @tinycloud/replica@0.4.1-beta.0
  - @tinycloud/node-sdk@3.9.0-beta.6

## 3.9.0-beta.5

### Patch Changes

- 9758dfd: A held-credential storage call the app session may not make is now `CredentialError` code `PERMISSION_DENIED`, not `OFFLINE`: `listHeldEmailCredentials`, `findHeldCredential`, `deleteHeldCredential`, `pruneHeldCredentials` and `acquireHeldCredential`'s read of the store throw it when kv answers 401 or 403 (`This app can't read held credentials: the session may lack kv get and list on v1/held/ (skipPrefix), or may need to sign in again.`, or the same shape for delete with kv del; the node answers 401 both for a missing capability and for a stale session, so the text names both). The decision reads the typed kv error status, never its message text; a real network failure stays `OFFLINE`, and a failed write after a successful issue stays `VERIFIED_NOT_SAVED` (a write or read-back refused by kv 401/403 adds the fixed marker `details.state === "permission_denied"`, nothing else from the kv error). `PERMISSION_DENIED` is an additive code in `@tinycloud/sdk-core`'s `CredentialErrorCode` and is not recoverable by retrying. `findHeldCredential` still reads a failed list that is not a permission failure as "not found". `@tinycloud/web-sdk` `CREDENTIALS.md` now lists the manifest grant the held functions need (`tinycloud.kv` get, list, put, del on `v1/held/`, `skipPrefix: true`). `@tinycloud/node-sdk`: the local refusal of the disabled held profile (`PROFILE_UNAVAILABLE`, no witness contacted) now says "This SDK build doesn't enable the email verification profile."; the code is unchanged, and the witness-side `PROFILE_UNAVAILABLE` keeps "The witness does not offer the email verification profile.". `@tinycloud/web-sdk`: the account signer's refusals of its input (`HOLDER_INVALID`, 0 sign calls, behaviour unchanged) now say "The wallet signer signs only the exact account binding for this request." instead of the generic "Holder must be a did:key Ed25519 identifier."; the refusal of a non-mainnet-account did and of a bad signature returned by the wallet keep the shared text, and so does the did:key holder refusal in `@tinycloud/node-sdk`.

  Details: TC-1454

- Updated dependencies [9758dfd]
  - @tinycloud/sdk-core@3.9.0-beta.5
  - @tinycloud/node-sdk@3.9.0-beta.5

## 3.9.0-beta.4

### Minor Changes

- a9bc978: The SDK can acquire a `tinycloud.email-held/v1` credential from the witness, for a caller that opts in per call. Nothing is enabled by default: the held profile stays disabled, and a call without `allowHeldProfile: true` is refused `PROFILE_UNAVAILABLE` before any request. `@tinycloud/node-sdk`: `acquireEmailProof`, `requestEmailProofCode` and `completeEmailProof` take `allowHeldProfile: true`; the holder is a canonical `did:pkh:eip155:1` (EIP-55) account with `EIP191`; the address is trimmed, refused if non-ASCII, lowercased and checked against the witness's rules (`ADDRESS_INVALID` before any request); the account binding the witness serves is checked against the SDK's own values before the wallet is asked to sign; the result is verified with the held verifier against the pinned issuer and cross-checked against the request. New public error code `CLIENT_CLOCK_SKEW` (not recoverable; default message "Your device clock is more than 5 minutes behind. Correct it and try again."): a device clock more than 5 minutes behind the witness is refused after the create call and before the code is mailed. `DESCRIPTOR_MISMATCH` and `UNSUPPORTED_VERSION` from the witness map to `PROFILE_UNAVAILABLE`. `EmailProofResult.verified` is now the ticket or the held verifier's result (`isTicketEmailProofResult` narrows it), and `EMAIL_PROOF_PINS` is exported from `@tinycloud/node-sdk/credentials`. `@tinycloud/sdk-core`: the credential descriptor and holder binding accept the held account shape next to the ticket shape (`AccountHolderBinding`, `TicketHolderBinding`, `ACCOUNT_HOLDER_BINDING_DOMAIN`). `@tinycloud/web-sdk`: `createAccountHolderSigner` signs only an exact held account binding for its own account and refuses any other bytes with `HOLDER_INVALID` before the wallet is called; `acquireHeldCredential` takes `allowHeldProfile`, checks that the issuer policy accepts the pinned issuer and reads the member's storage strictly before any request (a failed read is `OFFLINE`), and stores at `max(client time, credential iat)`. `@tinycloud/courier` stores ticket credentials only (a held result is refused there).

  Only the email-proof functions (and the held source that forwards their `allowHeldProfile: true`) reach the held profile. `OpenCredentialsHttpTransport` (constructor option) and `interpretCredentialFlow` (input) refuse an account-bound descriptor with `UNSUPPORTED_PROFILE`, before any request, unless called with `allowAccountSubject: true`. That is a public option of both; the SDK's own callers pass it only for the held profile, after the per-call opt-in was accepted. The `CredentialsService` operations (`acquire`, `ensure`, `verify`) refuse a held requirement or descriptor with `UNSUPPORTED_PROFILE` and `publishEmailShareV3` refuses it; `validateCredentialFlowDescriptor` stays shape-only. A held request that stopped after a failed wallet prompt (`SIGNATURE_REJECTED`, recoverable, the pending kept) or a failed notice (`ISSUER_UNAVAILABLE`) is retried with the same pending: the SDK reads the binding again and checks it, does not ask the wallet again after the signature was accepted, and mails no second code. On the retry the `jti` of the binding is format-checked only (contract addendum A3): a witness that serves a different `jti` is detected only when the credential disagrees with it, after the notice was sent. The file pending store persists a held request's non-secret `serverExpiresAt` (a ticket file is unchanged) and adds no other secret. `HELD_ACCOUNT_BINDING_PINS` (exported from `@tinycloud/node-sdk/credentials`) holds the static fields of the account binding; the create request, the binding checks and the web-sdk account signer all use it, and the signer refuses a binding with free text in any field. In `@tinycloud/web-sdk` the account signer copies its input once and decodes it strictly (a byte-order mark is refused); a cache miss without the opt-in is `PROFILE_UNAVAILABLE`. `email-publish-v3` refuses a descriptor that is not a ticket descriptor.

  Details: TC-2254

### Patch Changes

- Updated dependencies [a9bc978]
  - @tinycloud/sdk-core@3.9.0-beta.4
  - @tinycloud/node-sdk@3.9.0-beta.4

## 3.9.0-beta.3

### Patch Changes

- 614c1c2: Held credentials for the claim screen. `@tinycloud/sdk-core/held-credentials` adds `buildHeldPresentationSiwe` and `checkReturnedPresentation`, and `verifyHeldEmailCredential` now also returns the signed `issuedAt`. `@tinycloud/web-sdk/credentials` now exports `createAccountHolderSigner`, `storeHeldCredential`, `findHeldCredential`, `acquireHeldCredential` and a new `listHeldEmailCredentials`, which returns all of one account's valid held email credentials: owner only; expired, revoked, unverifiable and within-10-minutes-of-expiry records are left out (the same margin as `findHeldCredential`); newest `issuedAt` first. That entry now imports `@tinycloud/sdk-core` instead of bundling a copy, so parse the issuer set with `parseIssuerSet` from `@tinycloud/sdk-core/held-credentials` and `CredentialError` is sdk-core's own class. `HeldMatch` gains `recordId`, `email`, `issuedAt`, `expiresAt` and `issuer`, all read from the re-verified credential. `@tinycloud/node-sdk` keeps the held profile disabled and no longer resumes a pending code request of another profile for the same address.

  Details: TC-1454

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
  - @tinycloud/node-sdk@3.9.0-beta.3
  - @tinycloud/sdk-core@3.9.0-beta.3

## 3.8.1-beta.2

### Patch Changes

- Updated dependencies [853774e]
  - @tinycloud/share-sdk@1.4.2-beta.1
  - @tinycloud/node-sdk@3.8.1-beta.2
  - @tinycloud/sdk-core@3.8.1-beta.2

## 3.8.1-beta.1

### Patch Changes

- Updated dependencies [5e47629]
  - @tinycloud/share-envelope@1.4.1-beta.0
  - @tinycloud/node-sdk@3.8.1-beta.1
  - @tinycloud/sdk-core@3.8.1-beta.1
  - @tinycloud/share-sdk@1.4.2-beta.0

## 3.8.1-beta.0

### Patch Changes

- f1744fb: `requestPermissions` on an OpenKey session signs the runtime grant through the OpenKey client the session was established with, so the Delegations tab's "Allow delegation list" completes. New `TinyCloudWeb.setRuntimePermissionSigner(signer?)` sets a signer for runtime permission grants only, for apps whose sign-in is not the SDK's OpenKey flow; sign-out, a new sign-in, a restore or a session for another account clear it. `grantRuntimePermissions` accepts `signMessage` to sign the prepared SIWE in place of the connected signer, and refuses a message that is not in canonical form, or a signature that does not recover to the session's account from the exact message bytes.

  The permission prompt for `tinycloud.delegation/list` shows OpenKey's label and sentence for reading the delegation list; other delegation actions read "Manage your delegations (action)". When the panel's permission request throws, the error's name and code are written to the console and the SDK debug log; the panel text is unchanged.

  Details: TC-2113

- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.8.1-beta.0

## 3.8.0

### Minor Changes

- c541786: Manifests can declare named keys in the app's key namespace, with an optional `keys_app_id`. Sign-in includes the declared key permissions when the node supports named keys, prepares creatable key paths, and exposes the signed-in named-key client through `keys`.

  Details: TC-1977

- 4a19c47: Signing out erases the local copy before `signOut()` resolves: the browser replica database is deleted under the origin gate lock after the deny commit, and the same erase runs when a different account signs in on a live session. The deny floor and logout marker in `localStorage` are kept.

  If the delete is blocked or the deny kept the keys (`marker`, `unguarded`), the erase is retried three times in total (150 ms, then 450 ms apart), the logout marker makes the next load finish it, and `signOut()` still resolves for `marker`. `unguarded` still rejects, now with `code: "REPLICA_PURGE_FAILED"` unless the erase completed. After the retries `replica.purge.failed` fires (`TinyCloudWeb.on` / `TinyCloudNode.on`) with `trigger`, a typed `reason` and `retryNow`.

  `tcw.replication.purgeLocalCopy()` runs the erase on demand and returns `{ ok: true }` or `{ ok: false, retryNow }`; it never touches a live session. New exported types: `ReplicaPurgeFailedEvent`, `ReplicaPurgeLocalCopyResult`, `ReplicaPurgeTrigger`, `ReplicaLocalEraseOutcome`, `ReplicaPurgeError`. `ReplicaLifecycleGate` gains the optional browser method `eraseLocalCopy`.

  A restore with replication configured and no wallet provider stays gated, now with the gate reason `wallet_provider_required` instead of `gate_unavailable`. A read-only provider (silent `eth_accounts`, signing methods that throw) still restores.

  Details: TC-1888

- 5d9d314: TinyCloudWeb supports OpenKey authorize-sign with popup approval and an optional prepared SIWE for click-triggered sign-in.

  Details: TC-1977

- 2789240: Replication accepts `syncScope: "prefixes"`, which keeps kv/sync on the declared prefixes at sign-in instead of widening to a root entry that covers them.

  Details: TC-2043

- 7ad13f9: The Delegations tab of the TinyCloud panel has an "Allow delegation list" button when the session cannot list delegations and the page can show the SDK's permission prompt (a page signer and a manifest). It asks for `tinycloud.delegation/list` on the app's own space only, for up to 7 days (the SDK shortens it to the session's expiry), and reloads the tab when approved. The node answers a `delegation/list` proof for any of the owner's spaces with the whole account's delegation list, so the tab says the list covers every app and link across the account and shows no keys or contents. A decline leaves the tab as it was; an error shows a short error line. Without a page signer or manifest the tab keeps its text and tells the user to sign in again.

  The permission the panel requests is kept with the stored session record and activated again when the session is restored after a reload. Only the panel's own grant is kept: a grant that is anything more than that one entry (for example an app's larger grant that already covered the request) is not stored. On restore each grant is verified from its signed bytes (CID, expiry, audience and abilities come from the signature, not from stored fields) and must be exactly the panel's entry. A grant the node refuses for good is removed (expired, issued to another session key, rejected by the node); a grant that failed because the node could not be reached or answered 408, 429 or 5xx is kept for the next reload. A sign-out, a new sign-in or the session's expiry removes them. A storage or node failure at this step never fails the restore, and the restore waits at most 4 seconds for the node. `BrowserSessionStorage` has `saveRuntimeGrants` and `loadRuntimeGrants` for this; neither rejects.

  New `ui.platform` option: `"web"` (default) or `"native"`. With `"native"` the Delegations tab shows the button disabled with an explanation, because a desktop or mobile shell cannot show the permission prompt from the page.

  Details: TC-2113

### Patch Changes

- 32ed899: Re-export `isAppKeyHostBound(keysAppId, origin)` from the web SDK entry point.

  Details: TC-1977

- 49f3665: The issued-delegation code (the `direction: "issued"` query and its paging, `queryAllIssued`, `revokeIssued`, the 401/403/400/503 mapping) is its own module, exported as `@tinycloud/sdk-core/delegations/issued`. `DelegationManager.query({ direction: "issued" })`, `queryAllIssued` and `revokeIssued` keep their signatures and results and load that module with a dynamic `import()` on first use. `@tinycloud/web-sdk` builds it as the lazy chunk `delegations-issued.mjs` / `delegations-issued.cjs` next to `index.*` and `credentials.*`, so those bundles carry only the loader.

  Details: TC-2132

- 44c439a: The settings panel's background reads only go out when the session holds the ability they need. The account index read, the delegation query (account space, then the session's own space) and the storage status read are each checked against the session's ReCap first; a read the session cannot make is not sent and shows as unavailable or needing permission. An account read refused with 401 or 403 is not retried; other failures keep their single retry. `DelegationManager.query` takes an optional second argument `{ spaces }` that sets which spaces the query is signed for. Sessions that hold the abilities make the same requests as before.

  Details: TC-2038

- ced1bbf: Constructing TinyCloudWeb without a location no longer throws; the UI client registers only when a location is present.

  Details: TC-2072

- 134bc7b: TinyCloudWeb reads the SIWE domain without throwing when window has no location.

  Details: TC-2127

- 9fb359a: Allow explicit runtime permission requests to create one exact `share/<id>` named key on the current owner's default encryption network. Validate the owner, resource and action before consent, bind approval to the same signed session, and activate only the requested key-create authority. Native shells without a supported permission-request path refuse rather than falling back to a web signer. Static manifests and native authority ceilings are unchanged.

  Keep runtime permission approval bound to the captured session key through signing and activation.

  Details: TC-2192

- 89241fb: The panel keeps its header, close control and content inside the device safe areas (iOS notch, status bar, home indicator, landscape side insets). The header stays at the top inside the safe area while the content scrolls, and a downward swipe of at least 60 px on the header closes the panel on touch devices. `tc.ui.setButtonVisible(visible: boolean)` shows or hides the floating button at runtime: `true` shows it even under `ui.button: false` and clears the stored hidden flag, `false` hides it without writing that flag.

  Details: TC-2130

- Updated dependencies [15080ed]
- Updated dependencies [32ed899]
- Updated dependencies [49f3665]
- Updated dependencies [20a872e]
- Updated dependencies [479205d]
- Updated dependencies [19048ec]
- Updated dependencies [c6b4703]
- Updated dependencies [92e4bd0]
- Updated dependencies [e740a6d]
- Updated dependencies [c541786]
- Updated dependencies [e839be0]
- Updated dependencies [e424ba9]
- Updated dependencies [812a818]
- Updated dependencies [0b024c2]
- Updated dependencies [7b22f61]
- Updated dependencies [4a19c47]
- Updated dependencies [5d9d314]
- Updated dependencies [44c439a]
- Updated dependencies [2789240]
- Updated dependencies [f167805]
- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
- Updated dependencies [812a818]
  - @tinycloud/node-sdk@3.8.0
  - @tinycloud/sdk-core@3.8.0
  - @tinycloud/share-envelope@1.4.0
  - @tinycloud/replica@0.4.0
  - @tinycloud/share-sdk@1.4.1

## 3.8.0-beta.23

### Patch Changes

- Updated dependencies [e839be0]
  - @tinycloud/share-sdk@1.4.1-beta.4
  - @tinycloud/node-sdk@3.8.0-beta.23
  - @tinycloud/sdk-core@3.8.0-beta.23

## 3.8.0-beta.22

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.22
- @tinycloud/replica@0.4.0-beta.6
- @tinycloud/sdk-core@3.8.0-beta.22

## 3.8.0-beta.21

### Patch Changes

- 9fb359a: Allow explicit runtime permission requests to create one exact `share/<id>` named key on the current owner's default encryption network. Validate the owner, resource and action before consent, bind approval to the same signed session, and activate only the requested key-create authority. Native shells without a supported permission-request path refuse rather than falling back to a web signer. Static manifests and native authority ceilings are unchanged.

  Keep runtime permission approval bound to the captured session key through signing and activation.

  Details: TC-2192

- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
  - @tinycloud/sdk-core@3.8.0-beta.21
  - @tinycloud/node-sdk@3.8.0-beta.21

## 3.8.0-beta.20

### Patch Changes

- Updated dependencies [e424ba9]
  - @tinycloud/node-sdk@3.8.0-beta.20
  - @tinycloud/sdk-core@3.8.0-beta.20

## 3.8.0-beta.19

### Patch Changes

- Updated dependencies [19048ec]
  - @tinycloud/share-envelope@1.4.0-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.19
  - @tinycloud/sdk-core@3.8.0-beta.19
  - @tinycloud/share-sdk@1.4.1-beta.3

## 3.8.0-beta.18

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.18
- @tinycloud/replica@0.4.0-beta.5
- @tinycloud/sdk-core@3.8.0-beta.18

## 3.8.0-beta.17

### Patch Changes

- Updated dependencies [0b024c2]
  - @tinycloud/share-sdk@1.4.1-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.17
  - @tinycloud/sdk-core@3.8.0-beta.17

## 3.8.0-beta.16

### Patch Changes

- Updated dependencies [812a818]
- Updated dependencies [812a818]
  - @tinycloud/node-sdk@3.8.0-beta.16
  - @tinycloud/sdk-core@3.8.0-beta.16
  - @tinycloud/share-envelope@1.3.1-beta.1
  - @tinycloud/share-sdk@1.4.1-beta.1
  - @tinycloud/replica@0.4.0-beta.4

## 3.8.0-beta.15

### Patch Changes

- Updated dependencies [f167805]
  - @tinycloud/sdk-core@3.8.0-beta.15
  - @tinycloud/node-sdk@3.8.0-beta.15

## 3.8.0-beta.14

### Patch Changes

- 49f3665: The issued-delegation code (the `direction: "issued"` query and its paging, `queryAllIssued`, `revokeIssued`, the 401/403/400/503 mapping) is its own module, exported as `@tinycloud/sdk-core/delegations/issued`. `DelegationManager.query({ direction: "issued" })`, `queryAllIssued` and `revokeIssued` keep their signatures and results and load that module with a dynamic `import()` on first use. `@tinycloud/web-sdk` builds it as the lazy chunk `delegations-issued.mjs` / `delegations-issued.cjs` next to `index.*` and `credentials.*`, so those bundles carry only the loader.

  Details: TC-2132

- Updated dependencies [49f3665]
- Updated dependencies [e740a6d]
  - @tinycloud/sdk-core@3.8.0-beta.14
  - @tinycloud/node-sdk@3.8.0-beta.14

## 3.8.0-beta.13

### Patch Changes

- 32ed899: Re-export `isAppKeyHostBound(keysAppId, origin)` from the web SDK entry point.

  Details: TC-1977

- Updated dependencies [32ed899]
  - @tinycloud/node-sdk@3.8.0-beta.13

## 3.8.0-beta.12

### Patch Changes

- 89241fb: The panel keeps its header, close control and content inside the device safe areas (iOS notch, status bar, home indicator, landscape side insets). The header stays at the top inside the safe area while the content scrolls, and a downward swipe of at least 60 px on the header closes the panel on touch devices. `tc.ui.setButtonVisible(visible: boolean)` shows or hides the floating button at runtime: `true` shows it even under `ui.button: false` and clears the stored hidden flag, `false` hides it without writing that flag.

  Details: TC-2130

## 3.8.0-beta.11

### Minor Changes

- 5d9d314: TinyCloudWeb supports OpenKey authorize-sign with popup approval and an optional prepared SIWE for click-triggered sign-in.

  Details: TC-1977

### Patch Changes

- Updated dependencies [5d9d314]
  - @tinycloud/node-sdk@3.8.0-beta.11

## 3.8.0-beta.10

### Minor Changes

- 7ad13f9: The Delegations tab of the TinyCloud panel has an "Allow delegation list" button when the session cannot list delegations and the page can show the SDK's permission prompt (a page signer and a manifest). It asks for `tinycloud.delegation/list` on the app's own space only, for up to 7 days (the SDK shortens it to the session's expiry), and reloads the tab when approved. The node answers a `delegation/list` proof for any of the owner's spaces with the whole account's delegation list, so the tab says the list covers every app and link across the account and shows no keys or contents. A decline leaves the tab as it was; an error shows a short error line. Without a page signer or manifest the tab keeps its text and tells the user to sign in again.

  The permission the panel requests is kept with the stored session record and activated again when the session is restored after a reload. Only the panel's own grant is kept: a grant that is anything more than that one entry (for example an app's larger grant that already covered the request) is not stored. On restore each grant is verified from its signed bytes (CID, expiry, audience and abilities come from the signature, not from stored fields) and must be exactly the panel's entry. A grant the node refuses for good is removed (expired, issued to another session key, rejected by the node); a grant that failed because the node could not be reached or answered 408, 429 or 5xx is kept for the next reload. A sign-out, a new sign-in or the session's expiry removes them. A storage or node failure at this step never fails the restore, and the restore waits at most 4 seconds for the node. `BrowserSessionStorage` has `saveRuntimeGrants` and `loadRuntimeGrants` for this; neither rejects.

  New `ui.platform` option: `"web"` (default) or `"native"`. With `"native"` the Delegations tab shows the button disabled with an explanation, because a desktop or mobile shell cannot show the permission prompt from the page.

  Details: TC-2113

### Patch Changes

- 134bc7b: TinyCloudWeb reads the SIWE domain without throwing when window has no location.

  Details: TC-2127

- Updated dependencies [20a872e]
  - @tinycloud/node-sdk@3.8.0-beta.10

## 3.8.0-beta.9

### Patch Changes

- Updated dependencies [92e4bd0]
  - @tinycloud/node-sdk@3.8.0-beta.9
  - @tinycloud/replica@0.4.0-beta.3
  - @tinycloud/sdk-core@3.8.0-beta.9

## 3.8.0-beta.8

### Patch Changes

- ced1bbf: Constructing TinyCloudWeb without a location no longer throws; the UI client registers only when a location is present.

  Details: TC-2072

## 3.8.0-beta.7

### Patch Changes

- Updated dependencies [c6b4703]
  - @tinycloud/replica@0.4.0-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.7

## 3.8.0-beta.6

### Patch Changes

- Updated dependencies [479205d]
  - @tinycloud/node-sdk@3.8.0-beta.6

## 3.8.0-beta.5

### Patch Changes

- 44c439a: The settings panel's background reads only go out when the session holds the ability they need. The account index read, the delegation query (account space, then the session's own space) and the storage status read are each checked against the session's ReCap first; a read the session cannot make is not sent and shows as unavailable or needing permission. An account read refused with 401 or 403 is not retried; other failures keep their single retry. `DelegationManager.query` takes an optional second argument `{ spaces }` that sets which spaces the query is signed for. Sessions that hold the abilities make the same requests as before.

  Details: TC-2038

- Updated dependencies [44c439a]
  - @tinycloud/sdk-core@3.8.0-beta.5
  - @tinycloud/node-sdk@3.8.0-beta.5

## 3.8.0-beta.4

### Minor Changes

- c541786: Manifests can declare named keys in the app's key namespace, with an optional `keys_app_id`. Sign-in includes the declared key permissions when the node supports named keys, prepares creatable key paths, and exposes the signed-in named-key client through `keys`.

  Details: TC-1977

### Patch Changes

- Updated dependencies [c541786]
  - @tinycloud/sdk-core@3.8.0-beta.4
  - @tinycloud/node-sdk@3.8.0-beta.4

## 3.8.0-beta.3

### Patch Changes

- Updated dependencies [7b22f61]
  - @tinycloud/share-envelope@1.3.1-beta.0
  - @tinycloud/sdk-core@3.8.0-beta.3
  - @tinycloud/share-sdk@1.4.1-beta.0
  - @tinycloud/node-sdk@3.8.0-beta.3

## 3.8.0-beta.2

### Minor Changes

- 4a19c47: Signing out erases the local copy before `signOut()` resolves: the browser replica database is deleted under the origin gate lock after the deny commit, and the same erase runs when a different account signs in on a live session. The deny floor and logout marker in `localStorage` are kept.

  If the delete is blocked or the deny kept the keys (`marker`, `unguarded`), the erase is retried three times in total (150 ms, then 450 ms apart), the logout marker makes the next load finish it, and `signOut()` still resolves for `marker`. `unguarded` still rejects, now with `code: "REPLICA_PURGE_FAILED"` unless the erase completed. After the retries `replica.purge.failed` fires (`TinyCloudWeb.on` / `TinyCloudNode.on`) with `trigger`, a typed `reason` and `retryNow`.

  `tcw.replication.purgeLocalCopy()` runs the erase on demand and returns `{ ok: true }` or `{ ok: false, retryNow }`; it never touches a live session. New exported types: `ReplicaPurgeFailedEvent`, `ReplicaPurgeLocalCopyResult`, `ReplicaPurgeTrigger`, `ReplicaLocalEraseOutcome`, `ReplicaPurgeError`. `ReplicaLifecycleGate` gains the optional browser method `eraseLocalCopy`.

  A restore with replication configured and no wallet provider stays gated, now with the gate reason `wallet_provider_required` instead of `gate_unavailable`. A read-only provider (silent `eth_accounts`, signing methods that throw) still restores.

  Details: TC-1888

### Patch Changes

- Updated dependencies [4a19c47]
  - @tinycloud/sdk-core@3.8.0-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.2
  - @tinycloud/replica@0.4.0-beta.1

## 3.8.0-beta.1

### Minor Changes

- 2789240: Replication accepts `syncScope: "prefixes"`, which keeps kv/sync on the declared prefixes at sign-in instead of widening to a root entry that covers them.

  Details: TC-2043

### Patch Changes

- Updated dependencies [2789240]
  - @tinycloud/sdk-core@3.8.0-beta.1
  - @tinycloud/node-sdk@3.8.0-beta.1
  - @tinycloud/replica@0.3.5-beta.0

## 3.8.0-beta.0

### Patch Changes

- Updated dependencies [15080ed]
  - @tinycloud/node-sdk@3.8.0-beta.0

## 3.7.0

### Minor Changes

- 279c8e9: `storage.full` now fires once per episode of the signed-in account's own storage being full, instead of re-arming on every status read. The episode ends only when a committing write succeeds on that account's own space (kv `put` and `batchPut`, vault `put`, and SQL and DuckDB write actions). A successful `delete` or `get`, or a committed write to another owner's space, does not end it, and `storage.status()` reporting room no longer re-arms the event. `StorageFullMonitor.rejection` reports the own episode only, and `clear()` (sign-out, sign-in as another account) ends it. Breaking for code that relied on a status read to re-arm `storage.full`: call a committing write to see the next event. Delegated owners each emit once until a status read or a successful committing write clears them.

  web-sdk panel: adds a storage section showing the account's usage and state (ok, nearly full, full, unlimited). While the own-storage episode is active the panel shows "Storage is full" and hides the numbers, even if status still reports room. The needs-permission state offers "Allow" only when the client can ask for authority; otherwise it shows the permission note with no action. The manage link uses the status `manageUrl` only when it is https and otherwise falls back to the SDK's storage manage URL.

  web-sdk host: while the own-storage episode is on, the button and panel show "Storage is full", and one info toast with a manage link is shown per episode, even with the panel closed. A new toast appears only after the episode ends and a new one starts. Each full delegated owner gets one info toast with the same copy. The toast reads the manage link from status at toast time, so each toast adds one status request. A toast whose status read finishes after its episode has ended is not shown. With `ui.toasts` off, no toast is shown and no status request is made.

  Details: TC-848

- cd59d64: Add the TinyCloud settings panel to `TinyCloudWeb`: a floating launcher button and a panel, controlled through `tc.ui` (`open(section?)`, `openPage(section?)`, `close()`, `toggle()`, `isOpen`, `available`) and the `ui` config option. `ui: false` turns the UI off, `ui: { button: false }` hides the button while `tc.ui` still opens the panel, and `ui: { mode: "sidebar" | "page" | "both" }` (default `"both"`) sets the layouts offered. The UI is not rendered in iframes or opaque origins.

  Sections: Overview, Local TinyCloud, Local copy, Delegations, Nodes, Storage and Activity (Activity only with `ui: { developerMode: true }`). The panel is a sidebar or a full page with one button to switch between them. On phones it always opens as a full page, with a Sections menu and a Close button.

  What the sections show with `TinyCloudWeb` today:
  - Local copy appears only when the host supplies a sync facade, and sign-out removes the local copy only when the host supplies a purge. `TinyCloudWeb` supplies neither, so Local copy is not shown.
  - Storage details need the `tinycloud.space/info` permission on the app's primary space, which the panel can't request itself. Add it to your app's manifest to show them: a permission with `service: "tinycloud.space"`, `actions: ["info"]`, an empty `path` and `skipPrefix: true`, on the same `space` as your app's first permission (`applications` when `space` is omitted). Without it, Storage says the app can't see your storage.
  - Local TinyCloud says it can't be checked from this app, and Activity has nothing to show until the host supplies a request log.
  - Delegations and Storage appear when signed in.

  Behavior to know about:
  - The panel loads on first open, or on hover or focus of the launcher, so it mounts after an asynchronous import. Code that queries the shadow root right after `open()` has to wait for it.
  - The permission and space-creation dialogs load when the first prompt is shown. A dialog that cannot load is declined, never approved.
  - After sign-in or session restore, once the browser is idle, the panel's reads (account, delegations, storage) start in the background, so a signed-in page makes them without the panel being opened. They are not retried after a failure until the next sign-in, restore, or hover, focus or open. Sign-out cancels a pending start. There is no option to disable this.

  Changes for existing code:
  - Toasts render in the TinyCloud UI host, an open shadow root (`[data-tinycloud-ui]`, reachable as `host.shadowRoot`), instead of `document.body`. The legacy toast stack and the `tinycloud-toast*` elements are removed, so selectors that matched them must search inside `host.shadowRoot`. At most three toasts show at a time (the oldest is dropped), each disappears after 7 seconds, an identical toast that is already visible is not shown again, and a link shows only when it is an absolute https URL. Toasts show fixed wording; the raw error description goes to the console, and the toast Retry action is removed.
  - New `ui.toasts` option (default `true`). `ui: { toasts: false }` shows no toasts and stops the SDK's unhandled-rejection listener; prompts still render. `ui: false` creates no host, button, toasts or listeners.
  - `notifications.popups`, `position`, `duration` and `maxVisible` are removed from the types. JavaScript callers that still pass them are mapped onto `ui` once per page load, with a console warning: `popups: false` becomes `ui: { button: false, toasts: false }` when `ui` is not set, `position` becomes `ui.position` when that is not set, and `duration` and `maxVisible` are ignored.
  - `notifications.throwErrors` is kept. It rethrows an error's raw message asynchronously whenever the UI and toasts are enabled, and identical errors within 200 ms collapse into one throw.
  - The `tinycloud:error`, `tinycloud:warning` and `tinycloud:success` window events are no longer dispatched; `tinycloud:awaiting-user-input*` events are unchanged.
  - Permission and space-creation prompts render inside the same host instead of `document.body`. In a frame or with `ui: false` they are not shown and resolve as declined or dismissed, with one console warning; `popups: false` and `ui: { button: false, toasts: false }` keep them. A prompt still open when the host is reset or removed resolves as dismissed, and opening a prompt while another is open dismisses the first.
  - Prompts sit at z-index 999990, so a page overlay above that paints over them, and OpenKey's own overlay (999999) paints over the host. Prompts are modal dialogs (`role="dialog"`, `aria-modal="true"`): focus moves into them on open, Tab stays inside, and closing returns focus to where it was and restores the page's previous `overflow`. Approve and Create act only when nothing covers their centre at the moment they're activated.
  - The unused node selection modal is removed; the package entry point never exported it.

  Details: TC-1932

### Patch Changes

- 5f38da5: The root, `credentials` and `replica` bundles do not carry the share links reader. `@tinycloud/share-envelope/links` is a package import that the bundles load with `import()` the first time a share link is resolved or published; it resolves to the installed `@tinycloud/share-envelope` dependency (`dist/links.js`). The CommonJS bundle sets `output.environment.dynamicImport` so that import is a real `import()` there too.

  A test bundles the web-sdk root and the share-sdk entries it can reach and checks that every import of the links module is a dynamic one.

  Details: TC-1737

- 0deb6e1: Revoking a grant now asks the node to revoke it when its status cannot be read, instead of reporting it as already ended.

  Details: TC-2031

- Updated dependencies [c142537]
- Updated dependencies [279c8e9]
- Updated dependencies [71fa087]
- Updated dependencies [60b79d0]
- Updated dependencies [60b79d0]
- Updated dependencies [20bc8d1]
- Updated dependencies [147bb78]
- Updated dependencies [14c685e]
  - @tinycloud/node-sdk@3.7.0
  - @tinycloud/sdk-core@3.7.0
  - @tinycloud/share-envelope@1.3.0
  - @tinycloud/share-sdk@1.4.0
  - @tinycloud/replica@0.3.4

## 3.7.0-beta.5

### Patch Changes

- 0deb6e1: Revoking a grant now asks the node to revoke it when its status cannot be read, instead of reporting it as already ended.

  Details: TC-2031

## 3.7.0-beta.4

### Patch Changes

- Updated dependencies [c142537]
  - @tinycloud/node-sdk@3.7.0-beta.4
  - @tinycloud/replica@0.3.4-beta.3
  - @tinycloud/sdk-core@3.7.0-beta.4

## 3.7.0-beta.3

### Minor Changes

- 279c8e9: `storage.full` now fires once per episode of the signed-in account's own storage being full, instead of re-arming on every status read. The episode ends only when a committing write succeeds on that account's own space (kv `put` and `batchPut`, vault `put`, and SQL and DuckDB write actions). A successful `delete` or `get`, or a committed write to another owner's space, does not end it, and `storage.status()` reporting room no longer re-arms the event. `StorageFullMonitor.rejection` reports the own episode only, and `clear()` (sign-out, sign-in as another account) ends it. Breaking for code that relied on a status read to re-arm `storage.full`: call a committing write to see the next event. Delegated owners each emit once until a status read or a successful committing write clears them.

  web-sdk panel: adds a storage section showing the account's usage and state (ok, nearly full, full, unlimited). While the own-storage episode is active the panel shows "Storage is full" and hides the numbers, even if status still reports room. The needs-permission state offers "Allow" only when the client can ask for authority; otherwise it shows the permission note with no action. The manage link uses the status `manageUrl` only when it is https and otherwise falls back to the SDK's storage manage URL.

  web-sdk host: while the own-storage episode is on, the button and panel show "Storage is full", and one info toast with a manage link is shown per episode, even with the panel closed. A new toast appears only after the episode ends and a new one starts. Each full delegated owner gets one info toast with the same copy. The toast reads the manage link from status at toast time, so each toast adds one status request. A toast whose status read finishes after its episode has ended is not shown. With `ui.toasts` off, no toast is shown and no status request is made.

  Details: TC-848

- cd59d64: Add the TinyCloud settings panel to `TinyCloudWeb`: a floating launcher button and a panel, controlled through `tc.ui` (`open(section?)`, `openPage(section?)`, `close()`, `toggle()`, `isOpen`, `available`) and the `ui` config option. `ui: false` turns the UI off, `ui: { button: false }` hides the button while `tc.ui` still opens the panel, and `ui: { mode: "sidebar" | "page" | "both" }` (default `"both"`) sets the layouts offered. The UI is not rendered in iframes or opaque origins.

  Sections: Overview, Local TinyCloud, Local copy, Delegations, Nodes, Storage and Activity (Activity only with `ui: { developerMode: true }`). The panel is a sidebar or a full page with one button to switch between them. On phones it always opens as a full page, with a Sections menu and a Close button.

  What the sections show with `TinyCloudWeb` today:
  - Local copy appears only when the host supplies a sync facade, and sign-out removes the local copy only when the host supplies a purge. `TinyCloudWeb` supplies neither, so Local copy is not shown.
  - Storage details need the `tinycloud.space/info` permission on the app's primary space, which the panel can't request itself. Add it to your app's manifest to show them: a permission with `service: "tinycloud.space"`, `actions: ["info"]`, an empty `path` and `skipPrefix: true`, on the same `space` as your app's first permission (`applications` when `space` is omitted). Without it, Storage says the app can't see your storage.
  - Local TinyCloud says it can't be checked from this app, and Activity has nothing to show until the host supplies a request log.
  - Delegations and Storage appear when signed in.

  Behavior to know about:
  - The panel loads on first open, or on hover or focus of the launcher, so it mounts after an asynchronous import. Code that queries the shadow root right after `open()` has to wait for it.
  - The permission and space-creation dialogs load when the first prompt is shown. A dialog that cannot load is declined, never approved.
  - After sign-in or session restore, once the browser is idle, the panel's reads (account, delegations, storage) start in the background, so a signed-in page makes them without the panel being opened. They are not retried after a failure until the next sign-in, restore, or hover, focus or open. Sign-out cancels a pending start. There is no option to disable this.

  Changes for existing code:
  - Toasts render in the TinyCloud UI host, an open shadow root (`[data-tinycloud-ui]`, reachable as `host.shadowRoot`), instead of `document.body`. The legacy toast stack and the `tinycloud-toast*` elements are removed, so selectors that matched them must search inside `host.shadowRoot`. At most three toasts show at a time (the oldest is dropped), each disappears after 7 seconds, an identical toast that is already visible is not shown again, and a link shows only when it is an absolute https URL. Toasts show fixed wording; the raw error description goes to the console, and the toast Retry action is removed.
  - New `ui.toasts` option (default `true`). `ui: { toasts: false }` shows no toasts and stops the SDK's unhandled-rejection listener; prompts still render. `ui: false` creates no host, button, toasts or listeners.
  - `notifications.popups`, `position`, `duration` and `maxVisible` are removed from the types. JavaScript callers that still pass them are mapped onto `ui` once per page load, with a console warning: `popups: false` becomes `ui: { button: false, toasts: false }` when `ui` is not set, `position` becomes `ui.position` when that is not set, and `duration` and `maxVisible` are ignored.
  - `notifications.throwErrors` is kept. It rethrows an error's raw message asynchronously whenever the UI and toasts are enabled, and identical errors within 200 ms collapse into one throw.
  - The `tinycloud:error`, `tinycloud:warning` and `tinycloud:success` window events are no longer dispatched; `tinycloud:awaiting-user-input*` events are unchanged.
  - Permission and space-creation prompts render inside the same host instead of `document.body`. In a frame or with `ui: false` they are not shown and resolve as declined or dismissed, with one console warning; `popups: false` and `ui: { button: false, toasts: false }` keep them. A prompt still open when the host is reset or removed resolves as dismissed, and opening a prompt while another is open dismisses the first.
  - Prompts sit at z-index 999990, so a page overlay above that paints over them, and OpenKey's own overlay (999999) paints over the host. Prompts are modal dialogs (`role="dialog"`, `aria-modal="true"`): focus moves into them on open, Tab stays inside, and closing returns focus to where it was and restores the page's previous `overflow`. Approve and Create act only when nothing covers their centre at the moment they're activated.
  - The unused node selection modal is removed; the package entry point never exported it.

  Details: TC-1932

### Patch Changes

- Updated dependencies [279c8e9]
  - @tinycloud/node-sdk@3.7.0-beta.3
  - @tinycloud/replica@0.3.4-beta.2
  - @tinycloud/sdk-core@3.7.0-beta.3

## 3.7.0-beta.2

### Patch Changes

- Updated dependencies [147bb78]
  - @tinycloud/node-sdk@3.7.0-beta.2
  - @tinycloud/replica@0.3.4-beta.1
  - @tinycloud/sdk-core@3.7.0-beta.2

## 3.7.0-beta.1

### Patch Changes

- 5f38da5: The root, `credentials` and `replica` bundles do not carry the share links reader. `@tinycloud/share-envelope/links` is a package import that the bundles load with `import()` the first time a share link is resolved or published; it resolves to the installed `@tinycloud/share-envelope` dependency (`dist/links.js`). The CommonJS bundle sets `output.environment.dynamicImport` so that import is a real `import()` there too.

  A test bundles the web-sdk root and the share-sdk entries it can reach and checks that every import of the links module is a dynamic one.

  Details: TC-1737

- Updated dependencies [71fa087]
- Updated dependencies [60b79d0]
- Updated dependencies [60b79d0]
- Updated dependencies [20bc8d1]
  - @tinycloud/node-sdk@3.7.0-beta.1
  - @tinycloud/sdk-core@3.7.0-beta.1
  - @tinycloud/share-envelope@1.3.0-beta.0
  - @tinycloud/share-sdk@1.4.0-beta.0

## 3.6.2-beta.0

### Patch Changes

- Updated dependencies [14c685e]
  - @tinycloud/replica@0.3.4-beta.0
  - @tinycloud/node-sdk@3.6.2-beta.0

## 3.6.1

### Patch Changes

- 271155a: In the browser, the SIWE sign-in `domain` now uses `window.location.host` (it keeps the port) and, when the domain comes from the page, the SIWE `uri` defaults to `window.location.origin` (it keeps the scheme), so local http dev origins satisfy OpenKey's origin check (TC-1486). Production https origins on default ports are unchanged. `TinyCloudNodeConfig` gains an optional `uri`; a caller `siweConfig.uri` still takes precedence. (TC-1488)

  Details: TC-1488

- Updated dependencies [271155a]
- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1
  - @tinycloud/sdk-core@3.6.1

## 3.6.1-beta.1

### Patch Changes

- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1-beta.1

## 3.6.1-beta.0

### Patch Changes

- 271155a: In the browser, the SIWE sign-in `domain` now uses `window.location.host` (it keeps the port) and, when the domain comes from the page, the SIWE `uri` defaults to `window.location.origin` (it keeps the scheme), so local http dev origins satisfy OpenKey's origin check (TC-1486). Production https origins on default ports are unchanged. `TinyCloudNodeConfig` gains an optional `uri`; a caller `siweConfig.uri` still takes precedence. (TC-1488)

  Details: TC-1488

- Updated dependencies [271155a]
  - @tinycloud/node-sdk@3.6.1-beta.0

## 3.6.0

### Minor Changes

- 7bd4ae6: `courier credential show` no longer deletes a stored credential that fails offline re-verification. The record is refused with `credential-record-invalid` and kept under `COURIER_HOME/credentials/` for inspection. Lifecycle drops are unchanged: a credential within 60 seconds of its own expiry, or older than the 3600-second maximum age, is still deleted.

  `@tinycloud/node-sdk/credentials` also exports the `StoredEmailProofInput` type.

  `@tinycloud/web-sdk/credentials` adds `verifyStoredEmailProof` and the `StoredEmailProofInput` and `StoredEmailProofRecord` types, so headless clients can re-verify a stored email-proof credential offline without importing `@tinycloud/node-sdk` directly.

  Details: TC-712

- e32bc41: feat(credentials): add email-proof credential acquisition
  - `@tinycloud/node-sdk/credentials` exports `requestEmailProofCode`, `completeEmailProof`, and `acquireEmailProof` for a two-step flow: request a one-time code for an address, then exchange it for a verifiable credential.
  - Errors are `EmailProofError` with a `step`, a stable `code`, `retryAfterMs`, and `recoverable`.
  - `@tinycloud/node-sdk/credential-pending-store` provides a file-backed pending store: owner-only files, 15-minute maximum lifetime, deleted after success or any unrecoverable failure.
  - `@tinycloud/web-sdk` re-exports the same types. Existing root behaviour is unchanged; the root bundle contains no email-proof code.
  - `@tinycloud/sdk-core`: `CredentialError` accepts an explicit `recoverable` flag that overrides the per-code default. `@tinycloud/node-sdk` needs this to keep the witness's recoverable flag on server errors.

  Release order: `@tinycloud/sdk-core`, then `@tinycloud/node-sdk`, then `@tinycloud/web-sdk`. Node-sdk pins sdk-core exactly, so sdk-core must publish first for that pin to carry the recoverable override.

  Details: TC-712

### Patch Changes

- e600a1a: `TinyCloudWeb.requestPermissions` passes `expiryMs` through for decrypt grants, including wildcards, like any other entry.

  Details: TC-1781

- d867b7a: The default credential discovery URL is now `https://witness.credentials.org/.well-known/opencredentials`. A 2xx discovery response whose body is not JSON now rejects with a typed error whose `code` is `CREDENTIAL_DISCOVERY_FAILED`, carrying `host`, `status`, and `contentType`, instead of a raw parse error. A 503 still rejects with `ISSUER_UNREADY`, and other non-2xx responses and network failures still reject with `OFFLINE`.

  Details: TC-1807

- 1f831e3: Manifest sign-in and session preparation refuse a permission that carries caveats by throwing the existing `CaveatedDelegationUnsupportedError` (`CAVEATED_DELEGATION_UNSUPPORTED`) before any request or signature. Absent, `[]` and `[{}]` caveats are accepted; any other set, including `[{}, {}]`, is refused, the same rule the delegation paths apply through `recapCaveatsEqual`.

  Refusing call sites: `TinyCloudNode.signIn`, `signInWithOpenKey`, `createOwnerDelegation` and `createSubDelegation` permissions; `NodeUserAuthorization.signIn`, `prepareSessionForSigning`, `signInWithOpenKey` and `createBootstrapSession`; `TinyCloudWeb.signIn` (before any persisted session is restored).

  Details: TC-1855

- Updated dependencies [e600a1a]
- Updated dependencies [0c09d7b]
- Updated dependencies [dc61583]
- Updated dependencies [1f831e3]
- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
- Updated dependencies [e32bc41]
- Updated dependencies [c0acb86]
  - @tinycloud/node-sdk@3.6.0
  - @tinycloud/sdk-core@3.6.0
  - @tinycloud/replica@0.3.3

## 3.6.0-beta.8

### Patch Changes

- 1f831e3: Manifest sign-in and session preparation refuse a permission that carries caveats by throwing the existing `CaveatedDelegationUnsupportedError` (`CAVEATED_DELEGATION_UNSUPPORTED`) before any request or signature. Absent, `[]` and `[{}]` caveats are accepted; any other set, including `[{}, {}]`, is refused, the same rule the delegation paths apply through `recapCaveatsEqual`.

  Refusing call sites: `TinyCloudNode.signIn`, `signInWithOpenKey`, `createOwnerDelegation` and `createSubDelegation` permissions; `NodeUserAuthorization.signIn`, `prepareSessionForSigning`, `signInWithOpenKey` and `createBootstrapSession`; `TinyCloudWeb.signIn` (before any persisted session is restored).

  Details: TC-1855

- Updated dependencies [1f831e3]
  - @tinycloud/sdk-core@3.6.0-beta.8
  - @tinycloud/node-sdk@3.6.0-beta.8

## 3.6.0-beta.7

### Minor Changes

- 7bd4ae6: `courier credential show` no longer deletes a stored credential that fails offline re-verification. The record is refused with `credential-record-invalid` and kept under `COURIER_HOME/credentials/` for inspection. Lifecycle drops are unchanged: a credential within 60 seconds of its own expiry, or older than the 3600-second maximum age, is still deleted.

  `@tinycloud/node-sdk/credentials` also exports the `StoredEmailProofInput` type.

  `@tinycloud/web-sdk/credentials` adds `verifyStoredEmailProof` and the `StoredEmailProofInput` and `StoredEmailProofRecord` types, so headless clients can re-verify a stored email-proof credential offline without importing `@tinycloud/node-sdk` directly.

  Details: TC-712

### Patch Changes

- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
  - @tinycloud/node-sdk@3.6.0-beta.7

## 3.6.0-beta.6

### Patch Changes

- e600a1a: `TinyCloudWeb.requestPermissions` passes `expiryMs` through for decrypt grants, including wildcards, like any other entry.

  Details: TC-1781

- Updated dependencies [e600a1a]
  - @tinycloud/node-sdk@3.6.0-beta.6

## 3.6.0-beta.5

### Patch Changes

- Updated dependencies [c0acb86]
  - @tinycloud/node-sdk@3.6.0-beta.5

## 3.6.0-beta.4

### Minor Changes

- e32bc41: feat(credentials): add email-proof credential acquisition
  - `@tinycloud/node-sdk/credentials` exports `requestEmailProofCode`, `completeEmailProof`, and `acquireEmailProof` for a two-step flow: request a one-time code for an address, then exchange it for a verifiable credential.
  - Errors are `EmailProofError` with a `step`, a stable `code`, `retryAfterMs`, and `recoverable`.
  - `@tinycloud/node-sdk/credential-pending-store` provides a file-backed pending store: owner-only files, 15-minute maximum lifetime, deleted after success or any unrecoverable failure.
  - `@tinycloud/web-sdk` re-exports the same types. Existing root behaviour is unchanged; the root bundle contains no email-proof code.
  - `@tinycloud/sdk-core`: `CredentialError` accepts an explicit `recoverable` flag that overrides the per-code default. `@tinycloud/node-sdk` needs this to keep the witness's recoverable flag on server errors.

  Release order: `@tinycloud/sdk-core`, then `@tinycloud/node-sdk`, then `@tinycloud/web-sdk`. Node-sdk pins sdk-core exactly, so sdk-core must publish first for that pin to carry the recoverable override.

  Details: TC-712

### Patch Changes

- Updated dependencies [e32bc41]
  - @tinycloud/sdk-core@3.6.0-beta.4
  - @tinycloud/node-sdk@3.6.0-beta.4

## 3.6.0-beta.3

### Patch Changes

- @tinycloud/node-sdk@3.6.0-beta.3
- @tinycloud/replica@0.3.3-beta.1
- @tinycloud/sdk-core@3.6.0-beta.3

## 3.6.0-beta.2

### Patch Changes

- Updated dependencies [dc61583]
  - @tinycloud/replica@0.3.3-beta.0
  - @tinycloud/node-sdk@3.6.0-beta.2
  - @tinycloud/sdk-core@3.6.0-beta.2

## 3.6.0-beta.1

### Patch Changes

- d867b7a: The default credential discovery URL is now `https://witness.credentials.org/.well-known/opencredentials`. A 2xx discovery response whose body is not JSON now rejects with a typed error whose `code` is `CREDENTIAL_DISCOVERY_FAILED`, carrying `host`, `status`, and `contentType`, instead of a raw parse error. A 503 still rejects with `ISSUER_UNREADY`, and other non-2xx responses and network failures still reject with `OFFLINE`.

  Details: TC-1807

## 3.6.0-beta.0

### Patch Changes

- Updated dependencies [0c09d7b]
  - @tinycloud/sdk-core@3.6.0-beta.0
  - @tinycloud/node-sdk@3.6.0-beta.0

## 3.5.0

### Patch Changes

- Updated dependencies [d60f81d]
- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0
  - @tinycloud/replica@0.3.2
  - @tinycloud/sdk-core@3.5.0

## 3.5.0-beta.1

### Patch Changes

- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0-beta.1

## 3.5.0-beta.0

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/node-sdk@3.5.0-beta.0
  - @tinycloud/replica@0.3.2-beta.0
  - @tinycloud/sdk-core@3.5.0-beta.0

## 3.4.0

### Minor Changes

- f9b7e85: `TinyCloudWeb.requestPermissions(additional, { expiryMs })` now passes `expiryMs` to the step-up delegation it issues through `grantRuntimePermissions`, so the delegation expires at `now + expiryMs`. The expiry is capped at the session's expiry. The expiry applies when new permissions are requested. Calls without `expiryMs` are unchanged. A non-finite or non-positive `expiryMs` throws before the approval modal opens.

  Decrypt grants (including wildcards) with `expiryMs` over one hour throw `DECRYPT_EXPIRY_TOO_LONG` before the approval modal opens.

  `TinyCloudWeb.hasPermissions(entries)` returns whether the session or an unexpired runtime grant covers all entries. It never prompts.

  Details: TC-1777

### Patch Changes

- 666f60b: Import the share recipient surface from `@tinycloud/share-sdk/web-recipient` instead of the share-sdk package root, so the built bundle no longer carries the rest of share-sdk. No runtime API change.

  Details: TC-1757

- Updated dependencies [6139879]
- Updated dependencies [666f60b]
  - @tinycloud/replica@0.3.1
  - @tinycloud/share-sdk@1.3.0
  - @tinycloud/node-sdk@3.4.0
  - @tinycloud/sdk-core@3.4.0

## 3.4.0-beta.2

### Minor Changes

- f9b7e85: `TinyCloudWeb.requestPermissions(additional, { expiryMs })` now passes `expiryMs` to the step-up delegation it issues through `grantRuntimePermissions`, so the delegation expires at `now + expiryMs`. The expiry is capped at the session's expiry. The expiry applies when new permissions are requested. Calls without `expiryMs` are unchanged. A non-finite or non-positive `expiryMs` throws before the approval modal opens.

  Decrypt grants (including wildcards) with `expiryMs` over one hour throw `DECRYPT_EXPIRY_TOO_LONG` before the approval modal opens.

  `TinyCloudWeb.hasPermissions(entries)` returns whether the session or an unexpired runtime grant covers all entries. It never prompts.

  Details: TC-1777

## 3.3.2-beta.1

### Patch Changes

- 666f60b: Import the share recipient surface from `@tinycloud/share-sdk/web-recipient` instead of the share-sdk package root, so the built bundle no longer carries the rest of share-sdk. No runtime API change.

  Details: TC-1757

- Updated dependencies [666f60b]
  - @tinycloud/share-sdk@1.3.0-beta.0
  - @tinycloud/sdk-core@3.3.2-beta.1
  - @tinycloud/node-sdk@3.3.2-beta.1

## 3.3.2-beta.0

### Patch Changes

- Updated dependencies [6139879]
  - @tinycloud/replica@0.3.1-beta.0
  - @tinycloud/node-sdk@3.3.2-beta.0

## 3.3.1

### Patch Changes

- Updated dependencies [f8c2967]
  - @tinycloud/share-envelope@1.2.1
  - @tinycloud/sdk-core@3.3.1
  - @tinycloud/share-sdk@1.2.1
  - @tinycloud/node-sdk@3.3.1

## 3.3.1-beta.0

### Patch Changes

- Updated dependencies [f8c2967]
  - @tinycloud/share-envelope@1.2.1-beta.0
  - @tinycloud/sdk-core@3.3.1-beta.0
  - @tinycloud/share-sdk@1.2.1-beta.0
  - @tinycloud/node-sdk@3.3.1-beta.0

## 3.3.0

### Minor Changes

- d2ad845: `tc delegation create` now signs and activates the delegation through `delegateTo`, reads it back through the node's account delegation query, and prints its CID only once the node lists it as active (`DELEGATION_NOT_CONFIRMED` otherwise). `tc delegation list` and `tc delegation info` use that query (`POST /delegation/query`) via `account.delegations.query()`, which includes delegations signed by the session key; `list` gains `--space`, and `--to` accepts a `did:key` with a `#fragment`. Previously `create` and `list` sent `tinycloud.delegation/create` and `tinycloud.delegation/list` invocations that the node does not handle (it answered an empty 200, surfaced as a JSON parse error), and `info` called a method that did not exist.

  A plain `tc auth login` now also requests `tinycloud.delegation/list` on the default space (OpenKey's default grant omits it). A session that lacks it, on the account space and its own space, gets a `PERMISSION_DENIED` error saying to run `tc auth login` again. `DelegationManager.query()` signs for the account space and falls back to the session's own space when the node refuses (403).

  Breaking: removed `DelegationManager.create()` (use `TinyCloudNode.delegateTo()`), `DelegationManager.list()` (use `account.delegations.query()`), `TinyCloudNode.delegate()` (use `delegateTo()`), `TinyCloudNode.listDelegations()` (use `account.delegations.query()`), and the web-sdk `TinyCloudWeb.delegate()` (use `delegateTo()`) and `TinyCloudWeb.listDelegations()` (use `account.delegations.query()`). They sent invocations the node never handled, so they never worked. `account.delegations.list()` is not a replacement: it reads the SQL index and omits session-signed delegations. Also removed the `delegationManager` option from `SharingService` config; sharing uses `createDelegation` or `createDelegationWasm`.

  `TinyCloudNode.delegateTo()` takes a new `requireActivation` option: when set, it throws when the node answers 200 but lists a target space under `skipped` (a space it does not host), naming that space; this used to look like success. It is off by default, since grants to a not-yet-hosted space (e.g. secrets) are valid. `tc delegation create` sets it. `DelegationManager.getChain()` and `checkPermission()` now return an `UNSUPPORTED_OPERATION` error when the node answers with an empty body.

- 87a137e: Retry node `NODE_BUSY` and `REQUEST_TIMEOUT` answers automatically. Both mean nothing was applied, so the services now retry them under the existing `retryPolicy` through the new `ServiceContext.invokeWithRetry(url, build)`, which calls `build` once per attempt so every attempt carries a freshly signed invocation (the node answers a repeated invocation with 409, so re-sending one could never succeed). `ServiceContext.fetch` itself no longer retries. A context without `invokeWithRetry` sends once. The policy: at most 4 attempts in about 12 s, honouring the node's `Retry-After` (capped at the remaining budget) and otherwise backing off exponentially with full jitter (250 ms base, 4 s cap). Aborts and per-request timeouts end the wait at once, and `OUTCOME_UNKNOWN` is never retried. `defaultRetryPolicy` changes accordingly (its retryable codes are now `NODE_BUSY` and `REQUEST_TIMEOUT`; `NETWORK_ERROR` and `TIMEOUT` are no longer listed because no service read them), and `RetryPolicy` gains an optional `maxTotalMs`. Opt out with `retryPolicy: { maxAttempts: 1 }`.

  The CLI gains `--no-retry` and `TINYCLOUD_RETRY=0` for monitors and probes that must see the node's honest `NODE_BUSY`. KV responses (and `tc kv get|put|delete --json`) report `attempts` and `backoffMs`.

- d1e4c3d: Accountless share receivers use a non-extractable WebCrypto Ed25519 signing key. Its handle is kept in IndexedDB (database `tinycloud.share.receiver-keys`, one key per origin, usable for at most one hour), so a reload keeps working. Where the handle cannot be kept, or the browser lacks WebCrypto Ed25519, the key is held in page memory only, its credentials stay in page memory too, and a reload asks the recipient to verify their email again. On the path without WebCrypto Ed25519 the seed buffer is overwritten with zeros when the page goes away or the session is forgotten; copies the signing library makes internally cannot be reached and are left to garbage collection. Where reading session storage throws (site data blocked), page memory is used instead. Receiver sessions stored by earlier versions are removed together with their credentials, and the recipient verifies again. `forgetShareReceiverSession(origin)` removes the key and its credentials. A session refuses to sign after it expires, after it is forgotten, or after its memory-only key was discarded with the page, with `ShareReceiverSessionEndedError`.

  Real Apple Safari/iOS (including private-mode IndexedDB persistence of the key) is not yet verified.

  Breaking changes:
  - Removed exported type `ShareReceiverSessionRecordV1` (consumers referencing it must drop the import).
  - `ShareReceiverIdentity.custody` is now `"persistent" | "memory"` instead of `"session"`.
  - `ShareReceiverSession` adds `custody`, `expiresAt` and `credentialStorage`.
  - `createOrRestoreShareReceiverSession` takes an optional third `options` argument, and its `storage` argument may be omitted.
  - `ShareReceiverServiceOptions` accepts `indexedDB`.

- cce8b26: Add an opt-in `registryPolicy: "fail-closed"` for host resolution and automatic space creation (TC-1443). The default does not change.

  **Default (`"legacy-fallback"`, deprecated).** Sign-in resolves hosts exactly as before: when the location registry has no record or cannot be reached, the session silently uses the fallback host (`https://node.tinycloud.xyz` unless `tinycloudFallbackHosts` says otherwise). The first time a process takes that fallback it logs one `console.warn`; the fallback will be removed in a future major release. The default policy adds no registry request anywhere and no space-creation check.

  **`registryPolicy: "fail-closed"`** (`TinyCloudNodeConfig`, `NodeUserAuthorizationConfig`, web `Config`):
  - Sign-in without a configured host looks up the signer address in the registry first and acts on the three-state verdict. `registered`: the record's hosts, in record order. `unregistered`: `newUserHost` (default `https://node.tinycloud.xyz`; `null` refuses unregistered owners with `NodeNotFoundError`). `unavailable` (unreachable, timeout, bad status, oversize or malformed body, bad signature, a sequence below the remembered one, a not-found after a registration was seen, a failed read of the remembered sequence, or no registry configured): `RegistryUnavailableError`, never the new-user host. A record with no usable host is `NodeNotFoundError`. `newUserHost` governs routing only; a pinned host may still create spaces for an unregistered owner.
  - One host-scheme rule: hosts from a signed record are used for routing and for space creation only if they are HTTPS or HTTP on loopback, the same rule as `newUserHost` and `use-host`. The default policy is unchanged.
  - Local discovery probes the configured `localNodeUrl` / `localLinkName` and `*.local.tinycloud.link` hosts from a `registered` verdict; it no longer reads the registry itself, so an older or invalid record cannot route a session.
  - The lookup key is the signer address, never the session chain. The v1 registry keys records on an exact `did:pkh:eip155:<chain>:<EIP-55 address>`, so v1 lookups use `registryOwnerSubjectV1(address, registryChainId)` (`registryChainId` default 1). Registry v2 will key on the address alone.
  - `onNodeNotFound({ error, attempt })` decides what sign-in does instead of throwing: `{ action: "retry" }`, `{ action: "use-host", host }` (an HTTPS or loopback HTTP origin) or `{ action: "abort" }`. The SDK does not verify a `use-host` host's identity, and the choice persists with the session like any resolved host.
  - Automatic space creation is guarded: `ensureSpaceExists` (before asking the creation handler), account bootstrap host steps, sign-in's owned-space hosting, `ensureOwnedSpaceHosted`, and `ensurePublicSpace` (which the vault calls on unlock). Creating a space is refused with `NodeRegistryEntryExistsError` when the owner's registry record does not list the host (including a record with no hosts), and with `RegistryUnavailableError` when the registry gives no verdict. The space-creation handler's `onSpaceCreationFailed` receives the error. Pinned-host apps look the verdict up once, at creation. An explicit `hostOwnedSpace()` call is not guarded.
  - The highest record sequence seen per owner is remembered in `registrySequenceStore` (default in memory; web-sdk defaults to `localStorage` under `tinycloud.registrySequences.v1`). A failed write (full or read-only storage) logs one warning and keeps the verdict in hand, and the `localStorage` store still remembers the sequence for the page. A failed read or a corrupt stored value fails that lookup closed; remove the key to reset.

  New sdk-core exports: `resolveOwnerHosts`, `lookupOwnerRegistryVerdict`, `resolveFailClosedTinyCloudHosts`, `assertSpaceCreationAllowed`, `registryOwnerSubjectV1`, `createInMemoryRegistrySequenceStore`, `createLocalStorageRegistrySequenceStore`, the errors `NodeNotFoundError` (`code: "node_not_found"`), `RegistryUnavailableError` (`"registry_unavailable"`) and `NodeRegistryEntryExistsError` (`"node_registry_entry_exists"`), their option and callback types, and `DEFAULT_NEW_USER_HOST`, `DEFAULT_REGISTRY_OWNER_CHAIN_ID`, `DEFAULT_REGISTRY_LOOKUP_TIMEOUT_MS` (3 s) and `DEFAULT_REGISTRY_SEQUENCE_STORAGE_KEY`. Match errors on `error.code`: web-sdk bundles its own sdk-core, so `instanceof` against an app's separate sdk-core copy does not hold.

### Patch Changes

- 2aa917e: Sign account-only manifests into the account space they authorize, and expose the active authorization CID after restoring a persisted browser session.
- c92953f: Encode account-scoped `tinycloud.space/list` permissions in manifest-backed sessions.
- 41e5fca: A pending persisted-session restore or delegation activation no longer resumes after `signOut()` if it was waiting for storage or SDK initialization. The signed-out session stays inactive, and a later explicit sign-in can start a new session. If replacement session-key creation fails during sign-out, the node still retires the old authority and clears its persisted session.
- d9a412e: Fix share receivers opened in several tabs at once ending up with different signing keys: a key stored by another tab a moment after this tab started is no longer discarded as future-dated.
- 94566db: Replication: enforce independently verified finite-expiration owner SIWE anchors with uncaveated KV get+sync coverage on the same verified scope in the exact space, bounded device-grant minting, and session-parent-only silent renewal. A `first_install` timestamp bounds expiry only; it cannot authorize minting. The controller uses the durable browser consent deadline for preflight, active timers, grant caps, and network fallback; compact restored sessions can only reuse a matching stamped, active installed grant with finite effective expiry while their current independently verified session still covers the requested prefix. A missing owner-backed compact proof fails closed, and session refusal never exposes installed local bytes or keys. Grant transitions use opaque replica IDs, including when a committed gate expiry beats the controller timer. The runtime subscribes only while its stamped controller is bound and detaches on rebind or close. Adds pure grant-lifetime policy helpers and validates `replication.grantTtlMs` (positive, at most 7 days).

  Browser boot bounds replica recovery before constructing the node. Failed or timed-out recovery gates local admission without breaking the network session; explicit sign-out still reaches the real lifecycle denial. The root web bundle remains inert with replication off; `@tinycloud/web-sdk/replica` exports a pure optional plugin and async IndexedDB factory loader. Applications register that plugin once with root `registerBrowserReplica` before constructing an enabled client, so test fixtures can inject a scheduler into the same root-owned runtime registry without a public clock option.

  Browser sign-in selects the connected wallet's persisted session. Explicit restore retains valid network authority for a different or unknown wallet, but refuses replica stamp admission; local reads recheck the provider account before returning cached bytes or keys.

  The runtime binds pending writes to the supplied lifecycle stamp and creates a fresh pending store when the stamp changes; gated storage cannot fall back to volatile pending memory. Replica opens carry the configured quota alongside the stamped grant policy. When a shorter grant policy expires before the immutable seven-day gate, get/list use the network and report `GRANT_EXPIRED`; only gate expiry causes `CONSENT_EXPIRED` and scoped denial. Rejected offline network fallbacks retain their network error and emit one `replication.read` error with the gate or current-session refusal reason; no local bytes are returned.

- 94566db: Persist the replica session stamp with browser sessions and forward it on restore.
- 370a8e4: `TinyCloudWeb.signOut()` now ends the session on the instance, through the new `TinyCloudNode.signOut()`: session accessors return `undefined`, the session key is replaced, pending requests are aborted, and service calls fail instead of acting for the signed-out user. A sign-in or restore still in progress when sign-out is called does not establish its session; a later `signIn()` or `restoreSession()` starts a fresh one.

  `useDelegation()` results now belong to the session that created them: they stop working when that session signs out or is replaced by another `signIn()` or `restoreSession()`.

- 86815bd: `browserReplicaPlugin` and its loaders are frozen, and `registerBrowserReplica` registers a frozen copy, so a same-realm script cannot swap the recovery guard or a replica loader at runtime.
- 86815bd: A browser replica startup recovery that outlives its 3 s bound and later finishes cleanly now re-admits the replica without a page reload. Only one recovery runs at a time. While a recovery is still running, stamp admission waits up to 3 s for it without spending a retry. A late clean startup finish triggers one fresh recovery under the origin gate, and only that fresh report can re-admit the replica. A failed recovery is retried at stamp admission at most twice per page. Admission still refuses while recovery fails, and a deny made in the meantime still refuses the old stamp. If another tab holds the origin gate lock long enough that these retries run out, the replica stays gated (fail closed) until a reload.
- 86815bd: The published `index.d.ts` no longer imports the undeclared `siwe` package; the replica bridge re-exports `SiweMessage` through `@tinycloud/sdk-core`, so strict installs (for example pnpm) resolve every type import.
- 94566db: `TinyCloudWeb` accepts an optional `replication` config and exposes `tcw.replication`. Apps enabling it import the pure `@tinycloud/web-sdk/replica` plugin, call root `registerBrowserReplica(browserReplicaPlugin)` before constructing the client, and await `loadIndexedDbReplicaStorage()` before supplying browser storage. Missing or duplicate registration throws immediately; importing the optional entry alone does not register it. With replication unset, the root import does not load replica storage or start a worker. Missing, stale or malformed replica stamps gate local reads without discarding an otherwise valid network session; only a fresh interactive finite-expiration owner sign-in can establish a new stamp. Network restore never repairs it.
- Updated dependencies [2aa917e]
- Updated dependencies [c92953f]
- Updated dependencies [b6d0b9f]
- Updated dependencies [d2ad845]
- Updated dependencies [6ad58de]
- Updated dependencies [29440be]
- Updated dependencies [9592d3d]
- Updated dependencies [4aae658]
- Updated dependencies [4ac7592]
- Updated dependencies [a553392]
- Updated dependencies [fc88c48]
- Updated dependencies [86815bd]
- Updated dependencies [e7f709d]
- Updated dependencies [94566db]
- Updated dependencies [38980b0]
- Updated dependencies [41e5fca]
- Updated dependencies [a7cdfe0]
- Updated dependencies [7578ee6]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [86815bd]
- Updated dependencies [2d491f0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [86815bd]
- Updated dependencies [ba650ce]
- Updated dependencies [ac612c0]
- Updated dependencies [87a137e]
- Updated dependencies [ef9653b]
- Updated dependencies [9067edd]
- Updated dependencies [daf8561]
- Updated dependencies [370a8e4]
- Updated dependencies [ef49c14]
- Updated dependencies [5827d70]
- Updated dependencies [e68e911]
- Updated dependencies [6e7ad8f]
- Updated dependencies [d84e379]
- Updated dependencies [c2fd94b]
- Updated dependencies [02c0a44]
- Updated dependencies [116b214]
- Updated dependencies [cce8b26]
- Updated dependencies [eb9defd]
- Updated dependencies [0c4c6b2]
- Updated dependencies [baca422]
- Updated dependencies [8c95ddd]
- Updated dependencies [e99a127]
- Updated dependencies [f97d73d]
- Updated dependencies [18b6c9f]
- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0
  - @tinycloud/sdk-core@3.3.0
  - @tinycloud/web-sdk-wasm@1.7.7
  - @tinycloud/replica@0.3.0
  - @tinycloud/share-sdk@1.2.0
  - @tinycloud/share-envelope@1.2.0

## 3.3.0-beta.39

### Patch Changes

- Updated dependencies [ef49c14]
  - @tinycloud/node-sdk@3.3.0-beta.39
  - @tinycloud/replica@0.3.0-beta.11
  - @tinycloud/sdk-core@3.3.0-beta.39

## 3.3.0-beta.38

### Patch Changes

- Updated dependencies [9067edd]
  - @tinycloud/share-sdk@1.2.0-beta.7
  - @tinycloud/sdk-core@3.3.0-beta.38
  - @tinycloud/node-sdk@3.3.0-beta.38

## 3.3.0-beta.37

### Patch Changes

- Updated dependencies [4ac7592]
  - @tinycloud/sdk-core@3.3.0-beta.37
  - @tinycloud/node-sdk@3.3.0-beta.37

## 3.3.0-beta.36

### Patch Changes

- Updated dependencies [9592d3d]
  - @tinycloud/sdk-core@3.3.0-beta.36
  - @tinycloud/node-sdk@3.3.0-beta.36

## 3.3.0-beta.35

### Patch Changes

- Updated dependencies [2d491f0]
  - @tinycloud/replica@0.3.0-beta.10
  - @tinycloud/node-sdk@3.3.0-beta.35

## 3.3.0-beta.34

### Patch Changes

- Updated dependencies [a553392]
  - @tinycloud/node-sdk@3.3.0-beta.34

## 3.3.0-beta.33

### Patch Changes

- Updated dependencies [8c95ddd]
  - @tinycloud/replica@0.3.0-beta.9
  - @tinycloud/node-sdk@3.3.0-beta.33

## 3.3.0-beta.32

### Patch Changes

- Updated dependencies [ba650ce]
  - @tinycloud/web-sdk-wasm@1.7.7-beta.1

## 3.3.0-beta.31

### Patch Changes

- Updated dependencies [6ad58de]
  - @tinycloud/sdk-core@3.3.0-beta.31
  - @tinycloud/web-sdk-wasm@1.7.7-beta.0
  - @tinycloud/node-sdk@3.3.0-beta.31

## 3.3.0-beta.30

### Patch Changes

- Updated dependencies [fc88c48]
  - @tinycloud/sdk-core@3.3.0-beta.30
  - @tinycloud/node-sdk@3.3.0-beta.30

## 3.3.0-beta.29

### Patch Changes

- Updated dependencies [e99a127]
  - @tinycloud/node-sdk@3.3.0-beta.29
  - @tinycloud/replica@0.3.0-beta.8

## 3.3.0-beta.28

### Patch Changes

- Updated dependencies [ac612c0]
  - @tinycloud/sdk-core@3.3.0-beta.28
  - @tinycloud/node-sdk@3.3.0-beta.28

## 3.3.0-beta.27

### Patch Changes

- Updated dependencies [4aae658]
  - @tinycloud/sdk-core@3.3.0-beta.27
  - @tinycloud/node-sdk@3.3.0-beta.27

## 3.3.0-beta.26

### Patch Changes

- Updated dependencies [7578ee6]
  - @tinycloud/replica@0.3.0-beta.7
  - @tinycloud/node-sdk@3.3.0-beta.26

## 3.3.0-beta.25

### Minor Changes

- 87a137e: Retry node `NODE_BUSY` and `REQUEST_TIMEOUT` answers automatically. Both mean nothing was applied, so the services now retry them under the existing `retryPolicy` through the new `ServiceContext.invokeWithRetry(url, build)`, which calls `build` once per attempt so every attempt carries a freshly signed invocation (the node answers a repeated invocation with 409, so re-sending one could never succeed). `ServiceContext.fetch` itself no longer retries. A context without `invokeWithRetry` sends once. The policy: at most 4 attempts in about 12 s, honouring the node's `Retry-After` (capped at the remaining budget) and otherwise backing off exponentially with full jitter (250 ms base, 4 s cap). Aborts and per-request timeouts end the wait at once, and `OUTCOME_UNKNOWN` is never retried. `defaultRetryPolicy` changes accordingly (its retryable codes are now `NODE_BUSY` and `REQUEST_TIMEOUT`; `NETWORK_ERROR` and `TIMEOUT` are no longer listed because no service read them), and `RetryPolicy` gains an optional `maxTotalMs`. Opt out with `retryPolicy: { maxAttempts: 1 }`.

  The CLI gains `--no-retry` and `TINYCLOUD_RETRY=0` for monitors and probes that must see the node's honest `NODE_BUSY`. KV responses (and `tc kv get|put|delete --json`) report `attempts` and `backoffMs`.

### Patch Changes

- Updated dependencies [87a137e]
  - @tinycloud/node-sdk@3.3.0-beta.25
  - @tinycloud/replica@0.3.0-beta.6
  - @tinycloud/sdk-core@3.3.0-beta.25

## 3.3.0-beta.24

### Patch Changes

- Updated dependencies [b6d0b9f]
  - @tinycloud/node-sdk@3.3.0-beta.24

## 3.3.0-beta.23

### Minor Changes

- d2ad845: `tc delegation create` now signs and activates the delegation through `delegateTo`, reads it back through the node's account delegation query, and prints its CID only once the node lists it as active (`DELEGATION_NOT_CONFIRMED` otherwise). `tc delegation list` and `tc delegation info` use that query (`POST /delegation/query`) via `account.delegations.query()`, which includes delegations signed by the session key; `list` gains `--space`, and `--to` accepts a `did:key` with a `#fragment`. Previously `create` and `list` sent `tinycloud.delegation/create` and `tinycloud.delegation/list` invocations that the node does not handle (it answered an empty 200, surfaced as a JSON parse error), and `info` called a method that did not exist.

  A plain `tc auth login` now also requests `tinycloud.delegation/list` on the default space (OpenKey's default grant omits it). A session that lacks it, on the account space and its own space, gets a `PERMISSION_DENIED` error saying to run `tc auth login` again. `DelegationManager.query()` signs for the account space and falls back to the session's own space when the node refuses (403).

  Breaking: removed `DelegationManager.create()` (use `TinyCloudNode.delegateTo()`), `DelegationManager.list()` (use `account.delegations.query()`), `TinyCloudNode.delegate()` (use `delegateTo()`), `TinyCloudNode.listDelegations()` (use `account.delegations.query()`), and the web-sdk `TinyCloudWeb.delegate()` (use `delegateTo()`) and `TinyCloudWeb.listDelegations()` (use `account.delegations.query()`). They sent invocations the node never handled, so they never worked. `account.delegations.list()` is not a replacement: it reads the SQL index and omits session-signed delegations. Also removed the `delegationManager` option from `SharingService` config; sharing uses `createDelegation` or `createDelegationWasm`.

  `TinyCloudNode.delegateTo()` takes a new `requireActivation` option: when set, it throws when the node answers 200 but lists a target space under `skipped` (a space it does not host), naming that space; this used to look like success. It is off by default, since grants to a not-yet-hosted space (e.g. secrets) are valid. `tc delegation create` sets it. `DelegationManager.getChain()` and `checkPermission()` now return an `UNSUPPORTED_OPERATION` error when the node answers with an empty body.

### Patch Changes

- Updated dependencies [d2ad845]
  - @tinycloud/sdk-core@3.3.0-beta.23
  - @tinycloud/node-sdk@3.3.0-beta.23

## 3.3.0-beta.22

### Patch Changes

- Updated dependencies [6e7ad8f]
  - @tinycloud/share-sdk@1.2.0-beta.6
  - @tinycloud/sdk-core@3.3.0-beta.22
  - @tinycloud/node-sdk@3.3.0-beta.22

## 3.3.0-beta.21

### Patch Changes

- Updated dependencies [02c0a44]
  - @tinycloud/share-envelope@1.2.0-beta.0
  - @tinycloud/share-sdk@1.2.0-beta.5
  - @tinycloud/sdk-core@3.3.0-beta.21
  - @tinycloud/node-sdk@3.3.0-beta.21

## 3.3.0-beta.20

### Minor Changes

- cce8b26: Add an opt-in `registryPolicy: "fail-closed"` for host resolution and automatic space creation (TC-1443). The default does not change.

  **Default (`"legacy-fallback"`, deprecated).** Sign-in resolves hosts exactly as before: when the location registry has no record or cannot be reached, the session silently uses the fallback host (`https://node.tinycloud.xyz` unless `tinycloudFallbackHosts` says otherwise). The first time a process takes that fallback it logs one `console.warn`; the fallback will be removed in a future major release. The default policy adds no registry request anywhere and no space-creation check.

  **`registryPolicy: "fail-closed"`** (`TinyCloudNodeConfig`, `NodeUserAuthorizationConfig`, web `Config`):
  - Sign-in without a configured host looks up the signer address in the registry first and acts on the three-state verdict. `registered`: the record's hosts, in record order. `unregistered`: `newUserHost` (default `https://node.tinycloud.xyz`; `null` refuses unregistered owners with `NodeNotFoundError`). `unavailable` (unreachable, timeout, bad status, oversize or malformed body, bad signature, a sequence below the remembered one, a not-found after a registration was seen, a failed read of the remembered sequence, or no registry configured): `RegistryUnavailableError`, never the new-user host. A record with no usable host is `NodeNotFoundError`. `newUserHost` governs routing only; a pinned host may still create spaces for an unregistered owner.
  - One host-scheme rule: hosts from a signed record are used for routing and for space creation only if they are HTTPS or HTTP on loopback, the same rule as `newUserHost` and `use-host`. The default policy is unchanged.
  - Local discovery probes the configured `localNodeUrl` / `localLinkName` and `*.local.tinycloud.link` hosts from a `registered` verdict; it no longer reads the registry itself, so an older or invalid record cannot route a session.
  - The lookup key is the signer address, never the session chain. The v1 registry keys records on an exact `did:pkh:eip155:<chain>:<EIP-55 address>`, so v1 lookups use `registryOwnerSubjectV1(address, registryChainId)` (`registryChainId` default 1). Registry v2 will key on the address alone.
  - `onNodeNotFound({ error, attempt })` decides what sign-in does instead of throwing: `{ action: "retry" }`, `{ action: "use-host", host }` (an HTTPS or loopback HTTP origin) or `{ action: "abort" }`. The SDK does not verify a `use-host` host's identity, and the choice persists with the session like any resolved host.
  - Automatic space creation is guarded: `ensureSpaceExists` (before asking the creation handler), account bootstrap host steps, sign-in's owned-space hosting, `ensureOwnedSpaceHosted`, and `ensurePublicSpace` (which the vault calls on unlock). Creating a space is refused with `NodeRegistryEntryExistsError` when the owner's registry record does not list the host (including a record with no hosts), and with `RegistryUnavailableError` when the registry gives no verdict. The space-creation handler's `onSpaceCreationFailed` receives the error. Pinned-host apps look the verdict up once, at creation. An explicit `hostOwnedSpace()` call is not guarded.
  - The highest record sequence seen per owner is remembered in `registrySequenceStore` (default in memory; web-sdk defaults to `localStorage` under `tinycloud.registrySequences.v1`). A failed write (full or read-only storage) logs one warning and keeps the verdict in hand, and the `localStorage` store still remembers the sequence for the page. A failed read or a corrupt stored value fails that lookup closed; remove the key to reset.

  New sdk-core exports: `resolveOwnerHosts`, `lookupOwnerRegistryVerdict`, `resolveFailClosedTinyCloudHosts`, `assertSpaceCreationAllowed`, `registryOwnerSubjectV1`, `createInMemoryRegistrySequenceStore`, `createLocalStorageRegistrySequenceStore`, the errors `NodeNotFoundError` (`code: "node_not_found"`), `RegistryUnavailableError` (`"registry_unavailable"`) and `NodeRegistryEntryExistsError` (`"node_registry_entry_exists"`), their option and callback types, and `DEFAULT_NEW_USER_HOST`, `DEFAULT_REGISTRY_OWNER_CHAIN_ID`, `DEFAULT_REGISTRY_LOOKUP_TIMEOUT_MS` (3 s) and `DEFAULT_REGISTRY_SEQUENCE_STORAGE_KEY`. Match errors on `error.code`: web-sdk bundles its own sdk-core, so `instanceof` against an app's separate sdk-core copy does not hold.

### Patch Changes

- Updated dependencies [cce8b26]
  - @tinycloud/sdk-core@3.3.0-beta.20
  - @tinycloud/node-sdk@3.3.0-beta.20

## 3.3.0-beta.19

### Patch Changes

- d9a412e: Fix share receivers opened in several tabs at once ending up with different signing keys: a key stored by another tab a moment after this tab started is no longer discarded as future-dated.

## 3.3.0-beta.18

### Patch Changes

- Updated dependencies [eb9defd]
  - @tinycloud/sdk-core@3.3.0-beta.18
  - @tinycloud/node-sdk@3.3.0-beta.18

## 3.3.0-beta.17

### Patch Changes

- Updated dependencies [daf8561]
  - @tinycloud/share-sdk@1.2.0-beta.4
  - @tinycloud/sdk-core@3.3.0-beta.17
  - @tinycloud/node-sdk@3.3.0-beta.17

## 3.3.0-beta.16

### Patch Changes

- Updated dependencies [18b6c9f]
  - @tinycloud/node-sdk@3.3.0-beta.16

## 3.3.0-beta.15

### Patch Changes

- Updated dependencies [e68e911]
  - @tinycloud/share-sdk@1.2.0-beta.3
  - @tinycloud/sdk-core@3.3.0-beta.15
  - @tinycloud/node-sdk@3.3.0-beta.15

## 3.3.0-beta.14

### Patch Changes

- Updated dependencies [d84e379]
  - @tinycloud/share-sdk@1.2.0-beta.2
  - @tinycloud/sdk-core@3.3.0-beta.14
  - @tinycloud/node-sdk@3.3.0-beta.14

## 3.3.0-beta.13

### Patch Changes

- Updated dependencies [c2fd94b]
  - @tinycloud/share-sdk@1.2.0-beta.1
  - @tinycloud/sdk-core@3.3.0-beta.13
  - @tinycloud/node-sdk@3.3.0-beta.13

## 3.3.0-beta.12

### Minor Changes

- d1e4c3d: Accountless share receivers use a non-extractable WebCrypto Ed25519 signing key. Its handle is kept in IndexedDB (database `tinycloud.share.receiver-keys`, one key per origin, usable for at most one hour), so a reload keeps working. Where the handle cannot be kept, or the browser lacks WebCrypto Ed25519, the key is held in page memory only, its credentials stay in page memory too, and a reload asks the recipient to verify their email again. On the path without WebCrypto Ed25519 the seed buffer is overwritten with zeros when the page goes away or the session is forgotten; copies the signing library makes internally cannot be reached and are left to garbage collection. Where reading session storage throws (site data blocked), page memory is used instead. Receiver sessions stored by earlier versions are removed together with their credentials, and the recipient verifies again. `forgetShareReceiverSession(origin)` removes the key and its credentials. A session refuses to sign after it expires, after it is forgotten, or after its memory-only key was discarded with the page, with `ShareReceiverSessionEndedError`.

  Real Apple Safari/iOS (including private-mode IndexedDB persistence of the key) is not yet verified.

  Breaking changes:
  - Removed exported type `ShareReceiverSessionRecordV1` (consumers referencing it must drop the import).
  - `ShareReceiverIdentity.custody` is now `"persistent" | "memory"` instead of `"session"`.
  - `ShareReceiverSession` adds `custody`, `expiresAt` and `credentialStorage`.
  - `createOrRestoreShareReceiverSession` takes an optional third `options` argument, and its `storage` argument may be omitted.
  - `ShareReceiverServiceOptions` accepts `indexedDB`.

## 3.3.0-beta.11

### Patch Changes

- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0-beta.11
  - @tinycloud/replica@0.3.0-beta.5
  - @tinycloud/sdk-core@3.3.0-beta.11

## 3.3.0-beta.10

### Patch Changes

- Updated dependencies [116b214]
  - @tinycloud/share-sdk@1.2.0-beta.0
  - @tinycloud/sdk-core@3.3.0-beta.10
  - @tinycloud/node-sdk@3.3.0-beta.10

## 3.3.0-beta.9

### Patch Changes

- Updated dependencies [ef9653b]
  - @tinycloud/node-sdk@3.3.0-beta.9

## 3.3.0-beta.8

### Patch Changes

- Updated dependencies [f97d73d]
  - @tinycloud/sdk-core@3.3.0-beta.8
  - @tinycloud/node-sdk@3.3.0-beta.8

## 3.3.0-beta.7

### Patch Changes

- 94566db: Replication: enforce independently verified finite-expiration owner SIWE anchors with uncaveated KV get+sync coverage on the same verified scope in the exact space, bounded device-grant minting, and session-parent-only silent renewal. A `first_install` timestamp bounds expiry only; it cannot authorize minting. The controller uses the durable browser consent deadline for preflight, active timers, grant caps, and network fallback; compact restored sessions can only reuse a matching stamped, active installed grant with finite effective expiry while their current independently verified session still covers the requested prefix. A missing owner-backed compact proof fails closed, and session refusal never exposes installed local bytes or keys. Grant transitions use opaque replica IDs, including when a committed gate expiry beats the controller timer. The runtime subscribes only while its stamped controller is bound and detaches on rebind or close. Adds pure grant-lifetime policy helpers and validates `replication.grantTtlMs` (positive, at most 7 days).

  Browser boot bounds replica recovery before constructing the node. Failed or timed-out recovery gates local admission without breaking the network session; explicit sign-out still reaches the real lifecycle denial. The root web bundle remains inert with replication off; `@tinycloud/web-sdk/replica` exports a pure optional plugin and async IndexedDB factory loader. Applications register that plugin once with root `registerBrowserReplica` before constructing an enabled client, so test fixtures can inject a scheduler into the same root-owned runtime registry without a public clock option.

  Browser sign-in selects the connected wallet's persisted session. Explicit restore retains valid network authority for a different or unknown wallet, but refuses replica stamp admission; local reads recheck the provider account before returning cached bytes or keys.

  The runtime binds pending writes to the supplied lifecycle stamp and creates a fresh pending store when the stamp changes; gated storage cannot fall back to volatile pending memory. Replica opens carry the configured quota alongside the stamped grant policy. When a shorter grant policy expires before the immutable seven-day gate, get/list use the network and report `GRANT_EXPIRED`; only gate expiry causes `CONSENT_EXPIRED` and scoped denial. Rejected offline network fallbacks retain their network error and emit one `replication.read` error with the gate or current-session refusal reason; no local bytes are returned.

- 94566db: Persist the replica session stamp with browser sessions and forward it on restore.
- 86815bd: `browserReplicaPlugin` and its loaders are frozen, and `registerBrowserReplica` registers a frozen copy, so a same-realm script cannot swap the recovery guard or a replica loader at runtime.
- 86815bd: A browser replica startup recovery that outlives its 3 s bound and later finishes cleanly now re-admits the replica without a page reload. Only one recovery runs at a time. While a recovery is still running, stamp admission waits up to 3 s for it without spending a retry. A late clean startup finish triggers one fresh recovery under the origin gate, and only that fresh report can re-admit the replica. A failed recovery is retried at stamp admission at most twice per page. Admission still refuses while recovery fails, and a deny made in the meantime still refuses the old stamp. If another tab holds the origin gate lock long enough that these retries run out, the replica stays gated (fail closed) until a reload.
- 86815bd: The published `index.d.ts` no longer imports the undeclared `siwe` package; the replica bridge re-exports `SiweMessage` through `@tinycloud/sdk-core`, so strict installs (for example pnpm) resolve every type import.
- 94566db: `TinyCloudWeb` accepts an optional `replication` config and exposes `tcw.replication`. Apps enabling it import the pure `@tinycloud/web-sdk/replica` plugin, call root `registerBrowserReplica(browserReplicaPlugin)` before constructing the client, and await `loadIndexedDbReplicaStorage()` before supplying browser storage. Missing or duplicate registration throws immediately; importing the optional entry alone does not register it. With replication unset, the root import does not load replica storage or start a worker. Missing, stale or malformed replica stamps gate local reads without discarding an otherwise valid network session; only a fresh interactive finite-expiration owner sign-in can establish a new stamp. Network restore never repairs it.
- Updated dependencies [29440be]
- Updated dependencies [86815bd]
- Updated dependencies [e7f709d]
- Updated dependencies [94566db]
- Updated dependencies [38980b0]
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [86815bd]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [86815bd]
- Updated dependencies [0c4c6b2]
  - @tinycloud/node-sdk@3.3.0-beta.7
  - @tinycloud/sdk-core@3.3.0-beta.7
  - @tinycloud/replica@0.3.0-beta.4

## 3.2.6-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.6

## 3.2.6-beta.5

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.5

## 3.2.6-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.4
- @tinycloud/sdk-core@3.2.6-beta.4

## 3.2.6-beta.3

### Patch Changes

- 41e5fca: A pending persisted-session restore or delegation activation no longer resumes after `signOut()` if it was waiting for storage or SDK initialization. The signed-out session stays inactive, and a later explicit sign-in can start a new session. If replacement session-key creation fails during sign-out, the node still retires the old authority and clears its persisted session.
- Updated dependencies [41e5fca]
  - @tinycloud/node-sdk@3.2.6-beta.3

## 3.2.6-beta.2

### Patch Changes

- 370a8e4: `TinyCloudWeb.signOut()` now ends the session on the instance, through the new `TinyCloudNode.signOut()`: session accessors return `undefined`, the session key is replaced, pending requests are aborted, and service calls fail instead of acting for the signed-out user. A sign-in or restore still in progress when sign-out is called does not establish its session; a later `signIn()` or `restoreSession()` starts a fresh one.

  `useDelegation()` results now belong to the session that created them: they stop working when that session signs out or is replaced by another `signIn()` or `restoreSession()`.

- Updated dependencies [370a8e4]
  - @tinycloud/node-sdk@3.2.6-beta.2
  - @tinycloud/sdk-core@3.2.6-beta.2

## 3.2.6-beta.1

### Patch Changes

- c92953f: Encode account-scoped `tinycloud.space/list` permissions in manifest-backed sessions.
- Updated dependencies [c92953f]
  - @tinycloud/sdk-core@3.2.6-beta.1
  - @tinycloud/node-sdk@3.2.6-beta.1

## 3.2.6-beta.0

### Patch Changes

- 2aa917e: Sign account-only manifests into the account space they authorize, and expose the active authorization CID after restoring a persisted browser session.
- Updated dependencies [2aa917e]
  - @tinycloud/node-sdk@3.2.6-beta.0

## 3.2.5

### Patch Changes

- @tinycloud/node-sdk@3.2.5
- @tinycloud/sdk-core@3.2.5

## 3.2.5-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.5-beta.0
- @tinycloud/sdk-core@3.2.5-beta.0

## 3.2.4

### Patch Changes

- @tinycloud/node-sdk@3.2.4
- @tinycloud/sdk-core@3.2.4

## 3.2.4-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.4-beta.0

## 3.2.3

### Patch Changes

- Updated dependencies [c13720c]
  - @tinycloud/share-sdk@1.1.1
  - @tinycloud/sdk-core@3.2.3
  - @tinycloud/node-sdk@3.2.3

## 3.2.3-beta.0

### Patch Changes

- Updated dependencies [c13720c]
  - @tinycloud/share-sdk@1.1.1-beta.0
  - @tinycloud/sdk-core@3.2.3-beta.0
  - @tinycloud/node-sdk@3.2.3-beta.0

## 3.2.2

### Patch Changes

- @tinycloud/node-sdk@3.2.2
- @tinycloud/sdk-core@3.2.2

## 3.2.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.2-beta.0

## 3.2.1

### Patch Changes

- 10359c5: `signIn()` no longer waits for the account-registry sync (TC-998). In 3.2.0, every app sign-in waited up to 4 s for it, and on production the sync never finished inside that window. The sync runs in the background again, as in 3.1.0, with a 30 s hang guard instead of the 4 s cap, so the app's registry record is written after sign-in. A new sign-in, or a successful `restoreSession()`, stops the replaced session's sync before swapping the session.

  `ensureOwnedSpaceHosted()` no longer waits for the sync, and no longer asks for a second `tinycloud.space/host` approval for a space that is already hosted (TC-994). It trusts the sign-in activation, which lists every hosted space the session covers, and the spaces this session has hosted, before it falls back to the registry record. Concurrent hosts of the same space, for example the background sync and the app, share one approval.

  Use the new `TinyCloudNode.waitForAccountRegistrySync()` when you need the registry written, or before a first write against a SQLite-backed node older than 1.20.2 (TC-899). Background sync failures are logged as warnings and never surface as unhandled rejections.

- eda1f78: Repeat Node and CLI sign-ins no longer re-run the full account bootstrap (TC-999). On Node, the bootstrap completion marker was stored as `text/plain` and read back as a string, so it was rejected and every login ran the repair (about 53 s on production). A string marker is now parsed as JSON before validation; invalid JSON or a marker of the wrong shape still means "not completed" and never throws. Markers already written as `text/plain` are accepted, so existing accounts skip on their next sign-in.
- Updated dependencies [10359c5]
- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1
  - @tinycloud/sdk-core@3.2.1

## 3.2.1-beta.1

### Patch Changes

- 10359c5: `signIn()` no longer waits for the account-registry sync (TC-998). In 3.2.0, every app sign-in waited up to 4 s for it, and on production the sync never finished inside that window. The sync runs in the background again, as in 3.1.0, with a 30 s hang guard instead of the 4 s cap, so the app's registry record is written after sign-in. A new sign-in, or a successful `restoreSession()`, stops the replaced session's sync before swapping the session.

  `ensureOwnedSpaceHosted()` no longer waits for the sync, and no longer asks for a second `tinycloud.space/host` approval for a space that is already hosted (TC-994). It trusts the sign-in activation, which lists every hosted space the session covers, and the spaces this session has hosted, before it falls back to the registry record. Concurrent hosts of the same space, for example the background sync and the app, share one approval.

  Use the new `TinyCloudNode.waitForAccountRegistrySync()` when you need the registry written, or before a first write against a SQLite-backed node older than 1.20.2 (TC-899). Background sync failures are logged as warnings and never surface as unhandled rejections.

- Updated dependencies [10359c5]
  - @tinycloud/node-sdk@3.2.1-beta.1

## 3.2.1-beta.0

### Patch Changes

- eda1f78: Repeat Node and CLI sign-ins no longer re-run the full account bootstrap (TC-999). On Node, the bootstrap completion marker was stored as `text/plain` and read back as a string, so it was rejected and every login ran the repair (about 53 s on production). A string marker is now parsed as JSON before validation; invalid JSON or a marker of the wrong shape still means "not completed" and never throws. Markers already written as `text/plain` are accepted, so existing accounts skip on their next sign-in.
- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1-beta.0

## 3.2.0

### Minor Changes

- 26f86bd: TC-628: Storage status, one `storage.full` event, and no doomed writes on read paths.
  - Storage rejections read the node's JSON 402/413 body. `meta.usedBytes`/`meta.limitBytes` still describe the space, and `meta.account` carries `{ usedBytes, limitBytes, plan }` for the whole account when the node sends it. The old plain-text body still parses. SQL and DuckDB now report a storage 413 (the node's `storage_limit_reached` body or storage text) as `STORAGE_LIMIT_REACHED`, as KV already did; a 413 without it stays `*_RESPONSE_TOO_LARGE`.
  - `tc.on("storage.full", handler)` on `TinyCloudNode` and `TinyCloudWeb` fires once, on the first write any service has rejected for storage. The event carries the code, the space numbers, `account` and the rejected `spaceId`. It also goes through the service context's `emit` as `storage.full` (`TelemetryEvents.STORAGE_FULL`). Which owners are full is recorded per owner, so a full delegated space never hides that the signed-in account is full too. It fires again once `storage.status()` has reported room for every owner whose write was rejected, or after signing in or restoring a session whose primary space belongs to a different owner. Restoring the same owner with or without the optional address/SIWE metadata keeps the episode.
  - `tc.storage.status({ space? })` reads usage and plan from the node (`tinycloud.space/info`, TC-626) and returns `{ usedBytes, limitBytes, account, plan, state, manageUrl }`. `state` is `ok`, `nearly_full` (≥ 90%) or `full`, from the account totals when known, and `limitBytes: null` means unlimited. It needs `tinycloud.space/info` on that space, from the session recap or an installed runtime delegation. Default sessions do not request it yet. When the grant cannot be confirmed locally, it returns `PERMISSION_DENIED` and sends no request. A node without the usage read returns the new `STORAGE_STATUS_UNAVAILABLE` code.
  - While the signed-in account's storage is known full:
    - `spaces.list()` still lists, but does not register each listed space;
    - sign-in skips the bootstrap repair (`bootstrapStatus.reason: "storage-full"`);
    - sign-in skips the background account registry sync (index ensure, manifest records, space sync).

    These writes would only be refused again. A rejection on another owner's space does not stop them, and does not hide a later rejection on the account's own.

  - `SpaceServiceConfig` (and `SpaceServiceConfigSchema`) accepts `isStorageFull?: () => boolean`; when it returns true, `list()` skips `onSpaceRegistered`.
  - New exports:
    - functions and values: `parseStorageRejection`, `parseStorageStatus`, `storageUsageState`, `StorageFullMonitor` (per-owner: `isFullFor(spaceId)`, `clearFor(spaceId)`), `STORAGE_MANAGE_URL`, `STORAGE_NEARLY_FULL_RATIO`, and the error code `ErrorCodes.STORAGE_STATUS_UNAVAILABLE`;
    - types: `StorageStatus`, `StorageStatusOptions`, `StorageUsage`, `StorageUsageState`, `IStorageService`, `StorageFullEvent`, `StorageFullHandler`, `StorageAccountUsage` and `StorageRejectionDetails`.
  - Deprecated, still exported unchanged: `TinyCloudQuota`, `QuotaConfig`, `QuotaStatus` and `StorageQuotaInfo`. Use `storage.status()` and `on("storage.full")` instead.

- 4f851e6: Create-only secret writes, app-derived secret scopes, typed vault write errors, and classified delegation activation failures.
  - **New:** `appSecretScope(appId)` derives the canonical secret scope for an app id (`com.listen.app` → `com-listen-app`), with `SECRET_SCOPE_RE`, `MAX_SECRET_SCOPE_LENGTH` (64) and `TC832_RESERVED_SCOPES` exported from every SDK package.
  - **New:** `secrets.put(name, value, { ifAbsent: true })` (type `SecretPutOptions`) writes only when the secret does not exist. An existing secret fails with vault error `ALREADY_EXISTS` (KV 412; `meta.status` and the typed KV error as `cause`) and is never overwritten. `DataVaultService.put` accepts `{ ifNoneMatch: "*" }` for network-encrypted vaults; a legacy (key-blob) vault refuses it with `STORAGE_ERROR` before any KV call. The Node and Web secrets wrappers forward the option unchanged.
  - **New:** a refused vault write keeps its authorization classification. A refused write is `AUTH_UNAUTHORIZED` only for HTTP 401 (sign-in needed). A 403 is `PERMISSION_DENIED`. Both keep `meta.status` and the typed KV error as `cause`, so `validatedCapabilityOf` still finds the missing capability. Other failures stay `STORAGE_ERROR`, now with `meta` and the KV error chained as the cause.
  - **Fix:** KV `get`/`head`/`delete` now honour their timeout and abort signal while reading a 404 body that never finishes, instead of hanging; `createSignedReadUrl` error bodies get the same fix.
  - **New:** node-sdk classifies delegation activation failures. `useRuntimeDelegation` reports an unreachable host as an error with `code: "ACTIVATION_TRANSPORT_FAILED"`. `RuntimeDelegationRejection` gains `activation_unavailable` (transport failure, 408, 429, 5xx) and `activation_unauthenticated` (401); every other activation failure stays `activation_rejected`.

  **Breaks:**
  - Code that matched `STORAGE_ERROR` for a vault or secrets write refused by authorization now receives `AUTH_UNAUTHORIZED` (401) or `PERMISSION_DENIED` (403, or no status).
  - `VaultError`/`VaultErrorInput` gain the `ALREADY_EXISTS`, `AUTH_UNAUTHORIZED` and `PERMISSION_DENIED` variants, so exhaustive `switch`es over the vault error code need the new cases.
  - Code that enumerates `RuntimeDelegationRejection` / `RUNTIME_DELEGATION_REJECTIONS` sees two new reasons; activation failures that were `activation_rejected` may now be `activation_unavailable` or `activation_unauthenticated`.

### Patch Changes

- df18325: Generate the CoordinationOS vendor manifest from its pinned compatibility contract version, independent of the package's release version, so vendor builds remain reproducible after package version bumps.
- Updated dependencies [33efc8c]
- Updated dependencies [26f86bd]
- Updated dependencies [ad4a11f]
- Updated dependencies [6a7fa64]
- Updated dependencies [4756923]
- Updated dependencies [4f851e6]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [47eb547]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0
  - @tinycloud/sdk-core@3.2.0

## 3.2.0-beta.9

### Patch Changes

- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0-beta.9

## 3.2.0-beta.8

### Patch Changes

- Updated dependencies [4756923]
  - @tinycloud/sdk-core@3.2.0-beta.8
  - @tinycloud/node-sdk@3.2.0-beta.8

## 3.2.0-beta.7

### Minor Changes

- 26f86bd: TC-628: Storage status, one `storage.full` event, and no doomed writes on read paths.
  - Storage rejections read the node's JSON 402/413 body. `meta.usedBytes`/`meta.limitBytes` still describe the space, and `meta.account` carries `{ usedBytes, limitBytes, plan }` for the whole account when the node sends it. The old plain-text body still parses. SQL and DuckDB now report a storage 413 (the node's `storage_limit_reached` body or storage text) as `STORAGE_LIMIT_REACHED`, as KV already did; a 413 without it stays `*_RESPONSE_TOO_LARGE`.
  - `tc.on("storage.full", handler)` on `TinyCloudNode` and `TinyCloudWeb` fires once, on the first write any service has rejected for storage. The event carries the code, the space numbers, `account` and the rejected `spaceId`. It also goes through the service context's `emit` as `storage.full` (`TelemetryEvents.STORAGE_FULL`). Which owners are full is recorded per owner, so a full delegated space never hides that the signed-in account is full too. It fires again once `storage.status()` has reported room for every owner whose write was rejected, or after signing in or restoring a session whose primary space belongs to a different owner. Restoring the same owner with or without the optional address/SIWE metadata keeps the episode.
  - `tc.storage.status({ space? })` reads usage and plan from the node (`tinycloud.space/info`, TC-626) and returns `{ usedBytes, limitBytes, account, plan, state, manageUrl }`. `state` is `ok`, `nearly_full` (≥ 90%) or `full`, from the account totals when known, and `limitBytes: null` means unlimited. It needs `tinycloud.space/info` on that space, from the session recap or an installed runtime delegation. Default sessions do not request it yet. When the grant cannot be confirmed locally, it returns `PERMISSION_DENIED` and sends no request. A node without the usage read returns the new `STORAGE_STATUS_UNAVAILABLE` code.
  - While the signed-in account's storage is known full:
    - `spaces.list()` still lists, but does not register each listed space;
    - sign-in skips the bootstrap repair (`bootstrapStatus.reason: "storage-full"`);
    - sign-in skips the background account registry sync (index ensure, manifest records, space sync).

    These writes would only be refused again. A rejection on another owner's space does not stop them, and does not hide a later rejection on the account's own.

  - `SpaceServiceConfig` (and `SpaceServiceConfigSchema`) accepts `isStorageFull?: () => boolean`; when it returns true, `list()` skips `onSpaceRegistered`.
  - New exports:
    - functions and values: `parseStorageRejection`, `parseStorageStatus`, `storageUsageState`, `StorageFullMonitor` (per-owner: `isFullFor(spaceId)`, `clearFor(spaceId)`), `STORAGE_MANAGE_URL`, `STORAGE_NEARLY_FULL_RATIO`, and the error code `ErrorCodes.STORAGE_STATUS_UNAVAILABLE`;
    - types: `StorageStatus`, `StorageStatusOptions`, `StorageUsage`, `StorageUsageState`, `IStorageService`, `StorageFullEvent`, `StorageFullHandler`, `StorageAccountUsage` and `StorageRejectionDetails`.
  - Deprecated, still exported unchanged: `TinyCloudQuota`, `QuotaConfig`, `QuotaStatus` and `StorageQuotaInfo`. Use `storage.status()` and `on("storage.full")` instead.

### Patch Changes

- Updated dependencies [26f86bd]
  - @tinycloud/sdk-core@3.2.0-beta.7
  - @tinycloud/node-sdk@3.2.0-beta.7

## 3.2.0-beta.6

### Patch Changes

- Updated dependencies [33efc8c]
  - @tinycloud/node-sdk@3.2.0-beta.6

## 3.2.0-beta.5

### Patch Changes

- Updated dependencies [47eb547]
  - @tinycloud/node-sdk@3.2.0-beta.5
  - @tinycloud/sdk-core@3.2.0-beta.5

## 3.2.0-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.2.0-beta.4

## 3.2.0-beta.3

### Patch Changes

- df18325: Generate the CoordinationOS vendor manifest from its pinned compatibility contract version, independent of the package's release version, so vendor builds remain reproducible after package version bumps.
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
  - @tinycloud/sdk-core@3.2.0-beta.3
  - @tinycloud/node-sdk@3.2.0-beta.3

## 3.2.0-beta.2

### Minor Changes

- 4f851e6: Create-only secret writes, app-derived secret scopes, typed vault write errors, and classified delegation activation failures.
  - **New:** `appSecretScope(appId)` derives the canonical secret scope for an app id (`com.listen.app` → `com-listen-app`), with `SECRET_SCOPE_RE`, `MAX_SECRET_SCOPE_LENGTH` (64) and `TC832_RESERVED_SCOPES` exported from every SDK package.
  - **New:** `secrets.put(name, value, { ifAbsent: true })` (type `SecretPutOptions`) writes only when the secret does not exist. An existing secret fails with vault error `ALREADY_EXISTS` (KV 412; `meta.status` and the typed KV error as `cause`) and is never overwritten. `DataVaultService.put` accepts `{ ifNoneMatch: "*" }` for network-encrypted vaults; a legacy (key-blob) vault refuses it with `STORAGE_ERROR` before any KV call. The Node and Web secrets wrappers forward the option unchanged.
  - **New:** a refused vault write keeps its authorization classification. A refused write is `AUTH_UNAUTHORIZED` only for HTTP 401 (sign-in needed). A 403 is `PERMISSION_DENIED`. Both keep `meta.status` and the typed KV error as `cause`, so `validatedCapabilityOf` still finds the missing capability. Other failures stay `STORAGE_ERROR`, now with `meta` and the KV error chained as the cause.
  - **Fix:** KV `get`/`head`/`delete` now honour their timeout and abort signal while reading a 404 body that never finishes, instead of hanging; `createSignedReadUrl` error bodies get the same fix.
  - **New:** node-sdk classifies delegation activation failures. `useRuntimeDelegation` reports an unreachable host as an error with `code: "ACTIVATION_TRANSPORT_FAILED"`. `RuntimeDelegationRejection` gains `activation_unavailable` (transport failure, 408, 429, 5xx) and `activation_unauthenticated` (401); every other activation failure stays `activation_rejected`.

  **Breaks:**
  - Code that matched `STORAGE_ERROR` for a vault or secrets write refused by authorization now receives `AUTH_UNAUTHORIZED` (401) or `PERMISSION_DENIED` (403, or no status).
  - `VaultError`/`VaultErrorInput` gain the `ALREADY_EXISTS`, `AUTH_UNAUTHORIZED` and `PERMISSION_DENIED` variants, so exhaustive `switch`es over the vault error code need the new cases.
  - Code that enumerates `RuntimeDelegationRejection` / `RUNTIME_DELEGATION_REJECTIONS` sees two new reasons; activation failures that were `activation_rejected` may now be `activation_unavailable` or `activation_unauthenticated`.

### Patch Changes

- Updated dependencies [4f851e6]
  - @tinycloud/sdk-core@3.2.0-beta.2
  - @tinycloud/node-sdk@3.2.0-beta.2

## 3.2.0-beta.1

### Patch Changes

- Updated dependencies [6a7fa64]
  - @tinycloud/node-sdk@3.2.0-beta.1

## 3.2.0-beta.0

### Patch Changes

- Updated dependencies [ad4a11f]
  - @tinycloud/sdk-core@3.2.0-beta.0
  - @tinycloud/node-sdk@3.2.0-beta.0

## 3.1.0

### Minor Changes

- a074fa5: TC-619: When the owner's storage is full, reads keep working and writes fail with one typed error.
  - `db.migrations.apply()` reads the applied-migration list first. A database that is already up to date is opened with that one read and is never written, so an app that ensures its schema on open still loads on a full space or with a read-only session. The metadata table is created only when it is missing and a migration is pending. Before this, every call wrote a batch first, and a full space failed with `SQL batch failed: 402 - Storage quota exceeded…`.
  - KV, SQL and DuckDB report a write rejected for storage with the same codes: `STORAGE_QUOTA_EXCEEDED` (HTTP 402, storage is full) or `STORAGE_LIMIT_REACHED` (HTTP 413, the write is larger than what is left). The message explains that nothing was saved, that reading still works, and what to do. `meta` carries `status`, `usedBytes` and `limitBytes`. A 413 without the node's storage text, such as a proxy's request-size limit, stays `KV_WRITE_FAILED`. Behaviour change: SQL and DuckDB previously reported a 402 as `NETWORK_ERROR`.
  - Vault and secrets writes keep the storage code, message and byte counts. Behaviour change: they previously wrapped them in `STORAGE_ERROR`.
  - New exports `isStorageFullError(error)`, `STORAGE_FULL_MESSAGE` and `STORAGE_WRITE_TOO_LARGE_MESSAGE` let an app detect "storage full" in one place and switch to a read-only view.
  - `account.spaces.list({ preferIndex: true })` still lists accessible spaces when the account space is full. An explicit `account.spaces.syncAccessible()` still reports the failure.
  - node-sdk's sign-in registry sync stops after the first storage-full rejection instead of retrying it three times.

- 045c2d3: Share reads preserve the Node's HTTP status and bounded diagnostic text, even when reading the response body fails. A cached recipient session is re-admitted only after a typed 401/403 (or a legacy untyped error ending in `(401)` or `(403)`); a typed non-auth error retains the session even if its body mentions authorization.
- 1f44a61: Add `DelegateToOptions.onPrepared` so callers can durably record a grant before it goes live (TC-839). `delegateTo` calls `onPrepared(delegation)` with the exact `PortableDelegation` it then returns as `result.delegation` (CID included), after signing and before host activation, on both the session-key and runtime-grant paths. If the hook rejects, no `/delegate` activation request is sent and `delegateTo` rejects with that same error. Passing `onPrepared` together with `forceWalletSign: true` throws before anything is signed, because the wallet path activates as part of signing. `TinyCloudWeb.delegateTo` passes the option through unchanged. Calls without `onPrepared` behave as before.

### Patch Changes

- Updated dependencies [02b6773]
- Updated dependencies [0652195]
- Updated dependencies [6de6688]
- Updated dependencies [6484eba]
- Updated dependencies [b7fd979]
- Updated dependencies [dca972f]
- Updated dependencies [dca972f]
- Updated dependencies [a074fa5]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [b0972e5]
- Updated dependencies [698654e]
- Updated dependencies [2c703fc]
- Updated dependencies [1f44a61]
  - @tinycloud/sdk-core@3.1.0
  - @tinycloud/node-sdk@3.1.0
  - @tinycloud/share-envelope@1.1.0
  - @tinycloud/share-sdk@1.1.0

## 3.1.0-beta.15

### Minor Changes

- 1f44a61: Add `DelegateToOptions.onPrepared` so callers can durably record a grant before it goes live (TC-839). `delegateTo` calls `onPrepared(delegation)` with the exact `PortableDelegation` it then returns as `result.delegation` (CID included), after signing and before host activation, on both the session-key and runtime-grant paths. If the hook rejects, no `/delegate` activation request is sent and `delegateTo` rejects with that same error. Passing `onPrepared` together with `forceWalletSign: true` throws before anything is signed, because the wallet path activates as part of signing. `TinyCloudWeb.delegateTo` passes the option through unchanged. Calls without `onPrepared` behave as before.

### Patch Changes

- Updated dependencies [1f44a61]
  - @tinycloud/node-sdk@3.1.0-beta.15

## 3.1.0-beta.14

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.14
- @tinycloud/sdk-core@3.1.0-beta.14

## 3.1.0-beta.13

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.13
- @tinycloud/sdk-core@3.1.0-beta.13

## 3.1.0-beta.12

### Patch Changes

- Updated dependencies [2c703fc]
  - @tinycloud/sdk-core@3.1.0-beta.12
  - @tinycloud/node-sdk@3.1.0-beta.12

## 3.1.0-beta.11

### Patch Changes

- Updated dependencies [02b6773]
  - @tinycloud/sdk-core@3.1.0-beta.11
  - @tinycloud/node-sdk@3.1.0-beta.11

## 3.1.0-beta.10

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.10
- @tinycloud/sdk-core@3.1.0-beta.10

## 3.1.0-beta.9

### Patch Changes

- Updated dependencies [698654e]
  - @tinycloud/sdk-core@3.1.0-beta.9
  - @tinycloud/node-sdk@3.1.0-beta.9

## 3.1.0-beta.8

### Patch Changes

- Updated dependencies [dca972f]
- Updated dependencies [dca972f]
  - @tinycloud/node-sdk@3.1.0-beta.8
  - @tinycloud/sdk-core@3.1.0-beta.8

## 3.1.0-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.7
- @tinycloud/sdk-core@3.1.0-beta.7

## 3.1.0-beta.6

### Minor Changes

- 045c2d3: Share reads preserve the Node's HTTP status and bounded diagnostic text, even when reading the response body fails. A cached recipient session is re-admitted only after a typed 401/403 (or a legacy untyped error ending in `(401)` or `(403)`); a typed non-auth error retains the session even if its body mentions authorization.

### Patch Changes

- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
  - @tinycloud/sdk-core@3.1.0-beta.6
  - @tinycloud/node-sdk@3.1.0-beta.6
  - @tinycloud/share-sdk@1.1.0-beta.2

## 3.1.0-beta.5

### Patch Changes

- Updated dependencies [b7fd979]
  - @tinycloud/node-sdk@3.1.0-beta.5

## 3.1.0-beta.4

### Patch Changes

- Updated dependencies [b0972e5]
  - @tinycloud/share-sdk@1.1.0-beta.1
  - @tinycloud/sdk-core@3.1.0-beta.4
  - @tinycloud/node-sdk@3.1.0-beta.4

## 3.1.0-beta.3

### Patch Changes

- Updated dependencies [6484eba]
  - @tinycloud/sdk-core@3.1.0-beta.3
  - @tinycloud/node-sdk@3.1.0-beta.3

## 3.1.0-beta.2

### Minor Changes

- a074fa5: TC-619: When the owner's storage is full, reads keep working and writes fail with one typed error.
  - `db.migrations.apply()` reads the applied-migration list first. A database that is already up to date is opened with that one read and is never written, so an app that ensures its schema on open still loads on a full space or with a read-only session. The metadata table is created only when it is missing and a migration is pending. Before this, every call wrote a batch first, and a full space failed with `SQL batch failed: 402 - Storage quota exceeded…`.
  - KV, SQL and DuckDB report a write rejected for storage with the same codes: `STORAGE_QUOTA_EXCEEDED` (HTTP 402, storage is full) or `STORAGE_LIMIT_REACHED` (HTTP 413, the write is larger than what is left). The message explains that nothing was saved, that reading still works, and what to do. `meta` carries `status`, `usedBytes` and `limitBytes`. A 413 without the node's storage text, such as a proxy's request-size limit, stays `KV_WRITE_FAILED`. Behaviour change: SQL and DuckDB previously reported a 402 as `NETWORK_ERROR`.
  - Vault and secrets writes keep the storage code, message and byte counts. Behaviour change: they previously wrapped them in `STORAGE_ERROR`.
  - New exports `isStorageFullError(error)`, `STORAGE_FULL_MESSAGE` and `STORAGE_WRITE_TOO_LARGE_MESSAGE` let an app detect "storage full" in one place and switch to a read-only view.
  - `account.spaces.list({ preferIndex: true })` still lists accessible spaces when the account space is full. An explicit `account.spaces.syncAccessible()` still reports the failure.
  - node-sdk's sign-in registry sync stops after the first storage-full rejection instead of retrying it three times.

### Patch Changes

- Updated dependencies [a074fa5]
  - @tinycloud/sdk-core@3.1.0-beta.2
  - @tinycloud/node-sdk@3.1.0-beta.2

## 3.1.0-beta.1

### Patch Changes

- Updated dependencies [0652195]
  - @tinycloud/sdk-core@3.1.0-beta.1
  - @tinycloud/node-sdk@3.1.0-beta.1

## 3.0.1-beta.0

### Patch Changes

- Updated dependencies [6de6688]
  - @tinycloud/share-envelope@1.1.0-beta.0
  - @tinycloud/share-sdk@1.0.1-beta.0
  - @tinycloud/sdk-core@3.0.1-beta.0
  - @tinycloud/node-sdk@3.0.1-beta.0

## 3.0.0

### Major Changes

- 5770e70: TC-292 removes the standalone chain/RPC layer and signs through the connected
  wallet's raw EIP-1193 provider. `TinyCloudWeb.provider` is now the raw
  EIP-1193 provider rather than an ethers-compatible Web3 provider facade; the
  standalone RPC provider factory and its network URL fallback are removed.
  ENS resolution remains available through the connected wallet provider.
- c690844: Complete the TC-498/TC-500 native-sharing beta cutover. The legacy
  broker-backed Share APIs, link/transport compatibility paths, and retired CLI
  Share flags are intentionally removed. Use owner-Node native bearer
  delegations or signed Policy/v3 addressed shares; this release does not retain
  a parallel legacy broker authority plane.
- b852650: Seal Policy/v3 recipient metadata as the canonical AES-256-GCM
  `version || nonce || ciphertext+tag` blob before constructing an addressed
  share link. Delivery authorization now binds that sealed blob and its
  fragment-only key, rather than accepting a plaintext `?tc2` envelope. Remove
  the public plaintext Policy/v3 inline URL codec; only sealed fragment links
  are accepted for addressed shares. Add the reusable app-neutral
  OpenCredentials invitation client and bind notification retries to the signed
  delivery JTI/nonce used by Node and OpenCredentials deduplication.

### Minor Changes

- 4b60562: Add the OAuth `tinycloud:manage-key` canonical-key signer and the public web
  SDK session helper. The signer preserves the exact SIWE/ReCap bytes, uses a
  cookie-free client token only, validates the canonical identity and signature,
  and exposes terminal OAuth policy errors.
- b0069f7: Add first-class accountless share receiving with session-key credential binding, strict PolicyCredentialPresentation/v4 admission, ordinary delegation invocation, and post-render private import into `files-for-you`.
- cc27c3a: Receive email-domain shares. `createEmailDomainCredentialRequirement` builds
  a `{ emailDomain }` requirement for the OpenCredentials
  `tinycloud.email-domain-proof/v1` profile (300-second freshness), and
  `canonicalEmailDomain` / `canonicalMailbox` / `mailboxBelongsToDomain` define
  the single canonical ASCII form (no Unicode or U-labels; `xn--` A-labels
  verbatim) with exact, non-suffix membership. Credential acquisition now keeps
  recipient-entered inputs separate from requirement claims: when a
  requirement does not carry every descriptor input, the inline surface's new
  `requestInputs` collects them (the SDK view asks for a mailbox at the invited
  domain), the SDK checks exact domain membership before creating the request,
  and the issuer derives the signed `emailDomain` itself. `share.receive`
  accepts `emailDomain` matchers bound to the signed policy commitment,
  `ReceivedShare.recipient` gains `{ kind: "emailDomain", domain }`, and the
  completed credential-acquisition progress event reports the verified
  `mailbox`. Claim names may be camelCase. Mailboxes are lowercase RFC 5322
  dot-atoms without `%` or `!` (matching the issuer), inputs that a requirement
  already names must equal it, an issuer `RATE_LIMITED` stop is a recoverable
  `ISSUER_UNREADY` (`state: "rate_limited"`), and `share.receive` allows ten
  minutes for a real mailbox round trip. `publishAddressedShare` refuses
  `emailDomain` shares that grant edit/put, carry a delivery address, or whose
  credential requirement is not exactly `{ emailDomain: domain }`. Exact-email
  behavior and descriptor digests are unchanged.
- 657c1ff: Route accountless credential policy admission to the embedded TinyCloud Node
  runtime and activate the ordinary result through generic `/delegate`, with no
  Share data-plane request.
- 12e5c4d: Refine the SDK-owned inline credential view for exact-email share claims.
  The view names the mailbox the code was sent to (taken from the digest-bound
  credential requirement), collects the 8-digit mailbox code through one
  accessible `one-time-code` field rendered as grouped slots, normalizes pasted
  and full-width codes, and follows host light/dark tokens
  (`--tinycloud-credential-*`, including a separate `-field-line` token for 3:1 field boundaries). A rejected code is re-entered against the same
  challenge until the descriptor's attempt budget is spent, reported through the
  new recoverable `PROOF_REJECTED` credential error, which never escapes the
  interpreter: an exhausted budget surfaces as non-recoverable
  `VERIFICATION_FAILED` (`state: "proof_attempts_exhausted"`), and an expired
  challenge still ends the acquisition. `share.receive` now binds the
  invitation's exact-email recipient to the owner-signed policy commitment before
  returning and exposes it as `ReceivedShare.recipient`. Inline host proof
  handlers (`InlineCredentialProofHandler`) still never receive requirement
  values; only the SDK-owned view shows the mailbox.
- 70e6c95: Durable, re-delegatable share access (TC-531) and email delivery for
  email-domain shares (TC-530).
  - **Durable sessions.** Policy admission asks the Node for a session as long
    as the share: `requestedExpiresAt`, which defaults to the policy's expiry
    and can be set to `null` for the legacy minute. On Nodes before 1.17.3,
    which reject the field with 422, it falls back to the 60-second session.
    The request asks for the earlier of the envelope's and the policy's expiry.
    Received sessions longer than 60 seconds are accepted:
    `ShareRecipientClient` bounds them by the share's expiry, and
    `parsePolicySessionUcan` by the 31-day root window.
  - **Re-delegation.** `ReceivedShare.delegate({ to, expiresAt? })`
    re-delegates a received share, decryption included, to another Ed25519
    `did:key`, for example an account session key. It imports the new link into
    the owner's Node and returns the whole chain. The delegate opens the share
    with `share.receive(url, { delegation })` and needs no credential.
    `ShareRecipientClient` verifies every link before use: issuer, the exact
    parent proof, a strictly narrower window, inherited facts with one less
    redelegation, and unchanged capabilities.
  - `signCompactPolicyDescendant` signs a policy descendant with a
    caller-owned, possibly non-extractable, key.
  - **Default to the maximum.** These now default to the longest their parent
    allows, instead of a minute or an hour:
    - policy descendants;
    - `createSubDelegation`;
    - sessions activated from a received delegation.
  - **Domain shares** may grant edit access and may be emailed, like exact-email
    shares. Addressed publishing now refuses unknown policy actions for every
    share kind.

### Patch Changes

- 46c83a7: Add `secrets.listAll()` to discover global and scoped secret names across the
  canonical vault keyset without decrypting secret values.
- 036ce34: Raise the default sign-in session lifetime (`EXPIRY.SESSION_MS`) from 7 days to 30 days. `TinyCloudNode`, `NodeUserAuthorization`, `TinyCloudWeb`, and the `delegateTo` default expiry inherit the new value when `sessionExpirationMs` / `expiry` is not set. Long-running backend services and agents now re-sign in less often; revocation remains the control for ending a session early, and delegations minted from a session stay bounded by the session's expiry. Share-link (`EXPIRY.SHARE_MS`, 7 days), app manifest, ephemeral, and signed-read-URL defaults are unchanged.
- ce34dc1: Add the SDK-owned `<tinycloud-credential-acquisition>` element and controller
  for first-party inline credential issuance. The Web SDK now renders the
  descriptor-driven ceremony inside the caller's document, reuses the active
  TinyCloud/OpenKey session for holder binding, and keeps OpenCredentials
  transport, verification, durable storage, and proof submission SDK-owned.
  Existing redirect and headless credential-acquisition behavior is unchanged.
- ea49653: Restore the most recently persisted TinyCloud account for `share.receive(..., { identity: "auto" })` before falling back to an accountless receiver key.
- 31043b5: Finish the TC-500 production receiver path: authorize exact-email notifications
  for Policy/v3 shares through a Node-signed, single-use delivery receipt, and let
  the receiver use an enabled degraded acquisition profile while continuing to
  reject disabled profiles.
- a6dd764: Expose verified share metadata on the first-class `share.receive()` result so host applications can render without re-parsing the share.
- Updated dependencies [46c83a7]
- Updated dependencies [036ce34]
- Updated dependencies [ce34dc1]
- Updated dependencies [4b60562]
- Updated dependencies [b0069f7]
- Updated dependencies [dc92402]
- Updated dependencies [cc27c3a]
- Updated dependencies [657c1ff]
- Updated dependencies [12e5c4d]
- Updated dependencies [c690844]
- Updated dependencies [c690844]
- Updated dependencies [31043b5]
- Updated dependencies [b852650]
- Updated dependencies [026bf15]
- Updated dependencies [70e6c95]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [48eca36]
- Updated dependencies [a132b77]
- Updated dependencies [2e9db6e]
- Updated dependencies [bf6fbd1]
- Updated dependencies [877097d]
  - @tinycloud/sdk-core@3.0.0
  - @tinycloud/node-sdk@3.0.0
  - @tinycloud/share-sdk@1.0.0
  - @tinycloud/share-envelope@1.0.0

## 3.0.0-beta.20

### Patch Changes

- Updated dependencies [877097d]
  - @tinycloud/node-sdk@3.0.0-beta.20

## 3.0.0-beta.19

### Minor Changes

- 70e6c95: Durable, re-delegatable share access (TC-531) and email delivery for
  email-domain shares (TC-530).
  - **Durable sessions.** Policy admission asks the Node for a session as long
    as the share: `requestedExpiresAt`, which defaults to the policy's expiry
    and can be set to `null` for the legacy minute. On Nodes before 1.17.3,
    which reject the field with 422, it falls back to the 60-second session.
    The request asks for the earlier of the envelope's and the policy's expiry.
    Received sessions longer than 60 seconds are accepted:
    `ShareRecipientClient` bounds them by the share's expiry, and
    `parsePolicySessionUcan` by the 31-day root window.
  - **Re-delegation.** `ReceivedShare.delegate({ to, expiresAt? })`
    re-delegates a received share, decryption included, to another Ed25519
    `did:key`, for example an account session key. It imports the new link into
    the owner's Node and returns the whole chain. The delegate opens the share
    with `share.receive(url, { delegation })` and needs no credential.
    `ShareRecipientClient` verifies every link before use: issuer, the exact
    parent proof, a strictly narrower window, inherited facts with one less
    redelegation, and unchanged capabilities.
  - `signCompactPolicyDescendant` signs a policy descendant with a
    caller-owned, possibly non-extractable, key.
  - **Default to the maximum.** These now default to the longest their parent
    allows, instead of a minute or an hour:
    - policy descendants;
    - `createSubDelegation`;
    - sessions activated from a received delegation.
  - **Domain shares** may grant edit access and may be emailed, like exact-email
    shares. Addressed publishing now refuses unknown policy actions for every
    share kind.

### Patch Changes

- Updated dependencies [70e6c95]
  - @tinycloud/sdk-core@3.0.0-beta.19
  - @tinycloud/node-sdk@3.0.0-beta.19
  - @tinycloud/share-sdk@1.0.0-beta.9

## 3.0.0-beta.18

### Patch Changes

- Updated dependencies [a132b77]
  - @tinycloud/sdk-core@3.0.0-beta.18
  - @tinycloud/node-sdk@3.0.0-beta.18

## 3.0.0-beta.17

### Patch Changes

- Updated dependencies [bf6fbd1]
  - @tinycloud/share-sdk@1.0.0-beta.8
  - @tinycloud/sdk-core@3.0.0-beta.17
  - @tinycloud/node-sdk@3.0.0-beta.17

## 3.0.0-beta.16

### Patch Changes

- Updated dependencies [48eca36]
  - @tinycloud/node-sdk@3.0.0-beta.16

## 3.0.0-beta.15

### Patch Changes

- Updated dependencies [2e9db6e]
  - @tinycloud/share-envelope@1.0.0-beta.5
  - @tinycloud/share-sdk@1.0.0-beta.7
  - @tinycloud/sdk-core@3.0.0-beta.15
  - @tinycloud/node-sdk@3.0.0-beta.15

## 3.0.0-beta.14

### Patch Changes

- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
  - @tinycloud/node-sdk@3.0.0-beta.14
  - @tinycloud/sdk-core@3.0.0-beta.14
  - @tinycloud/share-sdk@1.0.0-beta.6

## 3.0.0-beta.13

### Patch Changes

- 036ce34: Raise the default sign-in session lifetime (`EXPIRY.SESSION_MS`) from 7 days to 30 days. `TinyCloudNode`, `NodeUserAuthorization`, `TinyCloudWeb`, and the `delegateTo` default expiry inherit the new value when `sessionExpirationMs` / `expiry` is not set. Long-running backend services and agents now re-sign in less often; revocation remains the control for ending a session early, and delegations minted from a session stay bounded by the session's expiry. Share-link (`EXPIRY.SHARE_MS`, 7 days), app manifest, ephemeral, and signed-read-URL defaults are unchanged.
- Updated dependencies [036ce34]
  - @tinycloud/sdk-core@3.0.0-beta.13
  - @tinycloud/node-sdk@3.0.0-beta.13

## 3.0.0-beta.12

### Minor Changes

- cc27c3a: Receive email-domain shares. `createEmailDomainCredentialRequirement` builds
  a `{ emailDomain }` requirement for the OpenCredentials
  `tinycloud.email-domain-proof/v1` profile (300-second freshness), and
  `canonicalEmailDomain` / `canonicalMailbox` / `mailboxBelongsToDomain` define
  the single canonical ASCII form (no Unicode or U-labels; `xn--` A-labels
  verbatim) with exact, non-suffix membership. Credential acquisition now keeps
  recipient-entered inputs separate from requirement claims: when a
  requirement does not carry every descriptor input, the inline surface's new
  `requestInputs` collects them (the SDK view asks for a mailbox at the invited
  domain), the SDK checks exact domain membership before creating the request,
  and the issuer derives the signed `emailDomain` itself. `share.receive`
  accepts `emailDomain` matchers bound to the signed policy commitment,
  `ReceivedShare.recipient` gains `{ kind: "emailDomain", domain }`, and the
  completed credential-acquisition progress event reports the verified
  `mailbox`. Claim names may be camelCase. Mailboxes are lowercase RFC 5322
  dot-atoms without `%` or `!` (matching the issuer), inputs that a requirement
  already names must equal it, an issuer `RATE_LIMITED` stop is a recoverable
  `ISSUER_UNREADY` (`state: "rate_limited"`), and `share.receive` allows ten
  minutes for a real mailbox round trip. `publishAddressedShare` refuses
  `emailDomain` shares that grant edit/put, carry a delivery address, or whose
  credential requirement is not exactly `{ emailDomain: domain }`. Exact-email
  behavior and descriptor digests are unchanged.

### Patch Changes

- Updated dependencies [cc27c3a]
  - @tinycloud/sdk-core@3.0.0-beta.12
  - @tinycloud/share-sdk@1.0.0-beta.5
  - @tinycloud/node-sdk@3.0.0-beta.12

## 3.0.0-beta.11

### Minor Changes

- 12e5c4d: Refine the SDK-owned inline credential view for exact-email share claims.
  The view names the mailbox the code was sent to (taken from the digest-bound
  credential requirement), collects the 8-digit mailbox code through one
  accessible `one-time-code` field rendered as grouped slots, normalizes pasted
  and full-width codes, and follows host light/dark tokens
  (`--tinycloud-credential-*`, including a separate `-field-line` token for 3:1 field boundaries). A rejected code is re-entered against the same
  challenge until the descriptor's attempt budget is spent, reported through the
  new recoverable `PROOF_REJECTED` credential error, which never escapes the
  interpreter: an exhausted budget surfaces as non-recoverable
  `VERIFICATION_FAILED` (`state: "proof_attempts_exhausted"`), and an expired
  challenge still ends the acquisition. `share.receive` now binds the
  invitation's exact-email recipient to the owner-signed policy commitment before
  returning and exposes it as `ReceivedShare.recipient`. Inline host proof
  handlers (`InlineCredentialProofHandler`) still never receive requirement
  values; only the SDK-owned view shows the mailbox.

### Patch Changes

- Updated dependencies [12e5c4d]
  - @tinycloud/sdk-core@3.0.0-beta.11
  - @tinycloud/node-sdk@3.0.0-beta.11

## 3.0.0-beta.10

### Major Changes

- b852650: Seal Policy/v3 recipient metadata as the canonical AES-256-GCM
  `version || nonce || ciphertext+tag` blob before constructing an addressed
  share link. Delivery authorization now binds that sealed blob and its
  fragment-only key, rather than accepting a plaintext `?tc2` envelope. Remove
  the public plaintext Policy/v3 inline URL codec; only sealed fragment links
  are accepted for addressed shares. Add the reusable app-neutral
  OpenCredentials invitation client and bind notification retries to the signed
  delivery JTI/nonce used by Node and OpenCredentials deduplication.

### Patch Changes

- Updated dependencies [b852650]
  - @tinycloud/share-envelope@1.0.0-beta.4
  - @tinycloud/share-sdk@1.0.0-beta.4
  - @tinycloud/sdk-core@3.0.0-beta.10
  - @tinycloud/node-sdk@3.0.0-beta.10

## 3.0.0-beta.9

### Major Changes

- c690844: Complete the TC-498/TC-500 native-sharing beta cutover. The legacy
  broker-backed Share APIs, link/transport compatibility paths, and retired CLI
  Share flags are intentionally removed. Use owner-Node native bearer
  delegations or signed Policy/v3 addressed shares; this release does not retain
  a parallel legacy broker authority plane.

### Patch Changes

- Updated dependencies [c690844]
- Updated dependencies [c690844]
  - @tinycloud/share-envelope@1.0.0-beta.3
  - @tinycloud/share-sdk@1.0.0-beta.3
  - @tinycloud/sdk-core@3.0.0-beta.9
  - @tinycloud/node-sdk@3.0.0-beta.9

## 3.0.0-beta.8

### Patch Changes

- 46c83a7: Add `secrets.listAll()` to discover global and scoped secret names across the
  canonical vault keyset without decrypting secret values.
- Updated dependencies [46c83a7]
  - @tinycloud/sdk-core@3.0.0-beta.8
  - @tinycloud/node-sdk@3.0.0-beta.8

## 3.0.0-beta.7

### Minor Changes

- 657c1ff: Route accountless credential policy admission to the embedded TinyCloud Node
  runtime and activate the ordinary result through generic `/delegate`, with no
  Share data-plane request.

### Patch Changes

- Updated dependencies [657c1ff]
- Updated dependencies [026bf15]
  - @tinycloud/sdk-core@3.0.0-beta.7
  - @tinycloud/share-sdk@0.3.0-beta.2
  - @tinycloud/share-envelope@0.2.1-beta.2
  - @tinycloud/node-sdk@3.0.0-beta.7

## 3.0.0-beta.6

### Patch Changes

- 31043b5: Finish the TC-500 production receiver path: authorize exact-email notifications
  for Policy/v3 shares through a Node-signed, single-use delivery receipt, and let
  the receiver use an enabled degraded acquisition profile while continuing to
  reject disabled profiles.
- Updated dependencies [31043b5]
  - @tinycloud/sdk-core@3.0.0-beta.6
  - @tinycloud/node-sdk@3.0.0-beta.6

## 3.0.0-beta.5

### Patch Changes

- Updated dependencies [dc92402]
  - @tinycloud/share-envelope@0.2.1-beta.1
  - @tinycloud/sdk-core@3.0.0-beta.5
  - @tinycloud/share-sdk@0.3.0-beta.1
  - @tinycloud/node-sdk@3.0.0-beta.5

## 3.0.0-beta.4

### Patch Changes

- a6dd764: Expose verified share metadata on the first-class `share.receive()` result so host applications can render without re-parsing the share.

## 3.0.0-beta.3

### Patch Changes

- ea49653: Restore the most recently persisted TinyCloud account for `share.receive(..., { identity: "auto" })` before falling back to an accountless receiver key.

## 3.0.0-beta.2

### Minor Changes

- b0069f7: Add first-class accountless share receiving with session-key credential binding, strict PolicyCredentialPresentation/v4 admission, ordinary delegation invocation, and post-render private import into `files-for-you`.

### Patch Changes

- Updated dependencies [b0069f7]
  - @tinycloud/share-sdk@0.3.0-beta.0
  - @tinycloud/share-envelope@0.2.1-beta.0
  - @tinycloud/sdk-core@3.0.0-beta.2
  - @tinycloud/node-sdk@3.0.0-beta.2

## 3.0.0-beta.1

### Minor Changes

- 4b60562: Add the OAuth `tinycloud:manage-key` canonical-key signer and the public web
  SDK session helper. The signer preserves the exact SIWE/ReCap bytes, uses a
  cookie-free client token only, validates the canonical identity and signature,
  and exposes terminal OAuth policy errors.

### Patch Changes

- Updated dependencies [4b60562]
  - @tinycloud/sdk-core@3.0.0-beta.1
  - @tinycloud/node-sdk@3.0.0-beta.1

## 3.0.0-beta.0

### Major Changes

- 5770e70: TC-292 removes the standalone chain/RPC layer and signs through the connected
  wallet's raw EIP-1193 provider. `TinyCloudWeb.provider` is now the raw
  EIP-1193 provider rather than an ethers-compatible Web3 provider facade; the
  standalone RPC provider factory and its network URL fallback are removed.
  ENS resolution remains available through the connected wallet provider.

### Patch Changes

- ce34dc1: Add the SDK-owned `<tinycloud-credential-acquisition>` element and controller
  for first-party inline credential issuance. The Web SDK now renders the
  descriptor-driven ceremony inside the caller's document, reuses the active
  TinyCloud/OpenKey session for holder binding, and keeps OpenCredentials
  transport, verification, durable storage, and proof submission SDK-owned.
  Existing redirect and headless credential-acquisition behavior is unchanged.
- Updated dependencies [ce34dc1]
  - @tinycloud/sdk-core@3.0.0-beta.0
  - @tinycloud/node-sdk@3.0.0-beta.0

## 2.11.0

### Minor Changes

- b38dd12: Add versioned OpenKey authorization protocol (v1) types and consumer wiring.
  - `sdk-core` exports `TinyCloudAuthorizationRequestV1`, `TinyCloudAuthorizationResultV1`, `CapabilityPresentationEnvelopeV1`, `validateAuthorizationResultV1`, `isPlausibleOpenKeyActionId`, `OPENKEY_ACTION_ID_SEPARATOR`.
  - `sdk-core` also exports narrowing-verification helpers `extractImmutableSiweFields`, `diffImmutableSiweFields`, `extractRecapAttenuations`, `unauthorizedRecapCapabilities` (with `ImmutableSiweFields` and `RecapAttenuation` types) so consumers can prove that a widget-signed SIWE is a strict narrowing of the SDK's original prepared SIWE.
  - `node-sdk` adds `NodeUserAuthorization.signInWithOpenKeyResult()` which completes the session with the exact `signedMessage` the OpenKey widget returned (not the caller's original prepared SIWE). Its `prepared` argument now REQUIRES `siwe` (the SDK-generated reference SIWE). Validates that the signature verifies against the returned bytes, that the recovered signer matches the local signer, that every immutable SIWE header field (domain, address, URI, version, chainId, nonce, issuedAt) is preserved byte-for-byte, that the ReCap capability set is a subset of the original request, and that `selectedActionKeys` are covered by that set. Note: `statement` handling was refined in `sol-final-continuation-fixes.md` — earlier drafts of this changeset incorrectly implied statement drift was always allowed; the delivered rule is that statement is byte-immutable for plain SIWEs and validated via the ReCap subset check for ReCap-bearing SIWEs.
  - `cli` browser-auth advertises `protocolVersion=1` on the /delegate URL, validates every callback payload before persisting (including structural checks on the optional `permissions[]` array), and (when the response includes effective `permissions`) refuses any grant that broadens the requested set.
  - `sdk-core.unauthorizedRecapCapabilities` now enforces EXACT MULTISET EQUALITY on the caveat list for every surviving (resource, ability) pair. Removing an entire ability or resource from the child is still permitted (that is genuine narrowing), but for any (resource, ability) that survives, the child's caveat list must equal the parent's caveat list as a multiset — i.e. same set of canonicalized caveat objects with the SAME duplicate counts. Concretely: (a) adding a caveat not present in the parent is rejected, (b) removing an alternative from a non-empty parent caveat list is rejected (removing all caveats to broaden from "restricted" to "unrestricted" is the special case of this), (c) replacing a caveat with a different one is rejected, (d) changing the number of times a duplicated caveat appears is rejected, and (e) the empty-parent case requires the child to also be empty on that ability (both sides carry zero caveats — neither imposes a restriction). Order within a caveat object's own keys is normalized via canonical JSON serialization before counting, so key reordering inside a single caveat is not itself a difference; only differences in the multiset of caveat objects matter.
  - `node-sdk.signInWithOpenKeyResult` now enforces stricter selectedActionKeys/permissions consistency: `selectedActionKeys` must cover every non-required capability in `signedMessage`; every returned `permissions` entry action must appear in `signedMessage`; broader `permissions` entries are rejected; empty `permissions[]` with a capability-bearing SIWE is rejected; duplicate `selectedActionKeys` entries are rejected; and the resource-substring fallback used to resolve permission entries has been replaced with a canonical two-form resolver (space or space+path) that fails on ambiguity.
  - `node-sdk` adds `NodeUserAuthorization.signInWithOpenKey(authorizeFn, opts)` — the production entry point that wires `prepareSessionForSigning` → OpenKey `authorizeTinyCloud()` → `signInWithOpenKeyResult` into one call. Callers provide a thin `authorizeFn` bridge to the OpenKey SDK; the node-sdk enforces every subset/immutable-field invariant before creating any session state.
  - `cli.parseDelegationExpiryField` numeric-seconds test fixture corrected (was passing `4_071_849_600` = Jan 11 2099, but expected Jan 1 2099 = `4_070_908_800`).
  - `node-sdk.signInWithOpenKeyResult` REJECTS legacy two-part `resource\0action` selectedActionKeys — Sol continuation contract requires the CANONICAL four-part `service\0space\0path\0ability` shape. The prior suffix-match fallback silently accepted IDs that did not carry a validated service namespace; four-part canonical IDs are the only accepted format.
  - `node-sdk` adds `wireOpenKeyAuthorize(openkey)` — a production adapter that translates any structurally-OpenKey object (typically `@openkey/sdk`'s `OpenKey` instance) into the `authorizeFn` callback `signInWithOpenKey` expects. The bridge does not fabricate protocol fields — every value flows through unchanged, and wire drift (missing `signedMessage`, unsupported `protocolVersion`, malformed selection) throws at the boundary. Enables real production consumers to wire OpenKey into `NodeUserAuthorization` without either package taking a direct build dependency on the other.

- b5d2e10: Stop browser sign-in hanging forever on an invisible space-creation dialog (TC-362).

  `ModalSpaceCreationHandler.confirmSpaceCreation` returned a promise that only ever
  settled on a click inside a shadow-DOM `<tinycloud-space-modal>`. When that dialog
  was not reachable — for example hidden behind an app's own full-screen "Connecting…"
  overlay — `ensureSpaceExists` awaited it forever and sign-in looked permanently stuck,
  with nothing in the light DOM to explain why.
  - The wait is now bounded (default 2 minutes, configurable via the new
    `TinyCloudWeb` config option `spaceCreationTimeoutMs` or
    `new ModalSpaceCreationHandler({ timeoutMs })`; `0` restores the unbounded wait).
    On expiry the handler closes the dialog and rejects with a `SpaceCreationTimeoutError`
    whose message names the element, the likely cause, and the three ways out.
  - **Behaviour change:** `autoCreateSpace` is now honoured in the browser. `TinyCloudWeb`
    used to install the modal handler unconditionally, and node-sdk gives an explicit
    handler precedence over `autoCreateSpace`, so the option was dead config in the browser.
    `autoCreateSpace: true` now creates the space with no dialog, `autoCreateSpace: false`
    skips creation entirely, and leaving it unset keeps today's modal confirmation.
    An explicit `spaceCreationHandler` still wins over both.
  - While the SDK is blocked on the user it sets
    `data-tinycloud-awaiting-user-input="space-creation"` on `<html>`, fires
    `tinycloud:awaiting-user-input` / `tinycloud:awaiting-user-input-resolved` on `window`,
    and logs an explanatory warning — so a stuck sign-in is diagnosable from outside
    the shadow root. New helper `pendingUserInputKind()` reports the same state.
  - The owner-policy sharing path signs mid-compose by re-opening the wallet/OpenKey
    signing surface. An unanswered or cancelled prompt there used to surface the same
    `PERMISSION_DENIED` "the active session ReCap does not authorize this sharing
    delegation" message as a genuine HTTP 403. It is now reported as `TIMEOUT` or
    `ABORTED` with a message that says what to do, and the underlying error is kept
    as `cause`.

- f0842d8: TC-373: fix two blockers found in review of the batched account-bootstrap seed-spaces write.
  - `KVService.batchPut` now attaches structured metadata (`requestMayHaveDispatched`, and on the two unconfirmed-2xx response paths, `responseReceived` / `status` / `outcome: "batch-unconfirmed"`) to `NETWORK_ERROR`/`TIMEOUT` failures instead of leaving them unclassified. No new `ErrorCodes` member is added — the ambiguity is carried entirely in `meta` to avoid widening the exported `ErrorCode` union.
  - `AccountService.spaces.registerBatch`'s internal ambiguous-failure classifier is now a strict allow-list (previously a deny-list that defaulted to "retry", so deterministic failures like 400/409/422, `INVALID_INPUT`, and 501/505 triggered five pointless per-space reconcile puts). `registerBatch` now returns `RegisterBatchSuccess` (`{ spaces, recoveredFromBatchError? }`) instead of a bare array, so a batch write that recovers via per-space reconciliation is visible on the success payload, not only via `console.warn`.
  - `TinyCloudNode.bootstrapStatus` gains an optional `warnings?: BootstrapWarning[]` field: bootstrap that completes via a recovered ambiguous write is now programmatically distinguishable from a clean run (both were previously `{ skipped: false }`).

  Both changes are additive; nothing published is broken.

- d894c57: TC-393: recover incomplete account bootstrap with a durable account-space
  completion marker, canonical account registry read/create-update/list, delegation,
  capabilities-read, marker, and SQL coverage, and an idempotent
  repair pass. One-shot CoordinationOS OpenKey sessions now explicitly disable
  client-side bootstrap.

### Patch Changes

- 746cb02: Stop implicitly probing `127.0.0.1` during TinyCloud host discovery. Loopback
  discovery now requires an explicit `localNodeUrl`, while configured and
  registry-discovered `*.local.tinycloud.link` nodes continue to work.
- 8489db8: Add a one-shot OpenKey session helper. Keep callback and signing semantics unchanged. Provide a deterministic vendorable ESM output.
- d1d675b: Allow owner delegations to sign exact permissions across TinyCloud services, including the owner encryption network's decrypt capability, while preserving the legacy single-resource API.
- 44ecf56: Release the exact-head session invocation APIs and canonical recipient-DID policy support used by Share.
- 68faad4: Reduce published SDK bundle and WASM artifact sizes by enabling safe package tree-shaking, using ES2020 output, removing release source maps, and optimizing WASM for size. `@tinycloud/sdk-services` keeps its published root entries in the `sideEffects` allowlist because they install debug globals at module scope.

  Measured by rebuilding the `origin/master` baseline (`9d4866f`) and this release tree in this worktree. Values are raw bytes / gzip level 9 bytes (`gzip -9 -c`):

  | Package entry                                                             |            Before |             After |
  | ------------------------------------------------------------------------- | ----------------: | ----------------: |
  | `@tinycloud/bootstrap` `capabilities.cjs`                                 |       6062 / 1408 |       6062 / 1408 |
  | `@tinycloud/bootstrap` `capabilities.js`                                  |        4834 / 964 |        4834 / 964 |
  | `@tinycloud/bootstrap` `generated/capabilities.cjs`                       |       7399 / 1546 |       7399 / 1546 |
  | `@tinycloud/bootstrap` `generated/capabilities.js`                        |       5971 / 1051 |       5971 / 1051 |
  | `@tinycloud/bootstrap` `index.cjs`                                        |      24918 / 5318 |      24918 / 5318 |
  | `@tinycloud/bootstrap` `index.js`                                         |      21996 / 4684 |      21996 / 4684 |
  | `@tinycloud/sdk-core` `bootstrap/index.cjs`                               |        1164 / 548 |        1164 / 548 |
  | `@tinycloud/sdk-core` `bootstrap/index.js`                                |          97 / 114 |          97 / 114 |
  | `@tinycloud/sdk-core` `delegations/index.cjs`                             |    310660 / 61313 |    309759 / 61082 |
  | `@tinycloud/sdk-core` `delegations/index.js`                              |    301141 / 59881 |    300220 / 59637 |
  | `@tinycloud/sdk-core` `index.cjs`                                         |   636247 / 125252 |   636247 / 125252 |
  | `@tinycloud/sdk-core` `index.js`                                          |   607698 / 121703 |   607698 / 121703 |
  | `@tinycloud/sdk-core` `policy/index.cjs`                                  |    109334 / 22646 |    109334 / 22646 |
  | `@tinycloud/sdk-core` `policy/index.js`                                   |    104481 / 21537 |    104481 / 21537 |
  | `@tinycloud/sdk-core` `requester/index.cjs`                               |    139251 / 29949 |    139251 / 29949 |
  | `@tinycloud/sdk-core` `requester/index.js`                                |    135505 / 29028 |    135505 / 29028 |
  | `@tinycloud/sdk-services` `encryption/index.cjs`                          |      44198 / 9624 |      44198 / 9624 |
  | `@tinycloud/sdk-services` `encryption/index.js`                           |      41192 / 8904 |      41192 / 8904 |
  | `@tinycloud/sdk-services` `index.cjs`                                     |    216891 / 41034 |    216891 / 41034 |
  | `@tinycloud/sdk-services` `index.js`                                      |    209330 / 39470 |    209330 / 39470 |
  | `@tinycloud/sdk-services` `internal/decrypt-transport-response-error.cjs` |        1540 / 681 |        1540 / 681 |
  | `@tinycloud/sdk-services` `internal/decrypt-transport-response-error.js`  |         419 / 268 |         419 / 268 |
  | `@tinycloud/sdk-services` `kv/index.cjs`                                  |     51068 / 10676 |     51068 / 10676 |
  | `@tinycloud/sdk-services` `kv/index.js`                                   |     49896 / 10259 |     49896 / 10259 |
  | `@tinycloud/sdk-services` `sql/index.cjs`                                 |      26895 / 6935 |      26895 / 6935 |
  | `@tinycloud/sdk-services` `sql/index.js`                                  |      25613 / 6530 |      25613 / 6530 |
  | `@tinycloud/web-sdk` `index.cjs`                                          | 3701304 / 1240268 | 3637285 / 1229488 |
  | `@tinycloud/web-sdk` `index.mjs`                                          | 3887911 / 1272304 | 3822218 / 1261105 |
  | `@tinycloud/web-sdk-wasm` `index.js`                                      |  1794903 / 695262 |  1752919 / 687800 |
  | `@tinycloud/node-sdk-wasm` `index.cjs`                                    |           61 / 91 |           61 / 91 |
  | `@tinycloud/node-sdk-wasm` `index.js`                                     |        1451 / 801 |        1451 / 801 |
  | `@tinycloud/node-sdk-wasm` `wasm/index.cjs`                               |     68817 / 10479 |     68817 / 10479 |
  | `@tinycloud/node-sdk-wasm` `wasm/tinycloud_web_sdk_rs_bg.wasm`            |  1322615 / 514215 |  1290495 / 512421 |

  The corrected `@tinycloud/web-sdk` dry-run pack contains 52 files and no `.map` files. `packages/web-sdk/tests/signInManifestRestore.test.ts` passed 8/8 with mocked auth under Bun. Live-wallet E2E was not run.

- 2173048: Allow the CoordinationOS OpenKey session helper to grant its exact private invite-code record alongside the required canary record.
- cc75957: Sol continuation v2: add a production-shape narrowed-SIWE round-trip test
  to `NodeUserAuthorization.signInWithOpenKey.e2e.test.ts` that exercises
  the client's `signInWithOpenKeyResult` acceptance path against the exact
  wire shape the OpenKey `/authorize-sign` route emits when a user narrows
  capabilities in the widget. The test asserts:
  - The narrowed `signedMessage` decodes to the expected reduced ability
    set (kv/put removed, kv/get + capabilities/read retained).
  - The ReCap-derived statement in `signedMessage` no longer mentions the
    removed abilities.
  - The signature verifies against `signedMessage`.
  - Every canonical four-part `selectedActionKeys` entry resolves to a
    real (resource, ability) pair.
  - Every `permissions` entry has non-empty actions and matches a resource
    in the signed ReCap.

  This complements the matching OpenKey-side test in
  `apps/api/src/__tests__/delegate-authorize-sign-nodeauth-e2e.test.ts`
  which invokes the actual Hono router with the same production-shape
  SIWE. Together the two tests cover the wire boundary from both sides
  using real production code paths.

- e525137: Address Sol continuation-review rejection blockers on the OpenKey
  authorization consolidation.
  - `sdk-core.ImmutableSiweFields` now covers the full immutable header set:
    `expirationTime`, `notBefore`, `requestId`, `statement`, and
    `nonRecapResources`. `extractImmutableSiweFields` parses them and
    `diffImmutableSiweFields` includes them so a widget swapping any
    of these fields fails the SDK's byte-for-byte immutable check.
  - `sdk-core.unauthorizedRecapCapabilities` now enforces STRICT normalized
    caveat-multiset equality. Dropping alternatives from a disjunction,
    adding restrictions to an unrestricted parent, and any lexical caveat
    change all reject. Formal attenuation may relax this later.
  - `node-sdk.signInWithOpenKeyResult` requires the returned `permissions`
    array to equal the signed authority for EVERY resource/action pair,
    including structurally-required capabilities (e.g.
    `tinycloud.capabilities/read`). Missing entries and extras both fail
    hard (was: only non-required coverage was required).
  - `node-sdk.signInWithOpenKey` accepts an optional `openkeyKeyId` option
    and forwards it to the `authorizeFn` bridge so callers can pin the
    OpenKey key ID used by the widget.
  - `cli.auth request --grant` reports EFFECTIVE grants (from the signed
    delegation) rather than the originally-requested set — the previous
    behaviour over-reported authority when the user narrowed the request
    in the OpenKey UI. Applies to both OpenKey-backed and local-key flows.
  - `node-sdk` production TypeScript build no longer includes test sources
    or test-support modules, so `tsc --noEmit -p packages/node-sdk/tsconfig.json`
    now exits 0.
  - `node-sdk.signInWithOpenKey` resolves the actual TinyCloud activation host
    before preparing or sending the OpenKey authorization request. A per-call
    host override is installed as the session host, so the host bound into the
    OpenKey context and the host later used for activation cannot diverge.

- ba9c983: Merge-readiness consolidation for the OpenKey authorization protocol.

  The manifest digest now uses a shared sorted-key canonical JSON protocol with
  OpenKey, so whitespace and object-key order in a published well-known manifest
  do not break origin binding. The mandatory cross-repository CI job is pinned to
  the immutable compatible OpenKey revision containing the real Hono harness.

  `sdk-core` (`packages/sdk-core/src/authorization/openkey-protocol.ts`):
  - Extend `CapabilityPresentationEnvelopeV1` with an optional
    `manifests: Array<{ name?: string; appId?: string; payload?: Record<string, unknown> }>`
    field. Display-only. The receiving OpenKey side size-bounds and
    validates the envelope before use; envelopes carrying trust/verification
    override keys are dropped. Manifests never expand authority — the
    ReCap payload remains the sole gate.
  - Clarify in JSDoc that `reason` is caller-supplied context and
    rendered as "reason provided by caller" in the review UI unless a
    cryptographic manifest signature (or origin-bind) confirms it.

  `node-sdk` (`packages/node-sdk/src/authorization/NodeUserAuthorization.ts`):
  - `signInWithOpenKey` now builds a `CapabilityPresentationEnvelopeV1`
    from `this._manifest` (when set) and forwards it to the caller's
    `authorizeFn`. The envelope carries `displayName`, `reason`
    (optional), `manifestId`, a canonical SHA-256 `manifestDigest` over
    the primary manifest, and the full `manifests[]` payload array.
    Callers can pass a `reason` string in `options` — rendered as
    caller-supplied, never as verified.
  - New `options.reason?: string` parameter for
    `signInWithOpenKey(authorizeFn, options)`.
  - Internal helpers `canonicalStringify` + `canonicalSha256Hex` produce
    a stable digest that the OpenKey server can match against the
    fetched `.well-known/openkey-manifest.json` bytes. Apps that want
    origin-binding MUST publish the same JSON at the well-known path.
  - The presentation envelope is forwarded VERBATIM through the
    `OpenKeyBridgeInput` shape; the bridge does not fabricate any
    fields.

  `node-sdk` (`packages/node-sdk/src/authorization/openKeyBridge.ts`):
  - Extend `OpenKeyAuthorizeTinyCloud.authorizeTinyCloud()` request
    shape and `OpenKeyBridgeInput` with the optional `presentation`
    envelope. `wireOpenKeyAuthorize` forwards it to the underlying
    OpenKey SDK unchanged.

  CI (`.github/workflows/authority-tests.yml`):
  - The isolated `authority` job now sets `OPENKEY_HARNESS_OPTIONAL: "1"`
    so the cross-repo Hono contract test skips gracefully when no
    sibling OpenKey developer worktree is present. Callers can no
    longer break the js-sdk CI merely by not having OpenKey checked out
    alongside.
  - New required `cross-repo-contract` job checks out BOTH js-sdk and
    OpenKey (from `openkey-so/openkey@main`) at compatible revisions,
    builds js-sdk's authority packages, and runs the cross-repo Hono
    contract test with `OPENKEY_WORKTREE` and `OPENKEY_RUN_HARNESS=1`
    set. The dedicated job means the real Hono contract remains
    MANDATORY — the escape hatch in the isolated job only prevents
    incidental breakage.

  Cross-repo Hono test:
  - `NodeUserAuthorization.crossRepoHono.e2e.test.ts` now spawns the
    OpenKey harness with `OPENKEY_RUN_HARNESS=1` set in the child
    environment. The harness carries a defence-in-depth guard that
    refuses to boot without that variable, so this cross-repo contract
    test is the only path that spins it up (a broad `bun test` walk in
    the OpenKey repo, or an accidental double-spawn, cannot leak a
    stuck Hono process on the port).

  Documentation-only changeset for `@tinycloud/web-sdk` and
  `@tinycloud/sdk-services`; those packages export types re-exported
  from `sdk-core`, so the envelope shape change flows through
  transitively.

- Updated dependencies [746cb02]
- Updated dependencies [d1d675b]
- Updated dependencies [44ecf56]
- Updated dependencies [b38dd12]
- Updated dependencies [68faad4]
- Updated dependencies [9fd8752]
- Updated dependencies [4ce36a6]
- Updated dependencies [55e76c5]
- Updated dependencies [cc75957]
- Updated dependencies [a7e3668]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
- Updated dependencies [10363b6]
- Updated dependencies [b5d2e10]
- Updated dependencies [f0842d8]
- Updated dependencies [d894c57]
- Updated dependencies [7805213]
  - @tinycloud/sdk-core@2.11.0
  - @tinycloud/node-sdk@2.11.0
  - @tinycloud/web-sdk-wasm@1.7.6

## 2.11.0-beta.12

### Patch Changes

- Updated dependencies [7805213]
  - @tinycloud/node-sdk@2.11.0-beta.12
  - @tinycloud/sdk-core@2.11.0-beta.12

## 2.11.0-beta.11

### Minor Changes

- d894c57: TC-393: recover incomplete account bootstrap with a durable account-space
  completion marker, canonical account registry read/create-update/list, delegation,
  capabilities-read, marker, and SQL coverage, and an idempotent
  repair pass. One-shot CoordinationOS OpenKey sessions now explicitly disable
  client-side bootstrap.

### Patch Changes

- Updated dependencies [d894c57]
  - @tinycloud/sdk-core@2.11.0-beta.11
  - @tinycloud/node-sdk@2.11.0-beta.11

## 2.11.0-beta.10

### Minor Changes

- b38dd12: Add versioned OpenKey authorization protocol (v1) types and consumer wiring.
  - `sdk-core` exports `TinyCloudAuthorizationRequestV1`, `TinyCloudAuthorizationResultV1`, `CapabilityPresentationEnvelopeV1`, `validateAuthorizationResultV1`, `isPlausibleOpenKeyActionId`, `OPENKEY_ACTION_ID_SEPARATOR`.
  - `sdk-core` also exports narrowing-verification helpers `extractImmutableSiweFields`, `diffImmutableSiweFields`, `extractRecapAttenuations`, `unauthorizedRecapCapabilities` (with `ImmutableSiweFields` and `RecapAttenuation` types) so consumers can prove that a widget-signed SIWE is a strict narrowing of the SDK's original prepared SIWE.
  - `node-sdk` adds `NodeUserAuthorization.signInWithOpenKeyResult()` which completes the session with the exact `signedMessage` the OpenKey widget returned (not the caller's original prepared SIWE). Its `prepared` argument now REQUIRES `siwe` (the SDK-generated reference SIWE). Validates that the signature verifies against the returned bytes, that the recovered signer matches the local signer, that every immutable SIWE header field (domain, address, URI, version, chainId, nonce, issuedAt) is preserved byte-for-byte, that the ReCap capability set is a subset of the original request, and that `selectedActionKeys` are covered by that set. Note: `statement` handling was refined in `sol-final-continuation-fixes.md` — earlier drafts of this changeset incorrectly implied statement drift was always allowed; the delivered rule is that statement is byte-immutable for plain SIWEs and validated via the ReCap subset check for ReCap-bearing SIWEs.
  - `cli` browser-auth advertises `protocolVersion=1` on the /delegate URL, validates every callback payload before persisting (including structural checks on the optional `permissions[]` array), and (when the response includes effective `permissions`) refuses any grant that broadens the requested set.
  - `sdk-core.unauthorizedRecapCapabilities` now enforces EXACT MULTISET EQUALITY on the caveat list for every surviving (resource, ability) pair. Removing an entire ability or resource from the child is still permitted (that is genuine narrowing), but for any (resource, ability) that survives, the child's caveat list must equal the parent's caveat list as a multiset — i.e. same set of canonicalized caveat objects with the SAME duplicate counts. Concretely: (a) adding a caveat not present in the parent is rejected, (b) removing an alternative from a non-empty parent caveat list is rejected (removing all caveats to broaden from "restricted" to "unrestricted" is the special case of this), (c) replacing a caveat with a different one is rejected, (d) changing the number of times a duplicated caveat appears is rejected, and (e) the empty-parent case requires the child to also be empty on that ability (both sides carry zero caveats — neither imposes a restriction). Order within a caveat object's own keys is normalized via canonical JSON serialization before counting, so key reordering inside a single caveat is not itself a difference; only differences in the multiset of caveat objects matter.
  - `node-sdk.signInWithOpenKeyResult` now enforces stricter selectedActionKeys/permissions consistency: `selectedActionKeys` must cover every non-required capability in `signedMessage`; every returned `permissions` entry action must appear in `signedMessage`; broader `permissions` entries are rejected; empty `permissions[]` with a capability-bearing SIWE is rejected; duplicate `selectedActionKeys` entries are rejected; and the resource-substring fallback used to resolve permission entries has been replaced with a canonical two-form resolver (space or space+path) that fails on ambiguity.
  - `node-sdk` adds `NodeUserAuthorization.signInWithOpenKey(authorizeFn, opts)` — the production entry point that wires `prepareSessionForSigning` → OpenKey `authorizeTinyCloud()` → `signInWithOpenKeyResult` into one call. Callers provide a thin `authorizeFn` bridge to the OpenKey SDK; the node-sdk enforces every subset/immutable-field invariant before creating any session state.
  - `cli.parseDelegationExpiryField` numeric-seconds test fixture corrected (was passing `4_071_849_600` = Jan 11 2099, but expected Jan 1 2099 = `4_070_908_800`).
  - `node-sdk.signInWithOpenKeyResult` REJECTS legacy two-part `resource\0action` selectedActionKeys — Sol continuation contract requires the CANONICAL four-part `service\0space\0path\0ability` shape. The prior suffix-match fallback silently accepted IDs that did not carry a validated service namespace; four-part canonical IDs are the only accepted format.
  - `node-sdk` adds `wireOpenKeyAuthorize(openkey)` — a production adapter that translates any structurally-OpenKey object (typically `@openkey/sdk`'s `OpenKey` instance) into the `authorizeFn` callback `signInWithOpenKey` expects. The bridge does not fabricate protocol fields — every value flows through unchanged, and wire drift (missing `signedMessage`, unsupported `protocolVersion`, malformed selection) throws at the boundary. Enables real production consumers to wire OpenKey into `NodeUserAuthorization` without either package taking a direct build dependency on the other.

### Patch Changes

- cc75957: Sol continuation v2: add a production-shape narrowed-SIWE round-trip test
  to `NodeUserAuthorization.signInWithOpenKey.e2e.test.ts` that exercises
  the client's `signInWithOpenKeyResult` acceptance path against the exact
  wire shape the OpenKey `/authorize-sign` route emits when a user narrows
  capabilities in the widget. The test asserts:
  - The narrowed `signedMessage` decodes to the expected reduced ability
    set (kv/put removed, kv/get + capabilities/read retained).
  - The ReCap-derived statement in `signedMessage` no longer mentions the
    removed abilities.
  - The signature verifies against `signedMessage`.
  - Every canonical four-part `selectedActionKeys` entry resolves to a
    real (resource, ability) pair.
  - Every `permissions` entry has non-empty actions and matches a resource
    in the signed ReCap.

  This complements the matching OpenKey-side test in
  `apps/api/src/__tests__/delegate-authorize-sign-nodeauth-e2e.test.ts`
  which invokes the actual Hono router with the same production-shape
  SIWE. Together the two tests cover the wire boundary from both sides
  using real production code paths.

- e525137: Address Sol continuation-review rejection blockers on the OpenKey
  authorization consolidation.
  - `sdk-core.ImmutableSiweFields` now covers the full immutable header set:
    `expirationTime`, `notBefore`, `requestId`, `statement`, and
    `nonRecapResources`. `extractImmutableSiweFields` parses them and
    `diffImmutableSiweFields` includes them so a widget swapping any
    of these fields fails the SDK's byte-for-byte immutable check.
  - `sdk-core.unauthorizedRecapCapabilities` now enforces STRICT normalized
    caveat-multiset equality. Dropping alternatives from a disjunction,
    adding restrictions to an unrestricted parent, and any lexical caveat
    change all reject. Formal attenuation may relax this later.
  - `node-sdk.signInWithOpenKeyResult` requires the returned `permissions`
    array to equal the signed authority for EVERY resource/action pair,
    including structurally-required capabilities (e.g.
    `tinycloud.capabilities/read`). Missing entries and extras both fail
    hard (was: only non-required coverage was required).
  - `node-sdk.signInWithOpenKey` accepts an optional `openkeyKeyId` option
    and forwards it to the `authorizeFn` bridge so callers can pin the
    OpenKey key ID used by the widget.
  - `cli.auth request --grant` reports EFFECTIVE grants (from the signed
    delegation) rather than the originally-requested set — the previous
    behaviour over-reported authority when the user narrowed the request
    in the OpenKey UI. Applies to both OpenKey-backed and local-key flows.
  - `node-sdk` production TypeScript build no longer includes test sources
    or test-support modules, so `tsc --noEmit -p packages/node-sdk/tsconfig.json`
    now exits 0.
  - `node-sdk.signInWithOpenKey` resolves the actual TinyCloud activation host
    before preparing or sending the OpenKey authorization request. A per-call
    host override is installed as the session host, so the host bound into the
    OpenKey context and the host later used for activation cannot diverge.

- ba9c983: Merge-readiness consolidation for the OpenKey authorization protocol.

  The manifest digest now uses a shared sorted-key canonical JSON protocol with
  OpenKey, so whitespace and object-key order in a published well-known manifest
  do not break origin binding. The mandatory cross-repository CI job is pinned to
  the immutable compatible OpenKey revision containing the real Hono harness.

  `sdk-core` (`packages/sdk-core/src/authorization/openkey-protocol.ts`):
  - Extend `CapabilityPresentationEnvelopeV1` with an optional
    `manifests: Array<{ name?: string; appId?: string; payload?: Record<string, unknown> }>`
    field. Display-only. The receiving OpenKey side size-bounds and
    validates the envelope before use; envelopes carrying trust/verification
    override keys are dropped. Manifests never expand authority — the
    ReCap payload remains the sole gate.
  - Clarify in JSDoc that `reason` is caller-supplied context and
    rendered as "reason provided by caller" in the review UI unless a
    cryptographic manifest signature (or origin-bind) confirms it.

  `node-sdk` (`packages/node-sdk/src/authorization/NodeUserAuthorization.ts`):
  - `signInWithOpenKey` now builds a `CapabilityPresentationEnvelopeV1`
    from `this._manifest` (when set) and forwards it to the caller's
    `authorizeFn`. The envelope carries `displayName`, `reason`
    (optional), `manifestId`, a canonical SHA-256 `manifestDigest` over
    the primary manifest, and the full `manifests[]` payload array.
    Callers can pass a `reason` string in `options` — rendered as
    caller-supplied, never as verified.
  - New `options.reason?: string` parameter for
    `signInWithOpenKey(authorizeFn, options)`.
  - Internal helpers `canonicalStringify` + `canonicalSha256Hex` produce
    a stable digest that the OpenKey server can match against the
    fetched `.well-known/openkey-manifest.json` bytes. Apps that want
    origin-binding MUST publish the same JSON at the well-known path.
  - The presentation envelope is forwarded VERBATIM through the
    `OpenKeyBridgeInput` shape; the bridge does not fabricate any
    fields.

  `node-sdk` (`packages/node-sdk/src/authorization/openKeyBridge.ts`):
  - Extend `OpenKeyAuthorizeTinyCloud.authorizeTinyCloud()` request
    shape and `OpenKeyBridgeInput` with the optional `presentation`
    envelope. `wireOpenKeyAuthorize` forwards it to the underlying
    OpenKey SDK unchanged.

  CI (`.github/workflows/authority-tests.yml`):
  - The isolated `authority` job now sets `OPENKEY_HARNESS_OPTIONAL: "1"`
    so the cross-repo Hono contract test skips gracefully when no
    sibling OpenKey developer worktree is present. Callers can no
    longer break the js-sdk CI merely by not having OpenKey checked out
    alongside.
  - New required `cross-repo-contract` job checks out BOTH js-sdk and
    OpenKey (from `openkey-so/openkey@main`) at compatible revisions,
    builds js-sdk's authority packages, and runs the cross-repo Hono
    contract test with `OPENKEY_WORKTREE` and `OPENKEY_RUN_HARNESS=1`
    set. The dedicated job means the real Hono contract remains
    MANDATORY — the escape hatch in the isolated job only prevents
    incidental breakage.

  Cross-repo Hono test:
  - `NodeUserAuthorization.crossRepoHono.e2e.test.ts` now spawns the
    OpenKey harness with `OPENKEY_RUN_HARNESS=1` set in the child
    environment. The harness carries a defence-in-depth guard that
    refuses to boot without that variable, so this cross-repo contract
    test is the only path that spins it up (a broad `bun test` walk in
    the OpenKey repo, or an accidental double-spawn, cannot leak a
    stuck Hono process on the port).

  Documentation-only changeset for `@tinycloud/web-sdk` and
  `@tinycloud/sdk-services`; those packages export types re-exported
  from `sdk-core`, so the envelope shape change flows through
  transitively.

- Updated dependencies [b38dd12]
- Updated dependencies [cc75957]
- Updated dependencies [a7e3668]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
  - @tinycloud/sdk-core@2.11.0-beta.10
  - @tinycloud/node-sdk@2.11.0-beta.10

## 2.11.0-beta.9

### Patch Changes

- Updated dependencies [10363b6]
  - @tinycloud/sdk-core@2.11.0-beta.9
  - @tinycloud/node-sdk@2.11.0-beta.9

## 2.11.0-beta.8

### Patch Changes

- 68faad4: Reduce published SDK bundle and WASM artifact sizes by enabling safe package tree-shaking, using ES2020 output, removing release source maps, and optimizing WASM for size. `@tinycloud/sdk-services` keeps its published root entries in the `sideEffects` allowlist because they install debug globals at module scope.

  Measured by rebuilding the `origin/master` baseline (`9d4866f`) and this release tree in this worktree. Values are raw bytes / gzip level 9 bytes (`gzip -9 -c`):

  | Package entry                                                             |            Before |             After |
  | ------------------------------------------------------------------------- | ----------------: | ----------------: |
  | `@tinycloud/bootstrap` `capabilities.cjs`                                 |       6062 / 1408 |       6062 / 1408 |
  | `@tinycloud/bootstrap` `capabilities.js`                                  |        4834 / 964 |        4834 / 964 |
  | `@tinycloud/bootstrap` `generated/capabilities.cjs`                       |       7399 / 1546 |       7399 / 1546 |
  | `@tinycloud/bootstrap` `generated/capabilities.js`                        |       5971 / 1051 |       5971 / 1051 |
  | `@tinycloud/bootstrap` `index.cjs`                                        |      24918 / 5318 |      24918 / 5318 |
  | `@tinycloud/bootstrap` `index.js`                                         |      21996 / 4684 |      21996 / 4684 |
  | `@tinycloud/sdk-core` `bootstrap/index.cjs`                               |        1164 / 548 |        1164 / 548 |
  | `@tinycloud/sdk-core` `bootstrap/index.js`                                |          97 / 114 |          97 / 114 |
  | `@tinycloud/sdk-core` `delegations/index.cjs`                             |    310660 / 61313 |    309759 / 61082 |
  | `@tinycloud/sdk-core` `delegations/index.js`                              |    301141 / 59881 |    300220 / 59637 |
  | `@tinycloud/sdk-core` `index.cjs`                                         |   636247 / 125252 |   636247 / 125252 |
  | `@tinycloud/sdk-core` `index.js`                                          |   607698 / 121703 |   607698 / 121703 |
  | `@tinycloud/sdk-core` `policy/index.cjs`                                  |    109334 / 22646 |    109334 / 22646 |
  | `@tinycloud/sdk-core` `policy/index.js`                                   |    104481 / 21537 |    104481 / 21537 |
  | `@tinycloud/sdk-core` `requester/index.cjs`                               |    139251 / 29949 |    139251 / 29949 |
  | `@tinycloud/sdk-core` `requester/index.js`                                |    135505 / 29028 |    135505 / 29028 |
  | `@tinycloud/sdk-services` `encryption/index.cjs`                          |      44198 / 9624 |      44198 / 9624 |
  | `@tinycloud/sdk-services` `encryption/index.js`                           |      41192 / 8904 |      41192 / 8904 |
  | `@tinycloud/sdk-services` `index.cjs`                                     |    216891 / 41034 |    216891 / 41034 |
  | `@tinycloud/sdk-services` `index.js`                                      |    209330 / 39470 |    209330 / 39470 |
  | `@tinycloud/sdk-services` `internal/decrypt-transport-response-error.cjs` |        1540 / 681 |        1540 / 681 |
  | `@tinycloud/sdk-services` `internal/decrypt-transport-response-error.js`  |         419 / 268 |         419 / 268 |
  | `@tinycloud/sdk-services` `kv/index.cjs`                                  |     51068 / 10676 |     51068 / 10676 |
  | `@tinycloud/sdk-services` `kv/index.js`                                   |     49896 / 10259 |     49896 / 10259 |
  | `@tinycloud/sdk-services` `sql/index.cjs`                                 |      26895 / 6935 |      26895 / 6935 |
  | `@tinycloud/sdk-services` `sql/index.js`                                  |      25613 / 6530 |      25613 / 6530 |
  | `@tinycloud/web-sdk` `index.cjs`                                          | 3701304 / 1240268 | 3637285 / 1229488 |
  | `@tinycloud/web-sdk` `index.mjs`                                          | 3887911 / 1272304 | 3822218 / 1261105 |
  | `@tinycloud/web-sdk-wasm` `index.js`                                      |  1794903 / 695262 |  1752919 / 687800 |
  | `@tinycloud/node-sdk-wasm` `index.cjs`                                    |           61 / 91 |           61 / 91 |
  | `@tinycloud/node-sdk-wasm` `index.js`                                     |        1451 / 801 |        1451 / 801 |
  | `@tinycloud/node-sdk-wasm` `wasm/index.cjs`                               |     68817 / 10479 |     68817 / 10479 |
  | `@tinycloud/node-sdk-wasm` `wasm/tinycloud_web_sdk_rs_bg.wasm`            |  1322615 / 514215 |  1290495 / 512421 |

  The corrected `@tinycloud/web-sdk` dry-run pack contains 52 files and no `.map` files. `packages/web-sdk/tests/signInManifestRestore.test.ts` passed 8/8 with mocked auth under Bun. Live-wallet E2E was not run.

- Updated dependencies [68faad4]
  - @tinycloud/sdk-core@2.11.0-beta.8
  - @tinycloud/web-sdk-wasm@1.7.6-beta.0
  - @tinycloud/node-sdk@2.11.0-beta.8

## 2.11.0-beta.7

### Patch Changes

- 44ecf56: Release the exact-head session invocation APIs and canonical recipient-DID policy support used by Share.
- Updated dependencies [44ecf56]
- Updated dependencies [9fd8752]
- Updated dependencies [4ce36a6]
  - @tinycloud/node-sdk@2.11.0-beta.7
  - @tinycloud/sdk-core@2.11.0-beta.7

## 2.11.0-beta.5

### Minor Changes

- f0842d8: TC-373: fix two blockers found in review of the batched account-bootstrap seed-spaces write.
  - `KVService.batchPut` now attaches structured metadata (`requestMayHaveDispatched`, and on the two unconfirmed-2xx response paths, `responseReceived` / `status` / `outcome: "batch-unconfirmed"`) to `NETWORK_ERROR`/`TIMEOUT` failures instead of leaving them unclassified. No new `ErrorCodes` member is added — the ambiguity is carried entirely in `meta` to avoid widening the exported `ErrorCode` union.
  - `AccountService.spaces.registerBatch`'s internal ambiguous-failure classifier is now a strict allow-list (previously a deny-list that defaulted to "retry", so deterministic failures like 400/409/422, `INVALID_INPUT`, and 501/505 triggered five pointless per-space reconcile puts). `registerBatch` now returns `RegisterBatchSuccess` (`{ spaces, recoveredFromBatchError? }`) instead of a bare array, so a batch write that recovers via per-space reconciliation is visible on the success payload, not only via `console.warn`.
  - `TinyCloudNode.bootstrapStatus` gains an optional `warnings?: BootstrapWarning[]` field: bootstrap that completes via a recovered ambiguous write is now programmatically distinguishable from a clean run (both were previously `{ skipped: false }`).

  Both changes are additive; nothing published is broken.

### Patch Changes

- Updated dependencies [f0842d8]
  - @tinycloud/sdk-core@2.11.0-beta.5
  - @tinycloud/node-sdk@2.11.0-beta.5

## 2.11.0-beta.4

### Patch Changes

- 746cb02: Stop implicitly probing `127.0.0.1` during TinyCloud host discovery. Loopback
  discovery now requires an explicit `localNodeUrl`, while configured and
  registry-discovered `*.local.tinycloud.link` nodes continue to work.
- Updated dependencies [746cb02]
  - @tinycloud/sdk-core@2.11.0-beta.4
  - @tinycloud/node-sdk@2.11.0-beta.4

## 2.11.0-beta.3

### Patch Changes

- Updated dependencies [55e76c5]
  - @tinycloud/sdk-core@2.11.0-beta.3
  - @tinycloud/node-sdk@2.11.0-beta.3

## 2.11.0-beta.2

### Patch Changes

- 2173048: Allow the CoordinationOS OpenKey session helper to grant its exact private invite-code record alongside the required canary record.

## 2.11.0-beta.1

### Patch Changes

- d1d675b: Allow owner delegations to sign exact permissions across TinyCloud services, including the owner encryption network's decrypt capability, while preserving the legacy single-resource API.
- Updated dependencies [d1d675b]
  - @tinycloud/sdk-core@2.11.0-beta.1
  - @tinycloud/node-sdk@2.11.0-beta.1

## 2.11.0-beta.0

### Minor Changes

- b5d2e10: Stop browser sign-in hanging forever on an invisible space-creation dialog (TC-362).

  `ModalSpaceCreationHandler.confirmSpaceCreation` returned a promise that only ever
  settled on a click inside a shadow-DOM `<tinycloud-space-modal>`. When that dialog
  was not reachable — for example hidden behind an app's own full-screen "Connecting…"
  overlay — `ensureSpaceExists` awaited it forever and sign-in looked permanently stuck,
  with nothing in the light DOM to explain why.
  - The wait is now bounded (default 2 minutes, configurable via the new
    `TinyCloudWeb` config option `spaceCreationTimeoutMs` or
    `new ModalSpaceCreationHandler({ timeoutMs })`; `0` restores the unbounded wait).
    On expiry the handler closes the dialog and rejects with a `SpaceCreationTimeoutError`
    whose message names the element, the likely cause, and the three ways out.
  - **Behaviour change:** `autoCreateSpace` is now honoured in the browser. `TinyCloudWeb`
    used to install the modal handler unconditionally, and node-sdk gives an explicit
    handler precedence over `autoCreateSpace`, so the option was dead config in the browser.
    `autoCreateSpace: true` now creates the space with no dialog, `autoCreateSpace: false`
    skips creation entirely, and leaving it unset keeps today's modal confirmation.
    An explicit `spaceCreationHandler` still wins over both.
  - While the SDK is blocked on the user it sets
    `data-tinycloud-awaiting-user-input="space-creation"` on `<html>`, fires
    `tinycloud:awaiting-user-input` / `tinycloud:awaiting-user-input-resolved` on `window`,
    and logs an explanatory warning — so a stuck sign-in is diagnosable from outside
    the shadow root. New helper `pendingUserInputKind()` reports the same state.
  - The owner-policy sharing path signs mid-compose by re-opening the wallet/OpenKey
    signing surface. An unanswered or cancelled prompt there used to surface the same
    `PERMISSION_DENIED` "the active session ReCap does not authorize this sharing
    delegation" message as a genuine HTTP 403. It is now reported as `TIMEOUT` or
    `ABORTED` with a message that says what to do, and the underlying error is kept
    as `cause`.

### Patch Changes

- 8489db8: Add a one-shot OpenKey session helper. Keep callback and signing semantics unchanged. Provide a deterministic vendorable ESM output.
- Updated dependencies [b5d2e10]
  - @tinycloud/sdk-core@2.11.0-beta.0
  - @tinycloud/node-sdk@2.11.0-beta.0

## 2.10.0

### Patch Changes

- Updated dependencies [28cc430]
- Updated dependencies [48a5408]
  - @tinycloud/node-sdk@2.10.0
  - @tinycloud/sdk-core@2.10.0

## 2.10.0-beta.1

### Patch Changes

- Updated dependencies [48a5408]
  - @tinycloud/sdk-core@2.10.0-beta.1
  - @tinycloud/node-sdk@2.10.0-beta.1

## 2.10.0-beta.0

### Patch Changes

- Updated dependencies [28cc430]
  - @tinycloud/node-sdk@2.10.0-beta.0
  - @tinycloud/sdk-core@2.10.0-beta.0

## 2.9.0

### Minor Changes

- 9afb09c: Add localhost-first node resolution with identity pinning. Before falling back to registry/hosted resolution, `resolveTinyCloudHosts` now probes for a locally-running TinyCloud node (loopback, then `*.local.tinycloud.link`) and uses it if it answers and passes DID identity verification (trust-on-first-use, pinned per consumer). New opt-out and config knobs: `autoDiscoverLocalNode` (default true), `localNodeUrl`, `localLinkName`, `expectedNodeDid`, surfaced on node-sdk, web-sdk, and the CLI. Explicit host configuration (`host`, `--host`/`TC_HOST`) continues to skip discovery entirely.

### Patch Changes

- Updated dependencies [9afb09c]
  - @tinycloud/sdk-core@2.9.0
  - @tinycloud/node-sdk@2.9.0

## 2.8.0

### Patch Changes

- @tinycloud/node-sdk@2.8.0
- @tinycloud/sdk-core@2.8.0

## 2.8.0-beta.0

### Patch Changes

- @tinycloud/node-sdk@2.8.0-beta.0
- @tinycloud/sdk-core@2.8.0-beta.0

## 2.7.0

### Minor Changes

- f7a1d4f: Add signed account-wide delegation history queries with lifecycle and revocation
  status, plus CID-bound delegation revocation receipts and the account-scoped
  delegation control capabilities used by SDK sessions.
- 4dee0a9: Add `sharing.delegateReceivedShare`, which exchanges a received `tc1` sharing
  link for a strictly attenuated child delegation without exposing the parent
  link or its embedded private key. Node `receive` now uses the same primitive
  when auto-subdelegating to its current session key. Delegation revocation can
  now be included in a consolidated manifest and uses the node's revocation
  endpoint so descendants are invalidated rather than recording a no-op invoke.
  The SDK also exposes node-confirmed delegation lifecycle status without
  returning delegation metadata.

### Patch Changes

- d6d5ef1: Restore persisted sessions with their original private Ed25519 signer. Verify the signed SIWE, ReCap, Cacao header/CID, address, chain, session DID, and expiry before installing authority; atomically replace the auth/core/service host context while retaining every live secondary signer. Retired service graphs abort outstanding work and cannot reuse old encryption authority. Browser restore now preserves spaces and policy expiry, and rejected restores leave persisted storage untouched.
- cd8c11f: Add an explicit-space classified secret-read API that preserves safe KV,
  envelope, decrypt, and payload failure phases without changing legacy secret
  reads.
- Updated dependencies [367c17c]
- Updated dependencies [1269a58]
- Updated dependencies [f6048b7]
- Updated dependencies [f7a1d4f]
- Updated dependencies [f5b1c75]
- Updated dependencies [4dee0a9]
- Updated dependencies [b982b90]
- Updated dependencies [160c16e]
- Updated dependencies [d6d5ef1]
- Updated dependencies [8777823]
- Updated dependencies [cd8c11f]
- Updated dependencies [1606a6f]
- Updated dependencies [96b9e21]
  - @tinycloud/node-sdk@2.7.0
  - @tinycloud/sdk-core@2.7.0
  - @tinycloud/web-sdk-wasm@1.7.5

## 2.7.0-beta.5

### Patch Changes

- Updated dependencies [1269a58]
  - @tinycloud/node-sdk@2.7.0-beta.5

## 2.7.0-beta.4

### Patch Changes

- d6d5ef1: Restore persisted sessions with their original private Ed25519 signer. Verify the signed SIWE, ReCap, Cacao header/CID, address, chain, session DID, and expiry before installing authority; atomically replace the auth/core/service host context while retaining every live secondary signer. Retired service graphs abort outstanding work and cannot reuse old encryption authority. Browser restore now preserves spaces and policy expiry, and rejected restores leave persisted storage untouched.
- cd8c11f: Add an explicit-space classified secret-read API that preserves safe KV,
  envelope, decrypt, and payload failure phases without changing legacy secret
  reads.
- Updated dependencies [f5b1c75]
- Updated dependencies [b982b90]
- Updated dependencies [160c16e]
- Updated dependencies [d6d5ef1]
- Updated dependencies [8777823]
- Updated dependencies [cd8c11f]
- Updated dependencies [1606a6f]
- Updated dependencies [96b9e21]
  - @tinycloud/sdk-core@2.7.0-beta.4
  - @tinycloud/node-sdk@2.7.0-beta.4
  - @tinycloud/web-sdk-wasm@1.7.5-beta.0

## 2.7.0-beta.3

### Minor Changes

- f7a1d4f: Add signed account-wide delegation history queries with lifecycle and revocation
  status, plus CID-bound delegation revocation receipts and the account-scoped
  delegation control capabilities used by SDK sessions.

### Patch Changes

- Updated dependencies [f7a1d4f]
  - @tinycloud/sdk-core@2.7.0-beta.3
  - @tinycloud/node-sdk@2.7.0-beta.3

## 2.7.0-beta.2

### Minor Changes

- 4dee0a9: Add `sharing.delegateReceivedShare`, which exchanges a received `tc1` sharing
  link for a strictly attenuated child delegation without exposing the parent
  link or its embedded private key. Node `receive` now uses the same primitive
  when auto-subdelegating to its current session key. Delegation revocation can
  now be included in a consolidated manifest and uses the node's revocation
  endpoint so descendants are invalidated rather than recording a no-op invoke.
  The SDK also exposes node-confirmed delegation lifecycle status without
  returning delegation metadata.

### Patch Changes

- Updated dependencies [4dee0a9]
  - @tinycloud/sdk-core@2.7.0-beta.2
  - @tinycloud/node-sdk@2.7.0-beta.2

## 2.6.4-beta.1

### Patch Changes

- Updated dependencies [367c17c]
  - @tinycloud/node-sdk@2.6.4-beta.1

## 2.6.4-beta.0

### Patch Changes

- Updated dependencies [f6048b7]
  - @tinycloud/node-sdk@2.6.4-beta.0

## 2.6.3

### Patch Changes

- 3841be4: Fix account bootstrap failing on fresh keys because `sqlForSpace()` dropped `invokeAny` (issue #300).

  `TinyCloudNode.sqlForSpace()` (and its `kvForSpace()` counterpart) cloned the
  active service context with only `{invoke, fetch, hosts, telemetry}`, silently
  omitting `invokeAny`. Account bootstrap routes through this path: the
  `account-index-schema` step calls `account.index.ensure()`, whose migration
  batch dedupes to multiple SQL actions (`tinycloud.sql/schema` +
  `tinycloud.sql/write`). A multi-action batch requires `context.invokeAny`, so
  with it undefined `SQLService.invokeSQLAny` threw
  "SQL operation requires multiple permissions ... does not support
  multi-resource invocations", and the first `signIn()` on a fresh key failed to
  provision the account index (the `secret-records-schema` step would have hit
  the identical failure). The "recovery" on a second `signIn()` was accidental
  and incomplete — the existence check could pass and skip the schema step,
  leaving accounts without the account index.

  Thread `invokeAny` from the primary service context (`this._serviceContext.invokeAny`)
  into the space-scoped context that `sqlForSpace()` and `kvForSpace()` build, so
  multi-action bootstrap migrations mint their authorization header correctly.

- Updated dependencies [3841be4]
  - @tinycloud/sdk-core@2.6.3
  - @tinycloud/node-sdk@2.6.3

## 2.6.3-beta.0

### Patch Changes

- 3841be4: Fix account bootstrap failing on fresh keys because `sqlForSpace()` dropped `invokeAny` (issue #300).

  `TinyCloudNode.sqlForSpace()` (and its `kvForSpace()` counterpart) cloned the
  active service context with only `{invoke, fetch, hosts, telemetry}`, silently
  omitting `invokeAny`. Account bootstrap routes through this path: the
  `account-index-schema` step calls `account.index.ensure()`, whose migration
  batch dedupes to multiple SQL actions (`tinycloud.sql/schema` +
  `tinycloud.sql/write`). A multi-action batch requires `context.invokeAny`, so
  with it undefined `SQLService.invokeSQLAny` threw
  "SQL operation requires multiple permissions ... does not support
  multi-resource invocations", and the first `signIn()` on a fresh key failed to
  provision the account index (the `secret-records-schema` step would have hit
  the identical failure). The "recovery" on a second `signIn()` was accidental
  and incomplete — the existence check could pass and skip the schema step,
  leaving accounts without the account index.

  Thread `invokeAny` from the primary service context (`this._serviceContext.invokeAny`)
  into the space-scoped context that `sqlForSpace()` and `kvForSpace()` build, so
  multi-action bootstrap migrations mint their authorization header correctly.

- Updated dependencies [3841be4]
  - @tinycloud/sdk-core@2.6.3-beta.0
  - @tinycloud/node-sdk@2.6.3-beta.0

## 2.6.2

### Patch Changes

- b4d1e45: TC-111 follow-up: primary-grant selection now returns the caller's scoped
  session so multi-space recaps mint resources against the correct target space.

  TC-111 registers the primary session's own recap as a synthetic
  `provenance: "primary"` runtime grant that wins invocation selection when it
  covers the requested op. The two invocation call sites then used
  `grant.session` — the stored primary `ServiceSession`, whose `spaceId` is the
  PRIMARY space. For scoped ops on OTHER spaces that a multi-space recap also
  covers (e.g. an account-registry write whose fallback session targets the
  `account` space), the invocation was minted against the primary space
  (`applications/kv/...` instead of `account/kv/...`) and the node rejected it
  (observed as 404/40x in prod).

  `selectInvocationSession` and `invokeAnyWithRuntimePermissions` now invoke with
  the caller's passed/fallback session — which shares the primary delegation but
  carries the correct target `spaceId` — whenever the winning grant is the
  primary one. Non-primary grants keep using `grant.session`. Ranking semantics in
  `findGrantForOperations` are unchanged. This fixes wrong-space invocations for
  account/secrets ops that were minted against the primary space.

- Updated dependencies [b4d1e45]
  - @tinycloud/node-sdk@2.6.2
  - @tinycloud/sdk-core@2.6.2

## 2.6.2-beta.0

### Patch Changes

- b4d1e45: TC-111 follow-up: primary-grant selection now returns the caller's scoped
  session so multi-space recaps mint resources against the correct target space.

  TC-111 registers the primary session's own recap as a synthetic
  `provenance: "primary"` runtime grant that wins invocation selection when it
  covers the requested op. The two invocation call sites then used
  `grant.session` — the stored primary `ServiceSession`, whose `spaceId` is the
  PRIMARY space. For scoped ops on OTHER spaces that a multi-space recap also
  covers (e.g. an account-registry write whose fallback session targets the
  `account` space), the invocation was minted against the primary space
  (`applications/kv/...` instead of `account/kv/...`) and the node rejected it
  (observed as 404/40x in prod).

  `selectInvocationSession` and `invokeAnyWithRuntimePermissions` now invoke with
  the caller's passed/fallback session — which shares the primary delegation but
  carries the correct target `spaceId` — whenever the winning grant is the
  primary one. Non-primary grants keep using `grant.session`. Ranking semantics in
  `findGrantForOperations` are unchanged. This fixes wrong-space invocations for
  account/secrets ops that were minted against the primary space.

- Updated dependencies [b4d1e45]
  - @tinycloud/node-sdk@2.6.2-beta.0
  - @tinycloud/sdk-core@2.6.2-beta.0

## 2.6.1

### Patch Changes

- bf31506: Stop emitting a doomed `tinycloud.space/list` invocation after manifest/recap
  sign-in (TC-110).

  `scheduleAccountRegistrySync()` unconditionally called
  `account.spaces.syncAccessible()`, which invokes `tinycloud.space/list` — a
  capability a manifest/recap session never holds — producing a benign but noisy
  `401 Unauthorized Action: …/space/ tinycloud.space/list` on every sign-in
  (visible in browser consoles).

  The sync now skips `syncAccessible()` when the current session's recap does not
  grant `tinycloud.space/list`, reusing the TC-111 `recapOperationsFromSession`
  primitive. Only sessions without a SIWE recap (session-only /
  restored-without-siwe) keep today's behavior — every wallet SIWE session in
  this stack carries a recap, and none of them grant `space/list`, so all of
  them skip.

  Behavior note: `syncAccessible()` on this path could only ever register
  capability-registry-derived **delegated** spaces (the owned-space listing 401
  was already swallowed by `SpaceService.list`). That sign-in-time delegated
  registration no longer happens; owned spaces are unaffected (bootstrap seeding
  - `spaces.register()`), and `account.spaces.list({ preferIndex: true })`
    self-heals via its own `syncAccessible()` fallback.

  Additionally, `withAccountRegistryRetry` no longer retries authorization
  verdicts (`Unauthorized Action` / 401): those are deterministic, not transient,
  so it warns once and stops instead of re-emitting the doomed request. Generic
  errors still get the full retry budget.

  Guard only — no registry-convergence writes and no sdk-core changes; the CLI
  (`tc account spaces sync`) still uses `syncAccessible()` for explicit discovery.

- Updated dependencies [bf31506]
  - @tinycloud/sdk-core@2.6.1
  - @tinycloud/node-sdk@2.6.1

## 2.6.1-beta.1

### Patch Changes

- @tinycloud/sdk-core@2.6.1-beta.1
- @tinycloud/node-sdk@2.6.1-beta.1

## 2.6.1-beta.0

### Patch Changes

- bf31506: Stop emitting a doomed `tinycloud.space/list` invocation after manifest/recap
  sign-in (TC-110).

  `scheduleAccountRegistrySync()` unconditionally called
  `account.spaces.syncAccessible()`, which invokes `tinycloud.space/list` — a
  capability a manifest/recap session never holds — producing a benign but noisy
  `401 Unauthorized Action: …/space/ tinycloud.space/list` on every sign-in
  (visible in browser consoles).

  The sync now skips `syncAccessible()` when the current session's recap does not
  grant `tinycloud.space/list`, reusing the TC-111 `recapOperationsFromSession`
  primitive. Only sessions without a SIWE recap (session-only /
  restored-without-siwe) keep today's behavior — every wallet SIWE session in
  this stack carries a recap, and none of them grant `space/list`, so all of
  them skip.

  Behavior note: `syncAccessible()` on this path could only ever register
  capability-registry-derived **delegated** spaces (the owned-space listing 401
  was already swallowed by `SpaceService.list`). That sign-in-time delegated
  registration no longer happens; owned spaces are unaffected (bootstrap seeding
  - `spaces.register()`), and `account.spaces.list({ preferIndex: true })`
    self-heals via its own `syncAccessible()` fallback.

  Additionally, `withAccountRegistryRetry` no longer retries authorization
  verdicts (`Unauthorized Action` / 401): those are deterministic, not transient,
  so it warns once and stops instead of re-emitting the doomed request. Generic
  errors still get the full retry budget.

  Guard only — no registry-convergence writes and no sdk-core changes; the CLI
  (`tc account spaces sync`) still uses `syncAccessible()` for explicit discovery.

- Updated dependencies [bf31506]
  - @tinycloud/sdk-core@2.6.1-beta.0
  - @tinycloud/node-sdk@2.6.1-beta.0

## 2.6.0

### Patch Changes

- ac48f85: Fix runtime permission selection so the primary session's own recap always
  out-ranks any other covering runtime grant (TC-111).

  Previously `selectInvocationSession`/`invokeAnyWithRuntimePermissions` picked the
  first covering grant in insertion order, so a broad — possibly broken —
  bootstrap or delegated grant could hijack an operation the primary session
  itself already authorized and 401. The primary session is now registered as a
  synthetic highest-trust (`provenance: "primary"`) runtime grant built from the
  raw SIWE recap (full owner-scoped space URIs, so owners can never be conflated),
  and grant selection filters covering grants then prefers the primary. Spaces the
  node skipped activating this sign-in are excluded from the synthetic grant so it
  can never out-rank a working grant. The synthetic primary grant is never exposed
  through `getRuntimePermissionDelegations`/`hasRuntimePermissions`.

- 2f31800: Consolidate hand-written capability URN lists into a single source of truth
  (`@tinycloud/bootstrap` `capabilities` module, TC-112). The registry is defined
  in tinycloud-node and vendored verbatim as
  `@tinycloud/bootstrap/src/generated/capabilities.ts`; the per-service constants
  (`KV`, `SQL`, `DUCKDB`, …), `CAPABILITY_REGISTRY`, `SQLAction`, `DuckDbAction`,
  the node-sdk default abilities and root-delegation grants, the bootstrap
  manifests, and the web-sdk permission-modal labels are all derived from it. A CI
  job diffs the vendored copy against the node registry at the pinned rev so the
  SDK can never silently drift from the enforcer.

  BREAKING (minor, pre-1.0): `SQLAction.INSERT`, `SQLAction.UPDATE`, and
  `SQLAction.DELETE` are removed — they were never dispatched by the SDK nor
  accepted by the node. `SQLAction.SELECT` is retained as a deprecated alias of
  `read`. `SQLAction.EXECUTE`/`EXPORT` and `DuckDbAction.DESCRIBE`/`EXECUTE` are
  retained as exported constants but are request-kind artifacts, not registry
  capabilities (the node routes them by request-body kind; wire alignment tracked
  in TC-114). All other action shapes are unchanged.

- 3ad0635: Mint the ability the node actually dispatches for SQL/DuckDB
  `execute`/`export`/`describe` (TC-114).

  `SQLService.executeStatementOnDb`/`exportDb` and
  `DuckDbService.executeStatementOnDb`/`describeDb` were sending the literal method
  name as the invocation ability (`tinycloud.sql/execute`,
  `tinycloud.sql/export`, `tinycloud.duckdb/execute`, `tinycloud.duckdb/describe`).
  The node has no such capabilities — it routes these requests by request-body
  kind gated by read/write/admin — so under chain containment a narrowly-delegated
  session (read+write, no `sql/*`/`duckdb/*` wildcard) 401s on these calls. They
  worked previously only because real grants carry the service wildcard.

  Each method now mints the dispatchable ability grounded in the node's routing:
  `export`/`describe` are authorized as reads (`tinycloud.{sql,duckdb}/read`) and
  named-statement execution as a write (`tinycloud.{sql,duckdb}/write`, which the
  SQL parser accepts for both read-only and mutating statements). Public method
  signatures and the exported `SQLAction`/`DuckDbAction` request-kind constants are
  unchanged. Narrowly-delegated sessions with no service wildcard now get working
  `export`, `executeStatement`, and `describe`.

- e07823b: Bump the tinycloud-node WASM-build pin to the v1.4.5 release tag and re-vendor
  the capability registry artifact (TC-119 / TC-121).

  `packages/sdk-rs/Cargo.toml` now pins `tinycloud-sdk-rs`/`tinycloud-sdk-wasm` to
  `tag = "v1.4.5"` (was `v1.4.2`). v1.4.5 is the first release that both contains
  the TC-112 capability registry AND wires it into the live `/invoke`//`/delegate`
  chain-containment paths (TC-119: alias/implication-aware delegation and
  invocation models). Unlike the v1.4.2 pin — where the registry was decoupled and
  the compiled WASM was unaffected — the WASM compiled from this pin genuinely
  changes (the `tinycloud-auth` crate it links in gained the W1 UCAN revocation
  handling shipped across v1.4.3–v1.4.5), so the published `web-sdk-wasm`/
  `node-sdk-wasm` binaries move.

  The vendored `@tinycloud/bootstrap` registry
  (`src/generated/capabilities.ts`) is re-vendored byte-identical from
  tinycloud-node@v1.4.5; the registry CONTENT (`REGISTRY_SOURCE_SHA256`,
  `CAPABILITIES`, `ALIASES`, `IMPLICATIONS`) is unchanged — only the new
  TC-121 `REGISTRY_SOURCE_REPO`/`REGISTRY_SOURCE_GIT_SHA` header exports and their
  doc comments are added. The capabilities-sync CI now anchors its fetch-and-diff
  to the explicit release-tag commit (`ANCHOR_NODE_REV`) rather than the header
  sha (which, for a locally-generated artifact, names the generation parent and
  would fetch the wrong artifact).

- Updated dependencies [ac48f85]
- Updated dependencies [2f31800]
- Updated dependencies [3ad0635]
- Updated dependencies [e07823b]
  - @tinycloud/node-sdk@2.6.0
  - @tinycloud/sdk-core@2.6.0

## 2.6.0-beta.3

### Patch Changes

- e07823b: Bump the tinycloud-node WASM-build pin to the v1.4.5 release tag and re-vendor
  the capability registry artifact (TC-119 / TC-121).

  `packages/sdk-rs/Cargo.toml` now pins `tinycloud-sdk-rs`/`tinycloud-sdk-wasm` to
  `tag = "v1.4.5"` (was `v1.4.2`). v1.4.5 is the first release that both contains
  the TC-112 capability registry AND wires it into the live `/invoke`//`/delegate`
  chain-containment paths (TC-119: alias/implication-aware delegation and
  invocation models). Unlike the v1.4.2 pin — where the registry was decoupled and
  the compiled WASM was unaffected — the WASM compiled from this pin genuinely
  changes (the `tinycloud-auth` crate it links in gained the W1 UCAN revocation
  handling shipped across v1.4.3–v1.4.5), so the published `web-sdk-wasm`/
  `node-sdk-wasm` binaries move.

  The vendored `@tinycloud/bootstrap` registry
  (`src/generated/capabilities.ts`) is re-vendored byte-identical from
  tinycloud-node@v1.4.5; the registry CONTENT (`REGISTRY_SOURCE_SHA256`,
  `CAPABILITIES`, `ALIASES`, `IMPLICATIONS`) is unchanged — only the new
  TC-121 `REGISTRY_SOURCE_REPO`/`REGISTRY_SOURCE_GIT_SHA` header exports and their
  doc comments are added. The capabilities-sync CI now anchors its fetch-and-diff
  to the explicit release-tag commit (`ANCHOR_NODE_REV`) rather than the header
  sha (which, for a locally-generated artifact, names the generation parent and
  would fetch the wrong artifact).

- Updated dependencies [e07823b]
  - @tinycloud/sdk-core@2.6.0-beta.3
  - @tinycloud/node-sdk@2.6.0-beta.3

## 2.6.0-beta.2

### Patch Changes

- 3ad0635: Mint the ability the node actually dispatches for SQL/DuckDB
  `execute`/`export`/`describe` (TC-114).

  `SQLService.executeStatementOnDb`/`exportDb` and
  `DuckDbService.executeStatementOnDb`/`describeDb` were sending the literal method
  name as the invocation ability (`tinycloud.sql/execute`,
  `tinycloud.sql/export`, `tinycloud.duckdb/execute`, `tinycloud.duckdb/describe`).
  The node has no such capabilities — it routes these requests by request-body
  kind gated by read/write/admin — so under chain containment a narrowly-delegated
  session (read+write, no `sql/*`/`duckdb/*` wildcard) 401s on these calls. They
  worked previously only because real grants carry the service wildcard.

  Each method now mints the dispatchable ability grounded in the node's routing:
  `export`/`describe` are authorized as reads (`tinycloud.{sql,duckdb}/read`) and
  named-statement execution as a write (`tinycloud.{sql,duckdb}/write`, which the
  SQL parser accepts for both read-only and mutating statements). Public method
  signatures and the exported `SQLAction`/`DuckDbAction` request-kind constants are
  unchanged. Narrowly-delegated sessions with no service wildcard now get working
  `export`, `executeStatement`, and `describe`.

- Updated dependencies [3ad0635]
  - @tinycloud/sdk-core@2.6.0-beta.2
  - @tinycloud/node-sdk@2.6.0-beta.2

## 2.6.0-beta.1

### Patch Changes

- ac48f85: Fix runtime permission selection so the primary session's own recap always
  out-ranks any other covering runtime grant (TC-111).

  Previously `selectInvocationSession`/`invokeAnyWithRuntimePermissions` picked the
  first covering grant in insertion order, so a broad — possibly broken —
  bootstrap or delegated grant could hijack an operation the primary session
  itself already authorized and 401. The primary session is now registered as a
  synthetic highest-trust (`provenance: "primary"`) runtime grant built from the
  raw SIWE recap (full owner-scoped space URIs, so owners can never be conflated),
  and grant selection filters covering grants then prefers the primary. Spaces the
  node skipped activating this sign-in are excluded from the synthetic grant so it
  can never out-rank a working grant. The synthetic primary grant is never exposed
  through `getRuntimePermissionDelegations`/`hasRuntimePermissions`.

- Updated dependencies [ac48f85]
  - @tinycloud/node-sdk@2.6.0-beta.1
  - @tinycloud/sdk-core@2.6.0-beta.1

## 2.6.0-beta.0

### Patch Changes

- 2f31800: Consolidate hand-written capability URN lists into a single source of truth
  (`@tinycloud/bootstrap` `capabilities` module, TC-112). The registry is defined
  in tinycloud-node and vendored verbatim as
  `@tinycloud/bootstrap/src/generated/capabilities.ts`; the per-service constants
  (`KV`, `SQL`, `DUCKDB`, …), `CAPABILITY_REGISTRY`, `SQLAction`, `DuckDbAction`,
  the node-sdk default abilities and root-delegation grants, the bootstrap
  manifests, and the web-sdk permission-modal labels are all derived from it. A CI
  job diffs the vendored copy against the node registry at the pinned rev so the
  SDK can never silently drift from the enforcer.

  BREAKING (minor, pre-1.0): `SQLAction.INSERT`, `SQLAction.UPDATE`, and
  `SQLAction.DELETE` are removed — they were never dispatched by the SDK nor
  accepted by the node. `SQLAction.SELECT` is retained as a deprecated alias of
  `read`. `SQLAction.EXECUTE`/`EXPORT` and `DuckDbAction.DESCRIBE`/`EXECUTE` are
  retained as exported constants but are request-kind artifacts, not registry
  capabilities (the node routes them by request-body kind; wire alignment tracked
  in TC-114). All other action shapes are unchanged.

- Updated dependencies [2f31800]
  - @tinycloud/sdk-core@2.6.0-beta.0
  - @tinycloud/node-sdk@2.6.0-beta.0

## 2.5.1

### Patch Changes

- 3b23940: Fix bootstrap space manifests granting unusable root capabilities. The default, applications, and public space manifests declared kv/sql permissions with `path: "/"`, which the recap encoder joined into resources like `applications/sql//` (double slash). The node's byte-prefix resource matching can never extend such a resource, so every invocation riding a bootstrap session delegation was rejected with "Unauthorized Action" — this is what broke Listen's first conversations query after OpenKey auto-sign bootstrap. Root permissions now use `path: ""`, which encodes as `applications/sql` and correctly covers all paths under the service.
- Updated dependencies [3b23940]
  - @tinycloud/node-sdk@2.5.1
  - @tinycloud/sdk-core@2.5.1

## 2.5.1-beta.0

### Patch Changes

- 3b23940: Fix bootstrap space manifests granting unusable root capabilities. The default, applications, and public space manifests declared kv/sql permissions with `path: "/"`, which the recap encoder joined into resources like `applications/sql//` (double slash). The node's byte-prefix resource matching can never extend such a resource, so every invocation riding a bootstrap session delegation was rejected with "Unauthorized Action" — this is what broke Listen's first conversations query after OpenKey auto-sign bootstrap. Root permissions now use `path: ""`, which encodes as `applications/sql` and correctly covers all paths under the service.
- Updated dependencies [3b23940]
  - @tinycloud/node-sdk@2.5.1-beta.0
  - @tinycloud/sdk-core@2.5.1-beta.0

## 2.5.0

### Minor Changes

- dda499e: TC-86: browser auto-sign bootstrap support. `TinyCloudWeb` config accepts `signStrategy` and forwards it to `TinyCloudNode`, sign requests carry a `purpose` tag (`sign-in` / `bootstrap-session` / `bootstrap-host` / `message`) so strategies can route bootstrap signatures to OpenKey's server-side signer, and account-bootstrap failures degrade to a skipped bootstrap surfaced via `bootstrapStatus` instead of failing `signIn()`.

### Patch Changes

- cbd5dcc: Fix root sharing delegations to infer the delegated service from action URNs instead of always minting KV resources. Long-lived SQL share links now sign `tinycloud.sql/*` capabilities under the SQL service path.
- Updated dependencies [cbd5dcc]
- Updated dependencies [dda499e]
  - @tinycloud/node-sdk@2.5.0
  - @tinycloud/sdk-core@2.5.0

## 2.5.0-beta.1

### Minor Changes

- dda499e: TC-86: browser auto-sign bootstrap support. `TinyCloudWeb` config accepts `signStrategy` and forwards it to `TinyCloudNode`, sign requests carry a `purpose` tag (`sign-in` / `bootstrap-session` / `bootstrap-host` / `message`) so strategies can route bootstrap signatures to OpenKey's server-side signer, and account-bootstrap failures degrade to a skipped bootstrap surfaced via `bootstrapStatus` instead of failing `signIn()`.

### Patch Changes

- Updated dependencies [dda499e]
  - @tinycloud/sdk-core@2.5.0-beta.1
  - @tinycloud/node-sdk@2.5.0-beta.1

## 2.4.1-beta.0

### Patch Changes

- cbd5dcc: Fix root sharing delegations to infer the delegated service from action URNs instead of always minting KV resources. Long-lived SQL share links now sign `tinycloud.sql/*` capabilities under the SQL service path.
- Updated dependencies [cbd5dcc]
  - @tinycloud/node-sdk@2.4.1-beta.0

## 2.4.0

### Minor Changes

- 6b554d6: Add shared account APIs for applications and delegations, expose them from the node and web SDK clients, and add the `tc account` CLI command group.
- 75bebb1: Add account registry write-through indexing, account space registry APIs, and matching `tc account spaces` / `tc account index status` CLI commands.

  Manifest registration now records an indexed manifest hash and skips durable KV rewrites when the indexed record is current. Sign-in schedules best-effort background registry sync for application manifests and accessible spaces, while every discovered or hosted space is written through to the account registry index.

- eb44380: `ensureOwnedSpaceHosted` now consults the account spaces registry before hosting

  Previously `TinyCloudNode.ensureOwnedSpaceHosted(name)` always delegated to
  `hostOwnedSpace`, which unconditionally submits the host-SIWE delegation. Owners
  who already had the space hosted (e.g. a git-haiku owner re-running TinyCloud
  Secrets setup) were therefore prompted to "host" their `secrets` space on every
  run.

  `ensureOwnedSpaceHosted` now resolves the owned space id and first checks the
  account spaces registry: the fast SQLite index (`account.index.spaces.list()`)
  as a best-effort short-circuit, falling back to the canonical, recap-readable KV
  record `account/spaces/{space_id}` (`account.spaces.get`). If the space is
  already registered/hosted it returns the id WITHOUT submitting a host delegation
  (no redundant signature). Only when the space is absent — or the registry check
  fails in any way (e.g. a cold index reporting `no such table: spaces`) — does it
  fall through to `hostOwnedSpace`. After hosting it durably write-through
  registers the space so subsequent calls short-circuit on the registry.

  `hostOwnedSpace` (always-host) is unchanged for callers that explicitly want it.
  The KV path is used rather than `syncAccessible()` because a manifest/recap
  session can read `account/spaces/` under the recap but does not hold
  `tinycloud.space/list`.

- 27f97d8: Add a public `ensureOwnedSpaceHosted(name)` method to `TinyCloudNode` and `TinyCloudWeb` for hosting an owner's owned space (e.g. `"secrets"`) from a session created with a manifest / capabilityRequest.

  A full-authority sign-in auto-hosts the owner's `secrets` space, but a session created with a manifest / capabilityRequest does not. Such a session could hold valid `tinycloud.kv/*` capabilities for the owned `secrets` space yet still fail its first scoped `secrets.put(...)` with `404 Space not found`, because the space was never registered on the node. `ensureOwnedSpaceHosted(name)` resolves the name to the owner's owned-space URI and hosts it via the host-SIWE delegation flow (one signature, idempotent server-side), so subsequent scoped secret writes succeed.

- aa050d1: Resolve and rehydrate `tinycloudHosts` on restored sessions.

  A restored session never resolved its TinyCloud hosts: the restore path
  rehydrated the delegation/address/chainId but never set the hosts, and the
  hosts a session was created with weren't persisted. The first kv/secrets/
  space/encryption call on a restored session therefore threw "TinyCloud
  hosts have not been resolved. Call signIn() first." (notably when
  `signIn()` short-circuited to a restored session).

  Fix (three parts):
  - Persist the hosts: `PersistedSessionData` gains an optional
    `tinycloudHosts` field (back-compat — old persisted sessions still
    validate), and both sign-in save paths write the just-resolved hosts.
  - Rehydrate on restore: `TinyCloudNode.restoreSession` accepts the
    persisted `tinycloudHosts`, adopts them for the service context and the
    auth layer (`setRestoredTinyCloudSession`), and the web SDK threads the
    field through `restoreDataFromPersisted`.
  - Lazy fallback: sessions persisted before this field re-resolve their
    hosts lazily (registry → `node.tinycloud.xyz` fallback) on the first
    host-needing call, exactly like a fresh sign-in. Resolution failures
    surface rather than being masked.

  A restored session now targets the same node as the original sign-in, so
  apps no longer need to pass `tinycloudHosts` explicitly or call
  `clearPersistedSession()` before sign-in.

- 68b041b: Expose `sqlForSpace(spaceId)` and `kvForSpace(spaceId)` on `TinyCloudWeb`.

  These thin passthroughs forward to the underlying `TinyCloudNode.sqlForSpace`/`kvForSpace` (already used by the CLI), mirroring the existing `get sql()`/`get kv()` accessors. They let a browser/web-SDK app read or write a non-primary space — e.g. the pure-client viewer reading the artifact `feed` SQL and appending `interaction` rows under the owner's `applications` space.

### Patch Changes

- 0d397a8: Treat the account SQLite index as a materialized cache for user-facing account reads. Account application, space, and delegation list calls can now prefer the index while falling back to canonical account data when index tables are missing or empty, and account writes no longer fail when a best-effort index update fails.
- 895804a: Include `tinycloud.sql/ddl` in the implicit account registry index permission and legacy default SQL grant so account registry writes can create their SQLite tables and indexes on first use. SQL execute and batch calls now sign DDL statements with `tinycloud.sql/ddl`, and mixed batches sign with every required SQL action instead of collapsing to write-only.
- 6622043: Expose `account.index.ensure()` and `tc account index ensure` for lightweight account SQLite schema bootstrap, and start schema bootstrap with background account registry sync.
- bd8a60f: Remove the deprecated `SQLAction.DDL` export and the `tinycloud.sql/ddl` permission display path. SQL schema changes use `SQLAction.SCHEMA` and `tinycloud.sql/schema`.
- 7c5fe21: Automatically ensure owner-owned encryption networks exist during manifest-driven sign-in. When a requested `tinycloud.encryption/decrypt` permission targets the signed-in user's network ID, the SDK adds a separate scoped `tinycloud.encryption/network.create` sign-in grant and `signIn()` creates the network if the node reports it missing.
- da92ba7: Add a 30-day opt-out checkbox to the runtime permission request prompt so repeat permission escalations on the same page can skip the SDK explainer modal while still requiring the runtime permission grant.
- fa4a7c7: Add regression coverage for SQL migration batches that require both `tinycloud.sql/ddl` and `tinycloud.sql/write`, including the legacy-session runtime permission repair path used by TinyCloud Secrets.
- d4a0a69: Add a SQL migrations helper on database handles: `sql.db(name).migrations.apply({ namespace, migrations })`. The helper records applied migration ids in a TinyCloud-managed table, signs migration DDL/write/read actions through the SQL service, and returns whether migrations were applied or already current.

  The account registry index now uses the migrations helper for its schema setup, and SQL/DuckDB service errors sanitize non-JSON proxy HTML pages into concise retryable messages while preserving a bounded debug snippet in error metadata.

- a22a7f0: Rename the SDK-emitted SQL schema-change permission from `tinycloud.sql/ddl` to `tinycloud.sql/schema`, including manifest defaults and account-registry grants.

  TinyCloudWeb now treats a restored persisted session as stale when it does not cover the currently configured manifest permissions, then runs the normal manifest sign-in flow instead of letting apps request those manifest permissions separately after login.

- 42f1235: Add an opt-in TinyCloud debug logger controlled by `TinyCloud_debug`. The logger keeps a 1000-event in-memory ring buffer, writes structured events to `console.debug` when enabled, exposes browser console helpers for enabling, disabling, inspecting, and clearing logs, persists browser debug mode through `localStorage`, and captures service events plus `fetch`, `invoke`, and `invokeAny` timings.
- Updated dependencies [6b554d6]
- Updated dependencies [0d397a8]
- Updated dependencies [895804a]
- Updated dependencies [6622043]
- Updated dependencies [75bebb1]
- Updated dependencies [0e8ccc6]
- Updated dependencies [934534d]
- Updated dependencies [79dd26c]
- Updated dependencies [08e292d]
- Updated dependencies [7c5fe21]
- Updated dependencies [eb44380]
- Updated dependencies [7603d1f]
- Updated dependencies [27f97d8]
- Updated dependencies [aa050d1]
- Updated dependencies [8e8f7e8]
- Updated dependencies [fa4a7c7]
- Updated dependencies [d4a0a69]
- Updated dependencies [a22a7f0]
- Updated dependencies [42f1235]
- Updated dependencies [b6c3fd8]
  - @tinycloud/sdk-core@2.4.0
  - @tinycloud/node-sdk@2.4.0

## 2.4.0-beta.19

### Patch Changes

- 42f1235: Add an opt-in TinyCloud debug logger controlled by `TinyCloud_debug`. The logger keeps a 1000-event in-memory ring buffer, writes structured events to `console.debug` when enabled, exposes browser console helpers for enabling, disabling, inspecting, and clearing logs, persists browser debug mode through `localStorage`, and captures service events plus `fetch`, `invoke`, and `invokeAny` timings.
- Updated dependencies [42f1235]
  - @tinycloud/sdk-core@2.4.0-beta.19
  - @tinycloud/node-sdk@2.4.0-beta.19

## 2.4.0-beta.18

### Patch Changes

- Updated dependencies [08e292d]
  - @tinycloud/node-sdk@2.4.0-beta.18

## 2.4.0-beta.17

### Patch Changes

- 6622043: Expose `account.index.ensure()` and `tc account index ensure` for lightweight account SQLite schema bootstrap, and start schema bootstrap with background account registry sync.
- Updated dependencies [6622043]
  - @tinycloud/sdk-core@2.4.0-beta.17
  - @tinycloud/node-sdk@2.4.0-beta.17

## 2.4.0-beta.16

### Minor Changes

- eb44380: `ensureOwnedSpaceHosted` now consults the account spaces registry before hosting

  Previously `TinyCloudNode.ensureOwnedSpaceHosted(name)` always delegated to
  `hostOwnedSpace`, which unconditionally submits the host-SIWE delegation. Owners
  who already had the space hosted (e.g. a git-haiku owner re-running TinyCloud
  Secrets setup) were therefore prompted to "host" their `secrets` space on every
  run.

  `ensureOwnedSpaceHosted` now resolves the owned space id and first checks the
  account spaces registry: the fast SQLite index (`account.index.spaces.list()`)
  as a best-effort short-circuit, falling back to the canonical, recap-readable KV
  record `account/spaces/{space_id}` (`account.spaces.get`). If the space is
  already registered/hosted it returns the id WITHOUT submitting a host delegation
  (no redundant signature). Only when the space is absent — or the registry check
  fails in any way (e.g. a cold index reporting `no such table: spaces`) — does it
  fall through to `hostOwnedSpace`. After hosting it durably write-through
  registers the space so subsequent calls short-circuit on the registry.

  `hostOwnedSpace` (always-host) is unchanged for callers that explicitly want it.
  The KV path is used rather than `syncAccessible()` because a manifest/recap
  session can read `account/spaces/` under the recap but does not hold
  `tinycloud.space/list`.

### Patch Changes

- Updated dependencies [eb44380]
  - @tinycloud/sdk-core@2.4.0-beta.16
  - @tinycloud/node-sdk@2.4.0-beta.16

## 2.4.0-beta.15

### Patch Changes

- bd8a60f: Remove the deprecated `SQLAction.DDL` export and the `tinycloud.sql/ddl` permission display path. SQL schema changes use `SQLAction.SCHEMA` and `tinycloud.sql/schema`.
  - @tinycloud/sdk-core@2.4.0-beta.15
  - @tinycloud/node-sdk@2.4.0-beta.15

## 2.4.0-beta.14

### Patch Changes

- a22a7f0: Rename the SDK-emitted SQL schema-change permission from `tinycloud.sql/ddl` to `tinycloud.sql/schema`, including manifest defaults and account-registry grants.

  TinyCloudWeb now treats a restored persisted session as stale when it does not cover the currently configured manifest permissions, then runs the normal manifest sign-in flow instead of letting apps request those manifest permissions separately after login.

- Updated dependencies [a22a7f0]
  - @tinycloud/sdk-core@2.4.0-beta.14
  - @tinycloud/node-sdk@2.4.0-beta.14

## 2.4.0-beta.13

### Patch Changes

- Updated dependencies [7603d1f]
  - @tinycloud/sdk-core@2.4.0-beta.13
  - @tinycloud/node-sdk@2.4.0-beta.13

## 2.4.0-beta.12

### Patch Changes

- fa4a7c7: Add regression coverage for SQL migration batches that require both `tinycloud.sql/ddl` and `tinycloud.sql/write`, including the legacy-session runtime permission repair path used by TinyCloud Secrets.
- Updated dependencies [fa4a7c7]
  - @tinycloud/node-sdk@2.4.0-beta.12
  - @tinycloud/sdk-core@2.4.0-beta.12

## 2.4.0-beta.11

### Minor Changes

- aa050d1: Resolve and rehydrate `tinycloudHosts` on restored sessions.

  A restored session never resolved its TinyCloud hosts: the restore path
  rehydrated the delegation/address/chainId but never set the hosts, and the
  hosts a session was created with weren't persisted. The first kv/secrets/
  space/encryption call on a restored session therefore threw "TinyCloud
  hosts have not been resolved. Call signIn() first." (notably when
  `signIn()` short-circuited to a restored session).

  Fix (three parts):
  - Persist the hosts: `PersistedSessionData` gains an optional
    `tinycloudHosts` field (back-compat — old persisted sessions still
    validate), and both sign-in save paths write the just-resolved hosts.
  - Rehydrate on restore: `TinyCloudNode.restoreSession` accepts the
    persisted `tinycloudHosts`, adopts them for the service context and the
    auth layer (`setRestoredTinyCloudSession`), and the web SDK threads the
    field through `restoreDataFromPersisted`.
  - Lazy fallback: sessions persisted before this field re-resolve their
    hosts lazily (registry → `node.tinycloud.xyz` fallback) on the first
    host-needing call, exactly like a fresh sign-in. Resolution failures
    surface rather than being masked.

  A restored session now targets the same node as the original sign-in, so
  apps no longer need to pass `tinycloudHosts` explicitly or call
  `clearPersistedSession()` before sign-in.

### Patch Changes

- Updated dependencies [aa050d1]
  - @tinycloud/sdk-core@2.4.0-beta.11
  - @tinycloud/node-sdk@2.4.0-beta.11

## 2.4.0-beta.10

### Minor Changes

- 27f97d8: Add a public `ensureOwnedSpaceHosted(name)` method to `TinyCloudNode` and `TinyCloudWeb` for hosting an owner's owned space (e.g. `"secrets"`) from a session created with a manifest / capabilityRequest.

  A full-authority sign-in auto-hosts the owner's `secrets` space, but a session created with a manifest / capabilityRequest does not. Such a session could hold valid `tinycloud.kv/*` capabilities for the owned `secrets` space yet still fail its first scoped `secrets.put(...)` with `404 Space not found`, because the space was never registered on the node. `ensureOwnedSpaceHosted(name)` resolves the name to the owner's owned-space URI and hosts it via the host-SIWE delegation flow (one signature, idempotent server-side), so subsequent scoped secret writes succeed.

### Patch Changes

- d4a0a69: Add a SQL migrations helper on database handles: `sql.db(name).migrations.apply({ namespace, migrations })`. The helper records applied migration ids in a TinyCloud-managed table, signs migration DDL/write/read actions through the SQL service, and returns whether migrations were applied or already current.

  The account registry index now uses the migrations helper for its schema setup, and SQL/DuckDB service errors sanitize non-JSON proxy HTML pages into concise retryable messages while preserving a bounded debug snippet in error metadata.

- Updated dependencies [27f97d8]
- Updated dependencies [d4a0a69]
  - @tinycloud/sdk-core@2.4.0-beta.10
  - @tinycloud/node-sdk@2.4.0-beta.10

## 2.4.0-beta.9

### Patch Changes

- 0d397a8: Treat the account SQLite index as a materialized cache for user-facing account reads. Account application, space, and delegation list calls can now prefer the index while falling back to canonical account data when index tables are missing or empty, and account writes no longer fail when a best-effort index update fails.
- Updated dependencies [0d397a8]
  - @tinycloud/sdk-core@2.4.0-beta.9
  - @tinycloud/node-sdk@2.4.0-beta.9

## 2.4.0-beta.8

### Patch Changes

- 895804a: Include `tinycloud.sql/ddl` in the implicit account registry index permission and legacy default SQL grant so account registry writes can create their SQLite tables and indexes on first use. SQL execute and batch calls now sign DDL statements with `tinycloud.sql/ddl`, and mixed batches sign with every required SQL action instead of collapsing to write-only.
- Updated dependencies [895804a]
  - @tinycloud/sdk-core@2.4.0-beta.8
  - @tinycloud/node-sdk@2.4.0-beta.8

## 2.4.0-beta.7

### Minor Changes

- 75bebb1: Add account registry write-through indexing, account space registry APIs, and matching `tc account spaces` / `tc account index status` CLI commands.

  Manifest registration now records an indexed manifest hash and skips durable KV rewrites when the indexed record is current. Sign-in schedules best-effort background registry sync for application manifests and accessible spaces, while every discovered or hosted space is written through to the account registry index.

### Patch Changes

- Updated dependencies [75bebb1]
  - @tinycloud/sdk-core@2.4.0-beta.7
  - @tinycloud/node-sdk@2.4.0-beta.7

## 2.4.0-beta.6

### Minor Changes

- 6b554d6: Add shared account APIs for applications and delegations, expose them from the node and web SDK clients, and add the `tc account` CLI command group.

### Patch Changes

- Updated dependencies [6b554d6]
  - @tinycloud/sdk-core@2.4.0-beta.6
  - @tinycloud/node-sdk@2.4.0-beta.6

## 2.4.0-beta.5

### Patch Changes

- 7c5fe21: Automatically ensure owner-owned encryption networks exist during manifest-driven sign-in. When a requested `tinycloud.encryption/decrypt` permission targets the signed-in user's network ID, the SDK adds a separate scoped `tinycloud.encryption/network.create` sign-in grant and `signIn()` creates the network if the node reports it missing.
- Updated dependencies [7c5fe21]
  - @tinycloud/node-sdk@2.4.0-beta.5

## 2.4.0-beta.4

### Patch Changes

- da92ba7: Add a 30-day opt-out checkbox to the runtime permission request prompt so repeat permission escalations on the same page can skip the SDK explainer modal while still requiring the runtime permission grant.

## 2.4.0-beta.3

### Patch Changes

- Updated dependencies [8e8f7e8]
  - @tinycloud/node-sdk@2.4.0-beta.3

## 2.4.0-beta.2

### Minor Changes

- 68b041b: Expose `sqlForSpace(spaceId)` and `kvForSpace(spaceId)` on `TinyCloudWeb`.

  These thin passthroughs forward to the underlying `TinyCloudNode.sqlForSpace`/`kvForSpace` (already used by the CLI), mirroring the existing `get sql()`/`get kv()` accessors. They let a browser/web-SDK app read or write a non-primary space — e.g. the pure-client viewer reading the artifact `feed` SQL and appending `interaction` rows under the owner's `applications` space.

### Patch Changes

- Updated dependencies [934534d]
  - @tinycloud/node-sdk@2.4.0-beta.2
  - @tinycloud/sdk-core@2.4.0-beta.2

## 2.4.0-beta.1

### Patch Changes

- Updated dependencies [0e8ccc6]
  - @tinycloud/node-sdk@2.4.0-beta.1
  - @tinycloud/sdk-core@2.4.0-beta.1

## 2.3.1-beta.0

### Patch Changes

- Updated dependencies [b6c3fd8]
  - @tinycloud/node-sdk@2.3.1-beta.0

## 2.3.0

### Patch Changes

- 90bdc18: Add canonical encryption network ID helpers so apps can compare network-scoped capabilities across equivalent owner DID address casing.
- f11e468: Add default-off telemetry configuration and named span timing events for SDK operations.
- Updated dependencies [9ee7404]
- Updated dependencies [a92819d]
- Updated dependencies [90bdc18]
- Updated dependencies [9550c18]
- Updated dependencies [f615a19]
- Updated dependencies [ddab8fa]
- Updated dependencies [fb96a1e]
- Updated dependencies [d606baf]
- Updated dependencies [c7676d6]
- Updated dependencies [f11e468]
  - @tinycloud/node-sdk@2.3.0
  - @tinycloud/web-sdk-wasm@1.7.4
  - @tinycloud/sdk-core@2.3.0

## 2.3.0-beta.8

### Patch Changes

- f11e468: Add default-off telemetry configuration and named span timing events for SDK operations.
- Updated dependencies [ddab8fa]
- Updated dependencies [f11e468]
  - @tinycloud/node-sdk@2.3.0-beta.8
  - @tinycloud/sdk-core@2.3.0-beta.8

## 2.3.0-beta.7

### Patch Changes

- @tinycloud/sdk-core@2.3.0-beta.7
- @tinycloud/node-sdk@2.3.0-beta.7

## 2.3.0-beta.6

### Patch Changes

- Updated dependencies [c7676d6]
  - @tinycloud/sdk-core@2.3.0-beta.6
  - @tinycloud/node-sdk@2.3.0-beta.6

## 2.3.0-beta.5

### Patch Changes

- Updated dependencies [d606baf]
  - @tinycloud/node-sdk@2.3.0-beta.5
  - @tinycloud/web-sdk-wasm@1.7.4-beta.1
  - @tinycloud/sdk-core@2.3.0-beta.5

## 2.3.0-beta.4

### Patch Changes

- 90bdc18: Add canonical encryption network ID helpers so apps can compare network-scoped capabilities across equivalent owner DID address casing.
- Updated dependencies [90bdc18]
  - @tinycloud/sdk-core@2.3.0-beta.4
  - @tinycloud/node-sdk@2.3.0-beta.4

## 2.3.0-beta.3

### Patch Changes

- Updated dependencies [a92819d]
  - @tinycloud/sdk-core@2.3.0-beta.3
  - @tinycloud/node-sdk@2.3.0-beta.3

## 2.3.0-beta.2

### Patch Changes

- Updated dependencies [fb96a1e]
  - @tinycloud/node-sdk@2.3.0-beta.2
  - @tinycloud/sdk-core@2.3.0-beta.2

## 2.2.1-beta.1

### Patch Changes

- Updated dependencies [9550c18]
  - @tinycloud/node-sdk@2.2.1-beta.1

## 2.2.1-beta.0

### Patch Changes

- Updated dependencies [9ee7404]
- Updated dependencies [f615a19]
  - @tinycloud/node-sdk@2.2.1-beta.0
  - @tinycloud/web-sdk-wasm@1.7.4-beta.0
  - @tinycloud/sdk-core@2.2.1-beta.0

## 2.2.0

### Minor Changes

- 0401ff8: Add default TinyCloud host discovery and run it from sign-in when no explicit host is configured.
- 6561589: Add manifest v1 composition helpers, per-space capability requests, materialized manifest delegations, and the default account-space application registry grant.
- 8367cef: Store approved runtime permissions as narrow portable delegations and route matching invocations through them instead of expanding the app manifest and re-signing the whole session. `delegateTo()` can now derive from an installed runtime delegation, web permission requests return any created runtime delegations, and the secrets wrapper can use the SDK's connected signer when unlocking the backing vault.
- 35212bb: Add canonical scoped secret support. Manifest `secrets` entries now accept object specs with `scope` and optional `name`, and `tc.secrets` supports scoped `get`, `put`, `delete`, and `list` calls using the canonical `secrets/scoped/<scope>/<NAME>` vault layout.
- 46f126a: Add manifest `secrets` declarations and SDK helpers backed by the secrets space vault, including read-default permissions and write/delete escalation.
- 51b6f51: TC-1365: add browser session persistence/restoration for `TinyCloudWeb`.

  The web SDK now uses `BrowserSessionStorage` by default, validates persisted
  session data before writing it, reports restore status, rejects expired or
  corrupt stored sessions, and attempts to restore a valid session in
  `signIn()` before falling back to wallet login.

- 78ef7eb: Add `tinycloud.vault` as an SDK permission shorthand that expands to the backing KV permissions used by encrypted vault operations, including runtime permission escalation.

### Patch Changes

- 9ab4644: Check whether the manifest account registry space already exists before hosting it during sign-in, avoiding repeated account-space host prompts.
- b9a24b5: Add implicit space-level `tinycloud.capabilities/read` grants for every space touched by a manifest request.
- Updated dependencies [9ab4644]
- Updated dependencies [9ff4b34]
- Updated dependencies [0401ff8]
- Updated dependencies [04a0d5c]
- Updated dependencies [0e049d7]
- Updated dependencies [9dc2e8c]
- Updated dependencies [9ff4b34]
- Updated dependencies [2305a65]
- Updated dependencies [9ff4b34]
- Updated dependencies [b9a24b5]
- Updated dependencies [de4d662]
- Updated dependencies [6561589]
- Updated dependencies [010ee0f]
- Updated dependencies [8367cef]
- Updated dependencies [35212bb]
- Updated dependencies [46f126a]
- Updated dependencies [f43143d]
- Updated dependencies [78ef7eb]
  - @tinycloud/node-sdk@2.2.0
  - @tinycloud/sdk-core@2.2.0
  - @tinycloud/web-sdk-wasm@1.7.3

## 2.2.0-beta.13

### Patch Changes

- @tinycloud/sdk-core@2.2.0-beta.13
- @tinycloud/node-sdk@2.2.0-beta.13

## 2.2.0-beta.12

### Minor Changes

- 51b6f51: TC-1365: add browser session persistence/restoration for `TinyCloudWeb`.

  The web SDK now uses `BrowserSessionStorage` by default, validates persisted
  session data before writing it, reports restore status, rejects expired or
  corrupt stored sessions, and attempts to restore a valid session in
  `signIn()` before falling back to wallet login.

### Patch Changes

- Updated dependencies [0e049d7]
- Updated dependencies [010ee0f]
- Updated dependencies [f43143d]
  - @tinycloud/web-sdk-wasm@1.7.3-beta.2
  - @tinycloud/node-sdk@2.2.0-beta.12
  - @tinycloud/sdk-core@2.2.0-beta.12

## 2.2.0-beta.11

### Patch Changes

- Updated dependencies [9ff4b34]
- Updated dependencies [9ff4b34]
- Updated dependencies [9ff4b34]
  - @tinycloud/node-sdk@2.2.0-beta.11
  - @tinycloud/sdk-core@2.2.0-beta.11

## 2.2.0-beta.10

### Minor Changes

- 35212bb: Add canonical scoped secret support. Manifest `secrets` entries now accept object specs with `scope` and optional `name`, and `tc.secrets` supports scoped `get`, `put`, `delete`, and `list` calls using the canonical `secrets/scoped/<scope>/<NAME>` vault layout.

### Patch Changes

- Updated dependencies [35212bb]
  - @tinycloud/sdk-core@2.2.0-beta.10
  - @tinycloud/node-sdk@2.2.0-beta.10

## 2.2.0-beta.9

### Minor Changes

- 78ef7eb: Add `tinycloud.vault` as an SDK permission shorthand that expands to the backing KV permissions used by encrypted vault operations, including runtime permission escalation.

### Patch Changes

- Updated dependencies [78ef7eb]
  - @tinycloud/sdk-core@2.2.0-beta.9
  - @tinycloud/node-sdk@2.2.0-beta.9

## 2.2.0-beta.8

### Minor Changes

- 8367cef: Store approved runtime permissions as narrow portable delegations and route matching invocations through them instead of expanding the app manifest and re-signing the whole session. `delegateTo()` can now derive from an installed runtime delegation, web permission requests return any created runtime delegations, and the secrets wrapper can use the SDK's connected signer when unlocking the backing vault.

### Patch Changes

- Updated dependencies [8367cef]
  - @tinycloud/node-sdk@2.2.0-beta.8

## 2.2.0-beta.7

### Minor Changes

- 46f126a: Add manifest `secrets` declarations and SDK helpers backed by the secrets space vault, including read-default permissions and write/delete escalation.

### Patch Changes

- Updated dependencies [46f126a]
  - @tinycloud/sdk-core@2.2.0-beta.7
  - @tinycloud/node-sdk@2.2.0-beta.7

## 2.2.0-beta.6

### Patch Changes

- b9a24b5: Add implicit space-level `tinycloud.capabilities/read` grants for every space touched by a manifest request.
- Updated dependencies [b9a24b5]
  - @tinycloud/sdk-core@2.2.0-beta.6
  - @tinycloud/node-sdk@2.2.0-beta.6

## 2.2.0-beta.5

### Patch Changes

- 9ab4644: Check whether the manifest account registry space already exists before hosting it during sign-in, avoiding repeated account-space host prompts.
- Updated dependencies [9ab4644]
- Updated dependencies [9dc2e8c]
  - @tinycloud/node-sdk@2.2.0-beta.5
  - @tinycloud/web-sdk-wasm@1.7.3-beta.1

## 2.2.0-beta.4

### Minor Changes

- 0401ff8: Add default TinyCloud host discovery and run it from sign-in when no explicit host is configured.

### Patch Changes

- Updated dependencies [0401ff8]
  - @tinycloud/sdk-core@2.2.0-beta.4
  - @tinycloud/node-sdk@2.2.0-beta.4

## 2.2.0-beta.3

### Patch Changes

- Updated dependencies [2305a65]
  - @tinycloud/sdk-core@2.2.0-beta.3
  - @tinycloud/node-sdk@2.2.0-beta.3

## 2.2.0-beta.2

### Patch Changes

- Updated dependencies [04a0d5c]
  - @tinycloud/node-sdk@2.2.0-beta.2

## 2.2.0-beta.1

### Patch Changes

- Updated dependencies [de4d662]
  - @tinycloud/sdk-core@2.2.0-beta.1
  - @tinycloud/node-sdk@2.2.0-beta.1

## 2.2.0-beta.0

### Minor Changes

- 6561589: Add manifest v1 composition helpers, per-space capability requests, materialized manifest delegations, and the default account-space application registry grant.

### Patch Changes

- Updated dependencies [6561589]
  - @tinycloud/sdk-core@2.2.0-beta.0
  - @tinycloud/node-sdk@2.2.0-beta.0
  - @tinycloud/web-sdk-wasm@1.7.3-beta.0

## 2.1.0

### Minor Changes

- 8abfb4e: Bump past stale `2.1.0-beta.0` / `1.7.2-beta.0` ghost versions to publish PR #184's capability-chain delegation code.

  The earlier `2.1.0-beta.0` (TS SDKs) and `1.7.2-beta.0` (WASM) tarballs on npm predate PR #184 and are missing `resolveManifest`, `isCapabilitySubset`, manifest types, and the `parseRecapFromSiwe` re-export. This empty changeset forces `changeset version` to land on the next beta counter so the Beta Release workflow actually publishes the post-#184 code.

  All four TS packages in the linked group are named explicitly so `@tinycloud/sdk-services` advances too (naming only `@tinycloud/sdk-core` left it pinned at the ghost `2.1.0-beta.0`). Both WASM wrappers take a patch bump so the TS SDKs don't pin a stale `@tinycloud/*-sdk-wasm@1.7.2-beta.0`.

- 9dad135: Wire manifest-driven `signIn` and multi-resource `delegateTo` end-to-end (closes the two gaps in `2.1.0-beta.1`).

  `signIn` now reads `config.manifest` and resolves it (via `resolveManifest` + the new `manifestAbilitiesUnion`) into the WASM `abilities` map used by `prepareSession`. The resulting SIWE recap covers the union of the app's own permissions AND every manifest-declared delegation's permissions, so the session key acquires coverage for both runtime use and downstream sub-delegations in one wallet prompt. Apps that don't pass a manifest fall back to `defaultActions` (legacy behaviour, no change).

  `delegateTo(did, permissions)` no longer rejects multi-entry input. The SDK now folds every `(service, path, actions)` entry into a single multi-resource abilities map and calls the WASM `createDelegation` once — producing ONE signed UCAN whose `attenuation` carries every grant. The returned `PortableDelegation` has the new optional `resources?: DelegatedResource[]` field listing the full breakdown; the legacy flat `path` + `actions` fields mirror the first (sorted) resource for back-compat.

  Listen-style apps that needed to delegate KV + SQL on the same prefix to a backend can now do so in a single `tcw.delegateTo(backendDID, [...])` call with no wallet prompt.

  **Breaking changes** — pre-2.1.0-beta.2 callers will need to update:
  - `@tinycloud/sdk-core`: `CreateDelegationWasmParams` swaps `path: string; actions: string[]` for `abilities: Record<string, Record<string, string[]>>`. `CreateDelegationWasmResult` swaps the flat `path` + `actions` for `resources: DelegatedResource[]`. New exports: `DelegatedResource`, `AbilitiesMap`, `manifestAbilitiesUnion`, `resourceCapabilitiesToAbilitiesMap`.
  - `@tinycloud/node-sdk`: `TinyCloudNodeConfig` gains an optional `manifest?: Manifest` field. `TinyCloudNode` gains `setManifest(manifest)` and `manifest` getter passthroughs to the underlying auth handler. `delegateTo` no longer throws on multi-entry input — apps that relied on that behaviour for validation must add their own length check. `PortableDelegation` gains an optional `resources?: DelegatedResource[]` field.
  - `@tinycloud/web-sdk`: `TinyCloudWeb.setManifest()` now forwards the new manifest into the underlying `TinyCloudNode` so the next `signIn()` picks it up. `BrowserWasmBindings.createDelegation` signature aligned with the new WASM ABI.
  - `@tinycloud/node-sdk-wasm` / `@tinycloud/web-sdk-wasm`: the `createDelegation` WASM export takes `abilities: object` (multi-resource map) instead of `path: string, actions: string[]`. The Rust rev in `packages/sdk-rs/Cargo.toml` is bumped to the merge commit of the `feat/create-delegation-multi-resource` PR in `tinycloud-node`.

- 61c031d: Add write-hooks support across the JS SDK surface for SDK services, core, Node, and web packages.

### Patch Changes

- 303a8eb: Add an optional per-call `nonce` override to `signIn()` while preserving constructor-level `siweConfig.nonce` support.
- b88728a: fix(sdk-core): normalize space URI in recap parse for derivability check

  The Rust WASM `parseRecapFromSiwe` returns `space` as the full recap target
  URI (`tinycloud:pkh:eip155:{chainId}:{address}:{name}`), while manifest
  permissions and backend-advertised permissions use the short `{name}` form
  (e.g. `"default"`). `isCapabilitySubset` was doing strict string comparison
  on `space`, so mixing the two forms always failed — `delegateTo` would throw
  `PermissionNotInManifestError` even when the session recap covered every
  requested capability.

  This broke end-to-end manifest-driven sign-in in the listen app, where the
  session SIWE was signed correctly with the union of all manifest abilities
  but `delegateTo(backendDID, info.permissions)` still failed on the subset
  check because `"tinycloud:pkh:eip155:1:0xd559...:default"` and `"default"`
  didn't match as strings.

  Fix: add a `normalizeSpace` helper that extracts the trailing name segment
  from a `tinycloud:` URI. Apply it in `parseRecapCapabilities` (so the output
  is always in short-name form) and defensively in `isCapabilitySubset` on
  both sides (so callers passing either form work transparently).

- c586568: fix(node-sdk): activate WASM-path delegations with the host so downstream consumers can reference the parent CID

  `createDelegationViaWasmPath` (the session-key UCAN fast path used by
  `tcw.delegateTo` when the requested capabilities are derivable from the
  current session) was building the UCAN client-side and returning it
  directly without posting it to the host. This meant the host's delegation
  store never saw the UCAN.

  When a downstream consumer (e.g. a backend calling `node.useDelegation`)
  tried to reference the UCAN's CID as the parent of its own invoker SIWE,
  the host's chain-validation step failed with "Cannot find parent
  delegation" — the host looks up parents by CID in its local database,
  and the client-side-only UCAN was never stored.

  Fix: after computing the UCAN in `createDelegationViaWasmPath`, call
  `activateSessionWithHost` to POST the delegation header to `/delegate`
  before returning the `PortableDelegation`. This mirrors the legacy
  `createDelegationWalletPath` which has done the same for wallet-signed
  SIWE delegations since day one.

- 4fac901: Publish the UCAN delegation header fix from PR #192.

  `createDelegationViaWasmPath` now activates session-key UCAN delegations with
  the raw serialized JWT in the `Authorization` header instead of prefixing it
  with `Bearer `. The TinyCloud host decodes this header directly as a UCAN JWT;
  the prefixed value causes host activation to fail with 401 during
  manifest-driven `delegateTo` flows such as TinyBoilerplate/OpenKey sign-in.

- fb1d3fd: Trigger republish after CI auth fix — nonce passthrough fix shipped in prior beta was not published to npm due to broken publish step.
- Updated dependencies [303a8eb]
- Updated dependencies [8abfb4e]
- Updated dependencies [b55ffbd]
- Updated dependencies [b88728a]
- Updated dependencies [c586568]
- Updated dependencies [9dad135]
- Updated dependencies [4fac901]
- Updated dependencies [9a9fae1]
- Updated dependencies [fb1d3fd]
- Updated dependencies [61c031d]
  - @tinycloud/sdk-core@2.1.0
  - @tinycloud/node-sdk@2.1.0
  - @tinycloud/web-sdk-wasm@1.7.2

## 2.1.0-beta.6

### Patch Changes

- 4fac901: Publish the UCAN delegation header fix from PR #192.

  `createDelegationViaWasmPath` now activates session-key UCAN delegations with
  the raw serialized JWT in the `Authorization` header instead of prefixing it
  with `Bearer `. The TinyCloud host decodes this header directly as a UCAN JWT;
  the prefixed value causes host activation to fail with 401 during
  manifest-driven `delegateTo` flows such as TinyBoilerplate/OpenKey sign-in.

- Updated dependencies [4fac901]
  - @tinycloud/node-sdk@2.1.0-beta.6

## 2.1.0-beta.5

### Patch Changes

- 303a8eb: Add an optional per-call `nonce` override to `signIn()` while preserving constructor-level `siweConfig.nonce` support.
- Updated dependencies [303a8eb]
  - @tinycloud/sdk-core@2.1.0-beta.5
  - @tinycloud/node-sdk@2.1.0-beta.5

## 2.1.0-beta.4

### Patch Changes

- c586568: fix(node-sdk): activate WASM-path delegations with the host so downstream consumers can reference the parent CID

  `createDelegationViaWasmPath` (the session-key UCAN fast path used by
  `tcw.delegateTo` when the requested capabilities are derivable from the
  current session) was building the UCAN client-side and returning it
  directly without posting it to the host. This meant the host's delegation
  store never saw the UCAN.

  When a downstream consumer (e.g. a backend calling `node.useDelegation`)
  tried to reference the UCAN's CID as the parent of its own invoker SIWE,
  the host's chain-validation step failed with "Cannot find parent
  delegation" — the host looks up parents by CID in its local database,
  and the client-side-only UCAN was never stored.

  Fix: after computing the UCAN in `createDelegationViaWasmPath`, call
  `activateSessionWithHost` to POST the delegation header to `/delegate`
  before returning the `PortableDelegation`. This mirrors the legacy
  `createDelegationWalletPath` which has done the same for wallet-signed
  SIWE delegations since day one.

- Updated dependencies [c586568]
  - @tinycloud/sdk-core@2.1.0-beta.4
  - @tinycloud/node-sdk@2.1.0-beta.4

## 2.1.0-beta.3

### Patch Changes

- b88728a: fix(sdk-core): normalize space URI in recap parse for derivability check

  The Rust WASM `parseRecapFromSiwe` returns `space` as the full recap target
  URI (`tinycloud:pkh:eip155:{chainId}:{address}:{name}`), while manifest
  permissions and backend-advertised permissions use the short `{name}` form
  (e.g. `"default"`). `isCapabilitySubset` was doing strict string comparison
  on `space`, so mixing the two forms always failed — `delegateTo` would throw
  `PermissionNotInManifestError` even when the session recap covered every
  requested capability.

  This broke end-to-end manifest-driven sign-in in the listen app, where the
  session SIWE was signed correctly with the union of all manifest abilities
  but `delegateTo(backendDID, info.permissions)` still failed on the subset
  check because `"tinycloud:pkh:eip155:1:0xd559...:default"` and `"default"`
  didn't match as strings.

  Fix: add a `normalizeSpace` helper that extracts the trailing name segment
  from a `tinycloud:` URI. Apply it in `parseRecapCapabilities` (so the output
  is always in short-name form) and defensively in `isCapabilitySubset` on
  both sides (so callers passing either form work transparently).

- Updated dependencies [b88728a]
  - @tinycloud/sdk-core@2.1.0-beta.3
  - @tinycloud/node-sdk@2.1.0-beta.3

## 2.1.0-beta.2

### Minor Changes

- 9dad135: Wire manifest-driven `signIn` and multi-resource `delegateTo` end-to-end (closes the two gaps in `2.1.0-beta.1`).

  `signIn` now reads `config.manifest` and resolves it (via `resolveManifest` + the new `manifestAbilitiesUnion`) into the WASM `abilities` map used by `prepareSession`. The resulting SIWE recap covers the union of the app's own permissions AND every manifest-declared delegation's permissions, so the session key acquires coverage for both runtime use and downstream sub-delegations in one wallet prompt. Apps that don't pass a manifest fall back to `defaultActions` (legacy behaviour, no change).

  `delegateTo(did, permissions)` no longer rejects multi-entry input. The SDK now folds every `(service, path, actions)` entry into a single multi-resource abilities map and calls the WASM `createDelegation` once — producing ONE signed UCAN whose `attenuation` carries every grant. The returned `PortableDelegation` has the new optional `resources?: DelegatedResource[]` field listing the full breakdown; the legacy flat `path` + `actions` fields mirror the first (sorted) resource for back-compat.

  Listen-style apps that needed to delegate KV + SQL on the same prefix to a backend can now do so in a single `tcw.delegateTo(backendDID, [...])` call with no wallet prompt.

  **Breaking changes** — pre-2.1.0-beta.2 callers will need to update:
  - `@tinycloud/sdk-core`: `CreateDelegationWasmParams` swaps `path: string; actions: string[]` for `abilities: Record<string, Record<string, string[]>>`. `CreateDelegationWasmResult` swaps the flat `path` + `actions` for `resources: DelegatedResource[]`. New exports: `DelegatedResource`, `AbilitiesMap`, `manifestAbilitiesUnion`, `resourceCapabilitiesToAbilitiesMap`.
  - `@tinycloud/node-sdk`: `TinyCloudNodeConfig` gains an optional `manifest?: Manifest` field. `TinyCloudNode` gains `setManifest(manifest)` and `manifest` getter passthroughs to the underlying auth handler. `delegateTo` no longer throws on multi-entry input — apps that relied on that behaviour for validation must add their own length check. `PortableDelegation` gains an optional `resources?: DelegatedResource[]` field.
  - `@tinycloud/web-sdk`: `TinyCloudWeb.setManifest()` now forwards the new manifest into the underlying `TinyCloudNode` so the next `signIn()` picks it up. `BrowserWasmBindings.createDelegation` signature aligned with the new WASM ABI.
  - `@tinycloud/node-sdk-wasm` / `@tinycloud/web-sdk-wasm`: the `createDelegation` WASM export takes `abilities: object` (multi-resource map) instead of `path: string, actions: string[]`. The Rust rev in `packages/sdk-rs/Cargo.toml` is bumped to the merge commit of the `feat/create-delegation-multi-resource` PR in `tinycloud-node`.

### Patch Changes

- Updated dependencies [9dad135]
  - @tinycloud/sdk-core@2.1.0-beta.2
  - @tinycloud/node-sdk@2.1.0-beta.2
  - @tinycloud/web-sdk-wasm@1.7.2-beta.2

## 2.1.0-beta.1

### Minor Changes

- 8abfb4e: Bump past stale `2.1.0-beta.0` / `1.7.2-beta.0` ghost versions to publish PR #184's capability-chain delegation code.

  The earlier `2.1.0-beta.0` (TS SDKs) and `1.7.2-beta.0` (WASM) tarballs on npm predate PR #184 and are missing `resolveManifest`, `isCapabilitySubset`, manifest types, and the `parseRecapFromSiwe` re-export. This empty changeset forces `changeset version` to land on the next beta counter so the Beta Release workflow actually publishes the post-#184 code.

  All four TS packages in the linked group are named explicitly so `@tinycloud/sdk-services` advances too (naming only `@tinycloud/sdk-core` left it pinned at the ghost `2.1.0-beta.0`). Both WASM wrappers take a patch bump so the TS SDKs don't pin a stale `@tinycloud/*-sdk-wasm@1.7.2-beta.0`.

### Patch Changes

- Updated dependencies [8abfb4e]
  - @tinycloud/sdk-core@2.1.0-beta.1
  - @tinycloud/node-sdk@2.1.0-beta.1
  - @tinycloud/web-sdk-wasm@1.7.2-beta.1

## 2.1.0-beta.0

### Minor Changes

- 61c031d: Add write-hooks support across the JS SDK surface for SDK services, core, Node, and web packages.

### Patch Changes

- Updated dependencies [b55ffbd]
- Updated dependencies [9a9fae1]
- Updated dependencies [61c031d]
  - @tinycloud/sdk-core@2.1.0-beta.0
  - @tinycloud/web-sdk-wasm@1.7.2-beta.0
  - @tinycloud/node-sdk@2.1.0-beta.0

## 2.0.4-beta.0

### Patch Changes

- fb1d3fd: Trigger republish after CI auth fix — nonce passthrough fix shipped in prior beta was not published to npm due to broken publish step.
- Updated dependencies [fb1d3fd]
  - @tinycloud/sdk-core@2.0.4-beta.0
  - @tinycloud/node-sdk@2.0.4-beta.0

## 2.0.3

### Patch Changes

- c2f2d54: Upgrade siwe from v2 to v3 (rewritten ABNF parser, removed deprecated validate method)
- e7e6ee7: Fix SIWE domain to default to app.tinycloud.xyz instead of TinyCloud node URL
- 9e05e08: Move webpack polyfill packages from dependencies to devDependencies to reduce install size for consumers
- 1379b11: Preserve `siweConfig` when upgrading from session-only mode via `connectWallet()` or `connectSigner()`
- e422647: Add top-level `nonce` field to `ClientConfig` / `TinyCloudNodeConfig` and ship the WASM rev bump carrying the SIWE nonce passthrough fix from tinycloud-node.
  - **WASM rev bump (previously merged without a changeset)**: `@tinycloud/sdk-rs` now tracks a tinycloud-node revision that accepts `nonce` in `SessionConfig`. Before this rev, `siweConfig.nonce` was forwarded by the TypeScript layer but silently dropped inside the Rust WASM layer. Single-signature auth flows that rely on server-provided nonces (e.g. billing sidecars) now work end-to-end.
  - **New top-level `nonce` field**: Callers can now pass `nonce` directly on `ClientConfig` / `TinyCloudNodeConfig` instead of nesting it under `siweConfig`. Precedence is `siweConfig.nonce` > top-level `nonce` > random (generated by the WASM layer), so `siweConfig.nonce` still wins when both are set. Omitting both preserves existing behavior.

- Updated dependencies [c2f2d54]
- Updated dependencies [e7e6ee7]
- Updated dependencies [1379b11]
- Updated dependencies [e422647]
  - @tinycloud/sdk-core@2.0.3
  - @tinycloud/node-sdk@2.0.3
  - @tinycloud/web-sdk-wasm@1.7.1

## 2.0.3-beta.3

### Patch Changes

- 1379b11: Preserve `siweConfig` when upgrading from session-only mode via `connectWallet()` or `connectSigner()`
- e422647: Add top-level `nonce` field to `ClientConfig` / `TinyCloudNodeConfig` and ship the WASM rev bump carrying the SIWE nonce passthrough fix from tinycloud-node.
  - **WASM rev bump (previously merged without a changeset)**: `@tinycloud/sdk-rs` now tracks a tinycloud-node revision that accepts `nonce` in `SessionConfig`. Before this rev, `siweConfig.nonce` was forwarded by the TypeScript layer but silently dropped inside the Rust WASM layer. Single-signature auth flows that rely on server-provided nonces (e.g. billing sidecars) now work end-to-end.
  - **New top-level `nonce` field**: Callers can now pass `nonce` directly on `ClientConfig` / `TinyCloudNodeConfig` instead of nesting it under `siweConfig`. Precedence is `siweConfig.nonce` > top-level `nonce` > random (generated by the WASM layer), so `siweConfig.nonce` still wins when both are set. Omitting both preserves existing behavior.

- Updated dependencies [1379b11]
- Updated dependencies [e422647]
  - @tinycloud/node-sdk@2.0.3-beta.3
  - @tinycloud/sdk-core@2.0.3-beta.3

## 2.0.3-beta.2

### Patch Changes

- c2f2d54: Upgrade siwe from v2 to v3 (rewritten ABNF parser, removed deprecated validate method)
- Updated dependencies [c2f2d54]
  - @tinycloud/sdk-core@2.0.3-beta.2
  - @tinycloud/node-sdk@2.0.3-beta.2

## 2.0.3-beta.1

### Patch Changes

- 9e05e08: Move webpack polyfill packages from dependencies to devDependencies to reduce install size for consumers

## 2.0.3-beta.0

### Patch Changes

- e7e6ee7: Fix SIWE domain to default to app.tinycloud.xyz instead of TinyCloud node URL
- Updated dependencies [e7e6ee7]
  - @tinycloud/node-sdk@2.0.3-beta.0

## 2.0.2

### Patch Changes

- 3401b3c: Fix siweConfig.nonce passthrough to SIWE message generation

  The nonce field from siweConfig was accepted in the configuration but never
  forwarded to the WASM prepareSession() call, causing server-provided nonces
  to be silently ignored. This broke single-signature auth flows where an
  external service (e.g. billing sidecar) provides a nonce for verification.

- Updated dependencies [7bb188f]
- Updated dependencies [3401b3c]
  - @tinycloud/sdk-core@2.0.2
  - @tinycloud/node-sdk@2.0.2

## 2.0.1

### Patch Changes

- @tinycloud/sdk-core@2.0.1
- @tinycloud/node-sdk@2.0.1

## 2.0.0

### Major Changes

- 6eebc29: Unify web-sdk and node-sdk: TinyCloudWeb is now a thin wrapper around TinyCloudNode.

  Breaking changes (web-sdk):
  - `@tinycloud/web-core` package deleted — import types from `@tinycloud/sdk-core` or `@tinycloud/web-sdk`
  - `WebUserAuthorization` class removed — use `tcw.session()`, `tcw.did`, `tcw.address()` instead
  - `tcw.webAuth` and `tcw.userAuthorization` accessors removed
  - `WebSignStrategy` / `WalletPopupStrategy` types removed

  New in node-sdk:
  - `signer`, `wasmBindings`, `notificationHandler`, `ensResolver`, `spaceCreationHandler` config options
  - `connectSigner()` method for injecting any ISigner
  - `@tinycloud/node-sdk/core` entry point (zero Node WASM deps, for browser bundlers)
  - `restoreSession()` now initializes Vault

  New in sdk-core:
  - `INotificationHandler`, `IENSResolver`, `IWasmBindings`, `ISessionManager` interfaces
  - `ClientSession`, `SiweConfig`, `EnsData` types (moved from web-core)

  New in web-sdk:
  - `sql`, `duckdb` services now available
  - Browser adapters: `BrowserWalletSigner`, `BrowserSessionStorage`, `BrowserNotificationHandler`, `BrowserWasmBindings`, `BrowserENSResolver`
  - ENS name resolution in delegation methods

### Patch Changes

- 25d8977: Pass siweConfig.nonce through to the SIWE message via prepareSession, enabling server-provided nonce injection for single-signature auth flows
- Updated dependencies [6eebc29]
  - @tinycloud/node-sdk@2.0.0
  - @tinycloud/sdk-core@2.0.0

## 1.7.2

### Patch Changes

- 4f0dab0: Fix `global is not defined` browser error by defining global as globalThis via webpack DefinePlugin. Add `provider` shorthand to Config as alternative to `providers: { web3: { driver } }`.

## 1.7.1

### Patch Changes

- 959b3c1: Fix browser runtime errors (exports is not defined, utils.inherits is not a function) by setting webpack target to web, disabling Node.js shims, and using source-map instead of eval-source-map

## 1.7.0

### Patch Changes

- Updated dependencies [8649de8]
  - @tinycloud/web-sdk-wasm@1.7.0
  - @tinycloud/sdk-core@1.7.0
  - @tinycloud/web-core@1.7.0

## 1.6.0

### Patch Changes

- Updated dependencies [9454b78]
- Updated dependencies [db50ae4]
- Updated dependencies [bea6063]
  - @tinycloud/sdk-core@1.6.0
  - @tinycloud/web-sdk-wasm@1.6.0
  - @tinycloud/web-core@1.6.0

## 1.5.0

### Minor Changes

- ae6b69f: Ship dual ESM + CJS bundles for broad bundler compatibility. ESM consumers (Vite, SvelteKit) use `import`, CJS consumers (CRA, webpack, Node.js require()) use `require()`.

### Patch Changes

- @tinycloud/sdk-core@1.5.0

## 1.3.0

### Minor Changes

- 94ad509: Add Data Vault (encrypted KV) support with WASM crypto bindings, vault service initialization in TinyCloudWeb, public space helpers, and NodeUserAuthorization improvements
- 94ad509: Add Data Vault service for client-side encrypted KV storage with X25519 key exchange and AES-256-GCM encryption
- 94ad509: Add public space support for discoverable, unauthenticated data publishing
  - `makePublicSpaceId(address, chainId)` utility for deterministic public space ID construction
  - `TinyCloud.ensurePublicSpace()` creates the user's public space on first need
  - `TinyCloud.publicKV` getter returns IKVService scoped to the user's public space
  - `TinyCloud.readPublicSpace(host, spaceId, key)` static method for unauthenticated reads
  - `TinyCloud.readPublicKey(host, address, chainId, key)` static convenience method

### Patch Changes

- Updated dependencies [94ad509]
- Updated dependencies [94ad509]
- Updated dependencies [94ad509]
- Updated dependencies [94ad509]
- Updated dependencies [94ad509]
  - @tinycloud/sdk-core@1.3.0

## 1.2.0

### Minor Changes

- bcbebbe: Add public space support for discoverable, unauthenticated data publishing
  - `makePublicSpaceId(address, chainId)` utility for deterministic public space ID construction
  - `TinyCloud.ensurePublicSpace()` creates the user's public space on first need
  - `TinyCloud.publicKV` getter returns IKVService scoped to the user's public space
  - `TinyCloud.readPublicSpace(host, spaceId, key)` static method for unauthenticated reads
  - `TinyCloud.readPublicKey(host, address, chainId, key)` static convenience method

### Patch Changes

- Updated dependencies [bcbebbe]
- Updated dependencies [ca9b2c6]
  - @tinycloud/sdk-core@1.2.0

## 1.1.0

### Minor Changes

- 0499ab9: Remove legacy UserAuthorization, make WebUserAuthorization the default
  - Remove `useNewAuth` config flag — `WebUserAuthorization` is now always used
  - Delete legacy `UserAuthorization` class (1,231 lines)
  - Remove `isNewAuthEnabled` getter and all legacy mode guards
  - Auth modes simplified from legacy/new-wallet/new-session-only to wallet/session-only

- 855e0d9: Remove legacy code for v1 cleanup
  - Remove deprecated `onSessionExtensionNeeded` callback from SharingService (use `onRootDelegationNeeded` instead)
  - Remove deprecated `extendSessionForSharing()` method from TinyCloudWeb
  - Remove legacy `delegationCid` share link format support (only `cid` is supported)
  - Remove legacy fallback in `getSessionExpiry()`
  - Remove unused `express` and `express-session` dependencies from web-core

- ba988fb: feat: Add root delegation support for long-lived share links

  When creating share links with expiry longer than the current session, the SDK now creates a direct delegation from the wallet (PKH) to the share key, bypassing the session delegation chain. This allows share links to have any expiry duration regardless of session length.

  **New callback**: `onRootDelegationNeeded` in SharingServiceConfig
  - Called when share expiry exceeds session expiry
  - Receives the share key DID to delegate to
  - Returns a direct wallet-to-share-key delegation

  **Deprecated**: `onSessionExtensionNeeded` - does not solve the expiry problem as sub-delegations are still constrained by parent expiry.

  **Breaking change**: None - new callback is optional, falls back to existing behavior.

### Patch Changes

- ba988fb: Fix space-not-found race condition during sign-in. Both auth paths could complete signIn() without the space being active on the server, causing immediate "Space not found" errors from KV operations. Legacy path no longer silently swallows ensureSpaceExists() errors. New auth path throws when space creation modal is dismissed instead of returning silently.
- Updated dependencies [855e0d9]
- Updated dependencies [ba988fb]
  - @tinycloud/sdk-core@1.1.0
  - @tinycloud/web-core@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies [c97e40d]
  - @tinycloud/web-sdk-wasm@1.0.1
  - @tinycloud/web-core@1.0.1
  - @tinycloud/sdk-core@1.0.1

## 1.0.0

### Major Changes

- 866981c: # v1.0.0 Release

  ## Protocol Version System
  - Added `checkNodeVersion()` to all sign-in flows for SDK-node compatibility verification
  - Added `ProtocolMismatchError` and `VersionCheckError` error types
  - SDK now requires TinyCloud Node v1.0.0+ with `/version` endpoint

  ## API Surface Cleanup
  - Replaced blanket `export *` with explicit curated exports
  - Renamed 40+ `TCW`-prefixed types (e.g. `TCWClientSession` -> `ClientSession`, `TCWExtension` -> `Extension`)
  - Trimmed internal utilities from public API surface

  ## Breaking Changes
  - All `TCW`-prefixed types have been renamed (drop the `TCW` prefix)
  - Blanket re-exports from `@tinycloudlabs/web-core` removed; use explicit named imports
  - Some internal sdk-core utilities removed from public API
  - `SharingServiceV2` alias removed; use `SharingService` directly

### Patch Changes

- b863afb: Fix sharing link delegation bugs
  - Fix 401 Unauthorized error: Clamp sharing link expiry to session expiry to ensure child delegation expiry never exceeds parent
  - Fix "Invalid symbol 32" base64 decode error: Remove incorrect "Bearer " prefix from authHeader in sharing link data

- Updated dependencies [b863afb]
- Updated dependencies [866981c]
  - @tinycloudlabs/sdk-core@1.0.0
  - @tinycloudlabs/web-core@1.0.0
  - @tinycloudlabs/web-sdk-wasm@1.0.0

## 0.4.0

### Minor Changes

- 8c448f1: Update namespace references
- 2f7f0f4: added registry for node resolution and webpack build fix using polyfills

### Patch Changes

- 69fc83e: Fix space creation flow and host configuration consistency
  - Fixed sign-in flow to setup space session before calling extension hooks
  - Added `getTinycloudHosts()` method to `IUserAuthorization` interface
  - Updated `TinyCloudStorage` to use hosts from `UserAuthorization` for consistency
  - Fixed `tryResumeSession` to also setup space before extension hooks
  - Updated demo app to pass `tinycloudHosts` at top level config

  This ensures the space exists before `TinyCloudStorage.afterSignIn()` runs,
  preventing "Space not found" errors during session activation.

- 6cf4ef6: Update logging
- a2b4b66: Breaking API changes for node-sdk delegation system

  ### node-sdk

  **BREAKING: `allowSubDelegation` → `disableSubDelegation`**
  - Sub-delegation is now allowed by default (aligns with ocap/UCAN expectations)
  - Use `disableSubDelegation: true` to prevent recipients from creating sub-delegations
  - Before: `createDelegation({ allowSubDelegation: true })` to enable
  - After: `createDelegation({})` enables by default, use `disableSubDelegation: true` to disable

  **BREAKING: `autoCreateNamespace` default changed to `false`**
  - Namespaces are no longer auto-created during sign-in
  - Use `autoCreateNamespace: true` explicitly for namespace owners
  - Delegates using shared namespaces should not set this flag

  ### web-sdk
  - Fixed `KVServiceAdapter` to include `jwk` property required by `ServiceSession`

- a2b4b66: Refactor web-sdk to use shared sdk-core interfaces.

  Changes:
  - Add sdk-core dependency
  - UserAuthorization now implements IUserAuthorization from sdk-core
  - Re-export sdk-core interfaces (TinyCloud, ISigner, ISessionStorage, etc.)
  - Web-sdk can now be used with platform-agnostic sdk-core code

  Part of TC-401: IUserAuthorization shared interface implementation.

- Updated dependencies [8c448f1]
- Updated dependencies [a2b4b66]
- Updated dependencies [a2b4b66]
- Updated dependencies [a2b4b66]
  - @tinycloudlabs/web-sdk-wasm@0.4.0
  - @tinycloudlabs/sdk-core@0.2.0
  - @tinycloudlabs/web-core@0.3.1

## 0.3.0

### Minor Changes

- 91c8c4d: Update capability formation and usage to match TinyCloud node changes

### Patch Changes

- 6db4556: Add support for saved sessions in the TinyCloud SDK
- cfc0696: Remove `eval` in production builds
- Updated dependencies [91c8c4d]
  - @tinycloudlabs/web-sdk-wasm@0.3.0
  - @tinycloudlabs/web-core@0.3.0

## 0.2.1

### Patch Changes

- 5a37904: Improved wasm bundling
- 5a37904: Update Exports to include missing export
- Updated dependencies [5a37904]
  - @tinycloudlabs/web-sdk-wasm@0.2.1
  - @tinycloudlabs/web-core@0.2.1

## 0.2.0

### Minor Changes

- 64affb0: Bring up to date with EIP-5573
- 491f83c: Support initializing SDK with messages + signature
- d96805f: Include messaging with SDK operations

### Patch Changes

- Updated dependencies [64affb0]
- Updated dependencies [491f83c]
  - @tinycloudlabs/web-sdk-wasm@0.2.0
  - @tinycloudlabs/web-core@0.2.0

## 0.1.2

### Patch Changes

- 23dcfb2: Updated release
- Updated dependencies [23dcfb2]
  - @tinycloudlabs/web-core@0.1.2
  - @tinycloudlabs/web-sdk-wasm@0.1.2

## 0.1.1

### Patch Changes

- 45bae72: Security fixes
- Updated dependencies [45bae72]
  - @tinycloudlabs/web-sdk-wasm@0.1.1
  - @tinycloudlabs/web-core@0.1.1

## 0.1.0

### Minor Changes

- 5777341: Initial Web SDK Release

### Patch Changes

- Updated dependencies [5777341]
  - @tinycloudlabs/web-core@0.1.0
  - @tinycloudlabs/web-sdk-wasm@0.1.0
