---
"@tinycloud/bootstrap": minor
"@tinycloud/sdk-core": minor
---

Reserve the `biometrics` space for voiceprint templates. `BIOMETRICS_SPACE` and `biometricsSpaceId(address, chainId)` (giving `tinycloud:pkh:eip155:<chainId>:<EIP-55 address>:biometrics`) name the space. It is not in `BOOTSTRAP_SPACE_NAMES` or any default bootstrap manifest, so ordinary sign-in never creates it; it is created only when an account explicitly enrolls. `BIOMETRICS_VOICEPRINT_KEY_PATH` (`biometrics/voiceprint/v1`) and `BIOMETRICS_VOICEPRINT_KV_KEY` (`biometrics/voiceprint/v1/active.json`) fix the encryption key path and storage key. `BIOMETRICS` defines match-only capabilities (`tinycloud.biometrics.voiceprint/match`, `tinycloud.biometrics.voiceprint/extract`), kept separate from the raw template read and decrypt actions (`BIOMETRICS_RAW_TEMPLATE_ACTIONS`: `tinycloud.kv/get`, `tinycloud.encryption/decrypt`). `VoiceprintTemplateRecord` and the strict validators `validateVoiceprintTemplateRecord` and `parseVoiceprintTemplateRecord` enforce the `tinycloud.biometrics.voiceprint/v1` record. They check that the embedding is base64 of exactly `dim` finite float32 values, that enrolled speech duration is positive, and that timestamps are valid RFC 3339 and correctly ordered. They reject unknown fields, including raw audio fields such as `raw_audio`, `audio_b64`, `wav` and `pcm`.

Details: TC-4603
