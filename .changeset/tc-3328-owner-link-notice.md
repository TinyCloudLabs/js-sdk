---
"@tinycloud/cli": patch
---

An OpenKey sign-in link for a profile that belongs to a wallet now says which wallet and profile it is for, and how to use another OpenKey account: make a new profile with `tinycloud init --name <new-profile> --key-only`, then run the command again with `--profile <new-profile>`. `tinycloud profile list` shows the profiles you already have. This appears with the paste, device, approval-link and browser sign-ins, with `onboard` (with or without `--timeout`) and with `auth request --grant --device`. When an approval wait ends with exit 8, these lines come before the final `Next:` line, which stays last.

The `OPENKEY_OWNER_MISMATCH` messages now name both wallets and give the same steps. When both sides hold the same address on different chains, they show the full `did:pkh` identifiers. A sign-in with `--owner` on a profile without an owner says which wallet the sign-in expects. Error codes and exit codes are unchanged.

Details: TC-3328, TC-57
