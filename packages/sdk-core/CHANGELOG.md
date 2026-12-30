# @tinycloudlabs/sdk-core

## 3.43.3

### Patch Changes

- bcf18b9: On nodes with per-secret keys, sign-in with an app manifest now also asks to decrypt each secret the manifest reads, using only that secret's own key. The app can then read those secrets without a second approval.

  People already signed in to a web app whose manifest reads secrets are asked to approve once more on their next visit.

  A secret in the older format returns `LEGACY_ENVELOPE`, unless the session may also decrypt with the network key. Its owner can move it with `tinycloud secrets migrate NAME`.

  Details: TC-2777

## 3.43.1

### Patch Changes

- Updated dependencies [729e507]
  - @tinycloud/sdk-services@3.43.1

## 3.43.0

### Minor Changes

- 29df917: Use `emailDomainRequest` and `askEmailDomain` from `@tinycloud/sdk-core` to request and run email-domain checks against one owner-chosen credential. A `{ answer: "yes", proof }` match requires both the signed node receipt and the issuer and holder proof for the exact call and site. A nonmatch returns `{ answer: "no" }` for that chosen credential only; an unavailable credential, failed check, or unverified reply throws instead of returning no. This version ships without a trusted production issuer entry, so production matches require a later `@tinycloud/sdk-core` release carrying the authorized published issuer.

  Details: TC-4907

### Patch Changes

- Updated dependencies [29df917]
  - @tinycloud/sdk-services@3.43.0

## 3.42.2

### Patch Changes

- Updated dependencies [1871f48]
  - @tinycloud/share-envelope@1.9.0
  - @tinycloud/share-sdk@1.9.3

## 3.42.0

### Patch Changes

- Updated dependencies [8572fc6]
  - @tinycloud/sdk-services@3.42.0
  - @tinycloud/share-sdk@1.9.2

## 3.40.4

### Patch Changes

- Updated dependencies [1002fc8]
  - @tinycloud/share-sdk@1.9.1

## 3.40.3

### Patch Changes

- b70b872: `space(...).sharing.generate()` refuses a space other than the session's instead of sharing from the session's space, and returns the sharing service's own error.

  Details: TC-2561

## 3.40.0

### Minor Changes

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
  - @tinycloud/sdk-services@3.40.0

## 3.37.1

### Patch Changes

- 016ead3: `@tinycloud/sdk-core` now parses and validates EIP-4361 Sign-In with Ethereum messages with a built-in browser-native parser instead of `@spruceid/siwe-parser`, so browser bundles using `@tinycloud/sdk-core` work without a Node `Buffer` polyfill. `@tinycloud/web-sdk` drops `@spruceid/siwe-parser` and `apg-js` from its bundled output.

  Details: TC-4807

## 3.37.0

### Patch Changes

- Updated dependencies [7ad9a1d]
  - @tinycloud/sdk-services@3.37.0

## 3.36.0

### Minor Changes

- 901e62c: Manifests can ask for Courier room abilities. The new `courier` service (`tinycloud.courier`) takes `room.create`, `room.admit`, `room.remove`, `invite.issue`, `agent.add`, `room.post` and `room.join` on `rooms/` (every room of the account) or `rooms/<roomId>` (one room). `room.create` needs `rooms/`. `COURIER_PERMISSION_SERVICE`, `COURIER_ABILITIES` and `CourierAbility` are exported.

  Details: TC-4778

## 3.34.0

### Patch Changes

- Updated dependencies [2e86471]
  - @tinycloud/sdk-services@3.34.0
  - @tinycloud/share-sdk@1.9.0

## 3.33.1

### Patch Changes

- Updated dependencies [fbcbd0b]
- Updated dependencies [be88189]
- Updated dependencies [1ece379]
  - @tinycloud/share-envelope@1.8.0
  - @tinycloud/share-sdk@1.8.1

## 3.33.0

### Minor Changes

- 35a4618: Add TinyCloud Asymmetric Compute (`tinycloud.compute/*` and credential-bound compute routes) client helpers in `@tinycloud/sdk-services/compute` and re-export them from `@tinycloud/sdk-core`: `ComputeClient` (`deployArtifact`, `putBinding`, `listBindings`, `getBinding`, `invokeBinding`, `createAlias`, `putCredentialBinding`, `presentCredential`), canonical Blake3 `FunctionCid` helpers (`functionCidFromWasm`, `parseFunctionCid`, `verifyFunctionCid`), schema digest and Half A binding-root fact helpers (`hashOutputSchemaHex`, `buildComputeBindingRootFacts`), and strict Ed25519 receipt verifiers (`verifyComputeExecutionReceipt`, `verifySignedComputeReceipt`).

  Details: TC-4722

### Patch Changes

- Updated dependencies [35a4618]
  - @tinycloud/sdk-services@3.33.0

## 3.32.0

### Minor Changes

- c2a4735: Add key-bound held email credential verification (`tinycloud.email-key-held/v1` with RFC 9901 `kb+jwt`, single-use session nonces, and 1:1 account key pinning) in `@tinycloud/sdk-core/held-credentials`, and add node-custodied signing key lifecycle (`SigningKeyClient` for `tinycloud.signing/*` including `signKbJwt` and `rebindProof`), signing caveat clamping, opaque per-app alias helpers, and witness credential re-bind request/response helpers in `@tinycloud/sdk-services/signing`.

  Details: TC-4722

### Patch Changes

- Updated dependencies [c2a4735]
  - @tinycloud/sdk-services@3.32.0

## 3.31.1

### Patch Changes

- 39859e5: `readValidHeldRecords` now passes `{ maxResponseBytes: HELD_RECORD_MAX_BYTES }` on each `kv.get` call, enforces the `HELD_READ_MAX_TOTAL_BYTES` (48 KiB) cumulative UTF-8 byte budget incrementally while reading so it stops before issuing additional `kv.get` calls once the cap is reached, and validates `kv` (`list` and `get` methods) and `acceptedIssuers` entries upfront before issuing any KV calls. `HeldStoreReader` declares the optional `options?: { maxResponseBytes?: number }` parameter on `get` while remaining compatible with 1-argument readers and `IKVService`.

  Details: TC-4764

## 3.31.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [cc78bd3]
- Updated dependencies [cc78bd3]
  - @tinycloud/sdk-services@3.31.0

## 3.30.0

### Minor Changes

- 505d377: Team spaces: a space folder shared with every member of an org. `createTeamSpace({ org: { issuerDid, descriptorDigests: { paid, free } }, claims? })` on `TinyCloudNode` and the web SDK registers a credential policy over `shared/` of an owned space and returns a `TeamSpace` handle. A member calls `joinTeamSpace({ teamSpace, credential })` with their org-membership credential and then reads all of `shared/` and writes under `shared/<their EIP-55 address>/`. The admin keeps access through space ownership; claims such as `role` only narrow who is admitted.

  `grantCredentialAccess({ requirement, issuerDid, contentSource, capabilities })` is the general form: it signs a Policy/v2 for any credential requirement, publishes its two owner roots and registers it. Grants default to 30 days.

  `@tinycloud/sdk-core` adds `createOrgMembershipRequirement` (profile `tinycloud.org-membership/v1`, credential type `opencredentials.org-membership/v1`, 365-day freshness, paid and free admitted rows), `createXAccountCredentialRequirement` (`tinycloud.x-verification/v2`), the `writer-prefix` capability selector, `teamSpaceCapabilityCeiling`, `teamSpaceMemberCapabilities`, `signUnifiedPolicyV2` and `validateTeamSpace`. A policy's `issuerKid` is optional: without it any key of the issuer the node trusts is accepted. Org-membership credentials are admitted with an account (presentation v3); presentation v4 refuses them with `credential-profile-requires-account`. Capabilities naming one resource merge into one attenuation entry when their caveats match; overlapping actions are refused with `capability-duplicate`. Share recipients include `{ kind: "xAccount", xAccountId }`.

  Details: TC-1553

## 3.29.0

### Minor Changes

- 9886237: Add optional `resource` and `access` details to `NodeNotFoundError` and export `unregisteredSpaceNameFromError` in `@tinycloud/sdk-core` (and propagate route context from `@tinycloud/node-sdk`) so callers can identify owner-scoped spaces missing from a registered owner's v2 location record. In `@tinycloud/web-sdk`, `TinyCloudWeb` now recovers automatically on managed OpenKey sign-in and owned-space operations (`config.openkey.client` and `OpenKeyProvider`-compatible `config.provider`) by invoking `registerSpace`, invalidating cached registry verdicts/records, and retrying once.

  Details: TC-4650

## 3.28.1

### Patch Changes

- 49130af: Support the reserved `biometrics/voiceprint/v1` deletable named key across `@tinycloud/sdk-services`, `@tinycloud/sdk-core`, `@tinycloud/node-sdk`, `@tinycloud/web-sdk`, and `@tinycloud/cli`.
  - `NamedKeyClient` treats `biometrics/...` paths as seeded (`deletable`) keys and fetches descriptors through authenticated key-describe calls rather than unauthenticated public gets.
  - Manifest expansion permits `tinycloud.encryption/decrypt` and `tinycloud.encryption/key.create` on exact `urn:tinycloud:encryption:<owner>:default/biometrics/voiceprint/v1` entries while refusing broader `biometrics/` prefixes or paths.
  - `tc --keys` refuses `biometrics` prefixes so CLI named-key grants cannot target the biometrics namespace.

  Details: TC-4655

- Updated dependencies [49130af]
  - @tinycloud/sdk-services@3.28.1

## 3.28.0

### Minor Changes

- 3fa46e3: Envelope payloads are encrypted with WebCrypto AES-256-GCM and bind the envelope's `aad`: decrypting needs the same `aad`. Where `crypto.subtle` is missing, such as a plain-http origin, `@noble/ciphers` produces the same bytes. `EncryptionCrypto` gains optional `authEncryptAsync` and `authDecryptAsync`, and `aeadEncrypt` / `aeadDecrypt` are exported.

  Upgrading: envelopes already stored still open. An envelope written with `aad` by this version opens with this version or later, so upgrade everything that reads it.

  `encryptDescriptorCacheTtlMs` (new, on `TinyCloudNode`, `TinyCloudWeb`, `createNamedKeyClient` and `EncryptionService`) lets a run of encrypts reuse the key or network descriptor they last read, for up to one minute. The default, `0`, reads it for every encrypt.

  `@tinycloud/sdk-services/encryption` adds scope keys, opt-in: `ScopeKeyCache` unwraps one key for all the records under a path prefix and keeps it in memory for at most an hour, and `sealBinaryEnvelope` / `openBinaryEnvelope` store each record as raw bytes with a fixed 74-byte overhead. A scope key belongs to one delegation, space and prefix and carries an epoch for rotation. Secrets keep their own keys.

  Details: TC-1441

- 6154b4b: Each secret has its own key, and reading one takes one approval. `tc secrets put` seals every secret to its own key on the default network (`urn:tinycloud:encryption:<owner>:default/secrets/<name>`), and its one approval covers the record and `key.create` and `decrypt` on that key. A node without per-secret keys returns `NAMED_KEYS_UNSUPPORTED`. `tinycloud.secrets.get`, `tc secrets get` and a manifest `secrets` block ask for decrypt on each named secret's own key together with the read, so the owner approves once and the read goes straight through. `composeManifestRequest` and `resolveManifest` take an `ownerDid` option for this. A session that already reads with the network decrypt keeps it.

  Details: TC-4685

### Patch Changes

- Updated dependencies [3fa46e3]
  - @tinycloud/sdk-services@3.28.0

## 3.27.1

### Patch Changes

- Updated dependencies [deeb2cb]
  - @tinycloud/sdk-services@3.27.1

## 3.27.0

### Minor Changes

- be88189: Include `credentials`, `files-for-you`, and `messages` in `BOOTSTRAP_SPACE_NAMES` with canonical space manifests so v2 location records and TinyCloud One repair include all first-party spaces (`biometrics` remains excluded until explicit enrollment).

  Add `registry-publish` approval request support (`buildRegistryPublishApprovalSpec`, `checkRegistryPublishResultBinding`) to `@tinycloud/share-envelope/links` and wire OpenKey approval-link signing (including `--timeout` and pending-request resumption) into `tinycloud registry publish` so OpenKey profiles can sign and publish v2 location records from the CLI without raw private keys.

  Details: TC-4650, TC-4651

### Patch Changes

- Updated dependencies [be88189]
  - @tinycloud/bootstrap@2.13.0
  - @tinycloud/sdk-services@3.27.0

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
  - @tinycloud/sdk-services@3.26.0

## 3.25.2

### Patch Changes

- Updated dependencies [776a5fc]
  - @tinycloud/bootstrap@2.12.0
  - @tinycloud/sdk-services@3.25.2

## 3.25.1

### Patch Changes

- Updated dependencies [271a097]
  - @tinycloud/sdk-services@3.25.1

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
  - @tinycloud/sdk-services@3.25.0

## 3.24.0

### Minor Changes

- 6ce2532: The SDKs no longer load `siwe` or `ethers`. `SiweMessage` now comes from `@tinycloud/sdk-core`, which builds and parses messages with `@spruceid/siwe-parser` and verifies signatures with the noble code it already ships. Its messages are byte-identical to `siwe` 3.0.0's, and a test compares the two. `verify()` keeps the same options and error types. `sdk-core` also exports `generateNonce`.

  Effect: importing `@tinycloud/sdk-core` or `@tinycloud/node-sdk` no longer pulls in ethers (about 170 ms of module loading in Node), the web-sdk bundle drops its ethers v5 copy (about 357 KB raw, 123 KB gzip), and node-sdk's dist roughly halves. `PrivateKeySigner` derives its address with noble, and an invalid private key now throws.

  Details: TC-4653

- 9d81d31: Vault crypto (AES-256-GCM, HKDF-SHA256, SHA-256, X25519, random bytes) now runs in JavaScript with the `@noble/*` libraries the SDK already ships, instead of the `vault_*` exports of the WASM module. The output bytes are the same; known-answer tests recorded from the WASM check this on Bun, Node, Chromium and WebKit. It also works on plain-http origins, where `crypto.subtle` is missing. Byte arguments must be `Uint8Array`s (a `Buffer` is one); other values throw. New export: `jsVaultFunctions`. This lets the next `tinycloud-sdk-wasm` release drop its vault code.

  Details: TC-4656

### Patch Changes

- Updated dependencies [9d81d31]
  - @tinycloud/sdk-services@3.24.0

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

- 4f50b13: Reserve the `biometrics` space for voiceprint templates. `BIOMETRICS_SPACE` and `biometricsSpaceId(address, chainId)` (giving `tinycloud:pkh:eip155:<chainId>:<EIP-55 address>:biometrics`) name the space. It is not in `BOOTSTRAP_SPACE_NAMES` or any default bootstrap manifest, so ordinary sign-in never creates it; it is created only when an account explicitly enrolls. `BIOMETRICS_VOICEPRINT_KEY_PATH` (`biometrics/voiceprint/v1`) and `BIOMETRICS_VOICEPRINT_KV_KEY` (`biometrics/voiceprint/v1/active.json`) fix the encryption key path and storage key. `BIOMETRICS` defines match-only capabilities (`tinycloud.biometrics.voiceprint/match`, `tinycloud.biometrics.voiceprint/extract`), kept separate from the raw template read and decrypt actions (`BIOMETRICS_RAW_TEMPLATE_ACTIONS`: `tinycloud.kv/get`, `tinycloud.encryption/decrypt`). `VoiceprintTemplateRecord` and the strict validators `validateVoiceprintTemplateRecord` and `parseVoiceprintTemplateRecord` enforce the `tinycloud.biometrics.voiceprint/v1` record. They check that the embedding is base64 of exactly `dim` finite float32 values, that enrolled speech duration is positive, and that timestamps are valid RFC 3339 and correctly ordered. They reject unknown fields, including raw audio fields such as `raw_audio`, `audio_b64`, `wav` and `pcm`.

  Details: TC-4603

- 58b3cf1: Add biometric consent-link helpers. `buildBiometricMatchCapabilities(ownerAddress, chainId, options?)` builds match-only capability requests on `biometricsSpaceId(ownerAddress, chainId)` (default `tinycloud.biometrics.voiceprint/match`). It accepts only `BIOMETRICS_MATCH_ONLY_ACTIONS` and refuses raw KV and decrypt actions (`tinycloud.kv/get`, `list`, `put`, `del`, `tinycloud.encryption/decrypt`). Scope presets `this_meeting` (24h), `recurring_calls` (90d) and `annual_max` (365d) are exported as `BIOMETRIC_CONSENT_SCOPE_PRESETS`. A custom `durationSeconds` must be in `(0, 365 days]`. `createBiometricConsentLinkRequest(options)` builds the hosted OpenKey consent-link payload, and the `/a/<id>` URL when `openKeyBaseUrl` and `linkId` are given. The payload carries the requester DID, name and legal entity, the purpose (`voiceprint_peer_match` | `voiceprint_app_match`), the duration, an optional meeting ID and group name, the processing surface (`attested_tee` | `on_device`), and optional HTTPS callback and webhook URLs; plain HTTP is accepted only for localhost with `allowInsecureLocalhost`. `displayNameOnly`, `noAppInstall` and `biometricOnly` are always `true`. `parseBiometricConsentLinkCallback(input, options?)` validates the returned delegation callback. It refuses unknown fields and any template, embedding or audio field, and checks that `expiresAt` is in the future and within the requested duration.

  Details: TC-4610

- 6f48ac3: Space registry records can name the node that serves the space. `AccountSpace.host` holds the node's base URL as a bare origin (for example `https://node.tinycloud.xyz`). It is written to and read from the `host` field of `spaces/<spaceId>` records. `normalizeSpaceHost` and `isSpaceHost` from `@tinycloud/bootstrap` define a valid host: an `https` origin with no path, query, fragment or credentials, or a plain `http` origin on a loopback host for local development. Invalid values are dropped. Records without `host` were written before this field existed, and readers treat them as served by their configured default node.

  Details: TC-4649

### Patch Changes

- Updated dependencies [84e1233]
- Updated dependencies [644ee1f]
- Updated dependencies [4294bc9]
- Updated dependencies [4f50b13]
- Updated dependencies [6f48ac3]
  - @tinycloud/bootstrap@2.11.0
  - @tinycloud/sdk-services@3.23.0

## 3.22.0

### Patch Changes

- Updated dependencies [4ec4a43]
  - @tinycloud/sdk-services@3.22.0

## 3.21.1

### Patch Changes

- Updated dependencies [8ff062f]
  - @tinycloud/sdk-services@3.21.1

## 3.21.0

### Minor Changes

- a07a360: Anyone-with-the-link shares can no longer be passed on by the people who receive them. The delegation inside every native link (`createNativeShare`, `tc share publish --to anyone`) and every share-root link (`ShareRoot.signBearerLink`, `publishRootBearerLink`) now carries the node's terminal marker, so the node refuses any delegation made from the link's key. `createNativeShare` refuses a sharing service that returns a link delegation without it. Links still last 7 days by default and are not renewed.

  `SharingService.generate({ allowSubDelegation: false })` no longer fails when the session's own authority does not cover the share (for example a share that outlives the session). It asks `onRootDelegationNeeded` for the owner's root to a one-use key, and that key signs the share key a terminal delegation; the one-use key never goes into the link. Without client-side signing (`createDelegationWasm`) it still fails with `PERMISSION_DENIED`.

  A sharer can opt in to renewing a link share. `tc share publish --renew <duration>` (at most `30d`, and longer than the share's lifetime; anyone links only) records a renewal window that counts from publication. `tc share renew <id>` then issues a fresh link to the same file from the sharer's own signed-in authority, ending no later than the window (by default it lasts as long as the first link did; `--expires` picks another end inside the window). The old link is unchanged and still ends at its own expiry; the new link is a separate share in sender history and is revoked on its own. Shares without `--renew`, revoked shares and addressed shares are refused (`SHARE_NOT_RENEWABLE`), and an end past the window is refused (`INVALID_RENEW`, exit 2). In the SDK: `SharePublishOptions.renewMs`, `PublishedShareMetadata.renewal`, `SenderShareRecord.renewal` and `renewedFrom`, `shareRenewalWindow`, `planShareRenewal`, `renewNativeShare`, `ShareRenewalError`, `SHARE_RENEWAL_MAX_MS`, `TERMINAL_DELEGATION_FACT` and `isTerminalDelegation`.

  Details: TC-4600

### Patch Changes

- a07a360: Grants last longer and renew on their own, while secrets stay short and renew only when the owner asks.
  - **Renewal leases on vault and secrets grants go to the end-to-end origin.** `admitOwnerRenewalLease` decided the origin from the lease, which only names the grant it renews (`urn:cid:...`), so a lease on a vault or secrets grant was admitted on `node.tinycloud.xyz`. It now decides from the renewed grant, and such a lease is checked and admitted only on `tee.node.tinycloud.xyz`.
  - **Scoped grants keep their renewal lease.** `tinycloud.auth.import` accepts an optional `renewal` (the owner lease OpenKey returns), checks that the owner signed it for exactly the imported grant, and stores it with the grant in `additional-delegations.json`. While the grant's signed term lasts nothing changes. Past it, replay installs the grant only until the end the node verifiably renewed it to (`activateValidatedRuntimeDelegation(..., { renewal })`, node-sdk `renewedRuntimeDelegationExpiry`); an ended or stopped renewal leaves the grant expired, not reported as broken. Installing a CACAO grant past its signed end needs a runtime that implements the new optional `verifySessionGrantForRenewal`; until `TinyCloudNode` does, such a grant is treated as expired.
  - **Hosted MCP per-tool grants last 30 days and renew.** `TC_MCP_DELEGATION_EXPIRY` now defaults to `30d` (production too), and a per-tool approval that reaches no secrets or decryption is signed as standing access with the 90-day lease, so OpenKey starts its renewal box ticked. The approved lease is admitted at the node and stored with the grant. A per-tool approval that reaches secrets or decryption (an encryption entry, or any entry in a `secrets` space, such as `tinycloud_secrets_get`) asks for `TC_MCP_SECRET_DELEGATION_EXPIRY` (new, default `1h`, at most `7d`) with no lease and no purpose; a lease its owner adds anyway is refused if longer than 30 days. A pending approval opened with the old ask is asked again.
  - **`tc auth login --manifest` lasts 7 days and renews.** Without `--expiry` a manifest sign-in asks for 7 days (was 1 hour) and the default 90-day lease. A leased sign-in that asks for no encryption or secrets is now signed as standing access, so OpenKey starts its renewal box ticked; beside encryption or secrets it stays a task with no default lease, and a named `--renew` is at most 30 days. A manifest that still asks for encryption (other than `builtin:share-publishing`'s Share decrypt) asks for 1 hour. `--device` sign-ins are unchanged (30 days, no renewal).
  - **A manifest's secrets are requested on their own.** `tc auth login --manifest` leaves the manifest's `secrets` block out of the sign-in and says how to ask for it, so one secret no longer makes the whole sign-in short and unrenewed. `tc auth request --grant --manifest <m> --secrets-only` asks for just that block. A `tc auth request --grant` that reaches secrets lasts 1 hour unless `--expiry` names longer, at most 7 days. The new `--renew <duration>` (approval links only; at most 30 days beside encryption or secrets) asks for a renewal lease, which is stored with the grant. Encryption entries in a manifest's `permissions`, such as Share publishing's `share/` decrypt, are not secrets and stay with the sign-in.
  - **OpenKey account setup's Skip is not a failure.** When `@openkey/sdk`'s `setupAccount` resolves `{ outcome: "skipped" }`, the Web SDK treats it like an owner who did not set the account up: a sign-in that needed setup ends with its `AccountSetupRequiredError` without asking OpenKey again, and `finishSetup()` resolves `false`. A signed-in session keeps working.

  Details: TC-4600

- Updated dependencies [3f4ef10]
- Updated dependencies [a07a360]
  - @tinycloud/sdk-services@3.21.0
  - @tinycloud/share-sdk@1.8.0

## 3.20.0

### Minor Changes

- 089d081: `@tinycloud/sdk-core/registry-publication` adds `clearLocationRecordV2`, which replaces an owner's signed v2 registry record with an empty one (no servers, spaces or encryption service) at the next sequence. It signs and writes once, and returns the record only after an independent uncached read returns the same signed record. It returns `null` when the registry has no v2 record and none is remembered, and the existing record, unsigned, when it is already empty. A record that changed during review, a remembered sequence or revision that moved, a failed or mismatched write or read-back, and an abort all throw; nothing is retried.

  `@tinycloud/web-sdk` adds `TinyCloudWeb.clearOwnerRegistryRecord()`, returning `"cleared"`, `"already-empty"`, `"absent"`, `"needs-one"` or `"unavailable"` (exported as `RegistryClearOutcome`). It signs only from TinyCloud One and Home, with the wallet or OpenKey owner key, and refuses a sign-out or account switch that happens before the write. It changes only the v2 record; v1 records and copies already made elsewhere are not affected.

  Details: TC-3628

### Patch Changes

- Updated dependencies [fc157ea]
- Updated dependencies [c518f6d]
  - @tinycloud/sdk-services@3.20.0

## 3.19.2

### Patch Changes

- Updated dependencies [77c3305]
  - @tinycloud/sdk-services@3.19.2

## 3.18.1

### Patch Changes

- Updated dependencies [03d49fe]
  - @tinycloud/share-sdk@1.7.0

## 3.15.0

### Minor Changes

- 8727180: `AccountSetupRequiredError`'s default message names TinyCloud One and ends with the error's `setupUrl`, the address where the person finishes setting up their account.

  `setupUrl` is `https://tinycloud.one/?finish-setup=registry`, so TinyCloud One opens its finish-setup step.

  Upgrading: an app that matches the message text or compares `setupUrl` with a fixed address should check `instanceof AccountSetupRequiredError` and send the person to `setupUrl` as given.

  `signLocationRecordV2` accepts a wallet signature whose recovery byte is 0 or 1, as some hardware wallets return, and records it as 27 or 28.

  Details: TC-3547

- 03d49fe: Read the optional signed ReCap delegation mode on SIWE CACAOs. Both `attenuable` and `terminal` are exposed when present. Existing grants and renewal leases without a mode retain their previous parsed shape.

  Details: TC-3810

### Patch Changes

- 8727180: Successful sign-in results identify the secret key resources omitted when the node does not advertise `encryption-named-keys-v1`. Node sign-in methods still resolve to `undefined` when there is no warning; their return type is `Promise<SignInResult | void>`, so explicit `Promise<void>` annotations on the result need updating.

  Details: TC-3975

- Updated dependencies [a3ec199]
  - @tinycloud/sdk-services@3.15.0

## 3.14.0-beta.21

### Minor Changes

- 03d49fe: Read the optional signed ReCap delegation mode on SIWE CACAOs. Both `attenuable` and `terminal` are exposed when present. Existing grants and renewal leases without a mode retain their previous parsed shape.

  Details: TC-3810

### Patch Changes

- Updated dependencies [03d49fe]
  - @tinycloud/share-sdk@1.7.0-beta.0

## 3.14.0-beta.20

### Patch Changes

- f2ce056: Accept signed renewal stamps that share a lease generation when verifying the node's renewal history. Generations must still be positive safe integers and cannot decrease; stamps must still strictly extend expiry and pass all signature and chain checks.

  Details: TC-4024

- Updated dependencies [f2ce056]
  - @tinycloud/sdk-services@3.14.0-beta.20

## 3.14.0-beta.19

### Patch Changes

- Updated dependencies [71da2dd]
  - @tinycloud/bootstrap@2.10.0-beta.1
  - @tinycloud/sdk-services@3.14.0-beta.19

## 3.14.0-beta.18

### Minor Changes

- 532d5eb: Manifest permissions can name one secret's own key (`urn:tinycloud:encryption:<owner>:default/secrets/<name>`) with `decrypt` or `key.create`. Any `secrets/` prefix is still refused, and so is a key path of more than 64 segments. `--keys` refuses folders under `secrets/`.

  A `secrets:` block in a manifest asks for the network decrypt and for each secret's own key, so secrets not yet migrated stay readable.

  `tc secrets migrate [NAME…] [--scope] [--dry-run]` and `migrateSecrets()` (from `@tinycloud/sdk-services/secrets/migrate`, not the package root) move secrets in the older format onto each secret's own key. A secret moves only after its new copy decrypts to the same bytes and only if nothing wrote it in between; anything else leaves the old copy. A name over 64 characters has no key of its own: it is counted as staying in the older format, and the others still move. The output gives counts only. The command asks the owner twice: once to read the older format, then for exactly the keys of the secrets being moved. `migrateSecrets()` takes an `authorizeKeys(keyPaths)` callback for that second step. A dry run asks only to list and read.

  `tinycloud.secrets.get` reports `SECRET_LEGACY_ENVELOPE` for a secret still in the older format, with the network decrypt to approve.

  With `TC_SECRETS_NAMED_KEY_WRITES=1`, `tc secrets put` asks to save and read that secret and to create and decrypt only its own key, so saving and then reading it takes one approval. Without it, `put` keeps saving in the older format.

  `tc secrets network grant` signs the grant with the owner's wallet, so `tc account delegations revoke <cid>` can end it. It lasts 1 hour unless `--expiry` asks for longer, at most 7 days (longer values are cut to 7 days), and its output gives the grant's `expiresAt`. A profile that signs in through OpenKey is refused with the steps for a wallet key (`TC_PRIVATE_KEY`, or `tc init --key-only` then `tc auth login --method local`).

  `tc auth grant` can now approve an agent's request for one secret's own key. With a local key, the owner's wallet signs a one-use session that holds exactly the requested keys, cuts the grant from it (1 hour unless the request asks for longer, at most 7 days) and ends it; the stored session is unchanged. With an OpenKey owner, the request may carry decrypt on one exact `secrets/<name>` key; a `secrets/` prefix, the whole network and key creation are still refused.

  `tc secrets list` shows a secret whose name or scope is over 64 characters with a note that this version can't read or delete it and which CLI version can (`unreadable` in the JSON output); nothing is hidden. `migrateSecrets()` refuses a vault that cannot move secrets before asking for any key.

  TinyChat's bot-history key and data live under a reserved scope. `tc secrets list`, `delete`, `put`, `migrate`, `request` and `manage` refuse that scope, in any spelling that canonicalises to it, before they sign in or ask; `migrateSecrets()` neither counts nor reseals anything under it; and the `tinycloud.secrets.get` and `tinycloud.secrets.status` operations and Secret Manager links refuse it.

  `tc auth grant` also refuses an agent request that names a key in that reserved scope, in any letter case, for a local-key owner and an OpenKey owner, before it prints the scope, contacts anything, signs or stores a grant.

  Fixed: approving a secret command from an OpenKey owner profile failed with "invalid approval request", because the request carried a local-only `skipPrefix` field. The approval request now leaves it out.

  Details: TC-3802

### Patch Changes

- Updated dependencies [532d5eb]
  - @tinycloud/sdk-services@3.14.0-beta.18

## 3.14.0-beta.17

### Minor Changes

- 52f7d4c: `keys.encrypt` accepts a caller-verified public key descriptor for a named key and seals to it without contacting the node. The descriptor must match the network and key path. Seeded keys need a descriptor marked active and deletable. The caller verifies its origin and freshness. `descriptor` cannot be used with `ensureKey: true`.

  `BOT_HISTORY_KEY_PATH` is reserved for TinyChat bot history. The `tinychat-bot-history` scope cannot hold secrets. A runtime permission request can grant decrypt or key creation on that exact key, and the web SDK keeps an approved grant for that key across reloads in the same session.

  Details: TC-3823

### Patch Changes

- Updated dependencies [52f7d4c]
  - @tinycloud/sdk-services@3.14.0-beta.17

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
  - @tinycloud/sdk-services@3.14.0-beta.15

## 3.14.0-beta.14

### Patch Changes

- Updated dependencies [979145a]
  - @tinycloud/sdk-services@3.14.0-beta.14

## 3.14.0-beta.13

### Minor Changes

- 3d5cd63: A renewal lease issued to a renewer the node no longer advertises fails with the coded error `RENEWAL_RENEWER_CHANGED` (`RenewalRenewerChangedError` from `@tinycloud/sdk-core/delegations/renewal`). Lease admission, renewal history checks and node-sdk's renewal restore throw it, and `restoreStoredSession` reads it as an expired session (`AUTH_EXPIRED`), so callers ask the owner for a new approval. The CLI matches the code, not the message. Courier's saved-renewal recovery reports it as `renewal-approval-required`.

  Details: TC-3617

## 3.14.0-beta.11

### Patch Changes

- acb3dd2: An app whose host contains a line break signs in and gets a folder named `o_` and 16 hex characters, like any other host that isn't a domain name.

  Details: TC-3930

## 3.14.0-beta.10

### Minor Changes

- 778e1e2: A manifest permission path can hold the token `{owner}`, which resolves to the signing account's `did:pkh:eip155:<chain id>:<checksummed address>` at sign-in. The digest sent to OpenKey covers the manifest as published, with the token in place, so one published manifest serves every account. A manifest without the token sends the same request and digest as before. The token is accepted only inside `permissions[].path`; anywhere else (a name, a key, a space, an additional delegate) the sign-in is refused before OpenKey is asked. `@tinycloud/sdk-core` exports `resolveManifestOwner`, `manifestUsesOwnerPlaceholder` and `MANIFEST_OWNER_PLACEHOLDER`, and the presentation envelope may carry an `owner` hint that OpenKey checks against the owner it derives itself. A restored web session resolves the token with its own address and chain id.

  Details: TC-3731

## 3.14.0-beta.8

### Patch Changes

- fbdbaa7: An app that signs in without a manifest gets a folder named by its domain and port: `notes.example.com:8443` gets `applications/com.example.notes_8443/`, and ports 80 and 443 add nothing. A host that isn't a domain name, such as an IPv6 address, gets a folder of its own named `o_` and 16 hex characters. Apps with no domain share one folder and log, once, how to get their own.

  An app that used 3.14.0-beta.5 on another port with no manifest gets a new folder: data it saved in that beta is in the folder without the port, such as `applications/com.example.notes/`.

  Details: TC-3443

## 3.14.0-beta.7

### Minor Changes

- d382af8: Signing out asks each TinyCloud node the session used to stop accepting its session key and the keys created while setting up the account. Sign-out on this device finishes without waiting for the nodes. A node counts as done only when it confirms it recorded this; a node that can't be reached or doesn't support it keeps accepting those keys until the latest grant they hold ends, which can be after the session expires if the session was renewed or holds a longer delegation. `nodeSignOutStatus()` on `TinyCloudNode` and the web SDK resolves when the node calls finish and lists the nodes that confirmed (`confirmed`), had nothing to record (`nothingToRecord`) and didn't confirm (`notConfirmed`, each with a reason: unreachable, refused, unsupported or failed).

  Only the instance that set up the account holds its setup keys. After a reload, sign-out can't send them, and they expire on their own (7 days by default). Access the user gave apps and agents before signing out stays until they remove it in Settings.

  Details: TC-3443

## 3.14.0-beta.6

### Patch Changes

- 7d438ee: Account index writes are sent only when the session can write the index (`tinycloud.sql` write and schema on the account database). A session without that access skips the index writes. Account reads and writes through the registry records don't depend on that access.

  Details: TC-3688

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
  - @tinycloud/bootstrap@2.10.0-beta.0
  - @tinycloud/sdk-services@3.14.0-beta.5

## 3.14.0-beta.3

### Patch Changes

- 628be3c: User-facing text in the CLI and SDK names the product TinyCloud One. `AccountSetupRequiredError` sends people to https://tinycloud.one/ to finish setting up their account. The CLI README's feed section is titled "TinyCloud One feed" (anchor `#tinycloud-one-feed`), and `tinycloud feed --help` and the CLI auth skill say TinyCloud One.

  Upgrading: `AccountSetupRequiredError.setupUrl` is "https://tinycloud.one/". Code that compared it with "https://home.tinycloud.xyz/" needs this value.

  Details: TC-3659

## 3.14.0-beta.2

### Patch Changes

- 18a0e38: Browser sign-in through OpenKey's versioned approval works in bundles that do not provide Node's `Buffer`. `extractRecapAttenuations` decodes the signed message's recap with `atob` and `TextDecoder`; a recap payload that is not valid base64 is refused with the error "Failed to decode urn:recap: payload".

  Details: TC-3639

- 81884ce: A share link's host is used when the owner has no registry record and the host is a known TinyCloud node: a production node, or a host the recipient configured (`host`, `newUserHost` or `tinycloudFallbackHosts`). Share links to owners without a registry record open from recipients that have no `newUserHost`, including `TinyCloudWeb.receiveShare`. The owner's registry record decides whenever it exists, and v2 shares and receives that delegate to the current session don't use the link host. `@tinycloud/sdk-core` exports `isKnownTinyCloudNode`, and `SharingService` takes an optional `receivedHostHintTransport` callback that `TinyCloudNode` supplies.

  Details: TC-3661

## 3.13.0

### Minor Changes

- 2395340: Share one item made of several resources with a single link, and open it in an app.
  - `sharing.generate({ resources: [{ path, actions? }, …] })` grants up to 16 distinct paths in one share, with one owner approval when a new root is needed. `path`/`actions` keep working for a single resource. `onRootDelegationNeeded` now also receives `resources`, and a root it returns must be the owner's signature over every resource.
  - `sharing.delegateReceivedShare` signs one child over every shared resource (or narrows to one with `path`), and reports a node refusal for a revoked chain as `REVOKED` and an expired one as `AUTH_EXPIRED`.
  - `inspectShareToken(token)` checks a share token offline against the owner's wallet signature and returns the owner, the exact resources, when access ends and the root delegation's CID. Use it for anything shown before a share is claimed.
  - `useDelegation` on a delegation of several resources gives a `kv` that takes full keys; `DelegatedAccess.resources` and `ShareAccess.resources` list every resource.
  - `@tinycloud/share-sdk/native-link` adds `publishNativeShareLink` and `openNativeShareLink`: a short link to a sealed record carrying the share and up to 8 KiB of app display data, opened without reading the owner's node. The display data is not signed by the owner.

  Details: TC-3194

- 400cf7f: A secret can carry an optional type: `secret` (the default), `totp`, `username` or `password`. `secrets.put(name, value, { type })` stores the type inside the encrypted secret. The new `secrets.getEntry(name)` returns `{ value, type, createdAt, updatedAt }`; a secret with no stored type, or with a type the client doesn't know, reads as `secret`.

  `secrets.get` is unchanged, and older clients still read typed secrets, since they only need `value`. Storing `secret`, or no type, writes the same payload as before.

  `@tinycloud/sdk-services/secrets/totp` (not exported from the package root) adds `parseTotpSeed` (an `otpauth://totp/` link or a bare base32 seed), `generateTotp` (RFC 6238, SHA1/SHA256/SHA512) and `totpSecondsRemaining`.

  `tinycloud secrets put --type <secret|totp|username|password>` sets the type. For `totp`, the value must be a valid seed: an `otpauth://totp/` link or a bare base32 seed.

  Details: TC-3285

### Patch Changes

- c7741ab: `DelegationManager.revokeIssued` reports `NOT_FOUND` only for the node's own `404 Space not found` answer. Any other 404 (a proxy page, an empty body, another route's text) is now a failed request (`NETWORK_ERROR` with `meta.status` 404), so a caller can no longer mistake it for "the delegation is gone". `tinycloud feed disconnect` relies on this: it removes the registry row only for the node's answer, and keeps it on any other failure.

  Details: TC-3150

- 1f961e4: A share link no longer carries `tinycloud.delegation` actions, so whoever holds a link can't revoke, create, list or renew delegations with it. `sharing.generate`, and `delegateReceivedShare` (or `receive` when it sub-delegates) for a received link, now refuse any `tinycloud.delegation/*` action with `INVALID_INPUT`, before anything is signed or sent. `sharing.preflightGenerate` reports such a link as `"not-covered"`, so it never says `"ok"` for a link `generate` refuses. Read, list and edit shares are unchanged.

  Details: TC-3286

- 7399b14: Vault and secrets requests to the production node now go to its dedicated address, including listings of the whole key space. So do grants that name or cover vault data, and sessions that name vault entries. Self-hosted nodes are unchanged.

  Details: TC-2944

- Updated dependencies [0490f71]
- Updated dependencies [2395340]
- Updated dependencies [313b056]
- Updated dependencies [400cf7f]
- Updated dependencies [7399b14]
  - @tinycloud/sdk-services@3.13.0
  - @tinycloud/share-sdk@1.6.0

## 3.13.0-beta.9

### Patch Changes

- Updated dependencies [313b056]
  - @tinycloud/share-sdk@1.6.0-beta.1

## 3.13.0-beta.8

### Patch Changes

- 7399b14: Vault and secrets requests to the production node now go to its dedicated address, including listings of the whole key space. So do grants that name or cover vault data, and sessions that name vault entries. Self-hosted nodes are unchanged.

  Details: TC-2944

- Updated dependencies [7399b14]
  - @tinycloud/sdk-services@3.13.0-beta.8

## 3.13.0-beta.6

### Patch Changes

- Updated dependencies [0490f71]
  - @tinycloud/sdk-services@3.13.0-beta.6

## 3.13.0-beta.5

### Patch Changes

- c7741ab: `DelegationManager.revokeIssued` reports `NOT_FOUND` only for the node's own `404 Space not found` answer. Any other 404 (a proxy page, an empty body, another route's text) is now a failed request (`NETWORK_ERROR` with `meta.status` 404), so a caller can no longer mistake it for "the delegation is gone". `tinycloud feed disconnect` relies on this: it removes the registry row only for the node's answer, and keeps it on any other failure.

  Details: TC-3150

