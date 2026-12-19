import { expect, test } from "bun:test";
import rootLedger from "./replica-size-ledger.json";
import optionalLedger from "./replica-optional-size-ledger.json";
import {
  approvedTc503Optional, evaluateOptionalBudget, hasTc503OptionalEntry, optionalFormats, optionalSourcePins, tc4650OptionalAllowance,
  tc503OptionalAllowance, validateOptionalEntryTransition, validateOptionalLedger, validateTc503OptionalTransition, type OptionalLedger,
} from "./replica-optional-size-policy";
import { rootCeilingFor, validateLedger, type Ledger } from "./replica-size-policy";

const ledger = structuredClone(rootLedger) as unknown as Ledger;
const optional = structuredClone(optionalLedger) as OptionalLedger;
// This admission is tested in its own context: the later #1386 record and its row are removed, restoring the TC-503 caps.
delete optional.tc503Pr1386;
optional.entries = optional.entries.filter((entry) => entry.pr !== "#1386");
optional.allowance = { ...tc503OptionalAllowance };
const record = optional.tc503!;
const head = "26314131a2a0973024ffb0abe16ab647a1642344";
const jobs = [
  "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50119601819/job/154537921266",
  "https://github.com/TinyCloudLabs/js-sdk/actions/runs/50119601819/job/154537921556",
];

const validate = (value: OptionalLedger, root: Ledger = ledger) => validateOptionalLedger(value, true, true, true, true, true, true, true, true, true, true, true, true, true,
  root.tc2481OfflineReplicaTransport, root.tc2931BootstrapScope, root.tc3947ReplicaRevokeRoot, root.tc4650BootstrapSpacesKvWorker);

test("TC-503 records Sam's ruling and the exact canonical CI bytes of #1332", () => {
  validate(optional);
  validateTc503OptionalTransition(undefined, record);
  expect(record).toEqual(approvedTc503Optional);
  expect(record.ruling).toStartWith("size-ruling: Sam 2026-12-17 ");
  expect(record.ruling).toContain("answered \"Approve ruling\"");
  expect(record.ruling).toContain("replica.mjs 53749 (+324) and replica.cjs 69409 (+600)");
  expect(record.ruling).toEndWith("Details: TC-503");
  expect(record.reason).toEndWith("Details: TC-503");
  expect(record.base).toBe("6a531d07a6f729f8901593af0595a53e4a31e597");
  expect(record.sourceCommits).toEqual([head]);
  expect(record.canonicalCI.run).toBe("https://github.com/TinyCloudLabs/js-sdk/actions/runs/50119601819");
  expect(record.canonicalCI.jobs).toEqual(jobs);
  for (const format of optionalFormats) {
    expect(record.canonicalCI.delta[format]).toBe(record.canonicalCI.after[format] - record.canonicalCI.before[format]);
  }
  expect(record.canonicalCI.delta).toEqual({ "replica.mjs": 509, "replica.cjs": 759, "activation.mjs": -1, "activation.cjs": -2 });
  expect(optionalSourcePins(optional)).toContainEqual({ row: "tc503", pin: head });
});

test("TC-503 raises only the first-import ceilings, by exactly +324 and +600 B over TC-4650", () => {
  expect(optional.allowance).toEqual(tc503OptionalAllowance);
  expect(optional.allowance).toEqual({ "replica.mjs": 53749, "replica.cjs": 69409, "activation.mjs": 23412, "activation.cjs": 24981 });
  expect(optional.allowance["replica.mjs"] - tc4650OptionalAllowance["replica.mjs"]).toBe(324);
  expect(optional.allowance["replica.cjs"] - tc4650OptionalAllowance["replica.cjs"]).toBe(600);
  for (const format of ["activation.mjs", "activation.cjs"] as const) {
    expect(record.activation.ceiling[format]).toBe(tc4650OptionalAllowance[format]);
    expect(record.activation.delta[format]).toBe(record.canonicalCI.delta[format]);
  }
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    expect(record.firstImport.delta[format]).toBe(record.canonicalCI.delta[format]);
  }
  // Root, worker and other ceilings stay where TC-4650 left them.
  const rootWithoutEntry = { ...ledger, entries: ledger.entries.filter((entry) => entry.pr !== "#1332") };
  for (const format of ["index.mjs", "index.cjs"] as const) {
    expect(rootCeilingFor(ledger, format)).toEqual(rootCeilingFor(rootWithoutEntry, format));
  }
  validateLedger(ledger);
});

test("TC-503 has zero headroom: the cumulative totals sit exactly on the new ceilings", () => {
  expect(hasTc503OptionalEntry(optional)).toBe(true);
  const readings = evaluateOptionalBudget(optional, ledger, record.canonicalCI.after);
  expect(readings.every((reading) => !reading.exceeded)).toBe(true);
  expect(readings.find((reading) => reading.format === "replica.mjs")!.effective).toBe(53749);
  expect(readings.find((reading) => reading.format === "replica.cjs")!.effective).toBe(69409);
  // A grown #1332 row is no longer the ruled entry, and one more direct byte over the ceiling fails.
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    const grown = { ...optional, entries: optional.entries.map((entry) => entry.pr === "#1332" ? { ...entry, [format]: entry[format] + 1 } : entry) };
    expect(() => evaluateOptionalBudget(grown, ledger, record.canonicalCI.after)).toThrow("TC-503");
    const extraDirect = { ...record.canonicalCI.after, [format]: optional.allowance[format] + 1 };
    expect(evaluateOptionalBudget(optional, ledger, extraDirect).find((reading) => reading.format === format)?.exceeded).toBe(true);
  }
  validateOptionalEntryTransition(optional.entries.filter((entry) => entry.pr !== "#1332"), optional.entries, record.canonicalCI.delta, "#1332");
});

test("TC-503 optional admission refuses mutation, a missing entry and later removal", () => {
  for (const format of optionalFormats) {
    const changed = structuredClone(optional);
    changed.allowance[format]++;
    expect(() => validate(changed)).toThrow();
  }
  const changedRecord = structuredClone(record);
  changedRecord.firstImport.ceiling["replica.mjs"]++;
  expect(() => validateTc503OptionalTransition(undefined, changedRecord)).toThrow("TC-503");
  expect(() => validate({ ...optional, tc503: changedRecord })).toThrow();
  const ruling = structuredClone(record);
  ruling.ruling = ruling.ruling.replace("+600", "+700");
  expect(() => validateTc503OptionalTransition(undefined, ruling)).toThrow("TC-503");
  expect(() => validateTc503OptionalTransition(record, undefined)).toThrow("TC-503");
  expect(() => validate({ ...optional, tc503: undefined })).toThrow();
  const withoutEntry = { ...optional, entries: optional.entries.filter((entry) => entry.pr !== "#1332") };
  expect(hasTc503OptionalEntry(withoutEntry)).toBe(false);
  expect(() => validate(withoutEntry)).toThrow();
  expect(() => evaluateOptionalBudget(withoutEntry, ledger, record.canonicalCI.after)).toThrow("TC-503");
  const wrongTicket = { ...optional, entries: optional.entries.map((entry) => entry.pr === "#1332" ? { ...entry, ticket: "TC-504" } : entry) };
  expect(() => validate(wrongTicket)).toThrow();
  const withoutTc4650 = { ...optional, tc4650: undefined };
  expect(() => validate(withoutTc4650, { ...ledger, tc4650BootstrapSpacesKvWorker: undefined })).toThrow();
  expect(() => evaluateOptionalBudget(optional, { ...ledger, tc4650BootstrapSpacesKvWorker: undefined }, record.canonicalCI.after)).toThrow();
});
