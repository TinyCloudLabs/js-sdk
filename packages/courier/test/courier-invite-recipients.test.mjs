// Who an invite is for, and what a guest shows to be that person: checked from the signed join alone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ed25519 } from '@noble/curves/ed25519.js';
import { canonicalJson } from '../dist/canonical-json.js';
import {
  INVITE_LIFETIME_MS, ONCE_LIFETIME_MS, issueInvite, joinBindingOf, ticketForGuest, verifyInviteJoin, verifyInvitePolicy,
} from '../dist/mls/v2/invite.js';
import { CREDENTIAL_ISSUER, X_VERIFICATION_PROFILE, checkRecipientProof, credentialProof, issuedCredentialVerifier, holderBindingMessage, joinNonce, presentedProof, proofExpiry, proofStart, walletProof, walletProofMessage } from '../dist/mls/v2/proof.js';
import { canonicalWallet, describeRecipient, recipientOf, validRecipient } from '../dist/mls/v2/recipient.js';
import { MANAGER, memoryNode, newDevice, openLink, wallet } from './support-v2.mjs';
import { POST, didOfSeed, emailClaims, present, presented, testIssuer, xClaims } from './support/credentials.mjs';
import { person, settle, to } from './support/rooms.mjs';

const ROOM = 'team', HOST = 'https://node.example';
const seed = () => ed25519.utils.randomSecretKey();
const seconds = (ms) => Math.floor(ms / 1000) * 1000;

/** A manager who can sign invites for one room. */
async function manager() {
  const owner = wallet(), key = seed();
  const proof = await owner.delegate(didOfSeed(key), [{ path: 'rooms/', abilities: MANAGER }], { expiresAt: Date.now() + 60 * 86_400_000 });
  const base = { seed: key, proof, account: owner.account, room: ROOM, spaceId: owner.space, host: HOST, metaKey: new Uint8Array(32) };
  return {
    owner, key, base,
    issue: (who, more = {}) => issueInvite({ ...base, ...who, ...more }),
    /** `policy` with some fields changed, and signed again by the same manager. */
    resign(policy, change) {
      const { sig: _sig, ...rest } = policy, body = { ...rest, ...change };
      for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
      return { ...body, sig: Buffer.from(ed25519.sign(new TextEncoder().encode(`xyz.tinycloud.courier/mls/v4/invite-policy\n${canonicalJson(body)}`), key)).toString('base64url') };
    },
  };
}
const scope = (m) => ({ account: m.owner.account, room: ROOM });
const readPolicy = (m, policy) => verifyInvitePolicy(policy, scope(m));

/** One invite for `who`, a device that joins with it, and the check every member makes. */
async function invited(who, more) {
  const m = await manager(), inv = await m.issue(who, more), device = seed(), guest = didOfSeed(device);
  const check = async (recipient, o = {}) => verifyInviteJoin({ policy: o.policy ?? inv.policy, ...(recipient ? { recipient } : {}) }, {
    ...scope(m), guest: o.guest ?? guest, at: o.at ?? Date.now(), ticket: await ticketForGuest(inv.link, o.guest ?? guest), ...(o.recipients ? { recipients: o.recipients } : {}),
  });
  return { m, inv, device, guest, binding: joinBindingOf(inv.policy, guest), check };
}
const X_ID = '1234567890';
const forX = (id = X_ID) => ({ mode: 'for', recipient: recipientOf('x', id) });

// ---------- the policy ----------
test('an invite names one of three modes and one of four kinds of recipient, in one written form', async () => {
  const m = await manager(), device = didOfSeed(seed()), w = wallet();
  const cases = [[{ mode: 'anyone' }, undefined], [{ mode: 'once' }, undefined],
    [{ mode: 'for', recipient: recipientOf('email', ' Bob@Example.com ') }, { kind: 'email', value: 'bob@example.com' }],
    [forX(), { kind: 'x', value: X_ID }], [{ mode: 'for', recipient: recipientOf('wallet', w.key.address) }, { kind: 'wallet', value: w.account }],
    [{ mode: 'for', recipient: recipientOf('did', device) }, { kind: 'did', value: device }]];
  for (const [who, recipient] of cases) {
    const { policy, link } = await m.issue(who);
    await readPolicy(m, policy);
    assert.equal(policy.v, 4); assert.equal(policy.mode, who.mode); assert.deepEqual(policy.recipient, recipient);
    assert.equal('recipient' in policy, who.mode === 'for');
    assert.equal(link.oneTime, who.mode !== 'anyone');
  }
});

