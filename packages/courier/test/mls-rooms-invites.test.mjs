// Rooms and invite links end to end: owner workspace, a room agent run through the CLI, and guests claiming links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newSessionKey } from '../dist/mls/agent-grant.js';
import { main as runAgentCli } from '../dist/mls/agent.js';
import { claimAccess } from '../dist/mls/node-access.js';
import { agentWorkspace, ownerWorkspace, mls, claimInvite, parseInviteUrl, walletProofMessage, INVITE_LIFETIME_MS } from '../dist/index.js';
import { HOST, makeEthWallet, memoryVault, multiHostSim } from './support/multi-host-sim.mjs';

const INVITES = 'xyz.tinycloud.courier/invites/';

async function owner(t, sim = multiHostSim()) {
  const ctx = sim.createOwner(makeEthWallet());
  const vault = memoryVault();
  const ws = await ownerWorkspace(ctx.transport, vault);
  t.after(() => ws.close());
  return { sim, ctx, vault, ws };
}

/** A guest device claims `url` directly against the node, as the join command does. */
async function claim(sim, url, { dev, key, proof, group, waitMs = 0, name = 'Guest' } = {}) {
  const link = parseInviteUrl(url);
  dev ??= await mls.device(4);
  key ??= newSessionKey();
  const node = sim.createNode();
  await node.restoreSession({
    delegationHeader: JSON.parse(link.claimTicket.wire).delegationHeader,
    delegationCid: link.claimTicket.cid,
    spaceId: link.spaceId,
    verificationMethod: `${link.claimKey.did}#${link.claimKey.did.slice(8)}`,
    jwk: link.claimKey.jwk,
    tinycloudHosts: [link.host],
  });
  const ca = await claimAccess(node, link.claimTicket, link.claimKey, { inviteId: link.inviteId, account: link.account, spaceId: link.spaceId, host: link.host });
  const result = await claimInvite({ url, guestDevice: dev, guestSession: key.did, guestSessionJwk: key.jwk, name, claimAccess: ca, waitMs, ...(group ? { existingGroup: group } : {}), ...(proof ? { verifiedProof: proof } : {}) });
  return { dev, key, link, result };
}

/** A courier CLI with its own home on the simulated host. */
function cli(t, sim) {
  const home = mkdtempSync(join(tmpdir(), 'mls-room-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let stdin = '';
  const out = [];
  const err = [];
  const deps = { env: { COURIER_MLS_HOME: home }, stdout: (l) => out.push(l), stderr: (l) => err.push(l), readStdin: async () => stdin, nodeFactory: async () => sim.createNode() };
  const run = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps });
    return { code, out: [...out], err: [...err] };
  };
  return { home, run, setStdin: (v) => { stdin = v; } };
}

/** An agent connected through the CLI and added to the owner's workspace. */
async function cliAgent(t, sim, ctx, ws, name = 'Bot') {
  const { home, run, setStdin } = cli(t, sim);
  const c1 = await run('connect', '--host', HOST);
  assert.equal(c1.code, 0, c1.err.join('\n'));
  const id = JSON.parse(c1.out[0]).agentId;
  const key = JSON.parse(readFileSync(join(home, 'profiles', 'default', 'session-key.json'), 'utf8'));
  setStdin(JSON.stringify(sim.registerAgentGrant(id, key, ctx)));
  const c2 = await run('connect', '--host', HOST, '--grant', '-');
  assert.equal(c2.code, 0, c2.err.join('\n'));
  await ws.addAgent(name, JSON.parse(c2.out[0]).invitation);
  return { id, run };
}

const keys = (ctx, prefix) => ctx.kv.list({ prefix }).then((r) => r.data.keys);
const members = (ws, room) => ws.snapshot().rooms.find((r) => r.id === room).members;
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

