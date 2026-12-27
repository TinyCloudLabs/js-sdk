import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client, fromJsonSchema, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { EventsClientExtension } from "@modelcontextprotocol/client/ext/events";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";
import { PrivateKeySigner, serializeDelegation } from "@tinycloud/node-sdk";
import { TCWSessionManager } from "@tinycloud/node-sdk-wasm";
import { signLocationRecordV2 } from "@tinycloud/sdk-core";

import { createHostedMcpApp } from "./http.js";
import { RemoteTenantStore } from "./remote-store.js";
import { createHermeticEncryptedNode } from "./test-support/hermetic-node.mjs";
import { registerMcpFixtureServer, resetMcpRegistryFixture } from "./test-support/registry-fixture.mjs";

const STATE_SECRET = "test-secret-that-is-at-least-thirty-two-bytes";
const CREDENTIAL = "native-recorded-node-credential-with-enough-entropy";
const OWNER_KEY = "5".padStart(64, "0");
const TRANSCRIPT_KEY = "xyz.tinycloud.tinychat/connectors/source/transcript/record-1";

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  try {
    for (const dispose of cleanup.splice(0).reverse()) await dispose();
  } finally {
    resetMcpRegistryFixture();
  }
});

/** A loopback server registered with the fixture; `handle` answers each request. */
async function serve(handle: (url: URL, method: string, headers: Headers, body: Buffer | undefined) => Promise<Response>): Promise<string> {
  const server: Server = createServer(async (incoming, outgoing) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (name === "host" || name === "connection" || name === "content-length" || name === "transfer-encoding") continue;
        if (typeof value === "string") headers.set(name, value);
      }
      const response = await handle(new URL(incoming.url ?? "/", "http://127.0.0.1"), incoming.method ?? "GET", headers,
        chunks.length > 0 ? Buffer.concat(chunks) : undefined);
      outgoing.statusCode = response.status;
      response.headers.forEach((value, name) => {
        if (name !== "content-length" && name !== "transfer-encoding" && name !== "connection") outgoing.setHeader(name, value);
      });
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.statusCode = 502;
      outgoing.end("unavailable");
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
  if (address === null || typeof address === "string") throw new Error("Fixture server did not start.");
  return `http://127.0.0.1:${address.port}`;
}

/** A node origin in front of the hermetic node that records the paths it is asked for. */
async function nodeProxy(upstream: string): Promise<{ host: string; paths: string[] }> {
  const paths: string[] = [];
  const host = await serve(async (url, method, headers, body) => {
    paths.push(url.pathname);
    return fetch(new URL(url.pathname + url.search, upstream), { method, headers, ...(body === undefined ? {} : { body }) });
  });
  return { host, paths };
}

/** A node DID other than the hermetic node's, for a record node that only lends its URL. */
function otherNodeDid(): string {
  const manager = new TCWSessionManager();
  return manager.getDID(manager.createSessionKey("node")).split("#", 1)[0]!;
}

interface RecordedNodeOptions {
  /** The URLs the owner's record lists for the applications space, in order; by default only the personal node. */
  readonly recordUrls?: (nodes: { main: string; personal: string }) => readonly string[];
  readonly nodeAddressLookup?: (hostname: string) => Promise<readonly string[]>;
  /** The recorded URL that names the hermetic node's DID; by default the first loopback URL. */
  readonly hermeticUrl?: string;
}

/**
 * The hosted app, with its own node and the owner's personal node in front of one hermetic node; the owner's record
 * lists only the personal node for the applications space unless `recordUrls` says otherwise. Both nodes are on
 * loopback. `relist` replaces the record with one listing other URLs.
 */
