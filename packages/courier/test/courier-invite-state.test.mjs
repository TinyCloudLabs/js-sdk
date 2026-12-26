import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGroupInfoWithExternalPub, createGroupInfoWithExternalPubAndRatchetTree, decode, defaultCredentialTypes, defaultExtensionTypes, encode, generateKeyPackageWithKey, getCiphersuiteImpl, joinGroupExternal,
  makeCustomExtension, mlsMessageDecoder, mlsMessageEncoder, protocolVersions, wireformats,
} from 'ts-mls';
import { ed25519 } from '@noble/curves/ed25519.js';
import { parseInviteStub } from '../dist/mls/v2/bundle.js';
import { authDigest, delegate, didKeyOf } from '../dist/mls/v2/capability.js';
import { invitePolicyKey, ticketForGuest } from '../dist/mls/v2/invite.js';
import { slotKey } from '../dist/mls/v2/log.js';
import { AUTH_EXT, advance, checkFollows, verifyRecord } from '../dist/mls/v2/room-mls.js';
import * as client from '../dist/mls/v2/room.js';
import { wallet, memoryNode, newDevice, MANAGER, openLink, joinUrl } from './support-v2.mjs';
import { ROOM_FORMAT } from '../dist/mls/v2/compat.js';
import { walletProof } from './support/rooms.mjs';

const HOST = 'https://node.example';
const sorted = (xs) => [...xs].sort();
const groupInfoOf = (record) => decode(mlsMessageDecoder, new Uint8Array(Buffer.from(record.groupInfo.slice('cgi2.'.length), 'base64url'))).groupInfo;
const treeOf = (record) => groupInfoOf(record).extensions.find((e) => e.extensionType === defaultExtensionTypes.ratchet_tree).extensionData;

/** A join record that is valid on its own, whatever the room history says about its invite. `tree` replaces the member tree it publishes; null leaves it out. */
async function plainJoin(device, { from, proof, invite, over = {}, resync = false, tree }) {
  const at = over.at ?? Date.now();
  const seed = new Uint8Array(Buffer.from(JSON.parse(device.secret).seed, 'base64url')), publicKey = ed25519.getPublicKey(seed);
  const context = { cipherSuite: await getCiphersuiteImpl('MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519'), authService: { validateCredentialBatch: async () => ({ kind: 'ok' }) } };
  const auth = { v: ROOM_FORMAT, account: from.auth.account, room: from.room, epoch: from.epoch + 1, kind: 'external', by: device.id, at, proof, actions: {}, ...(invite ? { invite } : {}), spent: from.auth.spent, off: from.auth.off, ...over };
  const kp = await generateKeyPackageWithKey({ credential: { credentialType: defaultCredentialTypes.basic, identity: new TextEncoder().encode(device.id) }, signatureKeyPair: { signKey: seed, publicKey }, cipherSuite: context.cipherSuite });
  const { commit, newState } = await joinGroupExternal({ context, groupInfo: groupInfoOf(from), keyPackage: kp.publicPackage, privateKeys: kp.privatePackage, resync, authenticatedData: authDigest(auth) });
  const signed = [makeCustomExtension({ extensionType: AUTH_EXT, extensionData: authDigest(auth) })];
  const gi = tree === undefined ? await createGroupInfoWithExternalPubAndRatchetTree(newState, signed, context.cipherSuite)
    : await createGroupInfoWithExternalPub(newState, [...signed, ...(tree ? [{ extensionType: defaultExtensionTypes.ratchet_tree, extensionData: tree }] : [])], context.cipherSuite);
  const wire = (prefix, m) => prefix + Buffer.from(encode(mlsMessageEncoder, { version: protocolVersions.mls10, ...m })).toString('base64url');
  return {
    v: ROOM_FORMAT, room: from.room, epoch: auth.epoch, kind: 'external', auth, at,
    commit: wire('ccm2.', { wireformat: wireformats.mls_public_message, publicMessage: commit.publicMessage }),
    groupInfo: wire('cgi2.', { wireformat: wireformats.mls_group_info, groupInfo: gi }),
  };
}

