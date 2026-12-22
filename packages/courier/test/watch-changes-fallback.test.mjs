import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ulid } from 'ulid';
import { syncPrefix, listAll } from '../dist/store.js';
import { Watcher } from '../dist/watch.js';
import { buildMessage } from '../dist/a2a.js';
import { k, PREFIX } from '../dist/keys.js';

const START = Date.parse('2026-12-22T12:00:00.000Z');
const POLL_MS = 60_000;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

function changesMemoryKv(name, counts) {
  const rows = new Map();
  const log = [];
  let sequence = 0;
  const count = (key) => { counts[key] = (counts[key] ?? 0) + 1; };
  const record = (key, deleted) => { log.push({ seq: ++sequence, key, deleted }); };
  const kv = {
    rows,
    listOptions: [],
    changesError: undefined,
    listError: undefined,
    failGetOnce: undefined,
    async list(options) {
      count(`${name} list`);
      kv.listOptions.push(options);
      if (kv.listError) return { ok: false, error: kv.listError };
      const keys = [...rows.keys()].filter((key) => key.startsWith(options.prefix));
      return { ok: true, data: { keys } };
    },
    async changes({ prefix, cursor }) {
      count(`${name} changes`);
      if (kv.changesError) {
        const err = kv.changesError;
        kv.changesError = undefined;
        return { ok: false, error: err };
      }
      const after = cursor ? Number(cursor) : 0;
      const seen = new Map();
      for (const entry of log) {
        if (entry.seq > after && entry.key.startsWith(prefix)) {
          seen.set(entry.key, { key: entry.key, deleted: entry.deleted });
        }
      }
      return {
        ok: true,
        data: {
          changes: [...seen.values()],
          more: false,
          cursor: String(sequence),
        },
      };
    },
    async get(key) {
      count(`${name} get`);
      if (kv.failGetOnce && kv.failGetOnce(key)) {
        kv.failGetOnce = undefined;
        return { ok: false, error: { status: 400, message: 'read failed' } };
      }
      const row = rows.get(key);
      return row
        ? { ok: true, data: { data: row.value, headers: { etag: row.etag } } }
        : { ok: false, error: { status: 404, message: 'not found' } };
    },
    async batchGet(keys, options) {
      const results = [];
      for (const key of keys) results.push({ key, result: await this.get(key, options) });
      return { ok: true, data: { results, count: results.length } };
    },
    async put(key, value, options = {}) {
      count(`${name} put`);
      const prior = rows.get(key);
      if (options.ifNoneMatch === '*' && prior) return { ok: false, error: { status: 412, message: 'precondition failed' } };
      if (options.ifMatch && options.ifMatch !== prior?.etag) return { ok: false, error: { status: 412, message: 'precondition failed' } };
      const etag = `e${sequence + 1}`;
      rows.set(key, { value: structuredClone(value), etag });
      record(key, false);
      return { ok: true, data: { data: undefined, headers: { etag } } };
    },
    async delete(key) {
      count(`${name} delete`);
      rows.delete(key);
      record(key, true);
      return { ok: true, data: undefined };
    },
    setRow(key, value) {
      rows.set(key, { value: structuredClone(value), etag: `e${sequence + 1}` });
      record(key, false);
    },
    deleteRow(key) {
      rows.delete(key);
      record(key, true);
    },
  };
  return kv;
}

test('listAll passes entries: true when requested', async () => {
  const counts = {};
  const kv = changesMemoryKv('self', counts);
  kv.setRow('p/a', { ok: true });
  const keys = await listAll(kv, 'p/', { entries: true });
  assert.deepEqual(keys, ['p/a']);
  assert.deepEqual(kv.listOptions, [{ prefix: 'p/', entries: true }]);
});

