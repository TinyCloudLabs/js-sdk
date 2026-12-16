// Exercise the published SDK with disposable keys and no network calls.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { NodeWasmBindings, PrivateKeySigner, TinyCloudNode } from '@tinycloud/node-sdk';

const host = 'https://courier.test';

async function signedEnrollment(lib, variant) {
  const wasm = new NodeWasmBindings();
  let wallet, address;
  do {
    wallet = new PrivateKeySigner(randomBytes(32).toString('hex'));
    address = await wallet.getAddress();
  } while (address === address.toLowerCase() || !/[a-f]/.test(address.slice(2)));
  const key = lib.newSessionKey();
  const agentId = lib.newSessionKey().did;
  const spaceId = lib.ownerSpaceId(1, variant === 'lower' ? address.toLowerCase() : address);
  const permissions = lib.agentPermissions(agentId);
  const expectedCount = permissions.reduce((n, p) => n + p.actions.length, 0);
  const kv = Object.fromEntries(permissions.filter(p => p.service === 'tinycloud.kv').map(({ path, actions }) => [path, [...actions]]));
  const hooks = Object.fromEntries(permissions.filter(p => p.service === 'tinycloud.hooks').map(({ path, actions }) => [path, [...actions]]));
  const spaceAbilities = { [spaceId]: { kv, hooks } };
  if (variant === 'extra') kv[permissions[0].path].push('tinycloud.kv/put');
  if (variant === 'split') {
    const other = lib.ownerSpaceId(1, await new PrivateKeySigner(randomBytes(32).toString('hex')).getAddress());
    const path = permissions[2].path;
    spaceAbilities[other] = { kv: { [path]: kv[path] } };
    delete kv[path];
  }
  const prepared = wasm.prepareSession({
    address, chainId: 1, domain: 'courier.test', spaceId, jwk: key.jwk,
    issuedAt: new Date().toISOString(), expirationTime: new Date(Date.now() + 3_600_000).toISOString(),
    abilities: { kv, hooks }, spaceAbilities,
  });
  if (variant === 'constrained') {
    const encoded = prepared.siwe.match(/urn:recap:([A-Za-z0-9_-]+)/)[1];
    const recap = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    const actions = Object.values(recap.att)[0];
    actions[Object.keys(actions)[0]] = [{ maxBytes: 1 }];
    prepared.siwe = prepared.siwe.replace(encoded, Buffer.from(JSON.stringify(recap)).toString('base64url'));
  }
  const signature = await wallet.signMessage(prepared.siwe);
  const { delegationHeader, delegationCid } = wasm.completeSessionSetup({ ...prepared, signature });
  const grant = { delegationHeader, delegationCid, address, chainId: 1, spaceId,
    signature, siwe: prepared.siwe, verificationMethod: key.did + '#' + key.did.slice(8) };
  const spaces = wasm.parseVerifiedRecapFromSiwe(grant.siwe).map(entry => entry.space);
  assert.equal(spaces.length, variant === 'extra' ? expectedCount + 1 : expectedCount);
  assert.equal(new Set(spaces).size, variant === 'split' ? 2 : 1);
  return { grant, key, agentId, host };
}

export async function checkEnrollment(lib, variant) {
  const { grant, key, agentId } = await signedEnrollment(lib, variant);
  const savedFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw Error('Enrollment is offline'); };
  try {
    const open = () => lib.openSession(grant, key, agentId, host, lib.defaultNodeFactory, Date.now());
    if (variant === 'split' || variant === 'extra' || variant === 'constrained') {
      if (variant === 'split') {
        // Both spaces project to the same short name, with the expected actions.
        const probe = await lib.defaultNodeFactory(host);
        await probe.restoreSession({ ...grant, jwk: key.jwk, expiresAt: lib.siweExpiry(grant.siwe).toISOString(), tinycloudHosts: [host] });
        const tuples = rows => rows.flatMap(r => r.actions.map(a => [r.service, r.space, r.path, a])).sort();
        assert.deepEqual(tuples(probe.getVerifiedSessionCapabilities()), tuples(lib.agentPermissions(agentId)));
      }
      await assert.rejects(open, { code: 'grant-scope' });
    } else {
      const { node, installed } = await open();
      assert(node instanceof TinyCloudNode);
      assert.equal(installed.sessionDid, key.did);
      assert.equal(installed.spaceId, grant.spaceId);
      const caps = node.getVerifiedSessionCapabilities();
      const expectedCaps = lib.agentPermissions(agentId).reduce((n, p) => n + p.actions.length, 0);
      assert.equal(caps.length, expectedCaps);
      assert(caps.every(c => c.space === 'agents' && c.actions.length === 1));
    }
  } finally {
    globalThis.fetch = savedFetch;
    assert.equal(calls, 0);
  }
}
