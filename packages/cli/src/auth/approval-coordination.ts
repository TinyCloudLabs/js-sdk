import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readlinkSync } from "node:fs";
import { chmod, link, lstat, mkdir, open, readFile, rm, rmdir, unlink, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { profilePath } from "@tinycloud/operations/state";
import type { OpenKeyApprovalRequestV1 } from "@tinycloud/share-envelope/links";
import { ExitCode } from "../config/constants.js";
import { ProfileManager } from "../config/profiles.js";
import { PRIVATE_DIR_MODE, PRIVATE_FILE_MODE, readJson, writeJsonDurable } from "../config/storage.js";
import type { ProfileConfig } from "../config/types.js";
import { normalizePkhIdentifier } from "../lib/space.js";
import { CLIError } from "../output/errors.js";
import { APPROVAL_COORD_DIR, APPROVAL_RETIRED_FILE, inProcessRetirements } from "./approval-cleanup.js";
import { safeRerunPhrase } from "./next-line.js";
import { canonicalJson, ownerSpaceId } from "./scoped-login.js";

export { APPROVAL_COORD_DIR, APPROVAL_RETIRED_FILE, clearApprovalCoordination } from "./approval-cleanup.js";
export const MAX_RETIREMENT_ENTRIES = 16;
export const RETIREMENT_TTL_MS = 15 * 60_000;

const LOCK_RETRY_MS = 25;
const LOCK_HEARTBEAT_MS = 2_000;
const STALE_LOCK_MS = 30_000;
const CORRUPT_LOCK_GRACE_MS = 2_000;
const RECLAIM_LOCK_TIMEOUT_MS = 15_000;

export type ApprovalRetirementCode =
  | "APPROVAL_REQUEST_DECLINED"
  | "APPROVAL_REQUEST_EXPIRED"
  | "APPROVAL_RESULT_EXPIRED"
  | "APPROVAL_REQUEST_NOT_FOUND"
  | "APPROVAL_RESULT_NOT_FOUND";

const VALID_RETIREMENT_CODES: ReadonlySet<string> = new Set<ApprovalRetirementCode>([
  "APPROVAL_REQUEST_DECLINED",
  "APPROVAL_REQUEST_EXPIRED",
  "APPROVAL_RESULT_EXPIRED",
  "APPROVAL_REQUEST_NOT_FOUND",
  "APPROVAL_RESULT_NOT_FOUND",
]);

/** Compact, non-secret terminal retirement signal (no approvalUrl, metadata, or message copy). */
export interface ApprovalRetirementRecord {
  readonly matchHash: string;
  readonly requestId: string;
  readonly completedAtMs: number;
  readonly code: ApprovalRetirementCode;
  readonly exitCode: number;
}

interface CoordLockOwner {
  readonly pid: number;
  readonly instanceId: string;
  readonly token: string;
  readonly createdAtMs: number;
  readonly bootId?: string;
  readonly pidNamespace?: string;
  readonly processStartTime?: string;
}

interface ProcessOrigin {
  readonly bootId: string;
  readonly pidNamespace: string;
  readonly processStartTime: string;
}

export class CoordLockTimeoutError extends Error {
  constructor(profile: string) {
    super(`Timed out waiting for approval coordination lock on profile "${profile}".`);
    this.name = "CoordLockTimeoutError";
  }
}

const globalState = globalThis as unknown as Record<symbol, unknown>;
const processInstanceId: string =
  (globalState[Symbol.for("tinycloud.cli.approvalCoordInstance.v1")] as string | undefined) ??
  (globalState[Symbol.for("tinycloud.cli.approvalCoordInstance.v1")] = randomUUID()) as string;
const activeCoordTokens: Set<string> =
  (globalState[Symbol.for("tinycloud.cli.approvalCoordTokens.v1")] as Set<string> | undefined) ??
  (globalState[Symbol.for("tinycloud.cli.approvalCoordTokens.v1")] = new Set<string>()) as Set<string>;

let cachedOrigin: ProcessOrigin | null | undefined;

function readLinuxProcessOrigin(): ProcessOrigin | null {
  if (cachedOrigin !== undefined) return cachedOrigin;
  if (process.platform !== "linux") return cachedOrigin = null;
  try {
    const bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    const pidNamespace = readlinkSync("/proc/self/ns/pid");
    const statText = readFileSync("/proc/self/stat", "utf8");
    const closeParen = statText.lastIndexOf(") ");
    const processStartTime = closeParen < 0 ? undefined : statText.slice(closeParen + 2).trim().split(/\s+/)[19];
    if (!/^[0-9a-f-]{36}$/.test(bootId) || !/^pid:\[[0-9]+\]$/.test(pidNamespace) ||
      !processStartTime || !/^[0-9]+$/.test(processStartTime)) {
      return cachedOrigin = null;
    }
    return cachedOrigin = { bootId, pidNamespace, processStartTime };
  } catch {
    return cachedOrigin = null;
  }
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === code;
}

function isProcessDead(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return isErrno(error, "ESRCH");
  }
}

