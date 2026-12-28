# @tinycloud/mcp

TinyCloud MCP server for delegated operations. Agents that can run the CLI
should use https://agents.tinycloud.xyz/onboarding instead. Any agent that
supports remote MCP connects to the hosted Streamable HTTP endpoint
`https://mcp.tinycloud.xyz/mcp`, using OpenKey OAuth; Claude and ChatGPT are
examples. Local stdio is the alternative when you want your MCP client to
launch the server as a local process.
Both transports use exact, revocable TinyCloud capabilities and never silently fall back to owner authority.

ChatGPT users can add `https://mcp.tinycloud.xyz/mcp` on the web under Plugins → + → Add custom MCP server; Developer Mode isn't required first.
Availability depends on the ChatGPT plan and workspace settings. Follow
[OpenAI's custom MCP connection guide](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

## Hosted Streamable HTTP

Any agent that supports remote MCP can add the hosted URL and complete OpenKey
OAuth when it supports Streamable HTTP and OAuth; in Claude, add it as a remote
MCP connector. Generic KV/SQL reads do not require a CLI, app knowledge bundle,
or app-specific retrieval helper.

The [ten-client compatibility draft](plugin/client-compatibility.md) separates
custom connections, local routes and official-directory requirements, with
source versus live deployment evidence. It is not authenticated client acceptance.

## Local stdio requirements

- Node.js 22.20 or later
- `@tinycloud/cli`
- A profile signed in with `tinycloud onboard`
- A TinyCloud node running 1.6.0 or newer

## Hosted personal-record behavior

Context can persist an IANA timezone; query can overwrite or rebuild derived
data. Both therefore advertise `readOnlyHint: false` and
`destructiveHint: true`. Private personal-record operations advertise
`openWorldHint: false`; this is not a claim that the hosted service cannot see
plaintext. Use these tools only for requested personal-record tasks, not
credentials, payment-card data, government identifiers or protected health
information. Respect declined approval and the client's destructive-action
confirmation flow. Ask for an IANA timezone, not a city or precise location.


## Reusable read consent and complete delivery

The private hosted and local surfaces expose `tinycloud_auth_read_scope` and
`tinycloud_read`. The restricted public surface is unchanged. Native
connector grants also expose `tinycloud_read`, within their existing read-only
capability ceiling; they cannot use it to approve broader access.

For reusable access, explicitly select an existing owner space and the desired
recursive KV prefixes and/or exact SQL databases:

```json
{
  "space": "applications",
  "kvPrefixes": ["research/"],
  "databases": ["catalog"]
}
```

Call `tinycloud_auth_read_scope` with that input. The ordinary request-bound
approval flow grants KV GET/metadata/LIST and SQL read only. Slash-ended prefixes
cover future children until expiry/revocation, not siblings; `[""]` explicitly
selects the whole KV space. No writes are requested. Ordinary GET/HEAD calls
remain exact and never silently escalate to subtree consent. Success reports
`access: "not-tested"`: capability coverage is not proof of storage access.

Discover spaces through the account tools, then inspect KV prefixes or an
exact database's schema. App knowledge is optional. Continue KV listings with
their opaque `nextCursor`, retaining the same space, prefix and limit. A
truncated listing without a cursor is incomplete; narrow the prefix rather
than inventing a continuation or claiming exhaustive discovery.

For complete content, call `tinycloud_read`:

```json
{
  "resource": {
    "kind": "kv",
    "space": "applications",
    "key": "research/report.json"
  }
}
```

SQL resources instead use `kind: "sql"`, `space`, `database`, `sql`, and optional
`params`, `maxRows`, and `maxBytes`. Retain that original resource unchanged.
For every nonfinal page, call again with `{ resource, ...output.continuation }`.
Decode each `value` according to `encoding`, join ranges `[start, end)` in order,
and check the assembled length and SHA-256 against `binding`. Do not parse a
partial JSON page as a complete document or treat `complete: false` as success
for the full retrieval.

- Pages default to at most 12 KiB of source bytes and stay below an 80,000-byte
  serialized output budget, leaving room for the hosted envelope. UTF-8 pages
  end on character boundaries; arbitrary binary bytes use lossless base64.
- KV digests cover original stored bytes. SQL digests cover normalized query
  result JSON, not database files or original storage bytes. SQL query identity
  binds the original SQL, parameters and supplied limits; use a deterministic
  query/order when retrieving multiple pages.
- Every page reacquires the bounded resource under current authority. There is
  no content cache or bearer continuation. Changed bytes return
  `READ_SOURCE_CHANGED`; mismatched host, owner, locator or query returns
  `READ_CONTEXT_MISMATCH`. Do not silently restart and combine revisions.
- Acquisition limits are unchanged: KV 1 MiB; SQL at most 1,000 rows and a
  default 1 MiB / maximum 4 MiB result budget. Paging solves delivery limits,
  not arbitrary-size acquisition or unbounded database export.
- `provenance` records the representation, acquisition time, digest algorithm
  and observed ETag when available. The digest identifies the acquired bytes;
  the timestamp and ETag are observations, not claims of a server snapshot.

For exact-source handoff, send the original resource plus `output.binding`.
The recipient calls `tinycloud_read` with `{ resource, expected: binding }`
from offset zero under its own authorized profile/session. The binding grants
no authority and is portable across separately approved sessions. For SQL,
the recipient needs the original query and parameters, not just `querySha256`.
Locators, queries and results may be sensitive; share them only as requested.
SDK callers use `invokeOperation` with `tinycloud.auth.read_scope@1` or
`tinycloud.read@1`; existing CLI read commands remain unchanged.

## Install and configure

### Hosted Streamable HTTP

Claude web, iOS, Android and other remote clients connect to
`https://mcp.tinycloud.xyz/mcp` and authenticate through OpenKey OAuth. The
hosted server adds `tinycloud_connect` and four
personal-record tools, and omits local-only `tinycloud_secrets_status` and
`tinycloud_auth_import`.
If the connection wasn't approved during sign-in, `tinycloud_connect` returns a
short-lived browser approval URL. Later
`authority_required` results include the same one-click approval flow for the
exact requested operation; approved delegations arrive only through that flow,
which binds them to the connected MCP app, OpenKey account and stored request.

Opening an approval URL creates an OpenKey approval request and redirects to its
OpenKey link. The request is signed by the server's requester key for that
address, so OpenKey can name who asked. The grant is made to the delegate key
for that account and MCP app at that address. Each address (`/mcp`, `/chatgpt/mcp`,
`/claude/mcp`, `/grok/mcp`, `/muse/mcp`) has one requester key, derived from
`TC_MCP_STATE_SECRET`, so it needs no extra secret and survives restarts.
`tinycloud-mcp-http --print-requester-dids` prints the five public DIDs for the
secret in the environment and starts no server, and the server logs the same
DIDs once at start. The hosted deployment's DIDs come from the release
workflow's `print_requester_dids` mode (`docs/hosted-mcp-requester-dids.md`).
OpenKey's requester list must name them, and rotating the secret changes them.
The server collects the
approved delegation from OpenKey's result API: in the background every 2
seconds for the first minute and every 10 seconds after that, and before each
call from that account. The server can finish an approval even if the client
never returns. A refused approval leaves the same URL usable for a new
attempt. `TC_OPENKEY_API_HOST` names the OpenKey API origin results are
fetched from; it defaults to `https://api.openkey.so` when `TC_OPENKEY_HOST` is
`https://openkey.so`, and to `TC_OPENKEY_HOST` otherwise. Results are fetched
only from that origin. `TC_LINKS_API_ORIGIN` names the links service that holds
the request (default `https://api.tinycloud.xyz`). Both must be `https` origins.

The hosted server also serves a restricted personal-record and installed-app
surface for assistant directories: `/chatgpt/mcp`,
`/claude/mcp`, `/grok/mcp` and `/muse/mcp` beside `/mcp`. Every address is its
own OAuth resource with its own protected-resource metadata, approval route
(`/<prefix>/connect`) and tenant state, so a token or approval for one opens no
other. An address works only once OpenKey issues tokens for its audience and
the server's token-status client is registered for it. The addresses list the
same tools. `/claude/mcp` also
repeats each tool's `title` as `annotations.title`, where Claude's directory
reads the listing name; the other addresses do not.

For personal records, ask naturally: “Add renew passport to my todos.”
`tinycloud_apps_context` supplies the rules and the app list, `tinycloud_apps_read`
reads records with ETags, and `tinycloud_apps_write` creates, conditionally edits,
moves or deletes records in ordered batches of up to ten operations.
`tinycloud_apps_query` refreshes an app's optional fast copy and queries selected
kinds of that one app.

For a date range, pass `tinycloud_apps_read` the app and kind from the catalog,
for example `{"app":"garden","kind":"harvest","from":"2026-12-22","to":"2026-12-22"}`.
Both dates are inclusive. The connector uses the local date in the record ID:
the event day for logs, the creation day for items across states. It resolves
the layout automatically. For a due date or other custom field, filter that
field instead. Follow `nextAfter` by passing it as `after` with the same range.
Only report a full total or zero matches after the last page has
`coverage.complete: true` and no page has undated or unreadable records.
Existing `keys` and `prefixes` reads still use `remainingKeys` for continuation.

These tools are hosted-only and share the coding-agent skill's records without a
local CLI or skill installation. A new app lives in the owner's `applications`
space under `xyz.tinycloud.tinyapps.<app>/` with a discovery entry at
`xyz.tinycloud.tinyapps.catalog/<app>/entry`, as `tc-apps` skill 0.3.11 does.
Existing records under `xyz.tinycloud.agent-data/` in the `default` space remain
readable and writable in place. Context lists already-authorized legacy apps and
reuses their existing grants; a legacy-only connection does not need to approve
the new layout first. Follow the app's `layout` and existing catalog, including
matching meal or weight kinds, rather than creating a replacement app or moving
records. A readable new discovery entry takes precedence over a legacy namesake.
The connector does not migrate data.

New-layout approvals are per app in the `applications` space. After connect,
pass `app` to `tinycloud_apps_context` to approve that app's folder and app-list
reads together. Change access adds get/put only on its exact discovery entry,
never catalog-root writes. Omitting `app` retains per-call approvals.
`access: "read"` requests only read access; the default `"change"` also covers
adding, changing or deleting records. Each new-layout grant lasts 30 days and
uses one prefix per app rather than one grant per key. Existing legacy apps
retain their original legacy-root permission scope.

No topic or app name selects a special store. If no existing kind matches,
`includeLegacy: true` on context checks both personal app lists with separate
read approvals as needed. Reuse existing records and extend their fields, or
create a new kind for the requested data. Do not copy records between stores.

For existing installed apps, `tinycloud_knowledge_list` discovers app indexes
and `tinycloud_knowledge_read` reads individual notes. Listing without an app id
requires listing key names throughout `applications`; pass `app_id` to limit
discovery to one app's notes. Directory clients can inspect, query and change
an installed app's rows through `tinycloud_sql_schema_inspect`, `tinycloud_sql_query`
and `tinycloud_sql_execute`. The server checks for the app's knowledge index
on each call and accepts only `applications` databases named `<app_id>/<name>`,
excluding personal-record index namespaces. Database approval covers the whole
named database. Reading does not request SQL write access. Writes require
separate authority and one parameterized statement, never schema changes.
Generic KV tools retain their exact-input scopes. The connector asks for an
IANA timezone once, not the owner's city or precise location. In Claude
**Settings → Connectors → TinyCloud**, set `tinycloud_apps_write` to
**Always allow** if desired; this does not bypass OpenKey approval.

Read fresh before an edit and supply its ETag. Put without an ETag is
create-only; stale ETags return `CHANGED`. Move requires the source ETag;
delete can also be guarded by one. Inspect every operation outcome and a
move's completed `steps` (`written`, `deleted`): an `ok` envelope can contain
partial failures. Report partial outcomes rather than replaying the batch.
`TIMEZONE_REQUIRED` requires setting the owner's timezone before writing.

Production uses 15-minute approval links. It requests up to 30 days for ordinary
grants; approvals that reach secrets or decryption last at most one hour and
are not renewed. The
connection approval also asks the owner for a 90-day renewal lease. Without
a lease, the grant ends at its signed expiry. A connection grant that no
longer renews needs a fresh connection approval. To stop renewal directly, open OpenKey Settings, go to
Renewing permissions and select Stop renewal. When OpenKey confirms that a
connection ended, the hosted server ends that MCP app's approvals, closes its
open streams and retires its key in the background. Reconnecting the MCP app
starts a new set of approvals.

The hosted server checks the account approval with the node when a client
connects or calls an authenticated tool. Successful checks are cached for up
to 30 seconds. A node response identifying a withdrawn account approval starts
a fresh connection approval; one identifying a withdrawn per-request grant
renews only that grant. Other node responses keep stored approvals available for
tool calls. `tinycloud_connect` reports `connected: true` only after a positive
check; when the node cannot confirm the account, it reports `connected: false`
without an approval URL and the caller retries shortly.
The MCP app's delegate key becomes eligible for idle retirement six days after the later of its
last verified approval and its last authenticated use accepted by the node.
The sweep starts one minute after startup and runs hourly while the service
is healthy. If an approval result cannot be recovered, the server retains the
delegate key and the request's time, and does not retire the key while the
request remains open. Only after the node confirms retirement does the server
remove the account's key, session, grants and open approval links. The node
then refuses further use and renewal. If the node cannot confirm retirement,
the server retains the account's state and retries. Retirement deletes exactly
these paths, under `.tinycloud/profiles/agent/`: `key.json`, `profile.json`,
`session.json`, `additional-delegations.json`, `auth-requests.json`,
`registry-cache.json`, `registry-sequences.json` with the `.metadata.json` file
beside each store, `delegation-binding-migration.json`, `pending/`, `.lock/` and
the owner record staged beside it; and under `.tinycloud/`: `native-grant.json`,
`connection.json`, `last-call`, `lease-exposures.json`, `profile-locks/` and the `retiring` fence,
with any atomic-write temporary of these files. The key goes next to last and
the fence last, so a removal that stops between them is finished by the next
sweep without asking the node again. Every other file in the account's state
directory, such as the owner's preference file `tc-apps.json` (the timezone),
is left in place. After idle retirement the same MCP app can reuse that preference.
Files left in a closed connection's directory do not move to a new connection.
The day-seven bound assumes the service and node are available and the sweep
can process the due holders within its schedule. A refusal, outage or
excessive backlog can delay confirmation.

HTTP integration tests cover approval renewal with an in-process node by
default. The additional local-node case uses a v1.21.0 node binary when
`TC_MCP_TEST_NODE` is set to its absolute path; otherwise that case is skipped.
The test starts and stops its own node process.
Use a node supporting `/session/retire` for the idle-retirement tests. To
exercise the scheduler on the same holder and a live control, set
`TC_MCP_TEST_CLOCK_NODE` to a debug node built with `renewal-test-clock`.
The test supplies a temporary clock file and loopback node configuration.

If the owner declines, stop rather than asking again in that conversation.

For larger questions, offer “a fast, searchable copy of your records” after
answering from KV when no copy is approved. It needs separate approval and is
optional; KV records remain the source of truth. New-layout copies use the
per-app database `xyz.tinycloud.tinyapps.<app>/index`. For a legacy app, pass
`layout: "legacy"` to query its shared `xyz.tinycloud.agent-data.index` database
in `default`; `entries` exposes full KV keys and an `app` column. Omitted layout
still means new. Both require read/write/schema authority. Writes sync an
authorized copy or mark changed kinds stale; queries rebuild stale kinds before
answering and return checked per-kind record counts. Concurrent marker changes
prevent a rebuild from claiming the copy is fresh.
`COPY_PARTIAL` is an `ok` result listing remaining kinds; the next query resumes.
A nonretryable `NODE_ERROR` with `error.details.reason: "copy_unavailable"`
requires node-team resolution. Answer from KV, do not retry in a loop or rename
the database to bypass the failure.

Each approved delegation is stored with the request it was checked against.
Replay verifies both compact UCAN and signed-login authority against that
binding. The binding is local profile data, not protection against someone who
can write the tenant's state directory and already holds the session key and
signed delegation.

Run the service with an encrypted persistent volume:

```bash
docker run --rm -p 3000:3000 \
  -e TC_MCP_PUBLIC_URL=https://mcp.example.com/mcp \
  -e TC_MCP_STATE_SECRET="$(openssl rand -hex 32)" \
  -e TC_MCP_INTROSPECTION_URL=<introspection endpoint> \
  -e TC_MCP_INTROSPECTION_CLIENT_ID=<client id> \
  -e TC_MCP_INTROSPECTION_CLIENT_SECRET=<client secret> \
  -v tinycloud-mcp-state:/var/lib/tinycloud-mcp \
  ghcr.io/tinycloudlabs/tinycloud-mcp:latest
```

Rate limiting is off by default. `TC_MCP_RATE_LIMIT=on` turns it on, in process memory
(a restart resets the counters; run one instance, or put a shared limiter in front).
Each OpenKey user gets a budget per tool class (connect 6/min, read 60/min, write 30/min,
each with a burst) and an overall 240 requests/min; an OAuth client gets a 6000/min
aggregate cap. A refused tool call is a retryable `RATE_LIMITED` tool error;
everything else is HTTP 429 with `Retry-After`. The numbers are starting points, not tuned:
override with `TC_MCP_RATE_LIMIT_{CONNECT,READ,WRITE,SUBJECT,CLIENT,IP}_PER_MINUTE`.
An override never raises a burst above its default, except `TC_MCP_RATE_LIMIT_IP_PER_MINUTE`:
above 60 it raises the address burst in proportion (120/min gives a burst of 40).

Per-client-address limits are off unless `TC_MCP_TRUSTED_PROXY_HOPS` is set to the
exact number of reverse proxies you run in front of the server (default `0`: off). The
client address is then that many entries from the right of `X-Forwarded-For`; a larger
number lets clients forge their address, a smaller one lumps clients together under a proxy's address. With address
limits on, a client address gets 60/min (burst 20) on the `/connect` approval route and for
bearer tokens on `/mcp`: every request that presents a token is charged before the token is
checked and refunded if it proves valid, so once an address has spent its budget on rejected
tokens, `/mcp` refuses valid tokens from that address too until it refills. Users behind one
shared egress address (ChatGPT's users share OpenAI's) share that budget. Behind a TLS
pass-through ingress, such as the Phala dstack-ingress, no proxy appends the client address
and the server never sees it, so `TC_MCP_TRUSTED_PROXY_HOPS` must stay `0` there.

Set `TC_MCP_OAUTH_METADATA_URL` for a self-hosted OpenKey issuer. The HTTP
endpoint, hosted or self-hosted, answers calls and CORS preflights from any
browser Origin: a call is authorized only by an OAuth access token for
`TC_MCP_PUBLIC_URL` in its `Authorization: Bearer` header (the server sets no
cookies), the `Host` header must match `TC_MCP_PUBLIC_URL` (a guard against
DNS rebinding), responses never allow credentials, and only
`WWW-Authenticate`, `Mcp-Session-Id` and `Mcp-Protocol-Version` are exposed to
scripts. There is no Origin allowlist to configure. The
default TinyCloud node is `https://node.tinycloud.xyz`.
The MCP server asks OpenKey's resource-server token introspection endpoint
(RFC 7662) about each access token before serving a call.
`TC_MCP_INTROSPECTION_URL` (the endpoint; HTTPS outside localhost),
`TC_MCP_INTROSPECTION_CLIENT_ID` and `TC_MCP_INTROSPECTION_CLIENT_SECRET` (a
registered confidential OpenKey client) are required, and the server does not
start without them. The OAuth metadata's `introspection_endpoint` is not used.
`TC_MCP_INTROSPECTION_AUTH_METHOD` is `basic` (default, `client_secret_basic`)
or `post` (`client_secret_post`). Only a 200 answer with `active: true` is
active, and only when its `sub` and `client_id` equal the verified token's and
its `aud` is a non-empty subset of the token's audiences that includes this
server's resource URL; any other `active: true` answer is treated like an
inactive one. A 200 answer with `active: false` is answered with 401
`invalid_token` and kept for that token. An active answer is reused for 30
seconds. A 401 from the endpoint (`invalid_client`) is logged once and refused
with 500 `server_error`. If OpenKey cannot be reached or answers otherwise
(429, 5xx, timeout), a call is served only when OpenKey itself answered that
same token active to this server within the last 60 seconds (and the token has
not expired), however long the token lives; every other
call is answered with 500 `server_error`.

The account owner can see the hosted MCP's delegation, and revoke it, on the
account site at https://account.tinycloud.xyz/delegations.

The OpenAI plugin portal's domain-verification token is public. `TC_MCP_OPENAI_APPS_CHALLENGE` holds it and the
hosted address serves it as plain text at `/.well-known/openai-apps-challenge`; unset or blank, that path answers 404.
To set it in production, add it as a literal line in `docker-compose.phala.yml`. It doesn't need a workflow secret.

`TC_MCP_BOOTSTRAP_DELEGATION_EXPIRY` (default `30d`) is the longest lifetime
the signed, server-bound connection request asks for. The owner chooses the
actual lifetime on OpenKey's approval screen, and it may be shorter. The
request is signed as standing access and offers a renewal lease of up to 90
days. It reads only the account's `spaces/` and `applications/` listings and
nothing that reaches secrets or decryption, so OpenKey shows the renewal box
ticked; the owner can untick it, and without it the grant ends at its signed
end and is approved again. Scoped (per-tool) task approvals that reach no
secrets or decryption ask for `TC_MCP_DELEGATION_EXPIRY` (default `30d`), are
signed as standing access and offer the same 90-day renewal lease, so OpenKey
shows the renewal box ticked. The approved lease is checked and admitted at the
node and stored with the grant in `additional-delegations.json`. A scoped
approval that reaches secrets or decryption (an encryption entry, or any entry
in a `secrets` space, such as `tinycloud_secrets_get`) asks for
`TC_MCP_SECRET_DELEGATION_EXPIRY` (default and maximum `1h`) with no purpose
and no renewal lease. A pending approval that was opened with a longer scoped lifetime, or
with an ask that no longer matches (another lease, or another purpose), is not
served or reused again; the next visit makes a new request. A scoped one is
also never collected. Standalone default for
`TC_MCP_APPROVAL_TTL_SECONDS` is `300`.
Production `docker-compose.phala.yml` sets `TC_MCP_DELEGATION_EXPIRY=30d`,
`TC_MCP_SECRET_DELEGATION_EXPIRY=1h`,
`TC_MCP_BOOTSTRAP_DELEGATION_EXPIRY=30d` and `TC_MCP_APPROVAL_TTL_SECONDS=900`;
the container command above does not inherit the compose settings.

Use one service replica with the filesystem store. Multi-replica deployments
require a shared transactional state provider, which this release does not
include.

TinyCloud production uses `docker-compose.phala.yml`. The manual
`Publish hosted MCP image` workflow publishes an exact package-version image
and deploys that image to the `tinycloud-mcp` Phala CVM. Its `production`
environment requires `PHALA_CLOUD_API_KEY`, `CLOUDFLARE_API_TOKEN`, a stable
32-byte-or-longer `TC_MCP_STATE_SECRET`, `TC_MCP_INTROSPECTION_CLIENT_ID`,
`TC_MCP_INTROSPECTION_CLIENT_SECRET`, and `TC_MCP_NATIVE_SERVICE_CREDENTIAL`. The
Better Stack source token `BETTERSTACK_SOURCE_TOKEN` is optional: without it the
log shipper idles and the deploy is not blocked.

`TC_MCP_MUSE_CHALLENGE` is optional and public: Meta's Muse domain-verification
token, either the bare token or the whole `muse-challenge=<token>` line. When it
is set, `GET /.well-known/muse-challenge/<token>` answers 200 `text/plain` with
`muse-challenge=<token>`, without sign-in; any other token, or no variable, is
not found. In production set it as the GitHub variable `TC_MCP_MUSE_CHALLENGE`
(repository or `production` environment) and run the workflow; it is sent only
when set, and the deploy then checks the URL answers.

The workflow writes a mode-`0600` complete application environment file from
the production values and uses that same file for Phala's encrypted environment
update and image deploy. The update preserves existing `allowed_envs` names and
adds the deploy keys; it does not send a name-only patch. The Phala control-plane
credential is not included in the application file or logged, and the existing
state secret is reused unchanged.

The workflow fails, before building or deploying, unless the `tinycloud-mcp` CVM
runs the production OS image pinned in `PHALA_OS_IMAGE` / `PHALA_OS_IMAGE_HASH`
(`dstack-0.6.6`), or a dev image whose hash is listed in
`.github/scripts/phala-dev-os-allowlist.txt` (today only `dstack-dev-0.5.12`) and
that passes a fresh check in the same job: `download.dstack.org` serves
`mr_<hash>.tar.gz`, and `sha256sum sha256sum.txt` of the extracted archive equals
`<hash>`, and every file it lists matches (`sha256sum -c`). An unknown dev hash,
a missing field, a failed fetch or a hash mismatch
fails closed. The allowlist is changed only by a reviewed PR. The logic is
`.github/scripts/phala-os-guard.sh`, tested by
`.github/scripts/test-phala-os-guard.sh` (the preflight job runs it first). The
workflow checks again after the deploy. If the check fails, do not change the OS
to match the pin: find out why the CVM moved, and if the move was intended,
update the pin from a read-back of the CVM in a reviewed PR.

The one OS change the workflow makes is the move named in `PHALA_OS_SWITCH_FROM` /
`PHALA_OS_SWITCH_FROM_HASH` (today `dstack-0.5.15` to `dstack-0.6.6`). A CVM on
exactly that previous image passes the check before the deploy. The deploy then
installs the new pre-launch script first and, only after that, asks Phala to
move the CVM to the pinned image and waits until it runs it
(`.github/scripts/phala-os-switch.sh`, tested by
`.github/scripts/test-phala-os-switch.sh`). Phala moves a CVM forward only: once
on dstack 0.6.x it cannot go back to 0.5.x. The `mcp-state` volume carries over.

Every deploy sends `.github/scripts/phala-prelaunch.sh` as the CVM's pre-launch
script. It is Phala's official script v0.0.22 from
`Dstack-TEE/dstack-examples` (`phala-cloud-prelaunch-script/prelaunch.sh`), kept
byte for byte; the test checks its sha256
(`c452d7122315255914858880fa3d7931f965f57d04631ead4b7164736bcd0765`). Update it
only by copying a newer official release and its hash in a reviewed PR.

The compose file also runs a Vector sidecar that sends the container's stderr to
the private `tinycloud_mcp` Better Stack source as a small fixed set of events.
The Vector configuration is embedded in `docker-compose.phala.yml` (the only
file Phala deploys) and is tested by `packages/mcp/log-shipper/test-shipper.sh`,
which the `MCP log shipper` workflow runs. Only a fixed set of event names and
typed fields is forwarded; each tool, code, reason, stage and detail is one of
the known values, otherwise `other`. Lines that do not match are counted
(`mcp_logship_dropped_total`), not forwarded. Per-minute counts of each event
(`mcp_logship_event_total`) show when the forwarding cap applied, and
`mcp_logship_heartbeat` marks the shipper as running. Logs are best effort: a
missing row means the log status is not available, not that nothing happened.
The allowed events and fields are listed in
`packages/mcp/log-shipper/fields.json`, a copy of the central logging field list.

The `dstack-ingress` service (TLS for `mcp.tinycloud.xyz`) does not use the
image's nginx access log, which recorded the client address, the full request
line (a whole `/connect?state=…` approval link), Referer, User-Agent and
X-Forwarded-For in an unrotated file. Its `command` in the compose file removes
that log and the error log file and writes one JSON line per request to stdout:
known method, route class (`<other>` for a path not in its map), known protocol,
status, bytes and timings. Request errors are not logged; the status shows them.
nginx's messages about itself stay on stderr. The container's
Docker log is capped at 3 × 10 MB. When the server adds a route, add it to the
map in the compose file. `packages/mcp/ingress/test-redacted-logging.sh`,
run by the `MCP ingress logging` workflow, runs that command against the pinned
image and fails if an approval link, token, header or client address reaches the
container's output or a log file (TC-4260; the node's ingress has the same rule,
TC-970).

