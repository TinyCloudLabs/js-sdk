import {
  HOLDER_MARGIN_MS,
  LOCK_MAX_AGE_MS,
  acquireInstallLock
} from "./chunk-EO4XBN2Y.js";
import {
  NODE_BINARY_NAME,
  NODE_SERVICE_DEFAULT_PORT,
  disableRemoteAccess,
  enableRemoteAccess,
  ensureLocalNodeDirs,
  ensureNodeSecretEnv,
  fetchNodeBinary,
  findNodeBinary,
  getLocalNodeServiceStatus,
  getRemoteAccessStatus,
  inspectConnectedClients,
  installLocalNodeService,
  isExecutableFile,
  loadNodeRelease,
  measureNodeStorage,
  probeNodeHealthAndInfo,
  readLocalNodeLogs,
  readLocalNodeState,
  resolveLocalNodePaths,
  resolveNodeTarget,
  restartLocalNodeService,
  startLocalNodeService,
  stopLocalNodeService,
  uninstallLocalNodeService,
  validateLocalPort,
  waitForNodeReady,
  writeLocalNodeState,
  writeNodeConfig,
  writePrivateFileAtomic
} from "./chunk-I4WBR73U.js";
import {
  assertAbsoluteCleanPath,
  assertCleanValue,
  assertNoSymlinkPath,
  defaultCommandRunner
} from "./chunk-LUWLI6RU.js";
import {
  ProfileManager
} from "./chunk-FR4VQNIF.js";
import {
  CLIError,
  handleError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  formatField,
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-QMWSDNPC.js";
import "./chunk-W7NC74ZX.js";

// src/lib/node-tray.ts
import { spawn, spawnSync } from "child_process";
import { existsSync, mkdirSync, statSync, unlinkSync } from "fs";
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
    if (existsSync(candidate)) return candidate;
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

// src/lib/node-update.ts
import { createHash, randomUUID } from "crypto";
import { createReadStream, existsSync as existsSync2, realpathSync } from "fs";
import { rename, rm } from "fs/promises";
import { join as join2, resolve as resolve2 } from "path";

// src/lib/node-release-pin.ts
function compareNodeVersions(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

// src/lib/node-update.ts
var NODE_PREVIOUS_BINARY_NAME = `${NODE_BINARY_NAME}.previous`;
var NODE_STAGED_BINARY_PREFIX = `.${NODE_BINARY_NAME}.update-`;
var DEFAULT_READY_TIMEOUT_MS = 3e4;
async function sha256File(path) {
  if (!existsSync2(path)) return null;
  const hash = createHash("sha256");
  let size = 0;
  try {
    for await (const chunk of createReadStream(path)) {
      hash.update(chunk);
      size += chunk.length;
    }
  } catch {
    return null;
  }
  return { sha256: hash.digest("hex"), size };
}
function matchesPin(file, artifact) {
  return file !== null && file.sha256 === artifact.binary.sha256 && file.size === artifact.binary.size;
}
function releaseVersionOf(reported) {
  const match = reported ? /(\d+\.\d+\.\d+)/.exec(reported) : null;
  return match ? match[1] : null;
}
function canonicalPath(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve2(path);
  }
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
function notChanged(code, message, hint) {
  return new CLIError(code, message, ExitCode.NODE_ERROR, hint ? { hint } : void 0);
}
async function runNodeUpdate(options = {}, deps = {}) {
  const serviceDeps = deps.serviceDeps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: serviceDeps.homeDir });
  if (!readLocalNodeState(paths.stateFile)) {
    throw new CLIError(
      "LOCAL_NODE_NOT_CONFIGURED",
      "There is no local node to update on this machine. Run `tinycloud setup` to install one.",
      ExitCode.NOT_FOUND
    );
  }
  const target = deps.target !== void 0 ? deps.target : resolveNodeTarget();
  if (!target) {
    throw new CLIError(
      "UNSUPPORTED_PLATFORM",
      `No prebuilt tinycloud-node release exists for ${process.platform}/${process.arch}. Build it from source and run \`tinycloud node start --node-bin <path>\`.`,
      ExitCode.ERROR
    );
  }
  const lockRequestedAt = Date.now();
  const lock = (deps.acquireLockImpl ?? acquireInstallLock)(paths.binDir);
  if (!lock) {
    throw new CLIError(
      "NODE_UPDATE_IN_PROGRESS",
      "Another `tinycloud node update` is updating this node. Run it again once that one has finished.",
      ExitCode.ERROR
    );
  }
  try {
    const state = readLocalNodeState(paths.stateFile);
    if (!state) {
      throw new CLIError(
        "LOCAL_NODE_NOT_CONFIGURED",
        "There is no local node to update on this machine. Run `tinycloud setup` to install one.",
        ExitCode.NOT_FOUND
      );
    }
    const held = { lock, lockedUntil: lockRequestedAt + LOCK_MAX_AGE_MS - HOLDER_MARGIN_MS };
    return await updateNode(state, paths, target, options, deps, held);
  } finally {
    lock.release();
  }
}
async function updateNode(state, paths, target, options, deps, held) {
  const serviceDeps = deps.serviceDeps ?? {};
  const release = deps.release ?? loadNodeRelease();
  const pinned = release.recommended;
  const artifact = release.targets[target];
  const installed = paths.installedBinary;
  const previous = join2(paths.binDir, NODE_PREVIOUS_BINARY_NAME);
  const probe = deps.probeImpl ?? ((url) => probeNodeHealthAndInfo(url));
  const waitReady = deps.waitReadyImpl ?? waitForNodeReady;
  const readyTimeoutMs = options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
  const runsInstalled = canonicalPath(state.binaryPath) === canonicalPath(installed);
  const runsPinned = matchesPin(await sha256File(state.binaryPath), artifact);
  const expectedDid = state.nodeDid;
  if (!expectedDid) {
    throw notChanged(
      "NODE_UPDATE_IDENTITY_UNKNOWN",
      "This machine has no node ID on record for the local node, so the update cannot check that the same node comes back. The node was not changed.",
      "Run `tinycloud node start` to record it, then `tinycloud node update` again."
    );
  }
  const before = await probe(state.url);
  if (before.healthy && before.nodeId !== expectedDid) {
    throw notChanged(
      "NODE_UPDATE_IDENTITY_CHANGED",
      before.nodeId ? `The node at ${state.url} reports node ID ${before.nodeId}, not this machine's node ${expectedDid}. The node was not changed.` : `The node at ${state.url} reports no node ID, so it cannot be checked against this machine's node ${expectedDid}. The node was not changed.`,
      "Run `tinycloud node status` to see which node answers there."
    );
  }
  const liveVersion = before.healthy ? releaseVersionOf(before.version) : null;
  if (before.healthy && !liveVersion) {
    throw notChanged(
      "NODE_UPDATE_VERSION_UNKNOWN",
      `The node at ${state.url} reports ${before.version ? `version "${before.version}", which names no release` : "no release version"}, so the update cannot check which release it runs. The node was not changed.`,
      "Run `tinycloud node status` to see which node answers there."
    );
  }
  const previousVersion = liveVersion ?? releaseVersionOf(state.nodeVersion);
  if (!previousVersion && !runsPinned) {
    throw notChanged(
      "NODE_UPDATE_VERSION_UNKNOWN",
      "This machine has no release on record for the local node, so the update cannot check which release it runs. The node was not changed.",
      "Run `tinycloud node start` to record it, then `tinycloud node update` again."
    );
  }
  if (previousVersion && compareNodeVersions(previousVersion, pinned) > 0) {
    throw new CLIError(
      "NODE_NEWER_THAN_PIN",
      `The local node runs tinycloud-node ${previousVersion}, newer than ${pinned}, the release this CLI installs. The node was not changed.`,
      ExitCode.USAGE_ERROR,
      { hint: "Run `tinycloud upgrade` for a CLI that installs this release or a newer one." }
    );
  }
  const waitHealthy = async (started, wantVersion, timeoutMs) => {
    const ready = await waitReady(state.url, {
      timeoutMs,
      ...started.serviceManager === "detached-pid" ? { pid: started.pid, isPidAlive: serviceDeps.isPidAlive, stderrLog: paths.stderrLog, envFile: paths.envFile } : {}
    });
    if (ready.nodeId !== expectedDid) {
      throw new CLIError(
        "NODE_UPDATE_IDENTITY_CHANGED",
        `The node came back with node ID ${ready.nodeId} instead of ${expectedDid}.`,
        ExitCode.NODE_ERROR
      );
    }
    if (wantVersion && releaseVersionOf(ready.version) !== wantVersion) {
      throw new CLIError(
        "NODE_UPDATE_VERSION_MISMATCH",
        `The node reports ${ready.version ? `version ${ready.version}` : "no release version"} instead of ${wantVersion}.`,
        ExitCode.NODE_ERROR
      );
    }
    return ready;
  };
  const recordRunning = (binaryPath, ready) => {
    const latest = readLocalNodeState(paths.stateFile) ?? state;
    writeLocalNodeState(paths.stateFile, {
      ...latest,
      binaryPath,
      nodeDid: ready.nodeId,
      ...ready.version ? { nodeVersion: ready.version } : {},
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  };
  if (runsPinned) {
    if (before.healthy && liveVersion === pinned) {
      return {
        action: "up-to-date",
        updated: false,
        upToDate: true,
        version: pinned,
        previousVersion,
        binaryPath: state.binaryPath,
        previousBinaryPath: null,
        url: state.url,
        nodeDid: expectedDid,
        serviceManager: getLocalNodeServiceStatus({ paths, deps: serviceDeps }).serviceManager
      };
    }
    const restart = before.healthy;
    try {
      if (restart) await stopLocalNodeService({ paths, deps: serviceDeps });
      const started = await startLocalNodeService({ paths, binaryPath: state.binaryPath, port: state.port, deps: serviceDeps });
      const ready = await waitHealthy(started, pinned, readyTimeoutMs);
      recordRunning(state.binaryPath, ready);
      return {
        action: restart ? "restarted" : "started",
        updated: restart,
        upToDate: true,
        version: pinned,
        previousVersion,
        binaryPath: state.binaryPath,
        previousBinaryPath: null,
        url: state.url,
        nodeDid: ready.nodeId,
        serviceManager: started.serviceManager
      };
    } catch (failure) {
      throw new CLIError(
        "NODE_UPDATE_START_FAILED",
        `tinycloud-node ${pinned} is installed, but ${restart ? "restarting" : "starting"} the node on it failed (${errorMessage(failure)}).`,
        ExitCode.NODE_ERROR,
        { hint: "Run `tinycloud node logs` to see why the node did not start." }
      );
    }
  }
  const staged = join2(paths.binDir, `${NODE_STAGED_BINARY_PREFIX}${randomUUID()}`);
  const fetchImpl = deps.fetchNodeImpl ?? fetchNodeBinary;
  try {
    await fetchImpl({ artifact, destination: staged });
    if (!matchesPin(await sha256File(staged), artifact)) {
      throw new CLIError(
        "NODE_ARTIFACT_INTEGRITY",
        `The downloaded node executable does not match the pin for tinycloud-node ${pinned}; the node was not changed.`,
        ExitCode.ERROR
      );
    }
    if (!held.lock.valid()) {
      throw notChanged(
        "NODE_UPDATE_LOCK_EXPIRED",
        "This update ran longer than one update may hold this node, so it stopped before changing anything. The node was not changed.",
        "Run `tinycloud node update` again."
      );
    }
    await stopLocalNodeService({ paths, deps: serviceDeps });
    const lockLeftMs = () => held.lockedUntil - Date.now();
    const hadInstalled = existsSync2(installed);
    let backedUp = false;
    let swapped = false;
    const keepsService = (onInstalled) => onInstalled || state.serviceManager === "detached-pid";
    const bringUp = async (binaryPath, onInstalled) => keepsService(onInstalled) ? startLocalNodeService({ paths, binaryPath, port: state.port, deps: serviceDeps }) : installLocalNodeService({ paths, binaryPath, port: state.port, start: true, deps: serviceDeps });
    try {
      if (hadInstalled) {
        await rename(installed, previous);
        backedUp = true;
      }
      await rename(staged, installed);
      swapped = true;
      const started = await bringUp(installed, runsInstalled);
      const ready = await waitHealthy(started, pinned, Math.max(0, Math.min(readyTimeoutMs, lockLeftMs())));
      recordRunning(installed, ready);
      if (!runsInstalled && backedUp) await rm(previous, { force: true }).catch(() => void 0);
      return {
        action: "updated",
        updated: true,
        upToDate: true,
        version: pinned,
        previousVersion,
        binaryPath: installed,
        previousBinaryPath: runsInstalled ? backedUp ? previous : null : state.binaryPath,
        url: state.url,
        nodeDid: ready.nodeId,
        serviceManager: started.serviceManager
      };
    } catch (failure) {
      const reason = errorMessage(failure);
      try {
        await stopLocalNodeService({ paths, deps: serviceDeps });
        if (backedUp) {
          await rename(previous, installed);
        } else if (swapped) {
          await rm(installed, { force: true });
        }
        const restarted = await bringUp(state.binaryPath, runsInstalled);
        const back = await waitHealthy(restarted, null, Math.max(Math.min(readyTimeoutMs, lockLeftMs()), DEFAULT_READY_TIMEOUT_MS));
        const { nodeVersion: _swappedVersion, ...latest } = readLocalNodeState(paths.stateFile) ?? state;
        writeLocalNodeState(paths.stateFile, {
          ...latest,
          binaryPath: state.binaryPath,
          nodeDid: expectedDid,
          ...back.version ? { nodeVersion: back.version } : {},
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        });
      } catch (rollbackFailure) {
        throw new CLIError(
          "NODE_UPDATE_ROLLBACK_FAILED",
          `Updating the node to ${pinned} failed (${reason}), and starting the previous release again also failed (${errorMessage(rollbackFailure)}).`,
          ExitCode.NODE_ERROR,
          {
            hint: `The previous executable is ${runsInstalled && backedUp && existsSync2(previous) ? previous : state.binaryPath}. Run \`tinycloud node start --node-bin <that path>\`, then \`tinycloud node logs\` to see why the node stopped.`
          }
        );
      }
      throw new CLIError(
        "NODE_UPDATE_ROLLED_BACK",
        `Updating the node to ${pinned} failed (${reason}). The node is running its previous release again.`,
        ExitCode.NODE_ERROR,
        { hint: "Run `tinycloud node logs` to see why the new release did not start." }
      );
    }
  } finally {
    await rm(staged, { force: true });
  }
}

// src/commands/node.ts
function parsePositiveInt(raw, label) {
  const n = /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
  if (!Number.isSafeInteger(n) || n <= 0) {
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
        const { nodeVersion: _previousRelease, ...kept } = prevState;
        writeLocalNodeState(paths.stateFile, {
          ...binChanged ? kept : prevState,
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
        const { nodeVersion: _recordedRelease, ...kept } = latest;
        writeLocalNodeState(paths.stateFile, {
          ...kept,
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
  node.command("update").description("Update the local node to the release this CLI pins; puts the previous release back if the new one does not come up healthy").option("--timeout <ms>", "Readiness timeout for the updated node in milliseconds", "30000").action(async (options) => {
    try {
      const readyTimeoutMs = parsePositiveInt(options.timeout ?? "30000", "--timeout");
      const result = await runNodeUpdate({ readyTimeoutMs });
      if (shouldOutputJson()) {
        outputJson(result);
      } else if (result.action === "up-to-date") {
        process.stdout.write(theme.success(`\u2713 The local node already runs tinycloud-node ${result.version}`) + "\n");
      } else {
        const done = {
          started: `\u2713 Local TinyCloud node started on tinycloud-node ${result.version}`,
          restarted: `\u2713 Local TinyCloud node restarted on tinycloud-node ${result.version}`,
          updated: `\u2713 Local TinyCloud node updated to ${result.version}`
        }[result.action];
        process.stdout.write(theme.success(done) + "\n");
        process.stdout.write(formatField("URL", result.url) + "\n");
        process.stdout.write(formatField("Node DID", result.nodeDid) + "\n");
        if (result.previousBinaryPath) process.stdout.write(formatField("Previous release", result.previousBinaryPath) + "\n");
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
}
export {
  parsePositiveInt,
  registerNodeCommand
};
//# sourceMappingURL=node-6GU4EC62.js.map