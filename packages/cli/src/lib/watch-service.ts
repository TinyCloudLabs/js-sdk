import { spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  fchmodSync,
  fstatSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { CONFIG_DIR, ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { safeInline } from "../output/safe-text.js";

export type ServicePlatform = "linux" | "darwin";
export type ServiceAction = "install" | "uninstall" | "status";

export interface WatchServiceNamespace {
  readonly systemdPrefix: string;
  readonly launchdPrefix: string;
  readonly description: string;
}

export const WATCH_SERVICE_NAMESPACE: WatchServiceNamespace = {
  systemdPrefix: "tinycloud-watch-",
  launchdPrefix: "xyz.tinycloud.watch.",
  description: "TinyCloud watcher",
};

export const FEED_WATCH_SERVICE_NAMESPACE: WatchServiceNamespace = {
  systemdPrefix: "tinycloud-feed-watch-",
  launchdPrefix: "xyz.tinycloud.feed.watch.",
  description: "TinyCloud feed watcher",
};

export interface WatchServiceSpec {
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly logFile: string;
  readonly name: string;
}

export interface WatchServiceCommand {
  readonly argv: readonly string[];
  readonly ignoreFailure?: boolean;
}

export interface WatchServicePlan {
  readonly platform: ServicePlatform;
  readonly action: "install" | "uninstall";
  readonly serviceName: string;
  readonly unit: string;
  readonly file: string;
  readonly content?: string;
  readonly logFile?: string;
  readonly handoffPath: string;
  readonly commands: readonly WatchServiceCommand[];
}

export type ServiceCommandRunner = (argv: readonly string[]) => {
  readonly status: number | null;
  readonly stdout?: string;
  readonly stderr?: string;
};

export interface UnifiedWatchArgvInput {
  readonly execPath: string;
  readonly entryScript: string;
  readonly profile: string;
  readonly host?: string;
  readonly retry?: boolean;
  readonly sources?: readonly string[];
  readonly agent?: string;
  readonly space?: string;
  readonly courierHome?: string;
  readonly recipient: string;
  readonly handoffPath: string;
  readonly runnerArgv?: readonly [string, ...string[]];
  readonly webhookUrl?: string;
  readonly webhookSecretFile?: string;
  readonly webhookFormat?: string;
  readonly autoAck?: boolean;
  readonly pathEnv?: string;
}

export interface WatchServiceActionResult {
  readonly action: ServiceAction;
  readonly platform: ServicePlatform;
  readonly serviceName: string;
  readonly unit: string;
  readonly file: string;
  readonly dryRun?: boolean;
  readonly installed?: boolean;
  readonly running?: boolean;
  readonly removed?: boolean;
  readonly activeState?: string;
  readonly pid?: number | null;
  readonly deliveryMode?: "webhook" | "runner";
  readonly handoffPath: string;
  readonly logFile: string;
  readonly lingerEnabled?: boolean | null;
  readonly plan?: string;
}

const SERVICE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

function invalidInput(message: string): CLIError {
  return new CLIError("INVALID_INPUT", message, ExitCode.USAGE_ERROR);
}

export function assertCleanValue(value: string, label: string): string {
  if (CONTROL_CHAR_PATTERN.test(value)) {
    throw invalidInput(`${label} must not contain control or newline characters`);
  }
  return value;
}

export function assertAbsoluteCleanPath(value: string, label: string): string {
  assertCleanValue(value, label);
  if (!isAbsolute(value)) {
    throw invalidInput(`${label} must be an absolute path`);
  }
  return resolve(value);
}

export function validateServiceName(name: string): string {
  assertCleanValue(name, "--service-name");
  if (!SERVICE_NAME_PATTERN.test(name)) {
    throw invalidInput(`--service-name must match ${SERVICE_NAME_PATTERN} (lowercase alphanumeric and hyphens, max 32 chars)`);
  }
  return name;
}

export function sanitizeServiceName(...parts: readonly (string | undefined)[]): string {
  const sanitized = parts
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
  return sanitized && SERVICE_NAME_PATTERN.test(sanitized) ? sanitized : "default";
}

export function defaultWatchServiceName(profile: string, recipient?: string): string {
  return sanitizeServiceName(profile, recipient);
}

export function resolveServicePlatform(platform: string = process.platform): ServicePlatform {
  if (platform === "linux" || platform === "darwin") return platform;
  throw invalidInput(`Service supervision supports Linux (systemd --user) and macOS (launchd) only (got ${platform})`);
}

export function resolveWatchServiceAction(options: {
  readonly installService?: boolean;
  readonly uninstallService?: boolean;
  readonly serviceStatus?: boolean;
  readonly dryRun?: boolean;
  readonly once?: boolean;
  readonly runner?: string;
  readonly webhook?: string;
}): ServiceAction | undefined {
  const activeCount = [options.installService, options.uninstallService, options.serviceStatus]
    .filter((flag) => flag === true).length;
  if (activeCount > 1) {
    throw invalidInput("Choose only one of --install-service, --uninstall-service, or --service-status.");
  }
  const action: ServiceAction | undefined = options.installService === true
    ? "install"
    : options.uninstallService === true
      ? "uninstall"
      : options.serviceStatus === true
        ? "status"
        : undefined;
  if (options.dryRun === true && action !== "install" && action !== "uninstall") {
    throw invalidInput("--dry-run requires --install-service or --uninstall-service.");
  }
  if (action === "install") {
    if (options.once === true) {
      throw invalidInput("--install-service runs continuously and cannot be combined with --once.");
    }
    if (options.runner === undefined && options.webhook === undefined) {
      throw invalidInput("Cannot install a background service in stdout mode: pass --runner or --webhook so responses have a delivery target.");
    }
  }
  return action;
}

export const serviceLaunchdLabel = (
  name: string,
  namespace: WatchServiceNamespace = WATCH_SERVICE_NAMESPACE,
): string => `${namespace.launchdPrefix}${validateServiceName(name)}`;

export const serviceSystemdUnit = (
  name: string,
  namespace: WatchServiceNamespace = WATCH_SERVICE_NAMESPACE,
): string => `${namespace.systemdPrefix}${validateServiceName(name)}.service`;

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

function escapeSystemdQuoted(value: string, label: string, expandDollar: boolean): string {
  assertCleanValue(value, label);
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%");
  return `"${expandDollar ? escaped.replace(/\$/g, "$$$$") : escaped}"`;
}

function validateSpec(spec: WatchServiceSpec): {
  readonly name: string;
  readonly cwd: string;
  readonly logFile: string;
  readonly argv: readonly string[];
  readonly env: readonly [string, string][];
} {
  const name = validateServiceName(spec.name);
  if (spec.argv.length === 0) {
    throw invalidInput("Service command argv cannot be empty");
  }
  const argv = spec.argv.map((arg, index) => assertCleanValue(arg, `service argv[${index}]`));
  const cwd = assertAbsoluteCleanPath(spec.cwd, "service working directory");
  const logFile = assertAbsoluteCleanPath(spec.logFile, "service log file");
  const env = Object.entries(spec.env)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]): [string, string] => {
      if (!ENV_KEY_PATTERN.test(key)) {
        throw invalidInput(`Invalid service environment variable name: ${key}`);
      }
      assertCleanValue(value, `env ${key}`);
      return [key, value];
    });
  return { name, cwd, logFile, argv, env };
}

