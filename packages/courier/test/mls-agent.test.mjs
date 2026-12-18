// Runs against the compiled package in dist (npm run build). COURIER_AGENT_BUILD=<dir> points at another tsc outDir.
import test from 'node:test';
import { checkEnrollment } from './signed-enrollment.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync, readFileSync, chmodSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ed25519 } from '@noble/curves/ed25519.js';

const here = dirname(fileURLToPath(import.meta.url));
const build = join(here, '..', process.env.COURIER_AGENT_BUILD || 'dist/mls');
const { main, safeText } = await import(join(build, 'agent.js'));
const grantLib = await import(join(build, 'agent-grant.js'));
const vaultLib = await import(join(build, 'agent-vault.js'));
const engineLib = await import(join(build, 'engine.js'));
const transportLib = await import(join(build, 'transport.js'));

const T0 = Date.parse('2026-12-11T00:00:00Z');
const DAY = 86_400_000;
const OWNER = '0x1111111111111111111111111111111111111111';
const SPACE = `tinycloud:pkh:eip155:1:${OWNER}:agents`;
const AUTH = 'xyz.tinycloud.courier/authority/owner';

function randomDid() { return grantLib.ed25519DidKey(ed25519.getPublicKey(ed25519.utils.randomSecretKey())); }

function harness(overrides = {}) {
  const home = mkdtempSync(join(build, 'agent-home-'));
  const agentId = randomDid();
  const peer = randomDid();
  const out = [], err = [];
  const state = { now: T0, stdin: '', caps: undefined, holder: undefined, sent: [], wakes: [], paused: false, restored: [], transportIds: [], workspaces: [] };
  const snapshot = () => ({
    me: agentId, connected: true, pending: 0,
    members: [{ id: agentId, name: 'bot', role: 'agent', paused: state.paused }, { id: peer, name: 'sam', role: 'human', paused: false }],
    rooms: [{ id: 'c1', name: 'General', members: [agentId, peer] }, { id: 'c2', name: 'secret', members: [peer] }],
    messages: [{ id: 'm1', room: 'c1', sender: agentId, text: 'mine', at: 1, mentions: [] }, { id: 'm2', room: 'c1', sender: peer, text: 'hi @bot', at: 2, mentions: [agentId] }],
  });
  const deps = {
    env: { COURIER_MLS_HOME: home },
    stdout: (l) => out.push(l), stderr: (l) => err.push(l),
    readStdin: async () => state.stdin,
    fetch: async () => { throw new Error('no network in tests'); },
    now: () => state.now,
    sleep: async () => {},
    kvTransport: (kv, id) => { state.transportIds.push(id); assert.equal(kv.space, SPACE); return { read: async () => undefined, list: async () => [], create: async () => {} }; },
    nodeFactory: async (host) => ({
      host,
      credentialHolderDid: '',
      async restoreSession(s) { state.restored.push(s); this.credentialHolderDid = state.holder ?? s.verificationMethod.split('#')[0]; },
      getVerifiedSessionSpaces: () => state.spaces ?? [SPACE],
      getVerifiedSessionCapabilities: () => state.caps ?? grantLib.agentPermissions(agentId).map((p) => ({ ...p, space: SPACE })),
      kvForSpace: (space) => ({ space, get: async () => ({ok:false,error:{code:"KV_NOT_FOUND"}}) }),
    }),
    agentWorkspace: async (transport, vault, sessionDid) => {
      state.workspaces.push({ transport, sessionDid });
      await vault.save(JSON.stringify({ secret: 'device-secret-material' }));
      return {
        id: agentId, invitation: () => `invite:${agentId}`, snapshot, refresh: async () => {},
        send: async (...args) => { await transport.create(`x`, 'frame'); state.sent.push(args); },
        takeWakes: async () => state.wakes.splice(0), close: () => {},
      };
    },
    ...overrides,
  };
  const run = async (...argv) => { out.length = 0; err.length = 0; const code = await main(argv, { prog: 'tc courier', deps }); return { code, out: [...out], err: [...err] }; };
  const keyOf = (profile = 'default') => JSON.parse(readFileSync(join(home, 'profiles', profile, 'session-key.json'), 'utf8'));
  const grantFor = (key, days = 7) => ({
    delegationHeader: { Authorization: 'Bearer ucan' }, delegationCid: 'bafy', spaceId: SPACE, address: OWNER, chainId: 1,
    siwe: `example.com wants you to sign in\nExpiration Time: ${new Date(state.now + days * DAY).toISOString()}`, signature: '0xsig',
    verificationMethod: `${key.did}#${key.did.slice(8)}`, jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x },
  });
  const connected = async () => {
    await run('connect');
    state.stdin = JSON.stringify(grantFor(keyOf()));
    const r = await run('connect', '--grant', '-');
    assert.equal(r.code, 0, r.err.join('\n'));
  };
  return { home, agentId, peer, state, deps, run, keyOf, grantFor, connected, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}

for (const variant of ['checksum', 'lower', 'extra', 'split', 'constrained']) {
  test(`published node SDK restores and checks signed enrollment: ${variant}`, async () => {
    await checkEnrollment(grantLib, variant);
  });
}

