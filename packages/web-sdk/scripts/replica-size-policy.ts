import { execFileSync, spawnSync } from "node:child_process";
import type { MeasuredInputGraph } from "./replica-size-inputs";

export type GzipSizes = { "index.mjs": number; "index.cjs": number };
export type LedgerEntry = { pr: string; ticket: string; "index.mjs": number; "index.cjs": number; note: string };
export type Phase2Ratchet = {
  label: string;
  base: string;
  toolchain: string;
  baseline: GzipSizes;
  delta: GzipSizes;
  ceiling: GzipSizes;
  rationale: { module: string; controlledMarginalBeforeSafeCuts: GzipSizes; requiredAtLoad: string }[];
  safeCuts: string;
};
export type FirstImportSizes = { "replica.mjs": number; "replica.cjs": number };
export type FixRequiredRatchet = {
  label: string;
  measuredAt: string;
  toolchain: string;
  priorRoot: GzipSizes;
  rootCeiling: GzipSizes;
  priorFirstImport: FirstImportSizes;
  firstImportCeiling: FirstImportSizes;
  groupedMarginals: {
    from: string;
    to: string;
    root: GzipSizes;
    firstImport: FirstImportSizes;
    reason: string;
  }[];
  s4Marginal: string;
};
export type CiToolchainCorrection = {
  label: string;
  approvedSource: string;
  policyOnlyThrough: string;
  ciRun: string;
  ciJob: string;
  ciSecondJob: string;
  ciRunUrl: string;
  ciJobUrls: readonly [string, string];
  toolchain: { bun: string; rustc: string };
  historical: {
    master: GzipSizes;
    approvedDelta: GzipSizes;
    rootCeiling: GzipSizes;
    firstImportCeiling: FirstImportSizes;
    activation: { "activation.mjs": number; "activation.cjs": number };
  };
  priorNoncanonical: {
    master: GzipSizes;
    rootCeiling: GzipSizes;
    firstImportCeiling: FirstImportSizes;
    activationCeiling: { "activation.mjs": number; "activation.cjs": number };
  };
  measured: {
    master: GzipSizes;
    delta: GzipSizes;
    rootCeiling: GzipSizes;
    firstImportCeiling: FirstImportSizes;
    activationCeiling: { "activation.mjs": number; "activation.cjs": number };
  };
  reason: string;
};
export type MasterMergeResolution = {
  label: string;
  mergedHead: string;
  masterBase: string;
  rulings: [string, string, string];
  regeneration: string;
  measuredPaths: Record<string, string>;
  attribution: Record<string, string>;
};
export type ActivationSizes = { "activation.mjs": number; "activation.cjs": number };
/** One reviewed exact-delta admission for the TC-858 fix-before-stable hardening (#565). */
export type HardeningRatchet = {
  label: string;
  ruling: string;
  base: string;
  sourceCommits: string[];
  canonicalCI: { run: string; jobs: string[] };
  root: { delta: GzipSizes; ceiling: GzipSizes };
  firstImport: { delta: FirstImportSizes; ceiling: FirstImportSizes };
  activation: { delta: ActivationSizes; ceiling: ActivationSizes };
  worker: { delta: number; ceiling: number };
  reason: string;
};
/**
 * One reviewed exact-delta admission of #571's sign-out contract (TC-841): the TC-721 owner revoke
 * and the prepared-login retry. Only the root bundle grows; first-import, activation and worker
 * ceilings stay those of the #565 hardening ratchet.
 */
export type LogoutRatchet = {
  label: string;
  ruling: string;
  base: string;
  sourceCommits: string[];
  canonicalCI: { run: string; jobs: string[] };
  root: { delta: GzipSizes; ceiling: GzipSizes };
  reason: string;
};
/** Naomi's ticket-scoped root-only allowance for the compiled renewal WASM exports. */
export type Tc2872RenewalRootBudget = {
  label: string;
  ruling: string;
  base: string;
  sourceCommits: string[];
  measuredWith: string;
  root: { delta: GzipSizes; ceiling: GzipSizes };
  reason: string;
};
/**
 * One reviewed exact-delta admission of TC-1413 (js-sdk #574): typed node retry errors in sdk-services.
 * Same shape as the #565 hardening row, because the change moves the root, first-import, activation and
 * worker buckets.
 */
export type Tc1413Ratchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #578 (TC-1436): the terminal marker for
 * `disableSubDelegation`. Only the root bundle grows, so the shape is the #571 root-only row.
 */
export type Tc1436Ratchet = LogoutRatchet;
/**
 * One reviewed exact-delta admission of TC-1432 (js-sdk #580): vault etag, ifMatch and expectAad in
 * sdk-services. Same shape as the #565 hardening row, because the change moves the root, first-import,
 * activation and worker buckets.
 */
export type Tc1432Ratchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #583 (TC-1424): the share receiver's non-extractable
 * signing key. Only the root bundle grows, so the shape is the #571 root-only row.
 */
export type Tc1424Ratchet = LogoutRatchet;
/**
 * One reviewed exact-delta admission of TC-1448 (js-sdk #591): the did:pkh recipient guard for terminal
 * grants. Only the root bundle grows, so the shape is the #571 root-only row.
 */
export type Tc1448Ratchet = LogoutRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #586 (TC-1443): the sdk-core registry verdict
 * classifier. Only the root bundle grows, so the shape is the #571 root-only row.
 */
export type Tc1443Ratchet = LogoutRatchet;

/**
 * One reviewed exact-delta admission of TC-1466 (js-sdk #595): the receiver-key clock race fix. Only the root
 * bundle grows, so the shape is the #571 root-only row.
 */
export type Tc1466Ratchet = LogoutRatchet;
/**
 * One exact-delta admission of TC-1443 slice b (js-sdk #589): the opt-in fail-closed registry policy and
 * its space-creation guard. Only the root bundle grows, so the shape is the #571 root-only row.
 */
export type Tc1443bRatchet = LogoutRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #582 (TC-1428): the owner-signed artifact pin the viewer
 * verifies. Only the root bundle grows, so the shape is the #571 root-only row.
 */
export type Tc1428Ratchet = LogoutRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #600 (TC-1476): the registry-sync skip debug event. Only the
 * root bundle grows, so the shape is the #571 root-only row.
 */
export type Tc1476Ratchet = LogoutRatchet;

/**
 * One reviewed exact-delta admission of js-sdk #599 (TC-1475): automatic retry of node busy and
 * request-timeout responses in ServiceContext.fetch. Same shape as the #565 hardening row, because the
 * change moves the root, first-import, activation and worker buckets.
 */
export type Tc1475Ratchet = HardeningRatchet;
/**
 * One reviewed worker-only ceiling raise: js-sdk #606 (security dependency updates) grew the kv-storage
 * worker by 86 B, which turned the TC-858 gzip ratchet red on master.
 */
export type WorkerRatchet = {
  label: string;
  ruling: string;
  base: string;
  sourceCommits: string[];
  canonicalCI: { run: string; jobs: string[] };
  worker: { delta: number; ceiling: number };
  reason: string;
};
/** One ticket-scoped TC-2872 admission for the hashed kv-storage worker. */
export type Tc2872RenewalKvWorkerRatchet = WorkerRatchet;
/** One ticket-scoped TC-2872 admission for replica.worker.js. */
export type Tc2872RenewalReplicaWorkerRatchet = Omit<WorkerRatchet, "worker"> & {
  replicaWorker: { delta: number; ceiling: number };
};
/**
 * One cumulative reviewed exact-delta admission of the master drift since 75eb5304 (the last green
 * Replica Node run, #557). Same shape as the #565 hardening row: root and activation.cjs grew without a
 * ledger row because the kv-storage worker step aborted first and hid the Phase 1 dist step.
 */
export type MasterDriftRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of the sdk-services 3.3.1 pin (js-sdk #667): the PR-side CI build
 * measured replica.cjs first-import +1 B with no code change. Same shape as the #565 hardening row.
 */
export type Tc1789Ratchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #678 (TC-1757): web-sdk imports share-sdk's narrow web-recipient
 * entry, so the root bundle shrinks. The root ceilings are lowered to the bytes canonical CI measured on the #678
 * head; every other ceiling stays that of the sdk-services pin row. Same shape as the #565 hardening row.
 */
export type Tc1757Ratchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #686 (TC-1777): the replication wiring moved into its own module, which
 * costs a few bytes at the module boundary. The root ceilings rise to the bytes canonical CI measured on the #686
 * code head; every other ceiling stays that of the web-recipient row. Same shape as the #565 hardening row.
 */
export type Tc1777Ratchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #668 (TC-1777): requestPermissions carries expiryMs, TinyCloudWeb gains
 * hasPermissions, and the decrypt expiry check runs before the modal. #668 is not a replica-owned PR, so this is a plain
 * root row; the root ceilings rise to the bytes canonical CI measured on the #668 code head, every other ceiling stays
 * that of the replication-wiring row. Same shape as the #565 hardening row.
 */
export type Tc1777ExpiryRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #656 (TC-848): the developer request log panel. #656 is not a
 * replica-owned PR, so this is a plain root row; the root ceilings rise to the bytes canonical CI measured on the #656
 * code head, every other ceiling stays that of the expiryMs / hasPermissions row. Same shape as the #565 hardening row.
 */
export type Tc848PanelRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #681 (TC-1781): the one-hour decrypt default and secret-read coverage.
 * #681 is not a replica-owned PR, so this is a plain root row; the root ceilings rise to the bytes canonical CI measured
 * on the #681 code head, every other ceiling stays that of the developer request log panel row. Same shape as the #565
 * hardening row.
 */
export type Tc1781DecryptExpiryRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #687 (TC-1801): the non-transferable share option.
 * #687 is not a replica-owned PR, so this is a plain root row; the root ceilings rise to the bytes canonical CI measured
 * on the #687 code head, every other ceiling stays that of the one-hour decrypt default row. Same shape as the #565
 * hardening row.
 */
export type Tc1801NonTransferableShareRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #690 (TC-1807): the credential discovery default and typed error.
 * #690 is not a replica-owned PR, so this is a plain root row; the root ceilings rise to the bytes canonical CI measured
 * on the #690 code head, every other ceiling stays that of the non-transferable share option row. Same shape as the #565
 * hardening row.
 */
export type Tc1807CredentialDiscoveryRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #694 (TC-1827): the replica workers import only the KV service and its
 * ServiceContext, so the hashed kv-storage worker shrinks. The worker ceiling is lowered to the bytes canonical CI
 * measured on the #694 code head; every other ceiling stays that of the credential discovery row. Same shape as the #565
 * hardening row.
 */
export type Tc1827WorkerRatchet = HardeningRatchet;
/**
 * The first reviewed ceiling for `replica.worker.js`, the @tinycloud/replica/browser worker (TC-1827 follow-up): the
 * bytes canonical CI measured on the PR's code head, zero headroom. Same shape as the #606 worker row; here `worker`
 * is the replica worker (`MAX_REPLICA_WORKER_GZIP_BYTES`), not the kv-storage worker.
 */
export type Tc1827ReplicaWorkerRatchet = WorkerRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #693 (TC-1823): SQL and DuckDB request-size error codes.
 * #693 is not a replica-owned PR, so this is a plain root row; the root ceilings rise to the bytes canonical CI measured
 * on the #693 code head, every other ceiling stays that of the replica worker narrow-imports row. Same shape as the #565
 * hardening row.
 */
export type Tc1823SizeCodeRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta admission of js-sdk #679 (TC-712, PR-A): credential consumer core.
 * #679 is not a replica-owned PR, so this is a plain root row; the root ceilings rise to the bytes canonical CI measured
 * on the #679 code head, every other ceiling stays that of the request-size error code row. Same shape as the #565
 * hardening row.
 */
export type Tc712CredentialCoreRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta LOWERING of the root ceilings (js-sdk #707, TC-1781): decrypt grants use the standard grant
 * expiry again, in node and web. #707 is not a replica-owned PR, so this is a plain root row; the root ceilings fall to
 * the bytes canonical CI measured on the #707 code head, every other ceiling stays that of the credential consumer core
 * row. Same shape as the #565 hardening row, with negative root deltas.
 */
export type Tc1781DecryptStandardExpiryRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta RAISE of the root ceilings (js-sdk #702, TC-1855): manifest permissions that carry a limit are
 * refused on both runtime-permission paths. #702 is not a replica-owned PR, so this is a plain root row; the root ceilings
 * rise to the bytes canonical CI measured on the #702 merged head, every other ceiling stays that of the decrypt standard
 * expiry row. Same shape as the #565 hardening row.
 */
export type Tc1855ManifestLimitGuardRatchet = HardeningRatchet;
/**
 * One reviewed exact-delta RAISE of the root ceilings (js-sdk #604, TC-1488): the browser SIWE domain and URI follow the
 * page origin. #604 is not a replica-owned PR, so this is a plain root row; the root ceilings rise to the bytes canonical
 * CI measured on the #604 head, every other ceiling stays that of the manifest limit guard row. Same shape as the #565
 * hardening row.
 */
export type Tc1488SiweDomainUriRatchet = HardeningRatchet;
/**
 * One reviewed exact-byte row (js-sdk #708, TC-1737): short-link code raised the root index.cjs bytes. Same shape as the
 * #565 hardening row; the worker ceilings are carried unchanged.
 */
export type Tc1737ShortLinkLazyChunkRatchet = HardeningRatchet;
/**
 * One reviewed exact-byte row (js-sdk #721, TC-1910): the invocation signing-consistency change raised the root
 * index.cjs bytes. Same shape as the #565 hardening row; the other ceilings are carried unchanged.
 */
export type Tc1910SigningConsistencyRatchet = HardeningRatchet;
/**
 * One reviewed exact-byte row (js-sdk #731, TC-848): the settings panel launcher, host and toasts raised the root
 * bytes. Same shape as the #565 hardening row; the worker, first-import and activation ceilings are carried unchanged.
 */
export type Tc848SettingsPanelRatchet = HardeningRatchet;
/**
 * One reviewed exact-byte row (js-sdk #739, TC-2034): the named-keys CLI sign-in report raised the root
 * bytes. Same shape as the #565 hardening row; worker, first-import and activation ceilings are carried unchanged.
 */
export type Tc2034NamedKeysCliRatchet = HardeningRatchet;
/** One reviewed exact-byte row for replication syncScope (TC-2043, #742). */
export type Tc2043SyncScopeRatchet = HardeningRatchet;
/** One reviewed exact-byte row for sign-out local-copy erase (TC-1888, #728). */
export type Tc1888PurgeLocalCopyRatchet = HardeningRatchet;
/** One reviewed exact-byte row for manifest named keys (js-sdk #748, TC-1977). */
export type Tc1977ManifestKeysRatchet = HardeningRatchet;
/** One reviewed exact-byte row for panel background-read ability gating (js-sdk TC-2038). */
export type Tc2038PanelPrefetchRatchet = HardeningRatchet;
/** One reviewed exact-byte row for the owner revocation window (TC-2005, #745). */
export type Tc2005RevokeWindowRatchet = HardeningRatchet;
/** One reviewed exact-byte row for the capped replica repair backoff (TC-2096, #759); replicaWorker is the replica.worker.js ceiling. */
export type Tc2096RepairBackoffRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for the TinyCloudWeb location guard (TC-2072, #754); replicaWorker is carried at TC-2096's replica.worker.js ceiling. */
export type Tc2072LocationGuardRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for lazy replica content fetch (TC-2096, #761); replicaWorker is the replica.worker.js ceiling. */
export type Tc2096LazyContentRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for the panel delegation-list permission ask (TC-2113, #763); replicaWorker is carried at TC-2096's lazy-content replica.worker.js ceiling. */
export type Tc2113PanelGrantRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for TinyCloudWeb reading the SIWE domain without a window location (TC-2127, #764); replicaWorker is carried at TC-2113's replica.worker.js ceiling. */
export type Tc2127WindowLocationRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for signInWithOpenKey (TC-1977, #747); replicaWorker is carried at TC-2127's replica.worker.js ceiling. */
export type Tc1977OpenKeySigninRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for the iPhone panel safe-area and ui.setButtonVisible (TC-2130, #765); replicaWorker is carried at TC-1977's replica.worker.js ceiling. */
export type Tc2130PanelIphoneRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for the isAppKeyHostBound export (TC-1977, #767); replicaWorker is carried at TC-2130's replica.worker.js ceiling. */
export type Tc1977HostBindingRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for the delegations the delegate key issued (TC-2132, #766); replicaWorker is carried at TC-1977's replica.worker.js ceiling. */
export type Tc2132IssuedDelegationsRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for the exact named-key decrypt child (TC-2140, #769); replicaWorker is carried at TC-2132's replica.worker.js ceiling. */
export type Tc2140ExactKeyDelegationRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** One reviewed exact-byte row for TC-2202 recipient-agent share receive; replicaWorker is carried at TC-2140's ceiling. */
export type Tc2202AgentShareReceiveRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact current-base Home root admission; additive caps are not controlled feature attribution. */
export type Tc2205HomeFeedRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2230 root admission for signed recipients SIWE resource insertion; all other buckets are carried unchanged. */
export type Tc2230SiweRecipientsRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2192 root admission for exact Share-key runtime consent; all other buckets carry TC-2230. */
export type Tc2192ExactKeyRuntimeConsentRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2242 root admission for the wrapped-key digest helper; non-root buckets carry TC-2192. */
export type Tc2242WrappedKeyDigestRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2113 Allow ability root admission; non-root buckets carry TC-2242. */
export type Tc2113AllowAbilityRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2254 held wire path root admission; non-root buckets carry TC-2113. */
export type Tc2254HeldWireRatchet = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2281 OpenKey unconnected guard root admission; non-root buckets carry TC-2254. */
export type Tc2281OpenKeyUnconnectedGuard = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2242 path-bound shares root admission; non-root buckets carry TC-2281. */
export type Tc2242PathBoundShares = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2276 signed expiry root admission; non-root buckets carry TC-2242. */
export type Tc2276SignedExpiry = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2272 technical expiry limits root admission; non-root buckets carry TC-2276. */
export type Tc2276TechnicalLimits = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2418 abort-listener cleanup admission (root, replica workers, first import, activation); the ceilings of the rows it follows carry where a bucket stays inside them. */
export type Tc2418AbortListenerCleanup = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2379 sign-out fence root admission; non-root buckets carry TC-2418. */
export type Tc2379SignOutFence = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2380 space hosting root admission; non-root buckets carry TC-2379. */
export type Tc2380SpaceHosting = HardeningRatchet & { replicaWorker: { delta: number; ceiling: number } };
/** Exact TC-2380 Q2 one-click root admission; non-root buckets carry TC-2380 space hosting. */
export type Tc2380Q2OneClick = Tc2380SpaceHosting;
/** Exact TC-2481 worker-only admission; all other ceilings carry TC-2380 Q2 unchanged. */
export type Tc2481RegistryFreshness = Tc2380Q2OneClick;
/** Exact root and first-import admission; activation and workers carry TC-2481 unchanged. */
export type Tc2481WebRouting = Tc2481RegistryFreshness;
export type Ledger = {
  allowance: GzipSizes;
  entries: LedgerEntry[];
  phase2Ratchet?: Phase2Ratchet;
  fixRequiredRatchet?: FixRequiredRatchet;
  canonicalToolchainCorrection?: CiToolchainCorrection;
  masterMergeResolution?: MasterMergeResolution;
  hardeningRatchet?: HardeningRatchet;
  logoutRatchet?: LogoutRatchet;
  tc1413Ratchet?: Tc1413Ratchet;
  tc1436Ratchet?: Tc1436Ratchet;
  tc1432Ratchet?: Tc1432Ratchet;
  tc1424Ratchet?: Tc1424Ratchet;
  tc1448Ratchet?: Tc1448Ratchet;
  tc1443Ratchet?: Tc1443Ratchet;
  tc1466Ratchet?: Tc1466Ratchet;
  tc1443bRatchet?: Tc1443bRatchet;
  tc1428Ratchet?: Tc1428Ratchet;
  tc1476Ratchet?: Tc1476Ratchet;
  tc1475Ratchet?: Tc1475Ratchet;
  tc606WorkerRatchet?: WorkerRatchet;
  masterDriftRatchet?: MasterDriftRatchet;
  tc1789Ratchet?: Tc1789Ratchet;
  tc1757Ratchet?: Tc1757Ratchet;
  tc1777Ratchet?: Tc1777Ratchet;
  tc1777ExpiryRatchet?: Tc1777ExpiryRatchet;
  tc848PanelRatchet?: Tc848PanelRatchet;
  tc1781DecryptExpiryRatchet?: Tc1781DecryptExpiryRatchet;
  tc1801NonTransferableShareRatchet?: Tc1801NonTransferableShareRatchet;
  tc1807CredentialDiscoveryRatchet?: Tc1807CredentialDiscoveryRatchet;
  tc1827WorkerRatchet?: Tc1827WorkerRatchet;
  tc1827ReplicaWorkerRatchet?: Tc1827ReplicaWorkerRatchet;
  tc1823SizeCodeRatchet?: Tc1823SizeCodeRatchet;
  tc712CredentialCoreRatchet?: Tc712CredentialCoreRatchet;
  tc1781DecryptStandardExpiryRatchet?: Tc1781DecryptStandardExpiryRatchet;
  tc1855ManifestLimitGuardRatchet?: Tc1855ManifestLimitGuardRatchet;
  tc1488SiweDomainUriRatchet?: Tc1488SiweDomainUriRatchet;
  tc1737ShortLinkLazyChunkRatchet?: Tc1737ShortLinkLazyChunkRatchet;
  tc1910SigningConsistencyRatchet?: Tc1910SigningConsistencyRatchet;
  tc848SettingsPanelRatchet?: Tc848SettingsPanelRatchet;
  tc2034NamedKeysCliRatchet?: Tc2034NamedKeysCliRatchet;
  tc2043SyncScopeRatchet?: Tc2043SyncScopeRatchet;
  tc1888PurgeLocalCopyRatchet?: Tc1888PurgeLocalCopyRatchet;
  tc1977ManifestKeysRatchet?: Tc1977ManifestKeysRatchet;
  tc2038PanelPrefetchRatchet?: Tc2038PanelPrefetchRatchet;
  tc2005RevokeWindowRatchet?: Tc2005RevokeWindowRatchet;
  tc2096RepairBackoffRatchet?: Tc2096RepairBackoffRatchet;
  tc2072LocationGuardRatchet?: Tc2072LocationGuardRatchet;
  tc2096LazyContentRatchet?: Tc2096LazyContentRatchet;
  tc2113PanelGrantRatchet?: Tc2113PanelGrantRatchet;
  tc2127WindowLocationRatchet?: Tc2127WindowLocationRatchet;
  tc1977OpenKeySigninRatchet?: Tc1977OpenKeySigninRatchet;
  tc2130PanelIphoneRatchet?: Tc2130PanelIphoneRatchet;
  tc1977HostBindingRatchet?: Tc1977HostBindingRatchet;
  tc2132IssuedDelegationsRatchet?: Tc2132IssuedDelegationsRatchet;
  tc2140ExactKeyDelegationRatchet?: Tc2140ExactKeyDelegationRatchet;
  tc2202AgentShareReceiveRatchet?: Tc2202AgentShareReceiveRatchet;
  tc2205HomeFeedRatchet?: Tc2205HomeFeedRatchet;
  tc2230SiweRecipientsRatchet?: Tc2230SiweRecipientsRatchet;
  tc2192ExactKeyRuntimeConsentRatchet?: Tc2192ExactKeyRuntimeConsentRatchet;
  tc2242WrappedKeyDigestRatchet?: Tc2242WrappedKeyDigestRatchet;
  tc2113AllowAbilityRatchet?: Tc2113AllowAbilityRatchet;
  tc2254HeldWireRatchet?: Tc2254HeldWireRatchet;
  tc2281OpenKeyUnconnectedGuard?: Tc2281OpenKeyUnconnectedGuard;
  tc2242PathBoundShares?: Tc2242PathBoundShares;
  tc2276SignedExpiry?: Tc2276SignedExpiry;
  tc2276TechnicalLimits?: Tc2276TechnicalLimits;
  tc2418AbortListenerCleanup?: Tc2418AbortListenerCleanup;
  tc2379SignOutFence?: Tc2379SignOutFence;
  tc2380SpaceHosting?: Tc2380SpaceHosting;
  tc2380Q2OneClick?: Tc2380Q2OneClick;
  tc2481RegistryFreshness?: Tc2481RegistryFreshness;
  tc2481WebRouting?: Tc2481WebRouting;
  tc2481ColdDeviceRefusal?: LogoutRatchet;
  tc2481OfflineReplicaTransport?: Tc2481RegistryFreshness;
  tc2582PublicSessionKey?: LogoutRatchet;
  tc2281OpenKeyConnectedKeyId?: LogoutRatchet;
  tc2594ResourceTransport?: LogoutRatchet;
  tc2657RegistryPublication?: LogoutRatchet;
  tc2518KeyWrap?: LogoutRatchet;
  tc2687PublishedSignIn?: LogoutRatchet;
  tc2691HostExpiryWorker?: WorkerRatchet;
  tc2691HostExpiryReplicaWorker?: Omit<WorkerRatchet, "worker"> & { replicaWorker: { delta: number; ceiling: number } };
  tc2691HostExpiry?: LogoutRatchet;
  tc2773LazyRestoreRoot?: LogoutRatchet;
  tc2234InvitationPolicyRoot?: LogoutRatchet;
  tc2872RenewalRoot?: Tc2872RenewalRootBudget;
  tc2872RenewalKvWorker?: Tc2872RenewalKvWorkerRatchet;
  tc2872RenewalReplicaWorker?: Tc2872RenewalReplicaWorkerRatchet;
  tc2904OwnerDirectProofRoot?: Tc2872RenewalRootBudget;
  tc2924NodeAliasesRoot?: Tc2872RenewalRootBudget;
  tc2934RequestedAccountRoot?: LogoutRatchet;
  tc2936RestoreCommitRoot?: LogoutRatchet;
  tc2931BootstrapScope?: LogoutRatchet & { worker: { delta: number; ceiling: number }; replicaWorker: { delta: number; ceiling: number } };
  tc2923EncryptionTeeOriginRoot?: LogoutRatchet;
  tc2949PanelChunkRecoveryRoot?: LogoutRatchet;
  tc2970RegistryVerdictCacheRoot?: LogoutRatchet;
  tc2913OpenKeyContinuationRoot?: LogoutRatchet;
  tc2987RegistryAbsentReadsRoot?: LogoutRatchet;
  tc2937SharePlacementRoot?: LogoutRatchet;
  tc3030FirstPartyOriginsRoot?: LogoutRatchet;
  tc3076ChildExpiryRoot?: LogoutRatchet;
  tc3168V1DefaultNodeRoot?: LogoutRatchet;
  tc3172DelegateNotBeforeRoot?: LogoutRatchet;
  tc3194NativeShareLinksRoot?: LogoutRatchet;
  tc3243SdkOwnsBusyRetryRoot?: LogoutRatchet;
  tc3285SecretTypesRoot?: LogoutRatchet;
  tc3286ShareNoDelegationActionsRoot?: LogoutRatchet;
  tc2944VaultPathClassifierRoot?: LogoutRatchet;
  tc3448OnBehalfPromptRoot?: LogoutRatchet;
  tc2490OneApprovalRoot?: LogoutRatchet;
  tc3661ShareLinkHostRoot?: LogoutRatchet;
  tc3522LeaseAskRoot?: LogoutRatchet;
  tc3443GenericManifestRoot?: LogoutRatchet;
  tc3688AccountIndexGuardRoot?: LogoutRatchet;
  tc3443SessionRetireRoot?: LogoutRatchet & { worker: { delta: number; ceiling: number }; replicaWorker: { delta: number; ceiling: number } };
  tc3443PortFolderRoot?: LogoutRatchet;
  tc3704OpenKeyPromptRoot?: LogoutRatchet;
  tc3731ManifestOwnerRoot?: LogoutRatchet;
  tc3443AppIdLineBreakRoot?: LogoutRatchet;
  tc3549KeptApprovalsRoot?: LogoutRatchet;
  tc3617HostedMcpLeaseRoot?: LogoutRatchet;
  tc3947ReplicaRevokeRoot?: LogoutRatchet & { worker: { delta: number; ceiling: number }; replicaWorker: { delta: number; ceiling: number } };
  tc3801NamedKeysRoot?: LogoutRatchet;
  tc3969SecretKeyCoverageRoot?: LogoutRatchet;
  tc3823BotHistoryKeyRoot?: LogoutRatchet;
  tc3802SecretKeyCapRoot?: LogoutRatchet;
  tc3862ExplorerOriginRoot?: LogoutRatchet;
  tc3522InvocationRefusalRoot?: LogoutRatchet;
  tc3810ReaderRoot?: LogoutRatchet;
  tc3975NamedKeyWarningRoot?: LogoutRatchet;
  tc4082HostedOwnerRoot?: LogoutRatchet;
  tc3891OwnerRegistryRecordRoot?: LogoutRatchet;
  tc4222PermissionLineRoot?: LogoutRatchet;
  tc4322ReservedKeyRoot?: LogoutRatchet;
  tc4329ActivationCauseRoot?: LogoutRatchet;
  tc4344OpenKeyAccountSetupRoot?: LogoutRatchet;
  tc4344HostedOwnerSetupOfferRoot?: LogoutRatchet;
  tc3891OwnerRegistryRepairRoot?: LogoutRatchet;
  tc4343OpenKeySkipModalRoot?: LogoutRatchet;
  tc3617AcceptedInvocationRoot?: LogoutRatchet;
  tc3628ClearOwnerRegistryRecordRoot?: LogoutRatchet;
  tc3522InvocationRefusalKvWorker?: WorkerRatchet;
  tc3522InvocationRefusalReplicaWorker?: Omit<WorkerRatchet, "worker"> & { replicaWorker: { delta: number; ceiling: number } };
  tc4650BootstrapSpacesKvWorker?: WorkerRatchet;
  tc2773LazyRestoreReplicaWorker?: Omit<WorkerRatchet, "worker"> & { replicaWorker: { delta: number; ceiling: number } };
};

const formats = ["index.mjs", "index.cjs"] as const;
export const approvedPhase2 = {
  label: "TC-858 Phase 2 (#548 stack): security fences + required sync paths, approved by Naomi 2026-10-16",
  base: "9891ed9dddc19a57198ed156804948e04d8ea025",
  toolchain: "Bun 1.3.14; replica-e2e Node size job Rust 1.99.0; production webpack; gzip -9 -c",
  baseline: { "index.mjs": 1460603, "index.cjs": 1390460 },
  delta: { "index.mjs": 1322, "index.cjs": 1205 },
  ceiling: { "index.mjs": 1461925, "index.cjs": 1391665 },
} as const;

export const approvedFixRequiredRatchet: FixRequiredRatchet = {
  label: "TC-858 Phase 2 reviewed correctness fixes: copied-proof restore, gated observation, durable denial event, GRANT_REVOKED",
  measuredAt: "ddc032caef81a2177e7f9c30a6a28a8f593a4580",
  toolchain: approvedPhase2.toolchain,
  priorRoot: { "index.mjs": 1461925, "index.cjs": 1391665 },
  rootCeiling: { "index.mjs": 1462034, "index.cjs": 1391799 },
  priorFirstImport: { "replica.mjs": 51201, "replica.cjs": 66132 },
  firstImportCeiling: { "replica.mjs": 51785, "replica.cjs": 66995 },
  groupedMarginals: [
    {
      from: "ce52494d0cb1ea236578bc6b709e9e6e016f8c78",
      to: "18e9f58983727c63c8ad1bab0378e6c3248bbfa3",
      root: { "index.mjs": 180, "index.cjs": 157 },
      firstImport: { "replica.mjs": 1155, "replica.cjs": 1197 },
      reason: "Copied-proof restore refusal, scoped gated network-read events, S3 durable-denial event; TC-1208 synchronous sign-out and session-attempt fences preserved.",
    },
    {
      from: "18e9f58983727c63c8ad1bab0378e6c3248bbfa3",
      to: "ddc032caef81a2177e7f9c30a6a28a8f593a4580",
      root: { "index.mjs": -71, "index.cjs": -23 },
      firstImport: { "replica.mjs": -571, "replica.cjs": -334 },
      reason: "Refused-admission observer physically deferred, existing runtime unbind reused, S3 sign-out event kept in loaded authority; no security or network semantics removed.",
    },
  ],
  s4Marginal: "S4 GRANT_REVOKED network-read projection from 28addd98 integrated as d3930dee; standalone gzip marginal was not isolated and grouped measurements are nonadditive.",
};
/** Approved shipped code is unchanged; only GitHub size-job bytes set ceilings. */
export const approvedCiToolchainCorrection: CiToolchainCorrection = {
  label: "TC-858 #548 canonical CI toolchain measurement correction, zero headroom",
  approvedSource: "ddc032caef81a2177e7f9c30a6a28a8f593a4580",
  policyOnlyThrough: "2acd4ac57697333ebe780bc69a54e9586e164998",
  ciRun: "38971529166",
  ciJob: "117210798521",
  ciSecondJob: "117210798348",
  ciRunUrl: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/38971529166",
  ciJobUrls: [
    "https://github.com/TinyCloudLabs/js-sdk/actions/runs/38971529166/job/117210798521",
    "https://github.com/TinyCloudLabs/js-sdk/actions/runs/38971529166/job/117210798348",
  ],
  toolchain: { bun: "1.3.14", rustc: "1.99.0" },
  historical: {
    master: { "index.mjs": 1460603, "index.cjs": 1390460 },
    approvedDelta: { "index.mjs": 1431, "index.cjs": 1339 },
    rootCeiling: { "index.mjs": 1462034, "index.cjs": 1391799 },
    firstImportCeiling: { "replica.mjs": 51785, "replica.cjs": 66995 },
    activation: { "activation.mjs": 23071, "activation.cjs": 24650 },
  },
  priorNoncanonical: {
    master: { "index.mjs": 1462685, "index.cjs": 1393687 },
    rootCeiling: { "index.mjs": 1464189, "index.cjs": 1395035 },
    firstImportCeiling: { "replica.mjs": 51786, "replica.cjs": 66995 },
    activationCeiling: { "activation.mjs": 23073, "activation.cjs": 24653 },
  },
  measured: {
    master: { "index.mjs": 1462590, "index.cjs": 1393500 },
    delta: { "index.mjs": 1512, "index.cjs": 1369 },
    rootCeiling: { "index.mjs": 1464102, "index.cjs": 1394869 },
    firstImportCeiling: { "replica.mjs": 51785, "replica.cjs": 66995 },
    activationCeiling: { "activation.mjs": 23071, "activation.cjs": 24650 },
  },
  reason: "GitHub replica-e2e Node size jobs 117210798521 and 117210798348 in run 38971529166 independently measured the same master9891 and #548 e5b080d5 build under CI Bun 1.3.14 and rustc 1.99.0. Local rebuilds, including the previous 1462685/1393687 master baseline, are non-canonical smoke tests. The GitHub candidate sets stricter zero-headroom root and first-import ceilings without changing shipped source or historical rows.",
};

/** Only these five reviewed blobs may differ from the trusted master artifact inputs. */
export const approvedMasterMergeResolution: MasterMergeResolution = {
  label: "TC-858 #548 merged #564 shared SQLite handle and stamped replica inputs",
  mergedHead: "57b4a0d6a417cd3fbd439675ffbdf3f427545606",
  masterBase: "6e42699b0b269eb45b7f022c0ecb1b2db3bcf882",
  rulings: [
    "Naomi TC-858: store.ts union of #564 shared verified SQLite handle and #548 stamped store with the S1 typed read-section guard from 8f123f98",
    "Naomi TC-858: derived lockfile for the #548 replica dependency over master 6e42699b",
    "Naomi TC-858: approved #548 Node/replica manifests with master beta release versions",
  ],
  regeneration: "Bun 1.3.14: start with master 6e42699b bun.lock, add @tinycloud/replica 0.2.4-beta.3 to the web-sdk manifest, run bun install and bun install --frozen-lockfile; the lock differs from master only by that dependency.",
  measuredPaths: {
    "packages/replica/src/sqlite/store.ts": "cb52d5b6db9ae2beaa15eb8e4977c7d7f8ff4791",
    "packages/web-sdk/package.json": "fc1a715e656d12f6684a6548ba7bba65157173cb",
    "bun.lock": "f8458c1b94b27b851c85c4169df337bd7ff4c3a2",
    "packages/node-sdk/package.json": "25f43cee5185b08b1454bc059a352e194f40edf7",
    "packages/replica/package.json": "88c7e5ea075fc358214e5803831056cc58749a31",
  },
  attribution: {
    "packages/node-sdk/package.json": "approved #548 content (ddc032ca) plus master release version strings only: Node 3.2.6-beta.4 to 3.2.6-beta.6 and @tinycloud/replica 0.2.4-beta.1 to 0.2.4-beta.3.",
    "packages/replica/package.json": "approved #548 content (ddc032ca) plus master release version strings only: replica 0.2.4-beta.1 to 0.2.4-beta.3.",
  },
};

/**
 * Naomi's TC-858 ruling: the fix-before-stable hardening (#565) is admitted at exactly the bytes
 * GitHub measured, after cuts, with no headroom. Every ceiling equals the canonical current value.
 */
export const approvedHardeningRatchet: HardeningRatchet = {
  label: "TC-858 #565 fix-before-stable hardening (L1, L2, I1 and correctness P2s), exact canonical delta",
  ruling: "Naomi TC-858 size ruling for skgbafa/tc-858-l1-l2-i1-hardening: cuts first, remainder by one reviewed exact-delta row at canonical CI bytes",
  base: "31428720ce89be09cda7504f62709f6710e231b7",
  sourceCommits: [
    "afea5442a5d7bf99a447d44d027a5598795b5b4c",
    "6a384842ffa00c05d4c735272946394687d00396",
    "f5bbd4b905dc3984d5bb1075389976ddabdd541b",
    "89b82fc2d016bd50e48c3a809258ee827f76788d",
    "907e519acacdf4d2f263d50a69c8f8e0e8ff921d",
    "ad08b6252847ef047cbe542d3e33108f55ad26dc",
    "3bf25d63f11e75f243255c8c9c13f5df8a8a5a6d",
    "c9e79f2fd8009ea1b71efdbe7cbb9706af5268cc",
    "afa47f2102d1250c82f71b2df9155d601bc03a5b",
    "3b0b360cd114ded742b890b7b111695fe7a81b0b",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39023273615",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39023273615/job/117369172858",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39023273615/job/117369172785",
    ],
  },
  root: {
    delta: { "index.mjs": 20, "index.cjs": 11 },
    ceiling: { "index.mjs": 1464122, "index.cjs": 1394880 },
  },
  firstImport: {
    delta: { "replica.mjs": 134, "replica.cjs": 129 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67138 },
  },
  activation: {
    delta: { "activation.mjs": 4, "activation.cjs": 5 },
    ceiling: { "activation.mjs": 23075, "activation.cjs": 24655 },
  },
  worker: { delta: 7, ceiling: 820108 },
  reason: "Security L1/L2/I1 and correctness P2 fixes required before stable, plus the round-2 correctness fix for a startup recovery that finishes after its bound. Cuts applied first: the worker start-up report uses reportError (local worker +34 to +7, no client or protocol change); the startup wait reuses the shared bounded helper (local -25/-24); the recovery re-check has no safe smaller bound. Root +20/+11 carries L2's frozen registration copy; first-import +134/+129 carries L2's frozen plugin, the bounded recovery re-check and the single-flight late-startup re-admission; activation +4/+5 is measured with no activation-source change after the cut and is not attributed to one commit. Both jobs of run 39023273615 measured identical absolute bytes in every bucket; the gated artifact is unchanged.",
};

/**
 * Naomi's TC-858 ruling for #571 (TC-841): the sign-out contract is admitted at exactly the bytes GitHub
 * measured, after cuts, with no headroom. Only the root bundle grows; the other ceilings stay #565's.
 */
export const approvedLogoutRatchet: LogoutRatchet = {
  label: "TC-858 #571 sign-out contract (TC-721 owner revoke, prepared-login retry), exact canonical delta",
  ruling: "Naomi TC-858 size ruling for #571: cuts first, remainder by one reviewed exact-delta row at canonical CI bytes",
  base: "d2b54705ae644bb461231feaf46af74bda4b9206",
  sourceCommits: [
    "4c4e3f202ec292d580c9591941feb300e446fdb0",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39054822172",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39054822172/job/117460537751",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39054822172/job/117460537489",
    ],
  },
  root: {
    delta: { "index.mjs": 268, "index.cjs": 193 },
    ceiling: { "index.mjs": 1464390, "index.cjs": 1395073 },
  },
  reason: "Owner-signed direct revoke in DelegationManager (TC-721; +119/+100 locally) and the prepared-login retry in signInWithOpenKey (+115/+89 locally) are the feature. Cuts applied first: the retry loop is one loop and the signOwnerRevocation schema entry is z.custom, together -12/-28 against the first CI measurement of +280/+221; a shared revoke tail would change what the entry carries when authorityCid is undefined and was not taken. The registry-coverage guard and session-field resets are +23/+12 locally. Run 39054822172 measured identical absolute bytes in both jobs against merge base d2b54705. First-import, activation and worker are unchanged (replica.mjs -1 is a measured reduction, not a new allowance).",
};

/**
 * Naomi's ruling for TC-1413 (js-sdk #574): the typed node retry errors in sdk-services are admitted at
 * exactly the bytes GitHub measured, after cuts, with no headroom. sdk-services reaches the root bundle,
 * the kv-storage worker and the optional first-import and activation buckets, so each moves by its
 * measured delta from the #571 / #565 ceilings. Her scope: "no unrelated loosening", not a refusal of the
 * bytes this change causes.
 */
export const approvedTc1413Ratchet: Tc1413Ratchet = {
  label: "TC-1413 typed node retry errors (NODE_BUSY, REQUEST_TIMEOUT, OUTCOME_UNKNOWN), exact canonical delta",
  ruling: "Naomi TC-1413 size ruling: one reviewed exact-delta row at canonical CI bytes; worker, root, first-import and activation only, no unrelated loosening",
  base: "3ae17bfcd5ce61742ad120bcca906c63e10dff73",
  sourceCommits: [
    "20c29611404d3b9fdc90efcd18b0f1f40764d51d",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39099093175",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39099093175/job/117591478490",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39099093175/job/117591478566",
    ],
  },
  root: {
    delta: { "index.mjs": 278, "index.cjs": 302 },
    ceiling: { "index.mjs": 1464668, "index.cjs": 1395375 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 1 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67139 },
  },
  activation: {
    delta: { "activation.mjs": 30, "activation.cjs": 28 },
    ceiling: { "activation.mjs": 23105, "activation.cjs": 24683 },
  },
  worker: { delta: 827, ceiling: 820935 },
  reason: "One shared classifier (nodeRetryError in sdk-services/src/errors.ts) maps the node's 503 sql_busy / unavailable_retryable / request_timeout and 500 outcome_unknown to NODE_BUSY, REQUEST_TIMEOUT and OUTCOME_UNKNOWN for SQL, DuckDB and KV get/head/list/put/delete, replacing the 503-as-KV_CONFLICT mapping. Cuts applied first: Retry-After is read as whole seconds only (no HTTP-date parsing), one message string per error site is shared with the classifier, and the CLI messages live in the CLI only. The first CI measurement on 90bc0ae7 was worker +946, and the two cuts took it to +827. The review then required mapping the new codes in their consumers (ShareRecipientClient.redactedCode and the operations KV and personal-record failure mappers, which also dropped the dead KV_CONFLICT paths); that moved only the root, by +27/+28, so the final source is 20c29611 with root +278/+302. Run 39099093175 measured identical absolute bytes in both jobs against merge base 3ae17bfc; the worker's 820,935 and the optional deltas are unchanged from run 39095938793. No replica-owned file changed; the growth is sdk-services and sdk-core code bundled into each artifact.",
};

/**
 * Naomi's ruling for TC-1436 (js-sdk #578): after a real shrink, the terminal marker is admitted at
 * exactly the bytes GitHub measured, root only, with no headroom. If #580 lands first, #578
 * re-measures against the new base and replaces this row before it merges.
 */
export const approvedTc1436Ratchet: Tc1436Ratchet = {
  label: "TC-1436 #578 terminal marker for disableSubDelegation, exact canonical delta",
  ruling: "Naomi TC-1436 size ruling for #578: a real shrink first, remainder by the PR's own exact-delta row at canonical CI bytes; whichever of #578 and #580 lands second re-measures against the new base and updates its own row",
  base: "7e10709c280596db0118a8fb04e7ffcd9bbe7212",
  sourceCommits: [
    "d8e72fb90f2b8fd645fdcb24ac9249a9cb95f42d",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39134326448",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39134326448/job/117695648893",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39134326448/job/117695649068",
    ],
  },
  root: {
    delta: { "index.mjs": 1327, "index.cjs": 344 },
    ceiling: { "index.mjs": 1465995, "index.cjs": 1395719 },
  },
  reason: "disableSubDelegation now emits the node's terminal UCAN fact: markDelegationTerminal in sdk-core re-signs the WASM-built session-key token with the fact after checking the key is its issuer, and TinyCloudNode wires it through the WASM wrapper and refuses the flag on wallet-signed paths. TinyCloudNode is part of the web bundle, so the feature cannot leave the root. Cuts applied first: one marker call inside createDelegationWrapper instead of one per path, a 54-character error string instead of 176, and the issuer check replacing a separate public-key check; CI went from +1349/+363 on f97d73d9 to +1327/+344 on d8e72fb9. Not taken: a lazy import, because the web build pins LimitChunkCountPlugin({ maxChunks: 1 }) and would inline it; a browser stub, because web-sdk callers would lose the marker. Local ablation (Bun 1.3.14, gzip -9): helper +225/+298, wiring +183/+114. Both jobs of run 39134326448 measured identical absolute bytes against merge base 7e10709c. First import, activation, gated and the worker are unchanged.",
};

/**
 * TC-1432 (js-sdk #580): the vault's `VaultEntry.etag`, `VaultPutOptions.ifMatch` and opt-in
 * `VaultGetOptions.expectAad` are admitted at exactly the bytes GitHub measured, after a real shrink
 * attempt, with no headroom. sdk-services is bundled into the root, the kv-storage worker and the
 * optional first-import and activation buckets, so each moves by its measured delta. The row sits on
 * top of the TC-1436 root ceilings (#578 landed first) and the TC-1413 caps for the other buckets.
 */
export const approvedTc1432Ratchet: Tc1432Ratchet = {
  label: "TC-1432 vault etag, ifMatch and opt-in expectAad, exact canonical delta",
  ruling: "Naomi size ruling: after a real shrink attempt, one PR-owned exact-delta row at canonical CI bytes; worker, root, first-import and activation only, no unrelated loosening",
  base: "129c793544b69b3b956c1c3258e64d1e6efd45fa",
  sourceCommits: [
    "83c9d75abbd8910a9920fb3162872a78e5d3cbc8",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39144311690",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39144311690/job/117724927147",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39144311690/job/117724927262",
    ],
  },
  root: {
    delta: { "index.mjs": 913, "index.cjs": 872 },
    ceiling: { "index.mjs": 1466908, "index.cjs": 1396591 },
  },
  firstImport: {
    delta: { "replica.mjs": 1, "replica.cjs": -1 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67138 },
  },
  activation: {
    delta: { "activation.mjs": 1, "activation.cjs": 2 },
    ceiling: { "activation.mjs": 23106, "activation.cjs": 24685 },
  },
  worker: { delta: 1109, ceiling: 822044 },
  reason: "Vault compare-and-swap and opt-in address binding in sdk-services (DataVaultService, vault types; one node-sdk mapping line): VaultEntry.etag, VaultPutOptions.ifMatch with distinct ETAG_MISMATCH / INVALID_ETAG / OUTCOME_UNKNOWN / NODE_BUSY codes, and VaultGetOptions.expectAad. sdk-services is bundled whole into the root, the kv-storage worker and the optional buckets, and the worker keeps DataVaultService through the sdk-services barrel, so any vault code is charged there. Real shrink attempts first, same-toolchain local worker gzip (Bun 1.4.3), master 819,007: the first candidate was +870 (CI +851); the review fixes (shape check before the AAD check, explicit expectAad refusals, gateway statuses as OUTCOME_UNKNOWN, the weak-etag message) took it to +1,209; folding the new default messages into the existing message-required case changed nothing (+1,249, strings gzip away); merging the shape check and the AAD check into one helper with the decrypt's own base64 decoder cut it to +1,119 (CI +1,109); importing the worker's KVService through the /kv subpath instead measured 837,823 B against the 820,256 B candidate (+17,567, it duplicates KVService) and still contains DataVaultService, so it was reverted; the vault methods are synchronous parts of one service class, so a lazy import is not possible. #578 (TC-1436) landed first, so this row was re-measured against master 129c7935 and sits on top of the TC-1436 root ceilings. Canonical CI run 39144311690 (head 83c9d75a, the merge of that master into source 490cd947 plus a policy placeholder) measured identical absolute bytes in both jobs against merge base 129c7935: root 1,466,908 / 1,396,591 B (+913 / +872 over the TC-1436 ceilings), first import 51,925 / 67,138 B (+1 / -1), activation 23,106 / 24,685 B (+1 / +2) and the worker 822,044 B (+1,109 over the TC-1413 ceiling). Whichever PR lands after this one re-measures against the new base and updates its own row.",
};

/**
 * Naomi's standing size rule applied to TC-1424 (js-sdk #583): after a real shrink, the receiver key
 * custody is admitted at exactly the bytes GitHub measured, root only, with no headroom. #578 and #580
 * landed first, so this row is measured against the base that includes the TC-1432 row.
 */
export const approvedTc1424Ratchet: Tc1424Ratchet = {
  label: "TC-1424 #583 non-extractable share receiver key, exact canonical delta",
  ruling: "Naomi's standing size rule for TC-1424 #583: a real shrink first, remainder by the PR's own exact-delta row at canonical CI bytes; whichever of #578, #580 and #583 lands later re-measures against the new base and updates its own row",
  base: "1d7b78fd03b0634cba823babf6e5ac2a0fec1866",
  sourceCommits: [
    "d1e4c3d32112a0f49a005597be65a73f2694c5f6",
    "7672d834cdd67722bf82aa7b48a0c4f6ddce1418",
    "55145dbb4583995fa8bc837a8bf1793b44751abb",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39150995159",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39150995159/job/117744439615",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39150995159/job/117744439649",
    ],
  },
  root: {
    delta: { "index.mjs": 1673, "index.cjs": 1286 },
    ceiling: { "index.mjs": 1468581, "index.cjs": 1397877 },
  },
  reason: "Accountless share receivers sign with a non-extractable WebCrypto Ed25519 key whose handle is kept in IndexedDB: record validation, a multi-tab add race, compare-and-delete of stale records, removal of the earlier session-storage record, memory-only fallbacks with page-memory credentials, a page-memory fallback where session storage is blocked, sessions that stop signing at expiry or forget, and forget. The receiver is part of the web bundle, so it cannot leave the root. Ed25519 is not new bytes: @noble/curves/ed25519 was already bundled once through sdk-core and share-envelope and still is. Cuts applied first: no transaction timeout wrapper and no per-request promise helper (one transaction-completion promise instead); the local measurement went from +1499/+1265 to +1383/+1171, and CI measured +1382/+1225 on d1e4c3d3. The review fixes on 7672d834 (expiry and forget in sign, compare-and-delete, the blocked-storage fallback, credential storage chosen by the session) took CI to +1677/+1456 against 7e10709c, and +1677/+1444 against 129c7935 after #578. After #580 landed, the merge 55145dbb measured +1673/+1286 against 1d7b78fd in both Replica jobs, which this row admits; first import, activation, gated and the worker are unchanged. Not taken: a lazy import, because the web build pins LimitChunkCountPlugin({ maxChunks: 1 }) and would inline it; dropping forget, multi-tab handling, stored-record validation or the review fixes.",
};

/**
 * TC-1448 (js-sdk #591): the guard that refuses `disableSubDelegation: true` for a `did:pkh` recipient is
 * admitted at exactly the bytes GitHub measured, root only, after a real shrink attempt, with no headroom.
 * The row sits on top of the TC-1424 root ceilings (#583 landed first).
 */
export const approvedTc1448Ratchet: Tc1448Ratchet = {
  label: "TC-1448 #591 terminal-grant did:pkh recipient guard, exact canonical delta",
  ruling: "Naomi size ruling: a real shrink first, remainder by the PR's own exact-delta row at canonical CI bytes; rows chain after the latest on master",
  base: "1c89b697bb37fdf5e318e533cfc96fe927b22997",
  sourceCommits: [
    "18b6c9fa8c64beef0580f26d35443c29ba476d33",
    "b8d133791ab508f9471e1510abc3055116cd933a",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39159867318",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39159867318/job/117770714269",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39159867318/job/117770714211",
    ],
  },
  root: {
    delta: { "index.mjs": 44, "index.cjs": 33 },
    ceiling: { "index.mjs": 1468625, "index.cjs": 1397910 },
  },
  reason: "delegateTo, and so createDelegation and space.delegations.create, throw for disableSubDelegation: true with a did:pkh recipient, because the node refuses a wallet-mode useDelegation of a terminal parent. Shrink attempts first (same-toolchain local gzip, Bun 1.4.3, master 1d7b78fd): the first candidate added a separate 100-character error string, +74 / +55; reusing the existing TERMINAL_DELEGATION_REQUIRES_SESSION_KEY constant for the new refusal (its text now also names the did:key rule and keeps its old prefix) and one shared throw took it to +49 / +58 locally, +41 / +31 on canonical CI against the TC-1432 base. What remains is the did:pkh prefix check and the longer shared message. A lazy import would be inlined by the single-chunk root build, and the check has to run in the web root because TinyCloudWeb.createDelegation forwards to delegateTo. Re-measured after #583 (TC-1424) landed: canonical CI run 39159867318 (head b8d13379, the merge of master 1c89b697 into the PR branch; source unchanged since 18b6c9fa) measured identical absolute bytes in both jobs: root 1,468,625 / 1,397,910 B (+44 / +33 over the TC-1424 ceilings). Whichever PR lands after this one re-measures against the new base and updates its own row.",
};

/**
 * TC-1443 (js-sdk #586), following #578's pattern: after a real shrink, the registry verdict
 * classifier is admitted with no headroom. Naomi approved the row as a delta over whatever base it
 * merges onto (+2,368 / +61 gzip, +/-50 B). The ceilings are the CI-measured bytes of the PR on its
 * base, recorded once the measured delta is inside that band. The row chains after the latest row
 * on master (TC-1448, #591). If another root-growing PR lands first, #586 re-measures against the
 * new base and replaces this row.
 */
export const approvedTc1443Ratchet: Tc1443Ratchet = {
  label: "TC-1443 #586 sdk-core registry verdict classifier, exact canonical delta",
  ruling: "TC-1443 size row for #586, approved by Naomi as a delta (+2,368/+61 gzip, ±50 B), 2026-10-18; re-measured on 70304c3d, following the TC-1436 (#578) size ruling pattern: a real shrink first, remainder by the PR's own exact-delta row at canonical CI bytes",
  base: "70304c3de12a8a3db323cf1271fc58698a9096b3",
  sourceCommits: [
    "72ba295cc0760e88a035f4d8fef488d8fb5c0556",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39166751086",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39166751086/job/117791176669",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39166751086/job/117791176820",
    ],
  },
  root: {
    delta: { "index.mjs": 2370, "index.cjs": 71 },
    ceiling: { "index.mjs": 1470995, "index.cjs": 1397981 },
  },
  reason: "sdk-core adds classifyRegistryLookup (registry-verdict.ts): a pure three-state classifier of one location registry response with its own strict JSON parser, RFC 3339 check, signature encoding rules and host-origin mapping. web-sdk does not export it; the index.mjs build still keeps the whole module, while index.cjs tree-shakes all but its module-level constants. Cut applied first: the module took secp256k1's group order from sdk-core's @noble/curves 1.9.7 while viem bundles its own 1.9.1, so the root carried a second secp256k1; a pinned literal replaced it, and CI went from +12398/+6881 on 8776001a (against 7e10709c) to +2423/+49 on 4a8ccb1a (against 129c7935). Not taken: a lazy import, because the web build pins LimitChunkCountPlugin({ maxChunks: 1 }) and would inline it; changing how the mjs build tree-shakes sdk-core, which is a web-sdk build change outside this PR. #583 (TC-1424), #584, #588, #592, #593 and #591 (TC-1448) landed first; this row was re-measured against master 70304c3d (CI-measured at 7539b854, run 39165869299: index.mjs 1,468,625 and index.cjs 1,397,910 B, equal to the TC-1448 ceilings) and chains after the TC-1448 row. Canonical CI run 39166751086 (head 72ba295c, the merge of that master into source 4a8ccb1a plus a policy row carrying placeholder numbers) measured identical absolute bytes in both Node jobs: index.mjs 1,470,995 and index.cjs 1,397,981 B, i.e. +2,370 / +71 over master's measured bytes, within the approved delta of +2,368 / +61 gzip (+/-50 B). The ceilings are these measured bytes, zero headroom. Whichever PR lands after this one re-measures against the new base and updates its own row.",
};

/**
 * TC-1466 (js-sdk #595): keeping a stored receiver key that a peer tab wrote after this tab read its clock is
 * admitted at exactly the bytes GitHub measured, root only, after shrink attempts, with no headroom. The row
 * sits on top of the TC-1443 root ceilings. Naomi approved the delta over the new base as +12 / +6 gzip bytes, +/- 10 B.
 */
export const approvedTc1466Ratchet: Tc1466Ratchet = {
  label: "TC-1466 #595 receiver key kept across a clock race between tabs, exact canonical delta",
  ruling: "Naomi size ruling: a real shrink attempt first, remainder by the PR's own exact-delta row at canonical CI bytes (approved as +12 / +6 gzip, +/- 10 B); rows chain after the latest on master",
  base: "28ca77a0ce019d53aa61a6c5c3b39c52889e420d",
  sourceCommits: [
    "b2725dd6129940bd78f0e2b2f3622a4017a7f8c3",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39172186671",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39172186671/job/117807385025",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39172186671/job/117807385026",
    ],
  },
  root: {
    delta: { "index.mjs": 12, "index.cjs": 6 },
    ceiling: { "index.mjs": 1471007, "index.cjs": 1397987 },
  },
  reason: "restorePersisted refused a stored receiver key whose createdAt was later than the caller's now, which was read when the tab started. A peer tab that started a moment later stores a record stamped with its own later clock, so this tab judged it future-dated, deleted it and generated a second key (flaky 'tabs opening at once share one stored key', master run 39162127319). Both restores now read the clock when they run. The fix cannot be free: it adds one clock read at each restore. Shrink attempts first (same-toolchain local gzip, Bun 1.4.3, master 1d7b78fd, base +0 / +0): reading the clock inside restorePersisted and compacting its comparison +15 / +13; additionally deduplicating the lifetime fields shared by the memory and persisted sessions +13 / +12 (gzip already shares them); a 2 s tolerance on the future-dated comparison using the existing storage timeout constant +8 / +5, rejected because it loosens the guard against future-dated records for 3 bytes; the chosen two inline fresh clock reads +11 / +5 locally and +12 / +6 on canonical CI, identical in both jobs of run 39172186671 on b2725dd6 (master 28ca77a0 merged into the PR branch), over TC-1443's ceilings.",
};

/**
 * TC-1443 slice b (js-sdk #589): the opt-in fail-closed registry policy and space-creation guard,
 * admitted as an exact-delta row with no headroom. The ceilings are the CI-measured bytes of the PR
 * on its base; Naomi approved the delta over master's measured bytes (2026-10-18). The row chains
 * after the latest row on master (TC-1466, #595). If another root-growing PR lands first, #589
 * re-measures against the new base and replaces this row.
 */
export const approvedTc1443bRatchet: Tc1443bRatchet = {
  label: "TC-1443 slice b #589 opt-in fail-closed registry policy, exact canonical delta",
  ruling: "TC-1443 slice b size row; approved by Naomi (2026-10-18), delta +2,913/+4,510 ±50 B gzip over master 4a717372457fa1deac30c7dca65ab0ed1e1787ab",
  base: "4a717372457fa1deac30c7dca65ab0ed1e1787ab",
  sourceCommits: [
    "f65c2a0f2493a10adbe028f5f95f3372528bb017",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39176947473",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39176947473/job/117821449012",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39176947473/job/117821449071",
    ],
  },
  root: {
    delta: { "index.mjs": 2913, "index.cjs": 4510 },
    ceiling: { "index.mjs": 1473920, "index.cjs": 1402497 },
  },
  reason: "sdk-core adds the opt-in fail-closed registry policy (registry-policy.ts: resolveOwnerHosts and the space-creation guard, plus location.ts hooks and the legacy-fallback deprecation warning); web-sdk sign-in (tcw.ts) threads registryPolicy, newUserHost, registryChainId, registrySequenceStore and onNodeNotFound through. Both root bundles grow. No shrink was attempted for this row. Base: master CI run 39176239864 at f819c542 (4a717372 is a version commit on top) measured index.mjs 1,471,007 / index.cjs 1,397,987 in both Node jobs, equal to the TC-1466 ceilings. PR: run 39176947473 on merge commit f65c2a0f measured 1,473,920 / 1,402,497 in both Node jobs, i.e. +2,913 / +4,510, the same delta as on the earlier base 28ca77a0 (run 39172113588 on 87310cad: 1,473,908 / 1,402,491 over 1,470,995 / 1,397,981). Delta approved by Naomi (2026-10-18): +2,913/+4,510 ±50 B, zero headroom.",
};

/**
 * Naomi's standing size rule applied to TC-1428 (js-sdk #582): after a real shrink, the artifact pin check is
 * admitted at exactly the bytes GitHub measured, root only, with no headroom. The row sits on top of the
 * TC-1443b root ceilings (#589 landed first).
 */
export const approvedTc1428Ratchet: Tc1428Ratchet = {
  label: "TC-1428 #582 owner-signed artifact pin for addressed shares, exact canonical delta",
  ruling: "Naomi's standing size rule for TC-1428 #582: a real shrink first, remainder by the PR's own exact-delta row at canonical CI bytes; rows chain after the latest row on master, so whichever PR lands later re-measures against the new base and updates its own row",
  base: "42b089099ba989f4a2986a7aa5cb6127d3d97d0f",
  sourceCommits: [
    "90f21ae6a137c3c4a44d2b2a2c0310ba8be28808",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39181586326",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39181586326/job/117835278702",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39181586326/job/117835278999",
    ],
  },
  root: {
    delta: { "index.mjs": 915, "index.cjs": 812 },
    ceiling: { "index.mjs": 1474835, "index.cjs": 1403309 },
  },
  reason: "The viewer now checks the owner-signed artifactPin: assertArtifactBinding and verifyArtifactShare in share-sdk/src/artifact-pin.ts, the strict artifactPin field in the Policy/v3 envelope schema, and their call sites in resolvePolicyShare and ShareRecipientClient.decryptV3Content. Root only: the worker, first-import, activation and gated artifacts are unchanged. Cuts applied first: the layout helpers and the owner-side helpers (buildArtifactPin, verifyArtifactManifestBytes, verifyArtifactFileBytes) live in the separate @tinycloud/share-sdk/artifact entry and are not in the web bundle; pin errors use their code as the message (-159 gzip bytes in a share-sdk proxy build); the recipient no longer re-hashes the fetched bytes, because the binding already makes the pinned digest equal contentSource.initialCiphertextDigestHex, which decryptV3Content checks (-56). Reused: verifyEnvelopeV3SignatureOnly for the signature, the noble sha256 already bundled, and the existing ciphertext digest check; sdk-core and share-envelope hold no equivalent. Not taken: a lazy import, because the web build pins LimitChunkCountPlugin({ maxChunks: 1 }) and would inline it; a subpath for the verifier, because the viewer must run it; dropping the expected-artifact check or the edit refusal, each worth about 35 bytes. Local builds measured +1127/+993 before these cuts. Review changes then showed two canonical-CI surprises that local builds do not reproduce: a zod .max() on the pinned size moved the ESM root by +911..+924, so the bound lives in assertArtifactBinding instead (+17), and folding the two receive-path signature checks into one saved nothing. Re-measured after #579, #580, #583, #584, #585, #586, #587, #588, #589, #591, #592, #593 and #595 landed: run 39181586326 on source 90f21ae6 (a merge of master 42b08909) measured identical absolute bytes in both jobs, +915 / +812 over TC-1443b's ceilings. The earlier run on ae2b05bc (master 28ca77a0) measured +911 / +767 over TC-1443's, so the moves in between add +4 / +45 to this PR's own cost.",
};

/**
 * Naomi's size ruling applied to TC-1476 (js-sdk #600): the registry-sync skip debug event is admitted at
 * exactly the bytes GitHub measured, root only, with no headroom. The row sits on top of the TC-1428 root
 * ceilings.
 */
export const approvedTc1476Ratchet: Tc1476Ratchet = {
  label: "TC-1476 #600 registry-sync skip debug event, exact canonical delta",
  ruling: "Naomi's size ruling for TC-1476 #600 (2026-10-19): root +62 B +/-20 gzip, exact row at canonical CI bytes; rows chain after the latest row on master, so whichever PR lands later re-measures against the new base and updates its own row",
  base: "c7a379c5f78450e93bc5bcca3d262eebb1130aff",
  sourceCommits: [
    "bf9349ed5230a4f3c899f80073156ef6046128e8",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39266856585",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39266856585/job/118108567663",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39266856585/job/118108568002",
    ],
  },
  root: {
    delta: { "index.mjs": -27, "index.cjs": -118 },
    ceiling: { "index.mjs": 1474808, "index.cjs": 1403191 },
  },
  reason: "node-sdk's TinyCloudNode (bundled into web-sdk) records one debug event, `registry.skip`, the first time an account registry sync is skipped for want of account access. Both root bundles grow. Shrink applied first: the first version carried a descriptive message and event name and measured +83 B locally (over the root ceiling by 7 B on CI); it is now one short event name with no message (+62 B local, same-toolchain gzip -9). Canonical CI: master c7a379c5 (probe run 39271316078, branch naomi/tc-1476-baseline-probe) measured index.mjs 1,474,761 / index.cjs 1,403,138 in both Node jobs; this PR's run 39266856585 on source bf9349ed measured 1,474,808 / 1,403,191 in both, i.e. +47 / +53 over master, inside the approved +62 +/-20. `delta` is relative to the TC-1428 ceilings this row chains after (1,474,835 / 1,403,309), which sat above master's measured bytes; the ceiling is exactly the measured bytes.",
};

/**
 * Naomi's standing size rule applied to TC-1475 (js-sdk #599): the retry is admitted at exactly the bytes
 * GitHub measured, with no headroom. The root ceilings sit on top of TC-1476's; the first-import,
 * activation and worker ceilings are the measured values on top of TC-1432's (every row since is root only).
 */
export const approvedTc1475Ratchet: Tc1475Ratchet = {
  label: "TC-1475 #599 automatic retry of node busy and request-timeout responses, exact canonical delta",
  ruling: "Naomi's standing size rule for TC-1475 #599: a real shrink first, remainder by the PR's own exact-delta row at canonical CI bytes; rows chain after the latest row on master",
  base: "5317cc7846a4d8c1701c506f3dffc909b030be2f",
  sourceCommits: [
    "092144080cb5f8e1c59286d603991f42121a6801",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39292038037",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39292038037/job/118194900821",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39292038037/job/118194901026",
    ],
  },
  root: {
    delta: { "index.mjs": 358, "index.cjs": 404 },
    ceiling: { "index.mjs": 1475166, "index.cjs": 1403595 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 2 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67140 },
  },
  activation: {
    delta: { "activation.mjs": 11, "activation.cjs": 14 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24699 },
  },
  worker: { delta: 623, ceiling: 822667 },
  reason: "ServiceContext.invokeWithRetry(url, build) retries node 503 busy and request_timeout responses and calls build once per attempt, so every attempt carries a freshly signed invocation: the node records each invocation before its handler runs and answers a repeat with 409, so the first version, which re-sent the identical request, could never succeed. KV, SQL, DuckDB and the hooks webhook calls go through one BaseService.invokeWithRetry helper; the RetryPolicy defaults, the RetryStats on responses and KVResponse.retry, and the retryPolicy plumbing in web-sdk and node-sdk are unchanged. sdk-services is bundled into the root, the kv-storage worker and the optional first-import and activation buckets, so each moves by its measured delta. Real shrink first: the abortable sleep is shared with HooksService instead of a second copy, one helper builds every signed request, the debug timing reuses one meta object, and the new doc comments are single lines because the unminified worker bundle keeps JSDoc. The first fix of the re-mint (run 39257200762, source e8cd279a) measured the worker at 822,915 (+871 over TC-1432's); the shrink brought it to 822,620 (+576). Base: master 5317cc78 (it includes #598 and TC-1476, whose root ceilings are 1,474,808 / 1,403,191); PR: GitHub run 39292038037 on source 092144080 measured the same bytes in both Node jobs: root index.mjs 1,475,166 (+358 over the merge base's 1,474,808) and index.cjs 1,403,595 (+404 over the merge base's 1,403,191), first import replica.cjs 67,140 (+2; replica.mjs 51,925, +0), activation 23,117 / 24,699 (+11 / +14) and the kv-storage worker 822,667 (+623 over TC-1432's). Every ceiling is exactly the measured value. The PR's review round added the ref'd retry backoff, the once-per-call backoff signal and read_audit_busy as NODE_BUSY.",
};

/** The reviewed #553 S3 entry's source commit, as master's checker pinned it. */
export const preexistingS3EntryCommit = "0241ba9b";

/** True when `commit` is an ancestor of `ref`. Introduction checks use this on the PR head. */
export function hasAncestor(root: string, commit: string, ref = "HEAD"): boolean {
  return spawnSync("git", ["merge-base", "--is-ancestor", commit, ref], { cwd: root }).status === 0;
}

/**
 * Ancestry pins and squash merges. A row pins the PR-branch commit it was reviewed at, and its
 * introduction check requires that commit in the PR head. js-sdk squash-merges, so the commit is
 * unreachable from master afterwards; a row's ancestry is therefore checked against HEAD only when
 * a PR introduces it. This returns the commit that landed a pin on `ref`: the earliest
 * (`--reverse`) commit on `ref`'s first-parent line (`--first-parent`, so a squash or merge commit,
 * not a merged branch's own commit) whose change under packages/web-sdk/scripts/ alters how often
 * the pin string occurs.
 */
export function landingCommit(root: string, pin: string, ref: string): string | undefined {
  const log = execFileSync("git", [
    "log", "--first-parent", "--reverse", "--format=%H", `-S${pin}`, ref, "--", "packages/web-sdk/scripts/",
  ], { cwd: root, encoding: "utf8" });
  return log.split("\n")[0] || undefined;
}

/**
 * True when `ref` contains `pin` or landed it (landingCommit). This is a consistency check that a
 * merged row reached `ref` through its first-parent history; it does not prove `ref` contains the
 * pinned code. Any scripts/ file that mentions the pin string, or a shallow clone whose graft
 * commit adds every file, satisfies it. It never relaxes a size ceiling or row check.
 */
export function pinLandedOn(root: string, pin: string, ref: string): boolean {
  return hasAncestor(root, pin, ref) || landingCommit(root, pin, ref) !== undefined;
}

/** The ancestry pin of each root row present in `root`, plus the gated-only artifact's when present. */
export function ancestryPins(root: Ledger, hasGatedOnly: boolean): Array<{ row: string; pin: string }> {
  const pins: Array<{ row: string; pin: string }> = [];
  if (root.phase2Ratchet !== undefined) {
    pins.push({ row: "phase2Ratchet", pin: approvedPhase2.base }, { row: "phase2Ratchet (#553 entry)", pin: preexistingS3EntryCommit });
  }
  if (root.fixRequiredRatchet !== undefined) pins.push({ row: "fixRequiredRatchet", pin: approvedFixRequiredRatchet.measuredAt });
  if (root.canonicalToolchainCorrection !== undefined) {
    pins.push({ row: "canonicalToolchainCorrection", pin: approvedCiToolchainCorrection.approvedSource });
  }
  if (root.masterMergeResolution !== undefined) pins.push({ row: "masterMergeResolution", pin: root.masterMergeResolution.mergedHead });
  if (root.hardeningRatchet !== undefined) pins.push({ row: "hardeningRatchet", pin: root.hardeningRatchet.sourceCommits.at(-1)! });
  if (root.logoutRatchet !== undefined) pins.push({ row: "logoutRatchet", pin: root.logoutRatchet.sourceCommits.at(-1)! });
  if (root.tc1413Ratchet !== undefined) pins.push({ row: "tc1413Ratchet", pin: root.tc1413Ratchet.sourceCommits.at(-1)! });
  if (root.tc1436Ratchet !== undefined) pins.push({ row: "tc1436Ratchet", pin: root.tc1436Ratchet.sourceCommits.at(-1)! });
  if (root.tc1432Ratchet !== undefined) pins.push({ row: "tc1432Ratchet", pin: root.tc1432Ratchet.sourceCommits.at(-1)! });
  if (root.tc1424Ratchet !== undefined) pins.push({ row: "tc1424Ratchet", pin: root.tc1424Ratchet.sourceCommits.at(-1)! });
  if (root.tc1448Ratchet !== undefined) pins.push({ row: "tc1448Ratchet", pin: root.tc1448Ratchet.sourceCommits.at(-1)! });
  if (root.tc1443Ratchet !== undefined) pins.push({ row: "tc1443Ratchet", pin: root.tc1443Ratchet.sourceCommits.at(-1)! });
  if (root.tc1466Ratchet !== undefined) pins.push({ row: "tc1466Ratchet", pin: root.tc1466Ratchet.sourceCommits.at(-1)! });
  if (root.tc1443bRatchet !== undefined) pins.push({ row: "tc1443bRatchet", pin: root.tc1443bRatchet.sourceCommits.at(-1)! });
  if (root.tc1428Ratchet !== undefined) pins.push({ row: "tc1428Ratchet", pin: root.tc1428Ratchet.sourceCommits.at(-1)! });
  if (root.tc1476Ratchet !== undefined) pins.push({ row: "tc1476Ratchet", pin: root.tc1476Ratchet.sourceCommits.at(-1)! });
  if (root.tc1475Ratchet !== undefined) pins.push({ row: "tc1475Ratchet", pin: root.tc1475Ratchet.sourceCommits.at(-1)! });
  if (root.tc606WorkerRatchet !== undefined) pins.push({ row: "tc606WorkerRatchet", pin: root.tc606WorkerRatchet.sourceCommits.at(-1)! });
  if (root.masterDriftRatchet !== undefined) pins.push({ row: "masterDriftRatchet", pin: root.masterDriftRatchet.sourceCommits.at(-1)! });
  if (root.tc1789Ratchet !== undefined) pins.push({ row: "tc1789Ratchet", pin: root.tc1789Ratchet.sourceCommits.at(-1)! });
  if (root.tc1757Ratchet !== undefined) pins.push({ row: "tc1757Ratchet", pin: root.tc1757Ratchet.sourceCommits.at(-1)! });
  if (root.tc1777Ratchet !== undefined) pins.push({ row: "tc1777Ratchet", pin: root.tc1777Ratchet.sourceCommits.at(-1)! });
  if (root.tc1777ExpiryRatchet !== undefined) pins.push({ row: "tc1777ExpiryRatchet", pin: root.tc1777ExpiryRatchet.sourceCommits.at(-1)! });
  if (root.tc848PanelRatchet !== undefined) pins.push({ row: "tc848PanelRatchet", pin: root.tc848PanelRatchet.sourceCommits.at(-1)! });
  if (root.tc1781DecryptExpiryRatchet !== undefined) pins.push({ row: "tc1781DecryptExpiryRatchet", pin: root.tc1781DecryptExpiryRatchet.sourceCommits.at(-1)! });
  if (root.tc1801NonTransferableShareRatchet !== undefined) pins.push({ row: "tc1801NonTransferableShareRatchet", pin: root.tc1801NonTransferableShareRatchet.sourceCommits.at(-1)! });
  if (root.tc1807CredentialDiscoveryRatchet !== undefined) pins.push({ row: "tc1807CredentialDiscoveryRatchet", pin: root.tc1807CredentialDiscoveryRatchet.sourceCommits.at(-1)! });
  if (root.tc1827WorkerRatchet !== undefined) pins.push({ row: "tc1827WorkerRatchet", pin: root.tc1827WorkerRatchet.sourceCommits.at(-1)! });
  if (root.tc1827ReplicaWorkerRatchet !== undefined) pins.push({ row: "tc1827ReplicaWorkerRatchet", pin: root.tc1827ReplicaWorkerRatchet.sourceCommits.at(-1)! });
  if (root.tc1823SizeCodeRatchet !== undefined) pins.push({ row: "tc1823SizeCodeRatchet", pin: root.tc1823SizeCodeRatchet.sourceCommits.at(-1)! });
  if (root.tc712CredentialCoreRatchet !== undefined) pins.push({ row: "tc712CredentialCoreRatchet", pin: root.tc712CredentialCoreRatchet.sourceCommits.at(-1)! });
  if (root.tc1781DecryptStandardExpiryRatchet !== undefined) pins.push({ row: "tc1781DecryptStandardExpiryRatchet", pin: root.tc1781DecryptStandardExpiryRatchet.sourceCommits.at(-1)! });
  if (root.tc1855ManifestLimitGuardRatchet !== undefined) pins.push({ row: "tc1855ManifestLimitGuardRatchet", pin: root.tc1855ManifestLimitGuardRatchet.sourceCommits.at(-1)! });
  if (root.tc1488SiweDomainUriRatchet !== undefined) pins.push({ row: "tc1488SiweDomainUriRatchet", pin: root.tc1488SiweDomainUriRatchet.sourceCommits.at(-1)! });
  if (root.tc1737ShortLinkLazyChunkRatchet !== undefined) pins.push({ row: "tc1737ShortLinkLazyChunkRatchet", pin: root.tc1737ShortLinkLazyChunkRatchet.sourceCommits.at(-1)! });
  if (root.tc1910SigningConsistencyRatchet !== undefined) pins.push({ row: "tc1910SigningConsistencyRatchet", pin: root.tc1910SigningConsistencyRatchet.sourceCommits.at(-1)! });
  if (root.tc848SettingsPanelRatchet !== undefined) pins.push({ row: "tc848SettingsPanelRatchet", pin: root.tc848SettingsPanelRatchet.sourceCommits.at(-1)! });
  if (root.tc2034NamedKeysCliRatchet !== undefined) pins.push({ row: "tc2034NamedKeysCliRatchet", pin: root.tc2034NamedKeysCliRatchet.sourceCommits.at(-1)! });
  if (root.tc2043SyncScopeRatchet !== undefined) pins.push({ row: "tc2043SyncScopeRatchet", pin: root.tc2043SyncScopeRatchet.sourceCommits.at(-1)! });
  if (root.tc1888PurgeLocalCopyRatchet !== undefined) pins.push({ row: "tc1888PurgeLocalCopyRatchet", pin: root.tc1888PurgeLocalCopyRatchet.sourceCommits.at(-1)! });
  if (root.tc1977ManifestKeysRatchet !== undefined) pins.push({ row: "tc1977ManifestKeysRatchet", pin: root.tc1977ManifestKeysRatchet.sourceCommits.at(-1)! });
  if (root.tc2038PanelPrefetchRatchet !== undefined) pins.push({ row: "tc2038PanelPrefetchRatchet", pin: root.tc2038PanelPrefetchRatchet.sourceCommits.at(-1)! });
  if (root.tc2005RevokeWindowRatchet !== undefined) pins.push({ row: "tc2005RevokeWindowRatchet", pin: root.tc2005RevokeWindowRatchet.sourceCommits.at(-1)! });
  if (root.tc2096RepairBackoffRatchet !== undefined) pins.push({ row: "tc2096RepairBackoffRatchet", pin: root.tc2096RepairBackoffRatchet.sourceCommits.at(-1)! });
  if (root.tc2072LocationGuardRatchet !== undefined) pins.push({ row: "tc2072LocationGuardRatchet", pin: root.tc2072LocationGuardRatchet.sourceCommits.at(-1)! });
  if (root.tc2096LazyContentRatchet !== undefined) pins.push({ row: "tc2096LazyContentRatchet", pin: root.tc2096LazyContentRatchet.sourceCommits.at(-1)! });
  if (root.tc2113PanelGrantRatchet !== undefined) pins.push({ row: "tc2113PanelGrantRatchet", pin: root.tc2113PanelGrantRatchet.sourceCommits.at(-1)! });
  if (root.tc2127WindowLocationRatchet !== undefined) pins.push({ row: "tc2127WindowLocationRatchet", pin: root.tc2127WindowLocationRatchet.sourceCommits.at(-1)! });
  if (root.tc1977OpenKeySigninRatchet !== undefined) pins.push({ row: "tc1977OpenKeySigninRatchet", pin: root.tc1977OpenKeySigninRatchet.sourceCommits.at(-1)! });
  if (root.tc2130PanelIphoneRatchet !== undefined) pins.push({ row: "tc2130PanelIphoneRatchet", pin: root.tc2130PanelIphoneRatchet.sourceCommits.at(-1)! });
  if (root.tc1977HostBindingRatchet !== undefined) pins.push({ row: "tc1977HostBindingRatchet", pin: root.tc1977HostBindingRatchet.sourceCommits.at(-1)! });
  if (root.tc2132IssuedDelegationsRatchet !== undefined) pins.push({ row: "tc2132IssuedDelegationsRatchet", pin: root.tc2132IssuedDelegationsRatchet.sourceCommits.at(-1)! });
  if (root.tc2140ExactKeyDelegationRatchet !== undefined) pins.push({ row: "tc2140ExactKeyDelegationRatchet", pin: root.tc2140ExactKeyDelegationRatchet.sourceCommits.at(-1)! });
  if (root.tc2202AgentShareReceiveRatchet !== undefined) pins.push({ row: "tc2202AgentShareReceiveRatchet", pin: root.tc2202AgentShareReceiveRatchet.sourceCommits.at(-1)! });
  if (root.tc2205HomeFeedRatchet !== undefined) pins.push({ row: "tc2205HomeFeedRatchet", pin: root.tc2205HomeFeedRatchet.sourceCommits.at(-1)! });
  if (root.tc2230SiweRecipientsRatchet !== undefined) pins.push({ row: "tc2230SiweRecipientsRatchet", pin: root.tc2230SiweRecipientsRatchet.sourceCommits.at(-1)! });
  if (root.tc2192ExactKeyRuntimeConsentRatchet !== undefined) pins.push({ row: "tc2192ExactKeyRuntimeConsentRatchet", pin: root.tc2192ExactKeyRuntimeConsentRatchet.sourceCommits.at(-1)! });
  if (root.tc2242WrappedKeyDigestRatchet !== undefined) pins.push({ row: "tc2242WrappedKeyDigestRatchet", pin: root.tc2242WrappedKeyDigestRatchet.sourceCommits.at(-1)! });
  if (root.tc2113AllowAbilityRatchet !== undefined) pins.push({ row: "tc2113AllowAbilityRatchet", pin: root.tc2113AllowAbilityRatchet.sourceCommits.at(-1)! });
  if (root.tc2254HeldWireRatchet !== undefined) pins.push({ row: "tc2254HeldWireRatchet", pin: root.tc2254HeldWireRatchet.sourceCommits.at(-1)! });
  if (root.tc2281OpenKeyUnconnectedGuard !== undefined) pins.push({ row: "tc2281OpenKeyUnconnectedGuard", pin: root.tc2281OpenKeyUnconnectedGuard.sourceCommits.at(-1)! });
  if (root.tc2242PathBoundShares !== undefined) pins.push({ row: "tc2242PathBoundShares", pin: root.tc2242PathBoundShares.sourceCommits.at(-1)! });
  if (root.tc2276SignedExpiry !== undefined) pins.push({ row: "tc2276SignedExpiry", pin: root.tc2276SignedExpiry.sourceCommits.at(-1)! });
  if (root.tc2276TechnicalLimits !== undefined) pins.push({ row: "tc2276TechnicalLimits", pin: root.tc2276TechnicalLimits.sourceCommits.at(-1)! });
  if (root.tc2418AbortListenerCleanup !== undefined) pins.push({ row: "tc2418AbortListenerCleanup", pin: root.tc2418AbortListenerCleanup.sourceCommits.at(-1)! });
  if (root.tc2379SignOutFence !== undefined) pins.push({ row: "tc2379SignOutFence", pin: root.tc2379SignOutFence.sourceCommits.at(-1)! });
  if (root.tc2380SpaceHosting !== undefined) pins.push({ row: "tc2380SpaceHosting", pin: root.tc2380SpaceHosting.sourceCommits.at(-1)! });
  if (root.tc2380Q2OneClick !== undefined) pins.push({ row: "tc2380Q2OneClick", pin: root.tc2380Q2OneClick.sourceCommits.at(-1)! });
  if (root.tc2481RegistryFreshness !== undefined) pins.push({ row: "tc2481RegistryFreshness", pin: root.tc2481RegistryFreshness.sourceCommits.at(-1)! });
  if (root.tc2481WebRouting !== undefined) pins.push({ row: "tc2481WebRouting", pin: root.tc2481WebRouting.sourceCommits.at(-1)! });
  if (root.tc2481ColdDeviceRefusal !== undefined) pins.push({ row: "tc2481ColdDeviceRefusal", pin: root.tc2481ColdDeviceRefusal.sourceCommits.at(-1)! });
  if (root.tc2481OfflineReplicaTransport !== undefined) pins.push({ row: "tc2481OfflineReplicaTransport", pin: root.tc2481OfflineReplicaTransport.sourceCommits.at(-1)! });
  if (root.tc2582PublicSessionKey !== undefined) pins.push({ row: "tc2582PublicSessionKey", pin: root.tc2582PublicSessionKey.sourceCommits.at(-1)! });
  if (root.tc2281OpenKeyConnectedKeyId !== undefined) pins.push({ row: "tc2281OpenKeyConnectedKeyId", pin: root.tc2281OpenKeyConnectedKeyId.sourceCommits.at(-1)! });
  if (root.tc2594ResourceTransport !== undefined) pins.push({ row: "tc2594ResourceTransport", pin: root.tc2594ResourceTransport.sourceCommits.at(-1)! });
  if (root.tc2657RegistryPublication !== undefined) pins.push({ row: "tc2657RegistryPublication", pin: root.tc2657RegistryPublication.sourceCommits.at(-1)! });
  if (root.tc2518KeyWrap !== undefined) pins.push({ row: "tc2518KeyWrap", pin: root.tc2518KeyWrap.sourceCommits.at(-1)! });
  if (root.tc2687PublishedSignIn !== undefined) pins.push({ row: "tc2687PublishedSignIn", pin: root.tc2687PublishedSignIn.sourceCommits.at(-1)! });
  for (const row of ["tc2691HostExpiryWorker", "tc2691HostExpiryReplicaWorker", "tc2691HostExpiry"] as const) {
    if (root[row] !== undefined) pins.push({ row, pin: root[row].sourceCommits.at(-1)! });
  }
  if (root.tc2773LazyRestoreReplicaWorker !== undefined) pins.push({ row: "tc2773LazyRestoreReplicaWorker", pin: root.tc2773LazyRestoreReplicaWorker.sourceCommits.at(-1)! });
  if (root.tc2773LazyRestoreRoot !== undefined) pins.push({ row: "tc2773LazyRestoreRoot", pin: root.tc2773LazyRestoreRoot.sourceCommits.at(-1)! });
  if (root.tc2234InvitationPolicyRoot !== undefined) pins.push({ row: "tc2234InvitationPolicyRoot", pin: root.tc2234InvitationPolicyRoot.sourceCommits.at(-1)! });
  if (root.tc2872RenewalRoot !== undefined) pins.push({ row: "tc2872RenewalRoot", pin: root.tc2872RenewalRoot.sourceCommits.at(-1)! });
  if (root.tc2872RenewalKvWorker !== undefined) pins.push({ row: "tc2872RenewalKvWorker", pin: root.tc2872RenewalKvWorker.sourceCommits.at(-1)! });
  if (root.tc2872RenewalReplicaWorker !== undefined) pins.push({ row: "tc2872RenewalReplicaWorker", pin: root.tc2872RenewalReplicaWorker.sourceCommits.at(-1)! });
  if (root.tc2904OwnerDirectProofRoot !== undefined) pins.push({ row: "tc2904OwnerDirectProofRoot", pin: root.tc2904OwnerDirectProofRoot.sourceCommits.at(-1)! });
  if (root.tc2924NodeAliasesRoot !== undefined) pins.push({ row: "tc2924NodeAliasesRoot", pin: root.tc2924NodeAliasesRoot.sourceCommits.at(-1)! });
  if (root.tc2934RequestedAccountRoot !== undefined) pins.push({ row: "tc2934RequestedAccountRoot", pin: root.tc2934RequestedAccountRoot.sourceCommits.at(-1)! });
  if (root.tc2936RestoreCommitRoot !== undefined) pins.push({ row: "tc2936RestoreCommitRoot", pin: root.tc2936RestoreCommitRoot.sourceCommits.at(-1)! });
  if (root.tc2931BootstrapScope !== undefined) pins.push({ row: "tc2931BootstrapScope", pin: root.tc2931BootstrapScope.sourceCommits.at(-1)! });
  if (root.tc2923EncryptionTeeOriginRoot !== undefined) pins.push({ row: "tc2923EncryptionTeeOriginRoot", pin: root.tc2923EncryptionTeeOriginRoot.sourceCommits.at(-1)! });
  if (root.tc2949PanelChunkRecoveryRoot !== undefined) pins.push({ row: "tc2949PanelChunkRecoveryRoot", pin: root.tc2949PanelChunkRecoveryRoot.sourceCommits.at(-1)! });
  if (root.tc2970RegistryVerdictCacheRoot !== undefined) pins.push({ row: "tc2970RegistryVerdictCacheRoot", pin: root.tc2970RegistryVerdictCacheRoot.sourceCommits.at(-1)! });
  if (root.tc2913OpenKeyContinuationRoot !== undefined) pins.push({ row: "tc2913OpenKeyContinuationRoot", pin: root.tc2913OpenKeyContinuationRoot.sourceCommits.at(-1)! });
  if (root.tc2987RegistryAbsentReadsRoot !== undefined) pins.push({ row: "tc2987RegistryAbsentReadsRoot", pin: root.tc2987RegistryAbsentReadsRoot.sourceCommits.at(-1)! });
  if (root.tc2937SharePlacementRoot !== undefined) pins.push({ row: "tc2937SharePlacementRoot", pin: root.tc2937SharePlacementRoot.sourceCommits.at(-1)! });
  if (root.tc3030FirstPartyOriginsRoot !== undefined) pins.push({ row: "tc3030FirstPartyOriginsRoot", pin: root.tc3030FirstPartyOriginsRoot.sourceCommits.at(-1)! });
  if (root.tc3076ChildExpiryRoot !== undefined) pins.push({ row: "tc3076ChildExpiryRoot", pin: root.tc3076ChildExpiryRoot.sourceCommits.at(-1)! });
  if (root.tc3168V1DefaultNodeRoot !== undefined) pins.push({ row: "tc3168V1DefaultNodeRoot", pin: root.tc3168V1DefaultNodeRoot.sourceCommits.at(-1)! });
  if (root.tc3172DelegateNotBeforeRoot !== undefined) pins.push({ row: "tc3172DelegateNotBeforeRoot", pin: root.tc3172DelegateNotBeforeRoot.sourceCommits.at(-1)! });
  if (root.tc3194NativeShareLinksRoot !== undefined) pins.push({ row: "tc3194NativeShareLinksRoot", pin: root.tc3194NativeShareLinksRoot.sourceCommits.at(-1)! });
  if (root.tc3243SdkOwnsBusyRetryRoot !== undefined) pins.push({ row: "tc3243SdkOwnsBusyRetryRoot", pin: root.tc3243SdkOwnsBusyRetryRoot.sourceCommits.at(-1)! });
  if (root.tc3285SecretTypesRoot !== undefined) pins.push({ row: "tc3285SecretTypesRoot", pin: root.tc3285SecretTypesRoot.sourceCommits.at(-1)! });
  if (root.tc3286ShareNoDelegationActionsRoot !== undefined) pins.push({ row: "tc3286ShareNoDelegationActionsRoot", pin: root.tc3286ShareNoDelegationActionsRoot.sourceCommits.at(-1)! });
  if (root.tc2944VaultPathClassifierRoot !== undefined) pins.push({ row: "tc2944VaultPathClassifierRoot", pin: root.tc2944VaultPathClassifierRoot.sourceCommits.at(-1)! });
  if (root.tc3448OnBehalfPromptRoot !== undefined) pins.push({ row: "tc3448OnBehalfPromptRoot", pin: root.tc3448OnBehalfPromptRoot.sourceCommits.at(-1)! });
  if (root.tc2490OneApprovalRoot !== undefined) pins.push({ row: "tc2490OneApprovalRoot", pin: root.tc2490OneApprovalRoot.sourceCommits.at(-1)! });
  if (root.tc3661ShareLinkHostRoot !== undefined) pins.push({ row: "tc3661ShareLinkHostRoot", pin: root.tc3661ShareLinkHostRoot.sourceCommits.at(-1)! });
  if (root.tc3522LeaseAskRoot !== undefined) pins.push({ row: "tc3522LeaseAskRoot", pin: root.tc3522LeaseAskRoot.sourceCommits.at(-1)! });
  if (root.tc3443GenericManifestRoot !== undefined) pins.push({ row: "tc3443GenericManifestRoot", pin: root.tc3443GenericManifestRoot.sourceCommits.at(-1)! });
  if (root.tc3688AccountIndexGuardRoot !== undefined) pins.push({ row: "tc3688AccountIndexGuardRoot", pin: root.tc3688AccountIndexGuardRoot.sourceCommits.at(-1)! });
  if (root.tc3443SessionRetireRoot !== undefined) pins.push({ row: "tc3443SessionRetireRoot", pin: root.tc3443SessionRetireRoot.sourceCommits.at(-1)! });
  if (root.tc3443PortFolderRoot !== undefined) pins.push({ row: "tc3443PortFolderRoot", pin: root.tc3443PortFolderRoot.sourceCommits.at(-1)! });
  if (root.tc3704OpenKeyPromptRoot !== undefined) pins.push({ row: "tc3704OpenKeyPromptRoot", pin: root.tc3704OpenKeyPromptRoot.sourceCommits.at(-1)! });
  if (root.tc3731ManifestOwnerRoot !== undefined) pins.push({ row: "tc3731ManifestOwnerRoot", pin: root.tc3731ManifestOwnerRoot.sourceCommits.at(-1)! });
  if (root.tc3443AppIdLineBreakRoot !== undefined) pins.push({ row: "tc3443AppIdLineBreakRoot", pin: root.tc3443AppIdLineBreakRoot.sourceCommits.at(-1)! });
  if (root.tc3549KeptApprovalsRoot !== undefined) pins.push({ row: "tc3549KeptApprovalsRoot", pin: root.tc3549KeptApprovalsRoot.sourceCommits.at(-1)! });
  if (root.tc3617HostedMcpLeaseRoot !== undefined) pins.push({ row: "tc3617HostedMcpLeaseRoot", pin: root.tc3617HostedMcpLeaseRoot.sourceCommits.at(-1)! });
  if (root.tc3947ReplicaRevokeRoot !== undefined) pins.push({ row: "tc3947ReplicaRevokeRoot", pin: root.tc3947ReplicaRevokeRoot.sourceCommits.at(-1)! });
  if (root.tc3801NamedKeysRoot !== undefined) pins.push({ row: "tc3801NamedKeysRoot", pin: root.tc3801NamedKeysRoot.sourceCommits.at(-1)! });
  if (root.tc3969SecretKeyCoverageRoot !== undefined) pins.push({ row: "tc3969SecretKeyCoverageRoot", pin: root.tc3969SecretKeyCoverageRoot.sourceCommits.at(-1)! });
  if (root.tc3823BotHistoryKeyRoot !== undefined) pins.push({ row: "tc3823BotHistoryKeyRoot", pin: root.tc3823BotHistoryKeyRoot.sourceCommits.at(-1)! });
  if (root.tc3802SecretKeyCapRoot !== undefined) pins.push({ row: "tc3802SecretKeyCapRoot", pin: root.tc3802SecretKeyCapRoot.sourceCommits.at(-1)! });
  if (root.tc3862ExplorerOriginRoot !== undefined) pins.push({ row: "tc3862ExplorerOriginRoot", pin: root.tc3862ExplorerOriginRoot.sourceCommits.at(-1)! });
  if (root.tc3522InvocationRefusalRoot !== undefined) pins.push({ row: "tc3522InvocationRefusalRoot", pin: root.tc3522InvocationRefusalRoot.sourceCommits.at(-1)! });
  if (root.tc3810ReaderRoot !== undefined) pins.push({ row: "tc3810ReaderRoot", pin: root.tc3810ReaderRoot.sourceCommits.at(-1)! });
  if (root.tc3975NamedKeyWarningRoot !== undefined) pins.push({ row: "tc3975NamedKeyWarningRoot", pin: root.tc3975NamedKeyWarningRoot.sourceCommits.at(-1)! });
  if (root.tc4082HostedOwnerRoot !== undefined) pins.push({ row: "tc4082HostedOwnerRoot", pin: root.tc4082HostedOwnerRoot.sourceCommits.at(-1)! });
  if (root.tc3891OwnerRegistryRecordRoot !== undefined) pins.push({ row: "tc3891OwnerRegistryRecordRoot", pin: root.tc3891OwnerRegistryRecordRoot.sourceCommits.at(-1)! });
  if (root.tc4222PermissionLineRoot !== undefined) pins.push({ row: "tc4222PermissionLineRoot", pin: root.tc4222PermissionLineRoot.sourceCommits.at(-1)! });
  if (root.tc4322ReservedKeyRoot !== undefined) pins.push({ row: "tc4322ReservedKeyRoot", pin: root.tc4322ReservedKeyRoot.sourceCommits.at(-1)! });
  if (root.tc4329ActivationCauseRoot !== undefined) pins.push({ row: "tc4329ActivationCauseRoot", pin: root.tc4329ActivationCauseRoot.sourceCommits.at(-1)! });
  if (root.tc4344OpenKeyAccountSetupRoot !== undefined) pins.push({ row: "tc4344OpenKeyAccountSetupRoot", pin: root.tc4344OpenKeyAccountSetupRoot.sourceCommits.at(-1)! });
  if (root.tc4344HostedOwnerSetupOfferRoot !== undefined) pins.push({ row: "tc4344HostedOwnerSetupOfferRoot", pin: root.tc4344HostedOwnerSetupOfferRoot.sourceCommits.at(-1)! });
  if (root.tc3891OwnerRegistryRepairRoot !== undefined) pins.push({ row: "tc3891OwnerRegistryRepairRoot", pin: root.tc3891OwnerRegistryRepairRoot.sourceCommits.at(-1)! });
  if (root.tc4343OpenKeySkipModalRoot !== undefined) pins.push({ row: "tc4343OpenKeySkipModalRoot", pin: root.tc4343OpenKeySkipModalRoot.sourceCommits.at(-1)! });
  if (root.tc3617AcceptedInvocationRoot !== undefined) pins.push({ row: "tc3617AcceptedInvocationRoot", pin: root.tc3617AcceptedInvocationRoot.sourceCommits.at(-1)! });
  if (root.tc3628ClearOwnerRegistryRecordRoot !== undefined) pins.push({ row: "tc3628ClearOwnerRegistryRecordRoot", pin: root.tc3628ClearOwnerRegistryRecordRoot.sourceCommits.at(-1)! });
  if (root.tc3522InvocationRefusalKvWorker !== undefined) pins.push({ row: "tc3522InvocationRefusalKvWorker", pin: root.tc3522InvocationRefusalKvWorker.sourceCommits.at(-1)! });
  if (root.tc3522InvocationRefusalReplicaWorker !== undefined) pins.push({ row: "tc3522InvocationRefusalReplicaWorker", pin: root.tc3522InvocationRefusalReplicaWorker.sourceCommits.at(-1)! });
  if (root.tc4650BootstrapSpacesKvWorker !== undefined) pins.push({ row: "tc4650BootstrapSpacesKvWorker", pin: root.tc4650BootstrapSpacesKvWorker.sourceCommits.at(-1)! });
  if (hasGatedOnly) pins.push({ row: "gatedOnlyRatchet", pin: approvedGatedOnlyRatchet.sourceCommit });
  return pins;
}

/**
 * The absolute root ceiling of each root row present in `root`, oldest first. The order is the one the ledger
 * introduces rows in: validateLedger's prerequisite chain, ancestryPins, and the key order of
 * replica-size-ledger.json. A new root row goes last here, and in those three places. masterMergeResolution and
 * tc606WorkerRatchet set no root ceiling and are absent.
 */
export function rootCeilings(root: Ledger): Array<{ row: string; ceiling: GzipSizes }> {
  const rows: Array<[string, GzipSizes | undefined]> = [
    ["phase2Ratchet", root.phase2Ratchet?.ceiling],
    ["fixRequiredRatchet", root.fixRequiredRatchet?.rootCeiling],
    ["canonicalToolchainCorrection", root.canonicalToolchainCorrection?.measured.rootCeiling],
    ["hardeningRatchet", root.hardeningRatchet?.root.ceiling],
    ["logoutRatchet", root.logoutRatchet?.root.ceiling],
    ["tc1413Ratchet", root.tc1413Ratchet?.root.ceiling],
    ["tc1436Ratchet", root.tc1436Ratchet?.root.ceiling],
    ["tc1432Ratchet", root.tc1432Ratchet?.root.ceiling],
    ["tc1424Ratchet", root.tc1424Ratchet?.root.ceiling],
    ["tc1448Ratchet", root.tc1448Ratchet?.root.ceiling],
    ["tc1443Ratchet", root.tc1443Ratchet?.root.ceiling],
    ["tc1466Ratchet", root.tc1466Ratchet?.root.ceiling],
    ["tc1443bRatchet", root.tc1443bRatchet?.root.ceiling],
    ["tc1428Ratchet", root.tc1428Ratchet?.root.ceiling],
    ["tc1476Ratchet", root.tc1476Ratchet?.root.ceiling],
    ["tc1475Ratchet", root.tc1475Ratchet?.root.ceiling],
    ["masterDriftRatchet", root.masterDriftRatchet?.root.ceiling],
    ["tc1789Ratchet", root.tc1789Ratchet?.root.ceiling],
    ["tc1757Ratchet", root.tc1757Ratchet?.root.ceiling],
    ["tc1777Ratchet", root.tc1777Ratchet?.root.ceiling],
    ["tc1777ExpiryRatchet", root.tc1777ExpiryRatchet?.root.ceiling],
    ["tc848PanelRatchet", root.tc848PanelRatchet?.root.ceiling],
    ["tc1781DecryptExpiryRatchet", root.tc1781DecryptExpiryRatchet?.root.ceiling],
    ["tc1801NonTransferableShareRatchet", root.tc1801NonTransferableShareRatchet?.root.ceiling],
    ["tc1807CredentialDiscoveryRatchet", root.tc1807CredentialDiscoveryRatchet?.root.ceiling],
    ["tc1827WorkerRatchet", root.tc1827WorkerRatchet?.root.ceiling],
    ["tc1823SizeCodeRatchet", root.tc1823SizeCodeRatchet?.root.ceiling],
    ["tc712CredentialCoreRatchet", root.tc712CredentialCoreRatchet?.root.ceiling],
    ["tc1781DecryptStandardExpiryRatchet", root.tc1781DecryptStandardExpiryRatchet?.root.ceiling],
    ["tc1855ManifestLimitGuardRatchet", root.tc1855ManifestLimitGuardRatchet?.root.ceiling],
    ["tc1488SiweDomainUriRatchet", root.tc1488SiweDomainUriRatchet?.root.ceiling],
    ["tc1737ShortLinkLazyChunkRatchet", root.tc1737ShortLinkLazyChunkRatchet?.root.ceiling],
    ["tc1910SigningConsistencyRatchet", root.tc1910SigningConsistencyRatchet?.root.ceiling],
    ["tc848SettingsPanelRatchet", root.tc848SettingsPanelRatchet?.root.ceiling],
    ["tc2034NamedKeysCliRatchet", root.tc2034NamedKeysCliRatchet?.root.ceiling],
    ["tc2043SyncScopeRatchet", root.tc2043SyncScopeRatchet?.root.ceiling],
    ["tc1888PurgeLocalCopyRatchet", root.tc1888PurgeLocalCopyRatchet?.root.ceiling],
    ["tc1977ManifestKeysRatchet", root.tc1977ManifestKeysRatchet?.root.ceiling],
    ["tc2038PanelPrefetchRatchet", root.tc2038PanelPrefetchRatchet?.root.ceiling],
    ["tc2005RevokeWindowRatchet", root.tc2005RevokeWindowRatchet?.root.ceiling],
    ["tc2096RepairBackoffRatchet", root.tc2096RepairBackoffRatchet?.root.ceiling],
    ["tc2072LocationGuardRatchet", root.tc2072LocationGuardRatchet?.root.ceiling],
    ["tc2096LazyContentRatchet", root.tc2096LazyContentRatchet?.root.ceiling],
    ["tc2113PanelGrantRatchet", root.tc2113PanelGrantRatchet?.root.ceiling],
    ["tc2127WindowLocationRatchet", root.tc2127WindowLocationRatchet?.root.ceiling],
    ["tc1977OpenKeySigninRatchet", root.tc1977OpenKeySigninRatchet?.root.ceiling],
    ["tc2130PanelIphoneRatchet", root.tc2130PanelIphoneRatchet?.root.ceiling],
    ["tc1977HostBindingRatchet", root.tc1977HostBindingRatchet?.root.ceiling],
    ["tc2132IssuedDelegationsRatchet", root.tc2132IssuedDelegationsRatchet?.root.ceiling],
    ["tc2140ExactKeyDelegationRatchet", root.tc2140ExactKeyDelegationRatchet?.root.ceiling],
    ["tc2202AgentShareReceiveRatchet", root.tc2202AgentShareReceiveRatchet?.root.ceiling],
    ["tc2205HomeFeedRatchet", root.tc2205HomeFeedRatchet?.root.ceiling],
    ["tc2230SiweRecipientsRatchet", root.tc2230SiweRecipientsRatchet?.root.ceiling],
    ["tc2192ExactKeyRuntimeConsentRatchet", root.tc2192ExactKeyRuntimeConsentRatchet?.root.ceiling],
    ["tc2242WrappedKeyDigestRatchet", root.tc2242WrappedKeyDigestRatchet?.root.ceiling],
    ["tc2113AllowAbilityRatchet", root.tc2113AllowAbilityRatchet?.root.ceiling],
    ["tc2254HeldWireRatchet", root.tc2254HeldWireRatchet?.root.ceiling],
    ["tc2281OpenKeyUnconnectedGuard", root.tc2281OpenKeyUnconnectedGuard?.root.ceiling],
    ["tc2242PathBoundShares", root.tc2242PathBoundShares?.root.ceiling],
    ["tc2276SignedExpiry", root.tc2276SignedExpiry?.root.ceiling],
    ["tc2276TechnicalLimits", root.tc2276TechnicalLimits?.root.ceiling],
    ["tc2418AbortListenerCleanup", root.tc2418AbortListenerCleanup?.root.ceiling],
    ["tc2379SignOutFence", root.tc2379SignOutFence?.root.ceiling],
    ["tc2380SpaceHosting", root.tc2380SpaceHosting?.root.ceiling],
    ["tc2380Q2OneClick", root.tc2380Q2OneClick?.root.ceiling],
    ["tc2481RegistryFreshness", root.tc2481RegistryFreshness?.root.ceiling],
    ["tc2481WebRouting", root.tc2481WebRouting?.root.ceiling],
    ["tc2481ColdDeviceRefusal", root.tc2481ColdDeviceRefusal?.root.ceiling],
    ["tc2481OfflineReplicaTransport", root.tc2481OfflineReplicaTransport?.root.ceiling],
    ["tc2582PublicSessionKey", root.tc2582PublicSessionKey?.root.ceiling],
    ["tc2281OpenKeyConnectedKeyId", root.tc2281OpenKeyConnectedKeyId?.root.ceiling],
    ["tc2594ResourceTransport", root.tc2594ResourceTransport?.root.ceiling],
    ["tc2657RegistryPublication", root.tc2657RegistryPublication?.root.ceiling],
    ["tc2518KeyWrap", root.tc2518KeyWrap?.root.ceiling],
    ["tc2687PublishedSignIn", root.tc2687PublishedSignIn?.root.ceiling],
    ["tc2691HostExpiry", root.tc2691HostExpiry?.root.ceiling],
    ["tc2773LazyRestoreRoot", root.tc2773LazyRestoreRoot?.root.ceiling],
    ["tc2234InvitationPolicyRoot", root.tc2234InvitationPolicyRoot?.root.ceiling],
    ["tc2872RenewalRoot", root.tc2872RenewalRoot?.root.ceiling],
    ["tc2904OwnerDirectProofRoot", root.tc2904OwnerDirectProofRoot?.root.ceiling],
    ["tc2924NodeAliasesRoot", root.tc2924NodeAliasesRoot?.root.ceiling],
    ["tc2934RequestedAccountRoot", root.tc2934RequestedAccountRoot?.root.ceiling],
    ["tc2936RestoreCommitRoot", root.tc2936RestoreCommitRoot?.root.ceiling],
    ["tc2931BootstrapScope", root.tc2931BootstrapScope?.root.ceiling],
    ["tc2923EncryptionTeeOriginRoot", root.tc2923EncryptionTeeOriginRoot?.root.ceiling],
    ["tc2949PanelChunkRecoveryRoot", root.tc2949PanelChunkRecoveryRoot?.root.ceiling],
    ["tc2970RegistryVerdictCacheRoot", root.tc2970RegistryVerdictCacheRoot?.root.ceiling],
    ["tc2913OpenKeyContinuationRoot", root.tc2913OpenKeyContinuationRoot?.root.ceiling],
    ["tc2987RegistryAbsentReadsRoot", root.tc2987RegistryAbsentReadsRoot?.root.ceiling],
    ["tc2937SharePlacementRoot", root.tc2937SharePlacementRoot?.root.ceiling],
    ["tc3030FirstPartyOriginsRoot", root.tc3030FirstPartyOriginsRoot?.root.ceiling],
    ["tc3076ChildExpiryRoot", root.tc3076ChildExpiryRoot?.root.ceiling],
    ["tc3168V1DefaultNodeRoot", root.tc3168V1DefaultNodeRoot?.root.ceiling],
    ["tc3172DelegateNotBeforeRoot", root.tc3172DelegateNotBeforeRoot?.root.ceiling],
    ["tc3194NativeShareLinksRoot", root.tc3194NativeShareLinksRoot?.root.ceiling],
    ["tc3243SdkOwnsBusyRetryRoot", root.tc3243SdkOwnsBusyRetryRoot?.root.ceiling],
    ["tc3285SecretTypesRoot", root.tc3285SecretTypesRoot?.root.ceiling],
    ["tc3286ShareNoDelegationActionsRoot", root.tc3286ShareNoDelegationActionsRoot?.root.ceiling],
    ["tc2944VaultPathClassifierRoot", root.tc2944VaultPathClassifierRoot?.root.ceiling],
    ["tc3448OnBehalfPromptRoot", root.tc3448OnBehalfPromptRoot?.root.ceiling],
    ["tc2490OneApprovalRoot", root.tc2490OneApprovalRoot?.root.ceiling],
    ["tc3661ShareLinkHostRoot", root.tc3661ShareLinkHostRoot?.root.ceiling],
    ["tc3522LeaseAskRoot", root.tc3522LeaseAskRoot?.root.ceiling],
    ["tc3443GenericManifestRoot", root.tc3443GenericManifestRoot?.root.ceiling],
    ["tc3688AccountIndexGuardRoot", root.tc3688AccountIndexGuardRoot?.root.ceiling],
    ["tc3443SessionRetireRoot", root.tc3443SessionRetireRoot?.root.ceiling],
    ["tc3443PortFolderRoot", root.tc3443PortFolderRoot?.root.ceiling],
    ["tc3704OpenKeyPromptRoot", root.tc3704OpenKeyPromptRoot?.root.ceiling],
    ["tc3731ManifestOwnerRoot", root.tc3731ManifestOwnerRoot?.root.ceiling],
    ["tc3443AppIdLineBreakRoot", root.tc3443AppIdLineBreakRoot?.root.ceiling],
    ["tc3549KeptApprovalsRoot", root.tc3549KeptApprovalsRoot?.root.ceiling],
    ["tc3617HostedMcpLeaseRoot", root.tc3617HostedMcpLeaseRoot?.root.ceiling],
    ["tc3947ReplicaRevokeRoot", root.tc3947ReplicaRevokeRoot?.root.ceiling],
    ["tc3801NamedKeysRoot", root.tc3801NamedKeysRoot?.root.ceiling],
    ["tc3969SecretKeyCoverageRoot", root.tc3969SecretKeyCoverageRoot?.root.ceiling],
    ["tc3823BotHistoryKeyRoot", root.tc3823BotHistoryKeyRoot?.root.ceiling],
    ["tc3802SecretKeyCapRoot", root.tc3802SecretKeyCapRoot?.root.ceiling],
    ["tc3862ExplorerOriginRoot", root.tc3862ExplorerOriginRoot?.root.ceiling],
    ["tc3522InvocationRefusalRoot", root.tc3522InvocationRefusalRoot?.root.ceiling],
    ["tc3810ReaderRoot", root.tc3810ReaderRoot?.root.ceiling],
    ["tc3975NamedKeyWarningRoot", root.tc3975NamedKeyWarningRoot?.root.ceiling],
    ["tc4082HostedOwnerRoot", root.tc4082HostedOwnerRoot?.root.ceiling],
    ["tc3891OwnerRegistryRecordRoot", root.tc3891OwnerRegistryRecordRoot?.root.ceiling],
    ["tc4222PermissionLineRoot", root.tc4222PermissionLineRoot?.root.ceiling],
    ["tc4322ReservedKeyRoot", root.tc4322ReservedKeyRoot?.root.ceiling],
    ["tc4329ActivationCauseRoot", root.tc4329ActivationCauseRoot?.root.ceiling],
    ["tc4344OpenKeyAccountSetupRoot", root.tc4344OpenKeyAccountSetupRoot?.root.ceiling],
    ["tc4344HostedOwnerSetupOfferRoot", root.tc4344HostedOwnerSetupOfferRoot?.root.ceiling],
    ["tc3891OwnerRegistryRepairRoot", root.tc3891OwnerRegistryRepairRoot?.root.ceiling],
    ["tc4343OpenKeySkipModalRoot", root.tc4343OpenKeySkipModalRoot?.root.ceiling],
    ["tc3617AcceptedInvocationRoot", root.tc3617AcceptedInvocationRoot?.root.ceiling],
    ["tc3628ClearOwnerRegistryRecordRoot", root.tc3628ClearOwnerRegistryRecordRoot?.root.ceiling],
  ];
  return rows.flatMap(([row, ceiling]) => ceiling === undefined ? [] : [{ row, ceiling }]);
}

/**
 * The newest root row's ceiling is the only active one. Older rows stay in the ledger as history and still
 * validate, but an older, higher row can never shadow a newer, lowered one (#678 lowered the root ceiling).
 */
export function activeRootCeiling(root: Ledger): { row: string; ceiling: GzipSizes } | undefined {
  return rootCeilings(root).at(-1);
}

/**
 * The active root ceiling for one format, or an error when there is none. A ledger with no root row, or an active
 * row without a number for `format`, must fail the gate rather than silently skip it.
 */
export function rootCeilingFor(root: Ledger, format: keyof GzipSizes): { row: string; ceiling: number } | { error: string } {
  const active = activeRootCeiling(root);
  if (active === undefined) return { error: `${format}: no active root ceiling in the ledger; the absolute root gate cannot be skipped.` };
  const ceiling = active.ceiling[format];
  if (typeof ceiling !== "number") return { error: `${format}: active root row ${active.row} has no ceiling for this format; the absolute root gate cannot be skipped.` };
  return { row: active.row, ceiling };
}

/**
 * #606 (security dependency updates), approved by Naomi, 2026-10-19: the kv-storage worker is admitted at exactly the 822,753 B
 * GitHub measured on master 54a2408d (+86 over TC-1475's 822,667). Worker only; nothing else moves.
 */
export const approvedTc606WorkerRatchet: WorkerRatchet = {
  label: "#606 security dependency updates, kv-storage worker exact canonical delta",
  ruling: "#606 (security dependency updates), approved by Naomi, 2026-10-19: raise the kv-storage worker gzip ceiling by exactly 86 B to the canonical CI measurement; no other allowance changes",
  base: "75eb5304",
  sourceCommits: [
    "78aec0e0996a24ff1a06cbcd719728e2342ba5f9",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39326132925",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39326132925/job/118312339066",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39326132925/job/118312339183",
    ],
  },
  worker: { delta: 86, ceiling: 822753 },
  reason: "#606 (security dependency updates, merge 78aec0e0) grew the kv-storage worker by 86 B; #605, #552 and #549 inherited the failure. Its Cargo.lock bumps (serde_with/darling, bs58, tinyvec, rustls, openssl) are the likely cause [inferred from the lockfile diff, not bisected]. The Enforce hashed kv-storage worker gzip ratchet step measured 822,753 gzip -9 bytes against the 822,667 ceiling (headroom -86). Last green master: 75eb5304 (#557).",
};

/**
 * Master drift since 75eb5304, approved by Naomi, 2026-10-19: root index.mjs +405, index.cjs +329 and
 * activation.cjs +1 at the bytes canonical CI printed on the #608 head, on top of TC-1475's ceilings (the
 * +86 worker is the separate tc606WorkerRatchet). Candidates: #606, #605, #552; attribution not bisected.
 */
export const approvedMasterDriftRatchet: MasterDriftRatchet = {
  label: "master drift since 75eb5304 (candidates #606 / #605 / #552, attribution not bisected), exact canonical delta",
  ruling: "Naomi, 2026-10-19 (option A on #608): one cumulative reviewed row for the master drift since 75eb5304, at the bytes canonical CI prints; approved by Naomi, 2026-10-19",
  base: "75eb5304",
  sourceCommits: [
    "78aec0e0996a24ff1a06cbcd719728e2342ba5f9",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39327730885",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39327730885/job/118317792683",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39327730885/job/118317792664",
    ],
  },
  root: {
    delta: { "index.mjs": 405, "index.cjs": 329 },
    ceiling: { "index.mjs": 1475571, "index.cjs": 1403924 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67140 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 1 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "The Phase 1 dist step had not run on master since the kv-storage worker step began aborting first at #606 (78aec0e0); when it ran on #608 it measured root index.mjs 1,475,571 and index.cjs 1,403,924 against the TC-1475 ceilings 1,475,166 and 1,403,595 (+405/+329) and activation.cjs 24,700 against 24,699 (+1). Candidates #606 (security dependency updates), #605, #552; attribution not bisected. The worker is already admitted by tc606WorkerRatchet.",
};

/**
 * sdk-services 3.3.1 pin, approved by Naomi, 2026-10-22: replica.cjs first-import +1 B (the 51,925 / 67,140 /
 * 23,117 / 24,700 optional allowance becomes 51,925 / 67,141 / 23,117 / 24,700) at the bytes canonical CI printed
 * on the #667 head 6bdf2064. Root and worker stay at the master-drift ceilings: both measured with zero delta.
 */
export const approvedTc1789Ratchet: Tc1789Ratchet = {
  label: "sdk-services 3.3.1 pin (#667): replica.cjs first-import +1 B, exact canonical delta",
  ruling: "Approved by Naomi (2026-10-22, policy review relayed by Amos)",
  base: "772940d8",
  sourceCommits: [
    "193b594eee3f0f9c3f0fe9157f74267f8c03f3bf",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39775125638",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39775125638/job/119812005984",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39775125638/job/119812005960",
    ],
  },
  root: {
    delta: { "index.mjs": 0, "index.cjs": 0 },
    ceiling: { "index.mjs": 1475571, "index.cjs": 1403924 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 1 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "CI PR-side build +1 B with no code change (sdk-services 3.3.1 pin; TC-1789 investigation)",
};

/**
 * web-recipient entry, approved by Naomi, 2026-10-22: the root index.mjs / index.cjs ceilings drop from
 * 1,475,571 / 1,403,924 to 1,458,843 / 1,401,918, the bytes canonical CI printed on the #678 code head e244be2c.
 * Master measured 1,475,555 / 1,403,914 (runs 39817162813, 39813052331, 39789112412), so the measured growth
 * against master is -16,712 / -1,996. First-import, activation and worker ceilings are unchanged.
 */
export const approvedTc1757Ratchet: Tc1757Ratchet = {
  label: "web-recipient entry (#678): root ceiling lowered to the measured CI bytes",
  ruling: "Approved by Naomi (2026-10-22, policy review relayed by Amos)",
  base: "368a3d3e7075c0538f0ced9b26d3870c590c81f0",
  sourceCommits: [
    "e244be2c5d83d94b1c1a505b4ea85301f393b4a3",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39817449009",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39817449009/job/119959550450",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39817449009/job/119959550040",
    ],
  },
  root: {
    delta: { "index.mjs": -16712, "index.cjs": -1996 },
    ceiling: { "index.mjs": 1458843, "index.cjs": 1401918 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "web-sdk imports share-sdk's narrow web-recipient entry; root ceiling lowered to measured CI bytes (TC-1757)",
};

/**
 * Replication wiring in its own module (#686, TC-1777), approved by Naomi, 2026-10-22: the root index.mjs /
 * index.cjs ceilings rise from 1,458,843 / 1,401,918 to 1,458,858 / 1,401,947, the bytes canonical CI printed on the
 * #686 code head 187b8a43. Master bc49820c measured 1,458,843 / 1,401,918 (run 39844729108), so the measured
 * growth against master is +15 / +29, the cost of the module boundary. First-import, activation and worker
 * ceilings are unchanged.
 */
export const approvedTc1777Ratchet: Tc1777Ratchet = {
  label: "replication wiring in its own module (#686): root ceiling raised to the measured CI bytes",
  ruling: "Approved by Naomi (2026-10-22, policy review relayed by Amos)",
  base: "bc49820c1417a449041e9801b60c86a63485b55d",
  sourceCommits: [
    "187b8a433a1c02008f066a00e41d36819acbc007",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39855300327",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39855300327/job/120091843728",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39855300327/job/120091844294",
    ],
  },
  root: {
    delta: { "index.mjs": 15, "index.cjs": 29 },
    ceiling: { "index.mjs": 1458858, "index.cjs": 1401947 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "replication wiring moved into its own module; +15 B (mjs) / +29 B (cjs) gzip from the module boundary (TC-1777)",
};

/**
 * expiryMs / hasPermissions / pre-modal decrypt check (#668, TC-1777), approved by Naomi, 2026-10-22: the root
 * index.mjs / index.cjs ceilings rise from 1,458,858 / 1,401,947 to 1,459,030 / 1,402,121, the bytes canonical CI
 * printed on the #668 code head 28585593 merged into master 80d38744, which itself measured 1,458,858 / 1,401,947
 * (run 39859312541). Measured growth against master is +172 / +174. First-import, activation and worker ceilings
 * are unchanged.
 */
export const approvedTc1777ExpiryRatchet: Tc1777ExpiryRatchet = {
  label: "expiryMs, hasPermissions and pre-modal decrypt check (#668): root ceiling raised to the measured CI bytes",
  ruling: "Approved by Naomi (2026-10-22, policy review relayed by Amos)",
  base: "80d387441dbe87e2309a849c653e2d0adecd400b",
  sourceCommits: [
    "28585593a756f65b47f2aa60be240c5fce3dbd9d",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39861366041",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39861366041/job/120112619622",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39861366041/job/120112619857",
    ],
  },
  root: {
    delta: { "index.mjs": 172, "index.cjs": 174 },
    ceiling: { "index.mjs": 1459030, "index.cjs": 1402121 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "expiryMs, hasPermissions and the pre-modal decrypt check add 172 B (mjs) / 174 B (cjs) gzip to each web-sdk root bundle (TC-1777)",
};

/**
 * Developer request log panel (js-sdk #656, TC-848), approved by Naomi, 2026-10-22: the root index.mjs / index.cjs
 * ceilings rise from 1,459,030 / 1,402,121 to 1,462,046 / 1,404,345, the bytes canonical CI printed on the #656 code
 * head aae48af0 merged into master bf510d9f, which itself measured 1,459,030 / 1,402,121. Measured growth against
 * master is +3,016 / +2,224. First-import, activation and worker ceilings are unchanged.
 */
export const approvedTc848PanelRatchet: Tc848PanelRatchet = {
  label: "developer request log panel (#656): root ceiling raised to the measured CI bytes",
  ruling: "Approved by Naomi (2026-10-22, policy review relayed by Amos)",
  base: "bf510d9f226c84bd6fd8d9d018c82e84b1fd2cc8",
  sourceCommits: [
    "aae48af0237b05f8673321b332d533aac7fd1a9b",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39869142170",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39869142170/job/120138846942",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39869142170/job/120138847243",
    ],
  },
  root: {
    delta: { "index.mjs": 3016, "index.cjs": 2224 },
    ceiling: { "index.mjs": 1462046, "index.cjs": 1404345 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "developer request log (TC-848 panel): +3016 B (mjs) / +2224 B (cjs) gzip to each web-sdk root bundle",
};

/**
 * One-hour decrypt default and secret-read coverage (js-sdk #681, TC-1781), approved by Naomi, 2026-10-23: the root
 * index.mjs / index.cjs ceilings rise from 1,462,046 / 1,404,345 to 1,462,349 / 1,404,562, the bytes canonical CI
 * printed on the #681 code head 0e56796c merged into master e88e40e0. Master measured 1,462,046 / 1,404,345 (run
 * 39876022752 on d60f81df, the last code commit under e88e40e0, a [skip ci] release commit). Measured growth against
 * master is +303 / +217. First-import, activation and worker ceilings are unchanged.
 */
export const approvedTc1781DecryptExpiryRatchet: Tc1781DecryptExpiryRatchet = {
  label: "one-hour decrypt default and secret-read coverage (#681): root ceiling raised to the measured CI bytes",
  ruling: "Approved by Naomi (2026-10-23, policy review relayed by Amos)",
  base: "e88e40e003cd2570e80b1a3cd53d0a5531838e42",
  sourceCommits: [
    "0e56796c881a9a294b3c08cb69c5e351dac5855c",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39890426909",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39890426909/job/120208584548",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39890426909/job/120208584544",
    ],
  },
  root: {
    delta: { "index.mjs": 303, "index.cjs": 217 },
    ceiling: { "index.mjs": 1462349, "index.cjs": 1404562 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "one-hour decrypt default and secret-read coverage: +303 B (mjs) / +217 B (cjs) gzip to each web-sdk root bundle (TC-1781)",
};

/**
 * Non-transferable share option (js-sdk #687, TC-1801), approved by Naomi, 2026-10-23: the root index.mjs / index.cjs
 * ceilings rise from 1,462,349 / 1,404,562 to 1,462,375 / 1,404,597, the bytes canonical CI printed on the #687 code
 * head 8109b636 merged into master 51ee7f0e (the merge base). Master measured 1,462,349 / 1,404,562 (run 39893524824
 * on 7b92156e). Measured growth against master is +26 / +35. First-import, activation and worker ceilings are unchanged.
 */
export const approvedTc1801NonTransferableShareRatchet: Tc1801NonTransferableShareRatchet = {
  label: "non-transferable share option (#687): root ceiling raised to the measured CI bytes",
  ruling: "Approved by Naomi (2026-10-23, policy review relayed by Amos)",
  base: "51ee7f0e9aa7a382d5150a7f1c20e9b64b36409b",
  sourceCommits: [
    "8109b636fbc6b21a56d11a17ea8d97d860a8435b",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39896378690",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39896378690/job/120227697556",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39896378690/job/120227697563",
    ],
  },
  root: {
    delta: { "index.mjs": 26, "index.cjs": 35 },
    ceiling: { "index.mjs": 1462375, "index.cjs": 1404597 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "non-transferable share option: +26 B (mjs) / +35 B (cjs) gzip to each web-sdk root bundle (TC-1801)",
};

/**
 * Credential discovery default and typed error (js-sdk #690, TC-1807), approved by Naomi, 2026-10-23: the root index.mjs /
 * index.cjs ceilings rise from 1,462,375 / 1,404,597 to 1,462,456 / 1,404,685, the bytes canonical CI printed on the #690
 * code head 3ca75b89 (master 437ca159 merged in; 437ca159 is the merge base). Master measured 1,462,375 / 1,404,597 (runs
 * 39900520931 on 0c09d7be and 39902544500 on 437ca159). Measured growth against master is +81 / +88. First-import,
 * activation and worker ceilings are unchanged.
 */
export const approvedTc1807CredentialDiscoveryRatchet: Tc1807CredentialDiscoveryRatchet = {
  label: "credential discovery default and typed error (#690): root ceiling raised to the measured CI bytes",
  ruling: "Approved by Naomi (2026-10-23, policy review relayed by Amos)",
  base: "437ca1593cb9b41029409d154b724a64753625bc",
  sourceCommits: [
    "3ca75b89172289ef1fa3d780d42ae57181e25e67",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39904276924",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39904276924/job/120252519592",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39904276924/job/120252519405",
    ],
  },
  root: {
    delta: { "index.mjs": 81, "index.cjs": 88 },
    ceiling: { "index.mjs": 1462456, "index.cjs": 1404685 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 822753 },
  reason: "credential discovery default and typed error: +81 B (mjs) / +88 B (cjs) gzip to each web-sdk root bundle (TC-1807)",
};

/**
 * Replica worker narrow imports (js-sdk #694, TC-1827), approved by Naomi, 2026-10-23: the hashed kv-storage worker
 * ceiling (`MAX_WORKER_GZIP_BYTES`) drops from 822,753 to 776,128, the bytes canonical CI printed on the #694 code head
 * 7a7303a8 (merge base 6076581d). Master measured 822,753 (run 39908208344 on d867b7ac), so the measured growth against
 * master is -46,625. Root, first-import and activation ceilings are unchanged; their deltas are the measured ones.
 */
export const approvedTc1827WorkerRatchet: Tc1827WorkerRatchet = {
  label: "replica worker narrow imports (#694): kv-storage worker ceiling lowered to the measured CI bytes",
  ruling: "Approved by Naomi (2026-10-23, policy review relayed by Amos)",
  base: "6076581dcf13a6a0395b0f8798c6b6bf22928088",
  sourceCommits: [
    "7a7303a8afdc81910adbfa7b6485d2acc07617cd",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39943720009",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39943720009/job/120381124294",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39943720009/job/120381124041",
    ],
  },
  root: {
    delta: { "index.mjs": 0, "index.cjs": 0 },
    ceiling: { "index.mjs": 1462456, "index.cjs": 1404685 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": -1 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": -1, "activation.cjs": -2 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: -46625, ceiling: 776128 },
  reason: "replica workers import only the KV service: -46625 B gzip to the kv-storage worker (TC-1827)",
};

/**
 * Replica worker ratchet (TC-1827 follow-up), requested by Naomi, 2026-10-23: `replica.worker.js` had no size ceiling;
 * `MAX_REPLICA_WORKER_GZIP_BYTES` is the 770,093 gzip bytes canonical CI printed on the code head f2e2f9fc (merge base
 * dc615834, after #694). That head changes no worker input, so the delta against the merge base is 0.
 */
export const approvedTc1827ReplicaWorkerRatchet: Tc1827ReplicaWorkerRatchet = {
  label: "replica worker size ratchet (TC-1827 follow-up): first replica.worker.js ceiling at the measured CI bytes",
  ruling: "Requested by Naomi (2026-10-23, relayed by Amos): the exact canonical CI bytes, zero headroom",
  base: "dc61583428a04aa87eb0c0d6aebb656a698a5b0f",
  sourceCommits: [
    "f2e2f9fcc16842bfa3e30c71eae9de271405fdae",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39949887460",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39949887460/job/120401498637",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39949887460/job/120401498914",
    ],
  },
  worker: { delta: 0, ceiling: 770093 },
  reason: "replica.worker.js had no size ratchet; its ceiling is the 770093 B gzip canonical CI measured (TC-1827)",
};

/**
 * SQL and DuckDB request-size error codes (js-sdk #693, TC-1823), approved by Naomi, 2026-10-23: the root index.mjs /
 * index.cjs ceilings rise from 1,462,456 / 1,404,685 to 1,462,556 / 1,404,793, the bytes canonical CI printed on the #693
 * code head c35e2688 (merge base d3da8654, master's tip). Measured growth against master is +100 / +108, shrunk from
 * +1,273 / +331 at 198771bb. First-import, activation and worker ceilings are unchanged.
 */
export const approvedTc1823SizeCodeRatchet: Tc1823SizeCodeRatchet = {
  label: "SQL and DuckDB request-size error codes (#693): root ceiling raised to the measured CI bytes; master 1462456/1404685 → 1462556/1404793; shrunk from +1273/+331 (198771bb) to +100/+108",
  ruling: "Approved by Naomi (2026-10-23, policy review relayed by Amos)",
  base: "d3da865460ad4b0b51bad753bddd8f89518db238",
  sourceCommits: [
    "c35e268879bf5e30447f9335229dda4d64361bdb",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39978157827",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39978157827/job/120498120597",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/39978157827/job/120498121108",
    ],
  },
  root: {
    delta: { "index.mjs": 100, "index.cjs": 108 },
    ceiling: { "index.mjs": 1462556, "index.cjs": 1404793 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "SQL and DuckDB request-size error codes: +100 B (mjs) / +108 B (cjs) gzip to each web-sdk root bundle (TC-1823)",
};

/**
 * Credential consumer core (js-sdk #679, TC-712 PR-A), approved by Naomi, 2026-10-23: the root index.mjs / index.cjs
 * ceilings rise from 1,462,556 / 1,404,793 to 1,462,632 / 1,404,864, the bytes canonical CI printed on the #679 code
 * head 20a35591 (merge base 43c5bea9, master's tip). Measured growth against the previous newest row is +76 / +71.
 * First-import, activation and worker ceilings are unchanged.
 */
export const approvedTc712CredentialCoreRatchet: Tc712CredentialCoreRatchet = {
  label: "credential consumer core (#679, TC-712 PR-A): root ceiling raised to the measured CI bytes; newest row 1462556/1404793 → 1462632/1404864 (+76/+71)",
  ruling: "Approved by Naomi (2026-10-23, policy review relayed by Amos)",
  base: "43c5bea9cd6e9409e2e8094de30d302de9aa94a5",
  sourceCommits: [
    "20a35591ac263358270ae28fd8ad7013af74d861",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40002503111",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40002503111/job/120581943143",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40002503111/job/120581942872",
    ],
  },
  root: {
    delta: { "index.mjs": 76, "index.cjs": 71 },
    ceiling: { "index.mjs": 1462632, "index.cjs": 1404864 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "credential consumer core: +76 B (mjs) / +71 B (cjs) gzip to each web-sdk root bundle (TC-712)",
};

/**
 * Decrypt grants on the standard grant expiry (js-sdk #707, TC-1781), approved by Naomi, 2026-10-23: the root index.mjs /
 * index.cjs ceilings fall from 1,462,632 / 1,404,864 to 1,462,319 / 1,404,635, the bytes canonical CI printed on the
 * #707 code head 218d4a83 (Replica run 40030915569). Measured change against the previous newest row is -313 / -229.
 * First-import, activation and worker ceilings are unchanged.
 */
export const approvedTc1781DecryptStandardExpiryRatchet: Tc1781DecryptStandardExpiryRatchet = {
  label: "decrypt grants use the standard grant expiry again (node and web): root -313/-229; ceilings set to the exact CI bytes at 218d4a83 (run 40030915569)",
  ruling: "Approved by Naomi (2026-10-23, policy review relayed by Amos)",
  base: "f543b70ccd18bfde7324b3323af07d36450f5300",
  sourceCommits: [
    "218d4a83fc7771818d1f7d1f674b81e7163d6d07",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40030915569",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40030915569/job/120678658559",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40030915569/job/120678658540",
    ],
  },
  root: {
    delta: { "index.mjs": -313, "index.cjs": -229 },
    ceiling: { "index.mjs": 1462319, "index.cjs": 1404635 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "decrypt grants use the standard grant expiry again (node and web): root -313/-229; ceilings set to the exact CI bytes at 218d4a83 (run 40030915569)",
};

/**
 * Manifest limit guards (js-sdk #702, TC-1855), approved by Naomi, 2026-10-24 (accepted ~+168 B CJS to keep every guard):
 * the root index.mjs / index.cjs ceilings rise from 1,462,319 / 1,404,635 to 1,462,474 / 1,404,741, the bytes canonical CI
 * printed on the #702 merged head 657abe77 (Replica run 40058867098). Measured change against the previous newest row is
 * +155 / +106. First-import, activation and worker ceilings are unchanged.
 */
export const approvedTc1855ManifestLimitGuardRatchet: Tc1855ManifestLimitGuardRatchet = {
  label: "refuse manifest permissions that carry a limit (TC-1855, #702): guards on both runtime-permission paths, +155 B mjs / +106 B cjs gzip",
  ruling: "Approved by Naomi (2026-10-24; accepted ~+168 B CJS to keep every guard; judge by the CJS delta)",
  base: "9a5eed8fee222c091d823e3f1c49127011408693",
  sourceCommits: [
    "657abe77d520e8174e1394daf5911847bd2ff57d",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40058867098",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40058867098/job/120767792065",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40058867098/job/120767792128",
    ],
  },
  root: {
    delta: { "index.mjs": 155, "index.cjs": 106 },
    ceiling: { "index.mjs": 1462474, "index.cjs": 1404741 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "refuse manifest permissions that carry a limit (TC-1855, #702): guards on both runtime-permission paths, +155 B mjs / +106 B cjs gzip",
};

/**
 * Browser SIWE domain and URI (js-sdk #604, TC-1488), approved by Naomi, 2026-10-24: the root index.mjs / index.cjs
 * ceilings rise from 1,462,474 / 1,404,741 to 1,462,509 / 1,404,776, the bytes canonical CI printed on the #604 head
 * aaa4ce3e (Replica run 40089434307). Measured change against the previous newest row is +35 / +35. First-import,
 * activation and worker ceilings are unchanged.
 */
export const approvedTc1488SiweDomainUriRatchet: Tc1488SiweDomainUriRatchet = {
  label: "the browser SIWE domain and URI follow the page origin (TC-1488, #604): +35 B mjs / +35 B cjs gzip",
  ruling: "Approved by Naomi (2026-10-24; exact canonical CI bytes, no headroom)",
  base: "8e431447f23a164da75faed067d4b16af5c77ef0",
  sourceCommits: [
    "aaa4ce3e6c9182c8022aaff3511c9f2144a5b756",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40089434307",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40089434307/job/120858912359",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40089434307/job/120858912529",
    ],
  },
  root: {
    delta: { "index.mjs": 35, "index.cjs": 35 },
    ceiling: { "index.mjs": 1462509, "index.cjs": 1404776 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "the browser SIWE domain and URI follow the page origin (TC-1488, #604): +35 B mjs / +35 B cjs gzip",
};

/**
 * Short links v=4 (js-sdk #708, TC-1737), approved by Naomi: the root index.cjs ceiling goes from 1,404,776 to 1,404,942
 * (+166), the bytes canonical CI printed on the #708 head 8d15cd61 (Replica run 40136320965). The index.mjs ceiling stays
 * 1,462,509: CI measured 1,461,950 there, within the TC-1985 gzip-alignment swing. The worker ceilings are unchanged
 * (776,128 and 770,093): the kv-storage and replica workers measured those bytes on the #708 head 8df0083d after the
 * replica's sdk-services pin moved to 3.6.1 (Replica run 40141627657). First-import and activation ceilings are unchanged.
 */
export const approvedTc1737ShortLinkLazyChunkRatchet: Tc1737ShortLinkLazyChunkRatchet = {
  label: "short links v=4 (TC-1737, #708): root index.cjs +166 B gzip, index.mjs ceiling carried, worker ceilings unchanged",
  ruling: "Approved by Naomi (index.cjs at the exact CI bytes of run 40136320965, no headroom; index.mjs ceiling kept; worker ceilings unchanged, measured in run 40141627657)",
  base: "e6aad66159e81b47c937da584a4c7f019be54100",
  sourceCommits: [
    "8d15cd6123fd37924db59065e1317682dbff2772",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40136320965",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40136320965/job/120998491772",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40136320965/job/120998491418",
    ],
  },
  root: {
    delta: { "index.mjs": 0, "index.cjs": 166 },
    ceiling: { "index.mjs": 1462509, "index.cjs": 1404942 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "index.cjs grew by 166 B from the short-link code in sdk-core/share-envelope; index.mjs measured 1461950 in CI run 40136320965 and its ceiling is not lowered (within the TC-1985 gzip-alignment swing); the worker bundles are unchanged after the replica's sdk-services pin moved to 3.6.1 (TC-2014)",
};

/**
 * Invocation signing consistency (js-sdk #721, TC-1910), approved by Naomi: the root index.cjs ceiling goes from 1,404,942
 * to 1,405,179 (+237), the bytes canonical CI printed on the #721 head f5f76a58 (Replica run 40176697796). The index.mjs
 * ceiling stays 1,462,509: CI measured 1,462,173 there. The worker, first-import and activation ceilings are unchanged.
 */
export const approvedTc1910SigningConsistencyRatchet: Tc1910SigningConsistencyRatchet = {
  label: "invocation signing consistency (TC-1910, #721): root index.cjs +237 B gzip, index.mjs ceiling carried",
  ruling: "Approved by Naomi (index.cjs at the exact CI bytes of run 40176697796, no headroom; index.mjs ceiling carried; worker ceilings unchanged)",
  base: "be28faab7608bf12ef4308666c3163b5ccceda93",
  sourceCommits: [
    "f5f76a58f87afda5054969847c716bfac63fbbf3",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40176697796",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40176697796/job/121118801100",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40176697796/job/121118801300",
    ],
  },
  root: {
    delta: { "index.mjs": 0, "index.cjs": 237 },
    ceiling: { "index.mjs": 1462509, "index.cjs": 1405179 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "signing-consistency fix plus the approved recovery hint; smallest version that keeps every existing test; index.mjs measured 1,462,173 (ceiling carried)",
};

/**
 * Settings panel launcher, host and toasts (js-sdk #731, TC-848), approved by Naomi: the root index.mjs ceiling goes from
 * 1,462,509 to 1,464,178 (+1669) and index.cjs from 1,405,179 to 1,406,007 (+828), the bytes canonical CI printed on the
 * #731 head 5d8535af (run 40220911012). The worker, first-import and activation ceilings are carried unchanged.
 */
export const approvedTc848SettingsPanelRatchet: Tc848SettingsPanelRatchet = {
  label: "settings panel launcher, host and toasts (TC-848, #731): root index.mjs +1669 B, index.cjs +828 B gzip",
  ruling: "Approved by Naomi (exact CI bytes of run 40220911012 on 5d8535af; first import, activation and worker carried)",
  base: "b90a608ea0b079073845e0a0995f0c55e529d3af",
  sourceCommits: [
    "5d8535af1444d636029eb0733229006c2249b444",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40220911012",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40220911012/job/121252076932",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40220911012/job/121252076746",
    ],
  },
  root: {
    delta: { "index.mjs": 1669, "index.cjs": 828 },
    ceiling: { "index.mjs": 1464178, "index.cjs": 1406007 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "panel eager launcher, host and toasts; both figures include gzip alignment against the inline wasm payload (TC-1985).",
};

/**
 * Named-keys CLI sign-in report (js-sdk #739, TC-2034), approved by Naomi: the root index.mjs ceiling goes from
 * 1,464,178 to 1,464,317 (+139) and index.cjs from 1,406,007 to 1,406,152 (+145), the exact bytes canonical CI printed
 * on the #739 head 331a52de (run 40240409880). Worker, first-import and activation ceilings are carried unchanged.
 */
export const approvedTc2034NamedKeysCliRatchet: Tc2034NamedKeysCliRatchet = {
  label: "node-sdk reports whether sign-in's bootstrap created the encryption network (CLI named keys, TC-2034, #739)",
  ruling: "Approved by Naomi (exact canonical CI bytes at run 40240409880; no headroom)",
  base: "d01d67c02ef6587295212f507863d164f05961f9",
  sourceCommits: [
    "331a52de6b06a350cd62f149d74b6ebe315bc0c5",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40240409880",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40240409880/job/121310795747",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40240409880/job/121310795576",
    ],
  },
  root: {
    delta: { "index.mjs": 139, "index.cjs": 145 },
    ceiling: { "index.mjs": 1464317, "index.cjs": 1406152 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 51925, "replica.cjs": 67141 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "node-sdk reports whether sign-in's bootstrap created the encryption network (named-keys CLI)",
};

/** Canonical CI run 40247206055: opt-in prefix sync raises root and first-import ceilings; activation and workers are unchanged. */
export const approvedTc2043SyncScopeRatchet: Tc2043SyncScopeRatchet = {
  label: "replication syncScope opt-in (TC-2043, #742)",
  ruling: "Approved by Naomi (exact canonical CI bytes at run 40247206055; no headroom)",
  base: "ddfb8bb54f1d977718631735b5fc4aac3b84e9a3",
  sourceCommits: ["f6740607a9c5ef1ac9b979388add8515aea7e929"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40247206055",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40247206055/job/121331195222",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40247206055/job/121331195022",
    ],
  },
  root: {
    delta: { "index.mjs": 41, "index.cjs": 30 },
    ceiling: { "index.mjs": 1464358, "index.cjs": 1406182 },
  },
  firstImport: {
    delta: { "replica.mjs": 40, "replica.cjs": 39 },
    ceiling: { "replica.mjs": 51965, "replica.cjs": 67178 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23117, "activation.cjs": 24700 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "opt-in `replication.syncScope: 'prefixes'` keeps sign-in kv/sync on declared prefixes when the manifest grants root KV (TinyCloud Home).",
};

/** Canonical CI run 40303939643: root, first import and activation rise by the approved deltas; worker is unchanged. */
export const approvedTc1888PurgeLocalCopyRatchet: Tc1888PurgeLocalCopyRatchet = {
  label: "sign-out erases the local copy and purgeLocalCopy (TC-1888, #728)",
  ruling: "Approved by Naomi (exact canonical CI bytes at run 40303939643; no headroom)",
  base: "bd41ce30df6cad86ce501a2230ecd2afebef2e66",
  sourceCommits: ["36dd6e5061735907e200222fc5cac362076d024d"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40303939643",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40303939643/job/121508294847",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40303939643/job/121508294935",
    ],
  },
  root: {
    delta: { "index.mjs": 271, "index.cjs": 274 },
    ceiling: { "index.mjs": 1464629, "index.cjs": 1406456 },
  },
  firstImport: {
    delta: { "replica.mjs": 409, "replica.cjs": 393 },
    ceiling: { "replica.mjs": 52374, "replica.cjs": 67571 },
  },
  activation: {
    delta: { "activation.mjs": 270, "activation.cjs": 261 },
    ceiling: { "activation.mjs": 23386, "activation.cjs": 24959 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "sign-out and account switch erase the local copy with an SDK retry and a failure event; the minimum reviewed shape; optional code in the replica chunk.",
};

/** Manifest named keys (js-sdk #748, TC-1977), approved by Naomi: root index.mjs 1,464,629 -> 1,467,294 (+2,665) and index.cjs 1,406,456 -> 1,409,264 (+2,808), the exact deltas canonical CI printed on head 796fdd2a (run 40318285314). Worker is unchanged; first-import and activation deltas are 0, so their ceilings are the tc1888 caps. */
export const approvedTc1977ManifestKeysRatchet: Tc1977ManifestKeysRatchet = {
  label: "sdk: manifest named keys (TC-1977, #748): +2,665 B mjs / +2,808 B cjs gzip",
  ruling: "Approved by Naomi (measured at run 40318285314 within 10 bytes of the approved +2,666/+2,814; no headroom)",
  base: "5467d1248b20e59d3b7eca508da417c2b35316b3",
  sourceCommits: [
    "796fdd2a13c0f6b0e6f767e0347151c0cbaf84fe",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40318285314",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40318285314/job/121556330989",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40318285314/job/121556331284",
    ],
  },
  root: {
    delta: { "index.mjs": 2665, "index.cjs": 2808 },
    ceiling: { "index.mjs": 1467294, "index.cjs": 1409264 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52374, "replica.cjs": 67571 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23386, "activation.cjs": 24959 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "manifest named keys: the `keys` block, key resource derivation and sign-in abilities (TC-1977)",
};

/** Panel background-read ability gating (TC-2038). Root delta +12 mjs / +9 cjs is the measured excess over the TC-1977 root ceiling in canonical CI run 40331788730 on head 1381ddff663cb62f63c4dee95293fcbc12d673d5: current index.mjs 1467306 vs TC-1977 1467294, index.cjs 1409273 vs TC-1977 1409264. First-import and activation match the measured values; worker ceiling is carried from TC-1977 and is not separately measured. */
export const approvedTc2038PanelPrefetchRatchet: Tc2038PanelPrefetchRatchet = {
  label: "sdk: panel prefetch ability gating (TC-2038): +12 B mjs / +9 B cjs gzip",
  ruling: "Approved by Naomi (measured at run 40331788730 within 10 bytes of the approved +15/+4; no headroom)",
  base: "c59bcd3ac04c18583025d402283aa687545ab9f3",
  sourceCommits: [
    "1381ddff663cb62f63c4dee95293fcbc12d673d5",
  ],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40331788730",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40331788730/job/121602802896",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40331788730/job/121602802667",
    ],
  },
  root: {
    delta: { "index.mjs": 12, "index.cjs": 9 },
    ceiling: { "index.mjs": 1467306, "index.cjs": 1409273 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52374, "replica.cjs": 67571 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23386, "activation.cjs": 24959 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "panel background reads (account index, delegation query, storage status) go out only when the session holds the matching ReCap ability (TC-2038)",
};


/** Canonical CI run 40316432428 (TC-2005, #745): root index.mjs rises by 52 bytes; index.cjs, first import, activation and worker are unchanged. */
export const approvedTc2005RevokeWindowRatchet: Tc2005RevokeWindowRatchet = {
  label: "node-sdk owner revocation window (TC-2005, #745): +52 B mjs / +0 B cjs gzip",
  ruling: "Approved by Naomi (exact CI bytes at run 40316432428; ceilings measured on the merged master within 10 bytes)",
  base: "dc74efaad0363281b19dc389e3a6a5467cfde2cb",
  sourceCommits: ["e7706b989018cad874da7e6577558c566359c5a2"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40316432428",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40316432428/job/121550076548",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40316432428/job/121550076779",
    ],
  },
  root: {
    delta: { "index.mjs": 52, "index.cjs": 0 },
    ceiling: { "index.mjs": 1467358, "index.cjs": 1409273 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52374, "replica.cjs": 67571 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23386, "activation.cjs": 24959 },
  },
  worker: { delta: 0, ceiling: 776128 },
  reason: "the owner revocation window extends; one constant in node-sdk (TC-2005)",
};

/** Canonical CI run 40343675308 (TC-2096, #759): the kv-storage worker rises by 340 bytes and replica.worker.js by 323; root is unchanged. Replica first import +279/+275 and activation -2/-2 were measured at run 40348732196 (Node 22 sqlite+postgres identical). */
export const approvedTc2096RepairBackoffRatchet: Tc2096RepairBackoffRatchet = {
  label: "capped replica repair backoff (TC-2096, #759): kv-storage worker +340 B, replica worker +323 B gzip, replica first import +279/+275 B, activation -2/-2 B",
  ruling: "Approved by Naomi (exact canonical CI bytes at runs 40343675308 and 40348732196; no headroom)",
  base: "dc74efaad0363281b19dc389e3a6a5467cfde2cb",
  sourceCommits: ["c6b4703d15cb8b711f16629d8ee0fe2da1b3c675"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40343675308",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40343675308/job/121644785274",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40343675308/job/121644785810",
    ],
  },
  root: {
    delta: { "index.mjs": 0, "index.cjs": 0 },
    ceiling: { "index.mjs": 1467358, "index.cjs": 1409273 },
  },
  firstImport: {
    delta: { "replica.mjs": 279, "replica.cjs": 275 },
    ceiling: { "replica.mjs": 52653, "replica.cjs": 67846 },
  },
  activation: {
    delta: { "activation.mjs": -2, "activation.cjs": -2 },
    ceiling: { "activation.mjs": 23386, "activation.cjs": 24959 },
  },
  worker: { delta: 340, ceiling: 776468 },
  replicaWorker: { delta: 323, ceiling: 770416 },
  reason: "the replica retries a value it could not verify with growing gaps and gives up after five tries (TC-2096)",
};

/** Canonical CI run 40348214990 (TC-2072, #754): root index.mjs is carried (delta 0) and index.cjs rises by 8 bytes over TC-2096; first import, activation and worker carry TC-2096's ceilings. */
export const approvedTc2072LocationGuardRatchet: Tc2072LocationGuardRatchet = {
  label: "constructing TinyCloudWeb without a location skips UI client registration (TC-2072, #754): +0 B mjs / +8 B cjs gzip",
  ruling: "Approved by Naomi (measured at run 40348214990 within 10 bytes of the approved +7/+7; the mjs ceiling is carried)",
  base: "5467d1248b20e59d3b7eca508da417c2b35316b3",
  sourceCommits: ["1b6b4fddd31630f0287464808feb1ef82e449ef6"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40348214990",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40348214990/job/121660792942",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40348214990/job/121660792806",
    ],
  },
  root: {
    delta: { "index.mjs": 0, "index.cjs": 8 },
    ceiling: { "index.mjs": 1467358, "index.cjs": 1409281 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52653, "replica.cjs": 67846 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23386, "activation.cjs": 24959 },
  },
  worker: { delta: 0, ceiling: 776468 },
  replicaWorker: { delta: 0, ceiling: 770416 },
  reason: "constructing TinyCloudWeb without a location skips UI client registration (TC-2072)",
};

/** Canonical CI run 40366506455 measured the kv-storage worker +71 bytes and the replica worker +51 bytes (TC-2096, #761). Canonical CI run 40370497109 measured the replica first import +104/+111 bytes and IDB activation +26/+22 bytes on this row's head (sqlite and postgres identical). The root is carried at the TC-2072 ceilings with zero delta. */
export const approvedTc2096LazyContentRatchet: Tc2096LazyContentRatchet = {
  label: "lazy content fetch (TC-2096, #761): kv-storage worker +71 B, replica worker +51 B, replica first import +104/+111 B, activation +26/+22 B gzip; root unchanged",
  ruling: "Worker bytes measured at canonical CI run 40366506455; replica first-import and activation bytes measured at canonical CI run 40370497109 (sqlite and postgres identical); exact-byte approval by Naomi",
  base: "7ed3546aa5211798aef89bdc0414131f2d7af6fb",
  sourceCommits: ["10470576f0f2b2abbec3fb760a199e046929c5af"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40370497109",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40370497109/job/121739610898",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40370497109/job/121739611355",
    ],
  },
  root: {
    delta: { "index.mjs": 0, "index.cjs": 0 },
    ceiling: { "index.mjs": 1467358, "index.cjs": 1409281 },
  },
  firstImport: {
    delta: { "replica.mjs": 104, "replica.cjs": 111 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 26, "activation.cjs": 22 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 71, ceiling: 776539 },
  replicaWorker: { delta: 51, ceiling: 770467 },
  reason: "lazy content fetch syncs entry names without downloading values; reads of values the replica does not hold go to the network (TC-2096)",
};

/** Canonical CI run 40385555260 (TC-2113, #763; measured at 2cd7543e): root index.mjs rises 1641 B and index.cjs 1241 B over TC-2096's lazy-content root ceilings (1467358 / 1409281); first import, activation and worker carry the lazy row's ceilings with zero delta. */
export const approvedTc2113PanelGrantRatchet: Tc2113PanelGrantRatchet = {
  label: "panel button asks for the missing delegation-list permission (TC-2113, #763): +1641 B mjs / +1241 B cjs gzip",
  ruling: "Approved by Naomi (root ~+1,638 mjs / +1,397 cjs gz; measured at run 40385555260 at 2cd7543e: +1,641 / +1,241, within ±10 B)",
  base: "3b372a100fa7841d9a359d8f5d2f5995588e93e4",
  sourceCommits: ["20a872e061bf2818a7234b9dbe1b6dc29e497e3d"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40385555260",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40385555260/job/121792750507",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40385555260/job/121792750969",
    ],
  },
  root: {
    delta: { "index.mjs": 1641, "index.cjs": 1241 },
    ceiling: { "index.mjs": 1468999, "index.cjs": 1410522 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "the panel button asks for the missing delegation-list permission (TC-2113)",
};

/** Canonical CI run 40398188413 measured TinyCloudWeb._init reading window.location defensively at bad61a5c: root +1 mjs / +3 cjs gzip (TC-2127, #764). The worker and replica-worker ceilings are carried from the panel-grant row (TC-2113) with zero delta. */
export const approvedTc2127WindowLocationRatchet: Tc2127WindowLocationRatchet = {
  label: "TinyCloudWeb reads the SIWE domain without a window location (TC-2127, #764): +1 B mjs / +3 B cjs gzip",
  ruling: "Approved by Naomi (root +1 mjs / +3 cjs gz; measured at run 40398188413 at bad61a5c)",
  base: "533992691700b413fe64e1a9e9bfbca0f1f576b9",
  sourceCommits: ["134bc7b152166a617997a85851ebad98e62c93c0"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40398188413",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40398188413/job/121836727416",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40398188413/job/121836727922",
    ],
  },
  root: {
    delta: { "index.mjs": 1, "index.cjs": 3 },
    ceiling: { "index.mjs": 1469000, "index.cjs": 1410525 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TinyCloudWeb._init reads the SIWE domain defensively when window.location is absent (TC-2127)",
};

/** Canonical CI run 40405133617 measured signInWithOpenKey on head 1d937c89 (after master merge), over the window location row (TC-2127, #764): root +957 mjs / +1025 cjs gzip over TC-2127 (TC-1977, #747). The worker and replica-worker ceilings are carried from TC-2127 with zero delta. */
export const approvedTc1977OpenKeySigninRatchet: Tc1977OpenKeySigninRatchet = {
  label: "signInWithOpenKey for the node SDK and web SDK (TC-1977, #747): +957 B mjs / +1025 B cjs gzip",
  ruling: "Approved by Naomi (root +955 mjs / +1,027 cjs gz at run 40398554596; stacked measurement at run 40405133617 at 1d937c89: +957 / +1,025, within ±10 B)",
  base: "f926276e5c97c36e3dbff5c18accbcddbb11e56b",
  sourceCommits: ["a21c5edce78ff53dcd3e075ef1658a092f931052"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40405133617",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40405133617/job/121860849330",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40405133617/job/121860849456",
    ],
  },
  root: {
    delta: { "index.mjs": 957, "index.cjs": 1025 },
    ceiling: { "index.mjs": 1469957, "index.cjs": 1411550 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "signInWithOpenKey adds the OpenKey sign-in path to the node and web SDKs (TC-1977)",
};

/** Predicted canonical bytes for the iPhone panel safe-area and ui.setButtonVisible (TC-2130, #765): TC-1977 plus +303 mjs / +282 cjs measured at run 40410108641 on head 89ef6f52; CI at the merged head is the authority. Worker and replica-worker ceilings are carried from TC-1977 with zero delta. */
export const approvedTc2130PanelIphoneRatchet: Tc2130PanelIphoneRatchet = {
  label: "iPhone panel safe-area and ui.setButtonVisible (TC-2130, #765): +303 B mjs / +282 B cjs gzip",
  ruling: "Approved by Naomi (root ~+344 mjs / +303 cjs gz; measured +303 / +282 stacked on #747 at run 40410108641 at 89ef6f52)",
  base: "33b16c5569efa4aa8458ee9ea4b2c53da8c2c820",
  sourceCommits: ["517e67264730211ea4df9b3225b842000578185b"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40410108641",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40410108641/job/121878363620",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40410108641/job/121878363692",
    ],
  },
  root: {
    delta: { "index.mjs": 303, "index.cjs": 282 },
    ceiling: { "index.mjs": 1470260, "index.cjs": 1411832 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "iPhone panel safe-area and ui.setButtonVisible (TC-2130)",
};

/** Predicted-then-measured canonical bytes for the isAppKeyHostBound export (TC-1977, #767): TC-2130 plus +55 mjs / +171 cjs measured at run 40419335009 on head 32ed8997. Worker and replica-worker ceilings are carried from TC-2130 with zero delta. */
export const approvedTc1977HostBindingRatchet: Tc1977HostBindingRatchet = {
  label: "isAppKeyHostBound export for the node SDK and web SDK (TC-1977, #767): +55 B mjs / +171 B cjs gzip",
  ruling: "Approved by Naomi (root +55 mjs / +171 cjs gz; measured at run 40419335009 at 32ed8997)",
  base: "c91a76fd298c1ee0ae68f56b2dca6506bf77ac2c",
  sourceCommits: ["32ed899747876650da43fe204d7f61434902dd12"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40419335009",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40419335009/job/121909541826",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40419335009/job/121909542255",
    ],
  },
  root: {
    delta: { "index.mjs": 55, "index.cjs": 171 },
    ceiling: { "index.mjs": 1470315, "index.cjs": 1412003 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "isAppKeyHostBound export for the node SDK and web SDK (TC-1977)",
};

export const approvedTc2132IssuedDelegationsRatchet: Tc2132IssuedDelegationsRatchet = {
  label: "delegations the delegate key issued: list and revoke, lazy-loaded (TC-2132, #766): +335 B mjs / +489 B cjs gzip",
  ruling: "Approved by Naomi (root ~+339 mjs / +360 cjs gz; measured +335 / +489 at run 40423860053 at 49f3665a, re-stacked on #767; stack-drift rule)",
  base: "9072053988179864d89ef9fb04e707ba66398a42",
  sourceCommits: ["49f3665ac1d66fe5f77cd28e9311329ba4970074"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40423860053",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40423860053/job/121924641880",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40423860053/job/121924641891",
    ],
  },
  root: {
    delta: { "index.mjs": 335, "index.cjs": 489 },
    ceiling: { "index.mjs": 1470650, "index.cjs": 1412492 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "delegations the delegate key issued: list and revoke, lazy-loaded (TC-2132)",
};

export const approvedTc2140ExactKeyDelegationRatchet: Tc2140ExactKeyDelegationRatchet = {
  label: "delegateTo exact named-key decrypt child (TC-2140, #769): +1204 B mjs / +142 B cjs gzip",
  ruling: "Approved by Naomi (up to +1,300 mjs / +350 cjs gz at CI bytes; measured +1,204 / +142 at run 40435549067 at f1678054, stand-alone on master 98b27a873; stack-drift rule)",
  base: "98b27a8731798bc3af3a56df1a54a1212f1ab74a",
  sourceCommits: ["f167805418040cbead1b4c850af0f6fa751d1474"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40435549067",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40435549067/job/121963239730",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40435549067/job/121963239909",
    ],
  },
  root: {
    delta: { "index.mjs": 1204, "index.cjs": 142 },
    ceiling: { "index.mjs": 1471854, "index.cjs": 1412634 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "delegateTo exact named-key decrypt child (TC-2140)",
};
export const approvedTc2202AgentShareReceiveRatchet: Tc2202AgentShareReceiveRatchet = {
  label: "recipient-agent share receive, exact V3 email leaf decrypt (TC-2202, #781)",
  ruling: "Approved by Naomi (TC-858 comment 4fb35c92): exact root ceilings 1,474,783/1,415,181 B; attributable +3,075/+2,525 B over exact base 24ffc3398bab34662a3b3b282deb888fd8378f35; additive ceiling increase +2,929/+2,547 B over TC-2140; no headroom",
  base: "24ffc3398bab34662a3b3b282deb888fd8378f35",
  sourceCommits: ["4eeed123ce9ee679c75fe879a17feb626c5d2e9a"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40639085082",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40639085082/job/122652758353",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40639085082/job/122652758379",
    ],
  },
  root: {
    delta: { "index.mjs": 2929, "index.cjs": 2547 },
    ceiling: { "index.mjs": 1474783, "index.cjs": 1415181 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2202 recipient-agent share receive with exact V3 email leaf decryption; candidate measured +3,075 B index.mjs / +2,525 B index.cjs over the exact base.",
};

export const approvedTc2205HomeFeedRatchet: Tc2205HomeFeedRatchet = {
  label: "Home hook readiness, logical SQL scopes and private SQL failures (TC-2205, #789)",
  ruling: "Latest conditional TC-858 ruling (comment dbed46da): exact current-base root ceilings 1,474,948/1,415,447 B; additive cap increments +165/+266 B above unchanged TC-2202; no headroom or controlled feature attribution. Canonical Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "9006c2da03848610295f5d91828aa960fd08715d",
  sourceCommits: ["f5e2851258cdfbcd38ef177913d2d9a13aaaaf82"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40820714206",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40820714206/job/123272293890",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40820714206/job/123272293953",
    ],
  },
  root: {
    delta: { "index.mjs": 165, "index.cjs": 266 },
    ceiling: { "index.mjs": 1474948, "index.cjs": 1415447 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "Both canonical backends agree after the private-error allocation cut and actual upstream merge. This row admits only the measured absolute root sizes; it does not add a controlled-attribution charge or change another size bucket.",
};

export const approvedTc2230SiweRecipientsRatchet: Tc2230SiweRecipientsRatchet = {
  label: "signed recipients SIWE resource insertion (TC-2230, #794)",
  ruling: "Naomi approved up to +350 B per root format. Exact canonical CI at #794 source head b61e4869967e4a73ad7b0b567205dffb5692df9a measures 1,475,218/1,415,638 B, +270/+191 B over the TC-2205 ceilings and within the approved maximum; unused allowance is not retained. Local pre-sign estimate was +160/+314 B; CI differs by +110/-123 B. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "9838d6d9bd1a096c0d7316f448f4b5cb11b01c0f",
  sourceCommits: ["b61e4869967e4a73ad7b0b567205dffb5692df9a"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40907518282",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40907518282/job/123566224035",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40907518282/job/123566224446",
    ],
  },
  root: {
    delta: { "index.mjs": 270, "index.cjs": 191 },
    ceiling: { "index.mjs": 1475218, "index.cjs": 1415638 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2230 inserts the signed recipients SIWE resource; exact SQLite and PostgreSQL CI root gzip measurements agree. Only the root ceilings change; all other size buckets remain unchanged.",
};

export const approvedTc2192ExactKeyRuntimeConsentRatchet: Tc2192ExactKeyRuntimeConsentRatchet = {
  label: "exact Share-key runtime consent (TC-2192, #796)",
  ruling: "Naomi approved up to +700 B mjs and +1,200 B cjs over TC-2230. Exact canonical CI at source head 9f1ef80962458e2137039bbcee3c1adefff03f44 measures 1,475,277/1,416,790 B, +59/+1,152 B over TC-2230 and within approval; unused allowance is not retained. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "fd3d297c0688a6af14dc8606c7112d6bc900289c",
  sourceCommits: ["9f1ef80962458e2137039bbcee3c1adefff03f44"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40923764869",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40923764869/job/123623682905",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40923764869/job/123623683110",
    ],
  },
  root: {
    delta: { "index.mjs": 59, "index.cjs": 1152 },
    ceiling: { "index.mjs": 1475277, "index.cjs": 1416790 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "Verified: exact-head SQLite and PostgreSQL CI logs report identical aggregate root gzip sizes; no module-level attribution is present. At 9f1ef809, totals are 11 B smaller for mjs and 5 B smaller for cjs than at 45f8d6aa. Not verified: the cause of the 1,093 B CJS-versus-ESM delta gap; aggregate CI evidence cannot attribute it to a module/import or to base64UrlDecode.",
};

export const approvedTc2242WrappedKeyDigestRatchet: Tc2242WrappedKeyDigestRatchet = {
  label: "registered wrapped-key digest (TC-2242, #802)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head aba2c4e37540cfb330b14be4fad7e078231047bb measures 1,475,309/1,416,810 B, +32/+20 B over TC-2192. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "b9f6185899c0e127c7782ce2a48d462a73b6d464",
  sourceCommits: ["aba2c4e37540cfb330b14be4fad7e078231047bb"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40962482713",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40962482713/job/123758572691",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/40962482713/job/123758572760",
    ],
  },
  root: {
    delta: { "index.mjs": 32, "index.cjs": 20 },
    ceiling: { "index.mjs": 1475309, "index.cjs": 1416810 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2242 registered wrapped-key digest helper; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2192.",
};
export const approvedTc2113AllowAbilityRatchet: Tc2113AllowAbilityRatchet = {
  label: "panel Allow ability for the delegation list (TC-2113, #768)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head f5c97c846265d62ae026bf30b4db7442926d78ca measures 1,475,824/1,417,412 B, +515/+602 B over TC-2242. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "d896e93edee5b2cdf14161c1f3f411dc7fc6c5bb",
  sourceCommits: ["f5c97c846265d62ae026bf30b4db7442926d78ca"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41041601835",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41041601835/job/124015490543",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41041601835/job/124015490874",
    ],
  },
  root: {
    delta: { "index.mjs": 515, "index.cjs": 602 },
    ceiling: { "index.mjs": 1475824, "index.cjs": 1417412 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2113 panel Allow ability row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2242.",
};
export const approvedTc2254HeldWireRatchet: Tc2254HeldWireRatchet = {
  label: "held email credential wire path, account as holder (TC-2254, #806)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head e29ce49bb6550e5332b70822e4989547d5dcd962 measures 1,477,088/1,418,639 B, +1,264/+1,227 B over TC-2113. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "f264e8a96c41e5c810f72b1f53d8e8f1178ae827",
  sourceCommits: ["e29ce49bb6550e5332b70822e4989547d5dcd962"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41073290152",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41073290152/job/124122700707",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41073290152/job/124122699897",
    ],
  },
  root: {
    delta: { "index.mjs": 1264, "index.cjs": 1227 },
    ceiling: { "index.mjs": 1477088, "index.cjs": 1418639 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2254 held wire path row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2113.",
};
export const approvedTc2281OpenKeyUnconnectedGuard: Tc2281OpenKeyUnconnectedGuard = {
  label: "refuse a runtime grant before an OpenKey popup when the client was never connected (TC-2281, #811)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head fdcc9f5ece5bfbebf3b34f23f48ecd42ad4b691e measures 1,477,185/1,418,730 B, +97/+91 B over TC-2254. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "a4c56c24bca54d5b29402bbf6904a8cd315f3402",
  sourceCommits: ["fdcc9f5ece5bfbebf3b34f23f48ecd42ad4b691e"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41206978100",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41206978100/job/124553955350",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41206978100/job/124553955618",
    ],
  },
  root: {
    delta: { "index.mjs": 97, "index.cjs": 91 },
    ceiling: { "index.mjs": 1477185, "index.cjs": 1418730 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2281 OpenKey unconnected guard row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2254.",
};
export const approvedTc2242PathBoundShares: Tc2242PathBoundShares = {
  label: "path-bound addressed shares, one share-id grammar, sign-in key creation on the share prefix (TC-2242, #815)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head 1c92ba487c1f108c4772b972653ecf453b4f663a measures 1,477,327/1,418,883 B, +142/+153 B over TC-2281. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "8aa05c39fab1e73efb1f22a856a7b2d304f18688",
  sourceCommits: ["1c92ba487c1f108c4772b972653ecf453b4f663a"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41276400756",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41276400756/job/124759347436",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41276400756/job/124759347215",
    ],
  },
  root: {
    delta: { "index.mjs": 142, "index.cjs": 153 },
    ceiling: { "index.mjs": 1477327, "index.cjs": 1418883 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2242 path-bound shares row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2281.",
};
export const approvedTc2276SignedExpiry: Tc2276SignedExpiry = {
  label: "accept a user-changed OpenKey expiry behind an opt-in and use the signed expiry (TC-2276, #813)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head 47c49c9ac1e6d4937681ef8171c3fc0d550cb9a1 measures 1,478,398/1,420,056 B, +1,071/+1,173 B over TC-2242. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "06a547e6ff7a1f36963961d58f7712e155cfa9ea",
  sourceCommits: ["47c49c9ac1e6d4937681ef8171c3fc0d550cb9a1"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41282509733",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41282509733/job/124777129561",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41282509733/job/124777129514",
    ],
  },
  root: {
    delta: { "index.mjs": 1071, "index.cjs": 1173 },
    ceiling: { "index.mjs": 1478398, "index.cjs": 1420056 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2276 signed expiry row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2242.",
};
export const approvedTc2276TechnicalLimits: Tc2276TechnicalLimits = {
  label: "replace the 10-year lifetime ceiling with the technical expiry limits: 9999-12-31 for wallet-signed messages, 2255-06-05 for session-key tokens (TC-2272, #829)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head 62cf64215149a30d743317a3b88548080cd47f19 measures 1,478,684/1,421,196 B, +286/+1,140 B over TC-2276. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "e981c1020eb208f4b9918ba3dba487dbb0f19191",
  sourceCommits: ["62cf64215149a30d743317a3b88548080cd47f19"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41550280828",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41550280828/job/125635880163",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41550280828/job/125635879697",
    ],
  },
  root: {
    delta: { "index.mjs": 286, "index.cjs": 1140 },
    ceiling: { "index.mjs": 1478684, "index.cjs": 1421196 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776539 },
  replicaWorker: { delta: 0, ceiling: 770467 },
  reason: "TC-2272 technical expiry limits row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2276.",
};

export const approvedTc2418AbortListenerCleanup: Tc2418AbortListenerCleanup = {
  label: "stop leaking an abort listener per request: combine request signals with AbortSignal.any where it exists (TC-2418, #844)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head 7b80027520dffc43444b34a9f6696e2b082ab3ea measures root 1,478,715/1,421,238 B (+31/+42 over TC-2276 technical limits), kv-storage worker 776,561 B (+22) and replica worker 770,494 B (+27); replica first import +1/-3 B and activation -5/-2 B against master run 41579061096, inside their carried ceilings. Naomi ruled 2026-11-03: exact CI bytes, at most +150 B per bucket. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "356c6053b4789529ab6c84536a385adf2e4e0c77",
  sourceCommits: ["7b80027520dffc43444b34a9f6696e2b082ab3ea"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41591153331",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41591153331/job/125767943580",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41591153331/job/125767943897",
    ],
  },
  root: {
    delta: { "index.mjs": 31, "index.cjs": 42 },
    ceiling: { "index.mjs": 1478715, "index.cjs": 1421238 },
  },
  firstImport: {
    delta: { "replica.mjs": 1, "replica.cjs": -3 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": -5, "activation.cjs": -2 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 22, ceiling: 776561 },
  replicaWorker: { delta: 27, ceiling: 770494 },
  reason: "TC-2418 abort-listener cleanup (AbortSignal.any where present); exact SQLite and PostgreSQL CI measurements agree. First import and activation stay inside the ceilings carried from TC-2276.",
};
export const approvedTc2379SignOutFence: Tc2379SignOutFence = {
  label: "sign out locally first, fence a signed-out session, clear only the own session (TC-2379)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head b4f918a35a67cbcbb2d84b12379c1ba235fa9f22 measures 1,479,124/1,421,537 B, +409/+299 B over TC-2418. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "902e603101695438557d67a065ef5dc97f706325",
  sourceCommits: ["b4f918a35a67cbcbb2d84b12379c1ba235fa9f22"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41595761198",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41595761198/job/125782625804",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41595761198/job/125782625686",
    ],
  },
  root: {
    delta: { "index.mjs": 409, "index.cjs": 299 },
    ceiling: { "index.mjs": 1479124, "index.cjs": 1421537 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776561 },
  replicaWorker: { delta: 0, ceiling: 770494 },
  reason: "TC-2379 sign-out fence row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2418.",
};
export const approvedTc2380SpaceHosting: Tc2380SpaceHosting = {
  label: "check space hosting on restore and record it at sign-in (TC-2380, #840)",
  ruling: "Exact canonical SQLite and PostgreSQL CI at source head 59d136c11625519c17303c70b163a35197325554 measures 1,479,648/1,422,060 B, +524/+523 B over TC-2379. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "902e603101695438557d67a065ef5dc97f706325",
  sourceCommits: ["59d136c11625519c17303c70b163a35197325554"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41598750543",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41598750543/job/125792207258",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41598750543/job/125792207811",
    ],
  },
  root: {
    delta: { "index.mjs": 524, "index.cjs": 523 },
    ceiling: { "index.mjs": 1479648, "index.cjs": 1422060 },
  },
  firstImport: {
    delta: { "replica.mjs": 0, "replica.cjs": 0 },
    ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 },
  },
  activation: {
    delta: { "activation.mjs": 0, "activation.cjs": 0 },
    ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 },
  },
  worker: { delta: 0, ceiling: 776561 },
  replicaWorker: { delta: 0, ceiling: 770494 },
  reason: "TC-2380 space hosting row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2379.",
};
export const approvedTc2380Q2OneClick: Tc2380Q2OneClick = {
  label: "host a restored session's missing primary space with one approval (TC-2380)",
  ruling: "Naomi ruled 2026-11-03: up to +425 B per root for the session fence, address checks and sign-out cancellation. Exact canonical SQLite and PostgreSQL CI at source head 9e27de9d9c524e368cc50439ca90e30571e9dee2 measures 1,480,070/1,422,484 B, +422/+424 B over TC-2380 space hosting. Bun 1.3.14; rustc 1.99.0 (b940084d7 2026-09-28).",
  base: "902e603101695438557d67a065ef5dc97f706325",
  sourceCommits: ["9e27de9d9c524e368cc50439ca90e30571e9dee2"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41691826945",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41691826945/job/126112090064",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/41691826945/job/126112090067",
    ],
  },
  root: {
    delta: { "index.mjs": 422, "index.cjs": 424 },
    ceiling: { "index.mjs": 1480070, "index.cjs": 1422484 },
  },
  firstImport: { delta: { "replica.mjs": 0, "replica.cjs": 0 }, ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 } },
  activation: { delta: { "activation.mjs": 0, "activation.cjs": 0 }, ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 } },
  worker: { delta: 0, ceiling: 776561 },
  replicaWorker: { delta: 0, ceiling: 770494 },
  reason: "TC-2380 Q2 one-click hosting row; exact SQLite and PostgreSQL CI root gzip measurements agree. All non-root size buckets are carried unchanged from TC-2380 space hosting.",
};

export const approvedTc2481RegistryFreshness: Tc2481RegistryFreshness = {
  label: "TC-2481 registry freshness and typed routing-error worker admission (PR #872)",
  ruling: "Naomi approved 2026-11-07, confirmed by Holden: after the latest trim, admit only final pinned worker bytes with zero additional headroom and one combined exact-head Codex error-boundary/security/budget review. SQLite and PostgreSQL CI at 8bfeb9ab9af374c1c76ec5bd1068cc6e9dc29bd5 agree: kv-storage 777125 B (+564), replica worker 771018 B (+524). Bun 1.3.14; Rust 1.99.0. No root or other bucket increase is approved.",
  base: "d6c7d58ef3d18629257fee647bf93092e581bf86",
  sourceCommits: ["8bfeb9ab9af374c1c76ec5bd1068cc6e9dc29bd5"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42410717276",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42410717276/job/128518040075",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42410717276/job/128518040114",
    ],
  },
  root: { delta: { "index.mjs": 0, "index.cjs": 0 }, ceiling: { "index.mjs": 1480070, "index.cjs": 1422484 } },
  firstImport: { delta: { "replica.mjs": 0, "replica.cjs": 0 }, ceiling: { "replica.mjs": 52757, "replica.cjs": 67957 } },
  activation: { delta: { "activation.mjs": 0, "activation.cjs": 0 }, ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 } },
  worker: { delta: 564, ceiling: 777125 },
  replicaWorker: { delta: 524, ceiling: 771018 },
  reason: "The latest metadata-preserving error normalization trim retains required typed HTTP/refusal versus transport distinctions. Canonical kv-storage worker SHA-256 is 723bafa8ff1f01f0d26b062bc03047b9a264b4418c87e316fed7aa0109decbc2 in both pinned jobs. Only the two existing worker caps rise to their measured bytes; all root, first-import and activation ceilings carry TC-2380 Q2 unchanged, not new measurements or additional bucket admissions.",
};

export const approvedTc2481WebRouting: Tc2481WebRouting = {
  label: "TC-2481 final root and initial replica admission after the canonical helper trim (PR #872)",
  ruling: "Naomi ruling 32e1c314: safe trim first, then exact final pinned-CI root and initial optional caps under the worker rule, zero additional headroom. Source c7a9b68120b51b529db7e4f2637b01e0525b1319; SQLite and PostgreSQL in run 42426460499 agree. Bun 1.3.14; rustc 1.99.0 (b940084d7). Final code freeze precedes Naomi's Sol review routing and Amos's merge decision; no other bucket increase.",
  base: "d6c7d58ef3d18629257fee647bf93092e581bf86",
  sourceCommits: ["c7a9b68120b51b529db7e4f2637b01e0525b1319"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42426460499",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42426460499/job/128565671827",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42426460499/job/128565672045",
    ],
  },
  root: { delta: { "index.mjs": 11515, "index.cjs": 9469 }, ceiling: { "index.mjs": 1491585, "index.cjs": 1431953 } },
  firstImport: { delta: { "replica.mjs": 374, "replica.cjs": 413 }, ceiling: { "replica.mjs": 53131, "replica.cjs": 68370 } },
  activation: { delta: { "activation.mjs": 0, "activation.cjs": 0 }, ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 } },
  worker: { delta: 0, ceiling: 777125 },
  replicaWorker: { delta: 0, ceiling: 771018 },
  reason: "After the canonical Services-helper trim, both pinned CI lanes agree on the remaining root and first-import bytes. Admit those four measured asset sizes only, with zero additional headroom; activation stays at its existing ceiling and both worker/gated caps remain unchanged. Root investigation: https://github.com/TinyCloudLabs/js-sdk/pull/872#issuecomment-6714590555 . Optional investigation: https://github.com/TinyCloudLabs/js-sdk/pull/872#issuecomment-6714590790 . These bounded investigations do not attribute all growth to generic libraries or prove irreducibility. Non-blocking payback: https://linear.app/tinycloud-labs/issue/TC-2523/recover-tc-2481-web-routing-bundle-growth-without-relaxing-security . Historical replica-owned accounting entries are unchanged.",
};

export const approvedTc2481ColdDeviceRefusal: LogoutRatchet = {
  label: "TC-2481 cold-device routing and typed vault errors (PR #873)",
  ruling: "Naomi bf1e8a74 authorizes only the measured root bytes after a bounded source investigation, with zero additional headroom. PostgreSQL CI at source 772a1cf788442a9e62892601c3cd370a50ed48b7 measured 1491713/1432069 B. Bun 1.3.14; rustc 1.99.0. No other bucket changes.",
  base: "2c084d3cd931c3e88ac2f87a433fa82fa0c531dc",
  sourceCommits: ["772a1cf788442a9e62892601c3cd370a50ed48b7"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42466013006",
    jobs: ["https://github.com/TinyCloudLabs/js-sdk/actions/runs/42466013006/job/128685588492"],
  },
  root: { delta: { "index.mjs": 128, "index.cjs": 116 }, ceiling: { "index.mjs": 1491713, "index.cjs": 1432069 } },
  reason: "The shared cold-routing refusal and typed vault delete/list propagation add code but no new runtime dependency. The existing get/put normalization pattern is retained; no correct bounded dependency or control-flow removal was established. Admit only the measured root bytes; the preceding first-import, activation, worker, gated and owned-accounting limits remain unchanged. Recovery is tracked at https://linear.app/tinycloud-labs/issue/TC-2523/recover-tc-2481-web-routing-bundle-growth-without-relaxing-security . Details: TC-2481",
};

export const approvedTc2481OfflineReplicaTransport: Tc2481RegistryFreshness = {
  label: "TC-2481 final cold refusal and offline replica transport admission (PR #873)",
  ruling: "Naomi, TC-2523, 2026-11-08: #873 registry_unavailable refusal plus offline mapping, +99/+104 root (base e21 → 3e0d9322). Final e4e3fef6 ruling sets ordinary cumulative allowances to 391/861, exact root caps 1491684/1432057 and initial CJS 68401. ESM initial, activation, gated and the already approved worker caps are unchanged. Both pinned SQLite and PostgreSQL jobs at 3e0d93224daac21f9a5fabdd0b1a628f77aad8a8 agree. Bun 1.3.14; rustc 1.99.0.",
  base: "e21f45ddb24cbf8d80a959ff43f504a475b4508e",
  sourceCommits: ["3e0d93224daac21f9a5fabdd0b1a628f77aad8a8"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42508972622",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42508972622/job/128817683070",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42508972622/job/128817682994",
    ],
  },
  root: { delta: { "index.mjs": -29, "index.cjs": -12 }, ceiling: { "index.mjs": 1491684, "index.cjs": 1432057 } },
  firstImport: { delta: { "replica.mjs": 0, "replica.cjs": 31 }, ceiling: { "replica.mjs": 53131, "replica.cjs": 68401 } },
  activation: { delta: { "activation.mjs": 0, "activation.cjs": 0 }, ceiling: { "activation.mjs": 23412, "activation.cjs": 24981 } },
  worker: { delta: 24, ceiling: 777149 },
  replicaWorker: { delta: 33, ceiling: 771051 },
  reason: "Naomi, TC-2523, 2026-11-08: #873 registry_unavailable refusal plus offline mapping, +99/+104 root (base e21 → 3e0d9322). True root charges raise cumulative ESM from 292 to 391, explicitly increasing its former 388 budget by 3; CJS is 241/861. Root cap deltas -29/-12 tighten the earlier root-only approval and are not the accounting charges. Actual optional deltas are -2/+31/0/+1; only initial CJS gains 31 cap bytes in the separately loaded replica parser closure. Canonical worker SHA-256 remains 6da43e021c38d2db80211da795c171778f6d7d97f0b8725fde79852e4e1de115. Activation, gated and worker caps do not change. Recovery: https://linear.app/tinycloud-labs/issue/TC-2523/recover-tc-2481-web-routing-bundle-growth-without-relaxing-security . Details: TC-2481",
};

/**
 * Naomi, TC-2582, 2026-11-08: security fix, public-only session key (PR #888). Root-only: the caps ratchet to the
 * canonical CI bytes with zero headroom; first-import, activation, worker and gated caps and the ordinary cumulative
 * allowances carry TC-2481 unchanged (a non-replica PR appends no owned-budget entry).
 */
export const approvedTc2582PublicSessionKey: LogoutRatchet = {
  label: "TC-2582 public-only session key, root admission (PR #888)",
  ruling: "Naomi, TC-2582, 2026-11-08: security fix, public-only session key. Exact ratchet of the root caps to the true canonical CI measurement on top of #873, zero headroom, no trim hunt. SQLite and PostgreSQL in run 42525481972 at 319b3b07ddba615802ce66f0f518cf1d1eadf01c agree. Bun 1.3.14; rustc 1.99.0.",
  base: "fe92071a468cc9f9c71f9aff97ed6320845e9c5d",
  sourceCommits: ["319b3b07ddba615802ce66f0f518cf1d1eadf01c"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42525481972",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42525481972/job/128868063921",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42525481972/job/128868064165",
    ],
  },
  root: { delta: { "index.mjs": 180, "index.cjs": 187 }, ceiling: { "index.mjs": 1491864, "index.cjs": 1432244 } },
  reason: "Non-replica security fix: OpenKey sign-in sends only the public session key through one shared allowlist helper. Both canonical backends measured index.mjs 1,491,864 B and index.cjs 1,432,244 B, +180 / +187 over the TC-2481 final caps. Admit only those root sizes; no owned-budget entry, allowance, first-import, activation, worker or gated cap changes. Details: TC-2582",
};

/**
 * Naomi, TC-2281, 2026-11-08: runtime-grant signing through OpenKey with the connected keyId (PR #889). Root-only: the
 * caps ratchet to the canonical CI bytes with zero headroom; first-import, activation, worker and gated caps and the
 * ordinary cumulative allowances carry TC-2481 unchanged (a non-replica PR appends no owned-budget entry).
 */
export const approvedTc2281OpenKeyConnectedKeyId: LogoutRatchet = {
  label: "TC-2281 OpenKey runtime-grant signing with the connected keyId, root admission (PR #889)",
  ruling: "Naomi, TC-2281, 2026-11-08: SDK passes the connected keyId and connects first, a typed signing-key error, the session-change guard, the popup retry branch, the mode check, the after-sign re-check. Exact ratchet of the root caps to the true canonical CI measurement on top of #888, zero headroom, no trim. SQLite and PostgreSQL in run 42539547964 at 5fe7ff54aa3ee702780bcfb5c69c07b638fecd08 agree. Bun 1.3.14; rustc 1.99.0.",
  base: "37320e609ca24b55d4ec67c8ed89fd93095ceb9e",
  sourceCommits: ["5fe7ff54aa3ee702780bcfb5c69c07b638fecd08"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42539547964",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42539547964/job/128911191781",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42539547964/job/128911191896",
    ],
  },
  root: { delta: { "index.mjs": 260, "index.cjs": 253 }, ceiling: { "index.mjs": 1492124, "index.cjs": 1432497 } },
  reason: "Non-replica web-sdk fix: runtime permission grants sign through OpenKey with the connected account's keyId, connect an unconnected client first (in popup mode the grant then rejects OPENKEY_CONNECTED_RETRY so the sign popup opens from a fresh click), and refuse a missing or ambiguous key with OpenKeySigningKeyError before any sign request. Both canonical backends measured index.mjs 1,492,124 B and index.cjs 1,432,497 B, +260 / +253 over the TC-2582 caps. Admit only those root sizes; no owned-budget entry, allowance, first-import, activation, worker or gated cap changes. Details: TC-2281",
};

/**
 * Naomi, TC-2594, 2026-11-09: exact root-only admission after both final-runtime measurements.
 * Other buckets, historical entries and cumulative allowances remain unchanged.
 */
export const approvedTc2594ResourceTransport: LogoutRatchet = {
  label: "TC-2594 registry-routed control transports and verified share parents, root admission (PR #891)",
  ruling: "Naomi, TC-2594, 2026-11-09: exact root-only ratchet above tc2281OpenKeyConnectedKeyId, zero headroom. SQLite and PostgreSQL in run 42605095036 at c5dfe40c3f137ecbbd5faa5cbc6c0c93ecd3927f agree. Bun 1.3.14; rustc 1.99.0. Lower the earlier unmerged row by 163 / 230 bytes after the coherent review follow-up. No non-root cap, owned-budget entry or cumulative allowance change.",
  base: "074317b3b4c2034b3bba5186cebb8ae95a72dd01",
  sourceCommits: ["c5dfe40c3f137ecbbd5faa5cbc6c0c93ecd3927f"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42605095036",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42605095036/job/129118924270",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42605095036/job/129118924478",
    ],
  },
  root: { delta: { "index.mjs": 3005, "index.cjs": 4175 }, ceiling: { "index.mjs": 1495129, "index.cjs": 1436672 } },
  reason: "TC-2594: registry-routed policy, identity, delegation and sharing transports; client-side CACAO verification of received and portable parents. Both canonical backends measured index.mjs 1,495,129 B and index.cjs 1,436,672 B, +3005 / +4175 over TC-2281. The coherent review follow-up binds operations to their initiating authority and preserves routed outcomes. Public-parent verification cannot reuse the private-key persisted-session WASM verifier; the single-chunk contract prevents a lazy-import saving. Admit only these root sizes; no owned-budget entry, cumulative allowance, first-import, activation, worker or gated cap changes.",
};

/** Naomi, TC-2657: admit only the measured registration-history root growth. */
export const approvedTc2657RegistryPublication: LogoutRatchet = {
  label: "TC-2657 explicit publication registration history, root admission (PR #902)",
  ruling: "Naomi, TC-2657, 2026-11-09: exact root-only ratchet above tc2594ResourceTransport, zero headroom. SQLite and PostgreSQL in run 42697451631 at 4d3c24b325efb9879a18b47e0efe341beb43f314 agree. Bun 1.3.14; rustc 1.99.0. Final pinned CI must confirm the integrated candidate. No non-root cap, owned-budget entry or cumulative allowance change.",
  base: "e86376ede34be5a34b5ef58c7d43051199fc51b2",
  sourceCommits: ["4d3c24b325efb9879a18b47e0efe341beb43f314"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42697451631",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42697451631/job/129432981527",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42697451631/job/129432981294",
    ],
  },
  root: { delta: { "index.mjs": 438, "index.cjs": 363 }, ceiling: { "index.mjs": 1495567, "index.cjs": 1437035 } },
  reason: "TC-2657: explicit legacy-only, signed-v2 and unknown registration provenance preserves history while allowing a first signed publication. The browser-reachable growth is Core registry-policy.ts validation, merge and high-water handling. The publisher remains an opt-in subpath; no Operations, CLI or Node-only module enters the Web root. Both canonical backends measured +438 / +363 bytes above TC-2594. Admit only these root sizes; all non-root caps, cumulative allowances and historical rows remain unchanged.",
};

/** Naomi, TC-2518: admit only the measured key-wrap root growth. */
export const approvedTc2518KeyWrap: LogoutRatchet = {
  label: "TC-2518 key wrap v2 envelope and reader policy, root admission (PR #906)",
  ruling: "Naomi, TC-2518: exact root-only ratchet above tc2657RegistryPublication, zero headroom. Local Bun 1.3.14 / rustc 1.99.0 at 6269d6b37412c90bbd71ce31939b64f8e3fe15ed measured 1514668 / 1450017 B; both backends in run 42724055569 measured 1514639 / 1450000 B. No non-root cap, owned-budget entry or cumulative allowance change.",
  base: "c4570b9290b5ac6785f7262677ea169b14b03c2b",
  sourceCommits: ["6269d6b37412c90bbd71ce31939b64f8e3fe15ed"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42724055569",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42724055569/job/129525010524",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42724055569/job/129525010668",
    ],
  },
  root: { delta: { "index.mjs": 19101, "index.cjs": 12982 }, ceiling: { "index.mjs": 1514668, "index.cjs": 1450017 } },
  reason: "TC-2518: key wrap v2 envelope + reader policy pulls @noble/ciphers AES-GCM/GHASH and @noble/hashes HKDF plus the v2 codec through the sdk-services root/encryption entries (new Noble modules: 61,205 B before tree-shaking/minification; X25519/SHA-256 were already reached). Local master-to-candidate gzip +19,222 B ESM / +12,957 B CJS; these exact ceilings are +19,101 / +12,982 above TC-2657. No other bucket or historical row changes.",
};

/** Naomi, TC-2687: admit only the measured shared sign-in scope guards. */
export const approvedTc2687PublishedSignIn: LogoutRatchet = {
  label: "TC-2687 published sign-in scope guards, root admission (PR #910)",
  ruling: "Naomi, TC-2687, 2026-11-10: exact root-only ratchet above tc2518KeyWrap, zero headroom. SQLite and PostgreSQL in run 42731390477 at 5f271e52ab9a90abc239c7d13e7e91891f6b6928 agree on 1514830 / 1450177 B. Bun 1.3.14; rustc 1.99.0. Final pinned CI must confirm the integrated candidate. No other cap, owned-budget entry or cumulative allowance change.",
  base: "bc53babbc99eb6b644bf3c79622cee421fbcb874",
  sourceCommits: ["5f271e52ab9a90abc239c7d13e7e91891f6b6928"],
  canonicalCI: {
    run: "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42731390477",
    jobs: [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42731390477/job/129550021993",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/42731390477/job/129550022168",
    ],
  },
  root: { delta: { "index.mjs": 162, "index.cjs": 160 }, ceiling: { "index.mjs": 1514830, "index.cjs": 1450177 } },
  reason: "TC-2687: Node's shared registered-scope eligibility helper and optional bootstrap, secrets, account-sync and implicit encryption guards. No new imports or dependencies; only root admission changes.",
};

/** Naomi, TC-2691: final pinned source-WASM measurements, with no headroom. */
export const approvedTc2691HostExpiryWorker: WorkerRatchet = {
  label: "host SIWE expiry (TC-2691)",
  ruling: "Naomi approval relayed by Bobbie, 2026-11-10: exact 777224 gzip bytes, zero headroom. Bun 1.3.14 / rustc 1.99.0, locked source-WASM rebuild.",
  base: "b0511a328b6a6ebf36095a96d3c9b011f2686007",
  sourceCommits: ["30aac85edf109fbff501995d656c22c337d47836"],
  canonicalCI: { run: "local pinned source-WASM measurement at 30aac85edf109fbff501995d656c22c337d47836; CI confirmation pending", jobs: [] },
  worker: { delta: 75, ceiling: 777224 },
  reason: "Host SIWE expiry builder in the deferred hosting chunk plus its import seam. Final pinned source-WASM kv-storage worker: 777224 gzip bytes (+75 above 777149); no other bucket changes.",
};

export const approvedTc2691HostExpiryReplicaWorker: NonNullable<Ledger["tc2691HostExpiryReplicaWorker"]> = {
  label: "host SIWE expiry (TC-2691)",
  ruling: "Naomi approval relayed by Bobbie, 2026-11-10: exact 771072 gzip bytes, zero headroom. Bun 1.3.14 / rustc 1.99.0, locked source-WASM rebuild.",
  base: "b0511a328b6a6ebf36095a96d3c9b011f2686007",
  sourceCommits: ["30aac85edf109fbff501995d656c22c337d47836"],
  canonicalCI: { run: "local pinned source-WASM measurement at 30aac85edf109fbff501995d656c22c337d47836; CI confirmation pending", jobs: [] },
  replicaWorker: { delta: 21, ceiling: 771072 },
  reason: "Host SIWE expiry builder in the deferred hosting chunk plus its import seam. Final pinned source-WASM replica worker: 771072 gzip bytes (+21 above 771051); no other bucket changes.",
};

export const approvedTc2691HostExpiry: LogoutRatchet = {
  label: "host SIWE expiry (TC-2691)",
  ruling: "Naomi approval relayed by Bobbie, 2026-11-10; Bobbie authorized the canonical CI CJS ceiling of 1450238 gzip bytes with zero headroom, retaining the ESM ceiling of 1514897. Node 22 / Bun 1.3.14 / rustc 1.99.0, source-WASM build.",
  base: "a97061f40c0de26b64597bd4a3de0d2eb39b1e39",
  sourceCommits: ["dd81c0f71c6bcf8814b3e89c396142bdb2629fa3"],
  canonicalCI: { run: "42744327164", jobs: ["129592697357"] },
  root: { delta: { "index.mjs": 67, "index.cjs": 61 }, ceiling: { "index.mjs": 1514897, "index.cjs": 1450238 } },
  reason: "Host SIWE expiry builder in the deferred hosting chunk plus its import seam: the authorization passes its already-loaded hosting tier instead of importing the policy module into the chunk. Canonical CI run 42744327164 job 129592697357 measured CJS 1450238 gzip bytes (+61 above tc2687PublishedSignIn; +14 above the prior TC-2691 ceiling) and ESM 1514881, within its unchanged 1514897 ceiling. No worker, optional, gated or cumulative allowance changes.",
};

export const approvedTc2773LazyRestoreReplicaWorker: NonNullable<Ledger["tc2773LazyRestoreReplicaWorker"]> = {
  "label": "local session restore (TC-2773)",
  "ruling": "Naomi, 2026-11-11: admit the remaining canonical 34-byte replica worker overage after two reductions, exactly 771106 gzip bytes with zero headroom. budget-ruling: Naomi, TC-2773.",
  "base": "603bc970cceeb0f6bc490442354f78d8d69750f9",
  "sourceCommits": [
    "824062c9fbbded197bdf155a26f51d5c27c33571"
  ],
  "canonicalCI": {
    "run": "42939305043",
    "jobs": [
      "130257035407",
      "130257034994"
    ]
  },
  "replicaWorker": {
    "delta": 34,
    "ceiling": 771106
  },
  "reason": "Lazy replica readiness is needed for zero-network stored restore and immediate explicit network reads. Canonical Node 22 / Bun 1.3.14 / rustc 1.99.0 source-WASM CI measures replica.worker.js at 771106 gzip bytes, 34 above 771072 after readiness consolidation. The hashed kv-storage worker measures 777206, within its 777224 ceiling."
};

export const approvedTc2773LazyRestoreRoot: LogoutRatchet = {
  "label": "local session restore (TC-2773)",
  "ruling": "Naomi, 2026-11-11: final exact web-sdk root ceilings 1515460 ESM and 1450535 CJS gzip bytes, zero headroom. C1 adds 152 ESM and 112 CJS above the first TC-2773 admission, measured at c6ea90023 in canonical run 42949525988. budget-ruling: Naomi, TC-2773.",
  "base": "603bc970cceeb0f6bc490442354f78d8d69750f9",
  "sourceCommits": [
    "70161ce380e4f42412b314095905202635dc6541",
    "c6ea90023765eec29dfeecbfcfc089747d17d073"
  ],
  "canonicalCI": {
    "run": "42949525988",
    "jobs": [
      "130290295953"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 563,
      "index.cjs": 297
    },
    "ceiling": {
      "index.mjs": 1515460,
      "index.cjs": 1450535
    }
  },
  "reason": "Local restore schedules automatic hosting and panel-grant refresh with an account/space/host-bound display hint. The C1 review adds a bounded panel wait, serialized per-store mutations, latest-state refused-CID cleanup and final queued sign-out cleanup. Canonical source-WASM run 42940528019 at 70161ce38 measured ESM 1515308 and CJS 1450423. Run 42949525988 at c6ea90023 measures ESM 1515460 and CJS 1450535, adding 152/112 for C1. The queue uses one settled tail per weakly keyed live store after consolidation. No dependencies are added."
};

export const approvedTc2234InvitationPolicyRoot: LogoutRatchet = {
  "label": "invitation policy root limit (TC-2234)",
  "ruling": "Naomi, 2026-11-11: exact web-sdk root ceiling 1515509 ESM, 49 gzip bytes above the TC-2773 ceiling, and 1450535 CJS unchanged, zero headroom. budget-ruling: Naomi, TC-2234.",
  "base": "6053273fd26fa064552e2e556166118b3a959cc9",
  "sourceCommits": [
    "4395832d18bb956d7f4f40a2fb0ec0089f723d64"
  ],
  "canonicalCI": {
    "run": "43006941073",
    "jobs": [
      "130476655749",
      "130476655844"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 49,
      "index.cjs": 0
    },
    "ceiling": {
      "index.mjs": 1515509,
      "index.cjs": 1450535
    }
  },
  "reason": "The share-envelope root exports POLICY_ROOT_MAX_LIFETIME_SECONDS and sdk-core's policy root signer imports that one definition (TC-2234, #922). Canonical Node 22 / Bun 1.3.14 / rustc 1.99.0 source-WASM CI measures the root at ESM 1515509 and CJS 1450516 on both SQLite and Postgres at 4395832d, 49 above the previous ESM ceiling; the CJS ceiling is unchanged. No dependencies are added."
};

export const approvedTc2872RenewalRoot: Tc2872RenewalRootBudget = {
  "label": "renewal WASM exports root budget (TC-2872)",
  "ruling": "Naomi, TC-2872, 2026-11-13: use the exact canonical CI root sizes; no general ceiling change. budget-ruling: Naomi, TC-2872.",
  "base": "b7ba5e8cc9facc90a1644e3c153b1856ef1bb2cb",
  "sourceCommits": ["766d27a2b96bff5f0c1090ad2d8c2f13f7eba6b9"],
  "measuredWith": "Replica e2e CI run 43392230112 (Postgres 131774657231, SQLite 131774657301); Node 22, Bun 1.3.14, rustc 1.99.0, wasm-pack 0.13.1; gzip -9 -c",
  "root": {
    "delta": { "index.mjs": 6200, "index.cjs": 4997 },
    "ceiling": { "index.mjs": 1521709, "index.cjs": 1455532 }
  },
  "reason": "The remaining eager growth comes from renewal Rust exports in the monolithic web-sdk-wasm; renewal verifier JavaScript is lazy. Canonical run 43392230112 measured 1,521,709 ESM and 1,455,532 CJS. The ledger delta is measured against the previous TC-2234 ceilings (1,515,509 / 1,450,535); current master measured 1,515,509 / 1,450,516 in run 43363966953. No general ceiling changes."
};

export const approvedTc2872RenewalKvWorker: Tc2872RenewalKvWorkerRatchet = {
  label: "renewal WASM exports, kv-storage worker (TC-2872)",
  ruling: "Naomi, TC-2872, 2026-11-13: admit the exact measured worker size, with a maximum +4,000 B ticket-scoped increase and no headroom. budget-ruling: Naomi, TC-2872.",
  base: "b7ba5e8cc9facc90a1644e3c153b1856ef1bb2cb",
  sourceCommits: ["766d27a2b96bff5f0c1090ad2d8c2f13f7eba6b9"],
  canonicalCI: { run: "43392230112", jobs: ["131774657231", "131774657301"] },
  worker: { delta: 3518, ceiling: 780742 },
  reason: "Canonical Replica e2e CI measured 780,742 gzip bytes on both SQLite and Postgres. The exact increase over the prior 777,224 ceiling is 3,518 B (within Naomi's 4,000 B maximum); master measured 777,206 B. No unrelated worker allowance changes."
};

export const approvedTc2872RenewalReplicaWorker: Tc2872RenewalReplicaWorkerRatchet = {
  label: "renewal WASM exports, replica worker (TC-2872)",
  ruling: "Naomi, TC-2872, 2026-11-13: admit the exact measured worker size, with a maximum +4,000 B ticket-scoped increase and no headroom. budget-ruling: Naomi, TC-2872.",
  base: "b7ba5e8cc9facc90a1644e3c153b1856ef1bb2cb",
  sourceCommits: ["766d27a2b96bff5f0c1090ad2d8c2f13f7eba6b9"],
  canonicalCI: { run: "43392230112", jobs: ["131774657231", "131774657301"] },
  replicaWorker: { delta: 3305, ceiling: 774411 },
  reason: "Canonical Replica e2e CI measured 774,411 gzip bytes on both SQLite and Postgres. The exact increase over the prior 771,106 ceiling is 3,305 B (within Naomi's 4,000 B maximum); master measured 771,106 B. No unrelated worker allowance changes."
};

export const approvedTc2904OwnerDirectProofRoot: Tc2872RenewalRootBudget = {
  "label": "strict owner-direct proof parsing root budget (TC-2904)",
  "ruling": "size-ruling: TC-2904: Naomi approves the exact canonical CI measurement over tc2872RenewalRoot, limited to +1100 ESM/+1000 CJS gzip (-9); workers unchanged. Supersedes local reused-WASM rulings.",
  "base": "cd34e10f2efe302d422f56bf7de82d70bf6a6785",
  "sourceCommits": [
    "80ccc21b2596e938eb0f085ecc4bb8d05c152d12"
  ],
  "measuredWith": "Canonical CI Node 22 / Bun 1.3.14 / rustc 1.99.0; production webpack; gzip -9 -c. Prior TC-2904 run 43387903289; rebased-head confirmation pending.",
  "root": {
    "delta": {
      "index.mjs": 1009,
      "index.cjs": 852
    },
    "ceiling": {
      "index.mjs": 1522718,
      "index.cjs": 1456384
    }
  },
  "reason": "Only the strict signed proof list parser and typed-code import bindings are eager; exact-CID owner lease admission stays on the existing lazy renewal subpath. No worker or general allowance changes."
};

export const approvedTc2924NodeAliasesRoot: Tc2872RenewalRootBudget = {
  "label": "production node alias helper root budget (TC-2924)",
  "ruling": "size-ruling: TC-2924: Naomi approves the exact canonical CI root measurement above tc2904OwnerDirectProofRoot, limited to +200 B per format; no headroom or worker changes.",
  "base": "255e1c7e74cab178698e3d3fae5bae5b69f0f7c0",
  "sourceCommits": [
    "4d7795fa6e90acb62fcbf1626b1ff75b7a732d5a"
  ],
  "measuredWith": "Canonical Replica e2e CI run 43408618106, Node 22 / Bun 1.3.14; production webpack; gzip -9 -c. SQLite and Postgres root checks measured 1,522,784 ESM and 1,456,437 CJS.",
  "root": {
    "delta": {
      "index.mjs": 66,
      "index.cjs": 53
    },
    "ceiling": {
      "index.mjs": 1522784,
      "index.cjs": 1456437
    }
  },
  "reason": "The shared exact two-name node alias helper adds a root export. Exact measured growth over TC-2904 is +66 ESM/+53 CJS, within the +200 B ruling. KV worker remains 780,742 B and replica worker remains 774,411 B; no general allowance changes."
};

const tc2481WebEvidence = [
  "https://github.com/TinyCloudLabs/js-sdk/pull/872#issuecomment-6714590555",
  "https://github.com/TinyCloudLabs/js-sdk/pull/872#issuecomment-6714590790",
  "https://linear.app/tinycloud-labs/issue/TC-2523/recover-tc-2481-web-routing-bundle-growth-without-relaxing-security",
];

export function hasTc2481WebEvidence(note: string): boolean {
  return tc2481WebEvidence.every((link) => note.includes(link));
}

/** Zero owned-budget charge does not claim zero growth: the absolute row carries the measured bytes. */
export function isTc2481ZeroRootEntry(entry: LedgerEntry): boolean {
  return entry.pr === "#872" && entry.ticket === "TC-2481" &&
    formats.every((format) => entry[format] === 0) &&
    hasTc2481WebEvidence(entry.note);
}

export function validateTc2481WebRootEntry(entry: LedgerEntry, observed: GzipSizes): void {
  if (!isTc2481ZeroRootEntry(entry) ||
      formats.some((format) => observed[format] !== approvedTc2481WebRouting.root.delta[format])) {
    throw new Error("The TC-2481 zero owned charge requires its exact measured root growth and reviewed evidence.");
  }
}

export type GatedOnlyRatchet = {
  label: string;
  sourceCommit: string;
  measuredAt: string;
  toolchain: string;
  trigger: string;
  ceiling: { "replica-gated.mjs": number; "replica-gated.cjs": number };
};

export const approvedGatedOnlyRatchet: GatedOnlyRatchet = {
  label: "TC-858 refused-replica-admission observer, approved by Naomi 2026-10-16",
  sourceCommit: "212142ae1cf7ff8568d4172a2ca991a4d79364c7",
  measuredAt: "ddc032caef81a2177e7f9c30a6a28a8f593a4580",
  toolchain: "Bun 1.3.14; production webpack; gzip -9 -c",
  trigger: "Refused replica admission only: stale/missing/malformed restore or failed fresh establishment; never successful opt-in, replica-off, or sign-out.",
  ceiling: { "replica-gated.mjs": 926, "replica-gated.cjs": 1014 },
};

/** This is a distinct physical artifact; neither core nor first-import gains headroom. */
export function validateGatedOnlyRatchet(row?: GatedOnlyRatchet, base?: GatedOnlyRatchet): void {
  if (row !== undefined && JSON.stringify(row) !== JSON.stringify(approvedGatedOnlyRatchet)) {
    throw new Error("Only Naomi's exact measured TC-858 gated-only artifact ratchet is approved.");
  }
  if (base !== undefined && JSON.stringify(row) !== JSON.stringify(base)) {
    throw new Error("The gated-only artifact ratchet may not change after introduction.");
  }
}
const historicalToolchain = "Bun 1.4.3; production webpack; gzip -9 -c";

/** Every ledger row, except allowance and entries, with its approved constant. A row commit wires its constant here once. */
export const approvedTc2934RequestedAccountRoot: LogoutRatchet = {
  "label": "requested-account browser restore root admission (TC-2934)",
  "ruling": "Naomi SIZE RULING TC-2934: exact canonical final-head CI bytes; beta root caps +500 ESM/+1500 CJS; workers unchanged; no general ceiling changes. Details: TC-2934",
  "base": "63efb0b4c8ad7fe038ae373aa4cf1aa4f67747f4",
  "sourceCommits": [
    "cb99ab5a209014df7b3232e21598f0f00fc7ba1d"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43421891073",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43421891073/job/131873648037"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 440,
      "index.cjs": 1396
    },
    "ceiling": {
      "index.mjs": 1523224,
      "index.cjs": 1457833
    }
  },
  "reason": "The browser restore guard verifies the saved CACAO owner before node creation. Controlled module lists add only the guard and three intended web files; the CJS residual is compression/ordering variance, with no new dependency. Combined post-TC-2924 canonical Node 22/Bun 1.3.14/source-WASM CI at cb99ab5a209014df7b3232e21598f0f00fc7ba1d measures 1523224/1457833 gzip -9 bytes. Optional, cumulative and worker allowances remain unchanged. Details: TC-2934"
};

export const approvedTc2936RestoreCommitRoot: LogoutRatchet = {
  "label": "restore commit-time expiry and sign-out fence root admission (TC-2936)",
  "ruling": "Naomi SIZE RULING TC-2936: exact canonical CI bytes measured after rebasing onto merged #947, capped at +100 ESM/+100 CJS over that base; every other bucket unchanged; no general ceiling change. Details: TC-2936",
  "base": "b841476426fa4796d629d751fa8b5a0cea941252",
  "sourceCommits": [
    "2a8edc2245aaf475f8f4292ee07c6312b744bcad"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43428324560",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43428324560/job/131895190481"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 47,
      "index.cjs": 50
    },
    "ceiling": {
      "index.mjs": 1523271,
      "index.cjs": 1457883
    }
  },
  "reason": "The node re-checks the restored session's expiry before installing it, and the web SDK re-checks the persisted sign-out marker after the node restore; both checks are required by security review. Canonical Node 22/Bun 1.3.14 CI at 2a8edc2245aaf475f8f4292ee07c6312b744bcad measures 1523271/1457883 gzip -9 bytes over master b841476426fa4796d629d751fa8b5a0cea941252 at 1523224/1457833. Optional, cumulative and worker allowances remain unchanged. Details: TC-2936"
};

export const approvedTc2931BootstrapScope: NonNullable<Ledger["tc2931BootstrapScope"]> = {
  "label": "first-party bootstrap scope root and worker admission (TC-2931)",
  "ruling": "size-ruling: TC-2931: Naomi approves exact canonical combined-head CI measurements, root delta at most +700 B per format and each worker at most +250 B over post-TC-2936. No general ceiling changes. Details: TC-2931",
  "base": "41daf1c4717e15d6f95564f7246030877221f24a",
  "sourceCommits": [
    "6c748d4959f46acb3ed8031fca182326fcd0e0a2"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43438140206",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43438140206/job/131928463539"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 544,
      "index.cjs": 448
    },
    "ceiling": {
      "index.mjs": 1523815,
      "index.cjs": 1458331
    }
  },
  "worker": {
    "delta": 161,
    "ceiling": 780903
  },
  "replicaWorker": {
    "delta": 150,
    "ceiling": 774561
  },
  "reason": "Combined post-TC-2936 canonical Node 22/Bun 1.3.14/source-WASM production webpack, gzip -9 stdin. Exact root delta is +544/+448 over TC-2936; worker deltas remain +161/+150. Earlier rows and cumulative/general allowances remain unchanged. Details: TC-2931"
};

export const approvedTc2923EncryptionTeeOriginRoot: LogoutRatchet = {
  "label": "encryption-network TEE origin root admission (TC-2923)",
  "ruling": "Naomi SIZE RULING TC-2923: exact canonical CI bytes, capped at +260 ESM/+200 CJS over the newest root; re-stacked on TC-2931 after #945 merged and re-measured; every other bucket unchanged; no general ceiling change. Details: TC-2923",
  "base": "7fd34235ae6e915d78cb5a74d460bce9d4cebb01",
  "sourceCommits": [
    "8368adb0fe83bcac9fd3fc63f19bdff79e7e85c6"
  ],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43449761607",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43449761607/job/131968531764",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43449761607/job/131968532352"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 234,
      "index.cjs": 186
    },
    "ceiling": {
      "index.mjs": 1524049,
      "index.cjs": 1458517
    }
  },
  "reason": "Encryption-network calls for the production node use its TEE-terminated origin: the host mapping, the encryption routing and advisory-descriptor guards, and the sign-in activation mapping ship in the root bundle, with no new dependency. Canonical Node 22/Bun 1.3.14 CI at 8368adb0fe83bcac9fd3fc63f19bdff79e7e85c6 measures 1524049/1458517 gzip -9 bytes over master 7fd34235ae6e915d78cb5a74d460bce9d4cebb01 at the TC-2931 ceiling 1523815/1458331. Optional, cumulative and worker allowances remain unchanged. Details: TC-2923"
};

/** Naomi's exact TC-2949 panel-recovery root allowance from canonical CI. */
export const approvedTc2949PanelChunkRecoveryRoot: LogoutRatchet = {
  "label": "panel chunk-load recovery root admission (TC-2949)",
  "ruling": "Naomi's TC-2949 size ruling: exact canonical CI bytes, capped at +150 B per format over the newest root. Run 43456942350 measured 1524168/1458646 on base 790c8b08; current base 4ff23e8e differs only by #963's CI workflow env line, with no package input change. Details: TC-2949",
  "base": "4ff23e8e9f2c9ccb39b5edb5dc7bdd4a97c3912d",
  "sourceCommits": ["f9ccd5b8ffbe55a4dbef27e03562a777b08951e8"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43456942350",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43456942350/job/131993450248",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43456942350/job/131993450694"
    ]
  },
  "root": {
    "delta": { "index.mjs": 119, "index.cjs": 129 },
    "ceiling": { "index.mjs": 1524168, "index.cjs": 1458646 }
  },
  "reason": "Chunk-load recovery logs a value-free failure class and offers a user-triggered page reload. Canonical Node 22/Bun 1.3.14 CI measured 1524168/1458646 gzip -9 bytes on 7af3a69c, based on 790c8b08; #963 changed only a CI workflow env line, so the measurement applies to current base 4ff23e8e. This is +119/+129 over the TC-2923 ceilings 1524049/1458517, within Naomi's +150-byte per-format cap. Other ceilings are unchanged. Details: TC-2949"
};

/** Naomi's exact TC-2970 registry verdict cache root allowance from canonical CI. */
export const approvedTc2970RegistryVerdictCacheRoot: LogoutRatchet = {
  "label": "registry verdict cache option root admission (TC-2970)",
  "ruling": "Naomi's TC-2970 size ruling: exact canonical CI bytes, capped at +150 B per format over the newest root row when it merges; re-stacked on TC-2949 after #955 merged and re-measured. Details: TC-2970",
  "base": "efb14e603ba4a49c4bb70690a4c501295e2292cf",
  "sourceCommits": ["e04620cbd235645a02b55cf077efcaa2e7381fdf"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43469342097",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43469342097/job/132036794375",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43469342097/job/132036794928"
    ]
  },
  "root": {
    "delta": { "index.mjs": 127, "index.cjs": 86 },
    "ceiling": { "index.mjs": 1524295, "index.cjs": 1458732 }
  },
  "reason": "sdk-core's registry lookups take an opt-in verdictCache (the option branch in lookupOwnerRegistryVerdict, the route-denial drops in resolveRegistryResource and resolveFailClosedTinyCloudHosts); the cache itself ships in the separate @tinycloud/sdk-core/registry-verdict-cache entry. Canonical Node 22/Bun 1.3.14 CI measured 1524295/1458732 gzip -9 bytes on e04620cb, based on efb14e60. This is +127/+86 over the TC-2949 ceilings 1524168/1458646, within Naomi's +150-byte per-format cap. Other ceilings are unchanged. Details: TC-2970"
};

/** Naomi's exact TC-2913 OpenKey continuation root allowance from canonical CI. */
export const approvedTc2913OpenKeyContinuationRoot: LogoutRatchet = {
  "label": "OpenKey one-window sign-in continuation root admission (TC-2913)",
  "ruling": "Naomi's TC-2913 size ruling: exact canonical CI bytes, capped at +800 B per format over the newest root row when it merges; stacked on TC-2970 after rebasing onto c8e53a9a. Details: TC-2913",
  "base": "c8e53a9aad80758dd3492c1714e40e6bd348c61b",
  "sourceCommits": ["8219765ba399cbcc85630c2057cf913bb82dcb43"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43486822245",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43486822245/job/132097360178",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43486822245/job/132097360229"
    ]
  },
  "root": {
    "delta": { "index.mjs": 765, "index.cjs": 686 },
    "ceiling": { "index.mjs": 1525060, "index.cjs": 1459418 }
  },
  "reason": "TinyCloudWeb.signIn() reserves the OpenKey window in the click handler and continues the server-selected identity's sign-in and approval in that window; before activation the SDK verifies the pinned identity, the exact signed SIWE bytes, strict ReCaps, session key, origin and nonce. Canonical Node 22/Bun 1.3.14 CI measured 1525060/1459418 gzip -9 bytes on 8219765b, based on c8e53a9a. This is +765/+686 over the TC-2970 ceilings 1524295/1458732, within Naomi's +800-byte per-format cap. Other ceilings are unchanged. Details: TC-2913"
};

/** Naomi's exact TC-2987 browser registry absent-reads root allowance from canonical CI. */
export const approvedTc2987RegistryAbsentReadsRoot: LogoutRatchet = {
  "label": "browser registry absent-reads root admission (TC-2987)",
  "ruling": "Naomi's TC-2987 size ruling: exact canonical CI bytes over the newest root row when it merges, capped at +250 B per format for this row (raised from +150 B for the security fix's data-read intent plumbing); stacked on TC-2913 after #950 merged. Details: TC-2987",
  "base": "d681e85871e34840720e2474d9091544fca4618e",
  "sourceCommits": ["f6d8a996585de94ee708e6b838b2ce8b7e74b34e"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43495495915",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43495495915/job/132127386304",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43495495915/job/132127386521"
    ]
  },
  "root": {
    "delta": { "index.mjs": 115, "index.cjs": 211 },
    "ceiling": { "index.mjs": 1525175, "index.cjs": 1459629 }
  },
  "reason": "TinyCloudWeb selects the absent-reads registry verdict cache: a confirmed absence is reused for up to 60 s only by lookups marked as signed data reads, which the routing options, node-sdk forwarding and the sign-in resolver carry to the registry lookup; every unmarked lookup asks the registry. Canonical Node 22/Bun 1.3.14 CI measured 1525175/1459629 gzip -9 bytes on f6d8a996, based on d681e858. This is +115/+211 over the TC-2913 ceilings 1525060/1459418, within Naomi's +250-byte per-format cap for this row. Other ceilings are unchanged. Details: TC-2987"
};

/** Naomi's exact TC-2937 owner-signed share placement root allowance from canonical CI. */
export const approvedTc2937SharePlacementRoot: LogoutRatchet = {
  "label": "owner-signed share placement root admission (TC-2937)",
  "ruling": "Naomi's TC-2937 size ruling: exact canonical CI bytes, capped at +800 B per format over the newest root row when it merges; re-stacked on TC-2987 after #966 merged. Details: TC-2937",
  "base": "d4949e8c02990c0f1bb67da6b8879b0fe93cdadd",
  "sourceCommits": ["5a99f8b8437e83593ba562f330a18ae32e5fd23a"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43531110930",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43531110930/job/132248767179",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43531110930/job/132248766860"
    ]
  },
  "root": {
    "delta": { "index.mjs": 703, "index.cjs": 690 },
    "ceiling": { "index.mjs": 1525878, "index.cjs": 1460319 }
  },
  "reason": "Native sharing envelopes may carry an opt-in wallet-owner-signed placement that receivers verify before routing to its destination; the root carries the envelope fields, placement routing and the frozen bridge, while placement verification loads from the separate share-placement entry. Canonical Node 22/Bun 1.3.14 CI measured 1525878/1460319 gzip -9 bytes on 5a99f8b8, based on d4949e8c. This is +703/+690 over the TC-2987 ceilings 1525175/1459629, within Naomi's +800-byte per-format cap. Other ceilings are unchanged. Details: TC-2937"
};

/** Naomi's exact TC-3030 tinycloud.one first-party origins root allowance from canonical CI. */
export const approvedTc3030FirstPartyOriginsRoot: LogoutRatchet = {
  "label": "tinycloud.one first-party origins (TC-3030)",
  "ruling": "Naomi's ruling (a), 2026-11-15: one add-only row for #987's exact canonical CI bytes; index.mjs +12 B over the TC-2937 ceiling, index.cjs measured under its ceiling and left unchanged (the 10-24 practice).",
  "base": "37d930ec31806b28ff83f0801bd35308d73a9e6d",
  "sourceCommits": ["a7b59fa11333d7efa65a9993f3ebb026c47baf76"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43575663539",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43575663539/job/132389214068",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43575663539/job/132389213878"
    ]
  },
  "root": {
    "delta": { "index.mjs": 12, "index.cjs": 0 },
    "ceiling": { "index.mjs": 1525890, "index.cjs": 1460319 }
  },
  "reason": "The bootstrap first-party origin list gains tinycloud.one and TinyChat's native webview origins as SDK-only entries, which the web-sdk root bundles. Canonical Node 22/Bun 1.3.14 CI on the master merge of #987 (47b18bde, first parent 37d930ec) measured index.mjs 1525890 and index.cjs 1460232 gzip -9 bytes: +12 over the TC-2937 ceiling 1525878 for index.mjs, and index.cjs is under its ceiling 1460319, which stays. No other ceiling moves. Details: TC-3030"
};

/** Naomi's exact TC-3076 child-expiry root allowance from canonical CI. */
export const approvedTc3076ChildExpiryRoot: LogoutRatchet = {
  "label": "child expiry held to the parent's whole second (TC-3076)",
  "ruling": "Naomi's TC-3076 ruling: a ratchet row in the #990 pattern for #993's exact canonical CI bytes; index.mjs +76 B over the TC-3030 ceiling, index.cjs measured under its ceiling and left unchanged. Details: TC-3076",
  "base": "ef1c9d3b4c628ad6214e3e10e3ed18d21f90bda2",
  "sourceCommits": ["711903b39d7ac6ba79b35bb788603d51c7f1d71b"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43780256449",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43780256449/job/133015588807",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/43780256449/job/133015588980"
    ]
  },
  "root": {
    "delta": { "index.mjs": 76, "index.cjs": 0 },
    "ceiling": { "index.mjs": 1525966, "index.cjs": 1460319 }
  },
  "reason": "useDelegation, createSubDelegation and grantRuntimePermissions hold a child's expiry to its parent's whole second, through one rounding helper and a refusal for a delegation with under a second left; node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #993 (711903b3, based on master ef1c9d3b) measured index.mjs 1525966 and index.cjs 1460286 gzip -9 bytes: +76 over the TC-3030 ceiling 1525890 for index.mjs, and index.cjs is under its ceiling 1460319, which stays. No other ceiling moves. Details: TC-3076"
};

/** The exact TC-3168 v1 default-node root allowance from canonical CI. */
export const approvedTc3168V1DefaultNodeRoot: LogoutRatchet = {
  "label": "v1-only owner on the default node keeps its 3.11 route (TC-3168)",
  "ruling": "TC-3168 size ruling: a ratchet row in the TC-3076 pattern for #1024's exact canonical CI bytes; index.mjs +124 B and index.cjs +198 B over the TC-3076 ceilings, each under the 800 B per-row cap. Details: TC-3168",
  "base": "d8f2d10a36fb4ebe201ae33d27b21ff39cbc24e5",
  "sourceCommits": ["47ea08a52142a303152d38c290f2361f763f3e8e"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44135735800",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44135735800/job/134224638801",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44135735800/job/134224638829"
    ]
  },
  "root": {
    "delta": { "index.mjs": 124, "index.cjs": 198 },
    "ceiling": { "index.mjs": 1526090, "index.cjs": 1460517 }
  },
  "reason": "A verified v1-only registry record that names only the default node routes there as in 3.11, through an explicit legacy marker on the registered verdict and the node-sdk automatic-setup gate; node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1024 (47ea08a5, based on master d8f2d10a) measured index.mjs 1526090 and index.cjs 1460517 gzip -9 bytes: +124 and +198 over the TC-3076 ceilings 1525966 and 1460319. No other ceiling moves. Details: TC-3168"
};

/** The exact TC-3172 delegateTo notBefore root allowance from canonical CI. */
export const approvedTc3172DelegateNotBeforeRoot: LogoutRatchet = {
  "label": "delegateTo notBefore option on the node-sdk (TC-3172)",
  "ruling": "TC-3172 size ruling: a ratchet row in the TC-3168 pattern for #1025's exact canonical CI bytes; index.mjs +173 B and index.cjs +160 B over the TC-3168 ceilings, each under the 800 B per-row cap. Details: TC-3172",
  "base": "875e26acdc1444d4f1c144efbf692d68c8ba2cb8",
  "sourceCommits": ["0fab85aac8cf09b4bace5c3460b0788c1d6de980"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44165332811",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44165332811/job/134329745596",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44165332811/job/134329747802"
    ]
  },
  "root": {
    "delta": { "index.mjs": 173, "index.cjs": 160 },
    "ceiling": { "index.mjs": 1526263, "index.cjs": 1460677 }
  },
  "reason": "TinyCloudNode.delegateTo takes an optional notBefore that is validated and passed through to the delegation's nbf, with the refusals for an invalid date, a time at or after expiry, and a future start; node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1025 (0fab85aa, based on master 875e26ac) measured index.mjs 1526263 and index.cjs 1460677 gzip -9 bytes: +173 and +160 over the TC-3168 ceilings 1526090 and 1460517. No other ceiling moves. Details: TC-3172"
};

/** The exact TC-3194 native share links root allowance from canonical CI. */
export const approvedTc3194NativeShareLinksRoot: LogoutRatchet = {
  "label": "native share links on the sdk-core (TC-3194)",
  "ruling": "Naomi's TC-3194 size ruling (policy review): a ratchet row in the TC-3172 pattern for #1033's exact canonical CI bytes; index.mjs +2196 B and index.cjs +1288 B over the TC-3172 ceilings, approved above the 800 B per-row cap for native share links instead of lazy-loading them. Details: TC-3194",
  "base": "0b5a6bc84b7c3e3fdbd9f392d009ca1e08e42d1f",
  "sourceCommits": ["ffa4b6a082609de3b57cedf4d747fad2e2f5d253"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44203379707",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44203379707/job/134462959549",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44203379707/job/134462959979"
    ]
  },
  "root": {
    "delta": { "index.mjs": 2196, "index.cjs": 1288 },
    "ceiling": { "index.mjs": 1528459, "index.cjs": 1461965 }
  },
  "reason": "SharingService grants several resources in one share, signs one recipient child over all of them, and adds inspectShareToken, which checks a share token offline against the owner's wallet signature and returns the owner, the resources, when access ends and the root CID; sdk-core and node-sdk are bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1033 (ffa4b6a0, based on master 0b5a6bc8) measured index.mjs 1528459 and index.cjs 1461965 gzip -9 bytes: +2196 and +1288 over the TC-3172 ceilings 1526263 and 1460677. No other ceiling moves. Details: TC-3194"
};

/** The exact TC-3243 account registry sync busy-retry root allowance from canonical CI. */
export const approvedTc3243SdkOwnsBusyRetryRoot: LogoutRatchet = {
  "label": "account registry sync leaves busy retries to the SDK (TC-3243)",
  "ruling": "TC-3243 size ruling (Naomi): a ratchet row in the TC-3194 pattern for #1038's exact canonical CI bytes over #1033's ceilings; index.mjs +150 B and index.cjs +108 B over the TC-3194 ceilings, each under the 800 B per-row cap. Details: TC-3243",
  "base": "23953408e6724fa5f488e67e6c418c50bca83fb3",
  "sourceCommits": ["42eeab4a2f342a2c6213cc69340eb8c87413147d"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44226922450",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44226922450/job/134542228469",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44226922450/job/134542228412"
    ]
  },
  "root": {
    "delta": { "index.mjs": 150, "index.cjs": 108 },
    "ceiling": { "index.mjs": 1528609, "index.cjs": 1462073 }
  },
  "reason": "TinyCloudNode's account registry sync stops, with a warning, on a node busy or timeout answer that the SDK has already retried, instead of retrying it again; node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1038 (42eeab4a, based on master 23953408) measured index.mjs 1528609 and index.cjs 1462073 gzip -9 bytes: +150 and +108 over the TC-3194 ceilings 1528459 and 1461965. No other ceiling moves. Details: TC-3243"
};

/** The exact TC-3285 secret type root allowance from canonical CI. */
export const approvedTc3285SecretTypesRoot: LogoutRatchet = {
  "label": "optional secret type and getEntry (TC-3285)",
  "ruling": "TC-3285 size ruling (Naomi): a ratchet row in the TC-3243 pattern for #1042's exact canonical CI bytes over the TC-3243 ceilings; index.mjs +227 B and index.cjs +219 B, each under the 800 B per-row cap. Details: TC-3285",
  "base": "b758e712acf147bc3b2f801418b78c3bea4bf917",
  "sourceCommits": ["342ac278df3699db027e0ab54ae2340d3d05f3b5"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44376412165",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44376412165/job/135056649418",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44376412165/job/135056650074"
    ]
  },
  "root": {
    "delta": { "index.mjs": 227, "index.cjs": 219 },
    "ceiling": { "index.mjs": 1528836, "index.cjs": 1462292 }
  },
  "reason": "SecretsService reads a secret's optional type (getEntry) and validates the type on put; sdk-services, sdk-core, node-sdk and web-sdk expose it and are bundled into the web-sdk root. The TOTP helpers are a separate subpath and are not in the root. Canonical Node 22/Bun 1.3.14 CI on #1042 (342ac278, based on master ae9a23c9) measured index.mjs 1528836 and index.cjs 1462292 gzip -9 bytes: +227 and +219 over the TC-3243 ceilings 1528609 and 1462073. No other ceiling moves. Details: TC-3285"
};

/** The exact TC-3286 share-links-without-delegation-actions root allowance from canonical CI. */
export const approvedTc3286ShareNoDelegationActionsRoot: LogoutRatchet = {
  "label": "share links never carry tinycloud.delegation actions (TC-3286)",
  "ruling": "TC-3286 size ruling (Naomi): a ratchet row in the #1038 pattern for #1043's exact canonical CI bytes, restated over the TC-3285 ceilings after #1042 merged first; index.mjs +103 B and index.cjs +48 B over the TC-3285 ceilings, each under the 800 B per-row cap. Details: TC-3286",
  "base": "400cf7f1652d079abb5c8382736f9c2ba8c4cb6a",
  "sourceCommits": ["800a57fbd0239558c5783d77c761b3132de2da31"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44392278215",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44392278215/job/135112809282",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44392278215/job/135112809572"
    ]
  },
  "root": {
    "delta": { "index.mjs": 103, "index.cjs": 48 },
    "ceiling": { "index.mjs": 1528939, "index.cjs": 1462340 }
  },
  "reason": "SharingService refuses tinycloud.delegation actions in share links (sharing.generate, the child delegation a recipient creates from a received link, and preflightGenerate); sdk-core is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1043 (800a57fb, master 400cf7f1 merged in) measured index.mjs 1528939 and index.cjs 1462340 gzip -9 bytes: +103 and +48 over the TC-3285 ceilings 1528836 and 1462292. No other ceiling moves. Details: TC-3286"
};

/** The exact TC-2944 vault-path classifier root allowance from canonical CI. */
export const approvedTc2944VaultPathClassifierRoot: LogoutRatchet = {
  "label": "vault paths classified by what they cover, for the dedicated vault address (TC-2944)",
  "ruling": "size-ruling: Naomi 2026-11-19, TC-2944: web-sdk root bundle growth from the vault-path classifier accepted at CI's measured numbers (about +700 / +330 B); security routing. Details: TC-2944",
  "base": "e7e5d47bf76ea6c5a851c57bec470c108725299b",
  "sourceCommits": ["f5259377681da055a78d5a4508176f939b4eaa35"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44533528238",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44533528238/job/135592824606",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44533528238/job/135592824800"
    ]
  },
  "root": {
    "delta": { "index.mjs": 686, "index.cjs": 273 },
    "ceiling": { "index.mjs": 1529625, "index.cjs": 1462613 }
  },
  "reason": "The vault routing classifier (sdk-services resourceRouting, sdk-core delegation classification, node-sdk activation routing) reads which resources a request or grant names or covers by their ancestors, so a request or grant that reaches vault data goes to the dedicated vault address; sdk-services, sdk-core and node-sdk are bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1069 (f5259377, master e7e5d47b merged in) measured index.mjs 1529625 and index.cjs 1462613 gzip -9 bytes: +686 and +273 over the TC-3286 ceilings 1528939 and 1462340 (+722 and +361 over the merge base). No other ceiling moves. Details: TC-2944"
};

/** The exact TC-3448 on-behalf permission prompt root allowance from canonical CI. */
export const approvedTc3448OnBehalfPromptRoot: LogoutRatchet = {
  "label": "permission prompt names the app a request is for (TC-3448)",
  "ruling": "size-ruling: TC-3448 row tc3448OnBehalfPromptRoot raises the web-sdk root ceilings by CI's measured delta for the on-behalf modal (Monica's strings + gating)",
  "base": "c2f4cc7692286a9c84ac709bf22a5f148493c6cb",
  "sourceCommits": ["8bfd1d1b8b996ecec278ef151c3ac0dab7c8e684"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44558524675",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44558524675/job/135681081190",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44558524675/job/135681081827"
    ]
  },
  "root": {
    "delta": { "index.mjs": 47, "index.cjs": 56 },
    "ceiling": { "index.mjs": 1529672, "index.cjs": 1462669 }
  },
  "reason": "The web-sdk permission prompt can name the app a request is for and hide the 30-day option (PermissionRequestModal, requestPermissionsCore). Canonical Node 22/Bun 1.3.14 CI on #1095 (8bfd1d1b, master c2f4cc76) measured index.mjs 1529672 and index.cjs 1462669 gzip -9 bytes: +47 and +56 over the TC-2944 ceilings 1529625 and 1462613. No other ceiling moves. Details: TC-3448"
};

/** The exact TC-2490 one-approval multi-space session root allowance from canonical CI. */
export const approvedTc2490OneApprovalRoot: LogoutRatchet = {
  "label": "one OpenKey approval for a multi-space session (TC-2490)",
  "ruling": "size-ruling: TC-2490 row tc2490OneApprovalRoot index.mjs 1529858 (+186), index.cjs 1462849 (+180) gzip bytes over the tc3448 ceilings, CI's canonical figure. Details: TC-2490",
  "base": "c5a7f854291974630f3595aa1ef45466beca67c6",
  "sourceCommits": ["53e4dc7884c2e5336e57d8c6e901619896a3ddc0"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44600709897",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44600709897/job/135831028234",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44600709897/job/135831028201"
    ]
  },
  "root": {
    "delta": { "index.mjs": 186, "index.cjs": 180 },
    "ceiling": { "index.mjs": 1529858, "index.cjs": 1462849 }
  },
  "reason": "TinyCloudNode accepts a signed session grant spanning several of the owner's spaces, keeps each resource's own space in portable grants, and picks a manifest sign-in's primary space among its own requested spaces; node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1060 (53e4dc78, master c5a7f854 merged in) measured index.mjs 1529858 and index.cjs 1462849 gzip -9 bytes: +186 and +180 over the TC-3448 ceilings 1529672 and 1462669. No other ceiling moves. Details: TC-2490"
};

/** The exact TC-3661 share-link host root allowance from canonical CI. */
export const approvedTc3661ShareLinkHostRoot: LogoutRatchet = {
  "label": "a share link's host is used when the owner has no registry record (TC-3661)",
  "ruling": "size-ruling: TC-3661 row tc3661ShareLinkHostRoot index.mjs 1530053 (+195), index.cjs 1462997 (+148) gzip bytes over the tc2490 ceilings, CI's canonical figure. Details: TC-3661",
  "base": "cb3edeab4f66ae2fc7f84243c7b8fdc3a15fc812",
  "sourceCommits": ["d648dd280c96c43dee992e6339cf153f64fa5c34"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44919854667",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44919854667/job/136893305938",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/44919854667/job/136893305988"
    ]
  },
  "root": {
    "delta": { "index.mjs": 195, "index.cjs": 148 },
    "ceiling": { "index.mjs": 1530053, "index.cjs": 1462997 }
  },
  "reason": "TinyCloudNode takes a share link's host as the destination when the owner has no registry record and the host is a known TinyCloud node (SharingService receivedHostHintTransport, isKnownTinyCloudNode); node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1114 (d648dd28, master cb3edeab) measured index.mjs 1530053 and index.cjs 1462997 gzip -9 bytes: +195 and +148 over the TC-2490 ceilings 1529858 and 1462849. No other ceiling moves. Details: TC-3661"
};

/** The exact TC-3522 renewed session end root allowance from canonical CI. */
export const approvedTc3522LeaseAskRoot: LogoutRatchet = {
  "label": "a renewed session delegates up to the end the node renewed it to (TC-3522)",
  "ruling": "size-ruling: TC-3522 row tc3522LeaseAskRoot index.mjs 1530103 (+50), index.cjs 1463084 (+87) gzip bytes over the tc3661 ceilings, CI's canonical figure, within the ruled +100 B / +100 B. Details: TC-3522",
  "base": "628be3c4bd1c633bb7f676f6c32c761cf8b596df",
  "sourceCommits": ["e4913f37af9b5fef23f6874895a160bae5d08ee8"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45054824553",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45054824553/job/137307609390",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45054824553/job/137307609492"
    ]
  },
  "root": {
    "delta": { "index.mjs": 50, "index.cjs": 87 },
    "ceiling": { "index.mjs": 1530103, "index.cjs": 1463084 }
  },
  "reason": "TinyCloudNode.sessionEnd gives the end the node renewed a session to after restoreSessionWithRenewal, and delegateTo and planDelegation delegate up to it; node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1123 (e4913f37, master 628be3c4 merged in) measured index.mjs 1530103 and index.cjs 1463084 gzip -9 bytes: +50 and +87 over the TC-3661 ceilings 1530053 and 1462997. No other ceiling moves. Details: TC-3522"
};

/** The exact TC-3443 generic app-folder manifest root allowance. */
export const approvedTc3443GenericManifestRoot: LogoutRatchet = {
  "label": "a sign-in without a manifest asks only for its app's own folder (TC-3443)",
  "ruling": "size-ruling: TC-3443 row tc3443GenericManifestRoot raises the web-sdk root ceilings by CI's measured delta for the generic app-folder manifest, its warning and ownerFullAccess",
  "base": "4e4d8459a0c0f527137d2bfc359b7f97579ec2b2",
  "sourceCommits": ["19cc3d058b6f5fdb436f71238634279c3bf688d0"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45058971922",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45058971922/job/137320387744",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45058971922/job/137320387385"
    ]
  },
  "root": {
    "delta": { "index.mjs": 396, "index.cjs": 151 },
    "ceiling": { "index.mjs": 1530499, "index.cjs": 1463235 }
  },
  "reason": "A sign-in without a manifest asks only for its app's own folder (the generic app-folder manifest and its one console warning), and owner tools opt into every action on their space with ownerFullAccess (sdk-core owner-access, node-sdk and web-sdk sign-in); sdk-core and node-sdk are bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1099 (19cc3d05, master 4e4d8459 merged in) measured index.mjs 1530499 and index.cjs 1463235 gzip -9 bytes: +396 and +151 over the TC-3522 ceilings 1530103 and 1463084. No other ceiling moves. Details: TC-3443"
};

/** The exact TC-3688 account-index guard root allowance from canonical CI. */
export const approvedTc3688AccountIndexGuardRoot: LogoutRatchet = {
  "label": "account index writes are sent only when the session can write the index (TC-3688)",
  "ruling": "size-ruling: TC-3688 row tc3688AccountIndexGuardRoot index.mjs 1530603 (+104), index.cjs 1463337 (+102) gzip bytes over the tc3443 ceilings, CI's canonical figure. Details: TC-3688",
  "base": "2cb453f6523219d12bce66489fc2625782e970fa",
  "sourceCommits": ["13fe661a2d7535b5493e83b42efe4d288722ac1a"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45063241608",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45063241608/job/137333621784",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45063241608/job/137333621819"
    ]
  },
  "root": {
    "delta": { "index.mjs": 104, "index.cjs": 102 },
    "ceiling": { "index.mjs": 1530603, "index.cjs": 1463337 }
  },
  "reason": "AccountService skips the account index writes (and index setup) when the session's recap lacks tinycloud.sql write and schema on the account database; sdk-core and node-sdk are bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1116 (13fe661a, master 2cb453f6 merged in) measured index.mjs 1530603 and index.cjs 1463337 gzip -9 bytes: +104 and +102 over the TC-3443 ceilings 1530499 and 1463235. No other ceiling moves. Details: TC-3688"
};

export const approvedTc3443SessionRetireRoot: NonNullable<Ledger["tc3443SessionRetireRoot"]> = {
  "label": "sign-out retires the session at the node, with the retire code in a lazy chunk (TC-3443)",
  "ruling": "size-ruling: TC-3443 row tc3443SessionRetireRoot index.mjs 1531668 (+1065), index.cjs 1464420 (+1083) gzip bytes over the tc3688 ceilings, kv-storage worker 780957 (+54) and replica worker 774682 (+121) gzip bytes over the tc2931 ceilings, CI's canonical figures. Details: TC-3443",
  "base": "7d438ee4050498859d23ff3bb2f9022908b85b4c",
  "sourceCommits": ["6ca3c9118bc045d731ae383523289a2c1e832741"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45067208416",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45067208416/job/137345926164",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45067208416/job/137345926173"
    ]
  },
  "root": {
    "delta": { "index.mjs": 1065, "index.cjs": 1083 },
    "ceiling": { "index.mjs": 1531668, "index.cjs": 1464420 }
  },
  "worker": { "delta": 54, "ceiling": 780957 },
  "replicaWorker": { "delta": 121, "ceiling": 774682 },
  "reason": "Sign-out asks the node to stop accepting the session's keys; the retire request is in a lazy chunk loaded at session start, and the validateSessionRoot WASM export is bundled into the replica and kv-storage workers; sdk-core and node-sdk are bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14/Rust 1.99.0 CI on #1118 (6ca3c911, master 7d438ee4 merged in) measured index.mjs 1531668 and index.cjs 1464420 gzip -9 bytes: +1065 and +1083 over the TC-3688 ceilings 1530603 and 1463337; the kv-storage worker 780957 (+54 over 780903) and replica.worker.js 774682 (+121 over 774561). No other ceiling moves. Details: TC-3443"
};

export const approvedTc3443PortFolderRoot: LogoutRatchet = {
  "label": "an app without a manifest gets a folder that includes its port (TC-3443)",
  "ruling": "size-ruling: TC-3443 #1134 (2026-11-22 21:38Z): web-sdk root may grow index.mjs +1914 / index.cjs +865 gzip bytes over the tc3443SessionRetireRoot ceilings, per CI run 45071400680; workers unchanged. Details: TC-3443",
  "base": "d382af88a04cfe10c04ad70f82ffdc3c6cf3aa15",
  "sourceCommits": ["3bb106314aa21a3c29d2d42cd1daa74cf1d3211b"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45071400680",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45071400680/job/137358939899",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45071400680/job/137358940187"
    ]
  },
  "root": {
    "delta": { "index.mjs": 1914, "index.cjs": 865 },
    "ceiling": { "index.mjs": 1533582, "index.cjs": 1465285 }
  },
  "reason": "Canonical Node 22/Bun 1.3.14/Rust 1.99.0 CI on #1134 (7e04e8d4, master d382af88 merged in) measured index.mjs 1533582 and index.cjs 1465285 gzip -9 bytes: +1914 and +865 over the tc3443SessionRetireRoot ceilings 1531668 and 1464420. The workers and every other ceiling stay at their ledger values. Details: TC-3443"
};

/** The exact TC-3704 OpenKey-prompt root allowance from canonical CI. */
export const approvedTc3704OpenKeyPromptRoot: LogoutRatchet = {
  "label": "the SDK permission prompt is skipped when OpenKey signs and shows the request (TC-3704)",
  "ruling": "size-ruling: TC-3704 row tc3704OpenKeyPromptRoot index.mjs 1533915 (+333), index.cjs 1465566 (+281) gzip bytes over the tc3443PortFolderRoot ceilings, CI's canonical figure. Details: TC-3704",
  "base": "fbdbaa7ba8e66fb0fc91d2815df2a5eb90299c94",
  "sourceCommits": ["ac08001eab851e5e4965a855f3179c791831fd00"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45074741963",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45074741963/job/137369362680",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45074741963/job/137369362946"
    ]
  },
  "root": {
    "delta": { "index.mjs": 333, "index.cjs": 281 },
    "ceiling": { "index.mjs": 1533915, "index.cjs": 1465566 }
  },
  "reason": "requestPermissions skips the SDK prompt when OpenKey signs and shows the request, and sends OpenKey the app's name as display-only text with the sign request (TinyCloudWeb, openKeySignPresentation); the web-sdk root bundles both. Canonical Node 22/Bun 1.3.14 CI on #1117 (934c8daf, master fbdbaa7b merged in) measured index.mjs 1533915 and index.cjs 1465566 gzip -9 bytes: +333 and +281 over the tc3443PortFolderRoot ceilings 1533582 and 1465285. No other ceiling moves. Details: TC-3704"
};

/** The exact TC-3731 manifest owner token root allowance from canonical CI. */
export const approvedTc3731ManifestOwnerRoot: LogoutRatchet = {
  "label": "a manifest permission path can hold the token {owner} (TC-3731)",
  "ruling": "size-ruling: TC-3731 row tc3731ManifestOwnerRoot index.mjs 1534530 (+615), index.cjs 1466077 (+511) gzip bytes over the tc3704OpenKeyPromptRoot ceilings, CI's canonical figure (2026-11-22). Details: TC-3731",
  "base": "895bfdc72d6d4e70f5bac72f39b373e2195e7dcd",
  "sourceCommits": ["a877975473564b71c9999c885b353e10220a2924"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45078405861",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45078405861/job/137380725081",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45078405861/job/137380725327"
    ]
  },
  "root": {
    "delta": { "index.mjs": 615, "index.cjs": 511 },
    "ceiling": { "index.mjs": 1534530, "index.cjs": 1466077 }
  },
  "reason": "TinyCloudNode and NodeUserAuthorization bind the signer's did:pkh owner into manifest permission paths that hold {owner}, and a restored web session resolves the token with its own address and chain id; sdk-core and node-sdk are bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1121 (c3425b3a, master 895bfdc7 merged in) measured index.mjs 1534530 and index.cjs 1466077 gzip -9 bytes: +615 and +511 over the tc3704OpenKeyPromptRoot ceilings 1533915 and 1465566. No other ceiling moves. Details: TC-3731"
};

/** The exact TC-3443 line-break app id root allowance from canonical CI. */
export const approvedTc3443AppIdLineBreakRoot: LogoutRatchet = {
  "label": "a host with a line break gets its own o_ folder (TC-3443)",
  "ruling": "size-ruling: TC-3443 row tc3443AppIdLineBreakRoot index.mjs 1534531 (+1), index.cjs 1466079 (+2) gzip bytes over the tc3731ManifestOwnerRoot ceilings, CI's canonical figure (2026-11-22). Details: TC-3443",
  "base": "5cc591102a9aef7d90d880e97671a2261f0f5b41",
  "sourceCommits": ["3d2ff8abd3e5a5562803d6e28aa83540333e5c46"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45082592488",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45082592488/job/137393874380",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45082592488/job/137393874698"
    ]
  },
  "root": {
    "delta": { "index.mjs": 1, "index.cjs": 2 },
    "ceiling": { "index.mjs": 1534531, "index.cjs": 1466079 }
  },
  "reason": "A host with a line break gets its own o_ folder like any other host that is not a domain name, matching the vectors shared with OpenKey (sdk-core owner-access); sdk-core is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1135 (354f2184, master 5cc59110 merged in) measured index.mjs 1534531 and index.cjs 1466079 gzip -9 bytes: +1 and +2 over the tc3731ManifestOwnerRoot ceilings 1534530 and 1466077. No other ceiling moves. Details: TC-3443"
};

/** The exact TC-3549 kept-approvals root allowance from canonical CI. */
export const approvedTc3549KeptApprovalsRoot: LogoutRatchet = {
  "label": "ordinary runtime permission approvals stay approved across a page reload (TC-3549)",
  "ruling": "size-ruling: TC-3549 (2026-11-23) row tc3549KeptApprovalsRoot index.mjs 1535425 (+894), index.cjs 1466887 (+808) gzip bytes over the tc3443AppIdLineBreakRoot ceilings, CI's canonical figure. Details: TC-3549",
  "base": "6e4d8ab69d787f25723038728ee56da11d03657f",
  "sourceCommits": ["39b0fd671d1865b7708a149055576a8f2d99816a"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45085618316",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45085618316/job/137403426242",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45085618316/job/137403426480"
    ]
  },
  "root": {
    "delta": { "index.mjs": 894, "index.cjs": 808 },
    "ceiling": { "index.mjs": 1535425, "index.cjs": 1466887 }
  },
  "reason": "TinyCloudWeb keeps an approved, ordinary runtime permission grant with the session so it is active again after a page reload, for the app it was approved for, and TinyCloudNode takes a grant filter and a reuseExisting option; node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1102 (39b0fd67, master acb3dd2e) measured index.mjs 1535425 and index.cjs 1466887 gzip -9 bytes: +894 and +808 over the tc3443AppIdLineBreakRoot ceilings 1534531 and 1466079. No other ceiling moves. Details: TC-3549"
};

/** The exact TC-3617 renewer-changed session renewal root allowance from canonical CI. */
export const approvedTc3617HostedMcpLeaseRoot: LogoutRatchet = {
  "label": "a session renewal whose lease names a replaced renewer asks the owner again (TC-3617)",
  "ruling": "size-ruling: TC-3617 (2026-11-23) row tc3617HostedMcpLeaseRoot index.mjs 1535484 (+59), index.cjs 1466903 (+16) gzip bytes over the tc3549KeptApprovalsRoot ceilings, CI's canonical figure, within the ruled +100 B / +100 B. Details: TC-3617",
  "base": "d4c0cf6b3df06f79bd9acfeadc31970e9a41da86",
  "sourceCommits": ["cea5dad7992f88b7bd1ee2ad1e154967f139b7bd"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45089187188",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45089187188/job/137414613992",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45089187188/job/137414613915"
    ]
  },
  "root": {
    "delta": { "index.mjs": 59, "index.cjs": 16 },
    "ceiling": { "index.mjs": 1535484, "index.cjs": 1466903 }
  },
  "reason": "TinyCloudNode.getRenewalEffectiveExpiry refuses a session lease issued to a renewer the node no longer advertises with the coded RenewalRenewerChangedError, so the owner is asked again; node-sdk is bundled into the web-sdk root. Canonical Node 22/Bun 1.3.14 CI on #1122 (cea5dad7, master 27908364) measured index.mjs 1535484 and index.cjs 1466903 gzip -9 bytes: +59 and +16 over the tc3549KeptApprovalsRoot ceilings 1535425 and 1466887. No other ceiling moves. Details: TC-3617"
};

/** The exact TC-3947 revoked-grant JSON refusal root allowance from canonical CI. */
export const approvedTc3947ReplicaRevokeRoot: NonNullable<Ledger["tc3947ReplicaRevokeRoot"]> = {
  "label": "a revoked grant in the node's JSON refusal is read as a revocation (TC-3947)",
  "ruling": "size-ruling: TC-3947 (2026-11-23) row tc3947ReplicaRevokeRoot index.mjs 1535546 (+62), index.cjs 1466953 (+50) gzip bytes over the tc3617HostedMcpLeaseRoot ceilings, kv-storage worker 781191 (+234) and replica worker 774920 (+238) gzip bytes over the tc3443SessionRetireRoot ceilings, CI's canonical figures. Details: TC-3947",
  "base": "3ad8bb80e3b3b1f2342f4663cfe72f0ecd881093",
  "sourceCommits": ["d79271d35eefa9471209446e506284b3ecbb704e"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45102787771",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45102787771/job/137457227215",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45102787771/job/137457227567"
    ]
  },
  "root": {
    "delta": { "index.mjs": 62, "index.cjs": 50 },
    "ceiling": { "index.mjs": 1535546, "index.cjs": 1466953 }
  },
  "worker": { "delta": 234, "ceiling": 781191 },
  "replicaWorker": { "delta": 238, "ceiling": 774920 },
  "reason": "KVService.changes and the replica transport read the node's JSON revocation refusal ({\"code\", \"error\"}, nodes 1.25.17 and later) as a revocation before matching the revocation text; sdk-services is bundled into the web-sdk root and, with the replica transport, into the replica and kv-storage workers. Canonical Node 22/Bun 1.3.14 CI on #1138 (d79271d3, master 3ad8bb80) measured index.mjs 1535546 and index.cjs 1466953 gzip -9 bytes: +62 and +50 over the tc3617HostedMcpLeaseRoot ceilings 1535484 and 1466903; kv-storage worker 781191 and replica worker 774920: +234 and +238 over the tc3443SessionRetireRoot ceilings 780957 and 774682. No other ceiling moves. Details: TC-3947"
};

/** The exact TC-3801 per-secret keys root allowance from canonical CI. */
export const approvedTc3801NamedKeysRoot: LogoutRatchet = {
  "label": "opt-in per-secret keys (TC-3801)",
  "ruling": "size-ruling: TC-3801 (2026-11-23) row tc3801NamedKeysRoot index.mjs 1539368 (+3822), index.cjs 1471344 (+4391) gzip bytes over the tc3947ReplicaRevokeRoot ceilings, CI's canonical figures, no lazy-load path, the row's own cap lifted by ruling. Details: TC-3801",
  "base": "979145a429cbc0fb1c107da4e211dbabeb9afb81",
  "sourceCommits": ["f9fd4d997b3b3d42093650e10b3c175c238d486d"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45128664935",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45128664935/job/137538818194",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45128664935/job/137538818578"
    ]
  },
  "root": {
    "delta": { "index.mjs": 3822, "index.cjs": 4391 },
    "ceiling": { "index.mjs": 1539368, "index.cjs": 1471344 }
  },
  "reason": "Opted-in writes seal secrets to their own keys. sdk-services carries resealToKey, the key paths and the long-name catalogue; sdk-core carries the exact-key paths in the manifest and policy; node-sdk and web-sdk carry the read paths and writer opt-in. Canonical Node.js 22/Bun 1.3.14 CI on #1131 (f9fd4d99, master 979145a4) measured index.mjs 1539368 and index.cjs 1471344 gzip -9 bytes: +3822 and +4391 over the tc3947ReplicaRevokeRoot ceilings 1535546 and 1466953. No other ceiling moves. Details: TC-3801"
};

export const approvedTc3969SecretKeyCoverageRoot: LogoutRatchet = {
  "label": "signed secret-key permission checks (TC-3969, TC-3971)",
  "ruling": "size-ruling: TC-3969/TC-3971 js-sdk #1143: replica-size-ledger.json gains a ratchet row over tc3801NamedKeysRoot with ceilings index.mjs 1539389 (+21) and index.cjs 1471374 (+30), canonicalCI run 45143940197; other buckets unchanged.",
  "base": "bc48358291cd70d37566a85b6d50d62357ccdbb3",
  "sourceCommits": ["c302d7ce91aa00fa0df1f0edb85e5296010fc23d"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45143940197",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45143940197/job/137588595331",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45143940197/job/137588595402"
    ]
  },
  "root": {
    "delta": { "index.mjs": 21, "index.cjs": 30 },
    "ceiling": { "index.mjs": 1539389, "index.cjs": 1471374 }
  },
  "reason": "The Web SDK root includes the signed exact-key coverage check and uses the owner-bound manifest for secrets operations. Canonical Node.js 22/Bun 1.3.14 CI on #1143 (c302d7ce) measured 1539389 and 1471374 gzip -9 bytes over the TC-3801 ceilings of 1539368 and 1471344. Details: TC-3969"
};

export const approvedTc3823BotHistoryKeyRoot: LogoutRatchet = {
  "label": "verified bot-history descriptor (TC-3823)",
  "ruling": "size-ruling (10:24Z): TC-3823 js-sdk #1141: replica-size-ledger.json gains a root-only ratchet row tc3823BotHistoryKeyRoot over tc3969SecretKeyCoverageRoot with ceilings index.mjs 1539508 (+119) and index.cjs 1471446 (+72), canonicalCI run 45153655976; workers and other buckets unchanged.",
  "base": "a974542e479c6f3c5d4fab10784a330a6003983d",
  "sourceCommits": ["a8692311198e3b4643eb6018255c9013bf19c7bd"],
  "canonicalCI": {
    "run": "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45153655976",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45153655976/job/137621049279",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45153655976/job/137621049305"
    ]
  },
  "root": {
    "delta": { "index.mjs": 119, "index.cjs": 72 },
    "ceiling": { "index.mjs": 1539508, "index.cjs": 1471446 }
  },
  "reason": "The Web SDK root includes sealing to a verified bot-history key descriptor and the exact runtime grant for that key. Canonical Node.js 22/Bun 1.3.14 CI on #1141 (a8692311) measured 1539508 and 1471446 gzip -9 bytes over the TC-3969/TC-3971 ceilings of 1539389 and 1471374. Workers and other buckets are unchanged. Details: TC-3823"
};

/** The exact TC-3802 secret-key name cap root allowance from canonical CI. */
export const approvedTc3802SecretKeyCapRoot: LogoutRatchet = {
  "label": "per-secret keys: secret names over 64 characters have no key of their own (TC-3802)",
  "ruling": "size-ruling (11:29Z): TC-3802 js-sdk #1133: replica-size-ledger.json gains a root-only ratchet row tc3802SecretKeyCapRoot over tc3823BotHistoryKeyRoot with ceilings index.mjs 1539516 (+8) and index.cjs 1471453 (+7), canonicalCI run 45163202497; workers and other buckets unchanged.",
  "base": "67f965e446d1ea6a0e6d8688228b1e2d8dada833",
  "sourceCommits": ["d09e029c3a20e1213760360afa7dc16c3ff0fc33"],
  "canonicalCI": {
    "run": "45163202497",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45163202497/job/137653511265",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45163202497/job/137653512203"
    ]
  },
  "root": {
    "delta": { "index.mjs": 8, "index.cjs": 7 },
    "ceiling": { "index.mjs": 1539516, "index.cjs": 1471453 }
  },
  "reason": "A secret name over 64 characters has no key of its own, so the manifest's isSecretKeyPath refuses it: one added check in sdk-core, bundled into the web root. migrateSecrets ships at @tinycloud/sdk-services/secrets/migrate and is not part of the root bundle."
};

/** The exact TC-3862 Explorer origin root allowance from canonical CI. */
export const approvedTc3862ExplorerOriginRoot: LogoutRatchet = {
  "label": "recognize the Explorer origin for OpenKey account bootstrap (TC-3862)",
  "ruling": "Naomi approved the exact root-only +6/+8 bytes for TC-3862 js-sdk #1146, conditional on matching SQLite and PostgreSQL measurements; both canonical merge-forward jobs in run 45187540570 agree. No other bucket changes.",
  "base": "520726b1cb7f4cddf9cb0c45443afb55d2944dcb",
  "sourceCommits": ["3605a389b76b778fa77bed7acce40c6047f0631b"],
  "canonicalCI": {
    "run": "45187540570",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45187540570/job/137736956143",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45187540570/job/137736955873"
    ]
  },
  "root": {
    "delta": { "index.mjs": 6, "index.cjs": 8 },
    "ceiling": { "index.mjs": 1539522, "index.cjs": 1471461 }
  },
  "reason": "The Web SDK bundles the shared first-party allowlist, which recognizes the exact Explorer origin even when the owner has no location record. OpenKey handles account bootstrap. Details: TC-3862"
};

/** The TC-3522 root-only allowance for locally attributed invocation refusals. */
export const approvedTc3522InvocationRefusalRoot: LogoutRatchet = {
  "label": "retain signed proof attribution for invocation refusals (TC-3522)",
  "ruling": "Naomi 2026-11-23 15:39:44Z: set the absolute index.mjs ceiling to 1539880 (1539830 measured in both canonical jobs plus 50 bytes); carry the TC-3862 index.cjs ceiling and leave every optional and worker ceiling unchanged.",
  "base": "089087a0797e2f77661f98a9a7bfb5bd8b145f8c",
  "sourceCommits": ["45cbb18e7b9c762063a4c23aac199e458df95a1d"],
  "canonicalCI": {
    "run": "45204181222",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45204181222/job/137795503048",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45204181222/job/137795503716"
    ]
  },
  "root": {
    "delta": { "index.mjs": 358, "index.cjs": 0 },
    "ceiling": { "index.mjs": 1539880, "index.cjs": 1471461 }
  },
  "reason": "Both backends measured 1539830/1470750 gzip bytes at the pinned source before the TC-3862 merge-forward. The ceiling delta is relative to the TC-3862 row, not to that run's base. The Web root bundles SDK Services' invocation-time versus proof-refusal classification. Details: TC-3522"
};

const tc3522InvocationRefusalWorkerEvidence = {
  "ruling": "Naomi ACBX 2026-11-23: admit only the exact worker gzip bytes reproduced by SQLite and PostgreSQL, with zero headroom. Root, optional and gated ceilings are unchanged.",
  "base": "71da2dd0fb6961f0bc342f7cfac43c084e91aa5d",
  "sourceCommits": ["d2b8696ae792eaddea6fd8662ff451e4d307473e"],
  "canonicalCI": {
    "run": "45209040504",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45209040504/job/137812870821",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45209040504/job/137812870234"
    ]
  }
};

export const approvedTc3522InvocationRefusalKvWorker: WorkerRatchet = {
  "label": "retain invocation-refusal attribution in the kv-storage worker (TC-3522)",
  ...tc3522InvocationRefusalWorkerEvidence,
  "worker": { "delta": 146, "ceiling": 781337 },
  "reason": "The SDK Services KV refusal path ships in the hashed kv-storage worker. Both canonical jobs measured 781337 gzip -9 bytes, 146 above the TC-3947 ceiling of 781191."
};

export const approvedTc3522InvocationRefusalReplicaWorker: NonNullable<Ledger["tc3522InvocationRefusalReplicaWorker"]> = {
  "label": "retain invocation-refusal attribution in the replica worker (TC-3522)",
  ...tc3522InvocationRefusalWorkerEvidence,
  "replicaWorker": { "delta": 156, "ceiling": 775076 },
  "reason": "The SDK Services KV refusal path ships in replica.worker.js. Both canonical jobs measured 775076 gzip -9 bytes, 156 above the TC-3947 ceiling of 774920."
};

/** The exact TC-4650 kv-storage worker admission for the three added first-party bootstrap spaces. */
export const approvedTc4650BootstrapSpacesKvWorker: WorkerRatchet = {
  "label": "first-party credentials, files-for-you and messages bootstrap spaces in the kv-storage worker (TC-4650)",
  "ruling": "size-ruling: Sam 12-10 20:35Z: admit only the exact replica.mjs 53424 (+183), replica.cjs 68809 (+159) and kv-storage worker 781386 (+49) gzip bytes reproduced by SQLite and PostgreSQL (run 48528537683, jobs 149089577716 and 149089576923), with zero headroom; Sam 12-14 17:06Z raised replica.mjs ceiling by +1 B to 53425 (+184, reproduced in run 48849080495). Root, activation, gated and replica worker ceilings are unchanged. Details: TC-4650",
  "base": "24352c8f507e383112c34a4c31d11b1ddbd9fbec",
  "sourceCommits": ["03d401f02a9707cebc49815e2923299de0c46eb5"],
  "canonicalCI": {
    "run": "48528537683",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/48528537683/job/149089577716",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/48528537683/job/149089576923"
    ]
  },
  "worker": { "delta": 49, "ceiling": 781386 },
  "reason": "@tinycloud/bootstrap's BOOTSTRAP_SPACE_NAMES, re-exported by sdk-core, adds the credentials, files-for-you and messages first-party spaces with their space manifests, and that list ships in the hashed kv-storage worker. Both canonical jobs measured 781386 gzip -9 bytes, 49 above the TC-3522 ceiling of 781337 (master 24352c8f measured 781170 in run 48496117592). replica.worker.js measured 774970, under its 775076 ceiling, and keeps it. The paired optional ledger record tc4650 carries the first-import bytes. Details: TC-4650"
};

export const approvedTc3810ReaderRoot: LogoutRatchet = {
  "label": "read wallet-signed ReCap delegation modes (TC-3810 A1)",
  "ruling": "Naomi 15:40:24Z approved the exact combined canonical CI measurement up to +181 B ESM and +107 B CJS over #1148's measured bytes. Naomi 17:23Z: ceilings set to the canonical measurement from Replica run 45220085215 (+179/+110 over #1148); the CJS +3 B over the earlier allowance is accepted as minifier variance of the ruled reader change.",
  "base": "eb4a66fd4525575618679e3204e8082a90c640ce",
  "sourceCommits": [
    "fde4cc70a2dc0e2c64cd9638f2f01dc1e696e117"
  ],
  "canonicalCI": {
    "run": "45220085215",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45220085215/job/137851673053",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45220085215/job/137851672657"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 179,
      "index.cjs": 110
    },
    "ceiling": {
      "index.mjs": 1540015,
      "index.cjs": 1470863
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 45220085215, provisional head 3b44e890) measured 1540015/1470863 gzip bytes, 179/110 over #1148's measured 1539836/1470753. The Web SDK root reads signed attenuable and terminal ReCap delegation modes. Details: TC-3810"
};

export const approvedTc3975NamedKeyWarningRoot: LogoutRatchet = {
  "label": "report named-key omissions during sign-in (TC-3975)",
  "ruling": "Naomi 2026-11-23 22:50:03Z: root-only allowance of up to +167 B ESM and +152 B CJS gzip for js-sdk #1144. Naomi 2026-11-23 23:26:47Z re-grant: exactly +149 B ESM and +193 B CJS over the TC-3810 ceilings, minifier drift after the master merge, source unchanged.",
  "base": "c70e31715dbc62741625dfe2dfc6f30cece6deed",
  "sourceCommits": [
    "e11cfa271a872df5e9fed3f978e0d3f3ecb82b67"
  ],
  "canonicalCI": {
    "run": "45285882988",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45285882988/job/138081954243",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45285882988/job/138081954136"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 149,
      "index.cjs": 193
    },
    "ceiling": {
      "index.mjs": 1540164,
      "index.cjs": 1471056
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 45285882988, head 7a6d21ed8 after the master merge) measured 1540164/1471056 gzip bytes, 149/193 over the TC-3810 ceilings of 1540015/1470863. Run 45177867274 at e11cfa27 before the merge measured 167/152 over the then-newest TC-3802 ceilings; the difference is minifier drift, source unchanged. The bytes are the Web SDK root's sign-in warning for secret key resources omitted when the node lacks encryption-named-keys-v1. Details: TC-3975"
};

export const approvedTc4082HostedOwnerRoot: LogoutRatchet = {
  "label": "sign in a hosted owner with no registry record (TC-4082)",
  "ruling": "Naomi 2026-11-24 00:37:34Z: re-grant tc4082HostedOwnerRoot to exactly 1542306/1472943 (+2291/+2080 over tc3810ReaderRoot). Earlier grant, 2026-11-23 22:50:03Z: up to +2139/+1916 for the sign-in proof alone. Re-based onto tc3975NamedKeyWarningRoot after #1144 merged (Naomi 01:17Z: may move only by master's movement): the same +2291/+2080 now sits over tc3975NamedKeyWarningRoot's 1540164/1471056, so the ceilings are 1542455/1473136; CI decides. Naomi R2 2026-11-24 01:45:37Z: set tc4082HostedOwnerRoot to exactly 1542479/1473127 (+2315/+2071 over tc3975NamedKeyWarningRoot), ledger + policy only.",
  "base": "878291c9f6e36812ba5785deb398a4117700c628",
  "sourceCommits": [
    "98f7a2e4932a40c5d56273177f50d5e0443a436a",
    "952c889d8eedf252352bea7bf706a06a54c39c87",
    "79534a0bc6e83e1e9489a5658b814086e3a09185",
    "dc3282e0e9496e4089656c83d72d4064928fca91",
    "bd7ce999c1d81017baa3cc20bd9c00e93ace96ad",
    "d3ff712f8b2ca63b2fac3da31c9c40a833c8648a",
    "63dfefb58a1384dc9b66faaf1e772e5edcecf75f"
  ],
  "canonicalCI": {
    "run": "45305691554",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45305691554/job/138148858055",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45305691554/job/138148858149"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 2315,
      "index.cjs": 2071
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1473127
    }
  },
  "reason": "5 reviewed TC-4082 commits + no-read fix 63dfefb58; Naomi 00:38Z. Both canonical jobs (SQLite and Postgres, run 45296681183 at debfa194e) measured 1542306/1472943 gzip bytes, 2291/2080 over tc3810ReaderRoot's 1540015/1470863. The Web SDK root carries the hosted-owner proof: the proof state in NodeUserAuthorization (begin, confirm, fail, restore candidate and adoption, proven-space routing, per-proof landed state), the TinyCloudNode restore, retire-on-failed-proof and sign-in handling around it, and one allowHostedOwnerProof line in TinyCloudWeb. The assess and read helpers load from the lazy space-hosting chunk, not the root. Details: TC-4082 Re-based onto tc3975NamedKeyWarningRoot after #1144 merged (Naomi 01:17Z: may move only by master's movement): the same +2291/+2080 now sits over tc3975NamedKeyWarningRoot's 1540164/1471056, so the ceilings are 1542455/1473136; CI decides. Run 45305691554 at 6ad3a0f2f (master 878291c9f merged) measured 1542479/1473127 on both SQLite and Postgres (the SQLite job 138148858055, the Postgres job 138148858149), +2315/+2071 over tc3975NamedKeyWarningRoot's 1540164/1471056: gzip non-additivity after the #1144 merge, source unchanged; Naomi 01:46Z"
};

export const approvedTc3891OwnerRegistryRecordRoot: LogoutRatchet = {
  "label": "TinyCloud One sign-in creates the owner's registry record (TC-3891)",
  "ruling": "Naomi 2026-11-24 10:27Z TC-858: tc3891OwnerRegistryRecordRoot: web-sdk root cjs ceiling 1473127 → 1487555 (+14428, measured on CI cc3792132) for ensureOwnerRegistryRecord; mjs ceiling unchanged at 1542479 (measured 1501514, same 243 exports).",
  "base": "cd5b9826dabff48cca74deafd067242e6b32c3eb",
  "sourceCommits": [
    "faf1a6689588403d6a14d0c9671b52dfd79f81c7",
    "f3697c164871ec6d183ef13d78a3e0a68db16961",
    "cc3792132fd5cabca449c675ecd50b3e8731404a"
  ],
  "canonicalCI": {
    "run": "45367645133",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45367645133/job/138353435697",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45367645133/job/138353436205"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 14428
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1487555
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 45367645133 at cc3792132, merged with master cd5b9826d) measured 1501514/1487555 gzip bytes against tc4082HostedOwnerRoot's 1542479/1473127. The Web SDK root carries TinyCloudWeb.ensureOwnerRegistryRecord and the registry-publish module it imports: the create-only owner-signed v2 location record publish (publishLocationRecordV2 from @tinycloud/sdk-core/registry-publication), the TinyCloud One and Home origin gate, and the OpenKey or wallet signer. The import() is merged into the root because the web build pins LimitChunkCountPlugin({ maxChunks: 1 }); with it webpack stops concatenating sdk-core into index.mjs, which is why index.mjs fell by 40965 bytes with the same 243 exports. Not taken: a lazy entry, because @tinycloud/sdk-core/registry-publication imports the sdk-core root, so the chunk carried all of sdk-core (about 297 KB gzip) plus the links and issued-delegation async chunks, and its computed chunk import broke the openkey-example build. Details: TC-3891"
};

export const approvedTc4222PermissionLineRoot: LogoutRatchet = {
  "label": "permission dialog states exactly what a request grants (TC-4222)",
  "ruling": "test-ruling: TC-4222 (13:06Z) - size ledger row tc4222PermissionLineRoot: web-sdk root cjs ceiling 1487555→1487567 (+12, CI a31ed78c, both jobs), mjs unchanged; scripts/*size-policy*.test.ts add the row beside every tc3891OwnerRegistryRecordRoot delete/undefined, and the replica-size-policy.test.ts filter gains it; no assertion value changes.",
  "base": "ba48c9aa24b3a81665bbb29bbd139f4258984ca9",
  "sourceCommits": [
    "e2eb5662991f91caba3cbcbb73aed0bd6da401a7",
    "625ca01a3bf5b4fd99b875686cb91073523a122f",
    "9f57c0662087e8eb8157117aa1e31d488cea2883",
    "b370dccc3aa88f0188c3c5536b705ba8c50827cf",
    "a31ed78c89381164877789cbd3e86787786a7ac9"
  ],
  "canonicalCI": {
    "run": "45397431219",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45397431219/job/138456809591",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45397431219/job/138456809184"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 12
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1487567
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 45397431219 at a31ed78c, base ba48c9aa) measured 1501525/1487567 gzip bytes against tc3891OwnerRegistryRecordRoot's 1542479/1487555. The Web SDK root passes the request's expiry and the app's optional caption to the permission prompt (requestPermissionsCore showModal); the derived line and its escaping render in the prompt. Not taken: hiding the expiry line unless a caption is passed (Naomi 13:06Z). Details: TC-4222"
};

export const approvedTc4322ReservedKeyRoot: LogoutRatchet = {
  "label": "sign-in accepts the reserved bot-history key on the owner's own network (TC-4322)",
  "ruling": "size-ruling: TC-4322 (Naomi 14:23Z) - size ledger row tc4322ReservedKeyRoot: web-sdk root cjs ceiling 1487567→1487573 (+6, CI f7e8d6eb, both jobs), mjs unchanged; scripts/*size-policy*.test.ts add the row beside every tc4222PermissionLineRoot delete/undefined, and the replica-size-policy.test.ts filter gains it; no assertion value changes.",
  "base": "88c660988bd9f2c7fe309b1eb5c9d6f7fd087d82",
  "sourceCommits": [
    "ef1db0967289004453b23456235754f737501d06",
    "2c800c9a9ab2d403b94da36021283877ac860c01",
    "f7e8d6eb74191886ae5a79eec92073c404bdf5d5"
  ],
  "canonicalCI": {
    "run": "45636642055",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45636642055/job/139283766612",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45636642055/job/139283767464"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 6
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1487573
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 45636642055 at f7e8d6eb, base 88c660988) measured 1501533/1487573 gzip bytes against tc4222PermissionLineRoot's 1542479/1487567, and master 88c660988 measured 1501525/1487567 (+8/+6). The Web SDK root carries node-sdk's sign-in host resolution, which accepts the reserved bot-history key on the owner's own network (NodeUserAuthorization). Details: TC-4322"
};

export const approvedTc4329ActivationCauseRoot: LogoutRatchet = {
  "label": "a revoked peer's activation refusal skips that peer (TC-4329)",
  "ruling": "test-ruling: TC-4329 (Naomi 16:59Z). New ledger row tc4329ActivationCauseRoot in replica-size-ledger.json after tc4322ReservedKeyRoot (:3930), web-sdk root cjs ceiling 1487573 → 1487585 (+12), mjs unchanged 1542479, base f4c3a74d, CI run 45657409735. Mirror it at replica-size-policy.ts :515, :1184, :1323, :4334, :4494 and :5121-5123. Add tc4329ActivationCauseRoot beside every tc4322ReservedKeyRoot delete/undefined in scripts/*size-policy*.test.ts (the 46 sites listed, including the :80 filter). No assertion value changes. Anything else stops and comes to me.",
  "base": "f4c3a74dbd161396a981cc9ef1e0f509e23af604",
  "sourceCommits": [
    "430c71d3015229453cb91cbabb9f96ec6bed1f19",
    "8996f1bf2c08b70e4a436ffd323f23c5667646ba",
    "9c1ff6564560dd34726a46145ef29ae20fd467eb"
  ],
  "canonicalCI": {
    "run": "45657409735",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45657409735/job/139357697474",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/45657409735/job/139357696942"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 12
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1487585
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 45657409735 at 9c1ff656, base f4c3a74d) measured 1501551/1487585 gzip bytes against tc4322ReservedKeyRoot's 1542479/1487573. The node-sdk activation refusal carries the host response as cause, compiled into the Web SDK root. Details: TC-4329"
};

export const approvedTc4344OpenKeyAccountSetupRoot: LogoutRatchet = {
  "label": "OpenKey account setup on a missing registry record (TC-4344)",
  "ruling": "test-ruling: TC-4344 (Naomi 18:27Z). New ledger row tc4344OpenKeyAccountSetupRoot in replica-size-ledger.json after tc4329ActivationCauseRoot, web-sdk root cjs ceiling 1487585 → 1489180 (+1595, the measured sqlite number; +1700 at most), mjs unchanged 1542479, base 09760efe6, canonicalCI both Replica jobs at 6335d4cc (run 46047647106). Mirror it in replica-size-policy.ts beside each tc4329ActivationCauseRoot site. Add tc4344OpenKeyAccountSetupRoot beside every tc4329ActivationCauseRoot delete/undefined/filter site in scripts/*size-policy*.test.ts. No assertion value changes; no other test edits.",
  "base": "09760efe6861c08849cb4511408698ed31d385d7",
  "sourceCommits": [
    "472a4018afac3da32c235ca9f8d02923f625fef0",
    "6335d4cce36ad1b3c56e0e86d702fffcd634ce83"
  ],
  "canonicalCI": {
    "run": "46047647106",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/46047647106/job/140670812678",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/46047647106/job/140670812946"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 1595
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1489180
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 46047647106 at 6335d4cc, base 09760efe6) measured 1502085/1489180 gzip bytes against tc4329ActivationCauseRoot's 1542479/1487585, and master 09760efe6 measured 1501551/1487585. The Web SDK root carries the OpenKey account setup flow (setupAccount, one retry, the iframe fallback) and node-sdk's hosted-owner proof refusal brand. Details: TC-4344"
};

export const approvedTc4344HostedOwnerSetupOfferRoot: LogoutRatchet = {
  "label": "account setup offer after a hosted-owner sign-in (TC-4344)",
  "ruling": "test-ruling: TC-4344 (release captain 21:55Z). New ledger row tc4344HostedOwnerSetupOfferRoot in replica-size-ledger.json after tc4344OpenKeyAccountSetupRoot, same shape, the exact canonical Replica numbers: web-sdk root cjs ceiling 1489180 → 1489567 (+387), mjs unchanged 1542479, base c493f6f55, canonicalCI both Replica jobs at 42ebf735 (run 46073817482). Mirror it in replica-size-policy.ts beside each tc4344OpenKeyAccountSetupRoot site. Add tc4344HostedOwnerSetupOfferRoot beside every tc4344OpenKeyAccountSetupRoot delete/undefined/filter site in scripts/*size-policy*.test.ts. No existing values change.",
  "base": "c493f6f55e5f7685720246c14450cb6767fd6aca",
  "sourceCommits": [
    "2e311e46548489f40d3bd012a90e730167b3fa7b",
    "42ebf735fee3288b212ceda0f72379144a5f9cad"
  ],
  "canonicalCI": {
    "run": "46073817482",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/46073817482/job/140758513399",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/46073817482/job/140758513804"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 387
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1489567
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 46073817482 at 42ebf735, base c493f6f55) measured 1502475/1489567 gzip bytes against tc4344OpenKeyAccountSetupRoot's 1542479/1489180, and master c493f6f55 measured 1502085/1489180. The Web SDK root carries the hosted-owner account setup offer (the action toast, on(\"account.setup.pending\"), finishSetup's guards) and node-sdk's accountSetupPending. Details: TC-4344"
};

export const approvedTc3891OwnerRegistryRepairRoot: LogoutRatchet = {
  "label": "complete and repair the owner's registry record (TC-3891)",
  "ruling": "Incident 2026-11-30: owner record with only the applications space made every other space unreachable; repair shipped without size review at the owner's request (Roman)",
  "base": "6ae36b0e02fd506fa1ad0633fe98f466cf6dc7fb",
  "sourceCommits": [
    "d08f93042bcff612069fee6bd05f3253406e20d9",
    "7ccd6ccf4329243f2498b8142d4500b5d6db3c5f"
  ],
  "canonicalCI": {
    "run": "46497354957",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/46497354957/job/142125699241",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/46497354957/job/142125699273"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 618
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1490185
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 46497354957 at 7ccd6ccf4, base 6ae36b0e0) measured 1503132/1490185 gzip bytes against tc4344HostedOwnerSetupOfferRoot's 1542479/1489567; #1233 alone (run 46480932742) measured 1502386/1489636. The owner registry record that ensureOwnerRegistryRecord publishes now names all six account spaces (default, applications, account, secrets, public, agents) and the encryption node, and an owner whose record misses spaces can repair it (TinyCloudWeb.inspectOwnerRegistryRecord / repairOwnerRegistryRecord). As for tc3891OwnerRegistryRecordRoot, the registry-publish module is merged into the root because the web build pins LimitChunkCountPlugin({ maxChunks: 1 }); a lazy entry was not taken because @tinycloud/sdk-core/registry-publication imports the sdk-core root. Details: TC-3891"
};

export const approvedTc4343OpenKeySkipModalRoot: LogoutRatchet = {
  "label": "skip the SDK permission dialog whenever OpenKey is used (TC-4343)",
  "ruling": "Naomi 2026-12-01: admit only the exact index.cjs gzip bytes reproduced by SQLite and PostgreSQL (+265 B, zero headroom). index.mjs, optional, and worker ceilings are unchanged.",
  "base": "1cdeed8864e1d3043481fc47be0d88a2f0035492",
  "sourceCommits": [
    "813d305d12f33062f6154dd86632ba2cbd264124"
  ],
  "canonicalCI": {
    "run": "46658539353",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/46658539353/job/142681485651",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/46658539353/job/142681485761"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 265
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1490450
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 46658539353 at 813d305d, base 1cdeed88) measured 1503415/1490450 gzip bytes against tc3891OwnerRegistryRepairRoot's 1542479/1490185. TinyCloudWeb now skips the SDK permission dialog across all OpenKey session and provider paths (OpenKey config, OpenKey EIP-1193 providers, OpenKey callback strategies, runtime permission signers on OpenKey sessions, and restored OpenKey sessions persisted via BrowserSessionStorage). Details: TC-4343"
};

export const approvedTc3617AcceptedInvocationRoot: LogoutRatchet = {
  "label": "report signed data invocations the node accepted, for the hosted MCP's idle retirement: hook + its try/catch (TC-3617)",
  "ruling": "Naomi 2026-12-03: admit only the exact +78 gzip bytes on web-sdk index.cjs (1490450 → 1490528) from #1155's 10-line onAcceptedInvocation hook in node-sdk TinyCloudNode.ts, which web-sdk bundles; evidence: run 47090168999. No other growth admitted. Naomi 2026-12-03 11:09Z: if the observer's try/catch changes the size, write the exact new number, labelled 'hook + its try/catch': 1490539 (+89), run 47093541052.",
  "base": "615886e44624ee268d412b900e8e856c3859711f",
  "sourceCommits": [
    "7df8382c1dfc81dc8fc8bb347275b7c2f8ccff86"
  ],
  "canonicalCI": {
    "run": "47093541052",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/47093541052/job/144208427251",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/47093541052/job/144208427646"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 89
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1490539
    }
  },
  "reason": "Both canonical jobs (SQLite and Postgres, run 47093541052 at 7df8382c1, base 615886e44) measured 1503497/1490539 gzip bytes against tc4343OpenKeySkipModalRoot's 1542479/1490450. TinyCloudNode (bundled by web-sdk) gains onAcceptedInvocation and reportAcceptedInvocation with a try/catch around the observer, which tell the hosted MCP when the node accepted a signed /invoke so an account in use is not retired as idle. Details: TC-3617"
};

export const approvedTc3628ClearOwnerRegistryRecordRoot: LogoutRatchet = {
  "label": "clear the owner's v2 registry record: clearLocationRecordV2 and clearOwnerRegistryRecord (TC-3628)",
  "ruling": "size-ruling: Naomi 12-06 00:58Z: admit only the exact index.cjs ceiling 1491337 (+798 over tc3617AcceptedInvocationRoot's 1490539, no headroom); the index.mjs ceiling stays 1542479 (observed 1504963 against 1503497 at the prior row; no new cap). No worker, optional or gated change. Evidence: run 47588235976 (PostgreSQL job 145888239678, SQLite job 145888239798); no application code was cut.",
  "base": "64bc3ac8506ae6fbba3afd12ac9b3e6ef5e9c244",
  "sourceCommits": [
    "092987544f78899dd6c3ef5c7a09a4d7a5bba71e"
  ],
  "canonicalCI": {
    "run": "47588235976",
    "jobs": [
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/47588235976/job/145888239678",
      "https://github.com/TinyCloudLabs/js-sdk/actions/runs/47588235976/job/145888239798"
    ]
  },
  "root": {
    "delta": {
      "index.mjs": 0,
      "index.cjs": 798
    },
    "ceiling": {
      "index.mjs": 1542479,
      "index.cjs": 1491337
    }
  },
  "reason": "Both canonical jobs (SQLite and PostgreSQL, run 47588235976 at 092987544f78, base 64bc3ac8506a) measured index.mjs 1504963 and index.cjs 1491337 gzip bytes. sdk-core adds clearLocationRecordV2 beside the owner registry publisher, and web-sdk adds clearOwnerRegistryRecord, which the root bundles; index.cjs is 798 above tc3617AcceptedInvocationRoot's 1490539. Details: TC-3628"
};

export const approvedLedgerRows: Record<string, unknown> = {
  phase2Ratchet: approvedPhase2,
  fixRequiredRatchet: approvedFixRequiredRatchet,
  canonicalToolchainCorrection: approvedCiToolchainCorrection,
  masterMergeResolution: approvedMasterMergeResolution,
  hardeningRatchet: approvedHardeningRatchet,
  logoutRatchet: approvedLogoutRatchet,
  tc1413Ratchet: approvedTc1413Ratchet,
  tc1436Ratchet: approvedTc1436Ratchet,
  tc1432Ratchet: approvedTc1432Ratchet,
  tc1424Ratchet: approvedTc1424Ratchet,
  tc1448Ratchet: approvedTc1448Ratchet,
  tc1443Ratchet: approvedTc1443Ratchet,
  tc1466Ratchet: approvedTc1466Ratchet,
  tc1443bRatchet: approvedTc1443bRatchet,
  tc1428Ratchet: approvedTc1428Ratchet,
  tc1476Ratchet: approvedTc1476Ratchet,
  tc1475Ratchet: approvedTc1475Ratchet,
  tc606WorkerRatchet: approvedTc606WorkerRatchet,
  masterDriftRatchet: approvedMasterDriftRatchet,
  tc1789Ratchet: approvedTc1789Ratchet,
  tc1757Ratchet: approvedTc1757Ratchet,
  tc1777Ratchet: approvedTc1777Ratchet,
  tc1777ExpiryRatchet: approvedTc1777ExpiryRatchet,
  tc848PanelRatchet: approvedTc848PanelRatchet,
  tc1781DecryptExpiryRatchet: approvedTc1781DecryptExpiryRatchet,
  tc1801NonTransferableShareRatchet: approvedTc1801NonTransferableShareRatchet,
  tc1807CredentialDiscoveryRatchet: approvedTc1807CredentialDiscoveryRatchet,
  tc1827WorkerRatchet: approvedTc1827WorkerRatchet,
  tc1827ReplicaWorkerRatchet: approvedTc1827ReplicaWorkerRatchet,
  tc1823SizeCodeRatchet: approvedTc1823SizeCodeRatchet,
  tc712CredentialCoreRatchet: approvedTc712CredentialCoreRatchet,
  tc1781DecryptStandardExpiryRatchet: approvedTc1781DecryptStandardExpiryRatchet,
  tc1855ManifestLimitGuardRatchet: approvedTc1855ManifestLimitGuardRatchet,
  tc1488SiweDomainUriRatchet: approvedTc1488SiweDomainUriRatchet,
  tc1737ShortLinkLazyChunkRatchet: approvedTc1737ShortLinkLazyChunkRatchet,
  tc1910SigningConsistencyRatchet: approvedTc1910SigningConsistencyRatchet,
  tc848SettingsPanelRatchet: approvedTc848SettingsPanelRatchet,
  tc2034NamedKeysCliRatchet: approvedTc2034NamedKeysCliRatchet,
  tc2043SyncScopeRatchet: approvedTc2043SyncScopeRatchet,
  tc1888PurgeLocalCopyRatchet: approvedTc1888PurgeLocalCopyRatchet,
  tc1977ManifestKeysRatchet: approvedTc1977ManifestKeysRatchet,
  tc2038PanelPrefetchRatchet: approvedTc2038PanelPrefetchRatchet,
  tc2005RevokeWindowRatchet: approvedTc2005RevokeWindowRatchet,
  tc2096RepairBackoffRatchet: approvedTc2096RepairBackoffRatchet,
  tc2072LocationGuardRatchet: approvedTc2072LocationGuardRatchet,
  tc2096LazyContentRatchet: approvedTc2096LazyContentRatchet,
  tc2113PanelGrantRatchet: approvedTc2113PanelGrantRatchet,
  tc2127WindowLocationRatchet: approvedTc2127WindowLocationRatchet,
  tc1977OpenKeySigninRatchet: approvedTc1977OpenKeySigninRatchet,
  tc2130PanelIphoneRatchet: approvedTc2130PanelIphoneRatchet,
  tc1977HostBindingRatchet: approvedTc1977HostBindingRatchet,
  tc2132IssuedDelegationsRatchet: approvedTc2132IssuedDelegationsRatchet,
  tc2140ExactKeyDelegationRatchet: approvedTc2140ExactKeyDelegationRatchet,
  tc2202AgentShareReceiveRatchet: approvedTc2202AgentShareReceiveRatchet,
  tc2205HomeFeedRatchet: approvedTc2205HomeFeedRatchet,
  tc2230SiweRecipientsRatchet: approvedTc2230SiweRecipientsRatchet,
  tc2192ExactKeyRuntimeConsentRatchet: approvedTc2192ExactKeyRuntimeConsentRatchet,
  tc2242WrappedKeyDigestRatchet: approvedTc2242WrappedKeyDigestRatchet,
  tc2113AllowAbilityRatchet: approvedTc2113AllowAbilityRatchet,
  tc2254HeldWireRatchet: approvedTc2254HeldWireRatchet,
  tc2281OpenKeyUnconnectedGuard: approvedTc2281OpenKeyUnconnectedGuard,
  tc2242PathBoundShares: approvedTc2242PathBoundShares,
  tc2276SignedExpiry: approvedTc2276SignedExpiry,
  tc2276TechnicalLimits: approvedTc2276TechnicalLimits,
  tc2418AbortListenerCleanup: approvedTc2418AbortListenerCleanup,
  tc2379SignOutFence: approvedTc2379SignOutFence,
  tc2380SpaceHosting: approvedTc2380SpaceHosting,
  tc2380Q2OneClick: approvedTc2380Q2OneClick,
  tc2481RegistryFreshness: approvedTc2481RegistryFreshness,
  tc2481WebRouting: approvedTc2481WebRouting,
  tc2481ColdDeviceRefusal: approvedTc2481ColdDeviceRefusal,
  tc2481OfflineReplicaTransport: approvedTc2481OfflineReplicaTransport,
  tc2582PublicSessionKey: approvedTc2582PublicSessionKey,
  tc2281OpenKeyConnectedKeyId: approvedTc2281OpenKeyConnectedKeyId,
  tc2594ResourceTransport: approvedTc2594ResourceTransport,
  tc2657RegistryPublication: approvedTc2657RegistryPublication,
  tc2518KeyWrap: approvedTc2518KeyWrap,
  tc2687PublishedSignIn: approvedTc2687PublishedSignIn,
  tc2691HostExpiryWorker: approvedTc2691HostExpiryWorker,
  tc2691HostExpiryReplicaWorker: approvedTc2691HostExpiryReplicaWorker,
  tc2691HostExpiry: approvedTc2691HostExpiry,
  tc2773LazyRestoreReplicaWorker: approvedTc2773LazyRestoreReplicaWorker,
  tc2773LazyRestoreRoot: approvedTc2773LazyRestoreRoot,
  tc2234InvitationPolicyRoot: approvedTc2234InvitationPolicyRoot,
  tc2872RenewalRoot: approvedTc2872RenewalRoot,
  tc2872RenewalKvWorker: approvedTc2872RenewalKvWorker,
  tc2872RenewalReplicaWorker: approvedTc2872RenewalReplicaWorker,
  tc2904OwnerDirectProofRoot: approvedTc2904OwnerDirectProofRoot,
  tc2924NodeAliasesRoot: approvedTc2924NodeAliasesRoot,
  tc2934RequestedAccountRoot: approvedTc2934RequestedAccountRoot,
  tc2936RestoreCommitRoot: approvedTc2936RestoreCommitRoot,
  tc2931BootstrapScope: approvedTc2931BootstrapScope,
  tc2923EncryptionTeeOriginRoot: approvedTc2923EncryptionTeeOriginRoot,
  tc2949PanelChunkRecoveryRoot: approvedTc2949PanelChunkRecoveryRoot,
  tc2970RegistryVerdictCacheRoot: approvedTc2970RegistryVerdictCacheRoot,
  tc2913OpenKeyContinuationRoot: approvedTc2913OpenKeyContinuationRoot,
  tc2987RegistryAbsentReadsRoot: approvedTc2987RegistryAbsentReadsRoot,
  tc2937SharePlacementRoot: approvedTc2937SharePlacementRoot,
  tc3030FirstPartyOriginsRoot: approvedTc3030FirstPartyOriginsRoot,
  tc3076ChildExpiryRoot: approvedTc3076ChildExpiryRoot,
  tc3168V1DefaultNodeRoot: approvedTc3168V1DefaultNodeRoot,
  tc3172DelegateNotBeforeRoot: approvedTc3172DelegateNotBeforeRoot,
  tc3194NativeShareLinksRoot: approvedTc3194NativeShareLinksRoot,
  tc3243SdkOwnsBusyRetryRoot: approvedTc3243SdkOwnsBusyRetryRoot,
  tc3285SecretTypesRoot: approvedTc3285SecretTypesRoot,
  tc3286ShareNoDelegationActionsRoot: approvedTc3286ShareNoDelegationActionsRoot,
  tc2944VaultPathClassifierRoot: approvedTc2944VaultPathClassifierRoot,
  tc3448OnBehalfPromptRoot: approvedTc3448OnBehalfPromptRoot,
  tc2490OneApprovalRoot: approvedTc2490OneApprovalRoot,
  tc3661ShareLinkHostRoot: approvedTc3661ShareLinkHostRoot,
  tc3522LeaseAskRoot: approvedTc3522LeaseAskRoot,
  tc3443GenericManifestRoot: approvedTc3443GenericManifestRoot,
  tc3688AccountIndexGuardRoot: approvedTc3688AccountIndexGuardRoot,
  tc3443SessionRetireRoot: approvedTc3443SessionRetireRoot,
  tc3443PortFolderRoot: approvedTc3443PortFolderRoot,
  tc3704OpenKeyPromptRoot: approvedTc3704OpenKeyPromptRoot,
  tc3731ManifestOwnerRoot: approvedTc3731ManifestOwnerRoot,
  tc3443AppIdLineBreakRoot: approvedTc3443AppIdLineBreakRoot,
  tc3549KeptApprovalsRoot: approvedTc3549KeptApprovalsRoot,
  tc3617HostedMcpLeaseRoot: approvedTc3617HostedMcpLeaseRoot,
  tc3947ReplicaRevokeRoot: approvedTc3947ReplicaRevokeRoot,
  tc3801NamedKeysRoot: approvedTc3801NamedKeysRoot,
  tc3969SecretKeyCoverageRoot: approvedTc3969SecretKeyCoverageRoot,
  tc3823BotHistoryKeyRoot: approvedTc3823BotHistoryKeyRoot,
  tc3802SecretKeyCapRoot: approvedTc3802SecretKeyCapRoot,
  tc3862ExplorerOriginRoot: approvedTc3862ExplorerOriginRoot,
  tc3522InvocationRefusalRoot: approvedTc3522InvocationRefusalRoot,
  tc3810ReaderRoot: approvedTc3810ReaderRoot,
  tc3975NamedKeyWarningRoot: approvedTc3975NamedKeyWarningRoot,
  tc4082HostedOwnerRoot: approvedTc4082HostedOwnerRoot,
  tc3891OwnerRegistryRecordRoot: approvedTc3891OwnerRegistryRecordRoot,
  tc4222PermissionLineRoot: approvedTc4222PermissionLineRoot,
  tc4322ReservedKeyRoot: approvedTc4322ReservedKeyRoot,
  tc4329ActivationCauseRoot: approvedTc4329ActivationCauseRoot,
  tc4344OpenKeyAccountSetupRoot: approvedTc4344OpenKeyAccountSetupRoot,
  tc4344HostedOwnerSetupOfferRoot: approvedTc4344HostedOwnerSetupOfferRoot,
  tc3891OwnerRegistryRepairRoot: approvedTc3891OwnerRegistryRepairRoot,
  tc4343OpenKeySkipModalRoot: approvedTc4343OpenKeySkipModalRoot,
  tc3617AcceptedInvocationRoot: approvedTc3617AcceptedInvocationRoot,
  tc3628ClearOwnerRegistryRecordRoot: approvedTc3628ClearOwnerRegistryRecordRoot,
  tc3522InvocationRefusalKvWorker: approvedTc3522InvocationRefusalKvWorker,
  tc3522InvocationRefusalReplicaWorker: approvedTc3522InvocationRefusalReplicaWorker,
  tc4650BootstrapSpacesKvWorker: approvedTc4650BootstrapSpacesKvWorker,
};

/** Only a git merge-base ledger may retain the pre-correction toolchain. */
export function validateLedger(value: Ledger, historicalBase = false): void {
  if (!value || !value.allowance || !Array.isArray(value.entries) ||
      Object.keys(value).some((key) => !["allowance", "entries"].includes(key) && !Object.hasOwn(approvedLedgerRows, key))) {
    throw new Error("Invalid packages/web-sdk/scripts/replica-size-ledger.json shape");
  }
  if (Object.keys(value.allowance).some((key) => !formats.includes(key as typeof formats[number]))) {
    throw new Error("Invalid packages/web-sdk/scripts/replica-size-ledger.json allowance shape");
  }
  for (const format of formats) {
    if (!Number.isFinite(value.allowance[format])) {
      throw new Error(`Invalid packages/web-sdk/scripts/replica-size-ledger.json allowance for ${format}`);
    }
  }
  for (const entry of value.entries) {
    if (!entry || Object.keys(entry).some((key) =>
      key !== "pr" && key !== "ticket" && key !== "note" && !formats.includes(key as typeof formats[number])) ||
        typeof entry.pr !== "string" || typeof entry.ticket !== "string" || typeof entry.note !== "string" ||
        formats.some((format) => !Number.isFinite(entry[format]))) {
      throw new Error("Invalid packages/web-sdk/scripts/replica-size-ledger.json entries[] item");
    }
  }
  const row = value.phase2Ratchet;
  if (row !== undefined) {
    // Naomi, TC-2523, 2026-11-08: #873 registry_unavailable refusal plus offline mapping,
    // +99/+104 root (base e21 → 3e0d9322); raise only ordinary ESM allowance 388 → 391.
    const esmAllowance = value.tc2481OfflineReplicaTransport === undefined ? 388 : 391;
    if (value.allowance["index.mjs"] !== esmAllowance || value.allowance["index.cjs"] !== 861 ||
        !row || Object.keys(row).some((key) =>
          !["label", "base", "toolchain", "baseline", "delta", "ceiling", "rationale", "safeCuts"].includes(key)) ||
        row.label !== approvedPhase2.label || row.base !== approvedPhase2.base ||
        (row.toolchain !== approvedPhase2.toolchain && !(historicalBase && row.toolchain === historicalToolchain)) ||
        formats.some((format) => row.baseline?.[format] !== approvedPhase2.baseline[format] ||
          row.delta?.[format] !== approvedPhase2.delta[format] ||
          row.ceiling?.[format] !== approvedPhase2.ceiling[format] ||
          row.baseline[format] + row.delta[format] !== row.ceiling[format]) ||
        !Array.isArray(row.rationale) || row.rationale.length < 3 ||
        row.rationale.some((item) => !item || Object.keys(item).some((key) =>
          !["module", "controlledMarginalBeforeSafeCuts", "requiredAtLoad"].includes(key)) ||
          typeof item.module !== "string" || item.module.length === 0 ||
          typeof item.requiredAtLoad !== "string" || item.requiredAtLoad.length < 40 ||
          formats.some((format) => !Number.isSafeInteger(item.controlledMarginalBeforeSafeCuts?.[format]))) ||
        typeof row.safeCuts !== "string" || row.safeCuts.length < 40) {
      throw new Error("TC-858 Phase 2 root ratchet must match Naomi's exact master9891 approval and document nonadditive file marginals");
    }
  }
  if (value.fixRequiredRatchet !== undefined &&
      (!value.phase2Ratchet ||
       JSON.stringify(value.fixRequiredRatchet) !== JSON.stringify(approvedFixRequiredRatchet))) {
    throw new Error("Only Naomi's exact ddc032ca fix-required root and first-import ratchet is approved.");
  }
  if (value.canonicalToolchainCorrection !== undefined &&
      (!value.fixRequiredRatchet || value.phase2Ratchet?.toolchain !== approvedPhase2.toolchain ||
       JSON.stringify(value.canonicalToolchainCorrection) !== JSON.stringify(approvedCiToolchainCorrection))) {
    throw new Error("Only the exact Rust 1.99.0 / Bun 1.3.14 CI measurement correction is approved.");
  }
  if (value.masterMergeResolution !== undefined &&
      (!value.canonicalToolchainCorrection ||
       JSON.stringify(value.masterMergeResolution) !== JSON.stringify(approvedMasterMergeResolution))) {
    throw new Error("Only Naomi's exact reviewed #564/#548 merged store, manifest, and lock blobs are approved.");
  }
  if (value.hardeningRatchet !== undefined &&
      (!value.masterMergeResolution ||
       JSON.stringify(value.hardeningRatchet) !== JSON.stringify(approvedHardeningRatchet))) {
    throw new Error("Only Naomi's exact canonical #565 fix-before-stable hardening ratchet is approved.");
  }
  if (value.logoutRatchet !== undefined &&
      (!value.hardeningRatchet || JSON.stringify(value.logoutRatchet) !== JSON.stringify(approvedLogoutRatchet))) {
    throw new Error("Only Naomi's exact canonical #571 sign-out contract ratchet is approved.");
  }
  if (value.tc1413Ratchet !== undefined &&
      (!value.logoutRatchet || JSON.stringify(value.tc1413Ratchet) !== JSON.stringify(approvedTc1413Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1413 node-retry-errors ratchet is approved.");
  }
  if (value.tc1436Ratchet !== undefined &&
      (!value.tc1413Ratchet || JSON.stringify(value.tc1436Ratchet) !== JSON.stringify(approvedTc1436Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1436 terminal-marker ratchet is approved.");
  }
  if (value.tc1432Ratchet !== undefined &&
      (!value.tc1436Ratchet || JSON.stringify(value.tc1432Ratchet) !== JSON.stringify(approvedTc1432Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1432 vault etag/ifMatch/expectAad ratchet is approved.");
  }
  if (value.tc1424Ratchet !== undefined &&
      (!value.tc1432Ratchet || JSON.stringify(value.tc1424Ratchet) !== JSON.stringify(approvedTc1424Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1424 receiver-key ratchet is approved.");
  }
  if (value.tc1448Ratchet !== undefined &&
      (!value.tc1424Ratchet || JSON.stringify(value.tc1448Ratchet) !== JSON.stringify(approvedTc1448Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1448 terminal-grant recipient guard ratchet is approved.");
  }
  if (value.tc1443Ratchet !== undefined &&
      (!value.tc1448Ratchet || JSON.stringify(value.tc1443Ratchet) !== JSON.stringify(approvedTc1443Ratchet))) {
    throw new Error("Only the exact canonical TC-1443 registry-verdict ratchet is approved.");
  }
  if (value.tc1466Ratchet !== undefined &&
      (!value.tc1443Ratchet || JSON.stringify(value.tc1466Ratchet) !== JSON.stringify(approvedTc1466Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1466 receiver-key clock race ratchet is approved.");
  }
  if (value.tc1443bRatchet !== undefined &&
      (!value.tc1466Ratchet || JSON.stringify(value.tc1443bRatchet) !== JSON.stringify(approvedTc1443bRatchet))) {
    throw new Error("Only the exact canonical TC-1443 slice b registry-policy ratchet is approved.");
  }
  if (value.tc1428Ratchet !== undefined &&
      (!value.tc1443bRatchet || JSON.stringify(value.tc1428Ratchet) !== JSON.stringify(approvedTc1428Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1428 artifact-pin ratchet is approved.");
  }
  if (value.tc1476Ratchet !== undefined &&
      (!value.tc1428Ratchet || JSON.stringify(value.tc1476Ratchet) !== JSON.stringify(approvedTc1476Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1476 registry-skip ratchet is approved.");
  }
  if (value.tc1475Ratchet !== undefined &&
      (!value.tc1428Ratchet || JSON.stringify(value.tc1475Ratchet) !== JSON.stringify(approvedTc1475Ratchet))) {
    throw new Error("Only Naomi's exact canonical TC-1475 retry ratchet is approved.");
  }
  if (value.tc606WorkerRatchet !== undefined &&
      (!value.tc1475Ratchet || JSON.stringify(value.tc606WorkerRatchet) !== JSON.stringify(approvedTc606WorkerRatchet))) {
    throw new Error("Only Naomi's exact canonical #606 worker ratchet is approved.");
  }
  if (value.masterDriftRatchet !== undefined &&
      (!value.tc606WorkerRatchet || JSON.stringify(value.masterDriftRatchet) !== JSON.stringify(approvedMasterDriftRatchet))) {
    throw new Error("Only Naomi's exact canonical master-drift ratchet is approved.");
  }
  if (value.tc1789Ratchet !== undefined &&
      (!value.masterDriftRatchet || JSON.stringify(value.tc1789Ratchet) !== JSON.stringify(approvedTc1789Ratchet))) {
    throw new Error("Only Naomi's exact canonical sdk-services 3.3.1 pin ratchet is approved.");
  }
  if (value.tc1757Ratchet !== undefined &&
      (!value.tc1789Ratchet || JSON.stringify(value.tc1757Ratchet) !== JSON.stringify(approvedTc1757Ratchet))) {
    throw new Error("Only Naomi's exact canonical web-recipient entry ratchet is approved.");
  }
  if (value.tc1777Ratchet !== undefined &&
      (!value.tc1757Ratchet || JSON.stringify(value.tc1777Ratchet) !== JSON.stringify(approvedTc1777Ratchet))) {
    throw new Error("Only Naomi's exact canonical replication-wiring boundary ratchet is approved.");
  }
  if (value.tc1777ExpiryRatchet !== undefined &&
      (!value.tc1777Ratchet || JSON.stringify(value.tc1777ExpiryRatchet) !== JSON.stringify(approvedTc1777ExpiryRatchet))) {
    throw new Error("Only Naomi's exact canonical expiryMs / hasPermissions ratchet is approved.");
  }
  if (value.tc848PanelRatchet !== undefined &&
      (!value.tc1777ExpiryRatchet || JSON.stringify(value.tc848PanelRatchet) !== JSON.stringify(approvedTc848PanelRatchet))) {
    throw new Error("Only Naomi's exact canonical developer request log panel ratchet is approved.");
  }
  if (value.tc1781DecryptExpiryRatchet !== undefined &&
      (!value.tc848PanelRatchet || JSON.stringify(value.tc1781DecryptExpiryRatchet) !== JSON.stringify(approvedTc1781DecryptExpiryRatchet))) {
    throw new Error("Only Naomi's exact canonical one-hour decrypt default ratchet is approved.");
  }
  if (value.tc1801NonTransferableShareRatchet !== undefined &&
      (!value.tc1781DecryptExpiryRatchet || JSON.stringify(value.tc1801NonTransferableShareRatchet) !== JSON.stringify(approvedTc1801NonTransferableShareRatchet))) {
    throw new Error("Only Naomi's exact canonical non-transferable share option ratchet is approved.");
  }
  if (value.tc1807CredentialDiscoveryRatchet !== undefined &&
      (!value.tc1801NonTransferableShareRatchet || JSON.stringify(value.tc1807CredentialDiscoveryRatchet) !== JSON.stringify(approvedTc1807CredentialDiscoveryRatchet))) {
    throw new Error("Only Naomi's exact canonical credential discovery ratchet is approved.");
  }
  if (value.tc1827WorkerRatchet !== undefined &&
      (!value.tc1807CredentialDiscoveryRatchet || JSON.stringify(value.tc1827WorkerRatchet) !== JSON.stringify(approvedTc1827WorkerRatchet))) {
    throw new Error("Only Naomi's exact canonical replica worker narrow-imports ratchet is approved.");
  }
  if (value.tc1827ReplicaWorkerRatchet !== undefined &&
      (!value.tc1827WorkerRatchet || JSON.stringify(value.tc1827ReplicaWorkerRatchet) !== JSON.stringify(approvedTc1827ReplicaWorkerRatchet))) {
    throw new Error("Only the exact canonical replica worker ratchet is approved.");
  }
  if (value.tc1823SizeCodeRatchet !== undefined &&
      (!value.tc1827WorkerRatchet || JSON.stringify(value.tc1823SizeCodeRatchet) !== JSON.stringify(approvedTc1823SizeCodeRatchet))) {
    throw new Error("Only Naomi's exact canonical request-size error code ratchet is approved.");
  }
  if (value.tc712CredentialCoreRatchet !== undefined &&
      (!value.tc1823SizeCodeRatchet || JSON.stringify(value.tc712CredentialCoreRatchet) !== JSON.stringify(approvedTc712CredentialCoreRatchet))) {
    throw new Error("Only Naomi's exact canonical credential consumer core ratchet is approved.");
  }
  if (value.tc1781DecryptStandardExpiryRatchet !== undefined &&
      (!value.tc712CredentialCoreRatchet || JSON.stringify(value.tc1781DecryptStandardExpiryRatchet) !== JSON.stringify(approvedTc1781DecryptStandardExpiryRatchet))) {
    throw new Error("Only Naomi's exact canonical decrypt standard expiry ratchet is approved.");
  }
  if (value.tc1855ManifestLimitGuardRatchet !== undefined &&
      (!value.tc1781DecryptStandardExpiryRatchet || JSON.stringify(value.tc1855ManifestLimitGuardRatchet) !== JSON.stringify(approvedTc1855ManifestLimitGuardRatchet))) {
    throw new Error("Only Naomi's exact canonical manifest limit guard ratchet is approved.");
  }
  if (value.tc1488SiweDomainUriRatchet !== undefined &&
      (!value.tc1855ManifestLimitGuardRatchet || JSON.stringify(value.tc1488SiweDomainUriRatchet) !== JSON.stringify(approvedTc1488SiweDomainUriRatchet))) {
    throw new Error("Only Naomi's exact canonical SIWE domain and URI ratchet is approved.");
  }
  if (value.tc1737ShortLinkLazyChunkRatchet !== undefined &&
      (!value.tc1488SiweDomainUriRatchet || JSON.stringify(value.tc1737ShortLinkLazyChunkRatchet) !== JSON.stringify(approvedTc1737ShortLinkLazyChunkRatchet))) {
    throw new Error("Only Naomi's exact canonical short-link ratchet is approved.");
  }
  if (value.tc1910SigningConsistencyRatchet !== undefined &&
      (!value.tc1737ShortLinkLazyChunkRatchet || JSON.stringify(value.tc1910SigningConsistencyRatchet) !== JSON.stringify(approvedTc1910SigningConsistencyRatchet))) {
    throw new Error("Only Naomi's exact canonical signing-consistency ratchet is approved.");
  }
  if (value.tc848SettingsPanelRatchet !== undefined &&
      (!value.tc1910SigningConsistencyRatchet || JSON.stringify(value.tc848SettingsPanelRatchet) !== JSON.stringify(approvedTc848SettingsPanelRatchet))) {
    throw new Error("Only Naomi's exact canonical panel ratchet is approved.");
  }
  if (value.tc2034NamedKeysCliRatchet !== undefined &&
      (!value.tc848SettingsPanelRatchet || JSON.stringify(value.tc2034NamedKeysCliRatchet) !== JSON.stringify(approvedTc2034NamedKeysCliRatchet))) {
    throw new Error("Only Naomi's exact canonical named-keys ratchet is approved.");
  }
  if (value.tc2043SyncScopeRatchet !== undefined &&
      (!value.tc2034NamedKeysCliRatchet || JSON.stringify(value.tc2043SyncScopeRatchet) !== JSON.stringify(approvedTc2043SyncScopeRatchet))) {
    throw new Error("Only Naomi's exact canonical replication syncScope ratchet is approved.");
  }
  if (value.tc1888PurgeLocalCopyRatchet !== undefined &&
      (!value.tc2043SyncScopeRatchet || JSON.stringify(value.tc1888PurgeLocalCopyRatchet) !== JSON.stringify(approvedTc1888PurgeLocalCopyRatchet))) {
    throw new Error("Only Naomi's exact canonical sign-out local copy ratchet is approved.");
  }
  if (value.tc1977ManifestKeysRatchet !== undefined &&
      (!value.tc1888PurgeLocalCopyRatchet || JSON.stringify(value.tc1977ManifestKeysRatchet) !== JSON.stringify(approvedTc1977ManifestKeysRatchet))) {
    throw new Error("Only Naomi's exact canonical manifest-keys ratchet is approved.");
  }
  if (value.tc2038PanelPrefetchRatchet !== undefined &&
      (!value.tc1977ManifestKeysRatchet || JSON.stringify(value.tc2038PanelPrefetchRatchet) !== JSON.stringify(approvedTc2038PanelPrefetchRatchet))) {
    throw new Error("Only Naomi's exact canonical panel-prefetch ratchet is approved.");
  }
  if (value.tc2005RevokeWindowRatchet !== undefined &&
      (!value.tc2038PanelPrefetchRatchet || JSON.stringify(value.tc2005RevokeWindowRatchet) !== JSON.stringify(approvedTc2005RevokeWindowRatchet))) {
    throw new Error("Only Naomi's exact canonical owner revocation-window ratchet is approved.");
  }
  if (value.tc2096RepairBackoffRatchet !== undefined &&
      (!value.tc2005RevokeWindowRatchet || JSON.stringify(value.tc2096RepairBackoffRatchet) !== JSON.stringify(approvedTc2096RepairBackoffRatchet))) {
    throw new Error("Only Naomi's exact canonical repair-backoff ratchet is approved.");
  }
  if (value.tc2072LocationGuardRatchet !== undefined &&
      (!value.tc2096RepairBackoffRatchet || JSON.stringify(value.tc2072LocationGuardRatchet) !== JSON.stringify(approvedTc2072LocationGuardRatchet))) {
    throw new Error("Only Naomi's exact canonical location-guard ratchet is approved.");
  }
  if (value.tc2096LazyContentRatchet !== undefined &&
      (!value.tc2072LocationGuardRatchet || JSON.stringify(value.tc2096LazyContentRatchet) !== JSON.stringify(approvedTc2096LazyContentRatchet))) {
    throw new Error("Only the exact canonical lazy-content ratchet is approved.");
  }
  if (value.tc2113PanelGrantRatchet !== undefined &&
      (!value.tc2096LazyContentRatchet || JSON.stringify(value.tc2113PanelGrantRatchet) !== JSON.stringify(approvedTc2113PanelGrantRatchet))) {
    throw new Error("Only Naomi's exact canonical panel grant ratchet is approved.");
  }
  if (value.tc2127WindowLocationRatchet !== undefined &&
      (!value.tc2113PanelGrantRatchet || JSON.stringify(value.tc2127WindowLocationRatchet) !== JSON.stringify(approvedTc2127WindowLocationRatchet))) {
    throw new Error("Only Naomi's exact canonical window location ratchet is approved.");
  }
  if (value.tc1977OpenKeySigninRatchet !== undefined &&
      (!value.tc2127WindowLocationRatchet || JSON.stringify(value.tc1977OpenKeySigninRatchet) !== JSON.stringify(approvedTc1977OpenKeySigninRatchet))) {
    throw new Error("Only Naomi's exact canonical OpenKey sign-in ratchet is approved.");
  }
  if (value.tc2130PanelIphoneRatchet !== undefined &&
      (!value.tc1977OpenKeySigninRatchet || JSON.stringify(value.tc2130PanelIphoneRatchet) !== JSON.stringify(approvedTc2130PanelIphoneRatchet))) {
    throw new Error("Only Naomi's exact canonical panel safe-area ratchet is approved.");
  }
  if (value.tc1977HostBindingRatchet !== undefined &&
      (!value.tc2130PanelIphoneRatchet || JSON.stringify(value.tc1977HostBindingRatchet) !== JSON.stringify(approvedTc1977HostBindingRatchet))) {
    throw new Error("Only Naomi's exact canonical host-binding ratchet is approved.");
  }
  if (value.tc2132IssuedDelegationsRatchet !== undefined &&
      (!value.tc1977HostBindingRatchet || JSON.stringify(value.tc2132IssuedDelegationsRatchet) !== JSON.stringify(approvedTc2132IssuedDelegationsRatchet))) {
    throw new Error("Only Naomi's exact canonical issued-delegations ratchet is approved.");
  }
  if (value.tc2140ExactKeyDelegationRatchet !== undefined &&
      (!value.tc2132IssuedDelegationsRatchet || JSON.stringify(value.tc2140ExactKeyDelegationRatchet) !== JSON.stringify(approvedTc2140ExactKeyDelegationRatchet))) {
    throw new Error("Only Naomi's exact canonical exact-key delegation ratchet is approved.");
  }
  if (value.tc2202AgentShareReceiveRatchet !== undefined &&
      (!value.tc2140ExactKeyDelegationRatchet || JSON.stringify(value.tc2202AgentShareReceiveRatchet) !== JSON.stringify(approvedTc2202AgentShareReceiveRatchet))) {
    throw new Error("Only Naomi's exact canonical TC-2202 recipient-agent share receive ratchet is approved.");
  }
  if (value.tc2205HomeFeedRatchet !== undefined &&
      (!value.tc2202AgentShareReceiveRatchet || JSON.stringify(value.tc2205HomeFeedRatchet) !== JSON.stringify(approvedTc2205HomeFeedRatchet))) {
    throw new Error("Only the exact canonical TC-2205 Home feed root admission is approved.");
  }
  if (value.tc2230SiweRecipientsRatchet !== undefined &&
      (!value.tc2205HomeFeedRatchet || JSON.stringify(value.tc2230SiweRecipientsRatchet) !== JSON.stringify(approvedTc2230SiweRecipientsRatchet))) {
    throw new Error("Only Naomi's exact canonical TC-2230 signed-recipients SIWE resource ratchet is approved.");
  }
  if (value.tc2192ExactKeyRuntimeConsentRatchet !== undefined &&
      (!value.tc2230SiweRecipientsRatchet || JSON.stringify(value.tc2192ExactKeyRuntimeConsentRatchet) !== JSON.stringify(approvedTc2192ExactKeyRuntimeConsentRatchet))) {
    throw new Error("Only Naomi's exact canonical TC-2192 exact Share-key runtime consent ratchet is approved.");
  }
  if (value.tc2242WrappedKeyDigestRatchet !== undefined &&
      (!value.tc2192ExactKeyRuntimeConsentRatchet || JSON.stringify(value.tc2242WrappedKeyDigestRatchet) !== JSON.stringify(approvedTc2242WrappedKeyDigestRatchet))) {
    throw new Error("Only the exact canonical TC-2242 wrapped-key digest size row is approved.");
  }
  if (value.tc2113AllowAbilityRatchet !== undefined &&
      (!value.tc2242WrappedKeyDigestRatchet || JSON.stringify(value.tc2113AllowAbilityRatchet) !== JSON.stringify(approvedTc2113AllowAbilityRatchet))) {
    throw new Error("Only Naomi's exact canonical TC-2113 Allow ability ratchet is approved.");
  }
  if (value.tc2254HeldWireRatchet !== undefined &&
      (!value.tc2113AllowAbilityRatchet || JSON.stringify(value.tc2254HeldWireRatchet) !== JSON.stringify(approvedTc2254HeldWireRatchet))) {
    throw new Error("Only Naomi's exact canonical TC-2254 held wire path ratchet is approved.");
  }
  if (value.tc2281OpenKeyUnconnectedGuard !== undefined &&
      (!value.tc2254HeldWireRatchet || JSON.stringify(value.tc2281OpenKeyUnconnectedGuard) !== JSON.stringify(approvedTc2281OpenKeyUnconnectedGuard))) {
    throw new Error("Only Naomi's exact canonical TC-2281 OpenKey unconnected guard ratchet is approved.");
  }
  if (value.tc2242PathBoundShares !== undefined &&
      (!value.tc2281OpenKeyUnconnectedGuard || JSON.stringify(value.tc2242PathBoundShares) !== JSON.stringify(approvedTc2242PathBoundShares))) {
    throw new Error("Only Naomi's exact canonical TC-2242 path-bound shares ratchet is approved.");
  }
  if (value.tc2276SignedExpiry !== undefined &&
      (!value.tc2242PathBoundShares || JSON.stringify(value.tc2276SignedExpiry) !== JSON.stringify(approvedTc2276SignedExpiry))) {
    throw new Error("Only Naomi's exact canonical TC-2276 signed expiry ratchet is approved.");
  }
  if (value.tc2276TechnicalLimits !== undefined &&
      (!value.tc2276SignedExpiry || JSON.stringify(value.tc2276TechnicalLimits) !== JSON.stringify(approvedTc2276TechnicalLimits))) {
    throw new Error("Only Naomi's exact canonical TC-2272 technical expiry limits ratchet is approved.");
  }
  if (value.tc2418AbortListenerCleanup !== undefined &&
      (!value.tc2276TechnicalLimits || JSON.stringify(value.tc2418AbortListenerCleanup) !== JSON.stringify(approvedTc2418AbortListenerCleanup))) {
    throw new Error("Only Naomi's exact canonical TC-2418 abort-listener cleanup ratchet is approved.");
  }
  if (value.tc2379SignOutFence !== undefined &&
      (!value.tc2418AbortListenerCleanup || JSON.stringify(value.tc2379SignOutFence) !== JSON.stringify(approvedTc2379SignOutFence))) {
    throw new Error("Only the exact canonical TC-2379 sign-out fence ratchet is approved.");
  }
  if (value.tc2380SpaceHosting !== undefined &&
      (!value.tc2379SignOutFence || JSON.stringify(value.tc2380SpaceHosting) !== JSON.stringify(approvedTc2380SpaceHosting))) {
    throw new Error("Only the exact canonical TC-2380 space hosting ratchet is approved.");
  }
  if (value.tc2380Q2OneClick !== undefined &&
      (!value.tc2380SpaceHosting || JSON.stringify(value.tc2380Q2OneClick) !== JSON.stringify(approvedTc2380Q2OneClick))) {
    throw new Error("Only the exact canonical TC-2380 Q2 one-click ratchet is approved.");
  }
  if (value.tc2481RegistryFreshness !== undefined &&
      (!value.tc2380Q2OneClick || JSON.stringify(value.tc2481RegistryFreshness) !== JSON.stringify(approvedTc2481RegistryFreshness))) {
    throw new Error("Only Naomi's exact canonical TC-2481 worker-only ratchet is approved.");
  }
  if (value.tc2481WebRouting !== undefined) {
    const entries = value.entries.filter((entry) => entry.pr === "#872");
    if (!value.tc2481RegistryFreshness ||
        JSON.stringify(value.tc2481WebRouting) !== JSON.stringify(approvedTc2481WebRouting) ||
        entries.length !== 1 || !isTc2481ZeroRootEntry(entries[0])) {
      throw new Error("Only Naomi's exact final TC-2481 root and first-import ratchet with its zero owned-charge entry is approved.");
    }
  }
  if (value.tc2481ColdDeviceRefusal !== undefined &&
      (!value.tc2481WebRouting || JSON.stringify(value.tc2481ColdDeviceRefusal) !== JSON.stringify(approvedTc2481ColdDeviceRefusal))) {
    throw new Error("Only Naomi's exact TC-2481 cold-device root-only ratchet is approved.");
  }
  if (value.tc2481OfflineReplicaTransport !== undefined) {
    const entries = value.entries.filter((entry) => entry.pr === "#873");
    if (!value.tc2481ColdDeviceRefusal ||
        JSON.stringify(value.tc2481OfflineReplicaTransport) !== JSON.stringify(approvedTc2481OfflineReplicaTransport) ||
        entries.length !== 1 || entries[0].ticket !== "TC-2481" ||
        entries[0]["index.mjs"] !== 99 || entries[0]["index.cjs"] !== 104) {
      throw new Error("Only Naomi's exact final TC-2481 admission with its true root accounting is approved.");
    }
  }
  if (value.tc2582PublicSessionKey !== undefined &&
      (!value.tc2481OfflineReplicaTransport || JSON.stringify(value.tc2582PublicSessionKey) !== JSON.stringify(approvedTc2582PublicSessionKey))) {
    throw new Error("Only Naomi's exact TC-2582 root-only ratchet is approved.");
  }
  if (value.tc2281OpenKeyConnectedKeyId !== undefined &&
      (!value.tc2582PublicSessionKey || JSON.stringify(value.tc2281OpenKeyConnectedKeyId) !== JSON.stringify(approvedTc2281OpenKeyConnectedKeyId))) {
    throw new Error("Only Naomi's exact TC-2281 root-only ratchet is approved.");
  }
  if (value.tc2594ResourceTransport !== undefined &&
      (!value.tc2281OpenKeyConnectedKeyId || JSON.stringify(value.tc2594ResourceTransport) !== JSON.stringify(approvedTc2594ResourceTransport))) {
    throw new Error("Only Naomi's exact TC-2594 root-only ratchet is approved.");
  }
  if (value.tc2657RegistryPublication !== undefined &&
      (!value.tc2594ResourceTransport || JSON.stringify(value.tc2657RegistryPublication) !== JSON.stringify(approvedTc2657RegistryPublication))) {
    throw new Error("Only Naomi's exact TC-2657 root-only ratchet is approved.");
  }
  if (value.tc2518KeyWrap !== undefined &&
      (!value.tc2657RegistryPublication || JSON.stringify(value.tc2518KeyWrap) !== JSON.stringify(approvedTc2518KeyWrap))) {
    throw new Error("Only Naomi's exact TC-2518 root-only ratchet is approved.");
  }
  if (value.tc2687PublishedSignIn !== undefined &&
      (!value.tc2518KeyWrap || JSON.stringify(value.tc2687PublishedSignIn) !== JSON.stringify(approvedTc2687PublishedSignIn))) {
    throw new Error("Only Naomi's exact TC-2687 root-only ratchet is approved.");
  }
  for (const row of ["tc2691HostExpiryWorker", "tc2691HostExpiryReplicaWorker", "tc2691HostExpiry"] as const) {
    if (value[row] !== undefined &&
        (!value.tc2687PublishedSignIn || JSON.stringify(value[row]) !== JSON.stringify(approvedLedgerRows[row]))) {
      throw new Error("Only Naomi's exact host SIWE expiry (TC-2691) admission is approved.");
    }
  }
  if (value.tc2773LazyRestoreReplicaWorker !== undefined &&
      (!value.tc2691HostExpiryReplicaWorker || JSON.stringify(value.tc2773LazyRestoreReplicaWorker) !== JSON.stringify(approvedTc2773LazyRestoreReplicaWorker))) {
    throw new Error("Only Naomi's exact TC-2773 replica worker admission is approved.");
  }
  if (value.tc2773LazyRestoreRoot !== undefined &&
      (!value.tc2691HostExpiry || !value.tc2773LazyRestoreReplicaWorker ||
        JSON.stringify(value.tc2773LazyRestoreRoot) !== JSON.stringify(approvedTc2773LazyRestoreRoot))) {
    throw new Error("Only Naomi's exact TC-2773 root admission is approved.");
  }
  if (value.tc2234InvitationPolicyRoot !== undefined &&
      (!value.tc2773LazyRestoreRoot ||
        JSON.stringify(value.tc2234InvitationPolicyRoot) !== JSON.stringify(approvedTc2234InvitationPolicyRoot))) {
    throw new Error("Only Naomi's exact TC-2234 root admission is approved.");
  }
  if (value.tc2872RenewalRoot !== undefined &&
      (!value.tc2234InvitationPolicyRoot ||
        JSON.stringify(value.tc2872RenewalRoot) !== JSON.stringify(approvedTc2872RenewalRoot))) {
    throw new Error("Only Naomi's exact TC-2872 root budget admission is approved.");
  }
  if (value.tc2872RenewalKvWorker !== undefined &&
      (!value.tc2872RenewalRoot ||
        JSON.stringify(value.tc2872RenewalKvWorker) !== JSON.stringify(approvedTc2872RenewalKvWorker))) {
    throw new Error("Only Naomi's exact TC-2872 kv-storage worker budget admission is approved.");
  }
  if (value.tc2872RenewalReplicaWorker !== undefined &&
      (!value.tc2872RenewalRoot || !value.tc2872RenewalKvWorker ||
        JSON.stringify(value.tc2872RenewalReplicaWorker) !== JSON.stringify(approvedTc2872RenewalReplicaWorker))) {
    throw new Error("Only Naomi's exact TC-2872 replica worker budget admission is approved.");
  }
  if (value.tc2904OwnerDirectProofRoot !== undefined &&
      (!value.tc2872RenewalRoot || JSON.stringify(value.tc2904OwnerDirectProofRoot) !== JSON.stringify(approvedTc2904OwnerDirectProofRoot))) {
    throw new Error("Only Naomi's exact TC-2904 root budget admission is approved.");
  }
  if (value.tc2924NodeAliasesRoot !== undefined &&
      (!value.tc2904OwnerDirectProofRoot || JSON.stringify(value.tc2924NodeAliasesRoot) !== JSON.stringify(approvedTc2924NodeAliasesRoot))) {
    throw new Error("Only Naomi's exact TC-2924 root budget admission is approved.");
  }
  if (value.tc2934RequestedAccountRoot !== undefined &&
      (!value.tc2924NodeAliasesRoot || JSON.stringify(value.tc2934RequestedAccountRoot) !== JSON.stringify(approvedTc2934RequestedAccountRoot))) {
    throw new Error("Only Naomi's exact TC-2934 root admission is approved.");
  }
  if (value.tc2931BootstrapScope !== undefined &&
      (!value.tc2936RestoreCommitRoot || !value.tc2872RenewalKvWorker || !value.tc2872RenewalReplicaWorker ||
        JSON.stringify(value.tc2931BootstrapScope) !== JSON.stringify(approvedTc2931BootstrapScope))) {
    throw new Error("Only the exact TC-2931 root and worker admission with its predecessors is approved.");
  }
  if (value.tc2923EncryptionTeeOriginRoot !== undefined &&
      (!value.tc2931BootstrapScope || JSON.stringify(value.tc2923EncryptionTeeOriginRoot) !== JSON.stringify(approvedTc2923EncryptionTeeOriginRoot))) {
    throw new Error("Only Naomi's exact TC-2923 root admission is approved.");
  }
  if (value.tc2936RestoreCommitRoot !== undefined &&
      (!value.tc2934RequestedAccountRoot || JSON.stringify(value.tc2936RestoreCommitRoot) !== JSON.stringify(approvedTc2936RestoreCommitRoot))) {
    throw new Error("Only Naomi's exact TC-2936 root admission is approved.");
  }
  if (value.tc2949PanelChunkRecoveryRoot !== undefined &&
      (!value.tc2923EncryptionTeeOriginRoot ||
        JSON.stringify(value.tc2949PanelChunkRecoveryRoot) !== JSON.stringify(approvedTc2949PanelChunkRecoveryRoot))) {
    throw new Error("Only Naomi's exact TC-2949 root admission is approved.");
  }
  if (value.tc2970RegistryVerdictCacheRoot !== undefined &&
      (!value.tc2949PanelChunkRecoveryRoot ||
        JSON.stringify(value.tc2970RegistryVerdictCacheRoot) !== JSON.stringify(approvedTc2970RegistryVerdictCacheRoot))) {
    throw new Error("Only Naomi's exact TC-2970 root admission is approved.");
  }
  if (value.tc2913OpenKeyContinuationRoot !== undefined &&
      (!value.tc2970RegistryVerdictCacheRoot ||
        JSON.stringify(value.tc2913OpenKeyContinuationRoot) !== JSON.stringify(approvedTc2913OpenKeyContinuationRoot))) {
    throw new Error("Only Naomi's exact TC-2913 root admission is approved.");
  }
  if (value.tc2987RegistryAbsentReadsRoot !== undefined &&
      (!value.tc2913OpenKeyContinuationRoot ||
        JSON.stringify(value.tc2987RegistryAbsentReadsRoot) !== JSON.stringify(approvedTc2987RegistryAbsentReadsRoot))) {
    throw new Error("Only Naomi's exact TC-2987 root admission is approved.");
  }
  if (value.tc2937SharePlacementRoot !== undefined &&
      (!value.tc2987RegistryAbsentReadsRoot ||
        JSON.stringify(value.tc2937SharePlacementRoot) !== JSON.stringify(approvedTc2937SharePlacementRoot))) {
    throw new Error("Only Naomi's exact TC-2937 root admission is approved.");
  }
  if (value.tc3030FirstPartyOriginsRoot !== undefined &&
      (!value.tc2937SharePlacementRoot ||
        JSON.stringify(value.tc3030FirstPartyOriginsRoot) !== JSON.stringify(approvedTc3030FirstPartyOriginsRoot))) {
    throw new Error("Only Naomi's exact TC-3030 root admission is approved.");
  }
  if (value.tc3076ChildExpiryRoot !== undefined &&
      (!value.tc3030FirstPartyOriginsRoot ||
        JSON.stringify(value.tc3076ChildExpiryRoot) !== JSON.stringify(approvedTc3076ChildExpiryRoot))) {
    throw new Error("Only Naomi's exact TC-3076 root admission is approved.");
  }
  if (value.tc3168V1DefaultNodeRoot !== undefined &&
      (!value.tc3076ChildExpiryRoot ||
        JSON.stringify(value.tc3168V1DefaultNodeRoot) !== JSON.stringify(approvedTc3168V1DefaultNodeRoot))) {
    throw new Error("Only the exact TC-3168 root admission is approved.");
  }
  if (value.tc3172DelegateNotBeforeRoot !== undefined &&
      (!value.tc3168V1DefaultNodeRoot ||
        JSON.stringify(value.tc3172DelegateNotBeforeRoot) !== JSON.stringify(approvedTc3172DelegateNotBeforeRoot))) {
    throw new Error("Only the exact TC-3172 root admission is approved.");
  }
  if (value.tc3194NativeShareLinksRoot !== undefined &&
      (!value.tc3172DelegateNotBeforeRoot ||
        JSON.stringify(value.tc3194NativeShareLinksRoot) !== JSON.stringify(approvedTc3194NativeShareLinksRoot))) {
    throw new Error("Only the exact TC-3194 root admission is approved.");
  }
  if (value.tc3243SdkOwnsBusyRetryRoot !== undefined &&
      (!value.tc3194NativeShareLinksRoot ||
        JSON.stringify(value.tc3243SdkOwnsBusyRetryRoot) !== JSON.stringify(approvedTc3243SdkOwnsBusyRetryRoot))) {
    throw new Error("Only the exact TC-3243 root admission is approved.");
  }
  if (value.tc3285SecretTypesRoot !== undefined &&
      (!value.tc3243SdkOwnsBusyRetryRoot ||
        JSON.stringify(value.tc3285SecretTypesRoot) !== JSON.stringify(approvedTc3285SecretTypesRoot))) {
    throw new Error("Only the exact TC-3285 root admission is approved.");
  }
  if (value.tc3286ShareNoDelegationActionsRoot !== undefined &&
      (!value.tc3285SecretTypesRoot ||
        JSON.stringify(value.tc3286ShareNoDelegationActionsRoot) !== JSON.stringify(approvedTc3286ShareNoDelegationActionsRoot))) {
    throw new Error("Only the exact TC-3286 root admission is approved.");
  }
  if (value.tc2944VaultPathClassifierRoot !== undefined &&
      (!value.tc3286ShareNoDelegationActionsRoot ||
        JSON.stringify(value.tc2944VaultPathClassifierRoot) !== JSON.stringify(approvedTc2944VaultPathClassifierRoot))) {
    throw new Error("Only the exact TC-2944 root admission is approved.");
  }
  if (value.tc3448OnBehalfPromptRoot !== undefined &&
      (!value.tc2944VaultPathClassifierRoot ||
        JSON.stringify(value.tc3448OnBehalfPromptRoot) !== JSON.stringify(approvedTc3448OnBehalfPromptRoot))) {
    throw new Error("Only the exact TC-3448 root admission is approved.");
  }
  if (value.tc2490OneApprovalRoot !== undefined &&
      (!value.tc3448OnBehalfPromptRoot ||
        JSON.stringify(value.tc2490OneApprovalRoot) !== JSON.stringify(approvedTc2490OneApprovalRoot))) {
    throw new Error("Only the exact TC-2490 root admission is approved.");
  }
  if (value.tc3661ShareLinkHostRoot !== undefined &&
      (!value.tc2490OneApprovalRoot ||
        JSON.stringify(value.tc3661ShareLinkHostRoot) !== JSON.stringify(approvedTc3661ShareLinkHostRoot))) {
    throw new Error("Only the exact TC-3661 root admission is approved.");
  }
  if (value.tc3522LeaseAskRoot !== undefined &&
      (!value.tc3661ShareLinkHostRoot ||
        JSON.stringify(value.tc3522LeaseAskRoot) !== JSON.stringify(approvedTc3522LeaseAskRoot))) {
    throw new Error("Only the exact TC-3522 root admission is approved.");
  }
  if (value.tc3443GenericManifestRoot !== undefined &&
      (!value.tc3522LeaseAskRoot ||
        JSON.stringify(value.tc3443GenericManifestRoot) !== JSON.stringify(approvedTc3443GenericManifestRoot))) {
    throw new Error("Only the exact TC-3443 root admission is approved.");
  }
  if (value.tc3688AccountIndexGuardRoot !== undefined &&
      (!value.tc3443GenericManifestRoot ||
        JSON.stringify(value.tc3688AccountIndexGuardRoot) !== JSON.stringify(approvedTc3688AccountIndexGuardRoot))) {
    throw new Error("Only the exact TC-3688 root admission is approved.");
  }
  if (value.tc3443SessionRetireRoot !== undefined &&
      (!value.tc3688AccountIndexGuardRoot ||
        JSON.stringify(value.tc3443SessionRetireRoot) !== JSON.stringify(approvedTc3443SessionRetireRoot))) {
    throw new Error("Only the exact TC-3443 sign-out retire root and worker admission is approved.");
  }
  if (value.tc3443PortFolderRoot !== undefined &&
      (!value.tc3443SessionRetireRoot ||
        JSON.stringify(value.tc3443PortFolderRoot) !== JSON.stringify(approvedTc3443PortFolderRoot))) {
    throw new Error("Only the exact TC-3443 port-folder root admission is approved.");
  }
  if (value.tc3704OpenKeyPromptRoot !== undefined &&
      (!value.tc3443PortFolderRoot ||
        JSON.stringify(value.tc3704OpenKeyPromptRoot) !== JSON.stringify(approvedTc3704OpenKeyPromptRoot))) {
    throw new Error("Only the exact TC-3704 root admission is approved.");
  }
  if (value.tc3731ManifestOwnerRoot !== undefined &&
      (!value.tc3704OpenKeyPromptRoot ||
        JSON.stringify(value.tc3731ManifestOwnerRoot) !== JSON.stringify(approvedTc3731ManifestOwnerRoot))) {
    throw new Error("Only the exact TC-3731 root admission is approved.");
  }
  if (value.tc3443AppIdLineBreakRoot !== undefined &&
      (!value.tc3731ManifestOwnerRoot ||
        JSON.stringify(value.tc3443AppIdLineBreakRoot) !== JSON.stringify(approvedTc3443AppIdLineBreakRoot))) {
    throw new Error("Only the exact TC-3443 app id line-break root admission is approved.");
  }
  if (value.tc3549KeptApprovalsRoot !== undefined &&
      (!value.tc3443AppIdLineBreakRoot ||
        JSON.stringify(value.tc3549KeptApprovalsRoot) !== JSON.stringify(approvedTc3549KeptApprovalsRoot))) {
    throw new Error("Only the exact TC-3549 root admission is approved.");
  }
  if (value.tc3617HostedMcpLeaseRoot !== undefined &&
      (!value.tc3549KeptApprovalsRoot ||
        JSON.stringify(value.tc3617HostedMcpLeaseRoot) !== JSON.stringify(approvedTc3617HostedMcpLeaseRoot))) {
    throw new Error("Only the exact TC-3617 root admission is approved.");
  }
  if (value.tc3947ReplicaRevokeRoot !== undefined &&
      (!value.tc3617HostedMcpLeaseRoot ||
        JSON.stringify(value.tc3947ReplicaRevokeRoot) !== JSON.stringify(approvedTc3947ReplicaRevokeRoot))) {
    throw new Error("Only the exact TC-3947 root admission is approved.");
  }
  if (value.tc3801NamedKeysRoot !== undefined &&
      (!value.tc3947ReplicaRevokeRoot ||
        JSON.stringify(value.tc3801NamedKeysRoot) !== JSON.stringify(approvedTc3801NamedKeysRoot))) {
    throw new Error("Only the exact TC-3801 root admission is approved.");
  }
  if (value.tc3969SecretKeyCoverageRoot !== undefined &&
      (!value.tc3801NamedKeysRoot ||
        JSON.stringify(value.tc3969SecretKeyCoverageRoot) !== JSON.stringify(approvedTc3969SecretKeyCoverageRoot))) {
    throw new Error("Only the exact TC-3969/TC-3971 root admission is approved.");
  }
  if (value.tc3823BotHistoryKeyRoot !== undefined &&
      (!value.tc3969SecretKeyCoverageRoot ||
        JSON.stringify(value.tc3823BotHistoryKeyRoot) !== JSON.stringify(approvedTc3823BotHistoryKeyRoot))) {
    throw new Error("Only the exact TC-3823 root admission is approved.");
  }
  if (value.tc3802SecretKeyCapRoot !== undefined &&
      (!value.tc3823BotHistoryKeyRoot ||
        JSON.stringify(value.tc3802SecretKeyCapRoot) !== JSON.stringify(approvedTc3802SecretKeyCapRoot))) {
    throw new Error("Only the exact TC-3802 root admission is approved.");
  }
  if (value.tc3862ExplorerOriginRoot !== undefined &&
      (!value.tc3802SecretKeyCapRoot ||
        JSON.stringify(value.tc3862ExplorerOriginRoot) !== JSON.stringify(approvedTc3862ExplorerOriginRoot))) {
    throw new Error("Only the exact TC-3862 root admission is approved.");
  }
  if (value.tc3522InvocationRefusalRoot !== undefined &&
      (!value.tc3862ExplorerOriginRoot ||
        JSON.stringify(value.tc3522InvocationRefusalRoot) !== JSON.stringify(approvedTc3522InvocationRefusalRoot))) {
    throw new Error("Only the exact TC-3522 invocation-refusal root admission is approved.");
  }
  if (value.tc3810ReaderRoot !== undefined &&
      (!value.tc3522InvocationRefusalRoot ||
        JSON.stringify(value.tc3810ReaderRoot) !== JSON.stringify(approvedTc3810ReaderRoot))) {
    throw new Error("Only the exact TC-3810 reader root admission is approved.");
  }
  if (value.tc3975NamedKeyWarningRoot !== undefined &&
      (!value.tc3810ReaderRoot ||
        JSON.stringify(value.tc3975NamedKeyWarningRoot) !== JSON.stringify(approvedTc3975NamedKeyWarningRoot))) {
    throw new Error("Only the exact TC-3975 named-key warning root admission is approved.");
  }
  if (value.tc4082HostedOwnerRoot !== undefined &&
      (!value.tc3810ReaderRoot ||
        JSON.stringify(value.tc4082HostedOwnerRoot) !== JSON.stringify(approvedTc4082HostedOwnerRoot))) {
    throw new Error("Only the exact TC-4082 hosted-owner root admission is approved.");
  }
  if (value.tc3891OwnerRegistryRecordRoot !== undefined &&
      (!value.tc4082HostedOwnerRoot ||
        JSON.stringify(value.tc3891OwnerRegistryRecordRoot) !== JSON.stringify(approvedTc3891OwnerRegistryRecordRoot))) {
    throw new Error("Only the exact TC-3891 owner registry record root admission is approved.");
  }
  if (value.tc4222PermissionLineRoot !== undefined &&
      (!value.tc3891OwnerRegistryRecordRoot ||
        JSON.stringify(value.tc4222PermissionLineRoot) !== JSON.stringify(approvedTc4222PermissionLineRoot))) {
    throw new Error("Only the exact TC-4222 permission line root admission is approved.");
  }
  if (value.tc4322ReservedKeyRoot !== undefined &&
      (!value.tc4222PermissionLineRoot ||
        JSON.stringify(value.tc4322ReservedKeyRoot) !== JSON.stringify(approvedTc4322ReservedKeyRoot))) {
    throw new Error("Only the exact TC-4322 reserved key root admission is approved.");
  }
  if (value.tc4329ActivationCauseRoot !== undefined &&
      (!value.tc4322ReservedKeyRoot ||
        JSON.stringify(value.tc4329ActivationCauseRoot) !== JSON.stringify(approvedTc4329ActivationCauseRoot))) {
    throw new Error("Only the exact TC-4329 activation cause root admission is approved.");
  }
  if (value.tc4344OpenKeyAccountSetupRoot !== undefined &&
      (!value.tc4329ActivationCauseRoot ||
        JSON.stringify(value.tc4344OpenKeyAccountSetupRoot) !== JSON.stringify(approvedTc4344OpenKeyAccountSetupRoot))) {
    throw new Error("Only the exact TC-4344 OpenKey account setup root admission is approved.");
  }
  if (value.tc4344HostedOwnerSetupOfferRoot !== undefined &&
      (!value.tc4344OpenKeyAccountSetupRoot ||
        JSON.stringify(value.tc4344HostedOwnerSetupOfferRoot) !== JSON.stringify(approvedTc4344HostedOwnerSetupOfferRoot))) {
    throw new Error("Only the exact TC-4344 hosted-owner setup offer root admission is approved.");
  }
  if (value.tc3891OwnerRegistryRepairRoot !== undefined &&
      (!value.tc4344HostedOwnerSetupOfferRoot ||
        JSON.stringify(value.tc3891OwnerRegistryRepairRoot) !== JSON.stringify(approvedTc3891OwnerRegistryRepairRoot))) {
    throw new Error("Only the exact TC-3891 owner registry repair root admission is approved.");
  }
  if (value.tc4343OpenKeySkipModalRoot !== undefined &&
      (!value.tc3891OwnerRegistryRepairRoot ||
        JSON.stringify(value.tc4343OpenKeySkipModalRoot) !== JSON.stringify(approvedTc4343OpenKeySkipModalRoot))) {
    throw new Error("Only the exact TC-4343 OpenKey permission prompt skip root admission is approved.");
  }
  if (value.tc3617AcceptedInvocationRoot !== undefined &&
      (!value.tc4343OpenKeySkipModalRoot ||
        JSON.stringify(value.tc3617AcceptedInvocationRoot) !== JSON.stringify(approvedTc3617AcceptedInvocationRoot))) {
    throw new Error("Only the exact TC-3617 accepted-invocation root admission is approved.");
  }
  if (value.tc3628ClearOwnerRegistryRecordRoot !== undefined &&
      (!value.tc3617AcceptedInvocationRoot ||
        JSON.stringify(value.tc3628ClearOwnerRegistryRecordRoot) !== JSON.stringify(approvedTc3628ClearOwnerRegistryRecordRoot))) {
    throw new Error("Only the exact TC-3628 owner registry clear root admission is approved.");
  }
  if (value.tc3522InvocationRefusalKvWorker !== undefined || value.tc3522InvocationRefusalReplicaWorker !== undefined) {
    if (!value.tc3947ReplicaRevokeRoot ||
        JSON.stringify(value.tc3522InvocationRefusalKvWorker) !== JSON.stringify(approvedTc3522InvocationRefusalKvWorker) ||
        JSON.stringify(value.tc3522InvocationRefusalReplicaWorker) !== JSON.stringify(approvedTc3522InvocationRefusalReplicaWorker)) {
      throw new Error("Only the exact paired TC-3522 worker admissions are approved.");
    }
  }
  if (value.tc4650BootstrapSpacesKvWorker !== undefined &&
      (!value.tc3522InvocationRefusalKvWorker ||
        JSON.stringify(value.tc4650BootstrapSpacesKvWorker) !== JSON.stringify(approvedTc4650BootstrapSpacesKvWorker))) {
    throw new Error("Only the exact TC-4650 kv-storage worker admission is approved.");
  }
}

/** The #606 worker ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc606WorkerRatchetTransition(base?: WorkerRatchet, current?: WorkerRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc606WorkerRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact #606 worker ratchet may be introduced once and cannot change later.");
  }
}

/** The master-drift ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateMasterDriftRatchetTransition(base?: MasterDriftRatchet, current?: MasterDriftRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedMasterDriftRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact master-drift ratchet may be introduced once and cannot change later.");
  }
}

/** The sdk-services 3.3.1 pin ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1789RatchetTransition(base?: Tc1789Ratchet, current?: Tc1789Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1789Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact sdk-services 3.3.1 pin ratchet may be introduced once and cannot change later.");
  }
}

/** The web-recipient entry ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1757RatchetTransition(base?: Tc1757Ratchet, current?: Tc1757Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1757Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact web-recipient entry ratchet may be introduced once and cannot change later.");
  }
}

/** The replication-wiring boundary ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1777RatchetTransition(base?: Tc1777Ratchet, current?: Tc1777Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1777Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact replication-wiring boundary ratchet may be introduced once and cannot change later.");
  }
}

/** The expiryMs / hasPermissions ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1777ExpiryRatchetTransition(base?: Tc1777ExpiryRatchet, current?: Tc1777ExpiryRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1777ExpiryRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact expiryMs / hasPermissions ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-848 developer request log panel ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc848PanelRatchetTransition(base?: Tc848PanelRatchet, current?: Tc848PanelRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc848PanelRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-848 developer request log panel ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1781 one-hour decrypt default and secret-read coverage ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1781DecryptExpiryRatchetTransition(base?: Tc1781DecryptExpiryRatchet, current?: Tc1781DecryptExpiryRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1781DecryptExpiryRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1781 one-hour decrypt default ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1801 non-transferable share option ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1801NonTransferableShareRatchetTransition(base?: Tc1801NonTransferableShareRatchet, current?: Tc1801NonTransferableShareRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1801NonTransferableShareRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1801 non-transferable share ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1807 credential discovery ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1807CredentialDiscoveryRatchetTransition(base?: Tc1807CredentialDiscoveryRatchet, current?: Tc1807CredentialDiscoveryRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1807CredentialDiscoveryRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1807 credential discovery ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1827 worker ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1827WorkerRatchetTransition(base?: Tc1827WorkerRatchet, current?: Tc1827WorkerRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1827WorkerRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1827 replica worker narrow-imports ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1827 replica worker ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1827ReplicaWorkerRatchetTransition(base?: Tc1827ReplicaWorkerRatchet, current?: Tc1827ReplicaWorkerRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1827ReplicaWorkerRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1827 replica worker ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1823 request-size error code ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1823SizeCodeRatchetTransition(base?: Tc1823SizeCodeRatchet, current?: Tc1823SizeCodeRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1823SizeCodeRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1823 request-size error code ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-712 credential consumer core ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc712CredentialCoreRatchetTransition(base?: Tc712CredentialCoreRatchet, current?: Tc712CredentialCoreRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc712CredentialCoreRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-712 credential consumer core ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1781 decrypt standard expiry ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1781DecryptStandardExpiryRatchetTransition(base?: Tc1781DecryptStandardExpiryRatchet, current?: Tc1781DecryptStandardExpiryRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1781DecryptStandardExpiryRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1781 decrypt standard expiry ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1855 manifest limit guard ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1855ManifestLimitGuardRatchetTransition(base?: Tc1855ManifestLimitGuardRatchet, current?: Tc1855ManifestLimitGuardRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1855ManifestLimitGuardRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1855 manifest limit guard ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1488 SIWE domain/URI ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1488SiweDomainUriRatchetTransition(base?: Tc1488SiweDomainUriRatchet, current?: Tc1488SiweDomainUriRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1488SiweDomainUriRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1488 SIWE domain and URI ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1737 short-link ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1737ShortLinkLazyChunkRatchetTransition(base?: Tc1737ShortLinkLazyChunkRatchet, current?: Tc1737ShortLinkLazyChunkRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1737ShortLinkLazyChunkRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1737 short-link ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1910 signing-consistency ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1910SigningConsistencyRatchetTransition(base?: Tc1910SigningConsistencyRatchet, current?: Tc1910SigningConsistencyRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1910SigningConsistencyRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1910 signing-consistency ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-848 settings panel ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc848SettingsPanelRatchetTransition(base?: Tc848SettingsPanelRatchet, current?: Tc848SettingsPanelRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc848SettingsPanelRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-848 settings panel ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2034 named-keys CLI ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc2034NamedKeysCliRatchetTransition(base?: Tc2034NamedKeysCliRatchet, current?: Tc2034NamedKeysCliRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2034NamedKeysCliRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2034 named-keys ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1888 sign-out local copy ratchet is introduced once and immutable afterwards. */
export function validateTc1888PurgeLocalCopyRatchetTransition(base?: Tc1888PurgeLocalCopyRatchet, current?: Tc1888PurgeLocalCopyRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1888PurgeLocalCopyRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1888 sign-out local copy ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2043 replication syncScope ratchet is introduced once and immutable afterwards. */
export function validateTc2043SyncScopeRatchetTransition(base?: Tc2043SyncScopeRatchet, current?: Tc2043SyncScopeRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2043SyncScopeRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2043 replication syncScope ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1977 manifest-keys ratchet is introduced once and immutable afterwards. */
export function validateTc1977ManifestKeysRatchetTransition(base?: Tc1977ManifestKeysRatchet, current?: Tc1977ManifestKeysRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1977ManifestKeysRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1977 manifest-keys ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2038 panel-prefetch ratchet is introduced once and immutable afterwards. */
export function validateTc2038PanelPrefetchRatchetTransition(base?: Tc2038PanelPrefetchRatchet, current?: Tc2038PanelPrefetchRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2038PanelPrefetchRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2038 panel-prefetch ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2005 owner revocation-window ratchet is introduced once and immutable afterwards. */
export function validateTc2005RevokeWindowRatchetTransition(base?: Tc2005RevokeWindowRatchet, current?: Tc2005RevokeWindowRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2005RevokeWindowRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2005 owner revocation-window ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2096 repair-backoff ratchet is introduced once and immutable afterwards. */
export function validateTc2096RepairBackoffRatchetTransition(base?: Tc2096RepairBackoffRatchet, current?: Tc2096RepairBackoffRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2096RepairBackoffRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2096 repair-backoff ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2072 location-guard ratchet is introduced once and immutable afterwards. */
export function validateTc2072LocationGuardRatchetTransition(base?: Tc2072LocationGuardRatchet, current?: Tc2072LocationGuardRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2072LocationGuardRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2072 location-guard ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2096 lazy-content ratchet is introduced once and immutable afterwards. */
export function validateTc2096LazyContentRatchetTransition(base?: Tc2096LazyContentRatchet, current?: Tc2096LazyContentRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2096LazyContentRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2096 lazy-content ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2113 panel grant ratchet is introduced once and immutable afterwards. */
export function validateTc2113PanelGrantRatchetTransition(base?: Tc2113PanelGrantRatchet, current?: Tc2113PanelGrantRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2113PanelGrantRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2113 panel grant ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2127 window location ratchet is introduced once and immutable afterwards. */
export function validateTc2127WindowLocationRatchetTransition(base?: Tc2127WindowLocationRatchet, current?: Tc2127WindowLocationRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2127WindowLocationRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2127 window location ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1977 OpenKey sign-in ratchet is introduced once and immutable afterwards. */
export function validateTc1977OpenKeySigninRatchetTransition(base?: Tc1977OpenKeySigninRatchet, current?: Tc1977OpenKeySigninRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1977OpenKeySigninRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1977 OpenKey sign-in ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2130 panel safe-area ratchet is introduced once and immutable afterwards. */
export function validateTc2130PanelIphoneRatchetTransition(base?: Tc2130PanelIphoneRatchet, current?: Tc2130PanelIphoneRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2130PanelIphoneRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2130 panel safe-area ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1977 host-binding export ratchet is introduced once and immutable afterwards. */
export function validateTc1977HostBindingRatchetTransition(base?: Tc1977HostBindingRatchet, current?: Tc1977HostBindingRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1977HostBindingRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1977 host-binding ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2132 issued-delegations ratchet is introduced once and immutable afterwards. */
export function validateTc2132IssuedDelegationsRatchetTransition(base?: Tc2132IssuedDelegationsRatchet, current?: Tc2132IssuedDelegationsRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2132IssuedDelegationsRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2132 issued-delegations ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2140 exact-key delegation ratchet is introduced once and immutable afterwards. */
export function validateTc2140ExactKeyDelegationRatchetTransition(base?: Tc2140ExactKeyDelegationRatchet, current?: Tc2140ExactKeyDelegationRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2140ExactKeyDelegationRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2140 exact-key delegation ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2202 recipient-agent share receive ratchet is introduced once and immutable afterwards. */
export function validateTc2202AgentShareReceiveRatchetTransition(base?: Tc2202AgentShareReceiveRatchet, current?: Tc2202AgentShareReceiveRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2202AgentShareReceiveRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2202 recipient-agent share receive ratchet may be introduced once and cannot change later.");
  }
}

/** The exact current-base Home admission may be introduced once and cannot later change or disappear. */
export function validateTc2205HomeFeedRatchetTransition(base?: Tc2205HomeFeedRatchet, current?: Tc2205HomeFeedRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2205HomeFeedRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-2205 Home feed root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2230 signed-recipients SIWE resource ratchet is introduced once and immutable afterwards. */
export function validateTc2230SiweRecipientsRatchetTransition(base?: Tc2230SiweRecipientsRatchet, current?: Tc2230SiweRecipientsRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2230SiweRecipientsRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2230 signed-recipients SIWE resource ratchet may be introduced once and cannot change later.");
  }
}

/** The exact TC-2192 Share-key runtime consent ratchet is introduced once and immutable afterwards. */
export function validateTc2192ExactKeyRuntimeConsentRatchetTransition(base?: Tc2192ExactKeyRuntimeConsentRatchet, current?: Tc2192ExactKeyRuntimeConsentRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2192ExactKeyRuntimeConsentRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2192 exact Share-key runtime consent ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2242 wrapped-key digest ratchet is introduced once and immutable afterwards. */
export function validateTc2242WrappedKeyDigestRatchetTransition(base?: Tc2242WrappedKeyDigestRatchet, current?: Tc2242WrappedKeyDigestRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2242WrappedKeyDigestRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2242 wrapped-key digest ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2113 Allow ability ratchet is introduced once and immutable afterwards. */
export function validateTc2113AllowAbilityRatchetTransition(base?: Tc2113AllowAbilityRatchet, current?: Tc2113AllowAbilityRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2113AllowAbilityRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2113 Allow ability ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2254 held wire path ratchet is introduced once and immutable afterwards. */
export function validateTc2254HeldWireRatchetTransition(base?: Tc2254HeldWireRatchet, current?: Tc2254HeldWireRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2254HeldWireRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2254 held wire path ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2281 OpenKey unconnected guard ratchet is introduced once and immutable afterwards. */
export function validateTc2281OpenKeyUnconnectedGuardTransition(base?: Tc2281OpenKeyUnconnectedGuard, current?: Tc2281OpenKeyUnconnectedGuard): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2281OpenKeyUnconnectedGuard) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2281 OpenKey unconnected guard ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2242 path-bound shares ratchet is introduced once and immutable afterwards. */
export function validateTc2242PathBoundSharesTransition(base?: Tc2242PathBoundShares, current?: Tc2242PathBoundShares): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2242PathBoundShares) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2242 path-bound shares ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2276 signed expiry ratchet is introduced once and immutable afterwards. */
export function validateTc2276SignedExpiryTransition(base?: Tc2276SignedExpiry, current?: Tc2276SignedExpiry): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2276SignedExpiry) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2276 signed expiry ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2272 technical expiry limits ratchet is introduced once and immutable afterwards. */
export function validateTc2276TechnicalLimitsTransition(base?: Tc2276TechnicalLimits, current?: Tc2276TechnicalLimits): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2276TechnicalLimits) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2272 technical expiry limits ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2418 abort-listener cleanup ratchet is introduced once and immutable afterwards. */
export function validateTc2418AbortListenerCleanupTransition(base?: Tc2418AbortListenerCleanup, current?: Tc2418AbortListenerCleanup): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2418AbortListenerCleanup) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2418 abort-listener cleanup ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2379 sign-out fence ratchet is introduced once and immutable afterwards. */
export function validateTc2379SignOutFenceTransition(base?: Tc2379SignOutFence, current?: Tc2379SignOutFence): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2379SignOutFence) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2379 sign-out fence ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2380 space hosting ratchet is introduced once and immutable afterwards. */
export function validateTc2380SpaceHostingTransition(base?: Tc2380SpaceHosting, current?: Tc2380SpaceHosting): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2380SpaceHosting) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2380 space hosting ratchet may be introduced once and cannot change later.");
  }
}
/** The TC-2380 Q2 one-click ratchet is introduced once and immutable afterwards. */
export function validateTc2380Q2OneClickTransition(base?: Tc2380Q2OneClick, current?: Tc2380Q2OneClick): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2380Q2OneClick) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2380 Q2 one-click ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2481 worker-only ratchet is introduced once and immutable afterwards. */
export function validateTc2481RegistryFreshnessTransition(base?: Tc2481RegistryFreshness, current?: Tc2481RegistryFreshness): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2481RegistryFreshness) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2481 worker-only ratchet may be introduced once and cannot change later.");
  }
}

/** The final TC-2481 root and first-import admission is introduced once and immutable afterwards. */
export function validateTc2481WebRoutingTransition(base?: Tc2481WebRouting, current?: Tc2481WebRouting): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2481WebRouting) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The final TC-2481 Web routing ratchet may be introduced once and cannot change later.");
  }
}

export function validateTc2481ColdDeviceRefusalTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2481ColdDeviceRefusal) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2481 cold-device root-only ratchet may be introduced once and cannot change later.");
  }
}

export function validateTc2481OfflineReplicaTransportTransition(base?: Tc2481RegistryFreshness, current?: Tc2481RegistryFreshness): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2481OfflineReplicaTransport) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2481 offline replica worker-only ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2582 root admission is introduced once and immutable afterwards. */
export function validateTc2582PublicSessionKeyTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2582PublicSessionKey) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2582 root ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2281 root admission is introduced once and immutable afterwards. */
export function validateTc2281OpenKeyConnectedKeyIdTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2281OpenKeyConnectedKeyId) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2281 root ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2594 root admission is introduced once and immutable afterwards. */
export function validateTc2594ResourceTransportTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2594ResourceTransport) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2594 root ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2657 root admission is introduced once and immutable afterwards. */
export function validateTc2657RegistryPublicationTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2657RegistryPublication) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2657 root ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2518 root admission is introduced once and immutable afterwards. */
export function validateTc2518KeyWrapTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2518KeyWrap) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2518 root ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-2687 root admission is introduced once and immutable afterwards. */
export function validateTc2687PublishedSignInTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2687PublishedSignIn) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2687 root ratchet may be introduced once and cannot change later.");
  }
}

/** Each TC-2691 bucket is introduced once and immutable afterwards. */
export function validateTc2691HostExpiryTransition(base: Ledger, current: Ledger): void {
  for (const row of ["tc2691HostExpiryWorker", "tc2691HostExpiryReplicaWorker", "tc2691HostExpiry"] as const) {
    if (current[row] !== undefined && JSON.stringify(current[row]) !== JSON.stringify(approvedLedgerRows[row]) ||
        base[row] !== undefined && JSON.stringify(current[row]) !== JSON.stringify(base[row])) {
      throw new Error("The host SIWE expiry (TC-2691) admission may be introduced once and cannot change later.");
    }
  }
}

/** The resolved input blobs are introduced once and immutable in subsequent bases. */
export function validateMasterMergeResolutionTransition(
  base?: MasterMergeResolution, current?: MasterMergeResolution,
): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedMasterMergeResolution) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact #564/#548 merged-input resolution may be introduced once and cannot change later.");
  }
}

/** The hardening row is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateHardeningRatchetTransition(base?: HardeningRatchet, current?: HardeningRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedHardeningRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact #565 hardening ratchet may be introduced once and cannot change later.");
  }
}

/** The sign-out ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateLogoutRatchetTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedLogoutRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact #571 sign-out ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1413 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1413RatchetTransition(base?: Tc1413Ratchet, current?: Tc1413Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1413Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1413 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1436 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1436RatchetTransition(base?: Tc1436Ratchet, current?: Tc1436Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1436Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1436 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1432 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1432RatchetTransition(base?: Tc1432Ratchet, current?: Tc1432Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1432Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1432 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1424 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1424RatchetTransition(base?: Tc1424Ratchet, current?: Tc1424Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1424Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1424 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1448 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1448RatchetTransition(base?: Tc1448Ratchet, current?: Tc1448Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1448Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1448 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1443 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1443RatchetTransition(base?: Tc1443Ratchet, current?: Tc1443Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1443Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1443 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1466 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1466RatchetTransition(base?: Tc1466Ratchet, current?: Tc1466Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1466Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1466 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1443 slice b ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1443bRatchetTransition(base?: Tc1443bRatchet, current?: Tc1443bRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1443bRatchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1443 slice b ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1428 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1428RatchetTransition(base?: Tc1428Ratchet, current?: Tc1428Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1428Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1428 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1476 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1476RatchetTransition(base?: Tc1476Ratchet, current?: Tc1476Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1476Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1476 ratchet may be introduced once and cannot change later.");
  }
}

/** The TC-1475 ratchet is introduced once at its exact canonical bytes and immutable afterwards. */
export function validateTc1475RatchetTransition(base?: Tc1475Ratchet, current?: Tc1475Ratchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc1475Ratchet) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The exact TC-1475 ratchet may be introduced once and cannot change later.");
  }
}

export function assertCiSizeToolchain(bun: string, rustcOutput: string, row: CiToolchainCorrection): void {
  const rustc = /^rustc (\d+\.\d+\.\d+)(?:\s|$)/.exec(rustcOutput)?.[1];
  if (bun !== row.toolchain.bun || rustc !== row.toolchain.rustc) {
    throw new Error(`TC-858 size toolchain mismatch: expected Bun ${row.toolchain.bun} and rustc ${row.toolchain.rustc}; received Bun ${bun} and ${rustcOutput}.`);
  }
}

export function validateCiToolchainTransition(
  base?: CiToolchainCorrection,
  current?: CiToolchainCorrection,
): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedCiToolchainCorrection) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The CI Rust 1.99.0 size correction may be introduced once and must remain unchanged thereafter.");
  }
}

// Webpack's index/replica/replica-gated entries and the replica tsup worker
// entry pull from these workspace packages (including transitive SDK and Share
// dependencies). No measured entry or dependency imports packages/cli.
const measuredPackagePrefixes = [
  "packages/web-sdk/",
  "packages/node-sdk/",
  "packages/sdk-services/",
  "packages/sdk-core/",
  "packages/replica/",
  "packages/sdk-rs/",
  "packages/bootstrap/",
  "packages/share-sdk/",
  "packages/share-envelope/",
] as const;

// The reviewed S0 sentence is contract text, not a module. Test files are
// admitted separately only after a fresh graph and emitted-map absence check.
const unbundledContract = "packages/sdk-services/src/kv/replication/CONTRACT.md";

function isCliNonInput(path: string): boolean {
  return path.startsWith("packages/cli/src/") ||
    path.startsWith("packages/cli/test/") ||
    path.startsWith("packages/cli/tests/") ||
    path.startsWith("packages/cli/__tests__/") ||
    path === "packages/cli/README.md" || path === "packages/cli/CHANGELOG.md";
}

function isMeasuredTest(path: string): boolean {
  return measuredPackagePrefixes.some((prefix) => path.startsWith(prefix)) &&
    (/\.test\.ts$/.test(path) || /\/(?:tests|__tests__)\//.test(path));
}

function isMeasuredArtifactInput(path: string): boolean {
  return path === "bun.lock" || path === "package.json" || path === "bunfig.toml" ||
    path === "turbo.json" || /^tsconfig(?:\.[^/]+)?\.json$/.test(path) ||
    path === ".github/workflows/replica-e2e.yml" ||
    (path.startsWith("packages/cli/") && !isCliNonInput(path)) ||
    measuredPackagePrefixes.some((prefix) => path.startsWith(prefix));
}

// A CLI implementation cannot enter either measured entry graph. Its manifest,
// scripts and configs can influence the CI build and remain frozen. Unknown
// paths fail closed, including executable files beside Changesets release notes.
// The I0 gate workflow builds only for packed CLI/MCP checks, never the size jobs.
export const ciCorrectionPolicyOnlyPaths: ReadonlySet<string> = new Set([
  ".github/workflows/tc-191-i0-gate.yml",
  "packages/replica/CHANGELOG.md",
  "packages/replica/README.md",
  "packages/replica/scripts/check-worker-size.test.ts",
  "packages/replica/scripts/check-worker-size.ts",
  "packages/web-sdk/README.md",
  "packages/web-sdk/scripts/check-phase1-replica-dist.ts",
  "packages/web-sdk/scripts/check-replica-built-entry.ts",
  "packages/web-sdk/scripts/replica-optional-size-ledger.json",
  "packages/web-sdk/scripts/replica-optional-size-policy.test.ts",
  "packages/web-sdk/scripts/replica-optional-size-policy.ts",
  "packages/web-sdk/scripts/replica-size-ledger.json",
  "packages/web-sdk/scripts/replica-size-policy.test.ts",
  "packages/web-sdk/scripts/replica-size-policy.ts",
  "packages/web-sdk/scripts/replica-size-inputs.ts",
]);

function changedPaths(root: string, from: string, to: string): Set<string> {
  const output = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", from, to], { cwd: root });
  return new Set(output.toString("utf8").split("\0").filter(Boolean));
}

function blobAt(root: string, ref: string, path: string): string | undefined {
  const result = spawnSync("git", ["rev-parse", `${ref}:${path}`], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

export function isPolicyOnlySinceApprovedSource(
  root: string, approvedSource: string, allowed: ReadonlySet<string>, graph?: MeasuredInputGraph,
  approvedMeasuredBlobs: Readonly<Record<string, string>> = {}, masterBase?: string,
): boolean {
  if (spawnSync("git", ["merge-base", "--is-ancestor", approvedSource, "HEAD"], { cwd: root }).status !== 0) {
    return false;
  }
  // A path added and then renamed away may disappear from the source-to-HEAD
  // diff entirely. Require every approved blob to remain at its exact path.
  if (Object.entries(approvedMeasuredBlobs).some(([path, blob]) => blobAt(root, "HEAD", path) !== blob)) {
    return false;
  }
  let masterOrigin: ReadonlySet<string> = new Set();
  if (masterBase !== undefined) {
    if (spawnSync("git", ["merge-base", "--is-ancestor", masterBase, "HEAD"], { cwd: root }).status !== 0) {
      return false;
    }
    const oldBase = execFileSync("git", ["merge-base", approvedSource, masterBase], { cwd: root, encoding: "utf8" }).trim();
    const sourceToMaster = changedPaths(root, approvedSource, masterBase);
    masterOrigin = new Set([...changedPaths(root, oldBase, masterBase)].filter((path) => sourceToMaster.has(path)));
  }
  const changed = changedPaths(root, approvedSource, "HEAD");
  return [...changed].every((path) => {
    if (Object.hasOwn(approvedMeasuredBlobs, path)) return true;
    if (masterOrigin.has(path) && blobAt(root, "HEAD", path) === blobAt(root, masterBase!, path)) {
      return true;
    }
    if (allowed.has(path) || /^\.changeset\/[^/]+\.md$/.test(path) || path === unbundledContract) return true;
    if (isMeasuredArtifactInput(path) && !isMeasuredTest(path)) return false;
    if (!isMeasuredTest(path) && !isCliNonInput(path)) return false;
    return graph !== undefined && !graph.bundleInputs.has(path) && !graph.sourceMapInputs.has(path);
  });
}

/** The TC-2773 replica worker admission is introduced once and immutable afterwards. */
export function validateTc2773LazyRestoreReplicaWorkerTransition(
  base?: Ledger["tc2773LazyRestoreReplicaWorker"], current?: Ledger["tc2773LazyRestoreReplicaWorker"],
): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2773LazyRestoreReplicaWorker) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2773 replica worker admission may be introduced once and cannot change later.");
  }
}

/** The TC-2234 root admission is introduced once and immutable afterwards. */
export function validateTc2234InvitationPolicyRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2234InvitationPolicyRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2234 root admission may be introduced once and cannot change later.");
  }
}

/** The TC-2872 root-only renewal budget is introduced once and immutable afterwards. */
export function validateTc2872RenewalRootTransition(
  base?: Tc2872RenewalRootBudget,
  current?: Tc2872RenewalRootBudget,
): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2872RenewalRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2872 root budget admission may be introduced once and cannot change later.");
  }
}
/** The TC-2872 kv-storage worker admission is introduced once and immutable afterwards. */
export function validateTc2872RenewalKvWorkerTransition(
  base?: Ledger["tc2872RenewalKvWorker"],
  current?: Ledger["tc2872RenewalKvWorker"],
): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2872RenewalKvWorker) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2872 kv-storage worker budget admission may be introduced once and cannot change later.");
  }
}

/** The TC-2872 replica worker admission is introduced once and immutable afterwards. */
export function validateTc2872RenewalReplicaWorkerTransition(
  base?: Ledger["tc2872RenewalReplicaWorker"],
  current?: Ledger["tc2872RenewalReplicaWorker"],
): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2872RenewalReplicaWorker) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2872 replica worker budget admission may be introduced once and cannot change later.");
  }
}

/** The TC-2773 root admission is introduced once and immutable afterwards. */
export function validateTc2773LazyRestoreRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2773LazyRestoreRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2773 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2904 proof-parser root budget is introduced once and immutable. */
export function validateTc2904OwnerDirectProofRootTransition(base?: Tc2872RenewalRootBudget, current?: Tc2872RenewalRootBudget): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2904OwnerDirectProofRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2904 root budget admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2924 alias-helper root budget is introduced once and immutable. */
export function validateTc2924NodeAliasesRootTransition(base?: Tc2872RenewalRootBudget, current?: Tc2872RenewalRootBudget): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2924NodeAliasesRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2924 root budget admission may be introduced once and cannot change later.");
  }
}

export function validateTc2934RequestedAccountRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2934RequestedAccountRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2934 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2936 restore-check root admission is introduced once and immutable. */
export function validateTc2936RestoreCommitRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2936RestoreCommitRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2936 root admission may be introduced once and cannot change later.");
  }
}

export function validateTc2931BootstrapScopeTransition(base?: Ledger["tc2931BootstrapScope"], current?: Ledger["tc2931BootstrapScope"]): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2931BootstrapScope) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2931 admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2923 encryption-network TEE origin root admission is introduced once and immutable. */
export function validateTc2923EncryptionTeeOriginRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2923EncryptionTeeOriginRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2923 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2949 panel chunk-recovery root admission is introduced once and immutable. */
export function validateTc2949PanelChunkRecoveryRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2949PanelChunkRecoveryRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2949 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2970 registry verdict cache root admission is introduced once and immutable. */
export function validateTc2970RegistryVerdictCacheRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2970RegistryVerdictCacheRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2970 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2913 OpenKey continuation root admission is introduced once and immutable. */
export function validateTc2913OpenKeyContinuationRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2913OpenKeyContinuationRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2913 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2987 browser registry absent-reads root admission is introduced once and immutable. */
export function validateTc2987RegistryAbsentReadsRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2987RegistryAbsentReadsRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2987 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2937 owner-signed share placement root admission is introduced once and immutable. */
export function validateTc2937SharePlacementRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2937SharePlacementRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2937 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3030 tinycloud.one first-party origins root admission is introduced once and immutable. */
export function validateTc3030FirstPartyOriginsRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3030FirstPartyOriginsRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3030 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3076 child-expiry root admission is introduced once and immutable. */
export function validateTc3076ChildExpiryRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3076ChildExpiryRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3076 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3168 v1 default-node root admission is introduced once and immutable. */
export function validateTc3168V1DefaultNodeRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3168V1DefaultNodeRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3168 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3172 delegateTo notBefore root admission is introduced once and immutable. */
export function validateTc3172DelegateNotBeforeRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3172DelegateNotBeforeRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3172 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3194 native share links root admission is introduced once and immutable. */
export function validateTc3194NativeShareLinksRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3194NativeShareLinksRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3194 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3243 account registry sync busy-retry root admission is introduced once and immutable. */
export function validateTc3243SdkOwnsBusyRetryRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3243SdkOwnsBusyRetryRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3243 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3285 secret type root admission is introduced once and immutable. */
export function validateTc3285SecretTypesRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3285SecretTypesRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3285 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3286 share-links-without-delegation-actions root admission is introduced once and immutable. */
export function validateTc3286ShareNoDelegationActionsRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3286ShareNoDelegationActionsRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3286 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2944 vault-path classifier root admission is introduced once and immutable. */
export function validateTc2944VaultPathClassifierRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2944VaultPathClassifierRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2944 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3448 on-behalf permission prompt root admission is introduced once and immutable. */
export function validateTc3448OnBehalfPromptRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3448OnBehalfPromptRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3448 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-2490 one-approval root admission is introduced once and immutable. */
export function validateTc2490OneApprovalRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc2490OneApprovalRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-2490 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3661 share-link host root admission is introduced once and immutable. */
export function validateTc3661ShareLinkHostRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3661ShareLinkHostRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3661 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3522 renewed session end root admission is introduced once and immutable. */
export function validateTc3522LeaseAskRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3522LeaseAskRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3522 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3443 generic app-folder manifest root admission is introduced once and immutable. */
export function validateTc3443GenericManifestRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3443GenericManifestRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3443 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3688 account-index guard root admission is introduced once and immutable. */
export function validateTc3688AccountIndexGuardRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3688AccountIndexGuardRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3688 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3443 sign-out retire root and worker admission is introduced once and immutable. */
export function validateTc3443SessionRetireRootTransition(base?: Ledger["tc3443SessionRetireRoot"], current?: Ledger["tc3443SessionRetireRoot"]): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3443SessionRetireRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3443 sign-out retire admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3443 port-folder root admission is introduced once and immutable. */
export function validateTc3443PortFolderRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3443PortFolderRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3443 port-folder admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3704 OpenKey-prompt root admission is introduced once and immutable. */
export function validateTc3704OpenKeyPromptRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3704OpenKeyPromptRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3704 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3731 manifest owner token root admission is introduced once and immutable. */
export function validateTc3731ManifestOwnerRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3731ManifestOwnerRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3731 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3443 app id line-break root admission is introduced once and immutable. */
export function validateTc3443AppIdLineBreakRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3443AppIdLineBreakRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3443 app id line-break root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3549 kept-approvals root admission is introduced once and immutable. */
export function validateTc3549KeptApprovalsRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3549KeptApprovalsRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3549 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3617 renewer-changed session renewal root admission is introduced once and immutable. */
export function validateTc3617HostedMcpLeaseRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3617HostedMcpLeaseRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3617 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3628 owner registry clear root admission is introduced once and immutable. */
export function validateTc3628ClearOwnerRegistryRecordRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3628ClearOwnerRegistryRecordRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3628 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3947 per-secret keys root admission is introduced once and immutable. */
export function validateTc3947ReplicaRevokeRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3947ReplicaRevokeRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3947 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3801 per-secret keys root admission is introduced once and immutable. */
export function validateTc3801NamedKeysRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3801NamedKeysRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3801 root admission may be introduced once and cannot change later.");
  }
}

export function validateTc3969SecretKeyCoverageRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3969SecretKeyCoverageRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3969/TC-3971 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3802 secret-key name cap root admission is introduced once and immutable. */
export function validateTc3802SecretKeyCapRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3802SecretKeyCapRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3802 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3862 Explorer origin root admission is introduced once and immutable. */
export function validateTc3862ExplorerOriginRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3862ExplorerOriginRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3862 root admission may be introduced once and cannot change later.");
  }
}

/** The exact TC-3522 invocation-refusal root admission is introduced once and immutable. */
export function validateTc3522InvocationRefusalRootTransition(base?: LogoutRatchet, current?: LogoutRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc3522InvocationRefusalRoot) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-3522 invocation-refusal root admission may be introduced once and cannot change later.");
  }
}

/** The paired TC-3522 worker-only admission is introduced once and immutable. */
export function validateTc3522InvocationRefusalWorkerTransition(base: Ledger, current: Ledger): void {
  for (const row of ["tc3522InvocationRefusalKvWorker", "tc3522InvocationRefusalReplicaWorker"] as const) {
    if (current[row] !== undefined && JSON.stringify(current[row]) !== JSON.stringify(approvedLedgerRows[row]) ||
        base[row] !== undefined && JSON.stringify(current[row]) !== JSON.stringify(base[row])) {
      throw new Error("The TC-3522 worker admissions may be introduced once and cannot change later.");
    }
  }
}

/** The exact TC-4650 kv-storage worker admission is introduced once and immutable. */
export function validateTc4650BootstrapSpacesKvWorkerTransition(base?: WorkerRatchet, current?: WorkerRatchet): void {
  if (current !== undefined && JSON.stringify(current) !== JSON.stringify(approvedTc4650BootstrapSpacesKvWorker) ||
      base !== undefined && JSON.stringify(current) !== JSON.stringify(base)) {
    throw new Error("The TC-4650 kv-storage worker admission may be introduced once and cannot change later.");
  }
}
