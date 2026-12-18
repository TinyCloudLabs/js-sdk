/**
 * CLI profile backups: each profile backs up its own Courier state, sealed under a key derived from its own session
 * key, to its own place in TinyCloud. A local record (`backup.json`) remembers what was last backed up, so a command
 * that changed nothing writes nothing, and which copy of the profile this device holds: one device is the active
 * copy, and it backs up its state before anything it sends reaches the network.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  BackupError, checkCopy, claimCopy, claimLatest, deriveBackupKey, latestCopy, SUPERSEDED_MESSAGE, writeBackup,
  type BackupInfo, type BackupKey, type BackupStore, type RestoredBackup,
} from './backup.js';
import type { Vault } from './contract.js';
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
  /** The copy of this profile held on this device, and how many backups it has written. */
  copy?: number;
  seq?: number;
  /** Set once another device has taken this profile over; cleared by restoring here. */
  superseded?: boolean;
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

/** Remembers on this device that another device has taken the profile over, so later commands stop straight away. */
function markSuperseded(dir: string): BackupError {
  const record = readRecord(dir) ?? { v: 1 };
  if (!record.superseded) writeRecord(dir, { ...record, superseded: true });
  return new BackupError('superseded', SUPERSEDED_MESSAGE);
}

/** This device's copy of the profile, claiming the first one for a profile whose state started here. */
async function profileCopy(pb: ProfileBackup): Promise<number> {
  const record = readRecord(pb.dir);
  if (record?.superseded) throw new BackupError('superseded', SUPERSEDED_MESSAGE);
  if (record?.copy) return record.copy;
  // State that predates every copy record was taken over by the device that claimed one.
  if (await latestCopy(pb.store) > 0) throw markSuperseded(pb.dir);
  const copy = await claimCopy(pb.store);
  writeRecord(pb.dir, { ...(record ?? { v: 1 }), copy });
  return copy;
}

/**
 * Back up the profile now, as long as this device holds the active copy. `vault`: the state about to be sent from,
 * backed up before it is saved on this device.
 */
export async function backupProfile(pb: ProfileBackup, now: number, vault?: string): Promise<BackupInfo> {
  const saved = profileState(pb.dir, pb.vaultFile);
  if (!saved) throw new AgentError('no-state', 'This profile has no Courier state on this device yet.');
  const state = vault === undefined ? saved : { vault, files: saved.files, digest: digestOf(vault, saved.files) };
  try {
    const copy = await profileCopy(pb);
    try { await checkCopy(pb.store, copy); } catch (error) {
      if (error instanceof BackupError && error.code === 'superseded') throw markSuperseded(pb.dir);
      throw error;
    }
    const info = await writeBackup(pb.store, pb.key, { vault: state.vault, files: state.files }, { copy, now });
    writeRecord(pb.dir, { v: 1, at: info.at, rooms: info.rooms, messages: info.messages, digest: state.digest, copy, seq: info.seq });
    return info;
  } catch (error) {
    const prior = readRecord(pb.dir) ?? { v: 1 };
    writeRecord(pb.dir, { ...prior, lastError: { code: error instanceof BackupError ? error.code : 'failed', at: new Date(now).toISOString() } });
    throw error;
  }
}

/**
 * True when another device has taken over this profile. A space that cannot be reached right now counts as not
 * taken over: sending confirms it again before anything leaves the device.
 */
export async function profileSuperseded(pb: ProfileBackup | undefined, dir = pb?.dir): Promise<boolean> {
  const record = dir === undefined ? undefined : readRecord(dir);
  if (record?.superseded) return true;
  if (!pb || !profileState(pb.dir, pb.vaultFile)) return false;
  try {
    if (record?.copy) { await checkCopy(pb.store, record.copy); return false; }
    if (await latestCopy(pb.store) > 0) { markSuperseded(pb.dir); return true; }
    return false;
  } catch (error) {
    if (error instanceof BackupError && error.code === 'superseded') { markSuperseded(pb.dir); return true; }
    if (error instanceof BackupError && error.code === 'unavailable') return false;
    throw error;
  }
}

/** A profile vault that backs up changed state and confirms this device holds the active copy before anything is sent. */
export interface GuardedVault extends Vault {
  /** Starts guarding with the profile's backup place (no backup place: nothing to guard). */
  attach(pb: ProfileBackup | undefined): void;
  beforePublish(state?: string): Promise<void>;
  superseded(): boolean;
}

