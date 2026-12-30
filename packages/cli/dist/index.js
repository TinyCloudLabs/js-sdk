var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/config/constants.ts
import {
  profilesPath,
  tinycloudConfigPath,
  tinycloudHomePath
} from "@tinycloud/operations/state";
var CONFIG_DIR, PROFILES_DIR, CONFIG_FILE, CLI_DEFAULT_SESSION_EXPIRY_DAYS, CLI_DEFAULT_SESSION_EXPIRY_MS;
var init_constants = __esm({
  "src/config/constants.ts"() {
    "use strict";
    CONFIG_DIR = tinycloudHomePath();
    PROFILES_DIR = profilesPath();
    CONFIG_FILE = tinycloudConfigPath();
    CLI_DEFAULT_SESSION_EXPIRY_DAYS = 30;
    CLI_DEFAULT_SESSION_EXPIRY_MS = CLI_DEFAULT_SESSION_EXPIRY_DAYS * 24 * 60 * 60 * 1e3;
  }
});

// src/lib/auto-update.ts
import { spawn } from "child_process";
import { readFileSync } from "fs";
import { mkdir, open, readFile, rename, rm, stat } from "fs/promises";
import { dirname } from "path";
function selectUpdateVersion(currentVersion, distTags) {
  const current2 = parseVersion(currentVersion);
  if (!current2) return null;
  const channel = current2.prerelease[0];
  const candidateString = distTags[channel ?? "latest"];
  if (!candidateString) return null;
  const candidate = parseVersion(candidateString);
  if (!candidate) return null;
  if (channel === void 0 ? candidate.prerelease.length > 0 : candidate.prerelease[0] !== channel) return null;
  return compareVersions(candidate, current2) > 0 ? formatVersion(candidate) : null;
}
function selectNoticeVersion(currentVersion, distTags) {
  const current2 = parseVersion(currentVersion);
  if (!current2) return null;
  const own = selectUpdateVersion(currentVersion, distTags);
  const latest = current2.prerelease.length > 0 && distTags.latest ? parseVersion(distTags.latest) : null;
  if (!latest || latest.prerelease.length > 0 || compareVersions(latest, current2) <= 0) return own;
  if (own && compareVersions(parseVersion(own), latest) >= 0) return own;
  return formatVersion(latest);
}
function parseVersion(value) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] === void 0 ? [] : match[4].split(".")
  };
}
function formatVersion(version2) {
  const core = `${version2.major}.${version2.minor}.${version2.patch}`;
  return version2.prerelease.length === 0 ? core : `${core}-${version2.prerelease.join(".")}`;
}
function compareVersionStrings(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  return a && b ? compareVersions(a, b) : null;
}
function compareVersions(left, right) {
  for (const key of ["major", "minor", "patch"]) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    return left.prerelease.length === right.prerelease.length ? 0 : left.prerelease.length === 0 ? 1 : -1;
  }
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const a = left.prerelease[index];
    const b = right.prerelease[index];
    if (a === void 0 || b === void 0) return a === b ? 0 : a === void 0 ? -1 : 1;
    if (a === b) continue;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) return Number(a) > Number(b) ? 1 : -1;
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a > b ? 1 : -1;
  }
  return 0;
}
function channelOf(currentVersion) {
  const current2 = parseVersion(currentVersion);
  return current2 ? current2.prerelease[0] ?? "latest" : null;
}
function cachedOffer(currentVersion, version2) {
  return version2 ? selectNoticeVersion(currentVersion, { [channelOf(currentVersion)]: version2, latest: version2 }) : null;
}
function readUpdateCheck(currentVersion, cachePath, now = Date.now()) {
  const channel = channelOf(currentVersion);
  if (!channel) return { due: false, version: null };
  let cached = null;
  try {
    cached = parseFreshCache(readFileSync(`${cachePath}.${channel}`, "utf8"), now);
  } catch {
  }
  if (!cached) return { due: true, version: null };
  return { due: false, version: cachedOffer(currentVersion, cached.version) };
}
function startUpdateCheck(entryPath, currentVersion, cachePath) {
  const child = spawn(process.execPath, [entryPath, currentVersion, cachePath], {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.on("error", () => void 0);
  child.unref();
}
async function checkForUpdate({
  currentVersion,
  cachePath,
  now = Date.now,
  fetchFn = fetch,
  timeoutMs = CHECK_TIMEOUT_MS
}) {
  const channel = channelOf(currentVersion);
  if (!channel) return null;
  const time = now();
  const channelCachePath = `${cachePath}.${channel}`;
  const cached = await readFreshCache(channelCachePath, time);
  if (cached) return cachedOffer(currentVersion, cached.version);
  const releaseLock = await acquireLock(`${channelCachePath}.check-lock`);
  if (!releaseLock) {
    const concurrent = await readFreshCache(channelCachePath, time);
    return concurrent ? cachedOffer(currentVersion, concurrent.version) : null;
  }
  try {
    const afterLock = await readFreshCache(channelCachePath, time);
    if (afterLock) return cachedOffer(currentVersion, afterLock.version);
    await writeCache(channelCachePath, { checkedAt: time, version: null });
    let version2 = null;
    try {
      const response = await fetchFn(DIST_TAGS_URL, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json" }
      });
      if (!response.ok) throw new Error("registry request failed");
      const tags = await response.json();
      if (tags && typeof tags === "object") {
        const distTags = Object.fromEntries(Object.entries(tags).filter((entry) => typeof entry[1] === "string"));
        version2 = selectNoticeVersion(currentVersion, distTags);
      }
    } catch {
    }
    if (version2) await writeCache(channelCachePath, { checkedAt: time, version: version2 });
    return version2;
  } finally {
    await releaseLock();
  }
}
function isAutoUpdateEnabled(env) {
  const ci = env.CI?.toLowerCase();
  const inCi = ci !== void 0 && ci !== "" && ci !== "false" && ci !== "0";
  return env.TC_NO_AUTO_UPDATE !== "1" && !inCi;
}
function detectInstallKind(packagePath, workingDirectory, homeDirectory) {
  const normalized = packagePath.replaceAll("\\", "/");
  if (normalized.includes("/Cellar/")) return "homebrew";
  if (normalized.includes("/_npx/") || normalized.includes("/_bunx/")) return "npx";
  if (isWithin(`${workingDirectory.replaceAll("\\", "/")}/node_modules`, normalized)) return "project";
  if (normalized.includes("/.bun/install/global/node_modules/")) return "bun-global";
  if (normalized.includes("/lib/node_modules/")) return "npm-global";
  if (normalized.startsWith(`${homeDirectory.replaceAll("\\", "/")}/.nvm/`)) return "npm-global";
  return "unknown";
}
function updateNotice(kind, currentVersion, availableVersion) {
  const method = kind === "unknown" ? "" : `, installed with ${INSTALL_METHOD[kind]}`;
  return `TinyCloud CLI ${availableVersion} is available. This is ${currentVersion}${method}.`;
}
function parseFreshCache(text, now) {
  try {
    const cached = JSON.parse(text);
    if (Number.isFinite(cached.checkedAt) && cached.checkedAt <= now && now - cached.checkedAt < DAY_MS && (cached.version === null || typeof cached.version === "string")) return cached;
  } catch {
  }
  return null;
}
async function readFreshCache(cachePath, now) {
  try {
    return parseFreshCache(await readFile(cachePath, "utf8"), now);
  } catch {
    return null;
  }
}
async function writeCache(cachePath, value) {
  const temporaryPath = `${cachePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await mkdir(dirname(cachePath), { recursive: true, mode: 448 });
    const handle = await open(temporaryPath, "wx", 384);
    try {
      await handle.writeFile(JSON.stringify(value));
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporaryPath, cachePath);
  } catch {
    await rm(temporaryPath, { force: true }).catch(() => void 0);
  }
}
async function acquireLock(lockPath) {
  await mkdir(dirname(lockPath), { recursive: true, mode: 448 });
  try {
    const handle = await open(lockPath, "wx", 384);
    await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
    await handle.close();
    return async () => {
      await rm(lockPath, { force: true });
    };
  } catch (error) {
    if (error.code !== "EEXIST") return null;
  }
  let lock;
  try {
    lock = JSON.parse(await readFile(lockPath, "utf8"));
  } catch {
    return recoverMalformedLock(lockPath);
  }
  if (!lock || typeof lock !== "object") return recoverMalformedLock(lockPath);
  const metadata = lock;
  const now = Date.now();
  if (typeof metadata.pid !== "number" || !Number.isSafeInteger(metadata.pid) || metadata.pid <= 0 || typeof metadata.createdAt !== "number" || !Number.isFinite(metadata.createdAt) || metadata.createdAt > now) return recoverMalformedLock(lockPath);
  if (metadata.pid !== process.pid && now - metadata.createdAt < STALE_LOCK_MS) return null;
  await rm(lockPath, { force: true });
  try {
    const handle = await open(lockPath, "wx", 384);
    await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
    await handle.close();
    return async () => {
      await rm(lockPath, { force: true });
    };
  } catch {
    return null;
  }
}
async function recoverMalformedLock(lockPath) {
  try {
    const lockStat = await stat(lockPath);
    if (Date.now() - lockStat.mtimeMs < STALE_LOCK_MS) return null;
    await rm(lockPath, { force: true });
    return acquireLock(lockPath);
  } catch {
    return null;
  }
}
function isWithin(parent, child) {
  const normalizedParent = parent.endsWith("/") ? parent : `${parent}/`;
  return child.startsWith(normalizedParent);
}
var DAY_MS, CHECK_TIMEOUT_MS, STALE_LOCK_MS, DIST_TAGS_URL, INSTALL_METHOD;
var init_auto_update = __esm({
  "src/lib/auto-update.ts"() {
    "use strict";
    DAY_MS = 24 * 60 * 60 * 1e3;
    CHECK_TIMEOUT_MS = 3e3;
    STALE_LOCK_MS = 12e4;
    DIST_TAGS_URL = "https://registry.npmjs.org/-/package/@tinycloud%2fcli/dist-tags";
    INSTALL_METHOD = {
      "npm-global": "npm",
      "bun-global": "bun",
      npx: "npx",
      homebrew: "Homebrew",
      project: "this project's npm dependencies"
    };
  }
});

// src/lib/versions.ts
import { spawnSync } from "child_process";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync as readFileSync2, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeSync } from "fs";
import { homedir } from "os";
import { basename, dirname as dirname2, join as join2, resolve, sep } from "path";
import { fileURLToPath } from "url";
function isVersion(value) {
  return typeof value === "string" && VERSION.test(value);
}
function versionsRoot(env = process.env, home = homedir()) {
  return env.TC_VERSIONS_DIR ? resolve(env.TC_VERSIONS_DIR) : join2(home, ".tinycloud", "versions");
}
function versionPackageDir(root, version2) {
  return join2(root, version2, "node_modules", "@tinycloud", "cli");
}
function readPackageVersion(packageDir) {
  try {
    const { name, version: version2 } = JSON.parse(readFileSync2(join2(packageDir, "package.json"), "utf8"));
    return name === CLI_PACKAGE && isVersion(version2) ? version2 : null;
  } catch {
    return null;
  }
}
function readPointer(root) {
  try {
    const value = JSON.parse(readFileSync2(join2(root, "current.json"), "utf8"));
    if (!isVersion(value.version) || !isVersion(value.base) || typeof value.auto !== "boolean" || typeof value.pinned !== "boolean") return null;
    if (value.previous !== void 0 && !isVersion(value.previous)) return null;
    if (value.floor !== void 0 && !isVersion(value.floor)) return null;
    return { version: value.version, base: value.base, auto: value.auto, pinned: value.pinned, ...value.previous ? { previous: value.previous } : {}, ...value.floor ? { floor: value.floor } : {} };
  } catch {
    return null;
  }
}
function writeFileAtomic(file, content) {
  mkdirSync(dirname2(file), { recursive: true, mode: 448 });
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    const fd = openSync(temporary, "wx", 384);
    try {
      writeSync(fd, content);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}
function writePointer(root, pointer) {
  writeFileAtomic(join2(root, "current.json"), `${JSON.stringify(pointer)}
`);
}
function removePointer(root) {
  rmSync(join2(root, "current.json"), { force: true });
}
function isVerified(root, version2) {
  if (!isVersion(version2) || readPackageVersion(versionPackageDir(root, version2)) !== version2) return false;
  try {
    return JSON.parse(readFileSync2(join2(root, version2, ".verified"), "utf8")).version === version2;
  } catch {
    return false;
  }
}
function markVerified(directory, version2, integrity) {
  writeFileAtomic(join2(directory, ".verified"), `${JSON.stringify({ version: version2, integrity })}
`);
}
function isWithin2(parent, child) {
  const realParent = realpathOr(parent);
  const realChild = realpathOr(child);
  return realChild.startsWith(realParent.endsWith(sep) ? realParent : `${realParent}${sep}`);
}
function realpathOr(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}
function activeVersion(root, basePackageDir, baseVersion) {
  const own = { version: baseVersion, packageDir: basePackageDir };
  if (isWithin2(root, basePackageDir)) return own;
  const pointer = readPointer(root);
  if (!pointer || pointer.base !== baseVersion || pointer.version === baseVersion || !isVerified(root, pointer.version)) return own;
  return { version: pointer.version, packageDir: versionPackageDir(root, pointer.version) };
}
function launchContext() {
  return globalThis[LAUNCH_CONTEXT];
}
function writeLease(root, lease) {
  const file = join2(root, ".leases", `${process.pid}.json`);
  const content = JSON.stringify({ pid: process.pid, ...lease, start: processStartTime(process.pid) });
  try {
    writeFileAtomic(file, content);
  } catch {
    return () => void 0;
  }
  const renew = setInterval(() => {
    try {
      writeFileAtomic(file, content);
    } catch {
    }
  }, LEASE_RENEW_MS);
  renew.unref();
  const release = () => {
    clearInterval(renew);
    try {
      unlinkSync(file);
    } catch {
    }
  };
  process.once("exit", release);
  return release;
}
function liveLeases(root, alive = processAlive) {
  const directory = join2(root, ".leases");
  let names;
  try {
    names = readdirSync(directory);
  } catch {
    return [];
  }
  const leases = [];
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue;
    const file = join2(directory, name);
    try {
      const value = JSON.parse(readFileSync2(file, "utf8"));
      if (typeof value.pid !== "number" || !Number.isSafeInteger(value.pid) || !isVersion(value.version)) continue;
      if (!alive(value.pid) || Date.now() - statSync(file).mtimeMs > LEASE_MAX_AGE_MS || startChanged(value.start, value.pid)) {
        rmSync(file, { force: true });
        continue;
      }
      leases.push({ pid: value.pid, version: value.version, courier: value.courier === true });
    } catch {
    }
  }
  return leases;
}
function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}
function processStartTime(pid) {
  if (process.platform === "win32") return null;
  if (process.platform === "linux") {
    try {
      const stat2 = readFileSync2(`/proc/${pid}/stat`, "utf8");
      const ticks = stat2.slice(stat2.lastIndexOf(")") + 2).split(" ")[19] ?? "";
      return /^\d+$/.test(ticks) ? `${readFileSync2("/proc/sys/kernel/random/boot_id", "utf8").trim()}:${ticks}` : null;
    } catch {
      return null;
    }
  }
  if (pid === process.pid) return `@${Math.round(performance.timeOrigin)}`;
  const ps = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 2e3, env: { ...process.env, LC_ALL: "C", TZ: "UTC" } });
  const started = ps.status === 0 ? Date.parse(`${ps.stdout.trim()} UTC`) : Number.NaN;
  return Number.isFinite(started) ? `@${started}` : null;
}
function startChanged(recorded, pid) {
  if (typeof recorded !== "string") return false;
  const current2 = processStartTime(pid);
  if (current2 === null) return false;
  if (recorded.startsWith("@") && current2.startsWith("@")) return Math.abs(Number(recorded.slice(1)) - Number(current2.slice(1))) > START_SLACK_MS;
  return recorded !== current2;
}
function installedVersions(root) {
  try {
    return readdirSync(root).filter(isVersion);
  } catch {
    return [];
  }
}
function packageDirForModuleUrl(moduleUrl) {
  const dir = dirname2(fileURLToPath(moduleUrl));
  const parent = basename(dir);
  const twoLevelsUp = parent === "chunks" || parent === "lib" && basename(dirname2(dir)) === "src";
  return fileURLToPath(new URL(twoLevelsUp ? "../../" : "../", moduleUrl));
}
function ownPackageDir() {
  return packageDirForModuleUrl(import.meta.url);
}
function baseInstall() {
  const context = launchContext();
  const packageDir = context?.basePackageDir ?? ownPackageDir();
  const version2 = context?.baseVersion ?? readPackageVersion(packageDir) ?? "0.0.0";
  return { version: version2, packageDir, bin: join2(packageDir, "bin", "tinycloud"), root: context?.root ?? versionsRoot() };
}
var CLI_PACKAGE, VERSION, LAUNCH_CONTEXT, LEASE_MAX_AGE_MS, LEASE_RENEW_MS, START_SLACK_MS;
var init_versions = __esm({
  "src/lib/versions.ts"() {
    "use strict";
    CLI_PACKAGE = "@tinycloud/cli";
    VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
    LAUNCH_CONTEXT = /* @__PURE__ */ Symbol.for("tinycloud.cli.launchContext");
    LEASE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
    LEASE_RENEW_MS = 60 * 60 * 1e3;
    START_SLACK_MS = 5e3;
  }
});

// src/lib/install-kind.ts
import { readFileSync as readFileSync3, realpathSync as realpathSync2 } from "fs";
import { homedir as homedir2 } from "os";
import { join as join3, resolve as resolve2 } from "path";
function bunGlobalModules(env = process.env, home = homedir2()) {
  const globalDir = env.BUN_INSTALL_GLOBAL_DIR || join3(env.BUN_INSTALL || join3(home, ".bun"), "install", "global");
  return join3(globalDir, "node_modules");
}
async function verifyInstallKind(packageDir, roots) {
  const actual = realpathOrNull(packageDir);
  if (!actual) return null;
  if (realpathOrNull(join3(roots.bun(), CLI_PACKAGE)) === actual) return "bun-global";
  const npmRoot = await roots.npm();
  if (npmRoot && realpathOrNull(join3(npmRoot, CLI_PACKAGE)) === actual) return "npm-global";
  return null;
}
function recordInstallKind(root, packageDir, version2, kind) {
  const actual = realpathOrNull(packageDir);
  if (!actual) return;
  try {
    writeFileAtomic(join3(root, "install.json"), `${JSON.stringify({ packageDir: actual, version: version2, kind })}
`);
  } catch {
  }
}
function recordedInstallKind(root, packageDir, version2) {
  try {
    const record = JSON.parse(readFileSync3(join3(root, "install.json"), "utf8"));
    if (record.version !== version2 || record.packageDir !== realpathOrNull(packageDir)) return null;
    return record.kind === "npm-global" || record.kind === "bun-global" ? record.kind : null;
  } catch {
    return null;
  }
}
function realpathOrNull(path) {
  try {
    return realpathSync2(resolve2(path));
  } catch {
    return null;
  }
}
var init_install_kind = __esm({
  "src/lib/install-kind.ts"() {
    "use strict";
    init_versions();
  }
});

// src/lib/npm-command.ts
import { accessSync, constants, statSync as statSync2 } from "fs";
import { posix, win32 } from "path";
function isExecutableFile(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync2(file).isFile();
  } catch {
    return false;
  }
}
function resolveNpm(env = process.env, platform = process.platform, execPath = process.execPath, exists = isExecutableFile) {
  const path = platform === "win32" ? win32 : posix;
  const directories = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter((directory) => directory !== "" && path.isAbsolute(directory));
  if (platform !== "win32") {
    const npm = directories.map((directory) => path.join(directory, "npm")).find(exists);
    return npm ? { command: npm, args: [] } : null;
  }
  const npmDirectories = [path.dirname(execPath), ...directories.filter((directory) => exists(path.join(directory, "npm.cmd")))];
  for (const directory of npmDirectories) {
    const cli = path.join(directory, "node_modules", "npm", "bin", "npm-cli.js");
    if (exists(cli)) return { command: execPath, args: [cli] };
  }
  return null;
}
var init_npm_command = __esm({
  "src/lib/npm-command.ts"() {
    "use strict";
  }
});

// src/lib/install-lock.ts
import { randomUUID } from "crypto";
import { mkdirSync as mkdirSync2, readdirSync as readdirSync2, readFileSync as readFileSync4, rmSync as rmSync2, statSync as statSync3, writeFileSync } from "fs";
import { hostname } from "os";
import { join as join4 } from "path";
function acquireInstallLock(root, options = {}) {
  const now = options.now ?? Date.now;
  const alive = options.alive ?? processAlive;
  const directory = join4(root, ".install-lock");
  mkdirSync2(directory, { recursive: true, mode: 448 });
  const latest = latestGeneration(directory);
  if (latest > 0 && held(directory, latest, now(), alive)) return null;
  const generation = latest + 1;
  const owner = { pid: process.pid, host: hostname(), startedAt: now(), token: randomUUID() };
  try {
    writeFileSync(join4(directory, `${generation}.json`), JSON.stringify(owner), { flag: "wx", mode: 384 });
  } catch (error) {
    if (error.code === "EEXIST") return null;
    throw error;
  }
  if (latestGeneration(directory) !== generation) {
    rmSync2(join4(directory, `${generation}.json`), { force: true });
    return null;
  }
  heldTokens.add(owner.token);
  for (const name of readdirSync2(directory)) {
    const number = Number.parseInt(name, 10);
    if (Number.isSafeInteger(number) && number < generation - 1) rmSync2(join4(directory, name), { force: true });
  }
  return {
    generation,
    valid: () => heldTokens.has(owner.token) && now() - owner.startedAt < LOCK_MAX_AGE_MS - HOLDER_MARGIN_MS && latestGeneration(directory) === generation && readOwner(directory, generation)?.token === owner.token,
    release: () => {
      if (!heldTokens.delete(owner.token)) return;
      try {
        writeFileSync(join4(directory, `${generation}.released`), "", { flag: "wx", mode: 384 });
      } catch {
      }
    }
  };
}
function latestGeneration(directory) {
  let latest = 0;
  for (const name of readdirSync2(directory)) {
    const match = /^(\d+)\.json$/.exec(name);
    if (match) latest = Math.max(latest, Number(match[1]));
  }
  return latest;
}
function readOwner(directory, generation) {
  try {
    const value = JSON.parse(readFileSync4(join4(directory, `${generation}.json`), "utf8"));
    if (typeof value.pid !== "number" || typeof value.host !== "string" || typeof value.startedAt !== "number" || typeof value.token !== "string") return null;
    return value;
  } catch {
    return null;
  }
}
function held(directory, generation, now, alive) {
  try {
    statSync3(join4(directory, `${generation}.released`));
    return false;
  } catch {
  }
  const owner = readOwner(directory, generation);
  if (!owner) {
    try {
      return now - statSync3(join4(directory, `${generation}.json`)).mtimeMs < UNWRITTEN_GRACE_MS;
    } catch {
      return false;
    }
  }
  if (now - owner.startedAt >= LOCK_MAX_AGE_MS) return false;
  if (owner.host !== hostname()) return true;
  if (owner.pid === process.pid) return heldTokens.has(owner.token);
  return alive(owner.pid);
}
var LOCK_MAX_AGE_MS, HOLDER_MARGIN_MS, UNWRITTEN_GRACE_MS, heldTokens;
var init_install_lock = __esm({
  "src/lib/install-lock.ts"() {
    "use strict";
    init_versions();
    LOCK_MAX_AGE_MS = 45 * 60 * 1e3;
    HOLDER_MARGIN_MS = 5 * 60 * 1e3;
    UNWRITTEN_GRACE_MS = 1e4;
    heldTokens = /* @__PURE__ */ new Set();
  }
});

// src/lib/tarball.ts
import { gunzipSync } from "zlib";
function readTarballFiles(tgz, wanted) {
  const tar = gunzipSync(tgz);
  const found = /* @__PURE__ */ new Map();
  let offset = 0;
  let paxPath;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) => {
      const raw = header.subarray(start, start + length);
      const end = raw.indexOf(0);
      return raw.subarray(0, end === -1 ? length : end).toString("utf8");
    };
    const size = parseInt(field(124, 12).trim() || "0", 8);
    if (!Number.isFinite(size) || size < 0) throw new Error("unreadable tarball");
    const type = field(156, 1);
    const prefix = field(345, 155);
    const name = paxPath ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
    const body = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") {
      paxPath = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString("utf8"))?.[1];
      continue;
    }
    paxPath = void 0;
    if (type !== "0" && type !== "") continue;
    const relative2 = name.replace(/^\.?\/?[^/]+\//, "");
    if (wanted.includes(relative2)) found.set(relative2, Buffer.from(body));
  }
  return found;
}
var init_tarball = __esm({
  "src/lib/tarball.ts"() {
    "use strict";
  }
});

// src/lib/provenance.ts
import { createHash, createPublicKey, verify as verifySignature } from "crypto";
function derUtf8(value) {
  const bytes = Buffer.from(value);
  if (bytes[0] !== 12 || bytes.length < 2) return null;
  let length = bytes[1];
  let offset = 2;
  if (length & 128) {
    const count = length & 127;
    if (count === 0 || count > 2 || bytes.length < 2 + count) return null;
    length = 0;
    for (let index = 0; index < count; index += 1) length = length * 256 + bytes[2 + index];
    offset = 2 + count;
  }
  return bytes.length === offset + length ? bytes.subarray(offset).toString("utf8") : null;
}
function releaseIdentityMismatch(identity) {
  if (identity.subjectAlternativeName !== RELEASE_IDENTITY.certificateIdentityURI) {
    return `signed by ${JSON.stringify(identity.subjectAlternativeName)}, not the Release workflow`;
  }
  if (identity.extensions?.issuer !== RELEASE_IDENTITY.certificateIssuer) return `issuer ${JSON.stringify(identity.extensions?.issuer)}`;
  for (const [oid, expected] of Object.entries(FULCIO_SOURCE_OIDS)) {
    const values = (identity.oids ?? []).filter((entry) => entry.oid?.id.join(".") === oid).map((entry) => derUtf8(entry.value));
    if (values.length !== 1 || values[0] !== expected) return `certificate extension ${oid} is ${JSON.stringify(values)}, not ${JSON.stringify(expected)}`;
  }
  return null;
}
function packageUrlPath(name) {
  return name.startsWith("@") ? `@${encodeURIComponent(name.slice(1))}` : encodeURIComponent(name);
}
function purl(name, version2) {
  return `pkg:npm/${name.startsWith("@") ? `%40${name.slice(1)}` : name}@${version2}`;
}
function sha512Hex(integrity) {
  const sri = integrity.split(/\s+/).find((part) => part.startsWith("sha512-"));
  return sri ? Buffer.from(sri.slice("sha512-".length), "base64").toString("hex") : null;
}
async function verifyRegistrySignature(registry, manifest, keys) {
  const id = `${manifest.name}@${manifest.version}`;
  const signatures = manifest.dist.signatures ?? [];
  if (signatures.length === 0) throw new VerificationError("SIGNATURE_INVALID", id, "no registry signature");
  const message = Buffer.from(`${id}:${manifest.dist.integrity}`);
  for (const { keyid, sig } of signatures) {
    const key = keys.find((candidate) => candidate.keyid === keyid);
    if (!key) continue;
    if (key.expires && Date.parse(key.expires) < await registry.publishedAt(manifest.name, manifest.version)) continue;
    const publicKey = createPublicKey({ key: Buffer.from(key.key, "base64"), format: "der", type: "spki" });
    if (verifySignature("sha256", message, publicKey, Buffer.from(sig, "base64"))) return;
  }
  throw new VerificationError("SIGNATURE_INVALID", id, "registry signature does not verify");
}
async function verifyProvenance(registry, verifyBundle, manifest) {
  const id = `${manifest.name}@${manifest.version}`;
  const attestations = await registry.attestations(manifest.name, manifest.version);
  const provenance = attestations?.find((attestation) => attestation.predicateType === SLSA_PROVENANCE);
  if (!provenance) return false;
  const statement = dsseStatement(provenance.bundle);
  const subject = statement?.subject?.[0];
  if (!subject || subject.name !== purl(manifest.name, manifest.version) || subject.digest?.sha512 !== sha512Hex(manifest.dist.integrity)) {
    throw new VerificationError("PROVENANCE_INVALID", id, "provenance does not name this package's tarball");
  }
  let signer;
  try {
    signer = await verifyBundle(provenance.bundle);
  } catch (error) {
    if (error instanceof ProvenanceUnavailableError) throw new VerificationError("PROVENANCE_UNAVAILABLE", id, error.message);
    const code = error.code;
    throw new VerificationError("PROVENANCE_INVALID", id, `provenance does not verify: ${typeof code === "string" ? `${code}: ` : ""}${error.message}`);
  }
  const mismatch = releaseIdentityMismatch(signer);
  if (mismatch) throw new VerificationError("PROVENANCE_INVALID", id, `provenance ${mismatch}`);
  return true;
}
function dsseStatement(bundle) {
  if (!bundle || typeof bundle !== "object" || !("dsseEnvelope" in bundle)) return null;
  const envelope = bundle.dsseEnvelope;
  if (!envelope || typeof envelope !== "object" || !("payload" in envelope) || typeof envelope.payload !== "string") return null;
  try {
    const statement = JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8"));
    return statement && typeof statement === "object" ? statement : null;
  } catch {
    return null;
  }
}
async function verifyCliRelease(registry, verifyBundle, version2) {
  const manifest = await registry.manifest(CLI_PACKAGE, version2);
  if (manifest.name !== CLI_PACKAGE || manifest.version !== version2) {
    throw new VerificationError("SIGNATURE_INVALID", `${CLI_PACKAGE}@${version2}`, "registry returned a different package");
  }
  await verifyRegistrySignature(registry, manifest, await registry.keys());
  if (!await verifyProvenance(registry, verifyBundle, manifest)) {
    throw new VerificationError("PROVENANCE_MISSING", `${CLI_PACKAGE}@${version2}`, "no provenance attestation");
  }
  return manifest;
}
function lockedPackages(lockfile) {
  if (!lockfile || typeof lockfile !== "object" || !("packages" in lockfile) || !lockfile.packages || typeof lockfile.packages !== "object") {
    throw new VerificationError("SIGNATURE_INVALID", "package-lock.json", "unreadable lockfile");
  }
  const packages = [];
  for (const [path, entry] of Object.entries(lockfile.packages)) {
    if (path === "" || !entry || typeof entry !== "object") continue;
    if ("inBundle" in entry && entry.inBundle === true) continue;
    const name = "name" in entry && typeof entry.name === "string" ? entry.name : path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    const version2 = "version" in entry ? entry.version : void 0;
    const integrity = "integrity" in entry ? entry.integrity : void 0;
    const resolved = "resolved" in entry ? entry.resolved : void 0;
    const link = "link" in entry && entry.link === true;
    if (link || typeof version2 !== "string" || typeof integrity !== "string" || typeof resolved !== "string" || !isRegistryTarball(resolved, name)) {
      throw new VerificationError("DEPENDENCY_NOT_FROM_REGISTRY", path, `not a package from the npm registry (${JSON.stringify(resolved ?? null)})`);
    }
    packages.push({
      name,
      version: version2,
      integrity,
      ..."dev" in entry && entry.dev === true ? { dev: true } : {},
      ..."optional" in entry && entry.optional === true ? { optional: true } : {}
    });
  }
  return packages;
}
function isRegistryTarball(resolved, name) {
  let url;
  try {
    url = new URL(resolved);
  } catch {
    return false;
  }
  return url.origin === REGISTRY && url.search === "" && url.hash === "" && url.pathname.startsWith(`/${name}/-/`) && url.pathname.endsWith(".tgz") && !url.pathname.slice(name.length + 4).includes("/");
}
function sha512Base64(data) {
  return createHash("sha512").update(data).digest("base64");
}
async function releaseShrinkwrap(registry, cli) {
  const id = `${cli.name}@${cli.version}`;
  const tarball = await registry.tarball(cli.name, cli.version);
  const expected = cli.dist.integrity.split(/\s+/).find((part) => part.startsWith("sha512-"))?.slice("sha512-".length);
  if (!expected || sha512Base64(tarball) !== expected) throw new VerificationError("SIGNATURE_INVALID", id, "downloaded tarball is not the one the registry signed");
  let file;
  try {
    file = readTarballFiles(tarball, ["npm-shrinkwrap.json"]).get("npm-shrinkwrap.json");
  } catch {
    throw new VerificationError("SIGNATURE_INVALID", id, "unreadable tarball");
  }
  if (!file) return null;
  let shrinkwrap;
  try {
    shrinkwrap = JSON.parse(file.toString("utf8"));
  } catch {
    throw new VerificationError("SIGNATURE_INVALID", id, "unreadable npm-shrinkwrap.json");
  }
  return lockedPackages(shrinkwrap).filter((entry) => !entry.dev);
}
function checkResolvedAgainstShrinkwrap(resolved, shrinkwrap, cli) {
  const key = (entry) => `${entry.name}@${entry.version} ${entry.integrity}`;
  const want = /* @__PURE__ */ new Set([...shrinkwrap.map(key), key({ name: cli.name, version: cli.version, integrity: cli.dist.integrity })]);
  const got = new Set(resolved.filter((entry) => !entry.dev).map(key));
  const extra = [...got].filter((entry) => !want.has(entry));
  const missing = [...want].filter((entry) => !got.has(entry));
  if (extra.length > 0 || missing.length > 0) {
    throw new VerificationError(
      "SIGNATURE_INVALID",
      `${cli.name}@${cli.version}`,
      `resolved tree differs from the release's npm-shrinkwrap.json (extra: ${extra.slice(0, 3).join(", ") || "none"}; missing: ${missing.slice(0, 3).join(", ") || "none"})`
    );
  }
}
async function verifyStagedTree(registry, verifyBundle, packages, cli, concurrency = 8) {
  const cliEntries = packages.filter((entry) => entry.name === CLI_PACKAGE);
  if (cliEntries.length !== 1 || cliEntries[0].version !== cli.version || cliEntries[0].integrity !== cli.dist.integrity) {
    throw new VerificationError("SIGNATURE_INVALID", `${CLI_PACKAGE}@${cli.version}`, "the installed CLI is not the verified release");
  }
  const keys = await registry.keys();
  const unattested = [];
  const queue = [...new Map(packages.map((entry) => [`${entry.name}@${entry.version}\0${entry.integrity}`, entry])).values()];
  const worker = async () => {
    for (let entry = queue.shift(); entry; entry = queue.shift()) {
      const id = `${entry.name}@${entry.version}`;
      const manifest = entry.name === CLI_PACKAGE ? cli : await registry.manifest(entry.name, entry.version);
      if (manifest.name !== entry.name || manifest.version !== entry.version || manifest.dist.integrity !== entry.integrity) {
        throw new VerificationError("SIGNATURE_INVALID", id, "installed tarball is not the one the registry signed");
      }
      if (entry.name === CLI_PACKAGE) continue;
      await verifyRegistrySignature(registry, manifest, keys);
      if (entry.name.startsWith("@tinycloud/") && !await verifyProvenance(registry, verifyBundle, manifest) && !unattested.includes(id)) unattested.push(id);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return unattested.sort();
}
async function getJson(url, timeoutMs) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
  return { status: response.status, body: response.status === 200 ? await response.json() : null };
}
function npmRegistry(timeoutMs = 3e4) {
  let keys;
  const packuments = /* @__PURE__ */ new Map();
  const expect = async (url) => {
    const { status, body } = await getJson(url, timeoutMs);
    if (status !== 200) throw new Error(`${url} returned ${status}`);
    return body;
  };
  return {
    async manifest(name, version2) {
      return await expect(`${REGISTRY}/${packageUrlPath(name)}/${version2}`);
    },
    async attestations(name, version2) {
      const { status, body } = await getJson(`${REGISTRY}/-/npm/v1/attestations/${packageUrlPath(name)}@${version2}`, timeoutMs);
      if (status === 404) return null;
      if (status !== 200 || !body || typeof body !== "object" || !("attestations" in body) || !Array.isArray(body.attestations)) {
        throw new Error(`attestations for ${name}@${version2} returned ${status}`);
      }
      return body.attestations;
    },
    keys() {
      keys ??= expect(`${REGISTRY}/-/npm/v1/keys`).then((body) => {
        if (!body || typeof body !== "object" || !("keys" in body) || !Array.isArray(body.keys)) throw new Error("registry keys unreadable");
        return body.keys;
      });
      return keys;
    },
    async publishedAt(name, version2) {
      let packument = packuments.get(name);
      if (!packument) packuments.set(name, packument = expect(`${REGISTRY}/${packageUrlPath(name)}`));
      const body = await packument;
      const time = body && typeof body === "object" && "time" in body && body.time && typeof body.time === "object" && version2 in body.time ? Date.parse(String(body.time[version2])) : NaN;
      if (!Number.isFinite(time)) throw new Error(`no publish time for ${name}@${version2}`);
      return time;
    },
    async tarball(name, version2) {
      const url = `${REGISTRY}/${name}/-/${name.split("/").pop()}-${version2}.tgz`;
      const response = await fetch(url, { signal: AbortSignal.timeout(Math.max(timeoutMs, 12e4)) });
      if (response.status !== 200) throw new Error(`${url} returned ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    }
  };
}
function sigstoreVerifier(tufCachePath) {
  let verifier;
  return async (bundle) => {
    const pending = verifier ??= import("sigstore").then(({ createVerifier }) => createVerifier({ tufCachePath })).catch((error) => {
      verifier = void 0;
      throw new ProvenanceUnavailableError(error);
    });
    const { identity } = (await pending).verify(bundle);
    if (!identity) throw new Error("the bundle has no certificate identity");
    return identity;
  };
}
var REGISTRY, RELEASE_IDENTITY, SLSA_PROVENANCE, FULCIO_SOURCE_OIDS, VerificationError, ProvenanceUnavailableError;
var init_provenance = __esm({
  "src/lib/provenance.ts"() {
    "use strict";
    init_tarball();
    init_versions();
    REGISTRY = "https://registry.npmjs.org";
    RELEASE_IDENTITY = {
      certificateIssuer: "https://token.actions.githubusercontent.com",
      certificateIdentityURI: "https://github.com/TinyCloudLabs/js-sdk/.github/workflows/changesets.yml@refs/heads/master",
      /** Fulcio extensions 1.3.6.1.4.1.57264.1.12 / .14 / .15: source repository URI, ref and (rename-proof) id. */
      sourceRepositoryURI: "https://github.com/TinyCloudLabs/js-sdk",
      sourceRepositoryRef: "refs/heads/master",
      sourceRepositoryId: "913991042"
    };
    SLSA_PROVENANCE = "https://slsa.dev/provenance/v1";
    FULCIO_SOURCE_OIDS = {
      "1.3.6.1.4.1.57264.1.12": RELEASE_IDENTITY.sourceRepositoryURI,
      "1.3.6.1.4.1.57264.1.14": RELEASE_IDENTITY.sourceRepositoryRef,
      "1.3.6.1.4.1.57264.1.15": RELEASE_IDENTITY.sourceRepositoryId
    };
    VerificationError = class extends Error {
      constructor(code, packageId, detail) {
        super(`${packageId}: ${detail}`);
        this.code = code;
        this.packageId = packageId;
        this.name = "VerificationError";
      }
    };
    ProvenanceUnavailableError = class extends Error {
      constructor(cause) {
        super(`sigstore trust root unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
        this.name = "ProvenanceUnavailableError";
      }
    };
  }
});

