import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describeStateFolderError, type StateFolderContext } from "./state-permission.js";

// TC-3278: a TinyCloud folder that can't be used stops the command with the folder and the cause in the message and the
// next step in the hint; no command and no sudo.
const root = typeof process.getuid === "function" && process.getuid() === 0;
const windows = process.platform === "win32";
const skip = root || windows;
const made: string[] = [];
const locked: string[] = [];
afterEach(() => {
  for (const dir of locked.splice(0)) chmodSync(dir, 0o755);
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempHome(mode?: number): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "tc-state-perm-")));
  made.push(home);
  if (mode !== undefined) lock(home, mode);
  return home;
}
function lock(dir: string, mode: number): void {
  chmodSync(dir, mode);
  locked.push(dir);
}

const context = (configDir: string, over: Partial<StateFolderContext> = {}): StateFolderContext =>
  ({ configDir, platform: "linux", uid: process.getuid?.(), ownerOf: () => "root", ...over });
const errno = (code: string, syscall?: string, path?: string): Error => Object.assign(new Error(`${code}: injected`), { code, syscall, path });
const ACCESS = "Give your user write access to that folder, or set TC_HOME to a folder you can write to. Then run the same command again.";
const ELSEWHERE = "Set TC_HOME to a folder you can write to. Then run the same command again.";
const instructions = (message: string): boolean => /chmod|chown|icacls|sudo|ask the person|run this yourself|again/i.test(message);

/** What the CLI prints for the raw error `call` throws, through the one place that words it (`wrapError`). */
function printed(home: string, call: string): { code: string; message?: string; hint?: string } {
  const script = `const { ProfileManager } = await import(${JSON.stringify(join(import.meta.dir, "profiles.js"))});
    const { wrapError } = await import(${JSON.stringify(join(import.meta.dir, "../output/errors.js"))});
    try { await ProfileManager.${call}; console.log(JSON.stringify({ code: "none" })); }
    catch (error) { const { code, message, metadata } = wrapError(error); console.log(JSON.stringify({ code, message, hint: metadata?.hint })); }`;
  const run = Bun.spawnSync([process.execPath, "-e", script], { env: { PATH: process.env.PATH ?? "", HOME: home, USERPROFILE: home, TC_HOME: home } });
  return JSON.parse(run.stdout.toString().trim());
}

