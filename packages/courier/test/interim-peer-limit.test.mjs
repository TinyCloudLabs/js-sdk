// A renewal never outlives what the peer itself accepts: 7 days unless the peer's own signed delegation shows more.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPrivateKey, sign } from 'node:crypto';
import { NodeWasmBindings, serializeDelegation } from '@tinycloud/node-sdk';
import { assertSuccessor, INTERIM_PERIOD_MS, maintainOutbound, peerLimitNote, peerRenewalLimitMs, UNSIGNED_LONG_PEER_MIN_REMAINING_MS, UNSIGNED_V011_PEER_MIN_REMAINING_MS, V010_PEER_LIMIT_MS } from '../dist/interim-renewal.js';
import { peerReadPermissions } from '../dist/keys.js';
import { peerExpiryStatus } from '../dist/status.js';

const DAY = 86_400_000;
const SKEW = 5 * 60 * 1000;
const SEVEN = 7 * DAY - SKEW; // a 7-day peer is signed for 7 days less the clock-skew margin
const THIRTY = 30 * DAY - SKEW; // so is a 30-day (Courier 0.6–0.10) peer: only the 90-day period carries no margin
const manager = new NodeWasmBindings().createSessionManager();
const keyId = manager.createSessionKey('test-issuer');
const signingJwk = JSON.parse(manager.jwk(keyId));
const signingKey = createPrivateKey({ key: signingJwk, format: 'jwk' });
const spaceId = 'tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:agents';
const courierDid = manager.getDID(keyId).split('#')[0];
const peerDid = 'did:key:bob';

