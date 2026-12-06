import type { PermissionEntry } from '@tinycloud/node-sdk';
import { CourierError } from './errors.js';

/** Courier KV layout and the single source of agent grant authority. */
export const PREFIX = 'xyz.tinycloud.courier';
export const EXT = 'https://tinycloud.xyz/ext/courier/v0';
export const DEFAULT_HOST = 'https://node.tinycloud.xyz';
/** Must equal @tinycloud/bootstrap AGENTS_SPACE; created at TinyCloud onboarding, never by Courier. */
export const COURIER_SPACE = 'agents';
/** The default and longest owner grant a trusted Courier agent asks for (and accepts): 90 days (TC-4598). */
export const AGENT_GRANT_EXPIRY = '90d';
/**
 * The renewal lease `init --request` asks the owner for unless `--renew` names one, in seconds: 180 days, so an approved
 * agent keeps renewing itself for about six months without the owner. A lease counts from the owner's approval, so it
 * must outlast the AGENT_GRANT_EXPIRY grant to add any time. Revocation in OpenKey still ends it at once.
 */
export const COURIER_DEFAULT_LEASE_SECONDS = 180 * 86_400;
/** The longest lease `--renew` may name: one year, OpenKey's own limit (MAX_APPROVAL_LEASE_SECONDS). */
export const COURIER_MAX_LEASE_SECONDS = 365 * 86_400;

const kv = (path: string, actions: string[]): PermissionEntry => ({
  service: 'tinycloud.kv',
  space: COURIER_SPACE,
  path: `${PREFIX}/${path}`,
  actions: actions.map((action) => `tinycloud.kv/${action}`),
});

export const AGENT_GRANT: PermissionEntry[] = [
  kv('to/', ['get', 'put', 'list', 'del', 'metadata']),
  kv('me/requests/', ['put']),
  kv('me/mirror/', ['get', 'put', 'list', 'del']),
  kv('me/state/', ['get', 'put', 'list', 'del']),
  // Used-markers for approvals: no del, so a consumed approval cannot be un-consumed with the courier key (spec §7).
  kv('me/consumed/', ['get', 'put', 'list']),
  kv('me/peers/', ['get', 'put', 'list', 'del']),
  kv('me/', ['get', 'list']),
  {
    service: 'tinycloud.hooks',
    space: COURIER_SPACE,
    path: `kv/${PREFIX}/`,
    actions: ['tinycloud.hooks/subscribe'],
  },
];


