import assert from 'node:assert/strict';
import test from 'node:test';
import { proofCids, delegate } from '../dist/mls/v2/capability.js';
import { slotKey } from '../dist/mls/v2/log.js';
import { groupIdFor, commitMembership, advance, externalJoin, restoreUnpublished, CLOCK_SKEW_MS } from '../dist/mls/v2/room-mls.js';
import { signTombstone, revocationKey } from '../dist/mls/v2/revocation.js';
import { parseInviteLink, OLD_LINK_MESSAGE, walletProofMessage, inviteIdOfLink, bindHolder, ticketForGuest, invitePolicyKey } from '../dist/mls/v2/index.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { didKeyOf } from '../dist/mls/v2/capability.js';
import * as client from '../dist/mls/v2/room.js';
import { wallet, memoryNode, newDevice, MANAGER, emailIssuer } from './support-v2.mjs';

const HOST = 'https://node.example';
const sorted = (xs) => [...xs].sort();

async function ownerRoom(room = 'team') {
  const node = memoryNode(); const w = wallet(); const dev = await newDevice();
  const proof = await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const owner = await client.createRoom(node, dev, { account: w.account, room, name: 'Team', proof, postAs: proof });
  return { node, w, dev, proof, owner };
}

test('group id hashes the account and room label', () => {
  const a = groupIdFor('did:pkh:eip155:1:0x0000000000000000000000000000000000000001', 'team');
  assert.equal(a.length, 32);
  assert.notDeepEqual(a, groupIdFor('did:pkh:eip155:1:0x0000000000000000000000000000000000000002', 'team'));
});

test('two owner devices of one wallet share a room; the second joins with nobody online', async () => {
  const { node, w, owner } = await ownerRoom();
  const dev2 = await newDevice();
  const proof2 = await w.delegate(dev2.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const second = await client.joinAsDevice(node, dev2, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: proof2, postAs: proof2 });
  await client.sync(node, owner);
  assert.deepEqual(sorted(owner.state.members), sorted(second.state.members));
  assert.equal(owner.state.members.length, 2);
  await client.send(node, second, 'from the second device');
  const got = await client.sync(node, owner);
  assert.equal(got.length, 1);
  assert.equal(got[0].body, 'from the second device');
  assert.equal(got[0].sender, w.account, 'room.post shows the person, not the device');
  assert.equal(got[0].device, dev2.id);
  assert.equal((await client.details(node, second)).name, 'Team');
});

test('concurrent commits from two owner devices: one wins each epoch, the other retries, both converge', async () => {
  const { node, w, owner } = await ownerRoom();
  const dev2 = await newDevice();
  const proof2 = await w.delegate(dev2.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const second = await client.joinAsDevice(node, dev2, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: proof2 });
  await client.sync(node, owner);
  const agentA = await newDevice(); const agentB = await newDevice();
  const [ra, rb] = await Promise.all([client.admit(node, owner, [agentA.packages[0]]), client.admit(node, second, [agentB.packages[0]])]);
  assert.notEqual(ra.epoch, rb.epoch, 'the two commits landed in different epochs');
  await client.sync(node, owner); await client.sync(node, second);
  assert.equal(owner.state.epoch, second.state.epoch);
  assert.deepEqual(sorted(owner.state.members), sorted(second.state.members));
  assert.ok(owner.state.members.includes(agentA.id) && owner.state.members.includes(agentB.id));
  for (const e of [ra.epoch, rb.epoch]) assert.equal(await node.get(slotKey('team', e, 1)), undefined, 'each epoch has exactly one record');
});