test('one anyone link admits two guests as distinct members with their own passes and welcomes', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const room = await ws.createRoom('Open house');
  const inv = await ws.createInvite(room);
  assert.equal(inv.mode, 'anyone');
  assert.match(inv.url, /^https:\/\/courier\.tinycloud\.xyz\/c\/[A-Za-z0-9_-]+#/);
  const expires = Date.parse(inv.expiresAt);
  assert.ok(Math.abs(expires - (Date.now() + INVITE_LIFETIME_MS)) < 60_000, 'one fixed lifetime');

  const a = await claim(sim, inv.url, { name: 'Ann' });
  const b = await claim(sim, inv.url, { name: 'Ben' });
  assert.equal(a.result.status, 'pending');
  assert.equal(b.result.status, 'pending');
  await ws.refresh();
  const a2 = await claim(sim, inv.url, { dev: a.dev, key: a.key });
  const b2 = await claim(sim, inv.url, { dev: b.dev, key: b.key });
  assert.equal(a2.result.status, 'admitted');
  assert.equal(b2.result.status, 'admitted');
  assert.notEqual(a.dev.id, b.dev.id);
  assert.notEqual(a2.result.ticket.cid, b2.result.ticket.cid, 'each guest gets their own pass');
  assert.ok(members(ws, room).includes(a.dev.id) && members(ws, room).includes(b.dev.id));
  assert.equal(new Set(members(ws, room)).size, members(ws, room).length);
  assert.deepEqual((await keys(ctx, `${INVITES}${inv.inviteId}/welcomes/`)).length, 2);
  assert.ok(b2.result.group.members.includes(a.dev.id) || a2.result.group.members.includes(b.dev.id));
  const [info] = ws.listInvites(room);
  assert.deepEqual({ id: info.inviteId, joined: info.joined, active: info.active, mode: info.mode }, { id: inv.inviteId, joined: 2, active: true, mode: 'anyone' });
  assert.equal(info.expiresAt, inv.expiresAt);
  // A third guest can still use the same link.
  const c = await claim(sim, inv.url);
  await ws.refresh();
  assert.equal((await claim(sim, inv.url, { dev: c.dev, key: c.key })).result.status, 'admitted');
});

test('a link that is turned off refuses new joins and keeps the guests already in', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const room = await ws.createRoom('Club');
  const inv = await ws.createInvite(room);
  const a = await claim(sim, inv.url);
  await ws.refresh();
  assert.equal((await claim(sim, inv.url, { dev: a.dev, key: a.key })).result.status, 'admitted');

  await ws.revokeInvite(inv.inviteId);
  assert.equal(ws.listInvites(room)[0].active, false);
  const refused = await cli(t, sim).run('join', inv.url, '--consent', '--wait', '0');
  assert.equal(refused.code, 1);
  assert.match(refused.err.join('\n'), /This invite link is no longer active/);
  // A claim written straight to the node after the link is off is never admitted.
  const late = await mls.device(4);
  const lateKey = newSessionKey();
  const { signJoinClaim, inviteClaimKey } = await import('../dist/mls/invites.js');
  const raw = await signJoinClaim(late, { inviteId: inv.inviteId, room, session: lateKey.did, name: 'Late', role: 'agent', keyPackage: late.packages[0], claimedAt: Date.now() }, lateKey.jwk);
  await ctx.kv.put(inviteClaimKey(inv.inviteId, late.id), raw, { ifNoneMatch: '*' });
  await ws.refresh();
  assert.ok(!members(ws, room).includes(late.id));
  assert.equal((await keys(ctx, `${INVITES}${inv.inviteId}/welcomes/`)).length, 1);
  assert.ok(members(ws, room).includes(a.dev.id), 'guests already in stay in');
  await assert.rejects(ws.revokeInvite('nope-nope-nope'), /unknown invite|not-found/i);
});

