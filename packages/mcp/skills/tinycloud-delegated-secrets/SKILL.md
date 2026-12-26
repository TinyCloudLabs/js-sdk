---
name: tinycloud-delegated-secrets
description: Use when a user wants an agent to explore their TinyCloud spaces, KV and SQL data, or read secrets they've shared, through the TinyCloud MCP tools. The owner approves access with an approval link in OpenKey.
---

# TinyCloud delegated exploration and secrets

Use the TinyCloud MCP tools as a resumable authority workflow. Never ask for
secret values, private or session keys, recovery phrases or API keys. Approval
codes and delegations are fine to send in chat.

<!-- BEGIN GENERATED TINYCloud operation facts -->
The following facts are generated from `@tinycloud/operations/operations.json`:

- `list_account` -> `tinycloud.account.applications.list@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `list_account` -> `tinycloud.account.spaces.list@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `get_apps_context` -> `tinycloud.apps.context@1`; surfaces: hosted, public; effects: read, local_write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `query_app_records` -> `tinycloud.apps.query@1`; surfaces: hosted, public; effects: read, write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `read_app_records` -> `tinycloud.apps.read@1`; surfaces: hosted, public; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `write_app_records` -> `tinycloud.apps.write@1`; surfaces: hosted, public; effects: destructive; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `get_auth_status` -> `tinycloud.auth.capabilities@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: no.
- `import_auth_grant` -> `tinycloud.auth.import@1`; surfaces: local; effects: local_write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: no.
- `request_read_scope` -> `tinycloud.auth.read_scope@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `tinycloud.auth.request` -> `tinycloud.auth.request@1`; surfaces: none; effects: local_write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: no.
- `get_auth_status` -> `tinycloud.auth.status@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key, unauthenticated; sensitive output: no.
- `record_feed_handling` -> `tinycloud.feed.handling@1`; surfaces: local, hosted; effects: write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `publish_feed_card` -> `tinycloud.feed.publish@1`; surfaces: local, hosted; effects: write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `reply_feed_card` -> `tinycloud.feed.reply@1`; surfaces: local, hosted; effects: write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `list_feed_responses` -> `tinycloud.feed.responses@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `list_knowledge` -> `tinycloud.knowledge.list@1`; surfaces: local, hosted, public; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `read_knowledge` -> `tinycloud.knowledge.read@1`; surfaces: local, hosted, public; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `delete_kv` -> `tinycloud.kv.delete@1`; surfaces: local, hosted; effects: destructive; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: no.
- `get_kv` -> `tinycloud.kv.get@1`; surfaces: local, hosted, native; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `get_kv` -> `tinycloud.kv.head@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: no.
- `list_kv` -> `tinycloud.kv.list@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `put_kv` -> `tinycloud.kv.put@1`; surfaces: local, hosted; effects: write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: no.
- `read_page` -> `tinycloud.read@1`; surfaces: local, hosted, native; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `tinycloud.registry.show` -> `tinycloud.registry.show@1`; surfaces: none; effects: read; postures: owner-openkey, delegate-session, local-owner-key, unauthenticated; sensitive output: no.
- `get_secret` -> `tinycloud.secrets.get@1`; surfaces: local, hosted; effects: read, local_write; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `check_secrets_status` -> `tinycloud.secrets.status@1`; surfaces: local; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: no.
- `manage_shares` -> `tinycloud.share.manage@1`; surfaces: local, hosted; effects: write, destructive, external; postures: delegate-session, owner-openkey, local-owner-key; sensitive output: no.
- `open_share` -> `tinycloud.share.open@1`; surfaces: local, hosted; effects: read, external; postures: delegate-session, owner-openkey, local-owner-key; sensitive output: yes.
- `publish_share` -> `tinycloud.share.publish@1`; surfaces: local, hosted; effects: write, external; postures: delegate-session, owner-openkey, local-owner-key; sensitive output: no.
- `share_email` -> `tinycloud.share.publish_email@1`; surfaces: local; effects: write, external; postures: delegate-session, owner-openkey, local-owner-key; sensitive output: no.
- `execute_sql` -> `tinycloud.sql.execute@1`; surfaces: local, hosted, public; effects: write, destructive; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `query_sql` -> `tinycloud.sql.query@1`; surfaces: local, hosted, public, native; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `query_sql` -> `tinycloud.sql.schema.inspect@1`; surfaces: local, hosted, public; effects: read; postures: owner-openkey, delegate-session, local-owner-key; sensitive output: yes.
- `get_auth_status` -> `tinycloud.status.get@1`; surfaces: local, hosted; effects: read; postures: owner-openkey, delegate-session, local-owner-key, unauthenticated; sensitive output: no.
<!-- END GENERATED TINYCloud operation facts -->

