import {
  entriesForSigning,
  finalizeSigningEntries
} from "./chunk-X3G54YAW.js";
import {
  tryOpenBrowser
} from "./chunk-N5HHSLV2.js";
import {
  CLOCK_SKEW_MS,
  SIGNED_RECAP,
  canonicalJson,
  carriedDelegation,
  carryRefusedDelegation,
  declinedPermissions,
  expectedOwnerFor,
  expiryLimit,
  isCid,
  isLegacyNestedDecrypt,
  isMaybeGranted,
  isPermanentRefusal,
  markMaybeGranted,
  maybeGrantedNotice,
  ownerLinkNotice,
  ownerProfileFor,
  ownerSpaceId,
  parseRequestedExpiry,
  permissionTuples,
  permissionsFromTuples,
  refusalNotice,
  sameLoginSpace,
  scopeCovers,
  scopedLoginPermissions,
  validateLoginPermissions,
  verifyScopedLogin,
  wasRefusedAfterApproval
} from "./chunk-XKBMYZSG.js";
import {
  sessionExpiresAt,
  sessionStateIsUsable,
  storedSessionState
} from "./chunk-RJR6ABIO.js";
import {
  withVerifiedNamedKeys
} from "./chunk-ZJDRWS2J.js";
import {
  generateKey,
  keyToDID
} from "./chunk-4FDUCAHC.js";
import {
  DEFAULT_LINKS_API_ORIGIN,
  LINK_TYPE_SPECS,
  checkApprovalResultBinding,
  createApprovalRequest,
  signerFromJwk
} from "./chunk-OCVETHDD.js";
import {
  APPROVAL_POLL_INTERVAL_MS,
  approvalLimitMs,
  approvalPendingError,
  approvalRequestTimeoutMs,
  firstCheckTimeoutMs,
  safeRerunPhrase
} from "./chunk-OHV365Q7.js";
import {
  APPROVAL_COORD_DIR,
  APPROVAL_RETIRED_FILE,
  inProcessRetirements
} from "./chunk-P2B7L2VY.js";
import {
  appendGrantHistory,
  appendLocalGrantArtifact,
  grantHistoryPath,
  loadLocalGrantArtifacts,
  localGrantArtifactsPath,
  readGrantHistory,
  resolvePermissionSpaces
} from "./chunk-NB5I537V.js";
import {
  loadAdditionalDelegations
} from "./chunk-56OH6RE7.js";
import {
  assertNoCaveatLimits
} from "./chunk-UEBFBKBZ.js";
import {
  deviceRefusal,
  deviceRefusalMessage,
  isRawEncryptionPermission
} from "./chunk-AQZ2QISU.js";
import {
  normalizePkhIdentifier
} from "./chunk-L2LE6OFG.js";
import {
  ProfileManager
} from "./chunk-XJDDKQ6V.js";
import {
  PRIVATE_DIR_MODE,
  PRIVATE_FILE_MODE,
  readJson,
  syncAuthCredentialFiles,
  writeJsonDurable
} from "./chunk-RV3VTREU.js";
import {
  CLIError
} from "./chunk-XTT4UTGB.js";
import {
  DEFAULT_CHAIN_ID,
  DEFAULT_OPENKEY_DEVICE_API_HOST,
  DEFAULT_OPENKEY_HOST,
  ExitCode,
  PROFILE_COMMIT_LOCK_TIMEOUT_MS,
  theme
} from "./chunk-3RSXBCGK.js";

// src/auth/browser-auth.ts
import { publicJwk as publicJwk2 } from "@tinycloud/sdk-core";
import { createInterface as createInterface2 } from "readline";

// src/auth/approval-request.ts
import { createECDH as createECDH2, createHash as createHash4, createPrivateKey, randomBytes as randomBytes2, randomUUID as randomUUID2, sign } from "crypto";
import { lstat as lstat3, open as open3, rm as rm4 } from "fs/promises";
import { createInterface } from "readline";
import { dirname as dirname2, join as join5 } from "path";
import { setTimeout as wait2 } from "timers/promises";
import { additionalDelegationsPath, profilePath as profilePath5 } from "@tinycloud/operations/state";
import { principalDidEquals, REPLICA_LOGOUT_PENDING_FILE as REPLICA_LOGOUT_PENDING_FILE2 } from "@tinycloud/node-sdk";
import { canonicalizeRecapCaveats, parseSignedCompactUcanAttenuation } from "@tinycloud/sdk-core";
import { admitOwnerRenewalLease, RENEWAL_LEASE_ORIGINAL_EXPIRED, RENEWAL_RENEWER_CHANGED } from "@tinycloud/sdk-core/delegations/renewal";
import { RENEWAL_ADMISSION_LEAD_MS, verifyOwnerRenewalLease } from "@tinycloud/sdk-core/delegations/renewal-receipt";

