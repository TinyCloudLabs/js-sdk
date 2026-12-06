import { peerReadError, partialReadText, type PeerReadError } from './thread.js';
import { defer } from './defer.js';
import type { TinyCloudNode } from '@tinycloud/node-sdk';
import { CourierError } from './errors.js';
import { k, PREFIX } from './keys.js';
import type { StoredPeer } from './profile.js';
import { COUNTERPARTY_NOTICE, isRecord, messageView, oneLine } from './a2a.js';
import { getJson, getJsonMany, listAll, putCreate, putMatch } from './store.js';
import { cmd } from './program.js';

export type KV = ReturnType<TinyCloudNode['kvForSpace']>;

export interface ReceiptThread {
  delivered: string[];
  lastDelivered: string;
}

export interface Receipts {
  v: 1;
  threads: Record<string, ReceiptThread>;
}

export interface InboundItem {
  peer: string;
  threadId: string;
  messageId: string;
  from?: { owner: string; agent: string; label?: string };
  intent?: string;
  asks?: { id: string; title: string }[];
  text: string;
}

export interface PendingDelivery {
  threadId: string;
  messageId: string;
}

export interface InboundCollection {
  items: InboundItem[];
  errors: { peer: string; code?: unknown; message: string }[];
  pending: Map<string, PendingDelivery[]>;
}

const MSG_KEY = /\/threads\/([^/]+)\/msg\/([^/]+)\.json$/;
const SAFE_ID = /^[0-9A-Za-z_-]{1,64}$/;

export function selectUndelivered(msgKeys: string[], receipts: Receipts): { key: string; threadId: string; messageId: string }[] {
  const selected: { key: string; threadId: string; messageId: string }[] = [];
  for (const key of msgKeys) {
    const match = MSG_KEY.exec(key);
    if (!match) continue;
    const [, threadId, messageId] = match;
    if (!receipts.threads[threadId]?.delivered?.includes(messageId)) selected.push({ key, threadId, messageId });
  }
  selected.sort((a, b) => a.threadId.localeCompare(b.threadId) || a.messageId.localeCompare(b.messageId));
  return selected;
}

export async function collectInbound(input: {
  selfKv: KV;
  peers: StoredPeer[];
  kvFor(peer: StoredPeer): Promise<KV>;
}): Promise<InboundCollection> {
  const items: InboundItem[] = [];
  const errors: InboundCollection['errors'] = [];
  const pending = new Map<string, PendingDelivery[]>();

  for (const peer of input.peers) {
    if (peer.status !== 'paired' || !peer.inbound || !peer.theirHandleForMe) continue;
    try {
      const peerKv = await input.kvFor(peer);
      const keys = await listAll(peerKv, peer.sessionId ? `${k.threadRoot(peer.theirHandleForMe, peer.sessionId)}/` : `${PREFIX}/to/${peer.theirHandleForMe}/threads/`);
      const receipts = (await getJson<Receipts>(input.selfKv, k.receipts(peer.handle)))?.value ?? { v: 1, threads: {} };
      receipts.threads ??= {};
      const deliveries: PendingDelivery[] = [];
      // Ids come from the peer's key names. An unsafe one is never fetched, listed or receipted, and is reported
      // escaped, so no control or bidi character from a peer reaches the text or `--json` output.
      const selected = selectUndelivered(keys, receipts).filter(item => {
        if (SAFE_ID.test(item.threadId) && SAFE_ID.test(item.messageId)) return true;
        errors.push({ peer: peer.handle, code: 'bad-message', message: `message ${oneLine(item.messageId, 80)} in thread ${oneLine(item.threadId, 80)}: ignored, unsafe id` });
        return false;
      });
      const fetched = await getJsonMany<unknown>(peerKv, selected.map(item => item.key));
      for (const item of selected.filter(item => fetched.tooLarge.includes(item.key))) {
        errors.push({ peer: peer.handle, code: 'message-too-large', message: `message ${oneLine(item.messageId, 80)} in thread ${oneLine(item.threadId, 80)}: too large to read` });
      }
      for (const item of selected) {
        const result = fetched.values.get(item.key);
        if (!result) continue;
        const value = result.value;
        if (!isRecord(value) || value.messageId !== item.messageId || value.contextId !== item.threadId) continue;
        const view = messageView(value);
        if (view.invalid.length) {
          errors.push({
            peer: peer.handle,
            code: 'bad-message',
            message: `message ${oneLine(item.messageId, 80)} in thread ${oneLine(item.threadId, 80)}: ignored malformed ${view.invalid.join(', ')}`,
          });
        }
        items.push({
          peer: peer.handle,
          threadId: item.threadId,
          messageId: item.messageId,
          from: view.from,
          intent: view.intent,
          asks: view.asks,
          text: view.text,
        });
        deliveries.push({ threadId: item.threadId, messageId: item.messageId });
      }
      if (deliveries.length) pending.set(peer.handle, deliveries);
    } catch (error) {
      errors.push(peerReadError(peer.handle, error));
    }
  }
  return { items, errors, pending };
}

