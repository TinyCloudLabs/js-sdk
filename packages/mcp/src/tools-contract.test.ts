import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";

import { createHostedMcpApp, type HostedMcpApp } from "./http.js";
import { createTinyCloudMcpServer } from "./server.js";
import { TOOL_BINDINGS } from "./tools.js";
import { buildMcpInstructions, parseReadOnlyParam, parseToolsets } from "./toolsets.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

async function startTestHosted(options: { preconnect?: boolean; path?: string } = {}) {
  const path = options.path ?? "/mcp";
  const dir = await mkdtemp(join(tmpdir(), "tinycloud-mcp-contract-"));
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "contract-key";
  jwk.use = "sig";
  jwk.alg = "ES256";
  const jwks = JSON.stringify({ keys: [jwk] });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://openkey.test/jwks.json") {
      return new Response(jwks, { headers: { "content-type": "application/json" } });
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const app: HostedMcpApp = createHostedMcpApp({
    publicUrl: new URL("https://mcp.test/mcp"),
    stateDir: dir,
    stateSecret: "contract-test-secret-with-at-least-32-bytes",
    nodeHost: "https://node.tinycloud.test",
    openkeyHost: "https://openkey.test",
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
    oauthMetadata: {
      issuer: "https://openkey.test/api/auth",
      authorization_endpoint: "https://openkey.test/authorize",
      token_endpoint: "https://openkey.test/token",
      jwks_uri: "https://openkey.test/jwks.json",
      response_types_supported: ["code"],
    },
  });
  cleanups.push(async () => {
    globalThis.fetch = originalFetch;
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  const token = await new SignJWT({
    scope: "tinycloud:mcp offline_access",
    client_id: "contract-client",
    "https://tinycloud.xyz/owner_dids": ["did:pkh:eip155:1:0x1111111111111111111111111111111111111111"],
  })
    .setProtectedHeader({ alg: "ES256", kid: "contract-key" })
    .setIssuer("https://openkey.test/api/auth")
    .setSubject("contract-subject-1")
    .setAudience(`https://mcp.test${path}`)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);

  const withHost = (input: string | URL | Request, init?: RequestInit) => {
    const req = input instanceof Request ? new Request(input, init) : new Request(String(input), init);
    const headers = new Headers(req.headers);
    if (!headers.has("host")) headers.set("host", new URL(req.url).host);
    return new Request(req, { headers });
  };

  const connect = async (pathAndQuery = path) => {
    const url = new URL(pathAndQuery, "https://mcp.test");
    const transport = new StreamableHTTPClientTransport(url, {
      authProvider: { token: async () => token },
      fetch: (input: string | URL | Request, init?: RequestInit) => app.fetch(withHost(input, init)),
    });
    const client = new Client({ name: "contract-test", version: "1.0.0" });
    await client.connect(transport);
    cleanups.push(() => client.close());
    return client;
  };

  if (options.preconnect) {
    // Initialize tenant directory, then write a stored session marker so the tenant looks connected.
    const initClient = await connect();
    await initClient.listTools();
    const { readdir } = await import("node:fs/promises");
    const tenantsDir = join(dir, path.slice(1, -"/mcp".length), "tenants");
    const [tenantId] = await readdir(tenantsDir);
    const profileDir = join(tenantsDir, tenantId!, ".tinycloud", "profiles", "agent");
    await mkdir(profileDir, { recursive: true });
    await writeFile(join(profileDir, "session.json"), JSON.stringify({
      delegationCid: "bafybeiconnectedtest",
      spaceId: "tinycloud:test",
      delegationHeader: { Authorization: "Bearer test" },
    }));
  }

  return { app, token, connect, dir };
}

test("every tool binding has concise description <= 220 chars and non-empty toolsets", () => {
  for (const binding of TOOL_BINDINGS) {
    expect(binding.description.length).toBeLessThanOrEqual(220);
    expect(binding.description.length).toBeGreaterThanOrEqual(20);
    expect(binding.toolsets.length).toBeGreaterThanOrEqual(1);
  }
});

test("hosted /mcp tools/list omits outputSchema, stays under 6,000 rough tokens, and has strict flat schemas", async () => {
  const { connect } = await startTestHosted();
  const client = await connect("/mcp");
  const listed = await client.listTools();
  const wireBytes = Buffer.byteLength(JSON.stringify(listed), "utf8");
  const roughTokens = Math.ceil(wireBytes / 4);

  expect(roughTokens).toBeLessThan(6000);
  expect(listed.tools.map((t) => t.name)).toContain("connect_account");
  expect(listed.tools.map((t) => t.name)).toContain("get_apps_context");
  expect(listed.tools.map((t) => t.name)).toContain("publish_share");
  expect(listed.tools.map((t) => t.name)).toContain("open_share");
  expect(listed.tools.map((t) => t.name)).toContain("manage_shares");

  for (const tool of listed.tools) {
    expect(tool.outputSchema).toBeUndefined();
    expect((tool.description ?? "").length).toBeLessThanOrEqual(220);
    const schema = tool.inputSchema as Record<string, unknown>;
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.anyOf).toBeUndefined();
    expect(schema.oneOf).toBeUndefined();
  }

  const appsCtx = listed.tools.find((t) => t.name === "get_apps_context")!;
  expect(appsCtx.annotations?.readOnlyHint).toBe(true);
  expect((appsCtx.inputSchema.properties as Record<string, unknown>)?.timezone).toBeUndefined();

  const appsWrite = listed.tools.find((t) => t.name === "write_app_records")!;
  expect((appsWrite.inputSchema.properties as Record<string, unknown>)?.timezone).toBeDefined();

  // Unknown arguments are rejected by schema validation before backend execution.
  const rejected = await client.callTool({
    name: "get_auth_status",
    arguments: { unexpectedField: "should-fail" },
  });
  expect(rejected.isError).toBe(true);
});

