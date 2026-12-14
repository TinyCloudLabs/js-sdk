---
"@tinycloud/cli": minor
---

`tc share --to x:<account id>` and `--to x:@handle` name an X account. A numeric id is used as given; a handle is resolved once to its numeric id and is not stored. `tc share` refuses X account targets with `UNSUPPORTED_TARGET`, and nothing is shared.

Details: TC-1553
