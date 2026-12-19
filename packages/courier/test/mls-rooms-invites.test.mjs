// v2 rooms and invite links end to end: owner workspace, CLI agents, and offline External Commit joins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newSessionKey } from '../dist/mls/agent-grant.js';
import { main as runAgentCli } from '../dist/mls/agent.js';
import {
  agentWorkspace,
  ownerWorkspace,
  mls,
  joinInviteAsync,
  parseInviteUrl,
  walletProofMessage,
  INVITE_LIFETIME_MS,
} from '../dist/index.js';
import { HOST, makeEthWallet, memoryVault, multiHostSim } from './support/multi-host-sim.mjs';
import { claim, cli, cliAgent, keys, members, owner } from './support/rooms.mjs';

const INVITES = 'xyz.tinycloud.courier/invites/';

const walletProof = async (wallet, link, dev, key) => {
  const message = walletProofMessage({ inviteId: link.inviteId, room: link.room, guest: dev.id, session: key.did, wallet: wallet.did });
  return { kind: 'wallet', identifier: wallet.did, message, sig: await wallet.signPersonalMessage(message) };
};

test('a room is created with a name only and holds the owner and the active agents', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const alone = await ws.createRoom('Plans');
  assert.deepEqual(ws.snapshot().rooms.find((r) => r.id === alone), { id: alone, name: 'Plans', members: [ws.snapshot().me] });
  const bot = await cliAgent(t, sim, ctx, ws);
  const room = await ws.createRoom('Launch');
  const r = ws.snapshot().rooms.find((x) => x.id === room);
  assert.deepEqual(Object.keys(r).sort(), ['id', 'members', 'name']);
  assert.equal(r.name, 'Launch');
  assert.deepEqual(r.members, [ws.snapshot().me, bot.id]);
  const listed = await bot.run('room', 'list');
  assert.equal(listed.code, 0, listed.err.join('\n'));
  assert.ok(listed.out.map((l) => JSON.parse(l)).some((x) => x.id === room && x.name === 'Launch'));
  await ws.renameRoom(room, 'Launch day');
  assert.equal(ws.snapshot().rooms.find((x) => x.id === room).name, 'Launch day');
  await assert.rejects(ws.createRoom(''), /room name/);
});

test('one anyone link admits multiple guests offline via MLS External Commits with nobody online', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const room = await ws.createRoom('Open house');
  const inv = await ws.createInvite(room);
  assert.equal(inv.mode, 'anyone');
  assert.match(inv.url, /^https:\/\/courier\.tinycloud\.xyz\/c\/[A-Za-z0-9_-]+#/);
  const expires = Date.parse(inv.expiresAt);
  assert.ok(Math.abs(expires - (Date.now() + INVITE_LIFETIME_MS)) < 60_000, 'one fixed lifetime');

  // Owner closes before any guest arrives: joins STILL complete immediately!
  ws.close();
  const a = await claim(sim, inv.url, { name: 'Ann' });
  const b = await claim(sim, inv.url, { name: 'Ben' });
  assert.equal(a.result.status, 'admitted');
  assert.equal(a.result.mode, 'external-commit');
  assert.equal(b.result.status, 'admitted');
  assert.equal(b.result.mode, 'external-commit');
  assert.notEqual(a.dev.id, b.dev.id);
  assert.ok(b.result.group.members.includes(a.dev.id), 'chained offline join includes earlier guest');

  // A third guest can still use the same reusable link.
  const c = await claim(sim, inv.url, { name: 'Cy' });
  assert.equal(c.result.status, 'admitted');
  assert.ok(c.result.group.members.includes(a.dev.id) && c.result.group.members.includes(b.dev.id));
  assert.ok((await keys(ctx, `${INVITES}${inv.inviteId}/policy.json`)).length === 1);
});

test('a link that is turned off refuses new joins and keeps the guests already in', async (t) => {
  const { sim, ws } = await owner(t);
  const room = await ws.createRoom('Club');
  const inv = await ws.createInvite(room);
  const a = await claim(sim, inv.url, { name: 'Ann' });
  assert.equal(a.result.status, 'admitted');
  await ws.refresh();
  assert.ok(members(ws, room).includes(a.dev.id));

  await ws.revokeInvite(inv.inviteId);
  assert.equal(ws.listInvites(room)[0].active, false);
  await assert.rejects(claim(sim, inv.url, { name: 'Late' }), /no longer active|turned off/i);
  assert.ok(members(ws, room).includes(a.dev.id), 'guests already in stay in');
  await assert.rejects(ws.revokeInvite('nope-nope-nope'), /unknown invite|not found/i);
});

