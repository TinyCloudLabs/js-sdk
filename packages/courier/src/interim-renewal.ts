import { deserializeDelegation, serializeDelegation } from '@tinycloud/node-sdk';
import type { AccountDelegationRecord, PermissionEntry, PortableDelegation, TinyCloudNode } from '@tinycloud/node-sdk';
import { canonicalizeRecapCaveats, parseCanonicalRecapResource, parseSignedCompactUcanAttenuation } from '@tinycloud/sdk-core';
import { canonicalJson } from './canonical.js';
import { bareDid, CLOCK_SKEW_MS } from './authority.js';
import { CourierError, retryInvocationTime } from './errors.js';
import { cmd } from './program.js';
import { k, peerReadPermissions } from './keys.js';
import type { Profile, ProfileSave, StoredPeer } from './profile.js';
import { PEER_DELEGATION_DAYS } from './pairing.js';
import { getJson, putCreate, putMatch } from './store.js';

const DAY = 86_400_000;
// Leave time for scheduled issuance, the peer's marker poll, and clock skew.
const AUTO_RENEW_HEADROOM_MS = 15 * 60_000;
/** The peer period Courier 0.11+ issues and accepts (PEER_DELEGATION_EXPIRY). */
export const INTERIM_PERIOD_MS = 90 * DAY;
/** What a Courier 0.6–0.10 peer accepts (its PEER_DELEGATION_MAX_MS). */
export const V010_PEER_LIMIT_MS = 30 * DAY;
/**
 * Without a signed `nbf`, an inbound with more than this left on its signed expiry can only come from a peer that issues
 * longer than 30 days (+ a day of clock skew), so it is a 0.11+ peer.
 */
export const UNSIGNED_V011_PEER_MIN_REMAINING_MS = 31 * DAY;
/** What a Courier 0.5.x peer accepts; also the floor for any peer whose own lifetime is short or unreadable. */
export const LEGACY_PEER_LIMIT_MS = 7 * DAY;
/**
 * Without a signed `nbf`, an inbound is read as long-lived only with more than this left on its signed expiry. A 0.5.x peer signs 7 days
 * from its own clock, so one whose clock is under a day ahead still reads as 7 days; a healthy 0.6 peer renews at half-life (about 15 days left or more).
 */
export const UNSIGNED_LONG_PEER_MIN_REMAINING_MS = 8 * DAY;
const MAX_ISSUED = 1000;

export interface InterimState {
  latchedAt?: string;
  ownerRevoked?: boolean;
  ownerRevokedCid?: string;
  lastAttemptAt?: string;
  unavailableAt?: string;
  inboundRefusedAt?: string;
  /** CID of the over-long delegation that was replaced by a shorter one. That same delegation is never shortened twice. */
  shortenedCid?: string;
  /** CID Courier signed and is about to activate, persisted before the activation call so a concurrent revoke (or a later run, after a crash) can find and revoke it even if the local pairing is gone by the time activation's own save runs. */
  preparing?: { cid: string; at: string };
  cleanup: Record<string, { intentAt: string; revokedAt?: string }>;
}
export type InterimPeer = StoredPeer & { interim?: InterimState };
type LedgerEntry = StoredPeer['outbound'][number] & { priorCid?: string; delegation?: string; revokedAt?: string };
type Resource = AccountDelegationRecord['resources'][number];
/** Why a check gave no verdict; a fixed code, never node text or key material. */
export type UnavailableReason = 'no-ledger-tip' | 'tip-not-listed' | 'sibling-unconfirmed' | 'orphan-cleanup' | 'issued-not-active'
  | 'peer-not-paired' | 'tip-window-unknown' | 'marker-no-etag' | 'marker-mismatch' | 'recovery-throttled';
export type InterimResult = { state: 'live' | 'renewed' | 'lapsed' | 'revoked' | 'owner-revoked' | 'unavailable'; delegation?: PortableDelegation; reason?: 'no-extension' | 'overlong' | UnavailableReason };

/** Per-action canonical equality includes conditions, never just permission subsets. */
export function issuedAuthority(resources: readonly Resource[]): string {
  const tuples = resources.flatMap(entry => entry.actions.map(action => canonicalJson({
    resource: entry.resource, action, caveats: canonicalizeRecapCaveats(entry.caveats.every(caveat => Object.keys(caveat).length === 0) ? undefined : entry.caveats),
  })));
  return canonicalJson([...new Set(tuples)].sort());
}

