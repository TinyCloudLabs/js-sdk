import type { TinyCloudNode } from '@tinycloud/node-sdk';
import { CourierError, errInfo, isAuthorizationRefusal, isInvocationTimeRefusal, isNotFoundError, refusedInvocationCid } from './errors.js';
import { cmd } from './program.js';
import { stateKeys } from './keys.js';
import { oneLine } from './a2a.js';
import { loadGrant, loadProfile, saveProfile, withProfileLock, withProfileTransaction } from './profile.js';
import type { StoredPeer } from './profile.js';
import { courierNode, peerKv } from './node.js';
import { clearLocalCaches } from './thread.js';
import { maintainOutbound } from './interim-renewal.js';
import { delegationRefusalVerdict, ownerRefusal, preflightOwner, type OwnerPreflight, type RefusalVerdict } from './interim-owner.js';

function ownerAuthorityRefused(): CourierError {
  return new CourierError('owner-authority-refused', `Courier's access was refused, so automatic renewal has stopped. Run \`${cmd('init --request')}\` to request new approval.`);
}

/**
 * The error for a 401/403 on this agent's own grant, by what the node confirmed: only a revocation stops renewal for good
 * (`ownerRefusal` latched it); an expired grant needs a new approval; anything else is transient and nothing was recorded.
 */
function ownerRefusalError(verdict: RefusalVerdict, cause?: unknown): CourierError {
  if (verdict === 'revoked') return ownerAuthorityRefused();
  if (verdict === 'expired') return new CourierError('approval-required', `Courier access has expired. Run \`${cmd('init --request')}\` to request new approval.`, { cause });
  return new CourierError('owner-authority-unconfirmed', "The node refused Courier's access, but did not confirm it was revoked, so nothing was stopped. Courier tries again on its next run.", { cause });
}

function requireOwnerAccess(result: OwnerPreflight) {
  if (result.state === 'authority-inactive') throw ownerAuthorityRefused();
  if (result.state === 'revoked') throw new CourierError('owner-revoked', `Courier access was revoked. Run \`${cmd('init --request')}\` to request new approval.`);
  if (result.state === 'approval-required') {
    throw new CourierError('approval-required', result.approvalUrl
      ? `Courier needs your approval to keep renewing access. Approve the request in OpenKey, then run \`${cmd('init --wait')}\`.\n${result.approvalUrl}`
      : `Courier access has expired. Run \`${cmd('init --request')}\` to request new approval.`);
  }
  if (result.notify) console.error(result.approvalUrl
    ? `Courier needs your approval to keep renewing access. Approve the request in OpenKey, then run \`${cmd('init --wait')}\`.\n${result.approvalUrl}`
    : `Courier couldn't create an approval request. Run \`${cmd('init --request')}\` to try again.`);
  return result;
}

export async function prepareOwnerAccess(request = false) {
  return requireOwnerAccess(await preflightOwner({ request }));
}

// A marker hook can check the same peer while housekeeping is between activation and
// receipt. Take a fresh profile snapshot after the previous outbound check finishes.
const outboundChecks = new Map<string, Promise<void>>();
function checkOutboundInOrder(handle: string, check: () => Promise<void>): Promise<void> {
  const prior = outboundChecks.get(handle);
  const pending = prior ? prior.then(check, check) : check();
  outboundChecks.set(handle, pending);
  return pending.finally(() => {
    if (outboundChecks.get(handle) === pending) outboundChecks.delete(handle);
  });
}

/**
 * Explicit and automatic paths use the same profile transaction and the same issuance policy. `strict` (the watcher,
 * before acting for `target`): unless that peer's check gave a positive verdict (our grant live or just renewed, and,
 * with `collect`, its grant to us readable), throw `authority-unverified` so the action fails closed and stays queued.
 * A peer that is no longer eligible is not an error: the caller drops its work.
 */