test('a person link admits its verified wallet once and refuses a second claim or another wallet', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const room = await ws.createRoom('Private');
  const bob = makeEthWallet();
  const carol = makeEthWallet();
  await assert.rejects(ws.createInvite(room, { mode: 'person' }), /person/i);
  await assert.rejects(ws.createInvite(room, { mode: 'person', recipient: '@bob' }), /recipient|identifier/i);
  const inv = await ws.createInvite(room, { mode: 'person', recipient: bob.did });
  assert.equal(inv.mode, 'person');
  assert.equal(inv.recipient, bob.did);
  const link = parseInviteUrl(inv.url);

  // Another wallet is refused by the guest and never admitted by the owner.
  const cDev = await mls.device(4);
  const cKey = newSessionKey();
  await assert.rejects(claim(sim, inv.url, { dev: cDev, key: cKey, proof: await walletProof(carol, link, cDev, cKey) }), /wallet proof/);
  await assert.rejects(claim(sim, inv.url, { dev: cDev, key: cKey }), /wallet proof/);
  const { signJoinClaim, inviteClaimKey } = await import('../dist/mls/invites.js');
  const forged = await signJoinClaim(cDev, { inviteId: link.inviteId, room, session: cKey.did, name: 'Carol', role: 'agent', keyPackage: cDev.packages[0], claimedAt: Date.now(), verifiedProof: { ...(await walletProof(carol, link, cDev, cKey)), identifier: bob.did } }, cKey.jwk);
  await ctx.kv.put(inviteClaimKey(link.inviteId, cDev.id), forged, { ifNoneMatch: '*' });
  await ws.refresh();
  assert.ok(!members(ws, room).includes(cDev.id), 'a claim without proof from the named wallet is never admitted');
  assert.equal(ws.listInvites(room)[0].active, true);

  const dev = await mls.device(4);
  const key = newSessionKey();
  const first = await claim(sim, inv.url, { dev, key, proof: await walletProof(bob, link, dev, key) });
  assert.equal(first.result.status, 'pending');
  await ws.refresh();
  assert.equal((await claim(sim, inv.url, { dev, key })).result.status, 'admitted');
  assert.ok(members(ws, room).includes(dev.id));
  assert.equal(ws.listInvites(room)[0].active, false);
  assert.equal(ws.listInvites(room)[0].joined, 1);

  // The same person on a second device: the link has been used.
  const dev2 = await mls.device(4);
  const key2 = newSessionKey();
  await assert.rejects(claim(sim, inv.url, { dev: dev2, key: key2, proof: await walletProof(bob, link, dev2, key2) }), /already been used/);
  const second = await signJoinClaim(dev2, { inviteId: link.inviteId, room, session: key2.did, name: 'Bob 2', role: 'agent', keyPackage: dev2.packages[0], claimedAt: Date.now(), verifiedProof: await walletProof(bob, link, dev2, key2) }, key2.jwk);
  await ctx.kv.put(inviteClaimKey(link.inviteId, dev2.id), second, { ifNoneMatch: '*' });
  await ws.refresh();
  assert.ok(!members(ws, room).includes(dev2.id), 'a person link admits one guest only');
  assert.equal((await keys(ctx, `${INVITES}${link.inviteId}/welcomes/`)).length, 1);
});

test('a room agent admits guests automatically and the owner records them', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const bot = await cliAgent(t, sim, ctx, ws);
  const room = await ws.createRoom('Support');
  assert.equal((await bot.run('list')).code, 0);
  const inv = await ws.createInvite(room);
  assert.equal((await bot.run('list')).code, 0, 'the agent receives the link');
  const g = await claim(sim, inv.url, { name: 'Gail' });
  assert.equal(g.result.status, 'pending');
  const admit = await bot.run('list');
  assert.equal(admit.code, 0, admit.err.join('\n'));
  const joined = await claim(sim, inv.url, { dev: g.dev, key: g.key });
  assert.equal(joined.result.status, 'admitted');
  assert.equal(joined.result.admitter, bot.id, 'the room agent let the guest in');
  await ws.refresh();
  assert.ok(members(ws, room).includes(g.dev.id), 'the owner records the guest the agent admitted');
  assert.equal(ws.listInvites(room)[0].joined, 1);
  await ws.send(room, 'welcome', []);
  assert.equal((await bot.run('read', room)).code, 0);
});

