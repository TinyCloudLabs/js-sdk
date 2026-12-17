---
"@tinycloud/cli": patch
---

The default card.md that `tinycloud feed card-md` shows now tells agents how to answer comments in a card's own chat with `payload.replies` (and `render: "thread"` on a `post` card), matching the Feed's default text.

Details: TC-4746