test("connected tenant hides connect_account from tools/list and instructions, while cached call still works", async () => {
  const { connect } = await startTestHosted({ preconnect: true });
  const client = await connect("/mcp");
  const listed = await client.listTools();
  const names = listed.tools.map((t) => t.name);
  expect(names).not.toContain("connect_account");
  expect(names).toHaveLength(24);

  const instructions = client.getInstructions() ?? "";
  expect(instructions).not.toContain("connect_account");
  expect(instructions).toContain("get_apps_context");

  // Cached client calling connect_account after approval still hits the handler instead of unknown-tool error.
  const res = await client.callTool({ name: "connect_account", arguments: {} });
  expect(res.structuredContent).toBeDefined();
});

for (const path of ["/chatgpt/mcp", "/claude/mcp", "/grok/mcp", "/muse/mcp"]) {
  test(`${path} lists the same tools, tinycloud_connect included, before and after the account is connected`, async () => {
    const fresh = await (await startTestHosted({ path })).connect();
    const { connect } = await startTestHosted({ path, preconnect: true });
    const connected = await connect();
    const { tools } = await connected.listTools();
    expect(tools.map((t) => t.name)).toContain("tinycloud_connect");
    expect(tools).toEqual((await fresh.listTools()).tools);
    expect(connected.getInstructions()).toBe(fresh.getInstructions()!);

    // Caller narrowing still leaves it out.
    for (const query of ["?read_only=true", "?toolsets=apps"]) {
      const narrowed = await connect(`${path}${query}`);
      expect((await narrowed.listTools()).tools.map((t) => t.name)).not.toContain("tinycloud_connect");
    }
  });
}

