import test from 'node:test';
import assert from 'node:assert/strict';
import * as mls from '../dist/mls/mls.js';
import { ownerAccess, verifyAdmitterTicket, verifyClaimTicket } from '../dist/mls/access.js';
import { delivery } from '../dist/mls/delivery.js';
import { STREAM, AUTH } from '../dist/mls/ports.js';
import { exportHistoryArchive, importHistoryArchive } from '../dist/mls/history.js';
import { ownerWorkspace } from '../dist/mls/engine.js';
import { main } from '../dist/index.js';
import { MANAGER_ABILITIES } from '../dist/mls/capabilities.js';
import { makeWallet, makeEd25519Key, makeRootProof, cleanProof } from './support/capabilities.mjs';
import { memoryVault, nodeFixture } from './node-fixture.mjs';

const wallet = makeWallet(1);
const addr = wallet.address;
const account = wallet.account;
const spaceId = wallet.spaceId;
const host = 'https://node.tinycloud.xyz';

test('MLS v2 External Commit enforces InvitePolicyV3 verification, person binding, and rejects mutations', async () => {
  const aliceKey = makeEd25519Key();
  const watcherKey = makeEd25519Key();
  const alice = await mls.deviceFromSeed(aliceKey.secret, 2);
  const watcher = await mls.deviceFromSeed(watcherKey.secret, 4);
  const bob = await mls.device(4);
  const carol = await mls.device(4);
  const now = Date.now();
  const aliceProof = cleanProof(makeRootProof(wallet, aliceKey.did, [{ path: 'rooms/', abilities: MANAGER_ABILITIES }], { now }));
  const watcherProof = cleanProof(makeRootProof(wallet, watcherKey.did, [{ path: 'rooms/', abilities: ['room.admit'] }], { now }));

  const created = await mls.createGroup(alice, account, 'ch_invite_1', aliceProof, { now });
  let aliceG = created.group;
  const wAdd = await mls.add(aliceG, watcher.id, watcher.packages[0], aliceProof, { now });
  aliceG = wAdd.group;
  let watcherG = await mls.join(watcher, account, 'ch_invite_1', wAdd.welcome, wAdd.auth, { now });

  const policy = await mls.signInvitePolicyV3(
    alice,
    aliceProof,
    {
      inviteId: 'inv_unit_001',
      room: 'ch_invite_1',
      mode: 'person',
      recipient: bob.id,
      recipientIdentifier: { kind: 'did', value: bob.id },
      account,
      spaceId,
      expiresAt: new Date(now + 3600_000).toISOString(),
    },
    { now },
  );
  assert.ok(await mls.verifyInvitePolicyV3(account, policy, { atMs: now }));
  assert.equal(await mls.verifyInvitePolicyV3(account, { ...policy, room: 'other_ch' }, { atMs: now }), undefined);
  assert.equal(await mls.verifyInvitePolicyV3(account, { ...policy, issuerProof: watcherProof }, { atMs: now }), undefined);

  // Guest joins offline via RFC 9420 MLS External Commit using GroupInfo + InvitePolicyV3.
  const bobExt = await mls.joinExternal(
    bob,
    account,
    'ch_invite_1',
    wAdd.groupInfo,
    { v: 2, kind: 'external-invite', account, room: 'ch_invite_1', joiner: bob.id, policy, at: now + 1000 },
  );
  const bobG = bobExt.group;
  assert.ok(bobG.members.includes(alice.id));
  assert.ok(bobG.members.includes(watcher.id));
  assert.ok(bobG.members.includes(bob.id));

  // Mismatched joiner in advance fails closed without consuming state.
  await assert.rejects(
    () => mls.advance(aliceG, bobExt.commit, { ...bobExt.auth, joiner: carol.id }),
    /signature|mismatch|recipient|capability/,
  );

  // Alice and watcher advance over Bob's External Commit.
  aliceG = await mls.advance(aliceG, bobExt.commit, bobExt.auth);
  watcherG = await mls.advance(watcherG, bobExt.commit, bobExt.auth);
  assert.ok(aliceG.members.includes(bob.id));
  assert.ok(watcherG.members.includes(bob.id));

  // Encrypted roundtrip after offline External Commit join.
  const sealed = await mls.seal(bobG, 'hello from bob');
  const opened = await mls.open(aliceG, sealed.packet);
  aliceG = opened.group;
  assert.equal(opened.sender, bob.id);
  assert.equal(opened.body, 'hello from bob');

  // Person invite rejects wrong recipient (Carol).
  await assert.rejects(
    () => mls.joinExternal(
      carol,
      account,
      'ch_invite_1',
      bobExt.groupInfo,
      { v: 2, kind: 'external-invite', account, room: 'ch_invite_1', joiner: carol.id, policy, at: now + 2000 },
    ),
    /recipient|different/,
  );
  // Missing recipient on person policy or recipient on anyone policy throws.
  await assert.rejects(() =>
    mls.signInvitePolicyV3(alice, aliceProof, { inviteId: 'inv_unit_003', room: 'ch_invite_1', mode: 'anyone', recipient: bob.id, account, spaceId, expiresAt: new Date(now + 3600_000).toISOString() }, { now }),
  );
  await assert.rejects(() =>
    mls.signInvitePolicyV3(alice, aliceProof, { inviteId: 'inv_unit_004', room: 'ch_invite_1', mode: 'person', account, spaceId, expiresAt: new Date(now + 3600_000).toISOString() }, { now }),
  );
  // Non-commit packet cannot advance.
  const fakeRemove = await mls.seal(aliceG, 'not a commit');
  await assert.rejects(() => mls.advance(watcherG, fakeRemove.packet, bobExt.auth), /malformed|commit/);
});

