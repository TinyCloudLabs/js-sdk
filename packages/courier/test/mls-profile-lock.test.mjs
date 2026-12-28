import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { lockProfile } from '../dist/mls/agent-vault.js';

const moduleUrl = new URL('../dist/mls/agent-vault.js', import.meta.url).href;
const imports = `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { lockProfile } from ${JSON.stringify(moduleUrl)};
const [dir, pid] = process.argv.slice(1);
const lock = dir + '/lock';`;
const args = (body, dir, pid = '') => ['--input-type=module', '-e', `${imports}\n${body}`, dir, String(pid)];
const run = (body, dir) => spawnSync(process.execPath, args(body, dir), { encoding: 'utf8', timeout: 5000 });

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mls-lock-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, file: join(dir, 'lock') };
}
function deadHolder(dir) {
  const child = run('lockProfile(dir);', dir);
  assert.equal(child.status, 0, child.stderr);
  return child.pid;
}

test('a stale breaker never moves a live replacement lock', { timeout: 5000 }, async (t) => {
  const { dir, file } = fixture(t);
  const pid = deadHolder(dir);
  const b = spawn(process.execPath, args(`
    const kill = process.kill;
    let paused = false;
    process.kill = (p, sig) => {
      try { return kill(p, sig); }
      catch (error) {
        if (!paused && p === Number(pid) && sig === 0 && error.code === 'ESRCH') {
          paused = true; fs.writeSync(1, 'observed\\n'); fs.readSync(0, Buffer.alloc(1));
        }
        throw error;
      }
    };
    const rename = fs.renameSync;
    fs.renameSync = (src, dest) => {
      const result = rename(src, dest);
      if (src === lock) { fs.writeSync(1, 'moved\\n'); fs.readSync(0, Buffer.alloc(1)); }
      return result;
    };
    syncBuiltinESMExports();
    try { lockProfile(dir).release(); fs.writeSync(1, 'acquired\\n'); }
    catch (error) { fs.writeSync(1, error.code + '\\n'); }
  `, dir, pid), { stdio: ['pipe', 'pipe', 'inherit'] });
  const exit = once(b, 'exit');
  const lines = createInterface({ input: b.stdout })[Symbol.asyncIterator]();
  t.after(async () => { b.kill(); await exit; });
  assert.equal((await lines.next()).value, 'observed');
  const a = lockProfile(dir);
  t.after(() => a.release());
  const live = readFileSync(file, 'utf8');
  b.stdin.write('x');
  const verdict = (await lines.next()).value;
  if (verdict === 'moved') {
    const c = run('lockProfile(dir);', dir);
    b.stdin.end('x');
    await exit;
    assert.notEqual(c.status, 0, 'a third process acquired the live holder’s lock');
  }
  assert.equal(verdict, 'profile-busy');
  assert.equal(readFileSync(file, 'utf8'), live);
});

test('a breaker killed while removing a dead holder leaves no permanent lock', (t) => {
  const { dir } = fixture(t);
  deadHolder(dir);
  const killed = run(`
    const rm = fs.rmSync, rename = fs.renameSync;
    fs.rmSync = (path, ...args) => {
      if (path === lock) process.kill(process.pid, 'SIGKILL');
      return rm(path, ...args);
    };
    fs.renameSync = (src, dest) => {
      if (src === lock) process.kill(process.pid, 'SIGKILL');
      return rename(src, dest);
    };
    syncBuiltinESMExports();
    lockProfile(dir);
  `, dir);
  assert.equal(killed.signal, 'SIGKILL', killed.stderr);
  lockProfile(dir).release();
});

test('a PID now used by a different live process is not reclaimed', (t) => {
  const { dir, file } = fixture(t);
  const live = `${process.pid} ${'a'.repeat(32)}\n`;
  writeFileSync(file, live, { mode: 0o600 });
  const result = run(`
    try { lockProfile(dir).release(); }
    catch (error) { fs.writeSync(1, error.code + '\\n'); }
  `, dir);
  assert.equal(result.stdout, 'profile-busy\n');
  assert.equal(readFileSync(file, 'utf8'), live);
});
