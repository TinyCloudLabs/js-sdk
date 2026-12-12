import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import {
  isExecutableFile,
  inspectConnectedClients,
  measureNodeStorage,
  probeNodeHealthAndInfo,
  readLocalNodeState,
  resolveLocalNodePaths,
  writePrivateFileAtomic,
  type ConnectedClientsSnapshot,
  type LocalNodePaths,
  type NodeStorageBreakdown,
  type ServiceManagerKind,
} from "./local-node.js";
import { NODE_SERVICE_DEFAULT_PORT } from "./node-release.js";
import {
  getLinkLanStatus,
  getRemoteAccessStatus,
  type LinkStatusResult,
  type RemoteDeps,
  type RemoteStatusResult,
} from "./node-remote.js";
import { getLocalNodeServiceStatus, type NodeServiceDeps } from "./node-service.js";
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

export interface TrayLinkSnapshot extends LinkStatusResult {
  readonly needsRenewal: boolean;
}

export interface TraySnapshot {
  readonly state: "running" | "stopped" | "degraded";
  readonly url: string;
  readonly port: number;
  readonly nodeDid: string | null;
  readonly nodeVersion: string | null;
  readonly serviceManager: ServiceManagerKind;
  readonly pid: number | null;
  readonly storage: NodeStorageBreakdown;
  readonly connected: ConnectedClientsSnapshot;
  readonly link?: TrayLinkSnapshot;
  readonly remote: RemoteStatusResult;
  readonly checkedAt: string;
}

export function linkNeedsRenewal(link: LinkStatusResult): boolean {
  if (!link.enabled) return false;
  if (link.delegationStatus === "expired" || link.delegationStatus === "expiring-soon") {
    return true;
  }
  return (
    link.delegationDaysRemaining !== null &&
    link.delegationDaysRemaining !== undefined &&
    link.delegationDaysRemaining <= 14
  );
}

