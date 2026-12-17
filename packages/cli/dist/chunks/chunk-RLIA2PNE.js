import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  CONFIG_DIR,
  ExitCode,
  safeInline
} from "./chunk-3RSXBCGK.js";

// src/lib/watch-service.ts
import { spawnSync } from "child_process";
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
  writeFileSync
} from "fs";
import { homedir, userInfo } from "os";
import { dirname, isAbsolute, join, resolve, sep } from "path";
var WATCH_SERVICE_NAMESPACE = {
  systemdPrefix: "tinycloud-watch-",
  launchdPrefix: "xyz.tinycloud.watch.",
  description: "TinyCloud watcher"
};
var FEED_WATCH_SERVICE_NAMESPACE = {
  systemdPrefix: "tinycloud-feed-watch-",
  launchdPrefix: "xyz.tinycloud.feed.watch.",
  description: "TinyCloud feed watcher"
};
var SERVICE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
var ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
var CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
function invalidInput(message) {
  return new CLIError("INVALID_INPUT", message, ExitCode.USAGE_ERROR);
}
function assertCleanValue(value, label) {
  if (CONTROL_CHAR_PATTERN.test(value)) {
    throw invalidInput(`${label} must not contain control or newline characters`);
  }
  return value;
}
function assertAbsoluteCleanPath(value, label) {
  assertCleanValue(value, label);
  if (!isAbsolute(value)) {
    throw invalidInput(`${label} must be an absolute path`);
  }
  return resolve(value);
}
function validateServiceName(name) {
  assertCleanValue(name, "--service-name");
  if (!SERVICE_NAME_PATTERN.test(name)) {
    throw invalidInput(`--service-name must match ${SERVICE_NAME_PATTERN} (lowercase alphanumeric and hyphens, max 32 chars)`);
  }
  return name;
}
function sanitizeServiceName(...parts) {
  const sanitized = parts.filter((part) => typeof part === "string" && part.length > 0).join("-").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/g, "");
  return sanitized && SERVICE_NAME_PATTERN.test(sanitized) ? sanitized : "default";
}
function defaultWatchServiceName(profile, recipient) {
  return sanitizeServiceName(profile, recipient);
}
function resolveServicePlatform(platform = process.platform) {
  if (platform === "linux" || platform === "darwin") return platform;
  throw invalidInput(`Service supervision supports Linux (systemd --user) and macOS (launchd) only (got ${platform})`);
}
function resolveWatchServiceAction(options) {
  const activeCount = [options.installService, options.uninstallService, options.serviceStatus].filter((flag) => flag === true).length;
  if (activeCount > 1) {
    throw invalidInput("Choose only one of --install-service, --uninstall-service, or --service-status.");
  }
  const action = options.installService === true ? "install" : options.uninstallService === true ? "uninstall" : options.serviceStatus === true ? "status" : void 0;
  if (options.dryRun === true && action !== "install" && action !== "uninstall") {
    throw invalidInput("--dry-run requires --install-service or --uninstall-service.");
  }
  if (action === "install") {
    if (options.once === true) {
      throw invalidInput("--install-service runs continuously and cannot be combined with --once.");
    }
    if (options.runner === void 0 && options.webhook === void 0) {
      throw invalidInput("Cannot install a background service in stdout mode: pass --runner or --webhook so responses have a delivery target.");
    }
  }
  return action;
}
var serviceLaunchdLabel = (name, namespace = WATCH_SERVICE_NAMESPACE) => `${namespace.launchdPrefix}${validateServiceName(name)}`;
var serviceSystemdUnit = (name, namespace = WATCH_SERVICE_NAMESPACE) => `${namespace.systemdPrefix}${validateServiceName(name)}.service`;
function escapeXml(value) {
  assertCleanValue(value, "plist field");
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function escapeSystemdPercent(value, label) {
  assertCleanValue(value, label);
  return value.replace(/%/g, "%%");
}
function escapeSystemdQuoted(value, label, expandDollar) {
  assertCleanValue(value, label);
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%");
  return `"${expandDollar ? escaped.replace(/\$/g, "$$$$") : escaped}"`;
}
function validateSpec(spec) {
  const name = validateServiceName(spec.name);
  if (spec.argv.length === 0) {
    throw invalidInput("Service command argv cannot be empty");
  }
  const argv = spec.argv.map((arg, index) => assertCleanValue(arg, `service argv[${index}]`));
  const cwd = assertAbsoluteCleanPath(spec.cwd, "service working directory");
  const logFile = assertAbsoluteCleanPath(spec.logFile, "service log file");
  const env = Object.entries(spec.env).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => {
    if (!ENV_KEY_PATTERN.test(key)) {
      throw invalidInput(`Invalid service environment variable name: ${key}`);
    }
    assertCleanValue(value, `env ${key}`);
    return [key, value];
  });
  return { name, cwd, logFile, argv, env };
}
function renderLaunchdPlist(spec, namespace = WATCH_SERVICE_NAMESPACE) {
  const checked = validateSpec(spec);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    `  <string>${escapeXml(serviceLaunchdLabel(checked.name, namespace))}</string>`,
    "  <key>ProgramArguments</key>",
    "  <array>",
    ...checked.argv.map((arg) => `    <string>${escapeXml(arg)}</string>`),
    "  </array>",
    "  <key>WorkingDirectory</key>",
    `  <string>${escapeXml(checked.cwd)}</string>`,
    "  <key>EnvironmentVariables</key>",
    "  <dict>",
    ...checked.env.flatMap(([key, value]) => [
      `    <key>${escapeXml(key)}</key>`,
      `    <string>${escapeXml(value)}</string>`
    ]),
    "  </dict>",
    "  <key>Umask</key>",
    "  <integer>63</integer>",
    "  <key>AbandonProcessGroup</key>",
    "  <false/>",
    "  <key>RunAtLoad</key>",
    "  <true/>",
    "  <key>KeepAlive</key>",
    "  <true/>",
    "  <key>ThrottleInterval</key>",
    "  <integer>30</integer>",
    "  <key>ProcessType</key>",
    "  <string>Background</string>",
    "  <key>StandardOutPath</key>",
    `  <string>${escapeXml(checked.logFile)}</string>`,
    "  <key>StandardErrorPath</key>",
    `  <string>${escapeXml(checked.logFile)}</string>`,
    "</dict>",
    "</plist>",
    ""
  ].join("\n");
}
function renderSystemdUnitFile(spec, namespace = WATCH_SERVICE_NAMESPACE) {
  const checked = validateSpec(spec);
  return [
    "[Unit]",
    `Description=${assertCleanValue(namespace.description, "Description")}`,
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    "UMask=0077",
    `WorkingDirectory=${escapeSystemdPercent(checked.cwd, "WorkingDirectory")}`,
    ...checked.env.map(([key, value]) => `Environment=${escapeSystemdQuoted(`${key}=${value}`, `Environment ${key}`, false)}`),
    `ExecStart=${checked.argv.map((arg, index) => escapeSystemdQuoted(arg, `ExecStart[${index}]`, true)).join(" ")}`,
    "KillMode=control-group",
    "SendSIGKILL=yes",
    "TimeoutStopSec=15",
    "Restart=always",
    "RestartSec=30",
    `StandardOutput=append:${escapeSystemdPercent(checked.logFile, "StandardOutput")}`,
    `StandardError=append:${escapeSystemdPercent(checked.logFile, "StandardError")}`,
    "",
    "[Install]",
    "WantedBy=default.target",
    ""
  ].join("\n");
}
function buildWatchServiceEnv(env = process.env, tcHome = dirname(CONFIG_DIR), options = {}) {
  const out = {
    PATH: env.PATH && !CONTROL_CHAR_PATTERN.test(env.PATH) ? env.PATH : "/usr/bin:/bin",
    TC_HOME: assertAbsoluteCleanPath(tcHome, "TC_HOME")
  };
  if (env.TC_HOST && env.TC_HOST.trim()) {
    out.TC_HOST = assertCleanValue(env.TC_HOST, "TC_HOST");
  }
  if (env.TINYCLOUD_RETRY !== void 0 && env.TINYCLOUD_RETRY !== "") {
    out.TINYCLOUD_RETRY = assertCleanValue(env.TINYCLOUD_RETRY, "TINYCLOUD_RETRY");
  }
  const courierHome = options.courierHome ?? (env.COURIER_HOME && env.COURIER_HOME.trim() ? env.COURIER_HOME : void 0);
  if (courierHome) {
    out.COURIER_HOME = assertAbsoluteCleanPath(courierHome, "COURIER_HOME");
  }
  return out;
}
function resolveExecutableOnPath(command, pathEnv = process.env.PATH) {
  assertCleanValue(command, "runner binary");
  if (command.includes("/") || command.includes("\\")) {
    return resolve(command);
  }
  const dirs = (pathEnv ?? "/usr/bin:/bin").split(":").filter(Boolean);
  for (const dir of dirs) {
    const candidate = join(dir, command);
    try {
      const info = statSync(candidate);
      if (info.isFile() && (process.platform === "win32" || (info.mode & 73) !== 0)) {
        return resolve(candidate);
      }
    } catch {
    }
  }
  return command;
}
function buildUnifiedWatchArgv(input) {
  const execPath = assertAbsoluteCleanPath(input.execPath, "node executable");
  const entryScript = assertAbsoluteCleanPath(input.entryScript, "CLI entrypoint");
  const handoffPath = assertAbsoluteCleanPath(input.handoffPath, "--handoff path");
  const argv = [
    execPath,
    entryScript,
    "--profile",
    assertCleanValue(input.profile, "--profile")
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
    handoffPath
  );
  if (input.runnerArgv) {
    const [bin, ...rest] = input.runnerArgv;
    const pinned = [resolveExecutableOnPath(bin, input.pathEnv), ...rest];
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
function targetDirFor(platform, home) {
  const absHome = assertAbsoluteCleanPath(home, "home directory");
  return platform === "linux" ? join(absHome, ".config", "systemd", "user") : join(absHome, "Library", "LaunchAgents");
}
function assertContainedTarget(baseDir, fileName) {
  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(baseDir, fileName);
  if (!resolvedTarget.startsWith(`${resolvedBase}${sep}`) || dirname(resolvedTarget) !== resolvedBase) {
    throw invalidInput(`Service target path escaped base directory: ${fileName}`);
  }
  return resolvedTarget;
}
function assertNoSymlinkPath(targetPath, stopAt) {
  const resolvedStop = resolve(stopAt);
  let current = resolve(targetPath);
  while (true) {
    try {
      const info = lstatSync(current);
      if (info.isSymbolicLink()) {
        throw invalidInput(`Refusing symlink in service path: ${current}`);
      }
    } catch (error) {
      if (error?.code !== "ENOENT") {
        if (error instanceof CLIError) throw error;
        throw invalidInput(`Unable to inspect service path: ${current}`);
      }
    }
    if (current === resolvedStop || dirname(current) === current) break;
    current = dirname(current);
  }
}
function buildInstallWatchServicePlan(options) {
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
        { argv: ["systemctl", "--user", "restart", unit] }
      ]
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
      { argv: ["launchctl", "bootstrap", domain, assertContainedTarget(targetDir, `${label}.plist`)] }
    ]
  };
}
function buildUninstallWatchServicePlan(options) {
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
        { argv: ["systemctl", "--user", "reset-failed", unit], ignoreFailure: true }
      ]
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
    commands: [{ argv: ["launchctl", "bootout", `${domain}/${label}`], ignoreFailure: true }]
  };
}
var shellWord = (word) => /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`;
function renderWatchServicePlan(plan) {
  const header = `# ${plan.file}
