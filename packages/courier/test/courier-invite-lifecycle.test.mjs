// How an invite is made, turned off and cleaned up, and how the invites saved by Courier 0.15 are carried over.
import assert from 'node:assert/strict';
import test from 'node:test';
import { base64urlnopad } from '@scure/base';
import { device } from '../dist/mls/mls.js';
import { inviteBundleKey, parseInviteStub } from '../dist/mls/v2/bundle.js';
import { CLOCK_SKEW_MS, lastLink } from '../dist/mls/v2/capability.js';
import { upgradeVault } from '../dist/mls/v2/cutover.js';
import { invitePolicyKey, inviteStatusKey } from '../dist/mls/v2/invite.js';
import { kvRoomNode, NodeError } from '../dist/mls/v2/node.js';
import * as client from '../dist/mls/v2/room.js';
import { openRooms } from '../dist/mls/v2/workspace.js';
import { emailIssuer, joinRooms, MANAGER, memoryNode, newDevice, openLink, wallet } from './support-v2.mjs';

const HOST = 'https://node.example';
const AGENT = MANAGER.filter((a) => a !== 'room.post');
const down = () => new NodeError('unavailable', 'The node is unavailable. Try again in a moment.');
const isDown = (e) => e.code === 'unavailable';
/** `node` with some calls replaced. */
const wrap = (node, over) => new Proxy(node, { get: (t, p) => p in over ? over[p] : t[p] });
const bundles = (node) => [...node.store.keys()].filter((k) => k.endsWith('/bundle.json'));
const invitesIn = (node) => [...node.store.keys()].filter((k) => k.endsWith('/policy.json')).map((k) => k.split('/').at(-2));

async function room(o = {}) {
  const node = memoryNode(), w = wallet(), dev = await newDevice();
  const proof = await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }], { issuedAt: Date.now() - 86_400_000 });
  const owner = await client.createRoom(node, dev, { account: w.account, room: 'ch_one', proof, name: 'One' });
  const args = { spaceId: w.space, host: HOST, mode: 'anyone', ...o };
  return { node, w, dev, proof, owner, args, invite: (n = node, extra = {}) => client.invite(n, owner, dev, { ...args, ...extra }) };
}

// ---------- making an invite ----------
test('an invite is stored, then its ticket reaches the node, and only then there is a link', async () => {
  const r = await room(), steps = [];
  const inv = await r.invite(wrap(r.node, {
    create: async (k, v, a) => { steps.push(k.split('/').at(-1)); return r.node.create(k, v, a); },
    activate: async (p) => { steps.push('activate'); return r.node.activate(p); },
  }));
  assert.deepEqual(steps, ['policy.json', 'bundle.json', 'activate']);
  assert.equal(parseInviteStub(inv.url).ticketCid, (await lastLink(inv.link.inviteTicket)).cid);
  assert.ok(r.node.known.has(parseInviteStub(inv.url).ticketCid));
  // What is stored holds neither the link's key nor the ticket.
  const stored = JSON.stringify([...r.node.store]);
  for (const part of [new URLSearchParams(new URL(inv.url).hash.slice(1)).get('k'), inv.link.inviteTicket.hops[0]]) assert.ok(!stored.includes(part));
});

