---
"@tinycloud/sdk-core": minor
---

Manifests can ask for Courier room abilities. The new `courier` service (`tinycloud.courier`) takes `room.create`, `room.admit`, `room.remove`, `invite.issue`, `agent.add`, `room.post` and `room.join` on `rooms/` (every room of the account) or `rooms/<roomId>` (one room). `room.create` needs `rooms/`, and `room.join` names one room. `COURIER_ABILITIES`, `CourierAbility` and `COURIER_ROOM_PATH` are exported.

Details: TC-4778
