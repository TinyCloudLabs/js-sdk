import { spawn } from "node:child_process";
import { mkdir, open, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { serializeDelegation } from "@tinycloud/node-sdk";
import type {
  DelegationRenewalApi,
  DelegationRenewalFailure,
  RenewalResult,
  RenewalStateStore,
} from "@tinycloud/node-sdk/delegation-renewal";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { parseDuration } from "./duration.js";

/** What `delegation renew` was asked, before any of it is parsed. */
export interface RenewCommandInput {
  cid?: string;
  all?: boolean;
  watch?: boolean;
  within: string;
  every: string;
  expiry?: string;
  revokePrevious?: boolean;
  disableSubDelegation?: boolean;
  allowSubDelegation?: boolean;
  deliverTo?: string;
  exec?: string;
}

export interface RenewPlan {
  mode: "one" | "all" | "watch";
  cid?: string;
  withinMs: number;
  everyMs: number;
  expiryMs?: number;
  revokePrevious: boolean;
  disableSubDelegation?: boolean;
  deliverTo?: string;
  exec?: string;
}

function usage(message: string): CLIError {
  return new CLIError("USAGE_ERROR", message, ExitCode.USAGE_ERROR);
}

function duration(flag: string, value: string): number {
  try {
    return parseDuration(value);
  } catch {
    throw usage(`Invalid ${flag} "${value}". Use a duration like 30m, 12h, 3d or 2w.`);
  }
}

/** Checks the flags against each other and parses the durations. */
export function planRenewal(input: RenewCommandInput): RenewPlan {
  const modes = [input.cid !== undefined, input.all === true, input.watch === true].filter(Boolean).length;
  if (modes === 0) throw usage("Name a delegation to renew, or use --all (once) or --watch (keep going).");
  if (modes > 1) throw usage("Use one of <cid>, --all or --watch.");
  if (input.disableSubDelegation === true && input.allowSubDelegation === true) {
    throw usage("Use one of --disable-sub-delegation or --allow-sub-delegation.");
  }
  const withinMs = duration("--within", input.within);
  const everyMs = duration("--every", input.every);
  if (input.watch && withinMs < everyMs * 2) {
    throw usage("--within must be at least twice --every, or a grant can expire between checks.");
  }
  return {
    mode: input.cid !== undefined ? "one" : input.watch ? "watch" : "all",
    ...(input.cid === undefined ? {} : { cid: input.cid }),
    withinMs,
    everyMs,
    ...(input.expiry === undefined ? {} : { expiryMs: duration("--expiry", input.expiry) }),
    revokePrevious: input.revokePrevious === true,
    ...(input.disableSubDelegation === true ? { disableSubDelegation: true } : input.allowSubDelegation === true ? { disableSubDelegation: false } : {}),
    ...(input.deliverTo === undefined ? {} : { deliverTo: input.deliverTo }),
    ...(input.exec === undefined ? {} : { exec: input.exec }),
  };
}

// ── Output (never the signed payload) ───────────────────────────────────────────────────────

export function renewalSummary(result: RenewalResult) {
  return {
    supersedes: result.supersedes,
    cid: result.successorCid,
    outcome: result.outcome,
    expiry: result.expiresAt.toISOString(),
    cappedByParent: result.cappedByParent,
    previousRevoked: result.previousRevoked,
  };
}

export function failureSummary(failure: DelegationRenewalFailure) {
  return {
    ...(failure.cid === undefined ? {} : { cid: failure.cid }),
    code: failure.error.code,
    retryable: failure.error.retryable,
    message: failure.error.message,
    nextStep: failure.error.nextStep,
    ...(failure.retryAt === undefined ? {} : { retryAt: failure.retryAt.toISOString() }),
  };
}

/** The CLI exit code for a renewal failure code. */
export function exitCodeFor(code: DelegationRenewalFailure["error"]["code"]): number {
  switch (code) {
    case "signer-required":
    case "parent-expiring":
      return ExitCode.AUTH_REQUIRED;
    case "not-found":
      return ExitCode.NOT_FOUND;
    case "revoked":
    case "refused":
      return ExitCode.PERMISSION_DENIED;
    case "node-unreachable":
      return ExitCode.NETWORK_ERROR;
    default:
      return ExitCode.ERROR;
  }
}

// ── Delivery ────────────────────────────────────────────────────────────────────────────────

export type Deliver = (result: RenewalResult) => Promise<void>;

/**
 * Hands each new grant to its holder: written to a private file, and/or piped to a command on stdin. A
 * command that exits non-zero counts as "not delivered", so the schedule keeps the grant and tries again.
 */
export function makeDeliver(plan: Pick<RenewPlan, "deliverTo" | "exec">): Deliver | undefined {
  if (plan.deliverTo === undefined && plan.exec === undefined) return undefined;
  return async (result) => {
    if (result.grant === undefined) return;
    const payload = serializeDelegation(result.grant);
    if (plan.deliverTo !== undefined) await writePrivateFile(join(plan.deliverTo, `${result.successorCid}.json`), payload);
    if (plan.exec !== undefined) await runHook(plan.exec, payload, result);
  };
}

async function writePrivateFile(path: string, content: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true, mode: 0o700 });
  const scratch = `${path}.${process.pid}.tmp`;
  const handle = await open(scratch, "w", 0o600);
  try {
    await handle.writeFile(content, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(scratch, path);
  } catch (error) {
    await unlink(scratch).catch(() => undefined);
    throw error;
  }
}