### Post-deploy knowledge smoke

After the `mcp-image.yml` deploy of `tinycloud-mcp` is live, QA runs the
repo-kept script with throwaway E only (never a personal account). Clarissa's
verified `.address-E` must already exist; both files must be owned by the
current user, mode `0600`, and resolve under `~/scratch/`.

```sh
export TC_QA_PASSKEY_FILE=\"$HOME/scratch/tc1384/qa/.passkey-E.json\"
export TC_QA_EXPECTED_ADDRESS_FILE=\"$HOME/scratch/tc1384/qa/.address-E\"
export TC_QA_EXPECTED_ADDRESS_PREFIX=0x889E
export TC_QA_PLAYWRIGHT_MODULE=\"$HOME/scratch/openkey-smoke/node_modules/playwright\"
CHROME_PATH=\"$HOME/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome\" node scripts/hosted-mcp-smoke.mjs --dry-run
CHROME_PATH=\"$HOME/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome\" node scripts/hosted-mcp-smoke.mjs --expect-apps 1 --require-read
```

Run from the js-sdk repository root after the deploy lead confirms production
is live. `--base-url` defaults to `https://mcp.tinycloud.xyz` (HTTP only for
localhost). Omit `--expect-apps` when no sample-app knowledge is installed;
the empty/no-grant case is marked `PASS-WITH-NOTE` because read was not
exercised. `--expect-apps N` requires at least N apps; `--require-read` fails
instead of accepting an unexercised read. With an app, the script reads its
first concept or its index. It verifies the full signed-in owner address
against Clarissa's file before any MCP tool call, the complete read-only
knowledge descriptions, response shapes, and OAuth cleanup. It prints only
counts and PASS/FAIL/PASS-WITH-NOTE lines. Test offline:
`node --test scripts/hosted-mcp-smoke.test.mjs`.

