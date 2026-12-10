import { describe, expect, test } from "bun:test";
import ledger from "./replica-size-ledger.json";
import { approvedTc2924NodeAliasesRoot, rootCeilingFor, validateLedger, validateTc2924NodeAliasesRootTransition } from "./replica-size-policy";

describe("TC-2924 exact node-alias allowance", () => {
  test("admits the exact residual above TC-2904 and selects its ceiling", () => {
    validateLedger(ledger);
    expect(ledger.tc2924NodeAliasesRoot).toEqual(approvedTc2924NodeAliasesRoot);
    for (const format of ["index.mjs", "index.cjs"] as const) {
      const row = ledger.tc2924NodeAliasesRoot;
      expect(row.root.ceiling[format] - ledger.tc2904OwnerDirectProofRoot.root.ceiling[format]).toBe(row.root.delta[format]);
      expect(rootCeilingFor({ ...ledger, tc2934RequestedAccountRoot: undefined, tc2936RestoreCommitRoot: undefined, tc2931BootstrapScope: undefined, tc2923EncryptionTeeOriginRoot: undefined, tc2949PanelChunkRecoveryRoot: undefined, tc2970RegistryVerdictCacheRoot: undefined, tc2913OpenKeyContinuationRoot: undefined, tc2987RegistryAbsentReadsRoot: undefined, tc2937SharePlacementRoot: undefined, tc3030FirstPartyOriginsRoot: undefined, tc3076ChildExpiryRoot: undefined, tc3168V1DefaultNodeRoot: undefined, tc3172DelegateNotBeforeRoot: undefined, tc3194NativeShareLinksRoot: undefined, tc3243SdkOwnsBusyRetryRoot: undefined, tc3285SecretTypesRoot: undefined, tc3286ShareNoDelegationActionsRoot: undefined, tc2944VaultPathClassifierRoot: undefined, tc3448OnBehalfPromptRoot: undefined, tc2490OneApprovalRoot: undefined, tc3661ShareLinkHostRoot: undefined, tc3522LeaseAskRoot: undefined, tc3443GenericManifestRoot: undefined, tc3688AccountIndexGuardRoot: undefined, tc3443SessionRetireRoot: undefined, tc3443PortFolderRoot: undefined, tc3704OpenKeyPromptRoot: undefined, tc3731ManifestOwnerRoot: undefined, tc3443AppIdLineBreakRoot: undefined, tc3549KeptApprovalsRoot: undefined, tc3617HostedMcpLeaseRoot: undefined, tc3947ReplicaRevokeRoot: undefined, tc3801NamedKeysRoot: undefined, tc3969SecretKeyCoverageRoot: undefined, tc3823BotHistoryKeyRoot: undefined, tc3802SecretKeyCapRoot: undefined, tc3862ExplorerOriginRoot: undefined, tc3522InvocationRefusalRoot: undefined, tc3810ReaderRoot: undefined, tc3975NamedKeyWarningRoot: undefined, tc4082HostedOwnerRoot: undefined, tc3891OwnerRegistryRecordRoot: undefined, tc4222PermissionLineRoot: undefined, tc4322ReservedKeyRoot: undefined, tc4329ActivationCauseRoot: undefined, tc4344OpenKeyAccountSetupRoot: undefined, tc4344HostedOwnerSetupOfferRoot: undefined, tc3891OwnerRegistryRepairRoot: undefined, tc4343OpenKeySkipModalRoot: undefined, tc3617AcceptedInvocationRoot: undefined, tc3628ClearOwnerRegistryRecordRoot: undefined }, format)).toMatchObject({ row: "tc2924NodeAliasesRoot", ceiling: row.root.ceiling[format] });
    }
  });
  test("refuses changed, removed, or unstacked allowances", () => {
    const row = ledger.tc2924NodeAliasesRoot;
    validateTc2924NodeAliasesRootTransition(undefined, row);
    const changed = structuredClone(row);
    changed.root.ceiling["index.cjs"]++;
    expect(() => validateTc2924NodeAliasesRootTransition(undefined, changed)).toThrow("TC-2924");
    expect(() => validateTc2924NodeAliasesRootTransition(row, undefined)).toThrow("TC-2924");
    expect(() => validateLedger({ ...ledger, tc2904OwnerDirectProofRoot: undefined })).toThrow("TC-2924");
  });
});
