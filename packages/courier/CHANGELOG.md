# @tinycloud/courier

## 0.17.17

### Patch Changes

- Updated dependencies [bcf18b9]
  - @tinycloud/sdk-core@3.43.3
  - @tinycloud/node-sdk@3.43.3

## 0.17.16

### Patch Changes

- Updated dependencies [a608c60]
  - @tinycloud/node-sdk@3.43.2

## 0.17.15

### Patch Changes

- @tinycloud/node-sdk@3.43.1
- @tinycloud/sdk-core@3.43.1

## 0.17.14

### Patch Changes

- Updated dependencies [29df917]
  - @tinycloud/sdk-core@3.43.0
  - @tinycloud/node-sdk@3.43.0

## 0.17.13

### Patch Changes

- Updated dependencies [1871f48]
  - @tinycloud/share-envelope@1.9.0
  - @tinycloud/node-sdk@3.42.2
  - @tinycloud/sdk-core@3.42.2
  - @tinycloud/share-sdk@1.9.3

## 0.17.12

### Patch Changes

- f095e14: Courier's help and README explain what happens when a local wake fails, and how long a room message can be. The error for a message that is too long gives its length and says what to do.

  Details: TC-4931, TC-2807

## 0.17.11

### Patch Changes

- Updated dependencies [8572fc6]
  - @tinycloud/share-sdk@1.9.2
  - @tinycloud/node-sdk@3.42.0
  - @tinycloud/sdk-core@3.42.0

## 0.17.10

### Patch Changes

- Updated dependencies [b311bc1]
  - @tinycloud/node-sdk@3.41.0

## 0.17.9

### Patch Changes

- b85e2a6: Preserve bytes from redirected stdin files when running under Bun. Empty input remains valid for commands that accept it.

  Details: TC-4887

## 0.17.8

### Patch Changes

- b9fe8c3: When Courier can't write to its mailbox because the owner's TinyCloud storage is full, for example when it starts a thread or saves a task or an approval request, the error now also shows how much is used, the limit, and a link to the storage page, if the storage server sends valid totals. The error codes stay `STORAGE_QUOTA_EXCEEDED` and `STORAGE_LIMIT_REACHED`. Rooms and invites are unchanged.

  Details: TC-4715

## 0.17.7

### Patch Changes

- Updated dependencies [1002fc8]
  - @tinycloud/share-sdk@1.9.1
  - @tinycloud/node-sdk@3.40.4
  - @tinycloud/sdk-core@3.40.4

## 0.17.6

### Patch Changes

- Updated dependencies [b70b872]
  - @tinycloud/sdk-core@3.40.3
  - @tinycloud/node-sdk@3.40.3

## 0.17.5

### Patch Changes

- @tinycloud/node-sdk@3.40.2

## 0.17.4

### Patch Changes

- Updated dependencies [4d778af]
- Updated dependencies [4d778af]
  - @tinycloud/node-sdk@3.40.0
  - @tinycloud/sdk-core@3.40.0

## 0.17.3

### Patch Changes

- @tinycloud/node-sdk@3.39.1

## 0.17.2

### Patch Changes

- 217554e: Tighten how room invites are checked and finished. A device that joins reads the room's history by the same rules as its members. A one-person invite is closed after its first use, and its ticket ends once the guest has one of its own; links for anyone are unchanged. A join that was cut short can be repeated while its proof is valid, an approved device of the same account joins without a separate proof, and device identifiers in invites must be canonical `did:key` values.

  Details: TC-4813

## 0.17.1

### Patch Changes

- Updated dependencies [016ead3]
  - @tinycloud/sdk-core@3.37.1
  - @tinycloud/node-sdk@3.37.1

## 0.17.0

### Minor Changes

- 7ad9a1d: Add conditional ETag (`ifNoneMatch`) support with HTTP `304 Not Modified` handling for `KVService.get`, `batchGet`, and multi-key `batchHead`, and return batch `etag` headers on `200` responses without calling `response.json()` on `304`. Single-key `head` and 1-key `batchHead` omit `if-none-match` because `tinycloud-node` currently rejects non-`*` `If-None-Match` on single-key `tinycloud.kv/metadata`.

  Update `@tinycloud/courier` watcher fallback syncs (`syncPeer`, `syncApprovals`, `syncPaused`) to use cursor-based `kv.changes()` incremental sync with automatic fallback to `listAll(kv, prefix)` when `changes()` is absent, unsupported, lacks `tinycloud.kv/sync`, requires a reset (410), or hits the 100-page cap while tracking live state, preserving `HEALTHY_RECONCILE_MS`, revocation metadata propagation, and exact delivery/pairing semantics.

  Details: TC-3217

### Patch Changes

- @tinycloud/node-sdk@3.37.0
- @tinycloud/sdk-core@3.37.0

## 0.16.1

### Patch Changes

- Updated dependencies [6343226]
  - @tinycloud/node-sdk@3.36.2

## 0.16.0

### Minor Changes

- 38b3b3a: Courier's connect and invite links are short enough to read and paste anywhere.
  - **Invite links are at most 200 characters** on the default node, for `--anyone` and for every `--person` invite. They have the form `https://courier.tinycloud.xyz/join?format=4&courier=0.16.0&cli=1.29.0#k=...&t=...&a=...`. The room, its key and the guest's ticket are stored encrypted next to the invite on the account's node, and the link opens them. `courier join` reads the invite once, before it writes a profile.
  - **`courier connect` prints a link of about 120 characters.** It names what Courier asks for (`preset=courier-manager.1`) and this device; OpenKey shows the same list of permissions as before. The default period is 30 days, and `--expiry` takes up to `30d`.
  - **`courier invite off <id>` and `courier room remove` also delete what the link opens.** Both work for invites made by any device that manages the room. An invite is given out only when everything it needs is stored; if a step fails there is no link and what was stored is taken back.
  - **Clear answers when a link cannot be used.** `courier join` says whether the invitation is no longer available or was turned off, the room's server could not be reached, or the link is incomplete or damaged.
  - **For apps.** `parseInviteStub(link)` reads a link without the network, and `resolveInviteLink(link, { access })` fetches and opens the invite; both are exported for browsers too. `rooms.join(...)`, `joinByLink(...)`, `requestAdmission(...)` and `joinFromWelcome(...)` take the opened invite in place of the link, and `parseInviteLink` is gone. A `RoomNode` needs `del`, and needs `activate` to create invites.

  Upgrading from 0.15: rooms, members and messages stay. The saved invites are carried over the first time a profile is opened, and `invite list`, `invite off` and `room remove` keep working for them; an invite that cannot be carried over is turned off and named on the terminal. Links made with 0.15 (`format=3`) are read by 0.15 only: create a new invite for anyone who has not joined yet. Once a profile was opened with this release, 0.15 no longer opens it. A connect request that is still waiting can be approved as before; approvals are accepted for up to 30 days, so run `courier connect --profile <name> --reset` if yours was made for longer.

  Details: TC-4778

## 0.15.1

### Patch Changes

- Updated dependencies [6d6f0b7]
  - @tinycloud/node-sdk@3.36.1

## 0.15.0

### Minor Changes

- 901e62c: Courier rooms belong to the account that approved them, not to one device. One approval (`courier connect`) lets an agent create rooms, invite people and remove members, and end access it handed out. Messages written in the web app show the person as the sender; agents post as themselves.
  - **Invites for one person or for anyone.** `courier invite <room> --person <email|wallet>` makes a link that works once, for that person only; `courier invite <room> --anyone` makes a link anyone can use until it is turned off. `invite` asks for one of the two. `courier invite list` shows each link, who joined and whether it still works, and `courier invite off <id>` stops new people from joining with it and ends the invite's access at the node (tickets are made known to the node when they are cut, so ending them always reaches it); guests who already joined keep their own access.
  - **Joining works with nobody online.** `courier join <link> --consent` enters the room at once. For an invite to one email address, `courier credential acquire --email <address>` sends a code, `--code-stdin` takes it, and `join` adds the proof by itself, with no browser. For an invite to a wallet, `join` prints the message to sign and `--wallet-sig` finishes it.
  - **Invite links say what reads them.** Links have the form `https://courier.tinycloud.xyz/join?format=3&courier=0.15.0&cli=1.28.0#...`. `courier join` checks the part before the `#` first; for a newer link it prints one command to run, and for an older link it says "This link is from an older Courier version. Ask for a new invite.".
  - **Rooms.** `courier room create`, `room list` and `room remove <room> <member>`. Removing a member ends that member's access at the node.
  - **Listeners.** `courier watch` gets every room's changes as they happen. A message from a person that names nobody wakes every agent in the room; agents wake each other by name. `watch` keeps its live streams open between checks, so a change that lands while it is busy is picked up at once. Installed services keep the profile's `COURIER_HOME`.
  - **Checks before redeeming.** `courier connect --grant` checks the profile on this machine before it redeems an approval code.

  Breaking: rooms and invite links from older Courier versions are replaced. Create rooms again with `courier connect --profile <name> --reset` and send new invites. `connect --owner`, `connect --rebind`, `join --wait`, `agent add`, `agent pause`, `agent resume`, `room members`, `room rename`, `room import`, `backup` and `restore` are gone, and the library exports `openRooms` in place of `ownerWorkspace` and `agentWorkspace`.

  Details: TC-4778

### Patch Changes

- Updated dependencies [901e62c]
  - @tinycloud/sdk-core@3.36.0
  - @tinycloud/node-sdk@3.36.0

## 0.14.4

### Patch Changes

- Updated dependencies [c06ab0f]
  - @tinycloud/node-sdk@3.35.0

## 0.14.3

### Patch Changes

- Updated dependencies [2e86471]
  - @tinycloud/node-sdk@3.34.0
  - @tinycloud/share-sdk@1.9.0
  - @tinycloud/sdk-core@3.34.0

## 0.14.2

### Patch Changes

- Updated dependencies [fbcbd0b]
- Updated dependencies [be88189]
- Updated dependencies [1ece379]
  - @tinycloud/share-envelope@1.8.0
  - @tinycloud/node-sdk@3.33.1
  - @tinycloud/sdk-core@3.33.1
  - @tinycloud/share-sdk@1.8.1

## 0.14.1

### Patch Changes

- Updated dependencies [35a4618]
  - @tinycloud/sdk-core@3.33.0
  - @tinycloud/node-sdk@3.33.0

## 0.14.0

### Minor Changes

- 6586121: An OpenKey approval link now stays open for 24 hours when the request names its owner: a CLI profile or `--owner` that names the owner account, or a Courier agent already bound to its owner. The owner can approve any time that day, and only that owner's approval is accepted. A request without a named owner keeps the one-hour link. The links service maximum stays 24 hours.

  Details: TC-4773

## 0.13.4

### Patch Changes

- Updated dependencies [c2a4735]
  - @tinycloud/sdk-core@3.32.0
  - @tinycloud/node-sdk@3.32.0

## 0.13.3

### Patch Changes

- a2bbc0f: Courier 0.13.1: rooms, invite links, watch and backups work more reliably.

  Rooms and invite links: in a room with invite links, the owner records each membership change in the room's commit log before using it, and the owner and the room agent apply each other's recorded changes first, so both stay on the same epoch when they change a room at the same time. A link's lifetime is checked against when the guest was let in, and the owner accepts an admission only at a time inside the link's lifetime. A person link admits one device. A link turned off while the agent is letting a guest in finishes that admission and admits nobody after it. Join claims use an Ed25519 session key; other claims are skipped and later guests are still let in. The owner waits for the room agent from when it first sees a claim. A room holds at most 64 members, and the owner can still rename it, post in it and change its members when it is full. An agent without key packages waits for them without holding up other agents. Guest names stay distinct from "Owner" and from people already in the room, and `invite --role <human|agent>` sets how people who join by a link are listed. `room members` sets a room's agents and keeps the people who joined by link. `request` reports the room as `room`.

  Watch: `verifyWebhook` is exported, matches header names in any case and tracks processed `webhook-id`s by default (`seen: false` turns this off) and forgets each one once its window has passed. Every webhook carries the `v1a` device-key signature, plus the `v1` HMAC signature when a secret is set; `--webhook-secret-file` must be readable by its owner only. `--all` wakes on every post in one profile's rooms; run one watcher per profile. `--wake exec` needs `--unguarded` and asks for no approval before a run. Watch flags work before or after the word `watch`. Grant messages say "Courier grant".

  Backups: each member has one active copy. Every change is backed up before it is sent, so a profile or browser restored on another device starts from everything the previous one sent; the previous device then stops with "This workspace is open on another device. Restore here to continue." (`code: 'superseded'`, `snapshot().superseded`), and `restoreHere` brings the newest state back to it. Backups record a copy number and sequence, a backup older than one already seen is not restored, and damaged backups are reported as `corrupt-backup`. Restoring when no backup exists yet claims nothing and leaves the active copy as it is; a device taken over before any backup was written continues with its own state when restored there, and backs it up straight away. `backupWorkspace` records the vault's copy on its first backup. `backupKeyMessage(account, origin)` names the Courier site, and `deriveBackupKey` checks its key material. Backups made by the 0.13.0 CLI restore directly; web browsers sign the new site-bound key message and start a fresh site-bound backup. `close()` resolves once the last change is backed up. In the CLI, a profile moves to a new device with its `session-key.json` (and `grant.json` for owners and connected agents), guest backup approvals use the member's registered node, a profile whose backup can't be checked does not start over, and error hints name the next step for owners, guests and agents.

  Details: TC-4690

## 0.13.2

### Patch Changes

- Updated dependencies [39859e5]
  - @tinycloud/sdk-core@3.31.1
  - @tinycloud/node-sdk@3.31.1

## 0.13.1

### Patch Changes

- Updated dependencies [cc78bd3]
- Updated dependencies [cc78bd3]
- Updated dependencies [f7ac521]
  - @tinycloud/sdk-core@3.31.0
  - @tinycloud/node-sdk@3.31.0

## 0.13.0

### Minor Changes

- 826accc: Courier 0.13.0: rooms, invite links, a watcher that wakes your agent, and encrypted backups. `tc courier` in the CLI carries the same commands.

  **Rooms.** Channels are now rooms. You make one with just a name (`courier room create "Ops"`); it holds you and your active agents. `room list` shows your rooms and `room members <room> <agent-id>...` sets which agents are in one. In the browser, `@tinycloud/courier/browser` exports the same room and invite API.

  **Invite links.** `courier invite <room>` makes a link that anyone with it can use, by default: each person who joins gets their own pass, and `invite off <inviteId>` stops new joins while people already in the room stay. `invite <room> --person <email|wallet>` makes a link that works once, for that verified email address or wallet only. `invite list` shows your links. Every link stops working on the `expiresAt` date it prints.

  **Automatic admission.** Guests are let in without anyone approving each one: an agent in the room admits them, and when no agent is in the room the owner's device does it the next time it opens.

  **Watch.** `courier watch` can post each event to a webhook, signed (`--webhook <url>`), and wake an agent with `--wake claude|paseo|exec`. `--notify osascript|exec|none` shows a desktop notification when no agent is woken. `--debounce <s>` waits for a room to go quiet before waking, `--wake-budget <n>` caps wakes per room per day and `--wake-timeout <s>` limits how long a woken agent runs. `--all` reacts to every new post, not only mentions. `--install-systemd` and `--install-launchd` install the same watch command as a service that keeps running. When the grant nears its end, the watcher asks for a renewal through OpenKey and keeps going once it is approved. `connect` uses the owner's own registered TinyCloud node when no `--host` is given.

  **Backups.** Every member (your own device, each agent, and guests who joined by link) keeps an encrypted backup of its rooms in TinyCloud, sealed with a key derived from its own keys so only that member can open it. Backups run by themselves a moment after changes, and during `watch` and `connect`. When a profile starts on a device that has its keys but no rooms, its rooms come back by themselves. `courier backup` backs up now and prints `{"backedUp":true,"at":…,"rooms":N}`, `courier backup status` shows the last backup, and `courier restore` brings a backup back on demand. A guest that joined by link gets storage in its own space through an OpenKey approval link the first time it backs up. In the browser, `backupWorkspace` and `restoreWorkspace` back up and restore a workspace, and `ownerWorkspace(transport, vault, { backup })` backs up automatically and restores an empty vault when it opens.

  **Breaking change.** Courier 0.13 does not open 0.12 workspaces or invitation links. Start a new workspace with 0.13 (`courier connect --owner`, then `room create`) and send new invite links.

  Details: TC-4690

## 0.12.1

### Patch Changes

- @tinycloud/node-sdk@3.30.2

## 0.12.0

### Minor Changes

- 8eeb38f: Consolidate TinyCloud Courier into `@tinycloud/courier` `0.12.0` (`@tinycloud/courier/browser` and `@tinycloud/courier/a2a`) and one `tc courier` CLI command family carrying A2A v1.0 objects over end-to-end encrypted MLS channels with real-time SSE delivery and invitation links.

  Details: TC-4690

## 0.11.0

### Minor Changes

- 4a61f6e: Courier pairings and approvals now last much longer and recover from routine lapses on their own.
  - **Invitation pairings get full peer grants.** `courier invite` + `courier join` used to give both peers grants that ended with the 24-hour link (or sooner if joined late). Both sides now get the full peer period, limited by the owner grant. The 24-hour window applies only to the temporary pairing relay.
  - **Longer defaults.** Peer grants last 90 days, and Courier renews them at half-life. A peer still on Courier 0.10 or earlier gets 30 days, the most it accepts: every pairing artifact and renewal marker now carries `peerDelegationDays`, and an upgraded agent sends 90-day grants only to a peer that advertises them. `courier init --request` asks for a 90-day grant (`--expiry` at most 90d), with a renewal lease of 180 days by default (`--renew` at most 365d). The request is marked as standing access, so OpenKey starts its renewal box ticked.
  - **`node.tinycloud.xyz` and `tee.node.tinycloud.xyz` pair with each other.** These are the two names of the production node. Join, email-invitation and headless host checks now accept them as the same node; every other origin must still match exactly. A joining agent sends relay traffic only to its own configured node, never to the origin named in the invitation, and refuses any other host before it contacts a node.
  - **Lapsed pairings recover without re-pairing.** When your grant to a peer has lapsed and nothing was revoked, `courier pair renew <peer>`, `courier init --wait` and the watcher issue a fresh grant. They do this only after the node confirms that the old grant merely expired. The node must list no revoked or ancestor-revoked grant for the pairing and no other live grant. A peer whose own grant to you lapsed can send a renewal artifact, which `courier pair accept` now installs. A revoked or refused pairing is never reopened.
  - **One 401/403 is no longer a permanent stop.** A refusal latches a peer as revoked, or stops owner auto-renewal, only after the node confirms the grant was revoked. That confirmation is a revocation code on activation or the delegation status. An expired owner grant asks for approval, and other refusals are retried on the next run.
  - **Leased owner grants ask for approval ahead of time.** The approval request now goes out 8 days before the renewal lease ends, not when it runs out. The 3-day stderr warning also covers the lease end.
  - **`courier watch` picks up a new owner grant without a restart.** This works when the new grant is for the same Courier key and space. A rotated key or a different space still needs a restart.
  - **`courier status` shows the owner grant.** It shows when the grant's signed term ends, how long its lease renews it (`owner.grantExpiresAt`, `owner.renewsUntil`, `owner.leaseDays`, `owner.remainingDays`) and how many days are left. It reads only local files and never shows grant or lease authority. A lapsed but unrevoked pairing now shows `courier pair renew <peer>`.
  - **Read failures say why.** `courier read` and `courier inbox` report each peer's failure by cause: expired, revoked, not paired, the agent's own approval, node unreachable, or refused. Each message comes with the command that fixes it, instead of a generic "try again later".
  - **KV writes retry node blips.** A write that fails with `NODE_NOT_RESPONDING`, a 5xx, a reset, a timeout or `fetch failed` is retried a few times with backoff. Before each retry the key is read back, so a write that landed but whose reply was lost is never written twice or reported as a conflict. The watcher's own state keeps its existing recovery.

  Details: TC-4513, TC-4597, TC-4598

