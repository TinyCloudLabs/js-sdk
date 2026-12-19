import { expect, test } from "bun:test";
import root from "./replica-size-ledger.json";
import optionalLedger from "./replica-optional-size-ledger.json";
import { approvedTc3947Optional, evaluateOptionalBudget, optionalFormats, optionalSourcePins, validateOptionalEntryTransition, validateOptionalLedger, validateTc3947OptionalTransition, type OptionalLedger } from "./replica-optional-size-policy";

// This admission is tested in its own context: the later #1161, #1180, #1190, #1319, #1367, #1332 and #1386 rows are removed.
const optional = structuredClone(optionalLedger) as OptionalLedger;
optional.entries = optional.entries.filter((entry) => entry.pr !== "#1161" && entry.pr !== "#1180" && entry.pr !== "#1190" && entry.pr !== "#1319" && entry.pr !== "#1367" && entry.pr !== "#1332" && entry.pr !== "#1386");

const validate = (value: OptionalLedger) => validateOptionalLedger(value, true, true, true, true, true, true, true, true, true, true, true, true, true, root.tc2481OfflineReplicaTransport, root.tc2931BootstrapScope, root.tc3947ReplicaRevokeRoot);
// The later TC-4650 admission is removed too: its paired root row and optional record restore the TC-3947 caps.
const tc3947Root = { ...root, tc4650BootstrapSpacesKvWorker: undefined };
delete optional.tc4650;
delete optional.tc503;
delete optional.tc503Pr1386;
optional.allowance = { ...approvedTc3947Optional.firstImport.ceiling, ...approvedTc3947Optional.activation.ceiling };

test("TC-3947 optional admission keeps exact accounting and the mandatory direct gate", () => {
  validate(optional);
  expect(optional.tc3947).toEqual(approvedTc3947Optional);
  const row = optional.tc3947;
  expect(row.base).toBe(root.tc3947ReplicaRevokeRoot.base);
  expect(row.sourceCommits).toEqual(root.tc3947ReplicaRevokeRoot.sourceCommits);
  expect(row.canonicalCI.run).toBe(root.tc3947ReplicaRevokeRoot.canonicalCI.run);
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    expect(row.firstImport.delta[format]).toBe(row.canonicalCI.after[format] - row.canonicalCI.before[format]);
    expect(row.firstImport.delta[format]).toBeLessThanOrEqual(150);
    expect(row.firstImport.ceiling[format]).toBeGreaterThanOrEqual(row.canonicalCI.after[format]);
  }
  expect(row.firstImport.ceiling["replica.cjs"]).toBe(row.canonicalCI.after["replica.cjs"]);
  const readings = evaluateOptionalBudget(optional, tc3947Root, row.canonicalCI.after);
  expect(readings.every((reading) => !reading.exceeded)).toBe(true);
  const cjs = readings.find((reading) => reading.format === "replica.cjs")!;
  expect(cjs.raw - cjs.effective).toBe(4);
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    const extraByte = { ...row.canonicalCI.after, [format]: optional.allowance[format] + 1 };
    expect(evaluateOptionalBudget(optional, tc3947Root, extraByte).find((reading) => reading.format === format)?.exceeded).toBe(true);
  }
  validateOptionalEntryTransition(optional.entries.slice(0, -1), optional.entries, row.canonicalCI.delta, "#1138");
  expect(optionalSourcePins(optional)).toContainEqual({ row: "tc3947", pin: row.sourceCommits[0] });
});

test("TC-3947 optional admission refuses mutation, missing accounting and later removal", () => {
  validateTc3947OptionalTransition(undefined, optional.tc3947);
  for (const format of optionalFormats) {
    const changed = structuredClone(optional);
    changed.allowance[format]++;
    expect(() => validate(changed)).toThrow();
  }
  const record = structuredClone(optional.tc3947);
  record.canonicalCI.jobs[0] = "unreviewed";
  expect(() => validateTc3947OptionalTransition(undefined, record)).toThrow("TC-3947");
  expect(() => validate({ ...optional, tc3947: record })).toThrow();
  expect(() => validateTc3947OptionalTransition(optional.tc3947, undefined)).toThrow("TC-3947");
  expect(() => validate({ ...optional, tc3947: undefined })).toThrow();
  expect(() => validate({ ...optional, entries: optional.entries.slice(0, -1) })).toThrow();
});
