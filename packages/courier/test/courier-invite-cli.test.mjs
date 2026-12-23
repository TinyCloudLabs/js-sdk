// `courier invite`, `courier id` and `courier join` as commands: what they take, what they print, and how they end.
import assert from 'node:assert/strict';
import test from 'node:test';
import { StoredXCredentials } from '../dist/credential-source.js';
import { invitePolicyKey, ONCE_LIFETIME_MS } from '../dist/mls/v2/invite.js';
import { RecipientError } from '../dist/mls/v2/lookup.js';
import { parseInviteStub } from '../dist/mls/v2/bundle.js';
import { device } from '../dist/mls/mls.js';
import { wallet } from './support-v2.mjs';
import { cliRooms, EMAIL } from './support/cli.mjs';
import { testIssuer, xClaims } from './support/credentials.mjs';

const DAY = 86_400_000, HANDLES = { alice: '4422' };
const lookups = () => {
  const asked = [];
  return { asked, more: {
    xLookup: { lookup: async (handle) => { asked.push(handle); const xAccountId = HANDLES[handle.toLowerCase()]; if (!xAccountId) throw new RecipientError('x-handle-not-found', `No X account has the handle @${handle}.`); return { xAccountId, handle }; } },
    walletLookup: { resolve: async (name) => { asked.push(name); return { address: `0x${'ab'.repeat(20)}`, name }; }, isContract: async () => false },
  } };
};
/** Profile `me` with a room of its own. */
async function managed(t, more) {
  const x = await cliRooms(t, more), me = async (...argv) => (await x.run(...argv, '--profile', 'me')).out;
  await x.manage('me', x.owner, { expiresAt: Date.now() + 30 * DAY - 60_000 });
  await me('room', 'create', 'Launch');
  return { ...x, make: (...flags) => x.run('invite', 'Launch', ...flags, '--profile', 'me'), list: () => me('invite', 'list'), members: async () => (await me('room', 'list'))[0].members.length };
}
const about = (ms, days) => Math.abs(ms - days * DAY) < 5 * 60_000;

test('an invite is for exactly one of: the first person, a named one, or anyone', async (t) => {
  const x = await managed(t);
  for (const flags of [[], ['--once', '--anyone'], ['--once', '--for', EMAIL], ['--for', EMAIL, '--anyone'], ['--once', '--for', EMAIL, '--anyone']]) {
    const r = await x.make(...flags);
    assert.equal(r.code, 2, flags.join(' '));
    assert.match(r.err, /^error\[usage\].*exactly one of --once .* --for <who> .* or --anyone/);
    assert.deepEqual(r.out, []);
  }
  for (const flags of [['--person', EMAIL], ['--anyone', '--role', 'agent'], ['--for']]) assert.equal((await x.make(...flags)).code, 2, flags.join(' '));
  assert.equal((await x.list()).length, 0);
});

test('each kind of invite prints its link, who can use it and until when', async (t) => {
  const { more } = lookups(), x = await managed(t, more), key = (await device(0)).id, purse = wallet();
  const cases = [
    [['--once'], 'once', undefined, undefined, 1, /works once, for whoever uses it first/],
    [['--anyone'], 'anyone', undefined, undefined, 30, /^Anyone who has this link can join/],
    [['--for', ' QA.Guest@Example.TEST '], 'for', { kind: 'email', value: EMAIL }, EMAIL, 30, /^Only qa\.guest@example\.test can join/],
    [['--for', '@Alice'], 'for', { kind: 'x', value: '4422' }, '@Alice (x:4422)', 30, /^Only @Alice \(x:4422\) can join/],
    [['--for', 'x:77'], 'for', { kind: 'x', value: '77' }, 'x:77', 30, /^Only x:77 can join/],
    [['--for', purse.key.address], 'for', { kind: 'wallet', value: purse.account }, purse.key.address.toLowerCase(), 30, /can join with this link, once/],
    [['--for', 'alice.eth'], 'for', { kind: 'wallet', value: `did:pkh:eip155:1:0x${'ab'.repeat(20)}` }, `alice.eth (0x${'ab'.repeat(20)})`, 30, /^Only alice\.eth/],
    [['--for', key], 'for', { kind: 'did', value: key }, key, 30, /^Only did:key:/],
  ];
  for (const [flags, mode, recipient, shown, days, next] of cases) {
    const { code, out: [i], err } = await x.make(...flags);
    assert.equal(code, 0, err);
    assert.deepEqual([i.mode, i.recipient, i.for], [mode, recipient, shown], flags.join(' '));
    assert.ok(about(Date.parse(i.expiresAt) - Date.now(), days), flags.join(' '));
    assert.match(i.next, next);
    assert.equal(parseInviteStub(i.url).inviteId, i.inviteId);
    // The handle or name that was typed is for the person who made the invite only.
    const stored = [...x.node.store].filter(([k]) => k.includes(i.inviteId)).join();
    if (i.label) assert.ok(!stored.includes(i.label) && !i.url.includes(i.label), i.label);
    const policy = JSON.parse(x.node.store.get(invitePolicyKey(i.inviteId)));
    assert.ok(mode !== 'once' || policy.expiresAt - policy.at <= ONCE_LIFETIME_MS);
  }
  const listed = (await x.run('invite', 'list', 'Launch', '--profile', 'me')).out;
  assert.equal(listed.length, cases.length);
  assert.ok(listed.some((i) => i.for === '@Alice (x:4422)' && i.state === 'active' && i.joined === 0));
});

