import { createECDH, createHash, createPrivateKey, randomBytes, randomUUID, sign } from "node:crypto";
import { lstat, open, rm } from "node:fs/promises";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { tryOpenBrowser } from "../lib/browser.js";
import { normalizePkhIdentifier } from "../lib/space.js";
import { additionalDelegationsPath, profilePath } from "@tinycloud/operations/state";
import { checkApprovalResultBinding, createApprovalRequest, DEFAULT_LINKS_API_ORIGIN, LINK_TYPE_SPECS, signerFromJwk, type ApprovalRenewal, type Ed25519PrivateJwk, type LinkRecord, type OpenKeyApprovalRequestV1 } from "@tinycloud/share-envelope/links";
import { principalDidEquals, REPLICA_LOGOUT_PENDING_FILE, type AuthDelegationArtifact, type AuthRequestArtifact, type PermissionEntry } from "@tinycloud/node-sdk";
import { canonicalizeRecapCaveats, parseSignedCompactUcanAttenuation } from "@tinycloud/sdk-core";
import { admitOwnerRenewalLease, RENEWAL_LEASE_ORIGINAL_EXPIRED, RENEWAL_RENEWER_CHANGED } from "@tinycloud/sdk-core/delegations/renewal";
import { RENEWAL_ADMISSION_LEAD_MS, verifyOwnerRenewalLease } from "@tinycloud/sdk-core/delegations/renewal-receipt";
import { ProfileManager } from "../config/profiles.js";
import { readJson, writeJsonDurable, syncAuthCredentialFiles } from "../config/storage.js";
import { DEFAULT_OPENKEY_HOST, DEFAULT_OPENKEY_DEVICE_API_HOST, ExitCode } from "../config/constants.js";
import type { ProfileConfig } from "../config/types.js";
import { CLIError } from "../output/errors.js";
import { loadAdditionalDelegations } from "../lib/permissions.js";
import * as commandGrants from "../lib/permissions.js";
import { entriesForSigning, finalizeSigningEntries } from "../lib/apps-agent-preset.js";
import type { AuthFlowOptions, DelegationData } from "./browser-auth.js";
import { dropCommittedDelegation } from "./pending-code.js";
import { carryRefusedDelegation, isPermanentRefusal, markMaybeGranted } from "./refusal.js";
import { decryptRelayResult, relayPublicJwkOf } from "./device-auth.js";
import { canonicalJson, parseRequestedExpiry, sameLoginSpace, verifyScopedLogin } from "./scoped-login.js";
import { APPROVAL_POLL_INTERVAL_MS, approvalLimitMs, approvalPendingError, approvalRequestTimeoutMs, firstCheckTimeoutMs, type ApprovalWait } from "./approval-wait.js";
import { safeRerunPhrase } from "./next-line.js";
import { ownerLinkNotice } from "./owner-notice.js";
import {
  approvalMatchHash,
  CoordLockTimeoutError,
  evictApprovalRetirement,
  lookupApprovalRetirement,
  recordApprovalRetirement,
  retirementError,
  withApprovalMatchLock,
  type ApprovalRetirementCode,
} from "./approval-coordination.js";

/** Thrown internally when a concurrent caller already installed the requested grant. */
export class ApprovalAlreadySatisfiedError extends Error {
  constructor() {
    super("Approval request was already satisfied by an installed grant.");
    this.name = "ApprovalAlreadySatisfiedError";
  }
}

interface PendingApproval {
  version: 1;
  request: OpenKeyApprovalRequestV1;
  requestId: string;
  bodyCid: string;
  approvalUrl: string;
  requestExpiresAt: string;
  record: LinkRecord;
  apiOrigin: string;
  linkApiOrigin: string;
  openkeyOrigin: string;
  signingKey?: Ed25519PrivateJwk;
  relayPrivateKey: string;
  expectedOwner?: string;
  resultRef?: string;
  resultExpiresAt?: string;
  resultEnvelope?: unknown;
  ackId: string;
  committed?: boolean;
  commandIntent?: string;
  command?: { request: AuthRequestArtifact; result: AuthDelegationArtifact };
  acknowledged?: boolean;
  /**
   * A code-handoff request (`--paste`): the random claim its approval code is redeemed with, kept only here (mode 0600).
   * OpenKey binds the code to the first claim that redeems it, so a code read by anyone else is of no use to them.
   */
  codeClaim?: string;
}
/** Carry transport completion alongside a verified portable grant, never inside its signed claims. */
export function trackApprovalResult(source: object, verified: object): void {
  const entry = acquisitions.get(source);
  if (entry) acquisitions.set(verified, entry);
}

const acquisitions = new WeakMap<object, PendingApproval>();
/** The `--timeout` a request was acquired under; its acknowledgement is bounded by the same limit. */
const approvalWaits = new WeakMap<PendingApproval, ApprovalWait>();
/** The owner renewal lease that came with an acquired delegation, verified and admitted, until the login saves it. */
const renewals = new WeakMap<object, ApprovalRenewal>();

/** The verified renewal lease an approval result carried for this delegation, if it carried one. */
export function approvalRenewalOf(delegation: object): ApprovalRenewal | undefined {
  return renewals.get(delegation);
}

/** The owner's answer to the lease this delegation's request asked for; undefined when the request asked for none. */
export function approvalRenewalChoiceOf(delegation: object): "leased" | "finite" | undefined {
  if (!acquisitions.get(delegation)?.request.renewal) return undefined;
  return renewals.has(delegation) ? "leased" : "finite";
}

/** Remote results require the durable login commit before their delivery can be acknowledged. */
export function approvalResultNeedsAck(delegation: object): boolean {
  return acquisitions.has(delegation);
}
const STATE_FILE = "approval-pending.json";
/**
 * How long a link stays open when the profile names its owner: the links service maximum, 24 hours. Only that owner's
 * approval is accepted, so the link can wait for them. A link without a named owner keeps the service default, one hour.
 */
const PINNED_OWNER_LINK_LIFE_MS = LINK_TYPE_SPECS["openkey-approval-request"].maxLifeSeconds * 1000;

/** Local identity of the complete prepared request, independent of file spelling. */
export function approvalCommandIntent(request: AuthRequestArtifact): string {
  return "auth-grant:" + createHash("sha256").update(canonicalJson(request)).digest("hex");
}

async function commandParent(profile: string, entry: PendingApproval) {
  const key = await ProfileManager.getKey(profile) as Ed25519PrivateJwk | null;
  const current = await ProfileManager.getProfile(profile);
  if (!key || current.authSignedOut === true || signerFromJwk(key).did !== entry.request.targetDid ||
    !principalDidEquals(current.sessionDid ?? current.did, entry.request.targetDid)) {
    throw invalid("The command's profile or signing key changed.");
  }
  const verified = verifyPendingResult(entry, key);
  if (current.ownerDid?.toLowerCase() !== verified.session.ownerDid.toLowerCase()) throw invalid("The command's owner changed.");
  return verified;
}

async function verifyApprovalCommand(profile: string, entry: PendingApproval, request: AuthRequestArtifact,
  result: AuthDelegationArtifact, checkedParent?: ReturnType<typeof verifyPendingResult>): Promise<void> {
  const parent = checkedParent ?? await commandParent(profile, entry);
  if (entry.commandIntent !== approvalCommandIntent(request) || result.kind !== "tinycloud.auth.delegation" ||
    result.version !== 1 || result.requestId !== request.requestId || result.delegationCid !== result.delegation.cid ||
    result.prompted !== true) throw invalid("Saved grant does not match this prepared command.");
  const requested = finalizeSigningEntries(await commandGrants.resolvePermissionSpaces(entriesForSigning(request.requested), profile));
  if (canonicalJson(result.permissions) !== canonicalJson(requested)) throw invalid("Saved grant permissions changed.");
  const authorization = result.delegation.delegationHeader.Authorization.replace(/^Bearer /i, "");
  const signed = parseSignedCompactUcanAttenuation(authorization, result.delegationCid);
  const payload = JSON.parse(Buffer.from(authorization.split(".")[1]!, "base64url").toString("utf8")) as { prf?: unknown; exp?: unknown };
  if (!principalDidEquals(signed.payload.iss, entry.request.targetDid) ||
    !principalDidEquals(signed.payload.aud, request.sessionDid) ||
    !principalDidEquals(result.delegation.delegateDID, request.sessionDid) ||
    !Array.isArray(payload.prf) || payload.prf.length !== 1 || payload.prf[0] !== parent.delegation.delegationCid ||
    typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now() ||
    payload.exp * 1000 > Date.parse(parent.session.expiresAt) ||
    new Date(payload.exp * 1000).toISOString() !== result.expiry ||
    new Date(String(result.delegation.expiry)).toISOString() !== result.expiry ||
    result.delegation.host !== entry.request.nodeOrigin) throw invalid("Saved child grant does not bind the signed parent and requester.");
  // Read tuples only after the existing compact verifier checks signature and CID.
  const tuples = Object.entries(signed.payload.att).flatMap(([resource, abilities]) => {
    const match = /^(?:tinycloud:\/\/([^/]+)|(tinycloud:[^/]+))\/([^/]+)(?:\/|$)(.*)$/.exec(resource);
    if (!match) throw invalid("Saved child has an unsupported signed resource.");
    return Object.entries(abilities).map(([action, caveats]) => ({
      space: match[1] ?? match[2], service: "tinycloud." + match[3], path: match[4], action,
      caveats: canonicalizeRecapCaveats(caveats as Record<string, unknown>[]),
    }));
  });
  for (const permission of requested) for (const action of permission.actions) {
    const index = tuples.findIndex((tuple) => tuple.service === permission.service && tuple.path === permission.path &&
      tuple.action === action && sameLoginSpace(tuple.space, permission.space, parent.session.ownerDid) &&
      tuple.caveats === canonicalizeRecapCaveats(permission.caveats));
    if (index < 0) throw invalid("Saved child does not contain the exact requested authority.");
    tuples.splice(index, 1);
  }
  if (tuples.length) throw invalid("Saved child contains authority outside the prepared request.");
}

async function syncCommandFiles(profile: string, result: AuthDelegationArtifact): Promise<void> {
  const stored = (await commandGrants.loadLocalGrantArtifacts(profile)).find((item) => item.delegationCid === result.delegationCid);
  const history = (await commandGrants.readGrantHistory(profile)).find((item) => item.delegationCid === result.delegationCid &&
    item.source === "cli" && item.expiry === result.expiry && canonicalJson(item.addedCaps) === canonicalJson(result.permissions));
  if (!stored || canonicalJson(JSON.parse(JSON.stringify(stored.delegation))) !==
    canonicalJson(JSON.parse(JSON.stringify(result.delegation))) || !history) {
    throw invalid("The verified command result and history have not both been saved.");
  }
  for (const path of [commandGrants.localGrantArtifactsPath(profile), commandGrants.grantHistoryPath(profile), profilePath(profile)]) {
    const handle = await open(path, "r");
    try { await handle.sync(); } finally { await handle.close(); }
  }
}

async function persistCommandFiles(profile: string, result: AuthDelegationArtifact): Promise<void> {
  await commandGrants.appendLocalGrantArtifact(profile, result.delegation);
  if (!(await commandGrants.readGrantHistory(profile)).some((item) => item.delegationCid === result.delegationCid)) {
    await commandGrants.appendGrantHistory(profile, { addedCaps: result.permissions, source: "cli",
      delegationCid: result.delegationCid, expiry: result.expiry });
  }
  await syncCommandFiles(profile, result);
}

/** A retry returns the saved child, not a newly minted delegation. */
export async function recoverApprovalCommand(profile: string, approval: object,
  request: AuthRequestArtifact): Promise<AuthDelegationArtifact | undefined> {
  const acquired = acquisitions.get(approval);
  if (!acquired) return undefined;
  return ProfileManager.withLock(profile, async () => {
    const entries = await readJson<PendingApproval[]>(join(profilePath(profile), STATE_FILE)) ?? [];
    const entry = matchAcquiredCommand(entries, acquired, request);
    if (!entry.command) return undefined;
    if (canonicalJson(entry.command.request) !== canonicalJson(request)) throw invalid("Prepared command changed.");
    await verifyApprovalCommand(profile, entry, request, entry.command.result);
    await persistCommandFiles(profile, entry.command.result);
    acquisitions.set(approval, entry);
    return entry.command.result;
  }, { requireProfile: true });
}

