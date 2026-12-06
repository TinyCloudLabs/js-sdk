import fs from 'node:fs';
import path from 'node:path';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import type { JsonWebKey } from 'node:crypto';
import { decodeTime, ulid } from 'ulid';
import { DelegatedAccess, NodeWasmBindings, activateValidatedRuntimeDelegation, deserializeDelegation, serializeDelegation } from '@tinycloud/node-sdk';
import type { IKVService, PortableDelegation, TinyCloudNode, TinyCloudSession } from '@tinycloud/node-sdk';
import { activateSessionWithHost, sameTinyCloudNode } from '@tinycloud/sdk-core';
import { createLink, isLinkError, resolveLink, signerFromJwk, linkIssuerPublicKey } from '@tinycloud/share-envelope/links';
import type { Ed25519PrivateJwk } from '@tinycloud/share-envelope/links';
import { CourierError, errInfo } from './errors.js';
import { cmd } from './program.js';
import { canonicalJson, requestHash } from './canonical.js';
import { assertExactAuthority, assertPeerDelegation, bareDid } from './authority.js';
import { k, PREFIX, peerReadPermissions } from './keys.js';
import { artifactA, artifactWithDelegation, parseArtifact, peerDaysOf, peerDelegationExpiryFor, validateArtifactIdentity } from './pairing.js';
import type { PairArtifact } from './pairing.js';
import { findPeer, loadKey, loadProfile, mkdirOwnerOnly, peerHandleFor, saveProfile, writeSecure } from './profile.js';
import type { AgentKey, Profile, StoredPeer } from './profile.js';
import { courierNode } from './node.js';
import { getJson, listAll, putCreate, putOverwrite } from './store.js';
import { recordOwnerSpaceWrite } from './thread.js';
import { isRecord, oneLine } from './a2a.js';
import { HANDLE } from './request.js';
import { requireFlag } from './args.js';
import type { ParsedArgs } from './args.js';
import { activateSession, INVITATION_MODES, selectedSession, sessionKey, validSessionId } from './guided.js';
import type { CourierSession, InvitationMode } from './guided.js';
import { canonicalInviteEmail, isShareLink, receiveEmailInvitation, sendEmailInvitation } from './email-invitation.js';
import { claimInviteSend, closeInvite, findPendingInvite, markInviteSent, newPendingInvite, obtainInviteKey, savePendingInvite } from './invite-approval.js';
import type { InviteApprovalTransport, PendingInvite } from './invite-approval.js';
import { openKeyInviteTransport } from './invite-openkey.js';
import { inviteNextLine, invitePendingNextLine, inviteServeNextLine, nextOnInvitePending } from './next-line.js';
import { ISSUED_DIR, JOINS_DIR, joinStateFile, localInvitationIds, readIssued, writeIssued } from './invitation-local.js';
import type { IssuedDone } from './invitation-local.js';
import { bootstrapOptions, bootstrapTarget, ensureCourierReady } from './commands.js';
import type { WatchLog } from './wake.js';

export { joinStateFile, joinedAlready } from './invitation-local.js';

const DEFAULT_API = 'https://api.tinycloud.xyz';
const DEFAULT_VIEWER = 'https://courier.tinycloud.xyz';
const DOMAIN = 'xyz.tinycloud.courier/invitation/v1\0';
const inviteStateKey = (id: string) => `${PREFIX}/me/state/invitations/${id}.json`;
const winnerKey = (id: string) => `${PREFIX}/me/consumed/invitations/${id}.json`;
const answerKey = (id: string) => `${PREFIX}/me/state/invitation-answers/${id}.json`;
const relayRoot = (id: string) => `${PREFIX}/to/invite-${id}/pairing/`;
const invitationsPrefix = `${PREFIX}/me/state/invitations/`;
/** Every invitation lasts at most 24 hours from its id's time (issueInvitation, newPendingInvite); a margin for clock skew. */
const INVITATION_MAX_AGE_MS = 86_400_000 + 600_000;

export interface CourierInvitation {
  type: 'courier-invitation';
  v: 1;
  id: string;
  issuer: string;
  host: string;
  /**
   * The one chat this pairing is for. Absent: an agent-level pairing (the whole `to/<peer>/` mailbox, like `courier pair`). Every
   * claim and answer must carry exactly this session id (or none), so a session-scoped invitation can never be widened.
   */
  session?: CourierSession;
  mode: InvitationMode | 'email';
  recipient?: string;
  expiresAt: string;
  artifact: PairArtifact;
  relay: { key: AgentKey; delegation: string };
}
interface Claim {
  invitationId: string;
  invitationHash: string;
  /** Present exactly when the invitation names a session (see `CourierInvitation.session`). */
  sessionId?: string;
  artifact: PairArtifact;
}
interface Answer extends Claim { claimHash: string }
interface Signed<T> { payload: T; signature: string }
interface InviteState { body: CourierInvitation; link?: string; completedAt?: string }
/**
 * `invitation-joins/<id>.json`. `body` is kept while the join is pending so it can finish without the link (TC-4538); it holds the
 * relay key, so it is removed once the join is `joined`, `expired`, `stale` (claimed by a key this profile no longer has), or `used`.
 */
interface JoinState { invitationHash: string; claim: Signed<Claim>; joined?: true; body?: CourierInvitation; expired?: true; stale?: true; used?: true }

function refuse(message: string): never { throw new CourierError('bad-invitation', message); }
function keys(value: Record<string, unknown>, required: string[], optional: string[] = []): void {
  if (required.some((key) => !Object.hasOwn(value, key)) || Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))) refuse('Unexpected invitation fields.');
}
function sameIdentity(a: string, b: string) { return a.toLowerCase() === b.toLowerCase(); }
const sessionIdOf = (body: CourierInvitation): string | undefined => body.session?.sessionId;
const withSession = (sessionId: string | undefined) => (sessionId === undefined ? {} : { sessionId });
const RESERVED_HANDLES = new Set(['__proto__', 'constructor', 'prototype']);
/** The default mailbox names: unique per invitation, so they never collide with another pairing. */
const defaultPeerHandle = (id: string) => `chat-${id}-recipient`;
const defaultCallMe = (id: string) => `chat-${id}-issuer`;

/**
 * A mailbox handle a pairing may use (`to/<handle>/`): the peer-handle alphabet, never an object-prototype name, and never the
 * `invite-` namespace the pairing relays live in.
 */
export function validPairHandle(value: unknown): value is string {
  return typeof value === 'string' && HANDLE.test(value) && !RESERVED_HANDLES.has(value) && !value.startsWith('invite-');
}
/** Two agents of one owner share one space, so their mailboxes for each other must have different names. */
function sameSpace(a: string, b: string | undefined): boolean { return b !== undefined && a.toLowerCase() === b.toLowerCase(); }

