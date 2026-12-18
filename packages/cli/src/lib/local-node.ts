import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
  accessSync,
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { profilesPath, tinycloudHomePath } from "@tinycloud/operations/state";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import {
  NODE_BINARY_NAME,
  NODE_SERVICE_DEFAULT_HOST,
  NODE_SERVICE_DEFAULT_PORT,
} from "./node-release.js";
import { assertAbsoluteCleanPath, assertCleanValue, assertNoSymlinkPath } from "./watch-service.js";

export type LocalNodeBinarySource =
  | "explicit"
  | "env"
  | "installed"
  | "path"
  | "fixed";

export type ServiceManagerKind = "systemd-user" | "launchd-user" | "detached-pid";

export interface LocalNodeRemoteState {
  readonly provider: "tailscale" | "cloudflare";
  readonly mode: "tailscale-serve" | "cloudflared-named" | "cloudflared-quick";
  readonly url: string;
  readonly target: string;
  readonly tunnelName?: string;
  readonly hostname?: string;
  readonly enabledAt: string;
}

export interface LocalNodeState {
  readonly version: 1;
  readonly binaryPath: string;
  readonly host: string;
  readonly port: number;
  readonly url: string;
  readonly dataDir: string;
  readonly configFile: string;
  readonly envFile: string;
  readonly nodeDid?: string;
  readonly nodeVersion?: string;
  readonly serviceManager: ServiceManagerKind;
  readonly serviceUnit?: string;
  readonly serviceFile?: string;
  readonly updatedAt: string;
  readonly remote?: LocalNodeRemoteState | null;
}

export interface LocalNodePaths {
  /** Base home directory containing `.tinycloud` (honors `TC_HOME` / `HOME`). */
  readonly osHome: string;
  /** `~/.tinycloud` */
  readonly tinycloudDir: string;
  /** `~/.tinycloud/profiles` */
  readonly profilesDir: string;
  /** `~/.tinycloud/node` */
  readonly root: string;
  readonly binDir: string;
  readonly installedBinary: string;
  readonly launchWrapper: string;
  readonly configFile: string;
  readonly envFile: string;
  readonly stateFile: string;
  readonly logsDir: string;
  readonly stdoutLog: string;
  readonly stderrLog: string;
  readonly remoteLog: string;
  readonly remoteDir: string;
  readonly cloudflaredConfig: string;
  readonly runtimeDir: string;
  readonly pidFile: string;
  readonly remotePidFile: string;
  readonly dataDir: string;
}

export interface ResolveLocalNodePathsOptions {
  /** OS home override (maps to `<osHome>/.tinycloud/node`). */
  readonly homeDir?: string;
  /** Explicit `.tinycloud` directory override (maps directly to `<tinycloudDir>/node`). */
  readonly tinycloudDir?: string;
  /** Explicit data directory override. */
  readonly dataDir?: string;
}

export const NODE_SECRET_TYPE_LINE = "TINYCLOUD_KEYS__TYPE=Static";
export const NODE_SECRET_LINE_RE = /^TINYCLOUD_KEYS__SECRET=([A-Za-z0-9_-]{43,})$/;
/** Optional admin bearer secret for the node's replication admin endpoints (`tinycloud node sync`). */
export const NODE_ADMIN_SECRET_LINE_RE = /^TINYCLOUD_ADMIN_SECRET=(?:"([A-Za-z0-9._~+/=-]+)"|'([A-Za-z0-9._~+/=-]+)'|([A-Za-z0-9._~+/=-]+))$/;

