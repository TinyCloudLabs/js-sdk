import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { detectInstallKind, readUpdateCheck, type InstallKind } from "./auto-update.js";
import {
  inspectConnectedClients,
  isExecutableFile,
  measureNodeStorage,
  probeNodeHealthAndInfo,
  readLocalNodeRemoteState,
  resolveLocalNodePaths,
  writePrivateFileAtomic,
  type ConnectedClientsSnapshot,
  type LocalNodePaths,
  type NodeStorageBreakdown,
} from "./local-node.js";
import {
  getServiceStatus,
  nodeLocalUrl,
  type NodeKeyBackend,
  type NodeLinkListenerState,
  type NodeServiceManager,
  type NodeServiceStatus,
} from "./node-control.js";
import { loadNodeRelease, NODE_SERVICE_LOCAL_URL, NODE_SERVICE_DEFAULT_PORT } from "./node-release.js";
import {
  getRemoteAccessStatus,
  resolveNodeControl,
  type RemoteDeps,
  type RemoteStatusResult,
} from "./node-remote.js";
import {
  assertAbsoluteCleanPath,
  assertCleanValue,
  assertNoSymlinkPath,
  defaultCommandRunner,
  type ServiceCommandRunner,
  type ServicePlatform,
} from "./watch-service.js";

export const TRAY_LAUNCHD_LABEL = "xyz.tinycloud.node.tray";
export const TRAY_DESKTOP_FILE = "tinycloud-node-tray.desktop";
export const MENUBAR_BINARY_NAME = "tinycloud-node-menubar";
/** Stable Homebrew symlinks for the CLI, Apple Silicon first. */
export const HOMEBREW_CLI_LINKS: readonly string[] = ["/opt/homebrew/bin/tinycloud", "/usr/local/bin/tinycloud"];

export interface TrayLinkSnapshot {
  readonly enabled: boolean;
  readonly linkName: string | null;
  readonly localUrl: string | null;
  readonly certNotAfter: string | null;
  readonly linkListener: NodeLinkListenerState;
  readonly error: string | null;
}

export interface TrayUpdates {
  /** Newer CLI version from the cached daily update check, or null when current. */
  readonly cliAvailable: string | null;
  /** Pinned node version when the running node is older, or null when current. */
  readonly nodeAvailable: string | null;
  readonly installKind: InstallKind;
  /** Command that applies the available update(s), or null when nothing is available. */
  readonly command: string | null;
}

export interface TraySnapshot {
  readonly state: "running" | "stopped" | "degraded" | "not-installed";
  readonly url: string;
  readonly port: number;
  readonly nodeDid: string | null;
  readonly nodeVersion: string | null;
  readonly serviceManager: NodeServiceManager | null;
  readonly pid: number | null;
  readonly dataDir: string | null;
  readonly logsDir: string | null;
  readonly configPath: string | null;
  readonly keyBackend: NodeKeyBackend | null;
  /** The node service starts at login (owned by `tinycloud-node node service install`). */
  readonly nodeEnabledAtLogin: boolean;
  /** The tray / menu bar helper starts at login. */
  readonly autostartEnabled: boolean;
  readonly storage: NodeStorageBreakdown;
  readonly connected: ConnectedClientsSnapshot;
  readonly link: TrayLinkSnapshot;
  readonly remote: RemoteStatusResult;
  readonly updates: TrayUpdates;
  /** Why the node could not be queried, when it could not. */
  readonly error: string | null;
  readonly checkedAt: string;
}

function resolvePlatform(platform?: ServicePlatform): ServicePlatform {
  return platform ?? (process.platform === "darwin" ? "darwin" : "linux");
}

/** Login-autostart file for the tray helper on this platform. */
export function trayAutostartFile(paths: LocalNodePaths, platform?: ServicePlatform): string {
  return resolvePlatform(platform) === "linux"
    ? join(paths.osHome, ".config", "autostart", TRAY_DESKTOP_FILE)
    : join(paths.osHome, "Library", "LaunchAgents", `${TRAY_LAUNCHD_LABEL}.plist`);
}

/**
 * Where the node writes its log files, from its service profile. `null` for a
 * journald-logged system service.
 */
