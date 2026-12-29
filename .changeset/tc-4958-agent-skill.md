---
"@tinycloud/cli": minor
---

After onboarding, TinyCloud tells your agent to ask whether to save a small skill for future sessions, or asks directly in a terminal with `--skill-offer interactive`. If you say yes, it saves the skill and, for supported agents, adds a one-line reminder to the agent's own instructions. No skill or reminder is saved without your yes; declining records only that choice locally so TinyCloud stops asking.

Use `tinycloud skill` to save, remove, or decline this setup without signing in. Removing it undoes only what TinyCloud added. Your sign-in and OpenKey access don't change.

Details: TC-4958