// src/auth/pending-code.ts
import { createHash } from "crypto";
import { constants as fsConstants } from "fs";
import { open, rm } from "fs/promises";
import { join } from "path";
import { profilePath } from "@tinycloud/operations/state";
var FILE = "pending-delegation-code.json";
function hashOf(code) {
  return createHash("sha256").update(code.trim().toLowerCase()).digest("hex");
}
function fileOf(profile) {
  return join(profilePath(profile), FILE);
}
async function write(profile, records) {
  if (records.length === 0) await rm(fileOf(profile), { force: true });
  else await writeJsonDurable(fileOf(profile), { version: 1, records });
}
async function live(profile) {
  const file = fileOf(profile);
  let records;
  let handle;
  try {
    handle = await open(file, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
    const info = await handle.stat();
    if (!info.isFile() || info.uid !== process.getuid?.()) return [];
    if ((info.mode & 63) !== 0) await handle.chmod(384).catch(() => void 0);
    const stored = JSON.parse(await handle.readFile("utf8"));
    if (stored?.version !== 1 || !Array.isArray(stored.records)) throw new Error("unknown format");
    records = stored.records.filter((record) => typeof record?.codeHash === "string" && Number.isFinite(Date.parse(record.expiresAt)) && typeof record.delegation === "object" && record.delegation !== null);
  } catch (error) {
    const code = error.code;
    if (code !== "ENOENT" && code !== "ELOOP") await rm(file, { force: true });
    return [];
  } finally {
    await handle?.close();
  }
  const unexpired = records.filter((record) => Date.parse(record.expiresAt) > Date.now());
  if (unexpired.length !== records.length) await write(profile, unexpired);
  return unexpired;
}
async function pendingDelegationFor(profile, code) {
  const hash = hashOf(code);
  return (await live(profile)).find((record) => record.codeHash === hash)?.delegation;
}
async function savePendingDelegation(profile, code, delegation) {
  const expiresAt = sessionExpiresAt(delegation);
  if (expiresAt === null || Date.parse(expiresAt) <= Date.now()) return;
  const hash = hashOf(code);
  const records = (await live(profile)).filter((record) => record.codeHash !== hash);
  records.push({ codeHash: hash, expiresAt, savedAt: (/* @__PURE__ */ new Date()).toISOString(), delegation });
  await write(profile, records);
}
async function dropPendingDelegationFor(profile, code) {
  const hash = hashOf(code);
  const records = await live(profile);
  const kept = records.filter((record) => record.codeHash !== hash);
  if (kept.length !== records.length) await write(profile, kept);
}
async function dropCommittedDelegation(profile, delegation) {
  const committed = "delegationCid" in delegation ? delegation.delegationCid : "cid" in delegation ? delegation.cid : void 0;
  if (!isCid(committed)) return;
  try {
    const records = await live(profile);
    const kept = records.filter((record) => record.delegation.delegationCid !== committed);
    if (kept.length !== records.length) await write(profile, kept);
  } catch (error) {
    console.error(`warning: could not remove the saved delegation code record (${error.message}); it expires on its own.`);
  }
}

// src/auth/device-auth.ts
import {
  createDecipheriv,
  createECDH,
  createHash as createHash2,
  createHmac,
  randomBytes
} from "crypto";
import { publicJwk } from "@tinycloud/sdk-core";

// src/auth/login-commit.ts
import { lstat } from "fs/promises";
import { join as join2 } from "path";
import { REPLICA_LOGOUT_PENDING_FILE } from "@tinycloud/node-sdk";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { isLocalOwnerProfile, ownerSessionLacksProof } from "@tinycloud/operations/profile";
import { ProfileLockTimeoutError, profilePath as profilePath2 } from "@tinycloud/operations/state";
function assertNotLocalOwner(profileName, profile, flow) {
  if (profile === null || !isLocalOwnerProfile(profile)) return;
  throw new CLIError(
    "LOCAL_OWNER_PROFILE",
    `Profile "${profileName}" holds a local owner key. ${flow} would turn it into an OpenKey profile while keeping that key. Use a separate profile: \`${CLI_NAME} init --name publisher --key-only\`, then \`${CLI_NAME} --profile publisher auth login --device --manifest ...\`.`,
    ExitCode.USAGE_ERROR
  );
}
async function readProfileSnapshot(profileName) {
  const profile = await ProfileManager.getProfile(profileName).catch((error) => {
    if (error instanceof CLIError && error.code === "PROFILE_NOT_FOUND") return null;
    throw error;
  });
  return {
    profile,
    key: await ProfileManager.getStoredKey(profileName),
    session: await ProfileManager.getSession(profileName)
  };
}
function inconsistency(snapshot) {
  const { profile, key, session } = snapshot;
  if (session === null) return void 0;
  const sessionKeyDid = typeof session.verificationMethod === "string" ? session.verificationMethod.split("#")[0] : void 0;
  if (sessionKeyDid !== void 0 && key !== null && keyToDID(key).split("#")[0] !== sessionKeyDid) return "the session belongs to another key";
  if (sessionKeyDid !== void 0 && typeof profile?.sessionDid === "string" && profile.sessionDid.split("#")[0] !== sessionKeyDid) {
    return "the session belongs to another session DID than the profile records";
  }
  if (typeof session.spaceId === "string" && typeof profile?.spaceId === "string" && normalizePkhIdentifier(session.spaceId) !== normalizePkhIdentifier(profile.spaceId)) return "the session's space differs from the profile's";
  if (typeof session.ownerDid === "string") {
    if (typeof profile?.ownerDid !== "string") return "the session names an owner the profile does not record";
    if (normalizePkhIdentifier(session.ownerDid) !== normalizePkhIdentifier(profile.ownerDid)) return "the session's owner differs from the profile's";
  }
  return void 0;
}
function assertSessionReplaceable(profileName, snapshot, ownerDid, scope, newExpiresAt) {
  const problem = inconsistency(snapshot);
  if (problem !== void 0) {
    throw new CLIError(
      "PROFILE_STATE_INCONSISTENT",
      `Profile "${profileName}" is inconsistent (${problem}), possibly from an interrupted write. Nothing was saved. Check \`${CLI_NAME} --profile ${profileName} context\`, then pass --replace-session to replace this state, or use a new profile.`,
      ExitCode.ERROR
    );
  }
  const { session } = snapshot;
  if (session === null) return;
  if (ownerSessionLacksProof(session, snapshot.profile)) return;
  const jwk = session.jwk;
  if (snapshot.key === null && !(typeof jwk?.d === "string" && jwk.d.length > 0)) return;
  const expiresAt = sessionExpiresAt(session);
  if (expiresAt !== null && Date.parse(expiresAt) <= Date.now()) return;
  const held = Array.isArray(session.permissions) ? session.permissions.filter((permission) => ownerDid === void 0 || typeof session.spaceId !== "string" || !isLegacyNestedDecrypt(permission, scope, ownerDid, session.spaceId)) : void 0;
  const keepsScope = ownerDid !== void 0 && session.permissionsSource === SIGNED_RECAP && held !== void 0 && scopeCovers(scope, held, ownerDid);
  const shortens = newExpiresAt !== void 0 && expiresAt !== null && Date.parse(newExpiresAt) < Date.parse(expiresAt) - CLOCK_SKEW_MS;
  if (keepsScope && !shortens) return;
  const space = typeof session.spaceId === "string" ? session.spaceId : "an unknown space";
  throw new CLIError(
    "SESSION_IN_USE",
    `Profile "${profileName}" has a live session for ${space}${expiresAt ? ` until ${expiresAt}` : ""} that this login would ${keepsScope ? "shorten" : "narrow or replace"}, dropping that authority. Nothing was saved. Keep the user's existing profiles: use a new profile name (\`${CLI_NAME} init --name publisher --key-only\`, then \`${CLI_NAME} --profile publisher auth login --manifest ...\`), or pass --replace-session to replace this session.`,
    ExitCode.USAGE_ERROR
  );
}
async function restore(profileName, state) {
  const restoreProfile = () => state.profile === null ? ProfileManager.removeProfileConfig(profileName) : state.profile.authSignedOut === true ? ProfileManager.setProfileDurable(profileName, state.profile) : ProfileManager.setProfile(profileName, state.profile);
  const writes = state.profile?.authSignedOut === true ? [
    restoreProfile,
    () => state.key === null ? ProfileManager.removeKey(profileName) : ProfileManager.setKey(profileName, state.key),
    () => state.session === null ? ProfileManager.clearSession(profileName) : ProfileManager.setSession(profileName, state.session)
  ] : [
    () => state.key === null ? ProfileManager.removeKey(profileName) : ProfileManager.setKey(profileName, state.key),
    () => state.session === null ? ProfileManager.clearSession(profileName) : ProfileManager.setSession(profileName, state.session),
    restoreProfile
  ];
  const failures = [];
  for (const write2 of writes) {
    try {
      await write2();
    } catch (error) {
      failures.push(error);
    }
  }
  return failures;
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
async function commitLogin(profileName, snapshot, commit) {
  await ProfileManager.withLock(profileName, async () => {
    const current = await readProfileSnapshot(profileName);
    if (canonicalJson(current.profile) !== canonicalJson(snapshot.profile) || canonicalJson(current.key) !== canonicalJson(snapshot.key) || canonicalJson(current.session) !== canonicalJson(snapshot.session)) {
      throw new CLIError(
        "PROFILE_CHANGED_DURING_LOGIN",
        `Profile "${profileName}" changed while this login was in progress (another login, key rotation or logout). Nothing was saved; check \`${CLI_NAME} --profile ${profileName} context\` and run the login again if it is still needed.`,
        ExitCode.ERROR
      );
    }
    try {
      await lstat(join2(profilePath2(profileName), REPLICA_LOGOUT_PENDING_FILE));
      throw new CLIError(
        "REPLICA_GATED",
        "A durable logout started while sign-in was awaiting approval; no session or key was saved. Finish logout and start a fresh sign-in.",
        ExitCode.AUTH_REQUIRED
      );
    } catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")) throw error;
    }
    if (commit.approved && !commit.approved.replaceSession) {
      const newExpiresAt = sessionExpiresAt(commit.session) ?? void 0;
      assertSessionReplaceable(profileName, current, commit.approved.ownerDid, commit.approved.scope, newExpiresAt);
    }
    try {
      const profile = withVerifiedNamedKeys(commit.profile, commit.session);
      await ProfileManager.setKey(profileName, commit.key);
      await ProfileManager.setSession(profileName, commit.session);
      if (current.profile?.authSignedOut === true || commit.durable === true) {
        await syncAuthCredentialFiles(profilePath2(profileName));
        const { authKeyRetained: _authKeyRetained, ...signedIn } = profile;
        await ProfileManager.setProfileDurable(profileName, { ...signedIn, authSignedOut: false });
      } else {
        await ProfileManager.setProfile(profileName, profile);
      }
    } catch (error) {
      const failures = await restore(profileName, current);
      if (failures.length === 0) throw error;
      throw new CLIError(
        "PROFILE_STATE_INCONSISTENT",
        `Saving the login for profile "${profileName}" failed (${errorMessage(error)}), and restoring its previous state failed too (${failures.map(errorMessage).join("; ")}). The profile's key, session and settings may not match. Check \`${CLI_NAME} --profile ${profileName} context\`, then run the login again with --replace-session, or use a new profile.`,
        ExitCode.ERROR
      );
    }
  }, { timeoutMs: PROFILE_COMMIT_LOCK_TIMEOUT_MS }).catch((error) => {
    if (!(error instanceof ProfileLockTimeoutError)) throw error;
    throw new CLIError(
      "PROFILE_LOCK_TIMEOUT",
      `Another tc process kept profile "${profileName}" locked for ${PROFILE_COMMIT_LOCK_TIMEOUT_MS / 1e3} s, so the approved login was not saved. Wait for it to finish (a crashed process's lock is reclaimed after 30 s) and run the login again.`,
      ExitCode.ERROR
    );
  });
}

// src/auth/owner-key.ts
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";
function openKeyPrimaryFlag(delegation) {
  return typeof delegation.primary === "boolean" ? delegation.primary : void 0;
}
function withOwnerKeyPrimary(profile, primary) {
  const { ownerKeyPrimary: _previous, ...rest } = profile;
  return primary === void 0 ? rest : { ...rest, ownerKeyPrimary: primary };
}
function nonPrimaryKeyWarning(ownerDid) {
  const address = ownerDid.split(":")[4] ?? ownerDid;
  return `${theme.warn("Warning:")} you signed in with OpenKey key ${address} (${ownerDid}), which is not your account's primary OpenKey key. This key is a separate owner with its own spaces and data, so this profile does not see the data stored under your primary key.
To use your primary key, log in again and choose the primary key in OpenKey, for example into a new profile: ${CLI_NAME2} init --name <profile>
`;
}
function warnIfNotPrimaryKey(ownerDid, primary) {
  if (primary !== false || ownerDid === void 0) return;
  process.stderr.write(nonPrimaryKeyWarning(ownerDid));
}
function announceFirstOwner(profileName, expectedOwner, ownerDid) {
  if (expectedOwner !== void 0 || ownerDid === void 0) return;
  process.stderr.write(`Profile "${profileName}" now belongs to ${ownerDid}. If that isn't your OpenKey account, stop using this profile and create a new one with ${CLI_NAME2} init.
`);
}
function ownerLoginPermissions(owner) {
  const space = owner === void 0 ? "default" : ownerSpaceId("default", owner);
  return [
    { service: "tinycloud.kv", space, path: "", actions: ["tinycloud.kv/put", "tinycloud.kv/get", "tinycloud.kv/del", "tinycloud.kv/list", "tinycloud.kv/metadata"] },
    { service: "tinycloud.sql", space, path: "", actions: ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/admin"] },
    { service: "tinycloud.capabilities", space, path: "", actions: ["tinycloud.capabilities/read"] },
    { service: "tinycloud.delegation", space, path: "", actions: ["tinycloud.delegation/list"] }
  ];
}

// src/auth/refused-approval.ts
import { rm as rm2, rmdir } from "fs/promises";
import { join as join3 } from "path";
import { profilePath as profilePath3 } from "@tinycloud/operations/state";
var heldOnlyInMemory = (site) => site.storedKey === null || canonicalJson(site.storedKey) !== canonicalJson(site.key);
async function discardRefusedApproval(site, error, result) {
  if (!isPermanentRefusal(error)) return false;
  if (result === void 0 && !wasRefusedAfterApproval(error)) return false;
  const delegation = result ?? carriedDelegation(error);
  let outcome = { kind: "kept" };
  try {
    if (delegation !== void 0) {
      await dropCommittedDelegation(site.profileName, delegation);
      const { dropRefusedApproval: dropRefusedApproval2 } = await import("./approval-request-YGDRKKTZ.js");
      await dropRefusedApproval2(site.profileName, delegation);
    }
    if (heldOnlyInMemory(site)) {
      const { approvalHoldsKey: approvalHoldsKey2 } = await import("./approval-request-YGDRKKTZ.js");
      if (!await approvalHoldsKey2(site.profileName, site.key.x)) outcome = { kind: "deleted" };
    } else if (site.createdProfile !== void 0) {
      outcome = await deleteCreatedProfileKey(site);
    }
  } catch (cleanupError) {
    outcome = { kind: "failed", reason: cleanupError instanceof Error ? cleanupError.message : String(cleanupError) };
  }
  process.stderr.write(`${refusalNotice(delegation, outcome, site.rotation === true)}
`);
  return true;
}
async function deleteCreatedProfileKey(site) {
  const created = site.createdProfile;
  let removedProfile = false;
  const outcome = await ProfileManager.withLock(site.profileName, async () => {
    const profile = await ProfileManager.getProfile(site.profileName).catch(() => null);
    const session = await ProfileManager.getSession(site.profileName);
    if (session !== null && sessionStateIsUsable(storedSessionState(session, profile).state)) return { kind: "kept" };
    if (canonicalJson(await ProfileManager.getKey(site.profileName)) !== canonicalJson(site.key)) return { kind: "kept" };
    await ProfileManager.removeKey(site.profileName);
    const onlyThisLogin = session === null && profile !== null && profile.ownerDid === void 0 && profile.authMethod === void 0 && profile.spaceId === void 0;
    if (onlyThisLogin) {
      const pendingPath = join3(profilePath3(site.profileName), "approval-pending.json");
      const pending = await readJson(pendingPath).catch(() => null);
      if (Array.isArray(pending) && pending.length === 0) {
        await rm2(pendingPath, { force: true }).catch(() => void 0);
      }
      await ProfileManager.removeProfileConfig(site.profileName);
      removedProfile = true;
      const config = await ProfileManager.getConfig();
      if (config.defaultProfile === site.profileName) await ProfileManager.setConfig({ ...config, defaultProfile: created.previousDefaultProfile });
    }
    return { kind: "deleted" };
  });
  if (removedProfile) await rmdir(profilePath3(site.profileName)).catch(() => void 0);
  return outcome;
}
var ENDED_UNSIGNED = /* @__PURE__ */ new Set(["APPROVAL_CODE_NO_REQUEST", "APPROVAL_REQUEST_EXPIRED"]);
async function refusing(site, step) {
  const seen = {};
  try {
    return await step(seen);
  } catch (error) {
    let swept = { dropped: false, approved: false };
    if (site.rotation === true && !(site.resumable === true && !isPermanentRefusal(error))) {
      try {
        const { dropApprovalsHoldingKey: dropApprovalsHoldingKey2 } = await import("./approval-request-YGDRKKTZ.js");
        swept = await dropApprovalsHoldingKey2(site.profileName, site.key.x);
      } catch {
      }
    }
    if (site.createdProfile !== void 0 && ENDED_UNSIGNED.has(String(error?.code))) {
      try {
        const { approvalPendingFor: approvalPendingFor2 } = await import("./approval-request-YGDRKKTZ.js");
        if (!await approvalPendingFor2(site.profileName, site.key)) await deleteCreatedProfileKey(site);
      } catch {
      }
    }
    const announced = await discardRefusedApproval(site, error, seen.result);
    if (!announced && swept.dropped) {
      if (swept.approved) process.stderr.write(`${refusalNotice(seen.result, { kind: "deleted" }, true, swept.latestEnd)}
`);
      else if (isMaybeGranted(error)) process.stderr.write(`${maybeGrantedNotice(true)}
`);
    }
    throw error;
  }
}

// src/auth/device-auth.ts
var DEVICE_DELEGATION_MAX_SECONDS = 30 * 24 * 60 * 60;
var DEVICE_APPROVAL_WINDOW_MAX_SECONDS = 60 * 60;
var DEVICE_REASON_MAX_LENGTH = 200;
function resolveDeviceApiHost(profile) {
  return process.env.TC_OPENKEY_HOST ?? profile?.openkeyHost;
}
function digest(value) {
  return createHash2("sha256").update(value).digest("base64url");
}
function canonicalOrigin(value, label) {
  const url = new URL(value);
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.origin !== value || url.protocol !== "https:" && !(loopback && url.protocol === "http:")) {
    throw new Error(`${label} must be a canonical HTTPS origin`);
  }
  return value;
}
function jsonEqual(left, right) {
  const canonical = (value) => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])) : value;
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}
function invalidResponse(message) {
  return new CLIError("DEVICE_AUTH_INVALID_RESPONSE", message, ExitCode.ERROR);
}
function verificationOrigins(openkeyHost) {
  const api = new URL(openkeyHost);
  const site = new URL(openkeyHost);
  if (site.hostname.startsWith("api.")) site.hostname = site.hostname.slice("api.".length);
  return /* @__PURE__ */ new Set([api.origin, site.origin]);
}
function validateStart(value, openkeyHost) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalidResponse("OpenKey returned an invalid device authorization response");
  const result = value;
  if (typeof result.transactionId !== "string" || !/^[A-Za-z0-9_-]{20,}$/.test(result.transactionId) || typeof result.userCode !== "string" || !/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(result.userCode) || typeof result.verificationUri !== "string" || result.verificationUriComplete !== void 0 && typeof result.verificationUriComplete !== "string" || !Number.isSafeInteger(result.expiresIn) || Number(result.expiresIn) < 60 || Number(result.expiresIn) > DEVICE_APPROVAL_WINDOW_MAX_SECONDS || !Number.isSafeInteger(result.interval) || Number(result.interval) < 1) throw invalidResponse("OpenKey returned an invalid device authorization response");
  canonicalOrigin(new URL(result.verificationUri).origin, "verification URI");
  if (!verificationOrigins(openkeyHost).has(new URL(result.verificationUri).origin)) {
    throw invalidResponse("OpenKey returned a verification URI outside its own site");
  }
  if (typeof result.verificationUriComplete === "string" && new URL(result.verificationUriComplete).origin !== new URL(result.verificationUri).origin) {
    throw invalidResponse("OpenKey returned an invalid verification URI");
  }
  return result;
}
async function responseJson(response) {
  try {
    const value = await response.json();
    return value && typeof value === "object" && !Array.isArray(value) ? value : void 0;
  } catch {
    return void 0;
  }
}
function errorCode(value) {
  return typeof value?.error === "string" ? value.error : void 0;
}
function errorDescription(value) {
  const description = value?.errorDescription ?? value?.error_description;
  return typeof description === "string" && description.length > 0 ? description : void 0;
}
function retryAfterSeconds(response) {
  const value = response.headers.get("retry-after");
  if (!value) return void 0;
  let seconds;
  if (/^\d+$/.test(value)) {
    seconds = Number(value);
    if (!Number.isSafeInteger(seconds)) return void 0;
  } else {
    if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (?:0[1-9]|[12]\d|3[01]) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d GMT$/.test(value)) {
      return void 0;
    }
    const retryAt = Date.parse(value);
    if (!Number.isFinite(retryAt) || new Date(retryAt).toUTCString() !== value) return void 0;
    seconds = Math.ceil((retryAt - Date.now()) / 1e3);
  }
  return seconds > 0 && seconds <= 600 ? seconds : void 0;
}
function deviceAuthRateLimit(response) {
  const retrySeconds = retryAfterSeconds(response);
  return new CLIError(
    "DEVICE_AUTH_RATE_LIMITED",
    "OpenKey rate limited device sign-in requests from this network",
    ExitCode.ERROR,
    {
      hint: `OpenKey allows 5 device sign-in requests per 10 minutes from this network; wait up to 10 minutes, then retry once. The limit is shared by every agent on this network.${retrySeconds !== void 0 ? ` Retry after ${retrySeconds} seconds.` : ""}`
    }
  );
}
function publicSessionJwk(value) {
  let jwk = {};
  try {
    jwk = publicJwk(value);
  } catch {
  }
  if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519") {
    throw new Error("CLI session key is not a public Ed25519 JWK");
  }
  return jwk;
}
function publicRelayJwk(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalidResponse("OpenKey returned an invalid relay key");
  const jwk = value;
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(jwk.x) || typeof jwk.y !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(jwk.y) || "d" in jwk) throw invalidResponse("OpenKey returned an invalid relay key");
  return { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y };
}
function decodeCanonicalBase64Url(value, label) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw invalidResponse(`OpenKey returned an invalid ${label}`);
  const decoded = Buffer.from(value, "base64url");
  if (decoded.toString("base64url") !== value) throw invalidResponse(`OpenKey returned an invalid ${label}`);
  return decoded;
}
function deriveRelayKey(sharedSecret, transactionId) {
  const extracted = createHmac("sha256", Buffer.from(transactionId)).update(sharedSecret).digest();
  return createHmac("sha256", extracted).update(Buffer.from("openkey-device-relay-v1")).update(Buffer.from([1])).digest();
}
var P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
var P256_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
function onP256(x, y) {
  const px = BigInt(`0x${x.toString("hex")}`);
  const py = BigInt(`0x${y.toString("hex")}`);
  if (px >= P256_P || py >= P256_P) return false;
  const mod = (value) => (value % P256_P + P256_P) % P256_P;
  return mod(py * py) === mod(px * px * px - 3n * px + P256_B);
}
function relayPublicJwkOf(relayKey) {
  const point = relayKey.getPublicKey();
  return publicRelayJwk({ kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") });
}
function decryptRelayResult(envelope, transactionId, relayKey) {
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) throw invalidResponse("OpenKey returned an invalid encrypted relay result");
  const relay = envelope;
  if (relay.version !== 1 || relay.algorithm !== "ECDH-P256-A256GCM") throw invalidResponse("OpenKey returned an unsupported encrypted relay result");
  const peerJwk = publicRelayJwk(relay.ephemeralPublicJwk);
  const x = decodeCanonicalBase64Url(peerJwk.x, "relay key");
  const y = decodeCanonicalBase64Url(peerJwk.y, "relay key");
  if (x.length !== 32 || y.length !== 32 || !onP256(x, y)) throw invalidResponse("OpenKey returned an invalid relay key");
  const nonce = decodeCanonicalBase64Url(relay.nonce, "relay nonce");
  const ciphertext = decodeCanonicalBase64Url(relay.ciphertext, "relay ciphertext");
  if (nonce.length !== 12 || ciphertext.length <= 16) throw invalidResponse("OpenKey returned an invalid encrypted relay result");
  let sharedSecret;
  try {
    sharedSecret = relayKey.computeSecret(Buffer.concat([Buffer.from([4]), x, y]));
  } catch {
    throw invalidResponse("OpenKey returned an invalid relay key");
  }
  const key = deriveRelayKey(sharedSecret, transactionId);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAAD(Buffer.from(transactionId));
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  let value;
  try {
    value = JSON.parse(Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]).toString("utf8"));
  } catch {
    throw invalidResponse("OpenKey returned an unreadable encrypted relay result");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalidResponse("OpenKey returned an invalid encrypted relay result");
  return value;
}
function permissionList(value, label) {
  const valid = Array.isArray(value) && value.length > 0 && value.every((entry) => entry !== null && typeof entry === "object" && typeof entry.service === "string" && typeof entry.space === "string" && typeof entry.path === "string" && Array.isArray(entry.actions) && entry.actions.length > 0 && entry.actions.every((action) => typeof action === "string" && action.length > 0));
  if (!valid) {
    throw new CLIError("DEVICE_AUTH_BINDING_MISMATCH", `OpenKey returned no valid ${label} permissions. No session was saved.`, ExitCode.PERMISSION_DENIED);
  }
  return value;
}
function sameTuples(left, right) {
  return left.size === right.size && [...left].every((tuple) => right.has(tuple));
}
function delegationExpiry(delegation) {
  const value = delegation.expiresAt ?? delegation.expirationTime ?? delegation.expiry;
  return typeof value === "string" ? Date.parse(value) : Number.NaN;
}
async function verifyApproval(input) {
  const { binding, delegation } = input;
  if (binding.transactionId !== input.transactionId || binding.sessionDid !== input.sessionDid || binding.nodeOrigin !== input.nodeOrigin || binding.shareOrigin !== input.shareOrigin) throw new CLIError("DEVICE_AUTH_BINDING_MISMATCH", "OpenKey returned a delegation with the wrong device binding. No session was saved.", ExitCode.PERMISSION_DENIED);
  const expiresAt = Date.parse(binding.delegationExpiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || expiresAt > expiryLimit(input.expiry)) {
    throw new CLIError("DEVICE_AUTH_BINDING_MISMATCH", "OpenKey returned a delegation outside the requested expiry window. No session was saved.", ExitCode.PERMISSION_DENIED);
  }
  if (delegationExpiry(delegation) !== expiresAt) {
    throw new CLIError("DEVICE_AUTH_BINDING_MISMATCH", "OpenKey returned a delegation outside the approved expiry window. No session was saved.", ExitCode.PERMISSION_DENIED);
  }
  if (delegation.verificationMethod !== input.sessionDid) {
    throw new CLIError("DEVICE_AUTH_BINDING_MISMATCH", "OpenKey returned a delegation for a different CLI session DID. No session was saved.", ExitCode.PERMISSION_DENIED);
  }
  if (!delegation.jwk || typeof delegation.jwk !== "object" || !jsonEqual(publicSessionJwk(delegation.jwk), input.publicJwk)) {
    throw new CLIError("DEVICE_AUTH_BINDING_MISMATCH", "OpenKey returned a delegation for a different CLI session key. No session was saved.", ExitCode.PERMISSION_DENIED);
  }
  const invalid2 = validateDelegationCallbackPayload(delegation);
  if (invalid2) throw invalidResponse(`OpenKey returned an invalid delegation: ${invalid2}`);
  const { session } = verifyScopedLogin(delegation, input.key, input.sessionDid, input.requested, {
    expectedOwner: input.expectedOwner,
    ...input.ownerProfile === void 0 ? {} : { ownerProfile: input.ownerProfile },
    expiry: input.expiry
  });
  const { ownerDid } = session;
  if (Math.abs(Date.parse(session.expiresAt) - expiresAt) > 1e3) {
    throw new CLIError("DEVICE_AUTH_BINDING_MISMATCH", "The signed session expiry differs from the approved expiry. No session was saved.", ExitCode.PERMISSION_DENIED);
  }
  const signed = permissionTuples(session.permissions, ownerDid);
  if (!sameTuples(signed, permissionTuples(permissionList(binding.permissions, "approved"), ownerDid)) || !sameTuples(signed, permissionTuples(permissionList(delegation.permissions, "delegated"), ownerDid))) {
    throw new CLIError("DEVICE_AUTH_BINDING_MISMATCH", "OpenKey's approved permissions differ from the signed grant. No session was saved.", ExitCode.PERMISSION_DENIED);
  }
  return {
    session,
    ownerDid,
    spaceId: delegation.spaceId,
    expiresAt: session.expiresAt,
    approved: permissionsFromTuples(signed),
    declined: declinedPermissions(input.requested, session.permissions, ownerDid),
    ...openKeyPrimaryFlag(delegation) === void 0 ? {} : { primary: openKeyPrimaryFlag(delegation) }
  };
}
function writeApprovalPrompt(prompt) {
  const link2 = prompt.verificationUriComplete ?? prompt.verificationUri;
  process.stderr.write(
    `Approve on your phone: ${link2} (code ${prompt.userCode})
  Or open ${prompt.verificationUri} and enter code ${prompt.userCode}.
  Waiting for approval until ${prompt.expiresAt}. Keep this command running.
`
  );
}
function validateDevicePermissions(permissions) {
  validateLoginPermissions(permissions);
  const spaces = new Set(permissions.filter((permission) => !isRawEncryptionPermission(permission)).map((permission) => normalizePkhIdentifier(permission.space)));
  if (spaces.size !== 1) {
    throw new CLIError("INVALID_LOGIN_SCOPE", "Device sign-in needs permissions in exactly one TinyCloud space.", ExitCode.USAGE_ERROR);
  }
}
async function acquireDeviceDelegation(input) {
  assertNoCaveatLimits(input.permissions);
  validateDevicePermissions(input.permissions);
  const refused = deviceRefusal(input.permissions);
  if (refused !== void 0) {
    throw new CLIError(
      "DEVICE_AUTH_UNSUPPORTED_SCOPE",
      deviceRefusalMessage(refused, "Use another OpenKey approval method for this request."),
      ExitCode.USAGE_ERROR
    );
  }
  const expiry = input.expiry ?? { durationMs: DEVICE_DELEGATION_MAX_SECONDS * 1e3 };
  const ttlSeconds = Math.floor(expiry.durationMs / 1e3);
  if (!Number.isSafeInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > DEVICE_DELEGATION_MAX_SECONDS) {
    throw new CLIError("INVALID_EXPIRY", "Device authorization --expiry must be between 1 minute and 30 days.", ExitCode.USAGE_ERROR);
  }
  const reason = input.reason?.trim().slice(0, DEVICE_REASON_MAX_LENGTH);
  const openkeyHost = canonicalOrigin(input.openkeyHost ?? DEFAULT_OPENKEY_DEVICE_API_HOST, "OpenKey host");
  const nodeOrigin = canonicalOrigin(input.nodeOrigin, "TinyCloud node origin");
  const shareOrigin = canonicalOrigin(input.shareOrigin, "Share origin");
  const fetchFn = input.fetchFn ?? globalThis.fetch;
  const deviceSecret = randomBytes(32).toString("base64url");
  const codeVerifier = randomBytes(32).toString("base64url");
  const relayKey = createECDH("prime256v1");
  relayKey.generateKeys();
  const relayPublicJwk = relayPublicJwkOf(relayKey);
  const publicJwk3 = publicSessionJwk(input.jwk);
  let startResponse;
  try {
    startResponse = await fetchFn(`${openkeyHost}/api/device-authorizations`, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        deviceSecretHash: digest(deviceSecret),
        codeChallenge: digest(codeVerifier),
        relayPublicJwk,
        sessionDid: input.sessionDid,
        publicJwk: publicJwk3,
        permissions: input.permissions.map(({ service, space, path, actions }) => ({ service, space, path, actions })),
        nodeOrigin,
        shareOrigin,
        delegationTtlSeconds: ttlSeconds,
        ...reason ? { reason } : {}
      })
    });
  } catch (error) {
    throw new CLIError(
      "OPENKEY_UNREACHABLE",
      `Could not reach the OpenKey device API at ${openkeyHost}: ${error instanceof Error ? error.message : String(error)}. Check TC_OPENKEY_HOST or the profile's openkeyHost.`,
      ExitCode.NETWORK_ERROR
    );
  }
  const startValue = await responseJson(startResponse);
  if (!startResponse.ok) {
    const code = errorCode(startValue);
    const description = errorDescription(startValue);
    if (startResponse.status === 429 && code === "rate_limited") {
      throw deviceAuthRateLimit(startResponse);
    }
    if (code === "invalid_scope") {
      throw new CLIError(
        "SCOPE_REJECTED",
        `OpenKey rejected the requested scope${description ? `: ${description}` : "."} Remove that capability from the manifest or use another approval flow.`,
        ExitCode.PERMISSION_DENIED,
        { openkeyError: code, ...description ? { capability: description } : {} }
      );
    }
    throw new CLIError("DEVICE_AUTH_FAILED", `OpenKey device authorization failed: ${code ?? `HTTP ${startResponse.status}`}${description ? ` (${description})` : ""}`, ExitCode.ERROR);
  }
  const started = validateStart(startValue, openkeyHost);
  const deadline = Date.now() + started.expiresIn * 1e3;
  (input.emitInstructions ?? writeApprovalPrompt)({
    verificationUri: started.verificationUri,
    ...started.verificationUriComplete ? { verificationUriComplete: started.verificationUriComplete } : {},
    userCode: started.userCode,
    expiresAt: new Date(deadline).toISOString().replace(/\.\d{3}Z$/, "Z")
  });
  if (input.emitInstructions === void 0 && input.expectedOwner !== void 0) {
    process.stderr.write(`  ${ownerLinkNotice(input.profileName, input.expectedOwner).replace(/\n/g, "\n  ")}
`);
  }
  let interval = started.interval;
  const wait3 = input.wait ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  while (Date.now() < deadline) {
    await wait3(interval * 1e3);
    let response;
    try {
      response = await fetchFn(`${openkeyHost}/api/device-authorizations/token`, {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ transactionId: started.transactionId, deviceSecret, codeVerifier })
      });
    } catch {
      continue;
    }
    const value = await responseJson(response);
    const code = errorCode(value);
    if (response.status >= 500 || response.status === 429 && code !== "slow_down") continue;
    if (code === "slow_down") {
      interval += 5;
      continue;
    }
    if (code === "authorization_pending") continue;
    if (code === "access_denied") {
      throw new CLIError("DEVICE_AUTH_DENIED", "The owner denied the OpenKey device authorization. No session was saved.", ExitCode.PERMISSION_DENIED);
    }
    if (code === "expired_token") {
      throw new CLIError("DEVICE_AUTH_EXPIRED", "OpenKey device authorization expired_token: the approval window closed. Run the command again.", ExitCode.AUTH_REQUIRED);
    }
    if (!response.ok) throw new CLIError("DEVICE_AUTH_FAILED", `OpenKey device authorization failed: ${code ?? `HTTP ${response.status}`}`, ExitCode.ERROR);
    const result = value;
    if (result?.status === "pending") {
      interval = Math.max(interval, Number.isSafeInteger(result.interval) ? result.interval : interval);
      continue;
    }
    if (result?.status !== "approved" || !result.relay || !result.binding) {
      throw invalidResponse("OpenKey returned an invalid device authorization result");
    }
    const delegation = decryptRelayResult(result.relay, started.transactionId, relayKey);
    try {
      return await verifyApproval({
        binding: result.binding,
        delegation,
        transactionId: started.transactionId,
        sessionDid: input.sessionDid,
        nodeOrigin,
        shareOrigin,
        publicJwk: publicJwk3,
        key: input.jwk,
        requested: input.permissions,
        expiry,
        expectedOwner: input.expectedOwner,
        ...input.ownerProfile === void 0 ? {} : { ownerProfile: input.ownerProfile }
      });
    } catch (error) {
      if (isPermanentRefusal(error)) carryRefusedDelegation(error, delegation);
      throw error;
    }
  }
  throw new CLIError("DEVICE_AUTH_EXPIRED", "OpenKey device authorization expired before approval. Run the command again.", ExitCode.AUTH_REQUIRED);
}
async function loginWithDeviceAuthorization(input) {
  const snapshot = await readProfileSnapshot(input.profileName);
  const existing = snapshot.profile;
  assertNotLocalOwner(input.profileName, existing, "Device login");
  const expectedOwner = expectedOwnerFor(input.profileName, existing, input.expectedOwner);
  validateDevicePermissions(input.permissions);
  const permissions = scopedLoginPermissions(input.permissions);
  if (input.replaceSession !== true) {
    const estimatedExpiry = new Date(Date.now() + (input.expiry?.durationMs ?? DEVICE_DELEGATION_MAX_SECONDS * 1e3)).toISOString();
    assertSessionReplaceable(input.profileName, snapshot, expectedOwner, permissions, estimatedExpiry);
  }
  const key = snapshot.key ?? generateKey().jwk;
  const sessionDid = keyToDID(key);
  const result = await refusing({ profileName: input.profileName, key, storedKey: snapshot.key }, () => acquireDeviceDelegation({
    ...input,
    permissions,
    sessionDid,
    jwk: key,
    openkeyHost: input.openkeyHost ?? resolveDeviceApiHost(existing),
    expectedOwner,
    ownerProfile: ownerProfileFor(input.profileName, existing)
  }));
  const profile = withOwnerKeyPrimary({
    ...existing,
    name: input.profileName,
    host: input.persistHost === true || !existing?.host ? input.nodeOrigin : existing.host,
    chainId: existing?.chainId ?? DEFAULT_CHAIN_ID,
    spaceName: result.spaceId.slice(result.spaceId.lastIndexOf(":") + 1),
    did: sessionDid,
    sessionDid,
    ownerDid: result.ownerDid,
    spaceId: result.spaceId,
    createdAt: existing?.createdAt ?? (/* @__PURE__ */ new Date()).toISOString(),
    posture: "owner-openkey",
    operatorType: existing?.operatorType ?? "human",
    authMethod: "openkey"
  }, result.primary);
  delete profile.namedKeys;
  await commitLogin(input.profileName, snapshot, {
    key,
    session: result.session,
    profile,
    // The signed permissions, with their caveats; `approved` is the action summary.
    approved: { scope: result.session.permissions, ownerDid: result.ownerDid, replaceSession: input.replaceSession === true }
  });
  warnIfNotPrimaryKey(result.ownerDid, result.primary);
  announceFirstOwner(input.profileName, expectedOwner, result.ownerDid);
  return { profile, result };
}

