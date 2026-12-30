import {
  principalHashOf,
  readGateSnapshot,
  readLogoutGate,
  removeProfileReplicas
} from "./chunk-HK2UV2GS.js";
import {
  clearApprovalCoordination
} from "./chunk-P2B7L2VY.js";
import {
  REPLICATION_DIAGNOSTIC_FILES,
  createCliReplicationConfig
} from "./chunk-D2SJFIIY.js";
import {
  cliRegistryVerdictCache
} from "./chunk-ZEZ2XNH6.js";
import {
  replayAdditionalDelegations
} from "./chunk-NB5I537V.js";
import {
  sessionExpiredError
} from "./chunk-FDB6BESK.js";
import {
  ProfileManager,
  resolveProfilePosture
} from "./chunk-XJDDKQ6V.js";
import {
  syncAuthCredentialFiles
} from "./chunk-RV3VTREU.js";
import {
  CLIError,
  registerReplication,
  wrapError
} from "./chunk-XTT4UTGB.js";
import {
  CLI_DEFAULT_SESSION_EXPIRY_MS,
  DEFAULT_HOST,
  ExitCode,
  PROFILE_COMMIT_LOCK_TIMEOUT_MS,
  recordRegistryFallbackWarning,
  recordWarnings
} from "./chunk-3RSXBCGK.js";

// src/lib/sdk.ts
import { createProfileRegistryCacheStore, createProfileRegistrySequenceStore, profilePath as profilePath2 } from "@tinycloud/operations/state";
import { TinyCloudNode, signedCompactUcanExpiry } from "@tinycloud/node-sdk";
import { ownerFullAccess } from "@tinycloud/sdk-core";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { liveStoredLease, ownerSessionLacksProof, restoreStoredSession } from "@tinycloud/operations/profile";

// src/auth/delegation-expiry.ts
function delegationExpiredError() {
  return new CLIError("DELEGATION_EXPIRED", "The delegation has expired.", ExitCode.ERROR);
}
function isActivationExpiry(error) {
  return typeof error === "object" && error !== null && "reason" in error && error.reason === "expired";
}

// src/lib/retry-policy.ts
function cliRetryPolicy() {
  return process.env.TINYCLOUD_RETRY === "0" ? { retryPolicy: { maxAttempts: 1 } } : {};
}

