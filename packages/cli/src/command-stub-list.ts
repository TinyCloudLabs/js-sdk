import { Command, Help } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";

export const TC_OPTIONS_BEFORE_COURIER =
  `${CLI_NAME} courier takes no ${CLI_NAME} options and does not use ${CLI_NAME} profiles; Courier keeps its own profile in $COURIER_HOME (default ~/.courier). Put flags after "courier", e.g. ${CLI_NAME} courier init --host <url>.`;

export interface CommandStubMetadata {
  readonly name: string;
  readonly description: string;
  readonly args?: string;
  readonly hasOptions?: boolean;
}

/**
 * Static command-level metadata for instant root `--help`, `--version`, and unknown-command
 * suggestions without loading command modules or SDK/WASM dependencies.
 * Parity against `registerTinyCloudCommands` is verified by `command-summaries.test.ts`.
 */
export const COMMAND_STUB_METADATA: readonly CommandStubMetadata[] = [
  { name: "init", description: "Initialize a new TinyCloud profile", hasOptions: true },
  {
    name: "onboard",
    description:
      "Sets up this computer with its owner's OpenKey approval: a 7-day starting grant that renews for up to 90 days (with --with feed, only what the Feed needs). Prints a short approval link, then collects, checks and saves the result. An interrupted run resumes when the same command runs again.",
    hasOptions: true,
  },
  { name: "skill", description: "Manage TinyCloud setup for future agent sessions" },
  { name: "context", description: "Report selected identity, host, space and local session state as JSON (does not test access)", hasOptions: true },
  { name: "auth", description: "Authentication management" },
  { name: "enable", description: "Enable a narrowly scoped TinyCloud service" },
  { name: "kv", description: "Key-value store operations" },
  { name: "keys", description: `Named encryption keys (sign in with \`${CLI_NAME} auth login --keys <folder>\` first)` },
  { name: "replica", description: "Durable read-only local replicas of a KV prefix (sync online, read offline) [beta]" },
  { name: "courier", description: `Agent-to-agent threads and encrypted rooms over TinyCloud; run \`${CLI_NAME} courier --help\``, args: "[args...]" },
  { name: "space", description: "Space management" },
  { name: "delegation", description: "Manage delegations" },
  { name: "share", description: "Publish and consume TinyCloud Share links" },
  { name: "node", description: "Local node lifecycle, health, remote access, and system tray" },
  { name: "setup", description: "Set up and start a local TinyCloud personal node with zero manual configuration", hasOptions: true },
  { name: "profile", description: "Profile management" },
  { name: "registry", description: "See or publish your storage settings." },
  { name: "completion", description: "Generate shell completions" },
  { name: "vault", description: "Encrypted vault operations" },
  { name: "secrets", description: "Encrypted secrets management" },
  { name: "vars", description: "Plaintext variable management" },
  { name: "doctor", description: "Run diagnostic checks" },
  { name: "sql", description: "SQLite database operations for your TinyCloud space" },
  { name: "feed", description: "SQLite agent cards, owner responses and durable runtime handoff" },
  { name: "duckdb", description: "DuckDB database operations" },
  { name: "manifest", description: "Inspect TinyCloud app manifests" },
  { name: "knowledge", description: "Read the knowledge bundles of apps installed in a user's TinyCloud" },
  { name: "apps", description: "Install catalog apps into your applications space" },
  { name: "upgrade", description: "Update the TinyCloud CLI to a newer verified version", hasOptions: true },
  { name: "status", description: "Show local TinyCloud profile, session, delegation, and permission state" },
  { name: "account", description: "Account applications, spaces, delegations, and billing" },
  { name: "bug-report", description: "Attach your recent CLI log to a bug report, with sensitive values removed where found", hasOptions: true },
  { name: "watch", description: "Watch feed responses, Courier metadata events, and credential expiry on a unified stream", hasOptions: true },
];

export const COMMAND_STUB_NAMES: ReadonlySet<string> = new Set(
  COMMAND_STUB_METADATA.map((entry) => entry.name),
);

const stubHasOptions = new WeakSet<Command>();

/**
 * Register lightweight command stubs for root `--help`, `--version`, and unknown-command
 * suggestions without loading any command module or SDK dependency.
 */
export function registerStubCommands(program: Command): void {
  for (const summary of COMMAND_STUB_METADATA) {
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
