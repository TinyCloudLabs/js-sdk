// MLS adapter tests. Defaults to ../dist/mls/mls.js; override with COURIER_MLS_MODULE (path relative to this test dir, or absolute).
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  clientStateDecoder, createCommit, decode, encode, mlsMessageEncoder, defaultProposalTypes,
  generateKeyPackage, getCiphersuiteImpl, defaultCredentialTypes, wireformats, protocolVersions,
} from 'ts-mls'
import {base64urlnopad} from '@scure/base'
import { MANAGER_ABILITIES } from '../dist/mls/capabilities.js'
import { makeWallet, makeEd25519Key, makeRootProof, cleanProof } from './support/capabilities.mjs'

const target = process.env.COURIER_MLS_MODULE ?? '../dist/mls/mls.js'
const mls = await import(new URL(target, import.meta.url).href)
const {device, deviceFromSeed, createGroup, add, remove, join, seal, open, advance, sign, verify, restoreUnpublished} = mls

const wallet = makeWallet(1)
const otherWallet = makeWallet(2)
const account = wallet.account
async function makeActor(count = 0, w = wallet, abilities = MANAGER_ABILITIES) {
  const k = makeEd25519Key()
  const d = await deviceFromSeed(k.secret, count)
  const proof = cleanProof(makeRootProof(w, k.did, [{ path: 'rooms/', abilities }]))
  return { d, k, proof }
}

const clone = (x) => JSON.parse(JSON.stringify(x))
const flip = (s, at = Math.floor(s.length / 2)) => s.slice(0, at) + (s[at] === 'A' ? 'B' : 'A') + s.slice(at + 1)

let walletSeq = 10
async function threeDevices(channel = 'general') {
  const w = makeWallet(walletSeq++)
  const [A, b, c] = await Promise.all([makeActor(2, w), device(3), device(3)])
  const a = A.d, proofA = A.proof
  let ga = (await createGroup(a, w.account, channel, proofA)).group
  const r1 = await add(ga, b.id, b.packages[0], proofA); ga = r1.group
  let gb = await join(b, w.account, channel, r1.welcome, r1.auth)
  const r2 = await add(ga, c.id, c.packages[1], proofA); ga = r2.group
  gb = await advance(gb, r2.commit, r2.auth)
  let gc = await join(c, w.account, channel, r2.welcome, r2.auth)
  return {a, proofA, b, c, ga, gb, gc, r1, r2}
}

test('device: did:key id, 12 single-use signed key packages, detached signatures', async () => {
  const d = await device(12)
  assert.match(d.id, /^did:key:z6Mk/)
  assert.equal(d.packages.length, 12)
  assert.equal(new Set(d.packages).size, 12)
  assert.doesNotThrow(() => JSON.stringify(d))
  const s = await sign(d, 'hello')
  assert.equal(await verify(d.id, 'hello', s), true)
  assert.equal(await verify(d.id, 'hellO', s), false)
  const other = await device(0)
  assert.equal(other.packages.length, 0)
  assert.equal(await verify(other.id, 'hello', s), false)
  assert.equal(await verify(d.id, 'hello', flip(s)), false)
  assert.equal(await verify('did:key:bogus', 'hello', s), false)
  assert.equal(await verify(d.id, 'hello', 'garbage'), false)
  await assert.rejects(device(-1))
  await assert.rejects(device(1.5))
  // device id must match its key
  await assert.rejects(sign({...d, id: other.id}, 'x'), /device id/)
})

test('three devices share an E2EE channel with authenticated senders', async () => {
  let {a, b, c, ga, gb, gc} = await threeDevices()
  for (const g of [ga, gb, gc]) {
    assert.deepEqual([...g.members].sort(), [a.id, b.id, c.id].sort())
    assert.equal(g.epoch, 2)
    assert.equal(g.channel, 'general')
  }
  let r = await seal(ga, 'from owner'); ga = r.group
  let o = await open(gb, r.packet); gb = o.group
  assert.deepEqual([o.sender, o.body], [a.id, 'from owner'])
  o = await open(gc, r.packet); gc = o.group
  assert.deepEqual([o.sender, o.body], [a.id, 'from owner'])
  r = await seal(gb, 'from b ✓'); gb = r.group
  o = await open(ga, r.packet); ga = o.group
  assert.deepEqual([o.sender, o.body], [b.id, 'from b ✓'])
  o = await open(gc, r.packet); gc = o.group
  assert.equal(o.sender, b.id)
  // consumed key packages are removed from the joining device in place
  assert.equal(b.packages.length, 2)
  assert.equal(c.packages.length, 2)
})

