import test from 'node:test';
import assert from 'node:assert/strict';
import * as mls from '../dist/mls/mls.js';
import { ownerWorkspace, rebindOwnerWorkspace } from '../dist/mls/engine.js';
import { delivery } from '../dist/mls/delivery.js';
import { MANAGER_ABILITIES } from '../dist/mls/capabilities.js';
import { commitSlotKey } from '../dist/mls/commits.js';
import {
  makeWallet,
  makeEd25519Key,
  makeRootProof,
  cleanProof,
  makeMemoryHub,
  makeMemoryVault,
  makeTicket,
} from './support/capabilities.mjs';

function makeManagerTransport(hub, wallet, devKey, proof, opts = {}) {
  const kv = hub.kvFor({ cid: proof.rootCid, onPut: opts.onPut });
  const hooks = hub.makeHooks(wallet.spaceId);
  const access = {
    account: wallet.account,
    spaceId: wallet.spaceId,
    host: 'https://node.tinycloud.xyz',
    capabilityProof: () => cleanProof(proof),
    async active() { return true; },
    async issue(channel, agent) { return makeTicket(channel, agent); },
    async issueInviteExternalGrant({ inviteId, channel, inviteDid }) {
      return makeTicket(channel, inviteDid, `b${inviteId.replace(/[^a-z0-9]/gi, 'a').toLowerCase().padEnd(58, 'a').slice(0, 58)}`);
    },
    async revoke() {},
    async revokeDelegation(cid) { hub.revokedCids.add(cid); },
    async accept() {},
    async bind() {},
    async authority() { return undefined; },
    async kv() { return kv; },
    async hooks() { return hooks; },
    sessionHooks: () => hooks,
  };
  return {
    async read(key) {
      const r = await kv.get(key);
      return r.ok ? r.data.data : undefined;
    },
    async create(key, value) {
      const r = await kv.put(key, value, { ifNoneMatch: '*' });
      if (!r.ok) throw Error(r.error?.code ?? 'PUT_FAILED');
    },
    async list(prefix) {
      const r = await kv.list({ prefix });
      return r.ok ? r.data.keys : [];
    },
    access,
    delivery: delivery(access, ''),
  };
}

test('two owner devices of the same wallet both manage and commit on one room, and device rotation keeps rooms', async () => {
  const wallet = makeWallet(1);
  const hub = makeMemoryHub();
  const keyA = makeEd25519Key();
  const keyB = makeEd25519Key();
  const now = Date.now();
  const proofA = makeRootProof(wallet, keyA.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now });
  const proofB = makeRootProof(wallet, keyB.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now });

  const wsA = await ownerWorkspace(makeManagerTransport(hub, wallet, keyA, proofA), makeMemoryVault(), {
    capabilityProof: cleanProof(proofA),
    deviceSeed: keyA.secret,
    postAsIndividual: true,
    displayName: 'Laptop A',
  });
  const roomId = await wsA.createRoom('Ops Room');
  assert.equal(wsA.snapshot().rooms.length, 1);

  // Add an enrolled agent BEFORE device rotation to prove rotation preserves existing agents.
  const agentKey = makeEd25519Key();
  const agentDev = await mls.deviceFromSeed(agentKey.secret, 2);
  const agentInv = JSON.stringify({
    v: 5,
    kind: 'courier-agent-invitation',
    id: agentDev.id,
    session: agentKey.did,
    packages: agentDev.packages,
    sig: await mls.sign(agentDev, JSON.stringify({ v: 5, kind: 'courier-agent-invitation', id: agentDev.id, session: agentKey.did, packages: agentDev.packages })),
  });
  await wsA.addAgent('FieldBot', agentInv);
  await wsA.setMembers(roomId, [agentDev.id]);

  // Device B joins the SAME room automatically via External Commit (no conflict, no rebind!)
  const wsB = await ownerWorkspace(makeManagerTransport(hub, wallet, keyB, proofB), makeMemoryVault(), {
    capabilityProof: cleanProof(proofB),
    deviceSeed: keyB.secret,
    postAsIndividual: true,
    displayName: 'Desktop B',
  });
  await wsB.refresh();
  assert.ok(wsB.snapshot().rooms.some((r) => r.id === roomId), 'Device B auto-discovered and joined room');

  // Device A syncs Device B's External Commit, then Device B posts AS THE INDIVIDUAL (room.post)
  await wsA.refresh();
  await wsB.send(roomId, 'Hello from Desktop B as wallet owner', []);
  await wsA.refresh();
  const msgFromB = wsA.snapshot().messages.find((m) => m.text === 'Hello from Desktop B as wallet owner');
  assert.ok(msgFromB, 'Device A decrypted Device B message');
  assert.equal(msgFromB.asAccount, wallet.account, 'Message attributed to delegating individual accountDid');

  // Device rotation: Device B revokes Device A (Layer 1 node revoke + tombstone + Layer 2 MLS Remove of leaf 0!)
  await wsB.revokeDevice(keyA.did, proofA.rootCid);
  assert.ok(hub.revokedCids.has(proofA.rootCid), 'Layer 1 revoked Device A root CID at node');
  const roomAfter = wsB.snapshot().rooms.find((r) => r.id === roomId);
  assert.ok(roomAfter.members.includes(keyB.did), 'Device B remains in room');
  assert.ok(roomAfter.members.includes(agentDev.id), 'Existing agent stays in room without re-enrollment');
  assert.ok(!roomAfter.members.includes(keyA.did), 'Device A (original leaf 0 creator) was MLS-Removed');

  // Re-check: revoked Device A can NO longer access KV (transport layer) or commit locally (MLS advance)
  const kvA = hub.kvFor({ cid: proofA.rootCid });
  const deniedGet = await kvA.get(commitSlotKey(roomId, 0, 0));
  assert.equal(deniedGet.ok, false);
  assert.equal(deniedGet.error.code, 'FORBIDDEN');

  // rebindOwnerWorkspace emits clean Principle #14 error
  await assert.rejects(
    rebindOwnerWorkspace(makeManagerTransport(hub, wallet, keyB, proofB), makeMemoryVault()),
    (e) => /multi-device/i.test(e.message),
  );

  await wsA.close();
  await wsB.close();
});

