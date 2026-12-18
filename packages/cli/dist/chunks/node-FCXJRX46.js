import {
  NODE_SERVICE_DEFAULT_PORT,
  disableRemoteAccess,
  enableRemoteAccess,
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  findNodeBinary,
  getLocalNodeServiceStatus,
  getRemoteAccessStatus,
  inspectConnectedClients,
  installLocalNodeService,
  isExecutableFile,
  measureNodeStorage,
  probeNodeHealthAndInfo,
  readLocalNodeLogs,
  readLocalNodeState,
  resolveLocalNodePaths,
  restartLocalNodeService,
  startLocalNodeService,
  stopLocalNodeService,
  uninstallLocalNodeService,
  validateLocalPort,
  waitForNodeReady,
  writeLocalNodeState,
  writeNodeConfig,
  writePrivateFileAtomic
} from "./chunk-YJTL6O73.js";
import {
  assertAbsoluteCleanPath,
  assertCleanValue,
  assertNoSymlinkPath,
  defaultCommandRunner
} from "./chunk-RLIA2PNE.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode,
  formatField,
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/lib/node-sync.ts
import { existsSync, lstatSync, readFileSync } from "fs";
var NODE_SYNC_TIMEOUT_MS = 1e4;
function unquoteEnvValue(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') || trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}
function readAdminSecretFromEnvFile(envFile) {
  if (!existsSync(envFile)) return void 0;
  const stat = lstatSync(envFile);
  if (stat.isSymbolicLink() || !stat.isFile()) return void 0;
  const content = readFileSync(envFile, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key === "TINYCLOUD_ADMIN_SECRET") {
      const val = unquoteEnvValue(trimmed.slice(eq + 1));
      if (val.length > 0) return val;
    }
  }
  return void 0;
}
function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return void 0;
  }
}
function isLoopbackHostname(hostname) {
  return hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}
