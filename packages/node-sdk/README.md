# @tinycloud/node-sdk

## Registry v2 resource routing

Node SDK and the Web SDK's shared Node client use owner-signed registry v2 records by default. Set `tinycloudRegistryUrl` to select a registry; isolated development may use a loopback HTTP origin.

Routing uses the complete space URI, not a short space name or a single account-wide host. Reads use that space's listed members; writes target every listed `read-write` member. Read-only members may register a session and host their listed replica, but do not receive ordinary writes. Advertised node DIDs are checked against `/info` and `/.well-known/tinycloud/node-keys` before use.

Encryption is resolved separately: descriptor reads, network creation, and decrypt requests use the signed `encryptionNode`, including its invocation audience. A data-space host does not become an encryption destination, or vice versa.

Explicit `host`, saved-profile hosts, local discovery, and new-user defaults are onboarding hints only after the reachable registry confirms genuine absence. The lookup checks v2 first, then v1 to distinguish absence from an existing v1 registration. Cold HTTP5xx, transport errors and timeouts without saved settings refuse live routing with `registry_unavailable`; neither a configured/default host nor `onNodeNotFound` may override that refusal. Low-level background lookup may still describe an offline unregistered verdict, but policy lookups do not authorize it. HTTP4xx refusals, v1-only registrations, corrupt caches, invalid responses, remembered registrations, empty registered memberships and missing encryption destinations never authorize fallback. Signed strings are validated without rewriting them.

`NodeNotRespondingError` has code `NODE_NOT_RESPONDING`. Registry refusals and node-identity mismatches remain distinct errors. Multi-node writes are not atomic: `PartialNodeWriteError` exposes `succeeded` URLs and `failed` destinations/statuses/causes so callers do not mistake incomplete writes for success.

Mixed signed grants register unchanged on the union of their listed data destinations and `encryptionNode`. Restoring a stored valid grant does not request new consent when a destination is unavailable: canonical operations preserve `NODE_NOT_RESPONDING`, `NODE_IDENTITY_MISMATCH`, and `REGISTRY_UNAVAILABLE` separately from invalid or expired authority.

Request-bound imports keep the original request/profile binding. A differing grant transport host is accepted only after validated permissions resolve through verified full-resource registry memberships; the derived destination replaces neither the saved hint nor signed bytes. Genuine no-entry still requires the original host match.

Sign-in requires a route for the primary space. Automatic account bootstrap, secrets provisioning and account-index sync do not expand a registered owner's selected spaces: optional work without a published writable route is skipped. Canonical bootstrap runs only when its complete target set is available; a skipped subset does not write a completion marker. `bootstrapStatus.reason` reports `registry-scope-limited` for this case. Explicit operations on an unlisted space or encryption service still refuse, and every actual request resolves and checks its destination afresh. No storage settings are published automatically.

### Signed registry cache

`registryCacheStore` accepts a `RegistryCacheStore` from `@tinycloud/sdk-core`; the default is in-memory. The store keeps the exact fetched UTF-8 response text separately from `ownerKey`, `sequence` and `fetchedAt` metadata. EOA keys use the canonical EIP-55 address across wallet chains; `did:key` keys remain exact. Every read and replacement comparison reuses the canonical signed-v2 verifier.

Persistent adapters implement `get`, required `getRevision(ownerKey)`, atomic `update(ownerKey, (current, revision) => ...)`, and `delete(ownerKey, expectedRevision?, maximumSequence?)`. The callback receives the current revision under the same store lock as the entry. Conditional deletion refuses without mutation when the revision differs or a current signed entry has a higher sequence than `maximumSequence`; validate supplied bounds as non-negative safe integers. Instrumented adapters must forward both callback arguments and all deletion arguments.

