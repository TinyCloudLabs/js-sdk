/** One hosted server, an owner with data on a node, and any number of connected MCP apps of that owner. */
import "../../../operations/test-support/test-bootstrap.mjs";
import { expect, spyOn } from "bun:test";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { EventsClientExtension } from "@modelcontextprotocol/client/ext/events";
import { NodeWasmBindings, TinyCloudNode } from "@tinycloud/node-sdk";
import { composeManifestRequest } from "@tinycloud/sdk-core";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { createHostedMcpApp, type HostedMcpApp, type HostedMcpConfig } from "../http.js";
import { RemoteTenantStore } from "../remote-store.js";
import { FakeOpenKeyConnections, RESOURCE_SERVER } from "./openkey-connections.js";
import {
  installFakeOpenKey, LINKS_API_ORIGIN, OPENKEY_API_ORIGIN, OPENKEY_ORIGIN, openKeyApprovalDelegation, ownerDid,
  REQUESTER_KEY, type FakeOpenKey, type StoredApprovalRequest,
} from "./openkey-approval.js";
import { installMcpRegistryFixture, resetMcpRegistryFixture } from "./registry-fixture.mjs";

export const nodeBinary = process.env.TC_MCP_TEST_NODE;
export const PERSON = "openkey-user-1";
export const STATE_SECRET = "mcp-apps-test-secret-with-32-bytes-and-more";
const ISSUER = "https://openkey.test/api/auth";

export type Answer = Record<string, any>;

export interface OwnerNode {
  readonly host: string;
  readonly ownerKey: string;
  readonly ownerDid: string;
  /** Replace the owner's records in the `applications` space with these. */
  readonly put: (entries: Record<string, unknown>) => Promise<void>;
  /** The owner's own client; only on a real node. */
  readonly owner?: TinyCloudNode;
}

export interface World {
  app: HostedMcpApp;
  readonly node: OwnerNode;
  readonly stateDir: string;
  readonly approvals: FakeOpenKey;
  readonly connections: FakeOpenKeyConnections;
  /** Stop the server and start it again on the same state. */
  restart(): Promise<void>;
  stop(): Promise<void>;
  start(): Promise<void>;
  /** The running server's store for one address. */
  store(path: string): RemoteTenantStore;
  /** Move the clock that answers from OpenKey are kept by. */
  advance(ms: number): void;
  /** An access token as OpenKey signs it. */
  token(clientId: string, path: string, claims?: Record<string, unknown>): Promise<string>;
  /** Approve the MCP app in OpenKey and connect it with a new token. */
  signIn(clientId: string, path: string): Promise<Session>;
  /** `events` connects an MCP app that also speaks the change-notice methods. */
  session(token: string, path: string, events?: EventsClientExtension): Promise<Session>;
  /** The JWT OpenKey sends to ask for a session key. */
  sessionKey(path: string, claims: Record<string, unknown>): Promise<Response>;
  /** Approve what a link asks for, exactly; answers the request it stood for and the signed grant. */
  approve(url: string): Promise<StoredApprovalRequest & { delegation: Record<string, unknown> }>;
  /** The directory of an MCP app's tenant at an address, or undefined. */
  tenant(clientId: string, path: string): Promise<string | undefined>;
  request(url: string | URL, init?: RequestInit): Promise<Response>;
}

export interface Session {
  readonly token: string;
  call(tool: string, args?: Record<string, unknown>): Promise<Answer>;
  /** `connect_account` or `tinycloud_connect`, by address. */
  connect(): Promise<Answer>;
  readonly client: Client;
}

export function stateOf(stateDir: string, path: string): string {
  const prefix = path.split("/")[1]!;
  return prefix === "mcp" ? stateDir : join(stateDir, prefix);
}

