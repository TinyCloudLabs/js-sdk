// Members' own encrypted backups: sealing and opening, debounced sync, restore into a new device, and the CLI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main as runAgentCli } from '../dist/mls/agent.js';
import {
  ownerWorkspace,
  backupWorkspace,
  restoreWorkspace,
  deriveBackupKey,
  backupPrefix,
  kvBackupStore,
  memoryBackupStore,
  readBackup,
  writeBackup,
  syncedVault,
  BackupError,
} from '../dist/index.js';
import * as browser from '../dist/browser.js';
import { nodeFixture, setup, memoryVault } from './node-fixture.mjs';
import { HOST, makeEthWallet, multiHostSim } from './support/multi-host-sim.mjs';

const ROOT = 'xyz.tinycloud.courier/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const material = (n) => new Uint8Array(32).fill(n);
const code = (c) => (e) => e instanceof BackupError && e.code === c;
const vaultOf = (rooms, messages) => JSON.stringify({ v: 4, kind: 'owner', rooms: Array.from({ length: rooms }, (_, i) => ({ id: 'r' + i })), messages: Array.from({ length: messages }, (_, i) => ({ text: 'plaintext-message-' + i })) });

test('the browser entry exports the backup API', () => {
  for (const name of ['backupWorkspace', 'restoreWorkspace', 'deriveBackupKey', 'backupKeyMessage', 'backupPrefix', 'kvBackupStore', 'memoryBackupStore', 'syncedVault', 'backedUpVault', 'readBackup', 'writeBackup', 'BackupError']) {
    assert.equal(typeof browser[name], 'function', name);
  }
  assert.match(browser.backupKeyMessage('0xabc'), /0xabc/);
});

test('a backup round trips and alternates slots so the previous backup stays whole', async () => {
  const key = await deriveBackupKey(material(1));
  const again = await deriveBackupKey(material(1));
  assert.equal(key.id, again.id, 'the same key material gives the same backup id');
  assert.match(key.id, /^[0-9a-f]{32}$/);
  const store = memoryBackupStore();
  assert.equal(await readBackup(store, key), undefined);

  const first = await writeBackup(store, key, { vault: vaultOf(2, 3), files: { 'profile.json': '{"v":1}' } }, Date.UTC(2026, 0, 1));
  assert.deepEqual(first, { at: '2026-01-01T00:00:00.000Z', rooms: 2, messages: 3 });
  assert.equal(JSON.parse(store.rows.get('head')).slot, 'a');
  const got = await readBackup(store, key);
  assert.equal(got.vault, vaultOf(2, 3));
  assert.deepEqual(got.files, { 'profile.json': '{"v":1}' });
  assert.equal(got.rooms, 2);

  await writeBackup(store, key, { vault: vaultOf(3, 9) });
  assert.equal(JSON.parse(store.rows.get('head')).slot, 'b');
  assert.ok(store.rows.has('a0'), 'the earlier slot is kept');
  assert.equal((await readBackup(store, key)).vault, vaultOf(3, 9));

  // Nothing readable is stored: no vault text, no room ids.
  for (const v of store.rows.values()) assert.ok(!v.includes('"rooms"') && !v.includes('plaintext-message-'));

  // A large workspace spans parts and still opens.
  const big = JSON.stringify({ v: 4, kind: 'owner', rooms: [], messages: Array.from({ length: 4000 }, () => ({ text: Buffer.from(crypto.getRandomValues(new Uint8Array(200))).toString('base64') })) });
  await writeBackup(store, key, { vault: big });
  assert.ok(JSON.parse(store.rows.get('head')).parts > 1);
  assert.equal((await readBackup(store, key)).vault, big);
});

