// Admission through invite links when the owner and room agents work at the same time.
// Runs against the compiled package in dist (npm run build).
import test from 'node:test';
import assert from 'node:assert/strict';
import { newSessionKey } from '../dist/mls/agent-grant.js';
import { signJoinClaim, inviteClaimKey, guestName, guestRole } from '../dist/mls/invites.js';
import { ownerWorkspace, mls, parseInviteUrl, walletProofMessage } from '../dist/index.js';
import { makeEthWallet, multiHostSim } from './support/multi-host-sim.mjs';
import { INVITES, claim, cliAgent, keys, later, members, owner, ownerCli, roomWithLink, texts } from './support/rooms.mjs';

/** Writes a join claim for `dev` straight to the node, as a guest device would. */
async function putClaim(ctx, link, room, dev, { session, jwk, claimedAt = Date.now(), name = 'Guest', role = 'human', verifiedProof } = {}) {
  const claimRec = await signJoinClaim(dev, { inviteId: link.inviteId, room, session, name, role, keyPackage: dev.packages[0], claimedAt, ...(verifiedProof ? { verifiedProof } : {}) }, jwk);
  await ctx.kv.put(inviteClaimKey(link.inviteId, dev.id), claimRec, { ifNoneMatch: '*' });
}

test('an admission made while the link was live is accepted after the link has ended', async (t) => {
  const { sim, ctx, ws, vault } = await owner(t);
  const bot = await cliAgent(t, sim, ctx, ws);
  const other = await cliAgent(t, sim, ctx, ws, 'Other');
  const room = await ws.createRoom('Support');
  await bot.run('list'); await other.run('list');
  const access = ctx.transport.access;
  const issue = access.issueInviteGrants.bind(access);
  access.issueInviteGrants = (o) => issue({ ...o, expiresAt: new Date(Date.now() + 30 * 60_000).toISOString() });
  const inv = await ws.createInvite(room);
  await bot.run('list');
  const g = await claim(sim, inv.url, { name: 'Gail' });
  assert.equal((await bot.run('list')).code, 0);
  const joined = await claim(sim, inv.url, { dev: g.dev, key: g.key });
  assert.equal(joined.result.status, 'admitted');
  assert.equal(joined.result.admitter, bot.id);
  await later(40 * 60_000, async () => {
    await ws.refresh();
    await ws.refresh();
    assert.ok(members(ws, room).includes(g.dev.id), 'the owner records the guest');
    await ws.send(room, 'after the link ended', []);
    for (const b of [bot, other]) {
      const r = await b.run('read', room);
      assert.equal(r.code, 0, r.err.join('\n'));
      assert.match(r.out.join('\n'), /after the link ended/);
    }
  });
  ws.close();
  await later(40 * 60_000, async () => {
    const reopened = await ownerWorkspace(ctx.transport, vault);
    t.after(() => reopened.close());
    assert.equal(reopened.snapshot().connected, true);
    await reopened.refresh();
    assert.ok(members(reopened, room).includes(g.dev.id));
  });
});

for (const who of ['owner', 'agent']) {
  test(`join claims need an Ed25519 session key; other claims are skipped (${who} admits)`, async (t) => {
    const { sim, ctx, ws } = await owner(t);
    const bot = who === 'agent' ? await cliAgent(t, sim, ctx, ws) : undefined;
    const room = await ws.createRoom('Support');
    if (bot) await bot.run('list');
    const inv = await ws.createInvite(room);
    const link = parseInviteUrl(inv.url);
    if (bot) await bot.run('list');
    const sessions = ['did:web:example.com', 'did:key:zQ3shokFTS3brHcDQrn82RUDfCZESWL1ZdCEJwekUDPQiYBme'];
    const others = [];
    for (const session of sessions) {
      const dev = await mls.device(1);
      others.push(dev);
      await putClaim(ctx, link, room, dev, { session, claimedAt: Date.now() });
    }
    const g = await claim(sim, inv.url, { name: 'Good' });
    for (let i = 0; i < 2; i++) {
      if (bot) assert.equal((await bot.run('list')).code, 0);
      else await ws.refresh();
    }
    assert.equal((await claim(sim, inv.url, { dev: g.dev, key: g.key })).result.status, 'admitted');
    await later(6 * 60_000, () => ws.refresh());
    for (const dev of others) assert.ok(!members(ws, room).includes(dev.id), 'the other claims are not admitted');
    assert.ok(members(ws, room).includes(g.dev.id));
    assert.equal(ws.snapshot().connected, true);
  });
}