/** Strict Courier body codec; generic links do not confer chat authority. */
export function parseInvitation(value: unknown): CourierInvitation {
  if (!isRecord(value)) refuse('Invitation must be an object.');
  keys(value, ['type', 'v', 'id', 'issuer', 'host', 'mode', 'expiresAt', 'artifact', 'relay'], ['recipient', 'session']);
  if (value.type !== 'courier-invitation' || value.v !== 1 || typeof value.id !== 'string' || !validSessionId(value.id)) refuse('Unsupported Courier invitation.');
  if (typeof value.issuer !== 'string' || !linkIssuerPublicKey(value.issuer)) refuse('Invalid invitation signer.');
  if (typeof value.host !== 'string') refuse('Missing node origin.');
  let host: URL;
  try { host = new URL(value.host); } catch { return refuse('Invalid node origin.'); }
  if (host.origin !== value.host || (host.protocol !== 'https:' && !(host.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(host.hostname)))) refuse('Node must be an HTTPS origin (or a loopback test host).');
  if (value.mode !== 'email' && !INVITATION_MODES.includes(value.mode as InvitationMode)) refuse('Unknown invitation mode.');
  if (value.mode === 'named') {
    if (typeof value.recipient !== 'string' || !linkIssuerPublicKey(value.recipient)) refuse('Named invitations require an exact Courier did:key; use --mode email for a mailbox.');
  } else if (value.mode === 'email') {
    if (typeof value.recipient !== 'string' || value.recipient !== canonicalInviteEmail(value.recipient)) refuse('Email invitations require one canonical email address.');
  } else if (value.recipient !== undefined) refuse('Unexpected recipient constraint.');
  if (typeof value.expiresAt !== 'string' || !Number.isFinite(Date.parse(value.expiresAt)) || new Date(value.expiresAt).toISOString() !== value.expiresAt) refuse('Invalid invitation expiry.');
  if (value.session === undefined) {
    if (value.mode === 'email') refuse('Email invitations require an intended session.');
  } else {
    if (!isRecord(value.session)) refuse('Missing intended session.');
    keys(value.session, ['sessionId', 'subject', 'createdAt']);
    if (typeof value.session.sessionId !== 'string' || !validSessionId(value.session.sessionId) || typeof value.session.subject !== 'string'
      || value.session.subject.length > 1000 || typeof value.session.createdAt !== 'string' || !Number.isFinite(Date.parse(value.session.createdAt))) refuse('Invalid intended session.');
  }
  const art = parseArtifact(JSON.stringify(value.artifact));
  validateArtifactIdentity(art);
  if (art.step !== 'A' || art.from.courier !== value.issuer || !validPairHandle(art.peer) || !validPairHandle(art.callMe)
    || (value.mode === 'same-owner' && art.peer === art.callMe)) refuse('Invitation pairing does not match its signer or mailbox.');
  if (!isRecord(value.relay)) refuse('Missing pairing relay.');
  keys(value.relay, ['key', 'delegation']);
  if (!isRecord(value.relay.key) || value.relay.key.v !== 1 || typeof value.relay.key.did !== 'string' || !isRecord(value.relay.key.jwk)
    || typeof value.relay.delegation !== 'string') refuse('Invalid pairing relay.');
  return value as unknown as CourierInvitation;
}

function signed<T>(payload: T, key: AgentKey): Signed<T> {
  const privateKey = createPrivateKey({ key: key.jwk as JsonWebKey, format: 'jwk' });
  return { payload, signature: sign(null, Buffer.from(DOMAIN + canonicalJson(payload)), privateKey).toString('base64url') };
}
function checked<T>(value: unknown, did: string): Signed<T> {
  if (!isRecord(value)) refuse('Missing signed pairing response.');
  keys(value, ['payload', 'signature']);
  const raw = linkIssuerPublicKey(did);
  if (!raw || typeof value.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(value.signature)) refuse('Invalid pairing signature.');
  const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(raw).toString('base64url') }, format: 'jwk' });
  if (!verify(null, Buffer.from(DOMAIN + canonicalJson(value.payload)), key, Buffer.from(value.signature, 'base64url'))) refuse('Pairing response signature does not match its agent.');
  return value as unknown as Signed<T>;
}
function relayPermissions(body: CourierInvitation) {
  return [{ service: 'tinycloud.kv', space: body.artifact.spaceId, path: relayRoot(body.id), actions: ['tinycloud.kv/get', 'tinycloud.kv/put'] }];
}

/**
 * Verify the inviter's owner→agent chain before granting the inviter any read access. Every request goes to this
 * profile's own pinned node (`host`), never to the origin named in the invitation: the caller has already checked that
 * the two are the same TinyCloud node (`sameTinyCloudNode`), and the relay is activated and used on the pinned one.
 */
async function relayKv(body: CourierInvitation, node: TinyCloudNode, host: string): Promise<IKVService> {
  const delegation = deserializeDelegation(body.relay.delegation);
  const key = body.relay.key;
  const signer = signerFromJwk(key.jwk as unknown as Ed25519PrivateJwk);
  if (signer.did !== bareDid(key.did) || bareDid(delegation.delegateDID) !== signer.did || delegation.spaceId !== body.artifact.spaceId
    || !sameIdentity(delegation.ownerAddress, body.artifact.from.owner.split(':').at(-1)!)) refuse('Relay key, owner or space changed.');
  // This embedded key is only a pairing transport. The ordinary activation endpoint
  // verifies its signed parent chain; it is never installed as the recipient's identity.
  const installed: PortableDelegation[] = [];
  const active = await activateValidatedRuntimeDelegation({
    sessionDid: key.did,
    computeDelegationCid: (authorization) => node.computeDelegationCid(authorization),
    async useRuntimeDelegation(candidate) {
      const receipt = await activateSessionWithHost(host, candidate.delegationHeader);
      if (!receipt.success) refuse('The node refused the inviter owner proof.');
      installed.push(candidate);
    },
    getRuntimePermissionDelegations: () => installed,
  }, delegation, {
    host,
    authorize: (permissions) => { assertExactAuthority(permissions, relayPermissions(body), 'Pairing relay'); return true; },
  });
  if (bareDid(active.delegation.delegatorDID ?? '') !== body.issuer || active.delegation.spaceId !== body.artifact.spaceId) refuse('Relay signer does not match the inviter.');
  const wasm = new NodeWasmBindings();
  const session: TinyCloudSession = {
    address: delegation.ownerAddress, chainId: delegation.chainId, sessionKey: JSON.stringify(key.jwk), jwk: key.jwk as never,
    spaceId: delegation.spaceId, delegationCid: delegation.cid, delegationHeader: delegation.delegationHeader,
    verificationMethod: key.did, siwe: '', signature: '',
  };
  return new DelegatedAccess(session, delegation, host, wasm.invoke, wasm.invokeAny).kv;
}

/**
 * The other side's signed step: B (the joiner's claim, checked by the issuer) or C (the issuer's answer, checked by the joiner
 * against its own claim `claimArt`). The joiner names its own mailbox (`B.peer`); everything else is fixed by the invitation.
 */
async function validateIncoming(node: TinyCloudNode, profile: Profile, body: CourierInvitation, art: PairArtifact, claimArt?: PairArtifact): Promise<PortableDelegation> {
  validateArtifactIdentity(art);
  if (art.from.courier === profile.courierDid) refuse('Refusing to join this agent identity.');
  if (art.step === 'B') {
    if (art.callMe !== body.artifact.peer || !validPairHandle(art.peer)) refuse('Pairing mailbox changed.');
    if (sameSpace(art.spaceId, profile.spaceId)) {
      // One space, two agents: the joiner's mailbox must not be the issuer's, nor any existing pairing's mailbox in this space.
      const taken = findPeer(profile, art.peer);
      if (art.peer === body.artifact.peer || taken) refuse('The claimed mailbox is already used in this space.');
    }
  } else if (art.step !== 'C' || !claimArt || art.peer !== body.artifact.peer || art.callMe !== claimArt.peer) refuse('Pairing mailbox changed.');
  if (!art.delegation) refuse('Pairing mailbox changed.');
  const delegation = deserializeDelegation(art.delegation);
  if (delegation.spaceId !== art.spaceId || !sameIdentity(delegation.ownerAddress, art.from.owner.split(':').at(-1)!)) refuse('Pairing owner or space changed.');
  const expected = { issuer: art.from.courier, audience: profile.courierDid, spaceId: art.spaceId, mailbox: art.peer, sessionId: sessionIdOf(body) };
  const active = await activateValidatedRuntimeDelegation(node, delegation, {
    host: profile.host,
    authorize: (permissions) => { assertExactAuthority(permissions, peerReadPermissions(expected.mailbox, expected.spaceId, expected.sessionId), 'Session pairing'); return true; },
  });
  assertPeerDelegation(active, expected);
  return active.delegation;
}

/** The display name the other side signed into its artifact, kept for display only (never used to find a peer). */
function advertisedLabel(art: PairArtifact): { label?: string } {
  const label = typeof art.from.label === 'string' ? oneLine(art.from.label, 120).trim() : '';
  return label ? { label } : {};
}

