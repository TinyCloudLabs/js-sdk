import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  const env: Record<string, string | undefined> = {
    PATH: process.env.PATH,
    HOME,
    TC_HOME: path("tc"),
    TINYCLOUD_CLI_LOGS: "0",
    TC_HIDE_BANNER: "1",
    TC_NO_AUTO_UPDATE: "1",
    NO_COLOR: "1",
    TC_APPS_STATE: path(".local/state/tc-apps"),
    SLOW_SAVE: "0",
    TEST_NEW_CLIENT_BEFORE_ANSWER: "",
  };
  const ptyRun = (argv: string[], answer: string) => {
    const result = spawnSync("python3", [pty, answer, ...argv], { env, cwd: HOME, encoding: "utf8", timeout: 10_000 });
    const { status, output } = JSON.parse(result.stdout) as { status: number; output: string };
    return { status, output: output.replaceAll("\r\n", "\n"), stdout: "", stderr: "" };
  };
  return {
    path, env,
    terminal: (...args: string[]) => ptyRun([process.execPath, "--no-env-file", entry, ...args], ""),
    put(file: string, text: string | Buffer) {
      mkdirSync(dirname(path(file)), { recursive: true });
      writeFileSync(path(file), text);
    },
    read: (file: string) => readFileSync(path(file), "utf8"),
    run: (...args: string[]) => spawnSync(process.execPath, ["--no-env-file", entry, ...args], { env, cwd: HOME, encoding: "utf8", timeout: 5000 }),
    onboard(args: string[] = [], ttyAnswer?: string) {
      const withArgs = args.includes("--with") ? [] : ["--with", "feed"];
      const cli = [process.execPath, "--no-env-file", "--preload", onboardFixture, entry, "onboard", ...withArgs, ...args];
      const opts = { env, cwd: HOME, encoding: "utf8" as const, timeout: 10_000 };
      if (ttyAnswer === undefined) {
        const { status, stdout, stderr } = spawnSync(cli[0]!, cli.slice(1), { ...opts, input: "yes\n" });
        return { status, stdout, stderr, output: stderr };
      }
      return ptyRun(cli, ttyAnswer);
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
  expect(f.terminal("skill", "decline").output).toBe(
    "No setup saved. Answer remembered.\nTo save later: tinycloud skill save\n",
  );
  expect(f.read(state)).toBe("no\n");
  expect(existsSync(f.path(claudeSkill))).toBe(false);
  expect(existsSync(f.path(".claude/CLAUDE.md"))).toBe(false);
  expect(existsSync(f.path("tc", ".tinycloud", "profiles"))).toBe(false);
  expect(JSON.parse(f.run("skill", "save", "--check").stdout).clearsDecline).toBe(true);
  expect(f.read(state)).toBe("no\n");
  const saved = f.terminal("skill", "save");
  expect(saved.status).toBe(0);
  expect(saved.output).toContain("Your earlier No was cleared.");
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
    const saved = f.terminal("skill", "save");
    expect(saved.status).toBe(0);
    expect(saved.output).toContain(run === 0 ? "Skill: saved." : "Skill: already present.");
    expect(saved.output).toContain("Instructions: existing reminder kept.");
    expect(existsSync(f.path(claudeSkill))).toBe(true);
    expect(f.read(".claude/CLAUDE.md")).toBe(original);
  }
  const removed = f.terminal("skill", "remove");
  expect(removed.status).toBe(0);
  expect(removed.output).toContain("Skill: removed.");
  expect(removed.output).toContain("Claude Code: kept your existing TinyCloud reminder.");
  expect(removed.output).toContain("OpenKey access unchanged.");
  expect(removed.output).not.toContain("Removed the TinyCloud skill setup.");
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
  expect(JSON.parse(result.stdout).clients).toEqual([
    { label: "Claude Code", skills: [{ path: f.path(claudeSkill), outcome: "saved" }], instructions: { path: f.path(".claude/CLAUDE.md"), outcome: "added" } },
    { label: "Cursor", skills: [{ path: f.path(sharedSkill), outcome: "saved" }], instructions: { outcome: "not-supported" } },
  ]);
  expect(f.read(".claude/CLAUDE.md")).toContain(marker);
});

