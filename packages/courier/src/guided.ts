import { ulid } from 'ulid';
import type { TinyCloudNode, IKVService } from '@tinycloud/node-sdk';
import { CourierError, isAuthorizationRefusal } from './errors.js';
import { k, PREFIX } from './keys.js';
import { loadProfile, peerHandleFor, profileExists, profileDir, writeSecure, type Profile, type StoredPeer } from './profile.js';
import { courierNode, peerKv } from './node.js';
import { getJson, listAll, putCreate } from './store.js';
import { isRecord, type ThreadMeta } from './a2a.js';
import { requireFlag, type ParsedArgs } from './args.js';
import path from 'node:path';
import { finishPendingInvitations, joinInvitation } from './invitation.js';

export const INVITATION_MODES = ['same-owner', 'anyone', 'named'] as const;
export type InvitationMode = typeof INVITATION_MODES[number];
export interface CourierSession {
  sessionId: string;
  subject: string;
  createdAt: string;
  peer?: string;
}
const sessionPrefix = `${PREFIX}/me/state/sessions/`;
/** Flags `start` reads only with `--link` (they set up a new agent or name the mailbox for the invitation). */
const JOIN_SETUP_FLAGS = ['as', 'code-stdin', 'host', 'openkey-host', 'openkey-api-host', 'label', 'handle', 'timeout', 'expiry', 'renew'];
export const sessionKey = (id: string) => `${sessionPrefix}${id}.json`;
export const validSessionId = (id: string) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(id);

const OWN_PROFILE_ERROR_CODES = new Set([
  'no-grant',
  'grant-expired',
  'profile-outdated',
  'bad-grant',
  'no-space',
]);

const PEER_INACCESSIBLE_ERROR_CODES = new Set([
  'peer-revoked',
  'peer-expired',
  'AUTH_FORBIDDEN',
  'AUTH_EXPIRED',
  'AUTH_UNAUTHORIZED',
  'PERMISSION_DENIED',
]);

function isLocallyRevokedPeer(peer: StoredPeer): boolean {
  return Boolean(peer.interim?.latchedAt || peer.interim?.inboundRefusedAt);
}

/**
 * Classify per-peer authorization/expiry/revocation errors that must be isolated
 * to that single peer during session discovery, while propagating own-profile and
 * own-grant failures.
 */
export function isInaccessiblePeerError(error: unknown): boolean {
  if (error instanceof CourierError && OWN_PROFILE_ERROR_CODES.has(error.code)) {
    return false;
  }
  const cause = error && typeof error === 'object' && 'cause' in error
    ? (error as { cause?: unknown }).cause
    : undefined;
  if (cause instanceof CourierError && OWN_PROFILE_ERROR_CODES.has(cause.code)) {
    return false;
  }
  if (error instanceof CourierError && PEER_INACCESSIBLE_ERROR_CODES.has(error.code)) {
    return true;
  }
  const causeCode = cause && typeof cause === 'object' && 'code' in cause
    ? String((cause as { code?: unknown }).code)
    : undefined;
  if (causeCode && PEER_INACCESSIBLE_ERROR_CODES.has(causeCode)) {
    return true;
  }
  return isAuthorizationRefusal(error) || isAuthorizationRefusal(cause);
}

export interface DiscoverSessionsOptions {
  kvFor?: (peer: StoredPeer) => Promise<IKVService>;
}

