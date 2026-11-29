// TC-4044: after the one in-cycle fresh signature, repeated timing or unattributed hook-ticket refusals back off
// (bounded, doubling), reset when a ticket is minted or the binding changes, and only a timing refusal gets a clock hint.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Watcher } from '../dist/watch.js';

const START = Date.parse('2026-11-23T12:00:00.000Z');
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

const timing = () => Object.assign(new Error('Authorization: SECRET-SIGNED-REQUEST'), { status: 401, meta: { invocationTimeRefused: true } });
const unknown = () => Object.assign(new Error('Authorization: SECRET-SIGNED-REQUEST'), { status: 401 });

const flush = async () => { for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve)); };
async function advance(ms) {
  for (let elapsed = 0; elapsed < ms; elapsed += 1000) { mock.timers.tick(1000); await flush(); }
}

/** One paired peer whose hook ticket answers from `script` (an error to refuse with, 'ready' to mint then hold open). */
function world() {
  const peer = {
    handle: 'bob', ownerDid: 'did:pkh:eip155:1:0x02', courierDid: 'did:key:zbob', spaceId: 'tinycloud:pkh:eip155:1:0x02:agents',
    theirHandleForMe: 'alice', outbound: [], status: 'paired', pairedAt: new Date(START).toISOString(),
    inbound: { delegation: 'wire', cid: 'cid-1', expiresAt: new Date(START + 30 * 86_400_000).toISOString() },
  };
  const w = { peer, script: [], attempts: [], events: [], streams: [], authorityRefusals: [] };
  const kv = {
    async list() { return { ok: true, data: { keys: [] } }; },
    async get() { return { ok: false, error: { status: 404 } }; },
    async put() { return { ok: true, data: {} }; },
  };
  w.watcher = new Watcher({
    selfKv: kv, spaceId: 'tinycloud:pkh:eip155:1:0x01:agents',
    selfHooks: { async *subscribe(_subs, { signal }) { if (!signal.aborted) await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true })); } },
    peerHooks: async (current) => ({
      async *subscribe(_subs, { signal, onReady }) {
        w.attempts.push({ cid: current.inbound.cid, at: Date.now() });
        const next = w.script.shift();
        if (next instanceof Error) throw next;
        onReady?.();
        if (typeof next === 'function') next(w.streams);
        if (!signal.aborted) await new Promise((resolve) => { w.streams.push(resolve); signal.addEventListener('abort', resolve, { once: true }); });
      },
    }),
    loadPeers: () => [w.peer],
    kvFor: async () => kv,
    checkAuthority: async () => {},
    onAuthorityRefusal: async (source) => { w.authorityRefusals.push(source); },
    wake: async () => {},
    log: (event, fields) => w.events.push({ event, at: Date.now(), ...fields }),
    now: () => Date.now(),
  }, { debounceMs: 30_000, pollMs: 60_000, ticketSeconds: 25, wakeBudget: 12 });
  w.gaps = () => w.attempts.slice(1).map((a, i) => (a.at - w.attempts[i].at) / 1000);
  w.start = async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: START });
    const stop = new AbortController();
    const running = w.watcher.run(stop.signal);
    await flush();
    w.stop = async () => {
      stop.abort();
      await flush();
      let timer;
      const stopped = await Promise.race([running.then(() => true), new Promise((resolve) => { timer = realSetTimeout(resolve, 10_000, false); })]);
      realClearTimeout(timer);
      mock.timers.reset();
      assert.ok(stopped, 'watcher did not stop');
    };
  };
  return w;
}

test('repeated timing refusals re-sign once, then back off 5 s doubling to a 5 minute cap, with a clock hint and no request data', async () => {
  const w = world();
  w.script.push(...Array.from({ length: 12 }, timing));
  await w.start();
  try {
    await advance(1_000_000);
    const gaps = w.gaps();
    assert.deepEqual(gaps.slice(0, 9), [0, 5, 10, 20, 40, 80, 160, 300, 300], `gaps in seconds: ${gaps}`);
    const refused = w.events.filter((e) => e.event === 'hook-refused');
    assert.ok(refused.length >= 8);
    for (const e of refused) {
      assert.match(e.hint, /clock is synchronized/);
      assert.doesNotMatch(e.hint, /revoke/i);
      assert.equal(e.code, 401);
    }
    assert.deepEqual(refused.slice(0, 3).map((e) => e.retryInMs), [5000, 10000, 20000]);
    assert.doesNotMatch(JSON.stringify(w.events), /SECRET-SIGNED-REQUEST/);
    assert.deepEqual(w.authorityRefusals, [], 'a timing refusal never revokes anything');
  } finally { await w.stop(); }
});

test('unattributed refusals back off the same way but carry no clock hint', async () => {
  const w = world();
  w.script.push(...Array.from({ length: 5 }, unknown));
  await w.start();
  try {
    await advance(100_000);
    assert.deepEqual(w.gaps().slice(0, 4), [0, 5, 10, 20]);
    const refused = w.events.filter((e) => e.event === 'hook-refused');
    assert.ok(refused.length >= 3);
    for (const e of refused) assert.equal('hint' in e, false);
    assert.doesNotMatch(JSON.stringify(w.events), /SECRET-SIGNED-REQUEST/);
    assert.deepEqual(w.authorityRefusals, [], 'with no proof verdict the peer is not stopped');
  } finally { await w.stop(); }
});

test('a minted ticket resets the backoff and the one fresh signature', async () => {
  const w = world();
  w.script.push(timing(), timing(), timing(), timing(), 'minted'); // fresh signature, then 5, 10, 20 s waits, then a ticket
  await w.start();
  try {
    await advance(40_000);
    assert.equal(w.attempts.length, 5);
    w.streams.splice(0).forEach((end) => end()); // the stream ends: reconnect is not a refusal
    w.script.push(timing(), timing(), timing());
    await advance(60_000);
    const gaps = w.gaps();
    // After the minted stream ended: the 5 s reconnect wait, then a fresh signature at once, then the first backoff is 5 s again.
    assert.deepEqual(gaps.slice(4, 7), [5, 0, 5], `gaps in seconds: ${gaps}`);
  } finally { await w.stop(); }
});

test('a changed binding starts over with its own fresh signature', async () => {
  const w = world();
  w.script.push(timing(), timing(), timing(), timing()); // fresh signature, then 5, 10, 20 s waits
  await w.start();
  try {
    await advance(30_000);
    assert.equal(w.attempts.length, 4);
    w.script.push(timing(), timing());
    w.peer.inbound = { ...w.peer.inbound, cid: 'cid-2' };
    w.watcher.inboundRenewed(w.peer);
    await advance(10_000);
    const renewed = w.attempts.filter((a) => a.cid === 'cid-2');
    assert.equal(renewed.length >= 2, true);
    assert.equal(renewed[1].at - renewed[0].at, 0, 'the new binding signs afresh at once');
    assert.equal(renewed[2]?.at - renewed[1].at, 5000, 'and then starts at the first backoff, not the old 40 s');
  } finally { await w.stop(); }
});