test('an injected session must supply its verified spaces alongside its permissions', async () => {
  const agentId = randomDid(), key = grantLib.newSessionKey();
  const grant = { spaceId: SPACE, address: OWNER, chainId: 1, siwe: `Expiration Time: ${new Date(T0 + DAY).toISOString()}` };
  const factory = async () => ({
    async restoreSession() {}, credentialHolderDid: key.did,
    getVerifiedSessionCapabilities: () => grantLib.agentPermissions(agentId).map(p => ({ ...p, space: SPACE })),
  });
  await assert.rejects(grantLib.openSession(grant, key, agentId, 'https://courier.test', factory, T0), { code: 'grant-scope' });
});

test('permission comparison accepts grouped or split actions and refuses malformed scope', async () => {
  const agentId = randomDid(), key = grantLib.newSessionKey();
  const host = 'https://courier.test';
  const grant = { spaceId: SPACE, address: OWNER, chainId: 1, siwe: `Expiration Time: ${new Date(T0 + DAY).toISOString()}` };
  const split = grantLib.agentPermissions(agentId).flatMap(p =>
    p.actions.map(action => ({ ...p, actions: [action.split('/')[1]] }))).reverse();
  const open = (caps, raw = () => [SPACE]) => grantLib.openSession(grant, key, agentId, host, async () => ({
    async restoreSession() {}, credentialHolderDid: key.did,
    getVerifiedSessionCapabilities: () => caps, getVerifiedSessionSpaces: raw,
  }), T0);
  const first = patch => [{ ...split[0], ...patch }, ...split.slice(1)];
  for (const caveats of [undefined, [], [{}]]) await open(first({ caveats }));
  const refuse = attempt => assert.rejects(attempt, { code: 'grant-scope' });
  for (const caveats of [[{ maxBytes: 1 }], [{}, {}], [null], [[]], null, {}]) {
    await refuse(open(first({ caveats })));
  }
  for (const actions of [[], null, 'get', [1], undefined]) await refuse(open(first({ actions })));
  await refuse(open([...split, { ...split[0], actions: ['tinycloud.kv/get'] }]));
  await refuse(open(split.slice(1)));
  await refuse(open(first({ space: 'default' })));
  for (const raw of [() => [], () => ['agents'], () => [SPACE, 'default'], () => { throw Error('parse'); }]) {
    await refuse(open(split, raw));
  }
});

test('help lists only the real commands and unknown commands are usage errors', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const help = await h.run('--help');
  assert.equal(help.code, 0);
  for (const c of ['connect', 'status', 'list', 'read', 'send', 'reply', 'watch']) assert.match(help.out[0], new RegExp(`\\n  ${c}`));
  const bad = await h.run('exec');
  assert.equal(bad.code, 2);
  assert.match(bad.err[0], /error\[usage\]/);
  assert.equal((await h.run('status', '--bogus')).code, 2);
});

test('connect requests an exact owner approval and keeps secrets off stdout in private files', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const r = await h.run('connect', '--profile', 'work', '--expiry', '7d');
  assert.equal(r.code, 0, r.err.join());
  const body = JSON.parse(r.out[0]);
  assert.equal(body.state, 'awaiting-grant');
  assert.equal(body.agentId, h.agentId);
  const url = new URL(body.approvalUrl);
  assert.equal(url.origin + url.pathname, 'https://openkey.so/delegate');
  const perms = JSON.parse(Buffer.from(url.searchParams.get('permissions'), 'base64url')).permissions;
  assert.deepEqual(perms, [
    { service: 'tinycloud.kv', space: 'agents', path: `xyz.tinycloud.courier/devices/${h.agentId}/in/`, actions: ['tinycloud.kv/get', 'tinycloud.kv/list'] },
    { service: 'tinycloud.kv', space: 'agents', path: `xyz.tinycloud.courier/devices/${h.agentId}/out/`, actions: ['tinycloud.kv/get', 'tinycloud.kv/list', 'tinycloud.kv/put'] },
    { service: 'tinycloud.kv', space: 'agents', path: `xyz.tinycloud.courier/devices/${h.agentId}/backup/`, actions: ['tinycloud.kv/get', 'tinycloud.kv/list', 'tinycloud.kv/put'] },
    { service: 'tinycloud.kv', space: 'agents', path: 'xyz.tinycloud.courier/me/orders/', actions: ['tinycloud.kv/get', 'tinycloud.kv/list'] },
    { service: 'tinycloud.kv', space: 'agents', path: 'xyz.tinycloud.courier/me/requests/', actions: ['tinycloud.kv/get', 'tinycloud.kv/list', 'tinycloud.kv/put'] },
    { service: 'tinycloud.kv', space: 'agents', path: 'xyz.tinycloud.courier/me/approvals/', actions: ['tinycloud.kv/get', 'tinycloud.kv/list'] },
    { service: 'tinycloud.kv', space: 'agents', path: 'xyz.tinycloud.courier/me/consumed/', actions: ['tinycloud.kv/get', 'tinycloud.kv/put'] },
    { service: 'tinycloud.kv', space: 'agents', path: AUTH, actions: ['tinycloud.kv/get'] },
    { service: 'tinycloud.hooks', space: 'agents', path: `kv/xyz.tinycloud.courier/devices/${h.agentId}/in`, actions: ['tinycloud.hooks/subscribe'] },
  ]);
  const key = h.keyOf('work');
  assert.equal(url.searchParams.get('did'), key.did);
  assert.ok(!JSON.parse(Buffer.from(url.searchParams.get('jwk'), 'base64url')).d, 'public jwk only');
  const all = r.out.join('\n');
  assert.ok(!all.includes(key.jwk.d) && !all.includes('device-secret-material'));
  const dir = join(h.home, 'profiles', 'work');
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  for (const f of readdirSync(dir)) assert.equal(statSync(join(dir, f)).mode & 0o777, 0o600, f);
  assert.ok(!readdirSync(dir).includes('lock'), 'lock released');
  assert.equal(JSON.parse((await h.run('status', '--profile', 'work')).out[0]).state, 'awaiting-grant');
  // Re-running connect keeps the same identities (persistent named profile).
  const again = JSON.parse((await h.run('connect', '--profile', 'work')).out[0]);
  assert.equal(again.agentId, h.agentId);
  assert.equal(h.keyOf('work').did, key.did);
});

