import {
  parseDuration
} from "./chunk-GHRMMBVK.js";
import {
  keyAbilitiesFor,
  parseKeysPrefix,
  partialKeysGrantError
} from "./chunk-ZJDRWS2J.js";
import {
  assertNoCaveatLimits,
  canonicalNetworkUrn,
  canonicalOwnerDid,
  rawEncryptionOwnerMatches
} from "./chunk-EWIR4YUQ.js";
import {
  ENCRYPTION_MANIFEST_SPACE,
  isDeviceDefaultDecrypt,
  isRawEncryptionPermission,
  isVerifiedRawEncryptionPermission
} from "./chunk-TAIHU4NL.js";
import {
  SHARE_PUBLISHING_MANIFEST_REF
} from "./chunk-3U543KD5.js";
import {
  normalizePkhIdentifier
} from "./chunk-GHCTBYRN.js";
import {
  CLIError
} from "./chunk-XTT4UTGB.js";
import {
  CLI_DEFAULT_SESSION_EXPIRY_DAYS,
  CLI_DEFAULT_SESSION_EXPIRY_MS,
  ExitCode,
  safeClipped
} from "./chunk-3RSXBCGK.js";

// src/auth/refusal.ts
var REVOKE_URL = "https://account.tinycloud.xyz/delegations";
var PERMANENT_REFUSALS = /* @__PURE__ */ new Set([
  "OPENKEY_OWNER_MISMATCH",
  "OPENKEY_SCOPE_MISMATCH",
  "OPENKEY_GRANT_BROADENED",
  "OPENKEY_APPROVAL_NARROWER",
  "OPENKEY_PROOF_INVALID",
  "OPENKEY_EXPIRY_EXCEEDED",
  "OPENKEY_EXPIRY_TOO_SHORT",
  "OPENKEY_EXPIRY_UNREPRESENTABLE",
  "OPENKEY_SESSION_MISMATCH",
  "RAW_RECAP_RESOURCE_UNSUPPORTED",
  "DEVICE_AUTH_BINDING_MISMATCH"
]);
var refusedResults = /* @__PURE__ */ new WeakMap();
function carryRefusedDelegation(error, delegation) {
  if (typeof error === "object" && error !== null) {
    refusedResults.set(error, typeof delegation === "object" && delegation !== null ? delegation : void 0);
  }
}
var wasRefusedAfterApproval = (error) => typeof error === "object" && error !== null && refusedResults.has(error);
var carriedDelegation = (error) => typeof error === "object" && error !== null ? refusedResults.get(error) : void 0;
var clockDependent = /* @__PURE__ */ new WeakSet();
function markClockDependent(error) {
  if (typeof error === "object" && error !== null) clockDependent.add(error);
}
var maybeGranted = /* @__PURE__ */ new WeakSet();
function markMaybeGranted(error) {
  if (typeof error === "object" && error !== null) maybeGranted.add(error);
  return error;
}
var isMaybeGranted = (error) => typeof error === "object" && error !== null && maybeGranted.has(error);
function maybeGrantedNotice(rotation) {
  return `OpenKey may already have granted this approval; this CLI did not use it and cannot revoke it; check and revoke at ${REVOKE_URL}.${rotation ? " The new key was deleted, so it cannot be used. Your current login and its key are unchanged." : ""}`;
}
function isPermanentRefusal(error) {
  return error instanceof CLIError && !clockDependent.has(error) && (PERMANENT_REFUSALS.has(error.code) || wasRefusedAfterApproval(error));
}
function grantedUntil(delegation) {
  const siwe = typeof delegation?.siwe === "string" ? delegation.siwe : "";
  const raw = [...siwe.matchAll(/^Expiration Time: (.+)$/gm)].at(-1)?.[1];
  const ms = raw === void 0 ? NaN : Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : void 0;
}
var isCid = (value) => typeof value === "string" && /^[A-Za-z0-9]{8,128}$/.test(value);
function delegationCidOf(delegation) {
  const cid = delegation?.delegationCid ?? delegation?.cid;
  return isCid(cid) ? cid : void 0;
}
var approvalText = (until, atLatest = false) => `OpenKey granted this approval${until === void 0 ? "" : ` ${atLatest ? "at the latest until" : "until"} ${until}`}`;
var keyDeletedLine = (until, atLatest = false, rotation = false) => `${approvalText(until, atLatest)}, but this CLI did not use it and ${rotation ? "the new key" : "its key"} was deleted, so it cannot be used. You can also remove it at account.tinycloud.xyz.`;
var keyKeptLine = (until) => `${approvalText(until)} and the key it belongs to still exists on this device (other grants may use it). Revoke it at account.tinycloud.xyz.`;
var keyNotDeletedLine = (until, reason) => `${approvalText(until)}, but this CLI did not use it and could not delete its key (${reason}). Revoke it at account.tinycloud.xyz.`;
function refusalNotice(delegation, key, rotation = false, latestEnd) {
  const known = grantedUntil(delegation);
  const until = known ?? latestEnd;
  const atLatest = known === void 0 && latestEnd !== void 0;
  const cid = delegationCidOf(delegation);
  const live = until === void 0 ? "It stays live" : `It stays live until ${until}`;
  const revoke = `this CLI cannot revoke it; revoke it at ${REVOKE_URL}.`;
  const unchanged = rotation ? " Your current login and its key are unchanged." : "";
  const body = key.kind === "deleted" ? `${keyDeletedLine(until, atLatest, rotation)}${unchanged} This CLI cannot revoke it; revoke it at ${REVOKE_URL}.` : key.kind === "kept" ? `${keyKeptLine(until)}${unchanged} ${live} unless revoked, and ${revoke}` : `${keyNotDeletedLine(until, key.reason)}${unchanged} ${live} unless revoked, and ${revoke}`;
  return `${cid === void 0 ? "" : `Refused delegation: ${cid}. `}${body}`;
}

