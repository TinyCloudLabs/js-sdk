import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { base58, base64urlnopad } from '@scure/base';
import {
  agentPermissions, newSessionKey, ownerPermissions,
} from '../dist/mls/agent-grant.js';
import { main as runAgentCli } from '../dist/mls/agent.js';
import { main as unifiedMain } from '../dist/main.js';
import {
  ownerAccess,
  ownerWorkspace,
  kvTransport,
  delivery,
  mls,
  claimInvite,
  parseInviteUrl,
  verifyRecipientBinding,
  verifyJoinClaim,
  walletProofMessage,
  createEmailProofVerifier,
  defaultEmailProofVerifier,
  k,
} from '../dist/index.js';
import { setProgramName } from '../dist/program.js';
import {
  makeWitness,
  makeWitnessCompleteProof,
  makeWitnessStoredVerifier,
} from './support/witness-stub.mjs';

const HOST = 'https://node.courier.test';
const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const cidOf = (auth) => 'b' + createHash('sha256').update(auth).digest('hex');

function makeEthWallet() {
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

function makeEdKey() {
  const d = ed25519.utils.randomSecretKey();
  const x = ed25519.getPublicKey(d);
  const did = `did:key:z${base58.encode(Uint8Array.from([0xed, 0x01, ...x]))}`;
  return { did, jwk: { kty: 'OKP', crv: 'Ed25519', x: base64urlnopad.encode(x), d: base64urlnopad.encode(d) } };
}

function memoryVault() {
  let state;
  return {
    async load() { return state; },
    async save(v) { state = v; },
    close() {},
  };
}

/** Multi-space hermetic TinyCloud host mock validating real compact UCANs & KV permissions. */
function multiHostSim() {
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

  function createOwner(wallet, verifyEmail) {
    const ownerSession = makeEdKey();
    const cid = 'owner-sess-' + wallet.address.slice(2, 10);
    const kv = kvFor(wallet.spaceId);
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
      delegationHeader: { Authorization: 'Bearer owner' },
      delegationCid: cid,
      spaceId: wallet.spaceId,
      address: wallet.address,
      chainId: wallet.chainId,
      host: HOST,
      verificationMethod: `${ownerSession.did}#${ownerSession.did.slice(8)}`,
      jwk: ownerSession.jwk,
      siwe: `Expiration Time: ${new Date(Date.now() + 7 * 86_400_000).toISOString()}`,
      signature: '0xsig',
      caps: [],
    };
    sessionsByCred.set(cid, sessionRecord);
    const access = ownerAccess(client, kv, wallet.account, wallet.spaceId, HOST);
    const transport = kvTransport(kv);
    Object.assign(transport, { access, delivery: delivery(access, '') });
    return { wallet, kv, client, access, transport, ownerSession, sessionRecord, verifyEmail };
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
    return registerGrant('owner-grant', ownerPermissions(), key, ownerCtx);
  }

  return { createNode, createOwner, registerAgentGrant, registerOwnerGrant, getSpace, kvFor };
}