## 3.13.0-beta.4

### Patch Changes

- 1f961e4: A share link no longer carries `tinycloud.delegation` actions, so whoever holds a link can't revoke, create, list or renew delegations with it. `sharing.generate`, and `delegateReceivedShare` (or `receive` when it sub-delegates) for a received link, now refuse any `tinycloud.delegation/*` action with `INVALID_INPUT`, before anything is signed or sent. `sharing.preflightGenerate` reports such a link as `"not-covered"`, so it never says `"ok"` for a link `generate` refuses. Read, list and edit shares are unchanged.

  Details: TC-3286

## 3.13.0-beta.3

### Minor Changes

- 400cf7f: A secret can carry an optional type: `secret` (the default), `totp`, `username` or `password`. `secrets.put(name, value, { type })` stores the type inside the encrypted secret. The new `secrets.getEntry(name)` returns `{ value, type, createdAt, updatedAt }`; a secret with no stored type, or with a type the client doesn't know, reads as `secret`.

  `secrets.get` is unchanged, and older clients still read typed secrets, since they only need `value`. Storing `secret`, or no type, writes the same payload as before.

  `@tinycloud/sdk-services/secrets/totp` (not exported from the package root) adds `parseTotpSeed` (an `otpauth://totp/` link or a bare base32 seed), `generateTotp` (RFC 6238, SHA1/SHA256/SHA512) and `totpSecondsRemaining`.

  `tinycloud secrets put --type <secret|totp|username|password>` sets the type. For `totp`, the value must be a valid seed: an `otpauth://totp/` link or a bare base32 seed.

  Details: TC-3285

### Patch Changes

- Updated dependencies [400cf7f]
  - @tinycloud/sdk-services@3.13.0-beta.3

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
  - @tinycloud/share-sdk@1.6.0-beta.0

## 3.12.0

### Minor Changes

