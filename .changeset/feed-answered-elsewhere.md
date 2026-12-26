---
"@tinycloud/cli": minor
---

New `feed answered --agent <token> --card <cardId> (--choice <choiceId> | --text <words>) --where <place> [--at <UTC time>]`: an agent closes its own open decision because the owner answered it somewhere other than the Feed. The card stops asking and moves to History. TinyCloud One shows it as Answered, saying that the agent reported it; versions that don't know the report show Resolved, with the agent's report as the reason. It needs no new access and is never an owner response: an answer the owner already gave in the Feed stands, and the command then writes nothing and prints that answer. Typed cards, such as approvals, and cards with a page of questions (`payload.page`) are refused.

Details: TC-4881
