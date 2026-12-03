---
"@tinycloud/mcp": patch
---

The hosted MCP collects a new user's approval again. 0.12.1 signed the requests it makes with a per-address requester key, but OpenKey checks the proof for collecting a result against the request's target key (the account's delegate key) once its approval page has opened the request, so every collection after Approve was refused as `request_binding`: the user saw "Approved", the MCP never stored the session, and the next call asked for a new approval. Collecting now signs with the delegate key, and with the requester key only for a poll made before the page opened the request. Results are acknowledged with the delegate key.

The hourly idle sweep no longer trips the node's retire limit (10 a minute per client address). Retire requests are spaced 6.5 s apart, and the first 429 ends that sweep's retires without retrying; the accounts left wait for the next sweep. A node that holds no live grant for an idle account's key (`recorded: false`) now counts as retired: the account's MCP-held session, key, grants and pending approvals are removed, never the user's space. It logs `mcp_idle_tenant_removed_nothing_live`. `mcp_idle_retirement_unconfirmed` carries a `reason` (`unreachable`, `refused`, `unsupported`, `rate_limited`, `unavailable`, `client_error`, `server_error`, `bad_response`, `failed`, `local_state`) that separates HTTP status classes.

Details: TC-3617