test("HTTP query narrowing (?read_only=true and ?toolsets=...) filters tools, syncs instructions, and rejects invalid params", async () => {
  const { app, token, connect } = await startTestHosted();

  const roClient = await connect("/mcp?read_only=true");
  const roTools = (await roClient.listTools()).tools;
  expect(roTools.length).toBeGreaterThan(0);
  expect(roTools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  expect(roTools.map((t) => t.name)).not.toContain("connect_account");
  expect(roTools.map((t) => t.name)).not.toContain("put_kv");
  expect(roTools.map((t) => t.name)).not.toContain("execute_sql");
  expect(roClient.getInstructions() ?? "").not.toContain("connect_account");

  const appsRoClient = await connect("/mcp?toolsets=apps&read_only=true");
  const appsRoNames = (await appsRoClient.listTools()).tools.map((t) => t.name);
  expect(appsRoNames).toEqual(["get_apps_context", "read_app_records"]);
  const appsInstructions = appsRoClient.getInstructions() ?? "";
  expect(appsInstructions).toContain("get_apps_context");
  expect(appsInstructions).not.toContain("read_page");
  expect(appsInstructions).not.toContain("request_read_scope");

  const kvClient = await connect("/mcp?toolsets=kv");
  expect((await kvClient.listTools()).tools.map((t) => t.name)).toEqual([
    "list_kv", "get_kv", "put_kv", "delete_kv", "read_page",
  ]);
  expect(kvClient.getInstructions() ?? "").not.toContain("get_apps_context");
  expect(kvClient.getInstructions() ?? "").toContain("read_page");

  const feedClient = await connect("/mcp?toolsets=feed");
  expect((await feedClient.listTools()).tools.map((t) => t.name)).toEqual([
    "publish_feed_card", "list_feed_responses", "record_feed_handling", "reply_feed_card",
  ]);
  const feedRoClient = await connect("/mcp?toolsets=feed&read_only=true");
  expect((await feedRoClient.listTools()).tools.map((t) => t.name)).toEqual(["list_feed_responses"]);

  const badToolset = await app.fetch(new Request("https://mcp.test/mcp?toolsets=bogus", {
    method: "POST",
    headers: { host: "mcp.test", authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}",
  }));
  expect(badToolset.status).toBe(400);

  const badReadOnly = await app.fetch(new Request("https://mcp.test/mcp?read_only=maybe", {
    method: "POST",
    headers: { host: "mcp.test", authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}",
  }));
  expect(badReadOnly.status).toBe(400);
});

test("local stdio server emits concise dynamic instructions and supports readOnly and toolsets narrowing", async () => {
  const server = createTinyCloudMcpServer({
    profile: "default",
    explicitProfile: false,
    allowOwnerProfile: false,
    readOnly: true,
    toolsets: ["kv", "sql"],
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "local-contract-test", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  cleanups.push(() => client.close());

  const listed = await client.listTools();
  const names = listed.tools.map((t) => t.name);
  expect(names).toEqual(["list_kv", "get_kv", "read_page", "query_sql"]);
  expect(listed.tools.every((t) => t.outputSchema === undefined)).toBe(true);
  expect(listed.tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  const instructions = client.getInstructions() ?? "";
  expect(instructions.length).toBeGreaterThan(0);
  expect(instructions).toContain("read_page");
  expect(instructions).not.toContain("request_read_scope");
  expect(instructions).not.toContain("connect_account");
});

test("parseToolsets, parseReadOnlyParam, and buildMcpInstructions validate cleanly", () => {
  expect(parseToolsets(undefined)).toBeUndefined();
  expect(parseToolsets("kv, sql , kv")).toEqual(["kv", "sql"]);
  expect(() => parseToolsets("")).toThrow();
  expect(() => parseToolsets("unknown")).toThrow();

  expect(parseReadOnlyParam(undefined)).toBe(false);
  expect(parseReadOnlyParam("true")).toBe(true);
  expect(parseReadOnlyParam("1")).toBe(true);
  expect(parseReadOnlyParam("false")).toBe(false);
  expect(() => parseReadOnlyParam("yes")).toThrow();

  const pub = buildMcpInstructions({
    surface: "public",
    toolNames: new Set(["tinycloud_apps_context", "tinycloud_apps_read"]),
  });
  expect(pub).toContain("tinycloud_apps_context");
  expect(pub).not.toContain("tinycloud_connect");
  expect(pub).not.toContain("tinycloud_sql_query");
});
