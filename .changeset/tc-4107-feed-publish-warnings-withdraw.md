---
"@tinycloud/cli": minor
---

`feed publish` now checks the payload after it publishes a card and reports what Home will not draw as intended, as warnings on stderr and in a `warnings` list in the JSON (the card is published either way): a page card without `payload.page.image` or `payload.page.questions` (Home shows a plain card), a top-level field that was dropped, a `payload.priority` outside 0-5, an unknown `payload.render`, and a decision with no `payload.brief`. A card that fails the outer schema is refused with each failing field and its reason. New `feed withdraw --card <cardId>` publishes a closed, expired revision of the card, so Home moves it out of the live feed to Expired and stops asking for an answer (earlier revisions stay readable); `feed publish --supersedes <cardId>` publishes a corrected card and withdraws the old one in one step.

Details: TC-4107
