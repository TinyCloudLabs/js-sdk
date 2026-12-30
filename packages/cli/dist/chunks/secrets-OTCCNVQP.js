import {
  registerSecretsCommand
} from "./chunk-LXX4CTCF.js";
import {
  validatePrivateOutput,
  writePrivateOutput
} from "./chunk-ROLNMOYY.js";
import {
  currentCommandEntryMs,
  ensureDelegationAuthority,
  refreshOpenKeySession,
  runAuthRequest
} from "./chunk-63TWM7J2.js";
import "./chunk-7QOTIGCW.js";
import {
  readStdin
} from "./chunk-2R6I2MRS.js";
import "./chunk-EMKVGWKO.js";
import "./chunk-XGRGP5K5.js";
import "./chunk-J6356VYH.js";
import {
  invokeOperation,
  invokeSecretsGetWithLocalAuthorityRetry
} from "./chunk-KLZFPMAF.js";
import "./chunk-Z2PLPEOF.js";
import "./chunk-CXSQZXQ2.js";
import "./chunk-PZEQCE4Z.js";
import "./chunk-X3G54YAW.js";
import {
  tryOpenBrowser,
  warnBrowserNotOpened
} from "./chunk-N5HHSLV2.js";
import "./chunk-XKBMYZSG.js";
import "./chunk-GHRMMBVK.js";
import {
  sessionExpiresAt
} from "./chunk-RJR6ABIO.js";
import "./chunk-ZJDRWS2J.js";
import "./chunk-4FDUCAHC.js";
import "./chunk-OCVETHDD.js";
import "./chunk-DPEB6NTC.js";
import "./chunk-OHV365Q7.js";
import {
  ensureAuthenticated
} from "./chunk-KFHTLM3X.js";
import "./chunk-HK2UV2GS.js";
import "./chunk-P2B7L2VY.js";
import "./chunk-D2SJFIIY.js";
import "./chunk-6UMZWABG.js";
import "./chunk-ZEZ2XNH6.js";
import "./chunk-GKF5TURW.js";
import "./chunk-CW7E22B3.js";
import {
  isBotHistoryScope,
  isOverlongStoredScope,
  secretKeyPathForVaultPath,
  secretKeyResource,
  secretKeyResourceForVaultPath,
  unreadableSecretNote
} from "./chunk-NB5I537V.js";
import "./chunk-56OH6RE7.js";
import {
  canonicalNetworkUrn
} from "./chunk-UEBFBKBZ.js";
import "./chunk-AQZ2QISU.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-3U543KD5.js";
import {
  sessionExpiredError,
  withSignInHint
} from "./chunk-FDB6BESK.js";
import {
  resolveSpaceUri
} from "./chunk-L2LE6OFG.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-XJDDKQ6V.js";
import "./chunk-RV3VTREU.js";
import {
  CLIError,
  cliErrorFromService,
  closeReplication,
  handleError,
  wrapError
} from "./chunk-XTT4UTGB.js";
import {
  ExitCode,
  formatCheck,
  formatSection,
  mergeWarnings,
  operationWarnings,
  outputJson,
  outputWarnings,
  safeInline,
  shouldOutputJson,
  theme,
  withSpinner
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/secrets.ts
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";
import { readFile } from "fs/promises";
import { join } from "path";
import { constants as osConstants, homedir, hostname, userInfo } from "os";
import * as nodeSdk from "@tinycloud/node-sdk";
import { appSecretScope, MAX_SECRET_NAME_LENGTH, secretNameTooLongRefusal } from "@tinycloud/sdk-core";
import { isLocalOwnerProfile, liveStoredLease, ownerSessionLacksProof } from "@tinycloud/operations/profile";
import {
  buildSecretManagerUrl,
  buildSecretRequestUrl,
  canonicalSecretRequestOwner,
  isValidSecretRequestScope,
  missingSecretRecovery,
  ownerOfSpace,
  resolveSecretsOwner,
  SecretRequestInputError,
  validSecretNames
} from "@tinycloud/operations/secret-request";
import {
  SECRET_DECRYPT_CAPABILITY,
  secretCapabilityAction
} from "@tinycloud/operations/secret-capabilities";

// src/lib/secret-type.ts
import { SECRET_TYPES, isSecretType } from "@tinycloud/sdk-core";
import { parseTotpSeed } from "@tinycloud/sdk-services/secrets/totp";
function parseSecretTypeOption(input) {
  if (input === void 0) return void 0;
  if (!isSecretType(input)) {
    throw new CLIError(
      "USAGE_ERROR",
      `Unknown secret type ${JSON.stringify(input)}. Use one of: ${SECRET_TYPES.join(", ")}.`,
      ExitCode.USAGE_ERROR
    );
  }
  return input;
}
function assertSecretValueMatchesType(type, value) {
  if (type !== "totp") return;
  const parsed = parseTotpSeed(value);
  if (!parsed.ok) {
    throw new CLIError(
      "USAGE_ERROR",
      `The value is not a usable TOTP seed: ${parsed.message}`,
      ExitCode.USAGE_ERROR,
      { hint: "Pass a base32 seed or an otpauth://totp/... link, or store it without --type totp." }
    );
  }
}

// src/lib/probe-child.ts
import { spawn as nodeSpawn } from "child_process";
var ATTEMPT_BUDGET_MS = 2e4;
var KILL_GRACE_MS = 500;
var MAX_PROBE_LINE_BYTES = 64 * 1024;
var MAX_STDERR_BYTES = 64 * 1024;
var STATUS_OPERATION_ID = "tinycloud.secrets.status";
var ERROR_CODE_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
function probeCommandArgs(request) {
  return [
    "--json",
    "--profile",
    request.profile,
    "--host",
    request.host,
    "secrets",
    "probe",
    ...request.names,
    ...request.scope === void 0 ? [] : ["--scope", request.scope],
    ...request.owner === void 0 ? [] : ["--owner", request.owner]
  ];
}
function probeChildArgv(request) {
  const script = process.argv[1];
  if (script === void 0) throw new Error("Cannot locate the tc entry point for the probe child.");
  return [...process.execArgv, script, ...probeCommandArgs(request)];
}
function runProbeChild(request, options = {}) {
  const command = options.command ?? process.execPath;
  const args = options.argv ?? probeChildArgv(request);
  const budgetMs = options.budgetMs ?? ATTEMPT_BUDGET_MS;
  const killGraceMs = options.killGraceMs ?? KILL_GRACE_MS;
  const spawn2 = options.spawn ?? nodeSpawn;
  const signal = options.signal;
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ kind: "cancelled" });
      return;
    }
    const child = spawn2(command, args, { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let outcome;
    let stdout = Buffer.alloc(0);
    let stderr = Buffer.alloc(0);
    let exited = false;
    let stopping = false;
    let graceTimer;
    const stop = () => {
      if (exited || stopping) return;
      stopping = true;
      child.kill("SIGTERM");
      graceTimer = setTimeout(() => {
        if (!exited) child.kill("SIGKILL");
      }, killGraceMs);
    };
    const settle = (value) => {
      if (outcome !== void 0) return;
      outcome = value;
      stop();
    };
    const onAbort = () => settle({ kind: "cancelled" });
    const budgetTimer = setTimeout(() => settle({ kind: "timeout" }), budgetMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    const finish = () => {
      if (exited) return;
      exited = true;
      clearTimeout(budgetTimer);
      clearTimeout(graceTimer);
      signal?.removeEventListener("abort", onAbort);
      if (outcome === void 0) {
        const envelope = stdout.length > 0 && stdout.length <= MAX_PROBE_LINE_BYTES ? parseStatusEnvelope(stdout.toString("utf8")) : void 0;
        outcome = envelope !== void 0 ? { kind: "ok", envelope } : probeFailed(stderr.toString("utf8"));
      }
      resolve(outcome);
    };
    if (child.pid !== void 0) options.onSpawn?.(child.pid);
    child.stdout?.on("data", (chunk) => {
      if (outcome !== void 0) return;
      stdout = Buffer.concat([stdout, chunk]);
      const newline = stdout.indexOf(10);
      if (newline >= 0 && newline <= MAX_PROBE_LINE_BYTES) {
        const envelope = parseStatusEnvelope(stdout.subarray(0, newline).toString("utf8"));
        settle(envelope !== void 0 ? { kind: "ok", envelope } : { kind: "probe_failed" });
      } else if (newline > MAX_PROBE_LINE_BYTES || newline < 0 && stdout.length > MAX_PROBE_LINE_BYTES) {
        settle({ kind: "probe_failed" });
      }
    });
    child.stderr?.on("data", (chunk) => {
      stderr = Buffer.concat([stderr, chunk]);
      if (stderr.length > MAX_STDERR_BYTES) stderr = stderr.subarray(stderr.length - MAX_STDERR_BYTES);
    });
    child.on("error", () => {
      settle({ kind: "probe_failed" });
      if (child.pid === void 0) finish();
    });
    child.on("close", finish);
  });
}
function probeFailed(stderr) {
  const code = childErrorCode(stderr);
  return code === void 0 ? { kind: "probe_failed" } : { kind: "probe_failed", childErrorCode: code };
}
function childErrorCode(stderr) {
  const lines = stderr.split("\n");
  for (let start = lines.length - 1; start >= 0; start -= 1) {
    if (!lines[start].startsWith("{")) continue;
    try {
      const parsed = JSON.parse(lines.slice(start).join("\n"));
      if (typeof parsed !== "object" || parsed === null || !("error" in parsed)) continue;
      const error = parsed.error;
      if (typeof error !== "object" || error === null || !("code" in error)) continue;
      return typeof error.code === "string" && ERROR_CODE_RE.test(error.code) ? error.code : void 0;
    } catch {
    }
  }
  return void 0;
}
function plainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseStatusEnvelope(line) {
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    return void 0;
  }
  if (!plainObject(parsed)) return void 0;
  const value = parsed;
  if (!plainObject(value.operation) || value.operation?.operationId !== STATUS_OPERATION_ID) return void 0;
  const warnings = Array.isArray(value.warnings) ? { warnings: value.warnings } : {};
  const operation = { operationId: STATUS_OPERATION_ID };
  if (value.status === "ok" && plainObject(value.output)) {
    return { status: "ok", operation, output: value.output, ...warnings };
  }
  const error = value.error;
  if (value.status === "error" && plainObject(error) && typeof error?.code === "string" && typeof error.message === "string") {
    return {
      status: "error",
      operation,
      error: {
        code: error.code,
        message: error.message,
        ...typeof error.retryable === "boolean" ? { retryable: error.retryable } : {},
        ...plainObject(error.details) ? { details: error.details } : {}
      },
      ...warnings
    };
  }
  return void 0;
}

// src/lib/run-command.ts
import { execFileSync, spawn } from "child_process";
import { existsSync, readFileSync } from "fs";
var FORWARDED_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"];
var TERMINAL_SIGNALS = { SIGINT: true, SIGQUIT: true, SIGHUP: true };
function psGroupArgs(pid) {
  return ["-o", "pgid=", "-o", "tpgid=", "-p", String(pid)];
}
function parsePsGroups(output) {
  const columns = output.trim().split(/\s+/);
  if (columns.length !== 2) return void 0;
  const group = Number(columns[0]);
  const foreground = Number(columns[1]);
  return Number.isSafeInteger(group) && Number.isSafeInteger(foreground) ? { group, foreground } : void 0;
}
function processGroups() {
  try {
    const stat = readFileSync("/proc/self/stat", "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return { group: Number(fields[2]), foreground: Number(fields[5]) };
  } catch {
  }
  try {
    const ps = existsSync("/bin/ps") ? "/bin/ps" : "/usr/bin/ps";
    return parsePsGroups(execFileSync(ps, psGroupArgs(process.pid), {
      env: {},
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2e3
    }));
  } catch {
    return void 0;
  }
}
function inTerminalForeground() {
  const groups = processGroups();
  return groups !== void 0 && groups.foreground > 0 && groups.group === groups.foreground;
}
function runCommand(argv, env) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(argv[0], argv.slice(1), { stdio: "inherit", env, shell: false });
    } catch (error) {
      const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : void 0;
      resolve({ kind: "not_started", ...code === void 0 ? {} : { errno: code } });
      return;
    }
    const forward = (signal) => {
      if (TERMINAL_SIGNALS[signal] && inTerminalForeground()) return;
      child.kill(signal);
    };
    for (const signal of FORWARDED_SIGNALS) process.on(signal, forward);
    const settle = (outcome) => {
      for (const signal of FORWARDED_SIGNALS) process.off(signal, forward);
      resolve(outcome);
    };
    child.on("error", (error) => {
      if (child.pid === void 0) settle({ kind: "not_started", ...error.code === void 0 ? {} : { errno: error.code } });
    });
    child.once("exit", (code, signal) => {
      settle(signal !== null ? { kind: "signaled", signal } : { kind: "exited", code: code ?? 1 });
    });
  });
}

