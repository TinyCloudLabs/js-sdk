---
"@tinycloud/cli": minor
---

`--paste` keeps non-expiring `/delegate` approval links by default, and `--paste --renew [duration]` adds renewal with OpenKey's signed approval link and 8-character approval code. On `init`, `auth login`, `auth rotate`, and `auth request --grant`, passing `--renew` (bare or with a duration) alongside `--paste` creates a signed request with `resultDelivery: "code"` (24 hours for a named owner, 1 hour otherwise), requests a renewal lease (default 90 days, or 30 days beside secrets, encryption, or other sensitive permissions; longer than `--expiry`), saves the request (mode 0600) before printing the link, and collects the result with the 8-character code at a terminal prompt or from the first line on stdin (exit 8 `pending` with no code, resumed by running the same command again). Eight-character codes accept optional hyphens or spaces (`abcd2345`, `abcd 2345`) on both `--paste` and `--paste --renew`. Passing `--renew` and `--no-renew` together is refused with `INVALID_ARGUMENT` (exit 2). Empty `approval-pending.json` files are removed when cleared so rolled-back `init --paste --renew` profiles leave no empty directory behind.

Details: TC-4774
