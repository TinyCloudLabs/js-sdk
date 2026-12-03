---
"@tinycloud/courier": patch
---

Courier keeps renewing a peer's access after you pair again with a handle you used before. A leftover renewal marker from the earlier pairing used to make every renewal check give up without a word, so the grant expired unrenewed. Courier now replaces such a marker, counts a renewal attempt only once the marker is sorted out, and prints the reason, as a fixed code, to stderr whenever a check can't decide.

Details: TC-4531