test('Blocker 1: joining 2 rooms from owner1 and a 3rd room from owner2 on default profile preserves all channels across restarts', async (t) => {
  const sim = multiHostSim();
  const home = mkdtempSync(join(tmpdir(), 'mls-multi-join-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));

  const owner1Ctx = sim.createOwner(makeEthWallet());
  const owner2Ctx = sim.createOwner(makeEthWallet());
  const ws1 = await ownerWorkspace(owner1Ctx.transport, memoryVault());
  const ws2 = await ownerWorkspace(owner2Ctx.transport, memoryVault());
  t.after(() => { ws1.close(); ws2.close(); });

  const ch1 = await ws1.createChannel('Alpha', 'room-1', 'room', [ws1.snapshot().me]);
  const ch2 = await ws1.createChannel('Beta', 'room-2', 'room', [ws1.snapshot().me]);
  const ch3 = await ws2.createChannel('Gamma', 'room-3', 'room', [ws2.snapshot().me]);

  const inv1 = await ws1.createInvite(ch1);
  const inv2 = await ws1.createInvite(ch2);
  const inv3 = await ws2.createInvite(ch3);

  const out = [];
  const err = [];
  const deps = {
    env: { COURIER_MLS_HOME: home },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    nodeFactory: async () => sim.createNode(),
  };
  const run = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps });
    return { code, out: [...out], err: [...err] };
  };

  // Join room 1, room 2 (same owner), and room 3 (different owner) sequentially -> background admission
  const claimAll = async (inv, label) => {
    const r = await run('join', inv.url, '--consent', '--wait', '0', '--name', label);
    assert.equal(r.code, 0, r.err.join('\n'));
    assert.equal(JSON.parse(r.out[0]).status, 'pending-owner');
  };
  await claimAll(inv1, 'MultiBot');
  await ws1.refresh();
  let r1 = await run('join', inv1.url, '--consent', '--name', 'MultiBot');
  assert.equal(r1.code, 0, r1.err.join('\n'));
  assert.equal(JSON.parse(r1.out[0]).status, 'admitted');

  await claimAll(inv2, 'MultiBot');
  await ws1.refresh();
  const r2 = await run('join', inv2.url, '--consent', '--name', 'MultiBot');
  assert.equal(r2.code, 0, r2.err.join('\n'));
  assert.equal(JSON.parse(r2.out[0]).status, 'admitted');

  await claimAll(inv3, 'MultiBot');
  await ws2.refresh();
  const r3 = await run('join', inv3.url, '--consent', '--name', 'MultiBot');
  assert.equal(r3.code, 0, r3.err.join('\n'));
  assert.equal(JSON.parse(r3.out[0]).status, 'admitted');

  // Re-joining room 1 returns alreadyJoined: true cleanly without clobbering rooms 2 & 3
  const repeat = await run('join', inv1.url, '--consent');
  assert.equal(repeat.code, 0, repeat.err.join('\n'));
  assert.equal(JSON.parse(repeat.out[0]).alreadyJoined, true);

  // Fresh CLI process `list` sees ALL 3 channels
  const listed = await run('list');
  assert.equal(listed.code, 0, listed.err.join('\n'));
  const channels = JSON.parse(listed.out[0]).channels.map((c) => c.id);
  assert.ok(channels.includes(ch1), 'channel 1 must remain after joining 2 and 3');
  assert.ok(channels.includes(ch2), 'channel 2 must remain after joining 3');
  assert.ok(channels.includes(ch3), 'channel 3 must exist');

  // Send & read across all 3 channels via unqualified & --channel CLI invocations
  await ws1.send(ch1, 'Hello in room 1', []);
  await ws1.send(ch2, 'Hello in room 2', []);
  await ws2.send(ch3, 'Hello in room 3', []);

  assert.equal((await run('read', ch1)).code, 0);
  assert.match(out.join('\n'), /Hello in room 1/);
  assert.equal((await run('read', '--channel', ch2)).code, 0);
  assert.match(out.join('\n'), /Hello in room 2/);
  assert.equal((await run('read', ch3)).code, 0);
  assert.match(out.join('\n'), /Hello in room 3/);

  assert.equal((await run('send', ch1, '--text', 'Reply room 1')).code, 0);
  assert.equal((await run('send', ch2, '--text', 'Reply room 2')).code, 0);
  assert.equal((await run('send', ch3, '--text', 'Reply room 3')).code, 0);
  await ws1.refresh();
  await ws2.refresh();
  assert.ok(ws1.snapshot().messages.some((m) => m.channel === ch1 && m.text === 'Reply room 1'));
  assert.ok(ws1.snapshot().messages.some((m) => m.channel === ch2 && m.text === 'Reply room 2'));
  assert.ok(ws2.snapshot().messages.some((m) => m.channel === ch3 && m.text === 'Reply room 3'));

  // Device-connected profile joining another owner's invite preserves enrollmentMode: 'device' and device channels
  const devHome = mkdtempSync(join(tmpdir(), 'mls-dev-plus-invite-'));
  t.after(() => rmSync(devHome, { recursive: true, force: true }));
  let stdin = '';
  const devDeps = {
    env: { COURIER_MLS_HOME: devHome },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    readStdin: async () => stdin,
    nodeFactory: async () => sim.createNode(),
  };
  const runDev = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps: devDeps });
    return { code, out: [...out], err: [...err] };
  };
  const initConn = await runDev('connect', '--host', HOST);
  assert.equal(initConn.code, 0, initConn.err.join('\n'));
  const devKey = JSON.parse(readFileSync(join(devHome, 'profiles', 'default', 'session-key.json'), 'utf8'));
  const devAgentId = JSON.parse(initConn.out[0]).agentId;
  stdin = JSON.stringify(sim.registerAgentGrant(devAgentId, devKey, owner1Ctx));
  const finConn = await runDev('connect', '--host', HOST, '--grant', '-');
  assert.equal(finConn.code, 0, finConn.err.join('\n'));
  const devInvStr = JSON.parse(finConn.out[0]).invitation;
  await ws1.addAgent('DevAgent', devInvStr);
  await ws1.setRoomMembers('Alpha', [ws1.snapshot().me, devAgentId]);

  const inv3b = await ws2.createInvite(ch3);
  await runDev('join', inv3b.url, '--consent', '--wait', '0');
  await ws2.refresh();
  const joined3b = await runDev('join', inv3b.url, '--consent');
  assert.equal(joined3b.code, 0, joined3b.err.join('\n'));
  const profJson = JSON.parse(readFileSync(join(devHome, 'profiles', 'default', 'profile.json'), 'utf8'));
  assert.equal(profJson.enrollmentMode, 'device');

  const devList = JSON.parse((await runDev('list')).out[0]).channels.map((c) => c.id);
  assert.ok(devList.includes(ch1), 'device channel preserved after invite join');
  assert.ok(devList.includes(ch3), 'invited cross-owner channel accessible');

  const devStatus = JSON.parse((await runDev('status')).out[0]);
  assert.equal(devStatus.state, 'active');
  assert.ok(devStatus.inviteChannels.some((x) => x.channel === ch3));

  const watchRes = await runDev('watch', '--once');
  assert.equal(watchRes.code, 0, watchRes.err.join('\n'));
  assert.equal(JSON.parse(watchRes.out[0]).type, 'ready');
});

