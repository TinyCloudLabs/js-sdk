// courier watch for rooms: webhooks, --all, wakes, debounce/budget, service units, grant renewal.
// Runs against the compiled package in dist (npm run build).
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ed25519 } from '@noble/curves/ed25519.js';

const here = dirname(fileURLToPath(import.meta.url));
const build = join(here, '..', process.env.COURIER_AGENT_BUILD || 'dist/mls');
const { main } = await import(join(build, 'v2', 'cli.js'));
const grantLib = await import(join(build, 'agent-grant.js'));
const webhookLib = await import(join(build, 'webhook.js'));
const watchLib = await import(join(build, 'watch.js'));
const renewalLib = await import(join(build, 'renewal.js'));

const T0 = Date.parse('2026-12-11T00:00:00Z');
const DAY = 86_400_000;
const OWNER = '0x1111111111111111111111111111111111111111';
const OWNER_DID = `did:pkh:eip155:1:${OWNER}`;
const SPACE = `tinycloud:pkh:eip155:1:${OWNER}:agents`;
const SECRET = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');

function randomDid() { return grantLib.ed25519DidKey(ed25519.getPublicKey(ed25519.utils.randomSecretKey())); }

/** A real engine vault device: the webhook v1a key. */
function deviceVault() {
  const seed = ed25519.utils.randomSecretKey();
  const id = grantLib.ed25519DidKey(ed25519.getPublicKey(seed));
  const secret = JSON.stringify({ v: 1, kind: 'device', id, seed: Buffer.from(seed).toString('base64url'), packages: [] });
  return { id, json: JSON.stringify({ v: 3, device: { id, secret, packages: [] } }) };
}

function harness() {
  const home = mkdtempSync(join(tmpdir(), 'mls-watch-'));
  const agentId = randomDid();
  const peer = randomDid();
  const out = [], err = [];
  const state = { now: T0, stdin: '', wakes: [], extra: [], restored: 0 };
  const snapshot = () => ({
    me: agentId, connected: true, pending: 0,
    members: [{ id: agentId, name: 'bot', role: 'agent', paused: false }, { id: peer, name: 'sam', role: 'human', paused: false }],
    rooms: [{ id: 'c1', name: 'general', members: [agentId, peer] }],
    messages: [
      { id: 'm1', room: 'c1', sender: agentId, text: 'mine', at: 1, mentions: [] },
      { id: 'm2', room: 'c1', sender: peer, text: 'hi @bot', at: 2, mentions: [agentId] },
      ...state.extra,
    ],
  });
  let saveVault = true;
  const deps = {
    env: { COURIER_MLS_HOME: home },
    stdout: (l) => out.push(l), stderr: (l) => err.push(l),
    readStdin: async () => state.stdin,
    fetch: async () => { throw new Error('no network in tests'); },
    now: () => state.now,
    sleep: async () => {},
    nodeFactory: async () => ({
      credentialHolderDid: '',
      async restoreSession(s) { state.restored++; this.credentialHolderDid = s.verificationMethod.split('#')[0]; },
      getVerifiedSessionSpaces: () => [SPACE],
      getVerifiedSessionCapabilities: () => grantLib.managerPermissions().map((p) => ({ ...p, space: SPACE })),
      kvForSpace: (space) => ({ space, get: async () => ({ ok: false, error: { code: 'KV_NOT_FOUND' } }) }),
    }),
    openRooms: async ({ vault }) => {
      if (saveVault) await vault.save(JSON.stringify({ secret: 'placeholder' }));
      return {
        device: agentId, snapshot, refresh: async () => {}, listen: async () => [],
        send: async () => {}, takeWakes: async () => state.wakes.splice(0), takeNotices: async () => [], close: async () => {},
      };
    },
  };
  const run = async (argv, extra = {}) => {
    out.length = 0; err.length = 0;
    const code = await main(argv, { prog: 'courier', deps: { ...deps, ...extra } });
    return { code, out: [...out], err: [...err], events: out.filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)) };
  };
  const dir = join(home, 'profiles', 'default');
  const keyOf = () => JSON.parse(readFileSync(join(dir, 'session-key.json'), 'utf8'));
  const grantFor = (key, expiresAt) => ({
    delegationHeader: { Authorization: 'Bearer ucan' }, delegationCid: 'bafy', spaceId: SPACE, address: OWNER, chainId: 1,
    siwe: `example.com wants you to sign in\nExpiration Time: ${new Date(expiresAt).toISOString()}`, signature: '0xsig',
    verificationMethod: `${key.did}#${key.did.slice(8)}`, jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x },
  });
  const connected = async (days = 30) => {
    await run(['connect']);
    state.stdin = JSON.stringify(grantFor(keyOf(), state.now + days * DAY));
    const r = await run(['connect', '--grant', '-']);
    assert.equal(r.code, 0, r.err.join('\n'));
  };
  const useDeviceVault = () => {
    const v = deviceVault();
    writeFileSync(join(dir, 'rooms.json'), v.json, { mode: 0o600 });
    saveVault = false;
    return v.id;
  };
  const grant = () => JSON.parse(readFileSync(join(dir, 'grant.json'), 'utf8'));
  return { home, dir, agentId, peer, state, deps, run, keyOf, grantFor, connected, useDeviceVault, grant, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}

