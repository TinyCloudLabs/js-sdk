import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  activeVersion,
  LEASE_MAX_AGE_MS,
  liveLeases,
  markVerified,
  packageDirForModuleUrl,
  processStartTime,
  versionPackageDir,
  versionsRoot,
  writeFileAtomic,
  writeLease,
  writePointer,
} from "./versions.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), "tc4276-versions-"));
  dirs.push(dir);
  return dir;
}

function installVersion(root: string, version: string) {
  const packageDir = versionPackageDir(root, version);
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(join(packageDir, "package.json"), JSON.stringify({ name: "@tinycloud/cli", version }));
  markVerified(join(root, version), version, "sha512-fake");
  return packageDir;
}

describe("versions root", () => {
  test("TC_VERSIONS_DIR overrides ~/.tinycloud/versions", () => {
    expect(versionsRoot({}, "/home/u")).toBe("/home/u/.tinycloud/versions");
    expect(versionsRoot({ TC_VERSIONS_DIR: "/srv/qa/versions" }, "/home/u")).toBe("/srv/qa/versions");
  });
});

describe("active version", () => {
  test("a pointer whose version isn't a plain version number is ignored", () => {
    const dir = scratch();
    const root = join(dir, "versions");
    installVersion(root, "1.9.5");
    writeFileAtomic(join(root, "current.json"), JSON.stringify({ version: "../1.9.5", base: "1.9.4", auto: true, pinned: false }));
    expect(activeVersion(root, join(dir, "base"), "1.9.4").version).toBe("1.9.4");
  });

  test("a staged copy inside the versions root always runs itself", () => {
    const dir = scratch();
    const root = join(dir, "versions");
    const staged = installVersion(root, "1.9.5");
    installVersion(root, "1.9.6");
    writePointer(root, { version: "1.9.6", base: "1.9.5", auto: true, pinned: false });
    expect(activeVersion(root, staged, "1.9.5")).toEqual({ version: "1.9.5", packageDir: staged });
  });
});

describe("leases", () => {
  test("a lease lasts while its process runs; an exited process's lease is dropped", () => {
    const root = join(scratch(), "versions");
    const release = writeLease(root, { version: "1.9.5", courier: true });
    writeFileAtomic(join(root, ".leases", "999999.json"), JSON.stringify({ pid: 999999, version: "1.9.4", courier: true }));
    expect(liveLeases(root, (pid) => pid === process.pid)).toEqual([{ pid: process.pid, version: "1.9.5", courier: true }]);
    expect(liveLeases(root, () => true)).toEqual([{ pid: process.pid, version: "1.9.5", courier: true }]);
    release();
    expect(liveLeases(root)).toEqual([]);
  });

  test("this process's fresh lease is live and records when the process started", () => {
    const root = join(scratch(), "versions");
    const release = writeLease(root, { version: "1.9.5", courier: false });
    const start = processStartTime(process.pid);
    expect(start).not.toBeNull();
    expect(JSON.parse(readFileSync(join(root, ".leases", `${process.pid}.json`), "utf8")).start).toBe(start);
    expect(liveLeases(root)).toEqual([{ pid: process.pid, version: "1.9.5", courier: false }]);
    release();
  });

  test("a lease whose pid now belongs to a process started at another time is stale", () => {
    const root = join(scratch(), "versions");
    const start = processStartTime(process.pid)!;
    // The same pid, started a minute earlier: a process that exited and whose pid this one reused.
    const earlier = start.startsWith("@") ? `@${Number(start.slice(1)) - 60_000}` : start.replace(/\d+$/, (ticks) => String(Number(ticks) - 6000));
    const file = join(root, ".leases", `${process.pid}.json`);
    writeFileAtomic(file, JSON.stringify({ pid: process.pid, version: "1.9.4", courier: true, start: earlier }));
    expect(liveLeases(root)).toEqual([]);
    expect(existsSync(file)).toBe(false);
  });

  test("a lease not renewed for 24 h is stale even while its pid and start time match", () => {
    const root = join(scratch(), "versions");
    const file = join(root, ".leases", `${process.pid}.json`);
    writeFileAtomic(file, JSON.stringify({ pid: process.pid, version: "1.9.4", courier: true, start: processStartTime(process.pid) }));
    expect(liveLeases(root)).toHaveLength(1);
    const old = new Date(Date.now() - LEASE_MAX_AGE_MS - 60_000);
    utimesSync(file, old, old);
    expect(liveLeases(root)).toEqual([]);
    expect(existsSync(file)).toBe(false);
  });
});

describe("packageDirForModuleUrl", () => {
  test("resolves package root from source helpers, dist entries, dist chunks, Windows URLs, and ancestor chunks dirs", () => {
    const repoPkg = fileURLToPath("file:///repo/packages/cli/");
    expect(packageDirForModuleUrl("file:///repo/packages/cli/src/lib/versions.ts")).toBe(repoPkg);
    expect(packageDirForModuleUrl("file:///repo/packages/cli/dist/index.js")).toBe(repoPkg);
    expect(packageDirForModuleUrl("file:///repo/packages/cli/dist/chunks/chunk-ABC123.js")).toBe(repoPkg);
    expect(
      packageDirForModuleUrl("file:///C:/Users/sam/node_modules/@tinycloud/cli/dist/chunks/chunk-ABC123.js"),
    ).toBe(fileURLToPath("file:///C:/Users/sam/node_modules/@tinycloud/cli/"));
    expect(packageDirForModuleUrl("file:///tmp/chunks/node_modules/@tinycloud/cli/dist/index.js")).toBe(
      fileURLToPath("file:///tmp/chunks/node_modules/@tinycloud/cli/"),
    );
  });
});
