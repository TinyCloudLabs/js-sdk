import type { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { registerAuthCommand } from "./auth-command.js";
export { registerAuthCommand };
import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { spawn } from "node:child_process";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { readStdin } from "@tinycloud/courier/stdin";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { IncomingMessage } from "node:http";
import { TinyCloudNode, grantAuthRequest, principalDidEquals, REPLICA_LOGOUT_PENDING_FILE, SECRET_KEY_GRANT_MAX_MS, signedCompactUcanExpiry, type AuthDelegationArtifact, type PermissionEntry, type PortableDelegation, type RuntimeDelegationActivator, type TinyCloudSession } from "@tinycloud/node-sdk";
import type { ProfileReplicaApprovalEntry, ProfileReplicaDeferredToken, ProfileReplicaLogoutPending, ProfileReplicaPreflight, ProfileReplicaPurge } from "@tinycloud/sdk-services/kv/replication";
import { composeManifestRequest, ownerFullAccess, type SignInResult } from "@tinycloud/sdk-core";
import { invokeOperation } from "../lib/operations.js";
import { createProfileRegistryCacheStore, createProfileRegistrySequenceStore, namedProfilePath, profilePath } from "@tinycloud/operations/state";
import { principalHashOf, readGateSnapshot, REPLICA_DENY_FLOOR_FILE } from "@tinycloud/replica/profile-gate";
import { isReplicaError, ReplicaErrorCode } from "@tinycloud/replica";
import { REPLICA_GATE_FILE } from "@tinycloud/sdk-services/kv/replication/contractConstants";
import { ProfileManager } from "../config/profiles.js";
import { logoutInventorySnapshot, planLogoutRevocations, type LogoutRevocationPlan } from "../lib/logout-revocation.js";
import { assertShareHistoryAllowsKeyDrop } from "../share/history-guard.js";
import {
  assertPendingLogoutOwner, assertPendingRemoteLogoutSession, clearProfileCredentials, eraseApprovedLegacyReplicas,
  finishLegacyReplicaCleanup, gateHeldByAnotherAccount, logoutKeepsKey, profilePurge, recoverPendingLogout, refuseRestoredGate,
} from "../lib/logout-pending.js";
import {
  outputJson,
  outputWarnings,
  operationWarnings,
  shouldOutputJson,
  formatField,
  formatTable,
  isInteractive,
  withSpinner,
} from "../output/formatter.js";
import { handleError, CLIError, cliErrorFromService } from "../output/errors.js";
import { tryOpenBrowser, warnBrowserNotOpened } from "../lib/browser.js";
import { recordRegistryFallbackWarning } from "../output/warnings.js";
import { cliRegistryVerdictCache } from "../lib/registry-verdict-cache.js";
import { safeInline } from "../output/safe-text.js";
import { ExitCode, CLI_DEFAULT_SESSION_EXPIRY_MS, DEFAULT_CHAIN_ID, DEFAULT_HOST, DEFAULT_OPENKEY_HOST, DEFAULT_SHARE_ORIGIN } from "../config/constants.js";
import {
  resolveProfileOperatorType,
  resolveProfilePosture,
  type AuthMethod,
  type CLIContext,
  type ProfileConfig,
} from "../config/types.js";

/**
 * Resolve the OpenKey base URL for a profile.
 * Order: TC_OPENKEY_HOST env override → profile.openkeyHost → default.
 *
 * No prompts, no migration. To use a self-hosted OpenKey for a profile,
 * edit `~/.tinycloud/profiles/<profile>/profile.json` and add an
 * "openkeyHost": "https://openkey.localhost" field.
 */
function resolveOpenKeyHost(profile: ProfileConfig): string {
  return process.env.TC_OPENKEY_HOST ?? profile.openkeyHost ?? DEFAULT_OPENKEY_HOST;
}
import { startAuthFlow } from "../auth/browser-auth.js";
import { APPROVAL_TIMEOUT_OPTION_DESCRIPTION, parseApprovalTimeout, type ApprovalWait } from "../auth/approval-wait.js";
import { storedGrantsCovering } from "../auth/covering-grants.js";
import { ApprovalAlreadySatisfiedError, approvalCommandIntent, approvalRenewalChoiceOf, approvalRenewalOf, approvalResultNeedsAck, commitApprovalCommand, completeApprovalResult, dropStaleCodeRequestKeys, grantLifetimeSeconds, pendingApprovalKey, pendingRotationKey, recoverApprovalCommand, trackApprovalResult } from "../auth/approval-request.js";
import { currentCommandEntryMs } from "../lib/command-entry.js";
import { readRenewOption } from "../auth/renew-options.js";
import { reachesSecrets, renewalChoiceFor, renewalIsSensitive, renewalLeaseFor, SECRET_GRANT_DEFAULT_EXPIRY, withoutDefaultRenewal, type RenewChoice } from "../auth/renewal-lease.js";
import {
  acquireDeviceDelegation,
  loginWithDeviceAuthorization,
  resolveDeviceApiHost,
} from "../auth/device-auth.js";
import { ensureSpaceSetup } from "../auth/space-setup.js";
import { resolveDeviceNodeOrigin } from "../auth/device-node.js";
import {
  expectedOwnerFor,
  declinedPermissions,
  parseRequestedExpiry,
  ownerProfileFor,
  pinnedOwner,
  grantRequestPermissions,
  scopedLoginPermissions,
  validateLoginPermissions,
  verifyScopedLogin,
  type VerifiedScopedSession,
  isRawCidRevocationPermission,
  verifySignedSession,
  type RequestedExpiry,
  openKeyExpiryParam,
  expiryLimit,
  defaultExpiryLimit,
  sdkMaxExpiryRefusal,
  withVerifiedAuthority,
  ownerSpaceId,
  sessionStateIsUsable,
  storedSessionState,
  type StoredSessionState,
  defaultManifestLoginExpiry,
} from "../auth/scoped-login.js";
import { assertNoCaveatLimits } from "../lib/caveat-refusal.js";
import { assertNoBotHistoryKey, isDecryptOnlyExactSecretKey, isExactSecretKeyPermission, isRawEncryptionPermission, isVerifiedRawEncryptionPermission } from "../lib/raw-encryption.js";
import { withExactKeyNode } from "../lib/exact-key-grant.js";
import { canonicalOwnerDid } from "../lib/owner-did.js";
import { assertNotLocalOwner, assertSessionReplaceable, commitLogin, readProfileSnapshot } from "../auth/login-commit.js";
import { previousSignInNotice } from "../auth/previous-sign-in.js";
import { ownerIdentitySigner, startPreparedOpenKeyHandoff, type PreparedOpenKeyHandoff } from "../auth/prepared-openkey.js";
import { announceFirstOwner, openKeyPrimaryFlag, ownerLoginPermissions, warnIfNotPrimaryKey, withOwnerKeyPrimary } from "../auth/owner-key.js";
import { anotherAccountSteps, ownerLinkNotice, ownerMismatchNames } from "../auth/owner-notice.js";
import { SHARE_PUBLISHING_MANIFEST_REF } from "../share/publishing-manifest.js";
import {
  generateLocalIdentity,
  deriveAddress,
  addressToDID,
  localKeySignIn,
  generateKey,
  keyToDID,
} from "../auth/local-key.js";
import { createCliReplicationConfig } from "../lib/replication-config.js";
import { theme } from "../output/theme.js";
import { refusing, type CreatedProfile } from "../auth/refused-approval.js";
import { createKeyOnlyProfile } from "./init.js";
import { bootstrapDelegatedSession, ensureAuthenticated, type DelegatedSessionBootstrap } from "../lib/sdk.js";
import { signInAgainHint, withSignInHint } from "../auth/session-expired.js";
import { delegationExpiredError, isActivationExpiry } from "../auth/delegation-expiry.js";
import { normalizePkhIdentifier } from "../lib/space.js";
import {
  appendLocalGrantArtifact,
  appendAdditionalDelegation,
  appendAdditionalDelegationIfUnexpired,
  appendAdditionalDelegations,
  appendPermissionRequestArtifact,
  createPermissionRequestArtifact,
  getLastPermissionRequestArtifact,
  getPermissionRequestArtifact,
  isCompatiblePermissionRequestArtifact,
  isPermissionRequestArtifact,
  appendGrantHistory,
  cliGrantRecord,
  compactPermission,
  loadAdditionalDelegations,
  loadManifestPermissions,
  manifestDeclaresSecrets,
  loadPermissionRequest,
  parseCapSpec,
  permissionsFromDelegation,
  readGrantHistory,
  resolvePermissionSpaces,
  storedAdditionalDelegation,
  type PermissionRequestArtifact,
} from "../lib/permissions.js";
import { approvalNotices } from "../lib/approval-notices.js";
import { broadSecretDecryptNotice } from "../lib/manifest-secret-hints.js";
import {
  APPS_AGENT_EXPIRY,
  APPS_AGENT_EXPIRY_DAYS,
  APPS_AGENT_PRESET,
  APPS_AGENT_SPACE,
  appsAgentPermissions,
  appsAgentScopeNotice,
  assertRequestFields,
  describeGrantScope,
  entriesForSigning,
  finalizeSigningEntries,
  resolveAppsAgentRequest,
} from "../lib/apps-agent-preset.js";
import { noteUnneededYes, UNNEEDED_YES_DESCRIPTION } from "../lib/yes-flag.js";
import { assertNodeSupportsNamedKeys, keyAbilitiesFor, namedKeysGrantIn, parseKeysPrefix, partialKeysGrantError, withVerifiedNamedKeys, type ProfileNamedKeys } from "../lib/named-keys.js";
import { buildReplicationLoginRequest, type ReplicationLoginOptions } from "../auth/replication-login.js";

/** The one function dependency used by owner OpenKey permission acquisition. */
export type OpenKeyAcquisition = typeof startAuthFlow;

/**
 * Prompt user to choose an auth method interactively.
 * Returns "local" for non-interactive (CI/headless) environments.
 */
async function promptAuthMethod(): Promise<AuthMethod> {
  if (!isInteractive()) {
    return "openkey";
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stderr,
  });

  return new Promise<AuthMethod>((resolve) => {
    process.stderr.write("\n" + theme.heading("Choose authentication method:") + "\n");
    process.stderr.write(`  ${theme.accent("1)")} OpenKey ${theme.muted("(browser-based, for interactive use)")}\n`);
    process.stderr.write(`  ${theme.accent("2)")} Local key ${theme.muted("(Ethereum private key, for agents/CI)")}\n\n`);

    rl.question("Enter choice [1]: ", (answer) => {
      rl.close();
      const trimmed = answer.trim();
      if (trimmed === "2" || trimmed.toLowerCase() === "local") {
        resolve("local");
      } else {
        resolve("openkey");
      }
    });
  });
}


/** A keep request is safe only when no flag-owned partition or durable gate can exist. */
async function hasGatedReplicaState(profile: ProfileConfig, name: string, replicationEnabled: boolean): Promise<boolean> {
  if (replicationEnabled || profile.replication !== undefined) return true;
  const root = profilePath(name);
  for (const path of [join(root, REPLICA_GATE_FILE), join(root, REPLICA_LOGOUT_PENDING_FILE), join(root, "replication")]) {
    try {
      await lstat(path);
      return true;
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") continue;
      throw new CLIError("INVALID_ARGUMENT",
        "Cannot prove this profile has no gated replica state; --keep-replicas refused without changing session or files.",
        ExitCode.USAGE_ERROR);
    }
  }
  return false;
}

