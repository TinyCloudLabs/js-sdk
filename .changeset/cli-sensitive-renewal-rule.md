---
"@tinycloud/cli": patch
---

A named `--renew` of more than 30 days is now refused with `INVALID_RENEW` (exit 2), before OpenKey is asked, beside every grant OpenKey holds to its 30-day cap: secrets in any space (including the whole vault and a secrets space read as a whole), decryption of one secret, a share key, an app key or a whole network, and the other encryption operations OpenKey treats the same way. Until now the CLI recognised only part of that set, so a request such as `--renew 90d` on a secrets grant went to OpenKey and was refused there in the browser while the CLI kept waiting. Anything the CLI already treated as sensitive (any encryption permission, anything in a secrets space) still is, so the CLI is only ever stricter than OpenKey. Grants neither rule covers (the default 90 days, up to 365 days) are unchanged, and a sign-in for such a grant still asks for no renewal unless `--renew` names one.

When the owner declines an approval request in OpenKey, the command now stops with `APPROVAL_REQUEST_DECLINED` (exit 5), says the owner declined and nothing was shared, and clears the saved request. It was reported as `APPROVAL_REQUEST_EXPIRED` (exit 3).

Details: TC-4599