function permissions(resources: readonly Resource[]): PermissionEntry[] {
  return resources.map(entry => {
    const { space, path } = parseCanonicalRecapResource(entry.resource);
    const service = entry.resource.slice(space.length + 1).split('/')[0];
    if (service !== 'kv' && service !== 'hooks') throw new CourierError('renewal-unavailable', "Courier couldn't safely renew access, so your current access is unchanged. Try again later.");
    return { space, service: `tinycloud.${service}`, path, actions: [...entry.actions], ...(entry.caveats.some(caveat => Object.keys(caveat).length > 0) ? { caveats: entry.caveats } : {}) };
  });
}

function bindingAuthority(profile: Profile, peer: StoredPeer): string {
  return issuedAuthority(peerReadPermissions(peer.handle, profile.spaceId!, peer.sessionId).map(entry => ({
    resource: `${entry.space}/${entry.service.replace(/^tinycloud\./, '')}/${entry.path}`,
    actions: entry.actions, caveats: [],
  })));
}

function sameBinding(profile: Profile, peer: StoredPeer, record: AccountDelegationRecord): boolean {
  return bareDid(record.delegatorDid) === profile.courierDid && bareDid(record.delegateDid) === peer.courierDid
    && issuedAuthority(record.resources.map(entry => ({ ...entry, caveats: [] }))) === bindingAuthority(profile, peer);
}

function ledgerTip(peer: InterimPeer): LedgerEntry | undefined {
  return [...peer.outbound].reverse().find(entry => !(entry as LedgerEntry).revokedAt && !peer.interim?.cleanup[entry.cid]);
}

function stateOf(peer: InterimPeer): InterimState {
  return peer.interim ??= { cleanup: {} };
}

function liveEnd(value: Date | null | undefined, now: number): number {
  const end = value?.getTime();
  if (end === undefined || !Number.isFinite(end) || end <= now) throw new CourierError('peer-expired', 'A new pairing is required.');
  return end;
}

/** Local-only on terminal states: a restarted supervisor never probes a lapsed/latched peer. */
export function interimLocalState(peer: InterimPeer, now = Date.now()): InterimResult['state'] {
  if (peer.interim?.ownerRevoked) return 'owner-revoked';
  if (peer.interim?.latchedAt) return 'revoked';
  const tip = ledgerTip(peer);
  if (!tip || !Number.isFinite(Date.parse(tip.expiresAt)) || Date.parse(tip.expiresAt) <= now) return 'lapsed';
  return 'live';
}

/** Signed `nbf`/`exp` (ms) of a stored serialized delegation; each is undefined unless it is a signed integer. */
function signedWindow(serialized: string | undefined): { notBefore?: number; expiresAt?: number } {
  if (!serialized) return {};
  try {
    const parts = deserializeDelegation(serialized).delegationHeader.Authorization.replace(/^Bearer\s+/i, '').split('.');
    if (parts.length !== 3) return {};
    const { nbf, exp } = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return { ...(Number.isSafeInteger(nbf) ? { notBefore: nbf * 1000 } : {}), ...(Number.isSafeInteger(exp) ? { expiresAt: exp * 1000 } : {}) };
  } catch {
    return {};
  }
}

/**
 * Longest lifetime this peer is known to accept, from the delegation it gave us:
 * 7 days (or less, or unknown) means 7 days; longer means that lifetime, capped at INTERIM_PERIOD_MS.
 * The lifetime is exact only when `nbf` is signed: by default the SDK signs one 60 seconds before the delegation was made on a
 * node that supports it, so its lifetime reads up to 60 seconds over the one asked for, within the skew allowed here. Grants made
 * with `onPrepared`, as renewals are, carry none. A signed
 * `nbf` is the peer's own claim: it must not lie in the future (beyond skew) and must give a lifetime above 0 and at most INTERIM_PERIOD_MS
 * (+ skew), else the inbound is treated as unknown. Without `nbf` the signed expiry still proves a lifetime of at least what
 * remains of it, read in three tiers so a 0.10 peer (which refuses anything over 30 days) is never sent a longer grant:
 * more than UNSIGNED_V011_PEER_MIN_REMAINING_MS left is a 0.11+ peer (INTERIM_PERIOD_MS); more than
 * UNSIGNED_LONG_PEER_MIN_REMAINING_MS is a 0.6–0.10 peer (V010_PEER_LIMIT_MS); anything else stays at 7 days.
 */