function installPeer(profile: Profile, body: CourierInvitation, incoming: PairArtifact, inbound: PortableDelegation, outbound: PortableDelegation): StoredPeer {
  const handle = incoming.callMe;
  const sessionId = sessionIdOf(body);
  const existing = Object.hasOwn(profile.peers, handle) ? profile.peers[handle] : undefined;
  if (existing && (existing.courierDid !== incoming.from.courier || existing.sessionId !== sessionId)) refuse('Invitation would replace another pairing.');
  // A completion that is resumed after the peer was installed keeps the installed pairing (and every renewal since) as it is.
  if (existing?.status === 'paired' && existing.inbound) return existing;
  const peer: StoredPeer = {
    handle, ownerDid: incoming.from.owner, courierDid: incoming.from.courier, ...advertisedLabel(incoming), spaceId: incoming.spaceId,
    theirHandleForMe: incoming.peer, status: 'paired', ...withSession(sessionId), pairedAt: new Date().toISOString(),
    inbound: { delegation: serializeDelegation(inbound), cid: inbound.cid, expiresAt: inbound.expiry.toISOString() },
    outbound: [{ cid: outbound.cid, expiresAt: outbound.expiry.toISOString(), issuedAt: new Date().toISOString() }],
    ...peerDaysOf(incoming),
  };
  profile.peers[handle] = peer;
  saveProfile(profile);
  return peer;
}
/** The invited chat on this side (`handle` is this side's mailbox for the other). Agent-level invitations have none. */
async function publishSession(node: TinyCloudNode, profile: Profile, body: CourierInvitation, handle: string) {
  const session = body.session;
  if (!session) return;
  const meta = { threadId: session.sessionId, subject: session.subject, createdAt: session.createdAt,
    startedBy: { owner: body.artifact.from.owner, courier: body.issuer } };
  const key = k.threadMeta(handle, session.sessionId);
  if (!(await getJson(node.kv, key))) await putCreate(node.kv, key, meta);
  recordOwnerSpaceWrite(profile.courierDid, profile.spaceId, session.sessionId, key);
  const stateKey = sessionKey(session.sessionId);
  if (!(await getJson(node.kv, stateKey))) await putCreate(node.kv, stateKey, session);
  activateSession({ ...session, peer: handle });
}
function expiryCheck(body: CourierInvitation) {
  if (Date.parse(body.expiresAt) <= Date.now()) {
    const hint = body.mode === 'email' ? '' : ' The sender can issue a fresh private link for the intended chat with owner consent.';
    throw new CourierError('invite-expired', `Invitation expired; no session was created or substituted.${hint}`);
  }
}
function waitSeconds(args: ParsedArgs): number {
  const value = Number(args.get('wait') ?? '300');
  if (!Number.isInteger(value) || value < 1 || value > 604800) throw new CourierError('usage', '--wait must be an integer from 1 to 604800 seconds.');
  return value;
}
const sleep = () => new Promise<void>((resolve) => setTimeout(resolve, 250));

type ServeStep = { status: 'paired'; peer: StoredPeer } | { status: 'pending' };

/**
 * One look at an issued invitation: reserve a valid claim as the one durable winner (create-only, so a restart or a second
 * process cannot issue C to a different claimant), answer it, install the peer and publish the answer. Every claim, winner and
 * answer is verified here on every path; nothing is accepted on the node's word.
 */
async function serveStep(node: TinyCloudNode, profile: Profile, body: CourierInvitation, invitationHash: string, completedAt?: string): Promise<ServeStep> {
  const sessionId = sessionIdOf(body);
  let winner = await getJson<Signed<Claim>>(node.kv, winnerKey(body.id));
  if (!winner) {
    const candidate = await getJson<Signed<Claim>>(node.kv, `${relayRoot(body.id)}claim.json`);
    if (candidate) {
      const art = parseArtifact(JSON.stringify(candidate.value.payload?.artifact));
      const claim = checked<Claim>(candidate.value, art.from.courier);
      if (claim.payload.invitationId !== body.id || claim.payload.invitationHash !== invitationHash || claim.payload.sessionId !== sessionId || art.step !== 'B') refuse('Claim targets another invitation or session.');
      if (body.mode === 'named' && art.from.courier !== body.recipient) refuse('Claim is not from the named recipient.');
      if (body.mode === 'same-owner' && !sameIdentity(art.from.owner, profile.ownerDid!)) refuse('Claim belongs to a different owner.');
      await validateIncoming(node, profile, body, art);
      try { await putCreate(node.kv, winnerKey(body.id), claim); } catch (error) {
        if (!(error instanceof CourierError && error.code === 'conflict')) throw error;
      }
      winner = await getJson<Signed<Claim>>(node.kv, winnerKey(body.id));
      if (!winner) refuse('Winner reservation was not persisted.');
    }
  }
  if (!winner) return { status: 'pending' };
  const claim = winner.value;
  const artB = parseArtifact(JSON.stringify(claim.payload.artifact));
  checked<Claim>(claim, artB.from.courier);
  if (claim.payload.invitationId !== body.id || claim.payload.invitationHash !== invitationHash || claim.payload.sessionId !== sessionId || artB.step !== 'B') refuse('Reserved winner does not match this invitation.');
  if (body.mode === 'named' && artB.from.courier !== body.recipient) refuse('Reserved winner is not the named recipient.');
  if (body.mode === 'same-owner' && !sameIdentity(artB.from.owner, profile.ownerDid!)) refuse('Reserved winner belongs to a different owner.');
  // A completed invitation whose pairing is gone was revoked since: it is never paired again from the old claim. The profile is read
  // again here: another process (a watcher, the next command) may have finished this invitation meanwhile.
  const current = loadProfile();
  const issued = readIssued(body.id);
  if (!Object.hasOwn(current.peers, body.artifact.peer) && (completedAt !== undefined || issued?.done === 'paired' || issued?.installed === true)) {
    throw new CourierError('invite-used', 'This invitation was already completed and its pairing has since been removed; nothing was restored. Get owner consent for a fresh invitation.');
  }
  const inbound = await validateIncoming(node, profile, body, artB);
  let answer = await getJson<Signed<Answer>>(node.kv, answerKey(body.id));
  if (!answer) {
    // A peer grant, not the link: it lasts the peer period (clamped to the owner grant), never the 24-hour link window.
    const outbound = await node.delegateTo(artB.from.courier, peerReadPermissions(body.artifact.peer, profile.spaceId!, sessionId), { expiry: peerDelegationExpiryFor(artB), requireActivation: true });
    const artC = artifactWithDelegation('C', profile, outbound.delegation, body.artifact.peer, artB.peer);
    const response = signed<Answer>({ invitationId: body.id, invitationHash, ...withSession(sessionId), claimHash: requestHash(claim), artifact: artC }, loadKey());
    try { await putCreate(node.kv, answerKey(body.id), response); } catch (error) {
      if (!(error instanceof CourierError && error.code === 'conflict')) throw error;
    }
    answer = await getJson<Signed<Answer>>(node.kv, answerKey(body.id));
    if (!answer) refuse('Pairing answer was not persisted.');
  }
  const response = checked<Answer>(answer.value, body.issuer).payload;
  if (response.invitationId !== body.id || response.invitationHash !== invitationHash || response.sessionId !== sessionId || response.claimHash !== requestHash(claim)) refuse('Stored answer does not match the reserved winner.');
  const artC = parseArtifact(JSON.stringify(answer.value.payload.artifact));
  if (artC.step !== 'C' || artC.from.courier !== profile.courierDid || artC.peer !== body.artifact.peer || artC.callMe !== artB.peer) refuse('Stored answer does not match the reserved winner.');
  const peer = installPeer(current, body, artB, inbound, deserializeDelegation(artC.delegation!));
  markIssued(body, { installed: true });
  await publishSession(node, profile, body, peer.handle);
  await putOverwrite(node.kv, `${relayRoot(body.id)}answer.json`, answer.value);
  markIssued(body, { installed: true, done: 'paired' });
  if (completedAt === undefined) await recordCompleted(node, body.id);
  return { status: 'paired', peer };
}