export function resolveNodeLogsDir(
  status: Pick<NodeServiceStatus, "profile" | "logMode">,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  if (status.logMode === "journald") return null;
  const override = env.TINYCLOUD_NODE_CONFIG_ROOT?.trim();
  if (override && (status.profile === "macos-user" || status.profile === "linux-user")) {
    return join(override, "logs");
  }
  const home = env.HOME ?? homedir();
  if (status.profile === "macos-user") {
    return join(home, "Library", "Logs", "TinyCloud Node");
  }
  if (status.profile === "linux-user") {
    return env.XDG_STATE_HOME ? join(env.XDG_STATE_HOME, "tinycloud-node") : join(home, ".local", "state", "tinycloud-node");
  }
  return null;
}

function parseVersionTriple(raw: string | null | undefined): [number, number, number] | null {
  const match = raw ? /^v?(\d+)\.(\d+)\.(\d+)/.exec(raw.trim()) : null;
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** The pinned node release when `running` is older than it; otherwise null. */
export function nodeUpdateAvailable(running: string | null, recommended: string = loadNodeRelease().recommended): string | null {
  const have = parseVersionTriple(running);
  const want = parseVersionTriple(recommended);
  if (!have || !want) return null;
  for (let i = 0; i < 3; i++) {
    if (want[i]! > have[i]!) return recommended;
    if (want[i]! < have[i]!) return null;
  }
  return null;
}

/** Directory of this CLI package (holds `package.json`). */
export function cliPackageDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [resolve(here, ".."), resolve(here, "../..")]) {
    try {
      const pkg = JSON.parse(readFileSync(join(candidate, "package.json"), "utf8")) as { name?: unknown };
      if (pkg.name === "@tinycloud/cli") return candidate;
    } catch {
      // Not the package root.
    }
  }
  return null;
}

function readCliVersion(packageDir: string | null): string | null {
  if (!packageDir) return null;
  try {
    const pkg = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    return null;
  }
}

/** Command that applies the available CLI and/or node update. */
export function updateCommand(updates: Omit<TrayUpdates, "command">): string | null {
  if (updates.installKind === "homebrew" && (updates.cliAvailable || updates.nodeAvailable)) {
    return "brew upgrade tinycloudlabs/tap/tinycloud";
  }
  if (updates.cliAvailable && updates.nodeAvailable) return "tinycloud upgrade && tinycloud node update";
  if (updates.cliAvailable) return "tinycloud upgrade";
  if (updates.nodeAvailable) return "tinycloud node update";
  return null;
}

function emptyStorage(): NodeStorageBreakdown {
  return { totalBytes: 0, databaseBytes: 0, blocksBytes: 0, sqlBytes: 0, duckdbBytes: 0, otherBytes: 0, formatted: "0 B" };
}

function linkFromStatus(status: NodeServiceStatus | null): TrayLinkSnapshot {
  const enabled = Boolean(status?.linkName);
  return {
    enabled,
    linkName: status?.linkName ?? null,
    localUrl: status?.localUrl ?? null,
    certNotAfter: status?.certNotAfter ?? null,
    linkListener: status?.linkListener ?? (enabled ? "stopped" : "disabled"),
    error: status?.linkListenerError ?? null,
  };
}

async function remoteFromState(
  paths: LocalNodePaths,
  status: NodeServiceStatus | null,
  deps: RemoteDeps | undefined,
): Promise<RemoteStatusResult> {
  const remote = readLocalNodeRemoteState(paths);
  if (remote?.provider === "tinycloud-link") {
    // `service status` already carries the tunnel fields; no extra node calls needed.
    const connected = status?.tunnelConnected === true;
    return {
      enabled: true,
      active: connected,
      connected,
      provider: "tinycloud-link",
      mode: "tinycloud-link",
      url: status?.tunnelRemoteUrl ?? remote.url,
      target: remote.target,
      lanUrl: status?.localUrl ?? remote.lanUrl ?? null,
      linkName: status?.linkName ?? remote.linkName ?? null,
      certNotAfter: status?.certNotAfter ?? null,
      serviceUrl: remote.serviceUrl ?? null,
      lastError: status?.tunnelLastError ?? null,
    };
  }
  if (remote === null && status?.tunnelEnabled === true) {
    const connected = status.tunnelConnected === true;
    return {
      enabled: true,
      active: connected,
      connected,
      provider: "tinycloud-link",
      mode: "tinycloud-link",
      url: status.tunnelRemoteUrl ?? (status.linkName ? `https://${status.linkName}.tinycloud.link` : null),
      target: nodeLocalUrl(status),
      lanUrl: status.localUrl ?? null,
      linkName: status.linkName ?? null,
      certNotAfter: status.certNotAfter ?? null,
      serviceUrl: null,
      lastError: status.tunnelLastError ?? null,
    };
  }
  return getRemoteAccessStatus({ paths, deps });
}

