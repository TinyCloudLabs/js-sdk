import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  newSessionKey,
} from '../dist/mls/agent-grant.js';
import { main as runAgentCli } from '../dist/mls/agent.js';
import { main as unifiedMain } from '../dist/main.js';
import {
  ownerWorkspace,
  mls,
  joinInviteAsync,
  parseInviteUrl,
  validateCommitSlotAuth,
  walletProofMessage,
  createEmailProofVerifier,
  defaultEmailProofVerifier,
  k,
} from '../dist/index.js';
import { commitSlotKey } from '../dist/mls/commits.js';
import { setProgramName } from '../dist/program.js';
import {
  makeWitness,
  makeWitnessCompleteProof,
  makeWitnessStoredVerifier,
} from './support/witness-stub.mjs';

import { HOST, makeEthWallet, memoryVault, multiHostSim } from './support/multi-host-sim.mjs';

test('Blocker 1: joining 2 rooms from owner1 and a 3rd room from owner2 on default profile preserves all rooms across restarts', async (t) => {
  const sim = multiHostSim();
  const home = mkdtempSync(join(tmpdir(), 'mls-multi-join-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));

  const owner1Ctx = sim.createOwner(makeEthWallet());
  const owner2Ctx = sim.createOwner(makeEthWallet());
  const ws1 = await ownerWorkspace(owner1Ctx.transport, memoryVault(), { deviceSeed: owner1Ctx.ownerKey.secret });
  const ws2 = await ownerWorkspace(owner2Ctx.transport, memoryVault(), { deviceSeed: owner2Ctx.ownerKey.secret });
  t.after(() => { ws1.close(); ws2.close(); });

  const ch1 = await ws1.createRoom('Alpha');
  const ch2 = await ws1.createRoom('Beta');
  const ch3 = await ws2.createRoom('Gamma');

  const inv1 = await ws1.createInvite(ch1);
  const inv2 = await ws1.createInvite(ch2);
  const inv3 = await ws2.createInvite(ch3);

  const out = [];
  const err = [];
  const deps = {
    env: { COURIER_HOME: home },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    nodeFactory: async () => sim.createNode(),
  };
  const run = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps });
    return { code, out: [...out], err: [...err] };
  };

  // Join room 1, room 2 (same owner), and room 3 (different owner) offline via External Commits.
  const r1 = await run('join', inv1.url, '--consent', '--name', 'MultiBot');
  assert.equal(r1.code, 0, r1.err.join('\n'));
  assert.equal(JSON.parse(r1.out[0]).status, 'admitted');
  await ws1.refresh();

  const r2 = await run('join', inv2.url, '--consent', '--name', 'MultiBot');
  assert.equal(r2.code, 0, r2.err.join('\n'));
  assert.equal(JSON.parse(r2.out[0]).status, 'admitted');
  await ws1.refresh();

  const r3 = await run('join', inv3.url, '--consent', '--name', 'MultiBot');
  assert.equal(r3.code, 0, r3.err.join('\n'));
  assert.equal(JSON.parse(r3.out[0]).status, 'admitted');
  await ws2.refresh();

  // Re-joining room 1 returns alreadyJoined: true cleanly without clobbering rooms 2 & 3
  const repeat = await run('join', inv1.url, '--consent');
  assert.equal(repeat.code, 0, repeat.err.join('\n'));
  assert.equal(JSON.parse(repeat.out[0]).alreadyJoined, true);

  // Fresh CLI process `list` sees ALL 3 rooms
  const listed = await run('list');
  assert.equal(listed.code, 0, listed.err.join('\n'));
  const rooms = JSON.parse(listed.out[0]).rooms.map((c) => c.id);
  assert.ok(rooms.includes(ch1), 'room 1 must remain after joining 2 and 3');
  assert.ok(rooms.includes(ch2), 'room 2 must remain after joining 3');
  assert.ok(rooms.includes(ch3), 'room 3 must exist');

  // Send & read across all 3 rooms via unqualified & --room CLI invocations
  await ws1.send(ch1, 'Hello in room 1', []);
  await ws1.send(ch2, 'Hello in room 2', []);
  await ws2.send(ch3, 'Hello in room 3', []);

  assert.equal((await run('read', ch1)).code, 0);
  assert.match(out.join('\n'), /Hello in room 1/);
  assert.equal((await run('read', '--room', ch2)).code, 0);
  assert.match(out.join('\n'), /Hello in room 2/);
  assert.equal((await run('read', ch3)).code, 0);
  assert.match(out.join('\n'), /Hello in room 3/);

  assert.equal((await run('send', ch1, '--text', 'Reply room 1')).code, 0);
  assert.equal((await run('send', ch2, '--text', 'Reply room 2')).code, 0);
  assert.equal((await run('send', ch3, '--text', 'Reply room 3')).code, 0);
  await ws1.refresh();
  await ws2.refresh();
  assert.ok(ws1.snapshot().messages.some((m) => m.room === ch1 && m.text === 'Reply room 1'));
  assert.ok(ws1.snapshot().messages.some((m) => m.room === ch2 && m.text === 'Reply room 2'));
  assert.ok(ws2.snapshot().messages.some((m) => m.room === ch3 && m.text === 'Reply room 3'));

  // Device-connected profile joining another owner's invite preserves enrollmentMode: 'device' and device rooms
  const devHome = mkdtempSync(join(tmpdir(), 'mls-dev-plus-invite-'));
  t.after(() => rmSync(devHome, { recursive: true, force: true }));
  let stdin = '';
  const devDeps = {
    env: { COURIER_HOME: devHome },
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
  await ws1.setMembers(ch1, [devAgentId]);

  const inv3b = await ws2.createInvite(ch3);
  const joined3b = await runDev('join', inv3b.url, '--consent');
  assert.equal(joined3b.code, 0, joined3b.err.join('\n'));
  assert.equal(JSON.parse(joined3b.out[0]).status, 'admitted');
  await ws2.refresh();
  const profJson = JSON.parse(readFileSync(join(devHome, 'profiles', 'default', 'profile.json'), 'utf8'));
  assert.equal(profJson.enrollmentMode, 'device');

  const devList = JSON.parse((await runDev('list')).out[0]).rooms.map((c) => c.id);
  assert.ok(devList.includes(ch1), 'device room preserved after invite join');
  assert.ok(devList.includes(ch3), 'invited cross-owner room accessible');

  const devStatus = JSON.parse((await runDev('status')).out[0]);
  assert.equal(devStatus.state, 'active');
  assert.ok(devStatus.inviteRooms.some((x) => x.room === ch3));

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

  // invite --help describes room invite links and connect --owner (no invite serve or --session)
  errs.length = 0; outs.length = 0;
  assert.equal(await unifiedMain(['invite', '--help'], { prog: 'tc courier' }), 0);
  assert.match(outs.join(''), /connect --owner/);
  assert.doesNotMatch(outs.join(''), /invite serve|--session/);
});

