// src/index.ts
import { readFileSync as readFileSync4 } from "fs";
import { homedir as homedir3 } from "os";
import { join as join4 } from "path";
import { fileURLToPath as fileURLToPath2 } from "url";
import { Command as Command2, CommanderError } from "commander";
import { CLI_NAME as CLI_NAME3 } from "@tinycloud/operations/cli-name";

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
  { name: "courier", description: `Agent-to-agent threads over TinyCloud; run \`${CLI_NAME} courier --help\` (beta)`, args: "[args...]" },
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
var stubHasOptions = /* @__PURE__ */ new WeakSet();
function registerStubCommands(program2) {
  for (const summary of COMMAND_STUB_METADATA) {
    const spec = summary.args ? `${summary.name} ${summary.args}` : summary.name;
    const cmd = program2.command(spec).description(summary.description);
    if (summary.hasOptions) {
      stubHasOptions.add(cmd);
    }
  }
  program2.configureHelp({
    subcommandTerm(cmd) {
      const base2 = Help.prototype.subcommandTerm.call(this, cmd);
      if (stubHasOptions.has(cmd) && cmd.options.length === 0) {
        const spaceIdx = base2.indexOf(" ");
        return spaceIdx >= 0 ? `${base2.slice(0, spaceIdx)} [options]${base2.slice(spaceIdx)}` : `${base2} [options]`;
      }
      return base2;
    }
  });
}

// src/config/constants.ts
import {
  profilesPath,
  tinycloudConfigPath,
  tinycloudHomePath
} from "@tinycloud/operations/state";
var CONFIG_DIR = tinycloudHomePath();
var PROFILES_DIR = profilesPath();
var CONFIG_FILE = tinycloudConfigPath();
var CLI_DEFAULT_SESSION_EXPIRY_DAYS = 30;
var CLI_DEFAULT_SESSION_EXPIRY_MS = CLI_DEFAULT_SESSION_EXPIRY_DAYS * 24 * 60 * 60 * 1e3;

