// connect follows the owner's own node from the TinyCloud location registry when --host is not given.
// Runs against the compiled package in dist (npm run build).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3';
import { REGISTRY_NOT_FOUND_BODY, registryOwnerSubjectV1, signLocationRecordV2 } from '@tinycloud/sdk-core';

const here = dirname(fileURLToPath(import.meta.url));
const build = join(here, '..', process.env.COURIER_AGENT_BUILD || 'dist/mls');
const { main } = await import(join(build, 'agent.js'));
const grantLib = await import(join(build, 'agent-grant.js'));
const { ownerRegistryNodes } = await import(join(build, 'owner-node.js'));

const T0 = Date.parse('2026-12-11T00:00:00Z');
const DAY = 86_400_000;
const OWN_NODE = 'https://node.owner.example';
const OTHER_NODE = 'https://node.elsewhere.example';

function randomDid() { return grantLib.ed25519DidKey(ed25519.getPublicKey(ed25519.utils.randomSecretKey())); }

function wallet() {
  const priv = secp256k1.utils.randomSecretKey();
  const pub = secp256k1.getPublicKey(priv, false);
  const address = '0x' + Buffer.from(keccak_256(pub.subarray(1)).subarray(12)).toString('hex');
  return {
    address,
    async signMessage(message) {
      const raw = new TextEncoder().encode(message);
      const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${raw.length}`);
      const digest = keccak_256(new Uint8Array([...prefix, ...raw]));
      const sig = secp256k1.sign(digest, priv, { prehash: false, format: 'recovered' });
      return '0x' + Buffer.from(Uint8Array.from([...sig.subarray(1), sig[0] + 27])).toString('hex');
    },
  };
}

async function signedRecord(owner, urls) {
  const subject = registryOwnerSubjectV1(owner.address);
  return signLocationRecordV2({
    version: 2, subject, nodes: urls.map((url) => ({ did: randomDid(), url })), spaces: [], encryptionNode: null,
    updated_at: '2026-12-01T00:00:00.000Z', sequence: 1,
  }, { type: 'did:pkh', signMessage: (m) => owner.signMessage(m) });
}

/** The location registry, faked: serves `record` for its owner, 404 for everyone else; `down` makes every lookup fail. */
function registry(record, { down = false } = {}) {
  const calls = [];
  const fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    if (down) throw new TypeError('fetch failed');
    if (record && url.endsWith(`/v2/locations/${encodeURIComponent(record.subject.split(':').at(-1))}`)) {
      return new Response(JSON.stringify({ record }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}

function harness(owner, fetch) {
  const home = mkdtempSync(join(tmpdir(), 'mls-owner-node-'));
  const agentId = randomDid();
  const space = `tinycloud:pkh:eip155:1:${owner.address}:agents`;
  const out = [], err = [];
  const nodes = [];
  let stdin = '';
  const deps = {
    env: { COURIER_MLS_HOME: home },
    stdout: (l) => out.push(l), stderr: (l) => err.push(l),
    readStdin: async () => stdin,
    fetch,
    now: () => T0,
    sleep: async () => {},
    kvTransport: () => ({ read: async () => undefined, list: async () => [], create: async () => {} }),
    nodeFactory: async (host) => {
      nodes.push(host);
      return {
        credentialHolderDid: '',
        async restoreSession(s) { this.credentialHolderDid = s.verificationMethod.split('#')[0]; },
        getVerifiedSessionSpaces: () => [space],
        getVerifiedSessionCapabilities: () => grantLib.agentPermissions(agentId).map((p) => ({ ...p, space })),
        kvForSpace: (s) => ({ space: s, get: async () => ({ ok: false, error: { code: 'KV_NOT_FOUND' } }) }),
      };
    },
    agentWorkspace: async (transport, vault) => {
      await vault.save(JSON.stringify({ secret: 'placeholder' }));
      return {
        id: agentId, invitation: () => `invite:${agentId}`, refresh: async () => {}, send: async () => {}, takeWakes: async () => [], close: () => {},
        snapshot: () => ({ me: agentId, connected: true, pending: 0, members: [], channels: [], messages: [] }),
      };
    },
  };
  const run = async (argv) => {
    out.length = 0; err.length = 0;
    const code = await main(argv, { prog: 'courier', deps });
    return { code, out: [...out], err: [...err] };
  };
  const dir = join(home, 'profiles', 'default');
  const connectWith = async (fields, flags = []) => {
    const first = await run(['connect', ...flags]);
    assert.equal(first.code, 0, first.err.join('\n'));
    const key = JSON.parse(readFileSync(join(dir, 'session-key.json'), 'utf8'));
    stdin = JSON.stringify({
      delegationHeader: { Authorization: 'Bearer ucan' }, delegationCid: 'bafy', spaceId: space, address: owner.address, chainId: 1,
      siwe: `example.com wants you to sign in\nExpiration Time: ${new Date(T0 + 30 * DAY).toISOString()}`, signature: '0xsig',
      verificationMethod: `${key.did}#${key.did.slice(8)}`, jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x }, ...fields,
    });
    nodes.length = 0;
    return run(['connect', '--grant', '-', ...flags]);
  };
  const profile = () => JSON.parse(readFileSync(join(dir, 'profile.json'), 'utf8'));
  return { connectWith, profile, nodes, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}

