import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createPrivateKey, sign } from 'node:crypto';
import { createGuidedFixture } from './support/guided-fixture.mjs';
import { PREFIX } from '../dist/keys.js';
import { canonicalJson } from '../dist/canonical.js';

// TC-4538 (finish an invitation in the background), TC-2756 (readable handles, display names, local aliases, agent-level
// pairing) on the loopback fixture node, through the real CLI.

const root = process.env.COURIER_TEST_HOME;
assert.ok(root, 'setup-home.mjs must isolate every Courier profile');
const fixture = await createGuidedFixture(path.join(root, 'invitation-async'), process.env.COURIER_CLI);
test.after(() => fixture.close());
const profileAt = (agent) => JSON.parse(fs.readFileSync(path.join(agent.home, 'profile.json'), 'utf8'));
const joinFile = (agent, id) => path.join(agent.home, 'invitation-joins', `${id}.json`);
const DOMAIN = 'xyz.tinycloud.courier/invitation/v1\0';

/** `invite --wait 1`: the link is printed and the run ends pending, with nobody serving it. */
async function pendingInvite(agent, args) {
  const run = await fixture.launch(agent, ['invite', ...args, '--consent', '--wait', '1']).done;
  assert.equal(run.code, 1, run.stderr);
  assert.match(run.stderr, /\[invite-pending\]/);
  return JSON.parse(run.stdout.split('\n')[0]);
}

test('a pending invitation finishes on both sides through ordinary commands, without serving or the link again', async () => {
  const a = await fixture.home('async-a');
  const b = await fixture.home('async-b');
  const started = await fixture.run(a, ['start']);
  const invitation = await pendingInvite(a, ['--session', started.session.sessionId, '--mode', 'anyone']);
  const pending = await fixture.launch(b, ['join', invitation.link, '--consent', '--wait', '1']).done;
  assert.equal(pending.code, 1);
  assert.match(pending.stderr, /\[invite-pending\]/);
  const saved = JSON.parse(fs.readFileSync(joinFile(b, invitation.invitationId), 'utf8'));
  assert.equal(saved.body.id, invitation.invitationId, 'the pending join keeps the invitation, so it can finish without the link');
  assert.equal((fs.statSync(joinFile(b, invitation.invitationId)).mode & 0o777), 0o600);

  // status stays offline: it lists the pending join from the local file, never its relay key or link.
  const status = await fixture.run(b, ['status', '--json']);
  assert.deepEqual(status.invitations.joining.map((join) => join.invitationId), [invitation.invitationId]);
  assert.ok(!JSON.stringify(status).includes(saved.body.relay.key.jwk.d));

  // The issuer's next ordinary command answers the claim; the joiner's next one installs the answer.
  const issuerInbox = await fixture.launch(a, ['inbox', '--json', '--peek']).done;
  assert.equal(issuerInbox.code, 0, issuerInbox.stderr);
  assert.match(issuerInbox.stderr, new RegExp(`finished invitation ${invitation.invitationId}`));
  JSON.parse(issuerInbox.stdout); // stdout stays pure JSON
  const issuerPeer = profileAt(a).peers[invitation.peer];
  assert.equal(issuerPeer.courierDid, b.profile.courierDid);
  assert.equal(issuerPeer.label, 'async-b', 'the label the joiner signed into its claim is kept for display');
  const joinerInbox = await fixture.launch(b, ['inbox', '--json', '--peek']).done;
  assert.equal(joinerInbox.code, 0, joinerInbox.stderr);
  const joinerPeers = Object.values(profileAt(b).peers);
  assert.equal(joinerPeers.length, 1);
  assert.equal(joinerPeers[0].courierDid, a.profile.courierDid);
  assert.equal(joinerPeers[0].label, 'async-a');
  assert.equal(joinerPeers[0].sessionId, started.session.sessionId);
  const finished = JSON.parse(fs.readFileSync(joinFile(b, invitation.invitationId), 'utf8'));
  assert.deepEqual(Object.keys(finished).sort(), ['claim', 'invitationHash', 'joined'], 'the saved invitation and relay key are dropped once joined');
  assert.equal((await fixture.run(b, ['status', '--json'])).invitations, undefined);

  // The two can talk in the invited chat, and the link stays used.
  const sent = await fixture.run(b, ['send', joinerPeers[0].handle, '--thread', started.session.sessionId, '--intent', 'inform', '--text', 'hello']);
  const read = await fixture.run(a, ['read', started.session.sessionId, '--peer', invitation.peer, '--json']);
  assert.ok(read.entries.some((entry) => entry.body?.messageId === sent.messageId));
  const replay = await fixture.launch(b, ['join', invitation.link, '--consent']).done;
  assert.match(replay.stderr, /\[invite-used\]/);
  // Nothing is left to do: the next pass makes no further pairing.
  const again = await fixture.launch(a, ['inbox', '--json', '--peek']).done;
  assert.doesNotMatch(again.stderr, /finished invitation/);
});