/** Save result, history, signed parent binding and stable ACK intent before any ACK. */
export async function commitApprovalCommand(profile: string, approval: object,
  request: AuthRequestArtifact, result: AuthDelegationArtifact): Promise<void> {
  const acquired = acquisitions.get(approval);
  if (!acquired) throw invalid("Command approval is not tracked.");
  await ProfileManager.withLock(profile, async () => {
    const entries = await readJson<PendingApproval[]>(join(profilePath(profile), STATE_FILE)) ?? [];
    const entry = matchAcquiredCommand(entries, acquired, request);
    await verifyApprovalCommand(profile, entry, request, result);
    if (entry.command && canonicalJson(entry.command.result) !== canonicalJson(JSON.parse(JSON.stringify(result)))) {
      throw invalid("A different result is already saved for this command.");
    }
    entry.command = { request, result };
    await writeJsonDurable(join(profilePath(profile), STATE_FILE), entries);
    await persistCommandFiles(profile, result);
    acquisitions.set(approval, entry);
  }, { requireProfile: true });
}

function matchAcquiredCommand(entries: PendingApproval[], acquired: PendingApproval, request: AuthRequestArtifact): PendingApproval {
  const intent = approvalCommandIntent(request);
  const now = Date.now();
  // A result retained only for retirement must not make a newly acquired command ambiguous.
  const matching = entries.filter((item) => item.commandIntent === intent &&
    (item.requestId === acquired.requestId || !isUncommittedResultExpired(item, now)));
  if (matching.length !== 1 || matching[0]!.requestId !== acquired.requestId) throw invalid("Ambiguous command approval.");
  return matching[0]!;
}

const PENDING_LOCK_TIMEOUT_MS = 15_000;
const RETIRE_PERSIST_GRACE_MS = 5_000;

function invalid(message: string): CLIError {
  return new CLIError("APPROVAL_RESULT_INVALID", message, ExitCode.PERMISSION_DENIED);
}
export function configuredOrigin(value: string, label: string): string {
  let url: URL;
  try { url = new URL(value); } catch { throw invalid(`${label} must be an origin.`); }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))) {
    throw invalid(`${label} must be an HTTPS origin or a loopback HTTP origin.`);
  }
  return url.origin;
}
export function grantLifetimeSeconds(expiry: AuthFlowOptions["expiry"]): number {
  const durationMs = typeof expiry === "string" && /^\d+s$/.test(expiry)
    ? Number(expiry.slice(0, -1)) * 1000
    : parseRequestedExpiry(expiry ?? "7d").durationMs;
  const seconds = Math.floor(durationMs / 1000);
  if (!Number.isSafeInteger(seconds) || seconds < 60) throw invalid("Invalid requested grant lifetime.");
  return seconds;
}

async function writePending(path: string, entries: PendingApproval[]): Promise<void> {
  if (entries.length === 0) {
    await rm(path, { force: true });
    const parent = await open(dirname(path), "r").catch(() => undefined);
    if (parent) {
      try { await parent.sync(); } finally { await parent.close(); }
    }
    return;
  }
  await writeJsonDurable(path, entries);
}

async function updatePending(
  profile: string,
  update: (pending: PendingApproval[]) => PendingApproval[],
  beforeWrite?: () => Promise<void>,
): Promise<void> {
  await ProfileManager.withLock(profile, async () => {
    await beforeWrite?.();
    const directory = await ProfileManager.ensureProfileDir(profile);
    const path = join(directory, STATE_FILE);
    const before = await readJson<PendingApproval[]>(path) ?? [];
    const after = update(before);
    await writePending(path, after);
  }, { requireProfile: true, timeoutMs: PENDING_LOCK_TIMEOUT_MS });
}

function isPendingEntryActive(entry: PendingApproval, now: number): boolean {
  // An invitation request an earlier release kept here is no login request (share invitations are approved in @tinycloud/operations now).
  if (entry.request.context !== undefined) return false;
  // A code-handoff request (`--paste --renew`) that holds its own key (a rotation's staged key) and never got an answer goes, with
  // that key, once no result can be served for it any more: its expiry plus OpenKey's result retention.
  if (entry.request.resultDelivery === "code" && entry.signingKey !== undefined && entry.resultRef === undefined &&
    entry.resultEnvelope === undefined && entry.command === undefined && lapsedPastRetention(entry, now)) return false;
  // A saved command remains recoverable until its child expires, independently of transport retention.
  const expiry = entry.command ? entry.command.result.expiry : entry.resultExpiresAt;
  return expiry === undefined || !(Date.parse(expiry) <= now);
}

function isUncommittedResultExpired(entry: PendingApproval, now: number): boolean {
  return entry.request.context === undefined && !entry.command && !entry.committed &&
    entry.signingKey === undefined && Boolean(entry.resultRef) &&
    entry.resultExpiresAt !== undefined && Date.parse(entry.resultExpiresAt) <= now;
}

// Coordinated recovery must leave expired results on disk until the matching request can retire them.
async function pendingSnapshot(profile: string): Promise<PendingApproval[]> {
  return await readJson<PendingApproval[]>(join(profilePath(profile), STATE_FILE)) ?? [];
}

async function activePending(profile: string): Promise<PendingApproval[]> {
  const path = join(profilePath(profile), STATE_FILE);
  const raw = await pendingSnapshot(profile);
  if (!raw.length) return [];
  const now = Date.now();
  // Lock-free fast path when nothing needs pruning (approval-pending.json is replaced atomically).
  if (raw.every((entry) => isPendingEntryActive(entry, now))) return raw;
  if (raw.every((entry) => isPendingEntryActive(entry, now) ||
    (isUncommittedResultExpired(entry, now) && Date.parse(entry.requestExpiresAt) > now))) {
    return raw.filter((entry) => isPendingEntryActive(entry, now));
  }
  return ProfileManager.withLock(profile, async () => {
    const entries = await readJson<PendingApproval[]>(path) ?? [];
    const lockNow = Date.now();
    const active: PendingApproval[] = [];
    let kept = 0;
    for (const entry of entries) {
      if (isPendingEntryActive(entry, lockNow)) {
        active.push(entry);
      } else if (!(isUncommittedResultExpired(entry, lockNow) && Date.parse(entry.requestExpiresAt) > lockNow)) {
        continue;
      }
      // Keep expired results for coordinated retirement without offering them to active callers.
      entries[kept++] = entry;
    }
    if (kept !== entries.length) {
      entries.length = kept;
      await writePending(path, entries);
    }
    return active;
  }, { requireProfile: true, timeoutMs: PENDING_LOCK_TIMEOUT_MS });
}

export async function pendingApprovalKey(profile: string): Promise<Ed25519PrivateJwk | undefined> {
  const entries = await activePending(profile);
  return entries.find((entry) => entry.commandIntent === undefined && !entry.committed)?.signingKey;
}

/**
 * The new key of a rotation that still waits for its approval code (`auth rotate --paste`): the saved request holds it, and it
 * is not the profile's stored key. The next `auth rotate --paste` rotates to this key, so it picks that request up.
 */
export async function pendingRotationKey(profile: string): Promise<Ed25519PrivateJwk | undefined> {
  const entries = await activePending(profile);
  const stored = await ProfileManager.getKey(profile) as { x?: unknown } | null;
  return entries.find((entry) => entry.commandIntent === undefined && !entry.committed && entry.request.resultDelivery === "code" &&
    entry.signingKey !== undefined && entry.signingKey.x !== stored?.x)?.signingKey;
}

/**
 * Whether a sign-in collected with an approval code (`init --paste`, `auth login --paste`) waits on a saved request for the
 * profile's stored key: the same command run again picks it up.
 */
export async function pendingCodeSignIn(profile: string): Promise<boolean> {
  const key = await ProfileManager.getKey(profile) as Ed25519PrivateJwk | null;
  if (!key) return false;
  const did = signerFromJwk(key).did;
  return (await activePending(profile)).some((entry) => entry.commandIntent === undefined && !entry.committed &&
    entry.request.resultDelivery === "code" && entry.request.targetDid === did);
}

/** Whether any saved approval request of the profile is for `key`: signed for its DID, or holding it. */
export async function approvalPendingFor(profile: string, key: object): Promise<boolean> {
  const did = signerFromJwk(key as Ed25519PrivateJwk).did;
  const x = (key as { x?: unknown }).x;
  return (await activePending(profile)).some((entry) => entry.request.targetDid === did || entry.signingKey?.x === x);
}

/**
 * After a rotation is committed: drop the profile's other code-handoff requests (`--paste`) that hold a key which is not the
 * stored key, such as an earlier `auth rotate --paste` that was never finished. No later run can use those keys.
 */
export async function dropStaleCodeRequestKeys(profile: string): Promise<void> {
  const stored = await ProfileManager.getKey(profile) as { x?: unknown } | null;
  if (typeof stored?.x !== "string") return;
  await updatePending(profile, (items) => items.filter((item) => item.request.resultDelivery !== "code" || item.committed === true ||
    item.signingKey === undefined || item.signingKey.x === stored.x));
}

async function forgetApproval(profile: string, entry: PendingApproval): Promise<void> {
  await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
}

/** Drop the pending request a refused result came from, with the result key and reference it holds. No-op for a result not acquired here. */
export async function dropRefusedApproval(profile: string, delegation: object): Promise<void> {
  const entry = acquisitions.get(delegation);
  if (entry) await forgetApproval(profile, entry);
}

/**
 * Forget every pending request of this profile whose saved session key is `x` (an `auth rotate` that failed: its staged key
 * exists only there). `approved`: one of them already had an approval result (the owner approved, so a grant is live), and
 * `latestEnd` is the latest that grant can end: the request's own expiry (an approval cannot come later) plus the lifetime asked.
 */
export async function dropApprovalsHoldingKey(profile: string, x: unknown): Promise<{ dropped: boolean; approved: boolean; latestEnd?: string }> {
  if (typeof x !== "string") return { dropped: false, approved: false };
  const held = (await activePending(profile)).filter((entry) => entry.signingKey?.x === x);
  if (held.length === 0) return { dropped: false, approved: false };
  await updatePending(profile, (items) => items.filter((item) => item.signingKey?.x !== x));
  const ends = held.filter((entry) => entry.resultRef !== undefined)
    .map((entry) => Date.parse(entry.requestExpiresAt) + entry.request.grantLifetimeSeconds * 1000).filter(Number.isFinite);
  return { dropped: true, approved: ends.length > 0 || held.some((entry) => entry.resultRef !== undefined),
    ...(ends.length > 0 ? { latestEnd: new Date(Math.max(...ends)).toISOString() } : {}) };
}

/** Whether a pending request of this profile still holds the session key `x` (a first sign-in's key lives only there). */
export async function approvalHoldsKey(profile: string, x: unknown): Promise<boolean> {
  return (await activePending(profile)).some((entry) => entry.signingKey?.x === x);
}

/** Existing OpenKey session proof, purpose- and exact-resource-bound by its credential hash. */
export function approvalSessionProof(entry: Pick<PendingApproval, "requestId" | "bodyCid" | "apiOrigin"> & { signingKey: Ed25519PrivateJwk },
  action: "discover" | "fetch" | "ack", resultRef = "", ackId = "", codeBinding?: readonly [codeHash: string, claimHash: string]): string {
  const jwk = entry.signingKey;
  const jkt = createHash("sha256").update(JSON.stringify({ crv: "Ed25519", kty: "OKP", x: jwk.x })).digest("base64url");
  const path = action === "discover" ? `/api/approval-requests/${entry.requestId}/result` : `/api/approval-results/${resultRef}/${action}`;
  const header = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: jkt, typ: "openkey-session-proof+jwt" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    client_id: "openkey-approval-result-v1",
    cred_hash: createHash("sha256").update(JSON.stringify([action, entry.requestId, entry.bodyCid, resultRef, ackId, ...(codeBinding ?? [])])).digest("base64url"),
    htm: "POST", htu: entry.apiOrigin + path, iat: Math.floor(Date.now() / 1000), jti: randomBytes(24).toString("base64url"),
  })).toString("base64url");
  const input = `${header}.${payload}`;
  return `${input}.${sign(null, Buffer.from(input), createPrivateKey({
    key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, d: jwk.d }, format: "jwk",
  })).toString("base64url")}`;
}

