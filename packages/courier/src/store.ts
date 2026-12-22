import { defer } from './defer.js';
import type { TinyCloudNode } from '@tinycloud/node-sdk';
import { CourierError, unwrap, isInvocationTimeRefusal, isNotFoundError, isPreconditionError, isTransientError, type ResultLike } from './errors.js';
import { canonicalJson } from './canonical.js';

/** `DelegatedAccess.path` reflects only the first grant entry — always pass full keys (TC-708). */
const FULL = { prefix: '' };

type KV = ReturnType<TinyCloudNode['kvForSpace']>;

interface KVListResponse {
  keys: string[];
  truncated?: boolean;
  nextCursor?: string;
}

interface KVResponse<T> {
  data: T;
  headers: { get(name: string): string | null } & Record<string, unknown>;
}

async function nap(ms: number) {
  const { promise, resolve } = defer<void>();
  setTimeout(resolve, ms);
  await promise;
}

/** Bounded retry for idempotent KV reads — node blips are real (fetch failed, 5xx). */
async function readRetry<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fn();
      const res = r as { ok?: boolean; error?: unknown };
      if (res && typeof res === 'object' && res.ok === false) {
        if (isTransientError(res.error) && i < 2) {
          await nap(1500);
          continue;
        }
      }
      return r;
    } catch (e) {
      last = e;
      const undiciFetchFailure = e instanceof Error && e.message === 'fetch failed';
      if (!(isTransientError(e) || undiciFetchFailure) || i === 2) throw e;
      await nap(1500);
    }
  }
  throw last;
}

/** The new etag from a put response, when the node returns one. */
function putEtag(res: KVResponse<void> | undefined): string | null {
  const etag = res?.headers?.etag;
  return typeof etag === 'string' ? etag : null;
}

/** `retry: false` leaves a transient failure to the caller (the watcher's own state has its own recovery protocol). */
export interface WriteOptions { retry?: boolean }

/** Bounded transient write retry: attempts in all, and the backoff base (jittered, doubling). Tests shorten `baseMs`. */
export const writeRetry = { attempts: 3, baseMs: 750, jitterMs: 250 };

/** A node blip or network failure where the write's outcome is unknown: any 5xx, a reachability code, or `fetch failed`. */
function transientWrite(error: unknown): boolean {
  if (isTransientError(error)) return true;
  for (let current = error, depth = 0; current && typeof current === 'object' && depth < 4; current = (current as { cause?: unknown }).cause, depth++) {
    if (current instanceof Error && current.message === 'fetch failed') return true;
  }
  return false;
}

function backoff(attempt: number): Promise<void> {
  return nap(writeRetry.baseMs * 2 ** (attempt - 1) + Math.floor(Math.random() * writeRetry.jitterMs));
}

/** The value as the node stores and returns it: JSON text, so `undefined` members are gone. */
function storedForm(value: unknown): string {
  return canonicalJson(value === undefined ? null : JSON.parse(JSON.stringify(value)));
}

/** One write attempt: the result, or a transient failure (thrown or returned) whose outcome is unknown. */
async function attemptPut(kv: KV, key: string, value: unknown, options: Record<string, unknown>): Promise<{ r: ResultLike<KVResponse<void>> } | { unknown: unknown }> {
  try {
    const r = (await kv.put(key, value, { ...FULL, ...options })) as ResultLike<KVResponse<void>>;
    if (r && typeof r === 'object' && r.ok === false && transientWrite(r.error)) return { unknown: r.error };
    return { r };
  } catch (error) {
    if (transientWrite(error)) return { unknown: error };
    throw error;
  }
}

/**
 * A conditional write with a bounded retry on transient failures. A failure may have landed (only the reply was lost), so
 * before any retry the key is read back: `probe` says whether our write is already there (done, with its etag), whether the
 * precondition still holds (retry), or whether someone else's write is there (conflict). Never a blind second write.
 */