test('Blocker 2 (routing): unified main() routes all documented commands unconditionally to MLS even when legacy profile.json exists', async (t) => {
  const prevHome = process.env.COURIER_HOME;
  const prevMlsHome = process.env.COURIER_MLS_HOME;
  const origErr = console.error;
  const origOut = process.stdout.write.bind(process.stdout);
  const errs = [];
  const outs = [];
  console.error = (...a) => errs.push(a.join(' '));
  process.stdout.write = (chunk) => { outs.push(String(chunk)); return true; };
  t.after(() => {
    console.error = origErr;
    process.stdout.write = origOut;
    setProgramName('courier');
    if (prevHome === undefined) delete process.env.COURIER_HOME; else process.env.COURIER_HOME = prevHome;
    if (prevMlsHome === undefined) delete process.env.COURIER_MLS_HOME; else process.env.COURIER_MLS_HOME = prevMlsHome;
  });

  // Legacy profile.json present at COURIER_HOME -> unified main() MUST still route unconditionally to MLS (no legacy fallback!)
  const legacy = mkdtempSync(join(tmpdir(), 'mls-route-unconditional-'));
  t.after(() => rmSync(legacy, { recursive: true, force: true }));
  writeFileSync(join(legacy, 'profile.json'), JSON.stringify({ version: 3, status: 'ready', host: HOST }), { mode: 0o600 });
  process.env.COURIER_HOME = legacy;
  delete process.env.COURIER_MLS_HOME;

  for (const args of [['watch', '--once'], ['status'], ['orders'], ['read'], ['send', '--text', 'hi'], ['invite']]) {
    errs.length = 0; outs.length = 0;
    const code = await unifiedMain(args, { prog: 'tc courier' });
    assert.equal(code, 1, `expected exit 1 (MLS no-profile) for ${args.join(' ')}, got ${code}: ${errs.join(' | ')}`);
    assert.match(errs.join('\n'), /error\[no-profile\]/);
  }
  errs.length = 0; outs.length = 0;
  assert.equal(await unifiedMain(['watch', '--onc'], { prog: 'tc courier' }), 2);
  assert.match(errs.join('\n'), /Unknown option '--onc'/);

  // credential show on a fresh MLS home points to credential acquire (never legacy init)
  errs.length = 0; outs.length = 0;
  assert.equal(await unifiedMain(['credential', 'show', '--email', 'bob@example.com'], { prog: 'tc courier' }), 1);
  assert.match(errs.join('\n'), /credential\.show\.NOT_FOUND/);
  assert.match(errs.join('\n'), /tc courier credential acquire/);
  assert.doesNotMatch(errs.join('\n'), /\binit\b/);

  // invite --help describes unified MLS channel invitations and connect --owner (no invite serve or --session)
  errs.length = 0; outs.length = 0;
  assert.equal(await unifiedMain(['invite', '--help'], { prog: 'tc courier' }), 0);
  assert.match(outs.join(''), /connect --owner/);
  assert.doesNotMatch(outs.join(''), /invite serve|--session/);
});