// ---------- webhook signatures ----------

test('webhook signatures verify with the shared secret and the device key; changed, stale and repeated deliveries are refused', () => {
  const v = deviceVault();
  const signer = webhookLib.deviceSigner(v.json);
  assert.equal(signer.did, v.id);
  const target = { url: 'https://hooks.test/x', secret: webhookLib.parseWebhookSecret(SECRET), signer };
  const body = JSON.stringify({ type: 'wake', post: { id: 'p1', room: 'r1' } });
  const now = 1_800_000_000;
  const headers = webhookLib.webhookHeaders(target, 'msg_1', now, body);
  assert.match(headers['webhook-signature'], /^v1,[A-Za-z0-9+/=]+ v1a,[A-Za-z0-9+/=]+$/);
  assert.equal(headers['webhook-signer'], v.id);
  assert.equal(headers['webhook-id'], 'msg_1');

  const seen = new Set();
  assert.deepEqual(webhookLib.verifyWebhook(headers, body, { secret: SECRET, signerDid: v.id, now, seen }), JSON.parse(body));
  // Each key alone is enough for a receiver that holds only that one (seen: false checks the same delivery again).
  assert.ok(webhookLib.verifyWebhook(headers, body, { secret: SECRET, now, seen: false }));
  assert.ok(webhookLib.verifyWebhook(headers, body, { signerDid: v.id, now, seen: false }));

  assert.throws(() => webhookLib.verifyWebhook(headers, body, { secret: SECRET, now, seen }), /already processed/);
  assert.throws(() => webhookLib.verifyWebhook(headers, body.replace('p1', 'p2'), { secret: SECRET, now }), /bad v1/);
  assert.throws(() => webhookLib.verifyWebhook(headers, body.replace('p1', 'p2'), { signerDid: v.id, now }), /bad v1a/);
  assert.throws(() => webhookLib.verifyWebhook({ ...headers, 'webhook-timestamp': String(now + 1) }, body, { secret: SECRET, now }), /bad v1/);
  assert.throws(() => webhookLib.verifyWebhook({ ...headers, 'webhook-id': 'msg_2' }, body, { signerDid: v.id, now }), /bad v1a/);
  assert.throws(() => webhookLib.verifyWebhook(headers, body, { secret: SECRET, now: now + 301 }), /tolerance/);
  assert.throws(() => webhookLib.verifyWebhook(headers, body, { secret: 'whsec_' + Buffer.from('another secret, 16+ bytes').toString('base64'), now }), /bad v1/);
  assert.throws(() => webhookLib.verifyWebhook(headers, body, { signerDid: randomDid(), now }), /unexpected signer/);

  // Without a shared secret only the device signature is sent.
  const unsigned = webhookLib.webhookHeaders({ signer }, 'msg_3', now, body);
  assert.match(unsigned['webhook-signature'], /^v1a,/);
  assert.throws(() => webhookLib.verifyWebhook(unsigned, body, { secret: SECRET, now }), /bad v1/);
});

test('webhook URLs are HTTPS (or this machine) without credentials or fragments; short secrets are refused', () => {
  assert.equal(webhookLib.webhookUrl('https://hooks.test/a?b=1'), 'https://hooks.test/a?b=1');
  for (const ok of ['http://localhost:8080/h', 'http://127.0.0.1/h', 'http://[::1]:9/h']) assert.ok(webhookLib.webhookUrl(ok));
  for (const bad of ['http://hooks.test/a', 'ftp://hooks.test', 'https://u:p@hooks.test/', 'https://hooks.test/#frag', 'not a url']) {
    assert.throws(() => webhookLib.webhookUrl(bad), { code: 'usage' }, bad);
  }
  assert.throws(() => webhookLib.parseWebhookSecret('short'), { code: 'usage' });
  assert.throws(() => webhookLib.deviceSigner(JSON.stringify({ secret: 'placeholder' })), { code: 'usage' });
});

test('webhook delivery retries server errors with the same id, never retries a refusal, and logs only the origin', async () => {
  const v = deviceVault();
  const target = { url: 'https://hooks.test/private/path?token=abc', secret: webhookLib.parseWebhookSecret(SECRET), signer: webhookLib.deviceSigner(v.json) };
  const calls = [], sleeps = [], logs = [];
  const statuses = [503, 500, 204];
  const deps = {
    fetch: async (url, init) => { calls.push({ url, init }); return new Response(null, { status: statuses.shift() }); },
    now: () => 1_800_000_000_000, sleep: async (ms) => { sleeps.push(ms); }, log: (l) => logs.push(l),
  };
  assert.equal(await webhookLib.deliverWebhook(target, { type: 'ready' }, deps, 'msg_a'), true);
  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [1000, 2000]);
  for (const c of calls) {
    assert.equal(c.init.redirect, 'manual');
    assert.equal(c.init.headers['webhook-id'], 'msg_a');
    webhookLib.verifyWebhook(c.init.headers, c.init.body, { secret: SECRET, signerDid: v.id, now: 1_800_000_000, seen: false });
  }
  calls.length = 0;
  deps.fetch = async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 400 }); };
  assert.equal(await webhookLib.deliverWebhook(target, { type: 'ready' }, deps, 'msg_b'), false);
  assert.equal(calls.length, 1);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /https:\/\/hooks\.test/);
  assert.doesNotMatch(logs[0], /private|token|abc/);
});

