import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DelegationRenewalError,
  MemoryRenewalStateStore,
  type DelegationRenewalApi,
  type RenewalResult,
  type RenewalSchedule,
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

const BASE = { within: "3d", every: "5m" } as const;
const PLAN = planRenewal({ all: true, ...BASE });

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "tc-renew-cli-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const idleSchedule: RenewalSchedule = {
  stop: async () => undefined,
  status: () => ({ running: true, lastCheckAt: undefined, renewals: 0, grants: [] }),
  runOnce: async () => ({ checked: 0, unmarked: 0, sensitive: 0, renewed: [], adopted: [], failed: [] }),
};

function fakeApi(over: Partial<DelegationRenewalApi> = {}): DelegationRenewalApi {
  return {
    renew: async () => result(),
    renewAll: async () => ({ renewed: [], adopted: [], failed: [], skipped: [] }),
    scheduleRenewal: async () => idleSchedule,
    markRenewable: async (target) => ({ cid: typeof target === "string" ? target : target.cid, until: new Date("2026-12-16T00:00:00.000Z") }),
    stopRenewing: async () => undefined,
    ...over,
  };
}

describe("planRenewal", () => {
  test("needs exactly one of <cid>, --all, --watch", () => {
    expect(() => planRenewal({ ...BASE })).toThrow(CLIError);
    expect(() => planRenewal({ cid: "x", all: true, ...BASE })).toThrow("one of");
    expect(() => planRenewal({ all: true, watch: true, ...BASE })).toThrow("one of");
    expect(planRenewal({ cid: "x", ...BASE }).mode).toBe("one");
    expect(planRenewal({ all: true, ...BASE }).mode).toBe("all");
    expect(planRenewal({ watch: true, ...BASE }).mode).toBe("watch");
  });

  test("--keep and --stop name one delegation and exclude each other", () => {
    expect(planRenewal({ cid: "x", keep: true, ...BASE }).mode).toBe("keep");
    expect(planRenewal({ cid: "x", stop: true, ...BASE }).mode).toBe("stop");
    expect(() => planRenewal({ cid: "x", keep: true, stop: true, ...BASE })).toThrow("one of --keep");
    expect(() => planRenewal({ all: true, keep: true, ...BASE })).toThrow("name one delegation");
  });

  test("--until and --max-renewals belong to --keep and --watch, with sane values", () => {
    const keep = planRenewal({ cid: "x", keep: true, until: "7d", maxRenewals: "3", ...BASE });
    expect(keep.untilMs).toBe(7 * 86_400_000);
    expect(keep.maxRenewals).toBe(3);
    expect(planRenewal({ watch: true, until: "2w", ...BASE }).untilMs).toBe(14 * 86_400_000);
    expect(() => planRenewal({ cid: "x", until: "7d", ...BASE })).toThrow("--keep or --watch");
    expect(() => planRenewal({ all: true, maxRenewals: "2", ...BASE })).toThrow("--keep or --watch");
    expect(() => planRenewal({ cid: "x", keep: true, maxRenewals: "0", ...BASE })).toThrow("--max-renewals");
    expect(() => planRenewal({ cid: "x", keep: true, maxRenewals: "1.5", ...BASE })).toThrow("--max-renewals");
    expect(() => planRenewal({ cid: "x", keep: true, until: "soon", ...BASE })).toThrow("--until");
  });

  test("the terminal choice is explicit: --disable-sub-delegation, --allow-sub-delegation, or unset; never both", () => {
    expect(planRenewal({ all: true, ...BASE }).disableSubDelegation).toBeUndefined();
    expect(planRenewal({ all: true, disableSubDelegation: true, ...BASE }).disableSubDelegation).toBe(true);
    expect(planRenewal({ all: true, allowSubDelegation: true, ...BASE }).disableSubDelegation).toBe(false);
    expect(() => planRenewal({ all: true, disableSubDelegation: true, allowSubDelegation: true, ...BASE })).toThrow("one of --disable");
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
  test("the first renewal of an unreadable grant says it is terminal and how to allow re-delegation, in CLI terms", () => {
    const summary = renewalSummary(result({
      subDelegation: {
        allowed: false,
        source: "assumed-terminal",
        note: "How this grant was issued could not be read, so the renewed grant is terminal: its holder cannot pass it on. Pass allowSubDelegation: true to allow that.",
      },
    }));
    expect(summary.subDelegation).toEqual({
      allowed: false,
      source: "assumed-terminal",
      note: "How this grant was issued could not be read, so the renewed grant is terminal: its holder cannot pass it on. Pass --allow-sub-delegation to allow that.",
    });
    expect(renewalSummary(result({ subDelegation: { allowed: true, source: "signed-bytes" } })).subDelegation).toEqual({ allowed: true, source: "signed-bytes" });
  });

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
    expect(exitCodeFor("sensitive-needs-approval")).toBe(ExitCode.PERMISSION_DENIED);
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
  test("renews one delegation with the store, choice and delivery it was given", async () => {
    let seen: { target: unknown; options: Record<string, unknown> } | undefined;
    const store = new MemoryRenewalStateStore();
    const deliver = async () => undefined;
    const plan = planRenewal({ cid: "bafy-old", expiry: "7d", revokePrevious: true, disableSubDelegation: true, ...BASE });
    const api = fakeApi({ renew: async (target, options) => { seen = { target, options: options as Record<string, unknown> }; return result(); } });

    const run = await runRenewOnce(api, plan, store, deliver);

    expect(run.failed).toBe(false);
    expect(seen).toEqual({ target: "bafy-old", options: { store, revokePrevious: true, onRenewed: deliver, expiry: 7 * 86_400_000, disableSubDelegation: true } });
    expect(run.output).toEqual(renewalSummary(result()));
  });

  test("--keep marks the delegation with its horizon and count, and renews nothing", async () => {
    let seen: unknown;
    const store = new MemoryRenewalStateStore();
    const api = fakeApi({
      markRenewable: async (target, options) => {
        seen = { target, options };
        return { cid: "bafy-old", until: new Date("2026-12-16T00:00:00.000Z"), remaining: 3 };
      },
      renew: async () => { throw new Error("must not renew"); },
    });

    const run = await runRenewOnce(api, planRenewal({ cid: "bafy-old", keep: true, until: "30d", maxRenewals: "3", ...BASE }), store);

    expect(seen).toEqual({ target: "bafy-old", options: { store, until: 30 * 86_400_000, maxRenewals: 3 } });
    expect(run.output).toEqual({ cid: "bafy-old", renewableUntil: "2026-12-16T00:00:00.000Z", renewalsLeft: 3 });
  });

  test("--stop takes the mark back", async () => {
    let seen: unknown;
    const api = fakeApi({ stopRenewing: async (target, options) => { seen = { target, options }; } });
    const store = new MemoryRenewalStateStore();
    const run = await runRenewOnce(api, planRenewal({ cid: "bafy-old", stop: true, ...BASE }), store);
    expect(seen).toEqual({ target: "bafy-old", options: { store } });
    expect(run.output).toEqual({ cid: "bafy-old", renewable: false });
  });

  test("--all reports what renewed, what failed (a failed delivery among them) and what it skipped, and a failure makes the run fail", async () => {
    const api = fakeApi({
      renewAll: async () => ({
        renewed: [result()],
        adopted: [],
        failed: [{ cid: "bafy-bad", error: new DelegationRenewalError("unexpected", "delivery failed", { cid: "bafy-bad" }) }],
        skipped: [{ cid: "bafy-later", reason: "not-marked" }],
      }),
    });

    const run = await runRenewOnce(api, PLAN, new MemoryRenewalStateStore());

    expect(run.failed).toBe(true);
    const output = run.output as { renewed: unknown[]; failed: Array<{ code: string }>; skipped: unknown[] };
    expect(output.renewed).toHaveLength(1);
    expect(output.failed[0]!.code).toBe("unexpected");
    expect(output.skipped).toEqual([{ cid: "bafy-later", reason: "not-marked" }]);
  });

  test("--all passes the window and delivery to the SDK, which only touches marked delegations", async () => {
    let seen: Record<string, unknown> | undefined;
    const store = new MemoryRenewalStateStore();
    const deliver = async () => undefined;
    const api = fakeApi({ renewAll: async (options) => { seen = options as Record<string, unknown>; return { renewed: [], adopted: [], failed: [], skipped: [] }; } });
    await runRenewOnce(api, planRenewal({ all: true, within: "2d", every: "5m" }), store, deliver);
    expect(seen).toEqual({ store, revokePrevious: false, onRenewed: deliver, within: 2 * 86_400_000 });
  });
});

describe("runRenewWatch", () => {
  function scheduling() {
    const state: { options?: ScheduleOptions; stopped: boolean } = { stopped: false };
    const api = fakeApi({
      scheduleRenewal: async (options) => {
        state.options = options;
        return { ...idleSchedule, stop: async () => { state.stopped = true; } };
      },
    });
    return { api, state };
  }

  test("passes the horizon, count and choice, delivers, reports each event as a line, and stops cleanly when told to", async () => {
    const { api, state } = scheduling();
    const lines: unknown[] = [];
    const delivered: string[] = [];
    const controller = new AbortController();
    const watching = runRenewWatch(
      api,
      planRenewal({ watch: true, ...BASE, expiry: "30d", until: "14d", maxRenewals: "5", allowSubDelegation: true }),
      new MemoryRenewalStateStore(),
      (line) => lines.push(line),
      controller.signal,
      async (renewed) => { delivered.push(renewed.successorCid); },
    );
    await Promise.resolve();
    await Promise.resolve();
    const options = state.options!;

    expect(options.before).toBe(3 * 86_400_000);
    expect(options.every).toBe(300_000);
    expect(options.expiry).toBe(30 * 86_400_000);
    expect(options.until).toBe(14 * 86_400_000);
    expect(options.maxRenewals).toBe(5);
    expect(options.disableSubDelegation).toBe(false);
    await options.onRenewed!(result());
    options.onFailure!({ cid: "bafy-old", error: new DelegationRenewalError("node-unreachable", "x") });
    options.onAtRisk!({ cid: "bafy-old", expiresAt: new Date("2026-11-17T00:00:00.000Z"), code: "node-unreachable" });
    controller.abort();
    await watching;

    expect(delivered).toEqual(["bafy-new"]);
    expect(state.stopped).toBe(true);
    expect(lines.map((line) => (line as { event: string }).event)).toEqual(["watching", "renewed", "failed", "at-risk", "stopped"]);
    expect(lines[3]).toEqual({ event: "at-risk", cid: "bafy-old", expiry: "2026-11-17T00:00:00.000Z", code: "node-unreachable" });
  });

  test("ends by itself when the schedule reaches its horizon", async () => {
    const { api, state } = scheduling();
    const lines: unknown[] = [];
    const watching = runRenewWatch(api, planRenewal({ watch: true, ...BASE }), new MemoryRenewalStateStore(), (line) => lines.push(line), new AbortController().signal);
    await Promise.resolve();
    await Promise.resolve();

    await state.options!.onEnded!("until");
    await watching;

    expect(state.stopped).toBe(true);
    expect(lines.map((line) => (line as { event: string }).event)).toEqual(["watching", "ended", "stopped"]);
    expect(lines[1]).toEqual({ event: "ended", reason: "until" });
  });

  test("a delivery that rejects is not reported as renewed, so the SDK keeps the grant and retries", async () => {
    const { api, state } = scheduling();
    const lines: unknown[] = [];
    const controller = new AbortController();
    const watching = runRenewWatch(api, planRenewal({ watch: true, ...BASE }), new MemoryRenewalStateStore(), (line) => lines.push(line), controller.signal, async () => { throw new Error("down"); });
    await Promise.resolve();
    await Promise.resolve();

    await expect(state.options!.onRenewed!(result())).rejects.toThrow("down");
    controller.abort();
    await watching;

    expect(lines.map((line) => (line as { event: string }).event)).toEqual(["watching", "stopped"]);
  });
});
