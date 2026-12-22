// courier connect: every local check runs before an OpenKey short code is redeemed (a code works once), and a
// profile or connect request an older Courier started is named in one line with the command that starts over.
// Runs against the compiled package in dist (npm run build).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { memoryNode, wallet, MANAGER } from './support-v2.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const build = join(here, '..', process.env.COURIER_AGENT_BUILD || 'dist/mls');
const { main } = await import(join(build, 'v2', 'cli.js'));
const grantLib = await import(join(build, 'agent-grant.js'));

const DAY = 86_400_000;
const W = wallet();
const OWNER = W.key.address;
const SPACE = W.space;
const CODE = 'ABCD-EFGH';
const HOST = 'https://node.example';

function harness() {
  const home = mkdtempSync(join(tmpdir(), 'connect-redeem-'));
  const out = [], err = [];
  const state = { now: Date.now(), stdin: '', redeemed: [], opened: 0 };
  const room = memoryNode();
  const deps = {
    env: { COURIER_HOME: home },
    stdout: (l) => out.push(l), stderr: (l) => err.push(l),
    readStdin: async () => state.stdin,
    // The only network a refused connect could reach is the short-code redemption; record it.
    fetch: async (url) => { state.redeemed.push(String(url)); throw new Error('no network in tests'); },
    now: () => state.now,
    sleep: async () => {},
    nodeFactory: async (host) => ({
      host, credentialHolderDid: '',
      async restoreSession(s) { state.opened++; this.credentialHolderDid = s.verificationMethod.split('#')[0]; },
      getVerifiedSessionSpaces: () => [SPACE],
      getVerifiedSessionCapabilities: () => (state.covers ?? ((all) => all))(grantLib.managerPermissions()).map((p) => ({ ...p, space: SPACE })),
      kvForSpace: () => ({}),
    }),
    connectRoom: async () => ({ node: room }),
  };
  const run = async (...argv) => { out.length = 0; err.length = 0; const code = await main(argv, { prog: 'courier', deps }); return { code, out: [...out], err: [...err] }; };
  const dir = (profile) => join(home, 'profiles', profile);
  const read = (profile, file) => JSON.parse(readFileSync(join(dir(profile), file), 'utf8'));
  const write = (profile, file, value) => {
    mkdirSync(dir(profile), { recursive: true, mode: 0o700 });
    writeFileSync(join(dir(profile), file), typeof value === 'string' ? value : JSON.stringify(value), { mode: 0o600 });
  };
  const grantFor = async (key, days = 7) => JSON.stringify({
    delegationHeader: { Authorization: (await W.delegate(key.did, [{ path: 'rooms/', abilities: MANAGER.filter((a) => a !== 'room.post') }], { expiresAt: state.now + days * DAY })).root }, delegationCid: 'bafy', spaceId: SPACE, address: OWNER, chainId: 1,
    siwe: `example.com wants you to sign in\nExpiration Time: ${new Date(state.now + days * DAY).toISOString()}`, signature: '0xsig',
    verificationMethod: `${key.did}#${key.did.slice(8)}`, jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x },
  });
  return { home, state, run, dir, read, write, grantFor, cleanup: () => rmSync(home, { recursive: true, force: true }) };
}

/** The approval URL as Courier 0.15 made it: every permission written into the link. */
function permissionsUrl(url, permissions) {
  const u = new URL(url);
  u.searchParams.delete('preset');
  u.searchParams.set('permissions', Buffer.from(JSON.stringify({ permissions, reason: grantLib.MANAGER_GRANT_REASON })).toString('base64url'));
  return u.toString();
}
/** Pending requests that this Courier can't finish: for another set of permissions, or for another preset. */
const olderRequestUrls = (url) => {
  const other = new URL(url);
  other.searchParams.set('preset', 'courier-manager.0');
  return [permissionsUrl(url, grantLib.managerPermissions().slice(1)), other.toString()];
};

/** A profile as Courier 0.13 left it: a single-owner profile with its owner workspace. */
function olderProfile(h, name) {
  h.write(name, 'profile.json', { v: 1, name, host: HOST, openkeyHost: 'https://openkey.so', agentId: 'did:key:z6MkOld', sessionDid: 'did:key:z6MkOld', enrollmentMode: 'owner' });
  h.write(name, 'owner-vault.json', { v: 4, kind: 'owner', device: { id: 'did:key:z6MkOld' } });
}