export async function collectTraySnapshot(options: {
  readonly paths?: LocalNodePaths;
  readonly fetchImpl?: typeof fetch;
  readonly nodeBin?: string;
  readonly remoteDeps?: RemoteDeps;
  readonly platform?: NodeJS.Platform;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Running CLI version and package directory (defaults: this package). */
  readonly cliVersion?: string | null;
  readonly cliPackageDir?: string | null;
  readonly updateCachePath?: string;
  readonly recommendedNodeVersion?: string;
} = {}): Promise<TraySnapshot> {
  const paths = options.paths ?? resolveLocalNodePaths();
  const env = options.env ?? options.remoteDeps?.env ?? process.env;
  const platform = options.platform ?? process.platform;

  let status: NodeServiceStatus | null = null;
  let error: string | null = null;
  try {
    status = getServiceStatus(resolveNodeControl(paths, { ...options.remoteDeps, env }, options.nodeBin));
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  const url = status ? nodeLocalUrl(status) : NODE_SERVICE_LOCAL_URL;
  const port = status?.publicApi.port ?? NODE_SERVICE_DEFAULT_PORT;
  const probe = await probeNodeHealthAndInfo(url, options.fetchImpl);
  const dataDir = status?.dataPath ?? null;
  const storage = dataDir ? measureNodeStorage(dataDir, { platform }) : emptyStorage();
  const connected = await inspectConnectedClients(dataDir ?? join(paths.root, ".no-data"), {
    profilesDir: paths.profilesDir,
    port,
    platform,
  });
  const remote = await remoteFromState(paths, status, { ...options.remoteDeps, env });

  const packageDir = options.cliPackageDir === undefined ? cliPackageDir() : options.cliPackageDir;
  const cliVersion = options.cliVersion === undefined ? readCliVersion(packageDir) : options.cliVersion;
  const cliAvailable = cliVersion
    ? readUpdateCheck(cliVersion, options.updateCachePath ?? join(paths.tinycloudDir, "update-check.json")).version
    : null;
  const nodeVersion = probe.version ?? status?.version ?? null;
  const installKind = packageDir ? detectInstallKind(packageDir, process.cwd(), env.HOME ?? homedir()) : "unknown";
  const partialUpdates = {
    cliAvailable,
    nodeAvailable: nodeUpdateAvailable(nodeVersion, options.recommendedNodeVersion),
    installKind,
  };

  const state: TraySnapshot["state"] = probe.healthy
    ? "running"
    : status?.state === "running" || status?.state === "starting" || status?.state === "error"
      ? "degraded"
      : status?.state === "not-installed"
        ? "not-installed"
        : "stopped";

  return {
    state,
    url,
    port,
    nodeDid: probe.nodeId ?? status?.nodeDid ?? null,
    nodeVersion,
    serviceManager: status?.manager ?? null,
    pid: status?.pid ?? null,
    dataDir,
    logsDir: status ? resolveNodeLogsDir(status, env) : null,
    configPath: status?.configPath ?? null,
    keyBackend: status?.keyBackend ?? null,
    nodeEnabledAtLogin: status?.enabledAtLogin === true,
    autostartEnabled: existsSync(trayAutostartFile(paths, platform === "darwin" ? "darwin" : "linux")),
    storage,
    connected,
    link: linkFromStatus(status),
    remote,
    updates: { ...partialUpdates, command: updateCommand(partialUpdates) },
    error,
    checkedAt: new Date().toISOString(),
  };
}

export function resolveTrayAssetPath(filename: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../../assets/tray", filename),
    resolve(here, "../assets/tray", filename),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new CLIError("TRAY_ASSET_MISSING", `Tray asset not found: ${filename}`, ExitCode.NOT_FOUND);
}

/**
 * Quote one `Exec=` argument per the Desktop Entry spec: inside double quotes,
 * `"`, `` ` ``, `$` and `\` are backslash-escaped; then the string-value escape
 * doubles every backslash; `%` becomes `%%` so it is never a field code.
 */
export function quoteDesktopExecArg(value: string): string {
  const quoted = value.replace(/[\\"`$]/g, (c) => `\\${c}`);
  return `"${quoted.replace(/\\/g, "\\\\").replace(/%/g, "%%")}"`;
}

/** `python3` for the Linux tray: first on PATH, then the system locations. */
export function resolvePython3(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const dirs = (env.PATH ?? "").split(":").filter((dir) => dir.startsWith("/"));
  for (const candidate of [...dirs.map((dir) => join(dir, "python3")), "/usr/bin/python3", "/usr/local/bin/python3"]) {
    if (isExecutableFile(candidate)) return resolve(candidate);
  }
  throw new CLIError(
    "PYTHON3_NOT_FOUND",
    "The Linux tray needs python3 with GTK bindings.",
    ExitCode.NOT_FOUND,
    { hint: "Install python3 and the GTK/AppIndicator bindings (Debian/Ubuntu: `sudo apt install python3-gi gir1.2-ayatanaappindicator3-0.1`)." },
  );
}

export function renderLinuxTrayDesktopEntry(options: {
  readonly cliBin: string;
  readonly trayScript: string;
  readonly pythonBin: string;
}): string {
  const pythonBin = assertAbsoluteCleanPath(options.pythonBin, "python3 binary");
  const trayScript = assertAbsoluteCleanPath(options.trayScript, "linux-tray.py");
  const cliBin = assertAbsoluteCleanPath(options.cliBin, "tinycloud CLI binary");

  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.0",
    "Name=TinyCloud Local Node",
    "Comment=Local TinyCloud Personal Node Status & Control",
    `Exec=${[pythonBin, trayScript, "--cli", cliBin].map(quoteDesktopExecArg).join(" ")}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

function xmlEsc(value: string): string {
  assertCleanValue(value, "plist value");
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function safeRealpath(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

/**
 * The stable Homebrew symlink (`/opt/homebrew/bin/tinycloud` or
 * `/usr/local/bin/tinycloud`) for a CLI path inside `Cellar/tinycloud/<version>`,
 * so a LaunchAgent keeps working across `brew upgrade`.
 */
export function stableHomebrewCliPath(
  cliPath: string,
  links: readonly string[] = HOMEBREW_CLI_LINKS,
): string | null {
  if (!cliPath.includes("/Cellar/tinycloud/")) return null;
  for (const link of links) {
    if (!isExecutableFile(link)) continue;
    const target = safeRealpath(link);
    if (target && target.includes("/Cellar/tinycloud/")) return link;
  }
  return null;
}

export function resolveCliBinaryPath(options: {
  readonly argv1?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly packagedCandidates?: readonly string[];
  readonly homebrewLinks?: readonly string[];
} = {}): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const packaged = options.packagedCandidates ?? [resolve(here, "../../bin/tinycloud"), resolve(here, "../bin/tinycloud")];
  const prefer = (candidate: string): string => stableHomebrewCliPath(candidate, options.homebrewLinks) ?? candidate;
  for (const candidate of packaged) {
    if (isExecutableFile(candidate)) return prefer(candidate);
  }

  const argv1 = options.argv1?.trim();
  if (argv1) {
    const resolvedArgv = resolve(assertCleanValue(argv1, "tinycloud CLI path"));
    if (isExecutableFile(resolvedArgv)) return prefer(resolvedArgv);
  }

  const env = options.env ?? process.env;
  const pathDirs = (env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of [...pathDirs, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) {
    const candidate = join(dir, "tinycloud");
    if (isExecutableFile(candidate)) return prefer(resolve(candidate));
  }

  throw new CLIError(
    "CLI_BINARY_NOT_FOUND",
    "Could not locate an executable tinycloud CLI binary.",
    ExitCode.NOT_FOUND,
  );
}

function buildSanitizedLaunchdPath(
  cliBin: string,
  env: Readonly<Record<string, string | undefined>>,
): string {
  const rawSegments = [
    dirname(process.execPath),
    dirname(cliBin),
    ...(env.PATH ? env.PATH.split(":") : []),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const seg of rawSegments) {
    const trimmed = seg.trim();
    if (!trimmed || !trimmed.startsWith("/") || /[\0\r\n]/.test(trimmed)) continue;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out.join(":");
}

export function renderMacosTrayLaunchdPlist(options: {
  readonly menubarBinary: string;
  readonly cliBin: string;
  readonly logFile: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly tcHome?: string;
}): string {
  const menubarBinary = assertAbsoluteCleanPath(options.menubarBinary, MENUBAR_BINARY_NAME);
  const cliBin = assertAbsoluteCleanPath(options.cliBin, "tinycloud CLI binary");
  const logFile = assertAbsoluteCleanPath(options.logFile, "tray log");
  const pathEnv = buildSanitizedLaunchdPath(cliBin, options.env ?? process.env);
  const tcHome = options.tcHome ? assertAbsoluteCleanPath(options.tcHome, "TC_HOME") : undefined;

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    `  <string>${TRAY_LAUNCHD_LABEL}</string>`,
    "  <key>ProgramArguments</key>",
    "  <array>",
    `    <string>${xmlEsc(menubarBinary)}</string>`,
    "    <string>--cli</string>",
    `    <string>${xmlEsc(cliBin)}</string>`,
    "  </array>",
    "  <key>EnvironmentVariables</key>",
    "  <dict>",
    "    <key>PATH</key>",
    `    <string>${xmlEsc(pathEnv)}</string>`,
    ...(tcHome ? ["    <key>TC_HOME</key>", `    <string>${xmlEsc(tcHome)}</string>`] : []),
    "  </dict>",
    "  <key>LimitLoadToSessionType</key>",
    "  <string>Aqua</string>",
    "  <key>ProcessType</key>",
    "  <string>Interactive</string>",
    "  <key>RunAtLoad</key>",
    "  <true/>",
    // Relaunch after a crash, but a clean "Quit Menu Bar" (exit 0) stays quit.
    "  <key>KeepAlive</key>",
    "  <dict>",
    "    <key>SuccessfulExit</key>",
    "    <false/>",
    "  </dict>",
    "  <key>StandardOutPath</key>",
    `  <string>${xmlEsc(logFile)}</string>`,
    "  <key>StandardErrorPath</key>",
    `  <string>${xmlEsc(logFile)}</string>`,
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

export interface TrayLaunchDeps {
  readonly platform?: ServicePlatform;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly uid?: number;
  readonly spawnFn?: (command: string, args: readonly string[]) => { readonly pid: number | undefined };
  readonly compileSwift?: (srcPath: string, outPath: string) => void;
  readonly run?: ServiceCommandRunner;
  /** Prebuilt menu bar helpers to prefer over compiling. */
  readonly prebuiltMenubar?: readonly string[];
  readonly sleepMs?: (ms: number) => void;
}

function sha256Hex(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Prebuilt menu bar helpers shipped next to the CLI (Homebrew installs one under `libexec/bin`). */
export function prebuiltMenubarCandidates(cliBin: string): string[] {
  const real = safeRealpath(cliBin) ?? cliBin;
  const dirs = [
    dirname(real),
    resolve(dirname(real), "../libexec/bin"),
    resolve(dirname(cliBin), "../libexec/bin"),
    resolve(dirname(cliBin), "../opt/tinycloud/libexec/bin"),
  ];
  const libexecIdx = real.indexOf("/libexec/");
  if (libexecIdx !== -1) {
    dirs.unshift(join(real.slice(0, libexecIdx + "/libexec".length), "bin"));
  }
  return [...new Set(dirs.map((dir) => join(dir, MENUBAR_BINARY_NAME)))];
}

export function compileMacosMenubarIfNeeded(options: {
  readonly swiftSource: string;
  readonly outputBinary: string;
  readonly prebuilt?: readonly string[];
  readonly compileSwift?: (srcPath: string, outPath: string) => void;
}): { readonly path: string; readonly source: "prebuilt" | "cached" | "compiled" } {
  for (const candidate of options.prebuilt ?? []) {
    if (isExecutableFile(candidate)) return { path: candidate, source: "prebuilt" };
  }

  const outputBinary = assertAbsoluteCleanPath(options.outputBinary, MENUBAR_BINARY_NAME);
  const stampFile = `${outputBinary}.sha256`;
  const sourceHash = sha256Hex(options.swiftSource);
  let stamp: string | null = null;
  try {
    stamp = readFileSync(stampFile, "utf8").trim();
  } catch {
    // No stamp yet.
  }
  if (stamp === sourceHash && isExecutableFile(outputBinary)) {
    return { path: outputBinary, source: "cached" };
  }

  mkdirSync(dirname(outputBinary), { recursive: true, mode: 0o700 });
  const tempBinary = `${outputBinary}.${process.pid}.tmp`;
  try {
    if (options.compileSwift) {
      options.compileSwift(options.swiftSource, tempBinary);
    } else {
      const res = spawnSync("swiftc", ["-O", options.swiftSource, "-o", tempBinary], { encoding: "utf8" });
      if ((res.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
        throw new CLIError(
          "TRAY_BUILD_TOOL_MISSING",
          "Building the macOS menu bar helper needs the Swift compiler (swiftc).",
          ExitCode.NOT_FOUND,
          { hint: "Install the Xcode Command Line Tools (`xcode-select --install`), or install with Homebrew (`brew install tinycloudlabs/tap/tinycloud`), which ships the menu bar helper prebuilt." },
        );
      }
      if (res.status !== 0) {
        throw new CLIError(
          "TRAY_BUILD_FAILED",
          `Failed to compile the macOS menu bar helper with swiftc: ${(res.stderr || res.stdout || "").trim()}`,
          ExitCode.ERROR,
          { hint: "Run `xcode-select --install` to repair the Command Line Tools, or install with Homebrew (`brew install tinycloudlabs/tap/tinycloud`)." },
        );
      }
    }
    renameSync(tempBinary, outputBinary);
  } finally {
    try { unlinkSync(tempBinary); } catch { /* renamed or never written */ }
  }
  writePrivateFileAtomic(stampFile, `${sourceHash}\n`, 0o600);
  return { path: outputBinary, source: "compiled" };
}

function resolveMenubarBinary(paths: LocalNodePaths, cliBin: string, deps: TrayLaunchDeps): string {
  return compileMacosMenubarIfNeeded({
    swiftSource: resolveTrayAssetPath("macos-menubar.swift"),
    outputBinary: join(paths.trayDir, MENUBAR_BINARY_NAME),
    prebuilt: deps.prebuiltMenubar ?? prebuiltMenubarCandidates(cliBin),
    compileSwift: deps.compileSwift,
  }).path;
}

/** PID of a running tray helper started from `helperPath`, if any. */
function findRunningHelper(helperPath: string, run: ServiceCommandRunner): number | null {
  try {
    const res = run(["pgrep", "-f", "--", helperPath]);
    if (res.status !== 0) return null;
    const pid = Number.parseInt((res.stdout ?? "").trim().split(/\s+/)[0] ?? "", 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function defaultSleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export interface TrayLaunchResult {
  readonly launched: boolean;
  readonly alreadyRunning: boolean;
  readonly platform: ServicePlatform;
  readonly pid: number | null;
  readonly helperPath: string;
}

export function launchTrayApp(options: {
  readonly cliBin: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: TrayLaunchDeps;
}): TrayLaunchResult {
  const deps = options.deps ?? {};
  const platform = resolvePlatform(deps.platform);
  const env = deps.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths();
  const run = deps.run ?? defaultCommandRunner;
  const spawnFn = deps.spawnFn ?? ((cmd, args) => {
    const child = spawn(cmd, [...args], { detached: true, stdio: "ignore" });
    child.unref();
    return { pid: child.pid };
  });

  if (platform === "linux") {
    if (!env.DISPLAY && !env.WAYLAND_DISPLAY) {
      throw new CLIError(
        "NO_GRAPHICAL_SESSION",
        "No DISPLAY or WAYLAND_DISPLAY found; cannot launch graphical system tray.",
        ExitCode.ERROR,
        { hint: "Use `tinycloud node tray --once` or `tinycloud node tray --watch` in headless environments." },
      );
    }
    const script = resolveTrayAssetPath("linux-tray.py");
    const running = findRunningHelper(script, run);
    if (running !== null) {
      return { launched: false, alreadyRunning: true, platform, pid: running, helperPath: script };
    }
    const { pid } = spawnFn(resolvePython3(env), [script, "--cli", options.cliBin]);
    return { launched: true, alreadyRunning: false, platform, pid: pid ?? null, helperPath: script };
  }

  const helperPath = resolveMenubarBinary(paths, options.cliBin, deps);
  const running = findRunningHelper(helperPath, run);
  if (running !== null) {
    return { launched: false, alreadyRunning: true, platform, pid: running, helperPath };
  }
  if (existsSync(trayAutostartFile(paths, platform))) {
    // Installed as a LaunchAgent: let launchd own the one instance.
    const uid = deps.uid ?? process.getuid?.() ?? 0;
    const res = run(["launchctl", "kickstart", `gui/${uid}/${TRAY_LAUNCHD_LABEL}`]);
    if (res.status === 0) {
      return { launched: true, alreadyRunning: false, platform, pid: findRunningHelper(helperPath, run), helperPath };
    }
  }
  const { pid } = spawnFn(helperPath, ["--cli", options.cliBin]);
  return { launched: true, alreadyRunning: false, platform, pid: pid ?? null, helperPath };
}

export function installTrayAutostart(options: {
  readonly cliBin: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: TrayLaunchDeps;
}): { readonly installed: true; readonly platform: ServicePlatform; readonly file: string; readonly loaded: boolean } {
  const deps = options.deps ?? {};
  const platform = resolvePlatform(deps.platform);
  const paths = options.paths ?? resolveLocalNodePaths();
  const env = deps.env ?? process.env;
  const file = trayAutostartFile(paths, platform);
  const dir = dirname(file);
  assertNoSymlinkPath(dir, paths.osHome);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertNoSymlinkPath(file, dir);

  if (platform === "linux") {
    const content = renderLinuxTrayDesktopEntry({
      cliBin: options.cliBin,
      trayScript: resolveTrayAssetPath("linux-tray.py"),
      pythonBin: resolvePython3(env),
    });
    writePrivateFileAtomic(file, content, 0o600);
    return { installed: true, platform, file, loaded: false };
  }

  mkdirSync(paths.logsDir, { recursive: true, mode: 0o700 });
  const plist = renderMacosTrayLaunchdPlist({
    menubarBinary: resolveMenubarBinary(paths, options.cliBin, deps),
    cliBin: options.cliBin,
    logFile: join(paths.logsDir, "tray.log"),
    env,
    tcHome: paths.osHome,
  });
  let previous: string | null = null;
  try {
    previous = readFileSync(file, "utf8");
  } catch {
    // First install.
  }
  writePrivateFileAtomic(file, plist, 0o600);

  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const run = deps.run ?? defaultCommandRunner;
  const sleep = deps.sleepMs ?? defaultSleepMs;
  const target = `gui/${uid}/${TRAY_LAUNCHD_LABEL}`;
  const isLoaded = (): boolean => {
    try {
      return run(["launchctl", "print", target]).status === 0;
    } catch {
      return false;
    }
  };
  // An identical, already-loaded agent stays as is (the menu bar may be the caller).
  if (previous === plist && isLoaded()) {
    return { installed: true, platform, file, loaded: true };
  }
  // Replace any loaded copy, then load the new definition. bootstrap can race
  // a bootout that is still tearing down, so retry briefly.
  try {
    run(["launchctl", "bootout", target]);
  } catch {
    // Not loaded.
  }
  let loaded = false;
  for (let attempt = 0; attempt < 5 && !loaded; attempt++) {
    if (attempt > 0) sleep(200 * attempt);
    try {
      loaded = run(["launchctl", "bootstrap", `gui/${uid}`, file]).status === 0;
    } catch {
      loaded = false;
    }
  }
  return { installed: true, platform, file, loaded };
}

/**
 * Remove the login item. A helper that is already running keeps running until
 * it is quit, so turning off "Start at Login" from the menu never closes it.
 */
export function uninstallTrayAutostart(options: {
  readonly paths?: LocalNodePaths;
  readonly deps?: TrayLaunchDeps;
} = {}): { readonly removed: boolean; readonly platform: ServicePlatform; readonly file: string } {
  const deps = options.deps ?? {};
  const platform = resolvePlatform(deps.platform);
  const paths = options.paths ?? resolveLocalNodePaths();
  const file = trayAutostartFile(paths, platform);

  let removed = false;
  try {
    unlinkSync(file);
    removed = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw error;
  }
  return { removed, platform, file };
}