async function conditionalPut(kv: KV, key: string, value: unknown, condition: Record<string, unknown>, options: WriteOptions,
  probe: (got: { value: unknown; etag: string | null } | undefined) => { done: string | null } | 'retry' | 'conflict', conflict: () => CourierError): Promise<string | null> {
  const tries = options.retry === false ? 1 : writeRetry.attempts;
  let failure: unknown;
  for (let attempt = 1; attempt <= tries; attempt++) {
    if (failure !== undefined) {
      await backoff(attempt - 1);
      let got: { value: unknown; etag: string | null } | undefined;
      try { got = await getJson<unknown>(kv, key); } catch (error) {
        if (!transientWrite(error)) throw error;
        continue; // still unknown: read back again before writing
      }
      const verdict = probe(got);
      if (verdict === 'conflict') throw conflict();
      if (verdict !== 'retry') return verdict.done;
    }
    const outcome = await attemptPut(kv, key, value, condition);
    if ('unknown' in outcome) { failure = outcome.unknown; continue; }
    const { r } = outcome;
    try {
      return putEtag(unwrap(r, `put ${key}`));
    } catch (e) {
      if (e instanceof CourierError && r.ok === false && isPreconditionError(r.error)) {
        // A 412 after a lost reply can be our own earlier write: the read-back decides.
        if (failure !== undefined) {
          const verdict = probe(await getJson<unknown>(kv, key));
          if (verdict !== 'retry' && verdict !== 'conflict') return verdict.done;
        }
        throw conflict();
      }
      throw e;
    }
  }
  if (failure instanceof Error) throw failure;
  return unwrap({ ok: false, error: failure as ResultLike<unknown>['error'] }, `put ${key}`) as never;
}

/** Create-only put; throws CourierError('conflict') on 412. Transient failures are retried after a read-back (see conditionalPut). */
export async function putCreate(kv: KV, key: string, value: unknown, options: WriteOptions = {}): Promise<string | null> {
  // Only computed if a read-back is needed.
  const mine = () => storedForm(value);
  return conditionalPut(kv, key, value, { ifNoneMatch: '*' }, options,
    got => got === undefined ? 'retry' : storedForm(got.value) === mine() ? { done: got.etag } : 'conflict',
    () => new CourierError('conflict', `${key} already exists (create-only write)`));
}

/** Conditional put for updates. Throws CourierError('conflict') on 412. Transient failures are retried after a read-back. */
export async function putMatch(kv: KV, key: string, value: unknown, etag: string, options: WriteOptions = {}): Promise<string | null> {
  const mine = () => storedForm(value);
  return conditionalPut(kv, key, value, { ifMatch: etag }, options,
    // Gone or unchanged: write again and let the node's own precondition decide (a 412 then reads back once more).
    got => got === undefined || got.etag === etag ? 'retry' : storedForm(got.value) === mine() ? { done: got.etag } : 'conflict',
    () => new CourierError('conflict', `${key} changed under us; re-read and retry`));
}

export async function getJson<T>(kv: KV, key: string): Promise<{ value: T; etag: string | null } | undefined> {
  return jsonResult<T>((await readRetry(() => kv.get(key, FULL))) as ResultLike<KVResponse<unknown>>, key);
}

/**
 * Batch reads are bounded per value and in total. The node is asked for a per-value cap (`x-tinycloud-max-response-bytes`;
 * a larger value fails the batch with KV_RESPONSE_TOO_LARGE, "A KV batch value exceeds the requested response limit"),
 * and chunks are sized so that keys × cap stays within 32 MiB per response:
 * - messages, meta and every other entry: at most 2 MiB each (a 256 K-character message is at most 1 MiB of UTF-8),
 *   16 keys per invocation;
 * - tasks, which may carry artifacts: at most 8 MiB each, 4 keys per invocation.
 */
const BATCH_TOTAL_BYTES = 32 * 1024 * 1024;
const ENTRY_VALUE_BYTES = 2 * 1024 * 1024;
export const TASK_VALUE_BYTES = 8 * 1024 * 1024;
const isTaskKey = (key: string) => /\/task\/[^/]+\.json$/.test(key);

/** A key read as `getJson` reads it: the value and its etag, or undefined if the key is missing. */
export type JsonRead<T> = { value: T; etag: string | null } | undefined;
/** One key of a batch read: what `getJson` would have returned, or the error it would have thrown. */
export type JsonReadOutcome<T> = { got: JsonRead<T> } | { error: unknown };

/**
 * Each key read as `getJson` reads it, in bounded batches (`tinycloud.kv/get` on each key of a batch, one invocation).
 * A failed batch call throws; one key's failure is only that key's outcome. A batch the node refuses because one value
 * is over the cap is read again key by key, with the same cap: the oversized key gets a KV_RESPONSE_TOO_LARGE outcome
 * and every other key its value, so one oversized value written by a peer never hides the rest.
 */
