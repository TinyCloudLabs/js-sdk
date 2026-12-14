import { spawn, spawnSync } from "node:child_process";
import { closeSync, constants as fsConstants, existsSync, lstatSync, openSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { shouldOutputJson } from "../output/formatter.js";
import { tryOpenBrowser, warnBrowserNotOpened } from "./browser.js";
import {
  findNodeBinary,
  isExecutableFile,
  readLocalNodeState,
  readNodeSecretEnvForSpawn,
  redactSecret,
  resolveLocalNodePaths,
  validateLocalPort,
  waitForNodeReady,
  writeLocalNodeState,
  writePrivateFileAtomic,
  type LocalNodeLinkState,
  type LocalNodePaths,
  type LocalNodeRemoteState,
} from "./local-node.js";
import { NODE_SERVICE_DEFAULT_PORT } from "./node-release.js";
import {
  defaultIsPidAlive,
  defaultReadPidCmdline,
  getLocalNodeServiceStatus,
  restartLocalNodeService,
  type NodeServiceDeps,
} from "./node-service.js";
import {
  assertAbsoluteCleanPath,
  assertCleanValue,
  assertNoSymlinkPath,
  defaultCommandRunner,
  ensurePrivateLogFile,
  type ServiceCommandRunner,
  type ServicePlatform,
} from "./watch-service.js";

export type RemoteProvider = "tailscale" | "cloudflare" | "tinycloud-link";
export type LinkDelegationStatus = "active" | "expiring-soon" | "expired" | "missing";

export const DEFAULT_LINK_DAYS = 365;
export const MIN_LINK_DAYS = 1;
export const MAX_LINK_DAYS = 3650;
const LINK_EXPIRING_SOON_DAYS = 14;
const MS_PER_DAY = 86_400_000;

export interface RemoteDeps {
  readonly platform?: ServicePlatform;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly run?: ServiceCommandRunner;
  readonly runWithEnv?: (
    argv: readonly string[],
    env: NodeJS.ProcessEnv,
  ) => { readonly status: number | null; readonly stdout: string; readonly stderr: string };
  readonly isPidAlive?: (pid: number) => boolean;
  readonly readPidCmdline?: (pid: number) => string | null;
  readonly sendSignal?: (pid: number, signal: NodeJS.Signals) => void;
  readonly spawnCloudflared?: (options: {
    readonly binaryPath: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly logFile: string;
  }) => { readonly pid: number | undefined };
  readonly quickTunnelTimeoutMs?: number;
  readonly waitForTunnelMs?: number;
  readonly nodeBin?: string;
  readonly serviceDeps?: NodeServiceDeps;
  readonly restartService?: (options: {
    readonly paths: LocalNodePaths;
    readonly binaryPath?: string;
    readonly port?: number;
  }) => Promise<unknown>;
  readonly openBrowser?: (url: string) => Promise<boolean>;
  readonly warnBrowserNotOpened?: () => void;
  readonly noOpen?: boolean;
  readonly isOutputJson?: () => boolean;
  readonly stderrIsTTY?: boolean;
}

export interface RemoteStatusResult {
  readonly enabled: boolean;
  readonly active: boolean;
  readonly provider: RemoteProvider | null;
  readonly mode: LocalNodeRemoteState["mode"] | null;
  readonly url: string | null;
  readonly target: string | null;
  readonly lanUrl?: string | null;
  readonly linkName?: string | null;
  readonly certNotAfter?: string | null;
  readonly serviceUrl?: string | null;
  readonly connected?: boolean;
  readonly lastError?: string | null;
  readonly pid?: number | null;
  readonly warning?: string;
  readonly delegationCid?: string | null;
  readonly ownerDid?: string | null;
  readonly delegationExpiresAt?: string | null;
  readonly delegationStatus?: LinkDelegationStatus | null;
  readonly delegationDaysRemaining?: number | null;
  readonly nodeCode?: string | null;
}

export interface LinkStatusResult {
  readonly enabled: boolean;
  readonly linkName: string | null;
  readonly localUrl: string | null;
  readonly certNotAfter: string | null;
  readonly serviceUrl: string | null;
  readonly bind: string | null;
  readonly sequence?: number | null;
  readonly delegationCid?: string | null;
  readonly ownerDid?: string | null;
  readonly delegationExpiresAt?: string | null;
  readonly delegationStatus?: LinkDelegationStatus | null;
  readonly delegationDaysRemaining?: number | null;
  readonly nodeCode?: string | null;
  readonly linkListener: "disabled" | "stopped" | "running";
}

export interface LinkAuthResult {
  readonly authorized: boolean;
  readonly alreadyApproved: boolean;
  readonly linkName: string | null;
  readonly delegationCid: string | null;
  readonly ownerDid: string | null;
  readonly delegationExpiresAt: string | null;
  readonly delegationStatus: LinkDelegationStatus | null;
  readonly delegationDaysRemaining: number | null;
  readonly nodeCode: string | null;
  readonly serviceUrl: string | null;
  readonly browserOpened: boolean;
}

export interface LinkRevokeResult extends LinkStatusResult {
  readonly revoked: true;
  readonly enabled: false;
  readonly delegationStatus: "missing";
  readonly nodeDid: string | null;
}

interface RemotePidRecord {
  readonly pid: number;
  readonly startedAt: string;
  readonly provider: "cloudflare";
  readonly mode: "cloudflared-named" | "cloudflared-quick";
}

const TUNNEL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const TRYCLOUDFLARE_URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;
const LINK_NAME_RE = /^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])?$/i;

export function normalizeRemoteProvider(raw: string): RemoteProvider {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "tailscale" || normalized === "cloudflare" || normalized === "tinycloud-link") {
    return normalized;
  }
  if (normalized === "link") {
    return "tinycloud-link";
  }
  throw new CLIError(
    "INVALID_INPUT",
    `Unsupported remote provider "${raw}". Use "tailscale", "cloudflare", or "tinycloud-link".`,
    ExitCode.USAGE_ERROR,
  );
}

function resolveOnPath(
  name: string,
  env: Readonly<Record<string, string | undefined>>,
  extraCandidates: readonly string[],
): string | null {
  const dirs = (env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(":").filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, name);
    if (isExecutableFile(candidate)) return resolve(candidate);
  }
  for (const candidate of extraCandidates) {
    if (isExecutableFile(candidate)) return resolve(candidate);
  }
  return null;
}

export function findTailscaleBinary(
  platform: ServicePlatform = process.platform === "darwin" ? "darwin" : "linux",
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const extra = platform === "darwin"
    ? ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale"]
    : ["/usr/bin/tailscale", "/usr/local/bin/tailscale"];
  return resolveOnPath("tailscale", env, extra);
}

export function findCloudflaredBinary(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  return resolveOnPath("cloudflared", env, [
    "/opt/homebrew/bin/cloudflared",
    "/usr/local/bin/cloudflared",
    "/usr/bin/cloudflared",
  ]);
}

function defaultSpawnCloudflared(options: {
  readonly binaryPath: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly logFile: string;
}): { readonly pid: number | undefined } {
  const flags = fsConstants.O_CREAT | fsConstants.O_APPEND | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const outFd = openSync(options.logFile, flags, 0o600);
  try {
    const child = spawn(options.binaryPath, [...options.args], {
      cwd: options.cwd,
      detached: true,
      stdio: ["ignore", outFd, outFd],
    });
    child.unref();
    return { pid: child.pid };
  } finally {
    closeSync(outFd);
  }
}

function defaultRunWithEnv(
  argv: readonly string[],
  env: NodeJS.ProcessEnv,
): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const res = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env });
  if (res.error) {
    return { status: 127, stdout: res.stdout ?? "", stderr: res.error.message };
  }
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function readRemotePid(pidFile: string): RemotePidRecord | null {
  try {
    const info = lstatSync(pidFile);
    if (info.isSymbolicLink() || !info.isFile()) return null;
    const parsed = JSON.parse(readFileSync(pidFile, "utf8")) as Partial<RemotePidRecord>;
    if (typeof parsed.pid === "number" && Number.isInteger(parsed.pid) && parsed.pid > 0) {
      return parsed as RemotePidRecord;
    }
    return null;
  } catch {
    return null;
  }
}

