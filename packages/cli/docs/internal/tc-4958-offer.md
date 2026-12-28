# TC-4958: proposed onboarding offer

After `tinycloud onboard` succeeds, offer the local agent setup once neither a saved setup nor a recorded decline is present. Do not offer on pending or failed onboarding, or with `--quiet`. This is separate from OpenKey approval and works before sign-in too.

With stdin, stdout and stderr attached to a terminal and without `--json`, write this prompt to stderr:

```text
Save the TinyCloud skill and add a reminder for future agent sessions? [y=yes, n=no, Enter=not now]
```

- `y` or `yes`: run the same local setup as `tinycloud skill save`.
- `n` or `no`: record the same decline as `tinycloud skill decline`; do not ask again. An explicit `tinycloud skill save` can change this answer later.
- Enter, other input, or closing the prompt: change nothing and allow the offer after a later successful onboarding.

Without a TTY, or with `--json`, do not read stdin. Print one line on stderr (the `Next:` channel); stdout is unchanged:

```text
Next: ask the owner whether to save the TinyCloud skill and add a reminder for future agent sessions. Run `tinycloud skill save` only if they say yes, or `tinycloud skill decline` if they say no.
```

If a client has no known global instructions file, report that only its skill was saved. If any target cannot be written, keep onboarding successful and print one line naming the target and the command the owner can run in their own terminal. No skill or instructions changes on a failed save.