test('a person link admits its verified wallet and refuses missing or wrong wallets', async (t) => {
  const { sim, ws } = await owner(t);
  const room = await ws.createRoom('Private');
  const bob = makeEthWallet();
  const carol = makeEthWallet();
  await assert.rejects(ws.createInvite(room, { mode: 'person' }), /person/i);
  await assert.rejects(ws.createInvite(room, { mode: 'person', recipient: '@bob' }), /recipient|identifier/i);
  const inv = await ws.createInvite(room, { mode: 'person', recipient: bob.did });
  assert.equal(inv.mode, 'person');
  assert.equal(inv.recipient, bob.did);
  const link = parseInviteUrl(inv.url);

  const cDev = await mls.device(4);
  const cKey = newSessionKey();
  await assert.rejects(
    claim(sim, inv.url, { dev: cDev, key: cKey, proof: await walletProof(carol, link, cDev, cKey) }),
    /wallet|proof|mismatch|recipient/i,
  );
  await assert.rejects(claim(sim, inv.url, { dev: cDev, key: cKey }), /wallet|proof|required/i);

  const bDev = await mls.device(4);
  const bKey = newSessionKey();
  const joined = await claim(sim, inv.url, { dev: bDev, key: bKey, proof: await walletProof(bob, link, bDev, bKey), name: 'Bob' });
  assert.equal(joined.result.status, 'admitted');
  await ws.refresh();
  assert.ok(members(ws, room).includes(bDev.id));
  // Person invite is single-use once consumed.
  const bDev2 = await mls.device(4);
  const bKey2 = newSessionKey();
  await assert.rejects(
    claim(sim, inv.url, { dev: bDev2, key: bKey2, proof: await walletProof(bob, link, bDev2, bKey2), name: 'Bob2' }),
    /already.*used|no longer active|turned off/i,
  );
});

test('a room agent stays synchronized when guests join offline via External Commit', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const bot = await cliAgent(t, sim, ctx, ws);
  const room = await ws.createRoom('Support');
  await bot.run('list');
  const inv = await ws.createInvite(room);

  const g = await claim(sim, inv.url, { name: 'Guest' });
  assert.equal(g.result.status, 'admitted');
  await ws.refresh();
  assert.ok(members(ws, room).includes(g.dev.id));

  await ws.send(room, 'welcome aboard', []);
  const read = await bot.run('read', room);
  assert.equal(read.code, 0, read.err.join('\n'));
  assert.match(read.out.join('\n'), /welcome aboard/);
});

test('state from Courier 0.12 or 0.13 (v3/v4) is refused with a plain recovery message', async () => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const old = memoryVault();
  await old.save(JSON.stringify({ v: 3, kind: 'owner', device: {}, pending: [], ctl: [], channels: [] }));
  await assert.rejects(
    ownerWorkspace(ctx.transport, old, { deviceSeed: ctx.ownerKey.secret }),
    (e) => e.code === 'corrupt-vault' && /older format \(v3\)/.test(e.message),
  );
  const oldAgent = memoryVault();
  await oldAgent.save(JSON.stringify({ v: 4, kind: 'agent', device: {}, pending: [], ctl: [], channels: [] }));
  await assert.rejects(
    agentWorkspace({}, oldAgent, newSessionKey().did),
    (e) => e.code === 'corrupt-vault' && /older format \(v4\)/.test(e.message),
  );
});

test('the owner CLI creates rooms, sets agent members and lists and turns off links', async (t) => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const o = cli(t, sim);
  assert.equal((await o.run('connect', '--owner', '--host', HOST)).code, 0);
  const key = JSON.parse(readFileSync(join(o.home, 'profiles', 'default', 'session-key.json'), 'utf8'));
  o.setStdin(JSON.stringify(sim.registerOwnerGrant(key, ctx)));
  const c2 = await o.run('connect', '--owner', '--host', HOST, '--grant', '-');
  assert.equal(c2.code, 0, c2.err.join('\n'));

  const made = await o.run('room', 'create', 'Field notes');
  assert.equal(made.code, 0, made.err.join('\n'));
  const room = JSON.parse(made.out[0]);
  assert.equal(room.name, 'Field notes');
  assert.equal(room.members.length, 1);
  const rooms = (await o.run('room', 'list')).out.map((l) => JSON.parse(l));
  assert.ok(rooms.some((r) => r.name === 'Field notes'));

  const inv = await o.run('invite', 'field notes', '--consent');
  assert.equal(inv.code, 0, inv.err.join('\n'));
  const link = JSON.parse(inv.out[0]);
  assert.equal(link.room, room.id);
  assert.equal(link.mode, 'anyone');
  assert.ok(Date.parse(link.expiresAt) > Date.now());
  const listed = (await o.run('invite', 'list', room.id)).out.map((l) => JSON.parse(l));
  assert.deepEqual(listed.map((x) => [x.inviteId, x.active]), [[link.inviteId, true]]);
  const off = await o.run('invite', 'off', link.inviteId);
  assert.equal(off.code, 0, off.err.join('\n'));
  assert.deepEqual(JSON.parse(off.out[0]), { inviteId: link.inviteId, active: false });
  assert.equal(JSON.parse((await o.run('invite', 'list')).out[0]).active, false);

  const guest = await o.run('room', 'members', room.id, 'did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK');
  assert.equal(guest.code, 1);
  const removed = await o.run('channel', 'create', 'x');
  assert.notEqual(removed.code, 0, 'the channel command is gone');
});