// src/lib/secrets-wait.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var WAIT_BACKOFF_MS = [3e3, 4500, 6750, 10125];
var WAIT_STEADY_INTERVAL_MS = 15e3;
var MAX_WAIT_TIMEOUT_MS = 9 * 6e4;
var MAX_CONSECUTIVE_FAILURES = 5;
var TIMEOUT_RE = /^(0|\d+s|\d+m)$/;
var RETRYABLE_STATUS_ERRORS = { NODE_UNREACHABLE: true, NODE_ERROR: true };
var EXPLICIT_KEY_HINT = `${CLI_NAME} secrets wait never signs in, and an explicit private key has no stored session. Use a local profile signed in once with ${CLI_NAME} --profile <profile> auth login --method local, without TC_PRIVATE_KEY.`;
function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
function parseWaitTimeout(value) {
  if (!TIMEOUT_RE.test(value)) {
    throw new CLIError("INVALID_TIMEOUT", `Invalid --timeout ${JSON.stringify(value)}: use 0, Ns or Nm (for example 90s or 5m).`, ExitCode.USAGE_ERROR);
  }
  const amount = value === "0" ? 0 : Number(value.slice(0, -1));
  const ms = value.endsWith("m") ? amount * 6e4 : amount * 1e3;
  if (ms > MAX_WAIT_TIMEOUT_MS) {
    throw new CLIError("INVALID_TIMEOUT", "--timeout may be at most 9m.", ExitCode.USAGE_ERROR);
  }
  return ms;
}
async function runSecretsWait(request, deps) {
  const deadline = deps.now() + request.timeoutMs;
  let progress;
  let lastPending;
  let lastWarnings;
  let failures = 0;
  let step = 0;
  const cancelled = () => new CLIError(
    "CANCELLED",
    `Interrupted: ${CLI_NAME} secrets wait stopped before the secrets were ready.`,
    ExitCode.CANCELLED,
    progress === void 0 ? {} : { progress }
  );
  const networkError = (message) => new CLIError(
    "NETWORK_ERROR",
    message,
    ExitCode.NETWORK_ERROR,
    {
      ...progress === void 0 ? {} : { progress },
      ...lastWarnings === void 0 ? {} : { warnings: lastWarnings }
    }
  );
  for (; ; ) {
    if (deps.signal.aborted) throw cancelled();
    const final = deps.now() >= deadline;
    const outcome = await deps.runProbe(deps.signal);
    if (deps.signal.aborted || outcome.kind === "cancelled") throw cancelled();
    let failed = false;
    switch (outcome.kind) {
      case "timeout":
        failed = true;
        break;
      case "probe_failed":
        throw new CLIError(
          "PROBE_FAILED",
          outcome.childErrorCode === void 0 ? "The status probe exited without a result." : `The status probe exited without a result (${outcome.childErrorCode}).`,
          ExitCode.ERROR
        );
      case "ok": {
        const envelope = outcome.envelope;
        lastWarnings = envelope.warnings;
        if (envelope.status === "error") {
          if (RETRYABLE_STATUS_ERRORS[envelope.error.code] === true && envelope.error.retryable !== false) {
            failed = true;
            break;
          }
          throw statusError(envelope.error, request.profile, envelope.warnings);
        }
        const output = statusOutput(envelope.output);
        if (output === void 0) throw new CLIError("PROBE_FAILED", "The status probe returned an unexpected result.", ExitCode.ERROR);
        if (output.status === "ready") {
          return {
            exitCode: ExitCode.SUCCESS,
            stdout: { status: "ready", names: [...output.names], ...output.scope === void 0 ? {} : { scope: output.scope } },
            ...envelope.warnings === void 0 ? {} : { warnings: envelope.warnings }
          };
        }
        if (output.status === "consent_required") throw consentError(output, request.consentHint, envelope.warnings);
        progress = { present: [...output.present], pending: [...output.pending] };
        lastPending = output;
        break;
      }
    }
    if (failed) {
      failures += 1;
      if (failures >= MAX_CONSECUTIVE_FAILURES) {
        throw networkError(`The TinyCloud node could not be reached (${failures} attempts in a row).`);
      }
    } else {
      failures = 0;
    }
    const end = deps.now();
    if (final || end >= deadline) {
      if (failed || lastPending === void 0) {
        throw networkError("The TinyCloud node could not be reached before the wait's deadline.");
      }
      return {
        exitCode: ExitCode.PENDING,
        stdout: {
          status: "pending",
          pending: [...lastPending.pending],
          present: [...lastPending.present],
          ...lastPending.setup !== void 0 ? { url: lastPending.setup.url } : lastPending.hint !== void 0 ? { hint: lastPending.hint } : {}
        },
        ...lastWarnings === void 0 ? {} : { warnings: lastWarnings }
      };
    }
    const interval = WAIT_BACKOFF_MS[step] ?? WAIT_STEADY_INTERVAL_MS;
    step += 1;
    await deps.sleep(Math.min(interval, deadline - end), deps.signal);
  }
}
function stringList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : void 0;
}
function statusOutput(output) {
  const { status, owner, scope, setup, hint } = output;
  const names = stringList(output.names);
  const present = stringList(output.present);
  const pending = stringList(output.pending);
  const denied = stringList(output.denied);
  if (status !== "ready" && status !== "pending" && status !== "consent_required") return void 0;
  if (typeof owner !== "string" || !names || !present || !pending || !denied) return void 0;
  if (scope !== void 0 && typeof scope !== "string") return void 0;
  if (hint !== void 0 && typeof hint !== "string") return void 0;
  if (setup !== void 0 && (typeof setup !== "object" || setup === null || !("url" in setup) || typeof setup.url !== "string")) return void 0;
  return {
    status,
    owner,
    names,
    present,
    pending,
    denied,
    ...scope === void 0 ? {} : { scope },
    ...setup === void 0 ? {} : { setup },
    ...hint === void 0 ? {} : { hint }
  };
}
function consentError(output, hint, warnings) {
  const denied = [...output.denied];
  return new CLIError(
    "PERMISSION_DENIED",
    `This profile may not read ${denied.join(", ")}. The owner must approve access first.`,
    ExitCode.PERMISSION_DENIED,
    {
      hint,
      recovery: {
        action: "request_access",
        names: denied,
        owner: output.owner,
        ...output.scope === void 0 ? {} : { scope: output.scope }
      },
      deniedNames: denied,
      ...output.setup === void 0 ? {} : { setup: output.setup },
      ...warnings === void 0 ? {} : { warnings }
    }
  );
}
function recoveryOf(error, action) {
  const recovery = error.details?.recovery;
  if (typeof recovery !== "object" || recovery === null) return void 0;
  const candidate = recovery;
  if (candidate.action !== action) return void 0;
  return candidate.command === void 0 || typeof candidate.command === "string" ? recovery : void 0;
}
function statusError(error, profile, warnings) {
  const extra = warnings === void 0 ? {} : { warnings };
  if (error.code === "AUTH_REQUIRED" && error.details?.reason === "explicit_key") {
    return new CLIError("AUTH_REQUIRED", error.message, ExitCode.AUTH_REQUIRED, { hint: EXPLICIT_KEY_HINT, ...extra });
  }
  if (error.code === "AUTH_REQUIRED" || error.code === "SESSION_NOT_FOUND") {
    const recovery = recoveryOf(error, "sign_in");
    if (recovery !== void 0) {
      const hint = recovery.command !== void 0 ? `Sign in once with: ${recovery.command}, then retry.` : `Sign in to profile "${profile}" once with ${CLI_NAME} auth login, then retry.`;
      return new CLIError("AUTH_REQUIRED", error.message, ExitCode.AUTH_REQUIRED, { hint, recovery, ...extra });
    }
  }
  if (error.code === "PROFILE_MIGRATION_REQUIRED") {
    const recovery = recoveryOf(error, "complete_migration");
    const hint = recovery?.command !== void 0 ? `Run ${recovery.command} once to finish this profile's one-time upgrade, then retry wait.` : `Run ${CLI_NAME} auth caps once with profile "${profile}" to finish its one-time upgrade, then retry wait.`;
    return new CLIError("PROFILE_MIGRATION_REQUIRED", error.message, ExitCode.ERROR, {
      hint,
      ...recovery === void 0 ? {} : { recovery },
      ...extra
    });
  }
  if (error.code === "INPUT_INVALID") {
    const reason = error.details?.reason;
    if (reason === "OWNER_MISMATCH") return new CLIError("OWNER_MISMATCH", error.message, ExitCode.USAGE_ERROR, extra);
    if (reason === "OWNER_DID_UNKNOWN") return new CLIError("OWNER_DID_UNKNOWN", error.message, ExitCode.AUTH_REQUIRED, extra);
    return new CLIError("INPUT_INVALID", error.message, ExitCode.USAGE_ERROR, extra);
  }
  const mapped = cliErrorFromService(error);
  return new CLIError(mapped.code, mapped.message, mapped.exitCode, { ...mapped.metadata, ...extra });
}

// src/commands/secrets.ts
import { migrateSecrets } from "@tinycloud/sdk-services/secrets/migrate";
import { secretReadPermissions } from "@tinycloud/sdk-services";

