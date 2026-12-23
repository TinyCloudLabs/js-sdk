// Which proof `courier join` asks for, and when it asks for none. Runs the command against rooms on an in-memory node.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { emailProofRequirement } from '@tinycloud/node-sdk/credentials';
import { credentialRequirementDigest } from '@tinycloud/sdk-core';
import { StoredCredentialSource } from '../dist/credential-source.js';
import { managerPermissions } from '../dist/mls/agent-grant.js';
import { main } from '../dist/mls/v2/cli.js';
import { inviteBundleKey, parseInviteStub } from '../dist/mls/v2/bundle.js';
import { inviteStatusKey } from '../dist/mls/v2/invite.js';
import { memoryNode, wallet } from './support-v2.mjs';
import { timedEmailIssuer } from './support/email-proof.mjs';
import { AGENT, connected, HOST, person, settle, walletProof } from './support/rooms.mjs';

const EMAIL = 'qa.guest@example.test', MINUTE = 60_000, DAY = 86_400_000;

async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'join-proof-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const node = memoryNode(), owner = wallet(), issuer = timedEmailIssuer();
  const a = await person(node, { owner, name: 'A', recipients: { email: issuer.verifier } });
  const room = await a.rooms.createRoom('Team');
  const scopes = [], out = [], err = [];
  let over, space;
  const deps = {
    env: { COURIER_HOME: home }, stdout: (l) => out.push(l), stderr: (l) => err.push(l), readStdin: async () => stdin,
    fetch: async () => { throw new Error('no network in tests'); }, now: () => Date.now(), sleep: async () => {}, inviteAccess: node.access,
    credentialDeps: { verifyStored: issuer.verifyStored },
    connectRoom: async (scope) => { scopes.push(scope); return { node: connected(over ? over(node) : node, scope) }; },
    nodeFactory: async () => ({
      credentialHolderDid: '', async restoreSession(s) { this.credentialHolderDid = s.verificationMethod.split('#')[0]; },
      getVerifiedSessionSpaces: () => [space], getVerifiedSessionCapabilities: () => managerPermissions().map((p) => ({ ...p, space })),
      kvForSpace: () => ({ get: async () => ({ ok: false, error: { code: 'KV_NOT_FOUND' } }) }),
    }),
  };
  let stdin = '';
  const run = async (...argv) => {
    out.length = 0; err.length = 0; scopes.length = 0;
    const code = await main(argv, { prog: 'courier', deps });
    return { code, out: out.map((l) => JSON.parse(l)), err: err.join('\n'), via: scopes.map((s) => s.via) };
  };
  const dir = (p) => join(home, 'profiles', p);
  const file = (p, f) => JSON.parse(readFileSync(join(dir(p), f), 'utf8'));
  /** Set a profile up as a manager of `w`'s rooms. */
  async function manage(p, w, { abilities = AGENT, expiresAt = Date.now() + 7 * DAY } = {}) {
    assert.equal((await run('connect', '--profile', p, '--host', HOST)).code, 0);
    const key = file(p, 'session-key.json'); space = w.space;
    const { root } = await w.delegate(key.did, [{ path: 'rooms/', abilities }], { expiresAt });
    stdin = JSON.stringify({ delegationHeader: { Authorization: root }, delegationCid: 'bafy', spaceId: w.space, address: w.key.address, chainId: 1, siwe: `x\nExpiration Time: ${new Date(expiresAt).toISOString()}`, signature: '0xsig', verificationMethod: `${key.did}#${key.did.slice(8)}`, jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x } });
    const r = await run('connect', '--profile', p, '--grant', '-');
    assert.equal(r.code, 0, r.err);
  }
  async function credential(p) {
    const { did } = file(p, 'session-key.json'), requirement = emailProofRequirement(EMAIL);
    await new StoredCredentialSource(dir(p), issuer.verifyStored).store({ result: await issuer.issueResult(EMAIL, did), requirement, requirementDigest: await credentialRequirementDigest(requirement), holderDid: did, now: new Date() });
  }
  return { node, owner, a, room, run, manage, credential, file, dir, replace: (f) => { over = f; }, join: (url, p, ...more) => run('join', url, '--consent', '--profile', p, ...more), invite: (recipient) => a.rooms.invite(room, recipient ? { recipient } : {}), joined: async () => { await a.rooms.refresh(); return a.rooms.snapshot().rooms[0].members.length; } };
}
const isOff = (x, inv) => x.node.store.has(inviteStatusKey(inv.inviteId)) && !x.node.store.has(inviteBundleKey(inv.inviteId)) && x.node.revoked.has(parseInviteStub(inv.url).ticketCid);

test('an approved device of the link\'s account joins with that approval: no proof is asked for and the policy is not read', async (t) => {
  const x = await setup(t);
  for (const [p, recipient] of [['mail', EMAIL], ['purse', wallet().account]]) {
    const inv = await x.invite(recipient);
    await x.manage(p, x.owner);
    const r = await x.join(inv.url, p);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out[0].joined, true);
    assert.ok(!r.via.includes('invite'), 'nothing went through the ticket of the link');
    assert.ok(isOff(x, inv), 'the one-person invite was turned off');
  }
  assert.equal(await x.joined(), 3);
});