/** Resolve standard `~/.tinycloud/node/...` layout cleanly on demand. */
export function resolveLocalNodePaths(options: ResolveLocalNodePathsOptions = {}): LocalNodePaths {
  const defaultTinycloudDir = resolve(tinycloudHomePath());
  const tinycloudDir = options.tinycloudDir
    ? resolve(options.tinycloudDir)
    : options.homeDir
      ? join(resolve(options.homeDir), ".tinycloud")
      : defaultTinycloudDir;
  const osHome = options.homeDir
    ? resolve(options.homeDir)
    : dirname(tinycloudDir);
  const root = join(tinycloudDir, "node");
  const binDir = join(root, "bin");
  const logsDir = join(root, "logs");
  const remoteDir = join(root, "remote");
  const runtimeDir = join(root, "runtime");
  const dataDir = options.dataDir ? resolve(options.dataDir) : join(root, "data");

  return {
    osHome,
    tinycloudDir,
    profilesDir: options.tinycloudDir || options.homeDir ? join(tinycloudDir, "profiles") : resolve(profilesPath()),
    root,
    binDir,
    installedBinary: join(binDir, NODE_BINARY_NAME),
    launchWrapper: join(binDir, "start-local-node.sh"),
    configFile: join(root, "tinycloud.toml"),
    envFile: join(root, "node.env"),
    stateFile: join(root, "state.json"),
    logsDir,
    stdoutLog: join(logsDir, "tinycloud-node.log"),
    stderrLog: join(logsDir, "tinycloud-node.err.log"),
    remoteLog: join(logsDir, "remote-cloudflared.log"),
    remoteDir,
    cloudflaredConfig: join(remoteDir, "cloudflared.yml"),
    runtimeDir,
    pidFile: join(runtimeDir, "daemon.pid"),
    remotePidFile: join(runtimeDir, "remote.pid"),
    dataDir,
  };
}

function ensurePrivateDir(dirPath: string, stopAt: string): void {
  const abs = assertAbsoluteCleanPath(dirPath, "directory path");
  assertNoSymlinkPath(abs, stopAt);
  mkdirSync(abs, { recursive: true, mode: 0o700 });
  const info = lstatSync(abs);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new CLIError("INVALID_INPUT", `Expected directory at ${abs}`, ExitCode.USAGE_ERROR);
  }
  if (process.platform !== "win32") {
    chmodSync(abs, 0o700);
  }
}

/** Ensure `~/.tinycloud/node` directory tree exists with `0700` and no symlinks. */
export function ensureLocalNodeDirs(paths: LocalNodePaths): void {
  ensurePrivateDir(paths.tinycloudDir, paths.osHome);
  ensurePrivateDir(paths.root, paths.tinycloudDir);
  for (const dir of [paths.binDir, paths.logsDir, paths.remoteDir, paths.runtimeDir]) {
    ensurePrivateDir(dir, paths.root);
  }
  const dataStop = paths.dataDir.startsWith(`${paths.root}${sep}`) ? paths.root : dirname(paths.dataDir);
  ensurePrivateDir(paths.dataDir, dataStop);
}

