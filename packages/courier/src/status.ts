import type { ParsedArgs } from './args.js';
import { requireFlag } from './args.js';
import { CourierError } from './errors.js';
import { loadOwnerEpisode } from './interim-owner.js';
import { peerLimitNote } from './interim-renewal.js';
import { getPeer, loadGrant, loadProfile, peerDisplayName, peerHandleFor, type OwnerGrant, type StoredPeer } from './profile.js';
import { localPendingInvitations } from './invitation-local.js';
import { cmd } from './program.js';
import { oneLine } from './a2a.js';

export const EXPIRY_WARNING_MS = 24 * 60 * 60 * 1000;
export type GrantExpiry = { state: 'missing' | 'unknown' | 'expired' | 'expiring' | 'current'; expiresAt: string | null };

/** Local expiry metadata only: this does not verify authority or remote access. */
export function grantExpiry(expiresAt: string | undefined, now = Date.now()): GrantExpiry {
  if (expiresAt === undefined) return { state: 'missing', expiresAt: null };
  const end = Date.parse(expiresAt);
  if (!Number.isFinite(end)) return { state: 'unknown', expiresAt: null };
  return {
    state: end <= now ? 'expired' : end - now <= EXPIRY_WARNING_MS ? 'expiring' : 'current',
    expiresAt: new Date(end).toISOString(),
  };
}

export function peerExpiryStatus(peer: StoredPeer, now = Date.now()) {
  const inbound = grantExpiry(peer.inbound?.expiresAt, now);
  const outbound = grantExpiry([...peer.outbound].reverse().find(entry => !entry.revokedAt && !peer.interim?.cleanup[entry.cid])?.expiresAt, now);
  const live = (g: GrantExpiry) => g.state === 'current' || g.state === 'expiring';
  const stopped = !!peer.interim?.latchedAt || !!peer.interim?.inboundRefusedAt || !!peer.interim?.ownerRevoked;
  // An unrevoked pairing whose outbound lapsed is renewed in place (the node confirms it was not revoked first).
  const known = (g: GrantExpiry) => g.state !== 'missing' && g.state !== 'unknown';
  const renewalCommand = !stopped && peer.status === 'paired' && known(inbound) && known(outbound)
    ? cmd(`pair renew ${peer.handle}`) : null;
  const warnings: string[] = [];
  for (const [side, grant] of [['inbound', inbound], ['outbound', outbound]] as const) {
    if (grant.state === 'expiring') warnings.push(`The saved ${side} grant for ${oneLine(peer.handle)} expires within 24 hours (${grant.expiresAt}).`);
    if (grant.state === 'expired' && !stopped) warnings.push(side === 'inbound'
      ? `Your access to ${oneLine(peer.handle)} has expired. Ask ${oneLine(peer.handle)} for a renewal artifact (\`pair renew <your handle> --renew-artifact\` on its side), then install it with \`${cmd('pair accept --stdin')}\`.`
      : `${oneLine(peer.handle)}'s saved access to you has expired. Renew it with \`${cmd(`pair renew ${oneLine(peer.handle)}`)}\`.`);
    if (grant.state === 'missing') warnings.push(`No saved ${side} grant for ${oneLine(peer.handle)}.`);
    if (grant.state === 'unknown') warnings.push(`The saved ${side} grant for ${oneLine(peer.handle)} has no expiry on record.`);
  }
  if (stopped) warnings.push(`Sharing with ${oneLine(peer.handle)} was revoked. A new pairing is required.`);
  return {
    peer: peer.handle, ...(peer.alias ? { alias: peer.alias } : {}), ...(peer.label ? { label: peer.label } : {}), pairing: peer.status, inbound, outbound,
    remoteReadability: 'not-checked' as const,
    renewal: { state: stopped ? 'revoked' : peer.interim?.unavailableAt ? 'unavailable' : peer.interim ? 'automatic' : 'unknown', command: renewalCommand },
    ...(peerLimitNote(peer, now) ? { peerLimit: peerLimitNote(peer, now)!.replace(/^peer limit /, '') } : {}),
    warnings,
  };
}

const DAY_MS = 86_400_000;

/**
 * This agent's own owner grant, from the saved grant file only (no node, no network): when its signed grant ends, how far
 * a renewal lease can carry it, and how long is left. Never the grant's CID, delegation or lease authorization.
 */
export function ownerGrantStatus(grant: OwnerGrant | undefined, now = Date.now()) {
  if (!grant) return { grant: 'missing' as const, grantExpiresAt: null, renewsUntil: null, remainingDays: null };
  const signedEnd = Date.parse(grant.expiresAt);
  const leaseEnd = grant.renewal ? Date.parse(grant.renewal.receipt.leaseExpiresAt) : undefined;
  const end = leaseEnd !== undefined && Number.isFinite(leaseEnd) ? Math.max(leaseEnd, signedEnd) : signedEnd;
  if (!Number.isFinite(end)) return { grant: 'unknown' as const, grantExpiresAt: null, renewsUntil: null, remainingDays: null };
  const state = end <= now ? 'expired' : end - now <= EXPIRY_WARNING_MS ? 'expiring' : grant.renewal ? 'renewing' : 'current';
  return {
    grant: state,
    grantExpiresAt: Number.isFinite(signedEnd) ? new Date(signedEnd).toISOString() : null,
    renewsUntil: leaseEnd !== undefined && Number.isFinite(leaseEnd) ? new Date(leaseEnd).toISOString() : null,
    ...(grant.renewal ? { leaseDays: Math.round(grant.renewal.approvedLeaseLifetimeSeconds / 86_400) } : {}),
    remainingDays: Math.max(0, Math.floor(((end - now) / DAY_MS) * 10) / 10),
  };
}

