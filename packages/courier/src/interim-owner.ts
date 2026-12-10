import { courierNode } from './node.js';
import type { TinyCloudNode } from '@tinycloud/node-sdk';
import { RenewalAuthorityInactiveError, RenewalLeaseExpiredError } from '@tinycloud/sdk-core/delegations/renewal';
import fs from 'node:fs';
import path from 'node:path';
import { loadGrant, loadKey, loadProfile, profileDir, saveProfile, withProfileLock, writeSecure } from './profile.js';
import type { PendingGrantRequest } from './approval-phase.js';
import type { GrantPayload } from './grant.js';
import type { AgentKey, Profile } from './profile.js';
import { holdsApproval, readApprovalEntry } from './approval-phase.js';
import { approvalIntent, matchesApprovalIntent, requestApprovalInTransaction } from './grant-request.js';
import { requestHash } from './canonical.js';
import { siweTimes } from './authority.js';
import { CourierError } from './errors.js';
import { cmd } from './program.js';
import type { InterimPeer } from './interim-renewal.js';
import { clearLocalCaches } from './thread.js';

export const OWNER_ASK_AHEAD_MS = 8 * 86_400_000;
export interface OwnerEpisode {
  ownerGrantCid: string;
  expiresAt: string;
  courierDid: string;
  intentHash: string;
  requestId: string | null;
  requestHash: string | null;
  phase: 'creating' | 'requested' | 'unavailable' | 'complete' | 'refused';
}
export type OwnerPreflight = {
  state: 'live' | 'approval-required' | 'approval-unavailable' | 'revoked' | 'authority-inactive';
  approvalUrl?: string;
  notify?: boolean;
  requestDue?: boolean;
  node?: TinyCloudNode;
};
const episodeFile = () => path.join(profileDir(), 'renewal-owner.json');

/** Read our own owner-only episode without following a link or accepting permissive modes. */
export function loadOwnerEpisode(): OwnerEpisode | undefined {
  let fd: number;
  try { fd = fs.openSync(episodeFile(), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > 32_768 || (stat.mode & 0o077) !== 0 || (fs.statSync(profileDir()).mode & 0o077) !== 0) {
      throw new CourierError('profile-permissions', 'The Courier renewal episode must be an owner-only regular file.');
    }
    let value: OwnerEpisode;
    try { value = JSON.parse(fs.readFileSync(fd, 'utf8')); }
    catch { throw new CourierError('bad-profile', 'The Courier renewal episode is unreadable.'); }
    if (!value || typeof value.ownerGrantCid !== 'string' || typeof value.expiresAt !== 'string' || typeof value.courierDid !== 'string'
      || typeof value.intentHash !== 'string' || !(value.requestId === null || typeof value.requestId === 'string')
      || !(value.requestHash === null || typeof value.requestHash === 'string')
      || !['creating', 'requested', 'unavailable', 'complete', 'refused'].includes(value.phase)) {
      throw new CourierError('bad-profile', 'The Courier renewal episode is unreadable.');
    }
    return value;
  } finally { fs.closeSync(fd); }
}

function pendingForEpisode(episode: OwnerEpisode, profile: Profile, renew: string | undefined): string | undefined {
  const entry = readApprovalEntry();
  if (entry.kind !== 'ok' || !matchesApprovalIntent(entry.pending, profile, loadKey(), renew)) return undefined;
  return episode.requestId === entry.pending.requestId && episode.requestHash === requestHash(entry.pending.request)
    ? entry.pending.approvalUrl : undefined;
}

