import { spawn } from "node:child_process";
import { closeSync, constants as fsConstants, existsSync, lstatSync, openSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import {
  isExecutableFile,
  readLocalNodeState,
  resolveLocalNodePaths,
  validateLocalPort,
  writeLocalNodeState,
  writePrivateFileAtomic,
  type LocalNodePaths,
  type LocalNodeRemoteState,
} from "./local-node.js";
import { NODE_SERVICE_DEFAULT_PORT } from "./node-release.js";
import { defaultIsPidAlive, defaultReadPidCmdline } from "./node-service.js";
import {
  assertAbsoluteCleanPath,
  assertCleanValue,
  assertNoSymlinkPath,
  defaultCommandRunner,
  ensurePrivateLogFile,
  type ServiceCommandRunner,
  type ServicePlatform,
} from "./watch-service.js";

export type RemoteProvider = "tailscale" | "cloudflare";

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
}

export interface RemoteStatusResult {
  readonly enabled: boolean;
  readonly active: boolean;
  readonly provider: RemoteProvider | null;
  readonly mode: LocalNodeRemoteState["mode"] | null;
  readonly url: string | null;
  readonly target: string | null;
  /** Tailscale Serve HTTPS port of the node's address (tailscale only). */
  readonly httpsPort?: number;
  readonly pid?: number | null;
  readonly warning?: string;
}

/** Tailscale Serve's default HTTPS port. */
export const TAILSCALE_DEFAULT_HTTPS_PORT = 443;

interface RemotePidRecord {
  readonly pid: number;
  readonly startedAt: string;
  readonly provider: "cloudflare";
  readonly mode: "cloudflared-named" | "cloudflared-quick";
}

const TUNNEL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const TRYCLOUDFLARE_URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;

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

function updateRemoteState(paths: LocalNodePaths, remote: LocalNodeRemoteState | null): void {
  const existing = readLocalNodeState(paths.stateFile);
  if (!existing) return;
  writeLocalNodeState(paths.stateFile, {
    ...existing,
    remote,
    updatedAt: new Date().toISOString(),
  });
}

/** One Tailscale Serve config as `tailscale serve status --json` prints it; only the fields read here. */
interface TailscaleServeConfig {
  readonly TCP?: Record<string, unknown>;
  readonly Web?: Record<string, { readonly Handlers?: Record<string, { readonly Proxy?: unknown } | undefined> } | undefined>;
  readonly Foreground?: Record<string, TailscaleServeConfig | undefined>;
}

/** What Tailscale Serve answers on one HTTPS port: the proxy target of each path (or "TCP forward"). */
export interface TailscaleServePortUse {
  readonly port: number;
  readonly handlers: ReadonlyMap<string, string>;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}

/**
 * Reads `tailscale serve status --json` into the ports in use and what each serves, including
 * servers started in the foreground. Empty output means nothing is served.
 */
export function parseTailscaleServeStatus(stdout: string): Map<number, TailscaleServePortUse> {
  const trimmed = stdout.trim();
  const ports = new Map<number, Map<string, string>>();
  if (!trimmed) return new Map();
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new CLIError("TAILSCALE_SERVE_STATUS_UNREADABLE", "Unable to parse `tailscale serve status --json` output.", ExitCode.ERROR);
  }
  const handlersOf = (port: number): Map<string, string> => {
    let handlers = ports.get(port);
    if (!handlers) {
      handlers = new Map();
      ports.set(port, handlers);
    }
    return handlers;
  };
  const visit = (value: unknown): void => {
    const config = asRecord(value) as TailscaleServeConfig | undefined;
    if (!config) return;
    for (const [key, entry] of Object.entries(asRecord(config.TCP) ?? {})) {
      const port = Number(key);
      if (!Number.isInteger(port)) continue;
      const handlers = handlersOf(port);
      const forward = asRecord(entry)?.TCPForward;
      if (typeof forward === "string") handlers.set("*", `TCP forward to ${forward}`);
    }
    for (const [hostPort, site] of Object.entries(asRecord(config.Web) ?? {})) {
      const port = Number(hostPort.slice(hostPort.lastIndexOf(":") + 1));
      if (!Number.isInteger(port)) continue;
      const handlers = handlersOf(port);
      for (const [path, handler] of Object.entries(asRecord(asRecord(site)?.Handlers) ?? {})) {
        const proxy = asRecord(handler)?.Proxy;
        handlers.set(path, typeof proxy === "string" ? proxy : "another handler");
      }
    }
    for (const foreground of Object.values(asRecord(config.Foreground) ?? {})) visit(foreground);
  };
  visit(parsed);
  return new Map([...ports].map(([port, handlers]) => [port, { port, handlers }]));
}

function sameTarget(a: string, b: string): boolean {
  return a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
}

