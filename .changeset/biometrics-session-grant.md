---
"@tinycloud/bootstrap": minor
"@tinycloud/sdk-core": minor
"@tinycloud/node-sdk": minor
"@tinycloud/web-sdk": minor
---

Ask for voiceprint access when the user signs in with OpenKey, and call the biometrics API with the session key.

- A manifest can carry a `biometrics` block: `modality: "voiceprint"`, `actions` (`"enroll"` and/or `"match"`), `purpose`, `retention`, `exported: false`, `audioStored: false`, an optional `durationSeconds` (60 to 31536000, default 2592000) and an optional `legalEntity`. `validateManifestBiometrics` checks it.
- Biometric permission entries are not part of the sign-in ReCap. `splitManifestBiometrics` merges `tinycloud.biometrics.voiceprint/match` and `/enroll` into `biometrics.actions`.
- The OpenKey `authorizeTinyCloud` request carries `biometrics` only when the manifest has the block. The result's `biometrics` is surfaced as `biometricsGrant` on `TinyCloudNode` and `TinyCloudWeb`. A declined grant, an error result or no grant leaves the sign-in unchanged.
- `tcw.biometrics()` and `node.biometrics()` return a client with `enroll`, `match`, `status` and `revoke`. Each one POSTs JSON to the grant's `invokeUrl`, with a session-key invocation in `Authorization`. `createBiometricsClient` is the same client built from explicit inputs.
- A grant's `invokeUrl` must be on the OpenKey API origin: `https://api.openkey.so` by default, or the one derived from `openkey.host` (web) or `openKeyHost` (node). `openKeyBiometricsInvokeOrigin(host)` returns it. Calls do not follow redirects. Each invocation's facts carry `audience`, the API origin. Requester text in the `biometrics` block must not contain control or format characters.
- `@tinycloud/bootstrap`: `BIOMETRICS.VOICEPRINT_ENROLL` is added. `VOICEPRINT_MIN_DIM` is now 64.

Details: TC-4603