/** A room with a one-person wallet invite that `first` has joined with, and a proof of the same wallet for any device. */
async function usedInvite() {
  const node = memoryNode(), w = wallet(), dev = await newDevice();
  const proof = await w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const owner = await client.createRoom(node, dev, { account: w.account, room: 'team', name: 'Team', proof, postAs: proof });
  const guest = wallet();
  const inv = await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'for', recipient: { kind: 'wallet', value: guest.account } });
  const link = await openLink(node, inv.url), policy = JSON.parse(await node.get(invitePolicyKey(inv.inviteId)));
  const recipient = (d) => walletProof(guest, inv.inviteId, 'team', d.id);
  const device = await newDevice();
  const first = await joinUrl(node, device, inv.url, { recipient: await recipient(device) });
  await client.sync(node, owner);
  const again = async (d, from, more = {}) => plainJoin(d, { from: from ?? await client.latestRecord(node, w.account, 'team'), proof: await ticketForGuest(link, d.id), invite: { policy, recipient: await recipient(d) }, ...more });
  const open = async () => (await client.invite(node, owner, dev, { spaceId: w.space, host: HOST, mode: 'anyone' })).url;
  return { node, w, dev, proof, owner, inv, link, recipient, device, first, again, open };
}

test('a one-person invite brings in one device: another one is refused before it writes', async () => {
  const x = await usedInvite(), other = await newDevice();
  const writes = x.node.writes.length;
  for (const resync of [false, true]) await assert.rejects(client.joinByLink(x.node, other, x.link, { recipient: await x.recipient(other), resync }), /this invite was already used/);
  assert.equal(x.node.writes.length, writes);
});

test('a record that repeats a used invite is not part of the room for members, for latestRecord, or for the next guest', async () => {
  const x = await usedInvite(), other = await newDevice();
  const real = await client.latestRecord(x.node, x.w.account, 'team');
  const record = await x.again(other);
  await verifyRecord(record, x.w.account, 'team');
  await assert.rejects(advance(x.owner.state, record), /invite already used/);
  x.node.raw(slotKey('team', record.epoch, 0), JSON.stringify(record));
  assert.deepEqual((await client.latestRecord(x.node, x.w.account, 'team')).auth, real.auth, 'the room still ends at the first guest');
  // The next guest takes the slot after it.
  const next = await newDevice();
  const joined = await joinUrl(x.node, next, await x.open());
  assert.ok(x.node.store.has(slotKey('team', record.epoch, 1)));
  await client.sync(x.node, x.owner); await client.sync(x.node, x.first);
  for (const m of [x.owner, x.first]) assert.deepEqual(sorted(m.state.members), sorted(joined.state.members));
  assert.ok(x.owner.state.members.includes(next.id) && !x.owner.state.members.includes(other.id));
  await client.send(x.node, joined, 'hello');
  assert.deepEqual((await client.sync(x.node, x.owner)).map((m) => m.body), ['hello']);
  assert.equal((await client.latestRecord(x.node, x.w.account, 'team')).auth.by, next.id);
});

test('a skipped record in a lower slot does not hide the epoch behind it, however long the room goes on', async () => {
  const x = await usedInvite(), other = await newDevice();
  const record = await x.again(other);
  x.node.raw(slotKey('team', record.epoch, 0), JSON.stringify(record));
  // A record that continues from the skipped one is not followed either.
  const child = await x.again(await newDevice(), record);
  await verifyRecord(child, x.w.account, 'team');
  x.node.raw(slotKey('team', record.epoch + 1, 0), JSON.stringify(child));
  await client.admit(x.node, x.owner, [(await newDevice()).packages[0]]);
  await client.admit(x.node, x.owner, [(await newDevice()).packages[0]]);
  const latest = await client.latestRecord(x.node, x.w.account, 'team');
  assert.equal(latest.epoch, x.owner.state.epoch);
  assert.equal(latest.auth.by, x.dev.id);
  const late = await newDevice();
  await joinUrl(x.node, late, await x.open());
  await client.sync(x.node, x.owner);
  assert.ok(x.owner.state.members.includes(late.id));
});

