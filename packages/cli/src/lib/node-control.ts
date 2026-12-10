// Typed wrapper around the `tinycloud-node node ...` control surface.
//
// The node binary owns its service definition, config, data directory, key
// backend and logs. The CLI never writes any of those itself: every lifecycle,
// link, tunnel, key and diagnostics action is delegated to `tinycloud-node`
// and its JSON output is parsed against the `ServiceStatus` contract
// (`tinycloud-node-server/src/node_control/service.rs`).
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { assertAbsoluteCleanPath, assertCleanValue } from "./watch-service.js";

export type NodeServiceProfile = "macos-user" | "linux-user" | "linux-system";
export type NodeServicePlatform = "macos" | "linux";
export type NodeServiceManager = "homebrew-launchagent" | "launchd-user" | "systemd-user" | "systemd-system";
export type NodeServiceState = "not-installed" | "stopped" | "starting" | "running" | "stopping" | "error";
export type NodeLogMode = "file" | "journald" | "stdout";
export type NodeKeyBackend = "macos-keychain" | "encrypted-file" | "static" | "dstack";
export type NodeLinkListenerState = "disabled" | "stopped" | "running";

export interface NodePublicApi {
  readonly address: string;
  readonly port: number;
}

/** `tinycloud-node node service status --json` (serde camelCase `ServiceStatus`). */
export interface NodeServiceStatus {
  readonly contractVersion: string;
  readonly profile: NodeServiceProfile;
  readonly platform: NodeServicePlatform;
  readonly manager: NodeServiceManager;
  readonly state: NodeServiceState;
  readonly pid: number | null;
  readonly enabledAtLogin: boolean;
  readonly version: string | null;
  readonly publicApi: NodePublicApi;
  readonly configPath: string;
  readonly dataPath: string;
  readonly logMode: NodeLogMode | null;
  readonly keyBackend: NodeKeyBackend | null;
  readonly identityReady: boolean;
  readonly nodeDid: string | null;
  readonly controlApi?: "unavailable";
  readonly linkName?: string;
  readonly localUrl?: string;
  readonly certNotAfter?: string;
  readonly linkListener?: NodeLinkListenerState;
  readonly linkListenerError?: string;
  readonly tunnelEnabled?: boolean;
  readonly tunnelConnected?: boolean;
  readonly tunnelRemoteUrl?: string;
  readonly tunnelLastError?: string;
}

/** `tinycloud-node node doctor --json`. */
export interface NodeDoctorReport {
  readonly contractVersion: string;
  readonly ok: boolean;
  readonly checks: ReadonlyArray<{
    readonly name: string;
    readonly status: "pass" | "warn" | "fail";
    readonly details?: unknown;
  }>;
  readonly warnings: readonly string[];
}

/** `tinycloud-node node key backup --json`. */
export interface NodeKeyBackupResult {
  readonly contractVersion: string;
  readonly backupPath: string;
  readonly keyBackend: NodeKeyBackend;
  readonly nodeDid: string;
}

/** `tinycloud-node node logs --json` (control API `/v1/logs/tail` or offline log files). */
export interface NodeLogsTail {
  readonly contractVersion: string;
  readonly source: string;
  readonly cursor: string | null;
  readonly offline?: boolean;
  readonly entries: ReadonlyArray<Record<string, unknown>>;
}

/** `tinycloud-node node link enable|disable|status|renew --json`. */
export interface NodeLinkReport {
  readonly enabled: boolean;
  readonly linkName?: string;
  readonly localUrl?: string;
  readonly certNotAfter?: string;
  readonly serviceUrl?: string;
  readonly bind?: string;
  readonly sequence?: number;
  readonly linkListener: NodeLinkListenerState;
}

/** `tinycloud-node node tunnel enable|disable|status --json`. */
export interface NodeTunnelReport {
  readonly tunnelEnabled: boolean;
  readonly connected: boolean;
  readonly remoteUrl?: string;
  readonly serviceUrl?: string;
  readonly lastError?: string;
}

export interface NodeExecResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type NodeExec = (
  binary: string,
  args: readonly string[],
  options: { readonly env: NodeJS.ProcessEnv; readonly interactive: boolean; readonly timeoutMs: number },
) => NodeExecResult;

