import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DelegationRenewalError,
  MemoryRenewalStateStore,
  type DelegationRenewalApi,
  type RenewalResult,
  type ScheduleOptions,
} from "@tinycloud/node-sdk/delegation-renewal";
import type { PortableDelegation } from "@tinycloud/node-sdk";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import {
  exitCodeFor,
  failureSummary,
  makeDeliver,
  planRenewal,
  renewalSummary,
  runRenewOnce,
  runRenewWatch,
} from "./delegation-renew.js";

const grant = { cid: "bafy-new", expiry: new Date("2026-12-16T12:00:00.000Z"), delegationHeader: { Authorization: "secret-header" } } as unknown as PortableDelegation;

function result(over: Partial<RenewalResult> = {}): RenewalResult {
  return {
    outcome: "renewed",
    supersedes: "bafy-old",
    successorCid: "bafy-new",
    expiresAt: new Date("2026-12-16T12:00:00.000Z"),
    grant,
    cappedByParent: false,
    previousRevoked: false,
    ...over,
  };
}

const PLAN = planRenewal({ all: true, within: "3d", every: "5m" });

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "tc-renew-cli-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

function fakeApi(over: Partial<DelegationRenewalApi> = {}): DelegationRenewalApi {
  return {
    renew: async () => result(),
    renewAll: async () => ({ renewed: [], adopted: [], failed: [], skipped: [] }),
    scheduleRenewal: async () => ({ stop: async () => undefined, status: () => ({ running: true, lastCheckAt: undefined, grants: [] }), runOnce: async () => ({ checked: 0, renewed: [], adopted: [], failed: [] }) }),
    ...over,
  };
}

describe("planRenewal", () => {
  test("needs exactly one of <cid>, --all, --watch", () => {
    expect(() => planRenewal({ within: "3d", every: "5m" })).toThrow(CLIError);
    expect(() => planRenewal({ cid: "x", all: true, within: "3d", every: "5m" })).toThrow("one of");
    expect(() => planRenewal({ all: true, watch: true, within: "3d", every: "5m" })).toThrow("one of");
    expect(planRenewal({ cid: "x", within: "3d", every: "5m" }).mode).toBe("one");
    expect(planRenewal({ all: true, within: "3d", every: "5m" }).mode).toBe("all");
    expect(planRenewal({ watch: true, within: "3d", every: "5m" }).mode).toBe("watch");
  });

  test("the terminal choice is explicit: --disable-sub-delegation, --allow-sub-delegation, or unset; never both", () => {
    expect(planRenewal({ all: true, within: "3d", every: "5m" }).disableSubDelegation).toBeUndefined();
    expect(planRenewal({ all: true, within: "3d", every: "5m", disableSubDelegation: true }).disableSubDelegation).toBe(true);
    expect(planRenewal({ all: true, within: "3d", every: "5m", allowSubDelegation: true }).disableSubDelegation).toBe(false);
    expect(() => planRenewal({ all: true, within: "3d", every: "5m", disableSubDelegation: true, allowSubDelegation: true })).toThrow("one of --disable");
  });

  test("parses durations and refuses a window a watch could miss or a bad value", () => {
    const plan = planRenewal({ watch: true, within: "2d", every: "10m", expiry: "30d", revokePrevious: true });
    expect(plan.withinMs).toBe(2 * 86_400_000);
    expect(plan.everyMs).toBe(600_000);
    expect(plan.expiryMs).toBe(30 * 86_400_000);
    expect(plan.revokePrevious).toBe(true);
    expect(() => planRenewal({ watch: true, within: "5m", every: "5m" })).toThrow("twice");
    expect(() => planRenewal({ all: true, within: "soon", every: "5m" })).toThrow("--within");
  });
});

