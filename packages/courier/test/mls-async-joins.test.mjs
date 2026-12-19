import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as mls from '../dist/mls/mls.js';
import { ownerWorkspace, agentWorkspaceFromInvite } from '../dist/mls/engine.js';
import {
  joinInviteAsync,
  InviteProofRequiredError,
  parseInviteUrl,
  walletProofMessage,
} from '../dist/mls/invites.js';
import { commitSlotKey } from '../dist/mls/commits.js';
import { delivery } from '../dist/mls/delivery.js';
import { MANAGER_ABILITIES } from '../dist/mls/capabilities.js';
import { runWatch } from '../dist/mls/watch.js';
import { main as runAgent } from '../dist/mls/agent.js';
import {
  makeWallet,
  makeEd25519Key,
  makeRootProof,
  cleanProof,
  makeMemoryHub,
  makeMemoryVault,
  makeTicket,
} from './support/capabilities.mjs';

function makeAccessTransport(hub, wallet, proof) {
  const kv = hub.kvFor({ cid: proof.rootCid });
  const hooks = hub.makeHooks(wallet.spaceId);
  const access = {
    account: wallet.account,
    spaceId: wallet.spaceId,
    host: 'https://node.tinycloud.xyz',
    capabilityProof: () => cleanProof(proof),
    async active() { return true; },
    async issue(channel, agent) { return makeTicket(channel, agent, 'b' + 'u'.repeat(58)); },
    async issueInviteExternalGrant({ inviteId, channel, inviteDid }) {
      return makeTicket(channel, inviteDid, `b${inviteId.replace(/[^a-z0-9]/gi, 'c').toLowerCase().padEnd(58, 'c').slice(0, 58)}`);
    },
    async revoke() {},
    async revokeDelegation(cid) { hub.revokedCids.add(cid); },
    async accept() {},
    async bind() {},
    async authority() { return undefined; },
    async kv() { return kv; },
    async hooks() { return hooks; },
    sessionHooks: () => hooks,
  };
  return {
    kv,
    hooks,
    transport: {
      async read(k) { const r = await kv.get(k); return r.ok ? r.data.data : undefined; },
      async create(k, v) { const r = await kv.put(k, v, { ifNoneMatch: '*' }); if (!r.ok) throw Error(r.error?.code); },
      async list(p) { const r = await kv.list({ prefix: p }); return r.ok ? r.data.keys : []; },
      access,
      delivery: delivery(access, ''),
    },
  };
}

function makeGuestTransport(hub, account, spaceId, sessionDid) {
  const kv = hub.kvFor();
  const hooks = hub.makeHooks(spaceId);
  const access = {
    account,
    spaceId,
    session: sessionDid,
    async active() { throw Error('forbidden'); },
    async issue() { throw Error('forbidden'); },
    async revoke() { throw Error('forbidden'); },
    async accept() {},
    async bind() { throw Error('forbidden'); },
    async authority() { return undefined; },
    async kv() { return kv; },
    async hooks() { return hooks; },
    sessionHooks: () => hooks,
  };
  return {
    async read(k) { const r = await kv.get(k); return r.ok ? r.data.data : undefined; },
    async create(k, v) { const r = await kv.put(k, v, { ifNoneMatch: '*' }); if (!r.ok) throw Error(r.error?.code); },
    async list(p) { const r = await kv.list({ prefix: p }); return r.ok ? r.data.keys : []; },
    access,
    delivery: delivery(access, sessionDid),
  };
}

