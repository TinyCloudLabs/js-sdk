// verifyWebhook() for receivers: package exports, processed-id tracking, header letter case, and the retry sleep.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { ed25519 } from '@noble/curves/ed25519.js';
import * as courier from '../dist/index.js';
import * as webhookLib from '../dist/mls/webhook.js';
import { ed25519DidKey } from '../dist/mls/agent-grant.js';

const SECRET = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
const KEY = webhookLib.parseWebhookSecret(SECRET);

function deviceSigner() {
  const seed = ed25519.utils.randomSecretKey();
  const id = ed25519DidKey(ed25519.getPublicKey(seed));
  const secret = JSON.stringify({ v: 1, kind: 'device', id, seed: Buffer.from(seed).toString('base64url'), packages: [] });
  return webhookLib.deviceSigner(JSON.stringify({ v: 3, device: { id, secret, packages: [] } }));
}

/** One delivery as the watcher sends it: deliverWebhook with a fetch that records the request. */
async function sentDelivery(target, event, now = Date.now()) {
  const sent = [];
  const deps = {
    fetch: async (url, init) => { sent.push(init); return new Response(null, { status: 204 }); },
    now: () => now, sleep: async () => {}, log: () => {},
  };
  assert.equal(await webhookLib.deliverWebhook(target, event, deps), true);
  assert.equal(sent.length, 1);
  return { headers: sent[0].headers, body: sent[0].body };
}

test('verifyWebhook is exported from the package entry points and checks what the watcher sends', async () => {
  const self = await import('@tinycloud/courier');
  const mls = await import('@tinycloud/courier/mls');
  for (const mod of [courier, self, mls]) {
    assert.equal(typeof mod.verifyWebhook, 'function');
    assert.equal(typeof mod.WebhookIdStore, 'function');
    assert.equal(mod.WEBHOOK_TOLERANCE_SECONDS, 300);
  }
  const browser = await import('../dist/browser.js');
  assert.equal('verifyWebhook' in browser, false, 'the browser entry stays free of node:crypto');

  const signer = deviceSigner();
  const event = { type: 'wake', reason: 'mention', content: 'untrusted', post: { id: 'p1', room: 'r1' } };
  const signed = await sentDelivery({ url: 'https://hooks.test/c', secret: KEY, signer }, event);
  assert.deepEqual(self.verifyWebhook(signed.headers, signed.body, { secret: SECRET, signerDid: signer.did, seen: new Set() }), event);

  // Without a shared secret the device signature alone is sent, and it verifies.
  const unsigned = await sentDelivery({ url: 'https://hooks.test/c', signer }, event);
  assert.match(unsigned.headers['webhook-signature'], /^v1a,[^ ]+$/);
  assert.deepEqual(courier.verifyWebhook(unsigned.headers, unsigned.body, { signerDid: signer.did, seen: new Set() }), event);
});

test('verifyWebhook refuses a second identical delivery by default', async () => {
  const signed = await sentDelivery({ url: 'https://hooks.test/c', secret: KEY, signer: deviceSigner() }, { type: 'ready' });
  assert.deepEqual(courier.verifyWebhook(signed.headers, signed.body, { secret: SECRET }), { type: 'ready' });
  assert.throws(() => courier.verifyWebhook(signed.headers, signed.body, { secret: SECRET }), /webhook-id already processed/);
  // A caller's own store is used instead of the default one; seen: false skips the check.
  assert.ok(courier.verifyWebhook(signed.headers, signed.body, { secret: SECRET, seen: new Set() }));
  assert.ok(courier.verifyWebhook(signed.headers, signed.body, { secret: SECRET, seen: false }));
  // A refused delivery is not recorded.
  const other = await sentDelivery({ url: 'https://hooks.test/c', secret: KEY, signer: deviceSigner() }, { type: 'ready' });
  assert.throws(() => courier.verifyWebhook(other.headers, other.body.replace('ready', 'busy'), { secret: SECRET }), /bad v1/);
  assert.ok(courier.verifyWebhook(other.headers, other.body, { secret: SECRET }));
});

test('WebhookIdStore forgets an ended id that comes after one with a later window', () => {
  const store = new courier.WebhookIdStore();
  store.add('ahead', 5_000);
  store.add('ended', 1_000);
  store.add('current', 2_000);
  store.prune(1_500);
  assert.equal(store.size, 2);
  assert.equal(store.has('ended', 1_500), false);
  assert.equal(store.has('ahead', 1_500), true);
  assert.equal(store.has('current', 1_500), true);
});