/** Best effort: the local index says whether this invitation still needs work. */
function markIssued(body: { id: string; expiresAt?: string }, state: { installed?: true; done?: IssuedDone } = {}): void {
  try {
    const prev = readIssued(body.id);
    const expiresAt = body.expiresAt ?? prev?.expiresAt;
    const installed = state.installed ?? (state.done === 'paired' ? true : prev?.installed);
    writeIssued({
      v: 1,
      id: body.id,
      ...(expiresAt ? { expiresAt } : {}),
      ...(installed ? { installed: true } : {}),
      ...(state.done ? { done: state.done } : {}),
    });
  } catch { /* the remote state still says it */ }
}

/** Best effort: the issuer state records the completion, so a scan of `me/state/invitations/` skips it without serving it again. */
async function recordCompleted(node: TinyCloudNode, id: string): Promise<void> {
  try {
    const state = await getJson<InviteState>(node.kv, inviteStateKey(id));
    if (state && state.value.completedAt === undefined) await putOverwrite(node.kv, inviteStateKey(id), { ...state.value, completedAt: new Date().toISOString() });
  } catch { /* the local index still says it */ }
}

/** Serve one durable winner. A restart cannot issue C to a different claimant. */
export async function serveInvitation(node: TinyCloudNode, profile: Profile, body: CourierInvitation, wait: number, completedAt?: string) {
  const deadline = Math.min(Date.parse(body.expiresAt), Date.now() + wait * 1000);
  const invitationHash = requestHash(body);
  for (;;) {
    expiryCheck(body);
    const step = await serveStep(node, profile, body, invitationHash, completedAt);
    if (step.status === 'paired') {
      console.log(JSON.stringify({ status: 'paired', invitationId: body.id, ...withSession(sessionIdOf(body)), peer: body.artifact.peer }));
      return;
    }
    if (Date.now() >= deadline) throw new CourierError('invite-pending', `No claim received. Resume with courier invite serve ${body.id}; the same invitation and winner reservation are preserved.`);
    await sleep();
  }
}

/**
 * When the owner authority this node holds ends: the restored session's end, which for a leased owner grant the node has
 * renewed is past the grant's first signed end (`profile.grantExpiresAt`). The saved end is used only without a session.
 */
export function ownerAuthorityEnd(node: Pick<TinyCloudNode, 'sessionEnd'>, profile: Pick<Profile, 'grantExpiresAt'>): number {
  const end = node.sessionEnd?.getTime();
  return end !== undefined && Number.isFinite(end) ? end : Date.parse(profile.grantExpiresAt!);
}

/** Build one invitation with its pairing relay and store it as this issuer's state. Sends nothing. */
export async function issueInvitation(node: TinyCloudNode, profile: Profile, session: CourierSession | undefined, mode: CourierInvitation['mode'], recipient: string | undefined, fixed?: { id: string; expiresAt: string }, handles: { peer?: string } = {}): Promise<CourierInvitation> {
  const id = fixed?.id ?? ulid();
  const manager = new NodeWasmBindings().createSessionManager();
  const keyId = manager.createSessionKey('courier-relay');
  const key: AgentKey = { v: 1, did: manager.getDID(keyId), jwk: JSON.parse(manager.jwk(keyId)!), createdAt: new Date().toISOString() };
  const expiresAt = fixed?.expiresAt ?? new Date(Math.floor(Math.min(Date.now() + 86400000, ownerAuthorityEnd(node, profile)) / 1000) * 1000).toISOString();
  // The issuer's mailbox for the recipient: `--as`, else a name unique to this invitation. The name it suggests for itself is its own
  // handle only when the invitation is already readable-handle or agent-level (Courier 0.10 joiners accept only the unique names), and
  // never between two agents of one owner (one space), where only the unique default cannot collide.
  const peer = handles.peer ?? defaultPeerHandle(id);
  const suggest = (handles.peer !== undefined || !session) && mode !== 'same-owner' && validPairHandle(profile.selfHandle) && profile.selfHandle !== peer;
  const callMe = suggest ? profile.selfHandle! : defaultCallMe(id);
  const body: CourierInvitation = {
    type: 'courier-invitation', v: 1, id, issuer: profile.courierDid, host: profile.host, ...(session ? { session } : {}), mode,
    ...(recipient ? { recipient } : {}), expiresAt, artifact: artifactA(profile, peer, callMe), relay: { key, delegation: '' },
  };
  const relay = await node.delegateTo(bareDid(key.did), relayPermissions(body), { expiry: Date.parse(expiresAt) - Date.now(), requireActivation: true });
  body.relay.delegation = serializeDelegation(relay.delegation);
  parseInvitation(body);
  await putCreate(node.kv, inviteStateKey(id), { body });
  // Lets later commands on this machine finish the pairing without scanning the space (TC-4538).
  markIssued(body);
  return body;
}

/** Test seams: how the profile's node is opened, where the share id comes from, and the Share step. */
export interface InviteDeps {
  node?: (profile: Profile) => Promise<TinyCloudNode>;
  send?: typeof sendEmailInvitation;
  /** The approver for a per-invitation key; OpenKey by default. */
  approval?: InviteApprovalTransport;
}

/** The command. Its collaborators (node, approver, sender) are fixed: nothing the embedder passes can stand in for the owner's approval. */
export function cmdInvite(args: ParsedArgs): Promise<void> {
  return runInvite(args, {});
}

const inviteUsage = 'courier invite [--session <id>] --mode same-owner|anyone|named [--as <handle>] --consent';

/** A mailbox name chosen with `--as` must be free: not a peer or alias of this profile, and no messages under it in this space. */
async function assertFreeHandle(node: TinyCloudNode, profile: Profile, handle: string, flag: string): Promise<void> {
  if (!validPairHandle(handle)) throw new CourierError('usage', `${flag} must be 1-64 letters, digits, '_' or '-', and must not start with "invite-".`);
  if (findPeer(profile, handle)) throw new CourierError('usage', `${handle} already names a peer of this profile; choose another ${flag}.`);
  if ((await listAll(node.kv, k.toPeer(handle))).length) {
    throw new CourierError('usage', `The mailbox ${handle} already holds data in this space (another agent of this owner may use it); choose another ${flag}.`);
  }
}