test('an approval of another account, or none, does not replace the proof', async (t) => {
  const x = await setup(t), inv = await x.invite(EMAIL);
  await x.manage('other', wallet());
  for (const p of ['other', 'guest']) {
    const r = await x.join(inv.url, p);
    assert.equal(r.code, 3);
    assert.match(r.err, /^error\[needs-email-code\]/);
    assert.ok(r.via.includes('invite'));
  }
  const purse = await x.invite(wallet().account);
  for (const p of ['other', 'guest']) assert.match((await x.join(purse.url, p)).err, /^error\[needs-wallet-signature\]/);
  assert.equal(await x.joined(), 1);
});

test('an approval counts by what it was given for, not by what the profile says', async (t) => {
  const x = await setup(t), inv = await x.invite(EMAIL);
  await x.manage('other', wallet());
  const profile = { ...x.file('other', 'profile.json'), account: x.owner.account, spaceId: x.owner.space };
  writeFileSync(join(x.dir('other'), 'profile.json'), JSON.stringify(profile), { mode: 0o600 });
  assert.match((await x.join(inv.url, 'other')).err, /^error\[needs-email-code\]/);
  assert.equal(await x.joined(), 1);
});

test('an approval that has ended, or has not come yet, joins nothing', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => mock.timers.reset());
  const x = await setup(t), inv = await x.invite(EMAIL);
  await x.manage('late', x.owner, { expiresAt: Date.now() + DAY });
  assert.equal((await x.run('connect', '--profile', 'waiting', '--host', HOST)).code, 0);
  mock.timers.tick(2 * DAY);
  const late = await x.join(inv.url, 'late'), waiting = await x.join(inv.url, 'waiting');
  assert.deepEqual([late.code, waiting.code], [3, 3]);
  assert.match(late.err, /^error\[grant-expired\]/); assert.match(waiting.err, /^error\[awaiting-grant\]/);
  assert.deepEqual([late.via, waiting.via], [[], []]);
  assert.equal(await x.joined(), 1);
  assert.ok(x.node.store.has(inviteBundleKey(inv.inviteId)));
});

test('an approval of the account that cannot add devices is refused, and the link is not used instead', async (t) => {
  const x = await setup(t), inv = await x.invite(EMAIL);
  await x.manage('inviter', x.owner, { abilities: ['room.join', 'invite.issue'] });
  const r = await x.join(inv.url, 'inviter');
  assert.equal(r.code, 1);
  assert.ok(!r.via.includes('invite'));
  assert.equal(await x.joined(), 1);
  assert.ok(x.node.store.has(inviteBundleKey(inv.inviteId)) && !x.node.store.has(inviteStatusKey(inv.inviteId)));
});

/** The join reaches the node, and what follows it fails, so the command ends without a saved room. */
const cutShort = (x) => x.replace((n) => new Proxy(n, { get: (t, k) => k !== 'create' ? t[k] : async (key, v, a) => {
  const r = await t.create(key, v, a);
  if (key.includes('/commits/')) throw new Error('stopped');
  return r;
} }));

test('a join that was cut short is finished by the same command after its link has closed, without asking again', async (t) => {
  const x = await setup(t), w = wallet(), inv = await x.invite(w.account);
  assert.match((await x.join(inv.url, 'guest')).err, /needs-wallet-signature/);
  const { sig } = await walletProof(w, inv.inviteId, x.room, x.file('guest', 'session-key.json').did);
  cutShort(x);
  assert.equal((await x.join(inv.url, 'guest', '--wallet-sig', sig)).code, 1);
  await settle(x.a);
  assert.ok(!x.node.store.has(inviteBundleKey(inv.inviteId)));
  x.replace(undefined);
  const r = await x.join(inv.url, 'guest');
  assert.equal(r.code, 0, r.err);
  assert.deepEqual([r.out[0].joined, r.out[0].already], [true, false]);
  assert.equal((await x.join(inv.url, 'guest')).out[0].already, true);
  assert.equal(await x.joined(), 2);
});

test('an email join that was cut short asks for a new code once its proof has expired, and is finished with it', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => mock.timers.reset());
  const x = await setup(t), inv = await x.invite(EMAIL);
  await x.join(inv.url, 'guest');
  await x.credential('guest');
  cutShort(x);
  assert.equal((await x.join(inv.url, 'guest')).code, 1);
  await settle(x.a);
  x.replace(undefined);
  mock.timers.tick(11 * MINUTE);
  const r = await x.join(inv.url, 'guest');
  assert.equal(r.code, 3);
  assert.equal(r.err, `error[needs-email-code]: This link is for ${EMAIL}. Run \`courier credential acquire --email ${EMAIL} --profile guest\`, enter the code sent to that inbox, then run this join again.`);
  assert.equal(await x.joined(), 2);
  await x.credential('guest');
  const again = await x.join(inv.url, 'guest');
  assert.equal(again.code, 0, again.err);
  assert.equal(await x.joined(), 2);
});
