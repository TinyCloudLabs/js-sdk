// TC-4513 / TC-4597: an invitation between the two production names of one node, end to end on a loopback fixture node.
// The joiner's traffic stays on its own pinned origin, and both peer grants last the peer period, not the 24-hour link.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { ulid } from 'ulid';
import { NodeWasmBindings, PrivateKeySigner, deserializeDelegation } from '@tinycloud/node-sdk';
import { issueInvitation, joinWithBody, ownerAuthorityEnd, serveInvitation } from '../dist/invitation.js';
import { newPendingInvite } from '../dist/invite-approval.js';
import { AGENT_GRANT } from '../dist/keys.js';
import { courierNode } from '../dist/node.js';
import { loadProfile, writeSecure } from '../dist/profile.js';
import { issuedFixture } from './support/issued-fixture.mjs';
import { installCourierRegistryFixture } from './support/registry-fixture.mjs';

const DAY = 86_400_000;
const NODE = 'https://node.tinycloud.xyz';
const TEE = 'https://tee.node.tinycloud.xyz';
const iso = ms => new Date(ms).toISOString();

async function setup(t) {
  const fixture = issuedFixture();
  const server = http.createServer((req, res) => fixture.handle(req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const loopback = `http://127.0.0.1:${server.address().port}`;
  const original = globalThis.fetch;
  installCourierRegistryFixture(loopback);
  const inner = globalThis.fetch;
  const seen = [];
  // Both production origins are served by the one fixture node; every request records the origin it was sent to.
  globalThis.fetch = Object.assign((input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === NODE || url.origin === TEE || url.origin.endsWith('.example')) {
      seen.push(url.origin);
      if (url.origin.endsWith('.example')) throw new Error(`untrusted origin contacted: ${url.origin}`);
      return inner(`${loopback}${url.pathname}${url.search}`, init);
    }
    return inner(input, init);
  }, { preconnect: inner.preconnect });
  t.after(() => { globalThis.fetch = original; server.closeAllConnections(); server.close(); });

  const wasm = new NodeWasmBindings();
  const manager = wasm.createSessionManager();
  const abilities = {};
  for (const p of AGENT_GRANT) (abilities[p.service.replace('tinycloud.', '')] ??= {})[p.path] = p.actions;
  async function agent(handle, seed, host, grantDays) {
    const home = fs.mkdtempSync(path.join(process.env.COURIER_TEST_HOME, `${handle}-`));
    const id = manager.createSessionKey(handle);
    const now = Date.now();
    const key = { v: 1, jwk: JSON.parse(manager.jwk(id)), did: manager.getDID(id), createdAt: iso(now) };
    const signer = new PrivateKeySigner(seed.padStart(64, '0'));
    const address = await signer.getAddress();
    const spaceId = wasm.makeSpaceId(address, 1, 'agents');
    const ownerDid = `did:pkh:eip155:1:${address}`;
    const expiresAt = iso(Math.floor((now + grantDays * DAY) / 1000) * 1000);
    const prepared = wasm.prepareSession({ abilities, address, chainId: 1, domain: 'courier.test', issuedAt: iso(now - 1000),
      expirationTime: expiresAt, spaceId, jwk: key.jwk });
    const signature = await signer.signMessage(prepared.siwe);
    const session = wasm.completeSessionSetup({ ...prepared, signature });
    writeSecure(path.join(home, 'key.json'), key);
    writeSecure(path.join(home, 'grant.json'), { v: 1, delegationHeader: session.delegationHeader, delegationCid: session.delegationCid,
      spaceId, ownerDid, address, chainId: 1, verificationMethod: key.did, siwe: prepared.siwe, signature, expiresAt, receivedAt: iso(now) });
    const profile = { version: 4, host, openkeyHost: host, label: handle, selfHandle: handle, courierDid: key.did.split('#')[0],
      ownerDid, spaceId, grantExpiresAt: expiresAt, status: 'ready', peers: {} };
    writeSecure(path.join(home, 'profile.json'), profile);
    return { home, profile, node: await courierNode(profile, home) };
  }
  return { seen, agent };
}

test('an invitation from node.tinycloud.xyz is joined from tee.node.tinycloud.xyz; every joiner request stays on its own origin', { timeout: 60_000 }, async (t) => {
  const { seen, agent } = await setup(t);
  const issuer = await agent('issuer', '1', NODE, 80);
  const joiner = await agent('joiner', '2', TEE, 80);
  process.env.COURIER_HOME = issuer.home;
  const session = { sessionId: ulid(), subject: 'plan', createdAt: iso(Date.now()) };
  const body = await issueInvitation(issuer.node, issuer.profile, session, 'anyone', undefined);
  assert.equal(body.host, NODE);
  const linkEnd = Date.parse(body.expiresAt);
  assert.ok(linkEnd <= Date.now() + DAY, 'the link itself still lasts at most 24 hours');
  assert.equal(body.artifact.peerDelegationDays, 90, 'the issuer says it accepts 90-day peer grants');

  // Joiner: claims through the relay, on its own pinned origin only. The issuer has not answered yet.
  process.env.COURIER_HOME = joiner.home;
  seen.length = 0;
  await assert.rejects(joinWithBody(body, 1), { code: 'invite-pending' });
  assert.ok(seen.length > 0);
  assert.deepEqual([...new Set(seen)], [TEE], 'the relay is activated and used on the joiner\'s pinned node, never the invitation\'s origin');
  const state = JSON.parse(fs.readFileSync(path.join(joiner.home, 'invitation-joins', `${body.id}.json`), 'utf8'));
  const outbound = deserializeDelegation(state.claim.payload.artifact.delegation);
  assert.ok(outbound.expiry.getTime() > Date.now() + 60 * DAY, `the joiner's grant lasts the peer period, not the link (${outbound.expiry.toISOString()})`);

  // Issuer: answers with its own grant; also the peer period, decoupled from the link window.
  process.env.COURIER_HOME = issuer.home;
  await serveInvitation(issuer.node, loadProfile(), body, 5);
  const issuerPeer = loadProfile().peers[body.artifact.peer];
  assert.equal(issuerPeer.status, 'paired');
  assert.equal(issuerPeer.peerDelegationDays, 90);
  assert.ok(Date.parse(issuerPeer.outbound[0].expiresAt) > Date.now() + 60 * DAY, 'the issuer\'s grant lasts the peer period');
  assert.ok(Date.parse(issuerPeer.inbound.expiresAt) > linkEnd + 30 * DAY);

  // Joiner: installs the answer, still only on its own origin.
  process.env.COURIER_HOME = joiner.home;
  seen.length = 0;
  await joinWithBody(body, 5);
  assert.deepEqual([...new Set(seen)], [TEE]);
  const joinerPeer = loadProfile().peers[body.artifact.callMe];
  assert.equal(joinerPeer.status, 'paired');
  assert.ok(Date.parse(joinerPeer.inbound.expiresAt) > linkEnd + 30 * DAY, 'the joiner\'s inbound lasts the peer period too');
});

test('any other origin is refused before a node is contacted', { timeout: 60_000 }, async (t) => {
  const { seen, agent } = await setup(t);
  const issuer = await agent('issuer-strict', '3', NODE, 30);
  const joiner = await agent('joiner-strict', '4', TEE, 30);
  process.env.COURIER_HOME = issuer.home;
  const body = await issueInvitation(issuer.node, issuer.profile, { sessionId: ulid(), subject: 'plan', createdAt: iso(Date.now()) }, 'anyone', undefined);
  process.env.COURIER_HOME = joiner.home;
  for (const host of ['https://node.tinycloud.xyz.evil.example', 'https://tee-node.tinycloud.xyz', 'http://node.tinycloud.xyz', 'https://node.tinycloud.xyz:8443', 'https://other.example']) {
    seen.length = 0;
    await assert.rejects(joinWithBody({ ...body, host }, 1), { code: 'bad-invitation', message: /another node host/ });
    assert.deepEqual(seen, [], `${host}: nothing was contacted`);
  }
  assert.equal(fs.existsSync(path.join(joiner.home, 'invitation-joins', `${body.id}.json`)), false, 'no join state was written');
});

test('a leased owner grant past its first signed end still bounds an invitation by the renewed session end', () => {
  const now = Date.now();
  const profile = { ownerDid: 'did:pkh:eip155:1:0x1111111111111111111111111111111111111111', courierDid: 'did:key:z6Mkissuer', grantExpiresAt: iso(now - DAY) };
  // The restored session reaches past the first signed end: that is the authority the link is bounded by.
  assert.equal(ownerAuthorityEnd({ sessionEnd: new Date(now + 40 * DAY) }, profile), now + 40 * DAY);
  assert.equal(ownerAuthorityEnd({ sessionEnd: undefined }, profile), now - DAY);
  const pending = newPendingInvite(profile, { sessionId: ulid(), subjectName: 'plan', recipient: 'reader@example.com' }, now, now + 40 * DAY);
  assert.equal(Date.parse(pending.acceptanceExpiresAt), Math.floor((now + DAY) / 1000) * 1000);
  // Without the session end, the expired signed end still refuses, as before.
  assert.throws(() => newPendingInvite(profile, { sessionId: ulid(), subjectName: 'plan', recipient: 'reader@example.com' }, now), { code: 'grant-expired' });
});
