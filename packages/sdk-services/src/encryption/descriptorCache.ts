/**
 * Memory-only, TTL-bounded cache of network and key descriptors.
 * Concurrent callers can share a pending read; the reuse predicate decides
 * whether a caller can use a settled value.
 *
 * @packageDocumentation
 */

/** Default lifetime of a cached descriptor: five minutes. */
export const DEFAULT_DESCRIPTOR_CACHE_TTL_MS = 5 * 60 * 1000;

export interface DescriptorCacheEntry<T> {
  promise: Promise<T>;
  /** Set once the read settles with a cacheable value. */
  value?: T;
  /** Absent while in flight. */
  expiresAt?: number;
}

/** A configured TTL in milliseconds; anything not finite and positive disables the cache (`0`). */
export const descriptorCacheTtl = (ttl = DEFAULT_DESCRIPTOR_CACHE_TTL_MS): number =>
  ttl > 0 && ttl < Infinity ? ttl : 0;

/** Longest an encrypt may reuse a settled descriptor: one minute. */
export const MAX_ENCRYPT_DESCRIPTOR_CACHE_TTL_MS = 60 * 1000;

/** The configured encrypt reuse window, at most one minute; `0` (the default) reads a descriptor for every encrypt. */
export const encryptDescriptorCacheTtl = (ttl = 0): number =>
  ttl > 0 ? Math.min(ttl, MAX_ENCRYPT_DESCRIPTOR_CACHE_TTL_MS) : 0;

/** The entry under `key` while it is in flight or unexpired; an expired entry is evicted. */
export function freshEntry<E extends DescriptorCacheEntry<unknown>>(
  cache: Map<string, E>,
  key: string,
  now: number,
): E | undefined {
  const entry = cache.get(key);
  if (entry?.expiresAt !== undefined && entry.expiresAt <= now) {
    cache.delete(key);
    return undefined;
  }
  return entry;
}

/**
 * Read `key` through `cache`. A fresh entry `reuse` accepts is shared;
 * otherwise `start()` begins a new read and its entry replaces any old one.
 * A value `keep` accepts then lives `ttl` ms from its arrival; any other
 * value, or a rejection, removes the entry unless it was already
 * invalidated or replaced.
 */
export function cachedRead<T, E extends DescriptorCacheEntry<T>>(
  cache: Map<string, E>,
  key: string,
  ttl: number,
  now: () => number,
  start: () => E,
  keep: (value: T) => boolean = () => true,
  reuse: (entry: E) => boolean = () => true,
): Promise<T> {
  let entry = freshEntry(cache, key, now());
  if (entry === undefined || !reuse(entry)) {
    const created = (entry = start());
    cache.set(key, created);
    const drop = () => {
      if (cache.get(key) === created) cache.delete(key);
    };
    created.promise.then((value) => {
      if (!keep(value)) return drop();
      created.value = value;
      created.expiresAt = now() + ttl;
    }, drop);
  }
  return entry.promise;
}