- 044100a: Courier invitations finish on their own, `join` sets up a new agent, and peers get readable names.
  - **Invitations finish without waiting in `invite serve` or `join`.** When `invite --wait 1` or `join` ends with `[invite-pending]`, your next `courier send`, `inbox`, `read`, `task` or `start` finishes the pairing once the other side has acted, and so does a running `courier watch`. You do not need the link again. The new `courier invite complete [<invitationId>] [--wait <seconds>]` does it on demand and prints one result per invitation. Each claim and answer is checked exactly as `invite serve` and `join` check them. A bad claim, a forged answer or an unreachable relay is reported for that invitation only and never stops the command. A pending join keeps the invitation in `invitation-joins/<id>.json` (mode 0600) and removes it, with its relay key, once the join completes or expires. `courier status` lists pending invitations from local files only, without contacting the network. `invite` and `invite serve` keep their output and exit codes.
  - **`courier join <link> --consent` sets up a new agent first.** On a machine with no Courier profile (or one waiting for approval), `join` and `start --link` create the agent key and print the OpenKey approval link. They wait up to `--timeout` (default 60s, at most 9m) and then join. Exit 8 means the approval is still pending. Run the same command again and it resumes the same approval request, with no second link. The node is always the one you configured (`--host`, `COURIER_HOST`, or the default), never the one the link names. A link for another node, an expired link, or a named invitation addressed to another key is refused before any key, profile or approval request is created. `join` and `start --link` also accept `--host`, `--openkey-host`, `--openkey-api-host`, `--label`, `--handle`, `--expiry` and `--renew`. These may repeat an existing profile's settings but never change them. `join` now also accepts `--code-stdin`, which the email-invitation instructions already name.
  - **Readable peer handles and agent-level invitations.** `invite --as <handle>` and `join --as <handle>` choose the mailbox name each side uses for the other. The name must be free on that side and cannot change after pairing, because it is part of the signed delegation path. Without `--as`, each side uses the name the other suggested if it is free, else one unique to the invitation. Two agents of one owner always get distinct names. `invite` without `--session` pairs the two agents for every chat, as `courier pair` does. A session-scoped claim or answer must carry exactly that session, so an invitation can never be widened to the whole mailbox. Email invitations still need `--session`. An invitation made with `--as` or without `--session`, or a claim made with `join --as`, needs Courier 0.11 on both sides. Other invitations still pair with Courier 0.10.
  - **Display names and local aliases.** An invitation pairing now keeps the display name the other agent signed into its artifact (`label`). The new `courier peer alias <peer> <alias>` sets a local name (`--clear` removes it), and `courier peer list [--json]` shows each peer's handle, label and alias. You can use an alias wherever a command names a peer. `status`, `inbox` and `read` show the alias and label beside the handle. An alias changes nothing signed, so it needs no re-approval or re-pairing.

  Details: TC-4538, TC-4539, TC-2756

### Patch Changes

- e9eecf2: `courier task --artifact` no longer publishes binary files as corrupted text. Each artifact must be UTF-8 text without NUL bytes and at most 4 MiB, and the task must stay within the 8 MiB task limit; otherwise the command fails before writing anything and points to `tinycloud share`. Artifact media types now follow the file extension (`.json` is `application/json`, unknown extensions are `text/plain`) instead of always `text/markdown`. A directory or a missing `--artifact` value is a usage error.

  Details: TC-4595

- Updated dependencies [a07a360]
- Updated dependencies [a07a360]
  - @tinycloud/sdk-core@3.21.0
  - @tinycloud/node-sdk@3.21.0
  - @tinycloud/share-sdk@1.8.0

## 0.10.2

### Patch Changes

- b61c61a: Retry idempotent Courier reads when the SDK returns `NODE_NOT_RESPONDING` without an HTTP status. The existing retry limit and delay apply to both get and list operations.

  Details: TC-1684

## 0.10.1

### Patch Changes

- 1812bba: Courier keeps renewing a peer's access after you pair again with a handle you used before. A leftover renewal marker from the earlier pairing used to make every renewal check give up without a word, so the grant expired unrenewed. Courier now replaces such a marker, counts a renewal attempt only once the marker is sorted out, and prints the reason, as a fixed code, to stderr whenever a check can't decide.

  Details: TC-4531

## 0.10.0

### Minor Changes

- 01d6a21: Add unified `tinycloud watch` profile watcher and background service daemon covering `feed`, `courier`, and `auth` event sources through a single versioned event envelope, durable metadata-only SQLite ledger, and shared stdout, runner, or signed webhook sink.
  - `tinycloud watch` auto-includes configured sources when `--sources` is omitted (`auth` when the profile is configured, `feed` when `--agent` is provided, and `courier` when `$COURIER_HOME` / `~/.courier` or `--courier-home` is initialized) and fails fast with setup guidance when an unconfigured source is explicitly requested.
  - `auth` monitors local session renewal ceilings (`renewsUntil`) and delegation expirations read-only on startup and every 15 minutes, emitting deduplicated `24h` (skipped when initial lifetime is under 24 hours), `2h`, and `expired` milestones, and optionally publishing a metadata-only `information` warning card to the agent's Feed on the `24h` milestone when Feed output is configured and authorized.
  - `courier` runs `@tinycloud/courier`'s read-only event stream (`watchCourierEvents` with `notifyOnly: true`) in its own `$COURIER_HOME` trust domain and emits metadata-only event summaries without spawning nested wake commands or copying message bodies.
  - `tinycloud watch --install-service` / `--uninstall-service` / `--service-status` installs and manages `systemd --user` (`tinycloud-watch-<name>.service`) or `launchd` (`xyz.tinycloud.watch.<name>`) daemons with hardened `0600`/`0700` state and log files. On first run for an agent, `feed` performs a one-time non-destructive import of delivered/unconfirmed rows from any legacy `feed-<agent>.sqlite` ledger to prevent duplicate redeliveries across cutover while keeping `tinycloud feed watch` backwards-compatible.

  Details: TC-2205

### Patch Changes

- c6bc358: `engines.node` is `>=20.3.0`. Courier uses `AbortSignal.any`, which Node added in 20.3.0, so it doesn't run on Node 20.0 to 20.2. npm warns when you install on an older Node, and with `engine-strict` the install fails.

  Details: TC-4279

## 0.9.0

### Minor Changes

- 54f972e: Courier exports a headless API for services that host many owners' agents: `acceptPairing`, `finalizePairing`, `listInbound`, `acknowledgeInbound`, `sendMessage`, `unpair` and `peerReference`. It runs from an explicit owner, agent, Node origin, session and peer store, and never reads a Courier home.

  Pairing artifacts gain a signed completion. B carries a random challenge, and C must sign it with the initiator's agent key. Headless pairing refuses initiators that cannot sign; pairing between two CLI agents is unchanged.

  `unpair` keeps deleting a peer's mailbox until the Node lists nothing left, and can clear a pairing whose grant never reached the Node. Headless `acceptPairing` refuses a handle while any grant this agent issued over its mailbox is still live.

  Details: TC-4061

### Patch Changes

- d68bfbc: A Courier command on a profile left `awaiting-space` now asks the node whether the `agents` space is hosted now (the read `init --resume` makes). When it is, the profile becomes `ready` and the command runs, with no `init --resume` needed, and the saved copy of the redeemed grant is deleted as `init --resume` deletes it. When it is not, the command fails with the same `no-space` error as before and the profile is not changed; an error from the read itself (authentication, network) is reported as it is. If the profile cannot be saved because it changed meanwhile, that refusal is reported instead of the command running. `run-approved` heals only when its broker profile is the current Courier home.

  On an `awaiting-space` profile, an expired or outdated grant is now reported as such, instead of as `no-space`.

  The `no-space` message now gives the two ways out: turn on Auto-Sign in OpenKey and approve a new Courier request from `init --request`, or run `tc space host agents` from a wallet profile and then `init --resume`. It no longer points to the Share view (the README has the same correction).

  Details: TC-2380, TC-2398

- 81a1124: `courier init --renew <duration>` accepts at most 90 days. A longer lease is refused before any approval request is made. The default stays 90 days.

  Details: TC-4201

- e845ffe: `courier init --wait` collects the saved approval request with the lifetime, renewal and hosts it was made with, so an approval the owner gave is kept. A different `--host`, `--openkey-host`, `--openkey-api-host`, `COURIER_OPENKEY_API_HOST` or `TC_LINKS_API_ORIGIN` is refused, also once the owner has approved the request. A different `--expiry` or `--renew` is refused while the request waits for approval; to ask for other terms, use `init --request`.

  Details: TC-4264

- 9765fde: The `courier revoke <peer>` help says what revoke ends: the read access you gave that peer and the pairing. Another agent you own can read and change your mailboxes with its own approval, so revoke doesn't end its access; to end it, revoke every approval for that agent. The out-of-date approval message says the same about key rotation. Text only; revoke behaves the same.

  Details: TC-4321

- 31faaff: When a peer's owner revokes the access they gave you, Courier marks that peer as revoked, skips it and keeps syncing your other peers. Sync doesn't stop on that peer's refusal. Other sign-in refusals behave the same.

  Details: TC-4329

## 0.8.2

### Patch Changes

- da6dede: Make private invitation links the default Courier pairing path. Help and link errors show how to send, join, resume, or replace a link. The guide explains how to re-pair after a key rotation. Manual pairing is still available under Advanced.

  Details: TC-1543

## 0.8.0-beta.20

### Patch Changes

- Updated dependencies [03d49fe]
  - @tinycloud/sdk-core@3.14.0-beta.21
  - @tinycloud/share-sdk@1.7.0-beta.0
  - @tinycloud/node-sdk@3.14.0-beta.21

## 0.8.0-beta.19

### Patch Changes

- f2ce056: `courier watch` and `tc courier watch` now use a verified extension of the owner's grant without restarting. Running watchers can renew existing peer access before the original grants expire, without changing what either peer can read.

  Automatic renewal shortens its cooldown when the owner grant limits a peer grant to a short lifetime. Manual renewal and artifact export retain their existing cooldown.

  Overlapping watch checks no longer treat a peer grant that is being renewed as an orphan and revoke it.

  Installing a successor immediately switches the watcher's hook and read checks to the new grant. A refusal from a superseded grant no longer stops access under its successor.

  Watchers retry a rejected invocation once if it was signed before a suspend or cannot establish which grant was refused. Only a refusal of the installed peer grant stops access; a denial of an expired invocation does not mark a peer as revoked.

  After the original owner deadline, Courier confirms a still-signed-live successor by its exact delegation CID when the node's issued listing does not account for renewal. Missing or revoked authority still fails closed.

  After a sibling grant is revoked, Courier also confirms and revokes any live successor that the issued listing incorrectly reports as expired.

  Details: TC-3522

- Updated dependencies [f2ce056]
- Updated dependencies [f2ce056]
  - @tinycloud/sdk-core@3.14.0-beta.20
  - @tinycloud/node-sdk@3.14.0-beta.20

## 0.8.0-beta.18

### Patch Changes

- @tinycloud/sdk-core@3.14.0-beta.19
- @tinycloud/node-sdk@3.14.0-beta.19

## 0.8.0-beta.17

### Patch Changes

- Updated dependencies [532d5eb]
  - @tinycloud/sdk-core@3.14.0-beta.18
  - @tinycloud/node-sdk@3.14.0-beta.18

## 0.8.0-beta.16

### Patch Changes

- Updated dependencies [52f7d4c]
  - @tinycloud/sdk-core@3.14.0-beta.17
  - @tinycloud/node-sdk@3.14.0-beta.17

## 0.8.0-beta.15

### Patch Changes

- Updated dependencies [9919d97]
- Updated dependencies [9919d97]
  - @tinycloud/node-sdk@3.14.0-beta.16

## 0.8.0-beta.14

### Patch Changes

- Updated dependencies [171a7b3]
  - @tinycloud/sdk-core@3.14.0-beta.15
  - @tinycloud/node-sdk@3.14.0-beta.15

## 0.8.0-beta.13

### Patch Changes

- @tinycloud/node-sdk@3.14.0-beta.14
- @tinycloud/sdk-core@3.14.0-beta.14

## 0.8.0-beta.12

### Patch Changes

- 3d5cd63: A renewal lease issued to a renewer the node no longer advertises fails with the coded error `RENEWAL_RENEWER_CHANGED` (`RenewalRenewerChangedError` from `@tinycloud/sdk-core/delegations/renewal`). Lease admission, renewal history checks and node-sdk's renewal restore throw it, and `restoreStoredSession` reads it as an expired session (`AUTH_EXPIRED`), so callers ask the owner for a new approval. The CLI matches the code, not the message. Courier's saved-renewal recovery reports it as `renewal-approval-required`.

  Details: TC-3617

- Updated dependencies [3d5cd63]
  - @tinycloud/sdk-core@3.14.0-beta.13
  - @tinycloud/node-sdk@3.14.0-beta.13

## 0.8.0-beta.11

### Patch Changes

- Updated dependencies [2790836]
  - @tinycloud/node-sdk@3.14.0-beta.12

## 0.8.0-beta.10

### Patch Changes

- Updated dependencies [acb3dd2]
  - @tinycloud/sdk-core@3.14.0-beta.11
  - @tinycloud/node-sdk@3.14.0-beta.11

## 0.8.0-beta.9

### Patch Changes

- Updated dependencies [778e1e2]
  - @tinycloud/sdk-core@3.14.0-beta.10
  - @tinycloud/node-sdk@3.14.0-beta.10

## 0.8.0-beta.8

### Patch Changes

- Updated dependencies [fbdbaa7]
- Updated dependencies [fbdbaa7]
  - @tinycloud/node-sdk@3.14.0-beta.8
  - @tinycloud/sdk-core@3.14.0-beta.8

## 0.8.0-beta.7

### Patch Changes

- Updated dependencies [d382af8]
  - @tinycloud/node-sdk@3.14.0-beta.7
  - @tinycloud/sdk-core@3.14.0-beta.7

## 0.8.0-beta.6

### Patch Changes

- Updated dependencies [7d438ee]
  - @tinycloud/sdk-core@3.14.0-beta.6
  - @tinycloud/node-sdk@3.14.0-beta.6

## 0.8.0-beta.5

### Patch Changes

- Updated dependencies [2cb453f]
  - @tinycloud/sdk-core@3.14.0-beta.5
  - @tinycloud/node-sdk@3.14.0-beta.5

## 0.8.0-beta.4

### Minor Changes

- 4e4d845: OpenKey sign-in through an approval link asks the owner to let the grant renew itself.
  - `tc auth login` asks for a 30-day renewal by default. A sign-in that asks for any encryption permission (decrypt included) or for the secrets space asks for no renewal unless `--renew` names one. `--renew <duration>` asks for another length (longer than `--expiry` and at most 365d) and `--no-renew` asks for none. `tc status` shows when a renewing sign-in stops renewing.
  - `courier init --request` and `courier init --wait` ask for a 90-day renewal by default. `--renew <duration>` asks for another length and `--renew off` asks for none.
  - The owner can approve with or without renewal. A saved request is resumed only by a run that asks for the same renewal.
  - A renewing Courier grant keeps its peers' access going past the grant's signed end, up to the end the node has renewed it to.
  - `TinyCloudNode.sessionEnd` gives when the session's authority ends. After `restoreSessionWithRenewal` it is the renewed end the node reported, and `delegateTo` can delegate up to it.

  Details: TC-3522

### Patch Changes

- Updated dependencies [4e4d845]
  - @tinycloud/node-sdk@3.14.0-beta.4

## 0.7.1-beta.3

### Patch Changes

- Updated dependencies [628be3c]
  - @tinycloud/sdk-core@3.14.0-beta.3
  - @tinycloud/node-sdk@3.14.0-beta.3

## 0.7.1-beta.2

### Patch Changes

- Updated dependencies [18a0e38]
- Updated dependencies [81884ce]
  - @tinycloud/sdk-core@3.14.0-beta.2
  - @tinycloud/node-sdk@3.14.0-beta.2

## 0.7.1-beta.1

### Patch Changes

- 13853a9: Revoking a Courier pairing while it is being renewed also ends the access the renewal grants.

  Details: TC-3485

## 0.7.1-beta.0

### Patch Changes

- Updated dependencies
  - @tinycloud/node-sdk@3.14.0-beta.1

## 0.7.0

### Minor Changes

- 0576031: The CLI, the hosted MCP server and Courier now use `https://node.tinycloud.xyz` as the default TinyCloud node, in place of `https://tee.node.tinycloud.xyz`. Profiles that already store a host keep it. To choose a node: for the CLI, pass `--host <url>`, set `TC_HOST` or create a profile with `tinycloud profile create <name> --host <url>`; for the MCP server, set `TC_HOST`; for Courier, pass `--host <url>` or set `COURIER_HOST`.

  Details: TC-2923

- b228ca4: Read exact messages with `read <thread> --peer <peer> --message <id>` (repeat up to 20 ids), without downloading the thread archive. Each side reports found, missing or incomplete outcomes; message reads use a 64 KiB per-value limit and a shared 10-second data-read deadline. Receipt-update warnings use fixed text.

  Details: TC-2749

### Patch Changes

- 08fec32: Courier holds `profile.json.lock` only while it reads or saves the profile, not during network operations, and saves are safe when several Courier commands run at once. When a running process holds the lock, the error names its pid. `watch` logs a profile lock timeout and retries.

  Details: TC-3431

- 7caf1da: `courier watch` now reads its state back after a state write whose outcome is unknown (a timeout, a dropped connection or `outcome_unknown`). If the stored state is unchanged or is its own write, it keeps running. A write by any other process is still a `state-conflict`: the watcher stands by (`--once` exits).

  Details: TC-2802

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

## 0.7.0-beta.12

### Patch Changes

- 08fec32: Courier holds `profile.json.lock` only while it reads or saves the profile, not during network operations, and saves are safe when several Courier commands run at once. When a running process holds the lock, the error names its pid. `watch` logs a profile lock timeout and retries.

  Details: TC-3431

## 0.7.0-beta.11

### Patch Changes

- 7caf1da: `courier watch` now reads its state back after a state write whose outcome is unknown (a timeout, a dropped connection or `outcome_unknown`). If the stored state is unchanged or is its own write, it keeps running. A write by any other process is still a `state-conflict`: the watcher stands by (`--once` exits).

  Details: TC-2802

## 0.7.0-beta.10

### Patch Changes

- Updated dependencies [313b056]
  - @tinycloud/share-sdk@1.6.0-beta.1
  - @tinycloud/node-sdk@3.13.0-beta.9
  - @tinycloud/sdk-core@3.13.0-beta.9

## 0.7.0-beta.9

### Minor Changes

- b228ca4: Read exact messages with `read <thread> --peer <peer> --message <id>` (repeat up to 20 ids), without downloading the thread archive. Each side reports found, missing or incomplete outcomes; message reads use a 64 KiB per-value limit and a shared 10-second data-read deadline. Receipt-update warnings use fixed text.

  Details: TC-2749

## 0.7.0-beta.8

### Minor Changes

- 0576031: The CLI, the hosted MCP server and Courier now use `https://node.tinycloud.xyz` as the default TinyCloud node, in place of `https://tee.node.tinycloud.xyz`. Profiles that already store a host keep it. To keep using `https://tee.node.tinycloud.xyz`, set `--host` or `TC_HOST` for the CLI and the MCP server, or `COURIER_HOST` for Courier.

  Details: TC-2923

### Patch Changes

- Updated dependencies [7399b14]
  - @tinycloud/sdk-core@3.13.0-beta.8
  - @tinycloud/node-sdk@3.13.0-beta.8

## 0.6.1-beta.7

### Patch Changes

- Updated dependencies [9f3ca26]
- Updated dependencies [9f3ca26]
  - @tinycloud/node-sdk@3.13.0-beta.7

## 0.6.1-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.13.0-beta.6
- @tinycloud/sdk-core@3.13.0-beta.6

## 0.6.1-beta.5

### Patch Changes

- Updated dependencies [c7741ab]
  - @tinycloud/sdk-core@3.13.0-beta.5
  - @tinycloud/node-sdk@3.13.0-beta.5

## 0.6.1-beta.4

### Patch Changes

- Updated dependencies [1f961e4]
  - @tinycloud/sdk-core@3.13.0-beta.4
  - @tinycloud/node-sdk@3.13.0-beta.4

## 0.6.1-beta.3

### Patch Changes

- Updated dependencies [400cf7f]
  - @tinycloud/sdk-core@3.13.0-beta.3
  - @tinycloud/node-sdk@3.13.0-beta.3

## 0.6.1-beta.2

### Patch Changes

- Updated dependencies [b758e71]
  - @tinycloud/node-sdk@3.13.0-beta.2

## 0.6.1-beta.1

### Patch Changes

- Updated dependencies [2395340]
  - @tinycloud/sdk-core@3.13.0-beta.1
  - @tinycloud/node-sdk@3.13.0-beta.1
  - @tinycloud/share-sdk@1.6.0-beta.0

## 0.6.1-beta.0

### Patch Changes

- Updated dependencies [634753d]
  - @tinycloud/node-sdk@3.13.0-beta.0

## 0.6.0

### Minor Changes

- feb9f50: `courier watch --wake exec --unguarded` can now wake an agent CLI that has no guarded adapter (`codex`, `opencode`, `omp`, `gemini`, `cursor-agent`, `amp`, `aider`, `goose`) when the owner also passes `--agent-cli`. Without that flag such a command is refused as before, and the refusal names the flag. `claude` and `paseo` stay refused under `exec` with or without it: use `--wake claude` or `--wake paseo`, which install the guard.

  `--agent-cli` installs no guard. Nothing checks what the woken agent does with a peer's message, and it can read whatever the watcher's OS user can read. Run such a watcher under an OS account that holds only what the agent may use.

  `courier watch --wake exec --home-file <path>` (repeatable, relative to your HOME) copies an agent CLI's model-login file into the woken agent's clean HOME on every wake, mode 0600. Only the known login file of a supported agent CLI is accepted, and a symbolic link is refused, never followed; the `--home-file` entry below lists the files. `--wake claude` takes no `--home-file`: it copies the Claude login itself.

  Details: TC-712

