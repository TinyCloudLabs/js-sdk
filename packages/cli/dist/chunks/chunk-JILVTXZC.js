import {
  entriesForSigning,
  finalizeSigningEntries
} from "./chunk-K5MTISDR.js";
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
} from "./chunk-FKBR5G67.js";
import {
  sessionExpiresAt,
  sessionStateIsUsable,
  storedSessionState
} from "./chunk-RJR6ABIO.js";
import {
  withVerifiedNamedKeys
} from "./chunk-RAMPWZXR.js";
import {
  generateKey,
  keyToDID
} from "./chunk-FGKLNGAM.js";
import {
  APPROVAL_POLL_INTERVAL_MS,
  approvalLimitMs,
  approvalPendingError,
  approvalRequestTimeoutMs,
  firstCheckTimeoutMs,
  safeRerunPhrase
} from "./chunk-VO2SELXF.js";
import {
  DEFAULT_LINKS_API_ORIGIN,
  buildShareInvitationApprovalSpec,
  checkApprovalResultBinding,
  createApprovalRequest,
  signerFromJwk
} from "./chunk-WKL5HFEG.js";
import {
  appendGrantHistory,
  appendLocalGrantArtifact,
  grantHistoryPath,
  loadLocalGrantArtifacts,
  localGrantArtifactsPath,
  readGrantHistory,
  resolvePermissionSpaces
} from "./chunk-GDKSHRRE.js";
import {
  assertNoCaveatLimits
} from "./chunk-EKW73P7E.js";
import {
  deviceRefusal,
  deviceRefusalMessage,
  isRawEncryptionPermission
} from "./chunk-RZFWFI6K.js";
import {
  loadAdditionalDelegations
} from "./chunk-56OH6RE7.js";
import {
  normalizePkhIdentifier
} from "./chunk-BO7DXCTW.js";
import {
  ProfileManager
} from "./chunk-AAFPPDJL.js";
import {
  readJson,
  syncAuthCredentialFiles,
  writeJsonDurable
} from "./chunk-RZA2BIBK.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  DEFAULT_CHAIN_ID,
  DEFAULT_OPENKEY_DEVICE_API_HOST,
  DEFAULT_OPENKEY_HOST,
  ExitCode,
  PROFILE_COMMIT_LOCK_TIMEOUT_MS,
  theme
} from "./chunk-3RSXBCGK.js";

// src/auth/device-auth.ts
import {
  createDecipheriv,
  createECDH as createECDH2,
  createHash as createHash3,
  createHmac,
  randomBytes as randomBytes2
} from "crypto";
import { publicJwk as publicJwk2 } from "@tinycloud/sdk-core";

// src/auth/browser-auth.ts
import { publicJwk } from "@tinycloud/sdk-core";
import { createInterface } from "readline";

// src/auth/approval-request.ts
import { createECDH, createHash as createHash2, createPrivateKey, randomBytes, randomUUID, sign } from "crypto";
import { open as open2 } from "fs/promises";
import { join as join2 } from "path";
import { setTimeout as wait } from "timers/promises";
import { additionalDelegationsPath, profilePath as profilePath2 } from "@tinycloud/operations/state";
import { principalDidEquals } from "@tinycloud/node-sdk";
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