/** Test boundary: the same command with injected collaborators. Not exported from the package entry point. */
export async function runInvite(args: ParsedArgs, deps: InviteDeps): Promise<void> {
  const profile = loadProfile();
  const node = await (deps.node ?? courierNode)(profile);
  if (args.positional[0] === 'complete') return completeCommand(node, args);
  const wait = waitSeconds(args);
  if (args.positional[0] === 'serve') {
    const id = args.positional[1] ?? '';
    if (!validSessionId(id)) throw new CourierError('usage', 'courier invite serve <invitationId>');
    const state = await getJson<InviteState>(node.kv, inviteStateKey(id));
    if (!state) refuse(`No invitation issued by this profile. Use the original issuer profile, or get owner consent to make a fresh private link with \`${cmd('invite --help')}\`.`);
    const body = parseInvitation(state.value.body);
    if (body.issuer !== profile.courierDid || !sameIdentity(body.artifact.from.owner, profile.ownerDid!) || !sameTinyCloudNode(body.host, profile.host)) refuse('Invitation belongs to another issuer.');
    expiryCheck(body);
    if (!await getJson(node.kv, winnerKey(id))) console.error(inviteServeNextLine(state.value.link));
    return serveInvitation(node, profile, body, wait, state.value.completedAt).catch(nextOnInvitePending(invitePendingNextLine(id, wait)));
  }
  const mode = requireFlag(args, 'mode', `${inviteUsage}`);
  if (mode !== 'email' && !INVITATION_MODES.includes(mode as InvitationMode)) throw new CourierError('usage', 'Choose exactly one invitation mode: same-owner, anyone, named.');
  if (args.get('consent') !== 'true') throw new CourierError('consent-required', 'Owner consent is required: pass --consent to invite a participant to this session.');
  let recipient: string | undefined;
  if (mode === 'email') {
    recipient = canonicalInviteEmail(requireFlag(args, 'recipient', 'courier invite --session <id> --mode email --recipient <email> --consent'));
  } else if (mode === 'named') {
    const target = requireFlag(args, 'recipient', 'Named invitations require --recipient <did:key|verified-peer-handle>.');
    const peer = target.startsWith('did:key:') ? undefined : findPeer(profile, target);
    recipient = target.startsWith('did:key:') ? target : peer?.status === 'paired' && peer.inbound ? peer.courierDid : undefined;
    if (!recipient || !linkIssuerPublicKey(recipient)) throw new CourierError('unsupported-recipient', 'Use an exact Courier did:key or a verified paired handle. Email identifiers are not supported.');
    if (recipient === profile.courierDid) refuse('Refusing to invite this agent identity.');
    if (peer) await validateHandle(node, profile, peer);
  } else if (args.has('recipient')) throw new CourierError('usage', '--recipient is only valid in named mode.');
  // Without --session the invitation pairs the two agents for every chat (the whole mailbox, like `courier pair`).
  if (!args.has('session') && (mode === 'email' || args.has('peer'))) {
    throw new CourierError('usage', mode === 'email' ? '--mode email needs --session <id>: an email invitation is for one chat.' : '--peer selects a paired session and needs --session <id>.');
  }
  const asHandle = args.has('as') ? requireFlag(args, 'as', `${inviteUsage}`) : undefined;
  if (asHandle !== undefined) await assertFreeHandle(node, profile, asHandle, '--as');
  const selected = args.has('session') ? await selectedSession(node, profile, requireFlag(args, 'session', 'courier invite --session <id>'), peerHandleFor(profile, args.get('peer'))) : undefined;
  const session = selected ? { sessionId: selected.sessionId, subject: selected.subject, createdAt: selected.createdAt } : undefined;
  // Email invitations need an owner approval for exactly one Share key, chosen by the approver. Until it is given nothing
  // is created: no relay delegation, invitation state, Share key, link or email.
  let shareId: string | undefined;
  let fixed: { id: string; expiresAt: string } | undefined;
  let pending: PendingInvite | undefined;
  if (mode === 'email') {
    const emailSession = session!;
    const now = Date.now();
    pending = findPendingInvite(profile, emailSession.sessionId, recipient!, now) ?? newPendingInvite(profile, { sessionId: emailSession.sessionId, subjectName: emailSession.subject, recipient: recipient! }, now, ownerAuthorityEnd(node, profile));
    savePendingInvite(pending);
    let approved;
    try {
      approved = await obtainInviteKey({ node, profile, key: loadKey(), transport: deps.approval ?? openKeyInviteTransport(), pending, waitMs: wait * 1000,
        onApprovalUrl: (url) => console.error(`Approve this invitation in OpenKey (accept by ${pending!.acceptanceExpiresAt}): ${url}`) });
    } catch (error) {
      if (!(error instanceof CourierError) || (error.code !== 'approval-unavailable' && error.code !== 'invite-approval-refused')) throw error;
      throw new CourierError('invite-authority-missing',
        "No owner approval for this invitation's share key could be requested, so nothing was created: no pairing relay delegation, invitation state, Share key, link or email.");
    }
    if (approved.status === 'awaiting') {
      throw new CourierError('invite-approval-pending', `Waiting for the owner's approval (accept by ${pending.acceptanceExpiresAt}): ${approved.approvalUrl}. Run the same command again to continue; nothing has been created or sent.`);
    }
    if (emailSession.sessionId !== pending.sessionId || emailSession.subject !== pending.subjectName) {
      closeInvite(pending);
      throw new CourierError('bad-invitation', 'The session changed since the owner approved this invitation; nothing was sent. Start a new invitation.');
    }
    claimInviteSend(pending);
    shareId = approved.shareId;
    fixed = { id: pending.invitationId, expiresAt: pending.acceptanceExpiresAt };
  }
  let body: CourierInvitation;
  try {
    body = await issueInvitation(node, profile, session, mode as CourierInvitation['mode'], recipient, fixed, { peer: asHandle });
    if (shareId !== undefined) {
      if (pending && (body.id !== pending.invitationId || body.recipient !== pending.recipient || body.expiresAt !== pending.acceptanceExpiresAt || body.session?.sessionId !== pending.sessionId)) {
        throw new CourierError('bad-invitation', 'The invitation differs from the one that was approved; nothing was sent.');
      }
      // The bearer link goes to the mailbox only; it is never printed or stored.
      await (deps.send ?? sendEmailInvitation)(node, profile, body, { shareId: () => shareId! });
      if (pending) markInviteSent(pending);
    }
  } catch (error) {
    // A send that failed after the approval was claimed ends this invitation: the claim stays (no second send for the same
    // approval) and the pending record is closed, so the next run asks the owner again instead of waiting out the window.
    if (pending) closeInvite(pending);
    throw error;
  }
  const id = body.id;
  const expiresAt = body.expiresAt;
  if (shareId !== undefined) {
    console.log(JSON.stringify({ status: 'invitation', invitationId: id, sessionId: session?.sessionId, mode, recipient, expiresAt }));
    return serveInvitation(node, profile, body, wait);
  }
  const result = await createLink({ type: 'courier', issuerKey: signerFromJwk(loadKey().jwk as unknown as Ed25519PrivateJwk),
    apiOrigin: process.env.COURIER_LINKS_API_ORIGIN ?? DEFAULT_API, linkOrigin: process.env.COURIER_LINK_ORIGIN ?? DEFAULT_VIEWER,
    expiresAt: new Date(expiresAt), plaintext: new TextEncoder().encode(canonicalJson(body)) });
  await putOverwrite(node.kv, inviteStateKey(id), { body, link: result.link });
  console.log(JSON.stringify({ status: 'invitation', invitationId: id, sessionId: session?.sessionId, mode, peer: body.artifact.peer, link: result.link, expiresAt }));
  return serveInvitation(node, profile, body, wait).catch(nextOnInvitePending(inviteNextLine(id)));
}

async function validateHandle(node: TinyCloudNode, profile: Profile, peer: StoredPeer) {
  if (!peer.inbound || !peer.theirHandleForMe) refuse('Recipient handle is not verified.');
  const active = await activateValidatedRuntimeDelegation(node, deserializeDelegation(peer.inbound.delegation), { host: profile.host });
  assertPeerDelegation(active, { issuer: peer.courierDid, audience: profile.courierDid, spaceId: peer.spaceId, mailbox: peer.theirHandleForMe, sessionId: peer.sessionId });
}

/**
 * `courier join <link> --consent` and `start --link`. A profile that is not set up yet is set up first, against this machine's own
 * configuration (`--host`, `COURIER_HOST`, the default node), never the node the link names (TC-4539): a link that cannot be joined
 * from here is refused before any key, profile or approval request is made.
 */
