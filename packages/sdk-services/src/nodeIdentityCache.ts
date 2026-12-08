import type { FetchFunction } from "./types";
import { verifyResourceDestination, type ResourceDestination, type ResourceNodeInfo } from "./resourceRouting";

/** How long one verified node identity is reused. A rotated node is seen again within this window. */
export const NODE_IDENTITY_CACHE_TTL_MS = 30_000;

/**
 * Verified public node identities for one client's routed invocations.
 *
 * - Only a completed verification (both `/info` and `/.well-known/tinycloud/node-keys` agreeing with the expected DID)
 *   is kept. Failures, in-flight requests and unverifiable targets are never kept or shared.
 * - The key is the exact canonical origin and the expected DID. A target whose URL is not a canonical origin is
 *   verified on every call.
 * - Nothing here widens trust: the origin and DID still come from the caller's routing decision, and a hit only skips a
 *   repeat of a check that already passed within the TTL.
 * - An eviction (or `clear`) also discards any verification that was already in flight, so it cannot be stored late.
 */
export interface NodeIdentityCache {
  /** The cached identity for `target`, or a fresh {@link verifyResourceDestination} that is cached on success. */
  verify(target: ResourceDestination, fetchFn: FetchFunction): Promise<ResourceNodeInfo | undefined>;
  /** Drop everything cached for `target`'s origin, whichever DID it was verified as. */
  evict(target: Pick<ResourceDestination, "url">): void;
  clear(): void;
}

interface Entry {
  readonly origin: string;
  readonly info: ResourceNodeInfo;
  readonly expiresAt: number;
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
  const now = options.now ?? (() => performance.now());
  const entries = new Map<string, Entry>();
  // Bumped by every eviction: a verification that began earlier must not be stored after it.
  let generation = 0;
  const purge = (at: number) => {
    for (const [key, entry] of entries) if (entry.expiresAt <= at) entries.delete(key);
  };
  return {
    async verify(target, fetchFn) {
      const origin = target.nodeDid ? canonicalOrigin(target.url) : undefined;
      const key = origin && target.nodeDid ? JSON.stringify([origin, target.nodeDid]) : undefined;
      if (key) {
        const held = entries.get(key);
        if (held && now() < held.expiresAt) return held.info;
        if (held) entries.delete(key);
      }
      const started = generation;
      const info = await verifyResourceDestination(target, fetchFn);
      if (key && origin && info && started === generation) {
        purge(now());
        entries.set(key, { origin, info, expiresAt: now() + ttlMs });
      }
      return info;
    },
    evict(target) {
      generation++;
      const origin = canonicalOrigin(target.url);
      if (origin === undefined) return;
      for (const [key, entry] of entries) if (entry.origin === origin) entries.delete(key);
    },
    clear() {
      generation++;
      entries.clear();
    },
  };
}