function peerAcceptMs(peer: Pick<StoredPeer, 'inbound' | 'peerDelegationDays'>, now: number): number {
  // A peer that said it accepts the full period (its artifact or renewal marker) gets it, whatever its own grants' length.
  if ((peer.peerDelegationDays ?? 0) >= PEER_DELEGATION_DAYS) return INTERIM_PERIOD_MS;
  const { notBefore, expiresAt } = signedWindow(peer.inbound?.delegation);
  if (expiresAt === undefined) return LEGACY_PEER_LIMIT_MS;
  let lifetime = expiresAt - now;
  if (notBefore !== undefined) {
    lifetime = expiresAt - notBefore;
    if (notBefore > now + CLOCK_SKEW_MS || lifetime <= 0 || lifetime > INTERIM_PERIOD_MS + CLOCK_SKEW_MS) return LEGACY_PEER_LIMIT_MS;
  }
  if (notBefore === undefined) {
    if (lifetime > UNSIGNED_V011_PEER_MIN_REMAINING_MS) return INTERIM_PERIOD_MS;
    return lifetime > UNSIGNED_LONG_PEER_MIN_REMAINING_MS ? V010_PEER_LIMIT_MS : LEGACY_PEER_LIMIT_MS;
  }
  return lifetime <= LEGACY_PEER_LIMIT_MS + CLOCK_SKEW_MS ? LEGACY_PEER_LIMIT_MS : Math.min(lifetime, INTERIM_PERIOD_MS);
}

/**
 * Lifetime to sign for this peer. A limit below INTERIM_PERIOD_MS is signed with a clock-skew margin, because the peer checks
 * it against its own clock; the full period and the parent end carry no margin.
 */
export function peerRenewalLimitMs(peer: Pick<StoredPeer, 'inbound' | 'peerDelegationDays'>, now = Date.now()): number {
  const accepted = peerAcceptMs(peer, now);
  return accepted < INTERIM_PERIOD_MS ? accepted - CLOCK_SKEW_MS : accepted;
}

/**
 * True when a delegation ending at `end` is longer than the peer accepts (limit plus clock skew), so a shorter one may replace it.
 * Fires once per over-long delegation: `shortenedCid` names the one already replaced, so a later over-long tip can be repaired again
 * but the same tip is never shortened in a loop.
 */
function outlivesPeerLimit(peer: Pick<StoredPeer, 'inbound' | 'interim' | 'peerDelegationDays'>, tipCid: string, end: number, now: number): boolean {
  return peer.interim?.shortenedCid !== tipCid && end > now + peerAcceptMs(peer, now) + CLOCK_SKEW_MS;
}

/** `peer limit 7d` when the peer's limit shortens a renewal below the usual period; undefined otherwise, and for a peer with no inbound yet. */
export function peerLimitNote(peer: Pick<StoredPeer, 'inbound' | 'peerDelegationDays'>, now = Date.now()): string | undefined {
  if (!peer.inbound) return undefined;
  const limit = peerAcceptMs(peer, now);
  return limit < INTERIM_PERIOD_MS ? `peer limit ${Number((limit / DAY).toFixed(2))}d` : undefined;
}

function parentOf(node: TinyCloudNode, profile: Profile, now: number): { cid: string; end: number } {
  const session = node.restorableSession;
  const end = session && node.sessionEnd?.getTime();
  if (!session?.delegationCid || !end || !Number.isFinite(end) || end <= now || node.credentialHolderDid !== profile.courierDid) {
    throw new CourierError('grant-expired', `Courier needs your approval again. Run \`${cmd('init --request')}\` to request it.`);
  }
  return { cid: session.delegationCid, end };
}

async function issued(node: TinyCloudNode, profile: Profile): Promise<AccountDelegationRecord[]> {
  const result = await node.delegationManager.queryAllIssued({ space: profile.spaceId, maxItems: MAX_ISSUED + 1 });
  if (!result.ok && [401, 403].includes(Number(result.error.meta?.status))) throw new CourierError('owner-authority-refused', `Courier's access was refused. Run \`${cmd('init --request')}\` to request new approval.`);
  if (!result.ok || result.data.length > MAX_ISSUED) throw new CourierError('renewal-unavailable', "Courier couldn't safely renew access, so your current access is unchanged. Try again later.");
  return result.data;
}

