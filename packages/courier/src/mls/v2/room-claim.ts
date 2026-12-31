import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { AgentError, readPrivate, writePrivate } from '../agent-vault.js';
import { machineIdentity } from '../../file-lock.js';
import { deadlineAfter, timeLeft, type RoomClock, type RoomDeadline } from './room-deadline.js';

const MINUTE = 60_000;
const MAX_LEASE = 60 * MINUTE;
const MAX_DATE = 8_640_000_000_000_000;
interface Lease extends RoomDeadline { token: string; issuedAt: number; issuedAtUptime: number }
let identity: { boot?: string } | undefined;

export function localRoomClock(now: number): RoomClock {
  const { boot } = (identity ??= machineIdentity());
  return { now, boot, uptime: Number(process.hrtime.bigint() / 1_000_000n) };
}

/** Only called under the profile lock. The vault, not this replaceable file, records attempted sends. */
export function roomClaims(dir: string, clock: RoomClock) {
  const file = join(dir, 'room-claims.json');
  const leases = new Map<string, Lease>();
  let dirty = false;
  try {
    const raw = readPrivate(file);
    if (raw !== undefined) {
      const entries = JSON.parse(raw);
      if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw new SyntaxError('Not a claim map');
      for (const [key, lease] of Object.entries(entries) as [string, Lease][]) {
        const duration = lease?.expiresAt - lease?.issuedAt;
        const left = lease ? timeLeft(lease, clock) : 0;
        // Bound both saved durations without treating a wall-clock jump as lease expiry.
        if (typeof lease?.token === 'string' && lease.token.length > 0 &&
          Number.isSafeInteger(lease.issuedAt) && Number.isSafeInteger(lease.expiresAt) && Math.abs(lease.expiresAt) <= MAX_DATE &&
          Number.isSafeInteger(lease.issuedAtUptime) && lease.issuedAtUptime >= 0 && Number.isSafeInteger(lease.endsAtUptime) &&
          duration > 0 && duration <= MAX_LEASE && lease.endsAtUptime! - lease.issuedAtUptime === duration &&
          left > 0 && left <= MAX_LEASE) leases.set(key, lease);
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
    get(key: string) {
      const lease = leases.get(key);
      if (!lease) return;
      const { token, expiresAt, boot, endsAtUptime } = lease;
      const deadline = { expiresAt, boot, endsAtUptime };
      return { token, deadline, expiresAt: new Date(clock.now + timeLeft(deadline, clock)).toISOString() };
    },
    take(key: string, minutes: number) {
      const lease = { ...deadlineAfter(clock, minutes * MINUTE), token: randomUUID(), issuedAt: clock.now, issuedAtUptime: clock.uptime };
      leases.set(key, lease); save();
      return { token: lease.token, expiresAt: new Date(lease.expiresAt).toISOString() };
    },
    drop(key: string) { if (leases.delete(key)) save(); },
  };
}