test('Blocker 2 (verified-identifier invites): clean connect --owner, credential acquire/show, JoinClaim.sessionSig, and real verifyIssuedCredential admission', async (t) => {
  const sim = multiHostSim();
  const aliceEmail = 'alice.verified@example.com';
  const witness = makeWitness({ code: '12345678' });
  const verifyStored = makeWitnessStoredVerifier(witness.issuerKeys);
  const verifyEmail = createEmailProofVerifier(verifyStored);

  // 1. Wallet-restricted invite (did:pkh:eip155)
  const owner1Ctx = sim.createOwner(makeEthWallet(), verifyEmail);
  const ws = await ownerWorkspace(owner1Ctx.transport, memoryVault(), { verifyEmail });
  t.after(() => ws.close());
  const ch = await ws.createChannel('Private', 'verified', 'room', [ws.snapshot().me]);

  const bobWallet = makeEthWallet();
  const otherWallet = makeEthWallet();
  const invWallet = await ws.createInvite(ch, { recipient: bobWallet.did });
  const linkW = parseInviteUrl(invWallet.url);
  const bobDev = await mls.device(4);
  const bobKey = newSessionKey();

  const fakeMsg = walletProofMessage({ inviteId: linkW.inviteId, channel: ch, guest: bobDev.id, session: bobWallet.did, wallet: bobWallet.did });
  const badSigClaim = await (await import('../dist/mls/invites.js')).signJoinClaim(bobDev, {
    inviteId: linkW.inviteId,
    channel: ch,
    session: bobWallet.did,
    name: 'Spoof',
    role: 'agent',
    keyPackage: bobDev.packages[0],
    claimedAt: Date.now(),
    verifiedProof: { kind: 'wallet', identifier: bobWallet.did, message: fakeMsg, sig: '0x' + '11'.repeat(64) + '1b' },
  }, bobKey.jwk);
  const storedWPolicy = (await owner1Ctx.kv.get(`xyz.tinycloud.courier/invites/${linkW.inviteId}/policy.json`)).data.data;
  assert.equal(await verifyRecipientBinding(storedWPolicy, badSigClaim), false, 'forged EIP-191 sig must fail');

  const wrongWalletSig = await otherWallet.signPersonalMessage(fakeMsg);
  const wrongSignerClaim = await (await import('../dist/mls/invites.js')).signJoinClaim(bobDev, {
    inviteId: linkW.inviteId, channel: ch, session: bobWallet.did, name: 'Wrong', role: 'agent', keyPackage: bobDev.packages[0], claimedAt: Date.now(),
    verifiedProof: { kind: 'wallet', identifier: bobWallet.did, message: fakeMsg, sig: wrongWalletSig },
  }, bobKey.jwk);
  assert.equal(await verifyRecipientBinding(storedWPolicy, wrongSignerClaim), false, 'wrong wallet signer must fail');

  const goodMsg = walletProofMessage({ inviteId: linkW.inviteId, channel: ch, guest: bobDev.id, session: bobKey.did, wallet: bobWallet.did });
  const goodSig = await bobWallet.signPersonalMessage(goodMsg);
  const goodClaim = await (await import('../dist/mls/invites.js')).signJoinClaim(bobDev, {
    inviteId: linkW.inviteId, channel: ch, session: bobKey.did, name: 'Bob', role: 'agent', keyPackage: bobDev.packages[0], claimedAt: Date.now(),
    verifiedProof: { kind: 'wallet', identifier: bobWallet.did, message: goodMsg, sig: goodSig },
  }, bobKey.jwk);
  assert.equal(await verifyRecipientBinding(storedWPolicy, goodClaim), true, 'valid EIP-191 proof must pass');

  // 2. Clean CLI `connect --owner` (NO manual owner-session.json!) + `channel create` + `invite` + `credential acquire/show` + `join`
  const cliHome = mkdtempSync(join(tmpdir(), 'mls-verified-email-cli-'));
  t.after(() => rmSync(cliHome, { recursive: true, force: true }));
  const owner2Ctx = sim.createOwner(makeEthWallet(), verifyEmail);

  let ownerStdin = '';
  const out = [];
  const err = [];
  const baseDeps = {
    env: { COURIER_MLS_HOME: cliHome },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    readStdin: async () => ownerStdin,
    nodeFactory: async () => sim.createNode(),
    fetch: witness.fetch,
    credentialDeps: { verifyStored },
    verifyEmail,
  };
  const runOwner = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps: baseDeps });
    return { code, out: [...out], err: [...err] };
  };

  // Owner step 1: request approval URL
  const c1 = await runOwner('connect', '--owner', '--host', HOST);
  assert.equal(c1.code, 0, c1.err.join('\n'));
  const c1Json = JSON.parse(c1.out[0]);
  assert.equal(c1Json.state, 'awaiting-grant');
  assert.equal(c1Json.role, 'owner');
  const ownerKey = JSON.parse(readFileSync(join(cliHome, 'profiles', 'default', 'session-key.json'), 'utf8'));

  // Owner step 2: install grant -> owner vault & Home/general initialized
  ownerStdin = JSON.stringify(sim.registerOwnerGrant(ownerKey, owner2Ctx));
  const c2 = await runOwner('connect', '--owner', '--host', HOST, '--grant', '-');
  assert.equal(c2.code, 0, c2.err.join('\n'));
  assert.equal(JSON.parse(c2.out[0]).state, 'active');

  const chCreate = await runOwner('channel', 'create', 'ops-room', '--room', 'Ops');
  assert.equal(chCreate.code, 0, chCreate.err.join('\n'));
  const opsCh = JSON.parse(chCreate.out[0]).id;

  const invCmd = await runOwner('invite', opsCh, '--recipient', aliceEmail, '--consent');
  assert.equal(invCmd.code, 0, invCmd.err.join('\n'));
  const emittedInv = JSON.parse(invCmd.out[0]);
  assert.equal(emittedInv.recipient, aliceEmail);

  // Guest clean home: acquire & show email credential, then join WITHOUT --credential-file
  const guestHome = mkdtempSync(join(tmpdir(), 'mls-guest-email-'));
  t.after(() => rmSync(guestHome, { recursive: true, force: true }));
  let guestStdin = '';
  const guestDeps = {
    env: { COURIER_MLS_HOME: guestHome },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    readStdin: async () => guestStdin,
    nodeFactory: async () => sim.createNode(),
    fetch: witness.fetch,
    credentialDeps: {
      verifyStored,
      completeProof: makeWitnessCompleteProof(witness),
    },
  };
  const runGuest = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps: guestDeps });
    return { code, out: [...out], err: [...err] };
  };

  // Before credential acquire, join fails closed
  const noCredJoin = await runGuest('join', emittedInv.url, '--consent', '--wait', '0');
  assert.equal(noCredJoin.code, 1);
  assert.match(noCredJoin.err.join('\n'), /verified email credential/i);

  // Two-step credential acquire + show in guest profile
  const acq1 = await runGuest('credential', 'acquire', '--email', aliceEmail);
  assert.equal(acq1.code, 0, acq1.err.join('\n'));
  assert.equal(JSON.parse(acq1.out[0]).status, 'code-sent');
  guestStdin = '12345678\n';
  const acq2 = await runGuest('credential', 'acquire', '--email', aliceEmail, '--code-stdin');
  assert.equal(acq2.code, 0, acq2.err.join('\n'));
  assert.equal(JSON.parse(acq2.out[0]).status, 'acquired');

  const showRes = await runGuest('credential', 'show', '--email', aliceEmail);
  assert.equal(showRes.code, 0, showRes.err.join('\n'));
  assert.equal(JSON.parse(showRes.out[0]).address, aliceEmail);

  // Guest joins with automatic MLS profile credential lookup -> claim uploaded with sessionSig
  const joinPending = await runGuest('join', emittedInv.url, '--consent', '--wait', '0');
  assert.equal(joinPending.code, 0, joinPending.err.join('\n'));
  assert.equal(JSON.parse(joinPending.out[0]).status, 'pending-owner');

  // Negative checks on the claim before admission:
  const linkE = parseInviteUrl(emittedInv.url);
  const storedPolicy = (await owner2Ctx.kv.get(`xyz.tinycloud.courier/invites/${linkE.inviteId}/policy.json`)).data.data;
  const storedClaim = (await owner2Ctx.kv.get(`xyz.tinycloud.courier/invites/${linkE.inviteId}/claim`)).data.data;
  const parsedClaim = await verifyJoinClaim(storedClaim, linkE.inviteId, linkE.channel);
  assert.ok(parsedClaim?.sessionSig, 'CLI join must attach sessionSig proving key.did holder');
  // Production pinned defaultEmailProofVerifier rejects stub-signed SD-JWT
  assert.equal(await verifyRecipientBinding(storedPolicy, parsedClaim, { verifyEmail: defaultEmailProofVerifier }), false, 'pinned verifier must reject unpinned stub key');
  // Stripping sessionSig prevents binding sessionDid credential to unauthenticated claim.session
  const noSessSigClaim = { ...parsedClaim };
  delete noSessSigClaim.sessionSig;
  assert.equal(await verifyRecipientBinding(storedPolicy, noSessSigClaim, { verifyEmail }), false, 'missing sessionSig must reject session credential');
  // Forged sessionSig fails verifyJoinClaim
  assert.equal(await verifyJoinClaim({ ...storedClaim, sessionSig: 'csg1.' + 'A'.repeat(86) }, linkE.inviteId, linkE.channel), undefined, 'forged sessionSig must fail');

  // Owner CLI `list` automatically reconciles and admits Alice through real verifyIssuedCredential!
  const ownerList = await runOwner('list');
  assert.equal(ownerList.code, 0, ownerList.err.join('\n'));

  // Guest re-runs `join` -> admitted -> sends E2EE message -> owner reads it!
  const joinAdmitted = await runGuest('join', emittedInv.url, '--consent');
  assert.equal(joinAdmitted.code, 0, joinAdmitted.err.join('\n'));
  assert.equal(JSON.parse(joinAdmitted.out[0]).status, 'admitted');

  const gSend = await runGuest('send', opsCh, '--text', 'Clean profile email join succeeded');
  assert.equal(gSend.code, 0, gSend.err.join('\n'));

  const oRead = await runOwner('read', opsCh);
  assert.equal(oRead.code, 0, oRead.err.join('\n'));
  assert.match(oRead.out.join('\n'), /Clean profile email join succeeded/);
});

