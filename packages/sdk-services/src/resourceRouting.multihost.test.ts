import { describe, expect, test } from "bun:test";
import { ServiceContext } from "./context";
import {
  createResourceRoutingFetch,
  KV_HOST_REPLICATION_FEATURE,
  NodeNotRespondingError,
  PartialNodeWriteError,
  routeResourceRequest,
} from "./resourceRouting";

const space = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";
const hostA = { url: "http://127.0.0.1:19911", nodeDid: "did:key:hostA" };
const hostB = { url: "http://127.0.0.1:19912", nodeDid: "did:key:hostB" };
const hostC = { url: "http://127.0.0.1:19913", nodeDid: "did:key:hostC" };

const makeInvocation = (servicePath: string, action: string) =>
  [
    "header",
    btoa(
      JSON.stringify({
        iss: "did:key:session",
        att: { [`${space}/${servicePath}`]: { [action]: [{}] } },
      }),
    ),
    "signature",
  ].join(".");

describe("replication-aware multi-host resource routing", () => {
  test("KV writes fail over to next reachable read-write replicated host instead of throwing PartialNodeWriteError", async () => {
    const calls: string[] = [];
    // hostA is offline, so only its registry entry tells that it replicates.
    const targets = [{ ...hostA, features: [KV_HOST_REPLICATION_FEATURE] }, hostB, hostC];
    const ctx = new ServiceContext({
      hosts: ["https://stale.invalid"],
      invoke: () => ({}),
      fetch: createResourceRoutingFetch(
        async (url) => {
          if (url.startsWith(hostA.url)) {
            throw new TypeError("connect ECONNREFUSED");
          }
          const target = targets.find((t) => url.startsWith(`${t.url}/`));
          if (url.endsWith("/info")) {
            calls.push(`info:${target?.nodeDid}`);
            return Response.json({
              nodeId: target?.nodeDid,
              mode: target?.nodeDid === hostB.nodeDid ? "read-only" : "read-write",
              features: [KV_HOST_REPLICATION_FEATURE],
            });
          }
          if (url.endsWith("/.well-known/tinycloud/node-keys")) {
            return Response.json({ nodeDid: target?.nodeDid, shareInvitationPublicKey: "A".repeat(43) });
          }
          calls.push(`invoke:${target?.nodeDid}`);
          return Response.json({ ok: true, host: target?.nodeDid }, { status: 200 });
        },
        {
          resolveResource: async () => targets,
          bindAudience: async (_auth, nodeDid) => `signed-for-${nodeDid}`,
        },
      ),
    });

    const response = await ctx.fetch("https://stale.invalid/invoke", {
      method: "POST",
      headers: { Authorization: makeInvocation("kv/items", "tinycloud.kv/put") },
      body: "ciphertext",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, host: hostC.nodeDid });
    // Read-only hostB is verified on /info and skipped before POST /invoke.
    expect(calls).toEqual(["info:did:key:hostB", "info:did:key:hostC", "invoke:did:key:hostC"]);
  });

  test("replicated KV write returns after first reachable read-write host even if secondary hosts are offline", async () => {
    const invokes: string[] = [];
    // hostB is offline, so only its registry entry tells that it replicates.
    const targets = [hostA, { ...hostB, features: [KV_HOST_REPLICATION_FEATURE] }];
    const ctx = new ServiceContext({
      hosts: ["https://stale.invalid"],
      invoke: () => ({}),
      fetch: createResourceRoutingFetch(
        async (url) => {
          if (url.startsWith(hostB.url)) throw new TypeError("secondary offline");
          if (url.endsWith("/info")) {
            return Response.json({
              nodeId: hostA.nodeDid,
              mode: "read-write",
              features: [KV_HOST_REPLICATION_FEATURE],
            });
          }
          if (url.endsWith("/.well-known/tinycloud/node-keys")) {
            return Response.json({ nodeDid: hostA.nodeDid, shareInvitationPublicKey: "A".repeat(43) });
          }
          invokes.push(hostA.nodeDid);
          return Response.json({ written: "hostA" }, { status: 200 });
        },
        {
          resolveResource: async () => targets,
          bindAudience: async (_auth, nodeDid) => `signed-for-${nodeDid}`,
        },
      ),
    });

    const res = await ctx.fetch("https://stale.invalid/invoke", {
      method: "POST",
      headers: { Authorization: makeInvocation("kv/items", "tinycloud.kv/put") },
      body: "ciphertext",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ written: "hostA" });
    expect(invokes).toEqual([hostA.nodeDid]);
  });

  test("SQL writes pin strictly to a single host and never fan out to secondaries", async () => {
    const invokedHosts: string[] = [];
    const targets = [hostA, hostB];
    const ctx = new ServiceContext({
      hosts: ["https://stale.invalid"],
      invoke: () => ({}),
      fetch: createResourceRoutingFetch(
        async (url) => {
          const target = targets.find((t) => url.startsWith(`${t.url}/`));
          if (url.endsWith("/info")) {
            return Response.json({
              nodeId: target?.nodeDid,
              mode: "read-write",
              features: [KV_HOST_REPLICATION_FEATURE],
            });
          }
          if (url.endsWith("/.well-known/tinycloud/node-keys")) {
            return Response.json({ nodeDid: target?.nodeDid, shareInvitationPublicKey: "A".repeat(43) });
          }
          invokedHosts.push(target!.url);
          return Response.json({ sqlHost: target?.nodeDid }, { status: 200 });
        },
        {
          resolveResource: async () => targets,
          bindAudience: async (_auth, nodeDid) => `signed-for-${nodeDid}`,
        },
      ),
    });

    const res = await ctx.fetch("https://stale.invalid/invoke", {
      method: "POST",
      headers: { Authorization: makeInvocation("sql/default", "tinycloud.sql/write") },
      body: JSON.stringify({ statements: [] }),
    });
    expect(res.status).toBe(200);
    expect(invokedHosts).toEqual([hostA.url]);

    // Application-level HTTP error on first SQL host returns directly without retrying hostB.
    const errInvokes: string[] = [];
    const errCtx = new ServiceContext({
      hosts: ["https://stale.invalid"],
      invoke: () => ({}),
      fetch: createResourceRoutingFetch(
        async (url) => {
          const target = targets.find((t) => url.startsWith(`${t.url}/`));
          if (url.endsWith("/info")) {
            return Response.json({ nodeId: target?.nodeDid, features: [KV_HOST_REPLICATION_FEATURE] });
          }
          if (url.endsWith("/.well-known/tinycloud/node-keys")) {
            return Response.json({ nodeDid: target?.nodeDid, shareInvitationPublicKey: "A".repeat(43) });
          }
          errInvokes.push(target!.url);
          return new Response("constraint failure", { status: 400 });
        },
        {
          resolveResource: async () => targets,
          bindAudience: async (_auth, nodeDid) => `signed-for-${nodeDid}`,
        },
      ),
    });
    const badRes = await errCtx.fetch("https://stale.invalid/invoke", {
      method: "POST",
      headers: { Authorization: makeInvocation("sql/default", "tinycloud.sql/write") },
      body: JSON.stringify({ statements: [] }),
    });
    expect(badRes.status).toBe(400);
    expect(errInvokes).toEqual([hostA.url]);
  });

  test("preserves multi-node fanout when kv-host-replication-v1 is absent", async () => {
    const writes: string[] = [];
    const targets = [hostA, hostB];
    const err = await routeResourceRequest(
      [{ resource: space, access: "write", service: "kv" }],
      { resolveResource: async () => targets },
      async (target) => {
        if (target.url === hostB.url) throw new NodeNotRespondingError([target.url]);
        writes.push(target.url);
        return new Response("ok", { status: 200 });
      },
      { writeKind: "kv" },
    ).catch((e) => e);

    expect(writes).toEqual([hostA.url]);
    expect(err).toBeInstanceOf(PartialNodeWriteError);
  });

  const replicating = (target: typeof hostA) => ({ ...target, features: [KV_HOST_REPLICATION_FEATURE] });
  const kvWrite = (
    targets: readonly { url: string; nodeDid: string; features?: unknown }[],
    respond: (url: string) => Response | Promise<Response>,
  ) => {
    const writes: string[] = [];
    const result = routeResourceRequest(
      [{ resource: space, access: "write", service: "kv" }],
      { resolveResource: async () => targets },
      async (target) => {
        writes.push(target.url);
        return respond(target.url);
      },
      { writeKind: "kv" },
    ).catch((error) => error);
    return { writes, result };
  };

  test("a KV write stops at one host when every read-write host replicates", async () => {
    const { writes, result } = kvWrite([replicating(hostA), replicating(hostB)], () => new Response("ok"));
    expect((await result).status).toBe(200);
    expect(writes).toEqual([hostA.url]);
  });

  test("a KV write accepted by a replicating host still reaches a host that does not replicate", async () => {
    const { writes, result } = kvWrite([replicating(hostA), hostB, replicating(hostC)], () => new Response("ok"));
    expect((await result).status).toBe(200);
    expect(writes).toEqual([hostA.url, hostB.url, hostC.url]);
  });

  test("a KV write rejected by a replicating host and accepted only by one that does not replicate is partial", async () => {
    const { writes, result } = kvWrite([replicating(hostA), hostB], (url) =>
      url === hostA.url ? new Response("unavailable", { status: 503 }) : new Response("ok"),
    );
    const error = await result;
    expect(writes).toEqual([hostA.url, hostB.url]);
    expect(error).toBeInstanceOf(PartialNodeWriteError);
    expect(error.succeeded).toEqual([hostB.url]);
    expect(error.failed).toEqual([{ url: hostA.url, status: 503 }]);
  });

  test("a KV write accepted by a host that does not replicate continues to the replicating ones", async () => {
    const { writes, result } = kvWrite([hostA, replicating(hostB)], () => new Response("ok"));
    expect((await result).status).toBe(200);
    expect(writes).toEqual([hostA.url, hostB.url]);
  });

  test("an offline host of unknown features makes a KV write partial", async () => {
    const { writes, result } = kvWrite([replicating(hostA), hostB], (url) => {
      if (url === hostB.url) throw new NodeNotRespondingError([url]);
      return new Response("ok");
    });
    expect(await result).toBeInstanceOf(PartialNodeWriteError);
    expect(writes).toEqual([hostA.url, hostB.url]);
  });
});