// src/lib/auto-update.ts
import { spawn } from "child_process";
import { readFileSync } from "fs";
import { mkdir, open, readFile, rename, rm, stat } from "fs/promises";
import { dirname } from "path";
function selectUpdateVersion(currentVersion, distTags) {
  const current = parseVersion(currentVersion);
  if (!current) return null;
  const channel = current.prerelease[0];
  const candidateString = distTags[channel ?? "latest"];
  if (!candidateString) return null;
  const candidate = parseVersion(candidateString);
  if (!candidate) return null;
  if (channel === void 0 ? candidate.prerelease.length > 0 : candidate.prerelease[0] !== channel) return null;
  return compareVersions(candidate, current) > 0 ? formatVersion(candidate) : null;
}
function selectNoticeVersion(currentVersion, distTags) {
  const current = parseVersion(currentVersion);
  if (!current) return null;
  const own = selectUpdateVersion(currentVersion, distTags);
  const latest = current.prerelease.length > 0 && distTags.latest ? parseVersion(distTags.latest) : null;
  if (!latest || latest.prerelease.length > 0 || compareVersions(latest, current) <= 0) return own;
  if (own && compareVersions(parseVersion(own), latest) >= 0) return own;
  return formatVersion(latest);
}
function parseVersion(value) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] === void 0 ? [] : match[4].split(".")
  };
}
function formatVersion(version2) {
  const core = `${version2.major}.${version2.minor}.${version2.patch}`;
  return version2.prerelease.length === 0 ? core : `${core}-${version2.prerelease.join(".")}`;
}
function compareVersions(left, right) {
  for (const key of ["major", "minor", "patch"]) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    return left.prerelease.length === right.prerelease.length ? 0 : left.prerelease.length === 0 ? 1 : -1;
  }
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const a = left.prerelease[index];
    const b = right.prerelease[index];
    if (a === void 0 || b === void 0) return a === b ? 0 : a === void 0 ? -1 : 1;
    if (a === b) continue;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) return Number(a) > Number(b) ? 1 : -1;
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a > b ? 1 : -1;
  }
  return 0;
}
var DAY_MS = 24 * 60 * 60 * 1e3;
function channelOf(currentVersion) {
  const current = parseVersion(currentVersion);
  return current ? current.prerelease[0] ?? "latest" : null;
}
function cachedOffer(currentVersion, version2) {
  return version2 ? selectNoticeVersion(currentVersion, { [channelOf(currentVersion)]: version2, latest: version2 }) : null;
}
function readUpdateCheck(currentVersion, cachePath, now = Date.now()) {
  const channel = channelOf(currentVersion);
  if (!channel) return { due: false, version: null };
  let cached = null;
  try {
    cached = parseFreshCache(readFileSync(`${cachePath}.${channel}`, "utf8"), now);
  } catch {
  }
  if (!cached) return { due: true, version: null };
  return { due: false, version: cachedOffer(currentVersion, cached.version) };
}
function startUpdateCheck(entryPath, currentVersion, cachePath) {
  const child = spawn(process.execPath, [entryPath, currentVersion, cachePath], {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.on("error", () => void 0);
  child.unref();
}
function isAutoUpdateEnabled(env) {
  const ci = env.CI?.toLowerCase();
  const inCi = ci !== void 0 && ci !== "" && ci !== "false" && ci !== "0";
  return env.TC_NO_AUTO_UPDATE !== "1" && !inCi;
}
function detectInstallKind(packagePath, workingDirectory, homeDirectory) {
  const normalized = packagePath.replaceAll("\\", "/");
  if (normalized.includes("/Cellar/")) return "homebrew";
  if (normalized.includes("/_npx/") || normalized.includes("/_bunx/")) return "npx";
  if (isWithin(`${workingDirectory.replaceAll("\\", "/")}/node_modules`, normalized)) return "project";
  if (normalized.includes("/.bun/install/global/node_modules/")) return "bun-global";
  if (normalized.includes("/lib/node_modules/")) return "npm-global";
  if (normalized.startsWith(`${homeDirectory.replaceAll("\\", "/")}/.nvm/`)) return "npm-global";
  return "unknown";
}
var INSTALL_METHOD = {
  "npm-global": "npm",
  "bun-global": "bun",
  npx: "npx",
  homebrew: "Homebrew",
  project: "this project's npm dependencies"
};
function updateNotice(kind, currentVersion, availableVersion) {
  const method = kind === "unknown" ? "" : `, installed with ${INSTALL_METHOD[kind]}`;
  return `TinyCloud CLI ${availableVersion} is available. This is ${currentVersion}${method}.`;
}
function parseFreshCache(text, now) {
  try {
    const cached = JSON.parse(text);
    if (Number.isFinite(cached.checkedAt) && cached.checkedAt <= now && now - cached.checkedAt < DAY_MS && (cached.version === null || typeof cached.version === "string")) return cached;
  } catch {
  }
  return null;
}
function isWithin(parent, child) {
  const normalizedParent = parent.endsWith("/") ? parent : `${parent}/`;
  return child.startsWith(normalizedParent);
}

// src/lib/courier-loader.ts
async function loadCourierEntry() {
  const load = new Function("specifier", "return import(specifier)");
  const specifier = import.meta.url.endsWith(".ts") ? new URL("../courier-entry.ts", import.meta.url).href : new URL("./courier-entry.js", import.meta.url).href;
  return load(specifier);
}

// src/lib/diagnostic-logs.ts
import { constants as fsConstants } from "fs";
import { mkdir as mkdir2, open as open2, readFile as readFile2, rm as rm2, lstat, writeFile } from "fs/promises";
import { join } from "path";
var FILE_NAME = "cli-diagnostics.jsonl";
var MAX_BYTES = 1024 * 1024;
var activeCommand;
var activeArgs = [];
var activeDisabled = false;
var activeCliVersion = "unknown";
var activeStartedAt = Date.now();
function setDiagnosticCommandContext(options) {
  activeCommand = options.command;
  activeArgs = [...options.args];
  activeDisabled = options.disabled;
  activeCliVersion = options.cliVersion;
  activeStartedAt = Date.now();
}
function redactDiagnosticText(input) {
  let text = input;
  let count = 0;
  const replace = (pattern, replacement) => {
    text = text.replace(pattern, (...matches) => {
      count += 1;
      return typeof replacement === "string" ? replacement : replacement(...matches);
    });
  };
  replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "[ANSI_REMOVED]");
  replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  replace(/\b([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/\s@]+@[^\s"'`]+/g, (_match, scheme) => `${scheme}[REDACTED_URL]`);
  replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*/gi, "[REDACTED_TOKEN]");
  replace(/\b(?:token|api[_-]?key|secret|password|private[_-]?key|authorization)\b(\s*[=:]\s*)(?!(?:["'`])?\[REDACTED(?:_[A-Z]+)?\](?:["'`])?)(?:"[^"]*"|'[^']*'|`[^`]*`|[^,\s}\]]+)/gi, (_match, separator) => `${separator}"[REDACTED_SECRET]"`);
  replace(/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9_-]{8,}\b/gi, "[REDACTED_SECRET]");
  replace(/\b(?:0x)?[a-f0-9]{64}\b/gi, "[REDACTED_KEY]");
  replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]");
  replace(/\bdid:[a-z0-9]+:[A-Za-z0-9._:%-]+/gi, "[REDACTED_DID]");
  replace(/\b0x[a-f0-9]{40}\b/gi, "[REDACTED_ADDRESS]");
  replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, "[REDACTED_ID]");
  replace(/\b(?!(?:127\.|0\.0\.0\.0))(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, "[REDACTED_ADDRESS]");
  replace(/(?:\/home\/|\/Users\/|[A-Za-z]:\\Users\\)[^/\\\s"'`]+(?:[/\\][^\\\s"'`,}\]]+)*/g, "[REDACTED_PATH]");
  replace(/(--(?:profile|space|user|owner|account|key|name)(?:=|\s+))(?!(?:["'`])?\[REDACTED(?:_[A-Z]+)?\](?:["'`])?)(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s,;]+)/gi, (_match, prefix) => `${prefix}"[REDACTED_NAME]"`);
  replace(/\b(profile|space|user|owner|account|key|name)\s*(?:name)?\s*([:=]\s*)(?!(?:["'`])?\[REDACTED(?:_[A-Z]+)?\](?:["'`]?))[^\s,"'`}]+["'`]?/gi, (_match, label, separator) => `${label}${separator}"[REDACTED_NAME]"`);
  replace(/\b(profile|space|user|owner|account|key)(?:\s+name)?\s+(?:is\s+)?(?!["'`]\[REDACTED(?:_[A-Z]+)?\]["'`])["'`]([^"'`]+)["'`]/gi, (_match, label) => `${label} "[REDACTED_NAME]"`);
  replace(/\b(?:eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|z[1-9A-HJ-NP-Za-km-z]{30,}|[A-Za-z0-9_-]{32,})\b/g, "[REDACTED_OPAQUE]");
  replace(/("(?:name|fullName|user|owner)"\s*:\s*)(?!\[REDACTED(?:_[A-Z]+)?\])"[^"]*"/gi, (_match, prefix) => `${prefix}"[REDACTED_NAME]"`);
  return { text, count };
}
function redactArgs(args) {
  const values = [];
  let count = 0;
  const booleanFlags = /* @__PURE__ */ new Set(["--quiet", "-q", "--verbose", "-v", "--json", "--no-cache", "--no-retry", "--replication", "--no-replication", "--replication-debug", "--no-diagnostic-logs"]);
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") break;
    if (!arg.startsWith("-")) continue;
    const shortFlag = /^-[A-Za-z]/.exec(arg)?.[0];
    if (shortFlag && arg.length > shortFlag.length) {
      values.push(`${shortFlag}=[REDACTED]`);
      count += 1;
      continue;
    }
    const equals = arg.indexOf("=");
    const flag = equals < 0 ? arg : arg.slice(0, equals);
    if (equals >= 0) {
      values.push(`${flag}=[REDACTED]`);
      count += 1;
      continue;
    }
    if (booleanFlags.has(arg)) {
      values.push(arg);
      continue;
    }
    const next = args[index + 1];
    if (next && next !== "--" && !booleanFlags.has(next)) {
      values.push(`${arg}=[REDACTED]`);
      count += 1;
      index += 1;
    } else values.push(arg);
  }
  return { values, count };
}
function redactDiagnosticEntry(entry) {
  const command = redactDiagnosticText(entry.command);
  const args = redactArgs(entry.args);
  const errorCode = entry.errorCode ? redactDiagnosticText(entry.errorCode) : void 0;
  const errorMessage = entry.errorMessage ? redactDiagnosticText(entry.errorMessage) : void 0;
  return {
    command: command.text,
    args: args.values,
    exitCode: entry.exitCode,
    ...errorCode ? { errorCode: errorCode.text } : {},
    ...errorMessage ? { errorMessage: errorMessage.text } : {},
    cliVersion: entry.cliVersion,
    nodeVersion: entry.nodeVersion,
    durationMs: entry.durationMs,
    localRedactions: command.count + args.count + (errorCode?.count ?? 0) + (errorMessage?.count ?? 0)
  };
}
async function appendDiagnosticLog(options) {
  if (options.disabled) return;
  const maximum = options.maxBytes ?? MAX_BYTES;
  await mkdir2(options.root, { recursive: true, mode: 448 });
  const path = join(options.root, FILE_NAME);
  const line = `${JSON.stringify({ timestamp: (/* @__PURE__ */ new Date()).toISOString(), ...redactDiagnosticEntry(options.entry) })}
`;
  const lineBytes = Buffer.byteLength(line);
  if (lineBytes >= maximum) return;
  try {
    const current = await lstat(path);
    if (current.isSymbolicLink() || !current.isFile()) throw new Error("Diagnostic log path is not a regular file.");
    if (current.size + lineBytes > maximum) {
      const old = await readFile2(path);
      const tail = old.subarray(Math.max(0, old.length - Math.floor(maximum / 2)));
      const firstNewline = tail.indexOf(10);
      await writeFile(path, firstNewline < 0 ? Buffer.alloc(0) : tail.subarray(firstNewline + 1), { mode: 384 });
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const file = await open2(path, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND | fsConstants.O_NOFOLLOW, 384);
  try {
    await file.chmod(384);
    await file.write(line);
  } finally {
    await file.close();
  }
}

// src/lib/install-kind.ts
import { readFileSync as readFileSync3, realpathSync as realpathSync2 } from "fs";
import { homedir as homedir2 } from "os";
import { join as join3, resolve as resolve2 } from "path";

// src/lib/versions.ts
import { spawnSync } from "child_process";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync as readFileSync2, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeSync } from "fs";
import { homedir } from "os";
import { dirname as dirname2, join as join2, resolve, sep } from "path";
import { fileURLToPath } from "url";
var CLI_PACKAGE = "@tinycloud/cli";
var VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
var LAUNCH_CONTEXT = /* @__PURE__ */ Symbol.for("tinycloud.cli.launchContext");
function isVersion(value) {
  return typeof value === "string" && VERSION.test(value);
}
function versionsRoot(env = process.env, home = homedir()) {
  return env.TC_VERSIONS_DIR ? resolve(env.TC_VERSIONS_DIR) : join2(home, ".tinycloud", "versions");
}
function readPackageVersion(packageDir) {
  try {
    const { name, version: version2 } = JSON.parse(readFileSync2(join2(packageDir, "package.json"), "utf8"));
    return name === CLI_PACKAGE && isVersion(version2) ? version2 : null;
  } catch {
    return null;
  }
}
function readPointer(root) {
  try {
    const value = JSON.parse(readFileSync2(join2(root, "current.json"), "utf8"));
    if (!isVersion(value.version) || !isVersion(value.base) || typeof value.auto !== "boolean" || typeof value.pinned !== "boolean") return null;
    if (value.previous !== void 0 && !isVersion(value.previous)) return null;
    if (value.floor !== void 0 && !isVersion(value.floor)) return null;
    return { version: value.version, base: value.base, auto: value.auto, pinned: value.pinned, ...value.previous ? { previous: value.previous } : {}, ...value.floor ? { floor: value.floor } : {} };
  } catch {
    return null;
  }
}
function writeFileAtomic(file, content) {
  mkdirSync(dirname2(file), { recursive: true, mode: 448 });
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    const fd = openSync(temporary, "wx", 384);
    try {
      writeSync(fd, content);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
function launchContext() {
  return globalThis[LAUNCH_CONTEXT];
}
var LEASE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var LEASE_RENEW_MS = 60 * 60 * 1e3;
function writeLease(root, lease) {
  const file = join2(root, ".leases", `${process.pid}.json`);
  const content = JSON.stringify({ pid: process.pid, ...lease, start: processStartTime(process.pid) });
  try {
    writeFileAtomic(file, content);
  } catch {
    return () => void 0;
  }
  const renew = setInterval(() => {
    try {
      writeFileAtomic(file, content);
    } catch {
    }
  }, LEASE_RENEW_MS);
  renew.unref();
  const release = () => {
    clearInterval(renew);
    try {
      unlinkSync(file);
    } catch {
    }
  };
  process.once("exit", release);
  return release;
}
function processStartTime(pid) {
  if (process.platform === "win32") return null;
  if (process.platform === "linux") {
    try {
      const stat2 = readFileSync2(`/proc/${pid}/stat`, "utf8");
      const ticks = stat2.slice(stat2.lastIndexOf(")") + 2).split(" ")[19] ?? "";
      return /^\d+$/.test(ticks) ? `${readFileSync2("/proc/sys/kernel/random/boot_id", "utf8").trim()}:${ticks}` : null;
    } catch {
      return null;
    }
  }
  if (pid === process.pid) return `@${Math.round(performance.timeOrigin)}`;
  const ps = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 2e3, env: { ...process.env, LC_ALL: "C", TZ: "UTC" } });
  const started = ps.status === 0 ? Date.parse(`${ps.stdout.trim()} UTC`) : Number.NaN;
  return Number.isFinite(started) ? `@${started}` : null;
}
function baseInstall() {
  const context = launchContext();
  const packageDir = context?.basePackageDir ?? fileURLToPath(new URL("../", import.meta.url));
  const version2 = context?.baseVersion ?? readPackageVersion(packageDir) ?? "0.0.0";
  return { version: version2, packageDir, bin: join2(packageDir, "bin", "tinycloud"), root: context?.root ?? versionsRoot() };
}

// src/lib/install-kind.ts
function recordedInstallKind(root, packageDir, version2) {
  try {
    const record = JSON.parse(readFileSync3(join3(root, "install.json"), "utf8"));
    if (record.version !== version2 || record.packageDir !== realpathOrNull(packageDir)) return null;
    return record.kind === "npm-global" || record.kind === "bun-global" ? record.kind : null;
  } catch {
    return null;
  }
}
function realpathOrNull(path) {
  try {
    return realpathSync2(resolve2(path));
  } catch {
    return null;
  }
}

// src/lib/npm-command.ts
import { accessSync, constants, statSync as statSync2 } from "fs";
import { posix, win32 } from "path";
function isExecutableFile(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync2(file).isFile();
  } catch {
    return false;
  }
}
function resolveNpm(env = process.env, platform = process.platform, execPath = process.execPath, exists = isExecutableFile) {
  const path = platform === "win32" ? win32 : posix;
  const directories = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter((directory) => directory !== "" && path.isAbsolute(directory));
  if (platform !== "win32") {
    const npm = directories.map((directory) => path.join(directory, "npm")).find(exists);
    return npm ? { command: npm, args: [] } : null;
  }
  const npmDirectories = [path.dirname(execPath), ...directories.filter((directory) => exists(path.join(directory, "npm.cmd")))];
  for (const directory of npmDirectories) {
    const cli = path.join(directory, "node_modules", "npm", "bin", "npm-cli.js");
    if (exists(cli)) return { command: execPath, args: [cli] };
  }
  return null;
}

// src/lib/replication-registry.ts
var registryKey = /* @__PURE__ */ Symbol.for("@tinycloud/cli/replication-registry");
var globalState = globalThis;
var state = globalState[registryKey] ??= {
  controls: /* @__PURE__ */ new Map(),
  allControls: /* @__PURE__ */ new Set(),
  installedSignalHandlers: false,
  generation: 0
};
var CLOSE_TIMEOUT_MS = 3e3;
var scheduleTimeout = (callback, delayMs) => setTimeout(callback, delayMs);
function removeSignalHandlers() {
  if (!state.installedSignalHandlers) return;
  state.installedSignalHandlers = false;
  if (state.sigintHandler) process.removeListener("SIGINT", state.sigintHandler);
  if (state.sigtermHandler) process.removeListener("SIGTERM", state.sigtermHandler);
  state.sigintHandler = void 0;
  state.sigtermHandler = void 0;
}
function registeredReplications() {
  return state.controls;
}
function closeReplication(schedule = scheduleTimeout) {
  if (state.closing) return state.closing;
  removeSignalHandlers();
  let resolveClosing;
  let rejectClosing;
  const closing = new Promise((resolve3, reject) => {
    resolveClosing = resolve3;
    rejectClosing = reject;
  });
  state.closing = closing;
  void (async () => {
    let timeout;
    const deadline = new Promise((resolve3) => {
      timeout = schedule(() => resolve3(true), CLOSE_TIMEOUT_MS);
    });
    let timedOut = false;
    const abandonQueuedControls = () => {
      for (const control of state.allControls) {
        void Promise.resolve().then(() => control.close()).catch(() => void 0);
      }
      state.controls.clear();
      state.allControls.clear();
    };
    try {
      while (!timedOut) {
        while (state.allControls.size > 0) {
          const generation = state.generation;
          const pending = [...state.allControls];
          state.controls.clear();
          state.allControls.clear();
          const drained = Promise.allSettled(pending.map((control) => Promise.resolve().then(() => control.close()))).then(() => false);
          timedOut ||= await Promise.race([drained, deadline]);
          if (timedOut) {
            abandonQueuedControls();
            break;
          }
          if (state.generation === generation && state.allControls.size === 0) break;
        }
        if (timedOut) break;
        const turn = new Promise((resolve3) => setImmediate(() => resolve3(false)));
        timedOut ||= await Promise.race([turn, deadline]);
        if (timedOut) abandonQueuedControls();
        else if (state.allControls.size === 0) break;
      }
      state.closing = void 0;
      if (state.allControls.size === 0) removeSignalHandlers();
      resolveClosing(timedOut);
    } catch (error) {
      state.closing = void 0;
      if (state.allControls.size === 0) removeSignalHandlers();
      rejectClosing(error);
    } finally {
      clearTimeout(timeout);
    }
  })();
  return closing;
}

// src/lib/retry-policy.ts
function applyNoRetryFlag(opts) {
  if (opts.retry === false) process.env.TINYCLOUD_RETRY = "0";
}

// src/output/formatter.ts
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";

// src/output/safe-text.ts
var JSON_UNSAFE = /[\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
function safeJsonStringify(value, space) {
  const text = JSON.stringify(value, null, space);
  return text === void 0 ? text : text.replace(JSON_UNSAFE, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

// src/output/theme.ts
import chalk from "chalk";
var TC_PALETTE = {
  primary: "#4473b9",
  accent: "#5b9bd5",
  success: "#2fba6a",
  warn: "#e8a838",
  error: "#d94040",
  muted: "#808080",
  dim: "#5a5a5a"
};
var theme = {
  primary: chalk.hex(TC_PALETTE.primary),
  accent: chalk.hex(TC_PALETTE.accent),
  success: chalk.hex(TC_PALETTE.success),
  warn: chalk.hex(TC_PALETTE.warn),
  error: chalk.hex(TC_PALETTE.error),
  muted: chalk.hex(TC_PALETTE.muted),
  dim: chalk.hex(TC_PALETTE.dim),
  heading: chalk.bold.hex(TC_PALETTE.primary),
  command: chalk.hex(TC_PALETTE.accent),
  brand: chalk.bold.hex(TC_PALETTE.primary),
  label: chalk.bold,
  value: chalk.white,
  hint: chalk.italic.hex(TC_PALETTE.muted)
};

// src/output/warnings.ts
var PENDING_WARNINGS = /* @__PURE__ */ Symbol.for("tinycloud.cli.pendingWarnings.v1");
function warningKey(warning) {
  return JSON.stringify([warning.code, warning.reason, warning.grantCid ?? null]);
}
function mergeWarnings(first, second) {
  const merged = [...first];
  const counts = /* @__PURE__ */ new Map();
  for (const warning of first) {
    const key = warningKey(warning);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const seen = /* @__PURE__ */ new Map();
  for (const warning of second) {
    const key = warningKey(warning);
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    if (occurrence > (counts.get(key) ?? 0)) merged.push(warning);
  }
  return merged;
}
function drainWarnings() {
  const holder = globalThis;
  const warnings = holder[PENDING_WARNINGS] ?? [];
  delete holder[PENDING_WARNINGS];
  return warnings;
}

// src/output/formatter.ts
function warningLine(warnings) {
  const cached = warnings.some(({ code, reason }) => code === "REGISTRY_UNAVAILABLE" && reason === "using_cached_settings");
  const skipped = warnings.filter(({ code }) => code !== "REGISTRY_UNAVAILABLE");
  const parts = [];
  if (cached) parts.push("Couldn't reach your storage settings, so this used the copy saved on this computer in the last hour.");
  if (skipped.length > 0) {
    const which = skipped.map((warning) => `${warning.grantCid ?? "unidentified"}: ${warning.reason}`).join(", ");
    const subject = skipped.length === 1 ? "A stored grant was" : `${skipped.length} stored grants were`;
    parts.push(`${subject} not used (${which}). Approve access again when a command needs it; remove the old grant with ${CLI_NAME2} auth grants remove <cid>.`);
  }
  return parts.join(" ");
}
function outputWarnings(warnings) {
  const combined = mergeWarnings(drainWarnings(), operationWarnings(warnings));
  if (combined.length === 0) return;
  process.stderr.write(shouldOutputJson() ? `${safeJsonStringify({ warnings: combined })}
` : `${theme.warn("!")} ${warningLine(combined)}
`);
}
var WARNING_CODE = /^[A-Z][A-Z_]{0,63}$/;
var WARNING_REASON = /^[a-z][a-z_]{0,63}$/;
var DELEGATION_CID = /^bafkr4i[a-z2-7]{52}$/;
function operationWarnings(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((warning) => {
    if (warning === null || typeof warning !== "object") return [];
    const { code, reason, grantCid } = warning;
    if (typeof code !== "string" || !WARNING_CODE.test(code) || typeof reason !== "string" || !WARNING_REASON.test(reason)) {
      return [];
    }
    return [{ code, reason, ...typeof grantCid === "string" && DELEGATION_CID.test(grantCid) ? { grantCid } : {} }];
  });
}
function isInteractive() {
  return Boolean(process.stdout.isTTY);
}
var JSON_REQUESTED = /* @__PURE__ */ Symbol.for("tinycloud.cli.jsonOutputRequested");
function setJsonOutputRequested(requested) {
  globalThis[JSON_REQUESTED] = requested;
}
function shouldOutputJson() {
  return !isInteractive() || (globalThis[JSON_REQUESTED] ?? process.argv.includes("--json"));
}

// src/index.ts
var { version } = JSON.parse(
  readFileSync4(new URL("../package.json", import.meta.url), "utf-8")
);
var base = baseInstall();
var installKind = detectInstallKind(base.packageDir, process.cwd(), homedir3());
var verifiedKind = recordedInstallKind(base.root, base.packageDir, base.version);
var selfUpdating = installKind === "npm-global" || installKind === "bun-global" || verifiedKind !== null;
var legacyEntryPromise;
function loadLegacyEntry() {
  if (!legacyEntryPromise) {
    const dynamicImport = new Function("specifier", "return import(specifier)");
    const specifier = import.meta.url.endsWith(".ts") ? new URL("./legacy-entry.ts", import.meta.url).href : new URL("./legacy-entry.js", import.meta.url).href;
    legacyEntryPromise = dynamicImport(specifier);
  }
  return legacyEntryPromise;
}
var program = new Command2();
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
program.name(CLI_NAME3).description("TinyCloud CLI \u2014 self-sovereign storage from the terminal").version(version).option("-p, --profile <name>", "Profile to use").option("-H, --host <url>", "TinyCloud node URL").option("-v, --verbose", "Enable verbose output").option("--no-cache", "Disable caching").option("-q, --quiet", "Suppress non-essential output").option("--json", "Force JSON output").option("--no-retry", "Do not retry node busy/timeout answers (monitors and probes); same as TINYCLOUD_RETRY=0").option("--replication", "Enable read-through replication for this invocation").option("--no-replication", "Disable read-through replication for this invocation").option("--replication-debug", "Write replication diagnostics to stderr").option("--no-diagnostic-logs", "Don't record a CLI log for this command");
program.hook("preAction", async (hookedCommand, actionCommand) => {
  const opts = hookedCommand.optsWithGlobals();
  setJsonOutputRequested(opts.json === true);
  applyNoRetryFlag(opts);
  const parentName = hookedCommand.parent?.name();
  const isShareCommand = parentName === "share" || hookedCommand.name() === "share";
  if (!opts.quiet && !isShareCommand && !shouldOutputJson() && process.env.TC_HIDE_BANNER !== "1") {
    const { emitBanner } = await loadLegacyEntry();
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
      const { ProfileManager } = await loadLegacyEntry();
      const config = await ProfileManager.getConfig();
      const profileName = opts.profile || config.defaultProfile;
      const hasProfile = await ProfileManager.profileExists(profileName);
      if (!hasProfile) {
        process.stderr.write(theme.warn("\u26A0 No profile configured.") + " " + theme.muted(`Run: ${CLI_NAME3} init`) + "\n\n");
      } else {
        const key = await ProfileManager.getKey(profileName);
        if (!key) {
          process.stderr.write(theme.warn("\u26A0 No key found.") + " " + theme.muted(`Run: ${CLI_NAME3} init`) + "\n\n");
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
  ${theme.command(`${CLI_NAME3} init`)}                              ${theme.muted("Set up a profile and generate keys")}
  ${theme.command(`${CLI_NAME3} auth login`)}                        ${theme.muted("Authenticate via browser")}
  ${theme.command(`${CLI_NAME3} kv put greeting "Hello"`)}           ${theme.muted("Store a value")}
  ${theme.command(`${CLI_NAME3} kv list`)}                           ${theme.muted("List all keys")}
  ${theme.command(`${CLI_NAME3} secrets network init`)}              ${theme.muted("Create the default secrets network")}
  ${theme.command(`${CLI_NAME3} account apps list`)}                 ${theme.muted("List registered account apps")}
  ${theme.command(`${CLI_NAME3} delegation create --to did:pkh:...`)}  ${theme.muted("Grant access to another user")}
  ${theme.command(`${CLI_NAME3} space list`)}                        ${theme.muted("Show your spaces")}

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
  } = await loadLegacyEntry();
  const cachePath = join4(CONFIG_DIR, "update-check.json");
  let backgroundStarted = false;
  if (selfUpdating && commandToken !== "upgrade") {
    try {
      if (autoUpdateOffReason(process.env, readGlobalConfig()) === null) {
        const entry = join4(base.packageDir, "dist", "update-check-entry.js");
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
    if (check.due && !backgroundStarted) startUpdateCheck(fileURLToPath2(new URL("./update-check-entry.js", import.meta.url)), version, cachePath);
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
    if (targetCommand && COMMAND_STUB_NAMES.has(targetCommand)) {
      const { loadCommand } = await loadLegacyEntry();
      await loadCommand(targetCommand, program);
    }
  }
  try {
    await program.parseAsync(process.argv);
    process.stdin.unref?.();
    if (registeredReplications().size > 0 && await closeReplication()) {
      process.exitCode = 0;
      await showUpdateNotice();
      await new Promise((resolve3) => process.stdout.write("", () => resolve3()));
      await new Promise((resolve3) => process.stderr.write("", () => resolve3()));
      process.exit();
    }
    await showUpdateNotice();
  } catch (error) {
    if (error instanceof CommanderError) {
      process.exitCode = error.exitCode;
      await showUpdateNotice();
      await new Promise((resolve3) => process.stderr.write("", () => resolve3()));
      process.exit(error.exitCode);
    } else {
      const { handleError } = await loadLegacyEntry();
      await handleError(error);
    }
  }
}
//# sourceMappingURL=index.js.map