async function readLinuxPidStat(pid: number): Promise<{ state: string; startTime: string } | "missing" | "unknown"> {
  if (process.platform !== "linux") return "unknown";
  try {
    const text = await readFile(`/proc/${pid}/stat`, "utf8");
    const closeParen = text.lastIndexOf(") ");
    if (closeParen < 0) return "unknown";
    const fields = text.slice(closeParen + 2).trim().split(/\s+/);
    const state = fields[0];
    const startTime = fields[19];
    if (!state || !startTime || !/^[0-9]+$/.test(startTime)) return "unknown";
    return { state, startTime };
  } catch (error) {
    return isErrno(error, "ENOENT") ? "missing" : "unknown";
  }
}

function parseLockOwner(raw: string): CoordLockOwner | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.pid !== "number" || !Number.isInteger(parsed.pid) || parsed.pid <= 0 ||
      typeof parsed.instanceId !== "string" || parsed.instanceId.length === 0 ||
      typeof parsed.token !== "string" || parsed.token.length === 0 ||
      typeof parsed.createdAtMs !== "number" || !Number.isFinite(parsed.createdAtMs)
    ) {
      return null;
    }
    return {
      pid: parsed.pid,
      instanceId: parsed.instanceId,
      token: parsed.token,
      createdAtMs: parsed.createdAtMs,
      ...(typeof parsed.bootId === "string" ? { bootId: parsed.bootId } : {}),
      ...(typeof parsed.pidNamespace === "string" ? { pidNamespace: parsed.pidNamespace } : {}),
      ...(typeof parsed.processStartTime === "string" ? { processStartTime: parsed.processStartTime } : {}),
    };
  } catch {
    return null;
  }
}

async function isLockOwnerDead(lockPath: string, owner: CoordLockOwner | null, mtimeMs: number, nowMs: number): Promise<boolean> {
  if (!owner) {
    return nowMs - mtimeMs >= CORRUPT_LOCK_GRACE_MS;
  }
  if (owner.pid === process.pid && owner.instanceId === processInstanceId) {
    return !activeCoordTokens.has(owner.token);
  }
  const current = readLinuxProcessOrigin();
  if (current !== null) {
    if (owner.bootId !== undefined && owner.bootId !== current.bootId) return true;
    if (owner.pidNamespace === undefined || owner.pidNamespace === current.pidNamespace) {
      if (isProcessDead(owner.pid)) return true;
      const stat = await readLinuxPidStat(owner.pid);
      if (stat === "missing") return true;
      if (stat !== "unknown") {
        if (stat.state === "Z" || stat.state === "X") return true;
        if (owner.processStartTime !== undefined && stat.startTime !== owner.processStartTime) return true;
      }
      return false;
    }
  } else if (isProcessDead(owner.pid)) {
    return true;
  }
  // Cross-namespace or unavailable /proc fallback: rely on heartbeat mtime staleness.
  if (nowMs - mtimeMs >= STALE_LOCK_MS) return true;
  // Also guard if lock was unlinked while checking.
  try {
    await lstat(lockPath);
    return false;
  } catch (error) {
    return isErrno(error, "ENOENT");
  }
}

/**
 * Canonical SHA-256 match key using already-normalized `configuredOrigin(...)` values,
 * normalized owner DID, and owner-canonicalized permission spaces.
 */
