import { expect, test } from "bun:test";
import ledger from "./replica-size-ledger.json";
import { approvedTc2518ShorterLifetimesRoot, ancestryPins, rootCeilingFor, validateLedger } from "./replica-size-policy";

test("TC-2518 records only the exact canonical CI root bytes, with zero headroom", () => {
  validateLedger(ledger);
  const row = ledger.tc2518ShorterLifetimesRoot;
  const predecessor = ledger.tc3617AcceptedInvocationRoot;
  expect(row).toEqual(approvedTc2518ShorterLifetimesRoot);
  expect(row.canonicalCI.jobs).toHaveLength(2);
  expect(row.root.delta).toEqual({"index.mjs": 0, "index.cjs": 3});
  expect(row.root.ceiling).toEqual({"index.mjs": 1542479, "index.cjs": 1490542});
  for (const format of ["index.mjs", "index.cjs"] as const) {
    expect(row.root.ceiling[format] - predecessor.root.ceiling[format]).toBe(row.root.delta[format]);
    expect(rootCeilingFor(ledger, format)).toEqual({ row: "tc2518ShorterLifetimesRoot", ceiling: row.root.ceiling[format] });
  }
  expect(ancestryPins(ledger, false)).toContainEqual({ row: "tc2518ShorterLifetimesRoot", pin: row.sourceCommits.at(-1) });
});

test("TC-2518 refuses any other bytes or a missing predecessor", () => {
  const row = ledger.tc2518ShorterLifetimesRoot;
  for (const mutate of [
    (value: typeof row) => { value.root.ceiling["index.cjs"]++; },
    (value: typeof row) => { value.root.delta["index.mjs"]++; },
    (value: typeof row) => { value.sourceCommits[0] = "0".repeat(40); },
    (value: typeof row) => { value.canonicalCI.jobs[0] = "unreviewed"; },
  ]) {
    const changed = structuredClone(row);
    mutate(changed);
    expect(() => validateLedger({ ...ledger, tc2518ShorterLifetimesRoot: changed })).toThrow("TC-2518");
  }
  expect(() => validateLedger({ ...ledger, tc3617AcceptedInvocationRoot: undefined })).toThrow();
});