function resolveNodeSyncTarget(options = {}) {
  const env = options.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths({ env });
  const localState = readLocalNodeState(paths.stateFile);
  const rawHost = options.host ?? localState?.url;
  if (!rawHost || rawHost.trim().length === 0) {
    throw new CLIError(
      "MISSING_CONFIG",
      "No node to ask. Pass --host <url> for the node to inspect, or run this on the computer with your local node.",
      ExitCode.USAGE_ERROR
    );
  }
  const baseUrl = rawHost.trim().replace(/\/+$/, "");
  const parsed = parseUrl(baseUrl);
  if (parsed === void 0 || parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHostname(parsed.hostname))) {
    throw new CLIError(
      "INVALID_INPUT",
      "--host must be an https URL, or an http URL on this computer (localhost, 127.0.0.1 or [::1]).",
      ExitCode.USAGE_ERROR
    );
  }
  const localOrigin = localState ? parseUrl(localState.url)?.origin : void 0;
  const envFile = localState?.envFile ?? paths.envFile;
  const localSecret = localOrigin === parsed.origin ? readAdminSecretFromEnvFile(envFile) : void 0;
  const secret = options.adminSecret?.trim() || env.TINYCLOUD_ADMIN_SECRET?.trim() || localSecret;
  if (!secret) {
    throw new CLIError(
      "MISSING_CONFIG",
      localOrigin === parsed.origin ? `TINYCLOUD_ADMIN_SECRET is required for node replication admin endpoints. Set TINYCLOUD_ADMIN_SECRET, or add a line TINYCLOUD_ADMIN_SECRET=<value> (letters, digits and ._~+/=- only) to ${envFile}.` : `TINYCLOUD_ADMIN_SECRET is required for node replication admin endpoints. Set TINYCLOUD_ADMIN_SECRET to the admin secret of ${parsed.origin}.`,
      ExitCode.USAGE_ERROR
    );
  }
  return { baseUrl, adminSecret: secret };
}
async function fetchAdminJson(url, method, adminSecret, fetchImpl, timeoutMs = NODE_SYNC_TIMEOUT_MS) {
  const signal = AbortSignal.timeout(timeoutMs);
  const origin = new URL(url).origin;
  try {
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${adminSecret}`,
        Accept: "application/json"
      },
      redirect: "error",
      signal
    });
    if (!response.ok) {
      const body = (await response.text().catch(() => "")).trim();
      const detail = body.length > 0 ? `: ${body}` : "";
      throw new CLIError(
        "NODE_ERROR",
        `Node admin replication endpoint returned HTTP ${response.status}${detail}`,
        ExitCode.NODE_ERROR
      );
    }
    return await response.json();
  } catch (error) {
    if (error instanceof CLIError) throw error;
    if (signal.aborted) {
      throw new CLIError(
        "NETWORK_ERROR",
        `${origin} did not answer within ${Math.round(timeoutMs / 1e3)}s.`,
        ExitCode.NETWORK_ERROR
      );
    }
    if (error instanceof SyntaxError) {
      throw new CLIError("NODE_ERROR", `${origin} returned a response that is not JSON.`, ExitCode.NODE_ERROR);
    }
    throw new CLIError("NETWORK_ERROR", `Could not reach ${origin}.`, ExitCode.NETWORK_ERROR);
  }
}
async function getNodeSyncStatus(options = {}) {
  const { baseUrl, adminSecret } = resolveNodeSyncTarget(options);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const query = options.space ? `?space=${encodeURIComponent(options.space)}` : "";
  return fetchAdminJson(
    `${baseUrl}/admin/replication/status${query}`,
    "GET",
    adminSecret,
    fetchImpl,
    options.timeoutMs
  );
}
async function triggerNodeSyncNow(options) {
  const space = options.space.trim();
  if (!space) {
    throw new CLIError("INVALID_INPUT", "--space must not be empty", ExitCode.USAGE_ERROR);
  }
  const { baseUrl, adminSecret } = resolveNodeSyncTarget(options);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return fetchAdminJson(
    `${baseUrl}/admin/replication/sync/${encodeURIComponent(space)}`,
    "POST",
    adminSecret,
    fetchImpl,
    options.timeoutMs
  );
}

// src/lib/node-tray.ts
import { spawn, spawnSync } from "child_process";
import { existsSync as existsSync2, mkdirSync, statSync, unlinkSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
var TRAY_LAUNCHD_LABEL = "xyz.tinycloud.node.tray";
var TRAY_DESKTOP_FILE = "tinycloud-node-tray.desktop";
async function collectTraySnapshot(options = {}) {
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: options.serviceDeps?.homeDir });
  const localState = readLocalNodeState(paths.stateFile);
  const port = localState?.port ?? NODE_SERVICE_DEFAULT_PORT;
  const url = localState?.url ?? `http://127.0.0.1:${port}`;
  const serviceStatus = getLocalNodeServiceStatus({ paths, deps: options.serviceDeps });
  const probe = await probeNodeHealthAndInfo(url, options.fetchImpl);
  const storage = measureNodeStorage(localState?.dataDir ?? paths.dataDir);
  const connected = await inspectConnectedClients(localState?.dataDir ?? paths.dataDir, {
    profilesDir: paths.profilesDir,
    port
  });
  const remote = await getRemoteAccessStatus({ paths });
  const state = probe.healthy ? "running" : serviceStatus.running ? "degraded" : "stopped";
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
    remote,
    checkedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function resolveTrayAssetPath(filename) {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, "../../assets/tray", filename),
    resolve(here, "../assets/tray", filename)
  ];
  for (const candidate of candidates) {
    if (existsSync2(candidate)) return candidate;
  }
  throw new CLIError("TRAY_ASSET_MISSING", `Tray asset not found: ${filename}`, ExitCode.NOT_FOUND);
}
function renderLinuxTrayDesktopEntry(options) {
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
    ""
  ].join("\n");
}
function xmlEsc(value) {
  assertCleanValue(value, "plist value");
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function resolveCliBinaryPath(options = {}) {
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
  const pathDirs = (env.PATH ?? "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin").split(":").filter(Boolean);
  for (const dir of [...pathDirs, "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"]) {
    const candidate = join(dir, "tinycloud");
    if (isExecutableFile(candidate)) return resolve(candidate);
  }
  throw new CLIError(
    "CLI_BINARY_NOT_FOUND",
    "Could not locate an executable tinycloud CLI binary.",
    ExitCode.NOT_FOUND
  );
}
function buildSanitizedLaunchdPath(cliBin, env) {
  const rawSegments = [
    dirname(process.execPath),
    dirname(cliBin),
    ...env.PATH ? env.PATH.split(":") : [],
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin"
  ];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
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
function renderMacosTrayLaunchdPlist(options) {
  const menubarBinary = assertAbsoluteCleanPath(options.menubarBinary, "tinycloud-node-menubar");
  const cliBin = assertAbsoluteCleanPath(options.cliBin, "tinycloud CLI binary");
  const logFile = assertAbsoluteCleanPath(options.logFile, "tray log");
  const pathEnv = buildSanitizedLaunchdPath(cliBin, options.env ?? process.env);
  const tcHome = options.tcHome ? assertAbsoluteCleanPath(options.tcHome, "TC_HOME") : void 0;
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
    ...tcHome ? ["    <key>TC_HOME</key>", `    <string>${xmlEsc(tcHome)}</string>`] : [],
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
    ""
  ].join("\n");
}
function compileMacosMenubarIfNeeded(swiftSource, outputBinary, compileSwift) {
  mkdirSync(dirname(outputBinary), { recursive: true, mode: 448 });
  let needsBuild = !existsSync2(outputBinary);
  if (!needsBuild) {
    needsBuild = statSync(swiftSource).mtimeMs > statSync(outputBinary).mtimeMs;
  }
  if (needsBuild) {
    if (compileSwift) {
      compileSwift(swiftSource, outputBinary);
    } else {
      const res = spawnSync("swiftc", ["-O", swiftSource, "-o", outputBinary], { encoding: "utf8", env: process.env });
      if (res.status !== 0) {
        throw new CLIError(
          "TRAY_BUILD_FAILED",
          `Failed to compile macOS menu bar helper with swiftc: ${(res.stderr || res.stdout || "").trim()}`,
          ExitCode.ERROR
        );
      }
    }
  }
  return outputBinary;
}
function launchTrayApp(options) {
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
        { hint: "Use `tinycloud node tray --once` or `tinycloud node tray --watch` in headless environments." }
      );
    }
    const script = resolveTrayAssetPath("linux-tray.py");
    const { pid: pid2 } = spawnFn("python3", [script, "--cli", options.cliBin]);
    return { launched: true, platform, pid: pid2 ?? null, helperPath: script };
  }
  const swiftSrc = resolveTrayAssetPath("macos-menubar.swift");
  const outBin = join(paths.binDir, "tinycloud-node-menubar");
  compileMacosMenubarIfNeeded(swiftSrc, outBin, deps.compileSwift);
  const { pid } = spawnFn(outBin, ["--cli", options.cliBin]);
  return { launched: true, platform, pid: pid ?? null, helperPath: outBin };
}
function installTrayAutostart(options) {
  const deps = options.deps ?? {};
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const paths = options.paths ?? resolveLocalNodePaths();
  if (platform === "linux") {
    const desktopDir = join(paths.osHome, ".config", "autostart");
    assertNoSymlinkPath(desktopDir, paths.osHome);
    mkdirSync(desktopDir, { recursive: true, mode: 448 });
    const file2 = join(desktopDir, TRAY_DESKTOP_FILE);
    assertNoSymlinkPath(file2, desktopDir);
    const content = renderLinuxTrayDesktopEntry({
      cliBin: options.cliBin,
      trayScript: resolveTrayAssetPath("linux-tray.py")
    });
    writePrivateFileAtomic(file2, content, 384);
    return { installed: true, platform, file: file2 };
  }
  const agentsDir = join(paths.osHome, "Library", "LaunchAgents");
  assertNoSymlinkPath(agentsDir, paths.osHome);
  mkdirSync(agentsDir, { recursive: true, mode: 448 });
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
    tcHome: paths.osHome
  });
  writePrivateFileAtomic(file, plist, 384);
  return { installed: true, platform, file };
}
function uninstallTrayAutostart(options = {}) {
  const deps = options.deps ?? {};
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const paths = options.paths ?? resolveLocalNodePaths();
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const run = deps.run ?? defaultCommandRunner;
  const file = platform === "linux" ? join(paths.osHome, ".config", "autostart", TRAY_DESKTOP_FILE) : join(paths.osHome, "Library", "LaunchAgents", `${TRAY_LAUNCHD_LABEL}.plist`);
  if (platform === "darwin") {
    try {
      run(["launchctl", "bootout", `gui/${uid}/${TRAY_LAUNCHD_LABEL}`]);
    } catch {
    }
  }
  let removed = false;
  try {
    unlinkSync(file);
    removed = true;
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  return { removed, platform, file };
}

// src/commands/node.ts
function parsePositiveInt(raw, label) {
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n <= 0) {
    throw new CLIError("INVALID_INPUT", `${label} must be a positive integer (got ${raw})`, ExitCode.USAGE_ERROR);
  }
  return n;
}
function registerNodeCommand(program) {
  const node = program.command("node").description("Local node lifecycle, health, remote access, and system tray");
  node.command("health").description("Check node health").action(async (_options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
      const start = Date.now();
      const response = await fetch(`${ctx.host}/healthz`);
      const latencyMs = Date.now() - start;
      outputJson({
        healthy: response.ok,
        host: ctx.host,
        latencyMs
      });
    } catch (error) {
      if (error instanceof TypeError && error.message.includes("fetch")) {
        outputJson({
          healthy: false,
          host: (await ProfileManager.resolveContext(cmd.optsWithGlobals(), { storedSession: "unused" })).host,
          error: "Connection refused"
        });
      } else {
        return handleError(error);
      }
    }
  });
  node.command("version").description("Get node version").action(async (_options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
      const response = await fetch(`${ctx.host}/info`);
      if (!response.ok) {
        throw new CLIError("NODE_ERROR", `Node returned ${response.status}`, ExitCode.NODE_ERROR);
      }
      const data = await response.json();
      outputJson({ ...data, host: ctx.host });
    } catch (error) {
      return handleError(error);
    }
  });
  node.command("status").description("Combined health, version, and local node runtime status").action(async (_options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
      const paths = resolveLocalNodePaths();
      const localState = readLocalNodeState(paths.stateFile);
      const start = Date.now();
      const [healthRes, versionRes] = await Promise.allSettled([
        fetch(`${ctx.host}/healthz`),
        fetch(`${ctx.host}/info`)
      ]);
      const latencyMs = Date.now() - start;
      const healthy = healthRes.status === "fulfilled" && healthRes.value.ok;
      let versionData = {};
      if (versionRes.status === "fulfilled" && versionRes.value.ok) {
        versionData = await versionRes.value.json();
      }
      let localNode;
      if (localState) {
        const svc = getLocalNodeServiceStatus({ paths });
        const storage = measureNodeStorage(localState.dataDir);
        const remote2 = await getRemoteAccessStatus({ paths });
        localNode = {
          installed: svc.installed,
          state: svc.running ? "running" : "stopped",
          serviceManager: svc.serviceManager,
          pid: svc.pid,
          url: localState.url,
          nodeDid: (typeof versionData.nodeId === "string" ? versionData.nodeId : localState.nodeDid) ?? null,
          storage,
          remote: remote2
        };
      }
      outputJson({
        healthy,
        host: ctx.host,
        latencyMs,
        ...versionData,
        ...localNode ? { localNode } : {}
      });
    } catch (error) {
      return handleError(error);
    }
  });
  node.command("start").description("Start the local TinyCloud node service").option("--node-bin <path>", "Path to tinycloud-node binary").option("--port <port>", "Local loopback port override").option("--timeout <ms>", "Startup readiness timeout in milliseconds", "15000").action(async (options) => {
    try {
      const paths = resolveLocalNodePaths();
      const prevState = readLocalNodeState(paths.stateFile);
      const port = options.port !== void 0 ? validateLocalPort(Number.parseInt(options.port, 10)) : prevState?.port ?? NODE_SERVICE_DEFAULT_PORT;
      const binaryPath = options.nodeBin ? findNodeBinary({ explicitPath: options.nodeBin, paths })?.path : prevState?.binaryPath ?? findNodeBinary({ paths })?.path;
      const portChanged = options.port !== void 0 && port !== prevState?.port;
      const binChanged = options.nodeBin !== void 0 && Boolean(binaryPath) && binaryPath !== prevState?.binaryPath;
      if (portChanged) {
        ensureLocalNodeDirs(paths);
        writeNodeConfig(paths.configFile, { port, dataDir: prevState?.dataDir ?? paths.dataDir, stopAt: paths.root });
      }
      const url = `http://127.0.0.1:${port}`;
      if (prevState && (portChanged || binChanged)) {
        writeLocalNodeState(paths.stateFile, {
          ...prevState,
          port,
          url,
          ...binaryPath ? { binaryPath } : {},
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
      }
      const started = (portChanged || binChanged) && binaryPath ? await installLocalNodeService({ paths, binaryPath, port, start: true }) : await startLocalNodeService({ paths, binaryPath, port });
      const ready = await waitForNodeReady(url, {
        timeoutMs: parsePositiveInt(options.timeout ?? "15000", "--timeout"),
        ...started.serviceManager === "detached-pid" ? { pid: started.pid, stderrLog: paths.stderrLog, envFile: paths.envFile } : {}
      });
      const latest = readLocalNodeState(paths.stateFile);
      if (latest) {
        writeLocalNodeState(paths.stateFile, {
          ...latest,
          port,
          url,
          ...binaryPath ? { binaryPath } : {},
          nodeDid: ready.nodeId,
          ...ready.version ? { nodeVersion: ready.version } : {},
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
      }
      const payload = {
        started: true,
        url,
        nodeDid: ready.nodeId,
        nodeVersion: ready.version ?? null,
        serviceManager: started.serviceManager,
        pid: started.pid
      };
      if (shouldOutputJson()) {
        outputJson(payload);
      } else {
        process.stdout.write(theme.success("\u2713 Local TinyCloud node started") + "\n");
        process.stdout.write(formatField("URL", url) + "\n");
        process.stdout.write(formatField("Node DID", ready.nodeId) + "\n");
      }
    } catch (error) {
      return handleError(error);
    }
  });
  node.command("stop").description("Stop the local TinyCloud node service").action(async () => {
    try {
      const paths = resolveLocalNodePaths();
      const stopped = await stopLocalNodeService({ paths });
      const payload = {
        stopped: !stopped.running,
        running: stopped.running,
        serviceManager: stopped.serviceManager,
        pid: stopped.pid
      };
      if (shouldOutputJson()) {
        outputJson(payload);
      } else {
        process.stdout.write(theme.success("\u2713 Local TinyCloud node stopped") + "\n");
      }
    } catch (error) {
      return handleError(error);
    }
  });
  node.command("restart").description("Restart the local TinyCloud node service").option("--timeout <ms>", "Startup readiness timeout in milliseconds", "15000").action(async (options) => {
    try {
      const paths = resolveLocalNodePaths();
      const prevState = readLocalNodeState(paths.stateFile);
      const port = prevState?.port ?? NODE_SERVICE_DEFAULT_PORT;
      const url = prevState?.url ?? `http://127.0.0.1:${port}`;
      const restarted = await restartLocalNodeService({ paths, port });
      const ready = await waitForNodeReady(url, {
        timeoutMs: parsePositiveInt(options.timeout ?? "15000", "--timeout"),
        ...restarted.serviceManager === "detached-pid" ? { pid: restarted.pid, stderrLog: paths.stderrLog, envFile: paths.envFile } : {}
      });
      const payload = {
        restarted: true,
        url,
        nodeDid: ready.nodeId,
        nodeVersion: ready.version ?? null,
        serviceManager: restarted.serviceManager,
        pid: restarted.pid
      };
      if (shouldOutputJson()) {
        outputJson(payload);
      } else {
        process.stdout.write(theme.success("\u2713 Local TinyCloud node restarted") + "\n");
        process.stdout.write(formatField("URL", url) + "\n");
        process.stdout.write(formatField("Node DID", ready.nodeId) + "\n");
      }
    } catch (error) {
      return handleError(error);
    }
  });
  node.command("logs").description("Show recent local TinyCloud node logs").option("-n, --lines <n>", "Number of trailing log lines to show", "50").action(async (options) => {
    try {
      const lines = parsePositiveInt(options.lines ?? "50", "--lines");
      const paths = resolveLocalNodePaths();
      const result = readLocalNodeLogs(paths, lines);
      if (shouldOutputJson()) {
        outputJson({
          stdoutLog: paths.stdoutLog,
          stderrLog: paths.stderrLog,
          stdout: result.stdout,
          stderr: result.stderr
        });
        return;
      }
      if (result.stdout.length === 0 && result.stderr.length === 0) {
        process.stdout.write(theme.muted("No local node log lines yet.") + "\n");
        return;
      }
      for (const line of result.stdout) process.stdout.write(`${line}
`);
      for (const line of result.stderr) process.stderr.write(`${line}
`);
    } catch (error) {
      return handleError(error);
    }
  });
  const service = node.command("service").description("Manage the OS background service for the local TinyCloud node");
  service.command("install").description("Install and optionally start the local node OS service").option("--node-bin <path>", "Path to tinycloud-node binary").option("--port <port>", `Loopback port (default: ${NODE_SERVICE_DEFAULT_PORT})`).option("--data-dir <path>", "Node data directory").option("--no-start", "Install service definition without starting immediately").action(async (options) => {
    try {
      const paths = resolveLocalNodePaths({ dataDir: options.dataDir });
      const found = findNodeBinary({ explicitPath: options.nodeBin, paths });
      if (!found) {
        throw new CLIError("NODE_BINARY_NOT_FOUND", "No tinycloud-node binary found. Pass --node-bin <path> or run `tinycloud setup --download`.", ExitCode.NOT_FOUND);
      }
      const prevState = readLocalNodeState(paths.stateFile);
      const port = options.port !== void 0 ? validateLocalPort(Number.parseInt(options.port, 10)) : prevState?.port ?? NODE_SERVICE_DEFAULT_PORT;
      ensureLocalNodeDirs(paths);
      ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
      writeNodeConfig(paths.configFile, { port, dataDir: paths.dataDir, stopAt: paths.root });
      const result = await installLocalNodeService({
        paths,
        binaryPath: found.path,
        port,
        start: options.start !== false
      });
      outputJson(result);
    } catch (error) {
      return handleError(error);
    }
  });
  service.command("uninstall").description("Stop and remove the local node OS service definition").action(async () => {
    try {
      const result = await uninstallLocalNodeService();
      outputJson(result);
    } catch (error) {
      return handleError(error);
    }
  });
  service.command("status").description("Show local node service installation and process status").action(async () => {
    try {
      const paths = resolveLocalNodePaths();
      const status = getLocalNodeServiceStatus({ paths });
      const probe = status.url ? await probeNodeHealthAndInfo(status.url) : null;
      outputJson({
        ...status,
        ...probe ? { healthy: probe.healthy, latencyMs: probe.latencyMs } : {}
      });
    } catch (error) {
      return handleError(error);
    }
  });
  service.command("start").description("Start the installed local node service").action(async () => {
    try {
      outputJson(await startLocalNodeService());
    } catch (error) {
      return handleError(error);
    }
  });
  service.command("stop").description("Stop the installed local node service").action(async () => {
    try {
      outputJson(await stopLocalNodeService());
    } catch (error) {
      return handleError(error);
    }
  });
  service.command("restart").description("Restart the installed local node service").action(async () => {
    try {
      outputJson(await restartLocalNodeService());
    } catch (error) {
      return handleError(error);
    }
  });
  const remote = node.command("remote").alias("expose").description("Manage optional private remote reachability (Tailscale Serve or Cloudflare Tunnel) while keeping the node on 127.0.0.1");
  remote.command("enable <provider>").description("Expose the local loopback node remotely over Tailscale Serve or Cloudflare Tunnel").option("--tunnel-name <name>", "Named Cloudflare tunnel name (with cloudflare provider)").option("--hostname <host>", "Hostname mapped inside a named Cloudflare tunnel").option("--port <port>", "Local loopback port override").option("--https-port <port>", "HTTPS port of the node's Tailscale address (with tailscale provider; default 443)").action(async (provider, options) => {
    try {
      const port = options.port !== void 0 ? validateLocalPort(Number.parseInt(options.port, 10)) : void 0;
      const httpsPort = options.httpsPort !== void 0 ? validateLocalPort(Number(options.httpsPort)) : void 0;
      const result = await enableRemoteAccess({
        provider: provider.toLowerCase(),
        port,
        httpsPort,
        tunnelName: options.tunnelName,
        hostname: options.hostname
      });
      outputJson(result);
    } catch (error) {
      return handleError(error);
    }
  });
  remote.command("disable [provider]").description("Disable remote reachability for the local node (turns off only the Tailscale port this node turned on)").action(async (provider) => {
    try {
      outputJson(await disableRemoteAccess({ provider }));
    } catch (error) {
      return handleError(error);
    }
  });
  remote.command("status").description("Check current private remote reachability status").action(async () => {
    try {
      outputJson(await getRemoteAccessStatus());
    } catch (error) {
      return handleError(error);
    }
  });
  node.command("tray").description("Launch or inspect the lightweight local TinyCloud Node system tray / menu bar status").option("--once", "Emit a single status snapshot and exit (no GUI window)").option("--watch", "Continuously emit periodic status updates in the terminal").option("--interval <ms>", "Polling interval in milliseconds for --watch", "5000").option("--install-autostart", "Install login autostart entry for the tray/menu-bar app").option("--uninstall-autostart", "Remove login autostart entry for the tray/menu-bar app").action(async (options) => {
    try {
      const paths = resolveLocalNodePaths();
      if (options.installAutostart && options.uninstallAutostart) {
        throw new CLIError("INVALID_INPUT", "Choose only one of --install-autostart or --uninstall-autostart.", ExitCode.USAGE_ERROR);
      }
      if (options.installAutostart) {
        const cliBin2 = resolveCliBinaryPath({ argv1: process.argv[1] });
        outputJson(installTrayAutostart({ cliBin: cliBin2, paths }));
        return;
      }
      if (options.uninstallAutostart) {
        outputJson(uninstallTrayAutostart({ paths }));
        return;
      }
      if (options.once) {
        const snapshot = await collectTraySnapshot({ paths });
        if (shouldOutputJson()) {
          outputJson(snapshot);
        } else {
          process.stdout.write(`State: ${snapshot.state} (${snapshot.url})
`);
          process.stdout.write(`Storage Used: ${snapshot.storage.formatted}
`);
          process.stdout.write(`Connected: ${snapshot.connected.spacesCount} space(s), ${snapshot.connected.activeDelegatesCount} delegate(s), ${snapshot.connected.localProfiles.length} local profile(s)
`);
        }
        return;
      }
      if (options.watch) {
        const intervalMs = parsePositiveInt(options.interval ?? "5000", "--interval");
        let running = true;
        const stop = () => {
          running = false;
        };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
        while (running) {
          const snapshot = await collectTraySnapshot({ paths });
          process.stdout.write(JSON.stringify(snapshot) + "\n");
          await new Promise((r) => setTimeout(r, intervalMs));
        }
        return;
      }
      const cliBin = resolveCliBinaryPath({ argv1: process.argv[1] });
      const launched = launchTrayApp({ cliBin, paths });
      outputJson(launched);
    } catch (error) {
      return handleError(error);
    }
  });
  const sync = node.command("sync").description("Inspect and trigger symmetric multi-host KV replication");
  sync.command("status").description("Show local host heads and peer replication cursors").option("--space <space>", "Filter status to a single space ID").option("--host <url>", "Node URL override").action(async (options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const paths = resolveLocalNodePaths();
      const host = options.host ?? (typeof globalOpts.host === "string" ? globalOpts.host : void 0);
      const status = await getNodeSyncStatus({
        host,
        space: options.space,
        paths
      });
      if (shouldOutputJson()) {
        outputJson(status);
        return;
      }
      process.stdout.write(`${formatField("Node DID", status.nodeDid)}
`);
      process.stdout.write(`${formatField("Replication", status.enabled ? "enabled" : "disabled")}
`);
      process.stdout.write(`Local Heads (${status.localHeads.length}):
`);
      for (const head of status.localHeads) {
        process.stdout.write(
          `  ${head.space} seq=${head.hostSeq} l=${head.stamp.l} c=${head.stamp.c} hash=${head.headHash.slice(0, 12)}
`
        );
      }
      process.stdout.write(`Peer Cursors (${status.peerCursors.length}):
`);
      for (const cursor of status.peerCursors) {
        process.stdout.write(
          `  ${cursor.space} peer=${cursor.peerDid} url=${cursor.peerUrl} lastSeq=${cursor.lastHostSeq}
`
        );
      }
    } catch (error) {
      return handleError(error);
    }
  });
  sync.command("now").description("Trigger an immediate replication pull pass for a space").requiredOption("--space <space>", "Space ID to replicate immediately").option("--host <url>", "Node URL override").action(async (options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const paths = resolveLocalNodePaths();
      const host = options.host ?? (typeof globalOpts.host === "string" ? globalOpts.host : void 0);
      const report = await triggerNodeSyncNow({
        host,
        space: options.space,
        paths
      });
      if (shouldOutputJson()) {
        outputJson(report);
        return;
      }
      process.stdout.write(`${formatField("Space", report.space)}
`);
      for (const peer of report.peers) {
        const errSuffix = peer.error ? ` error=${peer.error}` : "";
        process.stdout.write(
          `  ${peer.peerDid} (${peer.peerUrl}): fetched=${peer.fetched} applied=${peer.applied} deferred=${peer.deferred} lastSeq=${peer.lastHostSeq}${errSuffix}
`
        );
      }
    } catch (error) {
      return handleError(error);
    }
  });
}
export {
  registerNodeCommand
};
//# sourceMappingURL=node-FCXJRX46.js.map