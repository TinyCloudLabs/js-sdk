---
"@tinycloud/cli": minor
---

OpenKey sign-ins now ask for a 90-day renewal lease by default (was 30 days). Before, a sign-in with `--expiry 30d` asked for no renewal at all, because the 30-day lease was not longer than the grant; it now asks for the 90-day lease. `--renew` accepts up to 365 days (OpenKey's one-year limit; was 90 days). A sign-in that asks for encryption or secrets permissions still asks for no renewal by default, and a `--renew` beside it may be at most 30 days; anything longer is refused with `INVALID_RENEW` (exit 2).

`tinycloud onboard` asks for the same 90-day lease, including with `--expiry 30d`, which used to ask for no renewal. `onboard --with courier` (alone, or with `apps` or `feed`) is accepted: it adds no permissions to the onboarding approval (`courier` alone asks for the default `apps` scope), and after onboarding it prints the next step, `tinycloud courier init --request`, on stderr and as `next` in the JSON result. Courier's access still comes only from the owner's own approval through `courier init`.

Details: TC-4513, TC-4597, TC-4598
