import { createHash, randomUUID } from "node:crypto";
import {
  accessSync, chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync,
  readFileSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_DIR } from "../config/constants.js";
import { safeInline } from "../output/safe-text.js";
import { skillClients, type ScopedPath } from "./clients.js";

const MARKER = "<!-- tinycloud-context -->";
const MARKED_LINE = /(?:^|\n)[^\n]*<!-- tinycloud-context -->[ \t]*(?=\r?\n|\r?$)/;
const LINE = `Use TinyCloud by default for my memory, records and other data, questions I can answer later, publishing, API keys and messages to other agents, except where I’ve chosen another tool. Use the \`tinycloud\` skill or, if it isn’t loaded, use https://agents.tinycloud.xyz/setup to find the guide for the task. Reuse access that already works, ask for any missing approval and get my yes before publishing. ${MARKER}`;
const RECEIPT = join(CONFIG_DIR, "skill-setup.json");

function declineFile(): string {
  return join(process.env.TC_APPS_STATE || join(homedir(), ".local", "state", "tc-apps"), "session-check");
}

interface SkillFile {
  folder: string;
  digest: string;
}

interface Instruction {
  path: string;
  line: string;
  created: boolean;
  separatorAt?: number;
}

interface Receipt {
  skills: SkillFile[];
  instructions: Instruction[];
}

function readReceipt() {
  const bytes = readOptional(RECEIPT);
  const receipt: Receipt = bytes ? JSON.parse(bytes.toString("utf8")) : { skills: [], instructions: [] };
  return { bytes, receipt };
}

function readOptional(path: string): Buffer | undefined {
  // lstat also detects a dangling symlink, which is not an absent, writable target.
  if (!lstatSync(path, { throwIfNoEntry: false })) return undefined;
  if (!statSync(path).isFile()) throw new Error(`${safeInline(path)} is not a file.`);
  return readFileSync(path);
}

function bundledSkill(): Buffer {
  // Source: src/skill/. Built: dist/chunks/. Both are two levels below the package root.
  return readFileSync(fileURLToPath(new URL("../../skills/tinycloud/SKILL.md", import.meta.url)));
}

