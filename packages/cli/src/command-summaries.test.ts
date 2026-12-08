import { describe, expect, test } from "bun:test";
import { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { registerTinyCloudCommands } from "./command-registry.js";
import { COMMAND_SUMMARIES, loadCommand, registerStubCommands } from "./command-summaries.js";

function configureRoot(program: Command): Command {
  return program
    .name(CLI_NAME)
    .description("TinyCloud CLI — self-sovereign storage from the terminal")
    .version("0.0.0-test")
    .option("-p, --profile <name>", "Profile to use")
    .option("-H, --host <url>", "TinyCloud node URL")
    .option("-v, --verbose", "Enable verbose output")
    .option("--no-cache", "Disable caching")
    .option("-q, --quiet", "Suppress non-essential output")
    .option("--json", "Force JSON output")
    .option("--no-retry", "Do not retry node busy/timeout answers (monitors and probes); same as TINYCLOUD_RETRY=0")
    .option("--replication", "Enable read-through replication for this invocation")
    .option("--no-replication", "Disable read-through replication for this invocation")
    .option("--replication-debug", "Write replication diagnostics to stderr")
    .option("--no-diagnostic-logs", "Don't record a CLI log for this command");
}

describe("COMMAND_SUMMARIES parity with registerTinyCloudCommands", () => {
  test("stub root help output and command metadata match the full registry byte-for-byte", () => {
    const stubProgram = configureRoot(new Command());
    registerStubCommands(stubProgram);

    const fullProgram = configureRoot(new Command());
    registerTinyCloudCommands(fullProgram);

    expect(stubProgram.commands.map((cmd) => cmd.name())).toEqual(
      fullProgram.commands.map((cmd) => cmd.name()),
    );

    for (let index = 0; index < fullProgram.commands.length; index += 1) {
      const stub = stubProgram.commands[index]!;
      const full = fullProgram.commands[index]!;
      const summary = COMMAND_SUMMARIES[index]!;

      expect(summary.name).toBe(full.name());
      expect(full.aliases()).toEqual([]);
      expect(stub.description()).toBe(full.description());
      expect(Boolean(summary.hasOptions)).toBe(full.options.length > 0);
      expect(stub.registeredArguments.map((arg) => arg.name())).toEqual(
        full.registeredArguments.map((arg) => arg.name()),
      );
    }

    expect(stubProgram.helpInformation()).toBe(fullProgram.helpInformation());
  });

  test("loadCommand replaces the target stub in-place without reordering commands", async () => {
    const program = configureRoot(new Command());
    registerStubCommands(program);

    const beforeOrder = program.commands.map((cmd) => cmd.name());
    expect(await loadCommand("profile", program)).toBe(true);
    expect(await loadCommand("does-not-exist", program)).toBe(false);
    expect(program.commands.map((cmd) => cmd.name())).toEqual(beforeOrder);

    const loadedProfile = program.commands.find((cmd) => cmd.name() === "profile")!;
    expect(loadedProfile.commands.map((sub) => sub.name())).toContain("list");
  });
});
