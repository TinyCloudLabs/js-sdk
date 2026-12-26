import {
  CONFIG_DIR,
  CONFIG_FILE,
  DEFAULT_PROFILE,
  ExitCode,
  PROFILES_DIR,
  drainWarnings,
  mergeWarnings,
  operationWarnings,
  outputError,
  outputJson,
  safeBlock
} from "./chunk-3RSXBCGK.js";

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
function stopForSignal(signal) {
  void closeReplication().finally(() => {
    process.exit(signal === "SIGINT" ? 130 : 143);
  });
}
function installSignalHandlers() {
  if (state.installedSignalHandlers) return;
  state.installedSignalHandlers = true;
  state.sigintHandler = () => stopForSignal("SIGINT");
  state.sigtermHandler = () => stopForSignal("SIGTERM");
  process.once("SIGINT", state.sigintHandler);
  process.once("SIGTERM", state.sigtermHandler);
}
function removeSignalHandlers() {
  if (!state.installedSignalHandlers) return;
  state.installedSignalHandlers = false;
  if (state.sigintHandler) process.removeListener("SIGINT", state.sigintHandler);
  if (state.sigtermHandler) process.removeListener("SIGTERM", state.sigtermHandler);
  state.sigintHandler = void 0;
  state.sigtermHandler = void 0;
}
function registerReplication(profile, control) {
  state.controls.set(profile, control);
  state.allControls.add(control);
  state.generation += 1;
  installSignalHandlers();
}
function replicationForProfile(profile) {
  return state.controls.get(profile);
}
function registeredReplications() {
  return state.controls;
}
function closeReplication(schedule = scheduleTimeout) {
  if (state.closing) return state.closing;
  removeSignalHandlers();
  let resolveClosing;
  let rejectClosing;
  const closing = new Promise((resolve, reject) => {
    resolveClosing = resolve;
    rejectClosing = reject;
  });
  state.closing = closing;
  void (async () => {
    let timeout;
    const deadline = new Promise((resolve) => {
      timeout = schedule(() => resolve(true), CLOSE_TIMEOUT_MS);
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
        const turn = new Promise((resolve) => setImmediate(() => resolve(false)));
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

// src/output/errors.ts
import { readFileSync as readFileSync2, readdirSync } from "fs";
import { join as join2 } from "path";

// src/config/state-permission.ts
import { accessSync, constants, existsSync, lstatSync, readFileSync, realpathSync, statSync } from "fs";
import path from "path";
var REFUSED = ["EACCES", "EPERM", "EROFS"];
var FULL = ["ENOSPC", "EDQUOT"];
var AGAIN = "Then run the same command again.";
var HINT = {
  access: `Give your user write access to that folder, or set TC_HOME to a folder you can write to. ${AGAIN}`,
  elsewhere: `Set TC_HOME to a folder you can write to. ${AGAIN}`,
  noHome: `Set HOME to your own home folder, or TC_HOME to a folder you can write to. ${AGAIN}`,
  readOnlyDisk: `Make that disk writable, or set TC_HOME to a folder on another disk. ${AGAIN}`,
  full: `Free up space on that disk, or set TC_HOME to a folder on another disk. ${AGAIN}`,
  file: `Move or rename that file, or set TC_HOME to a folder you can write to. ${AGAIN}`
};
var shown = (text) => text.replace(/[\u0000-\u001f\u007f]/g, "?");
function attempt(read) {
  try {
    return read();
  } catch {
    return void 0;
  }
}
function passwdOwner(uid) {
  const line = attempt(() => readFileSync("/etc/passwd", "utf8"))?.split("\n").find((entry) => entry.split(":")[2] === String(uid));
  return line?.split(":")[0] ?? `uid ${uid}`;
}
function refusal(folder) {
  try {
    accessSync(folder, constants.R_OK | constants.W_OK | constants.X_OK);
    return void 0;
  } catch (error) {
    return error.code;
  }
}
function folderOf(error, configDir, api, exists) {
  const { code, syscall, path: file, message } = error;
  if (code === "PROFILE_SYMLINK") {
    const profile = /^Profile "(.+)" must be a real directory/.exec(String(message))?.[1];
    return profile === void 0 ? void 0 : api.join(configDir, "profiles", profile);
  }
  if (typeof file !== "string") return void 0;
  const pinned = /^\/proc\/self\/fd\/\d+\/(profile-locks(?=\/|$))?/.exec(file);
  if (pinned) return pinned[1] ? api.join(configDir, pinned[1]) : FULL.includes(code) ? configDir : void 0;
  const under = (parent, child) => child === parent || child.startsWith(parent.endsWith(api.sep) ? parent : parent + api.sep);
  if (syscall === "mkdir" && under(file, configDir)) return configDir;
  if (!under(configDir, file)) return void 0;
  if (syscall === "mkdir" || attempt(() => statSync(file))?.isDirectory()) return file;
  return FULL.includes(code) || !exists(file) ? api.dirname(file) : void 0;
}
function describeStateFolderError(error, context = { configDir: CONFIG_DIR, platform: process.platform, uid: process.getuid?.() }) {
  if (typeof error !== "object" || error === null || !("code" in error) || typeof error.code !== "string") return void 0;
  const { configDir, uid } = context;
  const windows = context.platform === "win32";
  const api = windows ? path.win32 : path;
  const exists = context.exists ?? existsSync;
  const { code } = error;
  const syscall = "syscall" in error ? error.syscall : void 0;
  if (![...REFUSED, ...FULL, "ENOTDIR", "EEXIST", "PROFILE_SYMLINK"].includes(code) && !(code === "ENOENT" && syscall === "mkdir")) return void 0;
  const unchanged = !exists(`${configDir}${api.sep}.`) && !FULL.includes(code) ? " Nothing was changed." : "";
  const cannotWrite = (folder2, errno2, cause, hint) => ({ message: `The TinyCloud CLI can't write to its folder ${shown(folder2)} (${errno2}): ${cause}${unchanged}`, hint });
  const failed = folderOf({ code, syscall, path: "path" in error ? error.path : void 0, message: "message" in error ? error.message : void 0 }, configDir, api, exists);
  if (failed === void 0) return void 0;
  let folder = failed;
  while (!exists(folder) && api.dirname(folder) !== folder) folder = api.dirname(folder);
  if (FULL.includes(code)) return cannotWrite(folder, code, "the disk is full, or your quota on it is used up.", HINT.full);
  const info = attempt(() => statSync(folder));
  if (info && !info.isDirectory()) {
    if (code === "PROFILE_SYMLINK" && lstatSync(folder).isSymbolicLink()) return void 0;
    return { message: `The TinyCloud CLI needs a folder at ${shown(folder)}, but there is a file.${unchanged}`, hint: HINT.file };
  }
  if (code === "PROFILE_SYMLINK" || code === "ENOTDIR" || code === "EEXIST") return void 0;
  if (windows) {
    return REFUSED.includes(code) && (syscall === "mkdir" || syscall === "chmod") ? cannotWrite(folder, code, "this Windows user can't write to it.", HINT.access) : void 0;
  }
  if (!info) return void 0;
  const others = uid !== void 0 && info.uid !== uid;
  const denied = refusal(folder) ?? (code === "EPERM" && others && folder === failed ? code : void 0);
  if (denied === void 0) return void 0;
  const errno = code === "ENOENT" ? denied : code;
  if (denied === "EROFS") return cannotWrite(folder, errno, "the disk is read-only.", HINT.readOnlyDisk);
  const home = api.dirname(configDir);
  if (!exists(home)) {
    return { message: `The TinyCloud CLI can't create its folder ${shown(configDir)} (${errno}): the home folder ${shown(home)} doesn't exist, and this user can't create it.${unchanged}`, hint: HINT.noHome };
  }
  const relative = api.relative(attempt(() => realpathSync(home)) ?? home, attempt(() => realpathSync(folder)) ?? folder);
  if (relative.startsWith("..") || api.isAbsolute(relative)) return cannotWrite(folder, errno, "it's outside the home folder.", HINT.elsewhere);
  const mode = (info.mode & 511).toString(8);
  if (!others) return cannotWrite(folder, errno, `it's read-only for this user (mode ${mode}).`, HINT.access);
  if (relative === "") return cannotWrite(folder, errno, "the home folder belongs to another user.", HINT.elsewhere);
  return cannotWrite(folder, errno, `it belongs to another user (owner ${shown((context.ownerOf ?? passwdOwner)(info.uid))}, mode ${mode}).`, HINT.access);
}

// src/lib/diagnostic-logs.ts
import { constants as fsConstants } from "fs";
import { mkdir, open, readFile, rm, lstat, writeFile } from "fs/promises";
import { join } from "path";
var FILE_NAME = "cli-diagnostics.jsonl";
var MAX_BYTES = 1024 * 1024;
var activeCommand;
var activeArgs = [];
var activeDisabled = false;
var activeCliVersion = "unknown";
var activeStartedAt = Date.now();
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
function redactDiagnosticLog(input) {
  let count = 0;
  const lines = [];
  const redactValue = (value) => {
    if (typeof value === "string") {
      const result = redactDiagnosticText(value);
      count += result.count;
      return result.text;
    }
    if (Array.isArray(value)) return value.map(redactValue);
    if (value && typeof value === "object") {
      const record = value;
      if (typeof record.localRedactions === "number" && Number.isFinite(record.localRedactions)) {
        count += Math.max(0, record.localRedactions);
      }
      return Object.fromEntries(Object.entries(record).map(([key, child]) => [key, redactValue(child)]));
    }
    return value;
  };
  for (const line of input.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      lines.push(JSON.stringify(redactValue(JSON.parse(line))));
    } catch {
      count += 1;
      lines.push(JSON.stringify({ message: "Malformed CLI log entry omitted", localRedactions: 1 }));
    }
  }
  return { text: `${lines.join("\n")}${input.endsWith("\n") && lines.length ? "\n" : ""}`, count };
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
async function recordDiagnosticFailure(error, root) {
  if (!activeCommand || activeCommand === "bug-report" || activeDisabled || process.env.TINYCLOUD_CLI_LOGS === "0") return;
  await appendDiagnosticLog({
    root,
    entry: {
      command: activeCommand,
      args: activeArgs,
      exitCode: error.exitCode,
      errorCode: error.code,
      errorMessage: error.message,
      cliVersion: activeCliVersion,
      nodeVersion: process.version,
      durationMs: Date.now() - activeStartedAt
    }
  });
}
async function appendDiagnosticLog(options) {
  if (options.disabled) return;
  const maximum = options.maxBytes ?? MAX_BYTES;
  await mkdir(options.root, { recursive: true, mode: 448 });
  const path2 = join(options.root, FILE_NAME);
  const line = `${JSON.stringify({ timestamp: (/* @__PURE__ */ new Date()).toISOString(), ...redactDiagnosticEntry(options.entry) })}
`;
  const lineBytes = Buffer.byteLength(line);
  if (lineBytes >= maximum) return;
  try {
    const current = await lstat(path2);
    if (current.isSymbolicLink() || !current.isFile()) throw new Error("Diagnostic log path is not a regular file.");
    if (current.size + lineBytes > maximum) {
      const old = await readFile(path2);
      const tail = old.subarray(Math.max(0, old.length - Math.floor(maximum / 2)));
      const firstNewline = tail.indexOf(10);
      await writeFile(path2, firstNewline < 0 ? Buffer.alloc(0) : tail.subarray(firstNewline + 1), { mode: 384 });
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const file = await open(path2, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND | fsConstants.O_NOFOLLOW, 384);
  try {
    await file.chmod(384);
    await file.write(line);
  } finally {
    await file.close();
  }
}
async function readDiagnosticLogs(root, maxBytes = MAX_BYTES) {
  const path2 = join(root, FILE_NAME);
  let content;
  try {
    const details = await lstat(path2);
    if (details.isSymbolicLink() || !details.isFile()) throw new Error("Diagnostic log path is not a regular file.");
    content = await readFile(path2);
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
  if (content.length <= maxBytes) return content.toString("utf8");
  const tail = content.subarray(content.length - maxBytes).toString("utf8");
  const firstNewline = tail.indexOf("\n");
  return firstNewline < 0 ? "" : tail.slice(firstNewline + 1);
}
async function clearDiagnosticLogs(root) {
  await rm(join(root, FILE_NAME), { force: true });
}

// src/output/errors.ts
import { ProfileDeletedError, ProfileLockTimeoutError, ProfileSymlinkError } from "@tinycloud/operations/state";
import { isSafeRecovery } from "@tinycloud/operations/recovery";
import { CLI_NAME } from "@tinycloud/operations/cli-name";

// src/output/storage.ts
var MANAGE_STORAGE_URL = "https://account.tinycloud.xyz/storage";
var MAX_CAUSE_DEPTH = 4;
function storageRejection(error) {
  let node = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && typeof node === "object" && node !== null; depth += 1) {
    const record = node;
    let code;
    if (record.code === "STORAGE_QUOTA_EXCEEDED" || record.code === "STORAGE_LIMIT_REACHED") {
      code = record.code;
    } else if (record.code !== void 0) {
      return void 0;
    } else if (isStorageStatus(record)) {
      code = storageCodeFromText(record.message);
    }
    if (code) {
      const account = accountTotals(record) ?? accountTotals(record.meta) ?? accountTotals(record.metadata);
      return account ? { code, account } : { code };
    }
    node = record.cause;
  }
  return void 0;
}
function describeStorageRejection(rejection, progress) {
  const reason = rejection.code === "STORAGE_LIMIT_REACHED" ? "This write is larger than the TinyCloud storage you have left" : "TinyCloud storage is full";
  const message = progress ? `${progress}${reason}.` : `${reason}; nothing was written.`;
  const { account } = rejection;
  const totals = account ? `${formatStorageBytes(account.usedBytes)} used of ${formatStorageBytes(account.limitBytes)}${account.plan ? ` (${account.plan} plan)` : ""}. ` : "";
  return {
    message,
    hint: `${totals}Reading still works.
Free up space or upgrade: ${MANAGE_STORAGE_URL}`
  };
}
function formatStorageBytes(bytes) {
  const units = ["KiB", "MiB", "GiB", "TiB"];
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1).replace(/\.0$/, "")} ${units[unit]}`;
}
function storageCodeFromText(message) {
  if (typeof message !== "string") return void 0;
  if (message.includes("larger than the TinyCloud storage you have left")) return "STORAGE_LIMIT_REACHED";
  if (message.includes("TinyCloud storage is full") || /storage quota exceeded/i.test(message)) {
    return "STORAGE_QUOTA_EXCEEDED";
  }
  return void 0;
}
function isStorageStatus(record) {
  const meta = "meta" in record && typeof record.meta === "object" && record.meta !== null ? record.meta : {};
  const statuses = [
    "status" in record ? record.status : void 0,
    "statusCode" in record ? record.statusCode : void 0,
    "status" in meta ? meta.status : void 0
  ];
  return statuses.some((value) => value === 402 || value === 413);
}
function accountTotals(meta) {
  if (typeof meta !== "object" || meta === null) return void 0;
  const account = meta.account;
  if (typeof account !== "object" || account === null) return void 0;
  const { usedBytes, limitBytes, plan } = account;
  if (!isByteCount(usedBytes) || !isByteCount(limitBytes) || limitBytes === 0) return void 0;
  return typeof plan === "string" && /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,31}$/.test(plan) ? { usedBytes, limitBytes, plan } : { usedBytes, limitBytes };
}
function isByteCount(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

// src/output/errors.ts
var NAMED_KEYS_UNSUPPORTED = "NAMED_KEYS_UNSUPPORTED";
var NAMED_KEYS_UNSUPPORTED_MESSAGE = "This TinyCloud node can't save secrets, because it doesn't support per-secret keys (encryption-named-keys-v1). Nothing was saved. Secrets already on it can be read, listed and deleted. To save secrets here, whoever runs the node needs to upgrade it.";
var NAMED_KEYS_CHECK_FAILED = "NAMED_KEYS_CHECK_FAILED";
var NAMED_KEYS_CHECK_FAILED_MESSAGE = "Couldn't reach this TinyCloud node to check that it can save secrets. Nothing was saved. Try again in a moment.";
var SERVICE_LONG_TO_SHORT = Object.freeze({
  "tinycloud.kv": "kv",
  "tinycloud.space": "space",
  "tinycloud.sql": "sql",
  "tinycloud.duckdb": "duckdb",
  "tinycloud.capabilities": "capabilities",
  "tinycloud.hooks": "hooks",
  "tinycloud.encryption": "encryption",
  "tinycloud.delegation": "delegation"
});
var GRANTABLE_ACTIONS = /* @__PURE__ */ new Set([
  "tinycloud.kv/get",
  "tinycloud.kv/list",
  "tinycloud.kv/metadata",
  "tinycloud.kv/put",
  "tinycloud.kv/del",
  "tinycloud.kv/delete",
  "tinycloud.kv/sync",
  "tinycloud.kv/retain",
  "tinycloud.sql/read",
  "tinycloud.sql/select",
  "tinycloud.sql/write",
  "tinycloud.sql/schema",
  "tinycloud.sql/admin",
  "tinycloud.duckdb/read",
  "tinycloud.duckdb/write",
  "tinycloud.duckdb/admin",
  "tinycloud.duckdb/import",
  "tinycloud.duckdb/export",
  "tinycloud.duckdb/select",
  "tinycloud.capabilities/read",
  "tinycloud.delegation/status",
  "tinycloud.delegation/list",
  "tinycloud.hooks/subscribe",
  "tinycloud.hooks/register",
  "tinycloud.hooks/list",
  "tinycloud.hooks/unregister",
  "tinycloud.encryption/decrypt",
  "tinycloud.encryption/network.create",
  "tinycloud.encryption/network.revoke",
  "tinycloud.encryption/member.admit",
  "tinycloud.encryption/key.create",
  "tinycloud.encryption/key.block",
  "tinycloud.encryption/key.unblock",
  "tinycloud.encryption/key.delete",
  "tinycloud.space/host",
  "tinycloud.space/create",
  "tinycloud.space/retire-owner",
  "tinycloud.space/delete",
  "tinycloud.space/list",
  "tinycloud.space/info",
  "tinycloud.resource/list",
  "tinycloud.resource/dependencies",
  "tinycloud.resource/delete",
  "tinycloud.vfs/get",
  "tinycloud.vfs/list",
  "tinycloud.vfs/metadata",
  "tinycloud.vfs/put",
  "tinycloud.vfs/delete"
]);
var CAPABILITY_SERVICES = /* @__PURE__ */ new Set([
  "kv",
  "sql",
  "duckdb",
  "capabilities",
  "delegation",
  "hooks",
  "encryption",
  "space",
  "resource",
  "vfs"
]);
var MAX_CAUSE_DEPTH2 = 8;
var SECRET_REQUEST_MAX_NAMES = 10;
var SECRET_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
var ENCRYPTION_URN_PREFIX = "urn:tinycloud:encryption:";
var NETWORK_NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
var REVOKED_GRANT_BODY = /\b401 - (?:Invalid invocation: )?delegation-(?:revoked: [A-Za-z0-9]+|ancestor-revoked: ancestor=[A-Za-z0-9]+ invoked=[A-Za-z0-9]+)\s*$/;
var REVOKED_GRANT_CODES = /* @__PURE__ */ new Set([
  "AUTH_DELEGATION_REVOKED",
  "AUTH_DELEGATION_ANCESTOR_REVOKED"
]);
var NODE_REVOCATION_CODES = /* @__PURE__ */ new Set([
  "delegation_revoked",
  "parent_revoked",
  "ancestor_revoked"
]);
var REVOKED_GRANT_MESSAGE = `This grant was revoked. Ask the owner for a new grant (\`${CLI_NAME} auth request ...\`).`;
function isValidSecretName(name) {
  return name.length <= 64 && SECRET_NAME_RE.test(name);
}
function isValidEncryptionNetworkId(networkId) {
  if (!networkId.startsWith(ENCRYPTION_URN_PREFIX)) return false;
  const body = networkId.slice(ENCRYPTION_URN_PREFIX.length);
  const lastColon = body.lastIndexOf(":");
  if (lastColon <= 0 || lastColon === body.length - 1) return false;
  const ownerDid = body.slice(0, lastColon);
  const name = body.slice(lastColon + 1);
  if (!ownerDid.startsWith("did:")) return false;
  const didParts = ownerDid.split(":");
  if (didParts.length < 3 || didParts.some((p) => p.length === 0)) return false;
  return NETWORK_NAME_RE.test(name);
}
function parseCapabilityResource(resource, service) {
  if (resource.length === 0 || resource.length > 1024 || !CAPABILITY_SERVICES.has(service) || /[\s\p{C}*#]/u.test(resource) || resource.includes("://")) return void 0;
  const segments = resource.split("/");
  if (!/^tinycloud:[A-Za-z0-9][A-Za-z0-9:._-]*$/.test(segments[0])) return void 0;
  const serviceIndex = segments.findIndex(
    (segment, index) => index > 0 && CAPABILITY_SERVICES.has(segment)
  );
  if (serviceIndex < 1 || segments[serviceIndex] !== service) return void 0;
  if (segments.slice(1, serviceIndex).some(
    (segment) => segment.length === 0 || segment === "." || segment === ".."
  )) return void 0;
  const pathSegments = segments.slice(serviceIndex + 1);
  if (pathSegments.some((segment) => segment === "." || segment === "..")) return void 0;
  if (service !== "kv" && (pathSegments.length === 0 || pathSegments[pathSegments.length - 1] === "")) return void 0;
  return {
    space: segments.slice(0, serviceIndex).join("/"),
    path: pathSegments.join("/")
  };
}
function safeCapabilityResource(value, service, action) {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024) return false;
  if (service === "encryption" && value.startsWith(ENCRYPTION_URN_PREFIX)) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9_.:/-]*$/.test(value) || value.includes("//") || value.split("/").some((segment) => segment === "." || segment === "..")) return false;
    return isValidEncryptionNetworkId(value);
  }
  const parsed = parseCapabilityResource(value, service);
  return parsed !== void 0 && (!parsed.path.endsWith("/") || service === "kv" && action === "tinycloud.kv/list") && (parsed.path !== "" || service === "kv" && action === "tinycloud.kv/list");
}
function errorStatusOf(node) {
  const meta = node.meta;
  const candidates = [
    node.status,
    node.statusCode,
    typeof meta === "object" && meta !== null ? meta.status : void 0
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 400 && candidate <= 599) {
      return candidate;
    }
  }
  return void 0;
}
function authorizationVerdictOf(error) {
  const seen = /* @__PURE__ */ new Set();
  let sawUnauthorizedCode = false;
  let node = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH2 && typeof node === "object" && node !== null && !seen.has(node); depth += 1) {
    seen.add(node);
    const record = node;
    const status = errorStatusOf(record);
    if (status === 401) return "unauthenticated";
    if (status === 403) return "forbidden";
    if (status !== void 0) return "other";
    if (record.code === "AUTH_UNAUTHORIZED") sawUnauthorizedCode = true;
    node = record.cause;
  }
  return sawUnauthorizedCode ? "forbidden" : void 0;
}
function validatedCapabilityOf(error) {
  const verdict = authorizationVerdictOf(error);
  if (verdict !== "unauthenticated" && verdict !== "forbidden") return void 0;
  const seen = /* @__PURE__ */ new Set();
  let node = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH2 && typeof node === "object" && node !== null && !seen.has(node); depth += 1) {
    seen.add(node);
    const record = node;
    const status = errorStatusOf(record);
    const meta = record.meta;
    if ((status === 401 || status === 403 || status === void 0 && record.code === "AUTH_UNAUTHORIZED") && typeof meta === "object" && meta !== null && !Array.isArray(meta)) {
      const metadata = meta;
      const { resource, requiredAction } = metadata;
      if (typeof requiredAction === "string" && GRANTABLE_ACTIONS.has(requiredAction)) {
        const actionService = requiredAction.slice("tinycloud.".length, requiredAction.indexOf("/"));
        const explicitService = record.service === void 0 ? metadata.service : record.service;
        if (safeCapabilityResource(resource, actionService, requiredAction) && (explicitService === void 0 || explicitService === actionService || explicitService === `tinycloud.${actionService}`)) {
          return { resource, requiredAction };
        }
      }
    }
    node = record.cause;
  }
  return void 0;
}
function nodeRefusalText(body) {
  const trimmed = body.trim();
  if (!trimmed.startsWith("{")) return body;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return body;
  }
  return typeof parsed === "object" && parsed !== null && "code" in parsed && NODE_REVOCATION_CODES.has(parsed.code) && "error" in parsed && typeof parsed.error === "string" ? parsed.error : body;
}
function isRevokedGrantRefusal(error) {
  if (authorizationVerdictOf(error) !== "unauthenticated") return false;
  const seen = /* @__PURE__ */ new Set();
  let node = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH2 && typeof node === "object" && node !== null && !seen.has(node); depth += 1) {
    seen.add(node);
    const { code, message, cause } = node;
    if (REVOKED_GRANT_CODES.has(code)) return true;
    if (typeof message === "string") {
      const sep = "401 - ";
      const start = message.indexOf(sep);
      const end = start + sep.length;
      const readable = start < 0 ? message : message.slice(0, end) + nodeRefusalText(message.slice(end));
      if (REVOKED_GRANT_BODY.test(readable)) return true;
    }
    node = cause;
  }
  return false;
}
var activeProfileName;
function setActiveProfileName(name) {
  activeProfileName = name;
}
var GRANT_REVOKED_EXIT_CODE = ExitCode.PERMISSION_DENIED;
function approvalPendingOf(error) {
  const pending = error.code === "APPROVAL_PENDING" ? error.metadata?.pending : void 0;
  if (typeof pending !== "object" || pending === null) return void 0;
  const { step, of, approvalUrl, expiresAt } = pending;
  if (typeof step !== "number" || !Number.isInteger(step) || typeof of !== "number" || !Number.isInteger(of) || typeof approvalUrl !== "string" || typeof expiresAt !== "string") return void 0;
  return { step, of, approvalUrl, expiresAt };
}
var CLIError = class extends Error {
  constructor(code, message, exitCode = ExitCode.ERROR, metadata) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
    this.metadata = metadata;
    this.name = "CLIError";
    if (typeof metadata?.status === "number" && Number.isInteger(metadata.status) && metadata.status >= 400 && metadata.status <= 599) this.status = metadata.status;
  }
  status;
};
function registryUnavailableError(error) {
  if (typeof error !== "object" || error === null) return void 0;
  const record = error;
  let failure;
  if (record.code === "registry_unavailable" && typeof record.message === "string") {
    failure = record;
  } else if (typeof record.cause === "object" && record.cause !== null) {
    const cause = record.cause;
    if (cause.code === "registry_unavailable" && typeof cause.message === "string") {
      failure = cause;
    }
  }
  if (!failure) return void 0;
  const meta = typeof failure.meta === "object" && failure.meta !== null && !Array.isArray(failure.meta) ? failure.meta : void 0;
  return new CLIError(
    "REGISTRY_UNAVAILABLE",
    meta?.reason === "no-saved-settings" ? "Couldn't reach your storage settings, and none are saved on this computer yet, so this didn't run. Try again in a few minutes." : "Couldn't get your storage settings. Try again in a few minutes.",
    ExitCode.ERROR
  );
}
function cliErrorFromService(error, message = error.message) {
  if (error instanceof CLIError) return error;
  if (error.code === NAMED_KEYS_UNSUPPORTED) {
    return new CLIError(NAMED_KEYS_UNSUPPORTED, NAMED_KEYS_UNSUPPORTED_MESSAGE, ExitCode.NAMED_KEYS_UNSUPPORTED);
  }
  if (error.code === NAMED_KEYS_CHECK_FAILED) {
    return new CLIError(NAMED_KEYS_CHECK_FAILED, NAMED_KEYS_CHECK_FAILED_MESSAGE, ExitCode.NETWORK_ERROR);
  }
  const nodeRetry = nodeRetryError(error);
  if (nodeRetry) return nodeRetry;
  const storageFull = storageFullError(error);
  if (storageFull) return storageFull;
  const meta = { ...error.meta };
  delete meta.hint;
  const status = error.status ?? error.statusCode;
  if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) meta.status = status;
  const verdict = authorizationVerdictOf({ ...error, meta });
  if (verdict === void 0) {
    const unavailable = registryUnavailableError(error);
    if (unavailable) return unavailable;
  }
  if (verdict === void 0 && message.includes("Missing private key parameter in JWK")) {
    return missingPrivateKeyError();
  }
  const missingCapability = validatedCapabilityOf({ ...error, meta }) !== void 0;
  const denied = verdict === "forbidden" || verdict === "unauthenticated" && missingCapability || verdict === void 0 && error.code === "PERMISSION_DENIED";
  const unauthenticated = !denied && (verdict === "unauthenticated" || verdict === void 0 && error.code === "AUTH_REQUIRED");
  if (unauthenticated && isRevokedGrantRefusal({ ...error, meta, message })) {
    return new CLIError("GRANT_REVOKED", REVOKED_GRANT_MESSAGE, GRANT_REVOKED_EXIT_CODE, { status: 401 });
  }
  return new CLIError(
    denied ? "PERMISSION_DENIED" : unauthenticated ? "AUTH_REQUIRED" : error.code,
    message,
    denied ? ExitCode.PERMISSION_DENIED : unauthenticated ? ExitCode.AUTH_REQUIRED : ExitCode.ERROR,
    meta
  );
}
function nodeRetryError(error) {
  if (typeof error !== "object" || error === null) return void 0;
  const { code, meta, metadata } = error;
  if (code !== "NODE_BUSY" && code !== "REQUEST_TIMEOUT" && code !== "OUTCOME_UNKNOWN") return void 0;
  const details = typeof meta === "object" && meta !== null ? meta : typeof metadata === "object" && metadata !== null ? metadata : {};
  const retryAfterMs = details.retryAfterMs;
  const wait = typeof retryAfterMs === "number" && Number.isFinite(retryAfterMs) && retryAfterMs >= 0 ? `in ${Math.max(1, Math.ceil(retryAfterMs / 1e3))} s` : "shortly";
  if (code === "OUTCOME_UNKNOWN") {
    return new CLIError(
      code,
      "Outcome unknown: the node may have applied the write. Check before retrying.",
      ExitCode.NODE_ERROR,
      { ...details, hint: "Read the data back before running the command again; repeating a write that already applied can duplicate it." }
    );
  }
  return new CLIError(
    code,
    code === "NODE_BUSY" ? `The node is busy, try again ${wait}.` : `The node timed out before applying anything, try again ${wait}.`,
    ExitCode.NODE_ERROR,
    details
  );
}
function wrapError(error) {
  const nodeRetry = nodeRetryError(error);
  if (nodeRetry) return nodeRetry;
  const storageFull = storageFullError(error);
  if (storageFull) return storageFull;
  if (error instanceof CLIError) return error;
  const folder = describeStateFolderError(error);
  if (folder) return new CLIError(error instanceof ProfileSymlinkError ? error.code : "STATE_FOLDER_NOT_WRITABLE", folder.message, ExitCode.ERROR, { hint: folder.hint });
  const message = error instanceof Error ? error.message : String(error);
  const verdict = authorizationVerdictOf(error);
  if (verdict === "unauthenticated") {
    return new CLIError("AUTH_REQUIRED", message, ExitCode.AUTH_REQUIRED);
  }
  if (verdict === "forbidden") {
    return new CLIError("PERMISSION_DENIED", message, ExitCode.PERMISSION_DENIED);
  }
  const unavailable = registryUnavailableError(error);
  if (unavailable) return unavailable;
  if (verdict === void 0 && message.includes("Missing private key parameter in JWK")) {
    return missingPrivateKeyError();
  }
  if (error instanceof ProfileLockTimeoutError) {
    return new CLIError(
      "PROFILE_LOCK_TIMEOUT",
      `${message} Another tc or MCP process held this profile's lock, so the change that needed it was not written.`,
      ExitCode.ERROR,
      { hint: "Wait for the other command to finish and retry. A crashed process's lock is reclaimed automatically after 30 s." }
    );
  }
  if (error instanceof ProfileDeletedError) {
    return new CLIError("PROFILE_NOT_FOUND", message);
  }
  if (error instanceof ProfileSymlinkError) {
    return new CLIError("PROFILE_SYMLINK", message, ExitCode.ERROR);
  }
  if (verdict === void 0 && (message.includes("Not signed in") || message.includes("AUTH_EXPIRED") || message.includes("Session expired"))) {
    return new CLIError("AUTH_REQUIRED", message, ExitCode.AUTH_REQUIRED);
  }
  if (message.includes("NOT_FOUND") || message.includes("KV_NOT_FOUND")) {
    return new CLIError("NOT_FOUND", message, ExitCode.NOT_FOUND);
  }
  if (verdict === void 0 && message.includes("PERMISSION_DENIED")) {
    return new CLIError("PERMISSION_DENIED", message, ExitCode.PERMISSION_DENIED);
  }
  if (message.includes("ECONNREFUSED") || message.includes("ETIMEDOUT") || message.includes("fetch failed")) {
    return new CLIError("NETWORK_ERROR", message, ExitCode.NETWORK_ERROR);
  }
  return new CLIError("ERROR", message, ExitCode.ERROR);
}
function missingPrivateKeyError() {
  const profileName = activeProfileName ?? process.env.TC_PROFILE ?? DEFAULT_PROFILE;
  return new CLIError(
    "AUTH_REQUIRED",
    `Profile "${profileName}" cannot restore its session because its private key material is missing.`,
    ExitCode.AUTH_REQUIRED,
    { hint: `Sign in again with: ${CLI_NAME} --profile ${profileName} auth login --method openkey` }
  );
}
function storageFullError(error, progress) {
  if (error instanceof CLIError && error.exitCode === ExitCode.STORAGE_FULL) return error;
  const rejection = storageRejection(error);
  if (!rejection) return void 0;
  const { message, hint } = describeStorageRejection(rejection, progress);
  return new CLIError(rejection.code, message, ExitCode.STORAGE_FULL, { hint });
}
async function handleError(error) {
  const cliError = wrapError(error);
  await recordDiagnosticFailure(cliError, CONFIG_DIR).catch(() => void 0);
  const pending = approvalPendingOf(cliError);
  if (pending) {
    outputJson({ pending });
    process.stderr.write(`${safeBlock(cliError.message)}
`);
    if (registeredReplications().size === 0) return process.exit(cliError.exitCode);
    return closeReplication().then(() => process.exit(cliError.exitCode));
  }
  const prebuilt = typeof cliError.metadata?.hint === "string" ? cliError.metadata.hint : void 0;
  const hint = prebuilt ?? buildAuthHint(cliError) ?? (cliError.code === "NETWORK_ERROR" ? buildNetworkHint() : void 0);
  const authMeta = cliError.code === "AUTH_REQUIRED" || cliError.code === "PERMISSION_DENIED" ? cliError.metadata : void 0;
  const meta = {};
  if (cliError.code === "GRANT_REVOKED_LOCAL_REMOVE_FAILED" && typeof cliError.metadata?.causeCode === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(cliError.metadata.causeCode)) {
    meta.causeCode = cliError.metadata.causeCode;
  }
  if (cliError.status !== void 0 && authMeta !== void 0) meta.status = cliError.status;
  const capability = validatedCapabilityOf({ meta: authMeta });
  if (capability) {
    meta.resource = capability.resource;
    meta.requiredAction = capability.requiredAction;
  }
  const deniedNames = cliError.metadata?.deniedNames;
  const rawRecovery = cliError.metadata?.recovery;
  const rawSetup = cliError.code === "NOT_FOUND" || cliError.code === "PERMISSION_DENIED" ? cliError.metadata?.setup : void 0;
  const needsSecretRequestOps = rawSetup !== void 0 || typeof rawRecovery === "object" && rawRecovery !== null && "action" in rawRecovery && rawRecovery.action === "request_access";
  const secretRequestOps = needsSecretRequestOps ? await import("@tinycloud/operations/secret-request") : void 0;
  const recovery = safeCliRecovery(rawRecovery, {
    deniedNames: Array.isArray(deniedNames) && deniedNames.every((name) => typeof name === "string") ? deniedNames : []
  }, secretRequestOps?.isSafeRequestAccessRecovery);
  const setup = rawSetup !== void 0 && secretRequestOps ? safeCliSetup(rawSetup, secretRequestOps.buildSecretRequestUrl) : void 0;
  const progress = cliError.code === "NETWORK_ERROR" || cliError.code === "CANCELLED" ? safeCliProgress(cliError.metadata?.progress) : void 0;
  outputError(cliError.code, cliError.message, hint, {
    ...recovery ? { recovery } : {},
    ...setup ? { setup } : {},
    ...progress ? { progress } : {},
    ...Object.keys(meta).length ? { meta } : {},
    warnings: mergeWarnings(drainWarnings(), operationWarnings(cliError.metadata?.warnings))
  });
  if (registeredReplications().size === 0) return process.exit(cliError.exitCode);
  return closeReplication().then(() => process.exit(cliError.exitCode));
}
function safeCliRecovery(value, context, isSafeRequestAccess) {
  if (typeof value !== "object" || value === null || Array.isArray(value) || !("action" in value)) return void 0;
  const action = value.action;
  switch (action) {
    case "sign_in":
    case "complete_migration":
      return isSafeRecovery(value, action) ? { ...value } : void 0;
    case "request_access":
      return isSafeRequestAccess?.(value, context.deniedNames) ? { ...value, names: [...value.names] } : void 0;
    default:
      return void 0;
  }
}
var SETUP_KEYS = { url: true, names: true, scope: true, owner: true, action: true };
function safeCliSetup(value, buildUrl) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
  const setup = { ...value };
  if (!Object.keys(setup).every((key) => SETUP_KEYS[key] === true)) return void 0;
  const { url, names, scope, owner, action } = setup;
  if (action !== "add_secret" || typeof url !== "string" || typeof owner !== "string") return void 0;
  if (!Array.isArray(names) || !names.every((name) => typeof name === "string")) return void 0;
  if (scope !== void 0 && typeof scope !== "string") return void 0;
  try {
    const link = buildUrl({ owner, names, ...scope !== void 0 ? { scope } : {} });
    if (link.url !== url || link.owner !== owner || link.names.length !== names.length) return void 0;
  } catch {
    return void 0;
  }
  return { url, names: [...names], ...scope !== void 0 ? { scope } : {}, owner, action };
}
function safeNameList(value) {
  if (!Array.isArray(value) || value.length > SECRET_REQUEST_MAX_NAMES) return void 0;
  if (!value.every((name) => typeof name === "string" && isValidSecretName(name))) return void 0;
  if (new Set(value).size !== value.length) return void 0;
  return [...value];
}
function safeCliProgress(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
  if (!("present" in value) || !("pending" in value) || Object.keys(value).length !== 2) return void 0;
  const present = safeNameList(value.present);
  const pending = safeNameList(value.pending);
  if (!present || !pending || present.some((name) => pending.includes(name))) return void 0;
  return { present, pending };
}
function buildAuthHint(error) {
  const capability = validatedCapabilityOf({ meta: error.metadata });
  if (!capability) return void 0;
  const spec = capSpecFromAuthMeta(capability.resource, capability.requiredAction);
  if (!spec) return void 0;
  return [
    "The active session is missing a TinyCloud capability.",
    `Request it with: ${CLI_NAME} auth request --cap '${spec.replaceAll("'", "'\\''")}'`,
    "Then retry the original command."
  ].join("\n");
}
function capSpecFromAuthMeta(resource, action) {
  const slash = action.indexOf("/");
  if (slash < 0) return void 0;
  const longService = action.slice(0, slash);
  const serviceShort = SERVICE_LONG_TO_SHORT[longService];
  if (!serviceShort) return void 0;
  const parsed = parseCapabilityResource(resource, serviceShort);
  if (!parsed) return void 0;
  const spaceName = parsed.space.slice(parsed.space.lastIndexOf(":") + 1);
  return `${longService}:${spaceName}:${parsed.path}:${action.slice(slash + 1)}`;
}
function buildNetworkHint() {
  const readHost = (name) => {
    try {
      const raw = readFileSync2(join2(PROFILES_DIR, name, "profile.json"), "utf8");
      return JSON.parse(raw).host;
    } catch {
      return void 0;
    }
  };
  let activeName = activeProfileName ?? process.env.TC_PROFILE ?? DEFAULT_PROFILE;
  if (!activeProfileName) {
    try {
      const cfg = JSON.parse(readFileSync2(CONFIG_FILE, "utf8"));
      activeName = process.env.TC_PROFILE ?? cfg.defaultProfile ?? DEFAULT_PROFILE;
    } catch {
    }
  }
  let names;
  try {
    names = readdirSync(PROFILES_DIR);
  } catch {
    return void 0;
  }
  const activeHost = readHost(activeName);
  const others = names.filter((n) => n !== activeName).map((n) => ({ name: n, host: readHost(n) })).filter((p) => Boolean(p.host));
  const lines = [];
  lines.push(activeHost ? `Active profile "${activeName}" \u2192 ${activeHost}` : `Active profile "${activeName}"`);
  if (others.length === 0) {
    lines.push(`No other profiles configured. Run \`${CLI_NAME} profile create <name>\` or \`${CLI_NAME} init\`.`);
  } else {
    lines.push(`Switch to a reachable profile:`);
    const longest = Math.max(...others.map((p) => p.name.length));
    for (const { name, host } of others) {
      lines.push(`  ${CLI_NAME} profile switch ${name.padEnd(longest)}   # ${host}`);
    }
  }
  lines.push(`Or override per-command with --host or TC_HOST.`);
  return lines.join("\n");
}

export {
  registerReplication,
  replicationForProfile,
  registeredReplications,
  closeReplication,
  redactDiagnosticLog,
  readDiagnosticLogs,
  clearDiagnosticLogs,
  storageRejection,
  setActiveProfileName,
  GRANT_REVOKED_EXIT_CODE,
  approvalPendingOf,
  CLIError,
  cliErrorFromService,
  wrapError,
  storageFullError,
  handleError,
  safeCliRecovery
};
//# sourceMappingURL=chunk-XTT4UTGB.js.map