Each real deletion atomically replaces the entry with `{ ownerKey, revision: previousRevision + 1, invalidated: true }`, even when already empty. Tombstones contain no signed bytes and `get` returns `undefined` for them; `getRevision` still reads their generation. Live entries may carry local `revision` metadata; legacy entries without it have revision zero. Accepted updates preserve the store's revision, not a callback-supplied value. Persist the tombstone and counter in one value/file under the existing queue or per-entry lock; never use a separate counter write. Corrupt or overflowing revisions refuse.

Routing captures the revision before network I/O and checks it under the commit lock and before cached fallback. A persisted positive revision remains known-owner evidence even without a sequence adapter; it is not a signed sequence. Only a higher verified sequence replaces signed bytes. Equal-sequence renewal requires the identical canonical signed payload; differing response formatting preserves exact old raw bytes. Failed, invalid, conflicting or lower-sequence responses never renew age. Keep `registrySequenceStore` for complete signed high-water history. Ordinary accepted-sequence persistence remains best-effort; authoritative deletion retains known-owner evidence before invalidating.

Every owner routing decision awaits a bounded registry refresh. Overlapping refreshes coalesce per owner; later decisions fetch again, without a retry loop or polling daemon. During transport errors, timeouts or HTTP 502/503/504 only, routing may use a canonically reverified cache whose `fetchedAt` age is strictly less than one hour. HTTP 500 and every other status do not authorize warm fallback. Authoritative HTTP4xx responses and fresh signed records without the required route delete cached settings while retaining known-owner evidence; later outages do not select a default for that owner.

Each caller retains registration evidence observed before joining an in-flight refresh and checks current cache/high-water state before routing. Non-replicating `restoreSession()` verifies and hydrates signed session authority locally without registry or node I/O. Later live operations still resolve fresh routing through the service graph. The first live routing decision also starts background prefetch for the canonically verified wallet owner, independently of the requested resource's owner. Web startup's hosting probe and real held-grant activation use that same boundary; local-only inspection does not. Explicitly enabled replication retains its routing and node preflight.

Restored host hints install alongside the replacement session and service graph. Subsequent public delegation preparation uses that installed hint when fresh routing permits onboarding; verified signed destinations still take precedence.

With no saved settings, an unreachable registry refuses before data requests; it does not select a default host or emit a default-host warning. Warm fallback still logs `Storage settings are unreachable; using cached settings checked less than 1 hour ago.` once per owner/client cache after selecting the verified cached route. `onRegistryFallback(reason, code?)` collects that value-free diagnostic instead of the default console warning, using `using_cached_settings`. Background refresh alone does not warn. CLI errors keep `REGISTRY_UNAVAILABLE` and explain that no settings are saved on this computer.

This is a client cache: a node that performs online registry admission still needs its own registry connectivity. It is not a whole-service-outage guarantee.

Details: TC-2481


## Sign-out and session storage

`signOut(): Promise<void>` coordinates the session-storage and replica lifecycles. Storage failures reject the call; replica recovery markers remain until local-copy erase is confirmed. A resolved sign-out alone does not certify that the replica was purged.

Custom and native adapters retain the existing `ISessionStorage` contract. Their completion acknowledges their own storage operation, not deletion of a separate identity provider's credentials or a cross-process atomic operation. Provider sign-out and native boot handling remain the provider's responsibility.

## Signed SIWE metadata

Set `siweConfig.resources` to `urn:tinycloud:recipients:<base64url>` URI strings to include a recipients declaration in the signed SIWE. The payload uses only unpadded base64url characters (`A–Z`, `a–z`, `0–9`, `_`, `-`). Node-sdk inserts these URIs immediately before the original ReCap resource, which remains last. Ordinary sign-in, external/OpenKey preparation, and bootstrap sessions use the same insertion path; completion and session storage retain the signed message unchanged.

These resources do not add permissions. Other schemes, percent encoding, escape sequences and literal controls are not accepted in this option. The generated statement and ReCap remain unchanged; `siweConfig.statement` does not replace the generated statement. Omitting resources or passing an empty array leaves the prepared message unchanged.

## Space-hosting lifetime

