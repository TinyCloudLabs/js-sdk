// A signed invite names the server of its room, and a join that is not finished belongs to that server.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildInviteLink, bundleOf, inviteBundleKey, parseInviteStub, sealInviteBundle, stubOf } from '../dist/mls/v2/bundle.js';
import { invitePolicyKey, inviteStatusKey } from '../dist/mls/v2/invite.js';
import { memoryNode, openLink, wallet } from './support-v2.mjs';
import { cliRooms, EMAIL } from './support/cli.mjs';
import { ANYONE, copyOf, down, HOST, keptJoin, person, settle, to, walletProof, wrap } from './support/rooms.mjs';

const OTHER = 'https://other.example';
const noWrites = wrap(() => ({ create: async () => { throw down(); } }));
const AWAY = wrap(() => Object.fromEntries(['get', 'list', 'create', 'put', 'del'].map((k) => [k, async () => { throw down(); }])));
const joinsAt = (saved) => Object.values(saved.joining ?? {}).map((j) => j.invite.host).sort();
/** An owner's device with a room, a guest device, and an invite for a wallet or for whoever is first. */
async function setup(kind = 'wallet') {
  const node = memoryNode(), a = await person(node, { owner: wallet(), name: 'A' }), g = await person(node, { name: 'G' });
  const room = await a.rooms.createRoom('Team'), w = wallet();
  const inv = await a.rooms.invite(room, kind === 'wallet' ? to(w.account) : { mode: 'once' }), link = await openLink(node, inv.url);
  const opts = kind === 'wallet' ? { recipient: await walletProof(w, inv.inviteId, room, g.key.did) } : {};
  return { node, a, g, room, inv, link, opts, other: { ...link, host: OTHER }, kept: () => keptJoin(g.saved(), inv.inviteId) };
}
/** Both read what the other writes, and the room holds just these two. */
async function talk(x) {
  await settle(x.a, x.g);
  await x.a.rooms.send(x.room, 'from a'); await x.g.rooms.send(x.room, 'from g'); await settle(x.a, x.g);
  assert.ok(x.g.texts().includes('from a') && x.a.texts().includes('from g'));
  assert.equal(x.a.rooms.snapshot().rooms[0].members.length, 2);
  assert.equal(x.g.saved().rooms[x.room].host, HOST);
}

test('a signed invite names its server, however its host was written', async () => {
  for (const host of [HOST, `${HOST}/`, 'https://NODE.example', 'HTTPS://node.example:443/', `${HOST}/some/path`]) {
    const node = memoryNode(), a = await person(node, { owner: wallet(), name: 'A', host }), g = await person(node, { name: 'G' });
    const room = await a.rooms.createRoom('Team'), inv = await a.rooms.invite(room, { mode: 'once' });
    assert.equal(JSON.parse(await node.get(invitePolicyKey(inv.inviteId))).host, HOST, host);
    const link = await openLink(node, inv.url);
    assert.equal(link.host, HOST);
    for (const written of [host, HOST]) assert.equal((await g.rooms.checkInvite({ ...link, host: written })).mode, 'once');
    assert.equal((await g.rooms.join({ ...link, host })).already, false);
    await settle(a, g); await g.rooms.send(room, 'from g'); await a.rooms.refresh();
    assert.deepEqual(a.texts(), ['from g']);
  }
});

test('an invite is taken only for the server its policy names', async () => {
  for (const kind of ['wallet', 'once']) {
    const x = await setup(kind), other = copyOf(x.node), writes = other.writes.length;
    x.g.servers[OTHER] = other;
    await assert.rejects(x.g.rooms.checkInvite(x.other), (e) => e.problem === 'damaged');
    await assert.rejects(x.g.rooms.join(x.other, x.opts), (e) => e.problem === 'damaged');
    assert.deepEqual([other.writes.length, x.g.saved().joining, x.g.rooms.snapshot().rooms], [writes, undefined, []]);
    assert.equal((await x.g.rooms.join(x.link, x.opts)).already, false);
    await talk(x);
  }
});

