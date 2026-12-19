// Backups through the CLI: moving a profile to another device with its keys, one active copy per profile, members
// who joined by invite link, and plain messages when a backup cannot be used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REGISTRY_NOT_FOUND_BODY, registryOwnerSubjectV1, signLocationRecordV2 } from '@tinycloud/sdk-core';
import { ed25519 } from '@noble/curves/ed25519.js';
import { main as runAgentCli } from '../dist/mls/agent.js';
import { ed25519DidKey } from '../dist/mls/agent-grant.js';
import { backupFailure, profileBackupKey, readRecord, restoreProfile } from '../dist/mls/agent-backup.js';
import { writePrivate } from '../dist/mls/agent-vault.js';
import { ownerWorkspace, BackupError, claimLatest, deriveBackupKey, latestCopy, memoryBackupStore, readBackup, writeBackup } from '../dist/index.js';
import { HOST, makeEthWallet, memoryVault, multiHostSim } from './support/multi-host-sim.mjs';

const ROOT = 'xyz.tinycloud.courier/';
const OWN_NODE = 'https://node.member.example';

/** The location registry, faked: serves each signed record for its account; everyone else is not registered. */
function registry(...records) {
  const calls = [];
  const fetch = async (input) => {
    const url = String(input);
    calls.push(url);
    for (const record of records) {
      if (url.endsWith(`/v2/locations/${encodeURIComponent(record.subject.split(':').at(-1))}`)) return new Response(JSON.stringify({ record }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}

async function signedRecord(wallet, urls) {
  return signLocationRecordV2({
    version: 2, subject: registryOwnerSubjectV1(wallet.address),
    nodes: urls.map((url) => ({ did: ed25519DidKey(ed25519.getPublicKey(ed25519.utils.randomSecretKey())), url })),
    spaces: [], encryptionNode: null, updated_at: '2026-12-01T00:00:00.000Z', sequence: 1,
  }, { type: 'did:pkh', signMessage: (m) => wallet.signPersonalMessage(m) });
}

/** A courier CLI with its own home on the simulated host. */
function cli(t, sim, extra = {}) {
  const home = mkdtempSync(join(tmpdir(), 'mls-backup-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  let stdin = '';
  const out = [], err = [], hosts = [];
  const nodeFactory = extra.nodeFactory ?? (async () => sim.createNode());
  const deps = {
    env: { COURIER_HOME: home }, stdout: (l) => out.push(l), stderr: (l) => err.push(l), readStdin: async () => stdin,
    fetch: extra.fetch ?? registry().fetch,
    nodeFactory: async (host) => { hosts.push(host); return nodeFactory(host); },
  };
  const run = async (...argv) => {
    out.length = 0; err.length = 0; hosts.length = 0;
    const c = await runAgentCli(argv, { prog: 'tc courier', deps });
    return { code: c, out: [...out], err: [...err], hosts: [...hosts] };
  };
  const dir = join(home, 'profiles', 'default');
  return { home, dir, run, setStdin: (v) => { stdin = v; } };
}
const json = (r) => { assert.equal(r.code, 0, r.err.join('\n')); return JSON.parse(r.out.at(-1)); };
const sessionKey = (c) => JSON.parse(readFileSync(join(c.dir, 'session-key.json'), 'utf8'));
const texts = (r) => r.out.map((l) => JSON.parse(l).text);
/** Copy a profile's named files into another CLI home. */
function carry(from, to, files) {
  mkdirSync(to.dir, { recursive: true, mode: 0o700 });
  for (const f of files) copyFileSync(join(from.dir, f), join(to.dir, f));
}
function refusedHere(r) {
  assert.notEqual(r.code, 0);
  assert.match(r.err.join('\n'), /^error\[superseded\]: This profile is open on another device\. Run `tc courier restore` here to continue\.$/m);
}

/** An owner workspace and a connected agent profile, added to it. */
async function connectedAgent(t, sim) {
  const ctx = sim.createOwner(makeEthWallet());
  const ws = await ownerWorkspace(ctx.transport, memoryVault(), { deviceSeed: ctx.ownerKey.secret });
  t.after(() => ws.close());
  await ws.createRoom('General');
  const a = cli(t, sim);
  const c1 = json(await a.run('connect', '--host', HOST));
  a.setStdin(JSON.stringify(sim.registerAgentGrant(c1.agentId, sessionKey(a), ctx)));
  const c2 = json(await a.run('connect', '--host', HOST, '--grant', '-'));
  await ws.addAgent('Bot', c2.invitation);
  const general = ws.snapshot().rooms[0].id;
  return { ctx, ws, a, agentId: c1.agentId, general };
}

test('a connected agent moves to another device with its session key and grant, and the first device hands over', async (t) => {
  const sim = multiHostSim();
  const { ws, a, agentId, general } = await connectedAgent(t, sim);
  await ws.send(general, 'hello first device', []);
  assert.equal((await a.run('read', general)).code, 0);
  a.setStdin('reply from the first device');
  json(await a.run('send', general, '--text', '-'));

  // The second device gets only the session key and the installed grant: no profile.json, no rooms.
  const b = cli(t, sim);
  carry(a, b, ['session-key.json', 'grant.json']);
  const restored = json(await b.run('restore'));
  assert.equal(restored.restored, true);
  assert.equal(restored.rooms, 1);
  assert.equal(JSON.parse(readFileSync(join(b.dir, 'profile.json'), 'utf8')).agentId, agentId);
  assert.ok(existsSync(join(b.dir, 'vault.json')));
  await ws.send(general, 'hello second device', [agentId]);
  const read = await b.run('read', general);
  assert.equal(read.code, 0, read.err.join('\n'));
  assert.ok(texts(read).includes('hello first device'));
  assert.ok(texts(read).includes('hello second device'));
  b.setStdin('reply from the second device');
  json(await b.run('send', general, '--text', '-'));
  await ws.refresh();
  assert.ok(ws.snapshot().messages.some((m) => m.text === 'reply from the second device'));

  // The first device stops with a plain next step, and nothing it tries is posted.
  a.setStdin('late reply from the first device');
  refusedHere(await a.run('send', general, '--text', '-'));
  refusedHere(await a.run('read', general));
  await ws.refresh();
  assert.ok(!ws.snapshot().messages.some((m) => m.text === 'late reply from the first device'));

  // Restoring on the first device brings the second device's state back, and the second device then stops.
  const back = json(await a.run('restore'));
  assert.equal(back.restored, true);
  const again = await a.run('read', general);
  assert.equal(again.code, 0, again.err.join('\n'));
  assert.ok(texts(again).includes('reply from the second device'));
  a.setStdin('the first device continues');
  json(await a.run('send', general, '--text', '-'));
  await ws.refresh();
  assert.ok(ws.snapshot().messages.some((m) => m.text === 'the first device continues'));
  b.setStdin('from the second device again');
  refusedHere(await b.run('send', general, '--text', '-'));
  assert.ok(!ws.snapshot().messages.some((m) => m.text === 'from the second device again'));
});

test('an owner profile moves to another device with its session key and grant', async (t) => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const o = cli(t, sim);
  assert.equal((await o.run('connect', '--owner', '--host', HOST)).code, 0);
  o.setStdin(JSON.stringify(sim.registerOwnerGrant(sessionKey(o), ctx)));
  json(await o.run('connect', '--owner', '--host', HOST, '--grant', '-'));
  json(await o.run('room', 'create', 'Planning'));

  const p = cli(t, sim);
  carry(o, p, ['session-key.json', 'grant.json']);
  const restored = json(await p.run('restore'));
  assert.equal(restored.rooms, 1);
  assert.equal(JSON.parse(readFileSync(join(p.dir, 'profile.json'), 'utf8')).enrollmentMode, 'owner');
  json(await p.run('room', 'create', 'On the new device'));
  refusedHere(await o.run('room', 'create', 'On the old device'));
  refusedHere(await o.run('room', 'list'));
  const rooms = (await p.run('room', 'list')).out.map((l) => JSON.parse(l).name).sort();
  assert.deepEqual(rooms, ['On the new device', 'Planning']);
});

test('a profile that cannot check its backup does not start over', async (t) => {
  const sim = multiHostSim();
  const { ws, a, general } = await connectedAgent(t, sim);
  await ws.send(general, 'kept in the backup', []);
  assert.equal((await a.run('read', general)).code, 0);
  json(await a.run('backup'));
  unlinkSync(join(a.dir, 'vault.json'));

  // The node answers, but not for the backup folder.
  const down = cli(t, sim, {
    nodeFactory: async () => {
      const node = sim.createNode();
      const kvForSpace = node.kvForSpace.bind(node);
      node.kvForSpace = (space) => {
        const kv = kvForSpace(space);
        const away = (k) => String(k).includes('/backup/');
        return { ...kv, get: (k) => (away(k) ? Promise.reject(new Error('offline')) : kv.get(k)), put: (k, v, o) => (away(k) ? Promise.reject(new Error('offline')) : kv.put(k, v, o)) };
      };
      return node;
    },
  });
  carry(a, down, ['session-key.json', 'grant.json', 'profile.json']);
  const r = await down.run('read', general);
  assert.notEqual(r.code, 0);
  assert.match(r.err.join('\n'), /^error\[backup-unavailable\]: This device has no rooms for profile default yet and its backup could not be checked right now, so nothing was opened\./m);
  assert.ok(!existsSync(join(down.dir, 'vault.json')), 'nothing was started in place of the backup');

  // Once the backup can be reached, the same command restores it first.
  const up = await a.run('read', general);
  assert.equal(up.code, 0, up.err.join('\n'));
  assert.ok(texts(up).includes('kept in the backup'));
});

test('a restore that finds no backup leaves the profile on its first device active', async (t) => {
  const sim = multiHostSim();
  const { a, general, ws, ctx } = await connectedAgent(t, sim);
  // The first device holds its copy but has no backup in the space yet.
  const space = sim.getSpace(ctx.wallet.spaceId).map;
  const heads = [...space.keys()].filter((k) => k.includes('/backup/') && k.endsWith('/head'));
  assert.ok(heads.length > 0);
  for (const k of heads) space.delete(k);
  const b = cli(t, sim);
  carry(a, b, ['session-key.json', 'grant.json']);
  const none = await b.run('restore');
  assert.notEqual(none.code, 0);
  assert.match(none.err.join('\n'), /^error\[no-backup\]: No backup was found for this profile\./m);
  assert.ok(!existsSync(join(b.dir, 'backup.json')), 'nothing was recorded on the second device');
  assert.ok(!existsSync(join(b.dir, 'vault.json')));

  // The first device carries on and backs up as the only copy.
  await ws.send(general, 'still here', []);
  const read = await a.run('read', general);
  assert.equal(read.code, 0, read.err.join('\n'));
  assert.ok(texts(read).includes('still here'));
  assert.equal(json(await a.run('backup')).backedUp, true);
  a.setStdin('the first device keeps sending');
  json(await a.run('send', general, '--text', '-'));
  await ws.refresh();
  assert.ok(ws.snapshot().messages.some((m) => m.text === 'the first device keeps sending'));
});

test('a profile that recorded its copy but no sequence yet does not restore a backup from an earlier copy', async (t) => {
  const key = await deriveBackupKey(new Uint8Array(32).fill(32));
  const local = JSON.stringify({ v: 4, kind: 'agent', rooms: [{ id: 'r0' }], messages: [{ text: 'on this device' }] });
  const profile = (record) => {
    const dir = mkdtempSync(join(tmpdir(), 'mls-backup-cli-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writePrivate(join(dir, 'vault.json'), local);
    writePrivate(join(dir, 'backup.json'), JSON.stringify(record));
    return dir;
  };

  // Copy 1 wrote a backup; this device then claimed copy 2, and its first backup was not written.
  const store = memoryBackupStore();
  const { copy: one } = await claimLatest(store, key);
  await writeBackup(store, key, { vault: JSON.stringify({ v: 4, kind: 'agent', rooms: [], messages: [{ text: 'from copy 1' }] }) }, { copy: one });
  assert.equal((await claimLatest(store, key)).copy, 2);
  const dir = profile({ v: 1, copy: 2 });
  for (const replace of [true, false]) {
    if (!replace) rmSync(join(dir, 'vault.json'));
    await assert.rejects(restoreProfile({ dir, vaultFile: 'vault.json', store, key }, (_file, raw) => raw, { replace }), (e) => e instanceof BackupError && e.code === 'older-backup');
  }
  assert.equal(await latestCopy(store), 2, 'no new copy was claimed');
  assert.deepEqual(readRecord(dir), { v: 1, copy: 2 });

  // With no backup in the space at all, the rooms here continue and are backed up.
  const empty = memoryBackupStore();
  const fresh = profile({ v: 1, copy: 2 });
  assert.equal(await restoreProfile({ dir: fresh, vaultFile: 'vault.json', store: empty, key }, (_file, raw) => raw, { replace: true }), undefined);
  const record = readRecord(fresh);
  assert.equal(record.seq, 1);
  assert.equal(record.copy, await latestCopy(empty), 'the copy claimed is the space\'s newest');
  assert.equal((await readBackup(empty, key)).vault, local);
});

test('a profile taken over before any backup was written continues here and backs up its rooms', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mls-backup-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = memoryBackupStore();
  const key = await deriveBackupKey(new Uint8Array(32).fill(31));
  const vault = JSON.stringify({ v: 4, kind: 'agent', rooms: [{ id: 'r0' }], messages: [{ text: 'kept here' }] });
  writePrivate(join(dir, 'vault.json'), vault);
  // This device holds copy 1 without a backup sequence; a second copy was claimed since, and neither wrote a backup.
  writePrivate(join(dir, 'backup.json'), JSON.stringify({ v: 1, copy: 1 }));
  await claimLatest(store, key);
  await claimLatest(store, key);
  assert.equal(await latestCopy(store), 2);

  const got = await restoreProfile({ dir, vaultFile: 'vault.json', store, key }, (_file, raw) => raw, { replace: true, now: Date.UTC(2026, 11, 1) });
  assert.equal(got, undefined, 'there was no backup to take');
  const record = readRecord(dir);
  assert.equal(record.copy, 3);
  assert.equal(record.seq, 1);
  assert.equal(await latestCopy(store), 3);
  const backup = await readBackup(store, key);
  assert.equal(backup.copy, 3);
  assert.equal(backup.vault, vault, 'the rooms here are the backup now');
});

test('a member who joined by invite link backs up to their own space and restores on another device', async (t) => {
  const sim = multiHostSim();
  const ctx = sim.createOwner(makeEthWallet());
  const ws = await ownerWorkspace(ctx.transport, memoryVault(), { deviceSeed: ctx.ownerKey.secret });
  t.after(() => ws.close());
  await ws.createRoom('General');
  const room = await ws.createRoom('Support');
  const inv = await ws.createInvite(room);
  // The member's own account runs its own node, listed in the registry.
  const member = sim.createOwner(makeEthWallet());
  const reg = registry(await signedRecord(member.wallet, [OWN_NODE]));
  const g = cli(t, sim, { fetch: reg.fetch });
  assert.equal(json(await g.run('join', inv.url, '--consent', '--name', 'Guest')).status, 'admitted');
  await ws.refresh();
  await ws.send(room, 'welcome guest', []);
  assert.ok(texts(await g.run('read', room)).includes('welcome guest'));

  // First backup: an approval link for the member's own account.
  const asked = json(await g.run('backup'));
  assert.equal(asked.backedUp, false);
  assert.equal(asked.state, 'awaiting-grant');
  assert.match(asked.approvalUrl, /^https:\/\//);
  assert.match(asked.next, /tc courier backup --grant <code>/);
  assert.ok(JSON.parse(readFileSync(join(g.dir, 'backup-grant.json'), 'utf8')).request.url);

  // Approved without --host: the grant is installed on the member's registered node, opened once.
  const bkey = await profileBackupKey(sessionKey(g));
  const grant = (key) => sim.registerBackupGrant(bkey.id, key, member);
  g.setStdin(JSON.stringify(grant(sessionKey(g))));
  const done = await g.run('backup', '--grant', '-');
  const body = json(done);
  assert.equal(body.backedUp, true);
  assert.deepEqual(done.hosts, [OWN_NODE], 'the backup session is opened once, on the member\'s own node');
  assert.equal(JSON.parse(readFileSync(join(g.dir, 'backup-grant.json'), 'utf8')).host, OWN_NODE);
  const stored = [...sim.getSpace(member.wallet.spaceId).map.keys()].filter((k) => k.startsWith(`${ROOT}backups/${bkey.id}/`));
  assert.ok(stored.includes(`${ROOT}backups/${bkey.id}/1/head`));
  // Later backups reuse the installed grant.
  json(await g.run('backup'));

  // Another device with only the session key asks for the same approval, then restores.
  const h = cli(t, sim, { fetch: reg.fetch });
  carry(g, h, ['session-key.json']);
  const ask = json(await h.run('restore'));
  assert.equal(ask.restored, false);
  assert.equal(ask.state, 'awaiting-grant');
  h.setStdin(JSON.stringify(grant(sessionKey(h))));
  const back = json(await h.run('restore', '--grant', '-'));
  assert.equal(back.restored, true);
  assert.equal(JSON.parse(readFileSync(join(h.dir, 'profile.json'), 'utf8')).enrollmentMode, 'invite');
  await ws.send(room, 'after the move', []);
  const read = await h.run('read', room);
  assert.equal(read.code, 0, read.err.join('\n'));
  assert.ok(texts(read).includes('welcome guest'));
  assert.ok(texts(read).includes('after the move'));
  h.setStdin('guest on the new device');
  json(await h.run('send', room, '--text', '-'));
  g.setStdin('guest on the old device');
  refusedHere(await g.run('send', room, '--text', '-'));
  await ws.refresh();
  assert.ok(ws.snapshot().messages.some((m) => m.text === 'guest on the new device'));
  assert.ok(!ws.snapshot().messages.some((m) => m.text === 'guest on the old device'));
});

test('backup errors name the next step for each kind of profile', () => {
  const wrong = new BackupError('wrong-key', 'x');
  assert.match(backupFailure(wrong, 'tc courier', 'default', 'owner').message, /`tc courier connect --owner --rebind --profile <new-profile>`/);
  assert.match(backupFailure(wrong, 'tc courier', 'work', 'invite').message, /`tc courier join <invite-url> --consent --profile work`/);
  assert.match(backupFailure(wrong, 'tc courier', 'bot', 'device').message, /`tc courier connect --profile bot`/);
  for (const kind of ['owner', 'invite', 'device', undefined]) assert.equal(backupFailure(wrong, 'tc courier', 'default', kind).code, 'wrong-key');
  const damaged = backupFailure(new BackupError('corrupt-backup', 'The backup is damaged'), 'tc courier', 'default', 'device');
  assert.equal(damaged.code, 'corrupt-backup');
  assert.match(damaged.message, /^The backup is damaged, so nothing was restored\. Run `tc courier backup` on the device/);
  assert.doesNotMatch(damaged.message, /fresh|start over/i);
  const older = backupFailure(new BackupError('older-backup', 'The backup in your space is older than the one this device already has, so it was not restored'), 'tc courier', 'default');
  assert.equal(older.code, 'older-backup');
});