export interface NodeControlOptions {
  /** Absolute path of the `tinycloud-node` executable. */
  readonly binary: string;
  /** Environment the child inherits (scrubbed before use). Defaults to `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Process runner; tests inject canned `tinycloud-node` output here. */
  readonly exec?: NodeExec;
  /** Per-invocation timeout. */
  readonly timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;
/** Environment variables kept even though they carry a scrubbed prefix: they relocate the node's own roots for isolation. */
const PRESERVED_PREFIXED_ENV = new Set(["TINYCLOUD_NODE_CONFIG_ROOT"]);
const LINK_NAME_RE = /^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])?$/;
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/**
 * Child environment for `tinycloud-node`: drop inherited `TINYCLOUD_*` / `ROCKET_*`
 * overrides so only the node's own installed config decides its behaviour.
 * `TINYCLOUD_NODE_CONFIG_ROOT`, `TC_HOME`, `HOME` and `XDG_*` pass through.
 */
export function buildNodeControlEnv(base: Readonly<Record<string, string | undefined>> = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined) continue;
    if ((key.startsWith("TINYCLOUD_") || key.startsWith("ROCKET_")) && !PRESERVED_PREFIXED_ENV.has(key)) continue;
    env[key] = value;
  }
  return env;
}

/** Remove secret-shaped material from text that may be surfaced to the user. */
export function redactNodeControlText(text: string): string {
  return text
    .replace(/(TINYCLOUD_KEYS_{1,2}SECRET\s*[=:]\s*)("?)[^\s'"]+\2/g, "$1[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[REDACTED]")
    .replace(/("?(?:secret|token|passphrase|privateKey|private_key)"?\s*[=:]\s*)("?)[^\s,'"}]+\2/gi, "$1[REDACTED]");
}

const defaultExec: NodeExec = (binary, args, options) => {
  const res = spawnSync(binary, [...args], {
    encoding: "utf8",
    env: options.env,
    timeout: options.timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    // An interactive call (passphrase prompt) talks to the terminal directly.
    stdio: options.interactive ? ["inherit", "pipe", "inherit"] : ["ignore", "pipe", "pipe"],
  });
  if (res.error) {
    return { status: 127, stdout: res.stdout ?? "", stderr: res.error.message };
  }
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
};

/** True when clap rejected an argument this `tinycloud-node` build does not define. */
export function isUnsupportedArgument(result: NodeExecResult): boolean {
  return result.status === 2 && /unexpected argument|unrecognized|wasn't expected|Found argument/i.test(result.stderr);
}

function commandLabel(args: readonly string[]): string {
  return args.filter((arg) => !arg.startsWith("-")).slice(0, 3).join(" ");
}

function invoke(options: NodeControlOptions, args: readonly string[], interactive = false): NodeExecResult {
  const binary = assertAbsoluteCleanPath(options.binary, "tinycloud-node binary");
  const exec = options.exec ?? defaultExec;
  return exec(binary, args, {
    env: buildNodeControlEnv(options.env ?? process.env),
    interactive,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  });
}

function failure(args: readonly string[], result: NodeExecResult): CLIError {
  const raw = result.stderr.trim() || result.stdout.trim() || `exit ${result.status}`;
  const detail = redactNodeControlText(raw.replace(/^error:\s*/i, ""));
  return new CLIError(
    "NODE_CONTROL_FAILED",
    `tinycloud-node ${commandLabel(args)} failed: ${detail}`,
    ExitCode.NODE_ERROR,
  );
}

function check(options: NodeControlOptions, args: readonly string[], interactive = false): NodeExecResult {
  const result = invoke(options, args, interactive);
  if (result.status !== 0) throw failure(args, result);
  return result;
}

function parseJson<T>(args: readonly string[], stdout: string): T {
  try {
    return JSON.parse(stdout) as T;
  } catch {
    throw new CLIError(
      "NODE_CONTROL_FAILED",
      `tinycloud-node ${commandLabel(args)} returned output that is not JSON.`,
      ExitCode.NODE_ERROR,
    );
  }
}

function runJson<T>(options: NodeControlOptions, args: readonly string[], interactive = false): T {
  return parseJson<T>(args, check(options, args, interactive).stdout);
}