/** A markerless logout is safe only when no on-disk replica root survives. */
async function existingReplicaRoots(profile: string): Promise<string[]> {
  const roots: string[] = [];
  for (const name of ["replicas", "replication"]) {
    try {
      await lstat(join(profilePath(profile), name));
      roots.push(name);
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return roots;
}

/**
 * Whether a plain logout of this profile keeps its key: a delegate-session profile with no replica gate, pending
 * logout or replica root to erase (TC-3434). Such a logout drops no key, so it needs no share-history check.
 */
async function logoutWillKeepKey(name: string): Promise<boolean> {
  if (!logoutKeepsKey(await ProfileManager.getProfile(name))) return false;
  for (const child of [REPLICA_GATE_FILE, REPLICA_LOGOUT_PENDING_FILE, "replicas", "replication"]) {
    try {
      await lstat(join(profilePath(name), child));
      return false;
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return true;
}

function displayLogoutInventory(approval: ProfileReplicaPreflight, discardLocalChanges: boolean): void {
  if (approval.unknownPaths.length === 0 && !discardLocalChanges) return;
  process.stderr.write(`Local replica paths requiring explicit discard approval: ${JSON.stringify({
    paths: approval.unknownPaths,
    unknownEntries: approval.unknownEntries,
    knownRoots: approval.knownRoots.map(({ path, dev, ino }) => ({ path, kind: "directory", dev, ino })),
    knownEntries: approval.knownEntries,
    missingDatabases: approval.missingDatabases.map((path) => ({ path, kind: "missing", dev: "", ino: "" })),
  })}\n`);
}

async function preflightLogout(
  purge: ProfileReplicaPurge, principal: string, discardLocalChanges: boolean,
): Promise<ProfileReplicaPreflight> {
  // The permissive pass is only an inventory, never deletion authority. Show
  // identities before the strict check or a marker/online request.
  const approval = await purge.preflightLogout({ principal, discardLocalChanges: true });
  displayLogoutInventory(approval, discardLocalChanges);
  if (!discardLocalChanges) await purge.preflightLogout({ principal });
  return approval;
}

/** Gate and deny-floor bytes and inodes plus the replica roots, read without interpreting them. */
async function logoutGateSnapshot(profile: string): Promise<string> {
  const files = await Promise.all([REPLICA_GATE_FILE, REPLICA_DENY_FLOOR_FILE].map(async (name) => {
    const path = join(profilePath(profile), name);
    try {
      const file = await lstat(path, { bigint: true });
      return { bytes: await readFile(path, "utf8"), dev: String(file.dev), ino: String(file.ino) };
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
      throw error;
    }
  }));
  return JSON.stringify({ files, roots: await existingReplicaRoots(profile) });
}

export interface PreparedRemoteLogout {
  readonly profile: ProfileConfig;
  readonly ownerDid: string;
  readonly sessionCid: string;
  readonly sessionSnapshot: string;
  readonly profileSnapshot: string;
  readonly inventorySnapshot: string;
  readonly gateSnapshot?: string;
  readonly token?: ProfileReplicaDeferredToken;
  readonly marker: ProfileReplicaLogoutPending | null;
  /** The inventory displayed before the online requests; another account's logout erases its legacy part. */
  readonly approval: ProfileReplicaPreflight;
  readonly node: TinyCloudNode;
}

interface CompletedOnlineLogout extends PreparedRemoteLogout {
  readonly plan: LogoutRevocationPlan;
}

/** Fsync the exact approved inventory, then deny local reads before any CID request. */
export async function prepareProfileRemoteLogout(
  ctx: CLIContext, expectedSessionCid?: string, discardLocalChanges = false,
): Promise<PreparedRemoteLogout> {
  const selected = await ProfileManager.withLock(ctx.profile, async () => {
    const profile = await ProfileManager.getProfile(ctx.profile);
    const session = await ProfileManager.getSession(ctx.profile);
    const ownerDid = session && "ownerDid" in session && typeof session.ownerDid === "string"
      ? session.ownerDid : undefined;
    const sessionCid = session && "delegationCid" in session && typeof session.delegationCid === "string"
      ? session.delegationCid : undefined;
    if (!session || !ownerDid || !sessionCid) {
      throw new CLIError("AUTH_REQUIRED", "Online revocation needs a stored owner session and delegation CID; no local files were deleted.", ExitCode.AUTH_REQUIRED);
    }
    if (expectedSessionCid !== undefined && sessionCid !== expectedSessionCid) {
      throw new CLIError("PROFILE_CHANGED_DURING_REVOKE",
        "The current sign-in session changed before node revocation; no replica denial or online request was attempted.",
        ExitCode.ERROR);
    }
    const purge = profilePurge(ctx.profile);
    const approval = await preflightLogout(purge, ownerDid, discardLocalChanges);
    const prepare = () => purge.prepareLogoutPending({
      principal: ownerDid, approval, discardLocalChanges, remotePending: true,
    });
    let marker = await prepare();
    let token: ProfileReplicaDeferredToken | undefined;
    if (marker?.v === 1) {
      // The v1 pre-remote fence is this marker's own deferred denial, bound to it by epoch.
      if (marker.deniedEpoch === undefined) {
        const denied = await purge.deny({ reason: "sign_out", principal: ownerDid }, { deferErase: true });
        if (denied.status !== "denied") {
          throw new CLIError("REPLICA_GATED",
            `Durable deferred denial failed (${denied.status}); no online revoke or local erase was attempted.`,
            ExitCode.ERROR);
        }
        marker = await prepare();
        if (marker?.v !== 1 || marker.deniedEpoch !== denied.lifecycleEpoch) {
          throw new CLIError("REPLICA_GATED",
            "The deferred denial was not recorded on the logout marker; no online revoke or local erase was attempted.",
            ExitCode.ERROR);
        }
        token = denied.resumeToken;
      } else {
        const current = await purge.deferredErase();
        if (!current || current.deniedEpoch !== marker.deniedEpoch || current.principalHash !== marker.principalHash) {
          throw new CLIError("REPLICA_GATED",
            "The pending revocation belongs to a different session; no online revoke or local erase was attempted.",
            ExitCode.ERROR);
        }
        token = current;
      }
    }
    return {
      profile, ownerDid, sessionCid,
      sessionSnapshot: JSON.stringify(session),
      profileSnapshot: JSON.stringify(profile),
      inventorySnapshot: await logoutInventorySnapshot(ctx.profile),
      marker, token, approval,
      ...(marker === null ? { gateSnapshot: await logoutGateSnapshot(ctx.profile) } : {}),
    };
  });
  if (selected.profile.authMethod !== "local" || !selected.profile.privateKey) {
    throw new CLIError("REVOCATION_AUTHORITY_UNAVAILABLE",
      "OpenKey owner CID revocation requires a verified signed revoke-control grant or wallet proof. No CID was revoked; session, key and replica files remain for retry, while local replica reads stay denied.",
      ExitCode.AUTH_REQUIRED, { hint: `This sign-in can't be revoked from the CLI yet. Revoke it at https://account.tinycloud.xyz/delegations. To sign out on this computer only, run \`${CLI_NAME} auth logout\`.` });
  }
  const signerDid = addressToDID(
    await deriveAddress(selected.profile.privateKey),
    selected.profile.chainId ?? DEFAULT_CHAIN_ID,
  );
  if (!principalDidEquals(signerDid, selected.ownerDid)) {
    throw new CLIError("REVOCATION_AUTHORITY_UNAVAILABLE",
      "The local owner key does not match the signed session owner. No CID was revoked; session, key and replica files remain for retry, while local replica reads stay denied.",
      ExitCode.AUTH_REQUIRED);
  }
  const node = await ensureAuthenticated(
    { ...ctx, replication: false },
    selected.marker
      ? { pendingRemoteLogout: { marker: selected.marker, ownerDid: selected.ownerDid, sessionCid: selected.sessionCid } }
      : undefined,
  );
  return { ...selected, node };
}

async function revokeForLogout(ctx: CLIContext, discardLocalChanges: boolean): Promise<CompletedOnlineLogout> {
  const selected = await prepareProfileRemoteLogout(ctx, undefined, discardLocalChanges);
  try {
    // No profile lock spans node requests; the durable marker denies local
    // reads. Revalidate the exact retained authority before each CID.
    const plan = await planLogoutRevocations({
      profileName: ctx.profile, profile: selected.profile,
      session: { ownerDid: selected.ownerDid, delegationCid: selected.sessionCid },
      host: ctx.host, node: selected.node,
    });
    for (const cid of plan.cids) {
      if (selected.marker) {
        await assertPendingRemoteLogoutSession(ctx.profile, {
          marker: selected.marker, ownerDid: selected.ownerDid, sessionCid: selected.sessionCid,
        });
      }
      const result = await selected.node.revokeDelegation(cid);
      if (!result.ok) {
        throw new CLIError("REVOCATION_FAILED",
          `Revocation failed for ${cid}: ${result.error.message}. Session, key, and replica files are retained for retry; local reads stay denied.`,
          ExitCode.ERROR, { cid, hint: `Retry \`${CLI_NAME} auth logout --revoke\` when the node is available.` });
      }
      if (result.data.cid !== cid || result.data.revoked !== true) {
        throw new CLIError("REVOCATION_FAILED",
          `Revocation failed for ${cid}: the node did not confirm that exact CID. Session, key, and replica files are retained for retry.`,
          ExitCode.ERROR, { cid });
      }
    }
    return { ...selected, plan };
  } catch (error) {
    if (error instanceof CLIError && (error.code === "REVOCATION_FAILED" || error.code === "REVOKE_INVENTORY_UNVERIFIED")) throw error;
    throw new CLIError("REVOCATION_FAILED",
      `Revocation failed before local logout: ${error instanceof Error ? error.message : String(error)}. Session, key, and replica files are retained for retry; local reads stay denied.`,
      ExitCode.ERROR, { hint: `Retry \`${CLI_NAME} auth logout --revoke\` when online authority is available.` });
  }
}
/** Complete the same durable local logout after plain logout or an exact-CID node receipt. */
export async function finishProfileLogout(
  ctx: CLIContext,
  options: { keepReplicas?: boolean; discardLocalChanges?: boolean; approveInventory?: string; online?: PreparedRemoteLogout; expectedSessionCid?: string } = {},
): Promise<string[]> {
  const { online } = options;
  let replicasRemoved: string[] = [];
  let cleanupError: unknown;
  await ProfileManager.withLock(ctx.profile, async () => {
    // Refuse a profile that does not exist rather than report it logged out.
    const profile = await ProfileManager.getProfile(ctx.profile);
    if (options.keepReplicas && await hasGatedReplicaState(profile, ctx.profile, ctx.replication)) {
      throw new CLIError("INVALID_ARGUMENT",
        "--keep-replicas is only available for legacy-only profiles without a replica gate or flag-owned state. Run plain `auth logout` to deny and erase local replicas.",
        ExitCode.USAGE_ERROR);
    }
    const session = await ProfileManager.getSession(ctx.profile);
    if (options.expectedSessionCid !== undefined &&
        (!session || !("delegationCid" in session) || session.delegationCid !== options.expectedSessionCid)) {
      throw new CLIError("PROFILE_CHANGED_DURING_REVOKE",
        "The signed-in session changed during node revocation; the new local session and replica files were not erased.",
        ExitCode.ERROR);
    }
    const sessionOwner = session && "ownerDid" in session && typeof session.ownerDid === "string"
      ? session.ownerDid : undefined;
    const principal = sessionOwner ?? profile.ownerDid ?? profile.did;
    const purge = profilePurge(ctx.profile);
    if (online) {
      // A gate removed or rolled back behind its deny floor refuses to read; that is a change too.
      let gateRefusal = "";
      let tokenUnchanged: boolean;
      try {
        if (online.marker === null) {
          // No marker (nothing of ours to fence, or another account's gate): every gate,
          // floor and replica root must be exactly as before the online requests.
          tokenUnchanged = online.gateSnapshot === await logoutGateSnapshot(ctx.profile);
        } else {
          const currentToken = await purge.deferredErase();
          tokenUnchanged = online.token
            ? currentToken?.deniedEpoch === online.token.deniedEpoch &&
              currentToken.principalHash === online.token.principalHash
            : currentToken === null;
        }
      } catch (error) {
        if (!isReplicaError(error, ReplicaErrorCode.GATED)) throw error;
        tokenUnchanged = false;
        gateRefusal = ` ${error.message}`;
      }
      if (!session || JSON.stringify(session) !== online.sessionSnapshot ||
          JSON.stringify(profile) !== online.profileSnapshot ||
          await logoutInventorySnapshot(ctx.profile) !== online.inventorySnapshot ||
          !tokenUnchanged) {
        throw new CLIError("PROFILE_CHANGED_DURING_REVOKE",
          `The profile session, stored grants, or denied gate changed during online revocation; the new session and local files were not erased.${gateRefusal}`,
          ExitCode.ERROR);
      }
    }
    try {
      if (options.keepReplicas) {
        // Only legacy-only profiles reach this branch; the signed-out
        // fence makes retained files inaccessible after credential shred.
        await clearProfileCredentials(ctx.profile, true);
      } else {
        const roots = await existingReplicaRoots(ctx.profile);
        // A successful exact-CID receipt first durably releases the remote
        // hold; a changed local inventory then fails during recovery AFTER
        // credential shred, leaving the marker for explicit reapproval.
        let marker: ProfileReplicaLogoutPending | null;
        let approval: ProfileReplicaPreflight | undefined;
        if (online) {
          approval = online.approval;
          marker = online.marker ? await purge.completeRemoteLogout({ principal }) : null;
        } else {
          let pendingMarker: ProfileReplicaLogoutPending | null = null;
          let remotePending = false;
          try {
            const pending = JSON.parse(await readFile(
              join(profilePath(ctx.profile), REPLICA_LOGOUT_PENDING_FILE), "utf8",
            )) as ProfileReplicaLogoutPending;
            pendingMarker = pending;
            remotePending = pending.remotePending === true;
          } catch (error) {
            if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
              // No durable logout was started.
            } else {
              throw new CLIError("REPLICA_GATED",
                "The durable replica logout marker is unreadable; credentials and replica files remain for recovery.",
                ExitCode.ERROR);
            }
          }
          // Plain retries of a remote-abandoned marker whose credentials
          // survived are rechecked against the approved inventory before
          // recovery shreds them; other plain retries recover below.
          if (pendingMarker?.remoteAbandoned === true && !remotePending &&
              profile.authSignedOut !== true && options.approveInventory === undefined) {
            // A crash after the plain override leaves credentials intact. Recheck
            // the complete approved inventory before the facade's guarded
            // owner/version validation and credential shred.
            const approval = await preflightLogout(purge, principal, pendingMarker.discardLocalChanges === true);
            if (JSON.stringify(pendingMarker.approvedUnknown) !== JSON.stringify(approval.unknownEntries) ||
                JSON.stringify(pendingMarker.knownRoots) !== JSON.stringify(approval.knownRoots) ||
                JSON.stringify(pendingMarker.knownEntries) !== JSON.stringify(approval.knownEntries) ||
                JSON.stringify(pendingMarker.missingDatabases) !== JSON.stringify(approval.missingDatabases)) {
              throw new CLIError("REPLICA_GATED",
                "Replica inventory changed after plain logout was committed; credentials and files remain, and the durable marker still denies local reads.",
                ExitCode.ERROR);
            }
            marker = pendingMarker;
          } else if (pendingMarker && !remotePending &&
              options.approveInventory === undefined && options.discardLocalChanges !== true) {
            // A committed local marker is the durable approval whether or not
            // credential shred finished; strict preflight would mistake our own
            // denied gate for orphaned data. Intended, as in startup recovery:
            // recovery shreds credentials BEFORE its inventory check, so a
            // changed inventory exits REPLICA_PURGE_FAILED signed out, with the
            // marker still denying reads (CONTRACT §2), pending explicit
            // reapproval. The remoteAbandoned branch above differs: it rechecks
            // inventory first and keeps credentials on a mismatch.
            if (session) assertPendingLogoutOwner(ctx.profile, pendingMarker.principalDigest, principal);
            marker = pendingMarker;
          } else {
            // A changed pending inventory must issue its two-command challenge
            // before an unapproved unknown path triggers the ordinary preflight
            // refusal. The facade still refuses any deletion without consent.
            approval = await preflightLogout(
              purge, principal, remotePending || options.discardLocalChanges === true,
            );
            if (options.approveInventory !== undefined && !remotePending) {
              throw new CLIError("INVALID_ARGUMENT",
                "--approve-inventory requires a pending remote logout with changed local files.",
                ExitCode.USAGE_ERROR);
            }
            if (remotePending) {
              try {
                marker = options.approveInventory !== undefined
                  ? await purge.approveChangedPlainLogout({
                      principal, approval, discardLocalChanges: true,
                      inventoryApprovalToken: options.approveInventory,
                    })
                  : await purge.abandonRemoteLogout({
                      principal, approval, discardLocalChanges: options.discardLocalChanges === true,
                    });
              } catch (error) {
                if (error instanceof Error && "inventoryApprovalToken" in error &&
                    "inventoryApprovalEntries" in error && Array.isArray(error.inventoryApprovalEntries)) {
                  // These entries are the locked snapshot hashed into the SDK's
                  // challenge, not the earlier read-only CLI preflight.
                  process.stderr.write(`Inventory approval entries: ${JSON.stringify(
                    error.inventoryApprovalEntries as ProfileReplicaApprovalEntry[],
                  )}\n`);
                  throw new CLIError("REPLICA_GATED", error.message, ExitCode.ERROR);
                }
                throw error;
              }
            } else {
              try {
                marker = pendingMarker && profile.authSignedOut === true && options.discardLocalChanges
                  ? await purge.reapproveLogoutPending({ principal, approval })
                  : await purge.prepareLogoutPending({
                      principal, approval, discardLocalChanges: options.discardLocalChanges === true,
                    });
              } catch (error) {
                if (pendingMarker?.v === 2 && typeof error === "object" && error !== null &&
                    "code" in error && error.code === "REPLICA_GATED" &&
                    "gate" in error && error.gate === "gate_unavailable") {
                  const gatePath = join(namedProfilePath(ctx.profile), REPLICA_GATE_FILE);
                  throw new CLIError("REPLICA_GATED",
                    `A damaged lock file from an interrupted logout; move it aside and re-run \`tc auth logout\`: ${gatePath}. ` +
                    "Inspect it first to ensure it is not a valid replacement. " +
                    (profile.authSignedOut === true
                      ? "The profile is already signed out; credentials remain removed, while replica data and the marker stay intact."
                      : "Credentials and data stay intact; the marker remains and cleanup did not proceed."),
                    ExitCode.ERROR);
                }
                throw error;
              }
            }
          }
        }
        if (marker) {
          const legacyRemoved: string[] = [];
          const report = await purge.recoverLogoutPending({
            signal: new AbortController().signal,
            clearCredentials: () => clearProfileCredentials(ctx.profile),
            eraseLegacyReplicas: async (inventory) => {
              legacyRemoved.push(...await eraseApprovedLegacyReplicas(ctx.profile, inventory));
            },
          });
          refuseRestoredGate(report);
          if (report.failed.length || report.remaining) {
            const signedOut = (await ProfileManager.getProfile(ctx.profile)).authSignedOut === true;
            throw new CLIError("REPLICA_PURGE_FAILED",
              `Cleanup incomplete (${report.failed.map(({ code }) => code).join(", ") || `${report.remaining} intents remaining`}); ` +
              (signedOut
                ? "the profile is signed out and the durable marker denies local reads. Re-run `auth logout --discard-local-changes` to review any changed paths and finish cleanup without repeating node revocation."
                : "the durable marker denies local reads; credentials remain for retry. Re-run `auth logout` after fixing the failure."),
              ExitCode.ERROR, { failed: report.failed, remaining: report.remaining });
          }
          replicasRemoved = marker.v === 2 ? roots : [...legacyRemoved, ...report.erased];
        } else if (profile.legacyReplicaCleanup === true || await gateHeldByAnotherAccount(ctx.profile, principal)) {
          // "Logout by another account": no marker, and the active account's gate, floor,
          // partitions and pending state are untouched. The signed-out flag commits first,
          // then both credential files go, then the profile's legacy mirror.
          await clearProfileCredentials(ctx.profile, true, true);
          replicasRemoved = await finishLegacyReplicaCleanup(
            ctx.profile, approval, options.discardLocalChanges === true,
          );
        } else {
          const gate = await readGateSnapshot(profilePath(ctx.profile));
          if (roots.length || (gate && (gate.principalHash !== null || gate.intents.length))) {
            throw new CLIError("REPLICA_GATED",
              "Replica files or pending intents survived without a durable logout marker; credentials remain for retry.",
              ExitCode.ERROR);
          }
          await clearProfileCredentials(ctx.profile, true, false, logoutKeepsKey(profile));
        }
      }
    } catch (error) {
      cleanupError = error instanceof Error && "code" in error && error.code === "REPLICA_GATED"
        ? new CLIError("REPLICA_GATED", error.message, ExitCode.ERROR)
        : error;
    }
  });
  if (cleanupError) throw cleanupError;
  return replicasRemoved;
}

export async function runAuthLogin(options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        const renew = readRenewOption(options, cmd);
        if (options.device && options.paste) {
          throw new CLIError("INVALID_ARGUMENT", "--device and --paste are mutually exclusive.", ExitCode.USAGE_ERROR);
        }
        const explicitRenew = renew === true || typeof renew === "number";
        if (explicitRenew && (options.device || options.method === "local")) {
          throw new CLIError("INVALID_ARGUMENT", "--renew needs OpenKey sign-in through an approval link: it can't be used with --device or --method local.", ExitCode.USAGE_ERROR);
        }
        const scoped = options.device || options.manifest || options.expiry || options.owner;
        if (scoped && options.method === "local") {
          throw new CLIError("INVALID_ARGUMENT", "--device, --manifest, --expiry and --owner require OpenKey login.", ExitCode.USAGE_ERROR);
        }
        if (options.device && !options.manifest) {
          throw new CLIError(
            "MANIFEST_REQUIRED",
            `Device login requests an explicit scope. Pass --manifest FILE, or --manifest ${SHARE_PUBLISHING_MANIFEST_REF} for Share publishing.`,
            ExitCode.USAGE_ERROR,
          );
        }
        if (options.keys !== undefined && (options.device || options.manifest)) {
          throw new CLIError("INVALID_ARGUMENT", "`--keys` can't be used with `--device` or `--manifest`.", ExitCode.USAGE_ERROR);
        }
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
        await recoverPendingLogout(ctx.profile);
        const owner = options.owner === undefined ? undefined : canonicalOwnerDid(options.owner);
        // Leave the `secrets` block out so a short secret grant never shortens the whole sign-in (TC-4600).
        const permissions = options.manifest
          ? await loadManifestPermissions(options.manifest, ctx.profile, { allowLogicalSpaces: true, ownerDid: owner, device: options.device === true, secrets: "exclude" })
          : undefined;
        if (options.manifest && await manifestDeclaresSecrets(options.manifest)) {
          process.stderr.write("Sign-in skips the secrets field. To read a secret at sign-in, request explicit vault reads and decrypt on each secret's own key.\n");
        }
        if (permissions !== undefined) {
          const notice = broadSecretDecryptNotice(permissions);
          if (notice !== undefined) process.stderr.write(`${notice}\n`);
        }
        const profileConfig = await ProfileManager.getProfile(ctx.profile).catch((error: unknown) => {
          if (error instanceof CLIError && error.code === "PROFILE_NOT_FOUND") return undefined;
          throw error;
        });
        const replicationOptions: ReplicationLoginOptions = {
          prefixes: options.replicationPrefix ?? profileConfig?.replication?.prefixes ?? [],
          ...(options.replicationAllowSecrets === true || profileConfig?.replication?.allowSecrets === true ? { allowSecrets: true } : {}),
          ...(owner === undefined ? {} : { ownerDid: owner }),
        };
        const loginPermissions = permissions === undefined
          ? undefined
          : buildReplicationLoginRequest(permissions, {
            ...replicationOptions,
            ownerOpenKey: options.device !== true && resolveProfilePosture(profileConfig ?? {}) === "owner-openkey",
          });

        // Only an explicit --host becomes the profile's host; TC_HOST and a
        // discovered local node stay one-off.
        const persistHost = globalOpts.host !== undefined;

        if (options.device) {
          // When the owner's signed location record lists the space, sign in to one of its nodes.
          const nodeOrigin = await resolveDeviceNodeOrigin({
            host: ctx.host,
            explicitHost: persistHost,
            permissions: loginPermissions!,
            ownerDid: owner ?? profileConfig?.ownerDid,
            registry: {
              registryUrl: ctx.tinycloudRegistryUrl,
              cacheStore: createProfileRegistryCacheStore(ctx.profile),
              sequenceStore: createProfileRegistrySequenceStore(ctx.profile),
              verdictCache: cliRegistryVerdictCache,
              onRegistryFallback: recordRegistryFallbackWarning,
            },
          });
          const { profile, result } = await loginWithDeviceAuthorization({
            profileName: ctx.profile,
            nodeOrigin,
            shareOrigin: DEFAULT_SHARE_ORIGIN,
            permissions: loginPermissions!,
            ...(options.expiry === undefined ? {} : { expiry: parseRequestedExpiry(parseExpiryOption(options.expiry)!) }),
            expectedOwner: owner,
            replaceSession: options.replaceSession === true,
            persistHost,
          });
          await persistReplicationLogin(ctx.profile, replicationOptions);
          if (replicationOptions.allowSecrets) writeReplicationSecretsWarning();
          reportDeclined(result.declined);
          // OpenKey hosts the space after the approval: wait for it before the first storage call can fail.
          await ensureSpaceSetup({ profile: ctx.profile, host: nodeOrigin }, result.session, result.session.permissions);
          outputJson({
            authenticated: true,
            profile: ctx.profile,
            did: profile.did,
            ownerDid: result.ownerDid,
            spaceId: result.spaceId,
            host: nodeOrigin,
            authMethod: "openkey",
            mode: "device",
            scoped: true,
            permissions: result.approved,
            declined: result.declined,
            expiresAt: result.expiresAt,
          });
          return;
        }

        // Determine auth method
        let method: AuthMethod;
        if (options.method) {
          if (options.method !== "local" && options.method !== "openkey") {
            throw new CLIError(
              "INVALID_METHOD",
              `Invalid auth method "${options.method}". Use "local" or "openkey".`,
              ExitCode.USAGE_ERROR,
            );
          }
          method = options.method;
        } else if (options.keys !== undefined) {
          method = (profileConfig?.authMethod === "openkey" || options.paste || options.owner) ? "openkey" : "local";
        } else {
          method = scoped || explicitRenew ? "openkey" : await promptAuthMethod();
        }
        if (method === "local" && explicitRenew) {
          throw new CLIError("INVALID_ARGUMENT", "--renew needs OpenKey sign-in through an approval link: it can't be used with --method local.", ExitCode.USAGE_ERROR);
        }
        if (method === "openkey" && (options.keys !== undefined || replicationOptions.prefixes.length > 0) &&
          !options.paste && options.popup !== false && !process.stdin.isTTY && !process.stderr.isTTY) {
          throw new CLIError(
            "INTERACTIVE_LOGIN_REQUIRED",
            "Browser login needs a visible approval URL and would wait silently here. Use `--paste` to print the URL and provide the owner's code on stdin.",
            ExitCode.USAGE_ERROR,
          );
        }

        if (method === "local") {
          buildReplicationLoginRequest(undefined, replicationOptions);
          await handleLocalAuth(ctx.profile, ctx.host, { replication: replicationOptions, keys: options.keys });
          await persistReplicationLogin(ctx.profile, replicationOptions);
          if (replicationOptions.allowSecrets) writeReplicationSecretsWarning();
        } else {
          // A missing profile gets a key-only profile first, as `onboard` does:
          // only a local key is generated, and nothing is granted until the
          // owner approves. Only an explicit --host is saved on it.
          // The check and the create share one lock, so two logins cannot both create it.
          const created = await ProfileManager.withLock(ctx.profile, async () => {
            if (await ProfileManager.profileExists(ctx.profile)) return undefined;
            return createKeyOnlyProfile(ctx.profile, globalOpts.host ?? DEFAULT_HOST);
          });
          if (created) process.stderr.write(`Created profile "${ctx.profile}"\n`);
          const preparedCommitted = await handleOpenKeyAuth(ctx.profile, ctx.host, {
            paste: options.paste,
            noPopup: options.popup === false,
            permissions: loginPermissions,
            replication: replicationOptions,
            expiry: parseExpiryOption(options.expiry) ?? (options.manifest === undefined ? undefined
              : defaultManifestLoginExpiry(options.manifest, loginPermissions !== undefined && withoutDefaultRenewal(loginPermissions))),
            expectedOwner: owner,
            replaceSession: options.replaceSession === true,
            persistHost,
            force: options.force === true,
            keys: options.keys,
            ...(renew === undefined ? {} : { renew }),
            ...(created === undefined ? {} : { createdProfile: { previousDefaultProfile: created.previousDefaultProfile } }),
          });
          if (!preparedCommitted) await persistReplicationLogin(ctx.profile, replicationOptions);
          if (replicationOptions.allowSecrets) writeReplicationSecretsWarning();
        }
      } catch (error) {
        return handleError(error);
      }
}

export async function runAuthLogout(options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
        if (options.revoke && options.keepReplicas) {
          throw new CLIError("INVALID_ARGUMENT", "--revoke cannot be combined with --keep-replicas.", ExitCode.USAGE_ERROR);
        }
        if (options.discardLocalChanges && options.keepReplicas) {
          throw new CLIError("INVALID_ARGUMENT",
            "--discard-local-changes cannot be combined with --keep-replicas.", ExitCode.USAGE_ERROR);
        }
        if (options.approveInventory !== undefined && !options.discardLocalChanges) {
          throw new CLIError("INVALID_ARGUMENT",
            "--approve-inventory requires --discard-local-changes.", ExitCode.USAGE_ERROR);
        }
        if (options.approveInventory !== undefined && (options.revoke || options.keepReplicas)) {
          throw new CLIError("INVALID_ARGUMENT",
            "--approve-inventory only applies to a separate plain logout after a refused pending remote revocation.",
            ExitCode.USAGE_ERROR);
        }
        // --keep-replicas always deletes the key (legacy replicas stay fenced only by the shred), so it is checked.
        if (!options.revoke && !options.force && (options.keepReplicas || !await logoutWillKeepKey(ctx.profile))) {
          await assertShareHistoryAllowsKeyDrop(ctx.profile, "logout");
        }
        const online = options.revoke ? await revokeForLogout(ctx, options.discardLocalChanges === true) : undefined;
        const replicasRemoved = await finishProfileLogout(ctx, {
          keepReplicas: options.keepReplicas,
          discardLocalChanges: options.discardLocalChanges,
          approveInventory: options.approveInventory,
          online,
        });
        const keyKept = await ProfileManager.getStoredKey(ctx.profile) !== null;
        outputJson({
          profile: ctx.profile,
          authenticated: false,
          keyKept,
          message: keyKept
            ? "Signed out. The key is kept, so a new grant can be imported for it. Grants already made for this key stay valid until they expire unless the owner revokes them."
            : "Signed out. The key was deleted; the next sign-in creates a new one.",
          replicasRemoved,
          replicasKept: options.keepReplicas === true,
          warning: online
            ? `The node confirmed revocation of the listed CIDs before local logout. Files you already shared stay available until each share expires or you revoke it (\`${CLI_NAME} share revoke <id>\`).`
            : options.keepReplicas
              ? "Legacy replica files remain on disk; this local logout clears the session but does not revoke node grants. Purge the files before a future sign-in if they must not be reused."
              : `Logout is local; delegations and grants on the node stay valid until they expire. Use \`${CLI_NAME} delegation revoke <cid>\` to end access now.`,
          ...(online === undefined ? {} : {
            revokedCids: online.plan.cids,
            revocationExcluded: online.plan.excluded,
          }),
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runAuthRotate(options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        const renew = readRenewOption(options, cmd);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
        await rotateAuthKey(ctx.profile, ctx.host, {
          paste: options.paste,
          noPopup: options.popup === false,
          force: options.force === true,
          ...(renew === undefined ? {} : { renew }),
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runAuthStatus(_options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
        await recoverPendingLogout(ctx.profile);

        const hasKey = await ProfileManager.getKey(ctx.profile);
        const session = await ProfileManager.getSession(ctx.profile) as Record<string, unknown> | null;
        let profile;
        try {
          profile = await ProfileManager.getProfile(ctx.profile);
        } catch {
          profile = null;
        }
        const posture = profile ? resolveProfilePosture(profile) : null;
        const operatorType = profile ? resolveProfileOperatorType(profile) : null;

        const { state: sessionState, expiresAt } = storedSessionState(session, profile);
        const authenticated = sessionStateIsUsable(sessionState);

        if (shouldOutputJson()) {
          outputJson({
            authenticated,
            session: { state: sessionState, expiresAt },
            did: profile?.did ?? null,
            sessionDid: profile?.sessionDid ?? null,
            ownerDid: profile?.ownerDid ?? null,
            ownerKeyPrimary: profile?.ownerKeyPrimary ?? null,
            spaceId: profile?.spaceId ?? null,
            host: ctx.host,
            profile: ctx.profile,
            hasKey: hasKey !== null,
            authMethod: profile?.authMethod ?? null,
            posture,
            operatorType,
            address: profile?.address ?? null,
          });
        } else {
          process.stdout.write(theme.heading("Authentication Status") + "\n");
          process.stdout.write(formatField("Profile", ctx.profile) + "\n");
          process.stdout.write(formatField("Authenticated", authenticated) + "\n");
          process.stdout.write(formatField("Session", describeSession(sessionState, expiresAt)) + "\n");
          process.stdout.write(formatField("Auth Method", profile?.authMethod ?? null) + "\n");
          process.stdout.write(formatField("Posture", posture) + "\n");
          process.stdout.write(formatField("Operator", operatorType) + "\n");
          process.stdout.write(formatField("Host", ctx.host) + "\n");
          process.stdout.write(formatField("DID", profile?.did ?? null) + "\n");
          process.stdout.write(formatField("Session DID", profile?.sessionDid ?? null) + "\n");
          process.stdout.write(formatField("Owner DID", profile?.ownerDid ?? null) + "\n");
          process.stdout.write(formatField("Primary Key", profile?.ownerKeyPrimary ?? "unknown") + "\n");
          process.stdout.write(formatField("Address", profile?.address ?? null) + "\n");
          process.stdout.write(formatField("Space ID", profile?.spaceId ?? null) + "\n");
          process.stdout.write(formatField("Has Key", hasKey !== null) + "\n");
          if (sessionState === "expired" || sessionState === "unverified") {
            process.stdout.write(`\n${signInAgainHint(ctx.profile, posture ?? undefined)}\n`);
          }
        }
      } catch (error) {
        return handleError(error);
      }
}

export async function runAuthRequest(options: Record<string, any>, cmd: Command, secret?: {
  context: CLIContext;
  owner: string;
  requested: PermissionEntry[];
  presentUrl(approvalUrl: string, agent: string): string;
  beforeCreate(host: string): Promise<void>;
  saveOnly(): Promise<void>;
  reportAccess(node: TinyCloudNode, grant: {
    changed: boolean;
    added: PermissionEntry[];
    missing?: PermissionEntry[];
    delegationCid?: string;
    delegationCids?: string[];
    expiry?: string;
  }): Promise<void>;
  open: boolean;
  coordinatePending?: boolean;
  startedAtMs?: number;
}): Promise<void> {
      let present: ((url: string) => string) | undefined;
      let createdUrl: string | undefined;
      let openedBrowser = false;
      try {
        const coordinatePending = secret?.coordinatePending === true;
        const startedAtMs = coordinatePending ? (secret.startedAtMs ?? currentCommandEntryMs() ?? Date.now()) : undefined;
        const renew = readRenewOption(options, cmd);
        noteUnneededYes(options.yes);
        if (options.secretsOnly && !options.manifest) {
          throw new CLIError("INVALID_ARGUMENT", "--secrets-only requires --manifest.", ExitCode.USAGE_ERROR);
        }
        const explicitRenew = renew === true || typeof renew === "number";
        if (explicitRenew && (!options.grant || options.device === true)) {
          throw new CLIError("INVALID_ARGUMENT", "--renew requires --grant through an OpenKey approval link: it can't be used with --device.", ExitCode.USAGE_ERROR);
        }
        // Refused before anything is contacted. Only an OpenKey approval request link can be left and resumed: a pasted
        // code and a device authorization are not saved requests, and without --grant nothing is approved.
        if (options.timeout !== undefined && (!options.grant || options.paste === true || options.device === true)) {
          throw new CLIError("INVALID_ARGUMENT", "--timeout requires --grant and cannot be combined with --paste or --device: only the approval request link can be left and resumed.", ExitCode.USAGE_ERROR);
        }
        const deadlineMs = options.timeout === undefined ? undefined : Date.now() + parseApprovalTimeout(options.timeout);
        // Without --grant, the request records the host it is for and no session is restored.
        const ctx = secret?.context ?? await ProfileManager.resolveContext(cmd.optsWithGlobals(), options.grant ? {} : { storedSession: "unused" });
        const initialSnapshot = options.grant ? await readProfileSnapshot(ctx.profile) : undefined;
        const profile = initialSnapshot?.profile ?? await ProfileManager.getProfile(ctx.profile);
        if (options.paste && (!options.grant || options.device || resolveProfilePosture(profile) !== "owner-openkey")) {
          throw new CLIError("INVALID_ARGUMENT", "--paste requires --grant on an OpenKey owner profile and cannot be combined with --device.", ExitCode.USAGE_ERROR);
        }
        if (options.device && (!options.grant || resolveProfilePosture(profile) !== "owner-openkey")) {
          throw new CLIError("INVALID_ARGUMENT", "--device requires --grant on an OpenKey owner profile.", ExitCode.USAGE_ERROR);
        }
        if (options.fresh && (!options.grant || resolveProfilePosture(profile) !== "owner-openkey")) {
          throw new CLIError("INVALID_ARGUMENT", "--fresh requires --grant on an OpenKey owner profile: it asks the owner for a new approval although the current grants already cover the request.", ExitCode.USAGE_ERROR);
        }
        if (explicitRenew && resolveProfilePosture(profile) !== "owner-openkey") {
          throw new CLIError("INVALID_ARGUMENT", "--renew requires --grant through an OpenKey approval link on an OpenKey owner profile.", ExitCode.USAGE_ERROR);
        }
        const preset = resolveAppsAgentRequest(options);
        const resolutionOptions = { allowLogicalSpaces: true };
        const requested = secret?.requested ?? (preset === undefined
          ? await collectRequestedPermissions(options, ctx.profile, resolutionOptions)
          : await resolvePermissionSpaces(appsAgentPermissions(preset.mode, preset.appIds), ctx.profile, resolutionOptions));
        const notice = broadSecretDecryptNotice(requested);
        if (notice !== undefined) process.stderr.write(`${notice}\n`);
        // Secrets (TC-4600): 1h unless --expiry names longer, at most the 7-day secret grant cap. Any encryption entry
        // (`sensitive`) keeps renewal off by default and short, and is never standing access.
        const sensitive = renewalIsSensitive(requested);
        const secrets = reachesSecrets(requested);
        const expiryOption = preset === undefined
          ? parseExpiryOption(options.expiry) ?? (secrets && options.grant ? SECRET_GRANT_DEFAULT_EXPIRY : undefined)
          : APPS_AGENT_EXPIRY;
        if (secrets && expiryOption !== undefined && parseRequestedExpiry(expiryOption).durationMs > SECRET_KEY_GRANT_MAX_MS) {
          throw new CLIError("INVALID_EXPIRY", `A grant of encryption or secrets permissions lasts at most ${SECRET_KEY_GRANT_MAX_MS / 86_400_000} days (7d); renew it with --renew instead.`, ExitCode.USAGE_ERROR);
        }
        // Off unless named; a lease beside encryption or secrets is at most 30 days.
        const renewalLeaseSeconds = !explicitRenew
          ? undefined
          : renewalLeaseFor(renewalChoiceFor(renew, requested), grantLifetimeSeconds(expiryOption === undefined ? undefined : openKeyExpiryParam(parseRequestedExpiry(expiryOption))));
        // Before any approval link is printed: the plain-words scope of the grant.
        if (preset !== undefined) process.stderr.write(`\n${appsAgentScopeNotice(preset.mode, preset.appIds)}\n\n`);

        if (requested.length === 0) {
          throw new CLIError(
            "NO_CAPS_REQUESTED",
            "Provide at least one --cap, --permission, or --manifest.",
            ExitCode.USAGE_ERROR,
          );
        }

        if (!options.grant) {
          const artifact = createPermissionRequestArtifact({
            profileName: ctx.profile,
            profile,
            host: ctx.host,
            requested,
            requestedExpiry: expiryOption,
          });
          await appendPermissionRequestArtifact(ctx.profile, artifact);
          await emitPermissionRequestArtifact(artifact, options.emit);
          return;
        }

        
        const session = initialSnapshot ? initialSnapshot.session : await ProfileManager.getSession(ctx.profile);
        const key = initialSnapshot ? initialSnapshot.key : await ProfileManager.getKey(ctx.profile);
        // A signed-out profile keeps its key, but only a sign-in may use it again.
        const keyOnlyOpenKey = !session && profile.authMethod !== "local" && key !== null && profile.authSignedOut !== true && !options.device;
        if (profile.authMethod === "openkey" || options.device || keyOnlyOpenKey) assertNoCaveatLimits(requested);
        const ackOptions = { coordinatePending, deadlineMs };
        // Recover a durable approval ACK before the permissions fast path can return.
        await completeApprovalResult(ctx.profile, undefined, ackOptions);
        let node: TinyCloudNode | undefined;
        if (!keyOnlyOpenKey) node = await ensureAuthenticated(ctx);
        // Listed beside the new grant at the end. Read before the approval: nothing here changes or removes an old grant.
        const existing = options.fresh ? storedGrantsCovering(await loadAdditionalDelegations(ctx.profile), requested, profile.ownerDid) : [];

        // Fast path: master's grantRuntimePermissions / hasRuntimePermissions
        // already does the diff against the live session + existing runtime
        // grants; no need to compute it ourselves.
        // --fresh skips it: the owner asked for a new approval although the current grants already cover the request.
        if (!options.fresh && node?.hasRuntimePermissions(requested)) {
          const grant = { changed: false, missing: [], added: [] };
          if (secret) return await secret.reportAccess(node, grant);
          outputJson(grant);
          return;
        }

        if (profile.authMethod === "openkey" || options.device || keyOnlyOpenKey) {
          if (!key) {
            throw new CLIError("NO_KEY", `No key found for profile "${ctx.profile}". Run \`${CLI_NAME} --profile ${ctx.profile} auth rotate\` to create a new key and sign in.`, ExitCode.AUTH_REQUIRED);
          }
          const openkeyHost = resolveOpenKeyHost(profile);
          const grants: StagedOpenKeyGrant[] = [];
          const expiryCap = expiryOption === undefined ? undefined : parseRequestedExpiry(expiryOption);
          // An agent preset keeps the 7-day agent policy (a product ruling): its link does not opt in, so the user can
          // shorten the proposed lifetime but not extend it. Custom --cap/--permission/--manifest grants opt in. With
          // --renew, --paste is the signed approval request (collected by code), which keeps the --expiry ceiling.
          const grantLinkOptsIn = options.paste === true && preset === undefined && renewalLeaseSeconds === undefined;
          const expectedOwner = secret?.owner ?? pinnedOwner(profile);
          if (secret) {
            const agent = keyToDID(key).split("#", 1)[0]!;
            present = (url) => secret.presentUrl(url, agent);
          }
          const proof: PortableGrantProof = {
            key,
            sessionDid: profile.sessionDid ?? profile.did,
            expectedOwner,
            ownerProfile: ownerProfileFor(ctx.profile, profile),
            expiry: expiryCap,
            // Only a plain paste link for a custom grant opts in; the device and approval-request paths, and the agent
            // preset, keep the --expiry ceiling.
            ...(grantLinkOptsIn ? { expiryChangeable: true } : {}),
          };
          const declined: PermissionEntry[] = [];
          const grantRenewals = new Map<PortableDelegation, ReturnType<typeof approvalRenewalOf>>();
          const uncommittedGrants: StagedOpenKeyGrant[] = [];
          const groups = groupPermissionsBySpace(requested);
          const eagerCommit = coordinatePending && groups.length === 1;
          // OpenKey signs one space per approval; say so before the prompts stall a user at the second.
          const notices = approvalNotices(groups);
          if (notices) process.stderr.write(`${notices.intro}\n`);
          const expectedKeyDid = keyToDID(key);
          for (const [index, group] of groups.entries()) {
            if (notices) process.stderr.write(`${notices.prompts[index]}\n`);
            const request = grantRequestPermissions(group, profile.spaceId ?? profile.spaceName);
            const checkAlreadySatisfied = async (): Promise<boolean> => {
              if (options.fresh) return false;
              const fresh = await readProfileSnapshot(ctx.profile);
              if (!fresh.profile || fresh.profile.authSignedOut === true) return false;
              if (!fresh.session || !fresh.key || keyToDID(fresh.key) !== expectedKeyDid) return false;
              const refreshed = await ensureAuthenticated(ctx);
              if (refreshed.hasRuntimePermissions(request)) {
                node = refreshed;
                return true;
              }
              return false;
            };
            let committedInCoordination = false;
            let satisfiedInCoordination = false;
            let coordinatedGrant: StagedOpenKeyGrant | undefined;
            let activeSeen: { result?: object } | undefined;
            let deferredBootstrapSession: Record<string, unknown> | undefined;
            const commitCollectedGrant = async (delegationData: Record<string, unknown>): Promise<void> => {
              if (activeSeen) activeSeen.result = delegationData;
              const approval = verifyOpenKeyApproval(delegationData, request, ctx.host, proof);
              const renewal = approvalRenewalOf(delegationData);
              if (renewal !== undefined) grantRenewals.set(approval.delegation, renewal);
              const staged: StagedOpenKeyGrant = {
                delegation: approval.delegation,
                effective: permissionsFromDelegation(approval.delegation),
                renewal,
              };
              const freshSnapshot = await readProfileSnapshot(ctx.profile);
              if (!freshSnapshot.profile || freshSnapshot.profile.authSignedOut === true ||
                !freshSnapshot.key || keyToDID(freshSnapshot.key) !== expectedKeyDid) {
                if (keyOnlyOpenKey) {
                  throw new CLIError(
                    "PROFILE_CHANGED_DURING_LOGIN",
                    `Profile "${ctx.profile}" changed while this login was in progress (another login, key rotation or logout). Nothing was saved; check \`${CLI_NAME} --profile ${ctx.profile} context\` and run the login again if it is still needed.`,
                    ExitCode.ERROR,
                  );
                }
                throw new CLIError(
                  "AUTH_REQUIRED",
                  `Profile "${ctx.profile}" was signed out or rotated its key while the approval request was in progress. Nothing was saved.`,
                  ExitCode.AUTH_REQUIRED,
                );
              }
              let needsRuntimeInstall = freshSnapshot.session !== null;
              if (!needsRuntimeInstall) {
                const bootstrapSessionData = renewal ? { ...approval.session, renewal } : approval.session;
                const bootstrapProfile: ProfileConfig = {
                  ...freshSnapshot.profile,
                  posture: freshSnapshot.profile.posture ?? "owner-openkey",
                  sessionDid: freshSnapshot.profile.sessionDid ?? freshSnapshot.profile.did,
                  authMethod: "openkey",
                  spaceId: approval.delegation.spaceId,
                  ...(typeof bootstrapSessionData.ownerDid === "string"
                    ? { ownerDid: bootstrapSessionData.ownerDid }
                    : {}),
                };
                try {
                  await commitLogin(ctx.profile, freshSnapshot, {
                    key,
                    session: bootstrapSessionData,
                    profile: bootstrapProfile,
                    durable: true,
                  });
                  await completeApprovalResult(ctx.profile, approval.delegation, ackOptions);
                  node = await ensureAuthenticated(ctx);
                  committedInCoordination = true;
                  coordinatedGrant = staged;
                  return;
                } catch (commitError) {
                  if (!(commitError instanceof CLIError) || commitError.code !== "PROFILE_CHANGED_DURING_LOGIN") {
                    throw commitError;
                  }
                  // Another concurrent grant may have established the base session; re-read fresh state and verify key/logout fence.
                  const afterRace = await readProfileSnapshot(ctx.profile);
                  if (!afterRace.profile || afterRace.profile.authSignedOut === true ||
                    !afterRace.key || keyToDID(afterRace.key) !== expectedKeyDid || !afterRace.session) {
                    throw commitError;
                  }
                  needsRuntimeInstall = true;
                }
              }
              if (needsRuntimeInstall) {
                node = await ensureAuthenticated(ctx);
                if (!options.fresh && node.hasRuntimePermissions(request)) {
                  await completeApprovalResult(ctx.profile, undefined, ackOptions).catch(() => undefined);
                  satisfiedInCoordination = true;
                  committedInCoordination = true;
                  return;
                }
                await activateAndStoreOpenKeyGrants(
                  ctx.profile,
                  ctx.host,
                  node,
                  [staged],
                  expectedKeyDid,
                  options.manifest ? "manifest" : "cli",
                  ackOptions,
                );
                committedInCoordination = true;
                coordinatedGrant = staged;
              }
            };

            let delegation: PortableDelegation | undefined;
            try {
              delegation = await refusing({ profileName: ctx.profile, key, storedKey: key }, async (seen) => {
                activeSeen = seen;
                let delegationData: Record<string, unknown>;
                if (options.device) {
                  const approval = await acquireDeviceDelegation({
                    sessionDid: keyToDID(key),
                    jwk: key,
                    nodeOrigin: ctx.host,
                    shareOrigin: DEFAULT_SHARE_ORIGIN,
                    permissions: request,
                    expiry: parseRequestedExpiry(expiryOption ?? "7d"),
                    expectedOwner: pinnedOwner(profile),
                    profileName: ctx.profile,
                    ownerProfile: ownerProfileFor(ctx.profile, profile),
                    openkeyHost: resolveDeviceApiHost(profile),
                  });
                  declined.push(...approval.declined);
                  delegationData = approval.session;
                } else {
                  delegationData = await startAuthFlow(profile.did, {
                    profileName: ctx.profile,
                    expectedOwner,
                    ...(coordinatePending ? {
                      coordinatePending,
                      startedAtMs,
                      alreadySatisfied: options.fresh ? undefined : checkAlreadySatisfied,
                      ...(eagerCommit ? { onApprovalCollected: commitCollectedGrant } : {}),
                    } : {}),
                    ...(present && {
                      onApprovalRequest: async ({ approvalUrl }) => {
                        createdUrl = present!(approvalUrl);
                        if (secret!.open && !openedBrowser) {
                          openedBrowser = true;
                          if (!(await tryOpenBrowser(createdUrl))) warnBrowserNotOpened();
                        }
                      },
                    }),
                    ...(secret && { beforeNewApprovalRequest: () => secret.beforeCreate(ctx.host) }),
                    jwk: key,
                    host: ctx.host,
                    permissions: request,
                    openkeyHost,
                    expiry: expiryCap === undefined ? undefined : openKeyExpiryParam(expiryCap),
                    noPopup: options.popup === false,
                    paste: options.paste,
                    ...(deadlineMs === undefined ? {} : { approvalWait: { deadlineMs, step: index + 1, of: groups.length } }),
                    approvalStep: { step: index + 1, of: groups.length },
                    ...(grantLinkOptsIn ? { expiryChangeable: true } : {}),
                    ...(renewalLeaseSeconds === undefined ? {} : {
                      renewalLeaseSeconds,
                      ...(sensitive ? {} : { renewalPurpose: "standing" as const }),
                    }),
                  });
                }
                seen.result = delegationData;
                if (committedInCoordination) {
                  return coordinatedGrant?.delegation;
                }
                if (!options.device && eagerCommit) {
                  await commitCollectedGrant(delegationData);
                  return coordinatedGrant?.delegation;
                }
                const approval = verifyOpenKeyApproval(delegationData, request, ctx.host, proof);
                // The lease was verified against this grant and admitted at the node when the result was collected.
                const renewal = approvalRenewalOf(delegationData);
                if (renewal !== undefined) grantRenewals.set(approval.delegation, renewal);
                if (keyOnlyOpenKey && index === 0) {
                  deferredBootstrapSession = renewal ? { ...approval.session, renewal } : approval.session;
                }
                return approval.delegation;
              });
            } catch (error) {
              if (error instanceof ApprovalAlreadySatisfiedError) {
                satisfiedInCoordination = true;
              } else {
                throw error;
              }
            }
            if (satisfiedInCoordination) continue;
            if (committedInCoordination && coordinatedGrant) {
              grants.push(coordinatedGrant);
              continue;
            }
            if (!delegation) continue;
            if (deferredBootstrapSession) {
              const bootstrapProfile: ProfileConfig = {
                ...profile,
                posture: profile.posture ?? "owner-openkey",
                sessionDid: profile.sessionDid ?? profile.did,
                authMethod: "openkey",
                spaceId: delegation.spaceId,
                ...(typeof deferredBootstrapSession.ownerDid === "string"
                  ? { ownerDid: deferredBootstrapSession.ownerDid }
                  : {}),
              };
              await commitLogin(ctx.profile, initialSnapshot!, {
                key,
                session: deferredBootstrapSession,
                profile: bootstrapProfile,
                durable: true,
              });
              await completeApprovalResult(ctx.profile, delegation, ackOptions);
              node = await ensureAuthenticated(ctx);
              grants.push({
                delegation,
                effective: permissionsFromDelegation(delegation),
                renewal: grantRenewals.get(delegation),
              });
              continue;
            }
            // Multi-space or device-auth path: defer runtime activation until all groups are approved.
            const staged: StagedOpenKeyGrant = {
              delegation,
              effective: permissionsFromDelegation(delegation),
              renewal: grantRenewals.get(delegation),
            };
            grants.push(staged);
            uncommittedGrants.push(staged);
          }
          if (!node) node = await ensureAuthenticated(ctx);
          if (uncommittedGrants.length > 0) {
            await activateAndStoreOpenKeyGrants(ctx.profile, ctx.host, node, uncommittedGrants, expectedKeyDid, options.manifest ? "manifest" : "cli", ackOptions);
          }
          const delegationCids = grants.map(({ delegation }) => delegation.cid);
          const expiry = grants.at(-1)?.delegation.expiry.toISOString();
          reportDeclined(declined);
          if (coordinatePending && delegationCids.length === 0) {
            const grant = { changed: false, missing: [], added: [] };
            if (secret) return await secret.reportAccess(node, grant);
            outputJson(grant);
            return;
          }
          const grant = {
            changed: delegationCids.length > 0,
            added: grants.flatMap(({ effective }) => effective),
            delegationCid: delegationCids[0],
            delegationCids,
            expiry,
            ...(options.device ? { declined } : {}),
            ...(options.fresh ? { fresh: true, existingDelegationCids: existing.map((grant) => grant.cid) } : {}),
          };
          if (secret) return await secret.reportAccess(node, grant);
          outputJson(grant);
          return;
        }

        if (!node) node = await ensureAuthenticated(ctx);
        // through the SDK's wallet-mode signer, groups by space, and skips
        // anything already covered by the session or an existing grant.
        const delegations = await node.grantRuntimePermissions(
          requested,
          { expiry: expiryOption ?? CLI_DEFAULT_SESSION_EXPIRY_MS },
        );
        await persistCurrentLocalSession(ctx.profile, profile, node.restorableSession, node.replicaStamp);
        const delegationCids: string[] = [];
        let expiry: string | undefined;
        // Sol MAJOR-9: accumulate EFFECTIVE grants across every signed
        // local delegation so the CLI's `added` output matches what was
        // actually granted, never the originally-requested set.
        const localEffective: typeof requested = [];
        for (const delegation of delegations) {
          const covering = permissionsFromDelegation(delegation);
          localEffective.push(...covering);
          await appendAdditionalDelegation(ctx.profile, await cliGrantRecord(node, delegation, covering, ctx.host));
          delegationCids.push(delegation.cid);
          expiry = delegation.expiry.toISOString();
          await appendGrantHistory(ctx.profile, {
            addedCaps: covering,
            source: options.manifest ? "manifest" : "cli",
            delegationCid: delegation.cid,
            expiry,
          });
        }

        if (delegationCids.length === 0) {
          outputJson({ changed: false, missing: [], added: [] });
          return;
        }

        outputJson({
          changed: true,
          added: localEffective,
          delegationCid: delegationCids[0],
          delegationCids,
          expiry,
        });
      } catch (error) {
        if (secret && present && error instanceof CLIError) {
          if (error.code === "SECRET_REQUEST_SAVE_ONLY") return secret.saveOnly();
          const { approvalPendingOf } = await import("../output/errors.js");
          const pending = approvalPendingOf(error);
          if (pending) {
            const approvalUrl = createdUrl ?? present(pending.approvalUrl);
            if (secret.open && !openedBrowser && createdUrl && !(await tryOpenBrowser(approvalUrl))) warnBrowserNotOpened();
            return handleError(new CLIError(error.code, error.message, error.exitCode, {
              ...error.metadata,
              pending: { ...pending, approvalUrl },
            }));
          }
        }
        if (!secret && error instanceof CLIError && error.code === "OWNER_DID_UNKNOWN") {
          return handleError(new CLIError(error.code,
            "Cannot determine the secrets owner for this profile. For a named read, use explicit manifest permissions: " +
            "get on `vault/secrets/<NAME>` (set `skipPrefix: true`) and decrypt on that secret's own key. " +
            `Then run \`${CLI_NAME} auth login --method openkey --manifest <file> --owner <did>\` on this profile. ` +
            "Sign-in skips the `secrets` field.",
            error.exitCode, error.metadata));
        }
        return handleError(error);
      }
}

export async function runAuthImport(source: string | undefined, options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const raw = await readAuthArtifactSource(source, {
          stdin: options.stdin === true || options.paste === true,
        });
        const parsed = JSON.parse(raw) as unknown;

        if (isCompatiblePermissionRequestArtifact(parsed)) {
          await appendPermissionRequestArtifact(ctx.profile, parsed);
          outputJson({
            imported: true,
            kind: parsed.kind,
            requestId: parsed.requestId,
            requested: parsed.requested,
            next: `${CLI_NAME} auth retry ${parsed.requestId}`,
          });
          return;
        }

        if (isRequestBoundDelegationEnvelope(parsed)) {
          await importRequestBoundDelegationWithBootstrap(ctx, parsed);
          return;
        }

        const imported = normalizeDelegationImport(parsed);
        // Loaded on use: a static import would evaluate the operations
        // delegation-binding bundle in every command that registers `auth`.
        const { activateUnboundImport, storedDelegationKind, verifiedCompactAudience, STORED_GRANT_SKIP_REASONS } = await import(
          "@tinycloud/operations/delegation-binding"
        );
        const kind = storedDelegationKind({ delegation: imported.delegation });
        if (kind === "refused") {
          throw new CLIError(
            "INVALID_AUTH_IMPORT",
            "Imported delegation must carry exactly one string Authorization header.",
            ExitCode.USAGE_ERROR,
          );
        }
        // Neither a session grant nor a cross-user wallet-mode grant can be
        // imported without verifiable signed bytes. Reject before restoring a
        // session, writing a row, or recording grant history.
        if (kind === "other") {
          throw new CLIError(
            "INVALID_AUTH_IMPORT",
            "Imported delegation must carry verifiable signed proof.",
            ExitCode.USAGE_ERROR,
          );
        }
        // Identify the persisted profile before a session restore can replay
        // old grants, or a bootstrap can modify local profile data. A grant to
        // a delegate-session profile's own key becomes its session, replacing
        // a live, expired or signed-out one (TC-3434).
        const profile = await ProfileManager.getProfile(ctx.profile);
        let bootstrap: DelegatedSessionBootstrap | undefined;
        let node;
        if (delegationTargetsDelegateSessionKey(profile, imported.delegation.delegateDID)) {
          await recoverPendingLogout(ctx.profile);
          bootstrap = await bootstrapDelegatedSession(ctx, imported.delegation, { replaceSession: true });
          node = bootstrap.node;
        } else {
          try {
            node = await ensureAuthenticated(ctx);
          } catch (error) {
            const session = await ProfileManager.getSession(ctx.profile);
            if (session || resolveProfilePosture(profile) !== "delegate-session") throw error;
            bootstrap = await bootstrapDelegatedSession(ctx, imported.delegation);
            node = bootstrap.node;
          }
        }
        // Only signed compact bytes can classify an import as cross-user.
        // Transport metadata cannot turn a damaged session grant into a silent
        // wallet-mode import. Signed-login proofs are validated by activation.
        const signedAudience = kind === "compact"
          ? verifiedCompactAudience(node as unknown as RuntimeDelegationActivator, imported.delegation)
          : undefined;
        let transportMatchesAudience = false;
        if (signedAudience !== undefined) {
          try {
            transportMatchesAudience = principalDidEquals(imported.delegation.delegateDID, signedAudience);
          } catch {
            // Malformed transport DIDs never qualify as a foreign grant.
          }
        }
        if (kind === "compact" && (signedAudience === undefined || !transportMatchesAudience)) {
          const reason = signedAudience === undefined ? "proof_invalid" : "audience_mismatch";
          const refusal = new CLIError(
            "DELEGATION_REJECTED",
            `Imported delegation was rejected (${reason}). No grant was stored.`,
            ExitCode.ERROR,
          );
          if (bootstrap) await bootstrap.abandon(refusal);
          throw refusal;
        }
        const targetsSessionKey = kind === "signed-login" || (
          signedAudience !== undefined && principalDidEquals(signedAudience, node.sessionDid)
        );
        let importExpiry = imported.delegation.expiry;
        let signedExpiry: Date | undefined;
        if (!targetsSessionKey && kind === "compact") {
          signedExpiry = signedCompactUcanExpiry(imported.delegation.delegationHeader.Authorization);
          if (signedExpiry === undefined || importExpiry.getTime() !== signedExpiry.getTime()) {
            throw new CLIError(
              "DELEGATION_REJECTED",
              "Imported delegation was rejected (authority_invalid). No grant was stored.",
              ExitCode.ERROR,
            );
          }
          if (signedExpiry.getTime() <= Date.now()) throw delegationExpiredError();
          importExpiry = signedExpiry;
        }
        let activated = false;
        let permissions = imported.permissions;
        if (targetsSessionKey) {
          let record;
          try {
            // Activation validates the signed authority before any store write.
            record = await activateUnboundImport(
              node as unknown as RuntimeDelegationActivator,
              imported.delegation,
              ctx.host,
            );
          } catch (error) {
            const candidate = error !== null && typeof error === "object" && "reason" in error
              ? error.reason : undefined;
            const reason = typeof candidate === "string" &&
              (STORED_GRANT_SKIP_REASONS as readonly string[]).includes(candidate)
              ? candidate : "invalid";
            const refusal = isActivationExpiry(error)
              ? delegationExpiredError()
              : new CLIError(
                "DELEGATION_REJECTED",
                `Imported delegation was rejected (${reason}). No grant was stored.`,
                ExitCode.ERROR,
              );
            if (bootstrap) await bootstrap.abandon(refusal);
            throw refusal;
          }
          await appendAdditionalDelegation(ctx.profile, record);
          importExpiry = record.delegation.expiry;
          permissions = record.permissions;
          activated = true;
        } else {
          const record = storedAdditionalDelegation(
            { ...imported.delegation, expiry: importExpiry },
            imported.permissions,
          );
          if (!targetsSessionKey && kind === "compact") {
            if (!await appendAdditionalDelegationIfUnexpired(ctx.profile, record, signedExpiry)) {
              throw delegationExpiredError();
            }
          } else {
            await appendAdditionalDelegation(ctx.profile, record);
          }
        }
        await appendGrantHistory(ctx.profile, {
          addedCaps: permissions,
          source: "cli",
          delegationCid: imported.delegation.cid,
          expiry: importExpiry.toISOString(),
        });

        outputJson({
          imported: true,
          activated,
          kind: "tinycloud.auth.delegation",
          requestId: imported.requestId ?? null,
          delegationCid: imported.delegation.cid,
          permissions,
          expiry: importExpiry.toISOString(),
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runAuthGrant(source: string | undefined, options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        noteUnneededYes(options.yes);
        // Refused before the request is read or anything is contacted. An agent grant is one approval: step 1 of 1.
        const deadlineMs = options.timeout === undefined ? undefined : Date.now() + parseApprovalTimeout(options.timeout);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const profile = await ProfileManager.getProfile(ctx.profile);
        const raw = await readAuthArtifactSource(source, {
          stdin: options.stdin === true || options.paste === true,
        });
        // The parser's own message quotes the offending text from the file, so it is not passed on.
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new CLIError("INVALID_AUTH_REQUEST", "The request file is not valid JSON.", ExitCode.USAGE_ERROR);
        }

        if (!isCompatiblePermissionRequestArtifact(parsed)) {
          throw new CLIError(
            "INVALID_AUTH_REQUEST",
            "Auth grant requires a tinycloud.auth.request artifact.",
            ExitCode.USAGE_ERROR,
          );
        }
        assertRequestFields(parsed);

        // One resolved list is described, gated and signed. The signer's own defaults (an entry with
        // no space is in the owner's `applications` space) and the profile's name resolution are
        // applied once, here, and the signer then consumes this list rather than re-reading the file.
        const requested = finalizeSigningEntries(
          await resolvePermissionSpaces(entriesForSigning(parsed.requested as PermissionEntry[]), ctx.profile),
        );
        // TinyChat's reserved bot-history key is never granted to an agent, by any owner, before anything is printed,
        // asked, signed or stored.
        assertNoBotHistoryKey(requested);
        // Before the scope is printed, the session is checked or any prompt is shown.
        if (profile.authMethod === "openkey") assertNoCaveatLimits(requested);
        const [applications] = await resolvePermissionSpaces(
          [{ service: "tinycloud.kv", space: APPS_AGENT_SPACE, path: "", actions: ["tinycloud.kv/get"] }],
          ctx.profile,
        );
        const scope = describeGrantScope(
          requested,
          parsed.requestedExpiry,
          applications!.space ?? APPS_AGENT_SPACE,
          profile.authMethod === "openkey" ? OPENKEY_AGENT_MAX_LIFETIME_MS : undefined,
        );
        process.stderr.write(`\n${scope.text}\n\n`);
        const resolvedRequest = { ...parsed, requested };
        const node = await ensureAuthenticated(ctx);
        let grant: AuthDelegationArtifact;
        if (profile.authMethod === "openkey") {
          assertOpenKeyAgentRequest(requested);
          // The owner approves each agent request in OpenKey, requested fresh for this command:
          // existing runtime or persisted authority and --yes do not skip it. The approval lasts the
          // request's lifetime, capped at the apps-agent default, and the grant lasts as long as it.
          const approval = await acquireOpenKeyApproval({
            ctx,
            profile,
            requested,
            expiryOption: Math.min(
              parseRequestedExpiry(parsed.requestedExpiry ?? APPS_AGENT_EXPIRY).durationMs,
              OPENKEY_AGENT_MAX_LIFETIME_MS,
            ),
            exactApproval: true,
            noPopup: !(process.stdin.isTTY || process.stderr.isTTY),
            commandIntent: approvalCommandIntent(parsed),
            ...(deadlineMs === undefined ? {} : { approvalWait: { deadlineMs, step: 1, of: 1 } }),
          });
          // Sign from the approval's own session, so the grant is bounded by that approval
          // and never takes the owner's stored authority.
          const recovered = await recoverApprovalCommand(ctx.profile, approval.delegation, parsed);
          if (recovered) {
            grant = recovered;
          } else {
            const approvalNode = await nodeFromOpenKeyApproval(ctx, approval.session);
            grant = {
              ...(await grantAuthRequest(approvalNode, resolvedRequest, {
                expiry: approval.delegation.expiry.getTime() - Date.now(),
              })),
              prompted: true,
            };
          }
          process.stderr.write(`Grant lasts until ${grant.expiry}, the lifetime of the OpenKey approval.\n`);
          if (approvalResultNeedsAck(approval.delegation)) {
            await commitApprovalCommand(ctx.profile, approval.delegation, parsed, grant);
            await completeApprovalResult(ctx.profile, approval.delegation);
            outputJson(grant);
            return;
          }
        } else {
          // A secret's own key has to be in the SIGNED session a grant is cut from, and the stored session never
          // carries one. The owner's wallet key signs a one-use session that holds exactly the requested keys and
          // ends with the grant; the stored session is not widened.
          const keyEntries = requested.filter(isExactSecretKeyPermission);
          const otherEntries = requested.filter((permission) => !isExactSecretKeyPermission(permission));
          // The grant logic lives in the SDK (grantAuthRequest) so it is callable
          // programmatically; this command is a thin wrapper. The CLI request
          // artifact is a structural superset of AuthRequestArtifact.
          const signWith = async (signer: TinyCloudNode): Promise<AuthDelegationArtifact> => {
            if (otherEntries.length > 0) {
              await ensureDelegationAuthority({
                ctx,
                profile,
                node: signer,
                requested: otherEntries,
                expiryOption: parsed.requestedExpiry,
              });
            }
            return grantAuthRequest(signer, resolvedRequest);
          };
          grant = keyEntries.length === 0
            ? await signWith(node)
            : await withExactKeyNode({ ctx, profile, keyEntries, expiry: parsed.requestedExpiry }, signWith);
        }
        await appendLocalGrantArtifact(ctx.profile, grant.delegation);
        await appendGrantHistory(ctx.profile, {
          addedCaps: grant.permissions,
          source: "cli",
          delegationCid: grant.delegationCid,
          expiry: grant.expiry,
        });
        outputJson(grant);
      } catch (error) {
        return handleError(error);
      }
}

export async function runAuthRetry(requestId: string | undefined, options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const artifact = options.last
          ? await getLastPermissionRequestArtifact(ctx.profile)
          : requestId
            ? await getPermissionRequestArtifact(ctx.profile, requestId)
            : null;

        if (!artifact) {
          throw new CLIError(
            "REQUEST_NOT_FOUND",
            `${options.last
              ? `No stored permission requests exist for profile "${ctx.profile}".`
              : "Provide a requestId or use --last."} `
              + "A stopped `auth request ... --grant` is not stored here: run the same command again (same flags, same profile) "
              + "to resume the saved approval request if the requested access is unchanged.",
            ExitCode.NOT_FOUND,
          );
        }

        const node = await ensureAuthenticated(ctx);
        const covered = node.hasRuntimePermissions(artifact.requested);
        if (options.exec) {
          if (!covered) {
            throw new CLIError(
              "PERMISSIONS_MISSING",
              `Request ${artifact.requestId} is not covered yet. Import a delegation, then retry with --exec.`,
              ExitCode.PERMISSION_DENIED,
            );
          }
          const command = isPermissionRequestArtifact(artifact) ? artifact.command : undefined;
          if (!command?.argv?.length) {
            throw new CLIError(
              "COMMAND_NOT_CAPTURED",
              `Request ${artifact.requestId} does not include a captured command.`,
              ExitCode.USAGE_ERROR,
            );
          }
          await execCapturedCommand(command);
          return;
        }

        outputJson({
          requestId: artifact.requestId,
          covered,
          missing: covered ? [] : artifact.requested,
          command: isPermissionRequestArtifact(artifact) ? artifact.command ?? null : null,
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runAuthCaps(options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);

        if (options.history) {
          const history = (await readGrantHistory(ctx.profile)).slice(-20);
          if (shouldOutputJson()) {
            outputJson({ grants: history });
          } else if (history.length === 0) {
            process.stdout.write(theme.muted("No grant history.") + "\n");
          } else {
            process.stdout.write(formatTable(
              ["time", "source", "delegation", "caps"],
              history.map((entry) => [
                entry.ts,
                entry.source,
                entry.delegationCid ?? "",
                entry.addedCaps.map(compactPermission).join("; "),
              ]),
            ) + "\n");
          }
          return;
        }

        const node = await ensureAuthenticated(ctx);
        const runtimeDelegations = node.getRuntimePermissionDelegations();
        // Granted view = permissions covered by appended runtime delegations.
        // The base-session SIWE recap isn't enumerated here because the
        // node-sdk doesn't expose it as a list — `hasRuntimePermissions()`
        // is the trusted answer for "is this covered?".
        const granted = runtimeDelegations.flatMap(permissionsFromDelegation);

        if (options.diff) {
          const requested = [await parseCapSpec(options.diff, ctx.profile)];
          const covered = node.hasRuntimePermissions(requested);
          outputJson({
            requested,
            changed: !covered,
            covered,
            // `missing` retained for backwards-compatible callers.
            missing: covered ? [] : requested,
          });
          return;
        }

        const appended = await loadAdditionalDelegations(ctx.profile);
        if (shouldOutputJson()) {
          outputJson({ granted, appendedDelegations: appended.length });
        } else if (granted.length === 0) {
          process.stdout.write(theme.muted("No appended runtime delegations on this profile.") + "\n");
        } else {
          process.stdout.write(formatTable(
            ["service", "space", "path", "actions"],
            granted.map((entry) => [
              entry.service,
              entry.space,
              entry.path,
              entry.actions.join(", "),
            ]),
          ) + "\n");
        }
      } catch (error) {
        return handleError(error);
      }
}

export async function runAuthWhoami(_options: Record<string, any>, cmd: Command): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });

        const profile = await ProfileManager.getProfile(ctx.profile);
        const session = await ProfileManager.getSession(ctx.profile) as Record<string, unknown> | null;
        const posture = resolveProfilePosture(profile);
        const { state: sessionState, expiresAt } = storedSessionState(session, profile);
        const authenticated = sessionStateIsUsable(sessionState);
        const operatorType = resolveProfileOperatorType(profile);

        if (shouldOutputJson()) {
          outputJson({
            profile: ctx.profile,
            did: profile.did,
            sessionDid: profile.sessionDid ?? null,
            ownerDid: profile.ownerDid ?? null,
            spaceId: profile.spaceId ?? null,
            host: profile.host,
            authenticated,
            session: { state: sessionState, expiresAt },
            authMethod: profile.authMethod ?? null,
            posture,
            operatorType,
            address: profile.address ?? null,
          });
        } else {
          process.stdout.write(theme.heading("Identity") + "\n");
          process.stdout.write(formatField("Profile", ctx.profile) + "\n");
          process.stdout.write(formatField("DID", profile.did) + "\n");
          process.stdout.write(formatField("Session DID", profile.sessionDid ?? null) + "\n");
          process.stdout.write(formatField("Owner DID", profile.ownerDid ?? null) + "\n");
          process.stdout.write(formatField("Auth Method", profile.authMethod ?? null) + "\n");
          process.stdout.write(formatField("Posture", posture) + "\n");
          process.stdout.write(formatField("Operator", operatorType) + "\n");
          process.stdout.write(formatField("Address", profile.address ?? null) + "\n");
          process.stdout.write(formatField("Space ID", profile.spaceId ?? null) + "\n");
          process.stdout.write(formatField("Host", profile.host) + "\n");
          process.stdout.write(formatField("Authenticated", authenticated) + "\n");
          process.stdout.write(formatField("Session", describeSession(sessionState, expiresAt)) + "\n");
        }
      } catch (error) {
        return handleError(error);
      }
}

function describeSession(state: StoredSessionState, expiresAt: string | null): string {
  switch (state) {
    case "missing": return "none";
    case "expired": return `expired ${expiresAt}`;
    case "present": return `active until ${expiresAt}`;
    case "renewed": return `renews until ${expiresAt}`;
    case "unknown-expiry": return "active (no recorded expiry)";
    case "unverified": return "not usable (no signed OpenKey proof)";
  }
}

async function emitPermissionRequestArtifact(
  artifact: PermissionRequestArtifact,
  emitOption: unknown,
): Promise<void> {
  if (typeof emitOption === "string" && emitOption.length > 0) {
    await mkdir(dirname(emitOption), { recursive: true });
    await writeFile(emitOption, JSON.stringify(artifact, null, 2) + "\n", "utf8");
    outputJson({
      emitted: true,
      path: emitOption,
      requestId: artifact.requestId,
      requested: artifact.requested,
    });
    return;
  }
  outputJson(artifact);
}

export async function readAuthArtifactSource(
  source: string | undefined,
  options: { stdin: boolean },
): Promise<string> {
  if (options.stdin || source === "-" || (!source && !isInteractive())) {
    return (await readStdin()).toString("utf8");
  }

  if (!source) {
    throw new CLIError(
      "IMPORT_SOURCE_REQUIRED",
      "Provide an artifact file, URL, or use --stdin.",
      ExitCode.USAGE_ERROR,
    );
  }

  if (source.startsWith("http://") || source.startsWith("https://")) {
    return readUrl(source);
  }

  return readFile(source, "utf8");
}

function readUrl(source: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const getter = source.startsWith("https://") ? httpsGet : httpGet;
    const request = getter(source, (response: IncomingMessage) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        readUrl(new URL(response.headers.location, source).toString()).then(resolve, reject);
        return;
      }
      if (status < 200 || status >= 300) {
        response.resume();
        reject(new CLIError(
          "IMPORT_FETCH_FAILED",
          `Failed to fetch ${source}: HTTP ${status}.`,
          ExitCode.ERROR,
        ));
        return;
      }

      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });
    request.on("error", reject);
  });
}

function normalizeDelegationImport(value: unknown): {
  requestId?: string;
  delegation: PortableDelegation;
  permissions: PermissionEntry[];
} {
  if (isLegacyDelegationImportArtifact(value)) {
    const delegation = normalizePortableDelegation(value.delegation);
    return {
      requestId: value.requestId,
      delegation,
      permissions: Array.isArray(value.permissions) && value.permissions.length > 0
        ? value.permissions
        : permissionsFromDelegation(delegation),
    };
  }

  if (isStoredDelegationLike(value)) {
    const delegation = normalizePortableDelegation(value.delegation);
    return {
      delegation,
      permissions: Array.isArray(value.permissions) && value.permissions.length > 0
        ? value.permissions
        : permissionsFromDelegation(delegation),
    };
  }

  if (isPortableDelegationLike(value)) {
    const delegation = normalizePortableDelegation(value);
    return {
      delegation,
      permissions: permissionsFromDelegation(delegation),
    };
  }

  throw new CLIError(
    "INVALID_AUTH_IMPORT",
    "Auth import must be a tinycloud.auth.delegation artifact, a portable delegation, or a tinycloud.auth.request artifact.",
    ExitCode.USAGE_ERROR,
  );
}

function isLegacyDelegationImportArtifact(value: unknown): value is {
  requestId?: string;
  delegation: PortableDelegation;
  permissions?: PermissionEntry[];
} {
  // A legacy envelope is genuinely unbound only when it has no requestId
  // member. Request-bound v1 shape always belongs to the canonical route,
  // even when its request is stale or unknown locally.
  if (value === null || typeof value !== "object") return false;
  const candidate = value as { kind?: unknown; version?: unknown; requestId?: unknown; delegation?: unknown };
  return candidate.kind === "tinycloud.auth.delegation" &&
    candidate.version === 1 &&
    !Object.hasOwn(candidate, "requestId") &&
    candidate.delegation !== null &&
    typeof candidate.delegation === "object";
}

function isRequestBoundDelegationEnvelope(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as { kind?: unknown; version?: unknown; requestId?: unknown; delegation?: unknown };
  return candidate.kind === "tinycloud.auth.delegation" &&
    candidate.version === 1 &&
    Object.hasOwn(candidate, "requestId");
}

/**
 * Whether a grant to `delegateDid` is for a delegate-session profile's own key. Importing one makes it the profile's
 * session, replacing a live, expired or signed-out one, so the profile works until the grant expires (TC-3434).
 */
function delegationTargetsDelegateSessionKey(profile: ProfileConfig, delegateDid: string): boolean {
  return resolveProfilePosture(profile) === "delegate-session" &&
    delegateDid.split("#", 1)[0] === (profile.sessionDid ?? profile.did).split("#", 1)[0];
}

type AuthImportOutput = {
  cid: string;
  effectivePermissions: PermissionEntry[];
  expiry: string;
  activated: true;
};

async function importRequestBoundDelegationWithBootstrap(
  ctx: CLIContext,
  artifact: unknown,
): Promise<void> {
  const profile = await ProfileManager.getProfile(ctx.profile);
  const transport = typeof artifact === "object" && artifact !== null && "delegation" in artifact ? artifact.delegation : undefined;
  const delegateDid = typeof transport === "object" && transport !== null && "delegateDID" in transport
    ? transport.delegateDID : undefined;
  const replaceSession = typeof delegateDid === "string" && delegationTargetsDelegateSessionKey(profile, delegateDid);
  if (!replaceSession &&
      (resolveProfilePosture(profile) !== "delegate-session" || await ProfileManager.getSession(ctx.profile) !== null)) {
    await importRequestBoundDelegation(ctx, artifact);
    return;
  }

  const candidate = artifact as { delegation: PortableDelegation };
  const delegation = normalizePortableDelegation(candidate.delegation);
  if (replaceSession) await recoverPendingLogout(ctx.profile);
  const bootstrap = await bootstrapDelegatedSession(ctx, delegation, { replaceSession });
  try {
    await importRequestBoundDelegation(ctx, artifact);
  } catch (error) {
    await bootstrap.abandon(error);
  }
}

async function importRequestBoundDelegation(
  ctx: { profile: string; host: string },
  artifact: unknown,
): Promise<void> {
  const result = await invokeOperation(
    "tinycloud.auth.import",
    1,
    // `tc auth import` is a direct human CLI invocation. This explicit opt-in
    // preserves owner-profile imports under the operations owner posture gate;
    // it has no effect on delegate-session execution.
    { profile: ctx.profile, host: ctx.host, allowOwnerProfile: true },
    artifact,
  );

  const warnings = operationWarnings(result.warnings);
  const metadata = warnings.length === 0 ? undefined : { warnings };
  switch (result.status) {
    case "ok": {
      const output = result.output as AuthImportOutput;
      // Diagnostics follow the command's output, never precede a failure of it.
      outputJson({
        imported: true,
        activated: output.activated,
        kind: "tinycloud.auth.delegation",
        requestId: typeof artifact === "object" && artifact !== null &&
          typeof (artifact as { requestId?: unknown }).requestId === "string"
          ? (artifact as { requestId: string }).requestId
          : null,
        delegationCid: output.cid,
        permissions: output.effectivePermissions,
        expiry: output.expiry,
      });
      outputWarnings(warnings);
      return;
    }
    case "authority_required":
      throw new CLIError(
        "AUTHORITY_REQUIRED",
        "The active session requires additional authority before importing this delegation.",
        ExitCode.PERMISSION_DENIED,
        metadata,
      );
    case "setup_required":
      throw new CLIError(
        "SETUP_REQUIRED",
        "The active profile requires setup before importing this delegation.",
        ExitCode.ERROR,
        metadata,
      );
    case "error":
      throw withSignInHint(cliErrorFromService({ ...result.error, meta: metadata }), ctx.profile, result.context.posture);
  }
}

function isStoredDelegationLike(value: unknown): value is {
  delegation: PortableDelegation;
  permissions?: PermissionEntry[];
} {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as { delegation?: unknown };
  return isPortableDelegationLike(candidate.delegation);
}

function isPortableDelegationLike(value: unknown): value is PortableDelegation {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Partial<PortableDelegation>;
  return (
    typeof candidate.cid === "string" &&
    typeof candidate.spaceId === "string" &&
    typeof candidate.path === "string" &&
    Array.isArray(candidate.actions) &&
    candidate.delegationHeader !== undefined &&
    typeof candidate.delegationHeader === "object"
  );
}

function normalizePortableDelegation(delegation: PortableDelegation): PortableDelegation {
  const rawExpiry = (delegation as PortableDelegation & { expiry: unknown }).expiry;
  const expiry = rawExpiry instanceof Date ? rawExpiry : new Date(String(rawExpiry));
  if (Number.isNaN(expiry.getTime())) {
    throw new CLIError(
      "INVALID_AUTH_IMPORT",
      "Imported delegation must include a valid expiry.",
      ExitCode.USAGE_ERROR,
    );
  }
  return { ...delegation, expiry };
}

interface StagedOpenKeyGrant {
  delegation: PortableDelegation;
  effective: PermissionEntry[];
  /** The owner renewal lease approved with this grant, already verified and admitted (TC-4600). */
  renewal?: ReturnType<typeof approvalRenewalOf>;
}

/** Validate and activate the complete batch before committing any stored authority. */
async function activateAndStoreOpenKeyGrants(
  profileName: string,
  host: string,
  node: TinyCloudNode,
  grants: StagedOpenKeyGrant[],
  expectedKeyDid: string,
  source: "cli" | "manifest",
  ackOptions?: Parameters<typeof completeApprovalResult>[2],
): Promise<void> {
  if (grants.length === 0) return;
  // Bound before anything is activated: a grant whose signed authority the
  // replay rule cannot read fails the batch rather than be stored unusable.
  const records = await Promise.all(grants.map(async ({ delegation, effective, renewal }) => ({
    ...await cliGrantRecord(node, delegation, effective, host),
    ...(renewal === undefined ? {} : { renewal }),
  })));
  for (const { delegation } of grants) await node.useRuntimeDelegation(delegation);
  await ProfileManager.withLock(profileName, async () => {
    const current = await ProfileManager.getProfile(profileName);
    if (current.authSignedOut === true) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${profileName}" was signed out while the grant was in flight; nothing was saved.`,
        ExitCode.AUTH_REQUIRED,
      );
    }
    try {
      await lstat(join(profilePath(profileName), REPLICA_LOGOUT_PENDING_FILE));
      throw new CLIError(
        "AUTH_REQUIRED",
        `A durable logout started on profile "${profileName}" while the grant was in flight; nothing was saved.`,
        ExitCode.AUTH_REQUIRED,
      );
    } catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "ENOENT")) throw error;
    }
    const storedKey = await ProfileManager.getKey(profileName);
    if (!storedKey || keyToDID(storedKey) !== expectedKeyDid) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${profileName}" ${storedKey ? "changed" : "lost"} its signing key while the grant was in flight; nothing was saved.`,
        ExitCode.AUTH_REQUIRED,
      );
    }
    for (const { delegation, effective } of grants) {
      await appendGrantHistory(profileName, {
        addedCaps: effective,
        source,
        delegationCid: delegation.cid,
        expiry: delegation.expiry.toISOString(),
      });
    }
    // A stored record for the same CID that carries a request binding is kept.
    await appendAdditionalDelegations(profileName, records);
  }, { timeoutMs: 15_000 });
  for (const { delegation } of grants) await completeApprovalResult(profileName, delegation, ackOptions);
}

