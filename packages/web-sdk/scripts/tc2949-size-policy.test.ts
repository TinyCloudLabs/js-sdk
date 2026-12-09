import { expect, test } from "bun:test";
import ledger from "./replica-size-ledger.json";
import {
  approvedTc2949PanelChunkRecoveryRoot,
  ancestryPins,
  rootCeilingFor,
  validateLedger,
  validateTc2949PanelChunkRecoveryRootTransition,
} from "./replica-size-policy";

test("TC-2949 records the exact canonical CI root bytes within its 150-byte caps", () => {
  validateLedger(ledger);
  const row = ledger.tc2949PanelChunkRecoveryRoot;
  const predecessor = ledger.tc2923EncryptionTeeOriginRoot;
  expect(row).toEqual(approvedTc2949PanelChunkRecoveryRoot);
  expect(row.base).toBe("4ff23e8e9f2c9ccb39b5edb5dc7bdd4a97c3912d");
  expect(row.canonicalCI).toEqual({
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43456942350",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43456942350/job/131993450248",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43456942350/job/131993450694",
    ],
  });
  expect(row.sourceCommits).toEqual(["f9ccd5b8ffbe55a4dbef27e03562a777b08951e8"]);
  expect(row.root.ceiling).toEqual({ "index.mjs": 1524168, "index.cjs": 1458646 });
  expect(row.root.delta).toEqual({ "index.mjs": 119, "index.cjs": 129 });

  for (const format of ["index.mjs", "index.cjs"] as const) {
    const delta = row.root.delta[format];
    expect(row.root.ceiling[format] - predecessor.root.ceiling[format]).toBe(delta);
    expect(delta).toBeLessThanOrEqual(150);
    expect(rootCeilingFor({ ...ledger, tc2970RegistryVerdictCacheRoot: undefined, tc2913OpenKeyContinuationRoot: undefined, tc2987RegistryAbsentReadsRoot: undefined, tc2937SharePlacementRoot: undefined, tc3030FirstPartyOriginsRoot: undefined, tc3076ChildExpiryRoot: undefined, tc3168V1DefaultNodeRoot: undefined, tc3172DelegateNotBeforeRoot: undefined, tc3194NativeShareLinksRoot: undefined, tc3243SdkOwnsBusyRetryRoot: undefined, tc3285SecretTypesRoot: undefined, tc3286ShareNoDelegationActionsRoot: undefined, tc2944VaultPathClassifierRoot: undefined, tc3448OnBehalfPromptRoot: undefined, tc2490OneApprovalRoot: undefined, tc3661ShareLinkHostRoot: undefined, tc3522LeaseAskRoot: undefined, tc3443GenericManifestRoot: undefined, tc3688AccountIndexGuardRoot: undefined, tc3443SessionRetireRoot: undefined, tc3443PortFolderRoot: undefined, tc3704OpenKeyPromptRoot: undefined, tc3731ManifestOwnerRoot: undefined, tc3443AppIdLineBreakRoot: undefined, tc3549KeptApprovalsRoot: undefined, tc3617HostedMcpLeaseRoot: undefined, tc3947ReplicaRevokeRoot: undefined, tc3801NamedKeysRoot: undefined, tc3969SecretKeyCoverageRoot: undefined, tc3823BotHistoryKeyRoot: undefined, tc3802SecretKeyCapRoot: undefined, tc3862ExplorerOriginRoot: undefined, tc3522InvocationRefusalRoot: undefined, tc3810ReaderRoot: undefined, tc3975NamedKeyWarningRoot: undefined, tc4082HostedOwnerRoot: undefined, tc3891OwnerRegistryRecordRoot: undefined, tc4222PermissionLineRoot: undefined, tc4322ReservedKeyRoot: undefined, tc4329ActivationCauseRoot: undefined, tc4344OpenKeyAccountSetupRoot: undefined, tc4344HostedOwnerSetupOfferRoot: undefined, tc3891OwnerRegistryRepairRoot: undefined, tc4343OpenKeySkipModalRoot: undefined, tc3617AcceptedInvocationRoot: undefined, tc3628ClearOwnerRegistryRecordRoot: undefined }, format)).toEqual({ row: "tc2949PanelChunkRecoveryRoot", ceiling: row.root.ceiling[format] });
  }

  expect(ancestryPins(ledger, false)).toContainEqual({
    row: "tc2949PanelChunkRecoveryRoot",
    pin: row.sourceCommits.at(-1),
  });
  expect(Object.keys(row).sort()).toEqual([
    "base", "canonicalCI", "label", "reason", "root", "ruling", "sourceCommits",
  ]);
});

test("TC-2949 refuses mutation, removal, or a missing TC-2923 predecessor", () => {
  const row = ledger.tc2949PanelChunkRecoveryRoot;
  validateTc2949PanelChunkRecoveryRootTransition(undefined, row);
  validateTc2949PanelChunkRecoveryRootTransition(row, structuredClone(row));

  for (const mutate of [
    (value: typeof row) => { value.root.ceiling["index.cjs"]++; },
    (value: typeof row) => { value.root.delta["index.mjs"]++; },
    (value: typeof row) => { value.sourceCommits[0] = "0".repeat(40); },
    (value: typeof row) => { value.canonicalCI.jobs[0] = "unreviewed"; },
  ]) {
    const changed = structuredClone(row);
    mutate(changed);
    expect(() => validateTc2949PanelChunkRecoveryRootTransition(undefined, changed)).toThrow("TC-2949");
    expect(() => validateLedger({ ...ledger, tc2949PanelChunkRecoveryRoot: changed })).toThrow("TC-2949");
  }

  expect(() => validateTc2949PanelChunkRecoveryRootTransition(row, undefined)).toThrow("TC-2949");
  expect(() => validateLedger({ ...ledger, tc2923EncryptionTeeOriginRoot: undefined })).toThrow("TC-2949");
});
