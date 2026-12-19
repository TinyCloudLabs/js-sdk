// courier connect: every local check runs before an OpenKey short code is redeemed (a code works once), and a
// connect request an older Courier (0.12) started is named in one line with the command that starts a new one.
// Runs against the compiled package in dist (npm run build).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ed25519 } from '@noble/curves/ed25519.js';

const here = dirname(fileURLToPath(import.meta.url));
const build = join(here, '..', process.env.COURIER_AGENT_BUILD || 'dist/mls');
const { main } = await import(join(build, 'agent.js'));
const grantLib = await import(join(build, 'agent-grant.js'));

const T0 = Date.parse('2026-12-11T00:00:00Z');
const DAY = 86_400_000;
const OWNER = '0x1111111111111111111111111111111111111111';
const SPACE = `tinycloud:pkh:eip155:1:${OWNER}:agents`;
const CODE = 'ABCD-EFGH';

function randomDid() { return grantLib.ed25519DidKey(ed25519.getPublicKey(ed25519.utils.randomSecretKey())); }

function harness() {
  const home = mkdtempSync(join(tmpdir(), 'connect-redeem-'));
  const agentId = randomDid();
  const out = [], err = [];
  const state = { now: T0, stdin: '', redeemed: [], workspaces: 0 };
  const deps = {
    env: { COURIER_HOME: home },
    stdout: (l) => out.push(l), stderr: (l) => err.push(l),
    readStdin: async () => state.stdin,
    // The only network a refused connect could reach is the short-code redemption; record it.
    fetch: async (url) => { state.redeemed.push(String(url)); throw new Error('no network in tests'); },
    now: () => state.now,
    sleep: async () => {},
    kvTransport: () => ({ read: async () => undefined, list: async () => [], create: async () => {} }),
    nodeFactory: async (host) => ({
      host, credentialHolderDid: '',
      async restoreSession(s) { this.credentialHolderDid = s.verificationMethod.split('#')[0]; },
      getVerifiedSessionSpaces: () => [SPACE],
      getVerifiedSessionCapabilities: () => grantLib.agentPermissions(agentId).map((p) => ({ ...p, space: SPACE })),
      kvForSpace: (space) => ({ space, get: async () => ({ ok: false, error: { code: 'KV_NOT_FOUND' } }) }),
    }),
    agentWorkspace: async (transport, vault) => {
      state.workspaces++;
      if ((await vault.load()) === undefined) await vault.save(JSON.stringify({ secret: 'device-secret-material' }));
      return { id: agentId, invitation: () => `invite:${agentId}`, snapshot: () => ({ me: agentId, rooms: [], members: [], messages: [] }), refresh: async () => {}, close: () => {} };
    },
  };
  const run = async (...argv) => { out.length = 0; err.length = 0; const code = await main(argv, { prog: 'courier', deps }); return { code, out: [...out], err: [...err] }; };
  const dir = (profile) => join(home, 'profiles', profile);
  const read = (profile, file) => JSON.parse(readFileSync(join(dir(profile), file), 'utf8'));
  const write = (profile, file, value) => writeFileSync(join(dir(profile), file), typeof value === 'string' ? value : JSON.stringify(value), { mode: 0o600 });
  const grantFor = (key, days = 7) => ({
    delegationHeader: { Authorization: 'Bearer ucan' }, delegationCid: 'bafy', spaceId: SPACE, address: OWNER, chainId: 1,
    siwe: `example.com wants you to sign in\nExpiration Time: ${new Date(state.now + days * DAY).toISOString()}`, signature: '0xsig',
    verificationMethod: `${key.did}#${key.did.slice(8)}`, jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x },
  });
  return { home, agentId, state, run, dir, read, write, grantFor, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}

/** The approval URL as Courier 0.12 made it: the same request without the agent's backup path. */
function olderRequestUrl(url) {
  const u = new URL(url);
  const body = JSON.parse(Buffer.from(u.searchParams.get('permissions'), 'base64url').toString('utf8'));
  body.permissions = body.permissions.filter((p) => !p.path.endsWith('/backup/'));
  u.searchParams.set('permissions', Buffer.from(JSON.stringify(body)).toString('base64url'));
  return u.toString();
}

/** A minimal current owner workspace file for device `id` (enough for the local checks; never opened here). */
const ownerVault = (id) => ({ v: 4, kind: 'owner', device: { id }, pending: [], ctl: [] });

