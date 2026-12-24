// What happens to an invite after it was used, and to one that nobody will use any more.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inviteBundleKey, parseInviteStub } from '../dist/mls/v2/bundle.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { CLOCK_SKEW_MS, delegate, didKeyOf } from '../dist/mls/v2/capability.js';
import { inviteAccess, inviteIdOfLink, invitePolicyKey, inviteStatusKey, ticketForGuest } from '../dist/mls/v2/invite.js';
import { parseRecipientInput } from '../dist/mls/v2/lookup.js';
import { slotKey } from '../dist/mls/v2/log.js';
import { commitMembership, externalJoin } from '../dist/mls/v2/room-mls.js';
import { NodeError } from '../dist/mls/v2/node.js';
import * as client from '../dist/mls/v2/room.js';
import { MANAGER, joinUrl, memoryNode, newDevice, openLink, wallet } from './support-v2.mjs';
import { ANYONE, down, person, restart, settle, stopAfterPublishing, to, walletProof, wrap } from './support/rooms.mjs';

const REVOCATIONS = 'xyz.tinycloud.courier/revocations/';
/** Where an invite stands: its sealed copy, its ticket at the node, and whether anything says it was turned off. */
const standing = (node, inv, people = []) => {
  const { ticketCid } = parseInviteStub(inv.url);
  return {
    link: node.store.has(inviteBundleKey(inv.inviteId)) ? 'open' : 'closed',
    ticket: node.revoked.has(ticketCid) ? 'ended' : 'live',
    off: node.store.has(inviteStatusKey(inv.inviteId)) || people.some((p) => Object.values(p.saved().rooms).some((r) => r.client.state.off.includes(inv.inviteId))),
  };
};
const OPEN = { link: 'open', ticket: 'live', off: false }, USED = { link: 'closed', ticket: 'live', off: false }, FINISHED = { link: 'closed', ticket: 'ended', off: false }, OFF = { link: 'closed', ticket: 'ended', off: true };

/** An owner's device with a room, a guest device, and a one-person invite for it. */
async function setup() {
  const node = memoryNode(), owner = wallet();
  const a = await person(node, { owner, name: 'A' }), g = await person(node, { name: 'G' });
  const room = await a.rooms.createRoom('Team');
  const inv = await a.rooms.invite(room, to(g.key.did));
  const second = async () => { const b = await person(node, { owner, name: 'B', allRooms: true }); await b.rooms.refresh(); return b; };
  return { node, owner, a, g, room, inv, second };
}
/** Everyone in `people` reads what each of them writes. */
async function talk(room, ...people) {
  for (const p of people) await p.rooms.send(room, `from ${p.key.did}`);
  await settle(...people);
  for (const p of people) for (const q of people) assert.ok(p.texts().includes(`from ${q.key.did}`));
}
/** The saved state says the device lost its place, as after a commit of its own it could not apply. */
async function loseplace(p, room) {
  await p.rooms.close();
  const s = p.saved(); s.rooms[room].client.behind = true; p.vault.value = JSON.stringify(s);
  await p.open();
}

/** The link with one more hop for the invite key itself. */
async function longer(link) {
  const audience = didKeyOf(ed25519.getPublicKey(link.inviteKey));
  const inviteTicket = await delegate(link.inviteTicket, { seed: link.inviteKey, audience, account: link.account, grants: [{ path: `rooms/${link.room}`, abilities: ['room.join'] }], extra: inviteAccess(link.spaceId, link.room, inviteIdOfLink(link)), expiresAt: Number.POSITIVE_INFINITY });
  return { ...link, inviteTicket };
}
/** The node takes nothing under the ticket of the link any more. */
const refused = async (node, link) => assert.rejects(node.put('x', 'y', await ticketForGuest(link, (await newDevice()).id)), /revoked/);

// ---------- after the first use ----------
test('a used one-person invite closes its link, and its ticket ends once the guest says it holds its own', async () => {
  const x = await setup();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  assert.deepEqual(standing(x.node, x.inv), OPEN);
  for (let i = 0; i < 3; i++) { await x.a.rooms.refresh(); assert.deepEqual(standing(x.node, x.inv, [x.a]), USED); }
  await x.g.rooms.refresh();
  assert.deepEqual(standing(x.node, x.inv, [x.a]), USED);
  await x.a.rooms.refresh();
  assert.deepEqual(standing(x.node, x.inv, [x.a]), FINISHED);
  assert.ok(![...x.node.store.keys()].some((k) => k.startsWith(REVOCATIONS)));
  await assert.rejects(openLink(x.node, x.inv.url), (e) => e.problem === 'inactive');
  // Nothing is left to do, and the guest goes on with its own ticket.
  const deletes = x.node.deletes.length;
  await settle(x.a, x.g);
  assert.equal(x.node.deletes.length, deletes);
  await talk(x.room, x.a, x.g);
});

test('the guest takes its place again with its used invite after the ticket of the link has ended', async () => {
  const x = await setup();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  await settle(x.a, x.g);
  assert.deepEqual(standing(x.node, x.inv), FINISHED);
  await loseplace(x.g, x.room);
  await x.g.rooms.refresh();
  assert.deepEqual(x.g.rooms.problems(), {});
  await settle(x.a, x.g);
  await talk(x.room, x.a, x.g);
  assert.deepEqual(standing(x.node, x.inv, [x.a]), FINISHED);
});

for (const [when, early] of [['was there when the guest joined', true], ['came later', false]]) {
  test(`another manager, which ${when}, finishes an invite it did not make`, async () => {
    const x = await setup(), before = early ? await x.second() : undefined;
    await x.g.rooms.join(await openLink(x.node, x.inv.url));
    const b = before ?? await x.second();
    await b.rooms.refresh();
    assert.deepEqual(standing(x.node, x.inv, [b]), USED);
    await x.g.rooms.refresh(); await b.rooms.refresh();
    assert.deepEqual(standing(x.node, x.inv, [b]), FINISHED);
    await talk(x.room, b, x.g, x.a);
  });
}

test('two managers finish the same invite at the same time', async () => {
  const x = await setup(), b = await x.second();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  for (let i = 0; i < 4; i++) { await Promise.all([x.a.rooms.refresh(), b.rooms.refresh()]); await x.g.rooms.refresh(); }
  assert.deepEqual([x.a.rooms.problems(), b.rooms.problems()], [{}, {}]);
  assert.deepEqual(standing(x.node, x.inv, [x.a, b]), FINISHED);
  await talk(x.room, x.a, b, x.g);
});