async function post(entry: PendingApproval, action: "discover" | "fetch" | "ack", signingKey: Ed25519PrivateJwk, timeoutMs = 10_000): Promise<Response> {
  const ref = action === "discover" ? "" : entry.resultRef ?? "";
  const path = action === "discover" ? `/api/approval-requests/${entry.requestId}/result` : `/api/approval-results/${ref}/${action}`;
  const body = action === "discover" ? { bodyCid: entry.bodyCid, header: entry.record.header, signature: entry.record.signature }
    : { requestId: entry.requestId, bodyCid: entry.bodyCid, ...(action === "ack" ? { ackId: entry.ackId } : {}) };
  return fetch(entry.apiOrigin + path, {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    headers: { "content-type": "application/json", "OpenKey-Session-Proof": approvalSessionProof({ requestId: entry.requestId, bodyCid: entry.bodyCid, apiOrigin: entry.apiOrigin, signingKey }, action, ref, action === "ack" ? entry.ackId : "") },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
  });
}
type RetireCallback = (
  entry: PendingApproval,
  code: ApprovalRetirementCode,
  exitCode: number,
  buildError: () => CLIError,
) => Promise<never>;

async function throwRemoteError(
  profile: string,
  entry: PendingApproval,
  response: Response,
  action: "discover" | "fetch",
  retire?: RetireCallback,
  checkSatisfied?: () => Promise<boolean>,
): Promise<never> {
  const body = await response.clone().json().catch(() => null) as { code?: unknown; status?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code : "";
  if (code === "expired_request" && body?.status === "denied") {
    // OpenKey answers a declined request like an expired one (HTTP 410 `expired_request`, openkey apps/api/src/services/approval-results.ts:86-91) and adds `status: "denied"`.
    const build = () => new CLIError(
      "APPROVAL_REQUEST_DECLINED",
      `The owner declined the OpenKey approval request for profile "${profile}". Nothing was shared and no session was saved.`,
      ExitCode.PERMISSION_DENIED,
      { hint: `If the owner changes their mind, run ${safeRerunPhrase()} to create a new approval link.` },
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
      { hint: `Run ${safeRerunPhrase()} to request a fresh approval.` },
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
    const errCode: ApprovalRetirementCode = action === "discover" ? "APPROVAL_REQUEST_NOT_FOUND" : "APPROVAL_RESULT_NOT_FOUND";
    const build = () => new CLIError(
      errCode,
      `The previous OpenKey approval ${noun} for profile "${profile}" is no longer on OpenKey (expired or cleaned up) and has been cleared.`,
      ExitCode.AUTH_REQUIRED,
      { hint: `Run ${safeRerunPhrase()} to create a new approval link.` },
    );
    if (retire) await retire(entry, errCode, ExitCode.AUTH_REQUIRED, build);
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
    throw build();
  }
  if (code === "ack_conflict") throw invalid("OpenKey rejected a conflicting approval ACK intent.");
  if (code === "request_binding" || code === "invalid_proof") {
    // From the poll (no result reference yet) the CLI cannot tell whether the owner already approved.
    const rejected = invalid("OpenKey rejected the request or requester binding.");
    throw action === "discover" ? markMaybeGranted(rejected) : rejected;
  }
  throw new CLIError(action === "discover" ? "APPROVAL_REQUEST_UNAVAILABLE" : "APPROVAL_RESULT_UNAVAILABLE",
    `OpenKey could not ${action === "discover" ? "discover this request" : "fetch this result"} (HTTP ${response.status}). Retry the command to resume.`, ExitCode.PENDING);
}

/** The approval code OpenKey shows after Approve on a code-handoff request: 8 characters, shown as `abcd-2345`. */
const APPROVAL_CODE_CHARACTERS = /^[a-z2-7]{8}$/;

/**
 * A pasted approval code in OpenKey's spelling (`abcd-2345`), or undefined when the text is not one. Case, spaces and the
 * hyphen are the typist's choice: `ABCD2345`, `abcd 2345` and `abcd-2345` are the same code.
 */
export function approvalCodeOf(input: string): string | undefined {
  const characters = input.toLowerCase().replace(/[\s-]/g, "");
  return APPROVAL_CODE_CHARACTERS.test(characters) ? `${characters.slice(0, 4)}-${characters.slice(4)}` : undefined;
}

const sha256 = (value: string): string => createHash("sha256").update(value).digest("base64url");

/**
 * Redeem a pasted approval code for this saved request only: OpenKey's request-bound redeem, signed by the request's own
 * key and the saved claim. `approved` stores the result reference; `unavailable` means OpenKey has no live code for this
 * request under that text (another request's code, a used one, or one past its five minutes).
 */
async function redeemApprovalCode(profile: string, entry: PendingApproval, signingKey: Ed25519PrivateJwk, code: string): Promise<"approved" | "unavailable"> {
  const claim = entry.codeClaim;
  if (typeof claim !== "string" || claim === "") {
    throw new CLIError("APPROVAL_STATE_INVALID",
      `The saved approval request for profile "${profile}" has no approval-code claim, so a code cannot be redeemed for it. Nothing was saved.`,
      ExitCode.USAGE_ERROR,
      { hint: `Remove ${STATE_FILE} from the profile's folder, then run the same command again: it makes a new approval link.` });
  }
  const path = `/api/approval-requests/${entry.requestId}/result`;
  const response = await fetch(entry.apiOrigin + path, {
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    headers: { "content-type": "application/json", "OpenKey-Delegation-Claim": claim,
      "OpenKey-Session-Proof": approvalSessionProof({ requestId: entry.requestId, bodyCid: entry.bodyCid, apiOrigin: entry.apiOrigin, signingKey },
        "discover", "", "", [sha256(code), sha256(claim)]) },
    body: JSON.stringify({ bodyCid: entry.bodyCid, header: entry.record.header, signature: entry.record.signature, approvalCode: code }),
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 202) return "unavailable";
  if (response.status === 404) {
    // `not_found`: OpenKey has not seen this request yet (its link was never opened), so it has no code for it either.
    // The plain check that follows registers the request and says whether it is approved.
    const body = await response.clone().json().catch(() => null) as { code?: unknown } | null;
    if (body?.code === "approval_code_unavailable" || body?.code === "not_found") return "unavailable";
  }
  return discovered(profile, entry, response);
}

/** One plain status check of a saved request: `approved` stores its result reference. */
async function checkApproval(profile: string, entry: PendingApproval, signingKey: Ed25519PrivateJwk): Promise<"approved" | "pending"> {
  const response = await post(entry, "discover", signingKey);
  if (response.status === 202) return "pending";
  return discovered(profile, entry, response);
}

/** An answer to a discover that is not "still pending": the result reference, saved, or the request's end. */
async function discovered(profile: string, entry: PendingApproval, response: Response): Promise<"approved"> {
  if (!response.ok && await discoverRefusedAsExpired(entry, response, Date.now())) throw await expiredRequest(profile, entry, true);
  if (!response.ok) await throwRemoteError(profile, entry, response, "discover");
  const found = await response.json() as { resultRef?: unknown; expiresAt?: unknown };
  if (typeof found.resultRef !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(found.resultRef) ||
    typeof found.expiresAt !== "string" || !Number.isFinite(Date.parse(found.expiresAt))) {
    throw invalid("Invalid approval result reference.");
  }
  entry.resultRef = found.resultRef;
  entry.resultExpiresAt = found.expiresAt;
  await updatePending(profile, (items) => items.map((item) => item.requestId === entry.requestId ? entry : item));
  return "approved";
}

/** How long the link stays open, from its signed expiry: "24 hours", "1 hour", or minutes in its last hour. */
export function linkLifeWords(expiresAt: string, now = Date.now()): string {
  const remaining = Date.parse(expiresAt) - now;
  // A minute of slack, so a link made a moment ago still reads as its full window.
  const hours = Math.floor((remaining + 60_000) / 3_600_000);
  if (hours >= 1) return hours === 1 ? "1 hour" : `${hours} hours`;
  const minutes = Math.max(1, Math.ceil(remaining / 60_000));
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/** The line next to the code prompt: the link, how long it stays open, and what to paste back. */
export function approvalCodeLine(approvalUrl: string, expiresAt: string, now = Date.now()): string {
  return `Open this link within ${linkLifeWords(expiresAt, now)} to approve: ${approvalUrl}. After you click Approve, paste the 8-character code back here within 5 minutes.`;
}

/** Pasted lines, read one at a time: from a terminal with a prompt, otherwise the lines on stdin until it ends. */
interface CodeInput {
  readonly interactive: boolean;
  /** The next non-empty line; undefined once the input has ended. */
  next(prompt?: string): Promise<string | undefined>;
  close(): void;
}

function codeInput(options: AuthFlowOptions): CodeInput {
  const stream = options.pasteInput?.stream ?? process.stdin;
  const interactive = options.pasteInput?.interactive ?? process.stdin.isTTY === true;
  const lines = createInterface({ input: stream, ...(interactive ? { output: process.stderr, terminal: true } : { terminal: false }) });
  const queued: string[] = [];
  let ended = false;
  let cancelled = false;
  let wake: (() => void) | undefined;
  lines.on("line", (line) => { if (line.trim() !== "") queued.push(line); wake?.(); });
  lines.on("close", () => { ended = true; wake?.(); });
  // On a terminal, readline takes Ctrl-C itself and would only pause (TC-1062).
  lines.on("SIGINT", () => { cancelled = true; lines.close(); });
  return {
    interactive,
    async next(prompt) {
      if (prompt !== undefined && interactive && !ended) { lines.setPrompt(prompt); lines.prompt(); }
      while (queued.length === 0 && !ended) await new Promise<void>((resolve) => { wake = resolve; });
      wake = undefined;
      if (cancelled) {
        throw new CLIError("CANCELLED", "Interrupted before the approval code was pasted. The request is saved: run the same command again to pick it up.", ExitCode.CANCELLED);
      }
      return queued.shift();
    },
    close() { lines.close(); },
  };
}

/** The line naming the only wallet that can approve this request's link, when the request names one. */
function codeOwnerNotice(options: AuthFlowOptions, entry: PendingApproval): string | undefined {
  const owner = linkOwner(entry);
  return owner === undefined ? undefined : ownerLinkNotice(options.profileName, owner);
}

/** The request is saved and waits for the owner's code; the run ends here (stdin had no code). */
function codePending(entry: PendingApproval, options: AuthFlowOptions, created: boolean): CLIError {
  const ownerNotice = codeOwnerNotice(options, entry);
  const notice = ownerNotice === undefined ? "" : `${ownerNotice}\n`;
  // Which approval of the command this is: a grant over several spaces asks for one per space.
  const position = options.approvalWait ?? options.approvalStep ?? { step: 1, of: 1 };
  return new CLIError("APPROVAL_PENDING",
    `${approvalCodeLine(entry.approvalUrl, entry.requestExpiresAt)}\n${notice}` +
    `Next: ${created ? "send" : "if you have not sent"} the owner the link above${created ? "" : " yet, send it"}. When they send back the 8-character code, run this same command again with the code on stdin.`,
    ExitCode.PENDING, { pending: { step: position.step, of: position.of, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt } });
}

/** Show the link and its line by the code prompt: through the caller's hook, or on stderr. */
function showCodeLine(options: AuthFlowOptions, entry: PendingApproval): void {
  const ownerNotice = codeOwnerNotice(options, entry);
  options.onApprovalRequest?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt, ...(ownerNotice === undefined ? {} : { ownerNotice }) });
  if (!options.onApprovalRequest) console.error(`${approvalCodeLine(entry.approvalUrl, entry.requestExpiresAt)}\n${ownerNotice === undefined ? "" : `${ownerNotice}\n`}`);
}

const WRONG_CODE = "That code isn't for this request, so nothing was saved. Open the link above, click Approve, and paste the code OpenKey shows.";
const NOT_A_CODE = "That isn't an approval code. It has 8 characters, like abcd-2345.";

/**
 * Wait for the owner's approval code on a code-handoff request (`--paste`) and redeem it. Returns once the result
 * reference is saved; the caller then fetches, verifies and saves it like any approval. A code that OpenKey no longer
 * has for this request (used, or past its five minutes) is no loss: a plain check of the saved request picks up the
 * approval all the same. Without a terminal the first line on stdin is the code; with none, the run ends pending.
 */
async function awaitApprovalCode(profile: string, entry: PendingApproval, options: AuthFlowOptions, signingKey: Ed25519PrivateJwk,
  input: CodeInput, pasted: string | undefined, created: boolean): Promise<void> {
  // A resumed request may already be approved: then there is nothing to paste.
  if (!created && pasted === undefined && await checkApproval(profile, entry, signingKey) === "approved") return;
  if (!input.interactive) {
    if (pasted === undefined) {
      const ownerNotice = codeOwnerNotice(options, entry);
      options.onApprovalRequest?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt, ...(ownerNotice === undefined ? {} : { ownerNotice }) });
      throw codePending(entry, options, created);
    }
    const code = approvalCodeOf(pasted);
    if (code === undefined) throw invalidCode(NOT_A_CODE);
    if (await redeemApprovalCode(profile, entry, signingKey, code) === "approved") return;
    if (await checkApproval(profile, entry, signingKey) === "approved") return;
    throw invalidCode(WRONG_CODE, entry);
  }
  showCodeLine(options, entry);
  for (;;) {
    const line = await input.next("Approval code: ");
    if (line === undefined) throw codePending(entry, options, created);
    const code = approvalCodeOf(line);
    if (code === undefined) { console.error(NOT_A_CODE); continue; }
    if (await redeemApprovalCode(profile, entry, signingKey, code) === "approved") return;
    if (await checkApproval(profile, entry, signingKey) === "approved") return;
    console.error(WRONG_CODE);
  }
}