test('Delivery SSE listen() wakes immediately on hook events and recovers missed messages on reconnect onReady', async () => {
  const m = new Map();
  let sseController;
  let onReadyFn;
  let emitSse;
  const hooks = {
    async *subscribe(_subs, opts) {
      onReadyFn = opts?.onReady;
      const q = [];
      let wake;
      emitSse = (ev) => { q.push(ev); wake?.(); wake = undefined; };
      opts?.onReady?.();
      while (!opts?.signal?.aborted) {
        if (!q.length) await new Promise((r) => {
          wake = r;
          opts?.signal?.addEventListener('abort', r, { once: true });
        });
        while (q.length) yield q.shift();
      }
    },
  };
  const kv = {
    async get(k) { return m.has(k) ? { ok: true, data: { data: JSON.parse(m.get(k)), headers: {} } } : { ok: false, error: { code: 'KV_NOT_FOUND' } }; },
    async put(k, v) { m.set(k, typeof v === 'string' ? v : JSON.stringify(v)); return { ok: true, data: {} }; },
    async batchHead() { return { ok: true, data: { results: [] } }; },
  };
  const acc = {
    account, spaceId, bind: async () => {}, authority: async () => undefined,
    active: async () => false, issue: async () => { throw Error('n/a'); },
    revoke: async () => {}, accept: async () => {},
    kv: async () => kv,
    hooks: async () => hooks,
  };
  const d = delivery(acc, '');
  let hints = 0;
  sseController = d.listen(() => { hints++; }, () => ['ch1']);
  await new Promise((r) => setTimeout(r, 20));
  const initialHints = hints;
  assert.ok(initialHints >= 1, 'initial onReady fires catchup hint');

  await d.append('ch1', 1, 'did:key:z6MkSender1', 0, 'pkt-0');
  emitSse?.({ type: 'write', space: spaceId, service: 'kv', ability: 'put', path: `${STREAM}ch1/...`, actor: 'a', epoch: '1', eventIndex: 1, timestamp: new Date().toISOString() });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(hints > initialHints, 'SSE event triggers immediate hint');

  // Reconnect scenario: message written while disconnected -> onReady catches up exact-once via cursor
  await d.append('ch1', 1, 'did:key:z6MkSender1', 1, 'pkt-1');
  const beforeReconnect = hints;
  onReadyFn?.();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(hints > beforeReconnect, 'reconnect onReady triggers catchup');

  const cursor = { seen: {} };
  const got = [];
  await d.drain('ch1', 1, ['did:key:z6MkSender1'], cursor, async (item) => { got.push(item.value); return true; });
  await d.drain('ch1', 1, ['did:key:z6MkSender1'], cursor, async (item) => { got.push(item.value); return true; });
  assert.deepEqual(got, ['pkt-0', 'pkt-1']);
  sseController();
});