for (const again of ['the next read', 'a restart']) {
  test(`a step the node did not take is done after ${again}`, async () => {
    const x = await setup();
    let up = false;
    x.a.on = wrap((n) => ({ del: async (...a) => { if (!up) throw down(); return n.del(...a); }, revokeDelegation: async (...a) => { if (!up) throw down(); return n.revokeDelegation(...a); } }));
    await x.a.open();
    await x.g.rooms.join(await openLink(x.node, x.inv.url));
    await settle(x.a, x.g);
    assert.deepEqual(x.a.rooms.problems(), {}, 'the room itself is read');
    assert.deepEqual(standing(x.node, x.inv, [x.a]), OPEN);
    up = true;
    if (again === 'a restart') await x.a.open();
    await x.a.rooms.refresh();
    assert.deepEqual(standing(x.node, x.inv, [x.a]), FINISHED);
  });
}

for (const [step, over] of [
  ['before the link is closed', (n) => ({ del: async () => { throw down(); }, activate: async () => { throw down(); } })],
  ['before the guest gets its ticket', () => ({ activate: async () => { throw down(); } })],
  ['before the ticket of the link ends', () => ({ revokeDelegation: async () => { throw down(); } })],
]) {
  test(`a manager stops ${step}, and a second one finishes`, async () => {
    const x = await setup(), b = await x.second();
    x.a.on = wrap(over); await x.a.open();
    await x.g.rooms.join(await openLink(x.node, x.inv.url));
    await settle(x.a, x.g);
    assert.equal(standing(x.node, x.inv).ticket, 'live');
    await x.a.rooms.close();
    await settle(b, x.g);
    assert.deepEqual(standing(x.node, x.inv, [b]), FINISHED);
    await talk(x.room, b, x.g);
  });
}

test('the guest says again that it holds its ticket when the message did not go out', async () => {
  const x = await setup();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  await x.a.rooms.refresh();
  x.g.on = wrap(() => ({ create: async () => { throw down(); } })); await x.g.open();
  await x.g.rooms.refresh();
  x.g.on = undefined; await x.g.open();
  await settle(x.g, x.a);
  assert.deepEqual(standing(x.node, x.inv, [x.a]), FINISHED);
});

test('an invite whose guest was removed ends at once', async () => {
  const x = await setup(), b = await x.second();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  // Removed by a device that leaves the invite alone.
  const dev = await newDevice(), proof = await x.owner.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const c = await client.joinAsDevice(x.node, dev, { account: x.owner.account, room: x.room, proof });
  await client.remove(x.node, c, [x.g.key.did]);
  await b.rooms.refresh();
  assert.deepEqual(standing(x.node, x.inv, [b]), FINISHED);
});

test('a link for anyone stays open after a join', async () => {
  const x = await setup(), inv = await x.a.rooms.invite(x.room, ANYONE);
  await x.g.rooms.join(await openLink(x.node, inv.url));
  await settle(x.a, x.g);
  assert.deepEqual(standing(x.node, inv, [x.a]), OPEN);
  const h = await person(x.node, { name: 'H' });
  await h.rooms.join(await openLink(x.node, inv.url));
  await settle(x.a, x.g, h);
  await talk(x.room, x.a, x.g, h);
});

// ---------- the invite's own ticket ----------
for (const [who, own] of [['the device that made it', true], ['another manager', false]]) {
  test(`${who} ends the invite's own ticket after its guest joined`, async () => {
    const x = await setup(), b = await x.second(), m = own ? x.a : b;
    const link = await openLink(x.node, x.inv.url);
    await x.g.rooms.join(link);
    await (own ? b : x.a).rooms.close();
    await settle(m, x.g);
    assert.deepEqual(standing(x.node, x.inv, [m]), FINISHED);
    await refused(x.node, link);
    await talk(x.room, m, x.g);
  });
  for (const act of ['removeMember', 'inviteOff']) {
    test(`${who} ends the invite's own ticket with ${act}`, async () => {
      const x = await setup(), b = await x.second(), m = own ? x.a : b;
      const link = await openLink(x.node, x.inv.url);
      await x.g.rooms.join(link);
      await (own ? b : x.a).rooms.close();
      await m.rooms.refresh();
      assert.equal(standing(x.node, x.inv).ticket, 'live');
      if (act === 'removeMember') await m.rooms.removeMember(x.room, x.g.key.did);
      else { await m.rooms.inviteOff(x.inv.inviteId); await settle(x.g, m); }
      assert.equal(standing(x.node, x.inv).ticket, 'ended');
      await refused(x.node, link);
      if (act === 'inviteOff') await talk(x.room, m, x.g);
    });
  }
}

for (const who of ['the device that made it', 'another manager']) test(`an approval with one more hop for the invite key does not join, and ${who} still ends the ticket the policy names`, async () => {
  const x = await setup(), b = await x.second(), m = who === 'another manager' ? b : x.a;
  const link = await openLink(x.node, x.inv.url);
  // Refused by the device that joins, before it writes.
  await assert.rejects(client.joinByLink(x.node, x.g.key, await longer(link)), (e) => e.problem === 'damaged');
  await x.g.rooms.join(link);
  await (m === b ? x.a : b).rooms.close();
  await settle(m, x.g);
  const policy = JSON.parse(await x.node.get(invitePolicyKey(x.inv.inviteId)));
  assert.equal(policy.ticketCid, parseInviteStub(x.inv.url).ticketCid);
  assert.deepEqual(m.saved().rooms[x.room].client.tickets[x.inv.inviteId], { cid: policy.ticketCid, expiresAt: policy.expiresAt });
  assert.deepEqual(standing(x.node, x.inv, [m]), FINISHED);
  await refused(x.node, link);
});

