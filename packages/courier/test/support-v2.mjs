// Shared fixtures for the Courier v2 tests: a fake wallet that signs real SIWE CACAOs, an in-memory
// TinyCloud KV node with create-once writes, node revocation and change events. Not a test file.
import { SiweMessage } from 'siwe';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { device } from '../dist/mls/mls.js';
import { resolveInviteLink } from '../dist/mls/v2/bundle.js';
import { fullAbility, lastLink, proofCids } from '../dist/mls/v2/capability.js';
import { joinByLink } from '../dist/mls/v2/room.js';

const enc = new TextEncoder();

// Canonical DAG-CBOR (minimal heads, definite lengths, keys by encoded length then bytes).
function compareKeys(a, b) {
  if (a.length !== b.length) return a.length - b.length;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
export function encodeDagCbor(value) {
  const out = [];
  const head = (major, n) => {
    if (n < 24) out.push((major << 5) | n);
    else if (n < 0x100) out.push((major << 5) | 24, n);
    else if (n < 0x10000) out.push((major << 5) | 25, n >> 8, n & 0xff);
    else out.push((major << 5) | 26, (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
  };
  const write = (item) => {
    if (item === null) out.push(0xf6);
    else if (item === false) out.push(0xf4);
    else if (item === true) out.push(0xf5);
    else if (typeof item === 'number') { if (item >= 0) head(0, item); else head(1, -1 - item); }
    else if (typeof item === 'string') { const b = enc.encode(item); head(3, b.length); out.push(...b); }
    else if (item instanceof Uint8Array) { head(2, item.length); out.push(...item); }
    else if (Array.isArray(item)) { head(4, item.length); item.forEach(write); }
    else {
      const entries = Object.keys(item).map((k) => [enc.encode(k), item[k]]);
      entries.sort(([a], [b]) => compareKeys(a, b));
      head(5, entries.length);
      for (const [k, v] of entries) { head(3, k.length); out.push(...k); write(v); }
    }
  };
  write(value);
  return Uint8Array.from(out);
}

const RECAP = 'I further authorize the stated URI to perform the following actions on my behalf:';
function recapStatement(att) {
  let i = 0, lines = '';
  for (const res of Object.keys(att).sort()) {
    const ns = {};
    for (const ability of Object.keys(att[res]).sort()) {
      const s = ability.indexOf('/');
      (ns[ability.slice(0, s)] ??= []).push(ability.slice(s + 1));
    }
    for (const n of Object.keys(ns).sort()) lines += ` (${++i}) '${n}': ${ns[n].map((x) => `'${x}'`).join(', ')} for '${res}'.`;
  }
  return `${RECAP}${lines}`;
}

/** A wallet account that signs SIWE ReCap CACAOs for Courier abilities. */
export function wallet(chainId = 1) {
  const key = privateKeyToAccount(generatePrivateKey());
  const did = `did:pkh:eip155:${chainId}:${key.address}`;
  const account = `did:pkh:eip155:${chainId}:${key.address.toLowerCase()}`;
  const space = `tinycloud:pkh:eip155:${chainId}:${key.address}:agents`;
  // Like a TinyCloud wallet approval: the space names the account with its checksummed address, and the
  // grant covers the storage and change events the rooms live in.
  const storage = {
    [`${space}/kv/xyz.tinycloud.courier/`]: Object.fromEntries(['del', 'get', 'list', 'metadata', 'put'].map((a) => [`tinycloud.kv/${a}`, [{}]])),
    [`${space}/hooks/kv/xyz.tinycloud.courier`]: { 'tinycloud.hooks/subscribe': [{}] },
  };
  return {
    key, did, account, space, storage,
    /** Sign one CACAO delegating `grants` [{path, abilities}] to `audience` (a did:key). */
    async delegate(audience, grants, { issuedAt = Date.now() - 60_000, expiresAt = Date.now() + 7 * 86_400_000, notBefore, terminal } = {}) {
      const att = { ...storage };
      for (const g of grants) {
        const res = `${space}/courier/${g.path}`;
        att[res] = { ...(att[res] ?? {}), ...Object.fromEntries(g.abilities.map((a) => [fullAbility(a), [{}]])) };
      }
      const mode = terminal ? ',"xyz.tinycloud.policy/delegationMode":"terminal"' : '';
      const recap = `{"att":${JSON.stringify(att)},"prf":[]${mode}}`;
      const resources = [`urn:recap:${Buffer.from(recap).toString('base64url')}`];
      const statement = recapStatement(att);
      const domain = 'courier.example';
      const nonce = `n${Math.random().toString(36).slice(2, 12)}`;
      const iat = new Date(issuedAt).toISOString();
      const exp = new Date(expiresAt).toISOString();
      const nbf = notBefore === undefined ? undefined : new Date(notBefore).toISOString();
      const message = new SiweMessage({
        domain, address: key.address, uri: audience, version: '1', chainId, nonce, issuedAt: iat,
        expirationTime: exp, ...(nbf ? { notBefore: nbf } : {}), statement, resources,
      }).prepareMessage();
      const signature = await key.signMessage({ message });
      const bytes = encodeDagCbor({
        h: { t: 'eip4361' },
        p: { domain, iss: did, aud: audience, version: 1, nonce, iat, exp, ...(nbf ? { nbf } : {}), statement, resources },
        s: { t: 'eip191', s: new Uint8Array(Buffer.from(signature.slice(2), 'hex')) },
      });
      return { root: Buffer.from(bytes).toString('base64url') };
    },
  };
}

export const MANAGER = ['room.create', 'room.admit', 'room.remove', 'invite.issue', 'agent.add', 'room.join', 'room.post'];
export const newDevice = () => device(4);

/** In-memory TinyCloud KV node: create-once writes (412), node-side revocation, change events (SSE stand-in). */
export function memoryNode() {
  const store = new Map();
  const revoked = new Set();
  const listeners = new Set();
  const writes = [];
  const deletes = [];
  /** Delegations the node knows, by id, with when they end. */
  const known = new Map();
  const check = async (auth) => {
    if (!auth || typeof auth.root !== 'string') throw Object.assign(new Error('401 unauthorized'), { status: 401 });
    for (const cid of await proofCids(auth, accountOf(auth), Date.now()).catch(() => [])) {
      if (revoked.has(cid)) throw Object.assign(new Error('401 delegation revoked'), { status: 401 });
    }
  };
  const emit = (key) => { for (const l of listeners) l(key); };
  const node = {
    store, revoked, writes, deletes, known,
    async get(key) { return store.get(key); },
    async create(key, value, auth) {
      await check(auth);
      if (store.has(key)) return 'exists';
      store.set(key, value); writes.push(key); emit(key);
      return 'created';
    },
    async put(key, value, auth) { await check(auth); store.set(key, value); writes.push(key); emit(key); },
    async del(key, auth) { await check(auth); deletes.push(key); if (store.delete(key)) emit(key); },
    async activate(proof) { await check(proof); const { cid, expiresAt } = await lastLink(proof); known.set(cid, expiresAt); },
    async list(prefix) { return [...store.keys()].filter((k) => k.startsWith(prefix)).sort(); },
    async revokeDelegation(cid, auth) { await check(auth); revoked.add(cid); },
    /** Subscribe to writes under a prefix (the node's SSE hooks). */
    subscribe(prefix, fn) { const l = (k) => { if (k.startsWith(prefix)) fn(k); }; listeners.add(l); return () => listeners.delete(l); },
    /** Write without any node check (a misbehaving or compromised writer path). */
    raw(key, value) { store.set(key, value); emit(key); },
  };
  /** Reads made with an invite link's own key, as [key, answer]. */
  node.reads = [];
  /**
   * The SDK's direct read for `resolveInviteLink`: the node accepts the ticket named by its id when it holds it, and it
   * has not ended or been revoked. The answers are what `KVService.get` returns for a real node's responses.
   */
  node.access = (session, delegation) => ({ kv: { async get(key) {
    const answer = (r, status) => { node.reads.push([key, status]); return r; };
    const no = (code, message, status) => answer({ ok: false, error: { code, message, service: 'kv', meta: { status } } }, status);
    const cid = session.delegationCid;
    if (delegation.spaceId !== session.spaceId || !session.spaceId.endsWith(':agents')) throw new Error('wrong space');
    if (revoked.has(cid)) return no('AUTH_UNAUTHORIZED', `Failed to get key "${key}": 401 - ${JSON.stringify({ code: 'delegation_revoked', error: `delegation-revoked: ${cid}` })}`, 401);
    if (!known.has(cid) || known.get(cid) < Date.now()) return no('AUTH_UNAUTHORIZED', `Failed to get key "${key}": 401 - Unauthorized Action: ${session.spaceId}/kv/${key} / tinycloud.kv/get`, 401);
    if (!store.has(key)) return no('KV_NOT_FOUND', `Key not found: ${key}`, 404);
    return answer({ ok: true, data: { data: store.get(key) } }, 200);
  } } });
  return node;
}
/** Open an invite link the way a guest does, against the in-memory node. */
export const openLink = (node, url) => resolveInviteLink(url, { access: node.access });
/** Open a link and join with it from a `Rooms`. */
export const joinRooms = async (node, rooms, url, opts) => rooms.join(await openLink(node, url), opts);
export const joinUrl = async (node, device, url, opts) => joinByLink(node, device, await openLink(node, url), opts);
const accountCache = new Map();
function accountOf(auth) {
  // The root CACAO names the account; the node reads it from the delegation it already holds.
  if (accountCache.has(auth.root)) return accountCache.get(auth.root);
  const bytes = Buffer.from(auth.root, 'base64url').toString('latin1');
  const m = /did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}/.exec(bytes);
  const a = m ? m[0].replace(/0x[0-9a-fA-F]{40}$/, (x) => x.toLowerCase()) : 'did:pkh:eip155:1:0x0000000000000000000000000000000000000000';
  accountCache.set(auth.root, a);
  return a;
}

/** A stand-in for the pinned email credential issuer: records it signs verify for their holder. */
export function emailIssuer() {
  const issued = new Set();
  return {
    issue(email, holderDid) { const record = { v: 1, email, holderDid, id: Math.random().toString(36).slice(2) }; issued.add(JSON.stringify(record)); return record; },
    verifier: async ({ record, email, holderDid }) => issued.has(JSON.stringify(record)) && record.email === email && record.holderDid === holderDid,
  };
}
