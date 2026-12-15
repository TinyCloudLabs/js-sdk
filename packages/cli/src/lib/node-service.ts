import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import {
  ensureLocalNodeDirs,
  isProcessRunning,
  readLocalNodeState,
  readNodeSecretEnvForSpawn,
  redactSecret,
  resolveLocalNodePaths,
  writeLocalNodeState,
  writePrivateFileAtomic,
  type LocalNodePaths,
  type LocalNodeState,
  type ServiceManagerKind,
} from "./local-node.js";
import { NODE_BINARY_NAME, NODE_SERVICE_DEFAULT_HOST, NODE_SERVICE_DEFAULT_PORT } from "./node-release.js";
import {
  assertAbsoluteCleanPath,
  assertCleanValue,
  assertNoSymlinkPath,
  checkLinuxLinger,
  defaultCommandRunner,
  ensurePrivateLogFile,
  linuxLingerNotice,
  resolveServicePlatform,
  type ServiceCommandRunner,
  type ServicePlatform,
} from "./watch-service.js";

export const LOCAL_NODE_SYSTEMD_UNIT = "xyz.tinycloud.node.service";
export const LOCAL_NODE_LAUNCHD_LABEL = "xyz.tinycloud.node";

export type DetachedSpawnFn = (
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly outLog: string;
    readonly errLog: string;
  },
) => { readonly pid: number | undefined };

export interface NodeServiceDeps {
  readonly platform?: ServicePlatform;
  readonly homeDir?: string;
  readonly uid?: number;
  readonly run?: ServiceCommandRunner;
  readonly spawnDetached?: DetachedSpawnFn;
  readonly isPidAlive?: (pid: number) => boolean;
  readonly readPidCmdline?: (pid: number) => string | null;
  readonly sendSignal?: (pid: number, signal: NodeJS.Signals) => void;
  readonly checkLinger?: () => boolean | null;
  /** Account name for the commands in notices; defaults to `$USER`. */
  readonly user?: string;
}

/** Parses `systemctl show` output (`Key=value` lines, in any order). */
export function parseSystemdProperties(stdout: string): Map<string, string> {
  const properties = new Map<string, string>();
  for (const line of stdout.split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq > 0) properties.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return properties;
}

/** No user service manager: the node runs as a plain background process. Says what that means and how to switch. */
export function backgroundProcessNotice(
  installCommand = "tinycloud node service install",
  user: string | undefined = process.env.USER,
): string {
  const account = user !== undefined && /^[a-zA-Z0-9._-]+$/.test(user) ? user : "$USER";
  return "Note: this machine has no user service manager, so tinycloud-node runs as a background process. "
    + "It stops when the machine restarts and is not restarted if it exits. "
    + `To run it as a service, run: sudo loginctl enable-linger ${account}, then, in a new login session: ${installCommand}`;
}

/** The node runs as a background process, and user services are available now. */
export function userServicesAvailableNotice(installCommand = "tinycloud node service install"): string {
  return "Note: tinycloud-node runs as a background process, and user services are available now. "
    + `To run it as a service that starts with the machine, run: ${installCommand}`;
}

/** The install command that keeps this node's data directory. */
function serviceInstallCommand(paths: LocalNodePaths, state: LocalNodeState | null): string {
  const dataDir = state?.dataDir;
  if (dataDir === undefined || resolve(dataDir) === join(paths.root, "data")) {
    return "tinycloud node service install";
  }
  const quoted = /^[A-Za-z0-9_./-]+$/.test(dataDir) ? dataDir : `'${dataDir.replace(/'/g, "'\\''")}'`;
  return `tinycloud node service install --data-dir ${quoted}`;
}

export interface NodeServiceStatusResult {
  readonly installed: boolean;
  readonly running: boolean;
  readonly serviceManager: ServiceManagerKind;
  readonly serviceUnit: string;
  readonly serviceFile: string;
  readonly pid: number | null;
  readonly activeState: string;
  readonly lingerEnabled: boolean | null;
  readonly lingerNotice?: string;
  /** Set when the node runs as a plain background process rather than an OS service: what that means and how to switch. */
  readonly serviceNotice?: string;
  readonly binaryPath?: string;
  readonly url?: string;
  readonly nodeDid?: string;
}