test('a connection that cannot hand the ticket to the node makes no invite and writes nothing', async () => {
  const r = await room(), before = r.node.writes.length;
  await assert.rejects(r.invite(wrap(r.node, { activate: undefined })), /can't create invites/);
  assert.equal(r.node.writes.length, before);
});

for (const [what, over, message] of [
  ['the policy is not stored', (n) => ({ create: async (k, v, a) => { if (k.endsWith('/policy.json')) throw down(); return n.create(k, v, a); } }), isDown],
  ['the sealed invite is not stored', (n) => ({ create: async (k, v, a) => { if (k.endsWith('/bundle.json')) throw down(); return n.create(k, v, a); } }), isDown],
  ['the sealed invite\'s place is taken', (n) => ({ create: async (k, v, a) => k.endsWith('/bundle.json') ? 'exists' : n.create(k, v, a) }), /collision/],
  ['the node does not take the ticket', () => ({ activate: async () => { throw down(); } }), isDown],
]) test(`no link when ${what}, and what was stored is taken back`, async () => {
  const r = await room();
  await assert.rejects(r.invite(wrap(r.node, over(r.node))), message);
  assert.deepEqual(bundles(r.node), []);
  for (const id of invitesIn(r.node)) assert.equal(JSON.parse(r.node.store.get(inviteStatusKey(id))).status, 'off');
  assert.equal((await client.listInvites(r.node, r.owner)).filter((i) => !i.off).length, 0);
  assert.equal(r.node.known.size, 0);
});

test('an invite whose id is already used leaves the first one alone', async () => {
  const r = await room();
  const first = await r.invite();
  const before = new Map(r.node.store);
  await assert.rejects(r.invite(wrap(r.node, { create: async (k, v, a) => k.endsWith('/policy.json') ? 'exists' : r.node.create(k, v, a) })), /collision/);
  assert.deepEqual(new Map(r.node.store), before);
  await openLink(r.node, first.url);
});

test('an invite that could not be saved on this device is taken back', async () => {
  const node = memoryNode(), a = await member(node, { owner: wallet(), name: 'A' });
  const id = await a.rooms.createRoom('R');
  a.vault.fail = true;
  await assert.rejects(a.rooms.invite(id), /disk full/);
  a.vault.fail = false;
  assert.deepEqual(bundles(node), []);
  assert.deepEqual((await a.rooms.invites()).map((i) => i.active), [false]);
});

// ---------- the delete itself ----------
test('deleting a key that is not there is done; a refusal and an outage are errors', async () => {
  const kv = (r) => ({ calls: [], async delete(k, o) { this.calls.push([k, o.prefix]); return r; } });
  const del = (r) => { const k = kv(r); return kvRoomNode(k, { revokeDelegation: async () => {} }).del('a/b', { root: 'x' }).then(() => k.calls); };
  assert.deepEqual(await del({ ok: true, data: {} }), [['a/b', '']]);
  await del({ ok: false, error: { code: 'KV_NOT_FOUND' } });
  await del({ ok: false, error: { code: 'NETWORK_ERROR', meta: { status: 404 } } });
  for (const status of [401, 403]) await assert.rejects(del({ ok: false, error: { code: 'AUTH_UNAUTHORIZED', meta: { status } } }), (e) => e instanceof NodeError && e.code === 'refused');
  await assert.rejects(del({ ok: false, error: { code: 'NETWORK_ERROR', meta: { status: 500 } } }), (e) => e instanceof NodeError && e.code === 'unavailable');
});

// ---------- turning it off ----------
test('turning an invite off deletes what its link opens; a failed delete is reported, the ticket still ends, and running it again finishes', async () => {
  const r = await room(), inv = await r.invite(), cid = parseInviteStub(inv.url).ticketCid;
  await assert.rejects(client.inviteOff(wrap(r.node, { del: async () => { throw down(); } }), r.owner, inv.inviteId, cid), isDown);
  assert.ok(r.node.revoked.has(cid));
  assert.ok(r.node.store.has(inviteBundleKey(inv.inviteId)));
  await client.inviteOff(r.node, r.owner, inv.inviteId, cid);
  assert.deepEqual(bundles(r.node), []);
  assert.equal(JSON.parse(r.node.store.get(inviteStatusKey(inv.inviteId))).status, 'off');
});

test('making or turning off an invite clears the ended ones of the same room, and reading the list writes nothing', async () => {
  const r = await room();
  const past = Date.now() - 2 * CLOCK_SKEW_MS - 10_000;
  const ended = await r.invite(r.node, { at: past, expiresAt: past + 5_000 });
  const live = await r.invite();
  // `ended` ended before `live` was made, so making `live` cleared it.
  assert.deepEqual(bundles(r.node), [inviteBundleKey(live.inviteId)]);
  assert.ok(r.node.store.has(invitePolicyKey(ended.inviteId)), 'the policy stays: it is part of the room\'s history');
  // Another room's ended invite is left to that room.
  const other = await client.createRoom(r.node, r.dev, { account: r.w.account, room: 'ch_two', proof: r.proof, name: 'Two' });
  const theirs = await client.invite(wrap(r.node, { list: async () => [] }), other, r.dev, { ...r.args, at: past, expiresAt: past + 5_000 });
  const again = await client.invite(wrap(r.node, { list: async () => [] }), r.owner, r.dev, { ...r.args, at: past, expiresAt: past + 5_000 });
  const writes = r.node.writes.length, deletes = r.node.deletes.length;
  assert.equal((await client.listInvites(r.node, r.owner)).length, 3);
  assert.deepEqual([r.node.writes.length, r.node.deletes.length], [writes, deletes]);
  await client.inviteOff(r.node, r.owner, live.inviteId, parseInviteStub(live.url).ticketCid);
  assert.deepEqual(bundles(r.node), [inviteBundleKey(theirs.inviteId)]);
  assert.ok(!r.node.store.has(inviteBundleKey(again.inviteId)));
});

test('clearing never keeps a new invite from being made', async () => {
  const r = await room();
  const inv = await r.invite(wrap(r.node, { list: async () => { throw down(); } }));
  await openLink(r.node, inv.url);
});

// ---------- the rooms of a profile ----------
const memoryVault = (value) => ({ value, saves: 0, fail: false, async load() { return this.value; }, async save(v) { if (this.fail) throw new Error('disk full'); this.value = v; this.saves++; }, close() {} });
async function key() { const d = await device(0); return { did: d.id, seed: base64urlnopad.decode(JSON.parse(d.secret).seed) }; }
async function member(node, o) {
  const k = o.key ?? await key(), vault = o.vault ?? memoryVault();
  const session = o.session ?? (o.owner && { account: o.owner.did, spaceId: o.owner.space, host: HOST, proof: await o.owner.delegate(k.did, [{ path: 'rooms/', abilities: AGENT }]) });
  const open = (extra = {}) => openRooms({ vault, name: o.name, role: 'agent', seed: k.seed, ...(session ? { session } : {}), ...(o.recipients ? { recipients: o.recipients } : {}), connect: async () => ({ node }), ...extra });
  return { rooms: await open(), open, vault, key: k, session };
}
async function settle(...ms) { for (let i = 0; i < 3; i++) for (const m of ms) await m.refresh(); }
const texts = (r) => r.snapshot().messages.map((m) => m.text);

test('while earlier guests still use the ticket, the invite is already closed and its sealed copy is gone', async () => {
  const node = memoryNode(), a = await member(node, { owner: wallet(), name: 'A' }), b = await member(node, { name: 'B' });
  const id = await a.rooms.createRoom('R'), link = await a.rooms.invite(id);
  await joinRooms(node, b.rooms, link.url);
  await a.rooms.inviteOff(link.inviteId);
  assert.ok(!node.revoked.has(parseInviteStub(link.url).ticketCid));
  assert.deepEqual(bundles(node), []);
  await assert.rejects(openLink(node, link.url), (e) => e.problem === 'inactive' && /was turned off/.test(e.message));
  await settle(a.rooms, b.rooms);
  assert.ok(node.revoked.has(parseInviteStub(link.url).ticketCid));
  await assert.rejects(openLink(node, link.url), (e) => e.problem === 'inactive' && /no longer available/.test(e.message));
  await b.rooms.send(id, 'still in');
  await a.rooms.refresh();
  assert.deepEqual(texts(a.rooms), ['still in']);
});

test('removing a member deletes the sealed copy of the invite it came by', async () => {
  const node = memoryNode(), a = await member(node, { owner: wallet(), name: 'A' }), b = await member(node, { name: 'B' });
  const id = await a.rooms.createRoom('R'), link = await a.rooms.invite(id), kept = await a.rooms.invite(id);
  await joinRooms(node, b.rooms, link.url);
  await settle(a.rooms, b.rooms);
  await a.rooms.removeMember(id, b.key.did);
  assert.deepEqual(bundles(node), [inviteBundleKey(kept.inviteId)]);
  assert.ok(node.revoked.has(parseInviteStub(link.url).ticketCid));
});

test('a member is removed even when its invite cannot be ended now, and turning the invite off again finishes', async () => {
  const node = memoryNode(), a = await member(node, { owner: wallet(), name: 'A' }), b = await member(node, { name: 'B' });
  const id = await a.rooms.createRoom('R'), link = await a.rooms.invite(id);
  await joinRooms(node, b.rooms, link.url);
  await settle(a.rooms, b.rooms);
  let broken = true;
  const flaky = await a.open({ connect: async () => ({ node: wrap(node, { del: async (...x) => { if (broken) throw down(); return node.del(...x); } }) }) });
  await assert.rejects(flaky.removeMember(id, b.key.did), isDown);
  assert.deepEqual(flaky.snapshot().rooms[0].members, [a.key.did]);
  broken = false;
  await flaky.inviteOff(link.inviteId);
  assert.deepEqual(bundles(node), []);
});

test('a guest that lost its place comes back without reading the link again', async () => {
  const node = memoryNode(), a = await member(node, { owner: wallet(), name: 'A' }), b = await member(node, { name: 'B' });
  const id = await a.rooms.createRoom('R'), link = await a.rooms.invite(id);
  await joinRooms(node, b.rooms, link.url);
  const reads = node.reads.length;
  // The saved place is one the room no longer has a way forward from.
  const saved = JSON.parse(b.vault.value);
  assert.equal(saved.rooms[id].invite.room, id);
  assert.ok(!('url' in saved.rooms[id]));
  saved.rooms[id].client.behind = true;
  b.vault.value = JSON.stringify(saved);
  const again = await b.open();
  await again.refresh();
  await again.send(id, 'back');
  await a.rooms.refresh();
  assert.deepEqual(texts(a.rooms), ['back']);
  assert.equal(node.reads.length, reads);
});

// ---------- the vault of Courier 0.15 ----------
/** The link Courier 0.15 made and saved for the same invite. */
function oldLink(l) {
  const q = new URLSearchParams({
    v: '3', account: l.account, room: l.room, spaceId: l.spaceId, host: l.host, inviteKey: base64urlnopad.encode(l.inviteKey),
    inviteTicket: base64urlnopad.encode(new TextEncoder().encode(JSON.stringify(l.inviteTicket))), metaKey: base64urlnopad.encode(l.metaKey),
  });
  return `https://courier.tinycloud.xyz/join?format=3&courier=0.15.0&cli=1.28.0#${q}`;
}
/** Two guests came by one invite, a second invite is unused, a third is off and held for its guest. */
async function oldProfile({ spoil } = {}) {
  const node = memoryNode(), owner = wallet(), issuer = emailIssuer(), recipients = { email: issuer.verifier };
  const a = await member(node, { owner, name: 'A', recipients });
  const id = await a.rooms.createRoom('Launch');
  const used = await a.rooms.invite(id), unused = await a.rooms.invite(id, { recipient: 'bea@example.com' }), held = await a.rooms.invite(id);
  const opened = Object.fromEntries(await Promise.all([used, unused, held].map(async (i) => [i.inviteId, await openLink(node, i.url)])));
  const b = await member(node, { name: 'B' }), c = await member(node, { name: 'C' });
  await joinRooms(node, b.rooms, used.url);
  await joinRooms(node, c.rooms, held.url);
  await a.rooms.inviteOff(held.inviteId);
  const back = (vault, fn) => { const s = JSON.parse(vault.value); s.v = 5; fn(s); return JSON.stringify(s); };
  a.vault.value = back(a.vault, (s) => {
    s.links = { [used.inviteId]: oldLink(opened[used.inviteId]), [unused.inviteId]: oldLink(opened[unused.inviteId]) };
    s.rooms[id].holding = { [held.inviteId]: { ticket: opened[held.inviteId].inviteTicket, guests: s.rooms[id].holding[held.inviteId].guests } };
    spoil?.(s, { id, used, unused, held });
  });
  b.vault.value = back(b.vault, (s) => { delete s.rooms[id].invite; s.rooms[id].url = oldLink(opened[used.inviteId]); });
  c.vault.value = back(c.vault, (s) => { delete s.rooms[id].invite; s.rooms[id].url = oldLink(opened[held.inviteId]); });
  // Courier 0.15 kept nothing to open next to the invite.
  for (const k of bundles(node)) node.store.delete(k);
  return { node, a, b, c, id, used, unused, held, cid: Object.fromEntries([used, unused, held].map((i) => [i.inviteId, parseInviteStub(i.url).ticketCid])) };
}

test('the saved invites of Courier 0.15 are carried over once, with the id that ends each ticket', async () => {
  const x = await oldProfile(), saves = x.a.vault.saves;
  const rooms = await x.a.open();
  assert.equal(x.a.vault.saves, saves + 1, 'one write');
  const s = JSON.parse(x.a.vault.value);
  assert.equal(s.v, 6);
  for (const i of [x.used, x.unused]) { assert.equal(s.links[i.inviteId].ticketCid, x.cid[i.inviteId]); assert.match(s.links[i.inviteId].url, /format=3/); }
  assert.deepEqual(s.rooms[x.id].holding, { [x.held.inviteId]: { cid: x.cid[x.held.inviteId], guests: [x.c.key.did] } });
  assert.deepEqual([s.unread, s.notices], [undefined, undefined]);
  assert.deepEqual(rooms.snapshot().rooms.map((r) => r.name), ['Launch']);
  await x.a.open();
  assert.equal(x.a.vault.saves, saves + 1, 'and not again');
  // A guest keeps its room, and what it needs to come back to it.
  const guest = await x.b.open();
  const g = JSON.parse(x.b.vault.value).rooms[x.id];
  assert.equal(g.invite.room, x.id);
  assert.ok(!('url' in g));
  await guest.send(x.id, 'here');
});

test('an invite of Courier 0.15 is turned off by its ticket\'s id after the update', async () => {
  const x = await oldProfile();
  const a = await x.a.open(), b = await x.b.open(), c = await x.c.open();
  await a.inviteOff(x.unused.inviteId);
  assert.ok(x.node.revoked.has(x.cid[x.unused.inviteId]));
  // One with guests ends once they hold their own tickets, and so does the one held from before.
  await a.inviteOff(x.used.inviteId);
  await settle(a, b, c);
  assert.ok(x.node.revoked.has(x.cid[x.used.inviteId]));
  assert.ok(x.node.revoked.has(x.cid[x.held.inviteId]), 'the invite that was already off');
  assert.equal(JSON.parse(x.a.vault.value).rooms[x.id].holding, undefined);
  for (const [r, text] of [[b, 'from b'], [c, 'from c']]) await r.send(x.id, text);
  await a.refresh();
  assert.deepEqual(texts(a).sort(), ['from b', 'from c']);
});

test('removing a member of Courier 0.15 ends the invite it came by, live or held', async () => {
  const x = await oldProfile();
  const a = await x.a.open(), b = await x.b.open(), c = await x.c.open();
  await a.removeMember(x.id, x.b.key.did);
  assert.ok(x.node.revoked.has(x.cid[x.used.inviteId]));
  await a.removeMember(x.id, x.c.key.did);
  assert.ok(x.node.revoked.has(x.cid[x.held.inviteId]));
  assert.deepEqual(a.snapshot().rooms[0].members, [x.a.key.did]);
  for (const r of [b, c]) await assert.rejects(r.send(x.id, 'hi'));
  assert.deepEqual((await a.invites()).filter((i) => i.active).map((i) => i.inviteId), [x.unused.inviteId]);
});

test('the update is all or nothing: when it cannot be saved, the saved rooms stay as they were and nothing is ended', async () => {
  const x = await oldProfile();
  const before = x.a.vault.value, store = new Map(x.node.store), revoked = [...x.node.revoked];
  x.a.vault.fail = true;
  let connected = 0;
  await assert.rejects(x.a.open({ connect: async () => { connected++; return { node: x.node }; } }), (e) => {
    assert.deepEqual([e.code, e.message], ['vault-upgrade', "Couldn't finish updating your invites. Try again in a moment."]);
    return true;
  });
  assert.equal(x.a.vault.value, before);
  assert.deepEqual([new Map(x.node.store), [...x.node.revoked], connected], [store, revoked, 0]);
  x.a.vault.fail = false;
  const a = await x.a.open();
  await a.inviteOff(x.unused.inviteId);
  assert.ok(x.node.revoked.has(x.cid[x.unused.inviteId]));
});

test('a vault that cannot be opened says so in one plain line', async () => {
  const x = await oldProfile();
  const vault = { ...x.a.vault, load: async () => { throw new Error('EIO: i/o error, read'); } };
  await assert.rejects(x.a.open({ vault }), (e) => e.code === 'vault-unavailable' && e.message === "Couldn't open the saved rooms. Try again in a moment.");
});

test('the update reads the old vault and changes nothing in it', async () => {
  const x = await oldProfile(), old = JSON.parse(x.a.vault.value), copy = structuredClone(old);
  await upgradeVault(old);
  assert.deepEqual(old, copy);
});

for (const [what, spoil, name] of [
  ['a link that cannot be read', (s, x) => { s.links[x.unused.inviteId] = 'https://courier.tinycloud.xyz/join?format=3#v=3&room=x'; }, 'unused'],
  ['a link of another invite', (s, x) => { s.links[x.unused.inviteId] = s.links[x.used.inviteId]; }, 'unused'],
  ['a held ticket that cannot be read', (s, x) => { s.rooms[x.id].holding[x.held.inviteId].ticket = { root: 'x' }; }, 'held'],
]) test(`${what} is not dropped in silence: the invite is turned off and named`, async () => {
  const x = await oldProfile({ spoil });
  const a = await x.a.open(), lost = x[name];
  assert.deepEqual(JSON.parse(x.a.vault.value).unread, [lost.inviteId]);
  assert.deepEqual(await a.takeNotices(), [], 'nothing is said before it is done');
  await a.refresh();
  const lines = await a.takeNotices();
  assert.equal(lines.length, 1);
  assert.match(lines[0], name === 'unused' ? /bea@example\.com in "Launch"/ : /anyone with the link in "Launch"/);
  assert.ok(!/[\u2014{}]/.test(lines[0]));
  assert.equal(JSON.parse(x.node.store.get(inviteStatusKey(lost.inviteId))).status, 'off');
  assert.equal((await a.invites()).find((i) => i.inviteId === lost.inviteId).active, false);
  assert.deepEqual([JSON.parse(x.a.vault.value).unread, await a.takeNotices()], [undefined, []], 'said once');
});

test('an unreadable invite waits for the node to come back', async () => {
  const x = await oldProfile({ spoil: (s, y) => { s.links[y.unused.inviteId] = 'x'; } });
  let up = false;
  const a = await x.a.open({ connect: async () => { if (!up) throw down(); return { node: x.node }; } });
  await a.refresh();
  assert.deepEqual([await a.takeNotices(), JSON.parse(x.a.vault.value).unread], [[], [x.unused.inviteId]]);
  up = true;
  await a.refresh();
  assert.equal((await a.takeNotices()).length, 1);
});