test('a policy with an unknown version, mode, kind or key is refused by whoever reads it', async () => {
  const m = await manager(), any = (await m.issue({ mode: 'anyone' })).policy, named = (await m.issue(forX())).policy;
  const cases = [
    [any, { v: 3 }, /needs a different Courier version/], [any, { v: 5 }, /needs a different Courier version/, 'newer'],
    [any, { mode: 'twice' }, /unknown invite mode/, 'newer'], [any, { mode: undefined }, /unknown invite mode/, 'newer'],
    [named, { recipient: { kind: 'phone', value: '+15550100' } }, /unknown kind of recipient/, 'newer'],
    [named, { recipient: { kind: 'toString', value: 'x' } }, /unknown kind of recipient/, 'newer'],
    [named, { recipient: undefined }, /malformed invite policy/], [any, { recipient: named.recipient }, /malformed invite policy/],
    [any, { label: '@alice' }, /malformed invite policy/], [named, { requirements: [] }, /malformed invite policy/],
    [named, { recipient: { ...named.recipient, handle: 'alice' } }, /malformed invite recipient/], [named, { recipient: [named.recipient] }, /malformed invite recipient/],
    ...[undefined, '', 'node.example', 'https://node.example/', 'https://NODE.example', 'https://node.example:443', 'http://node.example'].map((host) => [any, { host }, /malformed invite policy/]),
    [any, { ticketCid: 'bafy' }, /malformed invite ticket/], [any, { inviteId: 'iv0000000000000000000000' }, /invite id does not match its key/],
    [any, { expiresAt: any.expiresAt + 1 }, /malformed invite window/], [any, { expiresAt: seconds(any.at) }, /malformed invite window/],
  ];
  for (const [policy, change, message, code] of cases) await assert.rejects(readPolicy(m, m.resign(policy, change)), (e) => { assert.match(e.message, message); assert.equal(e.code, code); return true; });
  await assert.rejects(readPolicy(m, { ...any, mode: 'once', expiresAt: seconds(any.at + ONCE_LIFETIME_MS) }), /signature does not verify/);
  await assert.rejects(verifyInvitePolicy(any, { account: m.owner.account, room: 'other' }), /invite is for a different room/);
});

test('a one-time invite for whoever comes first lasts exactly 24 hours at most; the others last 30 days', async () => {
  const m = await manager(), at = seconds(Date.now());
  const once = await m.issue({ mode: 'once' }, { at });
  assert.equal(once.policy.expiresAt - at, ONCE_LIFETIME_MS);
  await readPolicy(m, once.policy);
  // A shorter window is fine, one more second is not.
  await readPolicy(m, m.resign(once.policy, { expiresAt: at + 1000 }));
  await assert.rejects(readPolicy(m, m.resign(once.policy, { expiresAt: at + ONCE_LIFETIME_MS + 1000 })), /lasts 24 hours at most/);
  await assert.rejects(readPolicy(m, m.resign(once.policy, { at: at - 1 })), /lasts 24 hours at most/);
  await assert.rejects(m.issue({ mode: 'once' }, { at, expiresAt: at + 2 * ONCE_LIFETIME_MS }), /lasts 24 hours at most/);
  for (const who of [{ mode: 'anyone' }, forX()]) assert.equal((await m.issue(who, { at })).policy.expiresAt - at, INVITE_LIFETIME_MS);
});

test('an invite and its ticket end together: the policy cannot name another end or another ticket', async () => {
  const x = await invited({ mode: 'once' });
  await x.check();
  const { m, inv } = x;
  await assert.rejects(x.check(undefined, { policy: m.resign(inv.policy, { expiresAt: inv.policy.expiresAt - 60_000 }) }), /ticket does not end with this invite/);
  const other = await m.issue({ mode: 'anyone' });
  await assert.rejects(x.check(undefined, { policy: m.resign(inv.policy, { ticketCid: other.policy.ticketCid }) }), /ticket does not come from this invite/);
  await assert.rejects(x.check(undefined, { at: inv.policy.expiresAt + 1 }), (e) => e.code === 'expired');
  await assert.rejects(x.check(undefined, { at: inv.policy.at - 10 * 60_000 }), /dated before the invite/);
  // A manager whose approval ends sooner makes an invite that ends with it.
  const short = await m.owner.delegate(didOfSeed(m.key), [{ path: 'rooms/', abilities: MANAGER }], { expiresAt: Date.now() + 3_600_000 });
  const soon = await m.issue(forX(), { proof: short });
  assert.ok(soon.policy.expiresAt <= Date.now() + 3_600_000);
  await readPolicy(m, soon.policy);
});