const next = "Next: resume the owner's original task first. When it won't get in the way, run `tinycloud skill save --check` and ask whether to save the listed setup, naming each client and its changes. On yes, run `tinycloud skill save --expect <plan-id>` with the returned planId; on no, run `tinycloud skill decline`.";
const choices = " y      Yes, save setup\n n      No, remember my answer\n Enter  Not now\n\nChoice:";
const interactive = ["--skill-offer", "interactive"];
const instructionsEffect = "The new reminder asks future sessions to use TinyCloud for supported tasks unless you’ve chosen another tool.";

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
  const before = run.output.split("Save TinyCloud setup for future")[1]!.split("Choice:")[0]!;
  expect(before).toContain("Claude Code:\n  Save the skill.\n  Add a default reminder.");
  expect(before).toContain("Cursor:\n  Save the skill only.\n  No known global instructions file.");
  expect(before.replaceAll("\n", " ")).toContain(instructionsEffect);
  expect(before).toContain("OpenKey access unchanged.");
  expect(before).toContain(choices.split("Choice:")[0]!);
  expect(before.split("\n").every(line => line.length <= 40)).toBe(true);
  expect(run.output).toContain("\nUndo: tinycloud skill remove\n");
  expect(run.output).toContain("Claude Code:\n  Skill: saved.\n  Instructions: default reminder added.");
  expect(run.output).toContain("Cursor:\n  Skill: saved.\n  Instructions: no known global file.");
  expect(f.read(".claude/CLAUDE.md")).toContain(marker);
  expect(existsSync(f.path(claudeSkill))).toBe(true);
  expect(f.onboard().stderr).toBe("");
});

test("skill-only and legacy-only offers omit the instruction effect in JSON and the PTY", () => {
  for (const legacy of [false, true]) {
    const f = fixture();
    const lastAction = legacy
      ? "  Keep the existing TinyCloud\n  reminder."
      : "  Save the skill only.\n  No known global instructions file.";
    if (legacy) f.put(".claude/CLAUDE.md", `Old reminder ${marker}\n`);
    else mkdirSync(f.path(".cursor"));
    const preview = f.run("skill", "save", "--check");
    expect(preview.status).toBe(0);
    expect(JSON.parse(preview.stdout)).not.toHaveProperty("instructionsEffect");
    const run = f.onboard(interactive, "\n");
    expect(run.status).toBe(0);
    expect(run.output).toContain(`${lastAction}\n\nOpenKey access unchanged.\n\n${choices}`);
  }
});

test("JSON gives the exact reminder effect only while a new reminder is planned", () => {
  const f = fixture();
  mkdirSync(f.path(".claude"));
  const preview = f.run("skill", "save", "--check");
  expect(preview.status).toBe(0);
  const plan = JSON.parse(preview.stdout);
  expect(plan.instructionsEffect).toBe(instructionsEffect);
  expect(f.run("skill", "save", "--expect", plan.planId).status).toBe(0);
  const repeated = f.run("skill", "save", "--check");
  expect(repeated.status).toBe(0);
  const after = JSON.parse(repeated.stdout);
  expect(after.clients[0].instructions.action).toBe("already-present");
  expect(after).not.toHaveProperty("instructionsEffect");
});

test("n/no remembers no; Enter, unrecognized input, cancel and EOF never do", () => {
  for (const answer of ["n\n", "no\n", "\n", "later\n", "\x03", "\x04"]) {
    const f = fixture();
    const run = f.onboard(interactive, answer);
    expect(run.status).toBe(0);
    expect(run.output).toContain(choices);
    expect(run.output.split("Choice:")).toHaveLength(2);
    expect(existsSync(f.path(sharedSkill))).toBe(false);
    if (answer === "n\n" || answer === "no\n") {
      expect(run.output).toContain("No setup saved. Answer remembered.\nTo save later: tinycloud skill save\n");
      expect(f.onboard().stderr).toBe("");
    } else {
      if (answer === "\n" || answer === "later\n") expect(run.output).toContain("Not now. No setup or answer saved.");
      if (answer === "\x04") expect(run.output).not.toContain("No setup or answer saved.");
      expect(f.onboard().stderr).toBe(next + "\n");
    }
  }
}, 15_000);

