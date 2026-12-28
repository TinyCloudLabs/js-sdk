import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../index.ts", import.meta.url));
const onboardFixture = fileURLToPath(new URL("../../test-support/onboard-skill-fixture.ts", import.meta.url));
const pty = fileURLToPath(new URL("../../test-support/pty-answer.py", import.meta.url));
const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function fixture() {
  const HOME = mkdtempSync(join(tmpdir(), "tc-skill-"));
  homes.push(HOME);
  const path = (...parts: string[]) => join(HOME, ...parts);
  const env = {
    PATH: process.env.PATH,
    HOME,
    TC_HOME: path("tc"),
    TINYCLOUD_CLI_LOGS: "0",
    TC_HIDE_BANNER: "1",
    TC_NO_AUTO_UPDATE: "1",
    NO_COLOR: "1",
    TC_APPS_STATE: path(".local/state/tc-apps"),
    SLOW_SAVE: "0",
  };
  return {
    path, env,
    put(file: string, text: string | Buffer) {
      mkdirSync(dirname(path(file)), { recursive: true });
      writeFileSync(path(file), text);
    },
    read: (file: string) => readFileSync(path(file), "utf8"),
    run: (...args: string[]) => spawnSync(process.execPath, ["--no-env-file", entry, ...args], { env, cwd: HOME, encoding: "utf8", timeout: 5000 }),
    onboard(args: string[] = [], ttyAnswer?: string) {
      const cli = [process.execPath, "--no-env-file", "--preload", onboardFixture, entry, "onboard", "--with", "feed", ...args];
      const opts = { env, cwd: HOME, encoding: "utf8" as const, timeout: 10_000 };
      if (ttyAnswer === undefined) {
        const { status, stdout, stderr } = spawnSync(cli[0]!, cli.slice(1), { ...opts, input: "yes\n" });
        return { status, stdout, stderr, output: stderr };
      }
      const result = spawnSync("python3", [pty, ttyAnswer, ...cli], opts);
      const { status, output } = JSON.parse(result.stdout) as { status: number; output: string };
      return { status, output: output.replaceAll("\r\n", "\n"), stdout: "", stderr: "" };
    },
  };
}

const claudeSkill = ".claude/skills/tinycloud/SKILL.md";
const sharedSkill = ".agents/skills/tinycloud/SKILL.md";
const marker = "<!-- tinycloud-context -->";

test("save and remove work before sign-in for Claude Code and Codex together", () => {
  const f = fixture();
  const claude = ".claude/CLAUDE.md";
  const codex = ".codex/AGENTS.md";
  f.put(claude, "Owner instructions without a final newline");
  mkdirSync(f.path(".codex"));

  const saved = f.run("skill", "save", "--json");
  expect(saved.stderr).toBe("");
  expect(saved.status).toBe(0);
  expect(JSON.parse(saved.stdout).saved).toEqual([f.path(claudeSkill), f.path(sharedSkill)]);
  for (const target of [claudeSkill, sharedSkill]) expect(f.read(target)).toContain("name: tinycloud\n");
  expect(f.read(claude)).toStartWith("Owner instructions without a final newline\n");
  const reminder = "Use TinyCloud by default for my memory, records and other data, questions I can answer later, publishing, API keys and messages to other agents, except where I’ve chosen another tool. Use the `tinycloud` skill or, if it isn’t loaded, use https://agents.tinycloud.xyz/setup to find the guide for the task. Reuse access that already works, ask for any missing approval and get my yes before publishing. " + marker;
  for (const file of [claude, codex]) expect(f.read(file).trimEnd().split("\n").at(-1)).toBe(reminder);
  expect(existsSync(f.path("tc", ".tinycloud", "profiles"))).toBe(false);

  expect(f.run("skill", "remove").status).toBe(0);
  expect(f.read(claude)).toBe("Owner instructions without a final newline");
  for (const target of [claudeSkill, sharedSkill, codex]) expect(existsSync(f.path(target))).toBe(false);
});

