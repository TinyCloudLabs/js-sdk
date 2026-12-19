import { expect, test } from "bun:test";
import rootLedger from "./replica-size-ledger.json";
import optionalLedger from "./replica-optional-size-ledger.json";
import { approvedTc2931Optional, evaluateOptionalBudget, optionalFormats, optionalSourcePins, tc2931OptionalAllowance, validateOptionalEntryTransition, validateOptionalLedger, validateTc2931OptionalTransition, type OptionalLedger } from "./replica-optional-size-policy";
import type { Ledger } from "./replica-size-policy";

// This admission is tested in its own context: the later TC-3947 and TC-3801 rows are removed.
const root = structuredClone(rootLedger) as Ledger;
delete root.tc3801NamedKeysRoot;
delete root.tc3969SecretKeyCoverageRoot;
delete root.tc3823BotHistoryKeyRoot;
delete root.tc3802SecretKeyCapRoot;
delete root.tc3862ExplorerOriginRoot;
delete root.tc3522InvocationRefusalRoot;
delete root.tc3810ReaderRoot;
delete root.tc3975NamedKeyWarningRoot;
delete root.tc4082HostedOwnerRoot;
delete root.tc3891OwnerRegistryRecordRoot;
delete root.tc4222PermissionLineRoot;
delete root.tc4322ReservedKeyRoot;
delete root.tc4329ActivationCauseRoot;
delete root.tc4344OpenKeyAccountSetupRoot;
delete root.tc4344HostedOwnerSetupOfferRoot;
delete root.tc3891OwnerRegistryRepairRoot;
delete root.tc4343OpenKeySkipModalRoot;
delete root.tc3617AcceptedInvocationRoot;
delete root.tc3628ClearOwnerRegistryRecordRoot;
delete root.tc3947ReplicaRevokeRoot;
delete root.tc3522InvocationRefusalKvWorker;
delete root.tc3522InvocationRefusalReplicaWorker;
delete root.tc4650BootstrapSpacesKvWorker;
const optional = structuredClone(optionalLedger) as OptionalLedger;
delete optional.tc3947;
optional.entries = optional.entries.filter((entry) => entry.pr !== "#1138" && entry.pr !== "#1161" && entry.pr !== "#1180" && entry.pr !== "#1190" && entry.pr !== "#1319" && entry.pr !== "#1367" && entry.pr !== "#1332" && entry.pr !== "#1386");
optional.allowance = { ...tc2931OptionalAllowance };

const validate = (value: OptionalLedger) => validateOptionalLedger(value, true, true, true, true, true, true, true, true, true, true, true, true, true, root.tc2481OfflineReplicaTransport, root.tc2931BootstrapScope);
delete optional.tc4650;
delete optional.tc503;
delete optional.tc503Pr1386;

test("TC-2931 optional admission keeps exact accounting and the mandatory direct gate", () => {
  validate(optional);
  expect(optional.tc2931).toEqual(approvedTc2931Optional);
  const row = optional.tc2931;
  expect(row.base).toBe(root.tc2931BootstrapScope.base);
  expect(row.sourceCommits).toEqual(root.tc2931BootstrapScope.sourceCommits);
  expect(row.canonicalCI.run).toBe(root.tc2931BootstrapScope.canonicalCI.run);
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    expect(row.firstImport.delta[format]).toBe(row.canonicalCI.after[format] - row.canonicalCI.before[format]);
    expect(row.firstImport.delta[format]).toBeLessThanOrEqual(150);
    expect(row.firstImport.ceiling[format]).toBe(row.canonicalCI.after[format]);
  }
  const readings = evaluateOptionalBudget(optional, root, row.canonicalCI.after);
  expect(readings.every((reading) => !reading.exceeded)).toBe(true);
  const cjs = readings.find((reading) => reading.format === "replica.cjs")!;
  expect(cjs.raw - cjs.effective).toBe(4);
  for (const format of ["replica.mjs", "replica.cjs"] as const) {
    const extraByte = { ...row.canonicalCI.after, [format]: optional.allowance[format] + 1 };
    expect(evaluateOptionalBudget(optional, root, extraByte).find((reading) => reading.format === format)?.exceeded).toBe(true);
  }
  validateOptionalEntryTransition(optional.entries.slice(0, -1), optional.entries, row.canonicalCI.delta, "#945");
  expect(optionalSourcePins(optional)).toContainEqual({ row: "tc2931", pin: row.sourceCommits[0] });
});

test("TC-2931 optional admission refuses mutation, missing accounting and later removal", () => {
  validateTc2931OptionalTransition(undefined, optional.tc2931);
  for (const format of optionalFormats) {
    const changed = structuredClone(optional);
    changed.allowance[format]++;
    expect(() => validate(changed)).toThrow();
  }
  const record = structuredClone(optional.tc2931);
  record.canonicalCI.jobs[0] = "unreviewed";
  expect(() => validateTc2931OptionalTransition(undefined, record)).toThrow("TC-2931");
  expect(() => validate({ ...optional, tc2931: record })).toThrow();
  expect(() => validateTc2931OptionalTransition(optional.tc2931, undefined)).toThrow("TC-2931");
  expect(() => validate({ ...optional, tc2931: undefined })).toThrow();
  expect(() => validate({ ...optional, entries: optional.entries.slice(0, -1) })).toThrow();
});
