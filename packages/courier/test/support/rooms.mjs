// Rooms of several people on one in-memory node, reached the way the real adapter reaches it.
import { base64urlnopad } from '@scure/base';
import { device } from '../../dist/mls/mls.js';
import { canonicalAccount, proofCids } from '../../dist/mls/v2/capability.js';
import { walletProofMessage } from '../../dist/mls/v2/invite.js';
import { NodeError } from '../../dist/mls/v2/node.js';
import { openRooms } from '../../dist/mls/v2/workspace.js';
import { MANAGER } from '../support-v2.mjs';

export const HOST = 'https://node.example';
export const AGENT = MANAGER.filter((a) => a !== 'room.post');
export const down = () => new NodeError('unavailable', 'The node is unavailable. Try again in a moment.');
export const memoryVault = (value) => ({ value, fail: false, async load() { return this.value; }, async save(v) { if (this.fail) throw new Error('disk full'); this.value = v; }, close() {} });
export async function newKey() { const d = await device(0); return { did: d.id, seed: base64urlnopad.decode(JSON.parse(d.secret).seed) }; }

/**
 * The real adapter runs every call under the proof its connection was opened with, and the in-memory node checks the proof
 * each write names. This one asks for both, so a call that would be refused by either is refused here.
 */
export function connected(node, scope) {
  const account = canonicalAccount(scope.account);
  return new Proxy(node, { get: (t, p) => typeof t[p] !== 'function' || p === 'raw' ? t[p] : async (...a) => {
    for (const cid of await proofCids(scope.proof, account, Date.now()).catch(() => [])) if (t.revoked.has(cid)) throw new NodeError('refused', 'The delegation is revoked.');
    return t[p](...a);
  } });
}

/** One device. `o.owner` makes it a manager of that account's rooms; `o.on` wraps the node it sees. */
export async function person(node, o = {}) {
  const key = o.key ?? await newKey(), vault = o.vault ?? memoryVault();
  const session = o.owner && { account: o.owner.did, spaceId: o.owner.space, host: HOST, proof: await o.owner.delegate(key.did, [{ path: 'rooms/', abilities: AGENT }]) };
  const open = async () => {
    me.rooms = await openRooms({
      vault, name: o.name ?? 'Someone', role: 'agent', seed: key.seed, now: o.now, ...(session ? { session, allRooms: !!o.allRooms } : {}), ...(o.recipients ? { recipients: o.recipients } : {}),
      connect: async (scope) => ({ node: connected(me.on ? me.on(node) : node, scope) }),
    });
    return me;
  };
  const me = { key, vault, open, on: o.on, rooms: undefined, saved: () => JSON.parse(vault.value), texts: () => me.rooms.snapshot().messages.map((m) => m.text) };
  return open();
}
/** `node` with some calls replaced; `over` gets the node. */
export const wrap = (over) => (node) => { const o = over(node); return new Proxy(node, { get: (t, p) => p in o ? o[p] : t[p] }); };
export const settle = async (...people) => { for (let i = 0; i < 3; i++) for (const p of people) await p.rooms.refresh(); };
export const walletProof = async (w, inviteId, room, guest) => ({ kind: 'wallet', identifier: w.account, sig: await w.key.signMessage({ message: walletProofMessage({ inviteId, room, guest, wallet: w.account }) }) });

/** The device stops right after its join reached the node: nothing it learned from then on is saved. */
export function stopAfterPublishing(p) {
  p.on = wrap((n) => ({ create: async (k, v, a) => { const r = await n.create(k, v, a); if (k.includes('/commits/')) p.vault.fail = true; return r; } }));
}
/** Start the device again from what it had saved. */
export async function restart(p) { p.on = undefined; p.vault.fail = false; return p.open(); }
