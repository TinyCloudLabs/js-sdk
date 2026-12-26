import { expect, test } from "bun:test";
import rootLedger from "./replica-size-ledger.json";
import optionalLedger from "./replica-optional-size-ledger.json";
import {
  approvedTc503Pr1386Optional, evaluateOptionalBudget, hasTc503Pr1386OptionalEntry, optionalFormats, optionalSourcePins, tc503OptionalAllowance,
  tc503Pr1386OptionalAllowance, validateOptionalEntryTransition, validateOptionalLedger, validateTc503Pr1386OptionalTransition, type OptionalLedger,
} from "./replica-optional-size-policy";
import { rootCeilingFor, validateLedger, type Ledger } from "./replica-size-policy";

const ledger = structuredClone(rootLedger) as unknown as Ledger;
const optional = structuredClone(optionalLedger) as OptionalLedger;
// Exercise the historical admission, independent of later ledger entries.
optional.entries = optional.entries.slice(0, optional.entries.findIndex((entry) => entry.pr === "#1386") + 1);
const record = optional.tc503Pr1386!;
const head = "0f1012c33c78c8cc9f676aefbd4cffffc2016c1b";
const jobs = [
  "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50233795392/job/154929824848",
  "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50233795392/job/154929825156",
];

const validate = (value: OptionalLedger, root: Ledger = ledger) => validateOptionalLedger(value, true, true, true, true, true, true, true, true, true, true, true, true, true,
  root.tc2481OfflineReplicaTransport, root.tc2931BootstrapScope, root.tc3947ReplicaRevokeRoot, root.tc4650BootstrapSpacesKvWorker);

test("TC-503 #1386 records Sam's ruling and the exact canonical CI bytes of #1386", () => {
  validate(optional);
  validateTc503Pr1386OptionalTransition(undefined, record);
  expect(record).toEqual(approvedTc503Pr1386Optional);
  expect(record.ruling).toStartWith("size-ruling: Sam 2026-12-19 ");
  expect(record.ruling).toContain("asked \"PR #1386 size: approve the extra ~80 bytes and I'll merge it\"");
  expect(record.ruling).toContain("answered \"approve extra bytes and all of the above\"");
  expect(record.ruling).toContain("replica.mjs 53828 (+79) and replica.cjs 69491 (+82)");
  expect(record.ruling).toEndWith("Details: TC-503");
  expect(record.reason).toEndWith("Details: TC-503");
  expect(record.base).toBe("6c1eac2dbe370f918a0f420d0341bff441897b54");
  expect(record.sourceCommits).toEqual([head]);
  expect(record.canonicalCI.run).toBe("https://github.com/TinyCloudLabs/js-sdk/actions/runs/50233795392");
  expect(record.canonicalCI.jobs).toEqual(jobs);
  for (const format of optionalFormats) {
    expect(record.canonicalCI.delta[format]).toBe(record.canonicalCI.after[format] - record.canonicalCI.before[format]);
  }
  expect(record.canonicalCI.delta).toEqual({ "replica.mjs": 79, "replica.cjs": 82, "activation.mjs": 2, "activation.cjs": 3 });
  expect(optionalSourcePins(optional)).toContainEqual({ row: "tc503Pr1386", pin: head });
});

test("TC-503 #1386 raises only the first-import ceilings, by exactly +79 and +82 B over TC-503", () => {
  expect(optional.allowance).toEqual(tc503Pr1386OptionalAllowance);
  expect(optional.allowance).toEqual({ "replica.mjs": 53828, "replica.cjs": 69491, "activation.mjs": 23412, "activation.cjs": 24981 });
  expect(optional.allowance["replica.mjs"] - tc503OptionalAllowance["replica.mjs"]).toBe(79);
  expect(optional.allowance["replica.cjs"] - tc503OptionalAllowance["replica.cjs"]).toBe(82);
  for (const format of ["activation.mjs", "activation.cjs"] as const) {
    expect(record.activation.ceiling[format]).toBe(tc503OptionalAllowance[format]);
    expect(record.activation.delta[format]).toBe(record.canonicalCI.delta[format]);
  }
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    expect(record.firstImport.delta[format]).toBe(record.canonicalCI.delta[format]);
  }
  // Root, worker and other ceilings stay where TC-503 left them.
  const rootWithoutEntry = { ...ledger, entries: ledger.entries.filter((entry) => entry.pr !== "#1386") };
  for (const format of ["index.mjs", "index.cjs"] as const) {
    expect(rootCeilingFor(ledger, format)).toEqual(rootCeilingFor(rootWithoutEntry, format));
  }
  validateLedger(ledger);
});

