import { Command } from "commander";
import {
  COMMAND_STUB_METADATA,
  registerStubCommands,
  TC_OPTIONS_BEFORE_COURIER,
  type CommandStubMetadata,
} from "./command-stub-list.js";

export { registerStubCommands, TC_OPTIONS_BEFORE_COURIER };

export interface CommandSummary extends CommandStubMetadata {
  readonly register: (program: Command) => Promise<void>;
}

const COMMAND_LOADERS: Readonly<Record<string, (program: Command) => Promise<void>>> = {
  init: async (program) => {
    const { registerInitCommand } = await import("./commands/init.js");
    registerInitCommand(program);
  },
  onboard: async (program) => {
    const { registerOnboardCommand } = await import("./commands/onboard.js");
    registerOnboardCommand(program);
  },
  context: async (program) => {
    const { registerContextCommand } = await import("./commands/context.js");
    registerContextCommand(program);
  },
  auth: async (program) => {
    const { registerAuthCommand } = await import("./commands/auth-command.js");
    registerAuthCommand(program);
  },
  enable: async (program) => {
    const { registerEnableCommand } = await import("./commands/enable.js");
    registerEnableCommand(program);
  },
  kv: async (program) => {
    const { registerKvCommand } = await import("./commands/kv.js");
    registerKvCommand(program);
  },
  keys: async (program) => {
    const { registerKeysCommand } = await import("./commands/keys.js");
    registerKeysCommand(program);
  },
  replica: async (program) => {
    const { registerReplicaCommand } = await import("./commands/replica-command.js");
    registerReplicaCommand(program);
  },
  courier: async (program) => {
    const { registerCourierCommand } = await import("./commands/courier.js");
    registerCourierCommand(program);
  },
  space: async (program) => {
    const { registerSpaceCommand } = await import("./commands/space.js");
    registerSpaceCommand(program);
  },
  delegation: async (program) => {
    const { registerDelegationCommand } = await import("./commands/delegation.js");
    registerDelegationCommand(program);
  },
  share: async (program) => {
    const { registerConfiguredShareCommand } = await import("./share/register.js");
    await registerConfiguredShareCommand(program);
  },
  node: async (program) => {
    const { registerNodeCommand } = await import("./commands/node.js");
    registerNodeCommand(program);
  },
  setup: async (program) => {
    const { registerSetupCommand } = await import("./commands/setup.js");
    registerSetupCommand(program);
  },
  profile: async (program) => {
    const { registerProfileCommand } = await import("./commands/profile.js");
    registerProfileCommand(program);
  },
  registry: async (program) => {
    const { registerRegistryCommand } = await import("./commands/registry.js");
    registerRegistryCommand(program);
  },
  completion: async (program) => {
    const { registerCompletionCommand } = await import("./commands/completion.js");
    registerCompletionCommand(program);
  },
  vault: async (program) => {
    const { registerVaultCommand } = await import("./commands/vault.js");
    registerVaultCommand(program);
  },
  secrets: async (program) => {
    const { registerSecretsCommand } = await import("./commands/secrets-command.js");
    registerSecretsCommand(program);
  },
  vars: async (program) => {
    const { registerVarsCommand } = await import("./commands/vars.js");
    registerVarsCommand(program);
  },
  doctor: async (program) => {
    const { registerDoctorCommand } = await import("./commands/doctor.js");
    registerDoctorCommand(program);
  },
  sql: async (program) => {
    const { registerSqlCommand } = await import("./commands/sql.js");
    registerSqlCommand(program);
  },
  feed: async (program) => {
    const { registerFeedCommand } = await import("./commands/feed-command.js");
    registerFeedCommand(program);
  },
  hooks: async (program) => {
    const { registerHooksCommand } = await import("./commands/hooks.js");
    registerHooksCommand(program);
  },
  duckdb: async (program) => {
    const { registerDuckdbCommand } = await import("./commands/duckdb.js");
    registerDuckdbCommand(program);
  },
  manifest: async (program) => {
    const { registerManifestCommand } = await import("./commands/manifest.js");
    registerManifestCommand(program);
  },
  knowledge: async (program) => {
    const { registerKnowledgeCommand } = await import("./commands/knowledge.js");
    registerKnowledgeCommand(program);
  },
  apps: async (program) => {
    const { registerAppsCommand } = await import("./commands/apps.js");
    registerAppsCommand(program);
  },
  upgrade: async (program) => {
    const { registerUpgradeCommand } = await import("./commands/upgrade.js");
    registerUpgradeCommand(program);
  },
  status: async (program) => {
    const { registerStatusCommand } = await import("./commands/status.js");
    registerStatusCommand(program);
  },
  account: async (program) => {
    const { registerAccountCommand } = await import("./commands/account.js");
    registerAccountCommand(program);
  },
  "bug-report": async (program) => {
    const { registerBugReportCommand } = await import("./commands/bug-report.js");
    registerBugReportCommand(program);
  },
  watch: async (program) => {
    const { registerWatchCommand } = await import("./commands/watch.js");
    registerWatchCommand(program);
  },
};

/**
 * Full command registry summaries paired with lazy command registration callbacks.
 */
export const COMMAND_SUMMARIES: readonly CommandSummary[] = COMMAND_STUB_METADATA.map((meta) => {
  const register = COMMAND_LOADERS[meta.name];
  if (!register) {
    throw new Error(`Missing command loader for stub "${meta.name}".`);
  }
  return { ...meta, register };
});

export const COMMAND_SUMMARY_BY_NAME: ReadonlyMap<string, CommandSummary> = new Map(
  COMMAND_SUMMARIES.map((summary) => [summary.name, summary]),
);

/**
 * Dynamically import and register only the requested top-level command,
 * replacing its stub in place to preserve help/command ordering.
 */
export async function loadCommand(name: string, program: Command): Promise<boolean> {
  const summary = COMMAND_SUMMARY_BY_NAME.get(name);
  if (!summary) return false;
  const commands = program.commands as Command[];
  const stubIndex = commands.findIndex((cmd) => cmd.name() === name);
  const removedStub = stubIndex >= 0 ? commands.splice(stubIndex, 1)[0] : undefined;
  const beforeCount = commands.length;
  try {
    await summary.register(program);
  } catch (error) {
    if (removedStub && stubIndex >= 0) {
      commands.splice(stubIndex, 0, removedStub);
    }
    throw error;
  }
  if (stubIndex >= 0 && commands.length > beforeCount) {
    const registered = commands.splice(beforeCount, commands.length - beforeCount);
    commands.splice(stubIndex, 0, ...registered);
  }
  return true;
}