/** True when the port serves only this node: its root path proxies to `target` and nothing else is mounted there. */
export function servesOnlyTarget(use: TailscaleServePortUse | undefined, target: string): boolean {
  if (!use || use.handlers.size !== 1) return false;
  const root = use.handlers.get("/");
  return root !== undefined && sameTarget(root, target);
}

/** The HTTPS port of a recorded Tailscale address (`https://host` is 443, `https://host:8443` is 8443). */
function recordedHttpsPort(url: string): number {
  try {
    const port = Number(new URL(url).port);
    return Number.isInteger(port) && port > 0 ? port : TAILSCALE_DEFAULT_HTTPS_PORT;
  } catch {
    return TAILSCALE_DEFAULT_HTTPS_PORT;
  }
}

function tailscaleUrl(dnsName: string, httpsPort: number): string {
  return httpsPort === TAILSCALE_DEFAULT_HTTPS_PORT ? `https://${dnsName}` : `https://${dnsName}:${httpsPort}`;
}

function describeUse(use: TailscaleServePortUse): string {
  const served = [...new Set(use.handlers.values())];
  return served.length > 0 ? served.join(", ") : "another service";
}

/** A port near the usual alternatives that Tailscale Serve does not use yet. */
function suggestFreeHttpsPort(inUse: ReadonlyMap<number, TailscaleServePortUse>): number {
  for (const candidate of [8443, 10000, 4443, 9443]) {
    if (!inUse.has(candidate)) return candidate;
  }
  let candidate = 8444;
  while (inUse.has(candidate)) candidate += 1;
  return candidate;
}