export async function maintainPeerSet(node: TinyCloudNode, target?: string, collect = false, strict = false, onRenewed?: (peer: StoredPeer) => void): Promise<void> {
  const handles = Object.values(loadProfile().peers).filter(peer => peer.status === 'paired' && (!target || peer.handle === target)).map(peer => peer.handle);
  let canRequestApproval = true;
  const verdicts = new Map<string, string>();
  for (const handle of handles) {
    try {
      const checkOutbound = () => checkOutboundInOrder(handle, () => withProfileTransaction(async (profile, save) => {
        const peer = profile.peers[handle];
        // Our grant to the peer is kept up even when its grant to us lapsed: renewing ours (or re-issuing it once the node
        // confirms it was not revoked) lets the peer keep reading us and renew its own. Only a revocation stops it.
        if (!peer || !outboundEligible(peer)) { verdicts.set(handle, 'ineligible'); return; }
        if (node.credentialHolderDid !== profile.courierDid) { canRequestApproval = false; verdicts.set(handle, 'holder-mismatch'); return; }
        try {
          const result = await maintainOutbound(node, profile, peer, save);
          verdicts.set(handle, result.state);
          if (result.state === 'lapsed' || result.state === 'owner-revoked') canRequestApproval = false;
          if (result.state === 'unavailable') {
            canRequestApproval = false;
            // Never silent: the reason is a fixed code (no node text, keys or delegations).
            console.error(`Courier couldn't renew access for ${oneLine(handle)} (unavailable: ${result.reason ?? 'unknown'}). Its current access is unchanged.`);
            if (!peer.interim?.unavailableAt) {
              peer.interim ??= { cleanup: {} };
              peer.interim.unavailableAt = new Date().toISOString();
              profile.version = 4; save();
            }
          } else if (peer.interim?.unavailableAt) { delete peer.interim.unavailableAt; save(); }
        } catch (error) {
          if (isInvocationTimeRefusal(error)) {
            canRequestApproval = false;
            verdicts.set(handle, 'error: authority-unverified');
            return; // No outbound verdict; do not record a refusal or change an existing marker.
          }
          if (isAuthorizationRefusal(error) || (error instanceof CourierError && error.code === 'owner-authority-refused')) throw error;
          canRequestApproval = false;
          verdicts.set(handle, `error: ${errInfo(error).code ?? 'unknown'}`);
          console.error(`Courier couldn't renew access for ${oneLine(handle)} (error: ${errInfo(error).code ?? 'unknown'}). Its current access is unchanged.`);
          peer.interim ??= { cleanup: {} };
          peer.interim.unavailableAt ??= new Date().toISOString();
          profile.version = 4; save();
        }
      }));
      await checkOutbound();
      if (collect) {
        let refreshFrom: string | undefined;
        let recheckOutbound = false;
        for (let attempt = 0; attempt < 2; attempt++) {
          const current = loadProfile();
          const peer = current.peers[handle];
          if (!peer || !watchPeerEligible(peer)) { verdicts.set(handle, 'ineligible'); break; }
          try {
            await peerKv(node, current, peer, onRenewed ? { onRenewed } : undefined);
            if (refreshFrom !== undefined && refreshFrom !== peer.inbound?.cid) onRenewed?.(peer);
            recheckOutbound = attempt !== 0 && !!loadProfile().peers[handle]?.interim?.unavailableAt;
            break;
          } catch (error) {
            if (!isAuthorizationRefusal(error)) {
              if (!(error instanceof CourierError)) throw error;
              verdicts.set(handle, `error: ${error.code}`);
              break;
            }
            const refused = refusedInvocationCid(error);
            if (refused !== undefined && loadProfile().peers[handle]?.inbound?.cid === refused) {
              await recordAuthorityRefusal(`peer:${handle}`, refused, error, node);
            }
            const latest = loadProfile().peers[handle];
            if (!latest || !watchPeerEligible(latest)) { verdicts.set(handle, 'ineligible'); break; }
            if (attempt === 0 && latest.inbound?.cid !== refused) {
              refreshFrom = peer.inbound!.cid;
              continue; // Fresh binding/signature, not a verdict about the peer.
            }
            verdicts.set(handle, 'error: authority-unverified');
            break;
          }
        }
        if (recheckOutbound) await checkOutbound();
      }
    } catch (error) {
      if (isAuthorizationRefusal(error) || (error instanceof CourierError && error.code === 'owner-authority-refused')) {
        throw ownerRefusalError(await ownerRefusal(node), error);
      }
      if (!(error instanceof CourierError)) throw error;
      canRequestApproval = false;
      verdicts.set(handle, `error: ${error.code}`);
      // Other peers stay independent; the normal requested read still reports this peer's refusal.
      console.error(`Courier couldn't renew access for ${oneLine(handle)}. Its current access is unchanged.`);
    }
  }
  const owner = await prepareOwnerAccess();
  if (canRequestApproval && owner.requestDue) {
    // restoreSession is local. Even with no eligible peer lineage, prove owner authority on the node before asking.
    let authenticated = false;
    try {
      // This agent's own watch.json: a read only, and never another agent's state.
      let read = await node.kv.get(stateKeys(loadProfile().courierDid).watch, { prefix: '' });
      if (!read.ok && isInvocationTimeRefusal(read.error)) {
        read = await node.kv.get(stateKeys(loadProfile().courierDid).watch, { prefix: '' });
      }
      if (!read.ok && !isNotFoundError(read.error)) throw read.error;
      authenticated = true; // A signed, authorized 404 also proves the read was accepted.
    } catch (error) {
      if (isAuthorizationRefusal(error) && !isInvocationTimeRefusal(error)) {
        throw ownerRefusalError(await ownerRefusal(node), error);
      }
      // Unknown and transient results cannot authorize an automatic request.
    }
    if (authenticated) await prepareOwnerAccess(true);
  }
  if (strict && target !== undefined) {
    const verdict = verdicts.get(target) ?? 'ineligible';
    if (verdict !== 'live' && verdict !== 'renewed' && verdict !== 'ineligible') {
      throw new CourierError('authority-unverified', `Couldn't verify current access for ${oneLine(target)} (${verdict}); nothing is done for it until a check succeeds.`);
    }
  }
}

