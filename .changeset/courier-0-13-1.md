---
"@tinycloud/courier": patch
"@tinycloud/cli": patch
---

Courier 0.13.1: rooms, invite links and watch work more reliably.

Rooms and invite links: in a room with invite links, the owner records each membership change in the room's commit log before using it, and the owner and the room agent apply each other's recorded changes first, so both stay on the same epoch when they change a room at the same time. A link's lifetime is checked against when the guest was let in. A person link admits one device. A link turned off while the agent is letting a guest in finishes that admission and admits nobody after it. Join claims use an Ed25519 session key; other claims are skipped and later guests are still let in. The owner waits for the room agent from when it first sees a claim. A room holds at most 64 members, and the owner can still rename it, post in it and change its members when it is full. An agent without key packages waits for them without holding up other agents. Guest names stay distinct from "Owner" and from people already in the room, and `invite --role <human|agent>` sets how people who join by a link are listed. `room members` sets a room's agents and keeps the people who joined by link. `request` reports the room as `room`.

Watch: `verifyWebhook` is exported, matches header names in any case and tracks processed `webhook-id`s by default (`seen: false` turns this off). Every webhook carries the `v1a` device-key signature, plus the `v1` HMAC signature when a secret is set; `--webhook-secret-file` must be readable by its owner only. `--all` wakes on every post in one profile's rooms; run one watcher per profile. `--wake exec` needs `--unguarded` and asks for no approval before a run. Watch flags work before or after the word `watch`. Grant messages say "Courier grant".

Details: TC-4690