export function guardedVault(inner: Vault, now: () => number): GuardedVault {
  let pb: ProfileBackup | undefined;
  let fenced = false;
  return {
    load: () => inner.load(),
    save: (serialized) => inner.save(serialized),
    close: () => inner.close(),
    attach(next) { pb = next; },
    async beforePublish(pending) {
      if (fenced) throw new BackupError('superseded', SUPERSEDED_MESSAGE);
      if (!pb) return;
      try {
        const saved = profileState(pb.dir, pb.vaultFile);
        if (!saved) return;
        const digest = pending === undefined ? saved.digest : digestOf(pending, saved.files);
        if (readRecord(pb.dir)?.digest !== digest) await backupProfile(pb, now(), pending);
        const copy = await profileCopy(pb);
        try { await checkCopy(pb.store, copy); } catch (error) {
          if (error instanceof BackupError && error.code === 'superseded') throw markSuperseded(pb.dir);
          throw error;
        }
      } catch (error) {
        if (error instanceof BackupError && error.code === 'superseded') fenced = true;
        throw error;
      }
    },
    superseded: () => fenced,
  };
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

const CONFLICT = 'This profile already holds Courier state on this device, so nothing was restored.';

/**
 * Restore the backup into a profile and make this device the active copy. Without `replace` the profile must have no
 * vault, and carried files are written only where the profile has none. With `replace` (a profile another device
 * took over) the vault and invite credentials are replaced by the backup's; with no backup to take, the rooms here
 * continue as the new copy and are backed up straight away. Without `replace` and with no backup in the space,
 * nothing is claimed or written. A backup from an earlier copy than this profile's, or older than the one it last wrote
 * or restored, is refused.
 */
export async function restoreProfile(
  pb: ProfileBackup,
  fix?: (name: string, raw: string) => string,
  opts: { replace?: boolean; now?: number } = {},
): Promise<RestoredBackup | undefined> {
  const replace = opts.replace === true;
  if (!replace && existsSync(join(pb.dir, pb.vaultFile))) throw new AgentError('conflict', CONFLICT);
  const record = readRecord(pb.dir);
  // Keep the copy floor even before a sequence is recorded; a space with no backup is refused only once seq >= 1.
  const seen = record?.copy
    ? (record.seq ? { copy: record.copy, seq: record.seq } : { copy: record.copy })
    : undefined;
  const claimed = await claimLatest(pb.store, pb.key, seen, { claimWhenEmpty: replace });
  if (!claimed) return undefined;
  const { copy, got } = claimed;
  if (!got) {
    writeRecord(pb.dir, { v: 1, copy });
    const local = profileState(pb.dir, pb.vaultFile);
    if (local) {
      try {
        const info = await writeBackup(pb.store, pb.key, { vault: local.vault, files: local.files }, { copy, ...(opts.now !== undefined ? { now: opts.now } : {}) });
        writeRecord(pb.dir, { v: 1, at: info.at, rooms: info.rooms, messages: info.messages, digest: local.digest, copy, seq: info.seq });
      } catch { /* written on the next change */ }
    }
    return undefined;
  }
  // A profile restored from nothing but its key takes its kind (owner or not) from the restored profile.
  let vaultFile = pb.vaultFile;
  const carried = got.files?.['profile.json'];
  if (carried !== undefined && !existsSync(join(pb.dir, 'profile.json'))) {
    try {
      vaultFile = (JSON.parse(carried) as { enrollmentMode?: string }).enrollmentMode === 'owner' ? 'owner-vault.json' : 'vault.json';
    } catch { /* keep the requested vault file */ }
    if (!replace && existsSync(join(pb.dir, vaultFile))) throw new AgentError('conflict', CONFLICT);
  }
  for (const name of BACKUP_FILES) {
    const raw = got.files?.[name];
    if (raw === undefined) continue;
    // The profile itself stays as it is on this device; newer invite credentials come with the backup.
    if (existsSync(join(pb.dir, name)) && !(replace && name !== 'profile.json')) continue;
    writePrivate(join(pb.dir, name), fix ? fix(name, raw) : raw);
  }
  writePrivate(join(pb.dir, vaultFile), got.vault);
  const state = profileState(pb.dir, vaultFile);
  const base: BackupRecord = { v: 1, at: got.at, rooms: got.rooms, messages: got.messages, ...(state ? { digest: state.digest } : {}), copy };
  writeRecord(pb.dir, base);
  // This copy's own backup is written straight away, so the next device restores from here.
  if (state) {
    try {
      const info = await writeBackup(pb.store, pb.key, { vault: state.vault, files: state.files }, { copy, ...(opts.now !== undefined ? { now: opts.now } : {}) });
      writeRecord(pb.dir, { ...base, at: info.at, seq: info.seq });
    } catch { /* the backup it came from stays the latest until this copy writes one */ }
  }
  return got;
}

/** What kind of profile a message is about: an owner, a member who joined by invite link, or a connected agent. */
export type ProfileKind = 'owner' | 'invite' | 'device';

/** The CLI error for a profile another device has taken over. */
export function supersededFailure(prog: string, name: string): AgentError {
  const p = name === 'default' ? '' : ` --profile ${name}`;
  return new AgentError('superseded', `This profile is open on another device. Run \`${prog} restore${p}\` here to continue.`);
}

/** Plain-language CLI errors, each with a next step. */
export function backupFailure(error: unknown, prog: string, name: string, kind?: ProfileKind): unknown {
  if (!(error instanceof BackupError)) return error;
  const p = name === 'default' ? '' : ` --profile ${name}`;
  switch (error.code) {
    case 'wrong-key': {
      const lead = 'The backup found for this profile was made with other keys, so it cannot be opened with this profile\'s keys.';
      const next = kind === 'owner'
        ? `Restore with the session key of the owner profile that made it, or set up a new owner profile with \`${prog} connect --owner --rebind --profile <new-profile>\`.`
        : kind === 'invite'
          ? `Restore with the session key of the profile that joined, or join the room again with \`${prog} join <invite-url> --consent${p}\`.`
          : kind === 'device'
            ? `Restore with the session key of the agent that made it, or connect this agent again with \`${prog} connect${p}\`.`
            : 'Restore with the session key of the profile that made it.';
      return new AgentError('wrong-key', `${lead} ${next}`);
    }
    case 'corrupt-backup':
      return new AgentError('corrupt-backup', `${error.message}, so nothing was restored. Run \`${prog} backup${p}\` on the device that holds this profile's rooms to write a new one.`);
    case 'unavailable':
      return new AgentError('backup-unavailable', `${error.message}. Check your connection and run the command again.`);
    case 'no-backup':
      return new AgentError('no-backup', `${error.message}. Run \`${prog} backup${p}\` on the device that holds your rooms first.`);
    case 'superseded':
      return supersededFailure(prog, name);
    case 'older-backup':
      return new AgentError('older-backup', `${error.message}. Run \`${prog} backup${p}\` on the device that holds this profile's newest rooms, then restore again.`);
    default:
      return new AgentError(error.code, error.message);
  }
}
