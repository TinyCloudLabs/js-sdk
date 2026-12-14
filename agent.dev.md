# Agent Development Notes

This document gives coding agents enough local context to work in the TinyCloud JavaScript SDK
monorepo without guessing about repo boundaries, test expectations, or cross-repo API impact.

## Project Context

`TinyCloudLabs/js-sdk` contains the TypeScript SDK packages, WASM-backed SDK bindings, CLI, demos,
documentation, and integration tests used by TinyCloud applications.

Important areas:

- `packages/sdk-core`: shared SDK logic and service abstractions.
- `packages/sdk-services`: service-level APIs used across SDK surfaces.
- `packages/web-sdk`: browser-facing TinyCloud SDK.
- `packages/node-sdk`: Node/Bun-facing SDK used for server-side and integration test paths.
- `packages/sdk-rs`: Rust/WASM support packages for web and node targets.
- `packages/cli`: CLI package.
- `packages/replica`: durable read-only local KV replicas over `tinycloud.kv/sync` (engine,
  contracts, signed-grant parser, SQLite store). Keep it free of `@tinycloud/web-sdk` and
  `@tinycloud/node-sdk` imports; the browser worker build (TC-19) depends on that.
- `apps/*`: demos and examples, including OpenKey-related examples.
- `tests/node-sdk`: integration tests against a real TinyCloud Node server.

API compatibility is cross-repo. If SDK behavior changes request/response shapes, capability
construction, auth flows, feature detection, or client-visible errors, check whether TinyCloud Node
also needs a matching PR.

## Related Repositories

- `TinyCloudLabs/tinycloud-node`
  - Local path in the tinycloud-dev workspace: `repositories/tinycloud-node`.
  - Rust server that implements the protocol APIs this SDK calls.
  - SDK API/interface changes should normally be tested against the node path, and TinyCloud Node
    changes that affect clients should have a corresponding SDK PR.
- `TinyCloudLabs/openkey`
  - Local path in the tinycloud-dev workspace: `repositories/openkey`.
  - Authentication/product repo with OpenKey examples and TinyCloud/OpenKey integration concerns.
  - Check this repo when SDK changes affect OpenKey auth, sign-in, passkeys, OAuth, or identity
    integration flows.

## Build And Testing

Install dependencies with Bun from the repo root:

```bash
bun install
```

Common checks:

```bash
bun run build
bun run lint
bun run test
```

Package-focused commands:

```bash
bun --cwd packages/node-sdk run build
bun --cwd packages/web-sdk -c
bun --cwd packages/sdk-core -c
```

Run SDK node integration tests against a local TinyCloud Node:

```bash
cd ../tinycloud-node
TINYCLOUD_STORAGE__DATADIR="$(mktemp -d)/data" \
ROCKET_ADDRESS=127.0.0.1 \
ROCKET_PORT=9000 \
cargo run -p tinycloud-node --bin tinycloud
```

Then, from this repo:

```bash
cd tests/node-sdk
TC_TEST_SERVER=http://127.0.0.1:9000 bun test
```

For TinyCloud Node API/interface changes, write SDK tests against the node path. Web SDK coverage is
optional for some changes, but recommended when browser clients can reach the behavior.

Use changesets for package-facing changes that need release notes or version bumps:

```bash
bun changeset add
```

Changesets describe compatibility: for stable packages, use `major` for incompatible public API changes with migration notes, `minor` for compatible features and `patch` for compatible fixes. Preparing a major changeset is permitted before release approval. Never label a breaking stable API change as minor to pass CI.

The PR guard's `prepare-pr` mode allows major changesets while requiring the existing sign-off for actual major version bumps. Release, beta and stable modes still require maintainer sign-off before versioning or publishing. The sign-off is an empty `approve-major-release: <package>` commit. A maintainer writes it, or an agent writes it for a major that Sam approved on a TinyCloud One Feed card; the agent's commit carries `Feed-Card: <card id>` and `Feed-Response: <response id>` trailers naming that approval, and a commit with a `Feed-Card:` trailer but no well-formed `Feed-Response:` approves nothing. Agents write no other approval markers. The sign-off is not cryptographic proof of authorship; reviewers check the recorded card.

