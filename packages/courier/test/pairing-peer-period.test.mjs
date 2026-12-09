// TC-4598: a peer grant lasts 90 days only for a side that says it accepts that; Courier 0.10 (which refuses anything
// over 30 days) is still issued 30, so an upgraded agent never breaks pairing with one that has not upgraded.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEGACY_PEER_DELEGATION_EXPIRY, PEER_DELEGATION_DAYS, PEER_DELEGATION_EXPIRY, advertisedPeerDays, artifactA, artifactWithDelegation, peerDaysOf, peerDelegationExpiryFor } from '../dist/pairing.js';
import { issuePairDelegation, pendingFromA } from '../dist/pairing-flow.js';
import { PEER_DELEGATION_MAX_MS } from '../dist/authority.js';

const DAY = 86_400_000;
const profile = { ownerDid: 'did:pkh:eip155:1:0x1111111111111111111111111111111111111111', courierDid: 'did:key:z6Mkissuer',
  spaceId: 'tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:agents', label: 'a' };

test('constants: 90-day peer period, 30 days for a side that does not advertise it', () => {
  assert.equal(PEER_DELEGATION_EXPIRY, '90d');
  assert.equal(PEER_DELEGATION_DAYS, 90);
  assert.equal(LEGACY_PEER_DELEGATION_EXPIRY, '30d');
  assert.equal(PEER_DELEGATION_MAX_MS, 90 * DAY);
});

test('every artifact this Courier sends advertises the period; only a plausible advertisement counts', () => {
  assert.equal(artifactA(profile, 'bob', 'alice').peerDelegationDays, 90);
  const delegation = { cid: 'c', delegationHeader: { Authorization: 'a.b.c' }, expiry: new Date(Date.now() + DAY) };
  assert.equal(artifactWithDelegation('B', profile, delegation, 'bob', 'alice').peerDelegationDays, 90);
  for (const [value, expiry] of [[90, '90d'], [365, '90d'], [undefined, '30d'], [30, '30d'], [89, '30d'], ['90', '30d'], [90.5, '30d'], [-90, '30d'], [1e9, '30d']]) {
    assert.equal(peerDelegationExpiryFor({ peerDelegationDays: value }), expiry, String(value));
  }
  assert.equal(advertisedPeerDays(Number.NaN), undefined);
  assert.deepEqual(peerDaysOf({}), {});
  assert.deepEqual(peerDaysOf({ peerDelegationDays: 90 }), { peerDelegationDays: 90 });
});

test('manual pairing issues 90 days to an advertising 0.11 peer and 30 days to a 0.10 peer', async () => {
  const asked = [];
  const node = { delegateTo: async (_audience, _permissions, options) => { asked.push(options.expiry); return { delegation: { cid: 'c' } }; } };
  const modern = pendingFromA({ ...artifactA({ ...profile, courierDid: 'did:key:z6Mkbob' }, 'alice', 'bob') });
  assert.equal(modern.peerDelegationDays, 90);
  const { peerDelegationDays: _drop, ...legacyA } = artifactA({ ...profile, courierDid: 'did:key:z6Mkbob' }, 'alice', 'bob');
  const legacy = pendingFromA(legacyA);
  assert.equal('peerDelegationDays' in legacy, false);
  await issuePairDelegation(node, profile.spaceId, modern);
  await issuePairDelegation(node, profile.spaceId, legacy);
  assert.deepEqual(asked, ['90d', '30d']);
});