/** Whether our own grant to this peer is maintained: any completed pairing the peer has not revoked. */
export function outboundEligible(peer: StoredPeer): boolean {
  return peer.status === 'paired' && !!peer.theirHandleForMe && !peer.interim?.latchedAt && !peer.interim?.inboundRefusedAt;
}

export function watchPeerEligible(peer: StoredPeer, now = Date.now()): boolean {
  return peer.status === 'paired' && !!peer.inbound && !!peer.theirHandleForMe
    && Number.isFinite(Date.parse(peer.inbound.expiresAt)) && Date.parse(peer.inbound.expiresAt) > now
    && !peer.interim?.latchedAt && !peer.interim?.inboundRefusedAt;
}

/**
 * A 401/403 from a read, hook or activation (the arguments a Watcher passes to `onAuthorityRefusal`, plus the node to ask).
 * Nothing permanent is recorded on the status code alone: the peer's grant
 * is latched as refused only when its activation was refused as revoked or the node reports it revoked, and the owner
 * refusal only when the node reports this agent's own grant revoked (`ownerRefusal`). Anything else is transient.
 */
export async function recordAuthorityRefusal(source: string, inboundCid?: string, error?: unknown, node?: Pick<TinyCloudNode, 'getDelegationStatus'>): Promise<void> {
  clearLocalCaches();
  if (!source.startsWith('peer:')) { await ownerRefusal(node); return; }
  const [, handle] = source.split(':');
  // A late refusal from a retired hook or read says nothing about the installed successor: no network check for it.
  if (inboundCid === undefined || loadProfile().peers[handle]?.inbound?.cid !== inboundCid) return;
  const verdict = isRevokedInbound(error) ? 'revoked' : await delegationRefusalVerdict(node, inboundCid);
  if (verdict !== 'revoked') {
    console.error(`Courier's access to ${oneLine(handle)} was refused, but it was not confirmed revoked${verdict === 'expired' ? ' (the grant has expired)' : ''}; nothing was stopped.`);
    return;
  }
  withProfileLock(() => {
    const profile = loadProfile();
    const peer = profile.peers[handle];
    // A late refusal from a retired hook or read says nothing about the installed successor.
    if (!peer || inboundCid === undefined || peer.inbound?.cid !== inboundCid) return;
    peer.interim ??= { cleanup: {} };
    peer.interim.inboundRefusedAt ??= new Date().toISOString();
    profile.version = 4; saveProfile(profile);
  });
}

/** A refusal `currentInbound` classified from the node's own revocation code (never from message text). */
function isRevokedInbound(error: unknown): boolean {
  const meta = error instanceof CourierError && typeof error.cause === 'object' && error.cause !== null ? (error.cause as { meta?: { inboundRevoked?: unknown } }).meta : undefined;
  return meta?.inboundRevoked === true;
}

/**
 * Without a restored node there is nothing to ask whether the grant was revoked, so a refusal here is not latched; the
 * error still stops this run, and the next run checks again.
 */
export async function createRuntimeNode(): Promise<TinyCloudNode> {
  await prepareOwnerAccess();
  return courierNode(loadProfile());
}

/**
 * A verified extension of the same grant swaps in the new SDK node; so does a newly installed owner grant for the same
 * Courier key and space (hot swap). A changed key or space still needs a restart.
 */
export async function watchOwnerPreflight(node: TinyCloudNode): Promise<TinyCloudNode> {
  const cid = node.restorableSession?.delegationCid;
  if (loadGrant()?.delegationCid !== cid) {
    const profile = loadProfile();
    if (profile.courierDid !== node.credentialHolderDid || profile.spaceId?.toLowerCase() !== node.restorableSession?.spaceId?.toLowerCase()) {
      throw new CourierError('owner-grant-changed', `Your approval for Courier changed. Run your \`${cmd('watch')}\` command again to use it.`);
    }
    const { node: fresh } = requireOwnerAccess(await preflightOwner({ watchSession: true }));
    const swapped = fresh ?? await courierNode(loadProfile());
    const installed = loadGrant()?.delegationCid;
    if (swapped.restorableSession?.delegationCid !== installed || swapped.credentialHolderDid !== profile.courierDid) {
      throw new CourierError('owner-grant-changed', `Your approval for Courier changed. Run your \`${cmd('watch')}\` command again to use it.`);
    }
    if ((swapped.sessionEnd?.getTime() ?? 0) <= Date.now()) requireOwnerAccess({ state: 'approval-required' });
    return swapped;
  }
  const { node: verified } = requireOwnerAccess(await preflightOwner({ watchSession: true }));
  if (verified && verified.restorableSession?.delegationCid !== cid) {
    throw new CourierError('owner-grant-changed', `Your approval for Courier changed. Run your \`${cmd('watch')}\` command again to use it.`);
  }
  const end = node.sessionEnd?.getTime() ?? 0;
  if (verified && (verified.sessionEnd?.getTime() ?? 0) > end) return verified;
  if (end <= Date.now()) requireOwnerAccess({ state: 'approval-required' });
  return node;
}

export async function watchPreflight(node: TinyCloudNode): Promise<void> {
  await maintainPeerSet(await watchOwnerPreflight(node));
}