function runHook(command: string, payload: string, result: RenewalResult): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, {
      shell: true,
      stdio: ["pipe", "ignore", "inherit"],
      env: { ...process.env, TC_RENEWED_CID: result.successorCid, TC_SUPERSEDES_CID: result.supersedes },
    });
    child.once("error", reject);
    child.once("close", (code) => (code === 0 ? resolve() : reject(new Error(`delivery command exited ${code}`))));
    child.stdin.on("error", () => undefined);
    child.stdin.end(payload);
  });
}

// ── Running ─────────────────────────────────────────────────────────────────────────────────

export interface RenewRunResult {
  output: unknown;
  /** Some grant could not be renewed: the output says which, and the exit code is not zero. */
  failed: boolean;
}

/** One renewal (`<cid>`) or one pass over everything due (`--all`). */
export async function runRenewOnce(
  api: DelegationRenewalApi,
  plan: RenewPlan,
  store: RenewalStateStore,
  deliver?: Deliver,
): Promise<RenewRunResult> {
  const options = {
    store,
    revokePrevious: plan.revokePrevious,
    ...(plan.expiryMs === undefined ? {} : { expiry: plan.expiryMs }),
    ...(plan.disableSubDelegation === undefined ? {} : { disableSubDelegation: plan.disableSubDelegation }),
  };
  if (plan.mode === "one") {
    const result = await api.renew(plan.cid!, options);
    await deliver?.(result);
    return { output: renewalSummary(result), failed: false };
  }
  const result = await api.renewAll({ ...options, within: plan.withinMs });
  const delivered = [...result.renewed, ...result.adopted];
  const deliveryFailures: Array<{ cid: string; message: string }> = [];
  for (const item of delivered) {
    try {
      await deliver?.(item);
    } catch {
      deliveryFailures.push({ cid: item.successorCid, message: "The new grant was made but delivery failed." });
    }
  }
  return {
    output: {
      renewed: result.renewed.map(renewalSummary),
      adopted: result.adopted.map(renewalSummary),
      failed: result.failed.map(failureSummary),
      ...(deliveryFailures.length > 0 ? { deliveryFailed: deliveryFailures } : {}),
      skipped: result.skipped,
    },
    failed: result.failed.length > 0 || deliveryFailures.length > 0,
  };
}

/** Keeps renewing until `signal` aborts; one JSON line per event on `write`. */
export async function runRenewWatch(
  api: DelegationRenewalApi,
  plan: RenewPlan,
  store: RenewalStateStore,
  write: (line: unknown) => void,
  signal: AbortSignal,
  deliver?: Deliver,
): Promise<void> {
  const schedule = await api.scheduleRenewal({
    before: plan.withinMs,
    every: plan.everyMs,
    store,
    revokePrevious: plan.revokePrevious,
    ...(plan.expiryMs === undefined ? {} : { expiry: plan.expiryMs }),
    ...(plan.disableSubDelegation === undefined ? {} : { disableSubDelegation: plan.disableSubDelegation }),
    onRenewed: async (result) => {
      await deliver?.(result);
      write({ event: "renewed", ...renewalSummary(result) });
    },
    onFailure: (failure) => write({ event: "failed", ...failureSummary(failure) }),
    onAtRisk: ({ cid, expiresAt, lastError }) => write({
      event: "at-risk",
      cid,
      expiry: expiresAt.toISOString(),
      ...(lastError ? { code: lastError.code, nextStep: lastError.nextStep } : {}),
    }),
  });
  write({ event: "watching", within: plan.withinMs, every: plan.everyMs });
  if (!signal.aborted) {
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  }
  await schedule.stop();
  write({ event: "stopped" });
}