test('removal: removed member loses access and cannot post into the group', async () => {
  let {a, proofA, b, c, ga, gb, gc} = await threeDevices()
  const late = await seal(gc, 'sent by c before it learned of removal'); gc = late.group
  const rr = await remove(ga, c.id, proofA); ga = rr.group
  assert.deepEqual([...ga.members].sort(), [a.id, b.id].sort())
  gb = await advance(gb, rr.commit, rr.auth)
  assert.equal(gb.epoch, 3)
  const gcRemoved = await advance(gc, rr.commit, rr.auth)
  assert.deepEqual(gcRemoved.members, [])
  await assert.rejects(seal(gcRemoved, 'still here?'), /not an active member/)
  // old-epoch packet from a now-removed sender is refused
  await assert.rejects(open(ga, late.packet), /outside current epoch/)
  const r = await seal(ga, 'secret after removal'); ga = r.group
  const o = await open(gb, r.packet); gb = o.group
  assert.equal(o.body, 'secret after removal')
  await assert.rejects(open(gcRemoved, r.packet))
  await assert.rejects(remove(ga, a.id, proofA), /cannot remove/)
  await assert.rejects(remove(ga, c.id, proofA), /not a member/)
  await assert.rejects(remove(gb, a.id, proofA), /audience-mismatch|signerDid|capability/)
})

test('tampered packets, commits and welcomes fail closed without consuming state', async () => {
  const { d: a, proof: proofA } = await makeActor(0)
  const b = await device(2), c = await device(1)
  let ga = (await createGroup(a, account, 'ops', proofA)).group
  const r1 = await add(ga, b.id, b.packages[0], proofA); ga = r1.group
  await assert.rejects(join(b, account, 'ops', flip(r1.welcome), r1.auth))
  let gb = await join(b, account, 'ops', r1.welcome, r1.auth)
  const r = await seal(ga, 'payload'); ga = r.group
  await assert.rejects(open(gb, flip(r.packet)))
  await assert.rejects(open(gb, r.packet.slice(0, -4)))
  await assert.rejects(open(gb, r.packet.replace('cpk1.', 'ccm1.')), /expected packet/)
  const ok = await open(gb, r.packet); gb = ok.group // gb not consumed by the failures
  assert.equal(ok.body, 'payload')
  const r2 = await add(ga, c.id, c.packages[0], proofA); ga = r2.group
  await assert.rejects(advance(gb, flip(r2.commit), r2.auth))
  await assert.rejects(advance(gb, r.packet.replace('cpk1.', 'ccm1.'), r2.auth), /expected commit content/)
  // a packet is not a commit and a commit is not a packet
  await assert.rejects(open(gb, r2.commit.replace('ccm1.', 'cpk1.')), /expected application content/)
  gb = await advance(gb, r2.commit, r2.auth)
  assert.equal(gb.epoch, 2)
  // forged metadata: state claiming a different channel
  await assert.rejects(seal({...gb, channel: 'other'}, 'x'), /channel mismatch/)
  const w = JSON.parse(gb.state); w.channel = 'other'
  await assert.rejects(seal({...gb, channel: 'other', state: JSON.stringify(w)}, 'x'), /group binding/)
})

