// The invite link, the sealed invite it opens, and what a guest is told when either is not usable.
import assert from 'node:assert/strict';
import { createDecipheriv, hkdfSync } from 'node:crypto';
import test from 'node:test';
import { ed25519 } from '@noble/curves/ed25519.js';
import { base64urlnopad } from '@scure/base';
import { DEFAULT_HOST } from '../dist/keys.js';
import * as client from '../dist/mls/v2/room.js';
import {
  INVITE_PROBLEM_MESSAGES, InviteLinkProblem, LinkVersionError, buildInviteLink, bundleOf, inviteBundleKey, inviteReadSession,
  nodeErrorCode, openInviteBundle, parseInviteStub, resolveInviteLink, sealInviteBundle, stubOf,
} from '../dist/mls/v2/bundle.js';
import { LINK_FORMAT, OLD_LINK_MESSAGE } from '../dist/mls/v2/index.js';
import * as publicApi from '../dist/mls/v2/index.js';
import { lastLink } from '../dist/mls/v2/capability.js';
import { inviteStatusKey, issueInvite } from '../dist/mls/v2/invite.js';
import { MANAGER, memoryNode, newDevice, openLink, wallet } from './support-v2.mjs';

const LABEL = 'xyz.tinycloud.courier/invite-bundle/v5';
const SOVEREIGN = 'https://node.sovereign.example';
const seedOf = (d) => base64urlnopad.decode(JSON.parse(d.secret).seed);
const is = (problem, message = INVITE_PROBLEM_MESSAGES[problem]) => (e) => {
  assert.ok(e instanceof InviteLinkProblem, `${e?.name}: ${e?.message}`);
  assert.deepEqual([e.problem, e.message], [problem, message]);
  return true;
};

