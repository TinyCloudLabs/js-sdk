import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { parseInvitation, validPairHandle } from '../dist/invitation.js';
import { createGuidedFixture } from './support/guided-fixture.mjs';
import { invitationBody } from './support/email-invitation-fixture.mjs';

const root = process.env.COURIER_TEST_HOME;
assert.ok(root, 'setup-home.mjs must isolate every Courier profile');
const fixture = await createGuidedFixture(path.join(root, 'invitation-handles'), process.env.COURIER_CLI);
test.after(() => fixture.close());
const profileAt = (agent) => JSON.parse(fs.readFileSync(path.join(agent.home, 'profile.json'), 'utf8'));

// TC-2756: an invitation may name readable mailbox handles and may omit its session (agent-level pairing). The codec still
// refuses anything that could not be a mailbox path, and email invitations stay bound to one chat.

const anyone = (over = {}) => {
  const body = invitationBody({ mode: 'anyone', ...over });
  delete body.recipient;
  return body;
};
const withHandles = (body, peer, callMe) => ({ ...body, artifact: { ...body.artifact, peer, callMe } });
const refused = (error) => error.code === 'bad-invitation' || error.code === 'bad-artifact';

test('readable handles are accepted; reserved, relay-namespace and malformed ones are refused', () => {
  assert.equal(parseInvitation(withHandles(anyone(), 'bob', 'alice')).artifact.peer, 'bob');
  for (const handle of ['__proto__', 'constructor', 'prototype', 'invite-01ARZ3NDEKTSV4RRFFQ69G5FAV', 'has space', 'a/b', '', 'x'.repeat(65)]) {
    assert.equal(validPairHandle(handle), false, handle);
    assert.throws(() => parseInvitation(withHandles(anyone(), handle, 'alice')), refused, handle);
    assert.throws(() => parseInvitation(withHandles(anyone(), 'bob', handle)), refused, handle);
  }
});

test('same-owner invitations keep the two mailboxes distinct', () => {
  assert.throws(() => parseInvitation(withHandles(anyone({ mode: 'same-owner' }), 'sam', 'sam')), { code: 'bad-invitation' });
  assert.equal(parseInvitation(withHandles(anyone(), 'sam', 'sam')).artifact.callMe, 'sam', 'agents of different owners have their own spaces');
});

test('the session is optional (agent-level pairing) except for email invitations, and is still checked when present', () => {
  const agentLevel = anyone();
  delete agentLevel.session;
  assert.equal(parseInvitation(agentLevel).session, undefined);
  const email = invitationBody();
  delete email.session;
  assert.throws(() => parseInvitation(email), { code: 'bad-invitation', message: /intended session/ });
  assert.throws(() => parseInvitation(anyone({ session: { sessionId: 'nope', subject: 's', createdAt: new Date().toISOString() } })), { code: 'bad-invitation' });
  assert.throws(() => parseInvitation(anyone({ session: null })), { code: 'bad-invitation' });
});

test('two same-owner agents sharing a space cannot reuse an existing pairing handle in the opposite direction even when KV is empty', async () => {
  const sharedOwnerKey = randomBytes(32).toString('hex');
  const a = await fixture.home('same-a', sharedOwnerKey);
  const b = await fixture.home('same-b', sharedOwnerKey);
  // First pairing: a->b is `bob`, b->a is `alice`. No messages sent yet, so `to/bob/` KV is empty.
  const firstIssuer = fixture.launch(a, ['invite', '--mode', 'same-owner', '--as', 'bob', '--consent', '--wait', '15']);
  const firstInv = await firstIssuer.first();
  await fixture.run(b, ['join', firstInv.link, '--consent', '--as', 'alice', '--wait', '15']);
  assert.equal((await firstIssuer.done).code, 0);

  // Opposite direction Case A: b issues `--as bob`, which a already uses for b in the same space.
  const revIssuer = fixture.launch(b, ['invite', '--mode', 'same-owner', '--as', 'bob', '--consent', '--wait', '1']);
  const revInv = await revIssuer.first();
  await revIssuer.done;
  const revJoin = await fixture.launch(a, ['join', revInv.link, '--consent', '--wait', '1']).done;
  assert.equal(revJoin.code, 1);
  assert.match(revJoin.stderr, /\[bad-invitation\] The inviter's mailbox name is already used by another pairing in this space/);

  // Opposite direction Case B: a issues `--as carol`, b claims `--as bob` (empty `to/bob/` KV), a must refuse the claim.
  const iss2 = fixture.launch(a, ['invite', '--mode', 'same-owner', '--as', 'carol', '--consent', '--wait', '1']);
  const inv2 = await iss2.first();
  await iss2.done;
  assert.equal((await fixture.launch(b, ['join', inv2.link, '--consent', '--as', 'bob', '--wait', '1']).done).code, 1);
  const serveRefused = await fixture.launch(a, ['invite', 'serve', inv2.invitationId, '--wait', '1']).done;
  assert.equal(serveRefused.code, 1);
  assert.match(serveRefused.stderr, /\[bad-invitation\] The claimed mailbox is already used in this space/);
  assert.equal(profileAt(a).peers.bob.courierDid, b.profile.courierDid);
  assert.equal(profileAt(a).peers.carol, undefined);
});