test('connect --grant <code>: a local refusal never redeems the code', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const refuses = async (argv, code, re) => {
    const before = h.state.redeemed.length;
    const r = await h.run('connect', ...argv);
    assert.equal(r.code, code, `${argv.join(' ')}: ${r.err.join('\n')}`);
    assert.equal(r.err.length, 1, 'one line');
    assert.match(r.err[0], re);
    assert.equal(h.state.redeemed.length, before, `${argv.join(' ')} must not redeem the code`);
  };

  await refuses(['--reset', '--grant', CODE, '--profile', 'a'], 2, /--reset starts over; run it without --grant first/);
  await refuses(['--expiry', 'forever', '--grant', CODE, '--profile', 'a', '--host', HOST], 2, /./);
  await refuses(['--host', 'http://plain.example', '--grant', CODE, '--profile', 'a'], 2, /./);
  await refuses(['--name', ' ', '--grant', CODE, '--profile', 'a', '--host', HOST], 2, /--name must be 1-80 characters/);

  // The single-owner options of Courier 0.13 are gone; they are refused as unknown before anything runs.
  await refuses(['--owner', '--grant', CODE, '--profile', 'a', '--host', HOST], 2, /--owner/);
  await refuses(['--rebind', '--grant', CODE, '--profile', 'a', '--host', HOST], 2, /--rebind/);

  // A profile from an older Courier.
  olderProfile(h, 'old');
  await refuses(['--grant', CODE, '--profile', 'old'], 3, /^error\[old-profile\]: This Courier profile is from an older Courier version\. Run `courier connect --profile old --reset` to set it up again\.$/);

  // Rooms that cannot be read.
  assert.equal((await h.run('connect', '--profile', 'torn', '--host', HOST)).code, 0);
  h.write('torn', 'rooms.json', '{not json');
  await refuses(['--grant', CODE, '--profile', 'torn'], 1, /error\[bad-profile\]: The rooms of profile torn could not be read/);

  // Sanity: with nothing local in the way the same command does reach the redemption.
  assert.equal((await h.run('connect', '--profile', 'fresh', '--host', HOST)).code, 0);
  const r = await h.run('connect', '--grant', CODE, '--profile', 'fresh');
  assert.equal(r.code, 1);
  assert.deepEqual(h.state.redeemed, ['https://api.openkey.so/api/delegation-codes/abcd-efgh']);
});

test('one approval sets up a Room Manager; --reset on a connected profile changes nothing', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const first = await h.run('connect', '--profile', 'bot', '--host', HOST);
  assert.equal(first.code, 0, first.err.join('\n'));
  const pending = JSON.parse(first.out[0]);
  assert.equal(pending.state, 'awaiting-grant');
  const asked = new URL(pending.approvalUrl).searchParams;
  assert.equal(asked.get('preset'), grantLib.MANAGER_PRESET, 'the approval asks for the Room Manager preset');
  assert.equal(asked.get('did'), pending.device);
  assert.match(pending.next, /connect --profile bot --grant <code>/);

  const key = h.read('bot', 'session-key.json');
  h.state.stdin = await h.grantFor(key);
  const done = await h.run('connect', '--profile', 'bot', '--grant', '-');
  assert.equal(done.code, 0, done.err.join('\n'));
  const active = JSON.parse(done.out[0]);
  assert.equal(active.state, 'active');
  assert.equal(active.account, W.account);
  assert.equal(h.read('bot', 'profile.json').kind, 'manager');

  const grant = readFileSync(join(h.dir('bot'), 'grant.json'), 'utf8');
  assert.equal((await h.run('connect', '--profile', 'bot', '--reset')).code, 0);
  assert.equal(readFileSync(join(h.dir('bot'), 'grant.json'), 'utf8'), grant);
  assert.deepEqual(readdirSync(h.dir('bot')).filter((f) => f.includes('.older-')), []);
});

