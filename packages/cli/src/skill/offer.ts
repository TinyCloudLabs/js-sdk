import { createInterface } from "node:readline";
import { applySkillDecision, OPENKEY_UNCHANGED } from "../commands/skill.js";
import { safeInline } from "../output/safe-text.js";
import { checkSkill, needsSkillOffer, type SkillPlan } from "./setup.js";

const SKILL_HINT = "it won't get in the way, run `tinycloud skill save --check` and ask whether to save the listed setup, naming each client and its changes. On yes, run `tinycloud skill save --expect <plan-id>` with the returned planId; on no, run `tinycloud skill decline`.";
const NEXT = `Next: resume the owner's original task first. When ${SKILL_HINT}`;
const CHOICES = " y      Yes, save setup\n n      No, remember my answer\n Enter  Not now\n\nChoice: ";

function renderPlan(plan: SkillPlan): string {
  const lines = ["Save TinyCloud setup for future", "agent sessions?", ""];
  for (const { label, skills, instructions } of plan.clients) {
    lines.push(`${label}:`);
    const saving = skills.filter(({ action }) => action === "save").length;
    const present = skills.length - saving;
    if (saving === 1 && !present) lines.push(instructions.action === "not-supported" ? "  Save the skill only." : "  Save the skill.");
    else if (saving) lines.push(`  Save ${saving} skill ${saving === 1 ? "copy" : "copies"}.`);
    if (present) lines.push(present === 1 ? "  Skill already present." : `  ${present} skill copies already present.`);
    switch (instructions.action) {
      case "add-default": lines.push("  Add a default reminder."); break;
      case "already-present": lines.push("  Default reminder already present."); break;
      case "keep-existing": lines.push("  Keep the existing TinyCloud", "  reminder."); break;
      case "not-supported": lines.push("  No known global instructions file."); break;
    }
    lines.push("");
  }
  if (plan.instructionsEffect) lines.push(...(plan.instructionsEffect.match(/.{1,38}(?: |$)/g) ?? []).map(line => line.trimEnd()));
  if (plan.clearsDecline) lines.push("Saving clears your earlier No.");
  lines.push(OPENKEY_UNCHANGED, "", CHOICES);
  return lines.join("\n");
}

async function askSkillDecision(prompt: string): Promise<string | undefined> {
  const input = process.stdin;
  if (input.readableEnded || input.destroyed) return undefined;
  // Use cooked input, so the narrow prompt stays verbatim and the terminal handles echo/editing.
  const rl = createInterface({ input, terminal: false });
  const cancel = () => rl.close();
  process.once("SIGINT", cancel);
  try {
    process.stderr.write(prompt);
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
export async function offerSkillSetup(
  mode: "interactive" | "skip" | undefined,
  options: { quiet?: boolean; json?: boolean; courierNext?: string },
): Promise<void> {
  const courierLine = options.courierNext === undefined
    ? undefined
    : `Next: run \`${options.courierNext}\` to ask the owner for Courier's own access.`;
  const writeCourier = () => {
    if (courierLine !== undefined) process.stderr.write(`${courierLine}\n`);
  };

  if (mode === "skip" || options.quiet) {
    writeCourier();
    return;
  }
  try {
    if (!needsSkillOffer()) {
      writeCourier();
      return;
    }
  } catch {
    // If the local decision is unreadable, don't risk asking again or changing the result of onboarding.
    writeCourier();
    return;
  }
  if (mode !== "interactive" || options.json || !process.stdin.isTTY || !process.stdout.isTTY || !process.stderr.isTTY) {
    process.stderr.write(courierLine === undefined ? `${NEXT}\n` : `${courierLine} After that, when ${SKILL_HINT}\n`);
    return;
  }
  writeCourier();
  let plan: SkillPlan;
  try {
    plan = checkSkill();
  } catch (error) {
    process.stderr.write(`Couldn't read the TinyCloud setup plan: ${safeInline((error as Error).message)} Run \`tinycloud skill save --check\` in your own terminal.\n`);
    return;
  }
  const answer = (await askSkillDecision(renderPlan(plan)))?.trim().toLowerCase();
  if (answer === "y" || answer === "yes") applySkillDecision("save", { expect: plan.planId, onboard: true });
  else if (answer === "n" || answer === "no") applySkillDecision("decline", { onboard: true });
  else if (answer !== undefined) process.stderr.write("Not now. No setup or answer saved.\n");
}
