// The six steps of the Courier acceptance flow against a real tinycloud-node binary on loopback.
//   TC_COURIER_HEADLESS_NODE_BIN=/path/to/tinycloud node --test test/courier-six-steps-local-node.test.mjs
// Every call is the real command line entry (`main`) with its own profile. What stands in, and why:
//   - the wallet signature: the owner's wallet key signs the SIWE locally (OpenKey is a hosted service);
//   - the email inbox: the OpenCredentials witness stub issues the one-time code (an inbox is a hosted service).
// The node, the rooms, the commit log, the invite tickets, the revocations and the SSE streams are real.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { TinyCloudNode, NodeWasmBindings, PrivateKeySigner } from '@tinycloud/node-sdk';
import { activateSessionWithHost } from '@tinycloud/sdk-core';
import { nodeOpts } from '@tinycloud/courier';
import { defaultNodeFactory, managerPermissions, MANAGER_PRESET } from '../dist/mls/agent-grant.js';
import { device } from '../dist/mls/mls.js';
import { main, defaultConnectRoom, defaultInviteAccess } from '../dist/mls/v2/cli.js';
import { client, EMAIL_PROOF_PROFILE, issuedCredentialVerifier, openRooms, webAppPermissions, inviteBundleKey, invitePolicyKey, inviteIdOfLink, inviteReadSession, INVITE_PROBLEM_MESSAGES, nodeErrorCode, parseInviteStub, resolveInviteLink, ticketForGuest, ucanCid, LINK_FORMAT } from '../dist/mls/v2/index.js';
import { courierRegistryFixtureEnv, installCourierRegistryFixture } from './support/registry-fixture.mjs';
import { makeWitness, makeWitnessCompleteProof, makeWitnessStoredVerifier } from './support/witness-stub.mjs';

const bin = process.env.TC_COURIER_HEADLESS_NODE_BIN;
const EMAIL = 'qa.guest@example.test';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (what, fn, ms = 20000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(100);
  }
};
const memoryVault = () => ({ value: undefined, async load() { return this.value; }, async save(v) { this.value = v; }, close() {} });

