import { expect, test } from "bun:test";
import ledger from "./replica-size-ledger.json";
import {
  ancestryPins,
  approvedTc3628ClearOwnerRegistryRecordRoot,
  rootCeilingFor,
  validateLedger,
  validateTc3628ClearOwnerRegistryRecordRootTransition,
} from "./replica-size-policy";

test("TC-3628 admits exactly the measured index.cjs bytes with no headroom and no new index.mjs cap", () => {
  validateLedger(ledger);
  const row = ledger.tc3628ClearOwnerRegistryRecordRoot;
  const predecessor = ledger.tc3617AcceptedInvocationRoot;
  expect(row).toEqual(approvedTc3628ClearOwnerRegistryRecordRoot);
  expect(row.ruling.startsWith("size-ruling: Naomi 12-06 00:58Z")).toBe(true);
  expect(row.base).toBe("64bc3ac8506ae6fbba3afd12ac9b3e6ef5e9c244");
  expect(row.sourceCommits).toEqual(["092987544f78899dd6c3ef5c7a09a4d7a5bba71e"]);
  expect(row.canonicalCI).toEqual({
    run: "47588235976",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/47588235976/job/145888239678",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/47588235976/job/145888239798",
    ],
  });
  expect(row.root.ceiling).toEqual({ "index.mjs": 1542479, "index.cjs": 1491337 });
  expect(row.root.delta).toEqual({ "index.mjs": 0, "index.cjs": 798 });
  expect(row.root.ceiling["index.cjs"] - predecessor.root.ceiling["index.cjs"]).toBe(798);
  expect(row.root.ceiling["index.mjs"]).toBe(predecessor.root.ceiling["index.mjs"]);
  expect(Object.keys(row).sort()).toEqual(["base", "canonicalCI", "label", "reason", "root", "ruling", "sourceCommits"]);
  expect(row.reason.endsWith("Details: TC-3628")).toBe(true);
});

test("TC-3628 is the active root ceiling, chained to TC-3617, with the measured CJS size as the exact cap", () => {
  expect(ancestryPins(ledger, false)).toContainEqual({
    row: "tc3628ClearOwnerRegistryRecordRoot",
    pin: "092987544f78899dd6c3ef5c7a09a4d7a5bba71e",
  });
  expect(rootCeilingFor(ledger, "index.cjs")).toEqual({ row: "tc3628ClearOwnerRegistryRecordRoot", ceiling: 1491337 });
  expect(rootCeilingFor(ledger, "index.mjs")).toEqual({ row: "tc3628ClearOwnerRegistryRecordRoot", ceiling: 1542479 });
  expect(rootCeilingFor({ ...ledger, tc3628ClearOwnerRegistryRecordRoot: undefined }, "index.cjs"))
    .toEqual({ row: "tc3617AcceptedInvocationRoot", ceiling: 1490539 });
});

test("TC-3628 refuses mutation, removal, or a missing TC-3617 predecessor", () => {
  const row = ledger.tc3628ClearOwnerRegistryRecordRoot;
  validateTc3628ClearOwnerRegistryRecordRootTransition(undefined, row);
  validateTc3628ClearOwnerRegistryRecordRootTransition(row, structuredClone(row));

  for (const mutate of [
    (value: typeof row) => { value.root.ceiling["index.cjs"]++; },
    (value: typeof row) => { value.root.ceiling["index.mjs"]++; },
    (value: typeof row) => { value.root.delta["index.cjs"]++; },
    (value: typeof row) => { value.sourceCommits[0] = "0".repeat(40); },
    (value: typeof row) => { value.canonicalCI.jobs[0] = "unreviewed"; },
  ]) {
    const changed = structuredClone(row);
    mutate(changed);
    expect(() => validateTc3628ClearOwnerRegistryRecordRootTransition(undefined, changed)).toThrow("TC-3628");
    expect(() => validateLedger({ ...ledger, tc3628ClearOwnerRegistryRecordRoot: changed })).toThrow("TC-3628");
  }

  expect(() => validateTc3628ClearOwnerRegistryRecordRootTransition(row, undefined)).toThrow("TC-3628");
  expect(() => validateLedger({ ...ledger, tc3617AcceptedInvocationRoot: undefined })).toThrow("TC-3628");
  expect(() => validateLedger({ ...ledger, tc3628ClearOwnerRegistryRecordRoot: { ...row, worker: { delta: 1, ceiling: 1 } } as never })).toThrow("TC-3628");
});