test('watch --webhook delivers every event signed, with the room named room', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const deviceId = h.useDeviceVault();
  const secretFile = join(h.home, 'hook-secret');
  writeFileSync(secretFile, `${SECRET}\n`, { mode: 0o600 });
  h.state.wakes.push({ id: 'w1', room: 'c1', sender: h.peer, text: 'hey @bot', at: 3, mentions: [h.agentId] });
  const posted = [];
  const fetch = async (url, init) => { posted.push({ url, init }); return new Response(null, { status: 200 }); };
  const r = await h.run(['watch', '--once', '--webhook', 'https://hooks.test/courier', '--webhook-secret-file', secretFile], { fetch, now: () => Date.now() });
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.deepEqual(r.events.map((e) => e.type), ['ready', 'wake']);
  assert.equal(posted.length, 2);
  const seen = new Set();
  const bodies = posted.map((p) => {
    assert.equal(p.url, 'https://hooks.test/courier');
    return webhookLib.verifyWebhook(p.init.headers, p.init.body, { secret: SECRET, signerDid: deviceId, seen });
  });
  assert.deepEqual(bodies, r.events);
  assert.equal(bodies[1].post.room, 'c1');
  assert.ok(r.err.every((l) => !l.includes('whsec_') && !l.includes('0123456789abcdef')));
});

test('watch --webhook refuses a plain-http remote receiver and a profile without a device key', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  let r = await h.run(['watch', '--once', '--webhook', 'http://hooks.test/x']);
  assert.equal(r.code, 2); assert.match(r.err[0], /must use https:\/\//);
  r = await h.run(['watch', '--once', '--webhook', 'https://hooks.test/x']);
  assert.equal(r.code, 2); assert.match(r.err[0], /connected profile/);
  r = await h.run(['watch', '--once', '--bogus']);
  assert.equal(r.code, 2); assert.match(r.err[0], /Unknown option '--bogus'/);
});

test('watch --webhook-secret-file must be private to its owner', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  h.useDeviceVault();
  const secretFile = join(h.home, 'hook-secret');
  writeFileSync(secretFile, `${SECRET}\n`, { mode: 0o600 });
  chmodSync(secretFile, 0o640);
  const fetch = async () => new Response(null, { status: 200 });
  for (const argv of [
    ['watch', '--once', '--webhook', 'https://hooks.test/c', '--webhook-secret-file', secretFile],
    ['watch', '--install-systemd', '--dry-run', '--webhook', 'https://hooks.test/c', '--webhook-secret-file', secretFile],
  ]) {
    const r = await h.run(argv, { fetch, watch: { homedir: '/home/u', invocation: [process.execPath, '/opt/courier/cli.js', 'watch'] } });
    assert.equal(r.code, 2, argv.join(' '));
    assert.match(r.err[0], /can be read or changed by other users \(mode 640\)/);
    assert.match(r.err[0], /chmod 600/);
    assert.ok(r.err.every((l) => !l.includes('whsec_')));
  }
  chmodSync(secretFile, 0o600);
  const r = await h.run(['watch', '--once', '--webhook', 'https://hooks.test/c', '--webhook-secret-file', secretFile], { fetch, now: () => Date.now() });
  assert.equal(r.code, 0, r.err.join('\n'));
});

test('watch flags work before the word watch too', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  let r = await h.run(['--all', 'watch', '--once']);
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.equal(r.events[0].react, 'all');
  r = await h.run(['--profile', 'default', '--interval', '7', '--all', '--once', 'watch']);
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.equal(r.events[0].react, 'all');
  r = await h.run(['--webhook', 'http://hooks.test/x', 'watch', '--once']);
  assert.equal(r.code, 2); assert.match(r.err[0], /must use https:\/\//);
  r = await h.run(['--bogus', 'watch']);
  assert.equal(r.code, 2); assert.match(r.err[0], /Unknown option '--bogus'/);
  r = await h.run(['--help', 'watch']);
  assert.equal(r.code, 0); assert.match(r.out.join('\n'), /Flags may come\s+before or after the word watch/);

  // The top-level `courier` / `tc courier` parser (and the guard, which uses it) finds the same command word.
  const { parseArgs } = await import(join(here, '..', 'dist', 'args.js'));
  for (const argv of [['--all', 'watch'], ['--once', '--all', 'watch'], ['--webhook', 'https://hooks.test/c', '--all', 'watch']]) {
    assert.equal(parseArgs(argv).positional[0], 'watch', argv.join(' '));
  }
});

// ---------- --all vs mentions ----------

