---
"@tinycloud/cli": patch
---

CLI manifest shorthand requests each named secret's vault record and its own decryption key. For older secrets, the owner can run `tinycloud secrets migrate` before a new named grant can read them. Existing grants and explicit manifest permissions are unchanged. Replace outstanding approval links with a new request if the requested access changed.

Details: TC-2307, TC-4685