One run holds an atomically published per-QA-account lock (including cleanup)
in the system temp directory. `TC_QA_LOCK_DIR` overrides that directory for
isolated offline tests; stale holders are checked against PID, Linux process
start time, and their recorded deadline. `--timeout-s` defaults to 300
seconds, then interrupts work, attempts bounded cleanup, and exits.
SIGINT/SIGTERM use the same cleanup.
Exit codes: `0` pass (including explicit notes), `1` assertion/cleanup fail,
`2` invalid options/config or unavailable lock directory (one-line error
with its directory name only), `3` another run holds the lock, `4` deadline,
`130` SIGINT, `143` SIGTERM.

Cleanup drains in-flight OAuth registration/token exchange responses for up
to five seconds before deleting the dynamic client and revoking the token.
An unknown issuance outcome, including a malformed registration response, is
a cleanup failure, never reported as an absent or confirmed client. A missing
revocation endpoint is a failure unless `--allow-unrevoked` is explicitly
supplied; that mode reports the outstanding token. A client without
registration management is reported as outstanding. Hosted
TinyCloud delegations themselves have **no MCP-side revoke route** (TC-1156);
they expire on the server's configured lifetime. OAuth revocation does not
revoke them.

### Local stdio

```bash
npm install --global @tinycloud/cli @tinycloud/mcp
```

