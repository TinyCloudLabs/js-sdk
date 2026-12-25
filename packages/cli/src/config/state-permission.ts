import { accessSync, constants, existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { CONFIG_DIR } from "./constants.js";

// TC-3278: a command can fail because the CLI's folder (`.tinycloud`) can't be used: another user's, read-only, on a full
// disk, or a file. The raw error (EACCES, EPERM, ENOENT, ENOSPC, ...) names the cause badly or not at all, so `wrapError`
// asks here, once for every command. This only words a failure that already happened; it decides no access. It names a
// folder only when the path that failed shows which one; any other error stays as it is.
// The next step is in the hint; no command that changes permissions is printed, since the right one depends on whose
// folder it is.

const REFUSED = ["EACCES", "EPERM", "EROFS"];
const FULL = ["ENOSPC", "EDQUOT"];
const AGAIN = "Then run the same command again.";
const HINT = {
  access: `Give your user write access to that folder, or set TC_HOME to a folder you can write to. ${AGAIN}`,
  elsewhere: `Set TC_HOME to a folder you can write to. ${AGAIN}`,
  noHome: `Set HOME to your own home folder, or TC_HOME to a folder you can write to. ${AGAIN}`,
  readOnlyDisk: `Make that disk writable, or set TC_HOME to a folder on another disk. ${AGAIN}`,
  full: `Free up space on that disk, or set TC_HOME to a folder on another disk. ${AGAIN}`,
  file: `Move or rename that file, or set TC_HOME to a folder you can write to. ${AGAIN}`,
};

export interface StateFolderContext {
  /** The CLI's folder, `<home>/.tinycloud`. */
  configDir: string;
  platform: NodeJS.Platform;
  /** The current user's id on platforms that have one. */
  uid: number | undefined;
  /** Whether a path exists; the real file system unless a test supplies one. */
  exists?: (file: string) => boolean;
  /** The name of the user with this id; the passwd file unless a test supplies one. */
  ownerOf?: (uid: number) => string;
}

const shown = (text: string): string => text.replace(/[\u0000-\u001f\u007f]/g, "?");

function attempt<T>(read: () => T): T | undefined {
  try { return read(); } catch { return undefined; }
}

/** The user that owns a folder, by name when the passwd file knows the id, else by id. */
function passwdOwner(uid: number): string {
  const line = attempt(() => readFileSync("/etc/passwd", "utf8"))?.split("\n").find((entry) => entry.split(":")[2] === String(uid));
  return line?.split(":")[0] ?? `uid ${uid}`;
}

/** Why this user can't use an existing folder (EACCES, EROFS), if it can't. */
function refusal(folder: string): string | undefined {
  try {
    accessSync(folder, constants.R_OK | constants.W_OK | constants.X_OK);
    return undefined;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code;
  }
}

/** The one of the CLI's folders that the path in the error is about; undefined when the error doesn't show one. */
function folderOf(error: { code: string; syscall?: unknown; path?: unknown; message?: unknown }, configDir: string, api: path.PlatformPath, exists: (file: string) => boolean): string | undefined {
  const { code, syscall, path: file, message } = error;
  if (code === "PROFILE_SYMLINK") {
    // Only the "not a real directory" refusal; one that says the folder changed meanwhile keeps its words.
    const profile = /^Profile "(.+)" must be a real directory/.exec(String(message))?.[1];
    return profile === undefined ? undefined : api.join(configDir, "profiles", profile);
  }
  if (typeof file !== "string") return undefined;
  // A file the CLI opened through a pinned folder: always inside its own folder, but only the locks' path says where.
  const pinned = /^\/proc\/self\/fd\/\d+\/(profile-locks(?=\/|$))?/.exec(file);
  if (pinned) return pinned[1] ? api.join(configDir, pinned[1]) : FULL.includes(code) ? configDir : undefined;
  const under = (parent: string, child: string): boolean => child === parent || child.startsWith(parent.endsWith(api.sep) ? parent : parent + api.sep);
  // A recursive mkdir can stop at a folder above the CLI's own.
  if (syscall === "mkdir" && under(file, configDir)) return configDir;
  if (!under(configDir, file)) return undefined;
  if (syscall === "mkdir" || attempt(() => statSync(file))?.isDirectory()) return file;
  // A file that exists and is refused is the user's own problem file, not a folder that can't be used.
  return FULL.includes(code) || !exists(file) ? api.dirname(file) : undefined;
}

/**
 * What to tell the user when `error` happened because the CLI's folder can't be used: the folder, the cause and the next
 * step. Undefined for any other error, including one that doesn't show the folder or whose cause can't be found on disk.
 */
export function describeStateFolderError(
  error: unknown,
  context: StateFolderContext = { configDir: CONFIG_DIR, platform: process.platform, uid: process.getuid?.() },
): { message: string; hint: string } | undefined {
  if (typeof error !== "object" || error === null || !("code" in error) || typeof error.code !== "string") return undefined;
  const { configDir, uid } = context;
  const windows = context.platform === "win32";
  const api = windows ? path.win32 : path;
  const exists = context.exists ?? existsSync;
  const { code } = error;
  const syscall = "syscall" in error ? error.syscall : undefined;
  // Node reports a recursive mkdir on a read-only disk as ENOENT.
  if (![...REFUSED, ...FULL, "ENOTDIR", "EEXIST", "PROFILE_SYMLINK"].includes(code) && !(code === "ENOENT" && syscall === "mkdir")) return undefined;
  // Said only when this user can't see inside the folder (it is missing, a file or closed to it): then nothing in it changed.
  const unchanged = !exists(`${configDir}${api.sep}.`) && !FULL.includes(code) ? " Nothing was changed." : "";
  const cannotWrite = (folder: string, errno: string, cause: string, hint: string) =>
    ({ message: `The TinyCloud CLI can't write to its folder ${shown(folder)} (${errno}): ${cause}${unchanged}`, hint });

  const failed = folderOf({ code, syscall, path: "path" in error ? error.path : undefined, message: "message" in error ? error.message : undefined }, configDir, api, exists);
  if (failed === undefined) return undefined;
  let folder = failed;
  while (!exists(folder) && api.dirname(folder) !== folder) folder = api.dirname(folder);
  if (FULL.includes(code)) return cannotWrite(folder, code, "the disk is full, or your quota on it is used up.", HINT.full);
  const info = attempt(() => statSync(folder));
  if (info && !info.isDirectory()) {
    if (code === "PROFILE_SYMLINK" && lstatSync(folder).isSymbolicLink()) return undefined;
    return { message: `The TinyCloud CLI needs a folder at ${shown(folder)}, but there is a file.${unchanged}`, hint: HINT.file };
  }
  if (code === "PROFILE_SYMLINK" || code === "ENOTDIR" || code === "EEXIST") return undefined;
  if (windows) {
    // Windows can't be asked who may write, so only a refused folder operation counts.
    return REFUSED.includes(code) && (syscall === "mkdir" || syscall === "chmod")
      ? cannotWrite(folder, code, "this Windows user can't write to it.", HINT.access) : undefined;
  }
  if (!info) return undefined;
  // Only its owner may set a folder's mode, so EPERM on another user's folder is about it even if it can be written.
  const others = uid !== undefined && info.uid !== uid;
  const denied = refusal(folder) ?? (code === "EPERM" && others && folder === failed ? code : undefined);
  if (denied === undefined) return undefined;
  const errno = code === "ENOENT" ? denied : code;
  if (denied === "EROFS") return cannotWrite(folder, errno, "the disk is read-only.", HINT.readOnlyDisk);

  const home = api.dirname(configDir);
  if (!exists(home)) {
    return { message: `The TinyCloud CLI can't create its folder ${shown(configDir)} (${errno}): the home folder ${shown(home)} doesn't exist, and this user can't create it.${unchanged}`, hint: HINT.noHome };
  }
  // Real paths (symlinks resolved), so a folder that links out of the home counts as outside it.
  const relative = api.relative(attempt(() => realpathSync(home)) ?? home, attempt(() => realpathSync(folder)) ?? folder);
  if (relative.startsWith("..") || api.isAbsolute(relative)) return cannotWrite(folder, errno, "it's outside the home folder.", HINT.elsewhere);
  const mode = (info.mode & 0o777).toString(8);
  if (!others) return cannotWrite(folder, errno, `it's read-only for this user (mode ${mode}).`, HINT.access);
  if (relative === "") return cannotWrite(folder, errno, "the home folder belongs to another user.", HINT.elsewhere);
  return cannotWrite(folder, errno, `it belongs to another user (owner ${shown((context.ownerOf ?? passwdOwner)(info.uid))}, mode ${mode}).`, HINT.access);
}
