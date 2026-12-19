import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyCapabilityProof,
  CapabilityError,
  MANAGER_ABILITIES,
  authDigest,
  buildReCapStatement,
  proofFromSiweSession,
} from '../dist/mls/capabilities.js';
import { SiweMessage } from '@tinycloud/sdk-core';
import { base64urlnopad } from '@scure/base';
import {
  makeWallet,
  makeEd25519Key,
  makeRootProof,
  attenuateProof,
  cleanProof,
} from './support/capabilities.mjs';

test('verifies wallet-signed SIWE CACAO root proof and 0..4 UCAN hops', async () => {
  const wallet = makeWallet(1);
  const k0 = makeEd25519Key();
  const now = Date.now();
  const root = makeRootProof(wallet, k0.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now, ttlMs: 30 * 86_400_000 });

  const v0 = await verifyCapabilityProof(cleanProof(root), {
    account: wallet.account,
    room: 'ch_room1',
    ability: 'room.create',
    signerDid: k0.did,
    atMs: now + 1000,
  });
  assert.equal(v0.ok, true);
  assert.equal(v0.cids.length, 1);

  // Chain 4 hops: k0 -> k1 -> k2 -> k3 -> k4, narrowing to single room and invite.issue
  const k1 = makeEd25519Key();
  const k2 = makeEd25519Key();
  const k3 = makeEd25519Key();
  const k4 = makeEd25519Key();
  const h1 = attenuateProof(root, k0, k1.did, [{ path: 'rooms/', abilities: ['room.admit', 'invite.issue'] }], { expMs: now + 20 * 86_400_000 });
  const h2 = attenuateProof(h1, k1, k2.did, [{ path: 'rooms/ch_room1', abilities: ['room.admit', 'invite.issue'] }], { parentCid: h1._lastCid, expMs: now + 15 * 86_400_000 });
  const h3 = attenuateProof(h2, k2, k3.did, [{ path: 'rooms/ch_room1', abilities: ['invite.issue'] }], { parentCid: h2._lastCid, expMs: now + 10 * 86_400_000 });
  const h4 = attenuateProof(h3, k3, k4.did, [{ path: 'rooms/ch_room1', abilities: ['invite.issue'] }], { parentCid: h3._lastCid, expMs: now + 5 * 86_400_000, terminal: true });

  const v4 = await verifyCapabilityProof(cleanProof(h4), {
    account: wallet.account,
    room: 'ch_room1',
    ability: 'invite.issue',
    signerDid: k4.did,
    atMs: now + 1000,
  });
  assert.equal(v4.ok, true);
  assert.equal(v4.cids.length, 5);

  // 5th hop rejected (hop limit is 4)
  const k5 = makeEd25519Key();
  const h5 = attenuateProof(h4, k4, k5.did, [{ path: 'rooms/ch_room1', abilities: ['invite.issue'] }], { parentCid: h4._lastCid, expMs: now + 2 * 86_400_000 });
  await assert.rejects(
    verifyCapabilityProof(cleanProof(h5), { account: wallet.account, room: 'ch_room1', ability: 'invite.issue', signerDid: k5.did, atMs: now + 1000 }),
    (e) => e instanceof CapabilityError && e.code === 'hop-limit',
  );
});

test('strict least privilege: room.create + invite.issue never grants room.remove', async () => {
  const wallet = makeWallet(1);
  const dev = makeEd25519Key();
  const now = Date.now();
  const proof = makeRootProof(wallet, dev.did, [{ path: 'rooms/', abilities: ['room.create', 'invite.issue'] }], { now });
  await assert.rejects(
    verifyCapabilityProof(cleanProof(proof), { account: wallet.account, room: 'ch_1', ability: 'room.remove', signerDid: dev.did, atMs: now + 100 }),
    (e) => e instanceof CapabilityError && e.code === 'unauthorized',
  );
});

