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

test('a failed answer publish does not mark an issued invitation paired, retries cleanly, and still refuses re-pairing if removed', async () => {
  const a = await fixture.home('pubfail-a');
  const b = await fixture.home('pubfail-b');
  const started = await fixture.run(a, ['start']);
  const invitation = await pendingInvite(a, ['--session', started.session.sessionId, '--mode', 'anyone', '--as', 'bob']);
  assert.equal((await fixture.launch(b, ['join', invitation.link, '--consent', '--wait', '1']).done).code, 1);

  const answerKey = `${PREFIX}/to/invite-${invitation.invitationId}/pairing/answer.json`;
  fixture.controls.failOncePutKey = answerKey;
  const firstPass = await fixture.launch(a, ['inbox', '--json', '--peek']).done;
  assert.equal(firstPass.code, 0, firstPass.stderr);
  assert.match(firstPass.stderr, /warning: invitation/);
  assert.equal(fixture.values.has(`${a.profile.spaceId}/${answerKey}`), false);
  const midIssued = JSON.parse(fs.readFileSync(path.join(a.home, 'invitation-issued', `${invitation.invitationId}.json`), 'utf8'));
  assert.equal(midIssued.installed, true);
  assert.equal(midIssued.done, undefined);

  // Subsequent command retries answer publish cleanly and unblocks the joiner.
  const secondPass = await fixture.launch(a, ['inbox', '--json', '--peek']).done;
  assert.equal(secondPass.code, 0, secondPass.stderr);
  assert.match(secondPass.stderr, new RegExp(`finished invitation ${invitation.invitationId}`));
  const doneIssued = JSON.parse(fs.readFileSync(path.join(a.home, 'invitation-issued', `${invitation.invitationId}.json`), 'utf8'));
  assert.equal(doneIssued.done, 'paired');
  const joinerPass = await fixture.launch(b, ['inbox', '--json', '--peek']).done;
  assert.equal(joinerPass.code, 0, joinerPass.stderr);
  assert.match(joinerPass.stderr, new RegExp(`finished invitation ${invitation.invitationId}`));

  // If the peer is removed after installPeer succeeded before done:'paired' was written, re-pairing stays refused.
  const rev = await fixture.home('pubfail-rev-a');
  const revJoiner = await fixture.home('pubfail-rev-b');
  const inv2 = await pendingInvite(rev, ['--mode', 'anyone', '--as', 'bob']);
  assert.equal((await fixture.launch(revJoiner, ['join', inv2.link, '--consent', '--wait', '1']).done).code, 1);
  fixture.controls.failOncePutKey = `${PREFIX}/to/invite-${inv2.invitationId}/pairing/answer.json`;
  await fixture.launch(rev, ['inbox', '--json', '--peek']).done;
  const revProf = profileAt(rev);
  delete revProf.peers.bob;
  fs.writeFileSync(path.join(rev.home, 'profile.json'), JSON.stringify(revProf), { mode: 0o600 });
  const blocked = await fixture.launch(rev, ['invite', 'complete', inv2.invitationId]).done;
  assert.equal(blocked.code, 1);
  assert.match(blocked.stderr, /\[invite-used\]/);
  assert.deepEqual(profileAt(rev).peers, {});
});

