// TC-4598: a running watcher picks up a newly installed owner grant for the same Courier key and space without a restart;
// a changed key or space still needs one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { NodeWasmBindings, PrivateKeySigner } from '@tinycloud/node-sdk';
import { AGENT_GRANT } from '../dist/keys.js';
import { courierNode } from '../dist/node.js';
import { loadProfile } from '../dist/profile.js';
import { watchOwnerPreflight } from '../dist/interim-runtime.js';

const DAY = 86_400_000;
const wasm = new NodeWasmBindings();
const signer = new PrivateKeySigner('5'.padStart(64, '0'));
let count = 0;

async function grantFor(key, days) {
  const address = await signer.getAddress();
  const spaceId = wasm.makeSpaceId(address, 1, 'agents');
  const abilities = {};
  for (const p of AGENT_GRANT) (abilities[p.service.replace('tinycloud.', '')] ??= {})[p.path] = p.actions;
  const expiresAt = new Date(Math.floor((Date.now() + days * DAY) / 1000) * 1000).toISOString();
  const prepared = wasm.prepareSession({ abilities, address, chainId: 1, domain: 'courier.test', issuedAt: new Date(Date.now() - 1000).toISOString(), expirationTime: expiresAt, spaceId, jwk: key.jwk });
  const signature = await signer.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  const ownerDid = `did:pkh:eip155:1:${address}`;
  return { v: 1, delegationHeader: session.delegationHeader, delegationCid: session.delegationCid, siwe: prepared.siwe, signature, expiresAt, spaceId, ownerDid, address, chainId: 1, verificationMethod: key.did };
}

function newKey() {
  const manager = wasm.createSessionManager(); const id = manager.createSessionKey('courier');
  return { v: 1, jwk: JSON.parse(manager.jwk(id)), did: manager.getDID(id), createdAt: new Date().toISOString() };
}

async function setup(days = 20) {
  const home = path.join(process.env.COURIER_TEST_HOME, `hotswap-${++count}`);
  fs.mkdirSync(home, { mode: 0o700 }); process.env.COURIER_HOME = home;
  const key = newKey();
  const grant = await grantFor(key, days);
  const profile = { version: 4, host: 'https://node.fixture.invalid', openkeyHost: 'https://openkey.fixture.invalid', label: 'a', courierDid: key.did.split('#')[0],
    ownerDid: grant.ownerDid, spaceId: grant.spaceId, grantExpiresAt: grant.expiresAt, status: 'ready', peers: {} };
  const write = (file, value) => fs.writeFileSync(path.join(home, file), JSON.stringify(value), { mode: 0o600 });
  write('profile.json', profile); write('grant.json', grant); write('key.json', key);
  return { home, key, grant, profile, write };
}

async function withoutNetwork(fn) {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('synthetic network unavailable'); };
  try { return await fn(() => calls); } finally { globalThis.fetch = original; }
}

test('a newly installed owner grant for the same key and space is swapped into the running watcher', async () => {
  const f = await setup(10);
  const node = await courierNode(loadProfile());
  assert.equal(node.restorableSession.delegationCid, f.grant.delegationCid);
  assert.equal(await watchOwnerPreflight(node), node, 'nothing changed: the same node');
  const renewed = await grantFor(f.key, 60);
  assert.notEqual(renewed.delegationCid, f.grant.delegationCid);
  f.write('grant.json', renewed);
  await withoutNetwork(async calls => {
    const swapped = await watchOwnerPreflight(node);
    assert.notEqual(swapped, node);
    assert.equal(swapped.restorableSession.delegationCid, renewed.delegationCid);
    assert.equal(swapped.credentialHolderDid, node.credentialHolderDid);
    assert.ok(swapped.sessionEnd.getTime() > node.sessionEnd.getTime());
    assert.equal(calls(), 0, 'the swap restores the new grant locally');
  });
});

test('a rotated key or another space still requires a watcher restart', async () => {
  const f = await setup(10);
  const node = await courierNode(loadProfile());
  // Key rotation: a new key and its own grant are installed under the running watcher.
  const rotated = newKey();
  f.write('key.json', rotated);
  f.write('grant.json', await grantFor(rotated, 30));
  f.write('profile.json', { ...f.profile, courierDid: rotated.did.split('#')[0] });
  await assert.rejects(watchOwnerPreflight(node), { code: 'owner-grant-changed' });
  // Another space under the same key.
  const g = await setup(10);
  const other = await courierNode(loadProfile());
  g.write('grant.json', await grantFor(g.key, 30));
  g.write('profile.json', { ...g.profile, spaceId: g.profile.spaceId.replace(/:agents$/, ':elsewhere') });
  await assert.rejects(watchOwnerPreflight(other), { code: 'owner-grant-changed' });
});

test('a swapped-in grant that has already expired is not used: approval is required', async () => {
  const f = await setup(10);
  const node = await courierNode(loadProfile());
  const expired = await grantFor(f.key, 10);
  f.write('grant.json', { ...expired, expiresAt: new Date(Date.now() - DAY).toISOString() });
  await assert.rejects(watchOwnerPreflight(node), { code: 'approval-required' });
});