Configure a local stdio server in your MCP client:

```json
{
  "mcpServers": {
    "tinycloud": {
      "command": "tinycloud-mcp",
      "args": ["--profile", "default", "--allow-owner-profile"]
    }
  }
}
```

The selected profile is fixed for the life of the process. Restart the server
to select another profile.

## Tools

Hosted mode adds to the local data tools
`tinycloud_connect`, `tinycloud_apps_context`, `tinycloud_apps_read`,
`tinycloud_apps_write` and `tinycloud_apps_query`, and omits
`tinycloud_secrets_status`, `tinycloud_share_email` and `tinycloud_auth_import` (local/stdio only):

- Local and authorization state: `tinycloud_status`,
  `tinycloud_auth_status`, `tinycloud_auth_capabilities`
- Exact permission flow: `tinycloud_auth_request`, `tinycloud_auth_import`
- Explicit reusable read consent: `tinycloud_auth_read_scope`
- Complete bounded KV/SQL delivery and provenance: `tinycloud_read`
- Account discovery: `tinycloud_account_spaces_list`,
  `tinycloud_account_applications_list`
- Bounded KV CRUD: `tinycloud_kv_list`, `tinycloud_kv_get`,
  `tinycloud_kv_head`, `tinycloud_kv_put`, `tinycloud_kv_delete`