async function recordedNodeApp(allowPrivateNodeHosts: boolean, registryFailures = 0, options: RecordedNodeOptions = {}) {
  const fixture = await createHermeticEncryptedNode({ ownerConnectorCapabilities: true, ownerPrivateKey: OWNER_KEY });
  cleanup.push(() => fixture.stop());
  fixture.configureKv(fixture.applicationsSpaceId, { [TRANSCRIPT_KEY]: { value: "owner transcript" } });
  const { nodeId } = await (await fetch(`${fixture.host}/info`)).json() as { nodeId: string };
  // The MCP's own node and the owner's personal node; only the personal node holds the space.
  const main = await nodeProxy(fixture.host);
  const personal = await nodeProxy(fixture.host);
  const owner = new PrivateKeySigner(OWNER_KEY);
  let sequence = 0;
  const signRecord = (urls: readonly string[]) => {
    // The hermetic node's DID goes with the first loopback URL; every other URL gets a DID of its own.
    const hermetic = options.hermeticUrl === undefined
      ? urls.findIndex((candidate) => candidate.startsWith("http://127.0.0.1"))
      : urls.indexOf(options.hermeticUrl);
    const nodes = urls.map((url, index) => ({
      did: index === hermetic ? nodeId : otherNodeDid(),
      url,
    }));
    return signLocationRecordV2({
      version: 2,
      subject: fixture.ownerDid,
      nodes,
      spaces: [{
        space: fixture.applicationsSpaceId.toLowerCase(),
        nodes: nodes.map(({ did }) => ({ did, mode: "read-write" as const })),
      }],
      encryptionNode: nodes[0]!.did,
      updated_at: new Date(Date.now() + sequence * 1_000).toISOString(),
      sequence: sequence++,
    }, { type: "did:pkh", signMessage: (message) => owner.signMessage(message) });
  };
  let record = await signRecord(options.recordUrls?.({ main: main.host, personal: personal.host }) ?? [personal.host]);
  const relist = async (urls: readonly string[]) => {
    record = await signRecord(urls);
  };
  let failures = registryFailures;
  const registry = await serve(async (url) => failures-- > 0
    ? Response.json({ error: "unavailable" }, { status: 503 })
    : url.pathname.startsWith("/v2/locations/")
    ? Response.json({ record })
    : Response.json({ error: "not found" }, { status: 404 }));
  const previousRegistry = process.env.TC_REGISTRY_URL;
  process.env.TC_REGISTRY_URL = registry;
  cleanup.push(() => {
    if (previousRegistry === undefined) delete process.env.TC_REGISTRY_URL;
    else process.env.TC_REGISTRY_URL = previousRegistry;
  });

  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-native-recorded-"));
  cleanup.push(() => rm(stateDir, { recursive: true, force: true }));
  const config = {
    stateDir,
    stateSecret: STATE_SECRET,
    publicUrl: new URL("https://mcp.test/mcp"),
    nodeHost: main.host,
    openkeyHost: "https://openkey.test",
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
    allowPrivateNodeHosts,
    ...(options.nodeAddressLookup === undefined ? {} : { nodeAddressLookup: options.nodeAddressLookup }),
  };
  const { serviceDid } = await new RemoteTenantStore(config).nativeServiceIdentity();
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
  const delegation = await fixture.mintDelegationForAudienceWithPermissions(serviceDid, [
    { service: "tinycloud.sql", space: fixture.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors", actions: ["tinycloud.sql/read"] },
    { service: "tinycloud.kv", space: fixture.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
  ], { expiry: "30m" });
  const grant = (host: string) => app.fetch(new Request("https://mcp.test/native/grant", {
    method: "POST",
    headers: { host: "mcp.test", "content-type": "application/json", "x-tinycloud-service-credential": CREDENTIAL },
    body: JSON.stringify({ delegation: serializeDelegation({ ...delegation, host }) }),
  }));
  /** Reads the transcript through the hosted MCP tool: the HTTP status and the JSON-RPC result or error body. */
  const readTranscript = async () => {
    const called = await app.fetch(new Request("https://mcp.test/mcp", {
      method: "POST",
      headers: {
        host: "mcp.test",
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "x-tinycloud-service-credential": CREDENTIAL,
        "x-tinycloud-owner-did": fixture.ownerDid,
      },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "tinycloud_kv_get", arguments: { space: "applications", key: TRANSCRIPT_KEY, representation: "text" } },
      }),
    }));
    const text = await called.text();
    const data = text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data:"))?.slice(5).trim();
    const body = JSON.parse(data ?? "{}") as { error?: unknown; result?: { structuredContent?: Record<string, unknown> } };
    return { status: called.status, error: body.error, result: body.result?.structuredContent };
  };
  return { app, fixture, main, personal, grant, relist, readTranscript };
}

test("a native grant for the node the owner's record lists for the space is used on that node", async () => {
  // Both nodes are on loopback here, which only a store that allows private node hosts uses.
  const { app, fixture, main, personal, grant } = await recordedNodeApp(true);
  const granted = await grant(personal.host);
  expect(granted.status).toBe(201);

  const called = await app.fetch(new Request("https://mcp.test/mcp", {
    method: "POST",
    headers: {
      host: "mcp.test",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "x-tinycloud-service-credential": CREDENTIAL,
      "x-tinycloud-owner-did": fixture.ownerDid,
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "tinycloud_kv_get", arguments: { space: "applications", key: TRANSCRIPT_KEY, representation: "text" } },
    }),
  }));
  const text = await called.text();
  const data = text.startsWith("{") ? text : text.split("\n").find((line) => line.startsWith("data:"))?.slice(5).trim();
  const body = JSON.parse(data ?? "{}") as { result?: { structuredContent?: Record<string, unknown> } };
  expect(body.result?.structuredContent).toMatchObject({ status: "ok", output: { value: expect.stringContaining("owner transcript") } });
  expect(personal.paths).toContain("/invoke");
  expect(main.paths).not.toContain("/invoke");
}, 60_000);