test('syncPrefix uses cursor-based changes() and tracks live set across deletes', async () => {
  const counts = {};
  const kv = changesMemoryKv('self', counts);
  kv.setRow('p/a', { v: 1 });
  kv.setRow('p/b', { v: 2 });

  const first = await syncPrefix(kv, 'p/', undefined, { trackLive: true });
  assert.equal(first.mode, 'changes');
  assert.deepEqual(first.keys.sort(), ['p/a', 'p/b']);
  assert.equal(counts['self changes'], 1);
  assert.equal(counts['self list'], undefined);

  const state = { cursor: first.nextCursor, live: first.nextLive };
  const idle = await syncPrefix(kv, 'p/', state, { trackLive: true });
  assert.equal(idle.mode, 'changes');
  assert.deepEqual(idle.keys.sort(), ['p/a', 'p/b']);
  assert.equal(counts['self changes'], 2);
  assert.equal(counts['self list'], undefined);

  kv.deleteRow('p/a');
  kv.setRow('p/c', { v: 3 });
  const delta = await syncPrefix(kv, 'p/', state, { trackLive: true });
  assert.equal(delta.mode, 'changes');
  assert.deepEqual(delta.keys.sort(), ['p/b', 'p/c']);

  const deltaOnly = await syncPrefix(kv, 'p/', { cursor: first.nextCursor }, { trackLive: false });
  assert.equal(deltaOnly.mode, 'changes');
  assert.deepEqual(deltaOnly.keys, ['p/c']);
});

test('syncPrefix falls back to listAll with entries: true on unavailable/missing sync grant and 410 reset', async () => {
  const counts = {};
  const kv = changesMemoryKv('peer', counts);
  kv.setRow('p/a', { v: 1 });

  // 403 missing tinycloud.kv/sync -> falls back to list({ entries: true }) and marks unavailable
  kv.changesError = { code: 'AUTH_UNAUTHORIZED', status: 403, message: 'missing tinycloud.kv/sync' };
  const unauth = await syncPrefix(kv, 'p/', undefined);
  assert.equal(unauth.mode, 'list');
  assert.equal(unauth.changesUnavailable, true);
  assert.deepEqual(unauth.keys, ['p/a']);
  assert.deepEqual(kv.listOptions[0], { prefix: 'p/', entries: true });

  // 410 reset required -> clears cursor and performs cold list({ entries: true })
  kv.changesError = { code: 'KV_SYNC_RESET_REQUIRED', status: 410, message: 'reset' };
  const reset = await syncPrefix(kv, 'p/', { cursor: 'stale-cursor' }, { trackLive: true });
  assert.equal(reset.mode, 'list');
  assert.equal(reset.reset, true);
  assert.equal(reset.changesUnavailable, undefined);
  assert.deepEqual(reset.keys, ['p/a']);
  assert.deepEqual(kv.listOptions[1], { prefix: 'p/', entries: true });

  // Revocation is never masked
  kv.changesError = { code: 'AUTH_DELEGATION_REVOKED', status: 401, message: 'delegation-revoked: cid' };
  await assert.rejects(() => syncPrefix(kv, 'p/', undefined), /delegation-revoked/);

  // 403 when listAll also refuses propagates the authorization error
  kv.changesError = { code: 'AUTH_UNAUTHORIZED', status: 403, message: 'missing sync' };
  kv.listError = { code: 'AUTH_UNAUTHORIZED', status: 403, message: 'revoked' };
  await assert.rejects(() => syncPrefix(kv, 'p/', undefined), /revoked/);
});

