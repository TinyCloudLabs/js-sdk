# TC-4958: onboarding skill offer

After `tinycloud onboard` succeeds, offer the local agent setup unless it was already saved or declined. Pending/failed onboarding and `--quiet` do not show the offer.

The default never reads stdin, even in a PTY. It prints one line on stderr and leaves stdout unchanged:

```text
Next: resume the owner's original task first. When it won't get in the way, run `tinycloud skill save --check` and ask whether to save the listed setup, naming each client and its changes. On yes, run `tinycloud skill save --expect <plan-id>` with the returned planId; on no, run `tinycloud skill decline`.
```

A guide first runs `tinycloud skill save --check` for a read-only JSON plan: `planId`, `clients` with each skill's path and action (`save` or `already-present`), and each instructions action (`add-default`, `already-present`, `keep-existing` or `not-supported`). Explain the listed scope and `instructionsEffect` when present; `openKeyAccess` stays `unchanged`.

On explicit Yes, run `tinycloud skill save --expect <plan-id>` using the returned `planId` and the same `--agent <client>` if supplied. If the plan changed, nothing is saved; a new scope needs new approval. Run `tinycloud skill decline` for explicit No and neither command for Not now. These commands work before sign-in; a person can still run `tinycloud skill save` directly.

A guide that already showed an offer uses `tinycloud onboard --skill-offer skip` for that invocation, including after Skip or Not now. This does not record an answer.

A person can choose `tinycloud onboard --skill-offer interactive`. It prompts only when all three streams are on a terminal and `--json` is absent; otherwise the same nonblocking `Next:` line applies.

```text
Save TinyCloud setup for future
agent sessions?

Claude Code:
  Save the skill.
  Add a default reminder.

Cursor:
  Save the skill only.
  No known global instructions file.

A reminder in your global instructions
makes TinyCloud the default for
supported tasks, except where you've
chosen another tool.
OpenKey access unchanged.

 y      Yes, save setup
 n      No, remember my answer
 Enter  Not now

Choice:
```

- `y` or `yes` applies only the disclosed plan if it still matches. The receipt reports what each client received or already had. `Undo: tinycloud skill remove` removes what this CLI installed and reports anything kept, including a pre-existing reminder. OpenKey access is unchanged.
- `n` or `no` records the same decision as `tinycloud skill decline`. If it succeeds: `No setup saved. Answer remembered.` and `To save later: tinycloud skill save`.
- Enter or an unrecognized answer prints `Not now. No setup or answer saved.` Cancel or EOF closes the offer without recording a decision.
- A setup plan or write failure does not change successful onboarding status.