/**
 * One OpenKey approval for an agent request, verified. Nothing is stored here;
 * the caller decides what the approved session authorizes.
 */
export async function acquireOpenKeyApproval(params: {
  ctx: { profile: string; host: string };
  profile: ProfileConfig;
  requested: PermissionEntry[];
  expiryOption: string | number | undefined;
  reason?: string;
  anchorSpace?: string;
  /** The approval must cover every requested action, or none is returned. */
  exactApproval?: boolean;
  /** Print the OpenKey approval URL and wait for the callback instead of opening a browser. */
  noPopup?: boolean;
  /** Local prepared-request identity, not an OpenKey or delegation claim. */
  commandIntent?: string;
  /** `--timeout`: bound the wait for the owner's approval. */
  approvalWait?: ApprovalWait;
  /** Test seam for the browser acquisition boundary; production uses startAuthFlow. */
  openKeyAcquisition?: OpenKeyAcquisition;
}): Promise<OpenKeyApproval> {
  assertNoCaveatLimits(params.requested);
  if (params.requested.some(isRawCidRevocationPermission)) {
    throw new CLIError(
      "RAW_RECAP_RESOURCE_UNSUPPORTED",
      "OpenKey cannot sign raw urn:cid revocation authority.",
      ExitCode.PERMISSION_DENIED,
    );
  }
  const key = await ProfileManager.getKey(params.ctx.profile);
  if (!key) {
    throw new CLIError(
      "NO_KEY",
      `No key found for profile "${params.ctx.profile}". Run \`${CLI_NAME} --profile ${params.ctx.profile} auth rotate\` to create a new key and sign in.`,
      ExitCode.AUTH_REQUIRED,
    );
  }
  const expiryCap = params.expiryOption === undefined ? undefined : parseRequestedExpiry(params.expiryOption);
  const anchorSpace = params.anchorSpace ?? params.profile.spaceId ?? params.profile.spaceName;
  const request = grantRequestPermissions(params.requested, anchorSpace);
  const acquireOpenKey = params.openKeyAcquisition ?? startAuthFlow;
  // The key already existed (it signs this profile's other grants): a refused approval is never a reason to delete it.
  return refusing({ profileName: params.ctx.profile, key, storedKey: key }, async (seen) => {
    const delegationData = await acquireOpenKey(params.profile.did, {
      profileName: params.ctx.profile,
      expectedOwner: pinnedOwner(params.profile),
      jwk: key,
      host: params.ctx.host,
      permissions: request,
      ...(params.reason === undefined ? {} : { reason: params.reason }),
      openkeyHost: resolveOpenKeyHost(params.profile),
      expiry: expiryCap === undefined ? undefined : openKeyExpiryParam(expiryCap),
      noPopup: params.noPopup,
      commandIntent: params.commandIntent,
      ...(params.approvalWait === undefined ? {} : { approvalWait: params.approvalWait }),
    });
    seen.result = delegationData;
    return verifyOpenKeyApproval(delegationData, request, params.ctx.host, {
      key,
      sessionDid: params.profile.sessionDid ?? params.profile.did,
      expectedOwner: pinnedOwner(params.profile),
      expiry: expiryCap,
      exactApproval: params.exactApproval === true,
    });
  });
}