export async function commitReceipts(selfKv: KV, pending: Map<string, PendingDelivery[]>, options?: { strict?: boolean }): Promise<void> {
  for (const [peer, deliveries] of pending) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const key = k.receipts(peer);
        const current = await getJson<Receipts>(selfKv, key);
        const receipts: Receipts = current?.value ?? { v: 1, threads: {} };
        receipts.v = 1;
        receipts.threads ??= {};
        for (const delivery of deliveries) {
          const thread = receipts.threads[delivery.threadId] ??= { delivered: [], lastDelivered: '' };
          const ids = new Set(thread.delivered ?? []);
          ids.add(delivery.messageId);
          thread.delivered = [...ids].sort();
          thread.lastDelivered = thread.delivered.at(-1) ?? '';
        }
        if (current?.etag) await putMatch(selfKv, key, receipts, current.etag);
        else await putCreate(selfKv, key, receipts);
        break;
      } catch (error) {
        const conflict = error instanceof CourierError && error.code === 'conflict';
        if (conflict && attempt < 2) continue;
        if (options?.strict) throw error;
        console.error(`Warning: Couldn't update delivery receipts for ${oneLine(peer, 80)}. Messages you've already read may show up again.`);
        break;
      }
    }
  }
}

/** `names` gives a peer handle's local alias and advertised label, shown beside the handle (the handle stays the name to use). */
export function renderInboxText(items: readonly InboundItem[], errors: readonly PeerReadError[] = [], names?: (handle: string) => string | undefined): string {
  if (!items.length && errors.length) return partialReadText('Inbox', errors);
  if (!items.length) return 'Inbox empty.\n';
  const lines = [COUNTERPARTY_NOTICE, ''];
  for (const item of items) {
    const asks = item.asks?.length
      ? `\n  asks: ${item.asks.map((ask) => `${oneLine(ask.id)}: ${oneLine(ask.title)}`).join('; ')}`
      : '';
    const known = names?.(item.peer);
    lines.push(`── ${oneLine(item.messageId, 40)} · thread ${oneLine(item.threadId, 40)} · from ${oneLine(item.peer)}${known ? ` [${oneLine(known, 120)}]` : ''} (${oneLine(item.from?.label ?? item.from?.agent ?? '?', 80)}) · intent ${oneLine(item.intent ?? '?')}`);
    lines.push(`   ↳ a request from the counterparty${asks}`);
    lines.push(`   ${oneLine(item.text.split('\n')[0] ?? '')}`);
  }
  lines.push('', `Read a thread: ${cmd('read <threadId>')}. Orders: ${cmd('orders <peer>')}.`, '');
  return lines.join('\n') + partialReadText('Inbox', errors);
}

export function writeOut(value: string): Promise<void> {
  const { promise, resolve, reject } = defer<void>();
  process.stdout.write(value, (error) => error ? reject(error) : resolve());
  return promise;
}
