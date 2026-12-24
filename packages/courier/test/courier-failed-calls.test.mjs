// What a device learned in a call that failed is saved and shown, wherever the call stopped.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseInviteStub } from '../dist/mls/v2/bundle.js';
import * as client from '../dist/mls/v2/room.js';
import { memoryNode, newDevice, openLink, wallet } from './support-v2.mjs';
import { AGENT, ANYONE, down, person, settle, wrap } from './support/rooms.mjs';

const AWAY = wrap(() => Object.fromEntries(['get', 'list', 'create'].map((k) => [k, async () => { throw down(); }])));
/** An owner's device with a room and a guest in it, both up to date. `heard` is what the guest's app was told last. */
async function pair(o = {}) {
  const node = memoryNode(), owner = wallet(), a = await person(node, { owner, name: 'A' }), g = await person(node, { name: 'G' });
  const room = await a.rooms.createRoom('Team'), inv = await a.rooms.invite(room, ANYONE);
  await g.rooms.join(await openLink(node, inv.url));
  if (o.settled !== false) await settle(a, g);
  return { node, owner, a, g, room, inv };
}
/** What an app that listens to `p` was told last. */
function listen(p) {
  const l = { times: 0, last: undefined };
  p.rooms.subscribe((s) => { l.times++; l.last = s; });
  l.texts = () => l.last?.messages.map((m) => m.text) ?? [];
  return l;
}
const roomsOf = (s) => s.rooms.map((r) => r.id);

// ---------- messages read on the way ----------
for (const [what, calls] of [
  ['its own message is not taken', (n) => ({ create: async (k, ...a) => { if (k.includes('/msg/')) throw down(); return n.create(k, ...a); } })],
  ['the look at the room after its message fails', (n) => {
    let sent = false;
    return { create: async (...a) => { const r = await n.create(...a); sent = true; return r; }, get: async (k) => { if (sent && k.includes('/commits/')) throw down(); return n.get(k); } };
  }],
]) test(`a message that was read by a send is shown and saved when ${what}`, async () => {
  const x = await pair();
  await x.a.rooms.send(x.room, 'one');
  let failing = false;
  x.g.on = (n) => { const bad = wrap(calls)(n); return new Proxy(n, { get: (t, p) => (failing ? bad : t)[p] }); };
  await x.g.open();
  const app = listen(x.g);
  failing = true;
  await assert.rejects(x.g.rooms.send(x.room, 'mine'), (e) => e.code === 'unavailable');
  failing = false;
  assert.deepEqual(app.texts(), ['one']);
  const saved = x.g.saved();
  assert.deepEqual(saved.messages.map((m) => m.text), ['one']);
  assert.equal(saved.rooms[x.room].client.unread, undefined);
  await x.g.rooms.refresh();
  assert.deepEqual(app.texts().filter((t) => t === 'one'), ['one']);
  await x.g.open(); await x.g.rooms.refresh();
  assert.deepEqual(x.g.texts().filter((t) => t === 'one'), ['one']);
  await x.g.rooms.send(x.room, 'again'); await x.a.rooms.refresh();
  assert.ok(x.a.texts().includes('again'));
});

for (const at of [1, 2, 3, 4]) test(`a read with a newer ticket that stops at its message ${at} is saved, and the device goes on after it was opened again`, async () => {
  const x = await pair({ settled: false }), all = ['one', 'two', 'three', 'four'];
  // A ticket of its own waits for the guest, and the one it joined with has ended.
  await x.a.rooms.refresh();
  x.node.revoked.add(parseInviteStub(x.inv.url).ticketCid);
  const link = await openLink(x.node, (await x.a.rooms.invite(x.room, { mode: 'once' })).url);
  let opened = 0, reads = 0;
  x.g.on = (n) => (++opened !== 3 ? n : wrap((t) => ({
    list: async (p) => { if (reads === 0 && p.endsWith('/msg/')) for (const m of all) await x.a.rooms.send(x.room, m); return t.list(p); },
    get: async (k) => { if (k.includes('/msg/') && ++reads === at) throw down(); return t.get(k); },
  }))(n));
  await x.g.open();
  const app = listen(x.g);
  assert.equal((await x.g.rooms.join(link)).already, true);
  assert.equal(opened, 3); assert.equal(reads, at);
  assert.deepEqual(Object.keys(x.g.rooms.problems()), [x.room]);
  const told = app.times;
  x.g.on = undefined; await x.g.open();
  await x.g.rooms.refresh();
  assert.ok(told > 0);
  assert.deepEqual(x.g.rooms.problems(), {});
  assert.deepEqual(x.g.texts().filter((t) => all.includes(t)), all);
});