export interface NodeServiceActionResult extends NodeServiceStatusResult {
  readonly action: "install" | "uninstall" | "start" | "stop" | "restart" | "status";
  readonly systemdUnitWritten: boolean;
  readonly launchdPlistWritten: boolean;
}

interface PidRecord {
  readonly pid: number;
  readonly startedAt: string;
  readonly binaryPath: string;
  readonly port: number;
}

function escapeXml(value: string): string {
  assertCleanValue(value, "plist field");
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeSystemdPercent(value: string, label: string): string {
  assertCleanValue(value, label);
  return value.replace(/%/g, "%%");
}

function escapeSystemdQuoted(value: string, label: string): string {
  assertCleanValue(value, label);
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%")}"`;
}

function escapeShellSingleQuote(value: string, label: string): string {
  assertCleanValue(value, label);
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function renderLocalNodeSystemdUnit(options: {
  readonly binaryPath: string;
  readonly configFile: string;
  readonly envFile: string;
  readonly dataDir: string;
  readonly stdoutLog: string;
  readonly stderrLog: string;
}): string {
  const binaryPath = assertAbsoluteCleanPath(options.binaryPath, "tinycloud-node binary");
  const configFile = assertAbsoluteCleanPath(options.configFile, "tinycloud.toml");
  const envFile = assertAbsoluteCleanPath(options.envFile, "node.env");
  const dataDir = assertAbsoluteCleanPath(options.dataDir, "data directory");
  const stdoutLog = assertAbsoluteCleanPath(options.stdoutLog, "stdout log");
  const stderrLog = assertAbsoluteCleanPath(options.stderrLog, "stderr log");

  return [
    "[Unit]",
    "Description=TinyCloud Local Personal Node",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    "UMask=0077",
    `WorkingDirectory=${escapeSystemdPercent(dataDir, "WorkingDirectory")}`,
    `EnvironmentFile=${escapeSystemdPercent(envFile, "EnvironmentFile")}`,
    `ExecStart=${escapeSystemdQuoted(binaryPath, "ExecStart binary")} serve --config ${escapeSystemdQuoted(configFile, "ExecStart config")}`,
    "KillMode=control-group",
    "SendSIGKILL=yes",
    "TimeoutStopSec=15",
    "Restart=on-failure",
    "RestartSec=5",
    `StandardOutput=append:${escapeSystemdPercent(stdoutLog, "StandardOutput")}`,
    `StandardError=append:${escapeSystemdPercent(stderrLog, "StandardError")}`,
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

export function renderMacosLaunchWrapper(options: {
  readonly binaryPath: string;
  readonly configFile: string;
  readonly envFile: string;
}): string {
  const binaryPath = assertAbsoluteCleanPath(options.binaryPath, "tinycloud-node binary");
  const configFile = assertAbsoluteCleanPath(options.configFile, "tinycloud.toml");
  const envFile = assertAbsoluteCleanPath(options.envFile, "node.env");

  return [
    "#!/bin/sh",
    "set -eu",
    `ENV_FILE=${escapeShellSingleQuote(envFile, "node.env")}`,
    'if [ ! -f "$ENV_FILE" ] || [ -L "$ENV_FILE" ]; then',
    '  echo "Refusing missing or symlinked node.env" >&2',
    "  exit 1",
    "fi",
    "while IFS='=' read -r k v || [ -n \"${k:-}\" ]; do",
    '  case "$k" in',
    '    ""|\\#*) continue ;;',
    '    TINYCLOUD_KEYS__TYPE)',
    '      if [ "$v" != "Static" ]; then echo "Invalid TINYCLOUD_KEYS__TYPE" >&2; exit 1; fi',
    '      export TINYCLOUD_KEYS__TYPE="$v"',
    "      ;;",
    '    TINYCLOUD_KEYS__SECRET)',
    '      case "$v" in',
    '        *[!A-Za-z0-9_-]*) echo "Invalid TINYCLOUD_KEYS__SECRET" >&2; exit 1 ;;',
    "      esac",
    '      if [ "${#v}" -lt 43 ]; then echo "TINYCLOUD_KEYS__SECRET too short" >&2; exit 1; fi',
    '      export TINYCLOUD_KEYS__SECRET="$v"',
    "      ;;",
    "    *)",
    '      echo "Unexpected key in node.env" >&2',
    "      exit 1",
    "      ;;",
    "  esac",
    'done < "$ENV_FILE"',
    'if [ -z "${TINYCLOUD_KEYS__TYPE:-}" ] || [ -z "${TINYCLOUD_KEYS__SECRET:-}" ]; then',
    '  echo "Incomplete node.env" >&2',
    "  exit 1",
    "fi",
    `exec ${escapeShellSingleQuote(binaryPath, "tinycloud-node")} serve --config ${escapeShellSingleQuote(configFile, "tinycloud.toml")}`,
    "",
  ].join("\n");
}

export function renderLocalNodeLaunchdPlist(options: {
  readonly wrapperPath: string;
  readonly dataDir: string;
  readonly stdoutLog: string;
  readonly stderrLog: string;
}): string {
  const wrapperPath = assertAbsoluteCleanPath(options.wrapperPath, "launch wrapper");
  const dataDir = assertAbsoluteCleanPath(options.dataDir, "data directory");
  const stdoutLog = assertAbsoluteCleanPath(options.stdoutLog, "stdout log");
  const stderrLog = assertAbsoluteCleanPath(options.stderrLog, "stderr log");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    `  <string>${escapeXml(LOCAL_NODE_LAUNCHD_LABEL)}</string>`,
    "  <key>ProgramArguments</key>",
    "  <array>",
    `    <string>${escapeXml(wrapperPath)}</string>`,
    "  </array>",
    "  <key>WorkingDirectory</key>",
    `  <string>${escapeXml(dataDir)}</string>`,
    "  <key>Umask</key>",
    "  <integer>63</integer>",
    "  <key>AbandonProcessGroup</key>",
    "  <false/>",
    "  <key>RunAtLoad</key>",
    "  <true/>",
    "  <key>KeepAlive</key>",
    "  <true/>",
    "  <key>ThrottleInterval</key>",
    "  <integer>5</integer>",
    "  <key>ProcessType</key>",
    "  <string>Background</string>",
    "  <key>StandardOutPath</key>",
    `  <string>${escapeXml(stdoutLog)}</string>`,
    "  <key>StandardErrorPath</key>",
    `  <string>${escapeXml(stderrLog)}</string>`,
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

export function detectServiceManager(deps: NodeServiceDeps = {}): {
  readonly platform: ServicePlatform;
  readonly manager: ServiceManagerKind;
  readonly systemdUnitFile: string;
  readonly launchdPlistFile: string;
} {
  const platform = deps.platform ?? resolveServicePlatform();
  const home = resolve(deps.homeDir ?? homedir());
  const systemdUnitFile = join(home, ".config", "systemd", "user", LOCAL_NODE_SYSTEMD_UNIT);
  const launchdPlistFile = join(home, "Library", "LaunchAgents", `${LOCAL_NODE_LAUNCHD_LABEL}.plist`);

  if (platform === "darwin") {
    return { platform, manager: "launchd-user", systemdUnitFile, launchdPlistFile };
  }

  const run = deps.run ?? defaultCommandRunner;
  const probe = run(["systemctl", "--user", "show-environment"]);
  const manager: ServiceManagerKind = probe.status === 0 ? "systemd-user" : "detached-pid";
  return { platform, manager, systemdUnitFile, launchdPlistFile };
}

function defaultSpawnDetached(
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly outLog: string;
    readonly errLog: string;
  },
): { readonly pid: number | undefined } {
  const flags = fsConstants.O_CREAT | fsConstants.O_APPEND | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0);
  const outFd = openSync(options.outLog, flags, 0o600);
  const errFd = openSync(options.errLog, flags, 0o600);
  try {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      detached: true,
      stdio: ["ignore", outFd, errFd],
    });
    child.unref();
    return { pid: child.pid };
  } finally {
    closeSync(outFd);
    closeSync(errFd);
  }
}

export function defaultIsPidAlive(pid: number): boolean {
  return isProcessRunning(pid);
}

export function defaultReadPidCmdline(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (process.platform === "linux") {
    try {
      const raw = readFileSync(`/proc/${pid}/cmdline`);
      return raw.toString("utf8").replace(/\0+/g, " ").trim();
    } catch {
      return null;
    }
  }
  const res = spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
  return res.status === 0 ? (res.stdout ?? "").trim() : null;
}

function readPidRecord(pidFile: string): PidRecord | null {
  try {
    const info = lstatSync(pidFile);
    if (info.isSymbolicLink() || !info.isFile()) return null;
    const parsed = JSON.parse(readFileSync(pidFile, "utf8")) as Partial<PidRecord>;
    if (typeof parsed.pid === "number" && Number.isInteger(parsed.pid) && parsed.pid > 0) {
      return parsed as PidRecord;
    }
    return null;
  } catch {
    return null;
  }
}

function removeFileIfExists(path: string): boolean {
  try {
    unlinkSync(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") return false;
    throw error;
  }
}

export function isMatchingProcess(
  pid: number,
  expectedMarkers: readonly string[],
  deps: NodeServiceDeps,
  requiredMarker?: string,
): boolean {
  const isAlive = deps.isPidAlive ?? defaultIsPidAlive;
  if (!isAlive(pid)) return false;
  const readCmdline = deps.readPidCmdline ?? defaultReadPidCmdline;
  const cmdline = readCmdline(pid);
  if (cmdline === null) return false;
  if (requiredMarker && requiredMarker.length > 0 && !cmdline.includes(requiredMarker)) {
    return false;
  }
  return expectedMarkers.some((marker) => marker.length > 0 && cmdline.includes(marker));
}

async function stopPidSafely(
  pidFile: string,
  expectedMarkers: readonly string[],
  deps: NodeServiceDeps,
  requiredMarker?: string,
): Promise<boolean> {
  const record = readPidRecord(pidFile);
  if (!record) {
    removeFileIfExists(pidFile);
    return false;
  }

  const sendSignal = deps.sendSignal ?? ((pid: number, sig: NodeJS.Signals) => process.kill(pid, sig));
  const isAlive = deps.isPidAlive ?? defaultIsPidAlive;
  if (!isMatchingProcess(record.pid, expectedMarkers, deps, requiredMarker)) {
    removeFileIfExists(pidFile);
    return false;
  }

  try {
    sendSignal(record.pid, "SIGTERM");
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ESRCH") {
      removeFileIfExists(pidFile);
      return false;
    }
    throw error;
  }

  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline && isAlive(record.pid)) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (isAlive(record.pid) && isMatchingProcess(record.pid, expectedMarkers, deps, requiredMarker)) {
    try {
      sendSignal(record.pid, "SIGKILL");
    } catch {
      // Ignore if exited right before SIGKILL.
    }
  }
  removeFileIfExists(pidFile);
  return true;
}

function ensureServiceTargetDir(filePath: string, home: string): void {
  const dir = dirname(filePath);
  assertNoSymlinkPath(dir, home);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertNoSymlinkPath(filePath, dir);
}

function runChecked(
  run: ServiceCommandRunner,
  argv: readonly string[],
  envFile: string,
  ignoreFailure = false,
): { readonly status: number | null; readonly stdout: string; readonly stderr: string } {
  const res = run(argv);
  const stdout = res.stdout ?? "";
  const stderr = res.stderr ?? "";
  if (!ignoreFailure && res.status !== 0) {
    const detail = redactSecret(stderr.trim() || stdout.trim() || `exit ${res.status}`, envFile);
    throw new CLIError("SERVICE_COMMAND_FAILED", `Command failed (${argv[0]}): ${detail}`, ExitCode.NODE_ERROR);
  }
  return { status: res.status, stdout, stderr };
}

function launchDetachedNode(
  paths: LocalNodePaths,
  binaryPath: string,
  port: number,
  deps: NodeServiceDeps,
): number | undefined {
  const existing = readPidRecord(paths.pidFile);
  if (existing && isMatchingProcess(existing.pid, [NODE_BINARY_NAME, binaryPath], deps, paths.configFile)) {
    return existing.pid;
  }
  removeFileIfExists(paths.pidFile);

  ensurePrivateLogFile(paths.logsDir, paths.stdoutLog, paths.osHome);
  ensurePrivateLogFile(paths.logsDir, paths.stderrLog, paths.osHome);
  const sanitizedEnv: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.startsWith("TINYCLOUD_") || key.startsWith("ROCKET_")) continue;
    sanitizedEnv[key] = value;
  }
  const secretEnv = readNodeSecretEnvForSpawn(paths.envFile);
  const spawnFn = deps.spawnDetached ?? defaultSpawnDetached;
  const { pid } = spawnFn(binaryPath, ["serve", "--config", paths.configFile], {
    cwd: paths.dataDir,
    env: {
      ...sanitizedEnv,
      ...secretEnv,
    },
    outLog: paths.stdoutLog,
    errLog: paths.stderrLog,
  });

  if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) {
    writePrivateFileAtomic(
      paths.pidFile,
      JSON.stringify({ pid, startedAt: new Date().toISOString(), binaryPath, port } satisfies PidRecord, null, 2) + "\n",
      0o600,
    );
  }
  return pid;
}

export async function installLocalNodeService(options: {
  readonly paths?: LocalNodePaths;
  readonly binaryPath: string;
  readonly port?: number;
  readonly start?: boolean;
  readonly deps?: NodeServiceDeps;
}): Promise<NodeServiceActionResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const port = options.port ?? NODE_SERVICE_DEFAULT_PORT;
  const binaryPath = assertAbsoluteCleanPath(options.binaryPath, "tinycloud-node binary");
  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;

  ensureLocalNodeDirs(paths);
  ensurePrivateLogFile(paths.logsDir, paths.stdoutLog, paths.osHome);
  ensurePrivateLogFile(paths.logsDir, paths.stderrLog, paths.osHome);

  const prevState = readLocalNodeState(paths.stateFile);
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });
  let systemdUnitWritten = false;
  let launchdPlistWritten = false;
  let serviceFile: string;
  let serviceUnit: string;

  if (detected.platform === "linux") {
    serviceUnit = LOCAL_NODE_SYSTEMD_UNIT;
    serviceFile = detected.systemdUnitFile;
    ensureServiceTargetDir(serviceFile, paths.osHome);
    const unitContent = renderLocalNodeSystemdUnit({
      binaryPath,
      configFile: paths.configFile,
      envFile: paths.envFile,
      dataDir: paths.dataDir,
      stdoutLog: paths.stdoutLog,
      stderrLog: paths.stderrLog,
    });
    writePrivateFileAtomic(serviceFile, unitContent, 0o600);
    systemdUnitWritten = true;

    if (detected.manager === "systemd-user") {
      // A node started earlier as a background process (no user service manager then) would hold the port.
      await stopPidSafely(
        paths.pidFile,
        [NODE_BINARY_NAME, prevState?.binaryPath ?? "", binaryPath],
        deps,
        paths.configFile,
      );
      runChecked(run, ["systemctl", "--user", "daemon-reload"], paths.envFile);
      runChecked(
        run,
        ["systemctl", "--user", "enable", ...(options.start === false ? [] : ["--now"]), LOCAL_NODE_SYSTEMD_UNIT],
        paths.envFile,
      );
      if (options.start !== false) {
        runChecked(run, ["systemctl", "--user", "restart", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile);
      }
    } else if (options.start !== false) {
      await stopPidSafely(
        paths.pidFile,
        [NODE_BINARY_NAME, prevState?.binaryPath ?? "", binaryPath],
        deps,
        paths.configFile,
      );
      launchDetachedNode(paths, binaryPath, port, deps);
    }
  } else {
    serviceUnit = LOCAL_NODE_LAUNCHD_LABEL;
    serviceFile = detected.launchdPlistFile;
    assertNoSymlinkPath(paths.launchWrapper, paths.root);
    const wrapper = renderMacosLaunchWrapper({
      binaryPath,
      configFile: paths.configFile,
      envFile: paths.envFile,
    });
    writePrivateFileAtomic(paths.launchWrapper, wrapper, 0o700);
    chmodSync(paths.launchWrapper, 0o700);

    ensureServiceTargetDir(serviceFile, paths.osHome);
    const plist = renderLocalNodeLaunchdPlist({
      wrapperPath: paths.launchWrapper,
      dataDir: paths.dataDir,
      stdoutLog: paths.stdoutLog,
      stderrLog: paths.stderrLog,
    });
    writePrivateFileAtomic(serviceFile, plist, 0o600);
    launchdPlistWritten = true;

    const domain = `gui/${uid}`;
    runChecked(run, ["launchctl", "bootout", `${domain}/${LOCAL_NODE_LAUNCHD_LABEL}`], paths.envFile, true);
    if (options.start !== false) {
      runChecked(run, ["launchctl", "bootstrap", domain, serviceFile], paths.envFile);
    }
  }

  const nextState: LocalNodeState = {
    version: 1,
    binaryPath,
    host: NODE_SERVICE_DEFAULT_HOST,
    port,
    url: `http://${NODE_SERVICE_DEFAULT_HOST}:${port}`,
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    ...(prevState?.nodeDid ? { nodeDid: prevState.nodeDid } : {}),
    // No `nodeVersion`: the service may now run another executable. The release is recorded again from the node's
    // own report once it runs (`tinycloud node start`, `tinycloud setup`, `tinycloud node update`).
    serviceManager: detected.manager,
    serviceUnit,
    serviceFile,
    updatedAt: new Date().toISOString(),
    ...(prevState?.remote !== undefined ? { remote: prevState.remote } : {}),
  };
  writeLocalNodeState(paths.stateFile, nextState);

  const status = getLocalNodeServiceStatus({ paths, deps });
  return {
    ...status,
    action: "install",
    systemdUnitWritten,
    launchdPlistWritten,
  };
}