// src/auth/invitation-key-grant.ts
import { NodeWasmBindings } from "@tinycloud/node-sdk";
import { SiweMessage } from "@tinycloud/sdk-core";
var KEY_ACTIONS = ["tinycloud.encryption/key.create", "tinycloud.encryption/decrypt"];
var FUTURE_ISSUE_MS = 5 * 6e4;
var DAY_MS = 864e5;
function refuse(message) {
  throw new CLIError("APPROVAL_RESULT_INVALID", message, ExitCode.PERMISSION_DENIED);
}
function parseApprovalSiwe(siwe) {
  let message;
  try {
    message = new SiweMessage(siwe);
  } catch {
    refuse("The approval message is not a valid sign-in message; no invitation was sent.");
  }
  if (message.prepareMessage() !== siwe) refuse("The approval message is not in its canonical form; no invitation was sent.");
  return { raw: siwe, requestId: message.requestId, issuedAt: message.issuedAt ?? "" };
}
function assertApprovalRequestBinding(siwe, request) {
  const parsed = typeof siwe === "string" ? parseApprovalSiwe(siwe) : siwe;
  if (parsed.requestId !== `urn:tinycloud:approval-request:${request.requestId}:${request.bodyCid}`) {
    refuse("The approval was not signed for this invitation request; no invitation was sent.");
  }
}
function invitationKeyFromGrant(permissions, input) {
  const now = input.now ?? Date.now();
  const prefix = `urn:tinycloud:encryption:${input.ownerDid}:default/share/`;
  const ids = /* @__PURE__ */ new Set();
  const actions = /* @__PURE__ */ new Set();
  for (const entry of permissions) {
    const id = entry.path.startsWith(prefix) ? entry.path.slice(prefix.length) : "";
    if (entry.service !== "tinycloud.encryption" || !/^[a-f0-9]{32}$/.test(id) || (entry.caveats?.length ?? 0) > 0 || !entry.actions.every((action) => KEY_ACTIONS.includes(action))) {
      refuse("The approval holds more than one invitation key and nothing else; no invitation was sent.");
    }
    ids.add(id);
    for (const action of entry.actions) actions.add(action);
  }
  if (ids.size !== 1 || !KEY_ACTIONS.every((action) => actions.has(action))) {
    refuse("The approval does not hold key.create and decrypt on exactly one invitation key; no invitation was sent.");
  }
  const issued = Date.parse(input.issuedAt);
  const expiry = Date.parse(input.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expiry)) refuse("The invitation approval has no signed lifetime; no invitation was sent.");
  if (issued > now + FUTURE_ISSUE_MS) refuse("The invitation approval was issued in the future; no invitation was sent.");
  if (expiry <= now) refuse("The invitation approval has expired; no invitation was sent.");
  if (expiry - issued > DAY_MS || expiry > Date.parse(input.acceptanceExpiresAt)) {
    refuse("The approval lasts longer than the invitation it was requested for; no invitation was sent.");
  }
  return [...ids][0];
}
function verifyInvitationGrant(data, key, expected) {
  const text = (value) => typeof value === "string" ? value : refuse("OpenKey did not return a complete, verifiable invitation approval; no invitation was sent.");
  const parsed = parseApprovalSiwe(text(data.siwe));
  const siwe = parsed.raw;
  const signature = text(data.signature);
  const address = text(data.address);
  const delegationCid = text(data.delegationCid);
  const spaceId = text(data.spaceId);
  const verificationMethod = text(data.verificationMethod);
  const header = data.delegationHeader;
  if (!Number.isSafeInteger(data.chainId) || typeof header?.Authorization !== "string" || verificationMethod.split("#")[0] !== expected.targetDid.split("#")[0]) {
    refuse("The invitation approval was not issued to this profile's key; no invitation was sent.");
  }
  assertApprovalRequestBinding(parsed, expected.request);
  const bindings = new NodeWasmBindings();
  if (typeof bindings.validateSessionGrant !== "function") refuse("Invitation approval could not be verified; no invitation was sent.");
  let proof;
  try {
    proof = bindings.validateSessionGrant({
      delegationHeader: { Authorization: header.Authorization },
      delegationCid,
      spaceId,
      jwk: key,
      address,
      chainId: data.chainId,
      siwe,
      signature
    });
  } catch {
    refuse("OpenKey did not return a complete, verifiable invitation approval; no invitation was sent.");
  }
  if (!proof.verifiedRecap?.length || typeof proof.expiresAt !== "string") refuse("The invitation approval has no signed authority; no invitation was sent.");
  const ownerDid = `did:pkh:eip155:${data.chainId}:${address}`;
  if (normalizePkhIdentifier(ownerDid) !== normalizePkhIdentifier(expected.ownerDid)) {
    refuse("The approval was given by a different account than this profile's owner; no invitation was sent.");
  }
  const permissions = proof.verifiedRecap.map((entry) => {
    const service = entry.service.startsWith("tinycloud.") ? entry.service : `tinycloud.${entry.service}`;
    return {
      service,
      space: entry.space,
      path: entry.path,
      actions: entry.actions.map((action) => action.includes("/") ? action : `${service}/${action}`),
      ...entry.caveats?.length ? { caveats: [...entry.caveats] } : {}
    };
  });
  const issuedAt = parsed.issuedAt;
  const shareId = invitationKeyFromGrant(permissions, { ownerDid, issuedAt, expiresAt: proof.expiresAt, acceptanceExpiresAt: expected.acceptanceExpiresAt, now: expected.now });
  return { shareId, ownerDid, issuedAt, expiresAt: proof.expiresAt, permissions };
}

