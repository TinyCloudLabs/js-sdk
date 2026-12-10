import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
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
import { basename, dirname, join, resolve } from "node:path";
import { profilesPath, tinycloudHomePath } from "@tinycloud/operations/state";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { NODE_BINARY_NAME, NODE_SERVICE_DEFAULT_PORT } from "./node-release.js";
import { assertAbsoluteCleanPath, assertCleanValue, assertNoSymlinkPath } from "./watch-service.js";

export type LocalNodeBinarySource =
  | "explicit"
  | "env"
  | "installed"
  | "path"
  | "fixed";

/**
 * Remote reachability the CLI configured on top of the node, persisted in
 * `~/.tinycloud/node/remote.json`. The node itself owns its config, data,
 * key backend and link/tunnel state; this file only records which remote
 * provider the CLI set up and the URL it produced.
 */
export interface LocalNodeRemoteState {
  readonly provider: "tailscale" | "cloudflare" | "tinycloud-link";
  readonly mode: "tailscale-serve" | "cloudflared-named" | "cloudflared-quick" | "tinycloud-link";
  readonly url: string;
  readonly target: string;
  readonly tunnelName?: string;
  readonly hostname?: string;
  readonly linkName?: string;
  readonly lanUrl?: string;
  readonly serviceUrl?: string;
  readonly enabledAt: string;
}

/** CLI-side auxiliary paths under `~/.tinycloud/node`. The node's own config and data paths come from `tinycloud-node node service status`. */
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
  /** `~/.tinycloud/node/bin/tinycloud-node` (written by `--download` / `tinycloud node update`). */
  readonly installedBinary: string;
  /** Compiled macOS menu bar helper and its source hash stamp. */
  readonly trayDir: string;
  /** CLI-side logs (tray helper, cloudflared). */
  readonly logsDir: string;
  readonly remoteLog: string;
  readonly remoteDir: string;
  readonly cloudflaredConfig: string;
  readonly runtimeDir: string;
  readonly remotePidFile: string;
  /** `~/.tinycloud/node/remote.json` */
  readonly remoteStateFile: string;
}

export interface ResolveLocalNodePathsOptions {
  /** OS home override (maps to `<osHome>/.tinycloud/node`). */
  readonly homeDir?: string;
  /** Explicit `.tinycloud` directory override (maps directly to `<tinycloudDir>/node`). */
  readonly tinycloudDir?: string;
}

/** Resolve the CLI-side `~/.tinycloud/node/...` layout on demand. */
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

  return {
    osHome,
    tinycloudDir,
    profilesDir: options.tinycloudDir || options.homeDir ? join(tinycloudDir, "profiles") : resolve(profilesPath()),
    root,
    binDir,
    installedBinary: join(binDir, NODE_BINARY_NAME),
    trayDir: join(root, "tray"),
    logsDir,
    remoteLog: join(logsDir, "remote-cloudflared.log"),
    remoteDir,
    cloudflaredConfig: join(remoteDir, "cloudflared.yml"),
    runtimeDir,
    remotePidFile: join(runtimeDir, "remote.pid"),
    remoteStateFile: join(root, "remote.json"),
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

/** Ensure the CLI-side `~/.tinycloud/node` tree exists with `0700` and no symlinks. */
export function ensureLocalNodeDirs(paths: LocalNodePaths): void {
  ensurePrivateDir(paths.tinycloudDir, paths.osHome);
  ensurePrivateDir(paths.root, paths.tinycloudDir);
  for (const dir of [paths.binDir, paths.trayDir, paths.logsDir, paths.remoteDir, paths.runtimeDir]) {
    ensurePrivateDir(dir, paths.root);
  }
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

const REMOTE_PROVIDERS = new Set(["tailscale", "cloudflare", "tinycloud-link"]);

/** Read `remote.json`; anything missing, symlinked, or malformed reads as "no remote configured". */
export function readLocalNodeRemoteState(paths: LocalNodePaths): LocalNodeRemoteState | null {
  try {
    const info = lstatSync(paths.remoteStateFile);
    if (info.isSymbolicLink() || !info.isFile()) return null;
    const parsed = JSON.parse(readFileSync(paths.remoteStateFile, "utf8")) as Partial<LocalNodeRemoteState>;
    if (
      parsed &&
      typeof parsed.provider === "string" &&
      REMOTE_PROVIDERS.has(parsed.provider) &&
      typeof parsed.mode === "string" &&
      typeof parsed.url === "string" &&
      typeof parsed.target === "string"
    ) {
      return parsed as LocalNodeRemoteState;
    }
    return null;
  } catch {
    return null;
  }
}

/** Persist (or clear, with `null`) the CLI's remote reachability record. */
export function writeLocalNodeRemoteState(paths: LocalNodePaths, state: LocalNodeRemoteState | null): void {
  if (state === null) {
    try {
      unlinkSync(paths.remoteStateFile);
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw error;
    }
    return;
  }
  ensurePrivateDir(paths.tinycloudDir, paths.osHome);
  ensurePrivateDir(paths.root, paths.tinycloudDir);
  assertNoSymlinkPath(paths.remoteStateFile, paths.root);
  writePrivateFileAtomic(paths.remoteStateFile, JSON.stringify(state, null, 2) + "\n", 0o600);
}

export function validateLocalPort(port: number): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new CLIError("INVALID_PORT", `Port must be an integer between 1 and 65535 (got ${port})`, ExitCode.USAGE_ERROR);
  }
  return port;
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

export async function waitForNodeReady(
  url: string,
  options: {
    readonly timeoutMs?: number;
    readonly intervalMs?: number;
    readonly fetchImpl?: typeof fetch;
  } = {},
): Promise<NodeHealthAndInfo & { readonly nodeId: string }> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const intervalMs = options.intervalMs ?? 200;
  const deadline = Date.now() + timeoutMs;
  let lastError: string | undefined;

  while (Date.now() < deadline) {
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
    { hint: "Run `tinycloud node logs` and `tinycloud node doctor` to see why." },
  );
}