test('History export/import enforces owner authorization, forbids secrets, and restores display archive cleanly', async (t) => {
  const mem = nodeFixture();
  const owner = await ownerWorkspace(mem.owner, memoryVault(), { deviceSeed: mem.ownerKey.secret });
  t.after(() => owner.close());
  await owner.createRoom('General');
  const ch = owner.snapshot().rooms[0].id;
  await owner.send(ch, 'Important milestone decision', []);

  const archive = await exportHistoryArchive(owner, mem.access);
  assert.equal(archive.v, 2);
  assert.deepEqual(archive.rooms.map((r) => r.name), ['General']);
  assert.equal(archive.kind, 'courier-history-archive');
  assert.equal(archive.messages.length, 1);
  assert.equal(archive.messages[0].text, 'Important milestone decision');
  const raw = JSON.stringify(archive);
  assert.ok(!raw.includes('secret') && !raw.includes('privateKey'));

  const imported = importHistoryArchive(archive, mem.access.account);
  assert.equal(imported.messages[0].text, 'Important milestone decision');
  assert.throws(() => importHistoryArchive(archive, 'did:pkh:eip155:1:0x' + '99'.repeat(20)), /account mismatch/);
  assert.throws(() => importHistoryArchive({ ...archive, messages: [{ ...archive.messages[0], jwk: { d: 'leak' } }] }, mem.access.account), /Forbidden/);

  assert.throws(() => importHistoryArchive({ ...archive, v: 1 }, mem.access.account), /older Courier version/);

  // Non-owner session refused
  await assert.rejects(() => exportHistoryArchive(owner, { ...mem.access, session: 'did:key:z6MkAgent' }), /Owner device required/);
});

test('ownerAccess.rebind writes v2 authority record cleanly and unified main() exposes clean usage', async () => {
  const kvStore = new Map();
  const kv = {
    async get(k) { return kvStore.has(k) ? { ok: true, data: { data: JSON.parse(kvStore.get(k)) } } : { ok: false, error: { code: 'KV_NOT_FOUND' } }; },
    async put(k, v, o) {
      if (o?.ifNoneMatch === '*' && kvStore.has(k)) return { ok: false, error: { code: 'KV_PRECONDITION_FAILED' } };
      kvStore.set(k, typeof v === 'string' ? v : JSON.stringify(v));
      return { ok: true, data: {} };
    },
  };
  const ownerClient = { address: addr, sessionDid: 'did:key:z6MkSessionOwner11111111111111111111111111', delegateTo: async () => { throw Error('n/a'); }, revokeDelegation: async () => { throw Error('n/a'); }, getDelegationStatus: async () => { throw Error('n/a'); } };
  const acc = ownerAccess(ownerClient, kv, account, spaceId, host);
  const d1 = (await mls.device(0)).id;
  const d2 = (await mls.device(0)).id;
  await acc.bind(d1);
  assert.equal(await acc.authority(), d1);
  await assert.rejects(() => acc.bind(d2), { code: 'conflict' });
  await acc.rebind(d2);
  assert.equal(await acc.authority(), d2);
  const stored = JSON.parse(kvStore.get(AUTH));
  assert.equal(stored.v, 2);
  assert.equal(stored.previousOwner, d1);
  assert.equal(stored.generation, 2);

  // Verify unified CLI help prints the rooms surface cleanly without "(beta)"
  const lines = [];
  const origWrite = process.stdout.write;
  process.stdout.write = (chunk) => { lines.push(String(chunk)); return true; };
  try {
    assert.equal(await main(['--help'], { prog: 'tc courier' }), 0);
  } finally {
    process.stdout.write = origWrite;
  }
  const helpOut = lines.join('');
  assert.match(helpOut, /connect/);
  assert.match(helpOut, /room create <name>/);
  assert.match(helpOut, /invite off <invite-id>/);
  assert.doesNotMatch(helpOut, /channel create|--visibility|--admitter|--ttl/);
  assert.match(helpOut, /https:\/\/courier\.tinycloud\.xyz\/c/);
  assert.doesNotMatch(helpOut, /\(beta\)/i);
});