export function renderLaunchdPlist(
  spec: WatchServiceSpec,
  namespace: WatchServiceNamespace = WATCH_SERVICE_NAMESPACE,
): string {
  const checked = validateSpec(spec);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${escapeXml(serviceLaunchdLabel(checked.name, namespace))}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    ...checked.argv.map((arg) => `    <string>${escapeXml(arg)}</string>`),
    '  </array>',
    '  <key>WorkingDirectory</key>',
    `  <string>${escapeXml(checked.cwd)}</string>`,
    '  <key>EnvironmentVariables</key>',
    '  <dict>',
    ...checked.env.flatMap(([key, value]) => [
      `    <key>${escapeXml(key)}</key>`,
      `    <string>${escapeXml(value)}</string>`,
    ]),
    '  </dict>',
    '  <key>Umask</key>',
    '  <integer>63</integer>',
    '  <key>AbandonProcessGroup</key>',
    '  <false/>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '  <key>ThrottleInterval</key>',
    '  <integer>30</integer>',
    '  <key>ProcessType</key>',
    '  <string>Background</string>',
    '  <key>StandardOutPath</key>',
    `  <string>${escapeXml(checked.logFile)}</string>`,
    '  <key>StandardErrorPath</key>',
    `  <string>${escapeXml(checked.logFile)}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

export function renderSystemdUnitFile(
  spec: WatchServiceSpec,
  namespace: WatchServiceNamespace = WATCH_SERVICE_NAMESPACE,
): string {
  const checked = validateSpec(spec);
  return [
    '[Unit]',
    `Description=${assertCleanValue(namespace.description, 'Description')}`,
    'After=network-online.target',
    'Wants=network-online.target',
    '',
    '[Service]',
    'Type=simple',
    'UMask=0077',
    `WorkingDirectory=${escapeSystemdPercent(checked.cwd, 'WorkingDirectory')}`,
    ...checked.env.map(([key, value]) => `Environment=${escapeSystemdQuoted(`${key}=${value}`, `Environment ${key}`, false)}`),
    `ExecStart=${checked.argv.map((arg, index) => escapeSystemdQuoted(arg, `ExecStart[${index}]`, true)).join(' ')}`,
    'KillMode=control-group',
    'SendSIGKILL=yes',
    'TimeoutStopSec=15',
    'Restart=always',
    'RestartSec=30',
    `StandardOutput=append:${escapeSystemdPercent(checked.logFile, 'StandardOutput')}`,
    `StandardError=append:${escapeSystemdPercent(checked.logFile, 'StandardError')}`,
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

/**
 * Build the minimal allowlisted environment for a watch service daemon.
 * `tcHome` is the parent directory passed as `TC_HOME` (since `tinycloudHomePath()`
 * resolves `<TC_HOME>/.tinycloud`, the default is `dirname(CONFIG_DIR)`).
 */
export function buildWatchServiceEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
  tcHome: string = dirname(CONFIG_DIR),
  options: { readonly courierHome?: string } = {},
): Record<string, string> {
  const out: Record<string, string> = {
    PATH: env.PATH && !CONTROL_CHAR_PATTERN.test(env.PATH) ? env.PATH : "/usr/bin:/bin",
    TC_HOME: assertAbsoluteCleanPath(tcHome, "TC_HOME"),
  };
  if (env.TC_HOST && env.TC_HOST.trim()) {
    out.TC_HOST = assertCleanValue(env.TC_HOST, "TC_HOST");
  }
  if (env.TINYCLOUD_RETRY !== undefined && env.TINYCLOUD_RETRY !== "") {
    out.TINYCLOUD_RETRY = assertCleanValue(env.TINYCLOUD_RETRY, "TINYCLOUD_RETRY");
  }
  const courierHome = options.courierHome ?? (env.COURIER_HOME && env.COURIER_HOME.trim() ? env.COURIER_HOME : undefined);
  if (courierHome) {
    out.COURIER_HOME = assertAbsoluteCleanPath(courierHome, "COURIER_HOME");
  }
  return out;
}

export function resolveExecutableOnPath(command: string, pathEnv: string | undefined = process.env.PATH): string {
  assertCleanValue(command, "runner binary");
  if (command.includes("/") || command.includes("\\")) {
    return resolve(command);
  }
  const dirs = (pathEnv ?? "/usr/bin:/bin").split(":").filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, command);
    try {
      const info = statSync(candidate);
      if (info.isFile() && (process.platform === "win32" || (info.mode & 0o111) !== 0)) {
        return resolve(candidate);
      }
    } catch {
      // Continue scanning PATH entries.
    }
  }
  return command;
}

export function buildUnifiedWatchArgv(input: UnifiedWatchArgvInput): string[] {
  const execPath = assertAbsoluteCleanPath(input.execPath, "node executable");
  const entryScript = assertAbsoluteCleanPath(input.entryScript, "CLI entrypoint");
  const handoffPath = assertAbsoluteCleanPath(input.handoffPath, "--handoff path");
  const argv: string[] = [
    execPath,
    entryScript,
    "--profile",
    assertCleanValue(input.profile, "--profile"),
  ];
  if (input.host) {
    argv.push("--host", assertCleanValue(input.host, "--host"));
  }
  if (input.retry === false) {
    argv.push("--no-retry");
  }
  argv.push("watch");
  if (input.sources && input.sources.length > 0) {
    argv.push("--sources", assertCleanValue(input.sources.join(","), "--sources"));
  }
  if (input.agent) {
    argv.push("--agent", assertCleanValue(input.agent, "--agent"));
  }
  if (input.space) {
    argv.push("--space", assertCleanValue(input.space, "--space"));
  }
  if (input.courierHome) {
    argv.push("--courier-home", assertAbsoluteCleanPath(input.courierHome, "--courier-home"));
  }
  argv.push(
    "--recipient",
    assertCleanValue(input.recipient, "--recipient"),
    "--handoff",
    handoffPath,
  );
  if (input.runnerArgv) {
    const [bin, ...rest] = input.runnerArgv;
    const pinned: [string, ...string[]] = [resolveExecutableOnPath(bin, input.pathEnv), ...rest];
    argv.push("--runner", assertCleanValue(JSON.stringify(pinned), "--runner"));
  }
  if (input.webhookUrl) {
    argv.push("--webhook", assertCleanValue(input.webhookUrl, "--webhook"));
    if (input.webhookSecretFile) {
      argv.push("--webhook-secret-file", assertAbsoluteCleanPath(input.webhookSecretFile, "--webhook-secret-file"));
    }
    if (input.webhookFormat) {
      argv.push("--webhook-format", assertCleanValue(input.webhookFormat, "--webhook-format"));
    }
  }
  if (input.autoAck) {
    argv.push("--auto-ack");
  }
  return argv;
}

function targetDirFor(platform: ServicePlatform, home: string): string {
  const absHome = assertAbsoluteCleanPath(home, "home directory");
  return platform === "linux"
    ? join(absHome, ".config", "systemd", "user")
    : join(absHome, "Library", "LaunchAgents");
}

function assertContainedTarget(baseDir: string, fileName: string): string {
  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(baseDir, fileName);
  if (!resolvedTarget.startsWith(`${resolvedBase}${sep}`) || dirname(resolvedTarget) !== resolvedBase) {
    throw invalidInput(`Service target path escaped base directory: ${fileName}`);
  }
  return resolvedTarget;
}

export function assertNoSymlinkPath(targetPath: string, stopAt: string): void {
  const resolvedStop = resolve(stopAt);
  let current = resolve(targetPath);
  while (true) {
    try {
      const info = lstatSync(current);
      if (info.isSymbolicLink()) {
        throw invalidInput(`Refusing symlink in service path: ${current}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
        if (error instanceof CLIError) throw error;
        throw invalidInput(`Unable to inspect service path: ${current}`);
      }
    }
    if (current === resolvedStop || dirname(current) === current) break;
    current = dirname(current);
  }
}