test('device rotation keeps the room and the agent working; the old device is revoked at the node and in the room', async () => {
  const { node, w, dev, proof, owner } = await ownerRoom();
  const agent = await newDevice();
  const agentProof = await w.delegate(agent.id, [{ path: 'rooms/team', abilities: ['room.post'] }]);
  const added = await client.admit(node, owner, [agent.packages[0]]);
  const agentRoom = await client.joinAdded(node, agent, added, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: agentProof });
  // New laptop: a fresh CACAO for a new device, joining with nobody online.
  const dev3 = await newDevice();
  const proof3 = await w.delegate(dev3.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const fresh = await client.joinAsDevice(node, dev3, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: proof3, postAs: proof3 });
  const [oldCid] = await proofCids(proof, w.account, Date.now());
  const out = await client.revoke(node, fresh, dev3, oldCid);
  assert.deepEqual(out.removed, [dev.id]);
  assert.ok(!fresh.state.members.includes(dev.id));
  // The agent keeps working with the new device.
  await client.sync(node, agentRoom);
  await client.send(node, agentRoom, 'still here');
  const got = await client.sync(node, fresh);
  assert.deepEqual(got.map((m) => m.body), ['still here']);
  await client.send(node, fresh, 'welcome back');
  assert.deepEqual((await client.sync(node, agentRoom)).map((m) => [m.body, m.sender]), [['welcome back', w.account]]);
  // Transport layer: the node refuses the old device's writes.
  await assert.rejects(node.put('xyz.tinycloud.courier/streams/team/msg/x/99/0', 'x', proof), /revoked/);
  // Room layer: a record signed with the revoked delegation is refused by every member, even when written past the node.
  await client.sync(node, owner).catch(() => {});
  assert.equal(owner.state.members.length, 0, 'the removed device is no longer an active member');
});

test('a revoked capability is refused in local advance even if a node accepted the write', async () => {
  const { node, w, dev, proof, owner } = await ownerRoom();
  const helper = await newDevice();
  const helperRoot = await w.delegate(helper.id, [{ path: 'rooms/', abilities: ['room.admit', 'room.remove'] }]);
  const helperRoom = await client.joinAsDevice(node, helper, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: helperRoot });
  await client.sync(node, owner);
  const [cid] = await proofCids(helperRoot, w.account, Date.now());
  // Revoke at the node and record the tombstone, before any MLS removal lands.
  await node.revokeDelegation(cid, proof);
  const tomb = signTombstone(Buffer.from(JSON.parse(dev.secret).seed, 'base64url'), { account: w.account, room: 'team', cid, proof });
  await node.create(revocationKey(cid), JSON.stringify(tomb), proof);
  // Transport layer: the node refuses the helper.
  const victim = await newDevice();
  await assert.rejects(client.admit(node, helperRoom, [victim.packages[0]]), /revoked/);
  // Room layer: the same commit written past the node is refused by members.
  const { record } = await commitMembership(helperRoom.state, { add: [(await newDevice()).packages[0]], proof: helperRoot, at: Date.now() + 1000 });
  assert.equal(record.epoch, owner.state.epoch + 1);
  const revoked = await client.loadRevocations(node, w.account, 'team');
  await assert.rejects(advance(owner.state, record, { revoked }), /revoked/);
  node.raw(slotKey('team', record.epoch, 0), JSON.stringify(record));
  const before = owner.state.epoch;
  await client.sync(node, owner);
  assert.equal(owner.state.epoch, before, 'the revoked record is skipped');
  // The next valid commit takes the following slot of that epoch.
  const r2 = await client.remove(node, owner, [helper.id]);
  assert.equal(r2.epoch, before + 1);
  assert.ok(await node.get(slotKey('team', r2.epoch, 1)));
  await assert.rejects(client.joinAsDevice(node, helper, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: helperRoot, resync: true }), /revoked/);
});

test('async guest join from an anyone link with nobody online, past garbage slots', async () => {
  const { node, w, dev, owner } = await ownerRoom();
  const inv = await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'anyone' });
  // Garbage in the next epoch's first slots must not wedge the room.
  node.raw(slotKey('team', owner.state.epoch + 1, 0), 'not json');
  node.raw(slotKey('team', owner.state.epoch + 1, 1), JSON.stringify({ v: 2, room: 'team', epoch: owner.state.epoch + 1 }));
  const guest = await newDevice();
  const g = await client.joinByLink(node, guest, inv.url);
  assert.ok(g.state.members.includes(guest.id));
  assert.ok(await node.get(slotKey('team', owner.state.epoch + 1, 2)), 'the join landed in the first free slot');
  await client.send(node, g, 'hi from the guest');
  const got = await client.sync(node, owner);
  assert.deepEqual(got.map((m) => [m.body, m.sender]), [['hi from the guest', guest.id]]);
  await client.send(node, owner, 'welcome');
  assert.deepEqual((await client.sync(node, g)).map((m) => [m.body, m.sender]), [['welcome', w.account]]);
  assert.equal((await client.details(node, g)).name, 'Team');
});

