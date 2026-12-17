import type { FetchFunction } from "./types";
import { verifyResourceDestination, type ResourceDestination, type ResourceNodeInfo } from "./resourceRouting";

/** How long one verified node identity is reused. A rotated node is seen again within this window. */
export const NODE_IDENTITY_CACHE_TTL_MS = 30_000;
/** Hard ceiling on how long a {@link NodeIdentityCache} reuses a verified node identity. */
export const NODE_IDENTITY_CACHE_MAX_TTL_MS = 60_000;

/**
 * Verified public node identities for one client's routed invocations.
 *
 * - Only a completed verification (both `/info` and `/.well-known/tinycloud/node-keys` agreeing with the expected DID)
 *   is kept. Concurrent callers for the same canonical origin and expected DID share one in-flight verification;
 *   failures and unverifiable targets are never stored, and every waiter sees a rejection on failure.
 * - The key is the exact canonical origin and the expected DID. A target whose URL is not a canonical origin is
 *   verified on every call.
 * - The origin and DID come from the caller's routing decision, and a hit skips repeating a check that already passed
 *   within the TTL.
 * - An eviction (or `clear`) drops both cached and in-flight entries and bumps the generation so any verification
 *   started earlier cannot be stored late and later callers start a fresh check.
 */
export interface NodeIdentityCache {
  /** The cached identity for `target`, or a fresh {@link verifyResourceDestination} that is cached on success. */
  verify(target: ResourceDestination, fetchFn: FetchFunction): Promise<ResourceNodeInfo | undefined>;
  /** Drop everything cached or in flight for `target`'s origin, whichever DID it was verified as. */
  evict(target: Pick<ResourceDestination, "url">): void;
  clear(): void;
}

interface Entry {
  readonly origin: string;
  readonly info: ResourceNodeInfo;
  readonly expiresAt: number;
}

interface InFlight {
  readonly origin: string;
  readonly promise: Promise<ResourceNodeInfo | undefined>;
}

function canonicalOrigin(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.origin === url ? url : undefined;
  } catch {
    return undefined;
  }
}

export function createNodeIdentityCache(options: { ttlMs?: number; now?: () => number } = {}): NodeIdentityCache {
  const ttlMs = options.ttlMs ?? NODE_IDENTITY_CACHE_TTL_MS;
  if (!Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > NODE_IDENTITY_CACHE_MAX_TTL_MS) {
    throw new RangeError(`ttlMs must be a positive number <= ${NODE_IDENTITY_CACHE_MAX_TTL_MS}`);
  }
  const now = options.now ?? (() => performance.now());
  const entries = new Map<string, Entry>();
  const inFlight = new Map<string, InFlight>();
  // Bumped by every eviction: a verification that began earlier must not be stored after it.
  let generation = 0;
  const purge = (at: number) => {
    for (const [key, entry] of entries) if (entry.expiresAt <= at) entries.delete(key);
  };
  return {
    verify(target, fetchFn) {
      const origin = target.nodeDid ? canonicalOrigin(target.url) : undefined;
      const key = origin && target.nodeDid ? JSON.stringify([origin, target.nodeDid]) : undefined;
      if (!key || !origin) return verifyResourceDestination(target, fetchFn);
      const held = entries.get(key);
      if (held && now() < held.expiresAt) return Promise.resolve(held.info);
      if (held) entries.delete(key);
      const pending = inFlight.get(key);
      if (pending) return pending.promise;
      const started = generation;
      let flight!: InFlight;
      const promise = verifyResourceDestination(target, fetchFn).then(
        (info) => {
          if (inFlight.get(key) === flight) inFlight.delete(key);
          if (info && started === generation) {
            const at = now();
            purge(at);
            entries.set(key, { origin, info, expiresAt: at + ttlMs });
          }
          return info;
        },
        (error) => {
          if (inFlight.get(key) === flight) inFlight.delete(key);
          throw error;
        },
      );
      flight = { origin, promise };
      inFlight.set(key, flight);
      return promise;
    },
    evict(target) {
      generation++;
      const origin = canonicalOrigin(target.url);
      if (origin === undefined) return;
      for (const [key, entry] of entries) if (entry.origin === origin) entries.delete(key);
      for (const [key, pending] of inFlight) if (pending.origin === origin) inFlight.delete(key);
    },
    clear() {
      generation++;
      entries.clear();
      inFlight.clear();
    },
  };
}