Every changeset a PR adds or modifies needs a line that starts `Details: TC-<number>` (several
tickets: `Details: TC-1, TC-2`); the `Changeset details` check fails the PR otherwise. It becomes
the ticket line in the package CHANGELOG. `.changeset/README.md`, `config.json` and `pre.json` are
exempt, as are the `dependabot-*.md` changesets that `dependabot-changeset.yml` generates.

## Releases (stable only, scoped)

`master` is out of pre mode: there are no betas and no `.changeset/pre.json`. A push to `master` runs
the Release workflow, which versions and publishes plain stable versions on the `latest` dist-tag for
**only** the packages listed in `.github/release-scope.json`:

- `enabled` is the only switch of this workflow. While it is `false` a push releases nothing (the
  `Release gate` job stops the run). The break-glass `raw-publish.yml` and `manual-release.yml` were
  retired (TC-4123); the only off-master path is the SHA-bound `courier-stable-stage.yml` route (sealed
  plans, `staging` dist-tag only). Flipping `enabled` is a maintainer decision, never an agent's.
- `packages` is the release scope. Every other workspace package keeps its version, CHANGELOG and
  pending changesets. A changeset that names both kinds is split at release time: the in-scope lines
  are consumed, the rest is written back as a pending changeset with the same text. To release another
  package, a maintainer adds it to `packages` (its manifest version must be its last stable release, so
  its pending changesets produce the next version) in a reviewed PR.
