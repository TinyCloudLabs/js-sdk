// `courier invite`, `courier id` and `courier join` as commands: what they take, what they print, and how they end.
import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { registryOwnerSubjectV1, signLocationRecordV2 } from '@tinycloud/sdk-core';
import { StoredXCredentials } from '../dist/credential-source.js';
import { DEFAULT_HOST } from '../dist/mls/agent-grant.js';
import { invitePolicyKey, inviteStatusKey, ONCE_LIFETIME_MS } from '../dist/mls/v2/invite.js';
import { RecipientError } from '../dist/mls/v2/lookup.js';
import { buildInviteLink, bundleOf, inviteBundleKey, parseInviteStub, sealInviteBundle, stubOf } from '../dist/mls/v2/bundle.js';
import { device } from '../dist/mls/mls.js';
import { NodeError } from '../dist/mls/v2/node.js';
import { memoryNode, openLink, wallet } from './support-v2.mjs';
import { cliRooms, EMAIL } from './support/cli.mjs';
import { testIssuer, xClaims } from './support/credentials.mjs';
import { ANYONE, copyOf, keptJoin, person, wrap } from './support/rooms.mjs';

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

test('a lookup that has to wait says for how long, as the service said', async (t) => {
  const limit = (code, text, retryAfterSeconds) => new RecipientError(code, `Too many. Try again ${text}, or use x:<id>.`, { retryAfterSeconds });
  const cases = [['x-account-limit', 'in an hour', 1200, 'in 20 minutes'], ['x-account-limit', 'in an hour', 61, 'in 2 minutes'], ['x-daily-limit', 'tomorrow', 7 * 3600 - 5, 'in 7 hours'],
    ['x-unavailable', 'in a moment', 1, 'in 1 second'], ['x-unavailable', 'in a moment', undefined, 'in a moment'], ['x-daily-limit', 'tomorrow', undefined, 'tomorrow']];
  let next;
  const x = await managed(t, { xLookup: { lookup: async () => { throw next; } } });
  for (const [code, text, seconds, shown] of cases) {
    next = limit(code, text, seconds);
    assert.equal((await x.make('--for', '@alice')).err.trim(), `error[${code}]: Too many. Try again ${shown}, or use x:<id>.`);
  }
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
  assert.match(asked.err, /^error\[needs-x-proof\]: This link is for one X account \(x:4422, https:\/\/x\.com\/i\/user\/4422\).*credential acquire --x @<handle> --profile guest/);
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

test('a guest that was removed joins again with a new link, and a member that opens another link does not use it up', async (t) => {
  const x = await managed(t), link = async () => (await x.make('--once')).out[0].url, { id: room } = (await x.run('room', 'list', '--profile', 'me')).out[0];
  const both = async (text) => {
    for (const [from, to] of [['guest', 'me'], ['me', 'guest']]) {
      const sent = await x.run('send', room, '--text', `${text} from ${from}`, '--profile', from);
      assert.equal(sent.code, 0, sent.err);
      const read = await x.run('read', room, '--profile', to);
      assert.ok(read.out.some((m) => m.text === `${text} from ${from}`), read.err);
    }
  };
  assert.equal((await x.join(await link(), 'guest')).out[0].already, false);
  for (const p of ['me', 'guest', 'me']) assert.equal((await x.run('read', room, '--profile', p)).code, 0);
  await both('first');
  const spare = await link();
  assert.equal((await x.join(spare, 'guest')).out[0].already, true);
  await both('still here');
  assert.equal((await x.run('room', 'remove', room, x.file('guest', 'session-key.json').did, '--profile', 'me')).code, 0);
  const again = await x.join(spare, 'guest');
  assert.equal(again.code, 0, again.err);
  assert.equal(again.out[0].already, false);
  await both('again');
});

// ---------- the node a guest profile connects to ----------
const OTHER = 'https://other.example', OWN = 'https://own.example';
/** `x` is what `cliRooms` returns, on a machine whose owner `w` registered the node OWN. `asked` are the lookups. */
async function registered(t, more) {
  const w = wallet(), asked = [], { id: did } = await device(0);
  const record = await signLocationRecordV2({
    version: 2, subject: registryOwnerSubjectV1(w.key.address), nodes: [{ did, url: OWN }], spaces: [], encryptionNode: null, updated_at: '2026-12-01T00:00:00.000Z', sequence: 1,
  }, { type: 'did:pkh', signMessage: (message) => w.key.signMessage({ message }) });
  const x = await cliRooms(t, { fetch: async (url) => { asked.push(String(url)); return new Response(JSON.stringify({ record }), { status: 200, headers: { 'content-type': 'application/json' } }); }, ...more });
  x.servers[OWN] = memoryNode();
  return { x, w, asked };
}
/** Connect the profile without --host: the approval is asked for the default node, and the owner's own node is looked up. */
async function connects({ x, w, asked }, flags = []) {
  const url = new URL(await x.manage('g', w, { flags }));
  assert.equal(url.searchParams.get('host'), null);
  assert.ok(asked.some((u) => u.includes('/v2/locations/')));
  const { host, kind, pinned } = x.file('g', 'profile.json');
  assert.deepEqual([host, kind, pinned], [OWN, 'manager', undefined]);
  assert.equal((await x.run('room', 'create', 'Mine', '--profile', 'g')).code, 0);
  assert.ok([...x.servers[OWN].store.keys()].some((k) => k.endsWith('/meta.json')));
}
for (const mode of [{ mode: 'once' }, ANYONE]) {
  test(`connect uses the default node for a guest profile whose link was refused (${mode.mode})`, async (t) => {
    const r = await registered(t), { x } = r, inv = await x.a.rooms.invite(x.room, mode), moved = { ...await openLink(x.node, inv.url), host: OTHER };
    x.servers[OTHER] = copyOf(x.node);
    x.servers[OTHER].store.set(inviteBundleKey(inv.inviteId), await sealInviteBundle(stubOf(moved), bundleOf(moved)));
    const joined = await x.join(buildInviteLink(moved), 'g');
    assert.match(joined.err, /damaged/); assert.deepEqual(joined.hosts, [OTHER]);
    assert.equal(x.file('g', 'profile.json').host, DEFAULT_HOST);
    await connects(r);
  });

  test(`connect uses the default node for a guest profile, and the rooms it joined keep their own server (${mode.mode})`, async (t) => {
    for (const saved of [false, true]) {
      const r = await registered(t), { x } = r, there = x.servers[OTHER] = memoryNode();
      const m = await person(there, { owner: wallet(), name: 'M', host: OTHER }), room = await m.rooms.createRoom('Theirs');
      const talk = async (text) => {
        await m.rooms.send(room, `${text} from m`);
        const read = await x.run('read', room, '--profile', 'g');
        assert.ok(read.out.some((e) => e.text === `${text} from m`), read.err);
        assert.ok(read.hosts.includes(OTHER));
        const sent = await x.run('send', room, '--text', `${text} from g`, '--profile', 'g');
        assert.equal(sent.code, 0, sent.err);
        await m.rooms.refresh();
        assert.ok(m.texts().includes(`${text} from g`));
        assert.equal(x.file('g', 'rooms.json').rooms[room].host, OTHER);
      };
      const joined = await x.join((await m.rooms.invite(room, mode)).url, 'g');
      assert.equal(joined.code, 0, joined.err);
      const profile = x.file('g', 'profile.json');
      assert.deepEqual([profile.kind, profile.host], ['guest', DEFAULT_HOST]);
      // As an earlier version saved it.
      if (saved) writeFileSync(join(x.dir('g'), 'profile.json'), JSON.stringify({ ...profile, host: OTHER }));
      await talk('first');
      await connects(r);
      await talk('then');
    }
  });
}

test('a guest profile that was given --host keeps that node', async (t) => {
  const { x, w, asked } = await registered(t);
  assert.equal((await x.join((await x.invite()).url, 'g')).code, 0);
  const given = new URL((await x.run('connect', '--profile', 'g', '--host', OTHER)).out[0].approvalUrl);
  assert.equal(given.searchParams.get('host'), OTHER);
  const url = new URL(await x.manage('g', w, { flags: [] }));
  assert.equal(url.searchParams.get('host'), OTHER);
  assert.deepEqual([x.file('g', 'profile.json').host, x.file('g', 'profile.json').pinned, asked], [OTHER, true, []]);
});

/** A guest profile with an approval link for `host`, as an earlier version saved both. */
async function askedFor({ x }, host) {
  assert.equal((await x.join((await x.invite()).url, 'g')).code, 0);
  assert.equal((await x.run('connect', '--profile', 'g')).code, 0);
  const profile = x.file('g', 'profile.json'), url = new URL(profile.request.url);
  url.searchParams.set('host', host);
  const before = { ...profile, host, request: { ...profile.request, url: url.href } };
  writeFileSync(join(x.dir('g'), 'profile.json'), JSON.stringify(before));
  return before;
}
for (const flags of [['--grant', 'abcd-2345'], ['--grant', '-']]) {
  test(`connect starts over for a guest profile whose approval link names another node (${flags.join(' ')})`, async (t) => {
    let reads = 0;
    const r = await registered(t, { readStdin: async () => { reads++; return '{}'; } }), { x } = r, before = await askedFor(r, OTHER);
    const refused = await x.run('connect', '--profile', 'g', ...flags);
    assert.deepEqual([refused.code, refused.out], [3, []]);
    assert.match(refused.err, /^error\[stale-request\]: .* Run `courier connect --profile g --reset` to start a new one\.$/);
    assert.deepEqual([reads, r.asked, x.file('g', 'profile.json')], [0, [], before]);
    const fresh = await x.run('connect', '--profile', 'g', '--reset');
    assert.equal(fresh.code, 0, fresh.err);
    assert.equal(new URL(fresh.out[0].approvalUrl).searchParams.get('host'), null);
    const { host, kind, pinned, request } = x.file('g', 'profile.json');
    assert.deepEqual([host, kind, pinned, request.url], [DEFAULT_HOST, 'guest', undefined, fresh.out[0].approvalUrl]);
  });
}
test('connect without an approval replaces a link for another node with one for the default node', async (t) => {
  const r = await registered(t);
  await askedFor(r, OTHER);
  await connects(r);
});
test('connect --host after connect asks for that node, and its approval is finished there', async (t) => {
  const r = await registered(t), { x, w } = r;
  assert.equal((await x.join((await x.invite()).url, 'g')).code, 0);
  assert.equal(new URL((await x.run('connect', '--profile', 'g')).out[0].approvalUrl).searchParams.get('host'), null);
  const next = await x.run('connect', '--profile', 'g', '--host', OTHER);
  assert.equal(next.code, 0, next.err);
  assert.equal(new URL(next.out[0].approvalUrl).searchParams.get('host'), OTHER);
  assert.deepEqual([x.file('g', 'profile.json').host, x.file('g', 'profile.json').pinned], [OTHER, true]);
  await x.manage('g', w, { finish: [] });
  const { host, kind, pinned } = x.file('g', 'profile.json');
  assert.deepEqual([host, kind, pinned, r.asked], [OTHER, 'manager', true, []]);
});
test('the approval that --reset asks for is finished on the default node or the one its owner registered', async (t) => {
  const r = await registered(t);
  await askedFor(r, OTHER);
  assert.equal((await r.x.run('connect', '--profile', 'g', '--reset')).code, 0);
  await r.x.manage('g', r.w, { finish: [] });
  assert.equal(r.x.file('g', 'profile.json').host, OWN);
});
test('an approval link for the node that --host names is finished there', async (t) => {
  const r = await registered(t);
  await askedFor(r, OTHER);
  await r.x.manage('g', r.w, { finish: ['--host', OTHER] });
  const { host, kind, pinned } = r.x.file('g', 'profile.json');
  assert.deepEqual([host, kind, pinned, r.asked], [OTHER, 'manager', true, []]);
});
test('an approval link that uses the other name of the default node is finished', async (t) => {
  const r = await registered(t);
  await askedFor(r, 'https://tee.node.tinycloud.xyz');
  await r.x.manage('g', r.w, { finish: [] });
  assert.equal(r.x.file('g', 'profile.json').kind, 'manager');
});
test('a manager profile finishes an approval on the node it has', async (t) => {
  const r = await registered(t), { x, w } = r;
  await connects(r);
  rmSync(join(x.dir('g'), 'grant.json'));
  assert.equal(new URL(await x.manage('g', w, { flags: [] })).searchParams.get('host'), OWN);
  assert.deepEqual([x.file('g', 'profile.json').host, x.file('g', 'profile.json').pinned], [OWN, undefined]);
});

test('a link is not opened without the person\'s consent', async (t) => {
  const x = await managed(t), { url } = (await x.make('--once')).out[0], reads = x.node.reads.length;
  const r = await x.run('join', url, '--profile', 'one');
  assert.equal(r.code, 2);
  assert.match(r.err, /--consent/);
  assert.equal(x.node.reads.length, reads);
});

// What a room's node may hand out for an invite, and what the person is told. None of these gets as far as a proof.
const OFF = JSON.stringify({ v: 1, status: 'off', at: 1 });
const editPolicy = (fn) => ({ node: { store }, id }) => { const p = JSON.parse(store.get(invitePolicyKey(id))); fn(p); store.set(invitePolicyKey(id), JSON.stringify(p)); };
const POLICIES = {
  unsigned: ['damaged', editPolicy((p) => { delete p.sig; })],
  'signed by nobody': ['damaged', editPolicy((p) => { p.sig = 'A'.repeat(86); })],
  'changed recipient': ['damaged', editPolicy((p) => { p.recipient = { kind: 'x', value: '99' }; })],
  'changed kind': ['damaged', editPolicy((p) => { p.mode = 'once'; delete p.recipient; })],
  'the policy of another invite': ['damaged', ({ node: { store }, id, other }) => { store.set(invitePolicyKey(id), store.get(invitePolicyKey(other))); }],
  'not a policy': ['damaged', ({ node: { store }, id }) => { store.set(invitePolicyKey(id), '{'); }],
  missing: ['inactive', ({ node: { store }, id }) => { store.delete(invitePolicyKey(id)); }],
  newer: ['link-version', editPolicy((p) => { p.v = 5; })],
  off: ['off', ({ node: { store }, id }) => { store.set(inviteStatusKey(id), OFF); }],
};
const RECIPIENTS = { email: () => EMAIL, x: () => 'x:4422', wallet: () => wallet().key.address };
/** No proof was asked for or made: nothing on stdout, no step that asks for one, nothing written, and no invite or proof kept. */
function untouched(x, r, want, writes, about) {
  assert.match(r.err, new RegExp(`^error\\[${want}\\]`), about);
  assert.ok(!/needs-|credential acquire|sign/i.test(r.err), about);
  assert.deepEqual(r.out, [], about);
  assert.equal(x.node.writes.length, writes, about);
  const vault = existsSync(join(x.dir('guest'), 'rooms.json')) ? x.file('guest', 'rooms.json') : {};
  assert.ok(!('joining' in vault) && !JSON.stringify(vault).includes('"evidence"'), about);
}

for (const [kind, who] of Object.entries(RECIPIENTS)) for (const [name, [want, change]] of Object.entries(POLICIES)) test(`no proof is asked for or made for an invite to one recipient (${kind}) when its policy is: ${name}`, async (t) => {
  const issuer = testIssuer(), verifyX = issuer.recipients['tinycloud.x-verification/v2'];
  const x = await managed(t, { recipients: { 'tinycloud.x-verification/v2': verifyX }, credentialDeps: { verifyX } });
  const { url, inviteId: id } = (await x.make('--for', who())).out[0], { inviteId: other } = (await x.make('--for', 'x:77')).out[0];
  const { device: did } = (await x.run('id', '--profile', 'guest')).out[0];
  change({ node: x.node, id, other });
  const writes = x.node.writes.length;
  untouched(x, await x.join(url, 'guest'), want, writes, 'without a credential');
  await x.credential('guest');
  for (const n of ['4422', '99', '77']) new StoredXCredentials(x.dir('guest'), verifyX).store({ holderDid: did, result: { credential: issuer.x(xClaims(n), did), xAccountId: n, handle: 'alice' } });
  untouched(x, await x.join(url, 'guest'), want, writes, 'with a credential of everyone it could be for');
});

/** The guest's join with an email credential did not reach the node, so its proof is saved; then that proof ends. */
async function endedProof(t) {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  t.after(() => mock.timers.reset());
  const x = await managed(t), { url, inviteId } = (await x.make('--for', EMAIL)).out[0];
  await x.run('id', '--profile', 'guest');
  await x.credential('guest');
  x.replace(wrap(() => ({ create: async () => { throw new NodeError('unavailable', 'The node could not be reached.'); } })));
  const cut = await x.join(url, 'guest');
  assert.match(cut.err, /^error\[unavailable\]/);
  assert.ok(keptJoin(x.file('guest', 'rooms.json'), inviteId).recipient.evidence, 'kept while the node cannot be reached');
  x.replace(undefined);
  mock.timers.tick(11 * 60_000);
  return { ...x, url, inviteId };
}

test('a saved proof that ended is not asked for again when the invite was turned off since', async (t) => {
  const x = await endedProof(t);
  x.node.store.set(inviteStatusKey(x.inviteId), OFF);
  untouched(x, await x.join(x.url, 'guest'), 'off', x.node.writes.length, 'off');
});

test('a saved proof that ended is not asked for again after `courier invite off`', async (t) => {
  const x = await endedProof(t);
  assert.equal((await x.run('invite', 'off', x.inviteId, '--profile', 'me')).code, 0);
  untouched(x, await x.join(x.url, 'guest'), 'inactive', x.node.writes.length, 'the node no longer takes the invite');
});

test('a saved proof that ended is asked for again only for the same recipient, once the node answers', async (t) => {
  const x = await endedProof(t), saved = () => keptJoin(x.file('guest', 'rooms.json'), x.inviteId);
  x.replace(wrap(() => ({ get: async () => { throw new NodeError('unavailable', 'The node could not be reached.'); } })));
  assert.match((await x.join(x.url, 'guest')).err, /^error\[unavailable\]/);
  assert.ok(saved(), 'kept while the node cannot be reached');
  x.replace(undefined);
  assert.match((await x.join(x.url, 'guest')).err, /^error\[needs-email-code\]/);
  await x.credential('guest');
  assert.equal((await x.join(x.url, 'guest')).code, 0);
  assert.ok(!('joining' in x.file('guest', 'rooms.json')));
});

test('an invite that ended while its proof was saved is over, and nothing more is asked', async (t) => {
  const x = await endedProof(t);
  mock.timers.tick(31 * DAY);
  untouched(x, await x.join(x.url, 'guest'), 'expired', x.node.writes.length, 'expired');
});
