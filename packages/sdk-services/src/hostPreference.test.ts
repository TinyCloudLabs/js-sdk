import { describe, expect, test } from "bun:test";
import { createHostHealthMemory, firstVerifiedDestination, orderResourceDestinations } from "./hostPreference";
import {
  KV_HOST_REPLICATION_FEATURE,
  NodeIdentityMismatchError,
  NodeNotRespondingError,
  PartialNodeWriteError,
  routeResourceRequest,
  type ResourceDestination,
} from "./resourceRouting";

const space = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";
const a = { url: "https://a.fixture.invalid", nodeDid: "did:key:a" };
const b = { url: "https://b.fixture.invalid", nodeDid: "did:key:b" };
const c = { url: "https://c.fixture.invalid", nodeDid: "did:key:c" };

describe("host health memory", () => {
  test("remembers an unreachable host until the window ends or it responds", () => {
    let now = 0;
    const memory = createHostHealthMemory({ ttlMs: 30_000, now: () => now });
    memory.markUnreachable(a.url);
    expect(memory.isUnreachable(a.url)).toBe(true);
    expect(memory.isUnreachable(b.url)).toBe(false);
    now = 29_999;
    expect(memory.isUnreachable(a.url)).toBe(true);
    now = 30_000;
    expect(memory.isUnreachable(a.url)).toBe(false);
    memory.markUnreachable(a.url);
    memory.markReachable(a.url);
    expect(memory.isUnreachable(a.url)).toBe(false);
    memory.markUnreachable(b.url);
    memory.clear();
    expect(memory.isUnreachable(b.url)).toBe(false);
  });
});

describe("orderResourceDestinations", () => {
  test("prefers the measured ranking, keeps record order for unranked hosts and demotes unreachable ones", () => {
    expect(orderResourceDestinations([a, b, c], [c.url, a.url])).toEqual([c, a, b]);
    expect(orderResourceDestinations([a, b, c], [])).toEqual([a, b, c]);
    const memory = createHostHealthMemory();
    memory.markUnreachable(c.url);
    expect(orderResourceDestinations([a, b, c], [c.url, a.url], memory)).toEqual([a, b, c]);
  });

  test("never adds a ranked url that the record does not list", () => {
    expect(orderResourceDestinations([a, b], ["https://other.fixture.invalid", b.url])).toEqual([b, a]);
  });
});

describe("firstVerifiedDestination", () => {
  test("skips an unreachable destination and remembers it", async () => {
    const memory = createHostHealthMemory();
    const tried: string[] = [];
    const result = await firstVerifiedDestination([a, b], async (target) => {
      tried.push(target.url);
      if (target === a) throw new NodeNotRespondingError([a.url]);
      return { nodeId: target.nodeDid };
    }, memory);
    expect(result).toEqual({ target: b, info: { nodeId: b.nodeDid } });
    expect(tried).toEqual([a.url, b.url]);
    expect(memory.isUnreachable(a.url)).toBe(true);
  });

  test("reports unreachability of every destination", async () => {
    const error = await firstVerifiedDestination([a, b], async (target) => {
      throw new NodeNotRespondingError([target.url]);
    }).catch((e) => e);
    expect(error).toBeInstanceOf(NodeNotRespondingError);
    expect((error as NodeNotRespondingError).hosts).toEqual([a.url, b.url]);
  });

  test("reports an identity mismatch over unreachability", async () => {
    const error = await firstVerifiedDestination([a, b], async (target) => {
      if (target === a) throw new NodeNotRespondingError([a.url]);
      throw new NodeIdentityMismatchError(b.url, b.nodeDid, "did:key:other");
    }).catch((e) => e);
    expect(error).toBeInstanceOf(NodeIdentityMismatchError);
  });

  test("does not swallow unrelated errors", async () => {
    const boom = new Error("boom");
    await expect(firstVerifiedDestination([a, b], async () => { throw boom; })).rejects.toBe(boom);
  });
});