export const k = {
  /** `to/<peer>/` — everything this side exposes to a peer. */
  toPeer: (peer: string) => `${PREFIX}/to/${peer}/`,
  threadRoot: (peer: string, threadId: string) => `${PREFIX}/to/${peer}/threads/${threadId}`,
  threadMeta: (peer: string, threadId: string) => `${k.threadRoot(peer, threadId)}/meta.json`,
  msgPrefix: (peer: string, threadId: string) => `${k.threadRoot(peer, threadId)}/msg/`,
  msg: (peer: string, threadId: string, messageId: string) => `${k.msgPrefix(peer, threadId)}${messageId}.json`,
  task: (peer: string, threadId: string, taskId: string) => `${k.threadRoot(peer, threadId)}/task/${taskId}.json`,
  file: (peer: string, threadId: string, name: string) => `${k.threadRoot(peer, threadId)}/files/${name}`,
  receipts: (peer: string) => `${k.toPeer(peer)}receipts.json`,
  peerDelegation: (peer: string, sessionId?: string) => `${sessionId ? `${k.threadRoot(peer, sessionId)}/` : k.toPeer(peer)}pairing/delegation.json`,
  peerRecord: (peer: string) => `${PREFIX}/me/peers/${peer}.json`,
  orders: (peer: string) => `${PREFIX}/me/orders/${peer}.md`,
  request: (id: string) => `${PREFIX}/me/requests/${id}.json`,
  approval: (id: string) => `${PREFIX}/me/approvals/${id}.json`,
  mirrorMsg: (peer: string, threadId: string, messageId: string) =>
    `${PREFIX}/me/mirror/${peer}/threads/${threadId}/msg/${messageId}.json`,
  mirrorMeta: (peer: string, threadId: string) =>
    `${PREFIX}/me/mirror/${peer}/threads/${threadId}/meta.json`,
  mirrorTask: (peer: string, threadId: string, taskId: string) =>
    `${PREFIX}/me/mirror/${peer}/threads/${threadId}/task/${taskId}.json`,
  watchState: `${PREFIX}/me/state/watch.json`,
  /** `me/state/paused/<peer>/<thread>.json`: this side's agent is not woken for the thread (written by the watcher on budget, or by `courier pause`). */
  paused: (peer: string, threadId: string) => `${PREFIX}/me/state/paused/${peer}/${threadId}.json`,
  pausedPrefix: `${PREFIX}/me/state/paused/`,
  /** Single-use marker for an approval (create-only). `me/consumed/` is get/put/list for the courier key, never del. */
  approvalUsed: (id: string) => `${PREFIX}/me/consumed/${id}.json`,
  /** One create-only marker per wake (see Watcher.claimWake). */
  wakeClaim: (peer: string, threadId: string, firstId: string) => `${PREFIX}/me/state/wake-claims/${peer}/${threadId}/${firstId}.json`,
  wakeClaimsPrefix: `${PREFIX}/me/state/wake-claims/`,
  peersPrefix: `${PREFIX}/me/peers/`,
  mirrorPrefix: `${PREFIX}/me/mirror/`,
  approvalsPrefix: `${PREFIX}/me/approvals/`,
  ordersPrefix: `${PREFIX}/me/orders/`,
  mePrefix: `${PREFIX}/me/`,
};

/** The keys one watcher owns. */
export interface StateKeys {
  watch: string;
  paused(peer: string, threadId: string): string;
  pausedPrefix: string;
  wakeClaim(peer: string, threadId: string, firstId: string): string;
  wakeClaimsPrefix: string;
}

const DID_KEY = /^did:key:(z[1-9A-HJ-NP-Za-km-z]{1,128})$/;

/** The method-specific id of an agent's `did:key`: the stable name of everything Courier keeps per agent. */
export function agentId(agent: string): string {
  const id = DID_KEY.exec(agent)?.[1];
  if (!id) throw new CourierError('bad-profile', 'The Courier agent DID is not a did:key; its per-agent state has no key.');
  return id;
}

/**
 * Watcher state of one Courier agent, under `me/state/agents/<its did:key id>/`: agents of one owner share the space,
 * never one watcher state or pause marker. Without an agent: the shared `me/state/` keys used before TC-2917.
 */
export function stateKeys(agent?: string): StateKeys {
  if (agent === undefined) return { watch: k.watchState, paused: k.paused, pausedPrefix: k.pausedPrefix, wakeClaim: k.wakeClaim, wakeClaimsPrefix: k.wakeClaimsPrefix };
  const id = agentId(agent);
  const root = `${PREFIX}/me/state/agents/${id}/`;
  return {
    watch: `${root}watch.json`,
    paused: (peer, threadId) => `${root}paused/${peer}/${threadId}.json`,
    pausedPrefix: `${root}paused/`,
    wakeClaim: (peer, threadId, firstId) => `${root}wake-claims/${peer}/${threadId}/${firstId}.json`,
    wakeClaimsPrefix: `${root}wake-claims/`,
  };
}

/** Peer-read capability entries for `delegateTo`, spec §3/§5 and TC-708. */
export function peerReadPermissions(peer: string, space: string, sessionId?: string): PermissionEntry[] {
  const root = sessionId ? `${k.threadRoot(peer, sessionId)}/` : k.toPeer(peer);
  return [
    { space, service: 'tinycloud.kv', path: root, actions: ['tinycloud.kv/get', 'tinycloud.kv/list'] },
    { space, service: 'tinycloud.hooks', path: `kv/${root.replace(/\/$/, '')}`, actions: ['tinycloud.hooks/subscribe'] },
  ];
}