test('a profile from an older Courier: one line names --reset, and --reset keeps the old files beside it', async (t) => {
  const h = harness(); t.after(h.cleanup);
  olderProfile(h, 'bot');
  for (const argv of [['status'], ['room', 'list'], ['connect']]) {
    const r = await h.run(...argv, '--profile', 'bot');
    assert.equal(r.code, 3, argv.join(' '));
    assert.deepEqual(r.err, ['error[old-profile]: This Courier profile is from an older Courier version. Run `courier connect --profile bot --reset` to set it up again.']);
    assert.doesNotMatch(r.err[0], /rebind|conflict|--owner/);
  }
  const reset = await h.run('connect', '--profile', 'bot', '--reset', '--host', HOST);
  assert.equal(reset.code, 0, reset.err.join('\n'));
  assert.equal(JSON.parse(reset.out[0]).state, 'awaiting-grant');
  const kept = readdirSync(h.dir('bot')).filter((f) => f.includes('.older-')).sort();
  assert.equal(kept.length, 2);
  assert.ok(kept[0].startsWith('owner-vault.json.older-') && kept[1].startsWith('profile.json.older-'), kept.join(','));
  assert.equal(h.read('bot', 'profile.json').v, 2);
});

test('a connect request for other permissions fails in one line that names --reset, before any code is redeemed', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const expected = 'error[stale-request]: This connect request was started by an older Courier and can\'t be finished. Run `courier connect --profile bot --reset` to start a new one.';
  assert.equal((await h.run('connect', '--profile', 'bot', '--host', HOST)).code, 0);
  const pending = h.read('bot', 'profile.json');
  const key = h.read('bot', 'session-key.json');
  for (const url of olderRequestUrls(pending.request.url)) {
    h.write('bot', 'profile.json', { ...pending, request: { ...pending.request, url } });
    for (const argv of [['connect', '--profile', 'bot'], ['connect', '--profile', 'bot', '--grant', CODE]]) {
      const r = await h.run(...argv);
      assert.equal(r.code, 3, argv.join(' '));
      assert.deepEqual(r.err, [expected]);
      assert.deepEqual(r.out, []);
    }
  }
  assert.deepEqual(h.state.redeemed, [], 'the approval code is not used');

  const reset = await h.run('connect', '--profile', 'bot', '--reset');
  assert.equal(reset.code, 0, reset.err.join('\n'));
  const fresh = JSON.parse(reset.out[0]);
  assert.equal(fresh.state, 'awaiting-grant');
  assert.deepEqual(h.read('bot', 'session-key.json'), key, 'the session key stays');
  assert.equal(h.read('bot', 'profile.json').request.url, fresh.approvalUrl);
  h.state.stdin = await h.grantFor(key);
  const done = await h.run('connect', '--profile', 'bot', '--grant', '-');
  assert.equal(done.code, 0, done.err.join('\n'));
  assert.equal(JSON.parse(done.out[0]).state, 'active');
  assert.ok(!existsSync(join(h.dir('bot'), 'vault.json')));
});

test('a pending request from Courier 0.15 for the same permissions can still be finished', async (t) => {
  const h = harness(); t.after(h.cleanup);
  assert.equal((await h.run('connect', '--profile', 'bot', '--host', HOST)).code, 0);
  const pending = h.read('bot', 'profile.json');
  const url = permissionsUrl(pending.request.url, grantLib.managerPermissions());
  // 0.15 also took `--expiry 90d`; nobody has to type a shorter one to go on.
  h.write('bot', 'profile.json', { ...pending, request: { ...pending.request, url, expiry: '90d' } });
  const again = await h.run('connect', '--profile', 'bot');
  assert.equal(again.code, 0, again.err.join('\n'));
  assert.equal(new URL(JSON.parse(again.out[0]).approvalUrl).searchParams.get('expiry'), null, 'the new link asks for the default lifetime');
  assert.equal(h.read('bot', 'profile.json').request.expiry, '30d');

  h.write('bot', 'profile.json', { ...pending, request: { ...pending.request, url, expiry: '90d' } });
  h.state.stdin = await h.grantFor(h.read('bot', 'session-key.json'));
  const done = await h.run('connect', '--profile', 'bot', '--grant', '-');
  assert.equal(done.code, 0, done.err.join('\n'));
  assert.equal(JSON.parse(done.out[0]).state, 'active');
});

