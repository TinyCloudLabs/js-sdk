/**
 * Watcher webhooks (Standard Webhooks, https://www.standardwebhooks.com).
 *
 * Every watcher event is POSTed as JSON with:
 *   webhook-id         unique per event (`msg_<hex>`); the same id is kept across retries, so receivers dedupe on it
 *   webhook-timestamp  Unix seconds of this attempt
 *   webhook-signature  space-separated: `v1,<base64 HMAC-SHA256>` when a shared secret is configured, and always
 *                      `v1a,<base64 Ed25519>` by the agent's device key; both sign `${id}.${timestamp}.${body}`
 *   webhook-signer     the did:key of that device key
 *
 * A receiver checks a signature (HMAC with the shared secret, or Ed25519 against the did:key it expects), rejects a
 * timestamp outside its tolerance (five minutes by default), and drops any webhook-id it has already processed.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519.js';
import { base58 } from '@scure/base';
import { AgentError } from './agent-vault.js';
import { ed25519DidKey } from './agent-grant.js';

export const WEBHOOK_TOLERANCE_SECONDS = 300;
export const WEBHOOK_MAX_ATTEMPTS = 5;
export const WEBHOOK_TIMEOUT_MS = 10_000;
const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 60_000;
/** Events waiting for delivery; the oldest is dropped (and logged) past this. */
const MAX_QUEUE = 1_000;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface WebhookSigner {
  /** did:key of the Ed25519 key. */
  did: string;
  sign(message: Uint8Array): Uint8Array;
}

export interface WebhookTarget {
  url: string;
  /** HMAC key bytes; absent when no shared secret is configured. */
  secret?: Uint8Array;
  signer: WebhookSigner;
}

/** HTTPS only, except a receiver on this machine (localhost, 127.0.0.1, [::1]). No credentials or fragments in the URL. */
export function webhookUrl(raw: string): string {
  let url: URL;
  try { url = new URL(raw); } catch { throw new AgentError('usage', '--webhook must be an absolute URL, such as https://example.com/courier.'); }
  const loopback = LOOPBACK.has(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new AgentError('usage', '--webhook must use https:// (http:// is accepted only for localhost, 127.0.0.1 and [::1]).');
  }
  if (url.username || url.password) throw new AgentError('usage', '--webhook must not contain a user name or password; use --webhook-secret-file to authenticate deliveries.');
  if (url.hash) throw new AgentError('usage', '--webhook must not contain a #fragment.');
  return url.href;
}

/** What logs may say about the receiver: its origin only, never the path or query (they may carry a token). */
export function webhookOrigin(url: string): string {
  try { return new URL(url).origin; } catch { return '[webhook]'; }
}

/**
 * The shared secret: a Standard Webhooks `whsec_<base64>` secret, or any other string used as raw bytes. At least
 * 16 bytes, so a short password is never the only thing standing between a receiver and a forged event.
 */
export function parseWebhookSecret(raw: string): Uint8Array {
  const text = raw.trim();
  let bytes: Uint8Array;
  if (text.startsWith('whsec_')) {
    const b64 = text.slice(6);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new AgentError('usage', 'The webhook secret starts with whsec_ but the rest is not base64.');
    bytes = Buffer.from(b64, 'base64');
  } else {
    bytes = Buffer.from(text, 'utf8');
  }
  if (bytes.length < 16) throw new AgentError('usage', 'The webhook secret must be at least 16 bytes.');
  return bytes;
}

/** Signs with the MLS device key stored in the profile's vault; its did:key is the agent's device id. */
export function deviceSigner(vaultJson: string | undefined): WebhookSigner {
  const fail = () => new AgentError('usage', '--webhook needs a connected profile: its device key signs every delivery. Run `connect` (or `join`) first.');
  if (!vaultJson) throw fail();
  let seed: Uint8Array;
  let id: string;
  try {
    const state = JSON.parse(vaultJson) as { device?: { id?: unknown; secret?: unknown } };
    const secret = JSON.parse(String(state.device?.secret)) as { kind?: unknown; id?: unknown; seed?: unknown };
    if (secret.kind !== 'device' || typeof secret.id !== 'string' || typeof secret.seed !== 'string' || secret.id !== state.device?.id) throw fail();
    seed = Uint8Array.from(Buffer.from(secret.seed, 'base64url'));
    id = secret.id;
  } catch {
    throw fail();
  }
  if (seed.length !== 32 || ed25519DidKey(ed25519.getPublicKey(seed)) !== id) throw fail();
  return { did: id, sign: (message) => ed25519.sign(message, seed) };
}

export function newWebhookId(): string {
  return `msg_${randomBytes(16).toString('hex')}`;
}

const signedContent = (id: string, timestamp: number, body: string) => Buffer.from(`${id}.${timestamp}.${body}`, 'utf8');

