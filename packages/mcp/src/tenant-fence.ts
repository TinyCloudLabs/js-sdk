import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Orders account erasure against every other writer of a tenant directory.
 *
 * Work that can write tenant state (a request, a poll tick, an idle sweep, a native grant admission) runs in a
 * scope. A scope records the erase generation it started in and the tenant roots it has written to. Before its
 * first write to a root it calls `touch`, which refuses when the root is being erased, or when an erase finished
 * after the scope started (its reads may predate the erase, so nothing it read may be written back).
 *
 * An erase fences its roots, waits for every scope that already touched one to finish, deletes, then releases.
 * A scope that touched a root before the fence is let finish; nothing new can start writing. No marker is left
 * behind: a client that is still authorised starts a new scope after the erase and reconnects fresh.
 */
export class TenantFencedError extends Error {
  constructor() {
    super("The tenant state is being erased.");
    this.name = "TenantFencedError";
  }
}

interface Scope {
  readonly since: number;
  readonly held: Set<string>;
  closed: boolean;
}

const TENANT_ROOT = /^(.*\/(?:(?:native-)?tenants\/[0-9a-f]{64}(?:[0-9a-f]{64})?|closed-tenants\/[0-9a-f]{64,128}\.[0-9]{13}\.[0-9a-f]{8}))(?:\/|$)/;
/** Erased roots remembered; beyond it, older scopes are refused for every root (fail closed). */
const MAX_REMEMBERED_ERASES = 1024;

export class TenantFence {
  readonly #scopes = new AsyncLocalStorage<Scope>();
  readonly #fenced = new Set<string>();
  readonly #holders = new Map<string, Set<Scope>>();
  readonly #waiters = new Map<string, Array<() => void>>();
  readonly #erased = new Map<string, number>();
  #generation = 0;
  #floor = 0;

  /** Generation that a scope started now would record. */
  get generation(): number {
    return this.#scopes.getStore()?.since ?? this.#generation;
  }

  /**
   * Run `work` in a scope. Inside an existing scope it joins that one, unless `fresh` (timers inherit the
   * creating scope through async context, which they must not) or `since` is given.
   */
  async scope<T>(work: () => Promise<T>, options: { readonly fresh?: boolean; readonly since?: number } = {}): Promise<T> {
    if (this.#scopes.getStore() !== undefined && options.fresh !== true && options.since === undefined) return work();
    const open = this.open(options.since);
    try {
      return await open.run(work);
    } finally {
      open.close();
    }
  }

  /**
   * A scope whose end the caller controls, for work that outlives the function that started it (a streamed
   * response). `close` must be called once, after the last write.
   */
  open(since: number = this.#generation): { run: <T>(work: () => Promise<T>) => Promise<T>; close: () => void } {
    const scope: Scope = { since, held: new Set(), closed: false };
    return {
      run: (work) => this.#scopes.run(scope, work),
      close: () => {
        scope.closed = true;
        for (const root of scope.held) this.#leave(root, scope);
        scope.held.clear();
      },
    };
  }

  /**
   * Run shared work that can outlive the scope that started it (a single-flight another caller may join) in a
   * scope of its own. It is dated like its starter and holds the roots its starter holds, so an erase waits for it
   * exactly as it waits for the starter, and it ends when the work does, not when the starter's request does.
   */
  async detach<T>(work: () => Promise<T>): Promise<T> {
    const parent = this.#scopes.getStore();
    const scope: Scope = { since: parent?.since ?? this.#generation, held: new Set(), closed: false };
    if (parent !== undefined && !parent.closed) {
      for (const root of parent.held) {
        scope.held.add(root);
        let holders = this.#holders.get(root);
        if (holders === undefined) this.#holders.set(root, holders = new Set());
        holders.add(scope);
      }
    }
    try {
      return await this.#scopes.run(scope, work);
    } finally {
      scope.closed = true;
      for (const root of scope.held) this.#leave(root, scope);
      scope.held.clear();
    }
  }

  /** Called before the current scope's writes to `root`. Throws `TenantFencedError` when they must not happen. */
  touch(root: string): void {
    const scope = this.#scopes.getStore();
    if (scope?.held.has(root) === true) return;
    if (scope?.closed === true) throw new TenantFencedError();
    if (this.#fenced.has(root)) throw new TenantFencedError();
    if (scope === undefined) return;
    if ((this.#erased.get(root) ?? this.#floor) > scope.since) throw new TenantFencedError();
    scope.held.add(root);
    let holders = this.#holders.get(root);
    if (holders === undefined) this.#holders.set(root, holders = new Set());
    holders.add(scope);
  }

  /** The path's tenant directory, when it is inside one. */
  touchPath(path: string): void {
    const match = TENANT_ROOT.exec(path);
    if (match !== null) this.touch(match[1]!);
  }

  /**
   * Refuse new writers to `roots` and wait for the scopes already writing to them. On timeout the fence is
   * lifted again and the erase must not go on. False at once, changing nothing, when another caller holds a root.
   */
  async fence(roots: readonly string[], timeoutMs: number): Promise<boolean> {
    if (roots.some((root) => this.#fenced.has(root))) return false;
    for (const root of roots) {
      this.#fenced.add(root);
      this.#remember(root);
    }
    const drained = Promise.all(roots.map((root) => this.#drained(root)));
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const ok = await Promise.race([drained.then(() => true as const), timedOut]);
    clearTimeout(timer);
    if (!ok) this.release(roots);
    return ok;
  }

  /** Allow scopes that start from now on to write to `roots` again. Anything that started earlier stays refused. */
  release(roots: readonly string[]): void {
    for (const root of roots) {
      this.#remember(root);
      this.#fenced.delete(root);
    }
  }

  #remember(root: string): void {
    this.#erased.delete(root);
    this.#erased.set(root, ++this.#generation);
    if (this.#erased.size > MAX_REMEMBERED_ERASES) {
      const oldest = this.#erased.entries().next().value as [string, number];
      this.#erased.delete(oldest[0]);
      this.#floor = Math.max(this.#floor, oldest[1]);
    }
  }

  #drained(root: string): Promise<void> {
    if ((this.#holders.get(root)?.size ?? 0) === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const waiting = this.#waiters.get(root) ?? [];
      waiting.push(resolve);
      this.#waiters.set(root, waiting);
    });
  }

  #leave(root: string, scope: Scope): void {
    const holders = this.#holders.get(root);
    if (holders === undefined) return;
    holders.delete(scope);
    if (holders.size > 0) return;
    this.#holders.delete(root);
    for (const resolve of this.#waiters.get(root) ?? []) resolve();
    this.#waiters.delete(root);
  }
}

/** One per process: tenant writers in every hosted surface and the erase endpoint share it. */
export const tenantFence = new TenantFence();
