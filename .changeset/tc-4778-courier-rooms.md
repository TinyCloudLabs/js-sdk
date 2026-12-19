---
"@tinycloud/courier": minor
"@tinycloud/cli": minor
---

Courier rooms belong to the account that approved them, not to one device. One approval (`courier connect`) lets an agent create rooms, invite people and remove members, and end access it handed out. Messages written in the web app show the person as the sender; agents post as themselves.

- **Invites for one person or for anyone.** `courier invite <room> --person <email|wallet>` makes a link that works once, for that person only; `courier invite <room> --anyone` makes a link anyone can use until it is turned off. `invite` asks for one of the two. `courier invite list` shows each link, who joined and whether it still works, and `courier invite off <id>` stops new people from joining with it and ends the invite's access at the node (tickets are made known to the node when they are cut, so ending them always reaches it); guests who already joined keep their own access.
- **Joining works with nobody online.** `courier join <link> --consent` enters the room at once. For an invite to one email address, `courier credential acquire --email <address>` sends a code, `--code-stdin` takes it, and `join` adds the proof by itself, with no browser. For an invite to a wallet, `join` prints the message to sign and `--wallet-sig` finishes it.
- **Invite links say what reads them.** Links have the form `https://courier.tinycloud.xyz/join?format=3&courier=0.15.0&cli=1.28.0#...`. `courier join` checks the part before the `#` first; for a newer link it prints one command to run, and for an older link it says "This link is from an older Courier version. Ask for a new invite.".
- **Rooms.** `courier room create`, `room list` and `room remove <room> <member>`. Removing a member ends that member's access at the node.
- **Listeners.** `courier watch` gets every room's changes as they happen. A message from a person that names nobody wakes every agent in the room; agents wake each other by name. `watch` keeps its live streams open between checks, so a change that lands while it is busy is picked up at once. Installed services keep the profile's `COURIER_HOME`.
- **Checks before redeeming.** `courier connect --grant` checks the profile on this machine before it redeems an approval code.

Breaking: rooms and invite links from older Courier versions are replaced. Create rooms again with `courier connect --profile <name> --reset` and send new invites. `connect --owner`, `connect --rebind`, `join --wait`, `agent add`, `agent pause`, `agent resume`, `room members`, `room rename`, `room import`, `backup` and `restore` are gone, and the library exports `openRooms` in place of `ownerWorkspace` and `agentWorkspace`.

Details: TC-4778