/** Discover persisted threads, not watcher processes or a machine-local recent list. */
export async function discoverSessions(
  node: TinyCloudNode,
  profile: Profile,
  options: DiscoverSessionsOptions = {},
): Promise<CourierSession[]> {
  const kvFor = options.kvFor ?? ((peer: StoredPeer) => peerKv(node, profile, peer));
  const found = new Map<string, CourierSession>();
  const inaccessiblePeers = new Set<string>();
  for (const peer of Object.values(profile.peers)) {
    if (isLocallyRevokedPeer(peer)) {
      inaccessiblePeers.add(peer.handle);
    }
  }
  for (const key of await listAll(node.kv, sessionPrefix)) {
    const record = await getJson<CourierSession>(node.kv, key);
    if (record && validSessionId(record.value.sessionId) && key === sessionKey(record.value.sessionId)
      && typeof record.value.subject === 'string' && typeof record.value.createdAt === 'string') {
      found.set(record.value.sessionId, record.value);
    }
  }
  const scan = async (kv: IKVService, prefix: string, peer?: string) => {
    for (const key of await listAll(kv, prefix)) {
      const match = /\/threads\/([0-9A-HJKMNP-TV-Z]{26})\/meta\.json$/.exec(key);
      if (!match) continue;
      const got = await getJson<ThreadMeta>(kv, key);
      const meta = got?.value;
      if (!isRecord(meta) || meta.threadId !== match[1] || typeof meta.subject !== 'string' || typeof meta.createdAt !== 'string') continue;
      const handle = peer ?? /\/to\/([^/]+)\/threads\//.exec(key)?.[1];
      // A draft and its first real thread are the same session.
      found.delete(match[1]);
      if (handle && inaccessiblePeers.has(handle)) continue;
      const identity = `${match[1]}:${handle ?? ''}`;
      found.set(identity, { sessionId: match[1], subject: meta.subject, createdAt: meta.createdAt, ...(handle ? { peer: handle } : {}) });
    }
  };
  await scan(node.kv, `${PREFIX}/to/`);
  for (const peer of Object.values(profile.peers)) {
    if (peer.status !== 'paired' || !peer.inbound || !peer.theirHandleForMe) continue;
    if (inaccessiblePeers.has(peer.handle)) continue;
    const prefix = peer.sessionId ? `${k.threadRoot(peer.theirHandleForMe, peer.sessionId)}/` : `${k.toPeer(peer.theirHandleForMe)}threads/`;
    try {
      await scan(await kvFor(peer), prefix, peer.handle);
    } catch (error) {
      if (!isInaccessiblePeerError(error)) throw error;
      inaccessiblePeers.add(peer.handle);
    }
  }
  if (inaccessiblePeers.size > 0) {
    for (const [identity, session] of found) {
      if (session.peer && inaccessiblePeers.has(session.peer)) {
        found.delete(identity);
      }
    }
  }
  return [...found.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.sessionId.localeCompare(b.sessionId));
}

export function activateSession(session: CourierSession): void {
  writeSecure(path.join(profileDir(), 'active-session.json'), { v: 1, ...session });
}

export async function selectedSession(
  node: TinyCloudNode,
  profile: Profile,
  id: string,
  peer?: string,
  options: DiscoverSessionsOptions = {},
): Promise<CourierSession> {
  if (!validSessionId(id)) throw new CourierError('usage', 'Session must be a Courier thread ID.');
  const matches = (await discoverSessions(node, profile, options)).filter((s) => s.sessionId === id && (peer === undefined || s.peer === peer));
  if (matches.length !== 1) throw new CourierError('session-not-found', 'The intended session is absent or ambiguous. Select its exact --session and --peer; no new session was created.');
  return matches[0];
}

export async function cmdStart(args: ParsedArgs): Promise<void> {
  // Incoming intent is handled before discovery or creation, including invalid links.
  const incoming = args.get('link') ?? args.positional[0];
  if (incoming !== undefined) {
    return joinInvitation(incoming, args);
  }
  // Setup and naming flags only apply while joining an invitation link.
  const joinOnly = JOIN_SETUP_FLAGS.filter((flag) => args.has(flag));
  if (joinOnly.length) throw new CourierError('usage', `${joinOnly.map((flag) => `--${flag}`).join(', ')} ${joinOnly.length > 1 ? 'apply' : 'applies'} only with --link <invitation>.`);
  if (!profileExists()) {
    console.log(JSON.stringify({ status: 'setup-required', command: 'courier init', permissions: 'existing restricted Courier grant', invitationModes: INVITATION_MODES }));
    return;
  }
  const node = await courierNode(loadProfile());
  // Invitations this machine has pending are finished first (local records only), so a chat they open is found below.
  await finishPendingInvitations(node);
  const profile = loadProfile();
  if (args.has('session') && args.has('new')) throw new CourierError('usage', '--session and --new are mutually exclusive.');
  let session: CourierSession;
  if (args.has('session')) {
    session = await selectedSession(node, profile, requireFlag(args, 'session', 'courier start --session <id>'), peerHandleFor(profile, args.get('peer')));
  } else if (args.has('new')) {
    const subject = requireFlag(args, 'new', 'courier start --new <subject>');
    session = { sessionId: ulid(), subject, createdAt: new Date().toISOString() };
    await putCreate(node.kv, sessionKey(session.sessionId), session);
  } else {
    const sessions = await discoverSessions(node, profile);
    if (sessions.length) {
      console.log(JSON.stringify({ status: 'choose-session', sessions, choices: ['new', 'existing'] }, null, 2));
      return;
    }
    session = { sessionId: ulid(), subject: 'Courier chat', createdAt: new Date().toISOString() };
    await putCreate(node.kv, sessionKey(session.sessionId), session);
  }
  activateSession(session);
  console.log(JSON.stringify({ status: 'active', session, invitationModes: INVITATION_MODES }, null, 2));
}