export async function readJsonMany<T>(kv: KV, keys: readonly string[]): Promise<Map<string, JsonReadOutcome<T>>> {
  const outcomes = new Map<string, JsonReadOutcome<T>>();
  const unique = [...new Set(keys)];
  const settle = (key: string, result: ResultLike<KVResponse<unknown>>) => {
    try { outcomes.set(key, { got: jsonResult<T>(result, key) }); } catch (error) { outcomes.set(key, { error }); }
  };
  for (const [group, valueBytes] of [[unique.filter(key => !isTaskKey(key)), ENTRY_VALUE_BYTES], [unique.filter(isTaskKey), TASK_VALUE_BYTES]] as const) {
    const size = Math.floor(BATCH_TOTAL_BYTES / valueBytes);
    for (let start = 0; start < group.length; start += size) {
      const chunk = group.slice(start, start + size);
      const r = (await readRetry(() => kv.batchGet(chunk, { ...FULL, maxResponseBytes: valueBytes }))) as ResultLike<{ results: Array<{ key: string; result: ResultLike<KVResponse<unknown>> }> }>;
      if (r && r.ok === false && (r.error as { code?: unknown } | undefined)?.code === 'KV_RESPONSE_TOO_LARGE') {
        for (const key of chunk) settle(key, (await readRetry(() => kv.get(key, { ...FULL, maxResponseBytes: valueBytes }))) as ResultLike<KVResponse<unknown>>);
        continue;
      }
      const batch = unwrap(r, `batch get ${chunk.length} key(s)`);
      if (batch.results.length !== chunk.length) throw new CourierError('kv', `batch get returned ${batch.results.length} of ${chunk.length} keys`);
      for (const [index, item] of batch.results.entries()) {
        if (item.key !== chunk[index]) throw new CourierError('kv', 'batch get answered a different key');
        settle(item.key, item.result);
      }
    }
  }
  return outcomes;
}

/** True for a key whose value is over the batch cap: report it and carry on; reading it again gives the same answer. */
export function isTooLarge(error: unknown): boolean {
  return error instanceof CourierError && error.code === 'KV_RESPONSE_TOO_LARGE';
}

/** What `getJsonMany` read: each key's value (undefined if missing), and the keys whose value was over the cap. */
export interface JsonReads<T> { values: Map<string, JsonRead<T>>; tooLarge: string[] }

/**
 * `readJsonMany` where any key's failure fails the whole read, as a series of `getJson` calls would, except a value over
 * the cap: that key is reported in `tooLarge` and the rest are read.
 */
export async function getJsonMany<T>(kv: KV, keys: readonly string[]): Promise<JsonReads<T>> {
  const reads: JsonReads<T> = { values: new Map(), tooLarge: [] };
  for (const [key, outcome] of await readJsonMany<T>(kv, keys)) {
    if ('got' in outcome) reads.values.set(key, outcome.got);
    else if (isTooLarge(outcome.error)) reads.tooLarge.push(key);
    else throw outcome.error;
  }
  return reads;
}

function jsonResult<T>(r: ResultLike<KVResponse<unknown>>, key: string): { value: T; etag: string | null } | undefined {
  if (r && typeof r === 'object' && 'ok' in r && !r.ok) {
    if (/space not found/i.test(String(r.error?.message))) {
      throw new CourierError('no-space', String(r.error?.message));
    }
    if (isNotFoundError(r.error)) return undefined;
    unwrap(r, `get ${key}`);
  }
  const res = (r as ResultLike<KVResponse<unknown>>).data as KVResponse<unknown>;
  if (!res) return undefined;
  // The node stores payloads verbatim; objects we put come back as JSON text.
  let value = res.data;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch { /* plain-text value (e.g. orders/*.md) — keep the string */ }
  }
  const headers = res.headers as Record<string, unknown> | undefined;
  const etag = typeof headers?.etag === 'string' ? headers.etag : null;
  return { value: value as T, etag };
}

/** Optional flags for `listAll`. */
export interface ListAllOptions {
  /** Request `x-tinycloud-list-entries: true` when supported by the SDK/node (metadata-rich listing). */
  entries?: boolean;
}