export async function joinInvitation(link: string, args: ParsedArgs): Promise<void> {
  if (args.get('consent') !== 'true') throw new CourierError('consent-required', 'Joining delegates read access to your side of this session. Pass --consent after owner approval.');
  const wait = waitSeconds(args);
  const setup = bootstrapOptions(args);
  const as = args.has('as') ? requireFlag(args, 'as', 'courier join <link> --consent --as <handle>') : undefined;
  if (as !== undefined && !validPairHandle(as)) throw new CourierError('usage', `--as must be 1-64 letters, digits, '_' or '-', and must not start with "invite-".`);
  let body: CourierInvitation;
  if (isShareLink(link)) {
    // The email invitation is encrypted until the mailbox is proven with this agent's key, so the agent is set up first.
    if (!bootstrapTarget(setup).ready) await ensureCourierReady(setup);
    const received = await receiveEmailInvitation(link, args.has('code-stdin'));
    if (received === undefined) return;
    body = received;
  } else {
    const opened = await resolveLink(link, { apiOrigin: process.env.COURIER_LINKS_API_ORIGIN ?? DEFAULT_API,
      trustedOrigins: [process.env.COURIER_LINK_ORIGIN ?? DEFAULT_VIEWER], validateBody: (type, value) => { if (type !== 'courier') refuse('Not a Courier invitation.'); parseInvitation(value); } })
      .catch((error: unknown) => {
        if (!isLinkError(error)) throw error;
        const hint = error.code === 'service_unavailable'
          ? 'Retry the same invitation URL when the service is available.'
          : error.code === 'gone' || error.code === 'expired'
            ? 'Ask the sender for a fresh private invitation link.'
            : 'Ask the sender for the exact full invitation URL, including its fragment. If it still fails, ask for a fresh private link.';
        throw new CourierError(error.code, `Could not open this Courier invitation. ${hint}`, { cause: error });
      });
    body = parseInvitation(opened.value);
    if (opened.header.audience !== (process.env.COURIER_LINKS_API_ORIGIN ?? DEFAULT_API) || opened.header.expiresAt !== body.expiresAt) refuse('Invitation audience or expiry changed.');
    const target = bootstrapTarget(setup);
    if (!target.ready) {
      // Everything the link alone can refuse is refused before a key, profile or approval request exists.
      expiryCheck(body);
      if (!sameTinyCloudNode(body.host, target.host)) {
        refuse('Invitation uses another node than this Courier is set up for; nothing was created. To join on that node, set it up with --host <node> (or COURIER_HOST) yourself.');
      }
      if (target.courierDid !== undefined && body.issuer === target.courierDid) refuse('Refusing to join this agent identity.');
      if (body.mode === 'named' && body.recipient !== target.courierDid) {
        refuse('Invitation is addressed to another agent key, which a new Courier setup cannot have; nothing was created. Ask the sender for a fresh private link addressed to your Courier key.');
      }
      if (body.mode === 'same-owner' && target.ownerDid !== undefined && !sameIdentity(body.artifact.from.owner, target.ownerDid)) refuse('Invitation requires another agent of the same owner.');
      await ensureCourierReady(setup);
    }
  }
  return joinWithBody(body, wait, { as });
}

/** Refusals that need only the profile and the invitation (no node). */
function joinChecks(profile: Profile, body: CourierInvitation): void {
  if (!sameTinyCloudNode(body.host, profile.host)) refuse('Invitation uses another node host; no setup or session was changed.');
  if (body.issuer === profile.courierDid) refuse('Refusing to join this agent identity.');
  if (body.mode === 'same-owner' && !sameIdentity(body.artifact.from.owner, profile.ownerDid!)) refuse('Invitation requires another agent of the same owner.');
  if (body.mode === 'named' && body.recipient !== profile.courierDid) refuse('Invitation is addressed to another agent key. Use the intended profile or ask the sender for a fresh private link addressed to your current Courier key.');
}

/**
 * This side's mailbox for the inviter (`to/<handle>/` in this space). `--as` must be free. Otherwise the name the inviter suggested,
 * when it is free here and nothing is stored under it; else the name unique to this invitation. Two agents of one owner share a space,
 * so between them only `--as` or the unique name is used, and never the inviter's own mailbox.
 */
async function chooseJoinHandle(node: TinyCloudNode, profile: Profile, body: CourierInvitation, requested: string | undefined): Promise<string> {
  const oneSpace = sameSpace(body.artifact.spaceId, profile.spaceId);
  if (oneSpace) {
    const taken = findPeer(profile, body.artifact.peer);
    if (taken) refuse("The inviter's mailbox name is already used by another pairing in this space. Ask the sender for a fresh private link.");
  }
  const unique = defaultCallMe(body.id);
  if (requested !== undefined) {
    if (oneSpace && requested === body.artifact.peer) throw new CourierError('usage', `--as ${requested} is the inviter's own mailbox in this space; choose another --as.`);
    await assertFreeHandle(node, profile, requested, '--as');
    return requested;
  }
  const suggested = body.artifact.callMe;
  if (!oneSpace && suggested !== unique && validPairHandle(suggested) && !findPeer(profile, suggested) && !(await listAll(node.kv, k.toPeer(suggested))).length) return suggested;
  if (findPeer(profile, unique) || (oneSpace && unique === body.artifact.peer)) refuse(`No free mailbox name for this invitation; pass --as <handle>.`);
  return unique;
}

/** Put this side's claim on the relay (create-only). Someone else's claim there means another recipient won. */
async function postClaim(relay: IKVService, body: CourierInvitation, state: JoinState): Promise<void> {
  try { await putCreate(relay, `${relayRoot(body.id)}claim.json`, state.claim); } catch (error) {
    if (!(error instanceof CourierError && error.code === 'conflict')) throw error;
    const existing = await getJson<Signed<Claim>>(relay, `${relayRoot(body.id)}claim.json`);
    if (!existing || requestHash(existing.value) !== requestHash(state.claim)) {
      const hint = body.mode === 'email' ? '' : ' Ask the sender for a fresh private link.';
      throw new CourierError('invite-used', `Another recipient has already claimed this invitation.${hint}`);
    }
  }
}

/** One look for the issuer's answer: verified, installed and recorded as joined (the saved invitation and relay key are dropped). */
async function answerOnce(node: TinyCloudNode, profile: Profile, body: CourierInvitation, state: JoinState, relay: IKVService, file: string): Promise<StoredPeer | undefined> {
  const got = await getJson<Signed<Answer>>(relay, `${relayRoot(body.id)}answer.json`);
  if (!got) return undefined;
  const answer = checked<Answer>(got.value, body.issuer).payload;
  if (answer.invitationId !== body.id || answer.invitationHash !== state.invitationHash || answer.sessionId !== sessionIdOf(body)) refuse('Pairing answer belongs to another claim or session.');
  if (answer.claimHash !== requestHash(state.claim)) {
    scrubJoinState(file, state, 'used');
    const hint = body.mode === 'email' ? '' : ' Ask the sender for a fresh private link.';
    throw new CourierError('invite-used', `Another recipient has already claimed this invitation.${hint}`);
  }
  const artC = parseArtifact(JSON.stringify(answer.artifact));
  if (artC.step !== 'C' || artC.from.courier !== body.issuer || artC.from.owner !== body.artifact.from.owner || artC.spaceId !== body.artifact.spaceId) refuse('Pairing issuer changed.');
  const claimArt = parseArtifact(JSON.stringify(state.claim.payload.artifact));
  const inbound = await validateIncoming(node, profile, body, artC, claimArt);
  const outbound = deserializeDelegation(claimArt.delegation!);
  // Read again: another process may have finished this join meanwhile (then its installed pairing is kept as it is).
  const peer = installPeer(loadProfile(), body, artC, inbound, outbound);
  await publishSession(node, profile, body, peer.handle);
  scrubJoinState(file, state, 'joined');
  return peer;
}

function scrubJoinState(file: string, state: JoinState, outcome: 'joined' | 'expired' | 'stale' | 'used'): void {
  writeSecure(file, { invitationHash: state.invitationHash, claim: state.claim, [outcome]: true } satisfies JoinState);
}

function readJoinState(file: string): JoinState | undefined {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as JoinState; } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    // A parser error can quote file contents, and pending joins hold a relay key.
    if (error instanceof SyntaxError) throw new CourierError('bad-profile', `Invalid ${path.basename(file)}: the file is unreadable or corrupt.`);
    throw error;
  }
}