test('a wallet given for another chain is the same wallet on Ethereum mainnet, and a policy holds only that form', async () => {
  const w = wallet(), address = w.key.address, mainnet = `did:pkh:eip155:1:${address.toLowerCase()}`;
  for (const raw of [address, address.toLowerCase(), `did:pkh:eip155:1:${address}`, `did:pkh:eip155:8453:${address}`]) {
    assert.equal(canonicalWallet(raw), mainnet);
    assert.deepEqual(recipientOf('wallet', raw), { kind: 'wallet', value: mainnet });
  }
  const m = await manager(), { policy } = await m.issue({ mode: 'for', recipient: recipientOf('wallet', `did:pkh:eip155:8453:${address}`) });
  assert.equal(policy.recipient.value, mainnet);
  for (const value of [`did:pkh:eip155:8453:${address.toLowerCase()}`, `did:pkh:eip155:10:${address.toLowerCase()}`, `did:pkh:eip155:1:${address}`, address.toLowerCase(), 'did:pkh:solana:x:y'])
    await assert.rejects(readPolicy(m, m.resign(policy, { recipient: { kind: 'wallet', value } })), /malformed invite recipient/);
  for (const raw of [`0x${'0'.repeat(40)}`, '0x12', 'alice.eth']) assert.equal(canonicalWallet(raw), undefined);
});

test('a recipient is text in its one form, and is shown without the ID of an account', () => {
  const bad = [['x', '0123'], ['x', '@alice'], ['x', '1'.repeat(21)], ['x', ' 1'], ['email', 'bob'], ['email', '+x@example.com'], ['email', 'bob@localhost'], ['email', 'böb@example.com'], ['did', 'did:key:zabc'], ['did', 'did:web:example.com']];
  for (const [kind, raw] of bad) assert.throws(() => recipientOf(kind, raw), /malformed invite recipient/, `${kind} ${raw}`);
  assert.equal(validRecipient({ kind: 'x', value: 123 }), false);
  assert.equal(validRecipient({ kind: 'email', value: 'Bob@example.com' }), false);
  const w = wallet();
  assert.equal(describeRecipient(recipientOf('x', X_ID)), 'X account');
  assert.match(describeRecipient(recipientOf('wallet', w.account)), /^0x[0-9a-f]{4}…[0-9a-f]{4}$/);
  assert.equal(describeRecipient(recipientOf('email', 'Bob@example.com')), 'bob@example.com');
});

// ---------- X ----------
for (const [name, postEvidence] of [['a post', POST], ['a sign-in, whose post evidence is null', null]]) {
  test(`an X account joins with a credential from ${name}, and shows only its account ID`, async () => {
    const issuer = testIssuer(), x = await invited(forX());
    const credential = issuer.x(xClaims(X_ID, { postEvidence }), x.guest);
    const proof = credentialProof(x.binding, { credential, holderSeed: x.device });
    await x.check(proof, { recipients: issuer.recipients });
    const shown = proof.evidence.credential.split('~').slice(1, -1).map((d) => JSON.parse(Buffer.from(d, 'base64url'))[1]);
    assert.deepEqual(shown, ['xAccountId']);
    assert.ok(proofExpiry(proof) - Date.now() <= 600_000);
    // The whole credential, as the issuer returns it, verifies as well.
    assert.equal(issuer.recipients['tinycloud.x-verification/v2']({ credential, holder: x.guest, at: Date.now() }), X_ID);
  });
}

test('an X invite follows the account ID: the same handle with another ID does not join, a new handle with the same ID does', async () => {
  const issuer = testIssuer(), x = await invited(forX());
  const proof = (id, handle) => credentialProof(x.binding, { credential: issuer.x(xClaims(id, { handle }), x.guest), holderSeed: x.device });
  await assert.rejects(x.check(proof('1234567891', 'alice'), { recipients: issuer.recipients }), /credential is for a different X account/);
  await x.check(proof(X_ID, 'alice_renamed'), { recipients: issuer.recipients });
  // An ID is text: a number, or digits written another way, is never an account.
  for (const id of [Number(X_ID), `0${X_ID}`, `${X_ID} `, null]) await assert.rejects(x.check(proof(id, 'alice'), { recipients: issuer.recipients }), /does not disclose xAccountId/);
});