- 85095e8: Courier makes far fewer location-registry lookups for an owner with no registry record. A `watch --once` pass made 28 to 34 registry lookups for one owner, and `read` of a 344-entry thread made 698. Data reads of such an owner now share one lookup (one v2 and one v1) per minute in a process. An owner with a registry record, and every write, is still looked up on each call (see the absent-reads entry).

  sdk-core adds an opt-in `verdictCache` option on `lookupOwnerRegistryVerdict`, `resolveRegistryResource` and `resolveFailClosedTinyCloudHosts`, and the entry point `@tinycloud/sdk-core/registry-verdict-cache` with `createRegistryVerdictCache()`, `REGISTRY_VERDICT_REGISTERED_TTL_MS`, `REGISTRY_VERDICT_UNREGISTERED_TTL_MS` and `REGISTRY_VERDICT_CACHE_MAX_ENTRIES`. `createRegistryVerdictCache({ mode: "absent-reads" })` keeps only confirmed absences, and only for lookups marked as data reads. node-sdk adds the `registryVerdictCache` option on `TinyCloudNode`.

  How the cache behaves by default (without `mode`):
  - It is keyed by owner DID and by the registry base the lookup fetches (host case and a default port don't matter), and concurrent lookups of one owner share one request. A registry URL with `?`, `#`, `@`, `\` or whitespace is refused.
  - It keeps a registered record and a confirmed absence (v2 and v1 both not found) for 60 seconds each, on a monotonic clock, so a revoked registration stops routing and a new one is seen within a minute. It holds at most 256 owners.
  - It never keeps an unavailable verdict, an outage fallback from saved settings or a failed lookup.
  - A verdict, kept or still in flight, is served to a client only if that client's own registry stores agree with it: a registered record only when the client already holds that exact sequence, or an absence only for an owner the client has no registration evidence for (no sequence marker, no saved settings). Otherwise the client looks the owner up itself, which raises its floor and saves its settings. A failed or unavailable lookup is shared with clients waiting on it as it is; an outage fallback from one client's saved settings is never served to another.
  - A route the record does not list, in routing or at sign-in, drops the owner's entry at once, and a refresh that finds no record drops the registered one.

  Without the option, every lookup asks the registry, as before.

  Courier gives every node it creates one shared cache in `absent-reads` mode, plus the same registry sequence store and saved-settings store. Plain data reads in `read`, `inbox` and an idle `watch` pass share the lookup of an owner with no registry record. A long-running `watch`, `intake` or `outbox serve` looks that owner up again after a minute.

  Details: TC-2970

- 649bb18: Share publishing no longer creates the share key. `encryptAddressedShareContent` encrypts to the public key of the share's deterministic `share/<shareId>` key (read without authentication) and returns the stored bytes; the node records the key when the share policy is registered. Publishing an addressed share therefore requires a node that records the share key at policy registration. Each published share adds one key record, which counts toward the network's key limit.

  Breaking changes:
  - `@tinycloud/share-sdk`: `pathBoundSessionPermissions` now returns `decrypt` on `<network>/share/` only (no `key.create`); removed `PathBoundSharePlan.requiredPermissions` and `PathBoundSharePlan.sessionPermissions` (use `registrationPermissions`, decrypt on `<network>/share/`), the `key-not-authorized` and `key-receipt-mismatch` error codes, and `createKey` from `AddressedShareKeyClient` (it now needs only `encrypt`).
  - `@tinycloud/sdk-core`: removed `expandRuntimePermissionEntries`; the `<network>/share/` manifest prefix accepts `decrypt` only, so `key.create` there is an invalid manifest entry.
  - `@tinycloud/node-sdk`: sign-in accepts only `decrypt` on the `<network>/share/` prefix; runtime permission grants no longer accept `key.create` on an exact `share/<id>` key; removed `RuntimePermissionGrantOptions.expectedSessionKey`.
  - `@tinycloud/web-sdk`: `requestPermissions` no longer accepts `key.create` on an exact `share/<id>` key.

  `key.create` for `apps/<appId>/` keys (`manifest.keys`) and `NamedKeyClient.createKey` / `ensureKey` are unchanged.

  Details: TC-2525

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

- e409bef: Add `tinycloud registry publish <space...> --server <url>`, and `publishLocationRecordV2` from `@tinycloud/sdk-core/registry-publication`, to publish an account's storage settings signed by its owner. Published settings are public: anyone who knows the account ID can look up its server addresses and space names. The command shows the full result and asks before publishing, keeps spaces already published, and reports `changed: false` in JSON when nothing changed. Nothing is published at sign-in.

  Details: TC-2657

- f3df7de: A CLI sign-in whose approval returns an owner-signed renewal lease now checks the lease against the grant it renews, admits it at the node and saves it with the session. After the original grant ends, CLI commands and the MCP server's stdio mode restore that session through the node while the lease is live, and `tc auth status` shows that it renews until the lease ends. A lease that ended or was stopped asks for a new sign-in; a node that can't be reached is reported as a network error, not as an expired session. The CLI does not ask for a renewal yet.

  `@tinycloud/sdk-core/delegations/renewal-receipt` exports the lease verifier that Courier and the CLI share, and `@tinycloud/operations/profile` exports `restoreStoredSession` and `liveStoredLease`. Courier's renewal mismatch errors now say what didn't match and tell the owner to run `courier init` and approve again.

  Details: TC-2904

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

- 6010858: Add opt-in wallet-owner-signed placement for native sharing envelopes. Receivers verify the share, space, destination and validity without publishing a registry entry; verified registry placement remains authoritative. Version-2 envelopes need an updated receiver. Managed OpenKey placement approval remains a separate integration.

  Details: TC-2937

### Patch Changes

- f859fb3: Restore persisted sessions from local state and initialize replication on demand. Explicit network KV reads bypass replica setup. Refresh browser hosting and panel grants after restore.

  Serialize panel-grant storage updates and sign-out cleanup so a delayed reactivation cannot overwrite a newly granted permission.

  Details: TC-2773

- 2139b24: Send only the public session key to OpenKey during sign-in.

  `sdk-core` adds `publicJwk(jwk)`, re-exported by `node-sdk`: it returns only the standard public members of a JWK (`{kty, crv, x}` for Ed25519, `{kty, crv, x, y}` for EC, `{kty, n, e}` for RSA) plus `kid` when present, and throws for a key type without a public form. The OpenKey sign-in request from `prepareOpenKeySignIn()` and `signInWithOpenKey()`, `wireOpenKeyAuthorize`, the CLI's OpenKey links and handoff, the MCP approval link and Courier's approval link and `request` output now use it. Other members such as `alg` or `use` are no longer sent.

  Details: TC-2582

- e50dd6c: Signing out now starts clearing the saved session before it waits for background cleanup, in the Node and browser SDKs. Storage-adapter interfaces are unchanged.

  Details: TC-2379

- ccf3347: Refuse live routing when storage settings cannot be reached and none are saved on the device, instead of selecting a configured or default server. Preserve first-time onboarding after a reachable, genuine no-entry response and the existing verified-cache fallback strictly younger than one hour. Keep the registry-unavailable error code and provide a value-free explanation for the cold-device refusal.

  Compatibility: applications that previously continued on a default server during a cold outage must retry after storage settings are reachable. Offline session inspection remains local-only; this change does not add network access to restore or relax server-side verification.

  Preserve typed routing failures through vault deletion and listing instead of reporting missing keys or generic storage errors. Secret get, put, delete and list now share the value-free `REGISTRY_UNAVAILABLE` CLI projection for unreachable storage settings, including the cold-device explanation; genuine HTTP authorization refusals, missing keys and other storage failures retain their existing classification.

  Restore validated local replicas from the persisted session and host hints, retaining the existing capability check. Actual network operations still use current storage settings, including the cold-device refusal.

  Classify the explicit no-saved-settings refusal as offline for replica synchronization, after HTTP and authority denials. Complete local reads retain consent, installed-grant and committed-write checks; unverifiable settings and revocation signals still prevent stale local delivery.

  Details: TC-2481

- c070c4b: Use resource routing and destination identity checks for policy, delegation, sharing and identity operations on Node/Web-owned SDK objects. Preserve per-space write outcomes and bind newly issued proofs to the selected destination.

  Standalone Core objects and low-level policy functions still trust a host explicitly supplied by the caller; they do not consult the registry without a resource transport callback. Received-share and restored-data destinations require that callback. Node-local resource names without a routing owner are refused by the Node/Web transport rather than mapped to the current account.

  Keep new-user onboarding tied to constructor-supplied hosts or an explicit code-supplied sign-in override, independently of restored session hints; registered routes still take precedence. Bind hosting, policy delivery, publication and grant activation to the initiating service graph across asynchronous preparation, response validation and signing. Web wrapper calls refuse account/session replacement before dispatch, and static share receiving uses the verified parent and registry-routed share actor rather than the link's recorded host.

  Refuse redirects for credential- or body-bearing Core and Node requests, including encryption-network creation. Preserve typed routing failures and partial-write receipts, metadata and causes through delegation and sharing Result adapters rather than reporting a partial side effect as a generic network failure.

  The unauthenticated, bodyless replication-restoration `/info` hint preflight remains an explicit exception so local replica hydration does not wait for a registry lookup.

  Details: TC-2594

- 693676e: Space-hosting delegations carry an explicit expiration one UTC calendar year after creation, with February 29 clamped to February 28. A caller's `siweConfig.expirationTime` may shorten that lifetime; later values are clamped to the hosting tier. Node and browser SDKs apply the expiration before signing.

  Keep host message construction deferred without loading the shared policy module in the hosting chunk.

  Details: TC-2691

- 766d27a: Renewal restores verify the full bounded stamp history and can find an expired saved session on provider-free reload.

  Details: TC-2872

- 728b25c: Use OpenKey's advertised continuation API from the public signIn click to reserve one window before asynchronous preparation. Prepare, verify and complete the session with the request-pinned identity, preserving the configured manifest and validating the signed result before activation. Older clients and servers retain the existing authorization path.

  Reject noncanonical SIWE and ReCap encodings during OpenKey verification. Custom WASM bindings must provide the strict parseVerifiedRecapFromSiwe verifier for ReCap sign-in.

  Details: TC-2913

- 56df81d: Treat both production node names as one node for delegation validation while preserving configured hosts.

  Details: TC-2923, TC-2924

- b00ad0b: Reuse confirmed absence for browser registry data reads for up to 60 seconds. Registered routes, writes, revocations, share delivery, node identity, sign-in and any other lookup not marked as a data read refresh registry routing before each operation. Continue uncached when the optional cache cannot load.

  Details: TC-2987

- 163f986: Remove one non-public origin from `FIRST_PARTY_ORIGINS`. Pages served from that origin no longer receive implicit first-party bootstrap permissions at sign-in. All other first-party origins and Pages projects are unchanged.

  Details: TC-3030

- c2fde3d: Treat `https://tinycloud.one` and two native webview origins, `https://app.tinycloud.one` and `tinycloudone://app.tinycloud.one`, as first-party origins. Pages served from those exact origins receive the implicit first-party bootstrap permissions at sign-in, like the other first-party app origins. Subdomains, other ports, `http://`, other schemes and other casings are still treated as third-party.

  Details: TC-3030

- 5fe6cff: Issued-delegation queries now use the node's session-key delegation resource.

  Details: TC-712

- 273491d: `@tinycloud/share-envelope` exports `POLICY_ROOT_MAX_LIFETIME_SECONDS` (31 days, in seconds), the longest a proofless policy root may last and so the longest an addressed share can stay readable. `@tinycloud/sdk-core` and `@tinycloud/share-sdk` now import this one definition instead of each holding the same value; the signer's bound and its error message are unchanged.

  Details: TC-2234

- Updated dependencies [1c9206b]
- Updated dependencies [18288bf]
- Updated dependencies [f859fb3]
- Updated dependencies [649bb18]
- Updated dependencies [ccf3347]
- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
- Updated dependencies [593f051]
- Updated dependencies [c070c4b]
- Updated dependencies [e3cd63b]
- Updated dependencies [0080686]
- Updated dependencies [f4220cf]
- Updated dependencies [6010858]
- Updated dependencies [b00ad0b]
- Updated dependencies [163f986]
- Updated dependencies [c2fde3d]
- Updated dependencies [e3e4bd7]
- Updated dependencies [273491d]
- Updated dependencies [7266493]
  - @tinycloud/sdk-services@3.12.0
  - @tinycloud/share-sdk@1.5.0
  - @tinycloud/share-envelope@1.6.0
  - @tinycloud/bootstrap@2.9.0

## 3.12.0-beta.37

### Patch Changes

- c2fde3d: Treat `https://tinycloud.one` and two native webview origins, `https://app.tinycloud.one` and `tinycloudone://app.tinycloud.one`, as first-party origins. Pages served from those exact origins receive the implicit first-party bootstrap permissions at sign-in, like the other first-party app origins. Subdomains, other ports, `http://`, other schemes and other casings are still treated as third-party.

  Details: TC-3030

- Updated dependencies [c2fde3d]
  - @tinycloud/bootstrap@2.9.0-beta.2
  - @tinycloud/sdk-services@3.12.0-beta.37

## 3.12.0-beta.36

### Minor Changes

- f3df7de: A CLI sign-in whose approval returns an owner-signed renewal lease now checks the lease against the grant it renews, admits it at the node and saves it with the session. After the original grant ends, CLI commands and the MCP server's stdio mode restore that session through the node while the lease is live, and `tc auth status` shows that it renews until the lease ends. A lease that ended or was stopped asks for a new sign-in; a node that can't be reached is reported as a network error, not as an expired session. The CLI does not ask for a renewal yet.

  `@tinycloud/sdk-core/delegations/renewal-receipt` exports the lease verifier that Courier and the CLI share, and `@tinycloud/operations/profile` exports `restoreStoredSession` and `liveStoredLease`. Courier's renewal mismatch errors now say what didn't match and tell the owner to run `courier init` and approve again.

  Details: TC-2904

## 3.12.0-beta.35

### Minor Changes

- 6010858: Add opt-in wallet-owner-signed placement for native sharing envelopes. Receivers verify the share, space, destination and validity without publishing a registry entry; verified registry placement remains authoritative. Version-2 envelopes need an updated receiver. Managed OpenKey placement approval remains a separate integration.

  Details: TC-2937

### Patch Changes

- Updated dependencies [6010858]
  - @tinycloud/share-sdk@1.5.0-beta.5

## 3.12.0-beta.34

### Patch Changes

- 163f986: Remove one non-public origin from `FIRST_PARTY_ORIGINS`. Pages served from that origin no longer receive implicit first-party bootstrap permissions at sign-in. All other first-party origins and Pages projects are unchanged.

  Details: TC-3030

- Updated dependencies [163f986]
  - @tinycloud/bootstrap@2.9.0-beta.1
  - @tinycloud/sdk-services@3.12.0-beta.34

## 3.12.0-beta.33

### Patch Changes

- b00ad0b: Reuse confirmed absence for browser registry data reads for up to 60 seconds. Registered routes, writes, revocations, share delivery, node identity, sign-in and any other lookup not marked as a data read refresh registry routing before each operation. Continue uncached when the optional cache cannot load.

  Details: TC-2987

- Updated dependencies [b00ad0b]
  - @tinycloud/sdk-services@3.12.0-beta.33

## 3.12.0-beta.31

### Patch Changes

- 728b25c: Use OpenKey's advertised continuation API from the public signIn click to reserve one window before asynchronous preparation. Prepare, verify and complete the session with the request-pinned identity, preserving the configured manifest and validating the signed result before activation. Older clients and servers retain the existing authorization path.

  Reject noncanonical SIWE and ReCap encodings during OpenKey verification. Custom WASM bindings must provide the strict parseVerifiedRecapFromSiwe verifier for ReCap sign-in.

  Details: TC-2913

## 3.12.0-beta.30

### Minor Changes

- 85095e8: Courier looks each owner up in the location registry once per command instead of once per node call. A `watch --once` pass made 28 to 34 registry lookups for one owner, and `read` of a 344-entry thread made 698; each now makes one lookup per owner (for an owner with no registry record, one v2 and one v1).

  sdk-core adds an opt-in `verdictCache` option on `lookupOwnerRegistryVerdict`, `resolveRegistryResource` and `resolveFailClosedTinyCloudHosts`, and the entry point `@tinycloud/sdk-core/registry-verdict-cache` with `createRegistryVerdictCache()`, `REGISTRY_VERDICT_REGISTERED_TTL_MS`, `REGISTRY_VERDICT_UNREGISTERED_TTL_MS` and `REGISTRY_VERDICT_CACHE_MAX_ENTRIES`. node-sdk adds the `registryVerdictCache` option on `TinyCloudNode`.

  How the cache behaves:
  - It is keyed by owner DID and by the registry base the lookup fetches (host case and a default port don't matter), and concurrent lookups of one owner share one request. A registry URL with `?`, `#`, `@`, `\` or whitespace is refused.
  - It keeps a registered record and a confirmed absence (v2 and v1 both not found) for 60 seconds each, on a monotonic clock, so a revoked registration stops routing and a new one is seen within a minute. It holds at most 256 owners.
  - It never keeps an unavailable verdict, an outage fallback from saved settings or a failed lookup.
  - A verdict, kept or still in flight, is served to a client only if that client's own registry stores agree with it: a registered record only when the client already holds that exact sequence, or an absence only for an owner the client has no registration evidence for (no sequence marker, no saved settings). Otherwise the client looks the owner up itself, which raises its floor and saves its settings. A failed or unavailable lookup is shared with clients waiting on it as it is; an outage fallback from one client's saved settings is never served to another.
  - A route the record does not list, in routing or at sign-in, drops the owner's entry at once, and a refresh that finds no record drops the registered one.

  Without the option, every lookup asks the registry, as before.

  Courier gives every node it creates the same cache, registry sequence store and saved-settings store, so `send`, `read`, `inbox`, `watch`, `intake` and `outbox serve` share one lookup per owner. A long-running `watch`, `intake` or `outbox serve` looks an owner up again after those bounds.

  Details: TC-2970

## 3.12.0-beta.28

### Minor Changes

- 0080686: Encryption-network calls for the production node always use `https://tee.node.tinycloud.xyz`, the origin whose TLS terminates inside the node's TEE, even when the session's host is `https://node.tinycloud.xyz`. This covers network descriptors, decrypt, network create and revoke, named keys, sign-in activation of encryption resources, share network admin and recipient decrypt, and the CLI named-key preflight. These calls never fall back to the other name and refuse redirects. Other hosts, including self-hosted and local nodes, are unchanged. `@tinycloud/sdk-core` exports `endToEndNodeHost()` for this mapping.

  Named-key clients created by `createNamedKeyClient(node)` resolve each network's registry route, and refuse a node whose `/info` identity differs from the verified one (`NODE_IDENTITY_MISMATCH`). `NamedKeyClientConfig` gains an optional `resolveNode`.

  Network discovery consults the advisory well-known descriptor only when the node reports no network, and never for an owner with a registry record. A failed node lookup now returns `TRANSPORT_ERROR` instead of falling back to the advisory record.

  Details: TC-2923

### Patch Changes

- Updated dependencies [0080686]
  - @tinycloud/sdk-services@3.12.0-beta.28
  - @tinycloud/share-sdk@1.5.0-beta.4

## 3.12.0-beta.27

### Minor Changes

- f4220cf: Scope implicit sign-in bootstrap permissions to approved first-party page origins. Explicit bootstrap opt-out omits implicit account and capabilities-read rows; explicitly requested permissions remain intact. Third-party accounts with no registered route receive a setup-required error with the Home setup URL before signing.

  Details: TC-2931

### Patch Changes

- Updated dependencies [f4220cf]
  - @tinycloud/bootstrap@2.9.0-beta.0
  - @tinycloud/sdk-services@3.12.0-beta.27

## 3.12.0-beta.24

### Patch Changes

- 56df81d: Treat both production node names as one node for delegation validation while preserving configured hosts.

  Details: TC-2923, TC-2924

## 3.12.0-beta.23

### Patch Changes

- Updated dependencies [e3cd63b]
  - @tinycloud/share-envelope@1.6.0-beta.1
  - @tinycloud/share-sdk@1.5.0-beta.3

## 3.12.0-beta.22

### Minor Changes

- d4366f9: Expose verified SIWE ReCap proof CIDs and admit an already-signed owner renewal lease for an exact agent delegation through the lazy renewal subpath, without an agent private key. Ambiguous or malformed ReCap proof data is now refused.

  Return distinct renewal expiry/inactive error codes so clients can distinguish refusal from unavailable status.

  Keep renewal signature recovery inside its existing lazy web bundle so downstream bundlers do not scan declaration files as runtime modules.

  Details: TC-2904

## 3.12.0-beta.21

### Patch Changes

- 766d27a: Renewal restores verify the full bounded stamp history and can find an expired saved session on provider-free reload.

  Details: TC-2872

## 3.12.0-beta.20

### Patch Changes

- Updated dependencies [1c9206b]
  - @tinycloud/sdk-services@3.12.0-beta.20

## 3.12.0-beta.19

### Patch Changes

- 5fe6cff: Issued-delegation queries now use the node's session-key delegation resource.

  Details: TC-712

## 3.12.0-beta.18

### Patch Changes

- Updated dependencies [7266493]
  - @tinycloud/share-sdk@1.5.0-beta.2

## 3.12.0-beta.17

### Patch Changes

- 273491d: `@tinycloud/share-envelope` exports `POLICY_ROOT_MAX_LIFETIME_SECONDS` (31 days, in seconds), the longest a proofless policy root may last and so the longest an addressed share can stay readable. `@tinycloud/sdk-core` and `@tinycloud/share-sdk` now import this one definition instead of each holding the same value; the signer's bound and its error message are unchanged.

  Details: TC-2234

- Updated dependencies [e3e4bd7]
- Updated dependencies [273491d]
  - @tinycloud/share-envelope@1.6.0-beta.0
  - @tinycloud/share-sdk@1.5.0-beta.1

## 3.12.0-beta.16

### Patch Changes

- f859fb3: Restore persisted sessions from local state and initialize replication on demand. Explicit network KV reads bypass replica setup. Refresh browser hosting and panel grants after restore.

  Serialize panel-grant storage updates and sign-out cleanup so a delayed reactivation cannot overwrite a newly granted permission.

  Details: TC-2773

- Updated dependencies [f859fb3]
  - @tinycloud/sdk-services@3.12.0-beta.16

## 3.12.0-beta.14

### Patch Changes

- e50dd6c: Signing out now starts clearing the saved session before it waits for background cleanup, in the Node and browser SDKs. Storage-adapter interfaces are unchanged.

  Details: TC-2379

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

## 3.12.0-beta.12

### Patch Changes

- 693676e: Space-hosting delegations carry an explicit expiration one UTC calendar year after creation, with February 29 clamped to February 28. A caller's `siweConfig.expirationTime` may shorten that lifetime; later values are clamped to the hosting tier. Node and browser SDKs apply the expiration before signing.

  Keep host message construction deferred without loading the shared policy module in the hosting chunk.

  Details: TC-2691

## 3.12.0-beta.10

### Patch Changes

- Updated dependencies [593f051]
  - @tinycloud/sdk-services@3.12.0-beta.10

## 3.12.0-beta.9

### Minor Changes

- e409bef: Add explicit owner-authorized signed-v2 storage-settings publication through `publishLocationRecordV2` from `@tinycloud/sdk-core/registry-publication` and `tinycloud registry publish <space...> --server <url>`. The SDK entry is opt-in so publication code does not enter the Web root. Sign-in does not publish records automatically.

  Publish only explicitly selected memberships while preserving existing spaces, server mappings and the decryption service. Verify the owner's signature and destination identities, advance the accepted sequence, and refuse malformed absence, rollback and conflicting updates without automatic write retries. Refuse redirects on registry and identity requests.

  Preserve registration history across supported storage-settings formats without changing the existing routing policy.

  Show the full public result before confirmation and disclose that anyone who knows the account ID can look up its servers and plaintext space names. Agent keys cannot replace the owner's signing key. Successful CLI publication saves the verified local copy for inspection and the existing bounded outage policy; a local persistence failure after publication reports that remote publication already happened.

  Distinguish a successful change from an already-published no-op with JSON `changed: true` or `changed: false`. No-op output retains the public-lookup disclosure without a misleading change marker or an extra PUT. Interactive confirmation states that disclosure once.

  Details: TC-2657

## 3.12.0-beta.8

### Patch Changes

- c070c4b: Policy, delegation, sharing and identity calls from Node and Web SDK objects now use the same storage-server routing as data calls. When only some writes in a multi-space operation succeed, the result now reports each one instead of a generic network error. Core objects you create directly keep using the host you pass in.

  Details: TC-2594

- Updated dependencies [c070c4b]
  - @tinycloud/sdk-services@3.12.0-beta.8

## 3.12.0-beta.7

### Patch Changes

- Updated dependencies [18288bf]
  - @tinycloud/sdk-services@3.12.0-beta.7

## 3.12.0-beta.5

### Patch Changes

- 2139b24: Sign-in requests to OpenKey now include only the standard public members of the session key.

  Details: TC-2582

## 3.12.0-beta.4

### Patch Changes

- ccf3347: Refuse live routing when storage settings cannot be reached and none are saved on the device, instead of selecting a configured or default server. Preserve first-time onboarding after a reachable, genuine no-entry response and the existing verified-cache fallback strictly younger than one hour. Keep the registry-unavailable error code and provide a value-free explanation for the cold-device refusal.

  Compatibility: applications that previously continued on a default server during a cold outage must retry after storage settings are reachable. Offline session inspection remains local-only; this change does not add network access to restore or relax server-side verification.

  Preserve typed routing failures through vault deletion and listing instead of reporting missing keys or generic storage errors. Secret get, put, delete and list now share the value-free `REGISTRY_UNAVAILABLE` CLI projection for unreachable storage settings, including the cold-device explanation; genuine HTTP authorization refusals, missing keys and other storage failures retain their existing classification.

  Restore validated local replicas from the persisted session and host hints, retaining the existing capability check. Actual network operations still use current storage settings, including the cold-device refusal.

  Classify the explicit no-saved-settings refusal as offline for replica synchronization, after HTTP and authority denials. Complete local reads retain consent, installed-grant and committed-write checks; unverifiable settings and revocation signals still prevent stale local delivery.

  Details: TC-2481

- Updated dependencies [ccf3347]
  - @tinycloud/sdk-services@3.12.0-beta.4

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
  - @tinycloud/sdk-services@3.12.0-beta.3

## 3.11.1

### Patch Changes

- Sign-in requests to OpenKey now include only the standard public members of the session key.

  Details: TC-2582

## 3.11.0

### Minor Changes

- 75c0432: OpenKey authorization requests can say the user may change the session expiry. `TinyCloudAuthorizationRequestV1` gains an optional `expiryChangeable`, `diffImmutableSiweFields` gains an `allowExpirationChange` option that leaves only `expirationTime` out of the comparison (the default call still reports it), and the new `checkChangedExpiration` decides whether a changed signed expiry is acceptable. It refuses another changed immutable field, a missing or repeated `Expiration Time` line, an expiry within 60 seconds of now or not after `Issued At` / `Not Before`, an expiry past a given maximum, and an expiry more than 10 years away. It returns the refusal reason, or `null` to accept. `@openkey/sdk` >= 0.13.0 (beta: 0.13.0-beta.0) forwards `expiryChangeable`; 0.12.x ignores it.

  `checkChangedExpiration` also refuses a non-finite `now` or `maxExpiresAt`, refuses a signed `Expiration Time` line that is not in canonical form (CR or CRLF, a separator other than one space, trailing characters, or after `Resources:`), and names the latest allowed time when it refuses for `maxExpiresAt`. Call it only after the message was parsed and its signature verified with `SiweMessage`.

  Details: TC-2276

  Update: the 10-year limit was removed in a later change; the only upper limits are year 9999 for a signed message and 2255 for a delegation signed by the session key.

- cb0c6ce: The 10-year ceiling on lifetimes is gone. `EXPIRY.MAX_MS` is removed from the `EXPIRY` export (breaking for any code that read it; nothing in this repository or the other TinyCloud repositories did). In its place the SDK knows the two limits that are technical, with dates:
  - `MAX_SIWE_EXPIRY_MS` (9999-12-31T23:59:59Z): the latest expiry a wallet-signed sign-in message can carry, because it writes times with a four-digit year. This covers sessions, owner delegations and an expiry the user changes in OpenKey.
  - `MAX_UCAN_EXPIRY_MS` (2255-06-05T23:47:34Z): the latest expiry a token signed by the session key can carry (`delegateTo`, agent and share delegations), because the WASM builder stops there. A session itself can still be signed to 9999.

  `technicalExpiryRefusal(expiresAt, "siwe" | "ucan")` returns a plain, dated reason (or `null`) and `assertExpiryWithinTechnicalLimit` throws it. Both also refuse an invalid Date, `NaN` and `Infinity`, which would otherwise surface as `RangeError: Invalid time value`.

  `checkChangedExpiration` (the OpenKey changed-expiry check) now refuses an expiry later than 9999-12-31 with `expiry is later than 9999-12-31, the latest date a TinyCloud signed message can carry; choose an earlier expiry` instead of `more than 10 years away`. Every other rule is unchanged: a valid timestamp, more than 60 seconds from now, after `Issued At` and `Not Before`, and not after `maxExpiresAt`.

  Details: TC-2272

### Patch Changes

- Updated dependencies [dc48089]
  - @tinycloud/sdk-services@3.11.0

## 3.11.0-beta.2

### Patch Changes

- Updated dependencies [dc48089]
  - @tinycloud/sdk-services@3.11.0-beta.2

## 3.11.0-beta.1

### Minor Changes

- cb0c6ce: The 10-year ceiling on lifetimes is gone. `EXPIRY.MAX_MS` is removed from the `EXPIRY` export (breaking for any code that read it; nothing in this repository or the other TinyCloud repositories did). In its place the SDK knows the two limits that are technical, with dates:
  - `MAX_SIWE_EXPIRY_MS` (9999-12-31T23:59:59Z): the latest expiry a wallet-signed sign-in message can carry, because it writes times with a four-digit year. This covers sessions, owner delegations and an expiry the user changes in OpenKey.
  - `MAX_UCAN_EXPIRY_MS` (2255-06-05T23:47:34Z): the latest expiry a token signed by the session key can carry (`delegateTo`, agent and share delegations), because the WASM builder stops there. A session itself can still be signed to 9999.

  `technicalExpiryRefusal(expiresAt, "siwe" | "ucan")` returns a plain, dated reason (or `null`) and `assertExpiryWithinTechnicalLimit` throws it. Both also refuse an invalid Date, `NaN` and `Infinity`, which would otherwise surface as `RangeError: Invalid time value`.

  `checkChangedExpiration` (the OpenKey changed-expiry check) now refuses an expiry later than 9999-12-31 with `expiry is later than 9999-12-31, the latest date a TinyCloud signed message can carry; choose an earlier expiry` instead of `more than 10 years away`. Every other rule is unchanged: a valid timestamp, more than 60 seconds from now, after `Issued At` and `Not Before`, and not after `maxExpiresAt`.

  Details: TC-2272

## 3.11.0-beta.0

### Minor Changes

- 75c0432: OpenKey authorization requests can say the user may change the session expiry. `TinyCloudAuthorizationRequestV1` gains an optional `expiryChangeable`, `diffImmutableSiweFields` gains an `allowExpirationChange` option that leaves only `expirationTime` out of the comparison (the default call still reports it), and the new `checkChangedExpiration` decides whether a changed signed expiry is acceptable. It refuses another changed immutable field, a missing or repeated `Expiration Time` line, an expiry within 60 seconds of now or not after `Issued At` / `Not Before`, an expiry past a given maximum, and an expiry more than 10 years away. It returns the refusal reason, or `null` to accept. `@openkey/sdk` >= 0.13.0 (beta: 0.13.0-beta.0) forwards `expiryChangeable`; 0.12.x ignores it.

  `checkChangedExpiration` also refuses a non-finite `now` or `maxExpiresAt`, refuses a signed `Expiration Time` line that is not in canonical form (CR or CRLF, a separator other than one space, trailing characters, or after `Resources:`), and names the latest allowed time when it refuses for `maxExpiresAt`. Call it only after the message was parsed and its signature verified with `SiweMessage`.

  Details: TC-2276

## 3.10.0

### Patch Changes

- 7f81a1d: `revokeShare` on an addressed share now asks the adapter for every root the share created, the enforcement root and then the policy root, in one call, whatever `scope` says (`scope` now applies to bearer shares only). The result lists each root with what happened to it in a new `roots` field: `revoked`, or, for the policy-authority root only, `left-live` with its `expiresAt` when the adapter chose not to revoke it (`revokePolicyRoot` may now resolve `"left-live"` for that root). The share counts as revoked only when no root failed and at least one was revoked; otherwise `revokeShare` tries every root and throws the new `ShareRevocationIncompleteError` (`revoked`, `failed`), leaving the record unrevoked so a retry can finish. A `revokePolicyRoot` adapter must resolve for a root the Node already holds a revocation for. `@tinycloud/sdk-core` re-exports `ShareRevocationIncompleteError` and the new types. `tinycloud share revoke` revokes both roots, reports an incomplete revocation as `REVOCATION_INCOMPLETE`, and treats the Node's `root-revocation-irreversible` answer on a retry as already revoked.

  Details: TC-2337

- Updated dependencies [1d688b3]
- Updated dependencies [7f81a1d]
  - @tinycloud/share-envelope@1.5.0
  - @tinycloud/share-sdk@1.4.4
  - @tinycloud/sdk-services@3.8.3

## 3.10.0-beta.2

### Patch Changes

- 7f81a1d: `revokeShare` on an addressed share now asks the adapter for every root the share created, the enforcement root and then the policy root, in one call, whatever `scope` says (`scope` now applies to bearer shares only). The result lists each root with what happened to it in a new `roots` field: `revoked`, or, for the policy-authority root only, `left-live` with its `expiresAt` when the adapter chose not to revoke it (`revokePolicyRoot` may now resolve `"left-live"` for that root). The share counts as revoked only when no root failed and at least one was revoked; otherwise `revokeShare` tries every root and throws the new `ShareRevocationIncompleteError` (`revoked`, `failed`), leaving the record unrevoked so a retry can finish. A `revokePolicyRoot` adapter must resolve for a root the Node already holds a revocation for. `@tinycloud/sdk-core` re-exports `ShareRevocationIncompleteError` and the new types. `tinycloud share revoke` revokes both roots, reports an incomplete revocation as `REVOCATION_INCOMPLETE`, and treats the Node's `root-revocation-irreversible` answer on a retry as already revoked.

  Details: TC-2337

- Updated dependencies [7f81a1d]
  - @tinycloud/share-sdk@1.4.4-beta.1

## 3.10.0-beta.1

### Patch Changes

- Updated dependencies [1d688b3]
  - @tinycloud/share-envelope@1.5.0-beta.0
  - @tinycloud/share-sdk@1.4.4-beta.0

## 3.9.1

### Patch Changes

- 8d278fb: A manifest entry on the default network's `share/` prefix may carry `key.create` beside `decrypt`, so one sign-in can create the per-share keys an addressed share is encrypted under. The owner address must be EIP-55 checksummed. Everything else stays refused: `key.create` on a whole network, on any other prefix or on an exact key (that is the runtime request), any other action on the share prefix, and a non-default network. A runtime request for `key.create` still names one exact key.

  Details: TC-2242

- Updated dependencies [e8d42b5]
  - @tinycloud/share-sdk@1.4.3
  - @tinycloud/sdk-services@3.8.2

## 3.9.1-beta.0

### Patch Changes

- 8d278fb: A manifest entry on the default network's `share/` prefix may carry `key.create` beside `decrypt`, so one sign-in can create the per-share keys an addressed share is encrypted under. The owner address must be EIP-55 checksummed. Everything else stays refused: `key.create` on a whole network, on any other prefix or on an exact key (that is the runtime request), any other action on the share prefix, and a non-default network. A runtime request for `key.create` still names one exact key.

  Details: TC-2242

- Updated dependencies [e8d42b5]
  - @tinycloud/share-sdk@1.4.3-beta.0

## 3.9.0

### Minor Changes

- 614c1c2: `@tinycloud/sdk-core/held-credentials` now exports `verifyHeldEmailCredential`, `selectDisclosures`, `sdHash`, and the `HeldEmailCredentialOptions` type. `verifyHeldEmailCredential` verifies a held email SD-JWT on its own, without a presentation proof or nonce, and checks that the credential subject is the authenticated owner. `sdHash` returns the base64url SHA-256 of the SD-JWT text, and `selectDisclosures` keeps only the named disclosures.

  Details: TC-1454

- a9bc978: The SDK can acquire a `tinycloud.email-held/v1` credential from the witness, for a caller that opts in per call. Nothing is enabled by default: the held profile stays disabled, and a call without `allowHeldProfile: true` is refused `PROFILE_UNAVAILABLE` before any request. `@tinycloud/node-sdk`: `acquireEmailProof`, `requestEmailProofCode` and `completeEmailProof` take `allowHeldProfile: true`; the holder is a canonical `did:pkh:eip155:1` (EIP-55) account with `EIP191`; the address is trimmed, refused if non-ASCII, lowercased and checked against the witness's rules (`ADDRESS_INVALID` before any request); the account binding the witness serves is checked against the SDK's own values before the wallet is asked to sign; the result is verified with the held verifier against the pinned issuer and cross-checked against the request. New public error code `CLIENT_CLOCK_SKEW` (not recoverable; default message "Your device clock is more than 5 minutes behind. Correct it and try again."): a device clock more than 5 minutes behind the witness is refused after the create call and before the code is mailed. `DESCRIPTOR_MISMATCH` and `UNSUPPORTED_VERSION` from the witness map to `PROFILE_UNAVAILABLE`. `EmailProofResult.verified` is now the ticket or the held verifier's result (`isTicketEmailProofResult` narrows it), and `EMAIL_PROOF_PINS` is exported from `@tinycloud/node-sdk/credentials`. `@tinycloud/sdk-core`: the credential descriptor and holder binding accept the held account shape next to the ticket shape (`AccountHolderBinding`, `TicketHolderBinding`, `ACCOUNT_HOLDER_BINDING_DOMAIN`). `@tinycloud/web-sdk`: `createAccountHolderSigner` signs only an exact held account binding for its own account and refuses any other bytes with `HOLDER_INVALID` before the wallet is called; `acquireHeldCredential` takes `allowHeldProfile`, checks that the issuer policy accepts the pinned issuer and reads the member's storage strictly before any request (a failed read is `OFFLINE`), and stores at `max(client time, credential iat)`. `@tinycloud/courier` stores ticket credentials only (a held result is refused there).

  Only the email-proof functions (and the held source that forwards their `allowHeldProfile: true`) reach the held profile. `OpenCredentialsHttpTransport` (constructor option) and `interpretCredentialFlow` (input) refuse an account-bound descriptor with `UNSUPPORTED_PROFILE`, before any request, unless called with `allowAccountSubject: true`. That is a public option of both; the SDK's own callers pass it only for the held profile, after the per-call opt-in was accepted. The `CredentialsService` operations (`acquire`, `ensure`, `verify`) refuse a held requirement or descriptor with `UNSUPPORTED_PROFILE` and `publishEmailShareV3` refuses it; `validateCredentialFlowDescriptor` stays shape-only. A held request that stopped after a failed wallet prompt (`SIGNATURE_REJECTED`, recoverable, the pending kept) or a failed notice (`ISSUER_UNAVAILABLE`) is retried with the same pending: the SDK reads the binding again and checks it, does not ask the wallet again after the signature was accepted, and mails no second code. On the retry the `jti` of the binding is format-checked only (contract addendum A3): a witness that serves a different `jti` is detected only when the credential disagrees with it, after the notice was sent. The file pending store persists a held request's non-secret `serverExpiresAt` (a ticket file is unchanged) and adds no other secret. `HELD_ACCOUNT_BINDING_PINS` (exported from `@tinycloud/node-sdk/credentials`) holds the static fields of the account binding; the create request, the binding checks and the web-sdk account signer all use it, and the signer refuses a binding with free text in any field. In `@tinycloud/web-sdk` the account signer copies its input once and decodes it strictly (a byte-order mark is refused); a cache miss without the opt-in is `PROFILE_UNAVAILABLE`. `email-publish-v3` refuses a descriptor that is not a ticket descriptor.

  Details: TC-2254

### Patch Changes

- 614c1c2: Held credentials for the claim screen. `@tinycloud/sdk-core/held-credentials` adds `buildHeldPresentationSiwe` and `checkReturnedPresentation`, and `verifyHeldEmailCredential` now also returns the signed `issuedAt`. `@tinycloud/web-sdk/credentials` now exports `createAccountHolderSigner`, `storeHeldCredential`, `findHeldCredential`, `acquireHeldCredential` and a new `listHeldEmailCredentials`, which returns all of one account's valid held email credentials: owner only; expired, revoked, unverifiable and within-10-minutes-of-expiry records are left out (the same margin as `findHeldCredential`); newest `issuedAt` first. That entry now imports `@tinycloud/sdk-core` instead of bundling a copy, so parse the issuer set with `parseIssuerSet` from `@tinycloud/sdk-core/held-credentials` and `CredentialError` is sdk-core's own class. `HeldMatch` gains `recordId`, `email`, `issuedAt`, `expiresAt` and `issuer`, all read from the re-verified credential. `@tinycloud/node-sdk` keeps the held profile disabled and no longer resumes a pending code request of another profile for the same address.

  Details: TC-1454

- 9758dfd: A held-credential storage call the app session may not make is now `CredentialError` code `PERMISSION_DENIED`, not `OFFLINE`: `listHeldEmailCredentials`, `findHeldCredential`, `deleteHeldCredential`, `pruneHeldCredentials` and `acquireHeldCredential`'s read of the store throw it when kv answers 401 or 403 (`This app can't read held credentials: the session may lack kv get and list on v1/held/ (skipPrefix), or may need to sign in again.`, or the same shape for delete with kv del; the node answers 401 both for a missing capability and for a stale session, so the text names both). The decision reads the typed kv error status, never its message text; a real network failure stays `OFFLINE`, and a failed write after a successful issue stays `VERIFIED_NOT_SAVED` (a write or read-back refused by kv 401/403 adds the fixed marker `details.state === "permission_denied"`, nothing else from the kv error). `PERMISSION_DENIED` is an additive code in `@tinycloud/sdk-core`'s `CredentialErrorCode` and is not recoverable by retrying. `findHeldCredential` still reads a failed list that is not a permission failure as "not found". `@tinycloud/web-sdk` `CREDENTIALS.md` now lists the manifest grant the held functions need (`tinycloud.kv` get, list, put, del on `v1/held/`, `skipPrefix: true`). `@tinycloud/node-sdk`: the local refusal of the disabled held profile (`PROFILE_UNAVAILABLE`, no witness contacted) now says "This SDK build doesn't enable the email verification profile."; the code is unchanged, and the witness-side `PROFILE_UNAVAILABLE` keeps "The witness does not offer the email verification profile.". `@tinycloud/web-sdk`: the account signer's refusals of its input (`HOLDER_INVALID`, 0 sign calls, behaviour unchanged) now say "The wallet signer signs only the exact account binding for this request." instead of the generic "Holder must be a did:key Ed25519 identifier."; the refusal of a non-mainnet-account did and of a bad signature returned by the wallet keep the shared text, and so does the did:key holder refusal in `@tinycloud/node-sdk`.

  Details: TC-1454

- Updated dependencies [5e47629]
- Updated dependencies [b0da170]
- Updated dependencies [853774e]
  - @tinycloud/share-envelope@1.4.1
  - @tinycloud/share-sdk@1.4.2
  - @tinycloud/sdk-services@3.8.1

## 3.9.0-beta.8

### Patch Changes

- Updated dependencies [b0da170]
  - @tinycloud/share-envelope@1.4.1-beta.1
  - @tinycloud/share-sdk@1.4.2-beta.2

## 3.9.0-beta.5

### Patch Changes

- 9758dfd: A held-credential storage call the app session may not make is now `CredentialError` code `PERMISSION_DENIED`, not `OFFLINE`: `listHeldEmailCredentials`, `findHeldCredential`, `deleteHeldCredential`, `pruneHeldCredentials` and `acquireHeldCredential`'s read of the store throw it when kv answers 401 or 403 (`This app can't read held credentials: the session may lack kv get and list on v1/held/ (skipPrefix), or may need to sign in again.`, or the same shape for delete with kv del; the node answers 401 both for a missing capability and for a stale session, so the text names both). The decision reads the typed kv error status, never its message text; a real network failure stays `OFFLINE`, and a failed write after a successful issue stays `VERIFIED_NOT_SAVED` (a write or read-back refused by kv 401/403 adds the fixed marker `details.state === "permission_denied"`, nothing else from the kv error). `PERMISSION_DENIED` is an additive code in `@tinycloud/sdk-core`'s `CredentialErrorCode` and is not recoverable by retrying. `findHeldCredential` still reads a failed list that is not a permission failure as "not found". `@tinycloud/web-sdk` `CREDENTIALS.md` now lists the manifest grant the held functions need (`tinycloud.kv` get, list, put, del on `v1/held/`, `skipPrefix: true`). `@tinycloud/node-sdk`: the local refusal of the disabled held profile (`PROFILE_UNAVAILABLE`, no witness contacted) now says "This SDK build doesn't enable the email verification profile."; the code is unchanged, and the witness-side `PROFILE_UNAVAILABLE` keeps "The witness does not offer the email verification profile.". `@tinycloud/web-sdk`: the account signer's refusals of its input (`HOLDER_INVALID`, 0 sign calls, behaviour unchanged) now say "The wallet signer signs only the exact account binding for this request." instead of the generic "Holder must be a did:key Ed25519 identifier."; the refusal of a non-mainnet-account did and of a bad signature returned by the wallet keep the shared text, and so does the did:key holder refusal in `@tinycloud/node-sdk`.

  Details: TC-1454

## 3.9.0-beta.4

### Minor Changes

- a9bc978: The SDK can acquire a `tinycloud.email-held/v1` credential from the witness, for a caller that opts in per call. Nothing is enabled by default: the held profile stays disabled, and a call without `allowHeldProfile: true` is refused `PROFILE_UNAVAILABLE` before any request. `@tinycloud/node-sdk`: `acquireEmailProof`, `requestEmailProofCode` and `completeEmailProof` take `allowHeldProfile: true`; the holder is a canonical `did:pkh:eip155:1` (EIP-55) account with `EIP191`; the address is trimmed, refused if non-ASCII, lowercased and checked against the witness's rules (`ADDRESS_INVALID` before any request); the account binding the witness serves is checked against the SDK's own values before the wallet is asked to sign; the result is verified with the held verifier against the pinned issuer and cross-checked against the request. New public error code `CLIENT_CLOCK_SKEW` (not recoverable; default message "Your device clock is more than 5 minutes behind. Correct it and try again."): a device clock more than 5 minutes behind the witness is refused after the create call and before the code is mailed. `DESCRIPTOR_MISMATCH` and `UNSUPPORTED_VERSION` from the witness map to `PROFILE_UNAVAILABLE`. `EmailProofResult.verified` is now the ticket or the held verifier's result (`isTicketEmailProofResult` narrows it), and `EMAIL_PROOF_PINS` is exported from `@tinycloud/node-sdk/credentials`. `@tinycloud/sdk-core`: the credential descriptor and holder binding accept the held account shape next to the ticket shape (`AccountHolderBinding`, `TicketHolderBinding`, `ACCOUNT_HOLDER_BINDING_DOMAIN`). `@tinycloud/web-sdk`: `createAccountHolderSigner` signs only an exact held account binding for its own account and refuses any other bytes with `HOLDER_INVALID` before the wallet is called; `acquireHeldCredential` takes `allowHeldProfile`, checks that the issuer policy accepts the pinned issuer and reads the member's storage strictly before any request (a failed read is `OFFLINE`), and stores at `max(client time, credential iat)`. `@tinycloud/courier` stores ticket credentials only (a held result is refused there).

  Only the email-proof functions (and the held source that forwards their `allowHeldProfile: true`) reach the held profile. `OpenCredentialsHttpTransport` (constructor option) and `interpretCredentialFlow` (input) refuse an account-bound descriptor with `UNSUPPORTED_PROFILE`, before any request, unless called with `allowAccountSubject: true`. That is a public option of both; the SDK's own callers pass it only for the held profile, after the per-call opt-in was accepted. The `CredentialsService` operations (`acquire`, `ensure`, `verify`) refuse a held requirement or descriptor with `UNSUPPORTED_PROFILE` and `publishEmailShareV3` refuses it; `validateCredentialFlowDescriptor` stays shape-only. A held request that stopped after a failed wallet prompt (`SIGNATURE_REJECTED`, recoverable, the pending kept) or a failed notice (`ISSUER_UNAVAILABLE`) is retried with the same pending: the SDK reads the binding again and checks it, does not ask the wallet again after the signature was accepted, and mails no second code. On the retry the `jti` of the binding is format-checked only (contract addendum A3): a witness that serves a different `jti` is detected only when the credential disagrees with it, after the notice was sent. The file pending store persists a held request's non-secret `serverExpiresAt` (a ticket file is unchanged) and adds no other secret. `HELD_ACCOUNT_BINDING_PINS` (exported from `@tinycloud/node-sdk/credentials`) holds the static fields of the account binding; the create request, the binding checks and the web-sdk account signer all use it, and the signer refuses a binding with free text in any field. In `@tinycloud/web-sdk` the account signer copies its input once and decodes it strictly (a byte-order mark is refused); a cache miss without the opt-in is `PROFILE_UNAVAILABLE`. `email-publish-v3` refuses a descriptor that is not a ticket descriptor.

  Details: TC-2254

## 3.9.0-beta.3

### Minor Changes

- 614c1c2: `@tinycloud/sdk-core/held-credentials` now exports `verifyHeldEmailCredential`, `selectDisclosures`, `sdHash`, and the `HeldEmailCredentialOptions` type. `verifyHeldEmailCredential` verifies a held email SD-JWT on its own, without a presentation proof or nonce, and checks that the credential subject is the authenticated owner. `sdHash` returns the base64url SHA-256 of the SD-JWT text, and `selectDisclosures` keeps only the named disclosures.

  Details: TC-1454

### Patch Changes

- 614c1c2: Held credentials for the claim screen. `@tinycloud/sdk-core/held-credentials` adds `buildHeldPresentationSiwe` and `checkReturnedPresentation`, and `verifyHeldEmailCredential` now also returns the signed `issuedAt`. `@tinycloud/web-sdk/credentials` now exports `createAccountHolderSigner`, `storeHeldCredential`, `findHeldCredential`, `acquireHeldCredential` and a new `listHeldEmailCredentials`, which returns all of one account's valid held email credentials: owner only; expired, revoked, unverifiable and within-10-minutes-of-expiry records are left out (the same margin as `findHeldCredential`); newest `issuedAt` first. That entry now imports `@tinycloud/sdk-core` instead of bundling a copy, so parse the issuer set with `parseIssuerSet` from `@tinycloud/sdk-core/held-credentials` and `CredentialError` is sdk-core's own class. `HeldMatch` gains `recordId`, `email`, `issuedAt`, `expiresAt` and `issuer`, all read from the re-verified credential. `@tinycloud/node-sdk` keeps the held profile disabled and no longer resumes a pending code request of another profile for the same address.

  Details: TC-1454

## 3.8.1-beta.2

### Patch Changes

- Updated dependencies [853774e]
  - @tinycloud/share-sdk@1.4.2-beta.1

## 3.8.1-beta.1

### Patch Changes

- Updated dependencies [5e47629]
  - @tinycloud/share-envelope@1.4.1-beta.0
  - @tinycloud/share-sdk@1.4.2-beta.0

## 3.8.0

### Minor Changes

- e740a6d: A session key can list and revoke the delegations it issued. `DelegationManager.query({ direction: "issued" })` sends one invocation signed by the session's own did:key (capability `tinycloud.delegation/list` on `<did>/delegation`, no proof) and returns the schema-2 page; it needs `delegation-issued-query-v1` in the node's `/info` features and otherwise answers `UNSUPPORTED_OPERATION` ("This node doesn't support listing issued delegations yet"). `queryAllIssued()` follows `nextCursor` until it is absent (pages are ordered by delegation id and may be short). `revokeIssued(cid)` revokes a delegation the key issued with a revocation signed by that key and no proof; revoking an already revoked delegation succeeds, a plain-text 403 is `PERMISSION_DENIED` with the node's message, a 400 invalid cursor is `INVALID_CURSOR`, and a 503 is `CHAIN_TOO_DEEP` (retryable). `TinyCloudNode` wires the session-key signer (`DelegationManagerConfig.sessionInvocationSigner`).

  Details: TC-2132

- c541786: Manifests can declare named keys in the app's key namespace, with an optional `keys_app_id`. Sign-in includes the declared key permissions when the node supports named keys, prepares creatable key paths, and exposes the signed-in named-key client through `keys`.

  Details: TC-1977

- 4a19c47: Signing out erases the local copy before `signOut()` resolves: the browser replica database is deleted under the origin gate lock after the deny commit, and the same erase runs when a different account signs in on a live session. The deny floor and logout marker in `localStorage` are kept.

  If the delete is blocked or the deny kept the keys (`marker`, `unguarded`), the erase is retried three times in total (150 ms, then 450 ms apart), the logout marker makes the next load finish it, and `signOut()` still resolves for `marker`. `unguarded` still rejects, now with `code: "REPLICA_PURGE_FAILED"` unless the erase completed. After the retries `replica.purge.failed` fires (`TinyCloudWeb.on` / `TinyCloudNode.on`) with `trigger`, a typed `reason` and `retryNow`.

  `tcw.replication.purgeLocalCopy()` runs the erase on demand and returns `{ ok: true }` or `{ ok: false, retryNow }`; it never touches a live session. New exported types: `ReplicaPurgeFailedEvent`, `ReplicaPurgeLocalCopyResult`, `ReplicaPurgeTrigger`, `ReplicaLocalEraseOutcome`, `ReplicaPurgeError`. `ReplicaLifecycleGate` gains the optional browser method `eraseLocalCopy`.

  A restore with replication configured and no wallet provider stays gated, now with the gate reason `wallet_provider_required` instead of `gate_unavailable`. A read-only provider (silent `eth_accounts`, signing methods that throw) still restores.

  Details: TC-1888

- 2789240: Replication accepts `syncScope: "prefixes"`, which keeps kv/sync on the declared prefixes at sign-in instead of widening to a root entry that covers them.

  Details: TC-2043

### Patch Changes

- 49f3665: The issued-delegation code (the `direction: "issued"` query and its paging, `queryAllIssued`, `revokeIssued`, the 401/403/400/503 mapping) is its own module, exported as `@tinycloud/sdk-core/delegations/issued`. `DelegationManager.query({ direction: "issued" })`, `queryAllIssued` and `revokeIssued` keep their signatures and results and load that module with a dynamic `import()` on first use. `@tinycloud/web-sdk` builds it as the lazy chunk `delegations-issued.mjs` / `delegations-issued.cjs` next to `index.*` and `credentials.*`, so those bundles carry only the loader.

  Details: TC-2132

- e424ba9: Include `siweConfig.resources` recipients-declaration URIs in ordinary, external/OpenKey and bootstrap SIWE preparation. This option accepts `urn:tinycloud:recipients:<base64url>` with an unpadded base64url payload. The original ReCap stays last and unchanged, and completion retains the exact signed message. An absent or empty resource list leaves preparation unchanged.

  Align shared ReCap extraction with complete resource values in the SIWE resources section.

  Details: TC-2230

- 812a818: Publish new CLI email shares as signed V3 Policy/v2 envelopes inside current v4 Share link records, with a unique exact `default/share/<shareId>` encryption key, a path-bound policy, and a committed email credential requirement. The `builtin:share-publishing` paste approval requests decrypt only for the owner's default-network `share/` prefix; device authorization and `enable share` omit decrypt. Existing V2 envelopes retain their read path.

  Details: TC-2177

- 44c439a: The settings panel's background reads only go out when the session holds the ability they need. The account index read, the delegation query (account space, then the session's own space) and the storage status read are each checked against the session's ReCap first; a read the session cannot make is not sent and shows as unavailable or needing permission. An account read refused with 401 or 403 is not retried; other failures keep their single retry. `DelegationManager.query` takes an optional second argument `{ spaces }` that sets which spaces the query is signed for. Sessions that hold the abilities make the same requests as before.

  Details: TC-2038

- f167805: Allow `delegateTo` to issue an exact named-key decrypt resource when the signed session grants that key. The manifest permission rules remain the same.

  Details: TC-2140

- 9fb359a: Allow explicit runtime permission requests to create one exact `share/<id>` named key on the current owner's default encryption network. Validate the owner, resource and action before consent, bind approval to the same signed session, and activate only the requested key-create authority. Native shells without a supported permission-request path refuse rather than falling back to a web signer. Static manifests and native authority ceilings are unchanged.

  Keep runtime permission approval bound to the captured session key through signing and activation.

  Details: TC-2192

- Updated dependencies [19048ec]
- Updated dependencies [92e4bd0]
- Updated dependencies [e839be0]
- Updated dependencies [812a818]
- Updated dependencies [0b024c2]
- Updated dependencies [7b22f61]
- Updated dependencies [4a19c47]
- Updated dependencies [2789240]
- Updated dependencies [3daddbb]
- Updated dependencies [a83e55c]
  - @tinycloud/share-envelope@1.4.0
  - @tinycloud/sdk-services@3.8.0
  - @tinycloud/share-sdk@1.4.1

## 3.8.0-beta.23

### Patch Changes

- Updated dependencies [e839be0]
  - @tinycloud/share-sdk@1.4.1-beta.4

## 3.8.0-beta.22

### Patch Changes

- Updated dependencies [a83e55c]
  - @tinycloud/sdk-services@3.8.0-beta.22

## 3.8.0-beta.21

### Patch Changes

- 9fb359a: Allow explicit runtime permission requests to create one exact `share/<id>` named key on the current owner's default encryption network. Validate the owner, resource and action before consent, bind approval to the same signed session, and activate only the requested key-create authority. Native shells without a supported permission-request path refuse rather than falling back to a web signer. Static manifests and native authority ceilings are unchanged.

  Keep runtime permission approval bound to the captured session key through signing and activation.

  Details: TC-2192

## 3.8.0-beta.20

### Patch Changes

- e424ba9: Include `siweConfig.resources` recipients-declaration URIs in ordinary, external/OpenKey and bootstrap SIWE preparation. This option accepts `urn:tinycloud:recipients:<base64url>` with an unpadded base64url payload. The original ReCap stays last and unchanged, and completion retains the exact signed message. An absent or empty resource list leaves preparation unchanged.

  Align shared ReCap extraction with complete resource values in the SIWE resources section.

  Details: TC-2230

## 3.8.0-beta.19

### Patch Changes

- Updated dependencies [19048ec]
  - @tinycloud/share-envelope@1.4.0-beta.2
  - @tinycloud/share-sdk@1.4.1-beta.3

## 3.8.0-beta.18

### Patch Changes

- Updated dependencies [3daddbb]
  - @tinycloud/sdk-services@3.8.0-beta.18

## 3.8.0-beta.17

### Patch Changes

- Updated dependencies [0b024c2]
  - @tinycloud/share-sdk@1.4.1-beta.2

## 3.8.0-beta.16

### Patch Changes

- 812a818: Publish new CLI email shares as signed V3 Policy/v2 envelopes inside current v4 Share link records, with a unique exact `default/share/<shareId>` encryption key, a path-bound policy, and a committed email credential requirement. The `builtin:share-publishing` paste approval requests decrypt only for the owner's default-network `share/` prefix; device authorization and `enable share` omit decrypt. Existing V2 envelopes retain their read path.

  Details: TC-2177

- Updated dependencies [812a818]
  - @tinycloud/sdk-services@3.8.0-beta.16
  - @tinycloud/share-envelope@1.3.1-beta.1
  - @tinycloud/share-sdk@1.4.1-beta.1

## 3.8.0-beta.15

### Patch Changes

- f167805: Allow `delegateTo` to issue an exact named-key decrypt resource when the signed session grants that key. The manifest permission rules remain the same.

  Details: TC-2140

## 3.8.0-beta.14

### Minor Changes

- e740a6d: A session key can list and revoke the delegations it issued. `DelegationManager.query({ direction: "issued" })` sends one invocation signed by the session's own did:key (capability `tinycloud.delegation/list` on `<did>/delegation`, no proof) and returns the schema-2 page; it needs `delegation-issued-query-v1` in the node's `/info` features and otherwise answers `UNSUPPORTED_OPERATION` ("This node doesn't support listing issued delegations yet"). `queryAllIssued()` follows `nextCursor` until it is absent (pages are ordered by delegation id and may be short). `revokeIssued(cid)` revokes a delegation the key issued with a revocation signed by that key and no proof; revoking an already revoked delegation succeeds, a plain-text 403 is `PERMISSION_DENIED` with the node's message, a 400 invalid cursor is `INVALID_CURSOR`, and a 503 is `CHAIN_TOO_DEEP` (retryable). `TinyCloudNode` wires the session-key signer (`DelegationManagerConfig.sessionInvocationSigner`).

  Details: TC-2132

### Patch Changes

- 49f3665: The issued-delegation code (the `direction: "issued"` query and its paging, `queryAllIssued`, `revokeIssued`, the 401/403/400/503 mapping) is its own module, exported as `@tinycloud/sdk-core/delegations/issued`. `DelegationManager.query({ direction: "issued" })`, `queryAllIssued` and `revokeIssued` keep their signatures and results and load that module with a dynamic `import()` on first use. `@tinycloud/web-sdk` builds it as the lazy chunk `delegations-issued.mjs` / `delegations-issued.cjs` next to `index.*` and `credentials.*`, so those bundles carry only the loader.

  Details: TC-2132

## 3.8.0-beta.9

### Patch Changes

- Updated dependencies [92e4bd0]
  - @tinycloud/sdk-services@3.8.0-beta.9

## 3.8.0-beta.5

### Patch Changes

- 44c439a: The settings panel's background reads only go out when the session holds the ability they need. The account index read, the delegation query (account space, then the session's own space) and the storage status read are each checked against the session's ReCap first; a read the session cannot make is not sent and shows as unavailable or needing permission. An account read refused with 401 or 403 is not retried; other failures keep their single retry. `DelegationManager.query` takes an optional second argument `{ spaces }` that sets which spaces the query is signed for. Sessions that hold the abilities make the same requests as before.

  Details: TC-2038

