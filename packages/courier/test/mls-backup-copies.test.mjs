// One active copy per member device: a restored copy catches up before sending, and a copy another device took over
// stops sending with a plain message instead of posting from an older state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ownerWorkspace,
  deriveBackupKey,
  memoryBackupStore,
  readBackup,
  writeBackup,
  restoreWorkspace,
  backupWorkspace,
  backedUpVault,
  claimLatest,
  latestCopy,
  BackupError,
  SUPERSEDED_MESSAGE,
} from '../dist/index.js';
import { nodeFixture, memoryVault } from './node-fixture.mjs';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const material = (n) => new Uint8Array(32).fill(n);
const texts = (ws) => ws.snapshot().messages.map((m) => m.text);
const refused = (e) => e?.name === 'CourierError' && e.code === 'superseded' && e.message === SUPERSEDED_MESSAGE;
const backupCode = (c) => (e) => e instanceof BackupError && e.code === c;

/** An owner with backups on, one connected agent and a room they share. */
async function world(t, n = 1) {
  const mem = nodeFixture();
  const key = await deriveBackupKey(material(21));
  const store = memoryBackupStore();
  const open = (vault, extra = {}) => ownerWorkspace(mem.owner, vault, { deviceSeed: mem.ownerKey.secret, backup: { store, key, debounceMs: 20, ...extra } });
  const laptop = memoryVault();
  const owner = await open(laptop);
  const agents = [];
  for (let i = 0; i < n; i++) {
    const A = await mem.agent();
    await owner.addAgent('Agent ' + i, A.a.invitation());
    await A.a.refresh();
    agents.push(A);
  }
  const room = await owner.createRoom('Support');
  for (const A of agents) await A.a.refresh();
  const opened = [owner];
  t.after(async () => { for (const w of opened) await w.close(); for (const A of agents) A.a.close(); });
  const track = async (p) => { const w = await p; opened.push(w); return w; };
  return { mem, key, store, laptop, owner, agents, room, open: (v, extra) => track(open(v, extra)) };
}