/**
 * A node restored from one verified OpenKey approval. It holds that approval's
 * authority and expiry, not the owner's stored session.
 */
async function nodeFromOpenKeyApproval(ctx: CLIContext, session: VerifiedScopedSession): Promise<TinyCloudNode> {
  const ownerParts = session.ownerDid.split(":");
  const host = ctx.host;
  const node = new TinyCloudNode({
    host, registryCacheStore: createProfileRegistryCacheStore(ctx.profile),
    registrySequenceStore: createProfileRegistrySequenceStore(ctx.profile),
    registryVerdictCache: cliRegistryVerdictCache,
    onRegistryFallback: recordRegistryFallbackWarning,
    tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || ctx.tinycloudRegistryUrl,
  });
  await node.restoreSession({
    delegationHeader: session.delegationHeader as { Authorization: string },
    delegationCid: session.delegationCid as string,
    spaceId: session.spaceId as string,
    jwk: session.jwk as object,
    verificationMethod: session.verificationMethod as string,
    address: ownerParts[4]!,
    chainId: Number(ownerParts[3]),
    siwe: session.siwe as string,
    signature: session.signature as string,
    expiresAt: session.expiresAt,
    tinycloudHosts: [host],
  });
  return node;
}

export async function ensureDelegationAuthority(params: {
  ctx: { profile: string; host: string };
  profile: ProfileConfig;
  node: TinyCloudNode;
  requested: PermissionEntry[];
  expiryOption: string | number | undefined;
  reason?: string;
  /** Keep command-scoped authority out of profile grant/history storage. */
  persist?: boolean;
  force?: boolean;
  /**
   * Space a decrypt-only grant is requested in. OpenKey signs only a request
   * with one space; defaults to the profile's primary space.
   */
  anchorSpace?: string;
  /** Test seam for the browser acquisition boundary; production uses startAuthFlow. */
  openKeyAcquisition?: OpenKeyAcquisition;
  /** Print the OpenKey approval URL and wait for the callback instead of opening a browser. */
  noPopup?: boolean;
  /** Agent request: the approval must cover every requested action, or no grant is stored. */
  exactApproval?: boolean;
  spaceSetupTimeoutMs?: () => number;
}): Promise<PortableDelegation | undefined> {
  if (!params.force && params.node.hasRuntimePermissions(params.requested)) return undefined;
  if (params.profile.authMethod === "openkey") assertNoCaveatLimits(params.requested);

  if (params.profile.authMethod === "openkey") {
    if (params.persist === false) {
      if (params.expiryOption === undefined) {
        throw new CLIError(
          "AUTHORITY_EXPIRY_REQUIRED",
          "One-use command authority needs an explicit lifetime; none was given, so no approval was requested.",
          ExitCode.ERROR,
        );
      }
      const { delegation } = await acquireOpenKeyApproval(params);
      await params.node.useRuntimeDelegation(delegation);
      return delegation;
    }
    if (params.requested.some(isRawCidRevocationPermission)) {
      throw new CLIError(
        "RAW_RECAP_RESOURCE_UNSUPPORTED",
        "OpenKey cannot sign raw urn:cid revocation authority.",
        ExitCode.PERMISSION_DENIED,
      );
    }
    const key = await ProfileManager.getKey(params.ctx.profile);
    if (!key) {
      throw new CLIError(
        "NO_KEY",
        `No key found for profile "${params.ctx.profile}". Run \`${CLI_NAME} --profile ${params.ctx.profile} auth rotate\` to create a new key and sign in.`,
        ExitCode.AUTH_REQUIRED,
      );
    }
    const openkeyHost = resolveOpenKeyHost(params.profile);
    const acquireOpenKey = params.openKeyAcquisition ?? startAuthFlow;
    const expiryCap = params.expiryOption === undefined ? undefined : parseRequestedExpiry(params.expiryOption);
    const proof: PortableGrantProof = {
      key,
      sessionDid: params.profile.sessionDid ?? params.profile.did,
      expectedOwner: pinnedOwner(params.profile),
      expiry: expiryCap,
      exactApproval: params.exactApproval === true,
    };
    const anchorSpace = params.anchorSpace ?? params.profile.spaceId ?? params.profile.spaceName;
    const grants: StagedOpenKeyGrant[] = [];
    const readiness: Record<string, unknown>[] = [];
    for (const group of [params.requested]) {
      // capabilities/read is part of the request, so the signed proof may
      // carry it without broadening the grant.
      const request = grantRequestPermissions(group, anchorSpace);
      // Keep the complete task scope in one durable approval request.
      const delegation = await refusing({ profileName: params.ctx.profile, key, storedKey: key }, async (seen) => {
        const delegationData = await acquireOpenKey(params.profile.did, {
          profileName: params.ctx.profile,
          expectedOwner: pinnedOwner(params.profile),
          jwk: key,
          host: params.ctx.host,
          permissions: request,
          ...(params.reason === undefined ? {} : { reason: params.reason }),
          openkeyHost,
          expiry: expiryCap === undefined ? undefined : openKeyExpiryParam(expiryCap),
          noPopup: params.noPopup,
        });
        seen.result = delegationData;
        readiness.push(delegationData);
        return portableFromOpenKeyDelegation(delegationData, request, params.ctx.host, proof);
      });
      grants.push({ delegation, effective: permissionsFromDelegation(delegation) });
    }
    await activateAndStoreOpenKeyGrants(params.ctx.profile, params.ctx.host, params.node, grants, keyToDID(key), "cli");
    for (const [index, data] of readiness.entries()) {
      await ensureSpaceSetup(params.ctx, data, grants[index]!.effective, params.spaceSetupTimeoutMs?.(), async () => ({ node: params.node }));
    }
    return;
  }

  const delegations = await params.node.grantRuntimePermissions(
    params.requested,
    { expiry: params.expiryOption ?? CLI_DEFAULT_SESSION_EXPIRY_MS },
  );
  if (params.persist === false) return delegations[0];
  for (const delegation of delegations) {
    const covering = permissionsFromDelegation(delegation);
    await appendAdditionalDelegation(
      params.ctx.profile,
      await cliGrantRecord(params.node, delegation, covering, params.ctx.host),
    );
    await appendGrantHistory(params.ctx.profile, {
      addedCaps: covering,
      source: "cli",
      delegationCid: delegation.cid,
      expiry: delegation.expiry.toISOString(),
    });
  }
}