test("skip is only for this invocation; quiet, remembered No and unsuccessful onboarding suppress the offer", () => {
  const f = fixture();
  const skipped = f.onboard(["--skill-offer", "skip"]);
  expect(skipped.status).toBe(0);
  expect(skipped.stderr).toBe("");
  const skippedPty = f.onboard(["--skill-offer", "skip"], "");
  expect(skippedPty.status).toBe(0);
  expect(skippedPty.output).not.toContain("Choice:");
  expect(skippedPty.output).not.toContain("skill save --check");
  expect(existsSync(f.path(".local/state/tc-apps/session-check"))).toBe(false);
  expect(f.onboard(["--quiet"]).stderr).toBe("");
  expect(f.onboard().stderr).toBe(next + "\n");
  const invalid = f.onboard(["--expiry", "nonsense"]);
  expect(invalid.status).not.toBe(0);
  expect(invalid.stderr).not.toContain(next);
  f.put(".local/state/tc-apps/session-check", "no\n");
  expect(f.onboard().stderr).toBe("");
}, 15_000);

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

test("check is read-only and an unchanged agent-approved plan applies without prompting again", () => {
  const f = fixture();
  f.put(".claude/CLAUDE.md", `Old reminder ${marker}\n`);
  mkdirSync(f.path(".cursor"));
  const preview = f.run("skill", "save", "--check");
  expect(preview.stderr).toBe("");
  expect(preview.status).toBe(0);
  const plan = JSON.parse(preview.stdout);
  expect(plan.planId).toMatch(/^[a-f0-9]{64}$/);
  expect(plan.openKeyAccess).toBe("unchanged");
  f.env.TC_HIDE_BANNER = "0";
  const terminalPreview = f.terminal("skill", "save", "--check");
  expect(terminalPreview.status).toBe(0);
  expect(JSON.parse(terminalPreview.output)).toEqual(plan);
  expect(plan.clients).toEqual([
    { label: "Claude Code", skills: [{ path: f.path(claudeSkill), action: "save" }], instructions: { path: f.path(".claude/CLAUDE.md"), action: "keep-existing" } },
    { label: "Cursor", skills: [{ path: f.path(sharedSkill), action: "save" }], instructions: { action: "not-supported" } },
  ]);
  expect(existsSync(f.path("tc"))).toBe(false);
  expect(existsSync(f.path(claudeSkill))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(false);
  const saved = f.run("skill", "save", "--expect", plan.planId);
  expect(saved.status).toBe(0);
  expect(JSON.parse(saved.stdout).saved).toEqual([f.path(claudeSkill), f.path(sharedSkill)]);
  expect(f.read(".claude/CLAUDE.md")).toBe(`Old reminder ${marker}\n`);
});

test("expect refuses if a new client or a wider instruction action appears after approval", () => {
  for (const change of ["new-client", "wider-instruction"]) {
    const f = fixture();
    f.put(".claude/CLAUDE.md", `Old reminder ${marker}\n`);
    const preview = f.run("skill", "save", "--check");
    expect(preview.status).toBe(0);
    const { planId } = JSON.parse(preview.stdout);
    if (change === "new-client") mkdirSync(f.path(".codex"));
    else f.put(".claude/CLAUDE.md", "Owner removed the old reminder.");
    const saved = f.run("skill", "save", "--expect", planId);
    expect(saved.status).toBe(1);
    expect(saved.stderr).toContain("The setup plan changed. Nothing was saved.");
    expect(existsSync(f.path(claudeSkill))).toBe(false);
    expect(existsSync(f.path(".codex/AGENTS.md"))).toBe(false);
    expect(f.read(".claude/CLAUDE.md")).toBe(change === "new-client" ? `Old reminder ${marker}\n` : "Owner removed the old reminder.");
  }
});

test("a client discovered while the terminal prompt is open is not touched by Yes", () => {
  const f = fixture();
  mkdirSync(f.path(".claude"));
  f.env.TEST_NEW_CLIENT_BEFORE_ANSWER = f.path(".codex");
  const run = f.onboard(interactive, "yes\n");
  expect(run.status).toBe(0);
  const [disclosed, after] = run.output.split("Choice:");
  expect(disclosed).toContain("Claude Code:");
  expect(disclosed).not.toContain("Codex:");
  expect(after).toContain("The setup plan changed. Nothing was saved.");
  expect(existsSync(f.path(".codex"))).toBe(true);
  expect(existsSync(f.path(".codex/AGENTS.md"))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(false);
  expect(existsSync(f.path(claudeSkill))).toBe(false);
});

test("a failed No never claims the answer was remembered", () => {
  const f = fixture();
  f.put(".local/state/tc-apps/session-check", "Other owner's file");
  const run = f.onboard(interactive, "no\n");
  expect(run.status).toBe(0);
  expect(run.output).toContain("No setup saved. Couldn't remember your answer");
  expect(run.output).not.toContain("Answer remembered.");
  expect(f.read(".local/state/tc-apps/session-check")).toBe("Other owner's file");
  expect(existsSync(f.path(sharedSkill))).toBe(false);
});

test("remove removes only the installed reminder when an exact copy is appended later", () => {
  const f = fixture();
  f.put(".claude/CLAUDE.md", "Personal\n");
  expect(f.run("skill", "save").status).toBe(0);
  const saved = f.read(".claude/CLAUDE.md");
  const reminderLine = saved.slice("Personal\n".length);
  const quoted = `My quoted example:\n${reminderLine}End example.\n`;
  f.put(".claude/CLAUDE.md", `${saved}${quoted}`);

  const preview = JSON.parse(f.run("skill", "save", "--check").stdout);
  expect(preview.clients[0].instructions.action).toBe("already-present");

  const removed = f.terminal("skill", "remove");
  expect(removed.status).toBe(0);
  expect(readFileSync(f.path(".claude/CLAUDE.md"))).toEqual(Buffer.from(`Personal\n${quoted}`, "utf8"));
  expect(removed.output).toContain("Instructions: reminder removed.");
  expect(removed.output).not.toContain("Instructions: kept (changed after setup).");
  expect(existsSync(f.path(claudeSkill))).toBe(false);
});

test("remove keeps instructions untouched when the installed line was edited and an exact quoted copy remains", () => {
  const edits = [
    (line: string) => line.replace("Use TinyCloud", "Ask about TinyCloud"),
    (line: string) => line.replace(marker, `${marker} (owner note)`),
    (line: string) => line.replace(marker, "<!-- owner context -->"),
  ];

  for (const editInstalled of edits) {
    const f = fixture();
    f.put(".claude/CLAUDE.md", "Personal\n");
    expect(f.run("skill", "save").status).toBe(0);
    const saved = f.read(".claude/CLAUDE.md");
    const reminderLine = saved.slice("Personal\n".length);
    const editedInstalled = editInstalled(reminderLine);
    expect(editedInstalled).not.toBe(reminderLine);

    const content = `Personal\n${editedInstalled}My quoted example:\n${reminderLine}End example.\n`;
    f.put(".claude/CLAUDE.md", content);

    const preview = JSON.parse(f.run("skill", "save", "--check").stdout);
    expect(preview.clients[0].instructions.action).toBe("keep-existing");

    const removed = f.terminal("skill", "remove");
    expect(removed.status).toBe(0);
    expect(readFileSync(f.path(".claude/CLAUDE.md"))).toEqual(Buffer.from(content, "utf8"));
    expect(removed.output).toContain("Instructions: kept (changed after setup).");
    expect(removed.output).not.toContain("reminder removed");
    expect(existsSync(f.path(claudeSkill))).toBe(false);
  }
});

test("remove keeps instructions untouched when the reminder only appears inside a fenced code block", () => {
  const fences = [
    { open: "```markdown", close: "```" },
    { open: "~~~", close: "~~~" },
  ];

  for (const { open, close } of fences) {
    const f = fixture();
    f.put(".claude/CLAUDE.md", "Personal\n");
    expect(f.run("skill", "save").status).toBe(0);
    const saved = f.read(".claude/CLAUDE.md");
    const reminderLine = saved.slice("Personal\n".length);

    const content = `Personal\n${open}\n${reminderLine}${close}\n`;
    f.put(".claude/CLAUDE.md", content);

    const preview = JSON.parse(f.run("skill", "save", "--check").stdout);
    expect(preview.clients[0].instructions.action).toBe("keep-existing");

    const removed = f.terminal("skill", "remove");
    expect(removed.status).toBe(0);
    expect(readFileSync(f.path(".claude/CLAUDE.md"))).toEqual(Buffer.from(content, "utf8"));
    expect(removed.output).toContain("Instructions: kept (changed after setup).");
    expect(removed.output).not.toContain("reminder removed");
    expect(existsSync(f.path(claudeSkill))).toBe(false);
  }
});

test("remove keeps instructions untouched for quoted Markdown contexts (blockquote, BOM fence, list fence, inline code)", () => {
  const cases: Array<(reminderLine: string) => Buffer> = [
    // Case 1: lazy blockquote continuation
    reminderLine => Buffer.from(`> My quoted example:\n${reminderLine}`, "utf8"),
    // Case 2: UTF-8 BOM before fenced code block
    reminderLine => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`~~~markdown\n${reminderLine}~~~\n`, "utf8")]),
    // Case 3: fenced code block inside a list followed by a fenced code block containing the reminder
    reminderLine => Buffer.from(`- ~~~\n  example\n  ~~~\n\n~~~\n${reminderLine}~~~\n`, "utf8"),
    // Case 4: multi-line inline code span
    reminderLine => Buffer.from(`My example: \`\`inline\n${reminderLine}end\`\`.\n`, "utf8"),
  ];

  for (const buildContent of cases) {
    const f = fixture();
    f.put(".claude/CLAUDE.md", "Personal\n");
    expect(f.run("skill", "save").status).toBe(0);
    const saved = f.read(".claude/CLAUDE.md");
    const reminderLine = saved.slice("Personal\n".length);

    const content = buildContent(reminderLine);
    f.put(".claude/CLAUDE.md", content);

    const preview = JSON.parse(f.run("skill", "save", "--check").stdout);
    expect(preview.clients[0].instructions.action).toBe("keep-existing");

    const removed = f.terminal("skill", "remove");
    expect(removed.status).toBe(0);
    expect(readFileSync(f.path(".claude/CLAUDE.md"))).toEqual(content);
    expect(removed.output).toContain("Instructions: kept (changed after setup).");
    expect(removed.output).not.toContain("reminder removed");
    expect(existsSync(f.path(claudeSkill))).toBe(false);
  }
});

