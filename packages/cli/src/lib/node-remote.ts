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
  readonly pid?: number | null;
  readonly warning?: string;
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

function parseTailscaleServeTargets(stdout: string): string {
  return stdout;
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
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
}): Promise<RemoteStatusResult> {
  if (options.provider === "tailscale") {
    return enableTailscaleRemote(options);
  }
  if (options.provider === "cloudflare") {
    return enableCloudflareRemote(options);
  }
  throw new CLIError(
    "INVALID_INPUT",
    `Unsupported remote provider "${String(options.provider)}". Use "tailscale" or "cloudflare".`,
    ExitCode.USAGE_ERROR,
  );
}

export async function disableRemoteAccess(options: {
  readonly paths?: LocalNodePaths;
  readonly deps?: RemoteDeps;
} = {}): Promise<RemoteStatusResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths();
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