test('an X credential counts only as the pinned issuer makes it: type, version, digest, issuer, key and algorithm', async () => {
  const issuer = testIssuer(), x = await invited(forX());
  const verify = (o = {}, holder = x.guest) => issuer.recipients['tinycloud.x-verification/v2']({ credential: issuer.x(xClaims(X_ID), x.guest, o), holder, at: o.now ?? Date.now() });
  assert.equal(verify(), X_ID);
  const other = [
    [{ over: { descriptorDigest: 'A'.repeat(43) } }, /of another type/], [{ over: { vct: 'opencredentials.x-verification/v1' } }, /of another type/],
    [{ over: { profile: 'tinycloud.x-verification/v1' } }, /of another type/], [{ over: { profileVersion: 2 } }, /of another type/],
    [{ over: { iss: 'did:web:issuer.example' } }, /from another issuer/], [{ header: { kid: 'did:web:issuer.example#controller' } }, /unknown header/],
    [{ header: { alg: 'ES256' } }, /unknown header/], [{ header: { alg: 'none' } }, /unknown header/], [{ header: { typ: 'JWT' } }, /unknown header/], [{ header: { crit: ['x'] } }, /unknown header/],
    [{ over: { sub: didOfSeed(seed()) } }, /belongs to another key/], [{ over: { holderBinding: { did: x.guest, signingDomain: 'other' } } }, /belongs to another key/],
    [{ over: { exp: Math.floor(Date.now() / 1000) + 3600 } }, /malformed window/], [{ over: { jti: '' } }, /has no id/], [{ over: { xAccountId: X_ID } }, /malformed claims/],
    [{ now: Date.now() + 601_000 }, /has expired/], [{ now: Date.now() - 3_600_000 }, /not valid yet/],
  ];
  for (const [o, message] of other) assert.throws(() => verify(o), message, JSON.stringify(o));
  // The built-in check holds the issuer's own key, so this issuer's credentials are not its.
  const proof = credentialProof(x.binding, { credential: issuer.x(xClaims(X_ID), x.guest), holderSeed: x.device });
  await assert.rejects(x.check(proof), /not signed by its issuer/);
  assert.equal(X_VERIFICATION_PROFILE.descriptorDigest, 'MjRPMmSezD9lcS1dmWgJCE-755fHwmy_g56nO0BQXxY');
  assert.deepEqual(CREDENTIAL_ISSUER, { issuer: 'did:web:issuer.credentials.org', kid: 'did:web:issuer.credentials.org#controller', publicKey: 'eEJI4xEobto4HtQ7Pg9R1vBOwcpfGRTlXDG5QfqLnGQ' });
  const anotherKey = issuedCredentialVerifier(X_VERIFICATION_PROFILE, testIssuer().key);
  assert.throws(() => anotherKey({ credential: issuer.x(xClaims(X_ID), x.guest), holder: x.guest, at: Date.now() }), /not signed by its issuer/);
});

test('a disclosure the issuer did not sign, or one that comes twice, is refused', async () => {
  const issuer = testIssuer(), holder = didOfSeed(seed()), verify = (credential) => issuer.recipients['tinycloud.x-verification/v2']({ credential, holder, at: Date.now() });
  const good = issuer.x(xClaims(X_ID), holder), [jwt, ...rest] = good.split('~');
  const added = Buffer.from(JSON.stringify(['salt', 'xAccountId', '999'])).toString('base64url');
  assert.throws(() => verify(`${jwt}~${added}~`), /malformed claims/);
  assert.throws(() => verify([jwt, rest[2], rest[2], ''].join('~')), /malformed claims/);
  assert.throws(() => verify(`${jwt}~`), /does not disclose xAccountId/);
  assert.throws(() => verify(`${good}eyJ`), /is malformed/);
  const [h, p, s] = jwt.split('.'), payload = JSON.parse(Buffer.from(p, 'base64url'));
  const changed = Buffer.from(JSON.stringify({ ...payload, exp: payload.exp - 1 })).toString('base64url');
  assert.throws(() => verify([`${h}.${changed}.${s}`, ...rest].join('~')), /not signed by its issuer/);
});