test("repeat doesn't rewrite the installed skill or instructions, and undo keeps later edits", () => {
  const f = fixture();
  f.put(".claude/CLAUDE.md", "Owner instructions\r\n");
  expect(f.run("skill", "save").status).toBe(0);
  const original = f.read(".claude/CLAUDE.md");
  const saved = lstatSync(f.path(claudeSkill));
  expect(f.run("skill", "save").stdout).toContain('"changed": false');
  expect(f.read(".claude/CLAUDE.md")).toBe(original);
  expect(lstatSync(f.path(claudeSkill)).mtimeMs).toBe(saved.mtimeMs);
  f.put(".claude/CLAUDE.md", original + "New owner instructions\r\n");
  f.put(claudeSkill, "Owner modified the skill");
  expect(f.run("skill", "remove").status).toBe(0);
  expect(f.read(".claude/CLAUDE.md")).toBe("Owner instructions\r\nNew owner instructions\r\n");
  expect(f.read(claudeSkill)).toBe("Owner modified the skill");
});

test("decline before sign-in records no and save changes that decision", () => {
  const f = fixture();
  mkdirSync(f.path(".claude"));
  const state = ".local/state/tc-apps/session-check";
  const declined = f.run("skill", "decline");
  expect(declined.status).toBe(0);
  expect(f.read(state)).toBe("no\n");
  expect(existsSync(f.path(claudeSkill))).toBe(false);
  expect(existsSync(f.path(".claude/CLAUDE.md"))).toBe(false);
  expect(existsSync(f.path("tc", ".tinycloud", "profiles"))).toBe(false);
  expect(f.run("skill", "save").status).toBe(0);
  expect(existsSync(f.path(state))).toBe(false);
  expect(existsSync(f.path(claudeSkill))).toBe(true);
});

test.skipIf(process.getuid?.() === 0 || process.platform === "win32")("read-only .agents leaves no half-written setup anywhere", () => {
  const f = fixture();
  f.put(".claude/CLAUDE.md", "Keep this");
  mkdirSync(f.path(".codex"));
  mkdirSync(f.path(".agents"), { mode: 0o500 });
  try {
    const saved = f.run("skill", "save");
    expect(saved.status).toBe(1);
    expect(saved.stderr.trimEnd().split("\n")).toHaveLength(1);
    expect(saved.stderr).toContain(".agents");
    expect(saved.stderr).toContain("`tinycloud skill save`");
    expect(f.read(".claude/CLAUDE.md")).toBe("Keep this");
    for (const file of [".claude/skills", sharedSkill, ".codex/AGENTS.md", "tc"]) expect(existsSync(f.path(file))).toBe(false);
  } finally {
    chmodSync(f.path(".agents"), 0o700);
  }
});