export function approvalMatchHash(params: {
  readonly spec: Omit<OpenKeyApprovalRequestV1, "resultEncryptionPublicJwk">;
  readonly openkeyOrigin: string;
  readonly apiOrigin: string;
  readonly linkApiOrigin: string;
  readonly expectedOwner?: string;
  readonly commandIntent?: string;
}): string {
  const normalizedOwner = params.expectedOwner === undefined ? undefined : normalizePkhIdentifier(params.expectedOwner);
  const { permissions, ...restSpec } = params.spec;
  const normalizedPermissions = permissions.map(({ space, ...permission }) => ({
    ...permission,
    space: normalizedOwner === undefined ? space : normalizePkhIdentifier(ownerSpaceId(space, normalizedOwner)),
  }));
  return createHash("sha256")
    .update(canonicalJson({
      spec: { ...restSpec, permissions: normalizedPermissions },
      openkeyOrigin: params.openkeyOrigin,
      apiOrigin: params.apiOrigin,
      linkApiOrigin: params.linkApiOrigin,
      ...(normalizedOwner === undefined ? {} : { expectedOwner: normalizedOwner }),
      ...(params.commandIntent === undefined ? {} : { commandIntent: params.commandIntent }),
    }))
    .digest("hex");
}

/**
 * Per-match coordination lock stored under `<profile>/.approval-coord/<hash>.lock`.
 * Never holds `ProfileManager.withLock` across caller `action` (so unrelated profile commands
 * and network calls never block), honors `deadlineMs`, enforces an optional logout/liveness
 * check before touching `.approval-coord`, and recovers dead owners race-free.
 */
