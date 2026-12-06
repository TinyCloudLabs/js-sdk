import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseInvitation, validPairHandle } from '../dist/invitation.js';
import { invitationBody } from './support/email-invitation-fixture.mjs';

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