test('a guest with two invites joins with the ticket of the invite it names, whichever ends sooner', async () => {
  const x = await setup(), b = await x.second();
  const any = await x.a.rooms.invite(x.room, ANYONE);
  await x.g.rooms.join(await openLink(x.node, any.url));
  await settle(x.a, b, x.g);
  const link = await openLink(x.node, x.inv.url), before = standing(x.node, x.inv);
  const me = x.g.saved(), grants = [{ path: `rooms/${x.room}`, abilities: ['room.join'] }];
  const audience = didKeyOf(ed25519.getPublicKey(link.inviteKey));
  const middle = await delegate(me.rooms[x.room].client.proof, { seed: x.g.key.seed, audience, account: link.account, grants, expiresAt: Date.now() + 60_000 });
  const proof = await delegate(middle, { seed: link.inviteKey, audience: x.g.key.did, account: link.account, grants, expiresAt: Number.POSITIVE_INFINITY });
  const policy = JSON.parse(await x.node.get(invitePolicyKey(x.inv.inviteId)));
  const from = await client.latestRecord(x.node, link.account, x.room);
  await assert.rejects(externalJoin(me.device, { account: link.account, room: x.room, from, proof, invite: { policy }, resync: true }), /ticket does not come from this invite/);
  assert.deepEqual(standing(x.node, x.inv), before);
  // The invite's own ticket is the one both managers follow, with its own end.
  await x.g.rooms.close(); await x.g.open();
  await x.a.rooms.removeMember(x.room, x.g.key.did);
  const h = await person(x.node, { name: 'H' }), other = await x.a.rooms.invite(x.room, to(h.key.did));
  await h.rooms.join(await openLink(x.node, other.url));
  await settle(x.a, b, h);
  const named = JSON.parse(await x.node.get(invitePolicyKey(other.inviteId)));
  for (const p of [x.a, b]) assert.deepEqual(p.saved().rooms[x.room].client.tickets[other.inviteId], { cid: named.ticketCid, expiresAt: named.expiresAt });
  assert.equal(standing(x.node, other).ticket, 'ended');
});

// ---------- a join that was cut short ----------
for (const kind of ['did', 'wallet']) {
  test(`a join that stops right after it was published is finished later (${kind}), and the invite then finishes too`, async () => {
    const x = await setup(), w = wallet();
    const inv = kind === 'did' ? x.inv : await x.a.rooms.invite(x.room, to(w.account));
    const recipient = kind === 'did' ? undefined : await walletProof(w, inv.inviteId, x.room, x.g.key.did);
    stopAfterPublishing(x.g); await x.g.open();
    await assert.rejects(x.g.rooms.join(await openLink(x.node, inv.url), recipient ? { recipient } : {}), /disk full/);
    // The manager goes on meanwhile: the link closes, and the ticket it sends reaches nobody.
    await settle(x.a);
    assert.deepEqual(standing(x.node, inv, [x.a]), USED);
    await assert.rejects(openLink(x.node, inv.url), (e) => e.problem === 'used');

    await restart(x.g);
    assert.deepEqual(x.g.rooms.snapshot().rooms, []);
    const known = await x.g.rooms.savedInvite(inv.inviteId);
    assert.equal(known.state, 'joining');
    assert.deepEqual(known.recipient, recipient && { kind: 'wallet', identifier: w.account, ready: true });
    assert.equal((await x.g.rooms.join(known.invite)).already, false);
    assert.equal(x.g.saved().joining, undefined);
    assert.equal((await x.g.rooms.savedInvite(inv.inviteId)).state, 'joined');
    // The manager was not started again in between.
    await settle(x.a, x.g);
    assert.deepEqual(standing(x.node, inv, [x.a]), FINISHED);
    await talk(x.room, x.a, x.g);
    assert.equal(x.a.rooms.snapshot().rooms[0].members.length, 2);
  });
}

test('an invite kept for a join is dropped when it is refused for good and stays when the node was away', async () => {
  const x = await setup(), link = await openLink(x.node, x.inv.url);
  x.g.on = wrap(() => ({ create: async () => { throw down(); } })); await x.g.open();
  await assert.rejects(x.g.rooms.join(link), (e) => e.code === 'unavailable');
  assert.ok(x.g.saved().joining[x.inv.inviteId]);
  await x.a.rooms.inviteOff(x.inv.inviteId);
  x.g.on = undefined; await x.g.open();
  const { invite } = await x.g.rooms.savedInvite(x.inv.inviteId);
  await assert.rejects(x.g.rooms.join(invite), (e) => e.problem === 'inactive');
  assert.equal(x.g.saved().joining, undefined);
  await x.g.open();
  assert.equal(await x.g.rooms.savedInvite(x.inv.inviteId), undefined);
  // Used by another device.
  const w = wallet(), inv = await x.a.rooms.invite(x.room, to(w.account)), one = await person(x.node, { name: 'One' }), two = await openLink(x.node, inv.url);
  await one.rooms.join(two, { recipient: await walletProof(w, inv.inviteId, x.room, one.key.did) });
  await assert.rejects(x.g.rooms.join(two, { recipient: await walletProof(w, inv.inviteId, x.room, x.g.key.did) }), /already used/);
  assert.equal(x.g.saved().joining?.[inv.inviteId], undefined);
});

test('a guest whose first message is refused right after its join keeps the room', async () => {
  const x = await setup(), link = await openLink(x.node, x.inv.url);
  const refuse = async () => { throw new NodeError('refused', 'The node refused this write.'); };
  x.g.on = wrap((n) => ({ create: async (k, ...a) => k.includes('/msg/') ? refuse() : n.create(k, ...a) })); await x.g.open();
  await assert.rejects(x.g.rooms.join(link), (e) => e instanceof NodeError && e.code === 'refused' && e.problem === undefined);
  assert.deepEqual(x.g.rooms.snapshot().rooms.map((r) => r.id), [x.room]);
  assert.ok(x.g.saved().rooms[x.room]);
  assert.equal(x.g.saved().joining, undefined);
  assert.equal((await x.g.rooms.savedInvite(x.inv.inviteId)).state, 'joined');
  x.g.on = undefined; await x.g.open();
  assert.equal((await x.g.rooms.join(link)).already, true);
  await settle(x.a, x.g);
  await talk(x.room, x.a, x.g);
});