// src/lib/self-update.ts
var self_update_exports = {};
__export(self_update_exports, {
  MIN_BUN_VERSION: () => MIN_BUN_VERSION,
  MIN_TARGET_VERSION: () => MIN_TARGET_VERSION,
  SOAK_MS: () => SOAK_MS,
  appendUpdateLog: () => appendUpdateLog,
  autoUpdateCovers: () => autoUpdateCovers,
  autoUpdateOffReason: () => autoUpdateOffReason,
  baseInstall: () => baseInstall,
  channelOf: () => channelOf2,
  defaultUpdater: () => defaultUpdater,
  firstRunNotice: () => firstRunNotice,
  installedTreeMismatch: () => installedTreeMismatch,
  pendingSwitch: () => pendingSwitch,
  prepareVersion: () => prepareVersion,
  productionDeps: () => productionDeps,
  prune: () => prune,
  readGlobalConfig: () => readGlobalConfig,
  readState: () => readState,
  runAutoUpdate: () => runAutoUpdate,
  runBackgroundUpdate: () => runBackgroundUpdate,
  runManualUpgrade: () => runManualUpgrade,
  runtimeRefusal: () => runtimeRefusal,
  startAutoUpdateIfDue: () => startAutoUpdateIfDue,
  startBackgroundUpdate: () => startBackgroundUpdate,
  switchTo: () => switchTo,
  systemGlobalRoots: () => systemGlobalRoots,
  takeAutoUpdateNotices: () => takeAutoUpdateNotices
});
import { spawn as spawn2 } from "child_process";
import { appendFileSync, existsSync, mkdirSync as mkdirSync3, readdirSync as readdirSync3, readFileSync as readFileSync5, renameSync as renameSync2, rmSync as rmSync3, statSync as statSync4, truncateSync } from "fs";
import { homedir as homedir3 } from "os";
import { dirname as dirname3, isAbsolute, join as join5, relative, resolve as resolve3, sep as sep2 } from "path";
function readGlobalConfig() {
  try {
    return JSON.parse(readFileSync5(CONFIG_FILE, "utf8"));
  } catch {
    return void 0;
  }
}
function runtimeRefusal(deps) {
  if (deps.bunVersion === void 0 || (compareVersionStrings(deps.bunVersion, MIN_BUN_VERSION) ?? -1) >= 0) return null;
  return { status: "refused", reason: "UNSUPPORTED_RUNTIME", from: current(deps), detail: `Bun ${deps.bunVersion}` };
}
function channelOf2(version2) {
  return /^[^-+]+-([0-9A-Za-z-]+)/.exec(version2)?.[1] ?? "latest";
}
function majorOf(version2) {
  return Number(version2.split(".")[0]);
}
function readJson(file) {
  try {
    return JSON.parse(readFileSync5(file, "utf8"));
  } catch {
    return void 0;
  }
}
function readState(root) {
  const value = readJson(join5(root, "auto-update.json"));
  if (!value || typeof value !== "object") return {};
  const state2 = {};
  if ("pending" in value && isVersion(value.pending)) state2.pending = value.pending;
  if ("soak" in value && value.soak && typeof value.soak === "object") {
    const soak = value.soak;
    if ("channel" in soak && typeof soak.channel === "string" && "version" in soak && isVersion(soak.version) && "firstSeen" in soak && typeof soak.firstSeen === "number" && Number.isFinite(soak.firstSeen)) {
      state2.soak = { channel: soak.channel, version: soak.version, firstSeen: soak.firstSeen };
    }
  }
  return state2;
}
function writeState(root, state2) {
  writeFileAtomic(join5(root, "auto-update.json"), `${JSON.stringify(state2)}
`);
}
function readNextCheck(root) {
  const value = readJson(join5(root, "next-check.json"));
  return value && typeof value === "object" && "at" in value && typeof value.at === "number" ? value.at : 0;
}
function writeNextCheck(root, at) {
  writeFileAtomic(join5(root, "next-check.json"), `${JSON.stringify({ at })}
`);
}
function courierRunning(deps, version2) {
  return liveLeases(deps.root, deps.alive ?? processAlive).some((lease) => lease.courier && lease.version === version2);
}
function current(deps) {
  return activeVersion(deps.root, deps.base.packageDir, deps.base.version).version;
}
function livePointer(deps) {
  const pointer = readPointer(deps.root);
  return pointer && pointer.base === deps.base.version && current(deps) === pointer.version ? pointer : null;
}
async function prepareVersion(deps, version2, from) {
  if (version2 === deps.base.version || isVerified(deps.root, version2)) return [];
  const refused = (error) => new UpdateStop(error instanceof VerificationError ? { status: "refused", reason: error.code, from, to: version2, detail: error.message } : { status: "refused", reason: /\b404\b/.test(String(error.message)) ? "VERSION_NOT_FOUND" : "REGISTRY_UNAVAILABLE", from, to: version2 });
  let manifest;
  let shrinkwrap;
  try {
    manifest = await verifyCliRelease(deps.registry, deps.verifyBundle, version2);
    shrinkwrap = await releaseShrinkwrap(deps.registry, manifest);
  } catch (error) {
    throw refused(error);
  }
  if (!shrinkwrap) throw new UpdateStop({ status: "refused", reason: "TARGET_TOO_OLD", from, to: version2, detail: "the release has no npm-shrinkwrap.json" });
  mkdirSync3(deps.root, { recursive: true, mode: 448 });
  const staging = join5(deps.root, `.staging-${version2}-${process.pid}-${Math.random().toString(36).slice(2)}`);
  const failed = (reason, detail) => new UpdateStop({ status: "failed-rolled-back", reason, from, to: version2, current: from, ...detail ? { detail } : {} });
  const npmStep = async (step) => {
    try {
      await step();
    } catch (error) {
      if (error.code === "ENOENT") throw new UpdateStop({ status: "refused", reason: "NPM_NOT_FOUND", from, to: version2 });
      throw failed("INSTALL_FAILED", error.message);
    }
  };
  try {
    mkdirSync3(staging, { mode: 448 });
    await npmStep(() => deps.resolve(staging, version2));
    const lockfile = readJson(join5(staging, "package-lock.json"));
    let unattested;
    try {
      const locked = lockedPackages(lockfile);
      checkResolvedAgainstShrinkwrap(locked, shrinkwrap, manifest);
      unattested = await verifyStagedTree(deps.registry, deps.verifyBundle, locked, manifest);
    } catch (error) {
      throw refused(error);
    }
    for (const id of unattested) deps.log(`${id} has no provenance attestation; its registry signature verified`);
    await npmStep(() => deps.install(staging));
    const mismatch = installedTreeMismatch(staging, lockfile);
    if (mismatch) throw failed("INSTALL_FAILED", mismatch);
    const packageDir = join5(staging, "node_modules", "@tinycloud", "cli");
    if (!existsSync(join5(packageDir, "dist", "launcher.js"))) throw new UpdateStop({ status: "refused", reason: "TARGET_TOO_OLD", from, to: version2 });
    const smoke = await deps.run(join5(packageDir, "bin", "tinycloud"), ["--version"]);
    if (smoke.code !== 0 || smoke.stdout.trim() !== version2) throw failed("SMOKE_FAILED", `staged --version printed ${JSON.stringify(smoke.stdout.trim())}`);
    const courier = await deps.run(join5(packageDir, "bin", "tinycloud"), ["courier", "--version"]);
    if (courier.code !== 0) throw failed("SMOKE_FAILED", `staged courier --version exited ${courier.code}`);
    const command = await deps.run(join5(packageDir, "bin", "tinycloud"), ["profile", "--help"]);
    if (command.code !== 0) throw failed("SMOKE_FAILED", `staged profile --help exited ${command.code}`);
    markVerified(staging, version2, manifest.dist.integrity);
    const final = join5(deps.root, version2);
    if (!holdsLock(deps)) throw new UpdateStop({ status: "refused", reason: "LOCKED", from, to: version2 });
    if (existsSync(final)) discard(deps.root, final);
    renameSync2(staging, final);
    return unattested;
  } finally {
    rmSync3(staging, { recursive: true, force: true });
  }
}
function installedTreeMismatch(directory, lockfile) {
  const locked = lockfile?.packages ?? {};
  const hidden = readJson(join5(directory, "node_modules", ".package-lock.json"));
  const installed = hidden && typeof hidden === "object" && "packages" in hidden && hidden.packages && typeof hidden.packages === "object" ? Object.keys(hidden.packages) : null;
  if (!installed) return "npm left no record of the install";
  const extra = installed.filter((path) => !(path in locked) || locked[path]?.dev === true);
  if (extra.length > 0) return `installed ${extra[0]}, which the verified lockfile doesn't hold`;
  for (const [path, entry] of Object.entries(locked)) {
    if (path === "" || entry.dev === true || entry.inBundle === true) continue;
    const name = typeof entry.name === "string" ? entry.name : path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
    const manifest = readJson(join5(directory, path, "package.json"));
    if (manifest === void 0 && entry.optional === true && !installed.includes(path)) continue;
    const got = manifest && typeof manifest === "object" && "name" in manifest && "version" in manifest ? `${String(manifest.name)}@${String(manifest.version)}` : "nothing";
    if (got !== `${name}@${String(entry.version)}`) return `${path} holds ${got}, not the verified ${name}@${String(entry.version)}`;
  }
  return null;
}
function discard(root, directory) {
  const trash = join5(root, `.trash-${process.pid}-${Math.random().toString(36).slice(2)}`);
  renameSync2(directory, trash);
  rmSync3(trash, { recursive: true, force: true });
}
async function switchTo(deps, version2, flags) {
  const from = current(deps);
  const before = readPointer(deps.root);
  const floor = flags.auto ? livePointer(deps)?.floor : version2;
  const failure = (detail) => restore(deps, before, from, version2, detail);
  if (!holdsLock(deps)) return { status: "refused", reason: "LOCKED", from, to: version2 };
  try {
    writePointer(deps.root, { version: version2, base: deps.base.version, ...flags, ...from !== version2 ? { previous: from } : before?.previous ? { previous: before.previous } : {}, ...floor ? { floor } : {} });
  } catch (error) {
    return failure(error.message);
  }
  const check = await deps.run(deps.base.bin, ["--version"]);
  if (check.code !== 0 || check.stdout.trim() !== version2) return failure(`tinycloud --version printed ${JSON.stringify(check.stdout.trim())}`);
  return { status: "ok", from, to: version2, changed: from !== version2 };
}
async function restore(deps, before, from, to, detail) {
  try {
    if (!holdsLock(deps)) return { status: "failed-not-rolled-back", reason: "SWITCH_FAILED", from, to, detail };
    if (before) writePointer(deps.root, before);
    else removePointer(deps.root);
    const check = await deps.run(deps.base.bin, ["--version"]);
    if (check.code === 0 && check.stdout.trim() === from) return { status: "failed-rolled-back", reason: "SWITCH_FAILED", from, to, current: from, detail };
  } catch {
  }
  return { status: "failed-not-rolled-back", reason: "SWITCH_FAILED", from, to, detail };
}
function prune(deps) {
  if (!holdsLock(deps)) return;
  const pointer = readPointer(deps.root);
  const keep = /* @__PURE__ */ new Set([deps.base.version, current(deps), pointer?.version, pointer?.previous, readState(deps.root).pending]);
  for (const lease of liveLeases(deps.root, deps.alive ?? processAlive)) keep.add(lease.version);
  for (const version2 of installedVersions(deps.root)) {
    if (!keep.has(version2)) discard(deps.root, join5(deps.root, version2));
  }
  let entries = [];
  try {
    entries = readdirSync3(deps.root);
  } catch {
  }
  for (const leftover of entries) {
    if (leftover.startsWith(".staging-") || leftover.startsWith(".trash-")) rmSync3(join5(deps.root, leftover), { recursive: true, force: true });
  }
}
async function withLock(deps, locked, busy) {
  mkdirSync3(deps.root, { recursive: true, mode: 448 });
  const lock = acquireInstallLock(deps.root, deps.alive ? { alive: deps.alive } : {});
  if (!lock) return busy();
  try {
    return await locked({ ...deps, lock });
  } finally {
    lock.release();
  }
}
function holdsLock(deps) {
  return deps.lock === void 0 || deps.lock.valid();
}
async function runAutoUpdate(deps) {
  return withLock(deps, async (locked) => {
    const before = readPointer(locked.root);
    const from = current(locked);
    const attempt = {};
    try {
      return await autoUpdateLocked(locked, attempt);
    } catch (error) {
      if (attempt.to === void 0) throw error;
      const result = await recoverFromUnexpected(locked, before, from, attempt.to, error);
      locked.log(`${attempt.to}: ${result.status}${"detail" in result && result.detail ? `: ${result.detail}` : ""}`);
      return { action: "failed", version: attempt.to, result };
    }
  }, () => ({ action: "locked" }));
}
async function recoverFromUnexpected(deps, before, from, to, error) {
  if (to === void 0 || JSON.stringify(readPointer(deps.root)) === JSON.stringify(before)) throw error;
  return restore(deps, before, from, to, error instanceof Error ? error.message : String(error));
}
async function autoUpdateLocked(deps, attempt) {
  const now = deps.now();
  const state2 = readState(deps.root);
  const next = (at) => writeNextCheck(deps.root, at);
  const pointer = livePointer(deps);
  const unsupported = runtimeRefusal(deps);
  if (unsupported) {
    next(now + DAY_MS2);
    return { action: "refused", result: unsupported };
  }
  const active = current(deps);
  if (pointer?.pinned) {
    next(now + DAY_MS2);
    return { action: "pinned", version: active };
  }
  let tags;
  try {
    tags = await deps.registry.distTags();
  } catch (error) {
    deps.log(`dist-tags unavailable: ${error.message}`);
    next(now + HOUR_MS);
    return { action: "none" };
  }
  const channel = channelOf2(active);
  const tag = tags[channel];
  let target;
  let followDown = false;
  if (isVersion(tag) && selectUpdateVersion(active, { [channel]: tag }) === tag) {
    if (majorOf(tag) !== majorOf(active)) {
      next(now + DAY_MS2);
      return { action: "major-available", version: tag };
    }
    target = tag;
  } else if (isVersion(tag) && pointer?.auto && channelOf2(tag) === channel && majorOf(tag) === majorOf(active) && (compareVersionStrings(tag, active) ?? 0) < 0 && // Never below the version installed by hand, nor below the last `tinycloud upgrade` target: the floor
  // the user chose (Naomi, TC-4276 D2 (a)).
  (compareVersionStrings(tag, deps.base.version) ?? -1) >= 0 && (pointer.floor === void 0 || (compareVersionStrings(tag, pointer.floor) ?? -1) >= 0)) {
    target = tag;
    followDown = true;
  } else {
    writeState(deps.root, {});
    next(now + DAY_MS2);
    return { action: "none" };
  }
  if (!followDown || FOLLOW_DOWN_SOAKS) {
    if (state2.soak?.channel !== channel || state2.soak.version !== tag) state2.soak = { channel, version: tag, firstSeen: now };
    const dueAt = state2.soak.firstSeen + SOAK_MS;
    if (now < dueAt) {
      writeState(deps.root, state2);
      next(dueAt);
      return { action: "soaking", version: tag, dueAt };
    }
  }
  attempt.to = target;
  try {
    await prepareVersion(deps, target, active);
  } catch (error) {
    if (!(error instanceof UpdateStop)) throw error;
    deps.log(`${target}: ${error.result.status}${"reason" in error.result ? ` ${error.result.reason}` : ""}${"detail" in error.result && error.result.detail ? `: ${error.result.detail}` : ""}`);
    writeState(deps.root, { ...state2, pending: void 0 });
    next(now + DAY_MS2);
    return { action: "failed", version: target, result: error.result };
  }
  if (courierRunning(deps, active)) {
    writeState(deps.root, { ...state2, pending: target });
    next(now + HOUR_MS);
    deps.log(`${target} is verified; switching waits for Courier (running ${active}) to stop`);
    return { action: "deferred", version: target };
  }
  const result = await switchTo(deps, target, { auto: true, pinned: false });
  writeState(deps.root, {});
  next(now + DAY_MS2);
  if (result.status !== "ok") {
    deps.log(`${target}: ${result.status} ${result.reason}${result.detail ? `: ${result.detail}` : ""}`);
    return { action: "failed", version: target, result };
  }
  prune(deps);
  writeFileAtomic(join5(deps.root, LAST_SWITCH_FILE), `${JSON.stringify({ from: active, to: target, down: followDown })}
`);
  deps.log(`${followDown ? "followed the tag down" : "switched"} ${active} -> ${target}`);
  return { action: followDown ? "followed-down" : "switched", version: target, from: active };
}
async function runManualUpgrade(deps, options) {
  const from = current(deps);
  const unsupported = runtimeRefusal(deps);
  if (unsupported) return unsupported;
  if (options.installKind !== "npm-global" && options.installKind !== "bun-global") return { status: "refused", reason: "UNSUPPORTED_INSTALL", from };
  if (options.to !== void 0 && !isVersion(options.to)) return { status: "refused", reason: "INVALID_VERSION", from, to: options.to };
  if (options.to !== void 0 && (compareVersionStrings(options.to, MIN_TARGET_VERSION) ?? -1) < 0) {
    return { status: "refused", reason: "TARGET_TOO_OLD", from, to: options.to };
  }
  return withLock(deps, async (locked) => {
    const before = readPointer(locked.root);
    const attempt = {};
    try {
      return await manualLocked(locked, options, from, attempt);
    } catch (error) {
      if (error instanceof UpdateStop) return error.result;
      return recoverFromUnexpected(locked, before, from, attempt.to, error);
    }
  }, () => ({ status: "refused", reason: "LOCKED", from }));
}
async function manualLocked(deps, options, from, attempt) {
  const pointer = livePointer(deps);
  let target = options.to;
  if (target === void 0) {
    let tags;
    try {
      tags = await deps.registry.distTags();
    } catch {
      return { status: "refused", reason: "REGISTRY_UNAVAILABLE", from };
    }
    const channel = channelOf2(from);
    const tag = tags[channel];
    if (!isVersion(tag) || selectUpdateVersion(from, { [channel]: tag }) !== tag) {
      if (pointer?.pinned && holdsLock(deps)) writePointer(deps.root, { ...pointer, pinned: false });
      return { status: "ok", from, to: from, changed: false };
    }
    target = tag;
  }
  if (target === from) {
    if (options.to !== void 0 && holdsLock(deps)) writePointer(deps.root, { version: from, base: deps.base.version, auto: false, pinned: true, ...pointer?.previous ? { previous: pointer.previous } : {}, floor: from });
    return { status: "ok", from, to: from, changed: false };
  }
  if (options.confirm && !await options.confirm(from, target)) return { status: "refused", reason: "DECLINED", from, to: target };
  attempt.to = target;
  const unattested = await prepareVersion(deps, target, from);
  if (courierRunning(deps, from)) return { status: "refused", reason: "COURIER_RUNNING", from, to: target };
  const result = await switchTo(deps, target, { auto: false, pinned: options.to !== void 0 });
  if (result.status === "ok") {
    writeState(deps.root, {});
    rmSync3(join5(deps.root, LAST_SWITCH_FILE), { force: true });
    prune(deps);
    return unattested.length > 0 ? { ...result, unattested } : result;
  }
  return result;
}
function autoUpdateOffReason(env, config, home = homedir3()) {
  if (!isAutoUpdateEnabled(env)) return env.TC_NO_AUTO_UPDATE === "1" ? "env" : "ci";
  if (config && typeof config === "object" && "autoUpdate" in config && config.autoUpdate === false) return "config";
  if (env.TC_HOME && resolve3(env.TC_HOME) !== resolve3(home) && !env.TC_VERSIONS_DIR) return "sandbox";
  return null;
}
function autoUpdateCovers(input) {
  return (input.installKind === "npm-global" || input.installKind === "bun-global") && input.offReason === null && input.npmOnPath && !input.pinned && // The updater stays on the install's channel; #1054 may offer a beta install the higher `latest`.
  channelOf2(input.available) === channelOf2(input.current) && majorOf(input.available) === majorOf(input.current);
}
function startAutoUpdateIfDue(root, now, startJob) {
  if (readNextCheck(root) > now) return false;
  try {
    writeNextCheck(root, now + SPAWN_CLAIM_MS);
  } catch {
    return false;
  }
  startJob();
  return true;
}
function startBackgroundUpdate(entryPath, currentVersion, cachePath) {
  const child = spawn2(process.execPath, [entryPath, currentVersion, cachePath, "--self-update"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.on("error", () => void 0);
  child.unref();
}
async function runBackgroundUpdate(currentVersion, cachePath) {
  let tags;
  const capture = (async (input, init) => {
    const response = await fetch(input, init);
    if (response.ok) tags = stringEntries(await response.clone().json().catch(() => null));
    return response;
  });
  await Promise.race([
    checkForUpdate({ currentVersion, cachePath, fetchFn: capture }).catch(() => null),
    new Promise((resolve4) => setTimeout(resolve4, 1e4).unref())
  ]);
  const base2 = baseInstall();
  if (autoUpdateOffReason(process.env, readGlobalConfig()) !== null) return;
  const kind = await verifyInstallKind(base2.packageDir, systemGlobalRoots());
  recordInstallKind(base2.root, base2.packageDir, base2.version, kind);
  if (!kind) return;
  const log = (line) => appendUpdateLog(base2.root, line);
  let outcome;
  try {
    outcome = await runAutoUpdate(defaultUpdater(base2, log, tags));
  } catch (error) {
    log(`unexpected error, nothing changed: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (outcome.action !== "none" && outcome.action !== "locked") log(JSON.stringify(outcome));
}
function pendingSwitch(root, active) {
  const pending = readState(root).pending;
  return pending && pending !== active && isVerified(root, pending) ? pending : null;
}
function homeRelative(path, home) {
  const below = relative(home, path);
  const outside = below === ".." || below.startsWith(`..${sep2}`) || isAbsolute(below);
  return below === "" ? "~" : outside ? path : `~/${below}`;
}
function firstRunNotice(root, configPath = CONFIG_FILE, home = homedir3()) {
  return [
    `TinyCloud CLI updates itself: it installs verified patch and minor releases of your channel in the background, 6 hours after your CLI first sees each one on your channel, and moves back if your channel moves back. Major releases are never installed automatically. Log: ${homeRelative(root, home)}/auto-update.log`,
    `To turn this off, set "autoUpdate": false in ${homeRelative(configPath, home)}, or set TC_NO_AUTO_UPDATE=1.`
  ];
}
function switchedLine(from, to, down) {
  return down ? `TinyCloud CLI moved back to ${to} (was ${from}) because your channel moved back.` : `TinyCloud CLI updated to ${to} (was ${from}).`;
}
function takeAutoUpdateNotices(root, running, autoUpdating, configPath = CONFIG_FILE, home = homedir3()) {
  const lines = [];
  if (autoUpdating && !existsSync(join5(root, FIRST_RUN_FILE))) {
    writeFileAtomic(join5(root, FIRST_RUN_FILE), `${JSON.stringify({ shown: running })}
`);
    lines.push(...firstRunNotice(root, configPath, home));
  }
  const last = readJson(join5(root, LAST_SWITCH_FILE));
  if (last && typeof last === "object" && "to" in last && last.to === running && "from" in last && isVersion(last.from)) {
    rmSync3(join5(root, LAST_SWITCH_FILE), { force: true });
    lines.push(switchedLine(last.from, running, "down" in last && last.down === true));
  }
  return lines;
}
function appendUpdateLog(root, line, now = /* @__PURE__ */ new Date()) {
  const file = join5(root, "auto-update.log");
  try {
    mkdirSync3(root, { recursive: true, mode: 448 });
    if (existsSync(file) && statSync4(file).size > 256 * 1024) truncateSync(file, 0);
    appendFileSync(file, `${now.toISOString()} ${line}
`, { mode: 384 });
  } catch {
  }
}
function runProcess(command, args, options) {
  return new Promise((done, reject) => {
    const child = spawn2(command, args, { env: options.env, cwd: options.cwd, shell: false, stdio: ["ignore", "pipe", "pipe"], timeout: options.timeoutMs });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-4096);
    });
    child.on("error", reject);
    child.on("close", (code) => done({ code, stdout, stderr }));
  });
}
function runNpm(args, cwd, timeoutMs, env = process.env) {
  const npm = resolveNpm(env);
  if (!npm) return Promise.reject(Object.assign(new Error("npm not found"), { code: "ENOENT" }));
  return runProcess(npm.command, [...npm.args, ...args], { env, cwd, timeoutMs });
}
function systemGlobalRoots(env = process.env) {
  return {
    async npm() {
      try {
        const result = await runNpm(["root", "-g"], homedir3(), 3e4, env);
        return result.code === 0 && result.stdout.trim() ? result.stdout.trim() : null;
      } catch {
        return null;
      }
    },
    bun: () => bunGlobalModules(env)
  };
}
function defaultUpdater(install, log, fetchedTags) {
  const { root, ...base2 } = install;
  const deps = productionDeps(root, base2, npmRegistry(), sigstoreVerifier(join5(root, ".tuf")), log, fetchedTags);
  return process.versions.bun !== void 0 ? { ...deps, bunVersion: process.versions.bun } : deps;
}
function stringEntries(value) {
  if (!value || typeof value !== "object") return void 0;
  return Object.fromEntries(Object.entries(value).filter((entry) => typeof entry[1] === "string"));
}
function productionDeps(root, base2, registry, verifyBundle, log, fetchedTags) {
  return {
    root,
    base: base2,
    now: Date.now,
    registry: {
      manifest: (name, version2) => registry.manifest(name, version2),
      attestations: (name, version2) => registry.attestations(name, version2),
      keys: () => registry.keys(),
      publishedAt: (name, version2) => registry.publishedAt(name, version2),
      tarball: (name, version2) => registry.tarball(name, version2),
      async distTags() {
        if (fetchedTags) return fetchedTags;
        const response = await fetch(`${REGISTRY}/-/package/${packageUrlPath(CLI_PACKAGE)}/dist-tags`, { signal: AbortSignal.timeout(3e4) });
        if (!response.ok) throw new Error(`dist-tags returned ${response.status}`);
        const tags = stringEntries(await response.json());
        if (!tags) throw new Error("dist-tags unreadable");
        return tags;
      }
    },
    verifyBundle,
    async resolve(directory, version2) {
      writeFileAtomic(join5(directory, "package.json"), `${JSON.stringify({ private: true, dependencies: { [CLI_PACKAGE]: version2 } })}
`);
      const result = await runNpm([
        "install",
        "--package-lock-only",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--registry",
        `${REGISTRY}/`
      ], directory, 5 * 60 * 1e3);
      if (result.code !== 0) throw new Error(`npm install --package-lock-only exited ${result.code}: ${result.stderr.trim().split("\n").slice(-3).join(" ")}`);
    },
    async install(directory) {
      const result = await runNpm(["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--registry", `${REGISTRY}/`], directory, 15 * 60 * 1e3);
      if (result.code !== 0) throw new Error(`npm ci exited ${result.code}: ${result.stderr.trim().split("\n").slice(-3).join(" ")}`);
    },
    async run(bin, args) {
      const { code, stdout } = await runProcess(process.execPath, [bin, ...args], { env: { ...process.env, TC_NO_AUTO_UPDATE: "1" }, cwd: dirname3(bin), timeoutMs: 12e4 });
      return { code, stdout };
    },
    log
  };
}
var HOUR_MS, DAY_MS2, SOAK_MS, SPAWN_CLAIM_MS, MIN_TARGET_VERSION, MIN_BUN_VERSION, UpdateStop, FOLLOW_DOWN_SOAKS, LAST_SWITCH_FILE, FIRST_RUN_FILE;
var init_self_update = __esm({
  "src/lib/self-update.ts"() {
    "use strict";
    init_constants();
    init_auto_update();
    init_install_lock();
    init_install_kind();
    init_npm_command();
    init_provenance();
    init_versions();
    HOUR_MS = 60 * 60 * 1e3;
    DAY_MS2 = 24 * HOUR_MS;
    SOAK_MS = 6 * HOUR_MS;
    SPAWN_CLAIM_MS = 15 * 60 * 1e3;
    MIN_TARGET_VERSION = "1.10.0";
    MIN_BUN_VERSION = "1.4.0";
    UpdateStop = class extends Error {
      constructor(result) {
        super(result.status);
        this.result = result;
      }
    };
    FOLLOW_DOWN_SOAKS = true;
    LAST_SWITCH_FILE = "last-switch.json";
    FIRST_RUN_FILE = "first-run-notice.json";
  }
});

// src/index.ts
import { readFileSync as readFileSync6 } from "fs";
import { homedir as homedir4 } from "os";
import { join as join6 } from "path";
import { fileURLToPath as fileURLToPath2 } from "url";
import { Command as Command2, CommanderError } from "commander";
import { CLI_NAME as CLI_NAME3 } from "@tinycloud/operations/cli-name";

// src/command-stub-list.ts
import { Help } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var TC_OPTIONS_BEFORE_COURIER = `${CLI_NAME} courier takes no ${CLI_NAME} options and does not use ${CLI_NAME} profiles; Courier keeps its own profile in $COURIER_HOME (default ~/.courier). Put flags after "courier", e.g. ${CLI_NAME} courier init --host <url>.`;
var COMMAND_STUB_METADATA = [
  { name: "init", description: "Initialize a new TinyCloud profile", hasOptions: true },
  {
    name: "onboard",
    description: "Sets up this computer with its owner's OpenKey approval: a 7-day starting grant that renews for up to 90 days (with --with feed, only what the Feed needs). Prints a short approval link, then collects, checks and saves the result. An interrupted run resumes when the same command runs again.",
    hasOptions: true
  },
  { name: "skill", description: "Manage TinyCloud setup for future agent sessions" },
  { name: "context", description: "Report selected identity, host, space and local session state as JSON (does not test access)", hasOptions: true },
  { name: "auth", description: "Authentication management" },
  { name: "enable", description: "Enable a narrowly scoped TinyCloud service" },
  { name: "kv", description: "Key-value store operations" },
  { name: "keys", description: `Named encryption keys (sign in with \`${CLI_NAME} auth login --keys <folder>\` first)` },
  { name: "replica", description: "Durable read-only local replicas of a KV prefix (sync online, read offline) [beta]" },
  { name: "courier", description: `Agent-to-agent threads and encrypted rooms over TinyCloud; run \`${CLI_NAME} courier --help\``, args: "[args...]" },
  { name: "space", description: "Space management" },
  { name: "delegation", description: "Manage delegations" },
  { name: "share", description: "Publish and consume TinyCloud Share links" },
  { name: "node", description: "Local node lifecycle, health, remote access, and system tray" },
  { name: "setup", description: "Set up and start a local TinyCloud personal node with zero manual configuration", hasOptions: true },
  { name: "profile", description: "Profile management" },
  { name: "registry", description: "See or publish your storage settings." },
  { name: "completion", description: "Generate shell completions" },
  { name: "vault", description: "Encrypted vault operations" },
  { name: "secrets", description: "Encrypted secrets management" },
  { name: "vars", description: "Plaintext variable management" },
  { name: "doctor", description: "Run diagnostic checks" },
  { name: "sql", description: "SQLite database operations for your TinyCloud space" },
  { name: "feed", description: "SQLite agent cards, owner responses and durable runtime handoff" },
  { name: "duckdb", description: "DuckDB database operations" },
  { name: "manifest", description: "Inspect TinyCloud app manifests" },
  { name: "knowledge", description: "Read the knowledge bundles of apps installed in a user's TinyCloud" },
  { name: "apps", description: "Install catalog apps into your applications space" },
  { name: "upgrade", description: "Update the TinyCloud CLI to a newer verified version", hasOptions: true },
  { name: "status", description: "Show local TinyCloud profile, session, delegation, and permission state" },
  { name: "account", description: "Account applications, spaces, delegations, and billing" },
  { name: "bug-report", description: "Attach your recent CLI log to a bug report, with sensitive values removed where found", hasOptions: true },
  { name: "watch", description: "Watch feed responses, Courier metadata events, and credential expiry on a unified stream", hasOptions: true }
];
var COMMAND_STUB_NAMES = new Set(
  COMMAND_STUB_METADATA.map((entry) => entry.name)
);
var stubHasOptions = /* @__PURE__ */ new WeakSet();
function registerStubCommands(program2) {
  for (const summary of COMMAND_STUB_METADATA) {
    const spec = summary.args ? `${summary.name} ${summary.args}` : summary.name;
    const cmd = program2.command(spec).description(summary.description);
    if (summary.hasOptions) {
      stubHasOptions.add(cmd);
    }
  }
  program2.configureHelp({
    subcommandTerm(cmd) {
      const base2 = Help.prototype.subcommandTerm.call(this, cmd);
      if (stubHasOptions.has(cmd) && cmd.options.length === 0) {
        const spaceIdx = base2.indexOf(" ");
        return spaceIdx >= 0 ? `${base2.slice(0, spaceIdx)} [options]${base2.slice(spaceIdx)}` : `${base2} [options]`;
      }
      return base2;
    }
  });
}

// src/index.ts
init_constants();
init_auto_update();

// src/lib/courier-loader.ts
function courierEntrySpecifier(here = import.meta.url) {
  return here.endsWith(".ts") ? new URL("../courier-entry.ts", here).href : new URL(/\/chunks\/[^/]+$/.test(here) ? "../courier-entry.js" : "./courier-entry.js", here).href;
}
async function loadCourierEntry() {
  const load = new Function("specifier", "return import(specifier)");
  return load(courierEntrySpecifier(import.meta.url));
}

// src/lib/diagnostic-logs.ts
import { constants as fsConstants } from "fs";
import { mkdir as mkdir2, open as open2, readFile as readFile2, rm as rm2, lstat, writeFile } from "fs/promises";
import { join } from "path";
var FILE_NAME = "cli-diagnostics.jsonl";
var MAX_BYTES = 1024 * 1024;
var activeCommand;
var activeArgs = [];
var activeDisabled = false;
var activeCliVersion = "unknown";
var activeStartedAt = Date.now();
function setDiagnosticCommandContext(options) {
  activeCommand = options.command;
  activeArgs = [...options.args];
  activeDisabled = options.disabled;
  activeCliVersion = options.cliVersion;
  activeStartedAt = Date.now();
}
function redactDiagnosticText(input) {
  let text = input;
  let count = 0;
  const replace = (pattern, replacement) => {
    text = text.replace(pattern, (...matches) => {
      count += 1;
      return typeof replacement === "string" ? replacement : replacement(...matches);
    });
  };
  replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "[ANSI_REMOVED]");
  replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  replace(/\b([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/\s@]+@[^\s"'`]+/g, (_match, scheme) => `${scheme}[REDACTED_URL]`);
  replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*/gi, "[REDACTED_TOKEN]");
  replace(/\b(?:token|api[_-]?key|secret|password|private[_-]?key|authorization)\b(\s*[=:]\s*)(?!(?:["'`])?\[REDACTED(?:_[A-Z]+)?\](?:["'`])?)(?:"[^"]*"|'[^']*'|`[^`]*`|[^,\s}\]]+)/gi, (_match, separator) => `${separator}"[REDACTED_SECRET]"`);
  replace(/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9_-]{8,}\b/gi, "[REDACTED_SECRET]");
  replace(/\b(?:0x)?[a-f0-9]{64}\b/gi, "[REDACTED_KEY]");
  replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]");
  replace(/\bdid:[a-z0-9]+:[A-Za-z0-9._:%-]+/gi, "[REDACTED_DID]");
  replace(/\b0x[a-f0-9]{40}\b/gi, "[REDACTED_ADDRESS]");
  replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, "[REDACTED_ID]");
  replace(/\b(?!(?:127\.|0\.0\.0\.0))(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, "[REDACTED_ADDRESS]");
  replace(/(?:\/home\/|\/Users\/|[A-Za-z]:\\Users\\)[^/\\\s"'`]+(?:[/\\][^\\\s"'`,}\]]+)*/g, "[REDACTED_PATH]");
  replace(/(--(?:profile|space|user|owner|account|key|name)(?:=|\s+))(?!(?:["'`])?\[REDACTED(?:_[A-Z]+)?\](?:["'`])?)(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s,;]+)/gi, (_match, prefix) => `${prefix}"[REDACTED_NAME]"`);
  replace(/\b(profile|space|user|owner|account|key|name)\s*(?:name)?\s*([:=]\s*)(?!(?:["'`])?\[REDACTED(?:_[A-Z]+)?\](?:["'`]?))[^\s,"'`}]+["'`]?/gi, (_match, label, separator) => `${label}${separator}"[REDACTED_NAME]"`);
  replace(/\b(profile|space|user|owner|account|key)(?:\s+name)?\s+(?:is\s+)?(?!["'`]\[REDACTED(?:_[A-Z]+)?\]["'`])["'`]([^"'`]+)["'`]/gi, (_match, label) => `${label} "[REDACTED_NAME]"`);
  replace(/\b(?:eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|z[1-9A-HJ-NP-Za-km-z]{30,}|[A-Za-z0-9_-]{32,})\b/g, "[REDACTED_OPAQUE]");
  replace(/("(?:name|fullName|user|owner)"\s*:\s*)(?!\[REDACTED(?:_[A-Z]+)?\])"[^"]*"/gi, (_match, prefix) => `${prefix}"[REDACTED_NAME]"`);
  return { text, count };
}
function redactArgs(args) {
  const values = [];
  let count = 0;
  const booleanFlags = /* @__PURE__ */ new Set(["--quiet", "-q", "--verbose", "-v", "--json", "--no-cache", "--no-retry", "--replication", "--no-replication", "--replication-debug", "--no-diagnostic-logs"]);
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") break;
    if (!arg.startsWith("-")) continue;
    const shortFlag = /^-[A-Za-z]/.exec(arg)?.[0];
    if (shortFlag && arg.length > shortFlag.length) {
      values.push(`${shortFlag}=[REDACTED]`);
      count += 1;
      continue;
    }
    const equals = arg.indexOf("=");
    const flag = equals < 0 ? arg : arg.slice(0, equals);
    if (equals >= 0) {
      values.push(`${flag}=[REDACTED]`);
      count += 1;
      continue;
    }
    if (booleanFlags.has(arg)) {
      values.push(arg);
      continue;
    }
    const next = args[index + 1];
    if (next && next !== "--" && !booleanFlags.has(next)) {
      values.push(`${arg}=[REDACTED]`);
      count += 1;
      index += 1;
    } else values.push(arg);
  }
  return { values, count };
}
function redactDiagnosticEntry(entry) {
  const command = redactDiagnosticText(entry.command);
  const args = redactArgs(entry.args);
  const errorCode = entry.errorCode ? redactDiagnosticText(entry.errorCode) : void 0;
  const errorMessage = entry.errorMessage ? redactDiagnosticText(entry.errorMessage) : void 0;
  return {
    command: command.text,
    args: args.values,
    exitCode: entry.exitCode,
    ...errorCode ? { errorCode: errorCode.text } : {},
    ...errorMessage ? { errorMessage: errorMessage.text } : {},
    cliVersion: entry.cliVersion,
    nodeVersion: entry.nodeVersion,
    durationMs: entry.durationMs,
    localRedactions: command.count + args.count + (errorCode?.count ?? 0) + (errorMessage?.count ?? 0)
  };
}
async function appendDiagnosticLog(options) {
  if (options.disabled) return;
  const maximum = options.maxBytes ?? MAX_BYTES;
  await mkdir2(options.root, { recursive: true, mode: 448 });
  const path = join(options.root, FILE_NAME);
  const line = `${JSON.stringify({ timestamp: (/* @__PURE__ */ new Date()).toISOString(), ...redactDiagnosticEntry(options.entry) })}
`;
  const lineBytes = Buffer.byteLength(line);
  if (lineBytes >= maximum) return;
  try {
    const current2 = await lstat(path);
    if (current2.isSymbolicLink() || !current2.isFile()) throw new Error("Diagnostic log path is not a regular file.");
    if (current2.size + lineBytes > maximum) {
      const old = await readFile2(path);
      const tail = old.subarray(Math.max(0, old.length - Math.floor(maximum / 2)));
      const firstNewline = tail.indexOf(10);
      await writeFile(path, firstNewline < 0 ? Buffer.alloc(0) : tail.subarray(firstNewline + 1), { mode: 384 });
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const file = await open2(path, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND | fsConstants.O_NOFOLLOW, 384);
  try {
    await file.chmod(384);
    await file.write(line);
  } finally {
    await file.close();
  }
}

// src/index.ts
init_install_kind();
init_npm_command();

// src/lib/replication-registry.ts
var registryKey = /* @__PURE__ */ Symbol.for("@tinycloud/cli/replication-registry");
var globalState = globalThis;
var state = globalState[registryKey] ??= {
  controls: /* @__PURE__ */ new Map(),
  allControls: /* @__PURE__ */ new Set(),
  installedSignalHandlers: false,
  generation: 0
};
var CLOSE_TIMEOUT_MS = 3e3;
var scheduleTimeout = (callback, delayMs) => setTimeout(callback, delayMs);
function removeSignalHandlers() {
  if (!state.installedSignalHandlers) return;
  state.installedSignalHandlers = false;
  if (state.sigintHandler) process.removeListener("SIGINT", state.sigintHandler);
  if (state.sigtermHandler) process.removeListener("SIGTERM", state.sigtermHandler);
  state.sigintHandler = void 0;
  state.sigtermHandler = void 0;
}
function registeredReplications() {
  return state.controls;
}
function closeReplication(schedule = scheduleTimeout) {
  if (state.closing) return state.closing;
  removeSignalHandlers();
  let resolveClosing;
  let rejectClosing;
  const closing = new Promise((resolve4, reject) => {
    resolveClosing = resolve4;
    rejectClosing = reject;
  });
  state.closing = closing;
  void (async () => {
    let timeout;
    const deadline = new Promise((resolve4) => {
      timeout = schedule(() => resolve4(true), CLOSE_TIMEOUT_MS);
    });
    let timedOut = false;
    const abandonQueuedControls = () => {
      for (const control of state.allControls) {
        void Promise.resolve().then(() => control.close()).catch(() => void 0);
      }
      state.controls.clear();
      state.allControls.clear();
    };
    try {
      while (!timedOut) {
        while (state.allControls.size > 0) {
          const generation = state.generation;
          const pending = [...state.allControls];
          state.controls.clear();
          state.allControls.clear();
          const drained = Promise.allSettled(pending.map((control) => Promise.resolve().then(() => control.close()))).then(() => false);
          timedOut ||= await Promise.race([drained, deadline]);
          if (timedOut) {
            abandonQueuedControls();
            break;
          }
          if (state.generation === generation && state.allControls.size === 0) break;
        }
        if (timedOut) break;
        const turn = new Promise((resolve4) => setImmediate(() => resolve4(false)));
        timedOut ||= await Promise.race([turn, deadline]);
        if (timedOut) abandonQueuedControls();
        else if (state.allControls.size === 0) break;
      }
      state.closing = void 0;
      if (state.allControls.size === 0) removeSignalHandlers();
      resolveClosing(timedOut);
    } catch (error) {
      state.closing = void 0;
      if (state.allControls.size === 0) removeSignalHandlers();
      rejectClosing(error);
    } finally {
      clearTimeout(timeout);
    }
  })();
  return closing;
}

// src/lib/retry-policy.ts
function applyNoRetryFlag(opts) {
  if (opts.retry === false) process.env.TINYCLOUD_RETRY = "0";
}

// src/lib/command-entry.ts
var COMMAND_ENTRY_KEY = /* @__PURE__ */ Symbol.for("tinycloud.cli.commandEntryMs.v1");
var globalRecord = globalThis;
function recordCommandEntry(now) {
  const existing = globalRecord[COMMAND_ENTRY_KEY];
  if (existing !== void 0) return existing;
  const recorded = now ?? Math.round(Date.now() - process.uptime() * 1e3);
  globalRecord[COMMAND_ENTRY_KEY] = recorded;
  return recorded;
}

// src/index.ts
init_versions();

// src/output/formatter.ts
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";

// src/output/safe-text.ts
var JSON_UNSAFE = /[\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;
function safeJsonStringify(value, space) {
  const text = JSON.stringify(value, null, space);
  return text === void 0 ? text : text.replace(JSON_UNSAFE, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

// src/output/theme.ts
import chalk from "chalk";
var TC_PALETTE = {
  primary: "#4473b9",
  accent: "#5b9bd5",
  success: "#2fba6a",
  warn: "#e8a838",
  error: "#d94040",
  muted: "#808080",
  dim: "#5a5a5a"
};
var theme = {
  primary: chalk.hex(TC_PALETTE.primary),
  accent: chalk.hex(TC_PALETTE.accent),
  success: chalk.hex(TC_PALETTE.success),
  warn: chalk.hex(TC_PALETTE.warn),
  error: chalk.hex(TC_PALETTE.error),
  muted: chalk.hex(TC_PALETTE.muted),
  dim: chalk.hex(TC_PALETTE.dim),
  heading: chalk.bold.hex(TC_PALETTE.primary),
  command: chalk.hex(TC_PALETTE.accent),
  brand: chalk.bold.hex(TC_PALETTE.primary),
  label: chalk.bold,
  value: chalk.white,
  hint: chalk.italic.hex(TC_PALETTE.muted)
};

// src/output/warnings.ts
var PENDING_WARNINGS = /* @__PURE__ */ Symbol.for("tinycloud.cli.pendingWarnings.v1");
function warningKey(warning) {
  return JSON.stringify([warning.code, warning.reason, warning.grantCid ?? null]);
}
function mergeWarnings(first, second) {
  const merged = [...first];
  const counts = /* @__PURE__ */ new Map();
  for (const warning of first) {
    const key = warningKey(warning);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const seen = /* @__PURE__ */ new Map();
  for (const warning of second) {
    const key = warningKey(warning);
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    if (occurrence > (counts.get(key) ?? 0)) merged.push(warning);
  }
  return merged;
}
function drainWarnings() {
  const holder = globalThis;
  const warnings = holder[PENDING_WARNINGS] ?? [];
  delete holder[PENDING_WARNINGS];
  return warnings;
}

// src/output/formatter.ts
function warningLine(warnings) {
  const cached = warnings.some(({ code, reason }) => code === "REGISTRY_UNAVAILABLE" && reason === "using_cached_settings");
  const skipped = warnings.filter(({ code }) => code !== "REGISTRY_UNAVAILABLE");
  const parts = [];
  if (cached) parts.push("Couldn't reach your storage settings, so this used the copy saved on this computer in the last hour.");
  if (skipped.length > 0) {
    const which = skipped.map((warning) => `${warning.grantCid ?? "unidentified"}: ${warning.reason}`).join(", ");
    const subject = skipped.length === 1 ? "A stored grant was" : `${skipped.length} stored grants were`;
    parts.push(`${subject} not used (${which}). Approve access again when a command needs it; remove the old grant with ${CLI_NAME2} auth grants remove <cid>.`);
  }
  return parts.join(" ");
}
function outputWarnings(warnings) {
  const combined = mergeWarnings(drainWarnings(), operationWarnings(warnings));
  if (combined.length === 0) return;
  process.stderr.write(shouldOutputJson() ? `${safeJsonStringify({ warnings: combined })}
` : `${theme.warn("!")} ${warningLine(combined)}
`);
}
var WARNING_CODE = /^[A-Z][A-Z_]{0,63}$/;
var WARNING_REASON = /^[a-z][a-z_]{0,63}$/;
var DELEGATION_CID = /^bafkr4i[a-z2-7]{52}$/;
function operationWarnings(value) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((warning) => {
    if (warning === null || typeof warning !== "object") return [];
    const { code, reason, grantCid } = warning;
    if (typeof code !== "string" || !WARNING_CODE.test(code) || typeof reason !== "string" || !WARNING_REASON.test(reason)) {
      return [];
    }
    return [{ code, reason, ...typeof grantCid === "string" && DELEGATION_CID.test(grantCid) ? { grantCid } : {} }];
  });
}
function isInteractive() {
  return Boolean(process.stdout.isTTY);
}
var JSON_REQUESTED = /* @__PURE__ */ Symbol.for("tinycloud.cli.jsonOutputRequested");
function setJsonOutputRequested(requested) {
  globalThis[JSON_REQUESTED] = requested;
}
function shouldOutputJson() {
  return !isInteractive() || (globalThis[JSON_REQUESTED] ?? process.argv.includes("--json"));
}

// src/index.ts
var { version } = JSON.parse(
  readFileSync6(new URL("../package.json", import.meta.url), "utf-8")
);
var base = baseInstall();
var installKind = detectInstallKind(base.packageDir, process.cwd(), homedir4());
var verifiedKind = recordedInstallKind(base.root, base.packageDir, base.version);
var selfUpdating = installKind === "npm-global" || installKind === "bun-global" || verifiedKind !== null;
var legacyEntryPromise;
function loadLegacyEntry() {
  if (!legacyEntryPromise) {
    const dynamicImport = new Function("specifier", "return import(specifier)");
    const specifier = import.meta.url.endsWith(".ts") ? new URL("./legacy-entry.ts", import.meta.url).href : new URL("./legacy-entry.js", import.meta.url).href;
    legacyEntryPromise = dynamicImport(specifier);
  }
  return legacyEntryPromise;
}
var program = new Command2();
program.exitOverride();
var commandStartedAt = recordCommandEntry();
function fullCommandName(command) {
  const names = [];
  let current2 = command;
  while (current2 && current2 !== program) {
    names.push(current2.name());
    current2 = current2.parent;
  }
  return names.reverse().join(" ");
}
program.name(CLI_NAME3).description("TinyCloud CLI \u2014 self-sovereign storage from the terminal").version(version).option("-p, --profile <name>", "Profile to use").option("-H, --host <url>", "TinyCloud node URL").option("-v, --verbose", "Enable verbose output").option("--no-cache", "Disable caching").option("-q, --quiet", "Suppress non-essential output").option("--json", "Force JSON output").option("--no-retry", "Do not retry node busy/timeout answers (monitors and probes); same as TINYCLOUD_RETRY=0").option("--replication", "Enable read-through replication for this invocation").option("--no-replication", "Disable read-through replication for this invocation").option("--replication-debug", "Write replication diagnostics to stderr").option("--no-diagnostic-logs", "Don't record a CLI log for this command");
program.hook("preAction", async (hookedCommand, actionCommand) => {
  const opts = hookedCommand.optsWithGlobals();
  setJsonOutputRequested(opts.json === true || isSkillPlan);
  applyNoRetryFlag(opts);
  const parentName = hookedCommand.parent?.name();
  const isShareCommand = parentName === "share" || hookedCommand.name() === "share";
  if (!opts.quiet && !isShareCommand && !shouldOutputJson() && process.env.TC_HIDE_BANNER !== "1") {
    const { emitBanner } = await loadLegacyEntry();
    emitBanner(version);
  }
  const commandName = hookedCommand.name();
  const isRootCommand = hookedCommand === program;
  const fullCommand = fullCommandName(hookedCommand);
  setDiagnosticCommandContext({
    command: fullCommandName(actionCommand),
    args: process.argv.slice(2),
    disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || opts.diagnosticLogs === false,
    cliVersion: version
  });
  commandStartedAt = Date.now();
  const actionFullCommand = fullCommandName(actionCommand);
  const skipGuard = isRootCommand || ["init", "setup", "node", "doctor", "completion", "help", "upgrade", "status"].includes(commandName) || actionFullCommand === "setup" || actionFullCommand === "node" || actionFullCommand.startsWith("node ") || actionCommand.parent?.name() === "skill" || fullCommand === "profile create" || fullCommand === "registry show";
  if (!skipGuard && !opts.quiet && !shouldOutputJson()) {
    try {
      const { ProfileManager } = await loadLegacyEntry();
      const config = await ProfileManager.getConfig();
      const profileName = opts.profile || config.defaultProfile;
      const hasProfile = await ProfileManager.profileExists(profileName);
      if (!hasProfile) {
        process.stderr.write(theme.warn("\u26A0 No profile configured.") + " " + theme.muted(`Run: ${CLI_NAME3} init`) + "\n\n");
      } else {
        const key = await ProfileManager.getKey(profileName);
        if (!key) {
          process.stderr.write(theme.warn("\u26A0 No key found.") + " " + theme.muted(`Run: ${CLI_NAME3} init`) + "\n\n");
        }
      }
    } catch {
    }
  }
});
program.hook("postAction", async (_hookedCommand, actionCommand) => {
  outputWarnings([]);
  if (actionCommand.name() === "bug-report" || actionCommand.parent?.name() === "skill") return;
  await appendDiagnosticLog({
    root: CONFIG_DIR,
    disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || actionCommand.optsWithGlobals().diagnosticLogs === false,
    entry: {
      command: fullCommandName(actionCommand),
      args: process.argv.slice(2),
      exitCode: 0,
      cliVersion: version,
      nodeVersion: process.version,
      durationMs: Date.now() - commandStartedAt
    }
  }).catch(() => void 0);
});
var argv = process.argv.slice(2);
var globalLongOptionsWithValues = { "--profile": true, "--host": true };
var globalShortOptionsWithValues = { p: true, H: true };
function parseLeadingTokens(values, limit = 2) {
  const tokens = [];
  let rootShortCircuit2 = false;
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--") {
      for (const trailing of values.slice(index + 1)) {
        tokens.push(trailing);
        if (tokens.length >= limit) break;
      }
      break;
    }
    if (value.startsWith("--")) {
      if (tokens.length === 0 && (value === "--help" || value === "--version")) rootShortCircuit2 = true;
      if (globalLongOptionsWithValues[value]) index += 1;
      continue;
    }
    if (value.length > 1 && value.startsWith("-")) {
      for (let char = 1; char < value.length; char += 1) {
        const ch = value[char];
        if (tokens.length === 0 && (ch === "h" || ch === "V")) rootShortCircuit2 = true;
        if (!globalShortOptionsWithValues[ch]) continue;
        if (char === value.length - 1) index += 1;
        break;
      }
      continue;
    }
    tokens.push(value);
    if (tokens.length >= limit) break;
  }
  return { tokens, rootShortCircuit: rootShortCircuit2 };
}
program.addHelpText("before", () => `${theme.label("Version:")} ${theme.value(version)}
`);
program.addHelpText("afterAll", () => {
  if (!process.stdout.isTTY) return "";
  return `
${theme.heading("Examples:")}
  ${theme.command(`${CLI_NAME3} init`)}                              ${theme.muted("Set up a profile and generate keys")}
  ${theme.command(`${CLI_NAME3} auth login`)}                        ${theme.muted("Authenticate via browser")}
  ${theme.command(`${CLI_NAME3} kv put greeting "Hello"`)}           ${theme.muted("Store a value")}
  ${theme.command(`${CLI_NAME3} kv list`)}                           ${theme.muted("List all keys")}
  ${theme.command(`${CLI_NAME3} secrets network init`)}              ${theme.muted("Create the default secrets network")}
  ${theme.command(`${CLI_NAME3} account apps list`)}                 ${theme.muted("List registered account apps")}
  ${theme.command(`${CLI_NAME3} delegation create --to did:pkh:...`)}  ${theme.muted("Grant access to another user")}
  ${theme.command(`${CLI_NAME3} space list`)}                        ${theme.muted("Show your spaces")}

${theme.muted("Docs:")} ${theme.accent("https://docs.tinycloud.xyz/cli")}
${theme.muted("Repo:")} ${theme.accent("https://github.com/tinycloudlabs/web-sdk")}
`;
});
var { tokens: [commandToken, subcommandToken], rootShortCircuit } = parseLeadingTokens(argv, 2);
var isSkillPlan = commandToken === "skill" && subcommandToken === "save" && argv.includes("--check");
setDiagnosticCommandContext({
  command: commandToken ?? "unknown",
  args: argv,
  disabled: process.env.TINYCLOUD_CLI_LOGS === "0" || argv.includes("--no-diagnostic-logs"),
  cliVersion: version
});
async function showUpdateNotice() {
  if (isSkillPlan) return;
  const autoUpdateEnabled = isAutoUpdateEnabled(process.env);
  const shouldRenderNotice = autoUpdateEnabled && Number(process.exitCode ?? 0) === 0 && program.opts().quiet !== true && !shouldOutputJson() && process.stderr.isTTY === true;
  if (!selfUpdating && !shouldRenderNotice) return;
  const {
    autoUpdateCovers: autoUpdateCovers2,
    autoUpdateOffReason: autoUpdateOffReason2,
    pendingSwitch: pendingSwitch2,
    readGlobalConfig: readGlobalConfig2,
    startAutoUpdateIfDue: startAutoUpdateIfDue2,
    startBackgroundUpdate: startBackgroundUpdate2,
    takeAutoUpdateNotices: takeAutoUpdateNotices2
  } = await Promise.resolve().then(() => (init_self_update(), self_update_exports));
  const cachePath = join6(CONFIG_DIR, "update-check.json");
  let backgroundStarted = false;
  if (selfUpdating && commandToken !== "upgrade") {
    try {
      if (autoUpdateOffReason2(process.env, readGlobalConfig2()) === null) {
        const entry = join6(base.packageDir, "dist", "update-check-entry.js");
        backgroundStarted = startAutoUpdateIfDue2(base.root, Date.now(), () => startBackgroundUpdate2(entry, version, cachePath));
      }
    } catch (error) {
      if (process.env.TC_DEBUG === "1") process.stderr.write(`auto-update start failed: ${error instanceof Error ? error.stack : String(error)}
`);
    }
  }
  if (!shouldRenderNotice) return;
  try {
    const check = readUpdateCheck(version, cachePath);
    if (check.due && !backgroundStarted) startUpdateCheck(fileURLToPath2(new URL("./update-check-entry.js", import.meta.url)), version, cachePath);
    const offReason = autoUpdateOffReason2(process.env, readGlobalConfig2());
    const npmFound = resolveNpm(process.env) !== null;
    const pinned = pinnedHere();
    if (verifiedKind !== null) {
      for (const line of takeAutoUpdateNotices2(base.root, version, offReason === null && npmFound && !pinned)) process.stderr.write(`${line}
`);
    }
    const offered = check.version && autoUpdateCovers2({
      installKind: verifiedKind ?? "unknown",
      current: version,
      available: check.version,
      offReason,
      npmOnPath: npmFound,
      pinned
    }) ? null : check.version;
    if (offered) process.stderr.write(`${updateNotice(installKind, version, offered)}
`);
    const pending = selfUpdating ? pendingSwitch2(base.root, version) : null;
    if (pending) process.stderr.write(`TinyCloud CLI ${pending} is ready. Restart Courier to finish the update.
`);
  } catch (error) {
    if (process.env.TC_DEBUG === "1") process.stderr.write(`update notice failed: ${error instanceof Error ? error.stack : String(error)}
`);
  }
}
function pinnedHere() {
  const pointer = readPointer(base.root);
  return pointer?.base === base.version && pointer.pinned === true;
}
var isFeedWatchDaemon = commandToken === "feed" && subcommandToken === "watch" && !argv.includes("--install-service") && !argv.includes("--uninstall-service") && !argv.includes("--service-status");
var isUnifiedWatchDaemon = commandToken === "watch" && !argv.includes("--install-service") && !argv.includes("--uninstall-service") && !argv.includes("--service-status");
if (!isSkillPlan && selfUpdating && (argv[0] === "courier" || isFeedWatchDaemon || isUnifiedWatchDaemon || version !== base.version)) {
  writeLease(base.root, { version, courier: argv[0] === "courier" });
}
if (argv[0] === "courier") {
  const code = await (await loadCourierEntry()).runCourier(argv.slice(1), version);
  if (code !== 0) process.exit(code);
} else if (commandToken === "courier") {
  process.stderr.write(`${TC_OPTIONS_BEFORE_COURIER}
`);
  process.exit(2);
} else {
  registerStubCommands(program);
  if (!rootShortCircuit) {
    const targetCommand = commandToken === "help" ? subcommandToken : commandToken;
    if (targetCommand && COMMAND_STUB_NAMES.has(targetCommand)) {
      const { loadCommand } = await loadLegacyEntry();
      await loadCommand(targetCommand, program);
    }
  }
  try {
    await program.parseAsync(process.argv);
    process.stdin.unref?.();
    if (registeredReplications().size > 0 && await closeReplication()) {
      process.exitCode = 0;
      await showUpdateNotice();
      await new Promise((resolve4) => process.stdout.write("", () => resolve4()));
      await new Promise((resolve4) => process.stderr.write("", () => resolve4()));
      process.exit();
    }
    await showUpdateNotice();
  } catch (error) {
    if (error instanceof CommanderError) {
      process.exitCode = error.exitCode;
      await showUpdateNotice();
      await new Promise((resolve4) => process.stderr.write("", () => resolve4()));
      process.exit(error.exitCode);
    } else {
      const { handleError } = await loadLegacyEntry();
      await handleError(error);
    }
  }
}
//# sourceMappingURL=index.js.map