---
"@tinycloud/cli": minor
"@tinycloud/sdk-services": patch
---

`feed watch --once` and `watch --once` now report their outcome reliably. A response or event that `--once` hands off but cannot confirm exits non-zero with `DELIVERY_UNCONFIRMED` (it stays unconfirmed and is never automatically retried), and listener errors print their real code and message. A refused response hook (HTTP 401/403, or any other non-retryable 4xx) now ends the watch with the matching auth or permission error instead of reconnecting. `feed watch --once` still waits for the first new response by default; `--once --no-wait` runs one catch-up pass and exits, and `--timeout <duration>` (on `feed watch` and `watch`) stops waiting after a bounded time and exits 0. `watch --once` with the feed source now makes one pass and exits whether or not responses are pending, skipping ones it already delivered.

Details: TC-4523
