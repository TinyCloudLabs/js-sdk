// Test helper: real wallet-signed EIP-191 SIWE CACAOs + compact Ed25519 UCAN hops + in-memory KV with ifNoneMatch + SSE hooks.
import { ed25519 } from '@noble/curves/ed25519.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { base58, base64urlnopad } from '@scure/base';
import {
  agentsSpaceForAccount,
  buildReCapStatement,
  COURIER_SERVICE,
  COURIER_SHORT_SERVICE,
  encodeSiweCacao,
  signCapabilityHop,
} from '../../dist/mls/capabilities.js';

const enc = new TextEncoder();

export function toEip55(lowerAddr) {
  const hex = lowerAddr.slice(2).toLowerCase();
  const hash = keccak_256(enc.encode(hex));
  let out = '0x';
  for (let i = 0; i < 40; i++) {
    const nibble = (hash[i >> 1] >> (i % 2 === 0 ? 4 : 0)) & 0x0f;
    out += nibble >= 8 ? hex[i].toUpperCase() : hex[i];
  }
  return out;
}

export function makeWallet(chainId = 1) {
  const priv = secp256k1.utils.randomSecretKey();
  const pub = secp256k1.getPublicKey(priv, false); // uncompressed 65 bytes
  const addrBytes = keccak_256(pub.subarray(1)).subarray(12);
  const rawAddr = '0x' + Array.from(addrBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const checksumAddress = toEip55(rawAddr);
  const account = `did:pkh:eip155:${chainId}:${rawAddr}`;
  const checksumAccount = `did:pkh:eip155:${chainId}:${checksumAddress}`;
  const spaceId = agentsSpaceForAccount(account);
  return {
    priv,
    address: rawAddr,
    checksumAddress,
    chainId,
    account,
    checksumAccount,
    spaceId,
    signEip191(message) {
      const raw = enc.encode(message);
      const prefix = enc.encode(`\x19Ethereum Signed Message:\n${raw.length}`);
      const full = new Uint8Array(prefix.length + raw.length);
      full.set(prefix, 0);
      full.set(raw, prefix.length);
      const digest = keccak_256(full);
      const rec = secp256k1.sign(digest, priv, { prehash: false, format: 'recovered' });
      // rec is [recovery(1), r(32), s(32)]; EIP-191 is [r(32), s(32), v(1)]
      const sig = new Uint8Array(65);
      sig.set(rec.subarray(1, 65), 0);
      sig[64] = rec[0] + 27;
      return sig;
    },
    signEip191Hex(message) {
      const sig = this.signEip191(message);
      return '0x' + Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
    },
  };
}

export function makeEd25519Key() {
  const secret = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(secret);
  const did = `did:key:z${base58.encode(Uint8Array.from([0xed, 0x01, ...pub]))}`;
  return {
    secret,
    pub,
    did,
    jwk: { kty: 'OKP', crv: 'Ed25519', x: base64urlnopad.encode(pub), d: base64urlnopad.encode(secret) },
  };
}

export function deviceSeedOf(device) {
  const parsed = JSON.parse(device.secret);
  return base64urlnopad.decode(parsed.seed);
}

/** Build a real EIP-4361 SIWE CACAO CapabilityProof signed by `wallet` for `audienceDid`. */
export function makeRootProof(wallet, audienceDid, grants, opts = {}) {
  const now = opts.now ?? Date.now();
  const ttlMs = opts.ttlMs ?? 30 * 86_400_000;
  const issuedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + ttlMs).toISOString();
  const notBefore = opts.notBeforeMs !== undefined ? new Date(opts.notBeforeMs).toISOString() : undefined;
  const domain = opts.domain ?? 'openkey.so';
  const nonce = opts.nonce ?? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  const att = {};
  for (const g of grants) {
    const uri = `${wallet.spaceId}/${COURIER_SHORT_SERVICE}/${g.path}`;
    const map = (att[uri] ??= {});
    for (const ab of g.abilities) map[`${COURIER_SERVICE}/${ab}`] = [{}];
  }
  const recapJson = JSON.stringify({
    att,
    ...(opts.delegationMode ? { 'xyz.tinycloud.policy/delegationMode': opts.delegationMode } : {}),
  });
  const resources = [`urn:recap:${base64urlnopad.encode(enc.encode(recapJson))}`];
  const statement = buildReCapStatement(att);
  const lines = [
    `${domain} wants you to sign in with your Ethereum account:`,
    wallet.checksumAddress,
    '',
    statement,
    '',
    `URI: ${audienceDid}`,
    'Version: 1',
    `Chain ID: ${wallet.chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    `Expiration Time: ${expiresAt}`,
    ...(notBefore ? [`Not Before: ${notBefore}`] : []),
    'Resources:',
    ...resources.map((r) => `- ${r}`),
  ];
  const message = lines.join('\n');
  const signature = wallet.signEip191(message);
  const { rootCacao, rootCid } = encodeSiweCacao({
    domain,
    account: wallet.checksumAccount,
    audience: audienceDid,
    nonce,
    issuedAt,
    expiresAt,
    ...(notBefore ? { notBefore } : {}),
    statement,
    resources,
    signature,
  });
  return {
    v: 2,
    account: wallet.account,
    spaceId: wallet.spaceId,
    rootCacao,
    rootCid,
    chain: [],
    terminalDid: audienceDid,
    _expiresAtMs: now + ttlMs,
  };
}

/** Attenuate a CapabilityProof with one Ed25519 UCAN hop. */
export function attenuateProof(parentProof, issuerKey, audienceDid, grants, opts = {}) {
  const parentCid = parentProof.chain.length ? opts.parentCid : parentProof.rootCid;
  const expSec = Math.floor((opts.expMs ?? (parentProof._expiresAtMs ?? (Date.now() + 86_400_000))) / 1000);
  const nbfSec = opts.nbfMs !== undefined ? Math.floor(opts.nbfMs / 1000) : undefined;
  const hop = signCapabilityHop({
    issuerDid: issuerKey.did,
    issuerSecret: issuerKey.secret,
    audienceDid,
    parentCid,
    spaceId: parentProof.spaceId,
    grants,
    expSec,
    nbfSec,
    terminal: opts.terminal,
  });
  return {
    v: 2,
    account: parentProof.account,
    spaceId: parentProof.spaceId,
    rootCacao: parentProof.rootCacao,
    rootCid: parentProof.rootCid,
    chain: [...parentProof.chain, hop.jwt],
    terminalDid: audienceDid,
    _lastCid: hop.cid,
    _expiresAtMs: expSec * 1000,
  };
}

/** Strip internal helper fields before passing over wire/storage. */
export function cleanProof(p) {
  return {
    v: p.v,
    account: p.account,
    spaceId: p.spaceId,
    rootCacao: p.rootCacao,
    rootCid: p.rootCid,
    chain: [...p.chain],
    terminalDid: p.terminalDid,
  };
}

/** Shared in-memory KV + SSE hook hub with atomic ifNoneMatch:'*' (HTTP 412) and CID revocation enforcement. */
export function makeMemoryHub() {
  const store = new Map();
  const revokedCids = new Set();
  const listeners = new Set();
  let hooksEvents = [];
  const notify = (key) => {
    const ev = {
      type: 'kv.put',
      space: '',
      service: 'kv',
      ability: 'put',
      path: key,
      actor: '',
      epoch: '0',
      eventIndex: hooksEvents.length,
      timestamp: new Date().toISOString(),
    };
    hooksEvents.push(ev);
    for (const fn of [...listeners]) fn(ev);
  };

  const kvFor = (opts = {}) => {
    const boundCid = opts.cid;
    const assertNotRevoked = () => {
      if (boundCid && revokedCids.has(boundCid)) {
        return { ok: false, error: { code: 'FORBIDDEN', message: 'delegation revoked', meta: { status: 403 } } };
      }
      return undefined;
    };
    return {
      async get(key) {
        const deny = assertNotRevoked();
        if (deny) return deny;
        if (!store.has(key)) return { ok: false, error: { code: 'KV_NOT_FOUND', message: 'missing', meta: { status: 404 } } };
        return { ok: true, data: { data: store.get(key) } };
      },
      async put(key, value, putOpts = {}) {
        const deny = assertNotRevoked();
        if (deny) return deny;
        if (putOpts.ifNoneMatch === '*' && store.has(key)) {
          return { ok: false, error: { code: 'KV_PRECONDITION_FAILED', message: 'exists', meta: { status: 412 } } };
        }
        if (opts.onPut) {
          const override = await opts.onPut(key, value, putOpts);
          if (override) return override;
        }
        store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
        notify(key);
        return { ok: true, data: undefined };
      },
      async list(listOpts = {}) {
        const deny = assertNotRevoked();
        if (deny) return deny;
        const prefix = listOpts.prefix ?? '';
        const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
        return { ok: true, data: { keys, truncated: false } };
      },
      async changes(chOpts = {}) {
        const deny = assertNotRevoked();
        if (deny) return deny;
        const prefix = chOpts.prefix ?? '';
        const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
        return { ok: true, data: { changes: keys.map((key) => ({ key })), more: false, cursor: String(keys.length) } };
      },
    };
  };

  const makeHooks = (spaceId) => ({
    async *subscribe(subs, subOpts = {}) {
      const prefixes = subs.map((s) => s.pathPrefix ?? '');
      const queue = [];
      let resolveNext;
      const push = (ev) => {
        if (!prefixes.some((p) => !p || ev.path.startsWith(p))) return;
        queue.push({ ...ev, space: spaceId });
        if (resolveNext) {
          const r = resolveNext;
          resolveNext = undefined;
          r();
        }
      };
      listeners.add(push);
      subOpts.onReady?.();
      const onAbort = () => {
        if (resolveNext) {
          const r = resolveNext;
          resolveNext = undefined;
          r();
        }
      };
      subOpts.signal?.addEventListener('abort', onAbort, { once: true });
      try {
        while (!subOpts.signal?.aborted) {
          while (queue.length) yield queue.shift();
          await new Promise((r) => {
            resolveNext = r;
          });
        }
      } finally {
        listeners.delete(push);
        subOpts.signal?.removeEventListener('abort', onAbort);
      }
    },
  });

  return { store, revokedCids, kvFor, makeHooks, notify };
}

export function makeMemoryVault() {
  let data;
  return {
    async load() { return data; },
    async save(v) { data = v; },
    close() {},
  };
}

export function makeTicket(room, subject, cid = 'b' + 'a'.repeat(58), expiresMs = Date.now() + 30 * 86_400_000) {
  return {
    cid,
    channel: room,
    subject,
    expires: expiresMs,
    wire: JSON.stringify({ cid, delegationHeader: { Authorization: 'stub' } }),
  };
}