test('checking other invites of a room leaves the connection of a guest in it as it is', async () => {
  const x = await setup(), w = wallet();
  const any = await x.a.rooms.invite(x.room, ANYONE), one = await x.a.rooms.invite(x.room, to(w.account));
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  await settle(x.a, x.g);
  const [second, third] = [await openLink(x.node, any.url), await openLink(x.node, one.url)];
  const checked = await Promise.all([x.g.rooms.checkInvite(second), x.g.rooms.checkInvite(third)]);
  assert.deepEqual(checked.map((p) => p.inviteId), [any.inviteId, one.inviteId]);
  assert.equal((await x.g.rooms.join(third)).already, true);
  for (const i of [any, one]) await x.a.rooms.inviteOff(i.inviteId);
  await talk(x.room, x.g, x.a);
  // Neither does a check that ends with the invite being over.
  for (const l of [second, third]) await assert.rejects(x.g.rooms.checkInvite(l), (e) => e.problem === 'inactive');
  await talk(x.room, x.g, x.a);
  assert.deepEqual(x.g.rooms.problems(), {});
});

// ---------- another invite for a room the device knows ----------
/** A guest that reads and posts with a ticket of its own, and has been removed from the room when `removed`. */
async function guestOf({ removed = true } = {}) {
  const x = await setup();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  await settle(x.a, x.g);
  await talk(x.room, x.a, x.g);
  if (removed) await x.a.rooms.removeMember(x.room, x.g.key.did);
  return x;
}
const inRoom = (x) => x.a.rooms.snapshot().rooms[0].members.includes(x.g.key.did);
for (const [when, before] of [
  ['right away', async () => {}],
  ['after a read of its rooms', (x) => x.g.rooms.refresh()],
  ['after it was started again', async (x) => { await x.g.rooms.close(); await x.g.open(); }],
  ['after it was started again behind the room', (x) => loseplace(x.g, x.room)],
]) for (const mode of ['anyone', 'once']) test(`a guest that was removed joins again with a new invite (${mode}, ${when})`, async () => {
  const x = await guestOf();
  await x.a.rooms.send(x.room, 'meanwhile');
  const link = await openLink(x.node, (await x.a.rooms.invite(x.room, { mode })).url);
  await before(x);
  assert.equal((await x.g.rooms.checkInvite(link)).mode, mode);
  assert.equal((await x.g.rooms.join(link)).already, false);
  await settle(x.a, x.g);
  assert.deepEqual([x.a.rooms.problems(), x.g.rooms.problems()], [{}, {}]);
  assert.ok(inRoom(x));
  await talk(x.room, x.a, x.g);
  assert.ok(!x.g.texts().includes('meanwhile'));
  await x.g.rooms.close(); await x.g.open();
  await talk(x.room, x.g, x.a);
});

test('a guest that was removed is told when its new invite is over too, and nothing is saved', async () => {
  const x = await guestOf(), inv = await x.a.rooms.invite(x.room, ANYONE), link = await openLink(x.node, inv.url);
  await x.a.rooms.inviteOff(inv.inviteId);
  const saved = x.g.vault.value, writes = x.node.writes.length;
  await assert.rejects(x.g.rooms.join(link), (e) => e.problem === 'inactive');
  assert.deepEqual([x.g.vault.value, x.node.writes.length], [saved, writes]);
});

for (const removed of [true, false]) for (const reads of [0, 3]) {
  test(`opening another invite while the node is away changes nothing (${removed ? 'removed' : 'still in the room'}, after ${reads} reads)`, async () => {
    const x = await guestOf({ removed }), inv = await x.a.rooms.invite(x.room, { mode: 'once' }), link = await openLink(x.node, inv.url);
    if (!removed) await x.a.rooms.send(x.room, 'meanwhile');
    let left = Infinity;
    const count = (f) => async (...a) => { if (left-- <= 0) throw down(); return f(...a); };
    x.g.on = wrap((n) => ({ get: count((...a) => n.get(...a)), list: count((...a) => n.list(...a)) })); await x.g.open();
    const saved = x.g.vault.value, writes = x.node.writes.length, shown = x.g.rooms.snapshot().rooms;
    left = reads;
    await assert.rejects(x.g.rooms.join(link), (e) => e instanceof NodeError && e.code === 'unavailable');
    assert.deepEqual([x.g.vault.value, x.node.writes.length, x.g.rooms.snapshot().rooms], [saved, writes, shown]);
    assert.equal(standing(x.node, inv).link, 'open');
    left = Infinity;
    assert.equal((await x.g.rooms.join(link)).already, !removed);
    await settle(x.a, x.g);
    await talk(x.room, x.a, x.g);
  });
}

test('a guest that opens a one-time invite of a room it is in does not use it up', async () => {
  const x = await guestOf({ removed: false }), inv = await x.a.rooms.invite(x.room, { mode: 'once' }), link = await openLink(x.node, inv.url);
  assert.equal((await x.g.rooms.checkInvite(link)).mode, 'once');
  const { proof } = x.g.saved().rooms[x.room].client;
  assert.equal((await x.g.rooms.join(link)).already, true);
  await settle(x.a, x.g);
  assert.deepEqual(x.g.saved().rooms[x.room].client.proof, proof);
  assert.deepEqual(standing(x.node, inv, [x.a]), OPEN);
  const h = await person(x.node, { name: 'H' });
  assert.equal((await h.rooms.join(link)).already, false);
  await settle(x.a, x.g, h);
  await talk(x.room, x.a, x.g, h);
});

for (const waiting of [true, false]) {
  test(`a guest whose ticket ended while it is in the room does not use another invite up (${waiting ? 'a newer ticket waits for it' : 'it has no other'})`, async () => {
    const x = await setup(), any = await x.a.rooms.invite(x.room, ANYONE);
    await x.g.rooms.join(await openLink(x.node, any.url));
    if (waiting) await x.a.rooms.refresh();
    x.node.revoked.add(parseInviteStub(any.url).ticketCid);
    const inv = await x.a.rooms.invite(x.room, { mode: 'once' }), link = await openLink(x.node, inv.url);
    assert.equal((await x.g.rooms.join(link)).already, true);
    assert.deepEqual(Object.keys(x.g.rooms.problems()), waiting ? [] : [x.room]);
    if (waiting) {
      await settle(x.a, x.g);
      await talk(x.room, x.a, x.g);
    }
    assert.deepEqual(x.g.rooms.snapshot().rooms.map((r) => r.id), [x.room]);
    assert.deepEqual(standing(x.node, inv, [x.a]), OPEN);
  });
}

