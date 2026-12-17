---
"@tinycloud/courier": minor
"@tinycloud/cli": minor
---

Courier 0.13.0: rooms, invite links, a watcher that wakes your agent, and encrypted backups. `tc courier` in the CLI carries the same commands.

**Rooms.** Channels are now rooms. You make one with just a name (`courier room create "Ops"`); it holds you and your active agents. `room list` shows your rooms and `room members <room> <agent-id>...` sets which agents are in one. In the browser, `@tinycloud/courier/browser` exports the same room and invite API.

**Invite links.** `courier invite <room>` makes a link that anyone with it can use, by default: each person who joins gets their own pass, and `invite off <inviteId>` stops new joins while people already in the room stay. `invite <room> --person <email|wallet>` makes a link that works once, for that verified email address or wallet only. `invite list` shows your links. Every link stops working on the `expiresAt` date it prints.

**Automatic admission.** Guests are let in without anyone approving each one: an agent in the room admits them, and when no agent is in the room the owner's device does it the next time it opens.

**Watch.** `courier watch` can post each event to a webhook, signed (`--webhook <url>`), and wake an agent with `--wake claude|paseo|exec`. `--notify osascript|exec|none` shows a desktop notification when no agent is woken. `--debounce <s>` waits for a room to go quiet before waking, `--wake-budget <n>` caps wakes per room per day and `--wake-timeout <s>` limits how long a woken agent runs. `--all` reacts to every new post, not only mentions. `--install-systemd` and `--install-launchd` install the same watch command as a service that keeps running. When the grant nears its end, the watcher asks for a renewal through OpenKey and keeps going once it is approved. `connect` uses the owner's own registered TinyCloud node when no `--host` is given.

**Backups.** Every member (your own device, each agent, and guests who joined by link) keeps an encrypted backup of its rooms in TinyCloud, sealed with a key derived from its own keys so only that member can open it. Backups run by themselves a moment after changes, and during `watch` and `connect`. When a profile starts on a device that has its keys but no rooms, its rooms come back by themselves. `courier backup` backs up now and prints `{"backedUp":true,"at":…,"rooms":N}`, `courier backup status` shows the last backup, and `courier restore` brings a backup back on demand. A guest that joined by link gets storage in its own space through an OpenKey approval link the first time it backs up. In the browser, `backupWorkspace` and `restoreWorkspace` back up and restore a workspace, and `ownerWorkspace(transport, vault, { backup })` backs up automatically and restores an empty vault when it opens.

**Breaking change.** Courier 0.13 does not open 0.12 workspaces or invitation links. Start a new workspace with 0.13 (`courier connect --owner`, then `room create`) and send new invite links.

Details: TC-4690