test('watch wakes on mentions and unmentioned posts by default and on every new post with --all', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  // First --all run takes a baseline: what is already in the room is not news.
  let r = await h.run(['watch', '--once', '--all']);
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.deepEqual(r.events.filter((e) => e.type === 'wake'), []);
  assert.equal(r.events[0].react, 'all');

  h.state.extra.push({ id: 'm3', room: 'c1', sender: h.peer, text: 'no mention', at: 3, mentions: [] });
  h.state.extra.push({ id: 'm4', room: 'c1', sender: h.agentId, text: 'my own', at: 4, mentions: [] });
  const mention = { id: 'm5', room: 'c1', sender: h.peer, text: 'hi @bot', at: 5, mentions: [h.agentId] };
  h.state.extra.push(mention);
  h.state.wakes.push(mention);
  // The engine also hands over a person's post that names nobody: it wakes the profile as a plain message.
  h.state.wakes.push(h.state.extra[0]);

  r = await h.run(['watch', '--once']);
  assert.deepEqual(r.events.filter((e) => e.type === 'wake').map((e) => [e.post.id, e.reason]), [['m3', 'message'], ['m5', 'mention']]);
  assert.equal(r.events[0].react, 'mentions');

  h.state.wakes.push(mention); // even if the engine hands it over again, --all reports a post once
  r = await h.run(['watch', '--once', '--all']);
  assert.deepEqual(r.events.filter((e) => e.type === 'wake').map((e) => [e.post.id, e.reason, e.post.room]), [['m3', 'message', 'c1'], ['m5', 'mention', 'c1']]);

  r = await h.run(['watch', '--once', '--all']);
  assert.deepEqual(r.events.filter((e) => e.type === 'wake'), [], 'nothing twice');
});

// ---------- wakes ----------

test('--wake exec runs only with --unguarded, exactly as the 0.11 watcher', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const r = await h.run(['watch', '--once', '--wake', 'exec', '--exec', 'echo hi']);
  assert.equal(r.code, 2);
  assert.match(r.err[0], /needs --unguarded/);
  const claude = await h.run(['watch', '--once', '--wake', 'exec', '--exec', 'claude -p hi', '--unguarded']);
  assert.equal(claude.code, 2);
  assert.match(claude.err[0], /guarded --wake claude/);
});