test("remove still removes only the installed reminder after a list fenced code block and later owner edits", () => {
  const f = fixture();
  const listFence = "- ~~~\n  example\n  ~~~\n\n";
  f.put(".claude/CLAUDE.md", listFence);
  expect(f.run("skill", "save").status).toBe(0);
  const saved = f.read(".claude/CLAUDE.md");

  f.put(".claude/CLAUDE.md", `${saved}Owner note\n`);

  const preview = JSON.parse(f.run("skill", "save", "--check").stdout);
  expect(preview.clients[0].instructions.action).toBe("already-present");

  const removed = f.terminal("skill", "remove");
  expect(removed.status).toBe(0);
  expect(readFileSync(f.path(".claude/CLAUDE.md"))).toEqual(Buffer.from(`${listFence}Owner note\n`, "utf8"));
  expect(removed.output).toContain("Instructions: reminder removed.");
  expect(existsSync(f.path(claudeSkill))).toBe(false);
});

test("remove keeps instructions untouched when lines before the installed reminder are edited", () => {
  const edits = [
    (initial: string, reminderLine: string) => `${initial}Owner edit before\n${reminderLine}Owner edit after\n`,
    (initial: string, reminderLine: string) => `${initial.replace("Personal", "Modified")}${reminderLine}`,
  ];

  for (const buildEdited of edits) {
    const f = fixture();
    const initial = "```markdown\nOwner example\n```\nPersonal\n";
    f.put(".claude/CLAUDE.md", initial);
    expect(f.run("skill", "save").status).toBe(0);
    const saved = f.read(".claude/CLAUDE.md");
    const reminderLine = saved.slice(initial.length);

    const edited = buildEdited(initial, reminderLine);
    f.put(".claude/CLAUDE.md", edited);

    const preview = JSON.parse(f.run("skill", "save", "--check").stdout);
    expect(preview.clients[0].instructions.action).toBe("keep-existing");

    const removed = f.terminal("skill", "remove");
    expect(removed.status).toBe(0);
    expect(readFileSync(f.path(".claude/CLAUDE.md"))).toEqual(Buffer.from(edited, "utf8"));
    expect(removed.output).toContain("Instructions: kept (changed after setup).");
    expect(removed.output).not.toContain("reminder removed");
    expect(existsSync(f.path(claudeSkill))).toBe(false);
  }
});