export async function withApprovalMatchLock<T>(
  profile: string,
  matchHash: string,
  action: () => Promise<T>,
  options?: {
    readonly deadlineMs?: number;
    readonly now?: () => number;
    readonly sleep?: (ms: number) => Promise<void>;
    readonly assertLive?: () => Promise<void>;
    /** Direct flows also ACK results without creating the pending coordination directory. */
    readonly ack?: boolean;
  },
): Promise<T> {
  const now = options?.now ?? Date.now;
  const sleep = options?.sleep ?? ((ms: number) => wait(ms));
  const assertLive = options?.assertLive;
  await assertLive?.();
  const profileDir = await ProfileManager.ensureProfileDir(profile);
  const coordDir = options?.ack ? profileDir : join(profileDir, APPROVAL_COORD_DIR);
  const lockPath = join(coordDir, `${options?.ack ? ".approval-ack-" : ""}${matchHash.slice(0, 32)}.lock`);
  const token = randomUUID();
  const origin = readLinuxProcessOrigin();
  const ownerPayload = JSON.stringify({
    pid: process.pid,
    instanceId: processInstanceId,
    token,
    createdAtMs: Date.now(),
    ...(origin ?? {}),
  } satisfies CoordLockOwner);
  const tmpPath = join(coordDir, `.tmp-${process.pid}-${token}`);
  let acquired = false;
  let myIno: bigint | undefined;
  let myDev: bigint | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  activeCoordTokens.add(token);
  try {
    for (let attempt = 0; ; attempt++) {
      if (attempt > 0 && options?.deadlineMs !== undefined && now() >= options.deadlineMs) {
        throw new CoordLockTimeoutError(profile);
      }
      await assertLive?.();
      try {
        if (!options?.ack) {
          try { await mkdir(coordDir, { mode: PRIVATE_DIR_MODE }); }
          catch (error) { if (!isErrno(error, "EEXIST")) throw error; }
          const directory = await lstat(coordDir);
          if (!directory.isDirectory()) throw new Error(`${APPROVAL_COORD_DIR} must be a real directory.`);
          if ((directory.mode & 0o7777) !== PRIVATE_DIR_MODE) await chmod(coordDir, PRIVATE_DIR_MODE);
        }
        await writeFile(tmpPath, ownerPayload, { encoding: "utf8", mode: PRIVATE_FILE_MODE });
        try {
          await link(tmpPath, lockPath);
          acquired = true;
        } catch (error) {
          if (!isErrno(error, "EEXIST")) throw error;
        } finally {
          await unlink(tmpPath).catch(() => undefined);
        }
      } catch (error) {
        if (isErrno(error, "ENOENT")) {
          // Concurrent logout removed .approval-coord mid-attempt: re-check liveness before retrying.
          await assertLive?.();
          continue;
        }
        throw error;
      }
      if (acquired) {
        await assertLive?.();
        const stats = await lstat(lockPath, { bigint: true }).catch(() => null);
        if (stats) {
          myIno = stats.ino;
          myDev = stats.dev;
        }
        break;
      }

      // Inspect existing lock owner for dead-owner recovery.
      const inspect = await (async () => {
        try {
          const [raw, stats] = await Promise.all([readFile(lockPath, "utf8"), lstat(lockPath)]);
          return { owner: parseLockOwner(raw), mtimeMs: stats.mtimeMs };
        } catch (error) {
          if (isErrno(error, "ENOENT")) return "gone" as const;
          return null;
        }
      })();
      if (inspect === "gone") continue;

      if (inspect !== null && await isLockOwnerDead(lockPath, inspect.owner, inspect.mtimeMs, Date.now())) {
        const remaining = options?.deadlineMs === undefined ? RECLAIM_LOCK_TIMEOUT_MS : options.deadlineMs - now();
        if (remaining <= 0) throw new CoordLockTimeoutError(profile);
        // Serialize rare dead-owner unlinks briefly under ProfileManager.withLock so two reclaimers never unlink a live replacement.
        await ProfileManager.withLock(profile, async () => {
          try {
            const [raw, stats] = await Promise.all([readFile(lockPath, "utf8"), lstat(lockPath)]);
            const currentOwner = parseLockOwner(raw);
            const sameDead = inspect.owner !== null
              ? currentOwner?.token === inspect.owner.token
              : currentOwner === null && stats.mtimeMs === inspect.mtimeMs;
            if (sameDead) {
              await unlink(lockPath);
            }
          } catch (error) {
            if (!isErrno(error, "ENOENT")) throw error;
          }
        }, { timeoutMs: Math.min(RECLAIM_LOCK_TIMEOUT_MS, remaining) }).catch((error) => {
          if (options?.deadlineMs !== undefined && isErrno(error, "PROFILE_LOCK_TIMEOUT") && now() >= options.deadlineMs) {
            throw new CoordLockTimeoutError(profile);
          }
          throw error;
        });
        continue;
      }

      if (options?.deadlineMs !== undefined) {
        const remaining = options.deadlineMs - now();
        if (remaining <= 0) throw new CoordLockTimeoutError(profile);
        await sleep(Math.min(LOCK_RETRY_MS, remaining));
      } else {
        await sleep(LOCK_RETRY_MS);
      }
    }

    heartbeat = setInterval(() => {
      const stamp = new Date();
      void utimes(lockPath, stamp, stamp).catch(() => undefined);
    }, LOCK_HEARTBEAT_MS);
    heartbeat.unref?.();

    return await action();
  } finally {
    if (heartbeat !== undefined) clearInterval(heartbeat);
    if (acquired) {
      try {
        const stats = await lstat(lockPath, { bigint: true });
        if (myIno === undefined || myDev === undefined || (stats.ino === myIno && stats.dev === myDev)) {
          const raw = await readFile(lockPath, "utf8").catch(() => "");
          const current = parseLockOwner(raw);
          if (current === null || current.token === token) {
            await unlink(lockPath).catch(() => undefined);
          }
        }
      } catch {
        // Already removed (e.g. by logout cleanup).
      }
    }
    activeCoordTokens.delete(token);
    if (assertLive && !options?.ack) {
      let stillLive = true;
      try { await assertLive(); } catch { stillLive = false; }
      if (!stillLive) {
        await ProfileManager.withLock(profile, async () => {
          const current = await readJson<ProfileConfig>(join(profilePath(profile), "profile.json"));
          // Only an empty directory left by our attempt is safe to remove.
          if (current?.authSignedOut === true) await rmdir(coordDir);
        }, { requireProfile: true }).catch(() => undefined);
      }
    }
  }
}

