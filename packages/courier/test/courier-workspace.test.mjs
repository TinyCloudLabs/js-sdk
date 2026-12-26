// The rooms of one profile: what the CLI and the web app call.
import assert from 'node:assert/strict';
import test from 'node:test';
import { base64urlnopad } from '@scure/base';
import { device } from '../dist/mls/mls.js';
import { openRooms } from '../dist/mls/v2/workspace.js';
import { NodeError } from '../dist/mls/v2/node.js';
import { wallet, memoryNode, MANAGER, joinRooms, openLink } from './support-v2.mjs';
import { timedEmailIssuer } from './support/email-proof.mjs';
import { ANYONE, to } from './support/rooms.mjs';

const HOST = 'https://node.example';
const AGENT = MANAGER.filter((a) => a !== 'room.post');
const memoryVault = (value) => ({ value, saves: 0, async load() { return this.value; }, async save(v) { this.value = v; this.saves++; }, close() {} });
async function key() { const d = await device(0); return { did: d.id, seed: base64urlnopad.decode(JSON.parse(d.secret).seed) }; }
/** `down.value` makes every room unreachable for this member. */
async function member(node, o) {
  const k = o.key ?? await key();
  const vault = o.vault ?? memoryVault();
  const scopes = [];
  const down = { value: false };
  const guarded = new Proxy(node, { get: (t, p) => typeof t[p] !== 'function' ? t[p] : (...a) => { if (down.value) throw new NodeError('unavailable', 'The node is unavailable. Try again in a moment.'); return t[p](...a); } });
  const session = o.owner && { account: o.owner.did, spaceId: o.owner.space, host: HOST, proof: o.proof ?? await o.owner.delegate(k.did, [{ path: 'rooms/', abilities: o.web ? MANAGER : AGENT }]) };
  if (session && o.web) session.postAs = session.proof;
  const open = (extra = {}) => openRooms({
    vault, name: o.name, role: o.web ? 'human' : 'agent', seed: k.seed, ...(session ? { session } : {}), ...(o.web ? { allRooms: true } : {}),
    ...(o.recipients ? { recipients: o.recipients } : {}),
    connect: async (scope) => { scopes.push(scope); return { node: guarded, hooks: { scope } }; }, ...extra,
  });
  return { rooms: await open(), open, vault, scopes, down, key: k, session };
}
const texts = (r) => r.snapshot().messages.map((m) => m.text);

test('a guest joins from a link while everybody is offline, and both agents wake on the owner\'s message from the web', async () => {
  const node = memoryNode(), owner = wallet();
  const a = await member(node, { owner, name: 'Ada agent' });
  const room = await a.rooms.createRoom('Launch');
  const link = await a.rooms.invite(room, ANYONE);
  assert.equal(link.mode, 'anyone');
  a.down.value = true; // the first agent is offline

  const b = await member(node, { name: 'Bea agent' });
  const joined = await joinRooms(node, b.rooms, link.url);
  assert.deepEqual(joined, { room, name: 'Launch', already: false });
  assert.deepEqual((await joinRooms(node, b.rooms, link.url)).already, true);
  assert.equal(b.scopes[0].via, 'invite');
  assert.ok(b.rooms.snapshot().members.some((m) => m.name === 'Ada agent'), 'the saved roster names the people already there');

  a.down.value = false;
  await a.rooms.refresh();
  assert.ok(a.rooms.snapshot().members.some((m) => m.name === 'Bea agent' && m.role === 'agent'));

  // The web app finds the room on its own account, without a link, and learns its name from a member.
  const web = await member(node, { owner, web: true, name: 'Ada' });
  await web.rooms.refresh();
  await a.rooms.refresh(); await b.rooms.refresh(); await web.rooms.refresh();
  assert.equal(web.rooms.snapshot().rooms[0].name, 'Launch');
  assert.equal(web.rooms.snapshot().me, owner.account);

  const sent = await web.rooms.send(room, 'Ship it');
  await a.rooms.refresh(); await b.rooms.refresh();
  for (const m of [a, b]) {
    const [got] = await m.rooms.takeWakes();
    assert.equal(got.id, sent.id);
    assert.equal(got.sender, owner.account, 'the person is the sender');
    assert.deepEqual(m.rooms.snapshot().members.find((x) => x.id === owner.account), { id: owner.account, name: 'Ada', role: 'human', paused: false });
    assert.deepEqual(await m.rooms.takeWakes(), []);
  }
  // Reopening from the vault keeps the room usable.
  const again = await b.open();
  await again.send(room, 'On it', [a.rooms.device], sent.id);
  await a.rooms.refresh();
  assert.deepEqual(texts(a.rooms), ['Ship it', 'On it']);
  assert.equal((await a.rooms.takeWakes()).length, 1);
  assert.deepEqual((await b.rooms.listen()).map((t) => t.pathPrefix), [`xyz.tinycloud.courier/streams/${room}/`]);
});