export function buildInstallWatchServicePlan(options: {
  readonly platform: ServicePlatform;
  readonly spec: WatchServiceSpec;
  readonly handoffPath: string;
  readonly home?: string;
  readonly uid?: number;
  readonly namespace?: WatchServiceNamespace;
}): WatchServicePlan {
  const home = options.home ?? homedir();
  const uid = options.uid ?? process.getuid?.() ?? 0;
  const namespace = options.namespace ?? WATCH_SERVICE_NAMESPACE;
  const serviceName = validateServiceName(options.spec.name);
  const targetDir = targetDirFor(options.platform, home);
  if (options.platform === "linux") {
    const unit = serviceSystemdUnit(serviceName, namespace);
    return {
      platform: "linux",
      action: "install",
      serviceName,
      unit,
      file: assertContainedTarget(targetDir, unit),
      content: renderSystemdUnitFile(options.spec, namespace),
      logFile: options.spec.logFile,
      handoffPath: options.handoffPath,
      commands: [
        { argv: ["systemctl", "--user", "daemon-reload"] },
        { argv: ["systemctl", "--user", "enable", "--now", unit] },
        { argv: ["systemctl", "--user", "restart", unit] },
      ],
    };
  }
  const label = serviceLaunchdLabel(serviceName, namespace);
  const domain = `gui/${uid}`;
  return {
    platform: "darwin",
    action: "install",
    serviceName,
    unit: label,
    file: assertContainedTarget(targetDir, `${label}.plist`),
    content: renderLaunchdPlist(options.spec, namespace),
    logFile: options.spec.logFile,
    handoffPath: options.handoffPath,
    commands: [
      { argv: ["launchctl", "bootout", `${domain}/${label}`], ignoreFailure: true },
      { argv: ["launchctl", "bootstrap", domain, assertContainedTarget(targetDir, `${label}.plist`)] },
    ],
  };
}