export function webhookHeaders(target: Pick<WebhookTarget, 'secret' | 'signer'>, id: string, timestamp: number, body: string): Record<string, string> {
  const content = signedContent(id, timestamp, body);
  const signatures: string[] = [];
  if (target.secret) signatures.push(`v1,${createHmac('sha256', target.secret).update(content).digest('base64')}`);
  signatures.push(`v1a,${Buffer.from(target.signer.sign(content)).toString('base64')}`);
  return {
    'content-type': 'application/json',
    'user-agent': 'courier-webhook/1',
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': signatures.join(' '),
    'webhook-signer': target.signer.did,
  };
}

function didKeyPublicKey(did: string): Uint8Array | undefined {
  if (!did.startsWith('did:key:z')) return undefined;
  try {
    const bytes = base58.decode(did.slice('did:key:z'.length));
    return bytes.length === 34 && bytes[0] === 0xed && bytes[1] === 0x01 ? bytes.slice(2) : undefined;
  } catch {
    return undefined;
  }
}

/** Where `verifyWebhook` remembers processed webhook-ids. A `Set<string>` works; `WebhookIdStore` also forgets old ids. */
export interface WebhookIdSet {
  /** Whether `id` was already processed. `now` is Unix seconds. */
  has(id: string, now?: number): boolean;
  /** Records `id`; `keepUntil` (Unix seconds) is when it may be forgotten. */
  add(id: string, keepUntil?: number): unknown;
}

/** How many webhook-ids a `WebhookIdStore` keeps by default. */
export const WEBHOOK_ID_STORE_MAX = 10_000;

/**
 * A bounded set of processed webhook-ids. Each id is kept until its timestamp window has passed (a delivery that old
 * is refused by its timestamp anyway), and at most `maxEntries` are kept: past that, the oldest is forgotten first.
 */
export class WebhookIdStore implements WebhookIdSet {
  private readonly ids = new Map<string, number>();

  constructor(readonly maxEntries: number = WEBHOOK_ID_STORE_MAX) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new RangeError('maxEntries must be a positive integer');
  }

  get size(): number { return this.ids.size; }

  has(id: string, now: number = nowSeconds()): boolean {
    this.prune(now);
    const keepUntil = this.ids.get(id);
    return keepUntil !== undefined && keepUntil >= now;
  }

  add(id: string, keepUntil: number = nowSeconds() + WEBHOOK_TOLERANCE_SECONDS): this {
    this.ids.delete(id);
    this.ids.set(id, keepUntil);
    while (this.ids.size > this.maxEntries) this.ids.delete(this.ids.keys().next().value as string);
    return this;
  }

  /** Forgets ids whose window has passed, oldest first, stopping at the first one still in its window. */
  prune(now: number = nowSeconds()): void {
    for (const [id, keepUntil] of this.ids) {
      if (keepUntil >= now) break;
      this.ids.delete(id);
    }
  }
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** Used by `verifyWebhook` when the caller passes no `seen` store. */
const defaultSeen = new WebhookIdStore();

export interface VerifyOptions {
  /** The shared secret; checks the `v1` signature. */
  secret?: Uint8Array | string;
  /** The did:key expected to sign; checks the `v1a` signature. */
  signerDid?: string;
  /** Unix seconds; default now. */
  now?: number;
  toleranceSeconds?: number;
  /**
   * webhook-ids already processed; a repeat is refused. The id is added after a successful check. Defaults to one
   * `WebhookIdStore` shared by every call in this process; `false` turns the check off (the caller tracks ids itself).
   */
  seen?: WebhookIdSet | false;
}

/** Plain header objects (any letter case; Node's string[] values are joined) or a `Headers`-like object with `get`. */
export type WebhookHeaders =
  | Record<string, string | string[] | undefined>
  | { get(name: string): string | null | undefined };

function headerReader(headers: WebhookHeaders): (name: string) => string | undefined {
  if (typeof (headers as { get?: unknown }).get === 'function') {
    const h = headers as { get(name: string): string | null | undefined };
    return (name) => h.get(name) ?? undefined;
  }
  const lower = new Map<string, string>();
  for (const [key, value] of Object.entries(headers as Record<string, string | string[] | undefined>)) {
    if (value === undefined) continue;
    const name = key.toLowerCase();
    if (!lower.has(name)) lower.set(name, Array.isArray(value) ? value.join(' ') : String(value));
  }
  return (name) => lower.get(name);
}

/**
 * Receiver-side check (also what the tests use): a valid signature for every configured key, a fresh timestamp and an
 * unseen webhook-id. Header names match in any letter case. Returns the parsed body; throws an Error naming the first
 * check that failed.
 */