test('rejects terminal hop attenuation, widening, monotonic expiry violation, and revoked CIDs', async () => {
  const wallet = makeWallet(1);
  const k0 = makeEd25519Key();
  const k1 = makeEd25519Key();
  const k2 = makeEd25519Key();
  const now = Date.now();
  const root = makeRootProof(wallet, k0.did, [{ path: 'rooms/', abilities: ['room.admit', 'invite.issue'] }], { now, ttlMs: 10 * 86_400_000 });

  // Terminal parent cannot be attenuated
  const term = attenuateProof(root, k0, k1.did, [{ path: 'rooms/ch_1', abilities: ['room.admit'] }], { expMs: now + 5 * 86_400_000, terminal: true });
  const afterTerm = attenuateProof(term, k1, k2.did, [{ path: 'rooms/ch_1', abilities: ['room.admit'] }], { parentCid: term._lastCid, expMs: now + 2 * 86_400_000 });
  await assert.rejects(
    verifyCapabilityProof(cleanProof(afterTerm), { account: wallet.account, room: 'ch_1', ability: 'room.admit', signerDid: k2.did, atMs: now + 1000 }),
    (e) => e instanceof CapabilityError && e.code === 'terminal',
  );

  // Widening ability rejected
  const widened = attenuateProof(root, k0, k1.did, [{ path: 'rooms/', abilities: ['room.remove'] }], { expMs: now + 5 * 86_400_000 });
  await assert.rejects(
    verifyCapabilityProof(cleanProof(widened), { account: wallet.account, room: 'ch_1', ability: 'room.remove', signerDid: k1.did, atMs: now + 1000 }),
    (e) => e instanceof CapabilityError && e.code === 'unauthorized',
  );

  // Child expiry exceeding parent rejected
  const tooLong = attenuateProof(root, k0, k1.did, [{ path: 'rooms/', abilities: ['room.admit'] }], { expMs: now + 20 * 86_400_000 });
  await assert.rejects(
    verifyCapabilityProof(cleanProof(tooLong), { account: wallet.account, room: 'ch_1', ability: 'room.admit', signerDid: k1.did, atMs: now + 1000 }),
    (e) => e instanceof CapabilityError && e.code === 'invalid-proof',
  );

  // Revoked CID rejected
  await assert.rejects(
    verifyCapabilityProof(cleanProof(term), {
      account: wallet.account,
      room: 'ch_1',
      ability: 'room.admit',
      signerDid: k1.did,
      atMs: now + 1000,
      revokedCids: new Set([term._lastCid]),
    }),
    (e) => e instanceof CapabilityError && e.code === 'revoked',
  );

  // Root CACAO > 90 days rejected
  const over90 = makeRootProof(wallet, k0.did, [{ path: 'rooms/', abilities: ['room.create'] }], { now, ttlMs: 91 * 86_400_000 });
  await assert.rejects(
    verifyCapabilityProof(cleanProof(over90), { account: wallet.account, ability: 'room.create', signerDid: k0.did, atMs: now + 1000 }),
    (e) => e instanceof CapabilityError && e.code === 'invalid-proof',
  );

  // authDigest is deterministic regardless of key insertion order
  const d1 = await authDigest({ b: 2, a: 1 });
  const d2 = await authDigest({ a: 1, b: 2 });
  assert.deepEqual(d1, d2);
});

test('proofFromSiweSession builds verified 0-hop and 1-hop proofs matching CACAO CID', async () => {
  const wallet = makeWallet(7);
  const sess = makeEd25519Key();
  const device = makeEd25519Key();
  const now = Date.now();
  const issuedAt = new Date(now).toISOString();
  const expirationTime = new Date(now + 10 * 86_400_000).toISOString();
  const att = {
    [`${wallet.spaceId}/courier/rooms/`]: Object.fromEntries(MANAGER_ABILITIES.map((a) => [`tinycloud.courier/${a}`, [{}]])),
  };
  const recap = `urn:recap:${base64urlnopad.encode(new TextEncoder().encode(JSON.stringify({ att })))}`;
  const siweMsg = new SiweMessage({
    domain: 'courier.tinycloud.xyz',
    address: wallet.checksumAddress,
    statement: buildReCapStatement(att),
    uri: sess.did,
    version: '1',
    chainId: wallet.chainId,
    nonce: 'nonce12345678',
    issuedAt,
    expirationTime,
    resources: [recap],
  }).prepareMessage();
  const sigBytes = wallet.signEip191(siweMsg);
  const signature = '0x' + Buffer.from(sigBytes).toString('hex');
  const sessionKey = {
    kty: 'OKP',
    crv: 'Ed25519',
    x: base64urlnopad.encode(sess.pub),
    d: base64urlnopad.encode(sess.secret),
  };

  // 0-hop: signerDid === sessionDid
  const p0 = proofFromSiweSession({
    siwe: siweMsg,
    signature,
    sessionKey,
    account: wallet.account,
    spaceId: wallet.spaceId,
    signerDid: sess.did,
  });
  assert.equal(p0.chain.length, 0);
  const v0 = await verifyCapabilityProof(p0, {
    account: wallet.account,
    room: 'ch_abc',
    ability: 'room.create',
    signerDid: sess.did,
    atMs: now + 1000,
  });
  assert.equal(v0.ok, true);

  // 1-hop: signerDid === device.did (with expectedCid check)
  const p1 = proofFromSiweSession({
    siwe: siweMsg,
    signature,
    sessionKey: JSON.stringify(sessionKey),
    account: wallet.account,
    spaceId: wallet.spaceId,
    signerDid: device.did,
    expectedCid: p0.rootCid,
  });
  assert.equal(p1.chain.length, 1);
  const v1 = await verifyCapabilityProof(p1, {
    account: wallet.account,
    room: 'ch_abc',
    ability: 'room.post',
    signerDid: device.did,
    atMs: now + 1000,
  });
  assert.equal(v1.ok, true);
  assert.equal(v1.cids.length, 2);

  // Mismatched expectedCid throws
  assert.throws(
    () => proofFromSiweSession({
      siwe: siweMsg,
      signature,
      sessionKey,
      account: wallet.account,
      spaceId: wallet.spaceId,
      signerDid: sess.did,
      expectedCid: 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy',
    }),
    (e) => e instanceof CapabilityError && e.code === 'invalid-proof',
  );
});