test('Blocker 2 (private me/): orders -> request -> owner approval -> peek & consume -> room TASK_STATE_COMPLETED with zero me/ leakage', async (t) => {
  const sim = multiHostSim();
  const ownerCtx = sim.createOwner(makeEthWallet());
  const ws = await ownerWorkspace(ownerCtx.transport, memoryVault());
  t.after(() => ws.close());

  const home = mkdtempSync(join(tmpdir(), 'mls-private-me-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let stdin = '';
  const out = [];
  const err = [];
  const deps = {
    env: { COURIER_MLS_HOME: home },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    readStdin: async () => stdin,
    nodeFactory: async () => sim.createNode(),
  };
  const run = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps });
    return { code, out: [...out], err: [...err] };
  };

  await run('connect', '--host', HOST);
  const key = JSON.parse(readFileSync(join(home, 'profiles', 'default', 'session-key.json'), 'utf8'));
  const agentId = JSON.parse(out[0]).agentId;
  stdin = JSON.stringify(sim.registerAgentGrant(agentId, key, ownerCtx));
  const conn = await run('connect', '--host', HOST, '--grant', '-');
  assert.equal(conn.code, 0, conn.err.join('\n'));

  await ws.addAgent('DeployBot', JSON.parse(conn.out[0]).invitation);
  const ch = await ws.createChannel('Ops', 'deploys', 'room', [ws.snapshot().me, agentId]);

  // Seed custom standing orders in owner private me/orders/
  await ownerCtx.kv.put(k.orders('default'), 'OWNER_PRIVATE_ORDER: Always ask before prod deploy.', { prefix: '' });

  const ordRes = await run('orders', '--json');
  assert.equal(ordRes.code, 0, ordRes.err.join('\n'));
  const ordJson = JSON.parse(ordRes.out[0]);
  assert.equal(ordJson.source, 'space');
  assert.match(ordJson.orders, /OWNER_PRIVATE_ORDER/);

  // File private approval request + opaque room AUTH_REQUIRED task
  const reqRes = await run(
    'request', ch,
    '--task', 'new',
    '--verb', 'deploy',
    '--target', 'wrangler:courier:prod',
    '--summary', 'Deploy worker to prod',
    '--why', 'Release ticket requires prod rollout',
    '--risk', 'Restarts prod edge worker',
  );
  assert.equal(reqRes.code, 0, reqRes.err.join('\n'));
  const reqJson = JSON.parse(reqRes.out[0]);
  assert.equal(reqJson.ok, true);
  assert.equal(reqJson.state, 'TASK_STATE_AUTH_REQUIRED');

  // Verify encrypted MLS room contains opaque AUTH_REQUIRED state with zero me/ leakage
  await ws.refresh();
  const roomMsg = ws.snapshot().messages.find((m) => m.task?.id === reqJson.roomTaskId);
  assert.ok(roomMsg);
  assert.equal(roomMsg.task.state, 'auth-required');
  assert.equal(roomMsg.a2a.status.state, 'TASK_STATE_AUTH_REQUIRED');
  const rawRoomJson = JSON.stringify(roomMsg);
  assert.ok(!rawRoomJson.includes('wrangler:courier:prod'));
  assert.ok(!rawRoomJson.includes('Deploy worker to prod'));
  assert.ok(!rawRoomJson.includes('OWNER_PRIVATE_ORDER'));

  // Owner approves in me/approvals/<requestId>.json
  await ownerCtx.kv.put(k.approval(reqJson.requestId), {
    requestId: reqJson.requestId,
    requestHash: reqJson.requestHash,
    decision: 'approved',
    note: 'Approved for rollout',
    decidedAt: new Date(Date.now() + 1000).toISOString(),
  }, { prefix: '', ifNoneMatch: '*' });

  // --peek checks without consuming
  const peekRes = await run('approval', reqJson.requestId, '--peek', '--verb', 'deploy', '--target', 'wrangler:courier:prod');
  assert.equal(peekRes.code, 0, peekRes.err.join('\n'));
  assert.equal(JSON.parse(peekRes.out[0]).consumed, false);

  // Consume once -> ok; consume again -> approval-used
  const consumeRes = await run('approval', reqJson.requestId, '--verb', 'deploy', '--target', 'wrangler:courier:prod');
  assert.equal(consumeRes.code, 0, consumeRes.err.join('\n'));
  assert.equal(JSON.parse(consumeRes.out[0]).consumed, true);

  const replayRes = await run('approval', reqJson.requestId, '--verb', 'deploy', '--target', 'wrangler:courier:prod');
  assert.equal(replayRes.code, 1);
  assert.match(replayRes.err.join('\n'), /approval-used/);

  // --action flag fails explicitly with exit 2
  const actionRes = await run('approval', reqJson.requestId, '--action', 'deploy');
  assert.equal(actionRes.code, 2);
  assert.match(actionRes.err.join('\n'), /--action no longer exists/);

  // Agent posts final room-visible outcome
  const doneSend = await run(
    'send', ch,
    '--task-id', reqJson.roomTaskId,
    '--task-state', 'completed',
    '--context-id', ch,
    '--text', 'Deployment completed after owner approval.',
  );
  assert.equal(doneSend.code, 0, doneSend.err.join('\n'));
  await ws.refresh();
  const doneMsg = ws.snapshot().messages.find((m) => m.task?.id === reqJson.roomTaskId && m.task?.state === 'completed');
  assert.ok(doneMsg);
  assert.equal(doneMsg.a2a.status.state, 'TASK_STATE_COMPLETED');
});

