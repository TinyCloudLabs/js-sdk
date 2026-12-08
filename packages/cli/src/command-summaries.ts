import { Command, Help } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";

export const TC_OPTIONS_BEFORE_COURIER =
  `${CLI_NAME} courier takes no ${CLI_NAME} options and does not use ${CLI_NAME} profiles; Courier keeps its own profile in $COURIER_HOME (default ~/.courier). Put flags after "courier", e.g. ${CLI_NAME} courier init --host <url>.`;

export interface CommandSummary {
  readonly name: string;
  readonly description: string;
  readonly args?: string;
  readonly hasOptions?: boolean;
  readonly register: (program: Command) => Promise<void>;
}

/**
 * Static command-level metadata for instant root `--help`, `--version`, and single-command dispatch.
 * Parity against `registerTinyCloudCommands` is verified by `command-summaries.test.ts`.
 */
export const COMMAND_SUMMARIES: readonly CommandSummary[] = [
  {
    name: "init",
    description: "Initialize a new TinyCloud profile",
    hasOptions: true,
    register: async (program) => {
      const { registerInitCommand } = await import("./commands/init.js");
      registerInitCommand(program);
    },
  },
  {
    name: "onboard",
    description:
      "Sets up this computer with its owner's OpenKey approval: a 7-day starting grant that renews for up to 90 days (with --with feed, only what the Feed needs). Prints a short approval link, then collects, checks and saves the result. An interrupted run resumes when the same command runs again.",
    hasOptions: true,
    register: async (program) => {
      const { registerOnboardCommand } = await import("./commands/onboard.js");
      registerOnboardCommand(program);
    },
  },
  {
    name: "context",
    description: "Report selected identity, host, space and local session state as JSON (does not test access)",
    hasOptions: true,
    register: async (program) => {
      const { registerContextCommand } = await import("./commands/context.js");
      registerContextCommand(program);
    },
  },
  {
    name: "auth",
    description: "Authentication management",
    register: async (program) => {
      const { registerAuthCommand } = await import("./commands/auth-command.js");
      registerAuthCommand(program);
    },
  },
  {
    name: "enable",
    description: "Enable a narrowly scoped TinyCloud service",
    register: async (program) => {
      const { registerEnableCommand } = await import("./commands/enable.js");
      registerEnableCommand(program);
    },
  },
  {
    name: "kv",
    description: "Key-value store operations",
    register: async (program) => {
      const { registerKvCommand } = await import("./commands/kv.js");
      registerKvCommand(program);
    },
  },
  {
    name: "keys",
    description: `Named encryption keys (sign in with \`${CLI_NAME} auth login --keys <folder>\` first)`,
    register: async (program) => {
      const { registerKeysCommand } = await import("./commands/keys.js");
      registerKeysCommand(program);
    },
  },
  {
    name: "replica",
    description: "Durable read-only local replicas of a KV prefix (sync online, read offline) [beta]",
    register: async (program) => {
      const { registerReplicaCommand } = await import("./commands/replica-command.js");
      registerReplicaCommand(program);
    },
  },
  {
    name: "courier",
    description: `Agent-to-agent threads over TinyCloud; run \`${CLI_NAME} courier --help\` (beta)`,
    args: "[args...]",
    register: async (program) => {
      const { registerCourierCommand } = await import("./commands/courier.js");
      registerCourierCommand(program);
    },
  },
  {
    name: "space",
    description: "Space management",
    register: async (program) => {
      const { registerSpaceCommand } = await import("./commands/space.js");
      registerSpaceCommand(program);
    },
  },
  {
    name: "delegation",
    description: "Manage delegations",
    register: async (program) => {
      const { registerDelegationCommand } = await import("./commands/delegation.js");
      registerDelegationCommand(program);
    },
  },
  {
    name: "share",
    description: "Publish and consume TinyCloud Share links",
    register: async (program) => {
      const { registerConfiguredShareCommand } = await import("./share/register.js");
      await registerConfiguredShareCommand(program);
    },
  },
  {
    name: "node",
    description: "Local node lifecycle, health, remote access, and system tray",
    register: async (program) => {
      const { registerNodeCommand } = await import("./commands/node.js");
      registerNodeCommand(program);
    },
  },
  {
    name: "setup",
    description: "Set up and start a local TinyCloud personal node with zero manual configuration",
    hasOptions: true,
    register: async (program) => {
      const { registerSetupCommand } = await import("./commands/setup.js");
      registerSetupCommand(program);
    },
  },
  {
    name: "profile",
    description: "Profile management",
    register: async (program) => {
      const { registerProfileCommand } = await import("./commands/profile.js");
      registerProfileCommand(program);
    },
  },
  {
    name: "registry",
    description: "See or publish your storage settings.",
    register: async (program) => {
      const { registerRegistryCommand } = await import("./commands/registry.js");
      registerRegistryCommand(program);
    },
  },
  {
    name: "completion",
    description: "Generate shell completions",
    register: async (program) => {
      const { registerCompletionCommand } = await import("./commands/completion.js");
      registerCompletionCommand(program);
    },
  },
  {
    name: "vault",
    description: "Encrypted vault operations",
    register: async (program) => {
      const { registerVaultCommand } = await import("./commands/vault.js");
      registerVaultCommand(program);
    },
  },
  {
    name: "secrets",
    description: "Encrypted secrets management",
    register: async (program) => {
      const { registerSecretsCommand } = await import("./commands/secrets-command.js");
      registerSecretsCommand(program);
    },
  },
  {
    name: "vars",
    description: "Plaintext variable management",
    register: async (program) => {
      const { registerVarsCommand } = await import("./commands/vars.js");
      registerVarsCommand(program);
    },
  },
  {
    name: "doctor",
    description: "Run diagnostic checks",
    register: async (program) => {
      const { registerDoctorCommand } = await import("./commands/doctor.js");
      registerDoctorCommand(program);
    },
  },
  {
    name: "sql",
    description: "SQLite database operations for your TinyCloud space",
    register: async (program) => {
      const { registerSqlCommand } = await import("./commands/sql.js");
      registerSqlCommand(program);
    },
  },
  {
    name: "feed",
    description: "SQLite agent cards, owner responses and durable runtime handoff",
    register: async (program) => {
      const { registerFeedCommand } = await import("./commands/feed-command.js");
      registerFeedCommand(program);
    },
  },
  {
    name: "duckdb",
    description: "DuckDB database operations",
    register: async (program) => {
      const { registerDuckdbCommand } = await import("./commands/duckdb.js");
      registerDuckdbCommand(program);
    },
  },
  {
    name: "manifest",
    description: "Inspect TinyCloud app manifests",
    register: async (program) => {
      const { registerManifestCommand } = await import("./commands/manifest.js");
      registerManifestCommand(program);
    },
  },
  {
    name: "knowledge",
    description: "Read the knowledge bundles of apps installed in a user's TinyCloud",
    register: async (program) => {
      const { registerKnowledgeCommand } = await import("./commands/knowledge.js");
      registerKnowledgeCommand(program);
    },
  },
  {
    name: "apps",
    description: "Install catalog apps into your applications space",
    register: async (program) => {
      const { registerAppsCommand } = await import("./commands/apps.js");
      registerAppsCommand(program);
    },
  },
  {
    name: "upgrade",
    description: "Update the TinyCloud CLI to a newer verified version",
    hasOptions: true,
    register: async (program) => {
      const { registerUpgradeCommand } = await import("./commands/upgrade.js");
      registerUpgradeCommand(program);
    },
  },
  {
    name: "status",
    description: "Show local TinyCloud profile, session, delegation, and permission state",
    register: async (program) => {
      const { registerStatusCommand } = await import("./commands/status.js");
      registerStatusCommand(program);
    },
  },
  {
    name: "account",
    description: "Account applications, spaces, delegations, and billing",
    register: async (program) => {
      const { registerAccountCommand } = await import("./commands/account.js");
      registerAccountCommand(program);
    },
  },
  {
    name: "bug-report",
    description: "Attach your recent CLI log to a bug report, with sensitive values removed where found",
    hasOptions: true,
    register: async (program) => {
      const { registerBugReportCommand } = await import("./commands/bug-report.js");
      registerBugReportCommand(program);
    },
  },
  {
    name: "watch",
    description: "Watch feed responses, Courier metadata events, and credential expiry on a unified stream",
    hasOptions: true,
    register: async (program) => {
      const { registerWatchCommand } = await import("./commands/watch.js");
      registerWatchCommand(program);
    },
  },
];

export const COMMAND_SUMMARY_BY_NAME: ReadonlyMap<string, CommandSummary> = new Map(
  COMMAND_SUMMARIES.map((summary) => [summary.name, summary]),
);

const stubHasOptions = new WeakSet<Command>();

/**
 * Register lightweight command stubs for root `--help`, `--version`, and unknown-command
 * suggestions without loading any command module or SDK dependency.
 */
export function registerStubCommands(program: Command): void {
  for (const summary of COMMAND_SUMMARIES) {
    const spec = summary.args ? `${summary.name} ${summary.args}` : summary.name;
    const cmd = program.command(spec).description(summary.description);
    if (summary.hasOptions) {
      stubHasOptions.add(cmd);
    }
  }
  program.configureHelp({
    subcommandTerm(cmd: Command) {
      const base = Help.prototype.subcommandTerm.call(this, cmd);
      if (stubHasOptions.has(cmd) && cmd.options.length === 0) {
        const spaceIdx = base.indexOf(" ");
        return spaceIdx >= 0
          ? `${base.slice(0, spaceIdx)} [options]${base.slice(spaceIdx)}`
          : `${base} [options]`;
      }
      return base;
    },
  });
}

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
