import {
  NodeIdentityMismatchError,
  NodeNotRespondingError,
  verifyResourceDestination,
  type ResourceDestination,
  type ResourceNodeInfo,
} from "./resourceRouting";
import { NODE_IDENTITY_CACHE_TTL_MS } from "./nodeIdentityCache";
import type { FetchFunction } from "./types";

/**
 * Short-lived memory of hosts that did not respond, so the next request tries the
 * others first. It only reorders: a host is never dropped from or added to a
 * routing decision, and a remembered host is still tried after the others.
 */
export interface HostHealthMemory {
  markUnreachable(url: string): void;
  markReachable(url: string): void;
  isUnreachable(url: string): boolean;
  clear(): void;
}

export function createHostHealthMemory(options: { ttlMs?: number; now?: () => number } = {}): HostHealthMemory {
  const ttlMs = options.ttlMs ?? NODE_IDENTITY_CACHE_TTL_MS;
  const now = options.now ?? (() => performance.now());
  const until = new Map<string, number>();
  return {
    markUnreachable(url) {
      until.set(url, now() + ttlMs);
    },
    markReachable(url) {
      until.delete(url);
    },
    isUnreachable(url) {
      const expiry = until.get(url);
      if (expiry === undefined) return false;
      if (now() < expiry) return true;
      until.delete(url);
      return false;
    },
    clear() {
      until.clear();
    },
  };
}

/**
 * Order `targets` for trying: urls in `preferred` (e.g. the latency ranking measured
 * at sign-in) first in that order, then the rest in their given order; hosts the
 * memory reports unreachable move to the end. The result has exactly the input targets.
 */
export function orderResourceDestinations<T extends Pick<ResourceDestination, "url">>(
  targets: readonly T[],
  preferred: readonly string[] = [],
  health?: Pick<HostHealthMemory, "isUnreachable">,
): T[] {
  const rank = (target: T) => {
    const index = preferred.indexOf(target.url);
    return index === -1 ? preferred.length : index;
  };
  return targets
    .map((target, index) => ({ target, index, rank: rank(target), down: health?.isUnreachable(target.url) ? 1 : 0 }))
    .sort((a, b) => a.down - b.down || a.rank - b.rank || a.index - b.index)
    .map(({ target }) => target);
}

/**
 * The first of `targets` (tried in order) whose public node identity verifies.
 * When none does, a registry identity mismatch is reported over unreachability.
 */
export async function firstVerifiedDestination<T extends ResourceDestination>(
  targets: readonly T[],
  verify: (target: T) => Promise<ResourceNodeInfo | void | undefined> = (target) => verifyResourceDestination(target, globalThis.fetch.bind(globalThis)),
  health?: Pick<HostHealthMemory, "markUnreachable" | "markReachable">,
): Promise<{ target: T; info?: ResourceNodeInfo }> {
  let mismatch: NodeIdentityMismatchError | undefined;
  let failure: unknown;
  for (const target of targets) {
    try {
      const info = await verify(target);
      health?.markReachable(target.url);
      return info ? { target, info } : { target };
    } catch (error) {
      if (error instanceof NodeIdentityMismatchError) mismatch ??= error;
      else if (error instanceof NodeNotRespondingError) health?.markUnreachable(target.url);
      else throw error;
      failure ??= error;
    }
  }
  if (mismatch) throw mismatch;
  throw new NodeNotRespondingError(targets.map(({ url }) => url), failure);
}
