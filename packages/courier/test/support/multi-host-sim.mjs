// Hermetic multi-space TinyCloud host used by the room and invite tests.
import { createHash } from 'node:crypto';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { base58, base64urlnopad } from '@scure/base';
import { agentPermissions, backupPermissions, ownerPermissions } from '../../dist/mls/agent-grant.js';
import { inviteExternalPermissions } from '../../dist/mls/access.js';
import { ownerAccess, kvTransport, delivery } from '../../dist/index.js';
import { MANAGER_ABILITIES } from '../../dist/mls/capabilities.js';
import { toEip55, makeEd25519Key, makeRootProof, cleanProof } from './capabilities.mjs';

export const HOST = 'https://node.courier.test';
const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const cidOf = (auth) => 'b' + createHash('sha256').update(auth).digest('hex');

export function makeEthWallet() {
  const priv = secp256k1.utils.randomSecretKey();
  const pub = secp256k1.getPublicKey(priv, false);
  const address = '0x' + Buffer.from(keccak_256(pub.subarray(1)).subarray(12)).toString('hex');
  return {
    priv,
    address,
    chainId: 1,
    account: `did:pkh:eip155:1:${address}`,
    spaceId: `tinycloud:pkh:eip155:1:${address}:agents`,
    did: `did:pkh:eip155:1:${address}`,
    async signPersonalMessage(msg) {
      const raw = new TextEncoder().encode(msg);
      const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${raw.length}`);
      const prefixed = new Uint8Array(prefix.length + raw.length);
      prefixed.set(prefix, 0);
      prefixed.set(raw, prefix.length);
      const digest = keccak_256(prefixed);
      const sig = secp256k1.sign(digest, priv, { prehash: false, format: 'recovered' });
      const v = sig[0] + 27;
      const eipSig = Uint8Array.from([...sig.subarray(1), v]);
      return '0x' + Buffer.from(eipSig).toString('hex');
    },
  };
}

export function makeEdKey() {
  const d = ed25519.utils.randomSecretKey();
  const x = ed25519.getPublicKey(d);
  const did = `did:key:z${base58.encode(Uint8Array.from([0xed, 0x01, ...x]))}`;
  return { did, jwk: { kty: 'OKP', crv: 'Ed25519', x: base64urlnopad.encode(x), d: base64urlnopad.encode(d) } };
}

export function memoryVault() {
  let state;
  return {
    async load() { return state; },
    async save(v) { state = v; },
    close() {},
  };
}

/** Multi-space hermetic TinyCloud host mock validating real compact UCANs & KV permissions. */
export function multiHostSim() {
  const spaces = new Map();
  const statusMap = new Map();
  const sessionsByCred = new Map();

  function getSpace(spaceId) {
    const key = spaceId.toLowerCase();
    let sp = spaces.get(key);
    if (!sp) {
      sp = { spaceId, map: new Map(), hooksSubs: new Set() };
      spaces.set(key, sp);
    }
    return sp;
  }

  function mintCompactUcan({ issuer, audience, ownerAddress, chainId, spaceId, perms, expiryMs, disableSubDelegation = true }) {
    const expSec = Math.floor(expiryMs / 1000);
    const expiry = new Date(expSec * 1000);
    const att = {};
    const normalizedResources = [];
    for (const p of perms) {
      const shortSvc = p.service.replace(/^tinycloud\./, '');
      const resource = p.path ? `${spaceId}/${shortSvc}/${p.path}` : `${spaceId}/${shortSvc}`;
      const abilities = {};
      const acts = p.actions.map((a) => (a.includes('/') ? a : `${p.service}/${a}`));
      for (const act of acts) abilities[act] = [];
      att[resource] = abilities;
      normalizedResources.push({ service: shortSvc, space: spaceId, path: p.path, actions: acts });
    }
    const auth = `${b64u({ alg: 'EdDSA', typ: 'JWT' })}.${b64u({ iss: issuer, aud: audience, exp: expSec, prf: [], att })}.${b64u('sig')}`;
    const cid = cidOf(auth);
    statusMap.set(cid, 'active');
    sessionsByCred.set(cid, {
      delegationHeader: { Authorization: `Bearer ${auth}` },
      delegationCid: cid,
      spaceId,
      address: ownerAddress,
      chainId,
      caps: normalizedResources,
    });
    return {
      cid,
      delegationHeader: { Authorization: `Bearer ${auth}` },
      ownerAddress,
      chainId,
      host: HOST,
      spaceId,
      path: perms[0]?.path ?? '',
      actions: normalizedResources[0]?.actions ?? [],
      expiry,
      delegateDID: audience,
      delegatorDID: `did:pkh:eip155:${chainId}:${ownerAddress.toLowerCase()}`,
      disableSubDelegation,
      resources: normalizedResources,
    };
  }

  function kvFor(spaceId) {
    const sp = getSpace(spaceId);
    return {
      space: spaceId,
      async get(key) {
        if (!sp.map.has(key)) return { ok: false, error: { code: 'KV_NOT_FOUND', meta: { status: 404 } } };
        const raw = sp.map.get(key);
        let data = raw;
        try { data = JSON.parse(raw); } catch { /* plain text value such as me/orders/default.md */ }
        return { ok: true, data: { data, headers: { etag: 'e1' } } };
      },
      async put(key, val, opts) {
        const str = typeof val === 'string' ? val : JSON.stringify(val);
        if (opts?.ifNoneMatch === '*' && sp.map.has(key)) {
          return { ok: false, error: { code: 'KV_PRECONDITION_FAILED', meta: { status: 412 } } };
        }
        sp.map.set(key, str);
        return { ok: true, data: {} };
      },
      async list({ prefix }) {
        const keys = [...sp.map.keys()].filter((k) => k.startsWith(prefix)).sort();
        return { ok: true, data: { keys, truncated: false } };
      },
      async changes({ prefix }) {
        const changes = [...sp.map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, deleted: false }));
        return { ok: true, data: { changes, cursor: String(sp.map.size), more: false } };
      },
    };
  }

  function createNode() {
    let holderDid = '';
    let sessionDid = '';
    let restorable;
    let verifiedCaps = [];
    let verifiedSpaces = [];
    const installedDelegations = [];
    return {
      get credentialHolderDid() { return holderDid; },
      get sessionDid() { return sessionDid; },
      get restorableSession() { return restorable; },
      address: undefined,
      async restoreSession(s) {
        const rec = sessionsByCred.get(s.delegationCid);
        const did = s.verificationMethod.split('#')[0];
        holderDid = did;
        sessionDid = `${did}#${did.slice(8)}`;
        if (rec) {
          this.address = rec.address;
          restorable = { address: rec.address, chainId: rec.chainId, spaceId: rec.spaceId };
          verifiedCaps = rec.caps;
          verifiedSpaces = [rec.spaceId];
        } else {
          restorable = { address: '0x' + '00'.repeat(20), chainId: 1, spaceId: s.spaceId };
        }
      },
      getVerifiedSessionCapabilities() { return verifiedCaps; },
      getVerifiedSessionSpaces() { return verifiedSpaces; },
      computeDelegationCid(auth) { return cidOf(auth.replace(/^Bearer\s+/i, '')); },
      getRuntimePermissionDelegations() { return [...installedDelegations]; },
      async useDelegation(d) { installedDelegations.push(d); },
      async useRuntimeDelegation(d) { installedDelegations.push(d); },
      async getDelegationStatus(cid) {
        const st = statusMap.get(cid) ?? 'not_found';
        return { ok: true, data: { cid, status: st, exists: st !== 'not_found', active: st === 'active', revoked: st === 'revoked', expired: false } };
      },
      async revokeDelegation(cid) {
        statusMap.set(cid, 'revoked');
        return { ok: true, data: { revoked: true, cid } };
      },
      async delegateTo(did, perms, opts) {
        const spaceId = perms[0]?.space ?? restorable.spaceId;
        const expiryMs = Date.now() + (opts?.expiry ?? 7 * 86_400_000);
        const d = mintCompactUcan({
          issuer: sessionDid,
          audience: did,
          ownerAddress: restorable.address,
          chainId: restorable.chainId,
          spaceId,
          perms: perms.map((p) => ({ ...p, space: spaceId })),
          expiryMs,
          disableSubDelegation: opts?.disableSubDelegation !== false,
        });
        if (opts?.disableSubDelegation === false) d.disableSubDelegation = false;
        await opts?.onPrepared?.(d);
        return { delegation: d, prompted: false };
      },
      kvForSpace(spaceId) { return kvFor(spaceId); },
      hooks: { async *subscribe() {} },
    };
  }

  function walletAdapter(wallet) {
    return {
      priv: wallet.priv,
      address: wallet.address,
      checksumAddress: toEip55(wallet.address),
      chainId: wallet.chainId,
      account: wallet.account,
      checksumAccount: `did:pkh:eip155:${wallet.chainId}:${toEip55(wallet.address)}`,
      spaceId: wallet.spaceId,
      signEip191(message) {
        const raw = new TextEncoder().encode(message);
        const prefix = new TextEncoder().encode(`\x19Ethereum Signed Message:\n${raw.length}`);
        const full = new Uint8Array(prefix.length + raw.length);
        full.set(prefix, 0);
        full.set(raw, prefix.length);
        const digest = keccak_256(full);
        const rec = secp256k1.sign(digest, wallet.priv, { prehash: false, format: 'recovered' });
        const sig = new Uint8Array(65);
        sig.set(rec.subarray(1, 65), 0);
        sig[64] = rec[0] + 27;
        return sig;
      },
    };
  }

  function createOwner(wallet, verifyEmail) {
    const ownerSession = makeEdKey();
    const ownerKey = makeEd25519Key();
    const cidSeed = 'owner-sess-' + wallet.address.slice(2, 10);
    const kv = kvFor(wallet.spaceId);
    const ownerProof = cleanProof(
      makeRootProof(walletAdapter(wallet), ownerKey.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }]),
    );
    const cid = cidSeed;
    const client = {
      address: wallet.address,
      sessionDid: ownerSession.did,
      async delegateTo(did, perms, opts) {
        const d = mintCompactUcan({
          issuer: ownerSession.did,
          audience: did,
          ownerAddress: wallet.address,
          chainId: wallet.chainId,
          spaceId: wallet.spaceId,
          perms,
          expiryMs: Date.now() + (opts?.expiry ?? 7 * 86_400_000),
          disableSubDelegation: opts?.disableSubDelegation !== false,
        });
        if (opts?.disableSubDelegation === false) d.disableSubDelegation = false;
        await opts?.onPrepared?.(d);
        return { delegation: d, prompted: false };
      },
      async revokeDelegation(c) { statusMap.set(c, 'revoked'); return { ok: true, data: { revoked: true, cid: c } }; },
      async getDelegationStatus(c) {
        const st = statusMap.get(c) ?? 'active';
        return { ok: true, data: { cid: c, status: st, exists: true, active: st === 'active', revoked: st === 'revoked', expired: false } };
      },
    };
    const sessionRecord = {
      delegationHeader: { Authorization: `Bearer ${ownerProof.rootCacao}` },
      delegationCid: ownerProof.rootCid,
      spaceId: wallet.spaceId,
      address: wallet.address,
      chainId: wallet.chainId,
      host: HOST,
      verificationMethod: `${ownerKey.did}#${ownerKey.did.slice(8)}`,
      jwk: ownerKey.jwk,
      siwe: `Expiration Time: ${new Date(Date.now() + 30 * 86_400_000).toISOString()}`,
      signature: '0xsig',
      caps: [],
    };
    sessionsByCred.set(cid, sessionRecord);
    sessionsByCred.set(ownerProof.rootCid, sessionRecord);
    const baseAccess = ownerAccess(client, kv, wallet.account, wallet.spaceId, HOST, undefined, ownerProof);
    const access = {
      ...baseAccess,
      capabilityProof: () => ownerProof,
      revokeDelegation: async (c) => { statusMap.set(c, 'revoked'); },
      issueInviteExternalGrant: async ({ inviteId, channel, expiresAt, inviteDid }) => {
        const d = mintCompactUcan({
          issuer: ownerSession.did,
          audience: inviteDid,
          ownerAddress: wallet.address,
          chainId: wallet.chainId,
          spaceId: wallet.spaceId,
          perms: inviteExternalPermissions(inviteId, channel, wallet.spaceId),
          expiryMs: Date.parse(expiresAt),
          disableSubDelegation: false,
        });
        return {
          cid: d.cid,
          channel,
          subject: inviteDid,
          expires: d.expiry.getTime(),
          wire: JSON.stringify(d),
        };
      },
    };
    const transport = kvTransport(kv);
    Object.assign(transport, { access, delivery: delivery(access, '') });
    return { wallet, kv, client, access, transport, ownerSession, ownerKey, ownerProof, sessionRecord, verifyEmail };
  }

  function registerGrant(prefix, perms, key, ownerCtx) {
    const cid = `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
    const caps = perms.map((p) => ({ ...p, space: ownerCtx.wallet.spaceId }));
    const rec = {
      delegationHeader: { Authorization: `Bearer ${prefix}-grant` },
      delegationCid: cid,
      spaceId: ownerCtx.wallet.spaceId,
      address: ownerCtx.wallet.address,
      chainId: ownerCtx.wallet.chainId,
      siwe: `Expiration Time: ${new Date(Date.now() + 7 * 86_400_000).toISOString()}`,
      signature: '0xsig',
      verificationMethod: `${key.did}#${key.did.slice(8)}`,
      jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x },
      caps,
    };
    sessionsByCred.set(cid, rec);
    return rec;
  }

  function registerAgentGrant(agentId, key, ownerCtx) {
    return registerGrant(`grant-${agentId.slice(-8)}`, agentPermissions(agentId), key, ownerCtx);
  }

  function registerOwnerGrant(key, ownerCtx) {
    const proof = cleanProof(
      makeRootProof(walletAdapter(ownerCtx.wallet), key.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }]),
    );
    const caps = ownerPermissions().map((p) => ({ ...p, space: ownerCtx.wallet.spaceId }));
    const rec = {
      delegationHeader: { Authorization: `Bearer ${proof.rootCacao}` },
      delegationCid: proof.rootCid,
      spaceId: ownerCtx.wallet.spaceId,
      address: ownerCtx.wallet.address,
      chainId: ownerCtx.wallet.chainId,
      siwe: `Expiration Time: ${new Date(Date.now() + 30 * 86_400_000).toISOString()}`,
      signature: '0xsig',
      verificationMethod: `${key.did}#${key.did.slice(8)}`,
      jwk: { kty: 'OKP', crv: 'Ed25519', x: key.jwk.x },
      caps,
    };
    sessionsByCred.set(proof.rootCid, rec);
    return rec;
  }

  /** A member's own backup grant, in the member's own space (`memberCtx` from createOwner). */
  function registerBackupGrant(backupId, key, memberCtx) {
    return registerGrant('backup-grant', backupPermissions(backupId), key, memberCtx);
  }

  return { createNode, createOwner, registerAgentGrant, registerOwnerGrant, registerBackupGrant, getSpace, kvFor };
}
