import { expect, test } from "bun:test";
import ledger from "./replica-size-ledger.json";
import { approvedTc2931BootstrapScope, ancestryPins, rootCeilingFor, validateLedger, validateTc2931BootstrapScopeTransition } from "./replica-size-policy";
import { MAX_REPLICA_WORKER_GZIP_BYTES, MAX_WORKER_GZIP_BYTES } from "../../replica/scripts/check-worker-size";

test("TC-2931 admits exact combined-head CI root and worker bytes within its ticket caps", () => {
  validateLedger(ledger);
  const row = ledger.tc2931BootstrapScope;
  expect(row).toEqual(approvedTc2931BootstrapScope);
  for (const format of ["index.mjs", "index.cjs"] as const) {
    expect(row.root.ceiling[format] - ledger.tc2936RestoreCommitRoot.root.ceiling[format]).toBe(row.root.delta[format]);
    expect(row.root.delta[format]).toBeLessThanOrEqual(700);
    expect(rootCeilingFor({ ...ledger, tc2923EncryptionTeeOriginRoot: undefined, tc2949PanelChunkRecoveryRoot: undefined, tc2970RegistryVerdictCacheRoot: undefined, tc2913OpenKeyContinuationRoot: undefined, tc2987RegistryAbsentReadsRoot: undefined, tc2937SharePlacementRoot: undefined, tc3030FirstPartyOriginsRoot: undefined, tc3076ChildExpiryRoot: undefined, tc3168V1DefaultNodeRoot: undefined, tc3172DelegateNotBeforeRoot: undefined, tc3194NativeShareLinksRoot: undefined, tc3243SdkOwnsBusyRetryRoot: undefined, tc3285SecretTypesRoot: undefined, tc3286ShareNoDelegationActionsRoot: undefined, tc2944VaultPathClassifierRoot: undefined, tc3448OnBehalfPromptRoot: undefined, tc2490OneApprovalRoot: undefined, tc3661ShareLinkHostRoot: undefined, tc3522LeaseAskRoot: undefined, tc3443GenericManifestRoot: undefined, tc3688AccountIndexGuardRoot: undefined, tc3443SessionRetireRoot: undefined, tc3443PortFolderRoot: undefined, tc3704OpenKeyPromptRoot: undefined, tc3731ManifestOwnerRoot: undefined, tc3443AppIdLineBreakRoot: undefined, tc3549KeptApprovalsRoot: undefined, tc3617HostedMcpLeaseRoot: undefined, tc3947ReplicaRevokeRoot: undefined, tc3801NamedKeysRoot: undefined, tc3969SecretKeyCoverageRoot: undefined, tc3823BotHistoryKeyRoot: undefined, tc3802SecretKeyCapRoot: undefined, tc3862ExplorerOriginRoot: undefined, tc3522InvocationRefusalRoot: undefined, tc3810ReaderRoot: undefined, tc3975NamedKeyWarningRoot: undefined, tc4082HostedOwnerRoot: undefined, tc3891OwnerRegistryRecordRoot: undefined, tc4222PermissionLineRoot: undefined, tc4322ReservedKeyRoot: undefined, tc4329ActivationCauseRoot: undefined, tc4344OpenKeyAccountSetupRoot: undefined, tc4344HostedOwnerSetupOfferRoot: undefined, tc3891OwnerRegistryRepairRoot: undefined, tc4343OpenKeySkipModalRoot: undefined, tc3617AcceptedInvocationRoot: undefined, tc3628ClearOwnerRegistryRecordRoot: undefined }, format)).toEqual({ row: "tc2931BootstrapScope", ceiling: row.root.ceiling[format] });
  }
  expect(row.worker.ceiling - ledger.tc2872RenewalKvWorker.worker.ceiling).toBe(row.worker.delta);
  expect(row.replicaWorker.ceiling - ledger.tc2872RenewalReplicaWorker.replicaWorker.ceiling).toBe(row.replicaWorker.delta);
  expect(row.worker.delta).toBeLessThanOrEqual(250);
  expect(row.replicaWorker.delta).toBeLessThanOrEqual(250);
  expect(MAX_WORKER_GZIP_BYTES).toBe(ledger.tc3522InvocationRefusalKvWorker.worker.ceiling);
  expect(MAX_REPLICA_WORKER_GZIP_BYTES).toBe(ledger.tc3522InvocationRefusalReplicaWorker.replicaWorker.ceiling);
  expect(ancestryPins(ledger, false)).toContainEqual({ row: "tc2931BootstrapScope", pin: row.sourceCommits[0] });
});

test("TC-2931 refuses mutation, removal and missing predecessor rows", () => {
  const row = ledger.tc2931BootstrapScope;
  validateTc2931BootstrapScopeTransition(undefined, row);
  for (const mutate of [
    (value: typeof row) => { value.root.ceiling["index.mjs"]++; },
    (value: typeof row) => { value.root.delta["index.cjs"]++; },
    (value: typeof row) => { value.worker.ceiling++; },
    (value: typeof row) => { value.replicaWorker.delta++; },
    (value: typeof row) => { value.sourceCommits[0] = "0".repeat(40); },
    (value: typeof row) => { value.canonicalCI.jobs[0] = "unreviewed"; },
  ]) {
    const changed = structuredClone(row);
    mutate(changed);
    expect(() => validateTc2931BootstrapScopeTransition(undefined, changed)).toThrow("TC-2931");
    expect(() => validateLedger({ ...ledger, tc2931BootstrapScope: changed })).toThrow("TC-2931");
  }
  expect(() => validateTc2931BootstrapScopeTransition(row, undefined)).toThrow("TC-2931");
  for (const predecessor of ["tc2936RestoreCommitRoot", "tc2872RenewalKvWorker", "tc2872RenewalReplicaWorker"] as const) {
    expect(() => validateLedger({ ...ledger, [predecessor]: undefined })).toThrow();
  }
});
