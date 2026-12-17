import { describe, expect, test } from "bun:test";
import { createNodeIdentityCache, NODE_IDENTITY_CACHE_MAX_TTL_MS, NODE_IDENTITY_CACHE_TTL_MS } from "./nodeIdentityCache";
import {
  createResourceRoutingFetch,
  failureRetiresNodeIdentity,
  NodeIdentityMismatchError,
  NodeNotRespondingError,
  ResourceNotRoutedError,
  responseRetiresNodeIdentity,
  routeResourceRequest,
} from "./resourceRouting";

const ORIGIN = "https://node.test";
const DID = "did:key:node";
const target = { url: ORIGIN, nodeDid: DID };

function node(options: { infoDid?: string; keysDid?: string } = {}) {
  const requests: string[] = [];
  const fetchFn = async (url: string) => {
    requests.push(url);
    if (url.endsWith("/info")) return Response.json({ nodeId: options.infoDid ?? DID, features: ["f"] });
    return Response.json({ nodeDid: options.keysDid ?? DID });
  };
  return { fetchFn, requests, options };
}

function cache() {
  let at = 0;
  return { cache: createNodeIdentityCache({ now: () => at }), advance: (ms: number) => { at += ms; } };
}

describe("node identity cache", () => {
  test("a verified identity is reused until the TTL, with both endpoints required on a miss", async () => {
    const h = node();
    const { cache: identities, advance } = cache();
    const first = await identities.verify(target, h.fetchFn);
    expect(h.requests.sort()).toEqual([`${ORIGIN}/.well-known/tinycloud/node-keys`, `${ORIGIN}/info`]);
    expect(await identities.verify(target, h.fetchFn)).toBe(first);
    advance(NODE_IDENTITY_CACHE_TTL_MS - 1);
    await identities.verify(target, h.fetchFn);
    expect(h.requests).toHaveLength(2);
    advance(1);
    await identities.verify(target, h.fetchFn);
    expect(h.requests).toHaveLength(4);
  });

  test("a failed verification is never kept, whichever endpoint disagrees", async () => {
    const { cache: identities } = cache();
    for (const options of [{ infoDid: "did:key:other" }, { keysDid: "did:key:other" }]) {
      const h = node(options);
      await expect(identities.verify(target, h.fetchFn)).rejects.toBeInstanceOf(NodeIdentityMismatchError);
      await expect(identities.verify(target, h.fetchFn)).rejects.toBeInstanceOf(NodeIdentityMismatchError);
      expect(h.requests).toHaveLength(4);
    }
  });

  test("the origin and the expected DID are both part of the key", async () => {
    const h = node();
    const { cache: identities } = cache();
    await identities.verify(target, h.fetchFn);
    await expect(identities.verify({ url: ORIGIN, nodeDid: "did:key:other" }, h.fetchFn)).rejects.toBeInstanceOf(NodeIdentityMismatchError);
    await expect(identities.verify({ url: "https://other.test", nodeDid: DID }, h.fetchFn)).resolves.toBeDefined();
    expect(h.requests).toHaveLength(6);
  });

  test.each([
    ["a path", `${ORIGIN}/api`],
    ["a trailing slash", `${ORIGIN}/`],
    ["credentials", "https://user:pass@node.test"],
    ["an uppercase host", "https://NODE.test"],
    ["a query", `${ORIGIN}?x=1`],
  ])("a target that is not an exact canonical origin (%s) is verified every time", async (_label, url) => {
    const requests: string[] = [];
    const fetchFn = async (input: string) => {
      requests.push(input);
      return input.endsWith("/info") ? Response.json({ nodeId: DID }) : Response.json({ nodeDid: DID });
    };
    const { cache: identities } = cache();
    await identities.verify({ url, nodeDid: DID }, fetchFn);
    await identities.verify({ url, nodeDid: DID }, fetchFn);
    expect(requests).toHaveLength(4);
  });

  test("a target without an expected DID is never verified or kept", async () => {
    const h = node();
    const { cache: identities } = cache();
    expect(await identities.verify({ url: ORIGIN }, h.fetchFn)).toBeUndefined();
    expect(h.requests).toEqual([]);
  });

  test("eviction drops every DID of that origin and only that origin", async () => {
    const h = node();
    const { cache: identities } = cache();
    await identities.verify(target, h.fetchFn);
    await identities.verify({ url: "https://other.test", nodeDid: DID }, h.fetchFn);
    identities.evict({ url: ORIGIN });
    await identities.verify(target, h.fetchFn);
    await identities.verify({ url: "https://other.test", nodeDid: DID }, h.fetchFn);
    expect(h.requests).toHaveLength(6);
  });

  test("a verification that began before an eviction is not stored", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const requests: string[] = [];
    const fetchFn = async (url: string) => {
      requests.push(url);
      await gate;
      return url.endsWith("/info") ? Response.json({ nodeId: DID }) : Response.json({ nodeDid: DID });
    };
    const { cache: identities } = cache();
    const pending = identities.verify(target, fetchFn);
    identities.evict({ url: ORIGIN });
    release();
    await pending;
    await identities.verify(target, fetchFn);
    expect(requests).toHaveLength(4);
  });

  test("concurrent verifications for the same canonical origin and DID share one in-flight request", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const requests: string[] = [];
    const fetchFn = async (url: string) => {
      requests.push(url);
      await gate;
      return url.endsWith("/info") ? Response.json({ nodeId: DID, features: ["f"] }) : Response.json({ nodeDid: DID });
    };
    const { cache: identities } = cache();
    const first = identities.verify(target, fetchFn);
    const second = identities.verify(target, fetchFn);
    const third = identities.verify(target, fetchFn);
    release();
    const results = await Promise.all([first, second, third]);
    expect(results[0]).toBeDefined();
    expect(results[1]).toBe(results[0]);
    expect(results[2]).toBe(results[0]);
    expect(requests).toHaveLength(2);
  });

  test("concurrent verifications for different origins, DIDs, or non-canonical URLs do not share in-flight requests", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const requests: string[] = [];
    const fetchFn = async (url: string) => {
      requests.push(url);
      await gate;
      return url.endsWith("/info") ? Response.json({ nodeId: DID }) : Response.json({ nodeDid: DID });
    };
    const { cache: identities } = cache();
    const a = identities.verify({ url: ORIGIN, nodeDid: DID }, fetchFn);
    const b = identities.verify({ url: "https://other.test", nodeDid: DID }, fetchFn);
    const c = identities.verify({ url: ORIGIN, nodeDid: "did:key:other" }, fetchFn).catch((e: unknown) => e);
    const d1 = identities.verify({ url: `${ORIGIN}/`, nodeDid: DID }, fetchFn);
    const d2 = identities.verify({ url: `${ORIGIN}/`, nodeDid: DID }, fetchFn);
    release();
    expect(await a).toBeDefined();
    expect(await b).toBeDefined();
    expect(await c).toBeInstanceOf(NodeIdentityMismatchError);
    expect(await d1).toBeDefined();
    expect(await d2).toBeDefined();
    expect(requests).toHaveLength(10);
  });

  test("a failed in-flight verification fails closed for all waiters and is never stored", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const requests: string[] = [];
    let mismatch = true;
    const fetchFn = async (url: string) => {
      requests.push(url);
      await gate;
      const did = mismatch && url.endsWith("/node-keys") ? "did:key:other" : DID;
      return url.endsWith("/info") ? Response.json({ nodeId: DID }) : Response.json({ nodeDid: did });
    };
    const { cache: identities } = cache();
    const waiters = [identities.verify(target, fetchFn), identities.verify(target, fetchFn)];
    release();
    const outcomes = await Promise.all(waiters.map((p) => p.catch((e: unknown) => e)));
    expect(outcomes[0]).toBeInstanceOf(NodeIdentityMismatchError);
    expect(outcomes[1]).toBeInstanceOf(NodeIdentityMismatchError);
    expect(requests).toHaveLength(2);
    mismatch = false;
    await expect(identities.verify(target, fetchFn)).resolves.toBeDefined();
    expect(requests).toHaveLength(4);
  });

  test.each(["evict", "clear"] as const)("%s during an in-flight verification drops it so subsequent callers start fresh", async (action) => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const requests: string[] = [];
    let call = 0;
    const fetchFn = async (url: string) => {
      const idx = ++call;
      requests.push(url);
      if (idx <= 2) await firstGate;
      return url.endsWith("/info") ? Response.json({ nodeId: DID }) : Response.json({ nodeDid: DID });
    };
    const { cache: identities } = cache();
    const first = identities.verify(target, fetchFn);
    if (action === "evict") identities.evict({ url: ORIGIN });
    else identities.clear();
    const second = identities.verify(target, fetchFn);
    await expect(second).resolves.toBeDefined();
    expect(requests).toHaveLength(4);
    releaseFirst();
    await expect(first).resolves.toBeDefined();
    // Second's fresh result is cached; subsequent call hits cache without extra fetches.
    await expect(identities.verify(target, fetchFn)).resolves.toBeDefined();
    expect(requests).toHaveLength(4);
  });

  test("clear drops everything", async () => {
    const h = node();
    const { cache: identities } = cache();
    await identities.verify(target, h.fetchFn);
    identities.clear();
    await identities.verify(target, h.fetchFn);
    expect(h.requests).toHaveLength(4);
  });

  test("enforces finite positive upper ceiling on ttlMs", () => {
    expect(NODE_IDENTITY_CACHE_MAX_TTL_MS).toBe(60_000);
    expect(() => createNodeIdentityCache({ ttlMs: NODE_IDENTITY_CACHE_MAX_TTL_MS + 1 })).toThrow(RangeError);
    expect(() => createNodeIdentityCache({ ttlMs: 0 })).toThrow(RangeError);
    expect(() => createNodeIdentityCache({ ttlMs: -1 })).toThrow(RangeError);
    expect(() => createNodeIdentityCache({ ttlMs: Number.NaN })).toThrow(RangeError);
    expect(() => createNodeIdentityCache({ ttlMs: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => createNodeIdentityCache({ ttlMs: NODE_IDENTITY_CACHE_MAX_TTL_MS })).not.toThrow();
    expect(() => createNodeIdentityCache({ ttlMs: 15_000 })).not.toThrow();
  });
});

