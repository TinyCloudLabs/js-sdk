---
"@tinycloud/mcp": patch
---

A brand-new hosted account no longer gets a second approval link right after it approved the first. When the owner's result had been claimed from OpenKey and was still being stored (the node admits the renewal lease, which takes seconds), `tinycloud_connect` saw no pending approval and no session, and issued a new link. It now waits for the claim in flight, up to 12 seconds, and then answers connected. Past that it returns `connected: false` with `finishing: true` and the tool code `approval_finishing`, with no link; calling again a few seconds later finishes. A new link is issued only after a claim failed (that already logs a warning). Data tools wait for the same claim before deciding the tenant has no session.

Background polls of an approval the owner has not opened yet start with the requester key OpenKey accepted last time, so each poll sends one result request instead of a refused one and a second. The server logs `approval stored: duration_ms=<n>` when a claimed approval is stored; the log shipper forwards it as `mcp_approval_stored` with that one integer, and `approval_finishing` joins the tool-call codes it forwards.

Details: TC-3617