Node and browser SDKs sign space-hosting delegations with an expiration one UTC calendar year after creation (February 29 becomes February 28). `EXPIRY.HOSTING_YEARS` in `@tinycloud/sdk-core` defines this tier. `siweConfig.expirationTime` can request a shorter lifetime; later values are clamped to the hosting tier. Invalid or elapsed values are refused before signing.

Hosting registration persists independently of this grant's lifetime. Existing hosted-space checks do not automatically renew the grant; normal data operations use their own active session authority.

Details: TC-2691

## `@tinycloud/node-sdk/credential-pending-store`

File-backed pending store for the email-proof flow. It keeps one file per request under `<home>/credentials/`, named by a hash of the request id. The directory is created with mode 0700 and each file with mode 0600. Permissions and ownership are re-checked on every read. Only a `home` that is itself a symlink is refused; ancestors of `home` may be symlinks, but `realpath(home)` must be owned by the current user. Unsafe files are left in place and reported as an error.

## Renewing delegations you issued

`node.delegations.renew(cid)` signs a NEW delegation to the same delegate, with the same authority and a later expiry. Renewing never shortens or changes anything: the old delegation stays valid until its own expiry, and revoking it is a separate call (`delegationManager.revokeIssued(cid)`, or `revokePrevious: true`, which revokes it only after the new one is recorded and handed over).

```ts
await node.delegations.renew(cid, { expiry: '30d', onRenewed: ({ grant }) => deliver(grant) });

// Keep one chain renewing: mark it, then renew what is marked and due.
await node.delegations.markRenewable(cid, { until: '30d', maxRenewals: 6 });
const schedule = await node.delegations.scheduleRenewal({
  before: '3d',                          // renew once a marked delegation is within 3 days of its end
  every: '5m',                           // how often to look (before must be at least twice this)
  until: '30d',                          // the schedule ends itself here (default 30 days; there is no unbounded schedule)
  store: new FileRenewalStateStore(dir), // from '@tinycloud/node-sdk/delegation-renewal-file-store'
  onRenewed: async ({ grant }) => deliver(grant),
  onFailure: ({ cid, error, retryAt }) => log(cid, error.code, error.nextStep, retryAt),
  onAtRisk: ({ cid, expiresAt, code }) => page(cid, expiresAt, code),
});
await schedule.stop(); // on shutdown
```

**Only what you marked.** `renewAll` and `scheduleRenewal` act only on delegations the issuer marked with `markRenewable(cid, { until, maxRenewals })`; the default horizon is 30 days. The mark passes to each new delegation with its horizon and one renewal fewer, so a chain stops at `until` or when its count runs out, and a forgotten grant does not renew forever. `stopRenewing(cid)` takes a mark back. `renew(cid)` by hand needs no mark. The schedule also ends itself at its own `until` (default 30 days) or after `maxRenewals` renewals (`onEnded`).

**Handing it over.** A re-issued delegation is useless until its holder has it: give it to the holder over the same channel the original travelled, from `onRenewed` (or the result of `renew`). A rejecting `onRenewed` keeps the new delegation in memory and delivery is retried; nothing is revoked. The signed bytes are never written to the state store: after a crash an undelivered delegation is withdrawn and a new one signed. Without `onRenewed` the returned result is the hand-over: if you lose it, revoke that successor and renew again.

**Which renewal.** An owner renewal lease (`createRenewalLease`, `restoreSessionWithRenewal`) lets the node extend a session's own grant by itself, up to the lease end, with nobody present; `delegations.renew` does not touch that. `delegations.renew` is for delegations your session key issued to others: it works on any node, but the issuing session must be signed in and unexpired when it runs, because that session key signs, inside what the session was approved for (a wallet or OpenKey is never asked, nothing is escalated, and authority outside the session is refused). A holder without it gets `signer-required`.