test('a device that stopped while it was sending goes on in a new process, and what it sends then arrives', async () => {
  const text = 'from the new process';
  for (const stop of ['before its message is stored', 'after its message is stored']) {
    const x = await pair();
    await x.a.rooms.send(x.room, 'one');
    const save = x.g.vault.save.bind(x.g.vault);
    x.g.on = wrap((n) => ({ create: async (...a) => {
      if (stop.startsWith('after')) await n.create(...a);
      x.g.vault.save = async () => { throw new Error('stopped'); };
      throw down();
    } }));
    await x.g.open();
    await assert.rejects(x.g.rooms.send(x.room, 'mine'), (e) => e.code === 'unavailable');
    x.g.vault.save = save;
    const state = { room: x.room, text, vault: x.g.vault.value, did: x.g.key.did, seed: [...x.g.key.seed], store: [...x.node.store], known: [...x.node.known], revoked: [...x.node.revoked] };
    const out = await new Promise((done, fail) => {
      const child = execFile(process.execPath, [fileURLToPath(new URL('./support/reopen.mjs', import.meta.url))], { maxBuffer: 1 << 26 }, (e, o) => (e ? fail(e) : done(JSON.parse(o))));
      child.stdin.end(JSON.stringify(state));
    });
    assert.deepEqual(out.problems, {});
    assert.deepEqual(out.texts.filter((t) => t === 'one'), ['one']);
    for (const [k, v] of out.store) if (!x.node.store.has(k)) x.node.store.set(k, v);
    await x.a.rooms.refresh();
    assert.deepEqual(x.a.texts().filter((t) => t !== 'one'), stop.startsWith('after') ? ['mine', text] : [text]);
    assert.deepEqual(x.a.rooms.problems(), {});
  }
});

// ---------- a removal learned on the way ----------
for (const [what, manager, act] of [
  ['a send', false, (x) => x.p.rooms.send(x.room, 'mine')],
  ['removing someone', true, (x) => x.p.rooms.removeMember(x.room, x.g.key.did)],
  ['turning an invite off', true, (x) => x.p.rooms.inviteOff(x.inv.inviteId)],
]) test(`a device that learns in ${what} that it was removed no longer shows the room`, async () => {
  const x = await pair();
  x.p = x.g;
  if (manager) { x.p = await person(x.node, { owner: x.owner, name: 'B', allRooms: true }); await x.p.rooms.refresh(); await settle(x.a, x.p); }
  // Removed by a device that leaves the approvals alone, so the node still answers.
  const dev = await newDevice(), proof = await x.owner.delegate(dev.id, [{ path: 'rooms/', abilities: AGENT }]);
  const c = await client.joinAsDevice(x.node, dev, { account: x.owner.account, room: x.room, proof });
  const remove = () => client.remove(x.node, c, [x.p.key.did]);
  await x.p.rooms.refresh();
  let removed = false;
  // A manager is removed right before its own change to the room is taken.
  if (manager) x.p.on = wrap((n) => ({ create: async (k, ...a) => { if (!removed && k.includes('/commits/')) { removed = true; await remove(); } return n.create(k, ...a); } }));
  else await remove();
  await x.p.open();
  const app = listen(x.p);
  assert.deepEqual(roomsOf(x.p.rooms.snapshot()), [x.room]);
  await assert.rejects(act(x), /no longer in the room|not an active member/);
  assert.deepEqual(roomsOf(x.p.rooms.snapshot()), []);
  assert.deepEqual(roomsOf(app.last), []);
  assert.equal(x.p.saved().rooms[x.room].removed, true);
  await x.p.open();
  assert.deepEqual(roomsOf(x.p.rooms.snapshot()), []);
});

/** The saved state says the device lost its place, as after a commit of its own it could not apply. */
async function loseplace(p, room) {
  await p.rooms.close();
  const s = p.saved(); s.rooms[room].client.behind = true; p.vault.value = JSON.stringify(s);
  await p.open();
}
test('a device that only lost its place is not taken for removed, and comes back', async () => {
  const x = await pair();
  await loseplace(x.g, x.room);
  x.g.on = wrap(() => ({ create: async () => { throw down(); } })); await x.g.open();
  await assert.rejects(x.g.rooms.send(x.room, 'mine'), (e) => e.code === 'unavailable');
  assert.deepEqual(roomsOf(x.g.rooms.snapshot()), [x.room]);
  const { removed, client: c } = x.g.saved().rooms[x.room];
  assert.deepEqual([removed, c.behind], [undefined, true]);
  x.g.on = undefined; await x.g.open();
  await settle(x.g, x.a);
  await x.g.rooms.send(x.room, 'back'); await x.a.rooms.refresh();
  assert.ok(x.a.texts().includes('back'));
});

