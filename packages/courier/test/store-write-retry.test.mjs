// TC-4598: conditional KV writes survive a node blip. A failure whose outcome is unknown is read back before any retry,
// so a write that landed (only the reply was lost) is never written twice nor reported as a false 412 conflict.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { del, putCreate, putMatch, putOverwrite, writeRetry } from '../dist/store.js';
import { memoryKv } from './memory-kv.mjs';

const BLIP = { ok: false, error: { code: 'NODE_NOT_RESPONDING', message: 'node not responding' } };

function fast(t) {
  const saved = { ...writeRetry };
  Object.assign(writeRetry, { baseMs: 1, jitterMs: 0 });
  t.after(() => Object.assign(writeRetry, saved));
}

test('a write refused for full storage adds the account\'s numbers and storage page when the node sends them (TC-4715)', async () => {
  const text = 'TinyCloud storage is full, so this change was not saved.';
  const refusing = (code, meta) => ({ put: async () => ({ ok: false, error: { code, message: text, meta: { status: 402, ...meta } } }) });
  const account = { usedBytes: 389777359, limitBytes: 104857600, plan: 'free' };
  const totals = '\n371.7 MiB used of 100 MiB (free plan).\nFree up space or upgrade: https://account.tinycloud.xyz/storage';
  const writes = [(kv) => putCreate(kv, 'k', {}), (kv) => putMatch(kv, 'k', {}, '"1"'), (kv) => putOverwrite(kv, 'k', {})];
  for (const write of writes) {
    for (const code of ['STORAGE_QUOTA_EXCEEDED', 'STORAGE_LIMIT_REACHED']) {
      await assert.rejects(write(refusing(code, { account })), { code, message: `put k: ${text}${totals}` });
      // Without usable numbers (an older node, a proxy's own 402) nothing is added.
      for (const meta of [{}, { usedBytes: 5, limitBytes: 0 }, { account: { ...account, limitBytes: 0 } }]) {
        await assert.rejects(write(refusing(code, meta)), { code, message: `put k: ${text}` });
      }
    }
    await assert.rejects(write(refusing('KV_WRITE_FAILED', { account })), { code: 'KV_WRITE_FAILED', message: `put k: ${text}` });
  }
});

/** A KV whose next `failures` puts fail transiently; `land` makes each failed put apply first (a lost reply). */
function flaky(failures, { land = false, thrown = false } = {}) {
  const kv = memoryKv();
  const put = kv.put.bind(kv);
  const calls = { put: 0, get: 0 };
  const get = kv.get.bind(kv);
  kv.get = async (...args) => { calls.get++; return get(...args); };
  kv.put = async (key, value, options) => {
    calls.put++;
    if (failures > 0) {
      failures--;
      if (land) await put(key, value, options);
      if (thrown) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } });
      return BLIP;
    }
    return put(key, value, options);
  };
  return { kv, calls };
}

test('putCreate retries a transient failure that did not land, after reading the key back', async (t) => {
  fast(t);
  const { kv, calls } = flaky(2);
  const etag = await putCreate(kv, 'k', { a: 1 });
  assert.equal(etag, kv.rows.get('k').etag);
  assert.deepEqual(kv.rows.get('k').value, { a: 1 });
  assert.equal(calls.put, 3);
  assert.equal(calls.get, 2, 'each retry is preceded by a read-back');
});

for (const thrown of [false, true]) {
  test(`putCreate whose write landed but whose reply was lost (${thrown ? 'fetch failed' : 'NODE_NOT_RESPONDING'}) succeeds without a false conflict or a second write`, async (t) => {
    fast(t);
    const { kv, calls } = flaky(1, { land: true, thrown });
    const value = { a: 1, gone: undefined, nested: { b: [1, 2] } };
    const etag = await putCreate(kv, 'k', value);
    assert.equal(etag, kv.rows.get('k').etag);
    assert.equal(calls.put, 1, 'never written twice');
  });
}

