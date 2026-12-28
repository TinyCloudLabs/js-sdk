import { randomUUID } from 'node:crypto';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { AgentError, readPrivate, writePrivate } from '../agent-vault.js';
import { processIdentityRecord } from '../../file-lock.js';

export const MINUTE = 60_000;
interface Lease { token: string; expiresAt: number; boot?: string; endsAtUptime: number }

/** Only called under the profile lock. The vault, not this replaceable file, records attempted sends. */
export function roomClaims(dir: string, now: number) {
  const file = join(dir, 'room-claims.json');
  const { boot } = processIdentityRecord(process.pid, '');
  const up = uptime() * 1000;
  const leases = new Map<string, Lease>();
  let dirty = false;
  try {
    const raw = readPrivate(file);
    if (raw !== undefined) {
      const entries = JSON.parse(raw);
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new SyntaxError('Not a claim map');
      for (const [key, lease] of Object.entries(entries) as [string, Lease][]) {
        if (typeof lease?.token === 'string' && Number.isSafeInteger(lease.expiresAt) && lease.expiresAt > now &&
          Number.isFinite(lease.endsAtUptime) && (!boot || lease.boot !== boot || lease.endsAtUptime > up)) leases.set(key, lease);
        else dirty = true;
      }
    }
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof AgentError && error.code === 'bad-profile') &&
      (error as NodeJS.ErrnoException).code !== 'EACCES') throw error;
    dirty = true;
  }
  const save = () => writePrivate(file, JSON.stringify(Object.fromEntries(leases)));
  if (dirty) save();
  return {
    get: (key: string) => leases.get(key),
    take(key: string, minutes: number) {
      const duration = minutes * MINUTE;
      const lease = { token: randomUUID(), expiresAt: now + duration, boot, endsAtUptime: up + duration };
      leases.set(key, lease); save();
      return { token: lease.token, expiresAt: new Date(lease.expiresAt).toISOString() };
    },
    drop(key: string) { if (leases.delete(key)) save(); },
  };
}
