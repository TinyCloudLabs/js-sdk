---
"@tinycloud/cli": minor
---

`--paste` now works with renewal. A sign-in (`auth login`, `init`), `auth rotate` or `auth request --grant --renew` with `--paste` uses the same signed OpenKey approval link as any approval and reads back the 8-character code OpenKey shows after Approve: at a prompt in a terminal, otherwise from the first line on stdin. The CLI shows the link with one line next to the prompt: "Open this link within 24 hours to approve: <link>. After you click Approve, paste the 8-character code back here within 5 minutes." (1 hour when the request names no owner). The request is saved before the link is shown, so a run with no code ends pending (exit 8) and the same command with the code picks it up; once the owner has approved, a re-run picks up the approval even after the code's 5 minutes. A code is redeemed only for the saved request it was shown for. A code can be typed with or without its hyphen (`abcd2345`, `abcd 2345`). `init --paste` picks up only a profile whose saved request waits for a code; a profile made with `init --key-only` is refused with `PROFILE_EXISTS` as before. `--paste --no-renew` keeps the plain approval link and its delegation code.

Details: TC-4774
