import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, spyOn, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { serializeDelegation, type PortableDelegation } from "@tinycloud/node-sdk";

import { createHostedMcpApp, type HostedMcpApp } from "./http.js";
import { RemoteTenantStore } from "./remote-store.js";
import { MAX_GRANT_REPEATS } from "./tools.js";
import { createHermeticEncryptedNode, type HermeticEncryptedNode } from "./test-support/hermetic-node.mjs";
import { registerMcpFixtureServer, resetMcpRegistryFixture } from "./test-support/registry-fixture.mjs";

const STATE_SECRET = "test-secret-that-is-at-least-thirty-two-bytes";
const CREDENTIAL = "native-revoked-grants-credential-with-enough-entropy";
const TRANSCRIPT_KEY = "xyz.tinycloud.tinychat/connectors/source/transcript/record-1";
const SECOND_OWNER_KEY = "4".padStart(64, "0");

/** The grants one signed `/invoke` was made under. */
interface Invocation { readonly proofs: readonly string[] }
type Intercept = (invocation: Invocation) => Response | undefined;

interface NodeProxy {
  host: string;
  readonly invocations: Invocation[];
  intercept: Intercept | undefined;
}

interface NativeEnv {
  readonly fixture: HermeticEncryptedNode;
  readonly proxy: NodeProxy;
  readonly store: RemoteTenantStore;
  readonly app: HostedMcpApp;
  /** A grant for `source`'s owner, valid for `minutes`; later expiry is a later connect. */
  mint(minutes: number, source?: HermeticEncryptedNode): Promise<PortableDelegation>;
  submit(delegation: PortableDelegation): Promise<void>;
  /** One `tinycloud_kv_get` call for the owner: the MCP result and the replayed-grant count it logged. */
  call(ownerDid: string): Promise<{ result: Record<string, unknown>; replayed: number | undefined }>;
  /** The CIDs an owner's store holds, in replay order. */
  stored(ownerDid: string): Promise<string[]>;
  /** The stored grants file as bytes, `undefined` when there is none. */
  storedBytes(ownerDid: string): Promise<string | undefined>;
}

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  try {
    for (const dispose of cleanup.splice(0).reverse()) await dispose();
  } finally {
    resetMcpRegistryFixture();
  }
});