/** No node, KV, approval discovery, or grant activation is involved in terminal startup states. */
export async function preflightOwner(options: { request?: boolean; watchSession?: boolean } = {}): Promise<OwnerPreflight> {
  type Ask = { requestProfile: Profile; key: AgentKey; episode: OwnerEpisode; renew: string | undefined };
  const local = withProfileLock<OwnerPreflight | { renewalProfile: Profile; ask?: OwnerPreflight | Ask } | Ask>(() => {
    const profile = loadProfile();
    const grant = loadGrant();
    const old = loadOwnerEpisode();
    if (!grant) return { state: 'approval-required' };
    // An owner who answered the last lease ask with a finite grant is not asked for a lease again by this automatic request.
    const renew = grant.renewalChoice === 'finite' ? 'off' : undefined;
    const end = siweTimes(grant.siwe).expiresAt?.getTime();
    const savedEnd = Date.parse(grant.expiresAt);
    const revoked = Object.values(profile.peers).some(peer => (peer as InterimPeer).interim?.ownerRevokedCid === grant.delegationCid);
    if (revoked || (old?.ownerGrantCid === grant.delegationCid && old.phase === 'refused')) return { state: 'revoked' };
    const identity = { ownerGrantCid: grant.delegationCid, expiresAt: grant.expiresAt, courierDid: profile.courierDid };
    const same = old && old.ownerGrantCid === identity.ownerGrantCid && old.expiresAt === identity.expiresAt && old.courierDid === identity.courierDid;
    if (old && !same && old.phase !== 'complete') writeSecure(episodeFile(), { ...old, phase: 'complete' });
    // The end the owner's approval runs to: a leased grant's lease end (the node renews the grant until then), else its
    // signed end. Either way the owner is asked OWNER_ASK_AHEAD_MS before it, never only once it has passed.
    const leaseEnd = grant.renewal ? Date.parse(grant.renewal.receipt.leaseExpiresAt) : undefined;
    const authorityEnd = leaseEnd ?? (end && Number.isFinite(savedEnd) ? Math.min(end, savedEnd) : undefined);
    // Lapsed startup never makes a network request, including on supervisor restart.
    if (!authorityEnd || !Number.isFinite(authorityEnd) || authorityEnd <= Date.now()) {
      return { state: 'approval-required', ...(same && old ? { approvalUrl: pendingForEpisode(old, profile, renew) } : {}) };
    }
    const ask = ((): OwnerPreflight | Ask | undefined => {
      if (options.request !== true) return { state: 'live', requestDue: authorityEnd - Date.now() <= OWNER_ASK_AHEAD_MS && !same };
      if (authorityEnd - Date.now() > OWNER_ASK_AHEAD_MS) return undefined;
      return askAhead();
    })();
    // A leased grant is restored through its lease (below) whatever the ask's outcome: the ask only adds its link.
    if (grant.renewal) return { renewalProfile: profile, ask };
    return ask ?? { state: 'live' };

    function askAhead(): OwnerPreflight | Ask {
      const key = loadKey();
      const intentHash = requestHash(approvalIntent(profile, key, renew));
      // An episode whose request asked for no lease, made by a Courier that did not ask for one, is asked again once with this
      // run's ask: a request without a lease never answers an ask for one, and its link is not shown again.
      let reask = false;
      if (same && old) {
        if (old.intentHash !== intentHash) {
          if (old.intentHash !== requestHash(approvalIntent(profile, key, 'off'))) return { state: 'approval-unavailable' };
          reask = true;
        } else {
          const approvalUrl = pendingForEpisode(old, profile, renew);
          return approvalUrl ? { state: 'live', approvalUrl } : { state: 'approval-unavailable' };
        }
      }
      const entry = readApprovalEntry();
      // On a re-ask the old episode's own request is replaced, unless it already holds the owner's approval.
      const replaced = reask && entry.kind === 'ok' && entry.pending.requestId === old?.requestId && !holdsApproval(entry.pending);
      if (entry.kind !== 'none' && !replaced) {
        // An existing request is reused only after binding its exact full request; held results are never replaced.
        if (entry.kind !== 'ok' || !matchesApprovalIntent(entry.pending, profile, key, renew) || old?.requestId === entry.pending.requestId) {
          return { state: 'approval-unavailable' };
        }
        const episode: OwnerEpisode = { ...identity, intentHash, requestId: entry.pending.requestId, requestHash: requestHash(entry.pending.request), phase: 'requested' };
        profile.version = 4; saveProfile(profile); writeSecure(episodeFile(), episode);
        return { state: 'live', approvalUrl: entry.pending.approvalUrl, notify: true };
      }
      const episode: OwnerEpisode = { ...identity, intentHash, requestId: null, requestHash: null, phase: 'creating' };
      profile.version = 4; saveProfile(profile); writeSecure(episodeFile(), episode);
      return { requestProfile: profile, key, episode, renew };
    }
  });
  if ('renewalProfile' in local) {
    // The ask runs first: an episode it reserved is always completed, even if restoring through the lease then fails.
    const asked: OwnerPreflight = local.ask === undefined ? { state: 'live' } : 'requestProfile' in local.ask ? await requestOwnerApproval(local.ask) : local.ask;
    const link = asked.approvalUrl ? { approvalUrl: asked.approvalUrl, ...(asked.notify ? { notify: true } : {}) } : {};
    let node: TinyCloudNode;
    try {
      node = await courierNode(local.renewalProfile);
    } catch (error) {
      if (options.watchSession) {
        if (error instanceof RenewalAuthorityInactiveError) return { state: 'authority-inactive' };
        if (error instanceof RenewalLeaseExpiredError) return { state: 'approval-required', ...link };
      }
      return { state: 'approval-unavailable', ...link };
    }
    return options.watchSession ? { ...asked, node } : asked;
  }
  if (!('requestProfile' in local)) return local;
  return requestOwnerApproval(local);
}