// ---------- a proof is for one join ----------
const ONLY = /must show who the invite is for, and nothing else/, b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
const KINDS = {
  email: { recipient: recipientOf('email', 'bob@example.com'), credential: (issuer, holder, value = 'bob@example.com') => issuer.email(emailClaims(value), holder), wrong: /is for a different address/ },
  'email-key-held': { recipient: recipientOf('email', 'bob@example.com'), credential: (issuer, holder, value = 'bob@example.com') => issuer.emailKeyHeld({ email: value, emailDomain: value.split('@')[1] }, holder), wrong: /is for a different address/ },
  x: { recipient: recipientOf('x', X_ID), credential: (issuer, holder, value = X_ID) => issuer.x(xClaims(value), holder), wrong: /is for a different X account/ },
};
for (const [name, k] of Object.entries(KINDS)) {
  const { kind } = k.recipient;
  test(`an ${name} credential copied to another device does not join`, async () => {
    const issuer = testIssuer(), x = await invited({ mode: 'for', recipient: k.recipient }), recipients = issuer.recipients;
    const credential = k.credential(issuer, x.guest), proof = credentialProof(x.binding, { credential, holderSeed: x.device });
    await x.check(proof, { recipients });
    // The proof as it is, from another device.
    const thief = seed(), other = didOfSeed(thief);
    await assert.rejects(x.check(proof, { recipients, guest: other }), /not bound to this join/);
    // The credential with a fresh signature by the other device's own key.
    const binding = { ...x.binding, guest: other };
    await assert.rejects(x.check(credentialProof(binding, { credential, holderSeed: thief }), { recipients, guest: other }), /belongs to another key|not the expected holder key/);
    const claimed = { ...proof, evidence: { ...credentialProof(binding, { credential, holderSeed: thief }).evidence, holder: x.guest } };
    await assert.rejects(x.check(claimed, { recipients, guest: other }), /not bound to this join/);
  });

  test(`an ${name} proof made for another room, invite or recipient does not join`, async () => {
    const issuer = testIssuer(), x = await invited({ mode: 'for', recipient: k.recipient }), recipients = issuer.recipients;
    const credential = k.credential(issuer, x.guest), second = await x.m.issue({ mode: 'for', recipient: k.recipient });
    for (const change of [{ room: 'other' }, { inviteId: second.policy.inviteId }]) {
      await assert.rejects(x.check(credentialProof({ ...x.binding, ...change }, { credential, holderSeed: x.device }), { recipients }), /not bound to this join/);
    }
    const value = kind === 'x' ? '999' : 'eve@example.com', binding = { ...x.binding, recipient: { kind, value } };
    await assert.rejects(x.check(credentialProof(binding, { credential, holderSeed: x.device }), { recipients }), /proof is for a different/);
    const mine = k.credential(issuer, x.guest, value);
    await assert.rejects(x.check(credentialProof(x.binding, { credential: mine, holderSeed: x.device }), { recipients }), k.wrong);
  });

  test(`an ${kind} invite takes only an ${kind} proof, whole and without anything else in it (${name})`, async () => {
    const issuer = testIssuer(), x = await invited({ mode: 'for', recipient: k.recipient }), o = { recipients: issuer.recipients };
    const proof = credentialProof(x.binding, { credential: k.credential(issuer, x.guest), holderSeed: x.device });
    await assert.rejects(x.check(undefined, o), /invite needs an? .* proof/);
    await assert.rejects(x.check({ ...proof, note: 'hi' }, o), /malformed proof/);
    await assert.rejects(x.check({ ...proof, evidence: { ...proof.evidence, handle: 'alice' } }, o), /malformed proof/);
    await assert.rejects(x.check({ ...proof, evidence: { ...proof.evidence, type: 'tinycloud.phone/v1' } }, o), /does not fit the invite/);
    // Every claim of the credential, rightly bound to this join: it is not for the room to see.
    const { evidence } = proof, bind = (credential) => ({ ...proof, evidence: { ...evidence, credential, binding: Buffer.from(ed25519.sign(holderBindingMessage(x.binding, credential), x.device)).toString('base64url') } });
    await x.check(bind(evidence.credential), o);
    const [jwt, shown] = evidence.credential.split('~');
    for (const credential of [`${jwt}~`, `${jwt}~${shown}~${shown}~`, `${jwt}~${b64(['salt', 'other', '1'])}~`]) await assert.rejects(x.check(bind(credential), o), ONLY);
    if (name !== 'email') await assert.rejects(x.check(bind(k.credential(issuer, x.guest)), o), ONLY);
    const w = wallet();
    await assert.rejects(x.check({ kind, identifier: proof.identifier, evidence: { type: 'wallet-signature', signature: await w.key.signMessage({ message: walletProofMessage(x.binding) }) } }, o), /malformed wallet proof/);
    const wrongKind = KINDS[kind === 'x' ? 'email' : 'x'];
    assert.throws(() => credentialProof(x.binding, { credential: wrongKind.credential(issuer, x.guest), holderSeed: x.device }), /this invite needs an? .* proof/);
  });
}

test('a device invite takes that device and no other, and no proof beside it', async () => {
  const device = await newDevice(), other = await newDevice(), x = await invited({ mode: 'for', recipient: recipientOf('did', device.id) });
  await x.check(undefined, { guest: device.id });
  await assert.rejects(x.check(undefined, { guest: other.id }), /invite is for a different device/);
  await assert.rejects(x.check({ kind: 'did', identifier: device.id, evidence: {} }, { guest: device.id }), /needs no proof/);
});

