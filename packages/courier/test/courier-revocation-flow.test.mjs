// Ending access: what the node is told, who keeps their access, and what a member accepts as a revocation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { base64urlnopad } from '@scure/base';
import { device } from '../dist/mls/mls.js';
import { openRooms } from '../dist/mls/v2/workspace.js';
import { kvRoomNode, NodeError } from '../dist/mls/v2/node.js';
import { revokeAtNode } from '../dist/mls/v2/cli.js';
import { parseInviteStub } from '../dist/mls/v2/bundle.js';
import { signTombstone, revocationKey } from '../dist/mls/v2/revocation.js';
import { commitMembership } from '../dist/mls/v2/room-mls.js';
import { slotKey } from '../dist/mls/v2/log.js';
import * as client from '../dist/mls/v2/room.js';
import { wallet, memoryNode, newDevice, MANAGER, joinRooms } from './support-v2.mjs';
import { ANYONE } from './support/rooms.mjs';

const HOST = 'https://node.example';
const AGENT = MANAGER.filter((a) => a !== 'room.post');
const memoryVault = () => ({ value: undefined, async load() { return this.value; }, async save(v) { this.value = v; }, close() {} });
async function key() { const d = await device(0); return { did: d.id, seed: base64urlnopad.decode(JSON.parse(d.secret).seed) }; }
async function member(node, o) {
  const k = await key();
  const session = o.owner && { account: o.owner.did, spaceId: o.owner.space, host: HOST, proof: await o.owner.delegate(k.did, [{ path: 'rooms/', abilities: AGENT }]) };
  const rooms = await openRooms({ vault: memoryVault(), name: o.name, role: 'agent', seed: k.seed, ...(session ? { session } : {}), connect: async () => ({ node }) });
  return { rooms, key: k };
}
const ticketCid = (url) => parseInviteStub(url).ticketCid;
/** Everyone reads twice: tickets go out, guests take them, and the manager hears back. */
async function settle(...ms) { for (let i = 0; i < 3; i++) for (const m of ms) await m.rooms.refresh(); }

test('a refusal from the node is an error, never read as a revocation', async () => {
  const kv = { get: async () => ({ ok: true, data: { data: '' } }), put: async () => ({ ok: true }), list: async () => ({ ok: true, data: { keys: [] } }) };
  const refused = kvRoomNode(kv, { revokeDelegation: async () => ({ ok: false, error: { code: 'PERMISSION_DENIED', message: 'not yours' } }) });
  await assert.rejects(refused.revokeDelegation('bafy', {}), (e) => e instanceof NodeError && e.code === 'refused' && /not yours/.test(e.message));
  const done = kvRoomNode(kv, { revokeDelegation: async () => ({ ok: true, data: {} }) });
  await done.revokeDelegation('bafy', {});
});

test('the manager revokes what its own key issued, and anything else with the approval\'s revoke permission', async () => {
  const calls = [];
  const dm = (issued, other) => ({
    revokeIssued: async (cid) => { calls.push(['issued', cid]); return issued; },
    revoke: async (cid) => { calls.push(['revoke', cid]); return other; },
  });
  assert.deepEqual(await revokeAtNode({ delegationManager: dm({ ok: true }, { ok: true }) }, 'c1'), { ok: true });
  assert.deepEqual(calls.splice(0), [['issued', 'c1']]);
  const refusal = { ok: false, error: { message: 'no' } };
  assert.deepEqual(await revokeAtNode({ delegationManager: dm(refusal, { ok: true }) }, 'c2'), { ok: true });
  assert.deepEqual(calls.splice(0), [['issued', 'c2'], ['revoke', 'c2']]);
  assert.deepEqual(await revokeAtNode({ delegationManager: dm(refusal, refusal) }, 'c3'), refusal);
});

test('turning an invite off after people joined ends its ticket once each guest holds one of their own', async () => {
  const node = memoryNode(), owner = wallet();
  const a = await member(node, { owner, name: 'Ada agent' });
  const room = await a.rooms.createRoom('Launch');
  const link = await a.rooms.invite(room, ANYONE);
  const b = await member(node, { name: 'Bea agent' });
  await joinRooms(node, b.rooms, link.url);
  await settle(a, b);
  await a.rooms.inviteOff(link.inviteId);
  assert.ok(node.revoked.has(ticketCid(link.url)), 'the node stopped accepting the invite ticket');
  // The guest keeps working on the ticket of its own.
  await b.rooms.send(room, 'still here');
  await a.rooms.refresh();
  assert.ok(a.rooms.snapshot().messages.some((m) => m.text === 'still here'));
  await a.rooms.send(room, 'welcome back');
  await b.rooms.refresh();
  assert.ok(b.rooms.snapshot().messages.some((m) => m.text === 'welcome back'));
});