export function getLocalNodeServiceStatus(options: {
  readonly paths?: LocalNodePaths;
  readonly deps?: NodeServiceDeps;
} = {}): NodeServiceStatusResult {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });
  const state = readLocalNodeState(paths.stateFile);
  const manager = state?.serviceManager ?? detected.manager;
  const serviceUnit = detected.platform === "linux" ? LOCAL_NODE_SYSTEMD_UNIT : LOCAL_NODE_LAUNCHD_LABEL;
  const serviceFile = detected.platform === "linux" ? detected.systemdUnitFile : detected.launchdPlistFile;
  const installed = existsSync(serviceFile) && existsSync(paths.configFile) && existsSync(paths.envFile);

  let running = false;
  let pid: number | null = null;
  let activeState = installed ? "inactive" : "not-installed";
  let lingerEnabled: boolean | null = null;
  let lingerNotice: string | undefined;
  let serviceNotice: string | undefined;

  if (manager === "systemd-user") {
    // Read each property by name: systemctl does not promise the order of the lines it prints.
    const res = run(["systemctl", "--user", "show", LOCAL_NODE_SYSTEMD_UNIT, "--property=ActiveState,MainPID"]);
    if (res.status === 0) {
      const properties = parseSystemdProperties(res.stdout ?? "");
      activeState = properties.get("ActiveState") || activeState;
      const parsedPid = Number(properties.get("MainPID") ?? "");
      pid = Number.isInteger(parsedPid) && parsedPid > 0 ? parsedPid : null;
      running = activeState === "active";
    }
    lingerEnabled = deps.checkLinger ? deps.checkLinger() : checkLinuxLinger({ run });
    if (lingerEnabled === false) {
      lingerNotice = linuxLingerNotice();
    }
  } else if (manager === "launchd-user") {
    const res = run(["launchctl", "print", `gui/${uid}/${LOCAL_NODE_LAUNCHD_LABEL}`]);
    const stdout = res.stdout ?? "";
    if (res.status === 0) {
      const pidMatch = /\bpid\s*=\s*(\d+)/.exec(stdout);
      const parsedPid = pidMatch ? Number(pidMatch[1]) : NaN;
      pid = Number.isInteger(parsedPid) && parsedPid > 0 ? parsedPid : null;
      running = /state\s*=\s*running/.test(stdout) || pid !== null;
      activeState = running ? "running" : "loaded";
    }
  } else {
    const record = readPidRecord(paths.pidFile);
    if (record && isMatchingProcess(record.pid, [NODE_BINARY_NAME, state?.binaryPath ?? ""], deps, paths.configFile)) {
      pid = record.pid;
      running = true;
      activeState = "running";
    } else if (existsSync(paths.configFile) && existsSync(paths.envFile)) {
      activeState = "stopped";
    }
    if (detected.platform === "linux" && (existsSync(paths.configFile) || record)) {
      const installCommand = serviceInstallCommand(paths, state);
      serviceNotice = detected.manager === "systemd-user"
        ? userServicesAvailableNotice(installCommand)
        : backgroundProcessNotice(installCommand, deps.user);
    }
  }

  return {
    installed,
    running,
    serviceManager: manager,
    serviceUnit,
    serviceFile,
    pid,
    activeState,
    lingerEnabled,
    ...(lingerNotice ? { lingerNotice } : {}),
    ...(serviceNotice ? { serviceNotice } : {}),
    ...(state?.binaryPath ? { binaryPath: state.binaryPath } : {}),
    ...(state?.url ? { url: state.url } : {}),
    ...(state?.nodeDid ? { nodeDid: state.nodeDid } : {}),
  };
}