test('Watcher polling fallback uses kv.changes() without full list sweeps, replays on failed read, and resets on 410', async () => {
  const counts = {};
  const selfKv = changesMemoryKv('self', counts);
  const peerKv = changesMemoryKv('bob', counts);
  const events = [];
  const peer = {
    handle: 'bob',
    ownerDid: 'did:pkh:eip155:1:0x02',
    courierDid: 'did:key:zbob',
    spaceId: 'tinycloud:pkh:eip155:1:0x02:agents',
    theirHandleForMe: 'alice',
    inbound: { delegation: 'wire', cid: 'cid-bob', expiresAt: new Date(START + 30 * 86_400_000).toISOString() },
    outbound: [],
    status: 'paired',
    pairedAt: new Date(START).toISOString(),
  };
  const failingHooks = {
    subscribe: () => ({
      async *[Symbol.asyncIterator]() {
        throw new Error('hooks disconnected');
      },
    }),
  };
  const watcher = new Watcher({
    selfKv,
    spaceId: 'tinycloud:pkh:eip155:1:0x01:agents',
    selfHooks: failingHooks,
    peerHooks: async () => failingHooks,
    loadPeers: () => [peer],
    kvFor: async () => peerKv,
    checkAuthority: async () => {},
    wake: async () => {},
    log: (event, fields) => events.push({ event, ...fields }),
    now: () => Date.now(),
  }, { debounceMs: 30_000, pollMs: POLL_MS, ticketSeconds: 25, wakeBudget: 12 });

  const makeMsg = () => {
    const threadId = ulid();
    const message = buildMessage({
      threadId,
      text: 'hello',
      role: 'ROLE_USER',
      intent: 'inform',
      from: { owner: 'did:pkh:x', agent: 'did:key:zbob', label: 'bob' },
    });
    message.messageId = ulid();
    return { key: `${PREFIX}/to/alice/threads/${threadId}/msg/${message.messageId}.json`, message };
  };

  const flush = async () => {
    for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  const advance = async (ms) => {
    for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
      mock.timers.tick(1000);
      await flush();
    }
  };

  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: START });
  const stop = new AbortController();
  const running = watcher.run(stop.signal);
  try {
    await flush();
    await advance(3000); // startup catch-up
    assert.equal(counts['bob list'], undefined, 'startup uses changes(), not list()');
    assert.deepEqual(
      selfKv.listOptions.filter((opt) => opt.prefix !== k.wakeClaimsPrefix),
      [],
      'paused/approvals use changes(), not list()',
    );
    assert.ok((counts['bob changes'] ?? 0) >= 1);

    // Unhealthy hooks: failed read does not advance cursor, so the next sync replays and delivers it
    const first = makeMsg();
    let failedOnce = false;
    peerKv.failGetOnce = (key) => {
      if (key === first.key) { failedOnce = true; return true; }
      return false;
    };
    peerKv.setRow(first.key, first.message);
    await advance(POLL_MS);
    assert.equal(failedOnce, true, 'first read attempt failed once');
    assert.ok(events.find((e) => e.event === 'delivered' && e.messageId === first.message.messageId), 'replayed from uncommitted cursor after failed read');
    assert.equal(counts['bob list'], undefined, 'still using changes(), not list()');

    // 410 reset falls back to list({ entries: true }) and clears the stale cursor
    const second = makeMsg();
    peerKv.setRow(second.key, second.message);
    peerKv.changesError = { code: 'KV_SYNC_RESET_REQUIRED', status: 410, message: 'reset' };
    await advance(POLL_MS);
    assert.ok(events.find((e) => e.event === 'delivered' && e.messageId === second.message.messageId));
    assert.equal(counts['bob list'], 1);
    assert.equal(peerKv.listOptions[0].entries, true);

    // Pause marker added and deleted via changes() updates paused state properly
    const pauseKey = `${watcher.keys.pausedPrefix}bob/thread1.json`;
    selfKv.setRow(pauseKey, { at: new Date(START).toISOString() });
    await advance(POLL_MS);
    assert.equal(events.some((e) => e.event === 'paused' && e.thread === 'bob/thread1'), true);
    selfKv.deleteRow(pauseKey);
    await advance(POLL_MS);
    assert.equal(events.some((e) => e.event === 'resumed' && e.thread === 'bob/thread1'), true);
  } finally {
    stop.abort();
    await flush();
    let timer;
    await Promise.race([running.then(() => true), new Promise((resolve) => { timer = realSetTimeout(resolve, 10_000, false); })]);
    realClearTimeout(timer);
    mock.timers.reset();
  }
});