// src/auth/approval-request.ts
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
function approvalCommandIntent(request) {
  return "auth-grant:" + createHash2("sha256").update(canonicalJson(request)).digest("hex");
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
  for (const path of [localGrantArtifactsPath(profile), grantHistoryPath(profile), profilePath2(profile)]) {
    const handle = await open2(path, "r");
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
    const entries = await readJson(join2(profilePath2(profile), STATE_FILE)) ?? [];
    const matching = entries.filter((item) => item.commandIntent === approvalCommandIntent(request));
    if (matching.length !== 1 || matching[0].requestId !== acquired.requestId) throw invalid("Ambiguous command approval.");
    const entry = matching[0];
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
    const entries = await readJson(join2(profilePath2(profile), STATE_FILE)) ?? [];
    const matching = entries.filter((item) => item.commandIntent === approvalCommandIntent(request));
    if (matching.length !== 1 || matching[0].requestId !== acquired.requestId) throw invalid("Ambiguous command approval.");
    const entry = matching[0];
    await verifyApprovalCommand(profile, entry, request, result);
    if (entry.command && canonicalJson(entry.command.result) !== canonicalJson(JSON.parse(JSON.stringify(result)))) {
      throw invalid("A different result is already saved for this command.");
    }
    entry.command = { request, result };
    await writeJsonDurable(join2(profilePath2(profile), STATE_FILE), entries);
    await persistCommandFiles(profile, result);
    acquisitions.set(approval, entry);
  }, { requireProfile: true });
}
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
async function updatePending(profile, update) {
  await ProfileManager.withLock(profile, async () => {
    const directory = await ProfileManager.ensureProfileDir(profile);
    const path = join2(directory, STATE_FILE);
    await writeJsonDurable(path, update(await readJson(path) ?? []));
  }, { requireProfile: true });
}
async function activePending(profile) {
  const path = join2(profilePath2(profile), STATE_FILE);
  if (!(await readJson(path))?.length) return [];
  return ProfileManager.withLock(profile, async () => {
    const entries = await readJson(path) ?? [];
    const now = Date.now();
    const active = entries.filter((entry) => {
      const expiry = entry.command ? entry.command.result.expiry : entry.resultExpiresAt;
      return expiry === void 0 || !(Date.parse(expiry) <= now);
    });
    if (active.length !== entries.length) await writeJsonDurable(path, active);
    return active;
  }, { requireProfile: true });
}
async function pendingApprovalKey(profile) {
  const entries = await activePending(profile);
  return entries.find((entry) => entry.commandIntent === void 0 && !entry.committed)?.signingKey;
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
function approvalSessionProof(entry, action, resultRef = "", ackId = "") {
  const jwk = entry.signingKey;
  const jkt = createHash2("sha256").update(JSON.stringify({ crv: "Ed25519", kty: "OKP", x: jwk.x })).digest("base64url");
  const path = action === "discover" ? `/api/approval-requests/${entry.requestId}/result` : `/api/approval-results/${resultRef}/${action}`;
  const header = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: jkt, typ: "openkey-session-proof+jwt" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    client_id: "openkey-approval-result-v1",
    cred_hash: createHash2("sha256").update(JSON.stringify([action, entry.requestId, entry.bodyCid, resultRef, ackId])).digest("base64url"),
    htm: "POST",
    htu: entry.apiOrigin + path,
    iat: Math.floor(Date.now() / 1e3),
    jti: randomBytes(24).toString("base64url")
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
async function throwRemoteError(profile, entry, response, action) {
  const body = await response.clone().json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code : "";
  if (code === "expired_request" && body?.status === "denied") {
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
    throw new CLIError(
      "APPROVAL_REQUEST_DECLINED",
      `The owner declined the OpenKey approval request for profile "${profile}". Nothing was shared and no session was saved.`,
      ExitCode.PERMISSION_DENIED,
      { hint: `If the owner changes their mind, run ${safeRerunPhrase()} to create a new approval link.` }
    );
  }
  if (code === "expired_request") {
    throw await expiredRequest(profile, entry, true);
  }
  if (code === "expired_result") {
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
    throw new CLIError(
      "APPROVAL_RESULT_EXPIRED",
      `The approved OpenKey result for profile "${profile}" expired before it was saved and has been cleared.`,
      ExitCode.AUTH_REQUIRED,
      { hint: `Run ${safeRerunPhrase()} to request a fresh approval.` }
    );
  }
  if (code === "acknowledged") {
    throw new CLIError("APPROVAL_RESULT_ACKNOWLEDGED", "OpenKey has acknowledged this result; its local commit may already be complete.", ExitCode.PENDING);
  }
  if (code === "not_found") {
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
    const noun = action === "discover" ? "request" : "result";
    throw new CLIError(
      action === "discover" ? "APPROVAL_REQUEST_NOT_FOUND" : "APPROVAL_RESULT_NOT_FOUND",
      `The previous OpenKey approval ${noun} for profile "${profile}" is no longer on OpenKey (expired or cleaned up) and has been cleared.`,
      ExitCode.AUTH_REQUIRED,
      { hint: `Run ${safeRerunPhrase()} to create a new approval link.` }
    );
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
function verifyPendingResult(entry, key) {
  if (!entry.resultRef || !entry.resultEnvelope) throw invalid("No encrypted approval result is available.");
  let seen;
  try {
    const signer = signerFromJwk(key);
    const relay = createECDH("prime256v1");
    relay.setPrivateKey(Buffer.from(entry.relayPrivateKey, "base64url"));
    const opened = decryptRelayResult(entry.resultEnvelope, entry.requestId, relay);
    seen = opened.delegation;
    if (opened.resultVersion !== 1 || opened.requestId !== entry.requestId || opened.requestDigest !== entry.bodyCid || opened.requesterDid !== entry.request.issuer || opened.targetDid !== entry.request.targetDid || signer.did !== entry.request.issuer || typeof opened.ownerDid !== "string" || typeof opened.delegationExpiresAt !== "string" || !Number.isFinite(Date.parse(opened.delegationExpiresAt)) || new Date(opened.delegationExpiresAt).toISOString() !== opened.delegationExpiresAt || !opened.delegation || typeof opened.delegation !== "object") throw invalid("Encrypted result binding does not match this request.");
    const delegation = opened.delegation;
    if (entry.request.context) {
      if (entry.expectedOwner === void 0) throw invalid("An invitation approval needs the profile's own account to check it against.");
      const grant = verifyInvitationGrant(delegation, key, {
        targetDid: entry.request.targetDid,
        ownerDid: entry.expectedOwner,
        request: { requestId: entry.requestId, bodyCid: entry.bodyCid },
        acceptanceExpiresAt: entry.request.context.acceptanceExpiresAt
      });
      if (grant.ownerDid.toLowerCase() !== opened.ownerDid.toLowerCase() || grant.expiresAt !== opened.delegationExpiresAt) {
        throw invalid("Result owner or expiry differs from its signed delegation.");
      }
      return { delegation, session: { ownerDid: grant.ownerDid, permissions: grant.permissions, expiresAt: grant.expiresAt } };
    }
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
  return entry.request.context === void 0 ? entry.expectedOwner : void 0;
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
  options.onApprovalRequest?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt, ...ownerNotice === void 0 ? {} : { ownerNotice } });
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
async function expiredRequest(profile, entry, drop) {
  const rerun = safeRerunPhrase();
  if (drop) {
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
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
async function pauseBetweenAttempts(profile, entry, approvalWait, reached = false) {
  if (!approvalWait) {
    await wait(2e3);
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
    if (!reached && now() >= Date.parse(entry.requestExpiresAt)) throw await expiredRequest(profile, entry, lapsedPastRetention(entry, now()));
    throw pendingApproval(entry, approvalWait, false, profile);
  }
  await (approvalWait.sleep ?? ((ms) => wait(ms)))(Math.min(APPROVAL_POLL_INTERVAL_MS, remaining));
}
async function acquireApprovalRequest(_did, options) {
  const profile = options.profileName;
  if (!profile || !options.jwk || !options.host || !options.permissions?.length && !options.invitationContext || options.invitationContext && !options.expectedOwner) {
    throw new CLIError("APPROVAL_REQUEST_CONTEXT_REQUIRED", "Approval requires a profile, session key, host and permissions.", ExitCode.USAGE_ERROR);
  }
  const signingKey = options.jwk;
  const approvalWait = options.approvalWait;
  const signer = signerFromJwk(signingKey);
  const openkeyOrigin = configuredOrigin(options.openkeyHost ?? DEFAULT_OPENKEY_HOST, "OpenKey");
  const apiOrigin = configuredOrigin(options.openkeyApiHost ?? process.env.TC_OPENKEY_API_HOST ?? (openkeyOrigin === DEFAULT_OPENKEY_HOST ? DEFAULT_OPENKEY_DEVICE_API_HOST : openkeyOrigin), "OpenKey API");
  const linkApiOrigin = configuredOrigin(process.env.TC_LINKS_API_ORIGIN ?? DEFAULT_LINKS_API_ORIGIN, "Links API");
  const context = options.invitationContext;
  const targetPublicJwk = {
    kty: signingKey.kty,
    crv: signingKey.crv,
    x: signingKey.x
  };
  const spec = context ? buildShareInvitationApprovalSpec({ targetDid: signer.did, targetPublicJwk, nodeOrigin: options.host, context, now: Date.now() }) : {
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
    }
  };
  if (options.commandIntent !== void 0 && !/^auth-grant:[0-9a-f]{64}$/.test(options.commandIntent)) {
    throw invalid("Invalid approval command intent.");
  }
  const matching = (await activePending(profile)).filter((item) => {
    if (item.commandIntent !== options.commandIntent) return false;
    const { resultEncryptionPublicJwk: _, permissions: priorPermissions, ...prior } = item.request;
    const { permissions: nextPermissions, ...nextRaw } = spec;
    const next = context ? { ...nextRaw, grantLifetimeSeconds: prior.grantLifetimeSeconds, suggestedLifetimeSeconds: prior.suggestedLifetimeSeconds } : nextRaw;
    if (canonicalJson(prior) !== canonicalJson(next) || item.apiOrigin !== apiOrigin || item.linkApiOrigin !== linkApiOrigin || item.openkeyOrigin !== openkeyOrigin || priorPermissions.length !== nextPermissions.length) return false;
    let owner;
    try {
      owner = item.resultEnvelope ? verifyPendingResult(item, signingKey).session.ownerDid : item.expectedOwner;
    } catch (error) {
      if (error instanceof CLIError && error.code === "AUTH_EXPIRED") return false;
      throw error;
    }
    if ((item.expectedOwner !== void 0 || options.expectedOwner !== void 0) && (!owner || !options.expectedOwner || normalizePkhIdentifier(owner) !== normalizePkhIdentifier(options.expectedOwner))) return false;
    return priorPermissions.every(({ space, ...permission }, index) => {
      const { space: nextSpace, ...nextPermission } = nextPermissions[index];
      return canonicalJson(permission) === canonicalJson(nextPermission) && (owner ? sameLoginSpace(space, nextSpace, owner) : space === nextSpace);
    });
  });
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
  if (!entry) {
    const relay = createECDH("prime256v1");
    relay.generateKeys();
    const request = { ...spec, resultEncryptionPublicJwk: relayPublicJwkOf(relay) };
    const created = await createApprovalRequest({
      request,
      issuerKey: signer,
      apiOrigin: linkApiOrigin,
      openkeyOrigin,
      ...context ? { expiresAt: new Date(context.acceptanceExpiresAt) } : {}
    });
    const profileKey = await ProfileManager.getKey(profile);
    entry = {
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
      ackId: randomUUID(),
      ...options.invitationMeta === void 0 ? {} : { invitationMeta: options.invitationMeta },
      ...options.commandIntent === void 0 ? {} : { commandIntent: options.commandIntent }
    };
    await updatePending(profile, (items) => [...items, entry]);
  }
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
    for (; ; ) {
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
      if (!response.ok && await discoverRefusedAsExpired(entry, response, (approvalWait?.now ?? Date.now)())) {
        throw await expiredRequest(profile, entry, true);
      }
      if (!response.ok) await throwRemoteError(profile, entry, response, "discover");
      let discovered;
      try {
        discovered = await response.json();
      } catch (error) {
        if (!approvalWait || !bodyCutOff(error)) throw error;
        await pauseBetweenAttempts(profile, entry, approvalWait, true);
        continue;
      }
      if (typeof discovered.resultRef !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(discovered.resultRef) || typeof discovered.expiresAt !== "string" || !Number.isFinite(Date.parse(discovered.expiresAt))) {
        throw invalid("Invalid approval result reference.");
      }
      entry.resultRef = discovered.resultRef;
      entry.resultExpiresAt = discovered.expiresAt;
      await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item));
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
async function completeApprovalResult(profile, delegation) {
  if (delegation) await dropCommittedDelegation(profile, delegation);
  const acquired = delegation ? acquisitions.get(delegation) : void 0;
  const entries = acquired ? [acquired] : await activePending(profile);
  for (const entry of entries) {
    if (!acquired && entry.commandIntent !== void 0) continue;
    if (!entry.resultRef || !entry.resultEnvelope) continue;
    let saved = false;
    let expired = false;
    let ackKey;
    await ProfileManager.withLock(profile, async () => {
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
        await syncAuthCredentialFiles(profilePath2(profile));
        await ProfileManager.setProfileDurable(profile, current);
        saved = true;
      } else {
        const grants = await loadAdditionalDelegations(profile);
        const stored = grants.find((item) => item.delegation.cid === verifiedDelegation.delegationCid && item.delegation.siweProof?.siwe === verifiedDelegation.siwe && item.delegation.siweProof?.signature === verifiedDelegation.signature);
        if (stored) {
          const file = await open2(additionalDelegationsPath(profile), "r");
          try {
            await file.sync();
          } finally {
            await file.close();
          }
          const directory = await open2(profilePath2(profile), "r");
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
      if (saved) {
        entry.committed = true;
        ackKey = key;
        delete entry.signingKey;
        await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item));
      }
    }, { requireProfile: true });
    if (expired) continue;
    if (!saved || !ackKey) {
      if (acquired) throw invalid("Approval has not been durably saved; no ACK was sent.");
      continue;
    }
    if (entry.acknowledged) continue;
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
async function pendingInvitationContext(profile, match) {
  const now = match.now ?? Date.now();
  return (await activePending(profile)).flatMap((entry) => entry.request.context ? [{ context: entry.request.context, entry }] : []).find(({ context, entry }) => context.recipientEmail === match.recipientEmail && context.subjectKind === match.subjectKind && context.subjectName === match.subjectName && Date.parse(context.acceptanceExpiresAt) > now && entry.invitationMeta?.contentSha256 === match.contentSha256 && (context.accessExpiresAt === match.accessExpiresAt || match.requestedDurationMs !== void 0 && entry.invitationMeta?.requestedDurationMs === match.requestedDurationMs && Date.parse(context.accessExpiresAt) < Date.parse(match.accessExpiresAt) && Date.parse(context.accessExpiresAt) > now + 6e4))?.context;
}
async function takeInvitationApproval(profile, delegation) {
  const entry = acquisitions.get(delegation);
  if (!entry?.request.context || !entry.resultRef) throw invalid("This is not an invitation approval that has a result.");
  const profileKey = await ProfileManager.getKey(profile);
  const key = entry.signingKey ?? profileKey;
  if (!key || signerFromJwk(key).did !== entry.request.targetDid) throw invalid("The approval was not requested by this profile's key.");
  let present = false;
  await updatePending(profile, (items) => {
    present = items.some((item) => item.requestId === entry.requestId);
    return items.filter((item) => item.requestId !== entry.requestId);
  });
  if (!present) throw invalid("This invitation approval was already used; request a new one.");
  try {
    await post(entry, "ack", key);
  } catch {
  }
}
function invitationGrantOf(delegation, key) {
  const entry = acquisitions.get(delegation);
  if (!entry?.request.context || entry.expectedOwner === void 0) throw invalid("This is not an invitation approval for this profile.");
  return verifyInvitationGrant(delegation, key, {
    targetDid: entry.request.targetDid,
    ownerDid: entry.expectedOwner,
    request: { requestId: entry.requestId, bodyCid: entry.bodyCid },
    acceptanceExpiresAt: entry.request.context.acceptanceExpiresAt
  });
}

// src/auth/browser-auth.ts
async function startAuthFlow(did, options = {}) {
  assertNoCaveatLimits(options.permissions);
  if (options.paste) {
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
      JSON.stringify(publicJwk(options.jwk))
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
  if (/^[a-z2-7]{4}-[a-z2-7]{4}$/i.test(trimmed)) {
    if (!options.jwk) throw new Error("A CLI session key is required to retrieve a delegation.");
    const localJwk = publicJwk(options.jwk);
    const saved = options.profileName === void 0 ? void 0 : await pendingDelegationFor(options.profileName, trimmed);
    if (saved !== void 0) {
      try {
        assertBoundToKey(saved, did, localJwk);
      } catch (error) {
        await dropPendingDelegationFor(options.profileName, trimmed);
        throw error;
      }
      return saved;
    }
    const apiHost = process.env.TC_OPENKEY_API_HOST ?? options.openkeyApiHost ?? (options.openkeyHost && options.openkeyHost !== DEFAULT_OPENKEY_HOST ? options.openkeyHost : DEFAULT_OPENKEY_DEVICE_API_HOST);
    const response = await fetch(`${apiHost.replace(/\/$/, "")}/api/delegation-codes/${trimmed.toLowerCase()}`, {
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
      if (stored?.x === localJwk.x) await savePendingDelegation(options.profileName, trimmed, parsed);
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
  const rl = createInterface({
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

// src/auth/login-commit.ts
import { lstat } from "fs/promises";
import { join as join3 } from "path";
import { REPLICA_LOGOUT_PENDING_FILE } from "@tinycloud/node-sdk";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { isLocalOwnerProfile, ownerSessionLacksProof } from "@tinycloud/operations/profile";
import { ProfileLockTimeoutError, profilePath as profilePath3 } from "@tinycloud/operations/state";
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
      await lstat(join3(profilePath3(profileName), REPLICA_LOGOUT_PENDING_FILE));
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
        await syncAuthCredentialFiles(profilePath3(profileName));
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
import { rmdir } from "fs/promises";
import { profilePath as profilePath4 } from "@tinycloud/operations/state";
var heldOnlyInMemory = (site) => site.storedKey === null || canonicalJson(site.storedKey) !== canonicalJson(site.key);
async function discardRefusedApproval(site, error, result) {
  if (!isPermanentRefusal(error)) return false;
  if (result === void 0 && !wasRefusedAfterApproval(error)) return false;
  const delegation = result ?? carriedDelegation(error);
  let outcome = { kind: "kept" };
  try {
    if (delegation !== void 0) {
      await dropCommittedDelegation(site.profileName, delegation);
      const { dropRefusedApproval: dropRefusedApproval2 } = await import("./approval-request-B7S44AIB.js");
      await dropRefusedApproval2(site.profileName, delegation);
    }
    if (heldOnlyInMemory(site)) {
      const { approvalHoldsKey: approvalHoldsKey2 } = await import("./approval-request-B7S44AIB.js");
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
      await ProfileManager.removeProfileConfig(site.profileName);
      removedProfile = true;
      const config = await ProfileManager.getConfig();
      if (config.defaultProfile === site.profileName) await ProfileManager.setConfig({ ...config, defaultProfile: created.previousDefaultProfile });
    }
    return { kind: "deleted" };
  });
  if (removedProfile) await rmdir(profilePath4(site.profileName)).catch(() => void 0);
  return outcome;
}
async function refusing(site, step) {
  const seen = {};
  try {
    return await step(seen);
  } catch (error) {
    let swept = { dropped: false, approved: false };
    if (site.rotation === true) {
      try {
        const { dropApprovalsHoldingKey: dropApprovalsHoldingKey2 } = await import("./approval-request-B7S44AIB.js");
        swept = await dropApprovalsHoldingKey2(site.profileName, site.key.x);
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
  return createHash3("sha256").update(value).digest("base64url");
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
    jwk = publicJwk2(value);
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
  const link = prompt.verificationUriComplete ?? prompt.verificationUri;
  process.stderr.write(
    `Approve on your phone: ${link} (code ${prompt.userCode})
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
  const deviceSecret = randomBytes2(32).toString("base64url");
  const codeVerifier = randomBytes2(32).toString("base64url");
  const relayKey = createECDH2("prime256v1");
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
  const wait2 = input.wait ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  while (Date.now() < deadline) {
    await wait2(interval * 1e3);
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

export {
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
  invitationKeyFromGrant,
  trackApprovalResult,
  approvalRenewalOf,
  approvalRenewalChoiceOf,
  approvalResultNeedsAck,
  approvalCommandIntent,
  recoverApprovalCommand,
  commitApprovalCommand,
  grantLifetimeSeconds,
  pendingApprovalKey,
  dropRefusedApproval,
  dropApprovalsHoldingKey,
  approvalHoldsKey,
  approvalSessionProof,
  acquireApprovalRequest,
  completeApprovalResult,
  pendingInvitationContext,
  takeInvitationApproval,
  invitationGrantOf,
  startAuthFlow,
  buildAuthUrl,
  validateDelegationCallbackPayload,
  delegationFromInput
};
//# sourceMappingURL=chunk-JILVTXZC.js.map