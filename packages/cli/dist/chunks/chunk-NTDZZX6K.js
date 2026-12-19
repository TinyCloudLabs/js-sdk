// src/command-stub-list.ts
import { Help } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var TC_OPTIONS_BEFORE_COURIER = `${CLI_NAME} courier takes no ${CLI_NAME} options and does not use ${CLI_NAME} profiles; Courier keeps its own profile in $COURIER_HOME (default ~/.courier). Put flags after "courier", e.g. ${CLI_NAME} courier init --host <url>.`;
var COMMAND_STUB_METADATA = [
  { name: "init", description: "Initialize a new TinyCloud profile", hasOptions: true },
  {
    name: "onboard",
    description: "Sets up this computer with its owner's OpenKey approval: a 7-day starting grant that renews for up to 90 days (with --with feed, only what the Feed needs). Prints a short approval link, then collects, checks and saves the result. An interrupted run resumes when the same command runs again.",
    hasOptions: true
  },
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
  { name: "watch", description: "Watch feed responses, Courier metadata events, and credential expiry on a unified stream", hasOptions: true }
];
var COMMAND_STUB_NAMES = new Set(
  COMMAND_STUB_METADATA.map((entry) => entry.name)
);

// src/command-summaries.ts
var COMMAND_LOADERS = {
  init: async (program) => {
    const { registerInitCommand } = await import("./init-L6MCFXLF.js");
    registerInitCommand(program);
  },
  onboard: async (program) => {
    const { registerOnboardCommand } = await import("./onboard-OTDMHOK3.js");
    registerOnboardCommand(program);
  },
  context: async (program) => {
    const { registerContextCommand } = await import("./context-CAK7KIG5.js");
    registerContextCommand(program);
  },
  auth: async (program) => {
    const { registerAuthCommand } = await import("./auth-command-R4KIDX76.js");
    registerAuthCommand(program);
  },
  enable: async (program) => {
    const { registerEnableCommand } = await import("./enable-GC5PPUKF.js");
    registerEnableCommand(program);
  },
  kv: async (program) => {
    const { registerKvCommand } = await import("./kv-447D7YNB.js");
    registerKvCommand(program);
  },
  keys: async (program) => {
    const { registerKeysCommand } = await import("./keys-CTP2KDST.js");
    registerKeysCommand(program);
  },
  replica: async (program) => {
    const { registerReplicaCommand } = await import("./replica-command-4E5GS3UY.js");
    registerReplicaCommand(program);
  },
  courier: async (program) => {
    const { registerCourierCommand } = await import("./courier-GSIK6Z6L.js");
    registerCourierCommand(program);
  },
  space: async (program) => {
    const { registerSpaceCommand } = await import("./space-5R255E5C.js");
    registerSpaceCommand(program);
  },
  delegation: async (program) => {
    const { registerDelegationCommand } = await import("./delegation-KGXG3QCD.js");
    registerDelegationCommand(program);
  },
  share: async (program) => {
    const { registerConfiguredShareCommand } = await import("./register-5GEQEWCK.js");
    await registerConfiguredShareCommand(program);
  },
  node: async (program) => {
    const { registerNodeCommand } = await import("./node-W6TY25DT.js");
    registerNodeCommand(program);
  },
  setup: async (program) => {
    const { registerSetupCommand } = await import("./setup-P7DECMBC.js");
    registerSetupCommand(program);
  },
  profile: async (program) => {
    const { registerProfileCommand } = await import("./profile-U6YXPNLG.js");
    registerProfileCommand(program);
  },
  registry: async (program) => {
    const { registerRegistryCommand } = await import("./registry-L6BA2IEI.js");
    registerRegistryCommand(program);
  },
  completion: async (program) => {
    const { registerCompletionCommand } = await import("./completion-MKZCMVAU.js");
    registerCompletionCommand(program);
  },
  vault: async (program) => {
    const { registerVaultCommand } = await import("./vault-TEFSKQBN.js");
    registerVaultCommand(program);
  },
  secrets: async (program) => {
    const { registerSecretsCommand } = await import("./secrets-command-KN3LFIAB.js");
    registerSecretsCommand(program);
  },
  vars: async (program) => {
    const { registerVarsCommand } = await import("./vars-2FU4VXJW.js");
    registerVarsCommand(program);
  },
  doctor: async (program) => {
    const { registerDoctorCommand } = await import("./doctor-ER37RJI3.js");
    registerDoctorCommand(program);
  },
  sql: async (program) => {
    const { registerSqlCommand } = await import("./sql-B7UKGOX7.js");
    registerSqlCommand(program);
  },
  feed: async (program) => {
    const { registerFeedCommand } = await import("./feed-command-USEBVPR4.js");
    registerFeedCommand(program);
  },
  duckdb: async (program) => {
    const { registerDuckdbCommand } = await import("./duckdb-6VDCD3IZ.js");
    registerDuckdbCommand(program);
  },
  manifest: async (program) => {
    const { registerManifestCommand } = await import("./manifest-UH4NPU2Y.js");
    registerManifestCommand(program);
  },
  knowledge: async (program) => {
    const { registerKnowledgeCommand } = await import("./knowledge-W37WHZQV.js");
    registerKnowledgeCommand(program);
  },
  apps: async (program) => {
    const { registerAppsCommand } = await import("./apps-CRPWZHG2.js");
    registerAppsCommand(program);
  },
  upgrade: async (program) => {
    const { registerUpgradeCommand } = await import("./upgrade-6I5ILSYR.js");
    registerUpgradeCommand(program);
  },
  status: async (program) => {
    const { registerStatusCommand } = await import("./status-UBACSMYJ.js");
    registerStatusCommand(program);
  },
  account: async (program) => {
    const { registerAccountCommand } = await import("./account-ASKXTB6Q.js");
    registerAccountCommand(program);
  },
  "bug-report": async (program) => {
    const { registerBugReportCommand } = await import("./bug-report-QVY6L33A.js");
    registerBugReportCommand(program);
  },
  watch: async (program) => {
    const { registerWatchCommand } = await import("./watch-LWWWJB6T.js");
    registerWatchCommand(program);
  }
};
var COMMAND_SUMMARIES = COMMAND_STUB_METADATA.map((meta) => {
  const register = COMMAND_LOADERS[meta.name];
  if (!register) {
    throw new Error(`Missing command loader for stub "${meta.name}".`);
  }
  return { ...meta, register };
});
var COMMAND_SUMMARY_BY_NAME = new Map(
  COMMAND_SUMMARIES.map((summary) => [summary.name, summary])
);
async function loadCommand(name, program) {
  const summary = COMMAND_SUMMARY_BY_NAME.get(name);
  if (!summary) return false;
  const commands = program.commands;
  const stubIndex = commands.findIndex((cmd) => cmd.name() === name);
  const removedStub = stubIndex >= 0 ? commands.splice(stubIndex, 1)[0] : void 0;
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

export {
  TC_OPTIONS_BEFORE_COURIER,
  loadCommand
};
//# sourceMappingURL=chunk-NTDZZX6K.js.map