function stopRemotePid(pidFile: string, deps: RemoteDeps): boolean {
  const record = readRemotePid(pidFile);
  if (!record) {
    try { unlinkSync(pidFile); } catch { /* ignore */ }
    return false;
  }
  const isAlive = deps.isPidAlive ?? defaultIsPidAlive;
  const readCmd = deps.readPidCmdline ?? defaultReadPidCmdline;
  const sendSignal = deps.sendSignal ?? ((pid: number, sig: NodeJS.Signals) => process.kill(pid, sig));
  if (isAlive(record.pid)) {
    const cmd = readCmd(record.pid);
    if (cmd && cmd.includes("cloudflared")) {
      try {
        sendSignal(record.pid, "SIGTERM");
      } catch {
        // Ignore ESRCH.
      }
    }
  }
  try { unlinkSync(pidFile); } catch { /* ignore */ }
  return true;
}

export function renderCloudflaredConfigYaml(options: {
  readonly tunnelName: string;
  readonly hostname?: string;
  readonly port: number;
}): string {
  const tunnelName = assertCleanValue(options.tunnelName, "--tunnel-name");
  if (!TUNNEL_NAME_RE.test(tunnelName)) {
    throw new CLIError("INVALID_INPUT", "--tunnel-name may contain only letters, numbers, '.', '_' and '-'", ExitCode.USAGE_ERROR);
  }
  const port = validateLocalPort(options.port);
  let host: string | undefined;
  if (options.hostname !== undefined) {
    host = assertCleanValue(options.hostname, "--hostname");
    if (!HOSTNAME_RE.test(host)) {
      throw new CLIError("INVALID_INPUT", `--hostname is not a valid DNS hostname: ${host}`, ExitCode.USAGE_ERROR);
    }
  }
  const lines = [`tunnel: ${tunnelName}`, "ingress:"];
  if (host !== undefined) {
    lines.push(`  - hostname: ${host}`, `    service: http://127.0.0.1:${port}`, "  - service: http_status:404");
  } else {
    lines.push(`  - service: http://127.0.0.1:${port}`);
  }
  lines.push("");
  return lines.join("\n");
}

function updateRemoteState(
  paths: LocalNodePaths,
  remote: LocalNodeRemoteState | null,
  link?: LocalNodeLinkState | null,
): void {
  const existing = readLocalNodeState(paths.stateFile);
  if (!existing) return;
  writeLocalNodeState(paths.stateFile, {
    ...existing,
    remote,
    ...(link !== undefined ? { link } : {}),
    updatedAt: new Date().toISOString(),
  });
}

function updateLinkState(paths: LocalNodePaths, link: LocalNodeLinkState | null): void {
  const existing = readLocalNodeState(paths.stateFile);
  if (!existing) return;
  writeLocalNodeState(paths.stateFile, {
    ...existing,
    link,
    updatedAt: new Date().toISOString(),
  });
}

function parseTailscaleServeTargets(stdout: string): string {
  return stdout;
}

function resolveNodeControlBinary(paths: LocalNodePaths, deps: RemoteDeps, explicitNodeBin?: string): string {
  const state = readLocalNodeState(paths.stateFile);
  const candidate =
    explicitNodeBin ??
    deps.nodeBin ??
    state?.binaryPath ??
    findNodeBinary({ paths, homeDir: paths.osHome })?.path;
  if (!candidate) {
    throw new CLIError(
      "NODE_BINARY_NOT_FOUND",
      "Could not locate `tinycloud-node` binary for link/tunnel management.",
      ExitCode.NOT_FOUND,
      { hint: "Run `tinycloud setup` first or pass `--node-bin <path>`." },
    );
  }
  return assertAbsoluteCleanPath(candidate, "tinycloud-node binary");
}

function buildScrubbedNodeControlEnv(paths: LocalNodePaths, baseEnv: Readonly<Record<string, string | undefined>>): NodeJS.ProcessEnv {
  if (!existsSync(paths.envFile)) {
    throw new CLIError(
      "NODE_ENV_MISSING",
      `Missing local node secret environment file at ${paths.envFile}.`,
      ExitCode.NOT_FOUND,
      { hint: "Run `tinycloud setup` first." },
    );
  }
  const sanitized: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue;
    if (key.startsWith("TINYCLOUD_") || key.startsWith("ROCKET_")) continue;
    sanitized[key] = value;
  }
  return {
    ...sanitized,
    ...readNodeSecretEnvForSpawn(paths.envFile),
  };
}

function runNodeLinkTunnelCommand<T>(
  binaryPath: string,
  subargs: readonly string[],
  paths: LocalNodePaths,
  deps: RemoteDeps,
): T {
  if (!existsSync(paths.configFile)) {
    throw new CLIError(
      "NODE_NOT_CONFIGURED",
      `Local node config not found at ${paths.configFile}.`,
      ExitCode.NOT_FOUND,
      { hint: "Run `tinycloud setup` first." },
    );
  }
  const childEnv = buildScrubbedNodeControlEnv(paths, deps.env ?? process.env);
  const execFn = deps.runWithEnv ?? defaultRunWithEnv;
  const argv = [binaryPath, ...subargs, "--config", paths.configFile, "--json"];
  const res = execFn(argv, childEnv);
  if (res.status !== 0) {
    const rawDetail = res.stderr.trim() || res.stdout.trim() || `exit ${res.status}`;
    const detail = redactSecret(rawDetail, paths.envFile);
    throw new CLIError("NODE_LINK_COMMAND_FAILED", `tinycloud-node ${subargs.slice(0, 2).join(" ")} failed: ${detail}`, ExitCode.NODE_ERROR);
  }
  try {
    return JSON.parse(res.stdout) as T;
  } catch {
    throw new CLIError(
      "NODE_LINK_COMMAND_FAILED",
      `Unexpected non-JSON output from tinycloud-node ${subargs.slice(0, 2).join(" ")}.`,
      ExitCode.NODE_ERROR,
    );
  }
}

async function restartRunningNodeIfNeeded(
  paths: LocalNodePaths,
  binaryPath: string,
  deps: RemoteDeps,
): Promise<boolean> {
  const state = readLocalNodeState(paths.stateFile);
  const serviceStatus = getLocalNodeServiceStatus({
    paths,
    deps: { homeDir: paths.osHome, ...deps.serviceDeps },
  });
  if (!serviceStatus.running) {
    return false;
  }
  const port = state?.port ?? NODE_SERVICE_DEFAULT_PORT;
  if (deps.restartService) {
    await deps.restartService({ paths, binaryPath, port });
    return true;
  }
  const restarted = await restartLocalNodeService({
    paths,
    binaryPath,
    port,
    deps: { homeDir: paths.osHome, ...deps.serviceDeps },
  });
  await waitForNodeReady(state?.url ?? `http://127.0.0.1:${port}`, {
    timeoutMs: 15_000,
    ...(restarted.serviceManager === "detached-pid"
      ? { pid: restarted.pid, stderrLog: paths.stderrLog, envFile: paths.envFile }
      : {}),
  });
  return true;
}

interface RawNodeLinkReport {
  readonly enabled: boolean;
  readonly linkName?: string | null;
  readonly localUrl?: string | null;
  readonly certNotAfter?: string | null;
  readonly serviceUrl?: string | null;
  readonly bind?: string | null;
  readonly sequence?: number | null;
  readonly delegationCid?: string | null;
  readonly ownerDid?: string | null;
  readonly delegationExpiresAt?: string | null;
  readonly delegationStatus?: LinkDelegationStatus | null;
  readonly delegationDaysRemaining?: number | null;
  readonly nodeCode?: string | null;
  readonly linkListener?: "disabled" | "stopped" | "running";
}

interface RawNodeTunnelReport {
  readonly tunnelEnabled: boolean;
  readonly connected: boolean;
  readonly remoteUrl?: string | null;
  readonly serviceUrl?: string | null;
  readonly lastError?: string | null;
  readonly delegationCid?: string | null;
  readonly ownerDid?: string | null;
  readonly delegationExpiresAt?: string | null;
  readonly delegationStatus?: LinkDelegationStatus | null;
  readonly delegationDaysRemaining?: number | null;
  readonly nodeCode?: string | null;
}

