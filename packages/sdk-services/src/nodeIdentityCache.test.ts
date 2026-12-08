import { describe, expect, test } from "bun:test";
import { createNodeIdentityCache, NODE_IDENTITY_CACHE_TTL_MS } from "./nodeIdentityCache";
import { createResourceRoutingFetch, failureRetiresNodeIdentity, NodeIdentityMismatchError, NodeNotRespondingError } from "./resourceRouting";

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

  test("concurrent verifications are not shared, so one caller's abort cannot fail another", async () => {
    const h = node();
    const { cache: identities } = cache();
    await Promise.all([identities.verify(target, h.fetchFn), identities.verify(target, h.fetchFn)]);
    expect(h.requests).toHaveLength(4);
  });

  test("clear drops everything", async () => {
    const h = node();
    const { cache: identities } = cache();
    await identities.verify(target, h.fetchFn);
    identities.clear();
    await identities.verify(target, h.fetchFn);
    expect(h.requests).toHaveLength(4);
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
