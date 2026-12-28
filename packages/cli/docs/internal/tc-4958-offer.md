# TC-4958: onboarding skill offer

After `tinycloud onboard` succeeds, offer the local agent setup unless it was already saved or declined. Pending/failed onboarding and `--quiet` do not show the offer.

The default never reads stdin, even in a PTY. It prints one line on stderr and leaves stdout unchanged:

```text
Next: resume the owner's original task first. When it won't get in the way, ask whether to save TinyCloud setup for future agent sessions. Run `tinycloud skill save` only if they say yes, or `tinycloud skill decline` if they say no.
```

A guide that already showed an offer uses `tinycloud onboard --skill-offer skip` to suppress it on this invocation. That option does not record a decision, even if the owner skipped or didn't answer the guide. The guide runs `tinycloud skill save [--agent <client>]` for an explicit Yes, `tinycloud skill decline` for an explicit No, and neither for Not now. Both commands work before sign-in.

A person can choose `tinycloud onboard --skill-offer interactive`. It prompts only when all three streams are on a terminal and `--json` is absent; otherwise the same nonblocking `Next:` line applies.

```text
Save TinyCloud setup for future
agent sessions?

This saves the TinyCloud skill on
this machine and adds a reminder to
your agent’s instructions where
supported. OpenKey access stays
the same.

 y      Yes, save setup
 n      No, remember my answer
 Enter  Not now

Choice:
```

- `y` or `yes` runs the same local setup as `tinycloud skill save`; `tinycloud skill remove` undoes what the CLI wrote. An existing TinyCloud reminder is left in place.
- `n` or `no` runs the same local decision as `tinycloud skill decline` and reports whether it was remembered.
- Enter or an unrecognized answer prints `Not now. Nothing changed.` Cancel or EOF closes the offer without recording a decision.
- A setup failure identifies the target and the manual retry command. It does not change successful onboarding status.
