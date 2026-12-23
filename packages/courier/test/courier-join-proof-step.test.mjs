// Which proof `courier join` asks for, and when it asks for none. Runs the command against rooms on an in-memory node.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { inviteBundleKey, parseInviteStub } from '../dist/mls/v2/bundle.js';
import { inviteStatusKey } from '../dist/mls/v2/invite.js';
import { wallet } from './support-v2.mjs';
import { cliRooms, EMAIL } from './support/cli.mjs';
import { AGENT, HOST, settle, walletProof } from './support/rooms.mjs';

const MINUTE = 60_000, DAY = 86_400_000;

const isOff = (x, inv) => x.node.store.has(inviteStatusKey(inv.inviteId)) && !x.node.store.has(inviteBundleKey(inv.inviteId)) && x.node.revoked.has(parseInviteStub(inv.url).ticketCid);

test('an approved device of the link\'s account joins with that approval: no proof is asked for and the policy is not read', async (t) => {
  const x = await cliRooms(t);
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
  const x = await cliRooms(t), inv = await x.invite(EMAIL);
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
  const x = await cliRooms(t), inv = await x.invite(EMAIL);
  await x.manage('other', wallet());
  const profile = { ...x.file('other', 'profile.json'), account: x.owner.account, spaceId: x.owner.space };
  writeFileSync(join(x.dir('other'), 'profile.json'), JSON.stringify(profile), { mode: 0o600 });
  assert.match((await x.join(inv.url, 'other')).err, /^error\[needs-email-code\]/);
  assert.equal(await x.joined(), 1);
});

test('an approval that has ended, or has not come yet, joins nothing', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => mock.timers.reset());
  const x = await cliRooms(t), inv = await x.invite(EMAIL);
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
  const x = await cliRooms(t), inv = await x.invite(EMAIL);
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
  const x = await cliRooms(t), w = wallet(), inv = await x.invite(w.account);
  assert.match((await x.join(inv.url, 'guest')).err, /needs-wallet-signature/);
  const { evidence: { signature: sig } } = await walletProof(w, inv.inviteId, x.room, x.file('guest', 'session-key.json').did);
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
  const x = await cliRooms(t), inv = await x.invite(EMAIL);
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