test("symlinked client dir outside HOME is refused by check, save, and interactive onboard", () => {
  const f = fixture();
  const external = mkdtempSync(join(tmpdir(), "tc-skill-ext-"));
  homes.push(external);
  const externalAgents = join(realpathSync(external), "AGENTS.md");
  symlinkSync(external, f.path(".codex"));

  const check = f.run("skill", "save", "--check");
  expect(check.status).toBe(1);
  expect(check.stderr).toContain(externalAgents);
  expect(existsSync(join(external, "AGENTS.md"))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(false);

  const save = f.run("skill", "save");
  expect(save.status).toBe(1);
  expect(save.stderr).toContain(externalAgents);
  expect(existsSync(join(external, "AGENTS.md"))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(false);

  const onboard = f.onboard(interactive, "");
  expect(onboard.status).toBe(0);
  expect(onboard.output).toContain("Onboarded: profile default");
  expect(onboard.output).toContain("Couldn't read the TinyCloud setup plan:");
  expect(onboard.output).toContain(externalAgents);
  expect(onboard.output).not.toContain("Choice:");
  expect(existsSync(join(external, "AGENTS.md"))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(false);
});

test("explicit CODEX_HOME outside HOME succeeds within CODEX_HOME and refuses symlinks escaping it", () => {
  const f = fixture();
  const codexHome = mkdtempSync(join(tmpdir(), "tc-skill-codex-"));
  const outside = mkdtempSync(join(tmpdir(), "tc-skill-outside-"));
  homes.push(codexHome, outside);
  f.env.CODEX_HOME = codexHome;

  const saved = f.run("skill", "save", "--json");
  expect(saved.status).toBe(0);
  expect(readFileSync(join(codexHome, "AGENTS.md"), "utf8")).toContain(marker);
  expect(existsSync(f.path(sharedSkill))).toBe(true);

  expect(f.run("skill", "remove").status).toBe(0);
  expect(existsSync(join(codexHome, "AGENTS.md"))).toBe(false);
  expect(existsSync(f.path(sharedSkill))).toBe(false);

  const outsideAgents = join(outside, "AGENTS.md");
  writeFileSync(outsideAgents, "External instructions\n");
  symlinkSync(outsideAgents, join(codexHome, "AGENTS.md"));

  const refusedCheck = f.run("skill", "save", "--check");
  expect(refusedCheck.status).toBe(1);
  expect(refusedCheck.stderr).toContain(realpathSync(outsideAgents));

  const refusedSave = f.run("skill", "save");
  expect(refusedSave.status).toBe(1);
  expect(refusedSave.stderr).toContain(realpathSync(outsideAgents));
  expect(readFileSync(outsideAgents, "utf8")).toBe("External instructions\n");
  expect(existsSync(f.path(sharedSkill))).toBe(false);
});

test("an unrelated client whose instruction path is a directory does not break remove", () => {
  const f = fixture();
  f.put(".claude/CLAUDE.md", "Personal\n");
  expect(f.run("skill", "save").status).toBe(0);
  mkdirSync(f.path(".gemini/GEMINI.md"), { recursive: true });

  const removed = f.terminal("skill", "remove");
  expect(removed.status).toBe(0);
  expect(removed.output).toContain("Claude Code:");
  expect(removed.output).toContain("Skill: removed.");
  expect(removed.output).toContain("Instructions: reminder removed.");
  expect(existsSync(f.path(claudeSkill))).toBe(false);
  expect(f.read(".claude/CLAUDE.md")).toBe("Personal\n");
});

test("onboard --with courier emits at most one Next line on stderr in text and JSON modes", () => {
  const f = fixture();
  const nextLines = (text: string) => text.split("\n").filter(line => line.startsWith("Next: "));

  // Eligible JSON mode (piped): one combined Next line and valid JSON stdout.
  const jsonRun = f.onboard(["--with", "courier", "--json"]);
  expect(jsonRun.status).toBe(0);
  const parsed = JSON.parse(jsonRun.stdout);
  expect(parsed.onboarded).toBe(true);
  expect(parsed.next).toMatch(/^(tc|tinycloud) courier init --request$/);
  const courierPrefix = `Next: run \`${parsed.next}\` to ask the owner for Courier's own access.`;
  expect(nextLines(jsonRun.stderr)).toEqual([
    `${courierPrefix} After that, when it won't get in the way, run \`tinycloud skill save --check\` and ask whether to save the listed setup, naming each client and its changes. On yes, run \`tinycloud skill save --expect <plan-id>\` with the returned planId; on no, run \`tinycloud skill decline\`.`,
  ]);

  // Eligible text mode (TTY, non-interactive): one combined Next line.
  const textRun = f.onboard(["--with", "courier"], "");
  expect(textRun.status).toBe(0);
  expect(textRun.output).toContain("Onboarded: profile default");
  expect(nextLines(textRun.output)).toEqual([
    `${courierPrefix} After that, when it won't get in the way, run \`tinycloud skill save --check\` and ask whether to save the listed setup, naming each client and its changes. On yes, run \`tinycloud skill save --expect <plan-id>\` with the returned planId; on no, run \`tinycloud skill decline\`.`,
  ]);

  // Interactive PTY mode: one Courier Next line before the prompt.
  const interactiveRun = f.onboard(["--with", "courier", ...interactive], "\n");
  expect(interactiveRun.status).toBe(0);
  expect(nextLines(interactiveRun.output)).toEqual([courierPrefix]);
  expect(interactiveRun.output).toContain(choices);

  // Suppressed via --skill-offer skip: only the original Courier Next line.
  const skipJson = f.onboard(["--with", "courier", "--json", "--skill-offer", "skip"]);
  expect(skipJson.status).toBe(0);
  expect(JSON.parse(skipJson.stdout).next).toBe(parsed.next);
  expect(nextLines(skipJson.stderr)).toEqual([courierPrefix]);

  const skipText = f.onboard(["--with", "courier", "--skill-offer", "skip"], "");
  expect(skipText.status).toBe(0);
  expect(nextLines(skipText.output)).toEqual([courierPrefix]);

  // Suppressed after decline: only the original Courier Next line.
  expect(f.run("skill", "decline").status).toBe(0);
  const declinedJson = f.onboard(["--with", "courier", "--json"]);
  expect(declinedJson.status).toBe(0);
  expect(JSON.parse(declinedJson.stdout).next).toBe(parsed.next);
  expect(nextLines(declinedJson.stderr)).toEqual([courierPrefix]);
}, 15_000);

test("keeps an existing marked reminder with trailing horizontal whitespace and CRLF", () => {
  const f = fixture();
  const original = `Read my old TinyCloud context. ${marker}  \r\nKeep this too.\r\n`;
  f.put(".claude/CLAUDE.md", original);

  const preview = JSON.parse(f.run("skill", "save", "--check").stdout);
  expect(preview.clients[0].instructions.action).toBe("keep-existing");
  expect(preview).not.toHaveProperty("instructionsEffect");

  const saved = f.terminal("skill", "save");
  expect(saved.status).toBe(0);
  expect(saved.output).toContain("Instructions: existing reminder kept.");
  expect(f.read(".claude/CLAUDE.md")).toBe(original);

  const removed = f.terminal("skill", "remove");
  expect(removed.status).toBe(0);
  expect(removed.output).toContain("Claude Code: kept your existing TinyCloud reminder.");
  expect(f.read(".claude/CLAUDE.md")).toBe(original);
});

test("save keeps edited owned instructions without duplicating when marker is changed or annotated", () => {
  const edits = [
    (line: string) => line.replace(marker, "<!-- owner context -->"),
    (line: string) => line.replace(marker, `${marker} (owner note)`),
  ];

  for (const editInstalled of edits) {
    const f = fixture();
    f.put(".claude/CLAUDE.md", "Personal\n");
    expect(f.run("skill", "save").status).toBe(0);
    const saved = f.read(".claude/CLAUDE.md");
    const reminderLine = saved.slice("Personal\n".length);
    const editedInstalled = editInstalled(reminderLine);
    expect(editedInstalled).not.toBe(reminderLine);

    const content = `Personal\n${editedInstalled}`;
    const contentBytes = Buffer.from(content, "utf8");
    f.put(".claude/CLAUDE.md", contentBytes);

    const check = f.run("skill", "save", "--check");
    expect(check.status).toBe(0);
    const plan = JSON.parse(check.stdout);
    expect(plan.clients[0].instructions.action).toBe("keep-existing");
    expect(plan).not.toHaveProperty("instructionsEffect");

    const applied = f.run("skill", "save", "--expect", plan.planId);
    expect(applied.status).toBe(0);
    expect(readFileSync(f.path(".claude/CLAUDE.md"))).toEqual(contentBytes);
    expect(JSON.parse(applied.stdout).clients[0].instructions.outcome).toBe("kept-existing");

    const removed = f.terminal("skill", "remove");
    expect(removed.status).toBe(0);
    expect(readFileSync(f.path(".claude/CLAUDE.md"))).toEqual(contentBytes);
    expect(removed.output).toContain("Instructions: kept (changed after setup).");
    expect(removed.output).not.toContain("reminder removed");
    expect(existsSync(f.path(claudeSkill))).toBe(false);
  }
});