- Installed apps' knowledge (`<app_id>/knowledge/` in the `applications`
  space): `tinycloud_knowledge_list` lists the apps that have a bundle with
  their concept files; `tinycloud_knowledge_read` reads an app's index, or one
  concept with its frontmatter parsed. Read the index first and open only the
  concepts the task needs. These are not the `tinycloud_apps_*` personal-record
  tools.
- Bounded SQLite: `tinycloud_sql_schema_inspect`, `tinycloud_sql_query`,
  `tinycloud_sql_execute`
- Delegated secrets: `tinycloud_secrets_get`, `tinycloud_secrets_status`
  (the status tool is local/stdio only)
- Share with one email address: `tinycloud_share_email` (local/stdio only)

`tinycloud_share_email` encrypts a text file (`content`, `filename`) and shares it
with one email address (`recipient`; `expiresInSeconds` is optional, 120 seconds to
30 days, default 7 days). Only the person who proves that address through the
OpenCredentials issuer can open it, and TinyCloud emails them the invitation. The link
is never returned. When the session cannot decrypt, the first call returns
`authority_required` with an OpenKey approval link for one key for this invitation (it
lasts at most a day); after the owner approves, call the tool again with the same input.
If the invitation cannot be delivered the share is revoked: `delivery: "failed"`
with `revoked: true`, or `revoked: false` and the `shareId` for the owner to stop it.
The permission it needs lets the agent save, read and delete files under the owner's `shares/` folder, so it can change or delete the owner's other shares and see their encrypted copies, but it can't open them. Run the server on a dedicated publisher profile signed in with OpenKey: a delegate-session (agent) profile, one made by importing an owner's grant, is not supported (the CLI's `share publish --to` fails on it with `AUTH_REQUIRED`). Every share is recorded in the owner's share history: `tinycloud share list` shows it and `tinycloud share revoke <id>` ends it. Domain and DID recipients are not supported.

`tinycloud_secrets_status` is read-only and never signs in. It uses only the
profile's stored session and reports, without reading any value, whether each
named secret is `ready`, `pending` (with a Secret Manager `/request` setup
link), or `consent_required` (no permission request is saved). When it cannot
proceed, `error.details.recovery` names the next step: `sign_in` carries the
persistent `tinycloud --profile <P> auth login ...` command to run in a terminal, and
`complete_migration` carries `tool: "tinycloud_auth_capabilities"`, which you
call once before retrying status.

A missing secret's `setup` is the canonical Secret Manager `/request` link
(`{url, names, scope?, owner, action: "add_secret"}`).

MCP advertises JSON Schema 2020-12 inputs and results, compatible with the
official v2 client's default validator. The shared operations catalog remains
Draft-07 for non-MCP consumers; MCP projects its equivalent schemas without
modifying that catalog or requiring a client-side validator override.

Results use canonical structured envelopes with `ok`, `authority_required`,
`setup_required`, or `error` status. Generic data operations plan authority for
the exact space and key, prefix, or database supplied by the caller; apps use
the records-prefix exception described above. Missing authority returns an
exact, resumable request instead of widening access.

Hosted text blocks contain the status and canonical JSON so clients that ignore
`structuredContent` can read the result. Successful `tinycloud_secrets_get`
values remain structured-only. Read-only and personal-record context/query results
exceeding 100,000 characters return a nonretryable SQL/KV size error. Oversized
generic GET/query results identify `tinycloud_read` as the complete-delivery
path when that tool is bound; other results retain narrowing guidance.
Canonical write outcomes are never cut off by this cap,
so a completed record write is not misreported as a retryable failure.
Call logs contain only tool name, outcome code, duration and successful replayed
grant count—never keys, values, catalog text, SQL or parameters.

KV and SQLite HTTP authorization refusals are nonretryable structured errors:
plain 401 is `AUTH_REQUIRED`, 403 is `PERMISSION_DENIED`, and 401 naming a
validated missing capability is `PERMISSION_DENIED` rather than a request to
sign in again. Node/transport failures such as HTTP 502 remain retryable
`NODE_ERROR` (except uncertain SQL mutations, which must not be blindly retried).
The node's response text and capability metadata are not returned in MCP errors.

KV values support text, JSON, and lossless base64 content. Conditional replace
and delete use the strong ETag returned by `tinycloud_kv_head`. SQLite queries
are read-only and bounded; SQL execution accepts one parameterized `INSERT`,
`UPDATE`, or `DELETE` and requires explicit acknowledgement that the delegated
SQL write capability is database-wide.

## Sign in

Run `tinycloud onboard` once, then start
`tinycloud-mcp --profile <that profile> --allow-owner-profile`. MCP tools can
then create exact permission requests and import the request-bound
delegations. Requests and imports persist, so approval and retry can happen in
separate processes.

Each imported delegation is stored with the request it was checked against.
Every tool call reinstalls a stored compact-UCAN delegation only when its
signed capabilities fit inside that request, so a delegation broader than its
binding is refused before it is activated. `tinycloud auth import` of an artifact
with no request binds the delegation to exactly its own signed capabilities.
Delegations stored by earlier releases are bound once, the same way, by the
first command that restores the profile's session; after that, a record
without a binding (from an older release or pasted into the profile) installs
nothing until it is imported again. The binding is local profile data: it does
not stop someone who can write the profile directory. See the CLI skill's
`AUTH.md` for the full rules.

Owner-profile data execution is disabled by default. It requires both an
explicit owner profile and `--allow-owner-profile`.

## Documentation

- [TinyCloud MCP setup and tool reference](https://docs.tinycloud.xyz/cli/mcp)
- [Access and explore my TinyCloud](https://docs.tinycloud.xyz/guides/access-and-explore-my-tinycloud)
- [Agent-readable documentation index](https://docs.tinycloud.xyz/llms.txt)

Secret values are excluded from TinyCloud text output, logs, errors, request
files, delegation files, and generated artifacts. MCP hosts may retain
structured tool results in their own transcripts, so use a client and retention
policy appropriate for secrets.