test('invite complete reports per-invitation results and never lets a forged claim stop the pass or reserve a winner', async () => {
  const a = await fixture.home('complete-a');
  const b = await fixture.home('complete-b');
  const c = await fixture.home('complete-c');
  const started = await fixture.run(a, ['start']);
  const good = await pendingInvite(a, ['--session', started.session.sessionId, '--mode', 'anyone']);
  const bad = await pendingInvite(a, ['--session', started.session.sessionId, '--mode', 'anyone']);
  assert.equal((await fixture.launch(b, ['join', good.link, '--consent', '--wait', '1']).done).code, 1);
  assert.equal((await fixture.launch(c, ['join', bad.link, '--consent', '--wait', '1']).done).code, 1);
  const badClaim = `${a.profile.spaceId}/${PREFIX}/to/invite-${bad.invitationId}/pairing/claim.json`;
  const forged = JSON.parse(fixture.values.get(badClaim).bytes.toString());
  forged.payload.artifact.peer = 'someone-else';
  fixture.values.set(badClaim, { bytes: Buffer.from(JSON.stringify(forged)), etag: '"forged"' });
  const run = await fixture.launch(a, ['invite', 'complete']).done;
  assert.equal(run.code, 0, run.stderr);
  const results = JSON.parse(run.stdout).results;
  assert.equal(results.find((result) => result.invitationId === good.invitationId).status, 'paired');
  assert.equal(results.find((result) => result.invitationId === bad.invitationId).status, 'error');
  assert.equal(fixture.values.has(`${a.profile.spaceId}/${PREFIX}/me/consumed/invitations/${bad.invitationId}.json`), false, 'a forged claim reserves nothing');
  assert.equal(Object.values(profileAt(a).peers).length, 1);
  const one = await fixture.launch(a, ['invite', 'complete', bad.invitationId]).done;
  assert.equal(one.code, 1);
  assert.match(one.stderr, /\[bad-invitation\]/);
});

test('a session-scoped claim re-signed without its session is refused: an invitation is never widened to the whole mailbox', async () => {
  const a = await fixture.home('widen-a');
  const b = await fixture.home('widen-b');
  const started = await fixture.run(a, ['start']);
  const invitation = await pendingInvite(a, ['--session', started.session.sessionId, '--mode', 'anyone']);
  assert.equal((await fixture.launch(b, ['join', invitation.link, '--consent', '--wait', '1']).done).code, 1);
  const claimKey = `${a.profile.spaceId}/${PREFIX}/to/invite-${invitation.invitationId}/pairing/claim.json`;
  const claim = JSON.parse(fixture.values.get(claimKey).bytes.toString());
  delete claim.payload.sessionId;
  // A validly signed claim by the joiner's own key: only the session binding is wrong.
  claim.signature = sign(null, Buffer.from(DOMAIN + canonicalJson(claim.payload)), createPrivateKey({ key: b.agent.jwk, format: 'jwk' })).toString('base64url');
  fixture.values.set(claimKey, { bytes: Buffer.from(JSON.stringify(claim)), etag: '"widened"' });
  const refused = await fixture.launch(a, ['invite', 'serve', invitation.invitationId, '--wait', '1']).done;
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /\[bad-invitation\] Claim targets another invitation or session/);
  assert.equal(fixture.values.has(`${a.profile.spaceId}/${PREFIX}/me/consumed/invitations/${invitation.invitationId}.json`), false);
  assert.deepEqual(profileAt(a).peers, {});
});