test('impersonation and substitution are rejected', async () => {
  const { d: a, proof: proofA } = await makeActor(0)
  const { d: m, proof: proofM } = await makeActor(2, otherWallet)
  const b = await device(2), c = await device(2)
  let ga = (await createGroup(a, account, 'team', proofA)).group
  // key package substitution: c's package presented as b
  await assert.rejects(add(ga, b.id, c.packages[0], proofA), /not bound to this id/)
  // forged key package: b's did as identity, signed by an unrelated key
  const cs = await getCiphersuiteImpl('MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519')
  const forged = await generateKeyPackage({credential: {credentialType: defaultCredentialTypes.basic, identity: new TextEncoder().encode(b.id)}, cipherSuite: cs})
  const forgedWire = 'ckp1.' + base64urlnopad.encode(encode(mlsMessageEncoder, {wireformat: wireformats.mls_key_package, version: protocolVersions.mls10, keyPackage: forged.publicPackage}))
  await assert.rejects(add(ga, b.id, forgedWire, proofA), /credential/)
  const r1 = await add(ga, b.id, b.packages[0], proofA); ga = r1.group
  // wrong account / wrong channel
  await assert.rejects(join(b, otherWallet.account, 'team', r1.welcome, r1.auth), /account|group|capability|mismatch/)
  await assert.rejects(join(b, account, 'other', r1.welcome, r1.auth), /different group|mismatch|capability/)
  // welcome not addressed to this device
  await assert.rejects(join(c, account, 'team', r1.welcome, r1.auth), /unused key package/)
  // mallory runs her own "team" group and welcomes b; b expects wallet account
  let gm = (await createGroup(m, otherWallet.account, 'team', proofM)).group
  const rm = await add(gm, b.id, b.packages[1], proofM)
  await assert.rejects(join(b, account, 'team', rm.welcome, rm.auth), /different group|account|capability|mismatch/)
  let gb = await join(b, account, 'team', r1.welcome, r1.auth)
  const r2 = await add(ga, c.id, c.packages[0], proofA); ga = r2.group
  gb = await advance(gb, r2.commit, r2.auth)
  let gc = await join(c, account, 'team', r2.welcome, r2.auth)
  // member without capability cannot change membership through the API
  await assert.rejects(add(gb, m.id, m.packages[0], proofA), /audience-mismatch|signerDid|capability/)
  // a raw MLS commit authored by unauthorized member b (valid MLS, wrong capability) is rejected by c
  const w = JSON.parse(gb.state)
  const state = decode(clientStateDecoder, base64urlnopad.decode(w.client))
  const ctx = {cipherSuite: cs, authService: {batchSize: 8, async validateCredentialBatch() { return {kind: 'ok'} }}}
  const rogue = await createCommit({context: ctx, state, extraProposals: [{proposalType: defaultProposalTypes.remove, remove: {removed: 0}}]})
  const rogueWire = 'ccm1.' + base64urlnopad.encode(encode(mlsMessageEncoder, rogue.commit))
  await assert.rejects(advance(gc, rogueWire, r2.auth), /rejected|capability|signature|authenticatedData|mismatch|unexpected/)
  // advance with wrong committer auth is refused (run after opening r.packet so ga stays at epoch 2 for open)
  const r = await seal(gc, 'c still fine'); gc = r.group
  const o = await open(ga, r.packet)
  assert.equal(o.sender, c.id)
  const r3 = await add(o.group, m.id, m.packages[0], proofA)
  await assert.rejects(advance(gc, r3.commit, { ...r3.auth, committer: b.id }), /audience-mismatch|signerDid|capability|mismatch|unexpected/)
})

test('reload: groups and devices survive JSON round trips', async () => {
  const { d: a, proof: proofA } = await makeActor(0)
  const b = await device(12)
  let ga = clone((await createGroup(a, account, 'persist', proofA)).group)
  const r1 = await add(ga, b.id, b.packages[5], proofA)
  ga = clone(r1.group)
  const bSaved = clone(b)
  let gb = clone(await join(b, account, 'persist', r1.welcome, r1.auth))
  assert.equal(b.packages.length, 11)
  assert.ok(!b.packages.includes(bSaved.packages[5]))
  // a stale copy of the device cannot reuse the consumed key package
  await assert.rejects(join(bSaved, account, 'persist', r1.welcome, r1.auth), /already used/)
  const bReloaded = clone(b)
  await assert.rejects(join(bReloaded, account, 'persist', r1.welcome, r1.auth), /unused key package/)
  const r = await seal(ga, 'after reload'); ga = clone(r.group)
  const o = await open(gb, r.packet); gb = clone(o.group)
  assert.equal(o.body, 'after reload')
  const back = await seal(gb, 'reply')
  assert.equal((await open(ga, back.packet)).body, 'reply')
  assert.equal(await verify(bReloaded.id, 'x', await sign(bReloaded, 'x')), true)
})