export function buildUninstallWatchServicePlan(options: {
  readonly platform: ServicePlatform;
  readonly serviceName: string;
  readonly handoffPath: string;
  readonly home?: string;
  readonly uid?: number;
  readonly namespace?: WatchServiceNamespace;
}): WatchServicePlan {
  const home = options.home ?? homedir();
  const uid = options.uid ?? process.getuid?.() ?? 0;
  const namespace = options.namespace ?? WATCH_SERVICE_NAMESPACE;
  const serviceName = validateServiceName(options.serviceName);
  const targetDir = targetDirFor(options.platform, home);
  if (options.platform === "linux") {
    const unit = serviceSystemdUnit(serviceName, namespace);
    return {
      platform: "linux",
      action: "uninstall",
      serviceName,
      unit,
      file: assertContainedTarget(targetDir, unit),
      handoffPath: options.handoffPath,
      commands: [
        { argv: ["systemctl", "--user", "disable", "--now", unit], ignoreFailure: true },
        { argv: ["systemctl", "--user", "daemon-reload"] },
        { argv: ["systemctl", "--user", "reset-failed", unit], ignoreFailure: true },
      ],
    };
  }
  const label = serviceLaunchdLabel(serviceName, namespace);
  const domain = `gui/${uid}`;
  return {
    platform: "darwin",
    action: "uninstall",
    serviceName,
    unit: label,
    file: assertContainedTarget(targetDir, `${label}.plist`),
    handoffPath: options.handoffPath,
    commands: [{ argv: ["launchctl", "bootout", `${domain}/${label}`], ignoreFailure: true }],
  };
}

