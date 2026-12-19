import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { PrivateKeySigner } from "@tinycloud/node-sdk";
import { REGISTRY_NOT_FOUND_BODY, signLocationRecordV2 } from "@tinycloud/sdk-core";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { createHostedMcpApp, type HostedMcpApp } from "./http.js";
import { createHermeticEncryptedNode } from "./test-support/hermetic-node.mjs";
import {
  LINKS_API_ORIGIN,
  OPENKEY_API_ORIGIN,
  installFakeOpenKey,
  openKeyApprovalDelegation,
  type FakeOpenKey,
} from "./test-support/openkey-approval.js";
import { registerMcpFixtureServer, resetMcpRegistryFixture } from "./test-support/registry-fixture.mjs";

const STATE_SECRET = "test-secret-that-is-at-least-thirty-two-bytes";
const SUBJECT = "openkey-user-recorded-node";
const OWNER_KEY = "7".padStart(64, "0");

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  try {
    for (const dispose of cleanup.splice(0).reverse()) await dispose();
  } finally {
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

/**
 * An OpenKey account with a session stored by a hosted server whose own node fronts one hermetic node. The owner has
 * no location record while the session is approved; `listPersonalNode` then gives the owner a record that lists only
 * the owner's loopback node for the session's and the applications space, and `restart` serves the same state from a
 * new server, with no session check remembered.
 */
async function storedOAuthSession(allowPrivateNodeHosts: boolean) {
  const hermetic = await createHermeticEncryptedNode({ ownerPrivateKey: OWNER_KEY });
  cleanup.push(() => hermetic.stop());
  const { nodeId } = await (await fetch(`${hermetic.host}/info`)).json() as { nodeId: string };
  const main = await nodeProxy(hermetic.host);
  const personal = await nodeProxy(hermetic.host);

  let record: unknown;
  const registry = await serve(async (url) => record !== undefined && url.pathname.startsWith("/v2/locations/")
    ? Response.json({ record })
    : new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { "content-type": "application/json" } }));
  const previousRegistry = process.env.TC_REGISTRY_URL;
  process.env.TC_REGISTRY_URL = registry;
  cleanup.push(() => {
    if (previousRegistry === undefined) delete process.env.TC_REGISTRY_URL;
    else process.env.TC_REGISTRY_URL = previousRegistry;
  });

  const openkey: FakeOpenKey = installFakeOpenKey();
  cleanup.push(() => openkey.restore());
  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const publicJwk = { ...await exportJWK(publicKey), kid: "test-key", alg: "EdDSA" };
  const jwks = await serve(async () => Response.json({ keys: [publicJwk] }));
  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-oauth-recorded-"));
  cleanup.push(() => rm(stateDir, { recursive: true, force: true }));

  const start = async (): Promise<{ app: HostedMcpApp; client: Client }> => {
    const app = createHostedMcpApp({
      stateDir,
      stateSecret: STATE_SECRET,
      publicUrl: new URL("https://mcp.test/mcp"),
      nodeHost: main.host,
      openkeyHost: "https://openkey.test",
      openkeyApiHost: OPENKEY_API_ORIGIN,
      linksApiOrigin: LINKS_API_ORIGIN,
      approvalTtlSeconds: 300,
      delegationExpiry: "1h",
      allowPrivateNodeHosts,
      oauthMetadata: {
        issuer: "https://openkey.test/api/auth",
        authorization_endpoint: "https://openkey.test/api/auth/oauth2/authorize",
        token_endpoint: "https://openkey.test/api/auth/oauth2/token",
        jwks_uri: `${jwks}/jwks`,
        registration_endpoint: "https://openkey.test/api/auth/oauth2/register",
        response_types_supported: ["code"],
      },
    });
    cleanup.push(() => app.close());
    const resourceUrl = new URL("/mcp", "https://mcp.test");
    const token = await new SignJWT({
      scope: "openid tinycloud:mcp",
      azp: "claude-test",
      "https://tinycloud.xyz/owner_dids": [hermetic.ownerDid],
    })
      .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
      .setIssuer("https://openkey.test/api/auth")
      .setSubject(SUBJECT)
      .setAudience(resourceUrl.toString())
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    const client = new Client({ name: "hosted-mcp-test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(resourceUrl, {
      authProvider: { token: async () => token },
      fetch: (input, init) => hostedFetch(app, input, init),
    }));
    cleanup.push(() => client.close());
    return { app, client };
  };

  // Approve and store the session while the owner has no record, so it is used on this server's node.
  const first = await start();
  const connect = await first.client.callTool({ name: "tinycloud_connect", arguments: {} });
  expect(connect.structuredContent).toMatchObject({ connected: false });
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const approvalUrl = String(asRecord(connect.structuredContent).approvalUrl);
  const redirect = await openKeyRedirect(first.app, approvalUrl);
  const { request } = await openkey.requestFor(redirect);
  const bootstrap = await openKeyApprovalDelegation({
    request,
    tenantStateRoot: join(stateDir, "tenants", tenantId!),
    privateKey: OWNER_KEY,
  });
  await activateOnNode(hermetic.host, bootstrap);
  const { id } = await openkey.approve(await openKeyRedirect(first.app, approvalUrl), bootstrap);
  expect(await openkey.delivery(id)).toEqual({ status: "stored" });
  expect((await first.client.callTool({ name: "tinycloud_connect", arguments: {} })).structuredContent)
    .toMatchObject({ connected: true });

  const owner = new PrivateKeySigner(OWNER_KEY);
  const listPersonalNode = async () => {
    const nodes = [{ did: nodeId, url: personal.host }];
    record = await signLocationRecordV2({
      version: 2,
      subject: hermetic.ownerDid,
      nodes,
      spaces: [...new Set([String(bootstrap.spaceId), hermetic.applicationsSpaceId])].map((space) => ({
        space: space.toLowerCase(),
        nodes: [{ did: nodeId, mode: "read-write" as const }],
      })),
      encryptionNode: nodeId,
      updated_at: new Date().toISOString(),
      sequence: 1,
    }, { type: "did:pkh", signMessage: (message) => owner.signMessage(message) });
  };
  return { main, personal, listPersonalNode, restart: start };
}