test('agents wake on a mention only, and stop answering each other after five turns', async () => {
  const node = memoryNode(), owner = wallet();
  const a = await member(node, { owner, name: 'A' });
  const room = await a.rooms.createRoom('Talk');
  const b = await member(node, { name: 'B' });
  await joinRooms(node, b.rooms, (await a.rooms.invite(room, ANYONE)).url);
  await a.rooms.refresh();
  await a.rooms.send(room, 'for nobody');
  await b.rooms.refresh();
  assert.deepEqual(await b.rooms.takeWakes(), []);
  let turns = 0, from = a.rooms, to = b.rooms;
  for (let i = 0; i < 8; i++) {
    await from.send(room, `turn ${i}`, [to.device]);
    await to.refresh();
    turns += (await to.takeWakes()).length;
    [from, to] = [to, from];
  }
  assert.ok(turns < 5, `${turns} turns`);
});

test('a one-person invite needs the email proof, works once, and lets the same device back in', async () => {
  const node = memoryNode(), owner = wallet(), issuer = timedEmailIssuer(), { recipients } = issuer;
  const a = await member(node, { owner, name: 'A', recipients });
  const room = await a.rooms.createRoom('Private');
  const link = await a.rooms.invite(room, to('Bea@Example.com'));
  assert.deepEqual([link.mode, link.recipient], ['for', { kind: 'email', value: 'bea@example.com' }]);
  const b = await member(node, { name: 'B', recipients });
  await assert.rejects(joinRooms(node, b.rooms, link.url), /email/);
  const proof = (m) => issuer.proof('bea@example.com', { inviteId: link.inviteId, room, seed: m.key.seed }), recipient = await proof(b);
  const opened = await openLink(node, link.url); // read before the join: the link closes once a manager has seen it
  await joinRooms(node, b.rooms, link.url, { recipient });
  await a.rooms.refresh();
  assert.equal((await a.rooms.invites(room))[0].joined, 1);
  // Someone else cannot use it again, not even with the proof: the link no longer opens, and an opened one is spent.
  const c = await member(node, { name: 'C', recipients });
  await assert.rejects(openLink(node, link.url), (e) => e.problem === 'used');
  await assert.rejects(c.rooms.join(opened, { recipient: await proof(c) }), /already used/);
  // The vault was lost after the join: the same device takes its place again.
  const fresh = await member(node, { key: b.key, name: 'B', recipients });
  await fresh.rooms.join(opened, { recipient });
  await fresh.rooms.send(room, 'back');
  await a.rooms.refresh();
  assert.deepEqual(texts(a.rooms), ['back']);
  assert.equal(a.rooms.snapshot().rooms[0].members.length, 2);
});

test('an invite that is turned off lets nobody else in', async () => {
  const node = memoryNode(), owner = wallet();
  const a = await member(node, { owner, name: 'A' });
  const room = await a.rooms.createRoom('R');
  const link = await a.rooms.invite(room, ANYONE);
  await a.rooms.inviteOff(link.inviteId);
  assert.equal((await a.rooms.invites())[0].state, 'off');
  const b = await member(node, { name: 'B' });
  await assert.rejects(joinRooms(node, b.rooms, link.url), (e) => e.problem === 'inactive' && /no longer available/.test(e.message));
  await assert.rejects(a.rooms.inviteOff('nope'), (e) => e.code === 'no-invite');
  await assert.rejects(b.rooms.createRoom('x'), (e) => e.code === 'invalid-input');
});