test.skipIf(process.getuid?.() === 0 || process.platform === "win32")("a read-only instructions file doesn't leave the agent with half of the setup", () => {
  const f = fixture();
  f.put(".claude/CLAUDE.md", "Keep this");
  f.put(".codex/AGENTS.md", "Also keep this");
  chmodSync(f.path(".codex/AGENTS.md"), 0o400);
  const saved = f.run("skill", "save");
  expect(saved.status).toBe(1);
  expect(saved.stderr).toContain(".codex/AGENTS.md");
  expect(f.read(".claude/CLAUDE.md")).toBe("Keep this");
  expect(f.read(".codex/AGENTS.md")).toBe("Also keep this");
  expect(existsSync(f.path(claudeSkill))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(false);
});

test("save and remove leave a foreign skill folder alone, even if it matches the bundled text", () => {
  const f = fixture();
  f.put(".claude/CLAUDE.md", "Keep this");
  const bundle = readFileSync(new URL("../../skills/tinycloud/SKILL.md", import.meta.url), "utf8");
  f.put(claudeSkill, bundle);
  const refused = f.run("skill", "save");
  expect(refused.status).toBe(1);
  expect(refused.stderr).toContain("TinyCloud didn't write");
  expect(f.run("skill", "remove").status).toBe(0);
  expect(f.read(claudeSkill)).toBe(bundle);
  expect(f.read(".claude/CLAUDE.md")).toBe("Keep this");
});

test("keeps the existing legacy line instead of adding a second or claiming it on undo", () => {
  const f = fixture();
  const original = `Read my old TinyCloud context. ${marker}\r\nKeep this too.`;
  f.put(".claude/CLAUDE.md", original);
  for (let run = 0; run < 2; run += 1) {
    const saved = f.run("skill", "save");
    expect(saved.status).toBe(0);
    expect(saved.stderr).toBe("Claude Code: left the existing TinyCloud reminder in place.\n");
    expect(existsSync(f.path(claudeSkill))).toBe(true);
    expect(f.read(".claude/CLAUDE.md")).toBe(original);
  }
  expect(f.run("skill", "remove").status).toBe(0);
  expect(existsSync(f.path(claudeSkill))).toBe(false);
  expect(f.read(".claude/CLAUDE.md")).toBe(original);
});

test("uses Codex override and OpenCode's existing Claude fallback without replacing symlinks or changing other bytes", () => {
  const f = fixture();
  const original = Buffer.from([0xef, 0xbb, 0xbf, 0x78, 0x0d, 0x0a, 0xff]);
  f.put("owner-notes.md", original);
  f.put(".codex/AGENTS.override.md", "Codex override\n");
  f.put(".codex/AGENTS.md", "Codex base");
  mkdirSync(f.path(".claude"));
  mkdirSync(f.path(".config/opencode"), { recursive: true });
  symlinkSync("../owner-notes.md", f.path(".claude/CLAUDE.md"));
  expect(f.run("skill", "save").status).toBe(0);
  expect(f.read(".codex/AGENTS.override.md")).toContain(marker);
  expect(f.read(".codex/AGENTS.md")).toBe("Codex base");
  expect(existsSync(f.path(".config/opencode/AGENTS.md"))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(true);
  const notes = readFileSync(f.path("owner-notes.md"));
  expect(notes.subarray(0, original.length)).toEqual(original);
  expect(notes.toString().split(marker)).toHaveLength(2);
  expect(lstatSync(f.path(".claude/CLAUDE.md")).isSymbolicLink()).toBe(true);
  expect(f.run("skill", "remove").status).toBe(0);
  expect(readFileSync(f.path("owner-notes.md"))).toEqual(original);
  expect(lstatSync(f.path(".claude/CLAUDE.md")).isSymbolicLink()).toBe(true);
  expect(f.read(".codex/AGENTS.override.md")).toBe("Codex override\n");
});

test("explicit running client joins detected clients and skill-only clients report that limitation", () => {
  const f = fixture();
  mkdirSync(f.path(".cursor"));
  const result = f.run("skill", "save", "--agent", "claude-code", "--json");
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout).saved).toEqual([f.path(claudeSkill), f.path(sharedSkill)]);
  expect(result.stderr).toContain("Cursor: saved the skill only");
  expect(f.read(".claude/CLAUDE.md")).toContain(marker);
});

const next = "Next: resume the owner's original task first. When it won't get in the way, ask whether to save TinyCloud setup for future agent sessions. Run `tinycloud skill save` only if they say yes, or `tinycloud skill decline` if they say no.";
const prompt = [
  "Save TinyCloud setup for future", "agent sessions?", "",
  "This saves the TinyCloud skill on", "this machine and adds a reminder to",
  "your agent’s instructions where", "supported. OpenKey access stays", "the same.", "",
  " y      Yes, save setup", " n      No, remember my answer", " Enter  Not now", "", "Choice:",
].join("\n");
const interactive = ["--skill-offer", "interactive"];