test('a lost join claim, rotated key, or corrupt join state scrubs relay keys, avoids repeat network calls, and never leaks secrets', async () => {
  const a = await fixture.home('lost-a');
  const b = await fixture.home('lost-b');
  const c = await fixture.home('lost-c');
  const inv = await pendingInvite(a, ['--mode', 'anyone']);
  assert.equal((await fixture.launch(b, ['join', inv.link, '--consent', '--wait', '1']).done).code, 1);
  // Overwrite the relay claim so b's claim loses the race to another recipient.
  const claimKey = `${a.profile.spaceId}/${PREFIX}/to/invite-${inv.invitationId}/pairing/claim.json`;
  fixture.values.set(claimKey, { bytes: Buffer.from(JSON.stringify({ payload: { other: true }, signature: 'other' })), etag: '"winner-c"' });
  const complete = await fixture.run(b, ['invite', 'complete']);
  assert.equal(complete.results.find((r) => r.invitationId === inv.invitationId).status, 'skipped');
  const scrubbed = JSON.parse(fs.readFileSync(joinFile(b, inv.invitationId), 'utf8'));
  assert.equal(scrubbed.used, true);
  assert.equal(scrubbed.body, undefined);
  assert.equal((await fixture.run(b, ['status', '--json'])).invitations, undefined);

  // Subsequent ordinary commands make no relay requests for the lost invitation.
  const beforeReqs = fixture.requests.length;
  await fixture.run(b, ['inbox', '--json', '--peek']);
  const relayCalls = fixture.requests.slice(beforeReqs).filter((r) => JSON.stringify(r).includes(`invite-${inv.invitationId}`));
  assert.equal(relayCalls.length, 0);
  const rejoin = await fixture.launch(b, ['join', inv.link, '--consent']).done;
  assert.equal(rejoin.code, 1);
  assert.match(rejoin.stderr, /\[invite-used\]/);

  // When another recipient already won and the issuer published answer.json, `answerOnce` scrubs `body` immediately too.
  const winA = await fixture.home('won-a');
  const winB = await fixture.home('won-b');
  const winC = await fixture.home('won-c');
  const winInv = await pendingInvite(winA, ['--mode', 'anyone']);
  assert.equal((await fixture.launch(winB, ['join', winInv.link, '--consent', '--wait', '1']).done).code, 1);
  fixture.values.delete(`${winA.profile.spaceId}/${PREFIX}/to/invite-${winInv.invitationId}/pairing/claim.json`);
  const issuerWin = fixture.launch(winA, ['invite', 'serve', winInv.invitationId, '--wait', '15']);
  await fixture.run(winC, ['join', winInv.link, '--consent', '--wait', '15']);
  assert.equal((await issuerWin.done).code, 0);
  const bCompleteAfterAnswer = await fixture.run(winB, ['invite', 'complete']);
  assert.equal(bCompleteAfterAnswer.results.find((r) => r.invitationId === winInv.invitationId).status, 'skipped');
  const bScrubbedAfterAnswer = JSON.parse(fs.readFileSync(joinFile(winB, winInv.invitationId), 'utf8'));
  assert.equal(bScrubbedAfterAnswer.used, true);
  assert.equal(bScrubbedAfterAnswer.body, undefined);

  // Stale key detection during `join` immediately scrubs `body`, and corrupt join files do not leak file bytes.
  const inv2 = await pendingInvite(a, ['--mode', 'anyone']);
  assert.equal((await fixture.launch(c, ['join', inv2.link, '--consent', '--wait', '1']).done).code, 1);
  const rotated = await fixture.home('lost-c-rotated');
  for (const name of ['key.json', 'grant.json', 'profile.json']) {
    fs.copyFileSync(path.join(rotated.home, name), path.join(c.home, name));
  }
  const staleJoin = await fixture.launch(c, ['join', inv2.link, '--consent']).done;
  assert.equal(staleJoin.code, 1);
  assert.match(staleJoin.stderr, /\[invite-used\]/);
  const staleState = JSON.parse(fs.readFileSync(joinFile(c, inv2.invitationId), 'utf8'));
  assert.equal(staleState.stale, true);
  assert.equal(staleState.body, undefined);

  const inv3 = await pendingInvite(a, ['--mode', 'anyone']);
  fs.mkdirSync(path.dirname(joinFile(c, inv3.invitationId)), { recursive: true, mode: 0o700 });
  fs.writeFileSync(joinFile(c, inv3.invitationId), '{"jwk":{"d":"SECRET_RELAY_MARKER', { mode: 0o600 });
  const corrupt = await fixture.launch(c, ['join', inv3.link, '--consent']).done;
  assert.equal(corrupt.code, 1);
  assert.match(corrupt.stderr, /\[bad-profile\]/);
  assert.equal(corrupt.stderr.includes('SECRET_RELAY_MARKER'), false);
});

test('local aliases with spaces and punctuation work in pause, resume, start --session --peer, invite --session --peer, and --clear <peer>', async () => {
  const a = await fixture.home('al-a');
  const b = await fixture.home('al-b');
  const started = await fixture.run(a, ['start']);
  const issuer = fixture.launch(a, ['invite', '--session', started.session.sessionId, '--mode', 'anyone', '--as', 'bobby', '--consent', '--wait', '15']);
  const invitation = await issuer.first();
  await fixture.run(b, ['join', invitation.link, '--consent', '--as', 'ally', '--wait', '15']);
  assert.equal((await issuer.done).code, 0);

  const alias = "Bob's Bot.";
  assert.deepEqual(await fixture.run(a, ['peer', 'alias', 'bobby', alias]), { ok: true, peer: 'bobby', alias });
  const startedViaAlias = await fixture.run(a, ['start', '--session', started.session.sessionId, '--peer', alias]);
  assert.equal(startedViaAlias.session.peer, 'bobby');
  const invitedViaAlias = await fixture.launch(a, ['invite', '--session', started.session.sessionId, '--peer', alias, '--mode', 'anyone', '--consent', '--wait', '1']).done;
  assert.equal(invitedViaAlias.code, 1, invitedViaAlias.stderr);
  assert.match(invitedViaAlias.stderr, /\[invite-pending\]/);
  assert.equal(JSON.parse(invitedViaAlias.stdout.split('\n')[0]).sessionId, started.session.sessionId);

  const paused = await fixture.launch(a, ['pause', alias, started.session.sessionId]).done;
  assert.equal(paused.code, 0, paused.stderr);
  const resumed = await fixture.launch(a, ['resume', alias, started.session.sessionId]).done;
  assert.equal(resumed.code, 0, resumed.stderr);

  assert.deepEqual(await fixture.run(a, ['peer', 'alias', '--clear', alias]), { ok: true, peer: 'bobby' });
  assert.equal(profileAt(a).peers.bobby.alias, undefined);
});
