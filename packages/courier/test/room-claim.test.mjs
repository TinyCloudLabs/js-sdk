import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../dist/mls/v2/cli.js';
import { joinRooms, memoryNode, wallet } from './support-v2.mjs';
import { person } from './support/rooms.mjs';

const worker = fileURLToPath(new URL('./room-claim-child.mjs', import.meta.url));
const minute = 60_000;
const hour = 60 * minute;
const boot = 'AAAAAAAA-0000-0000-0000-000000000001';
const nextBoot = 'AAAAAAAA-0000-0000-0000-000000000002';
const token = (result) => {
  assert.equal(result.code, 0, result.err.join('\n'));
  return JSON.parse(result.out[0]).token;
};
const reply = (runner, id, claim, text = 'Answer') => runner.run(['reply', id, '--claim', claim, '--text', text]);

function rendezvous() {
  let open, ready = 0;
  const gate = new Promise((resolve) => { open = resolve; });
  return () => { if (++ready === 2) open(); return gate; };
}

async function fixture(t, authorNow) {
  const home = mkdtempSync(join(tmpdir(), 'room-claim-'));
  const node = memoryNode(), children = new Set();
  let owner;
  t.after(async () => {
    for (const { child } of children) child.kill();
    await Promise.all([...children].map(({ exit }) => exit));
    await owner?.rooms.close();
    rmSync(home, { recursive: true, force: true });
  });
  owner = await person(node, { owner: wallet(), name: 'Observer', now: authorNow });
  const room = await owner.rooms.createRoom('Team');
  const invite = await owner.rooms.invite(room);
  const err = [];
  const code = await main(['join', invite.url, '--consent'], { deps: {
    env: { COURIER_HOME: home }, inviteAccess: node.access, connectRoom: async () => ({ node }),
    stdout: () => {}, stderr: (l) => err.push(l), fetch: async () => { throw new Error('Tests do not use the network'); },
  } });
  assert.equal(code, 0, err.join('\n'));
  await owner.rooms.refresh();
  const since = Date.now();
  const x = {
    now: since, wallOffset: 0, initialUptime: 10 * minute, boot, home, node, owner, room, dir: join(home, 'profiles', 'default'),
    get: (key) => node.get(key),
    create: (key, value, auth) => node.create(key, value, auth),
    ask: async (text = 'Please answer') => (await owner.rooms.send(room, text)).id,
    answers: async (id) => {
      await owner.rooms.refresh();
      return owner.rooms.snapshot().messages.filter((p) => p.replyTo === id).map((p) => p.text);
    },
    worker() {
      let active;
      async function command(args, { fastLock = false, start } = {}) {
        // A real CLI invocation has a fresh MLS runtime, including its in-process replay floor.
        if (active) { if (active.child.connected) active.child.disconnect(); await active.exit; }
        const child = fork(worker, { execArgv: [], env: { HOME: home, COURIER_HOME: home }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
        const exit = once(child, 'exit');
        const process = active = { child, exit };
        children.add(process);
        void exit.then(() => children.delete(process));
        let receive;
        const ready = new Promise((resolve) => { receive = resolve; });
        child.on('message', async (msg) => {
          if (msg.ready || msg.result) { receive(msg.result); return; }
          const { method, args, id } = msg;
          let response;
          try { response = { result: await (method === 'create' || method === 'get' ? x[method](...args) : node[method](...args)) }; }
          catch (error) { response = { error: error.message }; }
          if (child.connected) child.send({ ...response, id }, () => {});
        });
        await ready;
        if (start) await start();
        return new Promise((resolve, reject) => {
          const onExit = () => reject(new Error('Courier process exited'));
          child.once('exit', onExit);
          receive = (result) => { child.off('exit', onExit); resolve(result); };
          child.send({ args, now: x.now + x.wallOffset, uptime: x.initialUptime + x.now - since, boot: x.boot, fastLock });
        });
      }
      return {
        async run(args, answer, opts) {
          const result = await command(args, opts);
          if (!answer || result.code !== 0) return result;
          return command(['reply', args[1], '--claim', token(result), '--text', answer]);
        },
        async kill() { active.child.kill('SIGKILL'); assert.deepEqual(await active.exit, [null, 'SIGKILL']); },
      };
    },
  };
  return x;
}

test('two processes racing for each of ten fresh and ten expired claims produce one answer per post', { timeout: 90000 }, async (t) => {
  const x = await fixture(t);
  const [a, b] = await Promise.all([x.worker(), x.worker()]);
  for (const expired of [false, true]) {
    for (let i = 0; i < 10; i++) {
      const id = await x.ask();
      if (expired) {
        token(await a.run(['claim', id, '--minutes', '1']));
        x.now += minute + 1;
      }
      const start = rendezvous();
      const results = await Promise.all([a.run(['claim', id], 'first', { start }), b.run(['claim', id], 'second', { start })]);
      const codes = results.map((r) => r.code).sort();
      assert.equal(codes[0], 0, results.map((r) => r.err.join('\n')).join('\n'));
      assert.ok(codes[1] === 4 || codes[1] === 5, results.map((r) => r.err.join('\n')).join('\n'));
      assert.equal((await x.answers(id)).length, 1);
    }
  }
});

test('impossible claim entries cannot block a post', { skip: process.platform !== 'linux' }, async (t) => {
  const x = await fixture(t), id = await x.ask(), a = x.worker();
  const file = join(x.dir, 'room-claims.json'), key = `${x.room}/${id}`;
  token(await a.run(['claim', id]));
  const valid = JSON.parse(readFileSync(file, 'utf8'))[key];
  for (const [label, fields] of [
    ['non-date integer', { expiresAt: Number.MAX_SAFE_INTEGER }],
    ['empty token in 2223', { token: '', expiresAt: Date.UTC(2223, 0) }],
    ['wall end more than an hour away', { expiresAt: x.now + hour + minute }],
    ['uptime end more than an hour away', { endsAtUptime: 10 * minute + hour + minute }],
  ]) {
    await t.test(label, async () => {
      writeFileSync(file, JSON.stringify({ [key]: { ...valid, ...fields } }));
      assert.equal((await a.run(['claim', id])).code, 0);
    });
  }
});

test('lease expiry follows boot uptime, not wall-clock jumps', { skip: process.platform !== 'linux' }, async (t) => {
  const x = await fixture(t), id = await x.ask(), a = x.worker();
  token(await a.run(['claim', id, '--minutes', '1']));
  x.wallOffset = hour;
  const held = await a.run(['claim', id]);
  assert.equal(held.code, 4);
  assert.match(held.err[0], new RegExp(new Date(x.now + hour + minute).toISOString()));
  x.wallOffset = -hour;
  x.now += minute + 1;
  assert.equal((await a.run(['claim', id])).code, 0);
});

for (const missing of [false, true]) {
  test(`on a known boot a lease with ${missing ? 'no saved boot ID' : 'an older boot ID'} is over`, { skip: process.platform !== 'linux' }, async (t) => {
    const x = await fixture(t), id = await x.ask(), a = x.worker();
    token(await a.run(['claim', id]));
    if (missing) {
      const file = join(x.dir, 'room-claims.json'), data = JSON.parse(readFileSync(file, 'utf8'));
      delete data[`${x.room}/${id}`].boot;
      writeFileSync(file, JSON.stringify(data));
    } else x.boot = nextBoot;
    assert.equal((await a.run(['claim', id])).code, 0);
  });
}

test('without a boot ID, claims fall back to wall-clock expiry', { skip: process.platform !== 'linux' }, async (t) => {
  const x = await fixture(t), id = await x.ask(), a = x.worker();
  x.boot = null;
  token(await a.run(['claim', id, '--minutes', '1']));
  x.wallOffset = minute + 1;
  assert.equal((await a.run(['claim', id])).code, 0);
});

test('SIGKILL after claiming, expiry takeover and clock rollback never revive the old token', async (t) => {
  const x = await fixture(t), id = await x.ask();
  const a = await x.worker(), b = await x.worker();
  const before = x.now, old = token(await a.run(['claim', id, '--minutes', '1']));
  await a.kill();
  const held = await b.run(['claim', id]);
  assert.equal(held.code, 4);
  assert.match(held.err[0], /until \d{4}-\d\d-/);
  x.now += minute + 1;
  const fresh = token(await b.run(['claim', id]));
  x.wallOffset = before - x.now - 1;
  assert.equal((await reply(b, id, old, 'Stale answer')).code, 4);
  assert.equal((await reply(b, id, fresh)).code, 0);
  assert.deepEqual(await x.answers(id), ['Answer']);
});

test('SIGKILL after the node stores a reply, before acknowledging it, still counts as answered', async (t) => {
  const x = await fixture(t), id = await x.ask();
  const a = await x.worker(), b = await x.worker();
  const held = token(await a.run(['claim', id, '--minutes', '1']));
  let published;
  const ready = new Promise((resolve) => { published = resolve; });
  x.create = async (...args) => {
    const result = await x.node.create(...args);
    if (!args[0].includes('/msg/')) return result;
    published();
    return new Promise(() => {});
  };
  const lost = assert.rejects(reply(a, id, held, 'Published'));
  await ready;
  await a.kill();
  await lost;
  x.boot = nextBoot;
  x.wallOffset = -hour;
  assert.equal((await b.run(['claim', id])).code, 5);
  assert.deepEqual(await x.answers(id), ['Published']);
});

for (const oldWins of [true, false]) {
  test(`SIGKILL during sending, ${oldWins ? 'old' : 'new'} request wins the same row`, async (t) => {
    const x = await fixture(t), id = await x.ask();
    const a = await x.worker(), b = await x.worker();
    const held = token(await a.run(['claim', id, '--minutes', '1']));
    let arrived;
    const ready = new Promise((resolve) => { arrived = resolve; });
    x.create = (...args) => args[0].includes('/msg/') ? new Promise((resolve) => arrived({ args, resolve })) : x.node.create(...args);
    const lost = assert.rejects(reply(a, id, held, 'Old answer'));
    const old = await ready;
    x.now += minute + 1;
    const busy = await b.run(['claim', id], undefined, { fastLock: true });
    assert.match(busy.err.join('\n'), /profile-busy/);
    await a.kill();
    await lost;
    const fresh = token(await b.run(['claim', id]));
    let attempts = 0;
    x.create = async (...args) => {
      if (!args[0].includes('/msg/')) return x.node.create(...args);
      attempts++;
      assert.equal(args[0], old.args[0], 'the retry must compete for the original row');
      if (oldWins) old.resolve(await x.node.create(...old.args));
      const result = await x.node.create(...args);
      if (!oldWins) old.resolve(await x.node.create(...old.args));
      return result;
    };
    assert.equal((await reply(b, id, fresh, 'New answer')).code, oldWins ? 5 : 0);
    assert.equal(attempts, 1);
    assert.deepEqual(await x.answers(id), [oldWins ? 'Old answer' : 'New answer']);
  });
}

test('a re-sealed reply interrupted in the new epoch still counts the first published packet', async (t) => {
  const x = await fixture(t), id = await x.ask();
  const a = await x.worker(), b = await x.worker();
  const held = token(await a.run(['claim', id, '--minutes', '1']));
  const entrant = await person(x.node, { name: 'New member' });
  t.after(() => entrant.rooms.close());
  let resealed, first;
  const ready = new Promise((resolve) => { resealed = resolve; });
  x.create = async (...args) => {
    if (!args[0].includes('/msg/')) return x.node.create(...args);
    if (first) { resealed(args[0]); return new Promise(() => {}); }
    first = args[0];
    const result = await x.node.create(...args);
    await joinRooms(x.node, entrant.rooms, (await x.owner.rooms.invite(x.room)).url);
    return result;
  };
  const lost = assert.rejects(reply(a, id, held, 'Published'));
  const second = await ready;
  assert.notEqual(first.split('/').at(-2), second.split('/').at(-2));
  await a.kill();
  await lost;
  x.now += minute + 1;
  assert.equal((await b.run(['claim', id])).code, 5);
  assert.deepEqual(await x.answers(id), ['Published']);
});

async function interruptedInOldEpoch(t) {
  const x = await fixture(t), id = await x.ask();
  const a = await x.worker(), b = await x.worker();
  const held = token(await a.run(['claim', id, '--minutes', '1']));
  let arrived;
  const ready = new Promise((resolve) => { arrived = resolve; });
  x.create = (...args) => args[0].includes('/msg/') ? new Promise(() => arrived(args)) : x.node.create(...args);
  const lost = assert.rejects(reply(a, id, held));
  const old = await ready;
  await a.kill();
  await lost;
  const entrant = await person(x.node, { name: 'New member' });
  t.after(() => entrant.rooms.close());
  await joinRooms(x.node, entrant.rooms, (await x.owner.rooms.invite(x.room)).url);
  await x.owner.rooms.refresh();
  return { x, b, id, old };
}

test('old-epoch send grace survives wall-clock jumps', { skip: process.platform !== 'linux' }, async (t) => {
  const { x, b, id, old } = await interruptedInOldEpoch(t);
  const started = x.now;
  x.now += minute + 1;
  x.wallOffset = hour;
  const wait = await b.run(['claim', id]);
  assert.match(wait.err.join('\n'), /claim-unknown.*Try again after/);
  assert.ok(wait.err[0].includes(new Date(started + hour + 2 * minute).toISOString()));
  x.wallOffset = -hour;
  x.now += minute;
  const fresh = token(await b.run(['claim', id]));
  x.create = (...args) => {
    if (args[0].includes('/msg/')) assert.notEqual(args[0].split('/').at(-2), old[0].split('/').at(-2));
    return x.node.create(...args);
  };
  assert.equal((await reply(b, id, fresh)).code, 0);
  assert.deepEqual(await x.answers(id), ['Answer']);
});

test('a fresh boot keeps an empty old-epoch send blocked until two minutes of uptime', { skip: process.platform !== 'linux', timeout: 30000 }, async (t) => {
  const { x, b, id } = await interruptedInOldEpoch(t);
  x.boot = nextBoot;
  x.initialUptime = 0;
  x.wallOffset = hour;
  x.now += 2 * minute - 1;
  const wait = await b.run(['claim', id]);
  assert.equal(wait.code, 1, 'an old-epoch send must still block just before two minutes');
  assert.match(wait.err.join('\n'), /claim-unknown.*Try again after/);
  assert.ok(wait.err[0].includes(new Date(x.now + hour + 1).toISOString()));
  x.wallOffset = -hour;
  x.now++;
  x.create = (...args) => x.node.create(...args);
  assert.equal((await reply(b, id, token(await b.run(['claim', id])))).code, 0);
  assert.deepEqual(await x.answers(id), ['Answer']);
});

test('a stored old-epoch answer is recognized during fresh-boot grace', { skip: process.platform !== 'linux', timeout: 30000 }, async (t) => {
  const { x, b, id, old } = await interruptedInOldEpoch(t);
  x.boot = nextBoot;
  x.initialUptime = 0;
  x.now += minute;
  assert.equal(await x.node.create(...old), 'created');
  assert.equal((await b.run(['claim', id])).code, 5);
});

test('an unconfirmed send blocks while its row is unreadable, then can be retried', async (t) => {
  const x = await fixture(t), id = await x.ask(), a = await x.worker();
  const lease = token(await a.run(['claim', id, '--minutes', '1']));
  let row;
  x.create = (...args) => {
    if (!args[0].includes('/msg/')) return x.node.create(...args);
    row = args[0]; throw new Error('test transport unavailable');
  };
  assert.equal((await reply(a, id, lease)).code, 1);
  assert.ok(row);
  x.now += minute + 1;
  x.get = (key) => { if (key === row) throw new Error('test transport unavailable'); return x.node.get(key); };
  assert.match((await a.run(['claim', id])).err.join('\n'), /claim-unknown/);
  x.get = (key) => x.node.get(key);
  x.create = (...args) => x.node.create(...args);
  assert.equal((await a.run(['send', x.room, '--text', 'Unrelated post'])).code, 0);
  assert.ok(x.node.store.has(row), 'the unrelated post occupied the pending row');
  assert.equal((await reply(a, id, token(await a.run(['claim', id])))).code, 0);
  assert.deepEqual(await x.answers(id), ['Answer']);
});

test('unclaim and damaged lease files recover; plain replies honor live claims and permit deliberate follow-up', async (t) => {
  const x = await fixture(t), id = await x.ask(), a = await x.worker(), b = await x.worker();
  const file = join(x.dir, 'room-claims.json');
  const held = token(await a.run(['claim', id]));
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal((await b.run(['reply', id, '--text', 'Blocked'])).code, 4);
  assert.equal((await b.run(['unclaim', id, '--claim', 'other'])).code, 1);
  assert.equal((await a.run(['unclaim', id, '--claim', held])).code, 0);
  assert.equal((await a.run(['claim', id, '--minutes', '61'])).code, 2);
  assert.equal(Date.parse(JSON.parse((await a.run(['claim', id, '--minutes', '60'])).out[0]).expiresAt) - x.now, 60 * minute);
  writeFileSync(file, '{');
  chmodSync(file, 0o644);
  const start = rendezvous();
  const results = await Promise.all([a.run(['claim', id], undefined, { start }), b.run(['claim', id], undefined, { start })]);
  assert.deepEqual(results.map(r => r.code).sort(), [0, 4]);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /Please answer/);
  assert.equal((await a.run(['unclaim', id, '--claim', token(results.find(r => r.code === 0))])).code, 0);
  assert.equal((await a.run(['reply', id, '--text', 'Manual'])).code, 0);
  assert.equal((await b.run(['claim', id])).code, 5);
  // An older Courier's ordinary reply left a room replyTo but no delivery journal.
  const path = join(x.dir, 'rooms.json'), vault = JSON.parse(readFileSync(path, 'utf8'));
  delete vault.replies;
  writeFileSync(path, JSON.stringify(vault));
  assert.equal((await a.run(['claim', id])).code, 5);
  assert.equal((await a.run(['reply', id, '--text', 'Deliberate follow-up'])).code, 0);
  assert.deepEqual(await x.answers(id), ['Manual', 'Deliberate follow-up']);
});

test('read --after pages in arrival order, including late arrivals on both sides of a page break', async (t) => {
  const base = Date.now() - minute;
  let at = base;
  const x = await fixture(t, () => at), a = x.worker();
  const send = async (second) => { at = base + second * 1000; return x.ask(`post at ${second}`); };
  const read = async (...args) => {
    const r = await a.run(['read', x.room, ...args]);
    return { ...r, ids: r.out.map(line => JSON.parse(line).id) };
  };
  const anchor = await send(32);
  assert.deepEqual((await read('--limit', '1')).ids, [anchor]);
  const lateFirst = await send(21), middle = await send(40), queued = await send(50);
  const first = await read('--after', anchor, '--limit', '2');
  assert.equal(first.code, 0);
  assert.deepEqual(first.ids, [lateFirst, middle]);
  assert.match(first.err.join('\n'), /More messages/);

  const lateSecond = await send(20);
  const second = await read('--after', middle, '--limit', '2');
  assert.equal(second.code, 0);
  assert.deepEqual(second.ids, [queued, lateSecond]);
  assert.deepEqual(second.err, []);
  assert.deepEqual((await read('--after', lateSecond)).ids, []);
  assert.deepEqual((await read('--limit', '2')).ids, [middle, queued], 'plain read still sorts by sender time');

  const path = join(x.dir, 'rooms.json'), vault = JSON.parse(readFileSync(path, 'utf8'));
  const anchorPost = vault.messages.find(p => p.id === anchor);
  vault.messages = [anchorPost, ...Array.from({ length: 4_999 }, (_, i) => ({ ...anchorPost, id: `ms_fixture_${i}` }))];
  writeFileSync(path, JSON.stringify(vault));
  const retained = await send(51); // The next actual arrival evicts the anchor.
  for (const missing of [anchor, 'not-in-this-room']) {
    const page = await read('--after', missing);
    assert.equal(page.code, 1);
    assert.match(page.err[0], /^error\[no-post\]/);
    assert.deepEqual(page.ids, []);
  }
  assert.deepEqual((await read('--after', 'ms_fixture_4998')).ids, [retained]);
});