test("onboard with redirected streams has one nonblocking Next on stderr and valid JSON on stdout", () => {
  const f = fixture();
  for (const args of [[], interactive, [...interactive, "--json"]]) {
    const run = f.onboard(args);
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout).onboarded).toBe(true);
    expect(run.stderr).toBe(next + "\n");
  }
  expect(existsSync(f.path(sharedSkill))).toBe(false);
});

test("onboard with an agent or unknown PTY doesn't read stdin or wait for a slow save", () => {
  const f = fixture();
  f.env.SLOW_SAVE = "1";
  for (const args of [[], [...interactive, "--json"]]) {
    const run = f.onboard(args, "");
    expect(run.status).toBe(0);
    expect(run.output).toContain(next);
    expect(run.output).not.toContain("Choice:");
  }
  expect(existsSync(f.path(sharedSkill))).toBe(false);
});

test("explicit human offer in a narrow PTY saves only on yes and names the undo command", () => {
  const f = fixture();
  mkdirSync(f.path(".claude"));
  mkdirSync(f.path(".cursor"));
  const run = f.onboard(interactive, "yes\n");
  expect(run.status).toBe(0);
  expect(run.output).toContain(prompt);
  expect(run.output).toContain("`tinycloud skill remove`");
  expect(run.output).toContain("Cursor: saved the skill only");
  expect(f.read(".claude/CLAUDE.md")).toContain(marker);
  expect(existsSync(f.path(claudeSkill))).toBe(true);
  expect(f.onboard().stderr).toBe("");
});

test("n/no remembers no; Enter, unrecognized input, cancel and EOF never do", () => {
  for (const answer of ["n\n", "no\n", "\n", "later\n", "\x03", "\x04"]) {
    const f = fixture();
    const run = f.onboard(interactive, answer);
    expect(run.status).toBe(0);
    expect(run.output).toContain(prompt);
    expect(run.output.split("Choice:")).toHaveLength(2);
    expect(existsSync(f.path(sharedSkill))).toBe(false);
    if (answer === "n\n" || answer === "no\n") {
      expect(run.output).toContain("No setup saved. TinyCloud won't ask again.");
      expect(f.onboard().stderr).toBe("");
    } else {
      if (answer === "\n") expect(run.output).toContain("Not now. Nothing changed.");
      if (answer === "\x04") expect(run.output).not.toContain("Nothing changed.");
      expect(f.onboard().stderr).toBe(next + "\n");
    }
  }
}, 15_000);

test("skip is only for this invocation; quiet, remembered No and unsuccessful onboarding suppress the offer", () => {
  const f = fixture();
  const skipped = f.onboard(["--skill-offer", "skip"]);
  expect(skipped.status).toBe(0);
  expect(skipped.stderr).toBe("");
  expect(f.onboard(["--quiet"]).stderr).toBe("");
  expect(f.onboard().stderr).toBe(next + "\n");
  const invalid = f.onboard(["--expiry", "nonsense"]);
  expect(invalid.status).not.toBe(0);
  expect(invalid.stderr).not.toContain(next);
  f.put(".local/state/tc-apps/session-check", "no\n");
  expect(f.onboard().stderr).toBe("");
});

test.skipIf(process.getuid?.() === 0 || process.platform === "win32")("a failed yes preserves successful onboarding and rolls back earlier writes", () => {
  const f = fixture();
  f.put(".claude/CLAUDE.md", "Keep this");
  f.put(".codex/AGENTS.md", "Don't change this");
  chmodSync(f.path(".codex/AGENTS.md"), 0o400);
  const run = f.onboard(interactive, "y\n");
  expect(run.status).toBe(0);
  expect(run.output).toContain("Onboarded: profile default");
  expect(run.output.split("\n").find(line => line.includes("Couldn't save"))).toContain("`tinycloud skill save`");
  expect(run.output).toContain(".codex/AGENTS.md");
  expect(f.read(".claude/CLAUDE.md")).toBe("Keep this");
  expect(existsSync(f.path(claudeSkill))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(false);
});
