import {
  baseInstall,
  detectInstallKind,
  isAutoUpdateEnabled,
  readPointer,
  readUpdateCheck,
  recordedInstallKind,
  resolveNpm,
  startUpdateCheck,
  updateNotice,
  writeLease
} from "./chunk-7CNZ63JI.js";
import {
  TC_OPTIONS_BEFORE_COURIER,
  loadCommand,
  registerStubCommands
} from "./chunk-OVG5XRUW.js";
import {
  applyNoRetryFlag
} from "./chunk-2C3ZR2UP.js";
import {
  appendDiagnosticLog,
  closeReplication,
  registeredReplications,
  setDiagnosticCommandContext
} from "./chunk-XEHGLPBT.js";
import {
  outputWarnings,
  setJsonOutputRequested,
  shouldOutputJson,
  theme
} from "./chunk-DC652C6H.js";
import {
  CONFIG_DIR
} from "./chunk-URRWHAPK.js";
import "./chunk-G3PMV62Z.js";

// src/index.ts
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { fileURLToPath } from "url";
import { Command, CommanderError } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf-8")
);
var base = baseInstall();
var installKind = detectInstallKind(base.packageDir, process.cwd(), homedir());
var verifiedKind = recordedInstallKind(base.root, base.packageDir, base.version);
var selfUpdating = installKind === "npm-global" || installKind === "bun-global" || verifiedKind !== null;
var program = new Command();
program.exitOverride();
var commandStartedAt = Date.now();
function fullCommandName(command) {
  const names = [];
  let current = command;
  while (current && current !== program) {
    names.push(current.name());
    current = current.parent;
  }
  return names.reverse().join(" ");
}
program.name(CLI_NAME).description("TinyCloud CLI \u2014 self-sovereign storage from the terminal").version(version).option("-p, --profile <name>", "Profile to use").option("-H, --host <url>", "TinyCloud node URL").option("-v, --verbose", "Enable verbose output").option("--no-cache", "Disable caching").option("-q, --quiet", "Suppress non-essential output").option("--json", "Force JSON output").option("--no-retry", "Do not retry node busy/timeout answers (monitors and probes); same as TINYCLOUD_RETRY=0").option("--replication", "Enable read-through replication for this invocation").option("--no-replication", "Disable read-through replication for this invocation").option("--replication-debug", "Write replication diagnostics to stderr").option("--no-diagnostic-logs", "Don't record a CLI log for this command");
program.hook("preAction", async (hookedCommand, actionCommand) => {
  const opts = hookedCommand.optsWithGlobals();
  setJsonOutputRequested(opts.json === true);
  applyNoRetryFlag(opts);
  const parentName = hookedCommand.parent?.name();
  const isShareCommand = parentName === "share" || hookedCommand.name() === "share";
  if (!opts.quiet && !isShareCommand && !shouldOutputJson() && process.env.TC_HIDE_BANNER !== "1") {
    const { emitBanner } = await import("./banner-NCIU6FGC.js");
    emitBanner(version);
  }
  const commandName = hookedCommand.name();
  const isRootCommand = hookedCommand === program;
  const fullCommand = fullCommandName(hookedCommand);
  setDiagnosticCommandContext({
    command: fullCommandName(actionCommand),
    args: process.argv.slice(2),
    disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || opts.diagnosticLogs === false,
    cliVersion: version
  });
  commandStartedAt = Date.now();
  const actionFullCommand = fullCommandName(actionCommand);
  const skipGuard = isRootCommand || ["init", "setup", "node", "doctor", "completion", "help", "upgrade", "status"].includes(commandName) || actionFullCommand === "setup" || actionFullCommand === "node" || actionFullCommand.startsWith("node ") || fullCommand === "profile create" || fullCommand === "registry show";
  if (!skipGuard && !opts.quiet && !shouldOutputJson()) {
    try {
      const { ProfileManager } = await import("./profiles-ZLERBAD2.js");
      const config = await ProfileManager.getConfig();
      const profileName = opts.profile || config.defaultProfile;
      const hasProfile = await ProfileManager.profileExists(profileName);
      if (!hasProfile) {
        process.stderr.write(theme.warn("\u26A0 No profile configured.") + " " + theme.muted(`Run: ${CLI_NAME} init`) + "\n\n");
      } else {
        const key = await ProfileManager.getKey(profileName);
        if (!key) {
          process.stderr.write(theme.warn("\u26A0 No key found.") + " " + theme.muted(`Run: ${CLI_NAME} init`) + "\n\n");
        }
      }
    } catch {
    }
  }
});
program.hook("postAction", async (_hookedCommand, actionCommand) => {
  outputWarnings([]);
  if (actionCommand.name() === "bug-report") return;
  await appendDiagnosticLog({
    root: CONFIG_DIR,
    disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || actionCommand.optsWithGlobals().diagnosticLogs === false,
    entry: {
      command: fullCommandName(actionCommand),
      args: process.argv.slice(2),
      exitCode: 0,
      cliVersion: version,
      nodeVersion: process.version,
      durationMs: Date.now() - commandStartedAt
    }
  }).catch(() => void 0);
});
var argv = process.argv.slice(2);
var globalLongOptionsWithValues = { "--profile": true, "--host": true };
var globalShortOptionsWithValues = { p: true, H: true };
function parseLeadingTokens(values, limit = 2) {
  const tokens = [];
  let rootShortCircuit2 = false;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--") {
      for (const trailing of values.slice(index + 1)) {
        tokens.push(trailing);
        if (tokens.length >= limit) break;
      }
      break;
    }
    if (value.startsWith("--")) {
      if (tokens.length === 0 && (value === "--help" || value === "--version")) rootShortCircuit2 = true;
      if (globalLongOptionsWithValues[value]) index += 1;
      continue;
    }
    if (value.length > 1 && value.startsWith("-")) {
      for (let char = 1; char < value.length; char += 1) {
        const ch = value[char];
        if (tokens.length === 0 && (ch === "h" || ch === "V")) rootShortCircuit2 = true;
        if (!globalShortOptionsWithValues[ch]) continue;
        if (char === value.length - 1) index += 1;
        break;
      }
      continue;
    }
    tokens.push(value);
    if (tokens.length >= limit) break;
  }
  return { tokens, rootShortCircuit: rootShortCircuit2 };
}
program.addHelpText("before", () => `${theme.label("Version:")} ${theme.value(version)}
`);
program.addHelpText("afterAll", () => {
  if (!process.stdout.isTTY) return "";
  return `
${theme.heading("Examples:")}
  ${theme.command(`${CLI_NAME} init`)}                              ${theme.muted("Set up a profile and generate keys")}
  ${theme.command(`${CLI_NAME} auth login`)}                        ${theme.muted("Authenticate via browser")}
  ${theme.command(`${CLI_NAME} kv put greeting "Hello"`)}           ${theme.muted("Store a value")}
  ${theme.command(`${CLI_NAME} kv list`)}                           ${theme.muted("List all keys")}
  ${theme.command(`${CLI_NAME} secrets network init`)}              ${theme.muted("Create the default secrets network")}
  ${theme.command(`${CLI_NAME} account apps list`)}                 ${theme.muted("List registered account apps")}
  ${theme.command(`${CLI_NAME} delegation create --to did:pkh:...`)}  ${theme.muted("Grant access to another user")}
  ${theme.command(`${CLI_NAME} space list`)}                        ${theme.muted("Show your spaces")}

${theme.muted("Docs:")} ${theme.accent("https://docs.tinycloud.xyz/cli")}
${theme.muted("Repo:")} ${theme.accent("https://github.com/tinycloudlabs/web-sdk")}
`;
});
var { tokens: [commandToken, subcommandToken], rootShortCircuit } = parseLeadingTokens(argv, 2);
setDiagnosticCommandContext({
  command: commandToken ?? "unknown",
  args: argv,
  disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || argv.includes("--no-diagnostic-logs"),
  cliVersion: version
});
async function showUpdateNotice() {
  const autoUpdateEnabled = isAutoUpdateEnabled(process.env);
  const shouldRenderNotice = autoUpdateEnabled && Number(process.exitCode ?? 0) === 0 && program.opts().quiet !== true && !shouldOutputJson() && process.stderr.isTTY === true;
  if (!selfUpdating && !shouldRenderNotice) return;
  const {
    autoUpdateCovers,
    autoUpdateOffReason,
    pendingSwitch,
    readGlobalConfig,
    startAutoUpdateIfDue,
    startBackgroundUpdate,
    takeAutoUpdateNotices
  } = await import("./self-update-RBBN26YT.js");
  const cachePath = join(CONFIG_DIR, "update-check.json");
  let backgroundStarted = false;
  if (selfUpdating && commandToken !== "upgrade") {
    try {
      if (autoUpdateOffReason(process.env, readGlobalConfig()) === null) {
        const entry = join(base.packageDir, "dist", "update-check-entry.js");
        backgroundStarted = startAutoUpdateIfDue(base.root, Date.now(), () => startBackgroundUpdate(entry, version, cachePath));
      }
    } catch (error) {
      if (process.env.TC_DEBUG === "1") process.stderr.write(`auto-update start failed: ${error instanceof Error ? error.stack : String(error)}
`);
    }
  }
  if (!shouldRenderNotice) return;
  try {
    const check = readUpdateCheck(version, cachePath);
    if (check.due && !backgroundStarted) startUpdateCheck(fileURLToPath(new URL("./update-check-entry.js", import.meta.url)), version, cachePath);
    const offReason = autoUpdateOffReason(process.env, readGlobalConfig());
    const npmFound = resolveNpm(process.env) !== null;
    const pinned = pinnedHere();
    if (verifiedKind !== null) {
      for (const line of takeAutoUpdateNotices(base.root, version, offReason === null && npmFound && !pinned)) process.stderr.write(`${line}
`);
    }
    const offered = check.version && autoUpdateCovers({
      installKind: verifiedKind ?? "unknown",
      current: version,
      available: check.version,
      offReason,
      npmOnPath: npmFound,
      pinned
    }) ? null : check.version;
    if (offered) process.stderr.write(`${updateNotice(installKind, version, offered)}
`);
    const pending = selfUpdating ? pendingSwitch(base.root, version) : null;
    if (pending) process.stderr.write(`TinyCloud CLI ${pending} is ready. Restart Courier to finish the update.
`);
  } catch (error) {
    if (process.env.TC_DEBUG === "1") process.stderr.write(`update notice failed: ${error instanceof Error ? error.stack : String(error)}
`);
  }
}
function pinnedHere() {
  const pointer = readPointer(base.root);
  return pointer?.base === base.version && pointer.pinned === true;
}
var isFeedWatchDaemon = commandToken === "feed" && subcommandToken === "watch" && !argv.includes("--install-service") && !argv.includes("--uninstall-service") && !argv.includes("--service-status");
var isUnifiedWatchDaemon = commandToken === "watch" && !argv.includes("--install-service") && !argv.includes("--uninstall-service") && !argv.includes("--service-status");
if (selfUpdating && (argv[0] === "courier" || isFeedWatchDaemon || isUnifiedWatchDaemon || version !== base.version)) {
  writeLease(base.root, { version, courier: argv[0] === "courier" });
}
if (argv[0] === "courier") {
  const { loadCourierEntry } = await import("./courier-loader-CJ6X44LW.js");
  const code = await (await loadCourierEntry()).runCourier(argv.slice(1));
  if (code !== 0) process.exit(code);
} else if (commandToken === "courier") {
  process.stderr.write(`${TC_OPTIONS_BEFORE_COURIER}
`);
  process.exit(2);
} else {
  registerStubCommands(program);
  if (!rootShortCircuit) {
    const targetCommand = commandToken === "help" ? subcommandToken : commandToken;
    if (targetCommand) {
      await loadCommand(targetCommand, program);
    }
  }
  try {
    await program.parseAsync(process.argv);
    process.stdin.unref?.();
    if (registeredReplications().size > 0 && await closeReplication()) {
      process.exitCode = 0;
      await showUpdateNotice();
      await new Promise((resolve) => process.stdout.write("", () => resolve()));
      await new Promise((resolve) => process.stderr.write("", () => resolve()));
      process.exit();
    }
    await showUpdateNotice();
  } catch (error) {
    if (error instanceof CommanderError) {
      process.exitCode = error.exitCode;
      await showUpdateNotice();
      await new Promise((resolve) => process.stderr.write("", () => resolve()));
      process.exit(error.exitCode);
    } else {
      const { handleError } = await import("./errors-7TVVWU4M.js");
      await handleError(error);
    }
  }
}
//# sourceMappingURL=index.js.map