/** `tinycloud-node node link start-url --json`. Optional fields are omitted when absent. */
interface RawNodeLinkStartUrlReport {
  readonly startUrl: string;
  readonly nodeDid: string;
  readonly nodeCode: string;
  readonly serviceUrl: string;
  readonly name?: string;
  readonly days?: number;
  readonly renew: boolean;
  readonly expiresInSecs: number;
  /** True when `--renew` was not passed and a matching usable local delegation exists. */
  readonly alreadyApproved: boolean;
  readonly linkName?: string;
  readonly delegationCid?: string;
  readonly ownerDid?: string;
  readonly delegationExpiresAt?: string;
  readonly delegationStatus: LinkDelegationStatus;
}

/** `tinycloud-node node link wait-auth --json` and `node link auth --json`. */
interface RawNodeLinkWaitAuthReport {
  readonly authorized: boolean;
  readonly serviceUrl: string;
  readonly nodeDid: string;
  readonly nodeCode: string;
  readonly delegationCid: string;
  readonly ownerDid: string;
  readonly issuedAt: string;
  readonly delegationExpiresAt: string;
  readonly tosVersion: string;
  readonly delegationStatus: LinkDelegationStatus;
}

/**
 * `tinycloud-node node link revoke --json`. The node also removes its local link/tunnel state and auth.json,
 * and releases the claimed name.
 */
interface RawNodeLinkRevokeReport {
  readonly revoked: true;
  readonly enabled: false;
  readonly serviceUrl: string;
  readonly nodeDid: string;
  readonly nodeCode: string;
  readonly delegationCid?: string;
  readonly delegationStatus: "missing";
}

export function validateLinkDays(raw: number | string = DEFAULT_LINK_DAYS): number {
  let parsed: number;
  if (typeof raw === "number") {
    parsed = raw;
  } else {
    const cleaned = assertCleanValue(raw, "link days").trim();
    if (!/^-?\d+$/.test(cleaned)) {
      throw new CLIError(
        "INVALID_INPUT",
        `Link approval lifetime must be an integer between ${MIN_LINK_DAYS} and ${MAX_LINK_DAYS} days (got ${raw}).`,
        ExitCode.USAGE_ERROR,
      );
    }
    parsed = Number.parseInt(cleaned, 10);
  }
  if (!Number.isInteger(parsed) || parsed < MIN_LINK_DAYS || parsed > MAX_LINK_DAYS) {
    throw new CLIError(
      "INVALID_INPUT",
      `Link approval lifetime must be an integer between ${MIN_LINK_DAYS} and ${MAX_LINK_DAYS} days (got ${raw}).`,
      ExitCode.USAGE_ERROR,
    );
  }
  return parsed;
}

function validatePositiveTimeoutSecs(raw: number | string): number {
  let parsed: number;
  if (typeof raw === "number") {
    parsed = raw;
  } else {
    const cleaned = assertCleanValue(raw, "--timeout").trim();
    if (!/^-?\d+$/.test(cleaned)) {
      throw new CLIError(
        "INVALID_INPUT",
        `--timeout must be a positive integer number of seconds (got ${raw}).`,
        ExitCode.USAGE_ERROR,
      );
    }
    parsed = Number.parseInt(cleaned, 10);
  }
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new CLIError(
      "INVALID_INPUT",
      `--timeout must be a positive integer number of seconds (got ${raw}).`,
      ExitCode.USAGE_ERROR,
    );
  }
  return parsed;
}

export function computeDelegationDaysRemaining(
  delegationExpiresAt?: string | null,
  rawDaysRemaining?: number | null,
  nowMs: number = Date.now(),
): number | null {
  if (typeof delegationExpiresAt === "string" && delegationExpiresAt.trim().length > 0) {
    const expiresMs = Date.parse(delegationExpiresAt);
    if (Number.isFinite(expiresMs)) {
      const diffMs = expiresMs - nowMs;
      return diffMs <= 0 ? 0 : Math.ceil(diffMs / MS_PER_DAY);
    }
  }
  if (typeof rawDaysRemaining === "number" && Number.isFinite(rawDaysRemaining)) {
    return Math.max(0, Math.trunc(rawDaysRemaining));
  }
  return null;
}

function resolveDelegationStatus(params: {
  readonly rawStatus?: LinkDelegationStatus | string | null;
  readonly delegationExpiresAt?: string | null;
  readonly daysRemaining?: number | null;
  readonly nowMs?: number;
}): LinkDelegationStatus | null {
  if (
    params.rawStatus === "active" ||
    params.rawStatus === "expiring-soon" ||
    params.rawStatus === "expired" ||
    params.rawStatus === "missing"
  ) {
    return params.rawStatus;
  }
  if (typeof params.delegationExpiresAt === "string" && params.delegationExpiresAt.trim().length > 0) {
    const expiresMs = Date.parse(params.delegationExpiresAt);
    if (Number.isFinite(expiresMs)) {
      const nowMs = params.nowMs ?? Date.now();
      if (expiresMs <= nowMs) return "expired";
      const days = params.daysRemaining ?? computeDelegationDaysRemaining(params.delegationExpiresAt, null, nowMs);
      if (days !== null && days <= LINK_EXPIRING_SOON_DAYS) return "expiring-soon";
      return "active";
    }
  }
  return null;
}

function buildDelegationMetadata(input: {
  readonly delegationCid?: string | null;
  readonly ownerDid?: string | null;
  readonly delegationExpiresAt?: string | null;
  readonly delegationStatus?: LinkDelegationStatus | null;
  readonly delegationDaysRemaining?: number | null;
  readonly nodeCode?: string | null;
}): {
  readonly delegationCid: string | null;
  readonly ownerDid: string | null;
  readonly delegationExpiresAt: string | null;
  readonly delegationStatus: LinkDelegationStatus | null;
  readonly delegationDaysRemaining: number | null;
  readonly nodeCode: string | null;
} {
  const delegationExpiresAt = input.delegationExpiresAt ?? null;
  const delegationDaysRemaining = computeDelegationDaysRemaining(
    delegationExpiresAt,
    input.delegationDaysRemaining,
  );
  const delegationStatus = resolveDelegationStatus({
    rawStatus: input.delegationStatus,
    delegationExpiresAt,
    daysRemaining: delegationDaysRemaining,
  });
  return {
    delegationCid: input.delegationCid ?? null,
    ownerDid: input.ownerDid ?? null,
    delegationExpiresAt,
    delegationStatus,
    delegationDaysRemaining,
    nodeCode: input.nodeCode ?? null,
  };
}

function toLinkStatusResult(raw: RawNodeLinkReport): LinkStatusResult {
  const delegation = buildDelegationMetadata(raw);
  return {
    enabled: Boolean(raw.enabled),
    linkName: raw.linkName ?? null,
    localUrl: raw.localUrl ?? null,
    certNotAfter: raw.certNotAfter ?? null,
    serviceUrl: raw.serviceUrl ?? null,
    bind: raw.bind ?? null,
    ...(raw.sequence !== undefined && raw.sequence !== null ? { sequence: raw.sequence } : {}),
    ...delegation,
    linkListener: raw.linkListener ?? (raw.enabled ? "stopped" : "disabled"),
  };
}

