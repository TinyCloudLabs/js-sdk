import {
  CLIError,
  setActiveProfileName
} from "./chunk-CGKZ3QXJ.js";
import {
  CONFIG_DIR,
  CONFIG_FILE,
  DEFAULT_HOST,
  DEFAULT_PROFILE,
  ExitCode,
  PROFILES_DIR
} from "./chunk-QMWSDNPC.js";

// src/config/profiles.ts
import { constants as fsConstants2 } from "fs";
import { chmod, lstat, open as open2, readdir as readdir2, rm as rm2 } from "fs/promises";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { join as join2 } from "path";
import {
  assertRealProfileDirectory,
  ProfileSymlinkError,
  namedProfilePath,
  profilePath,
  readSession,
  recordProfileDeletion,
  refuseWriteToDeletedProfile,
  removeSession,
  withProfileLock,
  writeSession,
  withPinnedProfileDirectory
} from "@tinycloud/operations/state";

// src/config/storage.ts
import { constants as fsConstants } from "fs";
import { randomUUID } from "crypto";
import { readFile, writeFile, stat, mkdir, rm, readdir, rename, open } from "fs/promises";
import { basename, dirname, join } from "path";
async function readJson(filePath) {
  try {
    const data = await readFile(filePath, "utf-8");
    return JSON.parse(data);
  } catch (err) {
    if (err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}
var PRIVATE_FILE_MODE = 384;
var PRIVATE_DIR_MODE = 448;
async function writeJson(filePath, data) {
  const directory = dirname(filePath);
  const tempPath = join(directory, `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  await mkdir(directory, { recursive: true, mode: PRIVATE_DIR_MODE });
  try {
    await writeFile(tempPath, JSON.stringify(data, null, 2) + "\n", { encoding: "utf-8", mode: PRIVATE_FILE_MODE });
    await rename(tempPath, filePath);
  } catch (err) {
    await rm(tempPath, { force: true }).catch(() => void 0);
    throw err;
  }
}
async function writeJsonDurable(filePath, data) {
  const directory = dirname(filePath);
  const tempPath = join(directory, `.${basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  await mkdir(directory, { recursive: true, mode: PRIVATE_DIR_MODE });
  try {
    const file = await open(tempPath, "wx", PRIVATE_FILE_MODE);
    try {
      await file.writeFile(JSON.stringify(data, null, 2) + "\n", "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(tempPath, filePath);
    const parent = await open(directory, "r");
    try {
      await parent.sync();
    } finally {
      await parent.close();
    }
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => void 0);
    throw error;
  }
}
async function syncAuthCredentialFiles(directory) {
  for (const name of ["key.json", "session.json"]) {
    const handle = await open(join(directory, name), fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
    try {
      if (!(await handle.stat()).isFile()) throw new Error(`${name} is not a regular credential file.`);
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  const parent = await open(directory, "r");
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
}
async function fileExists(filePath) {
  try {
    await stat(filePath);
    return true;
  } catch (err) {
    if (err.code === "ENOENT") {
      return false;
    }
    throw err;
  }
}
async function ensureDir(dirPath) {
  await mkdir(dirPath, { recursive: true, mode: PRIVATE_DIR_MODE });
}
async function listDirs(dirPath) {
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (err) {
    if (err.code === "ENOENT") {
      return [];
    }
    throw err;
  }
}

// src/config/types.ts
var CLI_PROFILE_POSTURES = [
  "owner-openkey",
  "delegate-session",
  "local-owner-key"
];
var CLI_OPERATOR_TYPES = ["human", "agent"];
function isCLIProfilePosture(value) {
  return typeof value === "string" && CLI_PROFILE_POSTURES.includes(value);
}
function isCLIOperatorType(value) {
  return typeof value === "string" && CLI_OPERATOR_TYPES.includes(value);
}
function resolveProfilePosture(profile) {
  if (isCLIProfilePosture(profile.posture)) return profile.posture;
  if (profile.authMethod === "local") return "local-owner-key";
  return "owner-openkey";
}
function resolveProfileOperatorType(profile) {
  if (isCLIOperatorType(profile.operatorType)) return profile.operatorType;
  return "human";
}

// src/config/profiles.ts
function isTransientProfileEntryError(error) {
  const code = error.code;
  return code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP" || code === "EISDIR";
}
async function secureProfileDirectory(directory) {
  const rootFlags = fsConstants2.O_RDONLY | fsConstants2.O_DIRECTORY | (process.platform === "linux" ? 0 : fsConstants2.O_NOFOLLOW);
  let root;
  try {
    root = await open2(directory, rootFlags);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  try {
    const info = await root.stat();
    if (!info.isDirectory()) {
      throw new CLIError("PROFILE_INVALID", "Profile directory is not a real directory.");
    }
    if ((info.mode & 511) !== PRIVATE_DIR_MODE) {
      await root.chmod(PRIVATE_DIR_MODE);
    }
    const pinnedDirectory = process.platform === "linux" ? `/proc/self/fd/${root.fd}` : directory;
    let entries;
    try {
      entries = await readdir2(pinnedDirectory, { withFileTypes: true });
    } catch (error) {
      if (isTransientProfileEntryError(error)) return;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      let file;
      try {
        file = await open2(
          join2(pinnedDirectory, entry.name),
          fsConstants2.O_RDONLY | fsConstants2.O_NOFOLLOW | fsConstants2.O_NONBLOCK
        );
      } catch (error) {
        if (isTransientProfileEntryError(error)) continue;
        throw error;
      }
      try {
        const fileInfo = await file.stat();
        if (fileInfo.isFile() && (fileInfo.mode & 511) !== 384) {
          await file.chmod(384);
        }
      } finally {
        await file.close();
      }
    }
  } finally {
    await root.close();
  }
}
var ProfileManager = class _ProfileManager {
  // ── Initialization ──────────────────────────────────────────────────
  /**
   * Runs `action` holding the profile's store lock (shared with operations
   * and MCP). Reentrant, so the writers below can be called inside it; hold
   * it around a whole read-modify-write, not just each write.
   */
  static async withLock(name, action, options) {
    return withProfileLock(name, action, options);
  }
  /**
   * Read-modify-write of profile.json under the profile lock, so concurrent
   * updates (another command, a login commit) are never erased.
   */
  static async updateProfile(name, update) {
    return _ProfileManager.withLock(name, async () => {
      const next = update(await _ProfileManager.getProfile(name));
      await _ProfileManager.setProfile(name, next);
      return next;
    });
  }
  /**
   * Creates ~/.tinycloud/ and ~/.tinycloud/profiles/ if they don't exist and
   * (re)sets both to 0700: older releases created them 0775.
   */
  static async ensureConfigDir() {
    for (const directory of [CONFIG_DIR, PROFILES_DIR]) {
      await ensureDir(directory);
      await chmod(directory, PRIVATE_DIR_MODE);
    }
  }
  /** Owner-only profile directory (0700), created or tightened before any write into it. */
  static async ensureProfileDir(name) {
    const profileDir = profilePath(name);
    if (profileDir !== join2(PROFILES_DIR, name)) {
      await chmod(profileDir, PRIVATE_DIR_MODE);
      return profileDir;
    }
    await _ProfileManager.ensureConfigDir();
    await assertRealProfileDirectory(name);
    await ensureDir(profileDir);
    await chmod(profileDir, PRIVATE_DIR_MODE);
    return profileDir;
  }
  // ── Global config ───────────────────────────────────────────────────
  /**
   * Reads config.json. Returns a default config if the file is missing.
   */
  static async getConfig() {
    const config = await readJson(CONFIG_FILE);
    if (!config) {
      return { defaultProfile: DEFAULT_PROFILE, version: 1 };
    }
    return config;
  }
  /**
   * Writes the global config to config.json.
   */
  static async setConfig(config) {
    await _ProfileManager.ensureConfigDir();
    await writeJson(CONFIG_FILE, config);
  }
  // ── Profile CRUD ────────────────────────────────────────────────────
  /**
   * Returns the profile config for the given name.
   * Throws CLIError if the profile doesn't exist.
   */
  static async getProfile(name) {
    const profile = await withPinnedProfileDirectory(name, async (directory) => {
      if (!directory) return null;
      await secureProfileDirectory(directory);
      return readJson(join2(directory, "profile.json"));
    });
    if (!profile) {
      throw new CLIError(
        "PROFILE_NOT_FOUND",
        `Profile "${name}" does not exist. Create it with \`${CLI_NAME} init --key-only --name ${name}\`.`
      );
    }
    return profile;
  }
  /**
   * Saves a profile config under the profile lock, creating the profile
   * directory if needed. Use `updateProfile` to change an existing profile.
   */
  static async setProfile(name, data) {
    await _ProfileManager.withLock(name, async () => {
      await writeJson(join2(await _ProfileManager.ensureProfileDir(name), "profile.json"), data);
    });
  }
  /** Publish explicit logout provenance (or its verified-login clear) durably under the profile lock. */
  static async setProfileDurable(name, data) {
    await _ProfileManager.withLock(name, async () => {
      await refuseWriteToDeletedProfile(name);
      await writeJsonDurable(join2(await _ProfileManager.ensureProfileDir(name), "profile.json"), data);
    });
  }
  /** Removes profile.json under the profile lock (rollback of a profile a failed login created). */
  static async removeProfileConfig(name) {
    await _ProfileManager.withLock(name, () => rm2(join2(profilePath(name), "profile.json"), { force: true }));
  }
  /**
   * Returns true if a profile directory exists.
   */
  static async profileExists(name) {
    return withPinnedProfileDirectory(name, (directory) => directory ? fileExists(join2(directory, "profile.json")) : Promise.resolve(false));
  }
  /**
   * Returns an array of profile directory names.
   */
  static async listProfiles() {
    return listDirs(PROFILES_DIR);
  }
  /**
   * Deletes a profile. Its key, session, settings, stores and cache are
   * removed while holding the profile lock, so another writer's critical
   * section never sees them vanish midway: session and key first, settings
   * last, so a crash midway never leaves a session or key without its
   * profile. The deletion is then recorded, so a store write that waited for
   * the lock meanwhile refuses rather than recreating a profile with only a
   * session in it. `.lock` itself is left to the lock's release; the
   * then-empty directory is removed afterwards unless another writer took
   * the lock (or wrote) meanwhile. A profile directory that is a symlink is
   * unlinked, its target left alone.
   * Throws if the name is not one path segment or names the default profile.
   */
  static async deleteProfile(name) {
    let profileDir;
    try {
      profileDir = namedProfilePath(name);
    } catch {
      throw new CLIError(
        "INVALID_PROFILE_NAME",
        `Invalid profile name "${name}": a profile name is one path segment (no "/", "\\", "." or "..").`,
        ExitCode.USAGE_ERROR
      );
    }
    const config = await _ProfileManager.getConfig();
    if (config.defaultProfile === name) {
      throw new CLIError(
        "PROFILE_DELETE_DEFAULT",
        `Cannot delete the default profile "${name}". Change the default first with \`${CLI_NAME} profile default <other>\`.`
      );
    }
    const kind = await lstat(profileDir).then((stats) => stats.isSymbolicLink() ? "link" : "present", (error) => {
      if (error.code === "ENOENT") return "missing";
      throw error;
    });
    if (kind === "missing") return;
    if (kind === "link") {
      await rm2(profileDir, { force: true });
      return;
    }
    await _ProfileManager.withLock(name, async () => {
      const directory = profilePath(name);
      for (const file of ["session.json", "key.json"]) await rm2(join2(directory, file), { force: true });
      for (const entry of await readdir2(directory)) {
        if (entry !== ".lock" && entry !== "profile.json") await rm2(join2(directory, entry), { recursive: true, force: true });
      }
      await rm2(join2(directory, "profile.json"), { force: true });
      await recordProfileDeletion(name);
    });
  }
  // ── Key management ──────────────────────────────────────────────────
  /**
   * Returns the parsed JWK for a profile, or null if no key exists or the
   * profile is signed out.
   */
  static async getKey(name) {
    return withPinnedProfileDirectory(name, async (directory) => {
      if (!directory) return null;
      const profileFile = join2(directory, "profile.json");
      if ((await readJson(profileFile))?.authSignedOut === true) return null;
      const key = await readJson(join2(directory, "key.json"));
      return (await readJson(profileFile))?.authSignedOut === true ? null : key;
    });
  }
  /**
   * Returns the parsed JWK for a profile even while it is signed out, or null
   * if no key exists. Logout keeps the key; only sign-in reads it this way, so
   * the next sign-in keeps the key that the profile's grants are bound to.
   */
  static async getStoredKey(name) {
    return withPinnedProfileDirectory(name, async (directory) => directory ? readJson(join2(directory, "key.json")) : null);
  }
  /**
   * Saves a JWK key under the profile lock (0600, in an owner-only profile
   * directory). Refused (PROFILE_NOT_FOUND) if the profile was deleted while
   * this waited for the lock, rather than leaving a key-only profile.
   */
  static async setKey(name, jwk) {
    await _ProfileManager.withLock(name, async () => {
      await refuseWriteToDeletedProfile(name);
      await writeJson(join2(await _ProfileManager.ensureProfileDir(name), "key.json"), jwk);
    });
  }
  /** Removes key.json under the profile lock (rollback of a key a failed login created). */
  static async removeKey(name) {
    await _ProfileManager.withLock(name, () => rm2(join2(profilePath(name), "key.json"), { force: true }));
  }
  // ── Session management ──────────────────────────────────────────────
  /**
   * Returns the parsed session for a profile, or null if none exists.
   */
  static async getSession(name) {
    return withPinnedProfileDirectory(name, async (directory) => {
      if (!directory) return null;
      const profileFile = join2(directory, "profile.json");
      if ((await readJson(profileFile))?.authSignedOut === true) return null;
      const session = await readSession(name);
      return (await readJson(profileFile))?.authSignedOut === true ? null : session;
    });
  }
  /**
   * Saves session data for a profile.
   */
  static async setSession(name, session) {
    await writeSession(name, session);
  }
  /**
   * Removes the session file for a profile.
   */
  static async clearSession(name) {
    await removeSession(name);
  }
  // ── Cache management ────────────────────────────────────────────────
  /**
   * Returns the profile's cache directory (share history lives here),
   * created or tightened to 0700.
   */
  static async getCacheDir(name) {
    const alreadyPinned = profilePath(name) !== namedProfilePath(name);
    return _ProfileManager.withLock(name, async () => {
      const cacheDir = join2(await _ProfileManager.ensureProfileDir(name), "cache");
      await ensureDir(cacheDir);
      await chmod(cacheDir, PRIVATE_DIR_MODE);
      return alreadyPinned ? cacheDir : join2(namedProfilePath(name), "cache");
    });
  }
  // ── Resolution helpers ──────────────────────────────────────────────
  /**
   * Resolves the full CLI context from flags, env vars, and config.
   *
   * Profile resolution: options.profile > TC_PROFILE env > config.defaultProfile > "default"
   * Host resolution:    options.host    > TC_HOST env    > discovered local node > profile.host > DEFAULT_HOST
   * Registry URL:       TC_REGISTRY_URL env > profile.tinycloudRegistryUrl > SDK default
   *
   * Local-node discovery (TC-106) only runs when no explicit host was given
   * (`--host` / `TC_HOST`); it probes configured or registered local nodes and,
   * after DID verification against the profile's pinned identity, prefers one
   * over the stored/default host. For session-using commands, it verifies the
   * stored session locally before probing. Loopback requires an explicit
   * `localNodeUrl`; disable discovery with `autoDiscoverLocalNode: false`.
   */
  static async resolveContext(options, settings = {}) {
    const config = await _ProfileManager.getConfig();
    const profile = options.profile ?? process.env.TC_PROFILE ?? config.defaultProfile ?? DEFAULT_PROFILE;
    let profileHost;
    let profileConfig;
    try {
      profileConfig = await _ProfileManager.getProfile(profile);
      profileHost = profileConfig.host;
    } catch (error) {
      if (error instanceof ProfileSymlinkError) throw error;
    }
    const envRegistryUrl = process.env.TC_REGISTRY_URL;
    const profileRegistryUrl = profileConfig?.tinycloudRegistryUrl;
    const tinycloudRegistryUrl = typeof envRegistryUrl === "string" && envRegistryUrl.length > 0 ? envRegistryUrl : typeof profileRegistryUrl === "string" && profileRegistryUrl.length > 0 ? profileRegistryUrl : void 0;
    const envReplication = process.env.TC_REPLICATION?.toLowerCase();
    const envEnabled = envReplication === "1" || envReplication === "true" || envReplication === "on";
    const explicitEnvOff = envReplication === "0" || envReplication === "false" || envReplication === "off";
    if (envReplication !== void 0 && !envEnabled && !explicitEnvOff) {
      throw new CLIError("INVALID_ARGUMENT", "TC_REPLICATION must be one of 1, true, on, 0, false or off.", ExitCode.USAGE_ERROR);
    }
    const explicitOff = options.noReplication === true || options.replication === false;
    const replication = options.replication === true ? true : explicitOff ? false : envEnabled;
    const explicitHost = options.host ?? process.env.TC_HOST;
    let host = explicitHost ?? profileHost ?? DEFAULT_HOST;
    let localDiscovery;
    if (explicitHost === void 0 && profileConfig?.autoDiscoverLocalNode !== false && (profileConfig?.localNodeUrl || profileConfig?.localLinkName)) {
      const { discoverLocalNodeHost } = await import("./host-4KK6YWF6.js");
      const explicitKey = Boolean(options.privateKey || process.env.TC_PRIVATE_KEY);
      const discovered = await discoverLocalNodeHost(profile, {
        awaitStoredSession: settings.storedSession !== "unused" && !explicitKey
      });
      if (discovered.host !== null) host = discovered.host;
      if (discovered.deferred) localDiscovery = { deferredFrom: host };
    }
    setActiveProfileName(profile);
    return {
      profile,
      host,
      ...tinycloudRegistryUrl === void 0 ? {} : { tinycloudRegistryUrl },
      verbose: options.verbose ?? false,
      noCache: options.noCache ?? false,
      quiet: options.quiet ?? false,
      replication,
      replicationDebug: options.replicationDebug === true || process.env.TC_REPLICATION_DEBUG === "1",
      ...profileConfig === void 0 ? {} : { posture: resolveProfilePosture(profileConfig) },
      ...localDiscovery === void 0 ? {} : { localDiscovery }
    };
  }
};

export {
  readJson,
  PRIVATE_FILE_MODE,
  writeJsonDurable,
  syncAuthCredentialFiles,
  fileExists,
  CLI_PROFILE_POSTURES,
  CLI_OPERATOR_TYPES,
  isCLIProfilePosture,
  isCLIOperatorType,
  resolveProfilePosture,
  resolveProfileOperatorType,
  ProfileManager
};
//# sourceMappingURL=chunk-VE74FHND.js.map