test('offline guests chain External Commits with nobody else online, plus garbage-slot resilience', async () => {
  const wallet = makeWallet(1);
  const hub = makeMemoryHub();
  const mgrKey = makeEd25519Key();
  const now = Date.now();
  const mgrProof = makeRootProof(wallet, mgrKey.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now });
  const mgr = makeAccessTransport(hub, wallet, mgrProof);

  const ws = await ownerWorkspace(mgr.transport, makeMemoryVault(), {
    capabilityProof: cleanProof(mgrProof),
    deviceSeed: mgrKey.secret,
    displayName: 'Room Mgr',
  });
  const roomId = await ws.createRoom('Async Lounge');
  const invite = await ws.createInvite(roomId, { mode: 'anyone', role: 'agent' });
  assert.equal(parseInviteUrl(invite.url).v, 3);

  // Manager goes COMPLETELY OFFLINE before guests join.
  await ws.close();

  // Inject rogue garbage commit at epoch 1 slot 0!
  hub.store.set(commitSlotKey(roomId, 1, 0), JSON.stringify({ garbage: true, notACommit: 'lol' }));

  // Guest 1 joins while manager is offline -> must skip slot 0 and win slot 1!
  const g1Key = makeEd25519Key();
  const g1Dev = await mls.deviceFromSeed(g1Key.secret, 2);
  const j1 = await joinInviteAsync({
    url: invite.url,
    guestDevice: g1Dev,
    guestSession: g1Key.did,
    name: 'Guest One',
    role: 'agent',
    inviteAccess: { kv: hub.kvFor(), hooks: hub.makeHooks(wallet.spaceId) },
    now: now + 1000,
  });
  assert.equal(j1.status, 'admitted');
  assert.equal(j1.mode, 'external-commit');
  assert.equal(j1.commitEpoch, 1);
  assert.equal(j1.commitSlot, 1, 'Skipped garbage slot 0 and won slot 1');
  assert.equal(j1.roomInfo.name, 'Async Lounge', 'Decrypted room name from metaKey');

  // Guest 2 chains onto Guest 1's epoch 1 GroupInfo with nobody else online!
  const g2Key = makeEd25519Key();
  const g2Dev = await mls.deviceFromSeed(g2Key.secret, 2);
  const j2 = await joinInviteAsync({
    url: invite.url,
    guestDevice: g2Dev,
    guestSession: g2Key.did,
    name: 'Guest Two',
    role: 'agent',
    inviteAccess: { kv: hub.kvFor(), hooks: hub.makeHooks(wallet.spaceId) },
    now: now + 2000,
  });
  assert.equal(j2.commitEpoch, 2);
  assert.equal(j2.commitSlot, 0);

  // Guest 1 and Guest 2 exchange messages directly!
  const wsG1 = await agentWorkspaceFromInvite(makeGuestTransport(hub, wallet.account, wallet.spaceId, g1Key.did), makeMemoryVault(), g1Dev, j1, g1Key.did, 'Guest One', 'agent');
  const wsG2 = await agentWorkspaceFromInvite(makeGuestTransport(hub, wallet.account, wallet.spaceId, g2Key.did), makeMemoryVault(), g2Dev, j2, g2Key.did, 'Guest Two', 'agent');
  await wsG1.send(roomId, 'Ping from offline Guest 1', []);
  await wsG2.refresh();
  assert.ok(wsG2.snapshot().messages.some((m) => m.text === 'Ping from offline Guest 1'));

  await wsG1.close();
  await wsG2.close();
});

test('person-only email and wallet invites work browserless and fail clearly when proof is missing', async () => {
  const wallet = makeWallet(1);
  const guestWallet = makeWallet(1);
  const hub = makeMemoryHub();
  const mgrKey = makeEd25519Key();
  const now = Date.now();
  const mgrProof = makeRootProof(wallet, mgrKey.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now });
  const mgr = makeAccessTransport(hub, wallet, mgrProof);

  const ws = await ownerWorkspace(mgr.transport, makeMemoryVault(), {
    capabilityProof: cleanProof(mgrProof),
    deviceSeed: mgrKey.secret,
  });
  const roomId = await ws.createRoom('VIP Room');
  const emailInv = await ws.createInvite(roomId, { mode: 'person', recipient: 'sam@example.com' });
  const walletInv = await ws.createInvite(roomId, { mode: 'person', recipient: guestWallet.account });
  await ws.close();

  // Missing email proof throws actionable InviteProofRequiredError
  const g1Key = makeEd25519Key();
  const g1Dev = await mls.deviceFromSeed(g1Key.secret, 2);
  await assert.rejects(
    joinInviteAsync({
      url: emailInv.url,
      guestDevice: g1Dev,
      guestSession: g1Key.did,
      name: 'Sam Agent',
      inviteAccess: { kv: hub.kvFor() },
      now: now + 500,
    }),
    (e) => e instanceof InviteProofRequiredError && /credential acquire --email sam@example\.com/.test(e.message),
  );

  // Supplying verified email credential joins offline!
  const verifyEmail = async ({ record, email }) => record?.verified === true && email === 'sam@example.com';
  const jEmail = await joinInviteAsync({
    url: emailInv.url,
    guestDevice: g1Dev,
    guestSession: g1Key.did,
    name: 'Sam Agent',
    inviteAccess: { kv: hub.kvFor() },
    verifiedProof: { kind: 'email', identifier: 'sam@example.com', credential: { verified: true } },
    verifyEmail,
    now: now + 1000,
  });
  assert.equal(jEmail.status, 'admitted');

  // Wallet-restricted invite succeeds offline with EIP-191 proof!
  const g2Key = makeEd25519Key();
  const g2Dev = await mls.deviceFromSeed(g2Key.secret, 2);
  const wParsed = parseInviteUrl(walletInv.url);
  const msg = walletProofMessage({ inviteId: wParsed.inviteId, room: roomId, guest: g2Dev.id, session: g2Key.did, wallet: guestWallet.account });
  const sig = guestWallet.signEip191Hex(msg);
  const jWallet = await joinInviteAsync({
    url: walletInv.url,
    guestDevice: g2Dev,
    guestSession: g2Key.did,
    name: 'Wallet Guest',
    inviteAccess: { kv: hub.kvFor() },
    verifiedProof: { kind: 'wallet', identifier: guestWallet.account, message: msg, sig },
    now: now + 2000,
  });
  assert.equal(jWallet.status, 'admitted');
});