for (const kind of ['wallet', 'once']) for (const [what, make] of [
  ['has a copy of the room', (x) => copyOf(x.node)],
  ['says the invite is off', (x) => { const n = copyOf(x.node); n.store.set(inviteStatusKey(x.inv.inviteId), JSON.stringify({ v: 1, status: 'off', at: 1 })); return n; }],
  ['has nothing', () => memoryNode()],
  ['is away', (x) => AWAY(copyOf(x.node))],
]) test(`a join that was cut short is not touched by a link for another server that ${what} (${kind})`, async () => {
  const x = await setup(kind);
  x.g.on = noWrites; await x.g.open();
  await assert.rejects(x.g.rooms.join(x.link, x.opts), (e) => e.code === 'unavailable');
  const before = x.kept(), other = make(x), stored = other.store.size;
  assert.equal(!!before.recipient?.evidence, kind === 'wallet');
  x.g.servers[OTHER] = other;
  for (const via of ['checkInvite', 'join']) {
    await assert.rejects(x.g.rooms[via](x.other));
    assert.deepEqual(Object.values(x.g.saved().joining).find((j) => j.invite.host === HOST), before, via);
  }
  // Nothing was written there, and the other join, if it is kept, has no proof.
  assert.equal(other.store.size, stored);
  for (const j of Object.values(x.g.saved().joining)) if (j.invite.host !== HOST) assert.equal(j.recipient, undefined);
  x.g.on = undefined; await x.g.open();
  const saved = await x.g.rooms.savedInvite(parseInviteStub(x.inv.url));
  assert.deepEqual([saved.state, saved.invite.host, saved.recipient?.ready], ['joining', HOST, kind === 'wallet' ? true : undefined]);
  // It is finished without another signature.
  assert.equal((await x.g.rooms.join(saved.invite)).already, false);
  await talk(x);
});

test('a link for another server that was opened first does not stand in for the invite', async () => {
  const x = await setup();
  x.g.servers[OTHER] = AWAY(copyOf(x.node));
  await assert.rejects(x.g.rooms.join(x.other, x.opts), (e) => e.code === 'unavailable');
  assert.deepEqual(joinsAt(x.g.saved()), [OTHER]);
  const stub = parseInviteStub(x.inv.url);
  assert.equal(await x.g.rooms.savedInvite(stub), undefined);
  assert.equal((await x.g.rooms.savedInvite({ ...stub, host: OTHER })).invite.host, OTHER);
  // An id does not say whose invite it is, or where.
  assert.equal(await x.g.rooms.savedInvite(x.inv.inviteId).catch(() => undefined), undefined);
  // The proof given for that link is not used for this one.
  await assert.rejects(x.g.rooms.join(x.link), /proof/);
  x.g.on = noWrites; await x.g.open();
  await assert.rejects(x.g.rooms.join(x.link, x.opts), (e) => e.code === 'unavailable');
  assert.deepEqual(joinsAt(x.g.saved()), [HOST, OTHER]);
  x.g.on = undefined; await x.g.open();
  assert.equal((await x.g.rooms.savedInvite(stub)).invite.host, HOST);
  assert.equal((await x.g.rooms.join(x.link)).already, false);
  await talk(x);
  assert.equal((await x.g.rooms.savedInvite(stub)).state, 'joined');
});

test('an invite of another account with the same id is a join of its own', async () => {
  const x = await setup(), w = wallet();
  x.g.on = noWrites; await x.g.open();
  await assert.rejects(x.g.rooms.join(x.link, x.opts), (e) => e.code === 'unavailable');
  const before = x.kept();
  for (const change of [{ account: w.account }, { spaceId: w.space }, { account: w.account, spaceId: w.space }]) {
    await assert.rejects(x.g.rooms.join({ ...x.link, ...change }));
    assert.deepEqual(Object.values(x.g.saved().joining).find((j) => j.invite.account === x.link.account && j.invite.spaceId === x.link.spaceId), before);
  }
  assert.equal(await x.g.rooms.savedInvite({ ...parseInviteStub(x.inv.url), account: w.account }), undefined);
  x.g.on = undefined; await x.g.open();
  assert.equal((await x.g.rooms.join(x.link)).already, false);
  await talk(x);
});

