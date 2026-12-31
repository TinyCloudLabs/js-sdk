import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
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
  const read = fs.readFileSync;
  fs.readFileSync = (path, ...args) => {
    if (path === '/proc/sys/kernel/random/boot_id') {
      if (msg.boot === null) throw Object.assign(new Error('No boot ID'), { code: 'ENOENT' });
      return msg.boot;
    }
    return read(path, ...args);
  };
  process.hrtime.bigint = () => BigInt(msg.uptime) * 1_000_000n;
  syncBuiltinESMExports();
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