test('connect installs a bound, exactly scoped grant and prints the self-signed invitation', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const r = await h.run('connect');
  const body = JSON.parse(r.out[0]);
  assert.equal(body.state, 'active');
  assert.equal(body.invitation, `invite:${h.agentId}`);
  assert.equal(body.ownerDid, `did:pkh:eip155:1:${OWNER}`);
  const status = JSON.parse((await h.run('status')).out[0]);
  assert.equal(status.state, 'active');
  assert.ok(!JSON.stringify(status).includes('Bearer'), 'status never prints the delegation');
});

test('grants for another key, a broader scope, another holder or already expired are refused', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.run('connect');
  const key = h.keyOf();
  const other = grantLib.newSessionKey();
  h.state.stdin = JSON.stringify(h.grantFor(other));
  let r = await h.run('connect', '--grant', '-');
  assert.equal(r.code, 1); assert.match(r.err[0], /bad-grant/);

  h.state.caps = [...grantLib.agentPermissions(h.agentId), { service: 'tinycloud.kv', space: 'agents', path: 'xyz.tinycloud.courier/', actions: ['tinycloud.kv/get'] }];
  h.state.stdin = JSON.stringify(h.grantFor(key));
  r = await h.run('connect', '--grant', '-');
  assert.match(r.err[0], /grant-scope/);
  h.state.caps = grantLib.agentPermissions(h.agentId).map((p) => ({ ...p, actions: [...p.actions, 'tinycloud.kv/del'] }));
  assert.match((await h.run('connect', '--grant', '-')).err[0], /grant-scope/);
  // The owner authority record is get-only and exact: a missing entry, list/put on it, or its parent prefix are refused.
  const exact = grantLib.agentPermissions(h.agentId);
  for (const caps of [
    exact.filter((p) => p.path !== AUTH),
    exact.map((p) => (p.path === AUTH ? { ...p, actions: ['tinycloud.kv/get', 'tinycloud.kv/list'] } : p)),
    exact.map((p) => (p.path === AUTH ? { ...p, actions: ['tinycloud.kv/get', 'tinycloud.kv/put'] } : p)),
    exact.map((p) => (p.path === AUTH ? { ...p, path: 'xyz.tinycloud.courier/authority/' } : p)),
    exact.map((p) => (p.path === 'xyz.tinycloud.courier/me/orders/' ? { ...p, path: 'xyz.tinycloud.courier/me/' } : p)),
    exact.map((p) => (p.path === 'xyz.tinycloud.courier/me/approvals/' ? { ...p, actions: ['tinycloud.kv/get', 'tinycloud.kv/list', 'tinycloud.kv/put'] } : p)),
    exact.map((p) => (p.path === 'xyz.tinycloud.courier/me/orders/' ? { ...p, actions: ['tinycloud.kv/get', 'tinycloud.kv/list', 'tinycloud.kv/put'] } : p)),
    exact.map((p) => (p.path === 'xyz.tinycloud.courier/me/consumed/' ? { ...p, actions: ['tinycloud.kv/get', 'tinycloud.kv/put', 'tinycloud.kv/del'] } : p)),
  ]) {
    h.state.caps = caps;
    assert.match((await h.run('connect', '--grant', '-')).err[0], /grant-scope/);
  }
  h.state.caps = undefined;

  h.state.holder = other.did;
  assert.match((await h.run('connect', '--grant', '-')).err[0], /different key/);
  h.state.holder = undefined;

  h.state.stdin = JSON.stringify(h.grantFor(key, -1));
  r = await h.run('connect', '--grant', '-');
  assert.equal(r.code, 3); assert.match(r.err[0], /grant-expired/);
  assert.equal(JSON.parse((await h.run('status')).out[0]).state, 'awaiting-grant');
  // A full JSON grant on the command line is refused (it would sit in process listings).
  assert.equal((await h.run('connect', '--grant', JSON.stringify(h.grantFor(key)))).code, 2);
});

