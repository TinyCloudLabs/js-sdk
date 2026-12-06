---
"@tinycloud/sdk-services": minor
---

SQL exports now wait up to 60 seconds for response headers, then allow the body to stream as long as each chunk arrives within 30 seconds. `handle.export({ headersTimeoutMs, idleTimeoutMs, signal })` can tune those limits or cancel the request. Failed or canceled downloads return an error instead of a partial Blob; other routed invocations retain their five-second deadline.

Details: TC-4591
