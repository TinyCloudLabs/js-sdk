import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { CourierError } from '../../errors.js';
import { timeLeft, type RoomClock, type RoomDeadline } from './room-deadline.js';
import type { RoomNode } from './room.js';

export interface Attempt { key: string; epoch: number; hash: string; at: number; boot?: string; atUptime?: number }
export interface ReplyDelivery extends RoomDeadline { attempts: Attempt[] }
export interface ReplyLog { answeredAt?: number; pending?: ReplyDelivery }
export type ReplyCheck = { kind: 'free'; row?: string } | { kind: 'answered' } | { kind: 'blocked'; until?: number };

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
        // We cannot share an old epoch's slot. This grace period is best effort:
        // it does not prevent an already-submitted write from landing later.
        wait = Math.max(wait, timeLeft({
          expiresAt: a.at + 120_000, boot: a.boot,
          endsAtUptime: a.atUptime === undefined ? undefined : a.atUptime + 120_000,
        }, clock));
      }
    }
  } catch {
    return { kind: 'blocked', ...(wait > 0 ? { until: clock.now + wait } : {}) };
  }
  return wait > 0 ? { kind: 'blocked', until: clock.now + wait } : { kind: 'free', row };
}