/** Creates the owner approval request an ask-ahead episode reserved, and records it (or its failure) on the episode. */
async function requestOwnerApproval(local: { requestProfile: Profile; key: AgentKey; episode: OwnerEpisode; renew: string | undefined }): Promise<OwnerPreflight> {
  const { requestProfile: profile, key, episode, renew } = local;
  const expected = requestHash(episode);
  const commit = (next: OwnerEpisode): void => withProfileLock(() => {
    const current = loadOwnerEpisode();
    if (!current || requestHash(current) !== expected || loadGrant()?.delegationCid !== episode.ownerGrantCid
      || loadProfile().courierDid !== episode.courierDid) {
      throw new CourierError('profile-changed', 'Courier approval state changed while requesting approval. It was kept; run the command again.');
    }
    writeSecure(episodeFile(), next);
  });
  let pending: PendingGrantRequest;
  try {
    pending = await requestApprovalInTransaction(profile, key, undefined, { renew });
  } catch (error) {
    commit({ ...episode, phase: 'unavailable' });
    if (error instanceof CourierError && ['profile-locked', 'profile-changed', 'approval-changed'].includes(error.code)) throw error;
    return { state: 'approval-unavailable', notify: true };
  }
  commit({ ...episode, requestId: pending.requestId, requestHash: requestHash(pending.request), phase: 'requested' });
  return { state: 'live', approvalUrl: pending.approvalUrl, notify: true };
}

/** What the node says about a delegation behind a 401/403: only `revoked` is a verdict a refusal may be latched on. */
export type RefusalVerdict = 'revoked' | 'expired' | 'unconfirmed';

/**
 * Asks the node for the lifecycle state of `cid` (the status call is signed by this agent's session and works on an
 * expired grant). A failed call, an unknown CID or a still-active delegation is `unconfirmed`: a single 401/403 is not
 * evidence of revocation, so nothing permanent may be recorded on it.
 */
export async function delegationRefusalVerdict(node: Pick<TinyCloudNode, 'getDelegationStatus'> | undefined, cid: string | undefined): Promise<RefusalVerdict> {
  if (!node || !cid || typeof node.getDelegationStatus !== 'function') return 'unconfirmed';
  try {
    const result = await node.getDelegationStatus(cid);
    if (!result.ok) return 'unconfirmed';
    if (result.data.status === 'revoked' || result.data.revoked) return 'revoked';
    if (result.data.status === 'expired' || result.data.expired) return 'expired';
    return 'unconfirmed';
  } catch {
    return 'unconfirmed';
  }
}

/**
 * An owner-authority refusal (401/403 on this agent's own grant). The terminal `refused` episode is written only when the
 * node confirms the installed grant was revoked; an expired grant is left to `preflightOwner` (approval-required), and
 * anything else is transient. Returns the verdict so the caller can say which.
 */
export async function ownerRefusal(node?: Pick<TinyCloudNode, 'getDelegationStatus'>): Promise<RefusalVerdict> {
  clearLocalCaches();
  const verdict = await delegationRefusalVerdict(node, loadGrant()?.delegationCid);
  if (verdict === 'revoked') await markOwnerRefused();
  return verdict;
}

/** A terminal owner-authority refusal never triggers an automatic approval retry. */
export async function markOwnerRefused(): Promise<void> {
  clearLocalCaches();
  withProfileLock(() => {
    const profile = loadProfile();
    const grant = loadGrant();
    if (!grant) return;
    const old = loadOwnerEpisode();
    profile.version = 4; saveProfile(profile);
    writeSecure(episodeFile(), { ownerGrantCid: grant.delegationCid, expiresAt: grant.expiresAt, courierDid: profile.courierDid,
      intentHash: old?.intentHash ?? '', requestId: old?.requestId ?? null, requestHash: old?.requestHash ?? null, phase: 'refused' } satisfies OwnerEpisode);
  });
}

/** A held approval for an older episode cannot replace a later installed owner grant. */
export function assertEpisodeGrant(pending: PendingGrantRequest, payload: GrantPayload): void {
  const episode = loadOwnerEpisode();
  if (!episode || episode.requestId !== pending.requestId) return;
  const current = loadGrant();
  if (!current) return;
  if (episode.courierDid !== loadProfile().courierDid || episode.requestHash !== requestHash(pending.request)) {
    throw new CourierError('stale-approval', `This approval is out of date. To fix it, run \`${cmd('init --rotate-key --request')}\`. This makes a new Courier key, removes all your pairings and deletes the saved approval on this device. Approve the new request, then pair with your peers again. The old approval stays valid until it expires or you revoke it. Agents of other owners keep their current access until it expires. To end it sooner, run \`${cmd('revoke <peer>')}\` before you rotate. Your other agents keep access through their own approvals.`);
  }
  if (current.delegationCid !== episode.ownerGrantCid) {
    const nextEnd = siweTimes(payload.siwe).expiresAt?.getTime();
    const currentEnd = siweTimes(current.siwe).expiresAt?.getTime();
    const savedEnd = Date.parse(current.expiresAt);
    if (!nextEnd || !currentEnd || !Number.isFinite(savedEnd) || nextEnd <= Math.max(currentEnd, savedEnd)) {
      throw new CourierError('stale-approval', `This approval is out of date. To fix it, run \`${cmd('init --rotate-key --request')}\`. This makes a new Courier key, removes all your pairings and deletes the saved approval on this device. Approve the new request, then pair with your peers again. The old approval stays valid until it expires or you revoke it. Agents of other owners keep their current access until it expires. To end it sooner, run \`${cmd('revoke <peer>')}\` before you rotate. Your other agents keep access through their own approvals.`);
    }
  }
}
