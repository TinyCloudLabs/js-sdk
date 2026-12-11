import { describe, expect, test } from "bun:test";

import type { VaultResealResult } from "../vault/types";
import type { ISecretsService, SecretCatalogEntry } from "./ISecretsService";
import { DEFAULT_MIGRATE_CONCURRENCY, MAX_MIGRATE_CONCURRENCY, migrateSecrets } from "./migrate";

// TC-4255: reseals run several at a time. A vault whose reseals take a tick each and record how many are in flight.
function slowService(
  catalog: SecretCatalogEntry[],
  outcome: (key: string, dryRun: boolean) => VaultResealResult | "throw" = (_key, dryRun) =>
    dryRun ? { status: "pending" } : { status: "moved" },
) {
  const started: { key: string; dryRun: boolean }[] = [];
  const finished: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const vault = {
    resealToKey: async (key: string, _keyPath: string, options?: { dryRun?: boolean }) => {
      const dryRun = options?.dryRun === true;
      started.push({ key, dryRun });
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      // Later secrets finish first, so results arrive out of order.
      await new Promise((resolve) => setTimeout(resolve, 5 + Math.max(0, catalog.length - started.length)));
      inFlight -= 1;
      const result = outcome(key, dryRun);
      if (result === "throw") throw new Error("routing failure");
      finished.push(key);
      return result;
    },
  };
  const secrets = { vault, listAll: async () => ({ ok: true, data: catalog }) } as unknown as ISecretsService;
  return { secrets, started, finished, peak: () => maxInFlight };
}

const names = (n: number): SecretCatalogEntry[] => Array.from({ length: n }, (_, i) => ({ name: `S${i}` }));

describe("migrateSecrets concurrency (TC-4255)", () => {
  test("runs at most the default number of reseals at once, starts them in catalog order, and counts as before", async () => {
    const outcome = (key: string, dryRun: boolean): VaultResealResult => {
      if (key === "secrets/S3") return { status: "already" };
      if (key === "secrets/S7") return { status: "skipped", reason: "read_failed" };
      if (!dryRun && key === "secrets/S11") return { status: "skipped", reason: "conflict" };
      return dryRun ? { status: "pending" } : { status: "moved" };
    };
    const { secrets, started, peak } = slowService(names(20), outcome);
    let asked: readonly string[] = [];

    const result = await migrateSecrets(secrets, { authorizeKeys: async (keys) => { asked = keys; } });

    expect(result).toEqual({
      ok: true,
      data: { dryRun: false, total: 20, moved: 17, already: 1, staysOnNetwork: 0, skipped: { read_failed: 1, conflict: 1 } },
    });
    expect(peak()).toBe(DEFAULT_MIGRATE_CONCURRENCY);
    // Classification first, then only the pending ones move; each phase starts in catalog order.
    const classify = started.filter((call) => call.dryRun).map((call) => call.key);
    const move = started.filter((call) => !call.dryRun).map((call) => call.key);
    expect(classify).toEqual(names(20).map((entry) => `secrets/${entry.name}`));
    expect(move).toEqual(classify.filter((key) => key !== "secrets/S3" && key !== "secrets/S7"));
    expect(asked).toEqual(move.map((key) => key.toLowerCase()));
  });

  test("concurrency 1 is one at a time; values are clamped to 1..MAX", async () => {
    const one = slowService(names(5));
    await migrateSecrets(one.secrets, { concurrency: 1 });
    expect(one.peak()).toBe(1);

    const zero = slowService(names(5));
    await migrateSecrets(zero.secrets, { concurrency: 0 });
    expect(zero.peak()).toBe(1);

    const many = slowService(names(40));
    await migrateSecrets(many.secrets, { concurrency: 1000 });
    expect(many.peak()).toBe(MAX_MIGRATE_CONCURRENCY);
  });

  test("a dry run classifies in parallel and moves nothing", async () => {
    const { secrets, started, peak } = slowService(names(12));

    const result = await migrateSecrets(secrets, { dryRun: true, concurrency: 4 });

    expect(result).toEqual({
      ok: true,
      data: { dryRun: true, total: 12, moved: 12, already: 0, staysOnNetwork: 0, skipped: {} },
    });
    expect(started.every((call) => call.dryRun)).toBe(true);
    expect(peak()).toBe(4);
  });

  test("a throw starts no new reseal, lets the ones in flight finish, then rethrows", async () => {
    const { secrets, started, finished } = slowService(names(30), (key, dryRun) =>
      !dryRun && key === "secrets/S2" ? "throw" : dryRun ? { status: "pending" } : { status: "moved" });

    await expect(migrateSecrets(secrets, { concurrency: 4 })).rejects.toThrow("routing failure");

    // S0..S3 start together; S2 throws; reseals already running finish, and at most a few more start before the throw is seen.
    const moves = started.filter((call) => !call.dryRun).map((call) => call.key);
    expect(moves.length).toBeLessThan(30);
    expect(moves.length).toBeLessThanOrEqual(2 + 4);
    expect(finished.filter((key) => moves.includes(key)).length).toBe(moves.length - 1);
  });

  test("after a stop, a rerun asks for exactly the keys left and moves only those", async () => {
    // A vault that remembers what moved; the first run fails once on S9.
    const moved = new Set<string>();
    let failOnce = true;
    const vault = {
      resealToKey: async (key: string, _keyPath: string, options?: { dryRun?: boolean }): Promise<VaultResealResult> => {
        await new Promise((resolve) => setTimeout(resolve, 1));
        if (moved.has(key)) return { status: "already" };
        if (options?.dryRun === true) return { status: "pending" };
        if (key === "secrets/S9" && failOnce) {
          failOnce = false;
          throw new Error("routing failure");
        }
        moved.add(key);
        return { status: "moved" };
      },
    };
    const catalog = names(25);
    const secrets = { vault, listAll: async () => ({ ok: true, data: catalog }) } as unknown as ISecretsService;

    await expect(migrateSecrets(secrets, { authorizeKeys: async () => {} })).rejects.toThrow("routing failure");
    const firstRun = moved.size;
    expect(firstRun).toBeGreaterThan(0);
    expect(firstRun).toBeLessThan(25);

    const left = catalog.map((entry) => `secrets/${entry.name}`).filter((key) => !moved.has(key));
    let asked: readonly string[] = [];
    const rerun = await migrateSecrets(secrets, { authorizeKeys: async (keys) => { asked = keys; } });

    expect(asked).toEqual(left.map((key) => key.toLowerCase()));
    expect(asked.length).toBe(25 - firstRun);
    expect(rerun).toEqual({
      ok: true,
      data: { dryRun: false, total: 25, moved: 25 - firstRun, already: firstRun, staysOnNetwork: 0, skipped: {} },
    });
    expect(moved.size).toBe(25);
  });
});