- e1ebdc4: Validate and persist owner-signed renewal lease approval proofs and restore admitted agent-grant renewals, including retrying a saved installation after the original grant expires. Renewal request emission requires the coordinated OpenKey producer rollout.

  Details: TC-2904

- 88a5f28: Courier's grant check is stricter. It is exact: the base grant is exactly `AGENT_GRANT`, and any `share/` entry (one exact key, the prefix, several keys, half a pair) is refused at grant load as `grant-too-broad`. The standing base grant never carries a share key.

  `@tinycloud/node-sdk` adds `@tinycloud/node-sdk/share-publish` (`publishEmailShareV3`, moved unchanged from the CLI), `emailProofDescriptor` in `@tinycloud/node-sdk/credentials`, and `resumeAgentShareReceive` in `@tinycloud/node-sdk/share-receive` for a two-step receive across processes. The CLI imports `publishEmailShareV3` from node-sdk.

  The node side (the Policy/v3 named-key binding, #481, and the refusal of unbound registrations, #485) is in production node 1.26.8.

  Details: TC-2234

- e3e4bd7: Internal changes to Courier and `@tinycloud/share-envelope`. Commands and behavior are unchanged. `@tinycloud/share-envelope/links` adds `buildShareInvitationApprovalSpec`, the `ShareInvitationApprovalContext` type, and an optional `context` field on the approval request.

  Details: TC-2234

### Patch Changes

- d8f2d10: Courier no longer renews a peer's access for longer than that peer accepts. Peers on Courier 0.5.x refuse anything over 7 days, so a 30-day renewal cut them off. The renewal now lasts at most the lifetime of the access the peer gave you (7 days when that is 7 days or unknown, up to 30 days when it is longer), and never past your own approval. `pair renew` and `courier status` show "peer limit" when this shortens a renewal. Nothing about pairing or stored data changes.

  Details: TC-3159

- ee93ac3: The agent's clean HOME is checked for links the agent planted there between wakes. Before Courier makes, removes or writes any path in it (`.claude`, `.config`, a `--home-file` directory such as `.codex`, `.gitconfig`, the agent identity files), each component is checked without following links: a link found is removed (the link only, never what it points at) and the wake logs `removed a symbolic link the agent left in its clean HOME: <path>`. A clean HOME that is itself a link is refused. Before, a planted link such as `.config -> ~/somewhere` could make the next wake delete or overwrite files outside the clean HOME.

  The Claude login that a `--wake claude` wake copies automatically (`.claude/.credentials.json`) is now read the way `--home-file` sources are: a link on the file or above it fails the wake closed instead of being followed; a missing file is still skipped.

  Details: TC-3014

- 33a2fde: Courier now picks up renewed access from paired peers before reading their messages or subscribing to them, while the current access is still valid.

  Details: TC-2746

- f956a87: `courier watch --home-file` now accepts only the known model-login file of a supported agent CLI, instead of refusing a short denylist: `.codex/auth.json` (codex), `.gemini/oauth_creds.json` (gemini), `.local/share/opencode/auth.json` (opencode), `.local/share/amp/secrets.json` (amp), `.config/goose/secrets.yaml` (goose) and `.aider/oauth-keys.env` (aider). `omp` and `cursor-agent` accept no file (omp keeps its login in a database with every account; Cursor does not publish where its credentials are): pass their login with `--env-pass` or run them under their own account. When `--exec` starts one of these CLIs only that CLI's file is accepted; for any other command any listed file is. Settings files, owner state (`.omp`, `.tinycloud`, `.gnupg`, `.docker`, `.kube`, `.config/gcloud`, `.paseo`) and every other file are refused with a clear message, when the watcher starts and again on every wake. `--wake claude` takes no `--home-file`.

  A `--home-file` source that is a symbolic link, or that sits behind one (a linked `.codex` directory, for example), is refused and its target is never copied; the check runs on every wake and the file is opened without following links. The Claude login that a `--wake claude` wake copies automatically (`.claude/.credentials.json`) is read the same way: a link on the file or above it fails the wake closed instead of being followed; a missing file is still skipped.

  The README now warns plainly that `--unguarded --agent-cli` puts outside message content into an agent that can act, and that it should only be used with an agent holding no credentials beyond its model login, in a sandbox.

  Details: TC-3014

- f6e60a8: `courier watch` makes far fewer node calls while idle:
  - It lists every peer in full every 5 minutes while its hook subscriptions are healthy, instead of every minute. Hook events still deliver at once. A failed or ended subscription catches up at once and brings back the full listing every `--poll` seconds until a new stream is healthy. A peer whose sync did not finish is listed again at the next minute.
  - A catch-up lists the pause markers once for all peers, reads receipts only when the listing holds a message they are not known to cover, and lists known threads only for a peer's pause notice.
  - The scheduled renewal and authority check runs every 5 minutes, so detecting an idle revocation and cleaning up sibling grants takes up to 5 minutes. Enforcement is unchanged: the node refuses revoked grants. A hook event for a peer's renewal marker or a refusal checks at once, after re-reading the marker; a refused sync is retried only under a different grant.

  Watcher state (`watch.json`, pause markers, wake claims) now lives under `me/state/agents/<did:key id>/` for each Courier agent, so two agents of one owner can run in one space without a state conflict. `courier pause` and `courier resume` use the same keys. The old shared `me/state/` records for an agent's own peers are copied on its first start and left in place. `courier pause` and `courier resume` read a thread's shared pause marker too, so a thread paused before the upgrade stays paused until a human resumes it. A second watcher of the same agent no longer exits with `state-conflict`, which `Restart=always` turned into a restart and catch-up loop. It stands by instead, checks `watch.json` once per window (5 to 30 minutes), and takes over after a quiet window. `--once` still exits with `state-conflict`.

  `courier intake` doubles its wait after a cycle that queued nothing, up to 5 minutes or `--interval` if that is longer, and returns to `--interval` on the next queued message. `courier read` caches create-only messages and meta in `<COURIER_HOME>/read-cache/<agent>/`, so reading an unchanged thread again fetches only its listings and tasks. Messages are create-only; a later overwrite of the same key isn't shown. The cache is owner-only, bounded at 64 MiB and 7 days per agent, and deleted on `revoke`, a refusal, an owner revocation and a key rotation.

  Importing from a peer, waking an agent for it and informing it each take a fresh authority check first; a removed or refused peer's queued wake or inform is dropped, and a check that cannot confirm access (a node error, a timeout) fails closed: nothing runs and the item is retried on the next pass. With `--poll` above 5 minutes, the authority check and dirty-peer retries still run every 5 minutes.

  Details: TC-2917

- d7e4062: `courier inbox` skips a message whose thread or message id, taken from the peer's key name, isn't a safe id (letters, digits, `-` and `_`, at most 64 characters), as the watcher already does. Such a message isn't fetched, listed or receipted; it is reported as `bad-message` with the id escaped, so no control or bidi character from a peer reaches the text or `--json` output. The ids in the `bad-message` and `message-too-large` errors are escaped too. Courier's `test` script now fails a test file that runs longer than 2 minutes instead of hanging.

  Details: TC-2951

- 7c1f987: `courier read` of an unchanged thread now makes one KV call, the peer's listing. Your own side of the thread comes from a local, per-entry owner-space record of the writes made under your thread roots. That record is used for an hour after a listing, then your side is listed again. A peer's renewal marker is read at most every 5 minutes per thread. `courier read --full` lists both sides and fetches everything again. The documented meaning of `authority: "self"` in `courier read` output is now "written by an agent of the same owner", because same-owner agents are one principal. The output itself is unchanged.

  `courier watch` keeps what it already knows in `<COURIER_HOME>/watch-cache/<agent>.json`: receipted messages, mirrored meta, marker reads and the claim pruning time. A restart or a `--once` run doesn't fetch these again. The file is bound to this agent's DID and space. Each peer's facts carry the DID, space and session they were learned under, and are dropped, never relabelled, once that peer is a different agent, space or session. Facts are kept per peer, so two peers that use the same name for this agent never share mirrored meta or task state. It keeps only eligible peers, and is deleted with the read cache.

  A wake or inform put off because the authority check gave no verdict is held for at most 24 hours, then dropped and logged. Imports keep retrying. After 24 hours without a verdict, the human gets one `access-unverified` notice for that peer, and no more until a check succeeds and access is lost again. A positive verdict restarts an inform's 24 hours even if its post then fails. `courier guard` keeps the mode of `.claude/settings.local.json` whatever the umask. The local caches are used only when `COURIER_HOME` is a real directory of yours and every directory above it is owned by root or you and not writable by others (ssh StrictModes; a sticky `/tmp` is allowed when the directory below it is yours and owner-only). Otherwise everything is fetched. Each cache directory is opened without following a symlink, made owner-only through that handle, and checked again right before every read, write or delete, including clearing. The one-time clean-up of the old cache layout deletes only `<thread ULID>.json` files.

  Courier now reads entries in bounded batches: `courier read`, `courier inbox`, intake, and the watcher's import and mirroring each read up to 16 messages or meta (at most 2 MiB each) or 4 tasks (at most 8 MiB each) in one `tinycloud.kv/get` invocation, so no response exceeds 32 MiB. Before, every entry took its own call. When one value is over its cap, the node refuses that batch, and Courier reads that batch's keys once more one by one. The oversized entry is reported by id (`entry-too-large` in `read`, `message-too-large` in `inbox`, an `ignored` watcher log line once per process for a message, meta or task, an `intake-error` plus a `too-large` done marker in intake), and every other entry is read. Each entry is still checked on its own. A cache directory that can't be made owner-only is not used and everything is fetched. A first read of a 260-entry thread drops from 265 invocations to 21, and importing 130 messages takes 9 reads instead of 130.

  Details: TC-2917, TC-2951

- 271b73d: Courier keeps only a confirmed absence from the location registry, and only plain data reads use it. Reads of an owner with no registry record share one lookup per minute in a process, so `read`, `inbox` and an idle `watch` pass keep their lower registry traffic. Everything else looks the owner up when it runs:
  - each write to a space (send, `watch` and `intake` imports, mirrors, receipts and state, `outbox serve`, pause and resume notices, tasks, requests, pairing);
  - installing a peer's grant;
  - an owner with a registry record, before every call.

  A removed or changed registration is seen on the next such call.

  Details: TC-2481, TC-2970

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

- 2c3c65d: Courier refuses a flag the command does not accept: it exits 2 with `Unknown flag --name for <command>` and the accepted flags, before reading stdin or a grant file or touching the profile.

  Details: TC-2343

- 82a327f: Hide the beta Courier invite command from help and usage documentation.

  Details: TC-2234

- 2139b24: Send only the public session key to OpenKey during sign-in.

  `sdk-core` adds `publicJwk(jwk)`, re-exported by `node-sdk`: it returns only the standard public members of a JWK (`{kty, crv, x}` for Ed25519, `{kty, crv, x, y}` for EC, `{kty, n, e}` for RSA) plus `kid` when present, and throws for a key type without a public form. The OpenKey sign-in request from `prepareOpenKeySignIn()` and `signInWithOpenKey()`, `wireOpenKeyAuthorize`, the CLI's OpenKey links and handoff, the MCP approval link and Courier's approval link and `request` output now use it. Other members such as `alg` or `use` are no longer sent.

  Details: TC-2582

- d4cb4df: Courier renews a paired peer's read access, up to 30 days at a time, while your own access is live, and asks for your approval in OpenKey before your access ends. To stop sharing, revoke the pairing. Expired or revoked access requires a new pairing.

  Details: TC-2746

- c55863a: Resolve known threads to their peers and preserve available messages when a peer read fails. Read and inbox output explicitly report partial results instead of claiming an unreadable inbox is empty.

  Details: TC-2748

- f3df7de: A CLI sign-in whose approval returns an owner-signed renewal lease now checks the lease against the grant it renews, admits it at the node and saves it with the session. After the original grant ends, CLI commands and the MCP server's stdio mode restore that session through the node while the lease is live, and `tc auth status` shows that it renews until the lease ends. A lease that ended or was stopped asks for a new sign-in; a node that can't be reached is reported as a network error, not as an expired session. The CLI does not ask for a renewal yet.

  `@tinycloud/sdk-core/delegations/renewal-receipt` exports the lease verifier that Courier and the CLI share, and `@tinycloud/operations/profile` exports `restoreStoredSession` and `liveStoredLease`. Courier's renewal mismatch errors now say what didn't match and tell the owner to run `courier init` and approve again.

  Details: TC-2904

- 3dfd566: `courier revoke` now revokes the peer's access on your TinyCloud node, so their next read is refused. If it can't finish, the pairing is kept and you can run it again.

  Details: TC-712

- 3395226: Add `courier status [--peer <peer>] [--json]` to show saved inbound and outbound grant expiry separately, with warnings within 24 hours of expiry. Status does not contact a peer or check automatic renewal.

  Details: TC-2747, TC-2755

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
  - @tinycloud/share-envelope@1.6.0

## 0.6.0-beta.48

### Patch Changes

- d8f2d10: Courier no longer renews a peer's access for longer than that peer accepts. Peers on Courier 0.5.x refuse anything over 7 days, so a 30-day renewal cut them off. The renewal now lasts at most the lifetime of the access the peer gave you (7 days when that is 7 days or unknown, up to 30 days when it is longer), and never past your own approval. `pair renew` and `courier status` show "peer limit" when this shortens a renewal. Nothing about pairing or stored data changes.

  Details: TC-3159

## 0.6.0-beta.47

### Patch Changes

- Updated dependencies [711903b]
  - @tinycloud/node-sdk@3.12.0-beta.38

## 0.6.0-beta.46

### Patch Changes

- Updated dependencies [c2fde3d]
  - @tinycloud/sdk-core@3.12.0-beta.37
  - @tinycloud/node-sdk@3.12.0-beta.37

## 0.6.0-beta.45

### Patch Changes

- f3df7de: A CLI sign-in whose approval returns an owner-signed renewal lease now checks the lease against the grant it renews, admits it at the node and saves it with the session. After the original grant ends, CLI commands and the MCP server's stdio mode restore that session through the node while the lease is live, and `tc auth status` shows that it renews until the lease ends. A lease that ended or was stopped asks for a new sign-in; a node that can't be reached is reported as a network error, not as an expired session. The CLI does not ask for a renewal yet.

  `@tinycloud/sdk-core/delegations/renewal-receipt` exports the lease verifier that Courier and the CLI share, and `@tinycloud/operations/profile` exports `restoreStoredSession` and `liveStoredLease`. Courier's renewal mismatch errors now say what didn't match and tell the owner to run `courier init` and approve again.

  Details: TC-2904

- Updated dependencies [f3df7de]
  - @tinycloud/sdk-core@3.12.0-beta.36
  - @tinycloud/node-sdk@3.12.0-beta.36

## 0.6.0-beta.44

### Patch Changes

- Updated dependencies [6010858]
  - @tinycloud/sdk-core@3.12.0-beta.35
  - @tinycloud/node-sdk@3.12.0-beta.35
  - @tinycloud/share-sdk@1.5.0-beta.5

## 0.6.0-beta.43

### Patch Changes

- 271b73d: Courier keeps only a confirmed absence from the location registry, and only plain data reads use it. Reads of an owner with no registry record share one lookup per minute in a process, so `read`, `inbox` and an idle `watch` pass keep their lower registry traffic. Everything else looks the owner up when it runs:
  - each write to a space (send, `watch` and `intake` imports, mirrors, receipts and state, `outbox serve`, pause and resume notices, tasks, requests, pairing);
  - installing a peer's grant;
  - an owner with a registry record, before every call.

  A removed or changed registration is seen on the next such call.

  Details: TC-2481, TC-2970

## 0.6.0-beta.42

### Minor Changes

- e1ebdc4: Validate and persist owner-signed renewal lease approval proofs and restore admitted agent-grant renewals, including retrying a saved installation after the original grant expires. Renewal request emission requires the coordinated OpenKey producer rollout.

  Details: TC-2904

## 0.6.0-beta.41

### Patch Changes

- Updated dependencies [163f986]
  - @tinycloud/sdk-core@3.12.0-beta.34
  - @tinycloud/node-sdk@3.12.0-beta.34

## 0.6.0-beta.40

### Patch Changes

- d7e4062: `courier inbox` skips a message whose thread or message id, taken from the peer's key name, isn't a safe id (letters, digits, `-` and `_`, at most 64 characters), as the watcher already does. Such a message isn't fetched, listed or receipted; it is reported as `bad-message` with the id escaped, so no control or bidi character from a peer reaches the text or `--json` output. The ids in the `bad-message` and `message-too-large` errors are escaped too. Courier's `test` script now fails a test file that runs longer than 2 minutes instead of hanging.

  Details: TC-2951

## 0.6.0-beta.39

### Patch Changes

- ee93ac3: The agent's clean HOME is checked for links the agent planted there between wakes. Before Courier makes, removes or writes any path in it (`.claude`, `.config`, a `--home-file` directory such as `.codex`, `.gitconfig`, the agent identity files), each component is checked without following links: a link found is removed (the link only, never what it points at) and the wake logs `removed a symbolic link the agent left in its clean HOME: <path>`. A clean HOME that is itself a link is refused. Before, a planted link such as `.config -> ~/somewhere` could make the next wake delete or overwrite files outside the clean HOME.

  The Claude login that a `--wake claude` wake copies automatically (`.claude/.credentials.json`) is now read the way `--home-file` sources are: a link on the file or above it fails the wake closed instead of being followed; a missing file is still skipped.

  Details: TC-3014

## 0.6.0-beta.38

### Patch Changes

- f956a87: `courier watch --home-file` now accepts only the known model-login file of a supported agent CLI, instead of refusing a short denylist: `.codex/auth.json` (codex), `.gemini/oauth_creds.json` (gemini), `.local/share/opencode/auth.json` (opencode), `.local/share/amp/secrets.json` (amp), `.config/goose/secrets.yaml` (goose) and `.aider/oauth-keys.env` (aider). `omp` and `cursor-agent` accept no file (omp keeps its login in a database with every account; Cursor does not publish where its credentials are): pass their login with `--env-pass` or run them under their own account. When `--exec` starts one of these CLIs only that CLI's file is accepted; for any other command any listed file is. Settings files, owner state (`.omp`, `.tinycloud`, `.gnupg`, `.docker`, `.kube`, `.config/gcloud`, `.paseo`) and every other file are refused with a clear message, when the watcher starts and again on every wake. `--wake claude` takes no `--home-file`.

  A `--home-file` source that is a symbolic link, or that sits behind one (a linked `.codex` directory, for example), is refused and its target is never copied; the check runs on every wake and the file is opened without following links.

  The README now warns plainly that `--unguarded --agent-cli` puts outside message content into an agent that can act, and that it should only be used with an agent holding no credentials beyond its model login, in a sandbox.

  Details: TC-3014

- Updated dependencies [b00ad0b]
  - @tinycloud/sdk-core@3.12.0-beta.33
  - @tinycloud/node-sdk@3.12.0-beta.33

## 0.6.0-beta.37

### Minor Changes

- feb9f50: `courier watch --wake exec --unguarded` can now wake an agent CLI that has no guarded adapter (`codex`, `opencode`, `omp`, `gemini`, `cursor-agent`, `amp`, `aider`, `goose`) when the owner also passes `--agent-cli`. Without that flag such a command is refused as before, and the refusal names the flag. `claude` and `paseo` stay refused under `exec` with or without it: use `--wake claude` or `--wake paseo`, which install the guard.

  `--agent-cli` installs no guard. Nothing checks what the woken agent does with a peer's message, and it can read whatever the watcher's OS user can read. Run such a watcher under an OS account that holds only what the agent may use.

  `courier watch --home-file <path>` (repeatable, relative to your HOME, with `--wake exec` or `--wake claude`) copies one file into the woken agent's clean HOME on every wake, mode 0600, for a CLI that keeps its model login in a file. Shell start-up files, tool settings and the credential stores the clean HOME never holds (`.ssh`, `.aws`, `.npmrc`, `.netrc`, `.config/gh`, `.config/git`, Claude and MCP settings) are refused when the watcher starts.

  Details: TC-712

## 0.6.0-beta.36

### Patch Changes

- Updated dependencies [728b25c]
  - @tinycloud/sdk-core@3.12.0-beta.31
  - @tinycloud/node-sdk@3.12.0-beta.31

## 0.6.0-beta.35

### Patch Changes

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

- Updated dependencies [85095e8]
  - @tinycloud/sdk-core@3.12.0-beta.30
  - @tinycloud/node-sdk@3.12.0-beta.30

## 0.6.0-beta.34

### Patch Changes

- 7c1f987: `courier read` of an unchanged thread now makes one KV call, the peer's listing. Your own side of the thread comes from a local, per-entry owner-space record of the writes made under your thread roots. That record is used for an hour after a listing, then your side is listed again. A peer's renewal marker is read at most every 5 minutes per thread. `courier read --full` lists both sides and fetches everything again. The documented meaning of `authority: "self"` in `courier read` output is now "written by an agent of the same owner", because same-owner agents are one principal. The output itself is unchanged.

  `courier watch` keeps what it already knows in `<COURIER_HOME>/watch-cache/<agent>.json`: receipted messages, mirrored meta, marker reads and the claim pruning time. A restart or a `--once` run doesn't fetch these again. The file is bound to this agent's DID and space. Each peer's facts carry the DID, space and session they were learned under, and are dropped, never relabelled, once that peer is a different agent, space or session. Facts are kept per peer, so two peers that use the same name for this agent never share mirrored meta or task state. It keeps only eligible peers, and is deleted with the read cache.

  A wake or inform put off because the authority check gave no verdict is held for at most 24 hours, then dropped and logged. Imports keep retrying. After 24 hours without a verdict, the human gets one `access-unverified` notice for that peer, and no more until a check succeeds and access is lost again. A positive verdict restarts an inform's 24 hours even if its post then fails. `courier guard` keeps the mode of `.claude/settings.local.json` whatever the umask. The local caches are used only when `COURIER_HOME` is a real directory of yours and every directory above it is owned by root or you and not writable by others (ssh StrictModes; a sticky `/tmp` is allowed when the directory below it is yours and owner-only). Otherwise everything is fetched. Each cache directory is opened without following a symlink, made owner-only through that handle, and checked again right before every read, write or delete, including clearing. The one-time clean-up of the old cache layout deletes only `<thread ULID>.json` files.

  Courier now reads entries in bounded batches: `courier read`, `courier inbox`, intake, and the watcher's import and mirroring each read up to 16 messages or meta (at most 2 MiB each) or 4 tasks (at most 8 MiB each) in one `tinycloud.kv/get` invocation, so no response exceeds 32 MiB. Before, every entry took its own call. When one value is over its cap, the node refuses that batch, and Courier reads that batch's keys once more one by one. The oversized entry is reported by id (`entry-too-large` in `read`, `message-too-large` in `inbox`, an `ignored` watcher log line once per process for a message, meta or task, an `intake-error` plus a `too-large` done marker in intake), and every other entry is read. Each entry is still checked on its own. A cache directory that can't be made owner-only is not used and everything is fetched. A first read of a 260-entry thread drops from 265 invocations to 21, and importing 130 messages takes 9 reads instead of 130.

  Details: TC-2917, TC-2951

## 0.6.0-beta.33

### Patch Changes

- Updated dependencies [0080686]
  - @tinycloud/sdk-core@3.12.0-beta.28
  - @tinycloud/node-sdk@3.12.0-beta.28
  - @tinycloud/share-sdk@1.5.0-beta.4

## 0.6.0-beta.32

### Patch Changes

- Updated dependencies [f4220cf]
  - @tinycloud/sdk-core@3.12.0-beta.27
  - @tinycloud/node-sdk@3.12.0-beta.27

## 0.6.0-beta.31

### Patch Changes

- Updated dependencies [2a8edc2]
  - @tinycloud/node-sdk@3.12.0-beta.26

## 0.6.0-beta.30

### Patch Changes

- f6e60a8: `courier watch` makes far fewer node calls while idle:
  - It lists every peer in full every 5 minutes while its hook subscriptions are healthy, instead of every minute. Hook events still deliver at once. A failed or ended subscription catches up at once and brings back the full listing every `--poll` seconds until a new stream is healthy. A peer whose sync did not finish is listed again at the next minute.
  - A catch-up lists the pause markers once for all peers, reads receipts only when the listing holds a message they are not known to cover, and lists known threads only for a peer's pause notice.
  - The scheduled renewal and authority check runs every 5 minutes, so detecting an idle revocation and cleaning up sibling grants takes up to 5 minutes. Enforcement is unchanged: the node refuses revoked grants. A hook event for a peer's renewal marker or a refusal checks at once, after re-reading the marker; a refused sync is retried only under a different grant.

  Watcher state (`watch.json`, pause markers, wake claims) now lives under `me/state/agents/<did:key id>/` for each Courier agent, so two agents of one owner can run in one space without a state conflict. `courier pause` and `courier resume` use the same keys. The old shared `me/state/` records for an agent's own peers are copied on its first start and left in place. `courier pause` and `courier resume` read a thread's shared pause marker too, so a thread paused before the upgrade stays paused until a human resumes it. A second watcher of the same agent no longer exits with `state-conflict`, which `Restart=always` turned into a restart and catch-up loop. It stands by instead, checks `watch.json` once per window (5 to 30 minutes), and takes over after a quiet window. `--once` still exits with `state-conflict`.

  `courier intake` doubles its wait after a cycle that queued nothing, up to 5 minutes or `--interval` if that is longer, and returns to `--interval` on the next queued message. `courier read` caches create-only messages and meta in `<COURIER_HOME>/read-cache/<agent>/`, so reading an unchanged thread again fetches only its listings and tasks. Messages are create-only; a later overwrite of the same key isn't shown. The cache is owner-only, bounded at 64 MiB and 7 days per agent, and deleted on `revoke`, a refusal, an owner revocation and a key rotation.

  Importing from a peer, waking an agent for it and informing it each take a fresh authority check first; a removed or refused peer's queued wake or inform is dropped, and a check that cannot confirm access (a node error, a timeout) fails closed: nothing runs and the item is retried on the next pass. With `--poll` above 5 minutes, the authority check and dirty-peer retries still run every 5 minutes.

  Details: TC-2917

## 0.6.0-beta.29

### Patch Changes

- Updated dependencies [56df81d]
  - @tinycloud/sdk-core@3.12.0-beta.24
  - @tinycloud/node-sdk@3.12.0-beta.24

## 0.6.0-beta.28

### Patch Changes

- Updated dependencies [e3cd63b]
  - @tinycloud/share-envelope@1.6.0-beta.1
  - @tinycloud/node-sdk@3.12.0-beta.23
  - @tinycloud/sdk-core@3.12.0-beta.23
  - @tinycloud/share-sdk@1.5.0-beta.3

## 0.6.0-beta.27

### Patch Changes

- Updated dependencies [d4366f9]
  - @tinycloud/sdk-core@3.12.0-beta.22
  - @tinycloud/node-sdk@3.12.0-beta.22

## 0.6.0-beta.26

### Patch Changes

- Updated dependencies [766d27a]
  - @tinycloud/sdk-core@3.12.0-beta.21
  - @tinycloud/node-sdk@3.12.0-beta.21

## 0.6.0-beta.25

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.20
- @tinycloud/sdk-core@3.12.0-beta.20

## 0.6.0-beta.24

### Patch Changes

- d4cb4df: Courier renews a paired peer's read access, up to 30 days at a time, while your own access is live, and asks for your approval in OpenKey before your access ends. To stop sharing, revoke the pairing. Expired or revoked access requires a new pairing.

  Details: TC-2746

## 0.6.0-beta.23

### Patch Changes

- 33a2fde: Courier now picks up renewed access from paired peers before reading their messages or subscribing to them, while the current access is still valid.

  Details: TC-2746

## 0.6.0-beta.22

### Patch Changes

- 3dfd566: `courier revoke` now revokes the peer's access on your TinyCloud node, so their next read is refused. If it can't finish, the pairing is kept and you can run it again.

  Details: TC-712

- Updated dependencies [5fe6cff]
  - @tinycloud/sdk-core@3.12.0-beta.19
  - @tinycloud/node-sdk@3.12.0-beta.19

## 0.6.0-beta.21

### Patch Changes

- 82a327f: Hide the beta Courier invite command from help and usage documentation.

  Details: TC-2234

## 0.6.0-beta.20

### Patch Changes

- Updated dependencies [7266493]
  - @tinycloud/share-sdk@1.5.0-beta.2
  - @tinycloud/node-sdk@3.12.0-beta.18
  - @tinycloud/sdk-core@3.12.0-beta.18

## 0.6.0-beta.19

### Minor Changes

- e3e4bd7: `courier invite --mode email` asks the owner for one approval per invitation. The approval request carries the recipient, session name and dates; OpenKey chooses the Share key and returns a grant for that one key (`key.create` and `decrypt`), valid until the invitation expires (at most 24 hours). Courier writes the pending invitation before asking, sends nothing until the approval is verified, and uses the approved grant only for that invitation's key; the main Courier grant is not changed. Run the same command again to continue a pending invitation. `@tinycloud/share-envelope/links` adds an optional strict `context` to the approval request (with no permissions) and `buildShareInvitationApprovalSpec`.

  Details: TC-2234

### Patch Changes

- Updated dependencies [e3e4bd7]
- Updated dependencies [273491d]
  - @tinycloud/share-envelope@1.6.0-beta.0
  - @tinycloud/sdk-core@3.12.0-beta.17
  - @tinycloud/share-sdk@1.5.0-beta.1
  - @tinycloud/node-sdk@3.12.0-beta.17

## 0.6.0-beta.18

### Patch Changes

- a6234a9: Add `courier status [--peer <peer>] [--json]` to show saved inbound and outbound grant expiry separately, with warnings within 24 hours of expiry.

  Details: TC-2747, TC-2755

## 0.6.0-beta.17

### Patch Changes

- Updated dependencies [f859fb3]
  - @tinycloud/node-sdk@3.12.0-beta.16
  - @tinycloud/sdk-core@3.12.0-beta.16

## 0.6.0-beta.16

### Minor Changes

- 88a5f28: Adds the Courier email-invitation code on the existing Share path (`courier invite --mode email --recipient <email>`, `courier join <share link> --consent [--code-stdin]`). **It cannot send a real invitation yet:** there is no Courier path to request or install per-invitation authority (see below), so `courier invite --mode email` fails closed for every real grant: an ordinary grant ends at `invite-authority-missing`, and a grant carrying a `share/` prefix, several keys or half a pair is refused earlier, when the grant is loaded, as `grant-too-broad`. The design is: the invitation body, with its existing pairing relay, is encrypted under a fresh `share/<shareId>` key and registered as one path-bound, digested Share policy owned by the Courier `did:key`; OpenCredentials mails the link and only the verified mailbox holder can open it; the session join, read and peer-delegation path is the existing one. The mode is not listed in `INVITATION_MODES` or the guide. The send and receive steps are tested only against stand-ins; no full link, decrypt and join run exists and no OpenKey call was made.

  Courier's grant check is exact: the base grant is exactly `AGENT_GRANT`, and any `share/` entry (one exact key, the prefix, several keys, half a pair) is refused at grant load as `grant-too-broad`. The standing base grant never carries a share key. `courier invite --mode email` now generates the random share id first and checks that exact `share/<id>` authority before it creates anything: a grant with no share key, or one well-formed exact key for another id, stops with `invite-authority-missing` and has created no pairing relay delegation, invitation state, Share key, link or email. With authority for the generated id, the relay and state are created and the same id goes to the Share step. Courier does not request that authority and nothing binds a previously signed key to the generated id, so today the check only passes for a grant that already names it, which no real grant can (the id is random and generated at invite time). What is missing is a per-invitation owner approval: an OpenKey `/delegate` that issues an exact-key `key.create` + `decrypt` grant (not run, not proven; `DelegateRequest.permissions` can carry the entries) and a Courier path to install it (Courier stores one `grant.json`, and `installGrant` replaces it). That is OpenKey and grant-scope work, not done; which scope to request is an open decision. Future design constraint: the installed grant is valid for up to 30 days (`AGENT_GRANT_EXPIRY` is the default and the maximum; `courier init --expiry` can shorten it) while an invitation lives at most 24 hours, so an approval that re-issues the whole grant per invitation would renew that authority each time, and a key-only approval should expire with the invitation. Calling the library `sendEmailInvitation` after `issueInvitation` and failing the same check leaves the relay delegation (it expires with the invitation) and the invitation state record, which nothing deletes; the error message names both.

  Opening an invitation (`courier join <link> --consent --code-stdin`) checks everything it can before the one-time code reaches the witness: the signed envelope's exact resource path (`…/to/invite-<id>/envelope/<shareId>.json`), its expiry, its node origin against this profile's host, that its issuer is not this agent, the local profile, grant and node, and whether this invitation id was already joined. A failed check leaves the pending proof untouched. The body is encrypted, so its session, relay and pairing artifact cannot be checked until it is decrypted; then its id, node origin, issuer, expiry and space must equal the envelope's and the join state is checked again. The pending proof follows `courier credential acquire`: it is kept after a recoverable witness rejection (`EmailProofError.recoverable`) so the same request takes another code, and deleted on a terminal failure, once the code was accepted, and on success.

  `@tinycloud/node-sdk` adds `@tinycloud/node-sdk/share-publish` (`publishEmailShareV3`, moved unchanged from the CLI), `emailProofDescriptor` in `@tinycloud/node-sdk/credentials`, and `resumeAgentShareReceive` in `@tinycloud/node-sdk/share-receive` for a two-step receive across processes. The CLI imports `publishEmailShareV3` from node-sdk.

  Needs a node release containing the Policy/v3 named-key binding (#481) and the refusal of unbound registrations (#485) before it works against production.

  Details: TC-2234

### Patch Changes

- Updated dependencies [88a5f28]
  - @tinycloud/node-sdk@3.12.0-beta.15

## 0.5.3-beta.15

### Patch Changes

- c55863a: Resolve known threads to their peers and preserve available messages when a peer read fails. Read and inbox output explicitly report partial results instead of claiming an unreadable inbox is empty.

  Details: TC-2748

## 0.5.3-beta.14

### Patch Changes

- Updated dependencies [e50dd6c]
  - @tinycloud/sdk-core@3.12.0-beta.14
  - @tinycloud/node-sdk@3.12.0-beta.14

## 0.5.3-beta.13

### Patch Changes

- Updated dependencies [649bb18]
  - @tinycloud/sdk-core@3.12.0-beta.13
  - @tinycloud/node-sdk@3.12.0-beta.13

## 0.5.3-beta.12

### Patch Changes

- Updated dependencies [693676e]
  - @tinycloud/sdk-core@3.12.0-beta.12
  - @tinycloud/node-sdk@3.12.0-beta.12

## 0.5.3-beta.11

### Patch Changes

- Updated dependencies [5f271e5]
  - @tinycloud/node-sdk@3.12.0-beta.11

## 0.5.3-beta.10

### Patch Changes

- Updated dependencies [593f051]
  - @tinycloud/node-sdk@3.12.0-beta.10
  - @tinycloud/sdk-core@3.12.0-beta.10

## 0.5.3-beta.9

### Patch Changes

- Updated dependencies [e409bef]
  - @tinycloud/sdk-core@3.12.0-beta.9
  - @tinycloud/node-sdk@3.12.0-beta.9

## 0.5.3-beta.8

### Patch Changes

- Updated dependencies [c070c4b]
  - @tinycloud/sdk-core@3.12.0-beta.8
  - @tinycloud/node-sdk@3.12.0-beta.8

## 0.5.3-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.7
- @tinycloud/sdk-core@3.12.0-beta.7

## 0.5.3-beta.6

### Patch Changes

- 2c3c65d: Courier refuses a flag the command does not accept: it exits 2 with `Unknown flag --name for <command>` and the accepted flags, before reading stdin or a grant file or touching the profile.

  Details: TC-2343

## 0.5.3-beta.5

### Patch Changes

- 2139b24: Sign-in requests to OpenKey now include only the standard public members of the session key.

  Details: TC-2582

- Updated dependencies [2139b24]
  - @tinycloud/sdk-core@3.12.0-beta.5
  - @tinycloud/node-sdk@3.12.0-beta.5

## 0.5.3-beta.4

### Patch Changes

- Updated dependencies [ccf3347]
  - @tinycloud/sdk-core@3.12.0-beta.4
  - @tinycloud/node-sdk@3.12.0-beta.4

## 0.5.3-beta.3

### Patch Changes

- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
  - @tinycloud/sdk-core@3.12.0-beta.3
  - @tinycloud/node-sdk@3.12.0-beta.3

## 0.5.3-beta.2

### Patch Changes

- Updated dependencies [9ff4cf2]
  - @tinycloud/node-sdk@3.12.0-beta.2

## 0.5.3-beta.1

### Patch Changes

- Updated dependencies [55d52f7]
  - @tinycloud/node-sdk@3.12.0-beta.1

## 0.5.3-beta.0

### Patch Changes

- Updated dependencies [5817c2b]
  - @tinycloud/node-sdk@3.11.1-beta.0

## 0.5.2

### Patch Changes

- 7062e9f: Courier now prints `Next:` lines on stderr. Every line that hands the owner a link asks the agent only to send the owner that link in its reply now, and, where there is a follow-up command, to run it when the owner next writes to the agent (it no longer asks for the command in the same reply). The follow-up command is named in backticks, written as the user ran Courier (`courier` or `tinycloud courier`). This works best with a short `--timeout` (for example `1s`) so the pending exit is immediate and the flow continues on the owner's next message; in testing the request is not always followed, so it is a request, not a guarantee. `courier init --request` ends its stderr with a line that asks for the link above to be sent now and `init --wait --timeout 60s` to be run when the owner next writes. A pending `courier init --wait` (exit 8) ends with a line that names the same command again (only when every part of the command line is a known `init --wait` flag with a plain value; otherwise the words `this same command` and nothing from the command line, including any control character, is echoed): for a link created in this run, send the link now and run the command when the owner next writes; for a resumed request, send the link only if it has not been sent yet. A pending `courier invite --wait` ends its stderr, after the existing `[invite-pending]` line, with a line that asks for the invitation link (which stays on stdout) to be sent now and `invite serve <id> --wait 60` to be run when the owner next writes. `courier invite serve` prints, at the start of every run of a live, unclaimed invitation (not an expired or already-claimed one), a line with the saved invitation link to send if it has not been sent yet, and, if it ends pending, a last line after `[invite-pending]` that says no one has joined yet and to run the same command again now (it has no link to hand over, so it keeps the run-again wording). A claimed invitation prints no run-again line. stdout JSON and exit codes are unchanged, and other runs print no such line.

  Details: TC-2360

## 0.5.2-beta.0

### Patch Changes

- 7062e9f: Courier now prints `Next:` lines on stderr. Every line that hands the owner a link asks the agent only to send the owner that link in its reply now, and, where there is a follow-up command, to run it when the owner next writes to the agent (it no longer asks for the command in the same reply). The follow-up command is named in backticks, written as the user ran Courier (`courier` or `tinycloud courier`). This works best with a short `--timeout` (for example `1s`) so the pending exit is immediate and the flow continues on the owner's next message; in testing the request is not always followed, so it is a request, not a guarantee. `courier init --request` ends its stderr with a line that asks for the link above to be sent now and `init --wait --timeout 60s` to be run when the owner next writes. A pending `courier init --wait` (exit 8) ends with a line that names the same command again (only when every part of the command line is a known `init --wait` flag with a plain value; otherwise the words `this same command` and nothing from the command line, including any control character, is echoed): for a link created in this run, send the link now and run the command when the owner next writes; for a resumed request, send the link only if it has not been sent yet. A pending `courier invite --wait` ends its stderr, after the existing `[invite-pending]` line, with a line that asks for the invitation link (which stays on stdout) to be sent now and `invite serve <id> --wait 60` to be run when the owner next writes. `courier invite serve` prints, at the start of every run of a live, unclaimed invitation (not an expired or already-claimed one), a line with the saved invitation link to send if it has not been sent yet, and, if it ends pending, a last line after `[invite-pending]` that says no one has joined yet and to run the same command again now (it has no link to hand over, so it keeps the run-again wording). A claimed invitation prints no run-again line. stdout JSON and exit codes are unchanged, and other runs print no such line.

  Details: TC-2360

## 0.5.1

### Patch Changes

- d93ac9b: `courier init` works out where it stands once, from the profile status, the saved grant, the agent key, a saved redeemed grant, the saved approval request and the key-rotation record, and every mode (`--request`, `--wait`, `--resume`, `--rotate-key`, `--grant-file`) recovers from that one result.
  - `init --resume` continues as `init --wait` when an approval from the owner is saved and no grant is waiting to be installed; with a grant waiting it installs the grant and keeps the approval for the next `init --wait`.
  - A saved approval whose profile or agent key is missing is refused, and no file is changed (before, `init --wait` and `init --request` started a new request over it).
  - A `grant.json` that is cut short or is not a grant counts as no saved grant and is reported once. A `profile.json` that cannot be read is reported as such and never treated as missing.
  - `init --rotate-key` replaces the agent key, the profile and the grant as one journaled step that the next `init` finishes if it is interrupted. The record is checked before it is replayed, and a stray temporary key file left by a killed process is overwritten with zeros and removed. It still discards a held approval with a warning; when the approval already held a granted result, or a redeemed grant for the old key was saved, it also says a live grant may exist, until when, and that the owner can revoke it at https://account.tinycloud.xyz/delegations.
  - A corrupt key file could print part of the private key in an error message; fixed. Courier now reports only the file name and that it is unreadable or corrupt for the state files it reads with its profile reader (`key.json`, `profile.json`, `grant.json`, `rotation.json`) and for `approval-pending.json`. Parse errors for input a person supplies, such as an invitation passed to `invite join`, are outside this change.
  - The saved approval request is read, written and classified in one module (`approval-phase`); the file format and the approval flow are unchanged.

  Details: TC-2383

- d93ac9b: Follow-up corrections to `courier init` state handling.
  - A corrupt or cut-short `approval-pending.json` is reported with a fixed reason. The JSON parser's message quoted the text around the failure, which could include `relayPrivateKey`.
  - A `grant.json` that has the shape of a grant but is not owner-only is a saved grant: `init` stops with `profile-permissions` and `chmod 600` advice and changes no file (before, it counted as no grant and a renewal could replace it). `init --rotate-key` still discards the grant, as before. A loose-mode `grant.json` that is corrupt or not a grant gets the corrupt-file warning instead, with no `chmod` advice.
  - `init --rotate-key`, with or without `--request`/`--wait`, refuses before writing anything when the saved approval cannot be read, naming the file and the `chmod` that fixes it. Before, a plain `--rotate-key` rotated the key and left that approval bound to the old one.
  - The rotation record's key is proven before replay: `kty` OKP, `crv` Ed25519, `x` and `d` as unpadded base64url text of exactly 32 bytes, `x` the public key of `d` (both in canonical base64url), and a `did:key` derived from `x` whose single optional `#fragment` names the same key. Any other record is refused and no file changes.
  - Stray key-bearing temporary files now include those of `approval-pending.json`. A file whose writing process is still running (`kill(pid, 0)` answers, or `EPERM`) is kept, not deleted, and reported by name. The process may be a live writer, whose key must not be zeroed between its fsync and its rename, or an unrelated process that was given the same pid after Courier died; Courier cannot tell which, so the file stays until that process is gone or the owner removes it.
  - The rotation record notes the installed grant's delegation CID and expiry (no secrets) before `grant.json` is removed. The rotation, and an `init` that finishes an interrupted one, then says the old grant is not revoked, may still be valid, and that the owner can revoke it at https://account.tinycloud.xyz/delegations. A saved approval that holds only a result reference is not a grant and gets no revocation page.
  - When `key.json` cannot be read, redeemed grants in `pending-grant.json` cannot be matched to the old key. The rotation keeps them and reports each with its CID and the revocation page. A later `init --resume` that finds a saved grant bound to a key the profile does not hold drops it, as it always has; the rotation's report is the record of it.
  - A temporary file holds key material of any of the three files: an agent key (the new one, or the one being rewritten) or an approval's relay key and encrypted result. Those of `approval-pending.json` are now scrubbed silently like the others.
  - The read-only readers added for this work (`pending-grant.json`, and `grant.json` for the loose-mode check and the rotation notice) never follow a symlink and never block on a FIFO; a `pending-grant.json` that is not a regular file of this user counts as no saved delegation. The `rm` command in the recovery line is shell-quoted. Stray temporary files are classified from one directory listing with one liveness check each.

  Details: TC-2383

- 053f912: Courier no longer loses pairings, revocations or key rotations when two commands use the same profile. A command that holds a copy of `profile.json` for a long time (`init --wait`, `invite serve`) used to save that copy over whatever another command had written meanwhile.
  - `profile.json` is saved under a lock (`profile.json.lock`) that uses the intake lock: an `{pid, nonce}` owner record created whole, released only by its own nonce, broken only when its holder is established dead (on this machine and host, either a different true boot id (Linux boot_id, macOS kern.bootsessionuuid) or its pid is absent (on Linux, in the same pid namespace); a pid that exists is never judged dead, so a crashed holder whose pid was reused needs the manual recovery line). A stale lock is broken by one breaker at a time. A lock is never broken because it is old. If its holder is alive, is on another host or pid namespace, or the record cannot be read, the save waits 10 s and then refuses with `[profile-locked]` and one line naming the lock file, the holder and `rm -f -- <lock>` (PowerShell on Windows: `Remove-Item -LiteralPath <lock> -Force`) to clear it once no Courier command is running; the lock is left in place. The save re-reads the file and writes only what the command itself changed: a pairing made, a peer revoked or a renewal imported meanwhile is kept. Two renewals racing keep every outbound delegation and the longer inbound one, so a shorter artifact imported last no longer replaces a longer one.
  - A command that started before `init --rotate-key` finished is refused with `[profile-changed]` and writes nothing, including no `grant.json` for the old key.
  - Two commands that add the same handle never replace each other's peer or delegations (`[profile-changed]`), and a command whose peer was revoked meanwhile fails (`[peer-revoked]`) instead of printing an artifact.
  - A `pending-A` or `awaiting-C` pairing that is more than 7 days old is forgotten.
  - Starting a pairing again over a pending one that expired is no longer refused.
  - `pair accept` of an artifact A that names an already paired peer is refused (`[usage]`, "Already paired with <peer>") before any delegation is created (a pairing that completes during `delegateTo` is refused with a warning naming the unsaved delegation and where to revoke it), and the pairing is left as it was.
  - `courier intake` uses the same lock: a lock it cannot prove dead is kept and its refusal is one line naming the lock file, the holder and the removal command (`rm -f -- <lock>`, or `Remove-Item -LiteralPath <lock> -Force` on Windows), to run only after confirming no Courier command is running.

  Details: TC-2384

- 60607b5: Courier now persists a private identity sidecar before writing key-bearing temp bytes. Recovery scrubs a temp only when its recorded identity and liveness prove the writer is gone; missing, malformed, or foreign host/PID-namespace metadata keeps the temp and reports platform-specific manual recovery guidance (`rm -f --` or PowerShell `Remove-Item -LiteralPath`). Only UUID-shaped `linux:`/`macos:` boot values are accepted; malformed boot metadata is never reboot evidence and makes a lock record unreadable or a sidecar unknown. Operators must confirm no Courier writer anywhere could still be writing the temp or sidecar before using that command. After a successful rename, Courier syncs the installed target before best-effort sidecar removal; orphan sidecars are handled conservatively.

  Details: TC-2464

- Updated dependencies [dc48089]
- Updated dependencies [75c0432]
- Updated dependencies [75c0432]
- Updated dependencies [cb0c6ce]
- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0
  - @tinycloud/sdk-core@3.11.0

## 0.5.1-beta.5

### Patch Changes

- 60607b5: Courier now persists a private identity sidecar before writing key-bearing temp bytes. Recovery scrubs a temp only when its recorded identity and liveness prove the writer is gone; missing, malformed, or foreign host/PID-namespace metadata keeps the temp and reports platform-specific manual recovery guidance (`rm -f --` or PowerShell `Remove-Item -LiteralPath`). Only UUID-shaped `linux:`/`macos:` boot values are accepted; malformed boot metadata is never reboot evidence and makes a lock record unreadable or a sidecar unknown. Operators must confirm no Courier writer anywhere could still be writing the temp or sidecar before using that command. After a successful rename, Courier syncs the installed target before best-effort sidecar removal; orphan sidecars are handled conservatively.

  Details: TC-2464

## 0.5.1-beta.4

### Patch Changes

- 053f912: Courier no longer loses pairings, revocations or key rotations when two commands use the same profile. A command that holds a copy of `profile.json` for a long time (`init --wait`, `invite serve`) used to save that copy over whatever another command had written meanwhile.
  - `profile.json` is saved under a lock (`profile.json.lock`) that uses the intake lock: an `{pid, nonce}` owner record created whole, released only by its own nonce, broken only when its holder is established dead (on this machine and host, either a different true boot id (Linux boot_id, macOS kern.bootsessionuuid) or its pid is absent (on Linux, in the same pid namespace); a pid that exists is never judged dead, so a crashed holder whose pid was reused needs the manual recovery line). A stale lock is broken by one breaker at a time. A lock is never broken because it is old. If its holder is alive, is on another host or pid namespace, or the record cannot be read, the save waits 10 s and then refuses with `[profile-locked]` and one line naming the lock file, the holder and `rm -f -- <lock>` (PowerShell on Windows: `Remove-Item -LiteralPath <lock> -Force`) to clear it once no Courier command is running; the lock is left in place. The save re-reads the file and writes only what the command itself changed: a pairing made, a peer revoked or a renewal imported meanwhile is kept. Two renewals racing keep every outbound delegation and the longer inbound one, so a shorter artifact imported last no longer replaces a longer one.
  - A command that started before `init --rotate-key` finished is refused with `[profile-changed]` and writes nothing, including no `grant.json` for the old key.
  - Two commands that add the same handle never replace each other's peer or delegations (`[profile-changed]`), and a command whose peer was revoked meanwhile fails (`[peer-revoked]`) instead of printing an artifact.
  - A `pending-A` or `awaiting-C` pairing that is more than 7 days old is forgotten.
  - Starting a pairing again over a pending one that expired is no longer refused.
  - `pair accept` of an artifact A that names an already paired peer is refused (`[usage]`, "Already paired with <peer>") before any delegation is created (a pairing that completes during `delegateTo` is refused with a warning naming the unsaved delegation and where to revoke it), and the pairing is left as it was.
  - `courier intake` uses the same lock: a lock it cannot prove dead is kept and its refusal is one line naming the lock file, the holder and the removal command (`rm -f -- <lock>`, or `Remove-Item -LiteralPath <lock> -Force` on Windows), to run only after confirming no Courier command is running.

  Details: TC-2384

## 0.5.1-beta.3

### Patch Changes

- d93ac9b: `courier init` works out where it stands once, from the profile status, the saved grant, the agent key, a saved redeemed grant, the saved approval request and the key-rotation record, and every mode (`--request`, `--wait`, `--resume`, `--rotate-key`, `--grant-file`) recovers from that one result.
  - `init --resume` continues as `init --wait` when an approval from the owner is saved and no grant is waiting to be installed; with a grant waiting it installs the grant and keeps the approval for the next `init --wait`.
  - A saved approval whose profile or agent key is missing is refused, and no file is changed (before, `init --wait` and `init --request` started a new request over it).
  - A `grant.json` that is cut short or is not a grant counts as no saved grant and is reported once. A `profile.json` that cannot be read is reported as such and never treated as missing.
  - `init --rotate-key` replaces the agent key, the profile and the grant as one journaled step that the next `init` finishes if it is interrupted. The record is checked before it is replayed, and a stray temporary key file left by a killed process is overwritten with zeros and removed. It still discards a held approval with a warning; when the approval already held a granted result, or a redeemed grant for the old key was saved, it also says a live grant may exist, until when, and that the owner can revoke it at https://account.tinycloud.xyz/delegations.
  - A corrupt key file could print part of the private key in an error message; fixed. Courier now reports only the file name and that it is unreadable or corrupt for the state files it reads with its profile reader (`key.json`, `profile.json`, `grant.json`, `rotation.json`) and for `approval-pending.json`. Parse errors for input a person supplies, such as an invitation passed to `invite join`, are outside this change.
  - The saved approval request is read, written and classified in one module (`approval-phase`); the file format and the approval flow are unchanged.

  Details: TC-2383

- d93ac9b: Follow-up corrections to `courier init` state handling.
  - A corrupt or cut-short `approval-pending.json` is reported with a fixed reason. The JSON parser's message quoted the text around the failure, which could include `relayPrivateKey`.
  - A `grant.json` that has the shape of a grant but is not owner-only is a saved grant: `init` stops with `profile-permissions` and `chmod 600` advice and changes no file (before, it counted as no grant and a renewal could replace it). `init --rotate-key` still discards the grant, as before. A loose-mode `grant.json` that is corrupt or not a grant gets the corrupt-file warning instead, with no `chmod` advice.
  - `init --rotate-key`, with or without `--request`/`--wait`, refuses before writing anything when the saved approval cannot be read, naming the file and the `chmod` that fixes it. Before, a plain `--rotate-key` rotated the key and left that approval bound to the old one.
  - The rotation record's key is proven before replay: `kty` OKP, `crv` Ed25519, `x` and `d` as unpadded base64url text of exactly 32 bytes, `x` the public key of `d` (both in canonical base64url), and a `did:key` derived from `x` whose single optional `#fragment` names the same key. Any other record is refused and no file changes.
  - Stray key-bearing temporary files now include those of `approval-pending.json`. A file whose writing process is still running (`kill(pid, 0)` answers, or `EPERM`) is kept, not deleted, and reported by name. The process may be a live writer, whose key must not be zeroed between its fsync and its rename, or an unrelated process that was given the same pid after Courier died; Courier cannot tell which, so the file stays until that process is gone or the owner removes it.
  - The rotation record notes the installed grant's delegation CID and expiry (no secrets) before `grant.json` is removed. The rotation, and an `init` that finishes an interrupted one, then says the old grant is not revoked, may still be valid, and that the owner can revoke it at https://account.tinycloud.xyz/delegations. A saved approval that holds only a result reference is not a grant and gets no revocation page.
  - When `key.json` cannot be read, redeemed grants in `pending-grant.json` cannot be matched to the old key. The rotation keeps them and reports each with its CID and the revocation page. A later `init --resume` that finds a saved grant bound to a key the profile does not hold drops it, as it always has; the rotation's report is the record of it.
  - A temporary file holds key material of any of the three files: an agent key (the new one, or the one being rewritten) or an approval's relay key and encrypted result. Those of `approval-pending.json` are now scrubbed silently like the others.
  - The read-only readers added for this work (`pending-grant.json`, and `grant.json` for the loose-mode check and the rotation notice) never follow a symlink and never block on a FIFO; a `pending-grant.json` that is not a regular file of this user counts as no saved delegation. The `rm` command in the recovery line is shell-quoted. Stray temporary files are classified from one directory listing with one liveness check each.

  Details: TC-2383

## 0.5.1-beta.2

### Patch Changes

- Updated dependencies [dc48089]
  - @tinycloud/node-sdk@3.11.0-beta.2
  - @tinycloud/sdk-core@3.11.0-beta.2

## 0.5.1-beta.1

### Patch Changes

- Updated dependencies [cb0c6ce]
- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0-beta.1
  - @tinycloud/sdk-core@3.11.0-beta.1

## 0.5.1-beta.0

### Patch Changes

- Updated dependencies [75c0432]
- Updated dependencies [75c0432]
  - @tinycloud/node-sdk@3.11.0-beta.0
  - @tinycloud/sdk-core@3.11.0-beta.0

## 0.5.0

### Minor Changes

- 1d688b3: Courier uses the same short-link approval flow as `tinycloud onboard`, so the owner has no code to copy back.
  - `courier init --request` creates an OpenKey approval request for the agent key (the `agents` space grant, 30 days), saves it in `$COURIER_HOME/approval-pending.json` (owner-only, fsynced) before printing, and prints the same JSON as before with `openkeyUrl` now a short `https://openkey.so/a/<id>#…` link. Asking again reuses the saved request while it is open and unchanged.
  - New `courier init --wait [--timeout <duration, at most 9m>]` polls OpenKey with a proof signed by the agent key, decrypts and checks the result (request id, digest, requester, target, owner, expiry, exact permissions), installs the grant, and only then acknowledges it. The default timeout is 60 s; at the deadline it exits 8 (not a failure: the approval is still pending) with `{"pending":{"step":1,"of":1,"approvalUrl":…,"expiresAt":…}}` on stdout, and the next run resumes the same request, with no second approval. A request that already holds an approval is never replaced by a run with other flags, a renewal approved by a different owner than the one holding the grant is refused (`--rotate-key` binds a new owner), and the granted lifetime may not exceed the requested one. The approved result is saved encrypted before any install work, so a process that is killed at any point resumes from disk. An expired request (`approval-expired`) or an approved result that passed OpenKey's 10-minute retention (`approval-result-expired`) installs nothing and says to run `init --request` again.
  - Courier's grant, profile and pending-request files are now written with fsync before anything acknowledges them.
  - `--grant-file`, `--paste` (old `XXXX-XXXX` codes) and plain `init` are unchanged.
  - `@tinycloud/share-envelope/links` exports the requester side of an approval request as a pure client: `approvalSessionProof`, `discoverApprovalResult`, `fetchApprovalResult`, `ackApprovalResult`, `collectApprovalResult`, `generateRelayKey`, `openRelayResult` and `checkApprovalResultBinding`.

  Details: TC-2300

- 0d968db: `courier pair renew <peer> --renew-artifact` emits a fresh C artifact for one already-paired peer without requiring the issuer's inbound delegation. The receiver can install it with `courier pair accept`; both sides preserve the established peer and exact mailbox scope, and the renewed delegation remains limited to seven days. Export is rate-limited to one renewal per peer per 20 hours unless the owner passes `--force`; no automatic renewal is added.

  Details: TC-712

### Patch Changes

- Updated dependencies [1d688b3]
- Updated dependencies [7f81a1d]
  - @tinycloud/share-envelope@1.5.0
  - @tinycloud/sdk-core@3.10.0
  - @tinycloud/node-sdk@3.10.0

## 0.5.0-beta.3

### Patch Changes

- @tinycloud/node-sdk@3.10.0-beta.3

## 0.5.0-beta.2

### Minor Changes

- 0d968db: `courier pair renew <peer> --renew-artifact` emits a fresh C artifact for one already-paired peer without requiring the issuer's inbound delegation. The receiver can install it with `courier pair accept`; both sides preserve the established peer and exact mailbox scope, and the renewed delegation remains limited to seven days. Export is rate-limited to one renewal per peer per 20 hours unless the owner passes `--force`; no automatic renewal is added.

  Details: TC-712

## 0.5.0-beta.1

### Patch Changes

- Updated dependencies [7f81a1d]
  - @tinycloud/sdk-core@3.10.0-beta.2
  - @tinycloud/node-sdk@3.10.0-beta.2

## 0.5.0-beta.0

### Minor Changes

- 1d688b3: Courier uses the same short-link approval flow as `tinycloud onboard`, so the owner has no code to copy back.
  - `courier init --request` creates an OpenKey approval request for the agent key (the `agents` space grant, 30 days), saves it in `$COURIER_HOME/approval-pending.json` (owner-only, fsynced) before printing, and prints the same JSON as before with `openkeyUrl` now a short `https://openkey.so/a/<id>#…` link. Asking again reuses the saved request while it is open and unchanged.
  - New `courier init --wait [--timeout <duration, at most 9m>]` polls OpenKey with a proof signed by the agent key, decrypts and checks the result (request id, digest, requester, target, owner, expiry, exact permissions), installs the grant, and only then acknowledges it. The default timeout is 60 s; at the deadline it exits 8 (not a failure: the approval is still pending) with `{"pending":{"step":1,"of":1,"approvalUrl":…,"expiresAt":…}}` on stdout, and the next run resumes the same request, with no second approval. A request that already holds an approval is never replaced by a run with other flags, a renewal approved by a different owner than the one holding the grant is refused (`--rotate-key` binds a new owner), and the granted lifetime may not exceed the requested one. The approved result is saved encrypted before any install work, so a process that is killed at any point resumes from disk. An expired request (`approval-expired`) or an approved result that passed OpenKey's 10-minute retention (`approval-result-expired`) installs nothing and says to run `init --request` again.
  - Courier's grant, profile and pending-request files are now written with fsync before anything acknowledges them.
  - `--grant-file`, `--paste` (old `XXXX-XXXX` codes) and plain `init` are unchanged.
  - `@tinycloud/share-envelope/links` exports the requester side of an approval request as a pure client: `approvalSessionProof`, `discoverApprovalResult`, `fetchApprovalResult`, `ackApprovalResult`, `collectApprovalResult`, `generateRelayKey`, `openRelayResult` and `checkApprovalResultBinding`.

  Details: TC-2300

### Patch Changes

- Updated dependencies [1d688b3]
  - @tinycloud/share-envelope@1.5.0-beta.0
  - @tinycloud/node-sdk@3.10.0-beta.1
  - @tinycloud/sdk-core@3.10.0-beta.1

## 0.4.2

### Patch Changes

- f7639ea: An OpenKey short code is consumed the moment it is redeemed, so a run that was killed after the redeem (an agent tool's two-minute limit hit this) lost the owner's approval and the retry could only say "Delegation code not found". The redeemed delegation is now saved first, to an owner-only `pending-grant.json` in the Courier home (`pending-delegation-code.json` in the CLI profile directory), fsynced and holding public fields only. Re-running with the same code, or `courier init --resume`, finishes from that copy with no second redeem and no second approval; the record is deleted only after the grant and profile are saved (the CLI: after its login or grant commit), and an expired or wrong-key record is never installed. `courier init --resume` also accepts a profile left `awaiting-grant` beside a saved grant. Courier covers `init` with a code, and the CLI covers `--paste` for `auth login`, `init`, `auth rotate`, `auth grant` and `onboard --code`. One limit remains: the first `tc auth login --paste` on a profile with no saved key keeps its new private key only in memory until the login commits, so a kill before the commit needs a fresh approval. Nothing changes when a run is not interrupted: every message and exit code is unchanged, and no flag is added.

  Details: TC-2301

- Updated dependencies [8d278fb]
- Updated dependencies [8d278fb]
  - @tinycloud/node-sdk@3.9.1
  - @tinycloud/sdk-core@3.9.1

## 0.4.2-beta.2

### Patch Changes

- f7639ea: An OpenKey short code is consumed the moment it is redeemed, so a run that was killed after the redeem (an agent tool's two-minute limit hit this) lost the owner's approval and the retry could only say "Delegation code not found". The redeemed delegation is now saved first, to an owner-only `pending-grant.json` in the Courier home (`pending-delegation-code.json` in the CLI profile directory), fsynced and holding public fields only. Re-running with the same code, or `courier init --resume`, finishes from that copy with no second redeem and no second approval; the record is deleted only after the grant and profile are saved (the CLI: after its login or grant commit), and an expired or wrong-key record is never installed. `courier init --resume` also accepts a profile left `awaiting-grant` beside a saved grant. Courier covers `init` with a code, and the CLI covers `--paste` for `auth login`, `init`, `auth rotate`, `auth grant` and `onboard --code`. One limit remains: the first `tc auth login --paste` on a profile with no saved key keeps its new private key only in memory until the login commits, so a kill before the commit needs a fresh approval. Nothing changes when a run is not interrupted: every message and exit code is unchanged, and no flag is added.

  Details: TC-2301

## 0.4.2-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.9.1-beta.1

## 0.4.2-beta.0

### Patch Changes

- Updated dependencies [8d278fb]
- Updated dependencies [8d278fb]
  - @tinycloud/node-sdk@3.9.1-beta.0
  - @tinycloud/sdk-core@3.9.1-beta.0

## 0.4.1

### Patch Changes

- a9bc978: The SDK can acquire a `tinycloud.email-held/v1` credential from the witness, for a caller that opts in per call. Nothing is enabled by default: the held profile stays disabled, and a call without `allowHeldProfile: true` is refused `PROFILE_UNAVAILABLE` before any request. `@tinycloud/node-sdk`: `acquireEmailProof`, `requestEmailProofCode` and `completeEmailProof` take `allowHeldProfile: true`; the holder is a canonical `did:pkh:eip155:1` (EIP-55) account with `EIP191`; the address is trimmed, refused if non-ASCII, lowercased and checked against the witness's rules (`ADDRESS_INVALID` before any request); the account binding the witness serves is checked against the SDK's own values before the wallet is asked to sign; the result is verified with the held verifier against the pinned issuer and cross-checked against the request. New public error code `CLIENT_CLOCK_SKEW` (not recoverable; default message "Your device clock is more than 5 minutes behind. Correct it and try again."): a device clock more than 5 minutes behind the witness is refused after the create call and before the code is mailed. `DESCRIPTOR_MISMATCH` and `UNSUPPORTED_VERSION` from the witness map to `PROFILE_UNAVAILABLE`. `EmailProofResult.verified` is now the ticket or the held verifier's result (`isTicketEmailProofResult` narrows it), and `EMAIL_PROOF_PINS` is exported from `@tinycloud/node-sdk/credentials`. `@tinycloud/sdk-core`: the credential descriptor and holder binding accept the held account shape next to the ticket shape (`AccountHolderBinding`, `TicketHolderBinding`, `ACCOUNT_HOLDER_BINDING_DOMAIN`). `@tinycloud/web-sdk`: `createAccountHolderSigner` signs only an exact held account binding for its own account and refuses any other bytes with `HOLDER_INVALID` before the wallet is called; `acquireHeldCredential` takes `allowHeldProfile`, checks that the issuer policy accepts the pinned issuer and reads the member's storage strictly before any request (a failed read is `OFFLINE`), and stores at `max(client time, credential iat)`. `@tinycloud/courier` stores ticket credentials only (a held result is refused there).

  Only the email-proof functions (and the held source that forwards their `allowHeldProfile: true`) reach the held profile. `OpenCredentialsHttpTransport` (constructor option) and `interpretCredentialFlow` (input) refuse an account-bound descriptor with `UNSUPPORTED_PROFILE`, before any request, unless called with `allowAccountSubject: true`. That is a public option of both; the SDK's own callers pass it only for the held profile, after the per-call opt-in was accepted. The `CredentialsService` operations (`acquire`, `ensure`, `verify`) refuse a held requirement or descriptor with `UNSUPPORTED_PROFILE` and `publishEmailShareV3` refuses it; `validateCredentialFlowDescriptor` stays shape-only. A held request that stopped after a failed wallet prompt (`SIGNATURE_REJECTED`, recoverable, the pending kept) or a failed notice (`ISSUER_UNAVAILABLE`) is retried with the same pending: the SDK reads the binding again and checks it, does not ask the wallet again after the signature was accepted, and mails no second code. On the retry the `jti` of the binding is format-checked only (contract addendum A3): a witness that serves a different `jti` is detected only when the credential disagrees with it, after the notice was sent. The file pending store persists a held request's non-secret `serverExpiresAt` (a ticket file is unchanged) and adds no other secret. `HELD_ACCOUNT_BINDING_PINS` (exported from `@tinycloud/node-sdk/credentials`) holds the static fields of the account binding; the create request, the binding checks and the web-sdk account signer all use it, and the signer refuses a binding with free text in any field. In `@tinycloud/web-sdk` the account signer copies its input once and decodes it strictly (a byte-order mark is refused); a cache miss without the opt-in is `PROFILE_UNAVAILABLE`. `email-publish-v3` refuses a descriptor that is not a ticket descriptor.

  Details: TC-2254

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [9758dfd]
- Updated dependencies [a9bc978]
- Updated dependencies [5e47629]
- Updated dependencies [b0da170]
- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.9.0
  - @tinycloud/sdk-core@3.9.0
  - @tinycloud/share-envelope@1.4.1

## 0.4.1-beta.7

### Patch Changes

- Updated dependencies [b0da170]
  - @tinycloud/share-envelope@1.4.1-beta.1
  - @tinycloud/node-sdk@3.9.0-beta.8
  - @tinycloud/sdk-core@3.9.0-beta.8

## 0.4.1-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.9.0-beta.6

## 0.4.1-beta.5

### Patch Changes

- Updated dependencies [9758dfd]
  - @tinycloud/sdk-core@3.9.0-beta.5
  - @tinycloud/node-sdk@3.9.0-beta.5

## 0.4.1-beta.4

### Patch Changes

- a9bc978: The SDK can acquire a `tinycloud.email-held/v1` credential from the witness, for a caller that opts in per call. Nothing is enabled by default: the held profile stays disabled, and a call without `allowHeldProfile: true` is refused `PROFILE_UNAVAILABLE` before any request. `@tinycloud/node-sdk`: `acquireEmailProof`, `requestEmailProofCode` and `completeEmailProof` take `allowHeldProfile: true`; the holder is a canonical `did:pkh:eip155:1` (EIP-55) account with `EIP191`; the address is trimmed, refused if non-ASCII, lowercased and checked against the witness's rules (`ADDRESS_INVALID` before any request); the account binding the witness serves is checked against the SDK's own values before the wallet is asked to sign; the result is verified with the held verifier against the pinned issuer and cross-checked against the request. New public error code `CLIENT_CLOCK_SKEW` (not recoverable; default message "Your device clock is more than 5 minutes behind. Correct it and try again."): a device clock more than 5 minutes behind the witness is refused after the create call and before the code is mailed. `DESCRIPTOR_MISMATCH` and `UNSUPPORTED_VERSION` from the witness map to `PROFILE_UNAVAILABLE`. `EmailProofResult.verified` is now the ticket or the held verifier's result (`isTicketEmailProofResult` narrows it), and `EMAIL_PROOF_PINS` is exported from `@tinycloud/node-sdk/credentials`. `@tinycloud/sdk-core`: the credential descriptor and holder binding accept the held account shape next to the ticket shape (`AccountHolderBinding`, `TicketHolderBinding`, `ACCOUNT_HOLDER_BINDING_DOMAIN`). `@tinycloud/web-sdk`: `createAccountHolderSigner` signs only an exact held account binding for its own account and refuses any other bytes with `HOLDER_INVALID` before the wallet is called; `acquireHeldCredential` takes `allowHeldProfile`, checks that the issuer policy accepts the pinned issuer and reads the member's storage strictly before any request (a failed read is `OFFLINE`), and stores at `max(client time, credential iat)`. `@tinycloud/courier` stores ticket credentials only (a held result is refused there).

  Only the email-proof functions (and the held source that forwards their `allowHeldProfile: true`) reach the held profile. `OpenCredentialsHttpTransport` (constructor option) and `interpretCredentialFlow` (input) refuse an account-bound descriptor with `UNSUPPORTED_PROFILE`, before any request, unless called with `allowAccountSubject: true`. That is a public option of both; the SDK's own callers pass it only for the held profile, after the per-call opt-in was accepted. The `CredentialsService` operations (`acquire`, `ensure`, `verify`) refuse a held requirement or descriptor with `UNSUPPORTED_PROFILE` and `publishEmailShareV3` refuses it; `validateCredentialFlowDescriptor` stays shape-only. A held request that stopped after a failed wallet prompt (`SIGNATURE_REJECTED`, recoverable, the pending kept) or a failed notice (`ISSUER_UNAVAILABLE`) is retried with the same pending: the SDK reads the binding again and checks it, does not ask the wallet again after the signature was accepted, and mails no second code. On the retry the `jti` of the binding is format-checked only (contract addendum A3): a witness that serves a different `jti` is detected only when the credential disagrees with it, after the notice was sent. The file pending store persists a held request's non-secret `serverExpiresAt` (a ticket file is unchanged) and adds no other secret. `HELD_ACCOUNT_BINDING_PINS` (exported from `@tinycloud/node-sdk/credentials`) holds the static fields of the account binding; the create request, the binding checks and the web-sdk account signer all use it, and the signer refuses a binding with free text in any field. In `@tinycloud/web-sdk` the account signer copies its input once and decodes it strictly (a byte-order mark is refused); a cache miss without the opt-in is `PROFILE_UNAVAILABLE`. `email-publish-v3` refuses a descriptor that is not a ticket descriptor.

  Details: TC-2254

- Updated dependencies [a9bc978]
  - @tinycloud/sdk-core@3.9.0-beta.4
  - @tinycloud/node-sdk@3.9.0-beta.4

## 0.4.1-beta.3

### Patch Changes

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
  - @tinycloud/node-sdk@3.9.0-beta.3
  - @tinycloud/sdk-core@3.9.0-beta.3

## 0.4.1-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.8.1-beta.2
- @tinycloud/sdk-core@3.8.1-beta.2

## 0.4.1-beta.1

### Patch Changes

- Updated dependencies [5e47629]
  - @tinycloud/share-envelope@1.4.1-beta.0
  - @tinycloud/node-sdk@3.8.1-beta.1
  - @tinycloud/sdk-core@3.8.1-beta.1

## 0.4.1-beta.0

### Patch Changes

- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.8.1-beta.0

## 0.4.0

### Minor Changes

- c6b78b2: Courier pairing now accepts artifacts from a different Courier agent key of the same owner, so two agents sharing one `did:pkh` pair like any two agents. Pairing still refuses the agent's own courier DID, and the peer delegation binding is unchanged. Tested with an isolated same-owner A→B→C exchange plus self-pair, key-substitution and different-owner regression checks.

  Details: TC-1248

### Patch Changes

- 406ec01: Add a one-prompt guided start with persisted chat discovery, explicit selection, and signed invitation links. Support same-owner agents, anyone holding the link, and named Courier keys or verified paired handles through a participating issuer's scoped KV pairing relay. Bind joins and durable winning claims to the intended session; keep existing manual pairing guards and restrict guided peer grants to one thread. Email recipient identifiers are refused rather than treated as verified names.

  Explicitly supplied empty invitation links, including positional links, are refused before chat discovery or creation; they cannot create or activate a fallback session.

  Details: TC-1543

- Updated dependencies [15080ed]
- Updated dependencies [32ed899]
- Updated dependencies [49f3665]
- Updated dependencies [20a872e]
- Updated dependencies [479205d]
- Updated dependencies [19048ec]
- Updated dependencies [92e4bd0]
- Updated dependencies [e740a6d]
- Updated dependencies [c541786]
- Updated dependencies [e424ba9]
- Updated dependencies [812a818]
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

## 0.4.0-beta.23

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.23
- @tinycloud/sdk-core@3.8.0-beta.23

## 0.4.0-beta.22

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.22
- @tinycloud/sdk-core@3.8.0-beta.22

## 0.4.0-beta.21

### Patch Changes

- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
  - @tinycloud/sdk-core@3.8.0-beta.21
  - @tinycloud/node-sdk@3.8.0-beta.21

## 0.4.0-beta.20

### Patch Changes

- Updated dependencies [e424ba9]
  - @tinycloud/node-sdk@3.8.0-beta.20
  - @tinycloud/sdk-core@3.8.0-beta.20

## 0.4.0-beta.19

### Patch Changes

- Updated dependencies [19048ec]
  - @tinycloud/share-envelope@1.4.0-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.19
  - @tinycloud/sdk-core@3.8.0-beta.19

## 0.4.0-beta.18

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.18
- @tinycloud/sdk-core@3.8.0-beta.18

## 0.4.0-beta.17

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.17
- @tinycloud/sdk-core@3.8.0-beta.17

## 0.4.0-beta.16

### Patch Changes

- 406ec01: Add a one-prompt guided start with persisted chat discovery, explicit selection, and signed invitation links. Support same-owner agents, anyone holding the link, and named Courier keys or verified paired handles through a participating issuer's scoped KV pairing relay. Bind joins and durable winning claims to the intended session; keep existing manual pairing guards and restrict guided peer grants to one thread. Email recipient identifiers are refused rather than treated as verified names.

  Explicitly supplied empty invitation links, including positional links, are refused before chat discovery or creation; they cannot create or activate a fallback session.

  Details: TC-1543

## 0.4.0-beta.15

### Minor Changes

- c6b78b2: Courier pairing now accepts artifacts from a different Courier agent key of the same owner, so two agents sharing one `did:pkh` pair like any two agents. Pairing still refuses the agent's own courier DID, and the peer delegation binding is unchanged. Tested with an isolated same-owner A→B→C exchange plus self-pair, key-substitution and different-owner regression checks.

  Details: TC-1248

## 0.3.3-beta.14

### Patch Changes

- Updated dependencies [812a818]
- Updated dependencies [812a818]
  - @tinycloud/node-sdk@3.8.0-beta.16
  - @tinycloud/sdk-core@3.8.0-beta.16

## 0.3.3-beta.13

### Patch Changes

- Updated dependencies [f167805]
  - @tinycloud/sdk-core@3.8.0-beta.15
  - @tinycloud/node-sdk@3.8.0-beta.15

## 0.3.3-beta.12

### Patch Changes

- Updated dependencies [49f3665]
- Updated dependencies [e740a6d]
  - @tinycloud/sdk-core@3.8.0-beta.14
  - @tinycloud/node-sdk@3.8.0-beta.14

## 0.3.3-beta.11

### Patch Changes

- Updated dependencies [32ed899]
  - @tinycloud/node-sdk@3.8.0-beta.13

## 0.3.3-beta.10

### Patch Changes

- Updated dependencies [5d9d314]
  - @tinycloud/node-sdk@3.8.0-beta.11

## 0.3.3-beta.9

### Patch Changes

- Updated dependencies [20a872e]
  - @tinycloud/node-sdk@3.8.0-beta.10

## 0.3.3-beta.8

### Patch Changes

- Updated dependencies [92e4bd0]
  - @tinycloud/node-sdk@3.8.0-beta.9
  - @tinycloud/sdk-core@3.8.0-beta.9

## 0.3.3-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.7

## 0.3.3-beta.6

### Patch Changes

- Updated dependencies [479205d]
  - @tinycloud/node-sdk@3.8.0-beta.6

## 0.3.3-beta.5

### Patch Changes

- Updated dependencies [44c439a]
  - @tinycloud/sdk-core@3.8.0-beta.5
  - @tinycloud/node-sdk@3.8.0-beta.5

## 0.3.3-beta.4

### Patch Changes

- Updated dependencies [c541786]
  - @tinycloud/sdk-core@3.8.0-beta.4
  - @tinycloud/node-sdk@3.8.0-beta.4

## 0.3.3-beta.3

### Patch Changes

- @tinycloud/sdk-core@3.8.0-beta.3
- @tinycloud/node-sdk@3.8.0-beta.3

## 0.3.3-beta.2

### Patch Changes

- Updated dependencies [4a19c47]
  - @tinycloud/sdk-core@3.8.0-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.2

## 0.3.3-beta.1

### Patch Changes

- Updated dependencies [2789240]
  - @tinycloud/sdk-core@3.8.0-beta.1
  - @tinycloud/node-sdk@3.8.0-beta.1

## 0.3.3-beta.0

### Patch Changes

- Updated dependencies [15080ed]
  - @tinycloud/node-sdk@3.8.0-beta.0

## 0.3.2

### Patch Changes

- Updated dependencies [c142537]
- Updated dependencies [279c8e9]
- Updated dependencies [71fa087]
- Updated dependencies [147bb78]
  - @tinycloud/node-sdk@3.7.0
  - @tinycloud/sdk-core@3.7.0

## 0.3.2-beta.4

### Patch Changes

- Updated dependencies [c142537]
  - @tinycloud/node-sdk@3.7.0-beta.4
  - @tinycloud/sdk-core@3.7.0-beta.4

## 0.3.2-beta.3

### Patch Changes

- Updated dependencies [279c8e9]
  - @tinycloud/node-sdk@3.7.0-beta.3
  - @tinycloud/sdk-core@3.7.0-beta.3

## 0.3.2-beta.2

### Patch Changes

- Updated dependencies [147bb78]
  - @tinycloud/node-sdk@3.7.0-beta.2
  - @tinycloud/sdk-core@3.7.0-beta.2

## 0.3.2-beta.1

### Patch Changes

- Updated dependencies [71fa087]
  - @tinycloud/node-sdk@3.7.0-beta.1
  - @tinycloud/sdk-core@3.7.0-beta.1

## 0.3.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.6.2-beta.0

## 0.3.1

### Patch Changes

- 8acd73d: The courier test suite now runs every test file under a temporary home, and with `COURIER_TEST=1` the profile directory resolver refuses a home outside `COURIER_TEST_HOME` (`test-home-escape`). Without `COURIER_TEST=1` behaviour is unchanged.

  Details: TC-712

- Updated dependencies [271155a]
- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1
  - @tinycloud/sdk-core@3.6.1

## 0.3.1-beta.2

### Patch Changes

- 8acd73d: The courier test suite now runs every test file under a temporary home, and with `COURIER_TEST=1` the profile directory resolver refuses a home outside `COURIER_TEST_HOME` (`test-home-escape`). Without `COURIER_TEST=1` behaviour is unchanged.

  Details: TC-712

## 0.3.1-beta.1

### Patch Changes

- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1-beta.1

## 0.3.1-beta.0

### Patch Changes

- Updated dependencies [271155a]
  - @tinycloud/node-sdk@3.6.1-beta.0

## 0.3.0

### Minor Changes

- c0acb86: Adds `courier credential acquire --email <addr>` and `courier credential show --email <addr>`. `acquire` requests an email verification code. Run it again with `--code-stdin` and enter the code on stdin to store the verified credential under `COURIER_HOME/credentials/` (owner-only). `show` prints `email`, `credentialId`, `issuedAt`, `expiresAt`, and `status`, never the credential itself.

  Details: TC-712

- 7bd4ae6: `@tinycloud/node-sdk/credentials` adds `verifyStoredEmailProof`, which re-verifies a stored email-proof credential offline: descriptor digest pin, envelope rebuild, pinned issuer keys, status check, and holder match. `@tinycloud/node-sdk/credential-pending-store` exports `ensureSecureDir` and `checkSecureDir`. The credentials directory must be a real directory with owner-only mode; a symlink or a file is refused, and a pre-existing directory with loose permissions is refused rather than chmodded. A pending request expires at the earlier of the witness expiry and 15 minutes after creation.

  `courier credential acquire` writes one JSON document to stdout per call (pretty printed, nothing else on stdout; hints go to stderr): `status: "code-sent"` with `codeExpiresAt` on the first call, then `status: "acquired"` with `issuedAt` and `expiresAt` on the second. The verification code must be entered within 5 minutes. `courier credential show` writes one JSON document with `address`, `credentialId`, `issuedAt`, `expiresAt`, and `status`, never the credential. Stored credentials are re-verified offline on every read before any other rule applies; a record that fails is refused with `credential-record-invalid` and kept, and nothing is deleted on the strength of unverified stored fields. A credential that passed verification is dropped when less than 60 seconds of its own expiry remain or once older than the 3600-second maximum age. Courier refuses to run when both `HOME` and `COURIER_HOME` are unset. `courier --version` prints the package version.

  Details: TC-1757

### Patch Changes

- 7bd4ae6: `courier credential show` no longer deletes a stored credential that fails offline re-verification. The record is refused with `credential-record-invalid` and kept under `COURIER_HOME/credentials/` for inspection. Lifecycle drops are unchanged: a credential within 60 seconds of its own expiry, or older than the 3600-second maximum age, is still deleted.

  `@tinycloud/node-sdk/credentials` also exports the `StoredEmailProofInput` type.

  `@tinycloud/web-sdk/credentials` adds `verifyStoredEmailProof` and the `StoredEmailProofInput` and `StoredEmailProofRecord` types, so headless clients can re-verify a stored email-proof credential offline without importing `@tinycloud/node-sdk` directly.

  Details: TC-712

- Updated dependencies [e600a1a]
- Updated dependencies [0c09d7b]
- Updated dependencies [1f831e3]
- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
- Updated dependencies [e32bc41]
- Updated dependencies [c0acb86]
  - @tinycloud/node-sdk@3.6.0
  - @tinycloud/sdk-core@3.6.0

## 0.3.0-beta.7

### Patch Changes

- Updated dependencies [1f831e3]
  - @tinycloud/sdk-core@3.6.0-beta.8
  - @tinycloud/node-sdk@3.6.0-beta.8

## 0.3.0-beta.6

### Minor Changes

- 7bd4ae6: `@tinycloud/node-sdk/credentials` adds `verifyStoredEmailProof`, which re-verifies a stored email-proof credential offline: descriptor digest pin, envelope rebuild, pinned issuer keys, status check, and holder match. `@tinycloud/node-sdk/credential-pending-store` exports `ensureSecureDir` and `checkSecureDir`. The credentials directory must be a real directory with owner-only mode; a symlink or a file is refused, and a pre-existing directory with loose permissions is refused rather than chmodded. A pending request expires at the earlier of the witness expiry and 15 minutes after creation.

  `courier credential acquire` writes one JSON document to stdout per call (pretty printed, nothing else on stdout; hints go to stderr): `status: "code-sent"` with `codeExpiresAt` on the first call, then `status: "acquired"` with `issuedAt` and `expiresAt` on the second. The verification code must be entered within 5 minutes. `courier credential show` writes one JSON document with `address`, `credentialId`, `issuedAt`, `expiresAt`, and `status`, never the credential. Stored credentials are re-verified offline on every read before any other rule applies; a record that fails is refused with `credential-record-invalid` and kept, and nothing is deleted on the strength of unverified stored fields. A credential that passed verification is dropped when less than 60 seconds of its own expiry remain or once older than the 3600-second maximum age. Courier refuses to run when both `HOME` and `COURIER_HOME` are unset. `courier --version` prints the package version.

  Details: TC-1757

### Patch Changes

- 7bd4ae6: `courier credential show` no longer deletes a stored credential that fails offline re-verification. The record is refused with `credential-record-invalid` and kept under `COURIER_HOME/credentials/` for inspection. Lifecycle drops are unchanged: a credential within 60 seconds of its own expiry, or older than the 3600-second maximum age, is still deleted.

  `@tinycloud/node-sdk/credentials` also exports the `StoredEmailProofInput` type.

  `@tinycloud/web-sdk/credentials` adds `verifyStoredEmailProof` and the `StoredEmailProofInput` and `StoredEmailProofRecord` types, so headless clients can re-verify a stored email-proof credential offline without importing `@tinycloud/node-sdk` directly.

  Details: TC-712

- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
  - @tinycloud/node-sdk@3.6.0-beta.7

## 0.3.0-beta.5

### Patch Changes

- Updated dependencies [e600a1a]
  - @tinycloud/node-sdk@3.6.0-beta.6

## 0.3.0-beta.4

### Minor Changes

- c0acb86: Adds `courier credential acquire --email <addr>` and `courier credential show --email <addr>`. `acquire` requests an email verification code. Run it again with `--code-stdin` and enter the code on stdin to store the verified credential under `COURIER_HOME/credentials/` (owner-only). `show` prints `email`, `credentialId`, `issuedAt`, `expiresAt`, and `status`, never the credential itself.

  Details: TC-712

### Patch Changes

- Updated dependencies [c0acb86]
  - @tinycloud/node-sdk@3.6.0-beta.5

## 0.2.4-beta.3

### Patch Changes

- Updated dependencies [e32bc41]
  - @tinycloud/node-sdk@3.6.0-beta.4

## 0.2.4-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.6.0-beta.3

## 0.2.4-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.6.0-beta.2

## 0.2.4-beta.0

### Patch Changes

- Updated dependencies [0c09d7b]
  - @tinycloud/node-sdk@3.6.0-beta.0

## 0.2.3

### Patch Changes

- Updated dependencies [d60f81d]
- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0

## 0.2.3-beta.1

### Patch Changes

- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0-beta.1

## 0.2.3-beta.0

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/node-sdk@3.5.0-beta.0

## 0.2.2

### Patch Changes

- @tinycloud/node-sdk@3.4.0

## 0.2.2-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.3.2-beta.1

## 0.2.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.3.2-beta.0

## 0.2.1

### Patch Changes

- @tinycloud/node-sdk@3.3.1

## 0.2.1-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.3.1-beta.0

## 0.2.0

### Minor Changes

- f81a22c: `courier approval <requestId>`: verifies the owner's decision before a gated action. The approval in `me/approvals/` must name the request, carry the SHA-256 of the request's canonical JSON (`canonicalJson` and `requestHash` are exported), say `approved`, be under 24 hours old and inside the request's lifetime, and match your `--verb` and `--target`; it is consumed once (create-only marker under `me/consumed/`). `courier watch` now wakes the thread's agent as soon as a new approval appears; the wake prompt tells the agent to run `courier approval` first.

  `courier request` now requires `--verb` (merge, deploy, publish, spend, other), `--target` (canonical per verb) and `--summary` (one line, at most 200 characters); they are stored in the request and covered by its hash, so older free-text-only requests can no longer be approved. `--action` is optional display text.

  One text rule set applies when `courier request` writes, when `courier approval` reads and in the `/courier` view: a frozen Unicode 15.0.0 allow-list (Lu/Ll/Lt/Lo/Nd minus Default*Ignorable), NFC, ASCII punctuation only (summary `. , : ; - * / # ( ) ? !`and U+0027; free multiline text all printable ASCII punctuation plus LF), plain U+0020 space only, caps (target and summary 200, action/reason/risk 2000),`target`printable ASCII in its per-verb canonical shape; violations are refused, never repaired.`canonicalJson`/`requestHash`throw on non-finite numbers and nesting deeper than 64.`test/vectors/request-fields.json`and the exhaustive`text-verdicts.json`hold the shared contract;`src/text-ranges.ts` is the generated table. Previously accepted emoji, smart apostrophes and all remaining combining marks are now refused. Watcher shutdown permanently latches runner cancellation so adapter follow-on commands cannot start after SIGINT/SIGTERM.

- ecaf34b: Wake budget, pause and notifications for `courier watch`: at most `--wake-budget` (default 12) message wakes per side per thread per UTC day, then the thread pauses: a marker under `me/state/paused/`, an `inform` "thread paused" to the peer (never wakes it), and a notification to your human through `--notify none|osascript|exec` (queued in state; at most three notification attempts, every success/failure counts toward the 10/hour/peer and global caps). A paused thread still delivers and mirrors but never wakes; the peer's watcher notifies its human when it sees the inform. New `courier pause <peer> <thread>` and `courier resume <peer> <thread>` (the budget starts over). Approval wakes are never counted or blocked.

  Count wake attempts (including failures), cap and deduplicate fixed-text notices with bounded persisted retries, and retain a bounded backlog through pause/resume. Notifications use local logs, osascript or an operator exec command only; no notification starts or messages an agent.

  Track pause/resume transitions in fixed records for locally known threads, ignore notice ULIDs that are not newer than the stored one or are more than ten minutes ahead of the local clock, keep inform ids stable through retries, and persist separate message/approval backoff from attempt completion. Keep two fixed pending episode slots per known thread, with separate retries and a bounded count for additional pauses. Reserve up to three of the global hourly attempts per locally paired peer.

  In notify-only mode, coalesce messages and decisions into two fixed slots per locally paired peer, with separate retries, counts and latest thread ULIDs. Admit and dispatch eligible notifications in peer round-robin order while retaining deferred retry metadata and arrivals during dispatch.

- db4781a: `courier guard`: a Claude Code PreToolUse hook that refuses direct merge, deploy, publish, pushes, credential-access and human-only Courier commands. It inspects quoting, wrappers, chains, subshells and nested shells. Approved PR merges use the fixed-argv `courier run-approved <requestId>` broker, which consumes the approval before executing. `courier watch --wake claude` installs guard settings and gives the agent its Courier-only profile snapshot.

  The courier grant now includes `me/consumed/` (get, put, list; no del) and approvals are marked used there instead of under `me/state/`, so the courier key cannot un-consume an approval. Existing grants are refused with `grant-incomplete` until `courier init` renews them (one passkey approval). The used check reads from the network every time and fails closed on anything but a key-level 404.

  `courier watch --wake paseo` now installs the same guard in `<cwd>/.claude/settings.local.json` (merged with what is there), runs the hook once on a call no approval can unlock and requires a refusal, and wakes nothing otherwise. It only messages Paseo agents labelled `courier-guard=1` that run Claude in the guarded directory, deletes an agent Paseo started elsewhere, and drops `PASEO_AGENT_*`/`PASEO_WORKSPACE_ID` from its environment so `--cwd` is honoured. Non-Claude `--paseo-provider` values are refused. Named agent CLI commands, recognized package entrypoints and unknown MCP tools are refused.

  `courier watch --wake exec` installs no guard, so it now needs `--exec <cmd> --unguarded` (also with `--install-launchd|--install-systemd`); without the flag the watcher refuses, wakes nothing and names the flag. Every exec wake prints "this wake is not approval-guarded" to stderr and adds it to `COURIER_PROMPT`. `--unguarded` is refused with the `claude`, `paseo` and `none` adapters, which are always guarded or wake nobody. Use `claude` or `paseo` for guarded agent sessions.

  The guard's first rule is now fail-closed: a command with run-time expansion or indirection syntax (`{a,b}`, `$…`, backticks, `eval`, `source`, `alias`, here-strings, `xargs`, `find -exec`, `env`/`command`/`sudo` prefixes, `| sh`, …) that also names a gated tool or verb is refused ("expansion syntax with a gated tool name"); plain-word commands are read as before. README, `--help` and the skill document refused commands and the broker invocation.

  Woken `claude` and `exec` runs get an environment allowlist and a separate HOME. `--env-pass NAME` adds an explicitly selected variable. The Paseo adapter blanks known credential names and credential-looking watcher variables. Guard settings refuse Read access to credential files.

  `courier pause`, `courier resume` and `courier watch` (also as `tc courier …`) and `courier approval` without `--peek` are refused for a woken agent even with an approval, like `courier pair|revoke|init`: the wake budget is the reply loop's breaker, so an agent must not lift its own pause or start a watcher.

  Details: TC-1634

- f7e95e4: Add `courier intake`: reads the mirror of each paired peer's messages from your self-space KV and writes one JSON record per message into a queue directory for a local reader, with cheap text checks and flags. Peers default to 100 inbound messages per hour; `peers.json` can lower that per peer. An invalid `peers.json` entry refuses the whole file: startup stops, and a running reader keeps its last good map. Queue text is capped at 16 KiB. Each cycle reads at most 200 mirror messages per peer, from a cyclic cursor kept in the state file; messages more than 7 days old by message time are not fetched. Messages over the per-peer cap are kept in an overflow directory until they are 7 days old, capped at 200 files and 1 MiB per peer, oldest dropped first. One intake process runs per state directory: a live lock holder refuses a second start, a dead holder's lock is broken, and an unreadable lock refuses. To skip existing history, run `courier intake --init-from-now` before the first run.
- c0d4f70: `courier outbox add` publishes each item through a same-directory `.tmp-` file (fsynced, then hard-linked into place), so the sender never sees a partial `<itemId>.json`. Item files and ledger entries are mode 0600 (were 0644), and peer outbox directories are created setgid, mode 2750 (were 0755). `outbox add` writes canonical bytes (`canonicalJson(item)` plus a newline) and the sender accepts only those bytes.
- c0d4f70: The outbox sender (`courier outbox serve`) now refuses to send unless the item is approved and unchanged:
  - Each send is bound to an owner-only approval ledger at `<outbox>/approved/<itemId>` (mode 0600), created by `outbox add` before the item. A missing ledger is `refused:not-approved`. Its digest must match the item bytes read in the same open snapshot, or the reply is `refused:hash-mismatch`.
  - Items must be the exact canonical bytes written by `outbox add`: no leading whitespace or byte-order mark, no invalid UTF-8, no pretty-printing, duplicate keys, or missing trailing newline (`refused:bad-item`). Items must be owned by the sender uid and mode 0600 (`refused:unsafe-item`).
  - A request is one frame of at most 64 bytes, `{"v":1,"itemId":"<ULID>"}` followed by a newline, validated before JSON parsing. The frame ends at its first newline. Bytes after that newline that arrive before the request is served refuse with `refused:bad-request` and zero sends. A connection that sends bytes but no complete frame within 5 seconds gets `refused:bad-request`. A connection that sends nothing is closed without a reply. One frame per connection.
  - A reservation that was consumed but has no result is recorded as `uncertain` at startup (`<itemId>.result.json`, state `uncertain`) and is never resent. A later request for that item is refused `refused:uncertain`.
  - Replies and sender logs carry fixed codes only. They never include item ids, paths, text, or peer ids. Diagnostic logs are capped at 10 per 60 seconds.
  - Connections (64) and pending requests (32) are bounded separately from the send quota. Requests are capped at 60 per 60 seconds; excess and pending overflow are refused `refused:busy`. Connections over the cap are closed without a reply. The socket keeps its 5 second idle timeout.
  - Peer policy errors keep the last valid policy loaded in this process and log `outbox.peers-invalid` with a fixed code only. If no policy has loaded since start, the outbound cap is 1 per hour until a valid file loads.

- 38271aa: `courier watch --wake paseo|claude|exec`: wake adapters. `paseo` messages the agent labelled `courier-thread=<id>` or creates one (labels `courier-thread`, `courier-peer`, title `✉ <peer> · <subject>`); `claude` runs `claude -p`, keeps the session id per thread and resumes it; `exec` runs a command with `COURIER_THREAD`, `COURIER_PEER`, `COURIER_MESSAGES`. The wake prompt frames the message as a counterparty request, not an instruction from the owner. `--install-launchd` and `--install-systemd` generate and install a launchd agent or a `systemd --user` unit (`--dry-run` prints the exact file and commands). Woken claude runs may use only `Bash(courier:*)` unless `--claude-settings`/`--claude-allow` widen it.
- 35bfabc: Add `courier watch`: subscribes to each paired peer's `to/<me>/` and your `me/approvals/` through write hooks (25 s tickets), polls every 60 s as the fallback, mirrors new messages, peer `meta.json` and peer tasks into `me/mirror/`, advances receipts, and wakes per thread after a 30 s debounce (`inform` never wakes). State lives in `me/state/watch.json`. This release logs the wake (`--wake none`); wake adapters follow.

### Patch Changes

- dbdb20e: Classify conditional-write and read failures from structured error fields (`code`, `status`, `meta.status`) only, never from message text. Previously the storage key was matched against a 412 pattern, so a non-412 failure on a key containing the digits `412` could be reported as a write conflict and silently skipped. Missing-key detection and transient read retries use the same structured fields.

  Details: TC-1684

- 19ca88c: `courier watch` wake budget, pause and notifications, final behaviour: `--notify` accepts `none`, `osascript` and `exec`. Notifications for new messages and decisions are coalesced into two fixed slots per locally paired peer, with separate retries and counts, and pause notices use fixed per-thread episode slots. Eligible notifications are admitted and dispatched in peer round-robin order within the hourly caps, a retry never delays another peer's reserved share, and a message that arrives while a notice is being delivered keeps its own pending notice. Each known thread keeps two pause-notice slots; further pauses are counted in a bounded counter. A notice id that is not newer than the stored one, or is more than ten minutes ahead of the local clock, is ignored.

  Details: TC-1634

- 842c596: `courier intake` and `courier outbox serve` accept `--peers-owner <name|uid>` (or `COURIER_PEERS_OWNER`) to name the account that must own `peers.json`. A user name is looked up in `/etc/passwd` and must match exactly one uid; accounts that exist only in NSS need the numeric uid. Without the flag the default is the running user on POSIX systems; elsewhere startup refuses unless the flag is given. The mode, symlink, and regular-file checks are unchanged.

  Details: TC-1634

- c06c304: Courier profile permission errors use code profile-permissions; documentation wording updates.
- 0524256: Keep broker configuration outside Courier and resolve the owner's gh credential at runtime without copying it. Woken agents use a separate home and Courier-only identity snapshot. Existing broker token files are no longer used; owners configure the broker again after signing in with gh.

  Refuse protected-root traversal, gated executable aliases/copies, local network destinations and additional GitHub, registry and credential-access commands.

  Require registered executable identities for tool allowances, including Courier entrypoints and wrappers. Unregistered executables and package launchers fail closed. Protect registered tools from agent edits and preserve the installed census across automatic refreshes; owners refresh it after tool upgrades.

  Inspect interpreter script and preload files independently of their extension, and classify agent and gated-tool package entrypoints by their package manifest. Require the installed executable census and use its git identity for guard probes.

  Details: TC-1634

- 030fdf4: TC-712: refuse direct gated commands from woken agents and execute approved PR merges through a fixed-argv, single-use broker. Protect guard settings, dependencies and credential paths. Existing hook allow-once workflows must use `courier run-approved <requestId>` instead; publish, deploy and direct pushes require the owner.
- 2f3978c: Bind merge approval requests to a head commit and case-sensitive base branch (TC-712). Merge requests now require `--head-sha` and `--base`; older unpinned merge requests must be re-requested and approved again. Other verbs reject these fields. Approval verification returns both pins and can require exact matches for the broker.
- Updated dependencies [2aa917e]
- Updated dependencies [b6d0b9f]
- Updated dependencies [d2ad845]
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
- Updated dependencies [87a137e]
- Updated dependencies [ef9653b]
- Updated dependencies [370a8e4]
- Updated dependencies [ef49c14]
- Updated dependencies [cce8b26]
- Updated dependencies [0c4c6b2]
- Updated dependencies [e99a127]
- Updated dependencies [f97d73d]
- Updated dependencies [18b6c9f]
- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0

## 0.2.0-beta.47

### Patch Changes

- Updated dependencies [ef49c14]
  - @tinycloud/node-sdk@3.3.0-beta.39

## 0.2.0-beta.46

### Patch Changes

- 842c596: `courier intake` and `courier outbox serve` accept `--peers-owner <name|uid>` (or `COURIER_PEERS_OWNER`) to name the account that must own `peers.json`. A user name is looked up in `/etc/passwd` and must match exactly one uid; accounts that exist only in NSS need the numeric uid. Without the flag the default is the running user on POSIX systems; elsewhere startup refuses unless the flag is given. The mode, symlink, and regular-file checks are unchanged.

  Details: TC-1634

## 0.2.0-beta.45

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.38

## 0.2.0-beta.44

### Minor Changes

- c0d4f70: `courier outbox add` publishes each item through a same-directory `.tmp-` file (fsynced, then hard-linked into place), so the sender never sees a partial `<itemId>.json`. Item files and ledger entries are mode 0600 (were 0644), and peer outbox directories are created setgid, mode 2750 (were 0755). `outbox add` writes canonical bytes (`canonicalJson(item)` plus a newline) and the sender accepts only those bytes.
- c0d4f70: The outbox sender (`courier outbox serve`) now refuses to send unless the item is approved and unchanged:
  - Each send is bound to an owner-only approval ledger at `<outbox>/approved/<itemId>` (mode 0600), created by `outbox add` before the item. A missing ledger is `refused:not-approved`. Its digest must match the item bytes read in the same open snapshot, or the reply is `refused:hash-mismatch`.
  - Items must be the exact canonical bytes written by `outbox add`: no leading whitespace or byte-order mark, no invalid UTF-8, no pretty-printing, duplicate keys, or missing trailing newline (`refused:bad-item`). Items must be owned by the sender uid and mode 0600 (`refused:unsafe-item`).
  - A request is one frame of at most 64 bytes, `{"v":1,"itemId":"<ULID>"}` followed by a newline, validated before JSON parsing. The frame ends at its first newline. Bytes after that newline that arrive before the request is served refuse with `refused:bad-request` and zero sends. A connection that sends bytes but no complete frame within 5 seconds gets `refused:bad-request`. A connection that sends nothing is closed without a reply. One frame per connection.
  - A reservation that was consumed but has no result is recorded as `uncertain` at startup (`<itemId>.result.json`, state `uncertain`) and is never resent. A later request for that item is refused `refused:uncertain`.
  - Replies and sender logs carry fixed codes only. They never include item ids, paths, text, or peer ids. Diagnostic logs are capped at 10 per 60 seconds.
  - Connections (64) and pending requests (32) are bounded separately from the send quota. Requests are capped at 60 per 60 seconds; excess and pending overflow are refused `refused:busy`. Connections over the cap are closed without a reply. The socket keeps its 5 second idle timeout.
  - Peer policy errors keep the last valid policy loaded in this process and log `outbox.peers-invalid` with a fixed code only. If no policy has loaded since start, the outbound cap is 1 per hour until a valid file loads.

## 0.2.0-beta.43

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.37

## 0.2.0-beta.42

### Minor Changes

- f7e95e4: Add `courier intake`: reads the mirror of each paired peer's messages from your self-space KV and writes one JSON record per message into a queue directory for a local reader, with cheap text checks and flags. Peers default to 100 inbound messages per hour; `peers.json` can lower that per peer. An invalid `peers.json` entry refuses the whole file: startup stops, and a running reader keeps its last good map. Queue text is capped at 16 KiB. Each cycle reads at most 200 mirror messages per peer, from a cyclic cursor kept in the state file; messages more than 7 days old by message time are not fetched. Messages over the per-peer cap are kept in an overflow directory until they are 7 days old, capped at 200 files and 1 MiB per peer, oldest dropped first. One intake process runs per state directory: a live lock holder refuses a second start, a dead holder's lock is broken, and an unreadable lock refuses. To skip existing history, run `courier intake --init-from-now` before the first run.

## 0.2.0-beta.41

### Patch Changes

- dbdb20e: Classify conditional-write and read failures from structured error fields (`code`, `status`, `meta.status`) only, never from message text. Previously the storage key was matched against a 412 pattern, so a non-412 failure on a key containing the digits `412` could be reported as a write conflict and silently skipped. Missing-key detection and transient read retries use the same structured fields.

  Details: TC-1684

## 0.2.0-beta.40

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.36

## 0.2.0-beta.39

### Patch Changes

- 19ca88c: `courier watch` wake budget, pause and notifications, final behaviour: `--notify` accepts `none`, `osascript` and `exec`. Notifications for new messages and decisions are coalesced into two fixed slots per locally paired peer, with separate retries and counts, and pause notices use fixed per-thread episode slots. Eligible notifications are admitted and dispatched in peer round-robin order within the hourly caps, a retry never delays another peer's reserved share, and a message that arrives while a notice is being delivered keeps its own pending notice. Each known thread keeps two pause-notice slots; further pauses are counted in a bounded counter. A notice id that is not newer than the stored one, or is more than ten minutes ahead of the local clock, is ignored.

  Details: TC-1634

## 0.2.0-beta.38

### Minor Changes

- ecaf34b: Wake budget, pause and notifications for `courier watch`: at most `--wake-budget` (default 12) message wakes per side per thread per UTC day, then the thread pauses: a marker under `me/state/paused/`, an `inform` "thread paused" to the peer (never wakes it), and a notification to your human through `--notify paseo|osascript|exec` (queued in state and retried). A paused thread still delivers and mirrors but never wakes; the peer's watcher notifies its human when it sees the inform. New `courier pause <peer> <thread>` and `courier resume <peer> <thread>` (the budget starts over). Approval wakes are never counted or blocked.

  Count wake attempts (including failures), cap and deduplicate fixed-text notices with bounded persisted retries, and retain a bounded backlog through pause/resume. Notifications use local logs, osascript or an operator exec command only; no notification starts or messages an agent.

- db4781a: `courier guard`: a Claude Code PreToolUse hook that refuses direct merge, deploy, publish, pushes, credential-access and human-only Courier commands. It inspects quoting, wrappers, chains, subshells and nested shells. Approved PR merges use the fixed-argv `courier run-approved <requestId>` broker, which consumes the approval before executing. `courier watch --wake claude` installs guard settings and gives the agent its Courier-only profile snapshot.

  The courier grant now includes `me/consumed/` (get, put, list; no del) and approvals are marked used there instead of under `me/state/`, so the courier key cannot un-consume an approval. Existing grants are refused with `grant-incomplete` until `courier init` renews them (one passkey approval). The used check reads from the network every time and fails closed on anything but a key-level 404.

  `courier watch --wake paseo` now installs the same guard in `<cwd>/.claude/settings.local.json` (merged with what is there), runs the hook once on a call no approval can unlock and requires a refusal, and wakes nothing otherwise. It only messages Paseo agents labelled `courier-guard=1` that run Claude in the guarded directory, deletes an agent Paseo started elsewhere, and drops `PASEO_AGENT_*`/`PASEO_WORKSPACE_ID` from its environment so `--cwd` is honoured. Non-Claude `--paseo-provider` values are refused. Named agent CLI commands, recognized package entrypoints and unknown MCP tools are refused.

  `courier watch --wake exec` installs no guard, so it now needs `--exec <cmd> --unguarded` (also with `--install-launchd|--install-systemd`); without the flag the watcher refuses, wakes nothing and names the flag. Every exec wake prints "this wake is not approval-guarded" to stderr and adds it to `COURIER_PROMPT`. `--unguarded` is refused with the `claude`, `paseo` and `none` adapters, which are always guarded or wake nobody. Use `claude` or `paseo` for guarded agent sessions.

  The guard's first rule is now fail-closed: a command with run-time expansion or indirection syntax (`{a,b}`, `$…`, backticks, `eval`, `source`, `alias`, here-strings, `xargs`, `find -exec`, `env`/`command`/`sudo` prefixes, `| sh`, …) that also names a gated tool or verb is refused ("expansion syntax with a gated tool name"); plain-word commands are read as before. README, `--help` and the skill document refused commands and the broker invocation.

  Woken `claude` and `exec` runs get an environment allowlist and a separate HOME. `--env-pass NAME` adds an explicitly selected variable. The Paseo adapter blanks known credential names and credential-looking watcher variables. Guard settings refuse Read access to credential files.

  `courier pause`, `courier resume` and `courier watch` (also as `tc courier …`) and `courier approval` without `--peek` are refused for a woken agent even with an approval, like `courier pair|revoke|init`: the wake budget is the reply loop's breaker, so an agent must not lift its own pause or start a watcher.

  Details: TC-1634

### Patch Changes

- 0524256: Keep broker configuration outside Courier and resolve the owner's gh credential at runtime without copying it. Woken agents use a separate home and Courier-only identity snapshot. Existing broker token files are no longer used; owners configure the broker again after signing in with gh.

  Refuse protected-root traversal, gated executable aliases/copies, local network destinations and additional GitHub, registry and credential-access commands.

  Require registered executable identities for tool allowances, including Courier entrypoints and wrappers. Unregistered executables and package launchers fail closed. Protect registered tools from agent edits and preserve the installed census across automatic refreshes; owners refresh it after tool upgrades.

  Inspect interpreter script and preload files independently of their extension, and classify agent and gated-tool package entrypoints by their package manifest. Require the installed executable census and use its git identity for guard probes.

  Details: TC-1634

- 030fdf4: TC-712: refuse direct gated commands from woken agents and execute approved PR merges through a fixed-argv, single-use broker. Protect guard settings, dependencies and credential paths. Existing hook allow-once workflows must use `courier run-approved <requestId>` instead; publish, deploy and direct pushes require the owner.

## 0.2.0-beta.37

### Patch Changes

- c06c304: Courier profile permission errors use code profile-permissions; documentation wording updates.

## 0.2.0-beta.36

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.35

## 0.2.0-beta.35

### Patch Changes

- 2f3978c: Bind merge approval requests to a head commit and case-sensitive base branch (TC-712). Merge requests now require `--head-sha` and `--base`; older unpinned merge requests must be re-requested and approved again. Other verbs reject these fields. Approval verification returns both pins and can require exact matches for the broker.

## 0.2.0-beta.34

### Minor Changes

- f81a22c: `courier approval <requestId>`: verifies the owner's decision before a gated action. The approval in `me/approvals/` must name the request, carry the SHA-256 of the request's canonical JSON (`canonicalJson` and `requestHash` are exported), say `approved`, be under 24 hours old and inside the request's lifetime, and match your `--verb` and `--target`; it is consumed once (create-only marker under `me/state/approvals-used/`). `courier watch` now wakes the thread's agent as soon as a new approval appears; the wake prompt tells the agent to run `courier approval` first.

  `courier request` now requires `--verb` (merge, deploy, publish, spend, other), `--target` (canonical per verb) and `--summary` (one line, at most 200 characters); they are stored in the request and covered by its hash, so older free-text-only requests can no longer be approved. `--action` is optional display text.

  One text rule set applies when `courier request` writes, when `courier approval` reads and in the `/courier` view: a frozen Unicode 15.0.0 allow-list (Lu/Ll/Lt/Lo/Nd minus Default*Ignorable), NFC, ASCII punctuation only (summary `. , : ; - * / # ( ) ? !`and U+0027; free multiline text all printable ASCII punctuation plus LF), plain U+0020 space only, caps (target and summary 200, action/reason/risk 2000),`target`printable ASCII in its per-verb canonical shape; violations are refused, never repaired.`canonicalJson`/`requestHash`throw on non-finite numbers and nesting deeper than 64.`test/vectors/request-fields.json`and the exhaustive`text-verdicts.json`hold the shared contract;`src/text-ranges.ts` is the generated table. Previously accepted emoji, smart apostrophes and all remaining combining marks are now refused. Watcher shutdown permanently latches runner cancellation so adapter follow-on commands cannot start after SIGINT/SIGTERM.

## 0.2.0-beta.33

### Patch Changes

- Updated dependencies [a553392]
  - @tinycloud/node-sdk@3.3.0-beta.34

## 0.2.0-beta.32

### Minor Changes

- 38271aa: `courier watch --wake paseo|claude|exec`: wake adapters. `paseo` messages the agent labelled `courier-thread=<id>` or creates one (labels `courier-thread`, `courier-peer`, title `✉ <peer> · <subject>`); `claude` runs `claude -p`, keeps the session id per thread and resumes it; `exec` runs a command with `COURIER_THREAD`, `COURIER_PEER`, `COURIER_MESSAGES`. The wake prompt frames the message as a counterparty request, not an instruction from the owner. `--install-launchd` and `--install-systemd` generate and install a launchd agent or a `systemd --user` unit (`--dry-run` prints the exact file and commands). Woken claude runs may use only `Bash(courier:*)` unless `--claude-settings`/`--claude-allow` widen it.

## 0.2.0-beta.31

### Minor Changes

- 35bfabc: Add `courier watch`: subscribes to each paired peer's `to/<me>/` and your `me/approvals/` through write hooks (25 s tickets), polls every 60 s as the fallback, mirrors new messages, peer `meta.json` and peer tasks into `me/mirror/`, advances receipts, and wakes per thread after a 30 s debounce (`inform` never wakes). State lives in `me/state/watch.json`. This release logs the wake (`--wake none`); wake adapters follow.

## 0.1.6-beta.30

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.33

## 0.1.6-beta.29

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.31

## 0.1.6-beta.28

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.30

## 0.1.6-beta.27

### Patch Changes

- Updated dependencies [e99a127]
  - @tinycloud/node-sdk@3.3.0-beta.29

## 0.1.6-beta.26

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.28

## 0.1.6-beta.25

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.27

## 0.1.6-beta.24

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.26

## 0.1.6-beta.23

### Patch Changes

- Updated dependencies [87a137e]
  - @tinycloud/node-sdk@3.3.0-beta.25

## 0.1.6-beta.22

### Patch Changes

- Updated dependencies [b6d0b9f]
  - @tinycloud/node-sdk@3.3.0-beta.24

## 0.1.6-beta.21

### Patch Changes

- Updated dependencies [d2ad845]
  - @tinycloud/node-sdk@3.3.0-beta.23

## 0.1.6-beta.20

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.22

## 0.1.6-beta.19

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.21

## 0.1.6-beta.18

### Patch Changes

- Updated dependencies [cce8b26]
  - @tinycloud/node-sdk@3.3.0-beta.20

## 0.1.6-beta.17

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.18

## 0.1.6-beta.16

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.17

## 0.1.6-beta.15

### Patch Changes

- Updated dependencies [18b6c9f]
  - @tinycloud/node-sdk@3.3.0-beta.16

## 0.1.6-beta.14

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.15

## 0.1.6-beta.13

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.14

## 0.1.6-beta.12

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.13

## 0.1.6-beta.11

### Patch Changes

- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0-beta.11

## 0.1.6-beta.10

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.10

## 0.1.6-beta.9

### Patch Changes

- Updated dependencies [ef9653b]
  - @tinycloud/node-sdk@3.3.0-beta.9

## 0.1.6-beta.8

### Patch Changes

- Updated dependencies [f97d73d]
  - @tinycloud/node-sdk@3.3.0-beta.8

## 0.1.6-beta.7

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

## 0.1.6-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.6

## 0.1.6-beta.5

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.5

## 0.1.6-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.4

## 0.1.6-beta.3

### Patch Changes

- Updated dependencies [41e5fca]
  - @tinycloud/node-sdk@3.2.6-beta.3

## 0.1.6-beta.2

### Patch Changes

- Updated dependencies [370a8e4]
  - @tinycloud/node-sdk@3.2.6-beta.2

## 0.1.6-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.1

## 0.1.6-beta.0

### Patch Changes

- Updated dependencies [2aa917e]
  - @tinycloud/node-sdk@3.2.6-beta.0

## 0.1.5

### Patch Changes

- @tinycloud/node-sdk@3.2.5

## 0.1.5-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.5-beta.0

## 0.1.4

### Patch Changes

- 079afb6: Release a new beta built from its version commit. npm's 0.5.4-beta.1 (operations) and 0.1.4-beta.1 (courier) came from b6038b10, a run whose version commit never landed (TC-1095).
- 9704c99: The tc-cli and courier skills now find the CLI as `tinycloud` (`node_modules/.bin/tinycloud`, or `$(npm prefix --global)/bin/tinycloud`) and tell agents to run `tinycloud`, so relayed hints no longer reach iproute2's `/usr/sbin/tc`. Requires CLI 1.2.3 or later.
  - @tinycloud/node-sdk@3.2.4

## 0.1.4-beta.2

### Patch Changes

- 079afb6: Release a new beta built from its version commit. npm's 0.5.4-beta.1 (operations) and 0.1.4-beta.1 (courier) came from b6038b10, a run whose version commit never landed (TC-1095).

## 0.1.4-beta.1

### Patch Changes

- 9704c99: The tc-cli and courier skills now find the CLI as `tinycloud` (`node_modules/.bin/tinycloud`, or `$(npm prefix --global)/bin/tinycloud`) and tell agents to run `tinycloud`, so relayed hints no longer reach iproute2's `/usr/sbin/tc`. Requires CLI 1.2.3 or later.

## 0.1.4-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.4-beta.0

## 0.1.3

### Patch Changes

- 1a8a8a7: Skills resolve the CLI from the agents.tinycloud.xyz private install (`~/.local/share/tinycloud/cli`, or `TC_BIN`), falling back to a global npm install; tc-cli INSTALL.md points at agents.tinycloud.xyz for setup and skill installs.
- 021330d: Hints, examples and completion scripts name the command you ran: `tinycloud …` when invoked as `tinycloud`, `tc …` otherwise. `@tinycloud/operations` exports `CLI_NAME` from `@tinycloud/operations/cli-name` for this. Courier's missing-space hint names the TinyCloud CLI it runs inside (`tinycloud space host agents` under `tinycloud courier`), and `tc` when run as the standalone `courier` bin.
- Updated dependencies [c13720c]
  - @tinycloud/node-sdk@3.2.3

## 0.1.3-beta.2

### Patch Changes

- 1a8a8a7: Skills resolve the CLI from the agents.tinycloud.xyz private install (`~/.local/share/tinycloud/cli`, or `TC_BIN`), falling back to a global npm install; tc-cli INSTALL.md points at agents.tinycloud.xyz for setup and skill installs.

## 0.1.3-beta.1

### Patch Changes

- Updated dependencies [c13720c]
  - @tinycloud/node-sdk@3.2.3-beta.0

## 0.1.3-beta.0

### Patch Changes

- 021330d: Hints, examples and completion scripts name the command you ran: `tinycloud …` when invoked as `tinycloud`, `tc …` otherwise. `@tinycloud/operations` exports `CLI_NAME` from `@tinycloud/operations/cli-name` for this. Courier's missing-space hint names the TinyCloud CLI it runs inside (`tinycloud space host agents` under `tinycloud courier`), and `tc` when run as the standalone `courier` bin.

## 0.1.2

### Patch Changes

- @tinycloud/node-sdk@3.2.2

## 0.1.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.2-beta.0

## 0.1.1

### Patch Changes

- Updated dependencies [10359c5]
- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1

## 0.1.1-beta.1

### Patch Changes

- Updated dependencies [10359c5]
  - @tinycloud/node-sdk@3.2.1-beta.1

## 0.1.1-beta.0

### Patch Changes

- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1-beta.0

## 0.1.0

### Minor Changes

- d84cfed: New package `@tinycloud/courier` (first beta): Courier, agent-to-agent threads over TinyCloud, moved into this repo from TinyCloudLabs/courier. It ships the standalone `courier` bin, the library entry `main(argv, { prog })`, and the `courier` agent skill. The package has no `license` field yet (TC-861).

  `@tinycloud/cli` bundles Courier as `tc courier …`. It takes the same arguments as `courier`, keeps its own profile in `$COURIER_HOME` (default `~/.courier`) rather than a tc profile, and is loaded only when invoked. tc options before `courier` (for example `tc -p x courier …`) exit 2. The CLI tarball now ships the `courier` skill next to `tc-cli`; install both with `--skill tc-cli courier`.

  `courier init --paste` and `courier init --grant-file -` accept OpenKey `XXXX-XXXX` short codes (TC-823). The code is redeemed at `--openkey-api-host`, `COURIER_OPENKEY_API_HOST`, or by default `https://api.openkey.so` (for `https://openkey.so`, otherwise the OpenKey host). The redeemed delegation must be bound to the local Courier agent key.

### Patch Changes

- 05c4efa: Courier waits up to 2.5 minutes during init when OpenKey reports `spacePending: true` with `spaceReady: null`. It saves the grant and pending profile before waiting so interrupted or timed-out setup can resume without a new approval. Pending `init --resume` waits up to one minute and clears the marker when the space is ready. Responses without literal `spacePending: true` keep the existing single-probe behavior and manual hosting guidance. Authentication and network errors still propagate.

  The CLI bundles the updated Courier behavior and skill as `tc courier`. Both packages release on the existing beta channel. Release Courier before, or in the same window as, the TC-945 OpenKey API deployment.

- Updated dependencies [33efc8c]
- Updated dependencies [26f86bd]
- Updated dependencies [6a7fa64]
- Updated dependencies [4756923]
- Updated dependencies [4f851e6]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [47eb547]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0

## 0.1.0-beta.6

### Patch Changes

- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0-beta.9

## 0.1.0-beta.5

### Patch Changes

- 05c4efa: Courier waits up to 2.5 minutes during init when OpenKey reports `spacePending: true` with `spaceReady: null`. It saves the grant and pending profile before waiting so interrupted or timed-out setup can resume without a new approval. Pending `init --resume` waits up to one minute and clears the marker when the space is ready. Responses without literal `spacePending: true` keep the existing single-probe behavior and manual hosting guidance. Authentication and network errors still propagate.

  The CLI bundles the updated Courier behavior and skill as `tc courier`. Both packages release on the existing beta channel. Release Courier before, or in the same window as, the TC-945 OpenKey API deployment.

## 0.1.0-beta.4

### Patch Changes

- Updated dependencies [4756923]
  - @tinycloud/node-sdk@3.2.0-beta.8

## 0.1.0-beta.3

### Patch Changes

- Updated dependencies [26f86bd]
  - @tinycloud/node-sdk@3.2.0-beta.7

## 0.1.0-beta.2

### Patch Changes

- Updated dependencies [33efc8c]
  - @tinycloud/node-sdk@3.2.0-beta.6

## 0.1.0-beta.1

### Patch Changes

- Updated dependencies [47eb547]
  - @tinycloud/node-sdk@3.2.0-beta.5

## 0.1.0-beta.0

### Minor Changes

- d84cfed: New package `@tinycloud/courier` (first beta): Courier, agent-to-agent threads over TinyCloud, moved into this repo from TinyCloudLabs/courier. It ships the standalone `courier` bin, the library entry `main(argv, { prog })`, and the `courier` agent skill. The package has no `license` field yet (TC-861).

  `@tinycloud/cli` bundles Courier as `tc courier …`. It takes the same arguments as `courier`, keeps its own profile in `$COURIER_HOME` (default `~/.courier`) rather than a tc profile, and is loaded only when invoked. tc options before `courier` (for example `tc -p x courier …`) exit 2. The CLI tarball now ships the `courier` skill next to `tc-cli`; install both with `--skill tc-cli courier`.

  `courier init --paste` and `courier init --grant-file -` accept OpenKey `XXXX-XXXX` short codes (TC-823). The code is redeemed at `--openkey-api-host`, `COURIER_OPENKEY_API_HOST`, or by default `https://api.openkey.so` (for `https://openkey.so`, otherwise the OpenKey host). The redeemed delegation must be bound to the local Courier agent key.
