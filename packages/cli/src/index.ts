import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Command, CommanderError } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { COMMAND_STUB_NAMES, registerStubCommands, TC_OPTIONS_BEFORE_COURIER } from "./command-stub-list.js";
import { CONFIG_DIR } from "./config/constants.js";
import { detectInstallKind, isAutoUpdateEnabled, readUpdateCheck, startUpdateCheck, updateNotice } from "./lib/auto-update.js";
import { loadCourierEntry } from "./lib/courier-loader.js";
import { appendDiagnosticLog, setDiagnosticCommandContext } from "./lib/diagnostic-logs.js";
import { recordedInstallKind } from "./lib/install-kind.js";
import { resolveNpm } from "./lib/npm-command.js";
import { closeReplication, registeredReplications } from "./lib/replication-registry.js";
import { applyNoRetryFlag } from "./lib/retry-policy.js";
import { recordCommandEntry } from "./lib/command-entry.js";
import { baseInstall, readPointer, writeLease } from "./lib/versions.js";
import { setJsonOutputRequested, shouldOutputJson, outputWarnings } from "./output/formatter.js";
import { theme } from "./output/theme.js";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
);
// TC-4276: this process's global install, and whether it may update itself (npm or bun global installs only).
// `detectInstallKind` is a path guess; `verifiedKind` is what the background pass or `upgrade` verified (with npm and
// bun themselves) for this exact global install, null until one of them has run.
const base = baseInstall();
const installKind = detectInstallKind(base.packageDir, process.cwd(), homedir());
const verifiedKind = recordedInstallKind(base.root, base.packageDir, base.version);
const selfUpdating = installKind === "npm-global" || installKind === "bun-global" || verifiedKind !== null;

type LegacyEntry = typeof import("./legacy-entry.js");
let legacyEntryPromise: Promise<LegacyEntry> | undefined;

function loadLegacyEntry(): Promise<LegacyEntry> {
  if (!legacyEntryPromise) {
    const dynamicImport = new Function("specifier", "return import(specifier)") as (
      specifier: string,
    ) => Promise<LegacyEntry>;
    const specifier = import.meta.url.endsWith(".ts")
      ? new URL("./legacy-entry.ts", import.meta.url).href
      : new URL("./legacy-entry.js", import.meta.url).href;
    legacyEntryPromise = dynamicImport(specifier);
  }
  return legacyEntryPromise;
}

const program = new Command();
program.exitOverride();
let commandStartedAt = recordCommandEntry();

function fullCommandName(command: Command): string {
  const names: string[] = [];
  let current: Command | null = command;
  while (current && current !== program) {
    names.push(current.name());
    current = current.parent;
  }
  return names.reverse().join(" ");
}

// Ubuntu's iproute2 ships /usr/sbin/tc, so the CLI is also installed as `tinycloud`.
// Help, usage and hints name whichever bin was invoked.
program
  .name(CLI_NAME)
  .description("TinyCloud CLI — self-sovereign storage from the terminal")
  .version(version)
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

program.hook("preAction", async (hookedCommand, actionCommand) => {
  const opts = hookedCommand.optsWithGlobals();
  setJsonOutputRequested(opts.json === true || isSkillPlan);
  applyNoRetryFlag(opts);
  const parentName = hookedCommand.parent?.name();
  const isShareCommand = parentName === "share" || hookedCommand.name() === "share";
  if (!opts.quiet && !isShareCommand && !shouldOutputJson() && process.env.TC_HIDE_BANNER !== "1") {
    const { emitBanner } = await loadLegacyEntry();
    emitBanner(version);
  }

  // Config guard — warn if not configured for auth-required commands
  const commandName = hookedCommand.name();
  const isRootCommand = hookedCommand === program;
  const fullCommand = fullCommandName(hookedCommand);
  setDiagnosticCommandContext({
    command: fullCommandName(actionCommand),
    args: process.argv.slice(2),
    disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || opts.diagnosticLogs === false,
    cliVersion: version,
  });
  commandStartedAt = recordCommandEntry();
  const actionFullCommand = fullCommandName(actionCommand);
  const skipGuard = isRootCommand || ["init", "setup", "node", "doctor", "completion", "help", "upgrade", "status"].includes(commandName) ||
                    actionFullCommand === "setup" || actionFullCommand === "node" || actionFullCommand.startsWith("node ") ||
                    actionCommand.parent?.name() === "skill" ||
                    fullCommand === "profile create" || fullCommand === "registry show";
  if (!skipGuard && !opts.quiet && !shouldOutputJson()) {
    try {
      const { ProfileManager } = await loadLegacyEntry();
      const config = await ProfileManager.getConfig();
      const profileName = opts.profile || config.defaultProfile;
      const hasProfile = await ProfileManager.profileExists(profileName);
      if (!hasProfile) {
        process.stderr.write(theme.warn("⚠ No profile configured.") + " " + theme.muted(`Run: ${CLI_NAME} init`) + "\n\n");
      } else {
        const key = await ProfileManager.getKey(profileName);
        if (!key) {
          process.stderr.write(theme.warn("⚠ No key found.") + " " + theme.muted(`Run: ${CLI_NAME} init`) + "\n\n");
        }
      }
    } catch {
      // Config dir doesn't exist yet — that's fine, commands will handle it
    }
  }
});