**What is renewed, and what is never.** The request is rebuilt from the node's record of the signed delegation, never from the state file, and never widened. The new delegation is read back from the node and compared with the old one (delegate, issuer, resources, actions, caveats) before it is returned; a mismatch is revoked and not delivered. A delegation the node lists as revoked, or whose ancestor is revoked, is never renewed: the listing is read right before signing, the grant is refused (`revoked`) and its mark is cleared. A successor found on the node is adopted only if its issuer is this session key, its delegate and authority are equal, it is active and it ends later; anything else is ignored (`onIgnored` gets a reason code). Anything the SDK cannot reproduce exactly (caveats) is refused. **Passing it on.** Whether the holder of the old delegation may re-delegate it is COPIED, never guessed: from its signed bytes when you pass the delegation itself (`renew(portableDelegation)`, whose `delegationHeader` shows it), else from the node when the session is allowed to ask (`tinycloud.delegation/get`, which a session usually lacks), else from what an earlier renewal recorded. Where none of those can be read, the new delegation is TERMINAL: its holder cannot pass it on. The result says which (`subDelegation: { allowed, source }`), and on the first renewal of such a delegation it carries a `note` saying it is terminal and how to allow re-delegation: `allowSubDelegation: true`, also accepted by `scheduleRenewal` and `renewAll` (`disableSubDelegation` is the same choice, reversed). `allowSubDelegation: true` never widens a delegation known to be terminal (that is refused); `allowSubDelegation: false` narrows one that could be passed on. **Secrets.** A delegation that reaches secrets (the `secrets` space) or decryption (the encryption service) is renewed, marked or leased only when the owner has approved that, which the SDK derives rather than takes on trust: the session's own signed recap carries every such ability the delegation carries (same network or path, same actions) AND the node confirms the owner's renewal lease is live (`getRenewalEffectiveExpiry`, never a stored lease end) AND not stopped. An ordinary session cannot read whether a wallet-signed lease was stopped, so that check fails closed and these grants are refused today. Refused means `renew`, `markRenewable` and `lease` fail with `sensitive-needs-approval`, `renewAll` lists the grant under that reason, and a schedule counts it (`sensitive`) and signs nothing; a mark on such a grant (the state file is writable) is refused once and cleared. A decrypt grant that is approved but cannot be rebuilt from the node's record is still refused (`refused`).

**Lifetime.** The new delegation lasts as long as the old one did, or `expiry`. It never outlives the issuing session: it ends at that session's whole second (`cappedByParent`), and a session that ends no later than the delegation gives `parent-expiring`. The session key renews only inside the authority the owner signed: the helper never extends anything past the session's SIGNED end on the key's own say. Going past that end is the owner's renewal lease, which the node applies (period, end, scope and renewer exactly as the owner signed them, only while the lease is live, unrevoked and admitted by the node), and the renewal itself neither reads nor relies on a lease (only the secrets check above asks the node about one, and only to decide whether to refuse). With no valid lease, an ending session gives `parent-expiring` or `signer-required` and one `onAtRisk`, never a renewal. `delegateTo` caps a child at the session's original expiry even when the session itself is kept alive by a renewal lease, so children of a leased session report `parent-expiring` too.

**Node lease for a delegation you issued.** `delegations.lease(grant, { until })` asks the NODE to renew a delegation this session key issued, by itself and with nobody present, until `until` (at most 31 days; lease again to go on). The lease is a proofless UCAN signed by the session key for the node's renewer, with one ability, `tinycloud.delegation/renew`, on that delegation. The node enforces it and caps the renewed end at the parent's. The delegation must carry a signed start: issue it with `delegateTo(..., { leasable: true })`; a grant without one is refused (`refused`, "issue it with a notBefore"). `leaseStatus`, `stopRenewal` and `enableRenewal` read and change the node's lease state (the generation is read and signed each time; a conflict is read again once), `leases()` lists the leases this session remembers (CIDs and ends only, in the renewal state store), and the effective end shown is the node's, informational only. Only the key that signed a lease can control it, and a lease this session did not sign is `not-found`. Wallet-signed owner leases (`createRenewalLease`) have no control path from the SDK.