// src/lib/key-approval-batches.ts
var MEASURED_HEADER_LIMIT_BYTES = 32751;
var FALLBACK_BATCH_BUDGET_BYTES = Math.floor(MEASURED_HEADER_LIMIT_BYTES * 0.7);
var MAX_CHECK_BYTES = 256 * 1024;
var HEADER_LINE_OVERHEAD_BYTES = 17;
var BASE_RESERVE_BYTES = 3e3;
var MOVE_APPROVAL_LEAD_BYTES = 2e3;
var MAX_HALVINGS = 3;
var CHECK_TIMEOUT_MS = 1e4;
var CHECK_HEADER = "X-TinyCloud-Header-Check";
var MAX_ERROR_BODY_BYTES = 4096;
function estimateKeyBytes(resource) {
  const length = new TextEncoder().encode(resource).length;
  return Math.ceil(1.05 * (4 / 3) * (4 / 3 * (length + 80) + length + 59));
}
function estimateBatchBytes(resources) {
  return resources.reduce((sum, resource) => sum + estimateKeyBytes(resource), BASE_RESERVE_BYTES);
}
function batchKeyPaths(keyPaths, resourceOf, budgetBytes, leadBytes = 0) {
  const batches = [];
  let current = [];
  let bytes = BASE_RESERVE_BYTES + leadBytes;
  for (const keyPath of [...new Set(keyPaths)].sort()) {
    const cost = estimateKeyBytes(resourceOf(keyPath));
    if (current.length > 0 && bytes + cost > budgetBytes) {
      batches.push(current);
      current = [];
      bytes = BASE_RESERVE_BYTES;
    }
    current.push(keyPath);
    bytes += cost;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}
async function checkHeaderFits(origin, bytes, fetchImpl = globalThis.fetch) {
  let response;
  try {
    response = await fetchImpl(new URL("/version", origin), {
      method: "GET",
      headers: { [CHECK_HEADER]: "a".repeat(Math.min(bytes, MAX_CHECK_BYTES)) },
      redirect: "manual",
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS)
    });
  } catch {
    return "unknown";
  }
  if (response.ok) {
    await response.body?.cancel().catch(() => void 0);
    return "fits";
  }
  if (response.status === 431) {
    await response.body?.cancel().catch(() => void 0);
    return "too_large";
  }
  const body = await readHead(response, MAX_ERROR_BODY_BYTES);
  return response.status === 400 && /Request Header Or Cookie Too Large/i.test(body) ? "too_large" : "unknown";
}
async function readHead(response, limit) {
  const reader = response.body?.getReader();
  if (reader === void 0) return "";
  const chunks = [];
  let size = 0;
  try {
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value.subarray(0, limit - size));
      size += Math.min(value.length, limit - size);
    }
  } catch {
  } finally {
    await reader.cancel().catch(() => void 0);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
async function planKeyApprovals(keyPaths, resourceOf, origin, fetchImpl = globalThis.fetch, leadBytes = 0) {
  const fallback = {
    batches: batchKeyPaths(keyPaths, resourceOf, FALLBACK_BATCH_BUDGET_BYTES, leadBytes),
    budgetBytes: FALLBACK_BATCH_BUDGET_BYTES,
    budgetSource: "fallback"
  };
  let limitBytes = MAX_CHECK_BYTES - HEADER_LINE_OVERHEAD_BYTES;
  for (let halvings = 0; halvings <= MAX_HALVINGS; halvings++) {
    const budgetBytes = Math.floor(limitBytes * 0.7);
    if (budgetBytes <= FALLBACK_BATCH_BUDGET_BYTES) break;
    const batches = batchKeyPaths(keyPaths, resourceOf, budgetBytes, leadBytes);
    const bytes = Math.max(0, ...batches.map((batch, index) => estimateBatchBytes(batch.map(resourceOf)) + (index === 0 ? leadBytes : 0)));
    if (bytes <= FALLBACK_BATCH_BUDGET_BYTES || origin === void 0) break;
    const verdict = await checkHeaderFits(origin, Math.ceil(bytes * 1.05), fetchImpl);
    if (verdict === "fits") return { batches, budgetBytes, budgetSource: "measured" };
    if (verdict === "unknown") break;
    limitBytes = Math.floor(limitBytes / 2);
  }
  return fallback;
}
function keyApprovalsLine(plan) {
  const bytes = plan.budgetBytes.toLocaleString("en-US");
  return plan.budgetSource === "measured" ? `Key approvals: ${plan.requests} (each up to ${bytes} bytes, measured on this node).` : `Key approvals: ${plan.requests} (each up to ${bytes} bytes, safe default; this node's limit was not measured).`;
}

// src/commands/secrets.ts
var SECRETS_SPACE = "secrets";
var SECRET_KV_ABILITIES = {
  get: secretCapabilityAction("get"),
  put: secretCapabilityAction("put"),
  del: secretCapabilityAction("del"),
  list: secretCapabilityAction("list")
};
var NETWORK_GRANT_NEEDS_WALLET_KEY = "This profile signs in through OpenKey, and `secrets network grant` needs your wallet's own key to sign the grant. Set `TC_PRIVATE_KEY` and rerun it, or use a profile set up with `tc init --key-only` and `tc auth login --method local`.";
function authOptions(options) {
  const privateKey = options.privateKey || process.env.TC_PRIVATE_KEY;
  return privateKey ? { privateKey } : void 0;
}
function effectiveLocal(profile, options) {
  return profile !== null && isLocalOwnerProfile(profile) || authOptions(options) !== void 0;
}
function secretRequestUsageError(error) {
  return error instanceof SecretRequestInputError ? new CLIError(error.code, error.message, ExitCode.USAGE_ERROR) : error;
}
function requestedSecretScope(options) {
  if (options.scope !== void 0 && options.app !== void 0) {
    throw new CLIError("USAGE_ERROR", "Pass either --scope or --app, not both.", ExitCode.USAGE_ERROR);
  }
  if (options.app === void 0) return canonicalizeSecretScope(options.scope);
  try {
    return appSecretScope(options.app);
  } catch (error) {
    throw new CLIError("INVALID_SECRET_SCOPE", error instanceof Error ? error.message : String(error), ExitCode.USAGE_ERROR);
  }
}
var CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;
function defaultRequester() {
  try {
    const requester = `${userInfo().username}@${hostname().split(".")[0]}`;
    return requester.length <= 64 && !CONTROL_OR_FORMAT.test(requester) ? requester : void 0;
  } catch {
    return void 0;
  }
}
function resolveSecretScope(options) {
  return options.scope ? { scope: options.scope } : void 0;
}
function refuseReservedSecretScope(options) {
  canonicalizeSecretScope(resolveSecretScope(options)?.scope);
}
async function resolveSecretSpace(input, profileName) {
  return resolveSpaceUri(input, profileName, { useProfileDefault: false });
}
function secretsServiceForSpace(node, spaceUri) {
  return spaceUri ? node.secretsForSpace(spaceUri) : node.secrets;
}
var SECRET_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
var RESERVED_SECRET_SCOPES = /* @__PURE__ */ new Set(["default", "global"]);
function canonicalizeSecretScope(scope) {
  if (scope === void 0) return void 0;
  const trimmed = scope.trim();
  if (trimmed === "") {
    throw new CLIError(
      "INVALID_SECRET_SCOPE",
      "Secret scope must be non-empty; omit scope for global secrets.",
      ExitCode.USAGE_ERROR
    );
  }
  const canonical = trimmed.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (canonical === "") {
    throw new CLIError(
      "INVALID_SECRET_SCOPE",
      "Secret scope must contain at least one letter or number.",
      ExitCode.USAGE_ERROR
    );
  }
  if (RESERVED_SECRET_SCOPES.has(canonical) || isBotHistoryScope(canonical)) {
    throw new CLIError(
      "INVALID_SECRET_SCOPE",
      `Secret scope ${JSON.stringify(scope)} is reserved; omit scope for global secrets.`,
      ExitCode.USAGE_ERROR
    );
  }
  return canonical;
}
function resolveSecretPath(name, options = {}) {
  const normalizedName = name.trim();
  if (!SECRET_NAME_RE.test(normalizedName)) {
    throw new CLIError(
      "INVALID_SECRET_NAME",
      `Invalid secret name ${JSON.stringify(name)}. Secret names must match ${SECRET_NAME_RE.source}.`,
      ExitCode.USAGE_ERROR
    );
  }
  const scope = canonicalizeSecretScope(options.scope);
  const vaultKey = scope === void 0 ? `secrets/${normalizedName}` : `secrets/scoped/${scope}/${normalizedName}`;
  return {
    name: normalizedName,
    ...scope !== void 0 ? { scope } : {},
    vaultKey,
    permissionPaths: {
      vault: `vault/${vaultKey}`
    }
  };
}
function resolveSecretListPrefix(options = {}) {
  const scope = canonicalizeSecretScope(options.scope);
  return scope === void 0 ? "vault/secrets/" : `vault/secrets/scoped/${scope}/`;
}
function resolveProfilesDir() {
  const home = process.env.TC_HOME ?? process.env.HOME ?? process.env.USERPROFILE ?? homedir();
  return join(home, ".tinycloud", "profiles");
}
async function ensureSecretsNode(ctx, options, openKeyAcquisition, selectedProfile) {
  const auth = authOptions(options);
  if (auth?.privateKey) {
    return ensureAuthenticated(ctx, auth);
  }
  const profile = selectedProfile ?? await ProfileManager.getProfile(ctx.profile).catch(() => null);
  if (profile?.authMethod === "openkey" && canRequestOwnerPermissions(profile)) {
    const session = await ProfileManager.getSession(ctx.profile);
    if (!session || isStoredSessionExpired(session) || ownerSessionLacksProof(session, profile)) {
      if (!process.stdin.isTTY && !process.stderr.isTTY) {
        throw new CLIError(
          "AUTH_REQUIRED",
          `Profile "${ctx.profile}" has ${session ? "an expired or unverified" : "no"} OpenKey session; headless secret access cannot open a browser login.`,
          ExitCode.AUTH_REQUIRED,
          { hint: scopedSecretSessionHint(ctx.profile) }
        );
      }
      const { completeDeferredLocalDiscovery } = await import("./host-HZ2AGOMH.js");
      await completeDeferredLocalDiscovery(ctx);
      const reason = profile.replication?.prefixes.length ? void 0 : "Sign in so your agent can use your TinyCloud.";
      if (reason && !ctx.quiet && !shouldOutputJson()) {
        const space = options.space ? await resolveSecretSpace(options.space, ctx.profile).catch(() => void 0) : void 0;
        const excludesSecrets = !options.space || space !== void 0 && !space.endsWith(":default");
        process.stderr.write(`${reason}${excludesSecrets ? " This doesn't include your secrets." : ""}
`);
      }
      await withSpinner(
        session ? "Refreshing TinyCloud session..." : "Creating TinyCloud session...",
        () => refreshOpenKeySession(ctx.profile, ctx.host, { openKeyAcquisition, reason })
      );
    }
  }
  return ensureAuthenticated(ctx, auth);
}
function secretCommandReason(action, name) {
  switch (action) {
    case "list":
      return "See the names of your secrets.";
    case "get":
      return name ? `Read the secret ${name}.` : "Read your secrets.";
    case "put":
      return name ? `Save the secret ${name}.` : "Save secrets.";
    case "del":
      return name ? `Delete the secret ${name}.` : "Delete secrets.";
  }
}
async function runSecretOperation(params) {
  const first = await runSecretOperationAttempt(params.label, params.operation);
  if (first.ok || !shouldRequestSecretPermissions(first.error)) {
    return first;
  }
  const profile = await ProfileManager.getProfile(params.ctx.profile);
  if (!canRequestOwnerPermissions(profile)) {
    return first;
  }
  assertOwnerApprovalPossible(
    params.ctx.profile,
    profile,
    params.action,
    params.name,
    [],
    params.scopeOptions?.scope,
    params.space,
    secretEncryptionNetworkId(params.node, params.space)
  );
  const requested = secretPermissionEntries({
    action: params.action,
    name: params.name,
    options: params.scopeOptions,
    space: params.space,
    node: params.node
  });
  await withSpinner(
    "Requesting secret permissions...",
    () => ensureDelegationAuthority({
      ctx: params.ctx,
      profile,
      node: params.node,
      requested,
      expiryOption: void 0,
      reason: secretCommandReason(params.action, params.name),
      force: true,
      anchorSpace: params.space ?? SECRETS_SPACE,
      openKeyAcquisition: params.openKeyAcquisition
    })
  );
  return runSecretOperationAttempt(params.label, params.operation);
}
function assertOwnerApprovalPossible(profileName, profile, action, name, missing = [], scope, space, networkId) {
  if (profile.authMethod !== "openkey" || process.stdin.isTTY || process.stderr.isTTY) return;
  const command = `${CLI_NAME2} secrets ${action === "del" ? "delete" : action}${name ? ` ${name}` : ""}`;
  throw new CLIError(
    "PERMISSION_DENIED",
    action === "get" ? missing.length > 0 && missing.every((permission) => permission.service === "tinycloud.encryption" && Array.isArray(permission.actions) && permission.actions.length > 0 && permission.actions.every((capability) => capability === SECRET_DECRYPT_CAPABILITY)) ? `Profile "${profileName}" lacks the scoped decrypt authority (${SECRET_DECRYPT_CAPABILITY}) needed to read secret "${name}", and requesting it needs an interactive browser approval.` : `Profile "${profileName}" lacks a scoped read or decrypt grant needed to read secret "${name}", and requesting it needs an interactive browser approval.` : `Profile "${profileName}" holds no grant for \`${command}\`, and requesting one needs an interactive browser approval.`,
    ExitCode.PERMISSION_DENIED,
    {
      hint: scopedSecretGrantHint(profileName, {
        ...name === void 0 ? {} : { name },
        ...scope === void 0 ? {} : { scope },
        ...space === void 0 ? {} : { space },
        ...networkId === void 0 ? {} : { networkId },
        ...profile.ownerDid === void 0 ? {} : { ownerDid: profile.ownerDid },
        action
      })
    }
  );
}
function scopedSecretGrantHint(profileName, options = {}) {
  const action = options.action ?? "get";
  const space = options.space ?? SECRETS_SPACE;
  if (action === "list") {
    const listPrefix = resolveSecretListPrefix(options.scope ? { scope: options.scope } : {});
    return `Request a list grant with: ${CLI_NAME2} --profile ${profileName} auth request --grant --cap tinycloud.kv:${space}:${listPrefix}:list`;
  }
  const resolved = options.name ? resolveSecretPath(options.name, options.scope ? { scope: options.scope } : {}) : void 0;
  const scope = resolved ? resolved.scope : options.scope ? canonicalizeSecretScope(options.scope) : void 0;
  const folder = scope === void 0 ? "secrets/" : `secrets/scoped/${scope}/`;
  const vaultPath = resolved?.permissionPaths.vault ?? `vault/${folder}<NAME>`;
  const request = `${CLI_NAME2} --profile ${profileName} auth request --grant --cap tinycloud.kv:${space}:${vaultPath}`;
  if (action === "del") return `Request a delete grant with: ${request}:del`;
  const ownerDid = ownerOfSpace(space) ?? options.ownerDid;
  const networkId = options.networkId ?? (ownerDid ? canonicalNetworkUrn(`urn:tinycloud:encryption:${ownerDid.split("#")[0]}:default`) : void 0);
  const keyResource = secretGrantKeyResource(networkId, vaultPath, resolved ? void 0 : `${folder}<name>`);
  const decryptCap = keyResource ? ` --cap tinycloud.encryption:encryption:${keyResource}:` : "";
  if (action === "put") {
    return `Request a write grant with: ${request}:put,get${decryptCap ? `${decryptCap}key.create,decrypt` : ""}`;
  }
  const name = resolved?.name ?? "<NAME>";
  const add = isSecretManagerSpace(space) ? `If the secret may be missing, ask the owner to add it using: ${secretRequestExample(name, scope, profileName, ownerDid)}` : otherSpaceSecretHint(name, scope, space);
  if (!decryptCap) return `Use a secret with its own key; do not request network-wide decrypt.
${add}`;
  return `Request the named read and its own key with: ${request}:get${decryptCap}decrypt
${add}`;
}
function secretGrantKeyResource(networkId, vaultPath, placeholder) {
  if (networkId && !networkId.endsWith(":default")) return void 0;
  if (networkId && placeholder === void 0) return secretKeyResourceForVaultPath(networkId, vaultPath);
  const keyPath = placeholder ?? secretKeyPathForVaultPath(vaultPath);
  return keyPath === void 0 ? void 0 : `${networkId ?? "urn:tinycloud:encryption:<OWNER_DID>:default"}/${keyPath}`;
}
function scopedSecretSessionHint(profileName) {
  return `Have the owner approve a sign-in (${CLI_NAME2} --profile ${profileName} auth login --method openkey --paste --manifest <manifest.json>; pass the code on stdin, newline-terminated). For secrets, use explicit named KV reads and each secret's own decrypt key, not the manifest's secrets shorthand. ${CLI_NAME2} secrets --help shows how to ask the owner to add a missing name.`;
}
function networkGrantNotice(recipientDid, networkName, expiry) {
  const until = expiry instanceof Date && Number.isFinite(expiry.getTime()) ? `until ${expiry.toISOString().slice(0, 16).replace("T", " ")} UTC` : "for as long as this grant lasts";
  return `${safeInline(recipientDid)} can read every secret in the "${safeInline(networkName)}" network, including secrets added later, ${until}.`;
}
async function runSecretOperationAttempt(label, operation) {
  try {
    return await withSpinner(label, operation);
  } catch (error) {
    const permissionError = thrownPermissionError(error);
    if (permissionError) return permissionError;
    throw error;
  }
}
function withOperationWarnings(error, warnings) {
  if (warnings === void 0 || warnings.length === 0) return error;
  const cliError = wrapError(error);
  cliError.metadata = { ...cliError.metadata, warnings };
  return cliError;
}
async function invokeCanonicalSecretGet(params) {
  let warnings = [];
  const collect = (result) => {
    warnings = mergeWarnings(warnings, result.warnings ?? []);
    return result;
  };
  try {
    const result = await canonicalSecretGet(params, collect);
    return warnings.length === 0 ? result : { ...result, warnings };
  } catch (error) {
    throw withOperationWarnings(error, warnings);
  }
}
async function canonicalSecretGet(params, collect) {
  const auth = authOptions(params.options);
  let ownerNode;
  if (!auth?.privateKey) {
    const profile = await ProfileManager.getProfile(params.ctx.profile).catch(() => null);
    if (profile) {
      const posture = resolveProfilePosture(profile);
      const session = await ProfileManager.getSession(params.ctx.profile);
      if (posture === "delegate-session" && session && isStoredSessionExpired(session)) {
        throw sessionExpiredError(params.ctx.profile, posture);
      }
      if (profile.authMethod === "openkey" && canRequestOwnerPermissions(profile)) {
        if (!session || isStoredSessionExpired(session) || ownerSessionLacksProof(session, profile)) {
          ownerNode = await ensureSecretsNode(params.ctx, params.options, params.openKeyAcquisition, profile);
        }
      }
    }
  }
  const target = {
    profile: params.ctx.profile,
    host: params.ctx.host,
    allowOwnerProfile: true,
    ...auth ?? {}
  };
  const input = {
    name: params.name,
    ...params.scope === void 0 ? {} : { scope: params.scope },
    ...params.space === void 0 ? {} : { space: params.space }
  };
  const invoke = async () => collect(await withSpinner(
    params.label,
    () => auth?.privateKey ? invokeSecretsGetWithLocalAuthorityRetry(target, input) : invokeOperation("tinycloud.secrets.get", 1, target, input)
  ));
  let first = await invoke();
  if (first.status === "error" && first.error.code === "SESSION_NOT_FOUND" && auth?.privateKey === void 0) {
    const profile = await ProfileManager.getProfile(params.ctx.profile);
    if (profile.authMethod === "openkey" && canRequestOwnerPermissions(profile)) {
      ownerNode = await ensureSecretsNode(
        params.ctx,
        params.options,
        params.openKeyAcquisition,
        profile
      );
      first = await invoke();
    }
  }
  if (auth?.privateKey !== void 0) return first;
  let result = first;
  let approved;
  for (let approvals = 0; approvals < 2; approvals++) {
    if (result.status !== "authority_required") return result;
    const { missing } = result;
    const asked = JSON.stringify(missing);
    if (asked === approved) return result;
    approved = asked;
    if (result.context.posture !== "owner-openkey" && result.context.posture !== "local-owner-key") {
      return result;
    }
    const profile = await ProfileManager.getProfile(params.ctx.profile);
    if (!canRequestOwnerPermissions(profile)) return result;
    assertOwnerApprovalPossible(params.ctx.profile, profile, "get", params.name, missing, params.scope, params.space);
    const node = params.node ?? ownerNode ?? await ensureSecretsNode(
      params.ctx,
      params.options,
      params.openKeyAcquisition
    );
    ownerNode ??= node;
    if (approvals === 0 && profile.authMethod === "openkey" && !shouldOutputJson() && isSecretManagerSpace(params.space)) {
      const owner = ownerOfSpace(params.space) ?? result.context.ownerDid ?? profile.ownerDid;
      process.stderr.write(`If the secret is missing: ${secretRequestExample(params.name.trim(), canonicalizeSecretScope(params.scope), params.ctx.profile, owner)}
`);
    }
    await withSpinner(
      "Requesting secret permissions...",
      () => ensureDelegationAuthority({
        ctx: params.ctx,
        profile,
        node,
        requested: missing,
        expiryOption: void 0,
        reason: secretCommandReason("get", params.name),
        force: true,
        anchorSpace: params.space ?? SECRETS_SPACE,
        openKeyAcquisition: params.openKeyAcquisition
      })
    );
    result = await invoke();
  }
  return result;
}
function legacySecretReadError(name, scope, space) {
  const resolved = resolveSecretPath(name, scope ? { scope } : {});
  const scopeFlag = formatSecretScopeFlag(resolved);
  const spaceFlag = space === void 0 ? "" : ` --space ${JSON.stringify(space)}`;
  const dryRun = resolved.scope === void 0 ? " --dry-run" : "";
  const followup = dryRun ? " Remove `--dry-run` only if it selects the intended entry alone; otherwise stop." : "";
  return new CLIError(
    "SECRET_LEGACY_ENVELOPE",
    `Secret "${resolved.name}" uses the older format. Ask the owner to run \`${CLI_NAME2} secrets migrate ${resolved.name}${scopeFlag}${spaceFlag}${dryRun}\` in their own profile on their own machine.${followup}`,
    ExitCode.PERMISSION_DENIED
  );
}
function invokeCommanderSecretGetAdapter(params) {
  return invokeCanonicalSecretGet({
    ctx: {
      profile: params.profile,
      host: params.host ?? "https://node.example",
      verbose: false,
      noCache: false,
      quiet: true,
      replication: false,
      replicationDebug: false
    },
    name: params.input.name,
    ...params.input.scope === void 0 ? {} : { scope: params.input.scope },
    ...params.input.space === void 0 ? {} : { space: params.input.space },
    options: {},
    label: ""
  });
}
function throwCanonicalSecretGetError(result, name, scope, space) {
  switch (result.status) {
    case "authority_required":
      throw new CLIError(
        "PERMISSION_DENIED",
        "Permission denied while reading secret",
        ExitCode.PERMISSION_DENIED,
        {
          hint: scopedSecretGrantHint(result.context.profile, {
            name,
            ...scope === void 0 ? {} : { scope },
            ...space === void 0 ? {} : { space },
            ...result.context.ownerDid === void 0 ? {} : { ownerDid: result.context.ownerDid },
            action: "get"
          })
        }
      );
    case "setup_required": {
      if (space !== void 0 && !isSecretManagerSpace(space)) {
        throw new CLIError("NOT_FOUND", `Secret "${name}" not found.`, ExitCode.NOT_FOUND, {
          hint: otherSpaceSecretHint(name, scope, space)
        });
      }
      const { url, names, scope: setupScope, owner, action } = result.setup;
      const message = typeof result.setup.message === "string" ? result.setup.message : `Secret "${name}" is not set.`;
      throw new CLIError(
        "NOT_FOUND",
        message,
        ExitCode.NOT_FOUND,
        {
          hint: `Send the owner this add link: ${url}
To make the link: ${secretRequestExample(name, typeof setupScope === "string" ? setupScope : void 0, result.context.profile, owner)}`,
          setup: { url, names, ...setupScope === void 0 ? {} : { scope: setupScope }, owner, action }
        }
      );
    }
    case "error":
      if (result.error.code === "SECRET_LEGACY_ENVELOPE") throw legacySecretReadError(name, scope, space);
      if (result.error.code === "SESSION_NOT_FOUND" || result.error.code === "PROFILE_POSTURE_NOT_ALLOWED" && result.context.posture === "unauthenticated") {
        throw new CLIError(
          "AUTH_REQUIRED",
          "Not signed in to TinyCloud.",
          ExitCode.AUTH_REQUIRED,
          { hint: scopedSecretSessionHint(result.context.profile) }
        );
      }
      if (result.error.code === "NODE_NOT_RESPONDING" || result.error.code === "DECRYPTION_DEPENDENCY_UNAVAILABLE") {
        throw new CLIError(result.error.code, result.error.message, ExitCode.NETWORK_ERROR);
      }
      if (result.error.code === "NODE_UNREACHABLE") {
        throw new CLIError("NETWORK_ERROR", result.error.message, ExitCode.NETWORK_ERROR);
      }
      if (result.error.code === "KV_NOT_FOUND") {
        throw new CLIError("NOT_FOUND", `Secret "${name}" not found.`, ExitCode.NOT_FOUND, {
          hint: space !== void 0 && !isSecretManagerSpace(space) ? otherSpaceSecretHint(name, scope, space) : result.error.message
        });
      }
      if (result.error.code === "PERMISSION_HINT_INVALID") {
        throw new CLIError(result.error.code, result.error.message, ExitCode.PERMISSION_DENIED);
      }
      throw withSignInHint(cliErrorFromService(result.error), result.context.profile, result.context.posture);
    case "ok":
      throw new Error("Expected a failed canonical secret result.");
  }
}
function canRequestOwnerPermissions(profile) {
  const posture = resolveProfilePosture(profile);
  return posture === "owner-openkey" || posture === "local-owner-key";
}
function shouldRequestSecretPermissions(error) {
  if (error.code !== "PERMISSION_DENIED") return false;
  return /permission|session expired|autosign|capabilit/i.test(error.message);
}
function thrownPermissionError(error) {
  const record = error;
  const message = typeof record?.message === "string" ? record.message : String(error);
  const code = typeof record?.code === "string" ? record.code : "PERMISSION_DENIED";
  if (code !== "PERMISSION_DENIED" && !/permission|session expired|autosign|capabilit/i.test(message)) {
    return null;
  }
  return {
    ok: false,
    error: {
      code: "PERMISSION_DENIED",
      message
    }
  };
}
function hasPermissionAction(actions, action) {
  return actions.some(
    (entry) => entry === action || entry.endsWith(`/${action.split("/").at(-1)}`) || entry === action.split("/").at(-1)
  );
}
function delegationCoversPath(permissions, path, space = SECRETS_SPACE) {
  return permissions.some((permission) => {
    if (permission.service !== "tinycloud.kv") return false;
    if (!permissionTargetsSpace(permission, space)) return false;
    if (!hasPermissionAction(permission.actions, secretCapabilityAction("get"))) return false;
    return permission.path === path || permission.path.endsWith("/") && path.startsWith(permission.path);
  });
}
function spaceMatches(granted, requested) {
  return granted === requested;
}
function permissionTargetsSpace(permission, expectedSpace) {
  if (permission.service !== "tinycloud.kv") return false;
  if (typeof permission.space !== "string") return false;
  const space = permission.space.trim();
  if (space === "") return false;
  return spaceMatches(space, expectedSpace);
}
function delegationCoversDecrypt(permissions, networkId) {
  return permissions.some((permission) => {
    if (permission.service !== "tinycloud.encryption") return false;
    if (!hasPermissionAction(permission.actions, SECRET_DECRYPT_CAPABILITY)) return false;
    return permission.path === networkId;
  });
}
function parseDelegationExpiry(expiry) {
  const parsed = expiry instanceof Date ? expiry : typeof expiry === "number" ? new Date(expiry) : new Date(String(expiry));
  if (Number.isNaN(parsed.getTime())) {
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      "Delegation must include a valid expiry.",
      ExitCode.USAGE_ERROR
    );
  }
  return parsed;
}
function normalizePortableDelegation(value) {
  if (value === null || typeof value !== "object") {
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      "Delegation source must contain a PortableDelegation object.",
      ExitCode.USAGE_ERROR
    );
  }
  const candidate = value;
  const authorization = candidate.delegationHeader;
  if (typeof candidate.cid !== "string" || typeof candidate.spaceId !== "string" || typeof candidate.path !== "string" || !Array.isArray(candidate.actions) || typeof candidate.delegateDID !== "string" || typeof candidate.ownerAddress !== "string" || typeof candidate.chainId !== "number" || typeof authorization !== "object" || authorization === null || typeof authorization.Authorization !== "string") {
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      "Delegation source must contain a PortableDelegation object.",
      ExitCode.USAGE_ERROR
    );
  }
  return {
    ...candidate,
    actions: [...candidate.actions],
    expiry: parseDelegationExpiry(candidate.expiry),
    delegationHeader: { Authorization: authorization.Authorization }
  };
}
function normalizeDelegationCandidates(value, source) {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => normalizeDelegationCandidates(entry, source));
  }
  if (value === null || typeof value !== "object") {
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      `Delegation source "${source}" must be a delegation file or imported profile reference.`,
      ExitCode.USAGE_ERROR
    );
  }
  const candidate = value;
  if (candidate.delegation !== void 0) {
    const delegation2 = normalizePortableDelegation(candidate.delegation);
    return [{
      delegation: delegation2,
      permissions: Array.isArray(candidate.permissions) && candidate.permissions.length > 0 ? candidate.permissions : permissionsFromDelegation(delegation2)
    }];
  }
  const delegation = normalizePortableDelegation(candidate);
  return [{
    delegation,
    permissions: permissionsFromDelegation(delegation)
  }];
}
function permissionsFromDelegation(delegation) {
  if (delegation.resources?.length) {
    return delegation.resources.map((resource) => ({
      service: resource.service.startsWith("tinycloud.") ? resource.service : `tinycloud.${resource.service}`,
      space: resource.space,
      path: resource.path,
      actions: [...resource.actions]
    }));
  }
  const service = delegation.actions[0]?.includes("/") ? delegation.actions[0].slice(0, delegation.actions[0].indexOf("/")) : "tinycloud.unknown";
  return [{
    service,
    space: delegation.spaceId,
    path: delegation.path,
    actions: [...delegation.actions]
  }];
}
async function loadDelegationCandidates(source) {
  try {
    const raw = JSON.parse(await readFile(source, "utf8"));
    return normalizeDelegationCandidates(raw, source);
  } catch (error) {
    if (error?.code !== "ENOENT") {
      if (error instanceof SyntaxError) {
        throw new CLIError(
          "INVALID_DELEGATION_SOURCE",
          `Delegation source "${source}" must be valid JSON.`,
          ExitCode.USAGE_ERROR
        );
      }
      throw new CLIError(
        "INVALID_DELEGATION_SOURCE",
        `Delegation source "${source}" could not be read.`,
        ExitCode.USAGE_ERROR
      );
    }
  }
  try {
    const importedPath = join(resolveProfilesDir(), source, "additional-delegations.json");
    const raw = JSON.parse(await readFile(importedPath, "utf8"));
    return normalizeDelegationCandidates(raw, source);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return [];
    }
    if (error instanceof SyntaxError) {
      throw new CLIError(
        "INVALID_DELEGATION_SOURCE",
        `Delegation source "${source}" must be valid JSON.`,
        ExitCode.USAGE_ERROR
      );
    }
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      `Delegation source "${source}" could not be read.`,
      ExitCode.USAGE_ERROR
    );
  }
}
function selectDelegationCandidate(candidates, source, secretPath, space = SECRETS_SPACE) {
  const liveCandidates = candidates.filter((candidate) => candidate.delegation.expiry.getTime() > Date.now());
  if (liveCandidates.length === 0) {
    throw new CLIError(
      "DELEGATION_EXPIRED",
      `Delegation source "${source}" has no live delegations.`,
      ExitCode.PERMISSION_DENIED
    );
  }
  const secretsSpaceCandidates = liveCandidates.filter(
    (candidate) => candidate.permissions.some((permission) => permissionTargetsSpace(permission, space))
  );
  if (secretsSpaceCandidates.length === 0) {
    throw new CLIError(
      "PERMISSION_DENIED",
      `Delegation source "${source}" does not target secrets space "${space}".`,
      ExitCode.PERMISSION_DENIED
    );
  }
  const exact = secretsSpaceCandidates.find(
    (candidate) => delegationCoversPath(candidate.permissions, secretPath, space)
  );
  if (exact) {
    return exact;
  }
  throw new CLIError(
    "PERMISSION_DENIED",
    `Delegation source "${source}" does not cover secret "${secretPath}".`,
    ExitCode.PERMISSION_DENIED
  );
}
async function resolveDelegatedSecretSource(source, secretPath, space = SECRETS_SPACE) {
  const candidates = await loadDelegationCandidates(source);
  if (candidates.length === 0) {
    throw new CLIError(
      "DELEGATION_NOT_FOUND",
      `Delegation source "${source}" did not resolve to any imported delegations.`,
      ExitCode.PERMISSION_DENIED
    );
  }
  const selected = selectDelegationCandidate(candidates, source, secretPath, space);
  return { ...selected, source };
}
function mapEncryptionResultError(error) {
  const code = error.code || "DECRYPTION_FAILED";
  const exitCode = code === "PERMISSION_DENIED" ? ExitCode.PERMISSION_DENIED : code === "NOT_FOUND" ? ExitCode.NOT_FOUND : code === "NETWORK_ERROR" || code === "TRANSPORT_ERROR" ? ExitCode.NETWORK_ERROR : ExitCode.ERROR;
  return new CLIError(code, error.message, exitCode);
}
function parseDecryptedSecretPayload(data, secretPath) {
  const text = new TextDecoder().decode(data);
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CLIError(
      "INVALID_SECRET_PAYLOAD",
      `Delegated secret "${secretPath}" did not decrypt to valid JSON.`,
      ExitCode.ERROR
    );
  }
  if (parsed === null || typeof parsed !== "object" || typeof parsed.value !== "string") {
    throw new CLIError(
      "INVALID_SECRET_PAYLOAD",
      `Delegated secret "${secretPath}" did not decrypt to { value: string }.`,
      ExitCode.ERROR
    );
  }
  return parsed.value;
}
async function readDelegatedSecretValue(params) {
  if (!delegationCoversPath(params.permissions, params.secretPath, params.space ?? SECRETS_SPACE)) {
    throw new CLIError(
      "PERMISSION_DENIED",
      `Delegation "${params.delegationCid}" does not cover secret "${params.secretPath}".`,
      ExitCode.PERMISSION_DENIED
    );
  }
  const access = await params.node.useDelegation(params.delegation);
  if (typeof access?.kv?.get !== "function") {
    throw new CLIError(
      "DELEGATION_INVALID",
      `Delegation "${params.delegationCid}" did not resolve delegated KV access.`,
      ExitCode.ERROR
    );
  }
  const envelopeResult = await access.kv.get(params.secretPath, {
    raw: true,
    prefix: ""
  });
  if (!envelopeResult.ok) {
    if (envelopeResult.error.code === "KV_NOT_FOUND" && envelopeResult.error.meta?.status === void 0) {
      if (params.space !== void 0 && !isSecretManagerSpace(params.space)) {
        throw new CLIError("NOT_FOUND", `Secret "${params.name}" not found`, ExitCode.NOT_FOUND, {
          hint: otherSpaceSecretHint(params.name, params.scope, params.space)
        });
      }
      const recovery = missingSecretRecovery({
        owner: ownerOfSpace(params.space?.startsWith("tinycloud:") ? params.space : params.delegation.spaceId),
        local: params.local,
        names: [params.name],
        ...params.scope === void 0 ? {} : { scope: params.scope }
      });
      throw new CLIError(
        "NOT_FOUND",
        `Secret "${params.name}" not found`,
        ExitCode.NOT_FOUND,
        recovery.kind === "add_secret" ? { hint: `Send the owner this add link: ${recovery.setup.url}
To make the link: ${secretRequestExample(params.name, params.scope, params.profile, recovery.setup.owner)}`, setup: recovery.setup } : { hint: recovery.hint }
      );
    }
    const classified = cliErrorFromService(envelopeResult.error);
    if (envelopeResult.error.code === "AUTH_UNAUTHORIZED" || classified.code === "PERMISSION_DENIED" || classified.code === "AUTH_REQUIRED") {
      throw new CLIError(
        "PERMISSION_DENIED",
        `Delegation "${params.delegationCid}" does not cover secret "${params.secretPath}".`,
        ExitCode.PERMISSION_DENIED,
        classified.metadata
      );
    }
    throw new CLIError(
      envelopeResult.error.code,
      envelopeResult.error.message,
      ExitCode.ERROR
    );
  }
  const rawEnvelope = envelopeResult.data.data;
  if (typeof rawEnvelope !== "string") {
    throw new CLIError(
      "INVALID_ENVELOPE",
      `Secret "${params.secretPath}" did not contain an encrypted envelope.`,
      ExitCode.ERROR
    );
  }
  let envelope;
  try {
    envelope = JSON.parse(rawEnvelope);
  } catch {
    throw new CLIError(
      "INVALID_ENVELOPE",
      `Secret "${params.secretPath}" did not contain an encrypted envelope.`,
      ExitCode.ERROR
    );
  }
  const networkId = envelope.networkId;
  if (typeof networkId !== "string") {
    throw new CLIError(
      "INVALID_ENVELOPE",
      `Secret "${params.secretPath}" did not contain an encrypted envelope.`,
      ExitCode.ERROR
    );
  }
  if (!delegationCoversDecrypt(params.permissions, networkId)) {
    throw new CLIError(
      "PERMISSION_DENIED",
      `Delegation "${params.delegationCid}" does not include ${SECRET_DECRYPT_CAPABILITY} for ${networkId}.`,
      ExitCode.PERMISSION_DENIED
    );
  }
  const decrypted = await params.node.encryption.decryptEnvelope(
    envelope,
    { proofs: [params.delegationCid] }
  );
  if (!decrypted.ok) {
    throw mapEncryptionResultError(decrypted.error);
  }
  return parseDecryptedSecretPayload(decrypted.data, params.secretPath);
}
function isStoredSessionExpired(session) {
  const record = session;
  const direct = parseDate(record.expiresAt ?? record.expiry ?? record.expirationTime);
  const signedOrSiweExpiry = direct ? direct.toISOString() : sessionExpiresAt(record);
  if (signedOrSiweExpiry === null || Date.parse(signedOrSiweExpiry) > Date.now()) return false;
  return liveStoredLease(record) === void 0;
}
function parseDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    const date2 = new Date(value < 1e10 ? value * 1e3 : value);
    return Number.isNaN(date2.getTime()) ? null : date2;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
