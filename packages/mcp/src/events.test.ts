import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL, REGISTRY_NOT_FOUND_BODY } from "@tinycloud/sdk-core";

import { Client, fromJsonSchema as clientFromJsonSchema, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { AjvJsonSchemaValidator as ClientAjv } from "@modelcontextprotocol/client/validators/ajv";
import {
  EventsClientExtension,
  generateWebhookSecret,
  verifyWebhookRequest,
} from "@modelcontextprotocol/client/ext/events";

import { TINYCLOUD_EVENT_NAMES } from "./events.js";
import { createHostedMcpApp, type HostedMcpApp } from "./http.js";
import {
  LINKS_API_ORIGIN,
  OPENKEY_API_ORIGIN,
  installFakeOpenKey,
  openKeyApprovalDelegation,
  type FakeOpenKey,
} from "./test-support/openkey-approval.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

async function startHostedEventsFixture() {
  const hermeticModule = await import(new URL(
    "./test-support/hermetic-node.mjs",
    import.meta.url,
  ).href) as { createHermeticEncryptedNode(): Promise<any> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  const dir = await mkdtemp(join(tmpdir(), "tinycloud-hosted-events-"));
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "events-key";
  jwk.use = "sig";
  jwk.alg = "ES256";
  const jwks = JSON.stringify({ keys: [jwk] });
  const fakeOpenKey: FakeOpenKey = installFakeOpenKey();
  const registryOrigin = new URL(DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL).origin;
  const baseFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openkey.test/jwks.json") {
      return new Response(jwks, { headers: { "content-type": "application/json" } });
    }
    if (url.startsWith(`${registryOrigin}/`)) {
      return new Response(REGISTRY_NOT_FOUND_BODY, {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return baseFetch(input, init);
  }) as typeof fetch;

  const pendingSecrets: string[] = [];
  const subSecrets = new Map<string, string[]>();
  const deliveredEvents: Array<{ name: string; data: Record<string, unknown> }> = [];
  const webhookReceiver = async (request: Request): Promise<Response> => {
    const verified = await verifyWebhookRequest(request, {
      forSubscription: (id) => subSecrets.get(id) ?? [],
      pending: () => [...pendingSecrets],
    });
    if (verified.kind === "verification" || verified.kind === "rejected") return verified.response;
    if (verified.kind === "event") {
      deliveredEvents.push({
        name: verified.event.name,
        data: verified.event.data as Record<string, unknown>,
      });
    }
    return new Response(null, { status: 204 });
  };

  const app: HostedMcpApp = createHostedMcpApp({
    publicUrl: new URL("https://mcp.test/mcp"),
    stateDir: dir,
    stateSecret: "events-test-secret-with-at-least-32-bytes-len",
    nodeHost: hermetic.host,
    openkeyHost: "https://openkey.test",
    openkeyApiHost: OPENKEY_API_ORIGIN,
    linksApiOrigin: LINKS_API_ORIGIN,
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
    allowPrivateNodeHosts: true,
    oauthMetadata: {
      issuer: "https://openkey.test/api/auth",
      authorization_endpoint: "https://openkey.test/authorize",
      token_endpoint: "https://openkey.test/token",
      jwks_uri: "https://openkey.test/jwks.json",
      response_types_supported: ["code"],
    },
    events: {
      trustedOrigins: ["https://webhook.test"],
      checkIntervalMs: 50,
      defaultNextPollMs: 50,
      webhookSender: async (req) => {
        const res = await webhookReceiver(new Request(req.url, {
          method: "POST",
          headers: req.headers,
          body: req.body,
        }));
        return { status: res.status, body: await res.text() };
      },
    },
  });
  cleanups.push(async () => {
    globalThis.fetch = baseFetch;
    fakeOpenKey.restore();
    await app.close();
    hermetic.stop();
    await rm(dir, { recursive: true, force: true });
  });

  const signToken = (sub: string) => new SignJWT({
    scope: "tinycloud:mcp offline_access",
    client_id: "events-client",
    "https://tinycloud.xyz/owner_dids": [hermetic.ownerDid],
  })
    .setProtectedHeader({ alg: "ES256", kid: "events-key" })
    .setIssuer("https://openkey.test/api/auth")
    .setSubject(sub)
    .setAudience("https://mcp.test/mcp")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);

  const withHost = (input: string | URL | Request, init?: RequestInit) => {
    const req = input instanceof Request ? new Request(input, init) : new Request(String(input), init);
    const headers = new Headers(req.headers);
    if (!headers.has("host")) headers.set("host", new URL(req.url).host);
    return new Request(req, { headers });
  };

  const connectClient = async (sub: string) => {
    const token = await signToken(sub);
    const events = new EventsClientExtension();
    const client = new Client(
      { name: `events-${sub}`, version: "1.0.0" },
      { extensions: [events], versionNegotiation: { mode: "auto" } },
    );
    await client.connect(new StreamableHTTPClientTransport(new URL("https://mcp.test/mcp"), {
      authProvider: { token: async () => token },
      fetch: (input: string | URL | Request, init?: RequestInit) => app.fetch(withHost(input, init)),
    }));
    cleanups.push(() => client.close());
    return { client, events };
  };

  const approveUrl = async (approvalUrl: string, tenantStateRoot: string, activate = false) => {
    const redirectRes = await app.fetch(withHost(approvalUrl, { redirect: "manual" }));
    expect(redirectRes.status).toBe(302);
    const redirect = new URL(redirectRes.headers.get("location")!);
    const { request: approvalReq } = await fakeOpenKey.requestFor(redirect);
    const body = await openKeyApprovalDelegation({
      request: approvalReq,
      tenantStateRoot,
      privateKey: hermetic.ownerPrivateKey,
    });
    if (activate) {
      await fetch(`${hermetic.host}/delegate`, {
        method: "POST",
        headers: { Authorization: String((body.delegationHeader as Record<string, unknown>).Authorization) },
      });
    }
    const { id } = await fakeOpenKey.approve(redirect, body);
    expect(await fakeOpenKey.delivery(id)).toEqual({ status: "stored" });
  };

  return { app, dir, hermetic, withHost, connectClient, approveUrl, pendingSecrets, subSecrets, deliveredEvents };
}

test("SEP-3415 events/list, events/poll, signed webhooks, and principal isolation work end-to-end", async () => {
  const {
    app, dir, hermetic, withHost, connectClient, approveUrl, pendingSecrets, subSecrets, deliveredEvents,
  } = await startHostedEventsFixture();
  hermetic.configureKv(hermetic.applicationsSpaceId, {
    "notes/one": { text: "initial" },
    "xyz.tinycloud.feed/responses/card-1": { choice: "approve" },
  });

  // 1. Server card advertises io.modelcontextprotocol/events with all 3 modes and 3 event types.
  const cardRes = await app.fetch(new Request("https://mcp.test/.well-known/mcp/server-card.json", {
    headers: { host: "mcp.test" },
  }));
  expect(cardRes.status).toBe(200);
  const card = await cardRes.json() as {
    extensions?: Record<string, { deliveryModes: string[]; events: string[] }>;
  };
  expect(card.extensions?.["io.modelcontextprotocol/events"]).toEqual({
    deliveryModes: ["poll", "push", "webhook"],
    events: [...TINYCLOUD_EVENT_NAMES],
  });

  // 2. Connect tenant A and approve bootstrap + read scope for notes/ and xyz.tinycloud.feed/responses/.
  const { client: clientA, events: eventsA } = await connectClient("events-subject-a");
  const listed = await eventsA.list();
  expect(listed.events.map((e) => e.name)).toEqual([...TINYCLOUD_EVENT_NAMES]);

  const connect = await clientA.callTool({ name: "connect_account", arguments: {} });
  const [tenantId] = await readdir(join(dir, "tenants"));
  const tenantStateRoot = join(dir, "tenants", tenantId!);
  await approveUrl(String((connect.structuredContent as Record<string, unknown>).approvalUrl), tenantStateRoot, true);
  expect((await clientA.callTool({ name: "connect_account", arguments: {} })).structuredContent)
    .toMatchObject({ connected: true });

  const scopeReq = await clientA.callTool({
    name: "request_read_scope",
    arguments: { space: "applications", kvPrefixes: ["notes/", "xyz.tinycloud.feed/responses/"] },
  });
  const scopeApproval = (scopeReq.structuredContent as { approval?: { url?: string } }).approval?.url;
  expect(scopeApproval).toBeTruthy();
  await approveUrl(scopeApproval!, tenantStateRoot);

  // 3. Poll tinycloud.record.changed: detects added + removed keys.
  const recordSub = await eventsA.subscribe<{ space: string; key: string; change: string }>({
    name: "tinycloud.record.changed",
    arguments: { space: "applications", prefix: "notes/" },
    delivery: "poll",
  });
  cleanups.push(() => recordSub.cancel());

  await Bun.sleep(100);
  hermetic.configureKv(hermetic.applicationsSpaceId, {
    "notes/two": { text: "added" },
    "xyz.tinycloud.feed/responses/card-1": { choice: "approve" },
  });

  const receivedRecords: Array<{ key: string; change: string }> = [];
  for await (const occ of recordSub) {
    receivedRecords.push({ key: occ.data.key, change: occ.data.change });
    if (receivedRecords.length >= 2) break;
  }
  expect(receivedRecords).toContainEqual({ key: "notes/two", change: "added" });
  expect(receivedRecords).toContainEqual({ key: "notes/one", change: "removed" });
  expect(recordSub.cursor).toBeTruthy();

  // 4. Push (events/stream) tinycloud.feed.responded: detects newly added Feed response card over SSE.
  const feedSub = await eventsA.subscribe<{ cardId: string; key: string; change: string }>({
    name: "tinycloud.feed.responded",
    arguments: {},
    delivery: "push",
  });
  cleanups.push(() => feedSub.cancel());

  await Bun.sleep(100);
  hermetic.configureKv(hermetic.applicationsSpaceId, {
    "notes/two": { text: "added" },
    "xyz.tinycloud.feed/responses/card-1": { choice: "approve" },
    "xyz.tinycloud.feed/responses/card-42": { choice: "ship" },
  });

  let feedEvent: { cardId: string; key: string; change: string } | undefined;
  for await (const occ of feedSub) {
    feedEvent = occ.data;
    break;
  }
  expect(feedEvent).toMatchObject({
    cardId: "card-42",
    key: "xyz.tinycloud.feed/responses/card-42",
    change: "added",
  });

  // 5. Signed webhook subscription for tinycloud.grant.expiring verifies handshake & delivers verified event.
  const secret = generateWebhookSecret();
  pendingSecrets.push(secret);
  const anyObjSchema = clientFromJsonSchema({ type: "object" }, new ClientAjv());
  const subResult = await clientA.request({
    method: "events/subscribe" as never,
    params: {
      name: "tinycloud.grant.expiring",
      arguments: { withinHours: 720 },
      delivery: { mode: "webhook", url: "https://webhook.test/mcp-events", secret },
    },
  }, anyObjSchema) as { subscriptionId?: string; id?: string };
  const subId = subResult.subscriptionId ?? subResult.id!;
  expect(subId).toBeTruthy();
  subSecrets.set(subId, [secret]);

  for (let i = 0; i < 40 && deliveredEvents.length === 0; i += 1) {
    await Bun.sleep(50);
  }
  expect(deliveredEvents.length).toBeGreaterThanOrEqual(1);
  expect(deliveredEvents[0]).toMatchObject({
    name: "tinycloud.grant.expiring",
    data: { service: "tinycloud.kv", expiresAt: expect.any(String) },
  });

  // 6. Principal isolation: tenant B cannot poll without auth or unsubscribe tenant A's webhook subscription.
  const { client: clientB, events: eventsB } = await connectClient("events-subject-b");
  await expect(eventsB.subscribe({
    name: "tinycloud.record.changed",
    arguments: { space: "applications", prefix: "notes/" },
    delivery: "poll",
  })).rejects.toThrow();

  await expect(clientB.request({
    method: "events/unsubscribe" as never,
    params: {
      name: "tinycloud.grant.expiring",
      arguments: { withinHours: 720 },
      delivery: { url: "https://webhook.test/mcp-events" },
    },
  }, anyObjSchema)).rejects.toThrow();

  // Principal A unsubscribes cleanly.
  await expect(clientA.request({
    method: "events/unsubscribe" as never,
    params: {
      name: "tinycloud.grant.expiring",
      arguments: { withinHours: 720 },
      delivery: { url: "https://webhook.test/mcp-events" },
    },
  }, anyObjSchema)).resolves.toBeDefined();
}, 45_000);
