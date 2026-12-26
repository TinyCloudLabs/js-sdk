// An email proof is valid for ten minutes, and a join is judged at its own time. These tests move the clock, and the
// credentials carry real issue and expiry times that the offline check reads.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { parseInviteStub } from '../dist/mls/v2/bundle.js';
import { advance } from '../dist/mls/v2/room-mls.js';
import * as client from '../dist/mls/v2/room.js';
import { memoryNode, newDevice, openLink, seedOf, wallet } from './support-v2.mjs';
import { timedEmailIssuer } from './support/email-proof.mjs';
import { keptJoin, person, restart, settle, stopAfterPublishing, to, walletProof } from './support/rooms.mjs';

const EMAIL = 'qa.guest@example.test', MINUTE = 60_000;
test.beforeEach(() => mock.timers.enable({ apis: ['Date'], now: Date.now() }));
test.afterEach(() => mock.timers.reset());

/** A room with a one-person email invite; the guest's credentials come from `proof()`. */
async function setup() {
  const node = memoryNode(), owner = wallet(), issuer = timedEmailIssuer(), recipients = issuer.recipients;
  const a = await person(node, { owner, name: 'A', recipients }), g = await person(node, { name: 'G', recipients });
  const room = await a.rooms.createRoom('Team'), inv = await a.rooms.invite(room, to(EMAIL));
  const link = await openLink(node, inv.url);
  const proof = async (p = g) => issuer.proof(EMAIL, { inviteId: inv.inviteId, room, seed: p.key.seed });
  return { node, owner, issuer, a, g, room, inv, link, proof };
}
/** A guest whose join was published and not saved. */
async function cutShort() {
  const x = await setup();
  stopAfterPublishing(x.g); await x.g.open();
  await assert.rejects(x.g.rooms.join(x.link, { recipient: await x.proof() }), /disk full/);
  await settle(x.a);
  await restart(x.g);
  return x;
}
async function loseplace(p, room) {
  await p.rooms.close();
  const s = p.saved(); s.rooms[room].client.behind = true; p.vault.value = JSON.stringify(s);
  await p.open();
}
const joins = (node) => node.writes.filter((k) => k.includes('/commits/')).length;
async function talk(x) {
  await settle(x.a, x.g);
  await x.g.rooms.send(x.room, 'from the guest'); await x.a.rooms.send(x.room, 'from the owner');
  await settle(x.a, x.g);
  for (const p of [x.a, x.g]) assert.deepEqual(p.texts().slice(-2).sort(), ['from the guest', 'from the owner']);
  assert.equal(x.a.rooms.snapshot().rooms[0].members.length, 2);
}

test('an email join that was cut short is finished with the saved proof within its ten minutes', async () => {
  const x = await cutShort();
  mock.timers.tick(9 * MINUTE);
  const known = await x.g.rooms.savedInvite(parseInviteStub(x.inv.url));
  assert.deepEqual([known.state, known.recipient], ['joining', { kind: 'email', identifier: EMAIL, ready: true }]);
  await x.g.rooms.join(known.invite);
  await talk(x);
});

test('after ten minutes the saved proof is dropped, nothing is published, and a fresh one finishes the join', async () => {
  const x = await cutShort(), before = joins(x.node);
  mock.timers.tick(11 * MINUTE);
  assert.equal((await x.g.rooms.savedInvite(parseInviteStub(x.inv.url))).recipient.ready, false);
  for (let i = 0; i < 2; i++) await assert.rejects(x.g.rooms.join(x.link), (e) => e.code === 'needs-proof' && e.message === `The saved proof for ${EMAIL} has ended. Get a fresh one, then join again with your invite link.`);
  assert.equal(joins(x.node), before);
  assert.deepEqual(keptJoin(x.g.saved(), x.inv.inviteId).recipient, { kind: 'email', identifier: EMAIL });
  const { invite } = await x.g.rooms.savedInvite(parseInviteStub(x.inv.url));
  await x.g.rooms.join(invite, { recipient: await x.proof() });
  await talk(x);
});