/** A node that has what `node` holds now, except the keys that `keep` leaves out. */
function copyOf(node, keep = () => true) {
  const n = memoryNode();
  for (const [k, v] of node.store) if (keep(k)) n.store.set(k, v);
  for (const [k, v] of node.known) n.known.set(k, v);
  return n;
}
const OTHER = 'https://other.example';
/** Every call of a node that is away. */
const AWAY = Object.fromEntries(['get', 'list', 'create', 'put', 'del'].map((k) => [k, async () => { throw down(); }]));
/** The epoch of a commit, or -1 for any other key. */
const commitOf = (k) => Number(/\/commits\/(\d+)\//.exec(k)?.[1] ?? -1);
/** The guest's place in the room is behind a commit of its own that reached the node, and that is saved. */
async function behindItsCommit(x) {
  await loseplace(x.g, x.room);
  stopAfterPublishing(x.g); await x.g.open();
  await x.g.rooms.refresh().catch(() => {});
  x.g.on = wrap(() => ({ create: AWAY.create })); x.g.vault.fail = false;
  await x.g.open(); await x.g.rooms.refresh();
  const { client: c } = x.g.saved().rooms[x.room];
  assert.equal(c.behind, true);
  assert.ok([...x.node.store.keys()].some((k) => commitOf(k) === c.state.epoch + 1));
  return c.state.epoch;
}

for (const [what, prepare] of [
  ['with a history that went on differently', async (x, link) => {
    const other = copyOf(x.node), h = await person(other, { name: 'H' });
    await h.rooms.join(link);
    return other;
  }],
  ['with a shorter history, for a guest that lost its place', async (x) => { await loseplace(x.g, x.room); return copyOf(x.node, (k) => commitOf(k) < 1); }],
]) test(`a room is read again only from its own server (another ${what})`, async () => {
  const x = await guestOf({ removed: false }), link = await openLink(x.node, (await x.a.rooms.invite(x.room, ANYONE)).url);
  await settle(x.a, x.g);
  const other = await prepare(x, link);
  let calls = 0;
  x.g.servers[OTHER] = wrap((n) => ({ get: (...a) => { calls++; return n.get(...a); }, list: (...a) => { calls++; return n.list(...a); } }))(other);
  x.g.on = wrap(() => AWAY); await x.g.open();
  const saved = x.g.vault.value, shown = x.g.rooms.snapshot();
  await assert.rejects(x.g.rooms.join({ ...link, host: OTHER }), (e) => e instanceof NodeError && e.code === 'unavailable');
  assert.deepEqual([x.g.vault.value, x.g.rooms.snapshot(), calls], [saved, shown, 0]);
  x.g.on = undefined; await x.g.open();
  assert.equal((await x.g.rooms.join({ ...link, host: OTHER })).already, true);
  const r = x.g.saved().rooms[x.room], before = JSON.parse(saved).rooms[x.room];
  assert.deepEqual([r.host, r.spaceId, r.account, r.invite, calls], [before.host, before.spaceId, before.account, before.invite, 0]);
  await settle(x.a, x.g);
  assert.deepEqual([x.a.rooms.problems(), x.g.rooms.problems()], [{}, {}]);
  await talk(x.room, x.a, x.g);
});

for (const where of ['the same server', 'another server']) {
  test(`an invite of another account for the same room id leaves the room as it is (${where})`, async () => {
    const x = await guestOf({ removed: false }), node = memoryNode(), b = await person(node, { owner: wallet(), name: 'B' });
    const theirs = await openLink(node, (await b.rooms.invite(await b.rooms.createRoom('Other'), ANYONE)).url);
    const link = { ...theirs, room: x.room, ...(where === 'another server' ? { host: OTHER } : {}) };
    x.g.servers[OTHER] = node;
    x.g.on = wrap(() => AWAY); await x.g.open();
    const saved = x.g.vault.value, shown = x.g.rooms.snapshot();
    await assert.rejects(x.g.rooms.join(link), (e) => e instanceof NodeError && e.code === 'unavailable');
    assert.deepEqual([x.g.vault.value, x.g.rooms.snapshot()], [saved, shown]);
    x.g.on = undefined; await x.g.open();
    assert.equal((await x.g.rooms.join(link)).already, true);
    const r = x.g.saved().rooms[x.room], before = JSON.parse(saved).rooms[x.room];
    assert.deepEqual([r.host, r.spaceId, r.account, r.invite, r.name], [before.host, before.spaceId, before.account, before.invite, 'Team']);
    await talk(x.room, x.a, x.g);
  });
}

for (const [what, keep] of [['has only the start', () => 0], ['ends before the last commit of the guest', (epoch) => epoch]]) {
  test(`a guest that lost its place is not taken for removed from a history that ${what}`, async () => {
    const x = await guestOf({ removed: false }), link = await openLink(x.node, (await x.a.rooms.invite(x.room, ANYONE)).url);
    const epoch = await behindItsCommit(x), short = copyOf(x.node, (k) => commitOf(k) <= keep(epoch));
    // Its own connection fails, and the one of the invite answers with less than there is.
    let opened = 0;
    x.g.on = (n) => (opened++ ? short : wrap(() => AWAY)(n)); await x.g.open();
    const saved = x.g.vault.value;
    await assert.rejects(x.g.rooms.join(link), /The history of this room could not be read/);
    assert.equal(opened, 2);
    assert.equal(x.g.vault.value, saved);
    assert.deepEqual(x.g.rooms.snapshot().rooms.map((r) => r.id), [x.room]);
    x.g.on = undefined; await x.g.open();
    await settle(x.g, x.a);
    assert.deepEqual([x.a.rooms.problems(), x.g.rooms.problems()], [{}, {}]);
    await talk(x.room, x.a, x.g);
  });
}

test('a guest that is still in the room is told of a failed read with its newer ticket, and stays', async () => {
  const x = await setup(), any = await x.a.rooms.invite(x.room, ANYONE);
  await x.g.rooms.join(await openLink(x.node, any.url));
  await x.a.rooms.refresh();
  x.node.revoked.add(parseInviteStub(any.url).ticketCid);
  const link = await openLink(x.node, (await x.a.rooms.invite(x.room, { mode: 'once' })).url);
  let opened = 0;
  x.g.on = (n) => (++opened === 3 ? wrap(() => AWAY)(n) : n); await x.g.open();
  assert.equal((await x.g.rooms.join(link)).already, true);
  assert.equal(opened, 3);
  assert.deepEqual(x.g.rooms.problems(), { [x.room]: down().message });
  x.g.on = undefined; await x.g.open();
  await settle(x.g, x.a);
  assert.deepEqual(x.g.rooms.problems(), {});
  await talk(x.room, x.a, x.g);
});

/** A guest whose join for `w` did not reach the node, so its proof is saved; `edit` changes what was saved of the proof. */
async function savedProof(edit) {
  const x = await setup(), w = wallet(), inv = await x.a.rooms.invite(x.room, to(w.account)), link = await openLink(x.node, inv.url);
  x.g.on = wrap(() => ({ create: async () => { throw down(); } })); await x.g.open();
  await assert.rejects(x.g.rooms.join(link, { recipient: await walletProof(w, inv.inviteId, x.room, x.g.key.did) }), (e) => e.code === 'unavailable');
  await x.g.rooms.close();
  const s = x.g.saved(); edit(s.joining[inv.inviteId].recipient); x.g.vault.value = JSON.stringify(s);
  x.g.on = undefined; await x.g.open();
  return { ...x, w, inv, invite: (await x.g.rooms.savedInvite(inv.inviteId)).invite, kept: () => x.g.saved().joining?.[inv.inviteId] };
}

for (const [problem, end] of [
  ['off', (x) => x.node.store.set(inviteStatusKey(x.inv.inviteId), JSON.stringify({ v: 1, status: 'off', at: 1 }))],
  ['inactive', (x) => x.a.rooms.inviteOff(x.inv.inviteId)],
  ['damaged', (x) => x.node.store.set(invitePolicyKey(x.inv.inviteId), '{}')],
]) test(`a join with a saved proof that ended says that the invite is over (${problem}), and asks for no proof`, async () => {
  const x = await savedProof((r) => { delete r.evidence; });
  await assert.rejects(x.g.rooms.join(x.invite), (e) => e.code === 'needs-proof');
  assert.ok(x.kept(), 'kept while the invite can be used');
  await end(x);
  const writes = x.node.writes.length;
  await assert.rejects(x.g.rooms.join(x.invite), (e) => e.problem === problem);
  assert.equal(x.kept(), undefined);
  assert.equal(x.node.writes.length, writes);
});

for (const [what, edit] of [
  ['another wallet', (r) => { r.identifier = wallet().account; }],
  ['another kind', (r) => { r.kind = 'email'; r.identifier = 'bob@example.com'; }],
]) test(`an invite that is not for whom the saved proof names is refused (${what})`, async () => {
  const x = await savedProof(edit);
  await assert.rejects(x.g.rooms.checkInvite(x.invite), (e) => e.problem === 'damaged');
  assert.equal(x.kept(), undefined);
});

test('a wallet guest that lost its place comes back with its saved proof', async () => {
  const x = await setup(), w = wallet(), inv = await x.a.rooms.invite(x.room, to(w.account));
  await x.g.rooms.join(await openLink(x.node, inv.url), { recipient: await walletProof(w, inv.inviteId, x.room, x.g.key.did) });
  await settle(x.a, x.g);
  await loseplace(x.g, x.room);
  await settle(x.g, x.a);
  assert.deepEqual(x.g.rooms.problems(), {});
  await talk(x.room, x.a, x.g);
});

// ---------- rooms saved by an earlier release ----------
test('rooms saved without the newer fields load, and their used invites finish', async () => {
  const x = await setup();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  x.a.on = wrap(() => ({ del: async () => { throw down(); } })); await x.a.open();
  await settle(x.a, x.g);
  for (const p of [x.a, x.g]) {
    await p.rooms.close();
    const s = p.saved(), r = s.rooms[x.room];
    for (const k of ['recipient', 'confirm', 'finished', 'unused', 'earlier']) delete r[k];
    for (const k of ['tickets', 'joined', 'fresh']) delete r.client[k];
    p.vault.value = JSON.stringify(s); p.on = undefined;
    await p.open();
  }
  await settle(x.a, x.g);
  assert.deepEqual([x.a.rooms.problems(), x.g.rooms.problems()], [{}, {}]);
  assert.deepEqual(standing(x.node, x.inv, [x.a]), FINISHED);
  await talk(x.room, x.a, x.g);
});

for (const again of [false, true]) {
  test(`with rooms saved without the newer fields, a manager ${again ? 'waits for a guest that had joined again' : 'finishes the invite of a guest that is away'}`, async () => {
    const x = await setup();
    await x.g.rooms.join(await openLink(x.node, x.inv.url));
    x.a.on = wrap(() => ({ del: async () => { throw down(); }, revokeDelegation: async () => { throw down(); } })); await x.a.open();
    await settle(x.a, x.g);
    if (again) { await loseplace(x.g, x.room); await settle(x.g, x.a); }
    await x.a.rooms.close();
    const s = x.a.saved(), r = s.rooms[x.room];
    assert.deepEqual(r.upgraded, [x.g.key.did]);
    for (const k of ['finished', 'unused', 'earlier']) delete r[k];
    for (const k of ['tickets', 'joined', 'fresh']) delete r.client[k];
    x.a.vault.value = JSON.stringify(s); x.a.on = undefined;
    await x.a.open();
    await settle(x.a);
    assert.deepEqual(standing(x.node, x.inv, [x.a]), again ? USED : FINISHED);
    await settle(x.g, x.a);
    assert.deepEqual(standing(x.node, x.inv, [x.a]), FINISHED);
    await talk(x.room, x.a, x.g);
  });
}

// ---------- what is read on the way ----------
for (const fails of [false, true]) {
  test(`a message that arrives while a manager hands out tickets is kept${fails ? ' when the tickets do not go out' : ''}`, async () => {
    const x = await setup(), any = await x.a.rooms.invite(x.room, ANYONE);
    await x.g.rooms.join(await openLink(x.node, any.url));
    let step = 0;
    x.a.on = wrap((n) => ({
      activate: async (...a) => { if (step === 0) throw down(); if (step++ === 1) await x.g.rooms.send(x.room, 'in between'); return n.activate(...a); },
      create: async (k, ...a) => { if (fails && step && k.includes('/msg/')) throw down(); return n.create(k, ...a); },
    }));
    await x.a.open();
    await x.a.rooms.refresh();
    step = 1;
    await x.a.rooms.refresh();
    assert.equal(step, 2);
    x.a.on = undefined; await x.a.open();
    await x.a.rooms.refresh();
    assert.deepEqual(x.a.texts(), ['in between']);
  });
}

/**
 * Refresh `a`, which has something to send, with a message of `g` arriving right before each step of that in turn: before
 * the nth time `a` looks for messages or writes one. However it falls, the message is there once afterwards.
 */
async function wheneverItArrives(make, sent) {
  let arrived = true, sends = 0;
  for (let at = 1; arrived; at++) {
    const { room, g, a, after } = await make();
    let step = 0;
    arrived = false;
    const now = async (k) => { if (k.includes('/msg/') && ++step === at) { arrived = true; await g.rooms.send(room, 'in between'); } };
    a.on = wrap((n) => ({ list: async (k) => { await now(k); return n.list(k); }, create: async (k, ...rest) => { await now(k); return n.create(k, ...rest); } }));
    await a.open();
    await a.rooms.refresh();
    a.on = undefined;
    // What was read on the way is saved, not only shown.
    await a.open();
    await a.rooms.refresh();
    if (arrived) { sends++; assert.deepEqual(a.texts(), ['in between'], `step ${at}`); }
    await after?.();
  }
  assert.ok(sends >= sent, `only ${sends} steps`);
}

test('a message that arrives while a manager answers with the room\'s key is kept', () => wheneverItArrives(async () => {
  const x = await setup();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  await settle(x.a, x.g);
  const b = await x.second();
  return { ...x, after: async () => { await settle(b); assert.deepEqual(b.rooms.snapshot().rooms.map((r) => r.name), ['Team']); } };
}, 3));

test('a message that arrives while a manager renews its guests\' tickets is kept, and the guest holds the new ticket', () => wheneverItArrives(async () => {
  const x = await setup();
  await x.g.rooms.join(await openLink(x.node, x.inv.url));
  await settle(x.a, x.g);
  await x.a.rooms.close();
  // The same device with a new approval of its owner.
  const a = await person(x.node, { owner: x.owner, name: 'A', key: x.a.key, vault: x.a.vault }), old = x.g.saved().rooms[x.room].client.proof;
  return { ...x, a, after: async () => { await settle(x.g, a); assert.notDeepEqual(x.g.saved().rooms[x.room].client.proof, old); } };
}, 3));

for (const [what, given] of [['is refused', (x, inv) => walletProof(wallet(), inv.inviteId, x.room, x.g.key.did)], ['has no signature', (x, inv, w) => ({ kind: 'wallet', identifier: w.account })]]) {
  test(`a new proof that ${what} does not replace the saved one of a guest that lost its place`, async () => {
    const x = await setup(), w = wallet(), inv = await x.a.rooms.invite(x.room, to(w.account));
    const link = await openLink(x.node, inv.url), proof = await walletProof(w, inv.inviteId, x.room, x.g.key.did);
    await x.g.rooms.join(link, { recipient: proof });
    await settle(x.a, x.g);
    await loseplace(x.g, x.room);
    // The link itself is closed by now; the guest kept what it opened.
    await assert.rejects(x.g.rooms.join(link, { recipient: await given(x, inv, w) }), (e) => e.code === 'needs-proof' && /needs a signature from the wallet/.test(e.message));
    assert.deepEqual(x.g.saved().rooms[x.room].recipient, proof);
    await settle(x.g, x.a);
    assert.deepEqual(x.g.rooms.problems(), {});
    await talk(x.room, x.a, x.g);
  });
}

// ---------- the account's own devices ----------
test('a one-person link that a device of the account opens is turned off, and a link for anyone stays on', async () => {
  const x = await setup();
  const b = await person(x.node, { owner: x.owner, name: 'B' }), c = await person(x.node, { owner: x.owner, name: 'C' });
  const mine = await x.a.rooms.invite(x.room, to(b.key.did)), any = await x.a.rooms.invite(x.room, ANYONE);
  const anyLink = await openLink(x.node, any.url);
  await b.rooms.join(await openLink(x.node, mine.url));
  assert.deepEqual(standing(x.node, mine), OFF);
  await c.rooms.join(anyLink);
  await settle(x.a, b, c);
  assert.deepEqual(standing(x.node, any), OPEN);
  assert.deepEqual(standing(x.node, x.inv), OPEN);
  assert.deepEqual((await x.a.rooms.invites(x.room)).filter((i) => i.state === 'active').map((i) => i.inviteId).sort(), [any.inviteId, x.inv.inviteId].sort());
  await talk(x.room, x.a, b, c);
});

test('a device of the account that opens a link ends the invite\'s own ticket', async () => {
  const x = await setup(), b = await person(x.node, { owner: x.owner, name: 'B' });
  const mine = await x.a.rooms.invite(x.room, to(b.key.did)), link = await openLink(x.node, mine.url);
  await b.rooms.join(link);
  assert.deepEqual(standing(x.node, mine), OFF);
  await refused(x.node, link);
});

test('when the device that opened its own link cannot turn it off, another manager does', async () => {
  const x = await setup();
  const b = await person(x.node, { owner: x.owner, name: 'B', on: wrap((n) => ({ put: async (k, ...a) => { if (k.includes('/invites/')) throw down(); return n.put(k, ...a); }, del: async () => { throw down(); }, revokeDelegation: async () => { throw down(); } })) });
  const mine = await x.a.rooms.invite(x.room, to(b.key.did));
  await b.rooms.join(await openLink(x.node, mine.url));
  await b.rooms.close();
  assert.equal(standing(x.node, mine).ticket, 'live');
  await x.a.rooms.refresh();
  assert.deepEqual(standing(x.node, mine), OFF);
});

test('only a device of the account can report a link as opened', async () => {
  const x = await setup(), any = await x.a.rooms.invite(x.room, ANYONE), other = await newDevice();
  const c = await joinUrl(x.node, other, any.url);
  await client.send(x.node, c, JSON.stringify({ t: 'hello', from: { name: 'X', role: 'agent' }, invite: x.inv.inviteId }));
  await settle(x.a);
  assert.deepEqual(standing(x.node, x.inv, [x.a]), OPEN);
});

for (const how of ['joined with an invite before this manager came', 'was let in by a manager']) {
  test(`a device that ${how} cannot report a link as opened`, async () => {
    const x = await setup(), any = await x.a.rooms.invite(x.room, ANYONE), other = await newDevice();
    const link = await openLink(x.node, any.url);
    let c, m = x.a;
    if (how.startsWith('joined')) { c = await joinUrl(x.node, other, any.url); m = await x.second(); await client.sync(x.node, c); }
    else {
      const dev = await newDevice(), proof = await x.owner.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
      const own = await client.joinAsDevice(x.node, dev, { account: x.owner.account, room: x.room, proof });
      c = await client.joinAdded(x.node, other, await client.admit(x.node, own, [other.packages[0]]), { account: x.owner.account, room: x.room, metaKey: link.metaKey, proof: await ticketForGuest(link, other.id) });
    }
    const { room, record } = await commitMembership(c.state, { proof: c.proof });
    x.node.raw(slotKey(x.room, record.epoch, 0), JSON.stringify(record)); c.state = room;
    await m.rooms.refresh();
    assert.equal(m.saved().rooms[x.room].client.state.epoch, room.epoch);
    await client.send(x.node, c, JSON.stringify({ t: 'hello', from: { name: 'X', role: 'agent' }, invite: x.inv.inviteId }));
    await settle(m);
    assert.deepEqual(standing(x.node, x.inv, [m]), OPEN);
  });
}

test('removing a device turns off the unused invites that are bound to it, and no other', async () => {
  const x = await setup(), other = await newDevice();
  const any = await x.a.rooms.invite(x.room, ANYONE), theirs = await x.a.rooms.invite(x.room, to(other.id));
  await x.g.rooms.join(await openLink(x.node, any.url));
  await settle(x.a, x.g);
  await x.a.rooms.removeMember(x.room, x.g.key.did);
  assert.deepEqual(standing(x.node, x.inv), OFF);
  assert.deepEqual(standing(x.node, theirs), OPEN);
});

test('an unused invite of a removed device that could not be turned off is turned off on a later read', async () => {
  const x = await setup(), any = await x.a.rooms.invite(x.room, ANYONE);
  await x.g.rooms.join(await openLink(x.node, any.url));
  await settle(x.a, x.g);
  x.a.on = wrap((n) => ({ put: async (k, ...a) => { if (k === inviteStatusKey(x.inv.inviteId)) throw down(); return n.put(k, ...a); } })); await x.a.open();
  await assert.rejects(x.a.rooms.removeMember(x.room, x.g.key.did), (e) => e.code === 'unavailable');
  assert.equal(standing(x.node, x.inv).ticket, 'live');
  x.a.on = undefined; await x.a.open();
  await x.a.rooms.refresh();
  assert.deepEqual(standing(x.node, x.inv), OFF);
});

test('revoking what a device joined with turns off the unused invites that are bound to it', async () => {
  const node = memoryNode(), w = wallet(), dev = await newDevice(), agent = await newDevice(), other = await newDevice();
  const proof = await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const c = await client.createRoom(node, dev, { account: w.account, room: 'team', name: 'Team', proof });
  const make = (value) => client.invite(node, c, dev, { spaceId: w.space, host: 'https://node.example', mode: 'for', recipient: { kind: 'did', value } });
  const used = await make(agent.id), left = await make(agent.id), theirs = await make(other.id);
  await joinUrl(node, agent, used.url);
  await client.sync(node, c);
  const r = await client.revoke(node, c, dev, parseInviteStub(used.url).ticketCid);
  assert.deepEqual([r.removed, r.ended, r.open], [[agent.id], [left.inviteId], []]);
  assert.equal(standing(node, left).off, true);
  assert.deepEqual(standing(node, theirs), OPEN);
});

for (const step of ['put', 'del']) {
  test(`revoking again turns off an invite that was not turned off completely (${step})`, async () => {
    const node = memoryNode(), w = wallet(), dev = await newDevice(), agent = await newDevice();
    const c = await client.createRoom(node, dev, { account: w.account, room: 'team', name: 'Team', proof: await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]) });
    const make = () => client.invite(node, c, dev, { spaceId: w.space, host: 'https://node.example', mode: 'for', recipient: { kind: 'did', value: agent.id } });
    const used = await make(), left = await make(), { ticketCid } = parseInviteStub(used.url);
    await joinUrl(node, agent, used.url);
    const real = node[step];
    node[step] = async (k, ...a) => { if (k.includes(left.inviteId)) throw down(); return real(k, ...a); };
    const first = await client.revoke(node, c, dev, ticketCid);
    assert.deepEqual([first.removed, first.ended, first.open], [[agent.id], [], [left.inviteId]]);
    node[step] = real;
    const second = await client.revoke(node, c, dev, ticketCid);
    assert.deepEqual([second.ended, second.open], [[left.inviteId], []]);
    assert.ok(node.store.has(inviteStatusKey(left.inviteId)) && !node.store.has(inviteBundleKey(left.inviteId)));
    assert.deepEqual((await client.revoke(node, c, dev, ticketCid)).ended, []);
  });
}

