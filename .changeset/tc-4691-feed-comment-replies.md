---
"@tinycloud/cli": patch
"@tinycloud/sdk-services": patch
---

Add `tinycloud feed reply`, `tinycloud feed publish --in-reply-to` / `--reply` for comment-triggered card revisions, `tinycloud feed show` answer preservation across reply-only revisions (`isReplyOnlyRevision`), `payload.replies` schema and validation support (2,500-character limit with links allowed), and the updated default `card.md`.

Details: TC-4691, TC-4740, TC-4741, TC-4689, TC-3152