// src/auth/approval-coordination.ts
import { createHash as createHash3, randomUUID } from "crypto";
import { readFileSync, readlinkSync } from "fs";
import { chmod, link, lstat as lstat2, mkdir, open as open2, readFile, rm as rm3, rmdir as rmdir2, unlink, utimes, writeFile } from "fs/promises";
import { dirname, join as join4 } from "path";
import { setTimeout as wait } from "timers/promises";
import { profilePath as profilePath4 } from "@tinycloud/operations/state";
var MAX_RETIREMENT_ENTRIES = 16;
var RETIREMENT_TTL_MS = 15 * 6e4;
var LOCK_RETRY_MS = 25;
var LOCK_HEARTBEAT_MS = 2e3;
var STALE_LOCK_MS = 3e4;
var CORRUPT_LOCK_GRACE_MS = 2e3;
var RECLAIM_LOCK_TIMEOUT_MS = 15e3;
var VALID_RETIREMENT_CODES = /* @__PURE__ */ new Set([
  "APPROVAL_REQUEST_DECLINED",
  "APPROVAL_REQUEST_EXPIRED",
  "APPROVAL_RESULT_EXPIRED",
  "APPROVAL_REQUEST_NOT_FOUND",
  "APPROVAL_RESULT_NOT_FOUND"
]);
var CoordLockTimeoutError = class extends Error {
  constructor(profile) {
    super(`Timed out waiting for approval coordination lock on profile "${profile}".`);
    this.name = "CoordLockTimeoutError";
  }
};
var globalState = globalThis;
var processInstanceId = globalState[/* @__PURE__ */ Symbol.for("tinycloud.cli.approvalCoordInstance.v1")] ?? (globalState[/* @__PURE__ */ Symbol.for("tinycloud.cli.approvalCoordInstance.v1")] = randomUUID());
var activeCoordTokens = globalState[/* @__PURE__ */ Symbol.for("tinycloud.cli.approvalCoordTokens.v1")] ?? (globalState[/* @__PURE__ */ Symbol.for("tinycloud.cli.approvalCoordTokens.v1")] = /* @__PURE__ */ new Set());
var cachedOrigin;
function readLinuxProcessOrigin() {
  if (cachedOrigin !== void 0) return cachedOrigin;
  if (process.platform !== "linux") return cachedOrigin = null;
  try {
    const bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
    const pidNamespace = readlinkSync("/proc/self/ns/pid");
    const statText = readFileSync("/proc/self/stat", "utf8");
    const closeParen = statText.lastIndexOf(") ");
    const processStartTime = closeParen < 0 ? void 0 : statText.slice(closeParen + 2).trim().split(/\s+/)[19];
    if (!/^[0-9a-f-]{36}$/.test(bootId) || !/^pid:\[[0-9]+\]$/.test(pidNamespace) || !processStartTime || !/^[0-9]+$/.test(processStartTime)) {
      return cachedOrigin = null;
    }
    return cachedOrigin = { bootId, pidNamespace, processStartTime };
  } catch {
    return cachedOrigin = null;
  }
}
function isErrno(error, code) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}
function isProcessDead(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return isErrno(error, "ESRCH");
  }
}
async function readLinuxPidStat(pid) {
  if (process.platform !== "linux") return "unknown";
  try {
    const text = await readFile(`/proc/${pid}/stat`, "utf8");
    const closeParen = text.lastIndexOf(") ");
    if (closeParen < 0) return "unknown";
    const fields = text.slice(closeParen + 2).trim().split(/\s+/);
    const state = fields[0];
    const startTime = fields[19];
    if (!state || !startTime || !/^[0-9]+$/.test(startTime)) return "unknown";
    return { state, startTime };
  } catch (error) {
    return isErrno(error, "ENOENT") ? "missing" : "unknown";
  }
}
function parseLockOwner(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.pid !== "number" || !Number.isInteger(parsed.pid) || parsed.pid <= 0 || typeof parsed.instanceId !== "string" || parsed.instanceId.length === 0 || typeof parsed.token !== "string" || parsed.token.length === 0 || typeof parsed.createdAtMs !== "number" || !Number.isFinite(parsed.createdAtMs)) {
      return null;
    }
    return {
      pid: parsed.pid,
      instanceId: parsed.instanceId,
      token: parsed.token,
      createdAtMs: parsed.createdAtMs,
      ...typeof parsed.bootId === "string" ? { bootId: parsed.bootId } : {},
      ...typeof parsed.pidNamespace === "string" ? { pidNamespace: parsed.pidNamespace } : {},
      ...typeof parsed.processStartTime === "string" ? { processStartTime: parsed.processStartTime } : {}
    };
  } catch {
    return null;
  }
}
async function isLockOwnerDead(lockPath, owner, mtimeMs, nowMs) {
  if (!owner) {
    return nowMs - mtimeMs >= CORRUPT_LOCK_GRACE_MS;
  }
  if (owner.pid === process.pid && owner.instanceId === processInstanceId) {
    return !activeCoordTokens.has(owner.token);
  }
  const current = readLinuxProcessOrigin();
  if (current !== null) {
    if (owner.bootId !== void 0 && owner.bootId !== current.bootId) return true;
    if (owner.pidNamespace === void 0 || owner.pidNamespace === current.pidNamespace) {
      if (isProcessDead(owner.pid)) return true;
      const stat = await readLinuxPidStat(owner.pid);
      if (stat === "missing") return true;
      if (stat !== "unknown") {
        if (stat.state === "Z" || stat.state === "X") return true;
        if (owner.processStartTime !== void 0 && stat.startTime !== owner.processStartTime) return true;
      }
      return false;
    }
  } else if (isProcessDead(owner.pid)) {
    return true;
  }
  if (nowMs - mtimeMs >= STALE_LOCK_MS) return true;
  try {
    await lstat2(lockPath);
    return false;
  } catch (error) {
    return isErrno(error, "ENOENT");
  }
}
function approvalMatchHash(params) {
  const normalizedOwner = params.expectedOwner === void 0 ? void 0 : normalizePkhIdentifier(params.expectedOwner);
  const { permissions, ...restSpec } = params.spec;
  const normalizedPermissions = permissions.map(({ space, ...permission }) => ({
    ...permission,
    space: normalizedOwner === void 0 ? space : normalizePkhIdentifier(ownerSpaceId(space, normalizedOwner))
  }));
  return createHash3("sha256").update(canonicalJson({
    spec: { ...restSpec, permissions: normalizedPermissions },
    openkeyOrigin: params.openkeyOrigin,
    apiOrigin: params.apiOrigin,
    linkApiOrigin: params.linkApiOrigin,
    ...normalizedOwner === void 0 ? {} : { expectedOwner: normalizedOwner },
    ...params.commandIntent === void 0 ? {} : { commandIntent: params.commandIntent }
  })).digest("hex");
}
async function withApprovalMatchLock(profile, matchHash, action, options) {
  const now = options?.now ?? Date.now;
  const sleep = options?.sleep ?? ((ms) => wait(ms));
  const assertLive = options?.assertLive;
  await assertLive?.();
  const profileDir = await ProfileManager.ensureProfileDir(profile);
  const coordDir = options?.ack ? profileDir : join4(profileDir, APPROVAL_COORD_DIR);
  const lockPath = join4(coordDir, `${options?.ack ? ".approval-ack-" : ""}${matchHash.slice(0, 32)}.lock`);
  const token = randomUUID();
  const origin = readLinuxProcessOrigin();
  const ownerPayload = JSON.stringify({
    pid: process.pid,
    instanceId: processInstanceId,
    token,
    createdAtMs: Date.now(),
    ...origin ?? {}
  });
  const tmpPath = join4(coordDir, `.tmp-${process.pid}-${token}`);
  let acquired = false;
  let myIno;
  let myDev;
  let heartbeat;
  activeCoordTokens.add(token);
  try {
    for (let attempt = 0; ; attempt++) {
      if (attempt > 0 && options?.deadlineMs !== void 0 && now() >= options.deadlineMs) {
        throw new CoordLockTimeoutError(profile);
      }
      await assertLive?.();
      try {
        if (!options?.ack) {
          try {
            await mkdir(coordDir, { mode: PRIVATE_DIR_MODE });
          } catch (error) {
            if (!isErrno(error, "EEXIST")) throw error;
          }
          const directory = await lstat2(coordDir);
          if (!directory.isDirectory()) throw new Error(`${APPROVAL_COORD_DIR} must be a real directory.`);
          if ((directory.mode & 4095) !== PRIVATE_DIR_MODE) await chmod(coordDir, PRIVATE_DIR_MODE);
        }
        await writeFile(tmpPath, ownerPayload, { encoding: "utf8", mode: PRIVATE_FILE_MODE });
        try {
          await link(tmpPath, lockPath);
          acquired = true;
        } catch (error) {
          if (!isErrno(error, "EEXIST")) throw error;
        } finally {
          await unlink(tmpPath).catch(() => void 0);
        }
      } catch (error) {
        if (isErrno(error, "ENOENT")) {
          await assertLive?.();
          continue;
        }
        throw error;
      }
      if (acquired) {
        await assertLive?.();
        const stats = await lstat2(lockPath, { bigint: true }).catch(() => null);
        if (stats) {
          myIno = stats.ino;
          myDev = stats.dev;
        }
        break;
      }
      const inspect = await (async () => {
        try {
          const [raw, stats] = await Promise.all([readFile(lockPath, "utf8"), lstat2(lockPath)]);
          return { owner: parseLockOwner(raw), mtimeMs: stats.mtimeMs };
        } catch (error) {
          if (isErrno(error, "ENOENT")) return "gone";
          return null;
        }
      })();
      if (inspect === "gone") continue;
      if (inspect !== null && await isLockOwnerDead(lockPath, inspect.owner, inspect.mtimeMs, Date.now())) {
        const remaining = options?.deadlineMs === void 0 ? RECLAIM_LOCK_TIMEOUT_MS : options.deadlineMs - now();
        if (remaining <= 0) throw new CoordLockTimeoutError(profile);
        await ProfileManager.withLock(profile, async () => {
          try {
            const [raw, stats] = await Promise.all([readFile(lockPath, "utf8"), lstat2(lockPath)]);
            const currentOwner = parseLockOwner(raw);
            const sameDead = inspect.owner !== null ? currentOwner?.token === inspect.owner.token : currentOwner === null && stats.mtimeMs === inspect.mtimeMs;
            if (sameDead) {
              await unlink(lockPath);
            }
          } catch (error) {
            if (!isErrno(error, "ENOENT")) throw error;
          }
        }, { timeoutMs: Math.min(RECLAIM_LOCK_TIMEOUT_MS, remaining) }).catch((error) => {
          if (options?.deadlineMs !== void 0 && isErrno(error, "PROFILE_LOCK_TIMEOUT") && now() >= options.deadlineMs) {
            throw new CoordLockTimeoutError(profile);
          }
          throw error;
        });
        continue;
      }
      if (options?.deadlineMs !== void 0) {
        const remaining = options.deadlineMs - now();
        if (remaining <= 0) throw new CoordLockTimeoutError(profile);
        await sleep(Math.min(LOCK_RETRY_MS, remaining));
      } else {
        await sleep(LOCK_RETRY_MS);
      }
    }
    heartbeat = setInterval(() => {
      const stamp = /* @__PURE__ */ new Date();
      void utimes(lockPath, stamp, stamp).catch(() => void 0);
    }, LOCK_HEARTBEAT_MS);
    heartbeat.unref?.();
    return await action();
  } finally {
    if (heartbeat !== void 0) clearInterval(heartbeat);
    if (acquired) {
      try {
        const stats = await lstat2(lockPath, { bigint: true });
        if (myIno !== void 0 && myDev !== void 0 && stats.ino === myIno && stats.dev === myDev) {
          const raw = await readFile(lockPath, "utf8").catch(() => "");
          const current = parseLockOwner(raw);
          if (current?.token === token) {
            await unlink(lockPath).catch(() => void 0);
          }
        }
      } catch {
      }
    }
    activeCoordTokens.delete(token);
    if (assertLive && !options?.ack) {
      let stillLive = true;
      try {
        await assertLive();
      } catch {
        stillLive = false;
      }
      if (!stillLive) {
        await ProfileManager.withLock(profile, async () => {
          const current = await readJson(join4(profilePath4(profile), "profile.json"));
          if (current?.authSignedOut === true) await rmdir2(coordDir);
        }, { requireProfile: true }).catch(() => void 0);
      }
    }
  }
}
function isValidRetirementRecord(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value;
  const keys = Object.keys(record);
  if (keys.length !== 5) return false;
  return typeof record.matchHash === "string" && /^[0-9a-f]{64}$/.test(record.matchHash) && typeof record.requestId === "string" && record.requestId.length > 0 && record.requestId.length <= 128 && typeof record.completedAtMs === "number" && Number.isFinite(record.completedAtMs) && typeof record.code === "string" && VALID_RETIREMENT_CODES.has(record.code) && typeof record.exitCode === "number" && Number.isInteger(record.exitCode);
}
function pruneRetirements(raw, nowMs) {
  if (!Array.isArray(raw)) return [];
  const byRequestId = /* @__PURE__ */ new Map();
  for (const item of raw) {
    if (!isValidRetirementRecord(item)) continue;
    if (nowMs - item.completedAtMs > RETIREMENT_TTL_MS) continue;
    const prev = byRequestId.get(item.requestId);
    if (!prev || item.completedAtMs >= prev.completedAtMs) {
      byRequestId.set(item.requestId, {
        matchHash: item.matchHash,
        requestId: item.requestId,
        completedAtMs: item.completedAtMs,
        code: item.code,
        exitCode: item.exitCode
      });
    }
  }
  return [...byRequestId.values()].sort((a, b) => b.completedAtMs - a.completedAtMs).slice(0, MAX_RETIREMENT_ENTRIES);
}
async function writeRetirementsFile(path, records) {
  if (records.length === 0) {
    await rm3(path, { force: true });
    const parent = await open2(dirname(path), "r").catch(() => void 0);
    if (parent) {
      try {
        await parent.sync();
      } finally {
        await parent.close();
      }
    }
    return;
  }
  await writeJsonDurable(path, records);
}
function retirementKey(profile, requestId) {
  return `${profile}\0${requestId}`;
}
async function readApprovalRetirements(profile, nowMs = Date.now()) {
  const path = join4(profilePath4(profile), APPROVAL_RETIRED_FILE);
  const raw = await readJson(path).catch(() => null);
  return pruneRetirements(raw, nowMs);
}
async function recordApprovalRetirement(profile, record, nowMs = Date.now()) {
  const compact = {
    matchHash: record.matchHash,
    requestId: record.requestId,
    completedAtMs: record.completedAtMs,
    code: record.code,
    exitCode: record.exitCode
  };
  await ProfileManager.withLock(profile, async () => {
    const current = await readJson(join4(profilePath4(profile), "profile.json")).catch(() => null);
    if (current?.authSignedOut === true) return;
    const directory = await ProfileManager.ensureProfileDir(profile);
    const path = join4(directory, APPROVAL_RETIRED_FILE);
    const existing = await readJson(path).catch(() => null);
    const next = pruneRetirements([...Array.isArray(existing) ? existing : [], compact], nowMs);
    await writeRetirementsFile(path, next);
    inProcessRetirements.set(retirementKey(profile, compact.requestId), process.hrtime.bigint());
    if (inProcessRetirements.size > MAX_RETIREMENT_ENTRIES * 8) {
      const oldest = inProcessRetirements.keys().next().value;
      if (oldest !== void 0) inProcessRetirements.delete(oldest);
    }
  }, { timeoutMs: RECLAIM_LOCK_TIMEOUT_MS });
}
async function evictApprovalRetirement(profile, matchHash, nowMs = Date.now()) {
  const path = join4(profilePath4(profile), APPROVAL_RETIRED_FILE);
  const raw = await readJson(path).catch(() => null);
  if (raw === null) return;
  await ProfileManager.withLock(profile, async () => {
    const current = await readJson(path).catch(() => null);
    if (current === null) return;
    const next = pruneRetirements(current, nowMs).filter((item) => item.matchHash !== matchHash);
    await writeRetirementsFile(path, next);
  }, { timeoutMs: RECLAIM_LOCK_TIMEOUT_MS });
}
async function lookupApprovalRetirement(profile, params) {
  const nowMs = params.nowMs ?? Date.now();
  const records = await readApprovalRetirements(profile, nowMs);
  if (params.requestId !== void 0) {
    const byId = records.find((item) => item.requestId === params.requestId);
    if (byId) return { kind: "retired", record: byId };
  }
  const matching = records.filter((item) => item.matchHash === params.matchHash);
  if (matching.length === 0) return { kind: "none" };
  for (const record of matching) {
    if (params.startedAtMs <= record.completedAtMs) {
      if (!params.explicitStartedAt) {
        const retiredNs = inProcessRetirements.get(retirementKey(profile, record.requestId));
        if (retiredNs !== void 0 && params.startedAtNs > retiredNs) {
          continue;
        }
      }
      return { kind: "retired", record };
    }
  }
  return { kind: "stale" };
}
function retirementError(profile, record) {
  const rerun = safeRerunPhrase();
  switch (record.code) {
    case "APPROVAL_REQUEST_DECLINED":
      return new CLIError(
        "APPROVAL_REQUEST_DECLINED",
        `The owner declined the OpenKey approval request for profile "${profile}". Nothing was shared and no session was saved.`,
        ExitCode.PERMISSION_DENIED,
        { hint: `If the owner changes their mind, run ${rerun} to create a new approval link.` }
      );
    case "APPROVAL_REQUEST_EXPIRED":
      return new CLIError(
        "APPROVAL_REQUEST_EXPIRED",
        `The previous OpenKey approval request or its result for profile "${profile}" expired and has been cleared. The next run makes a new request.`,
        ExitCode.AUTH_REQUIRED,
        { hint: `Run ${rerun} to create a new approval link.` }
      );
    case "APPROVAL_RESULT_EXPIRED":
      return new CLIError(
        "APPROVAL_RESULT_EXPIRED",
        `The approved OpenKey result for profile "${profile}" expired before it was saved and has been cleared.`,
        ExitCode.AUTH_REQUIRED,
        { hint: `Run ${rerun} to request a fresh approval.` }
      );
    case "APPROVAL_REQUEST_NOT_FOUND":
      return new CLIError(
        "APPROVAL_REQUEST_NOT_FOUND",
        `The previous OpenKey approval request for profile "${profile}" is no longer on OpenKey (expired or cleaned up) and has been cleared.`,
        ExitCode.AUTH_REQUIRED,
        { hint: `Run ${rerun} to create a new approval link.` }
      );
    case "APPROVAL_RESULT_NOT_FOUND":
      return new CLIError(
        "APPROVAL_RESULT_NOT_FOUND",
        `The previous OpenKey approval result for profile "${profile}" is no longer on OpenKey (expired or cleaned up) and has been cleared.`,
        ExitCode.AUTH_REQUIRED,
        { hint: `Run ${rerun} to create a new approval link.` }
      );
  }
}

