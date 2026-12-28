import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { CourierError } from '../../errors.js';
import { timeLeft, type RoomClock, type RoomDeadline } from './room-deadline.js';
import type { RoomNode } from './room.js';

export interface Attempt { key: string; epoch: number; hash: string; at: number; boot?: string; atUptime?: number }
export interface ReplyDelivery extends RoomDeadline { attempts: Attempt[] }
export interface ReplyLog { answeredAt?: number; pending?: ReplyDelivery }
export type ReplyCheck = { kind: 'free'; row?: string } | { kind: 'answered' } | { kind: 'blocked'; until?: number };

const CROSS_EPOCH_GRACE_MS = 120_000;

export const packetHash = (packet: string): string => bytesToHex(sha256(utf8ToBytes(packet)));

export function pendingReplyError(until?: number): CourierError {
  return new CourierError('claim-unknown', until === undefined
    ? 'Could not verify an earlier send. Try again when the room is reachable.'
    : `An earlier send is unresolved. Try again after ${new Date(until).toISOString()}.`);
}

export function answeredReplyError(at: number): CourierError {
  return new CourierError('claim-answered', `This profile had answered by ${new Date(at).toISOString()}. The post is no longer claimable.`);
}

export async function checkDelivery(node: RoomNode, epoch: number, pending: ReplyDelivery, clock: RoomClock): Promise<ReplyCheck> {
  let row: string | undefined, wait = 0;
  // Read each exact create-only row once, even if several interrupted runs tried it.
  const hashes = new Map<string, string | undefined>();
  try {
    for (const a of pending.attempts) {
      if (!hashes.has(a.key)) {
        const packet = await node.get(a.key);
        hashes.set(a.key, packet === undefined ? undefined : packetHash(packet));
      }
      const hash = hashes.get(a.key);
      if (hash === a.hash) return { kind: 'answered' };
      if (hash !== undefined) continue; // Someone else occupied the slot; the old write cannot land.
      wait = Math.max(wait, timeLeft(pending, clock));
      if (a.epoch === epoch) {
        row = a.key;
      } else {
        // We cannot share an old epoch's slot. Reboot does not cancel the old write,
        // so use the first two minutes of this boot instead. Either grace is best effort.
        const rebooted = clock.boot !== undefined && a.boot !== undefined && clock.boot !== a.boot;
        const endsAtUptime = rebooted ? CROSS_EPOCH_GRACE_MS
          : a.atUptime === undefined ? undefined : a.atUptime + CROSS_EPOCH_GRACE_MS;
        wait = Math.max(wait, timeLeft({
          expiresAt: a.at + CROSS_EPOCH_GRACE_MS, boot: rebooted ? clock.boot : a.boot, endsAtUptime,
        }, clock));
      }
    }
  } catch {
    return { kind: 'blocked', ...(wait > 0 ? { until: clock.now + wait } : {}) };
  }
  return wait > 0 ? { kind: 'blocked', until: clock.now + wait } : { kind: 'free', row };
}