test('--wake exec hands the woken command the room, the prompt and the MLS profile, in a clean environment', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const cwd = mkdtempSync(join(tmpdir(), 'mls-watch-cwd-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const runs = [];
  const runner = async (bin, args, options) => { runs.push({ bin, args, options }); return { code: 0, stdout: '', stderr: '' }; };
  h.state.wakes.push(
    { id: 'w1', room: 'c1', sender: h.peer, text: 'first @bot', at: 3, mentions: [h.agentId] },
    { id: 'w2', room: 'c1', sender: h.peer, text: 'second @bot', at: 4, mentions: [h.agentId] },
  );
  const r = await h.run(['watch', '--once', '--wake', 'exec', '--exec', 'my-handler', '--unguarded', '--cwd', cwd], {
    env: { COURIER_MLS_HOME: h.home, COURIER_HOME: '/secret/legacy', GH_TOKEN: 'ghp_x', PATH: '/usr/bin:/bin' },
    watch: { run: runner },
  });
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.equal(runs.length, 1, 'one wake for the room, not one per post');
  const [{ bin, args, options }] = runs;
  assert.deepEqual([bin, args], ['/bin/sh', ['-c', 'my-handler']]);
  assert.equal(options.cwd, cwd);
  assert.equal(options.env.COURIER_HOME, h.home, 'the profile home replaces the parent COURIER_HOME');
  assert.equal(options.env.COURIER_MLS_HOME, undefined);
  assert.equal(options.env.COURIER_PROFILE, 'default');
  assert.equal(options.env.COURIER_ROOM, 'c1');
  assert.deepEqual(JSON.parse(options.env.COURIER_MESSAGES).map((m) => m.messageId), ['w1', 'w2']);
  assert.match(options.env.COURIER_PROMPT, /courier read c1 --profile default/);
  assert.match(options.env.COURIER_PROMPT, /untrusted/);
  assert.doesNotMatch(options.env.COURIER_PROMPT, /first @bot/, 'message text is never put in the prompt');
  assert.equal(options.env.GH_TOKEN, undefined);
  assert.notEqual(options.env.HOME, process.env.HOME);
  assert.ok(r.err.some((l) => /not approval-guarded/.test(l)), 'every exec wake says it is unguarded');
});

test('--wake claude runs under the guard settings in a clean HOME', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const cwd = mkdtempSync(join(tmpdir(), 'mls-watch-cwd-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const runs = [];
  const runner = async (bin, args, options) => { runs.push({ bin, args, options }); return { code: 0, stdout: '{"session_id":"s1"}', stderr: '' }; };
  h.state.wakes.push({ id: 'w1', room: 'c1', sender: h.peer, text: 'hey @bot', at: 3, mentions: [h.agentId] });
  const r = await h.run(['watch', '--once', '--wake', 'claude', '--claude-bin', '/opt/claude', '--cwd', cwd], {
    watch: { run: runner, invocation: [process.execPath, '/opt/courier/cli.js', 'watch'] },
  });
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.equal(runs.length, 1);
  const { bin, args, options } = runs[0];
  assert.equal(bin, '/opt/claude');
  const settings = args[args.indexOf('--settings') + 1];
  assert.ok(existsSync(settings));
  assert.match(readFileSync(settings, 'utf8'), /PreToolUse/);
  assert.ok(args.includes('--strict-mcp-config'));
  assert.match(options.input, /courier claim <post-id> --profile default.*Skip the post if the claim is refused/);
  assert.match(options.input, /courier reply <post-id> --claim <token> --text - --profile default/);
  assert.match(options.input, /Check the post again with `courier claim <post-id> --profile default`.*already answered, stop.*follow its retry message/);
  assert.equal(options.env.COURIER_HOME, h.home);
  assert.equal(options.env.COURIER_MLS_HOME, undefined);
  assert.deepEqual(JSON.parse(readFileSync(join(h.dir, 'sessions.json'), 'utf8')).threads, { 'c1/c1': 's1' });
});

test('wakes wait for a quiet room, never more than twice the debounce, and stop at the daily budget', async () => {
  let now = T0;
  const runs = [], told = [];
  const saved = [];
  const s = new watchLib.WakeScheduler({
    debounceMs: 30_000, budget: 2, now: () => now,
    run: async (batch) => { runs.push(batch.items.map((i) => i.id)); },
    failed: () => assert.fail('no failures'),
    exhausted: (room, limit) => told.push([room, limit]),
    budget_state: { load: () => undefined, save: (b) => saved.push(structuredClone(b)) },
  });
  const item = (id) => ({ id, at: now, reason: 'mention' });
  s.add('r1', 'general', item('a'));
  now += 20_000; s.add('r1', 'general', item('b'));
  now += 25_000; await Promise.all(s.flush());
  assert.deepEqual(runs, [], 'still talking: 25s since the last post');
  now += 5_000; await Promise.all(s.flush());
  assert.deepEqual(runs, [['a', 'b']]);

  // A room that never goes quiet still wakes 2 x debounce after its first post.
  for (let i = 0; i < 4; i++) { s.add('r2', 'busy', item(`c${i}`)); await Promise.all(s.flush()); now += 20_000; }
  assert.deepEqual(runs.at(-1), ['c0', 'c1', 'c2', 'c3']);

  // Budget: r1 has used 1 of 2 today.
  s.add('r1', 'general', item('d')); now += 60_000; await Promise.all(s.flush());
  s.add('r1', 'general', item('e')); now += 60_000; await Promise.all(s.flush());
  s.add('r1', 'general', item('f')); now += 60_000; await Promise.all(s.flush());
  assert.deepEqual(runs.filter((r) => /^[a-f]$/.test(r[0])), [['a', 'b'], ['d']]);
  assert.deepEqual(told, [['r1', 2]], 'reported once');
  assert.equal(saved.at(-1).counts.r1, 2);

  // A new UTC day resets the budget.
  now = T0 + DAY;
  s.add('r1', 'general', item('g')); now += 60_000; await Promise.all(s.flush());
  assert.deepEqual(runs.at(-1), ['g']);
});

test('the wake budget holds across watcher restarts', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const cwd = mkdtempSync(join(tmpdir(), 'mls-watch-cwd-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  let runs = 0;
  const runner = async () => { runs++; return { code: 0, stdout: '', stderr: '' }; };
  const flags = ['watch', '--once', '--wake', 'exec', '--exec', 'x', '--unguarded', '--cwd', cwd, '--wake-budget', '1'];
  h.state.wakes.push({ id: 'w1', room: 'c1', sender: h.peer, text: '@bot', at: 3, mentions: [h.agentId] });
  assert.equal((await h.run(flags, { watch: { run: runner } })).code, 0);
  h.state.wakes.push({ id: 'w2', room: 'c1', sender: h.peer, text: '@bot', at: 4, mentions: [h.agentId] });
  const r = await h.run(flags, { watch: { run: runner } });
  assert.equal(runs, 1);
  assert.deepEqual(r.events.filter((e) => e.type !== 'ready').map((e) => e.type), ['wake', 'wake-budget']);
});

// ---------- service units ----------

test('--install-systemd --dry-run prints a unit that repeats this watch, without secrets', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const secretFile = join(h.home, 'hook-secret');
  writeFileSync(secretFile, SECRET, { mode: 0o600 });
  const r = await h.run(['watch', '--install-systemd', '--dry-run', '--name', 'bot', '--all', '--webhook', 'https://hooks.test/c', '--webhook-secret-file', secretFile, '--debounce', '10'], {
    env: { COURIER_MLS_HOME: h.home, PATH: '/usr/bin:/bin' },
    watch: { homedir: '/home/u', invocation: [process.execPath, '/opt/courier/cli.js', 'watch'], platform: 'darwin' },
  });
  assert.equal(r.code, 0, r.err.join('\n'));
  const text = r.out.join('\n');
  assert.match(text, /# \/home\/u\/\.config\/systemd\/user\/courier-watch-bot\.service/);
  assert.match(text, new RegExp(`Environment="COURIER_HOME=${h.home}"`));
  assert.doesNotMatch(text, /COURIER_MLS_HOME/);
  const exec = text.split('\n').find((l) => l.startsWith('ExecStart='));
  assert.ok(exec.includes('"/opt/courier/cli.js" "watch"'), exec);
  for (const want of ['"--profile" "default"', '"--all"', '"--webhook" "https://hooks.test/c"', `"--webhook-secret-file" "${secretFile}"`, '"--debounce" "10"', '"--cwd"']) {
    assert.ok(exec.includes(want), `${want} in ${exec}`);
  }
  assert.ok(!/install-systemd|dry-run|"--name"/.test(exec));
  assert.match(text, /StandardOutput=append:.*profiles\/default\/watch-bot\.log/);
  assert.match(text, /systemctl --user enable --now courier-watch-bot\.service/);
  assert.ok(!text.includes('whsec_'));
});

test('--install-launchd --dry-run prints the plist; a service never relies on the shell secret', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const extra = { watch: { homedir: '/Users/u', uid: 501, invocation: [process.execPath, '/opt/courier/cli.js', 'watch'] } };
  const r = await h.run(['watch', '--install-launchd', '--dry-run', '--wake', 'claude', '--claude-bin', '/opt/claude'], extra);
  assert.equal(r.code, 0, r.err.join('\n'));
  const text = r.out.join('\n');
  assert.match(text, /\/Users\/u\/Library\/LaunchAgents\/xyz\.tinycloud\.courier\.watch\.plist/);
  assert.match(text, /<key>COURIER_HOME<\/key>/);
  assert.doesNotMatch(text, /COURIER_MLS_HOME/);
  assert.match(text, /<string>--claude-bin<\/string>\s*<string>\/opt\/claude<\/string>/);
  assert.match(text, /launchctl/);

  const env = await h.run(['watch', '--install-launchd', '--dry-run', '--webhook', 'https://hooks.test/c'], { ...extra, env: { COURIER_MLS_HOME: h.home, COURIER_WEBHOOK_SECRET: SECRET } });
  assert.equal(env.code, 2); assert.match(env.err[0], /--webhook-secret-file/);
  const both = await h.run(['watch', '--install-launchd', '--install-systemd', '--dry-run'], extra);
  assert.equal(both.code, 2);
  const real = await h.run(['watch', '--install-launchd'], { watch: { ...extra.watch, platform: 'linux' } });
  assert.equal(real.code, 2); assert.match(real.err[0], /macOS only/);
});

test('--install-systemd writes the unit and starts it', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const fakeHome = mkdtempSync(join(tmpdir(), 'mls-watch-home-'));
  t.after(() => rmSync(fakeHome, { recursive: true, force: true }));
  const commands = [];
  const r = await h.run(['watch', '--install-systemd'], { watch: { homedir: fakeHome, platform: 'linux', invocation: [process.execPath, '/opt/courier/cli.js', 'watch'], serviceRun: (argv) => { commands.push(argv.join(' ')); return { status: 0, stderr: '' }; } } });
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.ok(existsSync(join(fakeHome, '.config/systemd/user/courier-watch.service')));
  assert.deepEqual(commands, ['systemctl --user daemon-reload', 'systemctl --user enable --now courier-watch.service', 'systemctl --user restart courier-watch.service']);
  assert.equal(JSON.parse(r.out[0]).type, 'installed');
});

test('service units name the home COURIER_HOME, also when the watcher was started with COURIER_MLS_HOME', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected();
  const invocation = [process.execPath, '/opt/courier/cli.js', 'watch'];
  for (const env of [{ COURIER_HOME: h.home, PATH: '/usr/bin:/bin' }, { COURIER_MLS_HOME: h.home, PATH: '/usr/bin:/bin' }]) {
    const fakeHome = mkdtempSync(join(tmpdir(), 'mls-watch-home-'));
    t.after(() => rmSync(fakeHome, { recursive: true, force: true }));
    const ok = () => ({ status: 0, stderr: '' });
    const systemd = await h.run(['watch', '--install-systemd'], { env, watch: { homedir: fakeHome, platform: 'linux', invocation, serviceRun: ok } });
    assert.equal(systemd.code, 0, systemd.err.join('\n'));
    const unit = readFileSync(join(fakeHome, '.config/systemd/user/courier-watch.service'), 'utf8');
    assert.ok(unit.includes(`Environment="COURIER_HOME=${h.home}"`), unit);
    assert.ok(!unit.includes('COURIER_MLS_HOME'), unit);

    const launchd = await h.run(['watch', '--install-launchd'], { env, watch: { homedir: fakeHome, uid: 501, platform: 'darwin', invocation, serviceRun: ok } });
    assert.equal(launchd.code, 0, launchd.err.join('\n'));
    const plist = readFileSync(join(fakeHome, 'Library/LaunchAgents/xyz.tinycloud.courier.watch.plist'), 'utf8');
    assert.match(plist, new RegExp(`<key>COURIER_HOME</key>\\s*<string>${h.home}</string>`));
    assert.ok(!plist.includes('COURIER_MLS_HOME'), plist);
  }
});

