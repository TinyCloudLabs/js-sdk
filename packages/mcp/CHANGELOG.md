# @tinycloud/mcp

## 0.22.5

### Patch Changes

- Updated dependencies [bcf18b9]
  - @tinycloud/sdk-core@3.43.3
  - @tinycloud/node-sdk@3.43.3
  - @tinycloud/operations@0.17.17

## 0.22.4

### Patch Changes

- Updated dependencies [a608c60]
  - @tinycloud/node-sdk@3.43.2
  - @tinycloud/operations@0.17.16

## 0.22.3

### Patch Changes

- @tinycloud/node-sdk@3.43.1
- @tinycloud/operations@0.17.15
- @tinycloud/sdk-core@3.43.1

## 0.22.2

### Patch Changes

- Updated dependencies [29df917]
  - @tinycloud/sdk-core@3.43.0
  - @tinycloud/node-sdk@3.43.0
  - @tinycloud/operations@0.17.14

## 0.22.1

### Patch Changes

- Updated dependencies [1871f48]
  - @tinycloud/share-envelope@1.9.0
  - @tinycloud/node-sdk@3.42.2
  - @tinycloud/operations@0.17.13
  - @tinycloud/sdk-core@3.42.2

## 0.22.0

### Minor Changes

- 58b97df: Approvals on the hosted MCP server belong to one connected MCP app.
  - When a person disconnects an MCP app in OpenKey, the server ends that MCP app's approvals and closes its open streams. Connected again, it asks for new approvals.
  - Approvals that reach secrets or decryption last at most one hour and are not renewed. `TC_MCP_SECRET_DELEGATION_EXPIRY` accepts at most `1h`.

  Upgrading: connected MCP apps ask for their approvals again, each when it is next needed. Saved data is not touched.

  Details: TC-2088

### Patch Changes

- 58b97df: Personal-record search requests access to read records and maintain their searchable copy.

  Details: TC-4935

- Updated dependencies [58b97df]
  - @tinycloud/operations@0.17.12

## 0.21.12

### Patch Changes

- @tinycloud/node-sdk@3.42.0
- @tinycloud/operations@0.17.11
- @tinycloud/sdk-core@3.42.0

## 0.21.11

### Patch Changes

- 228fd9d: On the hosted server, `open_share` with an `artifactId` and `manage_shares` with `versions` read artifacts from the default space, which the owner approved, and return a new approval link after an approval was withdrawn. Local servers and profiles keep reading their session's own space and keep their errors. What approvals ask for and how long they last are unchanged.

  Details: TC-1469

- Updated dependencies [228fd9d]
  - @tinycloud/operations@0.17.10

## 0.21.10

### Patch Changes

- Updated dependencies [b311bc1]
  - @tinycloud/node-sdk@3.41.0
  - @tinycloud/operations@0.17.9

## 0.21.9

### Patch Changes

- 8f053c5: Read personal records of several apps, or the app list together with an app, in one call when they were approved separately. Existing approvals and their lifetimes are unchanged.

  Details: TC-4898

- Updated dependencies [8f053c5]
  - @tinycloud/operations@0.17.8

## 0.21.8

### Patch Changes

- 1c671bb: Restore first personal-record saves after approving the app list and the app separately. Existing approvals and their lifetimes are unchanged.

  Details: TC-4898

- Updated dependencies [1c671bb]
  - @tinycloud/operations@0.17.7

## 0.21.7

### Patch Changes

- @tinycloud/node-sdk@3.40.4
- @tinycloud/operations@0.17.6
- @tinycloud/sdk-core@3.40.4

## 0.21.6

### Patch Changes

- Updated dependencies [b70b872]
  - @tinycloud/sdk-core@3.40.3
  - @tinycloud/node-sdk@3.40.3
  - @tinycloud/operations@0.17.5

## 0.21.5

### Patch Changes

- @tinycloud/node-sdk@3.40.2
- @tinycloud/operations@0.17.4

## 0.21.4

### Patch Changes

- 6c38708: Keep `tinycloud_connect` in `tools/list` on `/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp` and `/muse/mcp` after the account is connected, as before 0.17.0. `/mcp` still hides `connect_account` once connected, and `?read_only=true` and `?toolsets=` still narrow the list.

  Details: TC-4783

## 0.21.3

### Patch Changes

- Updated dependencies [4d778af]
- Updated dependencies [4d778af]
  - @tinycloud/node-sdk@3.40.0
  - @tinycloud/sdk-core@3.40.0
  - @tinycloud/operations@0.17.3

## 0.21.2

### Patch Changes

- @tinycloud/node-sdk@3.39.1
- @tinycloud/operations@0.17.2

## 0.21.1

### Patch Changes

- Updated dependencies [55e4bd4]
  - @tinycloud/operations@0.17.1

## 0.21.0

### Minor Changes

- 4761138: Add TinyCloud One Feed tools to `@tinycloud/operations` and `@tinycloud/mcp` (`publish_feed_card`, `list_feed_responses`, `record_feed_handling`, and `reply_feed_card`) under the new `feed` toolset on hosted `/mcp` and local `stdio`.

  Details: TC-3127

### Patch Changes

- Updated dependencies [4761138]
  - @tinycloud/operations@0.17.0

## 0.20.0

### Minor Changes

- 663573a: Add TinyCloud share and artifact tools (`publish_share`, `open_share`, `manage_shares`) to `@tinycloud/operations` and `@tinycloud/mcp` across hosted `/mcp` and local `stdio` surfaces: publish Markdown/HTML/text files or write-once versioned artifacts to anyone or one verified email address, open and verify share links or owned artifacts to inspect/edit/save new versions, list redacted share history and artifact versions, revoke shares so they fail closed, and renew renewable link shares within their renewal window.

  Details: TC-1469

### Patch Changes

- Updated dependencies [663573a]
  - @tinycloud/operations@0.16.0

## 0.19.0

### Minor Changes

- 775d86c: Support single-approval OpenKey OAuth sign-in and bootstrap delegation: expose JWKS-authenticated `POST /oauth/session-key` (and per-surface `POST /<surface>/oauth/session-key`) returning only the tenant's public Ed25519 session key, and automatically pull and verify pre-approved bootstrap delegations from OpenKey's `/api/oauth/resource/mcp-grant` on the first authenticated MCP request.

  Details: TC-2170, TC-1366

## 0.18.0

### Minor Changes

- 6bae31b: Upgrade `@modelcontextprotocol/server` and `@modelcontextprotocol/client` to `2.6.0` (`@modelcontextprotocol/node` to `2.1.3`) and add SEP-3415 MCP Events (`io.modelcontextprotocol/events`).
  - Register three delegated TinyCloud event types on hosted `/mcp` and local `stdio`: `tinycloud.record.changed`, `tinycloud.feed.responded`, and `tinycloud.grant.expiring`.
  - Support all three SEP-3415 delivery modes (`poll`, `push`, and Standard Webhooks signed `webhook` via `nodeWebhookSender()`) with per-principal subscription isolation.
  - Advertise `io.modelcontextprotocol/events` on `/.well-known/mcp/server-card.json` and allow `Mcp-Param` in MCP CORS preflight headers.

  Details: TC-4783

## 0.17.0

### Minor Changes