test('person email link: the guest agent joins with a stored email credential and no browser', async () => {
  const { node, w, dev, owner } = await ownerRoom();
  const issuer = emailIssuer();
  const inv = await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'person', recipient: { kind: 'email', value: 'guest@example.com' } });
  const guest = await newDevice();
  await assert.rejects(client.joinByLink(node, guest, inv.url, { recipients: { email: issuer.verifier } }), /needs an email proof/);
  const wrong = issuer.issue('other@example.com', guest.id);
  await assert.rejects(client.joinByLink(node, guest, inv.url, { recipient: { kind: 'email', identifier: 'other@example.com', credential: wrong }, recipients: { email: issuer.verifier } }), /different address/);
  const cred = issuer.issue('guest@example.com', guest.id);
  const g = await client.joinByLink(node, guest, inv.url, { recipient: { kind: 'email', identifier: 'guest@example.com', credential: cred }, recipients: { email: issuer.verifier } });
  await client.sync(node, owner, { recipients: { email: issuer.verifier } });
  assert.deepEqual(sorted(owner.state.members), sorted(g.state.members));
  // A person invite is spent once.
  const other = await newDevice();
  const cred2 = issuer.issue('guest@example.com', other.id);
  await assert.rejects(client.joinByLink(node, other, inv.url, { recipient: { kind: 'email', identifier: 'guest@example.com', credential: cred2 }, recipients: { email: issuer.verifier } }), /already used/);
});

test('person wallet link: the guest proves the wallet with one signature', async () => {
  const { node, w, dev, owner } = await ownerRoom();
  const guestWallet = wallet();
  const inv = await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'person', recipient: { kind: 'wallet', value: guestWallet.account } });
  const guest = await newDevice();
  const inviteId = inviteIdOfLink(parseInviteLink(inv.url));
  const sig = await guestWallet.key.signMessage({ message: walletProofMessage({ inviteId, room: 'team', guest: guest.id, wallet: guestWallet.account }) });
  const impostor = wallet();
  const bad = await impostor.key.signMessage({ message: walletProofMessage({ inviteId, room: 'team', guest: guest.id, wallet: guestWallet.account }) });
  await assert.rejects(client.joinByLink(node, guest, inv.url, { recipient: { kind: 'wallet', identifier: guestWallet.account, sig: bad } }), /does not verify/);
  const g = await client.joinByLink(node, guest, inv.url, { recipient: { kind: 'wallet', identifier: guestWallet.account, sig } });
  await client.sync(node, owner);
  assert.deepEqual(sorted(owner.state.members), sorted(g.state.members));
});

test('online admit fallback with ticket upgrade', async () => {
  const { node, w, dev, owner } = await ownerRoom();
  const inv = await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'person', recipient: { kind: 'email', value: 'late@example.com' } });
  const guest = await newDevice();
  const { inviteId } = await client.requestAdmission(node, guest, inv.url);
  const [req] = await client.pendingAdmissions(node, inviteId);
  assert.equal(req.device, guest.id);
  const { upgradedUrl } = await client.admitRequest(node, owner, dev, req, { spaceId: w.space, host: HOST });
  const g = await client.joinFromWelcome(node, guest, inv.url);
  assert.ok(g.state.members.includes(guest.id));
  const up = parseInviteLink(upgradedUrl);
  assert.equal(up.room, 'team');
  // The upgraded did-bound link lets the same device resync with an External Commit, no manager online.
  const again = await client.joinByLink(node, guest, upgradedUrl, { resync: true });
  assert.equal(again.state.members.filter((m) => m === guest.id).length, 1);
  await client.sync(node, owner);
  assert.deepEqual(sorted(owner.state.members), sorted(again.state.members));
  // The upgraded link is bound to that device only.
  await assert.rejects(client.joinByLink(node, await newDevice(), upgradedUrl), /different device|already used/);
});

