// Key package refill + rollback discipline. Defaults to ../dist/mls/mls.js; override with COURIER_MLS_MODULE.
import {test} from 'node:test'
import assert from 'node:assert/strict'

const target = process.env.COURIER_MLS_MODULE ?? '../dist/mls/mls.js'
const mls = await import(new URL(target, import.meta.url).href)
const {device, createGroup, add, join, seal, open, advance, replenish, usablePackage} = mls

const clone = (x) => JSON.parse(JSON.stringify(x))
const flip = (s, at = Math.floor(s.length / 2)) => s.slice(0, at) + (s[at] === 'A' ? 'B' : 'A') + s.slice(at + 1)

async function withClock(offsetSec, fn) {
  const real = Date.now
  Date.now = () => real() + offsetSec * 1000
  try { return await fn() } finally { Date.now = real }
}

test('replenish: >12 joins on one device key, only new public packages returned, secrets never exposed', async () => {
  const a = await device(0)
  const b = await device(2)
  const id = b.id
  const before = clone(b)
  const fresh = await replenish(b, 12)
  assert.equal(b.id, id)
  assert.equal(fresh.length, 12)
  assert.deepEqual(b.packages, [...before.packages, ...fresh])
  for (const p of fresh) {
    assert.equal(before.packages.includes(p), false)
    assert.equal(await usablePackage(id, p), true)
    assert.equal(p.includes(JSON.parse(b.secret).seed), false)
  }
  for (const p of fresh) assert.equal(JSON.stringify(fresh).includes(JSON.parse(b.secret).packages[0].priv), false)
  // Joins across 14 channels consume every package; then refill and keep going.
  let used = 0
  for (let i = 0; i < 16; i++) {
    if (!b.packages.length) { const more = await replenish(b, 2); assert.equal(more.length, 2) }
    const pkg = b.packages[0]
    const ch = `room-${i}`
    const r = await add(await createGroup(a, ch), b.id, pkg)
    const gb = await join(b, a.id, ch, r.welcome)
    assert.equal(b.packages.includes(pkg), false)
    // replayed welcome: package is consumed
    await assert.rejects(join(b, a.id, ch, r.welcome), /unused key package|already used/)
    const s = await seal(r.group, `hi ${i}`)
    assert.equal((await open(gb, s.packet)).body, `hi ${i}`)
    used++
  }
  assert.equal(used, 16)
  const sec = JSON.parse(b.secret)
  assert.equal(sec.packages.length, b.packages.length)
  assert.equal(new Set(sec.packages.map((p) => p.ref)).size, sec.packages.length)
})

test('replenish: bounds and failure leaves device untouched', async () => {
  const d = await device(1)
  const snap = clone(d)
  for (const n of [0, -1, 1.5, 257, NaN, '3']) await assert.rejects(replenish(d, n))
  await assert.rejects(replenish(d, 256), /too many/)
  assert.deepEqual(d, snap)
  await assert.rejects(replenish({...d, id: (await device(0)).id}, 1), /device id/)
  await assert.rejects(replenish({...d, secret: '{'}, 1), /malformed/)
  assert.deepEqual(d, snap)
})

test('replenish prunes expired packages; usablePackage rejects near-expiry', async () => {
  const d = await device(3)
  const old = [...d.packages]
  for (const p of old) assert.equal(await usablePackage(d.id, p), true)
  // ~14.5 days later the default 15-day lifetime is inside the 2-day safety window.
  await withClock(14.5 * 86400, async () => {
    for (const p of old) assert.equal(await usablePackage(d.id, p), false)
    const fresh = await replenish(d, 2)
    assert.deepEqual(d.packages, fresh)
    assert.equal(JSON.parse(d.secret).packages.length, 2)
    for (const p of fresh) assert.equal(await usablePackage(d.id, p), true)
  })
  // not-yet-valid: package minted in the future
  const f = await withClock(3 * 86400, () => device(1))
  assert.equal(await usablePackage(f.id, f.packages[0]), false)
})

test('usablePackage: identity binding and malformed input', async () => {
  const d = await device(1)
  const e = await device(1)
  const p = d.packages[0]
  assert.equal(await usablePackage(d.id, p), true)
  assert.equal(await usablePackage(e.id, p), false)
  assert.equal(await usablePackage('did:key:bogus', p), false)
  for (const bad of [flip(p), flip(p, p.length - 3), p + 'AA', p.slice(0, -10), 'ckp1.', 'garbage', '', null, 42, {}, 'cwl1.' + p.slice(5), 'ckp1.' + 'A'.repeat(20000)])
    assert.equal(await usablePackage(d.id, bad), false)
})

test('corrupt inbound packet does not poison the group; restore after failed vault save works', async () => {
  const a = await device(0)
  const b = await device(2)
  const c = await device(1)
  let ga = await createGroup(a, 'g')
  const r1 = await add(ga, b.id, b.packages[0]); ga = r1.group
  let gb = await join(b, a.id, 'g', r1.welcome)
  const s1 = await seal(ga, 'one'); ga = s1.group
  // corrupt packet fails, same state still opens the genuine one
  await assert.rejects(open(gb, flip(s1.packet)))
  await assert.rejects(open(gb, 'cpk1.AAAA'))
  const o1 = await open(gb, s1.packet)
  assert.equal(o1.body, 'one')
  // vault save of o1.group "failed": restore gb and process again
  await mls.restoreUnpublished(gb)
  const o1b = await open(gb, s1.packet)
  assert.equal(o1b.body, 'one')
  gb = o1.group
  // replay against the advanced state is refused
  await assert.rejects(open(gb, s1.packet))

  // sender side: seal, vault save fails, restore previous state, seal again -> distinct generation, both decrypt
  const pre = ga
  const x = await seal(pre, 'lost')
  await mls.restoreUnpublished(pre)
  const y = await seal(pre, 'retry')
  assert.notEqual(x.packet, y.packet)
  const retried = await open(gb, y.packet)
  assert.equal(retried.body, 'retry'); gb = retried.group
  ga = y.group

  // commit receive is restorable too
  const r2 = await add(ga, c.id, c.packages[0]); ga = r2.group
  const gb2 = await advance(gb, a.id, r2.commit)
  await mls.restoreUnpublished(gb)
  const gb2b = await advance(gb, a.id, r2.commit)
  assert.equal(gb2.epoch, gb2b.epoch)
  // corrupt commit does not poison
  await assert.rejects(advance(gb2, a.id, flip(r2.commit)))
  // commits from the owner still spend (forking an epoch is refused)
  await assert.rejects(add(pre, c.id, (await replenish(c, 1))[0]), /stale/)
  const s3 = await seal(ga, 'after')
  assert.equal((await open(gb2, s3.packet)).body, 'after')
})
