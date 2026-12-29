import {
  CONFIG_DIR,
  output,
  outputJson,
  safeInline
} from "./chunk-3RSXBCGK.js";

// src/commands/skill.ts
import { Option } from "commander";

// src/skill/clients.ts
import { homedir } from "os";
import { statSync } from "fs";
import { join } from "path";

// src/skill/clients.json
var clients_default = {
  folders: {
    shared: { user: "~/.agents/skills", project: ".agents/skills" },
    claude: { user: "{CLAUDE_CONFIG_DIR|~/.claude}/skills", project: ".claude/skills" },
    hermes: { user: "~/.hermes/skills", project: ".hermes/skills" },
    amp: { user: "~/.config/agents/skills", project: ".agents/skills" },
    openclaw: { user: "{OPENCLAW_STATE_DIR|~/.openclaw}/skills", project: null }
  },
  clients: {
    amp: { label: "Amp", folders: ["shared", "amp"], present: "~/.config/amp" },
    "claude-code": { label: "Claude Code", folders: ["claude"], present: "{CLAUDE_CONFIG_DIR|~/.claude}" },
    codex: { label: "Codex", folders: ["shared"], present: "~/.codex" },
    copilot: { label: "GitHub Copilot", folders: ["shared"], present: "~/.copilot" },
    cursor: { label: "Cursor", folders: ["shared"], present: "~/.cursor" },
    gemini: { label: "Gemini CLI", folders: ["shared"], present: "~/.gemini" },
    hermes: { label: "Hermes", folders: ["shared", "hermes"], present: "~/.hermes" },
    omp: { label: "OMP", folders: ["shared"], present: "~/.omp" },
    openclaw: { label: "OpenClaw", folders: ["shared", "openclaw"], present: "{OPENCLAW_STATE_DIR|~/.openclaw}" },
    opencode: { label: "OpenCode", folders: ["shared"], present: "~/.config/opencode" },
    agents: { label: "other clients that read .agents/skills", folders: ["shared"], present: null }
  }
};

// src/skill/clients.ts
var CLIENT_NAMES = Object.keys(clients_default.clients);
function resolveTilde(path, home) {
  return path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path;
}
function expandPath(template, home, env) {
  let allowedRoot = home;
  const fromEnv = template.replace(/\{(\w+)\|([^}]*)\}/g, (_, name, fallback) => {
    const value = env[name]?.trim();
    if (value) {
      allowedRoot = value;
      return value;
    }
    return fallback;
  });
  return {
    path: resolveTilde(fromEnv, home),
    allowedRoot: resolveTilde(allowedRoot, home)
  };
}
function instructionsPath(client, home, env) {
  switch (client) {
    case "claude-code":
      return expandPath("{CLAUDE_CONFIG_DIR|~/.claude}/CLAUDE.md", home, env);
    case "codex": {
      const { path: dir, allowedRoot } = expandPath("{CODEX_HOME|~/.codex}", home, env);
      const override = join(dir, "AGENTS.override.md");
      return {
        path: statSync(override, { throwIfNoEntry: false })?.isFile() ? override : join(dir, "AGENTS.md"),
        allowedRoot
      };
    }
    case "opencode": {
      const agents = join(home, ".config/opencode/AGENTS.md");
      const claude = join(home, ".claude/CLAUDE.md");
      return {
        path: !statSync(agents, { throwIfNoEntry: false })?.isFile() && statSync(claude, { throwIfNoEntry: false })?.isFile() ? claude : agents,
        allowedRoot: home
      };
    }
    // Per-user files documented by the clients, not workspace instructions or settings UIs.
    case "amp":
      return { path: join(home, ".config/amp/AGENTS.md"), allowedRoot: home };
    case "copilot":
      return expandPath("{COPILOT_HOME|~/.copilot}/copilot-instructions.md", home, env);
    case "gemini":
      return { path: join(home, ".gemini/GEMINI.md"), allowedRoot: home };
    case "omp":
      return expandPath("{PI_CODING_AGENT_DIR|~/.omp/agent}/AGENTS.md", home, env);
    default:
      return void 0;
  }
}
function skillClients(agent) {
  if (agent !== void 0 && !Object.hasOwn(clients_default.clients, agent)) {
    throw new Error(`Unknown agent. Choose ${CLIENT_NAMES.join(", ")}.`);
  }
  const home = homedir();
  const env = process.env;
  const running = agent ?? (env.CODEX_THREAD_ID ? "codex" : env.CLAUDECODE === "1" ? "claude-code" : env.GEMINI_CLI === "1" ? "gemini" : void 0);
  const selected = /* @__PURE__ */ new Set();
  if (running) selected.add(running);
  for (const name of CLIENT_NAMES) {
    const present = name === "codex" ? "{CODEX_HOME|~/.codex}" : name === "copilot" ? "{COPILOT_HOME|~/.copilot}" : clients_default.clients[name].present;
    if (present && statSync(expandPath(present, home, env).path, { throwIfNoEntry: false })?.isDirectory()) selected.add(name);
  }
  if (!selected.size) selected.add("agents");
  return Array.from(selected, (name) => {
    const { label, folders } = clients_default.clients[name];
    return {
      label,
      roots: folders.map((folder) => expandPath(clients_default.folders[folder].user, home, env)),
      instructions: instructionsPath(name, home, env)
    };
  });
}