test('stale state, replays and key package reuse are refused', async () => {
  const { d: a, proof: proofA } = await makeActor(0)
  const b = await device(2)
  let ga = (await createGroup(a, account, 'stale', proofA)).group
  const r1 = await add(ga, b.id, b.packages[0], proofA)
  await assert.rejects(add(ga, b.id, b.packages[1], proofA), /stale/)
  ga = r1.group
  await assert.rejects(add(ga, b.id, b.packages[1], proofA), /already a member/)
  let gb = await join(b, account, 'stale', r1.welcome, r1.auth)
  const s1 = await seal(ga, 'one')
  await assert.rejects(seal(ga, 'two'), /stale/)
  ga = s1.group
  const o = await open(gb, s1.packet)
  await assert.rejects(open(gb, s1.packet), /stale/)
  gb = o.group
  await assert.rejects(open(gb, s1.packet)) // replay
  const c = await device(1)
  const r2 = await add(ga, c.id, c.packages[0], proofA); ga = r2.group
  const gb2 = await advance(gb, r2.commit, r2.auth)
  await assert.rejects(advance(gb, r2.commit, r2.auth), /stale/)
  await assert.rejects(advance(clone(gb2), r2.commit, r2.auth), /stale commit/)
  await assert.rejects(advance(ga, r2.commit, r2.auth), /committer|owner applies|stale|epoch/)
})

test('re-serialised spent state is still refused; spent-tracking internals are not exported', async () => {
  const { d: a, proof: proofA } = await makeActor(0)
  const b = await device(1)
  let ga = (await createGroup(a, account, 'reser', proofA)).group
  const r1 = await add(ga, b.id, b.packages[0], proofA)
  let gb = await join(b, account, 'reser', r1.welcome, r1.auth)
  const respaced = (g) => ({...g, state: JSON.stringify(JSON.parse(g.state), null, 2)})
  // same content, different JSON text: the digest is over parsed fields, not the raw string
  await assert.rejects(add(respaced(ga), b.id, b.packages[0], proofA), /stale group state/)
  ga = r1.group
  const s1 = await seal(ga, 'one')
  await assert.rejects(seal(respaced(ga), 'two'), /stale group state/)
  ga = s1.group
  const o = await open(gb, s1.packet)
  await assert.rejects(open(respaced(gb), s1.packet), /stale group state/)
  gb = o.group
  // a re-serialised live state is the same state and stays usable
  const s2 = await seal(respaced(ga), 'three'); ga = s2.group
  assert.equal((await open(gb, s2.packet)).body, 'three')
  for (const k of Object.keys(mls)) assert.doesNotMatch(k, /spent|floor|sendHigh|committed|MAX_/i)
})

test('rollback: restoreUnpublished re-enables the last durable state across an epoch change', async () => {
  const { d: a, proof: proofA } = await makeActor(0)
  const b = await device(1), c = await device(1)
  let ga = (await createGroup(a, account, 'rollback', proofA)).group
  const r1 = await add(ga, b.id, b.packages[0], proofA); ga = r1.group
  const durable = clone(ga)
  const r2 = await add(ga, c.id, c.packages[0], proofA) // commit produced but "vault save failed"
  assert.equal(r2.group.epoch, durable.epoch + 1)
  await assert.rejects(seal(durable, 'x'), /stale/)
  await restoreUnpublished(durable)
  // the epoch floor and committed-epoch marker are rewound together with the spent digest
  const again = await add(durable, c.id, c.packages[0], proofA)
  assert.equal(again.group.epoch, durable.epoch + 1)
  await assert.rejects(seal(durable, 'x'), /stale/)
  // restoring a state that was never spent (or is malformed) is a no-op
  await restoreUnpublished(again.group)
  await restoreUnpublished({state: 'not json', channel: 'rollback', members: [], epoch: 0})
  const r = await seal(again.group, 'after rollback')
  assert.match(r.packet, /^cpk1\./)
})