test('Courier six steps on a real node: one approval, invite, join offline, owner posts, listeners wake, access ends', { skip: !bin, timeout: 300000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(process.env.COURIER_TEST_HOME, 'six-steps-'));
  const socket = createServer();
  await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const host = `http://127.0.0.1:${port}`;
  const log = fs.openSync(path.join(root, 'node.log'), 'w', 0o600);
  const node = spawn(bin, ['serve'], { cwd: root, env: {
    ...process.env, HOME: root, TC_HOME: root, COURIER_HOME: root,
    TINYCLOUD_STORAGE__DATADIR: path.join(root, 'db'), TINYCLOUD_PORT: String(port), TINYCLOUD_ADDRESS: '127.0.0.1',
    ROCKET_PORT: String(port), ROCKET_ADDRESS: '127.0.0.1', TINYCLOUD_KEYS__TYPE: 'Static', TINYCLOUD_KEYS__SECRET: randomBytes(48).toString('base64url'),
  }, stdio: ['ignore', log, log] });
  const aborts = [];
  t.after(async () => {
    for (const a of aborts) a.abort();
    if (node.exitCode === null && node.signalCode === null) {
      const exited = new Promise((resolve) => node.once('exit', resolve));
      node.kill('SIGTERM');
      await exited;
    }
    fs.closeSync(log);
  });
  let healthy = false;
  for (let i = 0; i < 200; i++) {
    try { healthy = (await fetch(`${host}/healthz`)).ok; } catch { /* node starting */ }
    if (healthy || node.exitCode !== null) break;
    await sleep(50);
  }
  assert.ok(healthy, 'fixture node did not become healthy');
  const previousFetch = globalThis.fetch;
  installCourierRegistryFixture(host);
  t.after(() => { globalThis.fetch = previousFetch; });
  courierRegistryFixtureEnv(root, host); // refuses a home outside the private test area

  const home = path.join(root, 'cli-home');
  fs.mkdirSync(home, { mode: 0o700 });
  const witness = makeWitness();
  const { did: issuer, kid } = witness.descriptor.issuer;
  const recipients = { 'tinycloud.email-proof/v1': issuedCredentialVerifier(EMAIL_PROOF_PROFILE, { issuer, kid, publicKey: witness.issuerKeys[0].jwk.x }) };
  const credentialDeps = {
    fetch: witness.fetch,
    completeProof: makeWitnessCompleteProof(witness),
    verifyStored: makeWitnessStoredVerifier(witness.issuerKeys),
  };
  /** One command line call, in its own process-sized scope: nothing of it stays running afterwards. */
  async function cli(args, { stdin, signal, onLine, deps } = {}) {
    const out = [], err = [];
    const code = await main(args, { prog: 'courier', deps: {
      env: { ...process.env, COURIER_HOME: home, HOME: home },
      stdout: (l) => { out.push(l); onLine?.(l); }, stderr: (l) => err.push(l),
      readStdin: async () => stdin ?? '', fetch: (...a) => globalThis.fetch(...a), credentialDeps, recipients,
      ...(signal ? { signal } : {}), ...deps,
    } });
    return { code, stdout: out.join('\n'), stderr: err.join('\n') };
  }
  const lines = (out) => out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const ok = async (args, opts) => { const r = await cli(args, opts); assert.equal(r.code, 0, `${args.join(' ')}: ${r.stderr}\n${r.stdout}`); return r; };

  // The owner's wallet account on the node (the person; OpenKey would hold this key).
  const ownerPriv = randomBytes(32).toString('hex');
  const ownerNode = new TinyCloudNode({ ...nodeOpts(host), privateKey: ownerPriv, autoCreateSpace: true, manifest: {
    app_id: 'xyz.tinycloud.courier', name: 'Six steps', space: 'agents', prefix: 'xyz.tinycloud.courier', defaults: false, includePublicSpace: false, expiry: '2h',
    permissions: [{ service: 'tinycloud.kv', path: '/', actions: ['get', 'put', 'list', 'del', 'metadata'] }],
  } });
  await ownerNode.signIn();
  const spaceId = ownerNode.spaceId;
  const ownerDid = `did:pkh:eip155:1:${ownerNode.address.toLowerCase()}`;
  const wasm = new NodeWasmBindings();
  const signer = new PrivateKeySigner(ownerPriv);
  async function approve(key, perms) {
    const abilities = {};
    for (const p of perms.map((x) => ({ ...x, space: spaceId }))) (abilities[p.service.replace('tinycloud.', '')] ??= {})[p.path] = p.actions;
    const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const prepared = wasm.prepareSession({ abilities, address: ownerNode.address, chainId: 1, domain: 'courier.tinycloud.xyz', issuedAt: new Date().toISOString(), expirationTime: expiresAt, spaceId, jwk: key.jwk });
    const signature = await signer.signMessage(prepared.siwe);
    const session = wasm.completeSessionSetup({ ...prepared, signature });
    assert.equal((await activateSessionWithHost(host, session.delegationHeader)).success, true);
    return { delegationHeader: session.delegationHeader, delegationCid: session.delegationCid, spaceId, address: ownerNode.address, chainId: 1, siwe: prepared.siwe, signature, verificationMethod: key.did, jwk: { kty: key.jwk.kty, crv: key.jwk.crv, x: key.jwk.x }, host, expiresAt };
  }

  // STEP 1: a fresh agent, given only the host, sets up with ONE approval of exactly the Room Manager permissions.
  const asked = await ok(['connect', '--profile', 'owner', '--host', host, '--name', 'Owner']);
  const approval = JSON.parse(asked.stdout.trim());
  assert.equal(approval.state, 'awaiting-grant');
  const wanted = new URL(approval.approvalUrl).searchParams;
  assert.equal(wanted.get('preset'), MANAGER_PRESET);
  assert.equal(wanted.get('host'), host);
  assert.deepEqual([...wanted.keys()].sort(), ['did', 'host', 'preset']);
  assert.ok(managerPermissions().some((p) => p.service === 'tinycloud.delegation' && p.actions.includes('tinycloud.delegation/revoke')));
  const ownerKey = JSON.parse(fs.readFileSync(path.join(home, 'profiles', 'owner', 'session-key.json'), 'utf8'));
  const connected = await ok(['connect', '--profile', 'owner', '--grant', '-'], { stdin: JSON.stringify(await approve(ownerKey, managerPermissions())) });
  assert.equal(JSON.parse(connected.stdout.trim()).state, 'active');
  const created = JSON.parse((await ok(['room', 'create', 'Ops', '--profile', 'owner'])).stdout.trim());
  const room = created.room ?? created.id;
  assert.ok(room);

  // STEP 2: the agent must ask specific person vs anyone; then it returns the link.
  const bare = await cli(['invite', 'Ops', '--profile', 'owner']);
  assert.equal(bare.code, 2, 'invite without a mode is refused');
  const anyoneUrl = JSON.parse((await ok(['invite', 'Ops', '--anyone', '--profile', 'owner'])).stdout.trim()).url;
  const emailUrl = JSON.parse((await ok(['invite', 'Ops', '--for', EMAIL, '--profile', 'owner'])).stdout.trim()).url;
  for (const url of [anyoneUrl, emailUrl]) {
    const u = new URL(url);
    assert.equal(u.origin + u.pathname, 'https://courier.tinycloud.xyz/join');
    assert.equal(u.searchParams.get('format'), String(LINK_FORMAT.format));
    assert.equal(u.searchParams.get('courier'), LINK_FORMAT.courier);
    assert.equal(u.searchParams.get('cli'), LINK_FORMAT.cli);
    assert.deepEqual([...new URLSearchParams(u.hash.slice(1)).keys()], ['k', 't', 'a', 'x', ...(url === emailUrl ? ['o'] : []), 'h'], 'the fragment holds the key, the ticket id, the account, the end, whether it works once, and this node');
    assert.ok(url.length < 260, `the link is ${url.length} characters`);
  }

  // A guest opens the link with requests signed by the link's own key. The node gets exactly one delegation reference and
  // no ticket: neither the ticket nor the stand-in header the SDK's signer asks for is ever sent.
  const access = defaultInviteAccess;
  const wire = async (fn) => {
    const seen = [], real = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const sent = { url: request.url, method: request.method, headers: Object.fromEntries(request.headers), body: await request.clone().text() };
      const response = await real(input, init);
      seen.push({ ...sent, status: response.status, answer: await response.clone().text() });
      return response;
    };
    try { return { result: await fn().then((value) => ({ value }), (error) => ({ error })), seen }; } finally { globalThis.fetch = real; }
  };
  const opened = await wire(() => resolveInviteLink(anyoneUrl, { access }));
  assert.ok(opened.result.value, String(opened.result.error));
  const anyoneLink = opened.result.value;
  assert.equal(anyoneLink.room, room);
  assert.equal(anyoneLink.spaceId, spaceId);
  assert.equal(opened.seen.length, 1, 'one read opens the link');
  assert.equal(new URL(opened.seen[0].url).pathname, '/invoke');
  const payloadOf = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
  const stub = parseInviteStub(anyoneUrl);
  const jwts = JSON.stringify([opened.seen[0].headers, opened.seen[0].body, opened.seen[0].url]).match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g);
  assert.equal(jwts.length, 1, 'one signed request and nothing else');
  assert.deepEqual(payloadOf(jwts[0]).prf, [stub.ticketCid]);
  assert.deepEqual(Object.keys(payloadOf(jwts[0]).att), [`${spaceId}/kv/${inviteBundleKey(stub.inviteId)}`]);
  assert.ok(payloadOf(jwts[0]).exp - Date.now() / 1000 <= 125, 'the request is short-lived');
  const sentText = JSON.stringify(opened.seen.map(({ answer: _a, ...sent }) => sent));
  assert.equal(ucanCid(anyoneLink.inviteTicket.hops.at(-1)), stub.ticketCid);
  for (const [what, jwt] of [['the ticket', anyoneLink.inviteTicket.hops.at(-1)], ['the stand-in header', inviteReadSession(stub).delegationHeader.Authorization]]) {
    assert.ok(!sentText.includes(jwt) && !sentText.includes(jwt.split('.')[1]), `${what} is not on the wire`);
  }
  assert.ok(!jwts.some((j) => !payloadOf(j).prf.length), 'no request without a delegation behind it');
  const emailLink = await resolveInviteLink(emailUrl, { access });

  // STEP 3 + 4: the second agent redeems the link. The person-only link asks for the email code and finishes
  // without a browser. Nothing of the owner's runs during any join: each call above has exited.
  const guest1 = await ok(['join', anyoneUrl, '--consent', '--profile', 'guest1', '--name', 'Guest']);
  assert.equal(JSON.parse(guest1.stdout.trim()).joined, true);
  const needs = await cli(['join', emailUrl, '--consent', '--profile', 'guest2', '--name', 'Emailer']);
  assert.equal(needs.code, 3);
  assert.match(needs.stderr, /needs-email-code/);
  assert.match(needs.stderr, new RegExp(`credential acquire --email ${EMAIL.replace('.', '\\.')}`));
  const request = await ok(['credential', 'acquire', '--email', EMAIL, '--profile', 'guest2']);
  assert.equal(JSON.parse(request.stdout.trim()).status, 'code-sent');
  assert.match(witness.code, /^\d{8}$/);
  const acquired = await ok(['credential', 'acquire', '--email', EMAIL, '--code-stdin', '--profile', 'guest2'], { stdin: `${witness.code}\n` });
  assert.equal(JSON.parse(acquired.stdout.trim()).status, 'acquired');
  const emailJoin = await ok(['join', emailUrl, '--consent', '--profile', 'guest2', '--name', 'Emailer']);
  assert.equal(JSON.parse(emailJoin.stdout.trim()).joined, true);
  const kept = fs.readdirSync(path.join(home, 'profiles', 'guest1')).filter((f) => fs.statSync(path.join(home, 'profiles', 'guest1', f)).isFile()).map((f) => fs.readFileSync(path.join(home, 'profiles', 'guest1', f), 'utf8')).join('\n');
  const standIns = (kept.match(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g) ?? []).map(payloadOf).filter((p) => p.iss?.startsWith('did:key:') && p.iss.split('#')[0] === p.aud?.split('#')[0]);
  assert.deepEqual(standIns, [], 'the stand-in header is not kept');
  const guest1Key = JSON.parse(fs.readFileSync(path.join(home, 'profiles', 'guest1', 'session-key.json'), 'utf8'));

  // STEP 5: the owner posts from the web app: the account's own web device holds room.post and the post shows the owner.
  const webKey = JSON.parse(JSON.stringify((await import('../dist/mls/agent-grant.js')).newSessionKey()));
  const webPerms = webAppPermissions().map((p) => ({ ...p, actions: p.actions.map((a) => (a.includes('/') ? a : `${p.service}/${a}`)) }));
  assert.ok(webPerms.find((p) => p.service === 'tinycloud.courier').actions.includes('tinycloud.courier/room.post'));
  assert.ok(webPerms.some((p) => p.service === 'tinycloud.delegation' && p.actions.includes('tinycloud.delegation/revoke')));
  const webGrant = await approve(webKey, webPerms);
  const webNode = await defaultNodeFactory(host);
  await webNode.restoreSession({ ...webGrant, jwk: webKey.jwk, tinycloudHosts: [host] });
  const proof = { root: webGrant.delegationHeader.Authorization };
  let deletesFail = false;
  const web = await openRooms({
    vault: memoryVault(), name: 'Owner (web)', role: 'human', seed: Buffer.from(webKey.jwk.d, 'base64url'), allRooms: true,
    session: { account: ownerDid, spaceId, host, proof, postAs: proof },
    connect: async (scope) => {
      const c = await defaultConnectRoom(scope, webNode, webKey);
      return { ...c, node: { ...c.node, del: async (...a) => { if (deletesFail) throw new Error('The node is unavailable. Try again in a moment.'); return c.node.del(...a); } } };
    },
    recipients,
  });
  t.after(() => web.close().catch(() => undefined));

  // STEP 6: both agents run long listeners (an hour between polls: only a change on the stream can wake them).
  const listen = async (profile) => {
    const stop = new AbortController();
    aborts.push(stop);
    const events = [];
    const run = cli(['watch', '--interval', '3600', '--profile', profile], { signal: stop.signal, onLine: (l) => { try { events.push(JSON.parse(l)); } catch { /* not an event line */ } } });
    await until(`${profile} listener ready`, () => events.some((e) => e.type === 'ready'));
    return { events, stop, run };
  };
  const ownerListener = await listen('owner');
  const guestListener = await listen('guest1');

  await web.refresh();
  assert.ok(web.snapshot().rooms.some((r) => r.id === room), 'the web device sees the room');
  const inRoom = () => web.snapshot().rooms.find((r) => r.id === room).members;
  await until('web sees both agents', () => inRoom().includes(ownerKey.did) && inRoom().includes(guest1Key.did));
  const webPost = await web.send(room, 'Hello from the owner on the web', [ownerKey.did, guest1Key.did]);
  assert.equal(webPost.sender, ownerDid, 'the post is from the owner account');

  const wokeOwner = await until('owner listener wake', () => ownerListener.events.find((e) => e.type === 'wake' && e.post.text === 'Hello from the owner on the web'));
  const wokeGuest = await until('guest listener wake', () => guestListener.events.find((e) => e.type === 'wake' && e.post.text === 'Hello from the owner on the web'));
  assert.equal(wokeOwner.post.sender, ownerDid);
  assert.equal(wokeGuest.post.sender, ownerDid);
  assert.equal(wokeOwner.reason, 'mention');
  // A post of the owner that names nobody wakes the listeners too, marked as a plain message.
  await web.send(room, 'Unmentioned note from the owner', []);
  const plainOwner = await until('owner listener wake on an unmentioned post', () => ownerListener.events.find((e) => e.type === 'wake' && e.post.text === 'Unmentioned note from the owner'));
  const plainGuest = await until('guest listener wake on an unmentioned post', () => guestListener.events.find((e) => e.type === 'wake' && e.post.text === 'Unmentioned note from the owner'));
  assert.equal(plainOwner.reason, 'message');
  assert.equal(plainGuest.reason, 'message');
  assert.equal(plainOwner.post.sender, ownerDid);
  for (const l of [ownerListener, guestListener]) { l.stop.abort(); assert.equal((await l.run).code, 0); }

  // The owner's agent reads the web post, with the owner as sender; a guest reads it too.
  const read = lines((await ok(['read', room, '--limit', '10', '--profile', 'owner'])).stdout).find((p) => p.text === 'Hello from the owner on the web');
  assert.equal(read.sender, ownerDid);
  const guestRead = lines((await ok(['read', room, '--limit', '10', '--profile', 'guest1'])).stdout).find((p) => p.text === 'Hello from the owner on the web');
  assert.equal(guestRead.sender, ownerDid);

  // The hooks subscription on the agents space path the listeners use delivers a stream event on its own.
  const probe = await defaultNodeFactory(host);
  await probe.restoreSession({ ...webGrant, jwk: webKey.jwk, tinycloudHosts: [host] });
  const stream = new AbortController();
  aborts.push(stream);
  let streamEvent, streamError;
  const reading = (async () => {
    for await (const ev of probe.hooks.subscribe([{ space: spaceId, service: 'kv', pathPrefix: client.streamPrefix(room) }], { signal: stream.signal })) { streamEvent = ev; break; }
  })().catch((error) => { streamError = error; });
  await sleep(500);
  await ok(['send', room, '--text', 'stream probe', '--profile', 'guest1']);
  await until('a stream event', () => { if (streamError) throw streamError; return streamEvent; });
  stream.abort();
  await reading;

  // Turning the anyone link off ends the link's access at the node; the people who joined with it stay in.
  const probeKey = await import('../dist/mls/agent-grant.js').then((m) => m.newSessionKey());
  const ticketWorks = async (link) => {
    const key = invitePolicyKey(inviteIdOfLink(link));
    try {
      const conn = await defaultConnectRoom({ account: link.account, spaceId: link.spaceId, host: link.host, proof: await ticketForGuest(link, probeKey.did), via: 'invite' }, undefined, probeKey);
      return (await conn.node.get(key)) !== undefined;
    } catch { return false; }
  };
  assert.equal(await ticketWorks(anyoneLink), true, 'before it is turned off, the link reaches the node');
  const anyoneInvite = lines((await ok(['invite', 'list', '--profile', 'owner'])).stdout).find((i) => i.mode === 'anyone');
  await ok(['invite', 'off', anyoneInvite.inviteId, '--profile', 'owner']);
  await until('the link ticket ended at the node', async () => {
    await ok(['read', room, '--profile', 'guest1']);
    await ok(['read', room, '--profile', 'owner']);
    return !(await ticketWorks(anyoneLink));
  }, 60000);
  // An invite nobody used ends at the node too: turning it off succeeds and its ticket can no longer read the room's keys.
  const unusedUrl = JSON.parse((await ok(['invite', 'Ops', '--anyone', '--profile', 'owner'])).stdout.trim()).url;
  // The link is not opened before it is turned off, so this checks an invite no guest ever touched.
  const unusedInvite = lines((await ok(['invite', 'list', '--profile', 'owner'])).stdout).find((i) => i.inviteId === parseInviteStub(unusedUrl).inviteId);
  assert.ok(unusedInvite, 'the unused invite is listed');
  await ok(['invite', 'off', unusedInvite.inviteId, '--profile', 'owner']);
  const ended = await wire(() => resolveInviteLink(unusedUrl, { access }));
  assert.equal(ended.result.error?.problem, 'inactive', 'the unused link no longer opens');
  assert.equal(ended.seen.length, 1);
  assert.equal(ended.seen[0].status, 401);
  assert.equal(nodeErrorCode(ended.seen[0].answer), 'delegation_revoked', 'the node says the ticket was revoked');
  // Turning it off again changes nothing and succeeds.
  await ok(['invite', 'off', unusedInvite.inviteId, '--profile', 'owner']);
  // When the sealed invite cannot be deleted the command says so, the ticket has ended all the same, and trying again finishes.
  const retry = await web.invite(room, { mode: 'anyone' });
  deletesFail = true;
  await assert.rejects(web.inviteOff(retry.inviteId), /unavailable/);
  deletesFail = false;
  assert.equal((await wire(() => resolveInviteLink(retry.url, { access }))).result.error?.problem, 'inactive');
  await web.inviteOff(retry.inviteId);
  // An invite that runs out stops opening on its own.
  const accountNode = (await defaultConnectRoom({ account: ownerDid, spaceId, host, proof, via: 'account' }, webNode, webKey)).node;
  const brief = await client.invite(accountNode, { account: ownerDid, room, metaKey: anyoneLink.metaKey, proof, revoked: new Map() }, await device(0, Buffer.from(webKey.jwk.d, 'base64url')), { spaceId, host, mode: 'anyone', expiresAt: Date.now() + 5000 });
  assert.equal((await resolveInviteLink(brief.url, { access })).room, room, 'it opens until it runs out');
  await sleep(6500);
  const over = await wire(() => resolveInviteLink(brief.url, { access }));
  assert.equal(over.result.error?.problem, 'expired', 'the link itself says that it ended');
  assert.equal(over.seen.length, 0, 'and nothing is asked for');
  // A device whose clock is behind asks the node, which has ended the ticket as well.
  const ranOut = await wire(() => resolveInviteLink(brief.url, { access, now: Date.now() - 60_000 }));
  assert.equal(ranOut.result.error?.problem, 'inactive', JSON.stringify(ranOut.seen.map((x) => [x.status, x.answer])));
  await client.inviteOff(accountNode, { account: ownerDid, room, state: { off: [brief.inviteId], members: [] }, proof, revoked: new Map() }, brief.inviteId);
  // The sealed invites went with the links: the ones that were turned off, and the person-only one that has been used.
  const keysOf = async () => (await web.invites(room), await ownerNode.kvForSpace(spaceId).list({ prefix: 'xyz.tinycloud.courier/invites/' })).data.keys.filter((x) => x.endsWith('/bundle.json'));
  assert.deepEqual(await keysOf(), []);
  const late = await cli(['join', anyoneUrl, '--consent', '--profile', 'late']);
  assert.notEqual(late.code, 0, 'a turned-off link admits nobody new');
  assert.ok(late.stderr.includes(INVITE_PROBLEM_MESSAGES.inactive), late.stderr);
  await ok(['send', room, '--text', 'still here', '--profile', 'guest1']);

  // A person-only invite is finished after its first use. The link's ticket works until the guest has its own one; then
  // it ends at the node, and the guest reads and posts as before.
  assert.equal(await ticketWorks(emailLink), true, 'before the guest answers, the person link reaches the node');
  await until('the used person link ticket ended at the node', async () => {
    await ok(['read', room, '--profile', 'guest2']);
    await ok(['read', room, '--profile', 'owner']);
    return !(await ticketWorks(emailLink));
  }, 60000);
  await ok(['send', room, '--text', 'my own ticket', '--profile', 'guest2']);
  assert.ok(lines((await ok(['read', room, '--limit', '20', '--profile', 'guest2'])).stdout).some((p) => p.text === 'my own ticket'));

  // Another manager can finish an invite it did not make: the owner's agent makes this one, and only the web device sees the join.
  const thirdKey = JSON.parse(JSON.stringify((await import('../dist/mls/agent-grant.js')).newSessionKey()));
  const thirdUrl = JSON.parse((await ok(['invite', 'Ops', '--for', thirdKey.did, '--profile', 'owner'])).stdout.trim()).url;
  const thirdLink = await resolveInviteLink(thirdUrl, { access });
  const thirdVault = memoryVault(), openThird = () => openRooms({
    vault: thirdVault, name: 'Third', role: 'agent', seed: Buffer.from(thirdKey.jwk.d, 'base64url'),
    connect: (scope) => defaultConnectRoom(scope, undefined, thirdKey),
    recipients,
  });
  let third = await openThird();
  t.after(() => third.close().catch(() => undefined));
  await third.join(thirdLink);
  await web.refresh();
  assert.deepEqual(await keysOf(), []);
  assert.equal(await ticketWorks(thirdLink), true, 'the link ticket stays until the guest has its own one');
  await until('another manager ended the used link ticket', async () => {
    await third.refresh();
    await web.refresh();
    return !(await ticketWorks(thirdLink));
  }, 60000);
  await third.send(room, 'from the third guest');
  await third.refresh();
  assert.deepEqual(third.snapshot().rooms.map((r) => [r.id, r.error]), [[room, undefined]]);

  // Removing a member ends their access: they can no longer post, and the link they came with admits nobody else.
  const members = lines((await ok(['list', '--profile', 'owner'])).stdout)[0].members;
  const emailer = members.find((m) => m.name === 'Emailer');
  assert.ok(emailer, 'the person-only guest is a member');
  await ok(['room', 'remove', room, emailer.id, '--profile', 'owner']);
  assert.equal(await ticketWorks(emailLink), false);
  assert.deepEqual(await keysOf(), []);
  const afterRemove = await cli(['send', room, '--text', 'should not post', '--profile', 'guest2']);
  assert.notEqual(afterRemove.code, 0, 'the removed member cannot post');
  const final = lines((await ok(['read', room, '--limit', '50', '--profile', 'owner'])).stdout).map((p) => p.text);
  assert.ok(final.includes('still here'));
  assert.ok(!final.includes('should not post'));

  // With a new invite a removed guest joins again and talks both ways: as a command, in the rooms it has open, and in rooms opened again.
  const newLink = async (mode) => (await web.invite(room, { mode })).url;
  const spare = await newLink('once');
  const again = JSON.parse((await ok(['join', spare, '--consent', '--profile', 'guest2'])).stdout.trim());
  assert.equal(again.already, false);
  await ok(['send', room, '--text', 'emailer is back', '--profile', 'guest2']);
  await web.refresh();
  await web.send(room, 'welcome back, emailer');
  assert.ok(lines((await ok(['read', room, '--limit', '20', '--profile', 'guest2'])).stdout).some((p) => p.text === 'welcome back, emailer'));
  assert.ok(web.snapshot().messages.some((m) => m.text === 'emailer is back'));
  for (const reopen of [false, true]) {
    await web.refresh();
    await web.removeMember(room, thirdKey.did);
    if (reopen) { await third.close(); third = await openThird(); }
    const link = await resolveInviteLink(await newLink('once'), { access });
    assert.equal((await third.checkInvite(link)).mode, 'once');
    assert.equal((await third.join(link)).already, false);
    for (let i = 0; i < 2; i++) { await web.refresh(); await third.refresh(); }
    assert.deepEqual(third.problems(), {});
    await third.send(room, `third is back ${reopen}`);
    await web.send(room, `welcome back, third ${reopen}`);
    await web.refresh(); await third.refresh();
    assert.ok(web.snapshot().messages.some((m) => m.text === `third is back ${reopen}`));
    assert.ok(third.snapshot().messages.some((m) => m.text === `welcome back, third ${reopen}`));
    // Now a member, it does not use up an invite it opens.
    const other = await resolveInviteLink(await newLink('once'), { access });
    assert.equal((await third.join(other)).already, true);
    await third.send(room, `third stays ${reopen}`);
    assert.equal((await web.invites(room)).find((i) => i.inviteId === inviteIdOfLink(other)).state, 'active');
  }
  await ownerNode.signOut().catch(() => {});
});