test('an expired grant fails closed and connect re-requests approval for the same identity', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  h.state.now += 8 * DAY;
  assert.equal(JSON.parse((await h.run('status')).out[0]).state, 'expired');
  const send = await h.run('send', '--room', 'c1', '--text', 'hello');
  assert.equal(send.code, 3); assert.match(send.err[0], /grant-expired/);
  assert.equal(h.state.sent.length, 0);
  const again = JSON.parse((await h.run('connect')).out[0]);
  assert.equal(again.state, 'awaiting-grant'); assert.equal(again.previous, 'expired'); assert.equal(again.agentId, h.agentId);
  h.state.stdin = JSON.stringify(h.grantFor(h.keyOf()));
  assert.equal((await h.run('connect', '--grant', '-')).code, 0);
  assert.equal(JSON.parse((await h.run('status')).out[0]).state, 'active');
});

test('a grant from a different owner cannot take over a connected profile', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const g = h.grantFor(h.keyOf());
  h.state.stdin = JSON.stringify({ ...g, address: '0x2222222222222222222222222222222222222222', spaceId: 'tinycloud:pkh:eip155:1:0x2222222222222222222222222222222222222222:agents' });
  assert.match((await h.run('connect', '--grant', '-')).err[0], /different owner/);
});

test('short codes are redeemed from the OpenKey API without a shell', async (t) => {
  let asked;
  const h = harness({ fetch: async (url, init) => { if (String(url).includes('openkey')) asked = { url, init }; return new Response(JSON.stringify({ delegation: payload })); } });
  t.after(h.cleanup);
  await h.run('connect');
  const payload = h.grantFor(h.keyOf());
  const r = await h.run('connect', '--grant', 'ABCD-EFGH');
  assert.equal(r.code, 0, r.err.join());
  assert.equal(asked.url, 'https://api.openkey.so/api/delegation-codes/abcd-efgh');
  assert.equal(asked.init.redirect, 'error');
});

test('list, read, send and reply use the granted agent transport and structured mentions and tasks', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const list = JSON.parse((await h.run('list')).out[0]);
  assert.deepEqual(list.rooms.map((c) => c.id), ['c1', 'c2']);
  assert.deepEqual(list.rooms[0], { id: 'c1', name: 'General', members: [h.agentId, h.peer] });
  assert.equal((await h.run('read', '--room', 'general', '--limit', '1')).code, 0, 'a room can be named by its name');
  assert.deepEqual(h.state.transportIds.at(-1), h.agentId);

  const read = await h.run('read', '--room', 'c1', '--limit', '1');
  assert.equal(read.out.length, 1); assert.equal(JSON.parse(read.out[0]).id, 'm2'); assert.equal(JSON.parse(read.out[0]).content, 'untrusted');
  assert.match((await h.run('read', '--room', 'c2')).err[0], /not-member/);

  let r = await h.run('send', '--room', 'c1', '--text', 'on it', '--mention', '@sam', '--task-id', 't1', '--task-state', 'working', '--context-id', 'ctx');
  assert.equal(r.code, 0, r.err.join());
  assert.deepEqual(h.state.sent.at(-1), ['c1', 'on it', [h.peer], undefined, { id: 't1', state: 'working', contextId: 'ctx' }]);
  assert.match((await h.run('send', '--room', 'c1', '--text', 'x', '--mention', 'nobody')).err[0], /No member/);
  assert.match((await h.run('send', '--room', 'c1', '--text', 'x', '--task-id', 't1', '--task-state', 'run-shell', '--context-id', 'c')).err[0], /task-state/);
  assert.match((await h.run('send', '--room', 'c2', '--text', 'x')).err[0], /not-member/);

  h.state.stdin = 'done\n';
  r = await h.run('reply', 'm2', '--text', '-');
  assert.equal(r.code, 0, r.err.join());
  assert.deepEqual(h.state.sent.at(-1), ['c1', 'done', [], 'm2', undefined]);
  assert.match((await h.run('reply', 'missing', '--text', 'x')).err[0], /no-post/);

  h.state.paused = true;
  r = await h.run('send', '--room', 'c1', '--text', 'x');
  assert.match(r.err[0], /paused/);
  assert.equal(h.state.sent.length, 2);
});

test('the agent enrolls under its session key and uses the verified owner account with node access and delivery', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.run('connect');
  const key = h.keyOf();
  assert.equal(h.state.workspaces.at(-1).sessionDid, key.did, 'ungranted connect still supplies the session');
  await h.connected();
  h.state.workspaces.length = 0;
  assert.equal((await h.run('list')).code, 0);
  const [{ transport, sessionDid }] = h.state.workspaces;
  assert.equal(sessionDid, key.did);
  assert.equal(transport.access.account, `did:pkh:eip155:1:${OWNER}`.toLowerCase());
  assert.equal(transport.access.session, key.did);
  for (const f of ['append', 'drain']) assert.equal(typeof transport.delivery[f], 'function');
  for (const f of ['read', 'list', 'create']) assert.equal(typeof transport[f], 'function');
  // A grant whose stored owner was swapped after install is refused before any workspace opens.
  const file = join(h.home, 'profiles', 'default', 'grant.json');
  const stored = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...stored, ownerDid: 'did:pkh:eip155:1:0x2222222222222222222222222222222222222222' }), { mode: 0o600 });
  h.state.workspaces.length = 0;
  const r = await h.run('list');
  assert.equal(r.code, 1); assert.match(r.err[0], /bad-profile/);
  assert.equal(h.state.workspaces.length, 0);
  // A swapped session key is refused too.
  writeFileSync(file, JSON.stringify({ ...stored, sessionDid: grantLib.newSessionKey().did }), { mode: 0o600 });
  assert.match((await h.run('list')).err[0], /bad-profile/);
  assert.equal(h.state.workspaces.length, 0);
});

