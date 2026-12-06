---
"@tinycloud/web-sdk": patch
---

`TinyCloudWeb.ensureOwnerRegistryRecord({ signer })` can publish from a restored session whose wallet provider cannot sign. The supplied callback signs the owner's record for this call only; it does not replace the session or change the usual wallet and OpenKey fallback when omitted.

Details: TC-4577