function isServiceStatus(value: unknown): value is NodeServiceStatus {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const api = v.publicApi as Record<string, unknown> | undefined;
  return (
    typeof v.state === "string" &&
    typeof v.configPath === "string" &&
    typeof v.dataPath === "string" &&
    typeof api === "object" && api !== null &&
    typeof api.address === "string" &&
    typeof api.port === "number"
  );
}

/** Validate and normalize a `ServiceStatus` document. */
export function parseNodeServiceStatus(raw: unknown): NodeServiceStatus {
  if (!isServiceStatus(raw)) {
    throw new CLIError(
      "NODE_CONTROL_FAILED",
      "tinycloud-node service status returned an unexpected document.",
      ExitCode.NODE_ERROR,
    );
  }
  return {
    ...raw,
    pid: typeof raw.pid === "number" ? raw.pid : null,
    version: typeof raw.version === "string" ? raw.version : null,
    logMode: raw.logMode ?? null,
    keyBackend: raw.keyBackend ?? null,
    identityReady: raw.identityReady === true,
    enabledAtLogin: raw.enabledAtLogin === true,
    nodeDid: typeof raw.nodeDid === "string" && raw.nodeDid ? raw.nodeDid : null,
  };
}

/** Loopback URL the node serves its public API on. */
export function nodeLocalUrl(status: Pick<NodeServiceStatus, "publicApi">): string {
  const address = status.publicApi.address === "0.0.0.0" || status.publicApi.address === "::"
    ? "127.0.0.1"
    : status.publicApi.address;
  const host = address.includes(":") ? `[${address}]` : address;
  return `http://${host}:${status.publicApi.port}`;
}

export function getServiceStatus(options: NodeControlOptions): NodeServiceStatus {
  return parseNodeServiceStatus(runJson<unknown>(options, ["node", "service", "status", "--json"]));
}

/**
 * Install the OS service. `--port` and `--json` are passed when requested; a
 * node build whose `service install` takes no arguments is installed plainly
 * and its status read back.
 */
export function installService(options: NodeControlOptions & { readonly port?: number }): NodeServiceStatus {
  const args = ["node", "service", "install", ...(options.port !== undefined ? ["--port", String(options.port)] : []), "--json"];
  const first = invoke(options, args);
  if (first.status === 0) {
    try {
      return parseNodeServiceStatus(JSON.parse(first.stdout));
    } catch {
      return getServiceStatus(options);
    }
  }
  if (!isUnsupportedArgument(first)) throw failure(args, first);

  check(options, ["node", "service", "install"]);
  const status = getServiceStatus(options);
  if (options.port !== undefined && status.publicApi.port !== options.port) {
    const label = status.version ? `tinycloud-node ${status.version}` : "This tinycloud-node";
    throw new CLIError(
      "NODE_PORT_UNSUPPORTED",
      `${label} serves on port ${status.publicApi.port} from ${status.configPath}; its \`service install\` does not accept --port.`,
      ExitCode.USAGE_ERROR,
      { hint: `Run \`tinycloud node update\` to install the pinned tinycloud-node, or set \`port = ${options.port}\` in ${status.configPath} and run \`tinycloud node restart\`.` },
    );
  }
  return status;
}

function lifecycle(options: NodeControlOptions, action: "uninstall" | "start" | "stop" | "restart"): NodeServiceStatus {
  check(options, ["node", "service", action]);
  return getServiceStatus(options);
}

export const uninstallService = (options: NodeControlOptions): NodeServiceStatus => lifecycle(options, "uninstall");
export const startService = (options: NodeControlOptions): NodeServiceStatus => lifecycle(options, "start");
export const stopService = (options: NodeControlOptions): NodeServiceStatus => lifecycle(options, "stop");
export const restartService = (options: NodeControlOptions): NodeServiceStatus => lifecycle(options, "restart");

export function getNodeStatus(options: NodeControlOptions): Record<string, unknown> {
  return runJson<Record<string, unknown>>(options, ["node", "status", "--json"]);
}

export function getNodeLogs(options: NodeControlOptions & { readonly lines?: number }): NodeLogsTail {
  const args = ["node", "logs", ...(options.lines !== undefined ? ["--lines", String(options.lines)] : []), "--json"];
  const raw = runJson<Partial<NodeLogsTail>>(options, args);
  return {
    contractVersion: typeof raw.contractVersion === "string" ? raw.contractVersion : "",
    source: typeof raw.source === "string" ? raw.source : "",
    cursor: typeof raw.cursor === "string" ? raw.cursor : null,
    ...(raw.offline === true ? { offline: true } : {}),
    entries: Array.isArray(raw.entries) ? raw.entries : [],
  };
}