/** OpenKey lifetime cap for an agent grant: the apps-agent default. */
const OPENKEY_AGENT_MAX_LIFETIME_MS = parseRequestedExpiry(APPS_AGENT_EXPIRY).durationMs;

/** An agent request is approved in OpenKey only if it covers one space and no raw authority but one secret's own key. */
export function assertOpenKeyAgentRequest(requested: PermissionEntry[]): void {
  assertNoBotHistoryKey(requested);
  // One secret's own key, decrypt only, is the only raw encryption entry OpenKey signs for an agent: never a prefix, the
  // whole network or key creation (until OpenKey's route for it is live).
  if (requested.some((permission) =>
    (isRawEncryptionPermission(permission) && !isDecryptOnlyExactSecretKey(permission)) ||
    isRawCidRevocationPermission(permission))) {
    throw new CLIError(
      "RAW_RECAP_RESOURCE_UNSUPPORTED",
      "OpenKey cannot approve raw urn:cid or raw encryption authority for an agent request.",
      ExitCode.PERMISSION_DENIED,
    );
  }
  if (groupPermissionsBySpace(requested).length !== 1) {
    throw new CLIError(
      "AGENT_GRANT_MULTIPLE_SPACES",
      "An agent grant must cover exactly one space. Request one space per auth request.",
      ExitCode.PERMISSION_DENIED,
    );
  }
}