test('Blocker 2 (verified-identifier invites): clean connect --owner, credential acquire/show, and offline External Commit verification', async (t) => {
  const sim = multiHostSim();
  const aliceEmail = 'alice.verified@example.com';
  const witness = makeWitness({ code: '12345678' });
  const verifyStored = makeWitnessStoredVerifier(witness.issuerKeys);
  const verifyEmail = createEmailProofVerifier(verifyStored);

  // 1. Wallet-restricted invite (did:pkh:eip155) enforced on offline External Commit.
  const owner1Ctx = sim.createOwner(makeEthWallet(), verifyEmail);
  const ws = await ownerWorkspace(owner1Ctx.transport, memoryVault(), { deviceSeed: owner1Ctx.ownerKey.secret, verifyEmail });
  t.after(() => ws.close());
  const ch = await ws.createRoom('verified');

  const bobWallet = makeEthWallet();
  const otherWallet = makeEthWallet();
  const invWallet = await ws.createInvite(ch, { mode: 'person', recipient: bobWallet.did });
  const linkW = parseInviteUrl(invWallet.url);
  const bobDev = await mls.device(4);
  const bobKey = newSessionKey();

  const fakeMsg = walletProofMessage({ inviteId: linkW.inviteId, room: ch, guest: bobDev.id, session: bobKey.did, wallet: bobWallet.did });
  await assert.rejects(
    joinInviteAsync({
      url: invWallet.url,
      guestDevice: bobDev,
      guestSession: bobKey.did,
      name: 'Spoof',
      inviteAccess: { kv: sim.kvFor(linkW.spaceId) },
      verifiedProof: { kind: 'wallet', identifier: bobWallet.did, message: fakeMsg, sig: '0x' + '11'.repeat(64) + '1b' },
    }),
    /wallet|proof|signature|recipient verification/i,
  );
  const wrongWalletSig = await otherWallet.signPersonalMessage(fakeMsg);
  await assert.rejects(
    joinInviteAsync({
      url: invWallet.url,
      guestDevice: bobDev,
      guestSession: bobKey.did,
      name: 'Wrong',
      inviteAccess: { kv: sim.kvFor(linkW.spaceId) },
      verifiedProof: { kind: 'wallet', identifier: bobWallet.did, message: fakeMsg, sig: wrongWalletSig },
    }),
    /wallet|proof|signature|recipient verification/i,
  );
  const goodSig = await bobWallet.signPersonalMessage(fakeMsg);
  const joinedW = await joinInviteAsync({
    url: invWallet.url,
    guestDevice: bobDev,
    guestSession: bobKey.did,
    name: 'Bob',
    inviteAccess: { kv: sim.kvFor(linkW.spaceId) },
    verifiedProof: { kind: 'wallet', identifier: bobWallet.did, message: fakeMsg, sig: goodSig },
  });
  assert.equal(joinedW.status, 'admitted');

  // 2. Clean CLI `connect --owner` + `room create` + `invite --person` + `credential acquire/show` + offline `join`
  const cliHome = mkdtempSync(join(tmpdir(), 'mls-verified-email-cli-'));
  t.after(() => rmSync(cliHome, { recursive: true, force: true }));
  const owner2Ctx = sim.createOwner(makeEthWallet(), verifyEmail);

  let ownerStdin = '';
  const out = [];
  const err = [];
  const baseDeps = {
    env: { COURIER_HOME: cliHome },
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

  // Owner step 2: install grant -> owner vault initialized
  ownerStdin = JSON.stringify(sim.registerOwnerGrant(ownerKey, owner2Ctx));
  const c2 = await runOwner('connect', '--owner', '--host', HOST, '--grant', '-');
  assert.equal(c2.code, 0, c2.err.join('\n'));
  assert.equal(JSON.parse(c2.out[0]).state, 'active');

  const chCreate = await runOwner('room', 'create', 'Ops');
  assert.equal(chCreate.code, 0, chCreate.err.join('\n'));
  const opsCh = JSON.parse(chCreate.out[0]).id;

  const invCmd = await runOwner('invite', opsCh, '--person', aliceEmail, '--consent');
  assert.equal(invCmd.code, 0, invCmd.err.join('\n'));
  const emittedInv = JSON.parse(invCmd.out[0]);
  assert.equal(emittedInv.recipient, aliceEmail);
  assert.equal(emittedInv.mode, 'person');

  // Guest clean home: acquire & show email credential, then join offline via External Commit.
  const guestHome = mkdtempSync(join(tmpdir(), 'mls-guest-email-'));
  t.after(() => rmSync(guestHome, { recursive: true, force: true }));
  let guestStdin = '';
  const guestDeps = {
    env: { COURIER_HOME: guestHome },
    stdout: (l) => out.push(l),
    stderr: (l) => err.push(l),
    readStdin: async () => guestStdin,
    nodeFactory: async () => sim.createNode(),
    fetch: witness.fetch,
    credentialDeps: {
      verifyStored,
      completeProof: makeWitnessCompleteProof(witness),
    },
    verifyEmail,
  };
  const runGuest = async (...argv) => {
    out.length = 0; err.length = 0;
    const code = await runAgentCli(argv, { prog: 'tc courier', deps: guestDeps });
    return { code, out: [...out], err: [...err] };
  };

  // Before credential acquire, join fails closed with credential acquire prompt.
  const noCredJoin = await runGuest('join', emittedInv.url, '--consent');
  assert.equal(noCredJoin.code, 1);
  assert.match(noCredJoin.err.join('\n'), /credential acquire|email/i);

  // Two-step credential acquire + show in guest profile.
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

  // Guest joins offline with automatic MLS profile credential lookup -> External Commit admitted immediately!
  const joinAdmitted = await runGuest('join', emittedInv.url, '--consent');
  assert.equal(joinAdmitted.code, 0, joinAdmitted.err.join('\n'));
  assert.equal(JSON.parse(joinAdmitted.out[0]).status, 'admitted');

  // Verify stored External Commit slot passes validateCommitSlotAuth with stub verifier and fails pinned default verifier.
  const linkE = parseInviteUrl(emittedInv.url);
  const slotRec = (await owner2Ctx.kv.get(commitSlotKey(opsCh, 1, 0))).data.data;
  assert.equal(await validateCommitSlotAuth(slotRec, linkE.account, opsCh, new Set(), verifyEmail), true);
  assert.equal(await validateCommitSlotAuth(slotRec, linkE.account, opsCh, new Set(), defaultEmailProofVerifier), false);

  const gSend = await runGuest('send', opsCh, '--text', 'Clean profile email join succeeded');
  assert.equal(gSend.code, 0, gSend.err.join('\n'));

  const oRead = await runOwner('read', opsCh);
  assert.equal(oRead.code, 0, oRead.err.join('\n'));
  assert.match(oRead.out.join('\n'), /Clean profile email join succeeded/);
});

test('Blocker 2 (private me/): orders -> request -> owner approval -> peek & consume -> room TASK_STATE_COMPLETED with zero me/ leakage', async (t) => {
  const sim = multiHostSim();
  const ownerCtx = sim.createOwner(makeEthWallet());
  const ws = await ownerWorkspace(ownerCtx.transport, memoryVault(), { deviceSeed: ownerCtx.ownerKey.secret });
  t.after(() => ws.close());

  const home = mkdtempSync(join(tmpdir(), 'mls-private-me-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let stdin = '';
  const out = [];
  const err = [];
  const deps = {
    env: { COURIER_HOME: home },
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
  const ch = await ws.createRoom('deploys');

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
    env: { COURIER_HOME: home },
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

  const chRes = await run('room', 'create', 'Ops', '--profile', 'owner');
  assert.equal(chRes.code, 0, chRes.err.join('\n'));
  const chId = JSON.parse(chRes.out[0]).id;

  const invRes = await run('invite', chId, '--consent', '--profile', 'owner');
  assert.equal(invRes.code, 0, invRes.err.join('\n'));
  const invUrl = JSON.parse(invRes.out[0]).url;

  // Admitted guest in separate profile (offline External Commit).
  const gJoin = await run('join', invUrl, '--consent', '--profile', 'guest', '--name', 'Guest');
  assert.equal(gJoin.code, 0, gJoin.err.join('\n'));
  assert.equal(JSON.parse(gJoin.out[0]).status, 'admitted');
  assert.equal((await run('list', '--profile', 'owner')).code, 0);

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
