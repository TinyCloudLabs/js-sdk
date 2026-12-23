import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ulid } from 'ulid';
import { syncPrefix, listAll } from '../dist/store.js';
import { isAuthorizationRefusal, isTransientError } from '../dist/errors.js';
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

test('listAll passes plain prefix without entries flag', async () => {
  const counts = {};
  const kv = changesMemoryKv('self', counts);
  kv.setRow('p/a', { ok: true });
  const keys = await listAll(kv, 'p/');
  assert.deepEqual(keys, ['p/a']);
  assert.deepEqual(kv.listOptions, [{ prefix: 'p/' }]);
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

test('syncPrefix falls back to plain listAll on unavailable/missing sync grant and 410 reset', async () => {
  const counts = {};
  const kv = changesMemoryKv('peer', counts);
  kv.setRow('p/a', { v: 1 });

  // 403 missing tinycloud.kv/sync -> falls back to plain list({ prefix }) and marks unavailable
  kv.changesError = { code: 'AUTH_UNAUTHORIZED', status: 403, message: 'missing tinycloud.kv/sync' };
  const unauth = await syncPrefix(kv, 'p/', undefined);
  assert.equal(unauth.mode, 'list');
  assert.equal(unauth.changesUnavailable, true);
  assert.deepEqual(unauth.keys, ['p/a']);
  assert.deepEqual(kv.listOptions[0], { prefix: 'p/' });

  // 410 reset required -> clears cursor and performs cold plain list({ prefix })
  kv.changesError = { code: 'KV_SYNC_RESET_REQUIRED', status: 410, message: 'reset' };
  const reset = await syncPrefix(kv, 'p/', { cursor: 'stale-cursor' }, { trackLive: true });
  assert.equal(reset.mode, 'list');
  assert.equal(reset.reset, true);
  assert.equal(reset.changesUnavailable, undefined);
  assert.deepEqual(reset.keys, ['p/a']);
  assert.deepEqual(kv.listOptions[1], { prefix: 'p/' });

  // Revocation is never masked
  kv.changesError = { code: 'AUTH_DELEGATION_REVOKED', status: 401, message: 'delegation-revoked: cid' };
  await assert.rejects(() => syncPrefix(kv, 'p/', undefined), /delegation-revoked/);

  // 403 when listAll also refuses propagates the authorization error
  kv.changesError = { code: 'AUTH_UNAUTHORIZED', status: 403, message: 'missing sync' };
  kv.listError = { code: 'AUTH_UNAUTHORIZED', status: 403, message: 'revoked' };
  await assert.rejects(() => syncPrefix(kv, 'p/', undefined), /revoked/);

  // 501 is not retried as a transient error
  assert.equal(isTransientError({ status: 501 }), false);
  assert.equal(isTransientError({ meta: { status: 501 } }), false);
  assert.equal(isTransientError({ status: 503 }), true);
});

test('syncPrefix handles 101-page cap with reset fallback for trackLive and more flag otherwise', async () => {
  const allKeys = Array.from({ length: 101 }, (_, i) => `p/${String(i).padStart(3, '0')}`);
  let listCalls = 0;
  let changeCalls = 0;
  const kv = {
    async list({ prefix }) {
      listCalls++;
      return { ok: true, data: { keys: allKeys.filter((key) => key.startsWith(prefix)) } };
    },
    async changes({ cursor }) {
      changeCalls++;
      const idx = cursor ? Number(cursor) : 0;
      const key = allKeys[idx];
      return {
        ok: true,
        data: {
          changes: key ? [{ key, deleted: false }] : [],
          more: idx + 1 < allKeys.length,
          cursor: String(idx + 1),
        },
      };
    },
  };

  // trackLive: true hits 100-page cap with more=true -> falls back to listAll with reset=true (no dropped keys)
  const liveRes = await syncPrefix(kv, 'p/', undefined, { trackLive: true });
  assert.equal(changeCalls, 100);
  assert.equal(listCalls, 1);
  assert.equal(liveRes.mode, 'list');
  assert.equal(liveRes.reset, true);
  assert.deepEqual(liveRes.keys, allKeys);

  // trackLive: false hits 100-page cap with more=true -> returns more=true so caller drains page 101
  changeCalls = 0;
  listCalls = 0;
  const deltaRes = await syncPrefix(kv, 'p/', undefined, { trackLive: false });
  assert.equal(changeCalls, 100);
  assert.equal(listCalls, 0);
  assert.equal(deltaRes.mode, 'changes');
  assert.equal(deltaRes.more, true);
  assert.equal(deltaRes.nextCursor, '100');
  assert.equal(deltaRes.keys.length, 100);

  const tail = await syncPrefix(kv, 'p/', { cursor: deltaRes.nextCursor }, { trackLive: false });
  assert.equal(tail.mode, 'changes');
  assert.equal(tail.more, undefined);
  assert.deepEqual(tail.keys, ['p/100']);
});

test('syncPrefix falls back with reset when more=true makes no cursor progress', async () => {
  const cases = [
    {
      name: 'empty cursor on initial page (trackLive: true)',
      state: undefined,
      trackLive: true,
      pages: [{ changes: [{ key: 'p/a', deleted: false }], more: true, cursor: '' }],
      expectedChanges: 1,
    },
    {
      name: 'empty cursor on initial page (trackLive: false)',
      state: { cursor: 'c1' },
      trackLive: false,
      pages: [{ changes: [], more: true, cursor: '' }],
      expectedChanges: 1,
    },
    {
      name: 'unchanged cursor with empty changes (trackLive: true)',
      state: { cursor: 'c1', live: new Set(['p/a']) },
      trackLive: true,
      pages: [{ changes: [], more: true, cursor: 'c1' }],
      expectedChanges: 1,
    },
    {
      name: 'unchanged cursor with empty changes (trackLive: false)',
      state: { cursor: 'c1' },
      trackLive: false,
      pages: [{ changes: [], more: true, cursor: 'c1' }],
      expectedChanges: 1,
    },
    {
      name: 'unchanged cursor with non-empty changes (trackLive: false)',
      state: { cursor: 'c1' },
      trackLive: false,
      pages: [{ changes: [{ key: 'p/a', deleted: false }], more: true, cursor: 'c1' }],
      expectedChanges: 1,
    },
    {
      name: 'unchanged cursor on second page after advancing once (trackLive: true)',
      state: { cursor: 'c1', live: new Set(['p/a']) },
      trackLive: true,
      pages: [
        { changes: [{ key: 'p/b', deleted: false }], more: true, cursor: 'c2' },
        { changes: [], more: true, cursor: 'c2' },
      ],
      expectedChanges: 2,
    },
  ];

  for (const tc of cases) {
    let listCalls = 0;
    let changeCalls = 0;
    const kv = {
      async list({ prefix }) {
        listCalls++;
        assert.equal(prefix, 'p/', tc.name);
        return { ok: true, data: { keys: ['p/a', 'p/b'] } };
      },
      async changes() {
        const page = tc.pages[changeCalls++];
        return { ok: true, data: page };
      },
    };

    const res = await syncPrefix(kv, 'p/', tc.state, { trackLive: tc.trackLive });
    assert.equal(changeCalls, tc.expectedChanges, tc.name);
    assert.equal(listCalls, 1, tc.name);
    assert.equal(res.mode, 'list', tc.name);
    assert.equal(res.reset, true, tc.name);
    assert.equal(res.nextCursor, undefined, tc.name);
    assert.equal(res.changesUnavailable, undefined, tc.name);
    assert.equal(res.more, undefined, tc.name);
    assert.deepEqual(res.keys, ['p/a', 'p/b'], tc.name);
    assert.deepEqual(res.nextLive, new Set(['p/a', 'p/b']), tc.name);
  }
});

test('Watcher.sync treats both revocation codes from kv.changes() as authority refusals', async () => {
  for (const code of ['AUTH_DELEGATION_REVOKED', 'AUTH_DELEGATION_ANCESTOR_REVOKED']) {
    // Also prove isAuthorizationRefusal matches the code directly without HTTP status.
    assert.equal(isAuthorizationRefusal({ code }), true);

    const refusals = [];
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
    const peerKv = {
      async list() { throw new Error('must not fall back to list on revocation'); },
      async changes() {
        return {
          ok: false,
          error: {
            code,
            message: `${code} for cid-bob`,
            meta: { invocationProofCid: 'cid-bob' },
          },
        };
      },
    };
    const selfKv = changesMemoryKv('self', {});
    const watcher = new Watcher({
      selfKv,
      spaceId: 'tinycloud:pkh:eip155:1:0x01:agents',
      loadPeers: () => [peer],
      kvFor: async () => peerKv,
      onAuthorityRefusal: async (target, cid, error) => {
        refusals.push({ target, cid, code: error.code });
      },
      log() {},
      now: () => START,
    }, { debounceMs: 30_000, pollMs: POLL_MS, ticketSeconds: 25, wakeBudget: 12 });

    await watcher.sync(peer, 'poll');
    assert.deepEqual(refusals, [{ target: 'peer:bob', cid: 'cid-bob', code }]);
  }
});

test('syncPaused commits prefixSync cursor only after mutate succeeds', async () => {
  const counts = {};
  const selfKv = changesMemoryKv('self', counts);
  let mutateCalls = 0;
  const watcher = new Watcher({
    selfKv,
    spaceId: 'tinycloud:pkh:eip155:1:0x01:agents',
    loadPeers: () => [],
    log() {},
    now: () => START,
  }, { debounceMs: 30_000, pollMs: POLL_MS, ticketSeconds: 25, wakeBudget: 12 });
  const pauseKey = `${watcher.keys.pausedPrefix}bob/thread1.json`;
  selfKv.setRow(pauseKey, { at: new Date(START).toISOString() });
  watcher.mutate = async () => {
    mutateCalls++;
    if (mutateCalls === 1) throw new Error('disk full');
  };

  await watcher.syncPaused();
  assert.equal(watcher.prefixSync.get(`paused:${watcher.keys.pausedPrefix}`), undefined, 'cursor not committed when mutate fails');
  await watcher.syncPaused();
  assert.equal(mutateCalls, 2);
  assert.equal(watcher.prefixSync.get(`paused:${watcher.keys.pausedPrefix}`)?.cursor, '1', 'cursor committed after mutate succeeds');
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

    // 410 reset falls back to plain list({ prefix }) and clears the stale cursor
    const second = makeMsg();
    peerKv.setRow(second.key, second.message);
    peerKv.changesError = { code: 'KV_SYNC_RESET_REQUIRED', status: 410, message: 'reset' };
    await advance(POLL_MS);
    assert.ok(events.find((e) => e.event === 'delivered' && e.messageId === second.message.messageId));
    assert.equal(counts['bob list'], 1);
    assert.deepEqual(peerKv.listOptions[0], { prefix: peerKv.listOptions[0].prefix });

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