function isValidRetirementRecord(value: unknown): value is ApprovalRetirementRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 5) return false;
  return (
    typeof record.matchHash === "string" && /^[0-9a-f]{64}$/.test(record.matchHash) &&
    typeof record.requestId === "string" && record.requestId.length > 0 && record.requestId.length <= 128 &&
    typeof record.completedAtMs === "number" && Number.isFinite(record.completedAtMs) &&
    typeof record.code === "string" && VALID_RETIREMENT_CODES.has(record.code) &&
    typeof record.exitCode === "number" && Number.isInteger(record.exitCode)
  );
}

function pruneRetirements(raw: unknown, nowMs: number): ApprovalRetirementRecord[] {
  if (!Array.isArray(raw)) return [];
  const byRequestId = new Map<string, ApprovalRetirementRecord>();
  for (const item of raw) {
    if (!isValidRetirementRecord(item)) continue;
    if (nowMs - item.completedAtMs > RETIREMENT_TTL_MS) continue;
    const prev = byRequestId.get(item.requestId);
    if (!prev || item.completedAtMs >= prev.completedAtMs) {
      byRequestId.set(item.requestId, {
        matchHash: item.matchHash,
        requestId: item.requestId,
        completedAtMs: item.completedAtMs,
        code: item.code,
        exitCode: item.exitCode,
      });
    }
  }
  return [...byRequestId.values()]
    .sort((a, b) => b.completedAtMs - a.completedAtMs)
    .slice(0, MAX_RETIREMENT_ENTRIES);
}

async function writeRetirementsFile(path: string, records: readonly ApprovalRetirementRecord[]): Promise<void> {
  if (records.length === 0) {
    await rm(path, { force: true });
    const parent = await open(dirname(path), "r").catch(() => undefined);
    if (parent) {
      try { await parent.sync(); } finally { await parent.close(); }
    }
    return;
  }
  await writeJsonDurable(path, records);
}

function retirementKey(profile: string, requestId: string): string {
  return `${profile}\0${requestId}`;
}

export async function readApprovalRetirements(profile: string, nowMs = Date.now()): Promise<ApprovalRetirementRecord[]> {
  const path = join(profilePath(profile), APPROVAL_RETIRED_FILE);
  const raw = await readJson<unknown>(path).catch(() => null);
  return pruneRetirements(raw, nowMs);
}

export async function recordApprovalRetirement(
  profile: string,
  record: ApprovalRetirementRecord,
  nowMs = Date.now(),
): Promise<void> {
  const compact: ApprovalRetirementRecord = {
    matchHash: record.matchHash,
    requestId: record.requestId,
    completedAtMs: record.completedAtMs,
    code: record.code,
    exitCode: record.exitCode,
  };
  await ProfileManager.withLock(profile, async () => {
    // Logout fence: never write retirement state to a signed-out profile.
    const current = await readJson<ProfileConfig>(join(profilePath(profile), "profile.json")).catch(() => null);
    if (current?.authSignedOut === true) return;
    const directory = await ProfileManager.ensureProfileDir(profile);
    const path = join(directory, APPROVAL_RETIRED_FILE);
    const existing = await readJson<unknown>(path).catch(() => null);
    const next = pruneRetirements([...(Array.isArray(existing) ? existing : []), compact], nowMs);
    await writeRetirementsFile(path, next);
    inProcessRetirements.set(retirementKey(profile, compact.requestId), process.hrtime.bigint());
    if (inProcessRetirements.size > MAX_RETIREMENT_ENTRIES * 8) {
      const oldest = inProcessRetirements.keys().next().value;
      if (oldest !== undefined) inProcessRetirements.delete(oldest);
    }
  }, { timeoutMs: RECLAIM_LOCK_TIMEOUT_MS });
}

export async function evictApprovalRetirement(
  profile: string,
  matchHash: string,
  nowMs = Date.now(),
): Promise<void> {
  const path = join(profilePath(profile), APPROVAL_RETIRED_FILE);
  const raw = await readJson<unknown>(path).catch(() => null);
  if (raw === null) return;
  await ProfileManager.withLock(profile, async () => {
    const current = await readJson<unknown>(path).catch(() => null);
    if (current === null) return;
    const next = pruneRetirements(current, nowMs).filter((item) => item.matchHash !== matchHash);
    await writeRetirementsFile(path, next);
  }, { timeoutMs: RECLAIM_LOCK_TIMEOUT_MS });
}