function savedOwnerGrant(): OwnerGrant | undefined | null {
  try { return loadGrant(); } catch { return null; }
}

const statusUsage = () => `Usage: ${cmd('status [--peer <peer>] [--json]')}`;

/** Works even after grants lapse: never initializes a node, renews, or sends. */
export function cmdStatus(args: ParsedArgs): void {
  if (args.positional.length || args.all('peer').length > 1) throw new CourierError('usage', statusUsage());
  const requested = args.has('peer') ? requireFlag(args, 'peer', statusUsage()) : undefined;
  if (requested !== undefined && !requested.trim()) throw new CourierError('usage', statusUsage());
  const profile = loadProfile();
  const peers = requested === undefined ? Object.values(profile.peers) : [getPeer(profile, peerHandleFor(profile, requested)!)];
  const now = Date.now();
  const episode = loadOwnerEpisode();
  const saved = savedOwnerGrant();
  const grant = saved === null ? { grant: 'unreadable' as const, grantExpiresAt: null, renewsUntil: null, remainingDays: null } : ownerGrantStatus(saved, now);
  const owner = { ...(episode ? { state: episode.phase, expiresAt: episode.expiresAt, requestId: episode.requestId } : { state: 'unknown' }), ...grant };
  // Pending invitations as this machine recorded them (files only); the next command or `invite complete` finishes them.
  const invitations = requested === undefined ? localPendingInvitations(undefined, now) : { joining: [], issued: [] };
  const output = { owner, source: 'saved-profile', checkedAt: new Date(now).toISOString(), peers: peers.map(peer => peerExpiryStatus(peer, now)),
    ...(invitations.joining.length || invitations.issued.length ? { invitations } : {}) };
  if (args.has('json')) {
    console.log(JSON.stringify(output, null, 2));
    return;
  }
  if (owner.state === 'unavailable') console.log(`Courier couldn't create an approval request. Run \`${cmd('init --request')}\` to try again.`);
  if (owner.state === 'requested') console.log(`Courier needs your approval to keep renewing access. Approve the request in OpenKey, then run \`${cmd('init --wait')}\`.`);
  console.log(ownerLine(owner));
  console.log('To stop sharing with a peer, revoke the pairing.');
  console.log("Showing saved expiry times only. This doesn't contact peers or check renewals.");
  console.log("Inbound: your access to the peer. Outbound: the peer's access to you (latest saved grant).");
  if (!output.peers.length) console.log('No saved peers.');
  for (const peer of output.peers) {
    const name = peerDisplayName({ handle: peer.peer, alias: peer.alias, label: peer.label });
    console.log(`${oneLine(peer.peer)}${name ? ` "${oneLine(name, 120)}"` : ''} (${peer.pairing})`);
    for (const side of ['inbound', 'outbound'] as const) {
      const grant = peer[side];
      console.log(`  ${side}: ${grant.state}${grant.expiresAt ? ` — ${utcTime(grant.expiresAt)}` : ''}`);
    }
    for (const warning of peer.warnings) {
      let text = warning;
      for (const grant of [peer.inbound, peer.outbound]) {
        if (grant.expiresAt) text = text.replaceAll(grant.expiresAt, utcTime(grant.expiresAt));
      }
      console.log(`  Warning: ${text}`);
    }
    if ('peerLimit' in peer) console.log(`  Renewals: peer limit ${peer.peerLimit}`);
    if (peer.renewal.command) console.log(`  To renew${peer.outbound.state === 'expired' ? ' (the node is checked for a revocation first)' : ' before it expires'}, run: ${peer.renewal.command}`);
  }
  for (const join of invitations.joining) {
    console.log(`Joining invitation ${join.invitationId}${join.peer ? ` as ${oneLine(join.peer)}` : ''}: waiting for the sender to answer (until ${utcTime(join.expiresAt)}).`);
  }
  for (const issued of invitations.issued) {
    console.log(`Invitation ${issued.invitationId}: waiting for someone to join${issued.expiresAt ? ` (until ${utcTime(issued.expiresAt)})` : ''}.`);
  }
  if (invitations.joining.length || invitations.issued.length) console.log(`Pending invitations finish on your next Courier command, or run \`${cmd('invite complete')}\`.`);
}

function ownerLine(owner: { grant: string; grantExpiresAt: string | null; renewsUntil: string | null; remainingDays: number | null }): string {
  if (owner.grant === 'missing') return `Owner approval: none installed. Run \`${cmd('init --request')}\`.`;
  if (owner.grant === 'unreadable' || owner.grant === 'unknown') return `Owner approval: the saved grant can't be read. Run \`${cmd('init --request')}\` to replace it.`;
  const ends = owner.grantExpiresAt ? `grant ends ${utcTime(owner.grantExpiresAt)}` : 'grant end unknown';
  const lease = owner.renewsUntil ? `, renews automatically until ${utcTime(owner.renewsUntil)}` : '';
  if (owner.grant === 'expired') return `Owner approval: expired (${ends}${lease}). Run \`${cmd('init --request')}\` to request a new one.`;
  return `Owner approval: ${owner.grant} (${ends}${lease}; ${owner.remainingDays} days left).`;
}

function utcTime(iso: string): string {
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}