function execCapturedCommand(command: { argv: string[]; cwd: string }): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [process.argv[1], ...command.argv], {
      cwd: command.cwd,
      env: process.env,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) {
        reject(new CLIError(
          "COMMAND_SIGNAL",
          `Captured command exited from signal ${signal}.`,
          ExitCode.ERROR,
        ));
        return;
      }
      if (code && code !== 0) {
        process.exitCode = code;
      }
      resolve();
    });
  });
}

async function collectRequestedPermissions(
  options: {
    cap?: string[];
    permission?: string;
    manifest?: string;
    device?: boolean;
    secretsOnly?: boolean;
  },
  profile: string,
  resolutionOptions: { allowLogicalSpaces?: boolean } = {},
): Promise<PermissionEntry[]> {
  const permissions: PermissionEntry[] = [];
  for (const spec of options.cap ?? []) {
    permissions.push(await parseCapSpec(spec, profile, resolutionOptions));
  }
  if (options.permission) {
    permissions.push(...await loadPermissionRequest(options.permission, profile, resolutionOptions));
  }
  if (options.manifest) {
    permissions.push(...await loadManifestPermissions(options.manifest, profile, {
      ...resolutionOptions,
      device: options.device === true,
      ...(options.secretsOnly === true ? { secrets: "only" as const } : {}),
    }));
  }
  return permissions;
}

/**
 * Parse the `--expiry` flag into either a ms-format string ("7d", "30m") or
 * raw milliseconds. Returns undefined for missing input so the caller falls
 * back to the SDK's DEFAULT_DELEGATION_EXPIRY_MS.
 *
 * Pure-numeric strings are coerced to numbers so a shell-quoted ms count
 * (`--expiry 86400000`) works, but anything that contains a unit suffix
 * (`"7d"`, `"30m"`) is forwarded as-is to parseExpiry which understands
 * the ms-format vocabulary.
 */
function parseExpiryOption(raw: unknown): string | number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "string" || raw.length === 0) {
    throw new CLIError(
      "INVALID_EXPIRY",
      `--expiry must be a string (e.g. "7d", "30m") or a millisecond integer.`,
      ExitCode.USAGE_ERROR,
    );
  }
  if (/^\d+$/.test(raw.trim())) {
    const ms = Number(raw.trim());
    if (!Number.isFinite(ms) || ms <= 0) {
      throw new CLIError("INVALID_EXPIRY", `--expiry must be a positive integer when numeric.`, ExitCode.USAGE_ERROR);
    }
    return ms;
  }
  return raw;
}

export function groupPermissionsBySpace(permissions: PermissionEntry[]): PermissionEntry[][] {
  const groups = new Map<string, PermissionEntry[]>();
  const rawEntries: PermissionEntry[] = [];
  for (const permission of permissions) {
    if (isRawEncryptionPermission(permission) || isRawCidRevocationPermission(permission)) {
      rawEntries.push(permission);
      continue;
    }
    // Key by address-normalized space so multiple caps on the same space batch
    // into one OpenKey round-trip even when one cap's address is checksummed and
    // another is lowercase. The space NAME stays case-sensitive, so genuinely
    // different names are NOT merged. Entries keep their original space string.
    const key = normalizePkhIdentifier(permission.space ?? "");
    const group = groups.get(key) ?? [];
    group.push(permission);
    groups.set(key, group);
  }
  const grouped = Array.from(groups.values());
  if (grouped.length === 0) {
    return rawEntries.length > 0 ? [rawEntries] : [];
  }
  grouped[0].push(...rawEntries);
  return grouped;
}

export interface PortableGrantProof {
  key: object;
  sessionDid: string;
  expectedOwner?: string;
  /** The profile whose recorded owner `expectedOwner` is; a mismatch names it. */
  ownerProfile?: string;
  expiry?: RequestedExpiry;
  /** The grant's link was a plain paste link that carried the expiryChangeable opt-in: no `expiry` ceiling applies to the signed expiry. */
  expiryChangeable?: boolean;
  /** Agent request: the approval must cover every requested action, or no grant is stored. */
  exactApproval?: boolean;
}

/** A verified OpenKey approval: the portable grant, and the signed session it was verified from. */
export interface OpenKeyApproval {
  delegation: PortableDelegation;
  session: VerifiedScopedSession;
}

/** A portable grant contains only authority from the owner-signed ReCap. */
export function portableFromOpenKeyDelegation(
  data: Record<string, unknown>,
  requested: PermissionEntry[],
  host: string,
  proof: PortableGrantProof,
): PortableDelegation {
  return verifyOpenKeyApproval(data, requested, host, proof).delegation;
}

/** Verify an OpenKey approval against the request; returns the grant and the session that restores it. */
export function verifyOpenKeyApproval(
  data: Record<string, unknown>,
  requested: PermissionEntry[],
  host: string,
  proof: PortableGrantProof,
): OpenKeyApproval {
  const { session, legacyNested } = verifyScopedLogin(data, proof.key, proof.sessionDid, requested, {
    expectedOwner: proof.expectedOwner,
    ...(proof.ownerProfile === undefined ? {} : { ownerProfile: proof.ownerProfile }),
    expiry: proof.expiry,
    ...(proof.expiryChangeable === true ? { expiryChangeable: true } : {}),
    purpose: "grant",
    exactApproval: proof.exactApproval,
  });
  if (legacyNested.length > 0) {
    throw new CLIError(
      "OPENKEY_GRANT_BROADENED",
      "OpenKey signed decrypt inside the space instead of on the raw network. The OpenKey deployment is too old for agent secret reads.",
      ExitCode.PERMISSION_DENIED,
    );
  }
  const returnedSpace = data.spaceId as string; // Bound to the signed proof by verifyScopedLogin.
  const effective = session.permissions;
  // The headline resource is a requested data entry, not the
  // capabilities/read every OpenKey grant carries or a raw network.
  const spaced = effective.filter((permission) =>
    !isRawEncryptionPermission(permission) && !isRawCidRevocationPermission(permission)
  );
  const primary = spaced.find((permission) => permission.service !== "tinycloud.capabilities") ?? spaced[0] ?? effective[0]!;
  const resources = effective.map((permission) => ({
    service: permission.service.slice("tinycloud.".length),
    space: isRawCidRevocationPermission(permission)
      ? permission.space!
      : isVerifiedRawEncryptionPermission(permission) ? "encryption" : permission.space!,
    path: permission.path,
    actions: [...permission.actions],
    ...(permission.caveats === undefined ? {} : { caveats: structuredClone(permission.caveats) }),
  }));
  const ownerParts = session.ownerDid.split(":");
  const delegation: PortableDelegation = {
    cid: data.delegationCid as string,
    delegationHeader: data.delegationHeader as { Authorization: string },
    spaceId: returnedSpace,
    path: primary.path,
    actions: [...primary.actions],
    resources,
    expiry: new Date(session.expiresAt),
    delegateDID: data.verificationMethod as string,
    ownerAddress: ownerParts[4]!,
    chainId: Number(ownerParts[3]),
    host,
    // Verified above; replay rebuilds the CACAO from it before trusting the grant.
    siweProof: { siwe: data.siwe as string, signature: data.signature as string },
  };
  trackApprovalResult(data, delegation);
  return { delegation, session };
}

async function rotateAuthKey(
  profileName: string,
  host: string,
  options: { paste?: boolean; noPopup?: boolean; force?: boolean; renew?: RenewChoice } = {},
): Promise<void> {
  await recoverPendingLogout(profileName);
  const profile = await ProfileManager.getProfile(profileName);
  const posture = resolveProfilePosture(profile);
  const oldDid = profile.sessionDid ?? profile.did;
  const explicitRenew = options.renew === true || typeof options.renew === "number";

  if (posture === "delegate-session") {
    throw new CLIError(
      "ROTATE_DELEGATE_SESSION_UNSUPPORTED",
      `Profile "${profileName}" is a delegated session. Request or import a new owner delegation instead of rotating it locally.`,
      ExitCode.PERMISSION_DENIED,
    );
  }

  if (profile.authMethod === "local" || posture === "local-owner-key") {
    if (explicitRenew) {
      throw new CLIError(
        "INVALID_ARGUMENT",
        "--renew needs OpenKey sign-in through an approval link: it can't be used with a local profile.",
        ExitCode.USAGE_ERROR,
      );
    }
    if (!profile.privateKey) {
      throw new CLIError(
        "LOCAL_OWNER_KEY_REQUIRED",
        `Profile "${profileName}" does not have a local owner private key. Run \`${CLI_NAME} auth login --method local\` first.`,
        ExitCode.AUTH_REQUIRED,
      );
    }

    // The new session replaces the old one in local login's compare-and-commit;
    // if the profile changed meanwhile, the commit refuses and keeps it.
    const result = await handleLocalAuth(profileName, host, {
      emitOutput: false,
      keys: profile.namedKeys?.prefix,
    });
    outputRotationResult(result.profile, profileName, oldDid, "local");
    return;
  }

  if (profile.replication?.prefixes.length) {
    throw new CLIError("V2_REQUIRED",
      "Replica-enabled OpenKey rotation requires an SDK-prepared SIWE v2 handoff; the existing key and session were not changed.",
      ExitCode.AUTH_REQUIRED);
  }

  if (!options.force) await assertShareHistoryAllowsKeyDrop(profileName, "rotate");
  // A `--paste --renew` rotation that ended before the owner's code arrived goes on with its saved request and that request's key.
  const waiting = options.paste === true && explicitRenew && profile.namedKeys === undefined ? await pendingRotationKey(profileName) : undefined;
  const { jwk, did } = waiting !== undefined
    ? { jwk: waiting, did: keyToDID(waiting) }
    : await withSpinner("Generating session key...", async () => generateKey());

  // The session this rotation replaces, read now: the commit overwrites it, and the CLI cannot revoke its delegation.
  const previousNotice = previousSignInNotice(await ProfileManager.getSession(profileName) as Record<string, unknown> | null, profile);

  // key.json is not touched until OpenKey's approval is verified: the new key is held in memory (plain `--paste`) or in the pending
  // request's file, mode 0600 (default flow and `--paste --renew`), and refreshOpenKeySession commits key, session and profile in one
  // compare-and-commit, so a refused or interrupted rotation leaves the old key and login exactly as they were. A concurrent change to the profile makes that commit refuse. A named-keys profile signs in through
  // a prepared session whose key the SDK creates, so it has no key of ours to stage.
  const result = await refreshOpenKeySession(profileName, host, {
    paste: options.paste,
    noPopup: options.noPopup,
    ...(options.renew === undefined ? {} : { renew: options.renew }),
    ...(profile.namedKeys === undefined
      ? { rotation: { jwk, did } }
      : { keys: profile.namedKeys.prefix, expectedOwner: profile.ownerDid }),
  });
  outputRotationResult(result.profile, profileName, oldDid, "openkey");
  // Only a rotation that went through (every refusal and failure threw above) tells the owner that the sign-in it replaced stays live.
  if (previousNotice !== undefined) process.stderr.write(`${previousNotice}\n`);
}