## 3.8.0-beta.4

### Minor Changes

- c541786: Manifests can declare named keys in the app's key namespace, with an optional `keys_app_id`. Sign-in includes the declared key permissions when the node supports named keys, prepares creatable key paths, and exposes the signed-in named-key client through `keys`.

  Details: TC-1977

## 3.8.0-beta.3

### Patch Changes

- Updated dependencies [7b22f61]
  - @tinycloud/share-envelope@1.3.1-beta.0
  - @tinycloud/share-sdk@1.4.1-beta.0

## 3.8.0-beta.2

### Minor Changes

- 4a19c47: Signing out erases the local copy before `signOut()` resolves: the browser replica database is deleted under the origin gate lock after the deny commit, and the same erase runs when a different account signs in on a live session. The deny floor and logout marker in `localStorage` are kept.

  If the delete is blocked or the deny kept the keys (`marker`, `unguarded`), the erase is retried three times in total (150 ms, then 450 ms apart), the logout marker makes the next load finish it, and `signOut()` still resolves for `marker`. `unguarded` still rejects, now with `code: "REPLICA_PURGE_FAILED"` unless the erase completed. After the retries `replica.purge.failed` fires (`TinyCloudWeb.on` / `TinyCloudNode.on`) with `trigger`, a typed `reason` and `retryNow`.

  `tcw.replication.purgeLocalCopy()` runs the erase on demand and returns `{ ok: true }` or `{ ok: false, retryNow }`; it never touches a live session. New exported types: `ReplicaPurgeFailedEvent`, `ReplicaPurgeLocalCopyResult`, `ReplicaPurgeTrigger`, `ReplicaLocalEraseOutcome`, `ReplicaPurgeError`. `ReplicaLifecycleGate` gains the optional browser method `eraseLocalCopy`.

  A restore with replication configured and no wallet provider stays gated, now with the gate reason `wallet_provider_required` instead of `gate_unavailable`. A read-only provider (silent `eth_accounts`, signing methods that throw) still restores.

  Details: TC-1888

### Patch Changes

- Updated dependencies [4a19c47]
  - @tinycloud/sdk-services@3.8.0-beta.2

## 3.8.0-beta.1

### Minor Changes

- 2789240: Replication accepts `syncScope: "prefixes"`, which keeps kv/sync on the declared prefixes at sign-in instead of widening to a root entry that covers them.

  Details: TC-2043

### Patch Changes

- Updated dependencies [2789240]
  - @tinycloud/sdk-services@3.8.0-beta.1

## 3.7.0

### Minor Changes

- 71fa087: `authorizeShareDeliveryV3` sends the strict short-link body of `POST /policy/v3/deliveries/authorize` and checks the node's delivery admission v1.
  - The request body is exactly `{shareUrl, recipientEmail, documentName, jti, expiresAt, requestBodyDigest}`. `expiresAt` is `new Date(expiresAt).toISOString()` (`YYYY-MM-DDTHH:mm:ss.SSSZ`, UTC), whatever form the caller passes. `requestBodyDigest` is the base64url SHA-256 of the JCS of the body without it.
  - `shareUrl` must be a short share link (`/s/<id>#v=4&k=…&c=…`) on one of `trustedOrigins` (new optional input; default `https://share.tinycloud.xyz`, the `DEFAULT_SHARE_ORIGINS` of `@tinycloud/share-envelope/links`) with a lowercase id. Any other link throws `share delivery requires a short share link` before a request is made.
  - The `sealedEnvelope`, `envelopeKey` and `shareCid` inputs are removed. `envelope` stays an input: it checks the admission locally and is not sent.
  - The admission has the schema `xyz.tinycloud.policy/delivery-admission/v1` and the signing domain `xyz.tinycloud.policy/delivery-admission/v1\0`; `returnLink` is the submitted short link and `envelopeRef` is its `c`. A v0 admission is refused. `verifyShareDeliveryAuthorizationV3Bytes` (async) verifies a delivery admission with the strict Ed25519 rule of the links contract (`S < L`, canonical and prime-order `A` and `R`) and a canonical base64url signature, through `assertDidKeySignature` of `@tinycloud/share-envelope/links`.
  - HTTP 400 and HTTP 422 from the node are one refusal: a `ShareDeliveryRefusedError` (code `delivery-authorization-invalid`, status 400, message `share delivery authorization refused`) that carries nothing of the reply. Any other HTTP error carries the node's reply with the share link and its key replaced, so neither reaches a log or a thrown message.
  - HTTP 429 is not the refusal: it keeps its status and is retried by `notifyShare` like any other server answer.
  - `@tinycloud/sdk-core` exports `ShareDeliveryRefusedError`, `shortDeliveryLinkBodyCid`, `verifyShareDeliveryAuthorizationV3Bytes` and `withoutShareLink`, and loads `@tinycloud/share-envelope/links` with `import()` when it first needs it.
  - `@tinycloud/sdk-core` no longer exports `validateShareDeliveryAuthorizationV3Bytes`.

  Do not release before the node release that serves the new body.

  Details: TC-1737

### Patch Changes

- Updated dependencies [c142537]
- Updated dependencies [4c3d073]
- Updated dependencies [279c8e9]
- Updated dependencies [60b79d0]
- Updated dependencies [60b79d0]
- Updated dependencies [20bc8d1]
- Updated dependencies [147bb78]
  - @tinycloud/sdk-services@3.7.0
  - @tinycloud/share-envelope@1.3.0
  - @tinycloud/share-sdk@1.4.0

## 3.7.0-beta.4

### Patch Changes

- Updated dependencies [c142537]
- Updated dependencies [4c3d073]
  - @tinycloud/sdk-services@3.7.0-beta.4

## 3.7.0-beta.3

### Patch Changes

- Updated dependencies [279c8e9]
  - @tinycloud/sdk-services@3.7.0-beta.3

## 3.7.0-beta.2

### Patch Changes

- Updated dependencies [147bb78]
  - @tinycloud/sdk-services@3.7.0-beta.2

## 3.7.0-beta.1

### Minor Changes

- 71fa087: `authorizeShareDeliveryV3` sends the strict short-link body of `POST /policy/v3/deliveries/authorize` and checks the node's delivery admission v1.
  - The request body is exactly `{shareUrl, recipientEmail, documentName, jti, expiresAt, requestBodyDigest}`. `expiresAt` is `new Date(expiresAt).toISOString()` (`YYYY-MM-DDTHH:mm:ss.SSSZ`, UTC), whatever form the caller passes. `requestBodyDigest` is the base64url SHA-256 of the JCS of the body without it.
  - `shareUrl` must be a short share link (`/s/<id>#v=4&k=…&c=…`) on one of `trustedOrigins` (new optional input; default `https://share.tinycloud.xyz`, the `DEFAULT_SHARE_ORIGINS` of `@tinycloud/share-envelope/links`) with a lowercase id. Any other link throws `share delivery requires a short share link` before a request is made.
  - The `sealedEnvelope`, `envelopeKey` and `shareCid` inputs are removed. `envelope` stays an input: it checks the admission locally and is not sent.
  - The admission has the schema `xyz.tinycloud.policy/delivery-admission/v1` and the signing domain `xyz.tinycloud.policy/delivery-admission/v1\0`; `returnLink` is the submitted short link and `envelopeRef` is its `c`. A v0 admission is refused. `verifyShareDeliveryAuthorizationV3Bytes` (async) verifies a delivery admission with the strict Ed25519 rule of the links contract (`S < L`, canonical and prime-order `A` and `R`) and a canonical base64url signature, through `assertDidKeySignature` of `@tinycloud/share-envelope/links`.
  - HTTP 400 and HTTP 422 from the node are one refusal: a `ShareDeliveryRefusedError` (code `delivery-authorization-invalid`, status 400, message `share delivery authorization refused`) that carries nothing of the reply. Any other HTTP error carries the node's reply with the share link and its key replaced, so neither reaches a log or a thrown message.
  - HTTP 429 is not the refusal: it keeps its status and is retried by `notifyShare` like any other server answer.
  - `@tinycloud/sdk-core` exports `ShareDeliveryRefusedError`, `shortDeliveryLinkBodyCid`, `verifyShareDeliveryAuthorizationV3Bytes` and `withoutShareLink`, and loads `@tinycloud/share-envelope/links` with `import()` when it first needs it.
  - `@tinycloud/sdk-core` no longer exports `validateShareDeliveryAuthorizationV3Bytes`.

  Do not release before the node release that serves the new body.

  Details: TC-1737

### Patch Changes

- Updated dependencies [60b79d0]
- Updated dependencies [60b79d0]
- Updated dependencies [20bc8d1]
  - @tinycloud/share-envelope@1.3.0-beta.0
  - @tinycloud/share-sdk@1.4.0-beta.0

## 3.6.1

### Patch Changes

- @tinycloud/sdk-services@3.6.1

## 3.6.0

### Minor Changes

- 0c09d7b: Add `allowSubDelegation` to share generation. It defaults to `true`, which keeps today's behavior. Passing `false` issues a terminal delegation: the node refuses onward delegation of the share. A non-transferable share must be covered by an existing session-key delegation; it is refused when none covers it, and the wallet root path is not used for it.

  A non-transferable share is received with `receive(link, { autoSubdelegate: false })`; the default auto-subdelegation is refused for it.

  Details: TC-1801

- e32bc41: feat(credentials): add email-proof credential acquisition
  - `@tinycloud/node-sdk/credentials` exports `requestEmailProofCode`, `completeEmailProof`, and `acquireEmailProof` for a two-step flow: request a one-time code for an address, then exchange it for a verifiable credential.
  - Errors are `EmailProofError` with a `step`, a stable `code`, `retryAfterMs`, and `recoverable`.
  - `@tinycloud/node-sdk/credential-pending-store` provides a file-backed pending store: owner-only files, 15-minute maximum lifetime, deleted after success or any unrecoverable failure.
  - `@tinycloud/web-sdk` re-exports the same types. Existing root behaviour is unchanged; the root bundle contains no email-proof code.
  - `@tinycloud/sdk-core`: `CredentialError` accepts an explicit `recoverable` flag that overrides the per-code default. `@tinycloud/node-sdk` needs this to keep the witness's recoverable flag on server errors.

  Release order: `@tinycloud/sdk-core`, then `@tinycloud/node-sdk`, then `@tinycloud/web-sdk`. Node-sdk pins sdk-core exactly, so sdk-core must publish first for that pin to carry the recoverable override.

  Details: TC-712

### Patch Changes

- 1f831e3: Manifest sign-in and session preparation refuse a permission that carries caveats by throwing the existing `CaveatedDelegationUnsupportedError` (`CAVEATED_DELEGATION_UNSUPPORTED`) before any request or signature. Absent, `[]` and `[{}]` caveats are accepted; any other set, including `[{}, {}]`, is refused, the same rule the delegation paths apply through `recapCaveatsEqual`.

  Refusing call sites: `TinyCloudNode.signIn`, `signInWithOpenKey`, `createOwnerDelegation` and `createSubDelegation` permissions; `NodeUserAuthorization.signIn`, `prepareSessionForSigning`, `signInWithOpenKey` and `createBootstrapSession`; `TinyCloudWeb.signIn` (before any persisted session is restored).

  Details: TC-1855

- Updated dependencies [82cbd43]
- Updated dependencies [dc61583]
  - @tinycloud/sdk-services@3.6.0

## 3.6.0-beta.8

### Patch Changes

- 1f831e3: Manifest sign-in and session preparation refuse a permission that carries caveats by throwing the existing `CaveatedDelegationUnsupportedError` (`CAVEATED_DELEGATION_UNSUPPORTED`) before any request or signature. Absent, `[]` and `[{}]` caveats are accepted; any other set, including `[{}, {}]`, is refused, the same rule the delegation paths apply through `recapCaveatsEqual`.

  Refusing call sites: `TinyCloudNode.signIn`, `signInWithOpenKey`, `createOwnerDelegation` and `createSubDelegation` permissions; `NodeUserAuthorization.signIn`, `prepareSessionForSigning`, `signInWithOpenKey` and `createBootstrapSession`; `TinyCloudWeb.signIn` (before any persisted session is restored).

  Details: TC-1855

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

## 3.6.0-beta.3

### Patch Changes

- Updated dependencies [82cbd43]
  - @tinycloud/sdk-services@3.6.0-beta.3

## 3.6.0-beta.2

### Patch Changes

- Updated dependencies [dc61583]
  - @tinycloud/sdk-services@3.6.0-beta.2

## 3.6.0-beta.0

### Minor Changes

- 0c09d7b: Add `allowSubDelegation` to share generation. It defaults to `true`, which keeps today's behavior. Passing `false` issues a terminal delegation: the node refuses onward delegation of the share. A non-transferable share must be covered by an existing session-key delegation; it is refused when none covers it, and the wallet root path is not used for it.

  A non-transferable share is received with `receive(link, { autoSubdelegate: false })`; the default auto-subdelegation is refused for it.

  Details: TC-1801

## 3.5.0

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/sdk-services@3.5.0

## 3.5.0-beta.0

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/sdk-services@3.5.0-beta.0

## 3.4.0

### Patch Changes

- Updated dependencies [666f60b]
  - @tinycloud/share-sdk@1.3.0
  - @tinycloud/sdk-services@3.3.2

## 3.3.2-beta.1

### Patch Changes

- Updated dependencies [666f60b]
  - @tinycloud/share-sdk@1.3.0-beta.0

## 3.3.1

### Patch Changes

- Updated dependencies [f8c2967]
  - @tinycloud/share-envelope@1.2.1
  - @tinycloud/share-sdk@1.2.1
  - @tinycloud/sdk-services@3.3.1

## 3.3.1-beta.0

### Patch Changes

- Updated dependencies [f8c2967]
  - @tinycloud/share-envelope@1.2.1-beta.0
  - @tinycloud/share-sdk@1.2.1-beta.0

## 3.3.0

### Minor Changes

