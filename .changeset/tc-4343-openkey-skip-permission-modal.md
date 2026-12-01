---
"@tinycloud/web-sdk": patch
---

Skip the SDK permission request dialog whenever OpenKey is used, including OpenKey clients with external-wallet or unconnected keys, OpenKey EIP-1193 providers, OpenKey callback signing strategies, restored OpenKey sessions, and runtime permission signers bound on an OpenKey session. Plain injected wallets and custom non-OpenKey signers on non-OpenKey sessions continue to show the SDK permission request dialog.

Details: TC-4343