// src/auth/approval-request.ts
var ApprovalAlreadySatisfiedError = class extends Error {
  constructor() {
    super("Approval request was already satisfied by an installed grant.");
    this.name = "ApprovalAlreadySatisfiedError";
  }
};
function trackApprovalResult(source, verified) {
  const entry = acquisitions.get(source);
  if (entry) acquisitions.set(verified, entry);
}
var acquisitions = /* @__PURE__ */ new WeakMap();
var approvalWaits = /* @__PURE__ */ new WeakMap();
var renewals = /* @__PURE__ */ new WeakMap();
function approvalRenewalOf(delegation) {
  return renewals.get(delegation);
}
function approvalRenewalChoiceOf(delegation) {
  if (!acquisitions.get(delegation)?.request.renewal) return void 0;
  return renewals.has(delegation) ? "leased" : "finite";
}
function approvalResultNeedsAck(delegation) {
  return acquisitions.has(delegation);
}
var STATE_FILE = "approval-pending.json";
var PINNED_OWNER_LINK_LIFE_MS = LINK_TYPE_SPECS["openkey-approval-request"].maxLifeSeconds * 1e3;
function approvalCommandIntent(request) {
  return "auth-grant:" + createHash4("sha256").update(canonicalJson(request)).digest("hex");
}
async function commandParent(profile, entry) {
  const key = await ProfileManager.getKey(profile);
  const current = await ProfileManager.getProfile(profile);
  if (!key || current.authSignedOut === true || signerFromJwk(key).did !== entry.request.targetDid || !principalDidEquals(current.sessionDid ?? current.did, entry.request.targetDid)) {
    throw invalid("The command's profile or signing key changed.");
  }
  const verified = verifyPendingResult(entry, key);
  if (current.ownerDid?.toLowerCase() !== verified.session.ownerDid.toLowerCase()) throw invalid("The command's owner changed.");
  return verified;
}
async function verifyApprovalCommand(profile, entry, request, result, checkedParent) {
  const parent = checkedParent ?? await commandParent(profile, entry);
  if (entry.commandIntent !== approvalCommandIntent(request) || result.kind !== "tinycloud.auth.delegation" || result.version !== 1 || result.requestId !== request.requestId || result.delegationCid !== result.delegation.cid || result.prompted !== true) throw invalid("Saved grant does not match this prepared command.");
  const requested = finalizeSigningEntries(await resolvePermissionSpaces(entriesForSigning(request.requested), profile));
  if (canonicalJson(result.permissions) !== canonicalJson(requested)) throw invalid("Saved grant permissions changed.");
  const authorization = result.delegation.delegationHeader.Authorization.replace(/^Bearer /i, "");
  const signed = parseSignedCompactUcanAttenuation(authorization, result.delegationCid);
  const payload = JSON.parse(Buffer.from(authorization.split(".")[1], "base64url").toString("utf8"));
  if (!principalDidEquals(signed.payload.iss, entry.request.targetDid) || !principalDidEquals(signed.payload.aud, request.sessionDid) || !principalDidEquals(result.delegation.delegateDID, request.sessionDid) || !Array.isArray(payload.prf) || payload.prf.length !== 1 || payload.prf[0] !== parent.delegation.delegationCid || typeof payload.exp !== "number" || payload.exp * 1e3 <= Date.now() || payload.exp * 1e3 > Date.parse(parent.session.expiresAt) || new Date(payload.exp * 1e3).toISOString() !== result.expiry || new Date(String(result.delegation.expiry)).toISOString() !== result.expiry || result.delegation.host !== entry.request.nodeOrigin) throw invalid("Saved child grant does not bind the signed parent and requester.");
  const tuples = Object.entries(signed.payload.att).flatMap(([resource, abilities]) => {
    const match = /^(?:tinycloud:\/\/([^/]+)|(tinycloud:[^/]+))\/([^/]+)(?:\/|$)(.*)$/.exec(resource);
    if (!match) throw invalid("Saved child has an unsupported signed resource.");
    return Object.entries(abilities).map(([action, caveats]) => ({
      space: match[1] ?? match[2],
      service: "tinycloud." + match[3],
      path: match[4],
      action,
      caveats: canonicalizeRecapCaveats(caveats)
    }));
  });
  for (const permission of requested) for (const action of permission.actions) {
    const index = tuples.findIndex((tuple) => tuple.service === permission.service && tuple.path === permission.path && tuple.action === action && sameLoginSpace(tuple.space, permission.space, parent.session.ownerDid) && tuple.caveats === canonicalizeRecapCaveats(permission.caveats));
    if (index < 0) throw invalid("Saved child does not contain the exact requested authority.");
    tuples.splice(index, 1);
  }
  if (tuples.length) throw invalid("Saved child contains authority outside the prepared request.");
}
async function syncCommandFiles(profile, result) {
  const stored = (await loadLocalGrantArtifacts(profile)).find((item) => item.delegationCid === result.delegationCid);
  const history = (await readGrantHistory(profile)).find((item) => item.delegationCid === result.delegationCid && item.source === "cli" && item.expiry === result.expiry && canonicalJson(item.addedCaps) === canonicalJson(result.permissions));
  if (!stored || canonicalJson(JSON.parse(JSON.stringify(stored.delegation))) !== canonicalJson(JSON.parse(JSON.stringify(result.delegation))) || !history) {
    throw invalid("The verified command result and history have not both been saved.");
  }
  for (const path of [localGrantArtifactsPath(profile), grantHistoryPath(profile), profilePath5(profile)]) {
    const handle = await open3(path, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
}
async function persistCommandFiles(profile, result) {
  await appendLocalGrantArtifact(profile, result.delegation);
  if (!(await readGrantHistory(profile)).some((item) => item.delegationCid === result.delegationCid)) {
    await appendGrantHistory(profile, {
      addedCaps: result.permissions,
      source: "cli",
      delegationCid: result.delegationCid,
      expiry: result.expiry
    });
  }
  await syncCommandFiles(profile, result);
}
async function recoverApprovalCommand(profile, approval, request) {
  const acquired = acquisitions.get(approval);
  if (!acquired) return void 0;
  return ProfileManager.withLock(profile, async () => {
    const entries = await readJson(join5(profilePath5(profile), STATE_FILE)) ?? [];
    const entry = matchAcquiredCommand(entries, acquired, request);
    if (!entry.command) return void 0;
    if (canonicalJson(entry.command.request) !== canonicalJson(request)) throw invalid("Prepared command changed.");
    await verifyApprovalCommand(profile, entry, request, entry.command.result);
    await persistCommandFiles(profile, entry.command.result);
    acquisitions.set(approval, entry);
    return entry.command.result;
  }, { requireProfile: true });
}
async function commitApprovalCommand(profile, approval, request, result) {
  const acquired = acquisitions.get(approval);
  if (!acquired) throw invalid("Command approval is not tracked.");
  await ProfileManager.withLock(profile, async () => {
    const entries = await readJson(join5(profilePath5(profile), STATE_FILE)) ?? [];
    const entry = matchAcquiredCommand(entries, acquired, request);
    await verifyApprovalCommand(profile, entry, request, result);
    if (entry.command && canonicalJson(entry.command.result) !== canonicalJson(JSON.parse(JSON.stringify(result)))) {
      throw invalid("A different result is already saved for this command.");
    }
    entry.command = { request, result };
    await writeJsonDurable(join5(profilePath5(profile), STATE_FILE), entries);
    await persistCommandFiles(profile, result);
    acquisitions.set(approval, entry);
  }, { requireProfile: true });
}
function matchAcquiredCommand(entries, acquired, request) {
  const intent = approvalCommandIntent(request);
  const now = Date.now();
  const matching = entries.filter((item) => item.commandIntent === intent && (item.requestId === acquired.requestId || !isUncommittedResultExpired(item, now)));
  if (matching.length !== 1 || matching[0].requestId !== acquired.requestId) throw invalid("Ambiguous command approval.");
  return matching[0];
}
var PENDING_LOCK_TIMEOUT_MS = 15e3;
var RETIRE_PERSIST_GRACE_MS = 5e3;
function invalid(message) {
  return new CLIError("APPROVAL_RESULT_INVALID", message, ExitCode.PERMISSION_DENIED);
}
function configuredOrigin(value, label) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw invalid(`${label} must be an origin.`);
  }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password || url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw invalid(`${label} must be an HTTPS origin or a loopback HTTP origin.`);
  }
  return url.origin;
}
function grantLifetimeSeconds(expiry) {
  const durationMs = typeof expiry === "string" && /^\d+s$/.test(expiry) ? Number(expiry.slice(0, -1)) * 1e3 : parseRequestedExpiry(expiry ?? "7d").durationMs;
  const seconds = Math.floor(durationMs / 1e3);
  if (!Number.isSafeInteger(seconds) || seconds < 60) throw invalid("Invalid requested grant lifetime.");
  return seconds;
}
async function writePending(path, entries) {
  if (entries.length === 0) {
    await rm4(path, { force: true });
    const parent = await open3(dirname2(path), "r").catch(() => void 0);
    if (parent) {
      try {
        await parent.sync();
      } finally {
        await parent.close();
      }
    }
    return;
  }
  await writeJsonDurable(path, entries);
}
async function updatePending(profile, update, beforeWrite) {
  await ProfileManager.withLock(profile, async () => {
    await beforeWrite?.();
    const directory = await ProfileManager.ensureProfileDir(profile);
    const path = join5(directory, STATE_FILE);
    const before = await readJson(path) ?? [];
    const after = update(before);
    await writePending(path, after);
  }, { requireProfile: true, timeoutMs: PENDING_LOCK_TIMEOUT_MS });
}
function isPendingEntryActive(entry, now) {
  if (entry.request.context !== void 0) return false;
  if (entry.request.resultDelivery === "code" && entry.signingKey !== void 0 && entry.resultRef === void 0 && entry.resultEnvelope === void 0 && entry.command === void 0 && lapsedPastRetention(entry, now)) return false;
  const expiry = entry.command ? entry.command.result.expiry : entry.resultExpiresAt;
  return expiry === void 0 || !(Date.parse(expiry) <= now);
}
function isUncommittedResultExpired(entry, now) {
  return entry.request.context === void 0 && !entry.command && !entry.committed && entry.signingKey === void 0 && Boolean(entry.resultRef) && entry.resultExpiresAt !== void 0 && Date.parse(entry.resultExpiresAt) <= now;
}
async function pendingSnapshot(profile) {
  return await readJson(join5(profilePath5(profile), STATE_FILE)) ?? [];
}
async function activePending(profile) {
  const path = join5(profilePath5(profile), STATE_FILE);
  const raw = await pendingSnapshot(profile);
  if (!raw.length) return [];
  const now = Date.now();
  if (raw.every((entry) => isPendingEntryActive(entry, now))) return raw;
  if (raw.every((entry) => isPendingEntryActive(entry, now) || isUncommittedResultExpired(entry, now) && Date.parse(entry.requestExpiresAt) > now)) {
    return raw.filter((entry) => isPendingEntryActive(entry, now));
  }
  return ProfileManager.withLock(profile, async () => {
    const entries = await readJson(path) ?? [];
    const lockNow = Date.now();
    const active = [];
    let kept = 0;
    for (const entry of entries) {
      if (isPendingEntryActive(entry, lockNow)) {
        active.push(entry);
      } else if (!(isUncommittedResultExpired(entry, lockNow) && Date.parse(entry.requestExpiresAt) > lockNow)) {
        continue;
      }
      entries[kept++] = entry;
    }
    if (kept !== entries.length) {
      entries.length = kept;
      await writePending(path, entries);
    }
    return active;
  }, { requireProfile: true, timeoutMs: PENDING_LOCK_TIMEOUT_MS });
}
async function pendingApprovalKey(profile) {
  const entries = await activePending(profile);
  return entries.find((entry) => entry.commandIntent === void 0 && !entry.committed)?.signingKey;
}
async function pendingRotationKey(profile) {
  const entries = await activePending(profile);
  const stored = await ProfileManager.getKey(profile);
  return entries.find((entry) => entry.commandIntent === void 0 && !entry.committed && entry.request.resultDelivery === "code" && entry.signingKey !== void 0 && entry.signingKey.x !== stored?.x)?.signingKey;
}
async function pendingCodeSignIn(profile) {
  const key = await ProfileManager.getKey(profile);
  if (!key) return false;
  const did = signerFromJwk(key).did;
  return (await activePending(profile)).some((entry) => entry.commandIntent === void 0 && !entry.committed && entry.request.resultDelivery === "code" && entry.request.targetDid === did);
}
async function approvalPendingFor(profile, key) {
  const did = signerFromJwk(key).did;
  const x = key.x;
  return (await activePending(profile)).some((entry) => entry.request.targetDid === did || entry.signingKey?.x === x);
}
async function dropStaleCodeRequestKeys(profile) {
  const stored = await ProfileManager.getKey(profile);
  if (typeof stored?.x !== "string") return;
  await updatePending(profile, (items) => items.filter((item) => item.request.resultDelivery !== "code" || item.committed === true || item.signingKey === void 0 || item.signingKey.x === stored.x));
}
async function forgetApproval(profile, entry) {
  await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
}
async function dropRefusedApproval(profile, delegation) {
  const entry = acquisitions.get(delegation);
  if (entry) await forgetApproval(profile, entry);
}
async function dropApprovalsHoldingKey(profile, x) {
  if (typeof x !== "string") return { dropped: false, approved: false };
  const held = (await activePending(profile)).filter((entry) => entry.signingKey?.x === x);
  if (held.length === 0) return { dropped: false, approved: false };
  await updatePending(profile, (items) => items.filter((item) => item.signingKey?.x !== x));
  const ends = held.filter((entry) => entry.resultRef !== void 0).map((entry) => Date.parse(entry.requestExpiresAt) + entry.request.grantLifetimeSeconds * 1e3).filter(Number.isFinite);
  return {
    dropped: true,
    approved: ends.length > 0 || held.some((entry) => entry.resultRef !== void 0),
    ...ends.length > 0 ? { latestEnd: new Date(Math.max(...ends)).toISOString() } : {}
  };
}
async function approvalHoldsKey(profile, x) {
  return (await activePending(profile)).some((entry) => entry.signingKey?.x === x);
}
function approvalSessionProof(entry, action, resultRef = "", ackId = "", codeBinding) {
  const jwk = entry.signingKey;
  const jkt = createHash4("sha256").update(JSON.stringify({ crv: "Ed25519", kty: "OKP", x: jwk.x })).digest("base64url");
  const path = action === "discover" ? `/api/approval-requests/${entry.requestId}/result` : `/api/approval-results/${resultRef}/${action}`;
  const header = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: jkt, typ: "openkey-session-proof+jwt" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    client_id: "openkey-approval-result-v1",
    cred_hash: createHash4("sha256").update(JSON.stringify([action, entry.requestId, entry.bodyCid, resultRef, ackId, ...codeBinding ?? []])).digest("base64url"),
    htm: "POST",
    htu: entry.apiOrigin + path,
    iat: Math.floor(Date.now() / 1e3),
    jti: randomBytes2(24).toString("base64url")
  })).toString("base64url");
  const input = `${header}.${payload}`;
  return `${input}.${sign(null, Buffer.from(input), createPrivateKey({
    key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, d: jwk.d },
    format: "jwk"
  })).toString("base64url")}`;
}
async function post(entry, action, signingKey, timeoutMs = 1e4) {
  const ref = action === "discover" ? "" : entry.resultRef ?? "";
  const path = action === "discover" ? `/api/approval-requests/${entry.requestId}/result` : `/api/approval-results/${ref}/${action}`;
  const body = action === "discover" ? { bodyCid: entry.bodyCid, header: entry.record.header, signature: entry.record.signature } : { requestId: entry.requestId, bodyCid: entry.bodyCid, ...action === "ack" ? { ackId: entry.ackId } : {} };
  return fetch(entry.apiOrigin + path, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    headers: { "content-type": "application/json", "OpenKey-Session-Proof": approvalSessionProof({ requestId: entry.requestId, bodyCid: entry.bodyCid, apiOrigin: entry.apiOrigin, signingKey }, action, ref, action === "ack" ? entry.ackId : "") },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
}
async function throwRemoteError(profile, entry, response, action, retire, checkSatisfied) {
  const body = await response.clone().json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code : "";
  if (code === "expired_request" && body?.status === "denied") {
    const build = () => new CLIError(
      "APPROVAL_REQUEST_DECLINED",
      `The owner declined the OpenKey approval request for profile "${profile}". Nothing was shared and no session was saved.`,
      ExitCode.PERMISSION_DENIED,
      { hint: `If the owner changes their mind, run ${safeRerunPhrase()} to create a new approval link.` }
    );
    if (retire) await retire(entry, "APPROVAL_REQUEST_DECLINED", ExitCode.PERMISSION_DENIED, build);
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
    throw build();
  }
  if (code === "expired_request") {
    if (retire) {
      await retire(entry, "APPROVAL_REQUEST_EXPIRED", ExitCode.AUTH_REQUIRED, () => expiredRequestError(profile, true));
    }
    throw await expiredRequest(profile, entry, true);
  }
  if (code === "expired_result") {
    const build = () => new CLIError(
      "APPROVAL_RESULT_EXPIRED",
      `The approved OpenKey result for profile "${profile}" expired before it was saved and has been cleared.`,
      ExitCode.AUTH_REQUIRED,
      { hint: `Run ${safeRerunPhrase()} to request a fresh approval.` }
    );
    if (retire) await retire(entry, "APPROVAL_RESULT_EXPIRED", ExitCode.AUTH_REQUIRED, build);
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
    throw build();
  }
  if (code === "acknowledged") {
    if (checkSatisfied && await checkSatisfied()) throw new ApprovalAlreadySatisfiedError();
    throw new CLIError("APPROVAL_RESULT_ACKNOWLEDGED", "OpenKey has acknowledged this result; its local commit may already be complete.", ExitCode.PENDING);
  }
  if (code === "not_found") {
    const noun = action === "discover" ? "request" : "result";
    const errCode = action === "discover" ? "APPROVAL_REQUEST_NOT_FOUND" : "APPROVAL_RESULT_NOT_FOUND";
    const build = () => new CLIError(
      errCode,
      `The previous OpenKey approval ${noun} for profile "${profile}" is no longer on OpenKey (expired or cleaned up) and has been cleared.`,
      ExitCode.AUTH_REQUIRED,
      { hint: `Run ${safeRerunPhrase()} to create a new approval link.` }
    );
    if (retire) await retire(entry, errCode, ExitCode.AUTH_REQUIRED, build);
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
    throw build();
  }
  if (code === "ack_conflict") throw invalid("OpenKey rejected a conflicting approval ACK intent.");
  if (code === "request_binding" || code === "invalid_proof") {
    const rejected = invalid("OpenKey rejected the request or requester binding.");
    throw action === "discover" ? markMaybeGranted(rejected) : rejected;
  }
  throw new CLIError(
    action === "discover" ? "APPROVAL_REQUEST_UNAVAILABLE" : "APPROVAL_RESULT_UNAVAILABLE",
    `OpenKey could not ${action === "discover" ? "discover this request" : "fetch this result"} (HTTP ${response.status}). Retry the command to resume.`,
    ExitCode.PENDING
  );
}
var APPROVAL_CODE_CHARACTERS = /^[a-z2-7]{8}$/;
function approvalCodeOf(input) {
  const characters = input.toLowerCase().replace(/[\s-]/g, "");
  return APPROVAL_CODE_CHARACTERS.test(characters) ? `${characters.slice(0, 4)}-${characters.slice(4)}` : void 0;
}
var sha256 = (value) => createHash4("sha256").update(value).digest("base64url");
async function redeemApprovalCode(profile, entry, signingKey, code) {
  const claim = entry.codeClaim;
  if (typeof claim !== "string" || claim === "") {
    throw new CLIError(
      "APPROVAL_STATE_INVALID",
      `The saved approval request for profile "${profile}" has no approval-code claim, so a code cannot be redeemed for it. Nothing was saved.`,
      ExitCode.USAGE_ERROR,
      { hint: `Remove ${STATE_FILE} from the profile's folder, then run the same command again: it makes a new approval link.` }
    );
  }
  const path = `/api/approval-requests/${entry.requestId}/result`;
  const response = await fetch(entry.apiOrigin + path, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    headers: {
      "content-type": "application/json",
      "OpenKey-Delegation-Claim": claim,
      "OpenKey-Session-Proof": approvalSessionProof(
        { requestId: entry.requestId, bodyCid: entry.bodyCid, apiOrigin: entry.apiOrigin, signingKey },
        "discover",
        "",
        "",
        [sha256(code), sha256(claim)]
      )
    },
    body: JSON.stringify({ bodyCid: entry.bodyCid, header: entry.record.header, signature: entry.record.signature, approvalCode: code }),
    signal: AbortSignal.timeout(1e4)
  });
  if (response.status === 202) return "unavailable";
  if (response.status === 404) {
    const body = await response.clone().json().catch(() => null);
    if (body?.code === "approval_code_unavailable" || body?.code === "not_found") return "unavailable";
  }
  return discovered(profile, entry, response);
}
async function checkApproval(profile, entry, signingKey) {
  const response = await post(entry, "discover", signingKey);
  if (response.status === 202) return "pending";
  return discovered(profile, entry, response);
}
async function discovered(profile, entry, response) {
  if (!response.ok && await discoverRefusedAsExpired(entry, response, Date.now())) throw await expiredRequest(profile, entry, true);
  if (!response.ok) await throwRemoteError(profile, entry, response, "discover");
  const found = await response.json();
  if (typeof found.resultRef !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(found.resultRef) || typeof found.expiresAt !== "string" || !Number.isFinite(Date.parse(found.expiresAt))) {
    throw invalid("Invalid approval result reference.");
  }
  entry.resultRef = found.resultRef;
  entry.resultExpiresAt = found.expiresAt;
  await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item));
  return "approved";
}
function linkLifeWords(expiresAt, now = Date.now()) {
  const remaining = Date.parse(expiresAt) - now;
  const hours = Math.floor((remaining + 6e4) / 36e5);
  if (hours >= 1) return hours === 1 ? "1 hour" : `${hours} hours`;
  const minutes = Math.max(1, Math.ceil(remaining / 6e4));
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}
function approvalCodeLine(approvalUrl, expiresAt, now = Date.now()) {
  return `Open this link within ${linkLifeWords(expiresAt, now)} to approve: ${approvalUrl}. After you click Approve, paste the 8-character code back here within 5 minutes.`;
}
function codeInput(options) {
  const stream = options.pasteInput?.stream ?? process.stdin;
  const interactive = options.pasteInput?.interactive ?? process.stdin.isTTY === true;
  const lines = createInterface({ input: stream, ...interactive ? { output: process.stderr, terminal: true } : { terminal: false } });
  const queued = [];
  let ended = false;
  let cancelled = false;
  let wake;
  lines.on("line", (line) => {
    if (line.trim() !== "") queued.push(line);
    wake?.();
  });
  lines.on("close", () => {
    ended = true;
    wake?.();
  });
  lines.on("SIGINT", () => {
    cancelled = true;
    lines.close();
  });
  return {
    interactive,
    async next(prompt) {
      if (prompt !== void 0 && interactive && !ended) {
        lines.setPrompt(prompt);
        lines.prompt();
      }
      while (queued.length === 0 && !ended) await new Promise((resolve) => {
        wake = resolve;
      });
      wake = void 0;
      if (cancelled) {
        throw new CLIError("CANCELLED", "Interrupted before the approval code was pasted. The request is saved: run the same command again to pick it up.", ExitCode.CANCELLED);
      }
      return queued.shift();
    },
    close() {
      lines.close();
    }
  };
}
function codeOwnerNotice(options, entry) {
  const owner = linkOwner(entry);
  return owner === void 0 ? void 0 : ownerLinkNotice(options.profileName, owner);
}
function codePending(entry, options, created) {
  const ownerNotice = codeOwnerNotice(options, entry);
  const notice = ownerNotice === void 0 ? "" : `${ownerNotice}
`;
  const position = options.approvalWait ?? options.approvalStep ?? { step: 1, of: 1 };
  return new CLIError(
    "APPROVAL_PENDING",
    `${approvalCodeLine(entry.approvalUrl, entry.requestExpiresAt)}
${notice}Next: ${created ? "send" : "if you have not sent"} the owner the link above${created ? "" : " yet, send it"}. When they send back the 8-character code, run this same command again with the code on stdin.`,
    ExitCode.PENDING,
    { pending: { step: position.step, of: position.of, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt } }
  );
}
function showCodeLine(options, entry) {
  const ownerNotice = codeOwnerNotice(options, entry);
  options.onApprovalRequest?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt, ...ownerNotice === void 0 ? {} : { ownerNotice } });
  if (!options.onApprovalRequest) console.error(`${approvalCodeLine(entry.approvalUrl, entry.requestExpiresAt)}
${ownerNotice === void 0 ? "" : `${ownerNotice}
`}`);
}
var WRONG_CODE = "That code isn't for this request, so nothing was saved. Open the link above, click Approve, and paste the code OpenKey shows.";
var NOT_A_CODE = "That isn't an approval code. It has 8 characters, like abcd-2345.";
async function awaitApprovalCode(profile, entry, options, signingKey, input, pasted, created) {
  if (!created && pasted === void 0 && await checkApproval(profile, entry, signingKey) === "approved") return;
  if (!input.interactive) {
    if (pasted === void 0) {
      const ownerNotice = codeOwnerNotice(options, entry);
      options.onApprovalRequest?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt, ...ownerNotice === void 0 ? {} : { ownerNotice } });
      throw codePending(entry, options, created);
    }
    const code = approvalCodeOf(pasted);
    if (code === void 0) throw invalidCode(NOT_A_CODE);
    if (await redeemApprovalCode(profile, entry, signingKey, code) === "approved") return;
    if (await checkApproval(profile, entry, signingKey) === "approved") return;
    throw invalidCode(WRONG_CODE, entry);
  }
  showCodeLine(options, entry);
  for (; ; ) {
    const line = await input.next("Approval code: ");
    if (line === void 0) throw codePending(entry, options, created);
    const code = approvalCodeOf(line);
    if (code === void 0) {
      console.error(NOT_A_CODE);
      continue;
    }
    if (await redeemApprovalCode(profile, entry, signingKey, code) === "approved") return;
    if (await checkApproval(profile, entry, signingKey) === "approved") return;
    console.error(WRONG_CODE);
  }
}
function invalidCode(message, entry) {
  return new CLIError(
    "APPROVAL_CODE_INVALID",
    message,
    ExitCode.USAGE_ERROR,
    entry === void 0 ? void 0 : { approvalUrl: entry.approvalUrl, hint: approvalCodeLine(entry.approvalUrl, entry.requestExpiresAt) }
  );
}
function verifyPendingResult(entry, key) {
  if (!entry.resultRef || !entry.resultEnvelope) throw invalid("No encrypted approval result is available.");
  let seen;
  try {
    const signer = signerFromJwk(key);
    const relay = createECDH2("prime256v1");
    relay.setPrivateKey(Buffer.from(entry.relayPrivateKey, "base64url"));
    const opened = decryptRelayResult(entry.resultEnvelope, entry.requestId, relay);
    seen = opened.delegation;
    if (opened.resultVersion !== 1 || opened.requestId !== entry.requestId || opened.requestDigest !== entry.bodyCid || opened.requesterDid !== entry.request.issuer || opened.targetDid !== entry.request.targetDid || signer.did !== entry.request.issuer || typeof opened.ownerDid !== "string" || typeof opened.delegationExpiresAt !== "string" || !Number.isFinite(Date.parse(opened.delegationExpiresAt)) || new Date(opened.delegationExpiresAt).toISOString() !== opened.delegationExpiresAt || !opened.delegation || typeof opened.delegation !== "object") throw invalid("Encrypted result binding does not match this request.");
    const delegation = opened.delegation;
    const verified = verifyScopedLogin(
      delegation,
      key,
      entry.request.targetDid,
      entry.request.permissions,
      {
        expectedOwner: entry.expectedOwner ?? opened.ownerDid,
        expiry: { durationMs: entry.request.grantLifetimeSeconds * 1e3 },
        exactApproval: true
      }
    );
    if (verified.session.ownerDid.toLowerCase() !== opened.ownerDid.toLowerCase() || verified.session.expiresAt !== opened.delegationExpiresAt) throw invalid("Result owner or expiry differs from its signed delegation.");
    if (!entry.request.renewal) return { delegation, session: verified.session };
    let renewal;
    try {
      renewal = checkApprovalResultBinding(opened, { requestId: entry.requestId, bodyCid: entry.bodyCid, request: entry.request }).renewal;
    } catch {
      throw invalid("The approved renewal doesn't match this request. Sign in again for a new approval.");
    }
    return { delegation, session: verified.session, ...renewal ? { renewal } : {} };
  } catch (error) {
    if (isPermanentRefusal(error) || error instanceof CLIError && error.code === "APPROVAL_RESULT_INVALID") carryRefusedDelegation(error, seen);
    throw error;
  }
}
async function admitApprovedRenewal(host, entry, verified) {
  const { delegation, session, renewal } = verified;
  const header = delegation.delegationHeader;
  const original = {
    delegationHeader: { Authorization: typeof header === "object" && header !== null && "Authorization" in header ? String(header.Authorization) : "" },
    delegationCid: String(delegation.delegationCid),
    verificationMethod: String(delegation.verificationMethod)
  };
  const refused = (message) => {
    const error = invalid(message);
    carryRefusedDelegation(error, delegation);
    return error;
  };
  let signed;
  try {
    signed = await verifyOwnerRenewalLease(original, session.ownerDid, renewal);
  } catch {
    throw refused("This renewal doesn't match the permission you approved, so it wasn't turned on. Sign in again for a new approval.");
  }
  if (Date.parse(signed.originalExpiresAt) - Date.now() < RENEWAL_ADMISSION_LEAD_MS) {
    throw refused("The approved session ends too soon for its renewal to start. Sign in again for a new approval.");
  }
  try {
    await admitOwnerRenewalLease({
      host: new URL(host).origin,
      originalAuthorization: original.delegationHeader.Authorization,
      originalCid: original.delegationCid,
      ownerDid: session.ownerDid,
      agentDid: entry.request.targetDid,
      spaceId: String(delegation.spaceId),
      nodeIdentity: renewal.receipt.nodeIdentity,
      leaseAuthorization: renewal.receipt.leaseAuthorization,
      leaseCid: renewal.receipt.leaseCid,
      leaseExpiresAt: signed.leaseSignedExpiresAt
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === RENEWAL_LEASE_ORIGINAL_EXPIRED) {
      throw new CLIError("AUTH_EXPIRED", "The approved session has expired. No session was saved.", ExitCode.AUTH_REQUIRED);
    }
    if (error instanceof Error && "code" in error && error.code === RENEWAL_RENEWER_CHANGED) {
      throw refused("This renewal names a different TinyCloud node than the one you signed in to, so it wasn't turned on. Sign in again for a new approval.");
    }
    throw Object.assign(new CLIError(
      "NETWORK_ERROR",
      "The TinyCloud node didn't accept this session's renewal. Your approval is saved, so run the same command again.",
      ExitCode.NETWORK_ERROR
    ), { cause: error });
  }
}
function pendingApproval(entry, approvalWait, created = false, profileName) {
  const owner = linkOwner(entry);
  return approvalPendingError(
    { step: approvalWait.step, of: approvalWait.of, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt },
    created,
    owner === void 0 ? void 0 : ownerLinkNotice(profileName, owner)
  );
}
function linkOwner(entry) {
  return entry.expectedOwner;
}
function bodyCutOff(error) {
  return error instanceof TypeError || error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError" || error.code === "ECONNRESET");
}
var RESULT_RETENTION_MS = 6e5;
var EXPIRY_SKEW_MS = 6e4;
function lapsedPastRetention(entry, now) {
  return now >= Date.parse(entry.requestExpiresAt) + RESULT_RETENTION_MS + EXPIRY_SKEW_MS;
}
async function showApprovalLink(options, entry) {
  const owner = linkOwner(entry);
  const ownerNotice = owner === void 0 || options.approvalWait !== void 0 ? void 0 : ownerLinkNotice(options.profileName, owner);
  await options.onApprovalRequest?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt, ...ownerNotice === void 0 ? {} : { ownerNotice } });
  if (!options.onApprovalRequest) {
    console.error(`Approve this request in OpenKey (open the complete link):
${entry.approvalUrl}
The link is valid until ${entry.requestExpiresAt}.
${ownerNotice === void 0 ? "" : `${ownerNotice}
`}`);
  }
  if (!options.noPopup && !options.onApprovalRequest && process.env.TC_AUTH_NO_POPUP !== "1" && process.env.TC_NO_POPUP !== "1") {
    await tryOpenBrowser(entry.approvalUrl);
  }
}
function expiredRequestError(profile, drop) {
  const rerun = safeRerunPhrase();
  if (drop) {
    return new CLIError(
      "APPROVAL_REQUEST_EXPIRED",
      `The previous OpenKey approval link for profile "${profile}" expired before it was approved and has been cleared; the next run makes a new request.`,
      ExitCode.AUTH_REQUIRED,
      { hint: `Run ${rerun} to create a new approval link.` }
    );
  }
  return new CLIError(
    "APPROVAL_REQUEST_EXPIRED",
    `The previous OpenKey approval link for profile "${profile}" passed its expiry and OpenKey could not be reached to confirm whether it was approved.`,
    ExitCode.AUTH_REQUIRED,
    { hint: `Run ${rerun} to check once more or start a new link once OpenKey confirms expiry.` }
  );
}
async function expiredRequest(profile, entry, drop) {
  if (drop) {
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
  }
  return expiredRequestError(profile, drop);
}
async function discoverRefusedAsExpired(entry, response, now) {
  if (response.status !== 400 || entry.resultRef !== void 0 || now < Date.parse(entry.requestExpiresAt)) return false;
  const body = await response.clone().json().catch(() => null);
  return body?.code === "invalid_request" || typeof body?.error === "string" && /expired/i.test(body.error);
}
async function openKeySaysExpired(entry, signingKey) {
  let response;
  try {
    response = await post(entry, "discover", signingKey);
  } catch {
    return false;
  }
  if (response.ok) return false;
  if (await discoverRefusedAsExpired(entry, response, Date.now())) return true;
  const body = await response.clone().json().catch(() => null);
  return typeof body === "object" && body !== null && "code" in body && body.code === "expired_request";
}
async function pauseBetweenAttempts(profile, entry, approvalWait, reached = false, retire) {
  if (!approvalWait) {
    await wait2(2e3);
    return;
  }
  const now = approvalWait.now ?? Date.now;
  const approved = entry.resultRef !== void 0;
  const remaining = approvalLimitMs(approvalWait, approved) - now();
  if (remaining <= 0) {
    if (approved) {
      throw new CLIError(
        "APPROVAL_RESULT_UNAVAILABLE",
        "OpenKey could not fetch this approved result in time. It is saved by reference; retry the command to resume.",
        ExitCode.PENDING
      );
    }
    if (!reached && now() >= Date.parse(entry.requestExpiresAt)) {
      const drop = lapsedPastRetention(entry, now());
      if (drop && retire) {
        await retire(entry, "APPROVAL_REQUEST_EXPIRED", ExitCode.AUTH_REQUIRED, () => expiredRequestError(profile, true));
      }
      throw await expiredRequest(profile, entry, drop);
    }
    throw pendingApproval(entry, approvalWait, false, profile);
  }
  await (approvalWait.sleep ?? ((ms) => wait2(ms)))(Math.min(APPROVAL_POLL_INTERVAL_MS, remaining));
}
function findMatchingPending(entries, criteria) {
  return entries.filter((item) => {
    if (item.commandIntent !== criteria.commandIntent) return false;
    const { resultEncryptionPublicJwk: _, permissions: priorPermissions, ...prior } = item.request;
    const { permissions: nextPermissions, ...next } = criteria.spec;
    if (canonicalJson(prior) !== canonicalJson(next) || item.apiOrigin !== criteria.apiOrigin || item.linkApiOrigin !== criteria.linkApiOrigin || item.openkeyOrigin !== criteria.openkeyOrigin || priorPermissions.length !== nextPermissions.length) return false;
    let owner;
    try {
      owner = item.resultEnvelope ? verifyPendingResult(item, criteria.signingKey).session.ownerDid : item.expectedOwner;
    } catch (error) {
      if (error instanceof CLIError && error.code === "AUTH_EXPIRED") return false;
      throw error;
    }
    if ((item.expectedOwner !== void 0 || criteria.expectedOwner !== void 0) && (!owner || !criteria.expectedOwner || normalizePkhIdentifier(owner) !== normalizePkhIdentifier(criteria.expectedOwner))) return false;
    return priorPermissions.every(({ space, ...permission }, index) => {
      const { space: nextSpace, ...nextPermission } = nextPermissions[index];
      return canonicalJson(permission) === canonicalJson(nextPermission) && (owner ? sameLoginSpace(space, nextSpace, owner) : space === nextSpace);
    });
  });
}
async function classifyDuplicateDiscover(entry, response, nowMs) {
  if (response.status === 202) return { kind: "pending" };
  if (response.ok) {
    const found = await response.json().catch(() => null);
    if (typeof found?.resultRef === "string" && /^[A-Za-z0-9_-]{20,128}$/.test(found.resultRef) && typeof found.expiresAt === "string" && Number.isFinite(Date.parse(found.expiresAt))) {
      return { kind: "approved", resultRef: found.resultRef, expiresAt: found.expiresAt };
    }
    return { kind: "unknown" };
  }
  if (await discoverRefusedAsExpired(entry, response, nowMs)) {
    return { kind: "dead", code: "APPROVAL_REQUEST_EXPIRED", exitCode: ExitCode.AUTH_REQUIRED };
  }
  const body = await response.clone().json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code : "";
  if (code === "expired_request" && body?.status === "denied") {
    return { kind: "dead", code: "APPROVAL_REQUEST_DECLINED", exitCode: ExitCode.PERMISSION_DENIED };
  }
  if (code === "expired_request") {
    return { kind: "dead", code: "APPROVAL_REQUEST_EXPIRED", exitCode: ExitCode.AUTH_REQUIRED };
  }
  if (code === "not_found") {
    return { kind: "dead", code: "APPROVAL_REQUEST_NOT_FOUND", exitCode: ExitCode.AUTH_REQUIRED };
  }
  return { kind: "unknown" };
}
async function acquireApprovalRequestDirect(profile, options, context) {
  const { signingKey, signer, approvalWait, codeHandoff, openkeyOrigin, apiOrigin, linkApiOrigin, spec, matchCriteria } = context;
  const matching = findMatchingPending(await activePending(profile), matchCriteria);
  if (matching.length > 1) throw invalid("Multiple approvals match this command; no result was selected.");
  let entry = matching[0];
  let isNewRequest = entry === void 0;
  const clock = approvalWait?.now ?? Date.now;
  let locallyExpired = false;
  if (entry && !entry.resultRef && !entry.resultEnvelope && clock() >= Date.parse(entry.requestExpiresAt)) {
    locallyExpired = true;
    if (lapsedPastRetention(entry, clock())) {
      if (approvalWait) throw await expiredRequest(profile, entry, true);
      if (await openKeySaysExpired(entry, signingKey)) {
        const staleRequestId = entry.requestId;
        await updatePending(profile, (items) => items.filter((item) => item.requestId !== staleRequestId));
        entry = void 0;
        isNewRequest = true;
        locallyExpired = false;
      }
    }
  }
  const createEntry = async () => {
    await ProfileManager.ensureProfileDir(profile);
    await options.beforeNewApprovalRequest?.();
    const relay = createECDH2("prime256v1");
    relay.generateKeys();
    const request = { ...spec, resultEncryptionPublicJwk: relayPublicJwkOf(relay) };
    const now = Date.now();
    const created = await createApprovalRequest({
      request,
      issuerKey: signer,
      apiOrigin: linkApiOrigin,
      openkeyOrigin,
      now,
      ...options.expectedOwner ? { expiresAt: new Date(now + PINNED_OWNER_LINK_LIFE_MS) } : {}
    });
    const profileKey = await ProfileManager.getKey(profile);
    const fresh = {
      version: 1,
      request,
      requestId: created.id,
      bodyCid: created.bodyCid,
      approvalUrl: created.link,
      requestExpiresAt: created.expiresAt,
      record: created.record,
      apiOrigin,
      linkApiOrigin,
      openkeyOrigin,
      ...profileKey && signerFromJwk(profileKey).did === signer.did ? {} : { signingKey },
      relayPrivateKey: relay.getPrivateKey().toString("base64url"),
      expectedOwner: options.expectedOwner,
      ackId: randomUUID2(),
      ...options.commandIntent === void 0 ? {} : { commandIntent: options.commandIntent },
      ...codeHandoff ? { codeClaim: randomBytes2(32).toString("base64url") } : {}
    };
    await updatePending(profile, (items) => [...items, fresh]);
    return fresh;
  };
  let codeCollected = false;
  if (codeHandoff && !entry?.resultRef && !entry?.resultEnvelope) {
    const input = codeInput(options);
    try {
      const pasted = input.interactive ? void 0 : await input.next();
      if (pasted !== void 0 && !entry) {
        throw new CLIError(
          "APPROVAL_CODE_NO_REQUEST",
          `There is no saved approval request for profile "${profile}" that this code could be for, so nothing was saved. Run the same command without a code first: it prints the approval link.`,
          ExitCode.USAGE_ERROR
        );
      }
      if (!entry) {
        entry = await createEntry();
        isNewRequest = true;
      }
      await awaitApprovalCode(profile, entry, options, signingKey, input, pasted, isNewRequest);
      codeCollected = entry.resultRef !== void 0;
    } finally {
      input.close();
    }
  }
  if (!entry) entry = await createEntry();
  let linkWithheld = false;
  if (!entry.resultRef && !entry.resultEnvelope) {
    if (isNewRequest) {
      await showApprovalLink(options, entry);
    } else {
      linkWithheld = true;
      if (locallyExpired && !options.onApprovalRequest) console.error("Checking the saved request with OpenKey...");
    }
    if (isNewRequest && approvalWait) throw pendingApproval(entry, approvalWait, true, profile);
  }
  if (!entry.resultEnvelope) {
    let answered = false;
    let skipDiscover = codeCollected;
    for (; ; ) {
      if (!skipDiscover) {
        const firstWait = !answered && entry.resultRef === void 0 ? approvalWait : void 0;
        let response;
        try {
          response = await post(entry, "discover", signingKey, firstWait ? firstCheckTimeoutMs(firstWait) : approvalRequestTimeoutMs(approvalWait, entry.resultRef !== void 0));
        } catch (error) {
          if (firstWait && error instanceof Error && error.name === "TimeoutError") {
            throw new CLIError(
              "NETWORK_ERROR",
              `OpenKey did not answer the approval status check within ${Math.round(firstCheckTimeoutMs(firstWait) / 1e3)} seconds. The approval request is saved: run the same command again.`,
              ExitCode.NETWORK_ERROR,
              { hint: "The saved approval request resumes on the next run; no new link is needed." }
            );
          }
          await pauseBetweenAttempts(profile, entry, approvalWait);
          continue;
        }
        answered = true;
        if (response.status === 202) {
          if (linkWithheld) {
            linkWithheld = false;
            await showApprovalLink(options, entry);
          }
          await pauseBetweenAttempts(profile, entry, approvalWait, true);
          continue;
        }
        if (!response.ok && await discoverRefusedAsExpired(entry, response, clock())) {
          throw await expiredRequest(profile, entry, true);
        }
        if (!response.ok) await throwRemoteError(profile, entry, response, "discover");
        let discovered2;
        try {
          discovered2 = await response.json();
        } catch (error) {
          if (!approvalWait || !bodyCutOff(error)) throw error;
          await pauseBetweenAttempts(profile, entry, approvalWait, true);
          continue;
        }
        if (typeof discovered2.resultRef !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(discovered2.resultRef) || typeof discovered2.expiresAt !== "string" || !Number.isFinite(Date.parse(discovered2.expiresAt))) {
          throw invalid("Invalid approval result reference.");
        }
        entry.resultRef = discovered2.resultRef;
        entry.resultExpiresAt = discovered2.expiresAt;
        await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item));
      }
      skipDiscover = false;
      let fetched;
      try {
        fetched = await post(entry, "fetch", signingKey, approvalRequestTimeoutMs(approvalWait, true));
      } catch {
        if (approvalWait) await pauseBetweenAttempts(profile, entry, approvalWait);
        continue;
      }
      if (!fetched.ok) await throwRemoteError(profile, entry, fetched, "fetch");
      let result;
      try {
        result = await fetched.json();
      } catch (error) {
        if (!approvalWait || !bodyCutOff(error)) throw error;
        await pauseBetweenAttempts(profile, entry, approvalWait, true);
        continue;
      }
      if (result.requestId !== entry.requestId || result.bodyCid !== entry.bodyCid || result.resultRef !== entry.resultRef || result.expiresAt !== entry.resultExpiresAt || !result.relay || typeof result.relay !== "object") throw invalid("Result reference does not match this request.");
      entry.resultEnvelope = result.relay;
      break;
    }
  }
  let verified;
  try {
    verified = verifyPendingResult(entry, signingKey);
    if (verified.renewal) await admitApprovedRenewal(options.host, entry, { ...verified, renewal: verified.renewal });
  } catch (error) {
    if (isPermanentRefusal(error)) await forgetApproval(profile, entry);
    throw error;
  }
  if (verified.renewal) renewals.set(verified.delegation, verified.renewal);
  await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item));
  acquisitions.set(verified.delegation, entry);
  if (approvalWait) approvalWaits.set(entry, approvalWait);
  return verified.delegation;
}
async function acquireApprovalRequest(_did, options) {
  const profile = options.profileName;
  if (!profile || !options.jwk || !options.host || !options.permissions?.length) {
    throw new CLIError("APPROVAL_REQUEST_CONTEXT_REQUIRED", "Approval requires a profile, session key, host and permissions.", ExitCode.USAGE_ERROR);
  }
  const signingKey = options.jwk;
  const approvalWait = options.approvalWait;
  const codeHandoff = options.paste === true;
  const signer = signerFromJwk(signingKey);
  const openkeyOrigin = configuredOrigin(options.openkeyHost ?? DEFAULT_OPENKEY_HOST, "OpenKey");
  const apiOrigin = configuredOrigin(options.openkeyApiHost ?? process.env.TC_OPENKEY_API_HOST ?? (openkeyOrigin === DEFAULT_OPENKEY_HOST ? DEFAULT_OPENKEY_DEVICE_API_HOST : openkeyOrigin), "OpenKey API");
  const linkApiOrigin = configuredOrigin(process.env.TC_LINKS_API_ORIGIN ?? DEFAULT_LINKS_API_ORIGIN, "Links API");
  const targetPublicJwk = {
    kty: signingKey.kty,
    crv: signingKey.crv,
    x: signingKey.x
  };
  const spec = {
    issuer: signer.did,
    requestVersion: 1,
    targetDid: signer.did,
    targetPublicJwk,
    nodeOrigin: options.host,
    // `skipPrefix` tells the local SDK not to prefix a path; the signed request is strict and its paths are final.
    permissions: options.permissions.map(({ skipPrefix: _skipPrefix, ...entry2 }) => entry2),
    ...options.reason ? { reason: options.reason } : {},
    grantLifetimeSeconds: grantLifetimeSeconds(options.expiry),
    ...options.renewalLeaseSeconds === void 0 ? {} : {
      renewal: { version: 1, leaseLifetimeSeconds: options.renewalLeaseSeconds },
      ...options.renewalPurpose === void 0 ? {} : { purpose: options.renewalPurpose }
    },
    // `--paste`: the owner's page shows an approval code to paste back here, instead of this command waiting on the link.
    ...codeHandoff ? { resultDelivery: "code" } : {}
  };
  if (options.commandIntent !== void 0 && !/^auth-grant:[0-9a-f]{64}$/.test(options.commandIntent)) {
    throw invalid("Invalid approval command intent.");
  }
  const matchCriteria = {
    spec,
    apiOrigin,
    linkApiOrigin,
    openkeyOrigin,
    expectedOwner: options.expectedOwner,
    commandIntent: options.commandIntent,
    signingKey
  };
  if (options.coordinatePending !== true) {
    return acquireApprovalRequestDirect(profile, options, {
      signingKey,
      signer,
      approvalWait,
      codeHandoff,
      openkeyOrigin,
      apiOrigin,
      linkApiOrigin,
      spec,
      matchCriteria
    });
  }
  const clock = approvalWait?.now ?? Date.now;
  const explicitStartedAt = options.startedAtMs !== void 0;
  const startedAtMs = options.startedAtMs ?? clock();
  const startedAtNs = process.hrtime.bigint();
  const matchHash = approvalMatchHash({
    spec,
    openkeyOrigin,
    apiOrigin,
    linkApiOrigin,
    expectedOwner: options.expectedOwner,
    commandIntent: options.commandIntent
  });
  const assertApprovalProfileLive = async () => {
    try {
      await lstat3(join5(profilePath5(profile), REPLICA_LOGOUT_PENDING_FILE2));
      throw new CLIError(
        "AUTH_REQUIRED",
        `A durable logout started on profile "${profile}" while the approval request was in progress. Nothing was saved.`,
        ExitCode.AUTH_REQUIRED
      );
    } catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
    }
    const current = await readJson(join5(profilePath5(profile), "profile.json")).catch(() => null);
    if (!current || current.authSignedOut === true) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${profile}" was signed out while the approval request was in progress. Nothing was saved.`,
        ExitCode.AUTH_REQUIRED
      );
    }
    const currentKey = await ProfileManager.getKey(profile);
    if (!currentKey || currentKey.x !== targetPublicJwk.x || currentKey.crv !== targetPublicJwk.crv || currentKey.kty !== targetPublicJwk.kty) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${profile}" changed its signing key or signed out while the approval request was in progress. Nothing was saved.`,
        ExitCode.AUTH_REQUIRED
      );
    }
  };
  const checkAlreadySatisfied = async () => {
    if (!options.alreadySatisfied) return false;
    await assertApprovalProfileLive();
    if (!await options.alreadySatisfied()) return false;
    const currentMatching = findMatchingPending(await activePending(profile), matchCriteria);
    if (currentMatching.some((item) => item.resultRef && item.resultEnvelope)) {
      await completeApprovalResult(profile, void 0, {
        coordinatePending: options.coordinatePending === true,
        deadlineMs: approvalWait?.deadlineMs
      }).catch(() => void 0);
    }
    return true;
  };
  const retireEntry = async (targetEntry, code, exitCode, buildError) => {
    await assertApprovalProfileLive();
    const retireLocked = async () => {
      await assertApprovalProfileLive();
      const existing = await lookupApprovalRetirement(profile, {
        matchHash,
        requestId: targetEntry.requestId,
        startedAtMs,
        startedAtNs,
        explicitStartedAt,
        nowMs: clock()
      });
      if (existing.kind === "retired" && existing.record.requestId === targetEntry.requestId) {
        return { kind: "error", error: retirementError(profile, existing.record) };
      }
      if (code === "APPROVAL_REQUEST_NOT_FOUND" || code === "APPROVAL_RESULT_NOT_FOUND") {
        if (await checkAlreadySatisfied()) return { kind: "satisfied" };
      }
      await updatePending(profile, (items) => items.filter((item) => item.requestId !== targetEntry.requestId), assertApprovalProfileLive);
      await recordApprovalRetirement(profile, {
        matchHash,
        requestId: targetEntry.requestId,
        completedAtMs: clock(),
        code,
        exitCode
      }, clock());
      return { kind: "error", error: buildError() };
    };
    let outcome;
    try {
      outcome = await withApprovalMatchLock(profile, matchHash, retireLocked, {
        deadlineMs: approvalWait ? Math.max(approvalLimitMs(approvalWait, false), clock() + RETIRE_PERSIST_GRACE_MS) : void 0,
        now: clock,
        sleep: approvalWait?.sleep,
        assertLive: assertApprovalProfileLive
      });
    } catch (error) {
      if (error instanceof CoordLockTimeoutError) throw buildError();
      throw error;
    }
    if (outcome.kind === "satisfied") throw new ApprovalAlreadySatisfiedError();
    throw outcome.error;
  };
  const createEntry = async () => {
    await assertApprovalProfileLive();
    await ProfileManager.ensureProfileDir(profile);
    await options.beforeNewApprovalRequest?.();
    await assertApprovalProfileLive();
    const relay = createECDH2("prime256v1");
    relay.generateKeys();
    const request = { ...spec, resultEncryptionPublicJwk: relayPublicJwkOf(relay) };
    const now = Date.now();
    const created = await createApprovalRequest({
      request,
      issuerKey: signer,
      apiOrigin: linkApiOrigin,
      openkeyOrigin,
      now,
      ...options.expectedOwner ? { expiresAt: new Date(now + PINNED_OWNER_LINK_LIFE_MS) } : {}
    });
    await assertApprovalProfileLive();
    const fresh = {
      version: 1,
      request,
      requestId: created.id,
      bodyCid: created.bodyCid,
      approvalUrl: created.link,
      requestExpiresAt: created.expiresAt,
      record: created.record,
      apiOrigin,
      linkApiOrigin,
      openkeyOrigin,
      relayPrivateKey: relay.getPrivateKey().toString("base64url"),
      expectedOwner: options.expectedOwner,
      ackId: randomUUID2(),
      ...options.commandIntent === void 0 ? {} : { commandIntent: options.commandIntent },
      ...codeHandoff ? { codeClaim: randomBytes2(32).toString("base64url") } : {}
    };
    await updatePending(profile, (items) => [...items, fresh], assertApprovalProfileLive);
    return fresh;
  };
  let entry;
  let siblingEntries = [];
  let isNewRequest = false;
  let locallyExpired = false;
  let alreadyVerifiedLive = false;
  const attachOrCreate = async () => {
    await assertApprovalProfileLive();
    if (await checkAlreadySatisfied()) return { kind: "satisfied" };
    const retired = await lookupApprovalRetirement(profile, {
      matchHash,
      startedAtMs,
      startedAtNs,
      explicitStartedAt,
      nowMs: clock()
    });
    if (retired.kind === "retired") return { kind: "retired", record: retired.record };
    if (retired.kind === "stale") await evictApprovalRetirement(profile, matchHash, clock());
    const pending = await pendingSnapshot(profile);
    const now = clock();
    const expired = findMatchingPending(pending.filter((item) => isUncommittedResultExpired(item, now)), matchCriteria);
    if (expired.length) {
      const record = {
        matchHash,
        requestId: expired[0].requestId,
        completedAtMs: now,
        code: "APPROVAL_REQUEST_EXPIRED",
        exitCode: ExitCode.AUTH_REQUIRED
      };
      await recordApprovalRetirement(profile, record, now);
      await updatePending(profile, (items) => items.filter((item) => !expired.some((result) => result.requestId === item.requestId)), assertApprovalProfileLive);
      return { kind: "retired", record };
    }
    const matching = findMatchingPending(pending.filter((item) => isPendingEntryActive(item, now)), matchCriteria);
    if (matching.length > 1) {
      if (options.commandIntent !== void 0) {
        throw invalid("Multiple approvals match this command; no result was selected.");
      }
      const withResult = matching.find((item) => item.resultEnvelope !== void 0) ?? matching.find((item) => item.resultRef !== void 0);
      if (withResult) {
        return {
          kind: "attached",
          entry: withResult,
          siblingEntries: matching.filter((item) => item.requestId !== withResult.requestId),
          isNewRequest: false,
          locallyExpired: false,
          alreadyVerifiedLive: false
        };
      }
      const livePending = [];
      const unknownPending = [];
      const deadIds = /* @__PURE__ */ new Set();
      let deadTerminal;
      let approvedEntry;
      const probeTimeout = approvalWait ? firstCheckTimeoutMs(approvalWait) : 1e4;
      for (const candidate of matching) {
        await assertApprovalProfileLive();
        let response;
        try {
          response = await post(candidate, "discover", signingKey, probeTimeout);
        } catch {
          unknownPending.push(candidate);
          continue;
        }
        const status = await classifyDuplicateDiscover(candidate, response, clock());
        if (status.kind === "approved") {
          candidate.resultRef = status.resultRef;
          candidate.resultExpiresAt = status.expiresAt;
          approvedEntry = candidate;
          break;
        }
        if (status.kind === "pending") {
          livePending.push(candidate);
        } else if (status.kind === "dead") {
          deadIds.add(candidate.requestId);
          if (!deadTerminal || status.code === "APPROVAL_REQUEST_DECLINED") {
            deadTerminal = { requestId: candidate.requestId, code: status.code, exitCode: status.exitCode };
          }
        } else {
          unknownPending.push(candidate);
        }
      }
      if (deadIds.size > 0 || approvedEntry !== void 0) {
        await updatePending(profile, (items) => items.filter((item) => !deadIds.has(item.requestId)).map((item) => approvedEntry && item.requestId === approvedEntry.requestId ? approvedEntry : item), assertApprovalProfileLive);
      }
      if (approvedEntry) {
        return {
          kind: "attached",
          entry: approvedEntry,
          siblingEntries: matching.filter((item) => item.requestId !== approvedEntry.requestId && !deadIds.has(item.requestId)),
          isNewRequest: false,
          locallyExpired: false,
          alreadyVerifiedLive: false
        };
      }
      if (livePending.length > 0) {
        return {
          kind: "attached",
          entry: livePending[0],
          siblingEntries: [...livePending.slice(1), ...unknownPending],
          isNewRequest: false,
          locallyExpired: false,
          alreadyVerifiedLive: true
        };
      }
      if (unknownPending.length > 0) {
        return {
          kind: "attached",
          entry: unknownPending[0],
          siblingEntries: unknownPending.slice(1),
          isNewRequest: false,
          locallyExpired: false,
          alreadyVerifiedLive: false
        };
      }
      if (deadTerminal) {
        const record = {
          matchHash,
          requestId: deadTerminal.requestId,
          completedAtMs: clock(),
          code: deadTerminal.code,
          exitCode: deadTerminal.exitCode
        };
        await recordApprovalRetirement(profile, record, clock());
        return { kind: "retired", record };
      }
    }
    let current = matching[0];
    let currentLocallyExpired = false;
    if (current && !current.resultRef && !current.resultEnvelope && clock() >= Date.parse(current.requestExpiresAt)) {
      currentLocallyExpired = true;
      if (lapsedPastRetention(current, clock())) {
        if (approvalWait) {
          const expiredId = current.requestId;
          await updatePending(profile, (items) => items.filter((item) => item.requestId !== expiredId), assertApprovalProfileLive);
          const record = {
            matchHash,
            requestId: expiredId,
            completedAtMs: clock(),
            code: "APPROVAL_REQUEST_EXPIRED",
            exitCode: ExitCode.AUTH_REQUIRED
          };
          await recordApprovalRetirement(profile, record, clock());
          return { kind: "retired", record };
        }
        if (await openKeySaysExpired(current, signingKey)) {
          const staleRequestId = current.requestId;
          await updatePending(profile, (items) => items.filter((item) => item.requestId !== staleRequestId), assertApprovalProfileLive);
          current = void 0;
          currentLocallyExpired = false;
        }
      }
    }
    if (current) {
      return {
        kind: "attached",
        entry: current,
        siblingEntries: [],
        isNewRequest: false,
        locallyExpired: currentLocallyExpired,
        alreadyVerifiedLive: false
      };
    }
    if (codeHandoff) {
      return { kind: "needs_code_create" };
    }
    const fresh = await createEntry();
    return {
      kind: "attached",
      entry: fresh,
      siblingEntries: [],
      isNewRequest: true,
      locallyExpired: false,
      alreadyVerifiedLive: false
    };
  };
  let phase1;
  try {
    phase1 = await withApprovalMatchLock(profile, matchHash, attachOrCreate, {
      deadlineMs: approvalWait?.deadlineMs,
      now: clock,
      sleep: approvalWait?.sleep,
      assertLive: assertApprovalProfileLive
    });
  } catch (error) {
    if (!(error instanceof CoordLockTimeoutError)) throw error;
    await assertApprovalProfileLive();
    if (await checkAlreadySatisfied()) throw new ApprovalAlreadySatisfiedError();
    const retired = await lookupApprovalRetirement(profile, {
      matchHash,
      startedAtMs,
      startedAtNs,
      explicitStartedAt,
      nowMs: clock()
    });
    if (retired.kind === "retired") throw retirementError(profile, retired.record);
    const appeared = findMatchingPending(await activePending(profile), matchCriteria);
    if (appeared.length === 0) {
      throw new CLIError(
        "NETWORK_ERROR",
        "Timed out waiting for another TinyCloud process to create the approval link. Retry the command.",
        ExitCode.NETWORK_ERROR
      );
    }
    phase1 = {
      kind: "attached",
      entry: appeared[0],
      siblingEntries: appeared.slice(1),
      isNewRequest: false,
      locallyExpired: false,
      alreadyVerifiedLive: false
    };
  }
  if (phase1.kind === "satisfied") throw new ApprovalAlreadySatisfiedError();
  if (phase1.kind === "retired") throw retirementError(profile, phase1.record);
  if (phase1.kind === "attached") {
    entry = phase1.entry;
    siblingEntries = phase1.siblingEntries;
    isNewRequest = phase1.isNewRequest;
    locallyExpired = phase1.locallyExpired;
    alreadyVerifiedLive = phase1.alreadyVerifiedLive;
  }
  let codeCollected = false;
  if (codeHandoff && !entry?.resultRef && !entry?.resultEnvelope) {
    const input = codeInput(options);
    try {
      const pasted = input.interactive ? void 0 : await input.next();
      if (pasted !== void 0 && !entry) {
        throw new CLIError(
          "APPROVAL_CODE_NO_REQUEST",
          `There is no saved approval request for profile "${profile}" that this code could be for, so nothing was saved. Run the same command without a code first: it prints the approval link.`,
          ExitCode.USAGE_ERROR
        );
      }
      if (!entry) {
        entry = await withApprovalMatchLock(profile, matchHash, async () => {
          const existing = findMatchingPending(await activePending(profile), matchCriteria)[0];
          if (existing) {
            isNewRequest = false;
            return existing;
          }
          isNewRequest = true;
          return createEntry();
        }, { deadlineMs: approvalWait?.deadlineMs, now: clock, sleep: approvalWait?.sleep, assertLive: assertApprovalProfileLive });
      }
      await awaitApprovalCode(profile, entry, options, signingKey, input, pasted, isNewRequest);
      codeCollected = entry.resultRef !== void 0;
    } finally {
      input.close();
    }
  }
  if (!entry) {
    entry = await withApprovalMatchLock(profile, matchHash, async () => {
      const existing = findMatchingPending(await activePending(profile), matchCriteria)[0];
      if (existing) {
        isNewRequest = false;
        return existing;
      }
      isNewRequest = true;
      return createEntry();
    }, { deadlineMs: approvalWait?.deadlineMs, now: clock, sleep: approvalWait?.sleep, assertLive: assertApprovalProfileLive });
  }
  let linkWithheld = false;
  if (!entry.resultRef && !entry.resultEnvelope) {
    if (isNewRequest) {
      await showApprovalLink(options, entry);
    } else if (alreadyVerifiedLive) {
      await showApprovalLink(options, entry);
    } else {
      linkWithheld = true;
      if (locallyExpired && !options.onApprovalRequest) console.error("Checking the saved request with OpenKey...");
    }
    if (isNewRequest && approvalWait) throw pendingApproval(entry, approvalWait, true, profile);
  }
  if (!entry.resultEnvelope && !codeCollected) {
    let answered = alreadyVerifiedLive;
    const hadResultRefAtStart = entry.resultRef !== void 0;
    for (; ; ) {
      await assertApprovalProfileLive();
      const currentEntries = await activePending(profile);
      const liveEntry = currentEntries.find((item) => item.requestId === entry.requestId);
      if (!liveEntry) {
        await assertApprovalProfileLive();
        const retired = await lookupApprovalRetirement(profile, {
          matchHash,
          requestId: entry.requestId,
          startedAtMs,
          startedAtNs,
          explicitStartedAt,
          nowMs: clock()
        });
        if (retired.kind === "retired") throw retirementError(profile, retired.record);
        if (await checkAlreadySatisfied()) throw new ApprovalAlreadySatisfiedError();
        const recheck = await withApprovalMatchLock(profile, matchHash, async () => {
          await assertApprovalProfileLive();
          const ret = await lookupApprovalRetirement(profile, {
            matchHash,
            requestId: entry.requestId,
            startedAtMs,
            startedAtNs,
            explicitStartedAt,
            nowMs: clock()
          });
          if (ret.kind === "retired") return { kind: "retired", record: ret.record };
          if (await checkAlreadySatisfied()) return { kind: "satisfied" };
          return { kind: "missing" };
        }, {
          deadlineMs: approvalWait ? Math.max(approvalLimitMs(approvalWait, false), clock() + RETIRE_PERSIST_GRACE_MS) : void 0,
          now: clock,
          sleep: approvalWait?.sleep,
          assertLive: assertApprovalProfileLive
        }).catch((error) => {
          if (error instanceof CoordLockTimeoutError) return { kind: "missing" };
          throw error;
        });
        if (recheck.kind === "retired") throw retirementError(profile, recheck.record);
        if (recheck.kind === "satisfied") throw new ApprovalAlreadySatisfiedError();
      } else if (liveEntry.resultEnvelope !== void 0 || !hadResultRefAtStart && liveEntry.resultRef !== void 0) {
        entry = liveEntry;
        break;
      }
      if (alreadyVerifiedLive) {
        alreadyVerifiedLive = false;
        await pauseBetweenAttempts(profile, entry, approvalWait, true, retireEntry);
        await assertApprovalProfileLive();
        continue;
      }
      const firstWait = !answered && entry.resultRef === void 0 ? approvalWait : void 0;
      let response;
      try {
        response = await post(entry, "discover", signingKey, firstWait ? firstCheckTimeoutMs(firstWait) : approvalRequestTimeoutMs(approvalWait, entry.resultRef !== void 0));
      } catch (error) {
        if (firstWait && error instanceof Error && error.name === "TimeoutError") {
          throw new CLIError(
            "NETWORK_ERROR",
            `OpenKey did not answer the approval status check within ${Math.round(firstCheckTimeoutMs(firstWait) / 1e3)} seconds. The approval request is saved: run the same command again.`,
            ExitCode.NETWORK_ERROR,
            { hint: "The saved approval request resumes on the next run; no new link is needed." }
          );
        }
        await pauseBetweenAttempts(profile, entry, approvalWait, false, retireEntry);
        continue;
      }
      answered = true;
      if (response.status === 202) {
        await assertApprovalProfileLive();
        let approvedSibling;
        for (const sibling of siblingEntries) {
          let sibResp;
          try {
            sibResp = await post(sibling, "discover", signingKey, approvalRequestTimeoutMs(approvalWait, false));
          } catch {
            continue;
          }
          const sibStatus = await classifyDuplicateDiscover(sibling, sibResp, clock());
          if (sibStatus.kind === "approved") {
            sibling.resultRef = sibStatus.resultRef;
            sibling.resultExpiresAt = sibStatus.expiresAt;
            approvedSibling = sibling;
            break;
          }
        }
        if (approvedSibling) {
          entry = approvedSibling;
          break;
        }
        if (linkWithheld) {
          linkWithheld = false;
          await showApprovalLink(options, entry);
        }
        await pauseBetweenAttempts(profile, entry, approvalWait, true, retireEntry);
        await assertApprovalProfileLive();
        continue;
      }
      if (!response.ok && await discoverRefusedAsExpired(entry, response, clock())) {
        await retireEntry(entry, "APPROVAL_REQUEST_EXPIRED", ExitCode.AUTH_REQUIRED, () => expiredRequestError(profile, true));
      }
      if (!response.ok) await throwRemoteError(profile, entry, response, "discover", retireEntry, checkAlreadySatisfied);
      let discovered2;
      try {
        discovered2 = await response.json();
      } catch (error) {
        if (!approvalWait || !bodyCutOff(error)) throw error;
        await pauseBetweenAttempts(profile, entry, approvalWait, true, retireEntry);
        continue;
      }
      if (typeof discovered2.resultRef !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(discovered2.resultRef) || typeof discovered2.expiresAt !== "string" || !Number.isFinite(Date.parse(discovered2.expiresAt))) {
        throw invalid("Invalid approval result reference.");
      }
      entry.resultRef = discovered2.resultRef;
      entry.resultExpiresAt = discovered2.expiresAt;
      break;
    }
  }
  const collectLocked = async () => {
    await assertApprovalProfileLive();
    if (await checkAlreadySatisfied()) return { kind: "satisfied" };
    const diskEntries = await activePending(profile);
    const diskEntry = diskEntries.find((item) => item.requestId === entry.requestId);
    if (!diskEntry) {
      const retired = await lookupApprovalRetirement(profile, {
        matchHash,
        requestId: entry.requestId,
        startedAtMs,
        startedAtNs,
        explicitStartedAt,
        nowMs: clock()
      });
      if (retired.kind === "retired") throw retirementError(profile, retired.record);
      if (await checkAlreadySatisfied()) return { kind: "satisfied" };
    } else {
      if (diskEntry.resultEnvelope !== void 0) {
        entry = diskEntry;
      } else if (diskEntry.resultRef !== void 0 && entry.resultRef === void 0) {
        entry = diskEntry;
      } else if (entry.resultRef !== void 0 && diskEntry.resultRef === void 0) {
        await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item), assertApprovalProfileLive);
      }
    }
    const retireInLock = async (targetEntry, code, exitCode, buildError) => {
      await assertApprovalProfileLive();
      if (code === "APPROVAL_REQUEST_NOT_FOUND" || code === "APPROVAL_RESULT_NOT_FOUND") {
        if (await checkAlreadySatisfied()) throw new ApprovalAlreadySatisfiedError();
      }
      await updatePending(profile, (items) => items.filter((item) => item.requestId !== targetEntry.requestId), assertApprovalProfileLive);
      await recordApprovalRetirement(profile, {
        matchHash,
        requestId: targetEntry.requestId,
        completedAtMs: clock(),
        code,
        exitCode
      }, clock());
      throw buildError();
    };
    if (!entry.resultEnvelope) {
      for (; ; ) {
        await assertApprovalProfileLive();
        if (await checkAlreadySatisfied()) return { kind: "satisfied" };
        let fetched;
        try {
          fetched = await post(entry, "fetch", signingKey, approvalRequestTimeoutMs(approvalWait, true));
        } catch {
          if (approvalWait) await pauseBetweenAttempts(profile, entry, approvalWait, false, retireInLock);
          continue;
        }
        if (!fetched.ok) await throwRemoteError(profile, entry, fetched, "fetch", retireInLock, checkAlreadySatisfied);
        let result;
        try {
          result = await fetched.json();
        } catch (error) {
          if (!approvalWait || !bodyCutOff(error)) throw error;
          await pauseBetweenAttempts(profile, entry, approvalWait, true, retireInLock);
          continue;
        }
        if (result.requestId !== entry.requestId || result.bodyCid !== entry.bodyCid || result.resultRef !== entry.resultRef || result.expiresAt !== entry.resultExpiresAt || !result.relay || typeof result.relay !== "object") throw invalid("Result reference does not match this request.");
        entry.resultEnvelope = result.relay;
        break;
      }
    }
    let verified;
    try {
      verified = verifyPendingResult(entry, signingKey);
      if (verified.renewal) await admitApprovedRenewal(options.host, entry, { ...verified, renewal: verified.renewal });
    } catch (error) {
      if (isPermanentRefusal(error)) await forgetApproval(profile, entry);
      throw error;
    }
    await assertApprovalProfileLive();
    if (verified.renewal) renewals.set(verified.delegation, verified.renewal);
    await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item), assertApprovalProfileLive);
    acquisitions.set(verified.delegation, entry);
    if (approvalWait) approvalWaits.set(entry, approvalWait);
    if (options.onApprovalCollected) {
      await options.onApprovalCollected(verified.delegation);
    }
    return { kind: "delegation", delegation: verified.delegation };
  };
  let phase3;
  try {
    phase3 = await withApprovalMatchLock(profile, matchHash, collectLocked, {
      deadlineMs: approvalWait ? approvalLimitMs(approvalWait, true) : void 0,
      now: clock,
      sleep: approvalWait?.sleep,
      assertLive: assertApprovalProfileLive
    });
  } catch (error) {
    if (!(error instanceof CoordLockTimeoutError)) throw error;
    await assertApprovalProfileLive();
    if (await checkAlreadySatisfied()) throw new ApprovalAlreadySatisfiedError();
    throw new CLIError(
      "APPROVAL_RESULT_UNAVAILABLE",
      "OpenKey could not fetch this approved result in time. It is saved by reference; retry the command to resume.",
      ExitCode.PENDING
    );
  }
  if (phase3.kind === "satisfied") throw new ApprovalAlreadySatisfiedError();
  return phase3.delegation;
}
async function completeApprovalResult(profile, delegation, options) {
  if (delegation) await dropCommittedDelegation(profile, delegation);
  const acquired = delegation ? acquisitions.get(delegation) : void 0;
  const coordinated = options?.coordinatePending === true;
  const deadlineMs = coordinated && Number.isFinite(options.deadlineMs) ? options.deadlineMs : Date.now() + PENDING_LOCK_TIMEOUT_MS;
  const entries = acquired ? [acquired] : coordinated ? (await pendingSnapshot(profile)).filter((item) => isPendingEntryActive(item, Date.now())) : await activePending(profile);
  for (const entry of entries) {
    if (!acquired && entry.commandIntent !== void 0) continue;
    if (!entry.resultRef || !entry.resultEnvelope) continue;
    if (!coordinated) {
      await acknowledge(entry);
      continue;
    }
    const resultHash = createHash4("sha256").update(entry.requestId).digest("hex");
    try {
      await withApprovalMatchLock(profile, resultHash, () => acknowledge(entry), { ack: true, deadlineMs });
    } catch (error) {
      if (!(error instanceof CoordLockTimeoutError)) throw error;
      throw new CLIError("APPROVAL_ACK_PENDING", "Timed out waiting for another approval ACK. Retry this command.", ExitCode.PENDING);
    }
  }
  async function acknowledge(entry) {
    let saved = false;
    let expired = false;
    let alreadyDone = false;
    let ackKey;
    await ProfileManager.withLock(profile, async () => {
      const pendingItems = await readJson(join5(profilePath5(profile), STATE_FILE)) ?? [];
      const currentPending = pendingItems.find((item) => item.requestId === entry.requestId);
      if (currentPending?.acknowledged) {
        entry.acknowledged = true;
        alreadyDone = true;
        return;
      }
      const key = await ProfileManager.getKey(profile);
      if (!key || signerFromJwk(key).did !== entry.request.targetDid) return;
      let verified;
      try {
        verified = verifyPendingResult(entry, key);
      } catch (error) {
        if (!(error instanceof CLIError) || error.code !== "AUTH_EXPIRED") throw error;
        await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
        expired = true;
        return;
      }
      const { delegation: verifiedDelegation, session: verifiedSession } = verified;
      const current = await ProfileManager.getProfile(profile);
      if (current.ownerDid?.toLowerCase() !== verifiedSession.ownerDid.toLowerCase()) return;
      const session = await ProfileManager.getSession(profile);
      if (session && session.delegationCid === verifiedDelegation.delegationCid && session.signature === verifiedDelegation.signature && session.siwe === verifiedDelegation.siwe) {
        await syncAuthCredentialFiles(profilePath5(profile));
        await ProfileManager.setProfileDurable(profile, current);
        saved = true;
      } else {
        const grants = await loadAdditionalDelegations(profile);
        const stored = grants.find((item) => item.delegation.cid === verifiedDelegation.delegationCid && item.delegation.siweProof?.siwe === verifiedDelegation.siwe && item.delegation.siweProof?.signature === verifiedDelegation.signature);
        if (stored) {
          const file = await open3(additionalDelegationsPath(profile), "r");
          try {
            await file.sync();
          } finally {
            await file.close();
          }
          const directory = await open3(profilePath5(profile), "r");
          try {
            await directory.sync();
          } finally {
            await directory.close();
          }
          saved = true;
        }
      }
      if (entry.commandIntent !== void 0) {
        if (!entry.command) throw invalid("The command result has not been durably saved; no ACK was sent.");
        await verifyApprovalCommand(
          profile,
          entry,
          entry.command.request,
          entry.command.result,
          { delegation: verifiedDelegation, session: verifiedSession }
        );
        await syncCommandFiles(profile, entry.command.result);
        saved = true;
      }
      if (saved && !currentPending) {
        alreadyDone = true;
        return;
      }
      if (saved) {
        entry.committed = true;
        ackKey = key;
        delete entry.signingKey;
        await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item));
      }
    }, { requireProfile: true, timeoutMs: PENDING_LOCK_TIMEOUT_MS });
    if (expired || alreadyDone) return;
    if (!saved || !ackKey) {
      if (acquired) throw invalid("Approval has not been durably saved; no ACK was sent.");
      return;
    }
    if (entry.acknowledged) return;
    let response;
    try {
      response = await post(entry, "ack", ackKey, approvalRequestTimeoutMs(approvalWaits.get(entry), true));
    } catch {
      throw new CLIError("APPROVAL_ACK_PENDING", "Approval is saved; ACK outcome is unknown. Retry this command to acknowledge the same result.", ExitCode.PENDING);
    }
    const result = await response.json().catch(() => null);
    const terminal = !response.ok && ["expired_result", "not_found", "acknowledged"].includes(result?.code ?? "");
    if (!terminal && (!response.ok || result?.ackId !== entry.ackId || result?.status !== "acknowledged")) {
      throw new CLIError("APPROVAL_ACK_PENDING", `Approval is saved; ACK is pending (HTTP ${response.status}). Retry this command.`, ExitCode.PENDING);
    }
    await updatePending(profile, (items) => entry.command ? items.map((item) => item.requestId === entry.requestId ? { ...entry, acknowledged: true } : item) : items.filter((item) => item.requestId !== entry.requestId));
  }
}