- d2ad845: `tc delegation create` now signs and activates the delegation through `delegateTo`, reads it back through the node's account delegation query, and prints its CID only once the node lists it as active (`DELEGATION_NOT_CONFIRMED` otherwise). `tc delegation list` and `tc delegation info` use that query (`POST /delegation/query`) via `account.delegations.query()`, which includes delegations signed by the session key; `list` gains `--space`, and `--to` accepts a `did:key` with a `#fragment`. Previously `create` and `list` sent `tinycloud.delegation/create` and `tinycloud.delegation/list` invocations that the node does not handle (it answered an empty 200, surfaced as a JSON parse error), and `info` called a method that did not exist.

  A plain `tc auth login` now also requests `tinycloud.delegation/list` on the default space (OpenKey's default grant omits it). A session that lacks it, on the account space and its own space, gets a `PERMISSION_DENIED` error saying to run `tc auth login` again. `DelegationManager.query()` signs for the account space and falls back to the session's own space when the node refuses (403).

  Breaking: removed `DelegationManager.create()` (use `TinyCloudNode.delegateTo()`), `DelegationManager.list()` (use `account.delegations.query()`), `TinyCloudNode.delegate()` (use `delegateTo()`), `TinyCloudNode.listDelegations()` (use `account.delegations.query()`), and the web-sdk `TinyCloudWeb.delegate()` (use `delegateTo()`) and `TinyCloudWeb.listDelegations()` (use `account.delegations.query()`). They sent invocations the node never handled, so they never worked. `account.delegations.list()` is not a replacement: it reads the SQL index and omits session-signed delegations. Also removed the `delegationManager` option from `SharingService` config; sharing uses `createDelegation` or `createDelegationWasm`.

  `TinyCloudNode.delegateTo()` takes a new `requireActivation` option: when set, it throws when the node answers 200 but lists a target space under `skipped` (a space it does not host), naming that space; this used to look like success. It is off by default, since grants to a not-yet-hosted space (e.g. secrets) are valid. `tc delegation create` sets it. `DelegationManager.getChain()` and `checkPermission()` now return an `UNSUPPORTED_OPERATION` error when the node answers with an empty body.

- 9592d3d: Add `ORG_MEMBERSHIP_ROW` (`tinycloud.org-membership/v1`, 365-day lifetime), `ORG_MEMBERSHIP_FREE_ROW` (`tinycloud.org-membership-free/v1`, 30-day lifetime) and `ORG_MEMBERSHIP_ROWS` to `@tinycloud/sdk-core/held-credentials`. Pass the rows as `rows` to `parseIssuerSet` and `verifyHeldPresentation`; the default remains the email row. Each row decides which issuer DIDs it permits: org rows permit opaque org-family DIDs only, and the email row does not permit org-family DIDs. The issuer set loader applies the shipped rows in addition to any rows passed. The shipped rows are frozen. A row's `permitsIssuer` is optional; a row that omits it accepts any issuer its issuer entry permits. `assertValidAudience` is exported for callers that validate audience values. Details: TC-1553
- 4aae658: Add `@tinycloud/sdk-core/held-credentials`: an off-node, Worker-safe verifier for held `tinycloud.email-held/v1` credentials (SD-JWT VC, EdDSA) with a SIWE holder proof, a pinned issuer set, a `NonceStore` interface and the shared `normaliseEmail` (ASCII addresses). Deployments supply a shared `NonceStore`; `InMemoryNonceStore` is for tests and single-process tools. Nothing existing changes. Details: TC-1540
- 4ac7592: An issuer set that lists the email profile for any issuer other than `did:web:issuer.credentials.org` now fails to load with `bad-issuer-set`.
- fc88c48: Add `listMatching(kv, prefix, options?)`, a standalone client-side helper for "keys whose name starts with a partial segment", imported from `@tinycloud/sdk-core/kv-list-matching`. Since node 1.19.0 (TC-731) the node matches list prefixes on whole path segments only (`qa/b` matches `qa/b` and `qa/b/...`, not `qa/b00`), so a grant on `docs` cannot enumerate `docsecret/...`. The helper splits the prefix at its last `/`, lists that folder with the normal `list` across every page, and filters the keys locally; it never lists more than the folder, so delegated sessions see only what their grant allows. It accepts a KV service or a `withPrefix` view. It reads the whole folder, so use it for type-ahead and small folders, not large ones. It is a separate entry (like `@tinycloud/sdk-core/held-credentials`), not part of `IKVService` or of any package root, so nothing in the interface changes and bundles that don't import it, including web-sdk's, don't include it. From TypeScript, the subpath's types resolve only with `moduleResolution` set to `node16`, `nodenext` or `bundler`; with `"node"` (as in `@tinycloud/node-sdk`'s own tsconfig) `tsc` reports TS2307, although the runtime CJS/ESM import works.
- ac612c0: Update the held-credential verifier: input size and nesting limits, strict UTF-8 and integer-only JSON numbers, `jti` as a urn:uuid v4, header members limited to `alg`, `typ` and `kid`, cofactorless Ed25519 verification, EIP-55 SIWE addresses, exact RFC 3339 SIWE dates, canonical `result.subject`. `IssuerSet` is created only by `parseIssuerSet`, and `verifyHeldPresentation` accepts only that type. Import one build (ESM or CJS) of `@tinycloud/sdk-core/held-credentials` per process. Details: TC-1540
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

- eb9defd: Add the three-state registry verdict (TC-1443, TC-1444): `registered`, `unregistered` or `unavailable`.

  New export `classifyRegistryLookup(subject, response, { rememberedSequence })` classifies one location registry response without doing I/O:
  - `unregistered` only for a 404 whose body, without surrounding whitespace, is exactly the registry's `{"error":"location record not found"}`, and only when no sequence is remembered for the subject.
  - `registered` for a 200 with a valid v1 record for the exact subject, a verifying signature and a sequence not below the remembered one. Each host is an HTTP(S) origin from a plain host multiaddr; a record with no such entry is `registered` with `hosts: []`.
  - `unavailable`, with a `reason`, for everything else: network error, timeout, other statuses, oversize or malformed bodies, subject mismatch, bad signature, an older sequence than remembered, or a not-found for a subject remembered as registered.

  The subject must be a canonical `did:pkh:eip155:<chainId>:<EIP-55 address>` or an Ed25519 `did:key`; anything else throws `RegistryLookupInputError`.

  Also exported: the verdict types, `RegistryLookupInputError`, `REGISTRY_LOOKUP_MAX_BODY_BYTES` and `REGISTRY_NOT_FOUND_BODY`. Shared test vectors and their rules are in `packages/sdk-core/test-vectors/registry-verdict/`.

  Nothing changes in host resolution: `resolveTinyCloudHosts` and the hosted fallback behave as before.

- f97d73d: `disableSubDelegation: true` now sets the node's terminal marker (the UCAN fact `xyz.tinycloud.policy/delegationMode: "terminal"`), so the node refuses any delegation that cites the result as a parent. It applies to `createDelegation`, the `space.delegations.create` wiring, and the new `delegateTo` option of the same name; the returned delegation reports `disableSubDelegation: true`. sdk-core exports `TERMINAL_DELEGATION_FACT` and `markDelegationTerminal` (TC-1436).

  Behaviour change, released as `minor` because the repository's versioning rule allows agents only `minor` or `patch` (a major needs a maintainer's sign-off). What breaks:
  - `disableSubDelegation: true` now throws instead of issuing a wallet-signed delegation that can still be re-delegated: in `createSubDelegation`, in `delegateTo` with `forceWalletSign`, and in `createDelegation` when the requested capabilities are outside the current session.
  - A terminal delegation still works for a delegate that uses it directly, but a wallet-mode `useDelegation`, which chains a new session from it, is refused by the node.

### Patch Changes

- c92953f: Encode account-scoped `tinycloud.space/list` permissions in manifest-backed sessions.
- 6ad58de: Consolidated dependency update: bump `@modelcontextprotocol/{node,server,client}` to 2.0.0-beta.5, `zod-to-json-schema` to ^3.25.2, `@openkey/sdk` to 0.9.0 in the example apps, and refresh the tokio entry in Cargo.lock.
- 29440be: Wallet-backed `TinyCloudNode.revokeDelegation(cid)` now signs a direct owner revocation for the target CID. Session-only clients continue to use their delegated revocation authority; the node receipt must confirm the requested CID (TC-721, TC-821).
- 94566db: Persist the replica session stamp with browser sessions and forward it on restore.
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [9891ed9]
- Updated dependencies [87a137e]
- Updated dependencies [9067edd]
- Updated dependencies [daf8561]
- Updated dependencies [370a8e4]
- Updated dependencies [ef49c14]
- Updated dependencies [90bc0ae]
- Updated dependencies [e68e911]
- Updated dependencies [6e7ad8f]
- Updated dependencies [d84e379]
- Updated dependencies [c2fd94b]
- Updated dependencies [02c0a44]
- Updated dependencies [116b214]
- Updated dependencies [0c4c6b2]
- Updated dependencies [2292db7]
  - @tinycloud/sdk-services@3.3.0
  - @tinycloud/share-sdk@1.2.0
  - @tinycloud/share-envelope@1.2.0

## 3.3.0-beta.39

### Patch Changes

- Updated dependencies [ef49c14]
  - @tinycloud/sdk-services@3.3.0-beta.39

## 3.3.0-beta.38

### Patch Changes

- Updated dependencies [9067edd]
  - @tinycloud/share-sdk@1.2.0-beta.7

## 3.3.0-beta.37

### Minor Changes

- 4ac7592: An issuer set that lists the email profile for any issuer other than `did:web:issuer.credentials.org` now fails to load with `bad-issuer-set`.

## 3.3.0-beta.36

### Minor Changes

- 9592d3d: Add `ORG_MEMBERSHIP_ROW` (`tinycloud.org-membership/v1`, 365-day lifetime), `ORG_MEMBERSHIP_FREE_ROW` (`tinycloud.org-membership-free/v1`, 30-day lifetime) and `ORG_MEMBERSHIP_ROWS` to `@tinycloud/sdk-core/held-credentials`. Pass the rows as `rows` to `parseIssuerSet` and `verifyHeldPresentation`; the default remains the email row. Each row decides which issuer DIDs it permits: org rows permit opaque org-family DIDs only, and the email row does not permit org-family DIDs. The issuer set loader applies the shipped rows in addition to any rows passed. The shipped rows are frozen. A row's `permitsIssuer` is optional; a row that omits it accepts any issuer its issuer entry permits. `assertValidAudience` is exported for callers that validate audience values. Details: TC-1553

## 3.3.0-beta.31

### Patch Changes

- 6ad58de: Consolidated dependency update: bump `@modelcontextprotocol/{node,server,client}` to 2.0.0-beta.5, `zod-to-json-schema` to ^3.25.2, `@openkey/sdk` to 0.9.0 in the example apps, and refresh the tokio entry in Cargo.lock.

## 3.3.0-beta.30

### Minor Changes

- fc88c48: Add `listMatching(kv, prefix, options?)`, a standalone client-side helper for "keys whose name starts with a partial segment", imported from `@tinycloud/sdk-core/kv-list-matching`. Since node 1.19.0 (TC-731) the node matches list prefixes on whole path segments only (`qa/b` matches `qa/b` and `qa/b/...`, not `qa/b00`), so a grant on `docs` cannot enumerate `docsecret/...`. The helper splits the prefix at its last `/`, lists that folder with the normal `list` across every page, and filters the keys locally; it never lists more than the folder, so delegated sessions see only what their grant allows. It accepts a KV service or a `withPrefix` view. It reads the whole folder, so use it for type-ahead and small folders, not large ones. It is a separate entry (like `@tinycloud/sdk-core/held-credentials`), not part of `IKVService` or of any package root, so nothing in the interface changes and bundles that don't import it, including web-sdk's, don't include it. From TypeScript, the subpath's types resolve only with `moduleResolution` set to `node16`, `nodenext` or `bundler`; with `"node"` (as in `@tinycloud/node-sdk`'s own tsconfig) `tsc` reports TS2307, although the runtime CJS/ESM import works.

## 3.3.0-beta.28

### Minor Changes

- ac612c0: Update the held-credential verifier: input size and nesting limits, strict UTF-8 and integer-only JSON numbers, `jti` as a urn:uuid v4, header members limited to `alg`, `typ` and `kid`, cofactorless Ed25519 verification, EIP-55 SIWE addresses, exact RFC 3339 SIWE dates, canonical `result.subject`. `IssuerSet` is created only by `parseIssuerSet`, and `verifyHeldPresentation` accepts only that type. Import one build (ESM or CJS) of `@tinycloud/sdk-core/held-credentials` per process. Details: TC-1540

## 3.3.0-beta.27

### Minor Changes

- 4aae658: Add `@tinycloud/sdk-core/held-credentials`: an off-node, Worker-safe verifier for held `tinycloud.email-held/v1` credentials (SD-JWT VC, EdDSA) with a SIWE holder proof, a pinned issuer set, a `NonceStore` interface and the shared `normaliseEmail` (ASCII addresses). Deployments supply a shared `NonceStore`; `InMemoryNonceStore` is for tests and single-process tools. Nothing existing changes. Details: TC-1540

## 3.3.0-beta.25

### Patch Changes

- Updated dependencies [87a137e]
  - @tinycloud/sdk-services@3.3.0-beta.25

## 3.3.0-beta.23

### Minor Changes

- d2ad845: `tc delegation create` now signs and activates the delegation through `delegateTo`, reads it back through the node's account delegation query, and prints its CID only once the node lists it as active (`DELEGATION_NOT_CONFIRMED` otherwise). `tc delegation list` and `tc delegation info` use that query (`POST /delegation/query`) via `account.delegations.query()`, which includes delegations signed by the session key; `list` gains `--space`, and `--to` accepts a `did:key` with a `#fragment`. Previously `create` and `list` sent `tinycloud.delegation/create` and `tinycloud.delegation/list` invocations that the node does not handle (it answered an empty 200, surfaced as a JSON parse error), and `info` called a method that did not exist.

  A plain `tc auth login` now also requests `tinycloud.delegation/list` on the default space (OpenKey's default grant omits it). A session that lacks it, on the account space and its own space, gets a `PERMISSION_DENIED` error saying to run `tc auth login` again. `DelegationManager.query()` signs for the account space and falls back to the session's own space when the node refuses (403).

  Breaking: removed `DelegationManager.create()` (use `TinyCloudNode.delegateTo()`), `DelegationManager.list()` (use `account.delegations.query()`), `TinyCloudNode.delegate()` (use `delegateTo()`), `TinyCloudNode.listDelegations()` (use `account.delegations.query()`), and the web-sdk `TinyCloudWeb.delegate()` (use `delegateTo()`) and `TinyCloudWeb.listDelegations()` (use `account.delegations.query()`). They sent invocations the node never handled, so they never worked. `account.delegations.list()` is not a replacement: it reads the SQL index and omits session-signed delegations. Also removed the `delegationManager` option from `SharingService` config; sharing uses `createDelegation` or `createDelegationWasm`.

  `TinyCloudNode.delegateTo()` takes a new `requireActivation` option: when set, it throws when the node answers 200 but lists a target space under `skipped` (a space it does not host), naming that space; this used to look like success. It is off by default, since grants to a not-yet-hosted space (e.g. secrets) are valid. `tc delegation create` sets it. `DelegationManager.getChain()` and `checkPermission()` now return an `UNSUPPORTED_OPERATION` error when the node answers with an empty body.

## 3.3.0-beta.22

### Patch Changes

- Updated dependencies [6e7ad8f]
  - @tinycloud/share-sdk@1.2.0-beta.6

## 3.3.0-beta.21

### Patch Changes

- Updated dependencies [02c0a44]
  - @tinycloud/share-envelope@1.2.0-beta.0
  - @tinycloud/share-sdk@1.2.0-beta.5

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

## 3.3.0-beta.18

### Minor Changes

- eb9defd: Add the three-state registry verdict (TC-1443, TC-1444): `registered`, `unregistered` or `unavailable`.

  New export `classifyRegistryLookup(subject, response, { rememberedSequence })` classifies one location registry response without doing I/O:
  - `unregistered` only for a 404 whose body, without surrounding whitespace, is exactly the registry's `{"error":"location record not found"}`, and only when no sequence is remembered for the subject.
  - `registered` for a 200 with a valid v1 record for the exact subject, a verifying signature and a sequence not below the remembered one. Each host is an HTTP(S) origin from a plain host multiaddr; a record with no such entry is `registered` with `hosts: []`.
  - `unavailable`, with a `reason`, for everything else: network error, timeout, other statuses, oversize or malformed bodies, subject mismatch, bad signature, an older sequence than remembered, or a not-found for a subject remembered as registered.

  The subject must be a canonical `did:pkh:eip155:<chainId>:<EIP-55 address>` or an Ed25519 `did:key`; anything else throws `RegistryLookupInputError`.

  Also exported: the verdict types, `RegistryLookupInputError`, `REGISTRY_LOOKUP_MAX_BODY_BYTES` and `REGISTRY_NOT_FOUND_BODY`. Shared test vectors and their rules are in `packages/sdk-core/test-vectors/registry-verdict/`.

  Nothing changes in host resolution: `resolveTinyCloudHosts` and the hosted fallback behave as before.

## 3.3.0-beta.17

### Patch Changes

- Updated dependencies [daf8561]
  - @tinycloud/share-sdk@1.2.0-beta.4

## 3.3.0-beta.15

### Patch Changes

- Updated dependencies [e68e911]
  - @tinycloud/share-sdk@1.2.0-beta.3

## 3.3.0-beta.14

### Patch Changes

- Updated dependencies [d84e379]
  - @tinycloud/share-sdk@1.2.0-beta.2

## 3.3.0-beta.13

### Patch Changes

- Updated dependencies [c2fd94b]
  - @tinycloud/share-sdk@1.2.0-beta.1

## 3.3.0-beta.11

### Patch Changes

- Updated dependencies [2292db7]
  - @tinycloud/sdk-services@3.3.0-beta.11

## 3.3.0-beta.10

### Patch Changes

- Updated dependencies [116b214]
  - @tinycloud/share-sdk@1.2.0-beta.0

## 3.3.0-beta.8

### Minor Changes

- f97d73d: `disableSubDelegation: true` now sets the node's terminal marker (the UCAN fact `xyz.tinycloud.policy/delegationMode: "terminal"`), so the node refuses any delegation that cites the result as a parent. It applies to `createDelegation`, the `space.delegations.create` wiring, and the new `delegateTo` option of the same name; the returned delegation reports `disableSubDelegation: true`. sdk-core exports `TERMINAL_DELEGATION_FACT` and `markDelegationTerminal` (TC-1436).

  Behaviour change, released as `minor` because the repository's versioning rule allows agents only `minor` or `patch` (a major needs a maintainer's sign-off). What breaks:
  - `disableSubDelegation: true` now throws instead of issuing a wallet-signed delegation that can still be re-delegated: in `createSubDelegation`, in `delegateTo` with `forceWalletSign`, and in `createDelegation` when the requested capabilities are outside the current session.
  - A terminal delegation still works for a delegate that uses it directly, but a wallet-mode `useDelegation`, which chains a new session from it, is refused by the node.

## 3.3.0-beta.7

### Patch Changes

- 29440be: Wallet-backed `TinyCloudNode.revokeDelegation(cid)` now signs a direct owner revocation for the target CID. Session-only clients continue to use their delegated revocation authority; the node receipt must confirm the requested CID (TC-721, TC-821).
- 94566db: Persist the replica session stamp with browser sessions and forward it on restore.
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [90bc0ae]
- Updated dependencies [0c4c6b2]
  - @tinycloud/sdk-services@3.3.0-beta.7

## 3.2.6-beta.4

### Patch Changes

- Updated dependencies [9891ed9]
  - @tinycloud/sdk-services@3.2.6-beta.4

## 3.2.6-beta.2

### Patch Changes

- Updated dependencies [370a8e4]
  - @tinycloud/sdk-services@3.2.6-beta.2

## 3.2.6-beta.1

### Patch Changes

- c92953f: Encode account-scoped `tinycloud.space/list` permissions in manifest-backed sessions.

## 3.2.5

### Patch Changes

- Updated dependencies [0b02662]
  - @tinycloud/sdk-services@3.2.5

## 3.2.5-beta.0

### Patch Changes

- Updated dependencies [0b02662]
  - @tinycloud/sdk-services@3.2.5-beta.0

## 3.2.4

### Patch Changes

- @tinycloud/sdk-services@3.2.4

## 3.2.3

### Patch Changes

- c13720c: `tc share revoke <id>` now revokes public (anyone-with-the-link) shares. Before, the node refused the revocation with 403 and the link stayed readable until it expired. The command reports `revoked` only when the node confirms it; receiving the link then fails.
  - **Error codes for bearer revokes.**
    - `SHARE_ISSUER_KEY_UNAVAILABLE` (exit 5): the profile cannot sign for the link. Nothing is revoked.
    - `SHARE_LINK_UNAVAILABLE` (exit 4): the stored link is missing, or it doesn't match the record. Nothing is revoked.
    - `SHARE_REVOKE_REJECTED` (exit 4): the node refused. The message includes the node's reason, and nothing is revoked.
    - `SHARE_REVOKE_UNCONFIRMED` (exit 1): the node answered without confirming. The link may already be revoked, history is not marked revoked, and you should check the link before retrying.
  - **History.** Revoking an already revoked share keeps its original `revokedAt`.
  - **Share SDK.** `ShareRevocationAdapter.revokeDelegation` now receives the share `record` next to `delegationCid` and `scope`, and `revokeShare` passes it. Adapters that ignore it still type-check, but code that calls `adapter.revokeDelegation(...)` directly must now pass `record`. `revokeShare` keeps an existing `revokedAt`.
  - **sdk-core.** These are additions only:
    - `parseSignedCompactUcanAttenuation` also returns the verified issuer as `payload.iss`.
    - The new `parseSignedSiweCacao(authorization, expectedCid?)` verifies a wallet SIWE CACAO: size (64 KiB) and nesting (64) limits, the exact-bytes CID, canonical DAG-CBOR, the CACAO shape (integer version 1, no unknown or empty fields, safe-integer chain ID), the ReCap shape and statement, and the EIP-191 signature. It returns the issuer, audience, `expiresAt` and the ReCap attenuation. It does not enforce validity times; callers decide.
  - **node-sdk.** The new `TinyCloudNode.signOwnerRevocation(cid)` signs a wallet (CACAO) revocation that the node's `POST /revoke` accepts from the space owner.

- Updated dependencies [c13720c]
  - @tinycloud/share-sdk@1.1.1
  - @tinycloud/sdk-services@3.2.3

## 3.2.3-beta.0

### Patch Changes

- c13720c: `tc share revoke <id>` now revokes public (anyone-with-the-link) shares. Before, the node refused the revocation with 403 and the link stayed readable until it expired. The command reports `revoked` only when the node confirms it; receiving the link then fails.
  - **Error codes for bearer revokes.**
    - `SHARE_ISSUER_KEY_UNAVAILABLE` (exit 5): the profile cannot sign for the link. Nothing is revoked.
    - `SHARE_LINK_UNAVAILABLE` (exit 4): the stored link is missing, or it doesn't match the record. Nothing is revoked.
    - `SHARE_REVOKE_REJECTED` (exit 4): the node refused. The message includes the node's reason, and nothing is revoked.
    - `SHARE_REVOKE_UNCONFIRMED` (exit 1): the node answered without confirming. The link may already be revoked, history is not marked revoked, and you should check the link before retrying.
  - **History.** Revoking an already revoked share keeps its original `revokedAt`.
  - **Share SDK.** `ShareRevocationAdapter.revokeDelegation` now receives the share `record` next to `delegationCid` and `scope`, and `revokeShare` passes it. Adapters that ignore it still type-check, but code that calls `adapter.revokeDelegation(...)` directly must now pass `record`. `revokeShare` keeps an existing `revokedAt`.
  - **sdk-core.** These are additions only:
    - `parseSignedCompactUcanAttenuation` also returns the verified issuer as `payload.iss`.
    - The new `parseSignedSiweCacao(authorization, expectedCid?)` verifies a wallet SIWE CACAO: size (64 KiB) and nesting (64) limits, the exact-bytes CID, canonical DAG-CBOR, the CACAO shape (integer version 1, no unknown or empty fields, safe-integer chain ID), the ReCap shape and statement, and the EIP-191 signature. It returns the issuer, audience, `expiresAt` and the ReCap attenuation. It does not enforce validity times; callers decide.
  - **node-sdk.** The new `TinyCloudNode.signOwnerRevocation(cid)` signs a wallet (CACAO) revocation that the node's `POST /revoke` accepts from the space owner.

- Updated dependencies [c13720c]
  - @tinycloud/share-sdk@1.1.1-beta.0

## 3.2.2

### Patch Changes

- @tinycloud/sdk-services@3.2.2

## 3.2.1

### Patch Changes

- @tinycloud/sdk-services@3.2.1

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

- ad4a11f: Unify stored-grant replay across CLI, operations, and MCP. Refused replay candidates use fixed-code warnings; only a cross-user compact import with a verified signed audience, matching stored transport audience, and correct CID remains separate and silent.

  Breaking behavior for `@tinycloud/cli`:
  - Grants without a `siweProof` (including CLI <=1.1.0-beta.13 and 1.0.x escalations and non-compact imports without proof) are refused with `proof_missing`. Owners can approve again using `tc auth request --grant [--device]`; delegates can request, receive, and import a new signed grant or reimport the original artifact with its proof. Remove stale rows using `tc auth grants remove <old-cid>`; an owner may add `--revoke`.
  - Unbound compact grants no longer install before migration binds them (including a busy migration lock, `--private-key` on a local profile, or a session without `verificationMethod`); they report `unbound`. Run an ordinary command, sign in again, or reimport the artifact to recover.
  - Compact grants with invalid signatures or CIDs are refused locally with `proof_invalid` or `cid_mismatch`; damaged transport audiences are refused rather than silently classified as cross-user. A single `Bearer` prefix is stripped before activation so verified grants authorize reads; a double prefix is refused.
  - `tc auth import` refuses every proofless non-compact delegation (`INVALID_AUTH_IMPORT`, exit 2), including cross-user artifacts; none is stored or recorded in grant history. A compact or signed-login delegation failing verification returns `DELEGATION_REJECTED` (exit 1). A tampered transport audience cannot turn a session grant into a silent cross-user import. Valid session-targeted imports bind to `unbound-import:<cid>`.
  - Commands that replay may now emit a `{warnings}` stderr line or include `error.warnings`; `TC_DEBUG_REPLAY` is removed. `--private-key` on an OpenKey profile no longer replays stored grants.
  - Owner OpenKey `tc delegation revoke` no longer requests raw `urn:cid` authority (unsupported by deployed OpenKey). It uses a CID-bound owner-space fallback, or fails immediately with `RAW_RECAP_RESOURCE_UNSUPPORTED` instead of timing out.

  `@tinycloud/sdk-core` now exposes the verified signed `payload.aud` from `parseSignedCompactUcanAttenuation` and rejects compact tokens without an audience. The audience is read during the existing signature verification, so replay does not decode an unsigned payload separately.

  Breaking behavior for `@tinycloud/operations`:
  - `replayLimit(entry)` no longer takes `migrated` or returns `"signed"`; `replayStoredDelegation` options no longer take `migrated`; `activateUnboundCompactImport` becomes `activateUnboundImport` and accepts signed-login records. New APIs: `replayProfileDelegations`, `inspectStoredDelegation`, `storedDelegationForAnotherKey`, `verifiedCompactAudience`, `storedDelegationSource`, and `withoutBearer`.
  - Unbound compact grants are refused before migration; `createInvocationRuntime` replays only for a restored persisted session. `liveAdditionalDelegationCount` in `tinycloud.status.get` and `tinycloud.auth.status` counts only bound, unexpired grants. Invalid compact proofs report `proof_invalid`. `generated/operations.json` changes accordingly.

  `@tinycloud/mcp` receives the shared replay and status behavior through its `@tinycloud/operations` dependency; no MCP-generated schema changes in this release.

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

- df18325: Add the Phase 1 replication contract, canonical identity and scope helpers, network-only KV read option, and nullable KVService read-through seam. With the seam unset, KV operations retain their existing network behavior. Pending-write stores declare whether their committed epoch and records survive restarts; for non-durable stores, controllers must require a successful in-process sync before serving local reads, otherwise use the network with `REPLICA_UNPROVEN_SINCE_START`. Node/CLI adapters must provide durable pending state and fail closed to network reads rather than silently falling back to memory.

### Patch Changes

- 4756923: Location registry and target `/info` failures, single-source location resolution failures, manifest fetches, node version checks, and CLI delegation-code fetches now carry typed HTTP status. A 401 or 403 from these producers is an authorization verdict: the CLI exits with `AUTH_REQUIRED` or `PERMISSION_DENIED` instead of `ERROR`, `withSessionRefresh` signs in again on 401, and account-registry sync stops rather than retrying a single-source location 401 or 403. Location resolutions with multiple independent failures remain unclassified.

  Hook timeouts are classified from HTTP status rather than response text: 408 and 504 report `TIMEOUT`, while hook HTTP error messages containing `timeout` retain the server's diagnostic text. Account-registry retry uses the message fallback only for genuinely untyped errors. The untyped session-error fallback ignores standalone single-quoted names, not apostrophes inside words, and strips quoted names in linear time (also fixing master's slow case with many escaped double quotes).

  An account-index initialization failure, whether a failed result or a thrown error, no longer blocks or retries account-registry sync; it is warned at most once per sync with only its HTTP status and error code, and the canonical registry writes and space sync continue.

- df18325: Bound the sign-in account-registry drain to four seconds and abort its SQL, KV, and hosting requests on expiry. Registry failures remain warning-only, so sign-in succeeds after the bounded drain.
- Updated dependencies [26f86bd]
- Updated dependencies [4756923]
- Updated dependencies [4f851e6]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [47eb547]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
  - @tinycloud/sdk-services@3.2.0

## 3.2.0-beta.8

### Patch Changes

- 4756923: Location registry and target `/info` failures, single-source location resolution failures, manifest fetches, node version checks, and CLI delegation-code fetches now carry typed HTTP status. A 401 or 403 from these producers is an authorization verdict: the CLI exits with `AUTH_REQUIRED` or `PERMISSION_DENIED` instead of `ERROR`, `withSessionRefresh` signs in again on 401, and account-registry sync stops rather than retrying a single-source location 401 or 403. Location resolutions with multiple independent failures remain unclassified.

  Hook timeouts are classified from HTTP status rather than response text: 408 and 504 report `TIMEOUT`, while hook HTTP error messages containing `timeout` retain the server's diagnostic text. Account-registry retry uses the message fallback only for genuinely untyped errors. The untyped session-error fallback ignores standalone single-quoted names, not apostrophes inside words, and strips quoted names in linear time (also fixing master's slow case with many escaped double quotes).

  An account-index initialization failure, whether a failed result or a thrown error, no longer blocks or retries account-registry sync; it is warned at most once per sync with only its HTTP status and error code, and the canonical registry writes and space sync continue.

- Updated dependencies [4756923]
  - @tinycloud/sdk-services@3.2.0-beta.8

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
  - @tinycloud/sdk-services@3.2.0-beta.7

## 3.2.0-beta.5

### Patch Changes

- Updated dependencies [47eb547]
  - @tinycloud/sdk-services@3.2.0-beta.5

## 3.2.0-beta.3

### Minor Changes

- df18325: Add the Phase 1 replication contract, canonical identity and scope helpers, network-only KV read option, and nullable KVService read-through seam. With the seam unset, KV operations retain their existing network behavior. Pending-write stores declare whether their committed epoch and records survive restarts; for non-durable stores, controllers must require a successful in-process sync before serving local reads, otherwise use the network with `REPLICA_UNPROVEN_SINCE_START`. Node/CLI adapters must provide durable pending state and fail closed to network reads rather than silently falling back to memory.
- df18325: Keep published segment-aware replica selection unchanged while using sdk-core capability containment only for authority. Bare selectors now request get/sync grants for the exact path and slash descendants through the shared public `grantPathsForSelector` helper; root and trailing-slash selectors remain single-path grants. LIST local serving requires complete selection coverage, and nested LIST pending writes force network fallback or cursor restart.

### Patch Changes

- df18325: Bound the sign-in account-registry drain to four seconds and abort its SQL, KV, and hosting requests on expiry. Registry failures remain warning-only, so sign-in succeeds after the bounded drain.
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
  - @tinycloud/sdk-services@3.2.0-beta.3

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
  - @tinycloud/sdk-services@3.2.0-beta.2

## 3.2.0-beta.0

### Minor Changes

- ad4a11f: Unify stored-grant replay across CLI, operations, and MCP. Refused replay candidates use fixed-code warnings; only a cross-user compact import with a verified signed audience, matching stored transport audience, and correct CID remains separate and silent.

  Breaking behavior for `@tinycloud/cli`:
  - Grants without a `siweProof` (including CLI <=1.1.0-beta.13 and 1.0.x escalations and non-compact imports without proof) are refused with `proof_missing`. Owners can approve again using `tc auth request --grant [--device]`; delegates can request, receive, and import a new signed grant or reimport the original artifact with its proof. Remove stale rows using `tc auth grants remove <old-cid>`; an owner may add `--revoke`.
  - Unbound compact grants no longer install before migration binds them (including a busy migration lock, `--private-key` on a local profile, or a session without `verificationMethod`); they report `unbound`. Run an ordinary command, sign in again, or reimport the artifact to recover.
  - Compact grants with invalid signatures or CIDs are refused locally with `proof_invalid` or `cid_mismatch`; damaged transport audiences are refused rather than silently classified as cross-user. A single `Bearer` prefix is stripped before activation so verified grants authorize reads; a double prefix is refused.
  - `tc auth import` refuses every proofless non-compact delegation (`INVALID_AUTH_IMPORT`, exit 2), including cross-user artifacts; none is stored or recorded in grant history. A compact or signed-login delegation failing verification returns `DELEGATION_REJECTED` (exit 1). A tampered transport audience cannot turn a session grant into a silent cross-user import. Valid session-targeted imports bind to `unbound-import:<cid>`.
  - Commands that replay may now emit a `{warnings}` stderr line or include `error.warnings`; `TC_DEBUG_REPLAY` is removed. `--private-key` on an OpenKey profile no longer replays stored grants.
  - Owner OpenKey `tc delegation revoke` no longer requests raw `urn:cid` authority (unsupported by deployed OpenKey). It uses a CID-bound owner-space fallback, or fails immediately with `RAW_RECAP_RESOURCE_UNSUPPORTED` instead of timing out.

  `@tinycloud/sdk-core` now exposes the verified signed `payload.aud` from `parseSignedCompactUcanAttenuation` and rejects compact tokens without an audience. The audience is read during the existing signature verification, so replay does not decode an unsigned payload separately.

  Breaking behavior for `@tinycloud/operations`:
  - `replayLimit(entry)` no longer takes `migrated` or returns `"signed"`; `replayStoredDelegation` options no longer take `migrated`; `activateUnboundCompactImport` becomes `activateUnboundImport` and accepts signed-login records. New APIs: `replayProfileDelegations`, `inspectStoredDelegation`, `storedDelegationForAnotherKey`, `verifiedCompactAudience`, `storedDelegationSource`, and `withoutBearer`.
  - Unbound compact grants are refused before migration; `createInvocationRuntime` replays only for a restored persisted session. `liveAdditionalDelegationCount` in `tinycloud.status.get` and `tinycloud.auth.status` counts only bound, unexpired grants. Invalid compact proofs report `proof_invalid`. `generated/operations.json` changes accordingly.

  `@tinycloud/mcp` receives the shared replay and status behavior through its `@tinycloud/operations` dependency; no MCP-generated schema changes in this release.

## 3.1.0

### Minor Changes

- 02b6773: New canonical `agents` space; existing accounts run one bootstrap repair on next sign-in to add it. Bootstrap repair keeps existing account space records (renamed, archived, custom permissions) and only adds missing ones; new `AccountService.spaces.registerMissing()`. A sign-in that skips a non-account canonical space now repairs instead of re-seeding.
- 0652195: Session refresh and account-registry retry now decide from the typed HTTP status instead of the error text.
  - **Typed classification.** The new `authorizationVerdictOf(error)` reads a 4xx/5xx `status`, `statusCode` or `meta.status`, or the `AUTH_UNAUTHORIZED` code. It follows the `cause` chain from the outside in and skips success statuses. The outermost error status decides.
  - **Session refresh.** `withSessionRefresh` signs in again only after a 401. A 403 never triggers a refresh, whatever its body says. To keep the typed status, throw the `ServiceError` or an `Error` with it as `cause`.
  - **Untyped errors.** Message matching is now only a fallback. It drops double-quoted strings first (escape-aware), then takes the first 400-599 status in one of the SDK's diagnostic positions (`: 403` followed by whitespace or the end, `HTTP 401`, `returned 401`, `rejected (401)`, or a trailing `(403)`), and refreshes only if that status is 401. With no status, session wording on the original message decides. Numbers inside paths, ids, ports, byte counts or quoted keys no longer count.
  - **KV messages.** KV 401/403 errors now read `<operation>: <status> - <server text>`. They keep the server text, and `meta` is unchanged. Keys in KV error messages are written with `JSON.stringify`, so a key containing quotes stays well-formed.
  - **Hooks errors.** `HooksService` HTTP failures now carry `meta.status` (and `statusText`).
  - **Account-registry sync.** The wrappers keep the service error or host result as `cause`. These wrappers are `applications.register`, `spaces.syncAccessible`, owned-space activation, owned-space hosting and post-create re-activation. A 401 or 403 therefore stops after one request, even when the body is `Forbidden` or empty, and every wrapper message carries the status.
  - **Owner delegation import.** A failed activation during owner delegation import now keeps the activation result as `cause`.
  - **New method.** `NodeUserAuthorization.hostOwnedSpaceResult()` returns the full `SpaceHostResult`. `hostOwnedSpace()` still returns `boolean`.