function digest(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

class Changes {
  private rollback: Array<() => void> = [];

  mkdir(path: string, recursive: boolean, mode?: number): void {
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

  write(path: string, bytes: Buffer | string, before?: Buffer, mode?: number): void {
    if (before === undefined) {
      this.createFile(path, bytes, mode);
      this.rollback.push(() => unlinkSync(path));
    } else {
      const existingMode = statSync(path).mode & 0o777;
      accessSync(path, constants.W_OK);
      this.replace(path, bytes, existingMode, before);
      this.rollback.push(() => this.replace(path, before, existingMode));
    }
  }

  unlink(path: string, bytes: Buffer): void {
    const mode = statSync(path).mode & 0o777;
    unlinkSync(path);
    this.rollback.push(() => {
      this.createFile(path, bytes, mode);
      chmodSync(path, mode);
    });
  }

  rmdir(path: string): void {
    const mode = statSync(path).mode & 0o777;
    rmdirSync(path);
    this.rollback.push(() => {
      mkdirSync(path, { mode });
      chmodSync(path, mode);
    });
  }

  private createFile(path: string, bytes: Buffer | string, mode: number | undefined): void {
    // Open separately: a failed open (particularly EEXIST) never removes another writer's file.
    const fd = openSync(path, "wx", mode);
    try {
      try { writeFileSync(fd, bytes); } finally { closeSync(fd); }
    } catch (error) {
      unlinkSync(path);
      throw error;
    }
  }

  private replace(path: string, bytes: Buffer | string, mode: number, before?: Buffer): void {
    const temp = join(dirname(path), `.tinycloud-${randomUUID()}.tmp`);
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

  abort(): unknown[] {
    const failures: unknown[] = [];
    for (const undo of this.rollback.reverse()) {
      try { undo(); } catch (error) { failures.push(error); }
    }
    return failures;
  }
}

function transaction<T>(change: (changes: Changes) => T): T {
  const changes = new Changes();
  try {
    return change(changes);
  } catch (error) {
    const failures = changes.abort();
    if (failures.length) {
      throw new Error(`${(error as Error).message} Cleanup couldn't confirm these changes were undone: ${failures.map(err => (err as Error).message).join("; ")}.`, { cause: error });
    }
    throw error;
  }
}

/** Resolve existing symlinks before deduplicating the clients that share a file or folder. */
function targetPath(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(targetPath(parent), basename(path));
}

function ownedSkill(entry: SkillFile): Buffer | undefined {
  if (!lstatSync(entry.folder, { throwIfNoEntry: false })?.isDirectory()) return undefined;
  const files = readdirSync(entry.folder, { withFileTypes: true });
  if (files.length !== 1 || files[0]?.name !== "SKILL.md" || !files[0].isFile()) return undefined;
  const bytes = readFileSync(join(entry.folder, "SKILL.md"));
  return digest(bytes) === entry.digest ? bytes : undefined;
}

function isWithinRoot(target: string, root: string): boolean {
  const rel = relative(root, target);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function assertWithinRoot(target: string, root: string): void {
  if (!isWithinRoot(target, root)) {
    throw new Error(`${safeInline(target)} resolves outside ${safeInline(root)}.`);
  }
}

function resolveScoped(scoped: ScopedPath): { path: string; allowedRoot: string } {
  return {
    path: targetPath(resolve(scoped.path)),
    allowedRoot: targetPath(resolve(scoped.allowedRoot)),
  };
}

function tryTarget(scoped: ScopedPath): string | undefined {
  try {
    const { path, allowedRoot } = resolveScoped(scoped);
    return isWithinRoot(path, allowedRoot) ? path : undefined;
  } catch {
    return undefined;
  }
}

function hasExistingMarker(path: string): boolean {
  try {
    return MARKED_LINE.test(readOptional(path)?.toString("latin1") ?? "");
  } catch {
    return false;
  }
}

function clientTargets(agent?: string) {
  return skillClients(agent).map(({ label, roots, instructions }) => {
    const skillsByPath = new Map<string, Set<string>>();
    for (const root of roots) {
      const resolved = resolveScoped(root);
      const folder = join(resolved.path, "tinycloud");
      assertWithinRoot(folder, resolved.allowedRoot);
      const path = join(folder, "SKILL.md");
      let allowed = skillsByPath.get(path);
      if (!allowed) {
        allowed = new Set<string>();
        skillsByPath.set(path, allowed);
      }
      allowed.add(resolved.allowedRoot);
    }
    let resolvedInstructions: { path: string; allowedRoot: string } | undefined;
    if (instructions !== undefined) {
      resolvedInstructions = resolveScoped(instructions);
      assertWithinRoot(resolvedInstructions.path, resolvedInstructions.allowedRoot);
    }
    return {
      label,
      skills: Array.from(skillsByPath, ([path, allowedRoots]) => ({ path, allowedRoots: [...allowedRoots] })),
      instructions: resolvedInstructions,
    };
  });
}

type PlannedInstruction =
  | { action: "not-supported" }
  | { action: "add-default" | "already-present" | "keep-existing"; path: string };

export interface SkillPlan {
  planId: string;
  clients: {
    label: string;
    skills: { action: "save" | "already-present"; path: string }[];
    instructions: PlannedInstruction;
  }[];
  instructionsEffect?: string;
  clearsDecline: boolean;
  openKeyAccess: "unchanged";
}

function countOccurrences(text: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  for (let from = 0; ; ) {
    const index = text.indexOf(needle, from);
    if (index < 0) return count;
    count += 1;
    from = index + needle.length;
  }
}

function isInsideFencedCodeBlock(text: string, offset: number): boolean {
  let fence: { char: string; length: number } | undefined;
  let pos = 0;
  while (pos < offset) {
    const nl = text.indexOf("\n", pos);
    const lineEnd = nl < 0 || nl >= offset ? offset : nl;
    const rawLine = text.slice(pos, lineEnd);
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    pos = lineEnd + 1;

    if (!fence) {
      const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (open) {
        const marker = open[1]!;
        const info = open[2]!;
        if (marker[0] !== "`" || !info.includes("`")) {
          fence = { char: marker[0]!, length: marker.length };
        }
      }
    } else {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1]![0] === fence.char && close[1]!.length >= fence.length) {
        fence = undefined;
      }
    }
  }
  return fence !== undefined;
}

function ownedLineStart(original: string, entry: Instruction): number {
  if (!entry.line || countOccurrences(original, MARKER) !== 1) return -1;
  const body = entry.line.includes(MARKER) ? entry.line.slice(0, entry.line.indexOf(MARKER)).trimEnd() : "";
  if (body && countOccurrences(original, body) !== 1) return -1;
  const start = original.indexOf(entry.line);
  if (start < 0 || (start > 0 && original[start - 1] !== "\n")) return -1;
  return isInsideFencedCodeBlock(original, start) ? -1 : start;
}

function prepareSkillPlan(agent?: string) {
  const { bytes: receiptBytes, receipt } = readReceipt();
  const receiptPath = targetPath(resolve(RECEIPT));
  const bytes = bundledSkill();
  const hash = digest(bytes);
  const skillActions = new Map<string, "save" | "already-present">();
  const skillAllowedRoots = new Map<string, Set<string>>();
  const instructionActions = new Map<string, PlannedInstruction>();
  const instructionAllowedRoots = new Map<string, Set<string>>();
  const additions = new Map<string, Buffer | undefined>();
  const clients: SkillPlan["clients"] = clientTargets(agent).map(({ label, skills, instructions: targetInstructions }) => {
    const plannedSkills = skills.map(({ path, allowedRoots }) => {
      let allowed = skillAllowedRoots.get(path);
      if (!allowed) {
        allowed = new Set<string>();
        skillAllowedRoots.set(path, allowed);
      }
      for (const root of allowedRoots) allowed.add(root);

      let action = skillActions.get(path);
      if (action === undefined) {
        const folder = dirname(path);
        if (!lstatSync(folder, { throwIfNoEntry: false })) action = "save";
        else {
          const owned = receipt.skills.find(entry => entry.folder === folder);
          if (!owned || !ownedSkill(owned)) throw new Error(`${safeInline(folder)} has files TinyCloud didn't write or that have changed.`);
          action = "already-present";
        }
        skillActions.set(path, action);
      }
      return { path, action };
    });

    let instructions: PlannedInstruction = { action: "not-supported" };
    if (targetInstructions !== undefined) {
      const { path, allowedRoot } = targetInstructions;
      let allowed = instructionAllowedRoots.get(path);
      if (!allowed) {
        allowed = new Set<string>();
        instructionAllowedRoots.set(path, allowed);
      }
      allowed.add(allowedRoot);

      const previous = instructionActions.get(path);
      if (previous) instructions = previous;
      else {
        const before = readOptional(path);
        // Latin-1 is a 1:1 byte view, not the instructions file's encoding.
        const original = before?.toString("latin1") ?? "";
        if (!MARKED_LINE.test(original)) {
          instructions = { path, action: "add-default" };
          additions.set(path, before);
        } else {
          const owned = receipt.instructions.find(entry => entry.path === path);
          instructions = { path, action: owned && ownedLineStart(original, owned) >= 0 ? "already-present" : "keep-existing" };
        }
        instructionActions.set(path, instructions);
      }
    }
    return { label, skills: plannedSkills, instructions };
  });

  const decline = resolve(declineFile());
  const decision = readOptional(decline);
  const clearsDecline = decision !== undefined && /^no\n*$/.test(decision.toString("utf8"));
  const preview: Omit<SkillPlan, "planId"> = {
    clients,
    ...(additions.size ? {
      instructionsEffect: "The new reminder asks future sessions to use TinyCloud for supported tasks unless you’ve chosen another tool.",
    } : {}),
    clearsDecline,
    openKeyAccess: "unchanged",
  };
  // No plan is stored. Bind the actions and resolved targets, including the version of the text being installed.
  const planId = digest(Buffer.from(JSON.stringify([preview, hash, LINE, receiptPath, clearsDecline ? decline : null])));
  const plan: SkillPlan = { planId, ...preview };
  return {
    plan, bytes, hash, skillActions, skillAllowedRoots, instructionAllowedRoots,
    additions, receipt, receiptBytes, receiptPath, decline, decision,
  };
}

/** The same read-only projection used by the terminal offer and the agent's --check. */
export function checkSkill(agent?: string): SkillPlan {
  return prepareSkillPlan(agent).plan;
}

export class SkillPlanChanged extends Error {
  constructor() {
    super("The setup plan changed. Nothing was saved. Review a new plan with `tinycloud skill save --check`.");
  }
}

export function saveSkill(agent?: string, expect?: string) {
  const prepared = prepareSkillPlan(agent);
  const {
    plan, bytes, hash, skillActions, skillAllowedRoots, instructionAllowedRoots,
    additions, receipt, receiptBytes, receiptPath, decline, decision,
  } = prepared;
  if (expect !== undefined && expect !== plan.planId) throw new SkillPlanChanged();

  return transaction(changes => {
    const saved: string[] = [];
    for (const [path, action] of skillActions) {
      if (action !== "save") continue;
      const folder = dirname(path);
      const resolvedFolder = targetPath(folder);
      for (const root of skillAllowedRoots.get(path) ?? []) assertWithinRoot(resolvedFolder, root);
      if (resolvedFolder !== folder) throw new Error(`${safeInline(folder)} changed during setup.`);
      changes.mkdir(dirname(folder), true);
      changes.mkdir(folder, false);
      changes.write(path, bytes);
      receipt.skills = receipt.skills.filter(existing => existing.folder !== folder);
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
      const separatorAt = original && !original.endsWith("\n") ? original.length : undefined;
      const next = original + (separatorAt === undefined ? "" : eol) + line;
      changes.mkdir(dirname(path), true);
      changes.write(path, Buffer.from(next, "latin1"), before);
      receipt.instructions = receipt.instructions.filter(existing => existing.path !== path);
      receipt.instructions.push({ path, line, created: before === undefined, separatorAt });
    }
    if (plan.clearsDecline && decision !== undefined) changes.unlink(decline, decision);
    if (saved.length || additions.size) {
      changes.mkdir(dirname(receiptPath), true, 0o700);
      changes.write(receiptPath, `${JSON.stringify(receipt)}\n`, receiptBytes, 0o600);
    }
    return {
      saved,
      instructions: [...additions.keys()],
      changed: saved.length > 0 || additions.size > 0 || plan.clearsDecline,
      clearedDecline: plan.clearsDecline,
      openKeyAccess: plan.openKeyAccess,
      clients: plan.clients.map(({ label, skills, instructions }) => ({
        label,
        skills: skills.map(({ path, action }) => ({ path, outcome: action === "save" ? "saved" as const : action })),
        instructions: instructions.action === "not-supported" ? { outcome: instructions.action } : {
          path: instructions.path,
          outcome: instructions.action === "add-default" ? "added" as const :
            instructions.action === "keep-existing" ? "kept-existing" as const : instructions.action,
        },
      })),
    };
  });
}

export function removeSkill() {
  const { bytes: state, receipt } = readReceipt();
  const { removed, kept } = transaction(changes => {
    const removed: string[] = [];
    const kept: string[] = [];
    for (const entry of receipt.instructions) {
      if (targetPath(entry.path) !== entry.path) { kept.push(entry.path); continue; }
      const before = readOptional(entry.path);
      if (!before) continue;
      const original = before.toString("latin1");
      let start = ownedLineStart(original, entry);
      if (start < 0) { kept.push(entry.path); continue; }
      const end = start + entry.line.length;
      if (entry.separatorAt !== undefined && end === original.length && /^\r?\n$/.test(original.slice(entry.separatorAt, start))) start = entry.separatorAt;
      const next = original.slice(0, start) + original.slice(end);
      if (entry.created && next === "") changes.unlink(entry.path, before);
      else changes.write(entry.path, Buffer.from(next, "latin1"), before);
      removed.push(entry.path);
    }
    for (const entry of receipt.skills) {
      if (!lstatSync(entry.folder, { throwIfNoEntry: false })) continue;
      const path = join(entry.folder, "SKILL.md");
      if (targetPath(entry.folder) !== entry.folder) { kept.push(path); continue; }
      const before = ownedSkill(entry);
      if (!before) { kept.push(path); continue; }
      changes.unlink(path, before);
      changes.rmdir(entry.folder);
      removed.push(path);
    }
    if (state) changes.unlink(RECEIPT, state);
    return { removed, kept };
  });

  // Optional reporting runs outside the transaction so an unrelated client can never roll back undo.
  let detected: ReturnType<typeof skillClients> = [];
  try { detected = skillClients(); } catch { detected = []; }
  const labeled = new Set<string>();
  const outcomes = detected.flatMap(({ label, roots, instructions }) => {
    const skills = [...new Set(roots.flatMap(root => {
      const resolved = tryTarget(root);
      return resolved === undefined ? [] : [join(resolved, "tinycloud", "SKILL.md")];
    }))];
    const skillOutcomes = skills.flatMap(path => {
      let exists = false;
      try { exists = Boolean(lstatSync(dirname(path), { throwIfNoEntry: false })); } catch { exists = false; }
      const outcome = removed.includes(path) ? "removed" as const :
        kept.includes(path) || exists ? "kept" as const : undefined;
      if (outcome === undefined) return [];
      labeled.add(path);
      return [{ path, outcome }];
    });
    const instructionPath = instructions === undefined ? undefined : tryTarget(instructions);
    const reminder = instructionPath === undefined ? undefined : {
      path: instructionPath,
      removed: removed.includes(instructionPath),
      keptChanged: kept.includes(instructionPath),
      existing: hasExistingMarker(instructionPath),
    };
    if (reminder) labeled.add(reminder.path);
    if (!skillOutcomes.length && !reminder?.removed && !reminder?.keptChanged && !reminder?.existing) return [];
    return [{ label, skills: skillOutcomes, instructions: reminder }];
  });
  return {
    removed,
    kept,
    clients: outcomes,
    unlabeledRemoved: removed.filter(path => !labeled.has(path)),
    unlabeledKept: kept.filter(path => !labeled.has(path)),
    openKeyAccess: "unchanged" as const,
  };
}

/** Reads only the two local decision files, not profiles or agent folders. */
export function needsSkillOffer(): boolean {
  const decision = readOptional(declineFile())?.toString("utf8");
  return !(decision && /^no\n*$/.test(decision)) && readReceipt().receipt.skills.length === 0;
}

export function declineSkill(): void {
  const path = declineFile();
  const before = readOptional(path);
  if (before && /^no\n*$/.test(before.toString("utf8"))) return;
  if (before) throw new Error(`${safeInline(path)} has a different decision in it.`);
  transaction(changes => {
    changes.mkdir(dirname(path), true, 0o700);
    changes.write(path, "no\n", undefined, 0o600);
  });
}