test('putCreate after a lost reply finds someone else\'s value: a real conflict', async (t) => {
  fast(t);
  const kv = memoryKv();
  const put = kv.put.bind(kv);
  let first = true;
  kv.put = async (key, value, options) => {
    if (first) { first = false; await put(key, { other: true }, options); return BLIP; }
    return put(key, value, options);
  };
  await assert.rejects(putCreate(kv, 'k', { a: 1 }), { code: 'conflict' });
  assert.deepEqual(kv.rows.get('k').value, { other: true });
});

test('putMatch retries while the etag still matches, recognises its own landed update, and refuses a foreign one', async (t) => {
  fast(t);
  const retried = flaky(0);
  const start = await putCreate(retried.kv, 'k', { v: 1 });
  const original = retried.kv.put;
  let blips = 1;
  retried.kv.put = async (...args) => (blips-- > 0 ? BLIP : original(...args));
  assert.equal(await putMatch(retried.kv, 'k', { v: 2 }, start), retried.kv.rows.get('k').etag);
  assert.deepEqual(retried.kv.rows.get('k').value, { v: 2 });

  const landed = flaky(0);
  const etag = await putCreate(landed.kv, 'k', { v: 1 });
  const put = landed.kv.put;
  let once = true;
  landed.kv.put = async (key, value, options) => {
    if (once) { once = false; await put(key, value, options); return BLIP; }
    return put(key, value, options);
  };
  const next = await putMatch(landed.kv, 'k', { v: 2 }, etag);
  assert.equal(next, landed.kv.rows.get('k').etag, 'its own update already landed: no false 412');

  const foreign = flaky(0);
  const base = await putCreate(foreign.kv, 'k', { v: 1 });
  const fput = foreign.kv.put;
  let lost = true;
  foreign.kv.put = async (key, value, options) => {
    if (lost) { lost = false; await fput(key, { v: 'someone else' }, options); return BLIP; }
    return fput(key, value, options);
  };
  await assert.rejects(putMatch(foreign.kv, 'k', { v: 2 }, base), { code: 'conflict' });
});

test('an outage longer than the bounded retry still fails, as the transient error and never as a conflict', async (t) => {
  fast(t);
  const { kv, calls } = flaky(10);
  await assert.rejects(putCreate(kv, 'k', { a: 1 }), (error) => { assert.notEqual(error.code, 'conflict'); return true; });
  assert.equal(calls.put, writeRetry.attempts);
  assert.equal(kv.rows.has('k'), false);
});

test('{ retry: false } leaves the unknown outcome to the caller (the watcher\'s own state protocol)', async (t) => {
  fast(t);
  const { kv, calls } = flaky(1, { land: true });
  await assert.rejects(putCreate(kv, 'k', { a: 1 }, { retry: false }), { code: 'NODE_NOT_RESPONDING' });
  assert.equal(calls.put, 1);
  assert.equal(calls.get, 0, 'no read-back either');
});

test('a 412 is never retried', async (t) => {
  fast(t);
  const { kv, calls } = flaky(0);
  await putCreate(kv, 'k', { a: 1 });
  await assert.rejects(putCreate(kv, 'k', { a: 2 }), { code: 'conflict' });
  assert.equal(calls.put, 2);
});

test('putOverwrite and del retry transient failures; a delete that landed before its reply was lost is done', async (t) => {
  fast(t);
  const { kv, calls } = flaky(2);
  await putOverwrite(kv, 'k', { a: 1 });
  assert.equal(calls.put, 3);
  assert.deepEqual(kv.rows.get('k').value, { a: 1 });
  const remove = kv.delete.bind(kv);
  let lost = true;
  kv.delete = async (key) => { if (lost) { lost = false; await remove(key); return BLIP; } return { ok: false, error: { code: 'KV_NOT_FOUND', status: 404 } }; };
  await del(kv, 'k');
  assert.equal(kv.rows.has('k'), false);
  // A plain not-found (no earlier failure) is still reported.
  kv.delete = async () => ({ ok: false, error: { code: 'KV_NOT_FOUND', status: 404 } });
  await assert.rejects(del(kv, 'k'));
});
