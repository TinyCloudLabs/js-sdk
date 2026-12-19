// Disposable deterministic node boundary for protocol, recovery & UI tests. No production imports this fixture.
import { kvTransport, delivery, agentWorkspace, ownerWorkspace, STREAM, ROOMS, REVOCATIONS } from '../dist/mls/index.js'
import { device } from '../dist/mls/mls.js'
import { MANAGER_ABILITIES } from '../dist/mls/capabilities.js'
import { makeWallet, makeEd25519Key, makeRootProof, cleanProof } from './support/capabilities.mjs'

export function memoryVault() {
  return { data: undefined, async load() { return this.data }, async save(x) { this.data = x }, close() {} }
}

const err = (code, status) => ({ ok: false, error: { code, meta: { status } } })
const deny = () => { throw Error('refused') }

export function nodeFixture() {
  const wallet = makeWallet(1)
  const account = wallet.account
  const spaceId = wallet.spaceId
  const ownerKey = makeEd25519Key()
  const ownerProof = cleanProof(makeRootProof(wallet, ownerKey.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }]))
  const map = new Map(), log = [], grants = new Map(), revokedCids = new Set()
  let authority, serial = 0

  const state = {
    map, log, grants, wallet, account, spaceId, ownerKey, ownerProof, revokedCids,
    offline: false, loseAck: false, failRevoke: 0, failActive: 0, ticketMs: 7 * 86400_000, issues: [], feedCalls: 0, block: undefined,
    async read(k) { if (state.offline) throw Error('offline'); return map.get(k) },
    async create(k, v) {
      if (state.offline || state.block?.(k)) throw Error('offline')
      if (map.has(k) && map.get(k) !== v) throw Error('conflict')
      if (!map.has(k)) { map.set(k, v); log.push(k) }
      if (state.loseAck) throw Error('lost response')
    },
    async list(p) { if (state.offline) throw Error('offline'); return [...map.keys()].filter(k => k.startsWith(p)) },
  }

  function store(allowed) {
    return {
      async get(k) {
        if (!allowed(k, false)) return err('FORBIDDEN', 403)
        const v = await state.read(k)
        if (v === undefined) return err('KV_NOT_FOUND', 404)
        return { ok: true, data: { data: JSON.parse(v) } }
      },
      async put(k, v, o) {
        if (!allowed(k, true)) return err('FORBIDDEN', 403)
        if (o?.ifNoneMatch === '*' && map.has(k)) return err('KV_PRECONDITION_FAILED', 412)
        const text = typeof v === 'string' ? v : JSON.stringify(v)
        if (o?.ifNoneMatch === '*') {
          await state.create(k, text)
        } else {
          if (state.offline || state.block?.(k)) throw Error('offline')
          map.set(k, text)
          log.push(k)
        }
        return { ok: true, data: {} }
      },
      async list({ prefix, limit = 1000, cursor = '0' }) {
        if (!allowed(prefix, false)) return err('FORBIDDEN', 403)
        const all = (await state.list(prefix)).sort(), end = Number(cursor) + limit
        return { ok: true, data: { keys: all.slice(Number(cursor), end), truncated: end < all.length, nextCursor: String(end) } }
      },
      async changes({ prefix, cursor = '0', limit = 1000 }) {
        if (!allowed(prefix, false)) return err('FORBIDDEN', 403)
        state.feedCalls++
        const start = Number(cursor), end = Math.min(start + limit, log.length)
        return { ok: true, data: { changes: log.slice(start, end).filter(k => k.startsWith(prefix)).map(key => ({ key, deleted: false })), cursor: String(end), more: end < log.length } }
      },
    }
  }

  const kv = store(() => true)
  const live = g => !!g && g.active && g.expires > Date.now()
  state.expire = cid => { const g = grants.get(cid); if (g) g.expires = Date.now() - 1 }
  state.kill = cid => { const g = grants.get(cid); if (g) g.active = false }

  const access = {
    account, spaceId,
    host: 'https://node.tinycloud.xyz',
    capabilityProof: () => ownerProof,
    async bind(id) { if (authority && authority !== id) deny(); authority = id },
    async authority() { return authority },
    async active(t) {
      if (state.failActive > 0) { state.failActive--; throw Error('status unavailable') }
      if (!t || typeof t.cid !== 'string') deny()
      return live(grants.get(t.cid)) && t.expires > Date.now()
    },
    async issue(channel, agent, session, prepared, resume, replace) {
      if (replace !== undefined && (replace?.channel !== channel || replace?.subject !== agent)) deny()
      if (resume) {
        const r = grants.get(resume.cid)
        if (live(r) && r.channel === channel && r.agent === agent && r.session === session) {
          state.issues.push({ cid: resume.cid, channel, agent, replace: replace?.cid })
          return resume
        }
      }
      const cid = 'grant-' + (++serial), expires = Date.now() + state.ticketMs
      const t = { cid, channel, subject: agent, wire: cid, expires }
      const g = { cid, agent, session, channel, expires, active: false }
      grants.set(cid, g)
      await prepared?.(t)
      g.active = true
      state.issues.push({ cid, channel, agent, replace: replace?.cid })
      return t
    },
    async issueInviteExternalGrant({ inviteId, channel, inviteDid }) {
      const cid = `inv-${inviteId}-${++serial}`, expires = Date.now() + 30 * 86400_000
      const t = { cid, channel, subject: inviteDid, wire: JSON.stringify({ cid, delegationHeader: { Authorization: 'stub' } }), expires }
      grants.set(cid, { cid, agent: inviteDid, session: inviteDid, channel, expires, active: true })
      return t
    },
    async revoke(t) { if (state.failRevoke > 0) { state.failRevoke--; throw Error('revoke interrupted') } const g = grants.get(t.cid); if (g) g.active = false },
    async revokeDelegation(cid) { revokedCids.add(cid); const g = grants.get(cid); if (g) g.active = false },
    async accept() { deny() },
    async kv() { return kv },
  }

  const owner = Object.assign(kvTransport(kv), { access, delivery: delivery(access, '') })

  async function agent(vault = memoryVault()) {
    const session = (await device(0)).id
    const enrolled = await agentWorkspace({}, vault, session)
    const id = enrolled.id
    enrolled.close()
    const accepted = new Map()
    const agentAccess = {
      account, spaceId, session, authority: access.authority, issue: deny, revoke: deny, bind: deny, active: async () => deny(),
      forget(channel) { accepted.delete(channel) },
      async accept(t, actor, replace) {
        const g = grants.get(t?.cid)
        if (actor !== id || !g || !live(g) || g.agent !== id || g.session !== session || g.channel !== t.channel) deny()
        if (replace !== undefined && (replace?.channel !== t.channel || replace?.subject !== id || replace.cid === t.cid)) deny()
        const prev = accepted.get(t.channel)
        if (prev && prev !== g && prev.cid !== replace?.cid && !(g.expires > prev.expires)) deny()
        accepted.set(t.channel, g)
      },
      async kv(channel) {
        const g = accepted.get(channel), p = STREAM + channel + '/'
        if (!live(g)) deny()
        return store((k, w) => live(g) && (k.startsWith(REVOCATIONS) && !w || k.startsWith(ROOMS + channel + '/') && !w || k.startsWith(p + (w ? `msg/${id}/` : ''))))
      },
    }
    const view = Object.assign(kvTransport(kv, id), { access: agentAccess, delivery: delivery(agentAccess, id) })
    const open = () => { accepted.clear(); return agentWorkspace(view, vault, session) }
    const a = await open()
    return { a, view, av: vault, open, session }
  }

  return Object.assign(state, { kv, access, owner, agent })
}

export async function setup(n = 2, ov = memoryVault()) {
  const mem = nodeFixture()
  const owner = await ownerWorkspace(mem.owner, ov, {
    capabilityProof: mem.ownerProof,
    deviceSeed: mem.ownerKey.secret,
  })
  const general = await owner.createRoom('General')
  const agents = []
  for (let i = 0; i < n; i++) agents.push(await mem.agent())
  const cleanup = () => { owner.close(); for (const x of agents) x.a.close() }
  return { mem, ov, owner, agents, general, cleanup }
}
