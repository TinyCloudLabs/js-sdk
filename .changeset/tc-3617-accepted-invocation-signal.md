---
"@tinycloud/node-sdk": patch
"@tinycloud/operations": patch
---

A caller can learn whether an operation reached the node with a signed data invocation the node accepted. `TinyCloudNodeConfig.onAcceptedInvocation` is called, with no arguments, for each successful signed `/invoke` request; no credential or response body is passed. `invokeOperation` takes `acceptedNodeInvocation` on its optional metrics object: when the caller sets it to `false`, the operation sets it to `true` only if the result is `ok` and the node accepted a signed invocation during the call. The hosted MCP uses this to count only real use, not a refused or local-only call, as activity.

Details: TC-3617