/** A fake node in front of the hermetic one: it records each invocation's proofs and may replace the reply. */
async function startNodeProxy(upstream: string): Promise<NodeProxy> {
  const proxy: NodeProxy = { host: "", invocations: [], intercept: undefined };
  const server: Server = createServer(async (incoming, outgoing) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
      const url = new URL(incoming.url ?? "/", upstream);
      let replacement: Response | undefined;
      if (url.pathname === "/invoke" && typeof incoming.headers.authorization === "string") {
        const compact = incoming.headers.authorization.replace(/^Bearer /i, "").split(".");
        const payload = JSON.parse(Buffer.from(compact[1]!, "base64url").toString("utf8")) as { prf?: string[] };
        const invocation = { proofs: payload.prf ?? [] };
        proxy.invocations.push(invocation);
        replacement = proxy.intercept?.(invocation);
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (name === "host" || name === "connection" || name === "content-length" || name === "transfer-encoding") continue;
        if (typeof value === "string") headers.set(name, value);
      }
      const response = replacement ?? await fetch(url, {
        method: incoming.method,
        headers,
        ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}),
      });
      outgoing.statusCode = response.status;
      response.headers.forEach((value, name) => {
        if (name !== "content-length" && name !== "transfer-encoding" && name !== "connection") outgoing.setHeader(name, value);
      });
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.statusCode = 502;
      outgoing.end("node unavailable");
    }
  });
  const { promise: listening, resolve } = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", resolve);
  await listening;
  registerMcpFixtureServer(server);
  cleanup.push(async () => {
    const { promise: closed, resolve: done } = Promise.withResolvers<void>();
    server.close(() => done());
    server.closeAllConnections();
    await closed;
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Node proxy did not start.");
  proxy.host = `http://127.0.0.1:${address.port}`;
  return proxy;
}

async function startNative(): Promise<NativeEnv> {
  const fixture = await createHermeticEncryptedNode({ ownerConnectorCapabilities: true });
  cleanup.push(() => fixture.stop());
  fixture.configureKv(fixture.applicationsSpaceId, { [TRANSCRIPT_KEY]: { value: "owner transcript" } });
  const proxy = await startNodeProxy(fixture.host);
  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-native-revoked-"));
  cleanup.push(() => rm(stateDir, { recursive: true, force: true }));
  const config = {
    stateDir,
    stateSecret: STATE_SECRET,
    publicUrl: new URL("https://mcp.test/mcp"),
    nodeHost: proxy.host,
    openkeyHost: "https://openkey.test",
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
  };
  const store = new RemoteTenantStore(config);
  const { serviceDid } = await store.nativeServiceIdentity();
  const app = createHostedMcpApp({
    ...config,
    nativeServiceCredential: CREDENTIAL,
    oauthMetadata: {
      issuer: "https://openkey.test/api/auth",
      authorization_endpoint: "https://openkey.test/api/auth/oauth2/authorize",
      token_endpoint: "https://openkey.test/api/auth/oauth2/token",
      jwks_uri: "https://openkey.test/api/auth/jwks",
      registration_endpoint: "https://openkey.test/api/auth/oauth2/register",
      response_types_supported: ["code"],
    },
  });
  cleanup.push(() => app.close());
  const grantsFile = (ownerDid: string): string =>
    join(store.nativeTenantStateRoot(ownerDid), ".tinycloud/profiles/agent/additional-delegations.json");
  const storedBytes = async (ownerDid: string): Promise<string | undefined> =>
    readFile(grantsFile(ownerDid), "utf8").catch(() => undefined);
  return {
    fixture,
    proxy,
    store,
    app,
    mint: (minutes, source = fixture) => source.mintDelegationForAudienceWithPermissions(serviceDid, [
      { service: "tinycloud.sql", space: source.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors", actions: ["tinycloud.sql/read"] },
      { service: "tinycloud.kv", space: source.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
    ], { expiry: `${minutes}m` }),
    async submit(delegation) {
      const response = await app.fetch(new Request("https://mcp.test/native/grant", {
        method: "POST",
        headers: { host: "mcp.test", "content-type": "application/json", "x-tinycloud-service-credential": CREDENTIAL },
        body: JSON.stringify({ delegation: serializeDelegation({ ...delegation, host: proxy.host }) }),
      }));
      expect(response.status).toBe(201);
    },
    async call(ownerDid) {
      const logged = spyOn(process.stderr, "write");
      try {
        const response = await app.fetch(new Request("https://mcp.test/mcp", {
          method: "POST",
          headers: {
            host: "mcp.test",
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "x-tinycloud-service-credential": CREDENTIAL,
            "x-tinycloud-owner-did": ownerDid,
          },
          body: JSON.stringify({
            jsonrpc: "2.0", id: 1, method: "tools/call",
            params: { name: "tinycloud_kv_get", arguments: { space: "applications", key: TRANSCRIPT_KEY, representation: "text" } },
          }),
        }));
        const text = await response.text();
        const data = text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data:"))?.slice(5).trim();
        const body = JSON.parse(data ?? "{}") as { result?: { structuredContent?: Record<string, unknown> } };
        const replayed = logged.mock.calls
          .flatMap(([chunk]) => String(chunk).split("\n"))
          .flatMap((line) => {
            try {
              const entry = JSON.parse(line) as { tool?: unknown; replayedGrants?: unknown };
              return entry.tool === "tinycloud_kv_get" && typeof entry.replayedGrants === "number" ? [entry.replayedGrants] : [];
            } catch {
              return [];
            }
          })
          .at(-1);
        return { result: body.result?.structuredContent ?? { httpStatus: response.status, body }, replayed };
      } finally {
        logged.mockRestore();
      }
    },
    async stored(ownerDid) {
      const bytes = await storedBytes(ownerDid);
      return bytes === undefined
        ? []
        : (JSON.parse(bytes) as Array<{ delegation: { cid: string } }>).map((entry) => entry.delegation.cid);
    },
    storedBytes,
  };
}

const revokedText = (cid: string): Response => new Response(`delegation-revoked: ${cid}`, { status: 401 });
const ancestorRevokedText = (ancestor: string, invoked: string): Response =>
  new Response(`delegation-ancestor-revoked: ancestor=${ancestor} invoked=${invoked}`, { status: 401 });
/** The 401 a node since 1.25.17 sends for a revoked chain: its refusal text beside a stable code. */
const revokedEnvelope = (cid: string): Response =>
  Response.json({ code: "delegation_revoked", error: `delegation-revoked: ${cid}` }, { status: 401 });

for (const [form, refuse] of [["text", revokedText], ["envelope", revokedEnvelope]] as const) {
  test(`a native call succeeds on the live grant when a replayed grant is refused as revoked (${form})`, async () => {
    const env = await startNative();
    const owner = env.fixture.ownerDid;
    const older = await env.mint(10);
    const live = await env.mint(30);
    await env.submit(older);
    await env.submit(live);
    expect(await env.stored(owner)).toEqual([older.cid, live.cid]);
    env.proxy.intercept = ({ proofs }) => proofs.includes(older.cid) ? refuse(older.cid) : undefined;

    const first = await env.call(owner);
    expect(first.result).toMatchObject({ status: "ok", output: { value: expect.stringContaining("owner transcript") } });
    expect(first.replayed).toBe(1);
    // The refused grant went first; the live one served the repeat.
    expect(env.proxy.invocations.map(({ proofs }) => proofs)).toEqual([[older.cid], [live.cid]]);
    expect(await env.stored(owner)).toEqual([live.cid]);

    env.proxy.invocations.length = 0;
    const next = await env.call(owner);
    expect(next.result).toMatchObject({ status: "ok" });
    expect(next.replayed).toBe(1);
    expect(env.proxy.invocations.map(({ proofs }) => proofs)).toEqual([[live.cid]]);
  }, 60_000);
}

test("a native call keeps the same refusal when every grant is revoked", async () => {
  const env = await startNative();
  const owner = env.fixture.ownerDid;
  const older = await env.mint(10);
  const current = await env.mint(30);
  await env.submit(older);
  await env.submit(current);
  env.proxy.intercept = ({ proofs }) => {
    const cid = proofs[0]!;
    return revokedText(cid);
  };

  const first = await env.call(owner);
  expect(first.result).toMatchObject({
    status: "error",
    error: { code: "AUTH_REQUIRED", details: { reason: "delegation_revoked", revokedCid: current.cid } },
  });
  // The stale grant is forgotten; the owner's current grant stays so the refusal keeps naming it.
  expect(await env.stored(owner)).toEqual([current.cid]);
  const next = await env.call(owner);
  expect(next.result).toEqual(first.result);
  expect(await env.stored(owner)).toEqual([current.cid]);
}, 60_000);

for (const [reason, answer] of [
  ["a 401 for a signature that is not valid yet", () => new Response("Invalid invocation: signature not yet valid", { status: 401 })],
  ["a 401 for an expired grant", () => new Response("Invalid invocation: delegation expired", { status: 401 })],
  ["a 500", () => new Response("node failure", { status: 500 })],
  ["a node that does not answer", () => { throw new Error("connection lost"); }],
] as const) {
  test(`a native call drops no grant for ${reason} and drops the revoked one when the node says so`, async () => {
    const env = await startNative();
    const owner = env.fixture.ownerDid;
    const older = await env.mint(10);
    const live = await env.mint(30);
    await env.submit(older);
    await env.submit(live);
    const before = await env.storedBytes(owner);
    env.proxy.intercept = () => answer();

    const refused = await env.call(owner);
    expect(refused.result).toMatchObject({ status: "error" });
    expect(refused.replayed).toBe(2);
    expect(await env.storedBytes(owner)).toBe(before);

    env.proxy.intercept = undefined;
    env.proxy.invocations.length = 0;
    const recovered = await env.call(owner);
    expect(recovered.result).toMatchObject({ status: "ok" });
    expect(recovered.replayed).toBe(2);
    expect(env.proxy.invocations.map(({ proofs }) => proofs)).toEqual([[older.cid]]);
    expect(await env.storedBytes(owner)).toBe(before);

    // Only the node's revoked refusal of that grant removes it.
    env.proxy.intercept = ({ proofs }) => proofs.includes(older.cid) ? revokedText(older.cid) : undefined;
    expect((await env.call(owner)).result).toMatchObject({ status: "ok" });
    expect(await env.stored(owner)).toEqual([live.cid]);
  }, 60_000);
}

test("a native call never tries or drops another owner's grants", async () => {
  const env = await startNative();
  const second = await createHermeticEncryptedNode({ ownerConnectorCapabilities: true, ownerPrivateKey: SECOND_OWNER_KEY });
  cleanup.push(() => second.stop());
  const owner = env.fixture.ownerDid;
  const otherOwner = second.ownerDid;
  expect(otherOwner.toLowerCase()).not.toBe(owner.toLowerCase());
  const older = await env.mint(10);
  const live = await env.mint(30);
  const otherOlder = await env.mint(10, second);
  const otherLive = await env.mint(30, second);
  for (const grant of [older, live, otherOlder, otherLive]) await env.submit(grant);
  const otherBytes = await env.storedBytes(otherOwner);
  expect(await env.stored(otherOwner)).toEqual([otherOlder.cid, otherLive.cid]);

  env.proxy.intercept = ({ proofs }) => proofs.includes(older.cid) ? revokedText(older.cid) : undefined;
  env.proxy.invocations.length = 0;
  expect((await env.call(owner)).result).toMatchObject({ status: "ok" });
  const presented = env.proxy.invocations.flatMap(({ proofs }) => proofs);
  expect(presented).toEqual([older.cid, live.cid]);
  expect(await env.stored(owner)).toEqual([live.cid]);
  expect(await env.storedBytes(otherOwner)).toBe(otherBytes);

  // A refusal that names the other owner's grant is no reason to touch it.
  env.proxy.intercept = () => revokedText(otherOlder.cid);
  expect((await env.call(owner)).result).toMatchObject({ status: "error", error: { code: "AUTH_REQUIRED" } });
  expect(await env.stored(owner)).toEqual([live.cid]);
  expect(await env.storedBytes(otherOwner)).toBe(otherBytes);
}, 60_000);

test("a native call drops only the invoked grant for an ancestor-revoked refusal", async () => {
  const env = await startNative();
  const owner = env.fixture.ownerDid;
  const invoked = await env.mint(10);
  const unrelated = await env.mint(20);
  const live = await env.mint(30);
  const ancestor = await env.mint(25);
  for (const grant of [invoked, unrelated, live]) await env.submit(grant);
  env.proxy.intercept = ({ proofs }) =>
    proofs.includes(invoked.cid) ? ancestorRevokedText(ancestor.cid, invoked.cid) : undefined;

  const result = await env.call(owner);
  expect(result.result).toMatchObject({ status: "ok" });
  expect(env.proxy.invocations.map(({ proofs }) => proofs)).toEqual([[invoked.cid], [unrelated.cid]]);
  expect(await env.stored(owner)).toEqual([unrelated.cid, live.cid]);
}, 60_000);

test("a native call ends with the refusal when the node keeps naming a grant that is already dropped", async () => {
  const env = await startNative();
  const owner = env.fixture.ownerDid;
  const older = await env.mint(10);
  const live = await env.mint(30);
  await env.submit(older);
  await env.submit(live);
  env.proxy.intercept = ({ proofs }) => proofs.includes(older.cid) ? revokedText(older.cid) : undefined;
  expect((await env.call(owner)).result).toMatchObject({ status: "ok" });
  expect(await env.stored(owner)).toEqual([live.cid]);

  // Every invocation, whichever grant signs it, is refused naming the grant that is gone from the store.
  env.proxy.intercept = () => revokedText(older.cid);
  env.proxy.invocations.length = 0;
  const refused = await env.call(owner);
  expect(refused.result).toMatchObject({
    status: "error",
    error: { code: "AUTH_REQUIRED", details: { reason: "delegation_revoked", revokedCid: older.cid } },
  });
  // The first call and one repeat: the same grant named again ends the run.
  expect(env.proxy.invocations).toHaveLength(2);
  expect(await env.stored(owner)).toEqual([live.cid]);
}, 10_000);

test("a native call stops repeating after the bound when every attempt names a different stored grant", async () => {
  const env = await startNative();
  const owner = env.fixture.ownerDid;
  const grants: PortableDelegation[] = [];
  for (let minutes = 1; minutes <= MAX_GRANT_REPEATS + 2; minutes += 1) {
    const grant = await env.mint(minutes);
    await env.submit(grant);
    grants.push(grant);
  }
  const current = grants.at(-1)!;
  // Each attempt is refused naming the grant that signed it, so every drop is a different one.
  env.proxy.intercept = ({ proofs }) => revokedText(proofs[0]!);
  env.proxy.invocations.length = 0;

  const refused = await env.call(owner);
  expect(refused.result).toMatchObject({ status: "error", error: { code: "AUTH_REQUIRED" } });
  expect(env.proxy.invocations).toHaveLength(MAX_GRANT_REPEATS + 1);
  expect(new Set(env.proxy.invocations.map(({ proofs }) => proofs[0])).size).toBe(MAX_GRANT_REPEATS + 1);
  expect(await env.stored(owner)).toEqual([grants[MAX_GRANT_REPEATS]!.cid, current.cid]);
}, 60_000);
