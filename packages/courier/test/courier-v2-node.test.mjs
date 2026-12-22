import assert from 'node:assert/strict';
import test from 'node:test';
import { kvRoomNode } from '../dist/mls/v2/node.js';
import { legacyVaultMessage, OLD_LINK_MESSAGE } from '../dist/mls/v2/index.js';

function fakeKv({ dropAck = false } = {}) {
  const m = new Map();
  return {
    m,
    async get(key) { return m.has(key) ? { ok: true, data: { data: m.get(key) } } : { ok: false, error: { code: 'KV_NOT_FOUND' } }; },
    async put(key, value, o = {}) {
      if (o.ifNoneMatch === '*' && m.has(key)) return { ok: false, error: { code: 'KV_PRECONDITION_FAILED', meta: { status: 412 } } };
      m.set(key, value);
      if (dropAck) throw new Error('timeout');
      return { ok: true, data: {} };
    },
    async delete(key) { return m.delete(key) ? { ok: true, data: {} } : { ok: false, error: { code: 'KV_NOT_FOUND' } }; },
    async list(o) {
      const keys = [...m.keys()].filter((k) => k.startsWith(o.prefix)).sort();
      const start = o.cursor ? Number(o.cursor) : 0;
      const page = keys.slice(start, start + 2);
      return { ok: true, data: { keys: page, truncated: start + 2 < keys.length, nextCursor: String(start + 2) } };
    },
  };
}

test('create-once maps 412 to exists and treats a lost ack with our bytes as created', async () => {
  const kv = fakeKv();
  const node = kvRoomNode(kv, { revokeDelegation: async () => {} });
  assert.equal(await node.create('a', '1', { root: 'x' }), 'created');
  assert.equal(await node.create('a', '2', { root: 'x' }), 'exists');
  const lossy = kvRoomNode(fakeKv({ dropAck: true }), { revokeDelegation: async () => {} });
  assert.equal(await lossy.create('b', '1', { root: 'x' }), 'created');
});

test('listing follows cursors to the end', async () => {
  const kv = fakeKv();
  for (const k of ['p/1', 'p/2', 'p/3', 'p/4', 'p/5', 'q/1']) kv.m.set(k, 'v');
  const node = kvRoomNode(kv, { revokeDelegation: async () => {} });
  assert.deepEqual(await node.list('p/'), ['p/1', 'p/2', 'p/3', 'p/4', 'p/5']);
  assert.equal(await node.get('missing'), undefined);
});

test('earlier versions get one-line recovery messages', () => {
  assert.match(legacyVaultMessage({ v: 4 }, 'work'), /^This Courier profile is from an older Courier version\. Run `courier connect --profile work --reset`/);
  assert.equal(legacyVaultMessage({ v: 5 }), undefined);
  assert.ok(!OLD_LINK_MESSAGE.includes('\n'));
});
