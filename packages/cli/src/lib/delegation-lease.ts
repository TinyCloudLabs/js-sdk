/**
 * Output for `tc delegation lease | lease-status | leases | stop-renewal | enable-renewal`.
 *
 * A lease asks the NODE to extend a delegation this profile's key issued, with nobody present, up to the lease end.
 * The node enforces it; these commands only sign the request with the profile's session key and read the state
 * back. Nothing printed here is a signed token: CIDs, dates and the node's state only.
 */
import { DelegationRenewalError, type LeaseResult, type LeaseStatus, type LeaseSummary } from "@tinycloud/node-sdk/delegation-renewal";
import { CLIError } from "../output/errors.js";
import { ExitCode } from "../config/constants.js";
import { parseDuration } from "./duration.js";
import { exitCodeFor } from "./delegation-renew.js";

/** A lease failure as a CLI error with the SDK's code, exit code and next step; anything else is left alone. */
export function leaseCliError(error: unknown): CLIError | undefined {
  if (!(error instanceof DelegationRenewalError)) return undefined;
  return new CLIError(error.code.toUpperCase().replaceAll("-", "_"), error.message, exitCodeFor(error.code), { hint: error.nextStep });
}

/** `--until` for a lease: a duration, required, and at most 31 days (the SDK refuses longer). */
export function leaseUntil(value: string | undefined, now: number = Date.now()): Date {
  if (value === undefined) {
    throw new CLIError("USAGE_ERROR", "--until <duration> is required: how long the lease lasts (for example 7d; at most 31d).", ExitCode.USAGE_ERROR);
  }
  let ms: number;
  try {
    ms = parseDuration(value);
  } catch {
    throw new CLIError("USAGE_ERROR", `Invalid --until "${value}"; use a duration such as 7d or 12h.`, ExitCode.USAGE_ERROR);
  }
  return new Date(now + ms);
}

export function leaseOutput(result: LeaseResult) {
  return {
    cid: result.grantCid,
    leaseCid: result.leaseCid,
    leaseEnd: result.leaseEnd.toISOString(),
    note: "The node renews this delegation by itself until the lease ends. Stop it with: delegation stop-renewal <cid>.",
  };
}

export function leaseStatusOutput(status: LeaseStatus) {
  return {
    cid: status.grantCid,
    leaseCid: status.leaseCid,
    state: status.state,
    generation: status.generation,
    leaseEnd: status.leaseEnd.toISOString(),
    renewals: status.renewals,
    ...(status.nodeEffectiveEnd === undefined ? {} : { nodeEffectiveEnd: status.nodeEffectiveEnd.toISOString() }),
  };
}

export function leasesOutput(leases: readonly LeaseSummary[]) {
  return {
    leases: leases.map((lease) => ({ cid: lease.grantCid, leaseCid: lease.leaseCid, leaseEnd: lease.leaseEnd.toISOString() })),
    note: "Leases this profile signed and remembers. Ask the node for the live state with: delegation lease-status <cid>.",
  };
}