/** Full listing under a prefix. TC-719: cursors don't advance on production — never rely on them. */
export async function listAll(kv: KV, prefix: string, options?: ListAllOptions): Promise<string[]> {
  const listOptions = options?.entries
    ? ({ prefix, entries: true } as Parameters<KV['list']>[0])
    : { prefix };
  const r = (await readRetry(() => kv.list(listOptions))) as ResultLike<KVListResponse>;
  const data = unwrap(r, `list ${prefix}`);
  return data?.keys ?? [];
}

interface KVChangeEntry {
  key: string;
  deleted: boolean;
}

interface KVChangesPage {
  changes: KVChangeEntry[];
  more: boolean;
  cursor: string;
}

type KVWithChanges = KV & {
  changes?: (options: { prefix: string; cursor?: string; limit?: number }) => Promise<ResultLike<KVChangesPage>>;
};

export interface PrefixSyncState {
  cursor?: string;
  live?: Set<string>;
  changesUnavailable?: boolean;
}

export interface PrefixSyncResult {
  keys: string[];
  mode: 'changes' | 'list';
  nextCursor?: string;
  nextLive?: Set<string>;
  reset?: boolean;
  changesUnavailable?: boolean;
}

const REVOKED_SYNC_CODES = new Set(['AUTH_DELEGATION_REVOKED', 'AUTH_DELEGATION_ANCESTOR_REVOKED']);
const FALLBACK_SYNC_CODES = new Set(['AUTH_UNAUTHORIZED', 'INVALID_INPUT', 'KV_NOT_FOUND', 'NOT_IMPLEMENTED']);
const MAX_CHANGES_PAGES = 100;

function isChangesResetError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: unknown; status?: unknown; meta?: { status?: unknown } };
  return e.code === 'KV_SYNC_RESET_REQUIRED' || e.status === 410 || e.meta?.status === 410;
}

function isChangesUnavailableError(error: unknown): boolean {
  if (isInvocationTimeRefusal(error) || !error || typeof error !== 'object') return false;
  const e = error as { code?: unknown; status?: unknown; message?: unknown; meta?: { status?: unknown } };
  if (typeof e.code === 'string' && REVOKED_SYNC_CODES.has(e.code)) return false;
  const status = typeof e.status === 'number' ? e.status : typeof e.meta?.status === 'number' ? e.meta.status : undefined;
  if (status === 400 || status === 404 || status === 405 || status === 501) return true;
  if (typeof e.code === 'string' && FALLBACK_SYNC_CODES.has(e.code)) return true;
  return e.code === 'NETWORK_ERROR' && typeof e.message === 'string' && /tinycloud\.kv\/sync/i.test(e.message);
}

function listFallbackResult(keys: string[], extra: { reset?: boolean; changesUnavailable?: boolean }): PrefixSyncResult {
  // Preserve `listAll`'s return shape without throwing `new Set(keys)` inside `syncPrefix`
  // when a caller's KV double/fixture returns a non-iterable `keys` payload.
  return {
    keys,
    mode: 'list',
    ...(Array.isArray(keys) ? { nextLive: new Set(keys) } : {}),
    ...extra,
  };
}

/**
 * Incrementally sync a prefix with cursor-based `kv.changes()` (`tinycloud.kv/sync`), falling back to
 * `listAll(kv, prefix, { entries: true })` when `changes()` is absent, unsupported, lacks `tinycloud.kv/sync`,
 * or requires a reset (410). Never masks delegation revocation or invocation-time refusals.
 *
 * Callers commit `nextCursor` (and `nextLive` when `trackLive` is true) only after applying `keys`.
 */
