import { fork } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const kit = fileURLToPath(new URL('.', import.meta.url));
const read = path => readFile(path, 'utf8').catch(error => { if (!['ENOENT', 'ESRCH'].includes(error.code)) throw error; });
async function live(pid) {
  if (!/^[1-9]\d*$/.test(pid ?? '')) return false;
  return ![undefined, 'Z', 'X'].includes((await read(`/proc/${pid}/stat`))?.split(') ').at(-1)[0]);
}
async function runFolder(published) {
  const namespace = (await stat('/proc/self/ns/pid', { bigint: true })).ino;
  const dir = join(await realpath(tmpdir()), `tinycloud-preview-${process.getuid()}-${namespace}`);
  if (dir === published || dir.startsWith(published.endsWith('/') ? published : `${published}/`) || published.startsWith(`${dir}/`)) {
    throw new Error('Temporary storage leads into the publish folder; set TMPDIR outside it');
  }
  await mkdir(dir, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  const info = await lstat(dir);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) throw new Error(`Not a private temp folder: ${dir}`);
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const owner = /^run-([1-9]\d*)-[A-Za-z0-9]{6}$/.exec(entry.name)?.[1];
    if (!entry.isDirectory() || !owner || await live(owner)) continue;
    const path = join(dir, entry.name);
    const worker = await read(join(path, 'worker.pid')), chrome = await read(join(path, 'browser.pid'));
    if (!await live(worker?.trim()) && !await live(chrome?.trim())) await rm(path, { recursive: true, force: true });
  }
  return mkdtemp(join(dir, `run-${process.pid}-`));
}
async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    published: { type: 'string' }, check: { type: 'string' }, screenshots: { type: 'string' },
  } });
  if (process.platform !== 'linux' || process.arch !== 'x64' || Number(process.versions.node.split('.')[0]) < 22) {
    throw new Error('Use Node.js 22+ on Linux x86_64 for local preview');
  }
  if (positionals.length > 1 || (positionals.length && !(values.published && values.check))) {
    throw new Error('Usage: node preview.mjs [preview-dist --published publish-dist --check check.mjs] [--screenshots folder]');
  }
  const install = await realpath(join(kit, '.runtime/current')).catch(() => {
    throw new Error('Run /bin/sh prepare.sh first');
  });
  const published = await realpath(values.published ?? join(install, 'published'));
  const scratch = await runFolder(published);
  const child = fork(join(install, 'runtime.mjs'), [scratch, resolve(positionals[0] ?? join(install, 'preview')),
    published, resolve(values.check ?? join(install, 'check.mjs')),
    values.screenshots ? resolve(values.screenshots) : '',
  ], { detached: true, execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: {
    PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: scratch, TMPDIR: scratch, TC_HOME: join(scratch, 'tc'),
  } });
  function killGroup(pid = child.pid) {
    // Only process groups created for this invocation; never shared services.
    if (pid) { try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
  }
  let status, hardStop;
  const stop = (code, message) => {
    if (status !== undefined) return;
    status = code;
    console.error(message);
    if (child.connected) child.disconnect();
    hardStop = setTimeout(killGroup, 2500);
  };
  process.once('SIGINT', () => stop(130, 'Preview interrupted'));
  process.once('SIGTERM', () => stop(143, 'Preview stopped'));
  const timer = setTimeout(() => stop(124, 'Preview reached its three-minute time limit'), Math.max(0, 180000 - process.uptime() * 1000));
  try {
    const [code, signal] = await new Promise((ok, fail) => {
      child.once('error', fail);
      child.once('exit', (...args) => ok(args));
    });
    if (signal) {
      const pid = (await read(join(scratch, 'browser.pid')))?.trim();
      if (await live(pid) && (await read(`/proc/${pid}/cmdline`))?.includes(scratch)) killGroup(Number(pid));
    }
    process.exitCode = status ?? code ?? 1;
  } finally {
    clearTimeout(timer);
    clearTimeout(hardStop);
    killGroup();
    await rm(scratch, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