/**
 * Check whether an active retirement record applies to this invocation:
 * - By exact `requestId` (when polling a known request that disappeared from `approval-pending.json`), OR
 * - By `matchHash` when this invocation overlapped (`startedAtMs <= completedAtMs`).
 * Returns `{ kind: "retired", record }` for an overlap, `{ kind: "stale" }` when a later serial retry
 * (`startedAtMs > completedAtMs`) should evict stale records for `matchHash`, or `{ kind: "none" }`.
 */
export async function lookupApprovalRetirement(
  profile: string,
  params: {
    readonly matchHash: string;
    readonly requestId?: string;
    readonly startedAtMs: number;
    readonly startedAtNs: bigint;
    readonly explicitStartedAt: boolean;
    readonly nowMs?: number;
  },
): Promise<
  | { readonly kind: "retired"; readonly record: ApprovalRetirementRecord }
  | { readonly kind: "stale" }
  | { readonly kind: "none" }
> {
  const nowMs = params.nowMs ?? Date.now();
  const records = await readApprovalRetirements(profile, nowMs);
  if (params.requestId !== undefined) {
    const byId = records.find((item) => item.requestId === params.requestId);
    if (byId) return { kind: "retired", record: byId };
  }
  const matching = records.filter((item) => item.matchHash === params.matchHash);
  if (matching.length === 0) return { kind: "none" };
  for (const record of matching) {
    if (params.startedAtMs <= record.completedAtMs) {
      // Distinguish sub-millisecond sequential calls in the same process when no explicit startedAtMs was injected.
      if (!params.explicitStartedAt) {
        const retiredNs = inProcessRetirements.get(retirementKey(profile, record.requestId));
        if (retiredNs !== undefined && params.startedAtNs > retiredNs) {
          continue;
        }
      }
      return { kind: "retired", record };
    }
  }
  return { kind: "stale" };
}

/** Reconstruct the standard CLIError from a compact retirement record without persisting any message or URL copy. */
export function retirementError(profile: string, record: ApprovalRetirementRecord): CLIError {
  const rerun = safeRerunPhrase();
  switch (record.code) {
    case "APPROVAL_REQUEST_DECLINED":
      return new CLIError(
        "APPROVAL_REQUEST_DECLINED",
        `The owner declined the OpenKey approval request for profile "${profile}". Nothing was shared and no session was saved.`,
        ExitCode.PERMISSION_DENIED,
        { hint: `If the owner changes their mind, run ${rerun} to create a new approval link.` },
      );
    case "APPROVAL_REQUEST_EXPIRED":
      return new CLIError(
        "APPROVAL_REQUEST_EXPIRED",
        `The previous OpenKey approval link for profile "${profile}" expired before it was approved and has been cleared; the next run makes a new request.`,
        ExitCode.AUTH_REQUIRED,
        { hint: `Run ${rerun} to create a new approval link.` },
      );
    case "APPROVAL_RESULT_EXPIRED":
      return new CLIError(
        "APPROVAL_RESULT_EXPIRED",
        `The approved OpenKey result for profile "${profile}" expired before it was saved and has been cleared.`,
        ExitCode.AUTH_REQUIRED,
        { hint: `Run ${rerun} to request a fresh approval.` },
      );
    case "APPROVAL_REQUEST_NOT_FOUND":
      return new CLIError(
        "APPROVAL_REQUEST_NOT_FOUND",
        `The previous OpenKey approval request for profile "${profile}" is no longer on OpenKey (expired or cleaned up) and has been cleared.`,
        ExitCode.AUTH_REQUIRED,
        { hint: `Run ${rerun} to create a new approval link.` },
      );
    case "APPROVAL_RESULT_NOT_FOUND":
      return new CLIError(
        "APPROVAL_RESULT_NOT_FOUND",
        `The previous OpenKey approval result for profile "${profile}" is no longer on OpenKey (expired or cleaned up) and has been cleared.`,
        ExitCode.AUTH_REQUIRED,
        { hint: `Run ${rerun} to create a new approval link.` },
      );
  }
}
