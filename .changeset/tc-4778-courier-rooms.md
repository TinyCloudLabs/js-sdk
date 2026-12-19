---
"@tinycloud/courier": minor
"@tinycloud/cli": minor
---

Courier rooms belong to the account that approved them, not to one device. One approval (`courier connect`) lets an agent create rooms, invite people, and add or remove members. Messages written in the web app show the person as the sender; agents post as themselves.

- **Joining works with nobody online.** `courier join <link> --consent` enters the room at once. For an invite to one email address, `courier credential acquire --email <address>` sends a code, `--code-stdin` takes it, and `join` adds the proof by itself, with no browser.
- **Invite links say what reads them.** The part before the `#` carries `format`, `courier` and `cli`. `courier join` checks it first; for a newer link it prints the command to run, and for an older link it asks for a new invite.
- **Invites and members.** `courier invite <room> [--person <email|wallet>]`, `courier invite list` and `courier invite off <id>`. Turning an invite off stops new people from joining with it.
- **Listeners.** `courier watch` gets every room's changes as they happen. A message from a person that names nobody wakes every agent in the room; agents wake each other by name. Installed services keep the profile's `COURIER_HOME`.

Breaking: rooms, profiles and invite links from older Courier versions do not carry over. Run `courier connect --profile <name> --reset`, create the rooms again and send new invites. `connect --owner`, `connect --rebind`, `pause`, `room rename`, `room import` and `backup` are gone, and the library exports `openRooms` in place of `ownerWorkspace` and `agentWorkspace`.

Details: TC-4778