test('the invites a room used are learned from its whole history, or not at all', async () => {
  const x = await usedInvite(), { inviteId } = x.inv;
  await client.joinByLink(x.node, x.device, x.link, { recipient: await x.recipient(x.device), resync: true });
  await client.sync(x.node, x.owner);
  const known = structuredClone(x.owner.tickets);
  for (const k of ['tickets', 'joined', 'fresh']) delete x.owner[k];
  const last = slotKey('team', x.owner.state.epoch, 0);
  const cut = new Proxy(x.node, { get: (t, p) => p === 'get' ? async (k) => { if (k === last) throw new Error('cut'); return t.get(k); } : t[p] });
  await assert.rejects(client.learnInvites(cut, x.owner, [inviteId]));
  assert.deepEqual([x.owner.tickets, x.owner.joined, x.owner.fresh], [undefined, undefined, undefined]);
  await assert.rejects(client.learnInvites(x.node, x.owner, [inviteId, 'inv_other']), /does not name every invite/);
  assert.equal(x.owner.tickets, undefined);
  assert.equal(await client.learnInvites(x.node, x.owner, [inviteId]), true);
  // The guest came in twice, so it is told again what it may have lost.
  assert.deepEqual([x.owner.tickets, x.owner.fresh], [known, [x.device.id]]);
  assert.equal(await client.learnInvites(x.node, x.owner, [inviteId]), false);
});

test('the device that used a one-person invite comes back with it and is followed by everyone', async () => {
  const x = await usedInvite();
  const back = await client.joinByLink(x.node, x.device, x.link, { recipient: await x.recipient(x.device), resync: true });
  const latest = await client.latestRecord(x.node, x.w.account, 'team');
  assert.equal(latest.epoch, back.state.epoch);
  assert.equal(latest.auth.by, x.device.id);
  await client.sync(x.node, x.owner);
  assert.equal(x.owner.state.epoch, back.state.epoch);
  const next = await newDevice();
  await joinUrl(x.node, next, await x.open());
  await client.sync(x.node, x.owner); await client.sync(x.node, back);
  assert.deepEqual(sorted(x.owner.state.members), sorted([x.dev.id, x.device.id, next.id]));
  assert.deepEqual(sorted(back.state.members), sorted(x.owner.state.members));
  // Once it was removed, the used invite does not bring it back.
  await client.remove(x.node, x.owner, [x.device.id]);
  await assert.rejects(client.joinByLink(x.node, x.device, x.link, { recipient: await x.recipient(x.device), resync: true }), /this invite was already used/);
});

test('a joiner and a member skip the same records: a time, a spent list or an off list that does not continue the room', async () => {
  const x = await usedInvite();
  const from = await client.latestRecord(x.node, x.w.account, 'team');
  const cases = { time: { at: from.auth.at - 1 }, spent: { spent: [] }, off: { off: ['iv-unknown'] } };
  for (const [slot, over] of Object.values(cases).entries()) {
    const d = await newDevice();
    const record = await plainJoin(d, { from, proof: await x.w.delegate(d.id, [{ path: 'rooms/', abilities: MANAGER }]), over });
    await verifyRecord(record, x.w.account, 'team');
    await assert.rejects(advance(x.owner.state, record), /goes backwards|does not match room history/);
    x.node.raw(slotKey('team', from.epoch + 1, slot), JSON.stringify(record));
  }
  await client.sync(x.node, x.owner);
  assert.equal(x.owner.state.epoch, from.epoch);
  assert.equal((await client.latestRecord(x.node, x.w.account, 'team')).epoch, from.epoch);
  const next = await newDevice();
  await joinUrl(x.node, next, await x.open());
  await client.sync(x.node, x.owner);
  assert.ok(x.owner.state.members.includes(next.id));
});

test('a manager whose change lands after a skipped record keeps using the room', async () => {
  const x = await usedInvite(), other = await newDevice();
  const record = await x.again(other);
  x.node.raw(slotKey('team', record.epoch, 0), JSON.stringify(record));
  await client.admit(x.node, x.owner, [(await newDevice()).packages[0]]);
  await client.send(x.node, x.owner, 'after');
  assert.deepEqual((await client.sync(x.node, x.first)).map((m) => m.body), ['after']);
  await client.remove(x.node, x.owner, [x.device.id]);
  assert.ok(!x.owner.state.members.includes(x.device.id));
});

