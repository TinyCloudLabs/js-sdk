---
"@tinycloud/cli": patch
---

Request only the named read and its own key when setting up agent secret access. `secrets get` and `secrets run` no longer offer a master-key approval for a secret in the older format; they tell the owner how to move it safely. `secrets request` links only target the default `secrets` space; missing-secret hints for other spaces name the actual target instead. `secrets doctor` reports `exists: null` when a failed check cannot tell whether the secret exists.

Details: TC-2307, TC-4685, TC-4829
