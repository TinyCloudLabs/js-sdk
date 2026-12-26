// What the person who made an invite sees of it: its private name, its state, and how a new version starts.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { parseInviteStub } from '../dist/mls/v2/bundle.js';
import { VAULT_FORMAT } from '../dist/mls/v2/cutover.js';
import { metaKeyPath } from '../dist/mls/v2/meta.js';
import { joinRooms, memoryNode, wallet } from './support-v2.mjs';
import { ANYONE, person, restart, settle, to } from './support/rooms.mjs';

const DAY = 86_400_000, LABEL = '@alice-of-the-label';
/** `memoryNode` with a list of everything that was sent to it. */
function listening() {
  const node = memoryNode(), sent = [];
  return { sent, node: new Proxy(node, { get: (t, p) => typeof t[p] !== 'function' ? t[p] : (...a) => { sent.push(JSON.stringify([p, ...a.map((x) => x instanceof Uint8Array ? Buffer.from(x).toString() : x)])); return t[p](...a); } }) };
}
const states = async (p) => Object.fromEntries((await p.rooms.invites()).map((i) => [i.inviteId, i.state]));

test('the name an invite was given stays on the device that made it, also after the invite is turned off', async () => {
  const { node, sent } = listening(), owner = wallet();
  const a = await person(node, { owner, name: 'A' }), b = await person(node, { owner, name: 'B', allRooms: true });
  const room = await a.rooms.createRoom('Team');
  const inv = await a.rooms.invite(room, to('x:123', LABEL));
  assert.deepEqual([inv.recipient, inv.label], [{ kind: 'x', value: '123' }, LABEL]);
  assert.equal((await a.rooms.invites())[0].label, LABEL);
  await a.rooms.inviteOff(inv.inviteId);
  await restart(a);
  await settle(a, b);
  const [mine] = await a.rooms.invites();
  assert.deepEqual([mine.label, mine.state, mine.recipient], [LABEL, 'off', { kind: 'x', value: '123' }]);
  // Another device of the same account sees who the invite is for, and no name.
  const [theirs] = await b.rooms.invites();
  assert.deepEqual([theirs.inviteId, theirs.state, theirs.recipient, theirs.label], [inv.inviteId, 'off', { kind: 'x', value: '123' }, undefined]);
  for (const text of [...sent, JSON.stringify([...node.store]), inv.url, b.vault.value]) assert.ok(!text.includes(LABEL));
});

test('a name that cannot be saved here makes no invite', async () => {
  const node = memoryNode(), a = await person(node, { owner: wallet(), name: 'A' });
  const room = await a.rooms.createRoom('Team');
  a.vault.fail = true;
  await assert.rejects(a.rooms.invite(room, to('x:123', LABEL)));
  a.vault.fail = false;
  const left = await a.rooms.invites();
  assert.ok(left.every((i) => i.state === 'off' && i.label === undefined));
});

test('every device of the account lists each invite as active, used, turned off or expired', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => mock.timers.reset());
  const node = memoryNode(), owner = wallet();
  const a = await person(node, { owner, name: 'A' }), b = await person(node, { owner, name: 'B', allRooms: true });
  const room = await a.rooms.createRoom('Team'), guest = await person(node, { name: 'G' }), other = await person(node, { name: 'H' });
  await settle(b);
  const open = await a.rooms.invite(room, ANYONE), once = await a.rooms.invite(room, { mode: 'once' });
  const off = await a.rooms.invite(room, ANYONE), waiting = await a.rooms.invite(room, { mode: 'once' });
  await joinRooms(node, guest.rooms, once.url);
  await joinRooms(node, other.rooms, open.url);
  await a.rooms.inviteOff(off.inviteId);
  await settle(a, b, guest, other);
  const now = { [open.inviteId]: 'active', [once.inviteId]: 'used', [off.inviteId]: 'off', [waiting.inviteId]: 'active' };
  assert.deepEqual([await states(a), await states(b)], [now, now]);
  const counts = Object.fromEntries((await b.rooms.invites()).map((i) => [i.inviteId, i.joined]));
  assert.deepEqual([counts[open.inviteId], counts[once.inviteId], counts[off.inviteId]], [1, 1, 0]);
  mock.timers.tick(DAY + 1);
  assert.equal((await states(a))[waiting.inviteId], 'expired');
  assert.equal((await states(a))[once.inviteId], 'used');
});

test('an invite is saved with the room, and never on this device beyond its name', async () => {
  const node = memoryNode(), a = await person(node, { owner: wallet(), name: 'A' });
  const room = await a.rooms.createRoom('Team');
  const inv = await a.rooms.invite(room, to('x:123', LABEL)), link = parseInviteStub(inv.url);
  assert.deepEqual(a.saved().inviteLabels, { [inv.inviteId]: LABEL });
  assert.ok(!a.vault.value.includes(inv.url) && !a.vault.value.includes(link.ticketCid));
});

test('the rooms of an earlier version are not carried over: the device stays the same and says so once', async () => {
  for (const v of [5, 6]) {
    const node = memoryNode(), owner = wallet(), a = await person(node, { owner, name: 'A' });
    await a.rooms.createRoom('Launch');
    a.vault.value = JSON.stringify({ ...a.saved(), v });
    const before = a.vault.value;
    await a.open();
    assert.equal(a.vault.value, before, 'opening writes nothing');
    assert.equal(a.rooms.device, a.key.did);
    assert.deepEqual(a.rooms.snapshot().rooms, []);
    const said = await a.rooms.takeNotices();
    assert.equal(said.length, 1);
    assert.match(said[0], /"Launch" was made with an older version/);
    assert.equal(a.saved().v, VAULT_FORMAT);
    await a.open();
    assert.deepEqual(await a.rooms.takeNotices(), []);
    await a.rooms.createRoom('New');
    assert.deepEqual(a.rooms.snapshot().rooms.map((r) => r.name), ['New']);
  }
});

test('a device that lists every room of its account leaves out rooms of an earlier version', async () => {
  const node = memoryNode(), owner = wallet(), a = await person(node, { owner, name: 'A' });
  const old = await a.rooms.createRoom('Launch'), now = await a.rooms.createRoom('Now');
  const key = metaKeyPath(old);
  node.store.set(key, JSON.stringify({ ...JSON.parse(node.store.get(key)), v: 2 }));
  const b = await person(node, { owner, name: 'B', allRooms: true });
  await settle(b);
  assert.deepEqual(b.rooms.snapshot().rooms.map((r) => r.id), [now]);
  assert.deepEqual(b.rooms.problems(), {});
});