describe("which failures are evidence against a node", () => {
  test("only the typed node failures", () => {
    expect(failureRetiresNodeIdentity(new NodeNotRespondingError([ORIGIN]))).toBe(true);
    expect(failureRetiresNodeIdentity(new NodeIdentityMismatchError(ORIGIN, DID))).toBe(true);
    expect(failureRetiresNodeIdentity(Object.assign(new Error("denied"), { code: "node_registry_entry_exists" }))).toBe(true);
    for (const code of ["registry_unavailable", "node_not_found", "RESOURCE_NOT_ROUTED", "PARTIAL_NODE_WRITE", "AUTH_EXPIRED"]) {
      expect(failureRetiresNodeIdentity(Object.assign(new Error("x"), { code }))).toBe(false);
    }
    expect(failureRetiresNodeIdentity(new DOMException("aborted", "AbortError"))).toBe(false);
    expect(failureRetiresNodeIdentity(new Error("plain"))).toBe(false);
  });

  test("responseRetiresNodeIdentity matches redirects, misdirects, audience refusals, and registry_hosting_denied", async () => {
    expect(await responseRetiresNodeIdentity(new Response("registry_hosting_denied: moved", { status: 403 }))).toBe(true);
    expect(await responseRetiresNodeIdentity(new Response("Invocation audience mismatch", { status: 401 }))).toBe(true);
    expect(await responseRetiresNodeIdentity(new Response("Invalid audience", { status: 403 }))).toBe(true);
    expect(await responseRetiresNodeIdentity(new Response("Misdirected", { status: 421 }))).toBe(true);
    expect(await responseRetiresNodeIdentity(new Response("", { status: 302 }))).toBe(true);
    expect(await responseRetiresNodeIdentity(new Response("Unauthorized", { status: 401 }))).toBe(false);
    expect(await responseRetiresNodeIdentity(new Response("Forbidden", { status: 403 }))).toBe(false);
    expect(await responseRetiresNodeIdentity(new Response("Key not found: a", { status: 404 }))).toBe(false);
    expect(await responseRetiresNodeIdentity(new Response("Internal error", { status: 500 }))).toBe(false);
    expect(await responseRetiresNodeIdentity(new Response("ok", { status: 200 }))).toBe(false);
  });
});

