import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureLocalNodeDirs, ensureNodeSecretEnv, readNodeSecretEnvForSpawn, redactSecret, resolveLocalNodePaths } from "./local-node.js";
import { resolveNodeSyncTarget } from "./node-sync.js";

const tempDirs: string[] = [];
const ADMIN = "admin-secret-value-0123456789";

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function nodeWithAdminLine(line: string) {
  const home = mkdtempSync(join(tmpdir(), "tc-local-node-admin-"));
  tempDirs.push(home);
  const paths = resolveLocalNodePaths({ homeDir: home });
  ensureLocalNodeDirs(paths);
  ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
  writeFileSync(paths.envFile, `${readFileSync(paths.envFile, "utf8")}${line}\n`, { mode: 0o600 });
  writeFileSync(paths.stateFile, JSON.stringify({ version: 1, port: 8799, url: "http://127.0.0.1:8799", envFile: paths.envFile }), "utf8");
  return paths;
}

describe("node.env admin secret line", () => {
  test("an admin secret line, as the node sync hint suggests, keeps local node commands working", () => {
    const paths = nodeWithAdminLine(`TINYCLOUD_ADMIN_SECRET=${ADMIN}`);
    expect(ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root })).toMatchObject({ created: false, rotated: false });
    const spawnEnv = readNodeSecretEnvForSpawn(paths.envFile);
    expect(spawnEnv.TINYCLOUD_ADMIN_SECRET).toBe(ADMIN);
    expect(spawnEnv.TINYCLOUD_KEYS__TYPE).toBe("Static");
    expect(resolveNodeSyncTarget({ host: "http://127.0.0.1:8799", paths, env: {} }).adminSecret).toBe(ADMIN);
  });

  test("a quoted admin secret is read without its quotes", () => {
    const paths = nodeWithAdminLine(`TINYCLOUD_ADMIN_SECRET="${ADMIN}"`);
    expect(readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_ADMIN_SECRET).toBe(ADMIN);
  });

  test("rotating the key secret keeps the admin secret line", () => {
    const paths = nodeWithAdminLine(`TINYCLOUD_ADMIN_SECRET=${ADMIN}`);
    const before = readNodeSecretEnvForSpawn(paths.envFile).TINYCLOUD_KEYS__SECRET;
    expect(ensureNodeSecretEnv(paths.envFile, { rotate: true, stopAt: paths.root }).rotated).toBe(true);
    const after = readNodeSecretEnvForSpawn(paths.envFile);
    expect(after.TINYCLOUD_KEYS__SECRET).not.toBe(before);
    expect(after.TINYCLOUD_ADMIN_SECRET).toBe(ADMIN);
  });

  test("other directives are still refused", () => {
    const paths = nodeWithAdminLine("TINYCLOUD_OTHER=1");
    expect(() => readNodeSecretEnvForSpawn(paths.envFile)).toThrow(expect.objectContaining({ code: "NODE_ENV_INVALID" }));
    const spaced = nodeWithAdminLine("TINYCLOUD_ADMIN_SECRET=has space");
    expect(() => readNodeSecretEnvForSpawn(spaced.envFile)).toThrow(expect.objectContaining({ code: "NODE_ENV_INVALID" }));
  });

  test("without an admin line the spawn environment is unchanged", () => {
    const home = mkdtempSync(join(tmpdir(), "tc-local-node-admin-"));
    tempDirs.push(home);
    const paths = resolveLocalNodePaths({ homeDir: home });
    ensureLocalNodeDirs(paths);
    ensureNodeSecretEnv(paths.envFile, { stopAt: paths.root });
    expect(Object.keys(readNodeSecretEnvForSpawn(paths.envFile)).sort()).toEqual(["TINYCLOUD_KEYS__SECRET", "TINYCLOUD_KEYS__TYPE"]);
  });

  test("log text never shows the admin secret", () => {
    const paths = nodeWithAdminLine(`TINYCLOUD_ADMIN_SECRET=${ADMIN}`);
    const redacted = redactSecret(`TINYCLOUD_ADMIN_SECRET=${ADMIN} then ${ADMIN}`, paths.envFile);
    expect(redacted).not.toContain(ADMIN);
  });
});
