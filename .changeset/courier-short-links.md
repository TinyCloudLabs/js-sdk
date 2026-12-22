---
"@tinycloud/courier": minor
"@tinycloud/cli": minor
---

Courier's connect and invite links are short enough to read and paste anywhere.
  - **Invite links are at most 200 characters** on the default node, for `--anyone` and for every `--person` invite. They have the form `https://courier.tinycloud.xyz/join?format=4&courier=0.16.0&cli=1.29.0#k=...&t=...&a=...`. The room, its key and the guest's ticket are stored encrypted next to the invite on the account's node, and the link opens them. `courier join` reads the invite once, before it writes a profile.
  - **`courier connect` prints a link of about 120 characters.** It names what Courier asks for (`preset=courier-manager.1`) and this device; OpenKey shows the same list of permissions as before. The default period is 30 days, and `--expiry` takes up to `30d`.
  - **`courier invite off <id>` and `courier room remove` also delete what the link opens.** Both work for invites made by any device that manages the room. An invite is given out only when everything it needs is stored; if a step fails there is no link and what was stored is taken back.
  - **Clear answers when a link cannot be used.** `courier join` says whether the invitation is no longer available or was turned off, the room's server could not be reached, or the link is incomplete or damaged.
  - **For apps.** `parseInviteStub(link)` reads a link without the network, and `resolveInviteLink(link, { access })` fetches and opens the invite; both are exported for browsers too. `rooms.join(...)`, `joinByLink(...)`, `requestAdmission(...)` and `joinFromWelcome(...)` take the opened invite in place of the link, and `parseInviteLink` is gone. A `RoomNode` needs `del`, and needs `activate` to create invites.

Upgrading from 0.15: rooms, members and messages stay. The saved invites are carried over the first time a profile is opened, and `invite list`, `invite off` and `room remove` keep working for them; an invite that cannot be carried over is turned off and named on the terminal. Links made with 0.15 (`format=3`) are read by 0.15 only: create a new invite for anyone who has not joined yet. Once a profile was opened with this release, 0.15 no longer opens it. A connect request that is still waiting can be approved as before; approvals are accepted for up to 30 days, so run `courier connect --profile <name> --reset` if yours was made for longer.

Details: TC-4778