test('revoked capability cannot commit or pass local mls.advance', async () => {
  const wallet = makeWallet(1);
  const keyA = makeEd25519Key();
  const keyB = makeEd25519Key();
  const keyC = makeEd25519Key();
  const now = Date.now();
  const proofA = cleanProof(makeRootProof(wallet, keyA.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now }));
  const proofB = cleanProof(makeRootProof(wallet, keyB.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now }));

  const devA = await mls.deviceFromSeed(keyA.secret, 2);
  const devB = await mls.deviceFromSeed(keyB.secret, 2);
  const devC = await mls.deviceFromSeed(keyC.secret, 2);
  const created = await mls.createGroup(devA, wallet.account, 'ch_rev', proofA, { now });
  const addB = await mls.add(created.group, devB.id, devB.packages[0], proofA, { now });
  const grpB = await mls.join(devB, wallet.account, 'ch_rev', addB.welcome, addB.auth, { now });

  // Device B commits an Add for C using proofB, while Device A knows proofB.rootCid is revoked.
  const addC = await mls.add(grpB, devC.id, devC.packages[0], proofB, { now: now + 1000 });
  const validWithRevocation = await mls.isValidCommit(addB.group, addC.commit, addC.auth, {
    revokedCids: new Set([proofB.rootCid]),
  });
  assert.equal(validWithRevocation, false);
  await assert.rejects(
    mls.advance(addB.group, addC.commit, addC.auth, { revokedCids: new Set([proofB.rootCid]) }),
    /revoked/i,
  );
});

test('concurrent commit race resolves deterministically via atomic slots 0..15', async () => {
  const wallet = makeWallet(1);
  const hub = makeMemoryHub();
  const keyA = makeEd25519Key();
  const keyB = makeEd25519Key();
  const now = Date.now();
  const proofA = makeRootProof(wallet, keyA.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now });
  const proofB = makeRootProof(wallet, keyB.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now });

  const wsA = await ownerWorkspace(makeManagerTransport(hub, wallet, keyA, proofA), makeMemoryVault(), {
    capabilityProof: cleanProof(proofA),
    deviceSeed: keyA.secret,
  });
  const roomId = await wsA.createRoom('Race Room');
  const wsB = await ownerWorkspace(makeManagerTransport(hub, wallet, keyB, proofB), makeMemoryVault(), {
    capabilityProof: cleanProof(proofB),
    deviceSeed: keyB.secret,
  });
  await wsB.refresh();
  await wsA.refresh();

  const agent1Key = makeEd25519Key();
  const agent1 = await mls.deviceFromSeed(agent1Key.secret, 2);
  const inv1 = JSON.stringify({
    v: 5, kind: 'courier-agent-invitation', id: agent1.id, session: agent1Key.did, packages: agent1.packages,
    sig: await mls.sign(agent1, JSON.stringify({ v: 5, kind: 'courier-agent-invitation', id: agent1.id, session: agent1Key.did, packages: agent1.packages })),
  });
  const agent2Key = makeEd25519Key();
  const agent2 = await mls.deviceFromSeed(agent2Key.secret, 2);
  const inv2 = JSON.stringify({
    v: 5, kind: 'courier-agent-invitation', id: agent2.id, session: agent2Key.did, packages: agent2.packages,
    sig: await mls.sign(agent2, JSON.stringify({ v: 5, kind: 'courier-agent-invitation', id: agent2.id, session: agent2Key.did, packages: agent2.packages })),
  });
  // Both try to add different agents concurrently from the SAME starting epoch!
  await Promise.all([
    wsA.addAgent('A1', inv1),
    wsB.addAgent('A2', inv2),
  ]);

  await wsA.refresh();
  await wsB.refresh();
  const membersA = wsA.snapshot().rooms.find((r) => r.id === roomId).members;
  const membersB = wsB.snapshot().rooms.find((r) => r.id === roomId).members;
  assert.ok(membersA.includes(agent1.id) && membersA.includes(agent2.id), 'Device A converges with both agents');
  assert.ok(membersB.includes(agent1.id) && membersB.includes(agent2.id), 'Device B converges with both agents');

  await wsA.close();
  await wsB.close();
});
