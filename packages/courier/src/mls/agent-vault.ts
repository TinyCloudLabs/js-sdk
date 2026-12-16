/**
 * Local filesystem state for the Courier channels CLI agent: one directory per named profile, private (0700/0600),
 * atomic writes (temp file + fsync + rename) and a single-writer lock held for one short transaction at a time, so two processes never interleave engine state
 * and a long-running watch never blocks a reply.
 */
import { closeSync, constants, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { Vault } from './contract.js';

export class AgentError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'AgentError'; }
}

const PROFILE_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function assertProfileName(name: string): string {
  if (!PROFILE_NAME.test(name)) throw new AgentError('usage', 'Profile names are 1-64 lowercase letters, digits, "-" or "_".');
  return name;
}

/** The private directory of a profile; created 0700, refused when it is a symlink or readable by others. */
export function profileDir(home: string, name: string, create: boolean): string {
  assertProfileName(name);
  const dir = join(home, 'profiles', name);
  if (create) {
    mkdirSync(join(home, 'profiles'), { recursive: true, mode: 0o700 });
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  let stat;
  try { stat = lstatSync(dir); } catch { throw new AgentError('no-profile', `No channels profile named ${name}. Run \`connect --profile ${name}\` first.`); }
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new AgentError('bad-profile', `Profile path for ${name} is not a private directory.`);
  if ((stat.mode & 0o077) !== 0) chmodSync(dir, 0o700);
  return dir;
}

/** Read a private file; undefined when absent. Refuses symlinks and files others can read. */
export function readPrivate(path: string): string | undefined {
  let stat;
  try { stat = lstatSync(path); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new AgentError('bad-profile', `${path} is not a regular file.`);
  if ((stat.mode & 0o077) !== 0) throw new AgentError('bad-profile', `${path} is readable by other users; expected mode 0600.`);
  return readFileSync(path, 'utf8');
}

/** Atomic private write: a 0600 temp file in the same directory, fsynced, then renamed over the target. */
export function writePrivate(path: string, contents: string): void {
  const temp = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
  try {
    const bytes = Buffer.from(contents, 'utf8');
    let offset = 0;
    while (offset < bytes.length) offset += writeSync(fd, bytes, offset);
    fsyncSync(fd);
  } catch (error) {
    closeSync(fd);
    rmSync(temp, { force: true });
    throw error;
  }
  closeSync(fd);
  try { renameSync(temp, path); } catch (error) { rmSync(temp, { force: true }); throw error; }
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
}

export interface ProfileLock { release(): void }

/** A lock file is always written whole (temp file + link), so it is never observed empty or partial. */
const LOCK_LINE = /^([1-9]\d{0,9}) ([0-9a-f]{32})\n$/;
const isCode = (error: unknown, code: string) => (error as NodeJS.ErrnoException)?.code === code;
const busy = (pid?: number) => new AgentError('profile-busy', pid ? `Another process (pid ${pid}) is using this channels profile.` : 'Another process is using this channels profile.');

/**
 * Reclaim a lock only when it is well formed and its process is gone. The stale file is renamed aside first and
 * re-checked, so a competing writer's fresh lock is never deleted; if one was moved by mistake it is put back, and
 * if that is impossible the user is told to recover by hand. A malformed or empty lock is never treated as stale.
 */
function reclaimIfStale(path: string): void {
  let before, raw: string;
  try { before = lstatSync(path); raw = readFileSync(path, 'utf8'); } catch (error) { if (isCode(error, 'ENOENT')) return; throw error; }
  const match = LOCK_LINE.exec(raw);
  if (!match || !before.isFile()) {
    throw new AgentError('profile-lock-stuck', `The profile lock ${path} is not a valid lock. If no channels command is running for this profile, remove that file by hand.`);
  }
  const pid = Number(match[1]);
  if (alive(pid)) throw busy(pid);
  const aside = `${path}.stale.${randomBytes(8).toString('hex')}`;
  try { renameSync(path, aside); } catch (error) { if (isCode(error, 'ENOENT')) return; throw error; }
  const moved = lstatSync(aside);
  if (moved.ino === before.ino && moved.dev === before.dev && readFileSync(aside, 'utf8') === raw) { rmSync(aside, { force: true }); return; }
  try { linkSync(aside, path); } catch {
    throw new AgentError('profile-lock-recovery', `Two processes raced for the profile lock; stop every channels command for this profile, then remove ${path} and ${aside} by hand.`);
  }
  rmSync(aside, { force: true });
  throw busy();
}

/**
 * Exclusive writer lock for a profile: the lock file (pid + random token) is created atomically with link(2), so it
 * exists whole or not at all. A dead owner's lock is reclaimed safely; a live one is refused at once. Release removes
 * the file only while it is still this holder's lock.
 */
export function lockProfile(dir: string): ProfileLock {
  const path = join(dir, 'lock');
  const token = randomBytes(16).toString('hex');
  const body = `${process.pid} ${token}\n`;
  const temp = `${path}.${token}.tmp`;
  writePrivate(temp, body);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        linkSync(temp, path);
        let released = false;
        return {
          release() {
            if (released) return;
            released = true;
            let current: string | undefined;
            try { current = readFileSync(path, 'utf8'); } catch (error) { if (!isCode(error, 'ENOENT')) throw error; }
            if (current === body) rmSync(path, { force: true });
          },
        };
      } catch (error) {
        if (!isCode(error, 'EEXIST')) throw error;
      }
      reclaimIfStale(path);
    }
  } finally {
    rmSync(temp, { force: true });
  }
  throw busy();
}

/**
 * Take the profile lock for one short transaction, waiting briefly while another command holds it. Busy is
 * transient: callers retry, and never proceed without the lock.
 */
export async function acquireProfile(dir: string, sleep: (ms: number, signal: AbortSignal) => Promise<void>, signal: AbortSignal, attempts = 50, delayMs = 100): Promise<ProfileLock> {
  for (let attempt = 1; ; attempt++) {
    try { return lockProfile(dir); } catch (error) {
      if (!(error instanceof AgentError) || error.code !== 'profile-busy' || attempt >= attempts || signal.aborted) throw error;
    }
    await sleep(delayMs, signal);
  }
}

/** The engine vault: its serialized secret state in `vault.json` (or `filename`), written atomically while the profile lock is held. */
export function fileVault(dir: string, lock: ProfileLock, filename = 'vault.json'): Vault {
  const path = join(dir, filename);
  let closed = false;
  return {
    async load() {
      if (closed) throw new AgentError('vault-closed', 'The channels vault is closed.');
      return readPrivate(path);
    },
    async save(serialized: string) {
      if (closed) throw new AgentError('vault-closed', 'The channels vault is closed.');
      if (typeof serialized !== 'string') throw new AgentError('bad-vault', 'Vault state must be a string.');
      writePrivate(path, serialized);
    },
    close() { if (!closed) { closed = true; lock.release(); } },
  };
}
