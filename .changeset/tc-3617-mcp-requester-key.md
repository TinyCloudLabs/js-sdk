---
"@tinycloud/mcp": patch
---

The hosted MCP signs its OpenKey approval requests with a requester key of its own, one for each address it serves (`/mcp`, `/chatgpt/mcp`, `/claude/mcp`, `/grok/mcp`, `/muse/mcp`), instead of the account's delegate key. OpenKey can name who asked only when a request is signed by a key it has listed, and a per-account key can never be listed, so every approval screen read "Not verified". The request now names the requester as `issuer` and `requesterDid`, and the account's delegate key as `targetDid`, the audience of the grant. The 30 day grant, the standing purpose and the 90 day renewal lease are unchanged.

Each requester key is derived from `TC_MCP_STATE_SECRET` and the address, so it needs no new secret and stays the same across restarts and deploys. `tinycloud-mcp-http --print-requester-dids` prints the five public DIDs for a secret and starts no server. OpenKey must list these DIDs before the screen names the MCP; until then the screen says "Not verified", as it does for any unlisted signer. Rotating `TC_MCP_STATE_SECRET` changes the DIDs and needs the same OpenKey update.

An approval request that an earlier version signed with the account's delegate key is replaced by a new link and its result is not collected. Accounts that are already connected are not asked again.

Details: TC-3617