test('an invite turned off before a guest holds its own ticket ends at the node as soon as the guest does', async () => {
  const node = memoryNode(), owner = wallet();
  const a = await member(node, { owner, name: 'Ada agent' });
  const room = await a.rooms.createRoom('Launch');
  const link = await a.rooms.invite(room, ANYONE);
  const b = await member(node, { name: 'Bea agent' });
  await joinRooms(node, b.rooms, link.url);
  await a.rooms.inviteOff(link.inviteId);
  const cid = ticketCid(link.url);
  assert.ok(!node.revoked.has(cid), 'the guest still reaches the room through it');
  await assert.rejects(member(node, { name: 'Cy agent' }).then((c) => joinRooms(node, c.rooms, link.url)), /turned off/);
  await settle(a, b);
  assert.ok(node.revoked.has(cid));
  await b.rooms.send(room, 'after');
  await a.rooms.refresh();
  assert.ok(a.rooms.snapshot().messages.some((m) => m.text === 'after'));
});

test('removing a member ends their access at the node and their invite', async () => {
  const node = memoryNode(), owner = wallet();
  const a = await member(node, { owner, name: 'Ada agent' });
  const room = await a.rooms.createRoom('Launch');
  const link = await a.rooms.invite(room, ANYONE);
  const b = await member(node, { name: 'Bea agent' });
  await joinRooms(node, b.rooms, link.url);
  await settle(a, b);
  const bea = a.rooms.snapshot().members.find((m) => m.name === 'Bea agent');
  const before = new Set(node.revoked);
  await a.rooms.removeMember(room, bea.id);
  assert.ok(node.revoked.size >= before.size + 2, 'the guest ticket and the invite ticket');
  assert.ok(node.revoked.has(ticketCid(link.url)));
  assert.ok(![...node.store.keys()].every((k) => !k.includes('revocations/')), 'a tombstone records the revoked ticket');
  await assert.rejects(b.rooms.send(room, 'let me in'), /no longer in the room|revoked|refused/i);
  assert.ok(!a.rooms.snapshot().rooms[0].members.includes(bea.id));
});

test('a tombstone counts only for its own room and only under its own key', async () => {
  const node = memoryNode(), w = wallet(), dev = await newDevice();
  const proof = await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
  await client.createRoom(node, dev, { account: w.account, room: 'one', proof, name: 'One' });
  const seed = Buffer.from(JSON.parse(dev.secret).seed, 'base64url');
  const cid = 'b' + 'a'.repeat(30);
  const other = 'b' + 'c'.repeat(30);
  const mine = signTombstone(seed, { account: w.account, room: 'one', cid, proof });
  const elsewhere = signTombstone(seed, { account: w.account, room: 'two', cid: other, proof });
  await node.create(revocationKey(cid), JSON.stringify(mine), proof);
  await node.create(revocationKey(other), JSON.stringify(elsewhere), proof);
  const misfiled = signTombstone(seed, { account: w.account, room: 'one', cid: 'b' + 'd'.repeat(30), proof });
  await node.create(revocationKey('b' + 'e'.repeat(30)), JSON.stringify(misfiled), proof);
  const revoked = await client.loadRevocations(node, w.account, 'one');
  assert.deepEqual([...revoked.keys()], [cid]);
});

test('a member record that adds and removes no one still needs a capability proof', async () => {
  const node = memoryNode(), w = wallet(), dev = await newDevice();
  const proof = await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const owner = await client.createRoom(node, dev, { account: w.account, room: 'one', proof, name: 'One' });
  await assert.rejects(commitMembership(owner.state, {}), /no capability proof/);
  // With a proof the same empty commit is made.
  const { record } = await commitMembership(owner.state, { proof });
  assert.equal(record.auth.actions.add, undefined);
  assert.ok(record.auth.proof);
});

test('a record written ahead of the room\'s history is not taken for its latest', async () => {
  const node = memoryNode(), w = wallet(), dev = await newDevice();
  const proof = await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const owner = await client.createRoom(node, dev, { account: w.account, room: 'one', proof, name: 'One' });
  const first = await commitMembership(owner.state, { proof });
  const second = await commitMembership(first.room, { proof });
  node.raw(slotKey('one', second.record.epoch, 0), JSON.stringify(second.record));
  const latest = await client.latestRecord(node, w.account, 'one');
  assert.equal(latest.epoch, 0, 'epoch 1 is missing, so the record for epoch 2 is not the end of the history');
  node.raw(slotKey('one', first.record.epoch, 0), JSON.stringify(first.record));
  assert.equal((await client.latestRecord(node, w.account, 'one')).epoch, 2);
});