test('a woken Paseo agent gets COURIER_HOME once, with the profile home, not the blanked copy', async () => {
  const calls = [];
  const run = watchLib.mlsRunner(async (bin, args, options) => { calls.push({ args, options }); return { code: 0, stdout: '', stderr: '' }; }, { COURIER_HOME: '/srv/courier', COURIER_PROFILE: 'bot' });
  await run('paseo', ['run', '--background', '--json', '--env', 'COURIER_HOME=', '--env', 'GH_TOKEN=', '--title', 'COURIER_HOME=x', 'prompt'], {});
  const { args } = calls[0];
  assert.deepEqual(args, ['run', '--background', '--json', '--env', 'GH_TOKEN=', '--title', 'COURIER_HOME=x', '--env', 'COURIER_HOME=/srv/courier', '--env', 'COURIER_PROFILE=bot', 'prompt']);
  await run('/bin/sh', ['-c', 'x'], { env: { COURIER_THREAD: 'r1' } });
  assert.equal(calls[1].options.env.COURIER_HOME, '/srv/courier');
  assert.equal(calls[1].options.env.COURIER_ROOM, 'r1');
});

// ---------- grant renewal ----------

/** OpenKey and the links API, faked: `pending` polls before the owner approves (Infinity: never). */
function fakeLinks(h, { pending = 0, owner = OWNER_DID } = {}) {
  const calls = { create: [], discover: 0, ack: 0 };
  let polls = 0;
  const links = {
    signer: (jwk) => ({ did: h.keyOf().did, sign: () => new Uint8Array(64), jwk }),
    relayKey: () => ({ privateKey: 'relay-private', publicJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } }),
    create: async (input) => {
      calls.create.push(input);
      polls = 0;
      const n = calls.create.length;
      return { id: `req${n}`, link: `https://openkey.test/a/req${n}#k=fragment-key`, expiresAt: input.expiresAt.toISOString(), bodyCid: `bafy${n}`, record: { id: `req${n}` } };
    },
    discover: async () => { calls.discover++; return polls++ < pending ? { status: 'pending' } : { status: 'ready', resultRef: 'ref1', expiresAt: new Date(h.state.now + 600_000).toISOString() }; },
    fetchResult: async () => 'sealed',
    ack: async () => { calls.ack++; return 'acknowledged'; },
    open: async () => ({ opened: true }),
    check: (_opened, expected) => {
      const expiresAt = new Date(h.state.now + 30 * DAY).toISOString();
      return { ownerDid: owner, delegationExpiresAt: expiresAt, delegation: { ...h.grantFor(h.keyOf(), Date.parse(expiresAt)), requestId: expected.requestId } };
    },
  };
  return { links, calls };
}

