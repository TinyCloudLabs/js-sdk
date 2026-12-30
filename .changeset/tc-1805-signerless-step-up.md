---
"@tinycloud/web-sdk": patch
"@tinycloud/node-sdk": patch
---

Fail fast with typed error code `WALLET_REQUIRED` before opening the approval modal when `TinyCloudWeb.requestPermissions()` is called on a signer-less restored session (no wallet provider, no `setRuntimePermissionSigner(...)`, and no OpenKey client with `signMessage`), and attach `code: "WALLET_REQUIRED"` to `TinyCloudNode.grantRuntimePermissions()` when called without a signer or `signMessage` callback.

Details: TC-1805