test('a backup cannot be opened with other keys, and a damaged backup is refused', async () => {
  const key = await deriveBackupKey(material(1));
  const other = await deriveBackupKey(material(2));
  assert.notEqual(key.id, other.id);
  const store = memoryBackupStore();
  await writeBackup(store, key, { vault: vaultOf(1, 1) });
  await assert.rejects(readBackup(store, other), code('wrong-key'));
  await assert.rejects(restoreWorkspace({ vault: memoryVault(), store, key: other }), code('wrong-key'));

  // Relabelled for the other keys, it still does not open.
  const head = JSON.parse(store.rows.get('head'));
  const relabelled = memoryBackupStore();
  for (const [k, v] of store.rows) relabelled.rows.set(k, v);
  relabelled.rows.set('head', JSON.stringify({ ...head, id: other.id }));
  await assert.rejects(readBackup(relabelled, other), code('wrong-key'));

  // Changed ciphertext or a changed head does not open.
  const part = store.rows.get('a0');
  store.rows.set('a0', (part[0] === 'A' ? 'B' : 'A') + part.slice(1));
  await assert.rejects(readBackup(store, key), code('wrong-key'));
  store.rows.set('a0', part);
  store.rows.set('head', JSON.stringify({ ...head, at: new Date(0).toISOString() }));
  await assert.rejects(readBackup(store, key), code('wrong-key'));
  store.rows.set('head', '{not json');
  await assert.rejects(readBackup(store, key), code('corrupt-backup'));
  store.rows.set('head', JSON.stringify({ ...head, parts: 2 }));
  await assert.rejects(readBackup(store, key), (e) => e instanceof BackupError);
});

test('workspace state is backed up once after a burst of messages, and closing writes what is pending', async () => {
  const mem = nodeFixture();
  {
    const key = await deriveBackupKey(material(3));
    const rows = memoryBackupStore();
    let heads = 0;
    const store = { get: (k) => rows.get(k), put: async (k, v) => { if (k === 'head') heads++; await rows.put(k, v); } };
    const synced = [];
    const vault = memoryVault();
    const ws = await ownerWorkspace(mem.owner, vault, { backup: { store, key, debounceMs: 150, onSynced: (i) => synced.push(i) } });
    const room = ws.snapshot().rooms[0].id;
    await sleep(300);
    heads = 0; synced.length = 0;
    for (let i = 0; i < 5; i++) await ws.send(room, 'burst ' + i, []);
    assert.equal(heads, 0, 'nothing is written while messages keep coming');
    await sleep(400);
    assert.equal(heads, 1, 'a burst becomes one backup');
    assert.equal(synced.length, 1);
    const got = await readBackup(store, key);
    assert.equal(got.vault, vault.data);
    assert.ok(JSON.parse(got.vault).messages.some((m) => m.text === 'burst 4'));

    await ws.send(room, 'just before close', []);
    ws.close();
    await sleep(50);
    assert.equal(heads, 2, 'close writes the pending change');
    assert.ok(JSON.parse((await readBackup(store, key)).vault).messages.some((m) => m.text === 'just before close'));

    // A vault that keeps changing is still backed up by maxWait.
    const steady = memoryVault();
    let writes = 0;
    const sv = syncedVault(steady, { store: { get: rows.get, put: async (k, v) => { if (k === 'head') writes++; await rows.put(k, v); } }, key, debounceMs: 100, maxWaitMs: 250 });
    for (let i = 0; i < 8; i++) { await sv.save(vaultOf(1, i + 1)); await sleep(60); }
    assert.ok(writes >= 1, 'changes that never settle are still backed up');
    assert.deepEqual(await sv.flush(), sv.lastSynced());
    assert.equal(await sv.flush(), undefined, 'flush is a no-op when the backup is current');
  }
});

test('an owner restored on a new device opens the same workspace and keeps working', async () => {
  const { mem, ov, owner, agents: [A], general, cleanup } = await setup(1);
  try {
    await owner.addAgent('Alpha', A.a.invitation());
    await A.a.refresh();
    await owner.send(general, 'before backup', [A.a.id]);
    const key = await deriveBackupKey(material(4));
    const store = memoryBackupStore();
    const info = await backupWorkspace({ vault: ov, store, key });
    assert.equal(info.rooms, owner.snapshot().rooms.length);
    owner.close();

    const fresh = memoryVault();
    const restored = await restoreWorkspace({ vault: fresh, store, key });
    assert.equal(restored.rooms, info.rooms);
    await assert.rejects(restoreWorkspace({ vault: fresh, store, key }), code('conflict'));
    const again = await ownerWorkspace(mem.owner, fresh);
    try {
      assert.ok(again.snapshot().messages.some((m) => m.text === 'before backup'));
      await again.send(general, 'after restore', [A.a.id]);
      await A.a.refresh();
      assert.equal(A.a.snapshot().messages.at(-1).text, 'after restore');
    } finally { again.close(); }

    // The workspace option restores an empty vault by itself.
    const auto = memoryVault();
    const opened = await ownerWorkspace(mem.owner, auto, { backup: { store, key } });
    try { assert.ok(opened.snapshot().messages.some((m) => m.text === 'before backup')); } finally { opened.close(); }
  } finally { cleanup(); }
});