**What stopping a lease does.** `stopRenewal` (and revoking the lease) stops FUTURE extensions only: the delegation stays valid until the end it already has, so to cut access now revoke the delegation itself. The node's lease read (`leaseStatus`) is the only place a stopped lease shows, and only to the key that signed it; the delegation's own status looks the same whether its lease is active or stopped, and a node that answers 200 to a repeated lease request has not made a revoked lease live again. Do not read "unavailable" in a delegation status as "refused": the delegation still authorizes up to its current end.

**Safe across restarts.** Before signing, the SDK writes a record for the delegation being renewed (under a lock for that delegation), and again when the new delegation is prepared, before it is activated. The record holds CIDs, timestamps, failure codes and intent only: no delegation bytes, keys, leases or scope. A restart asks the node what it has issued first and adopts a verified existing successor (`outcome: 'adopted-existing'`) instead of signing a second one. The default store is in memory; pass `FileRenewalStateStore` (files 0600 in a 0700 directory; several processes may share it) or your own `RenewalStateStore` to keep it across restarts. The file is writable by anyone with access to the directory, so nothing in it is authority.

**Failures** carry a stable `code`, whether another attempt can help (`retryable`) and a `nextStep`: `signer-required`, `parent-expiring`, `node-unreachable` and `unexpected` are retried with exponential backoff and jitter (30 s up to 15 minutes); `refused`, `not-found` and `revoked` stop that delegation until you renew it by hand. A marked delegation within a third of `before` of its end with no live successor raises `onAtRisk` once, carrying its CID, expiry and the last error code only. Error messages never contain delegation payloads.

A runnable example is `apps/node-demo/src/demo-renew-delegations.ts` (`bun run demo:renew` in `apps/node-demo`), and the CLI exposes the same helper as `tinycloud delegation renew`.

## Revoking delegations

`tinycloud.delegation/revoke` on a space is space-wide: it can revoke any delegation in that space, including other apps' grants and the owner's own sessions. Request it only for the command that needs it, with a short expiry, and don't keep it: the CLI's own fallback asks for 5 minutes and stores nothing. Never put it in a long-lived grant or an app manifest.

## Key-wrap formats

Network-key writes use `x25519-aes256gcm/v1` by default. Set `keyWrapV2: true` on `TinyCloudNode`, `TinyCloudWeb`, or `EncryptionServiceConfig` to write TCW2 wraps (`x25519-hkdf-aes256gcm/v2`). `encryptToNetwork(..., { keyWrapV2 })` overrides the service setting for one call. Named-key clients accept the same flag in their configuration and encrypt options; `createNamedKeyClient(node)` inherits the Node setting.

TCW2 uses X25519, HKDF-SHA256, and AES-256-GCM with a canonical authenticated header carrying the recipient, purpose, network, exact key path, key version, and metadata. The SDK compares inline metadata and key context to that header; node responses bind the exact requested capsule hash. Readers accept either supported response wrap format independently of the request format. Network descriptors and inline payload schema versions are unchanged; named-key envelopes retain their existing schema.

Set `requireKeyWrapV2: true` on `TinyCloudNode`, `TinyCloudWeb`, `EncryptionServiceConfig`, or a named-key client to reject incoming v1 network-key wraps. This reader policy defaults to false and is independent of `keyWrapV2`; signed receiver responses may still use v1. `createNamedKeyClient(node)` inherits the Node reader policy unless explicitly overridden. TCW2 context strings must contain well-formed Unicode; lone UTF-16 surrogates are rejected rather than replaced.

Column decryption takes an explicit expected format: `encrypted` requires the column marker and complete authenticated frame; `legacy-plaintext` preserves bytes unchanged, including a leading `0x01`. `strictEncryption` defaults to `false` and refuses explicit legacy plaintext when enabled. V1 network wraps always select `encrypted`; missing framing is never treated as plaintext.

Details: TC-2518, TC-2517

