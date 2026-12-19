import assert from 'node:assert/strict';
import test from 'node:test';
import { ed25519 } from '@noble/curves/ed25519.js';
import {
  delegate, didKeyOf, verifyCapabilityProof, proofCids, authDigest, MAX_HOPS,
} from '../dist/mls/v2/capability.js';
import { wallet, MANAGER } from './support-v2.mjs';

const key = () => { const seed = ed25519.utils.randomSecretKey(); return { seed, did: didKeyOf(ed25519.getPublicKey(seed)) }; };
const check = (proof, account, holder, ability, room = 'team', at = Date.now(), revoked) =>
  verifyCapabilityProof(proof, { account, room, ability, holder, at, revoked });

test('a wallet CACAO grants each Room Manager ability on every room, and nothing it does not name', async () => {
  const w = wallet(); const d = key();
  const proof = await w.delegate(d.did, [{ path: 'rooms/', abilities: MANAGER }]);
  for (const a of MANAGER.filter((x) => x !== 'room.join')) assert.equal((await check(proof, w.account, d.did, a)).ability, a);
  // room.join on every room only lets the manager hand out tickets; a join itself names one room.
  await assert.rejects(check(proof, w.account, d.did, 'room.join'), /does not grant room.join/);
  await assert.rejects(check(proof, w.account, key().did, 'room.post'), /not delegated to the signing device/);
  await assert.rejects(check(proof, wallet().account, d.did, 'room.post'), /not signed by the room account/);
});

test('least privilege: room.create + invite.issue cannot remove or admit', async () => {
  const w = wallet(); const d = key();
  const proof = await w.delegate(d.did, [{ path: 'rooms/', abilities: ['room.create', 'invite.issue'] }]);
  await check(proof, w.account, d.did, 'room.create');
  await check(proof, w.account, d.did, 'invite.issue');
  await assert.rejects(check(proof, w.account, d.did, 'room.remove'), /does not grant room.remove/);
  await assert.rejects(check(proof, w.account, d.did, 'room.admit'), /does not grant room.admit/);
});

test('a single-room grant does not reach another room', async () => {
  const w = wallet(); const d = key();
  const proof = await w.delegate(d.did, [{ path: 'rooms/team', abilities: ['room.post'] }]);
  await check(proof, w.account, d.did, 'room.post', 'team');
  await assert.rejects(check(proof, w.account, d.did, 'room.post', 'team2'), /does not grant/);
});

test('UCAN hops attenuate, stay inside the parent window and are capped at four', async () => {
  const w = wallet(); const a = key(); const b = key();
  const root = await w.delegate(a.did, [{ path: 'rooms/', abilities: ['room.admit', 'invite.issue'] }]);
  const exp = Date.now() + 86_400_000;
  const hop = await delegate(root, { seed: a.seed, audience: b.did, account: w.account, grants: [{ path: 'rooms/team', abilities: ['room.admit'] }], expiresAt: exp });
  await check(hop, w.account, b.did, 'room.admit');
  await assert.rejects(check(hop, w.account, b.did, 'invite.issue'), /does not grant/);
  const wider = await delegate(root, { seed: a.seed, audience: b.did, account: w.account, grants: [{ path: 'rooms/', abilities: ['room.remove'] }], expiresAt: exp });
  await assert.rejects(check(wider, w.account, b.did, 'room.remove'), /grants more than its parent/);
  const mismatched = await delegate(root, { seed: key().seed, audience: b.did, account: w.account, grants: [{ path: 'rooms/team', abilities: ['room.admit'] }], expiresAt: exp });
  await assert.rejects(check(mismatched, w.account, b.did, 'room.admit'), /not issued by the previous audience/);
  let p = root, holder = a;
  for (let i = 0; i <= MAX_HOPS; i++) { const n = key(); p = await delegate(p, { seed: holder.seed, audience: n.did, account: w.account, grants: [{ path: 'rooms/team', abilities: ['room.admit'] }], expiresAt: exp }); holder = n; }
  await assert.rejects(check(p, w.account, holder.did, 'room.admit'), /more than 4 hops/);
});

test('invite.issue lets its holder mint a single-room room.join ticket', async () => {
  const w = wallet(); const m = key(); const inv = key();
  const root = await w.delegate(m.did, [{ path: 'rooms/', abilities: ['invite.issue'] }]);
  const ticket = await delegate(root, { seed: m.seed, audience: inv.did, account: w.account, grants: [{ path: 'rooms/team', abilities: ['room.join'] }], expiresAt: Date.now() + 3_600_000 });
  await check(ticket, w.account, inv.did, 'room.join', 'team');
  await assert.rejects(check(ticket, w.account, inv.did, 'room.join', 'other'), /does not grant/);
});

test('signed time decides expiry and revocation, so every member reaches the same answer', async () => {
  const w = wallet(); const d = key();
  const now = Date.now();
  const proof = await w.delegate(d.did, [{ path: 'rooms/', abilities: ['room.post'] }], { issuedAt: now - 60_000, expiresAt: now + 3_600_000 });
  await assert.rejects(check(proof, w.account, d.did, 'room.post', 'team', now + 7_200_000), /expired/);
  const [cid] = await proofCids(proof, w.account, now);
  const revoked = new Map([[cid, now]]);
  await check(proof, w.account, d.did, 'room.post', 'team', now - 1000, revoked);
  await assert.rejects(check(proof, w.account, d.did, 'room.post', 'team', now, revoked), /revoked/);
  await assert.rejects(w.delegate(d.did, [{ path: 'rooms/', abilities: ['room.post'] }], { expiresAt: now + 91 * 86_400_000 }).then((p) => check(p, w.account, d.did, 'room.post')), /longer than 90 days/);
});

test('a terminal root cannot be delegated further', async () => {
  const w = wallet(); const a = key(); const b = key();
  const root = await w.delegate(a.did, [{ path: 'rooms/', abilities: ['room.admit'] }], { terminal: true });
  await check(root, w.account, a.did, 'room.admit');
  const hop = await delegate(root, { seed: a.seed, audience: b.did, account: w.account, grants: [{ path: 'rooms/team', abilities: ['room.admit'] }], expiresAt: Date.now() + 3_600_000 });
  await assert.rejects(check(hop, w.account, b.did, 'room.admit'), /terminal/);
});

test('authDigest is order independent canonical JSON', () => {
  assert.deepEqual(authDigest({ b: 1, a: [2, { d: 3, c: 4 }] }), authDigest({ a: [2, { c: 4, d: 3 }], b: 1 }));
});