// src/lib/logout-pending.ts
import { lstat, open, readFile, rm } from "fs/promises";
import { join } from "path";
import { createProfileReplicaPurge, logoutPrincipalDigest, REPLICA_LOGOUT_PENDING_FILE, RESTORED_GATE_MESSAGE } from "@tinycloud/node-sdk";
import { namedProfilePath, profilePath } from "@tinycloud/operations/state";
import { REPLICA_GATE_FILE } from "@tinycloud/sdk-services/kv/replication/contractConstants";
function profilePurge(name) {
  return createProfileReplicaPurge({
    profileDir: profilePath(name),
    guard: (section) => ProfileManager.withLock(name, section, { requireProfile: true }),
    diagnosticFiles: REPLICATION_DIAGNOSTIC_FILES
  });
}
async function eraseApprovedLegacyReplicas(name, inventory) {
  const isLegacy = (path) => path === "replicas" || path.startsWith("replicas/");
  return removeProfileReplicas(name, {
    discardLocalChanges: inventory.discardLocalChanges,
    approvedUnknown: inventory.approvedUnknown.filter((entry) => isLegacy(entry.path)),
    knownRoots: inventory.knownRoots.filter((entry) => isLegacy(entry.path)),
    knownEntries: inventory.knownEntries.filter((entry) => isLegacy(entry.path)),
    missingDatabases: inventory.missingDatabases.filter(isLegacy)
  });
}
async function finishLegacyReplicaCleanup(name, approval, discardLocalChanges = false) {
  const removed = approval ? await eraseApprovedLegacyReplicas(name, {
    discardLocalChanges,
    approvedUnknown: discardLocalChanges ? approval.unknownEntries : [],
    knownRoots: approval.knownRoots,
    knownEntries: approval.knownEntries,
    missingDatabases: approval.missingDatabases
  }) : await removeProfileReplicas(name);
  const { legacyReplicaCleanup: _pending, ...profile } = await ProfileManager.getProfile(name);
  await ProfileManager.setProfileDurable(name, profile);
  return removed;
}
async function gateHeldByAnotherAccount(name, principal) {
  const read = await readLogoutGate(profilePath(name));
  if (read === void 0) return false;
  const { state } = read;
  const hash = await principalHashOf(state.salt, principal);
  return state.principalHash !== null ? state.principalHash !== hash : state.eraseDeferred && state.deferredPrincipalHash !== hash;
}
function assertPendingLogoutOwner(name, principalDigest, principal) {
  if (principalDigest === logoutPrincipalDigest(principal)) return;
  throw new CLIError(
    "REPLICA_GATED",
    `The pending logout on profile "${name}" belongs to a different principal than the current session; credentials, replica files and the logout marker were left unchanged, and local replica reads stay blocked. Contact support to finish it.`,
    ExitCode.ERROR
  );
}
async function assertPendingRemoteLogoutSession(name, expected) {
  if (expected.marker.remotePending !== true) {
    throw new CLIError("REPLICA_GATED", "Remote revocation is not pending for this profile.", ExitCode.ERROR);
  }
  await ProfileManager.withLock(name, async () => {
    const profile = await ProfileManager.getProfile(name);
    const session = await ProfileManager.getSession(name);
    if (profile.authSignedOut === true || !session || !("ownerDid" in session) || session.ownerDid !== expected.ownerDid || !("delegationCid" in session) || session.delegationCid !== expected.sessionCid) {
      throw new CLIError(
        "PROFILE_CHANGED_DURING_REVOKE",
        "The retained revocation session changed; no online request was attempted.",
        ExitCode.ERROR
      );
    }
    const purge = profilePurge(name);
    if (!await purge.remotePendingLogout({ principal: expected.ownerDid })) {
      throw new CLIError(
        "REPLICA_GATED",
        "The original denied remote revocation marker is absent; no online request was attempted.",
        ExitCode.ERROR
      );
    }
    const approval = await purge.preflightLogout({ principal: expected.ownerDid, discardLocalChanges: true });
    const marker = await purge.prepareLogoutPending({
      principal: expected.ownerDid,
      approval,
      discardLocalChanges: expected.marker.discardLocalChanges === true,
      remotePending: true
    });
    if (marker === null || JSON.stringify(marker) !== JSON.stringify(expected.marker)) {
      throw new CLIError(
        "REPLICA_GATED",
        "The approved remote revocation marker changed; no online request was attempted.",
        ExitCode.ERROR
      );
    }
  }, { requireProfile: true });
}
function logoutKeepsKey(profile) {
  return resolveProfilePosture(profile) === "delegate-session" && profile.legacyReplicaCleanup !== true;
}
async function clearProfileCredentials(name, syncDirectory = false, legacyCleanup = false, keepKey = false) {
  await ProfileManager.withLock(name, async () => {
    const profile = await ProfileManager.getProfile(name);
    const { namedKeys: _namedKeys, authKeyRetained: _authKeyRetained, ...signedOutProfile } = profile;
    await rm(join(profilePath(name), "approval-pending.json"), { force: true });
    await clearApprovalCoordination(name);
    await ProfileManager.setProfileDurable(name, {
      ...signedOutProfile,
      authSignedOut: true,
      ...keepKey ? { authKeyRetained: true } : {},
      ...legacyCleanup ? { legacyReplicaCleanup: true } : {}
    });
    let failed = false;
    let error;
    if (!keepKey) {
      try {
        await ProfileManager.removeKey(name);
      } catch (cause) {
        failed = true;
        error = cause;
      }
    }
    try {
      await ProfileManager.clearSession(name);
    } catch (cause) {
      if (!failed) error = cause;
      failed = true;
    }
    if (failed) throw error;
    if (syncDirectory) {
      const directory = await open(profilePath(name), "r");
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    }
  }, { requireProfile: true });
}
async function finishSignedOutCredentialRemoval(name) {
  const profile = await ProfileManager.getProfile(name).catch((error) => {
    if (error instanceof CLIError && error.code === "PROFILE_NOT_FOUND") return null;
    throw error;
  });
  if (profile?.authSignedOut !== true) return;
  for (const file of profile.authKeyRetained === true ? ["session.json"] : ["session.json", "key.json"]) {
    try {
      await lstat(join(profilePath(name), file));
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    await ProfileManager.withLock(name, async () => {
      const current = await ProfileManager.getProfile(name);
      if (current.authSignedOut === true) {
        await clearProfileCredentials(name, true, false, current.authKeyRetained === true);
      }
    }, { requireProfile: true });
    return;
  }
}
async function recoverPendingLogout(name) {
  try {
    await lstat(join(profilePath(name), REPLICA_LOGOUT_PENDING_FILE));
  } catch (error) {
    if (typeof error !== "object" || error === null || !("code" in error) || error.code !== "ENOENT") throw error;
    await finishSignedOutCredentialRemoval(name);
    try {
      await lstat(profilePath(name));
    } catch (missing) {
      if (typeof missing === "object" && missing !== null && "code" in missing && missing.code === "ENOENT") return;
      throw missing;
    }
    const profile = await ProfileManager.getProfile(name).catch((profileError) => {
      if (profileError instanceof CLIError && profileError.code === "PROFILE_NOT_FOUND") return null;
      throw profileError;
    });
    if (!profile) {
      for (const child of [REPLICA_GATE_FILE, "replicas", "replication"]) {
        try {
          await lstat(join(profilePath(name), child));
        } catch (childError) {
          if (typeof childError === "object" && childError !== null && "code" in childError && childError.code === "ENOENT") continue;
          throw childError;
        }
        throw new CLIError(
          "REPLICA_GATED",
          `Profile "${name}" is missing its settings but retains replica state (${child}); refuse implicit recovery.`,
          ExitCode.ERROR
        );
      }
      return;
    }
    if (profile.authSignedOut === true && profile.legacyReplicaCleanup === true) {
      await ProfileManager.withLock(name, async () => {
        const current = await ProfileManager.getProfile(name);
        if (current.authSignedOut === true && current.legacyReplicaCleanup === true) await finishLegacyReplicaCleanup(name);
      }, { requireProfile: true });
    }
    let remaining;
    try {
      remaining = (await readGateSnapshot(profilePath(name)))?.intents.length ?? 0;
    } catch (error2) {
      throw new CLIError(
        "REPLICA_PURGE_FAILED",
        `The replica gate is unreadable without a logout marker; network restore and local replica reads remain blocked.${error2 instanceof Error ? ` ${error2.message}` : ""}`,
        ExitCode.ERROR,
        { failed: [{ id: "logout", code: "gate_unavailable" }], remaining: 1 }
      );
    }
    if (remaining) {
      throw new CLIError(
        "REPLICA_PURGE_FAILED",
        `The replica gate has ${remaining} pending purge intents without a logout marker; network restore is blocked.`,
        ExitCode.ERROR,
        { remaining }
      );
    }
    return;
  }
  const report = await ProfileManager.withLock(name, async () => {
    const unreadable = (file) => new CLIError(
      "REPLICA_GATED",
      `A logout is pending on profile "${name}", but its ${file === "profile.json" ? "profile" : "session"} file ${join(namedProfilePath(name), file)} is unreadable; credentials, replica files and the logout marker were left unchanged, and local replica reads stay blocked.`,
      ExitCode.ERROR
    );
    try {
      await ProfileManager.getProfile(name);
    } catch {
      throw unreadable("profile.json");
    }
    let session;
    try {
      session = await ProfileManager.getSession(name);
    } catch {
      throw unreadable("session.json");
    }
    if (session) {
      const marker = await readFile(join(profilePath(name), REPLICA_LOGOUT_PENDING_FILE), "utf8").then((text) => {
        try {
          return JSON.parse(text);
        } catch {
          return null;
        }
      }, () => null);
      if (typeof marker === "object" && marker !== null && "principalDigest" in marker && typeof marker.principalDigest === "string") {
        const profile = await ProfileManager.getProfile(name);
        const owner = "ownerDid" in session && typeof session.ownerDid === "string" ? session.ownerDid : void 0;
        assertPendingLogoutOwner(name, marker.principalDigest, owner ?? profile.ownerDid ?? profile.did);
      }
    }
    return profilePurge(name).recoverLogoutPending({
      signal: new AbortController().signal,
      clearCredentials: () => clearProfileCredentials(name),
      eraseLegacyReplicas: async (inventory) => {
        await eraseApprovedLegacyReplicas(name, inventory);
      }
    });
  }, { requireProfile: true });
  refuseRestoredGate(report);
  if (report.failed.length || report.remaining) {
    throw new CLIError(
      "REPLICA_PURGE_FAILED",
      `A durable logout is pending (${report.failed.map(({ code }) => code).join(", ") || `${report.remaining} intents remaining`}). Network restore and replica reads remain blocked; retry this command to complete credential and replica cleanup.`,
      ExitCode.ERROR,
      { failed: report.failed, remaining: report.remaining }
    );
  }
}
function refuseRestoredGate(report) {
  if (report.failed.some(({ code }) => code === "gate_restored")) {
    throw new CLIError("REPLICA_GATED", RESTORED_GATE_MESSAGE, ExitCode.ERROR, { failed: report.failed });
  }
}

// src/lib/sdk.ts
function configuredRegistryUrl(contextUrl, profile) {
  const envUrl = process.env.TC_REGISTRY_URL;
  if (typeof envUrl === "string" && envUrl.length > 0) return envUrl;
  if (typeof contextUrl === "string" && contextUrl.length > 0) return contextUrl;
  const profileUrl = profile?.tinycloudRegistryUrl;
  return typeof profileUrl === "string" && profileUrl.length > 0 ? profileUrl : void 0;
}
function jwkHasPrivateParameter(jwk) {
  if (!jwk || typeof jwk !== "object") return false;
  const d = jwk.d;
  return typeof d === "string" && d.length > 0;
}
function selectSignerJwk(sessionJwk, key) {
  if (jwkHasPrivateParameter(sessionJwk)) {
    return sessionJwk;
  }
  return key ?? void 0;
}
function signerJwkForProfile(profileName, sessionJwk, key) {
  const jwk = selectSignerJwk(sessionJwk, key);
  if (jwkHasPrivateParameter(jwk)) {
    return jwk;
  }
  throw new CLIError(
    "AUTH_REQUIRED",
    `Profile "${profileName}" cannot restore its session because its private key material is missing.`,
    ExitCode.AUTH_REQUIRED,
    {
      hint: `Sign in again with: ${CLI_NAME} --profile ${profileName} auth login --method openkey`
    }
  );
}
function signedLifetimePassed(delegation) {
  const authorization = delegation.delegationHeader?.Authorization;
  const expiry = typeof authorization === "string" ? signedCompactUcanExpiry(authorization) : void 0;
  return expiry !== void 0 && expiry.getTime() <= Date.now();
}
async function restoreProfileSession(node, profileName, profile, sessionData, stored) {
  const posture = profile === null ? void 0 : resolveProfilePosture(profile);
  if (ownerSessionLacksProof(sessionData, profile)) {
    throw sessionExpiredError(profileName, posture);
  }
  try {
    await restoreStoredSession(node, sessionData, stored);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "AUTH_EXPIRED") {
      throw sessionExpiredError(profileName, posture);
    }
    throw error;
  }
}
function persistedSessionData(profileName, profile, session, key) {
  return {
    delegationHeader: session.delegationHeader,
    delegationCid: session.delegationCid,
    spaceId: session.spaceId,
    jwk: signerJwkForProfile(profileName, session.jwk, key),
    verificationMethod: session.verificationMethod ?? profile.sessionDid ?? profile.did,
    address: session.address,
    chainId: session.chainId,
    siwe: session.siwe,
    signature: session.signature,
    replicaStamp: session.replicaStamp
  };
}
async function restoreProfileSessionNode(ctx) {
  await recoverPendingLogout(ctx.profile);
  const profile = await ProfileManager.getProfile(ctx.profile);
  const session = await ProfileManager.getSession(ctx.profile);
  if (!session) return { unavailable: "session_missing" };
  if (typeof session.delegationCid !== "string" || typeof session.spaceId !== "string" || session.delegationHeader === null || typeof session.delegationHeader !== "object" || !("Authorization" in session.delegationHeader) || typeof session.delegationHeader.Authorization !== "string") {
    return { unavailable: "session_invalid" };
  }
  if (typeof session.expiresAt === "string" && Date.parse(session.expiresAt) <= Date.now() && liveStoredLease(session) === void 0) {
    return { unavailable: "session_expired" };
  }
  const key = await ProfileManager.getKey(ctx.profile);
  try {
    const tinycloudRegistryUrl = configuredRegistryUrl(ctx.tinycloudRegistryUrl, profile);
    const node = new TinyCloudNode({
      registryCacheStore: createProfileRegistryCacheStore(ctx.profile),
      registrySequenceStore: createProfileRegistrySequenceStore(ctx.profile),
      registryVerdictCache: cliRegistryVerdictCache,
      onRegistryFallback: recordRegistryFallbackWarning,
      ...tinycloudRegistryUrl === void 0 ? {} : { tinycloudRegistryUrl },
      host: ctx.host,
      ...profile.authMethod === "local" && profile.privateKey ? { privateKey: profile.privateKey, ...ownerFullAccess() } : {},
      sessionExpirationMs: CLI_DEFAULT_SESSION_EXPIRY_MS
    });
    await restoreProfileSession(node, ctx.profile, profile, persistedSessionData(ctx.profile, profile, session, key), session);
    return { node };
  } catch (error) {
    if (error instanceof CLIError && error.metadata?.reason === "session_expired") {
      return { unavailable: "session_expired" };
    }
    return { unavailable: "session_invalid" };
  }
}
async function storedSessionVerifiesLocally(profileName) {
  const profile = await ProfileManager.getProfile(profileName).catch(() => null);
  if (profile === null) return true;
  const local = profile.authMethod === "local" && typeof profile.privateKey === "string";
  await recoverPendingLogout(profileName);
  try {
    const session = await ProfileManager.getSession(profileName);
    if (!session || typeof session.delegationCid !== "string" || typeof session.spaceId !== "string" || session.delegationHeader === null || typeof session.delegationHeader !== "object" || !("Authorization" in session.delegationHeader) || typeof session.delegationHeader.Authorization !== "string") return true;
    const key = await ProfileManager.getKey(profileName);
    const tinycloudRegistryUrl = configuredRegistryUrl(void 0, profile);
    const node = new TinyCloudNode({
      registryCacheStore: createProfileRegistryCacheStore(profileName),
      registrySequenceStore: createProfileRegistrySequenceStore(profileName),
      registryVerdictCache: cliRegistryVerdictCache,
      onRegistryFallback: recordRegistryFallbackWarning,
      ...cliRetryPolicy(),
      ...tinycloudRegistryUrl === void 0 ? {} : { tinycloudRegistryUrl },
      host: profile.host ?? DEFAULT_HOST,
      ...local ? { privateKey: profile.privateKey, ...ownerFullAccess() } : {},
      sessionExpirationMs: CLI_DEFAULT_SESSION_EXPIRY_MS
    });
    await restoreProfileSession(node, profileName, profile, persistedSessionData(profileName, profile, session, key), session);
    return true;
  } catch {
    return false;
  }
}
async function createSDKInstance(ctx, options) {
  if (options?.pendingRemoteLogout) {
    await assertPendingRemoteLogoutSession(ctx.profile, options.pendingRemoteLogout);
  } else {
    await recoverPendingLogout(ctx.profile);
  }
  const storedProfile = options?.privateKey ? await ProfileManager.getProfile(ctx.profile).catch(() => null) : await ProfileManager.getProfile(ctx.profile);
  if (storedProfile?.authSignedOut === true && !options?.privateKey) {
    throw new CLIError(
      "AUTH_REQUIRED",
      `Profile "${ctx.profile}" was explicitly signed out. Run \`${CLI_NAME} --profile ${ctx.profile} auth login\` to establish a new session.`,
      ExitCode.AUTH_REQUIRED
    );
  }
  const profile = storedProfile?.authSignedOut === true ? null : storedProfile;
  const tinycloudRegistryUrl = configuredRegistryUrl(ctx.tinycloudRegistryUrl, profile);
  const session = await ProfileManager.getSession(ctx.profile);
  const key = await ProfileManager.getKey(ctx.profile);
  const effectivePrivateKey = options?.privateKey ?? profile?.privateKey;
  if (!key && !effectivePrivateKey && !(profile?.authMethod === "openkey" && session !== null)) {
    throw new CLIError(
      "AUTH_REQUIRED",
      `No key found for profile "${ctx.profile}". Run \`${CLI_NAME} --profile ${ctx.profile} auth rotate\` to create a new key and sign in.`,
      ExitCode.AUTH_REQUIRED
    );
  }
  if (profile?.authMethod === "local" && effectivePrivateKey) {
    const replication2 = createCliReplicationConfig(
      ctx.profile,
      profile?.replication,
      { debug: ctx.replicationDebug, quiet: ctx.quiet },
      ctx.replication
    );
    if (ctx.replication && !replication2) {
      process.stderr.write("[replication] Enabled, but this profile has no configured prefixes; reads use the network.\n");
    }
    const node2 = new TinyCloudNode({
      registryCacheStore: createProfileRegistryCacheStore(ctx.profile),
      registrySequenceStore: createProfileRegistrySequenceStore(ctx.profile),
      registryVerdictCache: cliRegistryVerdictCache,
      onRegistryFallback: recordRegistryFallbackWarning,
      ...cliRetryPolicy(),
      ...tinycloudRegistryUrl === void 0 ? {} : { tinycloudRegistryUrl },
      host: ctx.host,
      privateKey: effectivePrivateKey,
      preferNewestDelegations: options?.preferNewestDelegations,
      // The local owner key signs for every action on its own default space.
      ...ownerFullAccess(),
      sessionExpirationMs: CLI_DEFAULT_SESSION_EXPIRY_MS,
      ...replication2 ? { replication: replication2 } : {}
    });
    if (node2.replication) registerReplication(ctx.profile, node2.replication);
    if (options?.pendingRemoteLogout && (!session || session.delegationCid !== options.pendingRemoteLogout.sessionCid)) {
      throw new CLIError(
        "PROFILE_CHANGED_DURING_REVOKE",
        "The retained revocation session disappeared before SDK restore.",
        ExitCode.ERROR
      );
    }
    const restoredOwnSession = Boolean(session && session.delegationHeader && session.delegationCid && session.spaceId);
    if (restoredOwnSession) {
      await restoreProfileSession(node2, ctx.profile, profile, persistedSessionData(ctx.profile, profile, session, key), session);
    } else {
      await node2.signIn();
    }
    if (restoredOwnSession) {
      recordWarnings(await replayAdditionalDelegations(node2, ctx.profile, {
        host: ctx.host,
        ownerSpace: profile.spaceId,
        migrate: options?.privateKey === void 0 && options?.pendingRemoteLogout === void 0
      }));
    }
    if (options?.pendingRemoteLogout) {
      await assertPendingRemoteLogoutSession(ctx.profile, options.pendingRemoteLogout);
    }
    return node2;
  }
  const replication = createCliReplicationConfig(
    ctx.profile,
    profile?.replication,
    { debug: ctx.replicationDebug, quiet: ctx.quiet },
    ctx.replication
  );
  if (ctx.replication && !replication) {
    process.stderr.write("[replication] Enabled, but this profile has no configured prefixes; reads use the network.\n");
  }
  const node = new TinyCloudNode({
    registryCacheStore: createProfileRegistryCacheStore(ctx.profile),
    registrySequenceStore: createProfileRegistrySequenceStore(ctx.profile),
    registryVerdictCache: cliRegistryVerdictCache,
    onRegistryFallback: recordRegistryFallbackWarning,
    ...cliRetryPolicy(),
    ...tinycloudRegistryUrl === void 0 ? {} : { tinycloudRegistryUrl },
    host: ctx.host,
    privateKey: options?.privateKey,
    preferNewestDelegations: options?.preferNewestDelegations,
    ...options?.privateKey ? ownerFullAccess() : {},
    sessionExpirationMs: CLI_DEFAULT_SESSION_EXPIRY_MS,
    ...replication ? { replication } : {}
  });
  if (node.replication) registerReplication(ctx.profile, node.replication);
  if (options?.pendingRemoteLogout && (!session || session.delegationCid !== options.pendingRemoteLogout.sessionCid)) {
    throw new CLIError(
      "PROFILE_CHANGED_DURING_REVOKE",
      "The retained revocation session disappeared before SDK restore.",
      ExitCode.ERROR
    );
  }
  if (options?.privateKey) {
    await node.signIn();
  } else if (session && session.delegationHeader && session.delegationCid && session.spaceId) {
    await restoreProfileSession(node, ctx.profile, profile, persistedSessionData(ctx.profile, profile, session, key), session);
    recordWarnings(await replayAdditionalDelegations(node, ctx.profile, {
      host: ctx.host,
      ownerSpace: profile?.spaceId,
      migrate: options?.pendingRemoteLogout === void 0
    }));
  }
  if (options?.pendingRemoteLogout) {
    await assertPendingRemoteLogoutSession(ctx.profile, options.pendingRemoteLogout);
  }
  return node;
}
var BOOTSTRAP_PROFILE_FIELDS = ["sessionDid", "spaceId", "authSignedOut", "authKeyRetained"];
async function bootstrapDelegatedSession(ctx, delegation, options = {}) {
  const written = await ProfileManager.withLock(ctx.profile, async () => {
    const previousProfile = await ProfileManager.getProfile(ctx.profile);
    if (resolveProfilePosture(previousProfile) !== "delegate-session") {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${ctx.profile}" is not a delegate-session profile.`,
        ExitCode.AUTH_REQUIRED
      );
    }
    const sessionDid = previousProfile.sessionDid ?? previousProfile.did;
    if (delegation.delegateDID.split("#", 1)[0] !== sessionDid.split("#", 1)[0]) {
      throw new CLIError(
        "DELEGATION_AUDIENCE_MISMATCH",
        `Delegation targets ${delegation.delegateDID}, but profile "${ctx.profile}" uses ${sessionDid}.`,
        ExitCode.PERMISSION_DENIED
      );
    }
    const previousSession = await ProfileManager.getSession(ctx.profile);
    if (previousSession !== null && options.replaceSession !== true) {
      throw new CLIError(
        "PROFILE_CHANGED_DURING_IMPORT",
        `Profile "${ctx.profile}" gained a session (another login or import) after this import checked it. Nothing was saved; run the import again.`,
        ExitCode.ERROR
      );
    }
    if (signedLifetimePassed(delegation)) throw delegationExpiredError();
    const jwk = signerJwkForProfile(
      ctx.profile,
      previousSession && "jwk" in previousSession ? previousSession.jwk : void 0,
      await ProfileManager.getStoredKey(ctx.profile)
    );
    const session = {
      delegationHeader: delegation.delegationHeader,
      delegationCid: delegation.cid,
      spaceId: delegation.spaceId,
      jwk,
      verificationMethod: sessionDid
    };
    const {
      namedKeys: _namedKeys,
      authSignedOut: _authSignedOut,
      authKeyRetained: _authKeyRetained,
      ...previousFields
    } = previousProfile;
    const profile = { ...previousFields, sessionDid, spaceId: delegation.spaceId };
    try {
      await ProfileManager.setSession(ctx.profile, session);
      if (previousProfile.authSignedOut === true) {
        await syncAuthCredentialFiles(profilePath2(ctx.profile));
        await ProfileManager.setProfileDurable(ctx.profile, profile);
      } else {
        await ProfileManager.setProfile(ctx.profile, profile);
      }
    } catch (error) {
      throw annotate(error, await restoreBeforeBootstrap(ctx.profile, previousProfile, previousSession));
    }
    return { previousProfile, previousSession, profile, session };
  });
  const abandon = async (cause) => {
    const reported = cause instanceof CLIError && cause.code === "AUTH_REQUIRED" && signedLifetimePassed(delegation) ? delegationExpiredError() : cause;
    const note = await ProfileManager.withLock(ctx.profile, async () => {
      const profile = await ProfileManager.getProfile(ctx.profile).catch((error) => {
        if (error instanceof CLIError && error.code === "PROFILE_NOT_FOUND") return null;
        throw error;
      });
      const session = await ProfileManager.getSession(ctx.profile);
      if (profile === null || BOOTSTRAP_PROFILE_FIELDS.some((field) => profile[field] !== written.profile[field]) || JSON.stringify(session) !== JSON.stringify(written.session)) {
        return `Profile "${ctx.profile}" changed while the import was pending (another login, logout or profile update), so its newer state was kept and the provisional session was not rolled back.`;
      }
      return restoreBeforeBootstrap(ctx.profile, written.previousProfile, written.previousSession);
    }, { timeoutMs: PROFILE_COMMIT_LOCK_TIMEOUT_MS }).catch((error) => (
      // The lock or a read failed: the import's error stays the one reported.
      `Rolling back the provisional session of profile "${ctx.profile}" could not run (${failureName(error)}); check \`${CLI_NAME} --profile ${ctx.profile} context\`.`
    ));
    throw annotate(reported, note);
  };
  let node;
  try {
    node = await createSDKInstance(ctx);
  } catch (error) {
    return abandon(error);
  }
  return { node, abandon };
}
async function restoreBeforeBootstrap(profileName, previousProfile, previousSession) {
  const failures = [];
  for (const write of [
    () => previousSession === null ? ProfileManager.clearSession(profileName) : ProfileManager.setSession(profileName, previousSession),
    () => ProfileManager.updateProfile(profileName, (current) => {
      const restored = { ...current };
      for (const field of BOOTSTRAP_PROFILE_FIELDS) {
        if (previousProfile[field] === void 0) delete restored[field];
        else Object.assign(restored, { [field]: previousProfile[field] });
      }
      return restored;
    })
  ]) {
    await write().catch((error) => {
      failures.push(failureName(error));
    });
  }
  if (failures.length === 0) return void 0;
  return `Rolling back the provisional session of profile "${profileName}" failed too (${failures.join("; ")}); check \`${CLI_NAME} --profile ${profileName} context\`.`;
}
function failureName(error) {
  if (error instanceof SyntaxError) return "a profile file is not valid JSON";
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") return error.code;
  return error instanceof Error ? error.name : "unknown error";
}
function annotate(error, note) {
  if (note === void 0) return error;
  const cause = wrapError(error);
  return new CLIError(cause.code, `${cause.message} ${note}`, cause.exitCode, cause.metadata);
}
async function ensureAuthenticated(ctx, options) {
  if (options?.privateKey) {
    return createSDKInstance(ctx, options);
  }
  const profile = await ProfileManager.getProfile(ctx.profile).catch(() => null);
  if (profile?.authSignedOut === true) {
    throw new CLIError(
      "AUTH_REQUIRED",
      `Profile "${ctx.profile}" was explicitly signed out. Run \`${CLI_NAME} --profile ${ctx.profile} auth login\` to establish a new session.`,
      ExitCode.AUTH_REQUIRED
    );
  }
  if (profile?.authMethod === "local" && profile.privateKey) {
    return createSDKInstance(ctx, options);
  }
  const session = await ProfileManager.getSession(ctx.profile);
  if (!session) {
    throw new CLIError(
      "AUTH_REQUIRED",
      `Not authenticated. Run \`${CLI_NAME} auth login\` or \`${CLI_NAME} init\` first.`,
      ExitCode.AUTH_REQUIRED
    );
  }
  return createSDKInstance(ctx, options);
}

export {
  delegationExpiredError,
  isActivationExpiry,
  profilePurge,
  eraseApprovedLegacyReplicas,
  finishLegacyReplicaCleanup,
  gateHeldByAnotherAccount,
  assertPendingLogoutOwner,
  assertPendingRemoteLogoutSession,
  logoutKeepsKey,
  clearProfileCredentials,
  recoverPendingLogout,
  refuseRestoredGate,
  jwkHasPrivateParameter,
  selectSignerJwk,
  restoreProfileSessionNode,
  storedSessionVerifiesLocally,
  createSDKInstance,
  bootstrapDelegatedSession,
  ensureAuthenticated
};
//# sourceMappingURL=chunk-KFHTLM3X.js.map