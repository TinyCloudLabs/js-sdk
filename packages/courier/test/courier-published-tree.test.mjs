import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, defaultExtensionTypes, mlsMessageDecoder } from 'ts-mls';
import { advance, commitMembership, createRoom, externalJoin, keepPublished } from '../dist/mls/v2/room-mls.js';
import { publishedLeaves } from '../dist/mls/v2/tree.js';
import { wallet, newDevice, MANAGER } from './support-v2.mjs';

const published = (record) => {
  const { groupInfo } = decode(mlsMessageDecoder, Buffer.from(record.groupInfo.slice('cgi2.'.length), 'base64url'));
  return { tree: groupInfo.extensions.find((e) => e.extensionType === defaultExtensionTypes.ratchet_tree).extensionData, hash: groupInfo.groupContext.treeHash };
};
const sorted = (xs) => [...xs].sort();

test('the leaves read from a published GroupInfo are the members of the room, through adds, removals and joins', async () => {
  const w = wallet(), owner = await newDevice();
  const grant = (d) => w.delegate(d.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const proof = await grant(owner);
  let { room, record } = await createRoom(owner, { account: w.account, room: 'team', proof });
  const shown = () => { const { tree, hash } = published(record); return publishedLeaves(tree, hash); };
  const names = () => sorted(shown().map((l) => l.identity));
  const same = (step) => assert.deepEqual(names(), sorted(room.members), step);
  const commit = async (args) => { ({ room, record } = await commitMembership(room, { ...args, proof })); };
  const join = async (device, resync) => {
    ({ record } = await externalJoin(device, { account: w.account, room: 'team', from: record, proof: await grant(device), ...(resync ? { resync } : {}) }));
    room = await advance(room, record);
  };
  same('created');
  const devices = [];
  // 1 to 10 members fills trees of width 1, 2, 4, 8 and 16.
  for (let i = 0; i < 3; i++) {
    const batch = await Promise.all([newDevice(), newDevice()]);
    devices.push(...batch);
    await commit({ add: batch.map((d) => d.packages[0]) }); same(`added ${i}`);
  }
  for (let i = 0; i < 3; i++) { const d = await newDevice(); devices.push(d); await join(d); same(`joined ${i}`); }
  // Leaves in the middle and at the end leave blanks, and then a narrower tree.
  await commit({ remove: [devices[1].id, devices[4].id] }); same('blanks');
  await join(devices[6], true); same('came back');
  await join(await newDevice()); same('filled a blank');
  await commit({ remove: devices.filter((d, i) => i > 1 && room.members.includes(d.id)).map((d) => d.id) }); same('narrower');
  assert.ok(shown().every((l) => l.key.length === 32));
});

test('a tree that is cut, altered or belongs to another GroupInfo names nobody', async () => {
  const w = wallet(), owner = await newDevice();
  const proof = await w.delegate(owner.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const { room, record } = await createRoom(owner, { account: w.account, room: 'team', proof });
  const before = published(record);
  const next = await commitMembership(room, { add: [(await newDevice()).packages[0]], proof });
  const { tree, hash } = published(next.record);
  assert.equal(publishedLeaves(tree, hash).length, 2);
  assert.equal(publishedLeaves(before.tree, hash), undefined);
  assert.equal(publishedLeaves(tree, before.hash), undefined);
  assert.equal(publishedLeaves(new Uint8Array(0), hash), undefined);
  assert.equal(publishedLeaves(tree.slice(0, -1), hash), undefined);
  assert.equal(publishedLeaves(Uint8Array.from([...tree, 0]), hash), undefined);
  for (let i = 0; i < tree.length; i++) {
    const changed = Uint8Array.from(tree); changed[i] ^= 1;
    assert.equal(publishedLeaves(changed, hash), undefined, `byte ${i}`);
  }
});

test('a tree is read only in its shortest form', async () => {
  const w = wallet(), owner = await newDevice();
  const proof = await w.delegate(owner.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const { record } = await createRoom(owner, { account: w.account, room: 'team', proof });
  const { tree, hash } = published(record);
  assert.equal(tree[0] >> 6, 1, 'a two-byte length');
  const body = tree.slice(2), size = (n) => [0x40 | (n >> 8), n & 0xff];
  assert.equal(publishedLeaves(Uint8Array.from([...size(body.length), ...body]), hash).length, 1);
  assert.equal(publishedLeaves(Uint8Array.from([0x80, 0, body.length >> 8, body.length & 0xff, ...body]), hash), undefined, 'a longer length');
  // The first field of the leaf is a key of 32 bytes.
  assert.deepEqual([...body.slice(0, 3)], [1, 1, 32]);
  assert.equal(publishedLeaves(Uint8Array.from([...size(body.length + 1), 1, 1, 0x40, 32, ...body.slice(3)]), hash), undefined, 'a longer length inside');
  assert.equal(publishedLeaves(Uint8Array.from([...size(body.length + 2), ...body, 0, 0]), hash), undefined, 'blank nodes at the end');
  assert.equal(publishedLeaves(Uint8Array.from([...size(body.length + 1), ...body, 0]), hash), undefined, 'a blank node at the end');
});

test('a published state replaces only an earlier state of the same room and device', async () => {
  const make = async (room, w = wallet(), device) => { const d = device ?? await newDevice(); return { d, proof: await w.delegate(d.id, [{ path: 'rooms/', abilities: MANAGER }]), w, room }; };
  const x = await make('team');
  const { room: before } = await createRoom(x.d, { account: x.w.account, room: 'team', proof: x.proof });
  const { room: after } = await commitMembership(before, { proof: x.proof });
  const others = [await make('other', x.w, x.d), await make('team', wallet(), x.d), await make('team', x.w)];
  for (const o of others) {
    const { room } = await createRoom(o.d, { account: o.w.account, room: o.room, proof: o.proof });
    const { room: next } = await commitMembership(room, { proof: o.proof });
    assert.throws(() => keepPublished(before, next), /another room or device/);
  }
  for (const old of [before, after]) assert.throws(() => keepPublished(after, old), /not a later one/);
  // The epoch it names is the one its own state is in.
  for (const epoch of [after.epoch + 1, after.epoch - 1]) assert.throws(() => keepPublished(before, { ...after, epoch }), /not a later one/);
  keepPublished(before, after);
  await commitMembership(after, { proof: x.proof });
});