const shellWord = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`);

export function renderWatchServicePlan(plan: WatchServicePlan): string {
  const header = `# ${plan.file}\n${plan.content ? `${plan.content}\n` : "# remove service unit/plist file\n"}`;
  const cmds = plan.commands.map((cmd) => cmd.argv.map(shellWord).join(" ")).join("\n");
  return `${header}# commands:\n${cmds}\n`;
}

export function ensurePrivateLogFile(profileDir: string, logFile: string, home?: string): void {
  const absProfile = assertAbsoluteCleanPath(profileDir, "profile directory");
  const absLog = assertAbsoluteCleanPath(logFile, "log file");
  const resolvedHome = home !== undefined ? resolve(home) : undefined;
  const resolvedConfigDir = resolve(CONFIG_DIR);
  const stopAt = resolvedHome && (absProfile === resolvedHome || absProfile.startsWith(`${resolvedHome}${sep}`))
    ? resolvedHome
    : absProfile === resolvedConfigDir || absProfile.startsWith(`${resolvedConfigDir}${sep}`)
      ? resolvedConfigDir
      : dirname(absProfile);
  assertNoSymlinkPath(absProfile, stopAt);
  mkdirSync(absProfile, { recursive: true, mode: 0o700 });
  const dirInfo = lstatSync(absProfile);
  if (dirInfo.isSymbolicLink() || !dirInfo.isDirectory()) {
    throw invalidInput(`Profile directory is invalid: ${absProfile}`);
  }
  if (process.platform !== "win32") {
    chmodSync(absProfile, 0o700);
  }
  const logStop = absLog.startsWith(`${absProfile}${sep}`) ? absProfile : dirname(absLog);
  assertNoSymlinkPath(absLog, logStop);
  const flags = fsConstants.O_CREAT | fsConstants.O_APPEND | fsConstants.O_WRONLY
    | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let fd: number;
  try {
    fd = openSync(absLog, flags, 0o600);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === "ELOOP") {
      throw invalidInput(`Refusing symlink in service path: ${absLog}`);
    }
    if (code === "ENXIO") {
      throw invalidInput(`Log path must be a regular file: ${absLog}`);
    }
    throw error;
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) {
      throw invalidInput(`Log path must be a regular file: ${absLog}`);
    }
    if (process.platform !== "win32") {
      const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
      if (uid !== undefined && info.uid !== uid) {
        throw invalidInput(`Log file must be owned by the current user: ${absLog}`);
      }
      fchmodSync(fd, 0o600);
    }
  } finally {
    closeSync(fd);
  }
}