export function verifyWebhook(headers: WebhookHeaders, body: string, options: VerifyOptions): unknown {
  const get = headerReader(headers);
  const id = get('webhook-id');
  const ts = get('webhook-timestamp');
  const header = get('webhook-signature');
  if (!id || !ts || !header) throw new Error('missing webhook headers');
  if (!/^\d{1,12}$/.test(ts)) throw new Error('bad timestamp');
  const now = options.now ?? nowSeconds();
  const tolerance = options.toleranceSeconds ?? WEBHOOK_TOLERANCE_SECONDS;
  if (Math.abs(now - Number(ts)) > tolerance) throw new Error('timestamp outside tolerance');
  const seen = options.seen === false ? undefined : options.seen ?? defaultSeen;
  if (seen?.has(id, now)) throw new Error('webhook-id already processed');
  if (options.secret === undefined && options.signerDid === undefined) throw new Error('no verification key configured');
  const content = signedContent(id, Number(ts), body);
  const signatures = header.split(' ').map((s) => s.split(',', 2) as [string, string]);
  if (options.secret !== undefined) {
    const key = typeof options.secret === 'string' ? parseWebhookSecret(options.secret) : options.secret;
    const expected = createHmac('sha256', key).update(content).digest();
    const ok = signatures.some(([v, sig]) => {
      if (v !== 'v1' || !sig) return false;
      const given = Buffer.from(sig, 'base64');
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
    if (!ok) throw new Error('bad v1 signature');
  }
  if (options.signerDid !== undefined) {
    if (get('webhook-signer') !== options.signerDid) throw new Error('unexpected signer');
    const pub = didKeyPublicKey(options.signerDid);
    if (!pub) throw new Error('signer is not an Ed25519 did:key');
    const ok = signatures.some(([v, sig]) => {
      if (v !== 'v1a' || !sig) return false;
      try { return ed25519.verify(Buffer.from(sig, 'base64'), content, pub); } catch { return false; }
    });
    if (!ok) throw new Error('bad v1a signature');
  }
  // Kept until a delivery with this id could no longer pass the timestamp check.
  seen?.add(id, Math.max(now, Number(ts)) + tolerance);
  return JSON.parse(body);
}

/** Waits `ms`, or less when `signal` aborts; resolves at once when it already has. Leaves no listener behind. */
export function sleepUntilAborted(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((done) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      done();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
  });
}

export interface DeliveryDeps {
  fetch: typeof globalThis.fetch;
  /** Milliseconds since the epoch. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** A diagnostic line for stderr; never includes the URL path, the secret or the body. */
  log: (line: string) => void;
  maxAttempts?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
}

const retryable = (status: number) => status === 408 || status === 425 || status === 429 || status >= 500;

/** One event, up to `maxAttempts` tries with exponential backoff. Same webhook-id on every try. Resolves true on 2xx. */
export async function deliverWebhook(target: WebhookTarget, event: unknown, deps: DeliveryDeps, id = newWebhookId()): Promise<boolean> {
  const body = JSON.stringify(event);
  const attempts = deps.maxAttempts ?? WEBHOOK_MAX_ATTEMPTS;
  const base = deps.baseDelayMs ?? BASE_DELAY_MS;
  let last = '';
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const timestamp = Math.floor(deps.now() / 1000);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), deps.timeoutMs ?? WEBHOOK_TIMEOUT_MS);
    try {
      // Redirects are not followed: the signed event goes only to the configured receiver.
      const response = await deps.fetch(target.url, { method: 'POST', headers: webhookHeaders(target, id, timestamp, body), body, redirect: 'manual', signal: ac.signal });
      await response.arrayBuffer().catch(() => undefined);
      if (response.status >= 200 && response.status < 300) return true;
      last = `HTTP ${response.status}`;
      if (!retryable(response.status)) break;
    } catch (error) {
      last = (error as Error)?.name === 'AbortError' ? 'timed out' : 'network error';
    } finally {
      clearTimeout(timer);
    }
    if (attempt < attempts) await deps.sleep(Math.min(MAX_DELAY_MS, base * 2 ** (attempt - 1)));
  }
  deps.log(`webhook delivery to ${webhookOrigin(target.url)} failed (${last}); event ${id} was dropped.`);
  return false;
}

/** Delivers events in order, in the background, so a slow receiver never holds up the watcher. */
export class WebhookQueue {
  private readonly queue: { id: string; event: unknown }[] = [];
  private running: Promise<void> | undefined;

  constructor(private readonly target: WebhookTarget, private readonly deps: DeliveryDeps) {}

  push(event: unknown): void {
    this.queue.push({ id: newWebhookId(), event });
    if (this.queue.length > MAX_QUEUE) {
      const dropped = this.queue.shift()!;
      this.deps.log(`webhook queue is full; event ${dropped.id} was dropped.`);
    }
    this.running ??= this.pump().finally(() => { this.running = undefined; });
  }

  private async pump(): Promise<void> {
    for (let next = this.queue.shift(); next; next = this.queue.shift()) {
      await deliverWebhook(this.target, next.event, this.deps, next.id);
    }
  }

  /** Waits until every queued event was delivered or dropped. */
  async drain(): Promise<void> {
    while (this.running) await this.running;
  }
}