- `baselines` is a go-time input: for every package in `packages`, the newest stable version npm has,
  equal to its manifest version. Stable versions published from another commit since (the Courier
  route's 0.8.1, a TC-4082 patch) must be re-baselined into the manifests, their internal pins and
  `baselines` together, before the release; otherwise the run is refused (`baselines are not what npm
  has`). A changeset for such a package that master still carries is consumed once, by the release
  after the baseline (courier 0.8.1 -> 0.8.2), never by a second publish of the same slot.
- `expect` (optional) locks the exact inventory of one release: `{ "<name>": "<version>" }`. The run
  fails before pushing unless exactly those versions come out. A successful run rewrites `baselines` to
  the versions it released and clears `expect`.
- A planned version that npm already has is refused before anything is committed or published: a
  version slot is immutable, whatever bytes are in it.
- `scoped-version.mjs` runs `changeset version`, puts every out-of-scope package back (a dependent bump
  is not a release; its pins on in-scope packages follow the new versions), and refuses the result
  unless every in-scope bump is a stable, same-major increase and no in-scope package requires a
  prerelease of a package outside the scope. `node .github/scripts/scoped-version.mjs plan` shows what
  the next release would do, in a throwaway copy of the tree (it needs `bun install` first).
- Provenance and publishing see only the packages the release commit versioned
  (`RELEASE_SCOPE_FILE`): a version staged earlier from another commit is never republished or judged
  against master's source, and a held package can never be published from this checkout.

Release runs queue and never cancel each other. Each run pushes its version commit
(`chore: release stable packages [skip ci]`) to `master` and then publishes from that commit; if
`master` moved first, the run fails without publishing and the next run releases the changesets.
Before publishing, it fails if npm's copy of any released version was published before the commit that
set that version (TC-1095). The fix is a new changeset for that package, so the next run bumps past the
stale version. A run also refuses to start while `master` has stable versions npm lacks (a release that
did not finish publishing); dispatch the Release workflow with `resume: release` to publish exactly
those versions from their release commit.
npm can accept a publish and show it only much later (`@tinycloud/web-sdk`: 17 min to 2 h 25 min,
TC-1457). The publish step records the versions npm accepted as `tinycloud-npm-accepted:` lines in the
run's log. After the 30-minute budget, `Confirm npm has every released version` treats an accepted version
that is still not visible as a warning and a pending marker, not a failure. The next run's pre-publish
reads earlier Release runs' logs (read-only, `actions: read`) and stops, rather than publish the same
version number from newer code, when a version is missing from npm but an earlier run accepted it. It
names that run; wait until `npm view <name>@<version>` answers, then push to `master` again, or bump the
package with a changeset. A version no run accepted is published from HEAD as before.
The warning holds only while no released version requires the pending one. `npm publish` moves each
package's dist-tag at once, so a published package that requires a pending (or missing) internal version
fails `Confirm npm` red: installing it by tag fails with ETARGET (`@tinycloud/web-sdk@beta` →
`web-sdk-wasm@1.7.7-beta.0`, 2026-10-20). The failure prints a "tag back" `npm dist-tag add` command
(to the version pre-publish recorded) and a "roll forward" one; a maintainer runs them by hand. CI never
moves dist-tags.

Runbook: **`Confirm npm has every released version` warns "pending" → wait; never re-run; never use
`resume: release` while the original run's versions may still be accepted.** If it fails because a
package requires a version npm does not show, hold merges; wait for the dependency or run the printed
tag-back command, then roll forward once `npm view <dependency> version` answers. The pre-publish check
runs before the push, so a stop there leaves `master` and the pending changesets untouched; push to
`master` again once npm shows the version.

Stable-release installs use the committed lockfile before selecting a release and during recovery.
Only a newly versioned release may refresh it: an unfrozen recovery install can rewrite workspace
version metadata and make the immutable release checkout fail the clean-tree publishing guard.

### Courier stable staging route

`Courier stable staging` (`courier-stable-stage.yml`) is a dispatch-only route that stages approved stable
packages under the npm dist-tag `staging` only, from sealed plans in
`.github/scripts/courier-stable-stage-plans.json` (script: `.github/scripts/courier-stable-stage.mjs`). It leaves
`changesets.yml` and pre mode alone and shares the `release` concurrency group. The only input is a plan id;
the script rejects anything that is not a key of the policy file, so no dispatcher chooses code, branch, package,
version or tag. A new plan is a reviewed JSON-only change.

A plan names: `base` (the approved beta commit, e.g. `a0b24da8…`, not master), `sourceSha` (the reviewed source:
the base itself, or a reviewed backport on it), `releaseSha` (the version-only commit: sole parent `sourceSha`,
changes only the plan's package manifests and `bun.lock`), `expectedDelta` (the exact path list
`base..releaseSha`), the packages with `from`/`stable` versions, and exact external `pins`. `releaseSha` and
`expectedDelta` are `null` until sealed; a plan with `null` refuses to run (`courier-0.8.1` is closed this way
until its release commit exists).

Make the release commit locally and deterministically: in a clean checkout of `sourceSha`, run
`PLAN=<id> node .github/scripts/courier-stable-stage.mjs prepare edit`, settle the lockfile with `bun install`
(repeat until `bun.lock` is unchanged), then `… prepare commit` (fixed identity, dates and message, so the same
tree always yields the same sha). A maintainer pushes it to a release ref (e.g. `release/stable-0.8.0`; no workflow
triggers on such a ref) and seals the sha and delta in the plan through a reviewed PR. No workflow builds or
pushes it.

The build job (no secrets) checks the route head and release commit, checks out the release commit, installs
with `--frozen-lockfile`, builds the plan's packages through turbo and packs. The stage job (the only one with
`NPM_TOKEN`) re-verifies the tarballs against the plan at the route commit, fills the release commit's package
directories with them, re-packs each to exactly the verified bytes, and publishes the directory with
`--tag staging --ignore-scripts` in dependency order. Publishing from the release checkout makes npm record
that commit as `gitHead`; the job fails if the registry's record differs. It never moves `latest`, never writes git
tags or GitHub Releases, and pushes nothing. It runs only when dispatched on `master` at a commit master contains.

## Debugging