// ---------- other calls that stop partway ----------
test('a room is shown when the first message after its join does not go out', async () => {
  const x = await pair(), h = await person(x.node, { name: 'H' });
  h.on = wrap((n) => ({ create: async (k, ...a) => { if (k.includes('/msg/')) throw down(); return n.create(k, ...a); } })); await h.open();
  const app = listen(h);
  await assert.rejects(h.rooms.join(await openLink(x.node, x.inv.url)), (e) => e.code === 'unavailable');
  assert.deepEqual(roomsOf(app.last), [x.room]);
});

test('a message that was read while an invite was turned off is shown when the node then goes away', async () => {
  const x = await pair(), other = await x.a.rooms.invite(x.room, ANYONE);
  await x.g.rooms.send(x.room, 'one');
  x.a.on = wrap((n) => ({ create: async (k, ...a) => { if (k.includes('/commits/')) throw down(); return n.create(k, ...a); } })); await x.a.open();
  const app = listen(x.a);
  await assert.rejects(x.a.rooms.inviteOff(other.inviteId), (e) => e.code === 'unavailable');
  assert.ok(app.texts().includes('one'));
  assert.ok(x.a.saved().messages.some((m) => m.text === 'one'));
});

test('a message that was read while an invite was turned off is shown', async () => {
  const x = await pair(), other = await x.a.rooms.invite(x.room, ANYONE), app = listen(x.a);
  await x.g.rooms.send(x.room, 'one');
  await x.a.rooms.inviteOff(other.inviteId);
  assert.ok(app.texts().includes('one'));
});

test('messages that wake an agent are still there to take when taking them could not be saved', async () => {
  const x = await pair();
  await x.a.rooms.send(x.room, 'one', [x.g.key.did]);
  await x.g.rooms.refresh();
  const save = x.g.vault.save.bind(x.g.vault);
  let failures = 0;
  x.g.vault.save = async (v) => { if (failures++ === 0) throw new Error('disk full'); return save(v); };
  await assert.rejects(x.g.rooms.takeWakes(), /disk full/);
  assert.deepEqual((await x.g.rooms.takeWakes()).map((m) => m.text), ['one']);
  assert.deepEqual(await x.g.rooms.takeWakes(), []);
});

test('an app that is told of a room that is read again no longer finds the earlier problem', async () => {
  const x = await pair(), link = await openLink(x.node, (await x.a.rooms.invite(x.room, { mode: 'once' })).url);
  let away = true;
  x.g.on = (n) => new Proxy(n, { get: (t, p) => (away ? AWAY(t) : t)[p] }); await x.g.open();
  await x.g.rooms.refresh();
  assert.deepEqual(Object.keys(x.g.rooms.problems()), [x.room]);
  away = false;
  await x.a.rooms.send(x.room, 'one');
  const seen = [];
  x.g.rooms.subscribe(() => seen.push(x.g.rooms.problems()));
  await x.g.rooms.join(link);
  assert.ok(seen.length > 0);
  for (const p of seen) assert.deepEqual(p, {});
});

// ---------- one read ----------
test('a device that lost its place and can read on from what it has does not join again', async () => {
  const x = await pair();
  await loseplace(x.g, x.room);
  // Someone else changes the room meanwhile.
  const h = await person(x.node, { name: 'H' });
  await h.rooms.join(await openLink(x.node, x.inv.url));
  const commits = () => x.node.writes.filter((k) => k.includes('/commits/')).length, before = commits();
  await x.g.rooms.refresh();
  assert.equal(commits(), before);
  assert.equal(x.g.saved().rooms[x.room].client.behind, undefined);
  assert.deepEqual(x.g.rooms.problems(), {});
  await x.g.rooms.send(x.room, 'still here'); await settle(x.a, h);
  for (const p of [x.a, h]) assert.ok(p.texts().includes('still here'));
});

test('a message that a listing names twice is read once', async () => {
  const x = await pair(), reads = [];
  await x.a.rooms.send(x.room, 'one');
  x.g.on = wrap((n) => ({ list: async (p) => (await n.list(p)).flatMap((k) => [k, k]), get: async (k) => { if (k.includes('/msg/')) reads.push(k); return n.get(k); } })); await x.g.open();
  await x.g.rooms.refresh();
  assert.ok(reads.length > 0);
  assert.equal(new Set(reads).size, reads.length);
  assert.deepEqual(x.g.texts(), ['one']);
});
