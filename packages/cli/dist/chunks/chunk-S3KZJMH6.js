import {
  assertAbsoluteCleanPath,
  assertCleanValue,
  assertNoSymlinkPath,
  checkLinuxLinger,
  defaultCommandRunner,
  ensurePrivateLogFile,
  linuxLingerNotice,
  resolveServicePlatform
} from "./chunk-LUWLI6RU.js";
import {
  tryOpenBrowser,
  warnBrowserNotOpened
} from "./chunk-HZQOPFYJ.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  shouldOutputJson
} from "./chunk-QMWSDNPC.js";

// src/lib/node-release.ts
import { join } from "path";
import { tinycloudHomePath } from "@tinycloud/operations/state";

// src/lib/node-release.json
var node_release_default = {
  schemaVersion: 1,
  recommended: "1.26.32",
  targets: {
    "aarch64-apple-darwin": {
      url: "https://github.com/TinyCloudLabs/tinycloud-node/releases/download/v1.26.32/tinycloud-node-aarch64-apple-darwin.tar.xz",
      sha256: "4b35b4acedd0e0b230901116d8441234f0988ec536af4f5a084235a1067dc095",
      size: 12722532,
      binary: {
        sha256: "0d0705a470f5e6500975e781d6bea0e357d54de5fb21734a283c20850f1c4b0e",
        size: 4583e4
      }
    },
    "x86_64-apple-darwin": {
      url: "https://github.com/TinyCloudLabs/tinycloud-node/releases/download/v1.26.32/tinycloud-node-x86_64-apple-darwin.tar.xz",
      sha256: "2d6605b868e5b6200fbec9045b42d122ed2cb92a70ec445010bd97a0c77353bb",
      size: 14894736,
      binary: {
        sha256: "f5f009290598764903531ed2e40a5fb74f382b6ca95536d43a4526912f17d74a",
        size: 50736708
      }
    },
    "aarch64-unknown-linux-gnu": {
      url: "https://github.com/TinyCloudLabs/tinycloud-node/releases/download/v1.26.32/tinycloud-node-aarch64-unknown-linux-gnu.tar.xz",
      sha256: "9ae4d3349c4bfa80b7fc3e6c1e21abed31eaee26e974771f9b13adb8d121a9ec",
      size: 15355480,
      binary: {
        sha256: "20ca3f486bcf6f350b5f18f422d3ff0ad6f52731e8b5e55e96679569f7a32b39",
        size: 52872464
      }
    },
    "x86_64-unknown-linux-gnu": {
      url: "https://github.com/TinyCloudLabs/tinycloud-node/releases/download/v1.26.32/tinycloud-node-x86_64-unknown-linux-gnu.tar.xz",
      sha256: "f148c4b34e2d884d2145ca00d0a6bb128b71ecd04a020db5a0f03b708d6fa44b",
      size: 15159916,
      binary: {
        sha256: "7886373b44156ead29054b0628bcf5f1eb1497263adc4930289bec3941d3cdac",
        size: 54220312
      }
    }
  }
};

// src/lib/node-release.ts
var NODE_RELEASE_REPO = "TinyCloudLabs/tinycloud-node";
var NODE_TARGETS = [
  "aarch64-apple-darwin",
  "x86_64-apple-darwin",
  "aarch64-unknown-linux-gnu",
  "x86_64-unknown-linux-gnu"
];
var NODE_ARTIFACT_MAX_BYTES = 64 * 1024 * 1024;
var NODE_BINARY_MAX_BYTES = 256 * 1024 * 1024;
var NODE_SERVICE_DEFAULT_HOST = "127.0.0.1";
var NODE_SERVICE_DEFAULT_PORT = 8081;
var NODE_SERVICE_LOCAL_URL = `http://${NODE_SERVICE_DEFAULT_HOST}:${NODE_SERVICE_DEFAULT_PORT}`;
var VERSION_RE = /^\d+\.\d+\.\d+$/;
var SHA256_RE = /^[0-9a-f]{64}$/;
function nodeReleaseError(message) {
  return new CLIError("NODE_RELEASE_INVALID", message, ExitCode.ERROR);
}
function nodeArchiveUrl(version, target) {
  return `https://github.com/${NODE_RELEASE_REPO}/releases/download/v${version}/tinycloud-node-${target}.tar.xz`;
}
function nodeArchiveRoot(target) {
  return `tinycloud-node-${target}`;
}
var NODE_BINARY_NAME = "tinycloud-node";
var LEGACY_NODE_BINARY_NAME = "tinycloud";
function nodeArchiveMemberCandidates(target) {
  return [`${nodeArchiveRoot(target)}/${NODE_BINARY_NAME}`, `${nodeArchiveRoot(target)}/${LEGACY_NODE_BINARY_NAME}`];
}
function parseNodeRelease(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw nodeReleaseError("node-release.json must be an object");
  }
  const doc = raw;
  if (doc.schemaVersion !== 1) throw nodeReleaseError("node-release.json schemaVersion must be 1");
  const { recommended, targets: rawTargets } = doc;
  if (typeof recommended !== "string" || !VERSION_RE.test(recommended)) {
    throw nodeReleaseError("node-release.json recommended must be a plain x.y.z version");
  }
  if (typeof rawTargets !== "object" || rawTargets === null || Array.isArray(rawTargets)) {
    throw nodeReleaseError("node-release.json targets must be an object");
  }
  const unknown = Object.keys(rawTargets).filter((key) => !NODE_TARGETS.includes(key));
  if (unknown.length > 0) throw nodeReleaseError(`node-release.json has unsupported targets: ${unknown.join(", ")}`);
  const targets = {};
  for (const target of NODE_TARGETS) {
    const entry = rawTargets[target];
    if (typeof entry !== "object" || entry === null) throw nodeReleaseError(`node-release.json is missing target ${target}`);
    const { url, sha256, size, binary } = entry;
    if (url !== nodeArchiveUrl(recommended, target)) {
      throw nodeReleaseError(`node-release.json ${target} url must be ${nodeArchiveUrl(recommended, target)}`);
    }
    if (typeof sha256 !== "string" || !SHA256_RE.test(sha256)) {
      throw nodeReleaseError(`node-release.json ${target} sha256 must be 64 lowercase hex characters`);
    }
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > NODE_ARTIFACT_MAX_BYTES) {
      throw nodeReleaseError(`node-release.json ${target} size must be an integer between 1 and ${NODE_ARTIFACT_MAX_BYTES}`);
    }
    if (typeof binary !== "object" || binary === null) throw nodeReleaseError(`node-release.json ${target} has no binary pin`);
    if (typeof binary.sha256 !== "string" || !SHA256_RE.test(binary.sha256)) {
      throw nodeReleaseError(`node-release.json ${target} binary sha256 must be 64 lowercase hex characters`);
    }
    if (typeof binary.size !== "number" || !Number.isSafeInteger(binary.size) || binary.size < 1 || binary.size > NODE_BINARY_MAX_BYTES) {
      throw nodeReleaseError(`node-release.json ${target} binary size must be an integer between 1 and ${NODE_BINARY_MAX_BYTES}`);
    }
    targets[target] = { target, url, sha256, size, binary: { sha256: binary.sha256, size: binary.size } };
  }
  return { recommended, targets };
}
var cached;
function loadNodeRelease() {
  cached ??= parseNodeRelease(node_release_default);
  return cached;
}
function resolveNodeTarget(platform = process.platform, arch = process.arch) {
  if (platform === "darwin") {
    if (arch === "arm64") return "aarch64-apple-darwin";
    if (arch === "x64") return "x86_64-apple-darwin";
  }
  if (platform === "linux") {
    if (arch === "arm64") return "aarch64-unknown-linux-gnu";
    if (arch === "x64") return "x86_64-unknown-linux-gnu";
  }
  return null;
}

