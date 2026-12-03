---
"@tinycloud/sdk-services": minor
"@tinycloud/cli": patch
---

Feed cards can mark a choice as editable with `choices[].edit` (`prefill`, `maxLength`, `placeholder`), or with `payload.edit` naming the choice. `feed publish` keeps these settings instead of dropping them, an answer to an editable choice carries the edited `text` alongside `choiceId`, and edited text longer than the choice allows (at most 10,000 characters) is refused when the answer is saved. `feed watch` already passes `text` to runners and webhooks.

Details: TC-2205