test("TC-503 #1386 has zero headroom: the cumulative totals sit exactly on the new ceilings", () => {
  expect(hasTc503Pr1386OptionalEntry(optional)).toBe(true);
  const readings = evaluateOptionalBudget(optional, ledger, record.canonicalCI.after);
  expect(readings.every((reading) => !reading.exceeded)).toBe(true);
  expect(readings.find((reading) => reading.format === "replica.mjs")!.effective).toBe(53828);
  expect(readings.find((reading) => reading.format === "replica.cjs")!.effective).toBe(69491);
  // A grown #1386 row is no longer the ruled entry, and one more direct byte over the ceiling fails.
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    const grown = { ...optional, entries: optional.entries.map((entry) => entry.pr === "#1386" ? { ...entry, [format]: entry[format] + 1 } : entry) };
    expect(() => evaluateOptionalBudget(grown, ledger, record.canonicalCI.after)).toThrow("TC-503 #1386");
    const extraDirect = { ...record.canonicalCI.after, [format]: optional.allowance[format] + 1 };
    expect(evaluateOptionalBudget(optional, ledger, extraDirect).find((reading) => reading.format === format)?.exceeded).toBe(true);
  }
  validateOptionalEntryTransition(optional.entries.filter((entry) => entry.pr !== "#1386"), optional.entries, record.canonicalCI.delta, "#1386");
});

test("TC-503 #1386 optional admission refuses mutation, a missing entry and later removal", () => {
  for (const format of optionalFormats) {
    const changed = structuredClone(optional);
    changed.allowance[format]++;
    expect(() => validate(changed)).toThrow();
  }
  const changedRecord = structuredClone(record);
  changedRecord.firstImport.ceiling["replica.mjs"]++;
  expect(() => validateTc503Pr1386OptionalTransition(undefined, changedRecord)).toThrow("TC-503 #1386");
  expect(() => validate({ ...optional, tc503Pr1386: changedRecord })).toThrow();
  const ruling = structuredClone(record);
  ruling.ruling = ruling.ruling.replace("+82", "+92");
  expect(() => validateTc503Pr1386OptionalTransition(undefined, ruling)).toThrow("TC-503 #1386");
  expect(() => validateTc503Pr1386OptionalTransition(record, undefined)).toThrow("TC-503 #1386");
  expect(() => validate({ ...optional, tc503Pr1386: undefined })).toThrow();
  const withoutEntry = { ...optional, entries: optional.entries.filter((entry) => entry.pr !== "#1386") };
  expect(hasTc503Pr1386OptionalEntry(withoutEntry)).toBe(false);
  expect(() => validate(withoutEntry)).toThrow();
  expect(() => evaluateOptionalBudget(withoutEntry, ledger, record.canonicalCI.after)).toThrow("TC-503 #1386");
  const wrongTicket = { ...optional, entries: optional.entries.map((entry) => entry.pr === "#1386" ? { ...entry, ticket: "TC-504" } : entry) };
  expect(() => validate(wrongTicket)).toThrow();
  const withoutTc503 = { ...optional, tc503: undefined };
  expect(() => validate(withoutTc503)).toThrow();
  expect(() => evaluateOptionalBudget(withoutTc503, ledger, record.canonicalCI.after)).toThrow("TC-503 #1386");
});