describe("output", () => {
  test("a summary never carries the signed grant", () => {
    const text = JSON.stringify(renewalSummary(result()));
    expect(text).not.toContain("secret-header");
    expect(JSON.parse(text)).toEqual({
      supersedes: "bafy-old",
      cid: "bafy-new",
      outcome: "renewed",
      expiry: "2026-12-16T12:00:00.000Z",
      cappedByParent: false,
      previousRevoked: false,
    });
  });

  test("a failure names its code, whether to retry, and the next step", () => {
    const error = new DelegationRenewalError("node-unreachable", "The node answered HTTP 503.", { cid: "bafy-old" });
    const summary = failureSummary({ cid: "bafy-old", error, retryAt: new Date("2026-11-16T12:00:30.000Z") });
    expect(summary).toMatchObject({ cid: "bafy-old", code: "node-unreachable", retryable: true, retryAt: "2026-11-16T12:00:30.000Z" });
    expect(summary.nextStep).toContain("retried");
  });

  test("each code has its own exit code", () => {
    expect(exitCodeFor("signer-required")).toBe(ExitCode.AUTH_REQUIRED);
    expect(exitCodeFor("not-found")).toBe(ExitCode.NOT_FOUND);
    expect(exitCodeFor("refused")).toBe(ExitCode.PERMISSION_DENIED);
    expect(exitCodeFor("revoked")).toBe(ExitCode.PERMISSION_DENIED);
    expect(exitCodeFor("node-unreachable")).toBe(ExitCode.NETWORK_ERROR);
    expect(exitCodeFor("unexpected")).toBe(ExitCode.ERROR);
  });
});

describe("delivery", () => {
  test("writes the grant to a private file named by its id, and skips a grant the SDK holds no copy of", async () => {
    const deliver = makeDeliver({ deliverTo: join(dir, "out") })!;
    await deliver(result());
    await deliver(result({ outcome: "adopted-existing", successorCid: "bafy-other", grant: undefined }));

    const files = await readdir(join(dir, "out"));
    expect(files).toEqual(["bafy-new.json"]);
    expect((await stat(join(dir, "out", "bafy-new.json"))).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(join(dir, "out", "bafy-new.json"), "utf8")).cid).toBe("bafy-new");
  });

  test("pipes the grant to a command, which counts as delivered only if it exits zero", async () => {
    const out = join(dir, "got.json");
    const ok = makeDeliver({ exec: `cat > '${out}' && test "$TC_RENEWED_CID" = bafy-new && test "$TC_SUPERSEDES_CID" = bafy-old` })!;
    await ok(result());
    expect(JSON.parse(await readFile(out, "utf8")).cid).toBe("bafy-new");

    const bad = makeDeliver({ exec: "cat > /dev/null; exit 3" })!;
    await expect(bad(result())).rejects.toThrow("exited 3");
  });

  test("no delivery option means no delivery", () => {
    expect(makeDeliver({})).toBeUndefined();
  });
});

describe("runRenewOnce", () => {
  test("renews one delegation with the store and options it was given", async () => {
    let seen: unknown;
    const store = new MemoryRenewalStateStore();
    const plan = planRenewal({ cid: "bafy-old", within: "3d", every: "5m", expiry: "7d", revokePrevious: true, disableSubDelegation: true });
    const api = fakeApi({ renew: async (target, options) => { seen = { target, options }; return result(); } });

    const run = await runRenewOnce(api, plan, store);

    expect(run.failed).toBe(false);
    expect(seen).toEqual({ target: "bafy-old", options: { store, revokePrevious: true, expiry: 7 * 86_400_000, disableSubDelegation: true } });
    expect(run.output).toEqual(renewalSummary(result()));
  });

  test("--all reports what renewed, what failed and what it skipped, and a failure makes the run fail", async () => {
    const api = fakeApi({
      renewAll: async () => ({
        renewed: [result()],
        adopted: [],
        failed: [{ cid: "bafy-bad", error: new DelegationRenewalError("refused", "no", { cid: "bafy-bad" }) }],
        skipped: [{ cid: "bafy-later", reason: "not-due" }],
      }),
    });

    const run = await runRenewOnce(api, PLAN, new MemoryRenewalStateStore());

    expect(run.failed).toBe(true);
    const output = run.output as { renewed: unknown[]; failed: Array<{ code: string }>; skipped: unknown[] };
    expect(output.renewed).toHaveLength(1);
    expect(output.failed[0]!.code).toBe("refused");
    expect(output.skipped).toEqual([{ cid: "bafy-later", reason: "not-due" }]);
  });

  test("a delivery that fails is reported and fails the run, without losing the renewed grant", async () => {
    const api = fakeApi({ renewAll: async () => ({ renewed: [result()], adopted: [], failed: [], skipped: [] }) });
    const run = await runRenewOnce(api, PLAN, new MemoryRenewalStateStore(), async () => { throw new Error("backend down"); });
    expect(run.failed).toBe(true);
    const output = run.output as { renewed: unknown[]; deliveryFailed: Array<{ cid: string; message: string }> };
    expect(output.renewed).toHaveLength(1);
    expect(output.deliveryFailed).toEqual([{ cid: "bafy-new", message: "The new grant was made but delivery failed." }]);
  });
});