/** Everything after the invitation body is in hand: the relay claim, the issuer's answer and the installed peer. */
export async function joinWithBody(body: CourierInvitation, wait: number, options: { as?: string } = {}): Promise<void> {
  expiryCheck(body);
  const profile = loadProfile();
  // Before any node is contacted: the two production origins of one node are the same node (TC-4513); anything else is
  // refused. All traffic then stays on profile.host, never the origin the invitation names.
  if (!sameTinyCloudNode(body.host, profile.host)) refuse('Invitation uses another node host; no setup or session was changed.');
  const node = await courierNode(profile);
  joinChecks(profile, body);
  const hash = requestHash(body);
  const localFile = joinStateFile(body.id);
  // Owner-only: while pending, the record holds the invitation's relay key.
  mkdirOwnerOnly(path.dirname(localFile));
  let state = readJoinState(localFile);
  if (state && (state.invitationHash !== hash || state.joined || state.used)) {
    const sameInvite = state.invitationHash === hash;
    const hint = body.mode === 'email' ? '' : sameInvite && state.joined
      ? ` Use \`${cmd('start')}\` to find your chat.`
      : ' Ask the sender for a fresh private link.';
    const message = sameInvite && state.used
      ? `Another recipient has already claimed this invitation.${hint}`
      : `Invitation already joined or changed. No other session was activated.${hint}`;
    throw new CourierError('invite-used', message);
  }
  // A claim signed by a key this profile no longer has (`init --rotate-key`) can never be completed by it.
  if (state && state.claim?.payload?.artifact?.from?.courier !== profile.courierDid) {
    scrubJoinState(localFile, state, 'stale');
    throw new CourierError('invite-used', 'This invitation was claimed with a previous Courier key. No session was activated. Ask the sender for a fresh private link.');
  }
  if (state && options.as !== undefined && state.claim.payload.artifact.peer !== options.as) {
    throw new CourierError('usage', `This invitation was already claimed as ${state.claim.payload.artifact.peer}; run the same command without --as, or with --as ${state.claim.payload.artifact.peer}.`);
  }
  const relay = await relayKv(body, node, profile.host);
  if (!state) {
    const handle = await chooseJoinHandle(node, profile, body, options.as);
    const sessionId = sessionIdOf(body);
    // A peer grant, not the link: it lasts the peer period (clamped to the owner grant), never the 24-hour link window.
    const outbound = await node.delegateTo(body.issuer, peerReadPermissions(handle, profile.spaceId!, sessionId), { expiry: peerDelegationExpiryFor(body.artifact), requireActivation: true });
    const artB = artifactWithDelegation('B', profile, outbound.delegation, handle, body.artifact.peer);
    // The invitation is kept beside the claim while the join is pending, so a later command can finish it without the link.
    state = { invitationHash: hash, claim: signed<Claim>({ invitationId: body.id, invitationHash: hash, ...withSession(sessionId), artifact: artB }, loadKey()), body };
    writeSecure(localFile, state);
  } else if (!state.body) {
    state = { ...state, body };
    writeSecure(localFile, state);
  }
  try { await postClaim(relay, body, state); } catch (error) {
    if (error instanceof CourierError && error.code === 'invite-used') scrubJoinState(localFile, state, 'used');
    throw error;
  }
  const deadline = Math.min(Date.parse(body.expiresAt), Date.now() + wait * 1000);
  for (;;) {
    expiryCheck(body);
    const peer = await answerOnce(node, profile, body, state, relay, localFile);
    if (peer) {
      if (body.session) console.log(JSON.stringify({ status: 'active', invitationId: body.id, session: { ...body.session, peer: peer.handle } }));
      else console.log(JSON.stringify({ status: 'paired', invitationId: body.id, peer: peer.handle }));
      return;
    }
    if (Date.now() >= deadline) throw new CourierError('invite-pending', `Issuer has not completed pairing yet. Ask them to resume invite serve, then join the same link; no different session was created. Your next Courier command (or \`${cmd('invite complete')}\`) also finishes it once they answer.`);
    await sleep();
  }
}

export async function cmdJoin(args: ParsedArgs) {
  const link = args.positional[0] ?? requireFlag(args, 'link', 'courier join <link> --consent');
  return joinInvitation(link, args);
}

// ---------- asynchronous completion (TC-4538) ----------

export type InvitationStatus = 'paired' | 'pending' | 'completed' | 'expired' | 'skipped' | 'error';
export interface InvitationResult {
  invitationId: string;
  /** `issuer`: an invitation this agent issued; `joiner`: one it claimed. */
  side: 'issuer' | 'joiner';
  status: InvitationStatus;
  peer?: string;
  sessionId?: string;
  error?: { code: string; message: string };
}
export interface CompleteOptions {
  /** Also list this agent's issued invitations in the space (the watcher and `invite complete`); otherwise local records only. */
  remote?: boolean;
  /** Only this invitation id. */
  only?: string;
}

function failure(error: unknown): { code: string; message: string } {
  const info = errInfo(error);
  return { code: typeof info.code === 'string' && info.code ? info.code : 'error', message: info.message };
}

/**
 * One pass over invitations that may still need finishing: issued ones whose claim may have arrived, and joins whose answer may have
 * arrived. Each one is verified exactly as `invite serve` and `join` verify it, and each one's failure is reported in its result
 * only: one bad claim, forged answer or unreachable relay never stops the others or the command that runs the pass. With no
 * pending local record and `remote` unset, no request is made.
 */
export async function completePendingInvitations(node: TinyCloudNode, profile: Profile, options: CompleteOptions = {}): Promise<{ installed: number; results: InvitationResult[] }> {
  const results: InvitationResult[] = [];
  if (profile.status !== 'ready' || !profile.spaceId || !profile.ownerDid) return { installed: 0, results };
  await completeJoins(node, profile, options, results);
  await completeIssued(node, profile, options, results);
  return { installed: results.filter((result) => result.status === 'paired').length, results };
}

async function completeJoins(node: TinyCloudNode, profile: Profile, options: CompleteOptions, results: InvitationResult[]): Promise<void> {
  for (const id of localInvitationIds(JOINS_DIR)) {
    if (options.only !== undefined && id !== options.only) continue;
    const side = 'joiner';
    const file = joinStateFile(id);
    let state: JoinState | undefined;
    try { state = readJoinState(file); } catch (error) { results.push({ invitationId: id, side, status: 'error', error: failure(error) }); continue; }
    if (!isRecord(state)) continue;
    if (state.joined || state.expired || state.stale || state.used || !isRecord(state.body)) {
      if (options.only !== undefined) {
        results.push(state.joined ? { invitationId: id, side, status: 'completed' }
          : state.expired ? { invitationId: id, side, status: 'expired' }
          : { invitationId: id, side, status: 'skipped', error: state.used
            ? { code: 'invite-used', message: 'Another recipient has already claimed this invitation.' }
            : state.stale ? { code: 'stale-key', message: 'Claimed with a previous Courier key; ask the sender for a fresh private link.' }
            : { code: 'link-needed', message: `Run the same \`${cmd('join <link> --consent')}\` command with its link to finish it.` } });
      }
      continue;
    }
    try {
      const body = parseInvitation(state.body);
      if (body.id !== id || requestHash(body) !== state.invitationHash) refuse('The saved invitation does not match its claim.');
      const sessionId = sessionIdOf(body);
      if (Date.parse(body.expiresAt) <= Date.now()) {
        scrubJoinState(file, state, 'expired');
        results.push({ invitationId: id, side, status: 'expired', ...withSession(sessionId) });
        continue;
      }
      if (state.claim?.payload?.artifact?.from?.courier !== profile.courierDid) {
        scrubJoinState(file, state, 'stale');
        results.push({ invitationId: id, side, status: 'skipped', error: { code: 'stale-key', message: 'Claimed with a previous Courier key; ask the sender for a fresh private link.' } });
        continue;
      }
      joinChecks(profile, body);
      const relay = await relayKv(body, node, profile.host);
      let peer: StoredPeer | undefined;
      try {
        peer = await answerOnce(node, profile, body, state, relay, file);
        if (!peer) {
          // The claim may never have reached the relay (the join was interrupted right after it was signed).
          await postClaim(relay, body, state);
          peer = await answerOnce(node, profile, body, state, relay, file);
        }
      } catch (error) {
        if (error instanceof CourierError && error.code === 'invite-used') {
          scrubJoinState(file, state, 'used');
          results.push({ invitationId: id, side, status: 'skipped', ...withSession(sessionId), error: failure(error) });
          continue;
        }
        throw error;
      }
      results.push(peer ? { invitationId: id, side, status: 'paired', peer: peer.handle, ...withSession(sessionId) } : { invitationId: id, side, status: 'pending', ...withSession(sessionId) });
    } catch (error) {
      results.push({ invitationId: id, side, status: 'error', error: failure(error) });
    }
  }
}