export function runNodeDoctor(options: NodeControlOptions): NodeDoctorReport {
  return runJson<NodeDoctorReport>(options, ["node", "doctor", "--json"]);
}

export function backupNodeKey(
  options: NodeControlOptions & { readonly output?: string; readonly passphraseFile?: string },
): NodeKeyBackupResult {
  const args = ["node", "key", "backup"];
  if (options.output !== undefined) args.push("--output", assertAbsoluteCleanPath(options.output, "--output"));
  if (options.passphraseFile !== undefined) {
    args.push("--passphrase-file", assertAbsoluteCleanPath(options.passphraseFile, "--passphrase-file"));
  }
  args.push("--json");
  // Without a passphrase file the node prompts on the terminal itself.
  return runJson<NodeKeyBackupResult>(options, args, options.passphraseFile === undefined);
}

export function exportNodeKey(options: NodeControlOptions): Record<string, unknown> {
  return runJson<Record<string, unknown>>(options, ["node", "key", "export", "--json"]);
}

/** A fresh `tc-<12 base32>` label for `*.local.tinycloud.link`. */
export function generateLinkName(random: (size: number) => Uint8Array = randomBytes): string {
  const bytes = random(12);
  let label = "tc-";
  for (let i = 0; i < 12; i++) label += BASE32[bytes[i]! % 32];
  return label;
}

export function validateLinkName(raw: string): string {
  const cleaned = assertCleanValue(raw, "link name").toLowerCase();
  if (!LINK_NAME_RE.test(cleaned) || cleaned.startsWith("xn--")) {
    throw new CLIError(
      "INVALID_INPUT",
      `Invalid link name "${raw}": must be 3-32 lowercase letters, digits, or interior hyphens.`,
      ExitCode.USAGE_ERROR,
    );
  }
  return cleaned;
}

export function validateServiceUrl(raw: string, label = "--service-url"): string {
  const cleaned = assertCleanValue(raw, label);
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new CLIError("INVALID_INPUT", `Invalid ${label}: ${cleaned}`, ExitCode.USAGE_ERROR);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new CLIError("INVALID_INPUT", `${label} must use https:// or http:// (got ${cleaned})`, ExitCode.USAGE_ERROR);
  }
  return cleaned;
}

export function enableLink(
  options: NodeControlOptions & { readonly name?: string; readonly serviceUrl?: string; readonly bind?: string },
): NodeLinkReport {
  const name = options.name !== undefined ? validateLinkName(options.name) : generateLinkName();
  const args = ["node", "link", "enable", name];
  if (options.serviceUrl !== undefined) args.push("--service-url", validateServiceUrl(options.serviceUrl));
  if (options.bind !== undefined) args.push("--bind", assertCleanValue(options.bind, "--bind"));
  args.push("--json");
  return runJson<NodeLinkReport>(options, args);
}

export const disableLink = (options: NodeControlOptions): NodeLinkReport =>
  runJson<NodeLinkReport>(options, ["node", "link", "disable", "--json"]);
export const getLinkStatus = (options: NodeControlOptions): NodeLinkReport =>
  runJson<NodeLinkReport>(options, ["node", "link", "status", "--json"]);
export const renewLink = (options: NodeControlOptions): NodeLinkReport =>
  runJson<NodeLinkReport>(options, ["node", "link", "renew", "--json"]);

export function enableTunnel(options: NodeControlOptions & { readonly serviceUrl?: string }): NodeTunnelReport {
  const args = ["node", "tunnel", "enable"];
  if (options.serviceUrl !== undefined) args.push("--service-url", validateServiceUrl(options.serviceUrl));
  args.push("--json");
  return runJson<NodeTunnelReport>(options, args);
}

export const disableTunnel = (options: NodeControlOptions): NodeTunnelReport =>
  runJson<NodeTunnelReport>(options, ["node", "tunnel", "disable", "--json"]);
export const getTunnelStatus = (options: NodeControlOptions): NodeTunnelReport =>
  runJson<NodeTunnelReport>(options, ["node", "tunnel", "status", "--json"]);
