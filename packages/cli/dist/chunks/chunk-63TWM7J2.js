import {
  createKeyOnlyProfile
} from "./chunk-7QOTIGCW.js";
import {
  readStdin
} from "./chunk-2R6I2MRS.js";
import {
  noteUnneededYes
} from "./chunk-EMKVGWKO.js";
import {
  readRenewOption
} from "./chunk-XGRGP5K5.js";
import {
  SECRET_GRANT_DEFAULT_EXPIRY,
  reachesSecrets,
  renewalChoiceFor,
  renewalIsSensitive,
  renewalLeaseFor,
  withoutDefaultRenewal
} from "./chunk-J6356VYH.js";
import {
  invokeOperation
} from "./chunk-KLZFPMAF.js";
import {
  ShareHistoryUnreadableError,
  createEncryptedProfileHistory,
  profileHistoryFileExists,
  signShareHistoryBytes
} from "./chunk-Z2PLPEOF.js";
import {
  ensureSpaceSetup
} from "./chunk-CXSQZXQ2.js";
import {
  ApprovalAlreadySatisfiedError,
  acquireDeviceDelegation,
  announceFirstOwner,
  approvalCommandIntent,
  approvalRenewalChoiceOf,
  approvalRenewalOf,
  approvalResultNeedsAck,
  assertNotLocalOwner,
  assertSessionReplaceable,
  commitApprovalCommand,
  commitLogin,
  completeApprovalResult,
  dropStaleCodeRequestKeys,
  grantLifetimeSeconds,
  loginWithDeviceAuthorization,
  openKeyPrimaryFlag,
  ownerLoginPermissions,
  pendingApprovalKey,
  pendingRotationKey,
  readProfileSnapshot,
  recoverApprovalCommand,
  refusing,
  resolveDeviceApiHost,
  startAuthFlow,
  trackApprovalResult,
  warnIfNotPrimaryKey,
  withOwnerKeyPrimary
} from "./chunk-PZEQCE4Z.js";
import {
  APPS_AGENT_EXPIRY,
  APPS_AGENT_SPACE,
  appsAgentPermissions,
  appsAgentScopeNotice,
  assertRequestFields,
  describeGrantScope,
  entriesForSigning,
  finalizeSigningEntries,
  resolveAppsAgentRequest
} from "./chunk-X3G54YAW.js";
import {
  tryOpenBrowser,
  warnBrowserNotOpened
} from "./chunk-N5HHSLV2.js";
import {
  REVOKE_URL,
  anotherAccountSteps,
  declinedPermissions,
  defaultExpiryLimit,
  defaultManifestLoginExpiry,
  delegationCidOf,
  expectedOwnerFor,
  expiryLimit,
  grantRequestPermissions,
  isRawCidRevocationPermission,
  openKeyExpiryParam,
  ownerLinkNotice,
  ownerMismatchNames,
  ownerProfileFor,
  ownerSpaceId,
  parseRequestedExpiry,
  pinnedOwner,
  sameLoginSpace,
  scopeCovers,
  scopedLoginPermissions,
  sdkMaxExpiryRefusal,
  validateLoginPermissions,
  verifyScopedLogin,
  verifySignedSession,
  withVerifiedAuthority
} from "./chunk-XKBMYZSG.js";
import {
  sessionStateIsUsable,
  storedSessionState
} from "./chunk-RJR6ABIO.js";
import {
  assertNodeSupportsNamedKeys,
  keyAbilitiesFor,
  namedKeysGrantIn,
  parseKeysPrefix,
  partialKeysGrantError,
  withVerifiedNamedKeys
} from "./chunk-ZJDRWS2J.js";
import {
  addressToDID,
  deriveAddress,
  generateKey,
  generateLocalIdentity,
  keyToDID,
  localKeySignIn
} from "./chunk-4FDUCAHC.js";
import {
  parseApprovalTimeout
} from "./chunk-OHV365Q7.js";
import {
  assertPendingLogoutOwner,
  assertPendingRemoteLogoutSession,
  bootstrapDelegatedSession,
  clearProfileCredentials,
  delegationExpiredError,
  ensureAuthenticated,
  eraseApprovedLegacyReplicas,
  finishLegacyReplicaCleanup,
  gateHeldByAnotherAccount,
  isActivationExpiry,
  logoutKeepsKey,
  profilePurge,
  recoverPendingLogout,
  refuseRestoredGate
} from "./chunk-KFHTLM3X.js";
import {
  REPLICA_DENY_FLOOR_FILE,
  principalHashOf,
  readGateSnapshot
} from "./chunk-HK2UV2GS.js";
import {
  createCliReplicationConfig
} from "./chunk-D2SJFIIY.js";
import {
  ReplicaErrorCode,
  assertFolderPrefix2,
  isReplicaError,
  requiresSecretsOptIn
} from "./chunk-6UMZWABG.js";
import {
  cliRegistryVerdictCache
} from "./chunk-ZEZ2XNH6.js";
import {
  appendAdditionalDelegation,
  appendAdditionalDelegationIfUnexpired,
  appendAdditionalDelegations,
  appendGrantHistory,
  appendLocalGrantArtifact,
  appendPermissionRequestArtifact,
  broadSecretDecryptNotice,
  cliGrantRecord,
  createPermissionRequestArtifact,
  getLastPermissionRequestArtifact,
  getPermissionRequestArtifact,
  isCompatiblePermissionRequestArtifact,
  isPermissionRequestArtifact,
  loadManifestPermissions,
  loadPermissionRequest,
  manifestDeclaresSecrets,
  parseCapSpec,
  readGrantHistory,
  resolvePermissionSpaces,
  storedAdditionalDelegation
} from "./chunk-NB5I537V.js";
import {
  compactPermission,
  loadAdditionalDelegations,
  permissionsFromDelegation
} from "./chunk-56OH6RE7.js";
import {
  assertNoCaveatLimits,
  canonicalOwnerDid
} from "./chunk-UEBFBKBZ.js";
import {
  assertNoBotHistoryKey,
  isDecryptOnlyExactSecretKey,
  isExactSecretKeyPermission,
  isRawEncryptionPermission,
  isVerifiedRawEncryptionPermission
} from "./chunk-AQZ2QISU.js";
import {
  SHARE_PUBLISHING_MANIFEST_REF
} from "./chunk-3U543KD5.js";
import {
  signInAgainHint,
  withSignInHint
} from "./chunk-FDB6BESK.js";
import {
  normalizePkhIdentifier
} from "./chunk-L2LE6OFG.js";
import {
  ProfileManager,
  resolveProfileOperatorType,
  resolveProfilePosture
} from "./chunk-XJDDKQ6V.js";
import {
  CLIError,
  cliErrorFromService,
  handleError
} from "./chunk-XTT4UTGB.js";
import {
  CLI_DEFAULT_SESSION_EXPIRY_MS,
  DEFAULT_CHAIN_ID,
  DEFAULT_HOST,
  DEFAULT_OPENKEY_DEVICE_API_HOST,
  DEFAULT_OPENKEY_HOST,
  DEFAULT_SHARE_ORIGIN,
  ExitCode,
  formatField,
  formatTable,
  isInteractive,
  operationWarnings,
  outputJson,
  outputWarnings,
  recordRegistryFallbackWarning,
  safeInline,
  shouldOutputJson,
  theme,
  withSpinner
} from "./chunk-3RSXBCGK.js";

// src/commands/auth.ts
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";
import { get as httpGet } from "http";
import { get as httpsGet } from "https";
import { spawn } from "child_process";
import { lstat, mkdir, readFile as readFile2, writeFile } from "fs/promises";
import { dirname, join as join2 } from "path";
import { createInterface as createInterface2 } from "readline";
import { TinyCloudNode, grantAuthRequest, principalDidEquals as principalDidEquals2, REPLICA_LOGOUT_PENDING_FILE, SECRET_KEY_GRANT_MAX_MS, signedCompactUcanExpiry } from "@tinycloud/node-sdk";
import { composeManifestRequest, ownerFullAccess as ownerFullAccess2 } from "@tinycloud/sdk-core";
import { createProfileRegistryCacheStore as createProfileRegistryCacheStore2, createProfileRegistrySequenceStore as createProfileRegistrySequenceStore2, namedProfilePath, profilePath as profilePath2 } from "@tinycloud/operations/state";
import { REPLICA_GATE_FILE } from "@tinycloud/sdk-services/kv/replication/contractConstants";

// src/lib/logout-revocation.ts
import { readFile } from "fs/promises";
import { join } from "path";
import { principalDidEquals } from "@tinycloud/node-sdk";
import { additionalDelegationsPath, profilePath } from "@tinycloud/operations/state";
import { withoutBearer } from "@tinycloud/operations/delegation-binding";
import { parseSignedCompactUcanAttenuation, parseSignedSiweCacao } from "@tinycloud/sdk-core";
function inventoryError(cid, detail) {
  return new CLIError(
    "REVOKE_INVENTORY_UNVERIFIED",
    `Cannot classify stored delegation ${cid}: ${detail}. The session, key, and replicas remain for a retry; local replica reads are denied.`,
    ExitCode.ERROR,
    { cid, hint: "Retry online after restoring the node query or correcting the signed grant artifact." }
  );
}
async function optionalFile(path) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}
function ownerSpaceResource(resource, ownerDid) {
  const match = /^tinycloud:pkh:eip155:([1-9]\d*):(0x[0-9a-fA-F]{40}):[^/]+\//.exec(resource);
  return match !== null && principalDidEquals(ownerDid, `did:pkh:eip155:${match[1]}:${match[2]}`);
}
async function signedGrantOwner(cid, authorization, ownerDid, issuer) {
  const token = withoutBearer(authorization);
  let signedBy;
  let resources;
  if (token.split(".").length === 3) {
    const signed = parseSignedCompactUcanAttenuation(token, cid);
    signedBy = signed.payload.iss;
    resources = Object.keys(signed.payload.att);
    if ((issuer === void 0 || principalDidEquals(signedBy, issuer)) && resources.some((resource) => ownerSpaceResource(resource, ownerDid))) return "owner";
  } else {
    const signed = await parseSignedSiweCacao(token, cid);
    signedBy = signed.issuer;
    resources = Object.keys(signed.attenuation);
    if (principalDidEquals(signedBy, ownerDid) && resources.some((resource) => ownerSpaceResource(resource, ownerDid))) return "owner";
  }
  return resources.length > 0 && resources.every((resource) => /^tinycloud:pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40}:[^/]+\//.test(resource) && !ownerSpaceResource(resource, ownerDid)) ? "other" : "unknown";
}
async function logoutInventorySnapshot(profileName) {
  const root = profilePath(profileName);
  return JSON.stringify(await Promise.all([
    optionalFile(join(root, "auth-grant-artifacts.json")),
    optionalFile(additionalDelegationsPath(profileName)),
    optionalFile(join(root, "auth-grants.jsonl"))
  ]));
}
function targetOwner(resources, ownerDid) {
  if (!Array.isArray(resources) || resources.length === 0) return "unknown";
  let unknown = false;
  for (const entry of resources) {
    if (typeof entry?.resource !== "string") return "unknown";
    if (ownerSpaceResource(entry.resource, ownerDid)) return "owner";
    if (!/^tinycloud:pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40}:[^/]+\//.test(entry.resource)) unknown = true;
  }
  return unknown ? "unknown" : "other";
}
async function planLogoutRevocations(input) {
  const { profileName, profile, session, node } = input;
  const sessionCid = session.delegationCid;
  if (!session.ownerDid || !sessionCid) throw inventoryError(sessionCid || "session", "the active session has no owner or CID");
  const root = profilePath(profileName);
  const included = /* @__PURE__ */ new Set();
  const unresolved = /* @__PURE__ */ new Set();
  const excluded = [];
  const foreign = /* @__PURE__ */ new Set();
  const classify = (cid, owner) => {
    if (owner === "owner") included.add(cid);
    else if (owner === "other") {
      if (!foreign.has(cid)) excluded.push({ cid, reason: "non_owner" });
      foreign.add(cid);
    } else unresolved.add(cid);
  };
  const artifactText = await optionalFile(join(root, "auth-grant-artifacts.json"));
  if (artifactText !== null) {
    let records;
    try {
      records = JSON.parse(artifactText);
    } catch {
      throw inventoryError("artifact file", "invalid JSON");
    }
    if (!Array.isArray(records)) throw inventoryError("artifact file", "expected an array of signed grants");
    for (const record of records) {
      const cid = record && typeof record === "object" && "delegationCid" in record && typeof record.delegationCid === "string" ? record.delegationCid : "artifact entry";
      const delegation = record && typeof record === "object" && "delegation" in record ? record.delegation : void 0;
      const authorization = delegation && typeof delegation === "object" && "delegationHeader" in delegation && delegation.delegationHeader && typeof delegation.delegationHeader === "object" && "Authorization" in delegation.delegationHeader ? delegation.delegationHeader.Authorization : void 0;
      if (!cid || !delegation || typeof delegation !== "object" || !("cid" in delegation) || delegation.cid !== cid || typeof authorization !== "string") throw inventoryError(cid, "the issued grant record is malformed");
      let owner;
      try {
        owner = await signedGrantOwner(cid, authorization, session.ownerDid);
      } catch {
        throw inventoryError(cid, "the purported issued grant has no verifiable exact-CID signature");
      }
      classify(cid, owner);
    }
  }
  for (const entry of await loadAdditionalDelegations(profileName)) {
    const cid = entry?.delegation?.cid;
    if (typeof cid !== "string" || !cid || cid === sessionCid || included.has(cid) || foreign.has(cid)) continue;
    const authorization = entry.delegation.delegationHeader?.Authorization;
    if (typeof authorization !== "string") {
      unresolved.add(cid);
      continue;
    }
    try {
      classify(cid, await signedGrantOwner(cid, authorization, session.ownerDid, profile.sessionDid ?? profile.did));
    } catch {
      unresolved.add(cid);
    }
  }
  const historyText = await optionalFile(join(root, "auth-grants.jsonl"));
  if (historyText !== null) {
    for (const line of historyText.split("\n").filter((row) => row.trim().length > 0)) {
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        throw inventoryError("history file", "invalid JSONL");
      }
      if (!record || typeof record !== "object" || !("source" in record) || typeof record.source !== "string") {
        throw inventoryError("history file", "malformed history row");
      }
      const cid = "delegationCid" in record ? record.delegationCid : void 0;
      if (cid === void 0) continue;
      if (typeof cid !== "string" || !cid) throw inventoryError("history file", "invalid CID");
      if (cid !== sessionCid && !included.has(cid) && !foreign.has(cid)) unresolved.add(cid);
    }
  }
  unresolved.delete(sessionCid);
  for (const cid of [...included, ...foreign]) unresolved.delete(cid);
  if (unresolved.size > 0) {
    const records = /* @__PURE__ */ new Map();
    const cursors = /* @__PURE__ */ new Set();
    let cursor;
    do {
      const result = await node.delegationManager.query({ direction: "all", limit: 100, ...cursor ? { cursor } : {} });
      if (!result.ok) throw inventoryError([...unresolved][0], "the node could not provide authoritative target ownership");
      for (const item of result.data.items) {
        if (!unresolved.has(item.cid)) continue;
        const owner = targetOwner(item.resources, session.ownerDid);
        const prior = records.get(item.cid);
        if (prior && (prior.direction !== item.direction || prior.status !== item.status || prior.owner !== owner || prior.delegatorDid !== item.delegatorDid)) {
          throw inventoryError(item.cid, "the node returned conflicting target records");
        }
        records.set(item.cid, { direction: item.direction, status: item.status, owner, delegatorDid: item.delegatorDid });
      }
      cursor = result.data.nextCursor;
      if (cursor !== void 0) {
        if (cursors.has(cursor)) throw inventoryError([...unresolved][0], "the node repeated a query cursor");
        cursors.add(cursor);
      }
    } while (cursor !== void 0);
    for (const cid of unresolved) {
      const target = records.get(cid);
      if (!target) throw inventoryError(cid, "the node returned no matching target record");
      if (target.status === "expired") excluded.push({ cid, reason: "expired" });
      else if (target.status === "revoked" || target.status === "ancestor_revoked") excluded.push({ cid, reason: "already_revoked" });
      else if (target.direction === "received") {
        if (principalDidEquals(target.delegatorDid, session.ownerDid)) {
          throw inventoryError(cid, "the node returned conflicting inbound owner authority");
        }
        excluded.push({ cid, reason: "inbound" });
      } else if (target.direction === "granted" && target.owner === "owner") included.add(cid);
      else if (target.direction === "granted" && target.owner === "other") excluded.push({ cid, reason: "non_owner" });
      else throw inventoryError(cid, "the node did not identify a grantor");
    }
  }
  included.delete(sessionCid);
  return { cids: [...included, sessionCid], excluded };
}

// src/share/history-guard.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
async function checkShareHistoryForKeyDrop(profileName, now = /* @__PURE__ */ new Date()) {
  const config = await ProfileManager.getProfile(profileName);
  if (typeof config.privateKey === "string" && config.privateKey.length > 0) return { status: "clear" };
  if (!await profileHistoryFileExists(profileName)) return { status: "clear" };
  let shareIds;
  try {
    const records = await createEncryptedProfileHistory(async () => profileName, signShareHistoryBytes).list();
    shareIds = records.filter((record) => record.revokedAt === void 0 && !(Date.parse(record.expiresAt) <= now.getTime())).map((record) => record.shareId);
  } catch (error) {
    return { status: "unavailable", reason: error instanceof ShareHistoryUnreadableError ? "unreadable" : "unavailable" };
  }
  return shareIds.length === 0 ? { status: "clear" } : { status: "unexpired", shareIds };
}
async function assertShareHistoryAllowsKeyDrop(profileName, action) {
  const config = await ProfileManager.getProfile(profileName);
  if (config.authSignedOut === true) return;
  const check = await checkShareHistoryForKeyDrop(profileName);
  if (check.status === "clear") return;
  const bypass = action === "logout" ? "--force (or --revoke)" : "--force";
  if (check.status === "unexpired") {
    throw new CLIError(
      "SHARE_HISTORY_UNEXPIRED",
      `${action} would leave ${check.shareIds.length} unexpired recorded share(s) that cannot be revoked by ID: ${check.shareIds.join(", ")}.`,
      ExitCode.PERMISSION_DENIED,
      { hint: `Revoke them first with \`${CLI_NAME} share revoke <id>\`, or pass ${bypass} to ${action} anyway.` }
    );
  }
  const detail = check.reason === "unreadable" ? "The sender share history cannot be read with the current session key." : "The sender share history could not be loaded.";
  throw new CLIError(
    "SHARE_HISTORY_UNAVAILABLE",
    `${action} cannot confirm that recorded shares remain revocable. ${detail}`,
    ExitCode.PERMISSION_DENIED,
    {
      hint: check.reason === "unreadable" ? `Run \`${CLI_NAME} share history recover\` to move the unreadable file aside, or pass ${bypass} to ${action} anyway.` : `Sign in with \`${CLI_NAME} auth login\` and retry, or pass ${bypass} to ${action} anyway.`
    }
  );
}