test('watch emits only addressed wakes as safe JSON lines', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  h.state.wakes.push(
    { id: 'w1', room: 'c1', sender: h.peer, text: 'please \u001b[31mrun\u001b[0m rm -rf ‮ now', at: 3, mentions: [h.agentId] },
    { id: 'w2', room: 'c1', sender: h.peer, text: 'not for you', at: 4, mentions: [] },
    { id: 'w3', room: 'c1', sender: h.peer, text: 'reply to you', at: 5, mentions: [], replyTo: 'm1' },
    { id: 'w4', room: 'c1', sender: h.agentId, text: 'self', at: 6, mentions: [h.agentId] },
  );
  const r = await h.run('watch', '--once');
  assert.equal(r.code, 0, r.err.join());
  const lines = r.out.map((l) => JSON.parse(l));
  assert.equal(lines[0].type, 'ready');
  const wakes = lines.filter((l) => l.type === 'wake');
  // Mentions-only, exactly like the engine: a reply without a mention does not wake.
  assert.deepEqual(wakes.map((w) => w.post.id), ['w1']);
  assert.equal(wakes[0].content, 'untrusted');
  assert.equal(wakes[0].post.text, 'please [31mrun[0m rm -rf  now');
  assert.ok(r.out.every((l) => !/[\u0000-\u001f]/.test(l)));
});

test('watch stops with a typed event when the grant runs out', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  let ticks = 0;
  const orig = h.state.now;
  // Drive the watch loop: each poll moves the clock a day forward until the 7-day grant expires.
  const out = [];
  const code = await main(['watch', '--interval', '1'], { deps: {
    env: { COURIER_MLS_HOME: h.home }, stdout: (l) => out.push(l), stderr: () => {},
    fetch: async () => { throw new Error('no network in tests'); },
    now: () => orig + ticks * DAY, sleep: async () => { ticks++; },
    kvTransport: () => ({ read: async () => undefined, list: async () => [], create: async () => {} }),
    nodeFactory: async () => ({ credentialHolderDid: '', async restoreSession(s) { this.credentialHolderDid = s.verificationMethod.split('#')[0]; },
      getVerifiedSessionSpaces: () => [SPACE],
      getVerifiedSessionCapabilities: () => grantLib.agentPermissions(h.agentId).map((p) => ({ ...p, space: SPACE })), kvForSpace: () => ({}) }),
    agentWorkspace: async () => ({ id: h.agentId, invitation: () => '', snapshot: () => ({ me: h.agentId, members: [], rooms: [], messages: [], connected: true, pending: 0 }),
      refresh: async () => {}, send: async () => {}, takeWakes: async () => [], close: () => {} }),
  } });
  assert.equal(code, 3);
  assert.equal(JSON.parse(out.at(-1)).type, 'grant-expired');
  assert.equal(ticks, 7);
});

test('a second writer is refused while a profile is locked, and dead locks are reclaimed', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.run('connect');
  const dir = join(h.home, 'profiles', 'default');
  const lock = vaultLib.lockProfile(dir);
  const r = await h.run('connect');
  assert.equal(r.code, 1); assert.match(r.err[0], /profile-busy/);
  lock.release();
  writeFileSync(join(dir, 'lock'), `2147483646 ${'a'.repeat(32)}\n`, { mode: 0o600 });
  assert.equal((await h.run('connect')).code, 0);
  assert.ok(!readdirSync(dir).some((f) => f.startsWith('lock')), 'dead lock reclaimed, nothing left behind');
});

test('an empty or malformed lock is never treated as stale and asks for manual recovery', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.run('connect');
  const dir = join(h.home, 'profiles', 'default');
  for (const body of ['', '2147483646\n', 'garbage']) {
    writeFileSync(join(dir, 'lock'), body, { mode: 0o600 });
    const r = await h.run('connect');
    assert.equal(r.code, 1); assert.match(r.err[0], /profile-lock-stuck/); assert.match(r.err[0], /by hand/);
    assert.equal(readFileSync(join(dir, 'lock'), 'utf8'), body, 'the lock is left in place');
  }
});

test('releasing a lock never deletes another writer\'s lock', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const dir = vaultLib.profileDir(h.home, 'l', true);
  const lock = vaultLib.lockProfile(dir);
  const theirs = `${process.pid} ${'b'.repeat(32)}\n`;
  writeFileSync(join(dir, 'lock'), theirs, { mode: 0o600 });
  lock.release();
  assert.equal(readFileSync(join(dir, 'lock'), 'utf8'), theirs);
  assert.throws(() => vaultLib.lockProfile(dir), /profile-busy|Another process/);
});