export async function collectTraySnapshot(options: {
  readonly paths?: LocalNodePaths;
  readonly fetchImpl?: typeof fetch;
  readonly serviceDeps?: NodeServiceDeps;
  readonly remoteDeps?: RemoteDeps;
} = {}): Promise<TraySnapshot> {
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: options.serviceDeps?.homeDir });
  const localState = readLocalNodeState(paths.stateFile);
  const port = localState?.port ?? NODE_SERVICE_DEFAULT_PORT;
  const url = localState?.url ?? `http://127.0.0.1:${port}`;
  const serviceStatus = getLocalNodeServiceStatus({ paths, deps: options.serviceDeps });
  const probe = await probeNodeHealthAndInfo(url, options.fetchImpl);
  const storage = measureNodeStorage(localState?.dataDir ?? paths.dataDir);
  const connected = await inspectConnectedClients(localState?.dataDir ?? paths.dataDir, {
    profilesDir: paths.profilesDir,
    port,
  });
  const [link, remote] = await Promise.all([
    getLinkLanStatus({ paths, deps: options.remoteDeps }),
    getRemoteAccessStatus({ paths, deps: options.remoteDeps }),
  ]);
  const trayLink: TrayLinkSnapshot = {
    ...link,
    delegationStatus: link.delegationStatus ?? null,
    delegationExpiresAt: link.delegationExpiresAt ?? null,
    delegationDaysRemaining: link.delegationDaysRemaining ?? null,
    needsRenewal: linkNeedsRenewal(link),
  };

  const state: TraySnapshot["state"] = probe.healthy
    ? "running"
    : serviceStatus.running
      ? "degraded"
      : "stopped";

  return {
    state,
    url,
    port,
    nodeDid: probe.nodeId ?? localState?.nodeDid ?? null,
    nodeVersion: probe.version ?? localState?.nodeVersion ?? null,
    serviceManager: serviceStatus.serviceManager,
    pid: serviceStatus.pid,
    storage,
    connected,
    link: trayLink,
    remote,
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

export function renderLinuxTrayDesktopEntry(options: {
  readonly cliBin: string;
  readonly trayScript: string;
  readonly pythonBin?: string;
}): string {
  const pythonBin = assertAbsoluteCleanPath(options.pythonBin ?? "/usr/bin/python3", "python3 binary");
  const trayScript = assertAbsoluteCleanPath(options.trayScript, "linux-tray.py");
  const cliBin = assertAbsoluteCleanPath(options.cliBin, "tinycloud CLI binary");

  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.0",
    "Name=TinyCloud Local Node",
    "Comment=Local TinyCloud Personal Node Status & Control",
    `Exec="${pythonBin}" "${trayScript}" --cli "${cliBin}"`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

function xmlEsc(value: string): string {
  assertCleanValue(value, "plist value");
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function resolveCliBinaryPath(options: {
  readonly argv1?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
} = {}): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const packaged = [resolve(here, "../../bin/tinycloud"), resolve(here, "../bin/tinycloud")];
  for (const candidate of packaged) {
    if (isExecutableFile(candidate)) return candidate;
  }

  const argv1 = options.argv1?.trim();
  if (argv1) {
    const resolvedArgv = resolve(assertCleanValue(argv1, "tinycloud CLI path"));
    if (isExecutableFile(resolvedArgv)) return resolvedArgv;
  }

  const env = options.env ?? process.env;
  const pathDirs = (env.PATH ?? "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin")
    .split(":")
    .filter(Boolean);
  for (const dir of [...pathDirs, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) {
    const candidate = join(dir, "tinycloud");
    if (isExecutableFile(candidate)) return resolve(candidate);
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
    if (!trimmed || /[\0\r\n]/.test(trimmed)) continue;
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
  const menubarBinary = assertAbsoluteCleanPath(options.menubarBinary, "tinycloud-node-menubar");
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
    "  <key>RunAtLoad</key>",
    "  <true/>",
    "  <key>KeepAlive</key>",
    "  <true/>",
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
}

export function compileMacosMenubarIfNeeded(
  swiftSource: string,
  outputBinary: string,
  compileSwift?: (srcPath: string, outPath: string) => void,
): string {
  mkdirSync(dirname(outputBinary), { recursive: true, mode: 0o700 });
  let needsBuild = !existsSync(outputBinary);
  if (!needsBuild) {
    needsBuild = statSync(swiftSource).mtimeMs > statSync(outputBinary).mtimeMs;
  }
  if (needsBuild) {
    if (compileSwift) {
      compileSwift(swiftSource, outputBinary);
    } else {
      const res = spawnSync("swiftc", ["-O", swiftSource, "-o", outputBinary], { encoding: "utf8" });
      if (res.status !== 0) {
        throw new CLIError(
          "TRAY_BUILD_FAILED",
          `Failed to compile macOS menu bar helper with swiftc: ${(res.stderr || res.stdout || "").trim()}`,
          ExitCode.ERROR,
        );
      }
    }
  }
  return outputBinary;
}

export function launchTrayApp(options: {
  readonly cliBin: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: TrayLaunchDeps;
}): { readonly launched: true; readonly platform: ServicePlatform; readonly pid: number | null; readonly helperPath: string } {
  const deps = options.deps ?? {};
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const env = deps.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths();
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
    const { pid } = spawnFn("python3", [script, "--cli", options.cliBin]);
    return { launched: true, platform, pid: pid ?? null, helperPath: script };
  }

  const swiftSrc = resolveTrayAssetPath("macos-menubar.swift");
  const outBin = join(paths.binDir, "tinycloud-node-menubar");
  compileMacosMenubarIfNeeded(swiftSrc, outBin, deps.compileSwift);
  const { pid } = spawnFn(outBin, ["--cli", options.cliBin]);
  return { launched: true, platform, pid: pid ?? null, helperPath: outBin };
}

export function installTrayAutostart(options: {
  readonly cliBin: string;
  readonly paths?: LocalNodePaths;
  readonly deps?: TrayLaunchDeps;
}): { readonly installed: true; readonly platform: ServicePlatform; readonly file: string } {
  const deps = options.deps ?? {};
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const paths = options.paths ?? resolveLocalNodePaths();

  if (platform === "linux") {
    const desktopDir = join(paths.osHome, ".config", "autostart");
    assertNoSymlinkPath(desktopDir, paths.osHome);
    mkdirSync(desktopDir, { recursive: true, mode: 0o700 });
    const file = join(desktopDir, TRAY_DESKTOP_FILE);
    assertNoSymlinkPath(file, desktopDir);
    const content = renderLinuxTrayDesktopEntry({
      cliBin: options.cliBin,
      trayScript: resolveTrayAssetPath("linux-tray.py"),
    });
    writePrivateFileAtomic(file, content, 0o600);
    return { installed: true, platform, file };
  }

  const agentsDir = join(paths.osHome, "Library", "LaunchAgents");
  assertNoSymlinkPath(agentsDir, paths.osHome);
  mkdirSync(agentsDir, { recursive: true, mode: 0o700 });
  const file = join(agentsDir, `${TRAY_LAUNCHD_LABEL}.plist`);
  assertNoSymlinkPath(file, agentsDir);
  const swiftSrc = resolveTrayAssetPath("macos-menubar.swift");
  const outBin = join(paths.binDir, "tinycloud-node-menubar");
  compileMacosMenubarIfNeeded(swiftSrc, outBin, deps.compileSwift);
  const plist = renderMacosTrayLaunchdPlist({
    menubarBinary: outBin,
    cliBin: options.cliBin,
    logFile: join(paths.logsDir, "tray.log"),
    env: deps.env ?? process.env,
    tcHome: paths.osHome,
  });
  writePrivateFileAtomic(file, plist, 0o600);
  return { installed: true, platform, file };
}

export function uninstallTrayAutostart(options: {
  readonly paths?: LocalNodePaths;
  readonly deps?: TrayLaunchDeps;
} = {}): { readonly removed: boolean; readonly platform: ServicePlatform; readonly file: string } {
  const deps = options.deps ?? {};
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const paths = options.paths ?? resolveLocalNodePaths();
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const run = deps.run ?? defaultCommandRunner;
  const file = platform === "linux"
    ? join(paths.osHome, ".config", "autostart", TRAY_DESKTOP_FILE)
    : join(paths.osHome, "Library", "LaunchAgents", `${TRAY_LAUNCHD_LABEL}.plist`);

  if (platform === "darwin") {
    try {
      run(["launchctl", "bootout", `gui/${uid}/${TRAY_LAUNCHD_LABEL}`]);
    } catch {
      // Ignore if launchctl is unavailable or agent is not loaded.
    }
  }

  let removed = false;
  try {
    unlinkSync(file);
    removed = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw error;
  }
  return { removed, platform, file };
}