// src/auth/covering-grants.ts
import { PermissionEntrySchema } from "@tinycloud/operations/artifacts";
var CID = /^bafkr4i[a-z2-7]{52}$/;
function read(value, key) {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : void 0;
}
function storedGrantsCovering(stored, requested, ownerDid, now = Date.now()) {
  if (ownerDid === void 0) return [];
  const found = [];
  for (const entry of stored) {
    const delegation = read(entry, "delegation");
    const cid = read(delegation, "cid");
    const expiry = read(delegation, "expiry");
    if (typeof cid !== "string" || !CID.test(cid) || typeof expiry !== "string" && !(expiry instanceof Date)) continue;
    const expiresAt = new Date(expiry);
    if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now) continue;
    const scope = PermissionEntrySchema.array().safeParse(read(entry, "permissions"));
    if (!scope.success || !scopeCovers(scope.data, requested, ownerDid)) continue;
    if (!found.some((item) => item.cid === cid)) found.push({ cid, expiry: expiresAt.toISOString() });
  }
  return found;
}

// src/lib/command-entry.ts
var COMMAND_ENTRY_KEY = /* @__PURE__ */ Symbol.for("tinycloud.cli.commandEntryMs.v1");
var globalRecord = globalThis;
function currentCommandEntryMs() {
  return globalRecord[COMMAND_ENTRY_KEY];
}

// src/auth/device-node.ts
import { NodeNotFoundError, pkhDid, RegistryUnavailableError, resolveRegistryResource } from "@tinycloud/sdk-core";
import { firstVerifiedDestination, NodeIdentityMismatchError, NodeNotRespondingError, orderResourceDestinations } from "@tinycloud/sdk-services";
var PKH_SPACE = /^tinycloud:pkh:eip155:([1-9][0-9]*):(0x[0-9a-fA-F]{40}):([^/?#\s:]+)$/;
var PKH_DID = /^did:pkh:eip155:([1-9][0-9]*):(0x[0-9a-fA-F]{40})$/;
function deviceLoginSpace(permissions, ownerDid) {
  const spaces = new Set(permissions.filter((permission) => !isRawEncryptionPermission(permission) && typeof permission.space === "string").map((permission) => permission.space));
  if (spaces.size !== 1) return void 0;
  const [requested] = spaces;
  const full = PKH_SPACE.exec(requested);
  if (full) {
    return { subject: pkhDid(full[2], Number(full[1])), space: requested };
  }
  const owner = ownerDid === void 0 ? null : PKH_DID.exec(ownerDid);
  if (!owner || !/^[A-Za-z0-9_-]+$/.test(requested)) return void 0;
  const subject = pkhDid(owner[2], Number(owner[1]));
  return { subject, space: `tinycloud:pkh:eip155:${owner[1]}:${owner[2].toLowerCase()}:${requested}` };
}
function sameOrigin(left, right) {
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
}
async function resolveDeviceNodeOrigin(input) {
  if (input.explicitHost) return input.host;
  const target = deviceLoginSpace(input.permissions, input.ownerDid);
  if (target === void 0) return input.host;
  let hosts;
  try {
    ({ hosts } = await resolveRegistryResource(target.subject, target.space, "write", input.registry));
  } catch (error) {
    if (error instanceof NodeNotFoundError || error instanceof RegistryUnavailableError) return input.host;
    throw error;
  }
  const destinations = hosts.flatMap(({ nodeDid, urls }) => nodeDid === void 0 ? [] : urls.map((url) => ({ url: new URL(url).origin, nodeDid })));
  if (destinations.length === 0) return input.host;
  const preferred = destinations.filter(({ url }) => sameOrigin(url, input.host)).map(({ url }) => url);
  try {
    const { target: chosen } = await firstVerifiedDestination(
      orderResourceDestinations(destinations, preferred),
      input.verify
    );
    return chosen.url;
  } catch (error) {
    if (error instanceof NodeNotRespondingError) {
      throw new CLIError(
        "NETWORK_ERROR",
        "None of the nodes listed for this space responded. Check your connection, or pass --host to choose a node.",
        ExitCode.NETWORK_ERROR
      );
    }
    if (error instanceof NodeIdentityMismatchError) {
      throw new CLIError(
        "NODE_IDENTITY_MISMATCH",
        "The nodes listed for this space did not answer with their registered identity. Pass --host to choose a node.",
        ExitCode.NODE_ERROR
      );
    }
    throw error;
  }
}

// src/lib/exact-key-grant.ts
import { ownerFullAccess } from "@tinycloud/sdk-core";
import { createProfileRegistryCacheStore, createProfileRegistrySequenceStore } from "@tinycloud/operations/state";
var MIN_SIGNING_SESSION_MS = 10 * 60 * 1e3;
async function withExactKeyNode(params, use) {
  const privateKey = (params.profile?.authMethod === "local" ? params.profile.privateKey : void 0) ?? (process.env.TC_PRIVATE_KEY || void 0);
  if (!privateKey) {
    throw new CLIError(
      "AUTH_REQUIRED",
      "This profile has no wallet key, and granting access to a secret needs your wallet's own key to sign it. Set `TC_PRIVATE_KEY` and rerun it, or use a profile set up with `tc init --key-only` and `tc auth login --method local`.",
      ExitCode.AUTH_REQUIRED
    );
  }
  const nodeSdk = await import("@tinycloud/node-sdk");
  const grantMs = nodeSdk.secretKeyGrantExpiryMs(params.expiry);
  const keyAbilities = {};
  for (const entry of params.keyEntries) {
    keyAbilities[entry.path] = [.../* @__PURE__ */ new Set([...keyAbilities[entry.path] ?? [], ...entry.actions])];
  }
  const node = new nodeSdk.TinyCloudNode({
    registryCacheStore: createProfileRegistryCacheStore(params.ctx.profile),
    registrySequenceStore: createProfileRegistrySequenceStore(params.ctx.profile),
    onRegistryFallback: recordRegistryFallbackWarning,
    tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || params.profile?.tinycloudRegistryUrl,
    privateKey,
    ...ownerFullAccess(),
    host: params.ctx.host,
    autoCreateSpace: true,
    additionalRawAbilities: keyAbilities,
    sessionExpirationMs: Math.max(grantMs, MIN_SIGNING_SESSION_MS)
  });
  try {
    await node.signIn();
    return await use(node);
  } finally {
    await node.signOut().catch(() => void 0);
  }
}

// src/auth/previous-sign-in.ts
function previousSignInNotice(session, profile) {
  if (session === null) return void 0;
  const header = session.delegationHeader;
  if (typeof session.delegationCid !== "string" && (typeof header !== "object" || header === null)) return void 0;
  const { state, expiresAt } = storedSessionState(session, profile);
  if (!sessionStateIsUsable(state)) return void 0;
  const cid = delegationCidOf(session);
  return `The previous sign-in${cid === void 0 ? "" : ` (${cid})`} stays live until ${expiresAt ?? "it expires"} unless you have already revoked it, because this CLI cannot revoke it; revoke it at ${REVOKE_URL}.`;
}

// src/auth/prepared-openkey.ts
import { randomBytes, timingSafeEqual } from "crypto";
import { createServer } from "http";
import { createInterface } from "readline";
import open from "open";
import { publicJwk } from "@tinycloud/sdk-core";
var MAX_BODY_BYTES = 1024 * 1024;
var RESULT_FIELDS = ["address", "permissions", "protocolVersion", "selectedActionKeys", "signature", "signedMessage"];
function invalid(code, message) {
  return new CLIError(code, message, ExitCode.AUTH_REQUIRED);
}
function ownerIdentitySigner(ownerDid) {
  const canonical = canonicalOwnerDid(ownerDid);
  const parts = canonical.split(":");
  const chainId = Number(parts[3]);
  if (!Number.isSafeInteger(chainId) || chainId < 1) {
    throw invalid("INVALID_ARGUMENT", "The OpenKey owner chain ID must be a positive safe integer.");
  }
  const address = parts[4];
  return {
    async getAddress() {
      return address;
    },
    async getChainId() {
      return chainId;
    },
    async signMessage() {
      throw invalid(
        "REVOCATION_AUTHORITY_UNAVAILABLE",
        "OpenKey owner identity cannot sign wallet revocations; obtain verified signed authority from OpenKey instead."
      );
    }
  };
}
function signedEnvelope(value, state, requestedKeyId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const envelope = value;
  if (envelope.transportVersion !== 2 || typeof envelope.state !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(envelope.state) || Buffer.from(envelope.state, "base64url").toString("base64url") !== envelope.state) return null;
  const supplied = Buffer.from(envelope.state, "base64url");
  if (supplied.length !== state.length || !timingSafeEqual(supplied, state)) return null;
  if (envelope.selectedKeyId !== void 0 && typeof envelope.selectedKeyId !== "string") return null;
  if (requestedKeyId && envelope.selectedKeyId !== void 0 && envelope.selectedKeyId !== requestedKeyId) return null;
  const result = envelope.result;
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;
  const fields = Object.keys(result).sort();
  if (fields.length !== RESULT_FIELDS.length || fields.some((field, index) => field !== RESULT_FIELDS[index])) return null;
  const signed = result;
  if (signed.protocolVersion !== 1 || typeof signed.address !== "string" || typeof signed.signature !== "string" || typeof signed.signedMessage !== "string" || !Array.isArray(signed.selectedActionKeys) || !signed.selectedActionKeys.every((key) => typeof key === "string") || !Array.isArray(signed.permissions)) return null;
  return signed;
}
function apiOrigin(openKeyHost) {
  return process.env.TC_OPENKEY_API_HOST ?? (openKeyHost === DEFAULT_OPENKEY_HOST ? DEFAULT_OPENKEY_DEVICE_API_HOST : openKeyHost);
}
async function startPreparedOpenKeyHandoff(options) {
  const origin = new URL(options.openKeyHost).origin;
  const state = randomBytes(32);
  const cancelSecret = randomBytes(32).toString("base64url");
  const handoffId = randomBytes(32).toString("base64url");
  const path = `/callback/${randomBytes(16).toString("base64url")}`;
  let acceptResponse;
  let resolveResult;
  let rejectResult;
  const result = new Promise((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  let delivered = false;
  let completed = false;
  let timeout;
  let rl;
  const cors = { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
  const reply = (response, status, data, close2 = false) => {
    response.writeHead(status, { ...cors, "Content-Type": "application/json", ...close2 ? { Connection: "close" } : {} });
    response.end(JSON.stringify(data));
  };
  const cancelled = () => {
    if (!delivered && !completed) {
      rejectResult(new CLIError("CANCELLED", "Prepared OpenKey sign-in cancelled; no session was saved.", ExitCode.CANCELLED));
    }
  };
  const stopSignals = () => {
    process.off("SIGINT", cancelled);
    process.off("SIGTERM", cancelled);
  };
  const sockets = /* @__PURE__ */ new Set();
  const server = options.paste ? void 0 : createServer({ connectionsCheckingInterval: 1e3 }, (request, response) => {
    if (request.headers.origin !== origin) {
      response.writeHead(403);
      response.end();
      return;
    }
    if (request.url !== path) {
      response.writeHead(404);
      response.end();
      return;
    }
    if (request.method === "OPTIONS") {
      if (request.headers["access-control-request-method"] !== "POST" || request.headers["access-control-request-headers"]?.toLowerCase() !== "content-type") {
        response.writeHead(403);
        response.end();
        return;
      }
      response.writeHead(204, {
        ...cors,
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Content-Type",
        ...request.headers["access-control-request-private-network"] === "true" ? { "Access-Control-Allow-Private-Network": "true" } : {}
      });
      response.end();
      return;
    }
    if (request.method !== "POST" || !/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) {
      reply(response, 415, { accepted: false });
      return;
    }
    if (delivered || completed) {
      reply(response, 409, { accepted: false });
      return;
    }
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reply(response, 413, { accepted: false });
        request.destroy();
      } else chunks.push(chunk);
    });
    request.on("end", () => {
      if (size > MAX_BODY_BYTES || delivered || completed) return;
      let envelope;
      try {
        envelope = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        reply(response, 400, { accepted: false });
        return;
      }
      const signed = signedEnvelope(envelope, state, options.prepared.keyId);
      if (!signed) {
        reply(response, 403, { accepted: false });
        return;
      }
      delivered = true;
      stopSignals();
      acceptResponse = response;
      resolveResult(signed);
    });
  });
  if (server) {
    server.on("connection", (socket) => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    });
    server.headersTimeout = 1e4;
    server.requestTimeout = 1e4;
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  }
  const address = server?.address();
  const callback = address && typeof address !== "string" ? `http://127.0.0.1:${address.port}${path}` : void 0;
  const api = (options.apiHost ?? apiOrigin(options.openKeyHost)).replace(/\/$/, "");
  const cancel = async () => {
    try {
      await fetch(`${api}/api/delegate/handoffs/cancel`, {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: handoffId, cancelSecret }),
        signal: AbortSignal.timeout(2e3)
      });
    } catch {
    }
  };
  const close = () => {
    clearTimeout(timeout);
    stopSignals();
    rl?.close();
    server?.close();
    for (const socket of sockets) {
      if (socket !== acceptResponse?.socket) socket.destroy();
    }
    state.fill(0);
  };
  try {
    const sessionJwk = publicJwk(options.prepared.jwk);
    const payload = {
      transportVersion: 2,
      request: {
        protocolVersion: 1,
        siwe: options.prepared.siwe,
        jwk: sessionJwk,
        host: options.prepared.host,
        sessionDid: options.prepared.verificationMethod,
        ...options.prepared.keyId ? { keyId: options.prepared.keyId } : {},
        ...options.prepared.presentation ? { presentation: options.prepared.presentation } : {}
      },
      delivery: { handoffId, ...callback ? { callback } : {}, state: state.toString("base64url"), cancelSecret }
    };
    const url = `${origin}/delegate#tv2=${Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")}`;
    if (Buffer.byteLength(url, "utf8") > 8192) {
      throw invalid("V2_URL_TOO_LONG", "The prepared OpenKey URL exceeds 8 KiB; reduce the requested scope and retry with a fresh session. Legacy approval cannot grant replica authority.");
    }
    process.on("SIGINT", cancelled);
    process.on("SIGTERM", cancelled);
    console.error(`Open this URL in a browser to authenticate: ${url}`);
    if (options.ownerNotice !== void 0) console.error(options.ownerNotice);
    if (!options.noPopup && !options.paste) {
      try {
        await open(url);
      } catch {
        console.error("Could not open browser. Use the printed URL or paste the signed code.");
      }
    }
    if (options.paste || process.stdin.isTTY) {
      console.error("Waiting up to 5 minutes for OpenKey. Paste its one-line signed code here and press Enter if the callback is blocked (Safari may require this).");
      rl = createInterface({ input: process.stdin, output: process.stderr });
      rl.on("line", (input) => {
        if (delivered || completed || !input.trim()) return;
        let envelope;
        try {
          const code = input.trim();
          if (code.length > MAX_BODY_BYTES * 2 || !/^[A-Za-z0-9_-]+$/.test(code) || Buffer.from(code, "base64url").toString("base64url") !== code) throw new Error("Invalid code");
          envelope = JSON.parse(Buffer.from(code, "base64url").toString("utf8"));
        } catch {
          console.error("Invalid prepared OpenKey paste code. Try again.");
          return;
        }
        const signed = signedEnvelope(envelope, state, options.prepared.keyId);
        if (!signed) {
          console.error("Prepared OpenKey code does not match this sign-in. Try again.");
          return;
        }
        delivered = true;
        stopSignals();
        resolveResult(signed);
      });
      rl.on("close", () => {
        if (options.paste && !delivered && !completed) rejectResult(invalid("PASTE_CODE_MISSING", "Stdin ended before a prepared OpenKey code was pasted; no session was saved."));
      });
      rl.on("SIGINT", cancelled);
    }
    if (!options.paste && !process.stdin.isTTY) {
      console.error("This CLI cannot read a paste from non-interactive stdin. If the callback fails, re-run with --paste (Safari may require it).");
    }
    timeout = setTimeout(() => {
      if (!delivered && !completed) {
        rejectResult(invalid(
          "V2_EXPIRED",
          !options.paste && !process.stdin.isTTY ? "The browser could not reach the CLI. Re-run with --paste (Safari may require it). No session or key was saved." : "Prepared OpenKey handoff expired; restart login for a fresh SIWE. No session or key was saved."
        ));
        close();
        void cancel();
      }
    }, options.expiryMs ?? 3e5);
    return {
      url,
      result,
      async complete(accepted) {
        if (completed) return;
        completed = true;
        if (acceptResponse) reply(acceptResponse, accepted ? 200 : 422, { accepted }, true);
        close();
        if (!accepted) await cancel();
      }
    };
  } catch (error) {
    close();
    throw error;
  }
}

// src/lib/approval-notices.ts
var spaceLabel = (group) => {
  const space = group[0]?.space ?? "";
  return `${space.split(":").pop() || space} space`;
};
function approvalNotices(groups) {
  if (groups.length < 2) return void 0;
  return {
    intro: `This needs ${groups.length} approvals in OpenKey (${groups.map(spaceLabel).join(", then ")}).`,
    prompts: groups.map((group, index) => `Approval ${index + 1} of ${groups.length}: ${spaceLabel(group)}...`)
  };
}