async function completeIssued(node: TinyCloudNode, profile: Profile, options: CompleteOptions, results: InvitationResult[]): Promise<void> {
  const side = 'issuer';
  const now = Date.now();
  const pending = new Set<string>();
  const remoteOnly = new Set<string>();
  for (const id of localInvitationIds(ISSUED_DIR)) {
    if (options.only !== undefined && id !== options.only) continue;
    const entry = readIssued(id);
    if (!entry) continue;
    if (entry.done) {
      if (options.only !== undefined && entry.done !== 'foreign') results.push({ invitationId: id, side, status: entry.done === 'paired' ? 'completed' : entry.done === 'expired' ? 'expired' : 'skipped' });
      continue;
    }
    if (entry.expiresAt !== undefined && !(Date.parse(entry.expiresAt) > now)) {
      markIssued({ id, expiresAt: entry.expiresAt }, { done: 'expired' });
      results.push({ invitationId: id, side, status: 'expired' });
      continue;
    }
    pending.add(id);
  }
  if (options.remote) {
    let listed: string[] = [];
    try { listed = await listAll(node.kv, invitationsPrefix); } catch (error) {
      results.push({ invitationId: options.only ?? '*', side, status: 'error', error: failure(error) });
    }
    for (const key of listed) {
      const id = /\/([0-9A-HJKMNP-TV-Z]{26})\.json$/.exec(key)?.[1];
      if (!id || key !== inviteStateKey(id) || pending.has(id) || readIssued(id)) continue;
      if (options.only !== undefined && id !== options.only) continue;
      // An invitation lasts at most 24 hours from its id's time: older ones have expired without being read.
      let born: number;
      try { born = decodeTime(id); } catch { continue; }
      if (now - born > INVITATION_MAX_AGE_MS) continue;
      pending.add(id);
      remoteOnly.add(id);
    }
  }
  for (const id of pending) {
    try {
      const got = await getJson<InviteState>(node.kv, inviteStateKey(id));
      if (!got) { markIssued({ id }, { done: 'gone' }); continue; }
      const body = parseInvitation(got.value.body);
      if (body.id !== id) refuse('Invitation state does not match its id.');
      // Agents of one owner share this space: only this agent's own invitations, for its owner and node, are served.
      if (body.issuer !== profile.courierDid || !sameIdentity(body.artifact.from.owner, profile.ownerDid!) || !sameTinyCloudNode(body.host, profile.host)) {
        markIssued(body, { done: 'foreign' });
        continue;
      }
      const sessionId = sessionIdOf(body);
      if (got.value.completedAt !== undefined) {
        markIssued(body, { done: 'paired' });
        if (options.only !== undefined) results.push({ invitationId: id, side, status: 'completed', ...withSession(sessionId) });
        continue;
      }
      if (Date.parse(body.expiresAt) <= Date.now()) {
        markIssued(body, { done: 'expired' });
        results.push({ invitationId: id, side, status: 'expired', ...withSession(sessionId) });
        continue;
      }
      if (remoteOnly.has(id)) {
        // Without this machine's record, a reserved winner cannot be told apart from a pairing that was revoked since: never paired again here.
        if (await getJson(node.kv, winnerKey(id))) {
          results.push({ invitationId: id, side, status: 'skipped', ...withSession(sessionId), error: { code: 'serve-needed', message: `Run \`${cmd(`invite serve ${id}`)}\` to finish it.` } });
          continue;
        }
        markIssued(body);
      }
      const step = await serveStep(node, profile, body, requestHash(body));
      results.push(step.status === 'paired'
        ? { invitationId: id, side, status: 'paired', peer: step.peer.handle, ...withSession(sessionId) }
        : { invitationId: id, side, status: 'pending', ...withSession(sessionId) });
    } catch (error) {
      results.push({ invitationId: id, side, status: 'error', error: failure(error) });
    }
  }
}

/**
 * The single pass ordinary commands run (`send`, `inbox`, `read`, `task`, `start`): local records only, and a line on stderr for each
 * pairing it finished or could not finish. Never fails the command. Returns whether a peer was installed.
 */
export async function finishPendingInvitations(node: TinyCloudNode, profile: Profile = loadProfile(), write: (line: string) => void = (line) => console.error(line)): Promise<boolean> {
  try {
    const { installed, results } = await completePendingInvitations(node, profile);
    for (const result of results) {
      if (result.status === 'paired') write(`Courier finished invitation ${result.invitationId}: paired with ${oneLine(result.peer ?? '?')}.`);
      // Another recipient won the invitation: nothing to retry or fix here (`invite complete` still reports it).
      else if (result.status === 'error' && result.error?.code !== 'invite-used') write(`warning: invitation ${result.invitationId} is not finished yet (${oneLine(result.error?.code ?? 'error', 60)}); Courier tries again on the next command. Details: \`${cmd(`invite complete ${result.invitationId}`)}\`.`);
    }
    return installed > 0;
  } catch (error) {
    write(`warning: pending invitations were not checked (${oneLine(failure(error).code, 60)}).`);
    return false;
  }
}

/**
 * For the watcher: each call finishes pending invitations (local records every time, this agent's issued invitations in the space
 * at most every `remoteEveryMs`) and says whether a peer was installed, so the new peer is watched at once.
 */
export function invitationSyncer(getNode: () => TinyCloudNode, log?: WatchLog, remoteEveryMs = 300_000): () => Promise<boolean> {
  let remoteAt = -Infinity;
  return async () => {
    const now = Date.now();
    const remote = now - remoteAt >= remoteEveryMs;
    if (remote) remoteAt = now;
    const { installed, results } = await completePendingInvitations(getNode(), loadProfile(), { remote });
    for (const result of results) if (result.status !== 'pending') log?.('invitation', { ...result });
    return installed > 0;
  };
}

/** `courier invite complete [<invitationId>] [--wait <seconds>]`: one pass (or passes until done or the wait ends), as JSON. */
async function completeCommand(node: TinyCloudNode, args: ParsedArgs): Promise<void> {
  const id = args.positional[1];
  if ((id !== undefined && !validSessionId(id)) || args.positional.length > 2) throw new CourierError('usage', `Usage: ${cmd('invite complete [<invitationId>] [--wait <seconds>]')}`);
  const deadline = Date.now() + (args.has('wait') ? waitSeconds(args) : 0) * 1000;
  for (;;) {
    const { results } = await completePendingInvitations(node, loadProfile(), { remote: true, ...(id !== undefined ? { only: id } : {}) });
    const open = results.filter((result) => result.status === 'pending' || result.status === 'error');
    if (!open.length || Date.now() >= deadline) {
      console.log(JSON.stringify({ status: 'complete', results }));
      if (id === undefined) return;
      const mine = results.find((result) => result.invitationId === id);
      if (!mine) throw new CourierError('invite-unknown', `No invitation ${id} to finish on this profile. Use the profile that issued or joined it.`);
      if (mine.status === 'pending') throw new CourierError('invite-pending', `Invitation ${id} is not complete yet. Run \`${cmd(`invite complete ${id} --wait 60`)}\` again.`);
      if (mine.status === 'expired') throw new CourierError('invite-expired', 'Invitation expired; no session was created or substituted.');
      if (mine.error) throw new CourierError(mine.error.code, mine.error.message);
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 2000));
  }
}