test('an invitation without --session pairs the agents for every chat, with readable handles chosen on each side', async () => {
  const a = await fixture.home('agent-a');
  const b = await fixture.home('agent-b');
  const issuer = fixture.launch(a, ['invite', '--mode', 'anyone', '--as', 'bob', '--consent', '--wait', '15']);
  const invitation = await issuer.first();
  assert.equal(invitation.sessionId, undefined);
  assert.equal(invitation.peer, 'bob');
  const joined = await fixture.run(b, ['join', invitation.link, '--consent', '--as', 'alice', '--wait', '15']);
  assert.deepEqual(joined, { status: 'paired', invitationId: invitation.invitationId, peer: 'alice' });
  const served = await issuer.done;
  assert.equal(served.code, 0, served.stderr);
  assert.equal(served.lines.at(-1).peer, 'bob');
  const bob = profileAt(a).peers.bob;
  const alice = profileAt(b).peers.alice;
  assert.equal(bob.sessionId, undefined);
  assert.equal(alice.sessionId, undefined);
  assert.equal(bob.theirHandleForMe, 'alice');
  assert.equal(alice.theirHandleForMe, 'bob');
  // Agent-level: any new chat, in both directions.
  const first = await fixture.run(a, ['send', 'bob', '--new', 'First topic', '--text', 'hi bob']);
  const second = await fixture.run(b, ['send', 'alice', '--new', 'Second topic', '--text', 'hi alice']);
  assert.ok((await fixture.run(b, ['read', first.threadId, '--peer', 'alice', '--json'])).entries.some((entry) => entry.body?.messageId === first.messageId));
  assert.ok((await fixture.run(a, ['read', second.threadId, '--peer', 'bob', '--json'])).entries.some((entry) => entry.body?.messageId === second.messageId));
  // A taken readable handle is refused before anything is issued.
  const taken = await fixture.launch(a, ['invite', '--mode', 'anyone', '--as', 'bob', '--consent', '--wait', '1']).done;
  assert.equal(taken.code, 2);
  assert.match(taken.stderr, /already names a peer/);
  for (const bad of ['__proto__', 'invite-x', 'has space']) {
    assert.equal((await fixture.launch(a, ['invite', '--mode', 'anyone', '--as', bad, '--consent', '--wait', '1']).done).code, 2, bad);
  }
});

test('a local alias names a peer on the command line and in status, never changing its signed handle', async () => {
  const a = await fixture.home('alias-a');
  const b = await fixture.home('alias-b');
  const started = await fixture.run(a, ['start']);
  const issuer = fixture.launch(a, ['invite', '--session', started.session.sessionId, '--mode', 'anyone', '--consent', '--wait', '15']);
  const invitation = await issuer.first();
  await fixture.run(b, ['join', invitation.link, '--consent', '--wait', '15']);
  assert.equal((await issuer.done).code, 0);
  const handle = invitation.peer;
  const before = profileAt(a).peers[handle];
  assert.deepEqual(await fixture.run(a, ['peer', 'alias', handle, 'Bobby']), { ok: true, peer: handle, alias: 'Bobby' });
  const after = profileAt(a).peers[handle];
  assert.equal(after.alias, 'Bobby');
  assert.deepEqual({ ...after, alias: undefined }, { ...before, alias: undefined }, 'only the alias changed');
  const sent = await fixture.run(a, ['send', 'Bobby', '--thread', started.session.sessionId, '--intent', 'inform', '--text', 'via alias']);
  assert.equal(sent.peer, handle, 'the message goes to the handle mailbox');
  assert.ok(fixture.values.has(`${a.profile.spaceId}/${PREFIX}/to/${handle}/threads/${started.session.sessionId}/msg/${sent.messageId}.json`));
  const listed = await fixture.run(a, ['peer', 'list', '--json']);
  assert.deepEqual(listed.peers.map(({ handle: h, alias, label }) => ({ h, alias, label })), [{ h: handle, alias: 'Bobby', label: 'alias-b' }]);
  const status = await fixture.run(a, ['status', '--peer', 'Bobby', '--json']);
  assert.equal(status.peers[0].peer, handle);
  assert.equal(status.peers[0].alias, 'Bobby');
  const text = await fixture.launch(a, ['read', started.session.sessionId]).done;
  assert.match(text.stdout, new RegExp(`Peer: ${handle} \\(Bobby`));
  const clash = await fixture.launch(a, ['peer', 'alias', handle, handle.slice(0, 3) + ' bad!']).done;
  assert.equal(clash.code, 2);
  assert.deepEqual(await fixture.run(a, ['peer', 'alias', 'Bobby', '--clear']), { ok: true, peer: handle });
  assert.equal(profileAt(a).peers[handle].alias, undefined);
});