test('the owner and the room agent stay in step when the owner changes a room the agent just changed', async (t) => {
  const { sim, ctx, ws, bots: [bot], room, inv } = await roomWithLink(t);
  const late = await cliAgent(t, sim, ctx, ws, 'Late');
  const g = await claim(sim, inv.url);
  assert.equal((await bot.run('list')).code, 0, 'the agent admits the guest');
  // The owner has not seen that admission yet when it adds another agent.
  await ws.setMembers(room, [...members(ws, room).filter((m) => m !== ws.snapshot().me), late.id]);
  for (let i = 0; i < 3; i++) {
    await ws.refresh();
    assert.equal((await bot.run('list')).code, 0);
    assert.equal((await late.run('list')).code, 0);
  }
  assert.ok(members(ws, room).includes(g.dev.id));
  assert.ok(members(ws, room).includes(late.id));
  await ws.send(room, 'after both changes', []);
  for (const b of [bot, late]) {
    const r = await b.run('read', room);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.match(r.out.join('\n'), /after both changes/);
  }
});

test('the owner and the room agent stay in step when the owner commits while the agent is admitting', async (t) => {
  const { sim, ctx, ws, bots: [bot], room, link } = await roomWithLink(t);
  const dev = await mls.device(2);
  const key = newSessionKey();
  await putClaim(ctx, link, room, dev, { session: key.did, jwk: key.jwk, claimedAt: 1 });
  // The owner admits the same guest between the agent's checks and its commit record.
  const createNode = sim.createNode;
  let first = true;
  sim.createNode = () => {
    const n = createNode();
    const kvFor = n.kvForSpace.bind(n);
    n.kvForSpace = (s) => {
      const kv = kvFor(s);
      const put = kv.put.bind(kv);
      kv.put = async (k, v, o) => {
        if (first && /\/commits\//.test(k)) { first = false; await later(6 * 60_000, () => ws.refresh()); }
        return put(k, v, o);
      };
      return kv;
    };
    return n;
  };
  for (let i = 0; i < 4; i++) {
    const r = await bot.run('list');
    assert.equal(r.code, 0, r.err.join('\n'));
    await ws.refresh();
  }
  assert.equal(first, false);
  assert.ok(members(ws, room).includes(dev.id));
  await ws.send(room, 'from the owner', []);
  const r = await bot.run('read', room);
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.match(r.out.join('\n'), /from the owner/);
  assert.equal((await bot.say(room, 'from the agent')).code, 0);
  await ws.refresh();
  assert.ok(texts(ws, room).includes('from the agent'));
});

for (const [label, recorded] of [
  ['a time of zero', () => 0],
  ['a time after the link ended', (expiresAt) => Date.parse(expiresAt) + 10 * 60_000],
]) {
  test(`the owner admits only at a time inside the link's lifetime (${label})`, async (t) => {
    const { sim, ws, bots: [bot], room, inv } = await roomWithLink(t);
    const [{ expiresAt }] = ws.listInvites(room);
    // The agent's commit record carries the recorded time.
    const createNode = sim.createNode;
    let changed = false;
    sim.createNode = () => {
      const n = createNode();
      const kvFor = n.kvForSpace.bind(n);
      n.kvForSpace = (s) => {
        const kv = kvFor(s);
        const put = kv.put.bind(kv);
        kv.put = async (k, v, o) => {
          if (!changed && /\/commits\//.test(k)) {
            const rec = typeof v === 'string' ? JSON.parse(v) : { ...v };
            if (rec.admittedAt !== undefined) {
              changed = true;
              rec.admittedAt = recorded(expiresAt);
              v = typeof v === 'string' ? JSON.stringify(rec) : rec;
            }
          }
          return put(k, v, o);
        };
        return kv;
      };
      return n;
    };
    const g = await claim(sim, inv.url, { name: 'Gail' });
    for (let i = 0; i < 3; i++) {
      assert.equal((await bot.run('list')).code, 0);
      await ws.refresh();
    }
    assert.equal(changed, true);
    assert.ok(!ws.listInvites(room).some((i) => i.joined > 0), 'the link records no one joining');
    for (let i = 0; i < 2; i++) {
      await ws.refresh();
      assert.equal((await bot.run('list')).code, 0);
    }
    assert.ok(!members(ws, room).includes(g.dev.id), 'the guest is not a member');
    assert.equal(ws.snapshot().connected, true);
    await ws.send(room, 'the room carries on', []);
    const r = await bot.run('read', room);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.match(r.out.join('\n'), /the room carries on/);
  });
}

test('the owner waits for the room agent from when it first sees a claim', async (t) => {
  const { sim, ctx, ws, bots: [bot], room, inv, link } = await roomWithLink(t);
  const dev = await mls.device(2);
  const key = newSessionKey();
  await putClaim(ctx, link, room, dev, { session: key.did, jwk: key.jwk, claimedAt: 1 });
  await ws.refresh();
  assert.ok(!members(ws, room).includes(dev.id), 'an old claimedAt does not skip the wait');
  assert.equal((await bot.run('list')).code, 0);
  await ws.refresh();
  assert.ok(members(ws, room).includes(dev.id), 'the agent admitted the guest');
  await ws.send(room, 'hello', []);
  assert.match((await bot.run('read', room)).out.join('\n'), /hello/);
  const next = await claim(sim, inv.url);
  assert.equal((await bot.run('list')).code, 0);
  assert.equal((await claim(sim, inv.url, { dev: next.dev, key: next.key })).result.status, 'admitted');
});

test('a link turned off while the agent is letting a guest in finishes that admission and admits nobody after', async (t) => {
  const { sim, ctx, ws, bots: [bot], room, inv } = await roomWithLink(t);
  const a = await claim(sim, inv.url, { name: 'A' });
  const b = await claim(sim, inv.url, { name: 'B' });
  const map = sim.getSpace(ctx.wallet.spaceId).map;
  const set = map.set.bind(map);
  let offline = true;
  map.set = (k, v) => { if (offline && /\/welcomes\//.test(k)) throw new Error('network'); return set(k, v); };
  assert.equal((await bot.run('list')).code, 0, 'the welcome write is retried later');
  offline = false;
  await ws.revokeInvite(inv.inviteId);
  assert.equal(ws.listInvites(room)[0].active, false);
  for (let i = 0; i < 3; i++) {
    assert.equal((await bot.run('list')).code, 0);
    await ws.refresh();
  }
  assert.equal((await keys(ctx, `${INVITES}${inv.inviteId}/welcomes/`)).length, 1, 'only the admission in progress completes');
  assert.equal([a, b].filter((g) => members(ws, room).includes(g.dev.id)).length, 1);
  await ws.send(room, 'after the link was turned off', []);
  assert.match((await bot.run('read', room)).out.join('\n'), /after the link was turned off/);
  assert.equal((await bot.say(room, 'agent still posting')).code, 0);
  await ws.refresh();
  assert.ok(texts(ws, room).includes('agent still posting'));
  const next = await cliAgent(t, sim, ctx, ws, 'New');
  await ws.setMembers(room, [bot.id, next.id]);
  await ws.setMembers(room, []);
  assert.deepEqual(members(ws, room), [ws.snapshot().me]);
});

test('a person link admits one device', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const bot = await cliAgent(t, sim, ctx, ws);
  const room = await ws.createRoom('Support');
  await bot.run('list');
  const bob = makeEthWallet();
  const inv = await ws.createInvite(room, { mode: 'person', recipient: bob.did });
  await bot.run('list');
  const link = parseInviteUrl(inv.url);
  const devs = [await mls.device(2), await mls.device(2)];
  const sessions = [newSessionKey(), newSessionKey()];
  const proofFor = async (i) => {
    const message = walletProofMessage({ inviteId: link.inviteId, room: link.room, guest: devs[i].id, session: sessions[i].did, wallet: bob.did });
    return { kind: 'wallet', identifier: bob.did, message, sig: await bob.signPersonalMessage(message) };
  };
  const put = async (i, claimedAt) => putClaim(ctx, link, room, devs[i], { session: sessions[i].did, jwk: sessions[i].jwk, claimedAt, name: 'Bob', verifiedProof: await proofFor(i) });
  await put(0, 1);
  await later(6 * 60_000, () => ws.refresh());
  await put(1, Date.now());
  for (let i = 0; i < 3; i++) {
    assert.equal((await bot.run('list')).code, 0);
    await later(6 * 60_000, () => ws.refresh());
  }
  assert.equal(devs.filter((d) => members(ws, room).includes(d.id)).length, 1);
  assert.equal((await keys(ctx, `${INVITES}${link.inviteId}/welcomes/`)).length, 1);
});

test('a room holds at most 64 members and the owner can still change it when it is full', async (t) => {
  const { sim, ws } = await owner(t);
  const room = await ws.createRoom('Big');
  const inv = await ws.createInvite(room);
  for (let i = 0; i < 66; i++) await claim(sim, inv.url, { dev: await mls.device(1) });
  for (let i = 0; i < 3; i++) await ws.refresh();
  assert.equal(members(ws, room).length, 64);
  assert.equal(ws.snapshot().connected, true);
  await ws.send(room, 'hello everyone', []);
  await ws.renameRoom(room, 'Bigger');
  await ws.revokeInvite(inv.inviteId);
  await ws.setMembers(room, []);
  await ws.refresh();
  assert.deepEqual(members(ws, room), [ws.snapshot().me]);
});

test('a room agent keeps reading and posting while guests fill the room', async (t) => {
  const { sim, ws, bots: [bot], room, inv } = await roomWithLink(t);
  for (let i = 0; i < 64; i++) await claim(sim, inv.url, { dev: await mls.device(1) });
  await later(6 * 60_000, () => ws.refresh());
  assert.equal((await bot.run('list')).code, 0);
  await ws.refresh();
  assert.ok(members(ws, room).length <= 64);
  const said = await bot.say(room, 'from the agent');
  assert.equal(said.code, 0, said.err.join('\n'));
  await ws.refresh();
  assert.equal(ws.snapshot().connected, true);
  assert.ok(texts(ws, room).includes('from the agent'));
  await ws.send(room, 'from the owner', []);
  const r = await bot.run('read', room);
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.match(r.out.join('\n'), /from the owner/);
  await ws.revokeInvite(inv.inviteId);
  await ws.setMembers(room, [bot.id]);
  await ws.refresh();
  assert.equal(members(ws, room).length, 2);
});

test('guest names stay distinct from room members and the link decides whether guests are listed as agents', async (t) => {
  assert.equal(guestName('Owner', []), 'Owner (guest)');
  assert.equal(guestName('Bot', ['bot']), 'Bot (guest)');
  assert.equal(guestName('Gail', ['Bot']), 'Gail');
  assert.equal(guestRole({ role: 'agent' }, 'human'), 'agent');
  assert.equal(guestRole({ role: 'human' }, 'human'), 'human');
  assert.equal(guestRole({}, 'agent'), 'agent');

  const { sim, ws } = await owner(t);
  const room = await ws.createRoom('Support');
  const agents = await ws.createInvite(room, { role: 'agent' });
  const g = await claim(sim, agents.url, { name: 'Owner' });
  await ws.refresh();
  const row = ws.snapshot().members.find((m) => m.id === g.dev.id);
  assert.equal(row.role, 'agent');
  assert.equal(row.name, 'Owner (guest)');
});

test('an agent waiting for key packages does not hold up the others', async (t) => {
  const { sim, ctx, ws } = await owner(t);
  const busy = await cliAgent(t, sim, ctx, ws, 'Busy');
  // Every room made while the agent is offline uses one of its published key packages.
  for (let i = 0; i < 12; i++) await ws.createRoom(`Room ${i}`);
  const fresh = await cliAgent(t, sim, ctx, ws, 'Fresh');
  const room = await ws.createRoom('Next');
  assert.ok(members(ws, room).includes(fresh.id), 'the other agent joins at once');
  assert.ok(!members(ws, room).includes(busy.id));
  await ws.refresh();
  assert.equal(ws.snapshot().connected, true);
  assert.equal((await busy.run('list')).code, 0, 'the agent publishes new key packages');
  await ws.refresh();
  assert.ok(members(ws, room).includes(busy.id), 'the waiting agent joins once it has key packages');
});

test('room members sets the agents and keeps the people who joined by link', async (t) => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const o = await ownerCli(t, sim, ctx);
  const made = JSON.parse((await o.run('room', 'create', 'Desk')).out[0]);
  const bad = await o.run('invite', made.id, '--role', 'robot');
  assert.equal(bad.code, 2);
  assert.match(bad.err.join('\n'), /--role must be human or agent/);
  const inv = await o.run('invite', made.id, '--role', 'human');
  assert.equal(inv.code, 0, inv.err.join('\n'));
  const g = await claim(sim, JSON.parse(inv.out[0]).url, { name: 'Gail' });
  assert.equal((await o.run('list')).code, 0, 'the owner profile lets the guest in');
  const set = await o.run('room', 'members', made.id);
  assert.equal(set.code, 0, set.err.join('\n'));
  assert.ok(JSON.parse(set.out[0]).members.includes(g.dev.id), 'the guest stays in the room');
  assert.equal((await claim(sim, JSON.parse(inv.out[0]).url, { dev: g.dev, key: g.key })).result.status, 'admitted');
});
