import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { cliErrorFromService } from "../output/errors.js";
import { secretsListAuthHint } from "./secrets.js";

const REPO_ROOT = resolve(import.meta.dir, "../../../..");
const CLI_ENTRY = resolve(import.meta.dir, "../index.ts");

const tempHomes: string[] = [];

function createTempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), "tc-secrets-list-auth-"));
  tempHomes.push(dir);
  return dir;
}

function runCli(home: string, args: string[]) {
  const res = spawnSync(process.execPath, [CLI_ENTRY, ...args], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      HOME: home,
      TC_HOME: home,
      TINYCLOUD_NO_UPDATE: "1",
    },
    encoding: "utf8",
  });
  const combined = (res.stderr || res.stdout || "").trim();
  let json: { error?: { code?: string; message?: string; hint?: string } } | undefined;
  try {
    json = JSON.parse(combined);
  } catch {
    json = undefined;
  }
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

afterEach(() => {
  while (tempHomes.length > 0) {
    rmSync(tempHomes.pop()!, { recursive: true, force: true });
  }
});

describe("secretsListAuthHint unit behavior (TC-4765, TC-3537)", () => {
  test("builds actionable --no-popup hint for global and scoped secret lists without --paste", () => {
    const globalHint = secretsListAuthHint("agent");
    expect(globalHint).toContain("--profile agent auth login --method openkey --no-popup");
    expect(globalHint).toContain("--cap tinycloud.kv:secrets:vault/secrets/:list --no-popup");
    expect(globalHint).not.toContain("--paste");

    const scopedHint = secretsListAuthHint("agent", { scope: "team" });
    expect(scopedHint).toContain("--cap tinycloud.kv:secrets:vault/secrets/scoped/team/:list --no-popup");
    expect(scopedHint).not.toContain("--paste");

    const customSpaceHint = secretsListAuthHint("agent", { scope: "team", space: "custom" });
    expect(customSpaceHint).toContain("--cap tinycloud.kv:custom:vault/secrets/scoped/team/:list --no-popup");
  });

  test("cliErrorFromService maps DataVaultService AUTH_UNAUTHORIZED (401) and PERMISSION_DENIED (403) accurately", () => {
    const unauth = cliErrorFromService({
      code: "AUTH_UNAUTHORIZED",
      message: "Failed to list vault keys: Unauthenticated",
      status: 401,
      meta: { status: 401 },
    });
    expect(unauth.code).toBe("AUTH_REQUIRED");
    expect(unauth.exitCode).toBe(3);

    const denied = cliErrorFromService({
      code: "PERMISSION_DENIED",
      message: "Failed to list vault keys: Forbidden",
      status: 403,
      meta: { status: 403 },
    });
    expect(denied.code).toBe("PERMISSION_DENIED");
    expect(denied.exitCode).toBe(5);
  });
});

describe("tinycloud secrets list AUTH_REQUIRED hints end-to-end (TC-4765)", () => {
  test("fresh --key-only profile receives actionable AUTH_REQUIRED hint for global and --scope team list", () => {
    const home = createTempHome();
    const init = runCli(home, ["init", "--name", "repro-key", "--key-only", "--json"]);
    expect(init.status).toBe(0);

    const globalList = runCli(home, ["--profile", "repro-key", "secrets", "list", "--json"]);
    expect(globalList.status).toBe(3);
    expect(globalList.json?.error?.code).toBe("AUTH_REQUIRED");
    expect(globalList.json?.error?.hint).toContain("--profile repro-key auth login --method openkey --no-popup");
    expect(globalList.json?.error?.hint).toContain("--cap tinycloud.kv:secrets:vault/secrets/:list --no-popup");
    expect(globalList.json?.error?.hint).not.toContain("--paste");

    const scopedList = runCli(home, ["--profile", "repro-key", "secrets", "list", "--scope", "team", "--json"]);
    expect(scopedList.status).toBe(3);
    expect(scopedList.json?.error?.code).toBe("AUTH_REQUIRED");
    expect(scopedList.json?.error?.hint).toContain("--cap tinycloud.kv:secrets:vault/secrets/scoped/team/:list --no-popup");
  }, 15_000);

  test("delegate-session without session receives actionable AUTH_REQUIRED hint", () => {
    const home = createTempHome();
    const created = runCli(home, ["profile", "create", "repro-del", "--posture", "delegate-session", "--json"]);
    expect(created.status).toBe(0);

    const delList = runCli(home, ["--profile", "repro-del", "secrets", "list", "--json"]);
    expect(delList.status).toBe(3);
    expect(delList.json?.error?.code).toBe("AUTH_REQUIRED");
    expect(delList.json?.error?.hint).toContain("--profile repro-del");
    expect(delList.json?.error?.hint).toContain("tinycloud.kv:secrets:vault/secrets/:list");
  }, 15_000);

  test("signed-out profile receives actionable AUTH_REQUIRED hint", () => {
    const home = createTempHome();
    const initLocal = runCli(home, ["init", "--name", "repro-out", "--key-only", "--json"]);
    expect(initLocal.status).toBe(0);
    const logout = runCli(home, ["--profile", "repro-out", "auth", "logout", "--json"]);
    expect(logout.status).toBe(0);

    const signedOutList = runCli(home, ["--profile", "repro-out", "secrets", "list", "--json"]);
    expect(signedOutList.status).toBe(3);
    expect(signedOutList.json?.error?.code).toBe("AUTH_REQUIRED");
    expect(signedOutList.json?.error?.hint).toContain("--profile repro-out");
    expect(signedOutList.json?.error?.hint).toContain("--no-popup");
  }, 15_000);
});