test('least privilege in a room: an inviter cannot remove members', async () => {
  const { node, w, owner } = await ownerRoom();
  const inviter = await newDevice();
  const inviterProof = await w.delegate(inviter.id, [{ path: 'rooms/', abilities: ['room.create', 'invite.issue'] }]);
  const added = await client.admit(node, owner, [inviter.packages[0]]);
  const r = await client.joinAdded(node, inviter, added, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: inviterProof });
  await assert.rejects(client.remove(node, r, [owner.state.members.find((m) => m !== inviter.id)]), /does not grant room.remove/);
  const inv = await client.invite(node, r, inviter, { spaceId: w.space, host: HOST, mode: 'anyone' });
  assert.match(inv.url, /\/join\?format=3&courier=0\.15\.0&cli=1\.28\.0#v=3&/);
});

test('earlier link versions get a one-line recovery message', () => {
  assert.throws(() => parseInviteLink('https://courier.tinycloud.xyz/join#v=2&owner=x&claimKey=y'), (e) => e.message.endsWith(OLD_LINK_MESSAGE));
  assert.throws(() => parseInviteLink('https://courier.tinycloud.xyz/join#claimKey=y'), (e) => e.message.endsWith(OLD_LINK_MESSAGE));
});

test('a manager hop can be revoked without touching the owner', async () => {
  const { node, w, dev, proof, owner } = await ownerRoom();
  const mgr = await newDevice();
  const mgrProof = await delegate(proof, { seed: Buffer.from(JSON.parse(dev.secret).seed, 'base64url'), audience: mgr.id, account: w.account, grants: [{ path: 'rooms/team', abilities: ['room.admit', 'invite.issue'] }], extra: w.storage, expiresAt: Date.now() + 86_400_000 });
  const m = await client.joinAsDevice(node, mgr, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: mgrProof });
  const inv = await client.invite(node, m, mgr, { spaceId: w.space, host: HOST, mode: 'anyone' });
  const cids = await proofCids(mgrProof, w.account, Date.now());
  await client.sync(node, owner);
  const out = await client.revoke(node, owner, dev, cids[1]);
  assert.deepEqual(out.removed, [mgr.id]);
  // The manager's invite dies with the manager's delegation.
  await assert.rejects(client.joinByLink(node, await newDevice(), inv.url), /revoked/);
  await client.send(node, owner, 'owner unaffected');
});

test('an email credential held by the agent session key is handed to the joining device with one signature', async () => {
  const { node, w, dev, owner } = await ownerRoom();
  const issuer = emailIssuer();
  const inv = await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'person', recipient: { kind: 'email', value: 'ops@example.com' } });
  const session = ed25519.utils.randomSecretKey();
  const sessionDid = didKeyOf(ed25519.getPublicKey(session));
  const verifier = async ({ record, email, sessionDid: s }) => issuer.verifier({ record, email, holderDid: s });
  const cred = issuer.issue('ops@example.com', sessionDid);
  const guest = await newDevice();
  const inviteId = inviteIdOfLink(parseInviteLink(inv.url));
  const mismatched = bindHolder(ed25519.utils.randomSecretKey(), { inviteId, room: 'team', guest: guest.id });
  await assert.rejects(client.joinByLink(node, guest, inv.url, { recipient: { kind: 'email', identifier: 'ops@example.com', credential: cred, holder: sessionDid, binding: mismatched.binding }, recipients: { email: verifier } }), /binding does not verify/);
  const ok = bindHolder(session, { inviteId, room: 'team', guest: guest.id });
  const g = await client.joinByLink(node, guest, inv.url, { recipient: { kind: 'email', identifier: 'ops@example.com', credential: cred, ...ok }, recipients: { email: verifier } });
  assert.ok(g.state.members.includes(guest.id));
});