test('connect asks for at most 30 days and refuses an approval that lasts longer', async (t) => {
  const h = harness(); t.after(h.cleanup);
  for (const expiry of ['31d', '90d', '721h', '0m']) {
    const r = await h.run('connect', '--profile', 'long', '--host', HOST, '--expiry', expiry);
    assert.equal(r.code, 2, expiry);
    assert.deepEqual(r.err, ['error[usage]: --expiry must be between 1m and 30d.']);
  }
  for (const expiry of ['1m', '720h', '30d']) assert.equal((await h.run('connect', '--profile', `ok-${expiry}`, '--host', HOST, '--expiry', expiry)).code, 0, expiry);
  assert.match((await h.run('--help')).out[0], /default 30d, at most 30d\)/);

  assert.equal((await h.run('connect', '--profile', 'bot', '--host', HOST)).code, 0);
  const key = h.read('bot', 'session-key.json');
  h.state.stdin = await h.grantFor(key, 31);
  const refused = await h.run('connect', '--profile', 'bot', '--grant', '-');
  assert.equal(refused.code, 1);
  assert.deepEqual(refused.err, ['error[bad-grant]: The approval lasts longer than 30 days.']);
  assert.ok(!existsSync(join(h.dir('bot'), 'grant.json')));
  h.state.stdin = await h.grantFor(key, 30);
  assert.equal((await h.run('connect', '--profile', 'bot', '--grant', '-')).code, 0);

  // An approval that was installed with a longer lifetime: the same line, and --reset gets a fresh link.
  const long = await h.grantFor(key, 31);
  h.write('bot', 'grant.json', { ...h.read('bot', 'grant.json'), ...JSON.parse(long), expiresAt: new Date(Date.now() + 31 * 86_400_000).toISOString() });
  assert.deepEqual((await h.run('connect', '--profile', 'bot')).err, ['error[bad-grant]: The approval lasts longer than 30 days.']);
  assert.equal(JSON.parse((await h.run('connect', '--profile', 'bot', '--reset')).out[0]).state, 'awaiting-grant');
  assert.ok(!existsSync(join(h.dir('bot'), 'grant.json')));
});

test('an approval that covers something else: nothing is saved, and the command it names gets a fresh link', async (t) => {
  const h = harness(); t.after(h.cleanup);
  const expected = "error[grant-scope]: The approval didn't match what Courier asked for, so nothing was saved. Run `courier connect --profile bot --reset` for a fresh link.";
  assert.equal((await h.run('connect', '--profile', 'bot', '--host', HOST)).code, 0);
  const key = h.read('bot', 'session-key.json');
  h.state.stdin = await h.grantFor(key);
  h.state.covers = (all) => all.slice(1);
  const refused = await h.run('connect', '--profile', 'bot', '--grant', '-');
  assert.equal(refused.code, 1);
  assert.deepEqual(refused.err, [expected]);
  assert.ok(!existsSync(join(h.dir('bot'), 'grant.json')), 'nothing is saved');
  assert.equal(JSON.parse((await h.run('connect', '--profile', 'bot', '--reset')).out[0]).state, 'awaiting-grant');

  // The same when an installed approval no longer covers what this Courier needs.
  h.state.covers = undefined;
  assert.equal((await h.run('connect', '--profile', 'bot', '--grant', '-')).code, 0);
  h.state.covers = (all) => all.slice(1);
  assert.deepEqual((await h.run('room', 'list', '--profile', 'bot')).err, [expected]);
  assert.deepEqual((await h.run('connect', '--profile', 'bot')).err, [expected]);
  const reset = await h.run('connect', '--profile', 'bot', '--reset');
  assert.equal(reset.code, 0, reset.err.join('\n'));
  assert.equal(JSON.parse(reset.out[0]).state, 'awaiting-grant');
  assert.deepEqual(h.read('bot', 'session-key.json'), key, 'the session key stays');
  assert.equal(readdirSync(h.dir('bot')).filter((f) => f.startsWith('grant.json.older-')).length, 1);
  assert.equal(JSON.parse((await h.run('status', '--profile', 'bot')).out[0]).state, 'awaiting-grant');
  h.state.covers = undefined;
  assert.equal((await h.run('connect', '--profile', 'bot', '--grant', '-')).code, 0);
});