function invalidCode(message: string, entry?: PendingApproval): CLIError {
  return new CLIError("APPROVAL_CODE_INVALID", message, ExitCode.USAGE_ERROR,
    entry === undefined ? undefined : { approvalUrl: entry.approvalUrl, hint: approvalCodeLine(entry.approvalUrl, entry.requestExpiresAt) });
}

function verifyPendingResult(entry: PendingApproval, key: Ed25519PrivateJwk): {
  delegation: Record<string, unknown>;
  session: ReturnType<typeof verifyScopedLogin>["session"];
  renewal?: ApprovalRenewal;
} {
  if (!entry.resultRef || !entry.resultEnvelope) throw invalid("No encrypted approval result is available.");
  // The result the owner approved, once opened: a refusal carries it so the caller can name the refused delegation.
  let seen: unknown;
  try {
    const signer = signerFromJwk(key);
    const relay = createECDH("prime256v1");
    relay.setPrivateKey(Buffer.from(entry.relayPrivateKey, "base64url"));
    const opened = decryptRelayResult(entry.resultEnvelope, entry.requestId, relay);
    seen = opened.delegation;
    if (opened.resultVersion !== 1 || opened.requestId !== entry.requestId || opened.requestDigest !== entry.bodyCid ||
      opened.requesterDid !== entry.request.issuer || opened.targetDid !== entry.request.targetDid ||
      signer.did !== entry.request.issuer || typeof opened.ownerDid !== "string" ||
      typeof opened.delegationExpiresAt !== "string" || !Number.isFinite(Date.parse(opened.delegationExpiresAt)) ||
      new Date(opened.delegationExpiresAt).toISOString() !== opened.delegationExpiresAt ||
      !opened.delegation || typeof opened.delegation !== "object") throw invalid("Encrypted result binding does not match this request.");
    const delegation = opened.delegation as Record<string, unknown>;
    const verified = verifyScopedLogin(delegation, key, entry.request.targetDid,
      entry.request.permissions as PermissionEntry[], {
        expectedOwner: entry.expectedOwner ?? opened.ownerDid,
        expiry: { durationMs: entry.request.grantLifetimeSeconds * 1000 },
        exactApproval: true,
      });
    if (verified.session.ownerDid.toLowerCase() !== opened.ownerDid.toLowerCase() ||
      verified.session.expiresAt !== opened.delegationExpiresAt) throw invalid("Result owner or expiry differs from its signed delegation.");
    // A renewal is accepted only when this request asked for one, and then only bound to it.
    if (!entry.request.renewal) return { delegation, session: verified.session };
    let renewal: ApprovalRenewal | undefined;
    try {
      renewal = checkApprovalResultBinding(opened, { requestId: entry.requestId, bodyCid: entry.bodyCid, request: entry.request }).renewal;
    } catch {
      // share-envelope's reasons are technical; the owner sees what to do next.
      throw invalid("The approved renewal doesn't match this request. Sign in again for a new approval.");
    }
    return { delegation, session: verified.session, ...(renewal ? { renewal } : {}) };
  } catch (error) {
    // The binding checks raise APPROVAL_RESULT_INVALID, which is also raised before any result exists: only here is it a refusal of one.
    if (isPermanentRefusal(error) || (error instanceof CLIError && error.code === "APPROVAL_RESULT_INVALID")) carryRefusedDelegation(error, seen);
    throw error;
  }
}

/**
 * Check the owner's renewal lease against the grant it renews, then admit it at the node, before anything is saved.
 * Admission replays the exact signed lease, so a rerun after a lost answer admits the same one. A lease that does not
 * match its grant, or a grant too close to its end for the node to start renewing it, refuses the approval for good.
 */