- a074fa5: TC-619: When the owner's storage is full, reads keep working and writes fail with one typed error.
  - `db.migrations.apply()` reads the applied-migration list first. A database that is already up to date is opened with that one read and is never written, so an app that ensures its schema on open still loads on a full space or with a read-only session. The metadata table is created only when it is missing and a migration is pending. Before this, every call wrote a batch first, and a full space failed with `SQL batch failed: 402 - Storage quota exceeded…`.
  - KV, SQL and DuckDB report a write rejected for storage with the same codes: `STORAGE_QUOTA_EXCEEDED` (HTTP 402, storage is full) or `STORAGE_LIMIT_REACHED` (HTTP 413, the write is larger than what is left). The message explains that nothing was saved, that reading still works, and what to do. `meta` carries `status`, `usedBytes` and `limitBytes`. A 413 without the node's storage text, such as a proxy's request-size limit, stays `KV_WRITE_FAILED`. Behaviour change: SQL and DuckDB previously reported a 402 as `NETWORK_ERROR`.
  - Vault and secrets writes keep the storage code, message and byte counts. Behaviour change: they previously wrapped them in `STORAGE_ERROR`.
  - New exports `isStorageFullError(error)`, `STORAGE_FULL_MESSAGE` and `STORAGE_WRITE_TOO_LARGE_MESSAGE` let an app detect "storage full" in one place and switch to a read-only view.
  - `account.spaces.list({ preferIndex: true })` still lists accessible spaces when the account space is full. An explicit `account.spaces.syncAccessible()` still reports the failure.
  - node-sdk's sign-in registry sync stops after the first storage-full rejection instead of retrying it three times.

- 045c2d3: Preserve typed, bounded HTTP status and diagnostic body on space hosting, public-space, delegation import, and policy runtime failures. Authorization service results change from domain codes such as `NETWORK_ERROR` or `SPACE_CREATION_FAILED` to `AUTH_UNAUTHORIZED` with `meta.status`; thrown errors expose `status`. `SpaceService.list()` now returns owned-space 401/403 failures rather than success with incomplete spaces, while other failures may still return delegated partial results. Non-auth domain codes remain, but 404/409 messages gain a `: HTTP <status> - <body>` suffix. Export the common HTTP response helper and validated capability classifier for SDK consumers.
- 698654e: TC-736: KV change feed client for `tinycloud.kv/sync` (tinycloud-node TC-732).
  - `kv.changes({ prefix, cursor?, limit?, retentionGrant?, signal?, timeout? })` reads one page of the ordered, delete-aware feed for a prefix and returns `{ changes, more, cursor, source, authority }`. Each change is a key's latest state (`{ key, deleted: false, etag, metadata }` or `{ key, deleted: true }`); read content with `get`/`batchGet` and check it against the ETag. A page never splits one invocation, so it can hold more than `limit` changes, and it can be empty with `more: true`. The cursor is opaque. The node must advertise `kv-sync-v1` in `/info`.
  - `prefix` and the returned keys are full paths in the space; the service's configured prefix is not applied. On a prefixed `KVService` such as `DelegatedAccess.kv`, strip that prefix before calling `get(change.key)`, or use `kv.withPrefix(path).changes()`, which follows everything under `path/` and returns keys relative to it. An empty prefix, on either form, is refused with `INVALID_INPUT`.
  - Errors: HTTP 410 is `KV_SYNC_RESET_REQUIRED` with `meta.reason` (`cursor-invalid` or `position-unknown`): discard sync state and restart without a cursor. A 401 naming `delegation-revoked` or `delegation-ancestor-revoked` is `AUTH_DELEGATION_REVOKED` or `AUTH_DELEGATION_ANCESTOR_REVOKED`. A refused retention grant (403) is `KV_RETENTION_GRANT_REFUSED` with `meta.reason`. A 404 for an unhosted space is `KV_NOT_FOUND`. The timeout and abort signal stay in force while an error body is read.
  - `KVAction.SYNC`, `KVAction.RETAIN`, `KV.SYNC` and `KV.RETAIN` name the new abilities. The vendored capability registry is re-vendored from tinycloud-node `d7f511f`, which registers both.
  - `tinycloud.kv/sync` and `tinycloud.kv/retain` must be granted by name. `actionContains` (exported with the new `isExplicitOnlyAction`), `SharingService.preflightGenerate()`/`generate()` and node-sdk's runtime-grant check no longer let `*` or `tinycloud.kv/*` cover them, matching the node. No default session or manifest includes them. Behaviour changes: a session holding only `tinycloud.kv/*` can no longer delegate either ability onward without a prompt, and a share asking for either under a `*` registry entry now goes to `onRootDelegationNeeded`. `SharingService` now uses `actionContains` for every action, so a `tinycloud.kv/*` registry entry covers the other KV actions there too, as it already did elsewhere.
  - Type-level break for outside implementers: `IKVService` (and the `IKVServiceLike` that `PrefixedKVService` wraps) gains a required `changes(options)` member, and `IPrefixedKVService` gains `changes(options?)`. A custom class or object that implements these interfaces must add the method to compile.
  - `secrets.listAll()` now fails with `INVALID_INPUT` when the node repeats a continuation cursor, instead of looping on a node that ignores list cursors.

### Patch Changes

- 6484eba: Policy root revocations (`revokePolicyRootV3`) are stamped in whole seconds. The Node refuses a revocation time it can't reproduce exactly, and its formatter drops trailing zeros from the fraction, so about one revocation in ten (any stamped at a millisecond ending in 0) was refused with `403 root-revocation-time-invalid` (TC-601). Share's Revoke button and `tc share revoke` both use this function.
- dca972f: A local-key grant of only raw decrypt on the owner's encryption network can be stored and used again (TC-609). `tc auth request --grant` and a secret read's escalation activated such a grant, then refused to store it, because verifying it reused the persisted-session check that a session's ReCap authorizes its primary space, and a raw network names no space. The new WASM export `validateSessionGrant` (optional `IWasmBindings.validateSessionGrant`, implemented by `NodeWasmBindings`) runs the same signature, signer, audience, lifetime, ReCap and CID checks, and waives the space check only for a grant whose ReCap holds nothing but raw encryption-network resources; a grant with no ReCap authority is refused. `TinyCloudNode.verifySessionGrant` uses it, falling back to `validatePersistedSession` (which refuses decrypt-only grants) for bindings without it. Restoring a session still uses `validatePersistedSession` and its space check.
- 2c703fc: SDK Core carries an explicit target-space and command-scoped authority CID when signing CLI revocations. The node SDK preserves raw CID ReCap resources and maps root raw-CID activation failures to the CLI's CID-bound owner-space fallback; the no-options `revokeDelegation(cid)` API retains its existing behavior.
- Updated dependencies [02b6773]
- Updated dependencies [ee4fd2d]
- Updated dependencies [37123c3]
- Updated dependencies [0652195]
- Updated dependencies [6de6688]
- Updated dependencies [a074fa5]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [b0972e5]
- Updated dependencies [698654e]
- Updated dependencies [4df61ed]
- Updated dependencies [d11a8b6]
  - @tinycloud/bootstrap@2.8.0
  - @tinycloud/sdk-services@3.1.0
  - @tinycloud/share-envelope@1.1.0
  - @tinycloud/share-sdk@1.1.0

## 3.1.0-beta.14

### Patch Changes

- Updated dependencies [4df61ed]
  - @tinycloud/sdk-services@3.1.0-beta.14

## 3.1.0-beta.13

### Patch Changes

- Updated dependencies [d11a8b6]
  - @tinycloud/sdk-services@3.1.0-beta.13

## 3.1.0-beta.12

### Patch Changes

- 2c703fc: SDK Core carries an explicit target-space and command-scoped authority CID when signing CLI revocations. The node SDK preserves raw CID ReCap resources and maps root raw-CID activation failures to the CLI's CID-bound owner-space fallback; the no-options `revokeDelegation(cid)` API retains its existing behavior.

## 3.1.0-beta.11

### Minor Changes

- 02b6773: New canonical `agents` space; existing accounts run one bootstrap repair on next sign-in to add it. Bootstrap repair keeps existing account space records (renamed, archived, custom permissions) and only adds missing ones; new `AccountService.spaces.registerMissing()`. A sign-in that skips a non-account canonical space now repairs instead of re-seeding.

### Patch Changes

- Updated dependencies [02b6773]
  - @tinycloud/bootstrap@2.8.0-beta.1
  - @tinycloud/sdk-services@3.1.0-beta.11

## 3.1.0-beta.10

### Patch Changes

- Updated dependencies [37123c3]
  - @tinycloud/sdk-services@3.1.0-beta.10

## 3.1.0-beta.9

### Minor Changes

- 698654e: TC-736: KV change feed client for `tinycloud.kv/sync` (tinycloud-node TC-732).
  - `kv.changes({ prefix, cursor?, limit?, retentionGrant?, signal?, timeout? })` reads one page of the ordered, delete-aware feed for a prefix and returns `{ changes, more, cursor, source, authority }`. Each change is a key's latest state (`{ key, deleted: false, etag, metadata }` or `{ key, deleted: true }`); read content with `get`/`batchGet` and check it against the ETag. A page never splits one invocation, so it can hold more than `limit` changes, and it can be empty with `more: true`. The cursor is opaque. The node must advertise `kv-sync-v1` in `/info`.
  - `prefix` and the returned keys are full paths in the space; the service's configured prefix is not applied. On a prefixed `KVService` such as `DelegatedAccess.kv`, strip that prefix before calling `get(change.key)`, or use `kv.withPrefix(path).changes()`, which follows everything under `path/` and returns keys relative to it. An empty prefix, on either form, is refused with `INVALID_INPUT`.
  - Errors: HTTP 410 is `KV_SYNC_RESET_REQUIRED` with `meta.reason` (`cursor-invalid` or `position-unknown`): discard sync state and restart without a cursor. A 401 naming `delegation-revoked` or `delegation-ancestor-revoked` is `AUTH_DELEGATION_REVOKED` or `AUTH_DELEGATION_ANCESTOR_REVOKED`. A refused retention grant (403) is `KV_RETENTION_GRANT_REFUSED` with `meta.reason`. A 404 for an unhosted space is `KV_NOT_FOUND`. The timeout and abort signal stay in force while an error body is read.
  - `KVAction.SYNC`, `KVAction.RETAIN`, `KV.SYNC` and `KV.RETAIN` name the new abilities. The vendored capability registry is re-vendored from tinycloud-node `d7f511f`, which registers both.
  - `tinycloud.kv/sync` and `tinycloud.kv/retain` must be granted by name. `actionContains` (exported with the new `isExplicitOnlyAction`), `SharingService.preflightGenerate()`/`generate()` and node-sdk's runtime-grant check no longer let `*` or `tinycloud.kv/*` cover them, matching the node. No default session or manifest includes them. Behaviour changes: a session holding only `tinycloud.kv/*` can no longer delegate either ability onward without a prompt, and a share asking for either under a `*` registry entry now goes to `onRootDelegationNeeded`. `SharingService` now uses `actionContains` for every action, so a `tinycloud.kv/*` registry entry covers the other KV actions there too, as it already did elsewhere.
  - Type-level break for outside implementers: `IKVService` (and the `IKVServiceLike` that `PrefixedKVService` wraps) gains a required `changes(options)` member, and `IPrefixedKVService` gains `changes(options?)`. A custom class or object that implements these interfaces must add the method to compile.
  - `secrets.listAll()` now fails with `INVALID_INPUT` when the node repeats a continuation cursor, instead of looping on a node that ignores list cursors.

### Patch Changes

- Updated dependencies [698654e]
  - @tinycloud/sdk-services@3.1.0-beta.9
  - @tinycloud/bootstrap@2.8.0-beta.0

## 3.1.0-beta.8

### Patch Changes

- dca972f: A local-key grant of only raw decrypt on the owner's encryption network can be stored and used again (TC-609). `tc auth request --grant` and a secret read's escalation activated such a grant, then refused to store it, because verifying it reused the persisted-session check that a session's ReCap authorizes its primary space, and a raw network names no space. The new WASM export `validateSessionGrant` (optional `IWasmBindings.validateSessionGrant`, implemented by `NodeWasmBindings`) runs the same signature, signer, audience, lifetime, ReCap and CID checks, and waives the space check only for a grant whose ReCap holds nothing but raw encryption-network resources; a grant with no ReCap authority is refused. `TinyCloudNode.verifySessionGrant` uses it, falling back to `validatePersistedSession` (which refuses decrypt-only grants) for bindings without it. Restoring a session still uses `validatePersistedSession` and its space check.

## 3.1.0-beta.7

### Patch Changes

- Updated dependencies [ee4fd2d]
  - @tinycloud/sdk-services@3.1.0-beta.7

## 3.1.0-beta.6

### Minor Changes

- 045c2d3: Preserve typed, bounded HTTP status and diagnostic body on space hosting, public-space, delegation import, and policy runtime failures. Authorization service results change from domain codes such as `NETWORK_ERROR` or `SPACE_CREATION_FAILED` to `AUTH_UNAUTHORIZED` with `meta.status`; thrown errors expose `status`. `SpaceService.list()` now returns owned-space 401/403 failures rather than success with incomplete spaces, while other failures may still return delegated partial results. Non-auth domain codes remain, but 404/409 messages gain a `: HTTP <status> - <body>` suffix. Export the common HTTP response helper and validated capability classifier for SDK consumers.

### Patch Changes

- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
  - @tinycloud/sdk-services@3.1.0-beta.6
  - @tinycloud/share-sdk@1.1.0-beta.2

## 3.1.0-beta.4

### Patch Changes

- Updated dependencies [b0972e5]
  - @tinycloud/share-sdk@1.1.0-beta.1

## 3.1.0-beta.3

### Patch Changes

- 6484eba: Policy root revocations (`revokePolicyRootV3`) are stamped in whole seconds. The Node refuses a revocation time it can't reproduce exactly, and its formatter drops trailing zeros from the fraction, so about one revocation in ten (any stamped at a millisecond ending in 0) was refused with `403 root-revocation-time-invalid` (TC-601). Share's Revoke button and `tc share revoke` both use this function.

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
  - @tinycloud/sdk-services@3.1.0-beta.2

## 3.1.0-beta.1

### Minor Changes

- 0652195: Session refresh and account-registry retry now decide from the typed HTTP status instead of the error text.
  - **Typed classification.** The new `authorizationVerdictOf(error)` reads a 4xx/5xx `status`, `statusCode` or `meta.status`, or the `AUTH_UNAUTHORIZED` code. It follows the `cause` chain from the outside in and skips success statuses. The outermost error status decides.
  - **Session refresh.** `withSessionRefresh` signs in again only after a 401. A 403 never triggers a refresh, whatever its body says. To keep the typed status, throw the `ServiceError` or an `Error` with it as `cause`.
  - **Untyped errors.** Message matching is now only a fallback. It drops double-quoted strings first (escape-aware), then takes the first 400-599 status in one of the SDK's diagnostic positions (`: 403` followed by whitespace or the end, `HTTP 401`, `returned 401`, `rejected (401)`, or a trailing `(403)`), and refreshes only if that status is 401. With no status, session wording on the original message decides. Numbers inside paths, ids, ports, byte counts or quoted keys no longer count.
  - **KV messages.** KV 401/403 errors now read `<operation>: <status> - <server text>`. They keep the server text, and `meta` is unchanged. Keys in KV error messages are written with `JSON.stringify`, so a key containing quotes stays well-formed.
  - **Hooks errors.** `HooksService` HTTP failures now carry `meta.status` (and `statusText`).
  - **Account-registry sync.** The wrappers keep the service error or host result as `cause`. These wrappers are `applications.register`, `spaces.syncAccessible`, owned-space activation, owned-space hosting and post-create re-activation. A 401 or 403 therefore stops after one request, even when the body is `Forbidden` or empty, and every wrapper message carries the status.
  - **Owner delegation import.** A failed activation during owner delegation import now keeps the activation result as `cause`.
  - **New method.** `NodeUserAuthorization.hostOwnedSpaceResult()` returns the full `SpaceHostResult`. `hostOwnedSpace()` still returns `boolean`.

### Patch Changes

- Updated dependencies [0652195]
  - @tinycloud/sdk-services@3.1.0-beta.1

## 3.0.1-beta.0

### Patch Changes

- Updated dependencies [6de6688]
  - @tinycloud/share-envelope@1.1.0-beta.0
  - @tinycloud/share-sdk@1.0.1-beta.0

## 3.0.0

### Major Changes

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

- a132b77: `tc share publish` refuses a session whose authority for an anyone-with-link share carries signed restrictions (caveats) before storing anything, so a refused publish no longer leaves an orphaned file. It exits 5 with `PERMISSION_DENIED` and says to approve Share publishing without restrictions on a new, dedicated profile (`tc init --name publisher --key-only && tc --profile publisher enable share`). A caveat only on authority the link does not use (such as `tinycloud.capabilities/read` or the addressed `shares/` prefix) does not block publishing, and a session that lacks the link's authority altogether is also refused with `PERMISSION_DENIED` before upload. Addressed (`--to`) shares and signer-backed local-key profiles are unchanged.

  `SharingService.preflightGenerate({ path, actions, expiry })` reports, without side effects, whether the session's own authority can issue the delegation `generate` would create: `"ok"`, `"caveated"` (only caveated entries cover it) or `"not-covered"`. It does not consult `onRootDelegationNeeded`.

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
- 31043b5: Finish the TC-500 production receiver path: authorize exact-email notifications
  for Policy/v3 shares through a Node-signed, single-use delivery receipt, and let
  the receiver use an enabled degraded acquisition profile while continuing to
  reject disabled profiles.
- d8b122e: Bind restored-session share publication to the signed owner space, compare EIP-155 owner addresses without case sensitivity, classify authority failures, and constrain implicit share expiry to session lifetime.
- d8b122e: Preserve actionable sharing and KV authorization diagnostics while keeping CLI output safe and session expiry guidance prioritized.
- d8b122e: Restore backwards-compatible auth codes and preserve typed session and authorization diagnostics across SDK boundaries.
- d8b122e: Harden share publication expiry clamping and map restored-session and authorization failures to typed, safe errors.
- 2e9db6e: Owner-only (email-addressed) Share links published by the CLI now open in the Share viewer, and CLI `--to domain:` shares now work. The CLI commits the recipient's mailbox credential in the policy (Policy/v2) and publishes the owner's node location record before publishing.
  - `publishAddressedShare` refuses an exact-email share without a credential requirement bound to the address. Previously such a share was signed as Policy/v1, which no receiver accepts.
  - The new `addressedCredentialRequirement(target)` builds the commitment for email and email-domain targets.
  - The new `prepareAddressedShare(request)` runs every target, recipient, filename and action check, with no side effects. The CLI calls it before publishing the location record or uploading, so a refused share (for example `--to domain:… --action edit`) leaves nothing behind.
  - `notifyShare` matches, keys and delivers on the canonical mailbox, so `tc share publish --to email:Foo@x.com --notify` and `tc share notify --to Foo@x.com` invite `foo@x.com`. The CLI canonicalizes `--to` mailboxes and domains up front, and an invalid one reports the specific reason.
  - A location registry outage during `tc share publish` (network error, 5xx, 408 or 429) reports `UNAVAILABLE` (exit 4) with a retry hint. A registry rejection (any other 4xx, or an invalid record) reports `REGISTRY_REJECTED` (exit 6) and says that retrying will not help. sdk-core throws the new `LocationRegistryHttpError`, which carries the HTTP `status`, for registry HTTP failures; the message text is unchanged.
  - `canonicalMailbox`, `canonicalEmailDomain`, `isCanonicalEmailDomain` and `mailboxBelongsToDomain` now live in `@tinycloud/share-envelope`. `@tinycloud/sdk-core` re-exports them unchanged.

- Updated dependencies [46c83a7]
- Updated dependencies [b0069f7]
- Updated dependencies [dc92402]
- Updated dependencies [cc27c3a]
- Updated dependencies [c690844]
- Updated dependencies [c690844]
- Updated dependencies [b852650]
- Updated dependencies [026bf15]
- Updated dependencies [70e6c95]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [2e9db6e]
- Updated dependencies [bf6fbd1]
  - @tinycloud/sdk-services@3.0.0
  - @tinycloud/share-sdk@1.0.0
  - @tinycloud/share-envelope@1.0.0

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
  - @tinycloud/share-sdk@1.0.0-beta.9

## 3.0.0-beta.18

### Minor Changes

- a132b77: `tc share publish` refuses a session whose authority for an anyone-with-link share carries signed restrictions (caveats) before storing anything, so a refused publish no longer leaves an orphaned file. It exits 5 with `PERMISSION_DENIED` and says to approve Share publishing without restrictions on a new, dedicated profile (`tc init --name publisher --key-only && tc --profile publisher enable share`). A caveat only on authority the link does not use (such as `tinycloud.capabilities/read` or the addressed `shares/` prefix) does not block publishing, and a session that lacks the link's authority altogether is also refused with `PERMISSION_DENIED` before upload. Addressed (`--to`) shares and signer-backed local-key profiles are unchanged.

  `SharingService.preflightGenerate({ path, actions, expiry })` reports, without side effects, whether the session's own authority can issue the delegation `generate` would create: `"ok"`, `"caveated"` (only caveated entries cover it) or `"not-covered"`. It does not consult `onRootDelegationNeeded`.

## 3.0.0-beta.17

### Patch Changes

- Updated dependencies [bf6fbd1]
  - @tinycloud/share-sdk@1.0.0-beta.8

## 3.0.0-beta.15

### Patch Changes

- 2e9db6e: Owner-only (email-addressed) Share links published by the CLI now open in the Share viewer, and CLI `--to domain:` shares now work. The CLI commits the recipient's mailbox credential in the policy (Policy/v2) and publishes the owner's node location record before publishing.
  - `publishAddressedShare` refuses an exact-email share without a credential requirement bound to the address. Previously such a share was signed as Policy/v1, which no receiver accepts.
  - The new `addressedCredentialRequirement(target)` builds the commitment for email and email-domain targets.
  - The new `prepareAddressedShare(request)` runs every target, recipient, filename and action check, with no side effects. The CLI calls it before publishing the location record or uploading, so a refused share (for example `--to domain:… --action edit`) leaves nothing behind.
  - `notifyShare` matches, keys and delivers on the canonical mailbox, so `tc share publish --to email:Foo@x.com --notify` and `tc share notify --to Foo@x.com` invite `foo@x.com`. The CLI canonicalizes `--to` mailboxes and domains up front, and an invalid one reports the specific reason.
  - A location registry outage during `tc share publish` (network error, 5xx, 408 or 429) reports `UNAVAILABLE` (exit 4) with a retry hint. A registry rejection (any other 4xx, or an invalid record) reports `REGISTRY_REJECTED` (exit 6) and says that retrying will not help. sdk-core throws the new `LocationRegistryHttpError`, which carries the HTTP `status`, for registry HTTP failures; the message text is unchanged.
  - `canonicalMailbox`, `canonicalEmailDomain`, `isCanonicalEmailDomain` and `mailboxBelongsToDomain` now live in `@tinycloud/share-envelope`. `@tinycloud/sdk-core` re-exports them unchanged.

- Updated dependencies [2e9db6e]
  - @tinycloud/share-envelope@1.0.0-beta.5
  - @tinycloud/share-sdk@1.0.0-beta.7

## 3.0.0-beta.14

### Patch Changes

- d8b122e: Bind restored-session share publication to the signed owner space, compare EIP-155 owner addresses without case sensitivity, classify authority failures, and constrain implicit share expiry to session lifetime.
- d8b122e: Preserve actionable sharing and KV authorization diagnostics while keeping CLI output safe and session expiry guidance prioritized.
- d8b122e: Restore backwards-compatible auth codes and preserve typed session and authorization diagnostics across SDK boundaries.
- d8b122e: Harden share publication expiry clamping and map restored-session and authorization failures to typed, safe errors.
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
  - @tinycloud/share-sdk@1.0.0-beta.6
  - @tinycloud/sdk-services@3.0.0-beta.14

## 3.0.0-beta.13

### Patch Changes

- 036ce34: Raise the default sign-in session lifetime (`EXPIRY.SESSION_MS`) from 7 days to 30 days. `TinyCloudNode`, `NodeUserAuthorization`, `TinyCloudWeb`, and the `delegateTo` default expiry inherit the new value when `sessionExpirationMs` / `expiry` is not set. Long-running backend services and agents now re-sign in less often; revocation remains the control for ending a session early, and delegations minted from a session stay bounded by the session's expiry. Share-link (`EXPIRY.SHARE_MS`, 7 days), app manifest, ephemeral, and signed-read-URL defaults are unchanged.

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
  - @tinycloud/share-sdk@1.0.0-beta.5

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
  - @tinycloud/sdk-services@3.0.0-beta.10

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

## 3.0.0-beta.8

### Patch Changes

- 46c83a7: Add `secrets.listAll()` to discover global and scoped secret names across the
  canonical vault keyset without decrypting secret values.
- Updated dependencies [46c83a7]
  - @tinycloud/sdk-services@3.0.0-beta.8

## 3.0.0-beta.7

### Minor Changes

- 657c1ff: Route accountless credential policy admission to the embedded TinyCloud Node
  runtime and activate the ordinary result through generic `/delegate`, with no
  Share data-plane request.

### Patch Changes

- Updated dependencies [026bf15]
  - @tinycloud/share-sdk@0.3.0-beta.2
  - @tinycloud/share-envelope@0.2.1-beta.2

## 3.0.0-beta.6

### Patch Changes

- 31043b5: Finish the TC-500 production receiver path: authorize exact-email notifications
  for Policy/v3 shares through a Node-signed, single-use delivery receipt, and let
  the receiver use an enabled degraded acquisition profile while continuing to
  reject disabled profiles.

## 3.0.0-beta.5

### Patch Changes

- Updated dependencies [dc92402]
  - @tinycloud/share-envelope@0.2.1-beta.1
  - @tinycloud/share-sdk@0.3.0-beta.1

## 3.0.0-beta.2

### Minor Changes

- b0069f7: Add first-class accountless share receiving with session-key credential binding, strict PolicyCredentialPresentation/v4 admission, ordinary delegation invocation, and post-render private import into `files-for-you`.

### Patch Changes

- Updated dependencies [b0069f7]
  - @tinycloud/share-sdk@0.3.0-beta.0
  - @tinycloud/share-envelope@0.2.1-beta.0

## 3.0.0-beta.1

### Minor Changes

- 4b60562: Add the OAuth `tinycloud:manage-key` canonical-key signer and the public web
  SDK session helper. The signer preserves the exact SIWE/ReCap bytes, uses a
  cookie-free client token only, validates the canonical identity and signature,
  and exposes terminal OAuth policy errors.

## 3.0.0-beta.0

### Patch Changes

- ce34dc1: Add the SDK-owned `<tinycloud-credential-acquisition>` element and controller
  for first-party inline credential issuance. The Web SDK now renders the
  descriptor-driven ceremony inside the caller's document, reuses the active
  TinyCloud/OpenKey session for holder binding, and keeps OpenCredentials
  transport, verification, durable storage, and proof submission SDK-owned.
  Existing redirect and headless credential-acquisition behavior is unchanged.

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

- 9fd8752: Establish the canonical browser- and Node-safe Share envelope codecs and headless SDK foundation. Tracks TC-401's receiveShare parity contract.
- 4ce36a6: Add typed recipient-DID/device authorization, exact-email and domain policy publication/claim resume seams, idempotent notification outcomes, encrypted sender history views, target-aware revocation, and explicit read-only tc1 migration helpers to the canonical Share SDK and CLI.
- 55e76c5: Recognize grouped manifest actions when a verified ReCap returns one capability entry per action.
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

- a7e3668: Sol final-continuation-review fixes on the OpenKey authorization consumer.
  Every claim below corresponds to a delivered test that fails on the prior
  implementation and passes with these changes.

  Requirement 1 — Canonical four-part action IDs across every producer/consumer.

  The on-wire structure of a TinyCloud ReCap resource is
  `<space>/<short-service>[/<sub-path>]`; the WASM `parseRecapFromSiwe`
  emitter strips the `<short-service>` segment out of `entry.path`. The
  prior `signInWithOpenKeyResult` inline resource parser kept the service
  segment INSIDE `path` (e.g. `path="kv"` for a `<space>/kv` resource),
  which produced a canonical four-part ID that never matched what OpenKey
  emits via `computeActionKey` (which uses WASM `entry.path` directly).
  Real production round-trips through the widget → API → js-sdk consumer
  therefore fell through the `grantedFourPartIndex.get(rawKey)` lookup
  silently — Sol explicitly cited this as blocking approval.

  Delivered:
  - `packages/sdk-core/src/authorization/openkey-protocol.ts` exports
    `parseCanonicalRecapResource(resource)` — a pure helper that strips
    the `<short-service>` segment out of `path` for `tinycloud:` URIs and
    returns non-`tinycloud:` URIs unchanged (e.g. raw
    `urn:tinycloud:encryption:...` resources emitted via `rawAbilities`).
  - `NodeUserAuthorization.signInWithOpenKeyResult` uses this helper for
    both `grantedFourPartIndex` construction AND permissions-entry
    resolution. Non-`tinycloud:` URIs are now correctly resolved as
    space-verbatim (no `<short>` reconstruction).
  - Every test helper and integration test that builds four-part IDs from
    a signed SIWE now walks through `parseCanonicalRecapResource` — the
    `signInWithOpenKey.e2e.test.ts` `makeSimulatedOpenKey` bridge and
    the `signInWithOpenKeyResult.test.ts` `deriveSelectedActionKeysFromSiwe`
    and `derivePermissionsFromSiwe` helpers.
  - Tests in
    `packages/sdk-core/src/authorization/openkey-protocol.test.ts::parseCanonicalRecapResource`
    cover: whole-space grant (`path` empty), path-scoped grant (short
    stripped), repeated-space grant (`path` = space), non-tinycloud URN
    passthrough, and a cross-check against hardcoded expected-path values
    that match what real WASM `parseRecapFromSiwe` emits for those URI
    shapes (verified against a real WASM build offline; this test does not
    invoke WASM at runtime). The actual live-WASM evidence is in the
    separate mandatory cross-repository Hono finalize test.

  Requirement 1 (final) — Wire-format acceptance test at the HTTP boundary.

  Sol's final rejection called out that the js-sdk-side round-trip test
  routed through the `wireOpenKeyAuthorize` bridge and never handed a
  byte-shaped Hono `/authorize-sign` finalize body to the REAL
  `signInWithOpenKeyResult` consumer. The bridge translates types but
  does not fabricate any protocol fields — nevertheless, exercising
  the consumer with a directly-constructed wire body proves the
  contract at the exact boundary a compromised OpenKey response could
  attack.

  Delivered:
  - New tests in
    `packages/node-sdk/src/authorization/NodeUserAuthorization.signInWithOpenKeyResult.test.ts`: - `signInWithOpenKeyResult accepts a finalize body in the EXACT
wire shape the Hono /authorize-sign route emits` builds a real
    prepared session via the SDK, signs the exact prepared SIWE
    bytes with the local signer, and assembles a finalize body byte-
    for-byte in the Hono route's response shape (`{ protocolVersion,
address, signature, signedMessage, selectedActionKeys, permissions
}`). Passes DIRECTLY to `signInWithOpenKeyResult` — no bridge, no
    simulator. Asserts the consumer accepts the wire body end-to-end
    and produces a client session with the correct address and
    signed bytes. - `signInWithOpenKeyResult accepts a NARROWED finalize body in the
Hono /authorize-sign wire shape` performs the same test with a
    narrowed SIWE (regenerated via WASM `prepareSession`, which is
    exactly what OpenKey's `narrowSiwePreservingImmutable` calls),
    proving the consumer accepts both the identity round-trip and
    the narrowing round-trip when handed the actual Hono wire body.
  - Companion test on the OpenKey side
    (`apps/api/src/__tests__/delegate-authorize-sign-nodeauth-e2e.test.ts::
