---
"@tinycloud/cli": minor
---

Add signed webhook delivery (`--webhook`, `--webhook-secret-file`, `--webhook-format standard|openbot`) and idempotent post-delivery acknowledgement (`--auto-ack`) to `tinycloud feed watch`.

`--webhook` posts `{ type: "tinycloud.feed.response", occurredAt, data }` over HTTPS (or local loopback HTTP), reads the HMAC signing secret from a regular UTF-8 file (never from command-line arguments), supports Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature` with `whsec_` or plain UTF-8 secrets) and OpenBot (`x-openbot-timestamp`, `x-openbot-delivery-id`, `x-openbot-signature`) signing headers, rejects redirects and embedded URL credentials, enforces a 15-second request timeout, and confirms delivery only on HTTP 2xx so unconfirmed deliveries keep at-most-once handoff semantics.

`--auto-ack` records an `acknowledged` handling receipt with deterministic `auto-ack:<recipient>:<responseId>` identity only after delivery confirms, pre-checking existing handling rows to stay idempotent across retries and logging only safe metadata if a transient handling write fails.

Details: TC-2205