- 136b6d0: Reduce `tools/list` payload size by ~95% and streamline the hosted `/mcp` and local `stdio` tool surfaces.
  - Omit verbose result `outputSchema` definitions from `tools/list` while preserving `structuredContent` on every `tools/call` response across all surfaces.
  - Consolidate hosted `/mcp` and local `stdio` tools into strict, flat, `verb_noun` toolsets (`get_auth_status`, `request_read_scope`, `list_account`, `list_kv`, `get_kv`, `put_kv`, `delete_kv`, `read_page`, `list_knowledge`, `read_knowledge`, `query_sql`, `execute_sql`, `get_secret`, `get_apps_context`, `read_app_records`, `write_app_records`, `query_app_records`, plus local-only `import_auth_grant`, `check_secrets_status`, and `share_email`), with `<= 220`-character descriptions, `additionalProperties: false`, and zero root `anyOf`.
  - Make `get_apps_context` pure read-only (`readOnlyHint: true`) by moving optional IANA timezone updates to `write_app_records`, and automatically hide `connect_account` from `tools/list` once a tenant is connected while keeping cached pre-approval calls working.
  - Preserve reviewed `tinycloud_*` tool names on public assistant directory endpoints (`/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, `/muse/mcp`) and the native connector surface.
  - Add per-caller narrowing via `?read_only=true` and `?toolsets=...` on HTTP and `--read-only` / `--toolsets` on `tinycloud-mcp`, with dynamically generated server `instructions` matching only registered tools.
  - Skip the process-scoped registry verdict cache on native grant-checked calls so location-record changes take effect on the next call.

  Details: TC-4783

## 0.16.4

### Patch Changes

- Updated dependencies [016ead3]
  - @tinycloud/sdk-core@3.37.1
  - @tinycloud/node-sdk@3.37.1
  - @tinycloud/operations@0.15.3

## 0.16.3

### Patch Changes

- @tinycloud/node-sdk@3.37.0
- @tinycloud/operations@0.15.2
- @tinycloud/sdk-core@3.37.0

## 0.16.2

### Patch Changes

- 2208e63: Bump the MCP Docker base image (`node:22-alpine`) digest from `1314fb3` to `83d923b`.

  Details: TC-3761

- c4599f7: The hosted HTTP server can answer Meta's Muse domain verification. Set `TC_MCP_MUSE_CHALLENGE` to the token (or the whole `muse-challenge=<token>` line) and `GET /.well-known/muse-challenge/<token>` returns 200 `text/plain; charset=utf-8` with `muse-challenge=<token>`, without sign-in. Any other token, or no variable, gets the usual 404. The MCP addresses and their tools are unchanged.

  Details: TC-2416

## 0.16.1

### Patch Changes

- Updated dependencies [6343226]
  - @tinycloud/node-sdk@3.36.2
  - @tinycloud/operations@0.15.1

## 0.16.0

### Minor Changes

- a861e6c: Read personal records by `app`, `kind`, `from` and `to` with `tinycloud_apps_read` without constructing folder names. Dates are inclusive local log days or item creation days. The result reports coverage and a continuation when needed. Existing key and prefix reads are unchanged.

  Details: TC-2416

### Patch Changes

- Updated dependencies [a861e6c]
  - @tinycloud/operations@0.15.0

## 0.15.0

### Minor Changes

- 36064a8: Use the same personal-record tools for every topic. `healthlog` and `recipes` are ordinary app names, not aliases for installed apps. To find an older record, use `tinycloud_apps_context` with `includeLegacy: true`. Record reads no longer ask for write access.

  For installed apps, use knowledge discovery, schema inspection and separately approved SQL reads or changes instead of the removed catalog maps (`TC_APPS_CATALOG_APPS`, `TC_APPS_CATALOG_PERMISSIONS` and the `catalog` permission kind). Directory connectors restrict SQL to named app databases with a discoverable index in the applications space. Existing records stay where they are.

  Details: TC-2416

### Patch Changes

- Updated dependencies [36064a8]
  - @tinycloud/operations@0.14.0

## 0.14.2

### Patch Changes

- 0201c43: - Advertise `offline_access` alongside `tinycloud:mcp` in protected-resource metadata (`scopes_supported`) and 401/403 `WWW-Authenticate` challenges on `/mcp`, `/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, and `/muse/mcp` so clients such as Grok receive OpenKey refresh tokens instead of disconnecting every 12 hours, while continuing to require only `tinycloud:mcp`.
  - Emit a fixed-enum `surface` (`hosted`, `chatgpt`, `claude`, `grok`, `muse`, `native`) on structured `mcp_tool_call` logs and allowlist it in the Phala Vector log shipper for per-assistant usage visibility with zero PII.

  Details: TC-3186, TC-3311

## 0.14.1

### Patch Changes

- 6d6f0b7: Reduce hosted MCP latency and eliminate oversized `tinycloud_apps_read` failures:
  - Replay distinct stored delegations concurrently in `replayStoredDelegationRecords` while preserving deterministic order and duplicate-CID checks.
  - Coalesce pre-write catalog/discovery reads in `tinycloud.apps.write` into a single `batchGet`, deduplicate `existingLayout` lookups in `tinycloud.apps.context`, and parallelize independent prefix lists and layout reads in `tinycloud.apps.read` and `tinycloud.apps.context`.
  - Reuse a shared compiled JSON Schema validator cache and per-surface `RegistryVerdictCache` across hosted MCP requests.
  - Return a complete bounded prefix with `truncated: true` and `remainingKeys` when a multi-record hosted `tinycloud_apps_read` batch exceeds the 100,000-character limit instead of discarding the batch with `KV_RESPONSE_TOO_LARGE`.

  Details: TC-4783

- 959b54e: The hosted MCP serves the OpenAI plugin directory's domain-verification token as plain text at `/.well-known/openai-apps-challenge`. The token comes from `TC_MCP_OPENAI_APPS_CHALLENGE`; when it is unset or blank the path answers 404.

  Details: TC-3726

- 6d7a410: The hosted MCP keeps its connections to the TinyCloud node open for up to 62 seconds of idle time, which covers a 60-second status poll. The package requires Node.js 20.18.1 or later. The session check repeats its read once when the node's ingress closes a pooled connection before answering.

  Details: TC-3757

- Updated dependencies [6d6f0b7]
  - @tinycloud/node-sdk@3.36.1
  - @tinycloud/operations@0.13.10

## 0.14.0

### Minor Changes

- 75dbb80: The hosted MCP server now works with spaces hosted on any node the owner lists in their signed location record, not only the configured node. A native grant whose host is one of the owner's recorded nodes for that space is accepted, and the space is reached through that node. OpenKey approval links and renewals name the owner's recorded node for the requested spaces, and when a connection is removed its grants are revoked on the nodes the record lists for its spaces, on every node a grant was activated on, and on the configured node. Only node addresses on public hosts are used from a record or a native grant; the configured node is always used, and `allowPrivateNodeHosts` admits loopback and private addresses for local development and tests. The registry is read from `TC_REGISTRY_URL` (default: the public registry). Owners without a location record keep the current behaviour and use the configured node.

  Details: TC-4675

- c7129d2: `tinycloud_share_email` (local MCP only) shares a text file with one email address. Pass `content`, `filename` and `recipient`, and optionally `expiresInSeconds` (120 seconds to 30 days, default 7 days). Only the person who proves that address through the built-in OpenCredentials issuer can open it, and TinyCloud emails them the invitation. The link is never returned. If the session can't decrypt, the first call returns `authority_required` with an OpenKey approval link for one key for this invitation, and you call the tool again after the owner approves. If the invitation can't be delivered the share is revoked, and the result says `revoked: true` only once that is confirmed; otherwise it says `revoked: false` and names the share. If the OpenCredentials issuer can't be reached, nothing is shared. The share is recorded in the owner's share history, so `tinycloud share list` shows it and `tinycloud share revoke <id>` ends it. The permission it needs lets the agent save, read and delete files under the owner's `shares/` folder, so it can change or delete the owner's other shares and see their encrypted copies, but it can't open them. Domain and DID recipients are not supported.

  Run it on a dedicated publisher profile signed in with OpenKey: a delegate-session (agent) profile, one made by importing an owner's grant, is not supported, and the CLI's `share publish --to <email>` fails on it with `AUTH_REQUIRED` (exit 3).

  The one-key invitation approval is part of `@tinycloud/operations` (`@tinycloud/operations/invitation-approval`), and the CLI's `share publish --to <email>` uses it.

  Upgrading: an invitation approval that is still waiting when you upgrade needs to be approved again.

  Details: TC-3582

### Patch Changes

- c06ab0f: The hosted MCP server checks the nodes it takes from an owner's location record or an approval before it uses them. On Node and Bun it resolves the node's name (all addresses) and does not use the node when any address is loopback, private, link-local, unspecified, shared (CGNAT), benchmarking (198.18.0.0/15), IETF protocol (192.0.0.0/24) or multicast, an IPv4-mapped, NAT64 or 6to4 form of one, or IPv4-translated (::ffff:0:0:0/96), local-use NAT64 (64:ff9b:1::/48) or Teredo (2001::/32). The configured node and `allowPrivateNodeHosts` work as before, and the name checks on literal addresses stay.
  - A native grant is accepted only when every node the owner's record lists for the grant's space passes this check, whichever node the grant names, the server's own included. When the record cannot be read or a node name cannot be resolved, the grant is refused as `native_grant_validation_unavailable`.
  - Tool calls, grant activation, grant imports, the stored session check and approval restore check each node a route lists before contacting it, so a node that fails the check is not contacted through that route, even when the record changes after the grant was accepted. The configured node and the hosts a session or delegation names directly are used as before.
  - An approval whose node no longer passes the check is refused instead of being stored for the configured node. When the node's name cannot be resolved, the approval is kept and stored on a later collection.
  - Retirement checks each node before every request, as before.

  `@tinycloud/node-sdk`: new `TinyCloudNodeConfig.acceptDestination` routing filter, called for each node a resource route lists (registry, no-entry host or share placement) before it is used; a node it refuses is left out of the route and not contacted through it. It does not apply to `host`, `hosts` or a delegation's own `host`. Without it routing is unchanged.

  `@tinycloud/operations`: new `withNodeDestinationCheck` and `currentNodeDestinationCheck` in `@tinycloud/operations/state`. Runtimes an invocation creates inside `withNodeDestinationCheck` pass the check to node-sdk as `acceptDestination`.

  Details: TC-4675

## 0.13.1

### Patch Changes

- 4383828: A hosted native call forgets a stored grant that the node refuses as revoked (or as derived from a revoked grant) and repeats the call on the owner's remaining grants. After an owner disconnects and reconnects, calls succeed on the new grant and no later call presents the revoked one. Only the node's revoked refusal of that grant removes it: an expiry, a 5xx, a network error or any other refusal removes nothing, and another owner's grants are never tried or removed. When the owner's current grant is the revoked one, the call is refused with `AUTH_REQUIRED` as it was.

  Details: TC-4625

## 0.13.0

### Minor Changes

- 4de7ee3: The hosted MCP server can erase one verified person's connector data from inside the running service, with no shell on the host. When `TC_MCP_ERASE_OPERATOR_KEY` pins an OpenSSH `ssh-ed25519` public key, `POST /operator/erase-account` accepts requests signed by that key and nothing else; without the variable the path does not exist. The signature is an OpenSSH SSHSIG (namespace `tinycloud-mcp-erase-account@tinycloud.xyz`) over the service origin, the mode, the case reference, a one-use challenge, valid for two minutes and only for the running instance that issued it, and the SHA-256 of the exact request body, checked with `ssh-keygen -Y verify`. The container image now installs `openssh-keygen`, and the MCP image deploy passes the production variable `TC_MCP_ERASE_OPERATOR_KEY` (a public key, optional; blank leaves the endpoint disabled and a malformed value stops the deploy) through to the container.

  A case names the person by OpenKey subjects and canonical owner DIDs, or by a wallet-verified owner DID alone. `preview` reports, for each of the five OAuth surfaces and the native tenants, whether the tenant exists and how many files of each kind it holds, without contents or identifiers. `execute` needs a fresh challenge and the preview's plan digest. It stops new writers for the tenants, waits for work already writing to them, reads the plan again (names, file identities and change times), deletes the tenant directories (including `tc-apps.json`, key, profile, session, delegations, approval requests and the native grant) and answers `erased` only after every directory is verified absent and no tenant was left unattributed; otherwise it says so (`targets_erased`, `partial`). Approval callbacks, approval polls, idle cleanup and native grant admissions that started before the erase can no longer write after it. Parent directories, the shared native service key, logs and other people's data are untouched. A client that is still connected can reconnect and starts a fresh tenant.

  Details: TC-4420

- a07a360: Grants last longer and renew on their own, while secrets stay short and renew only when the owner asks.
  - **Renewal leases on vault and secrets grants go to the end-to-end origin.** `admitOwnerRenewalLease` decided the origin from the lease, which only names the grant it renews (`urn:cid:...`), so a lease on a vault or secrets grant was admitted on `node.tinycloud.xyz`. It now decides from the renewed grant, and such a lease is checked and admitted only on `tee.node.tinycloud.xyz`.
  - **Scoped grants keep their renewal lease.** `tinycloud.auth.import` accepts an optional `renewal` (the owner lease OpenKey returns), checks that the owner signed it for exactly the imported grant, and stores it with the grant in `additional-delegations.json`. While the grant's signed term lasts nothing changes. Past it, replay installs the grant only until the end the node verifiably renewed it to (`activateValidatedRuntimeDelegation(..., { renewal })`, node-sdk `renewedRuntimeDelegationExpiry`); an ended or stopped renewal leaves the grant expired, not reported as broken. Installing a CACAO grant past its signed end needs a runtime that implements the new optional `verifySessionGrantForRenewal`; until `TinyCloudNode` does, such a grant is treated as expired.
  - **Hosted MCP per-tool grants last 30 days and renew.** `TC_MCP_DELEGATION_EXPIRY` now defaults to `30d` (production too), and a per-tool approval that reaches no secrets or decryption is signed as standing access with the 90-day lease, so OpenKey starts its renewal box ticked. The approved lease is admitted at the node and stored with the grant. A per-tool approval that reaches secrets or decryption (an encryption entry, or any entry in a `secrets` space, such as `tinycloud_secrets_get`) asks for `TC_MCP_SECRET_DELEGATION_EXPIRY` (new, default `1h`, at most `7d`) with no lease and no purpose; a lease its owner adds anyway is refused if longer than 30 days. A pending approval opened with the old ask is asked again.
  - **`tc auth login --manifest` lasts 7 days and renews.** Without `--expiry` a manifest sign-in asks for 7 days (was 1 hour) and the default 90-day lease. A leased sign-in that asks for no encryption or secrets is now signed as standing access, so OpenKey starts its renewal box ticked; beside encryption or secrets it stays a task with no default lease, and a named `--renew` is at most 30 days. A manifest that still asks for encryption (other than `builtin:share-publishing`'s Share decrypt) asks for 1 hour. `--device` sign-ins are unchanged (30 days, no renewal).
  - **A manifest's secrets are requested on their own.** `tc auth login --manifest` leaves the manifest's `secrets` block out of the sign-in and says how to ask for it, so one secret no longer makes the whole sign-in short and unrenewed. `tc auth request --grant --manifest <m> --secrets-only` asks for just that block. A `tc auth request --grant` that reaches secrets lasts 1 hour unless `--expiry` names longer, at most 7 days. The new `--renew <duration>` (approval links only; at most 30 days beside encryption or secrets) asks for a renewal lease, which is stored with the grant. Encryption entries in a manifest's `permissions`, such as Share publishing's `share/` decrypt, are not secrets and stay with the sign-in.
  - **OpenKey account setup's Skip is not a failure.** When `@openkey/sdk`'s `setupAccount` resolves `{ outcome: "skipped" }`, the Web SDK treats it like an owner who did not set the account up: a sign-in that needed setup ends with its `AccountSetupRequiredError` without asking OpenKey again, and `finishSetup()` resolves `false`. A signed-in session keeps working.

  Details: TC-4600

### Patch Changes

- Updated dependencies [a07a360]
- Updated dependencies [a07a360]
  - @tinycloud/sdk-core@3.21.0
  - @tinycloud/node-sdk@3.21.0
  - @tinycloud/operations@0.11.0

## 0.12.3

### Patch Changes

- 1c11cf2: A brand-new hosted account no longer gets a second approval link right after it approved the first. When the owner's result had been claimed from OpenKey and was still being stored (the node admits the renewal lease, which takes seconds), `tinycloud_connect` saw no pending approval and no session, and issued a new link. It now waits for the claim in flight, up to 12 seconds, and then answers connected. Past that it returns `connected: false` with `finishing: true` and the tool code `approval_finishing`, with no link; calling again a few seconds later finishes. A new link is issued only after a claim failed (that already logs a warning). Data tools wait for the same claim before deciding the tenant has no session.

  Background polls of an approval the owner has not opened yet start with the requester key OpenKey accepted last time, so each poll sends one result request instead of a refused one and a second. The server logs `approval stored: duration_ms=<n>` when a claimed approval is stored; the log shipper forwards it as `mcp_approval_stored` with that one integer, and `approval_finishing` joins the tool-call codes it forwards.

  The approval-required text of `tinycloud_connect` now says that if the owner has already approved, the caller should wait a few seconds and call again with the same link: OpenKey publishes an approval's result about five seconds after the owner approves, and a call before that gets the same link back.

  The node check a connect makes right after the approval is stored now waits up to 10 seconds (a data call still waits 2): a cold first check from a distant host took longer than 2 seconds and the connect answered `unavailable` with no link although the approval was stored. A check that times out, or fails within 30 seconds of storing an approval, now answers `finishing: true` instead. One connect call takes at most 25 seconds in total (3 s collection, 12 s claim wait, 10 s node check). The server logs `session probe not confirmed: outcome=<timeout|error|refused> duration_ms=<n>` and the log shipper forwards it as `mcp_session_probe_unconfirmed`.

  Details: TC-3617

## 0.12.2

### Patch Changes

- fd9252c: The hosted MCP collects a new user's approval again. 0.12.1 signed the requests it makes with a per-address requester key, but OpenKey checks the proof for collecting a result against the request's target key (the account's delegate key) once its approval page has opened the request, so every collection after Approve was refused as `request_binding`: the user saw "Approved", the MCP never stored the session, and the next call asked for a new approval. Collecting now signs with the delegate key, and with the requester key only for a poll made before the page opened the request. Results are acknowledged with the delegate key.

  The hourly idle sweep no longer trips the node's retire limit (10 a minute per client address). Retire requests are spaced 6.5 s apart, and the first 429 ends that sweep's retires without retrying; the accounts left wait for the next sweep. A node that holds no live grant for an idle account's key (`recorded: false`) now counts as retired: the account's MCP-held session, key, grants and pending approvals are removed, never the user's space. It logs `mcp_idle_tenant_removed_nothing_live`. `mcp_idle_retirement_unconfirmed` carries a `reason` (`unreachable`, `refused`, `unsupported`, `rate_limited`, `unavailable`, `client_error`, `server_error`, `bad_response`, `failed`, `local_state`) that separates HTTP status classes.

  Details: TC-3617

## 0.12.1

### Patch Changes

- 5cdb828: The hosted MCP signs its OpenKey approval requests with a requester key of its own, one for each address it serves (`/mcp`, `/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, `/muse/mcp`), instead of the account's delegate key. OpenKey can name who asked only when a request is signed by a key it has listed, and a per-account key can never be listed, so every approval screen read "Not verified". The request now names the requester as `issuer` and `requesterDid`, and the account's delegate key as `targetDid`, the audience of the grant. The 30 day grant, the standing purpose and the 90 day renewal lease are unchanged.

  Each requester key is derived from `TC_MCP_STATE_SECRET` and the address, so it needs no new secret and stays the same across restarts and deploys. `tinycloud-mcp-http --print-requester-dids` prints the five public DIDs for a secret and starts no server. OpenKey must list these DIDs before the screen names the MCP; until then the screen says "Not verified", as it does for any unlisted signer. Rotating `TC_MCP_STATE_SECRET` changes the DIDs and needs the same OpenKey update.

  An approval request that an earlier version signed with the account's delegate key is replaced by a new link and its result is not collected. Accounts that are already connected are not asked again.

  Details: TC-3617

## 0.12.0

### Minor Changes

- abc61f4: Added opt-in rate limiting to the hosted connector. It is off unless `TC_MCP_RATE_LIMIT=on` (or `HostedMcpConfig.rateLimit` is set), so nothing changes for existing deployments. When on: a per-user budget for each tool class (connect, read, write) and an overall per-user request ceiling; and an aggregate per-OAuth-client cap. A refused tool call is a retryable `RATE_LIMITED` tool error the model can read; other refusals are HTTP 429 with `Retry-After`. State is in memory per process. Tunable with `TC_MCP_RATE_LIMIT_{CONNECT,READ,WRITE,SUBJECT,CLIENT,IP}_PER_MINUTE`.

  Per-client-address limits are off unless `TC_MCP_TRUSTED_PROXY_HOPS` is set to the exact number of trusted reverse proxies in front of the server (default `0`: off; the address is that many entries from the right of `X-Forwarded-For`). With them on, an address has a budget on the `/connect` approval route and for bearer tokens on `/mcp`. A presented token is charged before it is checked and refunded if valid, so once an address has spent its budget on rejected tokens, `/mcp` refuses valid tokens from that address too until it refills; users behind one shared egress address share that budget. Behind a TLS pass-through ingress (such as Phala dstack-ingress) the server never sees the client address, so `TC_MCP_TRUSTED_PROXY_HOPS` must stay `0` there.

  Details: TC-3145

- 3d5cd63: The hosted MCP asks OpenKey for approval with a signed approval request and collects the approved delegation from OpenKey's result API. Opening a `/connect` link creates the request, signed by the tenant's own key, and redirects to its OpenKey link. The server collects the result in the background (every 2 seconds for the first minute, then every 10 seconds) and before each call from that account, stores it once and acknowledges it. A refused approval leaves the same link usable for a new attempt; the refusal is logged as `approval result rejected:` with its stage and code. Results are fetched only from the configured OpenKey API origin, `TC_OPENKEY_API_HOST` (default `https://api.openkey.so` for `https://openkey.so`). `TC_LINKS_API_ORIGIN` sets the links service that holds the request. The `/connect/callback` routes are removed. When OpenKey cannot create the request, the link answers `503` with a page asking the person to try again in a minute.

  Details: TC-3617

- 3d5cd63: The hosted MCP's connection approval asks the owner for a 90-day renewal lease. An approved lease is checked against the signed grant and admitted at the node before the session is stored, and the session keeps it, so the node renews the account grant until the lease ends. A lease that does not match the grant, was issued to a renewer the node replaced or comes with a grant ending within 15 minutes is refused and logged with stage `renewal`; a node that cannot admit the lease yet leaves the approval for the next collection. Past the grant's signed end, a session whose lease has ended or whose renewer changed starts a fresh connection approval, and a node that cannot answer reports the account unavailable.

  Collection waits at most 3 seconds per call in total, reads at most 256 KiB of each OpenKey result reply, recovers a claimed result by the time recorded in the claim, collects for at most 10 minutes after a request ends and opens a new request when a stored one names other OpenKey origins.

  Details: TC-3617

- 8e00079: The hosted MCP retires an idle delegate after the later of its last verified approval and its last authenticated use accepted by the node. A sweep starts one minute after startup and normally runs hourly; accounts become eligible after six days. After the node confirms retirement, the hosted MCP deletes exactly the paths it keeps for the delegate: under `.tinycloud/profiles/agent/` the key, profile, session, additional grants, auth requests, registry caches and sequences with their metadata, delegation-binding record, `pending/` and `.lock/`; under `.tinycloud/` the native grant, call marker, lease exposures, `profile-locks/` and the `retiring` fence; and any atomic-write temporary of these. The fence goes last, so a removal that stops after the key is finished by the next sweep without asking the node again. Every other file in the account's state directory, such as the owner's `tc-apps.json`, is left as it is. The node refuses further use and renewal. If the node cannot confirm retirement, the server keeps the state and retries.

  Disconnecting an assistant does not immediately stop renewal. To stop renewal directly, use OpenKey Settings → Renewing permissions → Stop renewal.

  Details: TC-3617

### Patch Changes

- 2cb453f: A login, grant or decrypt grant made through the CLI, `@tinycloud/operations` or the MCP server without an expiry still lasts 30 days. The SDK's default for the same requests is 7 days.

  Details: TC-3443

- 8e00079: The hosted MCP creates an approval link only with the account that requested it, and a stored link without one stores nothing, so only one of that link's accounts can approve it. One account's links hold at most four of the 64 background approval polls, so other accounts' links keep being polled. The server refuses to start when the OpenKey API origin (`TC_OPENKEY_API_HOST`) isn't `https`.

  Details: TC-3617

- 8e00079: The hosted MCP's signed connection request is now signed as standing access and asks for up to 30 days (`TC_MCP_BOOTSTRAP_DELEGATION_EXPIRY`, default `30d`) with an optional renewal lease of up to 90 days; OpenKey shows the renewal box ticked for it, since it reaches no secrets or decryption, and the owner chooses the actual lifetime and whether to keep the lease. A scoped task request asks for `TC_MCP_DELEGATION_EXPIRY` (default `1h`) with no purpose and no renewal. Before, both kinds shared `TC_MCP_DELEGATION_EXPIRY`, so the production `30d` setting also gave scoped tasks 30 days. Production `docker-compose.phala.yml` now sets `TC_MCP_DELEGATION_EXPIRY=1h` and `TC_MCP_BOOTSTRAP_DELEGATION_EXPIRY=30d`. A pending approval opened under a longer scoped lifetime, or with an older connection ask (no standing purpose, or another lease), is no longer served or reused, and a longer scoped one is never collected. Idle retirement and the required account match are unchanged.

  Details: TC-3617

- Updated dependencies [8e00079]
  - @tinycloud/node-sdk@3.19.3
  - @tinycloud/operations@0.10.6

## 0.12.0-beta.20

### Patch Changes

- Updated dependencies [03d49fe]
  - @tinycloud/sdk-core@3.14.0-beta.21
  - @tinycloud/node-sdk@3.14.0-beta.21
  - @tinycloud/operations@0.10.0-beta.20

## 0.12.0-beta.19

### Patch Changes

- Updated dependencies [f2ce056]
- Updated dependencies [f2ce056]
  - @tinycloud/sdk-core@3.14.0-beta.20
  - @tinycloud/node-sdk@3.14.0-beta.20
  - @tinycloud/operations@0.10.0-beta.19

## 0.12.0-beta.18

### Patch Changes

- @tinycloud/sdk-core@3.14.0-beta.19
- @tinycloud/node-sdk@3.14.0-beta.19
- @tinycloud/operations@0.10.0-beta.18

## 0.12.0-beta.17

### Patch Changes

- Updated dependencies [60e7682]
  - @tinycloud/operations@0.10.0-beta.17

## 0.12.0-beta.16

### Patch Changes

- Updated dependencies [532d5eb]
  - @tinycloud/sdk-core@3.14.0-beta.18
  - @tinycloud/operations@0.10.0-beta.16
  - @tinycloud/node-sdk@3.14.0-beta.18

## 0.12.0-beta.15

### Patch Changes

- Updated dependencies [52f7d4c]
  - @tinycloud/sdk-core@3.14.0-beta.17
  - @tinycloud/node-sdk@3.14.0-beta.17
  - @tinycloud/operations@0.9.2-beta.15

## 0.12.0-beta.14

### Patch Changes

- Updated dependencies [9919d97]
- Updated dependencies [9919d97]
  - @tinycloud/node-sdk@3.14.0-beta.16
  - @tinycloud/operations@0.9.2-beta.14

## 0.12.0-beta.13

### Patch Changes

- Updated dependencies [171a7b3]
  - @tinycloud/sdk-core@3.14.0-beta.15
  - @tinycloud/node-sdk@3.14.0-beta.15
  - @tinycloud/operations@0.9.2-beta.13

## 0.12.0-beta.12

### Patch Changes

- @tinycloud/node-sdk@3.14.0-beta.14
- @tinycloud/operations@0.9.2-beta.12
- @tinycloud/sdk-core@3.14.0-beta.14

## 0.12.0-beta.11

### Minor Changes

- 3d5cd63: The hosted MCP asks OpenKey for approval with a signed approval request and collects the approved delegation from OpenKey's result API. Opening a `/connect` link creates the request, signed by the tenant's own key, and redirects to its OpenKey link. The server collects the result in the background (every 2 seconds for the first minute, then every 10 seconds) and before each call from that account, stores it once and acknowledges it. A refused approval leaves the same link usable for a new attempt; the refusal is logged as `approval result rejected:` with its stage and code. Results are fetched only from the configured OpenKey API origin, `TC_OPENKEY_API_HOST` (default `https://api.openkey.so` for `https://openkey.so`). `TC_LINKS_API_ORIGIN` sets the links service that holds the request. The `/connect/callback` routes are removed. When OpenKey cannot create the request, the link answers `503` with a page asking the person to try again in a minute.

  Details: TC-3617

- 3d5cd63: The hosted MCP's connection approval asks the owner for a 90-day renewal lease. An approved lease is checked against the signed grant and admitted at the node before the session is stored, and the session keeps it, so the node renews the account grant until the lease ends. A lease that does not match the grant, was issued to a renewer the node replaced or comes with a grant ending within 15 minutes is refused and logged with stage `renewal`; a node that cannot admit the lease yet leaves the approval for the next collection. Past the grant's signed end, a session whose lease has ended or whose renewer changed starts a fresh connection approval, and a node that cannot answer reports the account unavailable.

  Collection waits at most 3 seconds per call in total, reads at most 256 KiB of each OpenKey result reply, recovers a claimed result by the time recorded in the claim, collects for at most 10 minutes after a request ends and opens a new request when a stored one names other OpenKey origins.

  Details: TC-3617

### Patch Changes

- Updated dependencies [3d5cd63]
  - @tinycloud/sdk-core@3.14.0-beta.13
  - @tinycloud/node-sdk@3.14.0-beta.13
  - @tinycloud/operations@0.9.2-beta.11

## 0.11.1-beta.10

### Patch Changes

- Updated dependencies [2790836]
  - @tinycloud/node-sdk@3.14.0-beta.12
  - @tinycloud/operations@0.9.2-beta.10

## 0.11.1-beta.9

### Patch Changes

- Updated dependencies [acb3dd2]
  - @tinycloud/sdk-core@3.14.0-beta.11
  - @tinycloud/node-sdk@3.14.0-beta.11
  - @tinycloud/operations@0.9.2-beta.9

## 0.11.1-beta.8

### Patch Changes

- Updated dependencies [778e1e2]
  - @tinycloud/sdk-core@3.14.0-beta.10
  - @tinycloud/node-sdk@3.14.0-beta.10
  - @tinycloud/operations@0.9.2-beta.8

## 0.11.1-beta.7

### Patch Changes

- Updated dependencies [fbdbaa7]
- Updated dependencies [fbdbaa7]
  - @tinycloud/node-sdk@3.14.0-beta.8
  - @tinycloud/sdk-core@3.14.0-beta.8
  - @tinycloud/operations@0.9.2-beta.7

## 0.11.1-beta.6

### Patch Changes

- Updated dependencies [d382af8]
- Updated dependencies [d382af8]
  - @tinycloud/node-sdk@3.14.0-beta.7
  - @tinycloud/sdk-core@3.14.0-beta.7
  - @tinycloud/node-sdk-wasm@1.8.0-beta.0
  - @tinycloud/operations@0.9.2-beta.6

## 0.11.1-beta.5

### Patch Changes

- Updated dependencies [7d438ee]
  - @tinycloud/sdk-core@3.14.0-beta.6
  - @tinycloud/node-sdk@3.14.0-beta.6
  - @tinycloud/operations@0.9.2-beta.5

## 0.11.1-beta.4

### Patch Changes

- 2cb453f: A login, grant or decrypt grant made through the CLI, `@tinycloud/operations` or the MCP server without an expiry still lasts 30 days. The SDK's default for the same requests is 7 days.

  Details: TC-3443

- Updated dependencies [2cb453f]
- Updated dependencies [2cb453f]
  - @tinycloud/operations@0.9.2-beta.4
  - @tinycloud/sdk-core@3.14.0-beta.5
  - @tinycloud/node-sdk@3.14.0-beta.5

## 0.11.1-beta.3

### Patch Changes

- Updated dependencies [4e4d845]
  - @tinycloud/node-sdk@3.14.0-beta.4
  - @tinycloud/operations@0.9.2-beta.3

## 0.11.1-beta.2

### Patch Changes

- Updated dependencies [628be3c]
  - @tinycloud/sdk-core@3.14.0-beta.3
  - @tinycloud/node-sdk@3.14.0-beta.3
  - @tinycloud/operations@0.9.2-beta.2

## 0.11.1-beta.1

### Patch Changes

- Updated dependencies [18a0e38]
- Updated dependencies [81884ce]
  - @tinycloud/sdk-core@3.14.0-beta.2
  - @tinycloud/node-sdk@3.14.0-beta.2
  - @tinycloud/operations@0.9.2-beta.1

## 0.11.1-beta.0

### Patch Changes

- Updated dependencies
  - @tinycloud/node-sdk@3.14.0-beta.1
  - @tinycloud/operations@0.9.2-beta.0

## 0.11.0

### Minor Changes

- 0e8e37a: The hosted HTTP server publishes more agent discovery. `/.well-known/api-catalog` is an RFC 9727 linkset for `/mcp` (server card, documentation, `/healthz`), and the landing page links it with `rel="api-catalog"`. `/.well-known/agent-skills/index.json` lists the shipped `tinycloud-delegated-secrets` skill, served at `/.well-known/agent-skills/tinycloud-delegated-secrets/SKILL.md` with its SHA-256 digest; the skill now starts with `name` and `description` frontmatter. `/.well-known/agent-card.json` redirects to TinyCloud's A2A discovery agent card on tinycloud.xyz, because this server does not speak A2A. The landing page loads `/webmcp.js`, which registers one read-only WebMCP tool, `get_tinycloud_mcp_connection`, returning the endpoint, OAuth discovery, documentation and local stdio alternative the page shows; its CSP now allows same-origin scripts. `robots.txt` declares the same Content Signals as tinycloud.xyz.

  Details: TC-3336

- 0576031: The CLI, the hosted MCP server and Courier now use `https://node.tinycloud.xyz` as the default TinyCloud node, in place of `https://tee.node.tinycloud.xyz`. Profiles that already store a host keep it. To choose a node: for the CLI, pass `--host <url>`, set `TC_HOST` or create a profile with `tinycloud profile create <name> --host <url>`; for the MCP server, set `TC_HOST`; for Courier, pass `--host <url>` or set `COURIER_HOST`.

  Details: TC-2923

### Patch Changes

- Updated dependencies [9f3ca26]
- Updated dependencies [2395340]
- Updated dependencies [0576031]
- Updated dependencies [634753d]
- Updated dependencies [b758e71]
- Updated dependencies [df0de7e]
- Updated dependencies [c7741ab]
- Updated dependencies [9f3ca26]
- Updated dependencies [1f961e4]
- Updated dependencies [ca8ae20]
- Updated dependencies [400cf7f]
- Updated dependencies [7399b14]
  - @tinycloud/node-sdk@3.13.0
  - @tinycloud/sdk-core@3.13.0
  - @tinycloud/operations@0.9.1

## 0.11.0-beta.11

### Patch Changes

- Updated dependencies [df0de7e]
  - @tinycloud/operations@0.9.1-beta.11

## 0.11.0-beta.10

### Patch Changes

- @tinycloud/node-sdk@3.13.0-beta.9
- @tinycloud/sdk-core@3.13.0-beta.9
- @tinycloud/operations@0.9.1-beta.10

## 0.11.0-beta.9

### Minor Changes

- 0576031: The CLI, the hosted MCP server and Courier now use `https://node.tinycloud.xyz` as the default TinyCloud node, in place of `https://tee.node.tinycloud.xyz`. Profiles that already store a host keep it. To keep using `https://tee.node.tinycloud.xyz`, set `--host` or `TC_HOST` for the CLI and the MCP server, or `COURIER_HOST` for Courier.

  Details: TC-2923

### Patch Changes

- Updated dependencies [0576031]
- Updated dependencies [7399b14]
  - @tinycloud/operations@0.9.1-beta.9
  - @tinycloud/sdk-core@3.13.0-beta.8
  - @tinycloud/node-sdk@3.13.0-beta.8

## 0.11.0-beta.8

### Patch Changes

- Updated dependencies [9f3ca26]
- Updated dependencies [9f3ca26]
  - @tinycloud/node-sdk@3.13.0-beta.7
  - @tinycloud/operations@0.9.1-beta.8

## 0.11.0-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.13.0-beta.6
- @tinycloud/operations@0.9.1-beta.7
- @tinycloud/sdk-core@3.13.0-beta.6

## 0.11.0-beta.6

### Minor Changes

- 0e8e37a: The hosted HTTP server publishes more agent discovery. `/.well-known/api-catalog` is an RFC 9727 linkset for `/mcp` (server card, documentation, `/healthz`), and the landing page links it with `rel="api-catalog"`. `/.well-known/agent-skills/index.json` lists the shipped `tinycloud-delegated-secrets` skill, served at `/.well-known/agent-skills/tinycloud-delegated-secrets/SKILL.md` with its SHA-256 digest; the skill now starts with `name` and `description` frontmatter. `/.well-known/agent-card.json` redirects to TinyCloud's A2A discovery agent card on tinycloud.xyz, because this server does not speak A2A. The landing page loads `/webmcp.js`, which registers one read-only WebMCP tool, `get_tinycloud_mcp_connection`, returning the endpoint, OAuth discovery, documentation and local stdio alternative the page shows; its CSP now allows same-origin scripts. `robots.txt` declares the same Content Signals as tinycloud.xyz.

  Details: TC-3336

### Patch Changes

- Updated dependencies [c7741ab]
  - @tinycloud/sdk-core@3.13.0-beta.5
  - @tinycloud/node-sdk@3.13.0-beta.5
  - @tinycloud/operations@0.9.1-beta.6

## 0.10.1-beta.5

### Patch Changes

- Updated dependencies [1f961e4]
  - @tinycloud/sdk-core@3.13.0-beta.4
  - @tinycloud/node-sdk@3.13.0-beta.4
  - @tinycloud/operations@0.9.1-beta.5

## 0.10.1-beta.4

### Patch Changes

- Updated dependencies [400cf7f]
  - @tinycloud/sdk-core@3.13.0-beta.3
  - @tinycloud/node-sdk@3.13.0-beta.3
  - @tinycloud/operations@0.9.1-beta.4

## 0.10.1-beta.3

### Patch Changes

- Updated dependencies [b758e71]
  - @tinycloud/node-sdk@3.13.0-beta.2
  - @tinycloud/operations@0.9.1-beta.3

## 0.10.1-beta.2

### Patch Changes

- Updated dependencies [2395340]
  - @tinycloud/sdk-core@3.13.0-beta.1
  - @tinycloud/node-sdk@3.13.0-beta.1
  - @tinycloud/operations@0.9.1-beta.2

## 0.10.1-beta.1

### Patch Changes

- Updated dependencies [634753d]
  - @tinycloud/node-sdk@3.13.0-beta.0
  - @tinycloud/operations@0.9.1-beta.1

## 0.10.1-beta.0

### Patch Changes

- Updated dependencies [ca8ae20]
  - @tinycloud/operations@0.9.1-beta.0

## 0.10.0

### Minor Changes

- 592136c: Personal-app context accepts an optional `app` and `access` (`read` or `change`, default `change`) to request the app's folder and app list together in one approval. Omitting `app` retains per-call approvals. New apps separately check the older catalog when needed.

  Details: TC-2416

- 2a1ac15: The optional personal-app context `app` input accepts `healthlog` and `recipes`. Health Log requests its app-list and database access in one approval, with read-only access when requested. Recipes bundles read access to its notes and requests database reads separately after learning the database name. Tool input descriptions explain `app` and `access`.

  Details: TC-2416

- b09d4c0: The hosted personal-records tools keep new apps in the owner's `applications` space under `xyz.tinycloud.tinyapps.<app>/`, with a discovery entry, so records saved through the connector match the CLI skill's (`tc-apps` 0.3.10). Apps already in the `default` space under `xyz.tinycloud.agent-data/` stay there. The approval screens change: first use asks for the app list (`xyz.tinycloud.tinyapps.catalog/`); a new app asks for its own folder (`xyz.tinycloud.tinyapps.<app>/`), then for a read-only look at the older catalog (`xyz.tinycloud.agent-data/catalog/`) unless an older grant covers it, because OpenKey signs one space per delegation; later apps ask for their own folder only. The fast copy is one database per app, `xyz.tinycloud.tinyapps.<app>/index`. `tinycloud_apps_query` covers one app per call and takes an optional `layout` (omitted means `new`); `tinycloud_apps_context` returns `apps` and `legacy`.
  Details: TC-2416
- 3319ede: New personal apps from the hosted tools go in one layout: the owner's `applications` space, one folder per app (`xyz.tinycloud.tinyapps.<app>/`) with a discovery entry, which is where the `tc-apps` skill puts a new app. Apps already in the older `default`-space folder `xyz.tinycloud.agent-data/` stay there and keep working. `tinycloud_apps_move` (and the `tinycloud.apps.move` operation) is removed.

  What breaks for callers: the package no longer exports `isTcAppsPermission`. The `tinycloud_apps_context` and `tinycloud_apps_query` tools are no longer annotated destructive, because neither deletes a saved record.

  Same-name apps: if the command-line skill created an older-layout app and a chat app then creates an app with the same name, the skill lists the new app (a discovery entry means the new layout) and not the older records of that name. They are not deleted.

  Details: TC-2416

### Patch Changes

- 166e3a3: Keep `tinycloud_apps_context` inside the hosted 100,000-character result limit for owners with large `default/xyz.tinycloud.agent-data/` catalogs. Past a 60,000-character budget the context inlines only the app catalogs and leaves kind catalogs listed in `catalog.keys` for `tinycloud_apps_read`; every existing app is still listed with its title.

  Details: TC-2416

- b6a8491: Hosted MCP approval links now pass their configured public origin to OpenKey. With the matching OpenKey API/web update, the prepared SIWE and consent label identify TinyCloud MCP (or the actual custom host), not TinyCloud CLI. This remains caller-reported attribution, not verified app identity. Shared approval reasons identify the TinyCloud connector rather than Claude and describe each scope's actual actions.

  Generic personal-app change grants retain catalog-root get/list and app-folder CRUD, but discovery get/put is limited to `xyz.tinycloud.tinyapps.catalog/<app>/entry`. Sibling entries require separate authority. No-app discovery and read-only requests do not add catalog writes; Health Log and Recipes retain their dedicated scopes.

  The exported `TC_APPS_DISCOVERY_ACTIONS` broad-write constant is removed. Consumers must use read-only discovery permissions and exact app-entry permissions instead. Previously signed broad grants are not narrowed or revoked by this update: revoke them or let them expire, then approve the narrower request. Deploy matching OpenKey API/web support before the MCP update; this changeset performs no deployment or grant revocation.

  Details: TC-2416, TC-2526

- f21bd18: `/claude/mcp` now repeats each tool's title as `annotations.title`. Anthropic's directory portal reads a tool's listing name from there and showed "Missing title annotation. Add annotations.title" for all five tools. Each `annotations.title` equals the tool's existing top-level `title`.

  Only that address changes: `/mcp`, `/chatgpt/mcp`, `/grok/mcp` and `/muse/mcp` list their tools exactly as before. `McpStartupSelection` gains an optional `annotationTitles` flag for this; it is off unless set.

  Details: TC-2416

- 16bce3e: The hosted server serves its restricted personal-record surface at three more addresses, one each for the Claude, Grok and Muse directory listings: `/claude/mcp`, `/grok/mcp` and `/muse/mcp`. Each registers the same five tools as `/chatgpt/mcp` (`tinycloud_connect` and the four `tinycloud_apps_*` tools) and is its own OAuth resource, with its own protected-resource metadata, 401 challenge, approval route and tenant state. A token or approval link issued for one address is refused at every other.

  `/mcp` and `/chatgpt/mcp` are unchanged: their tool lists, schemas, descriptions, annotations, instructions and discovery documents are byte-identical to the previous release.

  A new address serves requests only after the matching OpenKey release issues tokens for its audience and accepts its approval callback, and the server's token-status client is registered for the new resources. This changeset performs no deployment.

  Details: TC-2416

- 2139b24: Send only the public session key to OpenKey during sign-in.

  `sdk-core` adds `publicJwk(jwk)`, re-exported by `node-sdk`: it returns only the standard public members of a JWK (`{kty, crv, x}` for Ed25519, `{kty, crv, x, y}` for EC, `{kty, n, e}` for RSA) plus `kid` when present, and throws for a key type without a public form. The OpenKey sign-in request from `prepareOpenKeySignIn()` and `signInWithOpenKey()`, `wireOpenKeyAuthorize`, the CLI's OpenKey links and handoff, the MCP approval link and Courier's approval link and `request` output now use it. Other members such as `alg` or `use` are no longer sent.

  Details: TC-2582

- 09f6dbf: Restore discovery, reads, conditional writes and SQL queries for existing personal apps in `default/xyz.tinycloud.agent-data/`. Existing connections reuse their permissions and records in place instead of requiring approval for a new layout or silently creating replacement apps. Query layout selection is restored; the new-layout default, exact discovery-entry grants, and hosted/public tool sets remain unchanged.

  Keep existing matching legacy record kinds in their original app, while retaining explicit Health Log and Recipes catalog routing. Give stale-copy markers a unique revision so concurrent same-day writes cannot be cleared by an older rebuild.

  Details: TC-2416

- b72604f: The restricted personal-record addresses (`/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, `/muse/mcp`) no longer offer or accept a catalog app. They have no SQL or knowledge tools, so nothing there can work with Health Log or Recipes, yet `tinycloud_apps_context` advertised `healthlog` and `recipes` in its `app` description and answered either with an approval request, for example to read and change "your whole Health Log database".

  On those addresses the `app` description now reads "Pass one existing personal app id to request its task access together.", and `app: "healthlog"` or `app: "recipes"` returns `INPUT_INVALID` with `details.reason: "catalog_app_unavailable"`, the app's name and its tiny-app link. No approval is requested and the account is not consulted.

  `/mcp` is unchanged: same tool list, and catalog apps are approved there as before. On the restricted addresses nothing else in the tool list changes, and the rules text `tinycloud_apps_context` returns is the same.

  Details: TC-2416

- 6529505: After an approval is revoked at the node, the hosted connector asks for a new one again. Since node 1.25.17 a revocation refusal is `401 {"code": "delegation_revoked", "error": "delegation-revoked: <cid>"}`. The connector understood only the older plain-text body, so a revoked approval looked like an unexplained 401: tools answered `AUTH_REQUIRED` with no approval link, and once the connection approval was revoked `tinycloud_connect` answered "TinyCloud is unavailable" for good.

  `nodeRevocationOf` and `isRevokedGrantRefusal` now read the refusal text from that exact envelope as well as from a plain body, and `nodeRevocationOf` also classifies the SQL service's 401. A revoked per-request approval (records, the searchable copy, a SQL database) is dropped and requested again with `authority_required`, as a missing one is; a revoked connection approval starts a fresh connection approval. The CLI says a grant was revoked for the new body too.

  Plain-text refusals, every other 401, and the results of approvals that are still valid are unchanged. No tool name, schema, description or annotation changes.

  Details: TC-1627, TC-2381

- 359eac1: A call refused for invalid input now says which field failed and what it accepts, for example `The operation input is invalid. timezone: An IANA timezone is required.` or `... sql: SQL must be one SELECT or WITH query.` Until now every such call answered only `The operation input is invalid.`, which gave an assistant nothing to correct.

  The message is built from schema-owned text only: the declared top-level field, array positions, the schema's own message, a type or a limit. Keys and values from the input never appear in it. Refusals of a personal-record key or prefix now describe the accepted layout.

  Error codes, `details.issues`, `retryable`, result shapes and the MCP `isError` behaviour are unchanged. No tool name, schema, description or annotation changes, so `tools/list` is byte-identical on every hosted address.

  Details: TC-2416

- 592136c: `tinycloud_apps_context` and `tinycloud_apps_query` are annotated as not destructive but also not read-only. Context can replace the saved timezone, and a query refresh deletes and reinserts rows in the derived SQL copy. The query accepts one read-only SELECT and doesn't change canonical records; context changes the timezone only when one is supplied. Only `tinycloud_apps_write` changes app records, and it is annotated destructive.
  Details: TC-2416
- 951de44: Use client-neutral guidance on unavailable approval links and log approval GET reason codes with the pathname only.
  Details: TC-2416
- ce43b59: The hosted MCP endpoint now lets browser clients read the `Mcp-Session-Id` and `Mcp-Protocol-Version` response headers, as well as `WWW-Authenticate` (`Access-Control-Expose-Headers`). Before, only `WWW-Authenticate` was exposed, so a browser MCP client could not read either header even though a preflight already allows them in requests. Today's stateless server does not set them on responses, so current clients see no change.

  Details: TC-2461

- 39b5425: The hosted MCP approval reason no longer ends with "approve only if that is you". It still names the requesting TinyCloud account. The callback already refuses an approval signed by any other account (`approval_owner_mismatch`), so the approver isn't asked to make that check.

  Details: TC-2526

- 56df81d: Accept both production node names for hosted grants and migrate production tenant hosts to TC_HOST.

  Details: TC-2924

- Updated dependencies [166e3a3]
- Updated dependencies [b6a8491]
- Updated dependencies [85095e8]
- Updated dependencies [f859fb3]
- Updated dependencies [2139b24]
- Updated dependencies [2a8edc2]
- Updated dependencies [09f6dbf]
- Updated dependencies [b72604f]
- Updated dependencies [6529505]
- Updated dependencies [649bb18]
- Updated dependencies [5817c2b]
- Updated dependencies [55d52f7]
- Updated dependencies [359eac1]
- Updated dependencies [e50dd6c]
- Updated dependencies [592136c]
- Updated dependencies [592136c]
- Updated dependencies [592136c]
- Updated dependencies [2a1ac15]
- Updated dependencies [2a1ac15]
- Updated dependencies [3319ede]
- Updated dependencies [e7a370e]
- Updated dependencies [ccf3347]
- Updated dependencies [01f5fb6]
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
- Updated dependencies [273491d]
- Updated dependencies [9ff4cf2]
  - @tinycloud/operations@0.9.0
  - @tinycloud/sdk-core@3.12.0
  - @tinycloud/node-sdk@3.12.0
  - @tinycloud/node-sdk-wasm@1.7.9

## 0.10.0-beta.51

### Patch Changes

- f21bd18: `/claude/mcp` now repeats each tool's title as `annotations.title`. Anthropic's directory portal reads a tool's listing name from there and showed "Missing title annotation. Add annotations.title" for all five tools. Each `annotations.title` equals the tool's existing top-level `title`.

  Only that address changes: `/mcp`, `/chatgpt/mcp`, `/grok/mcp` and `/muse/mcp` list their tools exactly as before. `McpStartupSelection` gains an optional `annotationTitles` flag for this; it is off unless set.

  Details: TC-2416

## 0.10.0-beta.50

### Patch Changes

- b72604f: The restricted personal-record addresses (`/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, `/muse/mcp`) no longer offer or accept a catalog app. They have no SQL or knowledge tools, so nothing there can work with Health Log or Recipes, yet `tinycloud_apps_context` advertised `healthlog` and `recipes` in its `app` description and answered either with an approval request, for example to read and change "your whole Health Log database".

  On those addresses the `app` description now reads "Pass one existing personal app id to request its task access together.", and `app: "healthlog"` or `app: "recipes"` returns `INPUT_INVALID` with `details.reason: "catalog_app_unavailable"`, the app's name and its tiny-app link. No approval is requested and the account is not consulted.

  `/mcp` is unchanged: same tool list, and catalog apps are approved there as before. On the restricted addresses nothing else in the tool list changes, and the rules text `tinycloud_apps_context` returns is the same.

  Details: TC-2416

- Updated dependencies [b72604f]
  - @tinycloud/operations@0.9.0-beta.45

## 0.10.0-beta.49

### Patch Changes

- 6529505: After an approval is revoked at the node, the hosted connector asks for a new one again. Since node 1.25.17 a revocation refusal is `401 {"code": "delegation_revoked", "error": "delegation-revoked: <cid>"}`. The connector understood only the older plain-text body, so a revoked approval looked like an unexplained 401: tools answered `AUTH_REQUIRED` with no approval link, and once the connection approval was revoked `tinycloud_connect` answered "TinyCloud is unavailable" for good.

  `nodeRevocationOf` and `isRevokedGrantRefusal` now read the refusal text from that exact envelope as well as from a plain body, and `nodeRevocationOf` also classifies the SQL service's 401. A revoked per-request approval (records, the searchable copy, a SQL database) is dropped and requested again with `authority_required`, as a missing one is; a revoked connection approval starts a fresh connection approval. The CLI says a grant was revoked for the new body too.

  Plain-text refusals, every other 401, and the results of approvals that are still valid are unchanged. No tool name, schema, description or annotation changes.

  Details: TC-1627, TC-2381

- Updated dependencies [6529505]
  - @tinycloud/operations@0.9.0-beta.44

## 0.10.0-beta.48

### Patch Changes

- 359eac1: A call refused for invalid input now says which field failed and what it accepts, for example `The operation input is invalid. timezone: An IANA timezone is required.` or `... sql: SQL must be one SELECT or WITH query.` Until now every such call answered only `The operation input is invalid.`, which gave an assistant nothing to correct.

  The message is built from schema-owned text only: the declared top-level field, array positions, the schema's own message, a type or a limit. Keys and values from the input never appear in it. Refusals of a personal-record key or prefix now describe the accepted layout.

  Error codes, `details.issues`, `retryable`, result shapes and the MCP `isError` behaviour are unchanged. No tool name, schema, description or annotation changes, so `tools/list` is byte-identical on every hosted address.

  Details: TC-2416

- Updated dependencies [359eac1]
  - @tinycloud/operations@0.9.0-beta.43

## 0.10.0-beta.47

### Patch Changes

- 16bce3e: The hosted server serves its restricted personal-record surface at three more addresses, one each for the Claude, Grok and Muse directory listings: `/claude/mcp`, `/grok/mcp` and `/muse/mcp`. Each registers the same five tools as `/chatgpt/mcp` (`tinycloud_connect` and the four `tinycloud_apps_*` tools) and is its own OAuth resource, with its own protected-resource metadata, 401 challenge, approval route and tenant state. A token or approval link issued for one address is refused at every other.

  `/mcp` and `/chatgpt/mcp` are unchanged: their tool lists, schemas, descriptions, annotations, instructions and discovery documents are byte-identical to the previous release.

  A new address serves requests only after the matching OpenKey release issues tokens for its audience and accepts its approval callback, and the server's token-status client is registered for the new resources. This changeset performs no deployment.

  Details: TC-2416

## 0.10.0-beta.46

### Patch Changes

- 166e3a3: Keep `tinycloud_apps_context` inside the hosted 100,000-character result limit for owners with large `default/xyz.tinycloud.agent-data/` catalogs. Past a 60,000-character budget the context inlines only the app catalogs and leaves kind catalogs listed in `catalog.keys` for `tinycloud_apps_read`; every existing app is still listed with its title.

  Details: TC-2416

- Updated dependencies [166e3a3]
  - @tinycloud/operations@0.9.0-beta.42

## 0.10.0-beta.45

### Patch Changes

- Updated dependencies [711903b]
  - @tinycloud/node-sdk@3.12.0-beta.38
  - @tinycloud/operations@0.9.0-beta.41

## 0.10.0-beta.44

### Patch Changes

- Updated dependencies [c2fde3d]
  - @tinycloud/sdk-core@3.12.0-beta.37
  - @tinycloud/node-sdk@3.12.0-beta.37
  - @tinycloud/operations@0.9.0-beta.40

## 0.10.0-beta.43

### Patch Changes

- Updated dependencies [f3df7de]
  - @tinycloud/sdk-core@3.12.0-beta.36
  - @tinycloud/operations@0.9.0-beta.39
  - @tinycloud/node-sdk@3.12.0-beta.36

## 0.10.0-beta.42

### Patch Changes

- Updated dependencies [6010858]
  - @tinycloud/sdk-core@3.12.0-beta.35
  - @tinycloud/node-sdk@3.12.0-beta.35
  - @tinycloud/operations@0.9.0-beta.38

## 0.10.0-beta.41

### Patch Changes

- Updated dependencies [163f986]
  - @tinycloud/sdk-core@3.12.0-beta.34
  - @tinycloud/node-sdk@3.12.0-beta.34
  - @tinycloud/operations@0.9.0-beta.37

## 0.10.0-beta.40

### Patch Changes

- 09f6dbf: Restore discovery, reads, conditional writes and SQL queries for existing personal apps in `default/xyz.tinycloud.agent-data/`. Existing connections reuse their permissions and records in place instead of requiring approval for a new layout or silently creating replacement apps. Query layout selection is restored; the new-layout default, exact discovery-entry grants, and hosted/public tool sets remain unchanged.

  Keep existing matching legacy record kinds in their original app, while retaining explicit Health Log and Recipes catalog routing. Give stale-copy markers a unique revision so concurrent same-day writes cannot be cleared by an older rebuild.

  Details: TC-2416

- Updated dependencies [09f6dbf]
  - @tinycloud/operations@0.9.0-beta.36

## 0.10.0-beta.39

### Patch Changes

- Updated dependencies [b00ad0b]
  - @tinycloud/sdk-core@3.12.0-beta.33
  - @tinycloud/node-sdk@3.12.0-beta.33
  - @tinycloud/operations@0.9.0-beta.35

## 0.10.0-beta.38

### Patch Changes

- Updated dependencies [728b25c]
  - @tinycloud/sdk-core@3.12.0-beta.31
  - @tinycloud/node-sdk@3.12.0-beta.31
  - @tinycloud/operations@0.9.0-beta.34

## 0.10.0-beta.37

### Patch Changes

- Updated dependencies [85095e8]
  - @tinycloud/sdk-core@3.12.0-beta.30
  - @tinycloud/node-sdk@3.12.0-beta.30
  - @tinycloud/operations@0.9.0-beta.33

## 0.10.0-beta.36

### Patch Changes

- Updated dependencies [0080686]
  - @tinycloud/sdk-core@3.12.0-beta.28
  - @tinycloud/node-sdk@3.12.0-beta.28
  - @tinycloud/operations@0.9.0-beta.32

## 0.10.0-beta.35

### Patch Changes

- Updated dependencies [f4220cf]
  - @tinycloud/sdk-core@3.12.0-beta.27
  - @tinycloud/node-sdk@3.12.0-beta.27
  - @tinycloud/operations@0.9.0-beta.31

## 0.10.0-beta.34

### Patch Changes

- Updated dependencies [2a8edc2]
  - @tinycloud/node-sdk@3.12.0-beta.26
  - @tinycloud/operations@0.9.0-beta.30

## 0.10.0-beta.33

### Patch Changes

- b6a8491: Hosted MCP approval links now pass their configured public origin to OpenKey. With the matching OpenKey API/web update, the prepared SIWE and consent label identify TinyCloud MCP (or the actual custom host), not TinyCloud CLI. This remains caller-reported attribution, not verified app identity. Shared approval reasons identify the TinyCloud connector rather than Claude and describe each scope's actual actions.

  Generic personal-app change grants retain catalog-root get/list and app-folder CRUD, but discovery get/put is limited to `xyz.tinycloud.tinyapps.catalog/<app>/entry`. Sibling entries require separate authority. No-app discovery and read-only requests do not add catalog writes; Health Log and Recipes retain their dedicated scopes.

  The exported `TC_APPS_DISCOVERY_ACTIONS` broad-write constant is removed. Consumers must use read-only discovery permissions and exact app-entry permissions instead. Previously signed broad grants are not narrowed or revoked by this update: revoke them or let them expire, then approve the narrower request. Deploy matching OpenKey API/web support before the MCP update; this changeset performs no deployment or grant revocation.

  Details: TC-2416, TC-2526

- Updated dependencies [b6a8491]
  - @tinycloud/operations@0.9.0-beta.29

## 0.10.0-beta.32

### Patch Changes

- 56df81d: Accept both production node names for hosted grants and migrate production tenant hosts to TC_HOST.

  Details: TC-2924

- Updated dependencies [56df81d]
  - @tinycloud/sdk-core@3.12.0-beta.24
  - @tinycloud/node-sdk@3.12.0-beta.24
  - @tinycloud/operations@0.9.0-beta.28

## 0.10.0-beta.31

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.23
- @tinycloud/operations@0.9.0-beta.27

## 0.10.0-beta.30

### Patch Changes

- Updated dependencies [d4366f9]
  - @tinycloud/node-sdk@3.12.0-beta.22
  - @tinycloud/operations@0.9.0-beta.26

## 0.10.0-beta.29

### Patch Changes

- Updated dependencies [766d27a]
  - @tinycloud/node-sdk@3.12.0-beta.21
  - @tinycloud/node-sdk-wasm@1.7.9-beta.0
  - @tinycloud/operations@0.9.0-beta.25

## 0.10.0-beta.28

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.20
- @tinycloud/operations@0.9.0-beta.24

## 0.10.0-beta.27

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.19
- @tinycloud/operations@0.9.0-beta.23

## 0.10.0-beta.26

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.18
- @tinycloud/operations@0.9.0-beta.22

## 0.10.0-beta.25

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.17
- @tinycloud/operations@0.9.0-beta.21

## 0.10.0-beta.24

### Patch Changes

- Updated dependencies [f859fb3]
  - @tinycloud/node-sdk@3.12.0-beta.16
  - @tinycloud/operations@0.9.0-beta.20

## 0.10.0-beta.23

### Patch Changes

- Updated dependencies [88a5f28]
  - @tinycloud/node-sdk@3.12.0-beta.15
  - @tinycloud/operations@0.9.0-beta.19

## 0.10.0-beta.22

### Patch Changes

- Updated dependencies [e50dd6c]
  - @tinycloud/node-sdk@3.12.0-beta.14
  - @tinycloud/operations@0.9.0-beta.18

## 0.10.0-beta.21

### Patch Changes

- Updated dependencies [649bb18]
  - @tinycloud/node-sdk@3.12.0-beta.13
  - @tinycloud/operations@0.9.0-beta.17

## 0.10.0-beta.20

### Patch Changes

- Updated dependencies [693676e]
  - @tinycloud/node-sdk@3.12.0-beta.12
  - @tinycloud/operations@0.9.0-beta.16

## 0.10.0-beta.19

### Patch Changes

- Updated dependencies [5f271e5]
  - @tinycloud/node-sdk@3.12.0-beta.11
  - @tinycloud/operations@0.9.0-beta.15

## 0.10.0-beta.18

### Patch Changes

- Updated dependencies [593f051]
  - @tinycloud/node-sdk@3.12.0-beta.10
  - @tinycloud/operations@0.9.0-beta.14

## 0.10.0-beta.17

### Patch Changes

- Updated dependencies [e409bef]
  - @tinycloud/operations@0.9.0-beta.13
  - @tinycloud/node-sdk@3.12.0-beta.9

## 0.10.0-beta.16

### Patch Changes

- Updated dependencies [e7a370e]
  - @tinycloud/operations@0.9.0-beta.12

## 0.10.0-beta.15

### Patch Changes

- Updated dependencies [c070c4b]
  - @tinycloud/node-sdk@3.12.0-beta.8
  - @tinycloud/operations@0.9.0-beta.11

## 0.10.0-beta.14

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.7
- @tinycloud/operations@0.9.0-beta.10

## 0.10.0-beta.13

### Patch Changes

- ce43b59: The hosted MCP endpoint now lets browser clients read the `Mcp-Session-Id` and `Mcp-Protocol-Version` response headers, as well as `WWW-Authenticate` (`Access-Control-Expose-Headers`). Before, only `WWW-Authenticate` was exposed, so a browser MCP client could not read either header even though a preflight already allows them in requests. Today's stateless server does not set them on responses, so current clients see no change.

  Details: TC-2461

## 0.10.0-beta.12

### Minor Changes

- 3319ede: The hosted personal-records tools use one layout: the owner's `applications` space, one folder per app (`xyz.tinycloud.tinyapps.<app>/`) with a discovery entry, as the `tc-apps` skill puts a new app. They no longer read or write the older `default`-space folder `xyz.tinycloud.agent-data/`, and `tinycloud_apps_move` (and the `tinycloud.apps.move` operation) is removed. Records already saved in the older folder stay where they are, untouched, and are not shown by the chat tools. A new app now needs one OpenKey request (two for the first new app without the `app` input of `tinycloud_apps_context`), because there is no read-only look at the older app list any more.

  What breaks for callers: `tinycloud.apps.query` has no `layout` input; `tinycloud.apps.context` returns `apps` (app, title, copy) and no longer returns `legacy`, `catalog` or each app's `layout`; keys under `xyz.tinycloud.agent-data/` are refused as invalid personal-record keys; the package no longer exports `TC_APPS_LEGACY_ROOT`, `TC_APPS_LEGACY_DATABASE` or `isTcAppsPermission`. The `tinycloud_apps_context` and `tinycloud_apps_query` tools are no longer annotated destructive (neither deletes a record).

  Same-name apps: if the command-line skill created an older-layout app and a chat app then creates an app with the same name, the skill lists the new app (a discovery entry means the new layout) and not the older records of that name. They are not deleted.

  Details: TC-2416

### Patch Changes

- Updated dependencies [3319ede]
  - @tinycloud/operations@0.9.0-beta.9

## 0.10.0-beta.11

### Patch Changes

- Updated dependencies [01f5fb6]
  - @tinycloud/operations@0.9.0-beta.8

## 0.10.0-beta.10

### Patch Changes

- 2139b24: Sign-in requests to OpenKey now include only the standard public members of the session key.

  Details: TC-2582

- Updated dependencies [2139b24]
  - @tinycloud/node-sdk@3.12.0-beta.5
  - @tinycloud/operations@0.9.0-beta.7

## 0.10.0-beta.9

### Patch Changes

- Updated dependencies [ccf3347]
  - @tinycloud/operations@0.9.0-beta.6
  - @tinycloud/node-sdk@3.12.0-beta.4

## 0.10.0-beta.8

### Patch Changes

- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
  - @tinycloud/node-sdk@3.12.0-beta.3
  - @tinycloud/operations@0.9.0-beta.5

## 0.10.0-beta.7

### Patch Changes

- 39b5425: The hosted MCP approval reason no longer ends with "approve only if that is you". It still names the requesting TinyCloud account. The callback already refuses an approval signed by any other account (`approval_owner_mismatch`), so the approver isn't asked to make that check.

  Details: TC-2526

## 0.10.0-beta.6

### Patch Changes

- 951de44: Use client-neutral guidance on unavailable approval links and log approval GET reason codes with the pathname only.
  Details: TC-2416

## 0.10.0-beta.5

### Minor Changes

- 2a1ac15: The optional personal-app context `app` input accepts `healthlog` and `recipes`. Health Log requests its app-list and database access in one approval, with read-only access when requested. Recipes bundles read access to its notes and requests database reads separately after learning the database name. Tool input descriptions explain `app` and `access`.

  Details: TC-2416

### Patch Changes

- Updated dependencies [2a1ac15]
- Updated dependencies [2a1ac15]
  - @tinycloud/operations@0.9.0-beta.4

## 0.10.0-beta.4

### Minor Changes

- b09d4c0: The hosted personal-records tools keep new apps in the owner's `applications` space under `xyz.tinycloud.tinyapps.<app>/`, with a discovery entry, so records saved through the connector match the CLI skill's (`tc-apps` 0.3.10). Apps already in the `default` space under `xyz.tinycloud.agent-data/` stay there until moved. The approval screens change: first use asks for the app list (`xyz.tinycloud.tinyapps.catalog/`); a new app asks for its own folder (`xyz.tinycloud.tinyapps.<app>/`), then for a read-only look at the older catalog (`xyz.tinycloud.agent-data/catalog/`) unless an older grant covers it, because OpenKey signs one space per delegation; later apps ask for their own folder only. The fast copy is one database per app, `xyz.tinycloud.tinyapps.<app>/index`. `tinycloud_apps_query` now needs a `layout` and one app per call; `tinycloud_apps_context` returns `apps` and `legacy`.
  Details: TC-2416

## 0.10.0-beta.3

### Minor Changes

- 592136c: Personal-app context accepts an optional `app` and `access` (`read` or `change`, default `change`) to request the app's folder and app list together in one approval. Omitting `app` retains per-call approvals. New apps separately check the older catalog when needed.

  Details: TC-2416

### Patch Changes

- 592136c: `tinycloud_apps_context` and `tinycloud_apps_query` remain annotated as potentially destructive: context can replace the saved timezone, and a query refresh deletes and reinserts rows in the derived SQL copy. They are not read-only. The query accepts one read-only SELECT and does not change canonical records; context only changes the timezone when one is supplied. Only `tinycloud_apps_write` mutates app records.
  Details: TC-2416
- Updated dependencies [592136c]
- Updated dependencies [592136c]
- Updated dependencies [592136c]
  - @tinycloud/operations@0.9.0-beta.3

## 0.9.1-beta.2

### Patch Changes

- Updated dependencies [9ff4cf2]
  - @tinycloud/node-sdk@3.12.0-beta.2
  - @tinycloud/operations@0.8.1-beta.2

## 0.9.1-beta.1

### Patch Changes

- Updated dependencies [55d52f7]
  - @tinycloud/node-sdk@3.12.0-beta.1
  - @tinycloud/operations@0.8.1-beta.1

## 0.9.1-beta.0

### Patch Changes

- Updated dependencies [5817c2b]
  - @tinycloud/node-sdk@3.11.1-beta.0
  - @tinycloud/operations@0.8.1-beta.0

## 0.9.0

### Minor Changes

- 3b759cf: Add explicit reusable read-only consent for selected KV prefixes and exact SQL databases in one owner space, without widening ordinary exact-key GET or HEAD approval requests.

  Add complete, bounded KV and SQL retrieval through `tinycloud.read` / `tinycloud_read`, with digest-bound byte continuations, provenance, independent recipient authorization, and explicit errors for changed sources or mismatched retrieval contexts. Hosted oversized reads now point callers to the bounded retrieval path. Existing acquisition, query, and response limits remain in place.

  Expose opaque KV listing continuations and return nonretryable input errors for rejected cursors, with restart guidance. Preserve handoff identity when optional SQL options are explicitly undefined. Public ChatGPT tool exposure and the native MCP service's signed capability ceiling remain unchanged.

  Details: TC-1401

- d55eacc: The MCP HTTP endpoint (hosted and self-hosted) now answers calls and CORS preflights from any browser Origin instead of an allowlist. Every call is still authorized only by the OAuth access token in the `Authorization: Bearer` header: a call without a valid token gets 401 with `WWW-Authenticate`, whatever its Origin. Responses carry `Access-Control-Allow-Origin: *` and `Vary: Origin`, never `Access-Control-Allow-Credentials`, and expose only `WWW-Authenticate`; a preflight allows a fixed list of the headers MCP clients send. The `allowedOrigins` config option and the `TC_MCP_ALLOWED_ORIGINS` environment variable are removed: a set `TC_MCP_ALLOWED_ORIGINS` is now ignored, and `allowedOrigins` is removed from the `createHostedMcpApp` config type, so TypeScript callers that set it get a compile error (JavaScript callers' value is ignored). The native-service path still refuses any request that carries an Origin.

  Details: TC-2394

### Patch Changes

- 14be44e: When OpenKey's token introspection cannot answer, the hosted MCP now serves a token that OpenKey confirmed active only for 60 seconds after the confirming question was sent to OpenKey (and until the token expires), counted on a monotonic clock so that a wall-clock step cannot extend it, instead of for the token's whole lifetime. A token revoked during an introspection outage therefore stops working within about 60 seconds, however long the token lives. Tokens OpenKey never confirmed to this server, and tokens answered inactive, are still refused. The 30-second active-answer cache is unchanged.

  Details: TC-2395

- Updated dependencies [dc48089]
- Updated dependencies [3b759cf]
- Updated dependencies [75c0432]
- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0
  - @tinycloud/operations@0.8.0

## 0.9.0-beta.5

### Minor Changes

- 3b759cf: Add explicit reusable read-only consent for selected KV prefixes and exact SQL databases in one owner space, without widening ordinary exact-key GET or HEAD approval requests.

  Add complete, bounded KV and SQL retrieval through `tinycloud.read` / `tinycloud_read`, with digest-bound byte continuations, provenance, independent recipient authorization, and explicit errors for changed sources or mismatched retrieval contexts. Hosted oversized reads now point callers to the bounded retrieval path. Existing acquisition, query, and response limits remain in place.

  Expose opaque KV listing continuations and return nonretryable input errors for rejected cursors, with restart guidance. Preserve handoff identity when optional SQL options are explicitly undefined. Public ChatGPT tool exposure and the native MCP service's signed capability ceiling remain unchanged.

  Details: TC-1401

### Patch Changes

- Updated dependencies [3b759cf]
  - @tinycloud/operations@0.8.0-beta.3

## 0.9.0-beta.4

### Minor Changes

- d55eacc: The MCP HTTP endpoint (hosted and self-hosted) now answers calls and CORS preflights from any browser Origin instead of an allowlist. Every call is still authorized only by the OAuth access token in the `Authorization: Bearer` header: a call without a valid token gets 401 with `WWW-Authenticate`, whatever its Origin. Responses carry `Access-Control-Allow-Origin: *` and `Vary: Origin`, never `Access-Control-Allow-Credentials`, and expose only `WWW-Authenticate`; a preflight allows a fixed list of the headers MCP clients send. The `allowedOrigins` config option and the `TC_MCP_ALLOWED_ORIGINS` environment variable are removed: a set `TC_MCP_ALLOWED_ORIGINS` is now ignored, and `allowedOrigins` is removed from the `createHostedMcpApp` config type, so TypeScript callers that set it get a compile error (JavaScript callers' value is ignored). The native-service path still refuses any request that carries an Origin.

  Details: TC-2394

## 0.8.7-beta.3

### Patch Changes

- 14be44e: When OpenKey's token introspection cannot answer, the hosted MCP now serves a token that OpenKey confirmed active only for 60 seconds after the confirming question was sent to OpenKey (and until the token expires), counted on a monotonic clock so that a wall-clock step cannot extend it, instead of for the token's whole lifetime. A token revoked during an introspection outage therefore stops working within about 60 seconds, however long the token lives. Tokens OpenKey never confirmed to this server, and tokens answered inactive, are still refused. The 30-second active-answer cache is unchanged.

  Details: TC-2395

## 0.8.7-beta.2

### Patch Changes

- Updated dependencies [dc48089]
  - @tinycloud/node-sdk@3.11.0-beta.2
  - @tinycloud/operations@0.7.11-beta.2

## 0.8.7-beta.1

### Patch Changes

- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0-beta.1
  - @tinycloud/operations@0.7.11-beta.1

## 0.8.7-beta.0

### Patch Changes

- Updated dependencies [75c0432]
  - @tinycloud/node-sdk@3.11.0-beta.0
  - @tinycloud/operations@0.7.11-beta.0

## 0.8.6

### Patch Changes

- @tinycloud/node-sdk@3.10.0
- @tinycloud/operations@0.7.10

## 0.8.6-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.10.0-beta.3
- @tinycloud/operations@0.7.10-beta.2

## 0.8.6-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.10.0-beta.2
- @tinycloud/operations@0.7.10-beta.1

## 0.8.6-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.10.0-beta.1
- @tinycloud/operations@0.7.10-beta.0

## 0.8.5

### Patch Changes

- Updated dependencies [8d278fb]
  - @tinycloud/node-sdk@3.9.1
  - @tinycloud/operations@0.7.9

## 0.8.5-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.9.1-beta.1
- @tinycloud/operations@0.7.9-beta.1

## 0.8.5-beta.0

### Patch Changes

- Updated dependencies [8d278fb]
  - @tinycloud/node-sdk@3.9.1-beta.0
  - @tinycloud/operations@0.7.9-beta.0

## 0.8.4

### Patch Changes

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [9758dfd]
- Updated dependencies [a9bc978]
- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.9.0
  - @tinycloud/operations@0.7.8

## 0.8.4-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.9.0-beta.8
- @tinycloud/operations@0.7.8-beta.7

## 0.8.4-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.9.0-beta.6
- @tinycloud/operations@0.7.8-beta.6

## 0.8.4-beta.5

### Patch Changes

- Updated dependencies [9758dfd]
  - @tinycloud/node-sdk@3.9.0-beta.5
  - @tinycloud/operations@0.7.8-beta.5

## 0.8.4-beta.4

### Patch Changes

- Updated dependencies [a9bc978]
  - @tinycloud/node-sdk@3.9.0-beta.4
  - @tinycloud/operations@0.7.8-beta.4

## 0.8.4-beta.3

### Patch Changes

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
  - @tinycloud/node-sdk@3.9.0-beta.3
  - @tinycloud/operations@0.7.8-beta.3

## 0.8.4-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.8.1-beta.2
- @tinycloud/operations@0.7.8-beta.2

## 0.8.4-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.8.1-beta.1
- @tinycloud/operations@0.7.8-beta.1

## 0.8.4-beta.0

### Patch Changes

- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.8.1-beta.0
  - @tinycloud/operations@0.7.8-beta.0

## 0.8.3

### Patch Changes

- 73b4604: The `tinycloud-cli` skill, the MCP skill and both READMEs now describe one agent setup path: start at https://agents.tinycloud.xyz/onboarding, sign in with `tinycloud onboard`, and ask for more access with `tinycloud auth request ... --grant --paste`. Agent guides use Node.js 22.20 or later.

  Details: TC-2239

- 255772f: The hosted MCP server checks each access token's status with OpenKey's resource-server token introspection endpoint before serving a call. Only a 200 answer with `active: true` is active, and only when its `sub` and `client_id` equal the verified token's and its `aud` is a non-empty subset of the token's audiences that includes the server's resource URL; an active answer is reused for 30 seconds. An inactive token is answered with 401 `invalid_token`, and that answer is kept for the token. When OpenKey cannot be reached or answers otherwise, a call is served only when OpenKey itself answered that same token active to this server, and only until the token expires; every other call is answered with 500 `server_error`. A 401 from the endpoint is logged once and refused. The server needs `TC_MCP_INTROSPECTION_URL`, `TC_MCP_INTROSPECTION_CLIENT_ID` and `TC_MCP_INTROSPECTION_CLIENT_SECRET` (and optionally `TC_MCP_INTROSPECTION_AUTH_METHOD=basic|post`) and does not start without them. The README lists where an owner manages the hosted MCP's delegation.

  Details: TC-1627

- 1fc87b6: Fix personal-app MCP guidance and generated write schemas for server-owned `by` metadata. Write examples omit `by`, and edit/move instructions tell clients to remove it from read-back values before submitting them. Advertised put/move schemas now reject top-level `by` before invocation, matching the existing runtime restriction. CLI records, nested data fields and stored/read-back attribution remain unchanged.
- 7e692f6: Add the hosted MCP landing, truthful authentication and readiness metadata, and protected-resource discovery alias without changing authentication on `/mcp`.

  Details: TC-1362

- 5476661: Add service-authenticated native grant intake and owner-isolated hosted MCP calls using verified connector delegations.

  Details: TC-2196

- 3daddbb: Add the shared SQLite Home feed protocol and CLI commands for owner-provisioned agent connections, card publishing, durable responses, acknowledgements, outcomes, and external runtime handoff. Hook readiness and logical database notifications drive response reconciliation. Feed watch uses a durable local SQLite handoff ledger with explicit saved, delivered, and handling states, and supports Bun or Node.js 22.13+.

  Support versioned private response payloads saved atomically with their headers and read explicitly through the existing response database authority. Default response notifications and durable handoff copies include only allowlisted headers and payload metadata.

  Add opt-in `redactErrors` to SQL query, execute, and batch calls so private response operations receive static errors with known codes and HTTP status before ordinary service-error delivery. Calls without the option retain their existing error details.

  Add explicit outbound feed messages without changing card decisions or owner-private state. Messages share immutable response identities, atomic private payloads, and notification-safe handoff. Exact-identity handling reads retain historical acknowledgement and outcome receipts after later answers or messages.

  Feed listeners cancel pending response queries on caller abort and stop cleanly for expected cancellation while preserving unrelated query failures.

  Refresh the generated MCP skill coverage for the Commander-owned feed commands; no MCP tools are added.

  Details: TC-2205

- de9e0ff: Add explicit owner-only `feed export` for lossless KV and operator-supplied sidecar bytes. Preserve full source keys, base64 bytes, SHA-256, matching strong ETags, tombstones, and opaque change-feed cursor/source/authority metadata. Publish a complete snapshot only after an empty same-scope final tail, using durable exclusive `0600` output. Normal command output contains only a safe receipt, not raw snapshot contents. Export does not classify or restore records.

  Require an output directory owned by the effective user and a trusted ancestor chain, including every intermediate symbolic-link target, that prevents other-UID replacement of staging entries. Mode `0600` alone does not establish staging-file identity; same-UID and root actors remain trusted.

  Regenerate the MCP skill coverage block for the new legacy CLI registration; no MCP operation is added.

  Details: TC-2209

- a83e55c: Add generic owner-authorized structural feed restore and recipient-filtered delivery pages over the current initialized SQL database pair. Bind immutable response content and full card identities to import origins; atomically store each response header, optional private payload, provenance, and default-deny policies in the response database. Existing live response IDs cannot be reclassified as imports. Output cards and responses are not one cross-database transaction.

  Before upgrading live watch consumers, the owner must run the current `initializeFeedDatabases` for each existing registered pair; owner connection and import paths also initialize the schema. This creates the three import-metadata tables required by delivery reads. Agents and listeners never create those tables, and missing tables fail closed.

  Require each origin's consistent exact-recipient pending/mapped evidence and a valid deadline or explicit null before dispatch. Keep raw receipts out of agent-readable policy rows. Fail closed on missing or malformed metadata, preserve unrelated SQL failures during coincident cancellation, and retain safe deadlines in notification headers without private payload data. Uncertain handoffs are not automatically resent; external runtime acceptance, deadline checks, and deduplication remain necessary. No exactly-once external execution guarantee is added.

  Add read-only full card-issuance history with BINARY full-tuple keyset pages, default limit 100 and maximum 1000; reconciliation starts cursorless because this is not a durable tail, and latest-card listing remains unchanged.

  Preserve literal own JSON payload keys when validating stored card-history and restored-card envelopes. Preserve completed restore failures during caller-abort races without removing identical-replay readback recovery.

  Add `tinycloud feed import --space <full-uri> --file <prepared.json>` for structurally validated FORMAT1 data and immutable scoped owner-only archives, using canonical SDK restore without legacy projection. Regenerate the CLI reference and MCP coverage metadata.

  Reject the reserved wildcard runtime recipient during import preflight, before publishing an immutable archive or creating agent schemas.

  Details: TC-2209

- Updated dependencies [15080ed]
- Updated dependencies [32ed899]
- Updated dependencies [20a872e]
- Updated dependencies [479205d]
- Updated dependencies [92e4bd0]
- Updated dependencies [e740a6d]
- Updated dependencies [c541786]
- Updated dependencies [e424ba9]
- Updated dependencies [812a818]
- Updated dependencies [1fc87b6]
- Updated dependencies [4a19c47]
- Updated dependencies [5d9d314]
- Updated dependencies [2789240]
- Updated dependencies [f167805]
- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
- Updated dependencies [812a818]
  - @tinycloud/node-sdk@3.8.0
  - @tinycloud/operations@0.7.7

## 0.8.3-beta.26

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.23
- @tinycloud/operations@0.7.7-beta.22

## 0.8.3-beta.25

### Patch Changes

- de9e0ff: Add explicit owner-only `feed export` for lossless KV and operator-supplied sidecar bytes. Preserve full source keys, base64 bytes, SHA-256, matching strong ETags, tombstones, and opaque change-feed cursor/source/authority metadata. Publish a complete snapshot only after an empty same-scope final tail, using durable exclusive `0600` output. Normal command output contains only a safe receipt, not raw snapshot contents. Export does not classify or restore records.

  Require an output directory owned by the effective user and a trusted ancestor chain, including every intermediate symbolic-link target, that prevents other-UID replacement of staging entries. Mode `0600` alone does not establish staging-file identity; same-UID and root actors remain trusted.

  Regenerate the MCP skill coverage block for the new legacy CLI registration; no MCP operation is added.

  Details: TC-2209

- a83e55c: Add generic owner-authorized structural feed restore and recipient-filtered delivery pages over the current initialized SQL database pair. Bind immutable response content and full card identities to import origins; atomically store each response header, optional private payload, provenance, and default-deny policies in the response database. Existing live response IDs cannot be reclassified as imports. Output cards and responses are not one cross-database transaction.

  Before upgrading live watch consumers, the owner must run the current `initializeFeedDatabases` for each existing registered pair; owner connection and import paths also initialize the schema. This creates the three import-metadata tables required by delivery reads. Agents and listeners never create those tables, and missing tables fail closed.

  Require each origin's consistent exact-recipient pending/mapped evidence and a valid deadline or explicit null before dispatch. Keep raw receipts out of agent-readable policy rows. Fail closed on missing or malformed metadata, preserve unrelated SQL failures during coincident cancellation, and retain safe deadlines in notification headers without private payload data. Uncertain handoffs are not automatically resent; external runtime acceptance, deadline checks, and deduplication remain necessary. No exactly-once external execution guarantee is added.

  Add read-only full card-issuance history with BINARY full-tuple keyset pages, default limit 100 and maximum 1000; reconciliation starts cursorless because this is not a durable tail, and latest-card listing remains unchanged.

  Preserve literal own JSON payload keys when validating stored card-history and restored-card envelopes. Preserve completed restore failures during caller-abort races without removing identical-replay readback recovery.

  Add `tinycloud feed import --space <full-uri> --file <prepared.json>` for structurally validated FORMAT1 data and immutable scoped owner-only archives, using canonical SDK restore without legacy projection. Regenerate the CLI reference and MCP coverage metadata.

  Reject the reserved wildcard runtime recipient during import preflight, before publishing an immutable archive or creating agent schemas.

  Details: TC-2209
  - @tinycloud/node-sdk@3.8.0-beta.22
  - @tinycloud/operations@0.7.7-beta.21

## 0.8.3-beta.24

### Patch Changes

- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
  - @tinycloud/node-sdk@3.8.0-beta.21
  - @tinycloud/operations@0.7.7-beta.20

## 0.8.3-beta.23

### Patch Changes

- 73b4604: The `tinycloud-cli` skill, the MCP skill and both READMEs now describe one agent setup path: start at https://agents.tinycloud.xyz/onboarding, sign in with `tinycloud onboard`, and ask for more access with `tinycloud auth request ... --grant --paste`. Agent guides use Node.js 22.20 or later.

  Details: TC-2239

## 0.8.3-beta.22

### Patch Changes

- Updated dependencies [e424ba9]
  - @tinycloud/node-sdk@3.8.0-beta.20
  - @tinycloud/operations@0.7.7-beta.19

## 0.8.3-beta.21

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.19
- @tinycloud/operations@0.7.7-beta.18

## 0.8.3-beta.20

### Patch Changes

- 3daddbb: Add the shared SQLite Home feed protocol and CLI commands for owner-provisioned agent connections, card publishing, durable responses, acknowledgements, outcomes, and external runtime handoff. Hook readiness and logical database notifications drive response reconciliation. Feed watch uses a durable local SQLite handoff ledger with explicit saved, delivered, and handling states, and supports Bun or Node.js 22.13+.

  Support versioned private response payloads saved atomically with their headers and read explicitly through the existing response database authority. Default response notifications and durable handoff copies include only allowlisted headers and payload metadata.

  Add opt-in `redactErrors` to SQL query, execute, and batch calls so private response operations receive static errors with known codes and HTTP status before ordinary service-error delivery. Calls without the option retain their existing error details.

  Add explicit outbound feed messages without changing card decisions or owner-private state. Messages share immutable response identities, atomic private payloads, and notification-safe handoff. Exact-identity handling reads retain historical acknowledgement and outcome receipts after later answers or messages.

  Feed listeners cancel pending response queries on caller abort and stop cleanly for expected cancellation while preserving unrelated query failures.

  Refresh the generated MCP skill coverage for the Commander-owned feed commands; no MCP tools are added.

  Details: TC-2205
  - @tinycloud/node-sdk@3.8.0-beta.18
  - @tinycloud/operations@0.7.7-beta.17

## 0.8.3-beta.19

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.17
- @tinycloud/operations@0.7.7-beta.16

## 0.8.3-beta.18

### Patch Changes

- Updated dependencies [812a818]
- Updated dependencies [812a818]
  - @tinycloud/node-sdk@3.8.0-beta.16
  - @tinycloud/operations@0.7.7-beta.15

## 0.8.3-beta.17

### Patch Changes

- 5476661: Add service-authenticated native grant intake and owner-isolated hosted MCP calls using verified connector delegations.

  Details: TC-2196

## 0.8.3-beta.16

### Patch Changes

- 7e692f6: Add the hosted MCP landing, truthful authentication and readiness metadata, and protected-resource discovery alias without changing authentication on `/mcp`.

  Details: TC-1362

## 0.8.3-beta.15

### Patch Changes

- Updated dependencies [f167805]
  - @tinycloud/node-sdk@3.8.0-beta.15
  - @tinycloud/operations@0.7.7-beta.14

## 0.8.3-beta.14

### Patch Changes

- Updated dependencies [e740a6d]
  - @tinycloud/node-sdk@3.8.0-beta.14
  - @tinycloud/operations@0.7.7-beta.13

## 0.8.3-beta.13

### Patch Changes

- Updated dependencies [32ed899]
  - @tinycloud/node-sdk@3.8.0-beta.13
  - @tinycloud/operations@0.7.7-beta.12

## 0.8.3-beta.12

### Patch Changes

- Updated dependencies [5d9d314]
  - @tinycloud/node-sdk@3.8.0-beta.11
  - @tinycloud/operations@0.7.7-beta.11

## 0.8.3-beta.11

### Patch Changes

- Updated dependencies [20a872e]
  - @tinycloud/node-sdk@3.8.0-beta.10
  - @tinycloud/operations@0.7.7-beta.10

## 0.8.3-beta.10

### Patch Changes

- Updated dependencies [92e4bd0]
  - @tinycloud/node-sdk@3.8.0-beta.9
  - @tinycloud/operations@0.7.7-beta.9

## 0.8.3-beta.9

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.7
- @tinycloud/operations@0.7.7-beta.8

## 0.8.3-beta.8

### Patch Changes

- 255772f: The hosted MCP server checks each access token's status with OpenKey's resource-server token introspection endpoint before serving a call. Only a 200 answer with `active: true` is active, and only when its `sub` and `client_id` equal the verified token's and its `aud` is a non-empty subset of the token's audiences that includes the server's resource URL; an active answer is reused for 30 seconds. An inactive token is answered with 401 `invalid_token`, and that answer is kept for the token. When OpenKey cannot be reached or answers otherwise, a call is served only when OpenKey itself answered that same token active to this server, and only until the token expires; every other call is answered with 500 `server_error`. A 401 from the endpoint is logged once and refused. The server needs `TC_MCP_INTROSPECTION_URL`, `TC_MCP_INTROSPECTION_CLIENT_ID` and `TC_MCP_INTROSPECTION_CLIENT_SECRET` (and optionally `TC_MCP_INTROSPECTION_AUTH_METHOD=basic|post`) and does not start without them. The README lists where an owner manages the hosted MCP's delegation.

  Details: TC-1627

## 0.8.3-beta.7

### Patch Changes

- Updated dependencies [479205d]
  - @tinycloud/node-sdk@3.8.0-beta.6
  - @tinycloud/operations@0.7.7-beta.7

## 0.8.3-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.5
- @tinycloud/operations@0.7.7-beta.6

## 0.8.3-beta.5

### Patch Changes

- Updated dependencies [c541786]
  - @tinycloud/node-sdk@3.8.0-beta.4
  - @tinycloud/operations@0.7.7-beta.5

## 0.8.3-beta.4

### Patch Changes

- 1fc87b6: Fix personal-app MCP guidance and generated write schemas for server-owned `by` metadata. Write examples omit `by`, and edit/move instructions tell clients to remove it from read-back values before submitting them. Advertised put/move schemas now reject top-level `by` before invocation, matching the existing runtime restriction. CLI records, nested data fields and stored/read-back attribution remain unchanged.
- Updated dependencies [1fc87b6]
  - @tinycloud/operations@0.7.7-beta.4

## 0.8.3-beta.3

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.3
- @tinycloud/operations@0.7.7-beta.3

## 0.8.3-beta.2

### Patch Changes

- Updated dependencies [4a19c47]
  - @tinycloud/node-sdk@3.8.0-beta.2
  - @tinycloud/operations@0.7.7-beta.2

## 0.8.3-beta.1

### Patch Changes

- Updated dependencies [2789240]
  - @tinycloud/node-sdk@3.8.0-beta.1
  - @tinycloud/operations@0.7.7-beta.1

## 0.8.3-beta.0

### Patch Changes

- Updated dependencies [15080ed]
  - @tinycloud/node-sdk@3.8.0-beta.0
  - @tinycloud/operations@0.7.7-beta.0

## 0.8.2

### Patch Changes

- Updated dependencies [c142537]
- Updated dependencies [279c8e9]
- Updated dependencies [71fa087]
- Updated dependencies [147bb78]
  - @tinycloud/node-sdk@3.7.0
  - @tinycloud/operations@0.7.6

## 0.8.2-beta.4

### Patch Changes

- Updated dependencies [c142537]
  - @tinycloud/node-sdk@3.7.0-beta.4
  - @tinycloud/operations@0.7.6-beta.4

## 0.8.2-beta.3

### Patch Changes

- Updated dependencies [279c8e9]
  - @tinycloud/node-sdk@3.7.0-beta.3
  - @tinycloud/operations@0.7.6-beta.3

## 0.8.2-beta.2

### Patch Changes

- Updated dependencies [147bb78]
  - @tinycloud/node-sdk@3.7.0-beta.2
  - @tinycloud/operations@0.7.6-beta.2

## 0.8.2-beta.1

### Patch Changes

- Updated dependencies [71fa087]
  - @tinycloud/node-sdk@3.7.0-beta.1
  - @tinycloud/operations@0.7.6-beta.1

## 0.8.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.6.2-beta.0
- @tinycloud/operations@0.7.6-beta.0

## 0.8.1

### Patch Changes

- Updated dependencies [271155a]
- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1
  - @tinycloud/operations@0.7.5

## 0.8.1-beta.1

### Patch Changes

- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1-beta.1
  - @tinycloud/operations@0.7.5-beta.1

## 0.8.1-beta.0

### Patch Changes

- Updated dependencies [271155a]
  - @tinycloud/node-sdk@3.6.1-beta.0
  - @tinycloud/operations@0.7.5-beta.0

## 0.8.0

### Minor Changes

- e18946e: Add the separate `/chatgpt/mcp` public personal-record endpoint with exactly connect, context, read, write and query tools. Public OAuth audiences, tenant state, approvals and recovery suggestions are isolated from the existing broad `/mcp` service; excluded tools cannot be invoked by name. Preserve local/private integrations and return an inert browser recovery page for invalid approval links.

  Correct context/query mutation annotations and operation effects, ask for an IANA timezone rather than location, and preserve the hosted 100,000-character context and derived-query output limit without truncating canonical write outcomes. Add reproducible MCP-only plugin packaging and explicit reviewer/publication gates.

  Advertise equivalent JSON Schema 2020-12 tool inputs and results on stdio and both hosted surfaces so the official v2 client works with its default validator. Preserve the shared Draft-07 operations catalog for non-MCP consumers; reject unsupported dialect-specific forms rather than silently changing their validation.

  Deploy the matching OpenKey API audience and exact web callback registrations before candidate acceptance. The package is not a published plugin: actual ChatGPT web/mobile tests, independent reviewer access, approved policies, recording and portal review remain required. Default-branch integration and deployment require explicit owner approval.

### Patch Changes

- 00e1d5a: `tinycloud_connect` reports `connected: true` only after the node confirms the account session. When the node cannot confirm it (timeout, unreachable, or an unexpected response), the tool reports `connected: false` with no approval URL instead of a connected state.

  Details: TC-1627

- Updated dependencies [e18946e]
- Updated dependencies [e600a1a]
- Updated dependencies [0c09d7b]
- Updated dependencies [82cbd43]
- Updated dependencies [1f831e3]
- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
- Updated dependencies [e32bc41]
- Updated dependencies [c0acb86]
  - @tinycloud/operations@0.7.4
  - @tinycloud/node-sdk@3.6.0

## 0.8.0-beta.9

### Patch Changes

- Updated dependencies [1f831e3]
  - @tinycloud/node-sdk@3.6.0-beta.8
  - @tinycloud/operations@0.7.4-beta.8

## 0.8.0-beta.8

### Patch Changes

- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
  - @tinycloud/node-sdk@3.6.0-beta.7
  - @tinycloud/operations@0.7.4-beta.7

## 0.8.0-beta.7

### Patch Changes

- 00e1d5a: `tinycloud_connect` reports `connected: true` only after the node confirms the account session. When the node cannot confirm it (timeout, unreachable, or an unexpected response), the tool reports `connected: false` with no approval URL instead of a connected state.

  Details: TC-1627

## 0.8.0-beta.6

### Patch Changes

- Updated dependencies [e600a1a]
  - @tinycloud/node-sdk@3.6.0-beta.6
  - @tinycloud/operations@0.7.4-beta.6

## 0.8.0-beta.5

### Patch Changes

- Updated dependencies [c0acb86]
  - @tinycloud/node-sdk@3.6.0-beta.5
  - @tinycloud/operations@0.7.4-beta.5

## 0.8.0-beta.4

### Patch Changes

- Updated dependencies [e32bc41]
  - @tinycloud/node-sdk@3.6.0-beta.4
  - @tinycloud/operations@0.7.4-beta.4

## 0.8.0-beta.3

### Patch Changes

- Updated dependencies [82cbd43]
  - @tinycloud/operations@0.7.4-beta.3
  - @tinycloud/node-sdk@3.6.0-beta.3

## 0.8.0-beta.2

### Minor Changes

- e18946e: Add the separate `/chatgpt/mcp` public personal-record endpoint with exactly connect, context, read, write and query tools. Public OAuth audiences, tenant state, approvals and recovery suggestions are isolated from the existing broad `/mcp` service; excluded tools cannot be invoked by name. Preserve local/private integrations and return an inert browser recovery page for invalid approval links.

  Correct context/query mutation annotations and operation effects, ask for an IANA timezone rather than location, and preserve the hosted 100,000-character context and derived-query output limit without truncating canonical write outcomes. Add reproducible MCP-only plugin packaging and explicit reviewer/publication gates.

  Advertise equivalent JSON Schema 2020-12 tool inputs and results on stdio and both hosted surfaces so the official v2 client works with its default validator. Preserve the shared Draft-07 operations catalog for non-MCP consumers; reject unsupported dialect-specific forms rather than silently changing their validation.

  Deploy the matching OpenKey API audience and exact web callback registrations before candidate acceptance. The package is not a published plugin: actual ChatGPT web/mobile tests, independent reviewer access, approved policies, recording and portal review remain required. Default-branch integration and deployment require explicit owner approval.

### Patch Changes

- Updated dependencies [e18946e]
  - @tinycloud/operations@0.7.4-beta.2

## 0.7.4-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.6.0-beta.2
- @tinycloud/operations@0.7.4-beta.1

## 0.7.4-beta.0

### Patch Changes

- Updated dependencies [0c09d7b]
  - @tinycloud/node-sdk@3.6.0-beta.0
  - @tinycloud/operations@0.7.4-beta.0

## 0.7.3

### Patch Changes

- Updated dependencies [d60f81d]
- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0
  - @tinycloud/operations@0.7.3

## 0.7.3-beta.1

### Patch Changes

- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0-beta.1
  - @tinycloud/operations@0.7.3-beta.1

## 0.7.3-beta.0

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/node-sdk@3.5.0-beta.0
  - @tinycloud/operations@0.7.3-beta.0

## 0.7.2

### Patch Changes

- @tinycloud/node-sdk@3.4.0
- @tinycloud/operations@0.7.2

## 0.7.2-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.3.2-beta.1
- @tinycloud/operations@0.7.2-beta.1

## 0.7.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.3.2-beta.0
- @tinycloud/operations@0.7.2-beta.0

## 0.7.1

### Patch Changes

- @tinycloud/node-sdk@3.3.1
- @tinycloud/operations@0.7.1

## 0.7.1-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.3.1-beta.0
- @tinycloud/operations@0.7.1-beta.0

## 0.7.0

### Minor Changes

- a553392: Agents can pick up the apps a user installed, from their `applications` space.
  - `tinycloud knowledge list` lists the apps that have a knowledge bundle (`<app_id>/knowledge/index.md`) with their concept files, merging the account application registry when the session can read it. `tinycloud knowledge read <app_id> [concept]` returns the index (with its links) or one concept with its frontmatter parsed. A grant that does not cover the request exits 5 and the hint lists the requests to make, with the real app id; a mistyped app id or concept exits 2 with the reason. Operations `tinycloud.knowledge.list@1` and `tinycloud.knowledge.read@1`; MCP tools `tinycloud_knowledge_list` and `tinycloud_knowledge_read` (local and hosted). Files and names come from the user's space, so they are marked untrusted in the tool result and escaped in terminal output (`--json` stays exact).
  - `tinycloud auth request --preset apps-agent` asks for **read-only** access: KV get and list, SQL read, on the `applications` space, up to 7 days. `--app <app_id>` (repeatable, up to 5) limits it to those apps' `<app_id>/` prefixes, which is the recommended ask. `--preset apps-agent --write --app <app_id>` is a separate opt-in for the named apps: KV put only in each app's `knowledge/` and `prefs/` folders (the folders the sample apps' manifests write to) plus SQL write, which adds, changes and deletes rows. Creating, changing and dropping tables also needs `tinycloud.sql/schema`, which the preset grants only on an app's catalog database (`xyz.tinycloud.sample.healthlog` gets `healthlog`, at the exact path `<app_id>/healthlog`). Everything else under `<app_id>/` stays read-only, so the app's code and its stored `<app_id>/app/manifest.json` and `<app_id>/app/install.json` cannot be changed through it (the root-level `<app_id>/manifest.json` and `<app_id>/install.json` are refused too) (TC-1620); it is refused without `--app`. Neither variant carries KV delete, SQL admin, schema on any other database, another service or space. The preset cannot be combined with `--cap`, `--permission`, `--manifest` or `--expiry`, and `--device` is refused because device approval cannot grant SQL.
  - `tinycloud auth grant` now resolves the request file once, the way the signer reads it (an entry with no `space` is in the owner's `applications` space; an empty space is refused; entries with the same service, space and path are merged), and prints, gates and signs that one list. Before signing it prints every permission in plain words (service, space, path, actions; delegation abilities as "can give other people or agents access on your behalf" and "can cancel access you gave"; unknown services and actions raw and marked unrecognised), once each, with the requested lifetime. The preset wording appears only when the permissions, the owner's own `applications` space and the 7-day lifetime all match. For a request that touches an `applications` space, anything the preset could never grant is marked `!`, listed first under "MORE than the apps-agent preset" and signed only after `--yes` or an interactive confirmation; without a terminal it exits 2 and signs nothing. A request with the `tinycloud.vault` shorthand, a service the signer cannot sign, or more than one space is refused with exit 2 before anything is printed or signed. The request's `sessionDid` and `requestedExpiry` are checked before anything is printed. Text from the request is escaped in the listing, the interactive prompt and every error message: on a terminal, `outputError` now escapes control characters, ANSI, bidi and zero-width characters (U+200B-200F, U+202A-202E, U+2066-2069, U+2028/2029, C1, U+FEFF) in every message and hint for every command. JSON output (stdout and the JSON error form on stderr, which a redirected `auth grant req.json > grant.json` still prints to a terminal) writes those characters as `\uXXXX` escapes: it parses to the same text. Refusal messages echo at most 5 items of 80 characters.
  - The `tc-cli` skill has a "Pick up a user's apps" section.
  - Fix: a delegation signed with an empty path (`tinycloud.kv:applications::get,list`, the whole service in a space) was rejected on import by the runtime validator, and `delegation revoke` could not bind its space. Both now accept it; other malformed resources are still refused. The validator now uses one pattern for both resource forms and drops an unreachable branch, so the web-sdk root bundle does not grow.

### Patch Changes

- 4dd842f: Update jose to 6.2.4.
- 6ad58de: Consolidated dependency update: bump `@modelcontextprotocol/{node,server,client}` to 2.0.0-beta.5, `zod-to-json-schema` to ^3.25.2, `@openkey/sdk` to 0.9.0 in the example apps, and refresh the tokio entry in Cargo.lock.
- 6793a14: A new sign-in after an account approval is withdrawn at the TinyCloud node offers fresh owner approval. Node refusals that identify a withdrawn per-request permission renew only the affected approval; other node errors leave stored approvals available.
- Updated dependencies [2aa917e]
- Updated dependencies [b6d0b9f]
- Updated dependencies [d2ad845]
- Updated dependencies [6ad58de]
- Updated dependencies [29440be]
- Updated dependencies [a553392]
- Updated dependencies [86815bd]
- Updated dependencies [e7f709d]
- Updated dependencies [94566db]
- Updated dependencies [38980b0]
- Updated dependencies [41e5fca]
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [f2cb165]
- Updated dependencies [87a137e]
- Updated dependencies [ef9653b]
- Updated dependencies [370a8e4]
- Updated dependencies [ef49c14]
- Updated dependencies [cce8b26]
- Updated dependencies [5373fa2]
- Updated dependencies [0c4c6b2]
- Updated dependencies [baca422]
- Updated dependencies [e99a127]
- Updated dependencies [f97d73d]
- Updated dependencies [18b6c9f]
- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0
  - @tinycloud/operations@0.7.0
  - @tinycloud/node-sdk-wasm@1.7.8

## 0.7.0-beta.39

### Patch Changes

- Updated dependencies [ef49c14]
  - @tinycloud/operations@0.7.0-beta.38
  - @tinycloud/node-sdk@3.3.0-beta.39

## 0.7.0-beta.38

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.38
- @tinycloud/operations@0.7.0-beta.37

## 0.7.0-beta.37

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.37
- @tinycloud/operations@0.7.0-beta.36

## 0.7.0-beta.36

### Patch Changes

- 6793a14: A new sign-in after an account approval is withdrawn at the TinyCloud node offers fresh owner approval. Node refusals that identify a withdrawn per-request permission renew only the affected approval; other node errors leave stored approvals available.
- Updated dependencies [5373fa2]
  - @tinycloud/operations@0.7.0-beta.35

## 0.7.0-beta.35

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.36
- @tinycloud/operations@0.7.0-beta.34

## 0.7.0-beta.34

### Patch Changes

- Updated dependencies [f2cb165]
  - @tinycloud/operations@0.7.0-beta.33

## 0.7.0-beta.33

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.35
- @tinycloud/operations@0.7.0-beta.32

## 0.7.0-beta.32

### Minor Changes

- a553392: Agents can pick up the apps a user installed, from their `applications` space.
  - `tinycloud knowledge list` lists the apps that have a knowledge bundle (`<app_id>/knowledge/index.md`) with their concept files, merging the account application registry when the session can read it. `tinycloud knowledge read <app_id> [concept]` returns the index (with its links) or one concept with its frontmatter parsed. A grant that does not cover the request exits 5 and the hint lists the requests to make, with the real app id; a mistyped app id or concept exits 2 with the reason. Operations `tinycloud.knowledge.list@1` and `tinycloud.knowledge.read@1`; MCP tools `tinycloud_knowledge_list` and `tinycloud_knowledge_read` (local and hosted). Files and names come from the user's space, so they are marked untrusted in the tool result and escaped in terminal output (`--json` stays exact).
  - `tinycloud auth request --preset apps-agent` asks for **read-only** access: KV get and list, SQL read, on the `applications` space, up to 7 days. `--app <app_id>` (repeatable, up to 5) limits it to those apps' `<app_id>/` prefixes, which is the recommended ask. Don't request `--write` during the tiny-apps beta. It currently also allows changes to the app's own code and manifest; the narrowed write ships in TC-1620. (The flag adds KV put and SQL write for the named apps and is refused without `--app`.) Because of how TinyCloud permissions work today, SQL write also lets the agent create, change or drop those apps' tables, and the scope text says so; TC-1581 (node-side: `sql/write` must not permit DDL) is the real cure. Neither variant carries KV delete, SQL admin or schema, another service or space. The preset cannot be combined with `--cap`, `--permission`, `--manifest` or `--expiry`, and `--device` is refused because device approval cannot grant SQL.
  - `tinycloud auth grant` now resolves the request file once, the way the signer reads it (an entry with no `space` is in the owner's `applications` space; an empty space is refused; entries with the same service, space and path are merged), and prints, gates and signs that one list. Before signing it prints every permission in plain words (service, space, path, actions; delegation abilities as "can give other people or agents access on your behalf" and "can cancel access you gave"; unknown services and actions raw and marked unrecognised), once each, with the requested lifetime. The preset wording appears only when the permissions, the owner's own `applications` space and the 7-day lifetime all match. For a request that touches an `applications` space, anything the preset could never grant is marked `!`, listed first under "MORE than the apps-agent preset" and signed only after `--yes` or an interactive confirmation; without a terminal it exits 2 and signs nothing. A request with the `tinycloud.vault` shorthand, a service the signer cannot sign, or more than one space is refused with exit 2 before anything is printed or signed. The request's `sessionDid` and `requestedExpiry` are checked before anything is printed. Text from the request is escaped in the listing, the interactive prompt and every error message: on a terminal, `outputError` now escapes control characters, ANSI, bidi and zero-width characters (U+200B-200F, U+202A-202E, U+2066-2069, U+2028/2029, C1, U+FEFF) in every message and hint for every command. JSON output (stdout and the JSON error form on stderr, which a redirected `auth grant req.json > grant.json` still prints to a terminal) writes those characters as `\uXXXX` escapes: it parses to the same text. Refusal messages echo at most 5 items of 80 characters.
  - The `tc-cli` skill has a "Pick up a user's apps" section.
  - Fix: a delegation signed with an empty path (`tinycloud.kv:applications::get,list`, the whole service in a space) was rejected on import by the runtime validator, and `delegation revoke` could not bind its space. Both now accept it; other malformed resources are still refused. The validator now uses one pattern for both resource forms and drops an unreachable branch, so the web-sdk root bundle does not grow.

### Patch Changes

- Updated dependencies [a553392]
  - @tinycloud/operations@0.7.0-beta.31
  - @tinycloud/node-sdk@3.3.0-beta.34

## 0.6.1-beta.31

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.33
- @tinycloud/operations@0.6.1-beta.30

## 0.6.1-beta.30

### Patch Changes

- 6ad58de: Consolidated dependency update: bump `@modelcontextprotocol/{node,server,client}` to 2.0.0-beta.5, `zod-to-json-schema` to ^3.25.2, `@openkey/sdk` to 0.9.0 in the example apps, and refresh the tokio entry in Cargo.lock.
- Updated dependencies [6ad58de]
  - @tinycloud/operations@0.6.1-beta.29
  - @tinycloud/node-sdk-wasm@1.7.8-beta.0
  - @tinycloud/node-sdk@3.3.0-beta.31

## 0.6.1-beta.29

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.30
- @tinycloud/operations@0.6.1-beta.28

## 0.6.1-beta.28

### Patch Changes

- Updated dependencies [e99a127]
  - @tinycloud/node-sdk@3.3.0-beta.29
  - @tinycloud/operations@0.6.1-beta.27

## 0.6.1-beta.27

### Patch Changes

- 4dd842f: Update jose to 6.2.4.

## 0.6.1-beta.26

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.28
- @tinycloud/operations@0.6.1-beta.26

## 0.6.1-beta.25

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.27
- @tinycloud/operations@0.6.1-beta.25

## 0.6.1-beta.24

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.26
- @tinycloud/operations@0.6.1-beta.24

## 0.6.1-beta.23

### Patch Changes

- Updated dependencies [87a137e]
  - @tinycloud/node-sdk@3.3.0-beta.25
  - @tinycloud/operations@0.6.1-beta.23

## 0.6.1-beta.22

### Patch Changes

- Updated dependencies [b6d0b9f]
  - @tinycloud/node-sdk@3.3.0-beta.24
  - @tinycloud/operations@0.6.1-beta.22

## 0.6.1-beta.21

### Patch Changes

- Updated dependencies [d2ad845]
  - @tinycloud/node-sdk@3.3.0-beta.23
  - @tinycloud/operations@0.6.1-beta.21

## 0.6.1-beta.20

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.22
- @tinycloud/operations@0.6.1-beta.20

## 0.6.1-beta.19

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.21
- @tinycloud/operations@0.6.1-beta.19

## 0.6.1-beta.18

### Patch Changes

- Updated dependencies [cce8b26]
  - @tinycloud/node-sdk@3.3.0-beta.20
  - @tinycloud/operations@0.6.1-beta.18

## 0.6.1-beta.17

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.18
- @tinycloud/operations@0.6.1-beta.17

## 0.6.1-beta.16

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.17
- @tinycloud/operations@0.6.1-beta.16

## 0.6.1-beta.15

### Patch Changes

- Updated dependencies [18b6c9f]
  - @tinycloud/node-sdk@3.3.0-beta.16
  - @tinycloud/operations@0.6.1-beta.15

## 0.6.1-beta.14

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.15
- @tinycloud/operations@0.6.1-beta.14

## 0.6.1-beta.13

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.14
- @tinycloud/operations@0.6.1-beta.13

## 0.6.1-beta.12

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.13
- @tinycloud/operations@0.6.1-beta.12

## 0.6.1-beta.11

### Patch Changes

- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0-beta.11
  - @tinycloud/operations@0.6.1-beta.11

## 0.6.1-beta.10

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.10
- @tinycloud/operations@0.6.1-beta.10

## 0.6.1-beta.9

### Patch Changes

- Updated dependencies [ef9653b]
  - @tinycloud/node-sdk@3.3.0-beta.9
  - @tinycloud/operations@0.6.1-beta.9

## 0.6.1-beta.8

### Patch Changes

- Updated dependencies [f97d73d]
  - @tinycloud/node-sdk@3.3.0-beta.8
  - @tinycloud/operations@0.6.1-beta.8

## 0.6.1-beta.7

### Patch Changes

- Updated dependencies [29440be]
- Updated dependencies [86815bd]
- Updated dependencies [e7f709d]
- Updated dependencies [94566db]
- Updated dependencies [38980b0]
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [0c4c6b2]
  - @tinycloud/node-sdk@3.3.0-beta.7
  - @tinycloud/operations@0.6.1-beta.7

## 0.6.1-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.6
- @tinycloud/operations@0.6.1-beta.6

## 0.6.1-beta.5

### Patch Changes

- Updated dependencies [baca422]
  - @tinycloud/operations@0.6.1-beta.5
  - @tinycloud/node-sdk@3.2.6-beta.5

## 0.6.1-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.4
- @tinycloud/operations@0.6.1-beta.4

## 0.6.1-beta.3

### Patch Changes

- Updated dependencies [41e5fca]
  - @tinycloud/node-sdk@3.2.6-beta.3
  - @tinycloud/operations@0.6.1-beta.3

## 0.6.1-beta.2

### Patch Changes

- Updated dependencies [370a8e4]
  - @tinycloud/node-sdk@3.2.6-beta.2
  - @tinycloud/operations@0.6.1-beta.2

## 0.6.1-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.1
- @tinycloud/operations@0.6.1-beta.1

## 0.6.1-beta.0

### Patch Changes

- Updated dependencies [2aa917e]
  - @tinycloud/node-sdk@3.2.6-beta.0
  - @tinycloud/operations@0.6.1-beta.0

## 0.6.0

### Minor Changes

- 527c91b: Add hosted personal-record queries through the optional fast, searchable copy. Check stale markers and KV/copy counts, rebuild kinds in byte-bounded sequential chunks, and resume remaining kinds with COPY_PARTIAL. Sync completed record writes and move steps without hiding their outcomes; mark kinds stale when upkeep cannot finish. A quarantined database returns nonretryable copy_unavailable for node-team repair. Ship the full pinned tc-apps rules and final hosted-tool documentation.
- cfc9d1b: Add hosted personal-record context, batch reads and ordered conditional writes using the tc-apps catalog and CLI-compatible JSON bytes. Preserve ETags and partial move outcomes, enforce the default-space prefix, and generate guidance from a pinned published skill. Hosted results are readable in text-only MCP clients; secrets remain structured-only and large writes retain every outcome. Request 30-day grants with 15-minute approval links, recover expired sessions through OpenKey, and log only tool, outcome, duration and replayed-grant count.

### Patch Changes

- Updated dependencies [527c91b]
- Updated dependencies [cfc9d1b]
  - @tinycloud/operations@0.6.0
  - @tinycloud/node-sdk@3.2.5

## 0.6.0-beta.2

### Minor Changes

- 527c91b: Add hosted personal-record queries through the optional fast, searchable copy. Check stale markers and KV/copy counts, rebuild kinds in byte-bounded sequential chunks, and resume remaining kinds with COPY_PARTIAL. Sync completed record writes and move steps without hiding their outcomes; mark kinds stale when upkeep cannot finish. A quarantined database returns nonretryable copy_unavailable for node-team repair. Ship the full pinned tc-apps rules and final hosted-tool documentation.

### Patch Changes

- Updated dependencies [527c91b]
  - @tinycloud/operations@0.6.0-beta.2

## 0.6.0-beta.1

### Minor Changes

- cfc9d1b: Add hosted personal-record context, batch reads and ordered conditional writes using the tc-apps catalog and CLI-compatible JSON bytes. Preserve ETags and partial move outcomes, enforce the default-space prefix, and generate guidance from a pinned published skill. Hosted results are readable in text-only MCP clients; secrets remain structured-only and large writes retain every outcome. Request 30-day grants with 15-minute approval links, recover expired sessions through OpenKey, and log only tool, outcome, duration and replayed-grant count.

### Patch Changes

- Updated dependencies [cfc9d1b]
  - @tinycloud/operations@0.6.0-beta.1

## 0.5.5-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.5-beta.0
- @tinycloud/operations@0.5.5-beta.0

## 0.5.4

### Patch Changes

- b6038b1: Diagnostics only: the hosted MCP's `/connect/callback` now says which stage refused an approval. Nothing about what is accepted, refused or stored changes. A refusal is still `400`, and its body adds `error` (the stage: `restore_approval`, `siwe_runtime_delegation`, `auth_import`, `activation` or `unknown`) and `code` (for example `DELEGATION_REJECTED`, `AUTH_EXPIRED`, `CALLBACK_INCOMPLETE`, `SESSION_MISMATCH`, `UNKNOWN`), with an optional `reason` (a `RuntimeDelegationRejectedError` reason such as `activation_rejected` or `proof_invalid`; any other value is reported as `unknown`). The human-readable text moves to `message`.

  The server also writes one stderr line per refusal: `[tinycloud-mcp-http] connect callback rejected: stage=… code=…[ reason=…] detail=…`. `detail` names the check that failed before the approval is read: `state_missing`, `state_invalid`, `state_expired`, `state_not_pending`, `tenant_missing` or `body_invalid`, and `none` otherwise. It appears only in the log; every such refusal gets the same `{ error: "unknown", code: "UNKNOWN" }` body, so a caller cannot probe whether a state is valid. `tenant_missing` includes a validly signed state whose whole tenant directory is gone, such as after a state-volume reset. `state_not_pending` is not proof of replay: retrying an expired link also produces it, because the first attempt deletes the expired pending approval.

  Neither the body nor the line includes callback input, delegations, tokens, session DIDs or node responses. The `403` `approval_owner_mismatch` response is unchanged.

  `tinycloud.auth.import` now puts the activation rejection reason in `DELEGATION_REJECTED` error details as `details.reason`, for example `activation_rejected` when the node's `/delegate` refuses the delegation. Only `RuntimeDelegationRejectedError` reasons cross the result boundary.

- 78c48a1: Hosted MCP tenants created before `TC_HOST` moved to `https://tee.node.tinycloud.xyz` no longer refuse every authority approval with `400 stage=auth_import code=DELEGATION_HOST_MISMATCH`. Those tenants kept `https://node.tinycloud.xyz` as the host in their stored profile. The runtime already used `TC_HOST`, but `tinycloud.auth.import` compares the stored host with it. The hosted MCP now moves a tenant whose stored host is that retired default to the configured node host the next time it loads the tenant (on `tinycloud_connect` or when it creates an approval link). It writes the profile atomically and logs one line: `[tinycloud-mcp-http] tenant node host migrated: from=https://node.tinycloud.xyz to=<TC_HOST origin>`. A tenant stored with any other host is left alone and still gets `DELEGATION_HOST_MISMATCH`.
- 016b878: Release the retired-node-host tenant migration in a new beta (the earlier 0.5.4-beta.1 build predates it).
- Updated dependencies [b6038b1]
- Updated dependencies [079afb6]
  - @tinycloud/operations@0.5.4
  - @tinycloud/node-sdk@3.2.4

## 0.5.4-beta.3

### Patch Changes

- Updated dependencies [079afb6]
  - @tinycloud/operations@0.5.4-beta.2

## 0.5.4-beta.2

### Patch Changes

- 016b878: Release the retired-node-host tenant migration in a new beta (the earlier 0.5.4-beta.1 build predates it).

## 0.5.4-beta.1

### Patch Changes

- b6038b1: Diagnostics only: the hosted MCP's `/connect/callback` now says which stage refused an approval. Nothing about what is accepted, refused or stored changes. A refusal is still `400`, and its body adds `error` (the stage: `restore_approval`, `siwe_runtime_delegation`, `auth_import`, `activation` or `unknown`) and `code` (for example `DELEGATION_REJECTED`, `AUTH_EXPIRED`, `CALLBACK_INCOMPLETE`, `SESSION_MISMATCH`, `UNKNOWN`), with an optional `reason` (a `RuntimeDelegationRejectedError` reason such as `activation_rejected` or `proof_invalid`; any other value is reported as `unknown`). The human-readable text moves to `message`.

  The server also writes one stderr line per refusal: `[tinycloud-mcp-http] connect callback rejected: stage=… code=…[ reason=…] detail=…`. `detail` names the check that failed before the approval is read: `state_missing`, `state_invalid`, `state_expired`, `state_not_pending`, `tenant_missing` or `body_invalid`, and `none` otherwise. It appears only in the log; every such refusal gets the same `{ error: "unknown", code: "UNKNOWN" }` body, so a caller cannot probe whether a state is valid. `tenant_missing` includes a validly signed state whose whole tenant directory is gone, such as after a state-volume reset. `state_not_pending` is not proof of replay: retrying an expired link also produces it, because the first attempt deletes the expired pending approval.

  Neither the body nor the line includes callback input, delegations, tokens, session DIDs or node responses. The `403` `approval_owner_mismatch` response is unchanged.

  `tinycloud.auth.import` now puts the activation rejection reason in `DELEGATION_REJECTED` error details as `details.reason`, for example `activation_rejected` when the node's `/delegate` refuses the delegation. Only `RuntimeDelegationRejectedError` reasons cross the result boundary.

- 78c48a1: Hosted MCP tenants created before `TC_HOST` moved to `https://tee.node.tinycloud.xyz` no longer refuse every authority approval with `400 stage=auth_import code=DELEGATION_HOST_MISMATCH`. Those tenants kept `https://node.tinycloud.xyz` as the host in their stored profile. The runtime already used `TC_HOST`, but `tinycloud.auth.import` compares the stored host with it. The hosted MCP now moves a tenant whose stored host is that retired default to the configured node host the next time it loads the tenant (on `tinycloud_connect` or when it creates an approval link). It writes the profile atomically and logs one line: `[tinycloud-mcp-http] tenant node host migrated: from=https://node.tinycloud.xyz to=<TC_HOST origin>`. A tenant stored with any other host is left alone and still gets `DELEGATION_HOST_MISMATCH`.
- Updated dependencies [b6038b1]
  - @tinycloud/operations@0.5.4-beta.1

## 0.5.4-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.4-beta.0
- @tinycloud/operations@0.5.4-beta.0

## 0.5.3

### Patch Changes

- Updated dependencies [c13720c]
- Updated dependencies [021330d]
  - @tinycloud/node-sdk@3.2.3
  - @tinycloud/operations@0.5.3

## 0.5.3-beta.1

### Patch Changes

- Updated dependencies [c13720c]
  - @tinycloud/node-sdk@3.2.3-beta.0
  - @tinycloud/operations@0.5.3-beta.1

## 0.5.3-beta.0

### Patch Changes

- Updated dependencies [021330d]
  - @tinycloud/operations@0.5.3-beta.0

## 0.5.2

### Patch Changes

- Updated dependencies [0e8ee33]
  - @tinycloud/operations@0.5.2
  - @tinycloud/node-sdk@3.2.2

## 0.5.2-beta.1

### Patch Changes

- Updated dependencies [0e8ee33]
  - @tinycloud/operations@0.5.2-beta.1

## 0.5.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.2-beta.0
- @tinycloud/operations@0.5.2-beta.0

## 0.5.1

### Patch Changes

- Updated dependencies [10359c5]
- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1
  - @tinycloud/operations@0.5.1

## 0.5.1-beta.1

### Patch Changes

- Updated dependencies [10359c5]
  - @tinycloud/node-sdk@3.2.1-beta.1
  - @tinycloud/operations@0.5.1-beta.1

## 0.5.1-beta.0

### Patch Changes

- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1-beta.0
  - @tinycloud/operations@0.5.1-beta.0

## 0.5.0

### Minor Changes

- 4f851e6: Add `tinycloud_secrets_status` (`tinycloud.secrets.status@1`) for local/stdio MCP only; the hosted server does not register it. It is read-only (`readOnlyHint`, `idempotentHint`, `openWorldHint`) and never signs in: it uses the profile's stored session and reports each named secret as `ready`, `pending`, or `consent_required` without saving a permission request.

  Missing-secret `setup` is now the canonical Secret Manager `/request` link (`{url, names, scope?, owner, action: "add_secret"}`) instead of the old setup link. A `complete_migration` recovery in `error.details.recovery` now carries `tool: "tinycloud_auth_capabilities"`, taken from the binding table.

  Tool bindings gain an optional `surfaces` field (`"local"` / `"hosted"`, default both), and `McpStartupSelection` gains a required `surface`; `registerTinyCloudTools` skips bindings not on that surface. Generated `mcp-facts.json` lists each tool's surfaces.

  **Breaks:** direct callers of `registerTinyCloudTools` must pass `surface`; clients that parsed the old setup link shape; the local server now lists 17 tools.

### Patch Changes

- 33efc8c: The hosted MCP connect flow now completes. `tinycloud_connect` accepts a correctly signed OpenKey bootstrap: its account access is checked with the SDK subset check, which considers every signed action together instead of requiring one grant to carry them all. An approved operation delegation is imported as a full `tinycloud.auth.delegation` v1 artifact, and OpenKey's signed-login (CACAO) delegation is verified from its SIWE and accepted, so the retried tool call uses it.

  Hosted mode no longer exposes `tinycloud_auth_import`: delegations reach a hosted tenant only through the OpenKey approval callback, which binds them to the requesting account and the stored request. Approval callbacks must carry the SIWE, signature, address and chain ID. Access tokens are refused unless every owner DID claim is exactly `did:pkh:eip155:<chain>:0x<40 hex>`; owner DIDs are canonicalised before they are compared or shown.

- 9836159: A restarted `tinycloud-mcp-http` container (PID 1, same host boot, state volume kept) recovers the profile turn and `.lock` its crashed predecessor held (`.lock` once 30 s old) instead of waiting forever; a live MCP sharing the volume from another container is still waited for. After a host or VM reboot, a volume moved to another machine, a predecessor from an older release, or a container whose seccomp profile fails UNIX-socket connects, the wait remains: with no MCP or `tc` process using the profile, remove `$TC_MCP_STATE_DIR/tenants/<tenant>/.tinycloud/profile-locks/agent` and `$TC_MCP_STATE_DIR/tenants/<tenant>/.tinycloud/profiles/agent/.lock`.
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

- Updated dependencies [33efc8c]
- Updated dependencies [33efc8c]
- Updated dependencies [26f86bd]
- Updated dependencies [9836159]
- Updated dependencies [ad4a11f]
- Updated dependencies [6a7fa64]
- Updated dependencies [4756923]
- Updated dependencies [4f851e6]
- Updated dependencies [4f851e6]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [47eb547]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0
  - @tinycloud/operations@0.5.0

## 0.5.0-beta.10

### Patch Changes

- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0-beta.9
  - @tinycloud/operations@0.5.0-beta.10

## 0.5.0-beta.9

### Patch Changes

- Updated dependencies [4756923]
  - @tinycloud/node-sdk@3.2.0-beta.8
  - @tinycloud/operations@0.5.0-beta.9

## 0.5.0-beta.8

### Patch Changes

- Updated dependencies [26f86bd]
  - @tinycloud/node-sdk@3.2.0-beta.7
  - @tinycloud/operations@0.5.0-beta.8

## 0.5.0-beta.7

### Patch Changes

- 33efc8c: The hosted MCP connect flow now completes. `tinycloud_connect` accepts a correctly signed OpenKey bootstrap: its account access is checked with the SDK subset check, which considers every signed action together instead of requiring one grant to carry them all. An approved operation delegation is imported as a full `tinycloud.auth.delegation` v1 artifact, and OpenKey's signed-login (CACAO) delegation is verified from its SIWE and accepted, so the retried tool call uses it.

  Hosted mode no longer exposes `tinycloud_auth_import`: delegations reach a hosted tenant only through the OpenKey approval callback, which binds them to the requesting account and the stored request. Approval callbacks must carry the SIWE, signature, address and chain ID. Access tokens are refused unless every owner DID claim is exactly `did:pkh:eip155:<chain>:0x<40 hex>`; owner DIDs are canonicalised before they are compared or shown.

- Updated dependencies [33efc8c]
- Updated dependencies [33efc8c]
  - @tinycloud/node-sdk@3.2.0-beta.6
  - @tinycloud/operations@0.5.0-beta.7

## 0.5.0-beta.6

### Patch Changes

- 9836159: A restarted `tinycloud-mcp-http` container (PID 1, same host boot, state volume kept) recovers the profile turn and `.lock` its crashed predecessor held (`.lock` once 30 s old) instead of waiting forever; a live MCP sharing the volume from another container is still waited for. After a host or VM reboot, a volume moved to another machine, a predecessor from an older release, or a container whose seccomp profile fails UNIX-socket connects, the wait remains: with no MCP or `tc` process using the profile, remove `$TC_MCP_STATE_DIR/tenants/<tenant>/.tinycloud/profile-locks/agent` and `$TC_MCP_STATE_DIR/tenants/<tenant>/.tinycloud/profiles/agent/.lock`.
- Updated dependencies [9836159]
  - @tinycloud/operations@0.5.0-beta.6

## 0.5.0-beta.5

### Patch Changes

- Updated dependencies [47eb547]
  - @tinycloud/node-sdk@3.2.0-beta.5
  - @tinycloud/operations@0.5.0-beta.5

## 0.5.0-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.2.0-beta.4
- @tinycloud/operations@0.5.0-beta.4

## 0.5.0-beta.3

### Patch Changes

- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
  - @tinycloud/node-sdk@3.2.0-beta.3
  - @tinycloud/operations@0.5.0-beta.3

## 0.5.0-beta.2

### Minor Changes

- 4f851e6: Add `tinycloud_secrets_status` (`tinycloud.secrets.status@1`) for local/stdio MCP only; the hosted server does not register it. It is read-only (`readOnlyHint`, `idempotentHint`, `openWorldHint`) and never signs in: it uses the profile's stored session and reports each named secret as `ready`, `pending`, or `consent_required` without saving a permission request.

  Missing-secret `setup` is now the canonical Secret Manager `/request` link (`{url, names, scope?, owner, action: "add_secret"}`) instead of the old setup link. A `complete_migration` recovery in `error.details.recovery` now carries `tool: "tinycloud_auth_capabilities"`, taken from the binding table.

  Tool bindings gain an optional `surfaces` field (`"local"` / `"hosted"`, default both), and `McpStartupSelection` gains a required `surface`; `registerTinyCloudTools` skips bindings not on that surface. Generated `mcp-facts.json` lists each tool's surfaces.

  **Breaks:** direct callers of `registerTinyCloudTools` must pass `surface`; clients that parsed the old setup link shape; the local server now lists 17 tools.

### Patch Changes

- Updated dependencies [4f851e6]
- Updated dependencies [4f851e6]
  - @tinycloud/operations@0.5.0-beta.2
  - @tinycloud/node-sdk@3.2.0-beta.2

## 0.4.1-beta.1

### Patch Changes

- Updated dependencies [6a7fa64]
  - @tinycloud/node-sdk@3.2.0-beta.1
  - @tinycloud/operations@0.5.0-beta.1

## 0.4.1-beta.0

### Patch Changes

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

- Updated dependencies [ad4a11f]
  - @tinycloud/operations@0.5.0-beta.0
  - @tinycloud/node-sdk@3.2.0-beta.0

## 0.4.0

### Minor Changes

- e2ec154: TC-625: Every command and tool reports full TinyCloud storage the same way.
  - CLI: a write refused because storage is full (`STORAGE_QUOTA_EXCEEDED`) or too small for the write (`STORAGE_LIMIT_REACHED`) exits with the new code 10 (`ExitCode.STORAGE_FULL`) from every command, including `kv`, `sql`, `duckdb`, `vars`, `vault`, `secrets`, `account` and `share`. It prints one message, `TinyCloud storage is full; nothing was written.`, with a hint that gives the account totals when the SDK reports them (`371.7 MiB used of 100 MiB (free plan)`), says reading still works, and links to https://account.tinycloud.xyz/billing. It never shows the per-space limit or the switch-hosts network hint. `tc sql copy` that fills storage part-way keeps its progress instead (`Insert into "notes" failed after 2 row(s): TinyCloud storage is full.`). The node's storage text is read only from an uncoded 402 or 413 response; an error with another code, such as a local `ENOENT`, keeps its own mapping. Behaviour change: `tc kv put` exited 1 and `tc share` exited 4 for a full space; both now exit 10. `tc share` keeps 8 for `UNSAFE_FILENAME`/`OUTPUT_EXISTS` and 9 for notify partial failure. `tc share` reports a write larger than the remaining storage as `STORAGE_LIMIT_REACHED` instead of `UPLOAD_FAILED`.
  - Operations and MCP: a new `STORAGE_QUOTA_EXCEEDED` operation error code with `retryable: false`. The message says nothing was written, reading still works and the owner must free up space or upgrade; `details.account` carries the account totals when known. Behaviour change: a KV write on full storage was a retryable `NODE_ERROR`, and a SQL write was `SQL_EXECUTION_FAILED` with an unknown outcome.
  - VFS: a write on full storage fails with `ENOSPC` instead of `EIO`.

- 045c2d3: Classify KV and SQL HTTP authorization refusals in operation and MCP structured results. A plain 401 is nonretryable `AUTH_REQUIRED`; 403 or a 401 naming a validated missing capability is nonretryable `PERMISSION_DENIED`, so an agent does not retry signing in when a capability grant is needed. Keep 5xx node failures retryable except uncertain SQL writes, and never expose node response text or transport metadata in canonical results.

### Patch Changes

- b7fd979: The README describes how imported delegations are bound to their requests, how delegations stored by earlier releases are migrated once, and what a record without a binding does.
- Updated dependencies [02b6773]
- Updated dependencies [37123c3]
- Updated dependencies [f25aa05]
- Updated dependencies [0652195]
- Updated dependencies [b7fd979]
- Updated dependencies [b7fd979]
- Updated dependencies [dca972f]
- Updated dependencies [dca972f]
- Updated dependencies [a074fa5]
- Updated dependencies [e2ec154]
- Updated dependencies [7edc599]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [c923361]
- Updated dependencies [698654e]
- Updated dependencies [2c703fc]
- Updated dependencies [1f44a61]
  - @tinycloud/node-sdk@3.1.0
  - @tinycloud/operations@0.4.0
  - @tinycloud/node-sdk-wasm@1.7.7

## 0.4.0-beta.19

### Patch Changes

- Updated dependencies [1f44a61]
  - @tinycloud/node-sdk@3.1.0-beta.15
  - @tinycloud/operations@0.4.0-beta.19

## 0.4.0-beta.18

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.14
- @tinycloud/operations@0.4.0-beta.18

## 0.4.0-beta.17

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.13
- @tinycloud/operations@0.4.0-beta.17

## 0.4.0-beta.16

### Patch Changes

- Updated dependencies [2c703fc]
  - @tinycloud/node-sdk@3.1.0-beta.12
  - @tinycloud/operations@0.4.0-beta.16

## 0.4.0-beta.15

### Patch Changes

- Updated dependencies [02b6773]
  - @tinycloud/node-sdk@3.1.0-beta.11
  - @tinycloud/operations@0.4.0-beta.15

## 0.4.0-beta.14

### Patch Changes

- Updated dependencies [37123c3]
  - @tinycloud/operations@0.4.0-beta.14
  - @tinycloud/node-sdk@3.1.0-beta.10

## 0.4.0-beta.13

### Patch Changes

- Updated dependencies [698654e]
  - @tinycloud/node-sdk@3.1.0-beta.9
  - @tinycloud/operations@0.4.0-beta.13

## 0.4.0-beta.12

### Patch Changes

- Updated dependencies [dca972f]
- Updated dependencies [dca972f]
  - @tinycloud/node-sdk@3.1.0-beta.8
  - @tinycloud/operations@0.4.0-beta.12
  - @tinycloud/node-sdk-wasm@1.7.7-beta.0

## 0.4.0-beta.11

### Minor Changes

- e2ec154: TC-625: Every command and tool reports full TinyCloud storage the same way.
  - CLI: a write refused because storage is full (`STORAGE_QUOTA_EXCEEDED`) or too small for the write (`STORAGE_LIMIT_REACHED`) exits with the new code 10 (`ExitCode.STORAGE_FULL`) from every command, including `kv`, `sql`, `duckdb`, `vars`, `vault`, `secrets`, `account` and `share`. It prints one message, `TinyCloud storage is full; nothing was written.`, with a hint that gives the account totals when the SDK reports them (`371.7 MiB used of 100 MiB (free plan)`), says reading still works, and links to https://account.tinycloud.xyz/billing. It never shows the per-space limit or the switch-hosts network hint. `tc sql copy` that fills storage part-way keeps its progress instead (`Insert into "notes" failed after 2 row(s): TinyCloud storage is full.`). The node's storage text is read only from an uncoded 402 or 413 response; an error with another code, such as a local `ENOENT`, keeps its own mapping. Behaviour change: `tc kv put` exited 1 and `tc share` exited 4 for a full space; both now exit 10. `tc share` keeps 8 for `UNSAFE_FILENAME`/`OUTPUT_EXISTS` and 9 for notify partial failure. `tc share` reports a write larger than the remaining storage as `STORAGE_LIMIT_REACHED` instead of `UPLOAD_FAILED`.
  - Operations and MCP: a new `STORAGE_QUOTA_EXCEEDED` operation error code with `retryable: false`. The message says nothing was written, reading still works and the owner must free up space or upgrade; `details.account` carries the account totals when known. Behaviour change: a KV write on full storage was a retryable `NODE_ERROR`, and a SQL write was `SQL_EXECUTION_FAILED` with an unknown outcome.
  - VFS: a write on full storage fails with `ENOSPC` instead of `EIO`.

### Patch Changes

- Updated dependencies [e2ec154]
  - @tinycloud/operations@0.4.0-beta.11

## 0.4.0-beta.10

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.7
- @tinycloud/operations@0.4.0-beta.10

## 0.4.0-beta.9

### Minor Changes

- 045c2d3: Classify KV and SQL HTTP authorization refusals in operation and MCP structured results. A plain 401 is nonretryable `AUTH_REQUIRED`; 403 or a 401 naming a validated missing capability is nonretryable `PERMISSION_DENIED`, so an agent does not retry signing in when a capability grant is needed. Keep 5xx node failures retryable except uncertain SQL writes, and never expose node response text or transport metadata in canonical results.

### Patch Changes

- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
  - @tinycloud/operations@0.4.0-beta.9
  - @tinycloud/node-sdk@3.1.0-beta.6

## 0.3.4-beta.8

### Patch Changes

- Updated dependencies [7edc599]
  - @tinycloud/operations@0.4.0-beta.8

## 0.3.4-beta.7

### Patch Changes

- b7fd979: The README describes how imported delegations are bound to their requests, how delegations stored by earlier releases are migrated once, and what a record without a binding does.
- Updated dependencies [b7fd979]
- Updated dependencies [b7fd979]
  - @tinycloud/node-sdk@3.1.0-beta.5
  - @tinycloud/operations@0.4.0-beta.7

## 0.3.4-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.4
- @tinycloud/operations@0.3.4-beta.6

## 0.3.4-beta.5

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.3
- @tinycloud/operations@0.3.4-beta.5

## 0.3.4-beta.4

### Patch Changes

- Updated dependencies [c923361]
  - @tinycloud/operations@0.3.4-beta.4

## 0.3.4-beta.3

### Patch Changes

- Updated dependencies [a074fa5]
  - @tinycloud/node-sdk@3.1.0-beta.2
  - @tinycloud/operations@0.3.4-beta.3

## 0.3.4-beta.2

### Patch Changes

- Updated dependencies [0652195]
  - @tinycloud/node-sdk@3.1.0-beta.1
  - @tinycloud/operations@0.3.4-beta.2

## 0.3.4-beta.1

### Patch Changes

- Updated dependencies [f25aa05]
  - @tinycloud/operations@0.3.4-beta.1

## 0.3.4-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.0.1-beta.0
- @tinycloud/operations@0.3.4-beta.0

## 0.3.3

### Patch Changes

- 48eca36: TC-540: `tc auth login --device --manifest FILE [--expiry DUR] [--owner DID] [--replace-session]` and `tc auth request --manifest FILE --grant --device` request exactly a KV-scoped manifest's permissions through OpenKey device authorization (SQL stays on browser login). The signed SIWE ReCap is the authority: the CLI accepts an approval only when OpenKey's binding and relayed delegation state exactly the signed permissions, which must stay inside the request and match the session key, owner, origins and lifetime; `permissions`/`declined` are derived from the signed grant, and OpenKey `invalid_scope` surfaces as `SCOPE_REJECTED`. A profile that recorded an owner is pinned to it on scoped and device login (except local-owner-key profiles); device login refuses local-owner-key profiles (`LOCAL_OWNER_PROFILE`) and will not replace a live session with a different scope without `--replace-session` (`SESSION_IN_USE`). Device logins honor the profile's self-hosted `openkeyHost`, accept verification pages only on the OpenKey site, and name OpenKey when it is unreachable. Owner addresses compare case-insensitively (EIP-55 or lowercase) while chain id and space name compare exactly. `--device` requires `--manifest`; non-interactive `auth login` no longer switches to device mode or waits silently on a browser (`INTERACTIVE_LOGIN_REQUIRED`). The built-in `builtin:share-publishing` manifest requests only `tinycloud.capabilities/read` on `""` (OpenKey requires it to sign any delegation), KV get/put on `xyz.tinycloud.share/shares/` and get/metadata/put/list on `shares/`; `tc enable share` uses it.

  `--expiry` is enforced against the signed session on every login path; OpenKey `--expiry` takes durations only (ISO dates are refused up front, since OpenKey signs approval time plus a lifetime). Logins commit under the profile lock after re-reading profile, key and session: a change while approval was pending refuses with `PROFILE_CHANGED_DURING_LOGIN`, and a live session is replaced only by an approved scope that keeps all of it (`SESSION_IN_USE` otherwise, for scoped browser and device login alike). Every login keeps the profile's recorded owner and records only a signature-verified owner. Browser `--expiry` reaches OpenKey as seconds. Login commits and the `ProfileManager` profile, key and session writers take the profile lock, and read-modify-write updates hold it for the whole transaction. A failed commit write restores the pre-commit state, attempting every restore write; if restoring fails too, or interrupted state is found (including a session naming an owner the profile does not record), it surfaces as `PROFILE_STATE_INCONSISTENT`. A profile lock timeout reaching the CLI error handler is reported as `PROFILE_LOCK_TIMEOUT` with a retry hint. Signed ReCap caveats (including JSON `null` values, which the WASM verifier returns as `undefined`) are recorded with the session's permissions, and a renewal that adds a caveat to an action the live session holds unrestricted counts as narrowing (`SESSION_IN_USE`). An unscoped login whose callback carries no complete proof saves no SIWE or signature, so an unsigned expiry is never read back. Session authority fields (owner, permissions, expiry, signed-scope marker) are set only from verified proofs; `tc init` uses the same verified commit. `withProfileLock` in operations is reentrant only for the acquiring call chain and lock path while the acquisition lasts, takes the lock with an exclusive `mkdir` (the primitive older releases use) and holds it only once it has `link`ed a fully written owner record into it (`link` never replaces; EEXIST or ENOENT means not acquired, and the attempt retries), never renames anything onto the lock or its owner record, and reclaims an ownerless lock directory older than the stale threshold only by `rmdir`, so only while it is empty; claim files left by a process killed mid-recovery are removed first (never `owner.json`), and owner files a crashed acquirer staged are removed once aged. Dead-holder recovery claims the owner record with a hard link instead of moving it, so a recoverer acting on an outdated observation can no longer move a live holder's record away and restore it after that holder released (which left the lock blocked until the stale threshold); release removes its own verified record. Recovery is fenced: a recoverer that took longer than half the stale threshold between its claim and removing the dead holder's record, or a cleanup between its age check and removing claims, abandons that step (dropping only its own claim) and retries, so a recoverer paused while cleanup and a new holder moved on can never remove that holder's record. Port manifest-scoped first login (`auth login --manifest/--owner/--expiry` with signed-proof verification), the `tc context` command, and the packaged core `tc-cli` skill (SKILL, AUTH, REFERENCE, INSTALL, release.json) from the 0.10 line. The default host is now `https://tee.node.tinycloud.xyz` in the CLI, operations and MCP HTTP CLI; only an explicit `--host` is stored on a profile. Profile state is written 0600 in 0700 directories, and directories or grant history created by older releases are tightened on the next write.

  `tc share publish` authorization hints for OpenKey profiles now name `tc --profile <name> auth login --device --manifest builtin:share-publishing` (or `tc --profile <name> enable share`), and scope denials name the `builtin:share-publishing` scope; local-key profiles keep `auth login --method local`. The packaged `tc-cli` skill requires CLI `>=1.0.0-beta.17`, the first release with these commands. Device login validates that OpenKey's relay key is a P-256 point before deriving the relay secret. `tc auth request --grant --device` keeps signed ReCap caveats on the granted resources, in the stored delegation and in the reported grant, so a caveated grant is never replayed as unrestricted.

- 7340498: The hosted MCP now stores an approved operation delegation only when the wallet that signed it is the OpenKey account whose MCP request created the approval link, the same check `tinycloud_connect` already applied. A delegation signed by any other account is refused before anything is written, and `/connect/callback` answers `403` with code `approval_owner_mismatch` and a fixed message. The OpenKey approval page now shows which TinyCloud account requested the approval.
- Updated dependencies [46c83a7]
- Updated dependencies [036ce34]
- Updated dependencies [c690844]
- Updated dependencies [31043b5]
- Updated dependencies [b852650]
- Updated dependencies [70e6c95]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [48eca36]
- Updated dependencies [48eca36]
- Updated dependencies [877097d]
  - @tinycloud/node-sdk@3.0.0
  - @tinycloud/operations@0.3.3

## 0.3.3-beta.19

### Patch Changes

- Updated dependencies [877097d]
  - @tinycloud/node-sdk@3.0.0-beta.20
  - @tinycloud/operations@0.3.3-beta.18

## 0.3.3-beta.18

### Patch Changes

- Updated dependencies [70e6c95]
  - @tinycloud/node-sdk@3.0.0-beta.19
  - @tinycloud/operations@0.3.3-beta.17

## 0.3.3-beta.17

### Patch Changes

- 7340498: The hosted MCP now stores an approved operation delegation only when the wallet that signed it is the OpenKey account whose MCP request created the approval link, the same check `tinycloud_connect` already applied. A delegation signed by any other account is refused before anything is written, and `/connect/callback` answers `403` with code `approval_owner_mismatch` and a fixed message. The OpenKey approval page now shows which TinyCloud account requested the approval.

## 0.3.3-beta.16

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.18
- @tinycloud/operations@0.3.3-beta.16

## 0.3.3-beta.15

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.17
- @tinycloud/operations@0.3.3-beta.15

## 0.3.3-beta.14

### Patch Changes

- 48eca36: TC-540: `tc auth login --device --manifest FILE [--expiry DUR] [--owner DID] [--replace-session]` and `tc auth request --manifest FILE --grant --device` request exactly a KV-scoped manifest's permissions through OpenKey device authorization (SQL stays on browser login). The signed SIWE ReCap is the authority: the CLI accepts an approval only when OpenKey's binding and relayed delegation state exactly the signed permissions, which must stay inside the request and match the session key, owner, origins and lifetime; `permissions`/`declined` are derived from the signed grant, and OpenKey `invalid_scope` surfaces as `SCOPE_REJECTED`. A profile that recorded an owner is pinned to it on scoped and device login (except local-owner-key profiles); device login refuses local-owner-key profiles (`LOCAL_OWNER_PROFILE`) and will not replace a live session with a different scope without `--replace-session` (`SESSION_IN_USE`). Device logins honor the profile's self-hosted `openkeyHost`, accept verification pages only on the OpenKey site, and name OpenKey when it is unreachable. Owner addresses compare case-insensitively (EIP-55 or lowercase) while chain id and space name compare exactly. `--device` requires `--manifest`; non-interactive `auth login` no longer switches to device mode or waits silently on a browser (`INTERACTIVE_LOGIN_REQUIRED`). The built-in `builtin:share-publishing` manifest requests only `tinycloud.capabilities/read` on `""` (OpenKey requires it to sign any delegation), KV get/put on `xyz.tinycloud.share/shares/` and get/metadata/put/list on `shares/`; `tc enable share` uses it.

  `--expiry` is enforced against the signed session on every login path; OpenKey `--expiry` takes durations only (ISO dates are refused up front, since OpenKey signs approval time plus a lifetime). Logins commit under the profile lock after re-reading profile, key and session: a change while approval was pending refuses with `PROFILE_CHANGED_DURING_LOGIN`, and a live session is replaced only by an approved scope that keeps all of it (`SESSION_IN_USE` otherwise, for scoped browser and device login alike). Every login keeps the profile's recorded owner and records only a signature-verified owner. Browser `--expiry` reaches OpenKey as seconds. Login commits and the `ProfileManager` profile, key and session writers take the profile lock, and read-modify-write updates hold it for the whole transaction. A failed commit write restores the pre-commit state, attempting every restore write; if restoring fails too, or interrupted state is found (including a session naming an owner the profile does not record), it surfaces as `PROFILE_STATE_INCONSISTENT`. A profile lock timeout reaching the CLI error handler is reported as `PROFILE_LOCK_TIMEOUT` with a retry hint. Signed ReCap caveats (including JSON `null` values, which the WASM verifier returns as `undefined`) are recorded with the session's permissions, and a renewal that adds a caveat to an action the live session holds unrestricted counts as narrowing (`SESSION_IN_USE`). An unscoped login whose callback carries no complete proof saves no SIWE or signature, so an unsigned expiry is never read back. Session authority fields (owner, permissions, expiry, signed-scope marker) are set only from verified proofs; `tc init` uses the same verified commit. `withProfileLock` in operations is reentrant only for the acquiring call chain and lock path while the acquisition lasts, takes the lock with an exclusive `mkdir` (the primitive older releases use) and holds it only once it has `link`ed a fully written owner record into it (`link` never replaces; EEXIST or ENOENT means not acquired, and the attempt retries), never renames anything onto the lock or its owner record, and reclaims an ownerless lock directory older than the stale threshold only by `rmdir`, so only while it is empty; claim files left by a process killed mid-recovery are removed first (never `owner.json`), and owner files a crashed acquirer staged are removed once aged. Dead-holder recovery claims the owner record with a hard link instead of moving it, so a recoverer acting on an outdated observation can no longer move a live holder's record away and restore it after that holder released (which left the lock blocked until the stale threshold); release removes its own verified record. Recovery is fenced: a recoverer that took longer than half the stale threshold between its claim and removing the dead holder's record, or a cleanup between its age check and removing claims, abandons that step (dropping only its own claim) and retries, so a recoverer paused while cleanup and a new holder moved on can never remove that holder's record. Port manifest-scoped first login (`auth login --manifest/--owner/--expiry` with signed-proof verification), the `tc context` command, and the packaged core `tc-cli` skill (SKILL, AUTH, REFERENCE, INSTALL, release.json) from the 0.10 line. The default host is now `https://tee.node.tinycloud.xyz` in the CLI, operations and MCP HTTP CLI; only an explicit `--host` is stored on a profile. Profile state is written 0600 in 0700 directories, and directories or grant history created by older releases are tightened on the next write.

  `tc share publish` authorization hints for OpenKey profiles now name `tc --profile <name> auth login --device --manifest builtin:share-publishing` (or `tc --profile <name> enable share`), and scope denials name the `builtin:share-publishing` scope; local-key profiles keep `auth login --method local`. The packaged `tc-cli` skill requires CLI `>=1.0.0-beta.17`, the first release with these commands. Device login validates that OpenKey's relay key is a P-256 point before deriving the relay secret. `tc auth request --grant --device` keeps signed ReCap caveats on the granted resources, in the stored delegation and in the reported grant, so a caveated grant is never replayed as unrestricted.

- Updated dependencies [48eca36]
- Updated dependencies [48eca36]
  - @tinycloud/operations@0.3.3-beta.14
  - @tinycloud/node-sdk@3.0.0-beta.16

## 0.3.3-beta.13

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.15
- @tinycloud/operations@0.3.3-beta.13

## 0.3.3-beta.12

### Patch Changes

- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
  - @tinycloud/node-sdk@3.0.0-beta.14
  - @tinycloud/operations@0.3.3-beta.12

## 0.3.3-beta.11

### Patch Changes

- Updated dependencies [036ce34]
  - @tinycloud/node-sdk@3.0.0-beta.13
  - @tinycloud/operations@0.3.3-beta.11

## 0.3.3-beta.10

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.12
- @tinycloud/operations@0.3.3-beta.10

## 0.3.3-beta.9

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.11
- @tinycloud/operations@0.3.3-beta.9

## 0.3.3-beta.8

### Patch Changes

- Updated dependencies [b852650]
  - @tinycloud/node-sdk@3.0.0-beta.10
  - @tinycloud/operations@0.3.3-beta.8

## 0.3.3-beta.7

### Patch Changes

- Updated dependencies [c690844]
  - @tinycloud/node-sdk@3.0.0-beta.9
  - @tinycloud/operations@0.3.3-beta.7

## 0.3.3-beta.6

### Patch Changes

- Updated dependencies [46c83a7]
  - @tinycloud/node-sdk@3.0.0-beta.8
  - @tinycloud/operations@0.3.3-beta.6

## 0.3.3-beta.5

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.7
- @tinycloud/operations@0.3.3-beta.5

## 0.3.3-beta.4

### Patch Changes

- Updated dependencies [31043b5]
  - @tinycloud/node-sdk@3.0.0-beta.6
  - @tinycloud/operations@0.3.3-beta.4

## 0.3.3-beta.3

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.5
- @tinycloud/operations@0.3.3-beta.3

## 0.3.3-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.2
- @tinycloud/operations@0.3.3-beta.2

## 0.3.3-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.1
- @tinycloud/operations@0.3.3-beta.1

## 0.3.3-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.0
- @tinycloud/operations@0.3.3-beta.0

## 0.3.2

### Patch Changes

- Updated dependencies [746cb02]
- Updated dependencies [d1d675b]
- Updated dependencies [44ecf56]
- Updated dependencies [b38dd12]
- Updated dependencies [68faad4]
- Updated dependencies [cc75957]
- Updated dependencies [a7e3668]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
- Updated dependencies [f0842d8]
- Updated dependencies [d894c57]
- Updated dependencies [7805213]
  - @tinycloud/node-sdk@2.11.0
  - @tinycloud/operations@0.3.2
  - @tinycloud/node-sdk-wasm@1.7.6

## 0.3.2-beta.10

### Patch Changes

- Updated dependencies [7805213]
  - @tinycloud/node-sdk@2.11.0-beta.12
  - @tinycloud/operations@0.3.2-beta.11

## 0.3.2-beta.9

### Patch Changes

- Updated dependencies [d894c57]
  - @tinycloud/node-sdk@2.11.0-beta.11
  - @tinycloud/operations@0.3.2-beta.10

## 0.3.2-beta.8

### Patch Changes

- Updated dependencies [b38dd12]
- Updated dependencies [cc75957]
- Updated dependencies [a7e3668]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
  - @tinycloud/node-sdk@2.11.0-beta.10
  - @tinycloud/operations@0.3.2-beta.9

## 0.3.2-beta.7

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.9
- @tinycloud/operations@0.3.2-beta.8

## 0.3.2-beta.6

### Patch Changes

- Updated dependencies [68faad4]
  - @tinycloud/node-sdk-wasm@1.7.6-beta.0
  - @tinycloud/node-sdk@2.11.0-beta.8
  - @tinycloud/operations@0.3.2-beta.7

## 0.3.2-beta.5

### Patch Changes

- Updated dependencies [44ecf56]
  - @tinycloud/node-sdk@2.11.0-beta.7
  - @tinycloud/operations@0.3.2-beta.6

## 0.3.2-beta.4

### Patch Changes

- Updated dependencies [f0842d8]
  - @tinycloud/node-sdk@2.11.0-beta.5
  - @tinycloud/operations@0.3.2-beta.4

## 0.3.2-beta.3

### Patch Changes

- Updated dependencies [746cb02]
  - @tinycloud/node-sdk@2.11.0-beta.4
  - @tinycloud/operations@0.3.2-beta.3

## 0.3.2-beta.2

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.3
- @tinycloud/operations@0.3.2-beta.2

## 0.3.2-beta.1

### Patch Changes

- Updated dependencies [d1d675b]
  - @tinycloud/node-sdk@2.11.0-beta.1
  - @tinycloud/operations@0.3.2-beta.1

## 0.3.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.0
- @tinycloud/operations@0.3.2-beta.0

## 0.3.1

### Patch Changes

- Updated dependencies [28cc430]
  - @tinycloud/node-sdk@2.10.0
  - @tinycloud/operations@0.3.1

## 0.3.1-beta.1

### Patch Changes

- @tinycloud/node-sdk@2.10.0-beta.1
- @tinycloud/operations@0.3.1-beta.1

## 0.3.1-beta.0

### Patch Changes

- Updated dependencies [28cc430]
  - @tinycloud/node-sdk@2.10.0-beta.0
  - @tinycloud/operations@0.3.1-beta.0

## 0.3.0

### Minor Changes

- f0febf1: Add per-invocation state isolation and a hosted OAuth-protected Streamable HTTP MCP server with delegated OpenKey approval flows.

### Patch Changes

- Updated dependencies [f0febf1]
  - @tinycloud/operations@0.3.0

## 0.3.0-beta.0

### Minor Changes

- f0febf1: Add per-invocation state isolation and a hosted OAuth-protected Streamable HTTP MCP server with delegated OpenKey approval flows.

### Patch Changes

- Updated dependencies [f0febf1]
  - @tinycloud/operations@0.3.0-beta.0

## 0.2.2

### Patch Changes

- @tinycloud/operations@0.2.1

## 0.2.1

### Patch Changes

- a2adb87: Publish the stable 16-tool MCP setup, delegated workflow, KV CRUD, and SQLite
  surface in the npm README and package discovery metadata.

## 0.2.1-beta.0

### Patch Changes

- a2adb87: Publish the stable 16-tool MCP setup, delegated workflow, KV CRUD, and SQLite
  surface in the npm README and package discovery metadata.

## 0.2.0

### Minor Changes

- 7ecd455: Add bounded, byte-safe TinyCloud KV CRUD operations to MCP, including metadata reads, tagged content writes, create/replace/upsert modes, optimistic concurrency with ETags, and conditional deletion.
- 7ecd455: Add exact-database delegated SQLite schema inspection, parser-approved bounded read queries, and explicitly acknowledged parameterized DML execution to the canonical operations and MCP surfaces. SQL requests now forward hard row and byte limits where applicable and encode BLOB parameters byte-exactly.

### Patch Changes

- Updated dependencies [7ecd455]
- Updated dependencies [7ecd455]
  - @tinycloud/operations@0.2.0

## 0.2.0-beta.0

### Minor Changes

- 7ecd455: Add bounded, byte-safe TinyCloud KV CRUD operations to MCP, including metadata reads, tagged content writes, create/replace/upsert modes, optimistic concurrency with ETags, and conditional deletion.
- 7ecd455: Add exact-database delegated SQLite schema inspection, parser-approved bounded read queries, and explicitly acknowledged parameterized DML execution to the canonical operations and MCP surfaces. SQL requests now forward hard row and byte limits where applicable and encode BLOB parameters byte-exactly.

### Patch Changes

- Updated dependencies [7ecd455]
- Updated dependencies [7ecd455]
  - @tinycloud/operations@0.2.0-beta.0

## 0.1.0

### Minor Changes

- 1269a58: Add canonical delegated account-space, application, and generic non-secrets KV exploration operations. Publish the beta MCP package with four corresponding read-only tools and a documented exact request, owner grant, import, restart, and retry workflow. Allow a fresh delegate profile to bootstrap from its first request-bound delegation while preserving canonical import validation.

### Patch Changes

- 5c32147: Add the I5 Commander coverage ledger and deterministic registration check,
  cross-surface canonical-envelope fixtures, generated coverage references,
  source-boundary checks, and Node 20 packed-artifact conformance gates. MCP
  publication remains deferred while the SDK v2 beta gate is `unpublishable-defer`.
- Updated dependencies [492a656]
- Updated dependencies [1269a58]
- Updated dependencies [5172cf9]
- Updated dependencies [5c32147]
- Updated dependencies [a5b557a]
- Updated dependencies [2721f9d]
- Updated dependencies [f5b1c75]
- Updated dependencies [39cc055]
- Updated dependencies [b982b90]
- Updated dependencies [96b9e21]
- Updated dependencies [160c16e]
- Updated dependencies [abe8083]
- Updated dependencies [c62f72a]
- Updated dependencies [1c73181]
  - @tinycloud/operations@0.1.0

## 0.1.0-beta.2

### Minor Changes

- 1269a58: Add canonical delegated account-space, application, and generic non-secrets KV exploration operations. Publish the beta MCP package with four corresponding read-only tools and a documented exact request, owner grant, import, restart, and retry workflow. Allow a fresh delegate profile to bootstrap from its first request-bound delegation while preserving canonical import validation.

### Patch Changes

- Updated dependencies [1269a58]
  - @tinycloud/operations@0.1.0-beta.2

## 0.1.0-beta.1

### Patch Changes

- 5c32147: Add the I5 Commander coverage ledger and deterministic registration check,
  cross-surface canonical-envelope fixtures, generated coverage references,
  source-boundary checks, and Node 20 packed-artifact conformance gates. MCP
  publication remains deferred while the SDK v2 beta gate is `unpublishable-defer`.
- Updated dependencies [492a656]
- Updated dependencies [5172cf9]
- Updated dependencies [5c32147]
- Updated dependencies [a5b557a]
- Updated dependencies [2721f9d]
- Updated dependencies [f5b1c75]
- Updated dependencies [39cc055]
- Updated dependencies [b982b90]
- Updated dependencies [96b9e21]
- Updated dependencies [160c16e]
- Updated dependencies [abe8083]
- Updated dependencies [c62f72a]
- Updated dependencies [1c73181]
  - @tinycloud/operations@0.1.0-beta.1