// src/lib/local-node.ts
import { spawnSync } from "child_process";
import { randomBytes, randomUUID } from "crypto";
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
  writeSync
} from "fs";
import { homedir } from "os";
import { basename, dirname, join as join2, resolve, sep } from "path";
import { profilesPath, tinycloudHomePath as tinycloudHomePath2 } from "@tinycloud/operations/state";
var NODE_SECRET_TYPE_LINE = "TINYCLOUD_KEYS__TYPE=Static";
var NODE_SECRET_LINE_RE = /^TINYCLOUD_KEYS__SECRET=([A-Za-z0-9_-]{43,})$/;
function resolveLocalNodePaths(options = {}) {
  const defaultTinycloudDir = resolve(tinycloudHomePath2());
  const tinycloudDir = options.tinycloudDir ? resolve(options.tinycloudDir) : options.homeDir ? join2(resolve(options.homeDir), ".tinycloud") : defaultTinycloudDir;
  const osHome = options.homeDir ? resolve(options.homeDir) : dirname(tinycloudDir);
  const root = join2(tinycloudDir, "node");
  const binDir = join2(root, "bin");
  const logsDir = join2(root, "logs");
  const remoteDir = join2(root, "remote");
  const runtimeDir = join2(root, "runtime");
  const dataDir = options.dataDir ? resolve(options.dataDir) : join2(root, "data");
  return {
    osHome,
    tinycloudDir,
    profilesDir: options.tinycloudDir || options.homeDir ? join2(tinycloudDir, "profiles") : resolve(profilesPath()),
    root,
    binDir,
    installedBinary: join2(binDir, NODE_BINARY_NAME),
    launchWrapper: join2(binDir, "start-local-node.sh"),
    configFile: join2(root, "tinycloud.toml"),
    envFile: join2(root, "node.env"),
    stateFile: join2(root, "state.json"),
    logsDir,
    stdoutLog: join2(logsDir, "tinycloud-node.log"),
    stderrLog: join2(logsDir, "tinycloud-node.err.log"),
    remoteLog: join2(logsDir, "remote-cloudflared.log"),
    remoteDir,
    cloudflaredConfig: join2(remoteDir, "cloudflared.yml"),
    runtimeDir,
    pidFile: join2(runtimeDir, "daemon.pid"),
    remotePidFile: join2(runtimeDir, "remote.pid"),
    dataDir
  };
}
function ensurePrivateDir(dirPath, stopAt) {
  const abs = assertAbsoluteCleanPath(dirPath, "directory path");
  assertNoSymlinkPath(abs, stopAt);
  mkdirSync(abs, { recursive: true, mode: 448 });
  const info = lstatSync(abs);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new CLIError("INVALID_INPUT", `Expected directory at ${abs}`, ExitCode.USAGE_ERROR);
  }
  if (process.platform !== "win32") {
    chmodSync(abs, 448);
  }
}
function ensureLocalNodeDirs(paths) {
  ensurePrivateDir(paths.tinycloudDir, paths.osHome);
  ensurePrivateDir(paths.root, paths.tinycloudDir);
  for (const dir of [paths.binDir, paths.logsDir, paths.remoteDir, paths.runtimeDir]) {
    ensurePrivateDir(dir, paths.root);
  }
  const dataStop = paths.dataDir.startsWith(`${paths.root}${sep}`) ? paths.root : dirname(paths.dataDir);
  ensurePrivateDir(paths.dataDir, dataStop);
}
function isExecutableFile(candidate) {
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
function findNodeBinary(options = {}) {
  const env = options.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: options.homeDir });
  const userHome = options.homeDir ?? env.HOME ?? homedir();
  if (options.explicitPath !== void 0 && options.explicitPath.trim() !== "") {
    const candidate = resolve(assertCleanValue(options.explicitPath.trim(), "--node-bin"));
    if (!isExecutableFile(candidate)) {
      throw new CLIError(
        "NODE_BINARY_NOT_FOUND",
        `Specified tinycloud-node binary is missing or not executable: ${candidate}`,
        ExitCode.NOT_FOUND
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
        ExitCode.NOT_FOUND
      );
    }
    return { path: candidate, source: "env" };
  }
  if (isExecutableFile(paths.installedBinary)) {
    return { path: paths.installedBinary, source: "installed" };
  }
  const pathDirs = (env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(":").filter(Boolean);
  for (const dir of pathDirs) {
    const candidate = join2(dir, NODE_BINARY_NAME);
    if (isExecutableFile(candidate)) {
      return { path: resolve(candidate), source: "path" };
    }
  }
  const fixed = options.fixedCandidates ?? [
    join2(userHome, ".cargo", "bin", NODE_BINARY_NAME),
    join2(userHome, ".local", "bin", NODE_BINARY_NAME),
    "/opt/homebrew/bin/tinycloud-node",
    "/usr/local/bin/tinycloud-node",
    "/usr/bin/tinycloud-node"
  ];
  for (const candidate of fixed) {
    if (isExecutableFile(candidate)) {
      return { path: resolve(candidate), source: "fixed" };
    }
  }
  return null;
}
function writePrivateFileAtomic(filePath, content, mode = 384) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true, mode: 448 });
  const tempPath = join2(dir, `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  const fd = openSync(tempPath, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0), mode);
  try {
    writeSync(fd, content, void 0, "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  try {
    if (process.platform !== "win32") chmodSync(tempPath, mode);
    renameSync(tempPath, filePath);
  } catch (err) {
    try {
      unlinkSync(tempPath);
    } catch {
    }
    throw err;
  }
}
function parseValidatedNodeEnv(envPath) {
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
  let secret;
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
    throw new CLIError("NODE_ENV_INVALID", `Unexpected directive in ${abs}`, ExitCode.ERROR);
  }
  if (!sawType || !secret) {
    throw new CLIError("NODE_ENV_INVALID", `Missing static key secret in ${abs}`, ExitCode.ERROR);
  }
  return { type: "Static", secret };
}
function ensureNodeSecretEnv(envPath, options = {}) {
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
    if (process.platform !== "win32") chmodSync(abs, 384);
    parseValidatedNodeEnv(abs);
    return { created: false, rotated: false, envPath: abs };
  }
  const secret = randomBytes(48).toString("base64url");
  const body = `${NODE_SECRET_TYPE_LINE}
TINYCLOUD_KEYS__SECRET=${secret}
`;
  if (!alreadyExists) {
    const flags = fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY | (fsConstants.O_NOFOLLOW ?? 0);
    const fd = openSync(abs, flags, 384);
    try {
      writeSync(fd, body, void 0, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (process.platform !== "win32") chmodSync(abs, 384);
    return { created: true, rotated: false, envPath: abs };
  }
  writePrivateFileAtomic(abs, body, 384);
  return { created: false, rotated: true, envPath: abs };
}
function readNodeSecretEnvForSpawn(envPath) {
  const parsed = parseValidatedNodeEnv(envPath);
  return {
    TINYCLOUD_KEYS__TYPE: parsed.type,
    TINYCLOUD_KEYS__SECRET: parsed.secret
  };
}
function redactSecret(text, envFileOrSecret) {
  let out = text.replace(/(TINYCLOUD_KEYS__SECRET\s*=\s*)([^\s'"]+)/g, "$1[REDACTED]");
  if (!envFileOrSecret) return out;
  let secret = envFileOrSecret;
  if (envFileOrSecret.includes("/") || envFileOrSecret.includes("\\")) {
    try {
      secret = parseValidatedNodeEnv(envFileOrSecret).secret;
    } catch {
      return out;
    }
  }
  if (secret && secret.length >= 16) {
    out = out.split(secret).join("[REDACTED]");
  }
  return out;
}
function validateLocalPort(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new CLIError("INVALID_PORT", `Port must be an integer between 1 and 65535 (got ${port})`, ExitCode.USAGE_ERROR);
  }
  return port;
}
function escapeTomlBasicString(value) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
function renderNodeConfigToml(options) {
  const host = options.host ?? NODE_SERVICE_DEFAULT_HOST;
  if (host !== "127.0.0.1") {
    throw new CLIError(
      "INVALID_INPUT",
      `Local node bind address must stay strictly 127.0.0.1 (got ${host}). Use \`tinycloud node remote\` for private remote access.`,
      ExitCode.USAGE_ERROR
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
    ""
  ].join("\n");
}
function writeNodeConfig(configPath, options) {
  const abs = assertAbsoluteCleanPath(configPath, "tinycloud.toml");
  const parent = dirname(abs);
  ensurePrivateDir(parent, options.stopAt ?? dirname(parent));
  assertNoSymlinkPath(abs, parent);
  const content = renderNodeConfigToml(options);
  writePrivateFileAtomic(abs, content, 384);
}
function readLocalNodeState(stateFile) {
  try {
    const info = lstatSync(stateFile);
    if (info.isSymbolicLink() || !info.isFile()) return null;
    const raw = readFileSync(stateFile, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === 1 && typeof parsed.port === "number" && typeof parsed.url === "string") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
function writeLocalNodeState(stateFile, state) {
  const abs = assertAbsoluteCleanPath(stateFile, "state.json");
  const parent = dirname(abs);
  assertNoSymlinkPath(abs, parent);
  writePrivateFileAtomic(abs, JSON.stringify(state, null, 2) + "\n", 384);
}
async function probeNodeHealthAndInfo(url, fetchImpl = fetch) {
  const start = Date.now();
  try {
    const [healthRes, infoRes] = await Promise.all([
      fetchImpl(`${url}/healthz`, { signal: AbortSignal.timeout(2500) }),
      fetchImpl(`${url}/info`, { signal: AbortSignal.timeout(2500) })
    ]);
    const latencyMs = Date.now() - start;
    if (!healthRes.ok) {
      return { healthy: false, latencyMs, error: `/healthz returned HTTP ${healthRes.status}` };
    }
    if (!infoRes.ok) {
      return { healthy: true, latencyMs };
    }
    const info = await infoRes.json();
    return {
      healthy: true,
      latencyMs,
      ...typeof info.nodeId === "string" ? { nodeId: info.nodeId } : {},
      ...typeof info.version === "string" ? { version: info.version } : {},
      ...typeof info.protocol === "string" ? { protocol: info.protocol } : {},
      ...Array.isArray(info.features) ? { features: info.features.filter((x) => typeof x === "string") } : {}
    };
  } catch (error) {
    return {
      healthy: false,
      latencyMs: Date.now() - start,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}
function sleepMs(ms) {
  return new Promise((resolve4) => setTimeout(resolve4, ms));
}
function isProcessRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    const code = error?.code;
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
    }
  }
  return true;
}
function readTrailingRedactedStderr(stderrLog, envFile) {
  if (!stderrLog) return "";
  try {
    const raw = readFileSync(stderrLog, "utf8");
    const lines = redactSecret(raw, envFile).split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length > 0);
    return lines.slice(-15).join("\n");
  } catch {
    return "";
  }
}
async function waitForNodeReady(url, options = {}) {
  const timeoutMs = options.timeoutMs ?? 15e3;
  const intervalMs = options.intervalMs ?? 200;
  const deadline = Date.now() + timeoutMs;
  const checkAlive = options.isPidAlive ?? isProcessRunning;
  let lastError;
  while (Date.now() < deadline) {
    if (typeof options.pid === "number" && options.pid > 0 && !checkAlive(options.pid)) {
      const stderrTail = readTrailingRedactedStderr(options.stderrLog, options.envFile);
      throw new CLIError(
        "NODE_START_FAILED",
        `Local tinycloud-node (pid ${options.pid}) exited before becoming ready.${stderrTail ? `
${stderrTail}` : ""}`,
        ExitCode.NODE_ERROR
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
    `Local tinycloud-node at ${url} did not become ready within ${Math.round(timeoutMs / 1e3)}s${lastError ? ` (${lastError})` : ""}`,
    ExitCode.NODE_ERROR
  );
}
function formatStorageBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
function measureNodeStorage(dataDir) {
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
      formatted: formatStorageBytes(0)
    };
  }
  const walk = (dir, topBucket) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = join2(dir, entry.name);
      let info;
      try {
        info = lstatSync(fullPath);
      } catch {
        continue;
      }
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) {
        const nextBucket = topBucket ?? (entry.name === "blocks" ? "blocks" : entry.name === "sql" ? "sql" : entry.name === "duckdb" ? "duckdb" : void 0);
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
    formatted: formatStorageBytes(totalBytes)
  };
}
function listProfilesPointingToLocal(profilesDir, localUrls) {
  const results = [];
  const normalizedTargets = localUrls.map((u) => u.replace(/\/+$/, "").toLowerCase());
  try {
    const entries = readdirSync(profilesDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const profileJsonPath = join2(profilesDir, entry.name, "profile.json");
      try {
        const info = lstatSync(profileJsonPath);
        if (info.isSymbolicLink() || !info.isFile()) continue;
        const parsed = JSON.parse(readFileSync(profileJsonPath, "utf8"));
        const hostVal = typeof parsed.host === "string" ? parsed.host.replace(/\/+$/, "").toLowerCase() : "";
        const localVal = typeof parsed.localNodeUrl === "string" ? parsed.localNodeUrl.replace(/\/+$/, "").toLowerCase() : "";
        if (normalizedTargets.includes(hostVal) || normalizedTargets.includes(localVal)) {
          results.push(entry.name);
        }
      } catch {
      }
    }
  } catch {
  }
  return results.sort();
}
function querySqliteViaCli(dbPath, sql) {
  try {
    const res = spawnSync("sqlite3", ["-readonly", "-json", "-cmd", ".timeout 1000", dbPath, sql], {
      encoding: "utf8",
      timeout: 2e3
    });
    if (res.error?.code === "ENOENT") {
      return { available: false, rows: null };
    }
    if (res.status !== 0 || !res.stdout) return { available: true, rows: null };
    const trimmed = res.stdout.trim();
    if (!trimmed) return { available: true, rows: [] };
    const parsed = JSON.parse(trimmed);
    return { available: true, rows: Array.isArray(parsed) ? parsed : [] };
  } catch {
    return { available: true, rows: null };
  }
}
var MACOS_NODE_CONTENT_DIR = "Storage.noindex";
function nodeContentDir(dataDir, platform = process.platform) {
  return platform === "darwin" ? join2(dataDir, MACOS_NODE_CONTENT_DIR) : dataDir;
}
async function inspectConnectedClients(dataDir, options = {}) {
  const port = options.port ?? NODE_SERVICE_DEFAULT_PORT;
  const profilesDir = options.profilesDir ?? resolve(profilesPath());
  const localProfiles = listProfilesPointingToLocal(profilesDir, [
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`
  ]);
  const dbPath = join2(nodeContentDir(dataDir, options.platform), "caps.db");
  if (!existsSync(dbPath)) {
    return {
      spacesCount: 0,
      activeDelegatesCount: 0,
      delegates: [],
      hooksCount: 0,
      localProfiles,
      source: "profiles-only"
    };
  }
  let spacesCount = 0;
  let delegates = [];
  let hooksCount = 0;
  let sqliteReadOk = false;
  const runtime = globalThis;
  const loadModule = (specifier) => import(specifier);
  const nodeVersion = runtime.process?.versions?.node ?? "0.0.0";
  const [major = 0, minor = 0] = nodeVersion.split(".").map(Number);
  const tryBuiltinQueries = async (driver) => {
    let anyRead = false;
    const queryAll = async (sql) => {
      if (driver === "bun") {
        const mod2 = await loadModule(["bun", "sqlite"].join(":"));
        const Database = mod2.Database;
        const db2 = new Database(dbPath, { readonly: true, create: false });
        try {
          try {
            db2.run?.("PRAGMA busy_timeout = 1000");
          } catch {
          }
          return db2.prepare(sql).all();
        } finally {
          db2.close();
        }
      }
      const mod = await loadModule(["node", "sqlite"].join(":"));
      const DatabaseSync = mod.DatabaseSync;
      const db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        try {
          db.exec?.("PRAGMA busy_timeout = 1000");
        } catch {
        }
        return db.prepare(sql).all();
      } finally {
        db.close();
      }
    };
    try {
      const rows = await queryAll("SELECT COUNT(*) AS count FROM space");
      spacesCount = Number(rows[0]?.count ?? 0);
      anyRead = true;
    } catch {
    }
    try {
      const rows = await queryAll(
        "SELECT DISTINCT d.delegatee AS delegatee FROM delegation d LEFT JOIN revocation r ON r.revoked = d.id WHERE r.id IS NULL AND (d.expiry IS NULL OR datetime(d.expiry) > datetime('now'))"
      );
      delegates = rows.map((row) => row.delegatee).filter((val) => typeof val === "string" && val.length > 0);
      anyRead = true;
    } catch {
    }
    try {
      const rows = await queryAll("SELECT COUNT(*) AS count FROM hook_subscription WHERE active = 1");
      hooksCount = Number(rows[0]?.count ?? 0);
      anyRead = true;
    } catch {
    }
    return anyRead;
  };
  const tryCliQueries = () => {
    let anyRead = false;
    const spacesRes = querySqliteViaCli(dbPath, "SELECT COUNT(*) AS count FROM space;");
    if (!spacesRes.available) return { available: false, ok: false };
    if (spacesRes.rows !== null) {
      anyRead = true;
      spacesCount = Number(spacesRes.rows[0]?.count ?? 0);
    }
    const delRes = querySqliteViaCli(
      dbPath,
      "SELECT DISTINCT d.delegatee AS delegatee FROM delegation d LEFT JOIN revocation r ON r.revoked = d.id WHERE r.id IS NULL AND (d.expiry IS NULL OR datetime(d.expiry) > datetime('now'));"
    );
    if (delRes.rows !== null) {
      anyRead = true;
      delegates = delRes.rows.map((row) => row.delegatee).filter((val) => typeof val === "string" && val.length > 0);
    }
    const hookRes = querySqliteViaCli(dbPath, "SELECT COUNT(*) AS count FROM hook_subscription WHERE active = 1;");
    if (hookRes.rows !== null) {
      anyRead = true;
      hooksCount = Number(hookRes.rows[0]?.count ?? 0);
    }
    return { available: true, ok: anyRead };
  };
  if (runtime.Bun !== void 0) {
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
    const cli = tryCliQueries();
    sqliteReadOk = cli.ok;
    if (!sqliteReadOk && !cli.available && (major > 22 || major === 22 && minor >= 13)) {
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
    source: sqliteReadOk ? "sqlite+profiles" : "profiles-only"
  };
}

// src/lib/node-service.ts
import { spawn, spawnSync as spawnSync2 } from "child_process";
import {
  chmodSync as chmodSync2,
  closeSync as closeSync2,
  constants as fsConstants2,
  existsSync as existsSync2,
  lstatSync as lstatSync2,
  mkdirSync as mkdirSync2,
  openSync as openSync2,
  readFileSync as readFileSync2,
  unlinkSync as unlinkSync2
} from "fs";
import { homedir as homedir2 } from "os";
import { dirname as dirname2, join as join3, resolve as resolve2 } from "path";
var LOCAL_NODE_SYSTEMD_UNIT = "xyz.tinycloud.node.service";
var LOCAL_NODE_LAUNCHD_LABEL = "xyz.tinycloud.node";
function escapeXml(value) {
  assertCleanValue(value, "plist field");
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function escapeSystemdPercent(value, label) {
  assertCleanValue(value, label);
  return value.replace(/%/g, "%%");
}
function escapeSystemdQuoted(value, label) {
  assertCleanValue(value, label);
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%")}"`;
}
function escapeShellSingleQuote(value, label) {
  assertCleanValue(value, label);
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
function renderLocalNodeSystemdUnit(options) {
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
    ""
  ].join("\n");
}
function renderMacosLaunchWrapper(options) {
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
    `while IFS='=' read -r k v || [ -n "\${k:-}" ]; do`,
    '  case "$k" in',
    '    ""|\\#*) continue ;;',
    "    TINYCLOUD_KEYS__TYPE)",
    '      if [ "$v" != "Static" ]; then echo "Invalid TINYCLOUD_KEYS__TYPE" >&2; exit 1; fi',
    '      export TINYCLOUD_KEYS__TYPE="$v"',
    "      ;;",
    "    TINYCLOUD_KEYS__SECRET)",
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
    ""
  ].join("\n");
}
function renderLocalNodeLaunchdPlist(options) {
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
    ""
  ].join("\n");
}
function detectServiceManager(deps = {}) {
  const platform = deps.platform ?? resolveServicePlatform();
  const home = resolve2(deps.homeDir ?? homedir2());
  const systemdUnitFile = join3(home, ".config", "systemd", "user", LOCAL_NODE_SYSTEMD_UNIT);
  const launchdPlistFile = join3(home, "Library", "LaunchAgents", `${LOCAL_NODE_LAUNCHD_LABEL}.plist`);
  if (platform === "darwin") {
    return { platform, manager: "launchd-user", systemdUnitFile, launchdPlistFile };
  }
  const run = deps.run ?? defaultCommandRunner;
  const probe = run(["systemctl", "--user", "show-environment"]);
  const manager = probe.status === 0 ? "systemd-user" : "detached-pid";
  return { platform, manager, systemdUnitFile, launchdPlistFile };
}
function defaultSpawnDetached(command, args, options) {
  const flags = fsConstants2.O_CREAT | fsConstants2.O_APPEND | fsConstants2.O_WRONLY | (fsConstants2.O_NOFOLLOW ?? 0);
  const outFd = openSync2(options.outLog, flags, 384);
  const errFd = openSync2(options.errLog, flags, 384);
  try {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env,
      detached: true,
      stdio: ["ignore", outFd, errFd]
    });
    child.unref();
    return { pid: child.pid };
  } finally {
    closeSync2(outFd);
    closeSync2(errFd);
  }
}
function defaultIsPidAlive(pid) {
  return isProcessRunning(pid);
}
function defaultReadPidCmdline(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (process.platform === "linux") {
    try {
      const raw = readFileSync2(`/proc/${pid}/cmdline`);
      return raw.toString("utf8").replace(/\0+/g, " ").trim();
    } catch {
      return null;
    }
  }
  const res = spawnSync2("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" });
  return res.status === 0 ? (res.stdout ?? "").trim() : null;
}
function readPidRecord(pidFile) {
  try {
    const info = lstatSync2(pidFile);
    if (info.isSymbolicLink() || !info.isFile()) return null;
    const parsed = JSON.parse(readFileSync2(pidFile, "utf8"));
    if (typeof parsed.pid === "number" && Number.isInteger(parsed.pid) && parsed.pid > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
function removeFileIfExists(path) {
  try {
    unlinkSync2(path);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}
function isMatchingProcess(pid, expectedMarkers, deps, requiredMarker) {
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
async function stopPidSafely(pidFile, expectedMarkers, deps, requiredMarker) {
  const record = readPidRecord(pidFile);
  if (!record) {
    removeFileIfExists(pidFile);
    return false;
  }
  const sendSignal = deps.sendSignal ?? ((pid, sig) => process.kill(pid, sig));
  const isAlive = deps.isPidAlive ?? defaultIsPidAlive;
  if (!isMatchingProcess(record.pid, expectedMarkers, deps, requiredMarker)) {
    removeFileIfExists(pidFile);
    return false;
  }
  try {
    sendSignal(record.pid, "SIGTERM");
  } catch (error) {
    if (error?.code === "ESRCH") {
      removeFileIfExists(pidFile);
      return false;
    }
    throw error;
  }
  const deadline = Date.now() + 5e3;
  while (Date.now() < deadline && isAlive(record.pid)) {
    await new Promise((resolve4) => setTimeout(resolve4, 100));
  }
  if (isAlive(record.pid) && isMatchingProcess(record.pid, expectedMarkers, deps, requiredMarker)) {
    try {
      sendSignal(record.pid, "SIGKILL");
    } catch {
    }
  }
  removeFileIfExists(pidFile);
  return true;
}
function ensureServiceTargetDir(filePath, home) {
  const dir = dirname2(filePath);
  assertNoSymlinkPath(dir, home);
  mkdirSync2(dir, { recursive: true, mode: 448 });
  assertNoSymlinkPath(filePath, dir);
}
function runChecked(run, argv, envFile, ignoreFailure = false) {
  const res = run(argv);
  const stdout = res.stdout ?? "";
  const stderr = res.stderr ?? "";
  if (!ignoreFailure && res.status !== 0) {
    const detail = redactSecret(stderr.trim() || stdout.trim() || `exit ${res.status}`, envFile);
    throw new CLIError("SERVICE_COMMAND_FAILED", `Command failed (${argv[0]}): ${detail}`, ExitCode.NODE_ERROR);
  }
  return { status: res.status, stdout, stderr };
}
function launchDetachedNode(paths, binaryPath, port, deps) {
  const existing = readPidRecord(paths.pidFile);
  if (existing && isMatchingProcess(existing.pid, [NODE_BINARY_NAME, binaryPath], deps, paths.configFile)) {
    return existing.pid;
  }
  removeFileIfExists(paths.pidFile);
  ensurePrivateLogFile(paths.logsDir, paths.stdoutLog, paths.osHome);
  ensurePrivateLogFile(paths.logsDir, paths.stderrLog, paths.osHome);
  const sanitizedEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === void 0) continue;
    if (key.startsWith("TINYCLOUD_") || key.startsWith("ROCKET_")) continue;
    sanitizedEnv[key] = value;
  }
  const secretEnv = readNodeSecretEnvForSpawn(paths.envFile);
  const spawnFn = deps.spawnDetached ?? defaultSpawnDetached;
  const { pid } = spawnFn(binaryPath, ["serve", "--config", paths.configFile], {
    cwd: paths.dataDir,
    env: {
      ...sanitizedEnv,
      ...secretEnv
    },
    outLog: paths.stdoutLog,
    errLog: paths.stderrLog
  });
  if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) {
    writePrivateFileAtomic(
      paths.pidFile,
      JSON.stringify({ pid, startedAt: (/* @__PURE__ */ new Date()).toISOString(), binaryPath, port }, null, 2) + "\n",
      384
    );
  }
  return pid;
}
async function installLocalNodeService(options) {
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
  let serviceFile;
  let serviceUnit;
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
      stderrLog: paths.stderrLog
    });
    writePrivateFileAtomic(serviceFile, unitContent, 384);
    systemdUnitWritten = true;
    if (detected.manager === "systemd-user") {
      runChecked(run, ["systemctl", "--user", "daemon-reload"], paths.envFile);
      runChecked(
        run,
        ["systemctl", "--user", "enable", ...options.start === false ? [] : ["--now"], LOCAL_NODE_SYSTEMD_UNIT],
        paths.envFile
      );
      if (options.start !== false) {
        runChecked(run, ["systemctl", "--user", "restart", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile);
      }
    } else if (options.start !== false) {
      await stopPidSafely(
        paths.pidFile,
        [NODE_BINARY_NAME, prevState?.binaryPath ?? "", binaryPath],
        deps,
        paths.configFile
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
      envFile: paths.envFile
    });
    writePrivateFileAtomic(paths.launchWrapper, wrapper, 448);
    chmodSync2(paths.launchWrapper, 448);
    ensureServiceTargetDir(serviceFile, paths.osHome);
    const plist = renderLocalNodeLaunchdPlist({
      wrapperPath: paths.launchWrapper,
      dataDir: paths.dataDir,
      stdoutLog: paths.stdoutLog,
      stderrLog: paths.stderrLog
    });
    writePrivateFileAtomic(serviceFile, plist, 384);
    launchdPlistWritten = true;
    const domain = `gui/${uid}`;
    runChecked(run, ["launchctl", "bootout", `${domain}/${LOCAL_NODE_LAUNCHD_LABEL}`], paths.envFile, true);
    if (options.start !== false) {
      runChecked(run, ["launchctl", "bootstrap", domain, serviceFile], paths.envFile);
    }
  }
  const nextState = {
    version: 1,
    binaryPath,
    host: NODE_SERVICE_DEFAULT_HOST,
    port,
    url: `http://${NODE_SERVICE_DEFAULT_HOST}:${port}`,
    dataDir: paths.dataDir,
    configFile: paths.configFile,
    envFile: paths.envFile,
    ...prevState?.nodeDid ? { nodeDid: prevState.nodeDid } : {},
    ...prevState?.nodeVersion ? { nodeVersion: prevState.nodeVersion } : {},
    serviceManager: detected.manager,
    serviceUnit,
    serviceFile,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    ...prevState?.remote !== void 0 ? { remote: prevState.remote } : {}
  };
  writeLocalNodeState(paths.stateFile, nextState);
  const status = getLocalNodeServiceStatus({ paths, deps });
  return {
    ...status,
    action: "install",
    systemdUnitWritten,
    launchdPlistWritten
  };
}
function getLocalNodeServiceStatus(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });
  const state = readLocalNodeState(paths.stateFile);
  const manager = state?.serviceManager ?? detected.manager;
  const serviceUnit = detected.platform === "linux" ? LOCAL_NODE_SYSTEMD_UNIT : LOCAL_NODE_LAUNCHD_LABEL;
  const serviceFile = detected.platform === "linux" ? detected.systemdUnitFile : detected.launchdPlistFile;
  const installed = existsSync2(serviceFile) && existsSync2(paths.configFile) && existsSync2(paths.envFile);
  let running = false;
  let pid = null;
  let activeState = installed ? "inactive" : "not-installed";
  let lingerEnabled = null;
  let lingerNotice;
  if (manager === "systemd-user") {
    const res = run(["systemctl", "--user", "show", LOCAL_NODE_SYSTEMD_UNIT, "--property=ActiveState,MainPID", "--value"]);
    const lines = (res.stdout ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (res.status === 0 && lines.length > 0) {
      activeState = lines[0] || activeState;
      const parsedPid = Number(lines[1]);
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
    } else if (existsSync2(paths.configFile) && existsSync2(paths.envFile)) {
      activeState = "stopped";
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
    ...lingerNotice ? { lingerNotice } : {},
    ...state?.binaryPath ? { binaryPath: state.binaryPath } : {},
    ...state?.url ? { url: state.url } : {},
    ...state?.nodeDid ? { nodeDid: state.nodeDid } : {}
  };
}
async function startLocalNodeService(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const binaryPath = options.binaryPath ?? state?.binaryPath;
  if (!binaryPath) {
    throw new CLIError(
      "LOCAL_NODE_NOT_CONFIGURED",
      "Local tinycloud-node is not configured yet. Run `tinycloud setup` first.",
      ExitCode.NOT_FOUND
    );
  }
  if (!existsSync2(paths.configFile) || !existsSync2(paths.envFile)) {
    throw new CLIError(
      "LOCAL_NODE_NOT_CONFIGURED",
      "Local tinycloud-node config or secret file is missing. Run `tinycloud setup` first.",
      ExitCode.NOT_FOUND
    );
  }
  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  const port = options.port ?? state?.port ?? NODE_SERVICE_DEFAULT_PORT;
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });
  const manager = state?.serviceManager ?? detected.manager;
  if (manager === "systemd-user") {
    if (!existsSync2(detected.systemdUnitFile)) {
      return installLocalNodeService({ paths, binaryPath, port, start: true, deps });
    }
    runChecked(run, ["systemctl", "--user", "start", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile);
  } else if (manager === "launchd-user") {
    if (!existsSync2(detected.launchdPlistFile)) {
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
    systemdUnitWritten: existsSync2(detected.systemdUnitFile),
    launchdPlistWritten: existsSync2(detected.launchdPlistFile)
  };
}
async function stopLocalNodeService(options = {}) {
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
    systemdUnitWritten: existsSync2(detected.systemdUnitFile),
    launchdPlistWritten: existsSync2(detected.launchdPlistFile)
  };
}
async function restartLocalNodeService(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const detected = detectServiceManager({ ...deps, homeDir: paths.osHome });
  const manager = state?.serviceManager ?? detected.manager;
  const run = deps.run ?? defaultCommandRunner;
  const uid = deps.uid ?? process.getuid?.() ?? 0;
  if (manager === "systemd-user") {
    if (!existsSync2(detected.systemdUnitFile)) {
      return startLocalNodeService(options);
    }
    runChecked(run, ["systemctl", "--user", "restart", LOCAL_NODE_SYSTEMD_UNIT], paths.envFile);
    const status = getLocalNodeServiceStatus({ paths, deps });
    return {
      ...status,
      action: "restart",
      systemdUnitWritten: true,
      launchdPlistWritten: false
    };
  }
  if (manager === "launchd-user") {
    if (!existsSync2(detected.launchdPlistFile)) {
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
      launchdPlistWritten: true
    };
  }
  await stopLocalNodeService({ paths, deps });
  const started = await startLocalNodeService(options);
  return { ...started, action: "restart" };
}
async function uninstallLocalNodeService(options = {}) {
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
    launchdPlistWritten: false
  };
}
function readLocalNodeLogs(paths, lines = 50) {
  const count = Number.isInteger(lines) && lines > 0 ? Math.min(lines, 1e3) : 50;
  const tailFile = (filePath) => {
    try {
      const info = lstatSync2(filePath);
      if (info.isSymbolicLink() || !info.isFile()) return [];
      const raw = readFileSync2(filePath, "utf8");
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
    stderr: tailFile(paths.stderrLog)
  };
}

// src/lib/node-remote.ts
import { spawn as spawn2, spawnSync as spawnSync3 } from "child_process";
import { closeSync as closeSync3, constants as fsConstants3, existsSync as existsSync3, lstatSync as lstatSync3, openSync as openSync3, readFileSync as readFileSync3, statSync as statSync2, unlinkSync as unlinkSync3 } from "fs";
import { join as join4, resolve as resolve3 } from "path";
var DEFAULT_LINK_DAYS = 365;
var MIN_LINK_DAYS = 1;
var MAX_LINK_DAYS = 3650;
var LINK_EXPIRING_SOON_DAYS = 14;
var MS_PER_DAY = 864e5;
var TUNNEL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
var HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
var TRYCLOUDFLARE_URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;
var LINK_NAME_RE = /^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])?$/i;
function normalizeRemoteProvider(raw) {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "tailscale" || normalized === "cloudflare" || normalized === "tinycloud-link") {
    return normalized;
  }
  if (normalized === "link") {
    return "tinycloud-link";
  }
  throw new CLIError(
    "INVALID_INPUT",
    `Unsupported remote provider "${raw}". Use "tailscale", "cloudflare", or "tinycloud-link".`,
    ExitCode.USAGE_ERROR
  );
}
function resolveOnPath(name, env, extraCandidates) {
  const dirs = (env.PATH ?? "/usr/local/bin:/usr/bin:/bin").split(":").filter(Boolean);
  for (const dir of dirs) {
    const candidate = join4(dir, name);
    if (isExecutableFile(candidate)) return resolve3(candidate);
  }
  for (const candidate of extraCandidates) {
    if (isExecutableFile(candidate)) return resolve3(candidate);
  }
  return null;
}
function findTailscaleBinary(platform = process.platform === "darwin" ? "darwin" : "linux", env = process.env) {
  const extra = platform === "darwin" ? ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale"] : ["/usr/bin/tailscale", "/usr/local/bin/tailscale"];
  return resolveOnPath("tailscale", env, extra);
}
function findCloudflaredBinary(env = process.env) {
  return resolveOnPath("cloudflared", env, [
    "/opt/homebrew/bin/cloudflared",
    "/usr/local/bin/cloudflared",
    "/usr/bin/cloudflared"
  ]);
}
function defaultSpawnCloudflared(options) {
  const flags = fsConstants3.O_CREAT | fsConstants3.O_APPEND | fsConstants3.O_WRONLY | (fsConstants3.O_NOFOLLOW ?? 0);
  const outFd = openSync3(options.logFile, flags, 384);
  try {
    const child = spawn2(options.binaryPath, [...options.args], {
      cwd: options.cwd,
      detached: true,
      stdio: ["ignore", outFd, outFd]
    });
    child.unref();
    return { pid: child.pid };
  } finally {
    closeSync3(outFd);
  }
}
function defaultRunWithEnv(argv, env) {
  const res = spawnSync3(argv[0], argv.slice(1), { encoding: "utf8", env });
  if (res.error) {
    return { status: 127, stdout: res.stdout ?? "", stderr: res.error.message };
  }
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}
function readRemotePid(pidFile) {
  try {
    const info = lstatSync3(pidFile);
    if (info.isSymbolicLink() || !info.isFile()) return null;
    const parsed = JSON.parse(readFileSync3(pidFile, "utf8"));
    if (typeof parsed.pid === "number" && Number.isInteger(parsed.pid) && parsed.pid > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
function stopRemotePid(pidFile, deps) {
  const record = readRemotePid(pidFile);
  if (!record) {
    try {
      unlinkSync3(pidFile);
    } catch {
    }
    return false;
  }
  const isAlive = deps.isPidAlive ?? defaultIsPidAlive;
  const readCmd = deps.readPidCmdline ?? defaultReadPidCmdline;
  const sendSignal = deps.sendSignal ?? ((pid, sig) => process.kill(pid, sig));
  if (isAlive(record.pid)) {
    const cmd = readCmd(record.pid);
    if (cmd && cmd.includes("cloudflared")) {
      try {
        sendSignal(record.pid, "SIGTERM");
      } catch {
      }
    }
  }
  try {
    unlinkSync3(pidFile);
  } catch {
  }
  return true;
}
function renderCloudflaredConfigYaml(options) {
  const tunnelName = assertCleanValue(options.tunnelName, "--tunnel-name");
  if (!TUNNEL_NAME_RE.test(tunnelName)) {
    throw new CLIError("INVALID_INPUT", "--tunnel-name may contain only letters, numbers, '.', '_' and '-'", ExitCode.USAGE_ERROR);
  }
  const port = validateLocalPort(options.port);
  let host;
  if (options.hostname !== void 0) {
    host = assertCleanValue(options.hostname, "--hostname");
    if (!HOSTNAME_RE.test(host)) {
      throw new CLIError("INVALID_INPUT", `--hostname is not a valid DNS hostname: ${host}`, ExitCode.USAGE_ERROR);
    }
  }
  const lines = [`tunnel: ${tunnelName}`, "ingress:"];
  if (host !== void 0) {
    lines.push(`  - hostname: ${host}`, `    service: http://127.0.0.1:${port}`, "  - service: http_status:404");
  } else {
    lines.push(`  - service: http://127.0.0.1:${port}`);
  }
  lines.push("");
  return lines.join("\n");
}
function updateRemoteState(paths, remote, link) {
  const existing = readLocalNodeState(paths.stateFile);
  if (!existing) return;
  writeLocalNodeState(paths.stateFile, {
    ...existing,
    remote,
    ...link !== void 0 ? { link } : {},
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
function updateLinkState(paths, link) {
  const existing = readLocalNodeState(paths.stateFile);
  if (!existing) return;
  writeLocalNodeState(paths.stateFile, {
    ...existing,
    link,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
function parseTailscaleServeTargets(stdout) {
  return stdout;
}
function resolveNodeControlBinary(paths, deps, explicitNodeBin) {
  const state = readLocalNodeState(paths.stateFile);
  const candidate = explicitNodeBin ?? deps.nodeBin ?? state?.binaryPath ?? findNodeBinary({ paths, homeDir: paths.osHome })?.path;
  if (!candidate) {
    throw new CLIError(
      "NODE_BINARY_NOT_FOUND",
      "Could not locate `tinycloud-node` binary for link/tunnel management.",
      ExitCode.NOT_FOUND,
      { hint: "Run `tinycloud setup` first or pass `--node-bin <path>`." }
    );
  }
  return assertAbsoluteCleanPath(candidate, "tinycloud-node binary");
}
function buildScrubbedNodeControlEnv(paths, baseEnv) {
  if (!existsSync3(paths.envFile)) {
    throw new CLIError(
      "NODE_ENV_MISSING",
      `Missing local node secret environment file at ${paths.envFile}.`,
      ExitCode.NOT_FOUND,
      { hint: "Run `tinycloud setup` first." }
    );
  }
  const sanitized = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === void 0) continue;
    if (key.startsWith("TINYCLOUD_") || key.startsWith("ROCKET_")) continue;
    sanitized[key] = value;
  }
  return {
    ...sanitized,
    ...readNodeSecretEnvForSpawn(paths.envFile)
  };
}
function runNodeLinkTunnelCommand(binaryPath, subargs, paths, deps) {
  if (!existsSync3(paths.configFile)) {
    throw new CLIError(
      "NODE_NOT_CONFIGURED",
      `Local node config not found at ${paths.configFile}.`,
      ExitCode.NOT_FOUND,
      { hint: "Run `tinycloud setup` first." }
    );
  }
  const childEnv = buildScrubbedNodeControlEnv(paths, deps.env ?? process.env);
  const execFn = deps.runWithEnv ?? defaultRunWithEnv;
  const argv = [binaryPath, ...subargs, "--config", paths.configFile, "--json"];
  const res = execFn(argv, childEnv);
  if (res.status !== 0) {
    const rawDetail = res.stderr.trim() || res.stdout.trim() || `exit ${res.status}`;
    const detail = redactSecret(rawDetail, paths.envFile);
    throw new CLIError("NODE_LINK_COMMAND_FAILED", `tinycloud-node ${subargs.slice(0, 2).join(" ")} failed: ${detail}`, ExitCode.NODE_ERROR);
  }
  try {
    return JSON.parse(res.stdout);
  } catch {
    throw new CLIError(
      "NODE_LINK_COMMAND_FAILED",
      `Unexpected non-JSON output from tinycloud-node ${subargs.slice(0, 2).join(" ")}.`,
      ExitCode.NODE_ERROR
    );
  }
}
async function restartRunningNodeIfNeeded(paths, binaryPath, deps) {
  const state = readLocalNodeState(paths.stateFile);
  const serviceStatus = getLocalNodeServiceStatus({
    paths,
    deps: { homeDir: paths.osHome, ...deps.serviceDeps }
  });
  if (!serviceStatus.running) {
    return false;
  }
  const port = state?.port ?? NODE_SERVICE_DEFAULT_PORT;
  if (deps.restartService) {
    await deps.restartService({ paths, binaryPath, port });
    return true;
  }
  const restarted = await restartLocalNodeService({
    paths,
    binaryPath,
    port,
    deps: { homeDir: paths.osHome, ...deps.serviceDeps }
  });
  await waitForNodeReady(state?.url ?? `http://127.0.0.1:${port}`, {
    timeoutMs: 15e3,
    ...restarted.serviceManager === "detached-pid" ? { pid: restarted.pid, stderrLog: paths.stderrLog, envFile: paths.envFile } : {}
  });
  return true;
}
function validateLinkDays(raw = DEFAULT_LINK_DAYS) {
  let parsed;
  if (typeof raw === "number") {
    parsed = raw;
  } else {
    const cleaned = assertCleanValue(raw, "link days").trim();
    if (!/^-?\d+$/.test(cleaned)) {
      throw new CLIError(
        "INVALID_INPUT",
        `Link approval lifetime must be an integer between ${MIN_LINK_DAYS} and ${MAX_LINK_DAYS} days (got ${raw}).`,
        ExitCode.USAGE_ERROR
      );
    }
    parsed = Number.parseInt(cleaned, 10);
  }
  if (!Number.isInteger(parsed) || parsed < MIN_LINK_DAYS || parsed > MAX_LINK_DAYS) {
    throw new CLIError(
      "INVALID_INPUT",
      `Link approval lifetime must be an integer between ${MIN_LINK_DAYS} and ${MAX_LINK_DAYS} days (got ${raw}).`,
      ExitCode.USAGE_ERROR
    );
  }
  return parsed;
}
function validatePositiveTimeoutSecs(raw) {
  let parsed;
  if (typeof raw === "number") {
    parsed = raw;
  } else {
    const cleaned = assertCleanValue(raw, "--timeout").trim();
    if (!/^-?\d+$/.test(cleaned)) {
      throw new CLIError(
        "INVALID_INPUT",
        `--timeout must be a positive integer number of seconds (got ${raw}).`,
        ExitCode.USAGE_ERROR
      );
    }
    parsed = Number.parseInt(cleaned, 10);
  }
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new CLIError(
      "INVALID_INPUT",
      `--timeout must be a positive integer number of seconds (got ${raw}).`,
      ExitCode.USAGE_ERROR
    );
  }
  return parsed;
}
function computeDelegationDaysRemaining(delegationExpiresAt, rawDaysRemaining, nowMs = Date.now()) {
  if (typeof delegationExpiresAt === "string" && delegationExpiresAt.trim().length > 0) {
    const expiresMs = Date.parse(delegationExpiresAt);
    if (Number.isFinite(expiresMs)) {
      const diffMs = expiresMs - nowMs;
      return diffMs <= 0 ? 0 : Math.ceil(diffMs / MS_PER_DAY);
    }
  }
  if (typeof rawDaysRemaining === "number" && Number.isFinite(rawDaysRemaining)) {
    return Math.max(0, Math.trunc(rawDaysRemaining));
  }
  return null;
}
function resolveDelegationStatus(params) {
  if (params.rawStatus === "active" || params.rawStatus === "expiring-soon" || params.rawStatus === "expired" || params.rawStatus === "missing") {
    return params.rawStatus;
  }
  if (typeof params.delegationExpiresAt === "string" && params.delegationExpiresAt.trim().length > 0) {
    const expiresMs = Date.parse(params.delegationExpiresAt);
    if (Number.isFinite(expiresMs)) {
      const nowMs = params.nowMs ?? Date.now();
      if (expiresMs <= nowMs) return "expired";
      const days = params.daysRemaining ?? computeDelegationDaysRemaining(params.delegationExpiresAt, null, nowMs);
      if (days !== null && days <= LINK_EXPIRING_SOON_DAYS) return "expiring-soon";
      return "active";
    }
  }
  return null;
}
function buildDelegationMetadata(input) {
  const delegationExpiresAt = input.delegationExpiresAt ?? null;
  const delegationDaysRemaining = computeDelegationDaysRemaining(
    delegationExpiresAt,
    input.delegationDaysRemaining
  );
  const delegationStatus = resolveDelegationStatus({
    rawStatus: input.delegationStatus,
    delegationExpiresAt,
    daysRemaining: delegationDaysRemaining
  });
  return {
    delegationCid: input.delegationCid ?? null,
    ownerDid: input.ownerDid ?? null,
    delegationExpiresAt,
    delegationStatus,
    delegationDaysRemaining,
    nodeCode: input.nodeCode ?? null
  };
}
function toLinkStatusResult(raw) {
  const delegation = buildDelegationMetadata(raw);
  return {
    enabled: Boolean(raw.enabled),
    linkName: raw.linkName ?? null,
    localUrl: raw.localUrl ?? null,
    certNotAfter: raw.certNotAfter ?? null,
    serviceUrl: raw.serviceUrl ?? null,
    bind: raw.bind ?? null,
    ...raw.sequence !== void 0 && raw.sequence !== null ? { sequence: raw.sequence } : {},
    ...delegation,
    linkListener: raw.linkListener ?? (raw.enabled ? "stopped" : "disabled")
  };
}
function toStoredLinkState(raw, fallback) {
  const delegationCid = raw.delegationCid ?? fallback?.delegationCid ?? void 0;
  const ownerDid = raw.ownerDid ?? fallback?.ownerDid ?? void 0;
  const delegationExpiresAt = raw.delegationExpiresAt ?? fallback?.delegationExpiresAt ?? void 0;
  const delegationStatus = resolveDelegationStatus({
    rawStatus: raw.delegationStatus ?? fallback?.delegationStatus,
    delegationExpiresAt
  }) ?? void 0;
  const nodeCode = raw.nodeCode ?? fallback?.nodeCode ?? void 0;
  return {
    enabled: Boolean(raw.enabled),
    ...raw.linkName ? { linkName: raw.linkName } : {},
    ...raw.localUrl ? { localUrl: raw.localUrl } : {},
    ...raw.certNotAfter ? { certNotAfter: raw.certNotAfter } : {},
    ...raw.serviceUrl ? { serviceUrl: raw.serviceUrl } : {},
    ...raw.bind ? { bind: raw.bind } : {},
    ...delegationCid ? { delegationCid } : {},
    ...ownerDid ? { ownerDid } : {},
    ...delegationExpiresAt ? { delegationExpiresAt } : {},
    ...delegationStatus ? { delegationStatus } : {},
    ...nodeCode ? { nodeCode } : {},
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function validateOptionalServiceUrl(raw) {
  if (raw === void 0) return void 0;
  const cleaned = assertCleanValue(raw, "--service-url");
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new CLIError("INVALID_INPUT", `Invalid --service-url: ${cleaned}`, ExitCode.USAGE_ERROR);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new CLIError("INVALID_INPUT", `--service-url must use https:// or http:// (got ${cleaned})`, ExitCode.USAGE_ERROR);
  }
  return cleaned;
}
function validateOptionalLinkName(raw) {
  if (raw === void 0) return void 0;
  const cleaned = assertCleanValue(raw, "link name").toLowerCase();
  if (!LINK_NAME_RE.test(cleaned) || cleaned.startsWith("xn--")) {
    throw new CLIError(
      "INVALID_INPUT",
      `Invalid link name "${raw}": must be 3-32 lowercase letters, digits, or interior hyphens.`,
      ExitCode.USAGE_ERROR
    );
  }
  return cleaned;
}
async function ensureTinyCloudLinkApproval(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const linkName = validateOptionalLinkName(options.linkName);
  const serviceUrl = validateOptionalServiceUrl(options.serviceUrl);
  const days = options.days !== void 0 ? validateLinkDays(options.days) : void 0;
  const timeoutSecs = options.timeoutSecs !== void 0 ? validatePositiveTimeoutSecs(options.timeoutSecs) : void 0;
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const startArgs = ["node", "link", "start-url"];
  if (linkName) startArgs.push("--name", linkName);
  if (days !== void 0) startArgs.push("--days", String(days));
  if (options.renew) startArgs.push("--renew");
  if (serviceUrl) startArgs.push("--service-url", serviceUrl);
  const start = runNodeLinkTunnelCommand(binaryPath, startArgs, paths, deps);
  const resolvedLinkName = start.linkName ?? start.name ?? linkName ?? null;
  if (start.alreadyApproved && !options.renew) {
    const delegation2 = buildDelegationMetadata(start);
    return {
      authorized: true,
      alreadyApproved: true,
      linkName: resolvedLinkName,
      ...delegation2,
      serviceUrl: start.serviceUrl ?? serviceUrl ?? null,
      browserOpened: false
    };
  }
  const startUrl = typeof start.startUrl === "string" ? start.startUrl.trim() : "";
  if (!startUrl) {
    throw new CLIError(
      "NODE_LINK_COMMAND_FAILED",
      "tinycloud-node node link start-url did not return a startUrl.",
      ExitCode.NODE_ERROR
    );
  }
  const guidanceLines = [
    "Open this link to approve your local TinyCloud node with OpenKey:",
    `  ${startUrl}`
  ];
  if (start.nodeCode) {
    guidanceLines.push(`Verification code: ${start.nodeCode}`);
  }
  guidanceLines.push("Confirm the verification code matches what OpenKey displays before approving.");
  process.stderr.write(`${guidanceLines.join("\n")}
`);
  const env = deps.env ?? process.env;
  const jsonMode = (deps.isOutputJson ?? shouldOutputJson)();
  const stderrIsTTY = deps.stderrIsTTY ?? Boolean(process.stderr.isTTY);
  const envNoPopup = env.TC_AUTH_NO_POPUP === "1" || env.TC_AUTH_NO_POPUP === "true" || env.TC_NO_POPUP === "1" || env.TC_NO_POPUP === "true";
  const skipBrowser = options.noOpen === true || deps.noOpen === true || envNoPopup || jsonMode && !stderrIsTTY && options.open !== true;
  let browserOpened = false;
  if (!skipBrowser) {
    const openBrowser = deps.openBrowser ?? tryOpenBrowser;
    browserOpened = await openBrowser(startUrl);
    if (!browserOpened) {
      (deps.warnBrowserNotOpened ?? warnBrowserNotOpened)();
    }
  }
  const waitArgs = ["node", "link", "wait-auth"];
  if (serviceUrl) waitArgs.push("--service-url", serviceUrl);
  if (options.renew) {
    const previousCid = start.delegationCid ?? readCurrentLinkDelegationCid(binaryPath, paths, deps);
    if (previousCid) waitArgs.push("--previous-cid", previousCid);
  }
  if (timeoutSecs !== void 0) waitArgs.push("--timeout", String(timeoutSecs));
  const waitRes = runNodeLinkTunnelCommand(binaryPath, waitArgs, paths, deps);
  if (waitRes.authorized !== true) {
    throw new CLIError(
      "LINK_APPROVAL_FAILED",
      "OpenKey approval for tinycloud.link was not completed.",
      ExitCode.AUTH_REQUIRED
    );
  }
  const delegation = buildDelegationMetadata({
    delegationCid: waitRes.delegationCid,
    ownerDid: waitRes.ownerDid,
    delegationExpiresAt: waitRes.delegationExpiresAt,
    delegationStatus: waitRes.delegationStatus,
    nodeCode: waitRes.nodeCode ?? start.nodeCode
  });
  return {
    authorized: true,
    alreadyApproved: false,
    linkName: resolvedLinkName,
    ...delegation,
    serviceUrl: waitRes.serviceUrl ?? start.serviceUrl ?? serviceUrl ?? null,
    browserOpened
  };
}
function readCurrentLinkDelegationCid(binaryPath, paths, deps) {
  const status = runNodeLinkTunnelCommand(binaryPath, ["node", "link", "status"], paths, deps);
  return typeof status.delegationCid === "string" && status.delegationCid.length > 0 ? status.delegationCid : void 0;
}
function persistApprovalMetadataInState(paths, authResult) {
  const existing = readLocalNodeState(paths.stateFile);
  if (!existing) return;
  const hasLink = Boolean(existing.link);
  const hasTinyCloudRemote = existing.remote?.provider === "tinycloud-link";
  if (!hasLink && !hasTinyCloudRemote) return;
  const nextLink = existing.link ? {
    ...existing.link,
    ...authResult.linkName ? { linkName: authResult.linkName } : {},
    ...authResult.serviceUrl ? { serviceUrl: authResult.serviceUrl } : {},
    ...authResult.delegationCid ? { delegationCid: authResult.delegationCid } : {},
    ...authResult.ownerDid ? { ownerDid: authResult.ownerDid } : {},
    ...authResult.delegationExpiresAt ? { delegationExpiresAt: authResult.delegationExpiresAt } : {},
    ...authResult.delegationStatus ? { delegationStatus: authResult.delegationStatus } : {},
    ...authResult.nodeCode ? { nodeCode: authResult.nodeCode } : {},
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  } : existing.link;
  const nextRemote = existing.remote && existing.remote.provider === "tinycloud-link" ? {
    ...existing.remote,
    ...authResult.linkName ? { linkName: authResult.linkName } : {},
    ...authResult.serviceUrl ? { serviceUrl: authResult.serviceUrl } : {},
    ...authResult.delegationCid ? { delegationCid: authResult.delegationCid } : {},
    ...authResult.ownerDid ? { ownerDid: authResult.ownerDid } : {},
    ...authResult.delegationExpiresAt ? { delegationExpiresAt: authResult.delegationExpiresAt } : {},
    ...authResult.delegationStatus ? { delegationStatus: authResult.delegationStatus } : {},
    ...authResult.nodeCode ? { nodeCode: authResult.nodeCode } : {}
  } : existing.remote;
  writeLocalNodeState(paths.stateFile, {
    ...existing,
    ...nextLink !== void 0 ? { link: nextLink } : {},
    ...nextRemote !== void 0 ? { remote: nextRemote } : {},
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  });
}
async function authLinkAccess(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const result = await ensureTinyCloudLinkApproval({ ...options, paths, deps });
  persistApprovalMetadataInState(paths, result);
  const state = readLocalNodeState(paths.stateFile);
  if (options.restart !== false && (!result.alreadyApproved || options.renew) && (state?.link?.enabled || state?.remote?.provider === "tinycloud-link")) {
    const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
    await restartRunningNodeIfNeeded(paths, binaryPath, deps);
  }
  return result;
}
async function revokeLinkAccess(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const serviceUrl = validateOptionalServiceUrl(options.serviceUrl);
  const subargs = ["node", "link", "revoke"];
  if (serviceUrl) subargs.push("--service-url", serviceUrl);
  const raw = runNodeLinkTunnelCommand(binaryPath, subargs, paths, deps);
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote?.provider === "tinycloud-link") {
    updateRemoteState(paths, null, null);
  } else {
    updateLinkState(paths, null);
  }
  if (options.restart !== false && (state?.link?.enabled || state?.remote?.provider === "tinycloud-link")) {
    await restartRunningNodeIfNeeded(paths, binaryPath, deps);
  }
  return {
    revoked: true,
    enabled: false,
    linkName: null,
    localUrl: null,
    certNotAfter: null,
    serviceUrl: raw.serviceUrl ?? serviceUrl ?? null,
    bind: null,
    delegationCid: raw.delegationCid ?? null,
    ownerDid: null,
    delegationExpiresAt: null,
    delegationStatus: "missing",
    delegationDaysRemaining: null,
    nodeCode: raw.nodeCode ?? null,
    nodeDid: raw.nodeDid ?? null,
    linkListener: "disabled"
  };
}
async function enableLinkLanHttps(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const name = validateOptionalLinkName(options.name);
  const serviceUrl = validateOptionalServiceUrl(options.serviceUrl);
  const bind = options.bind !== void 0 ? assertCleanValue(options.bind, "--bind") : void 0;
  const days = options.days !== void 0 ? validateLinkDays(options.days) : void 0;
  let authResult;
  if (!options.skipAuth) {
    authResult = await ensureTinyCloudLinkApproval({
      linkName: name,
      serviceUrl,
      days,
      noOpen: options.noOpen,
      timeoutSecs: options.timeoutSecs,
      nodeBin: binaryPath,
      paths,
      deps
    });
  }
  const subargs = ["node", "link", "enable"];
  if (name) subargs.push(name);
  if (serviceUrl) subargs.push("--service-url", serviceUrl);
  if (bind) subargs.push("--bind", bind);
  const raw = runNodeLinkTunnelCommand(binaryPath, subargs, paths, deps);
  const mergedRaw = authResult ? {
    ...raw,
    delegationCid: raw.delegationCid ?? authResult.delegationCid,
    ownerDid: raw.ownerDid ?? authResult.ownerDid,
    delegationExpiresAt: raw.delegationExpiresAt ?? authResult.delegationExpiresAt,
    delegationStatus: raw.delegationStatus ?? authResult.delegationStatus,
    delegationDaysRemaining: raw.delegationDaysRemaining ?? authResult.delegationDaysRemaining,
    nodeCode: raw.nodeCode ?? authResult.nodeCode
  } : raw;
  updateLinkState(paths, toStoredLinkState(mergedRaw, authResult));
  if (options.restart !== false) {
    const restarted = await restartRunningNodeIfNeeded(paths, binaryPath, deps);
    if (restarted) {
      const refreshed = runNodeLinkTunnelCommand(binaryPath, ["node", "link", "status"], paths, deps);
      return toLinkStatusResult(
        authResult ? {
          ...refreshed,
          delegationCid: refreshed.delegationCid ?? authResult.delegationCid,
          ownerDid: refreshed.ownerDid ?? authResult.ownerDid,
          delegationExpiresAt: refreshed.delegationExpiresAt ?? authResult.delegationExpiresAt,
          delegationStatus: refreshed.delegationStatus ?? authResult.delegationStatus,
          delegationDaysRemaining: refreshed.delegationDaysRemaining ?? authResult.delegationDaysRemaining,
          nodeCode: refreshed.nodeCode ?? authResult.nodeCode
        } : refreshed
      );
    }
  }
  return toLinkStatusResult(mergedRaw);
}
async function disableLinkLanHttps(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const raw = runNodeLinkTunnelCommand(binaryPath, ["node", "link", "disable"], paths, deps);
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote?.provider === "tinycloud-link") {
    updateRemoteState(paths, null, null);
  } else {
    updateLinkState(paths, null);
  }
  if (options.restart !== false) {
    await restartRunningNodeIfNeeded(paths, binaryPath, deps);
  }
  return toLinkStatusResult(raw);
}
async function getLinkLanStatus(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  try {
    if (!existsSync3(paths.configFile) || !existsSync3(paths.envFile)) {
      return toLinkStatusResult({ enabled: false, linkListener: "disabled" });
    }
    const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
    const raw = runNodeLinkTunnelCommand(binaryPath, ["node", "link", "status"], paths, deps);
    return toLinkStatusResult(raw);
  } catch {
    const link = state?.link;
    if (!link?.enabled) {
      return toLinkStatusResult({ enabled: false, linkListener: "disabled" });
    }
    return toLinkStatusResult({
      enabled: true,
      linkName: link.linkName ?? null,
      localUrl: link.localUrl ?? null,
      certNotAfter: link.certNotAfter ?? null,
      serviceUrl: link.serviceUrl ?? null,
      bind: link.bind ?? null,
      delegationCid: link.delegationCid ?? null,
      ownerDid: link.ownerDid ?? null,
      delegationExpiresAt: link.delegationExpiresAt ?? null,
      delegationStatus: link.delegationExpiresAt ? null : link.delegationStatus ?? null,
      nodeCode: link.nodeCode ?? null,
      linkListener: "stopped"
    });
  }
}
async function renewLinkLanCert(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const raw = runNodeLinkTunnelCommand(binaryPath, ["node", "link", "renew"], paths, deps);
  const prevLink = readLocalNodeState(paths.stateFile)?.link;
  updateLinkState(
    paths,
    toStoredLinkState({
      ...raw,
      delegationCid: raw.delegationCid ?? prevLink?.delegationCid,
      ownerDid: raw.ownerDid ?? prevLink?.ownerDid,
      delegationExpiresAt: raw.delegationExpiresAt ?? prevLink?.delegationExpiresAt,
      delegationStatus: raw.delegationStatus ?? prevLink?.delegationStatus,
      nodeCode: raw.nodeCode ?? prevLink?.nodeCode
    })
  );
  if (options.restart !== false) {
    const restarted = await restartRunningNodeIfNeeded(paths, binaryPath, deps);
    if (restarted) {
      const refreshed = runNodeLinkTunnelCommand(binaryPath, ["node", "link", "status"], paths, deps);
      return toLinkStatusResult(refreshed);
    }
  }
  return toLinkStatusResult(raw);
}
async function enableTinyCloudLinkRemote(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const existingState = readLocalNodeState(paths.stateFile);
  if (existingState?.remote && existingState.remote.provider !== "tinycloud-link") {
    await disableRemoteAccess({ paths, deps });
  }
  const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
  const port = validateLocalPort(options.port ?? existingState?.port ?? NODE_SERVICE_DEFAULT_PORT);
  const target = `http://127.0.0.1:${port}`;
  const linkName = validateOptionalLinkName(options.linkName);
  const serviceUrl = validateOptionalServiceUrl(options.serviceUrl);
  const rawDays = options.linkDays ?? options.days;
  const days = rawDays !== void 0 ? validateLinkDays(rawDays) : void 0;
  const authResult = await ensureTinyCloudLinkApproval({
    linkName,
    serviceUrl,
    days,
    noOpen: options.noOpen,
    timeoutSecs: options.timeoutSecs,
    nodeBin: binaryPath,
    paths,
    deps
  });
  const linkResult = await enableLinkLanHttps({
    name: linkName,
    serviceUrl,
    bind: options.bind,
    nodeBin: binaryPath,
    restart: false,
    skipAuth: true,
    paths,
    deps
  });
  const tunnelArgs = ["node", "tunnel", "enable"];
  if (serviceUrl) tunnelArgs.push("--service-url", serviceUrl);
  let tunnelReport = runNodeLinkTunnelCommand(binaryPath, tunnelArgs, paths, deps);
  const remoteUrl = tunnelReport.remoteUrl ?? (linkResult.linkName ? `https://${linkResult.linkName}.tinycloud.link` : "");
  const delegation = buildDelegationMetadata({
    delegationCid: tunnelReport.delegationCid ?? linkResult.delegationCid ?? authResult.delegationCid,
    ownerDid: tunnelReport.ownerDid ?? linkResult.ownerDid ?? authResult.ownerDid,
    delegationExpiresAt: tunnelReport.delegationExpiresAt ?? linkResult.delegationExpiresAt ?? authResult.delegationExpiresAt,
    delegationStatus: tunnelReport.delegationStatus ?? linkResult.delegationStatus ?? authResult.delegationStatus,
    delegationDaysRemaining: tunnelReport.delegationDaysRemaining ?? linkResult.delegationDaysRemaining ?? authResult.delegationDaysRemaining,
    nodeCode: tunnelReport.nodeCode ?? linkResult.nodeCode ?? authResult.nodeCode
  });
  const remoteRecord = {
    provider: "tinycloud-link",
    mode: "tinycloud-link",
    url: remoteUrl,
    target,
    ...linkResult.linkName ? { linkName: linkResult.linkName } : {},
    ...linkResult.localUrl ? { lanUrl: linkResult.localUrl } : {},
    ...linkResult.certNotAfter ? { certNotAfter: linkResult.certNotAfter } : {},
    ...serviceUrl ?? linkResult.serviceUrl ? { serviceUrl: serviceUrl ?? linkResult.serviceUrl ?? void 0 } : {},
    ...linkResult.bind ? { bind: linkResult.bind } : {},
    ...delegation.delegationCid ? { delegationCid: delegation.delegationCid } : {},
    ...delegation.ownerDid ? { ownerDid: delegation.ownerDid } : {},
    ...delegation.delegationExpiresAt ? { delegationExpiresAt: delegation.delegationExpiresAt } : {},
    ...delegation.delegationStatus ? { delegationStatus: delegation.delegationStatus } : {},
    ...delegation.nodeCode ? { nodeCode: delegation.nodeCode } : {},
    enabledAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const updatedLinkState = {
    enabled: linkResult.enabled,
    ...linkResult.linkName ? { linkName: linkResult.linkName } : {},
    ...linkResult.localUrl ? { localUrl: linkResult.localUrl } : {},
    ...linkResult.certNotAfter ? { certNotAfter: linkResult.certNotAfter } : {},
    ...linkResult.serviceUrl ? { serviceUrl: linkResult.serviceUrl } : {},
    ...linkResult.bind ? { bind: linkResult.bind } : {},
    ...delegation.delegationCid ? { delegationCid: delegation.delegationCid } : {},
    ...delegation.ownerDid ? { ownerDid: delegation.ownerDid } : {},
    ...delegation.delegationExpiresAt ? { delegationExpiresAt: delegation.delegationExpiresAt } : {},
    ...delegation.delegationStatus ? { delegationStatus: delegation.delegationStatus } : {},
    ...delegation.nodeCode ? { nodeCode: delegation.nodeCode } : {},
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  updateRemoteState(paths, remoteRecord, updatedLinkState);
  const restarted = await restartRunningNodeIfNeeded(paths, binaryPath, deps);
  if (restarted) {
    const deadline = Date.now() + (deps.waitForTunnelMs ?? 3e3);
    for (; ; ) {
      tunnelReport = runNodeLinkTunnelCommand(binaryPath, ["node", "tunnel", "status"], paths, deps);
      if (tunnelReport.connected || Date.now() >= deadline) {
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  const finalDelegation = buildDelegationMetadata({
    delegationCid: tunnelReport.delegationCid ?? delegation.delegationCid,
    ownerDid: tunnelReport.ownerDid ?? delegation.ownerDid,
    delegationExpiresAt: tunnelReport.delegationExpiresAt ?? delegation.delegationExpiresAt,
    delegationStatus: tunnelReport.delegationStatus ?? delegation.delegationStatus,
    delegationDaysRemaining: tunnelReport.delegationDaysRemaining ?? delegation.delegationDaysRemaining,
    nodeCode: tunnelReport.nodeCode ?? delegation.nodeCode
  });
  return {
    enabled: true,
    active: Boolean(tunnelReport.connected),
    connected: Boolean(tunnelReport.connected),
    provider: "tinycloud-link",
    mode: "tinycloud-link",
    url: tunnelReport.remoteUrl ?? remoteUrl,
    target,
    lanUrl: linkResult.localUrl,
    linkName: linkResult.linkName,
    certNotAfter: linkResult.certNotAfter,
    serviceUrl: tunnelReport.serviceUrl ?? serviceUrl ?? linkResult.serviceUrl,
    lastError: tunnelReport.lastError ?? null,
    ...finalDelegation
  };
}
async function enableTailscaleRemote(options) {
  const deps = options.deps ?? {};
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const paths = options.paths ?? resolveLocalNodePaths();
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote && state.remote.provider !== "tailscale") {
    await disableRemoteAccess({ paths, deps });
  }
  const port = options.port ?? state?.port ?? NODE_SERVICE_DEFAULT_PORT;
  const target = `http://127.0.0.1:${port}`;
  const run = deps.run ?? defaultCommandRunner;
  const tsBin = findTailscaleBinary(platform, env);
  if (!tsBin) {
    throw new CLIError(
      "TAILSCALE_NOT_FOUND",
      "Tailscale CLI not found on this machine.",
      ExitCode.NOT_FOUND,
      { hint: "Install Tailscale (https://tailscale.com/download) and run `tailscale up` first." }
    );
  }
  const statusRes = run([tsBin, "status", "--json"]);
  if (statusRes.status !== 0) {
    throw new CLIError(
      "TAILSCALE_NOT_READY",
      `Tailscale is not ready: ${(statusRes.stderr || statusRes.stdout || `exit ${statusRes.status}`).trim()}`,
      ExitCode.ERROR,
      { hint: "Start Tailscale and authenticate with `tailscale up`." }
    );
  }
  let parsedStatus;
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
      { hint: "Run: tailscale up" }
    );
  }
  const rawDns = typeof parsedStatus.Self?.DNSName === "string" ? parsedStatus.Self.DNSName : "";
  const dnsName = rawDns.replace(/\.+$/, "");
  if (!dnsName) {
    throw new CLIError(
      "TAILSCALE_MAGICDNS_REQUIRED",
      "Tailscale Self.DNSName is empty; MagicDNS must be enabled to serve tailnet HTTPS.",
      ExitCode.ERROR,
      { hint: "Enable MagicDNS and HTTPS certificates in your Tailscale admin console DNS settings." }
    );
  }
  const certDomains = Array.isArray(parsedStatus.CertDomains) ? parsedStatus.CertDomains : [];
  if (certDomains.length === 0) {
    throw new CLIError(
      "TAILSCALE_HTTPS_REQUIRED",
      "Tailscale HTTPS certificates are not enabled on this tailnet.",
      ExitCode.ERROR,
      { hint: "Enable MagicDNS and HTTPS Certificates in Tailscale Admin -> DNS settings." }
    );
  }
  const serveRes = run([tsBin, "serve", "--bg", target]);
  if (serveRes.status !== 0) {
    const msg = (serveRes.stderr || serveRes.stdout || `exit ${serveRes.status}`).trim();
    if (/operator|permission|access denied/i.test(msg)) {
      throw new CLIError(
        "TAILSCALE_OPERATOR_REQUIRED",
        `Tailscale denied permission to configure serve: ${msg}`,
        ExitCode.PERMISSION_DENIED,
        { hint: `Run: sudo tailscale set --operator=${env.USER || "$USER"}` }
      );
    }
    throw new CLIError("TAILSCALE_SERVE_FAILED", `tailscale serve failed: ${msg}`, ExitCode.ERROR);
  }
  const serveStatusRes = run([tsBin, "serve", "status", "--json"]);
  if (serveStatusRes.status !== 0 || !parseTailscaleServeTargets(serveStatusRes.stdout ?? "").includes(`127.0.0.1:${port}`)) {
    throw new CLIError(
      "TAILSCALE_SERVE_FAILED",
      `tailscale serve status did not confirm proxy to ${target}.`,
      ExitCode.ERROR
    );
  }
  const url = `https://${dnsName}`;
  updateRemoteState(paths, {
    provider: "tailscale",
    mode: "tailscale-serve",
    url,
    target,
    enabledAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  return {
    enabled: true,
    active: true,
    provider: "tailscale",
    mode: "tailscale-serve",
    url,
    target
  };
}
async function enableCloudflareRemote(options) {
  const deps = options.deps ?? {};
  const env = deps.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths();
  const state = readLocalNodeState(paths.stateFile);
  if (state?.remote && state.remote.provider !== "cloudflare") {
    await disableRemoteAccess({ paths, deps });
  }
  const port = validateLocalPort(options.port ?? state?.port ?? NODE_SERVICE_DEFAULT_PORT);
  const target = `http://127.0.0.1:${port}`;
  const run = deps.run ?? defaultCommandRunner;
  if (options.tunnelName) {
    const tunnelName = assertCleanValue(options.tunnelName, "--tunnel-name");
    const yaml = renderCloudflaredConfigYaml({
      tunnelName,
      hostname: options.hostname,
      port
    });
    const cfBin2 = findCloudflaredBinary(env);
    if (!cfBin2) {
      throw new CLIError(
        "CLOUDFLARED_NOT_FOUND",
        "cloudflared CLI is not installed on this machine.",
        ExitCode.NOT_FOUND,
        {
          hint: "Install cloudflared first (macOS: `brew install cloudflared`; Linux: install from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)."
        }
      );
    }
    const infoRes = run([cfBin2, "tunnel", "info", tunnelName]);
    if (infoRes.status !== 0) {
      throw new CLIError(
        "CLOUDFLARE_TUNNEL_NOT_FOUND",
        `Cloudflare tunnel "${tunnelName}" was not found or cloudflared is not logged in.`,
        ExitCode.NOT_FOUND,
        { hint: `Run: cloudflared tunnel login && cloudflared tunnel create ${tunnelName}` }
      );
    }
    stopRemotePid(paths.remotePidFile, deps);
    ensurePrivateLogFile(paths.logsDir, paths.remoteLog, paths.osHome);
    assertNoSymlinkPath(paths.remoteDir, paths.root);
    assertNoSymlinkPath(paths.cloudflaredConfig, paths.remoteDir);
    writePrivateFileAtomic(paths.cloudflaredConfig, yaml, 384);
    const spawnCf2 = deps.spawnCloudflared ?? defaultSpawnCloudflared;
    const { pid: pid2 } = spawnCf2({
      binaryPath: cfBin2,
      args: ["tunnel", "--no-autoupdate", "--config", paths.cloudflaredConfig, "run", tunnelName],
      cwd: paths.remoteDir,
      logFile: paths.remoteLog
    });
    if (typeof pid2 === "number" && Number.isInteger(pid2) && pid2 > 0) {
      writePrivateFileAtomic(
        paths.remotePidFile,
        JSON.stringify({ pid: pid2, startedAt: (/* @__PURE__ */ new Date()).toISOString(), provider: "cloudflare", mode: "cloudflared-named" }, null, 2) + "\n",
        384
      );
    }
    const url2 = options.hostname ? `https://${options.hostname}` : `tunnel://${tunnelName}`;
    updateRemoteState(paths, {
      provider: "cloudflare",
      mode: "cloudflared-named",
      url: url2,
      target,
      tunnelName,
      ...options.hostname ? { hostname: options.hostname } : {},
      enabledAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    return {
      enabled: true,
      active: true,
      provider: "cloudflare",
      mode: "cloudflared-named",
      url: url2,
      target,
      pid: pid2 ?? null
    };
  }
  const cfBin = findCloudflaredBinary(env);
  if (!cfBin) {
    throw new CLIError(
      "CLOUDFLARED_NOT_FOUND",
      "cloudflared CLI is not installed on this machine.",
      ExitCode.NOT_FOUND,
      {
        hint: "Install cloudflared first (macOS: `brew install cloudflared`; Linux: install from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)."
      }
    );
  }
  stopRemotePid(paths.remotePidFile, deps);
  ensurePrivateLogFile(paths.logsDir, paths.remoteLog, paths.osHome);
  const startOffset = existsSync3(paths.remoteLog) ? statSync2(paths.remoteLog).size : 0;
  const isAlive = deps.isPidAlive ?? defaultIsPidAlive;
  const spawnCf = deps.spawnCloudflared ?? defaultSpawnCloudflared;
  const { pid } = spawnCf({
    binaryPath: cfBin,
    args: ["tunnel", "--no-autoupdate", "--url", target],
    cwd: paths.remoteDir,
    logFile: paths.remoteLog
  });
  if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) {
    writePrivateFileAtomic(
      paths.remotePidFile,
      JSON.stringify({ pid, startedAt: (/* @__PURE__ */ new Date()).toISOString(), provider: "cloudflare", mode: "cloudflared-quick" }, null, 2) + "\n",
      384
    );
  }
  const deadline = Date.now() + (deps.quickTunnelTimeoutMs ?? 2e4);
  let url = null;
  while (Date.now() < deadline) {
    try {
      const raw = readFileSync3(paths.remoteLog);
      const slice = raw.length < startOffset ? raw : raw.subarray(startOffset);
      const match = TRYCLOUDFLARE_URL_RE.exec(slice.toString("utf8"));
      if (match) {
        url = match[0];
        break;
      }
    } catch {
    }
    if (typeof pid === "number" && Number.isInteger(pid) && pid > 0 && !isAlive(pid)) {
      stopRemotePid(paths.remotePidFile, deps);
      throw new CLIError(
        "CLOUDFLARE_QUICK_TUNNEL_FAILED",
        "cloudflared quick tunnel exited before emitting a https://<slug>.trycloudflare.com URL.",
        ExitCode.NODE_ERROR
      );
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!url) {
    stopRemotePid(paths.remotePidFile, deps);
    throw new CLIError(
      "CLOUDFLARE_QUICK_TUNNEL_TIMEOUT",
      "cloudflared quick tunnel did not emit a https://<slug>.trycloudflare.com URL in time.",
      ExitCode.NODE_ERROR
    );
  }
  updateRemoteState(paths, {
    provider: "cloudflare",
    mode: "cloudflared-quick",
    url,
    target,
    enabledAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  return {
    enabled: true,
    active: true,
    provider: "cloudflare",
    mode: "cloudflared-quick",
    url,
    target,
    pid: pid ?? null,
    warning: "Quick tunnel URLs are ephemeral and change on restart. Protect this URL behind Cloudflare Access or a named tunnel."
  };
}
async function enableRemoteAccess(options) {
  const provider = normalizeRemoteProvider(options.provider);
  if (provider === "tailscale") {
    return enableTailscaleRemote(options);
  }
  if (provider === "cloudflare") {
    return enableCloudflareRemote(options);
  }
  return enableTinyCloudLinkRemote(options);
}
async function disableRemoteAccess(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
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
  } else if (state?.remote?.provider === "tinycloud-link") {
    if (existsSync3(paths.configFile) && existsSync3(paths.envFile)) {
      const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
      runNodeLinkTunnelCommand(binaryPath, ["node", "tunnel", "disable"], paths, deps);
      updateRemoteState(paths, null);
      await restartRunningNodeIfNeeded(paths, binaryPath, deps);
      return {
        enabled: false,
        active: false,
        provider: null,
        mode: null,
        url: null,
        target: null
      };
    }
  }
  updateRemoteState(paths, null);
  return {
    enabled: false,
    active: false,
    provider: null,
    mode: null,
    url: null,
    target: null
  };
}
async function getRemoteAccessStatus(options = {}) {
  const deps = options.deps ?? {};
  const paths = options.paths ?? resolveLocalNodePaths({ homeDir: deps.serviceDeps?.homeDir });
  const state = readLocalNodeState(paths.stateFile);
  const remote = state?.remote;
  if (!remote) {
    return {
      enabled: false,
      active: false,
      provider: null,
      mode: null,
      url: null,
      target: null
    };
  }
  const run = deps.run ?? defaultCommandRunner;
  const platform = deps.platform ?? (process.platform === "darwin" ? "darwin" : "linux");
  const env = deps.env ?? process.env;
  if (remote.provider === "tinycloud-link") {
    let connected = false;
    let remoteUrl = remote.url;
    let serviceUrl = remote.serviceUrl ?? null;
    let lastError = null;
    let tunnelReport;
    if (existsSync3(paths.configFile) && existsSync3(paths.envFile)) {
      try {
        const binaryPath = resolveNodeControlBinary(paths, deps, options.nodeBin);
        tunnelReport = runNodeLinkTunnelCommand(
          binaryPath,
          ["node", "tunnel", "status"],
          paths,
          deps
        );
        connected = Boolean(tunnelReport.connected);
        if (tunnelReport.remoteUrl) remoteUrl = tunnelReport.remoteUrl;
        if (tunnelReport.serviceUrl) serviceUrl = tunnelReport.serviceUrl;
        lastError = tunnelReport.lastError ?? null;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
    const storedExpiry = tunnelReport?.delegationExpiresAt ?? remote.delegationExpiresAt ?? state?.link?.delegationExpiresAt;
    const delegation = buildDelegationMetadata({
      delegationCid: tunnelReport?.delegationCid ?? remote.delegationCid ?? state?.link?.delegationCid,
      ownerDid: tunnelReport?.ownerDid ?? remote.ownerDid ?? state?.link?.ownerDid,
      delegationExpiresAt: storedExpiry,
      delegationStatus: tunnelReport?.delegationStatus ?? (storedExpiry ? null : remote.delegationStatus ?? state?.link?.delegationStatus),
      delegationDaysRemaining: tunnelReport?.delegationDaysRemaining,
      nodeCode: tunnelReport?.nodeCode ?? remote.nodeCode ?? state?.link?.nodeCode
    });
    return {
      enabled: true,
      active: connected,
      connected,
      provider: "tinycloud-link",
      mode: "tinycloud-link",
      url: remoteUrl,
      target: remote.target,
      lanUrl: remote.lanUrl ?? state?.link?.localUrl ?? null,
      linkName: remote.linkName ?? state?.link?.linkName ?? null,
      certNotAfter: remote.certNotAfter ?? state?.link?.certNotAfter ?? null,
      serviceUrl,
      lastError,
      ...delegation
    };
  }
  if (remote.provider === "tailscale") {
    const tsBin = findTailscaleBinary(platform, env);
    let active2 = false;
    if (tsBin) {
      const res = run([tsBin, "serve", "status", "--json"]);
      active2 = res.status === 0 && (res.stdout ?? "").includes(remote.target.replace(/^https?:\/\//, ""));
    }
    return {
      enabled: true,
      active: active2,
      provider: "tailscale",
      mode: remote.mode,
      url: remote.url,
      target: remote.target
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
    pid: active && pidRecord ? pidRecord.pid : null
  };
}

export {
  NODE_ARTIFACT_MAX_BYTES,
  NODE_BINARY_MAX_BYTES,
  NODE_SERVICE_DEFAULT_HOST,
  NODE_SERVICE_DEFAULT_PORT,
  nodeArchiveRoot,
  NODE_BINARY_NAME,
  nodeArchiveMemberCandidates,
  loadNodeRelease,
  resolveNodeTarget,
  resolveLocalNodePaths,
  ensureLocalNodeDirs,
  isExecutableFile,
  findNodeBinary,
  writePrivateFileAtomic,
  ensureNodeSecretEnv,
  validateLocalPort,
  writeNodeConfig,
  readLocalNodeState,
  writeLocalNodeState,
  probeNodeHealthAndInfo,
  waitForNodeReady,
  measureNodeStorage,
  inspectConnectedClients,
  installLocalNodeService,
  getLocalNodeServiceStatus,
  startLocalNodeService,
  stopLocalNodeService,
  restartLocalNodeService,
  uninstallLocalNodeService,
  readLocalNodeLogs,
  DEFAULT_LINK_DAYS,
  MIN_LINK_DAYS,
  MAX_LINK_DAYS,
  normalizeRemoteProvider,
  validateLinkDays,
  authLinkAccess,
  revokeLinkAccess,
  enableLinkLanHttps,
  disableLinkLanHttps,
  getLinkLanStatus,
  renewLinkLanCert,
  enableRemoteAccess,
  disableRemoteAccess,
  getRemoteAccessStatus
};
//# sourceMappingURL=chunk-S3KZJMH6.js.map