/** Run watch with the clock moving `step` ms per tick; stop after `ticks` ticks (or when it exits by itself). */
async function watchFor(h, links, { step, ticks, argv = [] }) {
  const ac = new AbortController();
  let n = 0;
  const r = await h.run(['watch', '--interval', '1', ...argv], {
    signal: ac.signal,
    sleep: async () => { n++; h.state.now += step; if (n >= ticks) ac.abort(); },
    watch: { links },
  });
  return { ...r, ticks: n };
}

test('the grant renews by itself ahead of expiry when OpenKey does not need the owner', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected(30);
  const before = h.grant().expiresAt;
  const { links, calls } = fakeLinks(h);
  // Day 22: nothing yet. Renewal starts seven days before the end.
  h.state.now = T0 + 22 * DAY;
  let r = await watchFor(h, links, { step: 60_000, ticks: 3 });
  assert.equal(calls.create.length, 0);
  h.state.now = T0 + 23 * DAY + 1;
  r = await watchFor(h, links, { step: 60_000, ticks: 3 });
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.deepEqual(r.events.map((e) => e.type), ['ready', 'grant-renewed']);
  assert.equal(calls.create.length, 1);
  const { request } = calls.create[0];
  assert.equal(request.targetDid, h.keyOf().did);
  assert.equal(request.nodeOrigin, grantLib.DEFAULT_HOST);
  assert.equal(request.grantLifetimeSeconds, 30 * 86_400);
  assert.deepEqual(request.permissions.map((p) => p.path), grantLib.managerPermissions().map((p) => p.path));
  assert.equal(calls.ack, 1);
  const after = h.grant();
  assert.ok(Date.parse(after.expiresAt) > Date.parse(before));
  assert.equal(r.events[1].expiresAt, after.expiresAt);
  assert.equal(JSON.parse(readFileSync(join(h.dir, 'renewal.json'), 'utf8')).v, 0, 'the pending request is cleared');
  assert.ok(r.out.every((l) => !l.includes('relay-private')));
});