/** Check whether a candidate path is an existing executable regular file (following symlinks like Homebrew Cellar). */
export function isExecutableFile(candidate: string): boolean {
  try {
    const info = statSync(candidate);
    if (!info.isFile()) return false;
    if (process.platform !== "win32") {
      accessSync(candidate, fsConstants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

export interface FoundNodeBinary {
  readonly path: string;
  readonly source: LocalNodeBinarySource;
}

/** Discover the `tinycloud-node` binary without colliding with `@tinycloud/cli`. */
export function findNodeBinary(options: {
  readonly explicitPath?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly homeDir?: string;
  readonly paths?: LocalNodePaths;
  readonly fixedCandidates?: readonly string[];
} = {}): FoundNodeBinary | null {
  const env = options.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: options.homeDir });
  const userHome = options.homeDir ?? env.HOME ?? homedir();

  if (options.explicitPath !== undefined && options.explicitPath.trim() !== "") {
    const candidate = resolve(assertCleanValue(options.explicitPath.trim(), "--node-bin"));
    if (!isExecutableFile(candidate)) {
      throw new CLIError(
        "NODE_BINARY_NOT_FOUND",
        `Specified tinycloud-node binary is missing or not executable: ${candidate}`,
        ExitCode.NOT_FOUND,
      );
    }
    return { path: candidate, source: "explicit" };
  }

  const envBin = env.TINYCLOUD_NODE_BIN?.trim();
  if (envBin) {
    const candidate = resolve(assertCleanValue(envBin, "TINYCLOUD_NODE_BIN"));
    if (!isExecutableFile(candidate)) {
      throw new CLIError(
        "NODE_BINARY_NOT_FOUND",
        `TINYCLOUD_NODE_BIN is missing or not executable: ${candidate}`,
        ExitCode.NOT_FOUND,
      );
    }
    return { path: candidate, source: "env" };
  }

  if (isExecutableFile(paths.installedBinary)) {
    return { path: paths.installedBinary, source: "installed" };
  }

  const pathDirs = (env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(":").filter(Boolean);
  for (const dir of pathDirs) {
    const candidate = join(dir, NODE_BINARY_NAME);
    if (isExecutableFile(candidate)) {
      return { path: resolve(candidate), source: "path" };
    }
  }

  const fixed = options.fixedCandidates ?? [
    join(userHome, ".cargo", "bin", NODE_BINARY_NAME),
    join(userHome, ".local", "bin", NODE_BINARY_NAME),
    "/opt/homebrew/bin/tinycloud-node",
    "/usr/local/bin/tinycloud-node",
    "/usr/bin/tinycloud-node",
  ];
  for (const candidate of fixed) {
    if (isExecutableFile(candidate)) {
      return { path: resolve(candidate), source: "fixed" };
    }
  }

  return null;
}

/** Write a file atomically with mode `0600` in the same directory. */
export function writePrivateFileAtomic(filePath: string, content: string, mode = 0o600): void {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tempPath = join(dir, `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  const fd = openSync(tempPath, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0), mode);
  try {
    writeSync(fd, content, undefined, "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    if (process.platform !== "win32") chmodSync(tempPath, mode);
    renameSync(tempPath, filePath);
  } catch (err) {
    try { unlinkSync(tempPath); } catch { /* ignore cleanup error */ }
    throw err;
  }
}

/** Parse and validate `node.env` strictly; throws if tampered or invalid. */
function parseValidatedNodeEnv(envPath: string): { type: "Static"; secret: string; adminSecret?: string } {
  const abs = assertAbsoluteCleanPath(envPath, "node.env");
  let info;
  try {
    info = lstatSync(abs);
  } catch (error) {
    throw new CLIError("NODE_ENV_MISSING", `Local node secret file not found: ${abs}`, ExitCode.NOT_FOUND);
  }
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new CLIError("INVALID_INPUT", `Refusing non-regular file or symlink for node.env: ${abs}`, ExitCode.USAGE_ERROR);
  }
  const raw = readFileSync(abs, "utf8");
  let sawType = false;
  let secret: string | undefined;
  let adminSecret: string | undefined;
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line === NODE_SECRET_TYPE_LINE) {
      sawType = true;
      continue;
    }
    const match = NODE_SECRET_LINE_RE.exec(line);
    if (match) {
      secret = match[1];
      continue;
    }
    const admin = NODE_ADMIN_SECRET_LINE_RE.exec(line);
    if (admin) {
      adminSecret = admin[1] ?? admin[2] ?? admin[3];
      continue;
    }
    throw new CLIError("NODE_ENV_INVALID", `Unexpected directive in ${abs}`, ExitCode.ERROR);
  }
  if (!sawType || !secret) {
    throw new CLIError("NODE_ENV_INVALID", `Missing static key secret in ${abs}`, ExitCode.ERROR);
  }
  return adminSecret === undefined ? { type: "Static", secret } : { type: "Static", secret, adminSecret };
}

function existingAdminSecret(envPath: string): string | undefined {
  try {
    return parseValidatedNodeEnv(envPath).adminSecret;
  } catch {
    return undefined;
  }
}

/**
 * Provision `~/.tinycloud/node/node.env` with a 384-bit random `TINYCLOUD_KEYS__SECRET`.
 * Reuses an existing valid `node.env` so the node DID and encrypted state persist across re-runs.
 * Never returns the secret value.
 */
export function ensureNodeSecretEnv(
  envPath: string,
  options: { readonly rotate?: boolean; readonly stopAt?: string } = {},
): { readonly created: boolean; readonly rotated: boolean; readonly envPath: string } {
  const abs = assertAbsoluteCleanPath(envPath, "node.env");
  const parent = dirname(abs);
  ensurePrivateDir(parent, options.stopAt ?? dirname(parent));
  assertNoSymlinkPath(abs, parent);

  const alreadyExists = existsSync(abs);
  if (alreadyExists && !options.rotate) {
    const info = lstatSync(abs);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new CLIError("INVALID_INPUT", `Refusing symlink or non-regular file at ${abs}`, ExitCode.USAGE_ERROR);
    }
    if (process.platform !== "win32") chmodSync(abs, 0o600);
    parseValidatedNodeEnv(abs);
    return { created: false, rotated: false, envPath: abs };
  }

  const secret = randomBytes(48).toString("base64url");
  // Rotating the key secret keeps an admin secret line the owner added.
  const adminSecret = alreadyExists ? existingAdminSecret(abs) : undefined;
  const body = `${NODE_SECRET_TYPE_LINE}\nTINYCLOUD_KEYS__SECRET=${secret}\n` +
    (adminSecret === undefined ? "" : `TINYCLOUD_ADMIN_SECRET=${adminSecret}\n`);

  if (!alreadyExists) {
    const flags =
      fsConstants.O_CREAT |
      fsConstants.O_EXCL |
      fsConstants.O_WRONLY |
      (fsConstants.O_NOFOLLOW ?? 0);
    const fd = openSync(abs, flags, 0o600);
    try {
      writeSync(fd, body, undefined, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (process.platform !== "win32") chmodSync(abs, 0o600);
    return { created: true, rotated: false, envPath: abs };
  }

  writePrivateFileAtomic(abs, body, 0o600);
  return { created: false, rotated: true, envPath: abs };
}

/** Internal spawn-only reader returning validated env vars for detached child processes. */
export function readNodeSecretEnvForSpawn(envPath: string): {
  TINYCLOUD_KEYS__TYPE: "Static";
  TINYCLOUD_KEYS__SECRET: string;
  TINYCLOUD_ADMIN_SECRET?: string;
} {
  const parsed = parseValidatedNodeEnv(envPath);
  // The systemd unit reads the same file, so a spawned node gets the same variables.
  return {
    TINYCLOUD_KEYS__TYPE: parsed.type,
    TINYCLOUD_KEYS__SECRET: parsed.secret,
    ...(parsed.adminSecret === undefined ? {} : { TINYCLOUD_ADMIN_SECRET: parsed.adminSecret }),
  };
}

/** Redact `TINYCLOUD_KEYS__SECRET`, `TINYCLOUD_ADMIN_SECRET` (or an explicit secret) before surfacing log/stderr text. */
export function redactSecret(text: string, envFileOrSecret?: string): string {
  let out = text.replace(/(TINYCLOUD_(?:KEYS__|ADMIN_)SECRET\s*=\s*)([^\s'"]+)/g, "$1[REDACTED]");
  if (!envFileOrSecret) return out;
  let secrets = [envFileOrSecret];
  if (envFileOrSecret.includes("/") || envFileOrSecret.includes("\\")) {
    try {
      const parsed = parseValidatedNodeEnv(envFileOrSecret);
      secrets = parsed.adminSecret === undefined ? [parsed.secret] : [parsed.secret, parsed.adminSecret];
    } catch {
      return out;
    }
  }
  for (const secret of secrets) {
    if (secret && secret.length >= 16) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out;
}

export function validateLocalPort(port: number): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new CLIError("INVALID_PORT", `Port must be an integer between 1 and 65535 (got ${port})`, ExitCode.USAGE_ERROR);
  }
  return port;
}

function escapeTomlBasicString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function renderNodeConfigToml(options: {
  readonly host?: string;
  readonly port?: number;
  readonly dataDir: string;
}): string {
  const host = options.host ?? NODE_SERVICE_DEFAULT_HOST;
  if (host !== "127.0.0.1") {
    throw new CLIError(
      "INVALID_INPUT",
      `Local node bind address must stay strictly 127.0.0.1 (got ${host}). Use \`tinycloud node remote\` for private remote access.`,
      ExitCode.USAGE_ERROR,
    );
  }
  const port = validateLocalPort(options.port ?? NODE_SERVICE_DEFAULT_PORT);
  const dataDir = assertAbsoluteCleanPath(options.dataDir, "data directory");

  return [
    "# Managed by tinycloud setup / tinycloud node",
    "# Static key secret is intentionally kept out of this file (stored in 0600 node.env).",
    "[global]",
    `address = "${host}"`,
    `port = ${port}`,
    "cors = true",
    "",
    "[global.storage]",
    `datadir = "${escapeTomlBasicString(dataDir)}"`,
    "",
    "[global.storage.blocks]",
    'type = "Local"',
    "",
    "[global.keys]",
    'type = "Static"',
    "",
  ].join("\n");
}

export function writeNodeConfig(
  configPath: string,
  options: { readonly host?: string; readonly port?: number; readonly dataDir: string; readonly stopAt?: string },
): void {
  const abs = assertAbsoluteCleanPath(configPath, "tinycloud.toml");
  const parent = dirname(abs);
  ensurePrivateDir(parent, options.stopAt ?? dirname(parent));
  assertNoSymlinkPath(abs, parent);
  const content = renderNodeConfigToml(options);
  writePrivateFileAtomic(abs, content, 0o600);
}

export function readLocalNodeState(stateFile: string): LocalNodeState | null {
  try {
    const info = lstatSync(stateFile);
    if (info.isSymbolicLink() || !info.isFile()) return null;
    const raw = readFileSync(stateFile, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalNodeState>;
    if (parsed && parsed.version === 1 && typeof parsed.port === "number" && typeof parsed.url === "string") {
      return parsed as LocalNodeState;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeLocalNodeState(stateFile: string, state: LocalNodeState): void {
  const abs = assertAbsoluteCleanPath(stateFile, "state.json");
  const parent = dirname(abs);
  assertNoSymlinkPath(abs, parent);
  writePrivateFileAtomic(abs, JSON.stringify(state, null, 2) + "\n", 0o600);
}

export interface NodeHealthAndInfo {
  readonly healthy: boolean;
  readonly latencyMs: number;
  readonly nodeId?: string;
  readonly version?: string;
  readonly protocol?: string;
  readonly features?: readonly string[];
  readonly error?: string;
}

export async function probeNodeHealthAndInfo(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<NodeHealthAndInfo> {
  const start = Date.now();
  try {
    const [healthRes, infoRes] = await Promise.all([
      fetchImpl(`${url}/healthz`, { signal: AbortSignal.timeout(2_500) }),
      fetchImpl(`${url}/info`, { signal: AbortSignal.timeout(2_500) }),
    ]);
    const latencyMs = Date.now() - start;
    if (!healthRes.ok) {
      return { healthy: false, latencyMs, error: `/healthz returned HTTP ${healthRes.status}` };
    }
    if (!infoRes.ok) {
      return { healthy: true, latencyMs };
    }
    const info = (await infoRes.json()) as Record<string, unknown>;
    return {
      healthy: true,
      latencyMs,
      ...(typeof info.nodeId === "string" ? { nodeId: info.nodeId } : {}),
      ...(typeof info.version === "string" ? { version: info.version } : {}),
      ...(typeof info.protocol === "string" ? { protocol: info.protocol } : {}),
      ...(Array.isArray(info.features) ? { features: info.features.filter((x): x is string => typeof x === "string") } : {}),
    };
  } catch (error) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Check whether a PID exists and is not a Linux zombie (<defunct>). */
export function isProcessRunning(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    return code === "EPERM";
  }
  if (process.platform === "linux") {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const rparen = stat.lastIndexOf(")");
      if (rparen !== -1) {
        const stateChar = stat.slice(rparen + 1).trimStart()[0];
        if (stateChar === "Z") return false;
      }
    } catch {
      // Ignore transient proc read errors.
    }
  }
  return true;
}

function readTrailingRedactedStderr(stderrLog?: string, envFile?: string): string {
  if (!stderrLog) return "";
  try {
    const raw = readFileSync(stderrLog, "utf8");
    const lines = redactSecret(raw, envFile)
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    return lines.slice(-15).join("\n");
  } catch {
    return "";
  }
}

export async function waitForNodeReady(
  url: string,
  options: {
    readonly timeoutMs?: number;
    readonly intervalMs?: number;
    readonly fetchImpl?: typeof fetch;
    readonly pid?: number | null;
    readonly isPidAlive?: (pid: number) => boolean;
    readonly stderrLog?: string;
    readonly envFile?: string;
  } = {},
): Promise<NodeHealthAndInfo & { readonly nodeId: string }> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const intervalMs = options.intervalMs ?? 200;
  const deadline = Date.now() + timeoutMs;
  const checkAlive = options.isPidAlive ?? isProcessRunning;
  let lastError: string | undefined;

  while (Date.now() < deadline) {
    if (typeof options.pid === "number" && options.pid > 0 && !checkAlive(options.pid)) {
      const stderrTail = readTrailingRedactedStderr(options.stderrLog, options.envFile);
      throw new CLIError(
        "NODE_START_FAILED",
        `Local tinycloud-node (pid ${options.pid}) exited before becoming ready.${stderrTail ? `\n${stderrTail}` : ""}`,
        ExitCode.NODE_ERROR,
      );
    }
    const probe = await probeNodeHealthAndInfo(url, options.fetchImpl);
    if (probe.healthy && probe.nodeId) {
      return { ...probe, nodeId: probe.nodeId };
    }
    lastError = probe.error ?? (probe.healthy ? "missing nodeId in /info" : "not ready");
    await sleepMs(intervalMs);
  }

  throw new CLIError(
    "NODE_START_TIMEOUT",
    `Local tinycloud-node at ${url} did not become ready within ${Math.round(timeoutMs / 1000)}s${lastError ? ` (${lastError})` : ""}`,
    ExitCode.NODE_ERROR,
  );
}

export async function probeControlPlane(
  dataDir: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly available: boolean; readonly status?: Record<string, unknown> }> {
  try {
    const runtimeDir = join(dataDir, "runtime");
    const controlJsonPath = join(runtimeDir, "control.json");
    const tokenPath = join(runtimeDir, "control.token");
    if (!existsSync(controlJsonPath) || !existsSync(tokenPath)) {
      return { available: false };
    }
    const controlMeta = JSON.parse(readFileSync(controlJsonPath, "utf8")) as { url?: unknown };
    const token = readFileSync(tokenPath, "utf8").trim();
    if (typeof controlMeta.url !== "string" || !token) {
      return { available: false };
    }
    const response = await fetchImpl(`${controlMeta.url}/v1/status`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return { available: false };
    const status = (await response.json()) as Record<string, unknown>;
    return { available: true, status };
  } catch {
    return { available: false };
  }
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export interface NodeStorageBreakdown {
  readonly totalBytes: number;
  readonly databaseBytes: number;
  readonly blocksBytes: number;
  readonly sqlBytes: number;
  readonly duckdbBytes: number;
  readonly otherBytes: number;
  readonly formatted: string;
}

export function measureNodeStorage(dataDir: string): NodeStorageBreakdown {
  let databaseBytes = 0;
  let blocksBytes = 0;
  let sqlBytes = 0;
  let duckdbBytes = 0;
  let otherBytes = 0;

  if (!existsSync(dataDir)) {
    return {
      totalBytes: 0,
      databaseBytes: 0,
      blocksBytes: 0,
      sqlBytes: 0,
      duckdbBytes: 0,
      otherBytes: 0,
      formatted: formatStorageBytes(0),
    };
  }

  const walk = (dir: string, topBucket?: "blocks" | "sql" | "duckdb") => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      let info;
      try {
        info = lstatSync(fullPath);
      } catch {
        continue;
      }
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) {
        const nextBucket = topBucket ?? (
          entry.name === "blocks"
            ? "blocks"
            : entry.name === "sql"
              ? "sql"
              : entry.name === "duckdb"
                ? "duckdb"
                : undefined
        );
        walk(fullPath, nextBucket);
      } else if (info.isFile()) {
        if (topBucket === "blocks") blocksBytes += info.size;
        else if (topBucket === "sql") sqlBytes += info.size;
        else if (topBucket === "duckdb") duckdbBytes += info.size;
        else if (entry.name.startsWith("caps.db")) databaseBytes += info.size;
        else otherBytes += info.size;
      }
    }
  };

  walk(dataDir);
  const totalBytes = databaseBytes + blocksBytes + sqlBytes + duckdbBytes + otherBytes;
  return {
    totalBytes,
    databaseBytes,
    blocksBytes,
    sqlBytes,
    duckdbBytes,
    otherBytes,
    formatted: formatStorageBytes(totalBytes),
  };
}

export interface ConnectedClientsSnapshot {
  readonly spacesCount: number;
  readonly activeDelegatesCount: number;
  readonly delegates: readonly string[];
  readonly hooksCount: number;
  readonly localProfiles: readonly string[];
  readonly source: "sqlite+profiles" | "profiles-only";
}

function listProfilesPointingToLocal(profilesDir: string, localUrls: readonly string[]): string[] {
  const results: string[] = [];
  const normalizedTargets = localUrls.map((u) => u.replace(/\/+$/, "").toLowerCase());
  try {
    const entries = readdirSync(profilesDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const profileJsonPath = join(profilesDir, entry.name, "profile.json");
      try {
        const info = lstatSync(profileJsonPath);
        if (info.isSymbolicLink() || !info.isFile()) continue;
        const parsed = JSON.parse(readFileSync(profileJsonPath, "utf8")) as {
          host?: unknown;
          localNodeUrl?: unknown;
        };
        const hostVal = typeof parsed.host === "string" ? parsed.host.replace(/\/+$/, "").toLowerCase() : "";
        const localVal = typeof parsed.localNodeUrl === "string" ? parsed.localNodeUrl.replace(/\/+$/, "").toLowerCase() : "";
        if (normalizedTargets.includes(hostVal) || normalizedTargets.includes(localVal)) {
          results.push(entry.name);
        }
      } catch {
        // Skip unreadable profile.
      }
    }
  } catch {
    // Profiles dir does not exist yet.
  }
  return results.sort();
}

function querySqliteViaCli(
  dbPath: string,
  sql: string,
): { readonly available: boolean; readonly rows: Array<Record<string, unknown>> | null } {
  try {
    const res = spawnSync("sqlite3", ["-readonly", "-json", "-cmd", ".timeout 1000", dbPath, sql], {
      encoding: "utf8",
      env: process.env,
      timeout: 2_000,
    });
    if ((res.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
      return { available: false, rows: null };
    }
    if (res.status !== 0 || !res.stdout) return { available: true, rows: null };
    const trimmed = res.stdout.trim();
    if (!trimmed) return { available: true, rows: [] };
    const parsed = JSON.parse(trimmed);
    return { available: true, rows: Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [] };
  } catch {
    return { available: true, rows: null };
  }
}

/**
 * On macOS the node keeps space content (metadata database, blocks, SQL) in
 * `<dataDir>/Storage.noindex`, a folder Spotlight skips (TC-1445).
 */
export const MACOS_NODE_CONTENT_DIR = "Storage.noindex";

/** The folder under `dataDir` that holds the node's space content. */
export function nodeContentDir(dataDir: string, platform: NodeJS.Platform = process.platform): string {
  return platform === "darwin" ? join(dataDir, MACOS_NODE_CONTENT_DIR) : dataDir;
}

export async function inspectConnectedClients(
  dataDir: string,
  options: { readonly profilesDir?: string; readonly port?: number; readonly platform?: NodeJS.Platform } = {},
): Promise<ConnectedClientsSnapshot> {
  const port = options.port ?? NODE_SERVICE_DEFAULT_PORT;
  const profilesDir = options.profilesDir ?? resolve(profilesPath());
  const localProfiles = listProfilesPointingToLocal(profilesDir, [
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
  ]);

  const dbPath = join(nodeContentDir(dataDir, options.platform), "caps.db");
  if (!existsSync(dbPath)) {
    return {
      spacesCount: 0,
      activeDelegatesCount: 0,
      delegates: [],
      hooksCount: 0,
      localProfiles,
      source: "profiles-only",
    };
  }

  let spacesCount = 0;
  let delegates: string[] = [];
  let hooksCount = 0;
  let sqliteReadOk = false;

  const runtime = globalThis as { Bun?: unknown; process?: NodeJS.Process };
  const loadModule = (specifier: string): Promise<Record<string, unknown>> => import(specifier);
  const nodeVersion = runtime.process?.versions?.node ?? "0.0.0";
  const [major = 0, minor = 0] = nodeVersion.split(".").map(Number);

  const tryBuiltinQueries = async (driver: "bun" | "node"): Promise<boolean> => {
    let anyRead = false;
    const queryAll = async (sql: string): Promise<Array<Record<string, unknown>>> => {
      if (driver === "bun") {
        const mod = await loadModule(["bun", "sqlite"].join(":"));
        const Database = mod.Database as new (p: string, o: { readonly?: boolean; create?: boolean }) => {
          run?: (s: string) => void;
          prepare: (s: string) => { all: (...a: unknown[]) => unknown[] };
          close: () => void;
        };
        const db = new Database(dbPath, { readonly: true, create: false });
        try {
          try {
            db.run?.("PRAGMA busy_timeout = 1000");
          } catch {
            // Ignore PRAGMA errors on read-only handles.
          }
          return db.prepare(sql).all() as Array<Record<string, unknown>>;
        } finally {
          db.close();
        }
      }

      const mod = await loadModule(["node", "sqlite"].join(":"));
      const DatabaseSync = mod.DatabaseSync as new (p: string, o: { readOnly?: boolean }) => {
        exec?: (s: string) => void;
        prepare: (s: string) => { all: (...a: unknown[]) => unknown[] };
        close: () => void;
      };
      const db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        try {
          db.exec?.("PRAGMA busy_timeout = 1000");
        } catch {
          // Ignore PRAGMA errors on read-only handles.
        }
        return db.prepare(sql).all() as Array<Record<string, unknown>>;
      } finally {
        db.close();
      }
    };

    try {
      const rows = await queryAll("SELECT COUNT(*) AS count FROM space");
      spacesCount = Number(rows[0]?.count ?? 0);
      anyRead = true;
    } catch {
      // Ignore if table absent.
    }
    try {
      const rows = await queryAll(
        "SELECT DISTINCT d.delegatee AS delegatee FROM delegation d LEFT JOIN revocation r ON r.revoked = d.id WHERE r.id IS NULL AND (d.expiry IS NULL OR datetime(d.expiry) > datetime('now'))",
      );
      delegates = rows
        .map((row) => row.delegatee)
        .filter((val): val is string => typeof val === "string" && val.length > 0);
      anyRead = true;
    } catch {
      // Ignore if table absent.
    }
    try {
      const rows = await queryAll("SELECT COUNT(*) AS count FROM hook_subscription WHERE active = 1");
      hooksCount = Number(rows[0]?.count ?? 0);
      anyRead = true;
    } catch {
      // Ignore if table absent.
    }
    return anyRead;
  };

  const tryCliQueries = (): { readonly available: boolean; readonly ok: boolean } => {
    let anyRead = false;
    const spacesRes = querySqliteViaCli(dbPath, "SELECT COUNT(*) AS count FROM space;");
    if (!spacesRes.available) return { available: false, ok: false };
    if (spacesRes.rows !== null) {
      anyRead = true;
      spacesCount = Number(spacesRes.rows[0]?.count ?? 0);
    }
    const delRes = querySqliteViaCli(
      dbPath,
      "SELECT DISTINCT d.delegatee AS delegatee FROM delegation d LEFT JOIN revocation r ON r.revoked = d.id WHERE r.id IS NULL AND (d.expiry IS NULL OR datetime(d.expiry) > datetime('now'));",
    );
    if (delRes.rows !== null) {
      anyRead = true;
      delegates = delRes.rows
        .map((row) => row.delegatee)
        .filter((val): val is string => typeof val === "string" && val.length > 0);
    }
    const hookRes = querySqliteViaCli(dbPath, "SELECT COUNT(*) AS count FROM hook_subscription WHERE active = 1;");
    if (hookRes.rows !== null) {
      anyRead = true;
      hooksCount = Number(hookRes.rows[0]?.count ?? 0);
    }
    return { available: true, ok: anyRead };
  };

  if (runtime.Bun !== undefined) {
    try {
      sqliteReadOk = await tryBuiltinQueries("bun");
    } catch {
      sqliteReadOk = false;
    }
    if (!sqliteReadOk) {
      sqliteReadOk = tryCliQueries().ok;
    }
  } else if (major >= 24) {
    try {
      sqliteReadOk = await tryBuiltinQueries("node");
    } catch {
      sqliteReadOk = false;
    }
    if (!sqliteReadOk) {
      sqliteReadOk = tryCliQueries().ok;
    }
  } else {
    // On Node < 24 (including Node 22.x), prefer sqlite3 CLI first to avoid
    // `ExperimentalWarning: SQLite` stderr noise from `import("node:sqlite")`.
    const cli = tryCliQueries();
    sqliteReadOk = cli.ok;
    if (!sqliteReadOk && !cli.available && (major > 22 || (major === 22 && minor >= 13))) {
      try {
        sqliteReadOk = await tryBuiltinQueries("node");
      } catch {
        sqliteReadOk = false;
      }
    }
  }

  return {
    spacesCount,
    activeDelegatesCount: delegates.length,
    delegates,
    hooksCount,
    localProfiles,
    source: sqliteReadOk ? "sqlite+profiles" : "profiles-only",
  };
}