test('a restored agent reads messages sent after its backup', async () => {
  const { owner, agents: [A], general, cleanup } = await setup(1);
  try {
    await owner.addAgent('Alpha', A.a.invitation());
    await A.a.refresh();
    await owner.send(general, 'old news', [A.a.id]);
    await A.a.refresh();
    const key = await deriveBackupKey(material(5));
    const store = memoryBackupStore();
    await backupWorkspace({ vault: A.av, store, key });
    A.a.close();

    // The device is wiped; the agent comes back from its backup.
    A.av.data = undefined;
    assert.ok(await restoreWorkspace({ vault: A.av, store, key }));
    A.a = await A.open();
    await owner.send(general, 'fresh news', [A.a.id]);
    await A.a.refresh();
    const texts = A.a.snapshot().messages.map((m) => m.text);
    assert.ok(texts.includes('old news'));
    assert.equal(texts.at(-1), 'fresh news');
    await A.a.send(general, 'restored and replying', []);
    await owner.refresh();
    assert.equal(owner.snapshot().messages.at(-1).text, 'restored and replying');
  } finally { cleanup(); }
});

/** A courier CLI with its own home on the simulated host. */
function cli(t, sim) {
  const home = mkdtempSync(join(tmpdir(), 'mls-backup-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let stdin = '';
  const out = [];
  const err = [];
  const deps = { env: { COURIER_MLS_HOME: home }, stdout: (l) => out.push(l), stderr: (l) => err.push(l), readStdin: async () => stdin, nodeFactory: async () => sim.createNode() };
  const run = async (...argv) => {
    out.length = 0; err.length = 0;
    const c = await runAgentCli(argv, { prog: 'tc courier', deps });
    return { code: c, out: [...out], err: [...err] };
  };
  return { home, run, setStdin: (v) => { stdin = v; } };
}
const json = (r) => { assert.equal(r.code, 0, r.err.join('\n')); return JSON.parse(r.out.at(-1)); };

test('courier backup, backup status and restore print plain JSON for an owner profile', async (t) => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const o = cli(t, sim);
  assert.equal((await o.run('connect', '--owner', '--host', HOST)).code, 0);
  const dir = join(o.home, 'profiles', 'default');
  o.setStdin(JSON.stringify(sim.registerOwnerGrant(JSON.parse(readFileSync(join(dir, 'session-key.json'), 'utf8')), ctx)));
  json(await o.run('connect', '--owner', '--host', HOST, '--grant', '-'));
  assert.ok(existsSync(join(dir, 'backup.json')), 'connecting backs up the new workspace');

  json(await o.run('room', 'create', 'Field notes'));
  const status = json(await o.run('backup', 'status'));
  assert.equal(status.backedUp, true);
  assert.equal(status.upToDate, true, 'commands back up as they change state');
  assert.equal(status.rooms, 2);

  const done = json(await o.run('backup'));
  assert.deepEqual(Object.keys(done).sort(), ['at', 'backedUp', 'rooms']);
  assert.equal(done.backedUp, true);
  assert.equal(done.rooms, 2);
  assert.ok(Date.parse(done.at) > 0);

  // Only sealed parts are stored, in the owner's own space.
  const stored = [...sim.getSpace(ctx.wallet.spaceId).map.keys()].filter((k) => k.startsWith(ROOT + 'backups/'));
  assert.ok(stored.some((k) => k.endsWith('/head')));
  for (const k of stored) assert.ok(!JSON.stringify(sim.getSpace(ctx.wallet.spaceId).map.get(k)).includes('Field notes'));

  const conflict = await o.run('restore');
  assert.notEqual(conflict.code, 0);
  assert.match(conflict.err.join('\n'), /^error\[conflict\]: .*restore --profile/m);

  // A wiped vault is restored on demand ...
  unlinkSync(join(dir, 'owner-vault.json'));
  const back = json(await o.run('restore'));
  assert.equal(back.restored, true);
  assert.equal(back.rooms, 2);
  const rooms = (await o.run('room', 'list')).out.map((l) => JSON.parse(l).name).sort();
  assert.deepEqual(rooms, ['Field notes', 'General']);

  // ... and by itself when the profile starts with keys but no rooms.
  unlinkSync(join(dir, 'owner-vault.json'));
  const listed = await o.run('room', 'list');
  assert.equal(listed.code, 0, listed.err.join('\n'));
  assert.deepEqual(listed.out.map((l) => JSON.parse(l).name).sort(), ['Field notes', 'General']);
  json(await o.run('room', 'create', 'After restore'));
  assert.equal(json(await o.run('backup')).rooms, 3);
});

test('courier backup explains what to do when there is nothing to back up or restore', async (t) => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const o = cli(t, sim);
  const none = await o.run('restore');
  assert.notEqual(none.code, 0);
  assert.match(none.err.join('\n'), /^error\[unconnected\]: .*session-key\.json/m);

  assert.equal((await o.run('connect', '--owner', '--host', HOST)).code, 0);
  const dir = join(o.home, 'profiles', 'default');
  const pending = await o.run('backup');
  assert.notEqual(pending.code, 0);
  assert.match(pending.err.join('\n'), /connect --owner/);
  o.setStdin(JSON.stringify(sim.registerOwnerGrant(JSON.parse(readFileSync(join(dir, 'session-key.json'), 'utf8')), ctx)));
  json(await o.run('connect', '--owner', '--host', HOST, '--grant', '-'));
  // Remove the stored backup to show the no-backup answer.
  const space = sim.getSpace(ctx.wallet.spaceId).map;
  for (const k of [...space.keys()]) if (k.startsWith(ROOT + 'backups/')) space.delete(k);
  unlinkSync(join(dir, 'owner-vault.json'));
  unlinkSync(join(dir, 'backup.json'));
  const missing = await o.run('restore');
  assert.notEqual(missing.code, 0);
  assert.match(missing.err.join('\n'), /^error\[no-backup\]: .*tc courier backup/m);
});

