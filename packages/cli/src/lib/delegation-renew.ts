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
  /** Mark the delegation renewable (no renewal now). */
  keep?: boolean;
  /** Take the renewable mark back. */
  stop?: boolean;
  /** Renew the marked delegations ending soon, once. */
  all?: boolean;
  /** Keep renewing the marked delegations until interrupted or the horizon. */
  watch?: boolean;
  within: string;
  every: string;
  /** With --keep or --watch: how long the mark or the watch lasts. */
  until?: string;
  /** With --keep or --watch: how many renewals. */
  maxRenewals?: string;
  expiry?: string;
  revokePrevious?: boolean;
  disableSubDelegation?: boolean;
  allowSubDelegation?: boolean;
  deliverTo?: string;
  exec?: string;
}

export interface RenewPlan {
  mode: "one" | "keep" | "stop" | "all" | "watch";
  cid?: string;
  withinMs: number;
  everyMs: number;
  untilMs?: number;
  maxRenewals?: number;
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
  if (modes === 0) throw usage("Name a delegation to renew, or use --all (marked ones, once) or --watch (keep going).");
  if (modes > 1) throw usage("Use one of <cid>, --all or --watch.");
  if (input.keep === true && input.stop === true) throw usage("Use one of --keep or --stop.");
  if ((input.keep === true || input.stop === true) && input.cid === undefined) throw usage("--keep and --stop name one delegation: <cid>.");
  if (input.disableSubDelegation === true && input.allowSubDelegation === true) {
    throw usage("Use one of --disable-sub-delegation or --allow-sub-delegation.");
  }
  if ((input.until !== undefined || input.maxRenewals !== undefined) && input.keep !== true && input.watch !== true) {
    throw usage("--until and --max-renewals go with --keep or --watch.");
  }
  let maxRenewals: number | undefined;
  if (input.maxRenewals !== undefined) {
    maxRenewals = Number(input.maxRenewals);
    if (!Number.isInteger(maxRenewals) || maxRenewals < 1) throw usage(`Invalid --max-renewals "${input.maxRenewals}". Use a whole number of at least 1.`);
  }
  const withinMs = duration("--within", input.within);
  const everyMs = duration("--every", input.every);
  if (input.watch && withinMs < everyMs * 2) {
    throw usage("--within must be at least twice --every, or a grant can expire between checks.");
  }
  return {
    mode: input.keep === true ? "keep" : input.stop === true ? "stop" : input.cid !== undefined ? "one" : input.watch ? "watch" : "all",
    ...(input.cid === undefined ? {} : { cid: input.cid }),
    withinMs,
    everyMs,
    ...(input.until === undefined ? {} : { untilMs: duration("--until", input.until) }),
    ...(maxRenewals === undefined ? {} : { maxRenewals }),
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
    ...(result.subDelegation === undefined ? {} : {
      // Whether the new delegation can be passed on, where that came from, and (first renewal only) how to change it.
      subDelegation: {
        allowed: result.subDelegation.allowed,
        source: result.subDelegation.source,
        ...(result.subDelegation.note === undefined ? {} : { note: result.subDelegation.note.replace("allowSubDelegation: true", "--allow-sub-delegation") }),
      },
    }),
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
    case "sensitive-needs-approval":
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
 * command that exits non-zero counts as "not delivered": the renewal reports a failure, nothing is revoked,
 * and the next run withdraws the undelivered grant and signs a new one.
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

/** One renewal (`<cid>`), marking (`--keep`), unmarking (`--stop`), or one pass over the marked grants (`--all`). */
export async function runRenewOnce(
  api: DelegationRenewalApi,
  plan: RenewPlan,
  store: RenewalStateStore,
  deliver?: Deliver,
): Promise<RenewRunResult> {
  if (plan.mode === "keep") {
    const mark = await api.markRenewable(plan.cid!, {
      store,
      ...(plan.untilMs === undefined ? {} : { until: plan.untilMs }),
      ...(plan.maxRenewals === undefined ? {} : { maxRenewals: plan.maxRenewals }),
    });
    return {
      output: {
        cid: mark.cid,
        renewableUntil: mark.until.toISOString(),
        ...(mark.remaining === undefined ? {} : { renewalsLeft: mark.remaining }),
      },
      failed: false,
    };
  }
  if (plan.mode === "stop") {
    await api.stopRenewing(plan.cid!, { store });
    return { output: { cid: plan.cid, renewable: false }, failed: false };
  }
  const options = {
    store,
    revokePrevious: plan.revokePrevious,
    ...(deliver === undefined ? {} : { onRenewed: deliver }),
    ...(plan.expiryMs === undefined ? {} : { expiry: plan.expiryMs }),
    ...(plan.disableSubDelegation === undefined ? {} : { disableSubDelegation: plan.disableSubDelegation }),
  };
  if (plan.mode === "one") {
    return { output: renewalSummary(await api.renew(plan.cid!, options)), failed: false };
  }
  const result = await api.renewAll({ ...options, within: plan.withinMs });
  return {
    output: {
      renewed: result.renewed.map(renewalSummary),
      adopted: result.adopted.map(renewalSummary),
      failed: result.failed.map(failureSummary),
      skipped: result.skipped,
    },
    failed: result.failed.length > 0,
  };
}

/** Keeps renewing until `signal` aborts or the schedule ends itself; one JSON line per event on `write`. */
export async function runRenewWatch(
  api: DelegationRenewalApi,
  plan: RenewPlan,
  store: RenewalStateStore,
  write: (line: unknown) => void,
  signal: AbortSignal,
  deliver?: Deliver,
): Promise<void> {
  let ended!: () => void;
  const endedPromise = new Promise<void>((resolve) => { ended = resolve; });
  const schedule = await api.scheduleRenewal({
    before: plan.withinMs,
    every: plan.everyMs,
    store,
    revokePrevious: plan.revokePrevious,
    ...(plan.untilMs === undefined ? {} : { until: plan.untilMs }),
    ...(plan.maxRenewals === undefined ? {} : { maxRenewals: plan.maxRenewals }),
    ...(plan.expiryMs === undefined ? {} : { expiry: plan.expiryMs }),
    ...(plan.disableSubDelegation === undefined ? {} : { disableSubDelegation: plan.disableSubDelegation }),
    onRenewed: async (result) => {
      await deliver?.(result);
      write({ event: "renewed", ...renewalSummary(result) });
    },
    onFailure: (failure) => write({ event: "failed", ...failureSummary(failure) }),
    onAtRisk: ({ cid, expiresAt, code }) => write({
      event: "at-risk",
      cid,
      expiry: expiresAt.toISOString(),
      ...(code === undefined ? {} : { code }),
    }),
    onEnded: (reason) => { write({ event: "ended", reason }); ended(); },
  });
  write({ event: "watching", within: plan.withinMs, every: plan.everyMs });
  if (!signal.aborted) {
    await Promise.race([
      new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true })),
      endedPromise,
    ]);
  }
  await schedule.stop();
  write({ event: "stopped" });
}
