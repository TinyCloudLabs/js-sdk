---
"@tinycloud/cli": patch
---

The default card.md bundled with `tinycloud feed card-md` tells agents how to answer an owner's comment in the card's thread: publish the same card again with the next `revision`, a new `issuanceId` and the reply appended to `payload.replies` (`{"text", "at", "replyTo"}`, where `replyTo` is the comment's `responseId`), and set `payload.render` to `thread` on the first reply. A new example shows an update with a reply. The text's version is now `33456db365cc`.

Details: TC-4742