test('a wallet invite takes the wallet\'s signature for this join, whichever chain the wallet was given for', async () => {
  const w = wallet(8453), x = await invited({ mode: 'for', recipient: recipientOf('wallet', w.did) });
  const sign = async (binding, by = w) => walletProof(binding, await by.key.signMessage({ message: walletProofMessage(binding) }));
  assert.match(x.binding.recipient.value, /^did:pkh:eip155:1:0x[0-9a-f]{40}$/);
  await x.check(await sign(x.binding));
  await assert.rejects(x.check(await sign(x.binding, wallet())), /wallet proof does not verify/);
  for (const change of [{ room: 'other' }, { inviteId: 'iv0000000000000000000000' }, { guest: didOfSeed(seed()) }]) await assert.rejects(x.check(await sign({ ...x.binding, ...change })), /wallet proof does not verify/);
  for (const field of ['inviteId', 'room', 'guest']) assert.ok(walletProofMessage(x.binding).includes(x.binding[field]));
});

// ---------- credentials an account holds ----------
const HELD = {
  email: { recipient: KINDS.email.recipient, make: (issuer, w, value = 'bob@example.com') => issuer.emailHeld({ email: value, emailDomain: value.split('@')[1] }, w.did), other: 'eve@example.com', wrong: /is for a different address/ },
  x: { recipient: KINDS.x.recipient, make: (issuer, w, value = X_ID) => issuer.xHeld({ xAccountId: value, xHandle: 'alice', verificationMethod: 'oauth2' }, w.did), other: '999', wrong: /is for a different X account/ },
};
for (const [kind, h] of Object.entries(HELD)) {
  test(`an account presents its ${kind} credential for one join`, async () => {
    const issuer = testIssuer(), w = wallet(), x = await invited({ mode: 'for', recipient: h.recipient }), recipients = issuer.recipients;
    const credential = h.make(issuer, w), proof = await presented(w, x.binding, credential);
    await x.check(proof, { recipients });
    assert.ok(proofExpiry(proof) - Date.now() <= 180_000);
    // Copied to another device, invite or room.
    const guest = didOfSeed(seed());
    await assert.rejects(x.check(proof, { recipients, guest }), /presented for another join/);
    for (const change of [{ guest }, { room: 'other' }, { inviteId: 'iv0000000000000000000000' }]) await assert.rejects(x.check(await presented(w, { ...x.binding, ...change }, credential), { recipients }), /presented for another join/);
    // Another site, another account, a proof for someone else.
    await assert.rejects(x.check(await presented(w, x.binding, credential, { audience: 'app.example.com' }), { recipients }), /not presented for this join/);
    await assert.rejects(x.check(await presented(w, x.binding, credential, { audience: 'cli.tinycloud.xyz' }), { recipients }), /not presented for this join/);
    await assert.rejects(x.check(await presented(w, x.binding, credential, { signer: wallet() }), { recipients }), /credential does not verify/);
    await assert.rejects(x.check(await presented(w, x.binding, h.make(issuer, w, h.other)), { recipients }), h.wrong);
    // The credential in it cannot be exchanged.
    const swapped = { ...proof, evidence: { ...proof.evidence, credential: (await present(w, x.binding, h.make(issuer, w))).sdJwt } };
    await assert.rejects(x.check(swapped, { recipients }), /not presented for this join/);
    await assert.rejects(x.check(proof), /credential does not verify/);
  });

  test(`a presented ${kind} credential counts for the three minutes the account confirmed`, async () => {
    const issuer = testIssuer(), w = wallet(), x = await invited({ mode: 'for', recipient: h.recipient }), recipients = issuer.recipients;
    const credential = h.make(issuer, w), from = seconds(Date.now()) + 60_000;
    const proof = await presented(w, x.binding, credential, { at: from });
    const check = (p, at) => checkRecipientProof(p, x.binding, { at, recipients });
    check(proof, from); check(proof, from + 179_999);
    for (const at of [from + 180_000, from - 1]) assert.throws(() => check(proof, at), /not presented for this join|too old/);
    // One that would be good for longer is not taken at all.
    const long = await presented(w, x.binding, credential, { at: from, lifetime: 181 });
    assert.throws(() => check(long, from + 1_000), /confirm again/);
  });
}