test('who the invite is for is looked up once, and nothing is made when that finds nobody', async (t) => {
  const { asked, more } = lookups(), x = await managed(t, more);
  assert.equal((await x.make('--for', '@alice')).code, 0);
  assert.deepEqual(asked, ['alice']);
  const none = await x.make('--for', '@nobody');
  assert.equal(none.code, 1);
  assert.match(none.err, /^error\[x-handle-not-found\]/);
  const unclear = await x.make('--for', 'alice');
  assert.equal(unclear.code, 2);
  assert.match(unclear.err, /^error\[recipient-/);
  assert.equal((await x.list()).length, 1);
  assert.deepEqual(asked, ['alice', 'nobody']);
});

test('an invite that is turned off is listed as off, with the name it had', async (t) => {
  const { more } = lookups(), x = await managed(t, more);
  const { inviteId } = (await x.make('--for', '@alice')).out[0];
  assert.deepEqual((await x.run('invite', 'off', inviteId, '--profile', 'me')).out, [{ inviteId, active: false }]);
  const [i] = (await x.list());
  assert.deepEqual([i.inviteId, i.state, i.for], [inviteId, 'off', '@alice (x:4422)']);
  assert.match((await x.run('invite', 'off', 'inv_none', '--profile', 'me')).err, /^error\[no-invite\]/);
});

test('`courier id` names the device before it is connected, and an invite for it joins without any proof', async (t) => {
  const x = await managed(t), { code, out: [id] } = await x.run('id', '--profile', 'new');
  assert.equal(code, 0);
  assert.deepEqual(id, { profile: 'new', device: x.file('new', 'session-key.json').did });
  assert.deepEqual((await x.run('id', '--profile', 'new')).out, [id]);
  const { url } = (await x.make('--for', id.device)).out[0];
  const other = await x.join(url, 'other');
  assert.equal(other.code, 1);
  assert.match(other.err, /^error\[wrong-device\]/);
  const r = await x.join(url, 'new');
  assert.equal(r.code, 0, r.err);
  assert.equal(await x.members(), 2);
  assert.equal((await x.list())[0].state, 'used');
});

test('an X invite asks for that account once, and joins with the credential this profile keeps', async (t) => {
  const issuer = testIssuer(), verifyX = issuer.recipients['tinycloud.x-verification/v2'];
  const x = await managed(t, { ...lookups().more, recipients: issuer.recipients, credentialDeps: { verifyX } });
  const { url } = (await x.make('--for', '@alice')).out[0];
  const asked = await x.join(url, 'guest');
  assert.equal(asked.code, 3);
  assert.match(asked.err, /^error\[needs-x-proof\]: This link is for one X account \(x:4422\).*credential acquire --x @<handle> --profile guest/);
  assert.ok(!asked.err.includes('alice'));
  const { did } = x.file('guest', 'session-key.json'), store = new StoredXCredentials(x.dir('guest'), verifyX);
  const keep = (id, handle) => store.store({ holderDid: did, result: { credential: issuer.x(xClaims(id, { handle }), did), xAccountId: id, handle } });
  keep('99', 'alice');
  assert.match((await x.join(url, 'guest')).err, /^error\[needs-x-proof\]/, 'the same handle on another account');
  keep('4422', 'alice_renamed');
  const r = await x.join(url, 'guest');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out[0].joined, true);
  assert.ok(![...x.node.store.values()].join().includes('alice_renamed'));
});

test('an email invite joins with a stored code credential, and the printed command quotes an unusual address', async (t) => {
  const x = await managed(t), { url } = (await x.make('--for', EMAIL)).out[0];
  assert.match((await x.join(url, 'guest')).err, /^error\[needs-email-code\].*credential acquire --email qa\.guest@example\.test --profile guest/);
  await x.credential('guest');
  assert.equal((await x.join(url, 'guest')).code, 0);
  const odd = await x.make('--for', "o'x$y@example.test");
  assert.equal(odd.code, 0, odd.err);
  assert.ok((await x.join(odd.out[0].url, 'guest2')).err.includes(`--email 'o'\\''x$y@example.test' `));
});

test('a one-time link joins one device, asks for no proof, and says it was used after that', async (t) => {
  const x = await managed(t), { url } = (await x.make('--once')).out[0];
  const one = await x.join(url, 'one'), two = await x.join(url, 'two');
  assert.equal(one.code, 0, one.err);
  assert.equal(two.code, 1);
  assert.match(two.err, /already (been )?used/i);
  assert.equal(await x.members(), 2);
});

test('a link is not opened without the person\'s consent', async (t) => {
  const x = await managed(t), { url } = (await x.make('--once')).out[0], reads = x.node.reads.length;
  const r = await x.run('join', url, '--profile', 'one');
  assert.equal(r.code, 2);
  assert.match(r.err, /--consent/);
  assert.equal(x.node.reads.length, reads);
});