${plan.content ? `${plan.content}
` : "# remove service unit/plist file\n"}`;
  const cmds = plan.commands.map((cmd) => cmd.argv.map(shellWord).join(" ")).join("\n");
  return `${header}# commands:
${cmds}
`;
}
function ensurePrivateLogFile(profileDir, logFile, home) {
  const absProfile = assertAbsoluteCleanPath(profileDir, "profile directory");
  const absLog = assertAbsoluteCleanPath(logFile, "log file");
  const resolvedHome = home !== void 0 ? resolve(home) : void 0;
  const resolvedConfigDir = resolve(CONFIG_DIR);
  const stopAt = resolvedHome && (absProfile === resolvedHome || absProfile.startsWith(`${resolvedHome}${sep}`)) ? resolvedHome : absProfile === resolvedConfigDir || absProfile.startsWith(`${resolvedConfigDir}${sep}`) ? resolvedConfigDir : dirname(absProfile);
  assertNoSymlinkPath(absProfile, stopAt);
  mkdirSync(absProfile, { recursive: true, mode: 448 });
  const dirInfo = lstatSync(absProfile);
  if (dirInfo.isSymbolicLink() || !dirInfo.isDirectory()) {
    throw invalidInput(`Profile directory is invalid: ${absProfile}`);
  }
  if (process.platform !== "win32") {
    chmodSync(absProfile, 448);
  }
  const logStop = absLog.startsWith(`${absProfile}${sep}`) ? absProfile : dirname(absLog);
  assertNoSymlinkPath(absLog, logStop);
  const flags = fsConstants.O_CREAT | fsConstants.O_APPEND | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let fd;
  try {
    fd = openSync(absLog, flags, 384);
  } catch (error) {
    const code = error?.code;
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
      const uid = typeof process.getuid === "function" ? process.getuid() : void 0;
      if (uid !== void 0 && info.uid !== uid) {
        throw invalidInput(`Log file must be owned by the current user: ${absLog}`);
      }
      fchmodSync(fd, 384);
    }
  } finally {
    closeSync(fd);
  }
}
function defaultCommandRunner(argv) {
  const result = spawnSync(argv[0], argv.slice(1), { encoding: "utf8", env: process.env });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? ""
  };
}
function checkLinuxLinger(options = {}) {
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
  }
  return existsSync(lingerDir) ? false : null;
}
function linuxLingerNotice(user = process.env.USER || "$USER") {
  const cleanUser = /^[a-zA-Z0-9._-]+$/.test(user) ? user : "$USER";
  return `Note: user lingering is off, so this service stops when you log out. To keep it running across logouts/reboots, run: sudo loginctl enable-linger ${cleanUser}`;
}
function installWatchService(options) {
  const platform = options.platform ?? resolveServicePlatform();
  const home = options.home ?? homedir();
  const plan = buildInstallWatchServicePlan({
    platform,
    spec: options.spec,
    handoffPath: options.handoffPath,
    home,
    uid: options.uid,
    namespace: options.namespace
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
      plan: renderWatchServicePlan(plan)
    };
  }
  ensurePrivateLogFile(options.profileDir, options.spec.logFile, home);
  const targetDir = targetDirFor(platform, home);
  assertNoSymlinkPath(targetDir, home);
  mkdirSync(targetDir, { recursive: true });
  assertNoSymlinkPath(plan.file, home);
  const writeFlags = fsConstants.O_CREAT | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let fd;
  try {
    fd = openSync(plan.file, writeFlags, 420);
  } catch (error) {
    const code = error?.code;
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
      const uid = typeof process.getuid === "function" ? process.getuid() : void 0;
      if (uid !== void 0 && info.uid !== uid) {
        throw invalidInput(`Service target must be owned by the current user: ${plan.file}`);
      }
      fchmodSync(fd, 420);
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
        ExitCode.ERROR
      );
    }
  }
  const lingerEnabled = platform === "linux" ? options.checkLinger ? options.checkLinger() : checkLinuxLinger({ run }) : null;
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
    ...platform === "linux" ? { lingerEnabled } : {}
  };
}
function uninstallWatchService(options) {
  const platform = options.platform ?? resolveServicePlatform();
  const home = options.home ?? homedir();
  const plan = buildUninstallWatchServicePlan({
    platform,
    serviceName: options.serviceName,
    handoffPath: options.handoffPath,
    home,
    uid: options.uid,
    namespace: options.namespace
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
      plan: renderWatchServicePlan(plan)
    };
  }
  const run = options.run ?? defaultCommandRunner;
  run(plan.commands[0].argv);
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
    if (error?.code !== "ENOENT") {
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
          ExitCode.ERROR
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
    logFile: options.logFile
  };
}
function isWatchServiceInstalled(options) {
  try {
    const platform = options.platform ?? resolveServicePlatform();
    const serviceName = validateServiceName(options.serviceName);
    const unit = platform === "linux" ? serviceSystemdUnit(serviceName, options.namespace) : serviceLaunchdLabel(serviceName, options.namespace);
    const file = assertContainedTarget(
      targetDirFor(platform, options.home ?? homedir()),
      platform === "linux" ? unit : `${unit}.plist`
    );
    return lstatSync(file).isFile();
  } catch {
    return false;
  }
}
function legacyFeedServiceConflictNotice(options) {
  const legacyName = sanitizeServiceName(options.profile, options.agent);
  if (!isWatchServiceInstalled({
    serviceName: legacyName,
    namespace: FEED_WATCH_SERVICE_NAMESPACE,
    platform: options.platform,
    home: options.home
  })) {
    return null;
  }
  const quote = (value) => `'${safeInline(value).replace(/'/g, "'\\''")}'`;
  return [
    `Note: a legacy feed watch service (${legacyName}) is also installed for agent ${quote(options.agent)}.`,
    "Both services would deliver the same feed responses. After confirming the unified service, remove the legacy one with:",
    `  ${options.cliName} --profile ${quote(options.profile)} feed watch --agent ${quote(options.agent)} --uninstall-service`
  ].join("\n");
}
function getWatchServiceStatus(options) {
  const platform = options.platform ?? resolveServicePlatform();
  const home = options.home ?? homedir();
  const uid = options.uid ?? process.getuid?.() ?? 0;
  const namespace = options.namespace ?? WATCH_SERVICE_NAMESPACE;
  const serviceName = validateServiceName(options.serviceName);
  const targetDir = targetDirFor(platform, home);
  const unit = platform === "linux" ? serviceSystemdUnit(serviceName, namespace) : serviceLaunchdLabel(serviceName, namespace);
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
  let pid = null;
  if (platform === "linux") {
    const show = run([
      "systemctl",
      "--user",
      "show",
      unit,
      "--property=ActiveState,SubState,MainPID",
      "--no-pager"
    ]);
    if (show.status === 0 && show.stdout) {
      const map = /* @__PURE__ */ new Map();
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
      ...options.deliveryMode ? { deliveryMode: options.deliveryMode } : {},
      handoffPath: options.handoffPath,
      logFile: options.logFile,
      lingerEnabled
    };
  }
  const printed = run(["launchctl", "print", `gui/${uid}/${unit}`]);
  if (printed.status === 0 && printed.stdout) {
    const pidMatch = /\bpid\s*=\s*(\d+)/.exec(printed.stdout);
    const stateMatch = /\bstate\s*=\s*([A-Za-z0-9_-]+)/.exec(printed.stdout);
    if (installed && stateMatch?.[1]) activeState = stateMatch[1];
    pid = installed && pidMatch?.[1] ? Number(pidMatch[1]) : null;
    running = installed && (activeState === "running" || pid !== null && pid > 0);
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
    ...options.deliveryMode ? { deliveryMode: options.deliveryMode } : {},
    handoffPath: options.handoffPath,
    logFile: options.logFile
  };
}

export {
  WATCH_SERVICE_NAMESPACE,
  FEED_WATCH_SERVICE_NAMESPACE,
  assertCleanValue,
  assertAbsoluteCleanPath,
  validateServiceName,
  sanitizeServiceName,
  defaultWatchServiceName,
  resolveServicePlatform,
  resolveWatchServiceAction,
  serviceLaunchdLabel,
  serviceSystemdUnit,
  renderLaunchdPlist,
  renderSystemdUnitFile,
  buildWatchServiceEnv,
  resolveExecutableOnPath,
  buildUnifiedWatchArgv,
  assertNoSymlinkPath,
  buildInstallWatchServicePlan,
  buildUninstallWatchServicePlan,
  renderWatchServicePlan,
  ensurePrivateLogFile,
  defaultCommandRunner,
  checkLinuxLinger,
  linuxLingerNotice,
  installWatchService,
  uninstallWatchService,
  isWatchServiceInstalled,
  legacyFeedServiceConflictNotice,
  getWatchServiceStatus
};
//# sourceMappingURL=chunk-RLIA2PNE.js.map