- Confirm `TC_TEST_SERVER` points at the node instance you intend to test.
- Use a fresh TinyCloud Node data directory for integration tests when storage or auth state could
  affect results.
- Check the SDK client's host, prefix, DID, and space id before assuming the node is wrong.
- For delegation bugs, test both owner access and delegated access through the SDK path.
- Keep node logs, SDK test output, and browser/app logs separate so failures can be tied to one
  layer.
- Never print or commit real private keys, tokens, OAuth secrets, deploy keys, or production env
  values.

## Additional Context

- Keep changes narrow and package-local when possible.
- Public SDK behavior needs compatibility thinking: TinyCloud Node behavior, examples, docs, and
  package release notes should move together.
- API/interface changes should have a corresponding TinyCloud Node PR when the server contract must
  change.
- OpenKey-facing auth or identity changes should be checked against the OpenKey repo and examples.
- When agent-facing context changes, update this document's additional notes and append a concise
  entry to `agent.changelog.md` so future agents can see what changed and why.
- PR descriptions should list cross-repo dependencies, node/API implications, tests run, and any
  required changesets.
- Share publishing never creates the share key and never requests
  `tinycloud.encryption/key.create`: it encrypts to the deterministic
  `share/<id>` key's public key (unauthenticated GET), and the node records the
  key when the share policy is registered. The `<network>/share/` manifest
  prefix accepts `decrypt` only; `key.create` remains for `apps/` keys via
  `manifest.keys`.
- The public ChatGPT candidate is `/chatgpt/mcp`, not the broad `/mcp` service.
  Tool bindings are public opt-in; keep recovery-tool mapping restricted to the
  selected surface. Public approvals/state are separate and require matching
  OpenKey audience and exact web callback registrations. Context/query mutate
  timezone/derived data and are not read-only. Query responses remain bounded;
  canonical write outcomes must not be truncated. Package/review state lives
  under `packages/mcp/plugin`. Default-branch merges and deployment require
  explicit owner approval; never enable auto-merge or bypass that gate.
- `/claude/mcp`, `/grok/mcp` and `/muse/mcp` are the same restricted surface as
  `/chatgpt/mcp`, one address per assistant directory (`RESTRICTED_ADDRESS_PREFIXES`
  in `packages/mcp/src/http.ts`). Each is its own OAuth audience with its own
  approval route and tenant state. A new prefix needs the matching OpenKey
  audience and exact callback, and the connector's token-status client
  registered for the new resource, before it can serve a request. A change one
  directory's review asks for goes on that address only: `/claude/mcp` repeats
  each tool's title as `annotations.title` (`ANNOTATION_TITLE_PREFIXES`), and
  the other addresses' `tools/list` must stay byte-identical.
- TC-2393's hosted-client requirements and source/live evidence are in
  `packages/mcp/plugin/client-compatibility.md`. Keep custom connection support
  separate from official-directory acceptance; metadata is not authenticated QA.
- Hosted personal apps live in `packages/operations/src/operations/apps.ts` and
  `src/tc-apps/`. The published skill is pinned under `src/tc-apps/vendor/`;
  update it with `bun scripts/sync-tc-apps-rules.ts`, then
  `bun run generate:operations-mcp`. Generation/checking is offline thereafter.
- Personal apps retain their existing layout (`src/tc-apps/layout.ts`). New apps
  use space `applications`, keys `xyz.tinycloud.tinyapps.<app>/`, discovery entry
  `xyz.tinycloud.tinyapps.catalog/<app>/entry`, and SQL copy `<root>index`.
  Existing legacy apps remain readable and writable in space `default` under
  `xyz.tinycloud.agent-data/`; context reuses their existing grants without
  requiring new-space approval. This restores access after the TC-2416 cutoff;
  never silently migrate records or create a new-layout replacement for a known
  legacy app. A readable new discovery entry selects that layout over its legacy
  namesake. Query accepts `layout: "legacy"` for the shared
  `xyz.tinycloud.agent-data.index` copy; omission still selects the new layout.
  Legacy SQL keys are full KV keys and `entries` includes `app`; new copies use
  app-relative keys. The migration tool stays removed. New-layout approvals
  retain their per-app boundaries in `applications`; legacy permissions retain
  the original legacy-root scope.