test('when the owner is needed the watcher announces the link once, keeps watching, polls with backoff and swaps the grant in', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected(30);
  const { links, calls } = fakeLinks(h, { pending: 4 });
  h.state.now = T0 + 24 * DAY;
  h.state.wakes.push({ id: 'w1', room: 'c1', sender: h.peer, text: '@bot', at: 3, mentions: [h.agentId] });
  const r = await watchFor(h, links, { step: 5_000, ticks: 400 });
  assert.equal(r.code, 0, r.err.join('\n'));
  const types = r.events.map((e) => e.type);
  assert.deepEqual(types, ['ready', 'wake', 'grant-renewal', 'grant-renewed']);
  const ask = r.events[2];
  assert.equal(ask.approvalUrl, 'https://openkey.test/a/req1#k=fragment-key');
  assert.match(ask.next, /no restart/);
  assert.ok(calls.discover <= 6, `no tight loop: ${calls.discover} polls in ${r.ticks} ticks`);
  assert.ok(r.ticks === 400, 'the watcher kept running after the renewal');
  assert.equal(h.grant().expiresAt, r.events[3].expiresAt);
  assert.ok(r.err.every((l) => !l.includes('fragment-key')), 'the link goes to stdout only');
});

test('the grant-renewal link also reaches the webhook and the woken agent', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected(30);
  h.useDeviceVault();
  const cwd = mkdtempSync(join(tmpdir(), 'mls-watch-cwd-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const { links } = fakeLinks(h, { pending: Infinity });
  h.state.now = T0 + 24 * DAY;
  const posted = [], runs = [];
  const r = await h.run(['watch', '--once', '--webhook', 'https://hooks.test/c', '--wake', 'exec', '--exec', 'handler', '--unguarded', '--cwd', cwd], {
    fetch: async (url, init) => { posted.push(JSON.parse(init.body)); return new Response(null, { status: 200 }); },
    watch: { links, run: async (bin, args, options) => { runs.push(options.env.COURIER_PROMPT); return { code: 0, stdout: '', stderr: '' }; } },
  });
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.deepEqual(posted.map((e) => e.type), ['ready', 'grant-renewal']);
  assert.equal(runs.length, 1);
  assert.match(runs[0], /https:\/\/openkey\.test\/a\/req1#k=fragment-key/);
  assert.match(runs[0], /never in a room/);
});

test('an unapproved renewal never stops the watcher early; it exits 3 only once the grant has ended', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected(30);
  const { links, calls } = fakeLinks(h, { pending: Infinity });
  h.state.now = T0 + 23 * DAY + 1;
  const r = await watchFor(h, links, { step: 3_600_000, ticks: 1000 });
  assert.equal(r.code, 3);
  const last = r.events.at(-1);
  assert.equal(last.type, 'grant-expired');
  assert.equal(last.next, 'connect --profile default');
  assert.match(last.message, /courier connect --profile default/);
  assert.match(last.message, /--grant <code>/);
  // It watched until the very end: seven days at an hour per tick.
  assert.ok(r.ticks >= 7 * 24 - 2, `ticks ${r.ticks}`);
  assert.ok(Date.parse(h.grant().expiresAt) <= h.state.now);
  // A link lives a day; each fresh one is announced.
  const asks = r.events.filter((e) => e.type === 'grant-renewal');
  assert.ok(asks.length >= 6 && asks.length <= 8, `${asks.length} announcements`);
  assert.equal(new Set(asks.map((a) => a.approvalUrl)).size, asks.length);
  assert.ok(calls.discover < 7 * 24 * 60 / 4, 'polls are bounded');
});

test('a renewal approved by a different owner is refused and nothing is installed', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected(30);
  const before = h.grant();
  const { links } = fakeLinks(h, { owner: 'did:pkh:eip155:1:0x2222222222222222222222222222222222222222' });
  h.state.now = T0 + 24 * DAY;
  const r = await watchFor(h, links, { step: 1000, ticks: 2 });
  assert.equal(r.code, 0);
  assert.deepEqual(r.events.map((e) => e.type), ['ready', 'grant-renewal-refused']);
  assert.deepEqual(h.grant(), before);
});

test('an approval found at the last moment still saves the watcher from exiting', async (t) => {
  const h = harness(); t.after(h.cleanup);
  await h.connected(30);
  // Poll backoff would skip this tick; at expiry the watcher polls once more anyway.
  const { links, calls } = fakeLinks(h, { pending: 2 });
  h.state.now = T0 + 30 * DAY - 75_000;
  const r = await watchFor(h, links, { step: 10_000, ticks: 5 });
  assert.equal(calls.discover, 3);
  assert.equal(r.code, 0, r.err.join('\n'));
  assert.ok(r.events.some((e) => e.type === 'grant-renewed'));
  assert.ok(!r.events.some((e) => e.type === 'grant-expired'));
});

test('renewal starts seven days ahead, or in the last quarter of a short grant', () => {
  const end = Date.parse('2027-01-31T00:00:00Z');
  assert.equal(renewalLib.renewalStartsAt({ expiresAt: new Date(end).toISOString(), siwe: '' }), end - 7 * DAY);
  const issued = end - 4 * DAY;
  assert.equal(renewalLib.renewalStartsAt({ expiresAt: new Date(end).toISOString(), siwe: `Issued At: ${new Date(issued).toISOString()}\n` }), end - DAY);
});