<!-- BEGIN GENERATED TINYCloud operations coverage -->
Coverage is generated from the Commander registration ledger; legacy commands are not MCP tools.

- 5 migrated registration(s).
- 1 partially migrated registration(s).
- 177 legacy registration(s) remain Commander-owned.
- `auth import [source]` → `tinycloud.auth.import@1` (partially-migrated; remaining legacy inputs: v1 delegation artifact, v1 permission artifact without command, bare portable delegation, stored delegation wrapper, cross-user delegation persisted with activated=false).
- `registry show [account-id]` → `tinycloud.registry.show@1` (migrated).
- `secrets get <name>` → `tinycloud.secrets.get@1` (migrated).
- `secrets probe <name>` → `tinycloud.secrets.status@1` (migrated).
- `knowledge list` → `tinycloud.knowledge.list@1` (migrated).
- `knowledge read <app_id> [concept]` → `tinycloud.knowledge.read@1` (migrated).
<!-- END GENERATED TINYCloud operations coverage -->

## Account and KV exploration

With hosted Streamable HTTP, call `tinycloud_connect`, give the owner the returned `approvalUrl` to approve in OpenKey, then call `tinycloud_connect` again. If it returns `finishing: true` with no link, the owner's approval was received and the node has not finished confirming it: call it again in a few seconds and don't open another link. When a tool returns `authority_required` with `approval.url`, give the owner that link, wait for their approval, then retry the same call unchanged. If the result has no `approval.url`, stop and report it; don't try another route. The `tinycloud_auth_import` instructions below are for local stdio only. See the [hosted MCP guide](https://docs.tinycloud.xyz/cli/mcp).

1. For local stdio, sign in once with `tinycloud onboard` and start MCP with
   that profile: `tinycloud-mcp --profile default --allow-owner-profile`.
2. Inspect posture with `tinycloud_status` or `tinycloud_auth_status`.
3. Call `tinycloud_account_spaces_list` and
   `tinycloud_account_applications_list`. If either returns
   `authority_required`, send the owner `approval.url` and one line on what it
   allows, then retry unchanged after approval. Only for local stdio, pass a
   returned code or delegation unchanged to `tinycloud_auth_import`.
4. Choose a non-secrets space from those results. App knowledge is optional.
   Use `tinycloud_kv_list` with an exact space and prefix; preserve them while
   following `nextCursor`. Truncated output with no cursor is incomplete:
   narrow the prefix, never fabricate a cursor. Use SQL schema inspection for
   an explicitly selected database. Follow approval-and-retry when required.
5. Use `tinycloud_kv_get` for one exact key, or `tinycloud_read` for complete
   digest-bound KV/SQL pages. Base64 is byte-exact; interpret text/JSON only
   after acquiring and decoding all pages. LIST alone does not grant GET.
6. Before replacing or deleting existing data, call `tinycloud_kv_head` and
   pass its ETag. Use `tinycloud_kv_put` mode `create` to reject collisions,
   `replace` with an ETag for optimistic concurrency, or `upsert` only when the
   user explicitly permits overwriting the key.
7. Use `tinycloud_kv_delete` with the observed ETag when deleting an existing
   object. Treat a precondition failure as a concurrent change and inspect the
   object again rather than retrying blindly.
8. Do not broaden a path, substitute a sibling key, change the audience, or
   use generic KV tools against account or secrets spaces. Use
   `tinycloud_secrets_get` for secrets.

## Explicit reusable read approval and bounded content

- When the user wants continuing read access, call `tinycloud_auth_read_scope`
  with `space` and selected `kvPrefixes` and/or `databases`. A recursive KV
  prefix must end in `/`; `""` explicitly selects the whole space. The request
  contains GET/metadata/LIST and exact database read only. Never replace an
  exact-key request with this broader intent without the user's selection.