program.hook("postAction", async (_hookedCommand, actionCommand) => {
  outputWarnings([]);
  if (actionCommand.name() === "bug-report" || actionCommand.parent?.name() === "skill") return;
  await appendDiagnosticLog({
    root: CONFIG_DIR,
    disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || actionCommand.optsWithGlobals().diagnosticLogs === false,
    entry: {
      command: fullCommandName(actionCommand),
      args: process.argv.slice(2),
      exitCode: 0,
      cliVersion: version,
      nodeVersion: process.version,
      durationMs: Date.now() - commandStartedAt,
    },
  }).catch(() => undefined);
});

const argv = process.argv.slice(2);
// Mirrors Commander's parsing of tc's global options: clustered shorts (-vp p, -vpp),
// attached values (-Hurl, --host=url), separate values and `--`.
const globalLongOptionsWithValues: Record<string, true> = { "--profile": true, "--host": true };
const globalShortOptionsWithValues: Record<string, true> = { p: true, H: true };
interface ParsedLeadingTokens {
  tokens: string[];
  rootShortCircuit: boolean;
}
function parseLeadingTokens(values: readonly string[], limit = 2): ParsedLeadingTokens {
  const tokens: string[] = [];
  let rootShortCircuit = false;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    if (value === "--") {
      for (const trailing of values.slice(index + 1)) {
        tokens.push(trailing);
        if (tokens.length >= limit) break;
      }
      break;
    }
    if (value.startsWith("--")) {
      if (tokens.length === 0 && (value === "--help" || value === "--version")) rootShortCircuit = true;
      if (globalLongOptionsWithValues[value]) index += 1;
      continue;
    }
    if (value.length > 1 && value.startsWith("-")) {
      for (let char = 1; char < value.length; char += 1) {
        const ch = value[char]!;
        if (tokens.length === 0 && (ch === "h" || ch === "V")) rootShortCircuit = true;
        if (!globalShortOptionsWithValues[ch]) continue;
        if (char === value.length - 1) index += 1; // value is the next argument
        break; // otherwise the rest of this argument is the value
      }
      continue;
    }
    tokens.push(value);
    if (tokens.length >= limit) break;
  }
  return { tokens, rootShortCircuit };
}

program.addHelpText("before", () => `${theme.label("Version:")} ${theme.value(version)}\n`);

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

const { tokens: [commandToken, subcommandToken], rootShortCircuit } = parseLeadingTokens(argv, 2);
// The setup preview is JSON-only and does not start a background write or update check.
const isSkillPlan = commandToken === "skill" && subcommandToken === "save" && argv.includes("--check");
setDiagnosticCommandContext({
  command: commandToken ?? "unknown",
  args: argv,
  disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || argv.includes("--no-diagnostic-logs"),
  cliVersion: version,
});

