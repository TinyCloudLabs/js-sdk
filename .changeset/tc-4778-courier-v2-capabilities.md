---
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
"@tinycloud/courier": minor
"@tinycloud/cli": minor
---

Courier v2 makes the user's wallet (`did:pkh:eip155`) the sole root of room authority via `tinycloud.courier` ReCap/UCAN capabilities and adds offline asynchronous room joins via RFC 9420 MLS External Commits over create-once epoch commit slots. Adds `courier: "tinycloud.courier"` manifest and permission-label support across `sdk-core`, `node-sdk`, `web-sdk`, and `cli`; binds rooms to `(accountDid, roomId)` for multi-device management and clean device rotation; supports browserless email-OTP and wallet proofs, `room.post` individual attribution, encrypted room metadata, two-layer revocation, and clean v2 cutover recovery prompts; fixes `watch --install-systemd`/`--install-launchd` to write `COURIER_HOME` and validates `connect` arguments before redeeming one-time approval codes.

Details: TC-4778