function outputRotationResult(
  profile: ProfileConfig,
  profileName: string,
  oldDid: string,
  authMethod: AuthMethod,
): void {
  outputJson({
    rotated: true,
    profile: profileName,
    oldDid,
    did: profile.did,
    sessionDid: profile.sessionDid ?? null,
    authMethod,
    spaceId: profile.spaceId ?? null,
  });
}

async function persistCurrentLocalSession(
  profileName: string,
  profile: ProfileConfig,
  session: TinyCloudSession | undefined,
  replicaStamp: TinyCloudNode["replicaStamp"],
): Promise<void> {
  if (!session) return;

  await ProfileManager.withLock(profileName, async () => {
    if ((await ProfileManager.getProfile(profileName)).authSignedOut === true) {
      throw new CLIError("PROFILE_CHANGED_DURING_LOGIN",
        "The profile was signed out while the local grant was in flight; its session and key were not restored.",
        ExitCode.ERROR);
    }
    try {
      await lstat(join(profilePath(profileName), REPLICA_LOGOUT_PENDING_FILE));
      throw new CLIError("PROFILE_CHANGED_DURING_LOGIN",
        "A durable logout started while the local grant was in flight; its session and key were not restored.",
        ExitCode.ERROR);
    } catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")) throw error;
    }
    await ProfileManager.setSession(profileName, {
      authMethod: "local",
      address: session.address,
      chainId: session.chainId,
      ownerDid: profile.ownerDid ?? profile.did,
      spaceId: session.spaceId,
      delegationHeader: session.delegationHeader,
      delegationCid: session.delegationCid,
      jwk: session.jwk,
      verificationMethod: session.verificationMethod,
      siwe: session.siwe,
      signature: session.signature,
      ...(replicaStamp === undefined ? {} : { replicaStamp }),
    });
    if (profile.sessionDid !== session.verificationMethod || profile.spaceId !== session.spaceId || profile.namedKeys !== undefined) {
      await ProfileManager.updateProfile(profileName, (current) => withVerifiedNamedKeys({
        ...current,
        sessionDid: session.verificationMethod,
        spaceId: session.spaceId,
      }, session));
    }
  });
}

type LocalAuthResult = {
  profile: ProfileConfig;
  sessionResult: Awaited<ReturnType<typeof localKeySignIn>>;
};

/**
 * Handle local Ethereum key authentication.
 * Generates or reuses a local private key, creates a did:pkh identity,
 * and signs in to TinyCloud directly (no browser needed).
 */
async function handleLocalAuth(
  profileName: string,
  host: string,
  options: { emitOutput?: boolean; replication?: ReplicationLoginOptions; keys?: string } = {},
): Promise<LocalAuthResult> {
  const snapshot = await readProfileSnapshot(profileName);
  const profile = snapshot.profile;
  const posture = profile ? resolveProfilePosture(profile) : null;

  let privateKey: string;
  let address: string;
  let did: string;

  if (profile && (profile.authMethod === "local" || posture === "local-owner-key") && profile.privateKey) {
    // Reuse existing local key
    privateKey = profile.privateKey;
    address = profile.address ?? await deriveAddress(privateKey);
    did = profile.did.startsWith("did:pkh:")
      ? profile.did
      : addressToDID(address, profile.chainId ?? DEFAULT_CHAIN_ID);

    if (isInteractive()) {
      process.stderr.write(theme.muted("Using existing local key") + "\n");
      process.stderr.write(formatField("Address", address) + "\n");
    }
  } else {
    // Generate new local identity
    const identity = await withSpinner("Generating Ethereum key...", async () => {
      return generateLocalIdentity(DEFAULT_CHAIN_ID);
    });

    privateKey = identity.privateKey;
    address = identity.address;
    did = identity.did;

    if (isInteractive()) {
      process.stderr.write("\n" + theme.heading("Local Key Generated") + "\n");
      process.stderr.write(formatField("Address", address) + "\n");
      process.stderr.write(formatField("DID", did) + "\n\n");
    }
  }

  // Named keys: validate the prefix and the node's support before any signature.
  const namedKeys = options.keys === undefined ? undefined : parseKeysPrefix(options.keys, did);
  if (namedKeys !== undefined) await assertNodeSupportsNamedKeys(host);

  // Sign in using the private key
  const sessionResult = await withSpinner("Signing in...", async () => {
    const replication = options.replication ?? profile?.replication;
    return localKeySignIn({
      privateKey,
      host,
      profile: profileName,
      tinycloudRegistryUrl: profile?.tinycloudRegistryUrl,
      ...(namedKeys === undefined ? {} : { keyAbilities: keyAbilitiesFor(namedKeys) }),
      ...(replication?.prefixes.length ? { replication } : {}),
    });
  });
  // TinyCloudNode signs with its own fresh session JWK. Persist that exact
  // key, never an independently generated key that cannot restore the proof.
  const key = sessionResult.jwk;

  const session = {
    authMethod: "local",
    address,
    chainId: DEFAULT_CHAIN_ID,
    ownerDid: did,
    spaceId: sessionResult.spaceId,
    delegationHeader: sessionResult.delegationHeader,
    delegationCid: sessionResult.delegationCid,
    jwk: sessionResult.jwk,
    verificationMethod: sessionResult.verificationMethod,
    siwe: sessionResult.siwe,
    signature: sessionResult.signature,
    ...(sessionResult.replicaStamp === undefined ? {} : { replicaStamp: sessionResult.replicaStamp }),
  };
  const sessionDid = sessionResult.verificationMethod;

  // Update profile
  const updatedProfile = {
    ...profile,
    name: profileName,
    host,
    chainId: DEFAULT_CHAIN_ID,
    spaceName: "default",
    did,
    sessionDid,
    ownerDid: did,
    spaceId: sessionResult.spaceId,
    createdAt: profile?.createdAt ?? new Date().toISOString(),
    posture: profile?.posture ?? "local-owner-key",
    operatorType: profile?.operatorType ?? "human",
    authMethod: "local",
    privateKey,
    address,
    ...(namedKeys === undefined ? {} : { namedKeys }),
  } satisfies ProfileConfig;
  if (namedKeys === undefined) delete (updatedProfile as ProfileConfig).namedKeys;

  await commitLogin(profileName, snapshot, { key, session, profile: updatedProfile });
  if (namedKeys !== undefined && sessionResult.networkReady === false) process.stderr.write(KEYS_FOLDER_NOT_READY);

  if (options.emitOutput ?? true) {
    outputJson({
      authenticated: true,
      profile: profileName,
      did,
      sessionDid,
      address,
      spaceId: sessionResult.spaceId,
      authMethod: "local",
    });
  }

  return { profile: updatedProfile, sessionResult };
}

/**
 * Handle OpenKey (browser-based) authentication. With `permissions`, only the
 * manifest's scope is requested and the signed proof is verified first.
 */
async function handleOpenKeyAuth(
  profileName: string,
  host: string,
  options: OpenKeyLoginOptions = {},
): Promise<boolean> {
  const { profile, delegationData, declined, legacyNested, warnings } = await refreshOpenKeySession(profileName, host, options);

  reportDeclined(declined, legacyNested);
  for (const warning of warnings ?? []) {
    process.stderr.write(
      `${theme.warn("Warning:")} This node does not advertise ${warning.feature}. Sign-in continued without:\n` +
      `${warning.resources.map((resource) => `  ${safeInline(resource)}`).join("\n")}\nDetails: TC-3975\n`,
    );
  }
  await ensureSpaceSetup({ profile: profileName, host }, delegationData, delegationData.permissions as PermissionEntry[] | undefined);
  outputJson({
    authenticated: true,
    profile: profileName,
    did: profile.did,
    spaceId: delegationData.spaceId,
    ownerDid: profile.ownerDid ?? null,
    authMethod: "openkey",
    ...(warnings === undefined ? {} : { warnings }),
    ...(options.permissions
      ? {
          scoped: true,
          host,
          permissions: delegationData.permissions,
          declined,
          expiresAt: delegationData.expiresAt,
          activation: delegationData.hostActivated === true ? "confirmed-by-openkey" : "unverified",
        }
      : {}),
  });
  return (options.replication?.prefixes.length ?? 0) > 0;
}

/** Tell the operator which requested capabilities the owner unchecked or OpenKey signed incorrectly. */
function reportDeclined(declined: PermissionEntry[], signed?: PermissionEntry[]): void {
  if (declined.length === 0) return;
  process.stderr.write(
    `${theme.warn("Not granted in this session:")}\n${declined.map((permission) => `  ${compactPermission(permission)}`).join("\n")}\n`,
  );
  if (declined.some((permission) => isRawEncryptionPermission(permission) &&
    signed?.some((entry) => isRawEncryptionPermission(entry) &&
      !isVerifiedRawEncryptionPermission(entry) &&
      normalizePkhIdentifier(entry.path) === normalizePkhIdentifier(permission.path)))) {
    process.stderr.write(`${theme.warn("OpenKey signed decrypt inside the space; the TinyCloud node refuses that. The OpenKey deployment is too old for agent secret reads.")}\n`);
  }
}
async function persistReplicationLogin(profileName: string, settings: ReplicationLoginOptions): Promise<void> {
  await ProfileManager.updateProfile(profileName, (profile) => {
    const { replication: _previous, ...rest } = profile;
    return settings.prefixes.length === 0
      ? rest
      : {
          ...rest,
          replication: {
            prefixes: [...settings.prefixes],
            ...(settings.allowSecrets === true ? { allowSecrets: true } : {}),
          },
        };
  });
}

function writeReplicationSecretsWarning(): void {
  process.stderr.write(`${theme.warn("Warning:")} replication copies encrypted secret material to this device. The allow-secrets option does not grant decrypt.\n`);
}

type OpenKeyLoginResult = SignInResult & {
  profile: ProfileConfig;
  delegationData: Record<string, unknown>;
  declined: PermissionEntry[];
  legacyNested: PermissionEntry[];
};

interface OpenKeyLoginOptions {
  paste?: boolean;
  noPopup?: boolean;
  /** Manifest scope for first login: one space, verified before persistence. */
  permissions?: PermissionEntry[];
  replication?: ReplicationLoginOptions;
  expiry?: string | number;
  expectedOwner?: string;
  /** Scoped login: replace a live session the approved scope would narrow. */
  replaceSession?: boolean;
  /** Record `host` as the profile host (an explicit `--host`). */
  persistHost?: boolean;
  openKeyAcquisition?: OpenKeyAcquisition;
  /** The reason OpenKey shows the owner on a signed approval request. */
  reason?: string;
  /** Bypass the share-history check that guards replacing the stored session key. */
  force?: boolean;
  /** `--keys` folder: also ask OpenKey to approve named-key create and decrypt there. */
  keys?: string;
  /** This command created the profile (and its key) just before asking OpenKey: a permanent refusal removes them. */
  createdProfile?: CreatedProfile;
  /** `auth rotate`: the new session key; key.json keeps the old key until the approval is verified and committed. */
  rotation?: { jwk: object; did: string };
  /** `--renew` / `--no-renew`: the renewal lease in seconds, `true` for the default lease, `false` for none; unset asks for the default lease on non-paste sign-in and none on `--paste` (see `renewalLeaseFor`). */
  renew?: RenewChoice;
}

/** Only a fresh SDK-prepared, OpenKey-signed owner session may establish replica consent. */
async function refreshPreparedOpenKeySession(params: {
  profileName: string;
  host: string;
  profile: ProfileConfig;
  snapshot: Awaited<ReturnType<typeof readProfileSnapshot>>;
  options: OpenKeyLoginOptions;
  replication: ReplicationLoginOptions;
  permissions: PermissionEntry[] | undefined;
  expectedOwner: string | undefined;
  expiry: RequestedExpiry | undefined;
}): Promise<OpenKeyLoginResult> {
  const { profileName, host, profile, snapshot, options, replication, permissions, expectedOwner, expiry } = params;
  assertNoCaveatLimits(permissions);
  const storedOwner = snapshot.session && snapshot.key && profile.sessionDid
    ? verifySignedSession(snapshot.session, snapshot.key, profile.sessionDid).ownerDid
    : undefined;
  const owner = options.expectedOwner ? canonicalOwnerDid(options.expectedOwner) : storedOwner;
  if (!owner || !permissions) {
    throw new CLIError("V2_REQUIRED",
      "Replica-enabled OpenKey login needs --owner did:pkh:eip155:CHAIN:ADDRESS or a verified existing owner session; a stored profile owner field alone is not proof. No approval was started.",
      ExitCode.AUTH_REQUIRED);
  }
  if (expectedOwner && normalizePkhIdentifier(owner) !== normalizePkhIdentifier(expectedOwner)) {
    const names = ownerMismatchNames(expectedOwner, owner);
    throw new CLIError("OPENKEY_OWNER_MISMATCH", `Profile "${profileName}" belongs to ${names.expected}, and this sign-in is for ${names.actual}. No approval was started. ${anotherAccountSteps()}`, ExitCode.PERMISSION_DENIED);
  }
  const namedKeys = options.keys === undefined ? undefined : parseKeysPrefix(options.keys, canonicalOwnerDid(owner));
  if (namedKeys !== undefined) await assertNodeSupportsNamedKeys(host);
  if (options.force !== true) await assertShareHistoryAllowsKeyDrop(profileName, "login");
  const replicationConfig = createCliReplicationConfig(profileName, replication, { debug: false, quiet: true }, true);
  if (!replicationConfig) throw new CLIError("V2_REQUIRED", "Replica configuration is unavailable; no approval was started.", ExitCode.AUTH_REQUIRED);
  const space = permissions.find((permission) => permission.service === "tinycloud.kv")?.space ?? ownerSpaceId("default", owner);
  const capabilityRequest = composeManifestRequest([{
    app_id: "tc-cli", name: "TinyCloud CLI", space, prefix: "", defaults: false, includePublicSpace: false,
    expiry: `${expiry?.durationMs ?? CLI_DEFAULT_SESSION_EXPIRY_MS}ms`,
    permissions,
  }], { includeAccountRegistryPermissions: false });
  const node = new TinyCloudNode({
    registryCacheStore: createProfileRegistryCacheStore(profileName),
    registrySequenceStore: createProfileRegistrySequenceStore(profileName),
    registryVerdictCache: cliRegistryVerdictCache,
    onRegistryFallback: recordRegistryFallbackWarning,
    tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || profile.tinycloudRegistryUrl,
    host, signer: ownerIdentitySigner(owner), capabilityRequest,
    includeAccountRegistryPermissions: false, autoBootstrapAccount: false,
    replication: replicationConfig,
    ...(namedKeys === undefined ? {} : { additionalRawAbilities: keyAbilitiesFor(namedKeys) }),
    sessionExpirationMs: expiry?.durationMs ?? CLI_DEFAULT_SESSION_EXPIRY_MS,
  });
  let handoff: PreparedOpenKeyHandoff | undefined;
  let preparedDid: string | undefined;
  let handedBackSiwe: string | undefined;
  // An unreadable gate counts as active: a failed attempt then never denies it.
  const gateWasActive = await readGateSnapshot(profilePath(profileName))
    .then((gate) => gate !== undefined && gate.principalHash !== null, () => true);
  try {
    if (namedKeys !== undefined) process.stderr.write(KEYS_APPROVAL_NOTE(namedKeys.prefix));
    const signIn = await node.signInWithOpenKey(async (prepared) => {
      preparedDid = prepared.verificationMethod;
      handoff = await startPreparedOpenKeyHandoff({
        prepared, openKeyHost: resolveOpenKeyHost(profile),
        noPopup: options.noPopup, paste: options.paste, ownerNotice: ownerLinkNotice(profileName, owner),
      });
      return handoff.result.then((result) => {
        handedBackSiwe = result.signedMessage;
        return result;
      });
    }, preparedSignInOptions(expiry));
    const warnings = signIn?.warnings;
    const active = node.restorableSession;
    if (!active || !preparedDid || node.sessionDid !== preparedDid || active.verificationMethod !== preparedDid) {
      throw new CLIError("OPENKEY_SESSION_MISMATCH", "OpenKey signed a different SDK session key; no profile or session was saved.", ExitCode.PERMISSION_DENIED);
    }
    const key = active.jwk;
    const verified = verifyScopedLogin({ ...active }, key, preparedDid, permissions, {
      expectedOwner: owner, ownerProfile: ownerProfileFor(profileName, profile), expiry, ...(namedKeys === undefined ? {} : { namedKeyRow: namedKeys }),
    });
    const grant = namedKeys === undefined ? "none" : namedKeysGrantIn(active.siwe, namedKeys);
    if (grant === "partial") throw partialKeysGrantError();
    const session = {
      ...verified.session,
      ...(node.replicaStamp ? { replicaStamp: node.replicaStamp } : {}),
      authMethod: "openkey",
    };
    const updatedProfile: ProfileConfig = {
      ...profile,
      host: options.persistHost === true || !profile.host ? host : profile.host,
      did: preparedDid, sessionDid: preparedDid,
      posture: profile.posture ?? "owner-openkey",
      operatorType: profile.operatorType ?? "human",
      authMethod: "openkey",
      ownerDid: owner,
      spaceId: active.spaceId,
      replication: {
        prefixes: [...replication.prefixes],
        ...(replication.allowSecrets === true ? { allowSecrets: true } : {}),
      },
    };
    if (namedKeys !== undefined) {
      delete updatedProfile.namedKeys;
      if (grant === "both") updatedProfile.namedKeys = namedKeys;
    }
    await commitLogin(profileName, snapshot, {
      key, session, profile: updatedProfile, durable: true,
      approved: { scope: session.permissions as PermissionEntry[], ownerDid: owner, replaceSession: options.replaceSession === true },
    });
    await handoff?.complete(true);
    announceFirstOwner(profileName, expectedOwner, owner);
    if (namedKeys !== undefined) {
      if (grant === "both") await readyNamedKeysNetwork(node);
      else process.stderr.write(keysNotGrantedAfterLogin(profileName));
    }
    const proposed = warnings === undefined ? permissions : permissions.filter((permission) =>
      !isVerifiedRawEncryptionPermission(permission) || !warnings.some((warning) => warning.resources.includes(permission.path)));
    return {
      profile: updatedProfile, delegationData: session,
      declined: declinedPermissions(proposed, session.permissions as PermissionEntry[], owner),
      legacyNested: verified.legacyNested,
      ...(warnings === undefined ? {} : { warnings }),
    };
  } catch (error) {
    await handoff?.complete(false);
    await undoPreparedAttempt(profileName, node, owner, gateWasActive).catch(() => undefined);
    throw sdkMaxExpiryRefusal(error, expiry === undefined) ?? (namedKeys !== undefined && isNarrowedRecapMismatch(error) &&
      namedKeysGrantIn(handedBackSiwe, namedKeys) === "partial" ? partialKeysGrantError() : error);
  }
}

/**
 * The prepared OpenKey handoff lets the user pick a shorter lifetime than the one this CLI asked for. Telling the SDK
 * so makes it accept and sign with the picked expiry. The CLI ceiling is handed to the SDK too, read when the approval
 * arrives, so an above-ceiling pick is refused before any session is activated; `verifyScopedLogin` still checks an
 * explicit `--expiry` afterwards. The ceiling is `--expiry` + the clock-skew allowance, or, without `--expiry`, the SDK's
 * default 30 day session request + the same allowance, so the default request is held as tightly as an explicit one.
 * The SDK checks every other field of the signed message as before.
 */
function preparedSignInOptions(expiry: RequestedExpiry | undefined) {
  return {
    expiryChangeable: true,
    maxExpiresAt: expiry === undefined ? defaultExpiryLimit : () => expiryLimit(expiry),
  } as const;
}

const KEYS_APPROVAL_NOTE = (folder: string): string =>
  `On the OpenKey page, the row that mentions tinycloud.encryption lets this profile create and use keys in the folder "${folder}/". Keep every row ticked. To sign in without keys, untick that whole row and nothing else; any other change makes OpenKey refuse the sign-in.\n`;