// After a command succeeds in a terminal, name a newer release that an earlier background check found. A missing or
// day-old result starts a detached check, so the command itself never uses the network or waits (TC-2769).
async function showUpdateNotice(): Promise<void> {
  if (isSkillPlan) return;
  const autoUpdateEnabled = isAutoUpdateEnabled(process.env);
  const shouldRenderNotice =
    autoUpdateEnabled &&
    Number(process.exitCode ?? 0) === 0 &&
    program.opts().quiet !== true &&
    !shouldOutputJson() &&
    process.stderr.isTTY === true;
  if (!selfUpdating && !shouldRenderNotice) return;

  // Self-update avoids the command graph (Node built-ins + @tinycloud/operations/state; sigstore loaded lazily only during verification).
  const {
    autoUpdateCovers,
    autoUpdateOffReason,
    pendingSwitch,
    readGlobalConfig,
    startAutoUpdateIfDue,
    startBackgroundUpdate,
    takeAutoUpdateNotices,
  } = await import("./lib/self-update.js");

  const cachePath = join(CONFIG_DIR, "update-check.json");
  let backgroundStarted = false;
  if (selfUpdating && commandToken !== "upgrade") {
    try {
      if (autoUpdateOffReason(process.env, readGlobalConfig()) === null) {
        const entry = join(base.packageDir, "dist", "update-check-entry.js");
        backgroundStarted = startAutoUpdateIfDue(base.root, Date.now(), () => startBackgroundUpdate(entry, version, cachePath));
      }
    } catch (error) {
      if (process.env.TC_DEBUG === "1") process.stderr.write(`auto-update start failed: ${error instanceof Error ? error.stack : String(error)}\n`);
    }
  }
  if (!shouldRenderNotice) return;
  try {
    const check = readUpdateCheck(version, cachePath);
    if (check.due && !backgroundStarted) startUpdateCheck(fileURLToPath(new URL("./update-check-entry.js", import.meta.url)), version, cachePath);
    const offReason = autoUpdateOffReason(process.env, readGlobalConfig());
    const npmFound = resolveNpm(process.env) !== null;
    const pinned = pinnedHere();
    // TC-4276 consent: once per versions root, where automatic updates are on for a verified install; and once after
    // each automatic switch. User-facing copy: Monica.
    if (verifiedKind !== null) {
      for (const line of takeAutoUpdateNotices(base.root, version, offReason === null && npmFound && !pinned)) process.stderr.write(`${line}\n`);
    }
    // A release the background updater installs itself gets no notice (TC-4276). Only an install the updater has
    // verified counts; `detectInstallKind` is a path guess.
    const offered = check.version && autoUpdateCovers({
      installKind: verifiedKind ?? "unknown",
      current: version,
      available: check.version,
      offReason,
      npmOnPath: npmFound,
      pinned,
    }) ? null : check.version;
    if (offered) process.stderr.write(`${updateNotice(installKind, version, offered)}\n`);
    // User-facing copy: TC-4276, approved by Monica.
    const pending = selfUpdating ? pendingSwitch(base.root, version) : null;
    if (pending) process.stderr.write(`TinyCloud CLI ${pending} is ready. Restart Courier to finish the update.\n`);
  } catch (error) {
    // The notice never fails a command; TC_DEBUG=1 shows why it did not appear.
    if (process.env.TC_DEBUG === "1") process.stderr.write(`update notice failed: ${error instanceof Error ? error.stack : String(error)}\n`);
  }
}

function pinnedHere(): boolean {
  const pointer = readPointer(base.root);
  return pointer?.base === base.version && pointer.pinned === true;
}

// A Courier process, and any process started from a versioned install, leases its version: the updater neither
// prunes it nor switches away from the version a running Courier uses (TC-4276). The verified kind counts even where
// the path guess misses the install, and a guessed one counts before the first verification, so no Courier the
// updater could act on runs unleased.
const isFeedWatchDaemon = commandToken === "feed"
  && subcommandToken === "watch"
  && !argv.includes("--install-service")
  && !argv.includes("--uninstall-service")
  && !argv.includes("--service-status");
const isUnifiedWatchDaemon = commandToken === "watch"
  && !argv.includes("--install-service")
  && !argv.includes("--uninstall-service")
  && !argv.includes("--service-status");
if (!isSkillPlan && selfUpdating && (argv[0] === "courier" || isFeedWatchDaemon || isUnifiedWatchDaemon || version !== base.version)) {
  writeLease(base.root, { version, courier: argv[0] === "courier" });
}

if (argv[0] === "courier") {
  // Courier owns its argv (including --host and --json) and its own profile,
  // so Commander, the banner and the tc profile guard never see it.
  const code = await (await loadCourierEntry()).runCourier(argv.slice(1), version);
  if (code !== 0) process.exit(code);
} else if (commandToken === "courier") {
  process.stderr.write(`${TC_OPTIONS_BEFORE_COURIER}\n`);
  process.exit(2);
} else {
  registerStubCommands(program);
  if (!rootShortCircuit) {
    const targetCommand = commandToken === "help" ? subcommandToken : commandToken;
    if (targetCommand && COMMAND_STUB_NAMES.has(targetCommand)) {
      const { loadCommand } = await loadLegacyEntry();
      await loadCommand(targetCommand, program);
    }
  }

  try {
    await program.parseAsync(process.argv);
    // The command is done with stdin. A pipe a caller keeps open (an agent
    // harness after `auth login --paste`) must not hold the process (TC-1025).
    process.stdin.unref?.();
    if (registeredReplications().size > 0 && await closeReplication()) {
      process.exitCode = 0;
      await showUpdateNotice();
      // Executor form: the CLI supports Node 20, which lacks Promise.withResolvers (TC-4279).
      await new Promise<void>((resolve) => process.stdout.write("", () => resolve()));
      await new Promise<void>((resolve) => process.stderr.write("", () => resolve()));
      process.exit();
    }
    await showUpdateNotice();
  } catch (error) {
    if (error instanceof CommanderError) {
      // Commander exits as soon as it has printed help, the version or a usage error; that stays, after the notice.
      process.exitCode = error.exitCode;
      await showUpdateNotice();
      await new Promise<void>((resolve) => process.stderr.write("", () => resolve()));
      process.exit(error.exitCode);
    } else {
      const { handleError } = await loadLegacyEntry();
      await handleError(error);
    }
  }
}