// src/auth/replication-login.ts
import { isCapabilitySubset } from "@tinycloud/sdk-core";
function unconstrained(caveats) {
  return (caveats ?? []).every((caveat) => Object.keys(caveat).length === 0);
}
function addReplicationLoginEntries(request, primarySpace, options) {
  const result = [...request];
  const rootGet = options.ownerOpenKey === true ? result.find(
    (entry) => entry.service === "tinycloud.kv" && entry.path === "" && entry.actions.includes("tinycloud.kv/get") && unconstrained(entry.caveats) && sameLoginSpace(entry.space ?? "", primarySpace, options.ownerDid)
  ) : void 0;
  for (const prefix of options.prefixes) {
    try {
      assertFolderPrefix2(prefix);
    } catch (error) {
      throw new CLIError("INVALID_REPLICATION_PREFIX", error instanceof Error ? error.message : String(error), ExitCode.USAGE_ERROR);
    }
    const path = prefix === "/" ? "" : prefix;
    if (requiresSecretsOptIn(primarySpace, prefix) && options.allowSecrets !== true) {
      throw new CLIError("SECRETS_OPT_IN_REQUIRED", `Replication prefix ${JSON.stringify(prefix)} in ${primarySpace} requires --replication-allow-secrets.`, ExitCode.USAGE_ERROR);
    }
    const requested = {
      service: "tinycloud.kv",
      space: primarySpace,
      path,
      actions: ["tinycloud.kv/get"]
    };
    const matching = request.filter(
      (entry) => sameLoginSpace(entry.space ?? "", primarySpace, options.ownerDid)
    );
    const authority = matching.map((entry) => {
      const { caveats: _caveats, ...grant } = entry;
      return { ...grant, space: primarySpace };
    });
    if (!isCapabilitySubset([requested], authority).subset) {
      const caveatedAtRequestedPath = matching.filter((entry) => !unconstrained(entry.caveats)).map((entry) => {
        const { caveats: _caveats, ...grant } = entry;
        return { ...grant, space: primarySpace };
      });
      if (isCapabilitySubset([requested], caveatedAtRequestedPath).subset) {
        throw new CLIError("REPLICATION_PREFIX_CAVEATED", `Replication prefix ${JSON.stringify(prefix)} is covered only by caveated get authority.`, ExitCode.USAGE_ERROR);
      }
      throw new CLIError("REPLICATION_PREFIX_OUTSIDE_SCOPE", `Replication prefix ${JSON.stringify(prefix)} has no covering get in the login request.`, ExitCode.USAGE_ERROR);
    }
    const unrestricted = matching.filter((entry) => unconstrained(entry.caveats)).map((entry) => {
      const { caveats: _caveats, ...grant } = entry;
      return { ...grant, space: primarySpace };
    });
    if (!isCapabilitySubset([requested], unrestricted).subset) {
      throw new CLIError("REPLICATION_PREFIX_CAVEATED", `Replication prefix ${JSON.stringify(prefix)} is covered only by caveated get authority.`, ExitCode.USAGE_ERROR);
    }
    if (rootGet !== void 0) continue;
    const service = "tinycloud.kv";
    const actions = [`${service}/get`, `${service}/sync`];
    const existing = result.find((entry) => entry.service === service && entry.space === primarySpace && entry.path === path && actions.every((action) => entry.actions.includes(action)) && unconstrained(entry.caveats));
    if (!existing) result.push({ service, space: primarySpace, path, actions });
  }
  if (rootGet !== void 0 && !rootGet.actions.includes("tinycloud.kv/sync")) {
    const index = result.indexOf(rootGet);
    result[index] = { ...rootGet, actions: [...rootGet.actions, "tinycloud.kv/sync"] };
  }
  return result;
}
function buildReplicationLoginRequest(request, options) {
  if (options.prefixes.length === 0) return request;
  if (request === void 0) {
    const space = options.ownerDid === void 0 ? "default" : ownerSpaceId("default", options.ownerDid);
    const defaults = options.ownerDid === void 0 ? [
      { service: "tinycloud.kv", space, path: "", actions: ["tinycloud.kv/put", "tinycloud.kv/get", "tinycloud.kv/del", "tinycloud.kv/list", "tinycloud.kv/metadata"] },
      { service: "tinycloud.sql", space, path: "", actions: ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/admin"] },
      { service: "tinycloud.capabilities", space, path: "", actions: ["tinycloud.capabilities/read"] }
    ] : ownerLoginPermissions(options.ownerDid);
    return addReplicationLoginEntries(defaults, space, options);
  }
  const primary = request.find((entry) => entry.service === "tinycloud.kv" && entry.space !== void 0)?.space ?? request.find((entry) => entry.space !== void 0)?.space;
  if (!primary) {
    throw new CLIError("INVALID_LOGIN_SCOPE", "Replication login needs a primary space in the requested manifest.", ExitCode.USAGE_ERROR);
  }
  return addReplicationLoginEntries(request, primary, options);
}

// src/commands/auth.ts
function resolveOpenKeyHost(profile) {
  return process.env.TC_OPENKEY_HOST ?? profile.openkeyHost ?? DEFAULT_OPENKEY_HOST;
}
async function promptAuthMethod() {
  if (!isInteractive()) {
    return "openkey";
  }
  const rl = createInterface2({
    input: process.stdin,
    output: process.stderr
  });
  return new Promise((resolve) => {
    process.stderr.write("\n" + theme.heading("Choose authentication method:") + "\n");
    process.stderr.write(`  ${theme.accent("1)")} OpenKey ${theme.muted("(browser-based, for interactive use)")}
`);
    process.stderr.write(`  ${theme.accent("2)")} Local key ${theme.muted("(Ethereum private key, for agents/CI)")}

`);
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
async function hasGatedReplicaState(profile, name, replicationEnabled) {
  if (replicationEnabled || profile.replication !== void 0) return true;
  const root = profilePath2(name);
  for (const path of [join2(root, REPLICA_GATE_FILE), join2(root, REPLICA_LOGOUT_PENDING_FILE), join2(root, "replication")]) {
    try {
      await lstat(path);
      return true;
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") continue;
      throw new CLIError(
        "INVALID_ARGUMENT",
        "Cannot prove this profile has no gated replica state; --keep-replicas refused without changing session or files.",
        ExitCode.USAGE_ERROR
      );
    }
  }
  return false;
}
async function existingReplicaRoots(profile) {
  const roots = [];
  for (const name of ["replicas", "replication"]) {
    try {
      await lstat(join2(profilePath2(profile), name));
      roots.push(name);
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return roots;
}
async function logoutWillKeepKey(name) {
  if (!logoutKeepsKey(await ProfileManager.getProfile(name))) return false;
  for (const child of [REPLICA_GATE_FILE, REPLICA_LOGOUT_PENDING_FILE, "replicas", "replication"]) {
    try {
      await lstat(join2(profilePath2(name), child));
      return false;
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
  }
  return true;
}
function displayLogoutInventory(approval, discardLocalChanges) {
  if (approval.unknownPaths.length === 0 && !discardLocalChanges) return;
  process.stderr.write(`Local replica paths requiring explicit discard approval: ${JSON.stringify({
    paths: approval.unknownPaths,
    unknownEntries: approval.unknownEntries,
    knownRoots: approval.knownRoots.map(({ path, dev, ino }) => ({ path, kind: "directory", dev, ino })),
    knownEntries: approval.knownEntries,
    missingDatabases: approval.missingDatabases.map((path) => ({ path, kind: "missing", dev: "", ino: "" }))
  })}
`);
}
async function preflightLogout(purge, principal, discardLocalChanges) {
  const approval = await purge.preflightLogout({ principal, discardLocalChanges: true });
  displayLogoutInventory(approval, discardLocalChanges);
  if (!discardLocalChanges) await purge.preflightLogout({ principal });
  return approval;
}
async function logoutGateSnapshot(profile) {
  const files = await Promise.all([REPLICA_GATE_FILE, REPLICA_DENY_FLOOR_FILE].map(async (name) => {
    const path = join2(profilePath2(profile), name);
    try {
      const file = await lstat(path, { bigint: true });
      return { bytes: await readFile2(path, "utf8"), dev: String(file.dev), ino: String(file.ino) };
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
      throw error;
    }
  }));
  return JSON.stringify({ files, roots: await existingReplicaRoots(profile) });
}
async function prepareProfileRemoteLogout(ctx, expectedSessionCid, discardLocalChanges = false) {
  const selected = await ProfileManager.withLock(ctx.profile, async () => {
    const profile = await ProfileManager.getProfile(ctx.profile);
    const session = await ProfileManager.getSession(ctx.profile);
    const ownerDid = session && "ownerDid" in session && typeof session.ownerDid === "string" ? session.ownerDid : void 0;
    const sessionCid = session && "delegationCid" in session && typeof session.delegationCid === "string" ? session.delegationCid : void 0;
    if (!session || !ownerDid || !sessionCid) {
      throw new CLIError("AUTH_REQUIRED", "Online revocation needs a stored owner session and delegation CID; no local files were deleted.", ExitCode.AUTH_REQUIRED);
    }
    if (expectedSessionCid !== void 0 && sessionCid !== expectedSessionCid) {
      throw new CLIError(
        "PROFILE_CHANGED_DURING_REVOKE",
        "The current sign-in session changed before node revocation; no replica denial or online request was attempted.",
        ExitCode.ERROR
      );
    }
    const purge = profilePurge(ctx.profile);
    const approval = await preflightLogout(purge, ownerDid, discardLocalChanges);
    const prepare = () => purge.prepareLogoutPending({
      principal: ownerDid,
      approval,
      discardLocalChanges,
      remotePending: true
    });
    let marker = await prepare();
    let token;
    if (marker?.v === 1) {
      if (marker.deniedEpoch === void 0) {
        const denied = await purge.deny({ reason: "sign_out", principal: ownerDid }, { deferErase: true });
        if (denied.status !== "denied") {
          throw new CLIError(
            "REPLICA_GATED",
            `Durable deferred denial failed (${denied.status}); no online revoke or local erase was attempted.`,
            ExitCode.ERROR
          );
        }
        marker = await prepare();
        if (marker?.v !== 1 || marker.deniedEpoch !== denied.lifecycleEpoch) {
          throw new CLIError(
            "REPLICA_GATED",
            "The deferred denial was not recorded on the logout marker; no online revoke or local erase was attempted.",
            ExitCode.ERROR
          );
        }
        token = denied.resumeToken;
      } else {
        const current = await purge.deferredErase();
        if (!current || current.deniedEpoch !== marker.deniedEpoch || current.principalHash !== marker.principalHash) {
          throw new CLIError(
            "REPLICA_GATED",
            "The pending revocation belongs to a different session; no online revoke or local erase was attempted.",
            ExitCode.ERROR
          );
        }
        token = current;
      }
    }
    return {
      profile,
      ownerDid,
      sessionCid,
      sessionSnapshot: JSON.stringify(session),
      profileSnapshot: JSON.stringify(profile),
      inventorySnapshot: await logoutInventorySnapshot(ctx.profile),
      marker,
      token,
      approval,
      ...marker === null ? { gateSnapshot: await logoutGateSnapshot(ctx.profile) } : {}
    };
  });
  if (selected.profile.authMethod !== "local" || !selected.profile.privateKey) {
    throw new CLIError(
      "REVOCATION_AUTHORITY_UNAVAILABLE",
      "OpenKey owner CID revocation requires a verified signed revoke-control grant or wallet proof. No CID was revoked; session, key and replica files remain for retry, while local replica reads stay denied.",
      ExitCode.AUTH_REQUIRED,
      { hint: `This sign-in can't be revoked from the CLI yet. Revoke it at https://account.tinycloud.xyz/delegations. To sign out on this computer only, run \`${CLI_NAME2} auth logout\`.` }
    );
  }
  const signerDid = addressToDID(
    await deriveAddress(selected.profile.privateKey),
    selected.profile.chainId ?? DEFAULT_CHAIN_ID
  );
  if (!principalDidEquals2(signerDid, selected.ownerDid)) {
    throw new CLIError(
      "REVOCATION_AUTHORITY_UNAVAILABLE",
      "The local owner key does not match the signed session owner. No CID was revoked; session, key and replica files remain for retry, while local replica reads stay denied.",
      ExitCode.AUTH_REQUIRED
    );
  }
  const node = await ensureAuthenticated(
    { ...ctx, replication: false },
    selected.marker ? { pendingRemoteLogout: { marker: selected.marker, ownerDid: selected.ownerDid, sessionCid: selected.sessionCid } } : void 0
  );
  return { ...selected, node };
}
async function revokeForLogout(ctx, discardLocalChanges) {
  const selected = await prepareProfileRemoteLogout(ctx, void 0, discardLocalChanges);
  try {
    const plan = await planLogoutRevocations({
      profileName: ctx.profile,
      profile: selected.profile,
      session: { ownerDid: selected.ownerDid, delegationCid: selected.sessionCid },
      host: ctx.host,
      node: selected.node
    });
    for (const cid of plan.cids) {
      if (selected.marker) {
        await assertPendingRemoteLogoutSession(ctx.profile, {
          marker: selected.marker,
          ownerDid: selected.ownerDid,
          sessionCid: selected.sessionCid
        });
      }
      const result = await selected.node.revokeDelegation(cid);
      if (!result.ok) {
        throw new CLIError(
          "REVOCATION_FAILED",
          `Revocation failed for ${cid}: ${result.error.message}. Session, key, and replica files are retained for retry; local reads stay denied.`,
          ExitCode.ERROR,
          { cid, hint: `Retry \`${CLI_NAME2} auth logout --revoke\` when the node is available.` }
        );
      }
      if (result.data.cid !== cid || result.data.revoked !== true) {
        throw new CLIError(
          "REVOCATION_FAILED",
          `Revocation failed for ${cid}: the node did not confirm that exact CID. Session, key, and replica files are retained for retry.`,
          ExitCode.ERROR,
          { cid }
        );
      }
    }
    return { ...selected, plan };
  } catch (error) {
    if (error instanceof CLIError && (error.code === "REVOCATION_FAILED" || error.code === "REVOKE_INVENTORY_UNVERIFIED")) throw error;
    throw new CLIError(
      "REVOCATION_FAILED",
      `Revocation failed before local logout: ${error instanceof Error ? error.message : String(error)}. Session, key, and replica files are retained for retry; local reads stay denied.`,
      ExitCode.ERROR,
      { hint: `Retry \`${CLI_NAME2} auth logout --revoke\` when online authority is available.` }
    );
  }
}
async function finishProfileLogout(ctx, options = {}) {
  const { online } = options;
  let replicasRemoved = [];
  let cleanupError;
  await ProfileManager.withLock(ctx.profile, async () => {
    const profile = await ProfileManager.getProfile(ctx.profile);
    if (options.keepReplicas && await hasGatedReplicaState(profile, ctx.profile, ctx.replication)) {
      throw new CLIError(
        "INVALID_ARGUMENT",
        "--keep-replicas is only available for legacy-only profiles without a replica gate or flag-owned state. Run plain `auth logout` to deny and erase local replicas.",
        ExitCode.USAGE_ERROR
      );
    }
    const session = await ProfileManager.getSession(ctx.profile);
    if (options.expectedSessionCid !== void 0 && (!session || !("delegationCid" in session) || session.delegationCid !== options.expectedSessionCid)) {
      throw new CLIError(
        "PROFILE_CHANGED_DURING_REVOKE",
        "The signed-in session changed during node revocation; the new local session and replica files were not erased.",
        ExitCode.ERROR
      );
    }
    const sessionOwner = session && "ownerDid" in session && typeof session.ownerDid === "string" ? session.ownerDid : void 0;
    const principal = sessionOwner ?? profile.ownerDid ?? profile.did;
    const purge = profilePurge(ctx.profile);
    if (online) {
      let gateRefusal = "";
      let tokenUnchanged;
      try {
        if (online.marker === null) {
          tokenUnchanged = online.gateSnapshot === await logoutGateSnapshot(ctx.profile);
        } else {
          const currentToken = await purge.deferredErase();
          tokenUnchanged = online.token ? currentToken?.deniedEpoch === online.token.deniedEpoch && currentToken.principalHash === online.token.principalHash : currentToken === null;
        }
      } catch (error) {
        if (!isReplicaError(error, ReplicaErrorCode.GATED)) throw error;
        tokenUnchanged = false;
        gateRefusal = ` ${error.message}`;
      }
      if (!session || JSON.stringify(session) !== online.sessionSnapshot || JSON.stringify(profile) !== online.profileSnapshot || await logoutInventorySnapshot(ctx.profile) !== online.inventorySnapshot || !tokenUnchanged) {
        throw new CLIError(
          "PROFILE_CHANGED_DURING_REVOKE",
          `The profile session, stored grants, or denied gate changed during online revocation; the new session and local files were not erased.${gateRefusal}`,
          ExitCode.ERROR
        );
      }
    }
    try {
      if (options.keepReplicas) {
        await clearProfileCredentials(ctx.profile, true);
      } else {
        const roots = await existingReplicaRoots(ctx.profile);
        let marker;
        let approval;
        if (online) {
          approval = online.approval;
          marker = online.marker ? await purge.completeRemoteLogout({ principal }) : null;
        } else {
          let pendingMarker = null;
          let remotePending = false;
          try {
            const pending = JSON.parse(await readFile2(
              join2(profilePath2(ctx.profile), REPLICA_LOGOUT_PENDING_FILE),
              "utf8"
            ));
            pendingMarker = pending;
            remotePending = pending.remotePending === true;
          } catch (error) {
            if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
            } else {
              throw new CLIError(
                "REPLICA_GATED",
                "The durable replica logout marker is unreadable; credentials and replica files remain for recovery.",
                ExitCode.ERROR
              );
            }
          }
          if (pendingMarker?.remoteAbandoned === true && !remotePending && profile.authSignedOut !== true && options.approveInventory === void 0) {
            const approval2 = await preflightLogout(purge, principal, pendingMarker.discardLocalChanges === true);
            if (JSON.stringify(pendingMarker.approvedUnknown) !== JSON.stringify(approval2.unknownEntries) || JSON.stringify(pendingMarker.knownRoots) !== JSON.stringify(approval2.knownRoots) || JSON.stringify(pendingMarker.knownEntries) !== JSON.stringify(approval2.knownEntries) || JSON.stringify(pendingMarker.missingDatabases) !== JSON.stringify(approval2.missingDatabases)) {
              throw new CLIError(
                "REPLICA_GATED",
                "Replica inventory changed after plain logout was committed; credentials and files remain, and the durable marker still denies local reads.",
                ExitCode.ERROR
              );
            }
            marker = pendingMarker;
          } else if (pendingMarker && !remotePending && options.approveInventory === void 0 && options.discardLocalChanges !== true) {
            if (session) assertPendingLogoutOwner(ctx.profile, pendingMarker.principalDigest, principal);
            marker = pendingMarker;
          } else {
            approval = await preflightLogout(
              purge,
              principal,
              remotePending || options.discardLocalChanges === true
            );
            if (options.approveInventory !== void 0 && !remotePending) {
              throw new CLIError(
                "INVALID_ARGUMENT",
                "--approve-inventory requires a pending remote logout with changed local files.",
                ExitCode.USAGE_ERROR
              );
            }
            if (remotePending) {
              try {
                marker = options.approveInventory !== void 0 ? await purge.approveChangedPlainLogout({
                  principal,
                  approval,
                  discardLocalChanges: true,
                  inventoryApprovalToken: options.approveInventory
                }) : await purge.abandonRemoteLogout({
                  principal,
                  approval,
                  discardLocalChanges: options.discardLocalChanges === true
                });
              } catch (error) {
                if (error instanceof Error && "inventoryApprovalToken" in error && "inventoryApprovalEntries" in error && Array.isArray(error.inventoryApprovalEntries)) {
                  process.stderr.write(`Inventory approval entries: ${JSON.stringify(
                    error.inventoryApprovalEntries
                  )}
`);
                  throw new CLIError("REPLICA_GATED", error.message, ExitCode.ERROR);
                }
                throw error;
              }
            } else {
              try {
                marker = pendingMarker && profile.authSignedOut === true && options.discardLocalChanges ? await purge.reapproveLogoutPending({ principal, approval }) : await purge.prepareLogoutPending({
                  principal,
                  approval,
                  discardLocalChanges: options.discardLocalChanges === true
                });
              } catch (error) {
                if (pendingMarker?.v === 2 && typeof error === "object" && error !== null && "code" in error && error.code === "REPLICA_GATED" && "gate" in error && error.gate === "gate_unavailable") {
                  const gatePath = join2(namedProfilePath(ctx.profile), REPLICA_GATE_FILE);
                  throw new CLIError(
                    "REPLICA_GATED",
                    `A damaged lock file from an interrupted logout; move it aside and re-run \`tc auth logout\`: ${gatePath}. Inspect it first to ensure it is not a valid replacement. ` + (profile.authSignedOut === true ? "The profile is already signed out; credentials remain removed, while replica data and the marker stay intact." : "Credentials and data stay intact; the marker remains and cleanup did not proceed."),
                    ExitCode.ERROR
                  );
                }
                throw error;
              }
            }
          }
        }
        if (marker) {
          const legacyRemoved = [];
          const report = await purge.recoverLogoutPending({
            signal: new AbortController().signal,
            clearCredentials: () => clearProfileCredentials(ctx.profile),
            eraseLegacyReplicas: async (inventory) => {
              legacyRemoved.push(...await eraseApprovedLegacyReplicas(ctx.profile, inventory));
            }
          });
          refuseRestoredGate(report);
          if (report.failed.length || report.remaining) {
            const signedOut = (await ProfileManager.getProfile(ctx.profile)).authSignedOut === true;
            throw new CLIError(
              "REPLICA_PURGE_FAILED",
              `Cleanup incomplete (${report.failed.map(({ code }) => code).join(", ") || `${report.remaining} intents remaining`}); ` + (signedOut ? "the profile is signed out and the durable marker denies local reads. Re-run `auth logout --discard-local-changes` to review any changed paths and finish cleanup without repeating node revocation." : "the durable marker denies local reads; credentials remain for retry. Re-run `auth logout` after fixing the failure."),
              ExitCode.ERROR,
              { failed: report.failed, remaining: report.remaining }
            );
          }
          replicasRemoved = marker.v === 2 ? roots : [...legacyRemoved, ...report.erased];
        } else if (profile.legacyReplicaCleanup === true || await gateHeldByAnotherAccount(ctx.profile, principal)) {
          await clearProfileCredentials(ctx.profile, true, true);
          replicasRemoved = await finishLegacyReplicaCleanup(
            ctx.profile,
            approval,
            options.discardLocalChanges === true
          );
        } else {
          const gate = await readGateSnapshot(profilePath2(ctx.profile));
          if (roots.length || gate && (gate.principalHash !== null || gate.intents.length)) {
            throw new CLIError(
              "REPLICA_GATED",
              "Replica files or pending intents survived without a durable logout marker; credentials remain for retry.",
              ExitCode.ERROR
            );
          }
          await clearProfileCredentials(ctx.profile, true, false, logoutKeepsKey(profile));
        }
      }
    } catch (error) {
      cleanupError = error instanceof Error && "code" in error && error.code === "REPLICA_GATED" ? new CLIError("REPLICA_GATED", error.message, ExitCode.ERROR) : error;
    }
  });
  if (cleanupError) throw cleanupError;
  return replicasRemoved;
}
async function runAuthLogin(options, cmd) {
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
        ExitCode.USAGE_ERROR
      );
    }
    if (options.keys !== void 0 && (options.device || options.manifest)) {
      throw new CLIError("INVALID_ARGUMENT", "`--keys` can't be used with `--device` or `--manifest`.", ExitCode.USAGE_ERROR);
    }
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
    await recoverPendingLogout(ctx.profile);
    const owner = options.owner === void 0 ? void 0 : canonicalOwnerDid(options.owner);
    const permissions = options.manifest ? await loadManifestPermissions(options.manifest, ctx.profile, { allowLogicalSpaces: true, ownerDid: owner, device: options.device === true, secrets: "exclude" }) : void 0;
    if (options.manifest && await manifestDeclaresSecrets(options.manifest)) {
      process.stderr.write("Sign-in skips the secrets field. To read a secret at sign-in, request explicit vault reads and decrypt on each secret's own key.\n");
    }
    if (permissions !== void 0) {
      const notice = broadSecretDecryptNotice(permissions);
      if (notice !== void 0) process.stderr.write(`${notice}
`);
    }
    const profileConfig = await ProfileManager.getProfile(ctx.profile).catch((error) => {
      if (error instanceof CLIError && error.code === "PROFILE_NOT_FOUND") return void 0;
      throw error;
    });
    const replicationOptions = {
      prefixes: options.replicationPrefix ?? profileConfig?.replication?.prefixes ?? [],
      ...options.replicationAllowSecrets === true || profileConfig?.replication?.allowSecrets === true ? { allowSecrets: true } : {},
      ...owner === void 0 ? {} : { ownerDid: owner }
    };
    const loginPermissions = permissions === void 0 ? void 0 : buildReplicationLoginRequest(permissions, {
      ...replicationOptions,
      ownerOpenKey: options.device !== true && resolveProfilePosture(profileConfig ?? {}) === "owner-openkey"
    });
    const persistHost = globalOpts.host !== void 0;
    if (options.device) {
      const nodeOrigin = await resolveDeviceNodeOrigin({
        host: ctx.host,
        explicitHost: persistHost,
        permissions: loginPermissions,
        ownerDid: owner ?? profileConfig?.ownerDid,
        registry: {
          registryUrl: ctx.tinycloudRegistryUrl,
          cacheStore: createProfileRegistryCacheStore2(ctx.profile),
          sequenceStore: createProfileRegistrySequenceStore2(ctx.profile),
          verdictCache: cliRegistryVerdictCache,
          onRegistryFallback: recordRegistryFallbackWarning
        }
      });
      const { profile, result } = await loginWithDeviceAuthorization({
        profileName: ctx.profile,
        nodeOrigin,
        shareOrigin: DEFAULT_SHARE_ORIGIN,
        permissions: loginPermissions,
        ...options.expiry === void 0 ? {} : { expiry: parseRequestedExpiry(parseExpiryOption(options.expiry)) },
        expectedOwner: owner,
        replaceSession: options.replaceSession === true,
        persistHost
      });
      await persistReplicationLogin(ctx.profile, replicationOptions);
      if (replicationOptions.allowSecrets) writeReplicationSecretsWarning();
      reportDeclined(result.declined);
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
        expiresAt: result.expiresAt
      });
      return;
    }
    let method;
    if (options.method) {
      if (options.method !== "local" && options.method !== "openkey") {
        throw new CLIError(
          "INVALID_METHOD",
          `Invalid auth method "${options.method}". Use "local" or "openkey".`,
          ExitCode.USAGE_ERROR
        );
      }
      method = options.method;
    } else if (options.keys !== void 0) {
      method = profileConfig?.authMethod === "openkey" || options.paste || options.owner ? "openkey" : "local";
    } else {
      method = scoped || explicitRenew ? "openkey" : await promptAuthMethod();
    }
    if (method === "local" && explicitRenew) {
      throw new CLIError("INVALID_ARGUMENT", "--renew needs OpenKey sign-in through an approval link: it can't be used with --method local.", ExitCode.USAGE_ERROR);
    }
    if (method === "openkey" && (options.keys !== void 0 || replicationOptions.prefixes.length > 0) && !options.paste && options.popup !== false && !process.stdin.isTTY && !process.stderr.isTTY) {
      throw new CLIError(
        "INTERACTIVE_LOGIN_REQUIRED",
        "Browser login needs a visible approval URL and would wait silently here. Use `--paste` to print the URL and provide the owner's code on stdin.",
        ExitCode.USAGE_ERROR
      );
    }
    if (method === "local") {
      buildReplicationLoginRequest(void 0, replicationOptions);
      await handleLocalAuth(ctx.profile, ctx.host, { replication: replicationOptions, keys: options.keys });
      await persistReplicationLogin(ctx.profile, replicationOptions);
      if (replicationOptions.allowSecrets) writeReplicationSecretsWarning();
    } else {
      const created = await ProfileManager.withLock(ctx.profile, async () => {
        if (await ProfileManager.profileExists(ctx.profile)) return void 0;
        return createKeyOnlyProfile(ctx.profile, globalOpts.host ?? DEFAULT_HOST);
      });
      if (created) process.stderr.write(`Created profile "${ctx.profile}"
`);
      const preparedCommitted = await handleOpenKeyAuth(ctx.profile, ctx.host, {
        paste: options.paste,
        noPopup: options.popup === false,
        permissions: loginPermissions,
        replication: replicationOptions,
        expiry: parseExpiryOption(options.expiry) ?? (options.manifest === void 0 ? void 0 : defaultManifestLoginExpiry(options.manifest, loginPermissions !== void 0 && withoutDefaultRenewal(loginPermissions))),
        expectedOwner: owner,
        replaceSession: options.replaceSession === true,
        persistHost,
        force: options.force === true,
        keys: options.keys,
        ...renew === void 0 ? {} : { renew },
        ...created === void 0 ? {} : { createdProfile: { previousDefaultProfile: created.previousDefaultProfile } }
      });
      if (!preparedCommitted) await persistReplicationLogin(ctx.profile, replicationOptions);
      if (replicationOptions.allowSecrets) writeReplicationSecretsWarning();
    }
  } catch (error) {
    return handleError(error);
  }
}
async function runAuthLogout(options, cmd) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
    if (options.revoke && options.keepReplicas) {
      throw new CLIError("INVALID_ARGUMENT", "--revoke cannot be combined with --keep-replicas.", ExitCode.USAGE_ERROR);
    }
    if (options.discardLocalChanges && options.keepReplicas) {
      throw new CLIError(
        "INVALID_ARGUMENT",
        "--discard-local-changes cannot be combined with --keep-replicas.",
        ExitCode.USAGE_ERROR
      );
    }
    if (options.approveInventory !== void 0 && !options.discardLocalChanges) {
      throw new CLIError(
        "INVALID_ARGUMENT",
        "--approve-inventory requires --discard-local-changes.",
        ExitCode.USAGE_ERROR
      );
    }
    if (options.approveInventory !== void 0 && (options.revoke || options.keepReplicas)) {
      throw new CLIError(
        "INVALID_ARGUMENT",
        "--approve-inventory only applies to a separate plain logout after a refused pending remote revocation.",
        ExitCode.USAGE_ERROR
      );
    }
    if (!options.revoke && !options.force && (options.keepReplicas || !await logoutWillKeepKey(ctx.profile))) {
      await assertShareHistoryAllowsKeyDrop(ctx.profile, "logout");
    }
    const online = options.revoke ? await revokeForLogout(ctx, options.discardLocalChanges === true) : void 0;
    const replicasRemoved = await finishProfileLogout(ctx, {
      keepReplicas: options.keepReplicas,
      discardLocalChanges: options.discardLocalChanges,
      approveInventory: options.approveInventory,
      online
    });
    const keyKept = await ProfileManager.getStoredKey(ctx.profile) !== null;
    outputJson({
      profile: ctx.profile,
      authenticated: false,
      keyKept,
      message: keyKept ? "Signed out. The key is kept, so a new grant can be imported for it. Grants already made for this key stay valid until they expire unless the owner revokes them." : "Signed out. The key was deleted; the next sign-in creates a new one.",
      replicasRemoved,
      replicasKept: options.keepReplicas === true,
      warning: online ? `The node confirmed revocation of the listed CIDs before local logout. Files you already shared stay available until each share expires or you revoke it (\`${CLI_NAME2} share revoke <id>\`).` : options.keepReplicas ? "Legacy replica files remain on disk; this local logout clears the session but does not revoke node grants. Purge the files before a future sign-in if they must not be reused." : `Logout is local; delegations and grants on the node stay valid until they expire. Use \`${CLI_NAME2} delegation revoke <cid>\` to end access now.`,
      ...online === void 0 ? {} : {
        revokedCids: online.plan.cids,
        revocationExcluded: online.plan.excluded
      }
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runAuthRotate(options, cmd) {
  try {
    const renew = readRenewOption(options, cmd);
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
    await rotateAuthKey(ctx.profile, ctx.host, {
      paste: options.paste,
      noPopup: options.popup === false,
      force: options.force === true,
      ...renew === void 0 ? {} : { renew }
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runAuthStatus(_options, cmd) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
    await recoverPendingLogout(ctx.profile);
    const hasKey = await ProfileManager.getKey(ctx.profile);
    const session = await ProfileManager.getSession(ctx.profile);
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
        address: profile?.address ?? null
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
        process.stdout.write(`
${signInAgainHint(ctx.profile, posture ?? void 0)}
`);
      }
    }
  } catch (error) {
    return handleError(error);
  }
}
async function runAuthRequest(options, cmd, secret) {
  let present;
  let createdUrl;
  let openedBrowser = false;
  try {
    const coordinatePending = secret?.coordinatePending === true;
    const startedAtMs = coordinatePending ? secret.startedAtMs ?? currentCommandEntryMs() ?? Date.now() : void 0;
    const renew = readRenewOption(options, cmd);
    noteUnneededYes(options.yes);
    if (options.secretsOnly && !options.manifest) {
      throw new CLIError("INVALID_ARGUMENT", "--secrets-only requires --manifest.", ExitCode.USAGE_ERROR);
    }
    const explicitRenew = renew === true || typeof renew === "number";
    if (explicitRenew && (!options.grant || options.device === true)) {
      throw new CLIError("INVALID_ARGUMENT", "--renew requires --grant through an OpenKey approval link: it can't be used with --device.", ExitCode.USAGE_ERROR);
    }
    if (options.timeout !== void 0 && (!options.grant || options.paste === true || options.device === true)) {
      throw new CLIError("INVALID_ARGUMENT", "--timeout requires --grant and cannot be combined with --paste or --device: only the approval request link can be left and resumed.", ExitCode.USAGE_ERROR);
    }
    const deadlineMs = options.timeout === void 0 ? void 0 : Date.now() + parseApprovalTimeout(options.timeout);
    const ctx = secret?.context ?? await ProfileManager.resolveContext(cmd.optsWithGlobals(), options.grant ? {} : { storedSession: "unused" });
    const initialSnapshot = options.grant ? await readProfileSnapshot(ctx.profile) : void 0;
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
    const requested = secret?.requested ?? (preset === void 0 ? await collectRequestedPermissions(options, ctx.profile, resolutionOptions) : await resolvePermissionSpaces(appsAgentPermissions(preset.mode, preset.appIds), ctx.profile, resolutionOptions));
    const notice = broadSecretDecryptNotice(requested);
    if (notice !== void 0) process.stderr.write(`${notice}
`);
    const sensitive = renewalIsSensitive(requested);
    const secrets = reachesSecrets(requested);
    const expiryOption = preset === void 0 ? parseExpiryOption(options.expiry) ?? (secrets && options.grant ? SECRET_GRANT_DEFAULT_EXPIRY : void 0) : APPS_AGENT_EXPIRY;
    if (secrets && expiryOption !== void 0 && parseRequestedExpiry(expiryOption).durationMs > SECRET_KEY_GRANT_MAX_MS) {
      throw new CLIError("INVALID_EXPIRY", `A grant of encryption or secrets permissions lasts at most ${SECRET_KEY_GRANT_MAX_MS / 864e5} days (7d); renew it with --renew instead.`, ExitCode.USAGE_ERROR);
    }
    const renewalLeaseSeconds = !explicitRenew ? void 0 : renewalLeaseFor(renewalChoiceFor(renew, requested), grantLifetimeSeconds(expiryOption === void 0 ? void 0 : openKeyExpiryParam(parseRequestedExpiry(expiryOption))));
    if (preset !== void 0) process.stderr.write(`
${appsAgentScopeNotice(preset.mode, preset.appIds)}

`);
    if (requested.length === 0) {
      throw new CLIError(
        "NO_CAPS_REQUESTED",
        "Provide at least one --cap, --permission, or --manifest.",
        ExitCode.USAGE_ERROR
      );
    }
    if (!options.grant) {
      const artifact = createPermissionRequestArtifact({
        profileName: ctx.profile,
        profile,
        host: ctx.host,
        requested,
        requestedExpiry: expiryOption
      });
      await appendPermissionRequestArtifact(ctx.profile, artifact);
      await emitPermissionRequestArtifact(artifact, options.emit);
      return;
    }
    const session = initialSnapshot ? initialSnapshot.session : await ProfileManager.getSession(ctx.profile);
    const key = initialSnapshot ? initialSnapshot.key : await ProfileManager.getKey(ctx.profile);
    const keyOnlyOpenKey = !session && profile.authMethod !== "local" && key !== null && profile.authSignedOut !== true && !options.device;
    if (profile.authMethod === "openkey" || options.device || keyOnlyOpenKey) assertNoCaveatLimits(requested);
    const ackOptions = { coordinatePending, deadlineMs };
    await completeApprovalResult(ctx.profile, void 0, ackOptions);
    let node;
    if (!keyOnlyOpenKey) node = await ensureAuthenticated(ctx);
    const existing = options.fresh ? storedGrantsCovering(await loadAdditionalDelegations(ctx.profile), requested, profile.ownerDid) : [];
    if (!options.fresh && node?.hasRuntimePermissions(requested)) {
      const grant = { changed: false, missing: [], added: [] };
      if (secret) return await secret.reportAccess(node, grant);
      outputJson(grant);
      return;
    }
    if (profile.authMethod === "openkey" || options.device || keyOnlyOpenKey) {
      if (!key) {
        throw new CLIError("NO_KEY", `No key found for profile "${ctx.profile}". Run \`${CLI_NAME2} --profile ${ctx.profile} auth rotate\` to create a new key and sign in.`, ExitCode.AUTH_REQUIRED);
      }
      const openkeyHost = resolveOpenKeyHost(profile);
      const grants = [];
      const expiryCap = expiryOption === void 0 ? void 0 : parseRequestedExpiry(expiryOption);
      const grantLinkOptsIn = options.paste === true && preset === void 0 && renewalLeaseSeconds === void 0;
      const expectedOwner = secret?.owner ?? pinnedOwner(profile);
      if (secret) {
        const agent = keyToDID(key).split("#", 1)[0];
        present = (url) => secret.presentUrl(url, agent);
      }
      const proof = {
        key,
        sessionDid: profile.sessionDid ?? profile.did,
        expectedOwner,
        ownerProfile: ownerProfileFor(ctx.profile, profile),
        expiry: expiryCap,
        // Only a plain paste link for a custom grant opts in; the device and approval-request paths, and the agent
        // preset, keep the --expiry ceiling.
        ...grantLinkOptsIn ? { expiryChangeable: true } : {}
      };
      const declined = [];
      const grantRenewals = /* @__PURE__ */ new Map();
      const uncommittedGrants = [];
      const groups = groupPermissionsBySpace(requested);
      const eagerCommit = coordinatePending && groups.length === 1;
      const notices = approvalNotices(groups);
      if (notices) process.stderr.write(`${notices.intro}
`);
      const expectedKeyDid = keyToDID(key);
      for (const [index, group] of groups.entries()) {
        if (notices) process.stderr.write(`${notices.prompts[index]}
`);
        const request = grantRequestPermissions(group, profile.spaceId ?? profile.spaceName);
        const checkAlreadySatisfied = async () => {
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
        let coordinatedGrant;
        let activeSeen;
        let deferredBootstrapSession;
        const commitCollectedGrant = async (delegationData) => {
          if (activeSeen) activeSeen.result = delegationData;
          const approval = verifyOpenKeyApproval(delegationData, request, ctx.host, proof);
          const renewal = approvalRenewalOf(delegationData);
          if (renewal !== void 0) grantRenewals.set(approval.delegation, renewal);
          const staged2 = {
            delegation: approval.delegation,
            effective: permissionsFromDelegation(approval.delegation),
            renewal
          };
          const freshSnapshot = await readProfileSnapshot(ctx.profile);
          if (!freshSnapshot.profile || freshSnapshot.profile.authSignedOut === true || !freshSnapshot.key || keyToDID(freshSnapshot.key) !== expectedKeyDid) {
            if (keyOnlyOpenKey) {
              throw new CLIError(
                "PROFILE_CHANGED_DURING_LOGIN",
                `Profile "${ctx.profile}" changed while this login was in progress (another login, key rotation or logout). Nothing was saved; check \`${CLI_NAME2} --profile ${ctx.profile} context\` and run the login again if it is still needed.`,
                ExitCode.ERROR
              );
            }
            throw new CLIError(
              "AUTH_REQUIRED",
              `Profile "${ctx.profile}" was signed out or rotated its key while the approval request was in progress. Nothing was saved.`,
              ExitCode.AUTH_REQUIRED
            );
          }
          let needsRuntimeInstall = freshSnapshot.session !== null;
          if (!needsRuntimeInstall) {
            const bootstrapSessionData = renewal ? { ...approval.session, renewal } : approval.session;
            const bootstrapProfile = {
              ...freshSnapshot.profile,
              posture: freshSnapshot.profile.posture ?? "owner-openkey",
              sessionDid: freshSnapshot.profile.sessionDid ?? freshSnapshot.profile.did,
              authMethod: "openkey",
              spaceId: approval.delegation.spaceId,
              ...typeof bootstrapSessionData.ownerDid === "string" ? { ownerDid: bootstrapSessionData.ownerDid } : {}
            };
            try {
              await commitLogin(ctx.profile, freshSnapshot, {
                key,
                session: bootstrapSessionData,
                profile: bootstrapProfile,
                durable: true
              });
              await completeApprovalResult(ctx.profile, approval.delegation, ackOptions);
              node = await ensureAuthenticated(ctx);
              committedInCoordination = true;
              coordinatedGrant = staged2;
              return;
            } catch (commitError) {
              if (!(commitError instanceof CLIError) || commitError.code !== "PROFILE_CHANGED_DURING_LOGIN") {
                throw commitError;
              }
              const afterRace = await readProfileSnapshot(ctx.profile);
              if (!afterRace.profile || afterRace.profile.authSignedOut === true || !afterRace.key || keyToDID(afterRace.key) !== expectedKeyDid || !afterRace.session) {
                throw commitError;
              }
              needsRuntimeInstall = true;
            }
          }
          if (needsRuntimeInstall) {
            node = await ensureAuthenticated(ctx);
            if (!options.fresh && node.hasRuntimePermissions(request)) {
              await completeApprovalResult(ctx.profile, void 0, ackOptions).catch(() => void 0);
              satisfiedInCoordination = true;
              committedInCoordination = true;
              return;
            }
            await activateAndStoreOpenKeyGrants(
              ctx.profile,
              ctx.host,
              node,
              [staged2],
              expectedKeyDid,
              options.manifest ? "manifest" : "cli",
              ackOptions
            );
            committedInCoordination = true;
            coordinatedGrant = staged2;
          }
        };
        let delegation;
        try {
          delegation = await refusing({ profileName: ctx.profile, key, storedKey: key }, async (seen) => {
            activeSeen = seen;
            let delegationData;
            if (options.device) {
              const approval2 = await acquireDeviceDelegation({
                sessionDid: keyToDID(key),
                jwk: key,
                nodeOrigin: ctx.host,
                shareOrigin: DEFAULT_SHARE_ORIGIN,
                permissions: request,
                expiry: parseRequestedExpiry(expiryOption ?? "7d"),
                expectedOwner: pinnedOwner(profile),
                profileName: ctx.profile,
                ownerProfile: ownerProfileFor(ctx.profile, profile),
                openkeyHost: resolveDeviceApiHost(profile)
              });
              declined.push(...approval2.declined);
              delegationData = approval2.session;
            } else {
              delegationData = await startAuthFlow(profile.did, {
                profileName: ctx.profile,
                expectedOwner,
                ...coordinatePending ? {
                  coordinatePending,
                  startedAtMs,
                  alreadySatisfied: options.fresh ? void 0 : checkAlreadySatisfied,
                  ...eagerCommit ? { onApprovalCollected: commitCollectedGrant } : {}
                } : {},
                ...present && {
                  onApprovalRequest: async ({ approvalUrl }) => {
                    createdUrl = present(approvalUrl);
                    if (secret.open && !openedBrowser) {
                      openedBrowser = true;
                      if (!await tryOpenBrowser(createdUrl)) warnBrowserNotOpened();
                    }
                  }
                },
                ...secret && { beforeNewApprovalRequest: () => secret.beforeCreate(ctx.host) },
                jwk: key,
                host: ctx.host,
                permissions: request,
                openkeyHost,
                expiry: expiryCap === void 0 ? void 0 : openKeyExpiryParam(expiryCap),
                noPopup: options.popup === false,
                paste: options.paste,
                ...deadlineMs === void 0 ? {} : { approvalWait: { deadlineMs, step: index + 1, of: groups.length } },
                approvalStep: { step: index + 1, of: groups.length },
                ...grantLinkOptsIn ? { expiryChangeable: true } : {},
                ...renewalLeaseSeconds === void 0 ? {} : {
                  renewalLeaseSeconds,
                  ...sensitive ? {} : { renewalPurpose: "standing" }
                }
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
            const renewal = approvalRenewalOf(delegationData);
            if (renewal !== void 0) grantRenewals.set(approval.delegation, renewal);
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
          const bootstrapProfile = {
            ...profile,
            posture: profile.posture ?? "owner-openkey",
            sessionDid: profile.sessionDid ?? profile.did,
            authMethod: "openkey",
            spaceId: delegation.spaceId,
            ...typeof deferredBootstrapSession.ownerDid === "string" ? { ownerDid: deferredBootstrapSession.ownerDid } : {}
          };
          await commitLogin(ctx.profile, initialSnapshot, {
            key,
            session: deferredBootstrapSession,
            profile: bootstrapProfile,
            durable: true
          });
          await completeApprovalResult(ctx.profile, delegation, ackOptions);
          node = await ensureAuthenticated(ctx);
          grants.push({
            delegation,
            effective: permissionsFromDelegation(delegation),
            renewal: grantRenewals.get(delegation)
          });
          continue;
        }
        const staged = {
          delegation,
          effective: permissionsFromDelegation(delegation),
          renewal: grantRenewals.get(delegation)
        };
        grants.push(staged);
        uncommittedGrants.push(staged);
      }
      if (!node) node = await ensureAuthenticated(ctx);
      if (uncommittedGrants.length > 0) {
        await activateAndStoreOpenKeyGrants(ctx.profile, ctx.host, node, uncommittedGrants, expectedKeyDid, options.manifest ? "manifest" : "cli", ackOptions);
      }
      const delegationCids2 = grants.map(({ delegation }) => delegation.cid);
      const expiry2 = grants.at(-1)?.delegation.expiry.toISOString();
      reportDeclined(declined);
      if (coordinatePending && delegationCids2.length === 0) {
        const grant2 = { changed: false, missing: [], added: [] };
        if (secret) return await secret.reportAccess(node, grant2);
        outputJson(grant2);
        return;
      }
      const grant = {
        changed: delegationCids2.length > 0,
        added: grants.flatMap(({ effective }) => effective),
        delegationCid: delegationCids2[0],
        delegationCids: delegationCids2,
        expiry: expiry2,
        ...options.device ? { declined } : {},
        ...options.fresh ? { fresh: true, existingDelegationCids: existing.map((grant2) => grant2.cid) } : {}
      };
      if (secret) return await secret.reportAccess(node, grant);
      outputJson(grant);
      return;
    }
    if (!node) node = await ensureAuthenticated(ctx);
    const delegations = await node.grantRuntimePermissions(
      requested,
      { expiry: expiryOption ?? CLI_DEFAULT_SESSION_EXPIRY_MS }
    );
    await persistCurrentLocalSession(ctx.profile, profile, node.restorableSession, node.replicaStamp);
    const delegationCids = [];
    let expiry;
    const localEffective = [];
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
        expiry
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
      expiry
    });
  } catch (error) {
    if (secret && present && error instanceof CLIError) {
      if (error.code === "SECRET_REQUEST_SAVE_ONLY") return secret.saveOnly();
      const { approvalPendingOf } = await import("./errors-KPXRUMS4.js");
      const pending = approvalPendingOf(error);
      if (pending) {
        const approvalUrl = createdUrl ?? present(pending.approvalUrl);
        if (secret.open && !openedBrowser && createdUrl && !await tryOpenBrowser(approvalUrl)) warnBrowserNotOpened();
        return handleError(new CLIError(error.code, error.message, error.exitCode, {
          ...error.metadata,
          pending: { ...pending, approvalUrl }
        }));
      }
    }
    if (!secret && error instanceof CLIError && error.code === "OWNER_DID_UNKNOWN") {
      return handleError(new CLIError(
        error.code,
        `Cannot determine the secrets owner for this profile. For a named read, use explicit manifest permissions: get on \`vault/secrets/<NAME>\` (set \`skipPrefix: true\`) and decrypt on that secret's own key. Then run \`${CLI_NAME2} auth login --method openkey --manifest <file> --owner <did>\` on this profile. Sign-in skips the \`secrets\` field.`,
        error.exitCode,
        error.metadata
      ));
    }
    return handleError(error);
  }
}
async function runAuthImport(source, options, cmd) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const raw = await readAuthArtifactSource(source, {
      stdin: options.stdin === true || options.paste === true
    });
    const parsed = JSON.parse(raw);
    if (isCompatiblePermissionRequestArtifact(parsed)) {
      await appendPermissionRequestArtifact(ctx.profile, parsed);
      outputJson({
        imported: true,
        kind: parsed.kind,
        requestId: parsed.requestId,
        requested: parsed.requested,
        next: `${CLI_NAME2} auth retry ${parsed.requestId}`
      });
      return;
    }
    if (isRequestBoundDelegationEnvelope(parsed)) {
      await importRequestBoundDelegationWithBootstrap(ctx, parsed);
      return;
    }
    const imported = normalizeDelegationImport(parsed);
    const { activateUnboundImport, storedDelegationKind, verifiedCompactAudience, STORED_GRANT_SKIP_REASONS } = await import("@tinycloud/operations/delegation-binding");
    const kind = storedDelegationKind({ delegation: imported.delegation });
    if (kind === "refused") {
      throw new CLIError(
        "INVALID_AUTH_IMPORT",
        "Imported delegation must carry exactly one string Authorization header.",
        ExitCode.USAGE_ERROR
      );
    }
    if (kind === "other") {
      throw new CLIError(
        "INVALID_AUTH_IMPORT",
        "Imported delegation must carry verifiable signed proof.",
        ExitCode.USAGE_ERROR
      );
    }
    const profile = await ProfileManager.getProfile(ctx.profile);
    let bootstrap;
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
    const signedAudience = kind === "compact" ? verifiedCompactAudience(node, imported.delegation) : void 0;
    let transportMatchesAudience = false;
    if (signedAudience !== void 0) {
      try {
        transportMatchesAudience = principalDidEquals2(imported.delegation.delegateDID, signedAudience);
      } catch {
      }
    }
    if (kind === "compact" && (signedAudience === void 0 || !transportMatchesAudience)) {
      const reason = signedAudience === void 0 ? "proof_invalid" : "audience_mismatch";
      const refusal = new CLIError(
        "DELEGATION_REJECTED",
        `Imported delegation was rejected (${reason}). No grant was stored.`,
        ExitCode.ERROR
      );
      if (bootstrap) await bootstrap.abandon(refusal);
      throw refusal;
    }
    const targetsSessionKey = kind === "signed-login" || signedAudience !== void 0 && principalDidEquals2(signedAudience, node.sessionDid);
    let importExpiry = imported.delegation.expiry;
    let signedExpiry;
    if (!targetsSessionKey && kind === "compact") {
      signedExpiry = signedCompactUcanExpiry(imported.delegation.delegationHeader.Authorization);
      if (signedExpiry === void 0 || importExpiry.getTime() !== signedExpiry.getTime()) {
        throw new CLIError(
          "DELEGATION_REJECTED",
          "Imported delegation was rejected (authority_invalid). No grant was stored.",
          ExitCode.ERROR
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
        record = await activateUnboundImport(
          node,
          imported.delegation,
          ctx.host
        );
      } catch (error) {
        const candidate = error !== null && typeof error === "object" && "reason" in error ? error.reason : void 0;
        const reason = typeof candidate === "string" && STORED_GRANT_SKIP_REASONS.includes(candidate) ? candidate : "invalid";
        const refusal = isActivationExpiry(error) ? delegationExpiredError() : new CLIError(
          "DELEGATION_REJECTED",
          `Imported delegation was rejected (${reason}). No grant was stored.`,
          ExitCode.ERROR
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
        imported.permissions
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
      expiry: importExpiry.toISOString()
    });
    outputJson({
      imported: true,
      activated,
      kind: "tinycloud.auth.delegation",
      requestId: imported.requestId ?? null,
      delegationCid: imported.delegation.cid,
      permissions,
      expiry: importExpiry.toISOString()
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runAuthGrant(source, options, cmd) {
  try {
    noteUnneededYes(options.yes);
    const deadlineMs = options.timeout === void 0 ? void 0 : Date.now() + parseApprovalTimeout(options.timeout);
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const profile = await ProfileManager.getProfile(ctx.profile);
    const raw = await readAuthArtifactSource(source, {
      stdin: options.stdin === true || options.paste === true
    });
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new CLIError("INVALID_AUTH_REQUEST", "The request file is not valid JSON.", ExitCode.USAGE_ERROR);
    }
    if (!isCompatiblePermissionRequestArtifact(parsed)) {
      throw new CLIError(
        "INVALID_AUTH_REQUEST",
        "Auth grant requires a tinycloud.auth.request artifact.",
        ExitCode.USAGE_ERROR
      );
    }
    assertRequestFields(parsed);
    const requested = finalizeSigningEntries(
      await resolvePermissionSpaces(entriesForSigning(parsed.requested), ctx.profile)
    );
    assertNoBotHistoryKey(requested);
    if (profile.authMethod === "openkey") assertNoCaveatLimits(requested);
    const [applications] = await resolvePermissionSpaces(
      [{ service: "tinycloud.kv", space: APPS_AGENT_SPACE, path: "", actions: ["tinycloud.kv/get"] }],
      ctx.profile
    );
    const scope = describeGrantScope(
      requested,
      parsed.requestedExpiry,
      applications.space ?? APPS_AGENT_SPACE,
      profile.authMethod === "openkey" ? OPENKEY_AGENT_MAX_LIFETIME_MS : void 0
    );
    process.stderr.write(`
${scope.text}

`);
    const resolvedRequest = { ...parsed, requested };
    const node = await ensureAuthenticated(ctx);
    let grant;
    if (profile.authMethod === "openkey") {
      assertOpenKeyAgentRequest(requested);
      const approval = await acquireOpenKeyApproval({
        ctx,
        profile,
        requested,
        expiryOption: Math.min(
          parseRequestedExpiry(parsed.requestedExpiry ?? APPS_AGENT_EXPIRY).durationMs,
          OPENKEY_AGENT_MAX_LIFETIME_MS
        ),
        exactApproval: true,
        noPopup: !(process.stdin.isTTY || process.stderr.isTTY),
        commandIntent: approvalCommandIntent(parsed),
        ...deadlineMs === void 0 ? {} : { approvalWait: { deadlineMs, step: 1, of: 1 } }
      });
      const recovered = await recoverApprovalCommand(ctx.profile, approval.delegation, parsed);
      if (recovered) {
        grant = recovered;
      } else {
        const approvalNode = await nodeFromOpenKeyApproval(ctx, approval.session);
        grant = {
          ...await grantAuthRequest(approvalNode, resolvedRequest, {
            expiry: approval.delegation.expiry.getTime() - Date.now()
          }),
          prompted: true
        };
      }
      process.stderr.write(`Grant lasts until ${grant.expiry}, the lifetime of the OpenKey approval.
`);
      if (approvalResultNeedsAck(approval.delegation)) {
        await commitApprovalCommand(ctx.profile, approval.delegation, parsed, grant);
        await completeApprovalResult(ctx.profile, approval.delegation);
        outputJson(grant);
        return;
      }
    } else {
      const keyEntries = requested.filter(isExactSecretKeyPermission);
      const otherEntries = requested.filter((permission) => !isExactSecretKeyPermission(permission));
      const signWith = async (signer) => {
        if (otherEntries.length > 0) {
          await ensureDelegationAuthority({
            ctx,
            profile,
            node: signer,
            requested: otherEntries,
            expiryOption: parsed.requestedExpiry
          });
        }
        return grantAuthRequest(signer, resolvedRequest);
      };
      grant = keyEntries.length === 0 ? await signWith(node) : await withExactKeyNode({ ctx, profile, keyEntries, expiry: parsed.requestedExpiry }, signWith);
    }
    await appendLocalGrantArtifact(ctx.profile, grant.delegation);
    await appendGrantHistory(ctx.profile, {
      addedCaps: grant.permissions,
      source: "cli",
      delegationCid: grant.delegationCid,
      expiry: grant.expiry
    });
    outputJson(grant);
  } catch (error) {
    return handleError(error);
  }
}
async function runAuthRetry(requestId, options, cmd) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts);
    const artifact = options.last ? await getLastPermissionRequestArtifact(ctx.profile) : requestId ? await getPermissionRequestArtifact(ctx.profile, requestId) : null;
    if (!artifact) {
      throw new CLIError(
        "REQUEST_NOT_FOUND",
        `${options.last ? `No stored permission requests exist for profile "${ctx.profile}".` : "Provide a requestId or use --last."} A stopped \`auth request ... --grant\` is not stored here: run the same command again (same flags, same profile) to resume the saved approval request if the requested access is unchanged.`,
        ExitCode.NOT_FOUND
      );
    }
    const node = await ensureAuthenticated(ctx);
    const covered = node.hasRuntimePermissions(artifact.requested);
    if (options.exec) {
      if (!covered) {
        throw new CLIError(
          "PERMISSIONS_MISSING",
          `Request ${artifact.requestId} is not covered yet. Import a delegation, then retry with --exec.`,
          ExitCode.PERMISSION_DENIED
        );
      }
      const command = isPermissionRequestArtifact(artifact) ? artifact.command : void 0;
      if (!command?.argv?.length) {
        throw new CLIError(
          "COMMAND_NOT_CAPTURED",
          `Request ${artifact.requestId} does not include a captured command.`,
          ExitCode.USAGE_ERROR
        );
      }
      await execCapturedCommand(command);
      return;
    }
    outputJson({
      requestId: artifact.requestId,
      covered,
      missing: covered ? [] : artifact.requested,
      command: isPermissionRequestArtifact(artifact) ? artifact.command ?? null : null
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runAuthCaps(options, cmd) {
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
            entry.addedCaps.map(compactPermission).join("; ")
          ])
        ) + "\n");
      }
      return;
    }
    const node = await ensureAuthenticated(ctx);
    const runtimeDelegations = node.getRuntimePermissionDelegations();
    const granted = runtimeDelegations.flatMap(permissionsFromDelegation);
    if (options.diff) {
      const requested = [await parseCapSpec(options.diff, ctx.profile)];
      const covered = node.hasRuntimePermissions(requested);
      outputJson({
        requested,
        changed: !covered,
        covered,
        // `missing` retained for backwards-compatible callers.
        missing: covered ? [] : requested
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
          entry.actions.join(", ")
        ])
      ) + "\n");
    }
  } catch (error) {
    return handleError(error);
  }
}
async function runAuthWhoami(_options, cmd) {
  try {
    const globalOpts = cmd.optsWithGlobals();
    const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
    const profile = await ProfileManager.getProfile(ctx.profile);
    const session = await ProfileManager.getSession(ctx.profile);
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
        address: profile.address ?? null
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
function describeSession(state, expiresAt) {
  switch (state) {
    case "missing":
      return "none";
    case "expired":
      return `expired ${expiresAt}`;
    case "present":
      return `active until ${expiresAt}`;
    case "renewed":
      return `renews until ${expiresAt}`;
    case "unknown-expiry":
      return "active (no recorded expiry)";
    case "unverified":
      return "not usable (no signed OpenKey proof)";
  }
}
async function emitPermissionRequestArtifact(artifact, emitOption) {
  if (typeof emitOption === "string" && emitOption.length > 0) {
    await mkdir(dirname(emitOption), { recursive: true });
    await writeFile(emitOption, JSON.stringify(artifact, null, 2) + "\n", "utf8");
    outputJson({
      emitted: true,
      path: emitOption,
      requestId: artifact.requestId,
      requested: artifact.requested
    });
    return;
  }
  outputJson(artifact);
}
async function readAuthArtifactSource(source, options) {
  if (options.stdin || source === "-" || !source && !isInteractive()) {
    return (await readStdin()).toString("utf8");
  }
  if (!source) {
    throw new CLIError(
      "IMPORT_SOURCE_REQUIRED",
      "Provide an artifact file, URL, or use --stdin.",
      ExitCode.USAGE_ERROR
    );
  }
  if (source.startsWith("http://") || source.startsWith("https://")) {
    return readUrl(source);
  }
  return readFile2(source, "utf8");
}
function readUrl(source) {
  return new Promise((resolve, reject) => {
    const getter = source.startsWith("https://") ? httpsGet : httpGet;
    const request = getter(source, (response) => {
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
          ExitCode.ERROR
        ));
        return;
      }
      const chunks = [];
      response.on("data", (chunk) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });
    request.on("error", reject);
  });
}
function normalizeDelegationImport(value) {
  if (isLegacyDelegationImportArtifact(value)) {
    const delegation = normalizePortableDelegation(value.delegation);
    return {
      requestId: value.requestId,
      delegation,
      permissions: Array.isArray(value.permissions) && value.permissions.length > 0 ? value.permissions : permissionsFromDelegation(delegation)
    };
  }
  if (isStoredDelegationLike(value)) {
    const delegation = normalizePortableDelegation(value.delegation);
    return {
      delegation,
      permissions: Array.isArray(value.permissions) && value.permissions.length > 0 ? value.permissions : permissionsFromDelegation(delegation)
    };
  }
  if (isPortableDelegationLike(value)) {
    const delegation = normalizePortableDelegation(value);
    return {
      delegation,
      permissions: permissionsFromDelegation(delegation)
    };
  }
  throw new CLIError(
    "INVALID_AUTH_IMPORT",
    "Auth import must be a tinycloud.auth.delegation artifact, a portable delegation, or a tinycloud.auth.request artifact.",
    ExitCode.USAGE_ERROR
  );
}
function isLegacyDelegationImportArtifact(value) {
  if (value === null || typeof value !== "object") return false;
  const candidate = value;
  return candidate.kind === "tinycloud.auth.delegation" && candidate.version === 1 && !Object.hasOwn(candidate, "requestId") && candidate.delegation !== null && typeof candidate.delegation === "object";
}
function isRequestBoundDelegationEnvelope(value) {
  if (value === null || typeof value !== "object") return false;
  const candidate = value;
  return candidate.kind === "tinycloud.auth.delegation" && candidate.version === 1 && Object.hasOwn(candidate, "requestId");
}
function delegationTargetsDelegateSessionKey(profile, delegateDid) {
  return resolveProfilePosture(profile) === "delegate-session" && delegateDid.split("#", 1)[0] === (profile.sessionDid ?? profile.did).split("#", 1)[0];
}
async function importRequestBoundDelegationWithBootstrap(ctx, artifact) {
  const profile = await ProfileManager.getProfile(ctx.profile);
  const transport = typeof artifact === "object" && artifact !== null && "delegation" in artifact ? artifact.delegation : void 0;
  const delegateDid = typeof transport === "object" && transport !== null && "delegateDID" in transport ? transport.delegateDID : void 0;
  const replaceSession = typeof delegateDid === "string" && delegationTargetsDelegateSessionKey(profile, delegateDid);
  if (!replaceSession && (resolveProfilePosture(profile) !== "delegate-session" || await ProfileManager.getSession(ctx.profile) !== null)) {
    await importRequestBoundDelegation(ctx, artifact);
    return;
  }
  const candidate = artifact;
  const delegation = normalizePortableDelegation(candidate.delegation);
  if (replaceSession) await recoverPendingLogout(ctx.profile);
  const bootstrap = await bootstrapDelegatedSession(ctx, delegation, { replaceSession });
  try {
    await importRequestBoundDelegation(ctx, artifact);
  } catch (error) {
    await bootstrap.abandon(error);
  }
}
async function importRequestBoundDelegation(ctx, artifact) {
  const result = await invokeOperation(
    "tinycloud.auth.import",
    1,
    // `tc auth import` is a direct human CLI invocation. This explicit opt-in
    // preserves owner-profile imports under the operations owner posture gate;
    // it has no effect on delegate-session execution.
    { profile: ctx.profile, host: ctx.host, allowOwnerProfile: true },
    artifact
  );
  const warnings = operationWarnings(result.warnings);
  const metadata = warnings.length === 0 ? void 0 : { warnings };
  switch (result.status) {
    case "ok": {
      const output = result.output;
      outputJson({
        imported: true,
        activated: output.activated,
        kind: "tinycloud.auth.delegation",
        requestId: typeof artifact === "object" && artifact !== null && typeof artifact.requestId === "string" ? artifact.requestId : null,
        delegationCid: output.cid,
        permissions: output.effectivePermissions,
        expiry: output.expiry
      });
      outputWarnings(warnings);
      return;
    }
    case "authority_required":
      throw new CLIError(
        "AUTHORITY_REQUIRED",
        "The active session requires additional authority before importing this delegation.",
        ExitCode.PERMISSION_DENIED,
        metadata
      );
    case "setup_required":
      throw new CLIError(
        "SETUP_REQUIRED",
        "The active profile requires setup before importing this delegation.",
        ExitCode.ERROR,
        metadata
      );
    case "error":
      throw withSignInHint(cliErrorFromService({ ...result.error, meta: metadata }), ctx.profile, result.context.posture);
  }
}
function isStoredDelegationLike(value) {
  if (value === null || typeof value !== "object") return false;
  const candidate = value;
  return isPortableDelegationLike(candidate.delegation);
}
function isPortableDelegationLike(value) {
  if (value === null || typeof value !== "object") return false;
  const candidate = value;
  return typeof candidate.cid === "string" && typeof candidate.spaceId === "string" && typeof candidate.path === "string" && Array.isArray(candidate.actions) && candidate.delegationHeader !== void 0 && typeof candidate.delegationHeader === "object";
}
function normalizePortableDelegation(delegation) {
  const rawExpiry = delegation.expiry;
  const expiry = rawExpiry instanceof Date ? rawExpiry : new Date(String(rawExpiry));
  if (Number.isNaN(expiry.getTime())) {
    throw new CLIError(
      "INVALID_AUTH_IMPORT",
      "Imported delegation must include a valid expiry.",
      ExitCode.USAGE_ERROR
    );
  }
  return { ...delegation, expiry };
}
async function activateAndStoreOpenKeyGrants(profileName, host, node, grants, expectedKeyDid, source, ackOptions) {
  if (grants.length === 0) return;
  const records = await Promise.all(grants.map(async ({ delegation, effective, renewal }) => ({
    ...await cliGrantRecord(node, delegation, effective, host),
    ...renewal === void 0 ? {} : { renewal }
  })));
  for (const { delegation } of grants) await node.useRuntimeDelegation(delegation);
  await ProfileManager.withLock(profileName, async () => {
    const current = await ProfileManager.getProfile(profileName);
    if (current.authSignedOut === true) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${profileName}" was signed out while the grant was in flight; nothing was saved.`,
        ExitCode.AUTH_REQUIRED
      );
    }
    try {
      await lstat(join2(profilePath2(profileName), REPLICA_LOGOUT_PENDING_FILE));
      throw new CLIError(
        "AUTH_REQUIRED",
        `A durable logout started on profile "${profileName}" while the grant was in flight; nothing was saved.`,
        ExitCode.AUTH_REQUIRED
      );
    } catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")) throw error;
    }
    const storedKey = await ProfileManager.getKey(profileName);
    if (!storedKey || keyToDID(storedKey) !== expectedKeyDid) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${profileName}" ${storedKey ? "changed" : "lost"} its signing key while the grant was in flight; nothing was saved.`,
        ExitCode.AUTH_REQUIRED
      );
    }
    for (const { delegation, effective } of grants) {
      await appendGrantHistory(profileName, {
        addedCaps: effective,
        source,
        delegationCid: delegation.cid,
        expiry: delegation.expiry.toISOString()
      });
    }
    await appendAdditionalDelegations(profileName, records);
  }, { timeoutMs: 15e3 });
  for (const { delegation } of grants) await completeApprovalResult(profileName, delegation, ackOptions);
}
async function acquireOpenKeyApproval(params) {
  assertNoCaveatLimits(params.requested);
  if (params.requested.some(isRawCidRevocationPermission)) {
    throw new CLIError(
      "RAW_RECAP_RESOURCE_UNSUPPORTED",
      "OpenKey cannot sign raw urn:cid revocation authority.",
      ExitCode.PERMISSION_DENIED
    );
  }
  const key = await ProfileManager.getKey(params.ctx.profile);
  if (!key) {
    throw new CLIError(
      "NO_KEY",
      `No key found for profile "${params.ctx.profile}". Run \`${CLI_NAME2} --profile ${params.ctx.profile} auth rotate\` to create a new key and sign in.`,
      ExitCode.AUTH_REQUIRED
    );
  }
  const expiryCap = params.expiryOption === void 0 ? void 0 : parseRequestedExpiry(params.expiryOption);
  const anchorSpace = params.anchorSpace ?? params.profile.spaceId ?? params.profile.spaceName;
  const request = grantRequestPermissions(params.requested, anchorSpace);
  const acquireOpenKey = params.openKeyAcquisition ?? startAuthFlow;
  return refusing({ profileName: params.ctx.profile, key, storedKey: key }, async (seen) => {
    const delegationData = await acquireOpenKey(params.profile.did, {
      profileName: params.ctx.profile,
      expectedOwner: pinnedOwner(params.profile),
      jwk: key,
      host: params.ctx.host,
      permissions: request,
      ...params.reason === void 0 ? {} : { reason: params.reason },
      openkeyHost: resolveOpenKeyHost(params.profile),
      expiry: expiryCap === void 0 ? void 0 : openKeyExpiryParam(expiryCap),
      noPopup: params.noPopup,
      commandIntent: params.commandIntent,
      ...params.approvalWait === void 0 ? {} : { approvalWait: params.approvalWait }
    });
    seen.result = delegationData;
    return verifyOpenKeyApproval(delegationData, request, params.ctx.host, {
      key,
      sessionDid: params.profile.sessionDid ?? params.profile.did,
      expectedOwner: pinnedOwner(params.profile),
      expiry: expiryCap,
      exactApproval: params.exactApproval === true
    });
  });
}
async function nodeFromOpenKeyApproval(ctx, session) {
  const ownerParts = session.ownerDid.split(":");
  const host = ctx.host;
  const node = new TinyCloudNode({
    host,
    registryCacheStore: createProfileRegistryCacheStore2(ctx.profile),
    registrySequenceStore: createProfileRegistrySequenceStore2(ctx.profile),
    registryVerdictCache: cliRegistryVerdictCache,
    onRegistryFallback: recordRegistryFallbackWarning,
    tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || ctx.tinycloudRegistryUrl
  });
  await node.restoreSession({
    delegationHeader: session.delegationHeader,
    delegationCid: session.delegationCid,
    spaceId: session.spaceId,
    jwk: session.jwk,
    verificationMethod: session.verificationMethod,
    address: ownerParts[4],
    chainId: Number(ownerParts[3]),
    siwe: session.siwe,
    signature: session.signature,
    expiresAt: session.expiresAt,
    tinycloudHosts: [host]
  });
  return node;
}
async function ensureDelegationAuthority(params) {
  if (!params.force && params.node.hasRuntimePermissions(params.requested)) return void 0;
  if (params.profile.authMethod === "openkey") assertNoCaveatLimits(params.requested);
  if (params.profile.authMethod === "openkey") {
    if (params.persist === false) {
      if (params.expiryOption === void 0) {
        throw new CLIError(
          "AUTHORITY_EXPIRY_REQUIRED",
          "One-use command authority needs an explicit lifetime; none was given, so no approval was requested.",
          ExitCode.ERROR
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
        ExitCode.PERMISSION_DENIED
      );
    }
    const key = await ProfileManager.getKey(params.ctx.profile);
    if (!key) {
      throw new CLIError(
        "NO_KEY",
        `No key found for profile "${params.ctx.profile}". Run \`${CLI_NAME2} --profile ${params.ctx.profile} auth rotate\` to create a new key and sign in.`,
        ExitCode.AUTH_REQUIRED
      );
    }
    const openkeyHost = resolveOpenKeyHost(params.profile);
    const acquireOpenKey = params.openKeyAcquisition ?? startAuthFlow;
    const expiryCap = params.expiryOption === void 0 ? void 0 : parseRequestedExpiry(params.expiryOption);
    const proof = {
      key,
      sessionDid: params.profile.sessionDid ?? params.profile.did,
      expectedOwner: pinnedOwner(params.profile),
      expiry: expiryCap,
      exactApproval: params.exactApproval === true
    };
    const anchorSpace = params.anchorSpace ?? params.profile.spaceId ?? params.profile.spaceName;
    const grants = [];
    const readiness = [];
    for (const group of [params.requested]) {
      const request = grantRequestPermissions(group, anchorSpace);
      const delegation = await refusing({ profileName: params.ctx.profile, key, storedKey: key }, async (seen) => {
        const delegationData = await acquireOpenKey(params.profile.did, {
          profileName: params.ctx.profile,
          expectedOwner: pinnedOwner(params.profile),
          jwk: key,
          host: params.ctx.host,
          permissions: request,
          ...params.reason === void 0 ? {} : { reason: params.reason },
          openkeyHost,
          expiry: expiryCap === void 0 ? void 0 : openKeyExpiryParam(expiryCap),
          noPopup: params.noPopup
        });
        seen.result = delegationData;
        readiness.push(delegationData);
        return portableFromOpenKeyDelegation(delegationData, request, params.ctx.host, proof);
      });
      grants.push({ delegation, effective: permissionsFromDelegation(delegation) });
    }
    await activateAndStoreOpenKeyGrants(params.ctx.profile, params.ctx.host, params.node, grants, keyToDID(key), "cli");
    for (const [index, data] of readiness.entries()) {
      await ensureSpaceSetup(params.ctx, data, grants[index].effective, params.spaceSetupTimeoutMs?.(), async () => ({ node: params.node }));
    }
    return;
  }
  const delegations = await params.node.grantRuntimePermissions(
    params.requested,
    { expiry: params.expiryOption ?? CLI_DEFAULT_SESSION_EXPIRY_MS }
  );
  if (params.persist === false) return delegations[0];
  for (const delegation of delegations) {
    const covering = permissionsFromDelegation(delegation);
    await appendAdditionalDelegation(
      params.ctx.profile,
      await cliGrantRecord(params.node, delegation, covering, params.ctx.host)
    );
    await appendGrantHistory(params.ctx.profile, {
      addedCaps: covering,
      source: "cli",
      delegationCid: delegation.cid,
      expiry: delegation.expiry.toISOString()
    });
  }
}
var OPENKEY_AGENT_MAX_LIFETIME_MS = parseRequestedExpiry(APPS_AGENT_EXPIRY).durationMs;
function assertOpenKeyAgentRequest(requested) {
  assertNoBotHistoryKey(requested);
  if (requested.some((permission) => isRawEncryptionPermission(permission) && !isDecryptOnlyExactSecretKey(permission) || isRawCidRevocationPermission(permission))) {
    throw new CLIError(
      "RAW_RECAP_RESOURCE_UNSUPPORTED",
      "OpenKey cannot approve raw urn:cid or raw encryption authority for an agent request.",
      ExitCode.PERMISSION_DENIED
    );
  }
  if (groupPermissionsBySpace(requested).length !== 1) {
    throw new CLIError(
      "AGENT_GRANT_MULTIPLE_SPACES",
      "An agent grant must cover exactly one space. Request one space per auth request.",
      ExitCode.PERMISSION_DENIED
    );
  }
}
function execCapturedCommand(command) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [process.argv[1], ...command.argv], {
      cwd: command.cwd,
      env: process.env,
      stdio: "inherit"
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) {
        reject(new CLIError(
          "COMMAND_SIGNAL",
          `Captured command exited from signal ${signal}.`,
          ExitCode.ERROR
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
async function collectRequestedPermissions(options, profile, resolutionOptions = {}) {
  const permissions = [];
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
      ...options.secretsOnly === true ? { secrets: "only" } : {}
    }));
  }
  return permissions;
}
function parseExpiryOption(raw) {
  if (raw === void 0 || raw === null) return void 0;
  if (typeof raw !== "string" || raw.length === 0) {
    throw new CLIError(
      "INVALID_EXPIRY",
      `--expiry must be a string (e.g. "7d", "30m") or a millisecond integer.`,
      ExitCode.USAGE_ERROR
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
function groupPermissionsBySpace(permissions) {
  const groups = /* @__PURE__ */ new Map();
  const rawEntries = [];
  for (const permission of permissions) {
    if (isRawEncryptionPermission(permission) || isRawCidRevocationPermission(permission)) {
      rawEntries.push(permission);
      continue;
    }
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
function portableFromOpenKeyDelegation(data, requested, host, proof) {
  return verifyOpenKeyApproval(data, requested, host, proof).delegation;
}
function verifyOpenKeyApproval(data, requested, host, proof) {
  const { session, legacyNested } = verifyScopedLogin(data, proof.key, proof.sessionDid, requested, {
    expectedOwner: proof.expectedOwner,
    ...proof.ownerProfile === void 0 ? {} : { ownerProfile: proof.ownerProfile },
    expiry: proof.expiry,
    ...proof.expiryChangeable === true ? { expiryChangeable: true } : {},
    purpose: "grant",
    exactApproval: proof.exactApproval
  });
  if (legacyNested.length > 0) {
    throw new CLIError(
      "OPENKEY_GRANT_BROADENED",
      "OpenKey signed decrypt inside the space instead of on the raw network. The OpenKey deployment is too old for agent secret reads.",
      ExitCode.PERMISSION_DENIED
    );
  }
  const returnedSpace = data.spaceId;
  const effective = session.permissions;
  const spaced = effective.filter(
    (permission) => !isRawEncryptionPermission(permission) && !isRawCidRevocationPermission(permission)
  );
  const primary = spaced.find((permission) => permission.service !== "tinycloud.capabilities") ?? spaced[0] ?? effective[0];
  const resources = effective.map((permission) => ({
    service: permission.service.slice("tinycloud.".length),
    space: isRawCidRevocationPermission(permission) ? permission.space : isVerifiedRawEncryptionPermission(permission) ? "encryption" : permission.space,
    path: permission.path,
    actions: [...permission.actions],
    ...permission.caveats === void 0 ? {} : { caveats: structuredClone(permission.caveats) }
  }));
  const ownerParts = session.ownerDid.split(":");
  const delegation = {
    cid: data.delegationCid,
    delegationHeader: data.delegationHeader,
    spaceId: returnedSpace,
    path: primary.path,
    actions: [...primary.actions],
    resources,
    expiry: new Date(session.expiresAt),
    delegateDID: data.verificationMethod,
    ownerAddress: ownerParts[4],
    chainId: Number(ownerParts[3]),
    host,
    // Verified above; replay rebuilds the CACAO from it before trusting the grant.
    siweProof: { siwe: data.siwe, signature: data.signature }
  };
  trackApprovalResult(data, delegation);
  return { delegation, session };
}
async function rotateAuthKey(profileName, host, options = {}) {
  await recoverPendingLogout(profileName);
  const profile = await ProfileManager.getProfile(profileName);
  const posture = resolveProfilePosture(profile);
  const oldDid = profile.sessionDid ?? profile.did;
  const explicitRenew = options.renew === true || typeof options.renew === "number";
  if (posture === "delegate-session") {
    throw new CLIError(
      "ROTATE_DELEGATE_SESSION_UNSUPPORTED",
      `Profile "${profileName}" is a delegated session. Request or import a new owner delegation instead of rotating it locally.`,
      ExitCode.PERMISSION_DENIED
    );
  }
  if (profile.authMethod === "local" || posture === "local-owner-key") {
    if (explicitRenew) {
      throw new CLIError(
        "INVALID_ARGUMENT",
        "--renew needs OpenKey sign-in through an approval link: it can't be used with a local profile.",
        ExitCode.USAGE_ERROR
      );
    }
    if (!profile.privateKey) {
      throw new CLIError(
        "LOCAL_OWNER_KEY_REQUIRED",
        `Profile "${profileName}" does not have a local owner private key. Run \`${CLI_NAME2} auth login --method local\` first.`,
        ExitCode.AUTH_REQUIRED
      );
    }
    const result2 = await handleLocalAuth(profileName, host, {
      emitOutput: false,
      keys: profile.namedKeys?.prefix
    });
    outputRotationResult(result2.profile, profileName, oldDid, "local");
    return;
  }
  if (profile.replication?.prefixes.length) {
    throw new CLIError(
      "V2_REQUIRED",
      "Replica-enabled OpenKey rotation requires an SDK-prepared SIWE v2 handoff; the existing key and session were not changed.",
      ExitCode.AUTH_REQUIRED
    );
  }
  if (!options.force) await assertShareHistoryAllowsKeyDrop(profileName, "rotate");
  const waiting = options.paste === true && explicitRenew && profile.namedKeys === void 0 ? await pendingRotationKey(profileName) : void 0;
  const { jwk, did } = waiting !== void 0 ? { jwk: waiting, did: keyToDID(waiting) } : await withSpinner("Generating session key...", async () => generateKey());
  const previousNotice = previousSignInNotice(await ProfileManager.getSession(profileName), profile);
  const result = await refreshOpenKeySession(profileName, host, {
    paste: options.paste,
    noPopup: options.noPopup,
    ...options.renew === void 0 ? {} : { renew: options.renew },
    ...profile.namedKeys === void 0 ? { rotation: { jwk, did } } : { keys: profile.namedKeys.prefix, expectedOwner: profile.ownerDid }
  });
  outputRotationResult(result.profile, profileName, oldDid, "openkey");
  if (previousNotice !== void 0) process.stderr.write(`${previousNotice}
`);
}
function outputRotationResult(profile, profileName, oldDid, authMethod) {
  outputJson({
    rotated: true,
    profile: profileName,
    oldDid,
    did: profile.did,
    sessionDid: profile.sessionDid ?? null,
    authMethod,
    spaceId: profile.spaceId ?? null
  });
}
async function persistCurrentLocalSession(profileName, profile, session, replicaStamp) {
  if (!session) return;
  await ProfileManager.withLock(profileName, async () => {
    if ((await ProfileManager.getProfile(profileName)).authSignedOut === true) {
      throw new CLIError(
        "PROFILE_CHANGED_DURING_LOGIN",
        "The profile was signed out while the local grant was in flight; its session and key were not restored.",
        ExitCode.ERROR
      );
    }
    try {
      await lstat(join2(profilePath2(profileName), REPLICA_LOGOUT_PENDING_FILE));
      throw new CLIError(
        "PROFILE_CHANGED_DURING_LOGIN",
        "A durable logout started while the local grant was in flight; its session and key were not restored.",
        ExitCode.ERROR
      );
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
      ...replicaStamp === void 0 ? {} : { replicaStamp }
    });
    if (profile.sessionDid !== session.verificationMethod || profile.spaceId !== session.spaceId || profile.namedKeys !== void 0) {
      await ProfileManager.updateProfile(profileName, (current) => withVerifiedNamedKeys({
        ...current,
        sessionDid: session.verificationMethod,
        spaceId: session.spaceId
      }, session));
    }
  });
}
async function handleLocalAuth(profileName, host, options = {}) {
  const snapshot = await readProfileSnapshot(profileName);
  const profile = snapshot.profile;
  const posture = profile ? resolveProfilePosture(profile) : null;
  let privateKey;
  let address;
  let did;
  if (profile && (profile.authMethod === "local" || posture === "local-owner-key") && profile.privateKey) {
    privateKey = profile.privateKey;
    address = profile.address ?? await deriveAddress(privateKey);
    did = profile.did.startsWith("did:pkh:") ? profile.did : addressToDID(address, profile.chainId ?? DEFAULT_CHAIN_ID);
    if (isInteractive()) {
      process.stderr.write(theme.muted("Using existing local key") + "\n");
      process.stderr.write(formatField("Address", address) + "\n");
    }
  } else {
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
  const namedKeys = options.keys === void 0 ? void 0 : parseKeysPrefix(options.keys, did);
  if (namedKeys !== void 0) await assertNodeSupportsNamedKeys(host);
  const sessionResult = await withSpinner("Signing in...", async () => {
    const replication = options.replication ?? profile?.replication;
    return localKeySignIn({
      privateKey,
      host,
      profile: profileName,
      tinycloudRegistryUrl: profile?.tinycloudRegistryUrl,
      ...namedKeys === void 0 ? {} : { keyAbilities: keyAbilitiesFor(namedKeys) },
      ...replication?.prefixes.length ? { replication } : {}
    });
  });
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
    ...sessionResult.replicaStamp === void 0 ? {} : { replicaStamp: sessionResult.replicaStamp }
  };
  const sessionDid = sessionResult.verificationMethod;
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
    createdAt: profile?.createdAt ?? (/* @__PURE__ */ new Date()).toISOString(),
    posture: profile?.posture ?? "local-owner-key",
    operatorType: profile?.operatorType ?? "human",
    authMethod: "local",
    privateKey,
    address,
    ...namedKeys === void 0 ? {} : { namedKeys }
  };
  if (namedKeys === void 0) delete updatedProfile.namedKeys;
  await commitLogin(profileName, snapshot, { key, session, profile: updatedProfile });
  if (namedKeys !== void 0 && sessionResult.networkReady === false) process.stderr.write(KEYS_FOLDER_NOT_READY);
  if (options.emitOutput ?? true) {
    outputJson({
      authenticated: true,
      profile: profileName,
      did,
      sessionDid,
      address,
      spaceId: sessionResult.spaceId,
      authMethod: "local"
    });
  }
  return { profile: updatedProfile, sessionResult };
}
async function handleOpenKeyAuth(profileName, host, options = {}) {
  const { profile, delegationData, declined, legacyNested, warnings } = await refreshOpenKeySession(profileName, host, options);
  reportDeclined(declined, legacyNested);
  for (const warning of warnings ?? []) {
    process.stderr.write(
      `${theme.warn("Warning:")} This node does not advertise ${warning.feature}. Sign-in continued without:
${warning.resources.map((resource) => `  ${safeInline(resource)}`).join("\n")}
Details: TC-3975
`
    );
  }
  await ensureSpaceSetup({ profile: profileName, host }, delegationData, delegationData.permissions);
  outputJson({
    authenticated: true,
    profile: profileName,
    did: profile.did,
    spaceId: delegationData.spaceId,
    ownerDid: profile.ownerDid ?? null,
    authMethod: "openkey",
    ...warnings === void 0 ? {} : { warnings },
    ...options.permissions ? {
      scoped: true,
      host,
      permissions: delegationData.permissions,
      declined,
      expiresAt: delegationData.expiresAt,
      activation: delegationData.hostActivated === true ? "confirmed-by-openkey" : "unverified"
    } : {}
  });
  return (options.replication?.prefixes.length ?? 0) > 0;
}
function reportDeclined(declined, signed) {
  if (declined.length === 0) return;
  process.stderr.write(
    `${theme.warn("Not granted in this session:")}
${declined.map((permission) => `  ${compactPermission(permission)}`).join("\n")}
`
  );
  if (declined.some((permission) => isRawEncryptionPermission(permission) && signed?.some((entry) => isRawEncryptionPermission(entry) && !isVerifiedRawEncryptionPermission(entry) && normalizePkhIdentifier(entry.path) === normalizePkhIdentifier(permission.path)))) {
    process.stderr.write(`${theme.warn("OpenKey signed decrypt inside the space; the TinyCloud node refuses that. The OpenKey deployment is too old for agent secret reads.")}
`);
  }
}
async function persistReplicationLogin(profileName, settings) {
  await ProfileManager.updateProfile(profileName, (profile) => {
    const { replication: _previous, ...rest } = profile;
    return settings.prefixes.length === 0 ? rest : {
      ...rest,
      replication: {
        prefixes: [...settings.prefixes],
        ...settings.allowSecrets === true ? { allowSecrets: true } : {}
      }
    };
  });
}
function writeReplicationSecretsWarning() {
  process.stderr.write(`${theme.warn("Warning:")} replication copies encrypted secret material to this device. The allow-secrets option does not grant decrypt.
`);
}
async function refreshPreparedOpenKeySession(params) {
  const { profileName, host, profile, snapshot, options, replication, permissions, expectedOwner, expiry } = params;
  assertNoCaveatLimits(permissions);
  const storedOwner = snapshot.session && snapshot.key && profile.sessionDid ? verifySignedSession(snapshot.session, snapshot.key, profile.sessionDid).ownerDid : void 0;
  const owner = options.expectedOwner ? canonicalOwnerDid(options.expectedOwner) : storedOwner;
  if (!owner || !permissions) {
    throw new CLIError(
      "V2_REQUIRED",
      "Replica-enabled OpenKey login needs --owner did:pkh:eip155:CHAIN:ADDRESS or a verified existing owner session; a stored profile owner field alone is not proof. No approval was started.",
      ExitCode.AUTH_REQUIRED
    );
  }
  if (expectedOwner && normalizePkhIdentifier(owner) !== normalizePkhIdentifier(expectedOwner)) {
    const names = ownerMismatchNames(expectedOwner, owner);
    throw new CLIError("OPENKEY_OWNER_MISMATCH", `Profile "${profileName}" belongs to ${names.expected}, and this sign-in is for ${names.actual}. No approval was started. ${anotherAccountSteps()}`, ExitCode.PERMISSION_DENIED);
  }
  const namedKeys = options.keys === void 0 ? void 0 : parseKeysPrefix(options.keys, canonicalOwnerDid(owner));
  if (namedKeys !== void 0) await assertNodeSupportsNamedKeys(host);
  if (options.force !== true) await assertShareHistoryAllowsKeyDrop(profileName, "login");
  const replicationConfig = createCliReplicationConfig(profileName, replication, { debug: false, quiet: true }, true);
  if (!replicationConfig) throw new CLIError("V2_REQUIRED", "Replica configuration is unavailable; no approval was started.", ExitCode.AUTH_REQUIRED);
  const space = permissions.find((permission) => permission.service === "tinycloud.kv")?.space ?? ownerSpaceId("default", owner);
  const capabilityRequest = composeManifestRequest([{
    app_id: "tc-cli",
    name: "TinyCloud CLI",
    space,
    prefix: "",
    defaults: false,
    includePublicSpace: false,
    expiry: `${expiry?.durationMs ?? CLI_DEFAULT_SESSION_EXPIRY_MS}ms`,
    permissions
  }], { includeAccountRegistryPermissions: false });
  const node = new TinyCloudNode({
    registryCacheStore: createProfileRegistryCacheStore2(profileName),
    registrySequenceStore: createProfileRegistrySequenceStore2(profileName),
    registryVerdictCache: cliRegistryVerdictCache,
    onRegistryFallback: recordRegistryFallbackWarning,
    tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || profile.tinycloudRegistryUrl,
    host,
    signer: ownerIdentitySigner(owner),
    capabilityRequest,
    includeAccountRegistryPermissions: false,
    autoBootstrapAccount: false,
    replication: replicationConfig,
    ...namedKeys === void 0 ? {} : { additionalRawAbilities: keyAbilitiesFor(namedKeys) },
    sessionExpirationMs: expiry?.durationMs ?? CLI_DEFAULT_SESSION_EXPIRY_MS
  });
  let handoff;
  let preparedDid;
  let handedBackSiwe;
  const gateWasActive = await readGateSnapshot(profilePath2(profileName)).then((gate) => gate !== void 0 && gate.principalHash !== null, () => true);
  try {
    if (namedKeys !== void 0) process.stderr.write(KEYS_APPROVAL_NOTE(namedKeys.prefix));
    const signIn = await node.signInWithOpenKey(async (prepared) => {
      preparedDid = prepared.verificationMethod;
      handoff = await startPreparedOpenKeyHandoff({
        prepared,
        openKeyHost: resolveOpenKeyHost(profile),
        noPopup: options.noPopup,
        paste: options.paste,
        ownerNotice: ownerLinkNotice(profileName, owner)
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
      expectedOwner: owner,
      ownerProfile: ownerProfileFor(profileName, profile),
      expiry,
      ...namedKeys === void 0 ? {} : { namedKeyRow: namedKeys }
    });
    const grant = namedKeys === void 0 ? "none" : namedKeysGrantIn(active.siwe, namedKeys);
    if (grant === "partial") throw partialKeysGrantError();
    const session = {
      ...verified.session,
      ...node.replicaStamp ? { replicaStamp: node.replicaStamp } : {},
      authMethod: "openkey"
    };
    const updatedProfile = {
      ...profile,
      host: options.persistHost === true || !profile.host ? host : profile.host,
      did: preparedDid,
      sessionDid: preparedDid,
      posture: profile.posture ?? "owner-openkey",
      operatorType: profile.operatorType ?? "human",
      authMethod: "openkey",
      ownerDid: owner,
      spaceId: active.spaceId,
      replication: {
        prefixes: [...replication.prefixes],
        ...replication.allowSecrets === true ? { allowSecrets: true } : {}
      }
    };
    if (namedKeys !== void 0) {
      delete updatedProfile.namedKeys;
      if (grant === "both") updatedProfile.namedKeys = namedKeys;
    }
    await commitLogin(profileName, snapshot, {
      key,
      session,
      profile: updatedProfile,
      durable: true,
      approved: { scope: session.permissions, ownerDid: owner, replaceSession: options.replaceSession === true }
    });
    await handoff?.complete(true);
    announceFirstOwner(profileName, expectedOwner, owner);
    if (namedKeys !== void 0) {
      if (grant === "both") await readyNamedKeysNetwork(node);
      else process.stderr.write(keysNotGrantedAfterLogin(profileName));
    }
    const proposed = warnings === void 0 ? permissions : permissions.filter((permission) => !isVerifiedRawEncryptionPermission(permission) || !warnings.some((warning) => warning.resources.includes(permission.path)));
    return {
      profile: updatedProfile,
      delegationData: session,
      declined: declinedPermissions(proposed, session.permissions, owner),
      legacyNested: verified.legacyNested,
      ...warnings === void 0 ? {} : { warnings }
    };
  } catch (error) {
    await handoff?.complete(false);
    await undoPreparedAttempt(profileName, node, owner, gateWasActive).catch(() => void 0);
    throw sdkMaxExpiryRefusal(error, expiry === void 0) ?? (namedKeys !== void 0 && isNarrowedRecapMismatch(error) && namedKeysGrantIn(handedBackSiwe, namedKeys) === "partial" ? partialKeysGrantError() : error);
  }
}
function preparedSignInOptions(expiry) {
  return {
    expiryChangeable: true,
    maxExpiresAt: expiry === void 0 ? defaultExpiryLimit : () => expiryLimit(expiry)
  };
}
var KEYS_APPROVAL_NOTE = (folder) => `On the OpenKey page, the row that mentions tinycloud.encryption lets this profile create and use keys in the folder "${folder}/". Keep every row ticked. To sign in without keys, untick that whole row and nothing else; any other change makes OpenKey refuse the sign-in.
`;
var keysNotGrantedAfterLogin = (profileName) => `You're signed in, but without named keys: the tinycloud.encryption permission wasn't approved. To add them, sign in again with \`${CLI_NAME2} --profile ${profileName} auth login --keys <folder>\` and leave the row that mentions tinycloud.encryption ticked.
`;
var KEYS_FOLDER_NOT_READY = `You're signed in, but your encryption keys aren't set up yet. Try \`${CLI_NAME2} keys ensure <folder>/<name>\` again in a minute.
`;
async function readyNamedKeysNetwork(node) {
  try {
    await node.ensureEncryptionNetwork();
  } catch {
    process.stderr.write(KEYS_FOLDER_NOT_READY);
  }
}
function isNarrowedRecapMismatch(error) {
  const text = error instanceof Error ? `${error.code ?? ""} ${error.message}` : String(error);
  return text.includes("narrowed_recap_mismatch");
}
async function refreshPreparedKeysSession(params) {
  const { profileName, host, profile, snapshot, options, expectedOwner, expiry } = params;
  const storedOwner = snapshot.session && snapshot.key && profile.sessionDid ? verifySignedSession(snapshot.session, snapshot.key, profile.sessionDid).ownerDid : void 0;
  const owner = options.expectedOwner ? canonicalOwnerDid(options.expectedOwner) : storedOwner ?? (profile.ownerDid ? canonicalOwnerDid(profile.ownerDid) : void 0);
  if (!owner) {
    throw new CLIError(
      "OWNER_REQUIRED",
      "The first OpenKey sign-in with `--keys` needs your account: add `--owner did:pkh:eip155:<chain>:<address>`. Nothing was started.",
      ExitCode.AUTH_REQUIRED
    );
  }
  if (expectedOwner && normalizePkhIdentifier(owner) !== normalizePkhIdentifier(expectedOwner)) {
    const names = ownerMismatchNames(expectedOwner, owner);
    throw new CLIError("OPENKEY_OWNER_MISMATCH", `Profile "${profileName}" belongs to ${names.expected}, and this sign-in is for ${names.actual}. No approval was started. ${anotherAccountSteps()}`, ExitCode.PERMISSION_DENIED);
  }
  const namedKeys = parseKeysPrefix(options.keys, canonicalOwnerDid(owner));
  await assertNodeSupportsNamedKeys(host);
  if (options.force !== true) await assertShareHistoryAllowsKeyDrop(profileName, "login");
  const node = new TinyCloudNode({
    registryCacheStore: createProfileRegistryCacheStore2(profileName),
    registrySequenceStore: createProfileRegistrySequenceStore2(profileName),
    registryVerdictCache: cliRegistryVerdictCache,
    onRegistryFallback: recordRegistryFallbackWarning,
    tinycloudRegistryUrl: process.env.TC_REGISTRY_URL || profile.tinycloudRegistryUrl,
    host,
    signer: ownerIdentitySigner(owner),
    // The owner login asks OpenKey for every action on the default space, plus the named-key row.
    ...ownerFullAccess2(),
    additionalRawAbilities: keyAbilitiesFor(namedKeys),
    includeAccountRegistryPermissions: false,
    autoBootstrapAccount: false,
    sessionExpirationMs: expiry?.durationMs ?? CLI_DEFAULT_SESSION_EXPIRY_MS
  });
  let handoff;
  let preparedDid;
  let handedBackSiwe;
  try {
    process.stderr.write(KEYS_APPROVAL_NOTE(namedKeys.prefix));
    await node.signInWithOpenKey(async (prepared) => {
      preparedDid = prepared.verificationMethod;
      handoff = await startPreparedOpenKeyHandoff({
        prepared,
        openKeyHost: resolveOpenKeyHost(profile),
        noPopup: options.noPopup,
        paste: options.paste,
        ownerNotice: ownerLinkNotice(profileName, owner)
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
    const updatedProfile = {
      ...profile,
      host: options.persistHost === true || !profile.host ? host : profile.host,
      did: preparedDid,
      sessionDid: preparedDid,
      posture: profile.posture ?? "owner-openkey",
      operatorType: profile.operatorType ?? "human",
      authMethod: "openkey",
      ownerDid: signed.ownerDid,
      spaceId: active.spaceId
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
    throw sdkMaxExpiryRefusal(error, expiry === void 0) ?? (isNarrowedRecapMismatch(error) && namedKeysGrantIn(handedBackSiwe, namedKeys) === "partial" ? partialKeysGrantError() : error);
  }
}
async function undoPreparedAttempt(profileName, node, owner, gateWasActive) {
  if (!gateWasActive) {
    const undone = await ProfileManager.withLock(profileName, async () => {
      const gate = await readGateSnapshot(profilePath2(profileName));
      if (gate === void 0 || gate.principalHash !== await principalHashOf(gate.salt, owner)) return false;
      if (await ProfileManager.getSession(profileName) !== null) return false;
      await node.signOut();
      return true;
    }, { requireProfile: true });
    if (undone) return;
  }
  await node.replication?.close();
}
function rotatedProfile(current, host, did) {
  const { namedKeys: _rotated, ...currentFields } = current;
  return {
    ...currentFields,
    host,
    did,
    sessionDid: did,
    posture: current.posture ?? "owner-openkey",
    operatorType: current.operatorType ?? "human",
    authMethod: "openkey"
  };
}
async function refreshOpenKeySession(profileName, host, options = {}) {
  await recoverPendingLogout(profileName);
  const snapshot = await readProfileSnapshot(profileName);
  const storedProfile = snapshot.profile ?? await ProfileManager.getProfile(profileName);
  const profile = options.rotation === void 0 ? storedProfile : rotatedProfile(storedProfile, host, options.rotation.did);
  const expiry = options.expiry === void 0 ? void 0 : parseRequestedExpiry(options.expiry);
  const openKeyExpiry = expiry === void 0 ? void 0 : openKeyExpiryParam(expiry);
  const expectedOwner = expectedOwnerFor(profileName, profile, options.expectedOwner);
  const replication = options.replication ?? profile.replication ?? { prefixes: [] };
  const previousSession = options.replication === void 0 && profile.replication?.prefixes.length ? await ProfileManager.getSession(profileName) : null;
  const rememberedPermissions = Array.isArray(previousSession?.permissions) ? previousSession.permissions : void 0;
  const baseRequest = options.permissions ?? rememberedPermissions;
  const requested = buildReplicationLoginRequest(baseRequest, {
    ...replication,
    ownerOpenKey: resolveProfilePosture(profile) === "owner-openkey",
    ...expectedOwner === void 0 ? {} : { ownerDid: expectedOwner }
  });
  if (requested !== void 0) validateLoginPermissions(requested);
  const permissions = requested === void 0 ? void 0 : scopedLoginPermissions(requested);
  if (permissions !== void 0) {
    assertNotLocalOwner(profileName, profile, "Scoped browser login");
  }
  const approvalRequestPath = replication.prefixes.length === 0 && options.keys === void 0;
  const explicitRenew = options.renew === true || typeof options.renew === "number";
  if (!approvalRequestPath && explicitRenew) {
    throw new CLIError("INVALID_ARGUMENT", "--renew needs OpenKey sign-in through an approval link: it can't be used with --keys or --replication-prefix.", ExitCode.USAGE_ERROR);
  }
  const effectiveRenew = options.paste === true && !explicitRenew ? false : options.renew;
  const renewalLeaseSeconds = approvalRequestPath ? renewalLeaseFor(renewalChoiceFor(effectiveRenew, permissions ?? ownerLoginPermissions(expectedOwner), expectedOwner), grantLifetimeSeconds(openKeyExpiry)) : void 0;
  const renewalPurpose = renewalLeaseSeconds !== void 0 && !renewalIsSensitive(permissions ?? ownerLoginPermissions(expectedOwner), expectedOwner) ? "standing" : void 0;
  const plainPasteLink = options.paste === true && approvalRequestPath && renewalLeaseSeconds === void 0;
  if (permissions !== void 0 && options.replaceSession !== true) {
    const estimatedExpiry = expiry === void 0 || plainPasteLink ? void 0 : new Date(Date.now() + expiry.durationMs).toISOString();
    assertSessionReplaceable(profileName, snapshot, expectedOwner, permissions, estimatedExpiry);
  }
  if (options.keys !== void 0 && replication.prefixes.length === 0) {
    return refreshPreparedKeysSession({ profileName, host, profile, snapshot, options, expectedOwner, expiry });
  }
  if (replication.prefixes.length > 0) {
    return refreshPreparedOpenKeySession({
      profileName,
      host,
      profile,
      snapshot,
      options,
      replication,
      permissions,
      expectedOwner,
      expiry
    });
  }
  const pendingKey = snapshot.key === null ? await pendingApprovalKey(profileName) : void 0;
  const fresh = snapshot.key === null && pendingKey === void 0 && options.rotation === void 0 ? generateKey() : null;
  const key = options.rotation?.jwk ?? snapshot.key ?? pendingKey ?? fresh.jwk;
  const sessionDid = options.rotation?.did ?? fresh?.did ?? (pendingKey ? keyToDID(pendingKey) : profile.sessionDid ?? profile.did);
  const requestDid = (fresh || pendingKey) && profile.did.startsWith("did:key:") ? sessionDid : profile.did;
  const site = {
    profileName,
    key,
    storedKey: snapshot.key,
    ...options.createdProfile === void 0 ? {} : { createdProfile: options.createdProfile },
    ...options.rotation === void 0 ? {} : { rotation: true, resumable: options.paste === true && renewalLeaseSeconds !== void 0 }
  };
  const committed = await refusing(site, async (seen) => {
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
      ...plainPasteLink ? { expiryChangeable: true } : {},
      ...options.reason ? { reason: options.reason } : {},
      ...renewalLeaseSeconds === void 0 ? {} : { renewalLeaseSeconds },
      ...renewalPurpose === void 0 ? {} : { renewalPurpose }
    });
    seen.result = delegationData;
    let sanitizedSession;
    let verifiedOwner;
    let declined = [];
    let legacyNested = [];
    if (permissions) {
      const verified = verifyScopedLogin(delegationData, key, sessionDid, permissions, { expectedOwner, ownerProfile: ownerProfileFor(profileName, profile), expiry, ...plainPasteLink ? { expiryChangeable: true } : {} });
      sanitizedSession = verified.session;
      legacyNested = verified.legacyNested;
      verifiedOwner = sanitizedSession.ownerDid;
      declined = declinedPermissions(permissions, sanitizedSession.permissions, verifiedOwner);
    } else {
      const signed = verifySignedSession(delegationData, key, sessionDid, { expectedOwner, ownerProfile: ownerProfileFor(profileName, profile), expiry, ...plainPasteLink ? { expiryChangeable: true } : {} });
      const spaceId = String(delegationData.spaceId);
      if (normalizePkhIdentifier(ownerSpaceId(spaceId.split(":").at(-1) ?? "", signed.ownerDid)) !== normalizePkhIdentifier(spaceId)) {
        throw new CLIError("OPENKEY_SCOPE_MISMATCH", "The approved session is for a space the signing account doesn't own. No session was saved.", ExitCode.PERMISSION_DENIED);
      }
      verifiedOwner = signed.ownerDid;
      sanitizedSession = withVerifiedAuthority({ ...delegationData, jwk: key }, signed);
    }
    const renewal = approvalRenewalOf(delegationData);
    if (renewal) sanitizedSession = { ...sanitizedSession, renewal };
    const ownerKeyPrimary = verifiedOwner === void 0 ? void 0 : openKeyPrimaryFlag(delegationData);
    const updatedProfile = withOwnerKeyPrimary({
      ...profile,
      host: options.persistHost === true || !profile.host ? host : profile.host,
      did: requestDid,
      sessionDid,
      posture: profile.posture ?? "owner-openkey",
      operatorType: profile.operatorType ?? "human",
      authMethod: "openkey",
      ...typeof sanitizedSession.spaceId === "string" ? { spaceId: sanitizedSession.spaceId } : {},
      ...verifiedOwner === void 0 ? {} : { ownerDid: verifiedOwner }
    }, ownerKeyPrimary);
    delete updatedProfile.namedKeys;
    await commitLogin(profileName, snapshot, {
      key,
      session: sanitizedSession,
      profile: updatedProfile,
      durable: approvalResultNeedsAck(delegationData),
      ...permissions && verifiedOwner ? { approved: { scope: sanitizedSession.permissions, ownerDid: verifiedOwner, replaceSession: options.replaceSession === true } } : {}
    });
    return { delegationData, sanitizedSession, verifiedOwner, ownerKeyPrimary, updatedProfile, declined, legacyNested };
  });
  const renewalChoice = approvalRenewalChoiceOf(committed.delegationData);
  await completeApprovalResult(profileName, committed.delegationData);
  if (options.rotation !== void 0) await dropStaleCodeRequestKeys(profileName).catch(() => void 0);
  if (renewalChoice === "finite") {
    process.stderr.write(`The owner approved this sign-in without renewal, so it ends at ${String(committed.sanitizedSession.expiresAt)}. Sign in again after that.
`);
  }
  warnIfNotPrimaryKey(committed.verifiedOwner, committed.ownerKeyPrimary);
  announceFirstOwner(profileName, expectedOwner, committed.verifiedOwner);
  return { profile: committed.updatedProfile, delegationData: committed.sanitizedSession, declined: committed.declined, legacyNested: committed.legacyNested };
}

export {
  currentCommandEntryMs,
  prepareProfileRemoteLogout,
  finishProfileLogout,
  runAuthLogin,
  runAuthLogout,
  runAuthRotate,
  runAuthStatus,
  runAuthRequest,
  runAuthImport,
  runAuthGrant,
  runAuthRetry,
  runAuthCaps,
  runAuthWhoami,
  readAuthArtifactSource,
  acquireOpenKeyApproval,
  ensureDelegationAuthority,
  assertOpenKeyAgentRequest,
  groupPermissionsBySpace,
  portableFromOpenKeyDelegation,
  verifyOpenKeyApproval,
  refreshOpenKeySession
};
//# sourceMappingURL=chunk-63TWM7J2.js.map