---
"@tinycloud/cli": minor
"@tinycloud/sdk-services": patch
---

Deliver owner direct messages in `tc feed watch` even if an agent has never published a card. Direct messages appear as `direct_message` events keyed by `messageId`; a matching card copy is not delivered again.

Details: TC-4632
