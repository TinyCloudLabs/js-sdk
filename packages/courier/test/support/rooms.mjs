// Rooms of several people on one in-memory node, reached the way the real adapter reaches it.
import { base64urlnopad } from '@scure/base';
import { device } from '../../dist/mls/mls.js';
import { canonicalAccount, proofCids } from '../../dist/mls/v2/capability.js';
import { walletProof as proofOf, walletProofMessage } from '../../dist/mls/v2/proof.js';
import { recipientOf } from '../../dist/mls/v2/recipient.js';
import { NodeError } from '../../dist/mls/v2/node.js';
import { openRooms } from '../../dist/mls/v2/workspace.js';
import { MANAGER, memoryNode } from '../support-v2.mjs';

export const HOST = 'https://node.example';
export const AGENT = MANAGER.filter((a) => a !== 'room.post');
export const down = () => new NodeError('unavailable', 'The node is unavailable. Try again in a moment.');
export const memoryVault = (value) => ({ value, fail: false, async load() { return this.value; }, async save(v) { if (this.fail) throw new Error('disk full'); this.value = v; }, close() {} });
export async function newKey() { const d = await device(0); return { did: d.id, seed: base64urlnopad.decode(JSON.parse(d.secret).seed) }; }

/** Whether the ticket a connection was opened with has ended at the node. */
const ended = async (node, scope) => (await proofCids(scope.proof, canonicalAccount(scope.account), Date.now()).catch(() => [])).some((cid) => node.revoked.has(cid));

/**
 * The real adapter runs every call under the proof its connection was opened with, and the in-memory node checks the proof
 * each write names. This one asks for both, so a call that would be refused by either is refused here.
 */
export function connected(node, scope) {
  return new Proxy(node, { get: (t, p) => typeof t[p] !== 'function' || p === 'raw' ? t[p] : async (...a) => {
    // The real adapter reports a refused list the same way as a node that is away.
    if (await ended(t, scope)) throw p === 'list' ? new NodeError('unavailable', 'The node listing is unavailable. Try again in a moment.') : new NodeError('refused', 'The delegation is revoked.');
    return t[p](...a);
  } });
}

/** Open a connection. A guest's ticket is handed to the node first, so one that ended is refused already here. */
export async function reach(node, scope) {
  if (scope.via === 'invite' && await ended(node, scope)) throw new NodeError('refused', 'The delegation is revoked.');
  return { node: connected(node, scope) };
}

/**
 * One device. `o.owner` makes it a manager of that account's rooms; `on` wraps the node it sees for each connection it opens.
 * `servers` are the nodes at other hosts than HOST; `host` is how the owner's approval writes the host.
 */
export async function person(node, o = {}) {
  const key = o.key ?? await newKey(), vault = o.vault ?? memoryVault();
  const session = o.owner && { account: o.owner.did, spaceId: o.owner.space, host: o.host ?? HOST, proof: await o.owner.delegate(key.did, [{ path: 'rooms/', abilities: AGENT }]) };
  const open = async () => {
    me.rooms = await openRooms({
      vault, name: o.name ?? 'Someone', role: 'agent', seed: key.seed, ...(session ? { session, allRooms: !!o.allRooms } : {}), ...(o.recipients ? { recipients: o.recipients } : {}),
      connect: (scope) => reach(me.servers[scope.host] ?? (me.on ? me.on(node) : node), scope),
    });
    return me;
  };
  const me = { key, vault, open, on: o.on, servers: {}, rooms: undefined, saved: () => JSON.parse(vault.value), texts: () => me.rooms.snapshot().messages.map((m) => m.text) };
  return open();
}
/** `node` with some calls replaced; `over` gets the node. */
export const wrap = (over) => (node) => { const o = over(node); return new Proxy(node, { get: (t, p) => p in o ? o[p] : t[p] }); };
export const settle = async (...people) => { for (let i = 0; i < 3; i++) for (const p of people) await p.rooms.refresh(); };
/** What a device keeps of a join with this invite that is not finished. */
export const keptJoin = (saved, inviteId) => Object.entries(saved.joining ?? {}).find(([key]) => key.startsWith(inviteId))?.[1];
/** A node that has what `node` holds now, except the keys that `keep` leaves out. */
export function copyOf(node, keep = () => true) {
  const n = memoryNode();
  for (const [k, v] of node.store) if (keep(k)) n.store.set(k, v);
  for (const [k, v] of node.known) n.known.set(k, v);
  for (const cid of node.revoked) n.revoked.add(cid);
  return n;
}
/** An invite for anyone, and one for a single recipient: an email address, a did:key, an account, or `x:<id>`. */
export const ANYONE = { mode: 'anyone' };
export const to = (raw, label) => ({ mode: 'for', recipient: raw.startsWith('did:key:') ? recipientOf('did', raw) : raw.startsWith('x:') ? recipientOf('x', raw.slice(2)) : raw.includes('@') ? recipientOf('email', raw) : recipientOf('wallet', raw), ...(label ? { label } : {}) });
export async function walletProof(w, inviteId, room, guest) {
  const binding = { inviteId, room, guest, recipient: recipientOf('wallet', w.account) };
  return proofOf(binding, await w.key.signMessage({ message: walletProofMessage(binding) }));
}

/** The device stops right after its join reached the node: nothing it learned from then on is saved. */
export function stopAfterPublishing(p) {
  p.on = wrap((n) => ({ create: async (k, v, a) => { const r = await n.create(k, v, a); if (k.includes('/commits/')) p.vault.fail = true; return r; } }));
}
/** Start the device again from what it had saved. */
export async function restart(p) { p.on = undefined; p.vault.fail = false; return p.open(); }
