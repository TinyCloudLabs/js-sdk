import { Option, type Command } from "commander";
import { output, outputJson } from "../output/formatter.js";
import { safeInline } from "../output/safe-text.js";
import { CLIENT_NAMES } from "../skill/clients.js";
import { checkSkill, declineSkill, removeSkill, saveSkill, SkillPlanChanged } from "../skill/setup.js";

export const OPENKEY_UNCHANGED = "OpenKey access unchanged.";

const INSTRUCTIONS_SAVED = {
  "added": "default reminder added",
  "already-present": "default reminder already present",
  "kept-existing": "existing reminder kept",
  "not-supported": "no known global file",
};

/** Give separate counts when a client reads more than one skills folder. */
function skillLines(skills: readonly { outcome: "saved" | "already-present" | "removed" | "kept" }[]): string[] {
  const counts = new Map<string, number>();
  for (const { outcome } of skills) counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
  return Array.from(counts, ([outcome, count]) => {
    const description = outcome.replaceAll("-", " ");
    return skills.length === 1 ? `  Skill: ${description}.` : `  Skill copies: ${count} ${description}.`;
  });
}

/** Both the command and an explicit answer at the end of onboarding use the same local setup. */
export function applySkillDecision(
  action: "save" | "decline",
  { agent, expect, onboard = false }: { agent?: string; expect?: string; onboard?: boolean } = {},
): boolean {
  try {
    if (action === "save") {
      const result = saveSkill(agent, expect);
      const lines = result.clients.flatMap(({ label, skills, instructions }) => [
        `${label}:`, ...skillLines(skills), `  Instructions: ${INSTRUCTIONS_SAVED[instructions.outcome]}.`,
      ]);
      if (result.clearedDecline) lines.push("Your earlier No was cleared.");
      lines.push(OPENKEY_UNCHANGED, "Undo: tinycloud skill remove");
      if (onboard) process.stderr.write(`${lines.join("\n")}\n`);
      else output(result, () => lines.join("\n"));
    } else {
      declineSkill();
      const message = "No setup saved. Answer remembered.\nTo save later: tinycloud skill save";
      if (onboard) process.stderr.write(`${message}\n`);
      else output({ declined: true }, () => message);
    }
    return true;
  } catch (error) {
    if (error instanceof SkillPlanChanged) {
      process.stderr.write(`${error.message}\n`);
      return false;
    }
    const selected = CLIENT_NAMES.includes(agent ?? "") ? ` --agent ${agent}` : "";
    const retry = expect !== undefined && !onboard
      ? `Check the plan again with \`tinycloud skill save --check${selected}\` before retrying.`
      : `Run \`tinycloud skill ${action}${selected}\` in your own terminal.`;
    const problem = action === "save" ? "Couldn't save the TinyCloud skill" : "No setup saved. Couldn't remember your answer";
    process.stderr.write(`${problem}: ${safeInline((error as Error).message)} ${retry}\n`);
    return false;
  }
}

export function registerSkillCommand(program: Command): void {
  const skill = program.command("skill").description("Manage TinyCloud setup for future agent sessions");
  skill.command("save").description("Save the TinyCloud skill and add a reminder to your agents' instructions")
    .option("--agent <client>", `Name the running client if it can't be detected: ${CLIENT_NAMES.join(", ")}.`)
    .addOption(new Option("--check", "Print the setup plan as JSON without writing anything").conflicts("expect"))
    .option("--expect <plan-id>", "Save only if the plan still matches the approved --check")
    .action(({ agent, check, expect }: { agent?: string; check?: boolean; expect?: string }) => {
      if (!check) {
        if (!applySkillDecision("save", { agent, expect })) process.exitCode = 1;
        return;
      }
      try {
        outputJson(checkSkill(agent));
      } catch (error) {
        process.stderr.write(`Couldn't read the TinyCloud setup plan: ${safeInline((error as Error).message)}\n`);
        process.exitCode = 1;
      }
    });
  skill.command("remove").description("Remove the TinyCloud skill and reminders that this CLI added")
    .action(() => {
      try {
        const result = removeSkill();
        output(result, () => {
          const lines: string[] = [];
          for (const { label, skills, instructions } of result.clients) {
            if (skills.length || instructions?.removed || instructions?.keptChanged) {
              lines.push(`${label}:`, ...skillLines(skills));
              if (instructions?.removed) lines.push("  Instructions: reminder removed.");
              if (instructions?.keptChanged) lines.push("  Instructions: kept (changed after setup).");
            }
            if (instructions?.existing && !instructions.keptChanged) lines.push(`${label}: kept your existing TinyCloud reminder.`);
          }
          for (const path of result.unlabeledRemoved) lines.push(`Removed: ${safeInline(path)}`);
          for (const path of result.unlabeledKept) lines.push(`Kept (changed after setup): ${safeInline(path)}`);
          if (!lines.length) lines.push("No TinyCloud skill or reminder removed.");
          lines.push(OPENKEY_UNCHANGED);
          return lines.join("\n");
        });
      } catch (error) {
        process.stderr.write(`Couldn't remove the TinyCloud skill setup: ${safeInline((error as Error).message)} Run \`tinycloud skill remove\` in your own terminal.\n`);
        process.exitCode = 1;
      }
    });
  skill.command("decline").description("Don't offer to save the TinyCloud skill on this computer")
    .action(() => {
      if (!applySkillDecision("decline")) process.exitCode = 1;
    });
}