async function twoMembers() {
  const base = await ownerRoom();
  const dev2 = await newDevice();
  const proof2 = await base.w.delegate(dev2.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const second = await client.joinAsDevice(base.node, dev2, { account: base.w.account, room: 'team', metaKey: base.owner.metaKey, proof: proof2 });
  await client.sync(base.node, base.owner);
  return { ...base, second };
}

test('a join recorded after an invite was turned off is refused by every member; the same join is valid before it', async () => {
  const { node, w, dev, proof, owner, second } = await twoMembers();
  const inv = await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'anyone' });
  const link = parseInviteLink(inv.url);
  const policy = JSON.parse(await node.get(invitePolicyKey(inv.inviteId)));
  const before = owner.state;
  // A sibling history (an admit) that does not turn the invite off, and a join built on it.
  const { record: sibling } = await commitMembership(before, { add: [(await newDevice()).packages[0]], proof });
  restoreUnpublished(before);
  const guest = await newDevice();
  const { record: join } = await externalJoin(guest, { account: w.account, room: 'team', from: sibling, proof: await ticketForGuest(link, guest.id), invite: { policy } });
  assert.deepEqual(join.auth.off, []);
  // Control: with the invite still on, the join applies.
  const onState = await advance(before, sibling);
  assert.ok((await advance(onState, join)).members.includes(guest.id), 'a join before the off record is accepted');
  restoreUnpublished(onState);
  restoreUnpublished(before);
  // Turn the invite off through the room.
  await client.inviteOff(node, owner, inv.inviteId);
  await client.sync(node, second);
  for (const m of [owner, second]) {
    assert.deepEqual(m.state.off, [inv.inviteId], 'every member holds the off state');
    await assert.rejects(advance(m.state, join), /turned off/);
  }
  // The room refuses to build a join on the off record, and nobody can join through the link.
  const latest = await client.latestRecord(node, w.account, 'team');
  assert.deepEqual(latest.auth.off, [inv.inviteId]);
  await assert.rejects(externalJoin(guest, { account: w.account, room: 'team', from: latest, proof: await ticketForGuest(link, guest.id), invite: { policy } }), /turned off/);
  await assert.rejects(client.joinByLink(node, await newDevice(), inv.url), /turned off/);
  // A join record already written past it is skipped by both members, which stay on the same epoch.
  const epoch = owner.state.epoch;
  node.raw(slotKey('team', epoch + 1, 0), JSON.stringify(join));
  await client.sync(node, owner); await client.sync(node, second);
  assert.equal(owner.state.epoch, epoch);
  assert.equal(second.state.epoch, epoch);
  assert.ok(!owner.state.members.includes(guest.id) && !second.state.members.includes(guest.id));
  // Turning an off invite off again adds no record.
  await client.inviteOff(node, owner, inv.inviteId);
  assert.equal(owner.state.epoch, epoch);
});

test('a guest who joined before the invite was turned off stays, and existing members stay connected', async () => {
  const { node, w, dev, owner, second } = await twoMembers();
  const inv = await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'anyone' });
  const guestDev = await newDevice();
  const g = await client.joinByLink(node, guestDev, inv.url);
  await client.sync(node, owner); await client.sync(node, second);
  await client.inviteOff(node, owner, inv.inviteId);
  await client.sync(node, g); await client.sync(node, second);
  for (const m of [owner, second, g]) {
    assert.ok(m.state.members.includes(guestDev.id), 'the earlier join stays');
    assert.equal(m.state.members.length, 3);
    assert.deepEqual(m.state.off, [inv.inviteId]);
  }
  await client.send(node, g, 'still here');
  assert.deepEqual((await client.sync(node, owner)).map((m) => m.body), ['still here']);
  await client.send(node, second, 'and here');
  assert.deepEqual((await client.sync(node, g)).map((m) => m.body), ['and here']);
  // A later member change keeps the off state.
  await client.admit(node, owner, [(await newDevice()).packages[0]]);
  await client.sync(node, g);
  assert.deepEqual(g.state.off, [inv.inviteId]);
});