async function cleanup(node: TinyCloudNode, peer: InterimPeer, cid: string, save: ProfileSave, beforeIntent?: Parameters<ProfileSave>[0]): Promise<boolean> {
  const state = stateOf(peer);
  const previousIntent = state.cleanup[cid];
  state.cleanup[cid] ??= { intentAt: new Date().toISOString() };
  // The pairing may already be gone locally (a concurrent revoke won the race): the node-side revoke still has to run.
  try { save(beforeIntent); } catch (error) {
    if (!(error instanceof CourierError) || error.code !== 'peer-revoked') {
      if (!previousIntent) delete state.cleanup[cid];
      throw error;
    }
  }
  if (stateOf(peer).cleanup[cid].revokedAt) return true;
  const result = await node.delegationManager.revokeIssued(cid);
  if (!result.ok) return false;
  const revokedAt = new Date().toISOString();
  stateOf(peer).cleanup[cid].revokedAt = revokedAt;
  const entry = peer.outbound.find(item => item.cid === cid) as LedgerEntry | undefined;
  if (entry) entry.revokedAt = revokedAt;
  try { save(); } catch (error) { if (!(error instanceof CourierError) || error.code !== 'peer-revoked') throw error; }
  return true;
}

/** Node v1.26.22's listing uses signed ancestor expiry, not the stamped end. */
function confirmSignedLiveSibling(node: TinyCloudNode, record: AccountDelegationRecord, parent: { cid: string; end: number }, now: number): Promise<boolean> | undefined {
  const end = record.expiresAt?.getTime();
  if (record.status !== 'expired' || end === undefined || !(now < end && end <= parent.end)
    || record.parents.length !== 1 || record.parents[0] !== parent.cid) return undefined;
  return node.getDelegationStatus(record.cid).then(status =>
    status.ok && status.data.status === 'active' && status.data.effective_expiry === end / 1000);
}

/**
 * A revoked (or ancestor-revoked) entry of this pairing's ledger latches the pairing as revoked, fail closed, and revokes
 * every still-live sibling. Undefined when none of the ledger is revoked.
 */
async function latchIfRevoked(node: TinyCloudNode, peer: InterimPeer, siblings: AccountDelegationRecord[], parent: { cid: string; end: number }, save: ProfileSave, now: number): Promise<InterimResult | undefined> {
  const bad = (peer.outbound as LedgerEntry[]).map(entry => ({ entry, record: siblings.find(item => item.cid === entry.cid) }))
    .filter(({ entry, record }) => !stateOf(peer).cleanup[entry.cid]?.intentAt && record
      && (record.status === 'revoked' || record.status === 'ancestor_revoked'));
  if (!bad.length) return undefined;
  const state = stateOf(peer);
  state.latchedAt ??= new Date(now).toISOString();
  const ancestor = bad.find(item => item.record?.status === 'ancestor_revoked')?.record;
  if (ancestor) { state.ownerRevoked = true; state.ownerRevokedCid = ancestor.revokedAncestorCid ?? ancestor.parents[0]; }
  save();
  for (const record of siblings) {
    if (!record.expiresAt || record.expiresAt.getTime() <= now) continue;
    if (record.status !== 'active') {
      const confirmation = confirmSignedLiveSibling(node, record, parent, now);
      if (!confirmation || !(await confirmation)) continue;
    }
    await cleanup(node, peer, record.cid, save);
  }
  return { state: state.ownerRevoked ? 'owner-revoked' : 'revoked' };
}

/** Network queries run unlocked; the caller persists each local change with a locked merge. */
async function checkSiblings(node: TinyCloudNode, profile: Profile, peer: InterimPeer, save: ProfileSave, now: number): Promise<{ tip: AccountDelegationRecord; records: AccountDelegationRecord[] } | InterimResult> {
  const parent = parentOf(node, profile, now);
  const records = await issued(node, profile);
  const ledger = peer.outbound as LedgerEntry[];
  const current = ledgerTip(peer);
  if (!current) return { state: 'unavailable', reason: 'no-ledger-tip' };
  const tip = records.find(item => item.cid === current.cid);
  if (!tip || !sameBinding(profile, peer, tip)) return { state: 'unavailable', reason: 'tip-not-listed' };
  const siblings = records.filter(item => sameBinding(profile, peer, item) && issuedAuthority(item.resources) === issuedAuthority(tip.resources));
  const revoked = await latchIfRevoked(node, peer, siblings, parent, save, now);
  if (revoked) return revoked;
  let confirmedActive: Set<string> | undefined;
  for (const record of siblings) {
    const confirmation = confirmSignedLiveSibling(node, record, parent, now);
    if (!confirmation) continue;
    if (!(await confirmation)) return { state: 'unavailable', reason: 'sibling-unconfirmed' };
    (confirmedActive ??= new Set()).add(record.cid);
  }
  const active = (record: AccountDelegationRecord): boolean => record.status === 'active' || confirmedActive?.has(record.cid) === true;
  let orphaned = false;
  for (const record of siblings) {
    if (active(record) && record.expiresAt && record.expiresAt.getTime() > now && !ledger.some(entry => entry.cid === record.cid)) {
      orphaned = true;
      await cleanup(node, peer, record.cid, save, disk => {
        // Reconciliation queried the node without holding the profile lock. Never claim
        // an orphan cleanup if another writer has since recorded that CID.
        if (disk?.peers[peer.handle]?.outbound.some(entry => entry.cid === record.cid)) {
          throw new CourierError('profile-changed', `Access for ${peer.handle} changed during renewal. It was left unchanged.`);
        }
      });
    }
  }
  if (orphaned) return { state: 'unavailable', reason: 'orphan-cleanup' };
  for (const entry of ledger) {
    if (entry.revokedAt || stateOf(peer).cleanup[entry.cid]?.intentAt) continue;
    if (entry.cid !== current.cid && Date.parse(entry.expiresAt) <= now) continue;
    const record = siblings.find(item => item.cid === entry.cid);
    if (!record || !active(record)) return { state: 'unavailable', reason: 'issued-not-active' };
    liveEnd(record.expiresAt, Date.now());
  }
  liveEnd(tip.expiresAt, Date.now());
  parentOf(node, profile, Date.now());
  return { tip, records };
}