finalize body validates against a MIRROR of every
signInWithOpenKeyResult wire-format check`) asserts every wire-
    format guard the SDK consumer runs (protocolVersion, address shape,
    signature-verify, SIWE parseability, canonical four-part IDs, no
    duplicates, non-empty permissions, actions grounded in ATT). Together
    the two tests cover the boundary from BOTH sides using real
    production code paths.

  Requirement 2 — Narrowed OpenKey SIWE accepted by the SDK consumer.

  `WASM.prepareSession` renders the ENTIRE SIWE statement from the ReCap
  contents ("I further authorize the stated URI to perform the following
  actions on my behalf: ..."). Narrowing the ReCap therefore ALWAYS
  changes the statement. The prior `diffImmutableSiweFields` included
  `statement` in the immutable set unconditionally, which caused every
  legitimate narrowing to fail with `altered immutable SIWE fields:
statement` — the exact production round-trip failure Sol cited.

  Delivered:
  - `diffImmutableSiweFields(original, signed, { originalHasRecap })`
    accepts an optional flag. When `originalHasRecap === true`,
    `statement` is EXCLUDED from the diff and the ReCap subset check
    (`unauthorizedRecapCapabilities`) is the authoritative narrowing
    gate. When `originalHasRecap === false` (plain SIWE, no `urn:recap:`
    resource), `statement` remains byte-immutable — a caller-authored
    statement must not silently drift.
  - `NodeUserAuthorization.signInWithOpenKeyResult` computes
    `originalHasRecap` from the prepared SIWE and passes it through.
  - Tests:
    - `NodeUserAuthorization.signInWithOpenKeyResult.test.ts` — a
      narrowed-SIWE-with-ReCap-derived-statement test proves the full
      round-trip completes (was: rejected) AND asserts the pre-condition
      that the statement genuinely differs pre/post narrowing.
    - A contrapositive test proves `diffImmutableSiweFields` still
      rejects statement drift when `originalHasRecap: false`.

  What these changesets do NOT claim:
  - Cross-repo module import: the js-sdk and OpenKey ship independently
    with separate package managers and separate WASM builds. Instead,
    the js-sdk test constructs a Hono-route-shaped finalize body and
    hands it directly to the REAL `signInWithOpenKeyResult` consumer,
    while the matching OpenKey-side test asserts the actual `/authorize-