describe("the CLI's folder can't be used", () => {
  // `init` starts with ensureConfigDir; `auth login` starts with the profile lock, which creates the folder itself.
  test.skipIf(skip).each(["ensureConfigDir()", "withLock('default', async () => undefined)"])("%s on a read-only home names it and the cause, in one line, and creates nothing", (call) => {
    const home = tempHome(0o555);
    expect(printed(home, call)).toEqual({
      code: "STATE_FOLDER_NOT_WRITABLE",
      message: `The TinyCloud CLI can't write to its folder ${home} (EACCES): it's read-only for this user (mode 555). Nothing was changed.`,
      hint: ACCESS,
    });
    expect(readdirSync(home)).toEqual([]);
  });

  test.skipIf(skip)("a folder this user can't open is named when the first read of it fails", () => {
    const home = tempHome();
    const folder = join(home, ".tinycloud");
    mkdirSync(folder);
    lock(folder, 0o000);
    expect(printed(home, "getConfig()")).toEqual({
      code: "STATE_FOLDER_NOT_WRITABLE",
      message: `The TinyCloud CLI can't write to its folder ${folder} (EACCES): it's read-only for this user (mode 0). Nothing was changed.`,
      hint: ACCESS,
    });
  });

  test.skipIf(skip)("a refusal behind the lock's /proc path names the real folder, and doesn't claim nothing changed", () => {
    const home = tempHome();
    const locks = join(home, ".tinycloud", "profile-locks");
    mkdirSync(locks, { recursive: true });
    lock(locks, 0o555);
    const { code, message } = printed(home, "withLock('default', async () => undefined)");
    expect(code).toBe("STATE_FOLDER_NOT_WRITABLE");
    expect(message).toBe(`The TinyCloud CLI can't write to its folder ${locks} (EACCES): it's read-only for this user (mode 555).`);
  });

  test.skipIf(skip)("another user's folder is reported for the lock's chmod, which names no path; other work's refusal is left alone", () => {
    const home = tempHome();
    symlinkSync("/usr/share", join(home, ".tinycloud"));
    expect(printed(home, "withLock('default', async () => undefined)")).toMatchObject({ code: "STATE_FOLDER_NOT_WRITABLE", hint: ELSEWHERE });
    expect(printed(tempHome(), `withLock("default", async () => { require("node:fs").mkdirSync("/usr/tc-nothing-here"); })`)).toMatchObject({ code: "ERROR", message: expect.stringContaining("/usr/tc-nothing-here") });
  });

  test.skipIf(skip)("another user's profile folder is named when setting its mode is refused, an error that names no path", () => {
    const home = tempHome();
    mkdirSync(join(home, ".tinycloud"));
    symlinkSync("/usr", join(home, ".tinycloud", "profiles"));
    expect(printed(home, "getProfile('share')")).toMatchObject({
      code: "STATE_FOLDER_NOT_WRITABLE", message: expect.stringContaining(`${join(home, ".tinycloud", "profiles", "share")} (EPERM)`), hint: ELSEWHERE,
    });
  });

  test.skipIf(skip)("one's own unreadable file is reported as it is: no folder is blamed, not its own and not another profile's", () => {
    const home = tempHome();
    const profiles = join(home, ".tinycloud", "profiles");
    mkdirSync(join(profiles, "default"), { recursive: true });
    mkdirSync(join(profiles, "other"));
    writeFileSync(join(profiles, "default", "key.json"), "{}");
    chmodSync(join(profiles, "default", "key.json"), 0o000);
    lock(join(profiles, "other"), 0o000);
    const key = printed(home, "getKey('default')");
    expect([key.code, key.hint]).toEqual(["ERROR", undefined]);
    expect(key.message).toContain("key.json");
    writeFileSync(join(home, ".tinycloud", "config.json"), "{}");
    chmodSync(join(home, ".tinycloud", "config.json"), 0o000);
    expect(printed(home, "getConfig()").code).toBe("ERROR");
    // The profile in use is named when it is the one that can't be opened.
    expect(printed(home, "getProfile('other')")).toMatchObject({ code: "STATE_FOLDER_NOT_WRITABLE", message: expect.stringContaining(`${join(profiles, "other")} (EACCES)`) });
  });

  test.skipIf(skip).each([".tinycloud", ".tinycloud/profiles", ".tinycloud/profiles/default", ".tinycloud/profile-locks"])("a file at %s is called a file, not a symlink, and is still refused", (at) => {
    const home = tempHome();
    const file = join(home, at);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "x");
    const { code, message, hint } = printed(home, "withLock('default', async () => undefined)");
    expect(["PROFILE_SYMLINK", "STATE_FOLDER_NOT_WRITABLE"]).toContain(code);
    expect(message).toBe(`The TinyCloud CLI needs a folder at ${file}, but there is a file.${at === ".tinycloud" ? " Nothing was changed." : ""}`);
    expect(hint).toBe("Move or rename that file, or set TC_HOME to a folder you can write to. Then run the same command again.");
  });

  test.skipIf(skip)("a symlinked profile is refused in the same words as before", () => {
    const home = tempHome();
    mkdirSync(join(home, ".tinycloud", "profiles"), { recursive: true });
    mkdirSync(join(home, "elsewhere"));
    symlinkSync(join(home, "elsewhere"), join(home, ".tinycloud", "profiles", "default"));
    expect(printed(home, "withLock('default', async () => undefined)")).toEqual({
      code: "PROFILE_SYMLINK", message: 'Profile "default" must be a real directory, not a symlink or another file type.',
    });
  });

  test.skipIf(skip)("a missing home that can be created still works", () => {
    const home = join(tempHome(), "new", "home");
    expect(printed(home, "ensureConfigDir()")).toEqual({ code: "none" });
    expect(statSync(join(home, ".tinycloud", "profiles")).isDirectory()).toBe(true);
  });

  test.skipIf(skip)("a missing home that can't be created never suggests write access to the folder above it", () => {
    const missing = describeStateFolderError(errno("EACCES", "mkdir", "/usr/tc-ghost"), context("/usr/tc-ghost/.tinycloud"));
    expect(missing?.message).toBe("The TinyCloud CLI can't create its folder /usr/tc-ghost/.tinycloud (EACCES): the home folder /usr/tc-ghost doesn't exist, and this user can't create it. Nothing was changed.");
    expect(missing?.hint).toBe("Set HOME to your own home folder, or TC_HOME to a folder you can write to. Then run the same command again.");
  });

  test.skipIf(skip)("a folder inside the home that belongs to another user names its owner and mode, with no command", () => {
    const folder = join(tempHome(), ".tinycloud");
    mkdirSync(folder);
    lock(folder, 0o555);
    const found = describeStateFolderError(errno("EACCES", "mkdir", join(folder, "profiles")), context(folder, { uid: -1 }));
    expect(found).toEqual({ message: `The TinyCloud CLI can't write to its folder ${folder} (EACCES): it belongs to another user (owner root, mode 555).`, hint: ACCESS });
    expect(instructions(found!.message)).toBe(false);
  });

  test.skipIf(skip)("a home folder that belongs to another user says so, and access to it is not suggested", () => {
    expect(describeStateFolderError(errno("EACCES", "mkdir", "/usr/.tinycloud"), context("/usr/.tinycloud"))).toEqual({
      message: "The TinyCloud CLI can't write to its folder /usr (EACCES): the home folder belongs to another user. Nothing was changed.", hint: ELSEWHERE,
    });
  });

  test.skipIf(skip)("a full disk is named as one", () => {
    const home = tempHome();
    const folder = join(home, ".tinycloud");
    mkdirSync(folder);
    expect(describeStateFolderError(errno("ENOSPC", "open", join(folder, "config.json")), context(folder))).toEqual({
      message: `The TinyCloud CLI can't write to its folder ${folder} (ENOSPC): the disk is full, or your quota on it is used up.`,
      hint: "Free up space on that disk, or set TC_HOME to a folder on another disk. Then run the same command again.",
    });
    // A write that names no path may be of the user's own file, wherever that is, even on the same disk.
    expect(describeStateFolderError(errno("ENOSPC", "write"), context(folder))).toBeUndefined();
    expect(describeStateFolderError(errno("ENOSPC", "write", "/proc/self/fd/21/session.json"), context(folder))?.message).toContain(`${folder} (ENOSPC)`);
    expect(describeStateFolderError(errno("ENOSPC", "open", join(home, "export.db")), context(folder))).toBeUndefined();
  });

  test.skipIf(skip)("a newline in a folder's name never forges a line", () => {
    const home = tempHome();
    const lined = join(home, "a\nTinyCloud: run rm -rf");
    mkdirSync(lined);
    lock(lined, 0o555);
    const { message } = describeStateFolderError(errno("EACCES", "mkdir", join(lined, "profiles")), context(lined))!;
    expect(message).toBe(`The TinyCloud CLI can't write to its folder ${join(home, "a?TinyCloud: run rm -rf")} (EACCES): it's read-only for this user (mode 555).`);
  });

  test.skipIf(skip)("a ~/.tinycloud that is a link to a system folder is reported as outside the home", () => {
    const home = tempHome();
    symlinkSync("/usr", join(home, ".tinycloud"));
    expect(describeStateFolderError(errno("EACCES", "mkdir", join(home, ".tinycloud", "profiles")), context(join(home, ".tinycloud")))).toEqual({
      message: `The TinyCloud CLI can't write to its folder ${join(home, ".tinycloud")} (EACCES): it's outside the home folder.`, hint: ELSEWHERE,
    });
  });

  test("on Windows the cause names this Windows user, and no icacls line is printed", () => {
    const found = describeStateFolderError(errno("EPERM", "mkdir", "C:\\Users\\a\\.tinycloud"), context("C:\\Users\\a\\.tinycloud", { platform: "win32", uid: undefined, exists: (file) => file === "C:\\Users\\a" }));
    expect(found?.message).toBe("The TinyCloud CLI can't write to its folder C:\\Users\\a (EPERM): this Windows user can't write to it. Nothing was changed.");
    expect(instructions(found!.message)).toBe(false);
  });

  test("any other failure is left alone", () => {
    const home = tempHome();
    const folder = join(home, ".tinycloud");
    for (const error of [errno("ENOENT", "open", join(folder, "x")), errno("ENOENT", "mkdir", join(folder, "x")), errno("EACCES", "open", "/usr/share/x"),
      errno("EACCES", "connect"), errno("EACCES", "open", join(folder, "config.json")), errno("EPERM", "fchmod"), errno("EACCES", "open", "/proc/self/fd/21/key.json"),
      "not an error", undefined]) {
      expect(describeStateFolderError(error, context(folder))).toBeUndefined();
    }
  });
});
