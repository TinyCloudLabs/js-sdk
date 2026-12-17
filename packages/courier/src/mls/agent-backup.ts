/**
 * CLI profile backups: each profile backs up its own Courier state, sealed under a key derived from its own session
 * key, to its own place in TinyCloud. A local record (`backup.json`) remembers what was last backed up, so a command
 * that changed nothing writes nothing.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  BackupError, deriveBackupKey, readBackup, writeBackup,
  type BackupInfo, type BackupKey, type BackupStore, type RestoredBackup,
} from './backup.js';
import { AgentError, readPrivate, writePrivate } from './agent-vault.js';
import type { SessionKey } from './agent-grant.js';

/** Small profile files carried with the vault so a restored profile can reopen its rooms. Never keys or store grants. */
export const BACKUP_FILES = ['profile.json', 'invite-grants.json'] as const;
export const RECORD_FILE = 'backup.json';
/** `watch` backs up changed state at most this often. */
export const WATCH_BACKUP_MS = 10_000;

export interface BackupRecord {
  v: 1;
  at?: string;
  rooms?: number;
  messages?: number;
  digest?: string;
  lastError?: { code: string; at: string };
}

/** Where one profile's backup goes, and with which key. */
export interface ProfileBackup { dir: string; vaultFile: string; store: BackupStore; key: BackupKey }

export async function profileBackupKey(key: SessionKey): Promise<BackupKey> {
  return deriveBackupKey(new Uint8Array(Buffer.from(key.jwk.d, 'base64url')));
}

export function readRecord(dir: string): BackupRecord | undefined {
  const raw = readPrivate(join(dir, RECORD_FILE));
  if (raw === undefined) return undefined;
  try {
    const r = JSON.parse(raw) as BackupRecord;
    return r && r.v === 1 ? r : undefined;
  } catch { return undefined; }
}

function writeRecord(dir: string, record: BackupRecord): void {
  writePrivate(join(dir, RECORD_FILE), JSON.stringify(record));
}

function profileFiles(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of BACKUP_FILES) {
    const raw = readPrivate(join(dir, name));
    if (raw !== undefined) files[name] = raw;
  }
  return files;
}

function digestOf(vault: string, files: Record<string, string>): string {
  return createHash('sha256').update(JSON.stringify([vault, Object.entries(files).sort(([a], [b]) => a.localeCompare(b))])).digest('hex');
}

/** Current state of a profile: its vault and carried files, and their digest. Undefined when there is no vault. */
export function profileState(dir: string, vaultFile: string): { vault: string; files: Record<string, string>; digest: string } | undefined {
  const vault = readPrivate(join(dir, vaultFile));
  if (vault === undefined) return undefined;
  const files = profileFiles(dir);
  return { vault, files, digest: digestOf(vault, files) };
}

/** Back up the profile now. */
export async function backupProfile(pb: ProfileBackup, now: number): Promise<BackupInfo> {
  const state = profileState(pb.dir, pb.vaultFile);
  if (!state) throw new AgentError('no-state', 'This profile has no Courier state on this device yet.');
  try {
    const info = await writeBackup(pb.store, pb.key, { vault: state.vault, files: state.files }, now);
    writeRecord(pb.dir, { v: 1, at: info.at, rooms: info.rooms, messages: info.messages, digest: state.digest });
    return info;
  } catch (error) {
    const prior = readRecord(pb.dir) ?? { v: 1 };
    writeRecord(pb.dir, { ...prior, lastError: { code: error instanceof BackupError ? error.code : 'failed', at: new Date(now).toISOString() } });
    throw error;
  }
}

/**
 * Back up only when the state changed since the last backup (and, with `minIntervalMs`, not sooner than that after
 * it). Never throws: an outcome that could not be written is recorded and retried on the next change or tick.
 */
export async function syncProfile(pb: ProfileBackup | undefined, now: number, minIntervalMs = 0): Promise<BackupInfo | undefined> {
  if (!pb) return undefined;
  try {
    const state = profileState(pb.dir, pb.vaultFile);
    if (!state) return undefined;
    const record = readRecord(pb.dir);
    if (record?.digest === state.digest) return undefined;
    const last = record?.at ? Date.parse(record.at) : NaN;
    if (minIntervalMs > 0 && record?.digest && Number.isFinite(last) && now - last < minIntervalMs) return undefined;
    return await backupProfile(pb, now);
  } catch {
    return undefined;
  }
}

/** Restore the backup into a profile with no vault. Carried files are written only where the profile has none. */
export async function restoreProfile(pb: ProfileBackup, fix?: (name: string, raw: string) => string): Promise<RestoredBackup | undefined> {
  if (existsSync(join(pb.dir, pb.vaultFile))) {
    throw new AgentError('conflict', 'This profile already holds Courier state on this device, so nothing was restored. Restore into a new --profile instead.');
  }
  const got = await readBackup(pb.store, pb.key);
  if (!got) return undefined;
  // A profile restored from nothing but its key takes its kind (owner or not) from the restored profile.
  let vaultFile = pb.vaultFile;
  const carried = got.files?.['profile.json'];
  if (carried !== undefined && !existsSync(join(pb.dir, 'profile.json'))) {
    try {
      vaultFile = (JSON.parse(carried) as { enrollmentMode?: string }).enrollmentMode === 'owner' ? 'owner-vault.json' : 'vault.json';
    } catch { /* keep the requested vault file */ }
    if (existsSync(join(pb.dir, vaultFile))) {
      throw new AgentError('conflict', 'This profile already holds Courier state on this device, so nothing was restored. Restore into a new --profile instead.');
    }
  }
  for (const name of BACKUP_FILES) {
    const raw = got.files?.[name];
    if (raw === undefined || existsSync(join(pb.dir, name))) continue;
    writePrivate(join(pb.dir, name), fix ? fix(name, raw) : raw);
  }
  writePrivate(join(pb.dir, vaultFile), got.vault);
  const state = profileState(pb.dir, vaultFile);
  writeRecord(pb.dir, { v: 1, at: got.at, rooms: got.rooms, messages: got.messages, ...(state ? { digest: state.digest } : {}) });
  return got;
}

/** Plain-language CLI errors, each with a next step. */
export function backupFailure(error: unknown, prog: string, name: string): unknown {
  if (!(error instanceof BackupError)) return error;
  const p = name === 'default' ? '' : ` --profile ${name}`;
  switch (error.code) {
    case 'wrong-key':
      return new AgentError('wrong-key', `The backup found for this profile cannot be opened with this profile's keys. Restore with the session key of the profile that made it, or start fresh with \`${prog} connect${p}\`.`);
    case 'corrupt-backup':
      return new AgentError('corrupt-backup', `${error.message}. Run \`${prog} backup${p}\` from a device that still holds your rooms to write a new one.`);
    case 'unavailable':
      return new AgentError('backup-unavailable', `${error.message}. Check your connection and run the command again.`);
    case 'no-backup':
      return new AgentError('no-backup', `${error.message}. Run \`${prog} backup${p}\` on the device that holds your rooms first.`);
    default:
      return new AgentError(error.code, error.message);
  }
}