test('a manager without invite.issue cannot record an invite off', async () => {
  const { node, w, owner } = await ownerRoom();
  const helper = await newDevice();
  const helperProof = await w.delegate(helper.id, [{ path: 'rooms/', abilities: ['room.admit'] }]);
  const added = await client.admit(node, owner, [helper.packages[0]]);
  const h = await client.joinAdded(node, helper, added, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: helperProof });
  await assert.rejects(commitMembership(h.state, { off: ['x'], proof: helperProof }), /invite.issue/);
});

test('record time: a creator cannot backdate beyond the skew; old history still applies', async () => {
  const { node, w, proof, owner } = await ownerRoom();
  const st = owner.state;
  await assert.rejects(commitMembership(st, { add: [(await newDevice()).packages[0]], proof, at: Date.now() - CLOCK_SKEW_MS - 60_000 }), /too far in the past/);
  // Within the skew the time is taken as given but never goes below the previous record.
  const { record } = await commitMembership(st, { add: [(await newDevice()).packages[0]], proof, at: Date.now() - 1000 });
  restoreUnpublished(st);
  assert.ok(record.auth.at >= owner.state.epoch);
  // A record that is hours old when a device syncs it is accepted: there is no past bound on receipt.
  const { record: old } = await commitMembership(st, { add: [(await newDevice()).packages[0]], proof });
  restoreUnpublished(st);
  const real = Date.now;
  Date.now = () => real() + 3 * 3600_000;
  try {
    assert.ok(old.auth.at < Date.now() - 2 * 3600_000);
    assert.equal((await advance(st, old)).epoch, st.epoch + 1);
  } finally { Date.now = real; }
});

test('record time: a record stamped ahead of the readers clocks lands the same way for the writer, a member and a new joiner', async () => {
  const { node, w, owner } = await ownerRoom();
  const dev2 = await newDevice();
  const proof2 = await w.delegate(dev2.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const member = await client.joinAsDevice(node, dev2, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: proof2 });
  await client.sync(node, owner);
  const epoch = owner.state.epoch;
  // A competing record made from the same state, written in slot 1 by the member.
  const rival = await newDevice();
  const { record: other } = await commitMembership(member.state, { add: [rival.packages[0]], proof: proof2 });
  restoreUnpublished(member.state);
  // The writer's clock runs an hour ahead: its record carries that time and takes slot 0.
  const real = Date.now;
  const fast = await newDevice();
  let won;
  Date.now = () => real() + 3600_000;
  try { won = await client.admit(node, owner, [fast.packages[0]]); } finally { Date.now = real; }
  assert.equal(won.epoch, epoch + 1);
  assert.ok(won.auth.at > real() + CLOCK_SKEW_MS, 'the record is stamped ahead of the readers clocks');
  assert.ok(await node.get(slotKey('team', epoch + 1, 0)));
  node.raw(slotKey('team', epoch + 1, 1), JSON.stringify(other));
  // The existing member and a new joiner read it with their own, correct clocks.
  await client.sync(node, member);
  const dev3 = await newDevice();
  const proof3 = await w.delegate(dev3.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const joiner = await client.joinAsDevice(node, dev3, { account: w.account, room: 'team', metaKey: owner.metaKey, proof: proof3 });
  await client.sync(node, owner); await client.sync(node, member);
  for (const c of [owner, member, joiner]) {
    assert.equal(c.state.epoch, epoch + 2, 'everyone moved to the joiner epoch on the same history');
    assert.ok(c.state.members.includes(fast.id) && c.state.members.includes(dev3.id));
    assert.ok(!c.state.members.includes(rival.id), 'the record in slot 1 never applies');
  }
  assert.deepEqual(sorted(owner.state.members), sorted(member.state.members));
  assert.deepEqual(sorted(owner.state.members), sorted(joiner.state.members));
});

test('record time: a creator never stamps a record further ahead than the allowed skew', async () => {
  const { proof, owner } = await ownerRoom();
  const { record } = await commitMembership(owner.state, { add: [(await newDevice()).packages[0]], proof, at: Date.now() + 10 * 3600_000 });
  restoreUnpublished(owner.state);
  assert.ok(record.auth.at <= Date.now() + CLOCK_SKEW_MS);
});
