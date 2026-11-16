import { describe, expect, test } from "bun:test";
import { DelegationRenewalError } from "@tinycloud/node-sdk/delegation-renewal";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { leaseCliError, leaseOutput, leaseStatusOutput, leasesOutput, leaseUntil } from "./delegation-lease.js";

const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const END = new Date(NOW + 7 * 86_400_000);

describe("leaseUntil", () => {
  test("is required and reads a duration from now", () => {
    expect(() => leaseUntil(undefined, NOW)).toThrow(CLIError);
    expect(leaseUntil("7d", NOW)).toEqual(END);
    expect(leaseUntil("12h", NOW)).toEqual(new Date(NOW + 12 * 3_600_000));
  });

  test("a value that is not a duration is a usage error, not a crash", () => {
    const error = (() => { try { leaseUntil("soon", NOW); } catch (caught) { return caught as CLIError; } return undefined; })();
    expect(error).toBeInstanceOf(CLIError);
    expect(error?.exitCode).toBe(ExitCode.USAGE_ERROR);
  });
});

describe("output", () => {
  test("a lease prints CIDs and dates and says how to stop it", () => {
    const out = leaseOutput({ grantCid: "bafy-grant", leaseCid: "bafy-lease", leaseEnd: END });
    expect(out).toMatchObject({ cid: "bafy-grant", leaseCid: "bafy-lease", leaseEnd: END.toISOString() });
    expect(out.note).toContain("stop-renewal");
  });

  test("a status prints the node's state and generation, and leaves the effective end out when the node gave none", () => {
    const base = { grantCid: "g", leaseCid: "l", state: "stopped" as const, generation: 2, leaseEnd: END, renewals: 3 };
    expect(leaseStatusOutput(base)).toEqual({ cid: "g", leaseCid: "l", state: "stopped", generation: 2, leaseEnd: END.toISOString(), renewals: 3 });
    const withEnd = leaseStatusOutput({ ...base, nodeEffectiveEnd: new Date(NOW) });
    expect(withEnd.nodeEffectiveEnd).toBe(new Date(NOW).toISOString());
  });

  test("the list names what is remembered and points at the live state", () => {
    const out = leasesOutput([{ grantCid: "g", leaseCid: "l", leaseEnd: END }]);
    expect(out.leases).toEqual([{ cid: "g", leaseCid: "l", leaseEnd: END.toISOString() }]);
    expect(out.note).toContain("lease-status");
  });
});

describe("leaseCliError", () => {
  test("keeps the SDK's code, a matching exit code and the next step", () => {
    const sensitive = leaseCliError(new DelegationRenewalError("sensitive-needs-approval", "owner has not approved", { cid: "c" }));
    expect(sensitive?.code).toBe("SENSITIVE_NEEDS_APPROVAL");
    expect(sensitive?.exitCode).toBe(ExitCode.PERMISSION_DENIED);
    expect((sensitive?.metadata as { hint?: string } | undefined)?.hint).toContain("owner");
    expect(leaseCliError(new DelegationRenewalError("not-found", "no lease", { cid: "c" }))?.exitCode).toBe(ExitCode.NOT_FOUND);
    expect(leaseCliError(new DelegationRenewalError("node-unreachable", "down", { cid: "c" }))?.exitCode).toBe(ExitCode.NETWORK_ERROR);
  });

  test("an error that is not a renewal error is not rewritten", () => {
    expect(leaseCliError(new Error("boom"))).toBeUndefined();
  });
});