sign` route emits a response that passes every wire-format check
    the SDK runs. Together the two tests cover the boundary end-to-end.
  - Cross-signing broadening: the strict caveat multiset equality that
    Sol required lives on the OpenKey server side (see the matching
    OpenKey changeset). The js-sdk `unauthorizedRecapCapabilities` was
    already strict — no behaviour change on this side.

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

- 10363b6: Stop pulling the Node `crypto-browserify` polyfill tree (crypto-browserify, elliptic,
  asn1.js, diffie-hellman, public-encrypt, create-ecdh, miller-rabin, bn.js,
  browserify-sign, md5.js, ripemd160, sha.js, hash.js, readable-stream, vm-browserify)
  into downstream browser bundles (TC-291).

  `packages/sdk-core/tsup.config.ts` bundles `multiformats` and the `@multiformats/*`
  packages (`noExternal`) so the published CJS entrypoints don't emit unsupported
  `require()` calls for these ESM-only packages. tsup/esbuild defaults to `platform:
"node"` for that bundling step, which resolves each dependency's `package.json`
  `"exports"`/`"browser"` conditions as Node would — so the _published_ `sdk-core`
  dist ended up with a literal `import crypto from "crypto"` inlined from
  `multiformats/dist/src/hashes/sha2.js`, and a literal `import vm from "vm"` inlined
  from `function-timeout` (reached via `@chainsafe/is-ip`'s `"node"`-conditioned export
  inside `@multiformats/multiaddr`'s IP parsing). No downstream bundler could ever pick
  either package's browser-safe variant, because the Node variant was already baked in
  before the consumer's bundler ever saw the code. Webpack then satisfied the bare
  `crypto`/`vm` imports via its `resolve.fallback` polyfills, dragging in the entire tree.

  Fix: set `platform: "browser"` on the tsup config. This does not externalize anything
  (so the CJS entrypoint constraint that motivated `noExternal` is untouched — it's still
  a single self-contained bundle) — it only changes which `"exports"`/`"browser"`
  conditions esbuild satisfies while resolving the bundled subtree, so `multiformats`
  inlines its WebCrypto-based hasher (`crypto.subtle.digest`) and `@chainsafe/is-ip` /
  `function-timeout` inline their non-Node variants (no `vm`). Node 20+ (this package's
  `engines` floor) ships a global `WebCrypto` (`globalThis.crypto`), so the
  browser-conditioned code runs correctly under Node too — both the ESM and CJS
  entrypoints for every export (`.`, `./bootstrap`, `./policy`, `./requester`,
  `./delegations`) still import and execute cleanly in Node, verified by actually
  calling a `multiformats`-hashing function (`canonicalOwnerSharePolicy`) through each
  built artifact and confirming the CID matches across ESM/CJS.

  Measured with a minimal consumer bundle mirroring `packages/web-sdk/webpack.config.cjs`
  (same `resolve.conditionNames`/`mainFields`/`fallback`, same plugins, `library: {type:
"module"}` output so the imports aren't tree-shaken away) importing
  `@tinycloud/sdk-core` + `@tinycloud/sdk-core/delegations`:

  |         |      Before |     After |
  | ------- | ----------: | --------: |
  | raw     | 1,954,970 B | 857,034 B |
  | gzip -9 |   524,474 B | 248,893 B |

  `crypto-browserify`, the real `elliptic` package, `vm-browserify`, `asn1.js`,
  `browserify-sign`, `diffie-hellman`, `miller-rabin`, `create-ecdh`, and `md5.js` are
  present in the "before" bundle's webpack module graph and entirely absent from
  "after". The one remaining `bn.js`/`elliptic.js` hit after the fix is
  `@ethersproject/signing-key`'s own file (real secp256k1 signing needed by
  `siwe`/`ethers`, unrelated to this polyfill chain).

  This harness was used instead of `packages/web-sdk`'s own build because that
  package's `src/modules/tcw.ts` currently fails to typecheck against the current
  `sdk-core`/`sdk-services` APIs for unrelated, pre-existing reasons (e.g.
  `createOwnerDelegation` vs. the current `createDelegation`, missing
  `@tinycloud/web-sdk-wasm` build output) — worth a look, but out of scope here.

- Updated dependencies [44ecf56]
- Updated dependencies [b38dd12]
- Updated dependencies [68faad4]
- Updated dependencies [17d5662]
- Updated dependencies [2a77ebc]
- Updated dependencies [705685e]
- Updated dependencies [d4ec80a]
- Updated dependencies [1103359]
- Updated dependencies [9fd8752]
- Updated dependencies [4ce36a6]
- Updated dependencies [cc75957]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
- Updated dependencies [f0842d8]
- Updated dependencies [d894c57]
- Updated dependencies [7805213]
  - @tinycloud/sdk-services@2.11.0
  - @tinycloud/bootstrap@2.7.0
  - @tinycloud/share-sdk@0.2.0
  - @tinycloud/share-envelope@0.2.0

## 2.11.0-beta.12

### Patch Changes

- Updated dependencies [7805213]
  - @tinycloud/share-envelope@0.2.0-beta.1
  - @tinycloud/share-sdk@0.2.0-beta.2

## 2.11.0-beta.11

### Minor Changes

- d894c57: TC-393: recover incomplete account bootstrap with a durable account-space
  completion marker, canonical account registry read/create-update/list, delegation,
  capabilities-read, marker, and SQL coverage, and an idempotent
  repair pass. One-shot CoordinationOS OpenKey sessions now explicitly disable
  client-side bootstrap.

### Patch Changes

- Updated dependencies [d894c57]
  - @tinycloud/bootstrap@2.7.0-beta.1
  - @tinycloud/sdk-services@2.11.0-beta.11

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

- a7e3668: Sol final-continuation-review fixes on the OpenKey authorization consumer.
  Every claim below corresponds to a delivered test that fails on the prior
  implementation and passes with these changes.

  Requirement 1 — Canonical four-part action IDs across every producer/consumer.

  The on-wire structure of a TinyCloud ReCap resource is
  `<space>/<short-service>[/<sub-path>]`; the WASM `parseRecapFromSiwe`
  emitter strips the `<short-service>` segment out of `entry.path`. The
  prior `signInWithOpenKeyResult` inline resource parser kept the service
  segment INSIDE `path` (e.g. `path="kv"` for a `<space>/kv` resource),
  which produced a canonical four-part ID that never matched what OpenKey
  emits via `computeActionKey` (which uses WASM `entry.path` directly).
  Real production round-trips through the widget → API → js-sdk consumer
  therefore fell through the `grantedFourPartIndex.get(rawKey)` lookup
  silently — Sol explicitly cited this as blocking approval.

  Delivered:
  - `packages/sdk-core/src/authorization/openkey-protocol.ts` exports
    `parseCanonicalRecapResource(resource)` — a pure helper that strips
    the `<short-service>` segment out of `path` for `tinycloud:` URIs and
    returns non-`tinycloud:` URIs unchanged (e.g. raw
    `urn:tinycloud:encryption:...` resources emitted via `rawAbilities`).
  - `NodeUserAuthorization.signInWithOpenKeyResult` uses this helper for
    both `grantedFourPartIndex` construction AND permissions-entry
    resolution. Non-`tinycloud:` URIs are now correctly resolved as
    space-verbatim (no `<short>` reconstruction).
  - Every test helper and integration test that builds four-part IDs from
    a signed SIWE now walks through `parseCanonicalRecapResource` — the
    `signInWithOpenKey.e2e.test.ts` `makeSimulatedOpenKey` bridge and
    the `signInWithOpenKeyResult.test.ts` `deriveSelectedActionKeysFromSiwe`
    and `derivePermissionsFromSiwe` helpers.
  - Tests in
    `packages/sdk-core/src/authorization/openkey-protocol.test.ts::parseCanonicalRecapResource`
    cover: whole-space grant (`path` empty), path-scoped grant (short
    stripped), repeated-space grant (`path` = space), non-tinycloud URN
    passthrough, and a cross-check against hardcoded expected-path values
    that match what real WASM `parseRecapFromSiwe` emits for those URI
    shapes (verified against a real WASM build offline; this test does not
    invoke WASM at runtime). The actual live-WASM evidence is in the
    separate mandatory cross-repository Hono finalize test.

  Requirement 1 (final) — Wire-format acceptance test at the HTTP boundary.

  Sol's final rejection called out that the js-sdk-side round-trip test
  routed through the `wireOpenKeyAuthorize` bridge and never handed a
  byte-shaped Hono `/authorize-sign` finalize body to the REAL
  `signInWithOpenKeyResult` consumer. The bridge translates types but
  does not fabricate any protocol fields — nevertheless, exercising
  the consumer with a directly-constructed wire body proves the
  contract at the exact boundary a compromised OpenKey response could
  attack.

  Delivered:
  - New tests in
    `packages/node-sdk/src/authorization/NodeUserAuthorization.signInWithOpenKeyResult.test.ts`: - `signInWithOpenKeyResult accepts a finalize body in the EXACT
wire shape the Hono /authorize-sign route emits` builds a real
    prepared session via the SDK, signs the exact prepared SIWE
    bytes with the local signer, and assembles a finalize body byte-
    for-byte in the Hono route's response shape (`{ protocolVersion,
address, signature, signedMessage, selectedActionKeys, permissions
}`). Passes DIRECTLY to `signInWithOpenKeyResult` — no bridge, no
    simulator. Asserts the consumer accepts the wire body end-to-end
    and produces a client session with the correct address and
    signed bytes. - `signInWithOpenKeyResult accepts a NARROWED finalize body in the
Hono /authorize-sign wire shape` performs the same test with a
    narrowed SIWE (regenerated via WASM `prepareSession`, which is
    exactly what OpenKey's `narrowSiwePreservingImmutable` calls),
    proving the consumer accepts both the identity round-trip and
    the narrowing round-trip when handed the actual Hono wire body.
  - Companion test on the OpenKey side
    (`apps/api/src/__tests__/delegate-authorize-sign-nodeauth-e2e.test.ts::
finalize body validates against a MIRROR of every
signInWithOpenKeyResult wire-format check`) asserts every wire-
    format guard the SDK consumer runs (protocolVersion, address shape,
    signature-verify, SIWE parseability, canonical four-part IDs, no
    duplicates, non-empty permissions, actions grounded in ATT). Together
    the two tests cover the boundary from BOTH sides using real
    production code paths.

  Requirement 2 — Narrowed OpenKey SIWE accepted by the SDK consumer.

  `WASM.prepareSession` renders the ENTIRE SIWE statement from the ReCap
  contents ("I further authorize the stated URI to perform the following
  actions on my behalf: ..."). Narrowing the ReCap therefore ALWAYS
  changes the statement. The prior `diffImmutableSiweFields` included
  `statement` in the immutable set unconditionally, which caused every
  legitimate narrowing to fail with `altered immutable SIWE fields:
statement` — the exact production round-trip failure Sol cited.

  Delivered:
  - `diffImmutableSiweFields(original, signed, { originalHasRecap })`
    accepts an optional flag. When `originalHasRecap === true`,
    `statement` is EXCLUDED from the diff and the ReCap subset check
    (`unauthorizedRecapCapabilities`) is the authoritative narrowing
    gate. When `originalHasRecap === false` (plain SIWE, no `urn:recap:`
    resource), `statement` remains byte-immutable — a caller-authored
    statement must not silently drift.
  - `NodeUserAuthorization.signInWithOpenKeyResult` computes
    `originalHasRecap` from the prepared SIWE and passes it through.
  - Tests:
    - `NodeUserAuthorization.signInWithOpenKeyResult.test.ts` — a
      narrowed-SIWE-with-ReCap-derived-statement test proves the full
      round-trip completes (was: rejected) AND asserts the pre-condition
      that the statement genuinely differs pre/post narrowing.
    - A contrapositive test proves `diffImmutableSiweFields` still
      rejects statement drift when `originalHasRecap: false`.

  What these changesets do NOT claim:
  - Cross-repo module import: the js-sdk and OpenKey ship independently
    with separate package managers and separate WASM builds. Instead,
    the js-sdk test constructs a Hono-route-shaped finalize body and
    hands it directly to the REAL `signInWithOpenKeyResult` consumer,
    while the matching OpenKey-side test asserts the actual `/authorize-
sign` route emits a response that passes every wire-format check
    the SDK runs. Together the two tests cover the boundary end-to-end.
  - Cross-signing broadening: the strict caveat multiset equality that
    Sol required lives on the OpenKey server side (see the matching
    OpenKey changeset). The js-sdk `unauthorizedRecapCapabilities` was
    already strict — no behaviour change on this side.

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
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
  - @tinycloud/sdk-services@2.11.0-beta.10

## 2.11.0-beta.9

### Patch Changes

- 10363b6: Stop pulling the Node `crypto-browserify` polyfill tree (crypto-browserify, elliptic,
  asn1.js, diffie-hellman, public-encrypt, create-ecdh, miller-rabin, bn.js,
  browserify-sign, md5.js, ripemd160, sha.js, hash.js, readable-stream, vm-browserify)
  into downstream browser bundles (TC-291).

  `packages/sdk-core/tsup.config.ts` bundles `multiformats` and the `@multiformats/*`
  packages (`noExternal`) so the published CJS entrypoints don't emit unsupported
  `require()` calls for these ESM-only packages. tsup/esbuild defaults to `platform:
"node"` for that bundling step, which resolves each dependency's `package.json`
  `"exports"`/`"browser"` conditions as Node would — so the _published_ `sdk-core`
  dist ended up with a literal `import crypto from "crypto"` inlined from
  `multiformats/dist/src/hashes/sha2.js`, and a literal `import vm from "vm"` inlined
  from `function-timeout` (reached via `@chainsafe/is-ip`'s `"node"`-conditioned export
  inside `@multiformats/multiaddr`'s IP parsing). No downstream bundler could ever pick
  either package's browser-safe variant, because the Node variant was already baked in
  before the consumer's bundler ever saw the code. Webpack then satisfied the bare
  `crypto`/`vm` imports via its `resolve.fallback` polyfills, dragging in the entire tree.

  Fix: set `platform: "browser"` on the tsup config. This does not externalize anything
  (so the CJS entrypoint constraint that motivated `noExternal` is untouched — it's still
  a single self-contained bundle) — it only changes which `"exports"`/`"browser"`
  conditions esbuild satisfies while resolving the bundled subtree, so `multiformats`
  inlines its WebCrypto-based hasher (`crypto.subtle.digest`) and `@chainsafe/is-ip` /
  `function-timeout` inline their non-Node variants (no `vm`). Node 20+ (this package's
  `engines` floor) ships a global `WebCrypto` (`globalThis.crypto`), so the
  browser-conditioned code runs correctly under Node too — both the ESM and CJS
  entrypoints for every export (`.`, `./bootstrap`, `./policy`, `./requester`,
  `./delegations`) still import and execute cleanly in Node, verified by actually
  calling a `multiformats`-hashing function (`canonicalOwnerSharePolicy`) through each
  built artifact and confirming the CID matches across ESM/CJS.

  Measured with a minimal consumer bundle mirroring `packages/web-sdk/webpack.config.cjs`
  (same `resolve.conditionNames`/`mainFields`/`fallback`, same plugins, `library: {type:
"module"}` output so the imports aren't tree-shaken away) importing
  `@tinycloud/sdk-core` + `@tinycloud/sdk-core/delegations`:

  |         |      Before |     After |
  | ------- | ----------: | --------: |
  | raw     | 1,954,970 B | 857,034 B |
  | gzip -9 |   524,474 B | 248,893 B |

  `crypto-browserify`, the real `elliptic` package, `vm-browserify`, `asn1.js`,
  `browserify-sign`, `diffie-hellman`, `miller-rabin`, `create-ecdh`, and `md5.js` are
  present in the "before" bundle's webpack module graph and entirely absent from
  "after". The one remaining `bn.js`/`elliptic.js` hit after the fix is
  `@ethersproject/signing-key`'s own file (real secp256k1 signing needed by
  `siwe`/`ethers`, unrelated to this polyfill chain).

  This harness was used instead of `packages/web-sdk`'s own build because that
  package's `src/modules/tcw.ts` currently fails to typecheck against the current
  `sdk-core`/`sdk-services` APIs for unrelated, pre-existing reasons (e.g.
  `createOwnerDelegation` vs. the current `createDelegation`, missing
  `@tinycloud/web-sdk-wasm` build output) — worth a look, but out of scope here.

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
  - @tinycloud/bootstrap@2.6.1-beta.0
  - @tinycloud/sdk-services@2.11.0-beta.8

## 2.11.0-beta.7

### Patch Changes

- 44ecf56: Release the exact-head session invocation APIs and canonical recipient-DID policy support used by Share.
- 9fd8752: Establish the canonical browser- and Node-safe Share envelope codecs and headless SDK foundation. Tracks TC-401's receiveShare parity contract.
- 4ce36a6: Add typed recipient-DID/device authorization, exact-email and domain policy publication/claim resume seams, idempotent notification outcomes, encrypted sender history views, target-aware revocation, and explicit read-only tc1 migration helpers to the canonical Share SDK and CLI.
- Updated dependencies [44ecf56]
- Updated dependencies [17d5662]
- Updated dependencies [2a77ebc]
- Updated dependencies [705685e]
- Updated dependencies [d4ec80a]
- Updated dependencies [1103359]
- Updated dependencies [9fd8752]
- Updated dependencies [4ce36a6]
  - @tinycloud/sdk-services@2.11.0-beta.7
  - @tinycloud/share-sdk@0.2.0-beta.0
  - @tinycloud/share-envelope@0.2.0-beta.0

## 2.11.0-beta.5

### Minor Changes

- f0842d8: TC-373: fix two blockers found in review of the batched account-bootstrap seed-spaces write.
  - `KVService.batchPut` now attaches structured metadata (`requestMayHaveDispatched`, and on the two unconfirmed-2xx response paths, `responseReceived` / `status` / `outcome: "batch-unconfirmed"`) to `NETWORK_ERROR`/`TIMEOUT` failures instead of leaving them unclassified. No new `ErrorCodes` member is added — the ambiguity is carried entirely in `meta` to avoid widening the exported `ErrorCode` union.
  - `AccountService.spaces.registerBatch`'s internal ambiguous-failure classifier is now a strict allow-list (previously a deny-list that defaulted to "retry", so deterministic failures like 400/409/422, `INVALID_INPUT`, and 501/505 triggered five pointless per-space reconcile puts). `registerBatch` now returns `RegisterBatchSuccess` (`{ spaces, recoveredFromBatchError? }`) instead of a bare array, so a batch write that recovers via per-space reconciliation is visible on the success payload, not only via `console.warn`.
  - `TinyCloudNode.bootstrapStatus` gains an optional `warnings?: BootstrapWarning[]` field: bootstrap that completes via a recovered ambiguous write is now programmatically distinguishable from a clean run (both were previously `{ skipped: false }`).

  Both changes are additive; nothing published is broken.

### Patch Changes

- Updated dependencies [f0842d8]
  - @tinycloud/sdk-services@2.11.0-beta.5

## 2.11.0-beta.4

### Patch Changes

- 746cb02: Stop implicitly probing `127.0.0.1` during TinyCloud host discovery. Loopback
  discovery now requires an explicit `localNodeUrl`, while configured and
  registry-discovered `*.local.tinycloud.link` nodes continue to work.

## 2.11.0-beta.3

### Patch Changes

- 55e76c5: Recognize grouped manifest actions when a verified ReCap returns one capability entry per action.

## 2.11.0-beta.1

### Patch Changes

- d1d675b: Allow owner delegations to sign exact permissions across TinyCloud services, including the owner encryption network's decrypt capability, while preserving the legacy single-resource API.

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

## 2.10.0

### Minor Changes

- 28cc430: Add batch KV reads and memoize TinyCloud node descriptor lookups to reduce SDK round trips.

### Patch Changes

- 48a5408: Coalesce concurrent identical session activations into a single `POST /delegate` (TC-332).

  `activateSessionWithHost` had no de-duplication, so the ~17 call sites that replay a
  byte-identical session delegation header — registry sync, space-hosting hooks and their
  retry wrappers, several of which fire without awaiting each other — could issue the same
  request concurrently. A parentless root session delegation acquires no chain guard locks on
  the node, and PostgreSQL deployments have no `writer_lock` to serialize writes, so two
  identical concurrent requests compute the same `epoch_hash`, both insert into `epoch`, and
  the loser fails with a unique-constraint violation surfaced as HTTP 500.

  Concurrent callers with the same host and header now share one in-flight request. Only
  in-flight promises are shared, never completed results, so sequential calls still issue a
  fresh request and a revoked session is never masked by a cached success. A caller that
  joins a request which then fails at the network level gets its own second attempt rather
  than inheriting a failure it did not cause.

- Updated dependencies [28cc430]
  - @tinycloud/sdk-services@2.10.0

## 2.10.0-beta.1

### Patch Changes

- 48a5408: Coalesce concurrent identical session activations into a single `POST /delegate` (TC-332).

  `activateSessionWithHost` had no de-duplication, so the ~17 call sites that replay a
  byte-identical session delegation header — registry sync, space-hosting hooks and their
  retry wrappers, several of which fire without awaiting each other — could issue the same
  request concurrently. A parentless root session delegation acquires no chain guard locks on
  the node, and PostgreSQL deployments have no `writer_lock` to serialize writes, so two
  identical concurrent requests compute the same `epoch_hash`, both insert into `epoch`, and
  the loser fails with a unique-constraint violation surfaced as HTTP 500.

  Concurrent callers with the same host and header now share one in-flight request. Only
  in-flight promises are shared, never completed results, so sequential calls still issue a
  fresh request and a revoked session is never masked by a cached success. A caller that
  joins a request which then fails at the network level gets its own second attempt rather
  than inheriting a failure it did not cause.

## Unreleased

### Minor Changes

- Add the signed v2 share-envelope/link codec, compact CID and bounded inline
  resolution, verified ciphertext cache, local capability intersection, and
  `ShareRecipientClient`. The legacy `tc1` `SharingService.receive` path is
  unchanged; v2 callers use `receiveV2` and explicit `ShareAccessV2` methods.

## 2.10.0-beta.0

### Minor Changes

- 28cc430: Add batch KV reads and memoize TinyCloud node descriptor lookups to reduce SDK round trips.

### Patch Changes

- Updated dependencies [28cc430]
  - @tinycloud/sdk-services@2.10.0-beta.0

## 2.9.0

### Minor Changes

- 9afb09c: Add localhost-first node resolution with identity pinning. Before falling back to registry/hosted resolution, `resolveTinyCloudHosts` now probes for a locally-running TinyCloud node (loopback, then `*.local.tinycloud.link`) and uses it if it answers and passes DID identity verification (trust-on-first-use, pinned per consumer). New opt-out and config knobs: `autoDiscoverLocalNode` (default true), `localNodeUrl`, `localLinkName`, `expectedNodeDid`, surfaced on node-sdk, web-sdk, and the CLI. Explicit host configuration (`host`, `--host`/`TC_HOST`) continues to skip discovery entirely.

## 2.8.0

### Patch Changes

- Updated dependencies [7ecd455]
- Updated dependencies [7ecd455]
  - @tinycloud/sdk-services@2.8.0

## 2.8.0-beta.0

### Patch Changes

- Updated dependencies [7ecd455]
- Updated dependencies [7ecd455]
  - @tinycloud/sdk-services@2.8.0-beta.0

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

- f5b1c75: Repair I2 release artifacts: bundle ESM-only multiformats dependencies for Node CommonJS consumers, preserve safe delegation mismatch details, and publish the canonical CLI auth import route.
- b982b90: Declare Node 20 or newer as the supported runtime floor for the complete published SDK and Operations graph, including the CLI and Node WASM bindings.
- 160c16e: Canonicalize JSON object keys using RFC 8785 raw UTF-16 code-unit ordering,
  including astral-plane keys. Update operations' exact sdk-core dependency at
  release so retry digests use the corrected canonicalization.
- d6d5ef1: Restore persisted sessions with their original private Ed25519 signer. Verify the signed SIWE, ReCap, Cacao header/CID, address, chain, session DID, and expiry before installing authority; atomically replace the auth/core/service host context while retaining every live secondary signer. Retired service graphs abort outstanding work and cannot reuse old encryption authority. Browser restore now preserves spaces and policy expiry, and rejected restores leave persisted storage untouched.
- cd8c11f: Add an explicit-space classified secret-read API that preserves safe KV,
  envelope, decrypt, and payload failure phases without changing legacy secret
  reads.
- Updated dependencies [940ff1d]
- Updated dependencies [f7a1d4f]
- Updated dependencies [b982b90]
- Updated dependencies [d6d5ef1]
- Updated dependencies [cd8c11f]
  - @tinycloud/bootstrap@2.6.0
  - @tinycloud/sdk-services@2.7.0

## 2.7.0-beta.4

### Patch Changes

- f5b1c75: Repair I2 release artifacts: bundle ESM-only multiformats dependencies for Node CommonJS consumers, preserve safe delegation mismatch details, and publish the canonical CLI auth import route.
- b982b90: Declare Node 20 or newer as the supported runtime floor for the complete published SDK and Operations graph, including the CLI and Node WASM bindings.
- 160c16e: Canonicalize JSON object keys using RFC 8785 raw UTF-16 code-unit ordering,
  including astral-plane keys. Update operations' exact sdk-core dependency at
  release so retry digests use the corrected canonicalization.
- d6d5ef1: Restore persisted sessions with their original private Ed25519 signer. Verify the signed SIWE, ReCap, Cacao header/CID, address, chain, session DID, and expiry before installing authority; atomically replace the auth/core/service host context while retaining every live secondary signer. Retired service graphs abort outstanding work and cannot reuse old encryption authority. Browser restore now preserves spaces and policy expiry, and rejected restores leave persisted storage untouched.
- cd8c11f: Add an explicit-space classified secret-read API that preserves safe KV,
  envelope, decrypt, and payload failure phases without changing legacy secret
  reads.
- Updated dependencies [940ff1d]
- Updated dependencies [b982b90]
- Updated dependencies [d6d5ef1]
- Updated dependencies [cd8c11f]
  - @tinycloud/bootstrap@2.6.0-beta.1
  - @tinycloud/sdk-services@2.7.0-beta.4

## 2.7.0-beta.3

### Minor Changes

- f7a1d4f: Add signed account-wide delegation history queries with lifecycle and revocation
  status, plus CID-bound delegation revocation receipts and the account-scoped
  delegation control capabilities used by SDK sessions.

### Patch Changes

- Updated dependencies [f7a1d4f]
  - @tinycloud/bootstrap@2.6.0-beta.0
  - @tinycloud/sdk-services@2.7.0-beta.3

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
  - @tinycloud/sdk-services@2.6.3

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
  - @tinycloud/sdk-services@2.6.3-beta.0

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
  - @tinycloud/sdk-services@2.6.2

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
  - @tinycloud/sdk-services@2.6.2-beta.0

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

- Updated dependencies [cd2aeb1]
- Updated dependencies [bf31506]
  - @tinycloud/bootstrap@2.5.1
  - @tinycloud/sdk-services@2.6.1

## 2.6.1-beta.1

### Patch Changes

- Updated dependencies [cd2aeb1]
  - @tinycloud/bootstrap@2.5.1-beta.0
  - @tinycloud/sdk-services@2.6.1-beta.1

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
  - @tinycloud/sdk-services@2.6.1-beta.0

## 2.6.0

### Minor Changes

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
  - @tinycloud/sdk-services@2.6.0
  - @tinycloud/bootstrap@2.5.0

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
  - @tinycloud/sdk-services@2.6.0-beta.3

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
  - @tinycloud/sdk-services@2.6.0-beta.2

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
  - @tinycloud/sdk-services@2.6.0-beta.1

## 2.6.0-beta.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [2f31800]
  - @tinycloud/bootstrap@2.5.0-beta.0
  - @tinycloud/sdk-services@2.6.0-beta.0

## 2.5.1

### Patch Changes

- Updated dependencies [3b23940]
  - @tinycloud/bootstrap@2.4.1
  - @tinycloud/sdk-services@2.4.2

## 2.5.1-beta.0

### Patch Changes

- Updated dependencies [3b23940]
  - @tinycloud/bootstrap@2.4.1-beta.0

## 2.5.0

### Minor Changes

- dda499e: TC-86: browser auto-sign bootstrap support. `TinyCloudWeb` config accepts `signStrategy` and forwards it to `TinyCloudNode`, sign requests carry a `purpose` tag (`sign-in` / `bootstrap-session` / `bootstrap-host` / `message`) so strategies can route bootstrap signatures to OpenKey's server-side signer, and account-bootstrap failures degrade to a skipped bootstrap surfaced via `bootstrapStatus` instead of failing `signIn()`.

### Patch Changes

- @tinycloud/sdk-services@2.4.1

## 2.5.0-beta.1

### Minor Changes

- dda499e: TC-86: browser auto-sign bootstrap support. `TinyCloudWeb` config accepts `signStrategy` and forwards it to `TinyCloudNode`, sign requests carry a `purpose` tag (`sign-in` / `bootstrap-session` / `bootstrap-host` / `message`) so strategies can route bootstrap signatures to OpenKey's server-side signer, and account-bootstrap failures degrade to a skipped bootstrap surfaced via `bootstrapStatus` instead of failing `signIn()`.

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

### Patch Changes

- 0d397a8: Treat the account SQLite index as a materialized cache for user-facing account reads. Account application, space, and delegation list calls can now prefer the index while falling back to canonical account data when index tables are missing or empty, and account writes no longer fail when a best-effort index update fails.
- 895804a: Include `tinycloud.sql/ddl` in the implicit account registry index permission and legacy default SQL grant so account registry writes can create their SQLite tables and indexes on first use. SQL execute and batch calls now sign DDL statements with `tinycloud.sql/ddl`, and mixed batches sign with every required SQL action instead of collapsing to write-only.
- 6622043: Expose `account.index.ensure()` and `tc account index ensure` for lightweight account SQLite schema bootstrap, and start schema bootstrap with background account registry sync.
- 79dd26c: Add the canonical account bootstrap manifest package, shared bootstrap schemas/allowlist, OpenKey callback signing strategy, and first-sign-in SDK bootstrap orchestration for enshrined spaces.
- 7603d1f: Support concise app manifest knowledge pointers. The SDK now validates `knowledge: true` and `knowledge/*.md` roots, exposes a helper for resolving the effective knowledge root, and `tc manifest resolve` includes that root in its output.
- d4a0a69: Add a SQL migrations helper on database handles: `sql.db(name).migrations.apply({ namespace, migrations })`. The helper records applied migration ids in a TinyCloud-managed table, signs migration DDL/write/read actions through the SQL service, and returns whether migrations were applied or already current.

  The account registry index now uses the migrations helper for its schema setup, and SQL/DuckDB service errors sanitize non-JSON proxy HTML pages into concise retryable messages while preserving a bounded debug snippet in error metadata.

- a22a7f0: Rename the SDK-emitted SQL schema-change permission from `tinycloud.sql/ddl` to `tinycloud.sql/schema`, including manifest defaults and account-registry grants.

  TinyCloudWeb now treats a restored persisted session as stale when it does not cover the currently configured manifest permissions, then runs the normal manifest sign-in flow instead of letting apps request those manifest permissions separately after login.

- 42f1235: Add an opt-in TinyCloud debug logger controlled by `TinyCloud_debug`. The logger keeps a 1000-event in-memory ring buffer, writes structured events to `console.debug` when enabled, exposes browser console helpers for enabling, disabling, inspecting, and clearing logs, persists browser debug mode through `localStorage`, and captures service events plus `fetch`, `invoke`, and `invokeAny` timings.
- Updated dependencies [895804a]
- Updated dependencies [934534d]
- Updated dependencies [79dd26c]
- Updated dependencies [bd8a60f]
- Updated dependencies [eb44380]
- Updated dependencies [c94b81b]
- Updated dependencies [27f97d8]
- Updated dependencies [aa050d1]
- Updated dependencies [fa4a7c7]
- Updated dependencies [d4a0a69]
- Updated dependencies [a22a7f0]
- Updated dependencies [42f1235]
  - @tinycloud/sdk-services@2.4.0
  - @tinycloud/bootstrap@2.4.0

## 2.4.0-beta.19

### Patch Changes

- 42f1235: Add an opt-in TinyCloud debug logger controlled by `TinyCloud_debug`. The logger keeps a 1000-event in-memory ring buffer, writes structured events to `console.debug` when enabled, exposes browser console helpers for enabling, disabling, inspecting, and clearing logs, persists browser debug mode through `localStorage`, and captures service events plus `fetch`, `invoke`, and `invokeAny` timings.
- Updated dependencies [42f1235]
  - @tinycloud/sdk-services@2.4.0-beta.19

## 2.4.0-beta.17

### Patch Changes

- 6622043: Expose `account.index.ensure()` and `tc account index ensure` for lightweight account SQLite schema bootstrap, and start schema bootstrap with background account registry sync.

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
  - @tinycloud/sdk-services@2.4.0-beta.16

## 2.4.0-beta.15

### Patch Changes

- Updated dependencies [bd8a60f]
  - @tinycloud/sdk-services@2.4.0-beta.15

## 2.4.0-beta.14

### Patch Changes

- a22a7f0: Rename the SDK-emitted SQL schema-change permission from `tinycloud.sql/ddl` to `tinycloud.sql/schema`, including manifest defaults and account-registry grants.

  TinyCloudWeb now treats a restored persisted session as stale when it does not cover the currently configured manifest permissions, then runs the normal manifest sign-in flow instead of letting apps request those manifest permissions separately after login.

- Updated dependencies [a22a7f0]
  - @tinycloud/sdk-services@2.4.0-beta.14

## 2.4.0-beta.13

### Patch Changes

- 7603d1f: Support concise app manifest knowledge pointers. The SDK now validates `knowledge: true` and `knowledge/*.md` roots, exposes a helper for resolving the effective knowledge root, and `tc manifest resolve` includes that root in its output.

## 2.4.0-beta.12

### Patch Changes

- Updated dependencies [fa4a7c7]
  - @tinycloud/sdk-services@2.4.0-beta.12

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
  - @tinycloud/sdk-services@2.4.0-beta.11

## 2.4.0-beta.10

### Minor Changes

- 27f97d8: Add a public `ensureOwnedSpaceHosted(name)` method to `TinyCloudNode` and `TinyCloudWeb` for hosting an owner's owned space (e.g. `"secrets"`) from a session created with a manifest / capabilityRequest.

  A full-authority sign-in auto-hosts the owner's `secrets` space, but a session created with a manifest / capabilityRequest does not. Such a session could hold valid `tinycloud.kv/*` capabilities for the owned `secrets` space yet still fail its first scoped `secrets.put(...)` with `404 Space not found`, because the space was never registered on the node. `ensureOwnedSpaceHosted(name)` resolves the name to the owner's owned-space URI and hosts it via the host-SIWE delegation flow (one signature, idempotent server-side), so subsequent scoped secret writes succeed.

### Patch Changes

- d4a0a69: Add a SQL migrations helper on database handles: `sql.db(name).migrations.apply({ namespace, migrations })`. The helper records applied migration ids in a TinyCloud-managed table, signs migration DDL/write/read actions through the SQL service, and returns whether migrations were applied or already current.

  The account registry index now uses the migrations helper for its schema setup, and SQL/DuckDB service errors sanitize non-JSON proxy HTML pages into concise retryable messages while preserving a bounded debug snippet in error metadata.

- Updated dependencies [27f97d8]
- Updated dependencies [d4a0a69]
  - @tinycloud/sdk-services@2.4.0-beta.10

## 2.4.0-beta.9

### Patch Changes

- 0d397a8: Treat the account SQLite index as a materialized cache for user-facing account reads. Account application, space, and delegation list calls can now prefer the index while falling back to canonical account data when index tables are missing or empty, and account writes no longer fail when a best-effort index update fails.

## 2.4.0-beta.8

### Patch Changes

- 895804a: Include `tinycloud.sql/ddl` in the implicit account registry index permission and legacy default SQL grant so account registry writes can create their SQLite tables and indexes on first use. SQL execute and batch calls now sign DDL statements with `tinycloud.sql/ddl`, and mixed batches sign with every required SQL action instead of collapsing to write-only.
- Updated dependencies [895804a]
  - @tinycloud/sdk-services@2.4.0-beta.8

## 2.4.0-beta.7

### Minor Changes

- 75bebb1: Add account registry write-through indexing, account space registry APIs, and matching `tc account spaces` / `tc account index status` CLI commands.

  Manifest registration now records an indexed manifest hash and skips durable KV rewrites when the indexed record is current. Sign-in schedules best-effort background registry sync for application manifests and accessible spaces, while every discovered or hosted space is written through to the account registry index.

## 2.4.0-beta.6

### Minor Changes

- 6b554d6: Add shared account APIs for applications and delegations, expose them from the node and web SDK clients, and add the `tc account` CLI command group.

## 2.4.0-beta.2

### Patch Changes

- Updated dependencies [934534d]
  - @tinycloud/sdk-services@2.4.0-beta.2

## 2.4.0-beta.1

### Patch Changes

- Updated dependencies [c94b81b]
  - @tinycloud/sdk-services@2.4.0-beta.1

## 2.3.0

### Minor Changes

- fb96a1e: Rename owner/delegate identity surfaces from primary/principal terminology to owner terminology.

  CLI profiles and auth request artifacts now use `ownerDid` and `sessionDid`. Encryption network descriptors and discovery APIs now expose the owner identity as `ownerDid`.

- c7676d6: Add `kv.batchPut` for one-invocation TinyCloud KV batch writes.

### Patch Changes

- a92819d: Add canonical EVM address and `did:pkh:eip155` helpers, then use them when building and comparing TinyCloud DIDs and space IDs.
- 90bdc18: Add canonical encryption network ID helpers so apps can compare network-scoped capabilities across equivalent owner DID address casing.
- f11e468: Add default-off telemetry configuration and named span timing events for SDK operations.
- Updated dependencies [9ee7404]
- Updated dependencies [fb96a1e]
- Updated dependencies [d606baf]
- Updated dependencies [945f43c]
- Updated dependencies [c7676d6]
- Updated dependencies [f11e468]
  - @tinycloud/sdk-services@2.3.0

## 2.3.0-beta.8

### Patch Changes

- f11e468: Add default-off telemetry configuration and named span timing events for SDK operations.
- Updated dependencies [f11e468]
  - @tinycloud/sdk-services@2.3.0-beta.8

## 2.3.0-beta.7

### Patch Changes

- Updated dependencies [945f43c]
  - @tinycloud/sdk-services@2.3.0-beta.7

## 2.3.0-beta.6

### Minor Changes

- c7676d6: Add `kv.batchPut` for one-invocation TinyCloud KV batch writes.

### Patch Changes

- Updated dependencies [c7676d6]
  - @tinycloud/sdk-services@2.3.0-beta.6

## 2.3.0-beta.5

### Patch Changes

- Updated dependencies [d606baf]
  - @tinycloud/sdk-services@2.3.0-beta.5

## 2.3.0-beta.4

### Patch Changes

- 90bdc18: Add canonical encryption network ID helpers so apps can compare network-scoped capabilities across equivalent owner DID address casing.

## 2.3.0-beta.3

### Patch Changes

- a92819d: Add canonical EVM address and `did:pkh:eip155` helpers, then use them when building and comparing TinyCloud DIDs and space IDs.

## 2.3.0-beta.2

### Minor Changes

- fb96a1e: Rename owner/delegate identity surfaces from primary/principal terminology to owner terminology.

  CLI profiles and auth request artifacts now use `ownerDid` and `sessionDid`. Encryption network descriptors and discovery APIs now expose the owner identity as `ownerDid`.

### Patch Changes

- Updated dependencies [fb96a1e]
  - @tinycloud/sdk-services@2.3.0-beta.2

## 2.2.1-beta.0

### Patch Changes

- Updated dependencies [9ee7404]
  - @tinycloud/sdk-services@2.2.1-beta.0

## 2.2.0

### Minor Changes

- 0401ff8: Add default TinyCloud host discovery and run it from sign-in when no explicit host is configured.
- 9ff4b34: Introduce `EXPIRY` tiers as the single source of truth for default
  delegation lifetimes. Pick a tier, not a number, when adding a new
  delegation surface.

  The delegation tiers and signed URL TTL, exported from `@tinycloud/sdk-core`:
  - `EXPIRY.EPHEMERAL_MS` (1h) — auto-refreshable, never user-visible.
  - `EXPIRY.SIGNED_READ_URL_MS` (5m) — short-lived bearer KV read URLs.
  - `EXPIRY.SESSION_MS` (7d) — sign-in sessions and runtime grants
    (capped by session anyway).
  - `EXPIRY.SHARE_MS` (7d) — share links and ad-hoc third-party
    delegations.
  - `EXPIRY.APP_MS` (30d) — manifest-declared installs.
  - `EXPIRY.MAX_MS` (10y) — caller-supplied upper bound.

  Behavior changes:
  - **`SharingService` share-link default: 24h → 7d.** Same direction as
    the runtime-grant default that already shipped at 7d. Callers passing
    explicit expiry are unaffected.
  - **`DelegationManager.create()` default: 24h → 7d** when the caller
    omits `expiry`.
  - **`SpaceService` server-response fallback: 24h → 7d** when the
    server's delegation response lacks an `expiry` field.
  - **`NodeUserAuthorization.sessionExpirationMs` default: 1h → 7d.**
    Fixes a silent inconsistency where direct `NodeUserAuthorization`
    consumers got 1h while `TinyCloudNode` users got 7d.
  - **`TinyCloudNode` public-space sub-delegation: 1h** (unchanged value,
    re-tagged as `EPHEMERAL` to make the intent legible — these are
    re-derived transparently on every public-space touch).

  Sites unchanged in value but re-pointed at tiered constants:
  - `TinyCloudNode.DEFAULT_SESSION_EXPIRATION_MS` → `EXPIRY.SESSION_MS`
  - `delegateToHelpers.DEFAULT_DELEGATION_EXPIRY_MS` → `EXPIRY.SESSION_MS`
  - `manifest.DEFAULT_EXPIRY` (`"30d"`) — still ms-format string for
    parser compatibility, comment now points at `EXPIRY.APP_MS`.

- 2305a65: Add TinyCloud location registry helpers for signed DID location records, multiaddr URL conversion, and priority-based cloud location resolution across explicit, blockchain, centralized registry, and fallback sources.
- 6561589: Add manifest v1 composition helpers, per-space capability requests, materialized manifest delegations, and the default account-space application registry grant.
- 35212bb: Add canonical scoped secret support. Manifest `secrets` entries now accept object specs with `scope` and optional `name`, and `tc.secrets` supports scoped `get`, `put`, `delete`, and `list` calls using the canonical `secrets/scoped/<scope>/<NAME>` vault layout.
- 46f126a: Add manifest `secrets` declarations and SDK helpers backed by the secrets space vault, including read-default permissions and write/delete escalation.
- f43143d: TC-1372: add `kv.createSignedReadUrl()` for minting short-lived signed KV read URLs through tinycloud-node's `/signed/kv` endpoint.

  The method signs a normal `tinycloud.kv/get` invocation for the resolved key path, posts the signed URL request to tinycloud-node, and returns an absolute URL plus the opaque ticket id and expiry metadata. Requires tinycloud-node with the TC-1368 signed KV URL API.

  The default signed read URL expiry is defined in `sdk-core` as
  `EXPIRY.SIGNED_READ_URL_MS` and exposed as
  `DEFAULT_SIGNED_READ_URL_EXPIRY_MS`.

- 78ef7eb: Add `tinycloud.vault` as an SDK permission shorthand that expands to the backing KV permissions used by encrypted vault operations, including runtime permission escalation.

### Patch Changes

- b9a24b5: Add implicit space-level `tinycloud.capabilities/read` grants for every space touched by a manifest request.
- de4d662: Expose and preserve optional manifest permission descriptions in resolved capability metadata.
- Updated dependencies [35212bb]
- Updated dependencies [46f126a]
- Updated dependencies [f43143d]
- Updated dependencies [976b3c7]
  - @tinycloud/sdk-services@2.2.0

## 2.2.0-beta.13

### Patch Changes

- Updated dependencies [976b3c7]
  - @tinycloud/sdk-services@2.2.0-beta.13

## 2.2.0-beta.12

### Minor Changes

- f43143d: TC-1372: add `kv.createSignedReadUrl()` for minting short-lived signed KV read URLs through tinycloud-node's `/signed/kv` endpoint.

  The method signs a normal `tinycloud.kv/get` invocation for the resolved key path, posts the signed URL request to tinycloud-node, and returns an absolute URL plus the opaque ticket id and expiry metadata. Requires tinycloud-node with the TC-1368 signed KV URL API.

  The default signed read URL expiry is defined in `sdk-core` as
  `EXPIRY.SIGNED_READ_URL_MS` and exposed as
  `DEFAULT_SIGNED_READ_URL_EXPIRY_MS`.

### Patch Changes

- Updated dependencies [f43143d]
  - @tinycloud/sdk-services@2.2.0-beta.12

## 2.2.0-beta.11

### Minor Changes

- 9ff4b34: Introduce `EXPIRY` tiers as the single source of truth for default
  delegation lifetimes. Pick a tier, not a number, when adding a new
  delegation surface.

  The five tiers, exported from `@tinycloud/sdk-core`:
  - `EXPIRY.EPHEMERAL_MS` (1h) — auto-refreshable, never user-visible.
  - `EXPIRY.SESSION_MS` (7d) — sign-in sessions and runtime grants
    (capped by session anyway).
  - `EXPIRY.SHARE_MS` (7d) — share links and ad-hoc third-party
    delegations.
  - `EXPIRY.APP_MS` (30d) — manifest-declared installs.
  - `EXPIRY.MAX_MS` (10y) — caller-supplied upper bound.

  Behavior changes:
  - **`SharingService` share-link default: 24h → 7d.** Same direction as
    the runtime-grant default that already shipped at 7d. Callers passing
    explicit expiry are unaffected.
  - **`DelegationManager.create()` default: 24h → 7d** when the caller
    omits `expiry`.
  - **`SpaceService` server-response fallback: 24h → 7d** when the
    server's delegation response lacks an `expiry` field.
  - **`NodeUserAuthorization.sessionExpirationMs` default: 1h → 7d.**
    Fixes a silent inconsistency where direct `NodeUserAuthorization`
    consumers got 1h while `TinyCloudNode` users got 7d.
  - **`TinyCloudNode` public-space sub-delegation: 1h** (unchanged value,
    re-tagged as `EPHEMERAL` to make the intent legible — these are
    re-derived transparently on every public-space touch).

  Sites unchanged in value but re-pointed at tiered constants:
  - `TinyCloudNode.DEFAULT_SESSION_EXPIRATION_MS` → `EXPIRY.SESSION_MS`
  - `delegateToHelpers.DEFAULT_DELEGATION_EXPIRY_MS` → `EXPIRY.SESSION_MS`
  - `manifest.DEFAULT_EXPIRY` (`"30d"`) — still ms-format string for
    parser compatibility, comment now points at `EXPIRY.APP_MS`.

## 2.2.0-beta.10

### Minor Changes

- 35212bb: Add canonical scoped secret support. Manifest `secrets` entries now accept object specs with `scope` and optional `name`, and `tc.secrets` supports scoped `get`, `put`, `delete`, and `list` calls using the canonical `secrets/scoped/<scope>/<NAME>` vault layout.

### Patch Changes

- Updated dependencies [35212bb]
  - @tinycloud/sdk-services@2.2.0-beta.10

## 2.2.0-beta.9

### Minor Changes

- 78ef7eb: Add `tinycloud.vault` as an SDK permission shorthand that expands to the backing KV permissions used by encrypted vault operations, including runtime permission escalation.

## 2.2.0-beta.7

### Minor Changes

- 46f126a: Add manifest `secrets` declarations and SDK helpers backed by the secrets space vault, including read-default permissions and write/delete escalation.

### Patch Changes

- Updated dependencies [46f126a]
  - @tinycloud/sdk-services@2.2.0-beta.7

## 2.2.0-beta.6

### Patch Changes

- b9a24b5: Add implicit space-level `tinycloud.capabilities/read` grants for every space touched by a manifest request.

## 2.2.0-beta.4

### Minor Changes

- 0401ff8: Add default TinyCloud host discovery and run it from sign-in when no explicit host is configured.

## 2.2.0-beta.3

### Minor Changes

- 2305a65: Add TinyCloud location registry helpers for signed DID location records, multiaddr URL conversion, and priority-based cloud location resolution across explicit, blockchain, centralized registry, and fallback sources.

## 2.2.0-beta.1

### Patch Changes

- de4d662: Expose and preserve optional manifest permission descriptions in resolved capability metadata.

## 2.2.0-beta.0

### Minor Changes

- 6561589: Add manifest v1 composition helpers, per-space capability requests, materialized manifest delegations, and the default account-space application registry grant.

## 2.1.0

### Minor Changes

- 8abfb4e: Bump past stale `2.1.0-beta.0` / `1.7.2-beta.0` ghost versions to publish PR #184's capability-chain delegation code.

  The earlier `2.1.0-beta.0` (TS SDKs) and `1.7.2-beta.0` (WASM) tarballs on npm predate PR #184 and are missing `resolveManifest`, `isCapabilitySubset`, manifest types, and the `parseRecapFromSiwe` re-export. This empty changeset forces `changeset version` to land on the next beta counter so the Beta Release workflow actually publishes the post-#184 code.

  All four TS packages in the linked group are named explicitly so `@tinycloud/sdk-services` advances too (naming only `@tinycloud/sdk-core` left it pinned at the ghost `2.1.0-beta.0`). Both WASM wrappers take a patch bump so the TS SDKs don't pin a stale `@tinycloud/*-sdk-wasm@1.7.2-beta.0`.

- b55ffbd: Add manifest and capability-chain primitives to `@tinycloud/sdk-core`, and re-export `parseRecapFromSiwe` from both WASM wrappers.
  - `@tinycloud/sdk-core` gains `Manifest`, `PermissionEntry`, `ResolvedCapabilities`, `resolveManifest`, `parseExpiry`, `expandActionShortNames`, default-tier constants, `isCapabilitySubset`, `parseRecapCapabilities`, `PermissionNotInManifestError`, and `SessionExpiredError`. These are the building blocks for the `delegateTo` / `requestPermissions` flow that will follow in `@tinycloud/node-sdk` and `@tinycloud/web-sdk`.
  - `@tinycloud/node-sdk-wasm` and `@tinycloud/web-sdk-wasm` re-export `parseRecapFromSiwe`, the new WASM export in `tinycloud-node` that decodes recap capabilities from a signed SIWE message.
  - The Rust rev in `packages/sdk-rs/Cargo.toml` is bumped to the commit that introduced `parseRecapFromSiwe`.
  - New `ms` dependency on `@tinycloud/sdk-core` for duration parsing.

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

- fb1d3fd: Trigger republish after CI auth fix — nonce passthrough fix shipped in prior beta was not published to npm due to broken publish step.
- Updated dependencies [8abfb4e]
- Updated dependencies [b88728a]
- Updated dependencies [c586568]
- Updated dependencies [61c031d]
  - @tinycloud/sdk-services@2.1.0

## 2.1.0-beta.5

### Patch Changes

- 303a8eb: Add an optional per-call `nonce` override to `signIn()` while preserving constructor-level `siweConfig.nonce` support.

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
  - @tinycloud/sdk-services@2.1.0-beta.4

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
  - @tinycloud/sdk-services@2.1.0-beta.3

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

## 2.1.0-beta.1

### Minor Changes

- 8abfb4e: Bump past stale `2.1.0-beta.0` / `1.7.2-beta.0` ghost versions to publish PR #184's capability-chain delegation code.

  The earlier `2.1.0-beta.0` (TS SDKs) and `1.7.2-beta.0` (WASM) tarballs on npm predate PR #184 and are missing `resolveManifest`, `isCapabilitySubset`, manifest types, and the `parseRecapFromSiwe` re-export. This empty changeset forces `changeset version` to land on the next beta counter so the Beta Release workflow actually publishes the post-#184 code.

  All four TS packages in the linked group are named explicitly so `@tinycloud/sdk-services` advances too (naming only `@tinycloud/sdk-core` left it pinned at the ghost `2.1.0-beta.0`). Both WASM wrappers take a patch bump so the TS SDKs don't pin a stale `@tinycloud/*-sdk-wasm@1.7.2-beta.0`.

### Patch Changes

- Updated dependencies [8abfb4e]
  - @tinycloud/sdk-services@2.1.0-beta.1

## 2.1.0-beta.0

### Minor Changes

- b55ffbd: Add manifest and capability-chain primitives to `@tinycloud/sdk-core`, and re-export `parseRecapFromSiwe` from both WASM wrappers.
  - `@tinycloud/sdk-core` gains `Manifest`, `PermissionEntry`, `ResolvedCapabilities`, `resolveManifest`, `parseExpiry`, `expandActionShortNames`, default-tier constants, `isCapabilitySubset`, `parseRecapCapabilities`, `PermissionNotInManifestError`, and `SessionExpiredError`. These are the building blocks for the `delegateTo` / `requestPermissions` flow that will follow in `@tinycloud/node-sdk` and `@tinycloud/web-sdk`.
  - `@tinycloud/node-sdk-wasm` and `@tinycloud/web-sdk-wasm` re-export `parseRecapFromSiwe`, the new WASM export in `tinycloud-node` that decodes recap capabilities from a signed SIWE message.
  - The Rust rev in `packages/sdk-rs/Cargo.toml` is bumped to the commit that introduced `parseRecapFromSiwe`.
  - New `ms` dependency on `@tinycloud/sdk-core` for duration parsing.

- 61c031d: Add write-hooks support across the JS SDK surface for SDK services, core, Node, and web packages.

### Patch Changes

- Updated dependencies [61c031d]
  - @tinycloud/sdk-services@2.1.0-beta.0

## 2.0.4-beta.0

### Patch Changes

- fb1d3fd: Trigger republish after CI auth fix — nonce passthrough fix shipped in prior beta was not published to npm due to broken publish step.

## 2.0.3

### Patch Changes

- c2f2d54: Upgrade siwe from v2 to v3 (rewritten ABNF parser, removed deprecated validate method)
- e422647: Add top-level `nonce` field to `ClientConfig` / `TinyCloudNodeConfig` and ship the WASM rev bump carrying the SIWE nonce passthrough fix from tinycloud-node.
  - **WASM rev bump (previously merged without a changeset)**: `@tinycloud/sdk-rs` now tracks a tinycloud-node revision that accepts `nonce` in `SessionConfig`. Before this rev, `siweConfig.nonce` was forwarded by the TypeScript layer but silently dropped inside the Rust WASM layer. Single-signature auth flows that rely on server-provided nonces (e.g. billing sidecars) now work end-to-end.
  - **New top-level `nonce` field**: Callers can now pass `nonce` directly on `ClientConfig` / `TinyCloudNodeConfig` instead of nesting it under `siweConfig`. Precedence is `siweConfig.nonce` > top-level `nonce` > random (generated by the WASM layer), so `siweConfig.nonce` still wins when both are set. Omitting both preserves existing behavior.
  - @tinycloud/sdk-services@2.0.3

## 2.0.3-beta.3

### Patch Changes

- e422647: Add top-level `nonce` field to `ClientConfig` / `TinyCloudNodeConfig` and ship the WASM rev bump carrying the SIWE nonce passthrough fix from tinycloud-node.
  - **WASM rev bump (previously merged without a changeset)**: `@tinycloud/sdk-rs` now tracks a tinycloud-node revision that accepts `nonce` in `SessionConfig`. Before this rev, `siweConfig.nonce` was forwarded by the TypeScript layer but silently dropped inside the Rust WASM layer. Single-signature auth flows that rely on server-provided nonces (e.g. billing sidecars) now work end-to-end.
  - **New top-level `nonce` field**: Callers can now pass `nonce` directly on `ClientConfig` / `TinyCloudNodeConfig` instead of nesting it under `siweConfig`. Precedence is `siweConfig.nonce` > top-level `nonce` > random (generated by the WASM layer), so `siweConfig.nonce` still wins when both are set. Omitting both preserves existing behavior.

## 2.0.3-beta.2

### Patch Changes

- c2f2d54: Upgrade siwe from v2 to v3 (rewritten ABNF parser, removed deprecated validate method)

## 2.0.2

### Patch Changes

- 7bb188f: Fix ESM compatibility by migrating sdk-core and sdk-services from tsc to tsup. Resolves extensionless import errors in Node's strict ESM resolver (e.g. Next.js instrumentation hooks).
- Updated dependencies [7bb188f]
  - @tinycloud/sdk-services@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies [75690db]
  - @tinycloud/sdk-services@2.0.1

## 2.0.0

### Minor Changes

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

## 1.7.0

### Patch Changes

- Updated dependencies [8649de8]
- Updated dependencies [8649de8]
- Updated dependencies [def099d]
  - @tinycloud/sdk-services@1.7.0
  - @tinycloud/web-core@1.7.0

## 1.6.0

### Minor Changes

- db50ae4: Add DuckDB service to the TypeScript SDK. Provides `tc.duckdb` for querying and managing DuckDB databases on TinyCloud nodes, including `query()`, `queryArrow()`, `execute()`, `batch()`, `describe()`, `export()`, and `import()` operations. Named database handles via `tc.duckdb.database()`. SDK services are now conditionally initialized based on node feature detection — accessing an unsupported service throws `UnsupportedFeatureError`.

### Patch Changes

- 9454b78: Add unit tests for `activateSessionWithHost` covering successful activation, old-server fallback, error responses, body read failures, and request construction.
- Updated dependencies [db50ae4]
  - @tinycloud/sdk-services@1.6.0
  - @tinycloud/web-core@1.6.0

## 1.5.0

### Patch Changes

- Updated dependencies [9d6b79f]
  - @tinycloud/sdk-services@1.5.0

## 1.3.0

### Minor Changes

- 94ad509: Add Data Vault (encrypted KV) support with WASM crypto bindings, vault service initialization in TinyCloudWeb, public space helpers, and NodeUserAuthorization improvements
- 94ad509: Add Data Vault service for client-side encrypted KV storage with X25519 key exchange and AES-256-GCM encryption
- 94ad509: Add multi-space session support with enablePublicSpace config (default: true). Single signIn covers both primary and public space. Fix space-scoped KV factory to properly scope to target space.
- 94ad509: Add public space support for discoverable, unauthenticated data publishing
  - `makePublicSpaceId(address, chainId)` utility for deterministic public space ID construction
  - `TinyCloud.ensurePublicSpace()` creates the user's public space on first need
  - `TinyCloud.publicKV` getter returns IKVService scoped to the user's public space
  - `TinyCloud.readPublicSpace(host, spaceId, key)` static method for unauthenticated reads
  - `TinyCloud.readPublicKey(host, address, chainId, key)` static convenience method

- 94ad509: Register DataVaultService in TinyCloudNode with WASM crypto bindings and rewrite vault demo to use SDK

### Patch Changes

- Updated dependencies [94ad509]
  - @tinycloud/sdk-services@1.3.0

## 1.2.0

### Minor Changes

- bcbebbe: Add public space support for discoverable, unauthenticated data publishing
  - `makePublicSpaceId(address, chainId)` utility for deterministic public space ID construction
  - `TinyCloud.ensurePublicSpace()` creates the user's public space on first need
  - `TinyCloud.publicKV` getter returns IKVService scoped to the user's public space
  - `TinyCloud.readPublicSpace(host, spaceId, key)` static method for unauthenticated reads
  - `TinyCloud.readPublicKey(host, address, chainId, key)` static convenience method

- ca9b2c6: Add SQL service (tinycloud.sql/\*) with full TypeScript SDK support
  - New SQLService in sdk-services: query, execute, batch, executeStatement, export
  - DatabaseHandle for per-database operations
  - SQL re-exports in sdk-core with TinyCloud.sql getter
  - Node-SDK: SQL wiring in TinyCloudNode, DelegatedAccess, root delegation defaults
  - Fix type-only re-exports preventing bun runtime resolution

### Patch Changes

- Updated dependencies [ca9b2c6]
  - @tinycloud/sdk-services@1.2.0

## 1.1.0

### Minor Changes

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

- Updated dependencies [855e0d9]
  - @tinycloud/web-core@1.1.0

## 1.0.1

### Patch Changes

- @tinycloud/web-core@1.0.1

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

- Updated dependencies [866981c]
  - @tinycloudlabs/web-core@1.0.0
  - @tinycloudlabs/sdk-services@1.0.0

## 0.2.0

### Minor Changes

- a2b4b66: Create sdk-core package with shared interfaces and TinyCloud class
  - ISigner: Platform-agnostic signer interface
  - ISessionStorage: Session persistence abstraction
  - IUserAuthorization: Main authorization interface
  - ITinyCloudStorage: Storage operations interface
  - TinyCloud: Unified SDK class that accepts IUserAuthorization

  This package enables code sharing between web-sdk and node-sdk while
  allowing platform-specific implementations for signing and session storage.

### Patch Changes

- @tinycloudlabs/web-core@0.3.1
