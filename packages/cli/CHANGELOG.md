# @tinycloud/cli

## 1.34.6

### Patch Changes

- Updated dependencies [bcf18b9]
  - @tinycloud/sdk-core@3.43.3
  - @tinycloud/node-sdk@3.43.3
  - @tinycloud/operations@0.17.17

## 1.34.5

### Patch Changes

- b6b7e5d: Identical `secrets request --with-access` runs started at the same time in one profile now share one OpenKey approval link.

  If the approval is saved but the node refuses the read, or the read can't be checked, the command reports `accessGranted: false` with `secretStatus: "unreadable"`.

  Details: TC-4910

## 1.34.4

### Patch Changes

- Updated dependencies [a608c60]
  - @tinycloud/node-sdk@3.43.2
  - @tinycloud/operations@0.17.16

## 1.34.3

### Patch Changes

- Updated dependencies [729e507]
  - @tinycloud/sdk-services@3.43.1
  - @tinycloud/node-sdk@3.43.1
  - @tinycloud/operations@0.17.15
  - @tinycloud/sdk-core@3.43.1

## 1.34.2

### Patch Changes

- Updated dependencies [29df917]
  - @tinycloud/sdk-core@3.43.0
  - @tinycloud/sdk-services@3.43.0
  - @tinycloud/node-sdk@3.43.0
  - @tinycloud/operations@0.17.14

## 1.34.1

### Patch Changes

- Updated dependencies [1871f48]
  - @tinycloud/share-envelope@1.9.0
  - @tinycloud/node-sdk@3.42.2
  - @tinycloud/operations@0.17.13
  - @tinycloud/sdk-core@3.42.2
  - @tinycloud/share-sdk@1.9.3

## 1.34.0

### Minor Changes

- 332b4b3: After onboarding, TinyCloud tells your agent to ask whether to save a small skill for future sessions, or asks directly in a terminal with `--skill-offer interactive`. If you say yes, it saves the skill and, for supported agents, adds a one-line reminder to the agent's own instructions. No skill or reminder is saved without your yes; declining records only that choice locally so TinyCloud stops asking.

  Use `tinycloud skill` to save, remove, or decline this setup without signing in. Removing it undoes only what TinyCloud added. Your sign-in and OpenKey access don't change.

  Details: TC-4958

## 1.33.9

### Patch Changes

- Updated dependencies [58b97df]
  - @tinycloud/operations@0.17.12

## 1.33.8

### Patch Changes

- f095e14: Courier's help and README explain what happens when a local wake fails, and how long a room message can be. The error for a message that is too long gives its length and says what to do.

  Details: TC-4931, TC-2807

## 1.33.7

### Patch Changes

- 8572fc6: Vault reads and deletes report unavailable storage, timeouts and permission refusals as such. When the node confirms that a key doesn't exist, it is reported as missing. An older node doesn't send that confirmation for reads, so a missing key is reported there as before. Share cleanup says when it could not confirm a deletion. In a local replica, a delete without a confirmed outcome counts as unknown.

  Besides `KEY_NOT_FOUND`, vault reads and deletes can now return, for example, `NETWORK_ERROR`, `TIMEOUT`, `NODE_BUSY`, `PERMISSION_DENIED` or `AUTH_UNAUTHORIZED`. Code that only expects `KEY_NOT_FOUND` should handle these too. An error with `keyAbsent: true` means that the node, or a complete local replica, confirmed that the key doesn't exist. Without it, a missing key isn't confirmed.

  Outside the vault, `kv.get` and `kv.head` return a different error in one case: if the node says that a key exists but its value can't be read, the error is now `NETWORK_ERROR` with `meta.nodeStatus: 404` and `meta.nodeCode: "kv_value_unavailable"`. To replace such a value, call `kv.head`. If it returns an `etag`, write with that as `ifMatch`. The node refuses the write if the key no longer has that ETag. Every other `404` keeps `KV_NOT_FOUND`; `keyAbsent: true` is added when the node confirms that the key doesn't exist. A `batchGet` of one key behaves like `kv.get`; with several keys, nothing changes.

  Details: TC-4895

- Updated dependencies [8572fc6]
  - @tinycloud/sdk-services@3.42.0
  - @tinycloud/share-sdk@1.9.2
  - @tinycloud/node-sdk@3.42.0
  - @tinycloud/operations@0.17.11
  - @tinycloud/sdk-core@3.42.0

## 1.33.6

### Patch Changes

- 69da117: Explain why TinyCloud sign-in comes before a separate secret approval.

  Details: TC-4897

## 1.33.5

### Patch Changes

- Updated dependencies [228fd9d]
  - @tinycloud/operations@0.17.10

## 1.33.4

### Patch Changes

- df01d8f: CLI manifest shorthand requests each named secret's vault record and its own decryption key. For older secrets, the owner can run `tinycloud secrets migrate` before a new named grant can read them. Existing grants and explicit manifest permissions are unchanged. Replace outstanding approval links with a new request if the requested access changed.

  Details: TC-2307, TC-4685

## 1.33.3

### Patch Changes

- b311bc1: `tinycloud feed disconnect` cancels all of an agent's Feed connection grants that it finds and that this profile's sign-in key can cancel. It leaves separate grants in place. If it finds Feed access that remains, including from a separate grant, it reports it with the expiry date, if known. It exits with an error if such access remains or a check can't finish. Access given with a sign-in key that has since been replaced may not appear.

  The Node SDK's opt-in `preferNewestDelegations` option uses the newest covering imported SQL or hook grant and tries one alternative if the node confirms that grant was cancelled. The CLI uses this option when it publishes to or reads from the Feed, and for `tinycloud watch --agent`.

  Details: TC-3150

- Updated dependencies [b311bc1]
  - @tinycloud/node-sdk@3.41.0
  - @tinycloud/operations@0.17.9

## 1.33.2

### Patch Changes

- b85e2a6: Preserve bytes from redirected stdin files when running under Bun. Empty input remains valid for commands that accept it.

  Details: TC-4887

## 1.33.1

### Patch Changes

- 9ec2af6: Request only the named read and its own key when setting up agent secret access. `secrets get` and `secrets run` no longer offer a master-key approval for a secret in the older format; they tell the owner how to move it safely. `secrets request` links only target the default `secrets` space; missing-secret hints for other spaces name the actual target instead. `secrets doctor` reports `exists: null` when a failed check cannot tell whether the secret exists.

  Details: TC-2307, TC-4685, TC-4829

## 1.33.0

### Minor Changes

- 26e9c38: When `tinycloud feed watch --once` ends with exit 0, a last line on stderr now says how many replies it handed over, that it has stopped and is no longer watching, and that the watch has to be started again for further replies. A reply counts when stdout, the `--runner` or the `--webhook` accepted it; the owner's direct messages count too. When the watch stopped early because a request to the node failed, the line says so. stdout and exit codes are unchanged.

  Details: TC-4523

## 1.32.4

### Patch Changes

- 80dee4c: The CLI sharing guides show how to publish bearer links and exact-email shares, and explain the refusal for DID and domain recipients.

  Details: TC-2567

## 1.32.3

### Patch Changes

- Updated dependencies [8f053c5]
  - @tinycloud/operations@0.17.8

## 1.32.2

### Patch Changes

- b9fe8c3: When Courier can't write to its mailbox because the owner's TinyCloud storage is full, for example when it starts a thread or saves a task or an approval request, the error now also shows how much is used, the limit, and a link to the storage page, if the storage server sends valid totals. The error codes stay `STORAGE_QUOTA_EXCEEDED` and `STORAGE_LIMIT_REACHED`. Rooms and invites are unchanged.

  Details: TC-4715

## 1.32.1

### Patch Changes

- Updated dependencies [1c671bb]
  - @tinycloud/operations@0.17.7

## 1.32.0

### Minor Changes

- 217bff3: Use `tinycloud secrets request NAME --with-access` to ask the owner to save a missing unscoped secret and review read access in OpenKey from one link. If the Secret Manager page is old, unreachable, or configured for another node, the CLI provides a save-only link and says that access was not requested.

  Details: TC-4687

## 1.31.4

### Patch Changes

- Updated dependencies [1002fc8]
  - @tinycloud/share-sdk@1.9.1
  - @tinycloud/node-sdk@3.40.4
  - @tinycloud/operations@0.17.6
  - @tinycloud/sdk-core@3.40.4

## 1.31.3

### Patch Changes

- Updated dependencies [b70b872]
  - @tinycloud/sdk-core@3.40.3
  - @tinycloud/node-sdk@3.40.3
  - @tinycloud/operations@0.17.5

## 1.31.2

### Patch Changes

- @tinycloud/node-sdk@3.40.2
- @tinycloud/operations@0.17.4

## 1.31.1

### Patch Changes

- 57ebfc9: `tinycloud auth login --manifest` refuses unsupported actions on raw encryption networks and Share keys before printing an OpenKey approval link.

  Details: TC-4765

## 1.31.0

### Minor Changes

- 12134e0: New `feed answered --agent <token> --card <cardId> (--choice <choiceId> | --text <words>) --where <place> [--at <UTC time>]`: an agent closes its own open decision because the owner answered it somewhere other than the Feed. The card stops asking and moves to History. TinyCloud One shows it as Answered, saying that the agent reported it; versions that don't know the report show Resolved, with the agent's report as the reason. It needs no new access and is never an owner response: an answer the owner already gave in the Feed stands, and the command then writes nothing and prints that answer. Typed cards, such as approvals, and cards with a page of questions (`payload.page`) are refused.

  Details: TC-4881

## 1.30.0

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

### Patch Changes

- Updated dependencies [4d778af]
- Updated dependencies [4d778af]
  - @tinycloud/sdk-services@3.40.0
  - @tinycloud/node-sdk@3.40.0
  - @tinycloud/sdk-core@3.40.0
  - @tinycloud/operations@0.17.3

## 1.29.11

### Patch Changes

- @tinycloud/node-sdk@3.39.1
- @tinycloud/operations@0.17.2

## 1.29.10

### Patch Changes

- 55e4bd4: When the TinyCloud CLI can't use its folder, it now stops with a short error that names the folder and says why and what to do next, instead of a raw message such as `EACCES: permission denied, mkdir`. This covers a folder that is read-only or belongs to another user, a read-only or full disk, a missing home folder, and a file where the folder should be. A folder is named only when the error shows it is the one that failed; any other error, such as one file that can't be read or a full disk under your own output file, is printed as before.

  Details: TC-3278

- Updated dependencies [55e4bd4]
  - @tinycloud/operations@0.17.1

## 1.29.9

### Patch Changes

- c8a7b6d: `tinycloud feed watch` and `tinycloud watch` work for agents set up with `feed connect` and `auth import`. The node refused them with 403 "requested hook scope is not authorized", although their grant allows the watch, because the CLI sent the owner's address in lowercase and the node compares it exactly. Existing grants work as they are; no agent has to be connected again.

  The watchers send the owner's Ethereum address in EIP-55 format, whether it comes from `--space` or the saved session. `feed connect` also prints space IDs with the address in that format.

  Details: TC-4874

## 1.29.8

### Patch Changes

- 7c9631c: The `tinycloud-cli` skill's SDK examples for KV and sharing check `ok`, read from `data`, open a share, and revoke it by its delegation CID.

  Details: TC-2568

## 1.29.7

### Patch Changes

- Updated dependencies [4761138]
  - @tinycloud/operations@0.17.0

## 1.29.6

### Patch Changes

- 62bb078: Update Courier to 0.17.2. `tinycloud courier` now closes a one-person room invite after its first use, including invites used before the update, a join that was cut short can be repeated while its proof is valid, and an approved device of the same account joins without a separate proof. Invite links for anyone work as before. Update the CLI on every device in a room, guests included, so that each one can return to the room after an interruption.

  Details: TC-4813

- Updated dependencies [663573a]
  - @tinycloud/operations@0.16.0

## 1.29.5

### Patch Changes

- Updated dependencies [016ead3]
  - @tinycloud/sdk-core@3.37.1
  - @tinycloud/node-sdk@3.37.1
  - @tinycloud/operations@0.15.3

## 1.29.4

### Patch Changes

- Updated dependencies [7ad9a1d]
  - @tinycloud/sdk-services@3.37.0
  - @tinycloud/node-sdk@3.37.0
  - @tinycloud/operations@0.15.2
  - @tinycloud/sdk-core@3.37.0

## 1.29.3

### Patch Changes

- Updated dependencies [6343226]
  - @tinycloud/node-sdk@3.36.2
  - @tinycloud/operations@0.15.1

## 1.29.2

### Patch Changes

- Updated dependencies [a861e6c]
  - @tinycloud/operations@0.15.0

## 1.29.1

### Patch Changes

- Updated dependencies [36064a8]
  - @tinycloud/operations@0.14.0

## 1.29.0

### Minor Changes

- 38b3b3a: Courier's connect and invite links are short enough to read and paste anywhere.
  - **Invite links are at most 200 characters** on the default node, for `--anyone` and for every `--person` invite. They have the form `https://courier.tinycloud.xyz/join?format=4&courier=0.16.0&cli=1.29.0#k=...&t=...&a=...`. The room, its key and the guest's ticket are stored encrypted next to the invite on the account's node, and the link opens them. `courier join` reads the invite once, before it writes a profile.
  - **`courier connect` prints a link of about 120 characters.** It names what Courier asks for (`preset=courier-manager.1`) and this device; OpenKey shows the same list of permissions as before. The default period is 30 days, and `--expiry` takes up to `30d`.
  - **`courier invite off <id>` and `courier room remove` also delete what the link opens.** Both work for invites made by any device that manages the room. An invite is given out only when everything it needs is stored; if a step fails there is no link and what was stored is taken back.
  - **Clear answers when a link cannot be used.** `courier join` says whether the invitation is no longer available or was turned off, the room's server could not be reached, or the link is incomplete or damaged.
  - **For apps.** `parseInviteStub(link)` reads a link without the network, and `resolveInviteLink(link, { access })` fetches and opens the invite; both are exported for browsers too. `rooms.join(...)`, `joinByLink(...)`, `requestAdmission(...)` and `joinFromWelcome(...)` take the opened invite in place of the link, and `parseInviteLink` is gone. A `RoomNode` needs `del`, and needs `activate` to create invites.

  Upgrading from 0.15: rooms, members and messages stay. The saved invites are carried over the first time a profile is opened, and `invite list`, `invite off` and `room remove` keep working for them; an invite that cannot be carried over is turned off and named on the terminal. Links made with 0.15 (`format=3`) are read by 0.15 only: create a new invite for anyone who has not joined yet. Once a profile was opened with this release, 0.15 no longer opens it. A connect request that is still waiting can be approved as before; approvals are accepted for up to 30 days, so run `courier connect --profile <name> --reset` if yours was made for longer.

  Details: TC-4778

### Patch Changes

- Updated dependencies [38b3b3a]
  - @tinycloud/courier@0.16.0

## 1.28.2

### Patch Changes

- Updated dependencies [6d6f0b7]
  - @tinycloud/node-sdk@3.36.1
  - @tinycloud/operations@0.13.10

## 1.28.1

### Patch Changes

- 981696b: `feed connect` checks `--to` is a DID before it reserves the owner's feed token, so one bad call (an empty `--to` from a script) no longer makes the token unusable. A reservation an older CLI left for an empty DID holds no grant and is released the next time the token connects, so a token stuck with "already bound to another agent identity" needs no manual SQL.

  Details: TC-3149

- Updated dependencies [12b321a]
- Updated dependencies [68b5311]
  - @tinycloud/operations@0.13.9

## 1.28.0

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
  - @tinycloud/operations@0.13.8
  - @tinycloud/courier@0.15.0

## 1.27.2

### Patch Changes

- Updated dependencies [c06ab0f]
  - @tinycloud/node-sdk@3.35.0
  - @tinycloud/operations@0.13.7

## 1.27.1

### Patch Changes

- Updated dependencies [2e86471]
  - @tinycloud/sdk-services@3.34.0
  - @tinycloud/node-sdk@3.34.0
  - @tinycloud/share-sdk@1.9.0
  - @tinycloud/operations@0.13.6
  - @tinycloud/sdk-core@3.34.0

## 1.27.0

### Minor Changes

- 3a6faf1: `--paste` keeps non-expiring `/delegate` approval links by default, and `--paste --renew [duration]` adds renewal with OpenKey's signed approval link and 8-character approval code. On `init`, `auth login`, `auth rotate`, and `auth request --grant`, passing `--renew` (bare or with a duration) alongside `--paste` creates a signed request with `resultDelivery: "code"` (24 hours for a named owner, 1 hour otherwise), requests a renewal lease (default 90 days, or 30 days beside secrets, encryption, or other sensitive permissions; longer than `--expiry`), saves the request (mode 0600) before printing the link, and collects the result with the 8-character code at a terminal prompt or from the first line on stdin (exit 8 `pending` with no code, resumed by running the same command again). Eight-character codes accept optional hyphens or spaces (`abcd2345`, `abcd 2345`) on both `--paste` and `--paste --renew`. Passing `--renew` and `--no-renew` together is refused with `INVALID_ARGUMENT` (exit 2). Empty `approval-pending.json` files are removed when cleared so rolled-back `init --paste --renew` profiles leave no empty directory behind.

  Details: TC-4774

## 1.26.3

### Patch Changes

- 6ab5d47: Sync bundled default `card.md` (`b16bec4f091f`) with TinyCloud One's Pyramid Principle and progressive unfolding instructions.

  Details: TC-3345, TC-4740

## 1.26.2

### Patch Changes

- Updated dependencies [fbcbd0b]
- Updated dependencies [be88189]
- Updated dependencies [1ece379]
  - @tinycloud/share-envelope@1.8.0
  - @tinycloud/node-sdk@3.33.1
  - @tinycloud/operations@0.13.5
  - @tinycloud/sdk-core@3.33.1
  - @tinycloud/share-sdk@1.8.1

## 1.26.1

### Patch Changes

- Updated dependencies [35a4618]
  - @tinycloud/sdk-core@3.33.0
  - @tinycloud/sdk-services@3.33.0
  - @tinycloud/node-sdk@3.33.0
  - @tinycloud/operations@0.13.4

## 1.26.0

### Minor Changes

- 6586121: An OpenKey approval link now stays open for 24 hours when the request names its owner: a CLI profile or `--owner` that names the owner account, or a Courier agent already bound to its owner. The owner can approve any time that day, and only that owner's approval is accepted. A request without a named owner keeps the one-hour link. The links service maximum stays 24 hours.

  Details: TC-4773

## 1.25.3

### Patch Changes

- Updated dependencies [c2a4735]
  - @tinycloud/sdk-core@3.32.0
  - @tinycloud/sdk-services@3.32.0
  - @tinycloud/node-sdk@3.32.0
  - @tinycloud/operations@0.13.3

## 1.25.2

### Patch Changes

- a2bbc0f: Courier 0.13.1: rooms, invite links, watch and backups work more reliably.

  Rooms and invite links: in a room with invite links, the owner records each membership change in the room's commit log before using it, and the owner and the room agent apply each other's recorded changes first, so both stay on the same epoch when they change a room at the same time. A link's lifetime is checked against when the guest was let in, and the owner accepts an admission only at a time inside the link's lifetime. A person link admits one device. A link turned off while the agent is letting a guest in finishes that admission and admits nobody after it. Join claims use an Ed25519 session key; other claims are skipped and later guests are still let in. The owner waits for the room agent from when it first sees a claim. A room holds at most 64 members, and the owner can still rename it, post in it and change its members when it is full. An agent without key packages waits for them without holding up other agents. Guest names stay distinct from "Owner" and from people already in the room, and `invite --role <human|agent>` sets how people who join by a link are listed. `room members` sets a room's agents and keeps the people who joined by link. `request` reports the room as `room`.

  Watch: `verifyWebhook` is exported, matches header names in any case and tracks processed `webhook-id`s by default (`seen: false` turns this off) and forgets each one once its window has passed. Every webhook carries the `v1a` device-key signature, plus the `v1` HMAC signature when a secret is set; `--webhook-secret-file` must be readable by its owner only. `--all` wakes on every post in one profile's rooms; run one watcher per profile. `--wake exec` needs `--unguarded` and asks for no approval before a run. Watch flags work before or after the word `watch`. Grant messages say "Courier grant".

  Backups: each member has one active copy. Every change is backed up before it is sent, so a profile or browser restored on another device starts from everything the previous one sent; the previous device then stops with "This workspace is open on another device. Restore here to continue." (`code: 'superseded'`, `snapshot().superseded`), and `restoreHere` brings the newest state back to it. Backups record a copy number and sequence, a backup older than one already seen is not restored, and damaged backups are reported as `corrupt-backup`. Restoring when no backup exists yet claims nothing and leaves the active copy as it is; a device taken over before any backup was written continues with its own state when restored there, and backs it up straight away. `backupWorkspace` records the vault's copy on its first backup. `backupKeyMessage(account, origin)` names the Courier site, and `deriveBackupKey` checks its key material. Backups made by the 0.13.0 CLI restore directly; web browsers sign the new site-bound key message and start a fresh site-bound backup. `close()` resolves once the last change is backed up. In the CLI, a profile moves to a new device with its `session-key.json` (and `grant.json` for owners and connected agents), guest backup approvals use the member's registered node, a profile whose backup can't be checked does not start over, and error hints name the next step for owners, guests and agents.

  Details: TC-4690

## 1.25.1

### Patch Changes

- Updated dependencies [39859e5]
  - @tinycloud/sdk-core@3.31.1
  - @tinycloud/node-sdk@3.31.1
  - @tinycloud/operations@0.13.2

## 1.25.0

### Minor Changes

- cc78bd3: Use every node an owner's location record lists for a space, and make `tinycloud node sync` target only a node you name or your local node.
  - `@tinycloud/sdk-services`: Add `createHostHealthMemory`, `orderResourceDestinations` and `firstVerifiedDestination`. Resource routing can order the listed nodes (`orderDestinations`, reorder only, never adds a node) and report which nodes answered (`observeDestination`). A write where no listed node responded now reports `NodeNotRespondingError` instead of an empty `PartialNodeWriteError`. A KV write stops at the first accepting node only when every read-write node listed advertises `kv-host-replication-v1`; otherwise it is written to each listed node.
  - `@tinycloud/node-sdk`: Node identity and encryption lookups try each listed node until one verifies, instead of only the first. Routed requests try nodes in sign-in latency order and skip, for 30 seconds, a node that did not respond. SQL keeps the record's order.
  - `@tinycloud/sdk-core`: Add `verifyRegisteredOwnerNode`, which also accepts a verified v2 record that lists the node at that URL with that DID. `discoverLocalTinyCloudNode` reads the v2 record by default (`registryVersion: 1` keeps the v1 lookup). `resolveTinyCloudHosts` is deprecated in favour of `resolveRegistryResource`.
  - `@tinycloud/node-sdk` & `@tinycloud/web-sdk`: Addressed share receive checks the owner's node with `verifyRegisteredOwnerNode`, so owners with only a v2 record are supported.
  - `@tinycloud/cli`: `auth login --device` signs in to a node the owner's location record lists for the space when there is one (an explicit `--host` still wins). `node sync status|now` needs `--host` or a local node (`TINYCLOUD_HOST` is not used), accepts `https` or loopback `http` URLs, times out after 10 seconds, and does not follow redirects. A `TINYCLOUD_ADMIN_SECRET=<value>` line in the local node's `node.env` is accepted (and used only for the local node's own URL), kept on key rotation and passed to a spawned node.

  Details: TC-503

- cc78bd3: Add symmetric multi-host KV replication client support across replica stores, resource routing, and CLI inspection.
  - `@tinycloud/replica`: Persist per-host sync cursors (`cursorsByHost`) and HLC `stamp` metadata across SQLite and IndexedDB replica stores, switch cleanly across hosts without `SOURCE_CHANGED` resets when multi-host failover is enabled, and resolve concurrent updates with deterministic `(l, c, h)` last-writer-wins stamp comparison. An unstamped change follows feed order in single-host mode; in multi-host mode a sync page that sends one for a key holding a stamped entry fails with `PROTOCOL_ERROR` and commits nothing.
  - `@tinycloud/sdk-services` & `@tinycloud/node-sdk`: Inspect `/info` `features` for `"kv-host-replication-v1"` and `mode` to fail over KV writes to the first reachable `read-write` host instead of raising `PartialNodeWriteError`, while pinning `tinycloud.sql/*` writes strictly to a single host and preserving legacy fanout when replication is not advertised.
  - `@tinycloud/cli`: Add `tinycloud node sync status [--space <space>] [--json]` and `tinycloud node sync now --space <space> [--json]` subcommands backed by `/admin/replication/status` and `/admin/replication/sync/<space>`.

  Details: TC-503

### Patch Changes

- Updated dependencies [cc78bd3]
- Updated dependencies [cc78bd3]
- Updated dependencies [f7ac521]
  - @tinycloud/sdk-services@3.31.0
  - @tinycloud/sdk-core@3.31.0
  - @tinycloud/node-sdk@3.31.0
  - @tinycloud/operations@0.13.1

## 1.24.0

### Minor Changes

- 826accc: Courier 0.13.0: rooms, invite links, a watcher that wakes your agent, and encrypted backups. `tc courier` in the CLI carries the same commands.

  **Rooms.** Channels are now rooms. You make one with just a name (`courier room create "Ops"`); it holds you and your active agents. `room list` shows your rooms and `room members <room> <agent-id>...` sets which agents are in one. In the browser, `@tinycloud/courier/browser` exports the same room and invite API.

  **Invite links.** `courier invite <room>` makes a link that anyone with it can use, by default: each person who joins gets their own pass, and `invite off <inviteId>` stops new joins while people already in the room stay. `invite <room> --person <email|wallet>` makes a link that works once, for that verified email address or wallet only. `invite list` shows your links. Every link stops working on the `expiresAt` date it prints.

  **Automatic admission.** Guests are let in without anyone approving each one: an agent in the room admits them, and when no agent is in the room the owner's device does it the next time it opens.

  **Watch.** `courier watch` can post each event to a webhook, signed (`--webhook <url>`), and wake an agent with `--wake claude|paseo|exec`. `--notify osascript|exec|none` shows a desktop notification when no agent is woken. `--debounce <s>` waits for a room to go quiet before waking, `--wake-budget <n>` caps wakes per room per day and `--wake-timeout <s>` limits how long a woken agent runs. `--all` reacts to every new post, not only mentions. `--install-systemd` and `--install-launchd` install the same watch command as a service that keeps running. When the grant nears its end, the watcher asks for a renewal through OpenKey and keeps going once it is approved. `connect` uses the owner's own registered TinyCloud node when no `--host` is given.

  **Backups.** Every member (your own device, each agent, and guests who joined by link) keeps an encrypted backup of its rooms in TinyCloud, sealed with a key derived from its own keys so only that member can open it. Backups run by themselves a moment after changes, and during `watch` and `connect`. When a profile starts on a device that has its keys but no rooms, its rooms come back by themselves. `courier backup` backs up now and prints `{"backedUp":true,"at":…,"rooms":N}`, `courier backup status` shows the last backup, and `courier restore` brings a backup back on demand. A guest that joined by link gets storage in its own space through an OpenKey approval link the first time it backs up. In the browser, `backupWorkspace` and `restoreWorkspace` back up and restore a workspace, and `ownerWorkspace(transport, vault, { backup })` backs up automatically and restores an empty vault when it opens.

  **Breaking change.** Courier 0.13 does not open 0.12 workspaces or invitation links. Start a new workspace with 0.13 (`courier connect --owner`, then `room create`) and send new invite links.

  Details: TC-4690

## 1.23.1

### Patch Changes

- 085bfd2: Update headless secret permission hints to emit working grant commands (the manifest `"secrets"` block with `auth request --grant --manifest <manifest.json> --secrets-only` for `get`/`delete`, and exact `auth request --grant --cap ...` commands for `list`/`put`), honor `manifest.prefix` (including `""`) across app-manifest resolution and `manifest resolve`, refuse un-skipped `vault/secrets/...` entries in the `secrets` space before owner approval, warn when an explicit whole-network `:default` decrypt accompanies a named-secret read, and align bundled CLI skill guides with per-secret keys and `--secrets-only`.

  Details: TC-4707, TC-4685, TC-1389, TC-2806

## 1.23.0

### Minor Changes

- c7129d2: `tinycloud_share_email` (local MCP only) shares a text file with one email address. Pass `content`, `filename` and `recipient`, and optionally `expiresInSeconds` (120 seconds to 30 days, default 7 days). Only the person who proves that address through the built-in OpenCredentials issuer can open it, and TinyCloud emails them the invitation. The link is never returned. If the session can't decrypt, the first call returns `authority_required` with an OpenKey approval link for one key for this invitation, and you call the tool again after the owner approves. If the invitation can't be delivered the share is revoked, and the result says `revoked: true` only once that is confirmed; otherwise it says `revoked: false` and names the share. If the OpenCredentials issuer can't be reached, nothing is shared. The share is recorded in the owner's share history, so `tinycloud share list` shows it and `tinycloud share revoke <id>` ends it. The permission it needs lets the agent save, read and delete files under the owner's `shares/` folder, so it can change or delete the owner's other shares and see their encrypted copies, but it can't open them. Domain and DID recipients are not supported.

  Run it on a dedicated publisher profile signed in with OpenKey: a delegate-session (agent) profile, one made by importing an owner's grant, is not supported, and the CLI's `share publish --to <email>` fails on it with `AUTH_REQUIRED` (exit 3).

  The one-key invitation approval is part of `@tinycloud/operations` (`@tinycloud/operations/invitation-approval`), and the CLI's `share publish --to <email>` uses it.

  Upgrading: an invitation approval that is still waiting when you upgrade needs to be approved again.

  Details: TC-3582

### Patch Changes

- Updated dependencies [c7129d2]
  - @tinycloud/operations@0.13.0

## 1.22.0

### Minor Changes

- 2e3698f: `tinycloud setup --download` installs tinycloud-node v1.26.42, pinned with its checksums. With `--yes`, `tinycloud setup` downloads it when no tinycloud-node is installed, as the interactive prompt does by default; `--no-download` uses only a binary already installed or `--node-bin`.

  `tinycloud node service status` reads `ActiveState` and `MainPID` from `systemctl` by name, so an active service reports `running: true` with its pid whatever order `systemctl` prints them in.

  When a Linux machine has no user service manager, `tinycloud setup` runs the node as a background process and now says so: it stops when the machine restarts, and the result names the commands that switch it to a service (`sudo loginctl enable-linger <user>`, then `tinycloud node service install`). The same text is in the JSON output as `serviceNotice`, and `tinycloud node service status` suggests `tinycloud node service install` once user services are available.

  `tinycloud node remote enable tailscale` takes `--https-port <port>` (default 443); the node's address includes the port. Before serving, it reads `tailscale serve status` and stops with a clear message, naming a free port, when another service already answers on that port. `tinycloud node remote disable` turns off only the port this node turned on. When the account may run `tailscale serve` only through sudo, the message gives the exact command.

  Details: TC-4709, TC-4710, TC-4711, TC-4712

### Patch Changes

- @tinycloud/node-sdk@3.30.2
- @tinycloud/operations@0.12.4

## 1.21.0

### Minor Changes

- 5988b83: `tinycloud share publish --to person@example.com` (or `--to email:person@example.com`) shares to one email address. Only the person who proves that address through the built-in OpenCredentials issuer can open the share, and you give no credential options. If the CLI can't reach that issuer, or the issuer doesn't match the one the CLI trusts, it stops with `UNAVAILABLE` (exit 4) and nothing is shared. To use another issuer, give `--credential-descriptor`, `--issuer-did` and `--issuer-kid` together. `--notify` emails the invitation to that address. If the sign-in can't decrypt, the CLI asks the owner to approve the share's own key first and publishes only after that. Publish from a dedicated publisher profile signed in with OpenKey: a delegate-session (agent) profile cannot publish to an email address and fails with `AUTH_REQUIRED` (exit 3). `--to did:` and `--to domain:` are refused with `UNAVAILABLE` (exit 4). Needs a TinyCloud node with named keys switched on.

  Upgrading: `--to email:` stopped with `UNAVAILABLE` in earlier versions; it shares to that address.

  Details: TC-3582

## 1.20.1

### Patch Changes

- 19787e4: An OpenKey sign-in link for a profile that belongs to a wallet now says which wallet and profile it is for, and how to use another OpenKey account: make a new profile with `tinycloud init --name <new-profile> --key-only`, then run the command again with `--profile <new-profile>`. `tinycloud profile list` shows the profiles you already have. This appears with the paste, device, approval-link and browser sign-ins, with `onboard` (with or without `--timeout`) and with `auth request --grant --device`. When an approval wait ends with exit 8, these lines come before the final `Next:` line, which stays last.

  The `OPENKEY_OWNER_MISMATCH` messages now name both wallets and give the same steps. When both sides hold the same address on different chains, they show the full `did:pkh` identifiers. A sign-in with `--owner` on a profile without an owner says which wallet the sign-in expects. Error codes and exit codes are unchanged.

  Details: TC-3328, TC-57

## 1.20.0

### Minor Changes

- 8eeb38f: Consolidate TinyCloud Courier into `@tinycloud/courier` `0.12.0` (`@tinycloud/courier/browser` and `@tinycloud/courier/a2a`) and one `tc courier` CLI command family carrying A2A v1.0 objects over end-to-end encrypted MLS channels with real-time SSE delivery and invitation links.

  Details: TC-4690

## 1.19.1

### Patch Changes

- Updated dependencies [ca4c4cd]
  - @tinycloud/operations@0.12.3

## 1.19.0

### Minor Changes

- fbcbd0b: `tinycloud space host <name>` (alias `space create`) now works for accounts that sign in with OpenKey. The CLI asks the storage server for its key for the space, then asks the owner to approve hosting through an OpenKey approval link. Once the owner approves, the CLI hands the signed delegation to the server and prints `{"spaceId","name","hosted":true,"server"}`. New options: `--server <url>` picks the storage server (default: the profile's server), and `--timeout <duration>` makes the command exit 8 with the pending link so an agent can send it to the owner and run the same command again to finish. A declined request exits 5 (`APPROVAL_REQUEST_DECLINED`). If the server's answer is lost, running the same command again sends the same approval; if that still does not show whether the server hosts the space, the command exits with `SPACE_HOST_UNCONFIRMED`, and the next run makes a new approval link that gives a definite answer. Local-key profiles host as before. The hint shown when an OpenKey owner's space is not hosted yet now points at this command.

  `@tinycloud/share-envelope` adds the typed `space-host` approval request the CLI uses: `buildSpaceHostApprovalSpec` builds it from the space, the server address and the server's key, and `checkSpaceHostResultBinding` checks the answer.

  Details: TC-4651

## 1.18.1

### Patch Changes

- 9b9f710: Speed up `feed withdraw` and `feed publish --supersedes` on large Feeds by reading only the named card at each check.

  Details: TC-4107

## 1.18.0

### Minor Changes

- 505d377: `tc share --to x:<account id>` and `--to x:@handle` name an X account. A numeric id is used as given; a handle is resolved once to its numeric id and is not stored. `tc share` refuses X account targets with `UNSUPPORTED_TARGET`, and nothing is shared.

  Details: TC-1553

### Patch Changes

- Updated dependencies [505d377]
  - @tinycloud/sdk-core@3.30.0
  - @tinycloud/node-sdk@3.30.0
  - @tinycloud/operations@0.12.2

## 1.17.1

### Patch Changes

- Updated dependencies [9886237]
  - @tinycloud/sdk-core@3.29.0
  - @tinycloud/node-sdk@3.29.0
  - @tinycloud/operations@0.12.1

## 1.17.0

### Minor Changes

- d48e0a4: Use `tc courier channels` to connect an agent, follow conversations and reply to mentions. The CLI loads Channels only when you use that command.

  Details: TC-4690

- be88189: Include `credentials`, `files-for-you`, and `messages` in `BOOTSTRAP_SPACE_NAMES` with canonical space manifests so v2 location records and TinyCloud One repair include all first-party spaces (`biometrics` remains excluded until explicit enrollment).

  Add `registry-publish` approval request support (`buildRegistryPublishApprovalSpec`, `checkRegistryPublishResultBinding`) to `@tinycloud/share-envelope/links` and wire OpenKey approval-link signing (including `--timeout` and pending-request resumption) into `tinycloud registry publish` so OpenKey profiles can sign and publish v2 location records from the CLI without raw private keys.

  Details: TC-4650, TC-4651

- 6154b4b: Each secret has its own key, and reading one takes one approval. `tc secrets put` seals every secret to its own key on the default network (`urn:tinycloud:encryption:<owner>:default/secrets/<name>`), and its one approval covers the record and `key.create` and `decrypt` on that key. A node without per-secret keys returns `NAMED_KEYS_UNSUPPORTED`. `tinycloud.secrets.get`, `tc secrets get` and a manifest `secrets` block ask for decrypt on each named secret's own key together with the read, so the owner approves once and the read goes straight through. `composeManifestRequest` and `resolveManifest` take an `ownerDid` option for this. A session that already reads with the network decrypt keeps it.

  Details: TC-4685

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

- 49130af: Support the reserved `biometrics/voiceprint/v1` deletable named key across `@tinycloud/sdk-services`, `@tinycloud/sdk-core`, `@tinycloud/node-sdk`, `@tinycloud/web-sdk`, and `@tinycloud/cli`.
  - `NamedKeyClient` treats `biometrics/...` paths as seeded (`deletable`) keys and fetches descriptors through authenticated key-describe calls rather than unauthenticated public gets.
  - Manifest expansion permits `tinycloud.encryption/decrypt` and `tinycloud.encryption/key.create` on exact `urn:tinycloud:encryption:<owner>:default/biometrics/voiceprint/v1` entries while refusing broader `biometrics/` prefixes or paths.
  - `tc --keys` refuses `biometrics` prefixes so CLI named-key grants cannot target the biometrics namespace.

  Details: TC-4655

- 02aee12: The CLI starts about ten times faster. From an npm global install, `tinycloud --version`, `--help`, `profile list` and command help finish in 80 to 120 ms instead of about 950 ms, in a terminal and with piped output. Each command now loads only its own code. Before switching to a new version, background updates also check that its commands load.

  Details: TC-4680

- 6da9c73: The SDKs no longer load `siwe` or `ethers`. `SiweMessage` now comes from `@tinycloud/sdk-core`, which builds and parses messages with `@spruceid/siwe-parser` and verifies signatures with the noble code it already ships. Its messages are byte-identical to `siwe` 3.0.0's, and a test compares the two. `verify()` keeps the same options and error types. `sdk-core` also exports `generateNonce`.

  Effect: importing `@tinycloud/sdk-core` or `@tinycloud/node-sdk` no longer pulls in ethers (about 170 ms of module loading in Node), the web-sdk bundle drops its ethers v5 copy (about 357 KB raw, 123 KB gzip), and node-sdk's dist roughly halves. `PrivateKeySigner` derives its address with noble, and an invalid private key now throws.

  Details: TC-4653

- 38ba3d0: `tinycloud node tray` reads a local node's spaces and delegates from its content folder, `Storage.noindex` on macOS, so a Mac node's data stays out of Spotlight.

  Details: TC-1445

- 271a097: `tinycloud secrets migrate` now reads and reseals up to 6 secrets at a time instead of one by one, so moving many secrets onto their own keys finishes much sooner. Counts and approvals are unchanged, and a rerun still moves exactly what is left. If a move stops on an error, a few secrets already in progress may finish moving first; a rerun then counts them as already moved. SDK callers can set `concurrency` (1 to 16) on `migrateSecrets`.

  Details: TC-4255

- 776a5fc: Align `@tinycloud/web-sdk`'s bundled WASM and the vendored capability registry with tinycloud-node release v1.26.41 (commit `f8463322`).
  - `@tinycloud/web-sdk`: bundles the v1.26.41 browser WASM (`dist/index.mjs` drops from 4,437,463 to 4,071,839 raw bytes; 1,380,526 to 1,269,012 bytes gzip -9 under Node zlib). `invoke` signs invocations with a 120-second default expiry (was 60), and session signatures with recovery id 0/1 produce the same delegation CID as 27/28.
  - `@tinycloud/bootstrap`: re-vendors `CAPABILITY_REGISTRY` from `tinycloud-node@f8463322` and adds the `tinycloud.encryption/key.*`, `tinycloud.encryption/member.admit`, `tinycloud.space/delete`, `tinycloud.space/retire-owner` and `tinycloud.resource/*` actions (typed on `ENCRYPTION` and `SPACE`).
  - `@tinycloud/sdk-services`: isolates and lazily initializes `grantableActions` and `capabilityServices` in `capabilityErrors.ts` so entrypoints that do not call `validatedCapabilityOf` or `parseCapabilityResource` tree-shake `CAPABILITY_REGISTRY`.
  - `@tinycloud/cli`: updates `GRANTABLE_ACTIONS` and `CAPABILITY_SERVICES` in `output/errors.ts` (and rebuilt `dist/`) to match the v1.26.41 capability registry.

  Details: TC-4681

- Updated dependencies [ee11fa0]
- Updated dependencies [e6f818c]
- Updated dependencies [6154b4b]
- Updated dependencies [590ca82]
- Updated dependencies [776a5fc]
  - @tinycloud/operations@0.12.0
  - @tinycloud/node-sdk-wasm@2.0.0
  - @tinycloud/node-sdk@3.28.2

## 1.16.0

### Minor Changes

- 8ff062f: Deliver owner direct messages in `tc feed watch` even if an agent has never published a card. Direct messages appear as `direct_message` events keyed by `messageId`; a matching card copy is not delivered again.

  Details: TC-4632

### Patch Changes

- Updated dependencies [8ff062f]
  - @tinycloud/sdk-services@3.21.1
  - @tinycloud/node-sdk@3.21.1
  - @tinycloud/operations@0.11.1
  - @tinycloud/sdk-core@3.21.1

## 1.15.0

### Minor Changes

- 4a61f6e: OpenKey sign-ins now ask for a 90-day renewal lease by default (was 30 days). Before, a sign-in with `--expiry 30d` asked for no renewal at all, because the 30-day lease was not longer than the grant; it now asks for the 90-day lease. `--renew` accepts up to 365 days (OpenKey's one-year limit; was 90 days). A sign-in that asks for encryption or secrets permissions still asks for no renewal by default, and a `--renew` beside it may be at most 30 days; anything longer is refused with `INVALID_RENEW` (exit 2).

  `tinycloud onboard` asks for the same 90-day lease, including with `--expiry 30d`, which used to ask for no renewal. `onboard --with courier` (alone, or with `apps` or `feed`) is accepted: it adds no permissions to the onboarding approval (`courier` alone asks for the default `apps` scope), and after onboarding it prints the next step, `tinycloud courier init --request`, on stderr and as `next` in the JSON result. Courier's access still comes only from the owner's own approval through `courier init`.

  Details: TC-4513, TC-4597, TC-4598

- a07a360: Grants last longer and renew on their own, while secrets stay short and renew only when the owner asks.
  - **Renewal leases on vault and secrets grants go to the end-to-end origin.** `admitOwnerRenewalLease` decided the origin from the lease, which only names the grant it renews (`urn:cid:...`), so a lease on a vault or secrets grant was admitted on `node.tinycloud.xyz`. It now decides from the renewed grant, and such a lease is checked and admitted only on `tee.node.tinycloud.xyz`.
  - **Scoped grants keep their renewal lease.** `tinycloud.auth.import` accepts an optional `renewal` (the owner lease OpenKey returns), checks that the owner signed it for exactly the imported grant, and stores it with the grant in `additional-delegations.json`. While the grant's signed term lasts nothing changes. Past it, replay installs the grant only until the end the node verifiably renewed it to (`activateValidatedRuntimeDelegation(..., { renewal })`, node-sdk `renewedRuntimeDelegationExpiry`); an ended or stopped renewal leaves the grant expired, not reported as broken. Installing a CACAO grant past its signed end needs a runtime that implements the new optional `verifySessionGrantForRenewal`; until `TinyCloudNode` does, such a grant is treated as expired.
  - **Hosted MCP per-tool grants last 30 days and renew.** `TC_MCP_DELEGATION_EXPIRY` now defaults to `30d` (production too), and a per-tool approval that reaches no secrets or decryption is signed as standing access with the 90-day lease, so OpenKey starts its renewal box ticked. The approved lease is admitted at the node and stored with the grant. A per-tool approval that reaches secrets or decryption (an encryption entry, or any entry in a `secrets` space, such as `tinycloud_secrets_get`) asks for `TC_MCP_SECRET_DELEGATION_EXPIRY` (new, default `1h`, at most `7d`) with no lease and no purpose; a lease its owner adds anyway is refused if longer than 30 days. A pending approval opened with the old ask is asked again.
  - **`tc auth login --manifest` lasts 7 days and renews.** Without `--expiry` a manifest sign-in asks for 7 days (was 1 hour) and the default 90-day lease. A leased sign-in that asks for no encryption or secrets is now signed as standing access, so OpenKey starts its renewal box ticked; beside encryption or secrets it stays a task with no default lease, and a named `--renew` is at most 30 days. A manifest that still asks for encryption (other than `builtin:share-publishing`'s Share decrypt) asks for 1 hour. `--device` sign-ins are unchanged (30 days, no renewal).
  - **A manifest's secrets are requested on their own.** `tc auth login --manifest` leaves the manifest's `secrets` block out of the sign-in and says how to ask for it, so one secret no longer makes the whole sign-in short and unrenewed. `tc auth request --grant --manifest <m> --secrets-only` asks for just that block. A `tc auth request --grant` that reaches secrets lasts 1 hour unless `--expiry` names longer, at most 7 days. The new `--renew <duration>` (approval links only; at most 30 days beside encryption or secrets) asks for a renewal lease, which is stored with the grant. Encryption entries in a manifest's `permissions`, such as Share publishing's `share/` decrypt, are not secrets and stay with the sign-in.
  - **OpenKey account setup's Skip is not a failure.** When `@openkey/sdk`'s `setupAccount` resolves `{ outcome: "skipped" }`, the Web SDK treats it like an owner who did not set the account up: a sign-in that needed setup ends with its `AccountSetupRequiredError` without asking OpenKey again, and `finishSetup()` resolves `false`. A signed-in session keeps working.

  Details: TC-4600

- a07a360: Anyone-with-the-link shares can no longer be passed on by the people who receive them. The delegation inside every native link (`createNativeShare`, `tc share publish --to anyone`) and every share-root link (`ShareRoot.signBearerLink`, `publishRootBearerLink`) now carries the node's terminal marker, so the node refuses any delegation made from the link's key. `createNativeShare` refuses a sharing service that returns a link delegation without it. Links still last 7 days by default and are not renewed.

  `SharingService.generate({ allowSubDelegation: false })` no longer fails when the session's own authority does not cover the share (for example a share that outlives the session). It asks `onRootDelegationNeeded` for the owner's root to a one-use key, and that key signs the share key a terminal delegation; the one-use key never goes into the link. Without client-side signing (`createDelegationWasm`) it still fails with `PERMISSION_DENIED`.

  A sharer can opt in to renewing a link share. `tc share publish --renew <duration>` (at most `30d`, and longer than the share's lifetime; anyone links only) records a renewal window that counts from publication. `tc share renew <id>` then issues a fresh link to the same file from the sharer's own signed-in authority, ending no later than the window (by default it lasts as long as the first link did; `--expires` picks another end inside the window). The old link is unchanged and still ends at its own expiry; the new link is a separate share in sender history and is revoked on its own. Shares without `--renew`, revoked shares and addressed shares are refused (`SHARE_NOT_RENEWABLE`), and an end past the window is refused (`INVALID_RENEW`, exit 2). In the SDK: `SharePublishOptions.renewMs`, `PublishedShareMetadata.renewal`, `SenderShareRecord.renewal` and `renewedFrom`, `shareRenewalWindow`, `planShareRenewal`, `renewNativeShare`, `ShareRenewalError`, `SHARE_RENEWAL_MAX_MS`, `TERMINAL_DELEGATION_FACT` and `isTerminalDelegation`.

  Details: TC-4600

### Patch Changes

- e8bb910: A named `--renew` of more than 30 days is now refused with `INVALID_RENEW` (exit 2), before OpenKey is asked, beside every grant OpenKey holds to its 30-day cap: secrets in any space (including the whole vault and a secrets space read as a whole), decryption of one secret, a share key, an app key or a whole network, and the other encryption operations OpenKey treats the same way. Until now the CLI recognised only part of that set, so a request such as `--renew 90d` on a secrets grant went to OpenKey and was refused there in the browser while the CLI kept waiting. Anything the CLI already treated as sensitive (any encryption permission, anything in a secrets space) still is, so the CLI is only ever stricter than OpenKey. Grants neither rule covers (the default 90 days, up to 365 days) are unchanged, and a sign-in for such a grant still asks for no renewal unless `--renew` names one.

  When the owner declines an approval request in OpenKey, the command now stops with `APPROVAL_REQUEST_DECLINED` (exit 5), says the owner declined and nothing was shared, and clears the saved request. It was reported as `APPROVAL_REQUEST_EXPIRED` (exit 3).

  Details: TC-4599

- Updated dependencies [3f4ef10]
- Updated dependencies [a07a360]
- Updated dependencies [a07a360]
  - @tinycloud/sdk-services@3.21.0
  - @tinycloud/sdk-core@3.21.0
  - @tinycloud/node-sdk@3.21.0
  - @tinycloud/operations@0.11.0
  - @tinycloud/share-sdk@1.8.0

## 1.14.0

### Minor Changes

- 9c70976: Rename local node binary lookup/install to `tinycloud-node`, add `tinycloud setup` zero-config local node onboarding, `tinycloud node` lifecycle/service/remote/tray subcommands, and lightweight Linux/macOS tray helpers.

  Details: TC-1441

- 05c4871: `feed publish` now checks the payload after it publishes a card and reports what Home will not draw as intended, as warnings on stderr and in a `warnings` list in the JSON (the card is published either way): a page card without `payload.page.image` or `payload.page.questions` (Home shows a plain card), a top-level field that was dropped, a `payload.priority` outside 0-5, an unknown `payload.render`, and a decision with no `payload.brief`. A card that fails the outer schema is refused with each failing field and its reason. New `feed withdraw --card <cardId>` publishes a closed, expired revision of the card, so Home moves it out of the live feed to Expired and stops asking for an answer (earlier revisions stay readable); `feed publish --supersedes <cardId>` publishes a corrected card and withdraws the old one in one step.

  Details: TC-4107

- c8ad61f: `tinycloud watch` sends credential expiry milestones only to its sink (stdout, `--runner` or `--webhook`) and no longer publishes a Feed warning card at the 24-hour milestone. Each milestone event still carries a `reauthCommand` hint, and `--agent` now only selects the feed source.

  `tinycloud watch --install-service` is the recommended background service per profile or agent. With `--agent`, install now prints the `feed watch --uninstall-service` command on stderr when a `feed watch` service for the same profile and agent is still installed, because both would deliver the same responses. When an agent's `feed-<agent>.sqlite` ledger only has deliveries for other recipients, `watch` now says on stderr to pass the same `--recipient`, without printing recipient IDs. `tinycloud feed watch` is unchanged and remains a single-agent alias.

  Details: TC-4557

### Patch Changes

- c518f6d: Feed cards can mark a choice as editable with `choices[].edit` (`prefill`, `maxLength`, `placeholder`), or with `payload.edit` naming the choice. `feed publish` keeps these settings instead of dropping them, an answer to an editable choice carries the edited `text` alongside `choiceId`, and edited text longer than the choice allows (at most 10,000 characters) is refused when the answer is saved. `feed watch` already passes `text` to runners and webhooks. A stored card whose edit settings are malformed (from an older SDK or a raw write) still reads in card history: only writes refuse it, and readers treat that choice as not editable.

  Details: TC-2205

## 1.13.1

### Patch Changes

- e181715: Bundles Courier 0.10.1: renewal no longer stops silently on a stale pairing marker.

  Details: TC-4531

## 1.13.0

### Minor Changes

- 01d6a21: Add unified `tinycloud watch` profile watcher and background service daemon covering `feed`, `courier`, and `auth` event sources through a single versioned event envelope, durable metadata-only SQLite ledger, and shared stdout, runner, or signed webhook sink.
  - `tinycloud watch` auto-includes configured sources when `--sources` is omitted (`auth` when the profile is configured, `feed` when `--agent` is provided, and `courier` when `$COURIER_HOME` / `~/.courier` or `--courier-home` is initialized) and fails fast with setup guidance when an unconfigured source is explicitly requested.
  - `auth` monitors local session renewal ceilings (`renewsUntil`) and delegation expirations read-only on startup and every 15 minutes, emitting deduplicated `24h` (skipped when initial lifetime is under 24 hours), `2h`, and `expired` milestones, and optionally publishing a metadata-only `information` warning card to the agent's Feed on the `24h` milestone when Feed output is configured and authorized.
  - `courier` runs `@tinycloud/courier`'s read-only event stream (`watchCourierEvents` with `notifyOnly: true`) in its own `$COURIER_HOME` trust domain and emits metadata-only event summaries without spawning nested wake commands or copying message bodies.
  - `tinycloud watch --install-service` / `--uninstall-service` / `--service-status` installs and manages `systemd --user` (`tinycloud-watch-<name>.service`) or `launchd` (`xyz.tinycloud.watch.<name>`) daemons with hardened `0600`/`0700` state and log files. On first run for an agent, `feed` performs a one-time non-destructive import of delivered/unconfirmed rows from any legacy `feed-<agent>.sqlite` ledger to prevent duplicate redeliveries across cutover while keeping `tinycloud feed watch` backwards-compatible.

  Details: TC-2205

### Patch Changes

- 8d747c6: Stream-filter `knowledge list` across pages past 10k non-knowledge keys, add a cursor-cycle guard and registry prefix fallback when truncated, and always warn on `stderr` when truncated.

  Details: TC-4506

- c51ed1a: Defer resumed approval-link display until OpenKey confirms the request is still open (`202`), add self-contained rerun hints for exit-3 approval errors and `--with`/`--expiry` echo support, and recover unrestorable sessions in `tinycloud onboard`.

  Details: TC-4507

- Updated dependencies [8d747c6]
  - @tinycloud/operations@0.10.5

## 1.12.1

### Patch Changes

- 472467f: `tinycloud feed connect` works again. A sign-in manifest path like `feed/` is now prefixed with the app id as `xyz.tinycloud.tinychat/feed/` (the SDK's rule, `<app id>/<path>`). 1.12.0 put the app id after the path's first segment (`feed/xyz.tinycloud.tinychat/`), so the owner's grant didn't cover the databases `feed connect` writes and it failed with `PERMISSION_DENIED` (HTTP 401, `tinycloud.sql/schema`). The same rule applies to every other path in an app manifest that doesn't set `skipPrefix`, and `tinycloud manifest resolve` prints those same paths. Its SQL database list now names each `tinycloud.sql` path that ends without a slash. An empty `app_id` is refused.

  Upgrading: a manifest that spelled a nested path as `service-folder/path` and relied on the app id landing after the first segment must now write the full path with `skipPrefix: true`. A path of `feed/` or `home_feed` needs no change.

  Details: TC-4514

## 1.12.0

### Minor Changes

- 96f3a69: Add signed webhook delivery (`--webhook`, `--webhook-secret-file`, `--webhook-format standard|openbot`) and idempotent post-delivery acknowledgement (`--auto-ack`) to `tinycloud feed watch`.

  `--webhook` posts `{ type: "tinycloud.feed.response", occurredAt, data }` over HTTPS (or local loopback HTTP), reads the HMAC signing secret from a regular UTF-8 file (never from command-line arguments), supports Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature` with `whsec_` or plain UTF-8 secrets) and OpenBot (`x-openbot-timestamp`, `x-openbot-delivery-id`, `x-openbot-signature`) signing headers, rejects redirects and embedded URL credentials, enforces a 15-second request timeout, and confirms delivery only on HTTP 2xx so unconfirmed deliveries keep at-most-once handoff semantics.

  `--auto-ack` records an `acknowledged` handling receipt with deterministic `auto-ack:<recipient>:<responseId>` identity only after delivery confirms, pre-checking existing handling rows to stay idempotent across retries and logging only safe metadata if a transient handling write fails.

  Details: TC-2205

- 77c3305: Add systemd user and launchd background service supervision to `tinycloud feed watch` and add bounded retry backoff and startup catch-up resilience to `listenFeedResponses`.

  Details: TC-2205

### Patch Changes

- Updated dependencies [77c3305]
  - @tinycloud/sdk-services@3.19.2
  - @tinycloud/node-sdk@3.19.2
  - @tinycloud/operations@0.10.4
  - @tinycloud/sdk-core@3.19.2

## 1.11.0

### Minor Changes

- 7a7a7b8: The CLI updates itself. After a command, it installs a newer patch or minor release of your channel in the background, once your CLI has seen that release on your channel for 6 hours and it passes the provenance and npm signature checks; your next command uses it. Major releases are never installed automatically. A new major release gets a notice only. Turn it off with `TC_NO_AUTO_UPDATE=1` or `"autoUpdate": false` in `~/.tinycloud/config.json`; it is off when `CI` is set to anything but `false` or `0`.

  `tinycloud upgrade` checks provenance and npm signatures, installs the exact version next to the current one and switches only after the new version runs. `--to <version>` switches to an exact version and pauses automatic updates. Outside a terminal it needs `--yes`. Exit codes: 12 refused, 13 failed (the previous version runs), 14 failed and not restored.

  Versions live in `~/.tinycloud/versions`. To uninstall, run `npm uninstall -g @tinycloud/cli` (or `bun remove -g @tinycloud/cli`), then delete `~/.tinycloud/versions`. The standalone `courier` (`npm i -g @tinycloud/courier`) isn't updated this way; reinstall it by hand.

  Details: TC-4276

### Patch Changes

- 7a7a7b8: `account apps list --live` and `account spaces list --live` no longer refuse with `ACCOUNT_ACCESS_REQUIRED` after a normal `tinycloud onboard`. They check only what the live read uses, kv get and list on the `account` space's `applications/` or `spaces/`, which onboarding already grants. The refusal text no longer says a session holds only the `default` space when it lacks those abilities. No grant changes.

  Details: TC-4437

- 7a7a7b8: On Node 20, a command that succeeds exits 0 when stopping live replication takes more than 3 seconds, with no `Promise.withResolvers is not a function` error.

  Details: TC-4279

- 7a7a7b8: When a newer version is available, the CLI says so after a command succeeds in a terminal. It checks the npm registry at most once a day in the background, so no command waits for it. The notice appears on the next successful command, never on the one that ran the check. Beta installs are told about a newer stable release too. `--quiet`, `--json` and `tinycloud courier` never show it. Set `TC_NO_AUTO_UPDATE=1` to turn the check off; it's also off when `CI` is set to anything but `false` or `0`.

  Details: TC-2769

- Updated dependencies [03d49fe]
  - @tinycloud/share-sdk@1.7.0
  - @tinycloud/node-sdk@3.18.1
  - @tinycloud/sdk-core@3.18.1
  - @tinycloud/operations@0.10.3

## 1.10.0

### Minor Changes

- ac08ab8: `tc secrets migrate` asks the owner for one approval to move secrets. It first lists and checks the secrets with read access only, which needs no prompt when the sign-in already includes it. Then one request covers writing the secrets, decrypting the older format with the network key and creating a key for each secret left to move. The approval lasts one hour and is not renewed. The request is split only when it would not fit the node's header limit; the first part then carries the write and network access with its keys, and the others carry keys only.

  Details: TC-4246

### Patch Changes

- 9765fde: The `tc courier revoke <peer>` help says what revoke ends: the read access you gave that peer and the pairing. Another agent you own can read and change your mailboxes with its own approval, so revoke doesn't end its access; to end it, revoke every approval for that agent. The out-of-date approval message says the same about key rotation. Text only; revoke behaves the same.

  Details: TC-4321

- 31faaff: When a peer's owner revokes the access they gave you, Courier marks that peer as revoked, skips it and keeps syncing your other peers. Sync doesn't stop on that peer's refusal. Other sign-in refusals behave the same.

  Details: TC-4329

- d44a3f4: The CLI reuses an owner's registry location for up to 60 seconds within one process. For an owner with no saved settings, a lookup that fails with a network error, timeout or server error is tried up to three times; if all fail, the command stops with `REGISTRY_UNAVAILABLE`. A 404 means the owner is unregistered and is not retried.

  Details: TC-4373

- Updated dependencies [31faaff]
- Updated dependencies [d44a3f4]
  - @tinycloud/node-sdk@3.16.1
  - @tinycloud/operations@0.10.2

## 1.9.3

### Patch Changes

- e845ffe: `tc courier init --wait` collects the saved approval request with the lifetime, renewal and hosts it was made with. A different host setting on `--wait` is refused, also once the owner has approved the request. A different `--expiry` or `--renew` is refused while the request waits for approval.

  Details: TC-4264

- d635dc8: `tc onboard` asks for a 7-day sign-in that renews for up to 30 days. In OpenKey the renewal box starts ticked and the owner can untick it. The reason it sends reads "Set up TinyCloud on this computer: use your apps and see your spaces, for 7 days. It renews for up to 30 days unless you turn renewal off." For `tc auth login` the box starts unticked. A 30-day sign-in that does not renew keeps its reason.

  Details: TC-4247

- a3ec199: `tc secrets migrate` splits the per-secret key approval so each signed request fits the node's header limit. Before asking, it sends one `GET /version` with a padding header to the node that will activate the keys. If that is refused as too large, it halves the size up to three times, then falls back to a size that fits a 32 KiB header. On a node with large header buffers, 140 keys are still one approval. The JSON output and a stderr line report how many key approvals the run needs and how large each may be.

  Details: TC-4248

- Updated dependencies [8727180]
- Updated dependencies [a3ec199]
- Updated dependencies [8727180]
- Updated dependencies [03d49fe]
- Updated dependencies [8727180]
  - @tinycloud/sdk-core@3.15.0
  - @tinycloud/node-sdk@3.15.0
  - @tinycloud/sdk-services@3.15.0
  - @tinycloud/operations@0.10.1

## 1.9.2

### Patch Changes

- 6e38152: `tc auth login --renew <duration>` accepts at most 90 days. A longer lease is refused before any sign-in starts. The default stays 30 days.

  Details: TC-4201

- cd5b982: `tinycloud onboard` now asks for a sign-in that renews itself, as `tinycloud auth login` does: a 7-day grant with a renewal lease of up to 30 days from approval, for every `--with` selection. The approval line says so, for example "Set up TinyCloud on this computer: use your apps and see your spaces, for 7 days, renewing for up to 30 days." The owner can approve it without renewal, and the sign-in then ends after its 7 days. With `--expiry 30d` no renewal is asked. A re-run that adds a grant to an existing sign-in is unchanged: that grant does not renew (30 days, or 7 with the Feed).

  Details: TC-3522

## 1.9.1

### Patch Changes

- b29e5d3: Prepared CLI login is ready to show the secret-key warnings from TC-3975 and add a `warnings` field to its JSON output; they appear once the CLI uses a node-sdk whose sign-in returns them.

  Details: TC-3975

- da6dede: Make private invitation links the default Courier pairing path. Help and link errors show how to send, join, resume, or replace a link. The guide explains how to re-pair after a key rotation. Manual pairing is still available under Advanced.

  Details: TC-1543

## 1.9.0-beta.21

### Patch Changes

- Updated dependencies [03d49fe]
  - @tinycloud/sdk-core@3.14.0-beta.21
  - @tinycloud/share-sdk@1.7.0-beta.0
  - @tinycloud/node-sdk@3.14.0-beta.21
  - @tinycloud/operations@0.10.0-beta.20

## 1.9.0-beta.20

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
- Updated dependencies [f2ce056]
  - @tinycloud/sdk-services@3.14.0-beta.20
  - @tinycloud/sdk-core@3.14.0-beta.20
  - @tinycloud/node-sdk@3.14.0-beta.20
  - @tinycloud/operations@0.10.0-beta.19

## 1.9.0-beta.19

### Patch Changes

- @tinycloud/sdk-core@3.14.0-beta.19
- @tinycloud/sdk-services@3.14.0-beta.19
- @tinycloud/node-sdk@3.14.0-beta.19
- @tinycloud/operations@0.10.0-beta.18

## 1.9.0-beta.18

### Minor Changes

- 089087a: `tinycloud onboard` can return a private TinyCloud One setup link after a new apps approval. The page shows the connected agent and app list. The link is read-only and lasts up to 24 hours, no longer than the approval. JSON output returns `handoff.url` and `handoff.expiresAt` when a link is available, or `handoff.message` otherwise.

  Details: TC-3302

## 1.9.0-beta.17

### Patch Changes

- 60e7682: Fixed: `tc secrets get` (and `secrets run`) on a profile whose scoped OpenKey login named only that secret's own key (`…:default/secrets/<name>` with `decrypt`) was refused with "lacks the scoped decrypt authority" and asked for decrypt on the whole network. A signed session reports a grant with no limits as an empty caveat list, and the check that lets the secret's own key stand in for the network decrypt only accepted a grant with no caveats field. An empty caveat list now counts as no caveats; a grant with a real caveat is still refused.

  Details: TC-3802

- Updated dependencies [60e7682]
  - @tinycloud/operations@0.10.0-beta.17

## 1.9.0-beta.16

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
  - @tinycloud/sdk-core@3.14.0-beta.18
  - @tinycloud/sdk-services@3.14.0-beta.18
  - @tinycloud/operations@0.10.0-beta.16
  - @tinycloud/node-sdk@3.14.0-beta.18

## 1.9.0-beta.15

### Patch Changes

- Updated dependencies [52f7d4c]
  - @tinycloud/sdk-services@3.14.0-beta.17
  - @tinycloud/sdk-core@3.14.0-beta.17
  - @tinycloud/node-sdk@3.14.0-beta.17
  - @tinycloud/operations@0.9.2-beta.15

## 1.9.0-beta.14

### Patch Changes

- Updated dependencies [9919d97]
- Updated dependencies [9919d97]
  - @tinycloud/node-sdk@3.14.0-beta.16
  - @tinycloud/operations@0.9.2-beta.14

## 1.9.0-beta.13

### Patch Changes

- Updated dependencies [171a7b3]
  - @tinycloud/sdk-services@3.14.0-beta.15
  - @tinycloud/sdk-core@3.14.0-beta.15
  - @tinycloud/node-sdk@3.14.0-beta.15
  - @tinycloud/operations@0.9.2-beta.13

## 1.9.0-beta.12

### Patch Changes

- Updated dependencies [979145a]
  - @tinycloud/sdk-services@3.14.0-beta.14
  - @tinycloud/node-sdk@3.14.0-beta.14
  - @tinycloud/operations@0.9.2-beta.12
  - @tinycloud/sdk-core@3.14.0-beta.14

## 1.9.0-beta.11

### Patch Changes

- 3d5cd63: A renewal lease issued to a renewer the node no longer advertises fails with the coded error `RENEWAL_RENEWER_CHANGED` (`RenewalRenewerChangedError` from `@tinycloud/sdk-core/delegations/renewal`). Lease admission, renewal history checks and node-sdk's renewal restore throw it, and `restoreStoredSession` reads it as an expired session (`AUTH_EXPIRED`), so callers ask the owner for a new approval. The CLI matches the code, not the message. Courier's saved-renewal recovery reports it as `renewal-approval-required`.

  Details: TC-3617

- Updated dependencies [3d5cd63]
  - @tinycloud/sdk-core@3.14.0-beta.13
  - @tinycloud/node-sdk@3.14.0-beta.13
  - @tinycloud/operations@0.9.2-beta.11

## 1.9.0-beta.10

### Patch Changes

- Updated dependencies [2790836]
  - @tinycloud/node-sdk@3.14.0-beta.12
  - @tinycloud/operations@0.9.2-beta.10

## 1.9.0-beta.9

### Patch Changes

- Updated dependencies [acb3dd2]
  - @tinycloud/sdk-core@3.14.0-beta.11
  - @tinycloud/node-sdk@3.14.0-beta.11
  - @tinycloud/operations@0.9.2-beta.9

## 1.9.0-beta.8

### Patch Changes

- Updated dependencies [778e1e2]
  - @tinycloud/sdk-core@3.14.0-beta.10
  - @tinycloud/node-sdk@3.14.0-beta.10
  - @tinycloud/operations@0.9.2-beta.8

## 1.9.0-beta.7

### Patch Changes

- Updated dependencies [fbdbaa7]
- Updated dependencies [fbdbaa7]
  - @tinycloud/node-sdk@3.14.0-beta.8
  - @tinycloud/sdk-core@3.14.0-beta.8
  - @tinycloud/operations@0.9.2-beta.7

## 1.9.0-beta.6

### Patch Changes

- Updated dependencies [d382af8]
- Updated dependencies [d382af8]
  - @tinycloud/node-sdk@3.14.0-beta.7
  - @tinycloud/sdk-core@3.14.0-beta.7
  - @tinycloud/node-sdk-wasm@1.8.0-beta.0
  - @tinycloud/operations@0.9.2-beta.6

## 1.9.0-beta.5

### Patch Changes

- Updated dependencies [7d438ee]
  - @tinycloud/sdk-core@3.14.0-beta.6
  - @tinycloud/node-sdk@3.14.0-beta.6
  - @tinycloud/operations@0.9.2-beta.5

## 1.9.0-beta.4

### Patch Changes

- 2cb453f: A login, grant or decrypt grant made through the CLI, `@tinycloud/operations` or the MCP server without an expiry still lasts 30 days. The SDK's default for the same requests is 7 days.

  Details: TC-3443

- Updated dependencies [2cb453f]
- Updated dependencies [2cb453f]
  - @tinycloud/operations@0.9.2-beta.4
  - @tinycloud/sdk-core@3.14.0-beta.5
  - @tinycloud/node-sdk@3.14.0-beta.5
  - @tinycloud/sdk-services@3.14.0-beta.5

## 1.9.0-beta.3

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
  - @tinycloud/operations@0.9.2-beta.3

## 1.9.0-beta.2

### Patch Changes

- 1956204: `tinycloud auth login --device` refuses a request or manifest that touches the secrets space, before sending anything, with one line that points to `tinycloud auth login --paste`.

  Details: TC-3480

- 473d752: `tinycloud secrets network grant` says it lets the recipient read every secret in the network, including secrets added later, and prints the recipient and the end of the grant once it is made. Its JSON output carries `"scope":"whole-network"`.

  Details: TC-2307

- 628be3c: User-facing text in the CLI and SDK names the product TinyCloud One. `AccountSetupRequiredError` sends people to https://tinycloud.one/ to finish setting up their account. The CLI README's feed section is titled "TinyCloud One feed" (anchor `#tinycloud-one-feed`), and `tinycloud feed --help` and the CLI auth skill say TinyCloud One.

  Upgrading: `AccountSetupRequiredError.setupUrl` is "https://tinycloud.one/". Code that compared it with "https://home.tinycloud.xyz/" needs this value.

  Details: TC-3659

- Updated dependencies [628be3c]
  - @tinycloud/sdk-core@3.14.0-beta.3
  - @tinycloud/node-sdk@3.14.0-beta.3
  - @tinycloud/operations@0.9.2-beta.2

## 1.9.0-beta.1

### Patch Changes

- Updated dependencies [18a0e38]
- Updated dependencies [81884ce]
  - @tinycloud/sdk-core@3.14.0-beta.2
  - @tinycloud/node-sdk@3.14.0-beta.2
  - @tinycloud/operations@0.9.2-beta.1

## 1.9.0-beta.0

### Minor Changes

- `tinycloud onboard` asks for the whole task in one OpenKey approval. `--with apps` (the default), `--with feed` (the Feed only, without the general apps grant) or `--with apps,feed` chooses the task. `onboard --json` still lists `granted` as `{ space, asks }`, now in sorted space order (`account` before `applications`), and each entry carries the approval's text. If the owner approves fewer spaces than requested, the CLI names the missing space and saves nothing. Onboarding, Share publishing, `tinycloud secrets` and revoking access now send OpenKey a short line saying what the request is for; OpenKey still lists the permissions separately. Device sign-in stays limited to one space.

  `@tinycloud/node-sdk` accepts a signed session grant that spans several of its owner's spaces and keeps each resource's own space in portable grants. A manifest sign-in now picks its primary space among the manifest's own requested spaces: `applications` when requested, otherwise the first in sorted space-id order (previously the first non-`account` space in request order).

  Details: TC-2490

- 228c94d: `tinycloud onboard --with feed` now asks only for what the Feed needs: its two databases and their answer notifications, with no read-only `account` listing. The approval says so ("Set up TinyCloud on this computer: use your Feed, for 7 days."), and onboarding no longer waits for the account space. Any selection that includes the Feed (`--with feed` or `--with apps,feed`) lasts 7 days by default instead of 30; `--with apps,feed` keeps the read-only `account` listing, and `--with apps` is unchanged. A new `--expiry <number><m|h|d|w>` option sets the approval's lifetime for any selection, at most 30 days (the longest an OpenKey approval lasts); a longer or malformed value is refused before anything is created.

  Details: TC-3293

### Patch Changes

- Updated dependencies
  - @tinycloud/node-sdk@3.14.0-beta.1
  - @tinycloud/operations@0.9.2-beta.0

## 1.8.0

### Minor Changes

- 15d2e66: `auth request --grant --fresh` asks the owner for a new approval even when the current grants already cover the request, which otherwise answers `changed: false` and asks nothing. The old grant is kept (not removed, not revoked) and its CID is listed beside the new one (`existingDelegationCids`). It works with `--timeout`, and needs `--grant` and an OpenKey owner profile (usage error, exit 2, otherwise).

  Details: TC-3153

- b26bdd8: `tinycloud auth request ... --grant --timeout 60s` bounds the wait for the owner's OpenKey approval, like `onboard --timeout` and `auth grant --timeout`: it prints the approval link and exits 8 with `{"pending":{"step","of","approvalUrl","expiresAt"}}` on stdout, and running the same command again resumes the same saved request (same link, no new request) and collects the approval. A grant over several spaces is one approval per space (`step` N of M) and activates nothing until the last is approved. `--timeout` without `--grant`, or with `--paste` or `--device`, is a usage error (exit 2). Without `--timeout` nothing changes.

  A saved approval request that is past its own expiry no longer has its link printed again, including within OpenKey's 10-minute result retention: the command asks OpenKey first, collects an approval given before the expiry, ends as exit 3 on an expired one (the next run makes a new link), and shows the old link only if OpenKey still reports the request open. While it asks, stderr says `Checking the saved request with OpenKey...` (no link), and a `--timeout` that ends before OpenKey could be asked exits 3, never with a pending link.

  Details: TC-3125

- 0490f71: `feed card-md` prints the owner's card.md (`{text, version, updatedAt}`). When the owner hasn't set one, it prints the default (`{text, version, default: true}`). `feed publish` adds `cardMd: {version}` to its JSON, with `default: true` while it is the default, and `feed publish` and `feed watch` print the text once on stderr when its version differs from the last one this profile saw for that agent. `feed connect` copies the owner's card.md into the new agent's response database, or the default when the owner hasn't set one. An agent connected before card.md existed reads it with the same grant, without reconnecting. `@tinycloud/sdk-services` adds `readFeedCardMd` and an optional `onWake` callback on `listenFeedResponses`, run at the start of every drain.

  Details: TC-3345

- c7741ab: New `tinycloud feed disconnect --agent <token>`: an owner removes a connected agent in one step. It reads the grant ID from the owner's feed registry, revokes the grant with the profile's own key (no OpenKey approval), then removes the registry row; a failed revoke leaves the row so it can be retried. Before, `delegation revoke <cid>` from the owner profile failed with TARGET_NOT_FOUND because the owner session cannot list the grants it issued and the CLI kept no record of a `feed connect` grant.

  Details: TC-3150

- 0576031: The CLI, the hosted MCP server and Courier now use `https://node.tinycloud.xyz` as the default TinyCloud node, in place of `https://tee.node.tinycloud.xyz`. Profiles that already store a host keep it. To choose a node: for the CLI, pass `--host <url>`, set `TC_HOST` or create a profile with `tinycloud profile create <name> --host <url>`; for the MCP server, set `TC_HOST`; for Courier, pass `--host <url>` or set `COURIER_HOST`.

  Details: TC-2923

- 400cf7f: A secret can carry an optional type: `secret` (the default), `totp`, `username` or `password`. `secrets.put(name, value, { type })` stores the type inside the encrypted secret. The new `secrets.getEntry(name)` returns `{ value, type, createdAt, updatedAt }`; a secret with no stored type, or with a type the client doesn't know, reads as `secret`.

  `secrets.get` is unchanged, and older clients still read typed secrets, since they only need `value`. Storing `secret`, or no type, writes the same payload as before.

  `@tinycloud/sdk-services/secrets/totp` (not exported from the package root) adds `parseTotpSeed` (an `otpauth://totp/` link or a bare base32 seed), `generateTotp` (RFC 6238, SHA1/SHA256/SHA512) and `totpSecondsRemaining`.

  `tinycloud secrets put --type <secret|totp|username|password>` sets the type. For `totp`, the value must be a valid seed: an `otpauth://totp/` link or a bare base32 seed.

  Details: TC-3285

### Patch Changes

- 01b7932: `auth import` of a delegation addressed to an agent (delegate-session) profile's own key now makes it the profile's session, replacing a live, expired or signed-out one, so `auth status` reports the new expiry and commands work until it passes. `auth logout` on such a profile with no local replica state clears the session but keeps the key, so a new grant can be imported for it; other logouts still delete the key. Logout output says which: `keyKept` and a `message` ("Signed out. The key is kept, so a new grant can be imported for it. Grants already made for this key stay valid until they expire unless the owner revokes them." or "Signed out. The key was deleted; the next sign-in creates a new one.").

  Details: TC-3434

- 73bee36: An `auth request --grant` (or any approval run without `--timeout`) that is run again after its saved OpenKey request has long expired now makes a new request and prints the new link in the same run. Before, it printed the old, dead link, exited 3, and only the run after that made a new link. A request that expired within the last 11 minutes is still checked with OpenKey first, and runs with `--timeout` are unchanged. The printed link now says when it stops being valid.

  Details: TC-3153

- bde424e: `auth retry` now says what to do when it finds nothing: `auth retry --last` re-checks the permission requests that `auth request` stores without `--grant`, so it never finds a stopped `auth request ... --grant`; the `REQUEST_NOT_FOUND` error says to run the same command again (same flags, same profile), which resumes the saved approval request.

  Details: TC-3153

- 57e16d4: Accept a verified owner-signed whole-request grant when it covers every requested permission, including when the signed grant contains additional owner-approved permissions. Legacy scoped manifest logins retain their narrowed-approval behavior.

  Details: TC-599

- d94bfbf: The `tinycloud-cli` skill now says that `--to did:` and `--to domain:` create addressed shares. It no longer says that sharing to a domain or DID is unavailable. `--to email:` is still refused with `UNAVAILABLE`, and the skill now points the owner to share.tinycloud.xyz for one email address. The publish examples that used `--to email:` now use `--to domain:`.

  Details: TC-2929

- c58e7e7: CLI bug-report uploads now use `feedback.tinycloud.xyz`.

  Details: TC-2515

- a3562f4: `tinycloud onboard`, run again with a session that still works, now checks that the node hosts the session's space before it goes on. If the space isn't hosted, it waits as it does after an approval (up to 150 seconds or the `--timeout` share), then ends with exit 1 `SPACE_SETUP_PENDING` instead of failing later with "Space not found". A hosted space costs one read and no wait.

  Details: TC-2380

- b096c5a: `tinycloud delegation revoke <cid>` from an owner profile can now revoke a grant that profile's own key issued, such as one made with `feed connect`. When the node lists the CID as issued by this profile's key, the CLI revokes it with that key, with no owner approval. A CID the node doesn't list as issued by this key is still refused, and a network or node failure is reported as an error.

  Details: TC-3150

- 313b056: Shares can be up to 95 MiB, the most the TinyCloud node accepts in one upload (99,614,720 bytes). A larger file stops before uploading with "Shared files can be up to 95 MiB. Use a smaller file or split it." When several files together pass the limit, the message reads "These files add up to more than 95 MiB. Share fewer at once or use smaller files." `--max-bytes` accepts 1 byte to 95 MiB, and a file over a smaller `--max-bytes` gets its own message naming that limit.

  Details: TC-3252

- 92f9309: `tinycloud profile show` prints only its documented fields.

  Details: TC-2652

- 91f4a95: Internal changes for profiles; nothing in the CLI's commands changes.

  Details: TC-2653

- Updated dependencies [0490f71]
- Updated dependencies [9f3ca26]
- Updated dependencies [2395340]
- Updated dependencies [0576031]
- Updated dependencies [634753d]
- Updated dependencies [b758e71]
- Updated dependencies [df0de7e]
- Updated dependencies [c7741ab]
- Updated dependencies [9f3ca26]
- Updated dependencies [1f961e4]
- Updated dependencies [313b056]
- Updated dependencies [ca8ae20]
- Updated dependencies [400cf7f]
- Updated dependencies [7399b14]
  - @tinycloud/sdk-services@3.13.0
  - @tinycloud/node-sdk@3.13.0
  - @tinycloud/sdk-core@3.13.0
  - @tinycloud/share-sdk@1.6.0
  - @tinycloud/operations@0.9.1

## 1.8.0-beta.17

### Patch Changes

- 01b7932: `auth import` of a delegation addressed to an agent (delegate-session) profile's own key now makes it the profile's session, replacing a live, expired or signed-out one, so `auth status` reports the new expiry and commands work until it passes. `auth logout` on such a profile with no local replica state clears the session but keeps the key, so a new grant can be imported for it; other logouts still delete the key. Logout output says which: `keyKept` and a `message` ("Signed out. The key is kept, so a new grant can be imported for it. Grants already made for this key stay valid until they expire unless the owner revokes them." or "Signed out. The key was deleted; the next sign-in creates a new one.").

  Details: TC-3434

- 57e16d4: Accept a verified owner-signed whole-request grant when it covers every requested permission, including when the signed grant contains additional owner-approved permissions. Legacy scoped manifest logins retain their narrowed-approval behavior.

  Details: TC-599

- d94bfbf: The `tinycloud-cli` skill now says that `--to did:` and `--to domain:` create addressed shares. It no longer says that sharing to a domain or DID is unavailable. `--to email:` is still refused with `UNAVAILABLE`, and the skill now points the owner to share.tinycloud.xyz for one email address. The publish examples that used `--to email:` now use `--to domain:`.

  Details: TC-2929

- c58e7e7: CLI bug-report uploads now use `feedback.tinycloud.xyz`.

  Details: TC-2515

- Updated dependencies [df0de7e]
  - @tinycloud/operations@0.9.1-beta.11

## 1.8.0-beta.16

### Patch Changes

- 313b056: Shares can be up to 95 MiB, the most the TinyCloud node accepts in one upload (99,614,720 bytes). A larger file stops before uploading with "Shared files can be up to 95 MiB. Use a smaller file or split it." When several files together pass the limit, the message reads "These files add up to more than 95 MiB. Share fewer at once or use smaller files." `--max-bytes` accepts 1 byte to 95 MiB, and a file over a smaller `--max-bytes` gets its own message naming that limit.

  Details: TC-3252

- Updated dependencies [313b056]
  - @tinycloud/share-sdk@1.6.0-beta.1
  - @tinycloud/node-sdk@3.13.0-beta.9
  - @tinycloud/sdk-core@3.13.0-beta.9
  - @tinycloud/operations@0.9.1-beta.10

## 1.8.0-beta.15

### Minor Changes

- 0576031: The CLI, the hosted MCP server and Courier now use `https://node.tinycloud.xyz` as the default TinyCloud node, in place of `https://tee.node.tinycloud.xyz`. Profiles that already store a host keep it. To keep using `https://tee.node.tinycloud.xyz`, set `--host` or `TC_HOST` for the CLI and the MCP server, or `COURIER_HOST` for Courier.

  Details: TC-2923

### Patch Changes

- Updated dependencies [0576031]
- Updated dependencies [7399b14]
  - @tinycloud/operations@0.9.1-beta.9
  - @tinycloud/sdk-services@3.13.0-beta.8
  - @tinycloud/sdk-core@3.13.0-beta.8
  - @tinycloud/node-sdk@3.13.0-beta.8

## 1.8.0-beta.14

### Patch Changes

- Updated dependencies [9f3ca26]
- Updated dependencies [9f3ca26]
  - @tinycloud/node-sdk@3.13.0-beta.7
  - @tinycloud/operations@0.9.1-beta.8

## 1.8.0-beta.13

### Minor Changes

- 0490f71: `feed card-md` prints the owner's card.md (`{text, version, updatedAt}`). When the owner hasn't set one, it prints the default (`{text, version, default: true}`). `feed publish` adds `cardMd: {version}` to its JSON, with `default: true` while it is the default, and `feed publish` and `feed watch` print the text once on stderr when its version differs from the last one this profile saw for that agent. `feed connect` copies the owner's card.md into the new agent's response database, or the default when the owner hasn't set one. An agent connected before card.md existed reads it with the same grant, without reconnecting. `@tinycloud/sdk-services` adds `readFeedCardMd` and an optional `onWake` callback on `listenFeedResponses`, run at the start of every drain.

  Details: TC-3345

### Patch Changes

- Updated dependencies [0490f71]
  - @tinycloud/sdk-services@3.13.0-beta.6
  - @tinycloud/node-sdk@3.13.0-beta.6
  - @tinycloud/operations@0.9.1-beta.7
  - @tinycloud/sdk-core@3.13.0-beta.6

## 1.8.0-beta.12

### Patch Changes

- b096c5a: `tinycloud delegation revoke <cid>` from an owner profile can now revoke a grant that profile's own key issued, such as one made with `feed connect`. When the node lists the CID as issued by this profile's key, the CLI revokes it with that key, with no owner approval. A CID the node doesn't list as issued by this key is still refused, and a network or node failure is reported as an error.

  Details: TC-3150

## 1.8.0-beta.11

### Patch Changes

- a3562f4: `tinycloud onboard`, run again with a session that still works, now checks that the node hosts the session's space before it goes on. If the space isn't hosted, it waits as it does after an approval (up to 150 seconds or the `--timeout` share), then ends with exit 1 `SPACE_SETUP_PENDING` instead of failing later with "Space not found". A hosted space costs one read and no wait.

  Details: TC-2380

## 1.8.0-beta.10

### Minor Changes

- c7741ab: New `tinycloud feed disconnect --agent <token>`: an owner removes a connected agent in one step. It reads the grant ID from the owner's feed registry, revokes the grant with the profile's own key (no OpenKey approval), then removes the registry row; a failed revoke leaves the row so it can be retried. Before, `delegation revoke <cid>` from the owner profile failed with TARGET_NOT_FOUND because the owner session cannot list the grants it issued and the CLI kept no record of a `feed connect` grant.

  Details: TC-3150

### Patch Changes

- 92f9309: `tinycloud profile show` prints only its documented fields.

  Details: TC-2652

- 91f4a95: Internal changes for profiles; nothing in the CLI's commands changes.

  Details: TC-2653

- Updated dependencies [c7741ab]
  - @tinycloud/sdk-core@3.13.0-beta.5
  - @tinycloud/node-sdk@3.13.0-beta.5
  - @tinycloud/operations@0.9.1-beta.6

## 1.8.0-beta.9

### Patch Changes

- Updated dependencies [1f961e4]
  - @tinycloud/sdk-core@3.13.0-beta.4
  - @tinycloud/node-sdk@3.13.0-beta.4
  - @tinycloud/operations@0.9.1-beta.5

## 1.8.0-beta.8

### Minor Changes

- 400cf7f: A secret can carry an optional type: `secret` (the default), `totp`, `username` or `password`. `secrets.put(name, value, { type })` stores the type inside the encrypted secret. The new `secrets.getEntry(name)` returns `{ value, type, createdAt, updatedAt }`; a secret with no stored type, or with a type the client doesn't know, reads as `secret`.

  `secrets.get` is unchanged, and older clients still read typed secrets, since they only need `value`. Storing `secret`, or no type, writes the same payload as before.

  `@tinycloud/sdk-services/secrets/totp` (not exported from the package root) adds `parseTotpSeed` (an `otpauth://totp/` link or a bare base32 seed), `generateTotp` (RFC 6238, SHA1/SHA256/SHA512) and `totpSecondsRemaining`.

  `tinycloud secrets put --type <secret|totp|username|password>` sets the type. For `totp`, the value must be a valid seed: an `otpauth://totp/` link or a bare base32 seed.

  Details: TC-3285

### Patch Changes

- Updated dependencies [400cf7f]
  - @tinycloud/sdk-services@3.13.0-beta.3
  - @tinycloud/sdk-core@3.13.0-beta.3
  - @tinycloud/node-sdk@3.13.0-beta.3
  - @tinycloud/operations@0.9.1-beta.4

## 1.8.0-beta.7

### Minor Changes

- 15d2e66: `auth request --grant --fresh` asks the owner for a new approval even when the current grants already cover the request, which otherwise answers `changed: false` and asks nothing. The old grant is kept (not removed, not revoked) and its CID is listed beside the new one (`existingDelegationCids`). It works with `--timeout`, and needs `--grant` and an OpenKey owner profile (usage error, exit 2, otherwise).

  Details: TC-3153

## 1.8.0-beta.6

### Patch Changes

- Updated dependencies [b758e71]
  - @tinycloud/node-sdk@3.13.0-beta.2
  - @tinycloud/operations@0.9.1-beta.3

## 1.8.0-beta.5

### Minor Changes

- b26bdd8: `tinycloud auth request ... --grant --timeout 60s` bounds the wait for the owner's OpenKey approval, like `onboard --timeout` and `auth grant --timeout`: it prints the approval link and exits 8 with `{"pending":{"step","of","approvalUrl","expiresAt"}}` on stdout, and running the same command again resumes the same saved request (same link, no new request) and collects the approval. A grant over several spaces is one approval per space (`step` N of M) and activates nothing until the last is approved. `--timeout` without `--grant`, or with `--paste` or `--device`, is a usage error (exit 2). Without `--timeout` nothing changes.

  A saved approval request that is past its own expiry no longer has its link printed again, including within OpenKey's 10-minute result retention: the command asks OpenKey first, collects an approval given before the expiry, ends as exit 3 on an expired one (the next run makes a new link), and shows the old link only if OpenKey still reports the request open. While it asks, stderr says `Checking the saved request with OpenKey...` (no link), and a `--timeout` that ends before OpenKey could be asked exits 3, never with a pending link.

  Details: TC-3125

## 1.7.1-beta.4

### Patch Changes

- Updated dependencies [2395340]
  - @tinycloud/sdk-core@3.13.0-beta.1
  - @tinycloud/node-sdk@3.13.0-beta.1
  - @tinycloud/share-sdk@1.6.0-beta.0
  - @tinycloud/operations@0.9.1-beta.2

## 1.7.1-beta.3

### Patch Changes

- 73bee36: An `auth request --grant` (or any approval run without `--timeout`) that is run again after its saved OpenKey request has long expired now makes a new request and prints the new link in the same run. Before, it printed the old, dead link, exited 3, and only the run after that made a new link. A request that expired within the last 11 minutes is still checked with OpenKey first, and runs with `--timeout` are unchanged. The printed link now says when it stops being valid.

  Details: TC-3153

## 1.7.1-beta.2

### Patch Changes

- Updated dependencies [634753d]
  - @tinycloud/node-sdk@3.13.0-beta.0
  - @tinycloud/operations@0.9.1-beta.1

## 1.7.1-beta.1

### Patch Changes

- Updated dependencies [ca8ae20]
  - @tinycloud/operations@0.9.1-beta.0

## 1.7.1-beta.0

### Patch Changes

- bde424e: `auth retry` now says what to do when it finds nothing: `auth retry --last` re-checks the permission requests that `auth request` stores without `--grant`, so it never finds a stopped `auth request ... --grant`; the `REQUEST_NOT_FOUND` error says to run the same command again (same flags, same profile), which resumes the saved approval request.

  Details: TC-3153

## 1.7.0

### Minor Changes

- 1c9206b: `tinycloud feed watch` no longer needs `--runner`: without it, each new owner response is printed as one JSON line on stdout. `--once` exits after the first batch of new responses is handed off, so an agent whose tools return only when a command exits can run the watcher in the background and be woken by the owner's next answer or comment. `listenFeedResponses` takes the matching `once` option.

  Fixed: an idle `feed watch` no longer exits with status 0 after about a minute. That happened when the node closed an idle hooks stream and nothing kept Node's event loop alive during the reconnect backoff.

  Details: TC-2205

- 5b97423: `tinycloud auth login --manifest FILE` without `--expiry` now asks OpenKey for a one-hour session instead of seven days. `builtin:share-publishing` still asks for seven days, because every Share link it publishes ends when that session ends. An explicit `--expiry` overrides both, and `--device` login is unchanged (default 30 days).

  What changes for existing users: a manifest login that omits `--expiry` now ends after an hour; re-running it on a profile whose live session lasts longer refuses with `SESSION_IN_USE` unless `--replace-session` is given.

  The guide, skill and error hints now show the approval link (`auth login --manifest builtin:share-publishing`, which needs no code to paste back) instead of `--device --expiry 7d` or `--paste --expiry 30d`.

  Details: TC-2997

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

- 44ccaf4: Add owner-confirmed CLI log attachments to bug reports with sensitive values removed where found.

  Details: TC-2515

- e409bef: Add `tinycloud registry publish <space...> --server <url>`, and `publishLocationRecordV2` from `@tinycloud/sdk-core/registry-publication`, to publish an account's storage settings signed by its owner. Published settings are public: anyone who knows the account ID can look up its server addresses and space names. The command shows the full result and asks before publishing, keeps spaces already published, and reports `changed: false` in JSON when nothing changed. Nothing is published at sign-in.

  Details: TC-2657

- f3df7de: A CLI sign-in whose approval returns an owner-signed renewal lease now checks the lease against the grant it renews, admits it at the node and saves it with the session. After the original grant ends, CLI commands and the MCP server's stdio mode restore that session through the node while the lease is live, and `tc auth status` shows that it renews until the lease ends. A lease that ended or was stopped asks for a new sign-in; a node that can't be reached is reported as a network error, not as an expired session. The CLI does not ask for a renewal yet.

  `@tinycloud/sdk-core/delegations/renewal-receipt` exports the lease verifier that Courier and the CLI share, and `@tinycloud/operations/profile` exports `restoreStoredSession` and `liveStoredLease`. Courier's renewal mismatch errors now say what didn't match and tell the owner to run `courier init` and approve again.

  Details: TC-2904

- 54015ba: Internal changes to the CLI's share code. Commands and behavior are unchanged.

  Details: TC-2234

### Patch Changes

- c45e6c1: `tinycloud courier watch` now bundles the Courier that restricts `--home-file` to the model-login file of the agent CLI it starts (refusing symbolic links), reads the Claude login without following links, and removes links an agent planted in its clean HOME before each wake. The bundled Courier is built from the workspace, so a courier-only changeset publishes `@tinycloud/courier` but not `@tinycloud/cli`; this changeset is what puts those fixes in a CLI release.

  Details: TC-3014

- 56301ea: `tinycloud courier inbox` now bundles the Courier with the inbox safe-id gate: a message whose thread or message id, taken from the peer's key name, isn't a safe id is skipped (not fetched, listed or receipted) and reported as `bad-message` with the id escaped, so no control or bidi character from a peer reaches the text or `--json` output. The bundled Courier is built from the workspace, so a courier-only changeset publishes `@tinycloud/courier` but not `@tinycloud/cli`; this changeset is what ships the bundled Courier with the inbox safe-id gate in a CLI release.

  Details: TC-2951

- 1525804: `tinycloud courier watch` now carries the two flags added to `@tinycloud/courier`: `--agent-cli`, which with `--wake exec --unguarded` lets the watcher start an agent CLI that has no guarded adapter, and `--home-file <path>`, which copies one file of the owner's HOME into the woken agent's clean HOME. Defaults are unchanged: without `--agent-cli` such a command is still refused, and `claude` and `paseo` are still refused under `exec`.

  Details: TC-712

- 82a327f: Hide the beta Courier invite command from help and usage documentation.

  Details: TC-2234

- 2139b24: Send only the public session key to OpenKey during sign-in.

  `sdk-core` adds `publicJwk(jwk)`, re-exported by `node-sdk`: it returns only the standard public members of a JWK (`{kty, crv, x}` for Ed25519, `{kty, crv, x, y}` for EC, `{kty, n, e}` for RSA) plus `kid` when present, and throws for a key type without a public form. The OpenKey sign-in request from `prepareOpenKeySignIn()` and `signInWithOpenKey()`, `wireOpenKeyAuthorize`, the CLI's OpenKey links and handoff, the MCP approval link and Courier's approval link and `request` output now use it. Other members such as `alg` or `use` are no longer sent.

  Details: TC-2582

- c8a7c9b: Exit-code change for scripts: `tinycloud share` now exits 2 (invalid input) instead of 8 for `UNSAFE_FILENAME`, `UNSAFE_PATH` and `OUTPUT_EXISTS`. These refusals cannot change when the same command is retried, and exit 8 stays reserved for pending states (a pending owner approval, `secrets wait`). Scripts that treated 8 from `share` as "retry later" should now treat these three codes as input errors. Nothing is written to stdout for them; the error JSON goes to stderr.

  Details: TC-2609

- ccf3347: Refuse live routing when storage settings cannot be reached and none are saved on the device, instead of selecting a configured or default server. Preserve first-time onboarding after a reachable, genuine no-entry response and the existing verified-cache fallback strictly younger than one hour. Keep the registry-unavailable error code and provide a value-free explanation for the cold-device refusal.

  Compatibility: applications that previously continued on a default server during a cold outage must retry after storage settings are reachable. Offline session inspection remains local-only; this change does not add network access to restore or relax server-side verification.

  Preserve typed routing failures through vault deletion and listing instead of reporting missing keys or generic storage errors. Secret get, put, delete and list now share the value-free `REGISTRY_UNAVAILABLE` CLI projection for unreachable storage settings, including the cold-device explanation; genuine HTTP authorization refusals, missing keys and other storage failures retain their existing classification.

  Restore validated local replicas from the persisted session and host hints, retaining the existing capability check. Actual network operations still use current storage settings, including the cold-device refusal.

  Classify the explicit no-saved-settings refusal as offline for replica synchronization, after HTTP and authority denials. Complete local reads retain consent, installed-grant and committed-write checks; unverifiable settings and revocation signals still prevent stale local delivery.

  Details: TC-2481

- 01f5fb6: Use storage-server and storage-settings vocabulary in owner-facing routing errors and offline inspection help. Keep existing error codes, retryability, command behavior, account-identifier parsing and JSON schemas. Display the optional inspection argument as `account-id` and label the human output with account, version, age and decryption service.

  Human inspection displays the saved age in seconds below one minute, minutes through two hours, and hours above two hours. Storage modes read “read and write” or “read only”; server and decryption IDs are labelled while retaining their verified values. Partial permission registration uses the same server vocabulary without changing its code or retry verdict. Developer-facing SDK diagnostic templates are unchanged.

  Use Monica's final warning for verified saved-copy routing without inventing an exact age. Remove the unreachable cold-fallback formatter now that #873 refuses cold routing; retain the approved refusal, warning code and machine-readable saved-copy reason.

  Use one generic unavailable-settings message for an expired saved copy and other unavailable or unverifiable routing settings. Do not claim that every such refusal is caused by a copy older than an hour; keep the distinct no-saved-settings refusal unchanged.

  This presentation-only change is stacked on #873's required cold-device refusal, which must land before stable release; it does not add a fallback or change routing authority.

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

- 68a8bd1: Omit generated OpenKey approval reasons when no explicit reason was provided.

  Details: TC-2490

- 5f221d2: Clearer bug-report attach wording.

  Details: TC-2515

- 2dedcde: `tinycloud auth grant` on an OpenKey profile no longer asks "Sign the N entries marked ! above, and the rest of the request? [y/N]" on the terminal for entries beyond the apps-agent preset, and no longer exits 2 with `CONFIRMATION_REQUIRED` without a terminal. It prints the list, with those entries marked `!`, and goes straight to the OpenKey approval, where the owner approves that exact list; the grant is signed only from that approval, as before. `--yes` is still accepted and changes nothing on an OpenKey profile. Local-key profiles are unchanged: entries beyond the preset still need `--yes` or a yes on the terminal.

  Details: TC-2527

- 0a1ea8e: The CLI no longer asks "Approve local-key delegation? [y/N]" or "Sign the N entries marked ! above, and the rest of the request? [y/N]" before signing a permission grant, and no longer refuses a run without a terminal with `CONFIRMATION_REQUIRED` (exit 2). This covers `auth request --grant` and `auth grant` on a local-key profile, and the one-use revoke authority behind `delegation revoke` and `auth grants remove --revoke`. On an OpenKey profile the OpenKey approval is unchanged and still required.

  `--yes` is still accepted on `auth request`, `auth grant` and `auth grants remove` and does nothing; on a terminal it prints `--yes is no longer needed and has no effect.` (nothing in JSON mode, so stderr stays machine-readable). `delegation revoke --yes` still confirms revoking the current sign-in session, as before.

  Details: TC-2531

- 7b24104: `auth request --preset apps-agent` now accepts any number of `--app` values (it used to stop at 5 and suggest read-only access to the whole space instead), and a preset request naming more than 5 apps is shown with the standard preset wording.

  Details: TC-2533

- 9a4efa9: `tinycloud auth login --device` no longer refuses a manifest that asks for decrypt on your own `default` network (`tinycloud.encryption/decrypt`, space `default`, empty path). The CLI sends that entry to OpenKey as written. When the owner approves it, OpenKey signs decrypt on the approving owner's own `default` network, and the CLI checks that signature against the verified owner and saves it with the session. An approval signed for anything broader (encrypt as well, another network, another owner's network, a path nested under the network, or decrypt inside the space) is refused and nothing is saved. Every other encryption entry and the `secrets` space are still refused before OpenKey is asked, with `DEVICE_AUTH_UNSUPPORTED_SCOPE`, whose message now reads "--device can't authorize the secrets space, or tinycloud.encryption beyond decrypt on the default network."

  Details: TC-2534

- 7ab4cfe: In an app manifest (one with `app_id`), a `tinycloud.encryption` entry no longer gets the app's path prefix, as in the SDK's own manifests: an encryption entry names a network, not a path in a space. Its network is the entry's own `space`, else the manifest's. So `{"service":"tinycloud.encryption","space":"default","path":"","actions":["decrypt"]}` now means decrypt on your own `default` network without `skipPrefix: true`, both for `tinycloud auth login --device` (which refused it with `DEVICE_AUTH_UNSUPPORTED_SCOPE`) and for browser and paste sign-in (which turned it into an unusable decrypt under the app's path).

  `--device` still asks only for that one encryption entry. An encryption entry naming another network is now refused even when the manifest's top-level `space` is `default` (before, the entry's own `space` was ignored). The `DEVICE_AUTH_UNSUPPORTED_SCOPE` message now says what `--device` allows and what the manifest or request asked for.

  Details: TC-2550

- c070c4b: Use resource routing and destination identity checks for policy, delegation, sharing and identity operations on Node/Web-owned SDK objects. Preserve per-space write outcomes and bind newly issued proofs to the selected destination.

  Standalone Core objects and low-level policy functions still trust a host explicitly supplied by the caller; they do not consult the registry without a resource transport callback. Received-share and restored-data destinations require that callback. Node-local resource names without a routing owner are refused by the Node/Web transport rather than mapped to the current account.

  Keep new-user onboarding tied to constructor-supplied hosts or an explicit code-supplied sign-in override, independently of restored session hints; registered routes still take precedence. Bind hosting, policy delivery, publication and grant activation to the initiating service graph across asynchronous preparation, response validation and signing. Web wrapper calls refuse account/session replacement before dispatch, and static share receiving uses the verified parent and registry-routed share actor rather than the link's recorded host.

  Refuse redirects for credential- or body-bearing Core and Node requests, including encryption-network creation. Preserve typed routing failures and partial-write receipts, metadata and causes through delegation and sharing Result adapters rather than reporting a partial side effect as a generic network failure.

  The unauthenticated, bodyless replication-restoration `/info` hint preflight remains an explicit exception so local replica hydration does not wait for a registry lookup.

  Details: TC-2594

- 4ce857f: `tc share receive` now finds the shared space's storage server the same way other commands do.

  Details: TC-2594

- 0080686: Encryption-network calls for the production node always use `https://tee.node.tinycloud.xyz`, the origin whose TLS terminates inside the node's TEE, even when the session's host is `https://node.tinycloud.xyz`. This covers network descriptors, decrypt, network create and revoke, named keys, sign-in activation of encryption resources, share network admin and recipient decrypt, and the CLI named-key preflight. These calls never fall back to the other name and refuse redirects. Other hosts, including self-hosted and local nodes, are unchanged. `@tinycloud/sdk-core` exports `endToEndNodeHost()` for this mapping.

  Named-key clients created by `createNamedKeyClient(node)` resolve each network's registry route, and refuse a node whose `/info` identity differs from the verified one (`NODE_IDENTITY_MISMATCH`). `NamedKeyClientConfig` gains an optional `resolveNode`.

  Network discovery consults the advisory well-known descriptor only when the node reports no network, and never for an owner with a registry record. A failed node lookup now returns `TRANSPORT_ERROR` instead of falling back to the advisory record.

  Details: TC-2923

- 092aca4: `tc share receive` opens a bearer link from an account that has published no storage settings, reading the file from the default node, `https://node.tinycloud.xyz`. It refuses when the registry can't be reached.

  Details: TC-3181

- 88a5f28: Courier's grant check is stricter. It is exact: the base grant is exactly `AGENT_GRANT`, and any `share/` entry (one exact key, the prefix, several keys, half a pair) is refused at grant load as `grant-too-broad`. The standing base grant never carries a share key.

  `@tinycloud/node-sdk` adds `@tinycloud/node-sdk/share-publish` (`publishEmailShareV3`, moved unchanged from the CLI), `emailProofDescriptor` in `@tinycloud/node-sdk/credentials`, and `resumeAgentShareReceive` in `@tinycloud/node-sdk/share-receive` for a two-step receive across processes. The CLI imports `publishEmailShareV3` from node-sdk.

  The node side (the Policy/v3 named-key binding, #481, and the refusal of unbound registrations, #485) is in production node 1.26.8.

  Details: TC-2234

- 8bb35f2: Preserve named permission spaces in `tc auth request` until the owner resolves them, including `--grant` from a key-only profile.

  Details: TC-2473

- Updated dependencies [166e3a3]
- Updated dependencies [b6a8491]
- Updated dependencies [85095e8]
- Updated dependencies [1c9206b]
- Updated dependencies [18288bf]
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
  - @tinycloud/operations@0.9.0
  - @tinycloud/sdk-core@3.12.0
  - @tinycloud/node-sdk@3.12.0
  - @tinycloud/sdk-services@3.12.0
  - @tinycloud/share-sdk@1.5.0
  - @tinycloud/node-sdk-wasm@1.7.9
  - @tinycloud/share-envelope@1.6.0

## 1.7.0-beta.62

### Patch Changes

- 092aca4: `tc share receive` opens a bearer link from an account that has published no storage settings, reading the file from the default node, `https://node.tinycloud.xyz`. It refuses when the registry can't be reached.

  Details: TC-3181

## 1.7.0-beta.61

### Patch Changes

- Updated dependencies [b72604f]
  - @tinycloud/operations@0.9.0-beta.45

## 1.7.0-beta.60

### Patch Changes

- Updated dependencies [6529505]
  - @tinycloud/operations@0.9.0-beta.44

## 1.7.0-beta.59

### Patch Changes

- Updated dependencies [359eac1]
  - @tinycloud/operations@0.9.0-beta.43

## 1.7.0-beta.58

### Patch Changes

- Updated dependencies [166e3a3]
  - @tinycloud/operations@0.9.0-beta.42

## 1.7.0-beta.57

### Patch Changes

- Updated dependencies [711903b]
  - @tinycloud/node-sdk@3.12.0-beta.38
  - @tinycloud/operations@0.9.0-beta.41

## 1.7.0-beta.56

### Patch Changes

- Updated dependencies [c2fde3d]
  - @tinycloud/sdk-core@3.12.0-beta.37
  - @tinycloud/sdk-services@3.12.0-beta.37
  - @tinycloud/node-sdk@3.12.0-beta.37
  - @tinycloud/operations@0.9.0-beta.40

## 1.7.0-beta.55

### Minor Changes

- f3df7de: A CLI sign-in whose approval returns an owner-signed renewal lease now checks the lease against the grant it renews, admits it at the node and saves it with the session. After the original grant ends, CLI commands and the MCP server's stdio mode restore that session through the node while the lease is live, and `tc auth status` shows that it renews until the lease ends. A lease that ended or was stopped asks for a new sign-in; a node that can't be reached is reported as a network error, not as an expired session. The CLI does not ask for a renewal yet.

  `@tinycloud/sdk-core/delegations/renewal-receipt` exports the lease verifier that Courier and the CLI share, and `@tinycloud/operations/profile` exports `restoreStoredSession` and `liveStoredLease`. Courier's renewal mismatch errors now say what didn't match and tell the owner to run `courier init` and approve again.

  Details: TC-2904

### Patch Changes

- Updated dependencies [f3df7de]
  - @tinycloud/sdk-core@3.12.0-beta.36
  - @tinycloud/operations@0.9.0-beta.39
  - @tinycloud/node-sdk@3.12.0-beta.36

## 1.7.0-beta.54

### Patch Changes

- Updated dependencies [6010858]
  - @tinycloud/sdk-core@3.12.0-beta.35
  - @tinycloud/node-sdk@3.12.0-beta.35
  - @tinycloud/share-sdk@1.5.0-beta.5
  - @tinycloud/operations@0.9.0-beta.38

## 1.7.0-beta.53

### Patch Changes

- Updated dependencies [163f986]
  - @tinycloud/sdk-core@3.12.0-beta.34
  - @tinycloud/sdk-services@3.12.0-beta.34
  - @tinycloud/node-sdk@3.12.0-beta.34
  - @tinycloud/operations@0.9.0-beta.37

## 1.7.0-beta.52

### Patch Changes

- 56301ea: `tinycloud courier inbox` now bundles the Courier with the inbox safe-id gate: a message whose thread or message id, taken from the peer's key name, isn't a safe id is skipped (not fetched, listed or receipted) and reported as `bad-message` with the id escaped, so no control or bidi character from a peer reaches the text or `--json` output. The bundled Courier is built from the workspace, so a courier-only changeset publishes `@tinycloud/courier` but not `@tinycloud/cli`; this changeset is what ships the bundled Courier with the inbox safe-id gate in a CLI release.

  Details: TC-2951

## 1.7.0-beta.51

### Patch Changes

- Updated dependencies [09f6dbf]
  - @tinycloud/operations@0.9.0-beta.36

## 1.7.0-beta.50

### Patch Changes

- c45e6c1: `tinycloud courier watch` now bundles the Courier that restricts `--home-file` to the model-login file of the agent CLI it starts (refusing symbolic links), reads the Claude login without following links, and removes links an agent planted in its clean HOME before each wake. The bundled Courier is built from the workspace, so a courier-only changeset publishes `@tinycloud/courier` but not `@tinycloud/cli`; this changeset is what puts those fixes in a CLI release.

  Details: TC-3014

## 1.7.0-beta.49

### Patch Changes

- 1525804: `tinycloud courier watch` now carries the two flags added to `@tinycloud/courier`: `--agent-cli`, which with `--wake exec --unguarded` lets the watcher start an agent CLI that has no guarded adapter, and `--home-file <path>`, which copies one file of the owner's HOME into the woken agent's clean HOME. Defaults are unchanged: without `--agent-cli` such a command is still refused, and `claude` and `paseo` are still refused under `exec`.

  Details: TC-712

- Updated dependencies [b00ad0b]
  - @tinycloud/sdk-core@3.12.0-beta.33
  - @tinycloud/sdk-services@3.12.0-beta.33
  - @tinycloud/node-sdk@3.12.0-beta.33
  - @tinycloud/operations@0.9.0-beta.35

## 1.7.0-beta.48

### Minor Changes

- 5b97423: `tinycloud auth login --manifest FILE` without `--expiry` now asks OpenKey for a one-hour session instead of seven days. `builtin:share-publishing` still asks for seven days, because every Share link it publishes ends when that session ends. An explicit `--expiry` overrides both, and `--device` login is unchanged (default 30 days).

  What changes for existing users: a manifest login that omits `--expiry` now ends after an hour; re-running it on a profile whose live session lasts longer refuses with `SESSION_IN_USE` unless `--replace-session` is given.

  The guide, skill and error hints now show the approval link (`auth login --manifest builtin:share-publishing`, which needs no code to paste back) instead of `--device --expiry 7d` or `--paste --expiry 30d`.

  Details: TC-2997

## 1.7.0-beta.47

### Patch Changes

- Updated dependencies [728b25c]
  - @tinycloud/sdk-core@3.12.0-beta.31
  - @tinycloud/node-sdk@3.12.0-beta.31
  - @tinycloud/operations@0.9.0-beta.34

## 1.7.0-beta.46

### Patch Changes

- Updated dependencies [85095e8]
  - @tinycloud/sdk-core@3.12.0-beta.30
  - @tinycloud/node-sdk@3.12.0-beta.30
  - @tinycloud/operations@0.9.0-beta.33

## 1.7.0-beta.45

### Patch Changes

- 0080686: Encryption-network calls for the production node always use `https://tee.node.tinycloud.xyz`, the origin whose TLS terminates inside the node's TEE, even when the session's host is `https://node.tinycloud.xyz`. This covers network descriptors, decrypt, network create and revoke, named keys, sign-in activation of encryption resources, share network admin and recipient decrypt, and the CLI named-key preflight. These calls never fall back to the other name and refuse redirects. Other hosts, including self-hosted and local nodes, are unchanged. `@tinycloud/sdk-core` exports `endToEndNodeHost()` for this mapping.

  Named-key clients created by `createNamedKeyClient(node)` resolve each network's registry route, and refuse a node whose `/info` identity differs from the verified one (`NODE_IDENTITY_MISMATCH`). `NamedKeyClientConfig` gains an optional `resolveNode`.

  Network discovery consults the advisory well-known descriptor only when the node reports no network, and never for an owner with a registry record. A failed node lookup now returns `TRANSPORT_ERROR` instead of falling back to the advisory record.

  Details: TC-2923

- Updated dependencies [0080686]
  - @tinycloud/sdk-core@3.12.0-beta.28
  - @tinycloud/sdk-services@3.12.0-beta.28
  - @tinycloud/node-sdk@3.12.0-beta.28
  - @tinycloud/share-sdk@1.5.0-beta.4
  - @tinycloud/operations@0.9.0-beta.32

## 1.7.0-beta.44

### Patch Changes

- Updated dependencies [f4220cf]
  - @tinycloud/sdk-core@3.12.0-beta.27
  - @tinycloud/node-sdk@3.12.0-beta.27
  - @tinycloud/sdk-services@3.12.0-beta.27
  - @tinycloud/operations@0.9.0-beta.31

## 1.7.0-beta.43

### Patch Changes

- Updated dependencies [2a8edc2]
  - @tinycloud/node-sdk@3.12.0-beta.26
  - @tinycloud/operations@0.9.0-beta.30

## 1.7.0-beta.42

### Patch Changes

- Updated dependencies [b6a8491]
  - @tinycloud/operations@0.9.0-beta.29

## 1.7.0-beta.41

### Patch Changes

- Updated dependencies [56df81d]
  - @tinycloud/sdk-core@3.12.0-beta.24
  - @tinycloud/node-sdk@3.12.0-beta.24
  - @tinycloud/operations@0.9.0-beta.28

## 1.7.0-beta.40

### Patch Changes

- Updated dependencies [e3cd63b]
  - @tinycloud/share-envelope@1.6.0-beta.1
  - @tinycloud/node-sdk@3.12.0-beta.23
  - @tinycloud/sdk-core@3.12.0-beta.23
  - @tinycloud/share-sdk@1.5.0-beta.3
  - @tinycloud/operations@0.9.0-beta.27

## 1.7.0-beta.39

### Patch Changes

- Updated dependencies [d4366f9]
  - @tinycloud/sdk-core@3.12.0-beta.22
  - @tinycloud/node-sdk@3.12.0-beta.22
  - @tinycloud/operations@0.9.0-beta.26

## 1.7.0-beta.38

### Patch Changes

- Updated dependencies [766d27a]
  - @tinycloud/sdk-core@3.12.0-beta.21
  - @tinycloud/node-sdk@3.12.0-beta.21
  - @tinycloud/node-sdk-wasm@1.7.9-beta.0
  - @tinycloud/operations@0.9.0-beta.25

## 1.7.0-beta.37

### Minor Changes

- 1c9206b: `tinycloud feed watch` no longer needs `--runner`: without it, each new owner response is printed as one JSON line on stdout. `--once` exits after the first batch of new responses is handed off, so an agent whose tools return only when a command exits can run the watcher in the background and be woken by the owner's next answer or comment. `listenFeedResponses` takes the matching `once` option.

  Fixed: an idle `feed watch` no longer exits with status 0 after about a minute. That happened when the node closed an idle hooks stream and nothing kept Node's event loop alive during the reconnect backoff.

  Details: TC-2205

### Patch Changes

- Updated dependencies [1c9206b]
  - @tinycloud/sdk-services@3.12.0-beta.20
  - @tinycloud/node-sdk@3.12.0-beta.20
  - @tinycloud/operations@0.9.0-beta.24
  - @tinycloud/sdk-core@3.12.0-beta.20

## 1.7.0-beta.36

### Patch Changes

- Updated dependencies [5fe6cff]
  - @tinycloud/sdk-core@3.12.0-beta.19
  - @tinycloud/node-sdk@3.12.0-beta.19
  - @tinycloud/operations@0.9.0-beta.23

## 1.7.0-beta.35

### Patch Changes

- 82a327f: Hide the beta Courier invite command from help and usage documentation.

  Details: TC-2234

## 1.7.0-beta.34

### Minor Changes

- 54015ba: Sharing a file to an email address from a session-only sign-in now asks the owner for one approval for that invitation instead of being refused. The request shows the recipient, the file name and the dates; OpenKey chooses the Share key and returns a grant for that one key (`key.create` and `decrypt`), valid for at most 24 hours. The CLI checks that the owner-signed grant answers this request and holds exactly that one pair for the profile's own account, takes it once, and installs it as a runtime grant on the profile's node to encrypt the file under that key; it never creates a key and does not change the profile's session. Running the same share again while the approval is open continues the same request and keeps its original expiry date. A file that would stay readable longer than 31 days (the existing policy root limit) is refused before the owner is asked, and the expiry is never shortened. Sign-ins that already hold decrypt, and local-key profiles, are unchanged.

  Details: TC-2234

### Patch Changes

- Updated dependencies [7266493]
  - @tinycloud/share-sdk@1.5.0-beta.2
  - @tinycloud/node-sdk@3.12.0-beta.18
  - @tinycloud/sdk-core@3.12.0-beta.18
  - @tinycloud/operations@0.9.0-beta.22

## 1.7.0-beta.33

### Patch Changes

- Updated dependencies [e3e4bd7]
- Updated dependencies [273491d]
  - @tinycloud/share-envelope@1.6.0-beta.0
  - @tinycloud/sdk-core@3.12.0-beta.17
  - @tinycloud/share-sdk@1.5.0-beta.1
  - @tinycloud/node-sdk@3.12.0-beta.17
  - @tinycloud/operations@0.9.0-beta.21

## 1.7.0-beta.32

### Patch Changes

- Updated dependencies [f859fb3]
  - @tinycloud/node-sdk@3.12.0-beta.16
  - @tinycloud/sdk-core@3.12.0-beta.16
  - @tinycloud/sdk-services@3.12.0-beta.16
  - @tinycloud/operations@0.9.0-beta.20

## 1.7.0-beta.31

### Patch Changes

- 88a5f28: Adds the Courier email-invitation code on the existing Share path (`courier invite --mode email --recipient <email>`, `courier join <share link> --consent [--code-stdin]`). **It cannot send a real invitation yet:** there is no Courier path to request or install per-invitation authority (see below), so `courier invite --mode email` fails closed for every real grant: an ordinary grant ends at `invite-authority-missing`, and a grant carrying a `share/` prefix, several keys or half a pair is refused earlier, when the grant is loaded, as `grant-too-broad`. The design is: the invitation body, with its existing pairing relay, is encrypted under a fresh `share/<shareId>` key and registered as one path-bound, digested Share policy owned by the Courier `did:key`; OpenCredentials mails the link and only the verified mailbox holder can open it; the session join, read and peer-delegation path is the existing one. The mode is not listed in `INVITATION_MODES` or the guide. The send and receive steps are tested only against stand-ins; no full link, decrypt and join run exists and no OpenKey call was made.

  Courier's grant check is exact: the base grant is exactly `AGENT_GRANT`, and any `share/` entry (one exact key, the prefix, several keys, half a pair) is refused at grant load as `grant-too-broad`. The standing base grant never carries a share key. `courier invite --mode email` now generates the random share id first and checks that exact `share/<id>` authority before it creates anything: a grant with no share key, or one well-formed exact key for another id, stops with `invite-authority-missing` and has created no pairing relay delegation, invitation state, Share key, link or email. With authority for the generated id, the relay and state are created and the same id goes to the Share step. Courier does not request that authority and nothing binds a previously signed key to the generated id, so today the check only passes for a grant that already names it, which no real grant can (the id is random and generated at invite time). What is missing is a per-invitation owner approval: an OpenKey `/delegate` that issues an exact-key `key.create` + `decrypt` grant (not run, not proven; `DelegateRequest.permissions` can carry the entries) and a Courier path to install it (Courier stores one `grant.json`, and `installGrant` replaces it). That is OpenKey and grant-scope work, not done; which scope to request is an open decision. Future design constraint: the installed grant is valid for up to 30 days (`AGENT_GRANT_EXPIRY` is the default and the maximum; `courier init --expiry` can shorten it) while an invitation lives at most 24 hours, so an approval that re-issues the whole grant per invitation would renew that authority each time, and a key-only approval should expire with the invitation. Calling the library `sendEmailInvitation` after `issueInvitation` and failing the same check leaves the relay delegation (it expires with the invitation) and the invitation state record, which nothing deletes; the error message names both.

  Opening an invitation (`courier join <link> --consent --code-stdin`) checks everything it can before the one-time code reaches the witness: the signed envelope's exact resource path (`…/to/invite-<id>/envelope/<shareId>.json`), its expiry, its node origin against this profile's host, that its issuer is not this agent, the local profile, grant and node, and whether this invitation id was already joined. A failed check leaves the pending proof untouched. The body is encrypted, so its session, relay and pairing artifact cannot be checked until it is decrypted; then its id, node origin, issuer, expiry and space must equal the envelope's and the join state is checked again. The pending proof follows `courier credential acquire`: it is kept after a recoverable witness rejection (`EmailProofError.recoverable`) so the same request takes another code, and deleted on a terminal failure, once the code was accepted, and on success.

  `@tinycloud/node-sdk` adds `@tinycloud/node-sdk/share-publish` (`publishEmailShareV3`, moved unchanged from the CLI), `emailProofDescriptor` in `@tinycloud/node-sdk/credentials`, and `resumeAgentShareReceive` in `@tinycloud/node-sdk/share-receive` for a two-step receive across processes. The CLI imports `publishEmailShareV3` from node-sdk.

  Needs a node release containing the Policy/v3 named-key binding (#481) and the refusal of unbound registrations (#485) before it works against production.

  Details: TC-2234

- Updated dependencies [88a5f28]
  - @tinycloud/node-sdk@3.12.0-beta.15
  - @tinycloud/operations@0.9.0-beta.19

## 1.7.0-beta.30

### Patch Changes

- Updated dependencies [e50dd6c]
  - @tinycloud/sdk-core@3.12.0-beta.14
  - @tinycloud/node-sdk@3.12.0-beta.14
  - @tinycloud/operations@0.9.0-beta.18

## 1.7.0-beta.29

### Patch Changes

- Updated dependencies [649bb18]
  - @tinycloud/share-sdk@1.5.0-beta.0
  - @tinycloud/sdk-core@3.12.0-beta.13
  - @tinycloud/node-sdk@3.12.0-beta.13
  - @tinycloud/operations@0.9.0-beta.17

## 1.7.0-beta.28

### Patch Changes

- b8978b4: `tc share receive` now says when the account that shared a link needs to publish its storage settings.

  Details: TC-2671

## 1.7.0-beta.27

### Patch Changes

- Updated dependencies [693676e]
  - @tinycloud/sdk-core@3.12.0-beta.12
  - @tinycloud/node-sdk@3.12.0-beta.12
  - @tinycloud/operations@0.9.0-beta.16

## 1.7.0-beta.26

### Patch Changes

- Updated dependencies [5f271e5]
  - @tinycloud/node-sdk@3.12.0-beta.11
  - @tinycloud/operations@0.9.0-beta.15

## 1.7.0-beta.25

### Patch Changes

- Updated dependencies [593f051]
  - @tinycloud/sdk-services@3.12.0-beta.10
  - @tinycloud/node-sdk@3.12.0-beta.10
  - @tinycloud/operations@0.9.0-beta.14
  - @tinycloud/sdk-core@3.12.0-beta.10

## 1.7.0-beta.24

### Minor Changes

- e409bef: Add explicit owner-authorized signed-v2 storage-settings publication through `publishLocationRecordV2` from `@tinycloud/sdk-core/registry-publication` and `tinycloud registry publish <space...> --server <url>`. The SDK entry is opt-in so publication code does not enter the Web root. Sign-in does not publish records automatically.

  Publish only explicitly selected memberships while preserving existing spaces, server mappings and the decryption service. Verify the owner's signature and destination identities, advance the accepted sequence, and refuse malformed absence, rollback and conflicting updates without automatic write retries. Refuse redirects on registry and identity requests.

  Preserve registration history across supported storage-settings formats without changing the existing routing policy.

  Show the full public result before confirmation and disclose that anyone who knows the account ID can look up its servers and plaintext space names. Agent keys cannot replace the owner's signing key. Successful CLI publication saves the verified local copy for inspection and the existing bounded outage policy; a local persistence failure after publication reports that remote publication already happened.

  Distinguish a successful change from an already-published no-op with JSON `changed: true` or `changed: false`. No-op output retains the public-lookup disclosure without a misleading change marker or an extra PUT. Interactive confirmation states that disclosure once.

  Details: TC-2657

### Patch Changes

- Updated dependencies [e409bef]
  - @tinycloud/sdk-core@3.12.0-beta.9
  - @tinycloud/operations@0.9.0-beta.13
  - @tinycloud/node-sdk@3.12.0-beta.9

## 1.7.0-beta.23

### Patch Changes

- 4ce857f: `tc share receive` now finds the shared space's storage server the same way other commands do.

  Details: TC-2594

## 1.7.0-beta.22

### Patch Changes

- Updated dependencies [e7a370e]
  - @tinycloud/operations@0.9.0-beta.12

## 1.7.0-beta.21

### Patch Changes

- c070c4b: Policy, delegation, sharing and identity calls from Node and Web SDK objects now use the same storage-server routing as data calls. When only some writes in a multi-space operation succeed, the result now reports each one instead of a generic network error. Core objects you create directly keep using the host you pass in.

  Details: TC-2594

- Updated dependencies [c070c4b]
  - @tinycloud/sdk-services@3.12.0-beta.8
  - @tinycloud/sdk-core@3.12.0-beta.8
  - @tinycloud/node-sdk@3.12.0-beta.8
  - @tinycloud/operations@0.9.0-beta.11

## 1.7.0-beta.20

### Patch Changes

- Updated dependencies [18288bf]
  - @tinycloud/sdk-services@3.12.0-beta.7
  - @tinycloud/node-sdk@3.12.0-beta.7
  - @tinycloud/operations@0.9.0-beta.10
  - @tinycloud/sdk-core@3.12.0-beta.7

## 1.7.0-beta.19

### Patch Changes

- c8a7c9b: Exit-code change for scripts: `tinycloud share` now exits 2 (invalid input) instead of 8 for `UNSAFE_FILENAME`, `UNSAFE_PATH` and `OUTPUT_EXISTS`. These refusals cannot change when the same command is retried, and exit 8 stays reserved for pending states (a pending owner approval, `secrets wait`). Scripts that treated 8 from `share` as "retry later" should now treat these three codes as input errors. Nothing is written to stdout for them; the error JSON goes to stderr.

  Details: TC-2609

## 1.7.0-beta.18

### Patch Changes

- Updated dependencies [3319ede]
  - @tinycloud/operations@0.9.0-beta.9

## 1.7.0-beta.17

### Patch Changes

- 01f5fb6: Use storage-server and storage-settings vocabulary in owner-facing routing errors and offline inspection help. Keep existing error codes, retryability, command behavior, account-identifier parsing and JSON schemas. Display the optional inspection argument as `account-id` and label the human output with account, version, age and decryption service.

  Human inspection displays the saved age in seconds below one minute, minutes through two hours, and hours above two hours. Storage modes read “read and write” or “read only”; server and decryption IDs are labelled while retaining their verified values. Partial permission registration uses the same server vocabulary without changing its code or retry verdict. Developer-facing SDK diagnostic templates are unchanged.

  Use Monica's final warning for verified saved-copy routing without inventing an exact age. Remove the unreachable cold-fallback formatter now that #873 refuses cold routing; retain the approved refusal, warning code and machine-readable saved-copy reason.

  Use one generic unavailable-settings message for an expired saved copy and other unavailable or unverifiable routing settings. Do not claim that every such refusal is caused by a copy older than an hour; keep the distinct no-saved-settings refusal unchanged.

  This presentation-only change is stacked on #873's required cold-device refusal, which must land before stable release; it does not add a fallback or change routing authority.

  Details: TC-2481

- Updated dependencies [01f5fb6]
  - @tinycloud/operations@0.9.0-beta.8

## 1.7.0-beta.16

### Patch Changes

- 2139b24: Sign-in requests to OpenKey now include only the standard public members of the session key.

  Details: TC-2582

- Updated dependencies [2139b24]
  - @tinycloud/sdk-core@3.12.0-beta.5
  - @tinycloud/node-sdk@3.12.0-beta.5
  - @tinycloud/operations@0.9.0-beta.7

## 1.7.0-beta.15

### Patch Changes

- ccf3347: Refuse live routing when storage settings cannot be reached and none are saved on the device, instead of selecting a configured or default server. Preserve first-time onboarding after a reachable, genuine no-entry response and the existing verified-cache fallback strictly younger than one hour. Keep the registry-unavailable error code and provide a value-free explanation for the cold-device refusal.

  Compatibility: applications that previously continued on a default server during a cold outage must retry after storage settings are reachable. Offline session inspection remains local-only; this change does not add network access to restore or relax server-side verification.

  Preserve typed routing failures through vault deletion and listing instead of reporting missing keys or generic storage errors. Secret get, put, delete and list now share the value-free `REGISTRY_UNAVAILABLE` CLI projection for unreachable storage settings, including the cold-device explanation; genuine HTTP authorization refusals, missing keys and other storage failures retain their existing classification.

  Restore validated local replicas from the persisted session and host hints, retaining the existing capability check. Actual network operations still use current storage settings, including the cold-device refusal.

  Classify the explicit no-saved-settings refusal as offline for replica synchronization, after HTTP and authority denials. Complete local reads retain consent, installed-grant and committed-write checks; unverifiable settings and revocation signals still prevent stale local delivery.

  Details: TC-2481

- Updated dependencies [ccf3347]
  - @tinycloud/sdk-core@3.12.0-beta.4
  - @tinycloud/operations@0.9.0-beta.6
  - @tinycloud/sdk-services@3.12.0-beta.4
  - @tinycloud/node-sdk@3.12.0-beta.4

## 1.7.0-beta.14

### Patch Changes

- 5f221d2: Clearer bug-report attach wording.

  Details: TC-2515

## 1.7.0-beta.13

### Minor Changes

- 44ccaf4: Add locally redacted, owner-confirmed CLI diagnostic attachments to bug reports, with a bounded owner-only diagnostic log.

  Details: TC-2515

## 1.7.0-beta.12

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

### Patch Changes

- 66a03e0: Route full-space reads and writes using verified owner-signed registry v2 memberships, with independent encryption-node transport and invocation audiences. Verify advertised node identities, preserve typed unreachable-node failures through secret operations and the CLI, and report incomplete multi-node writes explicitly. Read-only members may register their listed replicas without receiving ordinary writes.

  Breaking: registry routing is now always v2-first and fail-closed. Explicit or saved hosts and local discovery are used only for genuine no-entry onboarding; v1-only registrations and registered resources without destinations do not fall back. The obsolete legacy-fallback policy is removed. Existing no-entry onboarding remains supported.

  Register original mixed grants on the union of their listed data and encryption destinations. Stored-grant replay preserves node availability, identity and registry failures instead of converting them into missing authority or new approval requests; operations expose distinct routing error codes and retain partial registration outcomes.

  Request-bound imports may follow a verified full-resource registry destination when the issuer's transport host differs from the saved request/profile hint. Request/profile/audience/signed-scope checks remain binding; genuine absence retains strict host matching, and registered encryption or inventory entries never imply data membership.

  Accept supported capabilities/read in compact signed grants using the same closed service allowlist. Request-bound raw encryption permissions compare their exact network URN without mistaking the legacy encryption service marker for an owned data-space; explicit full-space and foreign-network bindings remain strict.

  Network-only vault/secret reads now reject typed routing failures from KV or decrypt rather than misreporting ciphertext failure. Canonical secret operations preserve sanitized identity, registry and availability codes. Data-write partial outcomes stay distinct from retryable grant-registration availability.

  Distinguish unavailable decryption transport from unavailable data storage with `DECRYPTION_DEPENDENCY_UNAVAILABLE`, retaining CLI network exit6 and naming the decryption service. A reachable decrypt endpoint returning503 keeps `SECRET_DECRYPT_FAILED` and exit1, without automatic retry or partial output.

  Use clear owner-facing data-storage and decryption-service outage messages while preserving network exit6 and #865's omission of automatic technical permission-request reasons.

  Details: TC-2481

- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
  - @tinycloud/sdk-core@3.12.0-beta.3
  - @tinycloud/node-sdk@3.12.0-beta.3
  - @tinycloud/operations@0.9.0-beta.5
  - @tinycloud/sdk-services@3.12.0-beta.3

## 1.6.3-beta.11

### Patch Changes

- 7ab4cfe: In an app manifest (one with `app_id`), a `tinycloud.encryption` entry no longer gets the app's path prefix, as in the SDK's own manifests: an encryption entry names a network, not a path in a space. Its network is the entry's own `space`, else the manifest's. So `{"service":"tinycloud.encryption","space":"default","path":"","actions":["decrypt"]}` now means decrypt on your own `default` network without `skipPrefix: true`, both for `tinycloud auth login --device` (which refused it with `DEVICE_AUTH_UNSUPPORTED_SCOPE`) and for browser and paste sign-in (which turned it into an unusable decrypt under the app's path).

  `--device` still asks only for that one encryption entry. An encryption entry naming another network is now refused even when the manifest's top-level `space` is `default` (before, the entry's own `space` was ignored). The `DEVICE_AUTH_UNSUPPORTED_SCOPE` message now says what `--device` allows and what the manifest or request asked for.

  Details: TC-2550

## 1.6.3-beta.10

### Patch Changes

- 7b24104: `auth request --preset apps-agent` now accepts any number of `--app` values (it used to stop at 5 and suggest read-only access to the whole space instead), and a preset request naming more than 5 apps is shown with the standard preset wording.

  Details: TC-2533

## 1.6.3-beta.9

### Patch Changes

- 9a4efa9: `tinycloud auth login --device` no longer refuses a manifest that asks for decrypt on your own `default` network (`tinycloud.encryption/decrypt`, space `default`, empty path). The CLI sends that entry to OpenKey as written. When the owner approves it, OpenKey signs decrypt on the approving owner's own `default` network, and the CLI checks that signature against the verified owner and saves it with the session. An approval signed for anything broader (encrypt as well, another network, another owner's network, a path nested under the network, or decrypt inside the space) is refused and nothing is saved. Every other encryption entry and the `secrets` space are still refused before OpenKey is asked, with `DEVICE_AUTH_UNSUPPORTED_SCOPE`, whose message now reads "--device can't authorize the secrets space, or tinycloud.encryption beyond decrypt on the default network."

  Details: TC-2534

## 1.6.3-beta.8

### Patch Changes

- 0a1ea8e: The CLI no longer asks "Approve local-key delegation? [y/N]" or "Sign the N entries marked ! above, and the rest of the request? [y/N]" before signing a permission grant, and no longer refuses a run without a terminal with `CONFIRMATION_REQUIRED` (exit 2). This covers `auth request --grant` and `auth grant` on a local-key profile, and the one-use revoke authority behind `delegation revoke` and `auth grants remove --revoke`. On an OpenKey profile the OpenKey approval is unchanged and still required.

  `--yes` is still accepted on `auth request`, `auth grant` and `auth grants remove` and does nothing; on a terminal it prints `--yes is no longer needed and has no effect.` (nothing in JSON mode, so stderr stays machine-readable). `delegation revoke --yes` still confirms revoking the current sign-in session, as before.

  Details: TC-2531

## 1.6.3-beta.7

### Patch Changes

- 2dedcde: `tinycloud auth grant` on an OpenKey profile no longer asks "Sign the N entries marked ! above, and the rest of the request? [y/N]" on the terminal for entries beyond the apps-agent preset, and no longer exits 2 with `CONFIRMATION_REQUIRED` without a terminal. It prints the list, with those entries marked `!`, and goes straight to the OpenKey approval, where the owner approves that exact list; the grant is signed only from that approval, as before. `--yes` is still accepted and changes nothing on an OpenKey profile. Local-key profiles are unchanged: entries beyond the preset still need `--yes` or a yes on the terminal.

  Details: TC-2527

## 1.6.3-beta.6

### Patch Changes

- 8bb35f2: Preserve named permission spaces in `tc auth request` until the owner resolves them, including `--grant` from a key-only profile.

  Details: TC-2473

## 1.6.3-beta.5

### Patch Changes

- 68a8bd1: Omit generated OpenKey approval reasons when no explicit reason was provided.

  Details: TC-2490

## 1.6.3-beta.4

### Patch Changes

- Updated dependencies [2a1ac15]
- Updated dependencies [2a1ac15]
  - @tinycloud/operations@0.9.0-beta.4

## 1.6.3-beta.3

### Patch Changes

- Updated dependencies [592136c]
- Updated dependencies [592136c]
- Updated dependencies [592136c]
  - @tinycloud/operations@0.9.0-beta.3

## 1.6.3-beta.2

### Patch Changes

- Updated dependencies [9ff4cf2]
  - @tinycloud/node-sdk@3.12.0-beta.2
  - @tinycloud/operations@0.8.1-beta.2

## 1.6.3-beta.1

### Patch Changes

- Updated dependencies [55d52f7]
  - @tinycloud/node-sdk@3.12.0-beta.1
  - @tinycloud/operations@0.8.1-beta.1

## 1.6.3-beta.0

### Patch Changes

- Updated dependencies [5817c2b]
  - @tinycloud/node-sdk@3.11.1-beta.0
  - @tinycloud/operations@0.8.1-beta.0

## 1.6.6

### Patch Changes

- Without `--runner`, `tinycloud feed watch` now prints each new owner response as one JSON line. Add `--once` to exit after it prints the first responses, so an agent's runtime can wake when the command finishes. A long-running `feed watch` no longer stops on its own after about a minute with no responses.
  Each line includes what the owner wrote. Treat this output as private and keep it out of shared logs. `--runner` works as before.

  [PR #936](https://github.com/TinyCloudLabs/js-sdk/pull/936)

  Details: TC-2205

  This version was published from the hotfix branch `feat/tc-2205-cli-1.6.6-hotfix` (PR #937) as the exact tarball that was checked, so its npm entry has no `gitHead` field.

- Updated dependencies
  - @tinycloud/sdk-services@3.11.1

Release record: published by Raw Publish runs 43358544813 (sdk-services) and 43360562991 (cli) from #937 at d914a90e. A stuck pre-queue Raw Publish run 43359468965 (cli, d914a90e) remains; any future enable of Raw Publish may start it, and its version-exists preflight will refuse it.

## 1.6.2

### Patch Changes

- 7062e9f: When `onboard --timeout` or `auth grant --timeout` ends with exit 8 because the owner has not answered yet, stderr now ends with one `Next:` line after the link and the "Still waiting" message. The line asks the agent only to send the owner the link in its reply now, and to run the command again when the owner next writes to it; it no longer asks for the re-run in the same reply. For a link created in this run it says to send the link above now; for a resumed wait that reached its deadline it says to send the link only if it has not been sent yet. It never claims the owner already has the link. This works best with a short `--timeout` (for example `1s`), so the pending exit is immediate and the flow continues on the owner's next message; in testing the request is not always followed, so it is a request, not a guarantee. The line names the command as it was run (with the program name `tc` or `tinycloud`) only when every part of the command line is known to be harmless: the subcommand words, a `.json` request file, and the flags `--timeout`, `--profile`, `--host`, `--json`, `--yes`, `--quiet`, `--verbose`, `--no-cache`, `--no-retry`, `--replication` with plain values. For anything else (any other flag, short flags, `--flag=value`, a code or token, a JWT-like or long value, any control character) it says `this same command` and echoes nothing from the command line. When `auth grant` reads its request from stdin (`--stdin`, `--paste`, a bare `-`, or no source) it says `this same command ... again with the same input`, because the command alone would read an empty stdin. stdout (`{"pending":{...}}`) and the exit code are unchanged, and no other exit prints the line.

  A resumed approval now completes at least one status check of OpenKey before `onboard` or `auth grant` reports it as pending, whatever the `--timeout` (a new link still exits 8 at once, with no check). Before, with `--timeout 1s` the status request was cut off after about a second, so an OpenKey answer that took 1.5 s made an approval the owner had already given read as pending (exit 8). The command can now take up to about 10 s longer than the timeout (with the 30 s collect grace, at most about 9m40s for `--timeout 9m`), and if OpenKey does not answer that first check at all it exits 6 instead of reporting the approval as pending; an approval OpenKey has already accepted (a saved result reference) keeps its earlier outcome.

  Details: TC-2360

## 1.6.2-beta.0

### Patch Changes

- 7062e9f: When `onboard --timeout` or `auth grant --timeout` ends with exit 8 because the owner has not answered yet, stderr now ends with one `Next:` line after the link and the "Still waiting" message. The line asks the agent only to send the owner the link in its reply now, and to run the command again when the owner next writes to it; it no longer asks for the re-run in the same reply. For a link created in this run it says to send the link above now; for a resumed wait that reached its deadline it says to send the link only if it has not been sent yet. It never claims the owner already has the link. This works best with a short `--timeout` (for example `1s`), so the pending exit is immediate and the flow continues on the owner's next message; in testing the request is not always followed, so it is a request, not a guarantee. The line names the command as it was run (with the program name `tc` or `tinycloud`) only when every part of the command line is known to be harmless: the subcommand words, a `.json` request file, and the flags `--timeout`, `--profile`, `--host`, `--json`, `--yes`, `--quiet`, `--verbose`, `--no-cache`, `--no-retry`, `--replication` with plain values. For anything else (any other flag, short flags, `--flag=value`, a code or token, a JWT-like or long value, any control character) it says `this same command` and echoes nothing from the command line. When `auth grant` reads its request from stdin (`--stdin`, `--paste`, a bare `-`, or no source) it says `this same command ... again with the same input`, because the command alone would read an empty stdin. stdout (`{"pending":{...}}`) and the exit code are unchanged, and no other exit prints the line.

  A resumed approval now completes at least one status check of OpenKey before `onboard` or `auth grant` reports it as pending, whatever the `--timeout` (a new link still exits 8 at once, with no check). Before, with `--timeout 1s` the status request was cut off after about a second, so an OpenKey answer that took 1.5 s made an approval the owner had already given read as pending (exit 8). The command can now take up to about 10 s longer than the timeout (with the 30 s collect grace, at most about 9m40s for `--timeout 9m`), and if OpenKey does not answer that first check at all it exits 6 instead of reporting the approval as pending; an approval OpenKey has already accepted (a saved result reference) keeps its earlier outcome.

  Details: TC-2360

## 1.6.1

### Patch Changes

- a2253b8: A login by paste now accepts the lifetime the owner chose in OpenKey, longer than 10 years included. `tc auth login --paste`, `tc auth rotate --paste` (on a profile without named keys), `tc init --paste` and `tc auth request --grant --paste` (custom `--cap`, `--permission` and `--manifest` grants) tell OpenKey the owner may choose the session lifetime (their link carries `expiryChangeable=true`), and the CLI saves the lifetime that was signed, however long, with no upper cap. It refuses only a signed lifetime of 60 seconds or less (`OPENKEY_EXPIRY_TOO_SHORT`), one that no signed message can carry (after 9999-12-31: OpenKey cannot produce it, and one presented anyway is refused as an invalid proof (`OPENKEY_PROOF_INVALID`) or as `OPENKEY_EXPIRY_UNREPRESENTABLE`, never accepted), and one that has already ended (`AUTH_EXPIRED`). The first two are refusals of an approval OpenKey already granted, so they get the same cleanup and notice as the other refusals (no saved code, no key this login created, one notice).

  Logins that do not send the opt-in keep the `--expiry` ceiling, so a longer lifetime is still refused there with `OPENKEY_EXPIRY_EXCEEDED`: the approval-request login, the device login, the prepared replica and `--keys` logins, and `tc auth request --grant --preset apps-agent --paste` (agent presets keep the 7-day agent policy: the lifetime can be shortened on the OpenKey page but not extended).

  A paste login no longer refuses before approval because `--expiry` is shorter than a live session; the check runs again on the signed lifetime when the login is saved. A long paste session makes a later, shorter scoped login on the same profile ask for `--replace-session`, which is the existing policy for replacing a live session with a shorter one.

  Details: TC-2276

- 83d1d3d: When the CLI refuses an approval OpenKey already granted (a wrong owner, a scope that does not match, a grant broader or narrower than asked, a bad proof, a signed lifetime above `--expiry`), the delegation is live even though nothing was saved, and the CLI cannot revoke it itself (a login's approval carries no revoke ability). The CLI now says so once, on stderr: the delegation's CID, until when OpenKey granted it, whether its key was deleted or still exists on this device (the delegation's CID is printed only when it looks like a CID), and where to revoke it (https://account.tinycloud.xyz/delegations). It also stops keeping what would let the refused result be used or served again:
  - `tc auth login`, `tc init`, `tc onboard`, `tc auth rotate`, `tc auth request --grant`, `tc auth login --device` and the agent grant commands drop the saved copy of a pasted short code and the pending approval request (its result key and reference) of a refused result.
  - The profile's key is deleted only when this command created it: a profile it created (which is removed again, with the previous default profile restored) or a key that exists only in memory or in the refused pending request. A key that already existed, which other grants or sessions may use, is kept.
  - `tc auth rotate` no longer touches `key.json` or the session until the approval is verified: the new key waits in memory (`--paste`) or in the pending approval request's file (mode 0600, the default flow) and is written with the new session only then. A refused rotation leaves the old key and the old login exactly as they were, and any failed rotation drops the pending request that holds the new key (and says so when the owner had already approved, adding that the current login and its key are unchanged); before, the old session was cleared and the new key written first.
  - A pasted short code that OpenKey no longer has (already used, expired or refused) now says to approve again in OpenKey, instead of telling you to re-run the same command with the same code.

  When OpenKey rejects this computer's poll of a rotation's approval request (a clock behind OpenKey's), the CLI cannot tell whether the owner approved; it then drops the request and prints a notice that says OpenKey may already have granted the approval, without claiming a CID or date.

  A refusal that only means the approval cannot be saved yet (an expired approval, a lifetime that only looks too long because this computer's clock is behind OpenKey's, a session in use, a profile changed or locked meanwhile, a replica logout) keeps the saved approval so the same command can finish it, and prints no notice. A successful login or rotation is unchanged.

  Details: TC-2363

- 4ea5add: `tc auth rotate` now says that the previous sign-in stays live until its expiry, and where to revoke it. This CLI cannot revoke the OpenKey login delegation a rotation replaces, so after a rotation that succeeded and replaced a live session it prints one line on stderr: `The previous sign-in (<CID>) stays live until <expiry> unless you have already revoked it, because this CLI cannot revoke it; revoke it at https://account.tinycloud.xyz/delegations.` The CID part is left out when the old session does not hold one, and `until it expires` stands in for an unknown date. Nothing is printed on a first login, when there was no previous session, when it had already ended, or when the rotation was refused or failed. stdout, the JSON output and exit codes are unchanged.

  Details: TC-2412

- 75c0432: The prepared OpenKey login accepts a shorter session lifetime picked on the OpenKey page instead of refusing the signed message, and saves the lifetime that was signed. A lifetime beyond the requested `--expiry` (plus 30 seconds) is still refused with `OPENKEY_EXPIRY_EXCEEDED`. The replica login now builds its node with the requested `--expiry` as the session lifetime, as the `--keys` login already did.

  Details: TC-2276

- Updated dependencies [dc48089]
- Updated dependencies [dc48089]
- Updated dependencies [3b759cf]
- Updated dependencies [75c0432]
- Updated dependencies [75c0432]
- Updated dependencies [cb0c6ce]
- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0
  - @tinycloud/sdk-services@3.11.0
  - @tinycloud/operations@0.8.0
  - @tinycloud/sdk-core@3.11.0

## 1.6.1-beta.6

### Patch Changes

- Updated dependencies [3b759cf]
  - @tinycloud/operations@0.8.0-beta.3

## 1.6.1-beta.5

### Patch Changes

- 4ea5add: `tc auth rotate` now says that the previous sign-in stays live until its expiry, and where to revoke it. This CLI cannot revoke the OpenKey login delegation a rotation replaces, so after a rotation that succeeded and replaced a live session it prints one line on stderr: `The previous sign-in (<CID>) stays live until <expiry> unless you have already revoked it, because this CLI cannot revoke it; revoke it at https://account.tinycloud.xyz/delegations.` The CID part is left out when the old session does not hold one, and `until it expires` stands in for an unknown date. Nothing is printed on a first login, when there was no previous session, when it had already ended, or when the rotation was refused or failed. stdout, the JSON output and exit codes are unchanged.

  Details: TC-2412

## 1.6.1-beta.4

### Patch Changes

- Updated dependencies [dc48089]
- Updated dependencies [dc48089]
  - @tinycloud/node-sdk@3.11.0-beta.2
  - @tinycloud/sdk-services@3.11.0-beta.2
  - @tinycloud/operations@0.7.11-beta.2
  - @tinycloud/sdk-core@3.11.0-beta.2

## 1.6.1-beta.3

### Patch Changes

- a2253b8: A login by paste now accepts the lifetime the owner chose in OpenKey, longer than 10 years included. `tc auth login --paste`, `tc auth rotate --paste` (on a profile without named keys), `tc init --paste` and `tc auth request --grant --paste` (custom `--cap`, `--permission` and `--manifest` grants) tell OpenKey the owner may choose the session lifetime (their link carries `expiryChangeable=true`), and the CLI saves the lifetime that was signed, however long, with no upper cap. It refuses only a signed lifetime of 60 seconds or less (`OPENKEY_EXPIRY_TOO_SHORT`), one that no signed message can carry (after 9999-12-31: OpenKey cannot produce it, and one presented anyway is refused as an invalid proof (`OPENKEY_PROOF_INVALID`) or as `OPENKEY_EXPIRY_UNREPRESENTABLE`, never accepted), and one that has already ended (`AUTH_EXPIRED`). The first two are refusals of an approval OpenKey already granted, so they get the same cleanup and notice as the other refusals (no saved code, no key this login created, one notice).

  Logins that do not send the opt-in keep the `--expiry` ceiling, so a longer lifetime is still refused there with `OPENKEY_EXPIRY_EXCEEDED`: the approval-request login, the device login, the prepared replica and `--keys` logins, and `tc auth request --grant --preset apps-agent --paste` (agent presets keep the 7-day agent policy: the lifetime can be shortened on the OpenKey page but not extended).

  A paste login no longer refuses before approval because `--expiry` is shorter than a live session; the check runs again on the signed lifetime when the login is saved. A long paste session makes a later, shorter scoped login on the same profile ask for `--replace-session`, which is the existing policy for replacing a live session with a shorter one.

  Details: TC-2276

## 1.6.1-beta.2

### Patch Changes

- Updated dependencies [cb0c6ce]
- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0-beta.1
  - @tinycloud/sdk-core@3.11.0-beta.1
  - @tinycloud/operations@0.7.11-beta.1

## 1.6.1-beta.1

### Patch Changes

- 83d1d3d: When the CLI refuses an approval OpenKey already granted (a wrong owner, a scope that does not match, a grant broader or narrower than asked, a bad proof, a signed lifetime above `--expiry`), the delegation is live even though nothing was saved, and the CLI cannot revoke it itself (a login's approval carries no revoke ability). The CLI now says so once, on stderr: the delegation's CID, until when OpenKey granted it, whether its key was deleted or still exists on this device (the delegation's CID is printed only when it looks like a CID), and where to revoke it (https://account.tinycloud.xyz/delegations). It also stops keeping what would let the refused result be used or served again:
  - `tc auth login`, `tc init`, `tc onboard`, `tc auth rotate`, `tc auth request --grant`, `tc auth login --device` and the agent grant commands drop the saved copy of a pasted short code and the pending approval request (its result key and reference) of a refused result.
  - The profile's key is deleted only when this command created it: a profile it created (which is removed again, with the previous default profile restored) or a key that exists only in memory or in the refused pending request. A key that already existed, which other grants or sessions may use, is kept.
  - `tc auth rotate` no longer touches `key.json` or the session until the approval is verified: the new key waits in memory (`--paste`) or in the pending approval request's file (mode 0600, the default flow) and is written with the new session only then. A refused rotation leaves the old key and the old login exactly as they were, and any failed rotation drops the pending request that holds the new key (and says so when the owner had already approved, adding that the current login and its key are unchanged); before, the old session was cleared and the new key written first.
  - A pasted short code that OpenKey no longer has (already used, expired or refused) now says to approve again in OpenKey, instead of telling you to re-run the same command with the same code.

  When OpenKey rejects this computer's poll of a rotation's approval request (a clock behind OpenKey's), the CLI cannot tell whether the owner approved; it then drops the request and prints a notice that says OpenKey may already have granted the approval, without claiming a CID or date.

  A refusal that only means the approval cannot be saved yet (an expired approval, a lifetime that only looks too long because this computer's clock is behind OpenKey's, a session in use, a profile changed or locked meanwhile, a replica logout) keeps the saved approval so the same command can finish it, and prints no notice. A successful login or rotation is unchanged.

  Details: TC-2363

## 1.6.1-beta.0

### Patch Changes

- 75c0432: The prepared OpenKey login accepts a shorter session lifetime picked on the OpenKey page instead of refusing the signed message, and saves the lifetime that was signed. A lifetime beyond the requested `--expiry` (plus 30 seconds) is still refused with `OPENKEY_EXPIRY_EXCEEDED`. The replica login now builds its node with the requested `--expiry` as the session lifetime, as the `--keys` login already did.

  Details: TC-2276

- Updated dependencies [75c0432]
- Updated dependencies [75c0432]
  - @tinycloud/node-sdk@3.11.0-beta.0
  - @tinycloud/sdk-core@3.11.0-beta.0
  - @tinycloud/operations@0.7.11-beta.0

## 1.6.0

### Minor Changes

- 10eba04: `tinycloud onboard` and `tinycloud auth grant` accept `--timeout <Ns|Nm>` (more than zero, at most 9m; anything else is a usage error, exit 2 `INVALID_TIMEOUT`; `onboard` refuses it together with `--code`) to bound the wait for the owner's OpenKey approval. Exit 8 with `{"pending":{"step","of","approvalUrl","expiresAt"}}` on stdout is not a failure: it is printed at once when a new approval link exists (so an agent can send it to the owner immediately) and again when a resumed link is still unanswered at the timeout; run the same command again. An approval the owner already gave is never reported as pending: it is collected, verified and saved, and acknowledged, even past the timeout (up to 30 s more, plus up to 3 s and local work, so `--timeout 60s` ends in about 105 s at the most for an existing account; an acknowledgement whose reply is lost is re-sent with the same id on the next run). On a new account `onboard` also bounds its wait for OpenKey to host the space by the time left of the timeout plus the 30 s grace (at least 15 s) instead of 150 s, about 90 s in all for `--timeout 60s` and at worst a little under 2 minutes, and ends with the existing `SPACE_SETUP_PENDING` (exit 1): wait a minute and run it again; the re-run continues with step 2, and if a storage command later says `Space not found`, wait and retry. `onboard` has 2 steps, `auth grant` is step 1 of 1. An expired request is exit 3 (OpenKey's HTTP 400 `invalid_request` answer for an expired request that holds no result is exit 3 and drops the saved request, so the next run makes a new request with a new link; a request approved just before its expiry is still collected, because OpenKey serves an approved result until its retention of 600 s ends, so a saved request is dropped without asking OpenKey only once it expired more than 11 minutes ago; a 400 before the link's own expiry stays exit 8 `APPROVAL_REQUEST_UNAVAILABLE`), and OpenKey being unavailable is still its own exit 8 error without the `pending` object. Without `--timeout` nothing changes.

  Details: TC-2299

### Patch Changes

- 7f81a1d: `revokeShare` on an addressed share now asks the adapter for every root the share created, the enforcement root and then the policy root, in one call, whatever `scope` says (`scope` now applies to bearer shares only). The result lists each root with what happened to it in a new `roots` field: `revoked`, or, for the policy-authority root only, `left-live` with its `expiresAt` when the adapter chose not to revoke it (`revokePolicyRoot` may now resolve `"left-live"` for that root). The share counts as revoked only when no root failed and at least one was revoked; otherwise `revokeShare` tries every root and throws the new `ShareRevocationIncompleteError` (`revoked`, `failed`), leaving the record unrevoked so a retry can finish. A `revokePolicyRoot` adapter must resolve for a root the Node already holds a revocation for. `@tinycloud/sdk-core` re-exports `ShareRevocationIncompleteError` and the new types. `tinycloud share revoke` revokes both roots, reports an incomplete revocation as `REVOCATION_INCOMPLETE`, and treats the Node's `root-revocation-irreversible` answer on a retry as already revoked.

  Details: TC-2337

- Updated dependencies [1d688b3]
- Updated dependencies [7f81a1d]
  - @tinycloud/share-envelope@1.5.0
  - @tinycloud/share-sdk@1.4.4
  - @tinycloud/sdk-core@3.10.0
  - @tinycloud/node-sdk@3.10.0
  - @tinycloud/operations@0.7.10
  - @tinycloud/sdk-services@3.8.3

## 1.6.0-beta.3

### Patch Changes

- @tinycloud/node-sdk@3.10.0-beta.3
- @tinycloud/operations@0.7.10-beta.2

## 1.6.0-beta.2

### Patch Changes

- 7f81a1d: `revokeShare` on an addressed share now asks the adapter for every root the share created, the enforcement root and then the policy root, in one call, whatever `scope` says (`scope` now applies to bearer shares only). The result lists each root with what happened to it in a new `roots` field: `revoked`, or, for the policy-authority root only, `left-live` with its `expiresAt` when the adapter chose not to revoke it (`revokePolicyRoot` may now resolve `"left-live"` for that root). The share counts as revoked only when no root failed and at least one was revoked; otherwise `revokeShare` tries every root and throws the new `ShareRevocationIncompleteError` (`revoked`, `failed`), leaving the record unrevoked so a retry can finish. A `revokePolicyRoot` adapter must resolve for a root the Node already holds a revocation for. `@tinycloud/sdk-core` re-exports `ShareRevocationIncompleteError` and the new types. `tinycloud share revoke` revokes both roots, reports an incomplete revocation as `REVOCATION_INCOMPLETE`, and treats the Node's `root-revocation-irreversible` answer on a retry as already revoked.

  Details: TC-2337

- Updated dependencies [7f81a1d]
  - @tinycloud/share-sdk@1.4.4-beta.1
  - @tinycloud/sdk-core@3.10.0-beta.2
  - @tinycloud/node-sdk@3.10.0-beta.2
  - @tinycloud/operations@0.7.10-beta.1

## 1.6.0-beta.1

### Minor Changes

- 10eba04: `tinycloud onboard` and `tinycloud auth grant` accept `--timeout <Ns|Nm>` (more than zero, at most 9m; anything else is a usage error, exit 2 `INVALID_TIMEOUT`; `onboard` refuses it together with `--code`) to bound the wait for the owner's OpenKey approval. Exit 8 with `{"pending":{"step","of","approvalUrl","expiresAt"}}` on stdout is not a failure: it is printed at once when a new approval link exists (so an agent can send it to the owner immediately) and again when a resumed link is still unanswered at the timeout; run the same command again. An approval the owner already gave is never reported as pending: it is collected, verified and saved, and acknowledged, even past the timeout (up to 30 s more, plus up to 3 s and local work, so `--timeout 60s` ends in about 105 s at the most for an existing account; an acknowledgement whose reply is lost is re-sent with the same id on the next run). On a new account `onboard` also bounds its wait for OpenKey to host the space by the time left of the timeout plus the 30 s grace (at least 15 s) instead of 150 s, about 90 s in all for `--timeout 60s` and at worst a little under 2 minutes, and ends with the existing `SPACE_SETUP_PENDING` (exit 1): wait a minute and run it again; the re-run continues with step 2, and if a storage command later says `Space not found`, wait and retry. `onboard` has 2 steps, `auth grant` is step 1 of 1. An expired request is exit 3 (OpenKey's HTTP 400 `invalid_request` answer for an expired request that holds no result is exit 3 and drops the saved request, so the next run makes a new request with a new link; a request approved just before its expiry is still collected, because OpenKey serves an approved result until its retention of 600 s ends, so a saved request is dropped without asking OpenKey only once it expired more than 11 minutes ago; a 400 before the link's own expiry stays exit 8 `APPROVAL_REQUEST_UNAVAILABLE`), and OpenKey being unavailable is still its own exit 8 error without the `pending` object. Without `--timeout` nothing changes.

  Details: TC-2299

## 1.5.3-beta.0

### Patch Changes

- Updated dependencies [1d688b3]
  - @tinycloud/share-envelope@1.5.0-beta.0
  - @tinycloud/node-sdk@3.10.0-beta.1
  - @tinycloud/sdk-core@3.10.0-beta.1
  - @tinycloud/share-sdk@1.4.4-beta.0
  - @tinycloud/operations@0.7.10-beta.0

## 1.5.2

### Patch Changes

- Print signed OpenKey approval links on their own line in login, permission approval and onboarding output so chat clients can copy the complete URL and fragment. Document the existing short-link wait/resume path and the explicit longer `--paste` fallback. Approval authority, requested scope and expiry checks are unchanged.

  Details: TC-2212

- e8d42b5: The addressed share producer (DID, email and email-domain targets) encrypts under the share's own named key `share/<shareId>` and registers the raw-byte wrapped-key digest, through the share-sdk helpers. Which addressed targets the CLI offers is unchanged.

  Details: TC-2242

- 0399647: An approval request that expired before anyone approved it no longer leaves `onboard`, `auth grant` and `auth login` in an endless loop. Production OpenKey answers a status check for an expired request with HTTP 400 `invalid_request`, which the CLI reported as exit 8 `APPROVAL_REQUEST_UNAVAILABLE` while keeping the saved request, so "exit 8, run it again" never ended. Now that answer, received after the request's own expiry for a request that holds no result, is exit 3 `APPROVAL_REQUEST_EXPIRED` and the saved request is dropped, so the next run makes a new request with a new link. The same 400 before the request's expiry still ends as exit 8 `APPROVAL_REQUEST_UNAVAILABLE` and keeps the saved request, a saved request that already holds an approved result is never dropped, and every other behaviour is unchanged. If OpenKey cannot be reached at all, an expired request still waits as before.

  Details: TC-2323

- f7639ea: An OpenKey short code is consumed the moment it is redeemed, so a run that was killed after the redeem (an agent tool's two-minute limit hit this) lost the owner's approval and the retry could only say "Delegation code not found". The redeemed delegation is now saved first, to an owner-only `pending-grant.json` in the Courier home (`pending-delegation-code.json` in the CLI profile directory), fsynced and holding public fields only. Re-running with the same code, or `courier init --resume`, finishes from that copy with no second redeem and no second approval; the record is deleted only after the grant and profile are saved (the CLI: after its login or grant commit), and an expired or wrong-key record is never installed. `courier init --resume` also accepts a profile left `awaiting-grant` beside a saved grant. Courier covers `init` with a code, and the CLI covers `--paste` for `auth login`, `init`, `auth rotate`, `auth grant` and `onboard --code`. One limit remains: the first `tc auth login --paste` on a profile with no saved key keeps its new private key only in memory until the login commits, so a kill before the commit needs a fresh approval. Nothing changes when a run is not interrupted: every message and exit code is unchanged, and no flag is added.

  Details: TC-2301

- Updated dependencies [8d278fb]
- Updated dependencies [8d278fb]
- Updated dependencies [e8d42b5]
  - @tinycloud/node-sdk@3.9.1
  - @tinycloud/sdk-core@3.9.1
  - @tinycloud/share-sdk@1.4.3
  - @tinycloud/operations@0.7.9
  - @tinycloud/sdk-services@3.8.2

## 1.5.2-beta.4

### Patch Changes

- Print signed OpenKey approval links on their own line in login, permission approval and onboarding output so chat clients can copy the complete URL and fragment. Document the existing short-link wait/resume path and the explicit longer `--paste` fallback. Approval authority, requested scope and expiry checks are unchanged.

  Details: TC-2212

## 1.5.2-beta.3

### Patch Changes

- 0399647: An approval request that expired before anyone approved it no longer leaves `onboard`, `auth grant` and `auth login` in an endless loop. Production OpenKey answers a status check for an expired request with HTTP 400 `invalid_request`, which the CLI reported as exit 8 `APPROVAL_REQUEST_UNAVAILABLE` while keeping the saved request, so "exit 8, run it again" never ended. Now that answer, received after the request's own expiry for a request that holds no result, is exit 3 `APPROVAL_REQUEST_EXPIRED` and the saved request is dropped, so the next run makes a new request with a new link. The same 400 before the request's expiry still ends as exit 8 `APPROVAL_REQUEST_UNAVAILABLE` and keeps the saved request, a saved request that already holds an approved result is never dropped, and every other behaviour is unchanged. If OpenKey cannot be reached at all, an expired request still waits as before.

  Details: TC-2323

## 1.5.2-beta.2

### Patch Changes

- f7639ea: An OpenKey short code is consumed the moment it is redeemed, so a run that was killed after the redeem (an agent tool's two-minute limit hit this) lost the owner's approval and the retry could only say "Delegation code not found". The redeemed delegation is now saved first, to an owner-only `pending-grant.json` in the Courier home (`pending-delegation-code.json` in the CLI profile directory), fsynced and holding public fields only. Re-running with the same code, or `courier init --resume`, finishes from that copy with no second redeem and no second approval; the record is deleted only after the grant and profile are saved (the CLI: after its login or grant commit), and an expired or wrong-key record is never installed. `courier init --resume` also accepts a profile left `awaiting-grant` beside a saved grant. Courier covers `init` with a code, and the CLI covers `--paste` for `auth login`, `init`, `auth rotate`, `auth grant` and `onboard --code`. One limit remains: the first `tc auth login --paste` on a profile with no saved key keeps its new private key only in memory until the login commits, so a kill before the commit needs a fresh approval. Nothing changes when a run is not interrupted: every message and exit code is unchanged, and no flag is added.

  Details: TC-2301

## 1.5.2-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.9.1-beta.1
- @tinycloud/operations@0.7.9-beta.1

## 1.5.2-beta.0

### Patch Changes

- e8d42b5: The addressed share producer (DID, email and email-domain targets) encrypts under the share's own named key `share/<shareId>` and registers the raw-byte wrapped-key digest, through the share-sdk helpers. Which addressed targets the CLI offers is unchanged.

  Details: TC-2242

- Updated dependencies [8d278fb]
- Updated dependencies [8d278fb]
- Updated dependencies [e8d42b5]
  - @tinycloud/node-sdk@3.9.1-beta.0
  - @tinycloud/sdk-core@3.9.1-beta.0
  - @tinycloud/share-sdk@1.4.3-beta.0
  - @tinycloud/operations@0.7.9-beta.0

## 1.5.1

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
- Updated dependencies [853774e]
- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.9.0
  - @tinycloud/sdk-core@3.9.0
  - @tinycloud/share-envelope@1.4.1
  - @tinycloud/share-sdk@1.4.2
  - @tinycloud/operations@0.7.8
  - @tinycloud/sdk-services@3.8.1

## 1.5.1-beta.7

### Patch Changes

- Updated dependencies [b0da170]
  - @tinycloud/share-envelope@1.4.1-beta.1
  - @tinycloud/node-sdk@3.9.0-beta.8
  - @tinycloud/sdk-core@3.9.0-beta.8
  - @tinycloud/share-sdk@1.4.2-beta.2
  - @tinycloud/operations@0.7.8-beta.7

## 1.5.1-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.9.0-beta.6
- @tinycloud/operations@0.7.8-beta.6

## 1.5.1-beta.5

### Patch Changes

- Updated dependencies [9758dfd]
  - @tinycloud/sdk-core@3.9.0-beta.5
  - @tinycloud/node-sdk@3.9.0-beta.5
  - @tinycloud/operations@0.7.8-beta.5

## 1.5.1-beta.4

### Patch Changes

- a9bc978: The SDK can acquire a `tinycloud.email-held/v1` credential from the witness, for a caller that opts in per call. Nothing is enabled by default: the held profile stays disabled, and a call without `allowHeldProfile: true` is refused `PROFILE_UNAVAILABLE` before any request. `@tinycloud/node-sdk`: `acquireEmailProof`, `requestEmailProofCode` and `completeEmailProof` take `allowHeldProfile: true`; the holder is a canonical `did:pkh:eip155:1` (EIP-55) account with `EIP191`; the address is trimmed, refused if non-ASCII, lowercased and checked against the witness's rules (`ADDRESS_INVALID` before any request); the account binding the witness serves is checked against the SDK's own values before the wallet is asked to sign; the result is verified with the held verifier against the pinned issuer and cross-checked against the request. New public error code `CLIENT_CLOCK_SKEW` (not recoverable; default message "Your device clock is more than 5 minutes behind. Correct it and try again."): a device clock more than 5 minutes behind the witness is refused after the create call and before the code is mailed. `DESCRIPTOR_MISMATCH` and `UNSUPPORTED_VERSION` from the witness map to `PROFILE_UNAVAILABLE`. `EmailProofResult.verified` is now the ticket or the held verifier's result (`isTicketEmailProofResult` narrows it), and `EMAIL_PROOF_PINS` is exported from `@tinycloud/node-sdk/credentials`. `@tinycloud/sdk-core`: the credential descriptor and holder binding accept the held account shape next to the ticket shape (`AccountHolderBinding`, `TicketHolderBinding`, `ACCOUNT_HOLDER_BINDING_DOMAIN`). `@tinycloud/web-sdk`: `createAccountHolderSigner` signs only an exact held account binding for its own account and refuses any other bytes with `HOLDER_INVALID` before the wallet is called; `acquireHeldCredential` takes `allowHeldProfile`, checks that the issuer policy accepts the pinned issuer and reads the member's storage strictly before any request (a failed read is `OFFLINE`), and stores at `max(client time, credential iat)`. `@tinycloud/courier` stores ticket credentials only (a held result is refused there).

  Only the email-proof functions (and the held source that forwards their `allowHeldProfile: true`) reach the held profile. `OpenCredentialsHttpTransport` (constructor option) and `interpretCredentialFlow` (input) refuse an account-bound descriptor with `UNSUPPORTED_PROFILE`, before any request, unless called with `allowAccountSubject: true`. That is a public option of both; the SDK's own callers pass it only for the held profile, after the per-call opt-in was accepted. The `CredentialsService` operations (`acquire`, `ensure`, `verify`) refuse a held requirement or descriptor with `UNSUPPORTED_PROFILE` and `publishEmailShareV3` refuses it; `validateCredentialFlowDescriptor` stays shape-only. A held request that stopped after a failed wallet prompt (`SIGNATURE_REJECTED`, recoverable, the pending kept) or a failed notice (`ISSUER_UNAVAILABLE`) is retried with the same pending: the SDK reads the binding again and checks it, does not ask the wallet again after the signature was accepted, and mails no second code. On the retry the `jti` of the binding is format-checked only (contract addendum A3): a witness that serves a different `jti` is detected only when the credential disagrees with it, after the notice was sent. The file pending store persists a held request's non-secret `serverExpiresAt` (a ticket file is unchanged) and adds no other secret. `HELD_ACCOUNT_BINDING_PINS` (exported from `@tinycloud/node-sdk/credentials`) holds the static fields of the account binding; the create request, the binding checks and the web-sdk account signer all use it, and the signer refuses a binding with free text in any field. In `@tinycloud/web-sdk` the account signer copies its input once and decodes it strictly (a byte-order mark is refused); a cache miss without the opt-in is `PROFILE_UNAVAILABLE`. `email-publish-v3` refuses a descriptor that is not a ticket descriptor.

  Details: TC-2254

- Updated dependencies [a9bc978]
  - @tinycloud/sdk-core@3.9.0-beta.4
  - @tinycloud/node-sdk@3.9.0-beta.4
  - @tinycloud/operations@0.7.8-beta.4

## 1.5.1-beta.3

### Patch Changes

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
  - @tinycloud/node-sdk@3.9.0-beta.3
  - @tinycloud/sdk-core@3.9.0-beta.3
  - @tinycloud/operations@0.7.8-beta.3

## 1.5.1-beta.2

### Patch Changes

- Updated dependencies [853774e]
  - @tinycloud/share-sdk@1.4.2-beta.1
  - @tinycloud/node-sdk@3.8.1-beta.2
  - @tinycloud/sdk-core@3.8.1-beta.2
  - @tinycloud/operations@0.7.8-beta.2

## 1.5.1-beta.1

### Patch Changes

- Updated dependencies [5e47629]
  - @tinycloud/share-envelope@1.4.1-beta.0
  - @tinycloud/node-sdk@3.8.1-beta.1
  - @tinycloud/sdk-core@3.8.1-beta.1
  - @tinycloud/share-sdk@1.4.2-beta.0
  - @tinycloud/operations@0.7.8-beta.1

## 1.5.1-beta.0

### Patch Changes

- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.8.1-beta.0
  - @tinycloud/operations@0.7.8-beta.0

## 1.5.0

### Minor Changes

- e740a6d: From a delegate (agent) profile, `tc delegation list --granted` lists the delegations that profile's own key issued (every page, each with its `status`, sorted by delegation ID rather than by date), and `tc delegation revoke <cid>` revokes one of them with a revocation signed by that key, so the profile doesn't need a revoke grant from its owner. Revoking one that's already revoked also succeeds. A delegation the key didn't issue is refused with the node's message (exit 5). A node that can't list issued delegations yet answers `ISSUED_DELEGATIONS_UNAVAILABLE` (exit 7). Owner profiles are unchanged.

  Details: TC-2132

- 0f7a069: `tc kv put --if-none-match '*'` creates a key only when it is absent and reports an existing key as a refused write.

  Details: TC-2049

- 15080ed: `tc auth login --keys <folder>` (local-key or OpenKey sign-in) also grants named-key create and decrypt on keys below the folder, and `tc keys ensure|encrypt|decrypt` use them. Node SDK: `additionalRawAbilities` adds top-level resource abilities to the sign-in request.

  Details: TC-2034

- 68f276f: `tinycloud onboard` sets up a computer to act for its owner: it creates the profile (the default one unless `--profile` or `TC_PROFILE` names another), then asks for two OpenKey approvals, each for 30 days. The first signs the owner in, or lets them create an account, and grants read and write on their `applications` space. The second grants read-only `spaces/` and `applications/` in their `account` space. Each run does the next approval and never waits: it prints JSON with the approval link and exits 8, and the next run takes the code OpenKey shows with `--code`. It exits 0 with `"onboarded": true` once both are granted, and again on every later run until they expire. The `tc-cli` skill describes it under "Sign in".

  Details: TC-2168

- 8398c72: Add `tc secrets run NAME... [--map NAME=ENV_VAR] -- <command> [args...]`: it reads the named secrets as `tc secrets get` does and starts the command directly, without a shell, with the values only in its environment. If a secret cannot be read, the command does not start and tc exits as `get` would. tc exits with the command's exit code or signal, passes SIGINT, SIGTERM, SIGHUP and SIGQUIT on to it (except SIGINT, SIGQUIT and SIGHUP when tc runs in a terminal's foreground, since the terminal sends those to the command already), and exits 127 or 126 when the command isn't found or can't be run. tc doesn't pass its own `TC_PRIVATE_KEY` to the command. The command, and anything it starts, still receives the values and can print or pass them on.

  Details: TC-2093

- 19048ec: Add immutable, signed OpenKey approval-request links using the shared `/a/<id>#v=4&k=<key>&c=<sealedBodyCid>` grammar. Requests default to one hour, are capped at 24 hours, and use repeatable non-consuming reads. Validate the sealed issuer, target Ed25519 key, and P-256 result encryption key without changing existing login, share, or courier links.

  Use these short requests for browser approval in the CLI and onboarding. Recover the encrypted result through repeatable requester-authenticated fetches, verify the signed authority, and durably save the profile and stable ACK intent before acknowledgement. Explicit manual paste remains available with the existing return-code contract.

  Bind agent-grant approvals to the exact prepared request. Durably retain the verified child grant, command output, history, and signed-parent/ACK binding before acknowledgement, so retries recover the saved result rather than issuing another grant.

  Keep the existing seven-day default for normal OpenKey requests and explicit 30-day onboarding. Complete saved approvals after delivery retention ends, clear pending request credentials on logout, and document the automatic wait-and-resume flow.

  Details: TC-2212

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

- 8c24574: Make `tinycloud` the preferred CLI command and rename the core skill to `tinycloud-cli`. Keep `tc` as a deprecated compatibility alias at the same entry, with identical commands, flags, exit codes, and stdout. Invoking the alias through a POSIX executable link emits one deprecation notice on stderr; existing scripts and piped JSON keep working.

  Details: TC-2202

### Patch Changes

- 73b4604: The `tinycloud-cli` skill, the MCP skill and both READMEs now describe one agent setup path: start at https://agents.tinycloud.xyz/onboarding, sign in with `tinycloud onboard`, and ask for more access with `tinycloud auth request ... --grant --paste`. Agent guides use Node.js 22.20 or later.

  Details: TC-2239

- ac50932: Show the account site delegation page when an OpenKey profile cannot complete a CLI revocation.

  Details: TC-2005

- 90941f8: `tc auth login --method openkey --keys <folder>` works together with replication prefixes: one OpenKey approval covers the replica request and the folder's key row.

  Details: TC-2034

- 09d7ae1: `tinycloud auth login --method openkey` on a profile that does not exist now creates a key-only profile (a local key, as `init --key-only` does) and continues into the login, instead of failing with `PROFILE_NOT_FOUND`. Nothing is granted until the owner approves; abandoning the login leaves a key-only profile with no session. `auth logout` on a missing profile still fails and creates nothing.

  Details: TC-2212

- 3cb038a: `tinycloud onboard` says its first grant lets the agent read, change and delete apps' data. The grant already included delete; the text now names it.

  Details: TC-2168

- 1d21328: `tinycloud onboard` now also grants SQL read and write of apps' database rows on the applications space, under the same approval as files, so apps such as Health Log can read and write rows without a second approval.

  Details: TC-2178

- 5a7cf08: `tinycloud share notify` and `tinycloud share publish --notify` send invitation emails again.

  Details: TC-2177

- 30da240: Share publishing can create a short link from the signed full policy link when the publish result has no separate delivery material. JSON output keeps link details redacted.

  Details: TC-1737

- 177856d: `builtin:share-publishing` now also asks for decrypt on the account's own default key when signing in with `--paste`, so that profile can create email-addressed shares. `--device` sign-in and `enable share` still request it without that entry; an email share from a device sign-in says to run `tc auth login --paste --manifest builtin:share-publishing`.

  Details: TC-2177

- 812a818: Publish new CLI email shares as signed V3 Policy/v2 envelopes inside current v4 Share link records, with a unique exact `default/share/<shareId>` encryption key, a path-bound policy, and a committed email credential requirement. The `builtin:share-publishing` paste approval requests decrypt only for the owner's default-network `share/` prefix; device authorization and `enable share` omit decrypt. Existing V2 envelopes retain their read path.

  Details: TC-2177

- 406ec01: Add a one-prompt guided start with persisted chat discovery, explicit selection, and signed invitation links. Support same-owner agents, anyone holding the link, and named Courier keys or verified paired handles through a participating issuer's scoped KV pairing relay. Bind joins and durable winning claims to the intended session; keep existing manual pairing guards and restrict guided peer grants to one thread. Email recipient identifiers are refused rather than treated as verified names.

  Explicitly supplied empty invitation links, including positional links, are refused before chat discovery or creation; they cannot create or activate a fallback session.

  Details: TC-1543

- c59163b: Temporarily refuse exact-email share publication with UNAVAILABLE (exit 4) before reading inputs or credential files or reaching publication services. Domain, DID and anyone targets, and notification of existing shares, keep their existing behavior. Do not fall back to a network-wide email policy when the node refuses path-bound registration.

  Details: TC-2202

- aa4c782: Temporarily refuse domain and DID addressed share publication with UNAVAILABLE (exit 4), first in the share authority adapter, before authentication, profile or key access, or any request. Anyone (link) shares are unchanged, and email-addressed publication is refused as before. Sharing to an email address, domain or DID isn't available in this release; link shares are.

  Details: TC-2242

- Updated dependencies [15080ed]
- Updated dependencies [32ed899]
- Updated dependencies [49f3665]
- Updated dependencies [20a872e]
- Updated dependencies [479205d]
- Updated dependencies [19048ec]
- Updated dependencies [92e4bd0]
- Updated dependencies [e740a6d]
- Updated dependencies [c541786]
- Updated dependencies [e839be0]
- Updated dependencies [e424ba9]
- Updated dependencies [812a818]
- Updated dependencies [0b024c2]
- Updated dependencies [1fc87b6]
- Updated dependencies [7b22f61]
- Updated dependencies [4a19c47]
- Updated dependencies [5d9d314]
- Updated dependencies [44c439a]
- Updated dependencies [2789240]
- Updated dependencies [f167805]
- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
- Updated dependencies [812a818]
- Updated dependencies [3daddbb]
- Updated dependencies [a83e55c]
  - @tinycloud/node-sdk@3.8.0
  - @tinycloud/sdk-core@3.8.0
  - @tinycloud/share-envelope@1.4.0
  - @tinycloud/sdk-services@3.8.0
  - @tinycloud/share-sdk@1.4.1
  - @tinycloud/operations@0.7.7

## 1.5.0-beta.36

### Patch Changes

- aa4c782: Temporarily refuse domain and DID addressed share publication with UNAVAILABLE (exit 4), first in the share authority adapter, before authentication, profile or key access, or any request. Anyone (link) shares are unchanged, and email-addressed publication is refused as before. Sharing to an email address, domain or DID isn't available in this release; link shares are.

  Details: TC-2242

## 1.5.0-beta.35

### Patch Changes

- Updated dependencies [e839be0]
  - @tinycloud/share-sdk@1.4.1-beta.4
  - @tinycloud/node-sdk@3.8.0-beta.23
  - @tinycloud/sdk-core@3.8.0-beta.23
  - @tinycloud/operations@0.7.7-beta.22

## 1.5.0-beta.34

### Patch Changes

- c59163b: Temporarily refuse exact-email share publication with UNAVAILABLE (exit 4) before reading inputs or credential files or reaching publication services. Domain, DID and anyone targets, and notification of existing shares, keep their existing behavior. Do not fall back to a network-wide email policy when the node refuses path-bound registration.

  Details: TC-2202

## 1.5.0-beta.33

### Patch Changes

- 09d7ae1: `tinycloud auth login --method openkey` on a profile that does not exist now creates a key-only profile (a local key, as `init --key-only` does) and continues into the login, instead of failing with `PROFILE_NOT_FOUND`. Nothing is granted until the owner approves; abandoning the login leaves a key-only profile with no session. `auth logout` on a missing profile still fails and creates nothing.

  Details: TC-2212

## 1.5.0-beta.32

### Minor Changes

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

### Patch Changes

- Updated dependencies [a83e55c]
  - @tinycloud/sdk-services@3.8.0-beta.22
  - @tinycloud/node-sdk@3.8.0-beta.22
  - @tinycloud/operations@0.7.7-beta.21
  - @tinycloud/sdk-core@3.8.0-beta.22

## 1.5.0-beta.31

### Patch Changes

- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
  - @tinycloud/sdk-core@3.8.0-beta.21
  - @tinycloud/node-sdk@3.8.0-beta.21
  - @tinycloud/operations@0.7.7-beta.20

## 1.5.0-beta.30

### Patch Changes

- 73b4604: The `tinycloud-cli` skill, the MCP skill and both READMEs now describe one agent setup path: start at https://agents.tinycloud.xyz/onboarding, sign in with `tinycloud onboard`, and ask for more access with `tinycloud auth request ... --grant --paste`. Agent guides use Node.js 22.20 or later.

  Details: TC-2239

## 1.5.0-beta.29

### Minor Changes

- 8c24574: Make `tinycloud` the preferred CLI command and rename the core skill to `tinycloud-cli`. Keep `tc` as a deprecated compatibility alias at the same entry, with identical commands, flags, exit codes, and stdout. Invoking the alias through a POSIX executable link emits one deprecation notice on stderr; existing scripts and piped JSON keep working.

  Details: TC-2202

### Patch Changes

- Updated dependencies [e424ba9]
  - @tinycloud/node-sdk@3.8.0-beta.20
  - @tinycloud/sdk-core@3.8.0-beta.20
  - @tinycloud/operations@0.7.7-beta.19

## 1.5.0-beta.28

### Minor Changes

- 19048ec: Add immutable, signed OpenKey approval-request links using the shared `/a/<id>#v=4&k=<key>&c=<sealedBodyCid>` grammar. Requests default to one hour, are capped at 24 hours, and use repeatable non-consuming reads. Validate the sealed issuer, target Ed25519 key, and P-256 result encryption key without changing existing login, share, or courier links.

  Use these short requests for browser approval in the CLI and onboarding. Recover the encrypted result through repeatable requester-authenticated fetches, verify the signed authority, and durably save the profile and stable ACK intent before acknowledgement. Explicit manual paste remains available with the existing return-code contract.

  Bind agent-grant approvals to the exact prepared request. Durably retain the verified child grant, command output, history, and signed-parent/ACK binding before acknowledgement, so retries recover the saved result rather than issuing another grant.

  Keep the existing seven-day default for normal OpenKey requests and explicit 30-day onboarding. Complete saved approvals after delivery retention ends, clear pending request credentials on logout, and document the automatic wait-and-resume flow.

  Details: TC-2212

### Patch Changes

- Updated dependencies [19048ec]
  - @tinycloud/share-envelope@1.4.0-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.19
  - @tinycloud/sdk-core@3.8.0-beta.19
  - @tinycloud/share-sdk@1.4.1-beta.3
  - @tinycloud/operations@0.7.7-beta.18

## 1.5.0-beta.27

### Minor Changes

- 3daddbb: Add the shared SQLite Home feed protocol and CLI commands for owner-provisioned agent connections, card publishing, durable responses, acknowledgements, outcomes, and external runtime handoff. Hook readiness and logical database notifications drive response reconciliation. Feed watch uses a durable local SQLite handoff ledger with explicit saved, delivered, and handling states, and supports Bun or Node.js 22.13+.

  Support versioned private response payloads saved atomically with their headers and read explicitly through the existing response database authority. Default response notifications and durable handoff copies include only allowlisted headers and payload metadata.

  Add opt-in `redactErrors` to SQL query, execute, and batch calls so private response operations receive static errors with known codes and HTTP status before ordinary service-error delivery. Calls without the option retain their existing error details.

  Add explicit outbound feed messages without changing card decisions or owner-private state. Messages share immutable response identities, atomic private payloads, and notification-safe handoff. Exact-identity handling reads retain historical acknowledgement and outcome receipts after later answers or messages.

  Feed listeners cancel pending response queries on caller abort and stop cleanly for expected cancellation while preserving unrelated query failures.

  Refresh the generated MCP skill coverage for the Commander-owned feed commands; no MCP tools are added.

  Details: TC-2205

### Patch Changes

- Updated dependencies [3daddbb]
  - @tinycloud/sdk-services@3.8.0-beta.18
  - @tinycloud/node-sdk@3.8.0-beta.18
  - @tinycloud/operations@0.7.7-beta.17
  - @tinycloud/sdk-core@3.8.0-beta.18

## 1.5.0-beta.26

### Patch Changes

- Updated dependencies [0b024c2]
  - @tinycloud/share-sdk@1.4.1-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.17
  - @tinycloud/sdk-core@3.8.0-beta.17
  - @tinycloud/operations@0.7.7-beta.16

## 1.5.0-beta.25

### Patch Changes

- 406ec01: Add a one-prompt guided start with persisted chat discovery, explicit selection, and signed invitation links. Support same-owner agents, anyone holding the link, and named Courier keys or verified paired handles through a participating issuer's scoped KV pairing relay. Bind joins and durable winning claims to the intended session; keep existing manual pairing guards and restrict guided peer grants to one thread. Email recipient identifiers are refused rather than treated as verified names.

  Explicitly supplied empty invitation links, including positional links, are refused before chat discovery or creation; they cannot create or activate a fallback session.

  Details: TC-1543

## 1.5.0-beta.24

### Patch Changes

- 812a818: Publish new CLI email shares as signed V3 Policy/v2 envelopes inside current v4 Share link records, with a unique exact `default/share/<shareId>` encryption key, a path-bound policy, and a committed email credential requirement. The `builtin:share-publishing` paste approval requests decrypt only for the owner's default-network `share/` prefix; device authorization and `enable share` omit decrypt. Existing V2 envelopes retain their read path.

  Details: TC-2177

- Updated dependencies [812a818]
- Updated dependencies [812a818]
  - @tinycloud/node-sdk@3.8.0-beta.16
  - @tinycloud/sdk-core@3.8.0-beta.16
  - @tinycloud/sdk-services@3.8.0-beta.16
  - @tinycloud/share-envelope@1.3.1-beta.1
  - @tinycloud/share-sdk@1.4.1-beta.1
  - @tinycloud/operations@0.7.7-beta.15

## 1.5.0-beta.23

### Patch Changes

- 3cb038a: `tinycloud onboard` says its first grant lets the agent read, change and delete apps' data. The grant already included delete; the text now names it.

  Details: TC-2168

## 1.5.0-beta.22

### Patch Changes

- 1d21328: `tinycloud onboard` now also grants SQL read and write of apps' database rows on the applications space, under the same approval as files, so apps such as Health Log can read and write rows without a second approval.

  Details: TC-2178

- 177856d: `builtin:share-publishing` now also asks for decrypt on the account's own default key when signing in with `--paste`, so that profile can create email-addressed shares. `--device` sign-in and `enable share` still request it without that entry; an email share from a device sign-in says to run `tc auth login --paste --manifest builtin:share-publishing`.

  Details: TC-2177

## 1.5.0-beta.21

### Patch Changes

- 5a7cf08: `tinycloud share notify` and `tinycloud share publish --notify` send invitation emails again.

  Details: TC-2177

## 1.5.0-beta.20

### Minor Changes

- 68f276f: `tinycloud onboard` sets up a computer to act for its owner: it creates the profile (the default one unless `--profile` or `TC_PROFILE` names another), then asks for two OpenKey approvals, each for 30 days. The first signs the owner in, or lets them create an account, and grants read and write on their `applications` space. The second grants read-only `spaces/` and `applications/` in their `account` space. Each run does the next approval and never waits: it prints JSON with the approval link and exits 8, and the next run takes the code OpenKey shows with `--code`. It exits 0 with `"onboarded": true` once both are granted, and again on every later run until they expire. The `tc-cli` skill describes it under "Sign in".

  Details: TC-2168

## 1.5.0-beta.19

### Patch Changes

- Updated dependencies [f167805]
  - @tinycloud/sdk-core@3.8.0-beta.15
  - @tinycloud/node-sdk@3.8.0-beta.15
  - @tinycloud/operations@0.7.7-beta.14

## 1.5.0-beta.18

### Minor Changes

- e740a6d: From a delegate (agent) profile, `tc delegation list --granted` lists the delegations that profile's own key issued (every page, each with its `status`, sorted by delegation ID rather than by date), and `tc delegation revoke <cid>` revokes one of them with a revocation signed by that key, so the profile doesn't need a revoke grant from its owner. Revoking one that's already revoked also succeeds. A delegation the key didn't issue is refused with the node's message (exit 5). A node that can't list issued delegations yet answers `ISSUED_DELEGATIONS_UNAVAILABLE` (exit 7). Owner profiles are unchanged.

  Details: TC-2132

### Patch Changes

- Updated dependencies [49f3665]
- Updated dependencies [e740a6d]
  - @tinycloud/sdk-core@3.8.0-beta.14
  - @tinycloud/node-sdk@3.8.0-beta.14
  - @tinycloud/operations@0.7.7-beta.13

## 1.5.0-beta.17

### Patch Changes

- Updated dependencies [32ed899]
  - @tinycloud/node-sdk@3.8.0-beta.13
  - @tinycloud/operations@0.7.7-beta.12

## 1.5.0-beta.16

### Patch Changes

- Updated dependencies [5d9d314]
  - @tinycloud/node-sdk@3.8.0-beta.11
  - @tinycloud/operations@0.7.7-beta.11

## 1.5.0-beta.15

### Patch Changes

- Updated dependencies [20a872e]
  - @tinycloud/node-sdk@3.8.0-beta.10
  - @tinycloud/operations@0.7.7-beta.10

## 1.5.0-beta.14

### Patch Changes

- Updated dependencies [92e4bd0]
  - @tinycloud/sdk-services@3.8.0-beta.9
  - @tinycloud/node-sdk@3.8.0-beta.9
  - @tinycloud/operations@0.7.7-beta.9
  - @tinycloud/sdk-core@3.8.0-beta.9

## 1.5.0-beta.13

### Minor Changes

- 8398c72: Add `tc secrets run NAME... [--map NAME=ENV_VAR] -- <command> [args...]`: it reads the named secrets as `tc secrets get` does and starts the command directly, without a shell, with the values only in its environment. If a secret cannot be read, the command does not start and tc exits as `get` would. tc exits with the command's exit code or signal, passes SIGINT, SIGTERM, SIGHUP and SIGQUIT on to it (except SIGINT, SIGQUIT and SIGHUP when tc runs in a terminal's foreground, since the terminal sends those to the command already), and exits 127 or 126 when the command isn't found or can't be run. tc doesn't pass its own `TC_PRIVATE_KEY` to the command. The command, and anything it starts, still receives the values and can print or pass them on.

  Details: TC-2093

## 1.5.0-beta.12

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.7
- @tinycloud/operations@0.7.7-beta.8

## 1.5.0-beta.11

### Patch Changes

- Updated dependencies [479205d]
  - @tinycloud/node-sdk@3.8.0-beta.6
  - @tinycloud/operations@0.7.7-beta.7

## 1.5.0-beta.10

### Patch Changes

- Updated dependencies [44c439a]
  - @tinycloud/sdk-core@3.8.0-beta.5
  - @tinycloud/node-sdk@3.8.0-beta.5
  - @tinycloud/operations@0.7.7-beta.6

## 1.5.0-beta.9

### Patch Changes

- Updated dependencies [c541786]
  - @tinycloud/sdk-core@3.8.0-beta.4
  - @tinycloud/node-sdk@3.8.0-beta.4
  - @tinycloud/operations@0.7.7-beta.5

## 1.5.0-beta.8

### Patch Changes

- Updated dependencies [1fc87b6]
  - @tinycloud/operations@0.7.7-beta.4

## 1.5.0-beta.7

### Patch Changes

- Updated dependencies [7b22f61]
  - @tinycloud/share-envelope@1.3.1-beta.0
  - @tinycloud/sdk-core@3.8.0-beta.3
  - @tinycloud/share-sdk@1.4.1-beta.0
  - @tinycloud/node-sdk@3.8.0-beta.3
  - @tinycloud/operations@0.7.7-beta.3

## 1.5.0-beta.6

### Patch Changes

- Updated dependencies [4a19c47]
  - @tinycloud/sdk-services@3.8.0-beta.2
  - @tinycloud/sdk-core@3.8.0-beta.2
  - @tinycloud/node-sdk@3.8.0-beta.2
  - @tinycloud/operations@0.7.7-beta.2

## 1.5.0-beta.5

### Patch Changes

- ac50932: Show the account site delegation page when an OpenKey profile cannot complete a CLI revocation.

  Details: TC-2005

## 1.5.0-beta.4

### Patch Changes

- 30da240: Share publishing can create a short link from the signed full policy link when the publish result has no separate delivery material. JSON output keeps link details redacted.

  Details: TC-1737

## 1.5.0-beta.3

### Patch Changes

- Updated dependencies [2789240]
  - @tinycloud/sdk-services@3.8.0-beta.1
  - @tinycloud/sdk-core@3.8.0-beta.1
  - @tinycloud/node-sdk@3.8.0-beta.1
  - @tinycloud/operations@0.7.7-beta.1

## 1.5.0-beta.2

### Minor Changes

- 0f7a069: `tc kv put --if-none-match '*'` creates a key only when it is absent and reports an existing key as a refused write.

  Details: TC-2049

## 1.5.0-beta.1

### Patch Changes

- 90941f8: `tc auth login --method openkey --keys <folder>` works together with replication prefixes: one OpenKey approval covers the replica request and the folder's key row.

  Details: TC-2034

## 1.5.0-beta.0

### Minor Changes

- 15080ed: `tc auth login --keys <folder>` (local-key or OpenKey sign-in) also grants named-key create and decrypt on keys below the folder, and `tc keys ensure|encrypt|decrypt` use them. Node SDK: `additionalRawAbilities` adds top-level resource abilities to the sign-in request.

  Details: TC-2034

### Patch Changes

- Updated dependencies [15080ed]
  - @tinycloud/node-sdk@3.8.0-beta.0
  - @tinycloud/operations@0.7.7-beta.0

## 1.4.0

### Minor Changes

- a0d8b94: `tc share` creates and reads `v=4` links.
  - An addressed share of 120 seconds to 30 days gets a short link from the links API, created with a header signed by the publishing profile's key; the content key stays in the link's fragment and is never sent to the API. Any other lifetime gets the full link, and past 30 days the CLI prints a warning on stderr and `--json` adds `linkNotice`. If the API refuses a request or cannot be reached, the publish still succeeds with the full link and a notice (stderr and `linkNotice`).
  - `--full-link` prints the full link. The `--long-link` flag is removed, and `shortLinkError` in `--json` is `linkNotice`.
  - One limit for every link: 64 KiB of sealed envelope. The CLI computes the largest the envelope can be before it writes anything (location record, upload, policy registration). A share over the limit stops with `MAX_BYTES_EXCEEDED` (exit 7) and no link of either form is made. If the sealed envelope is over the limit after the policy is registered, the CLI revokes the owner roots, deletes the uploaded file and names what cannot be removed.
  - `tc share unlink <id>` deletes a share's short link with a request signed by the publishing key. `tc share revoke <id>` revokes the share only; its JSON no longer has a `shortLink` field.
  - Sender history keeps the link text the publish printed, and `tc share show <id> --reveal-link` prints it. The `.short-link.json` records in the owner's space are no longer read or written; existing ones are left in place.
  - `tc share receive` and `tc share inspect` read short and full `v=4` links. `#v=3` and inline `#v=2` links are not accepted.
  - Invitation emails carry only a short link. `--notify` and `tc share notify` stop with `UNAVAILABLE`, before publishing or sending anything, until the services that send the emails accept short links.

  Links made by CLI 1.3.x and inline links stop opening when the Share viewer deploys. Do not release before the deploy window for the links API, witness, node and Share web.

  Details: TC-1737

### Patch Changes

- Updated dependencies [c142537]
- Updated dependencies [4c3d073]
- Updated dependencies [279c8e9]
- Updated dependencies [71fa087]
- Updated dependencies [60b79d0]
- Updated dependencies [60b79d0]
- Updated dependencies [20bc8d1]
- Updated dependencies [147bb78]
  - @tinycloud/sdk-services@3.7.0
  - @tinycloud/node-sdk@3.7.0
  - @tinycloud/sdk-core@3.7.0
  - @tinycloud/share-envelope@1.3.0
  - @tinycloud/share-sdk@1.4.0
  - @tinycloud/operations@0.7.6

## 1.4.0-beta.4

### Patch Changes

- Updated dependencies [c142537]
- Updated dependencies [4c3d073]
  - @tinycloud/sdk-services@3.7.0-beta.4
  - @tinycloud/node-sdk@3.7.0-beta.4
  - @tinycloud/operations@0.7.6-beta.4
  - @tinycloud/sdk-core@3.7.0-beta.4

## 1.4.0-beta.3

### Patch Changes

- Updated dependencies [279c8e9]
  - @tinycloud/node-sdk@3.7.0-beta.3
  - @tinycloud/sdk-services@3.7.0-beta.3
  - @tinycloud/operations@0.7.6-beta.3
  - @tinycloud/sdk-core@3.7.0-beta.3

## 1.4.0-beta.2

### Patch Changes

- Updated dependencies [147bb78]
  - @tinycloud/node-sdk@3.7.0-beta.2
  - @tinycloud/sdk-services@3.7.0-beta.2
  - @tinycloud/operations@0.7.6-beta.2
  - @tinycloud/sdk-core@3.7.0-beta.2

## 1.4.0-beta.1

### Minor Changes

- a0d8b94: `tc share` creates and reads `v=4` links.
  - An addressed share of 120 seconds to 30 days gets a short link from the links API, created with a header signed by the publishing profile's key; the content key stays in the link's fragment and is never sent to the API. Any other lifetime gets the full link, and past 30 days the CLI prints a warning on stderr and `--json` adds `linkNotice`. If the API refuses a request or cannot be reached, the publish still succeeds with the full link and a notice (stderr and `linkNotice`).
  - `--full-link` prints the full link. The `--long-link` flag is removed, and `shortLinkError` in `--json` is `linkNotice`.
  - One limit for every link: 64 KiB of sealed envelope. The CLI computes the largest the envelope can be before it writes anything (location record, upload, policy registration). A share over the limit stops with `MAX_BYTES_EXCEEDED` (exit 7) and no link of either form is made. If the sealed envelope is over the limit after the policy is registered, the CLI revokes the owner roots, deletes the uploaded file and names what cannot be removed.
  - `tc share unlink <id>` deletes a share's short link with a request signed by the publishing key. `tc share revoke <id>` revokes the share only; its JSON no longer has a `shortLink` field.
  - Sender history keeps the link text the publish printed, and `tc share show <id> --reveal-link` prints it. The `.short-link.json` records in the owner's space are no longer read or written; existing ones are left in place.
  - `tc share receive` and `tc share inspect` read short and full `v=4` links. `#v=3` and inline `#v=2` links are not accepted.
  - Invitation emails carry only a short link. `--notify` and `tc share notify` stop with `UNAVAILABLE`, before publishing or sending anything, until the services that send the emails accept short links.

  Links made by CLI 1.3.x and inline links stop opening when the Share viewer deploys. Do not release before the deploy window for the links API, witness, node and Share web.

  Details: TC-1737

### Patch Changes

- Updated dependencies [71fa087]
- Updated dependencies [60b79d0]
- Updated dependencies [60b79d0]
- Updated dependencies [20bc8d1]
  - @tinycloud/node-sdk@3.7.0-beta.1
  - @tinycloud/sdk-core@3.7.0-beta.1
  - @tinycloud/share-envelope@1.3.0-beta.0
  - @tinycloud/share-sdk@1.4.0-beta.0
  - @tinycloud/operations@0.7.6-beta.1

## 1.3.7-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.6.2-beta.0
- @tinycloud/operations@0.7.6-beta.0

## 1.3.6

### Patch Changes

- 3d814e8: `tc init` and other spinner steps print one plain progress line per step, with no animation, when the terminal reports 0 columns. Terminals with a normal size keep the animated spinner.

  Details: TC-1893

- 09b7dc0: Document that `tinycloud.delegation/revoke` on a space is space-wide, and that the CLI's own fallback asks for 5 minutes and stores nothing. Added to the tc-cli skill docs and the node-sdk README.

  Details: TC-1923

- Updated dependencies [271155a]
- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1
  - @tinycloud/operations@0.7.5
  - @tinycloud/sdk-core@3.6.1
  - @tinycloud/sdk-services@3.6.1

## 1.3.6-beta.2

### Patch Changes

- 3d814e8: `tc init` and other spinner steps print one plain progress line per step, with no animation, when the terminal reports 0 columns. Terminals with a normal size keep the animated spinner.

  Details: TC-1893

## 1.3.6-beta.1

### Patch Changes

- 09b7dc0: Document that `tinycloud.delegation/revoke` on a space is space-wide, and that the CLI's own fallback asks for 5 minutes and stores nothing. Added to the tc-cli skill docs and the node-sdk README.

  Details: TC-1923

- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1-beta.1
  - @tinycloud/operations@0.7.5-beta.1

## 1.3.6-beta.0

### Patch Changes

- Updated dependencies [271155a]
  - @tinycloud/node-sdk@3.6.1-beta.0
  - @tinycloud/operations@0.7.5-beta.0

## 1.3.5

### Patch Changes

- 217d82c: A manifest, grant or login permission that carries a limit (any `caveats` other than absent, `[]` or `[{}]`) is refused with `CAVEATS_UNSUPPORTED` (exit 2) before any OpenKey URL, device authorization or request is made. The check uses the same `recapCaveatsEqual` comparison as the SDK.

  Details: TC-1856

- Updated dependencies [e18946e]
- Updated dependencies [e600a1a]
- Updated dependencies [0c09d7b]
- Updated dependencies [82cbd43]
- Updated dependencies [dc61583]
- Updated dependencies [1f831e3]
- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
- Updated dependencies [e32bc41]
- Updated dependencies [c0acb86]
  - @tinycloud/operations@0.7.4
  - @tinycloud/node-sdk@3.6.0
  - @tinycloud/sdk-core@3.6.0
  - @tinycloud/sdk-services@3.6.0

## 1.3.5-beta.9

### Patch Changes

- Updated dependencies [1f831e3]
  - @tinycloud/sdk-core@3.6.0-beta.8
  - @tinycloud/node-sdk@3.6.0-beta.8
  - @tinycloud/operations@0.7.4-beta.8

## 1.3.5-beta.8

### Patch Changes

- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
  - @tinycloud/node-sdk@3.6.0-beta.7
  - @tinycloud/operations@0.7.4-beta.7

## 1.3.5-beta.7

### Patch Changes

- 217d82c: A manifest, grant or login permission that carries a limit (any `caveats` other than absent, `[]` or `[{}]`) is refused with `CAVEATS_UNSUPPORTED` (exit 2) before any OpenKey URL, device authorization or request is made. The check uses the same `recapCaveatsEqual` comparison as the SDK.

  Details: TC-1856

## 1.3.5-beta.6

### Patch Changes

- Updated dependencies [e600a1a]
  - @tinycloud/node-sdk@3.6.0-beta.6
  - @tinycloud/operations@0.7.4-beta.6

## 1.3.5-beta.5

### Patch Changes

- Updated dependencies [c0acb86]
  - @tinycloud/node-sdk@3.6.0-beta.5
  - @tinycloud/operations@0.7.4-beta.5

## 1.3.5-beta.4

### Patch Changes

- Updated dependencies [e32bc41]
  - @tinycloud/sdk-core@3.6.0-beta.4
  - @tinycloud/node-sdk@3.6.0-beta.4
  - @tinycloud/operations@0.7.4-beta.4

## 1.3.5-beta.3

### Patch Changes

- Updated dependencies [82cbd43]
  - @tinycloud/sdk-services@3.6.0-beta.3
  - @tinycloud/operations@0.7.4-beta.3
  - @tinycloud/node-sdk@3.6.0-beta.3
  - @tinycloud/sdk-core@3.6.0-beta.3

## 1.3.5-beta.2

### Patch Changes

- Updated dependencies [e18946e]
  - @tinycloud/operations@0.7.4-beta.2

## 1.3.5-beta.1

### Patch Changes

- Updated dependencies [dc61583]
  - @tinycloud/sdk-services@3.6.0-beta.2
  - @tinycloud/node-sdk@3.6.0-beta.2
  - @tinycloud/operations@0.7.4-beta.1
  - @tinycloud/sdk-core@3.6.0-beta.2

## 1.3.5-beta.0

### Patch Changes

- Updated dependencies [0c09d7b]
  - @tinycloud/sdk-core@3.6.0-beta.0
  - @tinycloud/node-sdk@3.6.0-beta.0
  - @tinycloud/operations@0.7.4-beta.0

## 1.3.4

### Patch Changes

- Updated dependencies [d60f81d]
- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/sdk-services@3.5.0
  - @tinycloud/node-sdk@3.5.0
  - @tinycloud/operations@0.7.3
  - @tinycloud/sdk-core@3.5.0

## 1.3.4-beta.1

### Patch Changes

- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0-beta.1
  - @tinycloud/operations@0.7.3-beta.1

## 1.3.4-beta.0

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/sdk-services@3.5.0-beta.0
  - @tinycloud/node-sdk@3.5.0-beta.0
  - @tinycloud/operations@0.7.3-beta.0
  - @tinycloud/sdk-core@3.5.0-beta.0

## 1.3.3

### Patch Changes

- b8ce8a9: `tc delegation revoke` now asks OpenKey for its one-use revoke authority with a 5-minute lifetime, so that authority expires a few minutes after the revoke instead of lasting OpenKey's default 7 days. Local-key owners get the same bounded lifetime. The command also refuses to request one-use OpenKey authority without an explicit lifetime.

  Details: TC-1785

- Updated dependencies [666f60b]
  - @tinycloud/share-sdk@1.3.0
  - @tinycloud/node-sdk@3.4.0
  - @tinycloud/sdk-core@3.4.0
  - @tinycloud/operations@0.7.2
  - @tinycloud/sdk-services@3.3.2

## 1.3.3-beta.2

### Patch Changes

- Updated dependencies [666f60b]
  - @tinycloud/share-sdk@1.3.0-beta.0
  - @tinycloud/sdk-core@3.3.2-beta.1
  - @tinycloud/node-sdk@3.3.2-beta.1
  - @tinycloud/operations@0.7.2-beta.1

## 1.3.3-beta.1

### Patch Changes

- b8ce8a9: `tc delegation revoke` now asks OpenKey for its one-use revoke authority with a 5-minute lifetime, so that authority expires a few minutes after the revoke instead of lasting OpenKey's default 7 days. Local-key owners get the same bounded lifetime. The command also refuses to request one-use OpenKey authority without an explicit lifetime.

  Details: TC-1785

## 1.3.3-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.3.2-beta.0
- @tinycloud/operations@0.7.2-beta.0

## 1.3.2

### Patch Changes

- ac47cd9: `tc share publish --to email:...` (and other addressed targets) from a sign-in that cannot decrypt with the account's key, such as one made with `builtin:share-publishing`, now stops before any upload, registry write or network call. It exits 5 with `PERMISSION_DENIED`, "this sign-in can't create email-addressed shares: it has no permission to decrypt with the account's key. Nothing was shared.", and a hint to share from share.tinycloud.xyz as the account owner or use `--to anyone`. Previously the file was uploaded first and the command failed later with a generic error. Local-key owners are unchanged.

  `tc share list` now prints a fourth tab-separated column, `status`: `revoked`, `expired` or `active`. Scripts that split rows on tabs will see the extra column. `--json` output is unchanged.

  `tc share receive` and `tc share inspect` now report a share link whose origin is not the trusted Share origin (`--viewer-origin`) as `ORIGIN_MISMATCH` (exit 5) before any request, matching short links. Before, an inline link at another origin was `INVALID_LINK` (exit 2). A link that is not a URL is still `INVALID_LINK`. The SDKs are unchanged.

  Details: TC-1753, TC-1754, TC-1737

- f8c2967: `tc share publish` prints addressed shares as a short link, `https://share.tinycloud.xyz/s/<id>#v=3&k=<key>&c=<cid>`, instead of a link of about 17,000 characters. Share's short-link service stores only the sealed envelope bytes. The read key and the CID of those bytes stay in the link's fragment: the service never receives the key, and `share receive`/`share inspect` refuse bytes that do not hash to the link's CID.
  - `--long-link` prints the long self-contained link instead.
  - If the short-link service is unavailable, publishing still succeeds. The CLI prints the long link and warns that it is long, and `--json` adds `shortLinkError`.
  - That includes refused connections, timeouts (10 seconds per request) and broken answers.
  - When the Share host itself can't be reached, publishing stops before anything is shared with `SHARE_SERVICE_UNAVAILABLE` (exit 4), instead of a message blaming the TinyCloud node.
  - `share show <id> --reveal-link` prints the same short link.
  - `share revoke` deletes the stored envelope after the node confirms the revocation. A failed delete only warns; the envelope expires with the share.
  - Sender history and the `--notify` invitation still carry the long link. Bearer links are unchanged.

  `@tinycloud/share-envelope` adds a `@tinycloud/share-envelope/short-link` subpath export with `parseShortShareUrl`, `splitInlineToShort` and `rebuildInlineFromShort`, tested against the vectors Share's own codec uses. They are not in the package root, so bundles that import the root (such as `@tinycloud/web-sdk`) do not grow. Details: TC-1737

- Updated dependencies [f8c2967]
  - @tinycloud/share-envelope@1.2.1
  - @tinycloud/sdk-core@3.3.1
  - @tinycloud/share-sdk@1.2.1
  - @tinycloud/node-sdk@3.3.1
  - @tinycloud/operations@0.7.1
  - @tinycloud/sdk-services@3.3.1

## 1.3.2-beta.1

### Patch Changes

- ac47cd9: `tc share publish --to email:...` (and other addressed targets) from a sign-in that cannot decrypt with the account's key, such as one made with `builtin:share-publishing`, now stops before any upload, registry write or network call. It exits 5 with `PERMISSION_DENIED`, "this sign-in can't create email-addressed shares: it has no permission to decrypt with the account's key. Nothing was shared.", and a hint to share from share.tinycloud.xyz as the account owner or use `--to anyone`. Previously the file was uploaded first and the command failed later with a generic error. Local-key owners are unchanged.

  `tc share list` now prints a fourth tab-separated column, `status`: `revoked`, `expired` or `active`. Scripts that split rows on tabs will see the extra column. `--json` output is unchanged.

  `tc share receive` and `tc share inspect` now report a share link whose origin is not the trusted Share origin (`--viewer-origin`) as `ORIGIN_MISMATCH` (exit 5) before any request, matching short links. Before, an inline link at another origin was `INVALID_LINK` (exit 2). A link that is not a URL is still `INVALID_LINK`. The SDKs are unchanged.

  Details: TC-1753, TC-1754, TC-1737

## 1.3.2-beta.0

### Patch Changes

- f8c2967: `tc share publish` prints addressed shares as a short link, `https://share.tinycloud.xyz/s/<id>#v=3&k=<key>&c=<cid>`, instead of a link of about 17,000 characters. Share's short-link service stores only the sealed envelope bytes. The read key and the CID of those bytes stay in the link's fragment: the service never receives the key, and `share receive`/`share inspect` refuse bytes that do not hash to the link's CID.
  - `--long-link` prints the long self-contained link instead.
  - If the short-link service is unavailable, publishing still succeeds. The CLI prints the long link and warns that it is long, and `--json` adds `shortLinkError`.
  - That includes refused connections, timeouts (10 seconds per request) and broken answers.
  - When the Share host itself can't be reached, publishing stops before anything is shared with `SHARE_SERVICE_UNAVAILABLE` (exit 4), instead of a message blaming the TinyCloud node.
  - `share show <id> --reveal-link` prints the same short link.
  - `share revoke` deletes the stored envelope after the node confirms the revocation. A failed delete only warns; the envelope expires with the share.
  - Sender history and the `--notify` invitation still carry the long link. Bearer links are unchanged.

  `@tinycloud/share-envelope` adds a `@tinycloud/share-envelope/short-link` subpath export with `parseShortShareUrl`, `splitInlineToShort` and `rebuildInlineFromShort`, tested against the vectors Share's own codec uses. They are not in the package root, so bundles that import the root (such as `@tinycloud/web-sdk`) do not grow. Details: TC-1737

- Updated dependencies [f8c2967]
  - @tinycloud/share-envelope@1.2.1-beta.0
  - @tinycloud/sdk-core@3.3.1-beta.0
  - @tinycloud/share-sdk@1.2.1-beta.0
  - @tinycloud/node-sdk@3.3.1-beta.0
  - @tinycloud/operations@0.7.1-beta.0

## 1.3.1

### Patch Changes

- 8b640ae: `tc auth grant` asks the owner to confirm entries marked `!` whenever stdin and stderr are a terminal, even when stdout is redirected to a file (as a script that captures the grant does). Before, a redirected stdout made it refuse with `CONFIRMATION_REQUIRED`. Without a terminal on stdin and stderr it still exits 2 with `CONFIRMATION_REQUIRED` and signs nothing, and an answer piped into stdin is no longer read as the confirmation. `--yes` is unchanged.

## 1.3.1-beta.0

### Patch Changes

- 8b640ae: `tc auth grant` asks the owner to confirm entries marked `!` whenever stdin and stderr are a terminal, even when stdout is redirected to a file (as a script that captures the grant does). Before, a redirected stdout made it refuse with `CONFIRMATION_REQUIRED`. Without a terminal on stdin and stderr it still exits 2 with `CONFIRMATION_REQUIRED` and signs nothing, and an answer piped into stdin is no longer read as the confirmation. `--yes` is unchanged.

## 1.3.0

### Minor Changes

- 74b42c9: `tinycloud auth grant` on an OpenKey owner profile now sends every agent request to OpenKey, including `--preset apps-agent` requests with no extra entries, so the owner approves each one. `--yes` no longer skips that approval; it skips only the extras confirmation. The grant lasts as long as the approval allows, and requests are capped at 7 days. An approval that unchecks any requested ability is refused with `OPENKEY_APPROVAL_NARROWER`, and nothing is stored.

  The agent grant is now signed by a fresh node restored from the verified approval session, not by the owner's node. A grant therefore no longer changes the owner's in-process runtime authority.

  Without a terminal, the grant prints the OpenKey approval URL and waits for the callback; it does not open a browser.

- 9459b5b: `auth logout`, `auth rotate`, and replica-enabled `auth login` check the sender share history before they replace the profile's share-history key. If the history holds unexpired shares, or cannot be read, the command refuses with `SHARE_HISTORY_UNEXPIRED` or `SHARE_HISTORY_UNAVAILABLE` (exit 5) and changes nothing. `--force` proceeds anyway on each of these commands, and `auth logout --revoke` skips the check. The new `share history recover` command moves an unreadable history file aside to `share-history-v2.json.unreadable-<timestamp>`: it links the file to that name without overwriting, then removes the original, under the profile lock. It never deletes or overwrites a file. If the history file exists but cannot be read, recover exits 1 with `SHARE_HISTORY_RECOVER_FAILED` and moves nothing. Plain re-login and local-owner profiles are not checked.

  Details: TC-1669

- 9067edd: `tc share publish ./site/` publishes a folder with a top-level `index.html` as one self-contained `.html` page over the anyone-with-the-link path. The folder's stylesheets, scripts, images and fonts are inlined as `<style>`, `<script>` and `data:` URLs by the share-sdk `html-bundle` rewriter (HTML parsed with jsdom, loaded only for a folder publish); the page is named `<folder>.html` or `--name`. A folder the rewriter cannot make self-contained is refused with a typed error that names the file and the offending reference (up to 5 paths, escaped for the terminal): `UNSUPPORTED_HTML` (external URLs, frames, forms, `<base>`, module scripts, links to other pages, ...), `HTML_RESOURCE_MISSING`, `UNSAFE_PATH` (exit 8: `../`, backslashes, control or direction-changing characters, case collisions), `UNSUPPORTED_FOLDER_ENTRY` (symbolic links, special files, nesting deeper than 16), `MAX_BYTES_EXCEEDED` (exit 7), and `INVALID_ARGUMENT` for a folder without a top-level `index.html`. Symbolic links are never followed, including a parent folder swapped for a link while the folder is read (on Linux each file and directory is checked through its open descriptor; on other platforms the checks are best effort and the race is narrowed, not closed); entries starting with `.` are skipped and reported. `manifest.json` and `knowledge/**` are never inlined and are named on stderr; they are not published (sidecar publishing is not available yet). Addressed, `--prefix` and multi-input folder publishing is still refused with `MAX_BYTES_EXCEEDED` (exit 7), now with a message that says folders can only be published as a single page for an anyone-with-the-link share.
- d2ad845: `tc delegation create` now signs and activates the delegation through `delegateTo`, reads it back through the node's account delegation query, and prints its CID only once the node lists it as active (`DELEGATION_NOT_CONFIRMED` otherwise). `tc delegation list` and `tc delegation info` use that query (`POST /delegation/query`) via `account.delegations.query()`, which includes delegations signed by the session key; `list` gains `--space`, and `--to` accepts a `did:key` with a `#fragment`. Previously `create` and `list` sent `tinycloud.delegation/create` and `tinycloud.delegation/list` invocations that the node does not handle (it answered an empty 200, surfaced as a JSON parse error), and `info` called a method that did not exist.

  A plain `tc auth login` now also requests `tinycloud.delegation/list` on the default space (OpenKey's default grant omits it). A session that lacks it, on the account space and its own space, gets a `PERMISSION_DENIED` error saying to run `tc auth login` again. `DelegationManager.query()` signs for the account space and falls back to the session's own space when the node refuses (403).

  Breaking: removed `DelegationManager.create()` (use `TinyCloudNode.delegateTo()`), `DelegationManager.list()` (use `account.delegations.query()`), `TinyCloudNode.delegate()` (use `delegateTo()`), `TinyCloudNode.listDelegations()` (use `account.delegations.query()`), and the web-sdk `TinyCloudWeb.delegate()` (use `delegateTo()`) and `TinyCloudWeb.listDelegations()` (use `account.delegations.query()`). They sent invocations the node never handled, so they never worked. `account.delegations.list()` is not a replacement: it reads the SQL index and omits session-signed delegations. Also removed the `delegationManager` option from `SharingService` config; sharing uses `createDelegation` or `createDelegationWasm`.

  `TinyCloudNode.delegateTo()` takes a new `requireActivation` option: when set, it throws when the node answers 200 but lists a target space under `skipped` (a space it does not host), naming that space; this used to look like success. It is off by default, since grants to a not-yet-hosted space (e.g. secrets) are valid. `tc delegation create` sets it. `DelegationManager.getChain()` and `checkPermission()` now return an `UNSUPPORTED_OPERATION` error when the node answers with an empty body.

- a553392: Agents can pick up the apps a user installed, from their `applications` space.
  - `tinycloud knowledge list` lists the apps that have a knowledge bundle (`<app_id>/knowledge/index.md`) with their concept files, merging the account application registry when the session can read it. `tinycloud knowledge read <app_id> [concept]` returns the index (with its links) or one concept with its frontmatter parsed. A grant that does not cover the request exits 5 and the hint lists the requests to make, with the real app id; a mistyped app id or concept exits 2 with the reason. Operations `tinycloud.knowledge.list@1` and `tinycloud.knowledge.read@1`; MCP tools `tinycloud_knowledge_list` and `tinycloud_knowledge_read` (local and hosted). Files and names come from the user's space, so they are marked untrusted in the tool result and escaped in terminal output (`--json` stays exact).
  - `tinycloud auth request --preset apps-agent` asks for **read-only** access: KV get and list, SQL read, on the `applications` space, up to 7 days. `--app <app_id>` (repeatable, up to 5) limits it to those apps' `<app_id>/` prefixes, which is the recommended ask. `--preset apps-agent --write --app <app_id>` is a separate opt-in for the named apps: KV put only in each app's `knowledge/` and `prefs/` folders (the folders the sample apps' manifests write to) plus SQL write, which adds, changes and deletes rows. Creating, changing and dropping tables also needs `tinycloud.sql/schema`, which the preset grants only on an app's catalog database (`xyz.tinycloud.sample.healthlog` gets `healthlog`, at the exact path `<app_id>/healthlog`). Everything else under `<app_id>/` stays read-only, so the app's code and its stored `<app_id>/app/manifest.json` and `<app_id>/app/install.json` cannot be changed through it (the root-level `<app_id>/manifest.json` and `<app_id>/install.json` are refused too) (TC-1620); it is refused without `--app`. Neither variant carries KV delete, SQL admin, schema on any other database, another service or space. The preset cannot be combined with `--cap`, `--permission`, `--manifest` or `--expiry`, and `--device` is refused because device approval cannot grant SQL.
  - `tinycloud auth grant` now resolves the request file once, the way the signer reads it (an entry with no `space` is in the owner's `applications` space; an empty space is refused; entries with the same service, space and path are merged), and prints, gates and signs that one list. Before signing it prints every permission in plain words (service, space, path, actions; delegation abilities as "can give other people or agents access on your behalf" and "can cancel access you gave"; unknown services and actions raw and marked unrecognised), once each, with the requested lifetime. The preset wording appears only when the permissions, the owner's own `applications` space and the 7-day lifetime all match. For a request that touches an `applications` space, anything the preset could never grant is marked `!`, listed first under "MORE than the apps-agent preset" and signed only after `--yes` or an interactive confirmation; without a terminal it exits 2 and signs nothing. A request with the `tinycloud.vault` shorthand, a service the signer cannot sign, or more than one space is refused with exit 2 before anything is printed or signed. The request's `sessionDid` and `requestedExpiry` are checked before anything is printed. Text from the request is escaped in the listing, the interactive prompt and every error message: on a terminal, `outputError` now escapes control characters, ANSI, bidi and zero-width characters (U+200B-200F, U+202A-202E, U+2066-2069, U+2028/2029, C1, U+FEFF) in every message and hint for every command. JSON output (stdout and the JSON error form on stderr, which a redirected `auth grant req.json > grant.json` still prints to a terminal) writes those characters as `\uXXXX` escapes: it parses to the same text. Refusal messages echo at most 5 items of 80 characters.
  - The `tc-cli` skill has a "Pick up a user's apps" section.
  - Fix: a delegation signed with an empty path (`tinycloud.kv:applications::get,list`, the whole service in a space) was rejected on import by the runtime validator, and `delegation revoke` could not bind its space. Both now accept it; other malformed resources are still refused. The validator now uses one pattern for both resource forms and drops an unreachable branch, so the web-sdk root bundle does not grow.

- 87a137e: Retry node `NODE_BUSY` and `REQUEST_TIMEOUT` answers automatically. Both mean nothing was applied, so the services now retry them under the existing `retryPolicy` through the new `ServiceContext.invokeWithRetry(url, build)`, which calls `build` once per attempt so every attempt carries a freshly signed invocation (the node answers a repeated invocation with 409, so re-sending one could never succeed). `ServiceContext.fetch` itself no longer retries. A context without `invokeWithRetry` sends once. The policy: at most 4 attempts in about 12 s, honouring the node's `Retry-After` (capped at the remaining budget) and otherwise backing off exponentially with full jitter (250 ms base, 4 s cap). Aborts and per-request timeouts end the wait at once, and `OUTCOME_UNKNOWN` is never retried. `defaultRetryPolicy` changes accordingly (its retryable codes are now `NODE_BUSY` and `REQUEST_TIMEOUT`; `NETWORK_ERROR` and `TIMEOUT` are no longer listed because no service read them), and `RetryPolicy` gains an optional `maxTotalMs`. Opt out with `retryPolicy: { maxAttempts: 1 }`.

  The CLI gains `--no-retry` and `TINYCLOUD_RETRY=0` for monitors and probes that must see the node's honest `NODE_BUSY`. KV responses (and `tc kv get|put|delete --json`) report `attempts` and `backoffMs`.

- 02c0a44: Owner-signed artifact pin for addressed shares (TC-1428). The Policy/v3 envelope gains an optional `artifactPin` field (artifact id, version, sha256 of the version's `manifest.json`, and the sha256 and size of the stored ciphertext file the share reads). It is covered by the envelope signature, so the existing envelope version and the node are unchanged (the node reads the envelope as opaque JSON). `share-sdk` adds a small verification module (`verifyArtifactShare`, `assertArtifactBinding`, `verifyArtifactFileBytes`, `verifyArtifactManifestBytes`, `buildArtifactPin`): a share that reads `artifacts/` without a pin that matches its content source is refused, a pinned share cannot grant edit, and fetched bytes that do not hash to the pinned digest are refused before any decrypt request. `inspectShare` reports `artifact: { id, version }`. `share publish --artifact` signs the pin for addressed shares.

  Breaking for old viewers: the envelope schema is strict, so a viewer that predates this release rejects an envelope with `artifactPin` rather than showing it. Update the viewer's `@tinycloud/share-sdk` before publishing pinned addressed shares. The owner is the trusted signer; the node has no write-once ACL, so an owner can still overwrite a version file and recipients then fail closed. Bearer artifact shares have no envelope and carry no pin yet.

- 116b214: Artifact versions for `share publish` (TC-1428). `share publish --artifact <id|new>` stores the file as a write-once version under `artifacts/<id>/versions/<n>/` (created with `If-None-Match: *`, `manifest.json` written last) in the owner's space and pins the share to that version: bearer and addressed shares read one version file and never carry `put`. Re-publishing the same bytes to a bearer link returns the same version and changed content makes the next, so an agent retry is safe. An addressed share is a fresh encryption each time, so each is its own version; the manifest records only the sha256 of the stored bytes, never of the plaintext. `share versions <id>` lists versions and the shares pinned to each. `--action edit` on an artifact share is refused; every artifact share pins one version. The layout helpers (`publishArtifactVersion`, `listArtifactVersions`, `parseArtifactManifest`, path helpers) are a new `@tinycloud/share-sdk/artifact` entry point, kept out of the main barrel so browser bundles do not carry them. No node change.

  The built-in `builtin:share-publishing` manifest now also requests `artifacts/` (get, metadata, put, list). Profiles signed in before this version must sign in again to use `--artifact` (`auth login --device --manifest builtin:share-publishing`); other `share publish` use is unchanged. Versions are kept by default and count against the owner's storage; reclaiming bytes depends on history GC (TC-1277).

- baca422: Pin profile and replica directories before SQLite opens during reset and sync, and for local report reads and logout cleanup. Reject whole-profile aliases, symlinked replica roots, entries, database files and persisted report descendants, changed SQLite identities, and expired profile descriptors before access. Gate legacy replica reads on pending logout, including aliases and in-flight reads. Resume cleanup of verified empty legacy replica directories after an interrupted purge without deleting unknown files.

  `@tinycloud/operations` resolves user-owned symlinked TinyCloud home directories to a pinned real directory while refusing aliases inside a profile; profile JSON reads verify leaf identity. `@tinycloud/replica` creates SQLite database files exclusively for concurrent openers and checks their identity before migration; on macOS and Windows, replica removal checks each known file and directory before nonrecursive deletion and stops on a changed or unknown entry.

  Breaking change (beta feature): `tc replica report` now reads persisted events and identity partitions without starting a replication runtime. `--purge` and `--clear-pending` refuse with exit 2 `REPORT_READ_ONLY`. Use `tc replica reset --replica <name> --purge` only as a partial alternative for named local replicas. Flag-owned purge and pending clearing have no equivalent yet; TC-1309 tracks safe replacement commands.

- ec13a60: New `tinycloud apps install <app_id>` installs a pinned catalog app (currently `xyz.tinycloud.sample.healthlog`) into the applications space of the profile it runs under (the owner's space, for a delegate profile, through the grant). It fetches each file from Share by its pinned bundle digest and checks its size and sha256 before anything is written. It then checks the pinned DDL: only `CREATE TABLE/INDEX/VIEW IF NOT EXISTS` and `DROP VIEW IF EXISTS` for the pinned views are allowed, and any other statement, including `DROP TABLE`, aborts before any write. It reads every knowledge file under `<app_id>/knowledge/` first, then creates the missing ones create-only, with `index.md` last. Then it applies the schema and re-creates the pinned views on every run.

  If `<app_id>/app/install.json` names a different bundle digest than this CLI pins, or is not a valid install record, the command refuses with `INSTALL_RECORD_MISMATCH` or `INSTALL_RECORD_INVALID` before writing anything. A missing record is not an error.

  Existing knowledge files whose bytes differ from the pinned version are left as you edited them and reported; they are not overwritten. The command exits 0 in that case, and the remaining files are still installed. JSON output lists them under `conflicts`.

  If the schema fails after notes were written, the command says "notes saved; tables not set up: run again" and exits non-zero. Re-running is safe: it reports `already` when nothing needed writing.

  Node-version note: the schema-scope grant is the same on every node. Nodes before 1.21.6 do not enforce the schema/data split for `ddl_requires_schema`. On those nodes the allowlist covers only the installer's own statements; the grant itself does not limit the agent's SQL to data statements.

  Details: TC-1422

### Patch Changes

- b6d0b9f: `tc account` commands now exit with `ACCOUNT_ACCESS_REQUIRED` (exit 5) before calling the node when the session lacks the account-space abilities that command invokes, as with a plain OpenKey login. Each command checks its own set (registry reads and writes, `kv/del` for removals, `space/list` and `capabilities/read` on the primary space for the commands that list spaces or delegations). `account delegations revoke` needs no session ability on a local-key profile (it signs with the owner wallet) and is refused with the `tc delegation revoke` command on an OpenKey profile, which cannot carry the raw-CID revoke ability, and the error prints the `tc auth request --grant --cap ...` command that grants exactly those, with a `--paste` variant. `tc auth request --grant` gains `--paste` (OpenKey owner profiles) for browsers that cannot reach the CLI's loopback callback, and a grant that spans several spaces now says up front how many OpenKey approvals it takes (one per space) and numbers each prompt. The account registry sync skip is recorded once per process as a debug event only (`TinyCloud_debug=true`).
- 94566db: `auth logout` denies the profile's replica gate durably before it removes `session.json` and `key.json`, then erases local replicas. If the gate cannot be denied, credentials and replicas stay in place and the command exits with a retryable error. Fence unchanged inactive replica gates across online logout, reject changed gates before local credential removal, and give an actionable retry path for an interrupted orphan logout marker. A plain `auth logout` retry now resumes a committed local logout whose credential removal failed, instead of asking to discard local changes. Logout and startup recovery refuse without changes when the pending logout belongs to a different principal than the current session.
- fff4c72: Add the node release pin and verified downloader that `tc node install` will use. The CLI embeds SHA-256 pins for the TinyCloud node tarballs and checks the download against them before unpacking. No command uses them yet.
- b22a88d: A plain OpenKey `auth login` on a profile that already belongs to an owner now names that owner's space, so OpenKey preselects the owner's key without `--owner`. The signed owner is still verified after approval.
- 3d24566: Cancelling a prepared OpenKey login before approval now takes one path whether it comes from terminal Ctrl-C or a SIGINT/SIGTERM sent to a non-interactive process: the CLI asks OpenKey to cancel the handoff (best effort, two-second timeout), saves nothing and exits 130 `CANCELLED`, as the exit-code table documents. Previously a non-interactive signal never reached OpenKey, and terminal Ctrl-C exited 3.
- 1289240: A completed prepared OpenKey login now exits promptly under Node even when the browser opened a connection to the loopback callback and never sent a request, as Chromium does when Local Network Access refuses the callback. Closing the callback listener now also drops connections that never sent a request; the ACK's own connection closes after its response.
- d2c1e10: A failed or cancelled replica-enabled OpenKey login (interrupt, expiry, invalid signature, paste EOF or a failed commit) no longer signs out the profile's existing session: it never denies an already-active replica gate, so the live session's unsynced writes are kept. Only a gate that the failed attempt itself bound, and that no saved session holds, is denied again.
- 8332bc6: Classify replica storage-budget failures as storage-full exits and expired consent as permission-denied with sign-in renewal guidance.
- 72ff62a: `share publish`: `.jsx` and `.tsx` files are published as `text/jsx` and `text/tsx` instead of `application/octet-stream`. `--to anyone --action edit` now exits 2 with `INVALID_ARGUMENT` instead of silently publishing a read-only link. The tc-cli skill documents publishing Markdown, single-file HTML and JSX artifacts, and getting the link with `share show <id> --reveal-link`.
- 270c284: Clarify the share link fragment wording in the tc-cli skill reference.
- bba15a4: `tc share publish --json` now reports the sender-history write as `history`: `{"recorded": true}`, or `{"recorded": false, "reason": "HISTORY_UNREADABLE" | "HISTORY_READ_FAILED" | "HISTORY_WRITE_FAILED" | "HISTORY_UNAVAILABLE"}`. The exit status stays 0. The stderr warning names the reason. When a publish with `--notify` delivers but its confirmation cannot be saved, the warning also names the share id and CID to keep, and `history` stays `{"recorded": true}`. A failed delivery-confirmation write on `share notify` names its reason too.
- 5bbc05c: `tinycloud auth login` keeps its browser callback open for the full five-minute sign-in window, so the browser can finish a slow local-network permission prompt. Interactive sign-in also prints a one-time how-to line on stderr after 15 seconds while it waits. JSON output is unchanged.

  Details: TC-1675

- a05cfe5: `tc auth login` (`--device`, `--paste` and browser) and `tc init` now wait for OpenKey to host the account's space before reporting success (TC-1608). OpenKey hands the CLI its delegation while it is still hosting the space in the background, so the first storage command could fail with `404 Space not found`. When OpenKey reports `spacePending`, the login shows "Setting up your space…" and re-reads the space with the saved session (read-only, no new signature, ability or delegation) for up to 150 seconds. The wait follows OpenKey's readiness: `spaceReady: null` with `spacePending: true` keeps waiting, with or without a `spaceError` (a timeout or a failure OpenKey is retrying; the error is shown as progress), and a transient read failure does not end it. Only `spaceReady: false` with a `spaceError` is final and fails with `SPACE_SETUP_FAILED`, carrying OpenKey's error text and code. If the 150 seconds pass, the login fails with `SPACE_SETUP_PENDING` and OpenKey's last report. Both exit 1 and keep the saved session, so retrying or approving again in OpenKey re-runs the setup. `spaceReady: false` alone (OpenKey will not host it) and a session with no kv grant to read with print a warning. Logins whose delegation says nothing about the space, or says it is ready, do not wait.

  An OpenKey profile's `SPACE_NOT_HOSTED` error, including one on the primary space when no `--space` is given (which previously got no `SPACE_NOT_HOSTED` error at all), no longer tells you to run `tc space host`, which cannot work without a signer. It says: "OpenKey is still setting up your space. Wait a minute and retry; approving again in OpenKey re-runs the setup." Local-key owners keep the `tc space host` hint.

- c06c304: Courier profile permission errors use code profile-permissions; documentation wording updates.
- e8448a4: `tinycloud auth request --preset apps-agent --write --app <app_id>` no longer lets the agent change an app's own code or manifest (TC-1620). KV put is now granted only on `<app_id>/knowledge/` and `<app_id>/prefs/` (the two folders the sample apps' manifests write to), and KV get and list stay on all of `<app_id>/`; SQL read and write are unchanged. A put on `<app_id>/app/` (which holds the code and the stored `app/manifest.json` and `app/install.json`), on the root-level `<app_id>/manifest.json` or `<app_id>/install.json`, or on any other folder is refused by the node. The scope printed to the agent and to the owner says so ("write knowledge and data files ... cannot change the app's code, manifest or install record"; SQL write adds, changes and deletes rows, and creating, changing or dropping tables is granted only on an app's catalog database), and a request file that still asks for a put on the whole app, or on any path outside those folders, is listed under "MORE than the apps-agent preset" and needs the owner's explicit confirmation. Grants issued with the earlier wide write shape keep working until they expire (7 days) or are revoked.
- dc67c26: Breaking change to `tc replica report --json` (beta feature, from #551 / TC-841): the report is now read-only and never starts a replication runtime, so `replicas` is always `[]` and `replicasUnavailable` is always `true`. Per-partition pinned counts moved from `replicas[].pinned` to `partitions[].pinned` (each partition has `idHash`, `host`, `space`, `pinned`). Scripts reading `.replicas[].pinned` should read `.partitions[].pinned` instead. Live replica status returns with TC-1309.
- 9891ed9: Replication: add the shared replica contract for browser and node/CLI storage adapters: the lifecycle gate (`ReplicaGateTx.run`, session stamps, scoped deny), the grant-lifetime policy, the quota seams, the options `grantTtlMs`, `maxBytes` and `minFreeBytes`, and new status fields and events. It adds `@tinycloud/sdk-services/kv/replication/contractConstants`, `/grantPolicyConstants` (numeric policy constants only, with the original names re-exported from `/contractConstants`) and `/grantPolicyTypes`. Diagnostics allowlists, `TelemetryEvents` and CLI debug output cover the new values.

  Source-breaking for exhaustive consumers (replication is beta): switches over these types must now handle `ReplicaState` `gated`, `ReplicationReason` `replica_gated`, the `replication.grant` and `replication.lifecycle` events, sync `trigger: "peer"` and sync `class: "lifecycle"`. Browser ungated `inspectStatus` now returns a discriminated `ReplicaInspectedStatus { redacted: true }` branch without grant, authority or errors; consumers must narrow before reading those fields. Browser `admitPage` takes the exact signed ciphertext-row `deltaBytes` instead of plaintext `blobBytes`/entry count; node's admission hook retains its existing shape.

  `ReplicaGateAccess` now carries a prederived `principalHash` instead of a raw principal; browser `run` requires gate/account key IDs and derives hashes outside IDB transactions. `ReplicaBrowserGateTx` returns a typed private-key snapshot for this derivation, and `ReplicaGatedStorage.open` no longer inherits the unstamped Phase 1 overload. Browser partition-index entries add private-HMAC `lookupId` and nonsecret `ownerDevice` for owner status and scoped purge without decrypting the sealed owner device.

  Phase 2 `ReplicaGatedHandle` requires the opaque `replicaId` supplied by the adapter. Consent-deadline grant events are emitted only for already opened handles with that id; pre-open expiry is reported by lifecycle/recovery, never a raw-prefix or unsalted identifier. `ReplicaLifecycleGate.consentDeadline(stamp)` exposes only the immutable persisted deadline to the main-thread timer, including compact session restore without a fresh anchor; it never derives one from first install.

  The browser contract also defines the origin-wide deny tombstone outside the deletable IndexedDB database, its fail-closed gate semantics, and the lock requirement across lifecycle mutations.

  Browser schema v2 destructively replaces legacy plaintext replica-owned v1 stores only after preserving the origin denial floor; pre-v2 persisted stamps cannot restore. The RC1 per-partition databases remain untouched.

  Establishment takes `{ consentAnchor }`, not `{ siweIssuedAt }`: validated signed SIWE or an independently verified **owner-authorizing** delegation proof supplies finite recency, never a new child minted from old consent. With only a compact leaf or no owner proof timestamp, establishment refuses `not_established` and KV uses the network; matching persisted stamps may restore. Node `pending.json` operations require the profile lock across gate check and file access; deny records a durable identity generation with the pending intent. `activationAllowed` returns false for a null gate principal. Browser replica identifiers use private nonextractable gate-HMAC keys, and account KV metadata/content is sealed with separate account keys; denial or seven-day consent expiry shreds both key records before purge. This limits replica-owned storage plaintext but does not claim confidentiality against a raw browser-profile reader with a valid signed-in session (CONTRACT.md).

  Replica consent from full SIWE requires verified signed `issuedAt`, finite signed `expirationTime` and an exact-space uncaveated KV get+sync witness. Expirationless or otherwise unanchored SIWE can remain network-valid but cannot establish, mint or renew a replica; refused stamps never fail network sign-in/restore, and restore never establishes. A same-principal fresh SIWE does not extend the persisted deadline: controller mint and adapter effective expiry are capped by the gate's durable deadline.

  The browser origin-wide encoded-row budget includes a reserved device bucket for sealed owner-device and grant/first-install rows, admitted with partition rows before any put and released on deny. Native CryptoKey serialization and IndexedDB allocation remain unobservable; node admission is unchanged.

  Compact `sessionOnly` restore requires both a matching stamp/active installed grant **and the current session's own uncaveated get authority** for the requested key or list prefix. A `sessionGrant` refusal cannot be overridden by a stored device grant; compact sessions never mint or renew. Plain logout still ends the network session, while `logout --revoke` keeps it if online revocation fails and leaves the replica denied for retry.

  Browser erase retains a keyless opaque/numeric `purged: true` meta tombstone to fence stale handles. Its measured bytes remain charged until deletion or same-partition replacement; replay releases zero and cannot double-subtract quota.

- f2cb165: `tc delegation revoke <cid>` now revokes an owner-signed grant (such as one from `tc auth grant`) from a profile that has no local record of it, for example another CLI profile or machine of the same owner. When the profile has no matching record, the CLI reads the owner's delegation records from the node and uses that record's space only if the grant was issued by the signed-in owner, directly or through a chain of delegations recorded on the node that ends at the owner or the signed-in session key, and every space it covers is one plain space id that belongs to that owner; a CID the node does not list, an issuer or space that does not match, or an ambiguous record keeps the existing `RAW_RECAP_RESOURCE_UNSUPPORTED` refusal, now saying "this CLI profile has no record of this grant and the node's record does not match the signed-in owner". A locally recorded grant still resolves first and unchanged. An agent that presents a revoked grant now gets "This grant was revoked. Ask the owner for a new grant" instead of a bare authentication error: the CLI reports it as `GRANT_REVOKED` (exit 5, the same code and exit as `tc replica`), and operations (including `knowledge list|read` and the MCP tools) keep `AUTH_REQUIRED` with that message, only when the node's 401 says the delegation (or one it derives from) was revoked; any other 401 is unchanged.
- ef9653b: Sign the share delivery authorization with the primary session key. The node records the signer as the delivery's sender key, and the SDK binds and countersigns the receipt with the primary session key; when a runtime grant held by another key covered the shared file, `tc share publish --to <email> --notify` rejected its own receipt and the recipient was never emailed (exit 9, `partial-failure`).
- 9b46aa1: `tc share` now names a failure by class instead of a bare `INVALID_ARGUMENT` "share operation failed". A share upload the node answers with `404 Space not found` fails with `SPACE_NOT_READY` (exit 4; a known node problem, retry after the node update).

  Behaviour change for scripts: share failures that used to report `INVALID_ARGUMENT` (exit 2) now report a typed code and exit code:

  | Signal                                                         | code                | exit |
  | -------------------------------------------------------------- | ------------------- | ---- |
  | upload 404 "Space not found"                                   | `SPACE_NOT_READY`   | 4    |
  | HTTP 401 / unauthenticated                                     | `AUTH_REQUIRED`     | 3    |
  | HTTP 403 / forbidden                                           | `PERMISSION_DENIED` | 5    |
  | HTTP 404                                                       | `NOT_FOUND`         | 4    |
  | HTTP 5xx, 408, 429                                             | `NODE_UNAVAILABLE`  | 7    |
  | node unreachable (a `fetch failed` error, `ECONNREFUSED`, ...) | `NETWORK_ERROR`     | 6    |
  | HTTP 400, 422                                                  | `INVALID_ARGUMENT`  | 2    |
  | other 4xx                                                      | `NODE_REJECTED`     | 1    |

  A `TypeError("fetch failed")` that used to be `INVALID_ARGUMENT` is now `NETWORK_ERROR`. The message carries the HTTP status and a plain upstream code, never response text; the original error is kept as `cause`. Errors with no status or network signal are unchanged.

- ef49c14: The "Manage storage" link in storage-full errors and status now points to https://account.tinycloud.xyz/storage instead of /billing. The `tinycloud account billing` commands still open the billing page.

  Details: TC-848

- 90bc0ae: Report the node's retry signals (tinycloud-node #347) as typed errors instead of `NETWORK_ERROR`, for SQL, DuckDB and KV get, head, list, put and delete.
  - `NODE_BUSY`: `503 sql_busy:<stage>` or `unavailable_retryable`. Nothing was applied. `meta.stage` (`lock_wait`, `hydration`, `artifact_transfer` or `identity_resolution`) when the node names one.
  - `REQUEST_TIMEOUT`: `503 request_timeout`. The node's deadline passed before any write began, so nothing was applied.
  - `OUTCOME_UNKNOWN`: `500 outcome_unknown`. A write may have been applied; read it back before retrying a non-idempotent operation.

  `meta.retryable` says whether a retry is safe and `meta.retryAfterMs` carries the node's `Retry-After`. The SDK still never retries by itself. A response without these bodies, such as a 503 or 500 from node 1.20.6, keeps its old code, and real transport failures stay `NETWORK_ERROR`. New export: `nodeRetryError`.

  Fix: a conditional KV `put` or `delete` that got a 503 was reported as `KV_CONFLICT`. A 503 is never a conflict; the node's precondition failure is its 412, still `KV_PRECONDITION_FAILED`. The SDK no longer produces `KV_CONFLICT` itself (callers that handle it keep working). A conditional write's 503 is now `NODE_BUSY` or `REQUEST_TIMEOUT` with the typed body, otherwise `KV_WRITE_FAILED` (put) or `NETWORK_ERROR` (delete) with `meta.status` 503.

  `tc` prints a plain message for the new codes ("The node is busy, try again in 5 s.", "Outcome unknown: the node may have applied the write. Check before retrying.") and exits 7.

- 0524256: Keep broker configuration outside Courier and resolve the owner's gh credential at runtime without copying it. Woken agents use a separate home and Courier-only identity snapshot. Existing broker token files are no longer used; owners configure the broker again after signing in with gh.

  Refuse protected-root traversal, gated executable aliases/copies, local network destinations and additional GitHub, registry and credential-access commands.

  Require registered executable identities for tool allowances, including Courier entrypoints and wrappers. Unregistered executables and package launchers fail closed. Protect registered tools from agent edits and preserve the installed census across automatic refreshes; owners refresh it after tool upgrades.

  Inspect interpreter script and preload files independently of their extension, and classify agent and gated-tool package entrypoints by their package manifest. Require the installed executable census and use its git identity for guard probes.

  Details: TC-1634

- c980014: Legacy local replica get, list, and status with an owner session require its persisted replica stamp and the active profile gate. A session without an owner DID (a delegate's imported grant) reads only while the profile has no gate and no committed sign-out. Serialize reads and output with sign-out denial, and refuse a pending logout marker before and after local reads so interrupted cleanup cannot serve retained replica data.

  Legacy logout cleanup accepts only the approved path, type, and inode inventory recorded in the logout marker; an unlisted or replaced file leaves cleanup pending instead of broadening `--discard-local-changes`.

- 0c4c6b2: `ProfileReplicaPurge.deny` with `{ deferErase: true }` now accepts only `reason: "sign_out"` and returns `ProfileReplicaDeferredDenyOutcome`, whose committed `denied` always carries `resumeToken`. `ReplicaEraseReport.deferred: true` marks a pass held by a deferred denial, so `remaining: 0` there is not completion. node-sdk exports the full contract `ProfileReplicaPurge`, requires the displayed `approval` in `prepareLogoutPending`, and reports `purgePending` from inspected status while a deferred denial or any intent remains.

  A v1 logout marker records the epoch its denial actually committed (`deniedEpoch`) in the same locked section as the deny, and every later check compares with it. A sign-out interrupted between its deny floor and gate writes is completed by the next `auth logout` (`@tinycloud/replica/profile-gate` adds `readLogoutGate`, `advanceInactiveGate` and `REPLICA_DENY_FLOOR_FILE`); reads report "a previous sign-out was interrupted; re-running `tc auth logout` completes it". A restored older gate under a recorded denial refuses with the `tc profile delete` route.

  `auth logout` by an account other than the one whose replicas the profile holds writes no marker and leaves that account's gate, floor and replicas untouched: it signs out, removes its own session and key, and erases the profile's legacy `replicas/` mirror (replayed at startup after a crash). `--revoke` there revokes only grants on the signed-in account's spaces.

  When startup recovery refuses a pending logout because a credential file is unreadable, the message now names that file (`session.json` or `profile.json`).

  CLI-bound storage and purge name the CLI's `replication/events.jsonl` and `events.jsonl.1` diagnostics logs (`diagnosticFiles`). With a readable gate, those exact names count as known only while they are regular files, so a fully synced profile signs out without `--discard-local-changes`; a symlink there stays unknown.

- b2b3b97: Replication: read `TC_REPLICATION_GRANT_TTL_MS` and `TC_REPLICATION_MAX_BYTES` in the CLI; both must be plain decimal integers (grant TTL at most 7 days), otherwise the command fails with a usage error naming the variable.
- aad5dd6: Clarify in the agent skill that write access to an app includes its table rows, that creating, changing or dropping tables needs a schema grant that only an app's catalog database gets, and that structural changes are confirmed with the owner first. Details: TC-1422
- ec13a60: `tinycloud auth request --preset apps-agent --write --app xyz.tinycloud.sample.healthlog` now also grants `tinycloud.sql/schema` on that app's catalog database (exact path `xyz.tinycloud.sample.healthlog/healthlog`, no trailing slash), so the agent can create, change and drop its tables. CREATE, ALTER and DROP need `tinycloud.sql/schema`, which SQL write alone does not carry; nodes before 1.21.6 do not enforce that split. Other apps get no schema grant, and the scope notice says so. Details: TC-1422
- 45ca334: Reword the `--write` description for `tinycloud auth request --preset apps-agent --write --app <app_id>` (TC-1620). With `--write --app <app_id>`, the agent can add and change that app's data: write its `knowledge/` and `prefs/` files and add, change or delete its table rows. For an app's catalog database it can also create, change and drop tables. The `tinycloud knowledge` missing-grant hint also shows this write request for a named app.

  Details: TC-1620
  Details: TC-1422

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
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [9891ed9]
- Updated dependencies [f2cb165]
- Updated dependencies [ac612c0]
- Updated dependencies [87a137e]
- Updated dependencies [ef9653b]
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
- Updated dependencies [cce8b26]
- Updated dependencies [eb9defd]
- Updated dependencies [5373fa2]
- Updated dependencies [0c4c6b2]
- Updated dependencies [baca422]
- Updated dependencies [e99a127]
- Updated dependencies [f97d73d]
- Updated dependencies [18b6c9f]
- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0
  - @tinycloud/sdk-core@3.3.0
  - @tinycloud/operations@0.7.0
  - @tinycloud/node-sdk-wasm@1.7.8
  - @tinycloud/sdk-services@3.3.0
  - @tinycloud/share-sdk@1.2.0
  - @tinycloud/share-envelope@1.2.0

## 1.3.0-beta.55

### Patch Changes

- ef49c14: The "Manage storage" link in storage-full errors and status now points to https://account.tinycloud.xyz/storage instead of /billing. The `tinycloud account billing` commands still open the billing page.

  Details: TC-848

- Updated dependencies [ef49c14]
  - @tinycloud/sdk-services@3.3.0-beta.39
  - @tinycloud/operations@0.7.0-beta.38
  - @tinycloud/node-sdk@3.3.0-beta.39
  - @tinycloud/sdk-core@3.3.0-beta.39

## 1.3.0-beta.54

### Minor Changes

- ec13a60: New `tinycloud apps install <app_id>` installs a pinned catalog app (currently `xyz.tinycloud.sample.healthlog`) into the applications space of the profile it runs under (the owner's space, for a delegate profile, through the grant). It fetches each file from Share by its pinned bundle digest and checks its size and sha256 before anything is written. It then checks the pinned DDL: only `CREATE TABLE/INDEX/VIEW IF NOT EXISTS` and `DROP VIEW IF EXISTS` for the pinned views are allowed, and any other statement, including `DROP TABLE`, aborts before any write. It reads every knowledge file under `<app_id>/knowledge/` first, then creates the missing ones create-only, with `index.md` last. Then it applies the schema and re-creates the pinned views on every run.

  If `<app_id>/app/install.json` names a different bundle digest than this CLI pins, or is not a valid install record, the command refuses with `INSTALL_RECORD_MISMATCH` or `INSTALL_RECORD_INVALID` before writing anything. A missing record is not an error.

  Existing knowledge files whose bytes differ from the pinned version are left as you edited them and reported; they are not overwritten. The command exits 0 in that case, and the remaining files are still installed. JSON output lists them under `conflicts`.

  If the schema fails after notes were written, the command says "notes saved; tables not set up: run again" and exits non-zero. Re-running is safe: it reports `already` when nothing needed writing.

  Node-version note: the schema-scope grant is the same on every node. Nodes before 1.21.6 do not enforce the schema/data split for `ddl_requires_schema`. On those nodes the allowlist covers only the installer's own statements; the grant itself does not limit the agent's SQL to data statements.

  Details: TC-1422

### Patch Changes

- ec13a60: `tinycloud auth request --preset apps-agent --write --app xyz.tinycloud.sample.healthlog` now also grants `tinycloud.sql/schema` on that app's catalog database (exact path `xyz.tinycloud.sample.healthlog/healthlog`, no trailing slash), so the agent can create, change and drop its tables. CREATE, ALTER and DROP need `tinycloud.sql/schema`, which SQL write alone does not carry; nodes before 1.21.6 do not enforce that split. Other apps get no schema grant, and the scope notice says so. Details: TC-1422

## 1.3.0-beta.53

### Minor Changes

- 74b42c9: `tinycloud auth grant` on an OpenKey owner profile now sends every agent request to OpenKey, including `--preset apps-agent` requests with no extra entries, so the owner approves each one. `--yes` no longer skips that approval; it skips only the extras confirmation. The grant lasts as long as the approval allows, and requests are capped at 7 days. An approval that unchecks any requested ability is refused with `OPENKEY_APPROVAL_NARROWER`, and nothing is stored.

  The agent grant is now signed by a fresh node restored from the verified approval session, not by the owner's node. A grant therefore no longer changes the owner's in-process runtime authority.

  Without a terminal, the grant prints the OpenKey approval URL and waits for the callback; it does not open a browser.

## 1.3.0-beta.52

### Patch Changes

- aad5dd6: Clarify in the agent skill that write access to an app includes its tables and that structural changes are confirmed with the owner first. Details: TC-1422

## 1.3.0-beta.51

### Minor Changes

- 9459b5b: `auth logout`, `auth rotate`, and replica-enabled `auth login` check the sender share history before they replace the profile's share-history key. If the history holds unexpired shares, or cannot be read, the command refuses with `SHARE_HISTORY_UNEXPIRED` or `SHARE_HISTORY_UNAVAILABLE` (exit 5) and changes nothing. `--force` proceeds anyway on each of these commands, and `auth logout --revoke` skips the check. The new `share history recover` command moves an unreadable history file aside to `share-history-v2.json.unreadable-<timestamp>`: it links the file to that name without overwriting, then removes the original, under the profile lock. It never deletes or overwrites a file. If the history file exists but cannot be read, recover exits 1 with `SHARE_HISTORY_RECOVER_FAILED` and moves nothing. Plain re-login and local-owner profiles are not checked.

  Details: TC-1669

## 1.3.0-beta.50

### Minor Changes

- 9067edd: `tc share publish ./site/` publishes a folder with a top-level `index.html` as one self-contained `.html` page over the anyone-with-the-link path. The folder's stylesheets, scripts, images and fonts are inlined as `<style>`, `<script>` and `data:` URLs by the share-sdk `html-bundle` rewriter (HTML parsed with jsdom, loaded only for a folder publish); the page is named `<folder>.html` or `--name`. A folder the rewriter cannot make self-contained is refused with a typed error that names the file and the offending reference (up to 5 paths, escaped for the terminal): `UNSUPPORTED_HTML` (external URLs, frames, forms, `<base>`, module scripts, links to other pages, ...), `HTML_RESOURCE_MISSING`, `UNSAFE_PATH` (exit 8: `../`, backslashes, control or direction-changing characters, case collisions), `UNSUPPORTED_FOLDER_ENTRY` (symbolic links, special files, nesting deeper than 16), `MAX_BYTES_EXCEEDED` (exit 7), and `INVALID_ARGUMENT` for a folder without a top-level `index.html`. Symbolic links are never followed, including a parent folder swapped for a link while the folder is read (on Linux each file and directory is checked through its open descriptor; on other platforms the checks are best effort and the race is narrowed, not closed); entries starting with `.` are skipped and reported. `manifest.json` and `knowledge/**` are never inlined and are named on stderr; they are not published (sidecar publishing is not available yet). Addressed, `--prefix` and multi-input folder publishing is still refused with `MAX_BYTES_EXCEEDED` (exit 7), now with a message that says folders can only be published as a single page for an anyone-with-the-link share.

### Patch Changes

- Updated dependencies [9067edd]
  - @tinycloud/share-sdk@1.2.0-beta.7
  - @tinycloud/sdk-core@3.3.0-beta.38
  - @tinycloud/node-sdk@3.3.0-beta.38
  - @tinycloud/operations@0.7.0-beta.37

## 1.3.0-beta.49

### Patch Changes

- Updated dependencies [4ac7592]
  - @tinycloud/sdk-core@3.3.0-beta.37
  - @tinycloud/node-sdk@3.3.0-beta.37
  - @tinycloud/operations@0.7.0-beta.36

## 1.3.0-beta.48

### Patch Changes

- 45ca334: Reword the `--write` description for `tinycloud auth request --preset apps-agent --write --app <app_id>` (TC-1620). With `--write --app <app_id>`, the agent can add and change that app's data: write its `knowledge/` and `prefs/` files and change its tables. The `tinycloud knowledge` missing-grant hint also shows this write request for a named app. No grant shapes change.

  Details: TC-1620

## 1.3.0-beta.47

### Patch Changes

- Updated dependencies [5373fa2]
  - @tinycloud/operations@0.7.0-beta.35

## 1.3.0-beta.46

### Patch Changes

- 5bbc05c: `tinycloud auth login` keeps its browser callback open for the full five-minute sign-in window, so the browser can finish a slow local-network permission prompt. Interactive sign-in also prints a one-time how-to line on stderr after 15 seconds while it waits. JSON output is unchanged.

  Details: TC-1675

## 1.3.0-beta.45

### Patch Changes

- Updated dependencies [9592d3d]
  - @tinycloud/sdk-core@3.3.0-beta.36
  - @tinycloud/node-sdk@3.3.0-beta.36
  - @tinycloud/operations@0.7.0-beta.34

## 1.3.0-beta.44

### Patch Changes

- bba15a4: `tc share publish --json` now reports the sender-history write as `history`: `{"recorded": true}`, or `{"recorded": false, "reason": "HISTORY_UNREADABLE" | "HISTORY_READ_FAILED" | "HISTORY_WRITE_FAILED" | "HISTORY_UNAVAILABLE"}`. The exit status stays 0. The stderr warning names the reason. When a publish with `--notify` delivers but its confirmation cannot be saved, the warning also names the share id and CID to keep, and `history` stays `{"recorded": true}`. A failed delivery-confirmation write on `share notify` names its reason too.

## 1.3.0-beta.43

### Patch Changes

- f2cb165: `tc delegation revoke <cid>` now revokes an owner-signed grant (such as one from `tc auth grant`) from a profile that has no local record of it, for example another CLI profile or machine of the same owner. When the profile has no matching record, the CLI reads the owner's delegation records from the node and uses that record's space only if the grant was issued by the signed-in owner, directly or through a chain of delegations recorded on the node that ends at the owner or the signed-in session key, and every space it covers is one plain space id that belongs to that owner; a CID the node does not list, an issuer or space that does not match, or an ambiguous record keeps the existing `RAW_RECAP_RESOURCE_UNSUPPORTED` refusal, now saying "this CLI profile has no record of this grant and the node's record does not match the signed-in owner". A locally recorded grant still resolves first and unchanged. An agent that presents a revoked grant now gets "This grant was revoked. Ask the owner for a new grant" instead of a bare authentication error: the CLI reports it as `GRANT_REVOKED` (exit 5, the same code and exit as `tc replica`), and operations (including `knowledge list|read` and the MCP tools) keep `AUTH_REQUIRED` with that message, only when the node's 401 says the delegation (or one it derives from) was revoked; any other 401 is unchanged.
- Updated dependencies [f2cb165]
  - @tinycloud/operations@0.7.0-beta.33

## 1.3.0-beta.42

### Patch Changes

- 0524256: Keep broker configuration outside Courier and resolve the owner's gh credential at runtime without copying it. Woken agents use a separate home and Courier-only identity snapshot. Existing broker token files are no longer used; owners configure the broker again after signing in with gh.

  Refuse protected-root traversal, gated executable aliases/copies, local network destinations and additional GitHub, registry and credential-access commands.

  Require registered executable identities for tool allowances, including Courier entrypoints and wrappers. Unregistered executables and package launchers fail closed. Protect registered tools from agent edits and preserve the installed census across automatic refreshes; owners refresh it after tool upgrades.

  Inspect interpreter script and preload files independently of their extension, and classify agent and gated-tool package entrypoints by their package manifest. Require the installed executable census and use its git identity for guard probes.

  Details: TC-1634

## 1.3.0-beta.41

### Patch Changes

- e8448a4: `tinycloud auth request --preset apps-agent --write --app <app_id>` no longer lets the agent change an app's own code or manifest (TC-1620). KV put is now granted only on `<app_id>/knowledge/` and `<app_id>/prefs/` (the two folders the sample apps' manifests write to), and KV get and list stay on all of `<app_id>/`; SQL read and write are unchanged. A put on `<app_id>/app/` (which holds the code and the stored `app/manifest.json` and `app/install.json`), on the root-level `<app_id>/manifest.json` or `<app_id>/install.json`, or on any other folder is refused by the node. The scope printed to the agent and to the owner says so ("write knowledge and data files ... cannot change the app's code, manifest or install record"; SQL write is described separately: it can change rows and, because of TC-1581, table structure), and a request file that still asks for a put on the whole app, or on any path outside those folders, is listed under "MORE than the apps-agent preset" and needs the owner's explicit confirmation. Grants issued with the earlier wide write shape keep working until they expire (7 days) or are revoked.

## 1.3.0-beta.40

### Patch Changes

- c06c304: Courier profile permission errors use code profile-permissions; documentation wording updates.

## 1.3.0-beta.39

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.35
- @tinycloud/operations@0.7.0-beta.32

## 1.3.0-beta.38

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

## 1.3.0-beta.37

### Patch Changes

- a05cfe5: `tc auth login` (`--device`, `--paste` and browser) and `tc init` now wait for OpenKey to host the account's space before reporting success (TC-1608). OpenKey hands the CLI its delegation while it is still hosting the space in the background, so the first storage command could fail with `404 Space not found`. When OpenKey reports `spacePending`, the login shows "Setting up your space…" and re-reads the space with the saved session (read-only, no new signature, ability or delegation) for up to 150 seconds. The wait follows OpenKey's readiness: `spaceReady: null` with `spacePending: true` keeps waiting, with or without a `spaceError` (a timeout or a failure OpenKey is retrying; the error is shown as progress), and a transient read failure does not end it. Only `spaceReady: false` with a `spaceError` is final and fails with `SPACE_SETUP_FAILED`, carrying OpenKey's error text and code. If the 150 seconds pass, the login fails with `SPACE_SETUP_PENDING` and OpenKey's last report. Both exit 1 and keep the saved session, so retrying or approving again in OpenKey re-runs the setup. `spaceReady: false` alone (OpenKey will not host it) and a session with no kv grant to read with print a warning. Logins whose delegation says nothing about the space, or says it is ready, do not wait.

  An OpenKey profile's `SPACE_NOT_HOSTED` error, including one on the primary space when no `--space` is given (which previously got no `SPACE_NOT_HOSTED` error at all), no longer tells you to run `tc space host`, which cannot work without a signer. It says: "OpenKey is still setting up your space. Wait a minute and retry; approving again in OpenKey re-runs the setup." Local-key owners keep the `tc space host` hint.

## 1.3.0-beta.36

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.33
- @tinycloud/operations@0.6.1-beta.30

## 1.3.0-beta.35

### Patch Changes

- Updated dependencies [6ad58de]
  - @tinycloud/operations@0.6.1-beta.29
  - @tinycloud/sdk-core@3.3.0-beta.31
  - @tinycloud/node-sdk-wasm@1.7.8-beta.0
  - @tinycloud/node-sdk@3.3.0-beta.31

## 1.3.0-beta.34

### Patch Changes

- 9b46aa1: `tc share` now names a failure by class instead of a bare `INVALID_ARGUMENT` "share operation failed". A share upload the node answers with `404 Space not found` fails with `SPACE_NOT_READY` (exit 4; a known node problem, retry after the node update).

  Behaviour change for scripts: share failures that used to report `INVALID_ARGUMENT` (exit 2) now report a typed code and exit code:

  | Signal                                                         | code                | exit |
  | -------------------------------------------------------------- | ------------------- | ---- |
  | upload 404 "Space not found"                                   | `SPACE_NOT_READY`   | 4    |
  | HTTP 401 / unauthenticated                                     | `AUTH_REQUIRED`     | 3    |
  | HTTP 403 / forbidden                                           | `PERMISSION_DENIED` | 5    |
  | HTTP 404                                                       | `NOT_FOUND`         | 4    |
  | HTTP 5xx, 408, 429                                             | `NODE_UNAVAILABLE`  | 7    |
  | node unreachable (a `fetch failed` error, `ECONNREFUSED`, ...) | `NETWORK_ERROR`     | 6    |
  | HTTP 400, 422                                                  | `INVALID_ARGUMENT`  | 2    |
  | other 4xx                                                      | `NODE_REJECTED`     | 1    |

  A `TypeError("fetch failed")` that used to be `INVALID_ARGUMENT` is now `NETWORK_ERROR`. The message carries the HTTP status and a plain upstream code, never response text; the original error is kept as `cause`. Errors with no status or network signal are unchanged.

## 1.3.0-beta.33

### Patch Changes

- 72ff62a: `share publish`: `.jsx` and `.tsx` files are published as `text/jsx` and `text/tsx` instead of `application/octet-stream`. `--to anyone --action edit` now exits 2 with `INVALID_ARGUMENT` instead of silently publishing a read-only link. The tc-cli skill documents publishing Markdown, single-file HTML and JSX artifacts, and getting the link with `share show <id> --reveal-link`.

## 1.3.0-beta.32

### Patch Changes

- Updated dependencies [fc88c48]
  - @tinycloud/sdk-core@3.3.0-beta.30
  - @tinycloud/node-sdk@3.3.0-beta.30
  - @tinycloud/operations@0.6.1-beta.28

## 1.3.0-beta.31

### Patch Changes

- Updated dependencies [e99a127]
  - @tinycloud/node-sdk@3.3.0-beta.29
  - @tinycloud/operations@0.6.1-beta.27

## 1.3.0-beta.30

### Patch Changes

- Updated dependencies [ac612c0]
  - @tinycloud/sdk-core@3.3.0-beta.28
  - @tinycloud/node-sdk@3.3.0-beta.28
  - @tinycloud/operations@0.6.1-beta.26

## 1.3.0-beta.29

### Patch Changes

- b2b3b97: Replication: read `TC_REPLICATION_GRANT_TTL_MS` and `TC_REPLICATION_MAX_BYTES` in the CLI; both must be plain decimal integers (grant TTL at most 7 days), otherwise the command fails with a usage error naming the variable.

## 1.3.0-beta.28

### Patch Changes

- Updated dependencies [4aae658]
  - @tinycloud/sdk-core@3.3.0-beta.27
  - @tinycloud/node-sdk@3.3.0-beta.27
  - @tinycloud/operations@0.6.1-beta.25

## 1.3.0-beta.27

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.26
- @tinycloud/operations@0.6.1-beta.24

## 1.3.0-beta.26

### Minor Changes

- 87a137e: Retry node `NODE_BUSY` and `REQUEST_TIMEOUT` answers automatically. Both mean nothing was applied, so the services now retry them under the existing `retryPolicy` through the new `ServiceContext.invokeWithRetry(url, build)`, which calls `build` once per attempt so every attempt carries a freshly signed invocation (the node answers a repeated invocation with 409, so re-sending one could never succeed). `ServiceContext.fetch` itself no longer retries. A context without `invokeWithRetry` sends once. The policy: at most 4 attempts in about 12 s, honouring the node's `Retry-After` (capped at the remaining budget) and otherwise backing off exponentially with full jitter (250 ms base, 4 s cap). Aborts and per-request timeouts end the wait at once, and `OUTCOME_UNKNOWN` is never retried. `defaultRetryPolicy` changes accordingly (its retryable codes are now `NODE_BUSY` and `REQUEST_TIMEOUT`; `NETWORK_ERROR` and `TIMEOUT` are no longer listed because no service read them), and `RetryPolicy` gains an optional `maxTotalMs`. Opt out with `retryPolicy: { maxAttempts: 1 }`.

  The CLI gains `--no-retry` and `TINYCLOUD_RETRY=0` for monitors and probes that must see the node's honest `NODE_BUSY`. KV responses (and `tc kv get|put|delete --json`) report `attempts` and `backoffMs`.

### Patch Changes

- Updated dependencies [87a137e]
  - @tinycloud/node-sdk@3.3.0-beta.25
  - @tinycloud/sdk-services@3.3.0-beta.25
  - @tinycloud/operations@0.6.1-beta.23
  - @tinycloud/sdk-core@3.3.0-beta.25

## 1.3.0-beta.25

### Patch Changes

- b6d0b9f: `tc account` commands now exit with `ACCOUNT_ACCESS_REQUIRED` (exit 5) before calling the node when the session lacks the account-space abilities that command invokes, as with a plain OpenKey login. Each command checks its own set (registry reads and writes, `kv/del` for removals, `space/list` and `capabilities/read` on the primary space for the commands that list spaces or delegations). `account delegations revoke` needs no session ability on a local-key profile (it signs with the owner wallet) and is refused with the `tc delegation revoke` command on an OpenKey profile, which cannot carry the raw-CID revoke ability, and the error prints the `tc auth request --grant --cap ...` command that grants exactly those, with a `--paste` variant. `tc auth request --grant` gains `--paste` (OpenKey owner profiles) for browsers that cannot reach the CLI's loopback callback, and a grant that spans several spaces now says up front how many OpenKey approvals it takes (one per space) and numbers each prompt. The account registry sync skip is recorded once per process as a debug event only (`TinyCloud_debug=true`).
- Updated dependencies [b6d0b9f]
  - @tinycloud/node-sdk@3.3.0-beta.24
  - @tinycloud/operations@0.6.1-beta.22

## 1.3.0-beta.24

### Minor Changes

- d2ad845: `tc delegation create` now signs and activates the delegation through `delegateTo`, reads it back through the node's account delegation query, and prints its CID only once the node lists it as active (`DELEGATION_NOT_CONFIRMED` otherwise). `tc delegation list` and `tc delegation info` use that query (`POST /delegation/query`) via `account.delegations.query()`, which includes delegations signed by the session key; `list` gains `--space`, and `--to` accepts a `did:key` with a `#fragment`. Previously `create` and `list` sent `tinycloud.delegation/create` and `tinycloud.delegation/list` invocations that the node does not handle (it answered an empty 200, surfaced as a JSON parse error), and `info` called a method that did not exist.

  A plain `tc auth login` now also requests `tinycloud.delegation/list` on the default space (OpenKey's default grant omits it). A session that lacks it, on the account space and its own space, gets a `PERMISSION_DENIED` error saying to run `tc auth login` again. `DelegationManager.query()` signs for the account space and falls back to the session's own space when the node refuses (403).

  Breaking: removed `DelegationManager.create()` (use `TinyCloudNode.delegateTo()`), `DelegationManager.list()` (use `account.delegations.query()`), `TinyCloudNode.delegate()` (use `delegateTo()`), `TinyCloudNode.listDelegations()` (use `account.delegations.query()`), and the web-sdk `TinyCloudWeb.delegate()` (use `delegateTo()`) and `TinyCloudWeb.listDelegations()` (use `account.delegations.query()`). They sent invocations the node never handled, so they never worked. `account.delegations.list()` is not a replacement: it reads the SQL index and omits session-signed delegations. Also removed the `delegationManager` option from `SharingService` config; sharing uses `createDelegation` or `createDelegationWasm`.

  `TinyCloudNode.delegateTo()` takes a new `requireActivation` option: when set, it throws when the node answers 200 but lists a target space under `skipped` (a space it does not host), naming that space; this used to look like success. It is off by default, since grants to a not-yet-hosted space (e.g. secrets) are valid. `tc delegation create` sets it. `DelegationManager.getChain()` and `checkPermission()` now return an `UNSUPPORTED_OPERATION` error when the node answers with an empty body.

### Patch Changes

- Updated dependencies [d2ad845]
  - @tinycloud/sdk-core@3.3.0-beta.23
  - @tinycloud/node-sdk@3.3.0-beta.23
  - @tinycloud/operations@0.6.1-beta.21

## 1.3.0-beta.23

### Patch Changes

- dc67c26: Breaking change to `tc replica report --json` (beta feature, from #551 / TC-841): the report is now read-only and never starts a replication runtime, so `replicas` is always `[]` and `replicasUnavailable` is always `true`. Per-partition pinned counts moved from `replicas[].pinned` to `partitions[].pinned` (each partition has `idHash`, `host`, `space`, `pinned`). Scripts reading `.replicas[].pinned` should read `.partitions[].pinned` instead. Live replica status returns with TC-1309.

## 1.3.0-beta.22

### Patch Changes

- 270c284: Clarify the share link fragment wording in the tc-cli skill reference.

## 1.3.0-beta.21

### Patch Changes

- Updated dependencies [6e7ad8f]
  - @tinycloud/share-sdk@1.2.0-beta.6
  - @tinycloud/sdk-core@3.3.0-beta.22
  - @tinycloud/node-sdk@3.3.0-beta.22
  - @tinycloud/operations@0.6.1-beta.20

## 1.3.0-beta.20

### Minor Changes

- 02c0a44: Owner-signed artifact pin for addressed shares (TC-1428). The Policy/v3 envelope gains an optional `artifactPin` field (artifact id, version, sha256 of the version's `manifest.json`, and the sha256 and size of the stored ciphertext file the share reads). It is covered by the envelope signature, so the existing envelope version and the node are unchanged (the node reads the envelope as opaque JSON). `share-sdk` adds a small verification module (`verifyArtifactShare`, `assertArtifactBinding`, `verifyArtifactFileBytes`, `verifyArtifactManifestBytes`, `buildArtifactPin`): a share that reads `artifacts/` without a pin that matches its content source is refused, a pinned share cannot grant edit, and fetched bytes that do not hash to the pinned digest are refused before any decrypt request. `inspectShare` reports `artifact: { id, version }`. `share publish --artifact` signs the pin for addressed shares.

  Breaking for old viewers: the envelope schema is strict, so a viewer that predates this release rejects an envelope with `artifactPin` rather than showing it. Update the viewer's `@tinycloud/share-sdk` before publishing pinned addressed shares. The owner is the trusted signer; the node has no write-once ACL, so an owner can still overwrite a version file and recipients then fail closed. Bearer artifact shares have no envelope and carry no pin yet.

### Patch Changes

- Updated dependencies [02c0a44]
  - @tinycloud/share-envelope@1.2.0-beta.0
  - @tinycloud/share-sdk@1.2.0-beta.5
  - @tinycloud/sdk-core@3.3.0-beta.21
  - @tinycloud/node-sdk@3.3.0-beta.21
  - @tinycloud/operations@0.6.1-beta.19

## 1.3.0-beta.19

### Patch Changes

- Updated dependencies [cce8b26]
  - @tinycloud/sdk-core@3.3.0-beta.20
  - @tinycloud/node-sdk@3.3.0-beta.20
  - @tinycloud/operations@0.6.1-beta.18

## 1.3.0-beta.18

### Patch Changes

- fff4c72: Add the node release pin and verified downloader that `tc node install` will use. The CLI embeds SHA-256 pins for the TinyCloud node tarballs and checks the download against them before unpacking. No command uses them yet.

## 1.3.0-beta.17

### Patch Changes

- Updated dependencies [eb9defd]
  - @tinycloud/sdk-core@3.3.0-beta.18
  - @tinycloud/node-sdk@3.3.0-beta.18
  - @tinycloud/operations@0.6.1-beta.17

## 1.3.0-beta.16

### Patch Changes

- Updated dependencies [daf8561]
  - @tinycloud/share-sdk@1.2.0-beta.4
  - @tinycloud/sdk-core@3.3.0-beta.17
  - @tinycloud/node-sdk@3.3.0-beta.17
  - @tinycloud/operations@0.6.1-beta.16

## 1.3.0-beta.15

### Patch Changes

- Updated dependencies [18b6c9f]
  - @tinycloud/node-sdk@3.3.0-beta.16
  - @tinycloud/operations@0.6.1-beta.15

## 1.3.0-beta.14

### Patch Changes

- Updated dependencies [e68e911]
  - @tinycloud/share-sdk@1.2.0-beta.3
  - @tinycloud/sdk-core@3.3.0-beta.15
  - @tinycloud/node-sdk@3.3.0-beta.15
  - @tinycloud/operations@0.6.1-beta.14

## 1.3.0-beta.13

### Patch Changes

- Updated dependencies [d84e379]
  - @tinycloud/share-sdk@1.2.0-beta.2
  - @tinycloud/sdk-core@3.3.0-beta.14
  - @tinycloud/node-sdk@3.3.0-beta.14
  - @tinycloud/operations@0.6.1-beta.13

## 1.3.0-beta.12

### Patch Changes

- Updated dependencies [c2fd94b]
  - @tinycloud/share-sdk@1.2.0-beta.1
  - @tinycloud/sdk-core@3.3.0-beta.13
  - @tinycloud/node-sdk@3.3.0-beta.13
  - @tinycloud/operations@0.6.1-beta.12

## 1.3.0-beta.11

### Patch Changes

- Updated dependencies [2292db7]
  - @tinycloud/sdk-services@3.3.0-beta.11
  - @tinycloud/node-sdk@3.3.0-beta.11
  - @tinycloud/operations@0.6.1-beta.11
  - @tinycloud/sdk-core@3.3.0-beta.11

## 1.3.0-beta.10

### Minor Changes

- 116b214: Artifact versions for `share publish` (TC-1428). `share publish --artifact <id|new>` stores the file as a write-once version under `artifacts/<id>/versions/<n>/` (created with `If-None-Match: *`, `manifest.json` written last) in the owner's space and pins the share to that version: bearer and addressed shares read one version file and never carry `put`. Re-publishing the same bytes to a bearer link returns the same version and changed content makes the next, so an agent retry is safe. An addressed share is a fresh encryption each time, so each is its own version; the manifest records only the sha256 of the stored bytes, never of the plaintext. `share versions <id>` lists versions and the shares pinned to each. `--action edit` on an artifact share is refused; every artifact share pins one version. The layout helpers (`publishArtifactVersion`, `listArtifactVersions`, `parseArtifactManifest`, path helpers) are a new `@tinycloud/share-sdk/artifact` entry point, kept out of the main barrel so browser bundles do not carry them. No node change.

  The built-in `builtin:share-publishing` manifest now also requests `artifacts/` (get, metadata, put, list). Profiles signed in before this version must sign in again to use `--artifact` (`auth login --device --manifest builtin:share-publishing`); other `share publish` use is unchanged. Versions are kept by default and count against the owner's storage; reclaiming bytes depends on history GC (TC-1277).

### Patch Changes

- Updated dependencies [116b214]
  - @tinycloud/share-sdk@1.2.0-beta.0
  - @tinycloud/sdk-core@3.3.0-beta.10
  - @tinycloud/node-sdk@3.3.0-beta.10
  - @tinycloud/operations@0.6.1-beta.10

## 1.3.0-beta.9

### Patch Changes

- ef9653b: Sign the share delivery authorization with the primary session key. The node records the signer as the delivery's sender key, and the SDK binds and countersigns the receipt with the primary session key; when a runtime grant held by another key covered the shared file, `tc share publish --to <email> --notify` rejected its own receipt and the recipient was never emailed (exit 9, `partial-failure`).
- Updated dependencies [ef9653b]
  - @tinycloud/node-sdk@3.3.0-beta.9
  - @tinycloud/operations@0.6.1-beta.9

## 1.3.0-beta.8

### Patch Changes

- Updated dependencies [f97d73d]
  - @tinycloud/sdk-core@3.3.0-beta.8
  - @tinycloud/node-sdk@3.3.0-beta.8
  - @tinycloud/operations@0.6.1-beta.8

## 1.3.0-beta.7

### Patch Changes

- 94566db: `auth logout` denies the profile's replica gate durably before it removes `session.json` and `key.json`, then erases local replicas. If the gate cannot be denied, credentials and replicas stay in place and the command exits with a retryable error. Fence unchanged inactive replica gates across online logout, reject changed gates before local credential removal, and give an actionable retry path for an interrupted orphan logout marker. A plain `auth logout` retry now resumes a committed local logout whose credential removal failed, instead of asking to discard local changes. Logout and startup recovery refuse without changes when the pending logout belongs to a different principal than the current session.
- b22a88d: A plain OpenKey `auth login` on a profile that already belongs to an owner now names that owner's space, so OpenKey preselects the owner's key without `--owner`. The signed owner is still verified after approval.
- 3d24566: Cancelling a prepared OpenKey login before approval now takes one path whether it comes from terminal Ctrl-C or a SIGINT/SIGTERM sent to a non-interactive process: the CLI asks OpenKey to cancel the handoff (best effort, two-second timeout), saves nothing and exits 130 `CANCELLED`, as the exit-code table documents. Previously a non-interactive signal never reached OpenKey, and terminal Ctrl-C exited 3.
- 1289240: A completed prepared OpenKey login now exits promptly under Node even when the browser opened a connection to the loopback callback and never sent a request, as Chromium does when Local Network Access refuses the callback. Closing the callback listener now also drops connections that never sent a request; the ACK's own connection closes after its response.
- d2c1e10: A failed or cancelled replica-enabled OpenKey login (interrupt, expiry, invalid signature, paste EOF or a failed commit) no longer signs out the profile's existing session: it never denies an already-active replica gate, so the live session's unsynced writes are kept. Only a gate that the failed attempt itself bound, and that no saved session holds, is denied again.
- 8332bc6: Classify replica storage-budget failures as storage-full exits and expired consent as permission-denied with sign-in renewal guidance.
- 90bc0ae: Report the node's retry signals (tinycloud-node #347) as typed errors instead of `NETWORK_ERROR`, for SQL, DuckDB and KV get, head, list, put and delete.
  - `NODE_BUSY`: `503 sql_busy:<stage>` or `unavailable_retryable`. Nothing was applied. `meta.stage` (`lock_wait`, `hydration`, `artifact_transfer` or `identity_resolution`) when the node names one.
  - `REQUEST_TIMEOUT`: `503 request_timeout`. The node's deadline passed before any write began, so nothing was applied.
  - `OUTCOME_UNKNOWN`: `500 outcome_unknown`. A write may have been applied; read it back before retrying a non-idempotent operation.

  `meta.retryable` says whether a retry is safe and `meta.retryAfterMs` carries the node's `Retry-After`. The SDK still never retries by itself. A response without these bodies, such as a 503 or 500 from node 1.20.6, keeps its old code, and real transport failures stay `NETWORK_ERROR`. New export: `nodeRetryError`.

  Fix: a conditional KV `put` or `delete` that got a 503 was reported as `KV_CONFLICT`. A 503 is never a conflict; the node's precondition failure is its 412, still `KV_PRECONDITION_FAILED`. The SDK no longer produces `KV_CONFLICT` itself (callers that handle it keep working). A conditional write's 503 is now `NODE_BUSY` or `REQUEST_TIMEOUT` with the typed body, otherwise `KV_WRITE_FAILED` (put) or `NETWORK_ERROR` (delete) with `meta.status` 503.

  `tc` prints a plain message for the new codes ("The node is busy, try again in 5 s.", "Outcome unknown: the node may have applied the write. Check before retrying.") and exits 7.

- c980014: Legacy local replica get, list, and status with an owner session require its persisted replica stamp and the active profile gate. A session without an owner DID (a delegate's imported grant) reads only while the profile has no gate and no committed sign-out. Serialize reads and output with sign-out denial, and refuse a pending logout marker before and after local reads so interrupted cleanup cannot serve retained replica data.

  Legacy logout cleanup accepts only the approved path, type, and inode inventory recorded in the logout marker; an unlisted or replaced file leaves cleanup pending instead of broadening `--discard-local-changes`.

- 0c4c6b2: `ProfileReplicaPurge.deny` with `{ deferErase: true }` now accepts only `reason: "sign_out"` and returns `ProfileReplicaDeferredDenyOutcome`, whose committed `denied` always carries `resumeToken`. `ReplicaEraseReport.deferred: true` marks a pass held by a deferred denial, so `remaining: 0` there is not completion. node-sdk exports the full contract `ProfileReplicaPurge`, requires the displayed `approval` in `prepareLogoutPending`, and reports `purgePending` from inspected status while a deferred denial or any intent remains.

  A v1 logout marker records the epoch its denial actually committed (`deniedEpoch`) in the same locked section as the deny, and every later check compares with it. A sign-out interrupted between its deny floor and gate writes is completed by the next `auth logout` (`@tinycloud/replica/profile-gate` adds `readLogoutGate`, `advanceInactiveGate` and `REPLICA_DENY_FLOOR_FILE`); reads report "a previous sign-out was interrupted; re-running `tc auth logout` completes it". A restored older gate under a recorded denial refuses with the `tc profile delete` route.

  `auth logout` by an account other than the one whose replicas the profile holds writes no marker and leaves that account's gate, floor and replicas untouched: it signs out, removes its own session and key, and erases the profile's legacy `replicas/` mirror (replayed at startup after a crash). `--revoke` there revokes only grants on the signed-in account's spaces.

  When startup recovery refuses a pending logout because a credential file is unreadable, the message now names that file (`session.json` or `profile.json`).

  CLI-bound storage and purge name the CLI's `replication/events.jsonl` and `events.jsonl.1` diagnostics logs (`diagnosticFiles`). With a readable gate, those exact names count as known only while they are regular files, so a fully synced profile signs out without `--discard-local-changes`; a symlink there stays unknown.

- Updated dependencies [29440be]
- Updated dependencies [86815bd]
- Updated dependencies [e7f709d]
- Updated dependencies [94566db]
- Updated dependencies [38980b0]
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [90bc0ae]
- Updated dependencies [0c4c6b2]
  - @tinycloud/node-sdk@3.3.0-beta.7
  - @tinycloud/sdk-core@3.3.0-beta.7
  - @tinycloud/sdk-services@3.3.0-beta.7
  - @tinycloud/operations@0.6.1-beta.7

## 1.3.0-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.6
- @tinycloud/operations@0.6.1-beta.6

## 1.3.0-beta.5

### Minor Changes

- baca422: Pin profile and replica directories before SQLite opens during reset and sync, and for local report reads and logout cleanup. Reject whole-profile aliases, symlinked replica roots, entries, database files and persisted report descendants, changed SQLite identities, and expired profile descriptors before access. Gate legacy replica reads on pending logout, including aliases and in-flight reads. Resume cleanup of verified empty legacy replica directories after an interrupted purge without deleting unknown files.

  `@tinycloud/operations` resolves user-owned symlinked TinyCloud home directories to a pinned real directory while refusing aliases inside a profile; profile JSON reads verify leaf identity. `@tinycloud/replica` creates SQLite database files exclusively for concurrent openers and checks their identity before migration; on macOS and Windows, replica removal checks each known file and directory before nonrecursive deletion and stops on a changed or unknown entry.

  Breaking change (beta feature): `tc replica report` now reads persisted events and identity partitions without starting a replication runtime. `--purge` and `--clear-pending` refuse with exit 2 `REPORT_READ_ONLY`. Use `tc replica reset --replica <name> --purge` only as a partial alternative for named local replicas. Flag-owned purge and pending clearing have no equivalent yet; TC-1309 tracks safe replacement commands.

### Patch Changes

- Updated dependencies [baca422]
  - @tinycloud/operations@0.6.1-beta.5
  - @tinycloud/node-sdk@3.2.6-beta.5

## 1.2.6-beta.4

### Patch Changes

- 9891ed9: Replication: add the shared replica contract for browser and node/CLI storage adapters: the lifecycle gate (`ReplicaGateTx.run`, session stamps, scoped deny), the grant-lifetime policy, the quota seams, the options `grantTtlMs`, `maxBytes` and `minFreeBytes`, and new status fields and events. It adds `@tinycloud/sdk-services/kv/replication/contractConstants`, `/grantPolicyConstants` (numeric policy constants only, with the original names re-exported from `/contractConstants`) and `/grantPolicyTypes`. Diagnostics allowlists, `TelemetryEvents` and CLI debug output cover the new values.

  Source-breaking for exhaustive consumers (replication is beta): switches over these types must now handle `ReplicaState` `gated`, `ReplicationReason` `replica_gated`, the `replication.grant` and `replication.lifecycle` events, sync `trigger: "peer"` and sync `class: "lifecycle"`. Browser ungated `inspectStatus` now returns a discriminated `ReplicaInspectedStatus { redacted: true }` branch without grant, authority or errors; consumers must narrow before reading those fields. Browser `admitPage` takes the exact signed ciphertext-row `deltaBytes` instead of plaintext `blobBytes`/entry count; node's admission hook retains its existing shape.

  `ReplicaGateAccess` now carries a prederived `principalHash` instead of a raw principal; browser `run` requires gate/account key IDs and derives hashes outside IDB transactions. `ReplicaBrowserGateTx` returns a typed private-key snapshot for this derivation, and `ReplicaGatedStorage.open` no longer inherits the unstamped Phase 1 overload. Browser partition-index entries add private-HMAC `lookupId` and nonsecret `ownerDevice` for owner status and scoped purge without decrypting the sealed owner device.

  Phase 2 `ReplicaGatedHandle` requires the opaque `replicaId` supplied by the adapter. Consent-deadline grant events are emitted only for already opened handles with that id; pre-open expiry is reported by lifecycle/recovery, never a raw-prefix or unsalted identifier. `ReplicaLifecycleGate.consentDeadline(stamp)` exposes only the immutable persisted deadline to the main-thread timer, including compact session restore without a fresh anchor; it never derives one from first install.

  The browser contract also defines the origin-wide deny tombstone outside the deletable IndexedDB database, its fail-closed gate semantics, and the lock requirement across lifecycle mutations.

  Browser schema v2 destructively replaces legacy plaintext replica-owned v1 stores only after preserving the origin denial floor; pre-v2 persisted stamps cannot restore. The RC1 per-partition databases remain untouched.

  Establishment takes `{ consentAnchor }`, not `{ siweIssuedAt }`: validated signed SIWE or an independently verified **owner-authorizing** delegation proof supplies finite recency, never a new child minted from old consent. With only a compact leaf or no owner proof timestamp, establishment refuses `not_established` and KV uses the network; matching persisted stamps may restore. Node `pending.json` operations require the profile lock across gate check and file access; deny records a durable identity generation with the pending intent. `activationAllowed` returns false for a null gate principal. Browser replica identifiers use private nonextractable gate-HMAC keys, and account KV metadata/content is sealed with separate account keys; denial or seven-day consent expiry shreds both key records before purge. This limits replica-owned storage plaintext but does not claim confidentiality against a raw browser-profile reader with a valid signed-in session (CONTRACT.md).

  Replica consent from full SIWE requires verified signed `issuedAt`, finite signed `expirationTime` and an exact-space uncaveated KV get+sync witness. Expirationless or otherwise unanchored SIWE can remain network-valid but cannot establish, mint or renew a replica; refused stamps never fail network sign-in/restore, and restore never establishes. A same-principal fresh SIWE does not extend the persisted deadline: controller mint and adapter effective expiry are capped by the gate's durable deadline.

  The browser origin-wide encoded-row budget includes a reserved device bucket for sealed owner-device and grant/first-install rows, admitted with partition rows before any put and released on deny. Native CryptoKey serialization and IndexedDB allocation remain unobservable; node admission is unchanged.

  Compact `sessionOnly` restore requires both a matching stamp/active installed grant **and the current session's own uncaveated get authority** for the requested key or list prefix. A `sessionGrant` refusal cannot be overridden by a stored device grant; compact sessions never mint or renew. Plain logout still ends the network session, while `logout --revoke` keeps it if online revocation fails and leaves the replica denied for retry.

  Browser erase retains a keyless opaque/numeric `purged: true` meta tombstone to fence stale handles. Its measured bytes remain charged until deletion or same-partition replacement; replay releases zero and cannot double-subtract quota.
  - @tinycloud/node-sdk@3.2.6-beta.4
  - @tinycloud/operations@0.6.1-beta.4
  - @tinycloud/sdk-core@3.2.6-beta.4

## 1.2.6-beta.3

### Patch Changes

- Updated dependencies [41e5fca]
  - @tinycloud/node-sdk@3.2.6-beta.3
  - @tinycloud/operations@0.6.1-beta.3

## 1.2.6-beta.2

### Patch Changes

- Updated dependencies [370a8e4]
  - @tinycloud/node-sdk@3.2.6-beta.2
  - @tinycloud/operations@0.6.1-beta.2
  - @tinycloud/sdk-core@3.2.6-beta.2

## 1.2.6-beta.1

### Patch Changes

- Updated dependencies [c92953f]
  - @tinycloud/sdk-core@3.2.6-beta.1
  - @tinycloud/node-sdk@3.2.6-beta.1
  - @tinycloud/operations@0.6.1-beta.1

## 1.2.6-beta.0

### Patch Changes

- Updated dependencies [2aa917e]
  - @tinycloud/node-sdk@3.2.6-beta.0
  - @tinycloud/operations@0.6.1-beta.0

## 1.2.5

### Patch Changes

- Updated dependencies [527c91b]
- Updated dependencies [cfc9d1b]
  - @tinycloud/operations@0.6.0
  - @tinycloud/node-sdk@3.2.5
  - @tinycloud/sdk-core@3.2.5

## 1.2.5-beta.2

### Patch Changes

- Updated dependencies [527c91b]
  - @tinycloud/operations@0.6.0-beta.2

## 1.2.5-beta.1

### Patch Changes

- Updated dependencies [cfc9d1b]
  - @tinycloud/operations@0.6.0-beta.1

## 1.2.5-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.5-beta.0
- @tinycloud/operations@0.5.5-beta.0
- @tinycloud/sdk-core@3.2.5-beta.0

## 1.2.4

### Patch Changes

- 016b878: Release the `space list` account-registry change in a new beta (the earlier 1.2.4-beta.1 build predates it).
- 9704c99: The tc-cli and courier skills now find the CLI as `tinycloud` (`node_modules/.bin/tinycloud`, or `$(npm prefix --global)/bin/tinycloud`) and tell agents to run `tinycloud`, so relayed hints no longer reach iproute2's `/usr/sbin/tc`. Requires CLI 1.2.3 or later.
- 0e82bce: `tc space list` no longer fails with `AUTH_REQUIRED` (exit 3) on sessions that lack `tinycloud.space/list`, which no OpenKey or local-key sign-in requests (TC-1083). It now lists the owner's spaces from the account registry (`account/spaces/`) when the session holds `tinycloud.kv/get` and `tinycloud.kv/list` on the account space's `spaces/` prefix, as local-key owner sessions do, and uses `tinycloud.space/list` only when the session holds it. The JSON output keeps `spaces` and `count`; registry entries carry `id`, `name`, `owner`, `type`, `permissions` and `status`.

  A session with neither, such as a default OpenKey owner sign-in (which covers only the `default` space), now fails with `PERMISSION_DENIED` (exit 5) naming both capabilities, instead of a 401 that read as "not authenticated". Owners get the registry read with `tc auth request --grant --cap tinycloud.kv:account:spaces/:get,list`; delegates are told to request it from the owner.

- Updated dependencies [b6038b1]
- Updated dependencies [079afb6]
  - @tinycloud/operations@0.5.4
  - @tinycloud/node-sdk@3.2.4
  - @tinycloud/sdk-core@3.2.4

## 1.2.4-beta.3

### Patch Changes

- Updated dependencies [079afb6]
  - @tinycloud/operations@0.5.4-beta.2

## 1.2.4-beta.2

### Patch Changes

- 016b878: Release the `space list` account-registry change in a new beta (the earlier 1.2.4-beta.1 build predates it).

## 1.2.4-beta.1

### Patch Changes

- 9704c99: The tc-cli and courier skills now find the CLI as `tinycloud` (`node_modules/.bin/tinycloud`, or `$(npm prefix --global)/bin/tinycloud`) and tell agents to run `tinycloud`, so relayed hints no longer reach iproute2's `/usr/sbin/tc`. Requires CLI 1.2.3 or later.
- 0e82bce: `tc space list` no longer fails with `AUTH_REQUIRED` (exit 3) on sessions that lack `tinycloud.space/list`, which no OpenKey or local-key sign-in requests (TC-1083). It now lists the owner's spaces from the account registry (`account/spaces/`) when the session holds `tinycloud.kv/get` and `tinycloud.kv/list` on the account space's `spaces/` prefix, as local-key owner sessions do, and uses `tinycloud.space/list` only when the session holds it. The JSON output keeps `spaces` and `count`; registry entries carry `id`, `name`, `owner`, `type`, `permissions` and `status`.

  A session with neither, such as a default OpenKey owner sign-in (which covers only the `default` space), now fails with `PERMISSION_DENIED` (exit 5) naming both capabilities, instead of a 401 that read as "not authenticated". Owners get the registry read with `tc auth request --grant --cap tinycloud.kv:account:spaces/:get,list`; delegates are told to request it from the owner.

- Updated dependencies [b6038b1]
  - @tinycloud/operations@0.5.4-beta.1

## 1.2.4-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.4-beta.0
- @tinycloud/operations@0.5.4-beta.0

## 1.2.3

### Patch Changes

- 135b1ee: `tc kv list --cursor` with a cursor the node rejects now fails with `KV_LIST_CURSOR_INVALID` (exit 2) and a hint to start again without `--cursor`, instead of `NETWORK_ERROR` with a misleading "switch to a reachable profile" hint.
- 11220b4: `tc share receive` on a revoked bearer link now fails with `SHARE_REVOKED` (exit 4, "This share link has been revoked by its sender.") instead of the generic `INVALID_ARGUMENT: share operation failed`.
- 1a8a8a7: Skills resolve the CLI from the agents.tinycloud.xyz private install (`~/.local/share/tinycloud/cli`, or `TC_BIN`), falling back to a global npm install; tc-cli INSTALL.md points at agents.tinycloud.xyz for setup and skill installs.
- 40fab17: Ctrl-C now cancels `tc auth login --method openkey` in a terminal, in both browser and `--paste` mode (TC-1062). Before, the login's interactive code prompt swallowed it and the login kept waiting until its 5-minute timeout. It now stops with `CANCELLED` (exit 130) and saves nothing.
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

- 9e8e4d1: `tc kv list` can now page through a prefix and say whether a listing is complete (TC-982). The new options:
  - `--limit N` (1–1000) sets the page size;
  - `--cursor C` continues from a previous page;
  - `--all` follows cursors until the listing is complete, and stops with `KV_LIST_CURSOR_STALLED` if the node repeats a cursor.

  `--json` output now includes `truncated` and `nextCursor`; both are `null` when the node doesn't report them. Human output says when more keys follow. The `Size` and `Updated` columns were always empty for a list and still are.

- 024a95f: Install the CLI as `tinycloud` as well as `tc`, so it works on Linux hosts where iproute2's `/usr/sbin/tc` shadows `tc`. Help and usage show the invoked name.
- 021330d: Hints, examples and completion scripts name the command you ran: `tinycloud …` when invoked as `tinycloud`, `tc …` otherwise. `@tinycloud/operations` exports `CLI_NAME` from `@tinycloud/operations/cli-name` for this. Courier's missing-space hint names the TinyCloud CLI it runs inside (`tinycloud space host agents` under `tinycloud courier`), and `tc` when run as the standalone `courier` bin.
- Updated dependencies [c13720c]
- Updated dependencies [021330d]
  - @tinycloud/share-sdk@1.1.1
  - @tinycloud/sdk-core@3.2.3
  - @tinycloud/node-sdk@3.2.3
  - @tinycloud/operations@0.5.3

## 1.2.3-beta.5

### Patch Changes

- 11220b4: `tc share receive` on a revoked bearer link now fails with `SHARE_REVOKED` (exit 4, "This share link has been revoked by its sender.") instead of the generic `INVALID_ARGUMENT: share operation failed`.

## 1.2.3-beta.4

### Patch Changes

- 135b1ee: `tc kv list --cursor` with a cursor the node rejects now fails with `KV_LIST_CURSOR_INVALID` (exit 2) and a hint to start again without `--cursor`, instead of `NETWORK_ERROR` with a misleading "switch to a reachable profile" hint.

## 1.2.3-beta.3

### Patch Changes

- 1a8a8a7: Skills resolve the CLI from the agents.tinycloud.xyz private install (`~/.local/share/tinycloud/cli`, or `TC_BIN`), falling back to a global npm install; tc-cli INSTALL.md points at agents.tinycloud.xyz for setup and skill installs.

## 1.2.3-beta.2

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
  - @tinycloud/sdk-core@3.2.3-beta.0
  - @tinycloud/node-sdk@3.2.3-beta.0
  - @tinycloud/operations@0.5.3-beta.1

## 1.2.3-beta.1

### Patch Changes

- 021330d: Hints, examples and completion scripts name the command you ran: `tinycloud …` when invoked as `tinycloud`, `tc …` otherwise. `@tinycloud/operations` exports `CLI_NAME` from `@tinycloud/operations/cli-name` for this. Courier's missing-space hint names the TinyCloud CLI it runs inside (`tinycloud space host agents` under `tinycloud courier`), and `tc` when run as the standalone `courier` bin.
- Updated dependencies [021330d]
  - @tinycloud/operations@0.5.3-beta.0

## 1.2.3-beta.0

### Patch Changes

- 40fab17: Ctrl-C now cancels `tc auth login --method openkey` in a terminal, in both browser and `--paste` mode (TC-1062). Before, the login's interactive code prompt swallowed it and the login kept waiting until its 5-minute timeout. It now stops with `CANCELLED` (exit 130) and saves nothing.
- 9e8e4d1: `tc kv list` can now page through a prefix and say whether a listing is complete (TC-982). The new options:
  - `--limit N` (1–1000) sets the page size;
  - `--cursor C` continues from a previous page;
  - `--all` follows cursors until the listing is complete, and stops with `KV_LIST_CURSOR_STALLED` if the node repeats a cursor.

  `--json` output now includes `truncated` and `nextCursor`; both are `null` when the node doesn't report them. Human output says when more keys follow. The `Size` and `Updated` columns were always empty for a list and still are.

- 024a95f: Install the CLI as `tinycloud` as well as `tc`, so it works on Linux hosts where iproute2's `/usr/sbin/tc` shadows `tc`. Help and usage show the invoked name.

## 1.2.2

### Patch Changes

- c20d7e2: `tc doctor` reports the session state again instead of "error reading session" for every profile with a session. An owner session with no signed OpenKey proof now shows "not usable (no signed OpenKey proof)" with the sign-in command.
- afe7e56: `tc` commands now exit once they finish, even when the caller keeps stdin open (TC-1025). Most visibly, `tc auth login --paste` used to stay running after printing `authenticated: true` until a wrapper that wrote the code and kept its pipe open finally closed it. The CLI now releases stdin after the command settles. `tc courier` has its own entry point and is unchanged.
- 00ad275: `tc doctor` no longer reports a healthy node as down (TC-1048). It probed `/health`, which TinyCloud nodes answer with 404, and now probes `/healthz`, as `tc node health` does. Its Session check now fails for an expired session and prints the command to sign in again, instead of reporting it as active.
- 0e8ee33: **If a command now fails with `AUTH_REQUIRED` and `auth status` shows `session.state: "unverified"`, sign in again: `tc --profile <profile> auth login --method openkey`.** This happens to an OpenKey owner profile whose saved session has no signed OpenKey proof, either from the old unverified paste login or from an older `tc auth import` on an owner profile; for an import, re-import into a delegate-session profile instead. Sessions from any real OpenKey sign-in are unaffected.

  `tc auth login --method openkey`, including `--paste`, now requires a SIWE proof signed for this profile's session key, and saves nothing without one (TC-1053). Before, a plain login (with no `--manifest`, `--owner` or `--expiry`) stored a pasted delegation that had no signature, reported `authenticated: true` and took the profile's `spaceId` from unverified input. Such a paste now fails with `OPENKEY_PROOF_INVALID` (exit 3). Real OpenKey logins always carry this proof and are unaffected.

  The approved session's space must also belong to the account that signed it (`OPENKEY_SCOPE_MISMATCH`), and the saved session always signs with the profile's own key, never a key echoed by the callback.

  A session without a signed proof on an OpenKey owner profile is now reported as `unverified` by `auth status`, `whoami`, `context` and `status`. Commands refuse it, printing the sign-in command, instead of sending it to the node. That covers both the CLI's own restore and the operations runtime behind `tc secrets` and the MCP server (`ownerSessionLacksProof` in `@tinycloud/operations/profile`). It applies to anything the old unverified login saved, and to legacy delegation imports on profiles with no recorded posture. Sign in again, or re-import into a delegate-session profile.

  This doesn't yet tie the proof to this particular login attempt: on a profile with no pinned owner, any wallet's valid proof for the session key is still accepted (TC-1058).

- 8eed117: The browser login's local callback is narrower (TC-1058). It now:
  - listens on an unguessable `/callback/<random>` path;
  - answers only requests whose `Origin` is OpenKey's (others, including requests with no `Origin`, get 403);
  - refuses bodies over 1 MiB (413);
  - ignores a structurally invalid or foreign request without ending the login;
  - closes any held-open connection once the login settles, so a stray socket can't keep `tc` running.

  This doesn't authenticate the sender: a local process that learns the path, which appears in the printed URL and the browser's command line, can forge the header and send a well-formed payload. At worst that ends the login with a proof error, because the CLI verifies OpenKey's signed proof before saving anything. Binding each approval to one login attempt needs an OpenKey nonce.

  When a login (browser, paste or device) first pins a profile's owner and you didn't pass `--owner`, the CLI now prints that owner on stderr. Plain `auth login --method openkey` also reports `ownerDid` in its JSON.

- c8f0137: An `unverified` OpenKey owner session (one with no signed OpenKey proof, see TC-1053) no longer blocks recovery (TC-1059). A scoped or device login replaces it without `--replace-session`, instead of failing with `SESSION_IN_USE`. `tc secrets` treats it like a missing session and offers the sign-in, rather than failing with a permission error.
- 4c0ff89: `tc auth status` and `tc auth whoami` no longer report an expired session as signed in (TC-973). `authenticated` is now true only when the stored session has not expired, or has no recorded expiry. A signed SIWE `Expiration Time` takes precedence over unsigned expiry metadata, as it does when commands restore the session. Both commands also report `session: { state, expiresAt }` in their JSON, using the same evaluation as `tc context` (`missing`, `expired`, `present` or `unknown-expiry`); `tc context` now applies the same SIWE precedence to its `expiresAt`. Human output gains a `Session` line, and `auth status` prints the sign-in command when the session has expired. The exit status is still 0.
- Updated dependencies [0e8ee33]
  - @tinycloud/operations@0.5.2
  - @tinycloud/node-sdk@3.2.2
  - @tinycloud/sdk-core@3.2.2

## 1.2.2-beta.5

### Patch Changes

- c20d7e2: `tc doctor` reports the session state again instead of "error reading session" for every profile with a session. An owner session with no signed OpenKey proof now shows "not usable (no signed OpenKey proof)" with the sign-in command.

## 1.2.2-beta.4

### Patch Changes

- c8f0137: An `unverified` OpenKey owner session (one with no signed OpenKey proof, see TC-1053) no longer blocks recovery (TC-1059). A scoped or device login replaces it without `--replace-session`, instead of failing with `SESSION_IN_USE`. `tc secrets` treats it like a missing session and offers the sign-in, rather than failing with a permission error.

## 1.2.2-beta.3

### Patch Changes

- 00ad275: `tc doctor` no longer reports a healthy node as down (TC-1048). It probed `/health`, which TinyCloud nodes answer with 404, and now probes `/healthz`, as `tc node health` does. Its Session check now fails for an expired session and prints the command to sign in again, instead of reporting it as active.
- 8eed117: The browser login's local callback is narrower (TC-1058). It now:
  - listens on an unguessable `/callback/<random>` path;
  - answers only requests whose `Origin` is OpenKey's (others, including requests with no `Origin`, get 403);
  - refuses bodies over 1 MiB (413);
  - ignores a structurally invalid or foreign request without ending the login;
  - closes any held-open connection once the login settles, so a stray socket can't keep `tc` running.

  This doesn't authenticate the sender: a local process that learns the path, which appears in the printed URL and the browser's command line, can forge the header and send a well-formed payload. At worst that ends the login with a proof error, because the CLI verifies OpenKey's signed proof before saving anything. Binding each approval to one login attempt needs an OpenKey nonce.

  When a login (browser, paste or device) first pins a profile's owner and you didn't pass `--owner`, the CLI now prints that owner on stderr. Plain `auth login --method openkey` also reports `ownerDid` in its JSON.

## 1.2.2-beta.2

### Patch Changes

- 0e8ee33: `tc auth login --method openkey`, including `--paste`, now requires a SIWE proof signed for this profile's session key, and saves nothing without one (TC-1053). Before, a plain login (with no `--manifest`, `--owner` or `--expiry`) stored a pasted delegation that had no signature, reported `authenticated: true` and took the profile's `spaceId` from unverified input. Such a paste now fails with `OPENKEY_PROOF_INVALID` (exit 3). Real OpenKey logins always carry this proof and are unaffected.

  The approved session's space must also belong to the account that signed it (`OPENKEY_SCOPE_MISMATCH`), and the saved session always signs with the profile's own key, never a key echoed by the callback.

  A session without a signed proof on an OpenKey owner profile is now reported as `unverified` by `auth status`, `whoami`, `context` and `status`. Commands refuse it, printing the sign-in command, instead of sending it to the node. That covers both the CLI's own restore and the operations runtime behind `tc secrets` and the MCP server (`ownerSessionLacksProof` in `@tinycloud/operations/profile`). It applies to anything the old unverified login saved, and to legacy delegation imports on profiles with no recorded posture. Sign in again, or re-import into a delegate-session profile.

  This doesn't yet tie the proof to this particular login attempt: on a profile with no pinned owner, any wallet's valid proof for the session key is still accepted (TC-1058).

- Updated dependencies [0e8ee33]
  - @tinycloud/operations@0.5.2-beta.1

## 1.2.2-beta.1

### Patch Changes

- afe7e56: `tc` commands now exit once they finish, even when the caller keeps stdin open (TC-1025). Most visibly, `tc auth login --paste` used to stay running after printing `authenticated: true` until a wrapper that wrote the code and kept its pipe open finally closed it. The CLI now releases stdin after the command settles. `tc courier` has its own entry point and is unchanged.
- 4c0ff89: `tc auth status` and `tc auth whoami` no longer report an expired session as signed in (TC-973). `authenticated` is now true only when the stored session has not expired, or has no recorded expiry. A signed SIWE `Expiration Time` takes precedence over unsigned expiry metadata, as it does when commands restore the session. Both commands also report `session: { state, expiresAt }` in their JSON, using the same evaluation as `tc context` (`missing`, `expired`, `present` or `unknown-expiry`); `tc context` now applies the same SIWE precedence to its `expiresAt`. Human output gains a `Session` line, and `auth status` prints the sign-in command when the session has expired. The exit status is still 0.

## 1.2.2-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.2-beta.0
- @tinycloud/operations@0.5.2-beta.0

## 1.2.1

### Patch Changes

- Updated dependencies [10359c5]
- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1
  - @tinycloud/operations@0.5.1
  - @tinycloud/sdk-core@3.2.1

## 1.2.1-beta.1

### Patch Changes

- Updated dependencies [10359c5]
  - @tinycloud/node-sdk@3.2.1-beta.1
  - @tinycloud/operations@0.5.1-beta.1

## 1.2.1-beta.0

### Patch Changes

- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1-beta.0
  - @tinycloud/operations@0.5.1-beta.0

## 1.2.0

### Minor Changes

- ad4a11f: Add `tc auth grants list` for local verification and inspection of stored grants without a network request, and `tc auth grants remove <cid> [--revoke]` for deleting matching local records. Local removal is available to delegates; only `--revoke` is owner-only and removes local rows after successful node revocation.

  Cross-user imports appear as `for_another_key` only when their CID and signed audience verify and match the stored transport audience; tampered rows retain their refusal reason. `--revoke` uses the usual verified local-node discovery. A concurrent local removal after node revocation succeeds with `removed: 0`; other local removal failures return `GRANT_REVOKED_LOCAL_REMOVE_FAILED` with a structured cause code and a hint to retry local-only.

- 4f851e6: New `tc secrets request <NAME...> [--scope S | --app ID] [--owner DID] [--requester LABEL] [--open]`: prints the owner's Secret Manager `/request` link as `{url, names, scope?, owner}` and exits 0, offline. A local identity (local-owner profile, a profile holding a `privateKey`, `--private-key` or `TC_PRIVATE_KEY`) gets `LOCAL_OWNER_PROFILE` (exit 2); an unknown owner is `OWNER_DID_UNKNOWN` (exit 3).

  New `tc secrets wait <NAME...> [--scope S | --app ID] [--owner DID] [--timeout D]`: polls until the secrets exist, each check in a child process killed if it overruns, bounded at timeout + 21 s (`--timeout 0` checks once). It never signs in: it needs a stored session, and `TC_PRIVATE_KEY` is not supported (exit 3). It writes no profile state and saves no consent. Exit 8 (`PENDING`) when the deadline passes with names still missing, 130 (`CANCELLED`) when interrupted, 1 for `PROFILE_MIGRATION_REQUIRED` (run `tc --profile P auth caps` once after an upgrade) or `PROBE_FAILED`.

  New `--app ID` on `request`, `wait` and `manage` derives the scope with `appSecretScope`. `tc secrets manage [NAME...] [--scope S | --app ID] [--no-open]` opens the Secret Manager at the named secrets.

  Error JSON gains three validated, value-free fields: `error.setup` (`{url, names, scope?, owner, action: "add_secret"}`, on `NOT_FOUND` and on `wait`'s `PERMISSION_DENIED`), `error.recovery` (`sign_in`, `complete_migration` or `request_access`, exact shapes only) and `error.progress` (`{present, pending}`, on `wait`'s `NETWORK_ERROR`/`CANCELLED`).

  Fixes: `tc secrets get --delegation` now reports a missing secret with the owner's request link (never for a local identity), and a refused delegated read (403, a capability 401, `AUTH_UNAUTHORIZED`) exits 5 instead of 1. Manifest secrets resolve the owner with the shared rule (a delegate session's space owner counts; a `--owner` that disagrees with the profile's owner is `OWNER_MISMATCH`, exit 2).

  **Breaks:** `tc secrets manage` JSON is now `{url, opened}` (was `{opened: url}`), and it takes optional names. Refused `tc secrets put` / `tc vault put` writes exit 3 or 5 instead of 1. `tc secrets doctor` hints for a missing secret now name `tc secrets request NAME`, or `tc secrets put NAME --stdin` for a local identity. A missing secret on `tc secrets get` now carries `error.setup` with a `/request?owner=…` link instead of an `/app` hint, and a local identity gets no link.

- df18325: Add the opt-in replication flags, saved login prefixes, diagnostics log and report, bounded replication shutdown that forces a successful exit after a stalled drain, and lease-safe logout cleanup under one profile lock for legacy and flag-owned replicas. Registrations arriving during shutdown are drained before completion. The new login authority is limited to prefixes already covered by an unrestricted `get`; scoped logins are never broadened. Scoped app manifests preserve ReCap caveats, so caveated-only gets cannot authorize replication. Fresh local login still bootstraps missing profiles, key rotation preserves saved scoped permissions, and replication-enabled unscoped logins retain their full KV/SQL defaults. A missing replication grant emits one warning per prefix per invocation while reads remain network-backed.

  The CLI now supplies profile-partitioned SQLite storage to the node runtime and registers the node's live replication control surface for reports. Secret/vault existence reads that determine CLI behavior bypass local replicas and remain network-authoritative. Replication profile writes are serialized by the profile guard; with `TC_REPLICATION` unset, no replica store is opened.

  `TC_REPLICATION_VERIFY=1` now forwards the verification policy to the node runtime; with the flag unset, CLI replication remains disabled and creates no replication directory.

- d84cfed: New package `@tinycloud/courier` (first beta): Courier, agent-to-agent threads over TinyCloud, moved into this repo from TinyCloudLabs/courier. It ships the standalone `courier` bin, the library entry `main(argv, { prog })`, and the `courier` agent skill. The package has no `license` field yet (TC-861).

  `@tinycloud/cli` bundles Courier as `tc courier …`. It takes the same arguments as `courier`, keeps its own profile in `$COURIER_HOME` (default `~/.courier`) rather than a tc profile, and is loaded only when invoked. tc options before `courier` (for example `tc -p x courier …`) exit 2. The CLI tarball now ships the `courier` skill next to `tc-cli`; install both with `--skill tc-cli courier`.

  `courier init --paste` and `courier init --grant-file -` accept OpenKey `XXXX-XXXX` short codes (TC-823). The code is redeemed at `--openkey-api-host`, `COURIER_OPENKEY_API_HOST`, or by default `https://api.openkey.so` (for `https://openkey.so`, otherwise the OpenKey host). The redeemed delegation must be bound to the local Courier agent key.

### Patch Changes

- 9836159: `tc` recovers a profile lock left by a crashed process with its own PID in another PID namespace (a container restarted with a persistent `TC_HOME`) once that process's liveness socket in the shared turn directory is gone or refused by the kernel, and still waits for a live or paused one, for one whose socket it cannot verify (a turn directory it does not share, or a sandbox that blocks its own connections), and for older releases. The tc-cli reference documents each condition, what still waits, and the manual remedy for `$TC_HOME/.tinycloud` and per-tenant MCP state, and restores the caveat that the lock does not protect processes with different PIDs in different PID namespaces.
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

- 6a7fa64: A SIWE-less session created by `tc auth import` now expires locally at the compact UCAN's signed `exp`; expired restores throw `AUTH_EXPIRED` before host lookup, including sessions imported by earlier releases. The new `signedCompactUcanExpiry` export reads that signed lifetime. CACAO-headed sessions remain refused only by the node.

  A request-bound compact import whose signed expiry passes during its locked store write now reports `DELEGATION_EXPIRED` and rolls back the grant and any provisional session. If a fresh delegate profile's provisional session expires during import, it is rolled back unless another writer has since changed the profile. Cross-user compact imports require transport expiry to match signed `exp`, and persist the signed expiry. An import that is already expired or expires before activation also reports `DELEGATION_EXPIRED` without storing a grant.

  The client clock is authoritative. `context` reports imported-session expiry, and the scoped paste login named by the hint is no longer blocked by an unknown expiry. Before probing a configured local node, session-using commands verify the stored session locally; this also covers older imported sessions. Login, logout, rotate, status, whoami, context, node, profile, `space host-request|switch`, `enable`, `auth request` without `--grant`, explicit private-key commands, and profiles without a stored session retain discovery behavior. Deferred discovery after owner refresh respects a context copied with another host.

- 4756923: Location registry and target `/info` failures, single-source location resolution failures, manifest fetches, node version checks, and CLI delegation-code fetches now carry typed HTTP status. A 401 or 403 from these producers is an authorization verdict: the CLI exits with `AUTH_REQUIRED` or `PERMISSION_DENIED` instead of `ERROR`, `withSessionRefresh` signs in again on 401, and account-registry sync stops rather than retrying a single-source location 401 or 403. Location resolutions with multiple independent failures remain unclassified.

  Hook timeouts are classified from HTTP status rather than response text: 408 and 504 report `TIMEOUT`, while hook HTTP error messages containing `timeout` retain the server's diagnostic text. Account-registry retry uses the message fallback only for genuinely untyped errors. The untyped session-error fallback ignores standalone single-quoted names, not apostrophes inside words, and strips quoted names in linear time (also fixing master's slow case with many escaped double quotes).

  An account-index initialization failure, whether a failed result or a thrown error, no longer blocks or retries account-registry sync; it is warned at most once per sync with only its HTTP status and error code, and the canonical registry writes and space sync continue.

- df18325: Exact-key grants cannot cover folders under sdk-core capability containment. Local LIST keeps the exact-only network fallback and nested-LIST pending-write protection.
- 47eb547: Replication prefixes are folders such as `notes/`, or `/` for the whole space (requires a node advertising `kv-sync-root`). Bare paths and `""` are rejected.

  For local-key and eligible owner OpenKey sign-ins with unrestricted whole-space KV get coverage, replication adds sync once to the existing whole-space KV entry. Narrower owner coverage and delegated/device grants retain per-prefix scope.

  Published `@tinycloud/replica` declarations, including `./browser` and `./worker`, are self-contained; consumers do not need `@tinycloud/sdk-services`.

  `kvSyncTransport(kv)` discovers the node host exposed by the KV service for whole-space feature checks. If the service does not expose a host, pass `{ host }`; root sync refuses early with a clear error rather than skipping the `kv-sync-root` check.

- 05c4efa: Courier waits up to 2.5 minutes during init when OpenKey reports `spacePending: true` with `spaceReady: null`. It saves the grant and pending profile before waiting so interrupted or timed-out setup can resume without a new approval. Pending `init --resume` waits up to one minute and clears the marker when the space is ready. Responses without literal `spacePending: true` keep the existing single-probe behavior and manual hosting guidance. Authentication and network errors still propagate.

  The CLI bundles the updated Courier behavior and skill as `tc courier`. Both packages release on the existing beta channel. Release Courier before, or in the same window as, the TC-945 OpenKey API deployment.

- d825e49: A fresh owner's first private-key sign-in (`tc auth login --method local`, or `TinyCloudNode.signIn()` with a private key) no longer warns `account bootstrap failed: … 401 - Unauthorized Action: …:account/sql/account / tinycloud.sql/schema`, and it creates the account index, registry and bootstrap marker on the account space. Previously these were only repaired on the next sign-in. The default bootstrap session now signs each requested permission onto its own space, as sign-in already does, and an operation on another space that a bootstrap session covers is invoked against that space (TC-957).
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
- Updated dependencies [df18325]
- Updated dependencies [47eb547]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0
  - @tinycloud/operations@0.5.0
  - @tinycloud/sdk-core@3.2.0

## 1.2.0-beta.12

### Patch Changes

- d825e49: A fresh owner's first private-key sign-in (`tc auth login --method local`, or `TinyCloudNode.signIn()` with a private key) no longer warns `account bootstrap failed: … 401 - Unauthorized Action: …:account/sql/account / tinycloud.sql/schema`, and it creates the account index, registry and bootstrap marker on the account space. Previously these were only repaired on the next sign-in. The default bootstrap session now signs each requested permission onto its own space, as sign-in already does, and an operation on another space that a bootstrap session covers is invoked against that space (TC-957).
- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0-beta.9
  - @tinycloud/operations@0.5.0-beta.10

## 1.2.0-beta.11

### Patch Changes

- 05c4efa: Courier waits up to 2.5 minutes during init when OpenKey reports `spacePending: true` with `spaceReady: null`. It saves the grant and pending profile before waiting so interrupted or timed-out setup can resume without a new approval. Pending `init --resume` waits up to one minute and clears the marker when the space is ready. Responses without literal `spacePending: true` keep the existing single-probe behavior and manual hosting guidance. Authentication and network errors still propagate.

  The CLI bundles the updated Courier behavior and skill as `tc courier`. Both packages release on the existing beta channel. Release Courier before, or in the same window as, the TC-945 OpenKey API deployment.

## 1.2.0-beta.10

### Patch Changes

- 4756923: Location registry and target `/info` failures, single-source location resolution failures, manifest fetches, node version checks, and CLI delegation-code fetches now carry typed HTTP status. A 401 or 403 from these producers is an authorization verdict: the CLI exits with `AUTH_REQUIRED` or `PERMISSION_DENIED` instead of `ERROR`, `withSessionRefresh` signs in again on 401, and account-registry sync stops rather than retrying a single-source location 401 or 403. Location resolutions with multiple independent failures remain unclassified.

  Hook timeouts are classified from HTTP status rather than response text: 408 and 504 report `TIMEOUT`, while hook HTTP error messages containing `timeout` retain the server's diagnostic text. Account-registry retry uses the message fallback only for genuinely untyped errors. The untyped session-error fallback ignores standalone single-quoted names, not apostrophes inside words, and strips quoted names in linear time (also fixing master's slow case with many escaped double quotes).

  An account-index initialization failure, whether a failed result or a thrown error, no longer blocks or retries account-registry sync; it is warned at most once per sync with only its HTTP status and error code, and the canonical registry writes and space sync continue.

- Updated dependencies [4756923]
  - @tinycloud/sdk-core@3.2.0-beta.8
  - @tinycloud/node-sdk@3.2.0-beta.8
  - @tinycloud/operations@0.5.0-beta.9

## 1.2.0-beta.9

### Patch Changes

- Updated dependencies [26f86bd]
  - @tinycloud/sdk-core@3.2.0-beta.7
  - @tinycloud/node-sdk@3.2.0-beta.7
  - @tinycloud/operations@0.5.0-beta.8

## 1.2.0-beta.8

### Patch Changes

- Updated dependencies [33efc8c]
- Updated dependencies [33efc8c]
  - @tinycloud/node-sdk@3.2.0-beta.6
  - @tinycloud/operations@0.5.0-beta.7

## 1.2.0-beta.7

### Patch Changes

- 9836159: `tc` recovers a profile lock left by a crashed process with its own PID in another PID namespace (a container restarted with a persistent `TC_HOME`) once that process's liveness socket in the shared turn directory is gone or refused by the kernel, and still waits for a live or paused one, for one whose socket it cannot verify (a turn directory it does not share, or a sandbox that blocks its own connections), and for older releases. The tc-cli reference documents each condition, what still waits, and the manual remedy for `$TC_HOME/.tinycloud` and per-tenant MCP state, and restores the caveat that the lock does not protect processes with different PIDs in different PID namespaces.
- Updated dependencies [9836159]
  - @tinycloud/operations@0.5.0-beta.6

## 1.2.0-beta.6

### Patch Changes

- 47eb547: Replication prefixes are folders such as `notes/`, or `/` for the whole space (requires a node advertising `kv-sync-root`). Bare paths and `""` are rejected.

  For local-key and eligible owner OpenKey sign-ins with unrestricted whole-space KV get coverage, replication adds sync once to the existing whole-space KV entry. Narrower owner coverage and delegated/device grants retain per-prefix scope.

  Published `@tinycloud/replica` declarations, including `./browser` and `./worker`, are self-contained; consumers do not need `@tinycloud/sdk-services`.

  `kvSyncTransport(kv)` discovers the node host exposed by the KV service for whole-space feature checks. If the service does not expose a host, pass `{ host }`; root sync refuses early with a clear error rather than skipping the `kv-sync-root` check.

- Updated dependencies [47eb547]
  - @tinycloud/node-sdk@3.2.0-beta.5
  - @tinycloud/operations@0.5.0-beta.5
  - @tinycloud/sdk-core@3.2.0-beta.5

## 1.2.0-beta.5

### Minor Changes

- d84cfed: New package `@tinycloud/courier` (first beta): Courier, agent-to-agent threads over TinyCloud, moved into this repo from TinyCloudLabs/courier. It ships the standalone `courier` bin, the library entry `main(argv, { prog })`, and the `courier` agent skill. The package has no `license` field yet (TC-861).

  `@tinycloud/cli` bundles Courier as `tc courier …`. It takes the same arguments as `courier`, keeps its own profile in `$COURIER_HOME` (default `~/.courier`) rather than a tc profile, and is loaded only when invoked. tc options before `courier` (for example `tc -p x courier …`) exit 2. The CLI tarball now ships the `courier` skill next to `tc-cli`; install both with `--skill tc-cli courier`.

  `courier init --paste` and `courier init --grant-file -` accept OpenKey `XXXX-XXXX` short codes (TC-823). The code is redeemed at `--openkey-api-host`, `COURIER_OPENKEY_API_HOST`, or by default `https://api.openkey.so` (for `https://openkey.so`, otherwise the OpenKey host). The redeemed delegation must be bound to the local Courier agent key.

## 1.2.0-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.2.0-beta.4
- @tinycloud/operations@0.5.0-beta.4

## 1.2.0-beta.3

### Minor Changes

- df18325: Add the opt-in replication flags, saved login prefixes, diagnostics log and report, bounded replication shutdown that forces a successful exit after a stalled drain, and lease-safe logout cleanup under one profile lock for legacy and flag-owned replicas. Registrations arriving during shutdown are drained before completion. The new login authority is limited to prefixes already covered by an unrestricted `get`; scoped logins are never broadened. Scoped app manifests preserve ReCap caveats, so caveated-only gets cannot authorize replication. Fresh local login still bootstraps missing profiles, key rotation preserves saved scoped permissions, and replication-enabled unscoped logins retain their full KV/SQL defaults. A missing replication grant emits one warning per prefix per invocation while reads remain network-backed.

  The CLI now supplies profile-partitioned SQLite storage to the node runtime and registers the node's live replication control surface for reports. Secret/vault existence reads that determine CLI behavior bypass local replicas and remain network-authoritative. Replication profile writes are serialized by the profile guard; with `TC_REPLICATION` unset, no replica store is opened.

  `TC_REPLICATION_VERIFY=1` now forwards the verification policy to the node runtime; with the flag unset, CLI replication remains disabled and creates no replication directory.

### Patch Changes

- df18325: Keep published segment-aware replica selection unchanged while using sdk-core capability containment only for authority. Bare selectors now request get/sync grants for the exact path and slash descendants through the shared public `grantPathsForSelector` helper; root and trailing-slash selectors remain single-path grants. LIST local serving requires complete selection coverage, and nested LIST pending writes force network fallback or cursor restart.
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
  - @tinycloud/sdk-core@3.2.0-beta.3
  - @tinycloud/node-sdk@3.2.0-beta.3
  - @tinycloud/operations@0.5.0-beta.3

## 1.2.0-beta.2

### Minor Changes

- 4f851e6: New `tc secrets request <NAME...> [--scope S | --app ID] [--owner DID] [--requester LABEL] [--open]`: prints the owner's Secret Manager `/request` link as `{url, names, scope?, owner}` and exits 0, offline. A local identity (local-owner profile, a profile holding a `privateKey`, `--private-key` or `TC_PRIVATE_KEY`) gets `LOCAL_OWNER_PROFILE` (exit 2); an unknown owner is `OWNER_DID_UNKNOWN` (exit 3).

  New `tc secrets wait <NAME...> [--scope S | --app ID] [--owner DID] [--timeout D]`: polls until the secrets exist, each check in a child process killed if it overruns, bounded at timeout + 21 s (`--timeout 0` checks once). It never signs in: it needs a stored session, and `TC_PRIVATE_KEY` is not supported (exit 3). It writes no profile state and saves no consent. Exit 8 (`PENDING`) when the deadline passes with names still missing, 130 (`CANCELLED`) when interrupted, 1 for `PROFILE_MIGRATION_REQUIRED` (run `tc --profile P auth caps` once after an upgrade) or `PROBE_FAILED`.

  New `--app ID` on `request`, `wait` and `manage` derives the scope with `appSecretScope`. `tc secrets manage [NAME...] [--scope S | --app ID] [--no-open]` opens the Secret Manager at the named secrets.

  Error JSON gains three validated, value-free fields: `error.setup` (`{url, names, scope?, owner, action: "add_secret"}`, on `NOT_FOUND` and on `wait`'s `PERMISSION_DENIED`), `error.recovery` (`sign_in`, `complete_migration` or `request_access`, exact shapes only) and `error.progress` (`{present, pending}`, on `wait`'s `NETWORK_ERROR`/`CANCELLED`).

  Fixes: `tc secrets get --delegation` now reports a missing secret with the owner's request link (never for a local identity), and a refused delegated read (403, a capability 401, `AUTH_UNAUTHORIZED`) exits 5 instead of 1. Manifest secrets resolve the owner with the shared rule (a delegate session's space owner counts; a `--owner` that disagrees with the profile's owner is `OWNER_MISMATCH`, exit 2).

  **Breaks:** `tc secrets manage` JSON is now `{url, opened}` (was `{opened: url}`), and it takes optional names. Refused `tc secrets put` / `tc vault put` writes exit 3 or 5 instead of 1. `tc secrets doctor` hints for a missing secret now name `tc secrets request NAME`, or `tc secrets put NAME --stdin` for a local identity. A missing secret on `tc secrets get` now carries `error.setup` with a `/request?owner=…` link instead of an `/app` hint, and a local identity gets no link.

### Patch Changes

- Updated dependencies [4f851e6]
- Updated dependencies [4f851e6]
  - @tinycloud/operations@0.5.0-beta.2
  - @tinycloud/sdk-core@3.2.0-beta.2
  - @tinycloud/node-sdk@3.2.0-beta.2

## 1.2.0-beta.1

### Patch Changes

- 6a7fa64: A SIWE-less session created by `tc auth import` now expires locally at the compact UCAN's signed `exp`; expired restores throw `AUTH_EXPIRED` before host lookup, including sessions imported by earlier releases. The new `signedCompactUcanExpiry` export reads that signed lifetime. CACAO-headed sessions remain refused only by the node.

  A request-bound compact import whose signed expiry passes during its locked store write now reports `DELEGATION_EXPIRED` and rolls back the grant and any provisional session. If a fresh delegate profile's provisional session expires during import, it is rolled back unless another writer has since changed the profile. Cross-user compact imports require transport expiry to match signed `exp`, and persist the signed expiry. An import that is already expired or expires before activation also reports `DELEGATION_EXPIRED` without storing a grant.

  The client clock is authoritative. `context` reports imported-session expiry, and the scoped paste login named by the hint is no longer blocked by an unknown expiry. Before probing a configured local node, session-using commands verify the stored session locally; this also covers older imported sessions. Login, logout, rotate, status, whoami, context, node, profile, `space host-request|switch`, `enable`, `auth request` without `--grant`, explicit private-key commands, and profiles without a stored session retain discovery behavior. Deferred discovery after owner refresh respects a context copied with another host.

- Updated dependencies [6a7fa64]
  - @tinycloud/node-sdk@3.2.0-beta.1
  - @tinycloud/operations@0.5.0-beta.1

## 1.2.0-beta.0

### Minor Changes

- ad4a11f: Add `tc auth grants list` for local verification and inspection of stored grants without a network request, and `tc auth grants remove <cid> [--revoke]` for deleting matching local records. Local removal is available to delegates; only `--revoke` is owner-only and removes local rows after successful node revocation.

  Cross-user imports appear as `for_another_key` only when their CID and signed audience verify and match the stored transport audience; tampered rows retain their refusal reason. `--revoke` uses the usual verified local-node discovery. A concurrent local removal after node revocation succeeds with `removed: 0`; other local removal failures return `GRANT_REVOKED_LOCAL_REMOVE_FAILED` with a structured cause code and a hint to retry local-only.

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
  - @tinycloud/sdk-core@3.2.0-beta.0
  - @tinycloud/node-sdk@3.2.0-beta.0

## 1.1.0

### Minor Changes

- 37123c3: New package `@tinycloud/replica` (first beta): a durable, read-only local replica of one KV prefix, kept current over the node's `tinycloud.kv/sync` change feed (`kv-sync-v1`, TinyCloud Node with TC-732). It verifies every value against the node-attested blake3 ETag before committing, commits each feed page with its cursor in one transaction, enforces the node-attested authority window offline (optionally extended by a `tinycloud.kv/retain` grant), purges itself when it learns of a revocation, and resets in place on `410 RESET_REQUIRED`. `.` exports the engine, the frozen `ReplicaTransport`/`ReplicaStore` contracts, `kvSyncTransport(kv)` over `KVService.changes()` and the worker-safe `parseUcanGrant`; `./sqlite` is the Node/Bun store (built-in `node:sqlite` on Node 22.13+, `bun:sqlite` under Bun; no native addon).

  `tc replica sync|get|list|status|reset` (CLI): sync a prefix under a device grant carrying `tinycloud.kv/sync` and `tinycloud.kv/get`, then read it with the host offline. `get`, `list`, `status` and `reset` never touch the network. On Node.js older than 22.13 every `tc replica` command exits 1 with `RUNTIME_UNSUPPORTED`; other commands keep working on Node 20.

- dea6d3f: Manual OpenKey login now accepts an eight-character delegation retrieval code in `tc auth login --paste` and the interactive callback fallback. The CLI checks that the fetched public delegation belongs to its local session key. Full JSON and base64 delegation paste remain available when the broker cannot be reached.
- e2ec154: TC-625: Every command and tool reports full TinyCloud storage the same way.
  - CLI: a write refused because storage is full (`STORAGE_QUOTA_EXCEEDED`) or too small for the write (`STORAGE_LIMIT_REACHED`) exits with the new code 10 (`ExitCode.STORAGE_FULL`) from every command, including `kv`, `sql`, `duckdb`, `vars`, `vault`, `secrets`, `account` and `share`. It prints one message, `TinyCloud storage is full; nothing was written.`, with a hint that gives the account totals when the SDK reports them (`371.7 MiB used of 100 MiB (free plan)`), says reading still works, and links to https://account.tinycloud.xyz/billing. It never shows the per-space limit or the switch-hosts network hint. `tc sql copy` that fills storage part-way keeps its progress instead (`Insert into "notes" failed after 2 row(s): TinyCloud storage is full.`). The node's storage text is read only from an uncoded 402 or 413 response; an error with another code, such as a local `ENOENT`, keeps its own mapping. Behaviour change: `tc kv put` exited 1 and `tc share` exited 4 for a full space; both now exit 10. `tc share` keeps 8 for `UNSAFE_FILENAME`/`OUTPUT_EXISTS` and 9 for notify partial failure. `tc share` reports a write larger than the remaining storage as `STORAGE_LIMIT_REACHED` instead of `UPLOAD_FAILED`.
  - Operations and MCP: a new `STORAGE_QUOTA_EXCEEDED` operation error code with `retryable: false`. The message says nothing was written, reading still works and the owner must free up space or upgrade; `details.account` carries the account totals when known. Behaviour change: a KV write on full storage was a retryable `NODE_ERROR`, and a SQL write was `SQL_EXECUTION_FAILED` with an unknown outcome.
  - VFS: a write on full storage fails with `ENOSPC` instead of `EIO`.

- 045c2d3: TC-634: `tc kv` previously surfaced some HTTP 401/403 refusals as `AUTH_UNAUTHORIZED` or `NETWORK_ERROR` with exit 1. Get, put, head, list, and delete now return `AUTH_REQUIRED` (exit 3) for plain 401 and `PERMISSION_DENIED` (exit 5) for 403 or a 401 with a validated missing capability. `tc space list|host` and `tc sql` honor typed status, while deliberately constructed CLI errors retain their own code, exit code, and metadata. The same service-result mapping applies to `tc vault`, `tc vars`, `tc duckdb`, `tc secrets list|put|delete`, `tc delegation`, and `tc account`: a status-less `AUTH_UNAUTHORIZED` now exits 5 as `PERMISSION_DENIED` instead of exit 1. Untyped signer JWK failures still request sign-in. Capability-request hints use validated TinyCloud resources and actions, including root or trailing-prefix KV lists and nested SQL spaces; noninteractive JSON adds optional `meta` with HTTP status and only validated resource/action fields, never arbitrary server metadata. Non-auth failures and `tc share` redaction remain unchanged.
- b0972e5: `tc share publish --notify` refuses a share without `read` before publication. Domain invitations use `--to domain:<name> --notify --notify-to <mailbox>` on a node reporting 1.17.3 or later; a session-only publisher may deliver its own signed policy when its sender DID matches the policy owner. Unsupported nodes are refused before upload or registration, and standalone `tc share notify` checks stored read permission and domain node support before delivery. Notifications use an atomic, profile-locked sender-history confirmation; a history write failure warns without hiding successful delivery, and concurrent revocation or invitations retain each other's fields. Publish JSON includes the additive `notification` result, including non-retryable window failures. `ShareNotifyError.code` remains `"delivery-failed"`; its optional `reason` distinguishes an expired delivery window. Confirmed repeats report `already-delivered` using encrypted sender history; a lost response remains a retryable failure rather than a false confirmation.

  Post-publication history writes wait through profile-lock recovery, but a failed initial write no longer hides the published link; the CLI warns that sender-history commands cannot later find that share. Share lock timeouts keep the standard `PROFILE_LOCK_TIMEOUT` retry guidance. OpenKey history signing, identity validation, and key derivation occur outside the profile lock, with the selected profile/key rechecked inside it. Standalone domain notifications reject mismatched recipients and expired delivery windows locally before probing the node. A stalled `/info` response body is classified as unavailable rather than an unsupported version, and publish versus notify errors state precisely whether a share was created.

  Each sender-history operation now pins its profile across bounded salt/key-input retries, preventing a changed default profile from receiving another profile's share record. History identity tracks only local private-key material or the OpenKey session signer JWK and verification method, so unrelated profile edits do not interrupt writes. Failed retries and disappearing profiles return a typed, actionable `SHARE_HISTORY_RETRY` instead of an argument error. Writes waiting more than about two seconds for the profile lock name the profile on stderr once, while keeping the 45-second recovery window.

  A profile missing from the outset retains `PROFILE_NOT_FOUND` and its setup guidance instead of masquerading as a retryable history change. The sender-history adapter remembers observed profiles by name across its operations, so a profile removed between a share read and its post-revocation update returns `SHARE_HISTORY_RETRY` with the warning that node revocation may already have succeeded; another previously unseen profile still returns `PROFILE_NOT_FOUND`. Mismatched resolved signer profiles now return the typed history retry error. Node authentication and every sender-history operation share one command-pinned profile, so a changed default cannot send a published share's link to a different profile. The Share reference also lists the exit-1 lock and history-retry codes.

- b78f6a8: The CLI now tells you when you sign in with an OpenKey key that is not your account's primary key (TC-705). An OpenKey account can hold several keys, and each key is a separate owner with its own spaces and data.
  - **Record.** After a verified OpenKey login (browser, paste or device), the profile records OpenKey's `primary` flag as `ownerKeyPrimary`. `tc auth status` shows it as `Primary Key` (JSON `ownerKeyPrimary`, `null` when OpenKey did not say). A re-login replaces it, and it is only recorded beside a verified owner. It is unsigned metadata, never authority.
  - **Warn.** A login approved by another key succeeds, but prints a warning on stderr that names the owner and explains that its data is separate. stdout and JSON output are unchanged. OpenKey deployments that do not report the flag produce no warning.
  - **`--owner` on plain login.** `tc auth login --owner <did>` no longer requires `--manifest`. It asks OpenKey for the same default abilities on that owner's `default` space, so OpenKey preselects that key, and an approval by any other identity is still refused with `OPENKEY_OWNER_MISMATCH`.

### Patch Changes

- ada86ed: Review fixes (TC-19): `openReplica` requires `principal` — the signed-in user's identity DID — as an app-asserted partition label; the replica database key becomes `sha256(host, space, prefix, deviceDid, principal)`. Session-key rotation (every `delegateTo` signs with the session key) lands as a pending grant in the same partition and the node promotes it on the next attested page, continuing from the stored cursor. Grants are no longer issuer-bound at install: `installGrant` accepts any grant addressed to this device that covers this replica's scope in its validity window; the node authorizes at sync time. `open()` and `status()` now always return the full replica status (the `authorized` flag and restricted-status gate are gone). A malformed `principal` throws `REPLICA_INVALID_ARGUMENT` before a worker spawns.

  Second review round (TC-19): `openReplica`'s `worker` option also accepts a `() => Worker` factory, evaluated after `principal` validation so a rejected open never spawns a worker; `principal` is now validated before the worker spawns at all. `purgeReplicaStore` takes the Web Lock before the durable lease — the same order `handleReset` uses — and releases every acquired resource on failure so a BUSY purge never leaks a lease. The Chromium fixture now includes a `/default.html` importmap page that loads the packaged `dist/` verbatim, so the real `new URL("./replica.worker.js", import.meta.url)` path is exercised without a bundler-emitted worker asset masking it.

  Fourth review round (TC-19): `reset --purge` no longer deletes the IndexedDB database at all — a queued `deleteDatabase` could fire after a new replica was created under the same name, so the purge is now a wipe in place. One `readwrite` commit clears `entries` and `blobs`, drops authority and the grant, releases the lease, bumps `writerEpoch`, and stamps a durable `{purged, generation+1}` marker in `meta`; the reset resolves `{ purged: true }` the moment that commit lands and nothing after it can change the result. Every store transaction re-checks the marker and its opening generation inside the transaction itself — a tombstoned connection gets `RESET_REQUIRED` on any read or write, even if it never saw a `versionchange` — and the next `openReplica` reinitializes the same database under the next generation, so no replica created after a purge can ever be lost. The file left behind is a small empty database named by the replica's hash, holding no user data, which the next open reuses. `DeletionOutcome`, `deleteReplicaDatabase`, `deleteWaitMs`, `onDeleteBlocked` and the `deletion` result field are gone.

  Concurrent first opens can no longer race to write two device keys — `deviceIdentity` re-reads inside the write transaction and returns the stored identity — and `init` accepts an identical stored config instead of raising `REPLICA_CONFIG_MISMATCH`. `setRetentionGrant` clears the attested `retainUntil` when the retain grant CID changes (or is cleared), and a committed page only persists `retainUntil` while the stored `retentionGrantCid` still equals the CID the request presented — an in-flight sync cannot revive the previous grant's window. Both affect the SQLite store bundled into `tc replica` and the IndexedDB store. `BrowserReplica.close()` rejects in-flight and later calls with `REPLICA_CLOSED` before the close handshake is sent, so a reply arriving mid-close is ignored. Commits broadcast `committed` per page and per repair batch (not only per sync); `reset --purge` and manual `reset` broadcast to sibling tabs, whose stores surface `RESET_REQUIRED` after a sibling purge. **Breaking-ish:** `openReplica` requires `principal`; `open()`/`status()` no longer return `authorized`; `REPLICA_CLOSED` replaces `STORAGE_ERROR` for post-close calls.

- f25aa05: Bring the remaining profile writers under the profile lock. `tc profile delete` waits for the lock and removes the profile's files while holding it (session and key first, settings last), never another holder's lock, and unlinks a symlinked profile directory without touching its target. It refuses a name that is not one path segment with `INVALID_PROFILE_NAME`; before, `tc profile delete ..` removed the whole TinyCloud home. Local `tc auth rotate` keeps the previous session when a concurrent change refuses its commit (`PROFILE_CHANGED_DURING_LOGIN`). The delegate-session bootstrap in `tc auth import` reads the profile, key and session under the lock, never replaces a session that appeared meanwhile (`PROFILE_CHANGED_DURING_IMPORT`), and rolls itself back if it fails. A failed request-bound import rolls back that bootstrap only if the profile still holds what the bootstrap wrote, and keeps (and reports) newer state otherwise; if the rollback cannot run, the import's error is still the one reported. Other import forms keep a successful bootstrap when a later step fails, as before. A lock acquirer that finds its profile directory removed by a concurrent delete recreates it and retries within its deadline instead of failing.
- 6de6688: `tc share publish --to email:<address> --notify` now emails the invitation and exits 0 on tinycloud-node 1.17.2. Exact-email shares now sign their canonical recipient as the envelope's delivery address. Node 1.17.2 requires it before it authorizes an invitation (without it the node answers `403 delivery-authorization-invalid` and the CLI exits 9); 1.17.3 accepts it but no longer requires it. A mailbox the share envelope cannot carry as a delivery address (for example `a/b@example.com`) is published without one, as before, so on nodes before 1.17.3 it cannot be emailed. On those nodes, email shares published by earlier CLI versions cannot be emailed either; publish them again.

  `@tinycloud/share-envelope` exports `isEnvelopeDeliveryEmail`, the rule envelopes apply to `deliveryEmail`. `prepareAddressedShare` in `@tinycloud/share-sdk` now refuses a `deliveryEmail` that rule rejects before any side effect, instead of failing after upload and policy registration.

- b7fd979: The CLI now replays stored compact-UCAN delegations under the same request-binding rule as the operations runtime: through validated activation, and only when the delegation's signed capabilities fit inside its stored `authorityRequest`. A delegation broader than its binding is refused before it is activated, so `tc kv` and `tc sql` can no longer use it either. Signed-login grants from `tc auth request --grant` and secret-read approvals replay as before, sending the node only their single `Authorization` header; a stored record with any other header shape, or one of these records that carries an `authorityRequest`, installs nothing. A new OpenKey or local grant never replaces a stored record for the same CID that carries a binding. Ordinary commands on a local-key profile now run the profile's one-time binding migration; an explicit `--private-key` override does not.

  `tc auth import` of an artifact with no request (a bare portable delegation, a stored record, or an envelope without `requestId`) now validates a compact-UCAN delegation addressed to the profile's session key, and stores it bound to exactly its own signed capabilities (`unbound-import:<cid>`, with an audit note). It therefore keeps working with `tc secrets get` and MCP tools after the profile's one-time binding migration. Importing a CID that is already stored never drops or weakens its binding, and a delegation whose header is not a single string `Authorization` is refused with `INVALID_AUTH_IMPORT`.

  `tc status` skips stored records replay never installs (not objects, malformed headers, bound records the legacy path cannot hold) and reports how many it skipped, instead of exiting with an error.

  The skill's `AUTH.md` and `REFERENCE.md` describe the bindings, the one-time migration, and how to recover a record that installs nothing.

- dca972f: An expired stored session now asks for a new sign-in instead of looking like a node failure (TC-607). When node-sdk refuses a persisted signed session as expired or no longer valid (`AUTH_EXPIRED`), the operations runtime returns a non-retryable `AUTH_REQUIRED` (the code TC-634 uses for a node's 401) instead of a retryable `NODE_ERROR`, and the CLI reports `AUTH_REQUIRED` (exit 3) with a sign-in hint for the profile's kind (scoped paste login for a delegate, `--method local` for a local owner key, `--method openkey` for an OpenKey owner). This covers `tc secrets get/list/put/delete`, `tc auth import` of a request-bound delegation, and every other command that restores a stored session; the refusal happens before any node request. Share commands keep their share-publishing sign-in guidance. Operations and MCP consumers that switch on error codes see `AUTH_REQUIRED` where they previously saw `NODE_ERROR` for this case. Any service result coded `AUTH_REQUIRED` or `PERMISSION_DENIED` without an HTTP status now exits 3 or 5 instead of 1 in commands using `cliErrorFromService` (account, delegation, duckdb, kv, secrets list/put/delete, space, sql, vars and vault); for example, `tc secrets list` without a grant returns the NodeSecretsService's status-less `PERMISSION_DENIED` with exit 5. `tc secrets get` and `tc auth import` also supply the profile kind's sign-in hint for `AUTH_REQUIRED`. A delegate session bootstrapped by `tc auth import` carries no signed expiry and is still refused by the node instead.

  Interactive secret escalation and `tc auth request --grant` now send OpenKey `/delegate` a request it signs, and the approved grant now authorizes `secrets get` (TC-609). Each request adds `tinycloud.capabilities/read` on its space root, keeps raw decrypt in the `encryption` pseudo-space with an EIP-55 owner, and anchors a decrypt-only request in the secrets space (`--space` when given) or, for `auth request --grant`, the profile's primary space. The signed proof is verified before anything is activated or stored; the added `capabilities/read` counts as requested, and any other authority beyond the request is refused.

  `activateValidatedRuntimeDelegation` now accepts wallet-signed CACAO session grants (OpenKey `/delegate`, `grantRuntimePermissions`) as well as compact UCANs. Such a grant must carry `siweProof` (its SIWE and signature, now set by `grantRuntimePermissions` and by the CLI when it stores an OpenKey grant); it is verified with the new `TinyCloudNode.verifySessionGrant` against the live session key, must be signed by the session's owner for one owner space and owner networks, and installs exactly the verified ReCap. The CLI stores each such grant (`tc auth request --grant`, secret-read approvals) with its `siweProof` and an `authorityRequest` binding to exactly its signed capabilities as validated activation reads them (`cli-grant:<cid>`, new `bindCliGrant` in `@tinycloud/operations/delegation-binding`), so the request-binding replay rule installs it in the CLI, `secrets get` and MCP; a signed-login record with a proof but no valid binding installs nothing. Grants stored without a proof by earlier releases are not used by operations. `replayStoredDelegation` now returns `{ status: "installed" | "skipped" | "not-replayed" }` with a fixed skip `reason` instead of the installed delegation or `undefined`. Refusals throw `RuntimeDelegationRejectedError` with a stable `reason` (`RUNTIME_DELEGATION_REJECTIONS`). Operation results gain an optional `warnings` array: every unexpired stored grant the runtime skips is listed as `{ code: "STORED_GRANT_SKIPPED", reason, grantCid? }` with a fixed reason code (including `unbound` and `outside_request` for the request-binding rule) and never error text, node responses or stored URLs (expired grants are still dropped silently); `grantCid` appears only when it is the CID recomputed from the stored authorization bytes. The CLI prints them inside its JSON error, beside TC-634's `meta` (also when an `-o` write or browser approval fails), as one JSON line on stderr after a successful command's output, or as one human-readable line. `--json` now selects JSON errors and warnings, and suppresses progress spinners, the banner and the missing-profile notice, even when stdout is a terminal; it is read from the parsed options, so a `--json` operand after `--` does not count. `secrets get` reports missing authority as `PERMISSION_DENIED` with exit 5 instead of exit 1.

- dca972f: A local-key grant of only raw decrypt on the owner's encryption network can be stored and used again (TC-609). `tc auth request --grant` and a secret read's escalation activated such a grant, then refused to store it, because verifying it reused the persisted-session check that a session's ReCap authorizes its primary space, and a raw network names no space. The new WASM export `validateSessionGrant` (optional `IWasmBindings.validateSessionGrant`, implemented by `NodeWasmBindings`) runs the same signature, signer, audience, lifetime, ReCap and CID checks, and waives the space check only for a grant whose ReCap holds nothing but raw encryption-network resources; a grant with no ReCap authority is refused. `TinyCloudNode.verifySessionGrant` uses it, falling back to `validatePersistedSession` (which refuses decrypt-only grants) for bindings without it. Restoring a session still uses `validatePersistedSession` and its space check.
- 7edc599: Make the profile lock safe against paused processes and older releases, and usable without hard links. This release takes a turn in `~/.tinycloud/profile-locks/<profile>/` before the `.lock` directory shared with CLI 1.0.0-beta.16 and older and 1.0.0-beta.17 … 1.0.1-beta.4. Turns do not expire with time: a paused process of this release cannot let another writer in, and only one at a time reclaims an abandoned `.lock`. This assumes one host and PID namespace and a filesystem whose directory `rename` fails onto an existing directory; a `TC_HOME` shared across machines or containers without a shared PID namespace is unsupported. Older releases still race when one pauses after `mkdir(.lock)` past the stale threshold or reclaims concurrently with that paused writer.

  With hard links, dead-owner recovery claims and verifies the observed record without moving a live owner or removing a new empty `.lock` after a failed claim. Without hard links (FAT/exFAT, some SMB mounts), owner publication uses exclusive creation and recovery moves the record into `.recover-*`; an incomplete record left by a crash is reclaimed once 30 s old. On either path, a recoverer can claim a replacement live owner's record, detect the mismatch, and crash before dropping its hard link or restoring its moved record. If the holder then releases but its process stays alive, the next current-release acquisition restores the claim as `owner.json` and may remain blocked until the PID exits and the record is at least 30 s old (for a long-lived MCP server, possibly until it restarts). This costs availability only, never exclusion. Releases through 1.0.1-beta.4 cannot reclaim a `.recover-*` claim left by a crashed current-release recoverer, even once aged; a current release can process it. To clear a stalled profile manually, remove its `.lock` only when no tc or MCP process is running.

  A failed lock-file write (a full disk, a permission error) is retried. A turn left unfinished is settled once writes work again, by the same process (in the background, or on its next write) or by others once it exits; an unreadable turn record is never voided on that account. If the turn lock is damaged, `PROFILE_LOCK_TIMEOUT` names `~/.tinycloud/profile-locks/<profile>`, which can be removed while no tc or MCP process uses the profile. Process-wide held-lock entries now use `tinycloud.operations.heldProfileLocks.v2` to exclude TC-602's earlier shape; the invocation state root remains the same string path in `.v1`.

  A key, session, delegation or permission-request write that waited for the lock while `tc profile delete` removed the profile (whether it arrived before or after the deletion's files were removed) now fails with `PROFILE_NOT_FOUND` instead of recreating a profile without settings. `@tinycloud/operations/state` exports `recordProfileDeletion`, `refuseWriteToDeletedProfile`, `ProfileDeletedError` and `profileTurnLockPath` for this. `tc profile delete` of a profile that does not exist no longer creates lock state. The rollback of a failed `tc auth import` bootstrap compares only what the bootstrap wrote (the session, and the profile's session DID and space), so an unrelated profile change made meanwhile, such as a new default space, no longer keeps the provisional session and is itself kept. Its notes name failures by code and never quote file contents.

- c923361: TC-649: For a missing secret, the setup link printed by `tc secrets get` and returned by MCP `secrets.get` now opens Secret Manager with the name filled in: `https://secrets.tinycloud.xyz/app?secret=NAME` plus `&scope=…` when scoped. Before, `https://secrets.tinycloud.xyz?name=NAME` opened the landing page and filled in nothing.
- bac8f2d: `tc auth logout` and `tc auth login` (OpenKey) now fail with `PROFILE_NOT_FOUND` when the selected profile does not exist. Logout used to report `{"authenticated":false}` for a profile that was never created, and login reported `NO_KEY` with a `tc init` hint that targets the `default` profile. The missing-profile error now suggests `tc init --name <profile>`, and `NO_KEY` on an existing profile suggests `tc --profile <profile> auth rotate`.
- 2c703fc: `tc delegation revoke <cid>` tries authority scoped to that CID, falls back to a locally stored signed grant artifact only when the raw-CID encoder is unavailable, and keeps temporary authority out of profile storage. Noninteractive authority acquisition requires `--yes`; node-side 403 rejections are reported as typed CLI errors.
- cadda9a: Write `kv`, `vault`, `vars`, and `secrets` get outputs through a shared private atomic writer. `auth logout` now removes the profile's local replicas by default, with `--keep-replicas` to retain them and a warning that node grants remain valid until expiry. Sync warns when it replicates secret ciphertext (related to TC-755).
- b5b8161: Mark `tc replica` as a beta feature in help text.
- Updated dependencies [02b6773]
- Updated dependencies [37123c3]
- Updated dependencies [f25aa05]
- Updated dependencies [0652195]
- Updated dependencies [6de6688]
- Updated dependencies [6484eba]
- Updated dependencies [b7fd979]
- Updated dependencies [b7fd979]
- Updated dependencies [dca972f]
- Updated dependencies [dca972f]
- Updated dependencies [a074fa5]
- Updated dependencies [e2ec154]
- Updated dependencies [7edc599]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [b0972e5]
- Updated dependencies [c923361]
- Updated dependencies [698654e]
- Updated dependencies [2c703fc]
- Updated dependencies [1f44a61]
  - @tinycloud/sdk-core@3.1.0
  - @tinycloud/node-sdk@3.1.0
  - @tinycloud/operations@0.4.0
  - @tinycloud/share-envelope@1.1.0
  - @tinycloud/share-sdk@1.1.0
  - @tinycloud/node-sdk-wasm@1.7.7

## 1.1.0-beta.24

### Patch Changes

- Updated dependencies [1f44a61]
  - @tinycloud/node-sdk@3.1.0-beta.15
  - @tinycloud/operations@0.4.0-beta.19

## 1.1.0-beta.23

### Patch Changes

- b5b8161: Mark `tc replica` as a beta feature in help text.

## 1.1.0-beta.22

### Patch Changes

- cadda9a: Write `kv`, `vault`, `vars`, and `secrets` get outputs through a shared private atomic writer. `auth logout` now removes the profile's local replicas by default, with `--keep-replicas` to retain them and a warning that node grants remain valid until expiry. Sync warns when it replicates secret ciphertext (related to TC-755).

## 1.1.0-beta.21

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.14
- @tinycloud/operations@0.4.0-beta.18
- @tinycloud/sdk-core@3.1.0-beta.14

## 1.1.0-beta.20

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.13
- @tinycloud/operations@0.4.0-beta.17
- @tinycloud/sdk-core@3.1.0-beta.13

## 1.1.0-beta.19

### Patch Changes

- 2c703fc: `tc delegation revoke <cid>` tries authority scoped to that CID, falls back to a locally stored signed grant artifact only when the raw-CID encoder is unavailable, and keeps temporary authority out of profile storage. Noninteractive authority acquisition requires `--yes`; node-side 403 rejections are reported as typed CLI errors.
- Updated dependencies [2c703fc]
  - @tinycloud/sdk-core@3.1.0-beta.12
  - @tinycloud/node-sdk@3.1.0-beta.12
  - @tinycloud/operations@0.4.0-beta.16

## 1.1.0-beta.18

### Patch Changes

- ada86ed: Review fixes (TC-19): `openReplica` requires `principal` — the signed-in user's identity DID — as an app-asserted partition label; the replica database key becomes `sha256(host, space, prefix, deviceDid, principal)`. Session-key rotation (every `delegateTo` signs with the session key) lands as a pending grant in the same partition and the node promotes it on the next attested page, continuing from the stored cursor. Grants are no longer issuer-bound at install: `installGrant` accepts any grant addressed to this device that covers this replica's scope in its validity window; the node authorizes at sync time. `open()` and `status()` now always return the full replica status (the `authorized` flag and restricted-status gate are gone). A malformed `principal` throws `REPLICA_INVALID_ARGUMENT` before a worker spawns.

  Second review round (TC-19): `openReplica`'s `worker` option also accepts a `() => Worker` factory, evaluated after `principal` validation so a rejected open never spawns a worker; `principal` is now validated before the worker spawns at all. `purgeReplicaStore` takes the Web Lock before the durable lease — the same order `handleReset` uses — and releases every acquired resource on failure so a BUSY purge never leaks a lease. The Chromium fixture now includes a `/default.html` importmap page that loads the packaged `dist/` verbatim, so the real `new URL("./replica.worker.js", import.meta.url)` path is exercised without a bundler-emitted worker asset masking it.

  Fourth review round (TC-19): `reset --purge` no longer deletes the IndexedDB database at all — a queued `deleteDatabase` could fire after a new replica was created under the same name, so the purge is now a wipe in place. One `readwrite` commit clears `entries` and `blobs`, drops authority and the grant, releases the lease, bumps `writerEpoch`, and stamps a durable `{purged, generation+1}` marker in `meta`; the reset resolves `{ purged: true }` the moment that commit lands and nothing after it can change the result. Every store transaction re-checks the marker and its opening generation inside the transaction itself — a tombstoned connection gets `RESET_REQUIRED` on any read or write, even if it never saw a `versionchange` — and the next `openReplica` reinitializes the same database under the next generation, so no replica created after a purge can ever be lost. The file left behind is a small empty database named by the replica's hash, holding no user data, which the next open reuses. `DeletionOutcome`, `deleteReplicaDatabase`, `deleteWaitMs`, `onDeleteBlocked` and the `deletion` result field are gone.

  Concurrent first opens can no longer race to write two device keys — `deviceIdentity` re-reads inside the write transaction and returns the stored identity — and `init` accepts an identical stored config instead of raising `REPLICA_CONFIG_MISMATCH`. `setRetentionGrant` clears the attested `retainUntil` when the retain grant CID changes (or is cleared), and a committed page only persists `retainUntil` while the stored `retentionGrantCid` still equals the CID the request presented — an in-flight sync cannot revive the previous grant's window. Both affect the SQLite store bundled into `tc replica` and the IndexedDB store. `BrowserReplica.close()` rejects in-flight and later calls with `REPLICA_CLOSED` before the close handshake is sent, so a reply arriving mid-close is ignored. Commits broadcast `committed` per page and per repair batch (not only per sync); `reset --purge` and manual `reset` broadcast to sibling tabs, whose stores surface `RESET_REQUIRED` after a sibling purge. **Breaking-ish:** `openReplica` requires `principal`; `open()`/`status()` no longer return `authorized`; `REPLICA_CLOSED` replaces `STORAGE_ERROR` for post-close calls.

## 1.1.0-beta.17

### Patch Changes

- Updated dependencies [02b6773]
  - @tinycloud/sdk-core@3.1.0-beta.11
  - @tinycloud/node-sdk@3.1.0-beta.11
  - @tinycloud/operations@0.4.0-beta.15

## 1.1.0-beta.16

### Minor Changes

- 37123c3: New package `@tinycloud/replica` (first beta): a durable, read-only local replica of one KV prefix, kept current over the node's `tinycloud.kv/sync` change feed (`kv-sync-v1`, TinyCloud Node with TC-732). It verifies every value against the node-attested blake3 ETag before committing, commits each feed page with its cursor in one transaction, enforces the node-attested authority window offline (optionally extended by a `tinycloud.kv/retain` grant), purges itself when it learns of a revocation, and resets in place on `410 RESET_REQUIRED`. `.` exports the engine, the frozen `ReplicaTransport`/`ReplicaStore` contracts, `kvSyncTransport(kv)` over `KVService.changes()` and the worker-safe `parseUcanGrant`; `./sqlite` is the Node/Bun store (built-in `node:sqlite` on Node 22.13+, `bun:sqlite` under Bun; no native addon).

  `tc replica sync|get|list|status|reset` (CLI): sync a prefix under a device grant carrying `tinycloud.kv/sync` and `tinycloud.kv/get`, then read it with the host offline. `get`, `list`, `status` and `reset` never touch the network. On Node.js older than 22.13 every `tc replica` command exits 1 with `RUNTIME_UNSUPPORTED`; other commands keep working on Node 20.

### Patch Changes

- Updated dependencies [37123c3]
  - @tinycloud/operations@0.4.0-beta.14
  - @tinycloud/node-sdk@3.1.0-beta.10
  - @tinycloud/sdk-core@3.1.0-beta.10

## 1.1.0-beta.15

### Patch Changes

- Updated dependencies [698654e]
  - @tinycloud/sdk-core@3.1.0-beta.9
  - @tinycloud/node-sdk@3.1.0-beta.9
  - @tinycloud/operations@0.4.0-beta.13

## 1.1.0-beta.14

### Minor Changes

- dea6d3f: Manual OpenKey login now accepts an eight-character delegation retrieval code in `tc auth login --paste` and the interactive callback fallback. The CLI checks that the fetched public delegation belongs to its local session key. Full JSON and base64 delegation paste remain available when the broker cannot be reached.

### Patch Changes

- dca972f: An expired stored session now asks for a new sign-in instead of looking like a node failure (TC-607). When node-sdk refuses a persisted signed session as expired or no longer valid (`AUTH_EXPIRED`), the operations runtime returns a non-retryable `AUTH_REQUIRED` (the code TC-634 uses for a node's 401) instead of a retryable `NODE_ERROR`, and the CLI reports `AUTH_REQUIRED` (exit 3) with a sign-in hint for the profile's kind (scoped paste login for a delegate, `--method local` for a local owner key, `--method openkey` for an OpenKey owner). This covers `tc secrets get/list/put/delete`, `tc auth import` of a request-bound delegation, and every other command that restores a stored session; the refusal happens before any node request. Share commands keep their share-publishing sign-in guidance. Operations and MCP consumers that switch on error codes see `AUTH_REQUIRED` where they previously saw `NODE_ERROR` for this case. Any service result coded `AUTH_REQUIRED` or `PERMISSION_DENIED` without an HTTP status now exits 3 or 5 instead of 1 in commands using `cliErrorFromService` (account, delegation, duckdb, kv, secrets list/put/delete, space, sql, vars and vault); for example, `tc secrets list` without a grant returns the NodeSecretsService's status-less `PERMISSION_DENIED` with exit 5. `tc secrets get` and `tc auth import` also supply the profile kind's sign-in hint for `AUTH_REQUIRED`. A delegate session bootstrapped by `tc auth import` carries no signed expiry and is still refused by the node instead.

  Interactive secret escalation and `tc auth request --grant` now send OpenKey `/delegate` a request it signs, and the approved grant now authorizes `secrets get` (TC-609). Each request adds `tinycloud.capabilities/read` on its space root, keeps raw decrypt in the `encryption` pseudo-space with an EIP-55 owner, and anchors a decrypt-only request in the secrets space (`--space` when given) or, for `auth request --grant`, the profile's primary space. The signed proof is verified before anything is activated or stored; the added `capabilities/read` counts as requested, and any other authority beyond the request is refused.

  `activateValidatedRuntimeDelegation` now accepts wallet-signed CACAO session grants (OpenKey `/delegate`, `grantRuntimePermissions`) as well as compact UCANs. Such a grant must carry `siweProof` (its SIWE and signature, now set by `grantRuntimePermissions` and by the CLI when it stores an OpenKey grant); it is verified with the new `TinyCloudNode.verifySessionGrant` against the live session key, must be signed by the session's owner for one owner space and owner networks, and installs exactly the verified ReCap. The CLI stores each such grant (`tc auth request --grant`, secret-read approvals) with its `siweProof` and an `authorityRequest` binding to exactly its signed capabilities as validated activation reads them (`cli-grant:<cid>`, new `bindCliGrant` in `@tinycloud/operations/delegation-binding`), so the request-binding replay rule installs it in the CLI, `secrets get` and MCP; a signed-login record with a proof but no valid binding installs nothing. Grants stored without a proof by earlier releases are not used by operations. `replayStoredDelegation` now returns `{ status: "installed" | "skipped" | "not-replayed" }` with a fixed skip `reason` instead of the installed delegation or `undefined`. Refusals throw `RuntimeDelegationRejectedError` with a stable `reason` (`RUNTIME_DELEGATION_REJECTIONS`). Operation results gain an optional `warnings` array: every unexpired stored grant the runtime skips is listed as `{ code: "STORED_GRANT_SKIPPED", reason, grantCid? }` with a fixed reason code (including `unbound` and `outside_request` for the request-binding rule) and never error text, node responses or stored URLs (expired grants are still dropped silently); `grantCid` appears only when it is the CID recomputed from the stored authorization bytes. The CLI prints them inside its JSON error, beside TC-634's `meta` (also when an `-o` write or browser approval fails), as one JSON line on stderr after a successful command's output, or as one human-readable line. `--json` now selects JSON errors and warnings, and suppresses progress spinners, the banner and the missing-profile notice, even when stdout is a terminal; it is read from the parsed options, so a `--json` operand after `--` does not count. `secrets get` reports missing authority as `PERMISSION_DENIED` with exit 5 instead of exit 1.

- dca972f: A local-key grant of only raw decrypt on the owner's encryption network can be stored and used again (TC-609). `tc auth request --grant` and a secret read's escalation activated such a grant, then refused to store it, because verifying it reused the persisted-session check that a session's ReCap authorizes its primary space, and a raw network names no space. The new WASM export `validateSessionGrant` (optional `IWasmBindings.validateSessionGrant`, implemented by `NodeWasmBindings`) runs the same signature, signer, audience, lifetime, ReCap and CID checks, and waives the space check only for a grant whose ReCap holds nothing but raw encryption-network resources; a grant with no ReCap authority is refused. `TinyCloudNode.verifySessionGrant` uses it, falling back to `validatePersistedSession` (which refuses decrypt-only grants) for bindings without it. Restoring a session still uses `validatePersistedSession` and its space check.
- Updated dependencies [dca972f]
- Updated dependencies [dca972f]
  - @tinycloud/node-sdk@3.1.0-beta.8
  - @tinycloud/operations@0.4.0-beta.12
  - @tinycloud/node-sdk-wasm@1.7.7-beta.0
  - @tinycloud/sdk-core@3.1.0-beta.8

## 1.1.0-beta.13

### Minor Changes

- e2ec154: TC-625: Every command and tool reports full TinyCloud storage the same way.
  - CLI: a write refused because storage is full (`STORAGE_QUOTA_EXCEEDED`) or too small for the write (`STORAGE_LIMIT_REACHED`) exits with the new code 10 (`ExitCode.STORAGE_FULL`) from every command, including `kv`, `sql`, `duckdb`, `vars`, `vault`, `secrets`, `account` and `share`. It prints one message, `TinyCloud storage is full; nothing was written.`, with a hint that gives the account totals when the SDK reports them (`371.7 MiB used of 100 MiB (free plan)`), says reading still works, and links to https://account.tinycloud.xyz/billing. It never shows the per-space limit or the switch-hosts network hint. `tc sql copy` that fills storage part-way keeps its progress instead (`Insert into "notes" failed after 2 row(s): TinyCloud storage is full.`). The node's storage text is read only from an uncoded 402 or 413 response; an error with another code, such as a local `ENOENT`, keeps its own mapping. Behaviour change: `tc kv put` exited 1 and `tc share` exited 4 for a full space; both now exit 10. `tc share` keeps 8 for `UNSAFE_FILENAME`/`OUTPUT_EXISTS` and 9 for notify partial failure. `tc share` reports a write larger than the remaining storage as `STORAGE_LIMIT_REACHED` instead of `UPLOAD_FAILED`.
  - Operations and MCP: a new `STORAGE_QUOTA_EXCEEDED` operation error code with `retryable: false`. The message says nothing was written, reading still works and the owner must free up space or upgrade; `details.account` carries the account totals when known. Behaviour change: a KV write on full storage was a retryable `NODE_ERROR`, and a SQL write was `SQL_EXECUTION_FAILED` with an unknown outcome.
  - VFS: a write on full storage fails with `ENOSPC` instead of `EIO`.

### Patch Changes

- Updated dependencies [e2ec154]
  - @tinycloud/operations@0.4.0-beta.11

## 1.1.0-beta.12

### Minor Changes

- b78f6a8: The CLI now tells you when you sign in with an OpenKey key that is not your account's primary key (TC-705). An OpenKey account can hold several keys, and each key is a separate owner with its own spaces and data.
  - **Record.** After a verified OpenKey login (browser, paste or device), the profile records OpenKey's `primary` flag as `ownerKeyPrimary`. `tc auth status` shows it as `Primary Key` (JSON `ownerKeyPrimary`, `null` when OpenKey did not say). A re-login replaces it, and it is only recorded beside a verified owner. It is unsigned metadata, never authority.
  - **Warn.** A login approved by another key succeeds, but prints a warning on stderr that names the owner and explains that its data is separate. stdout and JSON output are unchanged. OpenKey deployments that do not report the flag produce no warning.
  - **`--owner` on plain login.** `tc auth login --owner <did>` no longer requires `--manifest`. It asks OpenKey for the same default abilities on that owner's `default` space, so OpenKey preselects that key, and an approval by any other identity is still refused with `OPENKEY_OWNER_MISMATCH`.

## 1.1.0-beta.11

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.7
- @tinycloud/operations@0.4.0-beta.10
- @tinycloud/sdk-core@3.1.0-beta.7

## 1.1.0-beta.10

### Patch Changes

- bac8f2d: `tc auth logout` and `tc auth login` (OpenKey) now fail with `PROFILE_NOT_FOUND` when the selected profile does not exist. Logout used to report `{"authenticated":false}` for a profile that was never created, and login reported `NO_KEY` with a `tc init` hint that targets the `default` profile. The missing-profile error now suggests `tc init --name <profile>`, and `NO_KEY` on an existing profile suggests `tc --profile <profile> auth rotate`.

## 1.1.0-beta.9

### Minor Changes

- 045c2d3: TC-634: `tc kv` previously surfaced some HTTP 401/403 refusals as `AUTH_UNAUTHORIZED` or `NETWORK_ERROR` with exit 1. Get, put, head, list, and delete now return `AUTH_REQUIRED` (exit 3) for plain 401 and `PERMISSION_DENIED` (exit 5) for 403 or a 401 with a validated missing capability. `tc space list|host` and `tc sql` honor typed status, while deliberately constructed CLI errors retain their own code, exit code, and metadata. The same service-result mapping applies to `tc vault`, `tc vars`, `tc duckdb`, `tc secrets list|put|delete`, `tc delegation`, and `tc account`: a status-less `AUTH_UNAUTHORIZED` now exits 5 as `PERMISSION_DENIED` instead of exit 1. Untyped signer JWK failures still request sign-in. Capability-request hints use validated TinyCloud resources and actions, including root or trailing-prefix KV lists and nested SQL spaces; noninteractive JSON adds optional `meta` with HTTP status and only validated resource/action fields, never arbitrary server metadata. Non-auth failures and `tc share` redaction remain unchanged.

### Patch Changes

- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
- Updated dependencies [045c2d3]
  - @tinycloud/sdk-core@3.1.0-beta.6
  - @tinycloud/operations@0.4.0-beta.9
  - @tinycloud/node-sdk@3.1.0-beta.6
  - @tinycloud/share-sdk@1.1.0-beta.2

## 1.1.0-beta.8

### Patch Changes

- 7edc599: Make the profile lock safe against paused processes and older releases, and usable without hard links. This release takes a turn in `~/.tinycloud/profile-locks/<profile>/` before the `.lock` directory shared with CLI 1.0.0-beta.16 and older and 1.0.0-beta.17 … 1.0.1-beta.4. Turns do not expire with time: a paused process of this release cannot let another writer in, and only one at a time reclaims an abandoned `.lock`. This assumes one host and PID namespace and a filesystem whose directory `rename` fails onto an existing directory; a `TC_HOME` shared across machines or containers without a shared PID namespace is unsupported. Older releases still race when one pauses after `mkdir(.lock)` past the stale threshold or reclaims concurrently with that paused writer.

  With hard links, dead-owner recovery claims and verifies the observed record without moving a live owner or removing a new empty `.lock` after a failed claim. Without hard links (FAT/exFAT, some SMB mounts), owner publication uses exclusive creation and recovery moves the record into `.recover-*`; an incomplete record left by a crash is reclaimed once 30 s old. On either path, a recoverer can claim a replacement live owner's record, detect the mismatch, and crash before dropping its hard link or restoring its moved record. If the holder then releases but its process stays alive, the next current-release acquisition restores the claim as `owner.json` and may remain blocked until the PID exits and the record is at least 30 s old (for a long-lived MCP server, possibly until it restarts). This costs availability only, never exclusion. Releases through 1.0.1-beta.4 cannot reclaim a `.recover-*` claim left by a crashed current-release recoverer, even once aged; a current release can process it. To clear a stalled profile manually, remove its `.lock` only when no tc or MCP process is running.

  A failed lock-file write (a full disk, a permission error) is retried. A turn left unfinished is settled once writes work again, by the same process (in the background, or on its next write) or by others once it exits; an unreadable turn record is never voided on that account. If the turn lock is damaged, `PROFILE_LOCK_TIMEOUT` names `~/.tinycloud/profile-locks/<profile>`, which can be removed while no tc or MCP process uses the profile. Process-wide held-lock entries now use `tinycloud.operations.heldProfileLocks.v2` to exclude TC-602's earlier shape; the invocation state root remains the same string path in `.v1`.

  A key, session, delegation or permission-request write that waited for the lock while `tc profile delete` removed the profile (whether it arrived before or after the deletion's files were removed) now fails with `PROFILE_NOT_FOUND` instead of recreating a profile without settings. `@tinycloud/operations/state` exports `recordProfileDeletion`, `refuseWriteToDeletedProfile`, `ProfileDeletedError` and `profileTurnLockPath` for this. `tc profile delete` of a profile that does not exist no longer creates lock state. The rollback of a failed `tc auth import` bootstrap compares only what the bootstrap wrote (the session, and the profile's session DID and space), so an unrelated profile change made meanwhile, such as a new default space, no longer keeps the provisional session and is itself kept. Its notes name failures by code and never quote file contents.

- Updated dependencies [7edc599]
  - @tinycloud/operations@0.4.0-beta.8

## 1.1.0-beta.7

### Patch Changes

- b7fd979: The CLI now replays stored compact-UCAN delegations under the same request-binding rule as the operations runtime: through validated activation, and only when the delegation's signed capabilities fit inside its stored `authorityRequest`. A delegation broader than its binding is refused before it is activated, so `tc kv` and `tc sql` can no longer use it either. Signed-login grants from `tc auth request --grant` and secret-read approvals replay as before, sending the node only their single `Authorization` header; a stored record with any other header shape, or one of these records that carries an `authorityRequest`, installs nothing. A new OpenKey or local grant never replaces a stored record for the same CID that carries a binding. Ordinary commands on a local-key profile now run the profile's one-time binding migration; an explicit `--private-key` override does not.

  `tc auth import` of an artifact with no request (a bare portable delegation, a stored record, or an envelope without `requestId`) now validates a compact-UCAN delegation addressed to the profile's session key, and stores it bound to exactly its own signed capabilities (`unbound-import:<cid>`, with an audit note). It therefore keeps working with `tc secrets get` and MCP tools after the profile's one-time binding migration. Importing a CID that is already stored never drops or weakens its binding, and a delegation whose header is not a single string `Authorization` is refused with `INVALID_AUTH_IMPORT`.

  `tc status` skips stored records replay never installs (not objects, malformed headers, bound records the legacy path cannot hold) and reports how many it skipped, instead of exiting with an error.

  The skill's `AUTH.md` and `REFERENCE.md` describe the bindings, the one-time migration, and how to recover a record that installs nothing.

- Updated dependencies [b7fd979]
- Updated dependencies [b7fd979]
  - @tinycloud/node-sdk@3.1.0-beta.5
  - @tinycloud/operations@0.4.0-beta.7

## 1.1.0-beta.6

### Minor Changes

- b0972e5: `tc share publish --notify` refuses a share without `read` before publication. Domain invitations use `--to domain:<name> --notify --notify-to <mailbox>` on a node reporting 1.17.3 or later; a session-only publisher may deliver its own signed policy when its sender DID matches the policy owner. Unsupported nodes are refused before upload or registration, and standalone `tc share notify` checks stored read permission and domain node support before delivery. Notifications use an atomic, profile-locked sender-history confirmation; a history write failure warns without hiding successful delivery, and concurrent revocation or invitations retain each other's fields. Publish JSON includes the additive `notification` result, including non-retryable window failures. `ShareNotifyError.code` remains `"delivery-failed"`; its optional `reason` distinguishes an expired delivery window. Confirmed repeats report `already-delivered` using encrypted sender history; a lost response remains a retryable failure rather than a false confirmation.

  Post-publication history writes wait through profile-lock recovery, but a failed initial write no longer hides the published link; the CLI warns that sender-history commands cannot later find that share. Share lock timeouts keep the standard `PROFILE_LOCK_TIMEOUT` retry guidance. OpenKey history signing, identity validation, and key derivation occur outside the profile lock, with the selected profile/key rechecked inside it. Standalone domain notifications reject mismatched recipients and expired delivery windows locally before probing the node. A stalled `/info` response body is classified as unavailable rather than an unsupported version, and publish versus notify errors state precisely whether a share was created.

  Each sender-history operation now pins its profile across bounded salt/key-input retries, preventing a changed default profile from receiving another profile's share record. History identity tracks only local private-key material or the OpenKey session signer JWK and verification method, so unrelated profile edits do not interrupt writes. Failed retries and disappearing profiles return a typed, actionable `SHARE_HISTORY_RETRY` instead of an argument error. Writes waiting more than about two seconds for the profile lock name the profile on stderr once, while keeping the 45-second recovery window.

  A profile missing from the outset retains `PROFILE_NOT_FOUND` and its setup guidance instead of masquerading as a retryable history change. The sender-history adapter remembers observed profiles by name across its operations, so a profile removed between a share read and its post-revocation update returns `SHARE_HISTORY_RETRY` with the warning that node revocation may already have succeeded; another previously unseen profile still returns `PROFILE_NOT_FOUND`. Mismatched resolved signer profiles now return the typed history retry error. Node authentication and every sender-history operation share one command-pinned profile, so a changed default cannot send a published share's link to a different profile. The Share reference also lists the exit-1 lock and history-retry codes.

### Patch Changes

- Updated dependencies [b0972e5]
  - @tinycloud/share-sdk@1.1.0-beta.1
  - @tinycloud/sdk-core@3.1.0-beta.4
  - @tinycloud/node-sdk@3.1.0-beta.4
  - @tinycloud/operations@0.3.4-beta.6

## 1.0.1-beta.5

### Patch Changes

- Updated dependencies [6484eba]
  - @tinycloud/sdk-core@3.1.0-beta.3
  - @tinycloud/node-sdk@3.1.0-beta.3
  - @tinycloud/operations@0.3.4-beta.5

## 1.0.1-beta.4

### Patch Changes

- c923361: TC-649: For a missing secret, the setup link printed by `tc secrets get` and returned by MCP `secrets.get` now opens Secret Manager with the name filled in: `https://secrets.tinycloud.xyz/app?secret=NAME` plus `&scope=…` when scoped. Before, `https://secrets.tinycloud.xyz?name=NAME` opened the landing page and filled in nothing.
- Updated dependencies [c923361]
  - @tinycloud/operations@0.3.4-beta.4

## 1.0.1-beta.3

### Patch Changes

- Updated dependencies [a074fa5]
  - @tinycloud/sdk-core@3.1.0-beta.2
  - @tinycloud/node-sdk@3.1.0-beta.2
  - @tinycloud/operations@0.3.4-beta.3

## 1.0.1-beta.2

### Patch Changes

- Updated dependencies [0652195]
  - @tinycloud/sdk-core@3.1.0-beta.1
  - @tinycloud/node-sdk@3.1.0-beta.1
  - @tinycloud/operations@0.3.4-beta.2

## 1.0.1-beta.1

### Patch Changes

- f25aa05: Bring the remaining profile writers under the profile lock. `tc profile delete` waits for the lock and removes the profile's files while holding it (session and key first, settings last), never another holder's lock, and unlinks a symlinked profile directory without touching its target. It refuses a name that is not one path segment with `INVALID_PROFILE_NAME`; before, `tc profile delete ..` removed the whole TinyCloud home. Local `tc auth rotate` keeps the previous session when a concurrent change refuses its commit (`PROFILE_CHANGED_DURING_LOGIN`). The delegate-session bootstrap in `tc auth import` reads the profile, key and session under the lock, never replaces a session that appeared meanwhile (`PROFILE_CHANGED_DURING_IMPORT`), and rolls itself back if it fails. A failed request-bound import rolls back that bootstrap only if the profile still holds what the bootstrap wrote, and keeps (and reports) newer state otherwise; if the rollback cannot run, the import's error is still the one reported. Other import forms keep a successful bootstrap when a later step fails, as before. A lock acquirer that finds its profile directory removed by a concurrent delete recreates it and retries within its deadline instead of failing.
- Updated dependencies [f25aa05]
  - @tinycloud/operations@0.3.4-beta.1

## 1.0.1-beta.0

### Patch Changes

- 6de6688: `tc share publish --to email:<address> --notify` now emails the invitation and exits 0 on tinycloud-node 1.17.2. Exact-email shares now sign their canonical recipient as the envelope's delivery address. Node 1.17.2 requires it before it authorizes an invitation (without it the node answers `403 delivery-authorization-invalid` and the CLI exits 9); 1.17.3 accepts it but no longer requires it. A mailbox the share envelope cannot carry as a delivery address (for example `a/b@example.com`) is published without one, as before, so on nodes before 1.17.3 it cannot be emailed. On those nodes, email shares published by earlier CLI versions cannot be emailed either; publish them again.

  `@tinycloud/share-envelope` exports `isEnvelopeDeliveryEmail`, the rule envelopes apply to `deliveryEmail`. `prepareAddressedShare` in `@tinycloud/share-sdk` now refuses a `deliveryEmail` that rule rejects before any side effect, instead of failing after upload and policy registration.

- Updated dependencies [6de6688]
  - @tinycloud/share-envelope@1.1.0-beta.0
  - @tinycloud/share-sdk@1.0.1-beta.0
  - @tinycloud/sdk-core@3.0.1-beta.0
  - @tinycloud/node-sdk@3.0.1-beta.0
  - @tinycloud/operations@0.3.4-beta.0

## 1.0.0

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

- 48eca36: TC-540: `tc auth login --device --manifest FILE [--expiry DUR] [--owner DID] [--replace-session]` and `tc auth request --manifest FILE --grant --device` request exactly a KV-scoped manifest's permissions through OpenKey device authorization (SQL stays on browser login). The signed SIWE ReCap is the authority: the CLI accepts an approval only when OpenKey's binding and relayed delegation state exactly the signed permissions, which must stay inside the request and match the session key, owner, origins and lifetime; `permissions`/`declined` are derived from the signed grant, and OpenKey `invalid_scope` surfaces as `SCOPE_REJECTED`. A profile that recorded an owner is pinned to it on scoped and device login (except local-owner-key profiles); device login refuses local-owner-key profiles (`LOCAL_OWNER_PROFILE`) and will not replace a live session with a different scope without `--replace-session` (`SESSION_IN_USE`). Device logins honor the profile's self-hosted `openkeyHost`, accept verification pages only on the OpenKey site, and name OpenKey when it is unreachable. Owner addresses compare case-insensitively (EIP-55 or lowercase) while chain id and space name compare exactly. `--device` requires `--manifest`; non-interactive `auth login` no longer switches to device mode or waits silently on a browser (`INTERACTIVE_LOGIN_REQUIRED`). The built-in `builtin:share-publishing` manifest requests only `tinycloud.capabilities/read` on `""` (OpenKey requires it to sign any delegation), KV get/put on `xyz.tinycloud.share/shares/` and get/metadata/put/list on `shares/`; `tc enable share` uses it.

  `--expiry` is enforced against the signed session on every login path; OpenKey `--expiry` takes durations only (ISO dates are refused up front, since OpenKey signs approval time plus a lifetime). Logins commit under the profile lock after re-reading profile, key and session: a change while approval was pending refuses with `PROFILE_CHANGED_DURING_LOGIN`, and a live session is replaced only by an approved scope that keeps all of it (`SESSION_IN_USE` otherwise, for scoped browser and device login alike). Every login keeps the profile's recorded owner and records only a signature-verified owner. Browser `--expiry` reaches OpenKey as seconds. Login commits and the `ProfileManager` profile, key and session writers take the profile lock, and read-modify-write updates hold it for the whole transaction. A failed commit write restores the pre-commit state, attempting every restore write; if restoring fails too, or interrupted state is found (including a session naming an owner the profile does not record), it surfaces as `PROFILE_STATE_INCONSISTENT`. A profile lock timeout reaching the CLI error handler is reported as `PROFILE_LOCK_TIMEOUT` with a retry hint. Signed ReCap caveats (including JSON `null` values, which the WASM verifier returns as `undefined`) are recorded with the session's permissions, and a renewal that adds a caveat to an action the live session holds unrestricted counts as narrowing (`SESSION_IN_USE`). An unscoped login whose callback carries no complete proof saves no SIWE or signature, so an unsigned expiry is never read back. Session authority fields (owner, permissions, expiry, signed-scope marker) are set only from verified proofs; `tc init` uses the same verified commit. `withProfileLock` in operations is reentrant only for the acquiring call chain and lock path while the acquisition lasts, takes the lock with an exclusive `mkdir` (the primitive older releases use) and holds it only once it has `link`ed a fully written owner record into it (`link` never replaces; EEXIST or ENOENT means not acquired, and the attempt retries), never renames anything onto the lock or its owner record, and reclaims an ownerless lock directory older than the stale threshold only by `rmdir`, so only while it is empty; claim files left by a process killed mid-recovery are removed first (never `owner.json`), and owner files a crashed acquirer staged are removed once aged. Dead-holder recovery claims the owner record with a hard link instead of moving it, so a recoverer acting on an outdated observation can no longer move a live holder's record away and restore it after that holder released (which left the lock blocked until the stale threshold); release removes its own verified record. Recovery is fenced: a recoverer that took longer than half the stale threshold between its claim and removing the dead holder's record, or a cleanup between its age check and removing claims, abandons that step (dropping only its own claim) and retries, so a recoverer paused while cleanup and a new holder moved on can never remove that holder's record. Port manifest-scoped first login (`auth login --manifest/--owner/--expiry` with signed-proof verification), the `tc context` command, and the packaged core `tc-cli` skill (SKILL, AUTH, REFERENCE, INSTALL, release.json) from the 0.10 line. The default host is now `https://tee.node.tinycloud.xyz` in the CLI, operations and MCP HTTP CLI; only an explicit `--host` is stored on a profile. Profile state is written 0600 in 0700 directories, and directories or grant history created by older releases are tightened on the next write.

  `tc share publish` authorization hints for OpenKey profiles now name `tc --profile <name> auth login --device --manifest builtin:share-publishing` (or `tc --profile <name> enable share`), and scope denials name the `builtin:share-publishing` scope; local-key profiles keep `auth login --method local`. The packaged `tc-cli` skill requires CLI `>=1.0.0-beta.17`, the first release with these commands. Device login validates that OpenKey's relay key is a P-256 point before deriving the relay secret. `tc auth request --grant --device` keeps signed ReCap caveats on the granted resources, in the stored delegation and in the reported grant, so a caveated grant is never replayed as unrestricted.

### Patch Changes

- aee2308: Add Share-first, end-to-end-encrypted OpenKey device authorization for first-time remote publishing, plus explicit `tc auth login --device` and `tc enable share` commands.
- 9cc11ca: Honor Share subcommands' `--json` flag when the root CLI also defines that option, restoring machine-readable success output for inspect, receive, and lifecycle commands.
- c690844: Reject addressed-share ciphertext whose exact owner-KV bytes do not match the
  signed source digest before key unwrap or rendering. Revoke addressed shares
  through the existing signed Policy/v3 root-revocation path, which cuts off
  active sessions as well as fresh admission and delivery.
- d8b122e: Bind restored-session share publication to the signed owner space, compare EIP-155 owner addresses without case sensitivity, classify authority failures, and constrain implicit share expiry to session lifetime.
- d8b122e: Preserve actionable sharing and KV authorization diagnostics while keeping CLI output safe and session expiry guidance prioritized.
- d8b122e: Restore backwards-compatible auth codes and preserve typed session and authorization diagnostics across SDK boundaries.
- d8b122e: Harden share publication expiry clamping and map restored-session and authorization failures to typed, safe errors.
- d8b122e: Resolve Share publication's owner space from restored OpenKey sessions while retaining the configured Share-origin binding.
- a132b77: `tc share publish` refuses a session whose authority for an anyone-with-link share carries signed restrictions (caveats) before storing anything, so a refused publish no longer leaves an orphaned file. It exits 5 with `PERMISSION_DENIED` and says to approve Share publishing without restrictions on a new, dedicated profile (`tc init --name publisher --key-only && tc --profile publisher enable share`). A caveat only on authority the link does not use (such as `tinycloud.capabilities/read` or the addressed `shares/` prefix) does not block publishing, and a session that lacks the link's authority altogether is also refused with `PERMISSION_DENIED` before upload. Addressed (`--to`) shares and signer-backed local-key profiles are unchanged.

  `SharingService.preflightGenerate({ path, actions, expiry })` reports, without side effects, whether the session's own authority can issue the delegation `generate` would create: `"ok"`, `"caveated"` (only caveated entries cover it) or `"not-covered"`. It does not consult `onRootDelegationNeeded`.

- 2e9db6e: Owner-only (email-addressed) Share links published by the CLI now open in the Share viewer, and CLI `--to domain:` shares now work. The CLI commits the recipient's mailbox credential in the policy (Policy/v2) and publishes the owner's node location record before publishing.
  - `publishAddressedShare` refuses an exact-email share without a credential requirement bound to the address. Previously such a share was signed as Policy/v1, which no receiver accepts.
  - The new `addressedCredentialRequirement(target)` builds the commitment for email and email-domain targets.
  - The new `prepareAddressedShare(request)` runs every target, recipient, filename and action check, with no side effects. The CLI calls it before publishing the location record or uploading, so a refused share (for example `--to domain:… --action edit`) leaves nothing behind.
  - `notifyShare` matches, keys and delivers on the canonical mailbox, so `tc share publish --to email:Foo@x.com --notify` and `tc share notify --to Foo@x.com` invite `foo@x.com`. The CLI canonicalizes `--to` mailboxes and domains up front, and an invalid one reports the specific reason.
  - A location registry outage during `tc share publish` (network error, 5xx, 408 or 429) reports `UNAVAILABLE` (exit 4) with a retry hint. A registry rejection (any other 4xx, or an invalid record) reports `REGISTRY_REJECTED` (exit 6) and says that retrying will not help. sdk-core throws the new `LocationRegistryHttpError`, which carries the HTTP `status`, for registry HTTP failures; the message text is unchanged.
  - `canonicalMailbox`, `canonicalEmailDomain`, `isCanonicalEmailDomain` and `mailboxBelongsToDomain` now live in `@tinycloud/share-envelope`. `@tinycloud/sdk-core` re-exports them unchanged.

- c79f5f4: TC-575: Report OpenKey device sign-in rate limits as `DEVICE_AUTH_RATE_LIMITED` with a wait hint and any `Retry-After` window.
- b3db51a: `tc share publish` no longer fails with `PERMISSION_DENIED` when a filename contains spaces. A name that has characters other than `A-Z a-z 0-9 . _ -`, starts with anything but a letter or digit, contains `..`, or is longer than 128 characters is stored under a readable URI-safe name (`Edge test (A).md` is stored as `Edge-test-A.md`). It keeps its extension when that is 1-16 ASCII letters or digits; a leading dot is dropped (`.env` becomes `share.env`), and a name without such an extension never gains one. Anyone-with-link pages and `tc share receive` show the stored name; addressed shares keep the original display filename. A full storage quota reports `STORAGE_QUOTA_EXCEEDED`, with used and limit sizes when the node includes them, and other upload failures report `UPLOAD_FAILED`, never server text. `tc kv get`, `put`, `head`, `delete` and `list --prefix` refuse keys with spaces or control characters (`USAGE_ERROR`) before authenticating, because the SDK sends keys unescaped in the node resource URI, and `tc kv put` reports a full quota as `STORAGE_QUOTA_EXCEEDED` (exit 1). Permission errors advise checking the existing scope before requesting it again.
- bf6fbd1: Share publication now applies the share viewer's filename policy: names are NFC-normalized, and control, format (such as U+200B zero-width space and U+202E bidi override), surrogate, and U+2028/U+2029 code points are refused before any content is read or uploaded. share-sdk exports `canonicalShareFilename` and `hasUnsafeFilenameCodePoint`, and `publishTargetShare` reports "filename contains control or invisible characters". `tc share publish` refuses every such filename with `UNSAFE_FILENAME` (exit 8), and addressed shares display the NFC-normalized name.
- 877097d: TC-599: Scoped OpenKey login can grant an agent read access to named secrets, and the secrets commands are safe to run headless.
  - `auth login --manifest` keeps raw `tinycloud.encryption` network entries in the `encryption` pseudo-space (never in the manifest's space), so the Secret Manager `secrets: { NAME: true }` shape passes first-login validation; the decrypt network uses the EIP-55-checksummed recorded owner or `--owner` (`OWNER_DID_UNKNOWN` otherwise), never the session `did:key`.
  - Every scoped login (browser, paste, device) requests `tinycloud.capabilities/read` on the space root when the manifest lacks it. A signed decrypt nested inside the owner's space is not raw authority: it is reported in `declined`, omitted from saved permissions so a later valid raw renewal is not blocked, and accompanied by an old-OpenKey warning. Foreign-owner decrypt grants are refused; device login refuses encryption and secrets-space manifests up front.
  - Browser `auth request --grant` and secret-read permission escalation verify the owner's signed OpenKey proof against the profile session key, requested space, scope and expiry. Only signed effective permissions are activated and persisted; old nested decrypt, foreign-owner, broadened or missing proof is refused before storage, and activation failure leaves local grants unchanged.
  - `auth login --paste` accepts a final code line without a newline and fails with `PASTE_CODE_MISSING` (exit 3, naming the approval URL) when stdin ends without a code.
  - `secrets get -o FILE` validates the destination and its existing directory before fetching secret bytes, syncs a new 0600 inode, and atomically replaces the destination. A best-effort parent-directory sync follows replacement without turning a completed write into an error. Symlinks, non-regular destinations, and absent parents are refused without unsafe fallback; filesystem output failures identify the destination without leaking the temporary filename.
  - With no TTY on stdin or stderr, `secrets get|list|put|delete` on an OpenKey profile lacking the grant fails with `PERMISSION_DENIED` (exit 5) and a scoped paste-login hint. A missing or real signed expired session fails with `AUTH_REQUIRED` (exit 3) before the canonical get operation or an unscoped browser refresh. Redirecting stdout alone still permits owner approval through stderr and terminal stdin.
  - node-sdk: a decrypt refused with HTTP 401/403 is reported as missing decrypt authority on the invoked network, never on a response-supplied resource or action.
  - node-sdk keeps an owner's space-nested encryption ReCap distinct from a raw network grant when restoring sessions, checking runtime permissions, and deriving further delegations.

- 08f5bad: Route hosted Share device authorization through the canonical OpenKey API origin while preserving the browser approval origin and explicit self-hosted overrides.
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
- Updated dependencies [48eca36]
- Updated dependencies [a132b77]
- Updated dependencies [2e9db6e]
- Updated dependencies [bf6fbd1]
- Updated dependencies [877097d]
  - @tinycloud/sdk-core@3.0.0
  - @tinycloud/node-sdk@3.0.0
  - @tinycloud/share-sdk@1.0.0
  - @tinycloud/share-envelope@1.0.0
  - @tinycloud/operations@0.3.3

## 1.0.0-beta.23

### Patch Changes

- 877097d: TC-599: Scoped OpenKey login can grant an agent read access to named secrets, and the secrets commands are safe to run headless.
  - `auth login --manifest` keeps raw `tinycloud.encryption` network entries in the `encryption` pseudo-space (never in the manifest's space), so the Secret Manager `secrets: { NAME: true }` shape passes first-login validation; the decrypt network uses the EIP-55-checksummed recorded owner or `--owner` (`OWNER_DID_UNKNOWN` otherwise), never the session `did:key`.
  - Every scoped login (browser, paste, device) requests `tinycloud.capabilities/read` on the space root when the manifest lacks it. A signed decrypt nested inside the owner's space is not raw authority: it is reported in `declined`, omitted from saved permissions so a later valid raw renewal is not blocked, and accompanied by an old-OpenKey warning. Foreign-owner decrypt grants are refused; device login refuses encryption and secrets-space manifests up front.
  - Browser `auth request --grant` and secret-read permission escalation verify the owner's signed OpenKey proof against the profile session key, requested space, scope and expiry. Only signed effective permissions are activated and persisted; old nested decrypt, foreign-owner, broadened or missing proof is refused before storage, and activation failure leaves local grants unchanged.
  - `auth login --paste` accepts a final code line without a newline and fails with `PASTE_CODE_MISSING` (exit 3, naming the approval URL) when stdin ends without a code.
  - `secrets get -o FILE` validates the destination and its existing directory before fetching secret bytes, syncs a new 0600 inode, and atomically replaces the destination. A best-effort parent-directory sync follows replacement without turning a completed write into an error. Symlinks, non-regular destinations, and absent parents are refused without unsafe fallback; filesystem output failures identify the destination without leaking the temporary filename.
  - With no TTY on stdin or stderr, `secrets get|list|put|delete` on an OpenKey profile lacking the grant fails with `PERMISSION_DENIED` (exit 5) and a scoped paste-login hint. A missing or real signed expired session fails with `AUTH_REQUIRED` (exit 3) before the canonical get operation or an unscoped browser refresh. Redirecting stdout alone still permits owner approval through stderr and terminal stdin.
  - node-sdk: a decrypt refused with HTTP 401/403 is reported as missing decrypt authority on the invoked network, never on a response-supplied resource or action.
  - node-sdk keeps an owner's space-nested encryption ReCap distinct from a raw network grant when restoring sessions, checking runtime permissions, and deriving further delegations.

- Updated dependencies [877097d]
  - @tinycloud/node-sdk@3.0.0-beta.20
  - @tinycloud/operations@0.3.3-beta.18

## 1.0.0-beta.22

### Patch Changes

- Updated dependencies [70e6c95]
  - @tinycloud/sdk-core@3.0.0-beta.19
  - @tinycloud/node-sdk@3.0.0-beta.19
  - @tinycloud/share-sdk@1.0.0-beta.9
  - @tinycloud/operations@0.3.3-beta.17

## 1.0.0-beta.21

### Patch Changes

- a132b77: `tc share publish` refuses a session whose authority for an anyone-with-link share carries signed restrictions (caveats) before storing anything, so a refused publish no longer leaves an orphaned file. It exits 5 with `PERMISSION_DENIED` and says to approve Share publishing without restrictions on a new, dedicated profile (`tc init --name publisher --key-only && tc --profile publisher enable share`). A caveat only on authority the link does not use (such as `tinycloud.capabilities/read` or the addressed `shares/` prefix) does not block publishing, and a session that lacks the link's authority altogether is also refused with `PERMISSION_DENIED` before upload. Addressed (`--to`) shares and signer-backed local-key profiles are unchanged.

  `SharingService.preflightGenerate({ path, actions, expiry })` reports, without side effects, whether the session's own authority can issue the delegation `generate` would create: `"ok"`, `"caveated"` (only caveated entries cover it) or `"not-covered"`. It does not consult `onRootDelegationNeeded`.

- Updated dependencies [a132b77]
  - @tinycloud/sdk-core@3.0.0-beta.18
  - @tinycloud/node-sdk@3.0.0-beta.18
  - @tinycloud/operations@0.3.3-beta.16

## 1.0.0-beta.20

### Patch Changes

- bf6fbd1: Share publication now applies the share viewer's filename policy: names are NFC-normalized, and control, format (such as U+200B zero-width space and U+202E bidi override), surrogate, and U+2028/U+2029 code points are refused before any content is read or uploaded. share-sdk exports `canonicalShareFilename` and `hasUnsafeFilenameCodePoint`, and `publishTargetShare` reports "filename contains control or invisible characters". `tc share publish` refuses every such filename with `UNSAFE_FILENAME` (exit 8), and addressed shares display the NFC-normalized name.
- Updated dependencies [bf6fbd1]
  - @tinycloud/share-sdk@1.0.0-beta.8
  - @tinycloud/sdk-core@3.0.0-beta.17
  - @tinycloud/node-sdk@3.0.0-beta.17
  - @tinycloud/operations@0.3.3-beta.15

## 1.0.0-beta.19

### Patch Changes

- c79f5f4: TC-575: Report OpenKey device sign-in rate limits as `DEVICE_AUTH_RATE_LIMITED` with a wait hint and any `Retry-After` window.

## 1.0.0-beta.18

### Patch Changes

- b3db51a: `tc share publish` no longer fails with `PERMISSION_DENIED` when a filename contains spaces. A name that has characters other than `A-Z a-z 0-9 . _ -`, starts with anything but a letter or digit, contains `..`, or is longer than 128 characters is stored under a readable URI-safe name (`Edge test (A).md` is stored as `Edge-test-A.md`). It keeps its extension when that is 1-16 ASCII letters or digits; a leading dot is dropped (`.env` becomes `share.env`), and a name without such an extension never gains one. Anyone-with-link pages and `tc share receive` show the stored name; addressed shares keep the original display filename. A full storage quota reports `STORAGE_QUOTA_EXCEEDED`, with used and limit sizes when the node includes them, and other upload failures report `UPLOAD_FAILED`, never server text. `tc kv get`, `put`, `head`, `delete` and `list --prefix` refuse keys with spaces or control characters (`USAGE_ERROR`) before authenticating, because the SDK sends keys unescaped in the node resource URI, and `tc kv put` reports a full quota as `STORAGE_QUOTA_EXCEEDED` (exit 1). Permission errors advise checking the existing scope before requesting it again.

## 1.0.0-beta.17

### Minor Changes

- 48eca36: TC-540: `tc auth login --device --manifest FILE [--expiry DUR] [--owner DID] [--replace-session]` and `tc auth request --manifest FILE --grant --device` request exactly a KV-scoped manifest's permissions through OpenKey device authorization (SQL stays on browser login). The signed SIWE ReCap is the authority: the CLI accepts an approval only when OpenKey's binding and relayed delegation state exactly the signed permissions, which must stay inside the request and match the session key, owner, origins and lifetime; `permissions`/`declined` are derived from the signed grant, and OpenKey `invalid_scope` surfaces as `SCOPE_REJECTED`. A profile that recorded an owner is pinned to it on scoped and device login (except local-owner-key profiles); device login refuses local-owner-key profiles (`LOCAL_OWNER_PROFILE`) and will not replace a live session with a different scope without `--replace-session` (`SESSION_IN_USE`). Device logins honor the profile's self-hosted `openkeyHost`, accept verification pages only on the OpenKey site, and name OpenKey when it is unreachable. Owner addresses compare case-insensitively (EIP-55 or lowercase) while chain id and space name compare exactly. `--device` requires `--manifest`; non-interactive `auth login` no longer switches to device mode or waits silently on a browser (`INTERACTIVE_LOGIN_REQUIRED`). The built-in `builtin:share-publishing` manifest requests only `tinycloud.capabilities/read` on `""` (OpenKey requires it to sign any delegation), KV get/put on `xyz.tinycloud.share/shares/` and get/metadata/put/list on `shares/`; `tc enable share` uses it.

  `--expiry` is enforced against the signed session on every login path; OpenKey `--expiry` takes durations only (ISO dates are refused up front, since OpenKey signs approval time plus a lifetime). Logins commit under the profile lock after re-reading profile, key and session: a change while approval was pending refuses with `PROFILE_CHANGED_DURING_LOGIN`, and a live session is replaced only by an approved scope that keeps all of it (`SESSION_IN_USE` otherwise, for scoped browser and device login alike). Every login keeps the profile's recorded owner and records only a signature-verified owner. Browser `--expiry` reaches OpenKey as seconds. Login commits and the `ProfileManager` profile, key and session writers take the profile lock, and read-modify-write updates hold it for the whole transaction. A failed commit write restores the pre-commit state, attempting every restore write; if restoring fails too, or interrupted state is found (including a session naming an owner the profile does not record), it surfaces as `PROFILE_STATE_INCONSISTENT`. A profile lock timeout reaching the CLI error handler is reported as `PROFILE_LOCK_TIMEOUT` with a retry hint. Signed ReCap caveats (including JSON `null` values, which the WASM verifier returns as `undefined`) are recorded with the session's permissions, and a renewal that adds a caveat to an action the live session holds unrestricted counts as narrowing (`SESSION_IN_USE`). An unscoped login whose callback carries no complete proof saves no SIWE or signature, so an unsigned expiry is never read back. Session authority fields (owner, permissions, expiry, signed-scope marker) are set only from verified proofs; `tc init` uses the same verified commit. `withProfileLock` in operations is reentrant only for the acquiring call chain and lock path while the acquisition lasts, takes the lock with an exclusive `mkdir` (the primitive older releases use) and holds it only once it has `link`ed a fully written owner record into it (`link` never replaces; EEXIST or ENOENT means not acquired, and the attempt retries), never renames anything onto the lock or its owner record, and reclaims an ownerless lock directory older than the stale threshold only by `rmdir`, so only while it is empty; claim files left by a process killed mid-recovery are removed first (never `owner.json`), and owner files a crashed acquirer staged are removed once aged. Dead-holder recovery claims the owner record with a hard link instead of moving it, so a recoverer acting on an outdated observation can no longer move a live holder's record away and restore it after that holder released (which left the lock blocked until the stale threshold); release removes its own verified record. Recovery is fenced: a recoverer that took longer than half the stale threshold between its claim and removing the dead holder's record, or a cleanup between its age check and removing claims, abandons that step (dropping only its own claim) and retries, so a recoverer paused while cleanup and a new holder moved on can never remove that holder's record. Port manifest-scoped first login (`auth login --manifest/--owner/--expiry` with signed-proof verification), the `tc context` command, and the packaged core `tc-cli` skill (SKILL, AUTH, REFERENCE, INSTALL, release.json) from the 0.10 line. The default host is now `https://tee.node.tinycloud.xyz` in the CLI, operations and MCP HTTP CLI; only an explicit `--host` is stored on a profile. Profile state is written 0600 in 0700 directories, and directories or grant history created by older releases are tightened on the next write.

  `tc share publish` authorization hints for OpenKey profiles now name `tc --profile <name> auth login --device --manifest builtin:share-publishing` (or `tc --profile <name> enable share`), and scope denials name the `builtin:share-publishing` scope; local-key profiles keep `auth login --method local`. The packaged `tc-cli` skill requires CLI `>=1.0.0-beta.17`, the first release with these commands. Device login validates that OpenKey's relay key is a P-256 point before deriving the relay secret. `tc auth request --grant --device` keeps signed ReCap caveats on the granted resources, in the stored delegation and in the reported grant, so a caveated grant is never replayed as unrestricted.

### Patch Changes

- Updated dependencies [48eca36]
- Updated dependencies [48eca36]
  - @tinycloud/operations@0.3.3-beta.14
  - @tinycloud/node-sdk@3.0.0-beta.16

## 1.0.0-beta.16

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
  - @tinycloud/sdk-core@3.0.0-beta.15
  - @tinycloud/node-sdk@3.0.0-beta.15
  - @tinycloud/operations@0.3.3-beta.13

## 1.0.0-beta.15

### Patch Changes

- d8b122e: Bind restored-session share publication to the signed owner space, compare EIP-155 owner addresses without case sensitivity, classify authority failures, and constrain implicit share expiry to session lifetime.
- d8b122e: Preserve actionable sharing and KV authorization diagnostics while keeping CLI output safe and session expiry guidance prioritized.
- d8b122e: Restore backwards-compatible auth codes and preserve typed session and authorization diagnostics across SDK boundaries.
- d8b122e: Harden share publication expiry clamping and map restored-session and authorization failures to typed, safe errors.
- d8b122e: Resolve Share publication's owner space from restored OpenKey sessions while retaining the configured Share-origin binding.
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
  - @tinycloud/node-sdk@3.0.0-beta.14
  - @tinycloud/share-sdk@1.0.0-beta.6
  - @tinycloud/operations@0.3.3-beta.12

## 1.0.0-beta.14

### Patch Changes

- Updated dependencies [036ce34]
  - @tinycloud/node-sdk@3.0.0-beta.13
  - @tinycloud/operations@0.3.3-beta.11

## 1.0.0-beta.13

### Patch Changes

- Updated dependencies [cc27c3a]
  - @tinycloud/share-sdk@1.0.0-beta.5
  - @tinycloud/node-sdk@3.0.0-beta.12
  - @tinycloud/operations@0.3.3-beta.10

## 1.0.0-beta.12

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.11
- @tinycloud/operations@0.3.3-beta.9

## 1.0.0-beta.11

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
  - @tinycloud/node-sdk@3.0.0-beta.10
  - @tinycloud/operations@0.3.3-beta.8

## 1.0.0-beta.10

### Major Changes

- c690844: Complete the TC-498/TC-500 native-sharing beta cutover. The legacy
  broker-backed Share APIs, link/transport compatibility paths, and retired CLI
  Share flags are intentionally removed. Use owner-Node native bearer
  delegations or signed Policy/v3 addressed shares; this release does not retain
  a parallel legacy broker authority plane.

### Patch Changes

- c690844: Reject addressed-share ciphertext whose exact owner-KV bytes do not match the
  signed source digest before key unwrap or rendering. Revoke addressed shares
  through the existing signed Policy/v3 root-revocation path, which cuts off
  active sessions as well as fresh admission and delivery.
- Updated dependencies [c690844]
- Updated dependencies [c690844]
  - @tinycloud/share-envelope@1.0.0-beta.3
  - @tinycloud/share-sdk@1.0.0-beta.3
  - @tinycloud/node-sdk@3.0.0-beta.9
  - @tinycloud/operations@0.3.3-beta.7

## 0.9.1-beta.9

### Patch Changes

- Updated dependencies [46c83a7]
  - @tinycloud/node-sdk@3.0.0-beta.8
  - @tinycloud/operations@0.3.3-beta.6

## 0.9.1-beta.8

### Patch Changes

- Updated dependencies [026bf15]
  - @tinycloud/share-sdk@0.3.0-beta.2
  - @tinycloud/share-envelope@0.2.1-beta.2
  - @tinycloud/node-sdk@3.0.0-beta.7
  - @tinycloud/operations@0.3.3-beta.5

## 0.9.1-beta.7

### Patch Changes

- 08f5bad: Route hosted Share device authorization through the canonical OpenKey API origin while preserving the browser approval origin and explicit self-hosted overrides.

## 0.9.1-beta.6

### Patch Changes

- aee2308: Add Share-first, end-to-end-encrypted OpenKey device authorization for first-time remote publishing, plus explicit `tc auth login --device` and `tc enable share` commands.

## 0.9.1-beta.5

### Patch Changes

- 9cc11ca: Honor Share subcommands' `--json` flag when the root CLI also defines that option, restoring machine-readable success output for inspect, receive, and lifecycle commands.

## 0.9.1-beta.4

### Patch Changes

- Updated dependencies [31043b5]
  - @tinycloud/node-sdk@3.0.0-beta.6
  - @tinycloud/operations@0.3.3-beta.4

## 0.9.1-beta.3

### Patch Changes

- Updated dependencies [dc92402]
  - @tinycloud/share-envelope@0.2.1-beta.1
  - @tinycloud/share-sdk@0.3.0-beta.1
  - @tinycloud/node-sdk@3.0.0-beta.5
  - @tinycloud/operations@0.3.3-beta.3

## 0.9.1-beta.2

### Patch Changes

- Updated dependencies [b0069f7]
  - @tinycloud/share-sdk@0.3.0-beta.0
  - @tinycloud/share-envelope@0.2.1-beta.0
  - @tinycloud/node-sdk@3.0.0-beta.2
  - @tinycloud/operations@0.3.3-beta.2

## 0.9.1-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.1
- @tinycloud/operations@0.3.3-beta.1

## 0.9.1-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.0
- @tinycloud/operations@0.3.3-beta.0

## 0.9.0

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

- 2a77ebc: Add bounded Markdown bearer publishing plus stdin-safe Share inspect and receive commands backed by the canonical headless SDK.
- 4ce36a6: Add typed recipient-DID/device authorization, exact-email and domain policy publication/claim resume seams, idempotent notification outcomes, encrypted sender history views, target-aware revocation, and explicit read-only tc1 migration helpers to the canonical Share SDK and CLI.

### Patch Changes

- 746cb02: Stop implicitly probing `127.0.0.1` during TinyCloud host discovery. Loopback
  discovery now requires an explicit `localNodeUrl`, while configured and
  registry-discovered `*.local.tinycloud.link` nodes continue to work.
- 44ecf56: Release the exact-head session invocation APIs and canonical recipient-DID policy support used by Share.
- 17d5662: Pin addressed verification to an injected signer trust root, require detached node proof verification for authorized content, and keep Share command authority seams explicit and redacted.
- 705685e: Keep Share machine output redacted, make unavailable addressed revocation fail
  non-zero, and route browser consumers through the compiled receive contract.
- 07e3c85: Add an explicit read-only `share migrate` bridge for `tc1:` links and expose
  authenticated Share upload adapters to the modern CLI publisher.
- d4ec80a: Harden addressed Share content verification, restore CLI command dispatch and
  nonce-bound production upload authorization, and close filesystem and lifecycle
  edge cases in the Share command surface.
- 1103359: Route addressed Share verification through the canonical SDK, keep Node uploads fail-closed without explicit authority, and make the Share/help CLI entry independent of optional WASM authentication modules.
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

- Updated dependencies [746cb02]
- Updated dependencies [d1d675b]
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
- Updated dependencies [a7e3668]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
- Updated dependencies [f0842d8]
- Updated dependencies [d894c57]
- Updated dependencies [7805213]
  - @tinycloud/node-sdk@2.11.0
  - @tinycloud/operations@0.3.2
  - @tinycloud/node-sdk-wasm@1.7.6
  - @tinycloud/share-sdk@0.2.0
  - @tinycloud/share-envelope@0.2.0

## 0.9.0-beta.11

### Patch Changes

- Updated dependencies [7805213]
  - @tinycloud/share-envelope@0.2.0-beta.1
  - @tinycloud/share-sdk@0.2.0-beta.2
  - @tinycloud/node-sdk@2.11.0-beta.12
  - @tinycloud/operations@0.3.2-beta.11

## 0.9.0-beta.10

### Patch Changes

- Updated dependencies [d894c57]
  - @tinycloud/node-sdk@2.11.0-beta.11
  - @tinycloud/operations@0.3.2-beta.10

## 0.9.0-beta.9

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

- Updated dependencies [b38dd12]
- Updated dependencies [cc75957]
- Updated dependencies [a7e3668]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
  - @tinycloud/node-sdk@2.11.0-beta.10
  - @tinycloud/operations@0.3.2-beta.9

## 0.9.0-beta.8

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.9
- @tinycloud/operations@0.3.2-beta.8

## 0.9.0-beta.7

### Patch Changes

- Updated dependencies [68faad4]
  - @tinycloud/node-sdk-wasm@1.7.6-beta.0
  - @tinycloud/node-sdk@2.11.0-beta.8
  - @tinycloud/operations@0.3.2-beta.7

## 0.9.0-beta.6

### Minor Changes

- 2a77ebc: Add bounded Markdown bearer publishing plus stdin-safe Share inspect and receive commands backed by the canonical headless SDK.
- 4ce36a6: Add typed recipient-DID/device authorization, exact-email and domain policy publication/claim resume seams, idempotent notification outcomes, encrypted sender history views, target-aware revocation, and explicit read-only tc1 migration helpers to the canonical Share SDK and CLI.

### Patch Changes

- 44ecf56: Release the exact-head session invocation APIs and canonical recipient-DID policy support used by Share.
- 17d5662: Pin addressed verification to an injected signer trust root, require detached node proof verification for authorized content, and keep Share command authority seams explicit and redacted.
- 705685e: Keep Share machine output redacted, make unavailable addressed revocation fail
  non-zero, and route browser consumers through the compiled receive contract.
- 07e3c85: Add an explicit read-only `share migrate` bridge for `tc1:` links and expose
  authenticated Share upload adapters to the modern CLI publisher.
- d4ec80a: Harden addressed Share content verification, restore CLI command dispatch and
  nonce-bound production upload authorization, and close filesystem and lifecycle
  edge cases in the Share command surface.
- 1103359: Route addressed Share verification through the canonical SDK, keep Node uploads fail-closed without explicit authority, and make the Share/help CLI entry independent of optional WASM authentication modules.
- Updated dependencies [44ecf56]
- Updated dependencies [17d5662]
- Updated dependencies [2a77ebc]
- Updated dependencies [705685e]
- Updated dependencies [d4ec80a]
- Updated dependencies [1103359]
- Updated dependencies [9fd8752]
- Updated dependencies [4ce36a6]
  - @tinycloud/node-sdk@2.11.0-beta.7
  - @tinycloud/operations@0.3.2-beta.6
  - @tinycloud/share-sdk@0.2.0-beta.0
  - @tinycloud/share-envelope@0.2.0-beta.0

## 0.8.3-beta.4

### Patch Changes

- Updated dependencies [f0842d8]
  - @tinycloud/node-sdk@2.11.0-beta.5
  - @tinycloud/operations@0.3.2-beta.4

## 0.8.3-beta.3

### Patch Changes

- 746cb02: Stop implicitly probing `127.0.0.1` during TinyCloud host discovery. Loopback
  discovery now requires an explicit `localNodeUrl`, while configured and
  registry-discovered `*.local.tinycloud.link` nodes continue to work.
- Updated dependencies [746cb02]
  - @tinycloud/node-sdk@2.11.0-beta.4
  - @tinycloud/operations@0.3.2-beta.3

## 0.8.3-beta.2

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.3
- @tinycloud/operations@0.3.2-beta.2

## 0.8.3-beta.1

### Patch Changes

- Updated dependencies [d1d675b]
  - @tinycloud/node-sdk@2.11.0-beta.1
  - @tinycloud/operations@0.3.2-beta.1

## 0.8.3-beta.0

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.0
- @tinycloud/operations@0.3.2-beta.0

## 0.8.2

### Patch Changes

- Updated dependencies [28cc430]
  - @tinycloud/node-sdk@2.10.0
  - @tinycloud/operations@0.3.1

## 0.8.2-beta.1

### Patch Changes

- @tinycloud/node-sdk@2.10.0-beta.1
- @tinycloud/operations@0.3.1-beta.1

## 0.8.2-beta.0

### Patch Changes

- Updated dependencies [28cc430]
  - @tinycloud/node-sdk@2.10.0-beta.0
  - @tinycloud/operations@0.3.1-beta.0

## 0.8.1

### Patch Changes

- Updated dependencies [f0febf1]
  - @tinycloud/operations@0.3.0

## 0.8.1-beta.0

### Patch Changes

- Updated dependencies [f0febf1]
  - @tinycloud/operations@0.3.0-beta.0

## 0.8.0

### Minor Changes

- 9afb09c: Add localhost-first node resolution with identity pinning. Before falling back to registry/hosted resolution, `resolveTinyCloudHosts` now probes for a locally-running TinyCloud node (loopback, then `*.local.tinycloud.link`) and uses it if it answers and passes DID identity verification (trust-on-first-use, pinned per consumer). New opt-out and config knobs: `autoDiscoverLocalNode` (default true), `localNodeUrl`, `localLinkName`, `expectedNodeDid`, surfaced on node-sdk, web-sdk, and the CLI. Explicit host configuration (`host`, `--host`/`TC_HOST`) continues to skip discovery entirely.

### Patch Changes

- Updated dependencies [9afb09c]
  - @tinycloud/node-sdk@2.9.0
  - @tinycloud/operations@0.2.1

## 0.7.8

### Patch Changes

- Updated dependencies [7ecd455]
- Updated dependencies [7ecd455]
  - @tinycloud/operations@0.2.0
  - @tinycloud/node-sdk@2.8.0

## 0.7.8-beta.0

### Patch Changes

- Updated dependencies [7ecd455]
- Updated dependencies [7ecd455]
  - @tinycloud/operations@0.2.0-beta.0
  - @tinycloud/node-sdk@2.8.0-beta.0

## 0.7.7

### Patch Changes

- 1269a58: Add canonical delegated account-space, application, and generic non-secrets KV exploration operations. Publish the beta MCP package with four corresponding read-only tools and a documented exact request, owner grant, import, restart, and retry workflow. Allow a fresh delegate profile to bootstrap from its first request-bound delegation while preserving canonical import validation.
- 565b5fd: Reject unrecoverable public-only profile sessions before SDK restore and report missing private JWK material as an authentication problem with a sign-in hint instead of a network failure.
- 28e4ae8: Allow a fresh `delegate-session` profile to request permissions using logical space names before it knows the granting owner's address.
- 5c32147: Add the I5 Commander coverage ledger and deterministic registration check,
  cross-surface canonical-envelope fixtures, generated coverage references,
  source-boundary checks, and Node 20 packed-artifact conformance gates. MCP
  publication remains deferred while the SDK v2 beta gate is `unpublishable-defer`.
- a5b557a: Resolve explicit-key secret spaces against the authenticated owner and keep
  local-owner acquisition and its single retry on one live runtime session.
- 2721f9d: Add the experimental operations package foundation and depend on its exact prerelease from the CLI.
- f5b1c75: Repair I2 release artifacts: bundle ESM-only multiformats dependencies for Node CommonJS consumers, preserve safe delegation mismatch details, and publish the canonical CLI auth import route.
- b982b90: Declare Node 20 or newer as the supported runtime floor for the complete published SDK and Operations graph, including the CLI and Node WASM bindings.
- 206533a: Route request-bound v1 delegation imports through TinyCloud operations while retaining legacy auth-import compatibility paths.
- abe8083: Implement the canonical `tinycloud.secrets.get` operation and route `tc secrets get` through it while preserving Commander rendering and owner authorization behavior.
- decbb25: Allow a fresh `delegate-session` profile to establish its first authenticated session by importing a delegation targeted at its generated session key.
- Updated dependencies [492a656]
- Updated dependencies [940ff1d]
- Updated dependencies [367c17c]
- Updated dependencies [1269a58]
- Updated dependencies [5172cf9]
- Updated dependencies [f6048b7]
- Updated dependencies [5c32147]
- Updated dependencies [a5b557a]
- Updated dependencies [2721f9d]
- Updated dependencies [f7a1d4f]
- Updated dependencies [f5b1c75]
- Updated dependencies [39cc055]
- Updated dependencies [4dee0a9]
- Updated dependencies [b982b90]
- Updated dependencies [96b9e21]
- Updated dependencies [160c16e]
- Updated dependencies [d6d5ef1]
- Updated dependencies [8777823]
- Updated dependencies [abe8083]
- Updated dependencies [cd8c11f]
- Updated dependencies [1606a6f]
- Updated dependencies [c62f72a]
- Updated dependencies [1c73181]
- Updated dependencies [96b9e21]
  - @tinycloud/operations@0.1.0
  - @tinycloud/node-sdk-wasm@1.7.5
  - @tinycloud/node-sdk@2.7.0

## 0.7.7-beta.8

### Patch Changes

- 1269a58: Add canonical delegated account-space, application, and generic non-secrets KV exploration operations. Publish the beta MCP package with four corresponding read-only tools and a documented exact request, owner grant, import, restart, and retry workflow. Allow a fresh delegate profile to bootstrap from its first request-bound delegation while preserving canonical import validation.
- Updated dependencies [1269a58]
  - @tinycloud/operations@0.1.0-beta.2
  - @tinycloud/node-sdk@2.7.0-beta.5

## 0.7.7-beta.7

### Patch Changes

- 5c32147: Add the I5 Commander coverage ledger and deterministic registration check,
  cross-surface canonical-envelope fixtures, generated coverage references,
  source-boundary checks, and Node 20 packed-artifact conformance gates. MCP
  publication remains deferred while the SDK v2 beta gate is `unpublishable-defer`.
- a5b557a: Resolve explicit-key secret spaces against the authenticated owner and keep
  local-owner acquisition and its single retry on one live runtime session.
- 2721f9d: Add the experimental operations package foundation and depend on its exact prerelease from the CLI.
- f5b1c75: Repair I2 release artifacts: bundle ESM-only multiformats dependencies for Node CommonJS consumers, preserve safe delegation mismatch details, and publish the canonical CLI auth import route.
- b982b90: Declare Node 20 or newer as the supported runtime floor for the complete published SDK and Operations graph, including the CLI and Node WASM bindings.
- 206533a: Route request-bound v1 delegation imports through TinyCloud operations while retaining legacy auth-import compatibility paths.
- abe8083: Implement the canonical `tinycloud.secrets.get` operation and route `tc secrets get` through it while preserving Commander rendering and owner authorization behavior.
- Updated dependencies [492a656]
- Updated dependencies [940ff1d]
- Updated dependencies [5172cf9]
- Updated dependencies [5c32147]
- Updated dependencies [a5b557a]
- Updated dependencies [2721f9d]
- Updated dependencies [f5b1c75]
- Updated dependencies [39cc055]
- Updated dependencies [b982b90]
- Updated dependencies [96b9e21]
- Updated dependencies [160c16e]
- Updated dependencies [d6d5ef1]
- Updated dependencies [8777823]
- Updated dependencies [abe8083]
- Updated dependencies [cd8c11f]
- Updated dependencies [1606a6f]
- Updated dependencies [c62f72a]
- Updated dependencies [1c73181]
- Updated dependencies [96b9e21]
  - @tinycloud/operations@0.1.0-beta.1
  - @tinycloud/node-sdk-wasm@1.7.5-beta.0
  - @tinycloud/node-sdk@2.7.0-beta.4

## 0.7.7-beta.6

### Patch Changes

- Updated dependencies [f7a1d4f]
  - @tinycloud/node-sdk@2.7.0-beta.3

## 0.7.7-beta.5

### Patch Changes

- Updated dependencies [4dee0a9]
  - @tinycloud/node-sdk@2.7.0-beta.2

## 0.7.7-beta.4

### Patch Changes

- 28e4ae8: Allow a fresh `delegate-session` profile to request permissions using logical space names before it knows the granting owner's address.

## 0.7.7-beta.3

### Patch Changes

- decbb25: Allow a fresh `delegate-session` profile to establish its first authenticated session by importing a delegation targeted at its generated session key.

## 0.7.7-beta.2

### Patch Changes

- Updated dependencies [367c17c]
  - @tinycloud/node-sdk@2.6.4-beta.1

## 0.7.7-beta.1

### Patch Changes

- 565b5fd: Reject unrecoverable public-only profile sessions before SDK restore and report missing private JWK material as an authentication problem with a sign-in hint instead of a network failure.

## 0.7.7-beta.0

### Patch Changes

- Updated dependencies [f6048b7]
  - @tinycloud/node-sdk@2.6.4-beta.0

## 0.7.6

### Patch Changes

- Updated dependencies [3841be4]
  - @tinycloud/node-sdk@2.6.3

## 0.7.6-beta.0

### Patch Changes

- Updated dependencies [3841be4]
  - @tinycloud/node-sdk@2.6.3-beta.0

## 0.7.5

### Patch Changes

- Updated dependencies [b4d1e45]
  - @tinycloud/node-sdk@2.6.2

## 0.7.5-beta.0

### Patch Changes

- Updated dependencies [b4d1e45]
  - @tinycloud/node-sdk@2.6.2-beta.0

## 0.7.4

### Patch Changes

- Updated dependencies [bf31506]
  - @tinycloud/node-sdk@2.6.1

## 0.7.4-beta.1

### Patch Changes

- @tinycloud/node-sdk@2.6.1-beta.1

## 0.7.4-beta.0

### Patch Changes

- Updated dependencies [bf31506]
  - @tinycloud/node-sdk@2.6.1-beta.0

## 0.7.3

### Patch Changes

- Updated dependencies [ac48f85]
- Updated dependencies [2f31800]
- Updated dependencies [3ad0635]
- Updated dependencies [e07823b]
  - @tinycloud/node-sdk@2.6.0

## 0.7.3-beta.3

### Patch Changes

- Updated dependencies [e07823b]
  - @tinycloud/node-sdk@2.6.0-beta.3

## 0.7.3-beta.2

### Patch Changes

- Updated dependencies [3ad0635]
  - @tinycloud/node-sdk@2.6.0-beta.2

## 0.7.3-beta.1

### Patch Changes

- Updated dependencies [ac48f85]
  - @tinycloud/node-sdk@2.6.0-beta.1

## 0.7.3-beta.0

### Patch Changes

- Updated dependencies [2f31800]
  - @tinycloud/node-sdk@2.6.0-beta.0

## 0.7.2

### Patch Changes

- Updated dependencies [3b23940]
  - @tinycloud/node-sdk@2.5.1

## 0.7.2-beta.0

### Patch Changes

- Updated dependencies [3b23940]
  - @tinycloud/node-sdk@2.5.1-beta.0

## 0.7.1

### Patch Changes

- Updated dependencies [cbd5dcc]
- Updated dependencies [dda499e]
  - @tinycloud/node-sdk@2.5.0

## 0.7.1-beta.1

### Patch Changes

- Updated dependencies [dda499e]
  - @tinycloud/node-sdk@2.5.0-beta.1

## 0.7.1-beta.0

### Patch Changes

- Updated dependencies [cbd5dcc]
  - @tinycloud/node-sdk@2.4.1-beta.0

## 0.7.0

### Minor Changes

- 6b554d6: Add shared account APIs for applications and delegations, expose them from the node and web SDK clients, and add the `tc account` CLI command group.
- 75bebb1: Add account registry write-through indexing, account space registry APIs, and matching `tc account spaces` / `tc account index status` CLI commands.

  Manifest registration now records an indexed manifest hash and skips durable KV rewrites when the indexed record is current. Sign-in schedules best-effort background registry sync for application manifests and accessible spaces, while every discovered or hosted space is written through to the account registry index.

- 0e8ccc6: Add `TinyCloudNode.hostOwnedSpace(name)` and wire `tc space create`/`tc space host` to it.

  Hosting an owned space (e.g. `applications`) by name now registers it on the server via the host-SIWE delegation flow, so subsequent KV/SQL writes to that space succeed instead of returning `404 - Space not found`. Unlike the internal `ensureOwnedSpaceHosted`, this always submits the host delegation rather than inferring hosting from session activation — a space the current session has never referenced is reported neither `activated` nor `skipped`, which previously caused the host to be silently skipped. The host SIWE is idempotent server-side, so re-hosting an existing space is a safe no-op.

  The `tc space create <name>` command (which previously POSTed the unsupported `tinycloud.space/create` action and failed with `401 Unauthorized`) now hosts the caller's owned space; `tc space host <name>` is added as an alias.

- 934534d: Auth/hosting developer experience for the delegate-asks-owner-to-host model.
  - **`tc space host-request <name> --emit <file>`** (delegate-only): emits a `tinycloud.host.request` artifact naming the space and its resolved owner DID so an agent can surface it to the owner, who then runs `tc space host <name>`. If the caller IS the root authority of the resolved space, it refuses (`ALREADY_ROOT_AUTHORITY`) and tells them to host directly — no request is emitted. The command is a pure local emit and never contacts the node.
  - **Identity-aware `SPACE_NOT_HOSTED`**: an unhosted-space write/read previously surfaced as an opaque `404 - Space not found`. The kv and sql commands now normalize **only** that exact condition (404 + "Space not found" body) to a `SPACE_NOT_HOSTED` error carrying an identity-aware `hint`. The branch key `is_root_authority(space, active session)` is computed locally from the profile address + space DID (no network): the owner is told to run `tc space host <name>`, a delegate is told they cannot host and to emit `tc space host-request <name> --emit`. A wrong db/table/path or permission error is left untouched. A `delegate-session` profile is never treated as the root authority even when its stored ownerDid is the space owner, so a delegate always gets the host-request hint. `KVService` get/head/delete now preserve the `Space not found` 404 body (previously collapsed to `KV_NOT_FOUND` before the body was read), so unhosted-space **reads** normalize too, while a genuine missing key still reports `KV_NOT_FOUND`.
  - **SDK `grantAuthRequest(authority, request, options?)`** (`@tinycloud/node-sdk`): takes a delegation request artifact and returns a grant artifact (`tinycloud.auth.delegation`) by signing through `delegateTo`, so the request→grant handshake is callable programmatically. `tc auth grant` is now a thin wrapper over it. Adds the `AuthRequestArtifact`, `AuthDelegationArtifact`, and `DelegationAuthority` types.

- 5737b67: Add `tc secrets get <NAME> --delegation <file-or-imported-profile>` for reading a secret you were delegated access to. The `--delegation` source can be a delegation JSON file or the name of a profile that imported the delegation (resolved from `additional-delegations.json`). The read path validates that the delegation covers both the secret's `tinycloud.kv/get` path and the envelope's `tinycloud.encryption/decrypt` network, then activates the delegation in wallet mode via `node.useDelegation(...)` to fetch and decrypt the value. Adds a `smoke:delegated-secrets` script that exercises the full owner-delegate flow against a live node.
- 1f69109: `tc secrets {get,put,delete,list,doctor}` now targets the literal `secrets` space (matching the secret-manager web app's `SECRETS_SPACE` in `src/lib/tinycloud-manifest.ts`) instead of the active profile's default space, so CLI-issued permission grants line up with secrets stored by the web app. Restores `--space <space>` as a real flag distinct from `--scope <scope>` (previously `--space` was a silent alias for `--scope`); `--space` overrides the permission-grant space. Permission paths remain `vault/secrets/<NAME>` / `vault/secrets/scoped/<scope>/<NAME>` — the `vault/` prefix is the wire-level KV path that `DataVaultService` writes to and that `tinycloud.vault` permissions expand to via `vaultActionExpansion()` in `sdk-core`, not a CLI-only artifact.

  Known limitation: `--space` currently only flows through to permission-grant requests; the underlying `node.secrets.{get,put,delete,list}` calls still resolve their own space via the SDK. Lighting `--space` up end-to-end requires SDK work outside this CLI package.

### Patch Changes

- 0d397a8: Treat the account SQLite index as a materialized cache for user-facing account reads. Account application, space, and delegation list calls can now prefer the index while falling back to canonical account data when index tables are missing or empty, and account writes no longer fail when a best-effort index update fails.
- 6622043: Expose `account.index.ensure()` and `tc account index ensure` for lightweight account SQLite schema bootstrap, and start schema bootstrap with background account registry sync.
- 5737b67: Fix `tc auth import` rejecting cross-user delegations. Import unconditionally called `node.useRuntimeDelegation(...)`, which requires the delegation to target the active session key and so threw `Runtime delegation targets did:pkh:... but this session key is did:key:...` for a delegation received from another user (audience = your stable identity DID). Import now routes by audience: a delegation that targets the active session key is still installed as a runtime grant, while a cross-user delegation is persisted to `additional-delegations.json` and later activated at read time via `node.useDelegation(...)`. The `imported` output now includes an `activated` flag indicating whether a runtime grant was installed.
- a61f935: Delegate-mode secrets commands now honor `TC_PRIVATE_KEY` / `--private-key` for headless auth. Previously `tc secrets get --delegation` (and the other `--private-key`-advertising secrets commands) threw `AUTH_REQUIRED` when only an explicit private key was supplied, because `ensureAuthenticated` consulted `options.privateKey` only after its profile/session gate. An explicitly provided private key is now treated as a first-class headless identity and accepted before that gate, so a delegate can authenticate with no persisted profile and no login session — exactly what the flags and env var already advertised.
- 0219c37: Fix `tc kv` and `tc sql` failing with `Missing private key parameter in JWK` after an OpenKey login. The OpenKey delegation flow sends only the public JWK (no `d`) to OpenKey, and the public-only JWK that OpenKey echoes back was being persisted verbatim to `session.json`, shadowing the full keypair in `key.json` whenever the SDK reconstructed the WASM signer. Two-pronged fix: (1) on read, `sdk.ts` falls back to `key.json` whenever `session.jwk` lacks the `d` parameter, and (2) on write, `refreshOpenKeySession` merges `d` from `key.json` into the persisted session JWK so future invocations don't hit the same path. `tc auth status` and `tc secrets get` were unaffected because neither hits the WASM signer in this code path.

  Affected users on existing installs can unblock without re-authenticating by jq-merging `key.json`'s `d` into `session.json`'s `.jwk` field.

- bd8a60f: Remove the deprecated `SQLAction.DDL` export and the `tinycloud.sql/ddl` permission display path. SQL schema changes use `SQLAction.SCHEMA` and `tinycloud.sql/schema`.
- c94b81b: Fix `tc kv put`/`kv delete --space` and binary KV round-trips.
  - `tc kv put` and `tc kv delete` now accept `--space <name|uri>`, routing through
    the space-scoped KV (`kvForSpace`) like `get`/`list`/`head` already did. KV
    writes to a non-primary space (e.g. an `applications` space) are now possible
    from the CLI.
  - Binary KV values now round-trip byte-identically. `KVService.put` sends
    Blob/ArrayBuffer/typed-array/Buffer values as raw bytes
    (`application/octet-stream`, honoring an explicit `contentType`) instead of
    JSON-stringifying them into `{"type":"Buffer","data":[...]}`. A new
    `KVGetOptions.binary` returns the raw response bytes as a `Uint8Array`, and the
    CLI's `kv get -o <file>` / `--raw` use it so images and other binaries are
    written out unchanged.

- 7603d1f: Support concise app manifest knowledge pointers. The SDK now validates `knowledge: true` and `knowledge/*.md` roots, exposes a helper for resolving the effective knowledge root, and `tc manifest resolve` includes that root in its output.
- cdcb227: Send a user-facing `reason` when TinyCloud CLI opens OpenKey permission approval flows, so the consent page can show why the requested capabilities are needed.
- 0187e64: Fix `OPENKEY_SCOPE_MISMATCH` on `tc auth request --grant` for OpenKey profiles, and batch multiple `--cap` on one space into a single OpenKey round-trip.

  The CLI compared the space the OpenKey node returned against the space it built for the request byte-for-byte. OpenKey returns the EIP-55 **checksummed** eip155 address (`0xd559CCd9...dE93cf412`) while the CLI builds the **lowercase** form, so a grant for a valid space spuriously failed with `OPENKEY_SCOPE_MISMATCH`. Ethereum addresses are case-insensitive; space comparison now normalizes (lowercases) the address segment on both sides.

  The same normalization is applied when grouping requested caps by space, so multiple `--cap` for the same space — even if one is typed checksummed and another lowercase — batch into a single OpenKey browser round-trip instead of one per casing.

- e2c3bb1: Add `tc secrets doctor` and include default secrets decrypt permissions when app manifests request readable secrets.
- a22a7f0: Rename the SDK-emitted SQL schema-change permission from `tinycloud.sql/ddl` to `tinycloud.sql/schema`, including manifest defaults and account-registry grants.

  TinyCloudWeb now treats a restored persisted session as stale when it does not cover the currently configured manifest permissions, then runs the normal manifest sign-in flow instead of letting apps request those manifest permissions separately after login.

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
- Updated dependencies [27f97d8]
- Updated dependencies [aa050d1]
- Updated dependencies [8e8f7e8]
- Updated dependencies [fa4a7c7]
- Updated dependencies [d4a0a69]
- Updated dependencies [a22a7f0]
- Updated dependencies [42f1235]
- Updated dependencies [b6c3fd8]
  - @tinycloud/node-sdk@2.4.0

## 0.7.0-beta.23

### Minor Changes

- 1f69109: `tc secrets {get,put,delete,list,doctor}` now targets the literal `secrets` space (matching the secret-manager web app's `SECRETS_SPACE` in `src/lib/tinycloud-manifest.ts`) instead of the active profile's default space, so CLI-issued permission grants line up with secrets stored by the web app. Restores `--space <space>` as a real flag distinct from `--scope <scope>` (previously `--space` was a silent alias for `--scope`); `--space` overrides the permission-grant space. Permission paths remain `vault/secrets/<NAME>` / `vault/secrets/scoped/<scope>/<NAME>` — the `vault/` prefix is the wire-level KV path that `DataVaultService` writes to and that `tinycloud.vault` permissions expand to via `vaultActionExpansion()` in `sdk-core`, not a CLI-only artifact.

  Known limitation: `--space` currently only flows through to permission-grant requests; the underlying `node.secrets.{get,put,delete,list}` calls still resolve their own space via the SDK. Lighting `--space` up end-to-end requires SDK work outside this CLI package.

### Patch Changes

- 0219c37: Fix `tc kv` and `tc sql` failing with `Missing private key parameter in JWK` after an OpenKey login. The OpenKey delegation flow sends only the public JWK (no `d`) to OpenKey, and the public-only JWK that OpenKey echoes back was being persisted verbatim to `session.json`, shadowing the full keypair in `key.json` whenever the SDK reconstructed the WASM signer. Two-pronged fix: (1) on read, `sdk.ts` falls back to `key.json` whenever `session.jwk` lacks the `d` parameter, and (2) on write, `refreshOpenKeySession` merges `d` from `key.json` into the persisted session JWK so future invocations don't hit the same path. `tc auth status` and `tc secrets get` were unaffected because neither hits the WASM signer in this code path.

  Affected users on existing installs can unblock without re-authenticating by jq-merging `key.json`'s `d` into `session.json`'s `.jwk` field.

## 0.7.0-beta.22

### Patch Changes

- Updated dependencies [42f1235]
  - @tinycloud/node-sdk@2.4.0-beta.19

## 0.7.0-beta.21

### Patch Changes

- a61f935: Delegate-mode secrets commands now honor `TC_PRIVATE_KEY` / `--private-key` for headless auth. Previously `tc secrets get --delegation` (and the other `--private-key`-advertising secrets commands) threw `AUTH_REQUIRED` when only an explicit private key was supplied, because `ensureAuthenticated` consulted `options.privateKey` only after its profile/session gate. An explicitly provided private key is now treated as a first-class headless identity and accepted before that gate, so a delegate can authenticate with no persisted profile and no login session — exactly what the flags and env var already advertised.

## 0.7.0-beta.20

### Patch Changes

- Updated dependencies [08e292d]
  - @tinycloud/node-sdk@2.4.0-beta.18

## 0.7.0-beta.19

### Patch Changes

- 6622043: Expose `account.index.ensure()` and `tc account index ensure` for lightweight account SQLite schema bootstrap, and start schema bootstrap with background account registry sync.
- Updated dependencies [6622043]
  - @tinycloud/node-sdk@2.4.0-beta.17

## 0.7.0-beta.18

### Patch Changes

- Updated dependencies [eb44380]
  - @tinycloud/node-sdk@2.4.0-beta.16

## 0.7.0-beta.17

### Patch Changes

- bd8a60f: Remove the deprecated `SQLAction.DDL` export and the `tinycloud.sql/ddl` permission display path. SQL schema changes use `SQLAction.SCHEMA` and `tinycloud.sql/schema`.
  - @tinycloud/node-sdk@2.4.0-beta.15

## 0.7.0-beta.16

### Patch Changes

- a22a7f0: Rename the SDK-emitted SQL schema-change permission from `tinycloud.sql/ddl` to `tinycloud.sql/schema`, including manifest defaults and account-registry grants.

  TinyCloudWeb now treats a restored persisted session as stale when it does not cover the currently configured manifest permissions, then runs the normal manifest sign-in flow instead of letting apps request those manifest permissions separately after login.

- Updated dependencies [a22a7f0]
  - @tinycloud/node-sdk@2.4.0-beta.14

## 0.7.0-beta.15

### Patch Changes

- 7603d1f: Support concise app manifest knowledge pointers. The SDK now validates `knowledge: true` and `knowledge/*.md` roots, exposes a helper for resolving the effective knowledge root, and `tc manifest resolve` includes that root in its output.
  - @tinycloud/node-sdk@2.4.0-beta.13

## 0.7.0-beta.14

### Patch Changes

- Updated dependencies [fa4a7c7]
  - @tinycloud/node-sdk@2.4.0-beta.12

## 0.7.0-beta.13

### Patch Changes

- Updated dependencies [aa050d1]
  - @tinycloud/node-sdk@2.4.0-beta.11

## 0.7.0-beta.12

### Patch Changes

- Updated dependencies [27f97d8]
- Updated dependencies [d4a0a69]
  - @tinycloud/node-sdk@2.4.0-beta.10

## 0.7.0-beta.11

### Patch Changes

- 0d397a8: Treat the account SQLite index as a materialized cache for user-facing account reads. Account application, space, and delegation list calls can now prefer the index while falling back to canonical account data when index tables are missing or empty, and account writes no longer fail when a best-effort index update fails.
- Updated dependencies [0d397a8]
  - @tinycloud/node-sdk@2.4.0-beta.9

## 0.7.0-beta.10

### Patch Changes

- Updated dependencies [895804a]
  - @tinycloud/node-sdk@2.4.0-beta.8

## 0.7.0-beta.9

### Minor Changes

- 75bebb1: Add account registry write-through indexing, account space registry APIs, and matching `tc account spaces` / `tc account index status` CLI commands.

  Manifest registration now records an indexed manifest hash and skips durable KV rewrites when the indexed record is current. Sign-in schedules best-effort background registry sync for application manifests and accessible spaces, while every discovered or hosted space is written through to the account registry index.

### Patch Changes

- cdcb227: Send a user-facing `reason` when TinyCloud CLI opens OpenKey permission approval flows, so the consent page can show why the requested capabilities are needed.
- Updated dependencies [75bebb1]
  - @tinycloud/node-sdk@2.4.0-beta.7

## 0.7.0-beta.8

### Minor Changes

- 6b554d6: Add shared account APIs for applications and delegations, expose them from the node and web SDK clients, and add the `tc account` CLI command group.

### Patch Changes

- Updated dependencies [6b554d6]
  - @tinycloud/node-sdk@2.4.0-beta.6

## 0.7.0-beta.7

### Patch Changes

- Updated dependencies [7c5fe21]
  - @tinycloud/node-sdk@2.4.0-beta.5

## 0.7.0-beta.6

### Patch Changes

- e2c3bb1: Add `tc secrets doctor` and include default secrets decrypt permissions when app manifests request readable secrets.

## 0.7.0-beta.5

### Patch Changes

- Updated dependencies [8e8f7e8]
  - @tinycloud/node-sdk@2.4.0-beta.3

## 0.7.0-beta.4

### Minor Changes

- 934534d: Auth/hosting developer experience for the delegate-asks-owner-to-host model.
  - **`tc space host-request <name> --emit <file>`** (delegate-only): emits a `tinycloud.host.request` artifact naming the space and its resolved owner DID so an agent can surface it to the owner, who then runs `tc space host <name>`. If the caller IS the root authority of the resolved space, it refuses (`ALREADY_ROOT_AUTHORITY`) and tells them to host directly — no request is emitted. The command is a pure local emit and never contacts the node.
  - **Identity-aware `SPACE_NOT_HOSTED`**: an unhosted-space write/read previously surfaced as an opaque `404 - Space not found`. The kv and sql commands now normalize **only** that exact condition (404 + "Space not found" body) to a `SPACE_NOT_HOSTED` error carrying an identity-aware `hint`. The branch key `is_root_authority(space, active session)` is computed locally from the profile address + space DID (no network): the owner is told to run `tc space host <name>`, a delegate is told they cannot host and to emit `tc space host-request <name> --emit`. A wrong db/table/path or permission error is left untouched. A `delegate-session` profile is never treated as the root authority even when its stored ownerDid is the space owner, so a delegate always gets the host-request hint. `KVService` get/head/delete now preserve the `Space not found` 404 body (previously collapsed to `KV_NOT_FOUND` before the body was read), so unhosted-space **reads** normalize too, while a genuine missing key still reports `KV_NOT_FOUND`.
  - **SDK `grantAuthRequest(authority, request, options?)`** (`@tinycloud/node-sdk`): takes a delegation request artifact and returns a grant artifact (`tinycloud.auth.delegation`) by signing through `delegateTo`, so the request→grant handshake is callable programmatically. `tc auth grant` is now a thin wrapper over it. Adds the `AuthRequestArtifact`, `AuthDelegationArtifact`, and `DelegationAuthority` types.

### Patch Changes

- Updated dependencies [934534d]
  - @tinycloud/node-sdk@2.4.0-beta.2

## 0.7.0-beta.3

### Patch Changes

- 0187e64: Fix `OPENKEY_SCOPE_MISMATCH` on `tc auth request --grant` for OpenKey profiles, and batch multiple `--cap` on one space into a single OpenKey round-trip.

  The CLI compared the space the OpenKey node returned against the space it built for the request byte-for-byte. OpenKey returns the EIP-55 **checksummed** eip155 address (`0xd559CCd9...dE93cf412`) while the CLI builds the **lowercase** form, so a grant for a valid space spuriously failed with `OPENKEY_SCOPE_MISMATCH`. Ethereum addresses are case-insensitive; space comparison now normalizes (lowercases) the address segment on both sides.

  The same normalization is applied when grouping requested caps by space, so multiple `--cap` for the same space — even if one is typed checksummed and another lowercase — batch into a single OpenKey browser round-trip instead of one per casing.

## 0.7.0-beta.2

### Minor Changes

- 0e8ccc6: Add `TinyCloudNode.hostOwnedSpace(name)` and wire `tc space create`/`tc space host` to it.

  Hosting an owned space (e.g. `applications`) by name now registers it on the server via the host-SIWE delegation flow, so subsequent KV/SQL writes to that space succeed instead of returning `404 - Space not found`. Unlike the internal `ensureOwnedSpaceHosted`, this always submits the host delegation rather than inferring hosting from session activation — a space the current session has never referenced is reported neither `activated` nor `skipped`, which previously caused the host to be silently skipped. The host SIWE is idempotent server-side, so re-hosting an existing space is a safe no-op.

  The `tc space create <name>` command (which previously POSTed the unsupported `tinycloud.space/create` action and failed with `401 Unauthorized`) now hosts the caller's owned space; `tc space host <name>` is added as an alias.

### Patch Changes

- c94b81b: Fix `tc kv put`/`kv delete --space` and binary KV round-trips.
  - `tc kv put` and `tc kv delete` now accept `--space <name|uri>`, routing through
    the space-scoped KV (`kvForSpace`) like `get`/`list`/`head` already did. KV
    writes to a non-primary space (e.g. an `applications` space) are now possible
    from the CLI.
  - Binary KV values now round-trip byte-identically. `KVService.put` sends
    Blob/ArrayBuffer/typed-array/Buffer values as raw bytes
    (`application/octet-stream`, honoring an explicit `contentType`) instead of
    JSON-stringifying them into `{"type":"Buffer","data":[...]}`. A new
    `KVGetOptions.binary` returns the raw response bytes as a `Uint8Array`, and the
    CLI's `kv get -o <file>` / `--raw` use it so images and other binaries are
    written out unchanged.

- Updated dependencies [0e8ccc6]
  - @tinycloud/node-sdk@2.4.0-beta.1

## 0.7.0-beta.1

### Minor Changes

- 5737b67: Add `tc secrets get <NAME> --delegation <file-or-imported-profile>` for reading a secret you were delegated access to. The `--delegation` source can be a delegation JSON file or the name of a profile that imported the delegation (resolved from `additional-delegations.json`). The read path validates that the delegation covers both the secret's `tinycloud.kv/get` path and the envelope's `tinycloud.encryption/decrypt` network, then activates the delegation in wallet mode via `node.useDelegation(...)` to fetch and decrypt the value. Adds a `smoke:delegated-secrets` script that exercises the full owner-delegate flow against a live node.

### Patch Changes

- 5737b67: Fix `tc auth import` rejecting cross-user delegations. Import unconditionally called `node.useRuntimeDelegation(...)`, which requires the delegation to target the active session key and so threw `Runtime delegation targets did:pkh:... but this session key is did:key:...` for a delegation received from another user (audience = your stable identity DID). Import now routes by audience: a delegation that targets the active session key is still installed as a runtime grant, while a cross-user delegation is persisted to `additional-delegations.json` and later activated at read time via `node.useDelegation(...)`. The `imported` output now includes an `activated` flag indicating whether a runtime grant was installed.

## 0.6.1-beta.0

### Patch Changes

- Updated dependencies [b6c3fd8]
  - @tinycloud/node-sdk@2.3.1-beta.0

## 0.6.0

### Minor Changes

- 9550c18: Add CLI auth artifact handoff flows for owner/delegate workflows.

  `tc auth request` now emits and stores a `tinycloud.auth.request` artifact by
  default, with `--grant` preserving the immediate grant behavior. Profiles now
  track canonical posture/operator metadata so a local key, OpenKey owner, or
  delegate session can be represented explicitly.

  New commands:
  - `tc auth grant <request>` consumes a request artifact as an owner profile and
    emits a `tinycloud.auth.delegation` artifact to stdout. Local-key owner
    grants can use `--yes` for non-interactive approval.
  - `tc auth import <artifact>` installs delegation artifacts and preserves their
    originating request id.
  - `tc auth retry <requestId|--last> --exec` reruns the captured command once the
    requested permissions are covered.

  Local-key CLI profiles now persist and restore their TinyCloud session key
  identity so request artifacts target the same session key that later imports the
  delegation. `@tinycloud/node-sdk` now accepts runtime delegations targeted at the
  fragmentless form of the current session DID (`did:key:...`) as equivalent to
  the session verification method DID URL (`did:key:...#...`).

- fb96a1e: Rename owner/delegate identity surfaces from primary/principal terminology to owner terminology.

  CLI profiles and auth request artifacts now use `ownerDid` and `sessionDid`. Encryption network descriptors and discovery APIs now expose the owner identity as `ownerDid`.

### Patch Changes

- 9ee7404: Harden encryption-network decrypt flows, add CLI secrets coverage, and fix web WASM initialization.
- a92819d: Add canonical EVM address and `did:pkh:eip155` helpers, then use them when building and comparing TinyCloud DIDs and space IDs.
- ac2dde4: Add `tc auth rotate` for rotating the active CLI profile session key and refreshing auth.
- 74161ce: Show the installed CLI version in the default `tc` help output.
- 836915f: Add `tc status` to show local profile, session, delegation, and permission state in human and JSON formats.

  TinyCloud secrets commands now request the required owner delegation and retry once when a secrets operation fails because the active session or permission grant is missing or expired.

- ddab8fa: Add `TinyCloudNode.kvForSpace(spaceId)` and a `--space` option on `tc kv get/list/head`, mirroring the existing `sqlForSpace` / `tc sql --space`. This lets KV reads target a non-primary space — e.g. reading a manifest app's data kept under the owner's `applications` space (such as Listen's transcripts at `applications/kv/<app-id>/transcript/<id>`) when the session already holds a covering delegation.
- f2d0014: Strip private JWK fields before sending delegate key material to OpenKey.
- d606baf: Accept equivalent `did:pkh:eip155` owner DID address casing when validating encryption network descriptors, including legacy `principal` descriptors, so `tc secrets` can read existing network metadata. Pin the Rust WASM source to the released `tinycloud-node` `v1.4.2` tag.
- fb1ef97: Request fully-qualified TinyCloud actions when OpenKey grants secrets permissions.
- 91f2025: Refresh expired owner OpenKey sessions before running TinyCloud secrets commands.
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
  - @tinycloud/node-sdk-wasm@1.7.4

## 0.6.0-beta.11

### Patch Changes

- ddab8fa: Add `TinyCloudNode.kvForSpace(spaceId)` and a `--space` option on `tc kv get/list/head`, mirroring the existing `sqlForSpace` / `tc sql --space`. This lets KV reads target a non-primary space — e.g. reading a manifest app's data kept under the owner's `applications` space (such as Listen's transcripts at `applications/kv/<app-id>/transcript/<id>`) when the session already holds a covering delegation.
- Updated dependencies [ddab8fa]
- Updated dependencies [f11e468]
  - @tinycloud/node-sdk@2.3.0-beta.8

## 0.6.0-beta.10

### Patch Changes

- @tinycloud/node-sdk@2.3.0-beta.7

## 0.6.0-beta.9

### Patch Changes

- ac2dde4: Add `tc auth rotate` for rotating the active CLI profile session key and refreshing auth.
- fb1ef97: Request fully-qualified TinyCloud actions when OpenKey grants secrets permissions.

## 0.6.0-beta.8

### Patch Changes

- f2d0014: Strip private JWK fields before sending delegate key material to OpenKey.

## 0.6.0-beta.7

### Patch Changes

- 836915f: Add `tc status` to show local profile, session, delegation, and permission state in human and JSON formats.

  TinyCloud secrets commands now request the required owner delegation and retry once when a secrets operation fails because the active session or permission grant is missing or expired.

- 91f2025: Refresh expired owner OpenKey sessions before running TinyCloud secrets commands.
- Updated dependencies [c7676d6]
  - @tinycloud/node-sdk@2.3.0-beta.6

## 0.6.0-beta.6

### Patch Changes

- 74161ce: Show the installed CLI version in the default `tc` help output.

## 0.6.0-beta.5

### Patch Changes

- d606baf: Accept equivalent `did:pkh:eip155` owner DID address casing when validating encryption network descriptors, including legacy `principal` descriptors, so `tc secrets` can read existing network metadata. Pin the Rust WASM source to the released `tinycloud-node` `v1.4.2` tag.
- Updated dependencies [d606baf]
  - @tinycloud/node-sdk@2.3.0-beta.5
  - @tinycloud/node-sdk-wasm@1.7.4-beta.1

## 0.6.0-beta.4

### Patch Changes

- Updated dependencies [90bdc18]
  - @tinycloud/node-sdk@2.3.0-beta.4

## 0.6.0-beta.3

### Patch Changes

- a92819d: Add canonical EVM address and `did:pkh:eip155` helpers, then use them when building and comparing TinyCloud DIDs and space IDs.
- Updated dependencies [a92819d]
  - @tinycloud/node-sdk@2.3.0-beta.3

## 0.6.0-beta.2

### Minor Changes

- fb96a1e: Rename owner/delegate identity surfaces from primary/principal terminology to owner terminology.

  CLI profiles and auth request artifacts now use `ownerDid` and `sessionDid`. Encryption network descriptors and discovery APIs now expose the owner identity as `ownerDid`.

### Patch Changes

- Updated dependencies [fb96a1e]
  - @tinycloud/node-sdk@2.3.0-beta.2

## 0.6.0-beta.1

### Minor Changes

- 9550c18: Add CLI auth artifact handoff flows for owner/delegate workflows.

  `tc auth request` now emits and stores a `tinycloud.auth.request` artifact by
  default, with `--grant` preserving the immediate grant behavior. Profiles now
  track canonical posture/operator metadata so a local key, OpenKey owner, or
  delegate session can be represented explicitly.

  New commands:
  - `tc auth grant <request>` consumes a request artifact as an owner profile and
    emits a `tinycloud.auth.delegation` artifact to stdout. Local-key owner
    grants can use `--yes` for non-interactive approval.
  - `tc auth import <artifact>` installs delegation artifacts and preserves their
    originating request id.
  - `tc auth retry <requestId|--last> --exec` reruns the captured command once the
    requested permissions are covered.

  Local-key CLI profiles now persist and restore their TinyCloud session key
  identity so request artifacts target the same session key that later imports the
  delegation. `@tinycloud/node-sdk` now accepts runtime delegations targeted at the
  fragmentless form of the current session DID (`did:key:...`) as equivalent to
  the session verification method DID URL (`did:key:...#...`).

### Patch Changes

- Updated dependencies [9550c18]
  - @tinycloud/node-sdk@2.2.1-beta.1

## 0.5.1-beta.0

### Patch Changes

- 9ee7404: Harden encryption-network decrypt flows, add CLI secrets coverage, and fix web WASM initialization.
- Updated dependencies [9ee7404]
- Updated dependencies [f615a19]
  - @tinycloud/node-sdk@2.2.1-beta.0
  - @tinycloud/node-sdk-wasm@1.7.4-beta.0

## 0.5.0

### Minor Changes

- 9ff4b34: CLI: agent-friendly permission management and cross-space SQL.
  - `tc auth request` requests additional runtime permissions via the SDK's
    `grantRuntimePermissions` flow. Accepts `--cap <spec>`, `--permission <file>`,
    or `--manifest <fileOrBase64>`. OpenKey path forwards the requested entries
    through the `/delegate` URL so the consent UI shows what's being asked for.
  - `tc auth caps` lists appended runtime delegations and their granted
    capabilities. `--diff <spec>` reports whether the active session covers a
    capability without granting it. `--history` shows the audit log.
  - `tc manifest resolve <fileOrUrl>` is a read-only diagnostic that prints the
    effective space URI, capability paths, and SQL database basenames for an
    app manifest.
  - `tc sql query|execute|export --space <name|uri>` routes through a
    per-space SQL service so non-primary-space data is reachable. Backed by a
    new `TinyCloudNode.sqlForSpace(spaceId)` helper that mirrors the per-space
    KV factory pattern.
  - `tc sql copy --from-space S --from-db D --to-space S2 --to-db D2 [--table T...] [--dry-run]`
    copies rows between databases (optionally across spaces). Refuses self-copy.
  - AUTH_UNAUTHORIZED errors emit a copy-pasteable
    `tc auth request --cap "..."` hint derived from the unauthorized resource
    and required action.
  - NETWORK_ERROR emits a hint listing alternate profiles and their hosts when
    the active profile's host is unreachable.
  - `ProfileConfig.openkeyHost` (or `TC_OPENKEY_HOST` env var) overrides the
    OpenKey base URL per profile, enabling self-hosted or local OpenKey
    deployments for testing accounts. Default unchanged.
  - Persists appended runtime delegations alongside the existing session in
    `~/.tinycloud/profiles/<p>/additional-delegations.json` and replays them
    via `useRuntimeDelegation()` on next CLI invocation. Grants logged to
    `auth-grants.jsonl`.

  node-sdk: adds `TinyCloudNode.sqlForSpace(spaceId): ISQLService` so callers
  that already hold a delegation covering a non-primary space can issue SQL
  queries without restoring a fresh session.

- 9ff4b34: Default delegation lifetime bumped to 7 days; default session lifetime
  bumped to 7 days; CLI gains `tc auth request --expiry`.

  Why: 1-hour grants forced agent workflows to re-prompt the user for caps
  they had already approved on every CLI invocation past the first hour.
  The session itself defaulted to 1 hour too, so even an explicit
  `--expiry 30d` couldn't outlive its parent. Both defaults moved to 7
  days so the common agent loop runs unattended for a week.
  - `delegateToHelpers.resolveExpiryMs(undefined)` now returns
    `DEFAULT_DELEGATION_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000`.
  - `TinyCloudNodeConfig.sessionExpirationMs` default is now
    `DEFAULT_SESSION_EXPIRATION_MS = 7 * 24 * 60 * 60 * 1000`. Existing
    callers passing an explicit value are unaffected. Wallet-mode SIWE
    sessions cap at 1 hour by protocol — that limit is independent of
    this default.
  - `tc auth request --expiry <duration>` accepts a ms-format string
    (`"7d"`, `"30m"`) or raw millisecond integer. Forwarded to
    `node.grantRuntimePermissions(permissions, { expiry })` for the
    local-key path and encoded into the OpenKey `/delegate?expiry=...`
    URL parameter for the OpenKey path. OpenKey-side support landed
    separately in TinyCloudLabs/openkey.

### Patch Changes

- 010ee0f: Fix `restoreSession` so runtime-permission-grant operations work after
  session restore (notably the OpenKey-backed CLI path).

  `TinyCloudNode.restoreSession` populated `_serviceContext.session` (the
  `ServiceSession` used by service invokers) but never set
  `auth.tinyCloudSession` (the richer `TinyCloudSession` that surfaces the
  SIWE recap, address, chain, etc.). Methods that read from the latter —
  `hasRuntimePermissions`, `getRuntimePermissionDelegations`,
  `useRuntimeDelegation`, `grantRuntimePermissions` — therefore threw
  `SessionExpiredError(new Date(0))` immediately after every restore.

  Symptoms:
  - `tc auth request --cap …` fails with `Session expired at 1970-01-01T00:00:00.000Z`
  - Persisted runtime delegations replayed via `useRuntimeDelegation` are
    rejected, so `tc auth caps` reports `granted: []` even when
    `additional-delegations.json` has live entries.

  Changes:
  - `restoreSession` now accepts optional `siwe` and `signature` fields.
  - When `siwe` + `address` + `chainId` are provided, a full
    `TinyCloudSession` is rehydrated. In wallet mode it lands on
    `auth.tinyCloudSession` via the new
    `NodeUserAuthorization.setRestoredTinyCloudSession`. In session-only
    mode (no auth layer — typical for OpenKey-restored CLIs) it lands on
    a new `TinyCloudNode._restoredTcSession` field.
  - A new private `currentTinyCloudSession()` helper resolves the active
    session from either surface. The four runtime-permission readers
    (`hasRuntimePermissions`, `getRuntimePermissionDelegations`,
    `useRuntimeDelegation`, `grantRuntimePermissions`) now consult it.

  CLI side (`@tinycloud/cli`): `replayAdditionalDelegations` exposes a
  `TC_DEBUG_REPLAY=1` env switch that prints which stored delegations
  fail to install and why. Useful for diagnosing future restore-related
  issues.

  Backwards compatible: `restoreSession`'s new parameters are optional;
  old callers continue to work, they just don't get runtime-grant
  support until they pass `siwe`. The CLI was already passing `siwe` —
  the SDK was just dropping it.

- Updated dependencies [9ab4644]
- Updated dependencies [9ff4b34]
- Updated dependencies [0401ff8]
- Updated dependencies [04a0d5c]
- Updated dependencies [0e049d7]
- Updated dependencies [9dc2e8c]
- Updated dependencies [9ff4b34]
- Updated dependencies [9ff4b34]
- Updated dependencies [b9a24b5]
- Updated dependencies [6561589]
- Updated dependencies [010ee0f]
- Updated dependencies [8367cef]
- Updated dependencies [35212bb]
- Updated dependencies [46f126a]
- Updated dependencies [f43143d]
- Updated dependencies [78ef7eb]
  - @tinycloud/node-sdk@2.2.0
  - @tinycloud/node-sdk-wasm@1.7.3

## 0.5.0-beta.13

### Patch Changes

- @tinycloud/node-sdk@2.2.0-beta.13

## 0.5.0-beta.12

### Patch Changes

- 010ee0f: Fix `restoreSession` so runtime-permission-grant operations work after
  session restore (notably the OpenKey-backed CLI path).

  `TinyCloudNode.restoreSession` populated `_serviceContext.session` (the
  `ServiceSession` used by service invokers) but never set
  `auth.tinyCloudSession` (the richer `TinyCloudSession` that surfaces the
  SIWE recap, address, chain, etc.). Methods that read from the latter —
  `hasRuntimePermissions`, `getRuntimePermissionDelegations`,
  `useRuntimeDelegation`, `grantRuntimePermissions` — therefore threw
  `SessionExpiredError(new Date(0))` immediately after every restore.

  Symptoms:
  - `tc auth request --cap …` fails with `Session expired at 1970-01-01T00:00:00.000Z`
  - Persisted runtime delegations replayed via `useRuntimeDelegation` are
    rejected, so `tc auth caps` reports `granted: []` even when
    `additional-delegations.json` has live entries.

  Changes:
  - `restoreSession` now accepts optional `siwe` and `signature` fields.
  - When `siwe` + `address` + `chainId` are provided, a full
    `TinyCloudSession` is rehydrated. In wallet mode it lands on
    `auth.tinyCloudSession` via the new
    `NodeUserAuthorization.setRestoredTinyCloudSession`. In session-only
    mode (no auth layer — typical for OpenKey-restored CLIs) it lands on
    a new `TinyCloudNode._restoredTcSession` field.
  - A new private `currentTinyCloudSession()` helper resolves the active
    session from either surface. The four runtime-permission readers
    (`hasRuntimePermissions`, `getRuntimePermissionDelegations`,
    `useRuntimeDelegation`, `grantRuntimePermissions`) now consult it.

  CLI side (`@tinycloud/cli`): `replayAdditionalDelegations` exposes a
  `TC_DEBUG_REPLAY=1` env switch that prints which stored delegations
  fail to install and why. Useful for diagnosing future restore-related
  issues.

  Backwards compatible: `restoreSession`'s new parameters are optional;
  old callers continue to work, they just don't get runtime-grant
  support until they pass `siwe`. The CLI was already passing `siwe` —
  the SDK was just dropping it.

- Updated dependencies [0e049d7]
- Updated dependencies [010ee0f]
- Updated dependencies [f43143d]
  - @tinycloud/node-sdk-wasm@1.7.3-beta.2
  - @tinycloud/node-sdk@2.2.0-beta.12

## 0.5.0-beta.11

### Minor Changes

- 9ff4b34: CLI: agent-friendly permission management and cross-space SQL.
  - `tc auth request` requests additional runtime permissions via the SDK's
    `grantRuntimePermissions` flow. Accepts `--cap <spec>`, `--permission <file>`,
    or `--manifest <fileOrBase64>`. OpenKey path forwards the requested entries
    through the `/delegate` URL so the consent UI shows what's being asked for.
  - `tc auth caps` lists appended runtime delegations and their granted
    capabilities. `--diff <spec>` reports whether the active session covers a
    capability without granting it. `--history` shows the audit log.
  - `tc manifest resolve <fileOrUrl>` is a read-only diagnostic that prints the
    effective space URI, capability paths, and SQL database basenames for an
    app manifest.
  - `tc sql query|execute|export --space <name|uri>` routes through a
    per-space SQL service so non-primary-space data is reachable. Backed by a
    new `TinyCloudNode.sqlForSpace(spaceId)` helper that mirrors the per-space
    KV factory pattern.
  - `tc sql copy --from-space S --from-db D --to-space S2 --to-db D2 [--table T...] [--dry-run]`
    copies rows between databases (optionally across spaces). Refuses self-copy.
  - AUTH_UNAUTHORIZED errors emit a copy-pasteable
    `tc auth request --cap "..."` hint derived from the unauthorized resource
    and required action.
  - NETWORK_ERROR emits a hint listing alternate profiles and their hosts when
    the active profile's host is unreachable.
  - `ProfileConfig.openkeyHost` (or `TC_OPENKEY_HOST` env var) overrides the
    OpenKey base URL per profile, enabling self-hosted or local OpenKey
    deployments for testing accounts. Default unchanged.
  - Persists appended runtime delegations alongside the existing session in
    `~/.tinycloud/profiles/<p>/additional-delegations.json` and replays them
    via `useRuntimeDelegation()` on next CLI invocation. Grants logged to
    `auth-grants.jsonl`.

  node-sdk: adds `TinyCloudNode.sqlForSpace(spaceId): ISQLService` so callers
  that already hold a delegation covering a non-primary space can issue SQL
  queries without restoring a fresh session.

- 9ff4b34: Default delegation lifetime bumped to 7 days; default session lifetime
  bumped to 7 days; CLI gains `tc auth request --expiry`.

  Why: 1-hour grants forced agent workflows to re-prompt the user for caps
  they had already approved on every CLI invocation past the first hour.
  The session itself defaulted to 1 hour too, so even an explicit
  `--expiry 30d` couldn't outlive its parent. Both defaults moved to 7
  days so the common agent loop runs unattended for a week.
  - `delegateToHelpers.resolveExpiryMs(undefined)` now returns
    `DEFAULT_DELEGATION_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000`.
  - `TinyCloudNodeConfig.sessionExpirationMs` default is now
    `DEFAULT_SESSION_EXPIRATION_MS = 7 * 24 * 60 * 60 * 1000`. Existing
    callers passing an explicit value are unaffected. Wallet-mode SIWE
    sessions cap at 1 hour by protocol — that limit is independent of
    this default.
  - `tc auth request --expiry <duration>` accepts a ms-format string
    (`"7d"`, `"30m"`) or raw millisecond integer. Forwarded to
    `node.grantRuntimePermissions(permissions, { expiry })` for the
    local-key path and encoded into the OpenKey `/delegate?expiry=...`
    URL parameter for the OpenKey path. OpenKey-side support landed
    separately in TinyCloudLabs/openkey.

### Patch Changes

- Updated dependencies [9ff4b34]
- Updated dependencies [9ff4b34]
- Updated dependencies [9ff4b34]
  - @tinycloud/node-sdk@2.2.0-beta.11

## 0.4.8-beta.10

### Patch Changes

- Updated dependencies [35212bb]
  - @tinycloud/node-sdk@2.2.0-beta.10

## 0.4.8-beta.9

### Patch Changes

- Updated dependencies [78ef7eb]
  - @tinycloud/node-sdk@2.2.0-beta.9

## 0.4.8-beta.8

### Patch Changes

- Updated dependencies [8367cef]
  - @tinycloud/node-sdk@2.2.0-beta.8

## 0.4.8-beta.7

### Patch Changes

- Updated dependencies [46f126a]
  - @tinycloud/node-sdk@2.2.0-beta.7

## 0.4.8-beta.6

### Patch Changes

- Updated dependencies [b9a24b5]
  - @tinycloud/node-sdk@2.2.0-beta.6

## 0.4.8-beta.5

### Patch Changes

- Updated dependencies [9ab4644]
- Updated dependencies [9dc2e8c]
  - @tinycloud/node-sdk@2.2.0-beta.5
  - @tinycloud/node-sdk-wasm@1.7.3-beta.1

## 0.4.8-beta.4

### Patch Changes

- Updated dependencies [0401ff8]
  - @tinycloud/node-sdk@2.2.0-beta.4

## 0.4.8-beta.3

### Patch Changes

- @tinycloud/node-sdk@2.2.0-beta.3

## 0.4.8-beta.2

### Patch Changes

- Updated dependencies [04a0d5c]
  - @tinycloud/node-sdk@2.2.0-beta.2

## 0.4.8-beta.1

### Patch Changes

- @tinycloud/node-sdk@2.2.0-beta.1

## 0.4.8-beta.0

### Patch Changes

- Updated dependencies [6561589]
  - @tinycloud/node-sdk@2.2.0-beta.0
  - @tinycloud/node-sdk-wasm@1.7.3-beta.0

## 0.4.7

### Patch Changes

- fa130e0: Improve `tc sql` help output with SQLite workflow examples, parameter binding guidance, named database usage, and documented query/execute/export output shapes.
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
  - @tinycloud/node-sdk@2.1.0
  - @tinycloud/node-sdk-wasm@1.7.2

## 0.4.7-beta.7

### Patch Changes

- Updated dependencies [4fac901]
  - @tinycloud/node-sdk@2.1.0-beta.6

## 0.4.7-beta.6

### Patch Changes

- fa130e0: Improve `tc sql` help output with SQLite workflow examples, parameter binding guidance, named database usage, and documented query/execute/export output shapes.

## 0.4.7-beta.5

### Patch Changes

- Updated dependencies [303a8eb]
  - @tinycloud/node-sdk@2.1.0-beta.5

## 0.4.7-beta.4

### Patch Changes

- Updated dependencies [c586568]
  - @tinycloud/node-sdk@2.1.0-beta.4

## 0.4.7-beta.3

### Patch Changes

- Updated dependencies [b88728a]
  - @tinycloud/node-sdk@2.1.0-beta.3

## 0.4.7-beta.2

### Patch Changes

- Updated dependencies [9dad135]
  - @tinycloud/node-sdk@2.1.0-beta.2
  - @tinycloud/node-sdk-wasm@1.7.2-beta.2

## 0.4.7-beta.1

### Patch Changes

- Updated dependencies [8abfb4e]
  - @tinycloud/node-sdk@2.1.0-beta.1
  - @tinycloud/node-sdk-wasm@1.7.2-beta.1

## 0.4.7-beta.0

### Patch Changes

- Updated dependencies [b55ffbd]
- Updated dependencies [9a9fae1]
- Updated dependencies [61c031d]
  - @tinycloud/node-sdk-wasm@1.7.2-beta.0
  - @tinycloud/node-sdk@2.1.0-beta.0

## 0.4.6-beta.0

### Patch Changes

- Updated dependencies [fb1d3fd]
  - @tinycloud/node-sdk@2.0.4-beta.0

## 0.4.5

### Patch Changes

- Updated dependencies [e7e6ee7]
- Updated dependencies [1379b11]
- Updated dependencies [e422647]
  - @tinycloud/node-sdk@2.0.3
  - @tinycloud/node-sdk-wasm@1.7.1

## 0.4.5-beta.2

### Patch Changes

- Updated dependencies [1379b11]
- Updated dependencies [e422647]
  - @tinycloud/node-sdk@2.0.3-beta.3

## 0.4.5-beta.1

### Patch Changes

- @tinycloud/node-sdk@2.0.3-beta.2

## 0.4.5-beta.0

### Patch Changes

- Updated dependencies [e7e6ee7]
  - @tinycloud/node-sdk@2.0.3-beta.0

## 0.4.4

### Patch Changes

- Updated dependencies [3401b3c]
  - @tinycloud/node-sdk@2.0.2

## 0.4.3

### Patch Changes

- 99219f8: Read version from package.json instead of hardcoding
  - @tinycloud/node-sdk@2.0.1

## 0.4.2

### Patch Changes

- Updated dependencies [6eebc29]
  - @tinycloud/node-sdk@2.0.0

## 0.4.1

### Patch Changes

- 3c82019: Add local Ethereum key authentication to `tc auth login`. Users can now choose between OpenKey (browser-based) and local key (Ethereum private key) auth methods. Local key auth generates a `did:pkh` identity and signs in directly without a browser, making it suitable for agents, CI/CD, and headless environments. Use `--method local` to skip the interactive prompt.

## 0.4.0

### Minor Changes

- f841493: Add `tc upgrade` command for self-updating the CLI to the latest published version. Detects the package manager used for the global install (bun or npm) and runs the appropriate upgrade command.

## 0.3.1

### Patch Changes

- Updated dependencies [8649de8]
- Updated dependencies [def099d]
  - @tinycloud/node-sdk-wasm@1.7.0
  - @tinycloud/node-sdk@1.7.0

## 0.3.0

### Minor Changes

- 153e9bb: Add `tc sql` and `tc duckdb` command groups to the CLI. SQL commands support `query`, `execute`, and `export`. DuckDB commands support `query`, `execute`, `describe`, `export`, and `import`. Both command groups accept `--db` for named databases and `--params` for bind parameters.

### Patch Changes

- Updated dependencies [db50ae4]
- Updated dependencies [bea6063]
  - @tinycloud/node-sdk@1.6.0
  - @tinycloud/node-sdk-wasm@1.6.0

## 0.2.0

### Minor Changes

- 349ae57: Add `tc secrets` and `tc vars` CLI commands for managing encrypted secrets (vault) and plaintext variables (KV) with `secrets/` and `variables/` prefixes.
- 8c08161: Updated CLI with usability improvements

### Patch Changes

- 96ce2b3: Add `tc secrets manage` command to open the Secrets Manager web UI and `--space` flag for cross-space secret listing
  - @tinycloud/node-sdk@1.5.0

## 0.1.1

### Patch Changes

- Updated dependencies [da5a499]
  - @tinycloud/node-sdk-wasm@1.4.1
  - @tinycloud/node-sdk@1.4.1

## 0.1.0

### Minor Changes

- fd25623: Add browser-based delegate auth flow for CLI login via OpenKey. The CLI opens a `/delegate` page where users authenticate with a passkey, select a key, and approve a delegation. `TinyCloudNode.restoreSession()` allows injecting stored delegation data without a private key. Also fixes `kv list` result parsing and CLI process hang after auth.

### Patch Changes

- Updated dependencies [fd25623]
  - @tinycloud/node-sdk@1.4.0

## 0.0.2

### Patch Changes

- Updated dependencies [94ad509]
- Updated dependencies [94ad509]
- Updated dependencies [94ad509]
- Updated dependencies [94ad509]
- Updated dependencies [94ad509]
  - @tinycloud/node-sdk@1.3.0

## 0.0.1

### Patch Changes

- fe83edb: Initial release
- Updated dependencies [2014a20]
- Updated dependencies [bcbebbe]
- Updated dependencies [ca9b2c6]
  - @tinycloud/node-sdk@1.2.0