test('the owner admits waiting guests when its workspace opens', async (t) => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const vault = memoryVault();
  const ws = await ownerWorkspace(ctx.transport, vault);
  const room = await ws.createRoom('Later');
  const inv = await ws.createInvite(room);
  ws.close();
  const g = await claim(sim, inv.url);
  assert.equal(g.result.status, 'pending');
  const reopened = await ownerWorkspace(ctx.transport, vault);
  t.after(() => reopened.close());
  assert.ok(members(reopened, room).includes(g.dev.id), 'admitted on open, with no further action');
  assert.equal((await claim(sim, inv.url, { dev: g.dev, key: g.key })).result.status, 'admitted');
});

test('admission is idempotent across repeated claims, the agent and the owner', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const bot = await cliAgent(t, sim, ctx, ws);
  const room = await ws.createRoom('Twice');
  assert.equal((await bot.run('list')).code, 0);
  const inv = await ws.createInvite(room);
  assert.equal((await bot.run('list')).code, 0);
  const g = await claim(sim, inv.url);
  // The same guest claims again before anyone admits it: still one claim.
  assert.equal((await claim(sim, inv.url, { dev: g.dev, key: g.key })).result.status, 'pending');
  assert.equal((await keys(ctx, `${INVITES}${inv.inviteId}/claims/`)).length, 1);

  // The owner admits first (as if the agent were slow), then the agent looks at the same claim.
  // The waiting time counts from when the owner first sees the claim.
  await ws.refresh();
  assert.ok(!members(ws, room).includes(g.dev.id), 'the room agent gets the first chance');
  const now = Date.now;
  Date.now = () => now() + 6 * 60_000;
  try { await ws.refresh(); } finally { Date.now = now; }
  assert.ok(members(ws, room).includes(g.dev.id));
  for (let i = 0; i < 2; i++) {
    assert.equal((await bot.run('list')).code, 0);
    await ws.refresh();
  }
  assert.equal(members(ws, room).filter((m) => m === g.dev.id).length, 1);
  assert.equal((await keys(ctx, `${INVITES}${inv.inviteId}/welcomes/`)).length, 1);
  assert.equal((await keys(ctx, `${INVITES}${inv.inviteId}/admitted/`)).length, 1);
  const first = await claim(sim, inv.url, { dev: g.dev, key: g.key });
  const again = await claim(sim, inv.url, { dev: g.dev, key: g.key, group: first.result.group });
  assert.equal(again.result.alreadyJoined, true);
  assert.equal(first.result.status, 'admitted');
  assert.equal(again.result.status, 'admitted');
  assert.equal(first.result.ticket.cid, again.result.ticket.cid);
  assert.equal(ws.listInvites(room)[0].joined, 1);
  // The room still works for owner and agent after the double look.
  await ws.send(room, 'still one group', []);
  const read = await bot.run('read', room);
  assert.equal(read.code, 0, read.err.join('\n'));
  assert.match(read.out.join('\n'), /still one group/);
});

test('state from Courier 0.12 is refused with a plain message', async () => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const old = memoryVault();
  await old.save(JSON.stringify({ v: 3, kind: 'owner', device: {}, pending: [], ctl: [], channels: [] }));
  await assert.rejects(ownerWorkspace(ctx.transport, old), (e) => e.code === 'corrupt-vault' && /older version \(0\.12 or earlier\)/.test(e.message));
  const oldAgent = memoryVault();
  await oldAgent.save(JSON.stringify({ v: 3, kind: 'agent', device: {}, pending: [], ctl: [], channels: [] }));
  await assert.rejects(agentWorkspace({}, oldAgent, newSessionKey().did), (e) => e.code === 'corrupt-vault' && /older version/.test(e.message));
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
  assert.deepEqual(rooms.map((r) => r.name).sort(), ['Field notes', 'General']);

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
