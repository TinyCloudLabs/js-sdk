// Run against an isolated loopback node, e.g. TC_COURIER_HEADLESS_NODE_BIN=/path/to/tinycloud.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { TinyCloudNode, NodeWasmBindings, PrivateKeySigner, activateValidatedRuntimeDelegation, deserializeDelegation } from '@tinycloud/node-sdk';
import { activateSessionWithHost } from '@tinycloud/sdk-core';
import { ulid } from 'ulid';
import {
  acceptPairing, acknowledgeInbound, finalizePairing, listInbound, peerReference, sendMessage, unpair,
  AGENT_GRANT, buildMessage, EXT, k, nodeOpts, peerReadPermissions,
} from '@tinycloud/courier';
import { managerPermissions, MANAGER_PRESET } from '../dist/mls/agent-grant.js';
import { privateKeyToAccount } from 'viem/accounts';
import { courierRegistryFixtureEnv, installCourierRegistryFixture } from './support/registry-fixture.mjs';

const exec = promisify(execFile);
const bin = process.env.TC_COURIER_HEADLESS_NODE_BIN;
const cli = new URL('./support/legacy-cli.mjs', import.meta.url).pathname;
const bundledCli = new URL('../../cli/dist/index.js', import.meta.url).pathname;
const full = { prefix: '' };

/** Fresh reads and durable checkpoints, including after a rejected operation. */
function scopedStore() {
  const queues = new Map();
  const records = new Map();
  return {
    transaction(scope, operation) {
      const key = JSON.stringify([scope.ownerDid, scope.courierDid, scope.spaceId, scope.host]);
      const current = queues.get(key) ?? Promise.resolve();
      const ledger = records.get(key) ?? new Map();
      records.set(key, ledger);
      const pending = current.then(() => operation({
        get: async handle => structuredClone(ledger.get(handle)),
        save: async (handle, value) => value === undefined ? ledger.delete(handle) : void ledger.set(handle, structuredClone(value)),
      }));
      queues.set(key, pending.catch(() => {}));
      return pending;
    },
  };
}

function replyFor(peer, threadId, inReplyTo) {
  return { inReplyTo, idempotencyKey: createHash('sha256').update(JSON.stringify([peer.peerDid, threadId, inReplyTo])).digest('hex') };
}