export function defaultCommandRunner(argv: readonly string[]): {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
} {
  const result = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8", env: process.env });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

export function checkLinuxLinger(options: {
  readonly user?: string;
  readonly lingerDir?: string;
  readonly run?: ServiceCommandRunner;
} = {}): boolean | null {
  const username = options.user ?? process.env.USER ?? (() => {
    try {
      return userInfo().username;
    } catch {
      return "";
    }
  })();
  if (!username || !/^[a-zA-Z0-9._-]+$/.test(username)) return null;
  const lingerDir = options.lingerDir ?? "/var/lib/systemd/linger";
  try {
    if (existsSync(join(lingerDir, username))) return true;
  } catch {
    // Fall back to loginctl below.
  }
  const run = options.run ?? defaultCommandRunner;
  try {
    const res = run(["loginctl", "show-user", username, "--property=Linger", "--value"]);
    if (res.status === 0 && typeof res.stdout === "string") {
      const val = res.stdout.trim().toLowerCase();
      if (val === "yes") return true;
      if (val === "no") return false;
    }
  } catch {
    // Unknown linger status when loginctl is unavailable.
  }
  return existsSync(lingerDir) ? false : null;
}

export function linuxLingerNotice(user: string = process.env.USER || "$USER"): string {
  const cleanUser = /^[a-zA-Z0-9._-]+$/.test(user) ? user : "$USER";
  return `Note: user lingering is off, so this service stops when you log out. To keep it running across logouts/reboots, run: sudo loginctl enable-linger ${cleanUser}`;
}

export function installWatchService(options: {
  readonly spec: WatchServiceSpec;
  readonly profileDir: string;
  readonly handoffPath: string;
  readonly deliveryMode: "webhook" | "runner";
  readonly platform?: ServicePlatform;
  readonly home?: string;
  readonly uid?: number;
  readonly dryRun?: boolean;
  readonly run?: ServiceCommandRunner;
  readonly checkLinger?: () => boolean | null;
  readonly namespace?: WatchServiceNamespace;
}): WatchServiceActionResult {
  const platform = options.platform ?? resolveServicePlatform();
  const home = options.home ?? homedir();
  const plan = buildInstallWatchServicePlan({
    platform,
    spec: options.spec,
    handoffPath: options.handoffPath,
    home,
    uid: options.uid,
    namespace: options.namespace,
  });
  if (options.dryRun) {
    return {
      action: "install",
      platform,
      serviceName: plan.serviceName,
      unit: plan.unit,
      file: plan.file,
      dryRun: true,
      installed: false,
      deliveryMode: options.deliveryMode,
      handoffPath: options.handoffPath,
      logFile: options.spec.logFile,
      plan: renderWatchServicePlan(plan),
    };
  }
  ensurePrivateLogFile(options.profileDir, options.spec.logFile, home);
  const targetDir = targetDirFor(platform, home);
  assertNoSymlinkPath(targetDir, home);
  mkdirSync(targetDir, { recursive: true });
  assertNoSymlinkPath(plan.file, home);
  const writeFlags = fsConstants.O_CREAT | fsConstants.O_WRONLY
    | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let fd: number;
  try {
    fd = openSync(plan.file, writeFlags, 0o644);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === "ELOOP") {
      throw invalidInput(`Refusing symlink in service path: ${plan.file}`);
    }
    if (code === "ENXIO") {
      throw invalidInput(`Service target must be a regular file: ${plan.file}`);
    }
    throw new CLIError("SERVICE_INSTALL_FAILED", `Could not write service file: ${plan.file}`, ExitCode.ERROR);
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) {
      throw invalidInput(`Service target must be a regular file: ${plan.file}`);
    }
    if (process.platform !== "win32") {
      const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
      if (uid !== undefined && info.uid !== uid) {
        throw invalidInput(`Service target must be owned by the current user: ${plan.file}`);
      }
      fchmodSync(fd, 0o644);
    }
    ftruncateSync(fd, 0);
    writeFileSync(fd, plan.content ?? "", "utf8");
  } finally {
    closeSync(fd);
  }
  const run = options.run ?? defaultCommandRunner;
  for (const command of plan.commands) {
    const result = run(command.argv);
    if (result.status !== 0 && !command.ignoreFailure) {
      throw new CLIError(
        "SERVICE_INSTALL_FAILED",
        `\`${command.argv.join(" ")}\` exited ${result.status}: ${(result.stderr ?? "").trim().slice(-300)}`,
        ExitCode.ERROR,
      );
    }
  }
  const lingerEnabled = platform === "linux"
    ? (options.checkLinger ? options.checkLinger() : checkLinuxLinger({ run }))
    : null;
  return {
    action: "install",
    platform,
    serviceName: plan.serviceName,
    unit: plan.unit,
    file: plan.file,
    installed: true,
    running: true,
    deliveryMode: options.deliveryMode,
    handoffPath: options.handoffPath,
    logFile: options.spec.logFile,
    ...(platform === "linux" ? { lingerEnabled } : {}),
  };
}