export async function startLocalNodeService(options: {
  readonly paths?: LocalNodePaths;
  readonly binaryPath?: string;
  readonly port?: number;
  readonly deps?: NodeServiceDeps;
} = {}): Promise<NodeServiceActionResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const binaryPath = options.binaryPath ?? state?.binaryPath;
  if (!binaryPath) {
    throw new CLIError(
      "LOCAL_NODE_NOT_CONFIGURED",
      "Local tinycloud-node is not configured yet. Run `tinycloud setup` first.",
      ExitCode.NOT_FOUND,
    );
  }
  if (!existsSync(paths.configFile) || !existsSync(paths.envFile)) {
    throw new CLIError(
      "LOCAL_NODE_NOT_CONFIGURED",
      "Local tinycloud-node config or secret file is missing. Run `tinycloud setup` first.",
      ExitCode.NOT_FOUND,
    );
  }

  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const port = options.port ?? state?.port ?? NODE_SERVICE_DEFAULT_PORT;
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });
  const manager = state?.serviceManager ?? detected.manager;

  if (manager === "systemd-user") {
    if (!existsSync(detected.systemdUnitFile)) {
      return installLocalNodeService({ paths, binaryPath, port, start: true, deps });
    }
    runChecked(run, ["systemctl", "--user", "start", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile);
  } else if (manager === "launchd-user") {
    if (!existsSync(detected.launchdPlistFile)) {
      return installLocalNodeService({ paths, binaryPath, port, start: true, deps });
    }
    const domain = `gui/${uid}`;
    const print = run(["launchctl", "print", `${domain}/${LOCAL_NODE_LAUNCHD_LABEL}`]);
    if (print.status !== 0) {
      runChecked(run, ["launchctl", "bootstrap", domain, detected.launchdPlistFile], paths.envFile);
    } else {
      runChecked(run, ["launchctl", "kickstart", "-k", `${domain}/${LOCAL_NODE_LAUNCHD_LABEL}`], paths.envFile);
    }
  } else {
    launchDetachedNode(paths, binaryPath, port, deps);
  }

  const status = getLocalNodeServiceStatus({ paths, deps });
  return {
    ...status,
    action: "start",
    systemdUnitWritten: existsSync(detected.systemdUnitFile),
    launchdPlistWritten: existsSync(detected.launchdPlistFile),
  };
}