test('bug fixes: COURIER_HOME in service units, validate before redeemShortCode, and clear legacy errors', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'courier-bugfixes-'));
  try {
    // Bug fix #1: --install-systemd --dry-run and --install-launchd --dry-run write COURIER_HOME (NOT COURIER_MLS_HOME)
    const unitOut = [];
    const plistOut = [];
    const fakeHost = {
      withAgent: async () => {},
      waitWithSse: async () => {},
      grantExpiresWithin: () => false,
      home: () => dir,
      loadProfile: () => ({ name: 'bot', host: 'https://node.tinycloud.xyz', openkeyHost: 'https://openkey.so', agentId: 'did:key:z1', sessionDid: 'did:key:z2' }),
      loadKey: () => undefined,
      loadGrant: () => undefined,
      safePost: (p) => p,
    };
    const baseDeps = {
      env: { COURIER_HOME: dir, PATH: '/usr/bin:/bin' },
      stderr: () => {},
      readStdin: async () => '',
      fetch: globalThis.fetch,
      nodeFactory: async () => { throw Error('unused'); },
      agentWorkspace: async () => { throw Error('unused'); },
      kvTransport: () => { throw Error('unused'); },
      now: () => Date.now(),
      sleep: async () => {},
    };
    const { mkdirSync } = await import('node:fs');
    mkdirSync(join(dir, 'profiles', 'bot'), { recursive: true });
    await runWatch(['--profile', 'bot', '--install-systemd', '--dry-run'], { ...baseDeps, stdout: (l) => unitOut.push(l), watch: { platform: 'linux', homedir: dir } }, 'courier', fakeHost);
    await runWatch(['--profile', 'bot', '--install-launchd', '--dry-run'], { ...baseDeps, stdout: (l) => plistOut.push(l), watch: { platform: 'darwin', homedir: dir } }, 'courier', fakeHost);
    assert.match(unitOut.join('\n'), /COURIER_HOME=/);
    assert.doesNotMatch(unitOut.join('\n'), /COURIER_MLS_HOME=/);
    assert.match(plistOut.join('\n'), /COURIER_HOME/);
    assert.doesNotMatch(plistOut.join('\n'), /COURIER_MLS_HOME/);

    // Bug fix #2: invalid local vault stops connect --owner --grant BEFORE redeemShortCode calls fetch!
    const profDir = join(dir, 'profiles', 'bad');
    rmSync(profDir, { recursive: true, force: true });
    let fetchCalls = 0;
    mkdirSync(profDir, { recursive: true });
    writeFileSync(join(profDir, 'owner-vault.json'), JSON.stringify({ v: 4, kind: 'owner' }), { mode: 0o600 });
    const errs = [];
    const rcV4 = await runAgent(['connect', '--owner', '--profile', 'bad', '--grant', 'abcd-efgh'], {
      deps: {
        ...baseDeps,
        stdout: () => {},
        stderr: (l) => errs.push(l),
        fetch: async () => { fetchCalls++; throw Error('should not be called'); },
      },
    });
    assert.equal(rcV4, 1);
    assert.match(errs.join('\n'), /older vault format \(v4\)/i);
    assert.equal(fetchCalls, 0, 'redeemShortCode must NOT be called when local vault check fails');

    // Bug fix #3: stale 0.12 pending.json returns clear single-line recovery instruction
    const staleDir = join(dir, 'profiles', 'stale');
    mkdirSync(staleDir, { recursive: true });
    writeFileSync(join(staleDir, 'pending.json'), JSON.stringify({ v: 0 }), { mode: 0o600 });
    const staleErrs = [];
    const rcStale = await runAgent(['connect', '--profile', 'stale'], {
      deps: {
        ...baseDeps,
        stdout: () => {},
        stderr: (l) => staleErrs.push(l),
      },
    });
    assert.equal(rcStale, 1);
    assert.match(staleErrs.join('\n'), /Courier 0\.12.*Remove/i);

    // v2 invite link fails with clear recovery message
    assert.throws(
      () => parseInviteUrl('https://courier.tinycloud.xyz/c/inv_12345678#' + Buffer.from(JSON.stringify({ v: 2, inviteId: 'inv_12345678' })).toString('base64url')),
      /older Courier version \(v2\)/i,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