test('a presentation that shows more than the recipient is refused where it is made and by every member', async () => {
  const issuer = testIssuer(), w = wallet(), x = await invited(forX()), o = { recipients: issuer.recipients }, credential = HELD.x.make(issuer, w);
  await x.check(presentedProof(x.binding, await present(w, x.binding, credential)), o);
  for (const shows of [['xAccountId', 'xHandle'], ['xHandle'], ['xAccountId', 'verificationMethod']]) {
    const { sdJwt, siwe } = await present(w, x.binding, credential, { shows });
    assert.throws(() => presentedProof(x.binding, { sdJwt, siwe }), ONLY);
    await assert.rejects(x.check({ kind: 'x', identifier: X_ID, evidence: { type: 'tinycloud.x-held/v1', credential: sdJwt, siwe } }, o), ONLY);
  }
  // It ends after the recipient: nothing follows, and it is not cut off.
  for (const change of [(s) => `${s}e30.e30.c2ln`, (s) => `${s}~`, (s) => s.replace(/~$/, '')]) {
    const { sdJwt, siwe } = await present(w, x.binding, credential, { change });
    assert.notEqual(sdJwt, (await present(w, x.binding, credential)).sdJwt);
    assert.throws(() => presentedProof(x.binding, { sdJwt, siwe }), ONLY);
    await assert.rejects(x.check({ kind: 'x', identifier: X_ID, evidence: { type: 'tinycloud.x-held/v1', credential: sdJwt, siwe } }, o), ONLY);
  }
});

test('an email credential a key holds counts for its year, for that key, as the pinned issuer makes it', async () => {
  const issuer = testIssuer(), x = await invited({ mode: 'for', recipient: KINDS.email.recipient }), at = Date.now(), DAY = 86_400_000;
  const verify = (o = {}, holder = x.guest) => issuer.recipients['tinycloud.email-key-held/v1']({ credential: issuer.emailKeyHeld({ email: 'bob@example.com', emailDomain: 'example.com' }, x.guest, { at, ...o }), holder, at: o.now ?? at });
  assert.equal(verify(), 'bob@example.com');
  assert.equal(verify({ now: at + 364 * DAY }), 'bob@example.com');
  const other = didOfSeed(seed()), iat = Math.floor(at / 1000);
  const bad = [
    { now: at + 366 * DAY }, { now: at - DAY }, { over: { exp: iat + 800 * 86_400 } }, { over: { sub: other } }, { over: { cnf: undefined } }, { over: { cnf: { jwk: { crv: 'Ed25519', kty: 'OKP', x: 'A'.repeat(43) } } } },
    { over: { holderBinding: { did: x.guest, signingDomain: 'tinycloud.credentials/account-binding/v1' } } }, { over: { holderBinding: { did: other, signingDomain: 'tinycloud.credentials/key-binding/v1' } } },
    { over: { iss: 'did:web:issuer.example' } }, { over: { profile: 'tinycloud.email-held/v1' } }, { over: { profileVersion: 2 } }, { over: { vct: 'opencredentials.x-account/v1' } }, { over: { status: { method: 'list' } } },
    { header: { alg: 'none' } }, { header: { kid: 'did:web:issuer.example#controller' } },
  ];
  for (const o of bad) assert.throws(() => verify(o), undefined, JSON.stringify(o));
  assert.throws(() => verify({}, other));
  const proof = credentialProof(x.binding, { credential: issuer.emailKeyHeld(emailClaims('bob@example.com'), x.guest), holderSeed: x.device });
  // The built-in check holds the issuer's own key, so this issuer's credentials are not its.
  await assert.rejects(x.check(proof), /credential does not verify/);
  assert.equal(proofExpiry(proof), JSON.parse(Buffer.from(proof.evidence.credential.split('.')[1], 'base64url')).exp * 1000);
});

test('what is signed for a join is fixed text, with the invite, room, device and recipient in it', () => {
  const binding = { inviteId: 'iv0123456789abcdefghijkl', room: 'team', guest: 'did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp', recipient: { kind: 'x', value: '1234567890' } };
  // SHA-256 of "xyz.tinycloud.courier/mls/v4/join-proof" and the five values, one per line.
  assert.equal(joinNonce(binding), 'c5df007c7975d8a04e2d1a408877fd4ef3f40b41ce67264afc5e247286422b25');
  assert.equal(new TextDecoder().decode(holderBindingMessage(binding, 'eyJhbGciOiJFZERTQSJ9.e30.c2ln~WyJzIiwieEFjY291bnRJZCIsIjEyMzQ1Njc4OTAiXQ~')), [
    'xyz.tinycloud.courier/mls/v4/holder-binding', 'iv0123456789abcdefghijkl', 'team', 'did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp', 'x', '1234567890',
    'btTXrA5_UOEdsV1CE-k1YqwxZWdB7UBKAFAuIAjiMB4'].join('\n'));
  const value = 'did:pkh:eip155:1:0x00000000000000000000000000000000000000aa';
  assert.equal(walletProofMessage({ ...binding, recipient: { kind: 'wallet', value } }), `Join a TinyCloud Courier room

This proves the invite is for this wallet. It costs nothing and gives no access to the wallet.

Version: 4
Invite: iv0123456789abcdefghijkl
Room: team
Device: did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp
Recipient kind: wallet
Recipient: ${value}`);
  // Each value counts, the recipient's too.
  const nonces = [binding, { ...binding, inviteId: 'iv1' }, { ...binding, room: 'other' }, { ...binding, guest: 'did:key:z1' }, { ...binding, recipient: { kind: 'x', value: '999' } }, { ...binding, recipient: { kind: 'email', value: '1234567890' } }].map(joinNonce);
  assert.equal(new Set(nonces).size, nonces.length);
});