test('WebhookIdStore forgets ids after their window and keeps at most maxEntries', () => {
  const store = new courier.WebhookIdStore(3);
  for (const id of ['a', 'b', 'c', 'd', 'e']) store.add(id, 1_000);
  assert.equal(store.size, 3);
  assert.equal(store.has('a', 900), false);
  assert.equal(store.has('b', 900), false);
  assert.equal(store.has('e', 900), true);

  const timed = new courier.WebhookIdStore();
  timed.add('old', 1_000);
  timed.add('new', 2_000);
  assert.equal(timed.has('old', 1_000), true);
  assert.equal(timed.has('old', 1_001), false);
  assert.equal(timed.size, 1);
  assert.equal(timed.has('new', 1_500), true);
  timed.prune(2_001);
  assert.equal(timed.size, 0);
  assert.throws(() => new courier.WebhookIdStore(0), RangeError);

  // verifyWebhook keeps an id until a delivery carrying it could no longer pass the timestamp check.
  const now = 1_800_000_000;
  const headers = webhookLib.webhookHeaders({ secret: KEY, signer: deviceSigner() }, 'msg_window', now, '{}');
  const seen = new courier.WebhookIdStore();
  courier.verifyWebhook(headers, '{}', { secret: SECRET, now, seen });
  assert.equal(seen.has('msg_window', now + 300), true);
  assert.equal(seen.has('msg_window', now + 301), false);
});

test('the default processed-id store stays bounded', () => {
  const now = Math.floor(Date.now() / 1000);
  const signer = { did: 'did:key:unused', sign: () => new Uint8Array(64) };
  const deliver = (id) => courier.verifyWebhook(webhookLib.webhookHeaders({ secret: KEY, signer }, id, now, '{}'), '{}', { secret: KEY, now });
  const first = webhookLib.newWebhookId();
  deliver(first);
  assert.throws(() => deliver(first), /already processed/);
  for (let i = 0; i < courier.WEBHOOK_ID_STORE_MAX; i++) deliver(webhookLib.newWebhookId());
  // The oldest id made room for newer ones.
  assert.ok(deliver(first));
});

test('verifyWebhook reads header names in any letter case, from plain objects and Headers', async () => {
  const signer = deviceSigner();
  const signed = await sentDelivery({ url: 'https://hooks.test/c', secret: KEY, signer }, { type: 'ready' });
  const h = signed.headers;
  const variants = [
    { 'Webhook-Id': h['webhook-id'], 'Webhook-Timestamp': h['webhook-timestamp'], 'Webhook-Signature': h['webhook-signature'], 'Webhook-Signer': h['webhook-signer'] },
    { 'WEBHOOK-ID': h['webhook-id'], 'WEBHOOK-TIMESTAMP': h['webhook-timestamp'], 'WEBHOOK-SIGNATURE': h['webhook-signature'], 'WEBHOOK-SIGNER': h['webhook-signer'] },
    { 'webhook-id': [h['webhook-id']], 'webhook-timestamp': [h['webhook-timestamp']], 'webhook-signature': [h['webhook-signature']], 'webhook-signer': [h['webhook-signer']] },
    new Headers({ 'Webhook-ID': h['webhook-id'], 'webhook-TIMESTAMP': h['webhook-timestamp'], 'Webhook-Signature': h['webhook-signature'], 'WEBHOOK-SIGNER': h['webhook-signer'] }),
    { get: (name) => new Headers(h).get(name) },
  ];
  for (const headers of variants) {
    assert.deepEqual(courier.verifyWebhook(headers, signed.body, { secret: SECRET, signerDid: signer.did, seen: false }), { type: 'ready' });
  }
  assert.throws(() => courier.verifyWebhook({ 'Webhook-Id': h['webhook-id'] }, signed.body, { secret: SECRET, seen: false }), /missing webhook headers/);
});

test('the retry sleep removes its abort listener and returns at once on an aborted signal', async () => {
  const controller = new AbortController();
  for (let i = 0; i < 50; i++) await webhookLib.sleepUntilAborted(0, controller.signal);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);

  const pending = webhookLib.sleepUntilAborted(60_000, controller.signal);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 1);
  controller.abort();
  await pending;
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);

  const started = Date.now();
  await webhookLib.sleepUntilAborted(60_000, controller.signal);
  assert.ok(Date.now() - started < 1_000);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);

  // A queue retrying many times through it leaves no listener behind either.
  const live = new AbortController();
  let calls = 0;
  const queue = new webhookLib.WebhookQueue({ url: 'https://hooks.test/c', signer: deviceSigner() }, {
    fetch: async () => { calls++; return new Response(null, { status: 503 }); },
    now: () => Date.now(), log: () => {}, baseDelayMs: 0, maxAttempts: 5,
    sleep: (ms) => webhookLib.sleepUntilAborted(ms, live.signal),
  });
  for (let i = 0; i < 10; i++) queue.push({ type: 'ready' });
  await queue.drain();
  assert.equal(calls, 50);
  assert.equal(getEventListeners(live.signal, 'abort').length, 0);
});