describe("routeResourceRequest destination preference", () => {
  const ok = () => new Response("ok", { status: 200 });

  test("tries the preferred order and remembers hosts that did not respond", async () => {
    const memory = createHostHealthMemory();
    const routing = {
      resolveResource: async () => [a, b, c],
      orderDestinations: (targets: readonly ResourceDestination[]) => orderResourceDestinations(targets, [c.url, b.url, a.url], memory),
      observeDestination: (target: ResourceDestination, responded: boolean) =>
        responded ? memory.markReachable(target.url) : memory.markUnreachable(target.url),
    };
    const tried: string[] = [];
    const send = async (target: ResourceDestination) => {
      tried.push(target.url);
      if (target.url === c.url) throw new NodeNotRespondingError([c.url]);
      return ok();
    };
    await routeResourceRequest([{ resource: space, access: "read", service: "kv" }], routing, send);
    expect(tried).toEqual([c.url, b.url]);
    expect(memory.isUnreachable(c.url)).toBe(true);
    tried.length = 0;
    await routeResourceRequest([{ resource: space, access: "read", service: "kv" }], routing, send);
    expect(tried).toEqual([b.url]);
  });

  test("ignores destinations the ordering invents and still tries omitted ones", async () => {
    const tried: string[] = [];
    await routeResourceRequest([{ resource: space, access: "read" }], {
      resolveResource: async () => [a, b],
      orderDestinations: () => [{ url: "https://other.fixture.invalid" }, b],
    }, async (target) => {
      tried.push(target.url);
      return new Response("missing", { status: 404 });
    });
    expect(tried).toEqual([b.url, a.url]);
  });

  test("SQL keeps record order", async () => {
    const tried: string[] = [];
    await routeResourceRequest([{ resource: space, access: "read", service: "sql" }], {
      resolveResource: async () => [a, b],
      orderDestinations: (targets) => [...targets].reverse(),
    }, async (target) => {
      tried.push(target.url);
      return ok();
    });
    expect(tried).toEqual([a.url]);
  });

  test("a KV write fails over to the next reachable replicated host", async () => {
    const tried: string[] = [];
    const replicated = (target: typeof a) => ({ ...target, features: [KV_HOST_REPLICATION_FEATURE] });
    const response = await routeResourceRequest([{ resource: space, access: "write", service: "kv" }], {
      resolveResource: async () => [replicated(a), replicated(b)],
    }, async (target) => {
      tried.push(target.url);
      if (target.url === a.url) throw new NodeNotRespondingError([a.url]);
      return ok();
    }, { writeKind: "kv" });
    expect(response.status).toBe(200);
    expect(tried).toEqual([a.url, b.url]);
  });
});

describe("routeResourceRequest when no host responds", () => {
  for (const writeKind of ["kv", "other"] as const) {
    test(`a ${writeKind} write to several hosts reports that no host responded`, async () => {
      const error = await routeResourceRequest([{ resource: space, access: "write", service: writeKind }], {
        resolveResource: async () => [a, b],
      }, async (target) => {
        throw new NodeNotRespondingError([target.url]);
      }, { writeKind }).catch((e) => e);
      expect(error).toBeInstanceOf(NodeNotRespondingError);
      expect(error).not.toBeInstanceOf(PartialNodeWriteError);
      expect((error as NodeNotRespondingError).hosts).toEqual([a.url, b.url]);
    });
  }

  test("a write that reached one host but not another is still partial", async () => {
    const error = await routeResourceRequest([{ resource: space, access: "write" }], {
      resolveResource: async () => [a, b],
    }, async (target) => {
      if (target.url === b.url) throw new NodeNotRespondingError([b.url]);
      return new Response("ok", { status: 200 });
    }).catch((e) => e);
    expect(error).toBeInstanceOf(PartialNodeWriteError);
    expect((error as PartialNodeWriteError).succeeded).toEqual([a.url]);
  });
});