test('a grant approved for the owner\'s registered node moves the profile to that node', async (t) => {
  const owner = wallet();
  const reg = registry(await signedRecord(owner, [OWN_NODE]));
  const h = harness(owner, reg.fetch); t.after(h.cleanup);
  const r = await h.connectWith({ host: OWN_NODE });
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.equal(h.profile().host, OWN_NODE);
  assert.deepEqual([...new Set(h.nodes)], [OWN_NODE]);
  assert.ok(reg.calls.some((u) => u.startsWith('https://registry.tinycloud.xyz/')));
});

test('a grant with no node named follows the owner\'s registered node', async (t) => {
  const owner = wallet();
  const reg = registry(await signedRecord(owner, [OWN_NODE]));
  const h = harness(owner, reg.fetch); t.after(h.cleanup);
  const r = await h.connectWith({});
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.equal(h.profile().host, OWN_NODE);
  assert.deepEqual([...new Set(h.nodes)], [OWN_NODE]);
});

test('an owner registered on the hosted node, or not registered, stays on the hosted node', async (t) => {
  const owner = wallet();
  for (const reg of [registry(await signedRecord(owner, [grantLib.DEFAULT_HOST, OWN_NODE])), registry(undefined), registry(undefined, { down: true })]) {
    const h = harness(owner, reg.fetch); t.after(h.cleanup);
    const r = await h.connectWith({});
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(h.profile().host, grantLib.DEFAULT_HOST);
    assert.deepEqual([...new Set(h.nodes)], [grantLib.DEFAULT_HOST]);
  }
});

test('a grant for a node the owner has not registered is refused', async (t) => {
  const owner = wallet();
  const reg = registry(await signedRecord(owner, [OWN_NODE]));
  const h = harness(owner, reg.fetch); t.after(h.cleanup);
  const r = await h.connectWith({ host: OTHER_NODE });
  assert.equal(r.code, 1);
  assert.match(r.err.join('\n'), /approved for https:\/\/node\.elsewhere\.example/);
  assert.equal(h.profile().host, grantLib.DEFAULT_HOST);
  assert.deepEqual(h.nodes, []);
});

test('a registry record not signed by the owner is ignored', async (t) => {
  const owner = wallet();
  const signed = await signedRecord(owner, [OTHER_NODE]);
  const reg = registry({ ...signed, nodes: signed.nodes.map((n) => ({ ...n, url: OWN_NODE })) });
  const h = harness(owner, reg.fetch); t.after(h.cleanup);
  const r = await h.connectWith({ host: OWN_NODE });
  assert.equal(r.code, 1);
  assert.equal(h.profile().host, grantLib.DEFAULT_HOST);
  assert.deepEqual(h.nodes, []);
  assert.deepEqual((await ownerRegistryNodes(owner.address, { fetch: reg.fetch, env: {} })).nodes, []);
});

test('--host keeps exactly that node and skips the registry', async (t) => {
  const owner = wallet();
  const reg = registry(await signedRecord(owner, [OWN_NODE]));
  const h = harness(owner, reg.fetch); t.after(h.cleanup);
  const r = await h.connectWith({ host: OWN_NODE }, ['--host', OTHER_NODE]);
  assert.equal(r.code, 1);
  assert.match(r.err.join('\n'), /not this profile's node https:\/\/node\.elsewhere\.example/);
  assert.deepEqual(reg.calls, []);

  const pinned = harness(owner, reg.fetch); t.after(pinned.cleanup);
  const ok = await pinned.connectWith({ host: OTHER_NODE }, ['--host', OTHER_NODE]);
  assert.equal(ok.code, 0, ok.err.join('\n'));
  assert.equal(pinned.profile().host, OTHER_NODE);
  assert.deepEqual(reg.calls, []);
});

test('TC_REGISTRY_URL points the lookup at another registry', async () => {
  const owner = wallet();
  const reg = registry(await signedRecord(owner, [OWN_NODE]));
  const found = await ownerRegistryNodes(owner.address, { fetch: reg.fetch, env: { TC_REGISTRY_URL: 'https://registry.test' } });
  assert.deepEqual(found, { status: 'registered', nodes: [OWN_NODE] });
  assert.ok(reg.calls.every((u) => u.startsWith('https://registry.test/')));
});