describe("routeResourceRequest read invalidation and retry", () => {
  const resource = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";

  test("routine 404 missing-key and missing-database responses do not invalidate or retry", async () => {
    for (const body of ["Key not found: notes/missing", "Database not found"]) {
      let resolves = 0;
      let sends = 0;
      let invalidations = 0;
      const response = await routeResourceRequest(
        [{ resource, access: "read" }],
        {
          resolveResource: async () => { resolves++; return [target]; },
          invalidateRoute: () => { invalidations++; return true; },
        },
        async () => { sends++; return new Response(body, { status: 404 }); },
        { dataRead: true },
      );
      expect(response.status).toBe(404);
      expect(await response.text()).toBe(body);
      expect({ resolves, sends, invalidations }).toEqual({ resolves: 1, sends: 1, invalidations: 0 });
    }
  });

  test("stale cached target causing ResourceNotRoutedError invalidates and retries once", async () => {
    const freshTarget = { url: "https://node-b.test", nodeDid: "did:key:node-b" };
    let resolves = 0;
    let invalidations = 0;
    let invalidatedTargets: readonly { url: string; nodeDid?: string }[] = [];
    const response = await routeResourceRequest(
      [{ resource, access: "read" }],
      {
        resolveResource: async () => {
          resolves++;
          return resolves === 1 ? [target] : [freshTarget];
        },
        invalidateRoute: (_resources, targets) => {
          invalidations++;
          invalidatedTargets = targets;
          return true;
        },
      },
      async (dest) => new Response(dest.url, { status: 200 }),
      { dataRead: true, nodeDid: freshTarget.nodeDid },
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(freshTarget.url);
    expect({ resolves, invalidations }).toEqual({ resolves: 2, invalidations: 1 });
    expect(invalidatedTargets).toEqual([target]);

    // Bounded to 1 retry if the refreshed route still cannot satisfy nodeDid.
    let failResolves = 0;
    let failInvalidations = 0;
    await expect(routeResourceRequest(
      [{ resource, access: "read" }],
      {
        resolveResource: async () => { failResolves++; return [target]; },
        invalidateRoute: () => { failInvalidations++; return true; },
      },
      async () => new Response("ok", { status: 200 }),
      { dataRead: true, nodeDid: freshTarget.nodeDid },
    )).rejects.toBeInstanceOf(ResourceNotRoutedError);
    expect({ failResolves, failInvalidations }).toEqual({ failResolves: 2, failInvalidations: 1 });
  });
});

describe("routed invocations report node failures to the cache", () => {
  const resource = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";
  const authorization = ["h", btoa(JSON.stringify({ iss: "did:key:s", att: { [`${resource}/kv/a`]: { "tinycloud.kv/get": [{}] } } })), "s"].join(".");

  function routed(invoke: (signal: AbortSignal | undefined) => Promise<Response>) {
    const identities = createNodeIdentityCache();
    const retired: string[] = [];
    let identityRequests = 0;
    const fetchFn = createResourceRoutingFetch(async (url, init) => {
      if (url.endsWith("/info") || url.endsWith("/node-keys")) {
        identityRequests += 1;
        return url.endsWith("/info") ? Response.json({ nodeId: DID }) : Response.json({ nodeDid: DID });
      }
      return invoke(init?.signal ?? undefined);
    }, {
      resolveResource: async () => [target],
      bindAudience: async (value) => value,
      verifyDestination: (destination) => identities.verify(destination, globalThis.fetch),
      retireDestination: (destination) => { retired.push(destination.url); identities.evict(destination); },
    });
    return { fetchFn, retired, identityRequests: () => identityRequests };
  }
  const post = (fetchFn: ReturnType<typeof routed>["fetchFn"], signal?: AbortSignal) =>
    fetchFn("https://stale.invalid/invoke", { method: "POST", headers: { Authorization: authorization }, ...(signal ? { signal } : {}) });

  test("a transport failure retires the destination; a caller's cancellation does not", async () => {
    const original = globalThis.fetch;
    try {
      const failing = routed(async () => { throw new TypeError("connection reset"); });
      globalThis.fetch = (async (url: string) => (url.endsWith("/info") ? Response.json({ nodeId: DID }) : Response.json({ nodeDid: DID }))) as typeof fetch;
      await expect(post(failing.fetchFn)).rejects.toBeInstanceOf(NodeNotRespondingError);
      expect(failing.retired).toEqual([ORIGIN]);

      const controller = new AbortController();
      const cancelled = routed(async () => { controller.abort(); throw new DOMException("aborted", "AbortError"); });
      await expect(post(cancelled.fetchFn, controller.signal)).rejects.toThrow();
      expect(cancelled.retired).toEqual([]);
    } finally {
      globalThis.fetch = original;
    }
  });
});