/** The library as a second device loads it: its own module instance, sharing nothing in memory with this one. */
async function otherDevice(t) {
  const dir = mkdtempSync(join(pkg, '.device-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(join(pkg, 'dist'), dir, { recursive: true });
  return import(pathToFileURL(join(dir, 'index.js')).href);
}

async function agentReads(A, wanted) {
  await A.a.refresh();
  const got = texts(A.a);
  for (const w of wanted) assert.ok(got.includes(w), `the agent reads "${w}"`);
}

test('an up-to-date backup restores on a new device and keeps sending', async (t) => {
  const { owner, agents: [A], room, open, store } = await world(t);
  await owner.send(room, 'first from the laptop', []);
  await owner.close();
  const phone = await open(memoryVault());
  assert.ok(texts(phone).includes('first from the laptop'));
  await phone.send(room, 'second from the phone', []);
  await agentReads(A, ['first from the laptop', 'second from the phone']);
  assert.equal(await latestCopy(store), 2, 'the phone holds the active copy');
  await A.a.send(room, 'agent reply', []);
  await phone.refresh();
  assert.ok(texts(phone).includes('agent reply'));
  assert.equal(phone.snapshot().connected, true);
});

test('a restored copy has every post that left the old device, then sends after them', async (t) => {
  const { owner, agents: [A], room, open } = await world(t);
  await owner.send(room, 'base', []);
  // Two more posts leave the laptop just before it goes away; nothing waits for the settled backup.
  await owner.send(room, 'late one', []);
  await owner.send(room, 'late two', []);
  const phone = await open(memoryVault());
  for (const x of ['base', 'late one', 'late two']) assert.ok(texts(phone).includes(x), `the restored copy has "${x}"`);
  for (const x of ['next one', 'next two', 'next three']) await phone.send(room, x, []);
  await agentReads(A, ['base', 'late one', 'late two', 'next one', 'next two', 'next three']);
  await A.a.send(room, 'agent answer', []);
  await phone.refresh();
  assert.ok(texts(phone).includes('agent answer'));
  // The laptop was never closed; it is refused rather than posting from where it was.
  await assert.rejects(owner.send(room, 'from the laptop', []), refused);
});

test('a second open copy hands over cleanly: the earlier copy stops sending with a plain message', async (t) => {
  const { mem, key, store, owner, agents: [A], room } = await world(t);
  await owner.send(room, 'before the second copy', []);
  const device = await otherDevice(t);
  const second = await device.ownerWorkspace(mem.owner, memoryVault(), { deviceSeed: mem.ownerKey.secret, backup: { store, key, debounceMs: 20 } });
  t.after(() => second.close());
  const delivered = [];
  for (let i = 0; i < 3; i++) {
    await assert.rejects(owner.send(room, 'first copy ' + i, []), refused, 'the earlier copy refuses to send');
    await second.send(room, 'second copy ' + i, []);
    delivered.push('second copy ' + i);
    await owner.refresh().catch(() => undefined);
    await second.refresh();
  }
  assert.equal(owner.snapshot().superseded, true);
  assert.equal(owner.snapshot().connected, false);
  assert.equal(second.snapshot().superseded, undefined);
  await agentReads(A, ['before the second copy', ...delivered]);
  assert.ok(!texts(A.a).some((x) => x.startsWith('first copy')), 'nothing the earlier copy refused was posted');
  await assert.rejects(owner.createRoom('Another'), refused, 'other changes are refused as well');
  await A.a.send(room, 'still talking', []);
  await second.refresh();
  assert.ok(texts(second).includes('still talking'));
  assert.equal(second.snapshot().connected, true);
});

test('a restore after membership changes catches up before sending', async (t) => {
  const { owner, agents: [A, B], room, open } = await world(t, 2);
  await owner.setMembers(room, [A.a.id, B.a.id]);
  await A.a.refresh(); await B.a.refresh();
  await owner.setMembers(room, [A.a.id]);
  await A.a.refresh(); await B.a.refresh();
  await owner.close();
  const phone = await open(memoryVault());
  await phone.refresh();
  assert.equal(phone.snapshot().connected, true);
  assert.deepEqual(phone.snapshot().rooms.find((r) => r.id === room).members.sort(), [phone.me, A.a.id].sort());
  await phone.send(room, 'after the changes', []);
  await agentReads(A, ['after the changes']);
  await A.a.send(room, 'agent after the changes', []);
  await phone.refresh();
  assert.ok(texts(phone).includes('agent after the changes'));
  await phone.setMembers(room, [A.a.id, B.a.id]);
  await A.a.refresh(); await B.a.refresh();
  await phone.send(room, 'with both again', []);
  await agentReads(A, ['with both again']);
  await agentReads(B, ['with both again']);
});

test('moving from laptop to phone and back restores the phone\'s state on the laptop', async (t) => {
  const { owner, agents: [A], room, open, laptop } = await world(t);
  await owner.send(room, 'laptop one', []);
  await owner.close();
  const phone = await open(memoryVault());
  await phone.send(room, 'phone one', []);
  await phone.send(room, 'phone two', []);
  await phone.close();
  // The laptop's own state is older than the phone's: opening it as it is is refused ...
  await assert.rejects(open(laptop), refused);
  // ... and restoring here brings the phone's state back before anything is sent.
  const back = await open(laptop, { restoreHere: true });
  for (const x of ['laptop one', 'phone one', 'phone two']) assert.ok(texts(back).includes(x), `the laptop has "${x}"`);
  for (const x of ['back one', 'back two', 'back three', 'back four']) await back.send(room, x, []);
  await agentReads(A, ['phone one', 'phone two', 'back one', 'back two', 'back three', 'back four']);
  await A.a.send(room, 'agent sees the laptop', []);
  await back.refresh();
  assert.ok(texts(back).includes('agent sees the laptop'));
  assert.equal(back.snapshot().connected, true);
  assert.equal(back.snapshot().pending, 0);
});

test('a copy that cannot reach its backup keeps posts queued and sends them once it can', async (t) => {
  const { owner, agents: [A], room, store } = await world(t);
  const put = store.put;
  store.put = async () => { throw new Error('offline'); };
  await owner.send(room, 'queued while offline', []);
  assert.equal(owner.snapshot().pending, 1, 'the post waits until it is backed up');
  await A.a.refresh();
  assert.ok(!texts(A.a).includes('queued while offline'));
  store.put = put;
  await owner.refresh();
  assert.equal(owner.snapshot().pending, 0);
  await agentReads(A, ['queued while offline']);
});

test('a backup that cannot be opened leaves the active copy as it is', async (t) => {
  const { owner, room, store, key } = await world(t);
  await owner.send(room, 'still active', []);
  const before = await latestCopy(store);
  await assert.rejects(claimLatest(store, await deriveBackupKey(material(99))), backupCode('wrong-key'));
  const [head] = [...store.rows.keys()].filter((k) => k.endsWith('/head'));
  const good = store.rows.get(head);
  store.rows.set(head, good.slice(0, -8) + 'AAAAAAAA');
  await assert.rejects(restoreWorkspace({ vault: memoryVault(), store, key }), (e) => e instanceof BackupError && ['corrupt-backup', 'wrong-key'].includes(e.code));
  store.rows.set(head, good);
  assert.equal(await latestCopy(store), before, 'no new copy was claimed');
  await owner.send(room, 'and keeps sending', []);
});

test('backups written before copies existed are still restored', async () => {
  const key = await deriveBackupKey(material(22));
  const store = memoryBackupStore();
  // A single-area backup as the first release wrote it: head and parts at the member prefix root.
  const at = new Date(Date.UTC(2026, 0, 2)).toISOString();
  const vault = JSON.stringify({ v: 4, kind: 'owner', rooms: [{ id: 'r0' }, { id: 'r1' }], messages: [{ text: 'kept' }] });
  const body = new TextEncoder().encode(JSON.stringify({ v: 1, at, vault, files: {}, rooms: 2, messages: 1 }));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(JSON.stringify(['xyz.tinycloud.courier/backup/v1', key.id, at, 'a', 1, 'none']));
  const sealed = Buffer.from(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key.key, body)).toString('base64url');
  await store.put('a0', sealed);
  await store.put('head', JSON.stringify({ v: 1, kind: 'courier-backup', id: key.id, at, slot: 'a', parts: 1, iv: Buffer.from(iv).toString('base64url'), z: 'none' }));
  const got = await readBackup(store, key);
  assert.equal(got.vault, vault);
  assert.equal(got.rooms, 2);
  // Restoring claims the first copy; from then on that copy's backup is the one read, and the old one is left alone.
  const device = memoryVault();
  const opened = await backedUpVault(device, { store, key });
  assert.equal(opened.copy(), 1);
  assert.equal(await opened.load(), vault);
  await opened.close();
  assert.equal((await readBackup(store, key)).copy, 1);
  assert.equal(store.rows.get('a0'), sealed);
});

test('restoring when the space holds no backup yet leaves the active copy as it is', async (t) => {
  const key = await deriveBackupKey(material(23));
  const store = memoryBackupStore();
  const live = await backedUpVault(memoryVault(), { store, key, debounceMs: 60_000 });
  t.after(() => live.close());
  assert.equal(live.copy(), 1);
  const empty = memoryVault();
  assert.equal(await restoreWorkspace({ vault: empty, store, key }), undefined);
  assert.equal(await latestCopy(store), 1, 'no new copy was claimed');
  assert.equal(empty.data, undefined, 'the vault stays empty');
  assert.equal([...store.rows.keys()].some((k) => k.endsWith('/head')), false, 'nothing was written');
  await live.save(JSON.stringify({ v: 4, kind: 'owner', rooms: [], messages: [{ text: 'live' }] }));
  const info = await live.flush();
  assert.equal(info.copy, 1);
  assert.equal(live.superseded(), false);
  assert.equal(JSON.parse((await readBackup(store, key)).vault).messages[0].text, 'live');
});

test('restoring here keeps this device\'s copy as the floor: a backup from an earlier copy is not restored over it', async (t) => {
  const key = await deriveBackupKey(material(26));
  const store = memoryBackupStore();
  const state = (text) => JSON.stringify({ v: 4, kind: 'owner', rooms: [], messages: [{ text }] });
  const first = await backedUpVault(memoryVault(), { store, key, debounceMs: 60_000 });
  assert.equal(first.copy(), 1);
  await first.save(state('a1'));
  assert.equal((await first.flush()).copy, 1);
  const phone = memoryVault();
  const second = await backedUpVault(phone, { store, key, debounceMs: 60_000 });
  assert.equal(second.copy(), 2);
  await second.save(state('b-new'));
  const written = await second.flush();
  assert.deepEqual([written.copy, written.seq], [2, 2]);
  await second.close();
  await first.close().catch(() => {});

  // Storage that serves only copy 1's backup.
  const partial = { get: (k) => (k === '2/head' ? Promise.resolve(undefined) : store.get(k)), put: (k, v) => store.put(k, v), create: (k, v) => store.create(k, v) };
  const before = await latestCopy(store);
  await assert.rejects(backedUpVault(phone, { store: partial, key, restoreHere: true }), backupCode('older-backup'));
  assert.equal(await latestCopy(store), before, 'no new copy was claimed');
  assert.equal(JSON.parse(await phone.load()).messages[0].text, 'b-new', 'this device keeps its own state');
});

test('a copy taken over before either copy wrote a backup continues here and backs up its own state', async (t) => {
  const key = await deriveBackupKey(material(24));
  const store = memoryBackupStore();
  const laptop = memoryVault();
  const first = await backedUpVault(laptop, { store, key, debounceMs: 60_000 });
  assert.equal(first.copy(), 1);
  await laptop.save(JSON.stringify({ courierBackupCopy: 1, v: 4, kind: 'owner', rooms: [], messages: [{ text: 'on the laptop' }] }));
  const phone = await backedUpVault(memoryVault(), { store, key, debounceMs: 60_000 });
  t.after(() => phone.close());
  assert.equal(phone.copy(), 2);
  await assert.rejects(backedUpVault(laptop, { store, key }), backupCode('superseded'));
  const again = await backedUpVault(laptop, { store, key, restoreHere: true, debounceMs: 60_000 });
  t.after(() => again.close());
  assert.equal(again.copy(), 3);
  const got = await readBackup(store, key);
  assert.equal(got.copy, 3);
  assert.equal(JSON.parse(got.vault).messages[0].text, 'on the laptop');
  assert.equal(JSON.parse(await laptop.load()).messages[0].text, 'on the laptop');
});

test('backing up a vault twice continues as the copy the first backup claimed', async () => {
  const key = await deriveBackupKey(material(25));
  const store = memoryBackupStore();
  const vault = memoryVault();
  await vault.save(JSON.stringify({ v: 4, kind: 'owner', rooms: [], messages: [{ text: 'one' }] }));
  const first = await backupWorkspace({ vault, store, key });
  assert.equal(first.copy, 1);
  assert.equal(JSON.parse(await vault.load()).courierBackupCopy, 1, 'the vault records its copy');
  const second = await backupWorkspace({ vault, store, key });
  assert.equal(second.copy, 1);
  assert.ok(second.seq > first.seq);
  assert.equal(await latestCopy(store), 1);
});