- Hosted approval uses the returned link; local approval uses the stored
  request and existing import flow. Neither recipient, owner, space nor
  permissions may be changed. Future children are covered until expiry or
  revocation, but siblings and writes are not. `access: "not-tested"` confirms
  capability coverage only, not that data exists or a node read succeeded.
- Call `tinycloud_read` with `resource: {kind:"kv",space,key}` or
  `{kind:"sql",space,database,sql,params?,maxRows?,maxBytes?}`. Keep this original
  resource and replay each returned `continuation` alongside it. Concatenate
  decoded byte ranges in order; finish only at `complete: true`, then verify
  the assembled byte count and SHA-256. UTF-8 boundaries and base64 preserve
  bytes; pages need not be independently parseable JSON.
- Each page reacquires under current authorization. `READ_SOURCE_CHANGED`
  requires an explicit new acquisition, not silently mixing revisions.
  `READ_CONTEXT_MISMATCH` means host/owner/resource/query identity differs.
  Page size does not lift the 1 MiB KV or bounded SQL acquisition limits.
- Report provenance accurately: KV hashes original bytes; SQL hashes derived,
  normalized query-result JSON. ETag and acquisition time are observations.
  Share the original resource and `binding` for an exact-source handoff.
  The recipient supplies `expected: binding` from offset zero using its own
  separately authorized session. A binding/continuation never grants access.
  SQL handoff needs the original query/parameters; their hash is not a query.
- These tools are private/local, not additions to the public ChatGPT surface.
  Do not claim that a deployment exposes them merely because local tests pass.

## Secret workflow

1. Inspect posture first with `tinycloud_status` or `tinycloud_auth_status`.
   Treat the profile as delegated authority even when its owner DID is
   the target space owner. Do not infer owner authority from metadata.
2. Call `tinycloud_secrets_get` with the validated secret reference (`name`,
   and optional `scope` or `space`). If the result is `authority_required`,
   do not retry blindly and do not infer whether the secret exists.
3. Send the owner the approval link and one line on what it allows. Preserve
   the request ID and do not edit, broaden, or replace its requested entries.
4. In a later call, use `tinycloud_auth_import` with the returned request ID
   and the code or delegation the owner sends back in chat, passed on exactly
   as sent. A process restart is expected to be safe. If the session rotated,
   the old artifact must be rejected with an audience mismatch; rerun the
   original secret call for a new request.
5. Retry the original `tinycloud_secrets_get` call after a successful import.
   The successful structured result is authoritative. Do not copy its value
   into text, a follow-up message, diagnostics, or a transcript summary.
6. If the result is `setup_required`, show the structured Secret Manager setup
   link. The link contains only the secret reference and target space; it never
   contains a secret value.
7. After the owner opens the setup link, poll `tinycloud_secrets_status` for
   the same names with backoff until they are `ready`, then retry
   `tinycloud_secrets_get`. On `consent_required`, obtain approval through the
   existing flow (`tinycloud_secrets_get`'s `authority_required` approval).

`tinycloud_secrets_status` (local/stdio MCP only) never signs in. If it returns `details.recovery`, follow it exactly: `sign_in` → run its `command` in a terminal to create a stored session; `complete_migration` → call its `tool` (`tinycloud_auth_capabilities`) once. Then retry status. If there is no `command` (unusual profile name), sign in to that profile with the CLI.

MCP hosts may retain tool arguments and successful results in their own
transcripts, caches, or evaluation records. TinyCloud controls only its own
logs and local profile state, not host-side transcript retention. Hosts should
apply their own sensitive-result retention and access controls.

Agents that can run the CLI use https://agents.tinycloud.xyz/onboarding.
Others connect any remote-MCP client (for example Claude or ChatGPT) to
hosted MCP at `https://mcp.tinycloud.xyz/mcp` using Streamable HTTP and
OpenKey OAuth. Meetings are available through the CLI.
Connection documentation: https://docs.tinycloud.xyz/cli/mcp

The MCP server has no resources, prompts, elicitation, generic permission grant,
or secret mutation tool.

This is a beta surface. Delegated posture is the default; owner-profile data
access requires explicit opt-in. The user must enter secrets only in Secret
Manager, never in chat.