export async function stopLocalNodeService(options: {
  readonly paths?: LocalNodePaths;
  readonly deps?: NodeServiceDeps;
} = {}): Promise<NodeServiceActionResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });
  const manager = state?.serviceManager ?? detected.manager;

  if (manager === "systemd-user") {
    runChecked(run, ["systemctl", "--user", "stop", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile, true);
  } else if (manager === "launchd-user") {
    runChecked(run, ["launchctl", "bootout", `gui/${uid}/${LOCAL_NODE_LAUNCHD_LABEL}`], paths.envFile, true);
  } else {
    await stopPidSafely(paths.pidFile, [NODE_BINARY_NAME, state?.binaryPath ?? ""], deps, paths.configFile);
  }

  const status = getLocalNodeServiceStatus({ paths, deps });
  return {
    ...status,
    action: "stop",
    systemdUnitWritten: existsSync(detected.systemdUnitFile),
    launchdPlistWritten: existsSync(detected.launchdPlistFile),
  };
}

export async function restartLocalNodeService(options: {
  readonly paths?: LocalNodePaths;
  readonly binaryPath?: string;
  readonly port?: number;
  readonly deps?: NodeServiceDeps;
} = {}): Promise<NodeServiceActionResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });
  const manager = state?.serviceManager ?? detected.manager;
  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;

  if (manager === "systemd-user") {
    if (!existsSync(detected.systemdUnitFile)) {
      return startLocalNodeService(options);
    }
    runChecked(run, ["systemctl", "--user", "restart", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile);
    const status = getLocalNodeServiceStatus({ paths, deps });
    return {
      ...status,
      action: "restart",
      systemdUnitWritten: true,
      launchdPlistWritten: false,
    };
  }

  if (manager === "launchd-user") {
    if (!existsSync(detected.launchdPlistFile)) {
      return startLocalNodeService(options);
    }
    const domain = `gui/${uid}`;
    const print = run(["launchctl", "print", `${domain}/${LOCAL_NODE_LAUNCHD_LABEL}`]);
    if (print.status !== 0) {
      runChecked(run, ["launchctl", "bootstrap", domain, detected.launchdPlistFile], paths.envFile);
    } else {
      runChecked(run, ["launchctl", "kickstart", "-k", `${domain}/${LOCAL_NODE_LAUNCHD_LABEL}`], paths.envFile);
    }
    const status = getLocalNodeServiceStatus({ paths, deps });
    return {
      ...status,
      action: "restart",
      systemdUnitWritten: false,
      launchdPlistWritten: true,
    };
  }

  await stopLocalNodeService({ paths, deps });
  const started = await startLocalNodeService(options);
  return { ...started, action: "restart" };
}

