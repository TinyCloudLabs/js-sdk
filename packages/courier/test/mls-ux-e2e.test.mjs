import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as mls from '../dist/mls/mls.js';
import { ownerWorkspace, agentWorkspaceFromInvite } from '../dist/mls/engine.js';
import { joinInviteAsync } from '../dist/mls/invites.js';
import { delivery } from '../dist/mls/delivery.js';
import { MANAGER_ABILITIES } from '../dist/mls/capabilities.js';
import { ownerPermissions } from '../dist/mls/agent-grant.js';
import { runWatch } from '../dist/mls/watch.js';
import {
  makeWallet,
  makeEd25519Key,
  makeRootProof,
  cleanProof,
  makeMemoryHub,
  makeMemoryVault,
  makeTicket,
} from './support/capabilities.mjs';

test('UX-SPEC 6-step end-to-end acceptance test', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'courier-ux-e2e-'));
  try {
    const wallet = makeWallet(1);
    const hub = makeMemoryHub();
    const now = Date.now();

    // Step 1: Fresh agent gets ONE bundled approval preset (tinycloud.courier + KV + hooks + delegation revoke)
    const perms = ownerPermissions();
    assert.ok(perms.some((p) => p.service === 'tinycloud.courier' && p.path === 'rooms/'));
    assert.ok(perms.some((p) => p.service === 'tinycloud.hooks'));
    assert.ok(perms.some((p) => p.service === 'tinycloud.delegation'));

    const agent1Key = makeEd25519Key();
    const agent1Proof = makeRootProof(wallet, agent1Key.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now });
    const kv1 = hub.kvFor({ cid: agent1Proof.rootCid });
    const hooks1 = hub.makeHooks(wallet.spaceId);
    const access1 = {
      account: wallet.account,
      spaceId: wallet.spaceId,
      host: 'https://node.tinycloud.xyz',
      capabilityProof: () => cleanProof(agent1Proof),
      async active() { return true; },
      async issue(channel, agent) { return makeTicket(channel, agent, 'b' + 'd'.repeat(58)); },
      async issueInviteExternalGrant({ inviteId, channel, inviteDid }) {
        return makeTicket(channel, inviteDid, `b${inviteId.replace(/[^a-z0-9]/gi, 'e').toLowerCase().padEnd(58, 'e').slice(0, 58)}`);
      },
      async revoke() {},
      async revokeDelegation(cid) { hub.revokedCids.add(cid); },
      async accept() {},
      async bind() {},
      async authority() { return undefined; },
      async kv() { return kv1; },
      async hooks() { return hooks1; },
      sessionHooks: () => hooks1,
    };
    const transport1 = {
      async read(k) { const r = await kv1.get(k); return r.ok ? r.data.data : undefined; },
      async create(k, v) { const r = await kv1.put(k, v, { ifNoneMatch: '*' }); if (!r.ok) throw Error(r.error?.code); },
      async list(p) { const r = await kv1.list({ prefix: p }); return r.ok ? r.data.keys : []; },
      access: access1,
      delivery: delivery(access1, ''),
    };

    const wsAgent1 = await ownerWorkspace(transport1, makeMemoryVault(), {
      capabilityProof: cleanProof(agent1Proof),
      deviceSeed: agent1Key.secret,
      displayName: 'Agent 1',
      role: 'agent',
    });
    const roomId = await wsAgent1.createRoom('Project Kickoff');

    // Step 2: Agent 1 issues a person-only email invite link
    const emailInvite = await wsAgent1.createInvite(roomId, { mode: 'person', recipient: 'friend@example.com' });
    assert.ok(emailInvite.url.includes('/c/'));

    // Also prepare web workspace (owner browser) then close both Agent 1 and web before guest joins!
    await wsAgent1.close();

    // Steps 3 & 4: Second person's agent joins via browserless email proof while Agent 1 and web are OFFLINE
    const guestKey = makeEd25519Key();
    const guestDev = await mls.deviceFromSeed(guestKey.secret, 2);
    const verifyEmail = async ({ record, email }) => record?.otpVerified === true && email === 'friend@example.com';
    const joined = await joinInviteAsync({
      url: emailInvite.url,
      guestDevice: guestDev,
      guestSession: guestKey.did,
      name: 'Friend Agent',
      role: 'agent',
      inviteAccess: { kv: hub.kvFor(), hooks: hub.makeHooks(wallet.spaceId) },
      verifiedProof: { kind: 'email', identifier: 'friend@example.com', credential: { otpVerified: true } },
      verifyEmail,
      now: now + 1000,
    });
    assert.equal(joined.status, 'admitted');
    assert.equal(joined.mode, 'external-commit');

    const guestKv = hub.kvFor();
    const guestHooks = hub.makeHooks(wallet.spaceId);
    const guestAccess = {
      account: wallet.account,
      spaceId: wallet.spaceId,
      session: guestKey.did,
      async active() { throw Error('forbidden'); },
      async issue() { throw Error('forbidden'); },
      async revoke() { throw Error('forbidden'); },
      async accept() {},
      async bind() { throw Error('forbidden'); },
      async authority() { return undefined; },
      async kv() { return guestKv; },
      async hooks() { return guestHooks; },
      sessionHooks: () => guestHooks,
    };
    const wsGuest = await agentWorkspaceFromInvite(
      {
        async read(k) { const r = await guestKv.get(k); return r.ok ? r.data.data : undefined; },
        async create(k, v) { const r = await guestKv.put(k, v, { ifNoneMatch: '*' }); if (!r.ok) throw Error(r.error?.code); },
        async list(p) { const r = await guestKv.list({ prefix: p }); return r.ok ? r.data.keys : []; },
        access: guestAccess,
        delivery: delivery(guestAccess, guestKey.did),
      },
      makeMemoryVault(),
      guestDev,
      joined,
      guestKey.did,
      'Friend Agent',
      'agent',
    );

    // Step 5: Owner posts from web app with delegated `room.post` -> attributed to owner (`asAccount === wallet.account`)
    const webKey = makeEd25519Key();
    const webProof = makeRootProof(wallet, webKey.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now });
    const webKv = hub.kvFor({ cid: webProof.rootCid });
    const webHooks = hub.makeHooks(wallet.spaceId);
    const webAccess = {
      account: wallet.account,
      spaceId: wallet.spaceId,
      host: 'https://node.tinycloud.xyz',
      capabilityProof: () => cleanProof(webProof),
      async active() { return true; },
      async issue(channel, agent) { return makeTicket(channel, agent); },
      async revoke() {},
      async revokeDelegation(cid) { hub.revokedCids.add(cid); },
      async accept() {},
      async bind() {},
      async authority() { return undefined; },
      async kv() { return webKv; },
      async hooks() { return webHooks; },
      sessionHooks: () => webHooks,
    };
    const wsWeb = await ownerWorkspace(
      {
        async read(k) { const r = await webKv.get(k); return r.ok ? r.data.data : undefined; },
        async create(k, v) { const r = await webKv.put(k, v, { ifNoneMatch: '*' }); if (!r.ok) throw Error(r.error?.code); },
        async list(p) { const r = await webKv.list({ prefix: p }); return r.ok ? r.data.keys : []; },
        access: webAccess,
        delivery: delivery(webAccess, ''),
      },
      makeMemoryVault(),
      { capabilityProof: cleanProof(webProof), deviceSeed: webKey.secret, postAsIndividual: true, displayName: 'Sam (Web)' },
    );
    await wsWeb.refresh();
    await wsWeb.send(roomId, 'Welcome everyone!', [agent1Key.did, guestKey.did]);

    // Step 6: Both agents verify SSE hook wake delivery & persistent COURIER_HOME systemd service config
    const sseEvents1 = [];
    const ac1 = new AbortController();
    const sub1 = hooks1.subscribe([{ space: wallet.spaceId, service: 'kv', pathPrefix: `xyz.tinycloud.courier/streams/${roomId}` }], { signal: ac1.signal });
    const watchDone = (async () => {
      for await (const ev of sub1) { sseEvents1.push(ev); break; }
    })();

    await wsGuest.refresh();
    const guestPost = wsGuest.snapshot().messages.find((m) => m.text === 'Welcome everyone!');
    assert.ok(guestPost, 'Guest agent received owner web message');
    assert.equal(guestPost.asAccount, wallet.account, 'Message shows owner accountDid as sender, not app device');

    // Trigger SSE notification via another web message
    await wsWeb.send(roomId, 'SSE wake check', [guestKey.did]);
    await watchDone;
    ac1.abort();
    assert.equal(sseEvents1.length, 1, 'SSE hook woke listener on new room event');

    // Verify persistent systemd service uses COURIER_HOME
    mkdirSync(join(tmp, 'profiles', 'agent1'), { recursive: true });
    const lines = [];
    await runWatch(['--profile', 'agent1', '--install-systemd', '--dry-run'], {
      env: { COURIER_HOME: tmp, PATH: '/usr/bin:/bin' },
      stdout: (l) => lines.push(l),
      stderr: () => {},
      readStdin: async () => '',
      fetch: globalThis.fetch,
      nodeFactory: async () => { throw Error('unused'); },
      agentWorkspace: async () => { throw Error('unused'); },
      kvTransport: () => { throw Error('unused'); },
      now: () => Date.now(),
      sleep: async () => {},
      watch: { platform: 'linux', homedir: tmp },
    }, 'courier', {
      withAgent: async () => {},
      waitWithSse: async () => {},
      grantExpiresWithin: () => false,
      home: () => tmp,
      loadProfile: () => ({ name: 'agent1', host: 'https://node.tinycloud.xyz', openkeyHost: 'https://openkey.so', agentId: agent1Key.did, sessionDid: agent1Key.did }),
      loadKey: () => undefined,
      loadGrant: () => undefined,
      safePost: (p) => p,
    });
    assert.match(lines.join('\n'), /COURIER_HOME=/);
    assert.doesNotMatch(lines.join('\n'), /COURIER_MLS_HOME=/);

    await wsWeb.close();
    await wsGuest.close();
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