function toStoredLinkState(
  raw: RawNodeLinkReport,
  fallback?: Partial<LinkAuthResult>,
): LocalNodeLinkState {
  const delegationCid = raw.delegationCid ?? fallback?.delegationCid ?? undefined;
  const ownerDid = raw.ownerDid ?? fallback?.ownerDid ?? undefined;
  const delegationExpiresAt = raw.delegationExpiresAt ?? fallback?.delegationExpiresAt ?? undefined;
  const delegationStatus =
    resolveDelegationStatus({
      rawStatus: raw.delegationStatus ?? fallback?.delegationStatus,
      delegationExpiresAt,
    }) ?? undefined;
  const nodeCode = raw.nodeCode ?? fallback?.nodeCode ?? undefined;

  return {
    enabled: Boolean(raw.enabled),
    ...(raw.linkName ? { linkName: raw.linkName } : {}),
    ...(raw.localUrl ? { localUrl: raw.localUrl } : {}),
    ...(raw.certNotAfter ? { certNotAfter: raw.certNotAfter } : {}),
    ...(raw.serviceUrl ? { serviceUrl: raw.serviceUrl } : {}),
    ...(raw.bind ? { bind: raw.bind } : {}),
    ...(delegationCid ? { delegationCid } : {}),
    ...(ownerDid ? { ownerDid } : {}),
    ...(delegationExpiresAt ? { delegationExpiresAt } : {}),
    ...(delegationStatus ? { delegationStatus } : {}),
    ...(nodeCode ? { nodeCode } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function validateOptionalServiceUrl(raw?: string): string | undefined {
  if (raw === undefined) return undefined;
  const cleaned = assertCleanValue(raw, "--service-url");
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new CLIError("INVALID_INPUT", `Invalid --service-url: ${cleaned}`, ExitCode.USAGE_ERROR);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new CLIError("INVALID_INPUT", `--service-url must use https:// or http:// (got ${cleaned})`, ExitCode.USAGE_ERROR);
  }
  return cleaned;
}

function validateOptionalLinkName(raw?: string): string | undefined {
  if (raw === undefined) return undefined;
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

export async function ensureTinyCloudLinkApproval(options: {
  readonly linkName?: string;
  readonly serviceUrl?: string;
  readonly days?: number | string;
  readonly renew?: boolean;
  readonly noOpen?: boolean;
  readonly open?: boolean;
  readonly timeoutSecs?: number | string;
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkAuthResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const linkName = validateOptionalLinkName(options.linkName);
  const serviceUrl = validateOptionalServiceUrl(options.serviceUrl);
  const days = options.days !== undefined ? validateLinkDays(options.days) : undefined;
  const timeoutSecs = options.timeoutSecs !== undefined ? validatePositiveTimeoutSecs(options.timeoutSecs) : undefined;
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);

  const startArgs = ["node", "link", "start-url"];
  if (linkName) startArgs.push("--name", linkName);
  if (days !== undefined) startArgs.push("--days", String(days));
  if (options.renew) startArgs.push("--renew");
  if (serviceUrl) startArgs.push("--service-url", serviceUrl);

  const start = runNodeLinkTunnelCommand<RawNodeLinkStartUrlReport>(binaryPath, startArgs, paths, deps);
  const resolvedLinkName = start.linkName ?? start.name ?? linkName ?? null;
  if (start.alreadyApproved && !options.renew) {
    const delegation = buildDelegationMetadata(start);
    return {
      authorized: true,
      alreadyApproved: true,
      linkName: resolvedLinkName,
      ...delegation,
      serviceUrl: start.serviceUrl ?? serviceUrl ?? null,
      browserOpened: false,
    };
  }

  const startUrl = typeof start.startUrl === "string" ? start.startUrl.trim() : "";
  if (!startUrl) {
    throw new CLIError(
      "NODE_LINK_COMMAND_FAILED",
      "tinycloud-node node link start-url did not return a startUrl.",
      ExitCode.NODE_ERROR,
    );
  }

  const guidanceLines = [
    "Open this link to approve your local TinyCloud node with OpenKey:",
    `  ${startUrl}`,
  ];
  if (start.nodeCode) {
    guidanceLines.push(`Verification code: ${start.nodeCode}`);
  }
  guidanceLines.push("Confirm the verification code matches what OpenKey displays before approving.");
  process.stderr.write(`${guidanceLines.join("\n")}\n`);

  const env = deps.env ?? process.env;
  const jsonMode = (deps.isOutputJson ?? shouldOutputJson)();
  const stderrIsTTY = deps.stderrIsTTY ?? Boolean(process.stderr.isTTY);
  const envNoPopup =
    env.TC_AUTH_NO_POPUP === "1" ||
    env.TC_AUTH_NO_POPUP === "true" ||
    env.TC_NO_POPUP === "1" ||
    env.TC_NO_POPUP === "true";
  const skipBrowser =
    options.noOpen === true ||
    deps.noOpen === true ||
    envNoPopup ||
    (jsonMode && !stderrIsTTY && options.open !== true);

  let browserOpened = false;
  if (!skipBrowser) {
    const openBrowser = deps.openBrowser ?? tryOpenBrowser;
    browserOpened = await openBrowser(startUrl);
    if (!browserOpened) {
      (deps.warnBrowserNotOpened ?? warnBrowserNotOpened)();
    }
  }

  const waitArgs = ["node", "link", "wait-auth"];
  if (serviceUrl) waitArgs.push("--service-url", serviceUrl);
  if (options.renew) {
    // A renewal waits for a delegation other than the current one.
    const previousCid = start.delegationCid ?? readCurrentLinkDelegationCid(binaryPath, paths, deps);
    if (previousCid) waitArgs.push("--previous-cid", previousCid);
  }
  if (timeoutSecs !== undefined) waitArgs.push("--timeout", String(timeoutSecs));

  const waitRes = runNodeLinkTunnelCommand<RawNodeLinkWaitAuthReport>(binaryPath, waitArgs, paths, deps);
  if (waitRes.authorized !== true) {
    throw new CLIError(
      "LINK_APPROVAL_FAILED",
      "OpenKey approval for tinycloud.link was not completed.",
      ExitCode.AUTH_REQUIRED,
    );
  }

  const delegation = buildDelegationMetadata({
    delegationCid: waitRes.delegationCid,
    ownerDid: waitRes.ownerDid,
    delegationExpiresAt: waitRes.delegationExpiresAt,
    delegationStatus: waitRes.delegationStatus,
    nodeCode: waitRes.nodeCode ?? start.nodeCode,
  });

  return {
    authorized: true,
    alreadyApproved: false,
    linkName: resolvedLinkName,
    ...delegation,
    serviceUrl: waitRes.serviceUrl ?? start.serviceUrl ?? serviceUrl ?? null,
    browserOpened,
  };
}

/** The delegation CID `node link status` reports for the current link approval, if any. */
function readCurrentLinkDelegationCid(binaryPath: string, paths: LocalNodePaths, deps: RemoteDeps): string | undefined {
  const status = runNodeLinkTunnelCommand<RawNodeLinkReport>(binaryPath, ["node", "link", "status"], paths, deps);
  return typeof status.delegationCid === "string" && status.delegationCid.length > 0 ? status.delegationCid : undefined;
}

function persistApprovalMetadataInState(paths: LocalNodePaths, authResult: LinkAuthResult): void {
  const existing = readLocalNodeState(paths.stateFile);
  if (!existing) return;
  const hasLink = Boolean(existing.link);
  const hasTinyCloudRemote = existing.remote?.provider === "tinycloud-link";
  if (!hasLink && !hasTinyCloudRemote) return;

  const nextLink: LocalNodeLinkState | null | undefined = existing.link
    ? {
        ...existing.link,
        ...(authResult.linkName ? { linkName: authResult.linkName } : {}),
        ...(authResult.serviceUrl ? { serviceUrl: authResult.serviceUrl } : {}),
        ...(authResult.delegationCid ? { delegationCid: authResult.delegationCid } : {}),
        ...(authResult.ownerDid ? { ownerDid: authResult.ownerDid } : {}),
        ...(authResult.delegationExpiresAt ? { delegationExpiresAt: authResult.delegationExpiresAt } : {}),
        ...(authResult.delegationStatus ? { delegationStatus: authResult.delegationStatus } : {}),
        ...(authResult.nodeCode ? { nodeCode: authResult.nodeCode } : {}),
        updatedAt: new Date().toISOString(),
      }
    : existing.link;

  const nextRemote: LocalNodeRemoteState | null | undefined =
    existing.remote && existing.remote.provider === "tinycloud-link"
      ? {
          ...existing.remote,
          ...(authResult.linkName ? { linkName: authResult.linkName } : {}),
          ...(authResult.serviceUrl ? { serviceUrl: authResult.serviceUrl } : {}),
          ...(authResult.delegationCid ? { delegationCid: authResult.delegationCid } : {}),
          ...(authResult.ownerDid ? { ownerDid: authResult.ownerDid } : {}),
          ...(authResult.delegationExpiresAt ? { delegationExpiresAt: authResult.delegationExpiresAt } : {}),
          ...(authResult.delegationStatus ? { delegationStatus: authResult.delegationStatus } : {}),
          ...(authResult.nodeCode ? { nodeCode: authResult.nodeCode } : {}),
        }
      : existing.remote;

  writeLocalNodeState(paths.stateFile, {
    ...existing,
    ...(nextLink !== undefined ? { link: nextLink } : {}),
    ...(nextRemote !== undefined ? { remote: nextRemote } : {}),
    updatedAt: new Date().toISOString(),
  });
}

export async function authLinkAccess(options: {
  readonly linkName?: string;
  readonly serviceUrl?: string;
  readonly days?: number | string;
  readonly renew?: boolean;
  readonly noOpen?: boolean;
  readonly open?: boolean;
  readonly timeoutSecs?: number | string;
  readonly nodeBin?: string;
  readonly restart?: boolean;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkAuthResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const result = await ensureTinyCloudLinkApproval({ ...options, paths, deps });
  persistApprovalMetadataInState(paths, result);

  const state = readLocalNodeState(paths.stateFile);
  if (
    options.restart !== false &&
    (!result.alreadyApproved || options.renew) &&
    (state?.link?.enabled || state?.remote?.provider === "tinycloud-link")
  ) {
    const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
    await restartRunningNodeIfNeeded(paths, binaryPath, deps);
  }
  return result;
}

export async function revokeLinkAccess(options: {
  readonly serviceUrl?: string;
  readonly nodeBin?: string;
  readonly restart?: boolean;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkRevokeResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const serviceUrl = validateOptionalServiceUrl(options.serviceUrl);

  const subargs = ["node", "link", "revoke"];
  if (serviceUrl) subargs.push("--service-url", serviceUrl);

  const raw = runNodeLinkTunnelCommand<RawNodeLinkRevokeReport>(binaryPath, subargs, paths, deps);
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote?.provider === "tinycloud-link") {
    updateRemoteState(paths, null, null);
  } else {
    updateLinkState(paths, null);
  }
  if (options.restart !== false && (state?.link?.enabled || state?.remote?.provider === "tinycloud-link")) {
    await restartRunningNodeIfNeeded(paths, binaryPath, deps);
  }
  return {
    revoked: true,
    enabled: false,
    linkName: null,
    localUrl: null,
    certNotAfter: null,
    serviceUrl: raw.serviceUrl ?? serviceUrl ?? null,
    bind: null,
    delegationCid: raw.delegationCid ?? null,
    ownerDid: null,
    delegationExpiresAt: null,
    delegationStatus: "missing",
    delegationDaysRemaining: null,
    nodeCode: raw.nodeCode ?? null,
    nodeDid: raw.nodeDid ?? null,
    linkListener: "disabled",
  };
}

export async function enableLinkLanHttps(options: {
  readonly name?: string;
  readonly serviceUrl?: string;
  readonly bind?: string;
  readonly days?: number | string;
  readonly noOpen?: boolean;
  readonly timeoutSecs?: number | string;
  readonly skipAuth?: boolean;
  readonly nodeBin?: string;
  readonly restart?: boolean;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const name = validateOptionalLinkName(options.name);
  const serviceUrl = validateOptionalServiceUrl(options.serviceUrl);
  const bind = options.bind !== undefined ? assertCleanValue(options.bind, "--bind") : undefined;
  const days = options.days !== undefined ? validateLinkDays(options.days) : undefined;

  let authResult: LinkAuthResult | undefined;
  if (!options.skipAuth) {
    authResult = await ensureTinyCloudLinkApproval({
      linkName: name,
      serviceUrl,
      days,
      noOpen: options.noOpen,
      timeoutSecs: options.timeoutSecs,
      nodeBin: binaryPath,
      paths,
      deps,
    });
  }

  const subargs = ["node", "link", "enable"];
  if (name) subargs.push(name);
  if (serviceUrl) subargs.push("--service-url", serviceUrl);
  if (bind) subargs.push("--bind", bind);

  const raw = runNodeLinkTunnelCommand<RawNodeLinkReport>(binaryPath, subargs, paths, deps);
  const mergedRaw: RawNodeLinkReport = authResult
    ? {
        ...raw,
        delegationCid: raw.delegationCid ?? authResult.delegationCid,
        ownerDid: raw.ownerDid ?? authResult.ownerDid,
        delegationExpiresAt: raw.delegationExpiresAt ?? authResult.delegationExpiresAt,
        delegationStatus: raw.delegationStatus ?? authResult.delegationStatus,
        delegationDaysRemaining: raw.delegationDaysRemaining ?? authResult.delegationDaysRemaining,
        nodeCode: raw.nodeCode ?? authResult.nodeCode,
      }
    : raw;
  updateLinkState(paths, toStoredLinkState(mergedRaw, authResult));

  if (options.restart !== false) {
    const restarted = await restartRunningNodeIfNeeded(paths, binaryPath, deps);
    if (restarted) {
      const refreshed = runNodeLinkTunnelCommand<RawNodeLinkReport>(binaryPath, ["node", "link", "status"], paths, deps);
      return toLinkStatusResult(
        authResult
          ? {
              ...refreshed,
              delegationCid: refreshed.delegationCid ?? authResult.delegationCid,
              ownerDid: refreshed.ownerDid ?? authResult.ownerDid,
              delegationExpiresAt: refreshed.delegationExpiresAt ?? authResult.delegationExpiresAt,
              delegationStatus: refreshed.delegationStatus ?? authResult.delegationStatus,
              delegationDaysRemaining: refreshed.delegationDaysRemaining ?? authResult.delegationDaysRemaining,
              nodeCode: refreshed.nodeCode ?? authResult.nodeCode,
            }
          : refreshed,
      );
    }
  }
  return toLinkStatusResult(mergedRaw);
}

export async function disableLinkLanHttps(options: {
  readonly nodeBin?: string;
  readonly restart?: boolean;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);

  const raw = runNodeLinkTunnelCommand<RawNodeLinkReport>(binaryPath, ["node", "link", "disable"], paths, deps);
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote?.provider === "tinycloud-link") {
    updateRemoteState(paths, null, null);
  } else {
    updateLinkState(paths, null);
  }
  if (options.restart !== false) {
    await restartRunningNodeIfNeeded(paths, binaryPath, deps);
  }
  return toLinkStatusResult(raw);
}

export async function getLinkLanStatus(options: {
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const state = readLocalNodeState(paths.stateFile);

  try {
    if (!existsSync(paths.configFile) || !existsSync(paths.envFile)) {
      return toLinkStatusResult({ enabled: false, linkListener: "disabled" });
    }
    const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
    const raw = runNodeLinkTunnelCommand<RawNodeLinkReport>(binaryPath, ["node", "link", "status"], paths, deps);
    return toLinkStatusResult(raw);
  } catch {
    const link = state?.link;
    if (!link?.enabled) {
      return toLinkStatusResult({ enabled: false, linkListener: "disabled" });
    }
    return toLinkStatusResult({
      enabled: true,
      linkName: link.linkName ?? null,
      localUrl: link.localUrl ?? null,
      certNotAfter: link.certNotAfter ?? null,
      serviceUrl: link.serviceUrl ?? null,
      bind: link.bind ?? null,
      delegationCid: link.delegationCid ?? null,
      ownerDid: link.ownerDid ?? null,
      delegationExpiresAt: link.delegationExpiresAt ?? null,
      delegationStatus: link.delegationExpiresAt ? null : (link.delegationStatus ?? null),
      nodeCode: link.nodeCode ?? null,
      linkListener: "stopped",
    });
  }
}

export async function renewLinkLanCert(options: {
  readonly nodeBin?: string;
  readonly restart?: boolean;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);

  const raw = runNodeLinkTunnelCommand<RawNodeLinkReport>(binaryPath, ["node", "link", "renew"], paths, deps);
  const prevLink = readLocalNodeState(paths.stateFile)?.link;
  updateLinkState(
    paths,
    toStoredLinkState({
      ...raw,
      delegationCid: raw.delegationCid ?? prevLink?.delegationCid,
      ownerDid: raw.ownerDid ?? prevLink?.ownerDid,
      delegationExpiresAt: raw.delegationExpiresAt ?? prevLink?.delegationExpiresAt,
      delegationStatus: raw.delegationStatus ?? prevLink?.delegationStatus,
      nodeCode: raw.nodeCode ?? prevLink?.nodeCode,
    }),
  );

  if (options.restart !== false) {
    const restarted = await restartRunningNodeIfNeeded(paths, binaryPath, deps);
    if (restarted) {
      const refreshed = runNodeLinkTunnelCommand<RawNodeLinkReport>(binaryPath, ["node", "link", "status"], paths, deps);
      return toLinkStatusResult(refreshed);
    }
  }
  return toLinkStatusResult(raw);
}

export async function enableTinyCloudLinkRemote(options: {
  readonly port?: number;
  readonly linkName?: string;
  readonly serviceUrl?: string;
  readonly bind?: string;
  readonly linkDays?: number | string;
  readonly days?: number | string;
  readonly noOpen?: boolean;
  readonly timeoutSecs?: number | string;
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const existingState = readLocalNodeState(paths.stateFile);
  if (existingState?.remote && existingState.remote.provider !== "tinycloud-link") {
    await disableRemoteAccess({ paths, deps });
  }

  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const port = validateLocalPort(options.port ?? existingState?.port ?? NODE_SERVICE_DEFAULT_PORT);
  const target = `http://127.0.0.1:${port}`;
  const linkName = validateOptionalLinkName(options.linkName);
  const serviceUrl = validateOptionalServiceUrl(options.serviceUrl);
  const rawDays = options.linkDays ?? options.days;
  const days = rawDays !== undefined ? validateLinkDays(rawDays) : undefined;

  const authResult = await ensureTinyCloudLinkApproval({
    linkName,
    serviceUrl,
    days,
    noOpen: options.noOpen,
    timeoutSecs: options.timeoutSecs,
    nodeBin: binaryPath,
    paths,
    deps,
  });

  const linkResult = await enableLinkLanHttps({
    name: linkName,
    serviceUrl,
    bind: options.bind,
    nodeBin: binaryPath,
    restart: false,
    skipAuth: true,
    paths,
    deps,
  });

  const tunnelArgs = ["node", "tunnel", "enable"];
  if (serviceUrl) tunnelArgs.push("--service-url", serviceUrl);
  let tunnelReport = runNodeLinkTunnelCommand<RawNodeTunnelReport>(binaryPath, tunnelArgs, paths, deps);

  const remoteUrl =
    tunnelReport.remoteUrl ??
    (linkResult.linkName ? `https://${linkResult.linkName}.tinycloud.link` : "");

  const delegation = buildDelegationMetadata({
    delegationCid: tunnelReport.delegationCid ?? linkResult.delegationCid ?? authResult.delegationCid,
    ownerDid: tunnelReport.ownerDid ?? linkResult.ownerDid ?? authResult.ownerDid,
    delegationExpiresAt:
      tunnelReport.delegationExpiresAt ?? linkResult.delegationExpiresAt ?? authResult.delegationExpiresAt,
    delegationStatus:
      tunnelReport.delegationStatus ?? linkResult.delegationStatus ?? authResult.delegationStatus,
    delegationDaysRemaining:
      tunnelReport.delegationDaysRemaining ??
      linkResult.delegationDaysRemaining ??
      authResult.delegationDaysRemaining,
    nodeCode: tunnelReport.nodeCode ?? linkResult.nodeCode ?? authResult.nodeCode,
  });

  const remoteRecord: LocalNodeRemoteState = {
    provider: "tinycloud-link",
    mode: "tinycloud-link",
    url: remoteUrl,
    target,
    ...(linkResult.linkName ? { linkName: linkResult.linkName } : {}),
    ...(linkResult.localUrl ? { lanUrl: linkResult.localUrl } : {}),
    ...(linkResult.certNotAfter ? { certNotAfter: linkResult.certNotAfter } : {}),
    ...(serviceUrl ?? linkResult.serviceUrl ? { serviceUrl: serviceUrl ?? linkResult.serviceUrl ?? undefined } : {}),
    ...(linkResult.bind ? { bind: linkResult.bind } : {}),
    ...(delegation.delegationCid ? { delegationCid: delegation.delegationCid } : {}),
    ...(delegation.ownerDid ? { ownerDid: delegation.ownerDid } : {}),
    ...(delegation.delegationExpiresAt ? { delegationExpiresAt: delegation.delegationExpiresAt } : {}),
    ...(delegation.delegationStatus ? { delegationStatus: delegation.delegationStatus } : {}),
    ...(delegation.nodeCode ? { nodeCode: delegation.nodeCode } : {}),
    enabledAt: new Date().toISOString(),
  };
  const updatedLinkState: LocalNodeLinkState = {
    enabled: linkResult.enabled,
    ...(linkResult.linkName ? { linkName: linkResult.linkName } : {}),
    ...(linkResult.localUrl ? { localUrl: linkResult.localUrl } : {}),
    ...(linkResult.certNotAfter ? { certNotAfter: linkResult.certNotAfter } : {}),
    ...(linkResult.serviceUrl ? { serviceUrl: linkResult.serviceUrl } : {}),
    ...(linkResult.bind ? { bind: linkResult.bind } : {}),
    ...(delegation.delegationCid ? { delegationCid: delegation.delegationCid } : {}),
    ...(delegation.ownerDid ? { ownerDid: delegation.ownerDid } : {}),
    ...(delegation.delegationExpiresAt ? { delegationExpiresAt: delegation.delegationExpiresAt } : {}),
    ...(delegation.delegationStatus ? { delegationStatus: delegation.delegationStatus } : {}),
    ...(delegation.nodeCode ? { nodeCode: delegation.nodeCode } : {}),
    updatedAt: new Date().toISOString(),
  };
  updateRemoteState(paths, remoteRecord, updatedLinkState);

  const restarted = await restartRunningNodeIfNeeded(paths, binaryPath, deps);
  if (restarted) {
    const deadline = Date.now() + (deps.waitForTunnelMs ?? 3_000);
    for (;;) {
      tunnelReport = runNodeLinkTunnelCommand<RawNodeTunnelReport>(binaryPath, ["node", "tunnel", "status"], paths, deps);
      if (tunnelReport.connected || Date.now() >= deadline) {
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  const finalDelegation = buildDelegationMetadata({
    delegationCid: tunnelReport.delegationCid ?? delegation.delegationCid,
    ownerDid: tunnelReport.ownerDid ?? delegation.ownerDid,
    delegationExpiresAt: tunnelReport.delegationExpiresAt ?? delegation.delegationExpiresAt,
    delegationStatus: tunnelReport.delegationStatus ?? delegation.delegationStatus,
    delegationDaysRemaining: tunnelReport.delegationDaysRemaining ?? delegation.delegationDaysRemaining,
    nodeCode: tunnelReport.nodeCode ?? delegation.nodeCode,
  });

  return {
    enabled: true,
    active: Boolean(tunnelReport.connected),
    connected: Boolean(tunnelReport.connected),
    provider: "tinycloud-link",
    mode: "tinycloud-link",
    url: tunnelReport.remoteUrl ?? remoteUrl,
    target,
    lanUrl: linkResult.localUrl,
    linkName: linkResult.linkName,
    certNotAfter: linkResult.certNotAfter,
    serviceUrl: tunnelReport.serviceUrl ?? serviceUrl ?? linkResult.serviceUrl,
    lastError: tunnelReport.lastError ?? null,
    ...finalDelegation,
  };
}

export async function enableTailscaleRemote(options: {
  readonly port?: number;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const paths = options.paths ?? resolveLocalNodePaths();
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote && state.remote.provider !== "tailscale") {
    await disableRemoteAccess({ paths, deps });
  }
  const port = options.port ?? state?.port ?? NODE_SERVICE_DEFAULT_PORT;
  const target = `http://127.0.0.1:${port}`;
  const run = deps.run ?? defaultCommandRunner;

  const tsBin = findTailscaleBinary(platform, env);
  if (!tsBin) {
    throw new CLIError(
      "TAILSCALE_NOT_FOUND",
      "Tailscale CLI not found on this machine.",
      ExitCode.NOT_FOUND,
      { hint: "Install Tailscale (https://tailscale.com/download) and run `tailscale up` first." },
    );
  }

  const statusRes = run([tsBin, "status", "--json"]);
  if (statusRes.status !== 0) {
    throw new CLIError(
      "TAILSCALE_NOT_READY",
      `Tailscale is not ready: ${(statusRes.stderr || statusRes.stdout || `exit ${statusRes.status}`).trim()}`,
      ExitCode.ERROR,
      { hint: "Start Tailscale and authenticate with `tailscale up`." },
    );
  }

  let parsedStatus: {
    BackendState?: unknown;
    Self?: { DNSName?: unknown };
    CertDomains?: unknown;
  };
  try {
    parsedStatus = JSON.parse(statusRes.stdout ?? "{}");
  } catch {
    throw new CLIError("TAILSCALE_NOT_READY", "Unable to parse `tailscale status --json` output.", ExitCode.ERROR);
  }

  if (parsedStatus.BackendState !== "Running") {
    throw new CLIError(
      "TAILSCALE_NOT_READY",
      `Tailscale backend state is ${String(parsedStatus.BackendState ?? "unknown")} (expected Running).`,
      ExitCode.ERROR,
      { hint: "Run: tailscale up" },
    );
  }

  const rawDns = typeof parsedStatus.Self?.DNSName === "string" ? parsedStatus.Self.DNSName : "";
  const dnsName = rawDns.replace(/\.+$/, "");
  if (!dnsName) {
    throw new CLIError(
      "TAILSCALE_MAGICDNS_REQUIRED",
      "Tailscale Self.DNSName is empty; MagicDNS must be enabled to serve tailnet HTTPS.",
      ExitCode.ERROR,
      { hint: "Enable MagicDNS and HTTPS certificates in your Tailscale admin console DNS settings." },
    );
  }

  const certDomains = Array.isArray(parsedStatus.CertDomains) ? parsedStatus.CertDomains : [];
  if (certDomains.length === 0) {
    throw new CLIError(
      "TAILSCALE_HTTPS_REQUIRED",
      "Tailscale HTTPS certificates are not enabled on this tailnet.",
      ExitCode.ERROR,
      { hint: "Enable MagicDNS and HTTPS Certificates in Tailscale Admin -> DNS settings." },
    );
  }

  // Strictly use `tailscale serve --bg` (private tailnet only; NEVER `tailscale funnel`).
  const serveRes = run([tsBin, "serve", "--bg", target]);
  if (serveRes.status !== 0) {
    const msg = (serveRes.stderr || serveRes.stdout || `exit ${serveRes.status}`).trim();
    if (/operator|permission|access denied/i.test(msg)) {
      throw new CLIError(
        "TAILSCALE_OPERATOR_REQUIRED",
        `Tailscale denied permission to configure serve: ${msg}`,
        ExitCode.PERMISSION_DENIED,
        { hint: `Run: sudo tailscale set --operator=${env.USER || "$USER"}` },
      );
    }
    throw new CLIError("TAILSCALE_SERVE_FAILED", `tailscale serve failed: ${msg}`, ExitCode.ERROR);
  }

  const serveStatusRes = run([tsBin, "serve", "status", "--json"]);
  if (serveStatusRes.status !== 0 || !parseTailscaleServeTargets(serveStatusRes.stdout ?? "").includes(`127.0.0.1:${port}`)) {
    throw new CLIError(
      "TAILSCALE_SERVE_FAILED",
      `tailscale serve status did not confirm proxy to ${target}.`,
      ExitCode.ERROR,
    );
  }

  const url = `https://${dnsName}`;
  updateRemoteState(paths, {
    provider: "tailscale",
    mode: "tailscale-serve",
    url,
    target,
    enabledAt: new Date().toISOString(),
  });

  return {
    enabled: true,
    active: true,
    provider: "tailscale",
    mode: "tailscale-serve",
    url,
    target,
  };
}

export async function enableCloudflareRemote(options: {
  readonly port?: number;
  readonly tunnelName?: string;
  readonly hostname?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const env = deps.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths();
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote && state.remote.provider !== "cloudflare") {
    await disableRemoteAccess({ paths, deps });
  }
  const port = validateLocalPort(options.port ?? state?.port ?? NODE_SERVICE_DEFAULT_PORT);
  const target = `http://127.0.0.1:${port}`;
  const run = deps.run ?? defaultCommandRunner;

  if (options.tunnelName) {
    const tunnelName = assertCleanValue(options.tunnelName, "--tunnel-name");
    const yaml = renderCloudflaredConfigYaml({
      tunnelName,
      hostname: options.hostname,
      port,
    });

    const cfBin = findCloudflaredBinary(env);
    if (!cfBin) {
      throw new CLIError(
        "CLOUDFLARED_NOT_FOUND",
        "cloudflared CLI is not installed on this machine.",
        ExitCode.NOT_FOUND,
        {
          hint: "Install cloudflared first (macOS: `brew install cloudflared`; Linux: install from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).",
        },
      );
    }

    const infoRes = run([cfBin, "tunnel", "info", tunnelName]);
    if (infoRes.status !== 0) {
      throw new CLIError(
        "CLOUDFLARE_TUNNEL_NOT_FOUND",
        `Cloudflare tunnel "${tunnelName}" was not found or cloudflared is not logged in.`,
        ExitCode.NOT_FOUND,
        { hint: `Run: cloudflared tunnel login && cloudflared tunnel create ${tunnelName}` },
      );
    }

    stopRemotePid(paths.remotePidFile, deps);
    ensurePrivateLogFile(paths.logsDir, paths.remoteLog, paths.osHome);
    assertNoSymlinkPath(paths.remoteDir, paths.root);
    assertNoSymlinkPath(paths.cloudflaredConfig, paths.remoteDir);
    writePrivateFileAtomic(paths.cloudflaredConfig, yaml, 0o600);

    const spawnCf = deps.spawnCloudflared ?? defaultSpawnCloudflared;
    const { pid } = spawnCf({
      binaryPath: cfBin,
      args: ["tunnel", "--no-autoupdate", "--config", paths.cloudflaredConfig, "run", tunnelName],
      cwd: paths.remoteDir,
      logFile: paths.remoteLog,
    });
    if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) {
      writePrivateFileAtomic(
        paths.remotePidFile,
        JSON.stringify({ pid, startedAt: new Date().toISOString(), provider: "cloudflare", mode: "cloudflared-named" } satisfies RemotePidRecord, null, 2) + "\n",
        0o600,
      );
    }

    const url = options.hostname ? `https://${options.hostname}` : `tunnel://${tunnelName}`;
    updateRemoteState(paths, {
      provider: "cloudflare",
      mode: "cloudflared-named",
      url,
      target,
      tunnelName,
      ...(options.hostname ? { hostname: options.hostname } : {}),
      enabledAt: new Date().toISOString(),
    });

    return {
      enabled: true,
      active: true,
      provider: "cloudflare",
      mode: "cloudflared-named",
      url,
      target,
      pid: pid ?? null,
    };
  }

  const cfBin = findCloudflaredBinary(env);
  if (!cfBin) {
    throw new CLIError(
      "CLOUDFLARED_NOT_FOUND",
      "cloudflared CLI is not installed on this machine.",
      ExitCode.NOT_FOUND,
      {
        hint: "Install cloudflared first (macOS: `brew install cloudflared`; Linux: install from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).",
      },
    );
  }

  stopRemotePid(paths.remotePidFile, deps);
  ensurePrivateLogFile(paths.logsDir, paths.remoteLog, paths.osHome);

  // Quick tunnel: ephemeral trycloudflare.com URL parsed from newly appended log bytes.
  const startOffset = existsSync(paths.remoteLog) ? statSync(paths.remoteLog).size : 0;
  const isAlive = deps.isPidAlive ?? defaultIsPidAlive;
  const spawnCf = deps.spawnCloudflared ?? defaultSpawnCloudflared;
  const { pid } = spawnCf({
    binaryPath: cfBin,
    args: ["tunnel", "--no-autoupdate", "--url", target],
    cwd: paths.remoteDir,
    logFile: paths.remoteLog,
  });
  if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) {
    writePrivateFileAtomic(
      paths.remotePidFile,
      JSON.stringify({ pid, startedAt: new Date().toISOString(), provider: "cloudflare", mode: "cloudflared-quick" } satisfies RemotePidRecord, null, 2) + "\n",
      0o600,
    );
  }

  const deadline = Date.now() + (deps.quickTunnelTimeoutMs ?? 20_000);
  let url: string | null = null;
  while (Date.now() < deadline) {
    try {
      const raw = readFileSync(paths.remoteLog);
      const slice = raw.length < startOffset ? raw : raw.subarray(startOffset);
      const match = TRYCLOUDFLARE_URL_RE.exec(slice.toString("utf8"));
      if (match) {
        url = match[0];
        break;
      }
    } catch {
      // Wait for cloudflared to write log.
    }
    if (typeof pid === "number" && Number.isInteger(pid) && pid > 0 && !isAlive(pid)) {
      stopRemotePid(paths.remotePidFile, deps);
      throw new CLIError(
        "CLOUDFLARE_QUICK_TUNNEL_FAILED",
        "cloudflared quick tunnel exited before emitting a https://<slug>.trycloudflare.com URL.",
        ExitCode.NODE_ERROR,
      );
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  if (!url) {
    stopRemotePid(paths.remotePidFile, deps);
    throw new CLIError(
      "CLOUDFLARE_QUICK_TUNNEL_TIMEOUT",
      "cloudflared quick tunnel did not emit a https://<slug>.trycloudflare.com URL in time.",
      ExitCode.NODE_ERROR,
    );
  }

  updateRemoteState(paths, {
    provider: "cloudflare",
    mode: "cloudflared-quick",
    url,
    target,
    enabledAt: new Date().toISOString(),
  });

  return {
    enabled: true,
    active: true,
    provider: "cloudflare",
    mode: "cloudflared-quick",
    url,
    target,
    pid: pid ?? null,
    warning: "Quick tunnel URLs are ephemeral and change on restart. Protect this URL behind Cloudflare Access or a named tunnel.",
  };
}

export async function enableRemoteAccess(options: {
  readonly provider: RemoteProvider;
  readonly port?: number;
  readonly tunnelName?: string;
  readonly hostname?: string;
  readonly linkName?: string;
  readonly serviceUrl?: string;
  readonly bind?: string;
  readonly linkDays?: number | string;
  readonly days?: number | string;
  readonly noOpen?: boolean;
  readonly timeoutSecs?: number | string;
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
}): Promise<RemoteStatusResult> {
  const provider = normalizeRemoteProvider(options.provider);
  if (provider === "tailscale") {
    return enableTailscaleRemote(options);
  }
  if (provider === "cloudflare") {
    return enableCloudflareRemote(options);
  }
  return enableTinyCloudLinkRemote(options);
}

export async function disableRemoteAccess(options: {
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const run = deps.run ?? defaultCommandRunner;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const env = deps.env ?? process.env;

  stopRemotePid(paths.remotePidFile, deps);

  if (state?.remote?.provider === "tailscale") {
    const tsBin = findTailscaleBinary(platform, env);
    if (tsBin) {
      run([tsBin, "serve", "--https=443", "off"]);
    }
  } else if (state?.remote?.provider === "tinycloud-link") {
    if (existsSync(paths.configFile) && existsSync(paths.envFile)) {
      const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
      runNodeLinkTunnelCommand<RawNodeTunnelReport>(binaryPath, ["node", "tunnel", "disable"], paths, deps);
      updateRemoteState(paths, null);
      await restartRunningNodeIfNeeded(paths, binaryPath, deps);
      return {
        enabled: false,
        active: false,
        provider: null,
        mode: null,
        url: null,
        target: null,
      };
    }
  }

  updateRemoteState(paths, null);
  return {
    enabled: false,
    active: false,
    provider: null,
    mode: null,
    url: null,
    target: null,
  };
}

export async function getRemoteAccessStatus(options: {
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const remote = state?.remote;
  if (!remote) {
    return {
      enabled: false,
      active: false,
      provider: null,
      mode: null,
      url: null,
      target: null,
    };
  }

  const run = deps.run ?? defaultCommandRunner;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const env = deps.env ?? process.env;

  if (remote.provider === "tinycloud-link") {
    let connected = false;
    let remoteUrl = remote.url;
    let serviceUrl = remote.serviceUrl ?? null;
    let lastError: string | null = null;
    let tunnelReport: RawNodeTunnelReport | undefined;

    if (existsSync(paths.configFile) && existsSync(paths.envFile)) {
      try {
        const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
        tunnelReport = runNodeLinkTunnelCommand<RawNodeTunnelReport>(
          binaryPath,
          ["node", "tunnel", "status"],
          paths,
          deps,
        );
        connected = Boolean(tunnelReport.connected);
        if (tunnelReport.remoteUrl) remoteUrl = tunnelReport.remoteUrl;
        if (tunnelReport.serviceUrl) serviceUrl = tunnelReport.serviceUrl;
        lastError = tunnelReport.lastError ?? null;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    const storedExpiry = tunnelReport?.delegationExpiresAt ?? remote.delegationExpiresAt ?? state?.link?.delegationExpiresAt;
    const delegation = buildDelegationMetadata({
      delegationCid: tunnelReport?.delegationCid ?? remote.delegationCid ?? state?.link?.delegationCid,
      ownerDid: tunnelReport?.ownerDid ?? remote.ownerDid ?? state?.link?.ownerDid,
      delegationExpiresAt: storedExpiry,
      delegationStatus:
        tunnelReport?.delegationStatus ?? (storedExpiry ? null : (remote.delegationStatus ?? state?.link?.delegationStatus)),
      delegationDaysRemaining: tunnelReport?.delegationDaysRemaining,
      nodeCode: tunnelReport?.nodeCode ?? remote.nodeCode ?? state?.link?.nodeCode,
    });

    return {
      enabled: true,
      active: connected,
      connected,
      provider: "tinycloud-link",
      mode: "tinycloud-link",
      url: remoteUrl,
      target: remote.target,
      lanUrl: remote.lanUrl ?? state?.link?.localUrl ?? null,
      linkName: remote.linkName ?? state?.link?.linkName ?? null,
      certNotAfter: remote.certNotAfter ?? state?.link?.certNotAfter ?? null,
      serviceUrl,
      lastError,
      ...delegation,
    };
  }

  if (remote.provider === "tailscale") {
    const tsBin = findTailscaleBinary(platform, env);
    let active = false;
    if (tsBin) {
      const res = run([tsBin, "serve", "status", "--json"]);
      active = res.status === 0 && (res.stdout ?? "").includes(remote.target.replace(/^https?:\/\//, ""));
    }
    return {
      enabled: true,
      active,
      provider: "tailscale",
      mode: remote.mode,
      url: remote.url,
      target: remote.target,
    };
  }

  const pidRecord = readRemotePid(paths.remotePidFile);
  const isAlive = deps.isPidAlive ?? defaultIsPidAlive;
  const readCmd = deps.readPidCmdline ?? defaultReadPidCmdline;
  const active = Boolean(pidRecord && isAlive(pidRecord.pid) && readCmd(pidRecord.pid)?.includes("cloudflared"));
  return {
    enabled: true,
    active,
    provider: "cloudflare",
    mode: remote.mode,
    url: remote.url,
    target: remote.target,
    pid: active && pidRecord ? pidRecord.pid : null,
  };
}