test("native Events polling keeps its owner-scoped cursor without an OAuth authorization", async () => {
  const { app, fixture, personal, grant } = await recordedNodeApp(true);
  expect((await grant(personal.host)).status).toBe(201);
  const client = new Client({ name: "native-events", version: "1" },
    { extensions: [new EventsClientExtension()], versionNegotiation: { mode: "auto" } });
  await client.connect(new StreamableHTTPClientTransport(new URL("https://mcp.test/mcp"), {
    requestInit: { headers: {
      host: "mcp.test", "x-tinycloud-service-credential": CREDENTIAL, "x-tinycloud-owner-did": fixture.ownerDid,
    } },
    fetch: (input, init) => app.fetch(new Request(input instanceof URL ? input.href : input, init)),
  }));
  cleanup.push(() => client.close());
  const output = fromJsonSchema({ type: "object" }, new AjvJsonSchemaValidator());
  const poll = (cursor?: string) => client.request({ method: "events/poll" as never, params: {
    name: "tinycloud.record.changed", arguments: { space: "applications", prefix: "xyz.tinycloud.tinychat/connectors/" },
    ...(cursor === undefined ? {} : { cursor }),
  } }, output) as Promise<{ events: unknown[]; cursor: string }>;
  const first = await poll();
  expect(first.events).toEqual([]);
  expect(first.cursor).toMatch(/^rec:.+:1$/);
  expect(await poll(first.cursor)).toMatchObject({ events: [], cursor: first.cursor.replace(/:1$/, ":2") });
}, 60_000);

test("a native grant for a recorded node that is not a public host is refused without contacting it", async () => {
  const { personal, grant } = await recordedNodeApp(false);
  const response = await grant(personal.host);
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: "native_grant_rejected" });
  expect(personal.paths).toEqual([]);
}, 60_000);

test("a native grant naming a public node is refused when the owner's record lists a node that is not a public host", async () => {
  const { personal, grant } = await recordedNodeApp(false);
  // The grant names a public node, but activation would go to the record's loopback node.
  const response = await grant("https://personal-node.example");
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: "native_grant_rejected" });
  expect(personal.paths).toEqual([]);
}, 60_000);

test("a native grant naming this server's own node is refused when the owner's record lists a node that is not a public host", async () => {
  const { main, personal, grant } = await recordedNodeApp(false);
  const response = await grant(main.host);
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: "native_grant_rejected" });
  expect(personal.paths).toEqual([]);
}, 60_000);

test("a native grant is refused when the owner's record lists a public node and then one that is not a public host", async () => {
  const lookups: string[] = [];
  const { main, personal, grant } = await recordedNodeApp(false, 0, {
    recordUrls: ({ personal }) => ["https://public-node.example", personal],
    nodeAddressLookup: async (hostname) => {
      lookups.push(hostname);
      return ["93.184.215.14"];
    },
  });
  for (const host of [main.host, "https://public-node.example"]) {
    const response = await grant(host);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "native_grant_rejected" });
  }
  expect(lookups).toContain("public-node.example");
  expect(personal.paths).toEqual([]);
}, 60_000);

test("a native grant is not validated when a node name in the owner's record cannot be resolved", async () => {
  const { main, personal, grant } = await recordedNodeApp(false, 0, {
    recordUrls: () => ["https://unresolved-node.example"],
    nodeAddressLookup: async () => {
      throw Object.assign(new Error("getaddrinfo EAI_AGAIN"), { code: "EAI_AGAIN" });
    },
  });
  const response = await grant(main.host);
  expect(await response.json()).toMatchObject({ error: "native_grant_validation_unavailable" });
  expect(personal.paths).toEqual([]);
}, 60_000);

test("a stored native grant is checked again on each tool call against the nodes the owner's record lists then", async () => {
  for (const allowPrivateNodeHosts of [false, true]) {
    const { main, personal, grant, relist, readTranscript } = await recordedNodeApp(allowPrivateNodeHosts, 0, {
      recordUrls: ({ main }) => [main],
    });
    expect((await grant(main.host)).status).toBe(201);
    expect((await readTranscript()).result).toMatchObject({ status: "ok" });
    expect(main.paths).toContain("/invoke");
    main.paths.length = 0;
    // The record now names the owner's loopback node, which only a store that allows private node hosts uses.
    await relist([personal.host]);
    const read = await readTranscript();
    if (allowPrivateNodeHosts) {
      expect(read.result).toMatchObject({ status: "ok" });
      expect(personal.paths).toContain("/invoke");
    } else {
      expect(read).toMatchObject({ status: 401, error: "native_grant_rejected" });
      expect(personal.paths).toEqual([]);
    }
    expect(main.paths).not.toContain("/invoke");
    for (const dispose of cleanup.splice(0).reverse()) await dispose();
  }
}, 120_000);

