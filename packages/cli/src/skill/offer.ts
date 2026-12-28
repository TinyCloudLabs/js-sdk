import { createInterface } from "node:readline";
import { applySkillDecision } from "../commands/skill.js";
import { needsSkillOffer } from "./setup.js";

const NEXT = "Next: resume the owner's original task first. When it won't get in the way, ask whether to save TinyCloud setup for future agent sessions. Run `tinycloud skill save` only if they say yes, or `tinycloud skill decline` if they say no.";
const PROMPT = `Save TinyCloud setup for future
agent sessions?

This saves the TinyCloud skill on
this machine and adds a reminder to
your agent’s instructions where
supported. OpenKey access stays
the same.

 y      Yes, save setup
 n      No, remember my answer
 Enter  Not now

Choice: `;

async function askSkillDecision(): Promise<string | undefined> {
  const input = process.stdin;
  if (input.readableEnded || input.destroyed) return undefined;
  // Use cooked input, so the narrow prompt stays verbatim and the terminal handles echo/editing.
  const rl = createInterface({ input, terminal: false });
  const cancel = () => rl.close();
  process.once("SIGINT", cancel);
  try {
    process.stderr.write(PROMPT);
    // Keep the executor form for Node 20, which doesn't have Promise.withResolvers.
    return await new Promise(resolve => {
      rl.once("line", line => resolve(input.readableEnded ? undefined : line));
      rl.once("close", () => resolve(undefined));
      rl.once("error", () => resolve(undefined));
    });
  } finally {
    rl.close();
    process.removeListener("SIGINT", cancel);
  }
}

/** Onboarding has already succeeded. An unknown caller (including a PTY) never reads stdin. */
export async function offerSkillSetup(mode: "interactive" | "skip" | undefined, options: { quiet?: boolean; json?: boolean }): Promise<void> {
  if (mode === "skip" || options.quiet) return;
  try {
    if (!needsSkillOffer()) return;
  } catch {
    // If the local decision is unreadable, don't risk asking again or changing the result of onboarding.
    return;
  }
  if (mode !== "interactive" || options.json || !process.stdin.isTTY || !process.stdout.isTTY || !process.stderr.isTTY) {
    process.stderr.write(`${NEXT}\n`);
    return;
  }
  const answer = (await askSkillDecision())?.trim().toLowerCase();
  if (answer === "y" || answer === "yes") applySkillDecision("save", undefined, true);
  else if (answer === "n" || answer === "no") applySkillDecision("decline", undefined, true);
  else if (answer !== undefined) process.stderr.write("Not now. Nothing changed.\n");
}
