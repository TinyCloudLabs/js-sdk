import { spawn, spawnSync } from "node:child_process";
import { closeSync, constants as fsConstants, existsSync, lstatSync, openSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import {
  findNodeBinary,
  isExecutableFile,
  isProcessRunning,
  readLocalNodeRemoteState,
  resolveLocalNodePaths,
  validateLocalPort,
  waitForNodeReady,
  writeLocalNodeRemoteState,
  writePrivateFileAtomic,
  type LocalNodePaths,
  type LocalNodeRemoteState,
} from "./local-node.js";
import {
  disableLink,
  disableTunnel,
  enableLink,
  enableTunnel,
  getLinkStatus,
  getServiceStatus,
  getTunnelStatus,
  nodeLocalUrl,
  renewLink,
  restartService,
  validateServiceUrl,
  type NodeControlOptions,
  type NodeExec,
  type NodeLinkReport,
  type NodeTunnelReport,
} from "./node-control.js";
import { NODE_SERVICE_DEFAULT_PORT } from "./node-release.js";
import {
  assertCleanValue,
  assertNoSymlinkPath,
  defaultCommandRunner,
  ensurePrivateLogFile,
  type ServiceCommandRunner,
  type ServicePlatform,
} from "./watch-service.js";

export type RemoteProvider = "tailscale" | "cloudflare" | "tinycloud-link";

export interface RemoteDeps {
  readonly platform?: ServicePlatform;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly run?: ServiceCommandRunner;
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
  /** `tinycloud-node` executable to delegate link/tunnel/service actions to. */
  readonly nodeBin?: string;
  /** Runner for `tinycloud-node` invocations. */
  readonly nodeExec?: NodeExec;
  /** Readiness wait after a restart. */
  readonly waitReady?: typeof waitForNodeReady;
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
}

export interface LinkStatusResult {
  readonly enabled: boolean;
  readonly linkName: string | null;
  readonly localUrl: string | null;
  readonly certNotAfter: string | null;
  readonly serviceUrl: string | null;
  readonly bind: string | null;
  readonly sequence?: number | null;
  readonly linkListener: "disabled" | "stopped" | "running";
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

const DISABLED_REMOTE: RemoteStatusResult = {
  enabled: false,
  active: false,
  provider: null,
  mode: null,
  url: null,
  target: null,
};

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

function defaultReadPidCmdline(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (process.platform === "linux") {
    try {
      return readFileSync(`/proc/${pid}/cmdline`).toString("utf8").replace(/\0+/g, " ").trim();
    } catch {
      return null;
    }
  }
  const res = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
  return res.status === 0 ? (res.stdout ?? "").trim() : null;
}

/** Locate `tinycloud-node` for delegated control actions. */
export function resolveNodeControl(paths: LocalNodePaths, deps: RemoteDeps = {}, explicitNodeBin?: string): NodeControlOptions {
  const found = findNodeBinary({
    explicitPath: explicitNodeBin ?? deps.nodeBin,
    env: deps.env,
    paths,
    homeDir: paths.osHome,
  });
  if (!found) {
    throw new CLIError(
      "NODE_BINARY_NOT_FOUND",
      "Could not locate the `tinycloud-node` binary.",
      ExitCode.NOT_FOUND,
      { hint: "Run `tinycloud node install` (or `tinycloud setup`), install it with Homebrew (`brew install tinycloudlabs/tap/tinycloud`), or pass `--node-bin <path>`." },
    );
  }
  return { binary: found.path, env: deps.env, exec: deps.nodeExec };
}

/** Loopback port the installed node serves on, or the default when no node is found. */
function resolveLocalPort(paths: LocalNodePaths, deps: RemoteDeps, explicit?: number): number {
  if (explicit !== undefined) return validateLocalPort(explicit);
  try {
    return getServiceStatus(resolveNodeControl(paths, deps)).publicApi.port;
  } catch {
    return NODE_SERVICE_DEFAULT_PORT;
  }
}

/** Restart the node through its own service manager when it is running, then wait for readiness. */
export async function restartRunningNodeIfNeeded(ctl: NodeControlOptions, deps: RemoteDeps = {}): Promise<boolean> {
  const status = getServiceStatus(ctl);
  if (status.state !== "running" && status.state !== "starting") return false;
  const restarted = restartService(ctl);
  const wait = deps.waitReady ?? waitForNodeReady;
  await wait(nodeLocalUrl(restarted), { timeoutMs: 15_000 });
  return true;
}

function toLinkStatusResult(raw: NodeLinkReport): LinkStatusResult {
  return {
    enabled: Boolean(raw.enabled),
    linkName: raw.linkName ?? null,
    localUrl: raw.localUrl ?? null,
    certNotAfter: raw.certNotAfter ?? null,
    serviceUrl: raw.serviceUrl ?? null,
    bind: raw.bind ?? null,
    ...(raw.sequence !== undefined ? { sequence: raw.sequence } : {}),
    linkListener: raw.linkListener ?? (raw.enabled ? "stopped" : "disabled"),
  };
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
  const isAlive = deps.isPidAlive ?? isProcessRunning;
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

function parseTailscaleServeTargets(stdout: string): string {
  return stdout;
}

export async function enableLinkLanHttps(options: {
  readonly name?: string;
  readonly serviceUrl?: string;
  readonly bind?: string;
  readonly nodeBin?: string;
  readonly restart?: boolean;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
  const ctl = resolveNodeControl(paths, deps, options.nodeBin);
  const raw = enableLink({ ...ctl, name: options.name, serviceUrl: options.serviceUrl, bind: options.bind });
  if (options.restart !== false && (await restartRunningNodeIfNeeded(ctl, deps))) {
    return toLinkStatusResult(getLinkStatus(ctl));
  }
  return toLinkStatusResult(raw);
}

export async function disableLinkLanHttps(options: {
  readonly nodeBin?: string;
  readonly restart?: boolean;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
  const ctl = resolveNodeControl(paths, deps, options.nodeBin);
  const remote = readLocalNodeRemoteState(paths);
  if (remote?.provider === "tinycloud-link") {
    // The tunnel rides on the link name; take it down with the claim.
    disableTunnel(ctl);
    writeLocalNodeRemoteState(paths, null);
  }
  const raw = disableLink(ctl);
  if (options.restart !== false) {
    await restartRunningNodeIfNeeded(ctl, deps);
  }
  return toLinkStatusResult(raw);
}

export async function getLinkLanStatus(options: {
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
  return toLinkStatusResult(getLinkStatus(resolveNodeControl(paths, deps, options.nodeBin)));
}

export async function renewLinkLanCert(options: {
  readonly nodeBin?: string;
  readonly restart?: boolean;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<LinkStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
  const ctl = resolveNodeControl(paths, deps, options.nodeBin);
  const raw = renewLink(ctl);
  if (options.restart !== false && (await restartRunningNodeIfNeeded(ctl, deps))) {
    return toLinkStatusResult(getLinkStatus(ctl));
  }
  return toLinkStatusResult(raw);
}

export async function enableTinyCloudLinkRemote(options: {
  readonly port?: number;
  readonly linkName?: string;
  readonly serviceUrl?: string;
  readonly bind?: string;
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
  const existing = readLocalNodeRemoteState(paths);
  if (existing && existing.provider !== "tinycloud-link") {
    await disableRemoteAccess({ paths, deps, nodeBin: options.nodeBin });
  }

  const ctl = resolveNodeControl(paths, deps, options.nodeBin);
  const serviceUrl = options.serviceUrl !== undefined ? validateServiceUrl(options.serviceUrl) : undefined;
  const port = options.port !== undefined ? validateLocalPort(options.port) : getServiceStatus(ctl).publicApi.port;
  const target = `http://127.0.0.1:${port}`;

  // Keep an already-claimed name; claim a new one only when none is active.
  const current = getLinkStatus(ctl);
  const link = current.enabled && current.linkName && (options.linkName === undefined || options.linkName === current.linkName)
    ? current
    : enableLink({ ...ctl, name: options.linkName, serviceUrl, bind: options.bind });

  let tunnel: NodeTunnelReport = enableTunnel({ ...ctl, serviceUrl });
  const remoteUrl = tunnel.remoteUrl ?? (link.linkName ? `https://${link.linkName}.tinycloud.link` : "");

  writeLocalNodeRemoteState(paths, {
    provider: "tinycloud-link",
    mode: "tinycloud-link",
    url: remoteUrl,
    target,
    ...(link.linkName ? { linkName: link.linkName } : {}),
    ...(link.localUrl ? { lanUrl: link.localUrl } : {}),
    ...((serviceUrl ?? link.serviceUrl) ? { serviceUrl: serviceUrl ?? link.serviceUrl } : {}),
    enabledAt: new Date().toISOString(),
  });

  if (await restartRunningNodeIfNeeded(ctl, deps)) {
    const deadline = Date.now() + (deps.waitForTunnelMs ?? 3_000);
    for (;;) {
      tunnel = getTunnelStatus(ctl);
      if (tunnel.connected || Date.now() >= deadline) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  return {
    enabled: true,
    active: Boolean(tunnel.connected),
    connected: Boolean(tunnel.connected),
    provider: "tinycloud-link",
    mode: "tinycloud-link",
    url: tunnel.remoteUrl ?? remoteUrl,
    target,
    lanUrl: link.localUrl ?? null,
    linkName: link.linkName ?? null,
    certNotAfter: link.certNotAfter ?? null,
    serviceUrl: tunnel.serviceUrl ?? serviceUrl ?? link.serviceUrl ?? null,
    lastError: tunnel.lastError ?? null,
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
  const existing = readLocalNodeRemoteState(paths);
  if (existing && existing.provider !== "tailscale") {
    await disableRemoteAccess({ paths, deps });
  }
  const port = resolveLocalPort(paths, deps, options.port);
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
  writeLocalNodeRemoteState(paths, {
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
  const existing = readLocalNodeRemoteState(paths);
  if (existing && existing.provider !== "cloudflare") {
    await disableRemoteAccess({ paths, deps });
  }
  const port = resolveLocalPort(paths, deps, options.port);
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
    writeLocalNodeRemoteState(paths, {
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
  const isAlive = deps.isPidAlive ?? isProcessRunning;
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

  writeLocalNodeRemoteState(paths, {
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
  const paths = options.paths ?? resolveLocalNodePaths();
  const remote = readLocalNodeRemoteState(paths);
  const run = deps.run ?? defaultCommandRunner;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const env = deps.env ?? process.env;

  stopRemotePid(paths.remotePidFile, deps);

  if (remote?.provider === "tailscale") {
    const tsBin = findTailscaleBinary(platform, env);
    if (tsBin) {
      run([tsBin, "serve", "--https=443", "off"]);
    }
  } else if (remote?.provider === "tinycloud-link") {
    const ctl = resolveNodeControl(paths, deps, options.nodeBin);
    disableTunnel(ctl);
    writeLocalNodeRemoteState(paths, null);
    await restartRunningNodeIfNeeded(ctl, deps);
    return DISABLED_REMOTE;
  }

  writeLocalNodeRemoteState(paths, null);
  return DISABLED_REMOTE;
}

export async function getRemoteAccessStatus(options: {
  readonly nodeBin?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
  const remote = readLocalNodeRemoteState(paths);
  if (!remote) return DISABLED_REMOTE;

  const run = deps.run ?? defaultCommandRunner;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const env = deps.env ?? process.env;

  if (remote.provider === "tinycloud-link") {
    let connected = false;
    let remoteUrl = remote.url;
    let serviceUrl = remote.serviceUrl ?? null;
    let lastError: string | null = null;
    let link: NodeLinkReport | null = null;
    try {
      const ctl = resolveNodeControl(paths, deps, options.nodeBin);
      const tunnel = getTunnelStatus(ctl);
      connected = Boolean(tunnel.connected);
      if (tunnel.remoteUrl) remoteUrl = tunnel.remoteUrl;
      if (tunnel.serviceUrl) serviceUrl = tunnel.serviceUrl;
      lastError = tunnel.lastError ?? null;
      link = getLinkStatus(ctl);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    return {
      enabled: true,
      active: connected,
      connected,
      provider: "tinycloud-link",
      mode: "tinycloud-link",
      url: remoteUrl,
      target: remote.target,
      lanUrl: link?.localUrl ?? remote.lanUrl ?? null,
      linkName: link?.linkName ?? remote.linkName ?? null,
      certNotAfter: link?.certNotAfter ?? null,
      serviceUrl,
      lastError,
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
  const isAlive = deps.isPidAlive ?? isProcessRunning;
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
