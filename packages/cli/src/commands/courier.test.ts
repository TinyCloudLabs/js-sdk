import { beforeAll, describe, expect, test } from "bun:test";
import { Command } from "commander";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_GRANT } from "@tinycloud/courier";
import { registerCourierCommand } from "./courier.ts";
import { afterAll } from "bun:test";

// Runs the built CLI (`bun run --cwd packages/cli build` first) under Node, as users do.
const CLI = fileURLToPath(new URL("../../dist/index.js", import.meta.url));

// TC-2300: `courier init --request` creates an OpenKey approval link at the links API. The spawned CLI answers that call
// from a local stub (loaded with NODE_OPTIONS); the origin is unresolvable, so a missing stub fails instead of reaching a real service.
const previousEnv = { NODE_OPTIONS: process.env.NODE_OPTIONS, TC_LINKS_API_ORIGIN: process.env.TC_LINKS_API_ORIGIN };
process.env.TC_LINKS_API_ORIGIN = "https://links.fixture.invalid";
process.env.NODE_OPTIONS = `--import=${new URL("../../../courier/test/support/fake-links-fetch.mjs", import.meta.url).href}`;
afterAll(() => {
  for (const [name, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});

function tc(args: string[]) {
  const home = mkdtempSync(join(tmpdir(), "tc-courier-"));
  const result = spawnSync("node", [CLI, ...args], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, TC_HOME: join(home, ".tinycloud"), COURIER_HOME: join(home, ".courier"), NO_COLOR: "1" },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, home };
}

describe("tc courier", () => {
  beforeAll(() => {
    if (!existsSync(CLI)) throw new Error(`Build the CLI first: ${CLI} is missing.`);
  });

  test("--help prints Courier usage without the tc banner", () => {
    const result = tc(["courier", "--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout.startsWith("tc courier —")).toBe(true);
    expect(result.stderr).toBe("");
  });

  test("manifest prints the bundled Courier agent grant", () => {
    const result = tc(["courier", "manifest"]);
    expect(result.code).toBe(0);
    const manifest = JSON.parse(result.stdout);
    expect(manifest.space).toBe("agents");
    expect(manifest.permissions).toEqual(AGENT_GRANT);
  });

  for (const argv of [
    ["--profile", "p", "courier", "manifest"],
    ["-vp", "p", "courier", "manifest"],
    ["-qH", "https://node.example", "courier", "manifest"],
    ["-vpp", "courier", "manifest"],
    ["-Hhttps://node.example", "courier", "manifest"],
    ["--profile=p", "courier", "manifest"],
    ["--json", "courier", "manifest"],
    ["--", "courier", "manifest"],
    ["-v", "--", "courier", "manifest"],
  ]) {
    test(`tc ${argv.join(" ")} is rejected`, () => {
      const result = tc(argv);
      expect(result.code).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("~/.courier");
    });
  }

  test("tc options before courier never let tc consume Courier's --host", () => {
    const result = tc(["-vp", "p", "courier", "init", "--request", "--host", "https://node.example"]);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
    expect(existsSync(join(result.home, ".courier"))).toBe(false);
  });

  test("the Commander courier command refuses instead of running Courier", async () => {
    const program = new Command().exitOverride().configureOutput({ writeErr: () => {} })
      .option("-H, --host <url>");
    registerCourierCommand(program);
    await expect(program.parseAsync(["courier", "init", "--request", "--host", "https://node.example"], { from: "user" }))
      .rejects.toMatchObject({ exitCode: 2, code: "tc.courier.options" });
  });

  test("unknown Courier command is a usage error", () => {
    const result = tc(["courier", "frobnicate"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Unknown command");
  });

  test("errors name tc courier", () => {
    const result = tc(["courier", "init", "--resume"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("tc courier: [no-grant]");
    expect(result.stderr).toContain("`tc courier init`");
  });

  test("--host and --openkey-host reach Courier, not tc", () => {
    const result = tc(["courier", "init", "--request", "--host", "https://node.example", "--openkey-host", "https://ok.example"]);
    expect(result.code).toBe(0);
    const request = JSON.parse(result.stdout);
    expect(request.host).toBe("https://node.example");
    expect(request.openkeyUrl).toMatch(/^https:\/\/ok\.example\/a\/[a-z2-7]{26}#v=4&/);
  });

  test("tc --help lists courier", () => {
    const result = tc(["--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^\s+courier \[args\.\.\.\]/m);
  });

  test("unified MLS guide examples work and removed legacy flags exit 2", () => {
    const botConn = tc(["courier", "connect", "--profile", "bot", "--host", "https://node.example"]);
    expect(botConn.code).toBe(0);
    const botJson = JSON.parse(botConn.stdout.trim());
    expect(botJson.state).toBe("awaiting-grant");
    expect(botJson.profile).toBe("bot");

    for (const helpArgs of [
      ["courier", "invite", "--help"],
      ["courier", "join", "--help"],
      ["courier", "room", "--help"],
      ["courier", "credential", "--help"],
    ]) {
      const h = tc(helpArgs);
      expect(h.code).toBe(0);
    }

    const help = tc(["courier", "--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("room create <name>");
    expect(help.stdout).toContain("invite off <invite-id>");
    expect(help.stdout).toContain("--once | --for <who> | --anyone");
    expect(help.stdout).toContain("credential acquire --x @<handle>");
    expect(help.stdout).not.toContain("channel create");
    expect(help.stdout).not.toContain("--visibility");
    expect(help.stdout).not.toContain("--admitter");
    const inviteHelp = tc(["courier", "invite", "--help"]);
    expect(inviteHelp.stdout).toContain("--once");
    expect(inviteHelp.stdout).toContain("--for <who>");
    expect(inviteHelp.stdout).toContain("--anyone");
    expect(inviteHelp.stdout).toContain("invite off <invite-id>");

    for (const removed of [
      ["courier", "invite", "--session", "s1"],
      ["courier", "invite", "serve", "inv_1"],
      ["courier", "send", "--thread", "t1", "--text", "hi"],
      ["courier", "send", "--channel", "c1", "--text", "hi"],
      ["courier", "invite", "c1", "--admitter", "a1"],
      ["courier", "invite", "c1", "--ttl", "1h"],
      ["courier", "invite", "c1", "--recipient", "bob@example.com"],
      ["courier", "invite", "c1", "--person", "bob@example.com"],
      ["courier", "channel", "create", "ops"],
      ["courier", "connect", "--owner", "--profile", "owner", "--host", "https://node.example"],
      ["courier", "connect", "--rebind", "--profile", "bot"],
      ["courier", "agent", "add", "bot"],
      ["courier", "room", "members", "r1"],
      ["courier", "backup"],
      ["courier", "restore"],
    ]) {
      const bad = tc(removed);
      expect(bad.code).toBe(2);
    }
  }, 15_000);

  test("watch --help documents every watcher flag and malformed watcher flags exit 2", () => {
    const h = tc(["courier", "watch", "--help"]);
    expect(h.code).toBe(0);
    for (const text of [
      "--profile", "--interval", "--once", "--all", "--webhook", "--webhook-secret-file", "--wake", "--exec",
      "--notify", "--debounce", "--wake-budget", "--wake-timeout", "--install-systemd", "--install-launchd",
      "ready", "wake", "grant-renewal", "grant-renewed", "grant-expired", "webhook-signature",
    ]) {
      expect(h.stdout).toContain(text);
    }

    for (const bad of [
      ["courier", "watch", "--wake", "sometimes"],
      ["courier", "watch", "--notify", "exec"],
      ["courier", "watch", "--install-systemd", "--install-launchd"],
      ["courier", "watch", "--webhook", "http://hooks.example.com/x"],
      ["courier", "watch", "--thread", "t1"],
    ]) {
      expect(tc(bad).code).toBe(2);
    }
  }, 15_000);
});