export function uninstallWatchService(options: {
  readonly serviceName: string;
  readonly handoffPath: string;
  readonly logFile: string;
  readonly platform?: ServicePlatform;
  readonly home?: string;
  readonly uid?: number;
  readonly dryRun?: boolean;
  readonly run?: ServiceCommandRunner;
  readonly namespace?: WatchServiceNamespace;
}): WatchServiceActionResult {
  const platform = options.platform ?? resolveServicePlatform();
  const home = options.home ?? homedir();
  const plan = buildUninstallWatchServicePlan({
    platform,
    serviceName: options.serviceName,
    handoffPath: options.handoffPath,
    home,
    uid: options.uid,
    namespace: options.namespace,
  });
  if (options.dryRun) {
    return {
      action: "uninstall",
      platform,
      serviceName: plan.serviceName,
      unit: plan.unit,
      file: plan.file,
      dryRun: true,
      handoffPath: options.handoffPath,
      logFile: options.logFile,
      plan: renderWatchServicePlan(plan),
    };
  }
  const run = options.run ?? defaultCommandRunner;
  run(plan.commands[0]!.argv);
  assertNoSymlinkPath(plan.file, home);
  let removed = false;
  try {
    const info = lstatSync(plan.file);
    if (!info.isFile()) {
      throw invalidInput(`Refusing to remove non-regular service file: ${plan.file}`);
    }
    unlinkSync(plan.file);
    removed = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
      if (error instanceof CLIError) throw error;
      throw new CLIError("SERVICE_UNINSTALL_FAILED", `Could not remove service file: ${plan.file}`, ExitCode.ERROR);
    }
  }
  if (platform === "linux") {
    for (const command of plan.commands.slice(1)) {
      const result = run(command.argv);
      if (result.status !== 0 && !command.ignoreFailure) {
        throw new CLIError(
          "SERVICE_UNINSTALL_FAILED",
          `\`${command.argv.join(" ")}\` exited ${result.status}: ${(result.stderr ?? "").trim().slice(-300)}`,
          ExitCode.ERROR,
        );
      }
    }
  }
  return {
    action: "uninstall",
    platform,
    serviceName: plan.serviceName,
    unit: plan.unit,
    file: plan.file,
    installed: false,
    removed,
    handoffPath: options.handoffPath,
    logFile: options.logFile,
  };
}

/**
 * Read-only check for an installed unit/plist file in the given namespace. Never runs
 * systemctl/launchctl and treats symlinks or unreadable paths as not installed.
 */