for (const [what, tree] of [['without a member tree', () => null], ['with the member tree of another epoch', (from) => treeOf(from)]]) {
  test(`a record ${what} is not part of the room for anyone, and the next devices join and are seen`, async () => {
    const x = await usedInvite();
    const from = await client.latestRecord(x.node, x.w.account, 'team');
    const whole = await x.again(x.device, from, { resync: true });
    await verifyRecord(whole, x.w.account, 'team');
    checkFollows(from, whole);
    const record = await x.again(x.device, from, { resync: true, tree: tree(from) });
    await assert.rejects(verifyRecord(record, x.w.account, 'team'), /published member tree/);
    await assert.rejects(advance(x.owner.state, record), /published member tree/);
    x.node.raw(slotKey('team', record.epoch, 0), JSON.stringify(record));
    assert.deepEqual((await client.latestRecord(x.node, x.w.account, 'team')).auth, from.auth);
    await client.sync(x.node, x.owner);
    assert.equal(x.owner.state.epoch, from.epoch);
    const guest = await newDevice(), second = await newDevice();
    const g = await joinUrl(x.node, guest, await x.open());
    const s = await client.joinAsDevice(x.node, second, { account: x.w.account, room: 'team', proof: await x.w.delegate(second.id, [{ path: 'rooms/', abilities: MANAGER }]) });
    await client.sync(x.node, x.owner); await client.sync(x.node, g);
    for (const m of [x.owner, g, s]) assert.deepEqual(sorted(m.state.members), sorted([x.dev.id, x.device.id, guest.id, second.id]));
    await client.send(x.node, g, 'guest'); await client.send(x.node, s, 'second');
    assert.deepEqual(sorted((await client.sync(x.node, x.owner)).map((m) => m.body)), ['guest', 'second']);
  });
}

test('an approval that names the invite key itself does not join under the invite', async () => {
  const x = await usedInvite(), guest = await newDevice();
  const inv = await client.invite(x.node, x.owner, x.dev, { spaceId: x.w.space, host: HOST, mode: 'for', recipient: { kind: 'did', value: guest.id } });
  const link = await openLink(x.node, inv.url), policy = JSON.parse(await x.node.get(invitePolicyKey(inv.inviteId)));
  const grants = [{ path: 'rooms/team', abilities: ['room.join'] }];
  const approval = await x.w.delegate(didKeyOf(ed25519.getPublicKey(link.inviteKey)), grants);
  const proof = await delegate(approval, { seed: link.inviteKey, audience: guest.id, account: x.w.account, grants, expiresAt: Number.POSITIVE_INFINITY });
  assert.equal(proof.hops.length, 1);
  const from = await client.latestRecord(x.node, x.w.account, 'team');
  const record = await plainJoin(guest, { from, proof, invite: { policy }, over: { spent: [...from.auth.spent, inv.inviteId] } });
  x.node.raw(slotKey('team', record.epoch, 0), JSON.stringify(record));
  await client.sync(x.node, x.owner);
  await assert.rejects(verifyRecord(record, x.w.account, 'team'), /ticket does not come from this invite/);
  assert.ok(!x.owner.state.members.includes(guest.id));
  assert.equal(x.owner.tickets[inv.inviteId], undefined);
});

test('revoking finds a guest that joined in the slot after a skipped record', async () => {
  const x = await usedInvite(), record = await x.again(await newDevice());
  x.node.raw(slotKey('team', record.epoch, 0), JSON.stringify(record));
  const guest = await newDevice(), url = await x.open();
  await joinUrl(x.node, guest, url);
  assert.ok(x.node.store.has(slotKey('team', record.epoch, 1)));
  // A manager that came later knows who joined with what only from the history.
  const dev = await newDevice(), proof = await x.w.delegate(dev.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const later = await client.joinAsDevice(x.node, dev, { account: x.w.account, room: 'team', proof });
  assert.deepEqual((await client.revoke(x.node, later, dev, parseInviteStub(url).ticketCid)).removed, [guest.id]);
  assert.ok(!later.state.members.includes(guest.id));
});