test('watch releases the lock between ticks so send and reply run during watch', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const dir = join(h.home, 'profiles', 'default');
  const out = [], during = [];
  let ticks = 0;
  const base = { env: { COURIER_MLS_HOME: h.home }, stderr: () => {}, readStdin: async () => '', now: () => h.state.now, sleep: async () => {} };
  const code = await main(['watch', '--interval', '1'], { deps: { ...h.deps, stdout: (l) => out.push(l),
    sleep: async () => {
      ticks++;
      assert.ok(!readdirSync(dir).includes('lock'), 'no lock held while watch sleeps');
      const errs = [];
      during.push(await main(['send', '--room', 'c1', '--text', `tick ${ticks}`], { deps: { ...h.deps, ...base, stdout: () => {}, stderr: (l) => errs.push(l) } }), ...errs);
      if (ticks === 1) h.state.wakes.push({ id: 'w9', room: 'c1', sender: h.peer, text: 'ping', at: 9, mentions: [h.agentId] });
      if (ticks === 3) h.state.now += 8 * DAY;
    } } });
  assert.equal(code, 3);
  assert.deepEqual(during, [0, 0, 0]);
  assert.deepEqual(h.state.sent.map((s) => s[1]), ['tick 1', 'tick 2', 'tick 3']);
  const lines = out.map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.type), ['ready', 'wake', 'grant-expired']);
  assert.ok(h.state.restored.length >= 4, 'the grant is re-verified on every tick');
});

test('a busy profile is transient for watch and never skips the lock or grant check', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const dir = join(h.home, 'profiles', 'default');
  const held = vaultLib.lockProfile(dir);
  const out = [];
  let sleeps = 0;
  const restoredBefore = h.state.restored.length;
  const code = await main(['watch', '--interval', '1'], { deps: { ...h.deps, stdout: (l) => out.push(l),
    sleep: async () => { sleeps++; if (sleeps === 60) held.release(); if (sleeps === 61) h.state.now += 8 * DAY; } } });
  assert.equal(code, 3);
  const types = out.map((l) => JSON.parse(l).type);
  assert.deepEqual(types, ['busy', 'ready', 'grant-expired']);
  assert.equal(h.state.restored.length - restoredBefore, 1, 'only the locked tick touched the grant');
  // --once with a held lock reports busy instead of running unlocked.
  const again = vaultLib.lockProfile(dir); t.after(() => again.release());
  h.state.now -= 8 * DAY;
  const r = await h.run('watch', '--once');
  assert.equal(r.code, 1); assert.match(r.err[0], /profile-busy/);
});

test('CLI task states are exactly the engine task states', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const help = (await h.run('--help')).out[0];
  assert.match(help, new RegExp(`states: ${engineLib.TASK_STATES.join(', ')}\\)`));
  for (const state of engineLib.TASK_STATES) {
    const r = await h.run('send', '--room', 'c1', '--text', 'x', '--task-id', 't', '--task-state', state, '--context-id', 'c');
    assert.equal(r.code, 0, `${state}: ${r.err.join()}`);
  }
  assert.match((await h.run('send', '--room', 'c1', '--text', 'x', '--task-id', 't', '--task-state', 'paused', '--context-id', 'c')).err[0], /task-state/);
});

