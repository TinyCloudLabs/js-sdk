import { expect, test } from "bun:test";
import rootLedger from "./replica-size-ledger.json";
import optionalLedger from "./replica-optional-size-ledger.json";
import {
  approvedTc4650Optional, evaluateOptionalBudget, optionalFormats, optionalSourcePins, tc3947OptionalAllowance, tc4650OptionalAllowance,
  validateOptionalLedger, validateTc4650OptionalTransition, type OptionalLedger,
} from "./replica-optional-size-policy";
import {
  ancestryPins, approvedTc4650BootstrapSpacesKvWorker, rootCeilingFor, validateLedger, validateTc4650BootstrapSpacesKvWorkerTransition,
  type Ledger,
} from "./replica-size-policy";
import { MAX_REPLICA_WORKER_GZIP_BYTES, MAX_WORKER_GZIP_BYTES } from "../../replica/scripts/check-worker-size";

const ledger = structuredClone(rootLedger) as unknown as Ledger;
const optional = structuredClone(optionalLedger) as OptionalLedger;
// This admission is tested in its own context: the later TC-503 records and their #1332 and #1386 rows are removed, restoring the TC-4650 caps.
delete optional.tc503;
delete optional.tc503Pr1386;
optional.entries = optional.entries.filter((entry) => entry.pr !== "#1332" && entry.pr !== "#1386");
optional.allowance = { ...tc4650OptionalAllowance };
const row = ledger.tc4650BootstrapSpacesKvWorker!;
const before: Ledger = { ...ledger, tc4650BootstrapSpacesKvWorker: undefined };
const head = "03d401f02a9707cebc49815e2923299de0c46eb5";
const jobs = [
  "https://github.com/TinyCloudLabs/js-sdk/actions/runs/48528537683/job/149089577716",
  "https://github.com/TinyCloudLabs/js-sdk/actions/runs/48528537683/job/149089576923",
];

const validate = (value: OptionalLedger, root: Ledger = ledger) => validateOptionalLedger(value, true, true, true, true, true, true, true, true, true, true, true, true, true,
  root.tc2481OfflineReplicaTransport, root.tc2931BootstrapScope, root.tc3947ReplicaRevokeRoot, root.tc4650BootstrapSpacesKvWorker);

test("TC-4650 admits exactly the canonical kv-storage worker bytes without moving any other ceiling", () => {
  validateLedger(ledger);
  validateTc4650BootstrapSpacesKvWorkerTransition(undefined, row);
  expect(row).toEqual(approvedTc4650BootstrapSpacesKvWorker);
  expect(row.ruling).toStartWith("size-ruling: Sam 12-10 20:35Z:");
  expect(row.reason).toEndWith("Details: TC-4650");
  expect(row.canonicalCI).toEqual({ run: "48528537683", jobs });
  expect(row.sourceCommits).toEqual([head]);
  expect(row.worker).toEqual({ delta: 49, ceiling: 781386 });
  expect(row.worker.ceiling - ledger.tc3522InvocationRefusalKvWorker!.worker.ceiling).toBe(row.worker.delta);
  expect(MAX_WORKER_GZIP_BYTES).toBe(row.worker.ceiling);
  expect(MAX_REPLICA_WORKER_GZIP_BYTES).toBe(ledger.tc3522InvocationRefusalReplicaWorker!.replicaWorker.ceiling);
  for (const format of ["index.mjs", "index.cjs"] as const) {
    expect(rootCeilingFor(ledger, format)).toEqual(rootCeilingFor(before, format));
  }
  expect(ancestryPins(ledger, false)).toContainEqual({ row: "tc4650BootstrapSpacesKvWorker", pin: head });
});

test("TC-4650 worker admission cannot be changed, removed or introduced without the TC-3522 ceiling", () => {
  expect(() => validateTc4650BootstrapSpacesKvWorkerTransition(row, undefined)).toThrow("TC-4650");
  const changed = structuredClone(ledger);
  changed.tc4650BootstrapSpacesKvWorker!.worker.ceiling++;
  expect(() => validateTc4650BootstrapSpacesKvWorkerTransition(undefined, changed.tc4650BootstrapSpacesKvWorker)).toThrow("TC-4650");
  expect(() => validateLedger(changed)).toThrow("TC-4650");
  expect(() => validateLedger({ ...ledger, tc3522InvocationRefusalKvWorker: undefined })).toThrow();
});

test("TC-4650 optional admission raises only the first-import ceilings to the canonical bytes", () => {
  validate(optional);
  validateTc4650OptionalTransition(undefined, optional.tc4650);
  const record = optional.tc4650!;
  expect(record).toEqual(approvedTc4650Optional);
  expect(record.ruling).toBe(row.ruling);
  expect(record.base).toBe(row.base);
  expect(record.sourceCommits).toEqual(row.sourceCommits);
  expect(record.canonicalCI.jobs).toEqual(jobs);
  expect(record.reason).toEndWith("Details: TC-4650");
  expect(optional.allowance).toEqual(tc4650OptionalAllowance);
  expect(optional.allowance).toEqual({ "replica.mjs": 53425, "replica.cjs": 68809, "activation.mjs": 23412, "activation.cjs": 24981 });
  for (const format of optionalFormats) {
    expect(record.canonicalCI.delta[format]).toBe(record.canonicalCI.after[format] - record.canonicalCI.before[format]);
  }
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    expect(record.firstImport.delta[format]).toBe(record.canonicalCI.delta[format]);
    expect(record.firstImport.ceiling[format]).toBe(record.canonicalCI.after[format]);
  }
  for (const format of ["activation.mjs", "activation.cjs"] as const) {
    expect(record.activation.ceiling[format]).toBe(tc3947OptionalAllowance[format]);
    expect(record.canonicalCI.after[format]).toBeLessThanOrEqual(record.activation.ceiling[format]);
  }
  expect(optionalSourcePins(optional)).toContainEqual({ row: "tc4650", pin: head });
  const readings = evaluateOptionalBudget(optional, ledger, record.canonicalCI.after);
  expect(readings.every((reading) => !reading.exceeded)).toBe(true);
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    const extraByte = { ...record.canonicalCI.after, [format]: record.canonicalCI.after[format] + 1 };
    expect(evaluateOptionalBudget(optional, ledger, extraByte).find((reading) => reading.format === format)?.exceeded).toBe(true);
  }
});

test("TC-4650 optional admission refuses mutation, a missing pair and later removal", () => {
  for (const format of optionalFormats) {
    const changed = structuredClone(optional);
    changed.allowance[format]++;
    expect(() => validate(changed)).toThrow();
  }
  const record = structuredClone(optional.tc4650!);
  record.canonicalCI.jobs[0] = "unreviewed";
  expect(() => validateTc4650OptionalTransition(undefined, record)).toThrow("TC-4650");
  expect(() => validate({ ...optional, tc4650: record })).toThrow();
  expect(() => validateTc4650OptionalTransition(optional.tc4650, undefined)).toThrow("TC-4650");
  expect(() => validate({ ...optional, tc4650: undefined })).toThrow();
  expect(() => validate(optional, before)).toThrow();
  expect(() => evaluateOptionalBudget({ ...optional, tc4650: undefined }, ledger, optional.tc4650!.canonicalCI.after)).toThrow("TC-4650");
});
