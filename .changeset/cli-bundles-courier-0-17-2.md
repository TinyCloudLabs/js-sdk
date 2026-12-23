---
"@tinycloud/cli": patch
---

Update Courier to 0.17.2. `tinycloud courier` now closes a one-person room invite after its first use, including invites used before the update, a join that was cut short can be repeated while its proof is valid, and an approved device of the same account joins without a separate proof. Invite links for anyone work as before. Update the CLI on every device in a room, guests included, so that each one can return to the room after an interruption.

Details: TC-4813