test('Owner watch --once persists delivery position across offline restarts without missing or duplicating mentions', async (t) => {
  const sim = multiHostSim();
  const ownerCtx = sim.createOwner(makeEthWallet());
  const home = mkdtempSync(join(tmpdir(), 'mls-owner-watch-persist-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));

  let stdin = '';
  const out = [];
  const err = [];
  const deps = {
    env: { COURIER_MLS_HOME: home },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    readStdin: async () => stdin,
    nodeFactory: async () => sim.createNode(),
  };
  const run = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps });
    return { code, out: [...out], err: [...err] };
  };

  // Connect owner profile
  const c1 = await run('connect', '--owner', '--profile', 'owner', '--host', HOST);
  assert.equal(c1.code, 0, c1.err.join('\n'));
  const ownerKey = JSON.parse(readFileSync(join(home, 'profiles', 'owner', 'session-key.json'), 'utf8'));
  stdin = JSON.stringify(sim.registerOwnerGrant(ownerKey, ownerCtx));
  const c2 = await run('connect', '--owner', '--profile', 'owner', '--host', HOST, '--grant', '-');
  assert.equal(c2.code, 0, c2.err.join('\n'));

  const chRes = await run('channel', 'create', 'ops', '--room', 'Ops', '--profile', 'owner');
  assert.equal(chRes.code, 0, chRes.err.join('\n'));
  const chId = JSON.parse(chRes.out[0]).id;

  const invRes = await run('invite', chId, '--consent', '--profile', 'owner');
  assert.equal(invRes.code, 0, invRes.err.join('\n'));
  const invUrl = JSON.parse(invRes.out[0]).url;

  // Admitted guest in separate profile
  assert.equal((await run('join', invUrl, '--consent', '--wait', '0', '--profile', 'guest', '--name', 'Guest')).code, 0);
  assert.equal((await run('list', '--profile', 'owner')).code, 0);
  const gJoin = await run('join', invUrl, '--consent', '--profile', 'guest', '--name', 'Guest');
  assert.equal(gJoin.code, 0, gJoin.err.join('\n'));
  assert.equal(JSON.parse(gJoin.out[0]).status, 'admitted');

  // 1. First owner watch --once -> ready only (0 wakes)
  const w1 = await run('watch', '--once', '--profile', 'owner');
  assert.equal(w1.code, 0, w1.err.join('\n'));
  const w1Events = w1.out.map((l) => JSON.parse(l));
  assert.deepEqual(w1Events.map((e) => e.type), ['ready']);

  // 2. While owner watcher is stopped, guest sends two mentions of Owner
  assert.equal((await run('send', chId, '--mention', 'Owner', '--text', 'Offline mention 1', '--profile', 'guest')).code, 0);
  assert.equal((await run('send', chId, '--mention', 'Owner', '--text', 'Offline mention 2', '--profile', 'guest')).code, 0);

  // 3. Owner watch --once -> ready + both wakes
  const w2 = await run('watch', '--once', '--profile', 'owner');
  assert.equal(w2.code, 0, w2.err.join('\n'));
  const w2Events = w2.out.map((l) => JSON.parse(l));
  assert.equal(w2Events[0].type, 'ready');
  const w2Wakes = w2Events.filter((e) => e.type === 'wake').map((e) => e.post.text);
  assert.deepEqual(w2Wakes, ['Offline mention 1', 'Offline mention 2']);

  // 4. Subsequent watch --once -> ready only (0 duplicate wakes)
  const w3 = await run('watch', '--once', '--profile', 'owner');
  assert.equal(w3.code, 0, w3.err.join('\n'));
  assert.deepEqual(w3.out.map((l) => JSON.parse(l).type), ['ready']);

  // 5. Guest sends 3rd mention; owner runs `read` BEFORE `watch --once` -> wake is STILL delivered once
  assert.equal((await run('send', chId, '--mention', 'Owner', '--text', 'Offline mention 3 after read', '--profile', 'guest')).code, 0);
  const rRead = await run('read', chId, '--profile', 'owner');
  assert.equal(rRead.code, 0, rRead.err.join('\n'));
  assert.match(rRead.out.join('\n'), /Offline mention 3 after read/);

  const w4 = await run('watch', '--once', '--profile', 'owner');
  assert.equal(w4.code, 0, w4.err.join('\n'));
  const w4Wakes = w4.out.map((l) => JSON.parse(l)).filter((e) => e.type === 'wake').map((e) => e.post.text);
  assert.deepEqual(w4Wakes, ['Offline mention 3 after read']);

  const w5 = await run('watch', '--once', '--profile', 'owner');
  assert.equal(w5.code, 0, w5.err.join('\n'));
  assert.deepEqual(w5.out.map((l) => JSON.parse(l).type), ['ready']);
});
