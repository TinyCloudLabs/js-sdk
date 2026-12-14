// src/launcher.ts
import { rmSync as rmSync2 } from "fs";
import { dirname as dirname2, join as join2 } from "path";
import { pathToFileURL } from "url";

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
function isVerified(root, version) {
  if (!isVersion(version) || readPackageVersion(versionPackageDir(root, version)) !== version) return false;
  try {
    return JSON.parse(readFileSync(join(root, version, ".verified"), "utf8")).version === version;
  } catch {
    return false;
  }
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
function setLaunchContext(context) {
  globalThis[LAUNCH_CONTEXT] = context;
}
function launchContext() {
  return globalThis[LAUNCH_CONTEXT];
}
var LEASE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var LEASE_RENEW_MS = 60 * 60 * 1e3;

// src/launcher.ts
var LAUNCH_CONTEXT2 = /* @__PURE__ */ Symbol.for("tinycloud.cli.launchContext");
function launch(binPath, env = process.env) {
  const own = new URL("./index.js", import.meta.url).href;
  const target = launchTarget(binPath, env);
  if (!target) return import(own);
  const started = watchStart();
  return import(target.url).catch((error) => {
    if (started()) throw error;
    try {
      rmSync2(join2(target.root, target.version, ".verified"), { force: true });
    } catch {
    }
    if (env.TC_DEBUG === "1") process.stderr.write(`tinycloud ${target.version} failed to load: ${error instanceof Error ? error.stack : String(error)}
`);
    return import(own);
  });
}
function launchTarget(binPath, env) {
  try {
    const basePackageDir = dirname2(dirname2(binPath));
    const baseVersion = readPackageVersion(basePackageDir);
    if (!baseVersion) return null;
    const root = versionsRoot(env);
    setLaunchContext({ basePackageDir, baseVersion, root });
    const active = activeVersion(root, basePackageDir, baseVersion);
    if (active.packageDir === basePackageDir) return null;
    return { url: pathToFileURL(join2(active.packageDir, "dist", "index.js")).href, root, version: active.version };
  } catch {
    return null;
  }
}
function watchStart() {
  let started = false;
  let context = launchContext();
  Object.defineProperty(globalThis, LAUNCH_CONTEXT2, {
    configurable: true,
    get() {
      started = true;
      return context;
    },
    set(value) {
      context = value;
    }
  });
  return () => started;
}
export {
  launch
};
//# sourceMappingURL=launcher.js.map