// src/auth/browser-auth.ts
async function startAuthFlow(did, options = {}) {
  assertNoCaveatLimits(options.permissions);
  if (options.paste && options.renewalLeaseSeconds === void 0) {
    return pasteFlow(did, options);
  }
  return acquireApprovalRequest(did, options);
}
function buildAuthUrl(did, options = {}) {
  assertNoCaveatLimits(options.permissions);
  const params = new URLSearchParams();
  params.set("did", did);
  if (options.callback) {
    params.set("callback", options.callback);
  }
  if (options.jwk) {
    const jwkB64 = Buffer.from(
      JSON.stringify(publicJwk2(options.jwk))
    ).toString("base64url");
    params.set("jwk", jwkB64);
  }
  if (options.host) {
    params.set("host", options.host);
  }
  const reason = typeof options.reason === "string" ? options.reason.trim() : "";
  if (options.permissions?.length) {
    params.set(
      "permissions",
      Buffer.from(JSON.stringify({
        permissions: options.permissions,
        ...reason ? { reason } : {}
      })).toString("base64url")
    );
  }
  if (reason) {
    params.set("reason", reason);
  }
  if (options.expiry !== void 0) {
    params.set("expiry", String(options.expiry));
  }
  if (options.expiryChangeable === true) {
    params.set("expiryChangeable", "true");
  }
  params.set("protocolVersion", "1");
  const base = options.openkeyHost ?? DEFAULT_OPENKEY_HOST;
  return `${base}/delegate?${params.toString()}`;
}
function validateDelegationCallbackPayload(value) {
  if (!value || typeof value !== "object") return "expected an object";
  const v = value;
  if (!v.delegationHeader || typeof v.delegationHeader !== "object") {
    return "delegationHeader must be an object";
  }
  const auth = v.delegationHeader.Authorization;
  if (typeof auth !== "string" || !auth) {
    return "delegationHeader.Authorization must be a non-empty string";
  }
  if (typeof v.delegationCid !== "string" || !v.delegationCid) {
    return "delegationCid must be a non-empty string";
  }
  if (typeof v.spaceId !== "string" || !v.spaceId) {
    return "spaceId must be a non-empty string";
  }
  if (v.permissions !== void 0) {
    if (!Array.isArray(v.permissions)) {
      return "permissions, when present, must be an array";
    }
    for (let i = 0; i < v.permissions.length; i++) {
      const entry = v.permissions[i];
      if (!entry || typeof entry !== "object") {
        return `permissions[${i}] must be an object`;
      }
      const e = entry;
      if (typeof e.service !== "string" || !e.service) {
        return `permissions[${i}].service must be a non-empty string`;
      }
      if (typeof e.space !== "string") {
        return `permissions[${i}].space must be a string`;
      }
      if (typeof e.path !== "string") {
        return `permissions[${i}].path must be a string`;
      }
      if (!Array.isArray(e.actions) || e.actions.some((a) => typeof a !== "string" || !a)) {
        return `permissions[${i}].actions must be a non-empty string[]`;
      }
    }
  }
  return null;
}
function assertBoundToKey(parsed, did, localJwk) {
  const delegation = parsed;
  const jwk = delegation?.jwk;
  if (typeof delegation?.verificationMethod !== "string" || delegation.verificationMethod.split("#")[0] !== did.split("#")[0] || !jwk || typeof jwk !== "object" || Array.isArray(jwk) || jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string" || jwk.x !== localJwk.x || "d" in jwk) {
    throw new Error("Delegation is bound to a different CLI key.");
  }
}
async function delegationFromInput(input, did, options) {
  const trimmed = input.trim();
  let parsed;
  const shortCode = approvalCodeOf(trimmed);
  if (shortCode !== void 0) {
    if (!options.jwk) throw new Error("A CLI session key is required to retrieve a delegation.");
    const localJwk = publicJwk2(options.jwk);
    const saved = options.profileName === void 0 ? void 0 : await pendingDelegationFor(options.profileName, shortCode);
    if (saved !== void 0) {
      try {
        assertBoundToKey(saved, did, localJwk);
      } catch (error) {
        await dropPendingDelegationFor(options.profileName, shortCode);
        throw error;
      }
      return saved;
    }
    const apiHost = process.env.TC_OPENKEY_API_HOST ?? options.openkeyApiHost ?? (options.openkeyHost && options.openkeyHost !== DEFAULT_OPENKEY_HOST ? options.openkeyHost : DEFAULT_OPENKEY_DEVICE_API_HOST);
    const response = await fetch(`${apiHost.replace(/\/$/, "")}/api/delegation-codes/${shortCode}`, {
      redirect: "error"
    });
    if (!response.ok) {
      throw Object.assign(new Error(response.status === 404 ? "Delegation code not found or expired. A short code works only once and OpenKey no longer has this one (it was already used, it expired, or the CLI refused it). Approve again in OpenKey to get a new code." : `Could not retrieve delegation code (HTTP ${response.status}).`), { status: response.status });
    }
    const result = await response.json();
    parsed = result.delegation;
    assertBoundToKey(parsed, did, localJwk);
    if (options.profileName !== void 0 && validateDelegationCallbackPayload(parsed) === null) {
      const stored = await ProfileManager.getKey(options.profileName);
      if (stored?.x === localJwk.x) await savePendingDelegation(options.profileName, shortCode, parsed);
      else console.error("Note: this sign-in's key is not saved until the login commits, so an interrupted sign-in cannot be resumed; if this one is interrupted, approve again in OpenKey.");
    }
  } else {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      try {
        parsed = JSON.parse(Buffer.from(trimmed, "base64").toString("utf-8"));
      } catch {
        throw new Error("Invalid delegation code. Expected JSON, base64-encoded JSON, or XXXX-XXXX.");
      }
    }
  }
  const invalid2 = validateDelegationCallbackPayload(parsed);
  if (invalid2) throw new Error(`Invalid delegation code: ${invalid2}`);
  return parsed;
}
async function pasteFlow(did, options = {}) {
  const authUrl = buildAuthUrl(did, options);
  console.error(`
Open this URL in a browser to authenticate:
`);
  console.error(`  ${authUrl}
`);
  if (options.expectedOwner !== void 0) console.error(`${ownerLinkNotice(options.profileName, options.expectedOwner)}
`);
  const rl = createInterface2({
    input: process.stdin,
    output: process.stderr
  });
  return new Promise((resolve, reject) => {
    let answered = false;
    rl.on("line", (input) => {
      if (answered || input.trim() === "") return;
      answered = true;
      rl.close();
      void delegationFromInput(input, did, options).then(resolve, reject);
    });
    rl.on("close", () => {
      if (answered) return;
      answered = true;
      reject(new CLIError(
        "PASTE_CODE_MISSING",
        `Stdin ended before a delegation code was pasted; no session was saved. Approve at ${authUrl} and pass the returned code on stdin.`,
        ExitCode.AUTH_REQUIRED,
        {
          approvalUrl: authUrl,
          hint: `Open ${authUrl}, approve, then pass the code on stdin followed by a newline.`
        }
      ));
    });
    rl.on("SIGINT", () => {
      if (answered) return;
      answered = true;
      rl.close();
      reject(loginCancelled());
    });
    rl.setPrompt("Enter short code or paste full delegation code: ");
    rl.prompt();
  });
}
function loginCancelled() {
  return new CLIError("CANCELLED", "Interrupted: tc auth login stopped before approval. No session was saved.", ExitCode.CANCELLED);
}