- The rules generator adapts the CLI examples to MCP write inputs: keep the
  vendored CLI attribution intact. MCP put/move values omit top-level `by`,
  including edits of read-back records and catalogs. Keep this restriction
  expressible in the generated JSON Schema; stored/read-back records retain `by`.
- Personal-app context can bundle one app's folder and the app list via `app`
  and `access` (`change` by default, or `read`). A generic change bundle grants
  catalog-root get/list, get/put only on `xyz.tinycloud.tinyapps.catalog/<app>/entry`,
  and CRUD on that app's folder. Never grant catalog-root put. Omitting `app`
  retains per-call approvals; read access never adds discovery-entry writes.
  Reads reuse an existing read-only folder grant.
  Catalog slugs are handled before generic app-id validation: Health Log bundles
  app-list read and its exact database read/write; Recipes bundles app-list and
  knowledge reads and learns its database from the notes. Both support read-only
  access; Recipes never requests writes. Catalog grants stay in applications.
  Previously signed catalog-wide grants remain valid and reusable until revoked
  or expired; narrower requests do not retroactively narrow them.
- Hosted MCP passes its configured public origin as ordinary OpenKey
  `requesterOrigin`; the prepared SIWE domain and consent label use that host.
  This is caller-reported attribution, not verified app identity or a signed
  manifest. Deploy matching OpenKey API/web support before the MCP change,
  only with owner authorization. Approval reasons say TinyCloud connector,
  describe each scope's actual actions, and do not change vendored CLI skills.
- Never add a response `deadlineMs` to personal-record writes: deadlines abandon
  work rather than cancel it. Preserve per-op outcomes after any committed write,
  including a failed derived-copy upkeep.
- Generic retrieval lives in `packages/operations/src/operations/read.ts` and
  `read-scope.ts`. Explicit subtree/database consent uses the existing
  request-bound approval kernel; GET/HEAD must never broaden implicitly.
  `tinycloud.read` reacquires bounded KV/SQL data for each digest-bound page.
  Continuations bind host, source owner, canonical locator/query, hash and
  length, never sender credentials. Recipient authority remains independent.
  Preserve byte-exact KV vs derived SQL provenance and fail closed on changes.
  Keep these private tools out of the public ChatGPT binding set; native read
  exposure must remain inside the existing signed grant ceiling.
- Meals, food, calories, body weight and recipes are not generic personal
  records: the rules route them to Health Log and Recipes through the generic
  knowledge and SQL tools. The routing table is extracted from the vendored
  `TINY-APPS.md`; the statements in `src/tc-apps/preamble.ts` (`HEALTHLOG_*`)
  mirror the pinned Health Log schema (`packages/cli/src/lib/apps-install.healthlog.schema.sql`)
  and are checked against the generic SQL tools' input schemas in
  `apps.catalog.test.ts`. "Not installed" is detected from the first query: a missing
  database or table is `NODE_ERROR` with `details.reason: "sql_database_missing"`
  (operations/src/operations/sql.ts). Drop that step when onboarding grants
  the schema for catalog apps (TC-2430).
- A surface that does not register the catalog apps' tools (`CATALOG_APP_TOOLS`
  in `packages/mcp/src/tools.ts`; today the restricted addresses) neither offers
  nor accepts a catalog slug: `tinycloud_apps_context`'s `app` description omits
  them, and `app: "healthlog"` or `"recipes"` is answered before the kernel with
  `INPUT_INVALID`, `details.reason: "catalog_app_unavailable"` and the tiny-app
  link, so no approval is planned. `/mcp` and `operations.json` are unaffected.
  Keep the catalog section in the rules those addresses return: it is what makes
  an assistant give the app link for a new meal or body-weight request instead
  of creating a generic app for it.