describe("runRenewWatch", () => {
  test("delivers, reports each event as a line, and stops cleanly when told to", async () => {
    let captured: ScheduleOptions | undefined;
    let stopped = false;
    const api = fakeApi({
      scheduleRenewal: async (options) => {
        captured = options;
        return { stop: async () => { stopped = true; }, status: () => ({ running: true, lastCheckAt: undefined, grants: [] }), runOnce: async () => ({ checked: 0, renewed: [], adopted: [], failed: [] }) };
      },
    });
    const lines: unknown[] = [];
    const delivered: string[] = [];
    const controller = new AbortController();
    const watching = runRenewWatch(
      api,
      planRenewal({ watch: true, within: "3d", every: "5m", expiry: "30d", allowSubDelegation: true }),
      new MemoryRenewalStateStore(),
      (line) => lines.push(line),
      controller.signal,
      async (renewed) => { delivered.push(renewed.successorCid); },
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(captured?.before).toBe(3 * 86_400_000);
    expect(captured?.every).toBe(300_000);
    expect(captured?.expiry).toBe(30 * 86_400_000);
    expect(captured?.disableSubDelegation).toBe(false);
    await captured!.onRenewed!(result());
    captured!.onFailure!({ cid: "bafy-old", error: new DelegationRenewalError("node-unreachable", "x") });
    captured!.onAtRisk!({ cid: "bafy-old", expiresAt: new Date("2026-11-17T00:00:00.000Z"), lastError: new DelegationRenewalError("node-unreachable", "x") });
    controller.abort();
    await watching;

    expect(delivered).toEqual(["bafy-new"]);
    expect(stopped).toBe(true);
    expect(lines.map((line) => (line as { event: string }).event)).toEqual(["watching", "renewed", "failed", "at-risk", "stopped"]);
  });

  test("a delivery that rejects is not reported as renewed, so the schedule retries it", async () => {
    let captured: ScheduleOptions | undefined;
    const api = fakeApi({ scheduleRenewal: async (options) => { captured = options; return { stop: async () => undefined, status: () => ({ running: true, lastCheckAt: undefined, grants: [] }), runOnce: async () => ({ checked: 0, renewed: [], adopted: [], failed: [] }) }; } });
    const lines: unknown[] = [];
    const controller = new AbortController();
    const watching = runRenewWatch(api, planRenewal({ watch: true, within: "3d", every: "5m" }), new MemoryRenewalStateStore(), (line) => lines.push(line), controller.signal, async () => { throw new Error("down"); });
    await Promise.resolve();
    await Promise.resolve();

    await expect(captured!.onRenewed!(result())).rejects.toThrow("down");
    controller.abort();
    await watching;

    expect(lines.map((line) => (line as { event: string }).event)).toEqual(["watching", "stopped"]);
  });
});