/** Decode our own just-signed bytes; node activation verifies their signature and parent chain. */
export function successorRecord(node: Pick<TinyCloudNode, 'computeDelegationCid'>, delegation: PortableDelegation): AccountDelegationRecord {
  const authorization = delegation.delegationHeader.Authorization.replace(/^Bearer\s+/i, '');
  const parts = authorization.split('.');
  if (parts.length !== 3) throw new CourierError('renewal-unavailable', "Courier couldn't safely renew access, so your current access is unchanged. Try again later.");
  parseSignedCompactUcanAttenuation(authorization);
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  if (node.computeDelegationCid(delegation.delegationHeader.Authorization) !== delegation.cid || typeof payload.exp !== 'number'
    || new Date(payload.exp * 1000).getTime() !== delegation.expiry.getTime() || !Array.isArray(payload.prf)) {
    throw new CourierError('renewal-unavailable', "Courier couldn't safely renew access, so your current access is unchanged. Try again later.");
  }
  const resources = Object.entries(payload.att as Record<string, Record<string, Record<string, unknown>[]>>).flatMap(([resource, abilities]) =>
    Object.entries(abilities).map(([action, caveats]) => ({ resource, actions: [action], caveats })));
  const projected = delegation.resources?.map(entry => ({
    resource: `${entry.space}/${entry.service.replace(/^tinycloud\./, '')}/${entry.path}`,
    actions: entry.actions, caveats: entry.caveats ?? [],
  }));
  const primary = delegation.resources?.find(entry => entry.path === delegation.path
    && canonicalJson([...entry.actions].sort()) === canonicalJson([...delegation.actions].sort()));
  const owner = /^tinycloud:pkh:eip155:(\d+):(0x[0-9a-fA-F]{40}):/.exec(delegation.spaceId);
  if (!projected || issuedAuthority(projected) !== issuedAuthority(resources) || !primary
    || canonicalizeRecapCaveats(delegation.caveats) !== canonicalizeRecapCaveats(primary.caveats)
    || bareDid(delegation.delegateDID) !== bareDid(payload.aud)
    || (delegation.delegatorDID && bareDid(delegation.delegatorDID) !== bareDid(payload.iss))
    || !owner || Number(owner[1]) !== delegation.chainId || owner[2].toLowerCase() !== delegation.ownerAddress.toLowerCase()) {
    throw new CourierError('renewal-unavailable', "Courier couldn't safely renew access, so your current access is unchanged. Try again later.");
  }
  return {
    cid: delegation.cid, direction: 'granted', delegatorDid: bareDid(payload.iss), delegateDid: bareDid(payload.aud),
    resources, parents: payload.prf, issuedAt: typeof payload.nbf === 'number' ? new Date(payload.nbf * 1000) : null,
    notBefore: typeof payload.nbf === 'number' ? new Date(payload.nbf * 1000) : null, expiresAt: new Date(payload.exp * 1000), status: 'active',
  };
}