export async function uninstallLocalNodeService(options: {
  readonly paths?: LocalNodePaths;
  readonly deps?: NodeServiceDeps;
} = {}): Promise<NodeServiceActionResult> {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });

  await stopPidSafely(paths.pidFile, [NODE_BINARY_NAME, state?.binaryPath ?? ""], deps, paths.configFile);
  if (detected.platform === "linux") {
    if (detected.manager === "systemd-user") {
      runChecked(run, ["systemctl", "--user", "disable", "--now", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile, true);
      runChecked(run, ["systemctl", "--user", "daemon-reload"], paths.envFile, true);
      runChecked(run, ["systemctl", "--user", "reset-failed", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile, true);
    }
    removeFileIfExists(detected.systemdUnitFile);
  } else {
    runChecked(run, ["launchctl", "bootout", `gui/${uid}/${LOCAL_NODE_LAUNCHD_LABEL}`], paths.envFile, true);
    removeFileIfExists(detected.launchdPlistFile);
    removeFileIfExists(paths.launchWrapper);
  }

  const status = getLocalNodeServiceStatus({ paths, deps });
  return {
    ...status,
    installed: false,
    action: "uninstall",
    systemdUnitWritten: false,
    launchdPlistWritten: false,
  };
}

export function readLocalNodeLogs(
  paths: LocalNodePaths,
  lines = 50,
): { readonly stdout: readonly string[]; readonly stderr: readonly string[] } {
  const count = Number.isInteger(lines) && lines > 0 ? Math.min(lines, 1000) : 50;
  const tailFile = (filePath: string): string[] => {
    try {
      const info = lstatSync(filePath);
      if (info.isSymbolicLink() || !info.isFile()) return [];
      const raw = readFileSync(filePath, "utf8");
      const redacted = redactSecret(raw, paths.envFile);
      const allLines = redacted.split(/\r?\n/);
      if (allLines.length > 0 && allLines[allLines.length - 1] === "") allLines.pop();
      return allLines.slice(-count);
    } catch {
      return [];
    }
  };
  return {
    stdout: tailFile(paths.stdoutLog),
    stderr: tailFile(paths.stderrLog),
  };
}