// src/auth/owner-notice.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
function ownerWallet(ownerDid) {
  const parts = ownerDid.split(":");
  return parts.length === 5 && parts[0] === "did" && parts[1] === "pkh" && parts[4] !== "" ? parts[4] : ownerDid;
}
function ownerMismatchNames(expected, actual) {
  const named = (owner) => ownerWallet(owner) === owner ? owner : `wallet ${ownerWallet(owner)}`;
  return ownerWallet(expected).toLowerCase() === ownerWallet(actual).toLowerCase() ? { expected, actual } : { expected: named(expected), actual: named(actual) };
}
function anotherAccountSteps() {
  return `To use another OpenKey account, make a new profile for it with \`${CLI_NAME} init --name <new-profile> --key-only\`, then run this command again with \`--profile <new-profile>\`. \`${CLI_NAME} profile list\` shows the profiles you already have.`;
}
function ownerLinkNotice(profileName, ownerDid) {
  const profile = profileName === void 0 ? "" : ` (profile "${profileName}")`;
  return `This link is for the OpenKey account that holds wallet ${ownerWallet(ownerDid)}${profile}. Approve it while signed in to that account.
` + anotherAccountSteps();
}

// src/auth/scoped-login.ts
import { technicalExpiryRefusal } from "@tinycloud/sdk-core";
import { NodeWasmBindings } from "@tinycloud/node-sdk";
import { isLocalOwnerProfile } from "@tinycloud/operations/profile";
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";
var CAPABILITIES_READ = "tinycloud.capabilities/read";
var CLOCK_SKEW_MS = 3e4;
var SIGNED_RECAP = "signed-recap";
function defaultManifestLoginExpiry(manifest, sensitive = false) {
  return manifest === SHARE_PUBLISHING_MANIFEST_REF || !sensitive ? "7d" : "1h";
}
function parseRequestedExpiry(value) {
  if (typeof value === "number") return { durationMs: value };
  if (/^\d+(m|h|d|w)$/.test(value)) return { durationMs: parseDuration(value) };
  throw new CLIError(
    "INVALID_EXPIRY",
    Number.isFinite(Date.parse(value)) ? `--expiry "${value}" is a date. OpenKey signs approval time plus a lifetime, so use a duration such as 2h or 7d.` : `Invalid --expiry "${value}". Use a duration such as 1h or 7d, or milliseconds.`,
    ExitCode.USAGE_ERROR
  );
}
function expiryLimit(expiry) {
  return Date.now() + expiry.durationMs + CLOCK_SKEW_MS;
}
function defaultExpiryLimit() {
  return Date.now() + CLI_DEFAULT_SESSION_EXPIRY_MS + CLOCK_SKEW_MS;
}
function outlivesRequestFromIssuedAt(siwe, signedExpiry, expiry) {
  const raw = [...siwe.matchAll(/^Issued At: (.+)$/gm)].at(-1)?.[1];
  const issuedAt = raw === void 0 ? NaN : Date.parse(raw);
  return Number.isFinite(issuedAt) && signedExpiry > issuedAt + expiry.durationMs + CLOCK_SKEW_MS;
}
function sdkMaxExpiryRefusal(error, defaultRequest = false) {
  const message = error instanceof Error ? error.message : "";
  const match = /^OpenKey signedMessage expiry is later than the maximum for this request \(the latest allowed is ([^)]+)\)(?:; choose an earlier expiry)?$/.exec(message);
  if (match === null) return void 0;
  const requested = defaultRequest ? `the default ${CLI_DEFAULT_SESSION_EXPIRY_DAYS} day lifetime this login requested` : "the requested --expiry";
  return Object.assign(
    new CLIError("OPENKEY_EXPIRY_EXCEEDED", `The signed session outlives ${requested} (the latest allowed is ${match[1]}). Choose an earlier lifetime in OpenKey, or re-run with a longer --expiry. No session was saved.`, ExitCode.PERMISSION_DENIED),
    { cause: error }
  );
}
var MIN_SIGNED_REMAINING_MS = 6e4;
var OPENKEY_MIN_LIFETIME_SECONDS = 60;
function openKeyExpiryParam(expiry) {
  const seconds = Math.floor(expiry.durationMs / 1e3);
  if (seconds < OPENKEY_MIN_LIFETIME_SECONDS) {
    throw new CLIError("INVALID_EXPIRY", "--expiry must be at least 1 minute: OpenKey does not sign shorter sessions.", ExitCode.USAGE_ERROR);
  }
  return `${seconds}s`;
}
function pinnedOwner(profile) {
  return profile && !isLocalOwnerProfile(profile) ? profile.ownerDid : void 0;
}
var TRUST_FIELDS = ["ownerDid", "permissions", "permissionsSource", "expiresAt", "expiry", "expirationTime", "renewal"];
function withoutTrustFields(session) {
  return Object.fromEntries(Object.entries(session).filter(([name]) => !TRUST_FIELDS.includes(name)));
}
function withVerifiedAuthority(session, signed) {
  return {
    ...withoutTrustFields(session),
    ownerDid: signed.ownerDid,
    permissions: signed.permissions,
    permissionsSource: SIGNED_RECAP,
    expiresAt: signed.expiresAt,
    expiry: signed.expiresAt,
    expirationTime: signed.expiresAt
  };
}
function ownerProfileFor(profileName, profile) {
  return pinnedOwner(profile) === void 0 ? void 0 : profileName;
}
function expectedOwnerFor(profileName, profile, requested) {
  const pinned = pinnedOwner(profile);
  if (pinned && requested && normalizePkhIdentifier(pinned) !== normalizePkhIdentifier(requested)) {
    const names = ownerMismatchNames(pinned, requested);
    throw new CLIError("OPENKEY_OWNER_MISMATCH", `Profile "${profileName}" belongs to ${names.expected}, not ${names.actual}. ${anotherAccountSteps()}`, ExitCode.USAGE_ERROR);
  }
  return pinned ?? requested;
}
function ownerSpaceId(space, ownerDid) {
  return space.startsWith("tinycloud:") ? space : `tinycloud:${ownerDid.slice("did:".length)}:${space}`;
}
function sameLoginSpace(left, right, ownerDid) {
  const normalizedLeft = normalizePkhIdentifier(ownerDid === void 0 ? left : ownerSpaceId(left, ownerDid));
  const normalizedRight = normalizePkhIdentifier(ownerDid === void 0 ? right : ownerSpaceId(right, ownerDid));
  if (normalizedLeft === normalizedRight) return true;
  if (ownerDid !== void 0) return false;
  if (left.startsWith("tinycloud:") && !right.startsWith("tinycloud:")) return left.split(":").at(-1) === right;
  if (right.startsWith("tinycloud:") && !left.startsWith("tinycloud:")) return right.split(":").at(-1) === left;
  return false;
}
function permissionTuples(permissions, ownerDid) {
  return new Set(permissions.flatMap((permission) => actionTuples(permission, ownerDid)));
}
function isRawCidRevocationPermission(permission) {
  return permission.service === "tinycloud.delegation" && permission.space?.startsWith("urn:cid:") === true && permission.path === "" && permission.actions.includes("tinycloud.delegation/revoke");
}
function actionTuples(permission, ownerDid) {
  if (isDeviceDefaultDecrypt({ ...permission, space: permission.space ?? "" })) {
    return [JSON.stringify([permission.service, ENCRYPTION_MANIFEST_SPACE, normalizePkhIdentifier(`urn:tinycloud:encryption:${ownerDid}:default`), permission.actions[0]])];
  }
  const service = permission.service.startsWith("tinycloud.") ? permission.service : `tinycloud.${permission.service}`;
  const rawEncryption = isVerifiedRawEncryptionPermission(permission);
  const rawCidRevocation = isRawCidRevocationPermission(permission);
  const space = rawEncryption ? ENCRYPTION_MANIFEST_SPACE : rawCidRevocation ? permission.space : normalizePkhIdentifier(ownerSpaceId(permission.space ?? "", ownerDid));
  const path = rawEncryption ? normalizePkhIdentifier(permission.path) : permission.path;
  return permission.actions.map((action) => JSON.stringify([service, space, path, action.includes("/") ? action : `${service}/${action}`]));
}
function isLegacyNestedDecrypt(permission, requested, ownerDid, spaceId) {
  return isRawEncryptionPermission(permission) && !isVerifiedRawEncryptionPermission(permission) && normalizePkhIdentifier(ownerSpaceId(permission.space ?? "", ownerDid)) === normalizePkhIdentifier(spaceId) && rawEncryptionOwnerMatches(permission.path, ownerDid) && permission.actions.every((action) => action === "tinycloud.encryption/decrypt") && requested.some((entry) => isRawEncryptionPermission(entry) && normalizePkhIdentifier(entry.path) === normalizePkhIdentifier(permission.path) && permission.actions.every((action) => entry.actions.includes(action)));
}
function canonicalJson(value) {
  const canonical = (entry) => Array.isArray(entry) ? entry.map(canonical) : entry && typeof entry === "object" ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)).map(([name, inner]) => [name, canonical(inner)])) : entry;
  return JSON.stringify(canonical(value) ?? null);
}
function caveatRestriction(caveats) {
  const restrictions = (caveats ?? []).filter((caveat) => Object.keys(caveat).length > 0).map(canonicalJson).sort();
  return restrictions.length === 0 ? "" : JSON.stringify(restrictions);
}
function scopeCovers(granted, held, ownerDid) {
  const grants = /* @__PURE__ */ new Map();
  for (const permission of granted) {
    const restriction = caveatRestriction(permission.caveats);
    for (const tuple of actionTuples(permission, ownerDid)) {
      const restrictions = grants.get(tuple) ?? /* @__PURE__ */ new Set();
      restrictions.add(restriction);
      grants.set(tuple, restrictions);
    }
  }
  return held.every((permission) => {
    const restriction = caveatRestriction(permission.caveats);
    return actionTuples(permission, ownerDid).every((tuple) => {
      const restrictions = grants.get(tuple);
      return restrictions !== void 0 && (restrictions.has("") || restrictions.has(restriction));
    });
  });
}
function plainCaveat(value) {
  if (value === void 0 || value === null) return null;
  if (typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(plainCaveat);
  if (value instanceof Map) {
    return Object.fromEntries([...value].map(([name, inner]) => {
      if (typeof name !== "string") throw new Error("ReCap caveat keys must be strings");
      return [name, plainCaveat(inner)];
    }));
  }
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([name, inner]) => [name, plainCaveat(inner)]));
  }
  throw new Error("ReCap caveats must contain only JSON values");
}
function plainCaveats(caveats) {
  return (caveats ?? []).map((caveat) => {
    const plain = plainCaveat(caveat);
    if (plain === null || typeof plain !== "object" || Array.isArray(plain)) throw new Error("ReCap caveats must be objects");
    return plain;
  }).filter((caveat) => Object.keys(caveat).length > 0);
}
function permissionsFromTuples(tuples) {
  const grouped = /* @__PURE__ */ new Map();
  for (const tuple of tuples) {
    const [service, space, path, action] = JSON.parse(tuple);
    const key = JSON.stringify([service, space, path]);
    const entry = grouped.get(key) ?? { service, space, path, actions: [] };
    entry.actions.push(action);
    grouped.set(key, entry);
  }
  return [...grouped.values()];
}
function declinedPermissions(requested, signed, ownerDid) {
  const granted = permissionTuples(signed, ownerDid);
  const missing = [...permissionTuples(requested, ownerDid)].filter((tuple) => !granted.has(tuple));
  const requestedScopes = /* @__PURE__ */ new Map();
  for (const entry of requested) {
    const space = isVerifiedRawEncryptionPermission(entry) ? entry.space ?? ENCRYPTION_MANIFEST_SPACE : isRawCidRevocationPermission(entry) ? entry.space : ownerSpaceId(entry.space ?? "", ownerDid);
    for (const tuple of actionTuples(entry, ownerDid)) {
      requestedScopes.set(tuple, { space, path: entry.path });
    }
  }
  return permissionsFromTuples(missing).map((entry) => {
    const original = requestedScopes.get(actionTuples(entry, ownerDid)[0]);
    return original === void 0 ? entry : { ...entry, ...original };
  });
}
function validateLoginPermissions(permissions) {
  const spaced = permissions.filter((p) => !isRawEncryptionPermission(p));
  if (!spaced.length || permissions.some(
    (p) => !p.service?.startsWith("tinycloud.") || !p.space || (isRawEncryptionPermission(p) ? p.space !== ENCRYPTION_MANIFEST_SPACE : !p.space.startsWith("tinycloud:") && !/^[A-Za-z0-9_-]+$/.test(p.space)) || typeof p.path !== "string" || !p.actions?.length || p.actions.some((action) => !action.startsWith(`${p.service}/`))
  )) {
    throw new CLIError("INVALID_LOGIN_SCOPE", "Sign-in needs permissions in at least one named TinyCloud space (encryption network entries can be included too).", ExitCode.USAGE_ERROR);
  }
  for (const entry of permissions) {
    if (!isRawEncryptionPermission(entry) || !/^[^/]+(?:\/share\/[^/]*)?$/.test(entry.path)) continue;
    const unsupported = entry.actions.find((action) => action !== "tinycloud.encryption/decrypt");
    if (unsupported !== void 0) {
      throw new CLIError(
        "INVALID_LOGIN_SCOPE",
        `Remove "${safeClipped(unsupported)}" from the encryption actions. Add tinycloud.encryption/decrypt only if you need to read encrypted data.`,
        ExitCode.USAGE_ERROR
      );
    }
  }
}
function scopedLoginPermissions(permissions) {
  assertNoCaveatLimits(permissions);
  const spaces = [...new Set(permissions.filter((p) => !isRawEncryptionPermission(p) && !isRawCidRevocationPermission(p)).map((p) => p.space))].sort();
  return canonicalSpaceOrder(spaces.reduce((entries, space) => withCapabilitiesRead(entries, space), permissions));
}
function grantRequestPermissions(group, anchorSpace) {
  assertNoCaveatLimits(group);
  const request = group.map((p) => isRawEncryptionPermission(p) ? { ...p, space: ENCRYPTION_MANIFEST_SPACE, path: canonicalNetworkUrn(p.path) } : p);
  const capabilitySpace = request.find(
    (permission) => !isRawEncryptionPermission(permission) && !isRawCidRevocationPermission(permission)
  )?.space ?? anchorSpace;
  const spaces = [...new Set(request.filter((p) => !isRawEncryptionPermission(p) && !isRawCidRevocationPermission(p)).map((p) => p.space))].sort();
  return canonicalSpaceOrder((spaces.length ? spaces : [capabilitySpace]).reduce((entries, space) => withCapabilitiesRead(entries, space), request));
}
function canonicalSpaceOrder(permissions) {
  const spaces = new Set(permissions.filter((p) => !isRawEncryptionPermission(p) && !isRawCidRevocationPermission(p)).map((p) => (p.space ?? "").split(":").at(-1)));
  if (spaces.size <= 1) return permissions;
  return [...permissions].sort((a, b) => {
    const left = (a.space ?? "").split(":").at(-1);
    const right = (b.space ?? "").split(":").at(-1);
    return left < right ? -1 : left > right ? 1 : 0;
  });
}
function withCapabilitiesRead(permissions, space) {
  const hasRead = permissions.some((p) => p.service === "tinycloud.capabilities" && p.path === "" && p.actions.includes(CAPABILITIES_READ) && normalizePkhIdentifier(p.space ?? "") === normalizePkhIdentifier(space));
  return hasRead ? permissions : [{ service: "tinycloud.capabilities", space, path: "", actions: [CAPABILITIES_READ] }, ...permissions];
}
function verifySignedSession(data, key, sessionDid, expected = {}) {
  const notStored = expected.purpose === "grant" ? "No grant was stored." : "No session was saved.";
  let permissions;
  let expiresAt;
  try {
    if (typeof data.siwe !== "string" || typeof data.signature !== "string" || typeof data.address !== "string" || !Number.isSafeInteger(data.chainId) || typeof data.spaceId !== "string" || typeof data.delegationCid !== "string" || !data.delegationHeader || typeof data.delegationHeader !== "object" || typeof data.verificationMethod !== "string" || data.verificationMethod.split("#")[0] !== sessionDid.split("#")[0]) throw new Error();
    const proof = new NodeWasmBindings().validatePersistedSession({
      delegationHeader: data.delegationHeader,
      delegationCid: data.delegationCid,
      spaceId: data.spaceId,
      jwk: key,
      address: data.address,
      chainId: data.chainId,
      siwe: data.siwe,
      signature: data.signature
    });
    if (!proof.verifiedRecap?.length || !proof.expiresAt || !Number.isFinite(Date.parse(proof.expiresAt))) throw new Error();
    permissions = proof.verifiedRecap.map((entry) => {
      const service = entry.service.startsWith("tinycloud.") ? entry.service : `tinycloud.${entry.service}`;
      const actions = entry.actions.map((action) => action.includes("/") ? action : `${service}/${action}`);
      const caveats = plainCaveats(entry.caveats);
      return { service, space: entry.space, path: entry.path, actions, ...caveats.length > 0 ? { caveats } : {} };
    });
    expiresAt = proof.expiresAt;
  } catch (error) {
    if (/expir/i.test(error instanceof Error ? error.message : String(error))) {
      throw new CLIError("AUTH_EXPIRED", `The approved session has expired. ${notStored}`, ExitCode.AUTH_REQUIRED);
    }
    throw Object.assign(
      new CLIError("OPENKEY_PROOF_INVALID", `OpenKey did not return a complete, verifiable session proof. ${notStored}`, ExitCode.AUTH_REQUIRED),
      { cause: error }
    );
  }
  const signedExpiry = Date.parse(expiresAt);
  if (signedExpiry <= Date.now()) {
    throw new CLIError("AUTH_EXPIRED", `The approved session has expired. ${notStored}`, ExitCode.AUTH_REQUIRED);
  }
  if (expected.expiryChangeable === true) {
    if (signedExpiry <= Date.now() + MIN_SIGNED_REMAINING_MS) {
      throw new CLIError("OPENKEY_EXPIRY_TOO_SHORT", `The signed session lasts 60 seconds or less, too short to use. Choose a longer lifetime in OpenKey. ${notStored}`, ExitCode.PERMISSION_DENIED);
    }
    const technical = technicalExpiryRefusal(signedExpiry, "siwe");
    if (technical !== null) {
      throw new CLIError("OPENKEY_EXPIRY_UNREPRESENTABLE", `The signed session's ${technical}. ${notStored}`, ExitCode.PERMISSION_DENIED);
    }
  } else if (expected.expiry !== void 0 && signedExpiry > expiryLimit(expected.expiry)) {
    const exceeded = new CLIError("OPENKEY_EXPIRY_EXCEEDED", `The signed session outlives the requested --expiry. ${notStored}`, ExitCode.PERMISSION_DENIED);
    if (!outlivesRequestFromIssuedAt(data.siwe, signedExpiry, expected.expiry)) markClockDependent(exceeded);
    throw exceeded;
  }
  const ownerDid = `did:pkh:eip155:${data.chainId}:${data.address}`;
  if (expected.expectedOwner && normalizePkhIdentifier(expected.expectedOwner) !== normalizePkhIdentifier(ownerDid)) {
    const names = ownerMismatchNames(expected.expectedOwner, ownerDid);
    const wanted = expected.ownerProfile === void 0 ? `this sign-in expects ${names.expected}` : `profile "${expected.ownerProfile}" belongs to ${names.expected}`;
    throw new CLIError("OPENKEY_OWNER_MISMATCH", `OpenKey approved with ${names.actual}, and ${wanted}. ${notStored} ${anotherAccountSteps()}`, ExitCode.PERMISSION_DENIED);
  }
  return { ownerDid, permissions, expiresAt };
}
function withoutRequestedKeyRow(signed, keys, signerDid) {
  const mismatch = () => new CLIError(
    "OPENKEY_SCOPE_MISMATCH",
    `The key permission in the approval didn't match what was asked for "<folder>/", so this sign-in wasn't saved. Sign in again with \`${CLI_NAME2} auth login --keys <folder>\`.`,
    ExitCode.PERMISSION_DENIED
  );
  let expectedResource;
  try {
    expectedResource = parseKeysPrefix(keys.prefix, canonicalOwnerDid(signerDid)).resource;
  } catch {
    throw mismatch();
  }
  if (keys.resource !== expectedResource) throw mismatch();
  const rest = [];
  const actions = /* @__PURE__ */ new Set();
  for (const permission of signed) {
    if (!isVerifiedRawEncryptionPermission(permission) || permission.path !== expectedResource) {
      rest.push(permission);
      continue;
    }
    if (permission.caveats?.some((caveat) => Object.keys(caveat).length > 0)) throw mismatch();
    for (const action of permission.actions) actions.add(action);
  }
  if (actions.size === 0) return rest;
  const wanted = keyAbilitiesFor(keys)[expectedResource];
  if ([...actions].some((action) => !wanted.includes(action))) throw mismatch();
  if (actions.size !== wanted.length) throw partialKeysGrantError();
  return rest;
}
function verifyScopedLogin(data, key, sessionDid, requested, expected = {}) {
  const notStored = expected.purpose === "grant" ? "No grant was stored." : "No scoped session was saved.";
  const soNotStored = expected.purpose === "grant" ? "so no grant was stored." : "so no session was saved.";
  let signed;
  try {
    signed = verifySignedSession(data, key, sessionDid, expected);
  } catch (error) {
    const cause = error instanceof Error ? error.cause : void 0;
    if (requested.some(isRawCidRevocationPermission) && /invalid ReCap resource URI/i.test(cause instanceof Error ? cause.message : String(cause ?? ""))) {
      throw new CLIError(
        "RAW_RECAP_RESOURCE_UNSUPPORTED",
        "This WASM build cannot verify raw urn:cid ReCap resources.",
        ExitCode.PERMISSION_DENIED
      );
    }
    throw error;
  }
  const spaceId = data.spaceId;
  const spaces = [...new Set(requested.filter((p) => !isRawEncryptionPermission(p) && !isRawCidRevocationPermission(p)).map((p) => normalizePkhIdentifier(ownerSpaceId(p.space ?? "", signed.ownerDid))))].sort();
  const primary = spaces.find((space) => space.endsWith(":applications")) ?? spaces[0];
  if (primary && normalizePkhIdentifier(spaceId) !== primary) {
    throw new CLIError("OPENKEY_SCOPE_MISMATCH", `OpenKey approved a different space than the one requested, ${soNotStored}`, ExitCode.PERMISSION_DENIED);
  }
  if (spaces.length > 1 || data.requestedSpaces !== void 0) {
    const entries = data.requestedSpaces;
    if (!Array.isArray(entries) || entries.length !== spaces.length || new Set(entries.map((entry) => typeof entry?.spaceId === "string" ? normalizePkhIdentifier(entry.spaceId) : entry?.spaceId)).size !== spaces.length || entries.some((entry) => !entry || typeof entry.space !== "string" || typeof entry.spaceId !== "string" || !spaces.includes(normalizePkhIdentifier(entry.spaceId)) || normalizePkhIdentifier(ownerSpaceId(entry.space, signed.ownerDid)) !== normalizePkhIdentifier(entry.spaceId) || ![true, false, null].includes(entry.spaceReady) || entry.spacePending !== void 0 && entry.spacePending !== true || entry.spaceError !== void 0 && typeof entry.spaceError !== "string") || data.spaceReady === true !== entries.every((entry) => entry.spaceReady === true)) {
      throw new CLIError("OPENKEY_SCOPE_MISMATCH", `OpenKey's approval doesn't match the requested spaces, ${soNotStored}`, ExitCode.PERMISSION_DENIED);
    }
  }
  const legacyNested = [];
  const approved = [];
  const keyRowRest = expected.namedKeyRow === void 0 ? signed.permissions : withoutRequestedKeyRow(signed.permissions, expected.namedKeyRow, signed.ownerDid);
  for (const permission of keyRowRest) {
    (isLegacyNestedDecrypt(permission, requested, signed.ownerDid, spaceId) ? legacyNested : approved).push(permission);
  }
  for (const permission of keyRowRest) {
    if (isVerifiedRawEncryptionPermission(permission) && !rawEncryptionOwnerMatches(permission.path, signed.ownerDid)) {
      throw new CLIError("OPENKEY_SCOPE_MISMATCH", `OpenKey signed decrypt for a network not owned by the approving identity. ${notStored}`, ExitCode.PERMISSION_DENIED);
    }
  }
  if (!expected.exactApproval && !scopeCovers(requested, approved, signed.ownerDid)) {
    throw new CLIError("OPENKEY_GRANT_BROADENED", `The signed grant contains authority beyond the requested ${expected.purpose === "grant" ? "grant" : "manifest"}. ${notStored}`, ExitCode.PERMISSION_DENIED);
  }
  if ((expected.exactApproval || spaces.length > 1) && !scopeCovers(approved, requested, signed.ownerDid)) {
    const approvedSpaces = new Set(approved.filter((permission) => !isRawEncryptionPermission(permission) && !isRawCidRevocationPermission(permission)).map((permission) => normalizePkhIdentifier(ownerSpaceId(permission.space ?? "default", signed.ownerDid))));
    const missingSpaces = [...new Set(requested.filter((permission) => !isRawEncryptionPermission(permission) && !isRawCidRevocationPermission(permission)).filter((permission) => !approvedSpaces.has(normalizePkhIdentifier(ownerSpaceId(permission.space ?? "default", signed.ownerDid)))).map((permission) => permission.space ?? "default"))];
    const message = missingSpaces.length > 0 ? `The owner didn't approve access to ${missingSpaces.map((space) => `"${space}"`).join(", ")}, and this task needs every requested space, ${soNotStored}` : `The approval was narrower than the request, ${soNotStored}`;
    throw new CLIError("OPENKEY_APPROVAL_NARROWER", message, ExitCode.PERMISSION_DENIED);
  }
  const session = withVerifiedAuthority({ ...data, jwk: key }, { ...signed, permissions: approved });
  return { session, legacyNested };
}

export {
  REVOKE_URL,
  carryRefusedDelegation,
  wasRefusedAfterApproval,
  carriedDelegation,
  markMaybeGranted,
  isMaybeGranted,
  maybeGrantedNotice,
  isPermanentRefusal,
  isCid,
  delegationCidOf,
  refusalNotice,
  ownerMismatchNames,
  anotherAccountSteps,
  ownerLinkNotice,
  CLOCK_SKEW_MS,
  SIGNED_RECAP,
  defaultManifestLoginExpiry,
  parseRequestedExpiry,
  expiryLimit,
  defaultExpiryLimit,
  sdkMaxExpiryRefusal,
  openKeyExpiryParam,
  pinnedOwner,
  withVerifiedAuthority,
  ownerProfileFor,
  expectedOwnerFor,
  ownerSpaceId,
  sameLoginSpace,
  permissionTuples,
  isRawCidRevocationPermission,
  isLegacyNestedDecrypt,
  canonicalJson,
  scopeCovers,
  permissionsFromTuples,
  declinedPermissions,
  validateLoginPermissions,
  scopedLoginPermissions,
  grantRequestPermissions,
  verifySignedSession,
  verifyScopedLogin
};
//# sourceMappingURL=chunk-NH7Q4PM2.js.map