export function isWatchServiceInstalled(options: {
  readonly serviceName: string;
  readonly namespace: WatchServiceNamespace;
  readonly platform?: ServicePlatform;
  readonly home?: string;
}): boolean {
  try {
    const platform = options.platform ?? resolveServicePlatform();
    const serviceName = validateServiceName(options.serviceName);
    const unit = platform === "linux"
      ? serviceSystemdUnit(serviceName, options.namespace)
      : serviceLaunchdLabel(serviceName, options.namespace);
    const file = assertContainedTarget(
      targetDirFor(platform, options.home ?? homedir()),
      platform === "linux" ? unit : `${unit}.plist`,
    );
    return lstatSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Cutover guidance when `tinycloud watch --install-service` covers an agent that already has a
 * legacy `feed watch` service installed: both daemons would deliver the same responses.
 */
export function legacyFeedServiceConflictNotice(options: {
  readonly cliName: string;
  readonly profile: string;
  readonly agent: string;
  readonly platform?: ServicePlatform;
  readonly home?: string;
}): string | null {
  const legacyName = sanitizeServiceName(options.profile, options.agent);
  if (!isWatchServiceInstalled({
    serviceName: legacyName,
    namespace: FEED_WATCH_SERVICE_NAMESPACE,
    platform: options.platform,
    home: options.home,
  })) {
    return null;
  }
  const quote = (value: string) => `'${safeInline(value).replace(/'/g, "'\\''")}'`;
  return [
    `Note: a legacy feed watch service (${legacyName}) is also installed for agent ${quote(options.agent)}.`,
    "Both services would deliver the same feed responses. After confirming the unified service, remove the legacy one with:",
    `  ${options.cliName} --profile ${quote(options.profile)} feed watch --agent ${quote(options.agent)} --uninstall-service`,
  ].join("\n");
}

export function getWatchServiceStatus(options: {
  readonly serviceName: string;
  readonly handoffPath: string;
  readonly logFile: string;
  readonly deliveryMode?: "webhook" | "runner";
  readonly platform?: ServicePlatform;
  readonly home?: string;
  readonly uid?: number;
  readonly run?: ServiceCommandRunner;
  readonly checkLinger?: () => boolean | null;
  readonly namespace?: WatchServiceNamespace;
}): WatchServiceActionResult {
  const platform = options.platform ?? resolveServicePlatform();
  const home = options.home ?? homedir();
  const uid = options.uid ?? process.getuid?.() ?? 0;
  const namespace = options.namespace ?? WATCH_SERVICE_NAMESPACE;
  const serviceName = validateServiceName(options.serviceName);
  const targetDir = targetDirFor(platform, home);
  const unit = platform === "linux"
    ? serviceSystemdUnit(serviceName, namespace)
    : serviceLaunchdLabel(serviceName, namespace);
  const file = assertContainedTarget(targetDir, platform === "linux" ? unit : `${unit}.plist`);
  assertNoSymlinkPath(file, home);
  let installed = false;
  try {
    installed = lstatSync(file).isFile();
  } catch {
    installed = false;
  }

  const run = options.run ?? defaultCommandRunner;
  let running = false;
  let activeState = installed ? "inactive" : "not-installed";
  let pid: number | null = null;

  if (platform === "linux") {
    const show = run([
      "systemctl",
      "--user",
      "show",
      unit,
      "--property=ActiveState,SubState,MainPID",
      "--no-pager",
    ]);
    if (show.status === 0 && show.stdout) {
      const map = new Map<string, string>();
      for (const line of show.stdout.split(/\r?\n/)) {
        const eq = line.indexOf("=");
        if (eq > 0) map.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
      }
      const state = map.get("ActiveState");
      if (installed && state) activeState = state;
      running = installed && state === "active";
      const parsedPid = Number(map.get("MainPID") ?? "");
      pid = installed && Number.isInteger(parsedPid) && parsedPid > 0 ? parsedPid : null;
    }
    const lingerEnabled = options.checkLinger ? options.checkLinger() : checkLinuxLinger({ run });
    return {
      action: "status",
      platform,
      serviceName,
      unit,
      file,
      installed,
      running,
      activeState,
      pid,
      ...(options.deliveryMode ? { deliveryMode: options.deliveryMode } : {}),
      handoffPath: options.handoffPath,
      logFile: options.logFile,
      lingerEnabled,
    };
  }

  const printed = run(["launchctl", "print", `gui/${uid}/${unit}`]);
  if (printed.status === 0 && printed.stdout) {
    const pidMatch = /\bpid\s*=\s*(\d+)/.exec(printed.stdout);
    const stateMatch = /\bstate\s*=\s*([A-Za-z0-9_-]+)/.exec(printed.stdout);
    if (installed && stateMatch?.[1]) activeState = stateMatch[1];
    pid = installed && pidMatch?.[1] ? Number(pidMatch[1]) : null;
    running = installed && (activeState === "running" || (pid !== null && pid > 0));
  }
  return {
    action: "status",
    platform,
    serviceName,
    unit,
    file,
    installed,
    running,
    activeState,
    pid,
    ...(options.deliveryMode ? { deliveryMode: options.deliveryMode } : {}),
    handoffPath: options.handoffPath,
    logFile: options.logFile,
  };
}