test("a stored OAuth session is not checked or used on a recorded node that is not a public host", async () => {
  for (const allowPrivateNodeHosts of [true, false]) {
    const { personal, listPersonalNode, restart } = await storedOAuthSession(allowPrivateNodeHosts);
    expect(personal.paths).toEqual([]);
    await listPersonalNode();
    const { client } = await restart();
    // Connect checks the stored session; a tool call checks it again and then routes the operation.
    await client.callTool({ name: "tinycloud_connect", arguments: {} });
    const spaces = await client.callTool({ name: "tinycloud_account_spaces_list", arguments: {} });
    if (allowPrivateNodeHosts) {
      // A server that allows private node hosts uses the record's loopback node, so the session reaches it.
      expect(spaces.structuredContent).toMatchObject({ status: "ok" });
      expect(personal.paths).toContain("/invoke");
    } else {
      expect(spaces.structuredContent).not.toMatchObject({ status: "ok" });
      expect(personal.paths).toEqual([]);
    }
    for (const dispose of cleanup.splice(0).reverse()) await dispose();
  }
}, 120_000);

async function openKeyRedirect(app: HostedMcpApp, approvalUrl: string): Promise<URL> {
  const response = await hostedFetch(app, approvalUrl, { redirect: "manual" });
  expect(response.status).toBe(302);
  return new URL(response.headers.get("location")!);
}

/** OpenKey activates the session it signs before posting it back. */
async function activateOnNode(host: string, body: Record<string, unknown>): Promise<void> {
  const authorization = asRecord(body.delegationHeader).Authorization;
  if (typeof authorization !== "string") throw new Error("OpenKey session has no authorization.");
  const response = await fetch(`${host}/delegate`, { method: "POST", headers: { Authorization: authorization } });
  expect(response.status).toBe(200);
}

async function hostedFetch(app: HostedMcpApp, input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? new Request(input, init) : new Request(input.toString(), init);
  const headers = new Headers(request.headers);
  headers.set("host", "mcp.test");
  return app.fetch(new Request(request, { headers }));
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Expected an object.");
  return value as Record<string, unknown>;
}