function jwt(payload) {
  const header = { alg: 'EdDSA', typ: 'JWT', ucv: '0.10.0', jwk: { kty: 'OKP', crv: 'Ed25519', x: signingJwk.x } };
  const bytes = `${Buffer.from(JSON.stringify(header)).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return `${bytes}.${sign(null, Buffer.from(bytes), signingKey).toString('base64url')}`;
}

/** The delegation the peer gave us, with a signed lifetime of `lifetimeMs`; `signedNbf: false` matches grants from an SDK that signed no start. */
function inboundOf(lifetimeMs, at = Math.floor(Date.now() / 1000) * 1000, signedNbf = true) {
  const authorization = jwt({ iss: peerDid, aud: courierDid, ...(signedNbf ? { nbf: Math.floor(at / 1000) } : {}), exp: Math.floor((at + lifetimeMs) / 1000), prf: ['x'], att: {} });
  const delegation = { cid: 'inbound', delegationHeader: { Authorization: authorization }, expiry: new Date(at + lifetimeMs) };
  return { delegation: serializeDelegation(delegation), cid: 'inbound', expiresAt: delegation.expiry.toISOString() };
}

test('peer limit comes from the signed lifetime of the inbound delegation', () => {
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(7 * DAY) }), SEVEN);
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(7 * DAY + SKEW) }), SEVEN, 'clock skew above 7 days is still a 7-day peer');
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(2 * DAY) }), SEVEN);
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(10 * DAY) }), 10 * DAY - SKEW);
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(30 * DAY) }), THIRTY);
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(30 * DAY + SKEW) }), 30 * DAY);
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(90 * DAY) }), INTERIM_PERIOD_MS, 'the 90-day period carries no margin');
  assert.equal(INTERIM_PERIOD_MS, 90 * DAY);
});

test('a grant with the SDK\'s default start, 60 seconds before it was made, is read like the same grant without one', () => {
  const made = Math.floor(Date.now() / 1000) * 1000;
  for (const [days, expected] of [[2, SEVEN], [7, SEVEN], [30, THIRTY], [90, INTERIM_PERIOD_MS]]) {
    const unsigned = peerRenewalLimitMs({ inbound: inboundOf(days * DAY, made, false) }, made);
    assert.equal(unsigned, expected);
    // The same expiry, with the start 60 seconds earlier.
    const started = peerRenewalLimitMs({ inbound: inboundOf(days * DAY + 60_000, made - 60_000) }, made);
    // Over 7 days the exact lifetime is used, so a 30-day grant reads 60 seconds longer; the 5-minute margin still keeps it under 30 days.
    assert.equal(started, days === 30 ? expected + 60_000 : expected, `${days} days`);
    assert.ok(started <= expected + 60_000 && (days !== 30 || started < 30 * DAY));
  }
  // Read late, a signed start still shows the whole lifetime, where the expiry alone shows only what remains.
  const late = made + 85 * DAY;
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(90 * DAY + 60_000, made - 60_000) }, late), INTERIM_PERIOD_MS);
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(90 * DAY, made, false) }, late), SEVEN);
  // Every Courier that can sign the default start also says it accepts the full period, and that answer comes first.
  for (const signedNbf of [true, false]) {
    assert.equal(peerRenewalLimitMs({ inbound: inboundOf(25 * DAY, made, signedNbf), peerDelegationDays: 90 }, made), INTERIM_PERIOD_MS);
  }
});

test('a peer that advertised the 90-day period gets it, whatever its own grants last', () => {
  for (const inbound of [undefined, inboundOf(7 * DAY), inboundOf(30 * DAY, Date.now(), false)]) {
    assert.equal(peerRenewalLimitMs({ inbound, peerDelegationDays: 90 }), INTERIM_PERIOD_MS);
    assert.equal(peerLimitNote({ inbound: inbound ?? inboundOf(7 * DAY), peerDelegationDays: 90 }), undefined);
  }
  // A shorter advertisement (or none) falls back to the signed lifetime.
  assert.equal(peerRenewalLimitMs({ inbound: inboundOf(7 * DAY), peerDelegationDays: 30 }), SEVEN);
});

test('without a signed issued-at, what remains of the signed expiry decides', () => {
  const limit = remaining => peerRenewalLimitMs({ inbound: inboundOf(remaining, Date.now(), false) });
  // Three tiers (TC-4598): a 0.10 peer refuses anything over 30 days, so only more than 31 days left proves a 0.11+ peer.
  assert.equal(limit(30 * DAY), THIRTY, 'up to 31 days left is a 0.6–0.10 peer: 30 days');
  assert.equal(limit(UNSIGNED_V011_PEER_MIN_REMAINING_MS - 60_000), THIRTY);
  assert.equal(limit(UNSIGNED_V011_PEER_MIN_REMAINING_MS + 60_000), INTERIM_PERIOD_MS, 'more than 31 days left is a 0.11+ peer');
  assert.equal(limit(89 * DAY), INTERIM_PERIOD_MS);
  assert.equal(V010_PEER_LIMIT_MS, 30 * DAY);
  assert.equal(limit(7 * DAY), SEVEN);
  assert.equal(limit(2 * DAY), SEVEN);
  assert.equal(limit(7 * DAY + SKEW - 5_000), SEVEN, 'clock skew above 7 days is still a 7-day peer');
  assert.equal(limit(7 * DAY + 2 * SKEW), SEVEN, 'a 0.5.x peer with a clock a little ahead is still 7 days');
  assert.equal(limit(7 * DAY + 6 * 3600_000), SEVEN, '0.5.x-style inbound, 6 h ahead');
  assert.equal(limit(UNSIGNED_LONG_PEER_MIN_REMAINING_MS - 60_000), SEVEN);
  assert.equal(limit(UNSIGNED_LONG_PEER_MIN_REMAINING_MS + 60_000), THIRTY);
  assert.equal(limit(9 * DAY), THIRTY, 'more than 8 days left is at least a 30-day peer');
});

test('unknown or unparseable inbound gets 7 days', () => {
  assert.equal(peerRenewalLimitMs({}), SEVEN);
  for (const delegation of ['not json', '{}', JSON.stringify({ delegationHeader: { Authorization: 'a.b' } }),
    JSON.stringify({ delegationHeader: { Authorization: `a.${Buffer.from('{}').toString('base64url')}.c` }, expiry: new Date().toISOString() })]) {
    assert.equal(peerRenewalLimitMs({ inbound: { delegation, cid: 'c', expiresAt: new Date().toISOString() } }), SEVEN);
  }
  // Local expiry metadata alone never lengthens the limit.
  assert.equal(peerRenewalLimitMs({ inbound: { ...inboundOf(30 * DAY), delegation: '{}' } }), SEVEN);
});

test('limit note appears only when it shortens a renewal', () => {
  assert.equal(peerLimitNote({ inbound: inboundOf(7 * DAY) }), 'peer limit 7d');
  assert.equal(peerLimitNote({}), undefined, 'no inbound yet: nothing to show');
  assert.equal(peerLimitNote({ inbound: { delegation: 'not-a-valid-delegation', cid: 'c', expiresAt: new Date().toISOString() } }), 'peer limit 7d');
  assert.equal(peerLimitNote({ inbound: inboundOf(7 * DAY, undefined, false) }), 'peer limit 7d');
  assert.equal(peerLimitNote({ inbound: inboundOf(30 * DAY, undefined, false) }), 'peer limit 30d');
  assert.equal(peerLimitNote({ inbound: inboundOf(30 * DAY) }), 'peer limit 30d');
  assert.equal(peerLimitNote({ inbound: inboundOf(90 * DAY, undefined, false) }), undefined);
  assert.equal(peerLimitNote({ inbound: inboundOf(90 * DAY) }), undefined);
  const peer = { handle: 'bob', status: 'paired', outbound: [], inbound: inboundOf(7 * DAY) };
  assert.equal(peerExpiryStatus(peer).peerLimit, '7d');
  assert.equal(peerExpiryStatus({ ...peer, inbound: inboundOf(30 * DAY) }).peerLimit, '30d');
  assert.equal('peerLimit' in peerExpiryStatus({ ...peer, inbound: inboundOf(90 * DAY) }), false);
});

// Scheduling/publication mechanics are mocked; the signer clamps to the parent end like the node does unless `clamp` is false.
function fixture({ inboundLifetime, tipEndsAt = 3 * DAY, parentEndsAt = 40 * DAY, clamp = true }) {
  const at = Math.floor(Date.now() / 1000) * 1000;
  const peer = { handle: 'bob', courierDid: peerDid, sessionId: 'one-session', status: 'paired', inbound: inboundLifetime === undefined ? undefined : inboundOf(inboundLifetime, at),
    outbound: [{ cid: 'prior', issuedAt: new Date(at - 4 * DAY).toISOString(), expiresAt: new Date(at + tipEndsAt).toISOString() }] };
  const profile = { courierDid, spaceId, version: 3, peers: { bob: peer } };
  const parent = { cid: 'new-owner-grant', end: at + parentEndsAt };
  const resources = peerReadPermissions(peer.handle, spaceId, peer.sessionId).map(entry => ({
    resource: `${entry.space}/${entry.service.replace('tinycloud.', '')}/${entry.path}`, actions: entry.actions, caveats: [],
  }));
  let record = { cid: 'prior', direction: 'granted', delegatorDid: courierDid, delegateDid: peerDid, resources, parents: ['old-owner-grant'],
    issuedAt: new Date(at - 4 * DAY), notBefore: new Date(at - 4 * DAY), expiresAt: new Date(at + tipEndsAt), status: 'active' };
  const records = [record];
  const counts = { sign: 0, revoke: [], expiries: [], published: [] };
  let statusOverride;
  const portable = (item, proof) => {
    const att = {};
    for (const entry of item.resources) for (const action of entry.actions) (att[entry.resource] ??= {})[action] = [{}];
    const authorization = jwt({ iss: item.delegatorDid, aud: item.delegateDid, nbf: Math.floor(at / 1000), exp: Math.floor(item.expiresAt.getTime() / 1000), nnc: item.cid, prf: [proof], att });
    return { cid: item.cid, delegationHeader: { Authorization: authorization }, ownerAddress: '0x1111111111111111111111111111111111111111', chainId: 1, spaceId,
      path: `xyz.tinycloud.courier/to/bob/threads/${peer.sessionId}/`, actions: ['tinycloud.kv/get', 'tinycloud.kv/list'],
      resources: item.resources.map(entry => { const uri = entry.resource.slice(spaceId.length + 1); const slash = uri.indexOf('/'); return { space: spaceId, service: uri.slice(0, slash), path: uri.slice(slash + 1), actions: entry.actions, caveats: entry.caveats }; }),
      expiry: item.expiresAt, delegateDID: peerDid, delegatorDID: courierDid };
  };
  const original = portable(record, 'old-owner-grant');
  let latestPublished = serializeDelegation(original);
  const node = {
    credentialHolderDid: courierDid,
    restorableSession: { delegationCid: parent.cid, siwe: `courier.test wants you to sign in with your Ethereum account:\n0x1111111111111111111111111111111111111111\n\nCourier renewal test.\n\nURI: did:key:issuer\nVersion: 1\nChain ID: 1\nNonce: abcdefgh\nIssued At: ${new Date(at - DAY).toISOString()}\nExpiration Time: ${new Date(parent.end).toISOString()}` },
    get sessionEnd() { return new Date(/Expiration Time: (.+)/.exec(this.restorableSession.siwe)[1]); },
    computeDelegationCid: authorization => records.find(item => portable(item, item.cid === 'prior' ? 'old-owner-grant' : parent.cid).delegationHeader.Authorization === authorization)?.cid,
    // The node's lifecycle answer for one CID: listed status, `expired` once past its end, else not_found.
    getDelegationStatus: async cid => {
      counts.status = (counts.status ?? 0) + 1;
      if (statusOverride) return statusOverride(cid);
      const found = records.find(item => item.cid === cid);
      const status = !found ? 'not_found' : found.status === 'active' && found.expiresAt.getTime() <= Date.now() ? 'expired' : found.status;
      return { ok: true, data: { cid, status } };
    },
    delegationManager: {
      queryAllIssued: async () => ({ ok: true, data: structuredClone(records) }),
      revokeIssued: async cid => { counts.revoke.push(cid); const found = records.find(item => item.cid === cid); if (found) found.status = 'revoked'; return { ok: true, data: { revoked: true, cid } }; },
    },
    kv: {
      get: async () => ({ ok: true, data: { data: { delegation: latestPublished }, headers: { etag: '"prior"' } } }),
      put: async (key, value) => { counts.published.push({ key, value }); latestPublished = value.delegation; return { ok: true, data: {} }; },
    },
    delegateTo: async (audience, entries, options) => {
      counts.sign++;
      counts.expiries.push(options.expiry);
      const end = Math.floor((clamp ? Math.min(Date.now() + options.expiry, parent.end) : Date.now() + options.expiry) / 1000) * 1000;
      record = { ...structuredClone(record), cid: counts.sign === 1 ? 'new' : `new${counts.sign}`, parents: [parent.cid], notBefore: new Date(at), expiresAt: new Date(end) };
      records.push(record);
      return { delegation: portable(record, parent.cid) };
    },
  };
  return { node, profile, peer, parent, counts, at, records, save: () => {}, overrideStatus: fn => { statusOverride = fn; } };
}

test('a 7-day peer gets at most a 7-day renewal', async () => {
  const f = fixture({ inboundLifetime: 7 * DAY });
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save);
  assert.equal(outcome.state, 'renewed');
  assert.deepEqual(f.counts.expiries, [SEVEN]);
  assert.ok(outcome.delegation.expiry.getTime() <= Date.now() + 7 * DAY - SKEW, 'ends at least the clock-skew margin before 7 days');
});

test('a 30-day (0.10) peer gets 30 days, never more', async () => {
  const f = fixture({ inboundLifetime: 30 * DAY });
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save);
  assert.equal(outcome.state, 'renewed');
  assert.deepEqual(f.counts.expiries, [THIRTY]);
  assert.ok(outcome.delegation.expiry.getTime() > Date.now() + 29 * DAY);
  assert.ok(outcome.delegation.expiry.getTime() <= Date.now() + 30 * DAY - SKEW, 'within what a 0.10 peer accepts on its own clock');
});

test('a 90-day (0.11) peer gets 90 days, clamped to the owner grant', async () => {
  const f = fixture({ inboundLifetime: 90 * DAY, parentEndsAt: 120 * DAY });
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save);
  assert.equal(outcome.state, 'renewed');
  assert.deepEqual(f.counts.expiries, [INTERIM_PERIOD_MS]);
  assert.ok(outcome.delegation.expiry.getTime() > Date.now() + 89 * DAY);
  const clamped = fixture({ inboundLifetime: 90 * DAY, parentEndsAt: 40 * DAY });
  const short = await maintainOutbound(clamped.node, clamped.profile, clamped.peer, clamped.save);
  assert.equal(short.delegation.expiry.getTime(), clamped.parent.end);
});

test('without a signed nbf, real 7-, 30- and 90-day inbounds keep 0.5, 0.10 and 0.11 peers working', async () => {
  for (const [lifetime, expected] of [[7 * DAY, SEVEN], [30 * DAY, THIRTY], [90 * DAY, INTERIM_PERIOD_MS]]) {
    const f = fixture({ inboundLifetime: undefined, parentEndsAt: 120 * DAY });
    f.peer.inbound = inboundOf(lifetime, f.at, false);
    const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save);
    assert.equal(outcome.state, 'renewed');
    assert.deepEqual(f.counts.expiries, [expected], `${lifetime / DAY}-day inbound`);
  }
});

test('an unknown inbound gets 7 days', async () => {
  const f = fixture({ inboundLifetime: undefined });
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save);
  assert.equal(outcome.state, 'renewed');
  assert.deepEqual(f.counts.expiries, [SEVEN]);
});

test('a renewal never exceeds the parent end, for a 30-day peer', async () => {
  const f = fixture({ inboundLifetime: 30 * DAY, parentEndsAt: 10 * DAY });
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save);
  assert.equal(outcome.state, 'renewed');
  assert.equal(outcome.delegation.expiry.getTime(), f.parent.end);
});

test('a renewal that would outlive the parent end is refused and revoked', async () => {
  const f = fixture({ inboundLifetime: 30 * DAY, parentEndsAt: 10 * DAY, clamp: false });
  await assert.rejects(maintainOutbound(f.node, f.profile, f.peer, f.save), /safely renew/);
  assert.deepEqual(f.counts.revoke, ['new']);
});

test('a renewal beyond the peer limit is refused and revoked', async () => {
  const f = fixture({ inboundLifetime: 7 * DAY, clamp: false });
  const original = f.node.delegateTo;
  f.node.delegateTo = (audience, entries, options) => original(audience, entries, { ...options, expiry: 8 * DAY });
  await assert.rejects(maintainOutbound(f.node, f.profile, f.peer, f.save), /safely renew/);
  assert.deepEqual(f.counts.revoke, ['new']);
});

test('assertSuccessor accepts the bounded renewal and refuses one past the peer limit', () => {
  const now = Date.now();
  const resources = peerReadPermissions('bob', spaceId, 'one-session').map(entry => ({
    resource: `${entry.space}/${entry.service.replace('tinycloud.', '')}/${entry.path}`, actions: entry.actions, caveats: [],
  }));
  const parent = { cid: 'new-owner-grant', end: now + 60 * DAY };
  const prior = { cid: 'prior', direction: 'granted', delegatorDid: courierDid, delegateDid: peerDid, resources, parents: ['old-owner-grant'],
    issuedAt: new Date(now - DAY), notBefore: null, expiresAt: new Date(now + DAY), status: 'active' };
  const next = days => ({ ...structuredClone(prior), cid: 'new', parents: [parent.cid], expiresAt: new Date(now + days * DAY) });
  const profile = { courierDid, spaceId };
  const sevenDay = { handle: 'bob', courierDid: peerDid, sessionId: 'one-session', status: 'paired', outbound: [], inbound: inboundOf(7 * DAY) };
  const thirtyDay = { ...sevenDay, inbound: inboundOf(30 * DAY) };
  const ninetyDay = { ...sevenDay, inbound: inboundOf(90 * DAY) };
  const longParent = { ...parent, end: now + 120 * DAY };
  assert.doesNotThrow(() => assertSuccessor(profile, sevenDay, prior, next(7 - SKEW / DAY), parent, now));
  assert.throws(() => assertSuccessor(profile, sevenDay, prior, next(8), parent, now), /safely renew/);
  assert.doesNotThrow(() => assertSuccessor(profile, thirtyDay, prior, next(30 - SKEW / DAY), parent, now));
  assert.throws(() => assertSuccessor(profile, thirtyDay, prior, next(30), parent, now), /safely renew/);
  assert.doesNotThrow(() => assertSuccessor(profile, ninetyDay, prior, next(90), longParent, now));
  assert.throws(() => assertSuccessor(profile, ninetyDay, prior, next(91), longParent, now), /safely renew/);
});

test('no extension when a 7-day peer already holds access up to the bound', async () => {
  const f = fixture({ inboundLifetime: 7 * DAY, tipEndsAt: 7 * DAY + 60_000 });
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save, { force: true, manual: true });
  assert.deepEqual(outcome, { state: 'live', reason: 'no-extension' });
  assert.equal(f.counts.sign, 0);
  assert.deepEqual(f.counts.revoke, []);
});

for (const options of [{ force: true, manual: true }, { manual: true }, {}]) {
  test(`a current delegation longer than the peer accepts is replaced by a bounded one and published (${JSON.stringify(options)})`, async () => {
    const f = fixture({ inboundLifetime: 7 * DAY, tipEndsAt: 30 * DAY });
    const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save, options);
    assert.equal(outcome.state, 'renewed');
    assert.deepEqual(f.counts.expiries, [SEVEN]);
    const expiry = outcome.delegation.expiry.getTime();
    assert.ok(expiry <= Date.now() + 7 * DAY - SKEW && expiry > Date.now() + 6 * DAY, 'shorter than the 30-day delegation it replaces');
    assert.equal(f.counts.published.length, 1);
    assert.equal(JSON.parse(f.counts.published[0].value.delegation).cid, 'new');
    assert.equal(f.peer.outbound.at(-1).cid, 'new');
    assert.deepEqual(f.counts.revoke, []);
  });
}

test('replacing an over-long delegation is still capped by the parent end', async () => {
  const f = fixture({ inboundLifetime: 7 * DAY, tipEndsAt: 30 * DAY, parentEndsAt: 31 * DAY });
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save, { force: true, manual: true });
  assert.equal(outcome.state, 'renewed');
  assert.ok(outcome.delegation.expiry.getTime() <= f.parent.end);
});

test('assertSuccessor accepts a shorter successor only when the prior outlives the peer limit', () => {
  const now = Date.now();
  const resources = peerReadPermissions('bob', spaceId, 'one-session').map(entry => ({
    resource: `${entry.space}/${entry.service.replace('tinycloud.', '')}/${entry.path}`, actions: entry.actions, caveats: [],
  }));
  const parent = { cid: 'new-owner-grant', end: now + 60 * DAY };
  const record = (cid, days, parents) => ({ cid, direction: 'granted', delegatorDid: courierDid, delegateDid: peerDid, resources, parents,
    issuedAt: new Date(now - DAY), notBefore: null, expiresAt: new Date(now + days * DAY), status: 'active' });
  const profile = { courierDid, spaceId };
  const peer = { handle: 'bob', courierDid: peerDid, sessionId: 'one-session', status: 'paired', outbound: [], inbound: inboundOf(7 * DAY) };
  assert.doesNotThrow(() => assertSuccessor(profile, peer, record('prior', 30, ['old']), record('new', 7 - SKEW / DAY, [parent.cid]), parent, now));
  assert.throws(() => assertSuccessor(profile, peer, record('prior', 30, ['old']), record('new', 8, [parent.cid]), parent, now), /safely renew/);
  assert.throws(() => assertSuccessor(profile, peer, record('prior', 6, ['old']), record('new', 5, [parent.cid]), parent, now), /safely renew/, 'within the limit, a shorter successor is no renewal');
});

// Signed expiries are whole seconds, so a clock that crosses a second between two ticks would let the second tick extend. Pin it mid-second.
function pinClockMidSecond(t) {
  const realNow = Date.now;
  const pinned = Math.floor(realNow() / 1000) * 1000 + 500;
  Date.now = () => pinned;
  t.after(() => { Date.now = realNow; });
}

test('the shorter grant is published once; later ticks only extend', async (t) => {
  pinClockMidSecond(t);
  const first = fixture({ inboundLifetime: 7 * DAY, tipEndsAt: 30 * DAY });
  assert.equal((await maintainOutbound(first.node, first.profile, first.peer, first.save, { force: true, manual: true })).state, 'renewed');
  assert.equal(first.counts.published.length, 1);
  assert.equal(first.peer.interim.shortenedCid, 'prior', 'the marker names the over-long tip it replaced');
  // The new tip ends within the peer limit: the next tick extends nothing and signs nothing.
  assert.deepEqual(await maintainOutbound(first.node, first.profile, first.peer, first.save, { force: true, manual: true }), { state: 'live', reason: 'no-extension' });
  assert.equal(first.counts.sign, 1);
  assert.equal(first.counts.published.length, 1);

  // A fresh process: the marker survives a profile reload, and an over-long tip is no longer replaced by a shorter one.
  const reloaded = fixture({ inboundLifetime: 7 * DAY, tipEndsAt: 30 * DAY });
  reloaded.peer.interim = JSON.parse(JSON.stringify(first.peer.interim));
  assert.deepEqual(await maintainOutbound(reloaded.node, reloaded.profile, reloaded.peer, reloaded.save, { force: true, manual: true }), { state: 'live', reason: 'no-extension' });
  assert.equal(reloaded.counts.sign, 0);
  assert.equal(reloaded.counts.published.length, 0);
});

test('a renewal that does not extend is skipped now and issued, extending, on a later tick', async () => {
  const f = fixture({ inboundLifetime: 7 * DAY, tipEndsAt: 7 * DAY + 60_000 });
  const options = { force: true, manual: true };
  assert.deepEqual(await maintainOutbound(f.node, f.profile, f.peer, f.save, options), { state: 'live', reason: 'no-extension' });
  assert.equal(f.counts.sign, 0);
  const realNow = Date.now;
  Date.now = () => realNow() + 10 * 60_000;
  try {
    const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save, options);
    assert.equal(outcome.state, 'renewed');
    assert.ok(outcome.delegation.expiry.getTime() > f.at + 7 * DAY + 60_000, 'extends the current delegation');
    assert.ok(outcome.delegation.expiry.getTime() <= Date.now() + 7 * DAY - SKEW);
    assert.equal(f.peer.interim?.shortenedCid, undefined, 'the shorter-grant exception was not used');
  } finally { Date.now = realNow; }
});

test('artifact export never replaces an over-long grant with a shorter one', async () => {
  const f = fixture({ inboundLifetime: undefined, tipEndsAt: 30 * DAY });
  assert.deepEqual(await maintainOutbound(f.node, f.profile, f.peer, f.save, { force: true, manual: true, extendOnly: true }), { state: 'live', reason: 'overlong' });
  assert.equal(f.counts.sign, 0);
  assert.equal(f.peer.interim?.shortenedCid, undefined);
  // The same peer through the publishing path (the 0.5.x reader) does get the shorter 7-day grant.
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save, { force: true, manual: true });
  assert.equal(outcome.state, 'renewed');
  assert.deepEqual(f.counts.expiries, [SEVEN]);
});

test('a signed nbf is bounded: not in the future, lifetime above 0 and at most 90 days, else the inbound is unknown (7 days)', () => {
  const at = Math.floor(Date.now() / 1000) * 1000;
  const sign7 = peerRenewalLimitMs({});
  const limit = (nbfAt, lifetimeMs) => peerRenewalLimitMs({ inbound: { ...inboundOf(lifetimeMs, nbfAt), expiresAt: '' } });
  assert.equal(limit(at, 30 * DAY), THIRTY, 'a valid 30-day nbf');
  assert.equal(limit(at, 90 * DAY), INTERIM_PERIOD_MS, 'a valid 90-day nbf');
  assert.equal(limit(at - 40 * DAY, 91 * DAY), sign7, 'lifetime over 90 days');
  assert.equal(limit(at - 100 * DAY, 101 * DAY), sign7, 'an old nbf cannot inflate a long expiry');
  assert.equal(limit(at + 2 * 3600_000, 30 * DAY), sign7, 'nbf in the future');
  assert.equal(limit(at + 60_000, 30 * DAY), THIRTY, 'nbf within clock skew is fine');
  const backwards = jwt({ iss: peerDid, aud: courierDid, nbf: Math.floor(at / 1000) + 100, exp: Math.floor(at / 1000) + 50, prf: [], att: {} });
  const inbound = { delegation: JSON.stringify({ cid: 'x', delegationHeader: { Authorization: backwards }, expiry: new Date(at) }), cid: 'x', expiresAt: new Date(at).toISOString() };
  assert.equal(peerRenewalLimitMs({ inbound }), sign7, 'expiry before nbf');
});

test('a later over-long tip is repaired once more, never twice for the same tip', async (t) => {
  pinClockMidSecond(t);
  const f = fixture({ inboundLifetime: 7 * DAY, tipEndsAt: 30 * DAY });
  const options = { force: true, manual: true };
  // 1. 7-day peer, 30-day tip: shortened once; the marker names the tip it replaced.
  assert.equal((await maintainOutbound(f.node, f.profile, f.peer, f.save, options)).state, 'renewed');
  assert.equal(f.counts.published.length, 1);
  assert.equal(f.peer.interim.shortenedCid, 'prior');
  // 2. The peer is now a 30-day peer: the tip extends to 30 days (less the skew margin).
  f.peer.inbound = inboundOf(30 * DAY, f.at);
  const extended = await maintainOutbound(f.node, f.profile, f.peer, f.save, options);
  assert.equal(extended.state, 'renewed');
  assert.ok(extended.delegation.expiry.getTime() > Date.now() + 29 * DAY);
  assert.equal(f.counts.published.length, 2);
  // 3. The peer is back to 7 days while our tip is 30 days: repaired exactly once more.
  f.peer.inbound = inboundOf(7 * DAY, f.at);
  const tip30 = f.peer.outbound.at(-1).cid;
  assert.equal((await maintainOutbound(f.node, f.profile, f.peer, f.save, options)).state, 'renewed');
  assert.equal(f.counts.published.length, 3);
  assert.equal(f.peer.interim.shortenedCid, tip30);
  assert.deepEqual(f.counts.expiries, [SEVEN, THIRTY, SEVEN]);
  // 4. Nothing further to shorten or extend.
  assert.deepEqual(await maintainOutbound(f.node, f.profile, f.peer, f.save, options), { state: 'live', reason: 'no-extension' });
  assert.equal(f.counts.published.length, 3);
  assert.deepEqual(f.counts.revoke, []);
  // The same over-long tip is never shortened in a loop: with its CID already marked, it is left alone.
  const again = fixture({ inboundLifetime: 7 * DAY, tipEndsAt: 30 * DAY });
  again.peer.interim = { cleanup: {}, shortenedCid: 'prior' };
  assert.deepEqual(await maintainOutbound(again.node, again.profile, again.peer, again.save, options), { state: 'live', reason: 'no-extension' });
  assert.equal(again.counts.sign, 0);
});

// TC-4598: a lapsed pairing nobody revoked is re-issued in place; a revoked one stays closed.
test('a lapsed, unrevoked grant is re-issued once the node confirms it merely expired', async () => {
  const f = fixture({ inboundLifetime: 90 * DAY, tipEndsAt: -DAY, parentEndsAt: 120 * DAY });
  const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save);
  assert.equal(outcome.state, 'renewed');
  assert.equal(f.counts.sign, 1);
  assert.deepEqual(f.counts.expiries, [INTERIM_PERIOD_MS]);
  assert.equal(f.peer.outbound.at(-1).priorCid, 'prior');
  assert.ok(outcome.delegation.expiry.getTime() > Date.now() + 89 * DAY);
  assert.equal(f.counts.published.length, 1, 'the successor is published for the peer');
  assert.equal(f.counts.published[0].value.peerDelegationDays, 90, 'the marker says how long a grant this side accepts');
  assert.deepEqual(f.counts.revoke, []);
  assert.equal(f.peer.interim?.latchedAt, undefined);
});

for (const [name, status, expected] of [['revoked', 'revoked', 'revoked'], ['ancestor-revoked', 'ancestor_revoked', 'owner-revoked']]) {
  test(`a lapsed grant the node lists as ${name} is never re-issued; the pairing is latched`, async () => {
    const f = fixture({ inboundLifetime: 90 * DAY, tipEndsAt: -DAY, parentEndsAt: 120 * DAY });
    f.records[0].status = status;
    if (status === 'ancestor_revoked') f.records[0].revokedAncestorCid = 'old-owner-grant';
    assert.equal((await maintainOutbound(f.node, f.profile, f.peer, f.save)).state, expected);
    assert.equal(f.counts.sign, 0);
    assert.ok(f.peer.interim.latchedAt);
    const before = structuredClone(f.counts);
    assert.equal((await maintainOutbound(f.node, f.profile, f.peer, f.save)).state, expected, 'a latched pairing stays closed, locally');
    assert.deepEqual(f.counts, before);
  });
}

test('a lapsed grant is re-issued only on a definite `expired`: revoked latches, anything else changes nothing', async () => {
  const revoked = fixture({ inboundLifetime: 90 * DAY, tipEndsAt: -DAY, parentEndsAt: 120 * DAY });
  revoked.overrideStatus(cid => ({ ok: true, data: { cid, status: 'revoked' } }));
  assert.equal((await maintainOutbound(revoked.node, revoked.profile, revoked.peer, revoked.save)).state, 'revoked');
  assert.ok(revoked.peer.interim.latchedAt);
  assert.equal(revoked.counts.sign, 0);
  for (const answer of [{ ok: true, data: { status: 'active' } }, { ok: true, data: { status: 'unavailable' } }, { ok: true, data: { status: 'not_found' } }, { ok: false, error: { code: 'NETWORK_ERROR' } }]) {
    const f = fixture({ inboundLifetime: 90 * DAY, tipEndsAt: -DAY, parentEndsAt: 120 * DAY });
    f.overrideStatus(cid => ({ ...answer, ...(answer.data ? { data: { cid, ...answer.data } } : {}) }));
    const outcome = await maintainOutbound(f.node, f.profile, f.peer, f.save);
    assert.equal(outcome.state, 'unavailable', JSON.stringify(answer));
    assert.equal(f.counts.sign, 0);
    assert.equal(f.peer.interim?.latchedAt, undefined);
  }
});

test('a lapsed grant with another live grant to the peer, or one the peer refused, is not re-issued', async () => {
  const orphan = fixture({ inboundLifetime: 90 * DAY, tipEndsAt: -DAY, parentEndsAt: 120 * DAY });
  orphan.records.push({ ...structuredClone(orphan.records[0]), cid: 'other-home', expiresAt: new Date(Date.now() + 10 * DAY) });
  assert.deepEqual(await maintainOutbound(orphan.node, orphan.profile, orphan.peer, orphan.save), { state: 'unavailable', reason: 'orphan-cleanup' });
  assert.equal(orphan.counts.sign, 0);
  const refused = fixture({ inboundLifetime: 90 * DAY, tipEndsAt: -DAY, parentEndsAt: 120 * DAY });
  refused.peer.interim = { cleanup: {}, inboundRefusedAt: new Date().toISOString() };
  assert.deepEqual(await maintainOutbound(refused.node, refused.profile, refused.peer, refused.save), { state: 'lapsed' });
  assert.equal(refused.counts.sign, 0);
  assert.equal(refused.counts.status ?? 0, 0, 'nothing is asked of the node for a refused pairing');
});

test('the outbound of a peer whose grant to us lapsed is still maintained; a revoked or refused one is not', async () => {
  const { outboundEligible, watchPeerEligible } = await import('../dist/interim-runtime.js');
  const peer = { handle: 'bob', status: 'paired', theirHandleForMe: 'alice', outbound: [], inbound: { cid: 'x', delegation: '', expiresAt: new Date(Date.now() - DAY).toISOString() } };
  assert.equal(watchPeerEligible(peer), false, 'its lapsed grant to us is not read');
  assert.equal(outboundEligible(peer), true, 'but our grant to it is renewed or re-issued');
  assert.equal(outboundEligible({ ...peer, interim: { cleanup: {}, latchedAt: 'x' } }), false);
  assert.equal(outboundEligible({ ...peer, interim: { cleanup: {}, inboundRefusedAt: 'x' } }), false);
  assert.equal(outboundEligible({ ...peer, status: 'awaiting-C' }), false);
});