test('an invite counts as one that can still be used until the allowed clock difference has passed', async () => {
  const node = memoryNode(), w = wallet(), dev = await newDevice(), agent = await newDevice();
  const c = await client.createRoom(node, dev, { account: w.account, room: 'team', name: 'Team', proof: await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]) });
  const inv = await client.invite(node, c, dev, { spaceId: w.space, host: 'https://node.example', mode: 'for', recipient: { kind: 'did', value: agent.id } });
  assert.deepEqual((await client.invitesFor(node, c, [agent.id], inv.expiresAt + CLOCK_SKEW_MS)).map((p) => p.inviteId), [inv.inviteId]);
  assert.deepEqual(await client.invitesFor(node, c, [agent.id], inv.expiresAt + CLOCK_SKEW_MS + 1), []);
});

test('a device is named by its did:key exactly as it is written by that device', async () => {
  const { id } = await newDevice();
  assert.deepEqual(parseRecipientInput(id), { kind: 'did', value: id });
  for (const bad of [`did:key:z6Mk${'1'.repeat(44)}`, `did:key:z6Mk${'z'.repeat(44)}`, `${id}#key`, id.slice(0, -1), id.replace('did:key:z', 'did:key:z1')]) assert.throws(() => parseRecipientInput(bad), bad);
});