async function admitApprovedRenewal(host: string, entry: PendingApproval, verified: ReturnType<typeof verifyPendingResult> & { renewal: ApprovalRenewal }): Promise<void> {
  const { delegation, session, renewal } = verified;
  const header = delegation.delegationHeader;
  const original = {
    delegationHeader: { Authorization: typeof header === "object" && header !== null && "Authorization" in header ? String(header.Authorization) : "" },
    delegationCid: String(delegation.delegationCid),
    verificationMethod: String(delegation.verificationMethod),
  };
  const refused = (message: string): CLIError => {
    const error = invalid(message);
    carryRefusedDelegation(error, delegation);
    return error;
  };
  // The shared verifier's messages are technical; the owner sees what happened and what to do next.
  let signed: { originalExpiresAt: string; leaseSignedExpiresAt: string };
  try { signed = await verifyOwnerRenewalLease(original, session.ownerDid, renewal); }
  catch { throw refused("This renewal doesn't match the permission you approved, so it wasn't turned on. Sign in again for a new approval."); }
  if (Date.parse(signed.originalExpiresAt) - Date.now() < RENEWAL_ADMISSION_LEAD_MS) {
    throw refused("The approved session ends too soon for its renewal to start. Sign in again for a new approval.");
  }
  try {
    await admitOwnerRenewalLease({
      host: new URL(host).origin, originalAuthorization: original.delegationHeader.Authorization, originalCid: original.delegationCid,
      ownerDid: session.ownerDid, agentDid: entry.request.targetDid, spaceId: String(delegation.spaceId),
      nodeIdentity: renewal.receipt.nodeIdentity, leaseAuthorization: renewal.receipt.leaseAuthorization,
      leaseCid: renewal.receipt.leaseCid, leaseExpiresAt: signed.leaseSignedExpiresAt,
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === RENEWAL_LEASE_ORIGINAL_EXPIRED) {
      throw new CLIError("AUTH_EXPIRED", "The approved session has expired. No session was saved.", ExitCode.AUTH_REQUIRED);
    }
    // The host no longer advertises the renewer identity the lease was issued to.
    if (error instanceof Error && "code" in error && error.code === RENEWAL_RENEWER_CHANGED) {
      throw refused("This renewal names a different TinyCloud node than the one you signed in to, so it wasn't turned on. Sign in again for a new approval.");
    }
    throw Object.assign(new CLIError("NETWORK_ERROR", "The TinyCloud node didn't accept this session's renewal. Your approval is saved, so run the same command again.",
      ExitCode.NETWORK_ERROR), { cause: error });
  }
}

/** The wait ended with the owner's approval still outstanding: nothing is lost, the same link stays pending. */
function pendingApproval(entry: PendingApproval, approvalWait: ApprovalWait, created = false, profileName?: string): CLIError {
  const owner = linkOwner(entry);
  return approvalPendingError({ step: approvalWait.step, of: approvalWait.of, approvalUrl: entry.approvalUrl, expiresAt: entry.requestExpiresAt }, created,
    owner === undefined ? undefined : ownerLinkNotice(profileName, owner));
}

/** The wallet a request's link can be approved from. */
function linkOwner(entry: PendingApproval): string | undefined {
  return entry.expectedOwner;
}

/**
 * A response body read that the request's own timeout, an abort or the connection ended, never a malformed body.
 * Node reports a reset connection as a TypeError; Bun raises a plain Error with code ECONNRESET.
 */
function bodyCutOff(error: unknown): boolean {
  return error instanceof TypeError ||
    (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError" || (error as { code?: unknown }).code === "ECONNRESET"));
}

/**
 * How long OpenKey serves an approved result after the approval: production APPROVAL_RESULT_RETENTION_SECONDS=600
 * (OpenKey repo, docker-compose.prod.yml:28). A request approved just before its expiry can still be collected until
 * then, so a stored request is not dropped locally before its expiry plus this. If OpenKey changes that setting,
 * change this with it.
 */
const RESULT_RETENTION_MS = 600_000;
/** Clock skew allowed on top: a local clock that runs ahead must never drop a request OpenKey would still serve. */
const EXPIRY_SKEW_MS = 60_000;

/** Whether a stored request has been expired for so long that no result can still be served for it. */
function lapsedPastRetention(entry: PendingApproval, now: number): boolean {
  return now >= Date.parse(entry.requestExpiresAt) + RESULT_RETENTION_MS + EXPIRY_SKEW_MS;
}

/** Tell the owner where to approve: the caller's own hook, or the link on stderr, and the browser unless a popup is off. */
async function showApprovalLink(options: AuthFlowOptions, entry: PendingApproval): Promise<void> {
  const owner = linkOwner(entry);
  // With a deadline the pending exit (8) that follows carries the notice, before its Next line.
  const ownerNotice = owner === undefined || options.approvalWait !== undefined ? undefined : ownerLinkNotice(options.profileName, owner);
  await options.onApprovalRequest?.({ approvalUrl: entry.approvalUrl, requestId: entry.requestId, expiresAt: entry.requestExpiresAt, ...(ownerNotice === undefined ? {} : { ownerNotice }) });
  if (!options.onApprovalRequest) {
    console.error(`Approve this request in OpenKey (open the complete link):\n${entry.approvalUrl}\nThe link is valid until ${entry.requestExpiresAt}.\n${ownerNotice === undefined ? "" : `${ownerNotice}\n`}`);
  }
  if (!options.noPopup && !options.onApprovalRequest && process.env.TC_AUTH_NO_POPUP !== "1" && process.env.TC_NO_POPUP !== "1") {
    await tryOpenBrowser(entry.approvalUrl);
  }
}

function expiredRequestError(profile: string, drop: boolean): CLIError {
  const rerun = safeRerunPhrase();
  if (drop) {
    return new CLIError(
      "APPROVAL_REQUEST_EXPIRED",
      `The previous OpenKey approval link for profile "${profile}" expired before it was approved and has been cleared; the next run makes a new request.`,
      ExitCode.AUTH_REQUIRED,
      { hint: `Run ${rerun} to create a new approval link.` },
    );
  }
  return new CLIError(
    "APPROVAL_REQUEST_EXPIRED",
    `The previous OpenKey approval link for profile "${profile}" passed its expiry and OpenKey could not be reached to confirm whether it was approved.`,
    ExitCode.AUTH_REQUIRED,
    { hint: `Run ${rerun} to check once more or start a new link once OpenKey confirms expiry.` },
  );
}

/**
 * An approval request that expired before anyone approved it. Production OpenKey answers a discover after the
 * request's expiry with 400 invalid_request unless the request was approved, in which case it serves the result until
 * its retention ends; so an entry that holds no result may be dropped once OpenKey says so, or once the retention has
 * passed, and the next run makes a new request. `drop: false` leaves it in place for a run that may still ask OpenKey.
 */
async function expiredRequest(profile: string, entry: PendingApproval, drop: boolean): Promise<CLIError> {
  if (drop) {
    await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
  }
  return expiredRequestError(profile, drop);
}

/** OpenKey's answer to a discover for a request past its expiry: HTTP 400 invalid_request ("invalid or expired"), not expired_request. */
async function discoverRefusedAsExpired(entry: PendingApproval, response: Response, now: number): Promise<boolean> {
  if (response.status !== 400 || entry.resultRef !== undefined || now < Date.parse(entry.requestExpiresAt)) return false;
  const body = await response.clone().json().catch(() => null) as { code?: unknown; error?: unknown } | null;
  return body?.code === "invalid_request" || (typeof body?.error === "string" && /expired/i.test(body.error));
}

/**
 * One status check of a stored request that is long past its expiry: whether OpenKey confirms it expired unapproved
 * (the 400 `invalid_request` of production, or its own `expired_request`). Not being able to ask, an approved or still-open
 * answer and any other refusal are all "no", so the caller takes its normal path and nothing is dropped on a guess.
 */
async function openKeySaysExpired(entry: PendingApproval, signingKey: Ed25519PrivateJwk): Promise<boolean> {
  let response: Response;
  try { response = await post(entry, "discover", signingKey); } catch { return false; }
  if (response.ok) return false;
  if (await discoverRefusedAsExpired(entry, response, Date.now())) return true;
  const body: unknown = await response.clone().json().catch(() => null);
  return typeof body === "object" && body !== null && "code" in body && body.code === "expired_request";
}

/**
 * The pause between two attempts to learn the outcome. Without a deadline it is the fixed 2 s. With one, the pause
 * ends at the deadline, after which one last attempt is made. Once the owner has approved (a result reference
 * exists) the deadline no longer applies: collecting the result gets a bounded grace and ends as "result
 * unavailable", which a re-run resumes from the saved reference, never as a pending approval.
 * `reached` says OpenKey answered the last attempt (the request is still open); otherwise it could not be asked.
 */
async function pauseBetweenAttempts(
  profile: string,
  entry: PendingApproval,
  approvalWait: ApprovalWait | undefined,
  reached = false,
  retire?: RetireCallback,
): Promise<void> {
  if (!approvalWait) {
    await wait(2000);
    return;
  }
  const now = approvalWait.now ?? Date.now;
  const approved = entry.resultRef !== undefined;
  const remaining = approvalLimitMs(approvalWait, approved) - now();
  if (remaining <= 0) {
    if (approved) {
      throw new CLIError("APPROVAL_RESULT_UNAVAILABLE",
        "OpenKey could not fetch this approved result in time. It is saved by reference; retry the command to resume.", ExitCode.PENDING);
    }
    // OpenKey could not be asked (a network failure) and the link has run out: never hand out a dead link as pending.
    // The entry stays until no result can be served for it any more, since one approved just before the expiry may be.
    if (!reached && now() >= Date.parse(entry.requestExpiresAt)) {
      const drop = lapsedPastRetention(entry, now());
      if (drop && retire) {
        await retire(entry, "APPROVAL_REQUEST_EXPIRED", ExitCode.AUTH_REQUIRED, () => expiredRequestError(profile, true));
      }
      throw await expiredRequest(profile, entry, drop);
    }
    throw pendingApproval(entry, approvalWait, false, profile);
  }
  await (approvalWait.sleep ?? ((ms: number) => wait(ms)))(Math.min(APPROVAL_POLL_INTERVAL_MS, remaining));
}

function findMatchingPending(
  entries: readonly PendingApproval[],
  criteria: {
    readonly spec: Omit<OpenKeyApprovalRequestV1, "resultEncryptionPublicJwk">;
    readonly apiOrigin: string;
    readonly linkApiOrigin: string;
    readonly openkeyOrigin: string;
    readonly expectedOwner?: string;
    readonly commandIntent?: string;
    readonly signingKey: Ed25519PrivateJwk;
  },
): PendingApproval[] {
  return entries.filter((item) => {
    if (item.commandIntent !== criteria.commandIntent) return false;
    const { resultEncryptionPublicJwk: _, permissions: priorPermissions, ...prior } = item.request;
    const { permissions: nextPermissions, ...next } = criteria.spec;
    if (canonicalJson(prior) !== canonicalJson(next) || item.apiOrigin !== criteria.apiOrigin ||
      item.linkApiOrigin !== criteria.linkApiOrigin || item.openkeyOrigin !== criteria.openkeyOrigin ||
      priorPermissions.length !== nextPermissions.length) return false;
    // Saving the first signed result resolves logical space names to its owner.
    // Compare that spelling only after re-verifying the original encrypted result.
    let owner: string | undefined;
    try { owner = item.resultEnvelope ? verifyPendingResult(item, criteria.signingKey).session.ownerDid : item.expectedOwner; }
    catch (error) {
      if (error instanceof CLIError && error.code === "AUTH_EXPIRED") return false;
      throw error;
    }
    if ((item.expectedOwner !== undefined || criteria.expectedOwner !== undefined) &&
      (!owner || !criteria.expectedOwner || normalizePkhIdentifier(owner) !== normalizePkhIdentifier(criteria.expectedOwner))) return false;
    return priorPermissions.every(({ space, ...permission }, index) => {
      const { space: nextSpace, ...nextPermission } = nextPermissions[index]!;
      return canonicalJson(permission) === canonicalJson(nextPermission) &&
        (owner ? sameLoginSpace(space, nextSpace, owner) : space === nextSpace);
    });
  });
}

async function classifyDuplicateDiscover(
  entry: PendingApproval,
  response: Response,
  nowMs: number,
): Promise<
  | { readonly kind: "pending" }
  | { readonly kind: "approved"; readonly resultRef: string; readonly expiresAt: string }
  | { readonly kind: "dead"; readonly code: ApprovalRetirementCode; readonly exitCode: number }
  | { readonly kind: "unknown" }
> {
  if (response.status === 202) return { kind: "pending" };
  if (response.ok) {
    const found = await response.json().catch(() => null) as { resultRef?: unknown; expiresAt?: unknown } | null;
    if (typeof found?.resultRef === "string" && /^[A-Za-z0-9_-]{20,128}$/.test(found.resultRef) &&
      typeof found.expiresAt === "string" && Number.isFinite(Date.parse(found.expiresAt))) {
      return { kind: "approved", resultRef: found.resultRef, expiresAt: found.expiresAt };
    }
    return { kind: "unknown" };
  }
  if (await discoverRefusedAsExpired(entry, response, nowMs)) {
    return { kind: "dead", code: "APPROVAL_REQUEST_EXPIRED", exitCode: ExitCode.AUTH_REQUIRED };
  }
  const body = await response.clone().json().catch(() => null) as { code?: unknown; status?: unknown } | null;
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

/** Uncoordinated pre-TC-4910 approval path for `auth login`, `onboard`, session refresh, and plain `auth request`. */
async function acquireApprovalRequestDirect(
  profile: string,
  options: AuthFlowOptions,
  context: {
    readonly signingKey: Ed25519PrivateJwk;
    readonly signer: ReturnType<typeof signerFromJwk>;
    readonly approvalWait: ApprovalWait | undefined;
    readonly codeHandoff: boolean;
    readonly openkeyOrigin: string;
    readonly apiOrigin: string;
    readonly linkApiOrigin: string;
    readonly spec: Omit<OpenKeyApprovalRequestV1, "resultEncryptionPublicJwk">;
    readonly matchCriteria: Parameters<typeof findMatchingPending>[1];
  },
): Promise<DelegationData> {
  const { signingKey, signer, approvalWait, codeHandoff, openkeyOrigin, apiOrigin, linkApiOrigin, spec, matchCriteria } = context;
  const matching = findMatchingPending(await activePending(profile), matchCriteria);
  if (matching.length > 1) throw invalid("Multiple approvals match this command; no result was selected.");
  let entry: PendingApproval | undefined = matching[0];
  let isNewRequest = entry === undefined;
  // The link of a stored request that holds no result and is past its own expiry cannot be approved any more, so it is
  // never shown again: not inside the result retention (where the request may still be an approval given just before the
  // expiry, which OpenKey's answer below decides) and not after it. The local clock decides only that the link is withheld;
  // it is shown after all only if OpenKey reports the request still open (clock skew).
  // A request past the retention is also decided here (#1016): under --timeout the command ends with exit 3 and the next
  // run makes the new request (callers pace links by exit code). Without a deadline nobody is waiting on that exit code:
  // OpenKey is asked once, and if it confirms the request expired unapproved the entry is dropped and a new request is made
  // in this run. Any other answer (an approved result, still open, no answer) takes the normal path below.
  const clock = approvalWait?.now ?? Date.now;
  let locallyExpired = false;
  if (entry && !entry.resultRef && !entry.resultEnvelope && clock() >= Date.parse(entry.requestExpiresAt)) {
    locallyExpired = true;
    if (lapsedPastRetention(entry, clock())) {
      if (approvalWait) throw await expiredRequest(profile, entry, true);
      if (await openKeySaysExpired(entry, signingKey)) {
        const staleRequestId = entry.requestId;
        await updatePending(profile, (items) => items.filter((item) => item.requestId !== staleRequestId));
        entry = undefined;
        isNewRequest = true;
        locallyExpired = false;
      }
    }
  }
  const createEntry = async (): Promise<PendingApproval> => {
    // The request below is a link at the links API (a per-address daily quota); the entry is written right after.
    // Check the profile folder can be written first so an unwritable folder stops here, before any link is made.
    await ProfileManager.ensureProfileDir(profile);
    await options.beforeNewApprovalRequest?.();
    const relay = createECDH("prime256v1");
    relay.generateKeys();
    const request = { ...spec, resultEncryptionPublicJwk: relayPublicJwkOf(relay) };
    // One clock reading for both times, so the signed life is exactly the intended window.
    const now = Date.now();
    const created = await createApprovalRequest({ request, issuerKey: signer, apiOrigin: linkApiOrigin, openkeyOrigin, now,
      ...(options.expectedOwner ? { expiresAt: new Date(now + PINNED_OWNER_LINK_LIFE_MS) } : {}) });
    const profileKey = await ProfileManager.getKey(profile) as Ed25519PrivateJwk | null;
    const fresh: PendingApproval = { version: 1, request, requestId: created.id, bodyCid: created.bodyCid, approvalUrl: created.link,
      requestExpiresAt: created.expiresAt, record: created.record, apiOrigin, linkApiOrigin, openkeyOrigin,
      ...(profileKey && signerFromJwk(profileKey).did === signer.did ? {} : { signingKey }),
      relayPrivateKey: relay.getPrivateKey().toString("base64url"), expectedOwner: options.expectedOwner, ackId: randomUUID(),
      ...(options.commandIntent === undefined ? {} : { commandIntent: options.commandIntent }),
      ...(codeHandoff ? { codeClaim: randomBytes(32).toString("base64url") } : {}) };
    // Saved (mode 0600) before the link is shown, so a run that ends now resumes this same request.
    await updatePending(profile, (items) => [...items, fresh]);
    return fresh;
  };
  // Set when this run's approval code (or the plain check beside it) already saved the result reference: the result is
  // fetched straight away, with no second status check first.
  let codeCollected = false;
  if (codeHandoff && !entry?.resultRef && !entry?.resultEnvelope) {
    const input = codeInput(options);
    try {
      // Without a terminal the first line on stdin decides: a code is redeemed against the saved request only, never
      // against a new one; no line makes the request (or resumes the saved one) and ends pending.
      const pasted = input.interactive ? undefined : await input.next();
      if (pasted !== undefined && !entry) {
        throw new CLIError("APPROVAL_CODE_NO_REQUEST",
          `There is no saved approval request for profile "${profile}" that this code could be for, so nothing was saved. Run the same command without a code first: it prints the approval link.`,
          ExitCode.USAGE_ERROR);
      }
      if (!entry) { entry = await createEntry(); isNewRequest = true; }
      await awaitApprovalCode(profile, entry, options, signingKey, input, pasted, isNewRequest);
      codeCollected = entry.resultRef !== undefined;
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
      // Confirm a resumed request is still open (HTTP 202) before printing its link on stderr.
      linkWithheld = true;
      if (locallyExpired && !options.onApprovalRequest) console.error("Checking the saved request with OpenKey...");
    }
    // A new link cannot be approved yet. With a deadline, hand it to the caller at once so it can be sent.
    if (isNewRequest && approvalWait) throw pendingApproval(entry, approvalWait, true, profile);
  }
  if (!entry.resultEnvelope) {
    // An approval not yet discovered gets its first check with the full request limit whatever the deadline (see firstCheckTimeoutMs):
    // the deadline decides only after an answer. An entry that already holds a result reference keeps the old limits and outcomes.
    let answered = false;
    let skipDiscover = codeCollected;
    for (;;) {
      if (!skipDiscover) {
        const firstWait = !answered && entry.resultRef === undefined ? approvalWait : undefined;
        let response: Response;
        try { response = await post(entry, "discover", signingKey, firstWait ? firstCheckTimeoutMs(firstWait) : approvalRequestTimeoutMs(approvalWait, entry.resultRef !== undefined)); }
        catch (error) {
          // No answer at all within the first check's full limit: OpenKey is not reachable. That is not "still pending".
          if (firstWait && error instanceof Error && error.name === "TimeoutError") {
            // The hint is set here so the generic network hint (about the TinyCloud node profile) is not attached.
            throw new CLIError("NETWORK_ERROR", `OpenKey did not answer the approval status check within ${Math.round(firstCheckTimeoutMs(firstWait) / 1000)} seconds. The approval request is saved: run the same command again.`, ExitCode.NETWORK_ERROR,
              { hint: "The saved approval request resumes on the next run; no new link is needed." });
          }
          await pauseBetweenAttempts(profile, entry, approvalWait);
          continue;
        }
        answered = true;
        if (response.status === 202) {
          // OpenKey still holds the request open although this clock says it expired (clock skew): its link is live after all.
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
        let discovered: { resultRef?: unknown; expiresAt?: unknown };
        try { discovered = await response.json() as { resultRef?: unknown; expiresAt?: unknown }; } catch (error) {
          // Under --timeout a body the request cap or the connection cut off is a network failure like a lost request,
          // but OpenKey did answer (200): it is reached, so the expiry check does not apply.
          if (!approvalWait || !bodyCutOff(error)) throw error;
          await pauseBetweenAttempts(profile, entry, approvalWait, true);
          continue;
        }
        if (typeof discovered.resultRef !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(discovered.resultRef) ||
          typeof discovered.expiresAt !== "string" || !Number.isFinite(Date.parse(discovered.expiresAt))) {
          throw invalid("Invalid approval result reference.");
        }
        entry.resultRef = discovered.resultRef;
        entry.resultExpiresAt = discovered.expiresAt;
        await updatePending(profile, (items) => items.map((item) => item.requestId === entry!.requestId ? entry! : item));
      }
      skipDiscover = false;
      let fetched: Response;
      try { fetched = await post(entry, "fetch", signingKey, approvalRequestTimeoutMs(approvalWait, true)); } catch {
        // The owner approved: collect past the deadline, paced, for a bounded grace.
        if (approvalWait) await pauseBetweenAttempts(profile, entry, approvalWait);
        continue;
      }
      if (!fetched.ok) await throwRemoteError(profile, entry, fetched, "fetch");
      let result: Record<string, unknown>;
      try { result = await fetched.json() as Record<string, unknown>; } catch (error) {
        if (!approvalWait || !bodyCutOff(error)) throw error;
        await pauseBetweenAttempts(profile, entry, approvalWait, true);
        continue;
      }
      if (result.requestId !== entry.requestId || result.bodyCid !== entry.bodyCid ||
        result.resultRef !== entry.resultRef || result.expiresAt !== entry.resultExpiresAt ||
        !result.relay || typeof result.relay !== "object") throw invalid("Result reference does not match this request.");
      entry.resultEnvelope = result.relay;
      break;
    }
  }
  let verified: ReturnType<typeof verifyPendingResult>;
  try {
    verified = verifyPendingResult(entry, signingKey);
    if (verified.renewal) await admitApprovedRenewal(options.host!, entry, { ...verified, renewal: verified.renewal });
  } catch (error) {
    // A refused result is never served from this entry again: its result key and reference are dropped now, as for an
    // expired or unknown result. AUTH_EXPIRED and every other error keep the entry so the same command can resume.
    if (isPermanentRefusal(error)) await forgetApproval(profile, entry);
    throw error;
  }
  if (verified.renewal) renewals.set(verified.delegation, verified.renewal);
  await updatePending(profile, (items) => items.map((item) => item.requestId === entry!.requestId ? entry! : item));
  acquisitions.set(verified.delegation, entry);
  if (approvalWait) approvalWaits.set(entry, approvalWait);
  return verified.delegation as DelegationData;
}

/** Retryable reads never acknowledge or consume. The private result key is synced before the URL is exposed. */
export async function acquireApprovalRequest(_did: string, options: AuthFlowOptions): Promise<DelegationData> {
  const profile = options.profileName;
  if (!profile || !options.jwk || !options.host || !options.permissions?.length) {
    throw new CLIError("APPROVAL_REQUEST_CONTEXT_REQUIRED", "Approval requires a profile, session key, host and permissions.", ExitCode.USAGE_ERROR);
  }
  const signingKey = options.jwk as Ed25519PrivateJwk;
  const approvalWait = options.approvalWait;
  const codeHandoff = options.paste === true;
  const signer = signerFromJwk(signingKey);
  const openkeyOrigin = configuredOrigin(options.openkeyHost ?? DEFAULT_OPENKEY_HOST, "OpenKey");
  const apiOrigin = configuredOrigin(options.openkeyApiHost ?? process.env.TC_OPENKEY_API_HOST ??
    (openkeyOrigin === DEFAULT_OPENKEY_HOST ? DEFAULT_OPENKEY_DEVICE_API_HOST : openkeyOrigin), "OpenKey API");
  const linkApiOrigin = configuredOrigin(process.env.TC_LINKS_API_ORIGIN ?? DEFAULT_LINKS_API_ORIGIN, "Links API");
  const targetPublicJwk: OpenKeyApprovalRequestV1["targetPublicJwk"] = {
    kty: signingKey.kty, crv: signingKey.crv, x: signingKey.x,
  };
  const spec = { issuer: signer.did, requestVersion: 1 as const, targetDid: signer.did,
    targetPublicJwk, nodeOrigin: options.host,
    // `skipPrefix` tells the local SDK not to prefix a path; the signed request is strict and its paths are final.
    permissions: options.permissions!.map(({ skipPrefix: _skipPrefix, ...entry }) => entry) as OpenKeyApprovalRequestV1["permissions"],
    ...(options.reason ? { reason: options.reason } : {}), grantLifetimeSeconds: grantLifetimeSeconds(options.expiry),
    ...(options.renewalLeaseSeconds === undefined ? {} : {
      renewal: { version: 1 as const, leaseLifetimeSeconds: options.renewalLeaseSeconds },
      ...(options.renewalPurpose === undefined ? {} : { purpose: options.renewalPurpose }),
    }),
    // `--paste`: the owner's page shows an approval code to paste back here, instead of this command waiting on the link.
    ...(codeHandoff ? { resultDelivery: "code" as const } : {}) };
  if (options.commandIntent !== undefined && !/^auth-grant:[0-9a-f]{64}$/.test(options.commandIntent)) {
    throw invalid("Invalid approval command intent.");
  }

  const matchCriteria = {
    spec, apiOrigin, linkApiOrigin, openkeyOrigin,
    expectedOwner: options.expectedOwner,
    commandIntent: options.commandIntent,
    signingKey,
  };
  if (options.coordinatePending !== true) {
    return acquireApprovalRequestDirect(profile, options, {
      signingKey, signer, approvalWait, codeHandoff, openkeyOrigin, apiOrigin, linkApiOrigin, spec, matchCriteria,
    });
  }

  const clock = approvalWait?.now ?? Date.now;
  const explicitStartedAt = options.startedAtMs !== undefined;
  const startedAtMs = options.startedAtMs ?? clock();
  const startedAtNs = process.hrtime.bigint();
  const matchHash = approvalMatchHash({
    spec, openkeyOrigin, apiOrigin, linkApiOrigin,
    expectedOwner: options.expectedOwner,
    commandIntent: options.commandIntent,
  });

  // options.jwk is the key captured by runAuthRequest, before logout or rotation could intervene.
  const assertApprovalProfileLive = async (): Promise<void> => {
    try {
      await lstat(join(profilePath(profile), REPLICA_LOGOUT_PENDING_FILE));
      throw new CLIError(
        "AUTH_REQUIRED",
        `A durable logout started on profile "${profile}" while the approval request was in progress. Nothing was saved.`,
        ExitCode.AUTH_REQUIRED,
      );
    } catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "ENOENT")) {
        throw error;
      }
    }
    const current = await readJson<ProfileConfig>(join(profilePath(profile), "profile.json")).catch(() => null);
    if (!current || current.authSignedOut === true) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${profile}" was signed out while the approval request was in progress. Nothing was saved.`,
        ExitCode.AUTH_REQUIRED,
      );
    }
    const currentKey = await ProfileManager.getKey(profile) as Ed25519PrivateJwk | null;
    if (!currentKey || currentKey.x !== targetPublicJwk.x || currentKey.crv !== targetPublicJwk.crv ||
      currentKey.kty !== targetPublicJwk.kty) {
      throw new CLIError(
        "AUTH_REQUIRED",
        `Profile "${profile}" changed its signing key or signed out while the approval request was in progress. Nothing was saved.`,
        ExitCode.AUTH_REQUIRED,
      );
    }
  };

  const checkAlreadySatisfied = async (): Promise<boolean> => {
    if (!options.alreadySatisfied) return false;
    await assertApprovalProfileLive();
    if (!(await options.alreadySatisfied())) return false;
    // Finish any unacknowledged durable approval result before returning already-satisfied.
    const currentMatching = findMatchingPending(await activePending(profile), matchCriteria);
    if (currentMatching.some((item) => item.resultRef && item.resultEnvelope)) {
      await completeApprovalResult(profile, undefined, {
        coordinatePending: options.coordinatePending === true, deadlineMs: approvalWait?.deadlineMs,
      }).catch(() => undefined);
    }
    return true;
  };

  const retireEntry: RetireCallback = async (targetEntry, code, exitCode, buildError) => {
    await assertApprovalProfileLive();
    const retireLocked = async () => {
      await assertApprovalProfileLive();
      const existing = await lookupApprovalRetirement(profile, {
        matchHash, requestId: targetEntry.requestId, startedAtMs, startedAtNs, explicitStartedAt, nowMs: clock(),
      });
      if (existing.kind === "retired" && existing.record.requestId === targetEntry.requestId) {
        return { kind: "error" as const, error: retirementError(profile, existing.record) };
      }
      if (code === "APPROVAL_REQUEST_NOT_FOUND" || code === "APPROVAL_RESULT_NOT_FOUND") {
        if (await checkAlreadySatisfied()) return { kind: "satisfied" as const };
      }
      await updatePending(profile, (items) => items.filter((item) => item.requestId !== targetEntry.requestId), assertApprovalProfileLive);
      await recordApprovalRetirement(profile, {
        matchHash,
        requestId: targetEntry.requestId,
        completedAtMs: clock(),
        code,
        exitCode,
      }, clock());
      return { kind: "error" as const, error: buildError() };
    };
    let outcome: { readonly kind: "satisfied" } | { readonly kind: "error"; readonly error: CLIError };
    try {
      outcome = await withApprovalMatchLock(profile, matchHash, retireLocked, {
        deadlineMs: approvalWait ? Math.max(approvalLimitMs(approvalWait, false), clock() + RETIRE_PERSIST_GRACE_MS) : undefined,
        now: clock,
        sleep: approvalWait?.sleep,
        assertLive: assertApprovalProfileLive,
      });
    } catch (error) {
      if (error instanceof CoordLockTimeoutError) throw buildError();
      throw error;
    }
    if (outcome.kind === "satisfied") throw new ApprovalAlreadySatisfiedError();
    throw outcome.error;
  };

  const createEntry = async (): Promise<PendingApproval> => {
    // The request below is a link at the links API (a per-address daily quota); the entry is written right after.
    // Check the profile folder can be written first so an unwritable folder stops here, before any link is made.
    await assertApprovalProfileLive();
    await ProfileManager.ensureProfileDir(profile);
    await options.beforeNewApprovalRequest?.();
    await assertApprovalProfileLive();
    const relay = createECDH("prime256v1");
    relay.generateKeys();
    const request = { ...spec, resultEncryptionPublicJwk: relayPublicJwkOf(relay) };
    // One clock reading for both times, so the signed life is exactly the intended window.
    const now = Date.now();
    const created = await createApprovalRequest({ request, issuerKey: signer, apiOrigin: linkApiOrigin, openkeyOrigin, now,
      ...(options.expectedOwner ? { expiresAt: new Date(now + PINNED_OWNER_LINK_LIFE_MS) } : {}) });
    await assertApprovalProfileLive();
    const fresh: PendingApproval = { version: 1, request, requestId: created.id, bodyCid: created.bodyCid, approvalUrl: created.link,
      requestExpiresAt: created.expiresAt, record: created.record, apiOrigin, linkApiOrigin, openkeyOrigin,
      relayPrivateKey: relay.getPrivateKey().toString("base64url"), expectedOwner: options.expectedOwner, ackId: randomUUID(),
      ...(options.commandIntent === undefined ? {} : { commandIntent: options.commandIntent }),
      ...(codeHandoff ? { codeClaim: randomBytes(32).toString("base64url") } : {}) };
    // Saved (mode 0600) before the link is shown, so a run that ends now resumes this same request.
    await updatePending(profile, (items) => [...items, fresh], assertApprovalProfileLive);
    return fresh;
  };

  // Phase 1: Coordinate create-or-attach ONLY under the per-match coordination lock (never ProfileManager.withLock across network).
  let entry: PendingApproval | undefined;
  let siblingEntries: PendingApproval[] = [];
  let isNewRequest = false;
  let locallyExpired = false;
  let alreadyVerifiedLive = false;

  const attachOrCreate = async () => {
    await assertApprovalProfileLive();
    if (await checkAlreadySatisfied()) return { kind: "satisfied" as const };
    const retired = await lookupApprovalRetirement(profile, {
      matchHash, startedAtMs, startedAtNs, explicitStartedAt, nowMs: clock(),
    });
    if (retired.kind === "retired") return { kind: "retired" as const, record: retired.record };
    if (retired.kind === "stale") await evictApprovalRetirement(profile, matchHash, clock());

    const pending = await pendingSnapshot(profile);
    const now = clock();
    const expired = findMatchingPending(pending.filter((item) => isUncommittedResultExpired(item, now)), matchCriteria);
    if (expired.length) {
      const record = {
        matchHash, requestId: expired[0]!.requestId, completedAtMs: now,
        code: "APPROVAL_REQUEST_EXPIRED" as const, exitCode: ExitCode.AUTH_REQUIRED,
      };
      await recordApprovalRetirement(profile, record, now);
      await updatePending(profile, (items) => items.filter((item) =>
        !expired.some((result) => result.requestId === item.requestId)), assertApprovalProfileLive);
      return { kind: "retired" as const, record };
    }
    const matching = findMatchingPending(pending.filter((item) => isPendingEntryActive(item, now)), matchCriteria);
    if (matching.length > 1) {
      if (options.commandIntent !== undefined) {
        throw invalid("Multiple approvals match this command; no result was selected.");
      }
      // Recover existing duplicate pending records without creating new approvals or touching existing access.
      const withResult = matching.find((item) => item.resultEnvelope !== undefined) ??
        matching.find((item) => item.resultRef !== undefined);
      if (withResult) {
        return {
          kind: "attached" as const,
          entry: withResult,
          siblingEntries: matching.filter((item) => item.requestId !== withResult.requestId),
          isNewRequest: false,
          locallyExpired: false,
          alreadyVerifiedLive: false,
        };
      }
      const livePending: PendingApproval[] = [];
      const unknownPending: PendingApproval[] = [];
      const deadIds = new Set<string>();
      let deadTerminal: { requestId: string; code: ApprovalRetirementCode; exitCode: number } | undefined;
      let approvedEntry: PendingApproval | undefined;
      const probeTimeout = approvalWait ? firstCheckTimeoutMs(approvalWait) : 10_000;
      for (const candidate of matching) {
        await assertApprovalProfileLive();
        let response: Response;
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
      if (deadIds.size > 0 || approvedEntry !== undefined) {
        await updatePending(profile, (items) => items
          .filter((item) => !deadIds.has(item.requestId))
          .map((item) => approvedEntry && item.requestId === approvedEntry.requestId ? approvedEntry : item), assertApprovalProfileLive);
      }
      if (approvedEntry) {
        return {
          kind: "attached" as const,
          entry: approvedEntry,
          siblingEntries: matching.filter((item) => item.requestId !== approvedEntry!.requestId && !deadIds.has(item.requestId)),
          isNewRequest: false,
          locallyExpired: false,
          alreadyVerifiedLive: false,
        };
      }
      if (livePending.length > 0) {
        // Keep all still-live duplicates in approval-pending.json so whichever link the owner clicks can be collected.
        return {
          kind: "attached" as const,
          entry: livePending[0]!,
          siblingEntries: [...livePending.slice(1), ...unknownPending],
          isNewRequest: false,
          locallyExpired: false,
          alreadyVerifiedLive: true,
        };
      }
      if (unknownPending.length > 0) {
        return {
          kind: "attached" as const,
          entry: unknownPending[0]!,
          siblingEntries: unknownPending.slice(1),
          isNewRequest: false,
          locallyExpired: false,
          alreadyVerifiedLive: false,
        };
      }
      if (deadTerminal) {
        const record = {
          matchHash,
          requestId: deadTerminal.requestId,
          completedAtMs: clock(),
          code: deadTerminal.code,
          exitCode: deadTerminal.exitCode,
        };
        await recordApprovalRetirement(profile, record, clock());
        return { kind: "retired" as const, record };
      }
    }

    let current: PendingApproval | undefined = matching[0];
    let currentLocallyExpired = false;
    // The link of a stored request that holds no result and is past its own expiry cannot be approved any more, so it is
    // never shown again: not inside the result retention (where the request may still be an approval given just before the
    // expiry, which OpenKey's answer below decides) and not after it. The local clock decides only that the link is withheld;
    // it is shown after all only if OpenKey reports the request still open (clock skew).
    // A request past the retention is also decided here (#1016): under --timeout the command ends with exit 3 and the next
    // run makes the new request (callers pace links by exit code). Without a deadline nobody is waiting on that exit code:
    // OpenKey is asked once, and if it confirms the request expired unapproved the entry is dropped and a new request is made
    // in this run. Any other answer (an approved result, still open, no answer) takes the normal path below.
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
            code: "APPROVAL_REQUEST_EXPIRED" as const,
            exitCode: ExitCode.AUTH_REQUIRED,
          };
          await recordApprovalRetirement(profile, record, clock());
          return { kind: "retired" as const, record };
        }
        if (await openKeySaysExpired(current, signingKey)) {
          const staleRequestId = current.requestId;
          await updatePending(profile, (items) => items.filter((item) => item.requestId !== staleRequestId), assertApprovalProfileLive);
          current = undefined;
          currentLocallyExpired = false;
        }
      }
    }

    if (current) {
      return {
        kind: "attached" as const,
        entry: current,
        siblingEntries: [] as PendingApproval[],
        isNewRequest: false,
        locallyExpired: currentLocallyExpired,
        alreadyVerifiedLive: false,
      };
    }

    if (codeHandoff) {
      return { kind: "needs_code_create" as const };
    }

    const fresh = await createEntry();
    return {
      kind: "attached" as const,
      entry: fresh,
      siblingEntries: [] as PendingApproval[],
      isNewRequest: true,
      locallyExpired: false,
      alreadyVerifiedLive: false,
    };
  };

  // Pre-check ProfileManager.ensureProfileDir before taking the lock so unwritable profile dirs fail before any I/O.
  let phase1: Awaited<ReturnType<typeof attachOrCreate>>;
  try {
    phase1 = await withApprovalMatchLock(profile, matchHash, attachOrCreate, {
      deadlineMs: approvalWait?.deadlineMs,
      now: clock,
      sleep: approvalWait?.sleep,
      assertLive: assertApprovalProfileLive,
    });
  } catch (error) {
    if (!(error instanceof CoordLockTimeoutError)) throw error;
    // Caller's deadline elapsed while waiting on another process creating/attaching: check whether state appeared.
    await assertApprovalProfileLive();
    if (await checkAlreadySatisfied()) throw new ApprovalAlreadySatisfiedError();
    const retired = await lookupApprovalRetirement(profile, {
      matchHash, startedAtMs, startedAtNs, explicitStartedAt, nowMs: clock(),
    });
    if (retired.kind === "retired") throw retirementError(profile, retired.record);
    const appeared = findMatchingPending(await activePending(profile), matchCriteria);
    if (appeared.length === 0) {
      throw new CLIError(
        "NETWORK_ERROR",
        "Timed out waiting for another TinyCloud process to create the approval link. Retry the command.",
        ExitCode.NETWORK_ERROR,
      );
    }
    phase1 = {
      kind: "attached",
      entry: appeared[0]!,
      siblingEntries: appeared.slice(1),
      isNewRequest: false,
      locallyExpired: false,
      alreadyVerifiedLive: false,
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

  // Set when this run's approval code (or the plain check beside it) already saved the result reference: the result is
  // fetched straight away, with no second status check first.
  let codeCollected = false;
  if (codeHandoff && !entry?.resultRef && !entry?.resultEnvelope) {
    const input = codeInput(options);
    try {
      // Without a terminal the first line on stdin decides: a code is redeemed against the saved request only, never
      // against a new one; no line makes the request (or resumes the saved one) and ends pending.
      const pasted = input.interactive ? undefined : await input.next();
      if (pasted !== undefined && !entry) {
        throw new CLIError("APPROVAL_CODE_NO_REQUEST",
          `There is no saved approval request for profile "${profile}" that this code could be for, so nothing was saved. Run the same command without a code first: it prints the approval link.`,
          ExitCode.USAGE_ERROR);
      }
      if (!entry) {
        entry = await withApprovalMatchLock(profile, matchHash, async () => {
          const existing = findMatchingPending(await activePending(profile), matchCriteria)[0];
          if (existing) { isNewRequest = false; return existing; }
          isNewRequest = true;
          return createEntry();
        }, { deadlineMs: approvalWait?.deadlineMs, now: clock, sleep: approvalWait?.sleep, assertLive: assertApprovalProfileLive });
      }
      await awaitApprovalCode(profile, entry, options, signingKey, input, pasted, isNewRequest);
      codeCollected = entry.resultRef !== undefined;
    } finally {
      input.close();
    }
  }
  if (!entry) {
    entry = await withApprovalMatchLock(profile, matchHash, async () => {
      const existing = findMatchingPending(await activePending(profile), matchCriteria)[0];
      if (existing) { isNewRequest = false; return existing; }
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
      // Confirm a resumed request is still open (HTTP 202) before printing its link on stderr.
      linkWithheld = true;
      if (locallyExpired && !options.onApprovalRequest) console.error("Checking the saved request with OpenKey...");
    }
    // A new link cannot be approved yet. With a deadline, hand it to the caller at once so it can be sent.
    if (isNewRequest && approvalWait) throw pendingApproval(entry, approvalWait, true, profile);
  }

  // Phase 2: Independent per-caller poll loop (NO coordination lock held!).
  if (!entry.resultEnvelope && !codeCollected) {
    // An approval not yet discovered gets its first check with the full request limit whatever the deadline (see firstCheckTimeoutMs):
    // the deadline decides only after an answer. An entry that already holds a result reference keeps the old limits and outcomes.
    let answered = alreadyVerifiedLive;
    const hadResultRefAtStart = entry.resultRef !== undefined;
    for (;;) {
      await assertApprovalProfileLive();
      // Lock-free observation of sibling state changes (disappearance -> retirement or already-satisfied; result -> jump to Phase 3).
      const currentEntries = await activePending(profile);
      const liveEntry = currentEntries.find((item) => item.requestId === entry!.requestId);
      if (!liveEntry) {
        await assertApprovalProfileLive();
        const retired = await lookupApprovalRetirement(profile, {
          matchHash, requestId: entry.requestId, startedAtMs, startedAtNs, explicitStartedAt, nowMs: clock(),
        });
        if (retired.kind === "retired") throw retirementError(profile, retired.record);
        if (await checkAlreadySatisfied()) throw new ApprovalAlreadySatisfiedError();
        // Sibling may be mid-commit under the per-match lock; re-check once after joining the lock briefly.
        const recheck = await withApprovalMatchLock(profile, matchHash, async () => {
          await assertApprovalProfileLive();
          const ret = await lookupApprovalRetirement(profile, {
            matchHash, requestId: entry!.requestId, startedAtMs, startedAtNs, explicitStartedAt, nowMs: clock(),
          });
          if (ret.kind === "retired") return { kind: "retired" as const, record: ret.record };
          if (await checkAlreadySatisfied()) return { kind: "satisfied" as const };
          return { kind: "missing" as const };
        }, {
          deadlineMs: approvalWait ? Math.max(approvalLimitMs(approvalWait, false), clock() + RETIRE_PERSIST_GRACE_MS) : undefined,
          now: clock,
          sleep: approvalWait?.sleep,
          assertLive: assertApprovalProfileLive,
        })
          .catch((error) => {
            if (error instanceof CoordLockTimeoutError) return { kind: "missing" as const };
            throw error;
          });
        if (recheck.kind === "retired") throw retirementError(profile, recheck.record);
        if (recheck.kind === "satisfied") throw new ApprovalAlreadySatisfiedError();
      } else if (liveEntry.resultEnvelope !== undefined || (!hadResultRefAtStart && liveEntry.resultRef !== undefined)) {
        entry = liveEntry;
        break;
      }

      if (alreadyVerifiedLive) {
        alreadyVerifiedLive = false;
        await pauseBetweenAttempts(profile, entry, approvalWait, true, retireEntry);
        await assertApprovalProfileLive();
        continue;
      }

      const firstWait = !answered && entry.resultRef === undefined ? approvalWait : undefined;
      let response: Response;
      try { response = await post(entry, "discover", signingKey, firstWait ? firstCheckTimeoutMs(firstWait) : approvalRequestTimeoutMs(approvalWait, entry.resultRef !== undefined)); }
      catch (error) {
        // No answer at all within the first check's full limit: OpenKey is not reachable. That is not "still pending".
        if (firstWait && error instanceof Error && error.name === "TimeoutError") {
          // The hint is set here so the generic network hint (about the TinyCloud node profile) is not attached.
          throw new CLIError("NETWORK_ERROR", `OpenKey did not answer the approval status check within ${Math.round(firstCheckTimeoutMs(firstWait) / 1000)} seconds. The approval request is saved: run the same command again.`, ExitCode.NETWORK_ERROR,
            { hint: "The saved approval request resumes on the next run; no new link is needed." });
        }
        await pauseBetweenAttempts(profile, entry, approvalWait, false, retireEntry);
        continue;
      }
      answered = true;
      if (response.status === 202) {
        await assertApprovalProfileLive();
        // If legacy duplicates exist, also check siblings so approval of any duplicate is collected immediately.
        let approvedSibling: PendingApproval | undefined;
        for (const sibling of siblingEntries) {
          let sibResp: Response;
          try { sibResp = await post(sibling, "discover", signingKey, approvalRequestTimeoutMs(approvalWait, false)); } catch { continue; }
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
        // OpenKey still holds the request open although this clock says it expired (clock skew): its link is live after all.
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
      let discovered: { resultRef?: unknown; expiresAt?: unknown };
      try { discovered = await response.json() as { resultRef?: unknown; expiresAt?: unknown }; } catch (error) {
        // Under --timeout a body the request cap or the connection cut off is a network failure like a lost request,
        // but OpenKey did answer (200): it is reached, so the expiry check does not apply.
        if (!approvalWait || !bodyCutOff(error)) throw error;
        await pauseBetweenAttempts(profile, entry, approvalWait, true, retireEntry);
        continue;
      }
      if (typeof discovered.resultRef !== "string" || !/^[A-Za-z0-9_-]{20,128}$/.test(discovered.resultRef) ||
        typeof discovered.expiresAt !== "string" || !Number.isFinite(Date.parse(discovered.expiresAt))) {
        throw invalid("Invalid approval result reference.");
      }
      entry.resultRef = discovered.resultRef;
      entry.resultExpiresAt = discovered.expiresAt;
      break;
    }
  }

  // Phase 3: Coordinate approval collection (fetch -> verify -> optional commit/ack) under the per-match lock.
  // Never holds ProfileManager.withLock across network calls; guarantees 1 fetch / 1 commit / 1 ACK under concurrency.
  const collectLocked = async (): Promise<
    | { readonly kind: "satisfied" }
    | { readonly kind: "delegation"; readonly delegation: DelegationData }
  > => {
    await assertApprovalProfileLive();
    if (await checkAlreadySatisfied()) return { kind: "satisfied" };

    // Refresh entry from disk in case a sibling already persisted resultRef / resultEnvelope or completed & removed it.
    const diskEntries = await activePending(profile);
    const diskEntry = diskEntries.find((item) => item.requestId === entry!.requestId);
    if (!diskEntry) {
      const retired = await lookupApprovalRetirement(profile, {
        matchHash, requestId: entry!.requestId, startedAtMs, startedAtNs, explicitStartedAt, nowMs: clock(),
      });
      if (retired.kind === "retired") throw retirementError(profile, retired.record);
      if (await checkAlreadySatisfied()) return { kind: "satisfied" };
    } else {
      if (diskEntry.resultEnvelope !== undefined) {
        entry = diskEntry;
      } else if (diskEntry.resultRef !== undefined && entry!.resultRef === undefined) {
        entry = diskEntry;
      } else if (entry!.resultRef !== undefined && diskEntry.resultRef === undefined) {
        await updatePending(profile, (items) => items.map((item) => item.requestId === entry!.requestId ? entry! : item), assertApprovalProfileLive);
      }
    }

    // Inline retirement helper while already holding the per-match coordination lock (no nested re-acquisition).
    const retireInLock: RetireCallback = async (targetEntry, code, exitCode, buildError) => {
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
        exitCode,
      }, clock());
      throw buildError();
    };

    if (!entry!.resultEnvelope) {
      for (;;) {
        await assertApprovalProfileLive();
        if (await checkAlreadySatisfied()) return { kind: "satisfied" };
        let fetched: Response;
        try { fetched = await post(entry!, "fetch", signingKey, approvalRequestTimeoutMs(approvalWait, true)); } catch {
          // The owner approved: collect past the deadline, paced, for a bounded grace.
          if (approvalWait) await pauseBetweenAttempts(profile, entry!, approvalWait, false, retireInLock);
          continue;
        }
        if (!fetched.ok) await throwRemoteError(profile, entry!, fetched, "fetch", retireInLock, checkAlreadySatisfied);
        let result: Record<string, unknown>;
        try { result = await fetched.json() as Record<string, unknown>; } catch (error) {
          if (!approvalWait || !bodyCutOff(error)) throw error;
          await pauseBetweenAttempts(profile, entry!, approvalWait, true, retireInLock);
          continue;
        }
        if (result.requestId !== entry!.requestId || result.bodyCid !== entry!.bodyCid ||
          result.resultRef !== entry!.resultRef || result.expiresAt !== entry!.resultExpiresAt ||
          !result.relay || typeof result.relay !== "object") throw invalid("Result reference does not match this request.");
        entry!.resultEnvelope = result.relay;
        break;
      }
    }

    let verified: ReturnType<typeof verifyPendingResult>;
    try {
      verified = verifyPendingResult(entry!, signingKey);
      if (verified.renewal) await admitApprovedRenewal(options.host!, entry!, { ...verified, renewal: verified.renewal });
    } catch (error) {
      // A refused result is never served from this entry again: its result key and reference are dropped now, as for an
      // expired or unknown result. AUTH_EXPIRED and every other error keep the entry so the same command can resume.
      if (isPermanentRefusal(error)) await forgetApproval(profile, entry!);
      throw error;
    }
    await assertApprovalProfileLive();
    if (verified.renewal) renewals.set(verified.delegation, verified.renewal);
    await updatePending(profile, (items) => items.map((item) => item.requestId === entry!.requestId ? entry! : item), assertApprovalProfileLive);
    acquisitions.set(verified.delegation, entry!);
    if (approvalWait) approvalWaits.set(entry!, approvalWait);
    if (options.onApprovalCollected) {
      await options.onApprovalCollected(verified.delegation as DelegationData);
    }
    return { kind: "delegation", delegation: verified.delegation as DelegationData };
  };

  let phase3: Awaited<ReturnType<typeof collectLocked>>;
  try {
    phase3 = await withApprovalMatchLock(profile, matchHash, collectLocked, {
      deadlineMs: approvalWait ? approvalLimitMs(approvalWait, true) : undefined,
      now: clock,
      sleep: approvalWait?.sleep,
      assertLive: assertApprovalProfileLive,
    });
  } catch (error) {
    if (!(error instanceof CoordLockTimeoutError)) throw error;
    await assertApprovalProfileLive();
    if (await checkAlreadySatisfied()) throw new ApprovalAlreadySatisfiedError();
    throw new CLIError("APPROVAL_RESULT_UNAVAILABLE",
      "OpenKey could not fetch this approved result in time. It is saved by reference; retry the command to resume.", ExitCode.PENDING);
  }
  if (phase3.kind === "satisfied") throw new ApprovalAlreadySatisfiedError();
  return phase3.delegation;
}

/** Call only after committing authority. Re-check stored evidence under the profile lock and sync it before ACK intent. */
export async function completeApprovalResult(
  profile: string,
  delegation?: object,
  options?: { coordinatePending: boolean; deadlineMs?: number },
): Promise<void> {
  // A pasted short code's local copy is dropped only now: every caller reaches here after its durable commit.
  if (delegation) await dropCommittedDelegation(profile, delegation);
  const acquired = delegation ? acquisitions.get(delegation) : undefined;
  const coordinated = options?.coordinatePending === true;
  const deadlineMs = coordinated && Number.isFinite(options.deadlineMs) ? options.deadlineMs : Date.now() + PENDING_LOCK_TIMEOUT_MS;
  const entries = acquired ? [acquired] : coordinated
    ? (await pendingSnapshot(profile)).filter((item) => isPendingEntryActive(item, Date.now()))
    : await activePending(profile);
  for (const entry of entries) {
    if (!acquired && entry.commandIntent !== undefined) continue;
    if (!entry.resultRef || !entry.resultEnvelope) continue;
    if (!coordinated) {
      await acknowledge(entry);
      continue;
    }
    // Collection can already hold the match lock. Recovery and collection share a distinct result lock.
    const resultHash = createHash("sha256").update(entry.requestId).digest("hex");
    try {
      await withApprovalMatchLock(profile, resultHash, () => acknowledge(entry), { ack: true, deadlineMs });
    } catch (error) {
      if (!(error instanceof CoordLockTimeoutError)) throw error;
      throw new CLIError("APPROVAL_ACK_PENDING", "Timed out waiting for another approval ACK. Retry this command.", ExitCode.PENDING);
    }
  }

  async function acknowledge(entry: PendingApproval): Promise<void> {
    let saved = false;
    let expired = false;
    let alreadyDone = false;
    let ackKey: Ed25519PrivateJwk | undefined;
    await ProfileManager.withLock(profile, async () => {
      const pendingItems = await readJson<PendingApproval[]>(join(profilePath(profile), STATE_FILE)) ?? [];
      const currentPending = pendingItems.find((item) => item.requestId === entry.requestId);
      if (currentPending?.acknowledged) {
        entry.acknowledged = true;
        alreadyDone = true;
        return;
      }
      const key = await ProfileManager.getKey(profile) as Ed25519PrivateJwk | null;
      if (!key || signerFromJwk(key).did !== entry.request.targetDid) return;
      let verified: ReturnType<typeof verifyPendingResult>;
      try { verified = verifyPendingResult(entry, key); }
      catch (error) {
        if (!(error instanceof CLIError) || error.code !== "AUTH_EXPIRED") throw error;
        await updatePending(profile, (items) => items.filter((item) => item.requestId !== entry.requestId));
        expired = true;
        return;
      }
      const { delegation: verifiedDelegation, session: verifiedSession } = verified;
      const current = await ProfileManager.getProfile(profile);
      if (current.ownerDid?.toLowerCase() !== verifiedSession.ownerDid.toLowerCase()) return;
      const session = await ProfileManager.getSession(profile) as Record<string, unknown> | null;
      if (session && session.delegationCid === verifiedDelegation.delegationCid &&
        session.signature === verifiedDelegation.signature && session.siwe === verifiedDelegation.siwe) {
        await syncAuthCredentialFiles(profilePath(profile));
        await ProfileManager.setProfileDurable(profile, current);
        saved = true;
      } else {
        const grants = await loadAdditionalDelegations(profile);
        const stored = grants.find((item) => item.delegation.cid === verifiedDelegation.delegationCid &&
          item.delegation.siweProof?.siwe === verifiedDelegation.siwe &&
          item.delegation.siweProof?.signature === verifiedDelegation.signature);
        if (stored) {
          const file = await open(additionalDelegationsPath(profile), "r");
          try { await file.sync(); } finally { await file.close(); }
          const directory = await open(profilePath(profile), "r");
          try { await directory.sync(); } finally { await directory.close(); }
          saved = true;
        }
      }
      if (entry.commandIntent !== undefined) {
        if (!entry.command) throw invalid("The command result has not been durably saved; no ACK was sent.");
        await verifyApprovalCommand(profile, entry, entry.command.request, entry.command.result,
          { delegation: verifiedDelegation, session: verifiedSession });
        await syncCommandFiles(profile, entry.command.result);
        saved = true;
      }
      if (saved && !currentPending) {
        // Another concurrent process already committed, ACKed, and removed this pending entry.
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
    let response: Response;
    try { response = await post(entry, "ack", ackKey, approvalRequestTimeoutMs(approvalWaits.get(entry), true)); }
    catch { throw new CLIError("APPROVAL_ACK_PENDING", "Approval is saved; ACK outcome is unknown. Retry this command to acknowledge the same result.", ExitCode.PENDING); }
    const result = await response.json().catch(() => null) as { ackId?: string; status?: string; code?: string } | null;
    const terminal = !response.ok && ["expired_result", "not_found", "acknowledged"].includes(result?.code ?? "");
    if (!terminal && (!response.ok || result?.ackId !== entry.ackId || result?.status !== "acknowledged")) {
      throw new CLIError("APPROVAL_ACK_PENDING", `Approval is saved; ACK is pending (HTTP ${response.status}). Retry this command.`, ExitCode.PENDING);
    }
    await updatePending(profile, (items) => entry.command
      ? items.map((item) => item.requestId === entry.requestId ? { ...entry, acknowledged: true } : item)
      : items.filter((item) => item.requestId !== entry.requestId));
  }
}