function secretKvAbility(action) {
  return SECRET_KV_ABILITIES[action];
}
function secretEncryptionNetworkId(node, space) {
  if (!node) return void 0;
  if ("getEncryptionNetworkIdForSpace" in node && typeof node.getEncryptionNetworkIdForSpace === "function") {
    return node.getEncryptionNetworkIdForSpace(space ?? SECRETS_SPACE);
  }
  if ("getDefaultEncryptionNetworkId" in node && typeof node.getDefaultEncryptionNetworkId === "function") {
    return node.getDefaultEncryptionNetworkId();
  }
  return void 0;
}
function secretPermissionEntries(params) {
  const path = params.action === "list" ? resolveSecretListPrefix(params.options) : resolveSecretPath(params.name ?? "", params.options).permissionPaths.vault;
  const put = params.action === "put";
  const permissions = [{
    service: "tinycloud.kv",
    space: params.space ?? SECRETS_SPACE,
    path,
    actions: put ? [secretKvAbility("put"), secretKvAbility("get")] : [secretKvAbility(params.action)],
    skipPrefix: true
  }];
  if (params.action !== "get" && !put) return permissions;
  const networkId = secretEncryptionNetworkId(params.node, params.space) ?? params.node.getDefaultEncryptionNetworkId();
  const key = networkId.endsWith(":default") ? secretKeyResourceForVaultPath(networkId, path) : void 0;
  if (params.action === "get") {
    permissions.push({
      service: "tinycloud.encryption",
      path: key ?? networkId,
      actions: [SECRET_DECRYPT_CAPABILITY],
      skipPrefix: true
    });
    return permissions;
  }
  if (key !== void 0) {
    permissions.push({
      service: "tinycloud.encryption",
      path: key,
      actions: [SECRET_KEY_CREATE_CAPABILITY, SECRET_DECRYPT_CAPABILITY],
      skipPrefix: true
    });
  }
  return permissions;
}
var SECRET_KEY_CREATE_CAPABILITY = "tinycloud.encryption/key.create";
function secretMigrateNetworkId(node, space) {
  const networkId = node.getEncryptionNetworkIdForSpace(space ?? SECRETS_SPACE);
  if (!networkId.endsWith(":default")) {
    throw new CLIError(
      "USAGE_ERROR",
      "Only secrets on the default encryption network can have their own key, so there's nothing to migrate here.",
      ExitCode.USAGE_ERROR
    );
  }
  return networkId;
}
function secretMigratePermissions(space, networkId, dryRun) {
  const kv = {
    service: "tinycloud.kv",
    space: space ?? SECRETS_SPACE,
    path: resolveSecretListPrefix(),
    actions: [secretKvAbility("list"), secretKvAbility("get"), ...dryRun ? [] : [secretKvAbility("put")]],
    skipPrefix: true
  };
  return dryRun ? [kv] : [kv, { service: "tinycloud.encryption", path: networkId, actions: [SECRET_DECRYPT_CAPABILITY], skipPrefix: true }];
}
function secretMigrateKeyPermissions(networkId, keyPaths) {
  return keyPaths.map((keyPath) => ({
    service: "tinycloud.encryption",
    path: secretKeyResource(networkId, keyPath),
    actions: [SECRET_DECRYPT_CAPABILITY, SECRET_KEY_CREATE_CAPABILITY],
    skipPrefix: true
  }));
}
var SECRET_MIGRATE_APPROVAL_EXPIRY_MS = 60 * 60 * 1e3;
function secretMigrateApprovalPermissions(space, networkId, batches) {
  return batches.map((batch, index) => [
    ...index === 0 ? secretMigratePermissions(space, networkId, false) : [],
    ...secretMigrateKeyPermissions(networkId, batch)
  ]);
}
function secretMigrateApprovalReason(index, count) {
  const numbered = count === 1 ? "" : ` (approval ${index} of ${count})`;
  return index === 1 ? `Create a key for each of your older-format secrets and encrypt the secret with it${numbered}. This needs access to all your encrypted data, because only that access can read the older format.` : `Create a key for each secret being moved and encrypt the secret with it${numbered}. This reaches only those secrets, not the rest of your encrypted data.`;
}
function heldApprovalExpiry(node, requests) {
  let earliest;
  for (const permissions of requests) {
    const expiries = node.getRuntimePermissionDelegations(permissions).map((delegation) => delegation.expiry.getTime());
    if (expiries.length === 0) return void 0;
    const expiry = new Date(Math.min(...expiries));
    if (earliest === void 0 || expiry < earliest) earliest = expiry;
  }
  return earliest;
}
function secretMigrateApprovalDeclined(error, index, count, heldUntil) {
  if (!(error instanceof CLIError) || error.exitCode === ExitCode.NETWORK_ERROR) return error;
  if (index > 1 && heldUntil === void 0) return error;
  const until = heldUntil?.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const held = index === 1 ? "" : index === 2 ? ` Approval 1 stays valid until ${until}.` : ` Approvals 1 to ${index - 1} stay valid until ${until}.`;
  return Object.assign(
    new CLIError(error.code, `Approval ${index} of ${count} was declined, so no secret was moved.${held} To move the secrets, run \`${CLI_NAME2} secrets migrate\`.`, error.exitCode, error.metadata),
    { cause: error }
  );
}
async function secretMigrateActivationOrigin(node, networkId, keyPaths, host) {
  if (keyPaths.length === 0) return void 0;
  try {
    return await node.resolveRegisteredDelegationHost(secretMigrateKeyPermissions(networkId, keyPaths.slice(0, 1)), host) ?? host;
  } catch {
    return void 0;
  }
}
function formatSecretScopeFlag(options) {
  return options?.scope ? ` --scope ${JSON.stringify(options.scope)}` : "";
}
function isSecretManagerSpace(space) {
  return space === void 0 || space === SECRETS_SPACE || nodeSdk.parseSpaceUri(space)?.name === SECRETS_SPACE;
}
function otherSpaceSecretHint(name, scope, space) {
  const scopeHint = scope === void 0 ? "" : ` with scope ${JSON.stringify(scope)}`;
  return `Secret Manager's add link only targets the owner's default secrets space. Ask the owner to store ${name} in ${space}${scopeHint}.`;
}
function secretRequestExample(name, scope, profile, ownerDid) {
  const profileFlag = profile && profile !== "default" ? ` --profile '${profile.replaceAll("'", "'\\''")}'` : "";
  const owner = ownerDid?.split("#")[0];
  const ownerFlag = owner && /^did:pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40}$/.test(owner) ? ` --owner '${owner}'` : ` --owner "$OWNER"
Set OWNER to the owner's did:pkh:\u2026`;
  return `${CLI_NAME2}${profileFlag} secrets request ${name}${formatSecretScopeFlag({ scope })}${ownerFlag}`;
}
function outputSecretDoctor(result) {
  if (shouldOutputJson()) {
    outputJson(result);
    return;
  }
  process.stderr.write(formatSection("Secrets") + "\n");
  for (const check of result.checks) {
    process.stdout.write(formatCheck(check.ok, check.name, check.detail) + "\n");
    if (check.hint) {
      process.stdout.write(`  ${theme.hint(check.hint)}
`);
    }
  }
  process.stdout.write("\n");
  if (result.healthy) {
    process.stdout.write(theme.success("Secrets checks passed.") + "\n");
  } else {
    const failed = result.checks.filter((check) => check.ok === false).length;
    process.stdout.write(theme.warn(`${failed} secrets check${failed > 1 ? "s" : ""} need attention.`) + "\n");
  }
}
async function resolveSecretReadTarget(ctx, name, options) {
  const scopeOptions = resolveSecretScope(options);
  const legacySpaceUri = await resolveSecretSpace(options.space, ctx.profile);
  const resolved = resolveSecretPath(name, scopeOptions);
  return { name, scopeOptions, scope: resolved.scope, legacySpaceUri, secretPath: resolved.permissionPaths.vault };
}
async function readSecret(params) {
  const { ctx, target, options } = params;
  const { name } = target;
  if (options.delegation) {
    const delegated = await resolveDelegatedSecretSource(
      options.delegation,
      target.secretPath,
      target.legacySpaceUri ?? SECRETS_SPACE
    );
    const effectiveHost = params.host ?? delegated.delegation.host ?? ctx.host;
    const delegatedCtx = { ...ctx, host: effectiveHost };
    const local = effectiveLocal(await ProfileManager.getProfile(ctx.profile).catch(() => null), options);
    const node = await ensureSecretsNode(delegatedCtx, options);
    const value = await withSpinner(
      `Getting secret ${name}...`,
      () => readDelegatedSecretValue({
        node,
        delegation: delegated.delegation,
        delegationCid: delegated.delegation.cid,
        permissions: delegated.permissions,
        secretPath: target.secretPath,
        space: target.legacySpaceUri ?? SECRETS_SPACE,
        name,
        ...target.scope === void 0 ? {} : { scope: target.scope },
        local,
        profile: ctx.profile
      })
    );
    return { value };
  }
  const privateKey = authOptions(options)?.privateKey;
  const spaceUri = privateKey !== void 0 && options.space !== void 0 && !options.space.startsWith("tinycloud:") ? options.space : target.legacySpaceUri;
  const result = await invokeCanonicalSecretGet({
    ctx,
    name,
    ...target.scopeOptions?.scope === void 0 ? {} : { scope: target.scopeOptions.scope },
    ...spaceUri === void 0 ? {} : { space: spaceUri },
    options,
    label: `Getting secret ${name}...`,
    openKeyAcquisition: params.openKeyAcquisition
  });
  if (result.status !== "ok") {
    try {
      throwCanonicalSecretGetError(result, name, target.scope, spaceUri);
    } catch (error) {
      throw withOperationWarnings(error, result.warnings);
    }
  }
  return { value: result.output.value, warnings: result.warnings };
}
var ENV_VAR_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
function argvAfterSeparator(cmd) {
  let root = cmd;
  while (root.parent) root = root.parent;
  const raw = "rawArgs" in root ? root.rawArgs : void 0;
  if (!Array.isArray(raw)) return void 0;
  const args = raw.map(String);
  const withValue = (flag) => root.options.some((option) => option.required && (option.long === flag || option.short === flag));
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") return args.slice(index + 1);
    if (arg.startsWith("--")) {
      if (withValue(arg)) index += 1;
      continue;
    }
    if (arg.length < 2 || !arg.startsWith("-")) continue;
    for (let char = 1; char < arg.length; char += 1) {
      const option = root.options.find((candidate) => candidate.short === `-${arg[char]}`);
      if (option === void 0) break;
      if (option.required) {
        if (char === arg.length - 1) index += 1;
        break;
      }
    }
  }
  return void 0;
}
function secretRunPlan(cmd, operands, maps) {
  const usage = `${CLI_NAME2} secrets run NAME... [--map NAME=ENV_VAR] -- <command> [args...]`;
  const after = argvAfterSeparator(cmd);
  if (after === void 0 || after.length > operands.length) {
    throw new CLIError("USAGE_ERROR", `Put the command after \`--\`: ${usage}`, ExitCode.USAGE_ERROR);
  }
  const [program, ...args] = after;
  if (program === void 0) {
    throw new CLIError("USAGE_ERROR", `Add the command to run after \`--\`: ${usage}`, ExitCode.USAGE_ERROR);
  }
  const exports = [];
  for (const name of operands.slice(0, operands.length - after.length)) {
    if (!ENV_VAR_RE.test(name)) {
      throw new CLIError(
        "USAGE_ERROR",
        `${JSON.stringify(name)} can't be used as an environment variable name. Use \`--map ${name}=ENV_VAR\` to choose one.`,
        ExitCode.USAGE_ERROR
      );
    }
    exports.push({ name, variable: name });
  }
  for (const map of maps) {
    const equals = map.indexOf("=");
    const variable = map.slice(equals + 1);
    if (equals <= 0 || !ENV_VAR_RE.test(variable)) {
      throw new CLIError(
        "USAGE_ERROR",
        `Invalid \`--map ${JSON.stringify(map)}\`: use NAME=ENV_VAR, where ENV_VAR starts with a letter or _ and uses only letters, digits and _.`,
        ExitCode.USAGE_ERROR
      );
    }
    exports.push({ name: map.slice(0, equals), variable });
  }
  if (exports.length === 0) {
    throw new CLIError("USAGE_ERROR", `Name at least one secret: ${usage}`, ExitCode.USAGE_ERROR);
  }
  const variables = /* @__PURE__ */ new Set();
  for (const { variable } of exports) {
    if (variables.has(variable)) {
      throw new CLIError("USAGE_ERROR", `Two secrets are mapped to ${variable}. Give each its own variable.`, ExitCode.USAGE_ERROR);
    }
    variables.add(variable);
  }
  return { command: [program, ...args], exports };
}
var RERAISED_SIGNALS = {
  SIGINT: true,
  SIGTERM: true,
  SIGHUP: true,
  SIGKILL: true,
  SIGALRM: true,
  SIGUSR2: true
};
var TC_CREDENTIAL_VARIABLES = ["TC_PRIVATE_KEY"];
function exitAsCommand(outcome, program) {
  if (outcome.kind === "exited") return process.exit(outcome.code);
  if (outcome.kind === "signaled") {
    if (RERAISED_SIGNALS[outcome.signal]) process.kill(process.pid, outcome.signal);
    return process.exit(128 + (osConstants.signals[outcome.signal] ?? 0));
  }
  const reason = outcome.errno === "ENOENT" ? "command not found" : outcome.errno === "EACCES" ? "permission denied" : `cannot run (${outcome.errno ?? "unknown error"})`;
  process.stderr.write(`${CLI_NAME2} secrets run: ${safeInline(program)}: ${reason}
`);
  return process.exit(outcome.errno === "ENOENT" ? 127 : 126);
}
async function runSecretsNetworkShow(nameOrNetworkId, options, cmd) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const node = await ensureAuthenticated(ctx, authOptions(options));
    const requested = nameOrNetworkId ?? "default";
    const networkId = requested.startsWith("urn:tinycloud:encryption:") ? requested : node.getDefaultEncryptionNetworkId(requested);
    const descriptor = await withSpinner(
      "Fetching encryption network...",
      () => node.getEncryptionNetwork(requested)
    );
    outputJson({
      networkId,
      exists: descriptor !== null,
      ...descriptor ? { descriptor } : {}
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsNetworkInit(name, options, cmd) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const node = await ensureAuthenticated(ctx, authOptions(options));
    const descriptor = await withSpinner(
      "Ensuring encryption network...",
      () => node.ensureEncryptionNetwork(name ?? "default")
    );
    outputJson({
      networkId: descriptor.networkId,
      state: descriptor.state,
      descriptor
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsDoctor(name, options, cmd, openKeyAcquisition) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const node = await ensureSecretsNode(ctx, options, openKeyAcquisition);
    const networkName = options.network ?? "default";
    const networkId = networkName.startsWith("urn:tinycloud:encryption:") ? networkName : node.getDefaultEncryptionNetworkId(networkName);
    const descriptor = await withSpinner(
      "Checking secrets encryption network...",
      () => node.getEncryptionNetwork(networkName)
    );
    const checks = [
      descriptor ? {
        name: "Encryption network",
        ok: descriptor.state === "active" ? true : "warn",
        detail: `${networkName} (${descriptor.state})`
      } : {
        name: "Encryption network",
        ok: false,
        detail: `${networkName} not found`,
        hint: `${CLI_NAME2} secrets network init ${networkName}`
      }
    ];
    let secret;
    if (name) {
      const scopeOptions = resolveSecretScope(options);
      const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
      const secrets = secretsServiceForSpace(node, spaceUri);
      const resolved = resolveSecretPath(name, scopeOptions);
      const result = await runSecretOperation({
        ctx,
        openKeyAcquisition,
        node,
        action: "get",
        name,
        scopeOptions,
        space: spaceUri,
        label: `Checking secret ${name}...`,
        // The user ran doctor on this secret: a missing read grant is asked for, as for `secrets get` (TC-3801).
        operation: () => secrets.get(name, { ...scopeOptions, source: "network", requestPermission: true })
      });
      if (result.ok) {
        secret = {
          name: resolved.name,
          path: resolved.permissionPaths.vault,
          ...resolved.scope ? { scope: resolved.scope } : {},
          exists: true,
          readable: true
        };
        checks.push({
          name: "Secret access",
          ok: true,
          detail: `${resolved.permissionPaths.vault} readable`
        });
      } else {
        const notFound = result.error.code === "NOT_FOUND" || result.error.code === "KEY_NOT_FOUND" || result.error.code === "KV_NOT_FOUND";
        const profile = notFound ? await ProfileManager.getProfile(ctx.profile).catch(() => null) : null;
        const local = notFound && effectiveLocal(profile, options);
        secret = {
          name: resolved.name,
          path: resolved.permissionPaths.vault,
          ...resolved.scope ? { scope: resolved.scope } : {},
          exists: notFound ? false : null,
          readable: false
        };
        checks.push({
          name: "Secret access",
          ok: false,
          detail: notFound ? `${resolved.permissionPaths.vault} not found` : `${result.error.message} (existence unknown)`,
          hint: notFound ? spaceUri !== void 0 && !isSecretManagerSpace(spaceUri) ? otherSpaceSecretHint(resolved.name, resolved.scope, spaceUri) : local ? `${CLI_NAME2} secrets put ${resolved.name}${formatSecretScopeFlag(scopeOptions)} --stdin` : secretRequestExample(resolved.name, resolved.scope, ctx.profile, ownerOfSpace(spaceUri) ?? profile?.ownerDid) : shouldRequestSecretPermissions(result.error) ? scopedSecretGrantHint(ctx.profile, {
            name: resolved.name,
            ...resolved.scope === void 0 ? {} : { scope: resolved.scope },
            ...spaceUri === void 0 ? {} : { space: spaceUri },
            networkId: secretEncryptionNetworkId(node, spaceUri)
          }) : void 0
        });
      }
    } else {
      checks.push({
        name: "Secret access",
        ok: "warn",
        detail: "skipped; pass a secret name to verify read access"
      });
    }
    outputSecretDoctor({
      healthy: checks.every((check) => check.ok !== false),
      network: {
        name: networkName,
        networkId,
        exists: descriptor !== null,
        ...descriptor?.state ? { state: descriptor.state } : {}
      },
      ...secret ? { secret } : {},
      checks
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsList(options, cmd, openKeyAcquisition) {
  try {
    refuseReservedSecretScope(options);
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const node = await ensureSecretsNode(ctx, options, openKeyAcquisition);
    const scopeOptions = resolveSecretScope(options);
    const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
    const secrets = secretsServiceForSpace(node, spaceUri);
    const result = await runSecretOperation({
      ctx,
      openKeyAcquisition,
      node,
      action: "list",
      scopeOptions,
      space: spaceUri,
      label: "Listing secrets...",
      operation: () => secrets.list({ ...scopeOptions, source: "network" })
    });
    if (!result.ok) {
      throw cliErrorFromService(result.error);
    }
    const secretNames = Array.isArray(result.data) ? result.data : [];
    const scopeTooLong = isOverlongStoredScope(scopeOptions?.scope);
    const unreadable = secretNames.flatMap((name) => {
      const note = unreadableSecretNote({ nameTooLong: name.length > MAX_SECRET_NAME_LENGTH, scopeTooLong });
      return note === void 0 ? [] : [{ name, note }];
    });
    outputJson({
      secrets: secretNames,
      count: secretNames.length,
      ...unreadable.length > 0 ? { unreadable } : {},
      ...options.scope ? { scope: options.scope } : {},
      ...spaceUri ? { space: spaceUri } : {}
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsGet(name, options, cmd, openKeyAcquisition) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const target = await resolveSecretReadTarget(ctx, name, options);
    if (options.output) await validatePrivateOutput(options.output, "Secret output");
    const secret = await readSecret({ ctx, host: globalOpts.host, target, options, openKeyAcquisition });
    const value = secret.value;
    if (options.delegation) {
      if (options.output) {
        await writePrivateOutput(options.output, value, "Secret output");
        outputJson({ name, written: options.output });
        return;
      }
      if (options.raw) {
        process.stdout.write(value);
        return;
      }
      outputJson({ name, value });
      return;
    }
    try {
      if (options.output) {
        await writePrivateOutput(options.output, value, "Secret output");
        outputJson({ name, written: options.output });
      } else if (options.raw || options.valueOnly) {
        process.stdout.write(value);
      } else {
        outputJson({ name, value });
      }
    } catch (error) {
      throw withOperationWarnings(error, secret.warnings);
    }
    outputWarnings(operationWarnings(secret.warnings));
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsRun(operands, options, cmd, openKeyAcquisition) {
  try {
    const plan = secretRunPlan(cmd, operands, options.map ?? []);
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const targets = [];
    for (const name of new Set(plan.exports.map((entry) => entry.name))) {
      targets.push(await resolveSecretReadTarget(ctx, name, options));
    }
    const values = /* @__PURE__ */ new Map();
    let warnings = [];
    for (const target of targets) {
      const secret = await readSecret({ ctx, host: globalOpts.host, target, options, openKeyAcquisition });
      if (secret.value.includes("\0")) {
        throw new CLIError(
          "SECRET_NOT_EXPORTABLE",
          `Secret "${target.name}" contains a NUL character, so it can't be put in an environment variable. The command wasn't started.`,
          ExitCode.ERROR
        );
      }
      values.set(target.name, secret.value);
      warnings = mergeWarnings(warnings, secret.warnings ?? []);
    }
    outputWarnings(operationWarnings(warnings));
    await closeReplication();
    const env = { ...process.env };
    for (const variable of TC_CREDENTIAL_VARIABLES) delete env[variable];
    for (const entry of plan.exports) env[entry.variable] = values.get(entry.name);
    values.clear();
    exitAsCommand(await runCommand(plan.command, env), plan.command[0]);
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsPut(name, value, options, cmd, openKeyAcquisition) {
  try {
    const secretType = parseSecretTypeOption(options.type);
    const tooLong = SECRET_NAME_RE.test(name.trim()) ? secretNameTooLongRefusal(name) : void 0;
    if (tooLong) throw new CLIError("INVALID_SECRET_NAME", tooLong.error.message, ExitCode.USAGE_ERROR);
    refuseReservedSecretScope(options);
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const node = await ensureSecretsNode(ctx, options, openKeyAcquisition);
    const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
    const secrets = secretsServiceForSpace(node, spaceUri);
    let secretValue;
    const sources = [value !== void 0, !!options.file, !!options.stdin].filter(Boolean);
    if (sources.length === 0) {
      throw new CLIError("USAGE_ERROR", "Must provide a value, --file, or --stdin", ExitCode.USAGE_ERROR);
    }
    if (sources.length > 1) {
      throw new CLIError("USAGE_ERROR", "Provide only one of: value argument, --file, or --stdin", ExitCode.USAGE_ERROR);
    }
    if (options.file) {
      secretValue = await readFile(options.file, "utf-8");
    } else if (options.stdin) {
      secretValue = (await readStdin()).toString("utf-8");
    } else {
      secretValue = value;
    }
    const scopeOptions = resolveSecretScope(options);
    assertSecretValueMatchesType(secretType, secretValue);
    const putOptions = { ...scopeOptions, ...secretType === void 0 ? {} : { type: secretType }, namedKey: true };
    const result = await runSecretOperation({
      ctx,
      openKeyAcquisition,
      node,
      action: "put",
      name,
      scopeOptions,
      space: spaceUri,
      label: `Storing secret ${name}...`,
      operation: () => secrets.put(name, secretValue, putOptions)
    });
    if (!result.ok) {
      throw cliErrorFromService(result.error);
    }
    outputJson({ name, written: true, ...secretType === void 0 ? {} : { type: secretType } });
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsDelete(name, options, cmd, openKeyAcquisition) {
  try {
    refuseReservedSecretScope(options);
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const node = await ensureSecretsNode(ctx, options, openKeyAcquisition);
    const scopeOptions = resolveSecretScope(options);
    const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
    const secrets = secretsServiceForSpace(node, spaceUri);
    const result = await runSecretOperation({
      ctx,
      openKeyAcquisition,
      node,
      action: "del",
      name,
      scopeOptions,
      space: spaceUri,
      label: `Deleting secret ${name}...`,
      operation: () => secrets.delete(name, scopeOptions)
    });
    if (!result.ok) {
      throw cliErrorFromService(result.error);
    }
    outputJson({ name, deleted: true });
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsNetworkGrant(recipientDid, name, options, cmd) {
  try {
    const expiryMs = nodeSdk.secretKeyGrantExpiryMs(options.expiry);
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const profile = await ProfileManager.getProfile(ctx.profile).catch(() => null);
    if (profile?.authMethod === "openkey" && !effectiveLocal(profile, options)) {
      throw new CLIError("AUTH_REQUIRED", NETWORK_GRANT_NEEDS_WALLET_KEY, ExitCode.AUTH_REQUIRED);
    }
    const node = await ensureAuthenticated(ctx, authOptions(options));
    const networkName = name ?? "default";
    const descriptor = await withSpinner(
      "Ensuring encryption network...",
      () => node.ensureEncryptionNetwork(networkName)
    );
    const permission = {
      service: "tinycloud.encryption",
      path: descriptor.networkId,
      actions: ["decrypt"]
    };
    const result = await withSpinner(
      `Granting ${safeInline(recipientDid)} access to read secrets...`,
      () => node.delegateTo(recipientDid, [permission], { expiry: expiryMs, forceWalletSign: true })
    );
    process.stderr.write(networkGrantNotice(recipientDid, networkName, result.delegation.expiry) + "\n");
    outputJson({
      networkId: descriptor.networkId,
      recipientDid,
      cid: result.delegation.cid,
      prompted: result.prompted,
      path: result.delegation.path,
      actions: result.delegation.actions,
      scope: "whole-network",
      ...result.delegation.expiry === void 0 ? {} : { expiresAt: result.delegation.expiry.toISOString() }
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsMigrate(names, options, cmd) {
  try {
    refuseReservedSecretScope(options);
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const node = await ensureSecretsNode(ctx, options);
    const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
    const networkId = secretMigrateNetworkId(node, spaceUri);
    const dryRun = options.dryRun === true;
    let authorizeKeys;
    let previewKeys;
    let keyApprovals;
    if (!authOptions(options)?.privateKey) {
      const profile = await ProfileManager.getProfile(ctx.profile);
      if (!canRequestOwnerPermissions(profile)) {
        throw new CLIError(
          "PERMISSION_DENIED",
          `Only the owner can migrate secrets, and profile "${ctx.profile}" isn't an owner profile. Run this from your owner profile.`,
          ExitCode.PERMISSION_DENIED
        );
      }
      const approve = (requested, reason, expiryOption) => withSpinner("Requesting secret permissions...", () => ensureDelegationAuthority({
        ctx,
        profile,
        node,
        requested,
        expiryOption,
        reason,
        anchorSpace: spaceUri ?? SECRETS_SPACE
      }));
      await approve(secretMigratePermissions(spaceUri, networkId, true), secretCommandReason("list"));
      const plan = async (keyPaths) => {
        const planned = await planKeyApprovals(
          keyPaths,
          (keyPath) => secretKeyResource(networkId, keyPath),
          await secretMigrateActivationOrigin(node, networkId, keyPaths, ctx.host),
          void 0,
          MOVE_APPROVAL_LEAD_BYTES
        );
        keyApprovals = { requests: planned.batches.length, budgetBytes: planned.budgetBytes, budgetSource: planned.budgetSource };
        process.stderr.write(keyApprovalsLine(keyApprovals) + "\n");
        return planned.batches;
      };
      previewKeys = async (keyPaths) => {
        await plan(keyPaths);
      };
      authorizeKeys = async (keyPaths) => {
        const requests = secretMigrateApprovalPermissions(spaceUri, networkId, await plan(keyPaths));
        for (const [index, requested] of requests.entries()) {
          try {
            await approve(requested, secretMigrateApprovalReason(index + 1, requests.length), SECRET_MIGRATE_APPROVAL_EXPIRY_MS);
          } catch (error) {
            if (requests.length === 1) throw error;
            throw secretMigrateApprovalDeclined(error, index + 1, requests.length, heldApprovalExpiry(node, requests.slice(0, index)));
          }
        }
      };
    }
    const result = await migrateSecrets(secretsServiceForSpace(node, spaceUri), {
      ...names.length > 0 ? { names } : {},
      ...options.scope ? { scope: options.scope } : {},
      dryRun,
      ...authorizeKeys === void 0 ? {} : { authorizeKeys },
      ...previewKeys === void 0 ? {} : { previewKeys }
    });
    if (!result.ok) {
      throw cliErrorFromService(result.error);
    }
    outputJson({ ...result.data, ...spaceUri ? { space: spaceUri } : {}, ...keyApprovals ? { keyApprovals } : {} });
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsRequest(names, options, cmd) {
  try {
    const startedAtMs = currentCommandEntryMs() ?? Date.now();
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const scope = requestedSecretScope(options);
    const profile = await ProfileManager.getProfile(ctx.profile).catch(() => null);
    if (effectiveLocal(profile, options)) {
      throw new CLIError(
        "LOCAL_OWNER_PROFILE",
        `Profile "${ctx.profile}" uses a local key, which owns its secrets: store them with ${CLI_NAME2} secrets put NAME --stdin instead of requesting them.`,
        ExitCode.USAGE_ERROR
      );
    }
    let link;
    try {
      const requestedOwner = options.owner === void 0 ? void 0 : canonicalSecretRequestOwner(options.owner);
      const resolution = resolveSecretsOwner({
        local: false,
        posture: resolveProfilePosture(profile ?? {}),
        ...profile?.ownerDid === void 0 ? {} : { ownerDid: profile.ownerDid.split("#")[0] },
        ...profile?.did === void 0 ? {} : { principalDid: profile.did.split("#")[0] },
        ...profile?.spaceId === void 0 ? {} : { space: profile.spaceId }
      }, requestedOwner);
      if (!resolution.ok) {
        throw new CLIError(
          resolution.code,
          resolution.message,
          resolution.code === "OWNER_MISMATCH" ? ExitCode.USAGE_ERROR : ExitCode.AUTH_REQUIRED
        );
      }
      const requester = options.requester ?? defaultRequester();
      link = buildSecretRequestUrl({
        owner: resolution.owner,
        names,
        ...scope === void 0 ? {} : { scope },
        ...requester === void 0 ? {} : { requester }
      });
    } catch (error) {
      throw secretRequestUsageError(error);
    }
    if (options.timeout !== void 0 && !options.withAccess) {
      throw new CLIError("INVALID_ARGUMENT", "--timeout requires --with-access.", ExitCode.USAGE_ERROR);
    }
    if (options.withAccess && (link.names.length !== 1 || scope !== void 0)) {
      throw new CLIError("INVALID_ARGUMENT", "--with-access requests one unscoped secret.", ExitCode.USAGE_ERROR);
    }
    if (options.withAccess) {
      if (!profile || resolveProfilePosture(profile) !== "owner-openkey" || profile.authSignedOut) {
        throw new CLIError("AUTH_REQUIRED", "Initialize an OpenKey profile with init --key-only to request access.", ExitCode.AUTH_REQUIRED);
      }
      const defaultTimeout = "30s";
      const timeout = options.timeout ?? defaultTimeout;
      if (/^(?:0|0+[sm])$/.test(timeout)) {
        throw new CLIError("INVALID_TIMEOUT", `--timeout must be longer than zero. Omit it for a ${defaultTimeout} wait, or use a duration up to 9m.`, ExitCode.USAGE_ERROR);
      }
      const saveOnly = async () => {
        const message = "Access was not requested. This link saves the secret; request access separately in OpenKey.";
        outputJson({ url: link.url, names: link.names, owner: link.owner, accessRequested: false, message });
        if (!shouldOutputJson()) process.stderr.write(`${message}
`);
        if (options.open && !await tryOpenBrowser(link.url)) warnBrowserNotOpened();
        process.exitCode = ExitCode.USAGE_ERROR;
      };
      const host = combinedSecretNodeOrigin(ctx.host);
      if (host === void 0) return saveOnly();
      const name = link.names[0];
      const space = `tinycloud:${link.owner.slice("did:".length)}:${SECRETS_SPACE}`;
      const requested = secretReadPermissions(`urn:tinycloud:encryption:${link.owner}:default`, name, { space });
      return runAuthRequest({ grant: true, expiry: "1h", popup: false, timeout }, cmd, {
        context: { ...ctx, host },
        owner: link.owner,
        requested,
        open: Boolean(options.open),
        coordinatePending: true,
        startedAtMs,
        saveOnly,
        async beforeCreate(host2) {
          if (!await secretManagerSupportsAccess(link.url, host2)) {
            throw new CLIError("SECRET_REQUEST_SAVE_ONLY", "Secret Manager does not offer combined access for this node.", ExitCode.USAGE_ERROR);
          }
        },
        async reportAccess(node, grant) {
          const status = await node.readSecret({ name, space }).then((result) => result.status, () => "read_failed");
          const granted = grant.changed ? "Access was granted" : "Access was already granted";
          if (status === "ok") {
            outputJson({ ...grant, accessGranted: true, secretStatus: "readable", message: `${granted}, and ${name} can be read now.` });
            return;
          }
          if (status === "not_found") {
            const message2 = `${granted}, but ${name} hasn\u2019t been saved. Send this link to the owner to save it.`;
            outputJson({ ...grant, accessGranted: true, secretStatus: "missing", message: message2, url: link.url, names: link.names, owner: link.owner });
            if (!shouldOutputJson()) process.stderr.write(`${message2}
`);
            if (options.open && !await tryOpenBrowser(link.url)) warnBrowserNotOpened();
            return;
          }
          if (status === "legacy_envelope") {
            const message2 = `${granted}, but ${name} uses the older format. Ask the owner to run \`${CLI_NAME2} secrets migrate ${name} --dry-run\` in their own profile on their own machine. Remove \`--dry-run\` only if exactly one entry is selected; otherwise stop. Then retry with the same approval.`;
            outputJson({ ...grant, accessGranted: true, secretStatus: "legacy_format", message: message2 });
            if (!shouldOutputJson()) process.stderr.write(`${message2}
`);
            process.exitCode = ExitCode.PERMISSION_DENIED;
            return;
          }
          const message = status === "permission_required" ? `The approval was saved, but the TinyCloud node denied reading ${name}. Retry, or check access with ${CLI_NAME2} secrets get ${name}.` : `The approval was saved, but ${name} couldn\u2019t be verified as readable. Retry, or check access with ${CLI_NAME2} secrets get ${name}.`;
          outputJson({ ...grant, accessGranted: false, secretStatus: "unreadable", message });
          if (!shouldOutputJson()) process.stderr.write(`${message}
`);
          process.exitCode = ExitCode.ERROR;
        },
        presentUrl(approvalUrl, agent) {
          const url = new URL(link.url);
          const approval = new URL(approvalUrl);
          url.searchParams.delete("requester");
          url.hash = new URLSearchParams({ approval: approval.pathname + approval.hash, agent }).toString();
          return url.href;
        }
      });
    }
    outputJson({ url: link.url, names: link.names, ...link.scope === void 0 ? {} : { scope: link.scope }, owner: link.owner });
    if (options.open && !await tryOpenBrowser(link.url)) warnBrowserNotOpened();
  } catch (error) {
    return handleError(error);
  }
}
function combinedSecretNodeOrigin(host) {
  if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(host)) return void 0;
  try {
    return new URL(host).origin;
  } catch {
    return void 0;
  }
}
async function secretManagerSupportsAccess(url, host) {
  try {
    const response = await fetch(new URL("/request/access.json", url), {
      redirect: "error",
      signal: AbortSignal.timeout(2500),
      cache: "no-store"
    });
    if (response.ok && /^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
      const marker = await response.json();
      return marker?.secretRequestAccess === 1 && typeof marker.nodeOrigin === "string" && new URL(marker.nodeOrigin).origin === host;
    }
  } catch {
  }
  return false;
}
async function runSecretsManage(names, options) {
  try {
    const scope = requestedSecretScope(options);
    let url;
    try {
      url = buildSecretManagerUrl({ names, ...scope === void 0 ? {} : { scope } });
    } catch (error) {
      throw secretRequestUsageError(error);
    }
    const opened = options.open === false ? false : await tryOpenBrowser(url);
    outputJson({ url, opened });
    if (options.open !== false && !opened) warnBrowserNotOpened();
  } catch (error) {
    return handleError(error);
  }
}
async function runSecretsWaitCommand(names, options, cmd) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const timeoutMs = parseWaitTimeout(options.timeout);
    const scope = requestedSecretScope(options);
    let validNames;
    let owner;
    try {
      validNames = validSecretNames(names);
      if (scope !== void 0 && !isValidSecretRequestScope(scope)) {
        throw new CLIError("INVALID_SECRET_SCOPE", `Invalid secret scope ${JSON.stringify(scope)}.`, ExitCode.USAGE_ERROR);
      }
      owner = options.owner === void 0 ? void 0 : canonicalSecretRequestOwner(options.owner);
    } catch (error) {
      throw secretRequestUsageError(error);
    }
    const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals());
    const probe = {
      profile: ctx.profile,
      host: ctx.host,
      names: validNames,
      ...scope === void 0 ? {} : { scope },
      ...owner === void 0 ? {} : { owner }
    };
    const result = await runSecretsWait(
      {
        profile: ctx.profile,
        timeoutMs,
        consentHint: scopedSecretGrantHint(ctx.profile, {
          ...validNames.length === 1 ? { name: validNames[0] } : {},
          ...scope === void 0 ? {} : { scope },
          ...owner === void 0 ? {} : { ownerDid: owner },
          action: "get"
        })
      },
      {
        now: Date.now,
        sleep: abortableSleep,
        runProbe: (signal) => runProbeChild(probe, { signal }),
        signal: controller.signal
      }
    );
    outputJson(result.stdout);
    outputWarnings(operationWarnings(result.warnings));
    process.exitCode = result.exitCode;
  } catch (error) {
    return handleError(error);
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}
async function runSecretsProbe(names, options, cmd) {
  try {
    const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals());
    const privateKey = process.env.TC_PRIVATE_KEY;
    const result = await invokeOperation("tinycloud.secrets.status", 1, {
      profile: ctx.profile,
      host: ctx.host,
      allowOwnerProfile: true,
      ...privateKey ? { privateKey } : {}
    }, {
      names,
      ...options.scope === void 0 ? {} : { scope: options.scope },
      ...options.owner === void 0 ? {} : { owner: options.owner }
    });
    process.stdout.write(`${JSON.stringify(result)}
`, () => process.exit(0));
  } catch (error) {
    return handleError(error);
  }
}
export {
  NETWORK_GRANT_NEEDS_WALLET_KEY,
  SECRET_MIGRATE_APPROVAL_EXPIRY_MS,
  invokeCommanderSecretGetAdapter,
  registerSecretsCommand,
  runSecretsDelete,
  runSecretsDoctor,
  runSecretsGet,
  runSecretsList,
  runSecretsManage,
  runSecretsMigrate,
  runSecretsNetworkGrant,
  runSecretsNetworkInit,
  runSecretsNetworkShow,
  runSecretsProbe,
  runSecretsPut,
  runSecretsRequest,
  runSecretsRun,
  runSecretsWaitCommand,
  scopedSecretGrantHint,
  secretMigrateApprovalDeclined,
  secretMigrateApprovalPermissions,
  secretMigrateApprovalReason,
  secretMigrateKeyPermissions,
  secretMigratePermissions,
  secretPermissionEntries
};
//# sourceMappingURL=secrets-OTCCNVQP.js.map