export async function syncPrefix(
  kv: KV,
  prefix: string,
  state: PrefixSyncState | undefined,
  options: { trackLive?: boolean; limit?: number } = {},
): Promise<PrefixSyncResult> {
  const changesFn = (kv as KVWithChanges).changes;
  if (state?.changesUnavailable || typeof changesFn !== 'function') {
    const keys = await listAll(kv, prefix, { entries: true });
    return listFallbackResult(keys, { changesUnavailable: true });
  }

  let cursor = state?.cursor;
  const live = options.trackLive && cursor !== undefined && state?.live ? new Set(state.live) : options.trackLive ? new Set<string>() : undefined;
  const changed = new Set<string>();
  const deleted = new Set<string>();

  for (let page = 0; page < MAX_CHANGES_PAGES; page++) {
    let r: ResultLike<KVChangesPage>;
    try {
      r = await readRetry(() => changesFn.call(kv, {
        prefix,
        ...(cursor === undefined ? {} : { cursor }),
        ...(options.limit === undefined ? {} : { limit: options.limit }),
      }));
    } catch (error) {
      if (isChangesResetError(error)) {
        const keys = await listAll(kv, prefix, { entries: true });
        return listFallbackResult(keys, { reset: true });
      }
      if (isChangesUnavailableError(error)) {
        const keys = await listAll(kv, prefix, { entries: true });
        return listFallbackResult(keys, { changesUnavailable: true });
      }
      throw error;
    }

    if (r && typeof r === 'object' && r.ok === false) {
      if (isChangesResetError(r.error)) {
        const keys = await listAll(kv, prefix, { entries: true });
        return listFallbackResult(keys, { reset: true });
      }
      if (isChangesUnavailableError(r.error)) {
        const keys = await listAll(kv, prefix, { entries: true });
        return listFallbackResult(keys, { changesUnavailable: true });
      }
      unwrap(r, `changes ${prefix}`);
    }

    const data = unwrap(r, `changes ${prefix}`);
    if (!data || !Array.isArray(data.changes) || typeof data.cursor !== 'string' || typeof data.more !== 'boolean') {
      const keys = await listAll(kv, prefix, { entries: true });
      return listFallbackResult(keys, { changesUnavailable: true });
    }

    for (const change of data.changes) {
      if (!change.key.startsWith(prefix)) continue;
      if (change.deleted) {
        live?.delete(change.key);
        changed.delete(change.key);
        deleted.add(change.key);
      } else {
        live?.add(change.key);
        deleted.delete(change.key);
        changed.add(change.key);
      }
    }

    const previousCursor = cursor;
    cursor = data.cursor;
    if (!data.more || (data.changes.length === 0 && cursor === previousCursor)) break;
  }

  return {
    keys: live ? [...live] : [...changed],
    mode: 'changes',
    nextCursor: cursor,
    ...(live ? { nextLive: live } : {}),
  };
}

/** Delete, retrying transient failures. Not found after a failed attempt means that attempt landed. */
export async function del(kv: KV, key: string): Promise<void> {
  let failed = false;
  for (let attempt = 1; ; attempt++) {
    let r: ResultLike<unknown>;
    try { r = (await kv.delete(key, FULL)) as ResultLike<unknown>; } catch (error) {
      if (!transientWrite(error) || attempt >= writeRetry.attempts) throw error;
      failed = true; await backoff(attempt); continue;
    }
    if (r && typeof r === 'object' && r.ok === false) {
      if (failed && isNotFoundError(r.error)) return;
      if (transientWrite(r.error) && attempt < writeRetry.attempts) { failed = true; await backoff(attempt); continue; }
    }
    unwrap(r, `del ${key}`);
    return;
  }
}

/**
 * Delete every key under `prefix`. A node may answer a list with one truncated page, so re-list after each pass
 * until the prefix is empty. False when keys remain after `passes`; the caller keeps its cleanup retryable.
 */
export async function deleteAll(kv: KV, prefix: string, passes = 64): Promise<boolean> {
  for (let pass = 0; pass < passes; pass++) {
    const keys = await listAll(kv, prefix);
    if (keys.length === 0) return true;
    for (const key of keys) {
      if (!key.startsWith(prefix)) throw new CourierError('bad-mailbox', 'The node listed a key outside the requested prefix.');
      await del(kv, key);
    }
  }
  return false;
}

/** Unconditional put, for single-writer copies such as `me/mirror/` tasks. Idempotent, so transient failures are retried. */
export async function putOverwrite(kv: KV, key: string, value: unknown): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const outcome = await attemptPut(kv, key, value, {});
    if ('unknown' in outcome) {
      if (attempt < writeRetry.attempts) { await backoff(attempt); continue; }
      if (outcome.unknown instanceof Error) throw outcome.unknown;
      unwrap({ ok: false, error: outcome.unknown as ResultLike<unknown>['error'] }, `put ${key}`);
    }
    unwrap((outcome as { r: ResultLike<KVResponse<void>> }).r, `put ${key}`);
    return;
  }
}