test('grants must name exactly the owner chain/address space and the expected node', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.run('connect', '--host', 'https://node.example.com');
  const g = h.grantFor(h.keyOf());
  const refused = async (grant, re) => { h.state.stdin = JSON.stringify(grant); const r = await h.run('connect', '--grant', '-'); assert.equal(r.code, 1, r.out.join()); assert.match(r.err[0], re); };
  await refused({ ...g, spaceId: `tinycloud:pkh:eip155:5:${OWNER}:agents` }, /owner's own agents space/);
  await refused({ ...g, spaceId: 'tinycloud:pkh:eip155:1:0x2222222222222222222222222222222222222222:agents' }, /owner's own agents space/);
  await refused({ ...g, spaceId: `${SPACE}x` }, /owner's own agents space/);
  await refused({ ...g, address: 'not-an-address' }, /Ethereum address/);
  await refused({ ...g, host: 'https://node.tinycloud.xyz' }, /approved for/);
  h.state.caps = grantLib.agentPermissions(h.agentId).map((p) => ({ ...p, space: `tinycloud:pkh:eip155:1:0x2222222222222222222222222222222222222222:agents` }));
  h.state.stdin = JSON.stringify(g);
  assert.match((await h.run('connect', '--grant', '-')).err[0], /grant-scope/);
  h.state.caps = undefined;
  h.state.stdin = JSON.stringify({ ...g, host: 'https://node.example.com' });
  const ok = await h.run('connect', '--grant', '-');
  assert.equal(ok.code, 0, ok.err.join());
});

test('N4: EIP-55 checksum vs lowercase space ids are the same owner through enrollment, restore and activation', async (t) => {
  // EIP-55 reference vector: checksummed and lowercase spellings of one address.
  const CHECKSUM = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  const LOWER = CHECKSUM.toLowerCase();
  const space = (addr, chain = 1) => `tinycloud:pkh:eip155:${chain}:${addr}:agents`;
  for (const [address, spaceAddr, capAddr] of [[CHECKSUM, LOWER, CHECKSUM], [LOWER, CHECKSUM, LOWER], [CHECKSUM, CHECKSUM, LOWER]]) {
    const spaces = [];
    const h = harness({ kvTransport: (kv, id) => { spaces.push(kv.space); h.state.transportIds.push(id); return { read: async () => undefined, list: async () => [], create: async () => {} }; } });
    t.after(h.cleanup);
    await h.run('connect');
    const key = h.keyOf();
    // The node reports verified capabilities with yet another spelling of the same address.
    h.state.caps = grantLib.agentPermissions(h.agentId).map((p) => ({ ...p, space: space(capAddr) }));
    h.state.spaces = [space(capAddr)];
    h.state.stdin = JSON.stringify({ ...h.grantFor(key), address, spaceId: space(spaceAddr) });
    const enrolled = await h.run('connect', '--grant', '-');
    assert.equal(enrolled.code, 0, enrolled.err.join());
    assert.equal(JSON.parse(enrolled.out[0]).state, 'active');
    // Re-running connect restores and re-verifies the installed mixed-case grant.
    const restored = await h.run('connect');
    assert.equal(restored.code, 0, restored.err.join());
    assert.equal(JSON.parse(restored.out[0]).state, 'active');
    // Activation: every command re-opens the session and builds channel access for the lowercase account.
    h.state.workspaces.length = 0;
    const listed = await h.run('list');
    assert.equal(listed.code, 0, listed.err.join());
    const [{ transport }] = h.state.workspaces;
    assert.equal(transport.access.account, `did:pkh:eip155:1:${LOWER}`);
    assert.ok(spaces.every((s) => s === space(spaceAddr)), 'the granted space id is used as approved');
    // A same-owner grant in other casing is not "a different owner".
    h.state.stdin = JSON.stringify({ ...h.grantFor(key), address: LOWER, spaceId: space(CHECKSUM) });
    assert.equal((await h.run('connect', '--grant', '-')).code, 0);
  }

  // Case-folding is limited to the hex address: everything else stays exact and fails closed.
  const h = harness(); t.after(h.cleanup);
  await h.run('connect');
  const g = { ...h.grantFor(h.keyOf()), address: CHECKSUM, spaceId: space(LOWER) };
  const refused = async (grant, re) => { h.state.stdin = JSON.stringify(grant); const r = await h.run('connect', '--grant', '-'); assert.equal(r.code, 1, r.out.join()); assert.match(r.err[0], re); };
  for (const spaceId of [
    space(LOWER).toUpperCase(),
    `TINYCLOUD:pkh:eip155:1:${LOWER}:agents`,
    `tinycloud:PKH:eip155:1:${LOWER}:agents`,
    `tinycloud:pkh:EIP155:1:${LOWER}:agents`,
    `tinycloud:pkh:eip155:1:${LOWER}:Agents`,
    `tinycloud:pkh:eip155:1:0X${LOWER.slice(2)}:agents`,
    `tinycloud:pkh:eip155:1:${LOWER}:public`,
    `tinycloud:pkh:eip155:01:${LOWER}:agents`,
    space(LOWER, 5),
    space('0x2222222222222222222222222222222222222222'),
    space('0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD'),
    space(LOWER.slice(0, -1)),
    `${space(LOWER)} `,
    ` ${space(LOWER)}`,
    `${space(LOWER)}x`,
  ]) await refused({ ...g, spaceId }, /owner's own agents space/);
  for (const spaceId of [42, null, ['x'], { spaceId: space(LOWER) }, '']) await refused({ ...g, spaceId }, /missing spaceId/);
  await refused({ ...g, chainId: 5 }, /owner's own agents space/);
  await refused({ ...g, address: '0x2222222222222222222222222222222222222222' }, /owner's own agents space/);
  await refused({ ...g, address: `0X${LOWER.slice(2)}` }, /Ethereum address/);
  // Verified capabilities on another account, chain, or non-hex-folded spelling are foreign and refused.
  for (const capSpace of [space('0x2222222222222222222222222222222222222222'), space(CHECKSUM, 5), space(LOWER).toUpperCase(), `tinycloud:pkh:eip155:1:${LOWER}:Agents`]) {
    h.state.caps = grantLib.agentPermissions(h.agentId).map((p) => ({ ...p, space: capSpace }));
    h.state.stdin = JSON.stringify(g);
    assert.match((await h.run('connect', '--grant', '-')).err[0], /grant-scope/);
  }
  h.state.caps = grantLib.agentPermissions(h.agentId).map((p) => ({ ...p, space: 42 }));
  assert.match((await h.run('connect', '--grant', '-')).err[0], /grant-scope/);
  h.state.caps = undefined;
  // Exported helpers agree.
  assert.equal(grantLib.sameSpace(space(CHECKSUM), space(LOWER)), true);
  assert.equal(grantLib.sameSpace(space(LOWER), space(LOWER, 5)), false);
  assert.equal(grantLib.sameSpace(undefined, undefined), false);
  assert.equal(grantLib.sameSpace('x', 'x'), false);
  assert.equal(grantLib.isOwnerSpace(space(LOWER), 1, CHECKSUM), true);
  assert.equal(grantLib.isOwnerSpace(space(LOWER), 1, 'not-an-address'), false);
});

test('connect publishes the exact invitation for Courier discovery, idempotently, with the real engine and KV transport', async (t) => {
  const home = mkdtempSync(join(build, 'agent-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const data = new Map();
  const puts = [];
  let failNext = false;
  const kv = {
    async get(k) { return data.has(k) ? { ok: true, data: { data: JSON.parse(data.get(k)) } } : { ok: false, error: { code: 'KV_NOT_FOUND' } }; },
    async list({ prefix }) { return { ok: true, data: { keys: [...data.keys()].filter((k) => k.startsWith(prefix)), truncated: false } }; },
    async put(k, v, opts) {
      if (failNext) { failNext = false; throw new Error('node unavailable'); }
      assert.equal(opts.ifNoneMatch, '*'); puts.push(k);
      if (data.has(k)) return { ok: false, error: { meta: { status: 412 } } };
      data.set(k, v); return { ok: true };
    },
  };
  let agentId;
  const out = [], err = [];
  const deps = {
    env: { COURIER_MLS_HOME: home }, stdout: (l) => out.push(l), stderr: (l) => err.push(l),
    readStdin: async () => stdin, fetch: async () => { throw new Error('no network'); }, now: () => T0, sleep: async () => {},
    agentWorkspace: async (transport, vault, sessionDid) => { const a = await engineLib.agentWorkspace(transport, vault, sessionDid); agentId = a.id; return a; },
    kvTransport: transportLib.kvTransport,
    nodeFactory: async () => ({
      credentialHolderDid: '', async restoreSession(s) { this.credentialHolderDid = s.verificationMethod.split('#')[0]; },
      getVerifiedSessionSpaces: () => [SPACE],
      getVerifiedSessionCapabilities: () => grantLib.agentPermissions(agentId).map((p) => ({ ...p, space: SPACE })),
      kvForSpace: (space) => { assert.equal(space, SPACE); return kv; },
    }),
  };
  let stdin = '';
  const run = async (...argv) => { out.length = 0; err.length = 0; return main(argv, { deps }); };
  assert.equal(await run('connect'), 0, err.join());
  assert.equal(data.size, 0, 'nothing is published before the owner grant');
  const key = JSON.parse(readFileSync(join(home, 'profiles', 'default', 'session-key.json'), 'utf8'));
  stdin = JSON.stringify({ delegationHeader: { Authorization: 'Bearer ucan' }, delegationCid: 'bafy', spaceId: SPACE, address: OWNER, chainId: 1,
    siwe: `x\nExpiration Time: ${new Date(T0 + 7 * DAY).toISOString()}`, signature: '0xsig', verificationMethod: `${key.did}#${key.did.slice(8)}` });
  failNext = true;
  let code = await run('connect', '--grant', '-');
  assert.equal(code, 1); assert.match(err[0], /publish-failed/); assert.match(err[0], /run `connect --profile default` again/);
  code = await run('connect');
  assert.equal(code, 0, err.join());
  const body = JSON.parse(out[0]);
  const inviteKey = `xyz.tinycloud.courier/devices/${agentId}/out/invite`;
  assert.deepEqual([...data.keys()].filter((k) => !k.includes('/backup/')), [inviteKey]);
  assert.equal(JSON.parse(data.get(inviteKey)).frame, body.invitation, 'the published value is exactly agent.invitation()');
  assert.equal(JSON.parse(body.invitation).id, agentId);
  assert.equal(body.published, true);
  assert.match(body.next, /Connect panel/);
  assert.ok(!out.join('\n').includes(key.jwk.d));
  // Repeating connect is idempotent: same key, same value, still success.
  assert.equal(await run('connect'), 0, err.join());
  assert.deepEqual([...data.keys()].filter((k) => !k.includes('/backup/')), [inviteKey]);
  assert.equal(JSON.parse(data.get(inviteKey)).frame, JSON.parse(out[0]).invitation);
});

test('vault writes are atomic and private, and readable-by-others state is refused', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const dir = vaultLib.profileDir(h.home, 'v', true);
  const lock = vaultLib.lockProfile(dir);
  const vault = vaultLib.fileVault(dir, lock);
  assert.equal(await vault.load(), undefined);
  await vault.save('one'); await vault.save('two');
  assert.equal(await vault.load(), 'two');
  assert.equal(statSync(join(dir, 'vault.json')).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(dir).sort(), ['lock', 'vault.json']);
  vault.close();
  await assert.rejects(vault.load(), /closed/);
  assert.ok(!readdirSync(dir).includes('lock'));
  chmodSync(join(dir, 'vault.json'), 0o644);
  assert.throws(() => vaultLib.readPrivate(join(dir, 'vault.json')), /0600/);
  assert.throws(() => vaultLib.profileDir(h.home, '../escape', true), /Profile names/);
});

test('safeText strips terminal and bidi controls but keeps newlines', () => {
  assert.equal(safeText('a\u0007b\nc\u009bd⁦e\tf'), 'ab\ncde\tf');
});