export function assertSuccessor(profile: Profile, peer: StoredPeer, prior: AccountDelegationRecord, next: AccountDelegationRecord, parent: { cid: string; end: number }, now = Date.now()): void {
  if (!sameBinding(profile, peer, prior) || !sameBinding(profile, peer, next)
    || issuedAuthority(prior.resources) !== issuedAuthority(next.resources)
    || next.parents.length !== 1 || next.parents[0] !== parent.cid
    || (!outlivesPeerLimit(peer, prior.cid, liveEnd(prior.expiresAt, now), now) && liveEnd(next.expiresAt, now) <= liveEnd(prior.expiresAt, now))
    || liveEnd(next.expiresAt, now) > Math.min(now + peerRenewalLimitMs(peer, now), parent.end)) {
    throw new CourierError('renewal-unavailable', "Courier couldn't safely renew access, so your current access is unchanged. Try again later.");
  }
}

/** What a renewal marker publishes: the CID, and the signed end when it carries the delegation. One this code cannot decode publishes nothing. */
function markerPublication(marker: { cid?: string; delegation?: string } | undefined): { cid?: string; expiry?: number } {
  if (typeof marker?.delegation === 'string') {
    try {
      const published = deserializeDelegation(marker.delegation);
      return { cid: published.cid, expiry: published.expiry.getTime() };
    } catch { return {}; }
  }
  return typeof marker?.cid === 'string' ? { cid: marker.cid } : {};
}

/**
 * A marker that may be replaced: it names a CID this pairing never issued (a leftover from an earlier pairing with the
 * same handle), is unreadable, or names a delegation that has already ended. A marker naming a still-valid entry of this
 * pairing's own ledger is never touched here.
 */
function staleMarker(peer: InterimPeer, marker: { cid?: string; delegation?: string }, now: number): boolean {
  const { cid, expiry } = markerPublication(marker);
  if (cid === undefined || !peer.outbound.some(entry => entry.cid === cid)) return true;
  return expiry !== undefined && expiry <= now;
}

/**
 * Re-issue our grant to a peer after it lapsed, for a pairing nobody revoked. Fail closed: the node must list no revoked
 * or ancestor-revoked entry of this pairing's ledger (that latches the pairing as revoked, as a live renewal would), must
 * report the lapsed tip itself as merely `expired`, and must list no other live grant to this peer. The successor has the
 * tip's exact authority, is a direct child of the current owner grant, and is clamped to the peer's limit and that grant.
 */
async function recoverLapsed(node: TinyCloudNode, profile: Profile, peer: InterimPeer, save: ProfileSave): Promise<InterimResult> {
  const current = ledgerTip(peer);
  // Never reopen a pairing the peer refused or that has nothing of ours to continue.
  if (!current || peer.interim?.inboundRefusedAt) return { state: 'lapsed' };
  const parent = parentOf(node, profile, Date.now());
  const records = await issued(node, profile);
  const listed = records.find(item => item.cid === current.cid);
  if (listed && !sameBinding(profile, peer, listed)) return { state: 'unavailable', reason: 'tip-not-listed' };
  const siblings = records.filter(item => sameBinding(profile, peer, item));
  const revoked = await latchIfRevoked(node, peer, siblings, parent, save, Date.now());
  if (revoked) return revoked;
  const status = await node.getDelegationStatus(current.cid).catch(() => undefined);
  if (status?.ok && status.data.status === 'revoked') {
    stateOf(peer).latchedAt ??= new Date().toISOString();
    save();
    return { state: 'revoked' };
  }
  if (!status?.ok || status.data.status !== 'expired') return { state: 'unavailable', reason: 'tip-not-listed' };
  if (siblings.some(record => record.status === 'active' && record.expiresAt && record.expiresAt.getTime() > Date.now())) {
    return { state: 'unavailable', reason: 'orphan-cleanup' };
  }
  const now = Date.now();
  const state = stateOf(peer);
  const lastAttempt = state.lastAttemptAt ? Date.parse(state.lastAttemptAt) : undefined;
  // One re-issue attempt a minute at most, however often the watcher or commands ask.
  if (lastAttempt !== undefined && now - lastAttempt < 60_000) return { state: 'unavailable', reason: 'recovery-throttled' };
  const authority = listed ? permissions(listed.resources) : peerReadPermissions(peer.handle, profile.spaceId!, peer.sessionId);
  const limitMs = peerRenewalLimitMs(peer, now);
  const key = k.peerDelegation(peer.handle, peer.sessionId);
  const before = await retryInvocationTime(() => getJson<{ cid?: string; delegation?: string }>(node.kv, key));
  // Only a marker of this pairing's own (now ended) grants, or none, may be replaced.
  if (before && (!before.etag || !endedMarker(peer, before.value, now))) return { state: 'unavailable', reason: before.etag ? 'marker-mismatch' : 'marker-no-etag' };
  state.lastAttemptAt = new Date(now).toISOString();
  save();
  parentOf(node, profile, Date.now());
  const result = await node.delegateTo(peer.courierDid, authority, {
    expiry: limitMs, requireActivation: true,
    onPrepared: async prepared => { state.preparing = { cid: prepared.cid, at: new Date().toISOString() }; save(); },
  });
  const next = result.delegation;
  const record = { cid: next.cid, priorCid: current.cid, issuedAt: new Date().toISOString(), expiresAt: next.expiry.toISOString(), delegation: serializeDelegation(next) };
  try {
    (peer.outbound as LedgerEntry[]).push(record);
    delete state.preparing;
    save();
    const successor = successorRecord(node, next);
    const end = liveEnd(successor.expiresAt, Date.now());
    const owner = parentOf(node, profile, Date.now());
    if (!sameBinding(profile, peer, successor) || (listed && issuedAuthority(listed.resources) !== issuedAuthority(successor.resources))
      || successor.parents.length !== 1 || successor.parents[0] !== owner.cid || end > Math.min(Date.now() + limitMs, owner.end)) {
      throw new CourierError('renewal-unavailable', "Courier couldn't safely renew access, so your current access is unchanged. Try again later.");
    }
    const marker = { v: 0, delegation: record.delegation, issuedAt: record.issuedAt, peerDelegationDays: PEER_DELEGATION_DAYS };
    if (before?.etag) { const etag = before.etag; await retryInvocationTime(() => putMatch(node.kv, key, marker, etag)); }
    else await retryInvocationTime(() => putCreate(node.kv, key, marker));
    return { state: 'renewed', delegation: next };
  } catch (error) {
    await cleanup(node, peer, next.cid, save);
    throw error;
  }
}

