// What happens to an invite after it was used, and to one that nobody will use any more.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inviteBundleKey, parseInviteStub } from '../dist/mls/v2/bundle.js';
import { inviteStatusKey, parseRecipient } from '../dist/mls/v2/invite.js';
import * as client from '../dist/mls/v2/room.js';
import { MANAGER, joinUrl, memoryNode, newDevice, openLink, wallet } from './support-v2.mjs';
import { down, person, restart, settle, stopAfterPublishing, walletProof, wrap } from './support/rooms.mjs';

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
  const inv = await a.rooms.invite(room, { recipient: g.key.did });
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
  const x = await setup(), inv = await x.a.rooms.invite(x.room);
  await x.g.rooms.join(await openLink(x.node, inv.url));
  await settle(x.a, x.g);
  assert.deepEqual(standing(x.node, inv, [x.a]), OPEN);
  const h = await person(x.node, { name: 'H' });
  await h.rooms.join(await openLink(x.node, inv.url));
  await settle(x.a, x.g, h);
  await talk(x.room, x.a, x.g, h);
});

// ---------- a join that was cut short ----------
for (const kind of ['did', 'wallet']) {
  test(`a join that stops right after it was published is finished later (${kind}), and the invite then finishes too`, async () => {
    const x = await setup(), w = wallet();
    const inv = kind === 'did' ? x.inv : await x.a.rooms.invite(x.room, { recipient: w.account });
    const recipient = kind === 'did' ? undefined : await walletProof(w, inv.inviteId, x.room, x.g.key.did);
    stopAfterPublishing(x.g); await x.g.open();
    await assert.rejects(x.g.rooms.join(await openLink(x.node, inv.url), recipient ? { recipient } : {}), /disk full/);
    // The manager goes on meanwhile: the link closes, and the ticket it sends reaches nobody.
    await settle(x.a);
    assert.deepEqual(standing(x.node, inv, [x.a]), USED);
    await assert.rejects(openLink(x.node, inv.url), (e) => e.problem === 'inactive');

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
  await assert.rejects(x.g.rooms.join(invite), (e) => e.problem === 'inactive' || /revoked/.test(e.message));
  // Used by another device.
  const w = wallet(), inv = await x.a.rooms.invite(x.room, { recipient: w.account }), one = await person(x.node, { name: 'One' }), two = await openLink(x.node, inv.url);
  await one.rooms.join(two, { recipient: await walletProof(w, inv.inviteId, x.room, one.key.did) });
  await assert.rejects(x.g.rooms.join(two, { recipient: await walletProof(w, inv.inviteId, x.room, x.g.key.did) }), /already used/);
  assert.equal(x.g.saved().joining?.[inv.inviteId], undefined);
});

test('a wallet guest that lost its place comes back with its saved proof', async () => {
  const x = await setup(), w = wallet(), inv = await x.a.rooms.invite(x.room, { recipient: w.account });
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

// ---------- the account's own devices ----------
test('a one-person link that a device of the account opens is turned off, and a link for anyone stays on', async () => {
  const x = await setup();
  const b = await person(x.node, { owner: x.owner, name: 'B' }), c = await person(x.node, { owner: x.owner, name: 'C' });
  const mine = await x.a.rooms.invite(x.room, { recipient: b.key.did }), any = await x.a.rooms.invite(x.room);
  const anyLink = await openLink(x.node, any.url);
  await b.rooms.join(await openLink(x.node, mine.url));
  assert.deepEqual(standing(x.node, mine), OFF);
  await c.rooms.join(anyLink);
  await settle(x.a, b, c);
  assert.deepEqual(standing(x.node, any), OPEN);
  assert.deepEqual(standing(x.node, x.inv), OPEN);
  assert.deepEqual((await x.a.rooms.invites(x.room)).filter((i) => i.active).map((i) => i.inviteId).sort(), [any.inviteId, x.inv.inviteId].sort());
  await talk(x.room, x.a, b, c);
});

test('when the device that opened its own link cannot turn it off, another manager does', async () => {
  const x = await setup();
  const b = await person(x.node, { owner: x.owner, name: 'B', on: wrap((n) => ({ put: async (k, ...a) => { if (k.includes('/invites/')) throw down(); return n.put(k, ...a); }, del: async () => { throw down(); }, revokeDelegation: async () => { throw down(); } })) });
  const mine = await x.a.rooms.invite(x.room, { recipient: b.key.did });
  await b.rooms.join(await openLink(x.node, mine.url));
  await b.rooms.close();
  assert.equal(standing(x.node, mine).ticket, 'live');
  await x.a.rooms.refresh();
  assert.deepEqual(standing(x.node, mine), OFF);
});

test('only a device of the account can report a link as opened', async () => {
  const x = await setup(), any = await x.a.rooms.invite(x.room), other = await newDevice();
  const c = await joinUrl(x.node, other, any.url);
  await client.send(x.node, c, JSON.stringify({ t: 'hello', from: { name: 'X', role: 'agent' }, invite: x.inv.inviteId }));
  await settle(x.a);
  assert.deepEqual(standing(x.node, x.inv, [x.a]), OPEN);
});

test('removing a device turns off the unused invites that are bound to it, and no other', async () => {
  const x = await setup(), other = await newDevice();
  const any = await x.a.rooms.invite(x.room), theirs = await x.a.rooms.invite(x.room, { recipient: other.id });
  await x.g.rooms.join(await openLink(x.node, any.url));
  await settle(x.a, x.g);
  await x.a.rooms.removeMember(x.room, x.g.key.did);
  assert.deepEqual(standing(x.node, x.inv), OFF);
  assert.deepEqual(standing(x.node, theirs), OPEN);
});

test('an unused invite of a removed device that could not be turned off is turned off on a later read', async () => {
  const x = await setup(), any = await x.a.rooms.invite(x.room);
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
  const make = (value) => client.invite(node, c, dev, { spaceId: w.space, host: 'https://node.example', mode: 'person', recipient: { kind: 'did', value } });
  const used = await make(agent.id), left = await make(agent.id), theirs = await make(other.id);
  await joinUrl(node, agent, used.url);
  await client.sync(node, c);
  const r = await client.revoke(node, c, dev, parseInviteStub(used.url).ticketCid);
  assert.deepEqual([r.removed, r.ended, r.open], [[agent.id], [left.inviteId], []]);
  assert.equal(standing(node, left).off, true);
  assert.deepEqual(standing(node, theirs), OPEN);
});

test('a device is named by its did:key exactly as it is written by that device', async () => {
  const { id } = await newDevice();
  assert.deepEqual(parseRecipient(id), { kind: 'did', value: id });
  for (const bad of [`did:key:z6Mk${'1'.repeat(44)}`, `did:key:z6Mk${'z'.repeat(44)}`, `${id}#key`, id.slice(0, -1), id.replace('did:key:z', 'did:key:z1')]) assert.throws(() => parseRecipient(bad), bad);
});