test('public Courier API: Bun/Node loopback pairs, replies once and isolates two owners through unpair recovery', { skip: !bin, timeout: 120000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(process.env.COURIER_TEST_HOME, 'headless-'));
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const host = `http://127.0.0.1:${port}`;
  const log = fs.openSync(path.join(root, 'node.log'), 'w', 0o600);
  const node = spawn(bin, ['serve'], { cwd: root, env: {
    ...process.env, HOME: root, TC_HOME: root, COURIER_HOME: root,
    TINYCLOUD_STORAGE__DATADIR: path.join(root, 'db'), TINYCLOUD_PORT: String(port), TINYCLOUD_ADDRESS: '127.0.0.1',
    ROCKET_PORT: String(port), ROCKET_ADDRESS: '127.0.0.1', TINYCLOUD_KEYS__TYPE: 'Static', TINYCLOUD_KEYS__SECRET: randomBytes(48).toString('base64url'),
  }, stdio: ['ignore', log, log] });
  t.after(async () => {
    if (node.exitCode === null && node.signalCode === null) {
      const exited = new Promise(resolve => node.once('exit', resolve));
      node.kill('SIGTERM');
      await exited;
    }
    fs.closeSync(log);
  });
  let healthy = false;
  for (let i = 0; i < 200; i++) {
    try { healthy = (await fetch(`${host}/healthz`)).ok; } catch { /* node starting */ }
    if (healthy || node.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(healthy, 'fixture Node did not become healthy');
  assert.ok((await (await fetch(`${host}/info`)).json()).features.includes('delegation-issued-query-v1'));
  const previousFetch = globalThis.fetch;
  installCourierRegistryFixture(host);
  t.after(() => { globalThis.fetch = previousFetch; });
  const oldCourierHome = process.env.COURIER_HOME;
  // Any accidental call to Courier's CLI profile layer fails its own home fence.
  process.env.COURIER_HOME = '/proc/courier-headless-must-not-read';
  t.after(() => { process.env.COURIER_HOME = oldCourierHome; });

  const store = scopedStore();
  const wasm = new NodeWasmBindings();
  async function identity(name, cliProfile = false) {
    const privateKey = randomBytes(32).toString('hex');
    const owner = new TinyCloudNode({ ...nodeOpts(host), privateKey, autoCreateSpace: true, manifest: {
      app_id: 'xyz.tinycloud.courier', name: 'Local headless fixture', space: 'agents', prefix: 'xyz.tinycloud.courier', defaults: false, includePublicSpace: false, expiry: '2h',
      permissions: [{ service: 'tinycloud.kv', path: '/', actions: ['get', 'put', 'list', 'del', 'metadata'] }, { service: 'tinycloud.hooks', path: 'kv/xyz.tinycloud.courier/', actions: ['subscribe'], skipPrefix: true }],
    } });
    await owner.signIn();
    const spaceId = owner.spaceId;
    const manager = wasm.createSessionManager();
    const keyId = manager.createSessionKey(name);
    const key = { v: 1, jwk: JSON.parse(manager.jwk(keyId)), did: manager.getDID(keyId), createdAt: new Date().toISOString() };
    const signer = new PrivateKeySigner(privateKey);
    const address = await signer.getAddress();
    const abilities = {};
    for (const p of AGENT_GRANT) (abilities[p.service.replace('tinycloud.', '')] ??= {})[p.path] = p.actions;
    const expiresAt = new Date(Date.now() + 3600000).toISOString();
    const prepared = wasm.prepareSession({ abilities, address, chainId: 1, domain: 'courier.local.test', issuedAt: new Date().toISOString(), expirationTime: expiresAt, spaceId, jwk: key.jwk });
    const signature = await signer.signMessage(prepared.siwe);
    const session = wasm.completeSessionSetup({ ...prepared, signature });
    assert.ok((await activateSessionWithHost(host, session.delegationHeader)).success);
    const ownerDid = `did:pkh:eip155:1:${address}`;
    const courierDid = key.did.split('#')[0];
    const grant = { v: 1, delegationHeader: session.delegationHeader, delegationCid: session.delegationCid, spaceId, ownerDid, address, chainId: 1, siwe: prepared.siwe, signature, verificationMethod: key.did, expiresAt, receivedAt: new Date().toISOString() };
    const createReader = async () => {
      const holder = new TinyCloudNode({ ...nodeOpts(host), fetch: (url, init) => globalThis.fetch(url, init) });
      await holder.restoreSession({ ...grant, jwk: key.jwk, tinycloudHosts: [host] });
      return holder;
    };
    const home = path.join(root, name);
    if (cliProfile) {
      const profile = { version: 3, host, openkeyHost: host, label: name, selfHandle: name, courierDid, ownerDid, spaceId, grantExpiresAt: expiresAt, status: 'ready', peers: {} };
      fs.mkdirSync(home, { mode: 0o700 });
      for (const [file, body] of [['profile.json', profile], ['key.json', key], ['grant.json', grant]]) fs.writeFileSync(path.join(home, file), JSON.stringify(body), { mode: 0o600 });
    }
    return { host, ownerDid, courierDid, node: await createReader(), createReader, store, label: name, home, spaceId };
  }
  const [one, two, initiator] = await Promise.all([identity('first'), identity('second'), identity('remote', true)]);
  const invoke = async (...args) => JSON.parse((await exec(process.env.NODE_BINARY ?? 'node', [cli, ...args], {
    env: courierRegistryFixtureEnv(initiator.home, host), timeout: 30000,
  })).stdout);
  const A = await invoke('pair', 'start', 'owner-one', '--call-me', 'remote');
  const A2 = await invoke('pair', 'start', 'owner-two', '--call-me', 'remote');
  const { challengeVersion, ...legacyA } = A;
  await assert.rejects(acceptPairing(one, JSON.stringify(legacyA)), { code: 'courier-update-required' });
  await assert.rejects(acceptPairing(one, JSON.stringify({ ...A, callMe: '../other' })), { code: 'bad-artifact' });
  const delegateTo = two.node.delegateTo;
  let issuedCid;
  two.node.delegateTo = async (...args) => {
    issuedCid = (await delegateTo.apply(two.node, args)).delegation.cid;
    throw new Error('fixture lost activation acknowledgment');
  };
  let pending;
  try {
    [pending] = await Promise.all([
      acceptPairing(one, JSON.stringify(A)),
      assert.rejects(acceptPairing(two, JSON.stringify(A2)), /lost activation acknowledgment/),
    ]);
  } finally {
    two.node.delegateTo = delegateTo;
  }
  const pending2 = await acceptPairing(two, JSON.stringify(A2));
  assert.equal(deserializeDelegation(JSON.parse(pending2.artifactB).delegation).cid, issuedCid);
  assert.deepEqual(await acceptPairing(one, JSON.stringify(A)), pending);
  assert.equal(pending.handle, pending2.handle);
  assert.notEqual(pending.pairingId, pending2.pairingId);
  assert.ok(pending.expiresAt <= Date.now() + 15 * 60_000);
  await assert.rejects(listInbound(one, pending), { code: 'not-paired' });

  const C = await invoke('pair', 'accept', pending.artifactB);
  const C2 = await invoke('pair', 'accept', pending2.artifactB);
  const { completion, ...unsignedC } = C;
  await assert.rejects(finalizePairing(one, pending, JSON.stringify(unsignedC)), { code: 'bad-artifact' });
  await assert.rejects(finalizePairing(two, pending2, JSON.stringify(C)), { code: 'bad-artifact' });
  await assert.rejects(finalizePairing(one, pending, JSON.stringify({ ...C, completion: { ...completion, x: C2.completion.x.replace(/^./, C2.completion.x[0] === 'A' ? 'B' : 'A') } })), { code: 'bad-artifact' });
  const [paired, paired2] = await Promise.all([
    finalizePairing(one, pending, JSON.stringify(C)),
    finalizePairing(two, pending2, JSON.stringify(C2)),
    assert.rejects(finalizePairing(one, pending, JSON.stringify(C)), { code: 'not-pending' }),
  ]);
  await assert.rejects(listInbound(one, paired2), { code: 'peer-changed' });
  await assert.rejects(listInbound({ ...one, node: two.node }, paired), { code: 'bad-grant' });
  await assert.rejects(listInbound({ ...one, host: 'http://127.0.0.1:9' }, paired), { code: 'host-mismatch' });
  await assert.rejects(listInbound({ ...one, createReader: two.createReader }, paired), { code: 'bad-grant' });

  const ask = await invoke('send', 'owner-one', '--new', 'A question', '--intent', 'ask', '--text', 'Scope one?');
  const info = await invoke('send', 'owner-one', '--thread', ask.threadId, '--intent', 'inform', '--text', 'No reply please');
  const request = await invoke('send', 'owner-two', '--new', 'A request', '--intent', 'request', '--text', 'Perform an action');
  const fake = buildMessage({ threadId: ask.threadId, from: { owner: initiator.ownerDid, agent: two.courierDid }, role: 'ROLE_USER', intent: 'ask', text: 'Wrong declared sender' });
  assert.ok((await initiator.node.kv.put(k.msg('owner-one', ask.threadId, fake.messageId), fake, { ...full, ifNoneMatch: '*' })).ok);
  const [incoming, incoming2] = await Promise.all([listInbound(one, paired), listInbound(two, paired2)]);
  assert.deepEqual(incoming.map(item => item.messageId), [ask.messageId, info.messageId]);
  assert.equal(incoming[0].text, 'Scope one?');
  assert.deepEqual(incoming2.map(item => item.intent), ['request']);
  await assert.rejects(sendMessage(one, paired, request.threadId, 'wrong thread', replyFor(paired, request.threadId, ask.messageId)), { code: 'bad-reply' });
  await assert.rejects(sendMessage(two, paired2, ask.threadId, 'wrong peer scope', replyFor(paired2, ask.threadId, ask.messageId)), { code: 'bad-reply' });
  await assert.rejects(sendMessage(one, paired, ask.threadId, 'mismatched sender', replyFor(paired, ask.threadId, fake.messageId)), { code: 'bad-reply' });
  await assert.rejects(sendMessage(one, paired, ask.threadId, 'must stay silent', replyFor(paired, ask.threadId, info.messageId)), { code: 'bad-reply' });
  await acknowledgeInbound(one, paired, incoming);
  assert.deepEqual(await listInbound(one, paired), []);

  const own = one.node.kv;
  const put = own.put;
  own.put = async (key, value, options) => {
    const result = await put.call(own, key, value, options);
    if (key.startsWith(k.msgPrefix('remote', ask.threadId)) && result.ok) throw new Error('fixture lost reply acknowledgment');
    return result;
  };
  const evidence = replyFor(paired, ask.threadId, ask.messageId);
  try {
    await assert.rejects(sendMessage(one, paired, ask.threadId, 'Owner one reply', evidence), /lost reply acknowledgment/);
  } finally {
    own.put = put;
  }
  const resumed = await sendMessage(one, paired, ask.threadId, 'Owner one reply', evidence);
  await assert.rejects(sendMessage(one, paired, ask.threadId, 'changed body', evidence), { code: 'conflict' });
  const refused = await sendMessage(two, paired2, request.threadId, 'I cannot perform actions.', replyFor(paired2, request.threadId, request.messageId));
  const inbox = await invoke('inbox', '--json');
  assert.deepEqual(inbox.items.filter(item => item.threadId === ask.threadId).map(item => [item.peer, item.messageId, item.text]), [['owner-one', resumed.messageId, 'Owner one reply']]);
  assert.deepEqual(inbox.items.filter(item => item.threadId === request.threadId).map(item => [item.peer, item.messageId, item.text]), [['owner-two', refused.messageId, 'I cannot perform actions.']]);
  const replyWire = await own.get(k.msg('remote', ask.threadId, resumed.messageId), full);
  assert.ok(replyWire.ok);
  // Courier's contract (store.ts getJson): a JSON value may come back from the Node as JSON text.
  const replyBody = typeof replyWire.data.data === 'string' ? JSON.parse(replyWire.data.data) : replyWire.data.data;
  assert.equal(replyBody.metadata[EXT].inReplyTo, ask.messageId);

  // Inventory must include exact unrecorded siblings, but never touch other mailboxes or the other owner.
  const sibling = (await one.node.delegateTo(initiator.courierDid, peerReadPermissions('remote', one.spaceId), { expiry: '20m', requireActivation: true })).delegation;
  const other = (await one.node.delegateTo(initiator.courierDid, peerReadPermissions('unrelated', one.spaceId), { expiry: '20m', requireActivation: true })).delegation;
  assert.ok((await own.put(`${k.toPeer('unrelated')}proof`, 'keep', full)).ok);
  const manager = one.node.delegationManager;
  const revoke = manager.revokeIssued;
  let attempts = 0;
  manager.revokeIssued = async cid => ++attempts === 2 ? { ok: false, error: { code: 'NETWORK_ERROR' } } : revoke.call(manager, cid);
  try {
    await assert.rejects(unpair(one, paired), { code: 'revoke-failed' });
  } finally {
    manager.revokeIssued = revoke;
  }
  await assert.rejects(listInbound(one, paired), { code: 'not-paired' });
  await assert.rejects(sendMessage(one, paired, ask.threadId, 'No write after latch', evidence), { code: 'not-paired' });
  await unpair(one, paired);
  const grants = await manager.queryAllIssued({ space: one.spaceId });
  assert.ok(grants.ok);
  for (const cid of [sibling.cid, deserializeDelegation(JSON.parse(pending.artifactB).delegation).cid]) {
    assert.equal(grants.data.find(grant => grant.cid === cid)?.status, 'revoked');
  }
  assert.equal(grants.data.find(grant => grant.cid === other.cid)?.status, 'active');
  assert.ok((await own.get(`${k.toPeer('unrelated')}proof`, full)).ok);
  const reader = await initiator.createReader();
  const oldGrant = deserializeDelegation(JSON.parse(pending.artifactB).delegation);
  let denied = false;
  try {
    await activateValidatedRuntimeDelegation(reader, oldGrant, { host });
    denied = !(await reader.kvForSpace(one.spaceId).get(k.msg('remote', ask.threadId, resumed.messageId), full)).ok;
  } catch { denied = true; }
  assert.ok(denied, 'the intended peer loses its node-side grant');
  await assert.rejects(listInbound(one, paired), { code: 'not-paired' });
  assert.equal((await listInbound(two, paired2))[0].messageId, request.messageId);
  const replacement = await acceptPairing(one, JSON.stringify(A));
  await assert.rejects(finalizePairing(one, replacement, JSON.stringify(C)), { code: 'bad-artifact' });
  await unpair(one, replacement);

  // Preparation saved but activation never reached the node: retries refuse, and the stored record's reference unpairs it.
  const unsent = one.node.delegateTo;
  one.node.delegateTo = (did, permissions, options) => unsent.call(one.node, did, permissions, {
    ...options, onPrepared: async prepared => { await options.onPrepared(prepared); throw new Error('fixture activation never sent'); },
  });
  try {
    await assert.rejects(acceptPairing(one, JSON.stringify(A)), /activation never sent/);
  } finally {
    one.node.delegateTo = unsent;
  }
  await assert.rejects(acceptPairing(one, JSON.stringify(A)), { code: 'pair-pending' });
  const scope = { ownerDid: one.ownerDid.toLowerCase(), courierDid: one.courierDid, spaceId: one.spaceId, host: one.host };
  const stranded = await one.store.transaction(scope, tx => tx.get('remote'));
  assert.equal(stranded?.phase, 'pending');
  await unpair(one, peerReference(stranded));
  const fresh = await acceptPairing(one, JSON.stringify(A));
  assert.notEqual(fresh.pairingId, stranded.pairingId);
  await unpair(one, fresh);

  // A live grant from an earlier use of the handle, recorded nowhere, blocks reuse until it is revoked; accept never revokes it.
  const leftover = (await one.node.delegateTo(initiator.courierDid, peerReadPermissions('remote', one.spaceId), { expiry: '20m', requireActivation: true })).delegation;
  await assert.rejects(acceptPairing(one, JSON.stringify(A)), { code: 'mailbox-in-use' });
  const stillLive = await manager.queryAllIssued({ space: one.spaceId });
  assert.equal(stillLive.ok && stillLive.data.find(grant => grant.cid === leftover.cid)?.status, 'active');
  assert.ok((await manager.revokeIssued(leftover.cid)).ok);
  await unpair(one, await acceptPairing(one, JSON.stringify(A)));
});

test('bundled CLI on a loopback node: one approval, room, anyone and wallet links, guests join with nobody online, posts and wakes', { skip: !bin, timeout: 120000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(process.env.COURIER_TEST_HOME, 'bundled-guide-'));
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const host = `http://127.0.0.1:${port}`;
  const log = fs.openSync(path.join(root, 'node.log'), 'w', 0o600);
  const node = spawn(bin, ['serve'], { cwd: root, env: {
    ...process.env, HOME: root, TC_HOME: root, COURIER_HOME: root,
    TINYCLOUD_STORAGE__DATADIR: path.join(root, 'db'), TINYCLOUD_PORT: String(port), TINYCLOUD_ADDRESS: '127.0.0.1',
    ROCKET_PORT: String(port), ROCKET_ADDRESS: '127.0.0.1', TINYCLOUD_KEYS__TYPE: 'Static', TINYCLOUD_KEYS__SECRET: randomBytes(48).toString('base64url'),
  }, stdio: ['ignore', log, log] });
  t.after(async () => {
    if (node.exitCode === null && node.signalCode === null) {
      const exited = new Promise(resolve => node.once('exit', resolve));
      node.kill('SIGTERM');
      await exited;
    }
    fs.closeSync(log);
  });
  let healthy = false;
  for (let i = 0; i < 200; i++) {
    try { healthy = (await fetch(`${host}/healthz`)).ok; } catch { /* node starting */ }
    if (healthy || node.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(healthy, 'fixture Node did not become healthy');
  const previousFetch = globalThis.fetch;
  installCourierRegistryFixture(host);
  t.after(() => { globalThis.fetch = previousFetch; });

  const cliHome = path.join(root, 'cli-home');
  fs.mkdirSync(cliHome, { mode: 0o700 });
  const runBundled = (args, stdin) => new Promise((resolve, reject) => {
    const baseEnv = courierRegistryFixtureEnv(cliHome, host);
    const child = spawn(process.execPath, [bundledCli, 'courier', ...args], {
      cwd: root,
      stdio: [typeof stdin === 'number' ? stdin : 'pipe', 'pipe', 'pipe'],
      env: { ...baseEnv, CI: '1', TC_NO_AUTO_UPDATE: '1', NO_COLOR: '1' },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} reject(new Error(`Timeout: ${args.join(' ')}\n${stderr}`)); }, 30_000);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, stdout, stderr }); });
    child.stdin?.end(stdin);
  });

  // Bootstrap owner TinyCloud account on loopback node
  const ownerPriv = randomBytes(32).toString('hex');
  const ownerNode = new TinyCloudNode({ ...nodeOpts(host), privateKey: ownerPriv, autoCreateSpace: true, manifest: {
    app_id: 'xyz.tinycloud.courier', name: 'Bundled Guide Proof', space: 'agents', prefix: 'xyz.tinycloud.courier', defaults: false, includePublicSpace: false, expiry: '2h',
    permissions: [{ service: 'tinycloud.kv', path: '/', actions: ['get', 'put', 'list', 'sync', 'del', 'metadata'] }, { service: 'tinycloud.hooks', path: 'kv/xyz.tinycloud.courier/', actions: ['subscribe'], skipPrefix: true }],
  } });
  await ownerNode.signIn();
  const spaceId = ownerNode.spaceId;
  const wasm = new NodeWasmBindings();
  const signer = new PrivateKeySigner(ownerPriv);

  async function mintOpenKeyGrantForKey(key, perms) {
    const mapped = perms.map((p) => ({ ...p, space: spaceId }));
    const abilities = {};
    for (const p of mapped) (abilities[p.service.replace('tinycloud.', '')] ??= {})[p.path] = p.actions;
    const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const prepared = wasm.prepareSession({
      abilities, address: ownerNode.address, chainId: 1, domain: 'courier.tinycloud.xyz',
      issuedAt: new Date().toISOString(), expirationTime: expiresAt, spaceId, jwk: key.jwk,
    });
    const signature = await signer.signMessage(prepared.siwe);
    const session = wasm.completeSessionSetup({ ...prepared, signature });
    assert.equal((await activateSessionWithHost(host, session.delegationHeader)).success, true);
    return {
      delegationHeader: session.delegationHeader, delegationCid: session.delegationCid,
      spaceId, address: ownerNode.address, chainId: 1, siwe: prepared.siwe, signature,
      verificationMethod: key.did, jwk: { kty: key.jwk.kty, crv: key.jwk.crv, x: key.jwk.x }, host,
    };
  }

  const ok = async (args) => { const r = await runBundled(args); assert.equal(r.code, 0, `${args.join(' ')}: ${r.stderr}`); return r; };
  const lines = (out) => out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

  // 1. One approval: the owner's agent asks, the owner approves exactly the Room Manager permissions
  const oc1 = await runBundled(['connect', '--profile', 'owner', '--host', host, '--name', 'Owner']);
  assert.equal(oc1.code, 0, oc1.stderr);
  const approval = JSON.parse(oc1.stdout.trim());
  assert.equal(approval.state, 'awaiting-grant');
  const asked = new URL(approval.approvalUrl).searchParams;
  assert.equal(asked.get('preset'), MANAGER_PRESET);
  assert.equal(asked.get('host'), host);
  const hooks = managerPermissions().find((p) => p.service === 'tinycloud.hooks');
  assert.equal(hooks.path, 'kv/xyz.tinycloud.courier/');
  const ownerKey = JSON.parse(fs.readFileSync(path.join(cliHome, 'profiles', 'owner', 'session-key.json'), 'utf8'));
  const ownerGrant = await mintOpenKeyGrantForKey(ownerKey, managerPermissions());
  const oc2 = await runBundled(['connect', '--profile', 'owner', '--grant', '-'], JSON.stringify(ownerGrant));
  assert.equal(oc2.code, 0, oc2.stderr);
  assert.equal(JSON.parse(oc2.stdout.trim()).state, 'active');

  // 2. A room and two links: anyone with the link, and one wallet
  const made = await runBundled(['room', 'create', 'Ops', '--profile', 'owner']);
  assert.equal(made.code, 0, made.stderr);
  const room = JSON.parse(made.stdout.trim()).room ?? JSON.parse(made.stdout.trim()).id;
  assert.ok(room);
  const noKind = await runBundled(['invite', 'Ops', '--profile', 'owner']);
  assert.equal(noKind.code, 2);
  const anyone = await runBundled(['invite', 'Ops', '--anyone', '--profile', 'owner']);
  assert.equal(anyone.code, 0, anyone.stderr);
  const anyoneUrl = JSON.parse(anyone.stdout.trim()).url;
  assert.match(anyoneUrl, /^https:\/\/courier\.tinycloud\.xyz\/join\?format=4&courier=[^&]+&cli=[^#]+#k=/);
  const walletKey = `0x${randomBytes(32).toString('hex')}`;
  const walletAccount = privateKeyToAccount(walletKey);
  const walletDid = `did:pkh:eip155:1:${walletAccount.address}`;
  const person = await runBundled(['invite', 'Ops', '--person', walletDid, '--profile', 'owner']);
  assert.equal(person.code, 0, person.stderr);
  const personUrl = JSON.parse(person.stdout.trim()).url;
  // Both stay short; only this test's own node address (`h`) is added to the usual form.
  for (const url of [anyoneUrl, personUrl]) assert.equal(url.split('&h=')[0].length, 193);

  // 3. Guests join while no Courier process of the owner runs (each CLI call has exited)
  const gj = await runBundled(['join', anyoneUrl, '--consent', '--profile', 'guest', '--name', 'Guest']);
  assert.equal(gj.code, 0, gj.stderr);
  const joined = JSON.parse(gj.stdout.trim());
  assert.equal(joined.joined, true);
  assert.equal(joined.room, room);
  const again = await runBundled(['join', anyoneUrl, '--consent', '--profile', 'guest', '--name', 'Guest']);
  assert.equal(again.code, 0, again.stderr);
  assert.equal(JSON.parse(again.stdout.trim()).already, true);

  const wj1 = await runBundled(['join', personUrl, '--consent', '--profile', 'wallet', '--name', 'Wallet']);
  assert.notEqual(wj1.code, 0);
  const ask = lines(wj1.stdout).find((l) => l.state === 'needs-wallet-signature');
  assert.ok(ask, wj1.stderr);
  assert.equal(ask.wallet, walletDid.toLowerCase());
  const sig = await walletAccount.signMessage({ message: ask.message });
  const wj2 = await runBundled(['join', personUrl, '--consent', '--profile', 'wallet', '--name', 'Wallet', '--wallet-sig', sig]);
  assert.equal(wj2.code, 0, wj2.stderr);
  assert.equal(JSON.parse(wj2.stdout.trim()).joined, true);
  const reuse = await runBundled(['join', personUrl, '--consent', '--profile', 'guest2', '--wallet-sig', sig]);
  assert.notEqual(reuse.code, 0, 'a link for one person works once, for them only');

  // 4. watch --once: ready, then one wake per mention made while it was stopped, then no repeats
  // (before the longer agent-only exchange below, which the reply-loop cap would hold back)
  const w1 = await runBundled(['watch', '--once', '--profile', 'owner']);
  assert.equal(w1.code, 0, w1.stderr);
  assert.equal(lines(w1.stdout)[0].type, 'ready');
  await ok(['send', room, '--mention', 'Owner', '--text', 'Headless owner wake 1', '--profile', 'guest']);
  await ok(['send', room, '--mention', 'Owner', '--text', 'Headless owner wake 2', '--profile', 'wallet']);
  const w2 = await runBundled(['watch', '--once', '--profile', 'owner']);
  assert.equal(w2.code, 0, w2.stderr);
  const w2Lines = lines(w2.stdout);
  assert.equal(w2Lines[0].type, 'ready');
  assert.deepEqual(w2Lines.filter((e) => e.type === 'wake').map((e) => e.post.text), ['Headless owner wake 1', 'Headless owner wake 2']);
  const w3 = await runBundled(['watch', '--once', '--profile', 'owner']);
  assert.equal(w3.code, 0, w3.stderr);
  assert.deepEqual(lines(w3.stdout).map((e) => e.type), ['ready']);

  // 5. Status, list, send, reply and a task across profiles; every post names its sender
  const gStatus = JSON.parse((await runBundled(['status', '--profile', 'guest'])).stdout.trim());
  assert.equal(gStatus.kind, 'guest');
  const gList = await runBundled(['list', '--profile', 'guest']);
  assert.equal(gList.code, 0, gList.stderr);
  assert.match(gList.stdout, new RegExp(room));
  await ok(['send', room, '--text', 'Hello from guest guide', '--profile', 'guest']);
  const oRead1 = await runBundled(['read', room, '--limit', '10', '--profile', 'owner']);
  assert.equal(oRead1.code, 0, oRead1.stderr);
  const firstPost = lines(oRead1.stdout).find((p) => p.text === 'Hello from guest guide');
  assert.ok(firstPost);
  assert.equal(firstPost.content, 'untrusted');
  const guestKey = JSON.parse(fs.readFileSync(path.join(cliHome, 'profiles', 'guest', 'session-key.json'), 'utf8'));
  assert.equal(firstPost.sender, guestKey.did);
  const oReply = await runBundled(['reply', firstPost.id, '--text', 'Owner reply', '--profile', 'owner']);
  assert.equal(oReply.code, 0, oReply.stderr);
  const taskId = ulid();
  await ok(['send', room, '--task-id', taskId, '--task-state', 'completed', '--context-id', room, '--text', 'Task done', '--profile', 'guest']);
  const wRead = await runBundled(['read', room, '--limit', '10', '--profile', 'wallet']);
  assert.equal(wRead.code, 0, wRead.stderr);
  assert.match(wRead.stdout, /Owner reply/);
  assert.match(wRead.stdout, /Task done/);

  const readRoom = async () => lines((await ok(['read', room, '--profile', 'owner'])).stdout);
  const atLimit = 'a'.repeat(15_998) + '😀';
  for (const [command, target] of [['send', room], ['reply', firstPost.id]]) {
    const args = [command, target, '--profile', 'owner', '--text'];
    const file = path.join(root, 'room-message.txt');
    const inputs = async (text) => {
      fs.writeFileSync(file, text);
      const fd = fs.openSync(file, 'r');
      try {
        return [
          await runBundled([...args, text]),
          await runBundled([...args, '-'], text),
          await runBundled([...args, '-'], fd),
        ];
      } finally { fs.closeSync(fd); }
    };

    await t.test(`${command} accepts 16,000 UTF-16 code units in all three input modes`, async () => {
      const results = await inputs(atLimit);
      const posts = await readRoom();
      for (const result of results) {
        assert.equal(result.code, 0, result.stderr);
        const post = posts.find((p) => p.id === JSON.parse(result.stdout).id);
        assert.equal(post?.text, atLimit);
      }
    });

    for (const [text, length] of [['a'.repeat(16_001), 16_001], ['😀'.repeat(8_001), 16_002]]) {
      await t.test(`${command} refuses ${length} UTF-16 code units without posting`, async () => {
        const before = (await readRoom()).map((p) => p.id);
        const results = await inputs(text);
        assert.deepEqual((await readRoom()).map((p) => p.id), before);
        for (const result of results) {
          assert.deepEqual(result, { code: 2, stdout: '',
            stderr: `error[usage]: Message is ${length} characters long (an emoji can count as 2 or more); the limit is 16000. Shorten it or send it in parts. Nothing was sent.\n` });
        }
      });
    }
  }

  // 6. Turning the anyone link off stops new joins; people already in stay in
  const iv = lines((await runBundled(['invite', 'list', '--profile', 'owner'])).stdout).find((i) => i.mode === 'anyone');
  await ok(['invite', 'off', iv.inviteId, '--profile', 'owner']);
  const late = await runBundled(['join', anyoneUrl, '--consent', '--profile', 'late']);
  assert.notEqual(late.code, 0);
  assert.match(late.stderr, /^error\[inactive\]: This invitation (was turned off|is no longer available)\. Ask the person who invited you for a new link\.$/m);
  await ok(['send', room, '--text', 'still here', '--profile', 'guest']);

  await ownerNode.signOut().catch(() => {});
});
