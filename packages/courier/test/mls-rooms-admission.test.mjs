// Concurrent admission and membership changes in Courier v2 (commit slots 0..15 + External Commits).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mls, parseInviteUrl, joinInviteAsync } from '../dist/index.js';
import { commitSlotKey } from '../dist/mls/commits.js';
import { guestName, guestRole } from '../dist/mls/invites.js';
import { claim, cliAgent, members, owner, roomWithLink, texts } from './support/rooms.mjs';

test('an offline External Commit join succeeds while nobody is online and owner sees it later', async (t) => {
  const { sim, ws } = await owner(t);
  const room = await ws.createRoom('Support');
  const inv = await ws.createInvite(room, { role: 'human' });
  const g = await claim(sim, inv.url, { name: 'Gail' });
  assert.equal(g.result.status, 'admitted');
  await ws.refresh();
  assert.ok(members(ws, room).includes(g.dev.id));
  await ws.send(room, 'welcome gail', []);
  assert.ok(texts(ws, room).includes('welcome gail'));
});

test('the owner and a joining guest converge cleanly when committing concurrently', async (t) => {
  const { sim, ctx, ws, bots: [bot], room, inv } = await roomWithLink(t);
  const late = await cliAgent(t, sim, ctx, ws, 'Late');
  await Promise.all([
    claim(sim, inv.url, { name: 'Guest1' }),
    ws.setMembers(room, [...members(ws, room).filter((m) => m !== ws.snapshot().me), late.id]),
  ]);
  for (let i = 0; i < 3; i++) {
    await ws.refresh();
    assert.equal((await bot.run('list')).code, 0);
    assert.equal((await late.run('list')).code, 0);
  }
  assert.ok(members(ws, room).includes(late.id));
  assert.ok(members(ws, room).length >= 4, 'owner + bot + late + guest all converged');
  await ws.send(room, 'after both changes', []);
  for (const b of [bot, late]) {
    const r = await b.run('read', room);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.match(r.out.join('\n'), /after both changes/);
  }
});

test('an External Commit skips corrupt garbage commit slots and wins the next slot', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const room = await ws.createRoom('Resilience');
  const inv = await ws.createInvite(room, { role: 'human' });
  // Pre-seed epoch 1 slot 0 with garbage JSON.
  await ctx.kv.put(commitSlotKey(room, 1, 0), JSON.stringify({ garbage: true }), { ifNoneMatch: '*' });
  const link = parseInviteUrl(inv.url);
  const dev = await mls.device(2);
  const joined = await joinInviteAsync({
    url: inv.url,
    guestDevice: dev,
    guestSession: dev.id,
    name: 'ResilientGuest',
    role: 'human',
    inviteAccess: { kv: sim.kvFor(link.spaceId) },
  });
  assert.equal(joined.status, 'admitted');
  assert.equal(joined.commitEpoch, 1);
  assert.equal(joined.commitSlot, 1);
  await ws.refresh();
  assert.ok(members(ws, room).includes(dev.id));
});

test('guest names stay distinct from room members and the link decides whether guests are listed as agents', () => {
  assert.equal(guestName('Owner', ['Ann']), 'Owner (guest)');
  assert.equal(guestName('Ann', ['ann']), 'Ann (guest)');
  assert.equal(guestName('Ben', ['Ann']), 'Ben');
  assert.equal(guestRole({ role: 'agent' }, 'human'), 'agent');
  assert.equal(guestRole({}, 'agent'), 'agent');
  assert.equal(guestRole({}, 'human'), 'human');
});

test('a room agent keeps reading and posting while guests join offline', async (t) => {
  const { sim, ws, bots: [bot], room, inv } = await roomWithLink(t);
  for (let i = 0; i < 3; i++) {
    const g = await claim(sim, inv.url, { name: `Guest${i}` });
    assert.equal(g.result.status, 'admitted');
  }
  await ws.refresh();
  assert.equal(members(ws, room).length, 5);
  await ws.send(room, 'still working', []);
  const r = await bot.run('read', room);
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.match(r.out.join('\n'), /still working/);
  assert.equal((await bot.say(room, 'bot reply')).code, 0);
  await ws.refresh();
  assert.ok(texts(ws, room).includes('bot reply'));
});

test('room members sets the agents and keeps the people who joined by link', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const bot1 = await cliAgent(t, sim, ctx, ws, 'Bot1');
  const bot2 = await cliAgent(t, sim, ctx, ws, 'Bot2');
  const room = await ws.createRoom('Team');
  const inv = await ws.createInvite(room, { role: 'human' });
  const g = await claim(sim, inv.url, { name: 'HumanGuest', role: 'human' });
  await ws.refresh();
  assert.ok(members(ws, room).includes(g.dev.id));
  await ws.setAgents(room, [bot1.id]);
  assert.ok(members(ws, room).includes(bot1.id));
  assert.ok(!members(ws, room).includes(bot2.id));
  assert.ok(members(ws, room).includes(g.dev.id), 'human guest kept by setAgents');
});