test('a confirmation from a clock a little ahead joins, dated at its own start; one further ahead does not', async () => {
  const x = await oneTimeRoom('email'), w = wallet(), link = await openLink(x.node, x.inv.url);
  const join = async (ahead) => {
    const binding = { inviteId: x.inv.inviteId, room: x.room, guest: x.one.key.did, recipient: KINDS.email.recipient };
    const recipient = await presented(w, binding, HELD.email.make(x.issuer, w), { at: Date.now() + ahead });
    await x.one.rooms.join(link, { recipient });
    return recipient;
  };
  const writes = x.node.writes.length;
  await assert.rejects(join(6 * 60_000), (e) => e.code === 'proof');
  assert.equal(x.node.writes.length, writes);
  const start = proofStart(await join(2 * 60_000));
  assert.ok(start > Date.now() + 60_000);
  const joined = [...x.node.store.values()].flatMap((v) => { try { const r = JSON.parse(v); return r.kind === 'external' ? [r] : []; } catch { return []; } });
  assert.deepEqual(joined.map((r) => r.auth.at), [start]);
  // The others take the join, and go on from there.
  await settle(x.a, x.one);
  await x.a.rooms.send(x.room, 'hello');
  await settle(x.a, x.one);
  assert.equal(x.a.rooms.snapshot().rooms[0].members.length, 2);
  assert.ok(JSON.stringify(x.one.rooms.snapshot()).includes('hello'));
});

// ---------- one use ----------
/** For each kind: an invite of `a`'s room, and a guest that can join with it. Two guests share what they can share. */
async function oneTimeRoom(kind) {
  const issuer = testIssuer(), node = memoryNode(), owner = wallet(), recipients = issuer.recipients, w = wallet();
  const a = await person(node, { owner, name: 'A', recipients }), room = await a.rooms.createRoom('Team');
  const one = await person(node, { name: 'One', recipients }), two = await person(node, { name: 'Two', recipients });
  const who = { once: { mode: 'once' }, did: to(one.key.did), email: to('bob@example.com'), x: to(`x:${X_ID}`), wallet: to(w.account) }[kind];
  const inv = await a.rooms.invite(room, who);
  const proofOf = async (p) => {
    const binding = { inviteId: inv.inviteId, room, guest: p.key.did, recipient: who.recipient };
    if (kind === 'email' || kind === 'x') return credentialProof(binding, { credential: KINDS[kind].credential(issuer, p.key.did), holderSeed: p.key.seed });
    if (kind === 'wallet') return walletProof(binding, await w.key.signMessage({ message: walletProofMessage(binding) }));
    return undefined;
  };
  const join = async (p, link) => { const recipient = await proofOf(p); return p.rooms.join(link, recipient ? { recipient } : {}); };
  return { issuer, node, a, one, two, inv, room, join };
}
for (const kind of ['once', 'did', 'email', 'x', 'wallet']) test(`an invite of kind ${kind} is used up by the first device that joins`, async () => {
  const x = await oneTimeRoom(kind), link = await openLink(x.node, x.inv.url);
  assert.equal((await x.a.rooms.invites())[0].state, 'active');
  if (kind === 'did') await assert.rejects(x.join(x.two, link), /different device/);
  await x.join(x.one, link);
  // The link was opened before the first join, and the second guest has a proof of its own.
  const writes = x.node.writes.length;
  await assert.rejects(x.join(x.two, link), /already used/);
  assert.equal(x.node.writes.length, writes);
  await settle(x.a, x.one);
  assert.equal((await x.a.rooms.invites())[0].state, 'used');
  assert.deepEqual(x.a.rooms.snapshot().rooms[0].members.length, 2);
  await assert.rejects(openLink(x.node, x.inv.url), (e) => ['used', 'inactive'].includes(e.problem));
});

test('looking at a link never uses it', async () => {
  const x = await oneTimeRoom('once');
  const before = x.node.writes.length;
  for (let i = 0; i < 3; i++) await openLink(x.node, x.inv.url);
  assert.equal(x.node.writes.length, before);
  await settle(x.a);
  assert.equal((await x.a.rooms.invites())[0].state, 'active');
  await x.join(x.two, await openLink(x.node, x.inv.url));
});