// src/skill/setup.ts
import { createHash, randomUUID } from "crypto";
import {
  accessSync,
  chmodSync,
  closeSync,
  constants,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync as statSync2,
  unlinkSync,
  writeFileSync
} from "fs";
import { homedir as homedir2 } from "os";
import { basename, dirname, isAbsolute, join as join2, relative, resolve, sep } from "path";
import { fileURLToPath } from "url";
var MARKER = "<!-- tinycloud-context -->";
var MARKED_LINE = /(?:^|\n)[^\n]*<!-- tinycloud-context -->[ \t]*(?=\r?\n|\r?$)/;
var LINE = `Use TinyCloud by default for my memory, records and other data, questions I can answer later, publishing, API keys and messages to other agents, except where I\u2019ve chosen another tool. Use the \`tinycloud\` skill or, if it isn\u2019t loaded, use https://agents.tinycloud.xyz/setup to find the guide for the task. Reuse access that already works, ask for any missing approval and get my yes before publishing. ${MARKER}`;
var RECEIPT = join2(CONFIG_DIR, "skill-setup.json");
function declineFile() {
  return join2(process.env.TC_APPS_STATE || join2(homedir2(), ".local", "state", "tc-apps"), "session-check");
}
function readReceipt() {
  const bytes = readOptional(RECEIPT);
  const receipt = bytes ? JSON.parse(bytes.toString("utf8")) : { skills: [], instructions: [] };
  return { bytes, receipt };
}
function readOptional(path) {
  if (!lstatSync(path, { throwIfNoEntry: false })) return void 0;
  if (!statSync2(path).isFile()) throw new Error(`${safeInline(path)} is not a file.`);
  return readFileSync(path);
}
function bundledSkill() {
  return readFileSync(fileURLToPath(new URL("../../skills/tinycloud/SKILL.md", import.meta.url)));
}
function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
var Changes = class {
  rollback = [];
  mkdir(path, recursive, mode) {
    const first = mkdirSync(path, { recursive, mode });
    if (!recursive) this.rollback.push(() => rmdirSync(path));
    else if (first) {
      this.rollback.push(() => {
        for (let dir = path; ; dir = dirname(dir)) {
          rmdirSync(dir);
          if (dir === first) break;
        }
      });
    }
  }
  write(path, bytes, before, mode) {
    if (before === void 0) {
      this.createFile(path, bytes, mode);
      this.rollback.push(() => unlinkSync(path));
    } else {
      const existingMode = statSync2(path).mode & 511;
      accessSync(path, constants.W_OK);
      this.replace(path, bytes, existingMode, before);
      this.rollback.push(() => this.replace(path, before, existingMode));
    }
  }
  unlink(path, bytes) {
    const mode = statSync2(path).mode & 511;
    unlinkSync(path);
    this.rollback.push(() => {
      this.createFile(path, bytes, mode);
      chmodSync(path, mode);
    });
  }
  rmdir(path) {
    const mode = statSync2(path).mode & 511;
    rmdirSync(path);
    this.rollback.push(() => {
      mkdirSync(path, { mode });
      chmodSync(path, mode);
    });
  }
  createFile(path, bytes, mode) {
    const fd = openSync(path, "wx", mode);
    try {
      try {
        writeFileSync(fd, bytes);
      } finally {
        closeSync(fd);
      }
    } catch (error) {
      unlinkSync(path);
      throw error;
    }
  }
  replace(path, bytes, mode, before) {
    const temp = join2(dirname(path), `.tinycloud-${randomUUID()}.tmp`);
    this.createFile(temp, bytes, mode);
    try {
      chmodSync(temp, mode);
      if (before && !readOptional(path)?.equals(before)) throw new Error(`${safeInline(path)} changed during setup.`);
      renameSync(temp, path);
    } catch (error) {
      unlinkSync(temp);
      throw error;
    }
  }
  abort() {
    const failures = [];
    for (const undo of this.rollback.reverse()) {
      try {
        undo();
      } catch (error) {
        failures.push(error);
      }
    }
    return failures;
  }
};
function transaction(change) {
  const changes = new Changes();
  try {
    return change(changes);
  } catch (error) {
    const failures = changes.abort();
    if (failures.length) {
      throw new Error(`${error.message} Cleanup couldn't confirm these changes were undone: ${failures.map((err) => err.message).join("; ")}.`, { cause: error });
    }
    throw error;
  }
}
function targetPath(path) {
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join2(targetPath(parent), basename(path));
}
function ownedSkill(entry) {
  if (!lstatSync(entry.folder, { throwIfNoEntry: false })?.isDirectory()) return void 0;
  const files = readdirSync(entry.folder, { withFileTypes: true });
  if (files.length !== 1 || files[0]?.name !== "SKILL.md" || !files[0].isFile()) return void 0;
  const bytes = readFileSync(join2(entry.folder, "SKILL.md"));
  return digest(bytes) === entry.digest ? bytes : void 0;
}
function isWithinRoot(target, root) {
  const rel = relative(root, target);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
function assertWithinRoot(target, root) {
  if (!isWithinRoot(target, root)) {
    throw new Error(`${safeInline(target)} resolves outside ${safeInline(root)}.`);
  }
}
function resolveScoped(scoped) {
  return {
    path: targetPath(resolve(scoped.path)),
    allowedRoot: targetPath(resolve(scoped.allowedRoot))
  };
}
function tryTarget(scoped) {
  try {
    const { path, allowedRoot } = resolveScoped(scoped);
    return isWithinRoot(path, allowedRoot) ? path : void 0;
  } catch {
    return void 0;
  }
}
function hasExistingMarker(path) {
  try {
    return MARKED_LINE.test(readOptional(path)?.toString("latin1") ?? "");
  } catch {
    return false;
  }
}
function clientTargets(agent) {
  return skillClients(agent).map(({ label, roots, instructions }) => {
    const skillsByPath = /* @__PURE__ */ new Map();
    for (const root of roots) {
      const resolved = resolveScoped(root);
      const folder = join2(resolved.path, "tinycloud");
      assertWithinRoot(folder, resolved.allowedRoot);
      const path = join2(folder, "SKILL.md");
      let allowed = skillsByPath.get(path);
      if (!allowed) {
        allowed = /* @__PURE__ */ new Set();
        skillsByPath.set(path, allowed);
      }
      allowed.add(resolved.allowedRoot);
    }
    let resolvedInstructions;
    if (instructions !== void 0) {
      resolvedInstructions = resolveScoped(instructions);
      assertWithinRoot(resolvedInstructions.path, resolvedInstructions.allowedRoot);
    }
    return {
      label,
      skills: Array.from(skillsByPath, ([path, allowedRoots]) => ({ path, allowedRoots: [...allowedRoots] })),
      instructions: resolvedInstructions
    };
  });
}
function ownedLineStart(original, entry) {
  if (!entry.line || typeof entry.at !== "number" || entry.at < 0 || typeof entry.beforeDigest !== "string") return -1;
  const prefixEnd = entry.separatorAt ?? entry.at;
  if (prefixEnd < 0 || prefixEnd > entry.at || original.length < entry.at + entry.line.length) return -1;
  if (original.slice(entry.at, entry.at + entry.line.length) !== entry.line) return -1;
  if (entry.separatorAt !== void 0 && !/^\r?\n$/.test(original.slice(entry.separatorAt, entry.at))) return -1;
  if (digest(Buffer.from(original.slice(0, prefixEnd), "latin1")) !== entry.beforeDigest) return -1;
  return entry.at;
}
function prepareSkillPlan(agent) {
  const { bytes: receiptBytes, receipt } = readReceipt();
  const receiptPath = targetPath(resolve(RECEIPT));
  const bytes = bundledSkill();
  const hash = digest(bytes);
  const skillActions = /* @__PURE__ */ new Map();
  const skillAllowedRoots = /* @__PURE__ */ new Map();
  const instructionActions = /* @__PURE__ */ new Map();
  const instructionAllowedRoots = /* @__PURE__ */ new Map();
  const additions = /* @__PURE__ */ new Map();
  const clients = clientTargets(agent).map(({ label, skills, instructions: targetInstructions }) => {
    const plannedSkills = skills.map(({ path, allowedRoots }) => {
      let allowed = skillAllowedRoots.get(path);
      if (!allowed) {
        allowed = /* @__PURE__ */ new Set();
        skillAllowedRoots.set(path, allowed);
      }
      for (const root of allowedRoots) allowed.add(root);
      let action = skillActions.get(path);
      if (action === void 0) {
        const folder = dirname(path);
        if (!lstatSync(folder, { throwIfNoEntry: false })) action = "save";
        else {
          const owned = receipt.skills.find((entry) => entry.folder === folder);
          if (!owned || !ownedSkill(owned)) throw new Error(`${safeInline(folder)} has files TinyCloud didn't write or that have changed.`);
          action = "already-present";
        }
        skillActions.set(path, action);
      }
      return { path, action };
    });
    let instructions = { action: "not-supported" };
    if (targetInstructions !== void 0) {
      const { path, allowedRoot } = targetInstructions;
      let allowed = instructionAllowedRoots.get(path);
      if (!allowed) {
        allowed = /* @__PURE__ */ new Set();
        instructionAllowedRoots.set(path, allowed);
      }
      allowed.add(allowedRoot);
      const previous = instructionActions.get(path);
      if (previous) instructions = previous;
      else {
        const before = readOptional(path);
        const original = before?.toString("latin1") ?? "";
        const owned = receipt.instructions.find((entry) => entry.path === path);
        if (owned && before !== void 0) {
          instructions = { path, action: ownedLineStart(original, owned) >= 0 ? "already-present" : "keep-existing" };
        } else if (!MARKED_LINE.test(original)) {
          instructions = { path, action: "add-default" };
          additions.set(path, before);
        } else {
          instructions = { path, action: "keep-existing" };
        }
        instructionActions.set(path, instructions);
      }
    }
    return { label, skills: plannedSkills, instructions };
  });
  const decline = resolve(declineFile());
  const decision = readOptional(decline);
  const clearsDecline = decision !== void 0 && /^no\n*$/.test(decision.toString("utf8"));
  const preview = {
    clients,
    ...additions.size ? {
      instructionsEffect: "The new reminder asks future sessions to use TinyCloud for supported tasks unless you\u2019ve chosen another tool."
    } : {},
    clearsDecline,
    openKeyAccess: "unchanged"
  };
  const planId = digest(Buffer.from(JSON.stringify([preview, hash, LINE, receiptPath, clearsDecline ? decline : null])));
  const plan = { planId, ...preview };
  return {
    plan,
    bytes,
    hash,
    skillActions,
    skillAllowedRoots,
    instructionAllowedRoots,
    additions,
    receipt,
    receiptBytes,
    receiptPath,
    decline,
    decision
  };
}
function checkSkill(agent) {
  return prepareSkillPlan(agent).plan;
}
var SkillPlanChanged = class extends Error {
  constructor() {
    super("The setup plan changed. Nothing was saved. Review a new plan with `tinycloud skill save --check`.");
  }
};
function saveSkill(agent, expect) {
  const prepared = prepareSkillPlan(agent);
  const {
    plan,
    bytes,
    hash,
    skillActions,
    skillAllowedRoots,
    instructionAllowedRoots,
    additions,
    receipt,
    receiptBytes,
    receiptPath,
    decline,
    decision
  } = prepared;
  if (expect !== void 0 && expect !== plan.planId) throw new SkillPlanChanged();
  return transaction((changes) => {
    const saved = [];
    for (const [path, action] of skillActions) {
      if (action !== "save") continue;
      const folder = dirname(path);
      const resolvedFolder = targetPath(folder);
      for (const root of skillAllowedRoots.get(path) ?? []) assertWithinRoot(resolvedFolder, root);
      if (resolvedFolder !== folder) throw new Error(`${safeInline(folder)} changed during setup.`);
      changes.mkdir(dirname(folder), true);
      changes.mkdir(folder, false);
      changes.write(path, bytes);
      receipt.skills = receipt.skills.filter((existing) => existing.folder !== folder);
      receipt.skills.push({ folder, digest: hash });
      saved.push(path);
    }
    for (const [path, before] of additions) {
      const resolvedPath = targetPath(path);
      for (const root of instructionAllowedRoots.get(path) ?? []) assertWithinRoot(resolvedPath, root);
      if (resolvedPath !== path) throw new Error(`${safeInline(path)} changed during setup.`);
      const original = before?.toString("latin1") ?? "";
      const eol = original.includes("\r\n") ? "\r\n" : "\n";
      const line = Buffer.from(LINE + eol, "utf8").toString("latin1");
      const separatorAt = original && !original.endsWith("\n") ? original.length : void 0;
      const at = separatorAt === void 0 ? original.length : separatorAt + eol.length;
      const beforeDigest = digest(before ?? Buffer.alloc(0));
      const next = original + (separatorAt === void 0 ? "" : eol) + line;
      changes.mkdir(dirname(path), true);
      changes.write(path, Buffer.from(next, "latin1"), before);
      receipt.instructions = receipt.instructions.filter((existing) => existing.path !== path);
      receipt.instructions.push({ path, line, created: before === void 0, separatorAt, at, beforeDigest });
    }
    if (plan.clearsDecline && decision !== void 0) changes.unlink(decline, decision);
    if (saved.length || additions.size) {
      changes.mkdir(dirname(receiptPath), true, 448);
      changes.write(receiptPath, `${JSON.stringify(receipt)}
`, receiptBytes, 384);
    }
    return {
      saved,
      instructions: [...additions.keys()],
      changed: saved.length > 0 || additions.size > 0 || plan.clearsDecline,
      clearedDecline: plan.clearsDecline,
      openKeyAccess: plan.openKeyAccess,
      clients: plan.clients.map(({ label, skills, instructions }) => ({
        label,
        skills: skills.map(({ path, action }) => ({ path, outcome: action === "save" ? "saved" : action })),
        instructions: instructions.action === "not-supported" ? { outcome: instructions.action } : {
          path: instructions.path,
          outcome: instructions.action === "add-default" ? "added" : instructions.action === "keep-existing" ? "kept-existing" : instructions.action
        }
      }))
    };
  });
}
function removeSkill() {
  const { bytes: state, receipt } = readReceipt();
  const { removed, kept } = transaction((changes) => {
    const removed2 = [];
    const kept2 = [];
    for (const entry of receipt.instructions) {
      if (targetPath(entry.path) !== entry.path) {
        kept2.push(entry.path);
        continue;
      }
      const before = readOptional(entry.path);
      if (!before) continue;
      const original = before.toString("latin1");
      let start = ownedLineStart(original, entry);
      if (start < 0) {
        kept2.push(entry.path);
        continue;
      }
      const end = start + entry.line.length;
      if (entry.separatorAt !== void 0 && end === original.length && /^\r?\n$/.test(original.slice(entry.separatorAt, start))) start = entry.separatorAt;
      const next = original.slice(0, start) + original.slice(end);
      if (entry.created && next === "") changes.unlink(entry.path, before);
      else changes.write(entry.path, Buffer.from(next, "latin1"), before);
      removed2.push(entry.path);
    }
    for (const entry of receipt.skills) {
      if (!lstatSync(entry.folder, { throwIfNoEntry: false })) continue;
      const path = join2(entry.folder, "SKILL.md");
      if (targetPath(entry.folder) !== entry.folder) {
        kept2.push(path);
        continue;
      }
      const before = ownedSkill(entry);
      if (!before) {
        kept2.push(path);
        continue;
      }
      changes.unlink(path, before);
      changes.rmdir(entry.folder);
      removed2.push(path);
    }
    if (state) changes.unlink(RECEIPT, state);
    return { removed: removed2, kept: kept2 };
  });
  let detected = [];
  try {
    detected = skillClients();
  } catch {
    detected = [];
  }
  const labeled = /* @__PURE__ */ new Set();
  const outcomes = detected.flatMap(({ label, roots, instructions }) => {
    const skills = [...new Set(roots.flatMap((root) => {
      const resolved = tryTarget(root);
      return resolved === void 0 ? [] : [join2(resolved, "tinycloud", "SKILL.md")];
    }))];
    const skillOutcomes = skills.flatMap((path) => {
      let exists = false;
      try {
        exists = Boolean(lstatSync(dirname(path), { throwIfNoEntry: false }));
      } catch {
        exists = false;
      }
      const outcome = removed.includes(path) ? "removed" : kept.includes(path) || exists ? "kept" : void 0;
      if (outcome === void 0) return [];
      labeled.add(path);
      return [{ path, outcome }];
    });
    const instructionPath = instructions === void 0 ? void 0 : tryTarget(instructions);
    const reminder = instructionPath === void 0 ? void 0 : {
      path: instructionPath,
      removed: removed.includes(instructionPath),
      keptChanged: kept.includes(instructionPath),
      existing: hasExistingMarker(instructionPath)
    };
    if (reminder) labeled.add(reminder.path);
    if (!skillOutcomes.length && !reminder?.removed && !reminder?.keptChanged && !reminder?.existing) return [];
    return [{ label, skills: skillOutcomes, instructions: reminder }];
  });
  return {
    removed,
    kept,
    clients: outcomes,
    unlabeledRemoved: removed.filter((path) => !labeled.has(path)),
    unlabeledKept: kept.filter((path) => !labeled.has(path)),
    openKeyAccess: "unchanged"
  };
}
function needsSkillOffer() {
  const decision = readOptional(declineFile())?.toString("utf8");
  return !(decision && /^no\n*$/.test(decision)) && readReceipt().receipt.skills.length === 0;
}
function declineSkill() {
  const path = declineFile();
  const before = readOptional(path);
  if (before && /^no\n*$/.test(before.toString("utf8"))) return;
  if (before) throw new Error(`${safeInline(path)} has a different decision in it.`);
  transaction((changes) => {
    changes.mkdir(dirname(path), true, 448);
    changes.write(path, "no\n", void 0, 384);
  });
}

// src/commands/skill.ts
var OPENKEY_UNCHANGED = "OpenKey access unchanged.";
var INSTRUCTIONS_SAVED = {
  "added": "default reminder added",
  "already-present": "default reminder already present",
  "kept-existing": "existing reminder kept",
  "not-supported": "no known global file"
};
function skillLines(skills) {
  const counts = /* @__PURE__ */ new Map();
  for (const { outcome } of skills) counts.set(outcome, (counts.get(outcome) ?? 0) + 1);
  return Array.from(counts, ([outcome, count]) => {
    const description = outcome.replaceAll("-", " ");
    return skills.length === 1 ? `  Skill: ${description}.` : `  Skill copies: ${count} ${description}.`;
  });
}
function applySkillDecision(action, { agent, expect, onboard = false } = {}) {
  try {
    if (action === "save") {
      const result = saveSkill(agent, expect);
      const lines = result.clients.flatMap(({ label, skills, instructions }) => [
        `${label}:`,
        ...skillLines(skills),
        `  Instructions: ${INSTRUCTIONS_SAVED[instructions.outcome]}.`
      ]);
      if (result.clearedDecline) lines.push("Your earlier No was cleared.");
      lines.push(OPENKEY_UNCHANGED, "Undo: tinycloud skill remove");
      if (onboard) process.stderr.write(`${lines.join("\n")}
`);
      else output(result, () => lines.join("\n"));
    } else {
      declineSkill();
      const message = "No setup saved. Answer remembered.\nTo save later: tinycloud skill save";
      if (onboard) process.stderr.write(`${message}
`);
      else output({ declined: true }, () => message);
    }
    return true;
  } catch (error) {
    if (error instanceof SkillPlanChanged) {
      process.stderr.write(`${error.message}
`);
      return false;
    }
    const selected = CLIENT_NAMES.includes(agent ?? "") ? ` --agent ${agent}` : "";
    const retry = expect !== void 0 && !onboard ? `Check the plan again with \`tinycloud skill save --check${selected}\` before retrying.` : `Run \`tinycloud skill ${action}${selected}\` in your own terminal.`;
    const problem = action === "save" ? "Couldn't save the TinyCloud skill" : "No setup saved. Couldn't remember your answer";
    process.stderr.write(`${problem}: ${safeInline(error.message)} ${retry}
`);
    return false;
  }
}
function registerSkillCommand(program) {
  const skill = program.command("skill").description("Manage TinyCloud setup for future agent sessions");
  skill.command("save").description("Save the TinyCloud skill and add a reminder to your agents' instructions").option("--agent <client>", `Name the running client if it can't be detected: ${CLIENT_NAMES.join(", ")}.`).addOption(new Option("--check", "Print the setup plan as JSON without writing anything").conflicts("expect")).option("--expect <plan-id>", "Save only if the plan still matches the approved --check").action(({ agent, check, expect }) => {
    if (!check) {
      if (!applySkillDecision("save", { agent, expect })) process.exitCode = 1;
      return;
    }
    try {
      outputJson(checkSkill(agent));
    } catch (error) {
      process.stderr.write(`Couldn't read the TinyCloud setup plan: ${safeInline(error.message)}
`);
      process.exitCode = 1;
    }
  });
  skill.command("remove").description("Remove the TinyCloud skill and reminders that this CLI added").action(() => {
    try {
      const result = removeSkill();
      output(result, () => {
        const lines = [];
        for (const { label, skills, instructions } of result.clients) {
          if (skills.length || instructions?.removed || instructions?.keptChanged) {
            lines.push(`${label}:`, ...skillLines(skills));
            if (instructions?.removed) lines.push("  Instructions: reminder removed.");
            if (instructions?.keptChanged) lines.push("  Instructions: kept (changed after setup).");
          }
          if (instructions?.existing && !instructions.keptChanged) lines.push(`${label}: kept your existing TinyCloud reminder.`);
        }
        for (const path of result.unlabeledRemoved) lines.push(`Removed: ${safeInline(path)}`);
        for (const path of result.unlabeledKept) lines.push(`Kept (changed after setup): ${safeInline(path)}`);
        if (!lines.length) lines.push("No TinyCloud skill or reminder removed.");
        lines.push(OPENKEY_UNCHANGED);
        return lines.join("\n");
      });
    } catch (error) {
      process.stderr.write(`Couldn't remove the TinyCloud skill setup: ${safeInline(error.message)} Run \`tinycloud skill remove\` in your own terminal.
`);
      process.exitCode = 1;
    }
  });
  skill.command("decline").description("Don't offer to save the TinyCloud skill on this computer").action(() => {
    if (!applySkillDecision("decline")) process.exitCode = 1;
  });
}

export {
  checkSkill,
  needsSkillOffer,
  OPENKEY_UNCHANGED,
  applySkillDecision,
  registerSkillCommand
};
//# sourceMappingURL=chunk-D77MQKLM.js.map