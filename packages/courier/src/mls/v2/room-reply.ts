import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { CourierError } from '../../errors.js';
import type { RoomNode } from './room.js';

export interface Attempt { key: string; epoch: number; hash: string; at: number }
export interface ReplyDelivery { expiresAt: number; attempts: Attempt[] }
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

export async function checkDelivery(node: RoomNode, epoch: number, pending: ReplyDelivery, now: number): Promise<ReplyCheck> {
  let row: string | undefined, until = 0;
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
      if (a.epoch === epoch) {
        row = a.key;
        until = Math.max(until, pending.expiresAt);
      } else {
        // We cannot share an old epoch's slot. This grace period is best effort:
        // it does not prevent an already-submitted write from landing later.
        until = Math.max(until, pending.expiresAt, a.at + 120_000);
      }
    }
  } catch {
    return { kind: 'blocked', ...(until > now ? { until } : {}) };
  }
  return until > now ? { kind: 'blocked', until } : { kind: 'free', row };
}