export async function createWorld(
  cleanups: Array<() => Promise<void> | void>,
  options: { readonly config?: Partial<HostedMcpConfig>; readonly entries?: Record<string, unknown> } = {},
): Promise<World> {
  const node = nodeBinary === undefined ? await hermeticNode(cleanups) : await realNode(cleanups, nodeBinary);
  await node.put(options.entries ?? {});
  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-mcp-apps-"));
  cleanups.push(() => rm(stateDir, { recursive: true, force: true }));
  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const jwk = { ...await exportJWK(publicKey), kid: "test-key", alg: "EdDSA" };
  const inner = globalThis.fetch;
  globalThis.fetch = Object.assign((input: string | URL | Request, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input) === `${ISSUER}/jwks`
      ? Promise.resolve(Response.json({ keys: [jwk] }))
      : inner(input, init), inner);
  const patched = globalThis.fetch;
  cleanups.push(() => { if (globalThis.fetch === patched) globalThis.fetch = inner; });
  const approvals = installFakeOpenKey();
  cleanups.push(() => approvals.restore());
  const connections = await new FakeOpenKeyConnections().load();
  const config: HostedMcpConfig = {
    stateDir,
    stateSecret: STATE_SECRET,
    publicUrl: new URL("https://mcp.test/mcp"),
    nodeHost: node.host,
    openkeyHost: OPENKEY_ORIGIN,
    openkeyApiHost: OPENKEY_API_ORIGIN,
    linksApiOrigin: LINKS_API_ORIGIN,
    approvalTtlSeconds: 300,
    delegationExpiry: "30d",
    allowPrivateNodeHosts: true,
    retireSpacingMs: 0,
    oauthMetadata: {
      issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize`, token_endpoint: `${ISSUER}/token`,
      jwks_uri: `${ISSUER}/jwks`, response_types_supported: ["code"],
    },
    introspection: { endpoint: `${OPENKEY_API_ORIGIN}/api/oauth/resource/introspect`, ...RESOURCE_SERVER, fetch: connections.fetch as typeof fetch },
    ...options.config,
  };
  const sessions: Session[] = [];
  // Every store starts its closing sweep when it is made; that is where the test gets hold of it.
  const stores = new Map<string, RemoteTenantStore>();
  const sweep = RemoteTenantStore.prototype.sweepClosedTenants;
  const sweeping = spyOn(RemoteTenantStore.prototype, "sweepClosedTenants").mockImplementation(function (this: RemoteTenantStore) {
    stores.set(this.tenantsDirectory, this);
    return sweep.call(this);
  });
  cleanups.push(() => sweeping.mockRestore());
  const clock = performance.now.bind(performance);
  let ahead = 0;
  const ticking = spyOn(performance, "now").mockImplementation(() => clock() + ahead);
  cleanups.push(() => ticking.mockRestore());
  const sign = (claims: Record<string, unknown>, path: string, lifetime: string) => new SignJWT({ sub: PERSON, ...claims })
    .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
    .setIssuer(ISSUER)
    .setAudience(new URL(path, "https://mcp.test").toString())
    .setIssuedAt()
    .setExpirationTime(lifetime)
    .sign(privateKey);

  // A stopped server's timers end with its process. This one shares ours, so what it would still post is dropped here.
  let running = 0;
  const launch = (): HostedMcpApp => {
    const run = ++running;
    const send = config.events?.webhookSender;
    if (send === undefined) return createHostedMcpApp(config);
    return createHostedMcpApp({
      ...config,
      events: { ...config.events, webhookSender: async (request) => run === running ? send(request) : { error: "connection_refused" } },
    });
  };
  const world: World = {
    app: launch(),
    node, stateDir, approvals, connections,
    async restart() {
      await world.stop();
      await world.start();
    },
    async stop() {
      await Promise.all(sessions.splice(0).map((session) => session.client.close().catch(() => undefined)));
      await world.app.close();
      running++;
    },
    async start() {
      stores.clear();
      world.app = launch();
      for (let tries = 0; tries < 200 && stores.size < 5; tries++) await Bun.sleep(5);
    },
    store: (path) => stores.get(join(stateOf(stateDir, path), "tenants"))!,
    advance(ms) { ahead += ms; },
    token: (clientId, path, claims = {}) => sign({
      azp: clientId, sid: "session-1", scope: "openid offline_access tinycloud:mcp",
      "https://tinycloud.xyz/owner_dids": [node.ownerDid], ...claims,
    }, path, "12h"),
    async signIn(clientId, path) {
      const sid = connections.connect(PERSON, clientId);
      return world.session(await world.token(clientId, path, { sid }), path);
    },
    async session(token, path, events) {
      const client = new Client(
        { name: "mcp-apps-test", version: "1.0.0" },
        events === undefined ? {} : { extensions: [events], versionNegotiation: { mode: "auto" } },
      );
      await client.connect(new StreamableHTTPClientTransport(new URL(path, "https://mcp.test"), {
        authProvider: { token: async () => token },
        fetch: (input, init) => world.request(input instanceof Request ? input.url : input, init),
      }));
      const call = async (tool: string, args: Record<string, unknown> = {}) =>
        (await client.callTool({ name: tool, arguments: args })).structuredContent as Answer;
      const session: Session = { token, client, call, connect: () => call(path === "/mcp" ? "connect_account" : "tinycloud_connect") };
      sessions.push(session);
      return session;
    },
    async sessionKey(path, claims) {
      const jwt = await sign({ typ: "tinycloud-mcp-session-key+jwt", ...claims }, path, "60s");
      return world.request(new URL("./oauth/session-key", new URL(path, "https://mcp.test")), {
        method: "POST", headers: { authorization: `Bearer ${jwt}` },
      });
    },
    async approve(url) {
      const opened = await world.request(url, { redirect: "manual" });
      expect(opened.status).toBe(302);
      const link = opened.headers.get("location")!;
      const { request } = await approvals.requestFor(link);
      const path = new URL(url).pathname === "/connect" ? "/mcp" : new URL(url).pathname;
      const delegation = await openKeyApprovalDelegation({
        request, privateKey: node.ownerKey,
        tenantStateRoot: join(stateOf(stateDir, path), "tenants", new URL(url).searchParams.get("state")!.split(".")[0]!),
      });
      await activate(node.host, delegation);
      const stored = await approvals.approve(link, delegation);
      expect(await approvals.delivery(stored.id)).toEqual({ status: "stored" });
      return { ...stored, delegation };
    },
    async tenant(clientId, path) {
      const tenants = join(stateOf(stateDir, path), "tenants");
      for (const name of await readdir(tenants).catch(() => [])) {
        const connection = await readFile(join(tenants, name, ".tinycloud/connection.json"), "utf8").catch(() => "{}");
        if ((JSON.parse(connection) as { clientId?: string }).clientId === clientId) return join(tenants, name);
      }
      return undefined;
    },
    request(url, init) {
      const request = new Request(String(url), init);
      const headers = new Headers(request.headers);
      headers.set("host", "mcp.test");
      return world.app.fetch(new Request(request, { headers }));
    },
  };
  for (let tries = 0; tries < 200 && stores.size < 5; tries++) await Bun.sleep(5);
  cleanups.push(async () => {
    await Promise.all(sessions.map((session) => session.client.close().catch(() => undefined)));
    await world.app.close();
  });
  return world;
}

export async function activate(host: string, delegation: Record<string, unknown>): Promise<void> {
  const { Authorization } = delegation.delegationHeader as { Authorization: string };
  const response = await fetch(`${host}/delegate`, { method: "POST", headers: { Authorization } });
  expect(response.status, await response.text()).toBe(200);
}

async function hermeticNode(cleanups: Array<() => Promise<void> | void>): Promise<OwnerNode> {
  // The loopback node lives in node-sdk's test sources, outside this package's build graph.
  const { createHermeticEncryptedNode } = await import(new URL("./hermetic-node.mjs", import.meta.url).href) as {
    createHermeticEncryptedNode(): Promise<{
      host: string; ownerDid: string; ownerPrivateKey: string; applicationsSpaceId: string;
      configureKv(space: string, entries: Record<string, unknown>): void; stop(): void;
    }>;
  };
  const node = await createHermeticEncryptedNode();
  cleanups.push(() => {
    node.stop();
    resetMcpRegistryFixture();
  });
  return {
    host: node.host, ownerKey: node.ownerPrivateKey, ownerDid: node.ownerDid,
    put: async (entries) => node.configureKv(node.applicationsSpaceId, entries),
  };
}

async function realNode(cleanups: Array<() => Promise<void> | void>, binary: string): Promise<OwnerNode> {
  const { startLocalNode } = await import(new URL("../../../node-sdk/src/test-support/local-node.ts", import.meta.url).href) as {
    startLocalNode(binary: string, prefix: string): Promise<{ host: string; stop(): Promise<void> }>;
  };
  const node = await startLocalNode(binary, join(tmpdir(), "mcp-apps-node-"));
  cleanups.push(() => node.stop());
  installMcpRegistryFixture(node.host);
  cleanups.push(() => resetMcpRegistryFixture());
  const did = await ownerDid(REQUESTER_KEY);
  // The owner's own access to the records and secrets these tests set up.
  const capabilityRequest = composeManifestRequest([{
    app_id: "mcp-apps.test", name: "MCP apps test", prefix: "", space: "default", defaults: "all",
    permissions: ["applications", "secrets"].map((space) => ({
      service: "tinycloud.kv", space, path: "", skipPrefix: true, actions: ["get", "put", "del", "list", "metadata"],
    })),
  }]);
  const network = `urn:tinycloud:encryption:${did}:default`;
  capabilityRequest.resources.push(
    { service: "tinycloud.encryption", space: "encryption", path: network, actions: ["tinycloud.encryption/decrypt"] },
    { service: "tinycloud.encryption", space: "encryption", path: `${network}/secrets/`, actions: ["tinycloud.encryption/decrypt", "tinycloud.encryption/key.create"] },
  );
  const owner = new TinyCloudNode({
    host: node.host, privateKey: REQUESTER_KEY, wasmBindings: new NodeWasmBindings(), domain: "mcp.test",
    autoCreateSpace: true, enablePublicSpace: false, capabilityRequest,
  });
  await owner.signIn();
  await owner.waitForAccountRegistrySync();
  const applications = await owner.ensureOwnedSpaceHosted("applications");
  const kv = owner.kvForSpace(applications);
  let present: string[] = [];
  return {
    host: node.host, ownerKey: REQUESTER_KEY, ownerDid: did, owner,
    async put(entries) {
      for (const key of present) if (!(key in entries)) expect((await kv.delete(key)).ok).toBe(true);
      for (const [key, value] of Object.entries(entries)) {
        const written = await kv.put(key, value);
        expect(written.ok, JSON.stringify(written)).toBe(true);
      }
      present = Object.keys(entries);
    },
  };
}