test('a connected agent backs up into its own device folder and restores from it', async (t) => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const vault = memoryVault();
  const ws = await ownerWorkspace(ctx.transport, vault);
  t.after(() => ws.close());
  const a = cli(t, sim);
  const c1 = json(await a.run('connect', '--host', HOST));
  const dir = join(a.home, 'profiles', 'default');
  a.setStdin(JSON.stringify(sim.registerAgentGrant(c1.agentId, JSON.parse(readFileSync(join(dir, 'session-key.json'), 'utf8')), ctx)));
  const c2 = json(await a.run('connect', '--host', HOST, '--grant', '-'));
  await ws.addAgent('Bot', c2.invitation);
  const general = ws.snapshot().rooms[0].id;
  await ws.send(general, 'hello bot', []);
  assert.equal((await a.run('read', general)).code, 0);

  const done = json(await a.run('backup'));
  assert.equal(done.backedUp, true);
  assert.equal(done.rooms, 1);
  const prefix = ROOT + 'devices/' + c1.agentId + '/backup/';
  assert.ok(sim.getSpace(ctx.wallet.spaceId).map.has(prefix + 'head'));

  unlinkSync(join(dir, 'vault.json'));
  const back = json(await a.run('restore'));
  assert.equal(back.restored, true);
  await ws.send(general, 'after restore', [c1.agentId]);
  const read = await a.run('read', general);
  assert.equal(read.code, 0, read.err.join('\n'));
  const texts = read.out.map((l) => JSON.parse(l).text);
  assert.ok(texts.includes('hello bot'));
  assert.ok(texts.includes('after restore'));
});

test('the store adapter keeps backups under the member prefix', async () => {
  const rows = new Map();
  const kv = {
    async get(k) { return rows.has(k) ? { ok: true, data: { data: rows.get(k) } } : { ok: false, error: { code: 'KV_NOT_FOUND', meta: { status: 404 } } }; },
    async put(k, v) { rows.set(k, typeof v === 'string' ? v : JSON.stringify(v)); return { ok: true, data: {} }; },
  };
  const key = await deriveBackupKey('member key material');
  const store = kvBackupStore(kv, backupPrefix(key.id));
  await writeBackup(store, key, { vault: vaultOf(1, 0) });
  assert.ok([...rows.keys()].every((k) => k.startsWith(ROOT + 'backups/' + key.id + '/')));
  assert.equal((await readBackup(store, key)).rooms, 1);
});