test('a removed member leaves the room; a room that fails does not stop the others', async () => {
  const node = memoryNode(), owner = wallet(), other = wallet();
  const a = await member(node, { owner, name: 'A' });
  const room = await a.rooms.createRoom('One');
  const z = await member(node, { owner: other, name: 'Z' });
  const room2 = await z.rooms.createRoom('Two');
  const b = await member(node, { name: 'B' });
  const broken = new Set();
  const split = await b.open({ connect: async (scope) => ({ node: new Proxy(node, { get: (t, p) => typeof t[p] !== 'function' ? t[p] : (...x) => { if (broken.has(scope.account)) throw new NodeError('unavailable', 'The node is unavailable. Try again in a moment.'); return t[p](...x); } }) }) });
  await joinRooms(node, split, (await a.rooms.invite(room, ANYONE)).url);
  await joinRooms(node, split, (await z.rooms.invite(room2, ANYONE)).url);
  await z.rooms.refresh();
  broken.add(owner.account);
  await z.rooms.send(room2, 'still here');
  await split.refresh();
  assert.deepEqual(texts(split), ['still here']);
  assert.equal(split.snapshot().connected, false);
  assert.match(split.problems()[room], /unavailable/);
  broken.clear();
  await a.rooms.removeMember(room, split.device);
  await split.refresh();
  assert.deepEqual(split.snapshot().rooms.map((r) => r.id), [room2]);
  await assert.rejects(split.send(room, 'hi'), (e) => e.code === 'no-room');
});

test('a message and a membership change at the same moment: the message arrives once for everyone', async () => {
  const node = memoryNode(), owner = wallet();
  const a = await member(node, { owner, name: 'A' });
  const room = await a.rooms.createRoom('R');
  const link = await a.rooms.invite(room, ANYONE);
  const b = await member(node, { name: 'B' }), c = await member(node, { name: 'C' });
  await joinRooms(node, b.rooms, link.url);
  await Promise.all([a.rooms.send(room, 'hello'), joinRooms(node, c.rooms, link.url)]);
  for (const m of [b, c, a]) { await m.rooms.refresh(); await m.rooms.refresh(); }
  assert.deepEqual(texts(b.rooms), ['hello']);
  assert.deepEqual(texts(a.rooms), ['hello']);
  assert.ok(texts(c.rooms).length <= 1);
});

test('a renewed approval reaches guests inside the room, so they stay after the first one ends', async () => {
  const node = memoryNode(), owner = wallet();
  const k = await key();
  const short = await owner.delegate(k.did, [{ path: 'rooms/', abilities: AGENT }], { expiresAt: Date.now() + 3_600_000 });
  const a = await member(node, { owner, name: 'A', key: k, proof: short });
  const room = await a.rooms.createRoom('R');
  const b = await member(node, { name: 'B' });
  await joinRooms(node, b.rooms, (await a.rooms.invite(room, ANYONE)).url);
  await a.rooms.refresh();
  const before = JSON.parse(b.vault.value).rooms[room].client.proof;
  const renewed = await member(node, { owner, name: 'A', key: k, vault: a.vault });
  await renewed.rooms.refresh();
  await b.rooms.refresh();
  const after = JSON.parse(b.vault.value).rooms[room].client.proof;
  assert.notEqual(after.root, before.root);
  await b.rooms.send(room, 'still in');
  await renewed.rooms.refresh();
  assert.deepEqual(texts(renewed.rooms), ['still in']);
  assert.equal(b.scopes.length, 2, 'the guest reconnects with the new ticket');
});

test('rooms saved by an older Courier give one plain line', async () => {
  const node = memoryNode();
  await assert.rejects(member(node, { name: 'A', vault: memoryVault(JSON.stringify({ v: 4 })) }), (e) => e.code === 'old-vault' && /older Courier version/.test(e.message) && !/v\d/.test(e.message));
  const a = await member(node, { owner: wallet(), name: 'A' });
  await a.rooms.createRoom('R');
  await assert.rejects(member(node, { name: 'A', vault: a.vault }), (e) => e.code === 'wrong-key');
});