test('members refuse a join that is made with an email proof older than ten minutes', async () => {
  const x = await setup(), dev = await newDevice(), recipient = await x.issuer.proof(EMAIL, { inviteId: x.inv.inviteId, room: x.room, seed: seedOf(dev) });
  const ok = await makeJoin(x, dev, recipient);
  mock.timers.tick(11 * MINUTE);
  await assert.rejects(client.joinByLink(x.node, dev, x.link, { recipient, recipients: x.issuer.recipients }), /credential has expired/);
  // One that is published all the same is not followed; the one made in time still is.
  const late = await makeJoin(x, dev, recipient);
  const state = x.a.saved().rooms[x.room].client.state, verify = { recipients: x.issuer.recipients };
  await assert.rejects(advance(state, late, verify), /credential has expired/);
  assert.equal((await advance(state, ok, verify)).epoch, ok.epoch);
});
/** The record of a join with this proof, made now. */
async function makeJoin(x, dev, recipient) {
  let record;
  const node = new Proxy(x.node, { get: (t, p) => p !== 'create' ? t[p] : async (k, v) => { record = JSON.parse(v); return 'created'; } });
  await client.joinByLink(node, dev, x.link, { recipient, recipients: { 'tinycloud.email-proof/v1': () => EMAIL } });
  return record;
}

test('a guest that lost its place comes back by itself while its email proof is valid', async () => {
  const x = await setup();
  await x.g.rooms.join(x.link, { recipient: await x.proof() });
  await settle(x.a, x.g);
  await loseplace(x.g, x.room);
  mock.timers.tick(9 * MINUTE);
  await x.g.rooms.refresh();
  assert.deepEqual(x.g.rooms.problems(), {});
  await talk(x);
});

test('a guest that lost its place after that is told to join again, does not retry the old proof, and comes back with a fresh one', async () => {
  const x = await setup();
  await x.g.rooms.join(x.link, { recipient: await x.proof() });
  await settle(x.a, x.g);
  await loseplace(x.g, x.room);
  mock.timers.tick(11 * MINUTE);
  const before = joins(x.node);
  for (let i = 0; i < 2; i++) {
    await x.g.rooms.refresh();
    assert.match(x.g.rooms.problems()[x.room], /has ended\. Get a fresh one, then join again with your invite link\./);
  }
  await assert.rejects(x.g.rooms.send(x.room, 'hi'), (e) => e.code === 'needs-proof');
  assert.equal(joins(x.node), before);
  assert.ok(!JSON.stringify(x.g.saved()).includes('"evidence"'), 'the credential is not kept');
  // The invite is used, its link is closed and its ticket has ended; the same device may still take its place again.
  await assert.rejects(openLink(x.node, x.inv.url), (e) => e.problem === 'inactive');
  const known = await x.g.rooms.savedInvite(parseInviteStub(x.inv.url));
  assert.equal(known.state, 'behind');
  assert.equal((await x.g.rooms.join(known.invite, { recipient: await x.proof() })).already, true);
  assert.deepEqual(x.g.rooms.problems(), {});
  await talk(x);
});

test('an email proof that ended is not kept with the room', async () => {
  const x = await setup();
  await x.g.rooms.join(x.link, { recipient: await x.proof() });
  assert.ok(x.g.saved().rooms[x.room].recipient.evidence.credential);
  mock.timers.tick(11 * MINUTE);
  await settle(x.a, x.g);
  assert.deepEqual(x.g.saved().rooms[x.room].recipient, { kind: 'email', identifier: EMAIL });
  await talk(x);
});

test('a wallet proof has no such end: a join that was cut short and a lost place are both finished much later', async () => {
  const x = await setup(), w = wallet(), inv = await x.a.rooms.invite(x.room, to(w.account)), link = await openLink(x.node, inv.url);
  stopAfterPublishing(x.g); await x.g.open();
  await assert.rejects(x.g.rooms.join(link, { recipient: await walletProof(w, inv.inviteId, x.room, x.g.key.did) }), /disk full/);
  await settle(x.a);
  await restart(x.g);
  mock.timers.tick(60 * MINUTE);
  const known = await x.g.rooms.savedInvite(parseInviteStub(inv.url));
  assert.equal(known.recipient.ready, true);
  await x.g.rooms.join(known.invite);
  await talk(x);
  await loseplace(x.g, x.room);
  mock.timers.tick(60 * MINUTE);
  await x.g.rooms.refresh();
  assert.deepEqual(x.g.rooms.problems(), {});
  await talk(x);
});

test('a room saved without a proof says what is missing, as before, and a proof given with the link brings the guest back', async () => {
  const x = await setup();
  await x.g.rooms.join(x.link, { recipient: await x.proof() });
  await settle(x.a, x.g);
  await loseplace(x.g, x.room);
  await x.g.rooms.close();
  const s = x.g.saved(); delete s.rooms[x.room].recipient; x.g.vault.value = JSON.stringify(s);
  await x.g.open();
  await x.g.rooms.refresh();
  assert.match(x.g.rooms.problems()[x.room], /needs an email proof/);
  await x.g.rooms.join(x.link, { recipient: await x.proof() });
  await talk(x);
});