// ---------- a server with two names ----------
const NODE = 'https://node.tinycloud.xyz', TEE = 'https://tee.node.tinycloud.xyz';
/** A guest that joined a room under the server's `first` name, and a manager that makes its next invite under the `second`. */
async function twoNames(first, second) {
  const node = memoryNode(), owner = wallet(), a = await person(node, { owner, name: 'A', host: first }), b = await person(node, { owner, name: 'B', host: second, allRooms: true }), g = await person(node, { name: 'G' });
  const room = await a.rooms.createRoom('Team');
  await g.rooms.join(await openLink(node, (await a.rooms.invite(room, ANYONE)).url));
  await settle(a, b, g);
  const again = async () => { await settle(a, b); return openLink(node, (await b.rooms.invite(room, ANYONE)).url); };
  const talk = async () => {
    await settle(a, b, g);
    await b.rooms.send(room, 'from b'); await g.rooms.send(room, 'from g'); await settle(a, b, g);
    assert.ok(g.texts().includes('from b') && b.texts().includes('from g'));
    assert.deepEqual(g.rooms.problems(), {});
  };
  return { a, b, g, room, again, talk, host: () => g.saved().rooms[room].host, remove: () => a.rooms.removeMember(room, g.key.did) };
}
for (const [first, second] of [[NODE, TEE], [TEE, NODE]]) {
  test(`a guest that was removed joins again with an invite made under the other name of its server (${second})`, async () => {
    const x = await twoNames(first, second);
    await x.remove();
    const link = await x.again();
    assert.equal(link.host, second);
    assert.equal((await x.g.rooms.join(link)).already, false);
    assert.equal(x.host(), second);
    await x.talk();
  });
  test(`a guest that is still in the room keeps the name it joined with (${first})`, async () => {
    const x = await twoNames(first, second);
    assert.equal((await x.g.rooms.join(await x.again())).already, true);
    assert.equal(x.host(), first);
    await x.talk();
  });
}
for (const like of ['https://node.tinycloud.xyz.example', 'https://node2.tinycloud.xyz', 'https://node.tinycloud.xyz:8443', 'http://node.tinycloud.xyz']) {
  test(`a server with a similar name is another server (${like})`, async () => {
    for (const [first, second] of [[NODE, like], [like, NODE], [TEE, like]]) {
      const x = await twoNames(NODE, NODE);
      const link = await x.again();
      await x.remove();
      // The room of the guest is saved under `first`, and the link names `second`.
      await x.g.rooms.close();
      const s = x.g.saved(); s.rooms[x.room].host = first; x.g.vault.value = JSON.stringify(s);
      await x.g.open();
      await assert.rejects(x.g.rooms.join({ ...link, host: second }), (e) => e.code === 'refused');
      const { host, removed } = x.g.saved().rooms[x.room];
      assert.deepEqual([host, removed], [first, undefined]);
    }
  });
}

// ---------- the command ----------
for (const who of ['anyone', 'email']) for (const first of ['the other link', 'the invite']) for (const other of ['is away', 'takes nothing', 'answers']) {
  test(`courier join finishes with the invite's own server (${who}, ${first} is opened first, and the other server ${other})`, async (t) => {
    const x = await cliRooms(t), inv = await x.invite(who === 'email' ? EMAIL : undefined), link = await openLink(x.node, inv.url), moved = { ...link, host: OTHER };
    if (who === 'email') { await x.join(inv.url, 'g'); await x.credential('g'); }
    const there = copyOf(x.node);
    there.store.set(inviteBundleKey(inv.inviteId), await sealInviteBundle(stubOf(moved), bundleOf(moved)));
    x.servers[OTHER] = there;
    const stored = there.store.size, url = buildInviteLink(moved);
    let cut = first === 'the invite';
    x.replace((n, scope) => (scope.host === OTHER ? ({ 'is away': AWAY, 'takes nothing': noWrites }[other]?.(n) ?? n) : cut ? noWrites(n) : n));
    const open = async (u) => { const r = await x.join(u, 'g'); return [r.code, r.hosts, r.err]; };
    if (cut) {
      const [code, hosts] = await open(inv.url);
      assert.notEqual(code, 0); assert.deepEqual(hosts, [HOST]);
    }
    const [code, hosts, err] = await open(url);
    assert.notEqual(code, 0); assert.deepEqual(hosts, [OTHER]);
    assert.match(err, other === 'is away' ? /unavailable/ : /damaged/);
    cut = false;
    const [last, asked, said] = await open(inv.url);
    assert.deepEqual([last, asked], [0, [HOST]], said);
    assert.equal(x.file('g', 'rooms.json').rooms[x.room].host, HOST);
    assert.equal(await x.joined(), 2);
    assert.equal(there.store.size, stored);
  });
}