const keysNotGrantedAfterLogin = (profileName: string): string =>
  `You're signed in, but without named keys: the tinycloud.encryption permission wasn't approved. To add them, sign in again with \`${CLI_NAME} --profile ${profileName} auth login --keys <folder>\` and leave the row that mentions tinycloud.encryption ticked.\n`;

const KEYS_FOLDER_NOT_READY = `You're signed in, but your encryption keys aren't set up yet. Try \`${CLI_NAME} keys ensure <folder>/<name>\` again in a minute.\n`;

/** Create the default encryption network when the account has none yet; a failure only means the keys aren't ready. */
async function readyNamedKeysNetwork(node: TinyCloudNode): Promise<void> {
  try {
    await node.ensureEncryptionNetwork();
  } catch {
    process.stderr.write(KEYS_FOLDER_NOT_READY);
  }
}

function isNarrowedRecapMismatch(error: unknown): boolean {
  const text = error instanceof Error ? `${(error as { code?: unknown }).code ?? ""} ${error.message}` : String(error);
  return text.includes("narrowed_recap_mismatch");
}

/**
 * OpenKey sign-in with `--keys <folder>`: the SDK-prepared hand-off carries the folder's key
 * row beside the default session abilities, and the signed ReCap decides what the profile records.
 */
async function refreshPreparedKeysSession(params: {
  profileName: string;
  host: string;
  profile: ProfileConfig;
  snapshot: Awaited<ReturnType<typeof readProfileSnapshot>>;
  options: OpenKeyLoginOptions;
  expectedOwner: string | undefined;
  expiry: RequestedExpiry | undefined;
}): Promise<OpenKeyLoginResult> {
  const { profileName, host, profile, snapshot, options, expectedOwner, expiry } = params;
  const storedOwner = snapshot.session && snapshot.key && profile.sessionDid
    ? verifySignedSession(snapshot.session, snapshot.key, profile.sessionDid).ownerDid
    : undefined;
  const owner = options.expectedOwner
    ? canonicalOwnerDid(options.expectedOwner)
    : storedOwner ?? (profile.ownerDid ? canonicalOwnerDid(profile.ownerDid) : undefined);
  if (!owner) {
    throw new CLIError("OWNER_REQUIRED",
      "The first OpenKey sign-in with `--keys` needs your account: add `--owner did:pkh:eip155:<chain>:<address>`. Nothing was started.",
      ExitCode.AUTH_REQUIRED);
  }
  if (expectedOwner && normalizePkhIdentifier(owner) !== normalizePkhIdentifier(expectedOwner)) {
    const names = ownerMismatchNames(expectedOwner, owner);
    throw new CLIError("OPENKEY_OWNER_MISMATCH", `Profile "${profileName}" belongs to ${names.expected}, and this sign-in is for ${names.actual}. No approval was started. ${anotherAccountSteps()}`, ExitCode.PERMISSION_DENIED);
  }
  // Validate the folder and the node before the hand-off opens.
  const namedKeys = parseKeysPrefix(options.keys!, canonicalOwnerDid(owner));
  await assertNodeSupportsNamedKeys(host);
  if (options.force !== true) await assertShareHistoryAllowsKeyDrop(profileName, "login");
  const node = new TinyCloudNode({
    registryCacheStore: createProfileRegistryCacheStore(profileName),
    registrySequenceStore: createProfileRegistrySequenceStore(profileName),
    registryVerdictCache: cliRegistryVerdictCache,
    onRegistryFallback: recordRegistryFallbackWarning,
    tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || profile.tinycloudRegistryUrl,
    host, signer: ownerIdentitySigner(owner),
    // The owner login asks OpenKey for every action on the default space, plus the named-key row.
    ...ownerFullAccess(),
    additionalRawAbilities: keyAbilitiesFor(namedKeys),
    includeAccountRegistryPermissions: false, autoBootstrapAccount: false,
    sessionExpirationMs: expiry?.durationMs ?? CLI_DEFAULT_SESSION_EXPIRY_MS,
  });
  let handoff: PreparedOpenKeyHandoff | undefined;
  let preparedDid: string | undefined;
  let handedBackSiwe: string | undefined;
  try {
    process.stderr.write(KEYS_APPROVAL_NOTE(namedKeys.prefix));
    await node.signInWithOpenKey(async (prepared) => {
      preparedDid = prepared.verificationMethod;
      handoff = await startPreparedOpenKeyHandoff({
        prepared, openKeyHost: resolveOpenKeyHost(profile),
        noPopup: options.noPopup, paste: options.paste, ownerNotice: ownerLinkNotice(profileName, owner),
      });
      return handoff.result.then((result) => {
        handedBackSiwe = result.signedMessage;
        return result;
      });
    }, preparedSignInOptions(expiry));
    const active = node.restorableSession;
    if (!active || !preparedDid || node.sessionDid !== preparedDid || active.verificationMethod !== preparedDid) {
      throw new CLIError("OPENKEY_SESSION_MISMATCH", "OpenKey signed a different SDK session key; no profile or session was saved.", ExitCode.PERMISSION_DENIED);
    }
    const key = active.jwk;
    const signed = verifySignedSession({ ...active }, key, preparedDid, { expectedOwner: owner, ownerProfile: ownerProfileFor(profileName, profile), expiry });
    const grant = namedKeysGrantIn(active.siwe, namedKeys);
    if (grant === "partial") throw partialKeysGrantError();
    const session = { ...withVerifiedAuthority({ ...active, jwk: key }, signed), authMethod: "openkey" };
    const updatedProfile: ProfileConfig = {
      ...profile,
      host: options.persistHost === true || !profile.host ? host : profile.host,
      did: preparedDid, sessionDid: preparedDid,
      posture: profile.posture ?? "owner-openkey",
      operatorType: profile.operatorType ?? "human",
      authMethod: "openkey",
      ownerDid: signed.ownerDid,
      spaceId: active.spaceId,
    };
    delete updatedProfile.namedKeys;
    if (grant === "both") updatedProfile.namedKeys = namedKeys;
    await commitLogin(profileName, snapshot, { key, session, profile: updatedProfile });
    await handoff?.complete(true);
    if (grant === "both") await readyNamedKeysNetwork(node);
    if (grant === "none") {
      process.stderr.write(keysNotGrantedAfterLogin(profileName));
    }
    return { profile: updatedProfile, delegationData: session, declined: [], legacyNested: [] };
  } catch (error) {
    await handoff?.complete(false);
    await node.replication?.close();
    throw sdkMaxExpiryRefusal(error, expiry === undefined) ?? (isNarrowedRecapMismatch(error) &&
      namedKeysGrantIn(handedBackSiwe, namedKeys) === "partial" ? partialKeysGrantError() : error);
  }
}

/**
 * A failed prepared login undoes only what that attempt established. It never denies a gate that
 * was already active: that is the session it meant to replace, and a deny there would let the next
 * start erase its unsynced writes. Only when this attempt itself bound an inactive gate to the owner,
 * and no committed session holds it, is that binding denied again. Otherwise it only stops its
 * replica runtime; it saved no key or session.
 */
async function undoPreparedAttempt(
  profileName: string, node: TinyCloudNode, owner: string, gateWasActive: boolean,
): Promise<void> {
  if (!gateWasActive) {
    const undone = await ProfileManager.withLock(profileName, async () => {
      const gate = await readGateSnapshot(profilePath(profileName));
      if (gate === undefined || gate.principalHash !== await principalHashOf(gate.salt, owner)) return false;
      if (await ProfileManager.getSession(profileName) !== null) return false;
      await node.signOut();
      return true;
    }, { requireProfile: true });
    if (undone) return;
  }
  await node.replication?.close();
}

/** The profile as `auth rotate` leaves it once the new key's approval is committed: the new session DID, and no named-keys row. */
function rotatedProfile(current: ProfileConfig, host: string, did: string): ProfileConfig {
  const { namedKeys: _rotated, ...currentFields } = current;
  return {
    ...currentFields,
    host,
    did,
    sessionDid: did,
    posture: current.posture ?? "owner-openkey",
    operatorType: current.operatorType ?? "human",
    authMethod: "openkey",
  };
}

export async function refreshOpenKeySession(
  profileName: string,
  host: string,
  options: OpenKeyLoginOptions = {},
): Promise<OpenKeyLoginResult> {
  await recoverPendingLogout(profileName);
  // Acquisition must reuse a matching pending result before save-then-ACK retires it.
  const snapshot = await readProfileSnapshot(profileName);
  // A missing profile is PROFILE_NOT_FOUND, not a missing key: `tc init` alone
  // would create the default profile instead of this one.
  const storedProfile = snapshot.profile ?? await ProfileManager.getProfile(profileName);
  // `auth rotate`: the profile as the rotation will leave it, held in memory until the approval is verified and committed.
  const profile = options.rotation === undefined ? storedProfile : rotatedProfile(storedProfile, host, options.rotation.did);
  // Resolve before consent so an invalid scope, --expiry, owner conflict or
  // live session in use never opens OpenKey.
  const expiry = options.expiry === undefined ? undefined : parseRequestedExpiry(options.expiry);
  const openKeyExpiry = expiry === undefined ? undefined : openKeyExpiryParam(expiry);
  const expectedOwner = expectedOwnerFor(profileName, profile, options.expectedOwner);
  const replication = options.replication ?? profile.replication ?? { prefixes: [] };
  const previousSession = options.replication === undefined && profile.replication?.prefixes.length
    ? await ProfileManager.getSession(profileName) as Record<string, unknown> | null
    : null;
  const rememberedPermissions = Array.isArray(previousSession?.permissions)
    ? previousSession.permissions as PermissionEntry[]
    : undefined;
  const baseRequest = options.permissions ?? rememberedPermissions;
  const requested = buildReplicationLoginRequest(baseRequest, {
    ...replication,
    ownerOpenKey: resolveProfilePosture(profile) === "owner-openkey",
    ...(expectedOwner === undefined ? {} : { ownerDid: expectedOwner }),
  });
  if (requested !== undefined) validateLoginPermissions(requested);
  const permissions = requested === undefined ? undefined : scopedLoginPermissions(requested);
  if (permissions !== undefined) {
    assertNotLocalOwner(profileName, profile, "Scoped browser login");
  }
  // A renewal lease is asked for only in the signed approval request: the prepared hand-offs (--keys, replication)
  // cannot carry the owner's lease, so they ask for none, and a named --renew there is refused. With --paste, plain
  // `--paste` keeps the non-expiring `/delegate` link; `--paste --renew` uses the signed request collected by code.
  const approvalRequestPath = replication.prefixes.length === 0 && options.keys === undefined;
  const explicitRenew = options.renew === true || typeof options.renew === "number";
  if (!approvalRequestPath && explicitRenew) {
    throw new CLIError("INVALID_ARGUMENT", "--renew needs OpenKey sign-in through an approval link: it can't be used with --keys or --replication-prefix.", ExitCode.USAGE_ERROR);
  }
  // Plain `--paste` (without `--renew`) keeps the non-expiring `/delegate` link with no renewal lease.
  // Sign-ins OpenKey treats as sensitive (secrets, decrypt, ...) are never renewed by default; a named --renew beside them asks for its length, at most 30 days
  // (see `renewalChoiceFor`). Refused here, before OpenKey is asked.
  const effectiveRenew: RenewChoice = options.paste === true && !explicitRenew ? false : options.renew;
  const renewalLeaseSeconds = approvalRequestPath
    ? renewalLeaseFor(renewalChoiceFor(effectiveRenew, permissions ?? ownerLoginPermissions(expectedOwner), expectedOwner), grantLifetimeSeconds(openKeyExpiry))
    : undefined;
  // A leased sign-in without encryption or secrets is standing access, so OpenKey starts its renewal box ticked
  // (TC-4600); beside them it stays a task, unticked, behind OpenKey's sensitive confirm.
  const renewalPurpose = renewalLeaseSeconds !== undefined && !renewalIsSensitive(permissions ?? ownerLoginPermissions(expectedOwner), expectedOwner)
    ? "standing" as const
    : undefined;
  // Only the plain paste link (--paste with no renewal lease) carries the expiryChangeable opt-in. The prepared logins
  // (replica, --keys) and the signed approval request, with or without --paste, keep the --expiry ceiling.
  const plainPasteLink = options.paste === true && approvalRequestPath && renewalLeaseSeconds === undefined;
  if (permissions !== undefined && options.replaceSession !== true) {
    // An opted-in link lets the user pick the lifetime, so `--expiry` is not a lifetime this login will have. Do not
    // refuse before consent for "shortening" a live session on that guess: the commit re-checks with the signed expiry.
    const estimatedExpiry = expiry === undefined || plainPasteLink ? undefined : new Date(Date.now() + expiry.durationMs).toISOString();
    assertSessionReplaceable(profileName, snapshot, expectedOwner, permissions, estimatedExpiry);
  }
  if (options.keys !== undefined && replication.prefixes.length === 0) {
    return refreshPreparedKeysSession({ profileName, host, profile, snapshot, options, expectedOwner, expiry });
  }
  if (replication.prefixes.length > 0) {
    return refreshPreparedOpenKeySession({
      profileName, host, profile, snapshot, options, replication, permissions, expectedOwner, expiry,
    });
  }

  // A logged-out nonreplica profile has no restorable signer. Keep the
  // candidate private key in memory until the signed OpenKey result verifies
  // and commitLogin atomically writes the key, session and matching DID. A
  // rotation's new key is held the same way (in the pending request's file, mode 0600, on the approval-request path): the old key
  // and login stay until then.
  const pendingKey = snapshot.key === null ? await pendingApprovalKey(profileName) : undefined;
  const fresh = snapshot.key === null && pendingKey === undefined && options.rotation === undefined ? generateKey() : null;
  const key = options.rotation?.jwk ?? snapshot.key ?? pendingKey ?? fresh!.jwk;
  const sessionDid = options.rotation?.did ?? fresh?.did ?? (pendingKey ? keyToDID(pendingKey) : profile.sessionDid ?? profile.did);
  const requestDid = (fresh || pendingKey) && profile.did.startsWith("did:key:") ? sessionDid : profile.did;

  // OpenKey made the delegation before this command verifies it: a permanent refusal in the approval or the checks below
  // drops the saved approval, deletes a key this command created, and tells the owner how to revoke the grant.
  const site = {
    profileName, key, storedKey: snapshot.key,
    ...(options.createdProfile === undefined ? {} : { createdProfile: options.createdProfile }),
    ...(options.rotation === undefined ? {} : { rotation: true, resumable: options.paste === true && renewalLeaseSeconds !== undefined }),
  };
  const committed = await refusing(site, async (seen) => {
  // Start browser auth flow
  const acquireOpenKey = options.openKeyAcquisition ?? startAuthFlow;
  const delegationData = await acquireOpenKey(requestDid, {
    profileName,
    expectedOwner,
    paste: options.paste,
    noPopup: options.noPopup,
    jwk: key,
    host,
    openkeyHost: resolveOpenKeyHost(profile),
    // A plain login sends the default abilities plus delegation/list explicitly. With a pinned
    // owner (or --owner) the space is that owner's, so OpenKey preselects its key; the signed
    // owner is verified below.
    permissions: permissions ?? ownerLoginPermissions(expectedOwner),
    expiry: openKeyExpiry,
    // The plain paste link lets the user pick the lifetime; the signed result has no `--expiry` ceiling.
    ...(plainPasteLink ? { expiryChangeable: true } : {}),
    ...(options.reason ? { reason: options.reason } : {}),
    ...(renewalLeaseSeconds === undefined ? {} : { renewalLeaseSeconds }),
    ...(renewalPurpose === undefined ? {} : { renewalPurpose }),
  });
  seen.result = delegationData;

  // Login persists only signed, verified authority: the owner, permissions,
  // expiry and space all come from OpenKey's proof for this profile's key.
  // The saved session always signs with key.json's key, the one the proof was
  // verified against; a JWK the callback echoes is never trusted (TC-1053).
  let sanitizedSession: Record<string, unknown>;
  let verifiedOwner: string | undefined;
  let declined: PermissionEntry[] = [];
  let legacyNested: PermissionEntry[] = [];
  if (permissions) {
    const verified = verifyScopedLogin(delegationData, key, sessionDid, permissions, { expectedOwner, ownerProfile: ownerProfileFor(profileName, profile), expiry, ...(plainPasteLink ? { expiryChangeable: true } : {}) });
    sanitizedSession = verified.session;
    legacyNested = verified.legacyNested;
    verifiedOwner = sanitizedSession.ownerDid as string;
    declined = declinedPermissions(permissions, sanitizedSession.permissions as PermissionEntry[], verifiedOwner);
  } else {
    // A delegation without a verifiable proof for this key is refused, never saved (TC-1053).
    const signed = verifySignedSession(delegationData, key, sessionDid, { expectedOwner, ownerProfile: ownerProfileFor(profileName, profile), expiry, ...(plainPasteLink ? { expiryChangeable: true } : {}) });
    // The session's space must belong to the signing owner, as on the scoped path.
    const spaceId = String(delegationData.spaceId);
    if (normalizePkhIdentifier(ownerSpaceId(spaceId.split(":").at(-1) ?? "", signed.ownerDid)) !== normalizePkhIdentifier(spaceId)) {
      throw new CLIError("OPENKEY_SCOPE_MISMATCH", "The approved session is for a space the signing account doesn't own. No session was saved.", ExitCode.PERMISSION_DENIED);
    }
    verifiedOwner = signed.ownerDid;
    sanitizedSession = withVerifiedAuthority({ ...delegationData, jwk: key }, signed);
  }
  // The owner's renewal lease is saved with the session only when the approval result's lease verified and was admitted.
  const renewal = approvalRenewalOf(delegationData);
  if (renewal) sanitizedSession = { ...sanitizedSession, renewal };

  // OpenKey's unsigned `primary` flag describes the key that signed, so it is
  // recorded only beside a verified owner.
  const ownerKeyPrimary = verifiedOwner === undefined ? undefined : openKeyPrimaryFlag(delegationData);
  const updatedProfile: ProfileConfig = withOwnerKeyPrimary({
    ...profile,
    host: options.persistHost === true || !profile.host ? host : profile.host,
    did: requestDid,
    sessionDid,
    posture: profile.posture ?? "owner-openkey",
    operatorType: profile.operatorType ?? "human",
    authMethod: "openkey" as const,
    ...(typeof sanitizedSession.spaceId === "string" ? { spaceId: sanitizedSession.spaceId } : {}),
    ...(verifiedOwner === undefined ? {} : { ownerDid: verifiedOwner }),
  }, ownerKeyPrimary);
  delete updatedProfile.namedKeys;

  await commitLogin(profileName, snapshot, {
    key,
    session: sanitizedSession,
    profile: updatedProfile,
    durable: approvalResultNeedsAck(delegationData),
    ...(permissions && verifiedOwner
      ? { approved: { scope: sanitizedSession.permissions as PermissionEntry[], ownerDid: verifiedOwner, replaceSession: options.replaceSession === true } }
      : {}),
  });
  return { delegationData, sanitizedSession, verifiedOwner, ownerKeyPrimary, updatedProfile, declined, legacyNested };
  });
  // Committed: nothing below is a refusal of the owner's approval.
  const renewalChoice = approvalRenewalChoiceOf(committed.delegationData);
  await completeApprovalResult(profileName, committed.delegationData);
  // A rotation is committed: the keys of earlier code-collected rotation requests of this profile can no longer be used.
  if (options.rotation !== undefined) await dropStaleCodeRequestKeys(profileName).catch(() => undefined);
  if (renewalChoice === "finite") {
    process.stderr.write(`The owner approved this sign-in without renewal, so it ends at ${String(committed.sanitizedSession.expiresAt)}. Sign in again after that.\n`);
  }
  warnIfNotPrimaryKey(committed.verifiedOwner, committed.ownerKeyPrimary);
  announceFirstOwner(profileName, expectedOwner, committed.verifiedOwner);

  return { profile: committed.updatedProfile, delegationData: committed.sanitizedSession, declined: committed.declined, legacyNested: committed.legacyNested };
}