/** An invite as `issueInvite` makes it, with its stub, the opened form and the sealed text. */
async function made({ w = wallet(), device, proof, room = 'ch_launch', host = DEFAULT_HOST, mode = 'anyone', recipient, ...rest } = {}) {
  device ??= await newDevice();
  proof ??= await w.delegate(device.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const { link, ticket, policy } = await issueInvite({ seed: seedOf(device), proof, account: w.account, room, spaceId: w.space, host, metaKey: crypto.getRandomValues(new Uint8Array(32)), mode, ...(recipient ? { recipient } : {}), ...rest });
  const stub = stubOf(link), bundle = bundleOf(link);
  return { w, device, proof, link, ticket, policy, stub, bundle, url: buildInviteLink(link), sealed: await sealInviteBundle(stub, bundle) };
}
/** A node with one room and one invite, the way a manager leaves it. */
async function onNode(opts = {}) {
  const node = memoryNode(), w = wallet(), device = await newDevice();
  const proof = await w.delegate(device.id, [{ path: 'rooms/', abilities: MANAGER }]);
  const owner = await client.createRoom(node, device, { account: w.account, room: 'ch_launch', proof, name: 'Launch' });
  const inv = await client.invite(node, owner, device, { spaceId: w.space, host: DEFAULT_HOST, mode: 'anyone', ...opts });
  return { node, w, device, proof, owner, inv };
}
const accessTo = (get) => () => ({ kv: { get } });
const answer = (code, status, message = '') => accessTo(async () => ({ ok: false, error: { code, message, meta: { status } } }));

// ---------- the link ----------
test('an invite link holds five short values and stays within 220 characters on the default node', async () => {
  for (const [chainId, host, length] of [[1, DEFAULT_HOST, 206], [11155111, DEFAULT_HOST, 213], [1, 'https://' + 'n'.repeat(18), undefined]]) {
    const { url, link } = await made({ w: wallet(chainId), host });
    assert.match(url, /^https:\/\/courier\.tinycloud\.xyz\/join\?format=5&courier=0\.18\.0&cli=1\.30\.0#k=[\w-]{43}&t=[\w-]{43}&a=\d+\.[\w-]{27}&x=\d{10}(&h=|$)/);
    if (length) { assert.equal(url.length, length); assert.ok(url.length <= 220); }
    const stub = parseInviteStub(url);
    assert.deepEqual({ account: stub.account, host: stub.host, ticketCid: stub.ticketCid }, { account: link.account, host, ticketCid: (await lastLink(link.inviteTicket)).cid });
    assert.deepEqual([...stub.inviteKey], [...link.inviteKey]);
  }
});

test('an invite for one person says that it works once, and a node of its own adds one value', async () => {
  const person = await made({ mode: 'for', recipient: { kind: 'email', value: 'someone@example.com' } });
  assert.equal(person.url.length, 210);
  assert.match(person.url, /&o=1$/);
  assert.ok(!person.url.includes('example.com'));
  // The longest name a hosted node of one's own has: 26 characters.
  const host = 'https://a.nodes.example.io';
  assert.equal(host.length, 26);
  const own = await made({ host });
  assert.equal(own.url.length, 241);
  assert.equal(parseInviteStub(own.url).host, host);
});

test('reading a link is separate from fetching it, and a link that is not whole says so', async () => {
  const { url } = await made();
  const [front, fragment] = url.split('#');
  const q = new URLSearchParams(fragment);
  const change = (fn) => { const n = new URLSearchParams(q); fn(n); return `${front}#${n}`; };
  for (const [what, broken] of [
    ['no key', change((n) => n.delete('k'))], ['no ticket', change((n) => n.delete('t'))], ['no account', change((n) => n.delete('a'))],
    ['a cut key', change((n) => n.set('k', n.get('k').slice(0, 20)))], ['a cut ticket', change((n) => n.set('t', n.get('t').slice(0, -2)))],
    ['a cut account', change((n) => n.set('a', n.get('a').slice(0, -3)))], ['an account without a chain', change((n) => n.set('a', n.get('a').slice(2)))],
    ['a node that is not https', change((n) => n.set('h', 'http://node.example'))], ['a node that is not an address', change((n) => n.set('h', 'node'))], ['an empty node', change((n) => n.set('h', ''))],
    ['no end', change((n) => n.delete('x'))], ['a cut end', change((n) => n.set('x', '17'))], ['an unknown use', change((n) => n.set('o', '2'))],
    ['nothing after the #', `${front}#`], ['no #', front],
  ]) assert.throws(() => parseInviteStub(broken), is('damaged'), what);
  assert.throws(() => parseInviteStub('hello'), /not an invitation link/);
  assert.throws(() => parseInviteStub(`https://courier.tinycloud.xyz/join?format=4&courier=0.17.1&cli=1.29.4#k=x`), (e) => e instanceof LinkVersionError && e.message === OLD_LINK_MESSAGE);
  assert.equal(parseInviteStub(`  ${url}\n`).inviteId, parseInviteStub(url).inviteId);
  for (const name of ['parseInviteStub', 'resolveInviteLink', 'InviteLinkProblem', 'INVITE_PROBLEM_MESSAGES', 'inviteProblem']) assert.ok(name in publicApi, name);
  assert.equal(LINK_FORMAT.format, 5);
});

test('the messages are plain sentences', () => {
  for (const m of Object.values(INVITE_PROBLEM_MESSAGES)) assert.ok(!/[\u2014{}]|\b[45]\d\d\b|bundle|ticket|delegation/.test(m), m);
});

// ---------- the sealed invite ----------
test('a sealed invite opens to the same invite, and its form is fixed', async () => {
  const { stub, bundle, sealed, link } = await made();
  assert.deepEqual(await openInviteBundle(stub, sealed), link);
  const envelope = JSON.parse(sealed);
  assert.deepEqual(Object.keys(envelope).sort(), ['ct', 'iv', 'v']);
  assert.equal(envelope.v, 5);
  // The same steps with another implementation of the algorithms.
  const key = Buffer.from(hkdfSync('sha256', stub.inviteKey, Buffer.from(stub.inviteId), Buffer.from(LABEL), 32));
  const iv = Buffer.from(envelope.iv, 'base64url'), ct = Buffer.from(envelope.ct, 'base64url');
  assert.equal(iv.length, 12);
  const open = createDecipheriv('aes-256-gcm', key, iv);
  open.setAAD(Buffer.from([LABEL, stub.inviteId, stub.account, stub.host, stub.ticketCid, String(stub.expiresAt), 'reusable'].join('\n')));
  open.setAuthTag(ct.subarray(-16));
  const plain = JSON.parse(Buffer.concat([open.update(ct.subarray(0, -16)), open.final()]).toString());
  assert.deepEqual(plain, bundle);
  assert.deepEqual(Object.keys(plain).sort(), ['account', 'host', 'inviteId', 'metaKey', 'room', 'spaceId', 'ticket', 'v']);
  assert.deepEqual(Object.keys(plain.ticket).sort(), ['hops', 'root']);
  assert.notEqual(JSON.parse(await sealInviteBundle(stub, bundle)).iv, envelope.iv, 'a new nonce every time');
});

test('a sealed invite opens only with its own link', async () => {
  const a = await made(), b = await made();
  const opens = (stub, sealed) => openInviteBundle(stub, sealed);
  const env = JSON.parse(a.sealed);
  const flip = (s) => { const x = Buffer.from(s, 'base64url'); x[0] ^= 1; return x.toString('base64url'); };
  for (const [what, stub, sealed] of [
    ['another account', { ...a.stub, account: b.stub.account }, a.sealed],
    ['another node', { ...a.stub, host: SOVEREIGN }, a.sealed],
    ['another ticket', { ...a.stub, ticketCid: b.stub.ticketCid }, a.sealed],
    ['another key', { ...a.stub, inviteKey: b.stub.inviteKey }, a.sealed],
    ['another end', { ...a.stub, expiresAt: a.stub.expiresAt + 1000 }, a.sealed],
    ['another use', { ...a.stub, oneTime: true }, a.sealed],
    ['another invite id', { ...a.stub, inviteId: b.stub.inviteId }, a.sealed],
    ['a changed byte', a.stub, JSON.stringify({ ...env, ct: flip(env.ct) })],
    ['a changed nonce', a.stub, JSON.stringify({ ...env, iv: flip(env.iv) })],
    ['another invite in its place', a.stub, b.sealed],
    ['another envelope version', a.stub, JSON.stringify({ ...env, v: 4 })],
    ['a short nonce', a.stub, JSON.stringify({ ...env, iv: env.iv.slice(0, 8) })],
    ['not JSON', a.stub, 'hello'], ['null', a.stub, 'null'], ['an empty value', a.stub, ''],
  ]) await assert.rejects(opens(stub, sealed), is('damaged'), what);
});

// Each of these is sealed correctly for the link, and one thing in it does not belong to the link.
const sealedWith = async (a, over) => sealInviteBundle(a.stub, { ...a.bundle, ...over });
test('check 1: the sealed invite is this format', async () => {
  const a = await made();
  await assert.rejects(openInviteBundle(a.stub, await sealedWith(a, { v: 4 })), is('damaged'));
});
test('check 1: the sealed invite names the link\'s invite', async () => {
  const a = await made(), b = await made();
  await assert.rejects(openInviteBundle(a.stub, await sealedWith(a, { inviteId: b.stub.inviteId })), is('damaged'));
});
test('check 2: the sealed invite names the link\'s account', async () => {
  const a = await made();
  await assert.rejects(openInviteBundle(a.stub, await sealedWith(a, { account: wallet().account })), is('damaged'));
});
test('check 3: the sealed invite names the link\'s node', async () => {
  const a = await made();
  await assert.rejects(openInviteBundle(a.stub, await sealedWith(a, { host: SOVEREIGN })), is('damaged'));
});
test('check 4: the space is the account\'s own', async () => {
  const a = await made();
  await assert.rejects(openInviteBundle(a.stub, await sealedWith(a, { spaceId: wallet().space })), is('damaged'));
  await assert.rejects(openInviteBundle(a.stub, await sealedWith(a, { spaceId: a.bundle.spaceId.replace(/agents$/, 'default') })), is('damaged'));
});
test('check 5: the ticket is the one the link names', async () => {
  // Another valid ticket to the same invite key for the same room.
  const a = await made();
  const { delegate } = await import('../dist/mls/v2/capability.js');
  const other = await delegate(a.proof, { seed: seedOf(a.device), audience: (await lastLink(a.ticket)).audience, account: a.w.account, grants: [{ path: 'rooms/ch_launch', abilities: ['room.join'] }], expiresAt: Date.now() + 3_600_000 });
  await assert.rejects(openInviteBundle(a.stub, await sealedWith(a, { ticket: other })), is('damaged'));
});
test('check 5: the ticket is delegated to the link\'s key', async () => {
  const a = await made(), b = await made({ w: a.w, device: a.device, proof: a.proof });
  const stub = { ...a.stub, ticketCid: b.stub.ticketCid };
  await assert.rejects(openInviteBundle(stub, await sealInviteBundle(stub, { ...a.bundle, ticket: b.bundle.ticket })), is('damaged'));
});
test('check 6: the ticket is for the room the invite names', async () => {
  const a = await made();
  await assert.rejects(openInviteBundle(a.stub, await sealedWith(a, { room: 'ch_other' })), is('damaged'));
});
test('check 6: the ticket\'s chain starts at the link\'s account', async () => {
  // Everything names account `mine`; the approval behind the ticket is another wallet's.
  const mine = wallet(), a = await made();
  const link = { ...a.link, account: mine.account, spaceId: mine.space };
  const stub = stubOf(link);
  await assert.rejects(openInviteBundle(stub, await sealInviteBundle(stub, bundleOf(link))), is('damaged'));
});
for (const [what, change] of [
  ['room', (l) => ({ ...l, room: 'ch_other' })],
  ['space', (l, x) => ({ ...l, spaceId: x.w.space.toLowerCase() })],
  ['approval', (l, x) => ({ ...l, inviteTicket: { root: x.root2, hops: l.inviteTicket.hops } })],
]) test(`check 7: the policy on the node and the sealed invite name the same ${what}`, async () => {
  const x = await onNode();
  x.root2 = (await x.w.delegate(x.device.id, [{ path: 'rooms/', abilities: MANAGER }], { expiresAt: Date.now() + 6 * 86_400_000 })).root;
  const link = await openLink(x.node, x.inv.url);
  await assert.rejects(client.joinByLink(x.node, await newDevice(), change(link, x)), is('damaged'));
  await client.joinByLink(x.node, await newDevice(), link);
});

// ---------- the read ----------
test('opening a link is one read of its own invite, and gives what joining needs', async () => {
  const { node, inv } = await onNode();
  assert.deepEqual(await openLink(node, inv.url), inv.link);
  assert.deepEqual(node.reads, [[inviteBundleKey(inv.inviteId), 200]]);
  assert.deepEqual(await resolveInviteLink(parseInviteStub(inv.url), { access: node.access }), inv.link, 'the parsed link works too');
});

test('the read names the ticket by its id and is signed by the link\'s key alone', async () => {
  const { inv, w } = await onNode();
  const now = Date.now(), stub = parseInviteStub(inv.url), s = inviteReadSession(stub, now);
  assert.equal(s.delegationCid, stub.ticketCid);
  assert.equal(s.spaceId, w.space.toLowerCase());
  assert.deepEqual(JSON.parse(s.sessionKey), s.jwk);
  assert.deepEqual([...base64urlnopad.decode(s.jwk.x)], [...ed25519.getPublicKey(stub.inviteKey)]);
  // The stand-in header is well formed, grants nothing, and is not the ticket.
  const body = JSON.parse(Buffer.from(s.delegationHeader.Authorization.split('.')[1], 'base64url').toString());
  assert.deepEqual([body.att, body.prf, body.iss.split('#')[0], body.aud], [{}, [], s.verificationMethod.split('#')[0], s.verificationMethod.split('#')[0]]);
  assert.ok(body.exp <= now / 1000 + 121);
  assert.ok(!JSON.stringify(s).includes(inv.link.inviteTicket.hops[0]));
});

test('an invite that is gone says whether it was turned off', async () => {
  const { node, inv } = await onNode();
  node.store.delete(inviteBundleKey(inv.inviteId));
  await assert.rejects(openLink(node, inv.url), is('inactive'));
  assert.deepEqual(node.reads.map(([k]) => k), [inviteBundleKey(inv.inviteId), inviteStatusKey(inv.inviteId)]);
  node.raw(inviteStatusKey(inv.inviteId), JSON.stringify({ v: 1, status: 'off', at: Date.now() }));
  await assert.rejects(openLink(node, inv.url), is('off'));
  node.raw(inviteStatusKey(inv.inviteId), 'not json');
  await assert.rejects(openLink(node, inv.url), is('inactive'));
});

test('a ticket that ended or was revoked is an invite that is no longer available', async () => {
  const revoked = await onNode();
  revoked.node.revoked.add(parseInviteStub(revoked.inv.url).ticketCid);
  await assert.rejects(openLink(revoked.node, revoked.inv.url), is('inactive'));
  const ended = await onNode();
  ended.node.known.set(parseInviteStub(ended.inv.url).ticketCid, Date.now() - 1);
  await assert.rejects(openLink(ended.node, ended.inv.url), is('inactive'));
});

test('the node\'s own error code is read from its answer, whatever status the SDK passes on', async () => {
  const cid = 'bafyr4iexample';
  const body = (code) => `Failed to get key "k": 401 - {"code":"${code}","error":"delegation-revoked: ${cid}"}`;
  assert.equal(nodeErrorCode(body('delegation_revoked')), 'delegation_revoked');
  for (const none of [undefined, '', 'delegation-revoked: x', 'Unauthorized Action: {x}', '{"code":7}']) assert.equal(nodeErrorCode(none), undefined);
  const { inv } = await onNode();
  const read = (access) => resolveInviteLink(inv.url, { access });
  // No status at all: the code decides.
  await assert.rejects(read(answer('NETWORK_ERROR', undefined, body('delegation_revoked'))), is('inactive'));
  await assert.rejects(read(answer('NETWORK_ERROR', undefined, body('delegation-revoked'))), is('unreachable'));
  await assert.rejects(read(answer('AUTH_UNAUTHORIZED', 401, 'Unauthorized Action: x')), is('inactive'));
  await assert.rejects(read(answer('AUTH_UNAUTHORIZED', 403)), is('inactive'));
});

test('a node that does not answer is unreachable, not the end of the invite', async () => {
  const { inv, node } = await onNode();
  const read = (access) => resolveInviteLink(inv.url, { access });
  for (const status of [500, 502, 503, 429]) await assert.rejects(read(answer('NETWORK_ERROR', status)), is('unreachable'), String(status));
  await assert.rejects(read(accessTo(async () => { throw new TypeError('fetch failed'); })), is('unreachable'));
  await assert.rejects(read(() => { throw new Error('no module'); }), is('unreachable'));
  // The invite is gone and its status cannot be read.
  await assert.rejects(read(accessTo(async (key) => key.endsWith('/status') ? { ok: false, error: { code: 'NETWORK_ERROR', meta: { status: 503 } } } : { ok: false, error: { code: 'KV_NOT_FOUND' } })), is('unreachable'));
  await assert.rejects(read(answer('KV_RESPONSE_TOO_LARGE', 413)), is('damaged'));
  node.raw(inviteBundleKey(inv.inviteId), '{"v":5}');
  await assert.rejects(openLink(node, inv.url), is('damaged'));
});