/** A marker that names nothing this pairing still holds live: none of its grants, or one that has ended. */
function endedMarker(peer: InterimPeer, marker: { cid?: string; delegation?: string }, now: number): boolean {
  const { cid, expiry } = markerPublication(marker);
  const entry = cid === undefined ? undefined : peer.outbound.find(item => item.cid === cid);
  if (!entry) return true;
  const end = expiry ?? Date.parse(entry.expiresAt);
  return !(end > now);
}

/** Issue only our own child; persist intent and issued children before subsequent network actions. */
export async function maintainOutbound(node: TinyCloudNode, profile: Profile, peer: InterimPeer, persist: ProfileSave, options: { force?: boolean; manual?: boolean; extendOnly?: boolean } = {}): Promise<InterimResult> {
  const save: ProfileSave = beforeSave => { profile.version = 4; persist(beforeSave); };
  const local = interimLocalState(peer);
  // A lapse is not a revocation: an unrevoked pairing gets a fresh grant once the node confirms nothing was revoked.
  if (local === 'lapsed' && peer.status === 'paired') return recoverLapsed(node, profile, peer, save);
  if (local !== 'live') return { state: local };
  if (peer.status !== 'paired') return { state: 'unavailable', reason: 'peer-not-paired' };
  const checked = await checkSiblings(node, profile, peer, save, Date.now());
  if ('state' in checked) return checked;
  const { tip } = checked;
  const end = liveEnd(tip.expiresAt, Date.now());
  const parent = parentOf(node, profile, Date.now());
  const ledger = peer.outbound.find(entry => entry.cid === tip.cid);
  const issued = ledger ? Date.parse(ledger.issuedAt) : NaN;
  const signed = (tip.notBefore ?? tip.issuedAt)?.getTime();
  // The SDK signs a start a little before the grant was made; count from when this Courier issued it, so the timing below is unchanged.
  const started = signed !== undefined && issued > signed && issued < end ? issued : signed ?? (ledger ? issued : undefined);
  if (started === undefined || !Number.isFinite(started) || started >= end) return { state: 'unavailable', reason: 'tip-window-unknown' };
  const period = end - started;
  const halfLife = period / 2;
  // Use the actual child period, including a short parent clamp, rather than the requested lifetime.
  // Keep the daily cooldown when it fits; otherwise leave at least half of a very short window.
  const throttleMs = options.manual ? DAY : Math.min(DAY, period - Math.min(halfLife, AUTO_RENEW_HEADROOM_MS));
  const state = stateOf(peer);
  const now = Date.now();
  const limitMs = peerRenewalLimitMs(peer, now);
  const lastAttempt = state.lastAttemptAt ? Date.parse(state.lastAttemptAt) : tip.issuedAt?.getTime();
  // A current delegation longer than the peer accepts is replaced at once by a shorter one: waiting for its half-life would leave the peer unable to read it.
  // `extendOnly` (artifact export) never replaces a grant with a shorter one: the receiving `pair accept` refuses it as stale.
  const outlives = outlivesPeerLimit(peer, tip.cid, end, now);
  const overlong = !options.extendOnly && outlives;
  if (!options.force && ((!options.manual && !overlong && now < started + halfLife)
    || (lastAttempt !== undefined && now - lastAttempt < throttleMs))) return { state: 'live' };
  if (!overlong && Math.floor(Math.min(now + limitMs, parent.end) / 1000) * 1000 <= end) return { state: 'live', reason: options.extendOnly && outlives ? 'overlong' : 'no-extension' };
  const key = k.peerDelegation(peer.handle, peer.sessionId);
  const readMarker = () => getJson<{ cid?: string; delegation?: string }>(node.kv, key);
  const tipMarker = { v: 0, cid: tip.cid, issuedAt: tip.issuedAt?.toISOString() };
  let before = await retryInvocationTime(readMarker);
  if (!before) {
    // Existing pairings may have only a node-issued prior record. Establish a CAS marker, never a new grant.
    await retryInvocationTime(() => putCreate(node.kv, key, tipMarker));
    before = await retryInvocationTime(readMarker);
  } else if (staleMarker(peer, before.value, now)) {
    // The key is per handle, so a marker left by an earlier pairing with the same handle is still there. Only this
    // Courier writes it (the peer reads), and it names nothing this pairing issued or nothing still valid, so replace it
    // under its etag with the tip's marker instead of refusing to renew for the rest of the grant's life.
    if (!before.etag) return { state: 'unavailable', reason: 'marker-no-etag' };
    const etag = before.etag;
    await retryInvocationTime(() => putMatch(node.kv, key, tipMarker, etag));
    before = await retryInvocationTime(readMarker);
  }
  const publishedCid = markerPublication(before?.value).cid;
  if (!before?.etag) return { state: 'unavailable', reason: 'marker-no-etag' };
  if (publishedCid !== tip.cid) return { state: 'unavailable', reason: 'marker-mismatch' };
  // The attempt counts only once the marker is reconciled: a marker failure must not use up the throttle and so the renewal window.
  state.lastAttemptAt = new Date(now).toISOString();
  save();
  // No grace: recheck the original and parent immediately before delegateTo signs.
  liveEnd(tip.expiresAt, Date.now());
  parentOf(node, profile, Date.now());
  const result = await node.delegateTo(peer.courierDid, permissions(tip.resources), {
    expiry: limitMs, requireActivation: true,
    // Persisted before activation: a concurrent revoke that already deleted the pairing makes this save refuse
    // (peer-revoked), which aborts activation entirely (the SDK never activates on a rejected onPrepared); one that
    // lands after this still lets a later run find and revoke this prepared CID even with no local ledger entry.
    onPrepared: async prepared => { state.preparing = { cid: prepared.cid, at: new Date().toISOString() }; save(); },
  });
  const next = result.delegation;
  if (next.cid === tip.cid) return { state: 'live', reason: 'no-extension' };
  const record = { cid: next.cid, priorCid: tip.cid, issuedAt: new Date().toISOString(), expiresAt: next.expiry.toISOString(), delegation: serializeDelegation(next) };
  try {
    (peer.outbound as LedgerEntry[]).push(record);
    delete state.preparing;
    save(); // even a rejected result is recorded before any cleanup/network action; peer-revoked here still reaches cleanup below
    assertSuccessor(profile, peer, tip, successorRecord(node, next), parentOf(node, profile, Date.now()));
    liveEnd(tip.expiresAt, Date.now());
    const rechecked = await checkSiblings(node, profile, peer, save, Date.now());
    if ('state' in rechecked) throw new CourierError('renewal-unavailable', "Courier couldn't safely renew access, so your current access is unchanged. Try again later.");
    liveEnd(tip.expiresAt, Date.now());
    parentOf(node, profile, Date.now());
    const etag = before.etag;
    await retryInvocationTime(() => putMatch(node.kv, key, { v: 0, delegation: record.delegation, issuedAt: record.issuedAt, peerDelegationDays: PEER_DELEGATION_DAYS }, etag));
    if (overlong) { state.shortenedCid = tip.cid; save(); }
    return { state: 'renewed', delegation: next };
  } catch (error) {
    await cleanup(node, peer, next.cid, save);
    throw error;
  }
}
