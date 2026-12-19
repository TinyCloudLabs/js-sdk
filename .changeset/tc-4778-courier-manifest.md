---
"@tinycloud/sdk-core": minor
---

Manifests can ask for Courier room abilities. The new `courier` service (`tinycloud.courier`) takes `room.create`, `room.admit`, `room.remove`, `invite.issue`, `agent.add`, `room.post` and `room.join` on `rooms/` (every room of the account) or `rooms/<roomId>` (one room). `room.create` needs `rooms/`. `COURIER_PERMISSION_SERVICE`, `COURIER_ABILITIES` and `CourierAbility` are exported.

Details: TC-4778