function shellWord(value: string): string {
  return /^[A-Za-z0-9_./:=@%+-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

function readServeStatus(
  run: ServiceCommandRunner,
  tsBin: string,
  env: Readonly<Record<string, string | undefined>>,
): Map<number, TailscaleServePortUse> {
  const res = run([tsBin, "serve", "status", "--json"]);
  if (res.status !== 0) {
    const msg = (res.stderr || res.stdout || `exit ${res.status}`).trim();
    if (/operator|permission|access denied/i.test(msg)) {
      throw new CLIError(
        "TAILSCALE_OPERATOR_REQUIRED",
        `Tailscale denied permission to read its serve settings: ${msg}`,
        ExitCode.PERMISSION_DENIED,
        { hint: `Run once: sudo tailscale set --operator=${env.USER || "$USER"}` },
      );
    }
    throw new CLIError("TAILSCALE_SERVE_STATUS_FAILED", `tailscale serve status failed: ${msg}`, ExitCode.ERROR);
  }
  return parseTailscaleServeStatus(res.stdout ?? "");
}

export async function enableTailscaleRemote(options: {
  readonly port?: number;
  /** HTTPS port Tailscale Serve answers on; defaults to 443. */
  readonly httpsPort?: number;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const paths = options.paths ?? resolveLocalNodePaths();
  const state = readLocalNodeState(paths.stateFile);
  const port = options.port ?? state?.port ?? NODE_SERVICE_DEFAULT_PORT;
  const target = `http://127.0.0.1:${port}`;
  const httpsPort = validateLocalPort(options.httpsPort ?? TAILSCALE_DEFAULT_HTTPS_PORT);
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

  // Another service may already answer on this HTTPS port: never replace it.
  const inUse = readServeStatus(run, tsBin, env);
  const existing = inUse.get(httpsPort);
  const alreadyServed = servesOnlyTarget(existing, target);
  if (existing && !alreadyServed) {
    const free = suggestFreeHttpsPort(inUse);
    throw new CLIError(
      "TAILSCALE_HTTPS_PORT_IN_USE",
      `Tailscale Serve already uses HTTPS port ${httpsPort} on this machine (for ${describeUse(existing)}).`,
      ExitCode.ERROR,
      { hint: `Choose a free port, for example: tinycloud node remote enable tailscale --https-port ${free}` },
    );
  }

  // Strictly use `tailscale serve --bg` (private tailnet only; NEVER `tailscale funnel`).
  const serveArgs = ["serve", "--bg", `--https=${httpsPort}`, target];
  if (!alreadyServed) {
    const serveRes = run([tsBin, ...serveArgs]);
    if (serveRes.status !== 0) {
      const msg = (serveRes.stderr || serveRes.stdout || `exit ${serveRes.status}`).trim();
      if (/operator|permission|access denied/i.test(msg)) {
        throw new CLIError(
          "TAILSCALE_OPERATOR_REQUIRED",
          `Tailscale denied permission to configure serve: ${msg}`,
          ExitCode.PERMISSION_DENIED,
          {
            hint: `Run once: sudo tailscale set --operator=${env.USER || "$USER"}, then run this command again. `
              + `Or run: sudo ${["tailscale", ...serveArgs].map(shellWord).join(" ")}, then run this command again to record it.`,
          },
        );
      }
      throw new CLIError("TAILSCALE_SERVE_FAILED", `tailscale serve failed: ${msg}`, ExitCode.ERROR);
    }
    if (!servesOnlyTarget(readServeStatus(run, tsBin, env).get(httpsPort), target)) {
      throw new CLIError(
        "TAILSCALE_SERVE_FAILED",
        `tailscale serve status did not confirm HTTPS port ${httpsPort} proxies to ${target}.`,
        ExitCode.ERROR,
      );
    }
  }

  // Moving to another port turns off the one this node used before, if it still serves only this node.
  const previous = state?.remote?.provider === "tailscale" ? state.remote : undefined;
  if (previous) {
    const previousPort = recordedHttpsPort(previous.url);
    if (previousPort !== httpsPort && servesOnlyTarget(inUse.get(previousPort), previous.target)) {
      run([tsBin, "serve", `--https=${previousPort}`, "off"]);
    }
  }

  const url = tailscaleUrl(dnsName, httpsPort);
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
    httpsPort,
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
  readonly httpsPort?: number;
  readonly tunnelName?: string;
  readonly hostname?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
}): Promise<RemoteStatusResult> {
  if (options.provider === "tailscale") {
    return enableTailscaleRemote(options);
  }
  if (options.provider === "cloudflare") {
    if (options.httpsPort !== undefined) {
      throw new CLIError("INVALID_INPUT", "--https-port applies to tailscale only.", ExitCode.USAGE_ERROR);
    }
    return enableCloudflareRemote(options);
  }
  throw new CLIError(
    "INVALID_INPUT",
    `Unsupported remote provider "${String(options.provider)}". Use "tailscale" or "cloudflare".`,
    ExitCode.USAGE_ERROR,
  );
}

export async function disableRemoteAccess(options: {
  /** When given, disables remote access only if it uses this provider. */
  readonly provider?: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
  const state = readLocalNodeState(paths.stateFile);
  if (options.provider !== undefined) {
    const provider = options.provider.toLowerCase();
    if (provider !== "tailscale" && provider !== "cloudflare") {
      throw new CLIError(
        "INVALID_INPUT",
        `Unsupported remote provider "${options.provider}". Use "tailscale" or "cloudflare".`,
        ExitCode.USAGE_ERROR,
      );
    }
    // Remote access through another provider (or none) is left as it is.
    if (state?.remote?.provider !== provider) return getRemoteAccessStatus({ paths, deps });
  }
  const run = deps.run ?? defaultCommandRunner;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const env = deps.env ?? process.env;

  stopRemotePid(paths.remotePidFile, deps);

  let warning: string | undefined;
  if (state?.remote?.provider === "tailscale") {
    const tsBin = findTailscaleBinary(platform, env);
    if (tsBin) {
      // Turn off only the port this node turned on, and only while it still serves this node alone.
      const httpsPort = recordedHttpsPort(state.remote.url);
      const use = readServeStatus(run, tsBin, env).get(httpsPort);
      if (servesOnlyTarget(use, state.remote.target)) {
        const offArgs = ["serve", `--https=${httpsPort}`, "off"];
        const res = run([tsBin, ...offArgs]);
        if (res.status !== 0) {
          const msg = (res.stderr || res.stdout || `exit ${res.status}`).trim();
          if (/operator|permission|access denied/i.test(msg)) {
            throw new CLIError(
              "TAILSCALE_OPERATOR_REQUIRED",
              `Tailscale denied permission to turn off serve on HTTPS port ${httpsPort}: ${msg}`,
              ExitCode.PERMISSION_DENIED,
              { hint: `Run: sudo ${["tailscale", ...offArgs].join(" ")}, then run this command again.` },
            );
          }
          throw new CLIError("TAILSCALE_SERVE_FAILED", `tailscale serve off failed: ${msg}`, ExitCode.ERROR);
        }
      } else if (use) {
        warning = `Tailscale Serve HTTPS port ${httpsPort} now serves ${describeUse(use)}, so it was left on.`;
      }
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
    ...(warning ? { warning } : {}),
  };
}

export async function getRemoteAccessStatus(options: {
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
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

  if (remote.provider === "tailscale") {
    const tsBin = findTailscaleBinary(platform, env);
    const httpsPort = recordedHttpsPort(remote.url);
    let active = false;
    if (tsBin) {
      const res = run([tsBin, "serve", "status", "--json"]);
      try {
        active = res.status === 0 && servesOnlyTarget(parseTailscaleServeStatus(res.stdout ?? "").get(httpsPort), remote.target);
      } catch {
        active = false;
      }
    }
    return {
      enabled: true,
      active,
      provider: "tailscale",
      mode: remote.mode,
      url: remote.url,
      target: remote.target,
      httpsPort,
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