test('owner connect --grant <code>: a local refusal never redeems the code', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const refuses = async (argv, code, re) => {
    const before = h.state.redeemed.length;
    const r = await h.run('connect', ...argv);
    assert.equal(r.code, code, `${argv.join(' ')}: ${r.err.join('\n')}`);
    assert.match(r.err[0], re);
    assert.equal(r.err.length, 1, 'one line');
    assert.equal(h.state.redeemed.length, before, `${argv.join(' ')} must not redeem the code`);
  };

  // Flags that cannot work together, and a bad expiry.
  await refuses(['--rebind', '--grant', CODE, '--profile', 'a'], 2, /--rebind requires `--owner`/);
  await refuses(['--owner', '--reset', '--grant', CODE, '--profile', 'a'], 2, /--reset starts a new connect request; run it without --grant/);
  await refuses(['--owner', '--expiry', 'forever', '--grant', CODE, '--profile', 'a'], 2, /./);

  // A profile already bound to an owner identity cannot be rebound, with or without its vault on this device.
  assert.equal((await h.run('connect', '--owner', '--profile', 'o')).code, 0);
  h.write('o', 'owner-vault.json', ownerVault(randomDid()));
  await refuses(['--owner', '--rebind', '--grant', CODE, '--profile', 'o'], 1, /error\[conflict\].*already has an owner identity.*--rebind --profile <new-profile>/);
  rmSync(join(h.dir('o'), 'owner-vault.json'));
  h.write('o', 'profile.json', { ...h.read('o', 'profile.json'), agentId: randomDid() });
  await refuses(['--owner', '--rebind', '--grant', CODE, '--profile', 'o'], 1, /error\[conflict\]/);

  // A connected owner whose workspace an older Courier made, which this version cannot open.
  assert.equal((await h.run('connect', '--owner', '--profile', 'old')).code, 0);
  h.write('old', 'grant.json', { sessionDid: h.read('old', 'session-key.json').did, agentId: '' });
  h.write('old', 'owner-vault.json', { v: 3, kind: 'owner', device: { id: randomDid() } });
  await refuses(['--owner', '--grant', CODE, '--profile', 'old'], 1, /error\[corrupt-vault\]: Profile old holds an owner workspace from an older Courier/);

  // A saved workspace for another owner device than the profile names.
  assert.equal((await h.run('connect', '--owner', '--profile', 'moved')).code, 0);
  h.write('moved', 'profile.json', { ...h.read('moved', 'profile.json'), agentId: randomDid() });
  h.write('moved', 'owner-vault.json', ownerVault(randomDid()));
  await refuses(['--owner', '--grant', CODE, '--profile', 'moved'], 1, /error\[bad-profile\]: Profile moved changed owner identity/);

  // A profile this device already knows another device took over.
  assert.equal((await h.run('connect', '--owner', '--profile', 'gone')).code, 0);
  const me = randomDid();
  h.write('gone', 'profile.json', { ...h.read('gone', 'profile.json'), agentId: me });
  h.write('gone', 'owner-vault.json', ownerVault(me));
  h.write('gone', 'backup.json', { v: 1, copy: 1, superseded: true });
  await refuses(['--owner', '--grant', CODE, '--profile', 'gone'], 1, /error\[superseded\]/);

  // Sanity: with nothing local in the way the same command does reach the redemption.
  assert.equal((await h.run('connect', '--owner', '--profile', 'fresh')).code, 0);
  const r = await h.run('connect', '--owner', '--grant', CODE, '--profile', 'fresh');
  assert.equal(r.code, 1);
  assert.deepEqual(h.state.redeemed, ['https://api.openkey.so/api/delegation-codes/abcd-efgh']);
});

