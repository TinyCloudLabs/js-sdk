// A device reads its rooms and the node stops answering partway: what it had opened by then is not lost.
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryNode, openLink, wallet } from './support-v2.mjs';
import { messageKey } from '../dist/mls/v2/room.js';
import { ANYONE, down, person, restart, settle, wrap } from './support/rooms.mjs';

const ALL = ['one', 'two', 'three', 'four'];
const AWAY = wrap(() => Object.fromEntries(['get', 'list', 'create'].map((k) => [k, async () => { throw down(); }])));
/**
 * What waits for a guest: messages in two epochs, with a ticket of its own and the join of another device between them.
 * Every read of a commit or a message under `counted` goes by `read`, which says whether it gets an answer.
 */
async function waiting() {
  const node = memoryNode(), a = await person(node, { owner: wallet(), name: 'A' }), g = await person(node, { name: 'G' }), h = await person(node, { name: 'H' });
  const room = await a.rooms.createRoom('Team'), link = await openLink(node, (await a.rooms.invite(room, ANYONE)).url), other = await openLink(node, (await a.rooms.invite(room, { mode: 'once' })).url);
  await g.rooms.join(link);
  const first = g.saved().rooms[room].client.proof, read = { step: 0, fails: () => false };
  await a.rooms.send(room, 'one'); await a.rooms.send(room, 'two');
  await h.rooms.join(link);
  // This hands the guest its ticket.
  await a.rooms.refresh();
  await a.rooms.send(room, 'three'); await a.rooms.send(room, 'four');
  const counted = wrap((n) => ({ get: async (k) => { if (k.includes('/streams/') && read.fails(++read.step)) throw down(); return n.get(k); } }));
  return { a, g, room, other, first, read, counted };
}
for (const again of ['the same device', 'the device after it was opened again']) for (const [what, on, act] of [
  ['a read of its rooms', (x) => x.counted, (x) => x.g.rooms.refresh()],
  ['a message it sends', (x) => x.counted, (x) => x.g.rooms.send(x.room, 'mine')],
  // The room's own connection does not answer at first, and the one of the invite stops partway.
  ['another invite it opens', (x) => { let opened = 0; return (n) => (opened++ ? x.counted : AWAY)(n); }, async (x) => x.g.rooms.join(x.other)],
]) {
  if (again === 'the same device' && what !== 'a read of its rooms') continue;
  test(`every message arrives once when ${what} stops at any point, for ${again}`, async () => {
    let failed = true, points = 0;
    for (let at = 1; failed; at++) {
      const x = await waiting();
      x.g.on = on(x); await x.g.open();
      failed = false; x.read.fails = (n) => n >= at && (failed = true);
      await act(x).catch((e) => assert.equal(e.code, 'unavailable'));
      if (!failed) break;
      points++;
      x.read.fails = () => false; x.g.on = undefined;
      if (again !== 'the same device') await x.g.open();
      await x.g.rooms.refresh();
      assert.deepEqual(x.g.rooms.problems(), {});
      const got = () => x.g.texts().filter((t) => ALL.includes(t));
      assert.deepEqual(got(), ALL, `stopped at ${at}`);
      assert.notDeepEqual(x.g.saved().rooms[x.room].client.proof, x.first, 'its own ticket arrived');
      await x.g.rooms.send(x.room, 'back'); await x.a.rooms.refresh();
      assert.ok(x.a.texts().includes('back'));
      await x.g.open();
      assert.deepEqual(got(), ALL);
    }
    assert.ok(points >= 8, `only ${points} points`);
  });
}

/** A guest with messages waiting for it, which gets no answer for the message whose key `lost` takes. */
async function oneLost(texts, lost) {
  const node = memoryNode(), a = await person(node, { owner: wallet(), name: 'A' }), g = await person(node, { name: 'G' });
  const room = await a.rooms.createRoom('Team');
  await g.rooms.join(await openLink(node, (await a.rooms.invite(room, ANYONE)).url));
  await settle(a, g);
  for (const t of texts) await a.rooms.send(room, t);
  let failed = false;
  g.on = wrap((n) => ({ get: async (k) => { if (!failed && k.includes('/msg/') && lost(k)) { failed = true; throw down(); } return n.get(k); } }));
  return { node, a, g, room, failed: () => failed };
}

test('the message whose read failed and the one before it both arrive with the next read', async () => {
  let reads = 0;
  const x = await oneLost(['one', 'two'], () => ++reads === 2);
  await x.g.open();
  await x.g.rooms.refresh();
  assert.deepEqual(Object.keys(x.g.rooms.problems()), [x.room]);
  await x.g.rooms.refresh();
  assert.deepEqual(x.g.rooms.problems(), {});
  assert.deepEqual(x.g.texts(), ['one', 'two']);
});

test('a guest that takes its place again keeps what a read opened before it failed', async () => {
  const x = await oneLost(['one', 'two'], (k) => k.includes('/msg/z/'));
  await x.g.rooms.close();
  const s = x.g.saved(), { client } = s.rooms[x.room];
  client.behind = true; x.g.vault.value = JSON.stringify(s);
  // Not a message that anyone can open, and the last one that is read.
  x.node.raw(messageKey(x.room, 'z', client.state.epoch, 0), 'x');
  await x.g.open();
  await x.g.rooms.refresh();
  assert.ok(x.failed());
  await x.g.rooms.send(x.room, 'mine');
  await settle(x.g, x.a);
  assert.deepEqual(x.g.texts().filter((t) => t !== 'mine'), ['one', 'two']);
  assert.ok(x.a.texts().includes('mine'));
});

test('what a send read on the way is there after the device stopped before the message was out', async () => {
  const x = await oneLost(['one'], () => false);
  x.g.on = wrap(() => ({ create: async () => { x.g.vault.fail = true; throw down(); } })); await x.g.open();
  await assert.rejects(x.g.rooms.send(x.room, 'mine'), (e) => e.code === 'unavailable');
  await restart(x.g);
  await x.g.rooms.refresh();
  assert.deepEqual(x.g.texts(), ['one']);
});
