import { setTimeout as sleep } from 'node:timers/promises';
import { main } from '../dist/mls/v2/cli.js';
import { NodeError } from '../dist/mls/v2/node.js';

let seq = 0;
const pending = new Map();
const node = Object.fromEntries(['get', 'list', 'put', 'create', 'del', 'activate', 'revokeDelegation'].map((method) => [method, (...args) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  process.send({ method, args, id });
})]));
process.on('message', async (msg) => {
  if ('id' in msg) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) p.reject(new NodeError('unavailable', msg.error));
    else p.resolve(msg.result);
    return;
  }
  const out = [], err = [];
  const deps = {
    env: { COURIER_HOME: process.env.COURIER_HOME }, now: () => msg.now,
    connectRoom: async () => ({ node }), stdout: (l) => out.push(l), stderr: (l) => err.push(l),
    fetch: async () => { throw new Error('Tests do not use the network'); },
    sleep: (ms, signal) => sleep(msg.fastLock ? 1 : ms, undefined, { signal }),
  };
  const code = await main(msg.args, { deps });
  process.send({ result: { code, out, err } });
});
process.send({ ready: true });