/**
 * Query the node's local control API (`<dataDir>/runtime/control.json` gives
 * `host`, `port`, and `tokenPath`).
 */
export async function probeControlPlane(
  dataDir: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly available: boolean; readonly status?: Record<string, unknown> }> {
  try {
    const controlJsonPath = join(dataDir, "runtime", "control.json");
    if (!existsSync(controlJsonPath)) return { available: false };
    const meta = JSON.parse(readFileSync(controlJsonPath, "utf8")) as {
      host?: unknown;
      port?: unknown;
      tokenPath?: unknown;
    };
    if (
      typeof meta.host !== "string" ||
      !meta.host ||
      typeof meta.port !== "number" ||
      !Number.isInteger(meta.port) ||
      meta.port < 1 ||
      meta.port > 65535 ||
      typeof meta.tokenPath !== "string" ||
      !meta.tokenPath
    ) {
      return { available: false };
    }
    const token = readFileSync(meta.tokenPath, "utf8").trim();
    if (!token) return { available: false };
    const host = meta.host.includes(":") ? `[${meta.host}]` : meta.host;
    const response = await fetchImpl(`http://${host}:${meta.port}/v1/status`, {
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

/** Folder the node keeps space content in on macOS so Spotlight does not index it (TC-1445). */
export const MACOS_CONTENT_DIR = "Storage.noindex";

/**
 * Directory holding the node's databases and blocks. On macOS that is
 * `<dataDir>/Storage.noindex` when present; elsewhere `dataDir` itself.
 */
export function resolveNodeContentDir(dataDir: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") {
    const noindex = join(dataDir, MACOS_CONTENT_DIR);
    try {
      if (statSync(noindex).isDirectory()) return noindex;
    } catch {
      // Not split out (yet); content sits in dataDir.
    }
  }
  return dataDir;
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

export function measureNodeStorage(
  dataDir: string,
  options: { readonly platform?: NodeJS.Platform } = {},
): NodeStorageBreakdown {
  const contentDir = resolveNodeContentDir(dataDir, options.platform);
  let databaseBytes = 0;
  let blocksBytes = 0;
  let sqlBytes = 0;
  let duckdbBytes = 0;
  let otherBytes = 0;

  if (!existsSync(contentDir)) {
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

  walk(contentDir);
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

  const noindexDb = join(dataDir, MACOS_CONTENT_DIR, "caps.db");
  const dbPath = (options.platform ?? process.platform) === "darwin" && existsSync(noindexDb)
    ? noindexDb
    : join(dataDir, "caps.db");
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