test("a tool call does not contact a recorded node that passed the grant check but is refused when routed", async () => {
  // The record lists a node by name, and the name resolves to a public address only while `publicAnswers` lasts.
  const FLIP = "https://flip-node.test";
  let publicAnswers = Number.POSITIVE_INFINITY;
  const lookups: string[] = [];
  const { main, personal, grant, readTranscript } = await recordedNodeApp(false, 0, {
    recordUrls: () => [FLIP],
    hermeticUrl: FLIP,
    nodeAddressLookup: async (hostname) => {
      lookups.push(hostname);
      return publicAnswers-- > 0 ? ["93.184.215.14"] : ["127.0.0.1"];
    },
  });
  // Requests for the named node go to the owner's loopback node, and are recorded. Installed over the fixture's
  // guard, which the hermetic node installs.
  const flipPaths: string[] = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== FLIP) return previousFetch(input, init);
    flipPaths.push(url.pathname);
    const target = new URL(url.pathname + url.search, personal.host).toString();
    return previousFetch(input instanceof Request ? new Request(target, input) : target, init);
  }) as typeof fetch;
  cleanup.push(() => {
    globalThis.fetch = previousFetch;
  });

  expect((await grant(main.host)).status).toBe(201);
  expect((await readTranscript()).result).toMatchObject({ status: "ok" });
  // While the name resolves to a public address, the recorded node serves the tool call.
  expect(flipPaths).toContain("/invoke");

  flipPaths.length = 0;
  personal.paths.length = 0;
  main.paths.length = 0;
  lookups.length = 0;
  // One public answer: this call's grant check passes, and the name then resolves to loopback when it is routed.
  publicAnswers = 1;
  const read = await readTranscript();
  expect(flipPaths).toEqual([]);
  expect(personal.paths).toEqual([]);
  expect(main.paths).not.toContain("/invoke");
  expect(read.result).toMatchObject({ status: "error", error: { code: "NODE_ERROR" } });
  // The grant check and the routing check each looked the name up.
  expect(lookups.length).toBeGreaterThanOrEqual(2);
}, 60_000);

test("a native grant for another node is not activated when the owner's record cannot be read", async () => {
  const { personal, grant } = await recordedNodeApp(true, Number.MAX_SAFE_INTEGER);
  const response = await grant(personal.host);
  expect(await response.json()).toMatchObject({ error: "native_grant_validation_unavailable" });
  expect(personal.paths).toEqual([]);
}, 60_000);

test("a failed registry read stops activation even when a later read would answer", async () => {
  // Only the first registry read fails; a later one would route activation to the record's loopback node.
  const { personal, grant } = await recordedNodeApp(false, 1);
  const response = await grant("https://personal-node.example");
  expect(await response.json()).toMatchObject({ error: "native_grant_validation_unavailable" });
  expect(personal.paths).toEqual([]);
}, 60_000);

test("a native grant for another node is refused when the owner has no location record", async () => {
  const fixture = await createHermeticEncryptedNode({ ownerConnectorCapabilities: true, ownerPrivateKey: OWNER_KEY });
  cleanup.push(() => fixture.stop());
  const main = await nodeProxy(fixture.host);
  const personal = await nodeProxy(fixture.host);
  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-native-unrecorded-"));
  cleanup.push(() => rm(stateDir, { recursive: true, force: true }));
  const config = {
    stateDir,
    stateSecret: STATE_SECRET,
    publicUrl: new URL("https://mcp.test/mcp"),
    nodeHost: main.host,
    openkeyHost: "https://openkey.test",
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
  };
  const { serviceDid } = await new RemoteTenantStore(config).nativeServiceIdentity();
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
  const delegation = await fixture.mintDelegationForAudienceWithPermissions(serviceDid, [
    { service: "tinycloud.sql", space: fixture.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors", actions: ["tinycloud.sql/read"] },
    { service: "tinycloud.kv", space: fixture.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
  ], { expiry: "30m" });
  const response = await app.fetch(new Request("https://mcp.test/native/grant", {
    method: "POST",
    headers: { host: "mcp.test", "content-type": "application/json", "x-tinycloud-service-credential": CREDENTIAL },
    body: JSON.stringify({ delegation: serializeDelegation({ ...delegation, host: personal.host }) }),
  }));
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: "native_grant_rejected" });
}, 60_000);