export {
  startAuthFlow,
  buildAuthUrl,
  validateDelegationCallbackPayload,
  delegationFromInput,
  assertNotLocalOwner,
  readProfileSnapshot,
  assertSessionReplaceable,
  commitLogin,
  openKeyPrimaryFlag,
  withOwnerKeyPrimary,
  warnIfNotPrimaryKey,
  announceFirstOwner,
  ownerLoginPermissions,
  refusing,
  resolveDeviceApiHost,
  relayPublicJwkOf,
  decryptRelayResult,
  acquireDeviceDelegation,
  loginWithDeviceAuthorization,
  ApprovalAlreadySatisfiedError,
  trackApprovalResult,
  approvalRenewalOf,
  approvalRenewalChoiceOf,
  approvalResultNeedsAck,
  approvalCommandIntent,
  recoverApprovalCommand,
  commitApprovalCommand,
  configuredOrigin,
  grantLifetimeSeconds,
  pendingApprovalKey,
  pendingRotationKey,
  pendingCodeSignIn,
  approvalPendingFor,
  dropStaleCodeRequestKeys,
  dropRefusedApproval,
  dropApprovalsHoldingKey,
  approvalHoldsKey,
  approvalSessionProof,
  approvalCodeOf,
  linkLifeWords,
  approvalCodeLine,
  acquireApprovalRequest,
  completeApprovalResult
};
//# sourceMappingURL=chunk-PZEQCE4Z.js.map