test('a connect request started by Courier 0.12 fails in one line that names --reset, before any code is redeemed', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const expected = 'error[stale-request]: This connect request was started by an older Courier and can\'t be finished. Run `courier connect --profile bot --reset` to start a new one.';

  // As 0.12 left it: a pending request for the older access, beside a 0.12 (v3) workspace, no grant.
  assert.equal((await h.run('connect', '--profile', 'bot')).code, 0);
  const pending = h.read('bot', 'profile.json');
  h.write('bot', 'profile.json', { ...pending, request: { ...pending.request, url: olderRequestUrl(pending.request.url) } });
  h.write('bot', 'vault.json', { v: 3, device: { id: h.agentId } });
  const key = h.read('bot', 'session-key.json');
  const workspaces = h.state.workspaces;

  for (const argv of [['connect', '--profile', 'bot'], ['connect', '--profile', 'bot', '--grant', CODE]]) {
    const r = await h.run(...argv);
    assert.equal(r.code, 1, argv.join(' '));
    assert.deepEqual(r.err, [expected]);
    assert.deepEqual(r.out, []);
  }
  assert.deepEqual(h.state.redeemed, [], 'the approval code is not used');
  assert.equal(h.state.workspaces, workspaces, 'the older workspace is not opened');

  // Either sign alone is enough: the older workspace file, or the older requested access.
  h.write('bot', 'profile.json', pending);
  assert.deepEqual((await h.run('connect', '--profile', 'bot')).err, [expected]);
  h.write('bot', 'profile.json', { ...pending, request: { ...pending.request, url: olderRequestUrl(pending.request.url) } });
  h.write('bot', 'vault.json', { secret: 'device-secret-material' });
  assert.deepEqual((await h.run('connect', '--profile', 'bot')).err, [expected]);
  h.write('bot', 'vault.json', { v: 3, device: { id: h.agentId } });

  // --reset starts a new request: the session key stays, the older workspace is kept beside, renamed.
  const reset = await h.run('connect', '--profile', 'bot', '--reset');
  assert.equal(reset.code, 0, reset.err.join('\n'));
  const fresh = JSON.parse(reset.out[0]);
  assert.equal(fresh.state, 'awaiting-grant');
  assert.equal(fresh.agentId, h.agentId);
  assert.deepEqual(h.read('bot', 'session-key.json'), key);
  const saved = h.read('bot', 'profile.json');
  assert.equal(saved.request.url, fresh.approvalUrl);
  assert.notEqual(saved.request.url, olderRequestUrl(pending.request.url));
  const kept = readdirSync(h.dir('bot')).filter((f) => f.startsWith('vault.json.older-'));
  assert.equal(kept.length, 1);
  assert.deepEqual(h.read('bot', kept[0]), { v: 3, device: { id: h.agentId } });

  // The new request is a current one: connect no longer refuses it, and its approval installs.
  assert.equal((await h.run('connect', '--profile', 'bot')).code, 0);
  h.state.stdin = JSON.stringify(h.grantFor(key));
  const done = await h.run('connect', '--profile', 'bot', '--grant', '-');
  assert.equal(done.code, 0, done.err.join('\n'));
  assert.equal(JSON.parse(done.out[0]).state, 'active');

  // --reset on a connected profile changes nothing: the grant and workspace stay.
  const grant = readFileSync(join(h.dir('bot'), 'grant.json'), 'utf8');
  assert.equal((await h.run('connect', '--profile', 'bot', '--reset')).code, 0);
  assert.equal(readFileSync(join(h.dir('bot'), 'grant.json'), 'utf8'), grant);
  assert.equal(readdirSync(h.dir('bot')).filter((f) => f.startsWith('vault.json.older-')).length, 1);
});

test('an owner connect request from an older Courier names connect --owner --reset', async (t) => {
  const h = harness(); t.after(h.cleanup);
  assert.equal((await h.run('connect', '--owner', '--profile', 'owner')).code, 0);
  const pending = h.read('owner', 'profile.json');
  h.write('owner', 'owner-vault.json', { v: 3, kind: 'owner', device: { id: randomDid() } });
  const r = await h.run('connect', '--profile', 'owner', '--grant', CODE);
  assert.deepEqual(r.err, ['error[stale-request]: This connect request was started by an older Courier and can\'t be finished. Run `courier connect --owner --profile owner --reset` to start a new one.']);
  assert.deepEqual(h.state.redeemed, []);
  const reset = await h.run('connect', '--owner', '--profile', 'owner', '--reset');
  assert.equal(reset.code, 0, reset.err.join('\n'));
  assert.equal(JSON.parse(reset.out[0]).state, 'awaiting-grant');
  assert.equal(h.read('owner', 'profile.json').sessionDid, pending.sessionDid);
  assert.equal(readdirSync(h.dir('owner')).filter((f) => f.startsWith('owner-vault.json.older-')).length, 1);
});
