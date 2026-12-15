// src/lib/versions.ts
import { spawnSync } from "child_process";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeSync } from "fs";
import { homedir } from "os";
import { basename, dirname, join, resolve, sep } from "path";
import { fileURLToPath } from "url";
var CLI_PACKAGE = "@tinycloud/cli";
var VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
var LAUNCH_CONTEXT = /* @__PURE__ */ Symbol.for("tinycloud.cli.launchContext");
function isVersion(value) {
  return typeof value === "string" && VERSION.test(value);
}
function versionsRoot(env = process.env, home = homedir()) {
  return env.TC_VERSIONS_DIR ? resolve(env.TC_VERSIONS_DIR) : join(home, ".tinycloud", "versions");
}
function versionPackageDir(root, version) {
  return join(root, version, "node_modules", "@tinycloud", "cli");
}
function readPackageVersion(packageDir) {
  try {
    const { name, version } = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
    return name === CLI_PACKAGE && isVersion(version) ? version : null;
  } catch {
    return null;
  }
}
function readPointer(root) {
  try {
    const value = JSON.parse(readFileSync(join(root, "current.json"), "utf8"));
    if (!isVersion(value.version) || !isVersion(value.base) || typeof value.auto !== "boolean" || typeof value.pinned !== "boolean") return null;
    if (value.previous !== void 0 && !isVersion(value.previous)) return null;
    if (value.floor !== void 0 && !isVersion(value.floor)) return null;
    return { version: value.version, base: value.base, auto: value.auto, pinned: value.pinned, ...value.previous ? { previous: value.previous } : {}, ...value.floor ? { floor: value.floor } : {} };
  } catch {
    return null;
  }
}
function writeFileAtomic(file, content) {
  mkdirSync(dirname(file), { recursive: true, mode: 448 });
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
  writeFileAtomic(join(root, "current.json"), `${JSON.stringify(pointer)}
`);
}
function removePointer(root) {
  rmSync(join(root, "current.json"), { force: true });
}
function isVerified(root, version) {
  if (!isVersion(version) || readPackageVersion(versionPackageDir(root, version)) !== version) return false;
  try {
    return JSON.parse(readFileSync(join(root, version, ".verified"), "utf8")).version === version;
  } catch {
    return false;
  }
}
function markVerified(directory, version, integrity) {
  writeFileAtomic(join(directory, ".verified"), `${JSON.stringify({ version, integrity })}
`);
}
function isWithin(parent, child) {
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
  if (isWithin(root, basePackageDir)) return own;
  const pointer = readPointer(root);
  if (!pointer || pointer.base !== baseVersion || pointer.version === baseVersion || !isVerified(root, pointer.version)) return own;
  return { version: pointer.version, packageDir: versionPackageDir(root, pointer.version) };
}
function launchContext() {
  return globalThis[LAUNCH_CONTEXT];
}
var LEASE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var LEASE_RENEW_MS = 60 * 60 * 1e3;
var START_SLACK_MS = 5e3;
function liveLeases(root, alive = processAlive) {
  const directory = join(root, ".leases");
  let names;
  try {
    names = readdirSync(directory);
  } catch {
    return [];
  }
  const leases = [];
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue;
    const file = join(directory, name);
    try {
      const value = JSON.parse(readFileSync(file, "utf8"));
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
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
      const ticks = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? "";
      return /^\d+$/.test(ticks) ? `${readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim()}:${ticks}` : null;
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
  const current = processStartTime(pid);
  if (current === null) return false;
  if (recorded.startsWith("@") && current.startsWith("@")) return Math.abs(Number(recorded.slice(1)) - Number(current.slice(1))) > START_SLACK_MS;
  return recorded !== current;
}
function installedVersions(root) {
  try {
    return readdirSync(root).filter(isVersion);
  } catch {
    return [];
  }
}
function packageDirForModuleUrl(moduleUrl) {
  const dir = dirname(fileURLToPath(moduleUrl));
  const parent = basename(dir);
  const twoLevelsUp = parent === "chunks" || parent === "lib" && basename(dirname(dir)) === "src";
  return fileURLToPath(new URL(twoLevelsUp ? "../../" : "../", moduleUrl));
}
function ownPackageDir() {
  return packageDirForModuleUrl(import.meta.url);
}
function baseInstall() {
  const context = launchContext();
  const packageDir = context?.basePackageDir ?? ownPackageDir();
  const version = context?.baseVersion ?? readPackageVersion(packageDir) ?? "0.0.0";
  return { version, packageDir, bin: join(packageDir, "bin", "tinycloud"), root: context?.root ?? versionsRoot() };
}

// src/lib/install-lock.ts
import { randomUUID } from "crypto";
import { mkdirSync as mkdirSync2, readdirSync as readdirSync2, readFileSync as readFileSync2, rmSync as rmSync2, statSync as statSync2, writeFileSync } from "fs";
import { hostname } from "os";
import { join as join2 } from "path";
var LOCK_MAX_AGE_MS = 45 * 60 * 1e3;
var HOLDER_MARGIN_MS = 5 * 60 * 1e3;
var UNWRITTEN_GRACE_MS = 1e4;
var heldTokens = /* @__PURE__ */ new Set();
function acquireInstallLock(root, options = {}) {
  const now = options.now ?? Date.now;
  const alive = options.alive ?? processAlive;
  const directory = join2(root, ".install-lock");
  mkdirSync2(directory, { recursive: true, mode: 448 });
  const latest = latestGeneration(directory);
  if (latest > 0 && held(directory, latest, now(), alive)) return null;
  const generation = latest + 1;
  const owner = { pid: process.pid, host: hostname(), startedAt: now(), token: randomUUID() };
  try {
    writeFileSync(join2(directory, `${generation}.json`), JSON.stringify(owner), { flag: "wx", mode: 384 });
  } catch (error) {
    if (error.code === "EEXIST") return null;
    throw error;
  }
  if (latestGeneration(directory) !== generation) {
    rmSync2(join2(directory, `${generation}.json`), { force: true });
    return null;
  }
  heldTokens.add(owner.token);
  for (const name of readdirSync2(directory)) {
    const number = Number.parseInt(name, 10);
    if (Number.isSafeInteger(number) && number < generation - 1) rmSync2(join2(directory, name), { force: true });
  }
  return {
    generation,
    valid: () => heldTokens.has(owner.token) && now() - owner.startedAt < LOCK_MAX_AGE_MS - HOLDER_MARGIN_MS && latestGeneration(directory) === generation && readOwner(directory, generation)?.token === owner.token,
    release: () => {
      if (!heldTokens.delete(owner.token)) return;
      try {
        writeFileSync(join2(directory, `${generation}.released`), "", { flag: "wx", mode: 384 });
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
    const value = JSON.parse(readFileSync2(join2(directory, `${generation}.json`), "utf8"));
    if (typeof value.pid !== "number" || typeof value.host !== "string" || typeof value.startedAt !== "number" || typeof value.token !== "string") return null;
    return value;
  } catch {
    return null;
  }
}
function held(directory, generation, now, alive) {
  try {
    statSync2(join2(directory, `${generation}.released`));
    return false;
  } catch {
  }
  const owner = readOwner(directory, generation);
  if (!owner) {
    try {
      return now - statSync2(join2(directory, `${generation}.json`)).mtimeMs < UNWRITTEN_GRACE_MS;
    } catch {
      return false;
    }
  }
  if (now - owner.startedAt >= LOCK_MAX_AGE_MS) return false;
  if (owner.host !== hostname()) return true;
  if (owner.pid === process.pid) return heldTokens.has(owner.token);
  return alive(owner.pid);
}

export {
  CLI_PACKAGE,
  isVersion,
  readPointer,
  writeFileAtomic,
  writePointer,
  removePointer,
  isVerified,
  markVerified,
  activeVersion,
  liveLeases,
  processAlive,
  installedVersions,
  baseInstall,
  LOCK_MAX_AGE_MS,
  HOLDER_MARGIN_MS,
  acquireInstallLock
};
//# sourceMappingURL=chunk-EO4XBN2Y.js.map