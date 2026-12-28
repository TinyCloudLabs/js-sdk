import type { Command } from "commander";
import { output } from "../output/formatter.js";
import { safeInline } from "../output/safe-text.js";
import { CLIENT_NAMES } from "../skill/clients.js";
import { declineSkill, removeSkill, saveSkill } from "../skill/setup.js";

/** Both the command and an explicit answer at the end of onboarding use the same local setup. */
export function applySkillDecision(action: "save" | "decline", agent?: string, onboard = false): boolean {
  try {
    if (action === "save") {
      const result = saveSkill(agent);
      const message = result.changed
        ? "Saved TinyCloud setup for future agent sessions. Undo with `tinycloud skill remove`."
        : "TinyCloud's skill is already saved.";
      if (onboard) process.stderr.write(`${message}\n`);
      else output(result, () => message);
      const mixed = new Set(result.clients.map(({ reminder }) => reminder)).size > 1;
      for (const { label, reminder } of result.clients) {
        if (reminder === "skill-only") process.stderr.write(`${label}: saved the skill only (no known global instructions file).\n`);
        else if (reminder === "kept") process.stderr.write(`${label}: left the existing TinyCloud reminder in place.\n`);
        else if (mixed) process.stderr.write(`${label}: saved the skill and added a reminder to your instructions.\n`);
      }
    } else {
      const message = "No setup saved. TinyCloud won't ask again.";
      declineSkill();
      if (onboard) process.stderr.write(`${message}\n`);
      else output({ declined: true }, () => message);
    }
    return true;
  } catch (error) {
    const retry = CLIENT_NAMES.includes(agent ?? "") ? ` --agent ${agent}` : "";
    const problem = action === "save" ? "Couldn't save the TinyCloud skill" : "No setup saved. Couldn't remember your answer";
    process.stderr.write(`${problem}: ${safeInline((error as Error).message)} Run \`tinycloud skill ${action}${retry}\` in your own terminal.\n`);
    return false;
  }
}

export function registerSkillCommand(program: Command): void {
  const skill = program.command("skill").description("Manage TinyCloud setup for future agent sessions");
  skill.command("save").description("Save the TinyCloud skill and add a reminder to your agents' instructions")
    .option("--agent <client>", `Name the running client if it can't be detected: ${CLIENT_NAMES.join(", ")}.`)
    .action(({ agent }: { agent?: string }) => {
      if (!applySkillDecision("save", agent)) process.exitCode = 1;
    });
  skill.command("remove").description("Remove the TinyCloud skill and reminders that this CLI added")
    .action(() => {
      try {
        const result = removeSkill();
        output(result, () => result.removed.length ? "Removed the TinyCloud skill setup." : "No TinyCloud skill setup to remove.");
        for (const path of result.kept) process.stderr.write(`Kept ${safeInline(path)} because it changed after setup.\n`);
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