test('spent-state tracking is a bounded FIFO and evicted states still fail closed', {timeout: 30 * 60 * 1000}, async () => {
  const CAP = 10000 // mirrors MAX_SPENT_STATES in mls.ts
  const { d: a, proof: proofA } = await makeActor(0)
  const b = await device(1), c = await device(1)
  let ga = (await createGroup(a, account, 'bounded', proofA)).group
  ga = (await add(ga, b.id, b.packages[0], proofA)).group
  const { d: idleOwner, proof: idleProof } = await makeActor(0)
  const idleReader = await device(1)
  const idle = await add((await createGroup(idleOwner, account, 'idle', idleProof)).group, idleReader.id, idleReader.packages[0], idleProof)
  const oldReader = await join(idleReader, account, 'idle', idle.welcome, idle.auth)
  const msg = await seal(idle.group,'received once')
  const latestReader = (await open(oldReader,msg.packet)).group
  const preCommit = ga // epoch 1, spent by the commit below
  const r2 = await add(ga, c.id, c.packages[0], proofA); ga = r2.group
  assert.equal(ga.epoch, preCommit.epoch + 1)
  const firstAtEpoch = ga // epoch 2, spent by the first seal below
  let prev
  for (let i = 0; i <= CAP; i++) { prev = ga; ga = (await seal(ga, 'x')).group }
  // The idle receive-only ratchet also rejects stale copies after unrelated evictions.
  await assert.rejects(open(oldReader,msg.packet), /resync required/)
  assert.equal((await open(latestReader,(await seal(msg.group,'next')).packet)).body,'next')
  // the most recent spent state is still refused by its exact digest
  await assert.rejects(seal(prev, 'reuse'), /stale group state$/)
  // the oldest same-epoch state has been evicted from the FIFO (it no longer reports an exact digest hit)
  // but is still refused: the latest ratchet digest forbids rewinding
  await assert.rejects(seal(firstAtEpoch, 'reuse'), (e) => {
    assert.doesNotMatch(e.message, /stale group state$/)
    assert.match(e.message, /too far behind|resync/)
    return true
  })
  // an evicted state from a superseded epoch is refused by the epoch floor, for sends and commits alike
  await assert.rejects(seal(preCommit, 'reuse'), /superseded epoch/)
  await assert.rejects(add(preCommit, c.id, c.packages[0], proofA), /superseded epoch/)
  await assert.rejects(remove(preCommit, b.id, proofA), /superseded epoch/)
  // the live state keeps working
  const live = await seal(ga, 'live')
  assert.match(live.packet, /^cpk1\./)
})

test('secrets and plaintext stay out of wire strings', async () => {
  const { d: a, proof: proofA } = await makeActor(0)
  const b = await device(1)
  let ga = (await createGroup(a, account, 'wire', proofA)).group
  const r1 = await add(ga, b.id, b.packages[0], proofA); ga = r1.group
  const gb = await join(b, account, 'wire', r1.welcome, r1.auth)
  const body = 'very-secret-plaintext-marker'
  const r = await seal(ga, body)
  const wires = [r.packet, r1.commit, r1.welcome, ...b.packages]
  const seeds = [JSON.parse(a.secret).seed, JSON.parse(b.secret).seed]
  for (const w of wires) {
    assert.match(w, /^c(kp|wl|cm|pk)1\.[A-Za-z0-9_-]+$/)
    for (const s of seeds) assert.ok(!w.includes(s))
    const raw = Buffer.from(w.slice(5), 'base64url').toString('latin1')
    assert.ok(!raw.includes(body))
    // sender/member identities are encrypted in packets, commits and welcomes
    if (!w.startsWith('ckp1.')) assert.ok(!raw.includes(a.id) && !raw.includes(b.id) && !raw.includes('wire'))
  }
  assert.equal((await open(gb, r.packet)).body, body)
})
