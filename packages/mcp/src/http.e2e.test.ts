import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { createServer, type Server } from "node:http";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import * as fileSystem from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createPortServer } from "node:net";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { ownerFullAccess, serializeDelegation, NodeWasmBindings, TinyCloudNode, type TinyCloudSession } from "@tinycloud/node-sdk";
import { invokeOperation } from "@tinycloud/operations";
import { createOrReusePermissionRequest } from "@tinycloud/operations/artifacts";
import { withTinyCloudStateRoot } from "@tinycloud/operations/state";

import { RemoteTenantStore } from "./remote-store.js";
import { deriveRequesterKey } from "./requester-keys.js";
import { createHostedMcpApp, type HostedMcpApp } from "./http.js";
import { installMcpRegistryFixture, registerMcpFixtureServer, resetMcpRegistryFixture } from "./test-support/registry-fixture.mjs";
import {
  LINKS_API_ORIGIN,
  OPENKEY_API_ORIGIN,
  OTHER_OWNER_KEY,
  REQUESTER_KEY,
  installFakeOpenKey,
  openKeyApprovalDelegation,
  openKeyDelegation,
  ownerDid,
  ownerSpace,
  siweDelegationFromApproval,
  type ApprovalDelivery,
  type FakeOpenKey,
} from "./test-support/openkey-approval.js";

const resources: Array<() => Promise<void>> = [];
const nodeBinary = process.env.TC_MCP_TEST_NODE;
const STATE_SECRET = "test-secret-that-is-at-least-thirty-two-bytes";
/** The running test's fake OpenKey, installed with its first hosted server. */
let openkey: FakeOpenKey | undefined;

afterEach(async () => {
  try {
    await Promise.all(resources.splice(0).reverse().map((dispose) => dispose()));
  } finally {
    resetMcpRegistryFixture();
  }
});

test("official Streamable HTTP client authenticates and starts delegated setup", async () => {
  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-key";
  publicJwk.alg = "EdDSA";
  const jwksServer = await serveJwks(publicJwk);
  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-hosted-e2e-"));
  resources.push(() => rm(stateDir, { recursive: true, force: true }));

  installOpenKey();
  const app = createHostedMcpApp({
    stateDir,
    stateSecret: "test-secret-that-is-at-least-thirty-two-bytes",
    publicUrl: new URL("https://mcp.test/mcp"),
    nodeHost: "https://node.tinycloud.test",
    openkeyHost: "https://openkey.test",
    openkeyApiHost: OPENKEY_API_ORIGIN,
    linksApiOrigin: LINKS_API_ORIGIN,
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
    oauthMetadata: {
      issuer: "https://openkey.test/api/auth",
      authorization_endpoint: "https://openkey.test/api/auth/oauth2/authorize",
      token_endpoint: "https://openkey.test/api/auth/oauth2/token",
      jwks_uri: jwksServer,
      registration_endpoint: "https://openkey.test/api/auth/oauth2/register",
      response_types_supported: ["code"],
    },
  });
  resources.push(() => app.close());

  const token = await new SignJWT({
    scope: "openid tinycloud:mcp",
    azp: "claude-test",
    "https://tinycloud.xyz/owner_dids": [
      "did:pkh:eip155:1:0x1111111111111111111111111111111111111111",
    ],
  })
    .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
    .setIssuer("https://openkey.test/api/auth")
    .setSubject("openkey-user-1")
    .setAudience("https://mcp.test/mcp")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);

  const transport = new StreamableHTTPClientTransport(new URL("https://mcp.test/mcp"), {
    authProvider: { token: async () => token },
    fetch: (input, init) => hostedFetch(app, input, init),
  });
  const client = new Client({ name: "hosted-mcp-test", version: "1.0.0" });
  await client.connect(transport);
  resources.push(() => client.close());

  const tools = await client.listTools();
  // Covers the consolidated hosted /mcp tool matrix (24 tools + connect_account when unconnected).
  // Tuple order: name, readOnlyHint, destructiveHint, idempotentHint, openWorldHint.
  expect(tools.tools.map(({ name, annotations }) => [
    name, annotations?.readOnlyHint, annotations?.destructiveHint,
    annotations?.idempotentHint, annotations?.openWorldHint,
  ])).toEqual([
    ["get_auth_status", true, false, true, false],
    // TC-2469 F5: preserve today's read-only hint despite saving a pending request.
    ["request_read_scope", true, false, true, false],
    ["list_account", true, false, true, true],
    ["list_kv", true, false, true, true],
    ["get_kv", true, false, true, true],
    ["put_kv", false, true, true, true],
    ["delete_kv", false, true, true, true],
    ["read_page", true, false, true, true],
    ["list_knowledge", true, false, true, true],
    ["read_knowledge", true, false, true, true],
    ["query_sql", true, false, true, true],
    ["execute_sql", false, true, false, true],
    ["get_secret", false, false, true, true],
    ["publish_share", false, false, false, true],
    ["open_share", true, false, true, true],
    ["manage_shares", false, true, false, true],
    ["get_apps_context", true, false, true, false],
    ["read_app_records", true, false, true, false],
    ["write_app_records", false, true, false, false],
    // A query rewrites only its own rebuildable derived copy: it does not delete a record.
    ["query_app_records", false, false, true, false],
    ["publish_feed_card", false, false, true, true],
    ["list_feed_responses", true, false, true, true],
    ["record_feed_handling", false, false, true, true],
    // Every call without an issuanceId adds another reply.
    ["reply_feed_card", false, false, false, true],
    ["connect_account", false, false, true, false],
  ]);
  expect(tools.tools).toHaveLength(25);
  expect(tools.tools.map((tool) => tool.name)).toContain("connect_account");
  // TC-834 scopes secrets status to local/stdio; hosted lacks a persistent
  // reauthorization path for a server-revoked session (TC-896).
  expect(tools.tools.map((tool) => tool.name)).not.toContain("check_secrets_status");
  const unknownTool = await client.callTool({ name: "check_secrets_status", arguments: { names: ["MCP_TEST_SECRET"] } })
    .then((value) => JSON.stringify(value), (error: unknown) => String(error));
  expect(unknownTool).toMatch(/check_secrets_status not found|Unknown tool/i);
  expect(unknownTool).not.toContain("tinycloud.secrets.status");
  // Delegations reach hosted tenants only through the owner-bound approval.
  expect(tools.tools.map((tool) => tool.name)).not.toContain("import_auth_grant");

  const result = await client.callTool({ name: "connect_account", arguments: {} });
  const structured = result.structuredContent;
  const approvalUrl = typeof structured === "object" && structured !== null && "approvalUrl" in structured
    ? String(structured.approvalUrl)
    : "";
  expect(result.structuredContent).toMatchObject({
    connected: false,
    sessionDid: expect.stringMatching(/^did:key:/),
    approvalUrl: expect.stringMatching(/^https:\/\/mcp\.test\/connect\?state=/),
  });
  expect(JSON.stringify(result.content)).toContain(approvalUrl);
  expect(JSON.stringify(result.content)).toContain(String(record(structured).expiresAt));

  // Another wallet approving this tenant's link is refused before anything is stored.
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const foreign = await openKeyDelegation({
    tenantStateRoot: join(stateDir, "tenants", tenantId!),
    privateKey: OTHER_OWNER_KEY,
    space: "account",
    abilities: { kv: { "spaces/": ["tinycloud.kv/get", "tinycloud.kv/list"] } },
  });
  expect(await deliverApproval(app, approvalUrl, { ...foreign, note: "<script>untrusted</script>" }))
    .toEqual({ status: "rejected", stage: "owner", code: "APPROVAL_OWNER_MISMATCH", detail: "none" });
  expect(await exists(join(stateDir, "tenants", tenantId!, ".tinycloud/profiles/agent/session.json"))).toBe(false);
}, 60_000);

for (const [surface, resourcePath] of [["hosted", undefined], ["public", "/chatgpt/mcp"]] as const) {
  test(`${surface}: tinycloud_connect says an approval being finished is not a new link to open`, async () => {
    const { client } = await startHostedMcp({
      nodeHost: "https://node.tinycloud.test",
      ownerDids: ["did:pkh:eip155:1:0x1111111111111111111111111111111111111111"],
      ...(resourcePath === undefined ? {} : { resourcePath }),
    });
    const sessionDid = "did:key:z6MkfinishingFinishingFinishingFinishingFinish1";
    const finishing = spyOn(RemoteTenantStore.prototype, "connectStatus")
      .mockResolvedValue({ connected: false, sessionDid, finishing: true, approvalReceived: true });
    const connectTool = surface === "hosted" ? "connect_account" : "tinycloud_connect";
    try {
      const result = await client.callTool({ name: connectTool, arguments: {} });
      expect(result.isError).toBeUndefined();
      expect(result.structuredContent).toEqual({
        connected: false,
        ...(surface === "hosted" ? { sessionDid } : {}),
        finishing: true,
      });
      expect(JSON.stringify(result.content)).toContain("finishing setup");
      expect(JSON.stringify(result.content)).not.toContain("https://");
      // No recent approval: the same answer without the claim that the owner just approved.
      finishing.mockResolvedValue({ connected: false, sessionDid, finishing: true });
      const neutral = await client.callTool({ name: connectTool, arguments: {} });
      expect(neutral.structuredContent).toEqual(result.structuredContent);
      expect(JSON.stringify(neutral.content)).toContain("still confirming the session");
      expect(JSON.stringify(neutral.content)).not.toContain("approval");
    } finally {
      finishing.mockRestore();
    }
  }, 60_000);
}

test("a hosted tool refuses a bad input by naming the field, with the same code, shape and isError as before", async () => {
  const { client } = await startHostedMcp({
    nodeHost: "https://node.tinycloud.test",
    ownerDids: ["did:pkh:eip155:1:0x1111111111111111111111111111111111111111"],
    resourcePath: "/chatgpt/mcp",
  });
  const refused = await client.callTool({ name: "tinycloud_apps_context", arguments: { timezone: "Mars/Olympus" } });
  expect(refused.isError).toBeUndefined();
  expect(record(refused.structuredContent).status).toBe("error");
  expect(record(refused.structuredContent).error).toEqual({
    code: "INPUT_INVALID",
    message: "The operation input is invalid. timezone: An IANA timezone is required.",
    retryable: false,
    details: { issues: [{ code: "custom" }] },
  });
  expect(JSON.stringify(refused.content)).toContain("timezone: An IANA timezone is required.");
  const query = await client.callTool({
    name: "tinycloud_apps_query",
    arguments: { kinds: [{ app: "todos", kind: "todo" }], sql: "DELETE FROM entries" },
  });
  expect(record(record(query.structuredContent).error)).toMatchObject({
    code: "INPUT_INVALID",
    message: "The operation input is invalid. sql: SQL must be one SELECT or WITH query.",
  });
}, 60_000);

test("public plugin enforces its tools, OAuth audience and separate approval state", async () => {
  const ownerDids = ["did:pkh:eip155:1:0x1111111111111111111111111111111111111111"];
  const { app, client, createClient, stateDir } = await startHostedMcp({
    nodeHost: "https://node.tinycloud.test",
    ownerDids,
    resourcePath: "/chatgpt/mcp",
  });
  const tools = (await client.listTools()).tools;
  expect(tools.map((tool) => tool.name).sort()).toEqual([
    "tinycloud_apps_context", "tinycloud_apps_query", "tinycloud_apps_read",
    "tinycloud_apps_write", "tinycloud_connect",
    "tinycloud_knowledge_list", "tinycloud_knowledge_read", "tinycloud_sql_execute",
    "tinycloud_sql_query", "tinycloud_sql_schema_inspect",
  ]);
  expect(tools.find((tool) => tool.name === "tinycloud_apps_write")?.annotations)
    .toMatchObject({ readOnlyHint: false, destructiveHint: true, openWorldHint: false });
  // Context saves only a timezone, and a query rewrites only its derived copy: neither deletes a record.
  for (const name of ["tinycloud_apps_context", "tinycloud_apps_query"]) {
    expect(tools.find((tool) => tool.name === name)?.annotations)
      .toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  }
  expect(tools.find((tool) => tool.name === "tinycloud_apps_read")?.annotations)
    .toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
  for (const name of [
    "tinycloud_secrets_get", "tinycloud_kv_get", "tinycloud_kv_put",
    "tinycloud_auth_request",
    "tinycloud_auth_import", "tinycloud_account_spaces_list", "tinycloud_auth_read_scope", "tinycloud_read",
  ]) {
    const refusal = await client.callTool({ name, arguments: {} })
      .then((value) => JSON.stringify(value), (error: unknown) => String(error));
    expect(refusal).toMatch(/not found|Unknown tool/i);
  }
  const privateClient = await createClient("openkey-user-1", ownerDids, { path: "/mcp" });
  expect((await privateClient.listTools()).tools.map((tool) => tool.name))
    .toEqual(expect.arrayContaining(["get_secret", "get_kv"]));
  for (const [path, audience] of [
    ["/chatgpt/mcp", "https://mcp.test/mcp"],
    ["/mcp", "https://mcp.test/chatgpt/mcp"],
  ]) {
    await expect(createClient("openkey-user-1", ownerDids, { path, audience })).rejects.toThrow();
  }
  const publicStatus = record((await client.callTool({ name: "tinycloud_connect", arguments: {} })).structuredContent);
  const privateStatus = record((await privateClient.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  expect(publicStatus.connected).toBe(false);
  expect(publicStatus.sessionDid).toBeUndefined();
  const publicApproval = new URL(String(publicStatus.approvalUrl));
  const privateApproval = new URL(String(privateStatus.approvalUrl));
  expect(publicApproval.pathname).toBe("/chatgpt/connect");
  expect(privateApproval.pathname).toBe("/connect");
  const redirect = await openKeyRedirect(app, publicApproval.toString());
  expect(redirect.origin).toBe("https://openkey.test");
  // The OpenKey request names the plugin tenant's own key, not the /mcp tenant's.
  const { request: publicRequest } = await fakeOpenKey().requestFor(redirect);
  expect(publicRequest.targetDid).toBe(await tenantKeyDid(join(stateDir, "chatgpt", "tenants")));
  expect(publicRequest.targetDid).not.toBe(String(privateStatus.sessionDid).split("#")[0]);
  // The plugin address signs with its own requester key, which OpenKey lists as ChatGPT via TinyCloud.
  expect(publicRequest.requesterDid).toBe(deriveRequesterKey(STATE_SECRET, "chatgpt").did);
  expect(publicRequest.issuer).toBe(publicRequest.requesterDid!);
  expect(publicRequest.requesterDid).not.toBe(deriveRequesterKey(STATE_SECRET, "hosted").did);
  publicApproval.pathname = "/connect";
  privateApproval.pathname = "/chatgpt/connect";
  expect((await hostedFetch(app, publicApproval)).status).toBe(400);
  expect((await hostedFetch(app, privateApproval)).status).toBe(400);
}, 60_000);

test("each assistant's address serves the plugin's tools under its own audience, approval route and state", async () => {
  const ownerDids = ["did:pkh:eip155:1:0x1111111111111111111111111111111111111111"];
  const { app, client, createClient, stateDir } = await startHostedMcp({
    nodeHost: "https://node.tinycloud.test",
    ownerDids,
    resourcePath: "/chatgpt/mcp",
  });
  const pluginTools = (await client.listTools()).tools;
  for (const prefix of ["claude", "grok", "muse"] as const) {
    const path = `/${prefix}/mcp`;
    const assistant = await createClient("openkey-user-1", ownerDids, { path });
    // Claude's address repeats each title in the annotations; see the next test. Nothing else may differ.
    const tools = (await assistant.listTools()).tools;
    expect(prefix === "claude" ? tools.map(withoutAnnotationTitle) : tools).toEqual(pluginTools);
    // A token issued for one address opens no other, in either direction.
    for (const [target, audience] of [
      [path, "https://mcp.test/mcp"],
      [path, "https://mcp.test/chatgpt/mcp"],
      ["/mcp", `https://mcp.test${path}`],
      ["/chatgpt/mcp", `https://mcp.test${path}`],
    ]) {
      await expect(createClient("openkey-user-1", ownerDids, { path: target!, audience })).rejects.toThrow();
    }
    const status = record((await assistant.callTool({ name: "tinycloud_connect", arguments: {} })).structuredContent);
    expect(status.connected).toBe(false);
    const approval = new URL(String(status.approvalUrl));
    expect(approval.pathname).toBe(`/${prefix}/connect`);
    const redirect = await openKeyRedirect(app, approval.toString());
    const { request } = await fakeOpenKey().requestFor(redirect);
    expect(request.targetDid).toBe(await tenantKeyDid(join(stateDir, prefix, "tenants")));
    expect(request.requesterDid).toBe(deriveRequesterKey(STATE_SECRET, prefix).did);
    // An approval link belongs to the address that issued it.
    approval.pathname = "/chatgpt/connect";
    expect((await hostedFetch(app, approval)).status).toBe(400);
    expect(await readdir(join(stateDir, prefix, "tenants"))).toHaveLength(1);
  }
  expect(await readdir(join(stateDir, "chatgpt", "tenants"))).toHaveLength(1);
}, 60_000);

test("only /claude/mcp repeats each tool's title as annotations.title, and its tools differ in nothing else", async () => {
  const ownerDids = ["did:pkh:eip155:1:0x1111111111111111111111111111111111111111"];
  const { client, createClient } = await startHostedMcp({
    nodeHost: "https://node.tinycloud.test",
    ownerDids,
    resourcePath: "/claude/mcp",
  });
  const claude = (await client.listTools()).tools;
  expect(claude.map((tool) => [tool.name, tool.annotations?.title]).sort()).toEqual([
    ["tinycloud_apps_context", "Personal apps context"],
    ["tinycloud_apps_query", "Query personal records"],
    ["tinycloud_apps_read", "Read personal records"],
    ["tinycloud_apps_write", "Write personal records"],
    ["tinycloud_connect", "Connect TinyCloud"],
    ["tinycloud_knowledge_list", "List installed apps' knowledge bundles"],
    ["tinycloud_knowledge_read", "Read an app's knowledge index or concept"],
    ["tinycloud_sql_execute", "Execute a TinyCloud SQLite DML statement"],
    ["tinycloud_sql_query", "Query a TinyCloud SQLite database"],
    ["tinycloud_sql_schema_inspect", "Inspect a TinyCloud SQLite schema"],
  ]);
  for (const tool of claude) expect(tool.annotations?.title, tool.name).toBe(tool.title);
  const listed = async (path: string) => (await (await createClient("openkey-user-1", ownerDids, { path })).listTools()).tools;
  for (const path of ["/mcp", "/chatgpt/mcp", "/grok/mcp", "/muse/mcp"]) {
    for (const tool of await listed(path)) expect(tool.annotations, `${path} ${tool.name}`).not.toHaveProperty("title");
  }
  expect(claude.map(withoutAnnotationTitle)).toEqual(await listed("/chatgpt/mcp"));
}, 60_000);

/** A listed tool as it would be without the title Claude's address adds to its annotations. */
function withoutAnnotationTitle<T extends { annotations?: { title?: string } }>(tool: T): T {
  if (tool.annotations === undefined) return tool;
  const { title: _title, ...annotations } = tool.annotations;
  return { ...tool, annotations };
}

test("restricted addresses treat formerly pinned app names as personal records, not SQL grants", async () => {
  const { createHermeticEncryptedNode } = await import(new URL("./test-support/hermetic-node.mjs", import.meta.url).href) as {
    createHermeticEncryptedNode(): Promise<HermeticNode>;
  };
  const hermetic = await createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  hermetic.provisionKvSpace(hermetic.applicationsSpaceId);
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost: hermetic.host, ownerDids: [hermetic.ownerDid], resourcePath: "/chatgpt/mcp",
  });
  const first = record((await client.callTool({ name: "tinycloud_connect", arguments: {} })).structuredContent);
  const bootstrapUrl = String(first.approvalUrl);
  const tenants = join(stateDir, "chatgpt", "tenants");
  const [tenantId] = await readdir(tenants);
  const bootstrap = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, bootstrapUrl), tenantStateRoot: join(tenants, tenantId!), privateKey: hermetic.ownerPrivateKey,
  });
  await activateOnNode(hermetic.host, bootstrap);
  expect(await deliverApproval(app, bootstrapUrl, bootstrap)).toEqual({ status: "stored" });

  for (const slug of ["healthlog", "recipes", "guitar"]) {
    const response = record((await client.callTool({
      name: "tinycloud_apps_context", arguments: { app: slug, access: "read" },
    })).structuredContent);
    expect(response.status).toBe("authority_required");
    expect(response.missing).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: `xyz.tinycloud.tinyapps.${slug}/`, actions: ["tinycloud.kv/get", "tinycloud.kv/list"] }),
    ]));
    expect(JSON.stringify(response.missing)).not.toMatch(/sql|kv\/put|kv\/del|sample\./);
  }
}, 60_000);

test("a signed bootstrap and a signed delegation approval let a hosted tool use the stored authority", async () => {
  // The loopback node lives in node-sdk's test sources, outside this package's
  // build graph; stdio.test.ts loads the same fixtures the same way.
  const hermeticModule = await import(new URL(
    "./test-support/hermetic-node.mjs",
    import.meta.url,
  ).href) as { createHermeticEncryptedNode(): Promise<HermeticNode> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost: hermetic.host,
    ownerDids: [hermetic.ownerDid],
  });
  let stage = "connect";
  try {
    const connect = await client.callTool({ name: "connect_account", arguments: {} });
    expect(connect.structuredContent).toMatchObject({ connected: false });
    const [tenantId] = await readdir(join(stateDir, "tenants"));
    const tenantStateRoot = join(stateDir, "tenants", tenantId!);

    stage = "store the signed bootstrap";
    const bootstrapUrl = String(record(connect.structuredContent).approvalUrl);
    const bootstrap = await openKeyApprovalBody({
      redirect: await openKeyRedirect(app, bootstrapUrl),
      tenantStateRoot,
      privateKey: hermetic.ownerPrivateKey,
    });
    // OpenKey activates the session it signs before posting it back.
    await activateOnNode(hermetic.host, bootstrap);
    expect(await deliverApproval(app, bootstrapUrl, bootstrap)).toEqual({ status: "stored" });
    expect((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent)
      .toMatchObject({ connected: true });

    stage = "use the bootstrap";
    expect((await client.callTool({ name: "list_account", arguments: { kind: "spaces" } })).structuredContent)
      .toMatchObject({
        status: "ok",
        output: { spaces: [{ spaceId: hermetic.applicationsSpaceId, name: "applications" }] },
      });

    stage = "request KV authority";
    const kvGet = { space: "applications", key: "agents/demo/profile", representation: "json" };
    const required = record((await client.callTool({ name: "get_kv", arguments: kvGet })).structuredContent);
    expect(required).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
    const delegationUrl = String(record(required.approval).url);
    const redirect = await openKeyRedirect(app, delegationUrl);

    stage = "refuse a foreign approval";
    const foreign = await openKeyApprovalBody({ redirect, tenantStateRoot, privateKey: OTHER_OWNER_KEY });
    expect(await deliverApproval(app, delegationUrl, foreign)).toMatchObject({
      status: "rejected", stage: "owner", code: "APPROVAL_OWNER_MISMATCH",
    });

    stage = "refuse a direct import of a foreign CACAO";
    // The foreign owner's own space, so the delegation would satisfy the
    // stored request: only the missing owner binding should stop it.
    const foreignSpace = await ownerSpace(OTHER_OWNER_KEY, "applications");
    const foreignRequired = record((await client.callTool({
      name: "get_kv",
      arguments: { ...kvGet, space: foreignSpace },
    })).structuredContent);
    expect(foreignRequired).toMatchObject({ status: "authority_required" });
    const foreignCacao = await openKeyApprovalBody({
      redirect: await openKeyRedirect(app, String(record(foreignRequired.approval).url)),
      tenantStateRoot,
      privateKey: OTHER_OWNER_KEY,
    });
    const foreignDelegation = await siweDelegationFromApproval(foreignCacao, tenantStateRoot, hermetic.host);
    const directImport = await client.callTool({
      name: "import_auth_grant",
      arguments: {
        kind: "tinycloud.auth.delegation",
        version: 1,
        requestId: String(record(foreignRequired.request).requestId),
        delegationCid: foreignDelegation.cid,
        delegation: JSON.parse(JSON.stringify(foreignDelegation)),
      },
    }).then(() => undefined, (error: unknown) => error);
    expect(directImport).toBeInstanceOf(Error);
    expect(String(directImport)).toContain("Tool import_auth_grant not found");
    expect(await exists(join(tenantStateRoot, ".tinycloud/profiles/agent/additional-delegations.json"))).toBe(false);
    expect(record((await client.callTool({
      name: "get_kv",
      arguments: { ...kvGet, space: foreignSpace },
    })).structuredContent)).toMatchObject({ status: "authority_required" });

    stage = "store the signed delegation";
    const approval = await openKeyApprovalBody({ redirect, tenantStateRoot, privateKey: hermetic.ownerPrivateKey });
    expect(await deliverApproval(app, delegationUrl, approval)).toEqual({ status: "stored" });

    stage = "use the stored delegation";
    expect((await client.callTool({ name: "get_kv", arguments: kvGet })).structuredContent).toMatchObject({
      status: "ok",
      output: { value: { name: "Ada", role: "operator" }, encoding: "json" },
    });
    hermetic.assertDelegatedKvResources([
      `tinycloud.kv/get:${hermetic.applicationsSpaceId}/kv/agents/demo/profile`,
    ]);
    // The stored authority is exactly what was approved.
    expect((await client.callTool({
      name: "get_kv",
      arguments: { ...kvGet, key: "agents/demo/settings" },
    })).structuredContent).toMatchObject({ status: "authority_required" });
  } catch (error) {
    throw new Error(`${stage}: ${error instanceof Error ? error.message : String(error)}`);
  }
}, 60_000);

test("signed reusable read scope covers future children and digest-bound handoff requires recipient approval", async () => {
  // A static cross-package source import would pull this test-only node fixture
  // into MCP's build graph; load it at runtime as the other hosted tests do.
  const hermeticModule = await import(new URL(
    "./test-support/hermetic-node.mjs",
    import.meta.url,
  ).href) as { createHermeticEncryptedNode(): Promise<HermeticNode> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  const { app, client, stateDir, createClient } = await startHostedMcp({
    nodeHost: hermetic.host, ownerDids: [hermetic.ownerDid],
  });
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const senderRoot = join(stateDir, "tenants", tenantId!);
  const approve = async (url: string, tenantStateRoot: string, bootstrap = false) => {
    const body = await openKeyApprovalBody({
      redirect: await openKeyRedirect(app, url), tenantStateRoot, privateKey: hermetic.ownerPrivateKey,
    });
    if (bootstrap) await activateOnNode(hermetic.host, body);
    expect(await deliverApproval(app, url, body)).toEqual({ status: "stored" });
  };
  const connect = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  await approve(String(connect.approvalUrl), senderRoot, true);
  const scope = { space: "applications", kvPrefixes: ["arbitrary/resources/"], databases: ["inventory"] };
  const described = await client.callTool({
    name: "request_read_scope", arguments: { ...scope, description: "Search TinyCloud app records" },
  });
  expect(described.isError).toBe(true);
  const required = record((await client.callTool({
    name: "request_read_scope", arguments: scope,
  })).structuredContent);
  expect(required).toMatchObject({ status: "authority_required" });
  await approve(String(record(required.approval).url), senderRoot);
  expect((await client.callTool({
    name: "request_read_scope", arguments: scope,
  })).structuredContent).toMatchObject({ status: "ok", output: { access: "not-tested" } });

  // Created after approval: the selected prefix, not a snapshot of existing keys.
  const resource = { kind: "kv", space: "applications", key: "arbitrary/resources/revisions/one" };
  const body = { format: "unregistered.example", content: "λ\n".repeat(40_000) };
  hermetic.configureKv(hermetic.applicationsSpaceId, { [resource.key]: body });
  const expectedBytes = Buffer.from(JSON.stringify(body));
  const oversized = await client.callTool({
    name: "get_kv", arguments: { space: resource.space, key: resource.key, representation: "text" },
  });
  expect(oversized.structuredContent).toMatchObject({
    status: "error", error: { code: "KV_RESPONSE_TOO_LARGE", details: {
      recovery: { action: "read_in_chunks", tool: "read_page", resourceKind: "kv" },
    } },
  });
  const parts: Buffer[] = [];
  let continuation: Record<string, unknown> = {};
  let first: Record<string, unknown> | undefined;
  for (let pageNumber = 0; pageNumber < 30; pageNumber++) {
    const result = await client.callTool({
      name: "read_page", arguments: { ...resource, ...continuation },
    });
    expect(result.structuredContent).toMatchObject({ status: "ok" });
    const page = record(record(result.structuredContent).output);
    first ??= page;
    expect(record(page.binding).sha256).toBe(createHash("sha256").update(expectedBytes).digest("hex"));
    expect(record(page.range).start).toBe(parts.reduce((sum, part) => sum + part.byteLength, 0));
    if (!Array.isArray(result.content)) throw new Error("MCP content must be an array");
    for (const entry of result.content) {
      const block = record(entry);
      if (block.type !== "text" || typeof block.text !== "string") throw new Error("Expected MCP text content");
      expect(block.text.length).toBeLessThan(100_000);
    }
    parts.push(Buffer.from(String(page.value), page.encoding === "base64" ? "base64" : "utf8"));
    if (page.complete) {
      expect(page.continuation).toBeNull();
      break;
    }
    continuation = record(page.continuation);
  }
  expect(Buffer.concat(parts)).toEqual(expectedBytes);
  expect((await client.callTool({
    name: "read_page",
    arguments: { ...resource, key: "arbitrary/sibling/private" },
  })).structuredContent).toMatchObject({ status: "authority_required" });

  // A portable binding carries no authority. A different tenant must approve
  // its own session, then the exact source, before accepting the same binding.
  const beforeRecipient = new Set(await readdir(join(stateDir, "tenants")));
  const recipient = await createClient("independent-read-recipient");
  const recipientConnect = record((await recipient.callTool({
    name: "connect_account", arguments: {},
  })).structuredContent);
  const recipientId = (await readdir(join(stateDir, "tenants"))).find((id) => !beforeRecipient.has(id))!;
  const recipientRoot = join(stateDir, "tenants", recipientId);
  await approve(String(recipientConnect.approvalUrl), recipientRoot, true);
  const handoff = { ...resource, expected: first!.binding, pageBytes: 8 };
  const recipientRequired = record((await recipient.callTool({
    name: "read_page", arguments: handoff,
  })).structuredContent);
  expect(recipientRequired).toMatchObject({ status: "authority_required" });
  await approve(String(record(recipientRequired.approval).url), recipientRoot);
  expect((await recipient.callTool({
    name: "read_page", arguments: handoff,
  })).structuredContent).toMatchObject({
    status: "ok", output: { binding: first!.binding, range: { start: 0, end: 8 }, value: '{"format' },
  });
  expect((await recipient.callTool({
    name: "read_page", arguments: { ...resource, key: "arbitrary/resources/another" },
  })).structuredContent).toMatchObject({ status: "authority_required" });

  hermetic.configureKv(hermetic.applicationsSpaceId, { [resource.key]: { ...body, revision: 2 } });
  expect((await client.callTool({
    name: "read_page", arguments: { ...resource, ...record(first!.continuation) },
  })).structuredContent).toMatchObject({ status: "error", error: { code: "READ_SOURCE_CHANGED" } });
}, 90_000);

// A node answers a revoked chain with plain text before 1.25.17 and with a JSON envelope since.
for (const form of ["text", "envelope"] as const) {
for (const marker of ["delegation-revoked", "delegation-ancestor-revoked"] as const) {
  test(`a definitive bootstrap ${marker} response (${form}) renews one tenant once under concurrent connects`, async () => {
    const { hermetic, proxy, app, client, createClient, stateRoot, stateDir, bootstrap, approve } =
      await setupProxiedSession();
    const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
    const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
    const profilePath = join(stateRoot, ".tinycloud/profiles/agent/profile.json");
    const original = await readFile(sessionPath, "utf8");
    const authorization = String(record(bootstrap.delegationHeader).Authorization);
    const cid = String(bootstrap.delegationCid);
    const key = { space: "applications", key: "agents/demo/profile", representation: "json" };
    const required = record((await client.callTool({ name: "get_kv", arguments: key })).structuredContent);
    await approve(String(record(required.approval).url));
    const invokedRequest = record((await client.callTool({
      name: "get_kv", arguments: { ...key, key: "agents/demo/settings" },
    })).structuredContent);
    const invokedCid = String((await approve(String(record(invokedRequest.approval).url))).delegationCid);
    expect(invokedCid).not.toBe(cid);
    expect(await exists(additionalPath)).toBe(true);
    const other = await createClient("openkey-user-2");
    const otherConnect = record((await other.callTool({ name: "connect_account", arguments: {} })).structuredContent);
    const [otherId] = (await readdir(join(stateDir, "tenants")))
      .filter((entry) => stateRoot !== join(stateDir, "tenants", entry));
    const otherRoot = join(stateDir, "tenants", otherId!);
    const otherBody = await openKeyApprovalBody({
      redirect: await openKeyRedirect(app, String(otherConnect.approvalUrl)),
      tenantStateRoot: otherRoot, privateKey: hermetic.ownerPrivateKey,
    });
    await activateOnNode(proxy.host, otherBody);
    expect(await deliverApproval(app, String(otherConnect.approvalUrl), otherBody)).toEqual({ status: "stored" });
    const otherSessionPath = join(otherRoot, ".tinycloud/profiles/agent/session.json");
    const otherOriginal = await readFile(otherSessionPath, "utf8");
    const before = proxy.probes();
    const epochBefore = Number(record(JSON.parse(await readFile(profilePath, "utf8"))).approvalEpoch ?? 0);
    const nodeText = marker === "delegation-revoked"
      ? `delegation-revoked: ${cid}`
      : `delegation-ancestor-revoked: ancestor=${cid} invoked=${invokedCid}`;
    proxy.onInvocation = async (actions) => {
      if (!respondsTo(actions, "tinycloud.kv/list", "spaces/")) return undefined;
      await Promise.resolve();
      return form === "text"
        ? new Response(`Invalid invocation: ${nodeText}`, { status: 401 })
        : revocationEnvelope(nodeText);
    };
    // No pending approval exists yet: this exercises the first pending write,
    // the probe, and the persistent cleanup under concurrent HTTP requests.
    const replies = await Promise.all(Array.from({ length: 6 }, () =>
      client.callTool({ name: "connect_account", arguments: {} })));
    const renewed = record(replies[0]!.structuredContent);
    const renewedUrl = String(renewed.approvalUrl);
    for (const reply of replies) {
      assertPublicReplyOmitsNodeData(reply, cid, authorization, nodeText, marker);
      expect(record(reply.structuredContent).approvalUrl === renewedUrl).toBe(true);
    }
    expect(renewed).toMatchObject({ connected: false, approvalUrl: expect.stringContaining("/connect?state=") });
    expect(proxy.probes() - before).toBe(1);
    expect(Number(record(JSON.parse(await readFile(profilePath, "utf8"))).approvalEpoch)).toBe(epochBefore + 1);
    expect(await exists(sessionPath)).toBe(false);
    expect(await exists(additionalPath)).toBe(false);
    expect(await readFile(otherSessionPath, "utf8") === otherOriginal).toBe(true);
    proxy.onInvocation = undefined;
    expect((await other.callTool({ name: "connect_account", arguments: {} })).structuredContent)
      .toMatchObject({ connected: true });
    const stale = await deliverApproval(app, renewedUrl, bootstrap);
    expect(stale.status).toBe("rejected");
    assertPublicReplyOmitsNodeData(stale, cid, authorization, nodeText, marker);
    assertPublicReplyOmitsNodeData(fakeOpenKey().diagnostics, cid, authorization, nodeText);
    const fresh = await approve(renewedUrl);
    expect((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent)
      .toMatchObject({ connected: true });
    expect(await readFile(sessionPath, "utf8") === original).toBe(false);
  }, 90_000);
}
}

test("a cleared approval cannot be restored by a delayed pending-file writer", async () => {
  const { hermetic, proxy, app, client, stateRoot, bootstrap, approve } = await setupProxiedSession();
  const request = record((await client.callTool({
    name: "get_kv",
    arguments: { space: "applications", key: "agents/demo/profile", representation: "json" },
  })).structuredContent);
  expect(request.status).toBe("authority_required");
  const oldUrl = String(record(request.approval).url);
  const oldRedirect = await openKeyRedirect(app, oldUrl);
  const nonce = new URL(oldUrl).searchParams.get("state")!.split(".")[1]!;
  const pendingPath = join(stateRoot, ".tinycloud/profiles/agent/pending", `${nonce}.json`);
  const pendingBytes = await readFile(pendingPath);
  const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
  const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  const bootstrapCid = String(bootstrap.delegationCid);
  proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/list", "spaces/")
    ? new Response(`delegation-revoked: ${bootstrapCid}`, { status: 401 })
    : undefined;
  const renewed = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  const renewedUrl = String(renewed.approvalUrl);
  expect(renewed).toMatchObject({ connected: false, approvalUrl: expect.stringContaining("/connect?state=") });
  expect(await exists(sessionPath)).toBe(false);
  expect(await exists(additionalPath)).toBe(false);

  // A writer that started before cleanup may put the old file back afterwards.
  await mkdir(join(stateRoot, ".tinycloud/profiles/agent/pending"), { recursive: true });
  await writeFile(pendingPath, pendingBytes);
  const freshOldApproval = await openKeyApprovalBody({
    redirect: oldRedirect, tenantStateRoot: stateRoot, privateKey: hermetic.ownerPrivateKey,
  });
  expect((await hostedFetch(app, oldUrl, { redirect: "manual" })).status).toBe(400);
  // Approved in OpenKey after the cleanup, the old request is never collected.
  const { id: oldRequest } = await fakeOpenKey().approve(oldRedirect, freshOldApproval);
  await client.callTool({ name: "connect_account", arguments: {} });
  expect(fakeOpenKey().fetches(oldRequest)).toBe(0);
  expect(await exists(pendingPath)).toBe(false);
  expect(await exists(sessionPath)).toBe(false);
  expect(await exists(additionalPath)).toBe(false);
  proxy.onInvocation = undefined;
  await approve(renewedUrl);
  expect((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent)
    .toMatchObject({ connected: true });
}, 90_000);

test("distinct concurrent node checks share one tenant approval cleanup", async () => {
  const { hermetic, proxy, client, createClient, stateRoot, bootstrap } = await setupProxiedSession();
  const alternate = await createClient("openkey-user-1", [
    hermetic.ownerDid,
    await ownerDid(OTHER_OWNER_KEY),
  ]);
  const profilePath = join(stateRoot, ".tinycloud/profiles/agent/profile.json");
  const before = Number(record(JSON.parse(await readFile(profilePath, "utf8"))).approvalEpoch ?? 0);
  const cid = String(bootstrap.delegationCid);
  let arrivals = 0;
  let release!: () => void;
  const bothArrived = new Promise<void>((resolve) => { release = resolve; });
  proxy.onInvocation = async (actions) => {
    if (!respondsTo(actions, "tinycloud.kv/list", "spaces/")) return undefined;
    if (++arrivals === 2) release();
    await bothArrived;
    return new Response(`delegation-revoked: ${cid}`, { status: 401 });
  };
  const replies = await Promise.all([client, alternate].map((caller) =>
    caller.callTool({ name: "connect_account", arguments: {} })));
  expect(arrivals).toBe(2);
  for (const reply of replies) {
    assertPublicReplyOmitsNodeData(reply, cid, String(record(bootstrap.delegationHeader).Authorization));
    expect(reply.structuredContent).toMatchObject({ connected: false });
  }
  expect(Number(record(JSON.parse(await readFile(profilePath, "utf8"))).approvalEpoch)).toBe(before + 1);
  expect(await exists(join(stateRoot, ".tinycloud/profiles/agent/session.json"))).toBe(false);
}, 90_000);

test("a prior session file cannot be probed again while fresh approval is required", async () => {
  const { proxy, client, stateRoot, bootstrap } = await setupProxiedSession();
  const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
  const priorSession = await readFile(sessionPath, "utf8");
  const cid = String(bootstrap.delegationCid);
  proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/list", "spaces/")
    ? new Response(`delegation-revoked: ${cid}`, { status: 401 })
    : undefined;
  const revoked = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  expect(revoked).toMatchObject({ connected: false, approvalUrl: expect.stringContaining("/connect?state=") });
  expect(await exists(sessionPath)).toBe(false);
  const probes = proxy.probes();
  // A delayed writer may restore older bytes after the cleanup has completed.
  await writeFile(sessionPath, priorSession);
  proxy.onInvocation = undefined;
  const renewed = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  expect(renewed).toMatchObject({ connected: false, approvalUrl: revoked.approvalUrl });
  expect(proxy.probes()).toBe(probes);
}, 90_000);

test("a node check already in flight cannot restore a withdrawn connection", async () => {
  const { hermetic, proxy, client, createClient, stateRoot, bootstrap } = await setupProxiedSession();
  const alternate = await createClient("openkey-user-1", [
    hermetic.ownerDid,
    await ownerDid(OTHER_OWNER_KEY),
  ]);
  const cid = String(bootstrap.delegationCid);
  let arrivals = 0;
  let enteredFirst!: () => void;
  const firstArrived = new Promise<void>((resolve) => { enteredFirst = resolve; });
  let admitFirst!: () => void;
  let admitSecond!: () => void;
  const secondArrived = new Promise<void>((resolve) => { admitFirst = resolve; });
  const releaseSecond = new Promise<void>((resolve) => { admitSecond = resolve; });
  proxy.onInvocation = async (actions) => {
    if (!respondsTo(actions, "tinycloud.kv/list", "spaces/")) return undefined;
    if (++arrivals === 1) {
      enteredFirst();
      await secondArrived;
      return new Response(`delegation-revoked: ${cid}`, { status: 401 });
    }
    admitFirst();
    await releaseSecond;
    return undefined;
  };
  const first = client.callTool({ name: "connect_account", arguments: {} });
  await firstArrived;
  const second = alternate.callTool({ name: "connect_account", arguments: {} });
  await secondArrived;
  expect((await first).structuredContent).toMatchObject({ connected: false });
  admitSecond();
  expect((await second).structuredContent).toMatchObject({ connected: false });
  expect(await exists(join(stateRoot, ".tinycloud/profiles/agent/session.json"))).toBe(false);
  expect(arrivals).toBe(2);
}, 90_000);

test("a positive node check expires within thirty seconds and an unsuccessful probe is not cached", async () => {
  const { proxy, client, stateRoot, bootstrap, approve } = await setupProxiedSession();
  const now = Date.now();
  const clock = spyOn(Date, "now");
  const call = () => client.callTool({ name: "get_auth_status", arguments: {} });
  const baseline = proxy.probes();
  try {
    clock.mockReturnValue(now + 29_000);
    proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/list", "spaces/")
      ? new Response("node unavailable", { status: 503 })
      : undefined;
    expect(record((await call()).structuredContent).status).toBe("ok");
    expect(proxy.probes()).toBe(baseline);
    clock.mockReturnValue(now + 31_000);
    expect(record((await call()).structuredContent).status).toBe("ok");
    expect(proxy.probes()).toBe(baseline + 1);
    const cid = String(bootstrap.delegationCid);
    proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/list", "spaces/")
      ? new Response(`delegation-revoked: ${cid}`, { status: 401 })
      : undefined;
    const refusal = await call();
    assertPublicReplyOmitsNodeData(refusal, cid, String(record(bootstrap.delegationHeader).Authorization));
    expect(record(refusal.structuredContent)).toMatchObject({ status: "error" });
    expect(proxy.probes()).toBe(baseline + 2);
    expect(await exists(join(stateRoot, ".tinycloud/profiles/agent/session.json"))).toBe(false);
    proxy.onInvocation = undefined;
    const status = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
    const url = String(status.approvalUrl);
    expect(status.connected).toBe(false);
    await approve(url);
    expect(record((await call()).structuredContent).status).toBe("ok");
  } finally {
    clock.mockRestore();
    proxy.onInvocation = undefined;
  }
}, 90_000);

test("node errors without a definitive refusal preserve stored authority and discovery", async () => {
  const { proxy, client, stateRoot, bootstrap, approve } = await setupProxiedSession();
  const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
  const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  const key = { space: "applications", key: "agents/demo/profile", representation: "json" };
  const required = record((await client.callTool({ name: "get_kv", arguments: key })).structuredContent);
  const grant = await approve(String(record(required.approval).url));
  const initial = await readFile(sessionPath, "utf8");
  const initialAdditional = await readFile(additionalPath, "utf8");
  const authorization = String(record(bootstrap.delegationHeader).Authorization);
  const cid = String(bootstrap.delegationCid);
  for (const [status, text] of [
    [401, "Invalid invocation: signature not yet valid; clock-skew"],
    [403, "database temporarily unavailable"],
    [429, "rate limited by node"],
    [503, "node unavailable"],
    [200, "{malformed-json"],
  ] as const) {
    proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/list", "spaces/")
      ? new Response(text, { status, headers: { "content-type": "application/json" } })
      : undefined;
    const tools = await client.listTools();
    expect(tools.tools.some((tool) => tool.name === "get_kv")).toBe(true);
    const reply = await client.callTool({ name: "connect_account", arguments: {} });
    assertPublicReplyOmitsNodeData(reply, cid, authorization, text);
    expect(reply.structuredContent).toMatchObject({ connected: false });
    expect(record(reply.structuredContent).approvalUrl).toBeUndefined();
    expect(await readFile(sessionPath, "utf8") === initial).toBe(true);
    expect(await readFile(additionalPath, "utf8") === initialAdditional).toBe(true);
    assertPublicReplyOmitsNodeData(reply, String(grant.delegationCid));
  }
}, 90_000);

test("node connection refusal does not break initialization, tools/list or a saved connection", async () => {
  const { proxy, client, createClient, stateRoot, bootstrap, approve } = await setupProxiedSession();
  const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
  const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  const required = record((await client.callTool({
    name: "get_kv",
    arguments: { space: "applications", key: "agents/demo/profile", representation: "json" },
  })).structuredContent);
  await approve(String(record(required.approval).url));
  const initial = await readFile(sessionPath, "utf8");
  const initialAdditional = await readFile(additionalPath, "utf8");
  await proxy.stop();
  const resumed = await createClient("openkey-user-1");
  expect((await resumed.listTools()).tools.length).toBeGreaterThan(0);
  expect((await client.listTools()).tools.some((tool) => tool.name === "get_kv")).toBe(true);
  const status = await resumed.callTool({ name: "connect_account", arguments: {} });
  assertPublicReplyOmitsNodeData(
    status, String(bootstrap.delegationCid), String(record(bootstrap.delegationHeader).Authorization),
  );
  expect(status.structuredContent).toMatchObject({ connected: false });
  expect(record(status.structuredContent).approvalUrl).toBeUndefined();
  expect(await readFile(sessionPath, "utf8") === initial).toBe(true);
  expect(await readFile(additionalPath, "utf8") === initialAdditional).toBe(true);
  const freshClient = await createClient("openkey-user-new");
  expect((await freshClient.listTools()).tools.length).toBeGreaterThan(0);
  expect((await freshClient.callTool({ name: "connect_account", arguments: {} })).structuredContent)
    .toMatchObject({ connected: false, approvalUrl: expect.stringContaining("/connect?state=") });
}, 90_000);

for (const form of ["text", "envelope"] as const) {
for (const marker of ["delegation-revoked", "delegation-ancestor-revoked"] as const) {
  test(`a scoped ${marker} refusal (${form}) removes only its exact grant under concurrent operations`, async () => {
    const { hermetic, proxy, app, client, createClient, stateDir, stateRoot, bootstrap, approve } =
      await setupProxiedSession();
    const primary = { space: "applications", key: "agents/demo/profile", representation: "json" };
    const secondary = { ...primary, key: "agents/demo/settings" };
    const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
    const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
    const profilePath = join(stateRoot, ".tinycloud/profiles/agent/profile.json");
    const initialSession = await readFile(sessionPath, "utf8");
    const primaryRequest = record((await client.callTool({
      name: "get_kv", arguments: primary,
    })).structuredContent);
    expect(primaryRequest.status).toBe("authority_required");
    const primaryBody = await approve(String(record(primaryRequest.approval).url));
    const primaryCid = String(primaryBody.delegationCid);
    expect((await client.callTool({ name: "get_kv", arguments: primary })).structuredContent)
      .toMatchObject({ status: "ok", output: { value: { name: "Ada" } } });
    const secondaryRequest = record((await client.callTool({
      name: "get_kv", arguments: secondary,
    })).structuredContent);
    expect(secondaryRequest.status).toBe("authority_required");
    const secondaryBody = await approve(String(record(secondaryRequest.approval).url));
    const secondaryCid = String(secondaryBody.delegationCid);
    const initialAdditional = await readFile(additionalPath, "utf8");
    expect((JSON.parse(initialAdditional) as unknown[]).length).toBe(2);
    const bootstrapCid = String(bootstrap.delegationCid);
    const authorization = String(record(bootstrap.delegationHeader).Authorization);
    const epochBefore = Number(record(JSON.parse(await readFile(profilePath, "utf8"))).approvalEpoch ?? 0);
    const other = await createClient("openkey-user-scoped-other");
    const otherLink = record((await other.callTool({ name: "connect_account", arguments: {} })).structuredContent);
    const [otherId] = (await readdir(join(stateDir, "tenants")))
      .filter((entry) => stateRoot !== join(stateDir, "tenants", entry));
    const otherRoot = join(stateDir, "tenants", otherId!);
    const otherBody = await openKeyApprovalBody({
      redirect: await openKeyRedirect(app, String(otherLink.approvalUrl)),
      tenantStateRoot: otherRoot, privateKey: hermetic.ownerPrivateKey,
    });
    await activateOnNode(proxy.host, otherBody);
    expect(await deliverApproval(app, String(otherLink.approvalUrl), otherBody)).toEqual({ status: "stored" });
    const otherSessionPath = join(otherRoot, ".tinycloud/profiles/agent/session.json");
    const otherInitial = await readFile(otherSessionPath, "utf8");

    const clockSkew = "Invalid invocation: signature not yet valid";
    proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/get", primary.key)
      ? new Response(clockSkew, { status: 401 })
      : undefined;
    const temporary = await client.callTool({ name: "get_kv", arguments: primary });
    assertPublicReplyOmitsNodeData(temporary, clockSkew, primaryCid, secondaryCid, authorization);
    expect(record(temporary.structuredContent)).toMatchObject({ status: "error", error: { code: "AUTH_REQUIRED" } });
    expect(await readFile(additionalPath, "utf8") === initialAdditional).toBe(true);
    expect(Number(record(JSON.parse(await readFile(profilePath, "utf8"))).approvalEpoch ?? 0)).toBe(epochBefore);

    const nodeText = marker === "delegation-revoked"
      ? `delegation-revoked: ${primaryCid}`
      : `delegation-ancestor-revoked: ancestor=${primaryCid} invoked=${String(otherBody.delegationCid)}`;
    proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/get", primary.key)
      ? (form === "text" ? new Response(nodeText, { status: 401 }) : revocationEnvelope(nodeText))
      : undefined;
    const refusals = await Promise.all(Array.from({ length: 4 }, () =>
      client.callTool({ name: "get_kv", arguments: primary })));
    for (const reply of refusals) {
      assertPublicReplyOmitsNodeData(
        reply, nodeText, primaryCid, secondaryCid, bootstrapCid, authorization, marker,
      );
    }
    const renewed = record(refusals[0]!.structuredContent);
    expect(renewed).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
    expect(record(renewed.retry).inputDigest).toBe(record(primaryRequest.retry).inputDigest);
    const renewedUrl = String(record(renewed.approval).url);
    for (const reply of refusals) {
      const result = record(reply.structuredContent);
      expect(result.status).toBe("authority_required");
      expect(String(record(result.approval).url) === renewedUrl).toBe(true);
    }
    const requested = record(renewed.request).requested as unknown[];
    expect(requested.some((entry) => record(entry).path === primary.key)).toBe(true);
    expect(Number(record(JSON.parse(await readFile(profilePath, "utf8"))).approvalEpoch)).toBe(epochBefore + 1);
    const retained = await readFile(additionalPath, "utf8");
    expect(retained.includes(secondaryCid)).toBe(true);
    expect(retained.includes(primaryCid)).toBe(false);
    expect(await readFile(sessionPath, "utf8") === initialSession).toBe(true);
    expect(await readFile(otherSessionPath, "utf8") === otherInitial).toBe(true);
    proxy.onInvocation = undefined;
    expect((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent)
      .toMatchObject({ connected: true });
    expect((await other.callTool({ name: "connect_account", arguments: {} })).structuredContent)
      .toMatchObject({ connected: true });
    const secondaryResult = record((await client.callTool({
      name: "get_kv", arguments: secondary,
    })).structuredContent);
    expect(secondaryResult.status).not.toBe("authority_required");
    const again = record((await client.callTool({ name: "get_kv", arguments: primary })).structuredContent);
    expect(again).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
    expect(String(record(again.approval).url) === String(record(primaryRequest.approval).url)).toBe(false);
  }, 90_000);
}
}

test("a revoked SQL approval is asked for again, like a missing one", async () => {
  const { proxy, client, stateRoot, approve } = await setupProxiedSession();
  const query = { space: "applications", database: "xyz.tinycloud.demo/notes", sql: "SELECT 1" };
  const required = record((await client.callTool({ name: "query_sql", arguments: query })).structuredContent);
  expect(required).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
  const cid = String((await approve(String(record(required.approval).url))).delegationCid);
  const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  expect(await readFile(additionalPath, "utf8")).toContain(cid);

  const nodeText = `delegation-revoked: ${cid}`;
  proxy.onInvocation = (actions) => actions.some((entry) => entry.action === "tinycloud.sql/read")
    ? revocationEnvelope(nodeText)
    : undefined;
  const reply = await client.callTool({ name: "query_sql", arguments: query });
  assertPublicReplyOmitsNodeData(reply, nodeText, cid);
  const renewed = record(reply.structuredContent);
  expect(renewed).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
  expect(String(record(renewed.approval).url)).not.toBe(String(record(required.approval).url));
  expect(record(renewed.retry).inputDigest).toBe(record(required.retry).inputDigest);
  expect(await exists(additionalPath)).toBe(false);
  proxy.onInvocation = undefined;
  expect((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent)
    .toMatchObject({ connected: true });
}, 90_000);

test("a revoked records approval is asked for again by the personal-record tools, and a new approval restores them", async () => {
  const { hermetic, proxy, client, approve } = await setupProxiedSession();
  hermetic.provisionKvSpace(await ownerSpace(hermetic.ownerPrivateKey, "applications"));
  hermetic.provisionKvSpace(await ownerSpace(hermetic.ownerPrivateKey, "default"));
  const required = record((await client.callTool({
    name: "get_apps_context", arguments: { app: "fitness" },
  })).structuredContent);
  expect(required).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
  const cid = String((await approve(String(record(required.approval).url))).delegationCid);
  const read = { prefixes: ["xyz.tinycloud.tinyapps.fitness/weight/2026-10/"] };
  const write = { ops: [{ op: "put", key: "xyz.tinycloud.tinyapps.fitness/catalog", value: {
    app: "fitness", title: "Fitness", about: "Body measurements", created: "2026-10-14",
  } }] };
  expect(record((await client.callTool({ name: "read_app_records", arguments: read })).structuredContent).status)
    .toBe("ok");

  // The owner revokes that approval at the node; the connector still holds it.
  const nodeText = `delegation-revoked: ${cid}`;
  proxy.onInvocation = (actions) =>
    actions.some((entry) => entry.resource.includes("/kv/xyz.tinycloud.tinyapps.fitness/"))
      ? revocationEnvelope(nodeText)
      : undefined;
  for (const [name, args] of [["read_app_records", read], ["write_app_records", write]] as const) {
    const reply = await client.callTool({ name, arguments: args });
    assertPublicReplyOmitsNodeData(reply, nodeText, cid);
    expect(record(reply.structuredContent), name)
      .toMatchObject({ status: "authority_required", approval: { kind: "openkey", url: expect.stringContaining("/connect?state=") } });
  }

  proxy.onInvocation = undefined;
  const again = record((await client.callTool({ name: "read_app_records", arguments: read })).structuredContent);
  expect(again).toMatchObject({ status: "authority_required", missing: [{
    path: "xyz.tinycloud.tinyapps.fitness/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"],
  }] });
  await approve(String(record(again.approval).url));
  expect(record((await client.callTool({ name: "read_app_records", arguments: read })).structuredContent).status)
    .toBe("ok");
  const change = record((await client.callTool({ name: "write_app_records", arguments: write })).structuredContent);
  expect(change).toMatchObject({ status: "authority_required", missing: [{
    path: "xyz.tinycloud.tinyapps.fitness/",
    actions: ["tinycloud.kv/del", "tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/put"],
  }] });
  await approve(String(record(change.approval).url));
  const listAsk = record((await client.callTool({ name: "write_app_records", arguments: write })).structuredContent);
  expect(listAsk).toMatchObject({ status: "authority_required", missing: [{ path: "xyz.tinycloud.agent-data/catalog/" }] });
  await approve(String(record(listAsk.approval).url));
  expect(record((await client.callTool({ name: "write_app_records", arguments: write })).structuredContent))
    .toMatchObject({ status: "ok", output: { ops: [{ outcome: "ok" }] } });
}, 90_000);

test("a concurrent scoped refusal still includes approval after another call removes the grant", async () => {
  const { proxy, client, stateRoot, approve } = await setupProxiedSession();
  const primary = { space: "applications", key: "agents/demo/profile", representation: "json" };
  const secondary = { ...primary, key: "agents/demo/settings" };
  const requiredPrimary = record((await client.callTool({ name: "get_kv", arguments: primary })).structuredContent);
  const primaryBody = await approve(String(record(requiredPrimary.approval).url));
  const requiredSecondary = record((await client.callTool({ name: "get_kv", arguments: secondary })).structuredContent);
  await approve(String(record(requiredSecondary.approval).url));
  const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  const originalRename = fileSystem.rename;
  const originalRead = fileSystem.readFile;
  let enteredWrite!: () => void;
  const writeEntered = new Promise<void>((resolve) => { enteredWrite = resolve; });
  let releaseWrite!: () => void;
  const writeReleased = new Promise<void>((resolve) => { releaseWrite = resolve; });
  let enteredRead!: () => void;
  const readEntered = new Promise<void>((resolve) => { enteredRead = resolve; });
  let releaseRead!: () => void;
  const readReleased = new Promise<void>((resolve) => { releaseRead = resolve; });
  let heldWrite = false;
  let heldRead = false;
  let primaryRefusals = 0;
  const renameSpy = spyOn(fileSystem, "rename").mockImplementation(async (from, to) => {
    if (to === additionalPath && !heldWrite) {
      heldWrite = true;
      enteredWrite();
      await writeReleased;
    }
    return originalRename(from, to);
  });
  const readSpy = spyOn(fileSystem, "readFile").mockImplementation((async (path, options) => {
    if (path === additionalPath && heldWrite && primaryRefusals === 2 && !heldRead) {
      heldRead = true;
      enteredRead();
      await readReleased;
    }
    return originalRead(path, options);
  }) as typeof fileSystem.readFile);
  try {
    proxy.onInvocation = (actions) => {
      if (!respondsTo(actions, "tinycloud.kv/get", primary.key)) return undefined;
      primaryRefusals++;
      return new Response(`delegation-revoked: ${String(primaryBody.delegationCid)}`, { status: 401 });
    };
    const first = client.callTool({ name: "get_kv", arguments: primary });
    await writeEntered;
    const second = client.callTool({ name: "get_kv", arguments: primary });
    await readEntered;
    expect(primaryRefusals).toBe(2);
    releaseWrite();
    const firstReply = await first;
    releaseRead();
    const secondReply = await second;
    const firstResult = record(firstReply.structuredContent);
    const secondResult = record(secondReply.structuredContent);
    expect(firstResult).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
    expect(secondResult).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
    expect(String(record(secondResult.approval).url)).toBe(String(record(firstResult.approval).url));
    assertPublicReplyOmitsNodeData(secondReply, String(primaryBody.delegationCid));
  } finally {
    releaseRead();
    releaseWrite();
    readSpy.mockRestore();
    renameSpy.mockRestore();
  }
}, 90_000);

test("an in-flight approval finishes before bootstrap renewal clears saved authority", async () => {
  const { hermetic, proxy, app, client, stateRoot, bootstrap } = await setupProxiedSession();
  const first = { space: "applications", key: "agents/demo/profile", representation: "json" };
  const second = { ...first, key: "agents/demo/settings" };
  const firstRequest = record((await client.callTool({ name: "get_kv", arguments: first })).structuredContent);
  const firstUrl = String(record(firstRequest.approval).url);
  const secondRequest = record((await client.callTool({ name: "get_kv", arguments: second })).structuredContent);
  const secondUrl = String(record(secondRequest.approval).url);
  const firstBody = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, firstUrl),
    tenantStateRoot: stateRoot,
    privateKey: hermetic.ownerPrivateKey,
  });
  await activateOnNode(proxy.host, firstBody);
  const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
  const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  let entered!: () => void;
  const approvalReachedNode = new Promise<void>((resolve) => { entered = resolve; });
  let release!: () => void;
  const nodeMayAnswer = new Promise<void>((resolve) => { release = resolve; });
  proxy.onDelegation = async () => {
    entered();
    await nodeMayAnswer;
  };
  try {
    const delivery = deliverApproval(app, firstUrl, firstBody);
    await approvalReachedNode;
    proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/list", "spaces/")
      ? new Response(`delegation-revoked: ${String(bootstrap.delegationCid)}`, { status: 401 })
      : undefined;
    const reconnect = client.callTool({ name: "connect_account", arguments: {} });
    let redirectStatus = 302;
    for (let attempt = 0; attempt < 100 && redirectStatus !== 400; attempt++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      redirectStatus = (await hostedFetch(app, secondUrl, { redirect: "manual" })).status;
    }
    expect(redirectStatus).toBe(400);
    expect(await exists(sessionPath)).toBe(true);
    release();
    expect(await delivery).toEqual({ status: "stored" });
    expect((await reconnect).structuredContent).toMatchObject({ connected: false });
    expect(await exists(sessionPath)).toBe(false);
    expect(await exists(additionalPath)).toBe(false);
  } finally {
    release();
    proxy.onDelegation = undefined;
  }
}, 90_000);

test("a full renewal leaves no scoped grants when a scoped write is in flight", async () => {
  const { proxy, app, client, stateRoot, bootstrap, approve } = await setupProxiedSession();
  const primary = { space: "applications", key: "agents/demo/profile", representation: "json" };
  const secondary = { ...primary, key: "agents/demo/settings" };
  const requiredPrimary = record((await client.callTool({ name: "get_kv", arguments: primary })).structuredContent);
  const primaryBody = await approve(String(record(requiredPrimary.approval).url));
  const requiredSecondary = record((await client.callTool({ name: "get_kv", arguments: secondary })).structuredContent);
  await approve(String(record(requiredSecondary.approval).url));
  const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
  const originalRename = fileSystem.rename;
  const originalRm = fileSystem.rm;
  let entered!: () => void;
  const scopedWriteEntered = new Promise<void>((resolve) => { entered = resolve; });
  let release!: () => void;
  const scopedWriteReleased = new Promise<void>((resolve) => { release = resolve; });
  let held = false;
  let released = false;
  let removedBeforeScopedWrite = false;
  const renameSpy = spyOn(fileSystem, "rename").mockImplementation(async (from, to) => {
    if (to === additionalPath && !held) {
      held = true;
      entered();
      await scopedWriteReleased;
    }
    return originalRename(from, to);
  });
  const rmSpy = spyOn(fileSystem, "rm").mockImplementation(async (path, options) => {
    if (path === additionalPath && !released) {
      removedBeforeScopedWrite = true;
    }
    return originalRm(path, options);
  });
  try {
    proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/get", primary.key)
      ? new Response(`delegation-revoked: ${String(primaryBody.delegationCid)}`, { status: 401 })
      : undefined;
    const scoped = client.callTool({ name: "get_kv", arguments: primary });
    await scopedWriteEntered;
    const third = record((await client.callTool({
      name: "get_kv",
      arguments: { ...primary, key: "agents/demo/other" },
    })).structuredContent);
    expect(third.status).toBe("authority_required");
    const pendingUrl = String(record(third.approval).url);
    expect((await hostedFetch(app, pendingUrl, { redirect: "manual" })).status).toBe(302);
    proxy.onInvocation = (actions) => respondsTo(actions, "tinycloud.kv/list", "spaces/")
      ? new Response(`delegation-revoked: ${String(bootstrap.delegationCid)}`, { status: 401 })
      : undefined;
    const full = client.callTool({ name: "connect_account", arguments: {} });
    // The pending link changes as soon as full renewal begins, before disk cleanup.
    let redirectStatus = 302;
    for (let attempt = 0; attempt < 100 && redirectStatus !== 400; attempt++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      redirectStatus = (await hostedFetch(app, pendingUrl, { redirect: "manual" })).status;
    }
    expect(redirectStatus).toBe(400);
    const premature = await Promise.race([
      full.then(() => "completed"),
      new Promise<string>((resolve) => setTimeout(() => resolve("waiting"), 750)),
    ]);
    expect(premature).toBe("waiting");
    // The full clear cannot remove saved grants until the in-flight scoped write finishes.
    expect(removedBeforeScopedWrite).toBe(false);
    released = true;
    release();
    await scoped;
    expect((await full).structuredContent).toMatchObject({ connected: false });
    expect(await exists(additionalPath)).toBe(false);
    expect(await exists(sessionPath)).toBe(false);
  } finally {
    released = true;
    release();
    rmSpy.mockRestore();
    renameSpy.mockRestore();
  }
}, 90_000);

test("a node request timeout preserves saved grants and tool discovery", async () => {
  const { proxy, client, stateRoot, bootstrap, approve } = await setupProxiedSession();
  const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
  const additionalPath = join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  const required = record((await client.callTool({
    name: "get_kv",
    arguments: { space: "applications", key: "agents/demo/profile", representation: "json" },
  })).structuredContent);
  await approve(String(record(required.approval).url));
  const initial = await readFile(sessionPath, "utf8");
  const initialAdditional = await readFile(additionalPath, "utf8");
  // This package typechecks with ES2022, before Promise.withResolvers was typed.
  let unblock!: (response: Response) => void;
  const blocked = new Promise<Response>((resolve) => { unblock = resolve; });
  let signalArrival!: () => void;
  const arrived = new Promise<void>((resolve) => { signalArrival = resolve; });
  proxy.onInvocation = (actions) => {
    if (!respondsTo(actions, "tinycloud.kv/list", "spaces/")) return undefined;
    signalArrival();
    return blocked;
  };
  try {
    const started = performance.now();
    const pending = client.callTool({ name: "connect_account", arguments: {} });
    await arrived;
    const status = await pending;
    expect(performance.now() - started).toBeLessThan(15_000);
    assertPublicReplyOmitsNodeData(
      status, String(bootstrap.delegationCid), String(record(bootstrap.delegationHeader).Authorization),
    );
    // A node that does not answer the connect's 10 s check leaves the saved session unconfirmed: "finishing", no link.
    expect(status.structuredContent).toMatchObject({ connected: false, finishing: true });
    expect(record(status.structuredContent).approvalUrl).toBeUndefined();
    expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    expect(await readFile(sessionPath, "utf8") === initial).toBe(true);
    expect(await readFile(additionalPath, "utf8") === initialAdditional).toBe(true);
  } finally {
    unblock(new Response("node unavailable", { status: 503 }));
  }
}, 90_000);

test("a partial or unreadable stored session offers new approval without breaking discovery", async () => {
  for (const contents of ['{"delegationCid":"incomplete"}', "{broken-json"]) {
    const { client, stateRoot } = await setupProxiedSession();
    const sessionPath = join(stateRoot, ".tinycloud/profiles/agent/session.json");
    await writeFile(sessionPath, contents);
    expect((await client.listTools()).tools.some((tool) => tool.name === "connect_account")).toBe(true);
    const status = await client.callTool({ name: "connect_account", arguments: {} });
    expect(status.structuredContent).toMatchObject({
      connected: false, approvalUrl: expect.stringContaining("/connect?state="),
    });
  }
}, 90_000);

for (const resourcePath of ["/mcp", "/chatgpt/mcp"]) {
test.skipIf(!nodeBinary)(`${resourcePath} saves a first personal record with separately approved discovery and app access`, async () => {
  const host = await startLocalNode(nodeBinary!);
  installMcpRegistryFixture(host);
  const owner = new TinyCloudNode({
    host, privateKey: REQUESTER_KEY, wasmBindings: new NodeWasmBindings(),
    domain: "mcp.test", autoCreateSpace: true, enablePublicSpace: false,
  });
  await owner.signIn();
  await owner.hostOwnedSpace("applications");
  await owner.hostOwnedSpace("default");
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost: host, ownerDids: [await ownerDid(REQUESTER_KEY)], resourcePath,
  });
  const publicSurface = resourcePath !== "/mcp";
  const connectTool = publicSurface ? "tinycloud_connect" : "connect_account";
  const contextTool = publicSurface ? "tinycloud_apps_context" : "get_apps_context";
  const writeTool = publicSurface ? "tinycloud_apps_write" : "write_app_records";
  const readTool = publicSurface ? "tinycloud_apps_read" : "read_app_records";
  const first = record((await client.callTool({ name: connectTool, arguments: {} })).structuredContent);
  const tenants = publicSurface ? join(stateDir, "chatgpt", "tenants") : join(stateDir, "tenants");
  const [tenantId] = await readdir(tenants);
  const call = async (name: string, args: Record<string, unknown>) =>
    record((await client.callTool({ name, arguments: args })).structuredContent);
  const approve = async (url: string) => {
    const link = await openKeyRedirect(app, url);
    const body = await openKeyApprovalBody({ redirect: link, tenantStateRoot: join(tenants, tenantId!), privateKey: REQUESTER_KEY });
    await activateOnNode(host, body);
    const { id } = await fakeOpenKey().approve(link, body);
    expect(await fakeOpenKey().delivery(id, () => call(connectTool, {}))).toEqual({ status: "stored" });
  };
  await approve(String(first.approvalUrl));
  // Read the app list before choosing a new app, as the personal-record instructions require.
  const contextArgs = publicSurface ? { timezone: "Europe/Berlin" } : {};
  const context = await call(contextTool, contextArgs);
  expect(context.status).toBe("authority_required");
  await approve(String(record(context.approval).url));
  expect(await call(contextTool, contextArgs)).toMatchObject({ status: "ok", output: { apps: [] } });
  if (!publicSurface) {
    expect(await call(writeTool, { timezone: "Europe/Berlin" }))
      .toMatchObject({ status: "ok", output: { timezone: "Europe/Berlin" } });
  }
  const root = "xyz.tinycloud.tinyapps.fitness/";
  const key = `${root}weight/2026-12/2026-12-26`;
  const value = { at: "2026-12-26", data: { kg: 80.5 } };
  const args = {
    ...(!publicSurface ? { timezone: "Europe/Berlin" } : {}),
    ops: [
      { op: "put", key: `${root}catalog`, value: { app: "fitness", title: "Fitness", about: "Body weight", created: "2026-12-26" } },
      { op: "put", key: `${root}catalog/weight`, value: { app: "fitness", kind: "weight", about: "Body weight", shape: "log", per: "day", v: 1, fields: { kg: "number: kilograms" }, created: "2026-12-26" } },
      { op: "put", key: "xyz.tinycloud.tinyapps.catalog/fitness/entry", value: { v: 1, app: "fitness", id: "xyz.tinycloud.tinyapps.fitness", title: "Fitness" } },
      { op: "put", key, value },
    ],
  };
  // Approve only the server's requests: app-folder changes, exact entry put, then the legacy list.
  for (let approvals = 0; ; approvals++) {
    const result = await call(writeTool, args);
    if (result.status !== "authority_required") {
      expect(result).toMatchObject({ status: "ok", output: { ops: [
        { outcome: "ok" }, { outcome: "ok" }, { outcome: "ok" }, { outcome: "ok", value: { data: { kg: 80.5 } } },
      ] } });
      break;
    }
    expect(approvals).toBeLessThan(2);
    await approve(String(record(result.approval).url));
  }
  const read = await call(readTool, { keys: [key] });
  expect(read).toMatchObject({ status: "ok", output: { records: [{ key, value: { v: 1, data: { kg: 80.5 } } }] } });
  const saved = (record(read.output).records as Record<string, unknown>[])[0]!;
  const changed = await call(writeTool, { ops: [{ op: "put", key, etag: saved.etag, value: { ...value, data: { kg: 80.4 } } }] });
  expect(changed).toMatchObject({ status: "ok", output: { ops: [{ outcome: "ok" }] } });
  expect(await call(readTool, { keys: [key] })).toMatchObject({ status: "ok", output: { records: [{ value: { data: { kg: 80.4 } } }] } });
  const updated = (record(changed.output).ops as Record<string, unknown>[])[0]!;
  expect(await call(writeTool, { ops: [{ op: "delete", key, etag: updated.etag }] }))
    .toMatchObject({ status: "ok", output: { ops: [{ outcome: "ok" }] } });
  expect(await call(readTool, { keys: [key] })).toMatchObject({ status: "ok", output: { records: [{ key, outcome: "NOT_FOUND" }] } });
}, 60_000);
}

for (const { tool, args, output, revokedAt } of [
  { tool: "open_share", args: {}, output: { mode: "artifact", version: 1, content: "# Plan" }, revokedAt: "before the call" },
  { tool: "open_share", args: {}, output: { mode: "artifact", version: 1, content: "# Plan" }, revokedAt: "between the manifest and the file" },
  { tool: "manage_shares", args: { action: "versions" }, output: { versions: [{ version: 1, complete: true }] }, revokedAt: "before the call" },
]) {
test.skipIf(!nodeBinary)(`/mcp ${tool} reads the owner's artifact after approval, and again after an approval revoked ${revokedAt} is renewed`, async () => {
  const host = await startLocalNode(nodeBinary!);
  installMcpRegistryFixture(host);
  const owner = new TinyCloudNode({
    host, ...ownerFullAccess("default"), privateKey: REQUESTER_KEY, wasmBindings: new NodeWasmBindings(),
    domain: "mcp.test", autoCreateSpace: true, enablePublicSpace: false,
  });
  await owner.signIn();
  const kv = owner.kvForSpace(await owner.hostOwnedSpace("default"));
  const artifactId = "art_0123456789abcdef";
  const bytes = new TextEncoder().encode("# Plan");
  const version = `artifacts/${artifactId}/versions/1`;
  expect((await kv.put(`${version}/plan.md`, bytes, { contentType: "text/markdown" })).ok).toBe(true);
  expect((await kv.put(`${version}/manifest.json`, {
    v: 1, files: [{ path: "plan.md", sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.byteLength }],
    createdAt: "2026-12-26T00:00:00.000Z", parent: null,
  })).ok).toBe(true);

  const { app, client, stateDir } = await startHostedMcp({ nodeHost: host, ownerDids: [await ownerDid(REQUESTER_KEY)] });
  const call = async (name: string, args: Record<string, unknown>) =>
    record((await client.callTool({ name, arguments: args })).structuredContent);
  const first = await call("connect_account", {});
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const approve = async (url: string) => {
    const link = await openKeyRedirect(app, url);
    const body = await openKeyApprovalBody({ redirect: link, tenantStateRoot: join(stateDir, "tenants", tenantId!), privateKey: REQUESTER_KEY });
    await activateOnNode(host, body);
    const { id } = await fakeOpenKey().approve(link, body);
    expect(await fakeOpenKey().delivery(id, () => call("connect_account", {}))).toEqual({ status: "stored" });
  };
  await approve(String(first.approvalUrl));
  const read = () => call(tool, { ...args, artifactId });
  const asked = await read();
  expect(asked.status).toBe("authority_required");
  await approve(String(record(asked.approval).url));
  expect(await read()).toMatchObject({ status: "ok", output: { artifactId, ...output } });

  const grants = JSON.parse(await readFile(
    join(stateDir, "tenants", tenantId!, ".tinycloud/profiles/agent/additional-delegations.json"), "utf8",
  )) as { delegation: { cid: string } }[];
  const actualFetch = globalThis.fetch;
  const authorization = await owner.signOwnerRevocation(grants[0]!.delegation.cid);
  const revoke = async () => expect((await actualFetch(`${host}/revoke`, { method: "POST", headers: { Authorization: authorization } })).status).toBe(200);
  let again: Record<string, unknown>;
  if (revokedAt === "before the call") {
    await revoke();
    again = await read();
  } else {
    let fileReads = 0;
    globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
      const invocation = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("authorization")?.split(".")[1];
      if (invocation !== undefined && Buffer.from(invocation, "base64url").toString().includes(`/kv/${version}/plan.md`) && fileReads++ === 0) await revoke();
      return actualFetch(input, init);
    }, { preconnect: actualFetch.preconnect });
    try { again = await read(); }
    finally { globalThis.fetch = actualFetch; }
    expect(fileReads).toBeGreaterThan(0);
  }
  expect(again).toMatchObject({ status: "authority_required", missing: asked.missing });
  await approve(String(record(again.approval).url));
  expect(await read()).toMatchObject({ status: "ok", output: { artifactId, ...output } });
}, 60_000);
}

for (const layout of ["new", "legacy"] as const) {
  test.skipIf(!nodeBinary)(`${layout} hosted record search grants copy upkeep but not record changes`, async () => {
    const host = await startLocalNode(nodeBinary!);
    installMcpRegistryFixture(host);
    const legacy = layout === "legacy";
    const space = legacy ? "default" : "applications";
    const owner = new TinyCloudNode({
      host, privateKey: REQUESTER_KEY, wasmBindings: new NodeWasmBindings(),
      domain: "mcp.test", autoCreateSpace: true, enablePublicSpace: false, ...ownerFullAccess(space),
    });
    await owner.signIn();
    const spaceId = await owner.hostOwnedSpace(space);
    const ownerKv = owner.kvForSpace(spaceId);
    const legacyRoot = "xyz.tinycloud.agent-data/";
    const recordRoot = legacy ? `${legacyRoot}books/` : "xyz.tinycloud.tinyapps.books/";
    const catalog = legacy ? `${legacyRoot}catalog/books` : `${recordRoot}catalog`;
    const stale = legacy ? `${legacyRoot}index-stale/books/` : `${recordRoot}index-stale/`;
    const database = legacy ? "xyz.tinycloud.agent-data.index" : `${recordRoot}index`;
    const key = `${recordRoot}read/2026-12/2026-12-26`;
    const otherApp = legacy ? `${legacyRoot}films/` : "xyz.tinycloud.tinyapps.films/";
    const otherKey = `${otherApp}seen/2026-12/2026-12-26`;
    const date = "2026-12-26";
    const book = { v: 1, at: date, data: { pages: 10 } };
    expect((await ownerKv.put(catalog, { app: "books", title: "Books", about: "Books", created: date })).ok).toBe(true);
    expect((await ownerKv.put(`${catalog}/read`, {
      app: "books", kind: "read", about: "Reading", shape: "log", per: "day", v: 1, fields: { pages: "number" }, created: date,
    })).ok).toBe(true);
    expect((await ownerKv.put(key, book)).ok).toBe(true);
    expect((await ownerKv.put(otherKey, { data: { minutes: 25 } })).ok).toBe(true);

    const did = await ownerDid(REQUESTER_KEY);
    const { app, client, stateDir, createClient } = await startHostedMcp({ nodeHost: host, ownerDids: [did] });
    const call = async (name: string, args: Record<string, unknown> = {}, via = client) =>
      record((await via.callTool({ name, arguments: args })).structuredContent);
    const first = await call("connect_account");
    const tenants = join(stateDir, "tenants");
    const [tenantId] = await readdir(tenants);
    const tenantRoot = join(tenants, tenantId!);
    const profileRoot = join(tenantRoot, ".tinycloud/profiles/agent");
    const approve = openKeyApprover(app, host, tenantRoot);
    await approve(String(first.approvalUrl));
    // Set the local preference without adding discovery grants to this fixture.
    await writeFile(join(profileRoot, "tc-apps.json"), JSON.stringify({ timezone: "UTC" }), { mode: 0o600 });
    const query = { layout, kinds: [{ app: "books", kind: "read" }], sql: "SELECT json_extract(data, '$.pages') FROM entries ORDER BY key" };
    const required = await call("query_app_records", query);
    const copy = legacy ? "the shared searchable copy for all older TinyCloud apps" : "their searchable copy";
    const reason = `Lets this MCP app read your records in the "books" TinyCloud app. It can also read and change ${copy}. This approval doesn't let it change or delete your original records.`;
    expect(required).toMatchObject({ status: "authority_required", approval: { fallback: `Open the approval link and approve the request on OpenKey. ${reason} I'll carry on after you approve.` } });
    const url = String(record(required.approval).url);
    const { request: signedQuery } = await fakeOpenKey().requestFor(await openKeyRedirect(app, url));
    expect(signedQuery.reason).toBe(`${reason} Requested by TinyCloud account ${did}.`);
    expect(signedQuery.permissions.find(({ path }) => path === stale)).toMatchObject({
      actions: expect.arrayContaining(["tinycloud.kv/put", "tinycloud.kv/del"]),
    });
    const narrow = await approve(url);
    const rows = (pages: number) => ({ status: "ok", output: { kinds: [{ app: "books", kind: "read", records: 1 }], rows: [[pages]] } });
    expect(await call("query_app_records", query)).toMatchObject(rows(10)); // Cold copy.
    expect(await call("query_app_records", query)).toMatchObject(rows(10)); // Warm copy.

    const usage = await ownerKv.put(key, { ...book, data: { pages: 11 } });
    expect(usage.ok).toBe(true);
    if (!usage.ok) throw new Error("Could not update the test record.");
    expect((await ownerKv.put(`${stale}read`, { since: date })).ok).toBe(true);
    expect(await call("query_app_records", query)).toMatchObject(rows(11)); // Same key and count, now stale.

    // Restore only the query grant to exercise the node's KV authorization, not MCP preflight.
    const delegate = new TinyCloudNode({ host });
    await delegate.restoreSession({
      ...(narrow as unknown as Omit<TinyCloudSession, "jwk">),
      jwk: JSON.parse(await readFile(join(profileRoot, "key.json"), "utf8")),
    });
    const allowed = delegate.kvForSpace(spaceId);
    expect((await allowed.get(key)).ok).toBe(true);
    const refused = { ok: false, error: { meta: { status: 401 } } };
    for (const target of [key, catalog, `${catalog}/read`, otherKey]) {
      expect(await allowed.put(target, {})).toMatchObject(refused);
      expect(await allowed.delete(target)).toMatchObject(refused);
    }
    expect(await allowed.get(otherKey)).toMatchObject(refused);
    expect(await allowed.list({ prefix: otherApp })).toMatchObject(refused);

    const saved = { ops: [{ op: "put", key, etag: usage.data.headers.etag, value: { ...book, data: { pages: 12 } } }] };
    const write = await call("write_app_records", saved);
    const writeScope = legacy ? legacyRoot : recordRoot;
    const change = ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/put", "tinycloud.kv/del"];
    expect(write).toMatchObject({ status: "authority_required", missing: [
      { service: "tinycloud.kv", path: writeScope, actions: [...change].sort() },
    ] });
    await approve(String(record(write.approval).url));
    expect(await call("write_app_records", saved)).toMatchObject({
      status: "ok", output: { ops: [{ outcome: "ok", value: { data: { pages: 12 } } }] },
    });
    expect(await call("query_app_records", query)).toMatchObject(rows(12));

    // A separate tenant gets only the historical copy grant, via the same import used for stored approvals.
    const existing = await createClient("existing-copy-approval");
    const bootstrap = await call("connect_account", {}, existing);
    const [existingId] = (await readdir(tenants)).filter((id) => id !== tenantId);
    const existingRoot = join(tenants, existingId!);
    await openKeyApprover(app, host, existingRoot)(String(bootstrap.approvalUrl));
    const previous = await openKeyDelegation({
      tenantStateRoot: existingRoot, privateKey: REQUESTER_KEY, space,
      abilities: { kv: { [writeScope]: change }, sql: { [database]: ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/schema"] } },
    });
    await activateOnNode(host, previous);
    const delegation = await siweDelegationFromApproval(previous, existingRoot, host);
    const request = await withTinyCloudStateRoot(existingRoot, () => createOrReusePermissionRequest({
      profile: "agent", sessionDid: String(previous.verificationMethod), host, ownerDid: did, spaceId,
      posture: "delegate-session", operatorType: "agent", granted: [],
      missing: [
        { service: "tinycloud.kv", space: spaceId, path: writeScope, actions: change },
        { service: "tinycloud.sql", space: spaceId, path: database, actions: ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/schema"] },
      ],
    }));
    if (request.status !== "created") throw new Error("Could not stage the existing approval.");
    expect(await invokeOperation("tinycloud.auth.import", 1, { profile: "agent", stateRoot: existingRoot }, {
      kind: "tinycloud.auth.delegation", version: 1, requestId: request.request.requestId,
      delegationCid: delegation.cid, delegation: JSON.parse(JSON.stringify(delegation)),
    })).toMatchObject({ status: "ok" });
    expect(await call("query_app_records", query, existing)).toMatchObject(rows(12));
  }, 60_000);
}

test.skipIf(!nodeBinary)("a node revocation starts fresh hosted approval and restores tool access", async () => {
  const host = await startLocalNode(nodeBinary!);
  const owner = new TinyCloudNode({
    host,
    privateKey: REQUESTER_KEY,
    wasmBindings: new NodeWasmBindings(),
    domain: "mcp.test",
    autoCreateSpace: true,
    enablePublicSpace: false,
  });
  await owner.signIn();
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost: host, ownerDids: [await ownerDid(REQUESTER_KEY)],
  });
  const first = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const root = join(stateDir, "tenants", tenantId!);
  const approve = openKeyApprover(app, host, root);
  const firstApproval = await approve(String(first.approvalUrl));
  const activeCapabilities = () => client.callTool({
    name: "get_auth_status",
    arguments: {},
  });
  const before = record((await activeCapabilities()).structuredContent);
  expect(before.status).toBe("ok");
  const previousSession = JSON.parse(await readFile(
    join(root, ".tinycloud/profiles/agent/session.json"), "utf8",
  )) as TinyCloudSession;
  const receipt = await owner.revokeDelegation(String(firstApproval.delegationCid));
  expect(receipt.ok).toBe(true);
  const delegate = new TinyCloudNode({ host, wasmBindings: new NodeWasmBindings() });
  await delegate.restoreSession(previousSession);
  const refused = await delegate.kvForSpace(String(firstApproval.spaceId)).list({ prefix: "spaces/" });
  expect(refused.ok).toBe(false);
  if (!refused.ok) expect(refused.error.code).toBe("AUTH_UNAUTHORIZED");
  const status = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  const url = String(status.approvalUrl);
  expect(status).toMatchObject({ connected: false, approvalUrl: expect.stringContaining("/connect?state=") });
  await approve(url);
  expect((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent)
    .toMatchObject({ connected: true });
  expect(record((await activeCapabilities()).structuredContent).status).toBe("ok");
}, 120_000);

test.skipIf(!nodeBinary)("a local node revocation sequence refuses each stored grant until fresh approval", async () => {
  const host = await startLocalNode(nodeBinary!);
  installMcpRegistryFixture(host);
  const owner = new TinyCloudNode({
    host,
    prefix: "applications",
    defaultActions: { kv: { "agents/demo/profile": ["tinycloud.kv/put"] } },
    privateKey: REQUESTER_KEY,
    wasmBindings: new NodeWasmBindings(),
    domain: "mcp.test",
    autoCreateSpace: true,
    enablePublicSpace: false,
  });
  await owner.signIn();
  const applicationsSpace = await owner.hostOwnedSpace("applications");
  const seeded = await owner.kvForSpace(applicationsSpace).put("agents/demo/profile", { name: "Ada" });
  expect(seeded).toMatchObject({ ok: true });
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost: host, ownerDids: [await ownerDid(REQUESTER_KEY)],
  });
  const first = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const approve = openKeyApprover(app, host, join(stateDir, "tenants", tenantId!));
  const bootstrapCid = String((await approve(String(first.approvalUrl))).delegationCid);
  const scoped = { space: "applications", key: "agents/demo/profile", representation: "json" };
  const connect = async () =>
    record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  const account = async () =>
    record((await client.callTool({ name: "get_auth_status", arguments: {} })).structuredContent);
  const knowledge = async () =>
    record((await client.callTool({ name: "list_knowledge", arguments: {} })).structuredContent);
  const readScoped = async () =>
    record((await client.callTool({ name: "get_kv", arguments: scoped })).structuredContent);
  const grantScoped = async () => {
    const required = await readScoped();
    expect(required).toMatchObject({ status: "authority_required" });
    return approve(String(record(required.approval).url));
  };

  expect(await connect()).toMatchObject({ connected: true });
  expect(await account()).toMatchObject({ status: "ok" });
  const scopedCid = String((await grantScoped()).delegationCid);
  expect(await readScoped()).toMatchObject({ status: "ok" });

  // Revoking only the scoped grant leaves the bootstrap session valid.
  expect((await owner.revokeDelegation(scopedCid)).ok).toBe(true);
  expect(await readScoped()).toMatchObject({ status: "authority_required" });
  expect(await account()).toMatchObject({ status: "ok" });
  expect(await connect()).toMatchObject({ connected: true });
  const regrantedCid = String((await grantScoped()).delegationCid);
  expect(await readScoped()).toMatchObject({ status: "ok" });

  // Revoking the bootstrap session and the grant it replays refuses account, scoped and connect calls alike.
  const stored = JSON.parse(await readFile(join(stateDir, "tenants", tenantId!, ".tinycloud/profiles/agent/session.json"), "utf8")) as { delegationCid: string };
  expect(stored.delegationCid).toBe(bootstrapCid);
  expect((await owner.revokeDelegation(bootstrapCid)).ok).toBe(true);
  expect((await owner.revokeDelegation(regrantedCid)).ok).toBe(true);
  expect(await readScoped()).not.toMatchObject({ status: "ok" });
  const pending = await connect();
  expect(pending.connected).toBe(false);
  expect(String(pending.approvalUrl)).toContain("/connect?state=");
  // A refused knowledge call under the same session offers the same bootstrap link as connect.
  const knowledgeBootstrap = await knowledge();
  expect(knowledgeBootstrap).toMatchObject({ status: "error", error: { code: "SESSION_NOT_FOUND" } });
  expect(String(record(record(knowledgeBootstrap.error).details).approvalUrl)).toBe(String(pending.approvalUrl));

  await approve(String(pending.approvalUrl));
  expect(await connect()).toMatchObject({ connected: true });
  expect(await account()).toMatchObject({ status: "ok" });
  // After the bootstrap approval, knowledge_list needs its own approval and then succeeds.
  const knowledgeScoped = await knowledge();
  expect(knowledgeScoped).toMatchObject({ status: "authority_required" });
  await approve(String(record(knowledgeScoped.approval).url));
  expect(await knowledge()).toMatchObject({ status: "ok" });
  await grantScoped();
  expect(await readScoped()).toMatchObject({ status: "ok" });
}, 180_000);

function openKeyApprover(app: HostedApp, host: string, root: string) {
  return async (url: string) => {
    const body = await openKeyApprovalBody({
      redirect: await openKeyRedirect(app, url),
      tenantStateRoot: root,
      privateKey: REQUESTER_KEY,
    });
    const authorization = record(body.delegationHeader).Authorization;
    const activation = await fetch(`${host}/delegate`, {
      method: "POST",
      headers: { Authorization: String(authorization) },
    });
    expect(activation.status).toBe(200);
    expect(await deliverApproval(app, url, body)).toEqual({ status: "stored" });
    return body;
  };
}

type HostedApp = Awaited<ReturnType<typeof startHostedMcp>>["app"];

for (const resourcePath of ["/mcp", "/chatgpt/mcp"]) {
test(`${resourcePath} discovers an installed app and reads and writes its existing SQL records in place`, async () => {
  const hermeticModule = await import(new URL("./test-support/hermetic-node.mjs", import.meta.url).href) as { createHermeticEncryptedNode(): Promise<HermeticNode> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  const appId = "xyz.tinycloud.sample.healthlog";
  const target = { space: "applications", database: `${appId}/healthlog` };
  hermetic.configureKv(hermetic.applicationsSpaceId, {
    [`${appId}/knowledge/index.md`]: Buffer.from(`[App](app.md)\n[Weight](tables/weight.md)`),
    [`${appId}/knowledge/app.md`]: Buffer.from(`Database: ${target.database}`),
    [`${appId}/knowledge/tables/weight.md`]: Buffer.from("Body weight in kilograms"),
  });
  const { app, client, stateDir } = await startHostedMcp({ nodeHost: hermetic.host, ownerDids: [hermetic.ownerDid], resourcePath });
  // The encrypted loopback fixture serves KV, not SQL; use the pinned schema in
  // SQLite for SQL execution while exercising real MCP planning and signed approvals.
  const db = new Database(":memory:");
  db.exec(await readFile(new URL("../../cli/src/lib/apps-install.healthlog.schema.sql", import.meta.url), "utf8"));
  db.exec("INSERT INTO weight (op_id,day,weight_kg,source,logged_at) VALUES ('w1','2026-11-02',72.5,'agent','2026-11-02T09:00:00Z')");
  const sql = { db: (database: string) => {
    expect(database).toBe("xyz.tinycloud.sample.healthlog/healthlog");
    return {
      query: async (query: string, params: (string | number)[]) => {
        const statement = db.query(query);
        return { ok: true, data: { columns: statement.columnNames, rows: statement.values(...params) } };
      },
      execute: async (query: string, params: (string | number)[]) => {
        const result = db.query(query).run(...params);
        return { ok: true, data: { changes: result.changes, lastInsertRowId: Number(result.lastInsertRowid) } };
      },
    };
  } } as unknown as ReturnType<TinyCloudNode["sqlForSpace"]>;
  const sqlForSpace = spyOn(TinyCloudNode.prototype, "sqlForSpace").mockReturnValue(sql);
  const t = (hosted: string, pub: string) => (resourcePath === "/mcp" ? hosted : pub);
  try {
    const first = record((await client.callTool({ name: t("get_apps_context", "tinycloud_apps_context"), arguments: {} })).structuredContent);
    const bootstrapUrl = String(record(record(first.error).details).approvalUrl);
    const tenants = join(stateDir, resourcePath.slice(1, -"/mcp".length), "tenants");
    const [tenantId] = await readdir(tenants);
    const tenantStateRoot = join(tenants, tenantId!);
    const approve = async (url: string) => {
      const body = await openKeyApprovalBody({ redirect: await openKeyRedirect(app, url), tenantStateRoot, privateKey: hermetic.ownerPrivateKey });
      await activateOnNode(hermetic.host, body);
      expect(await deliverApproval(app, url, body)).toEqual({ status: "stored" });
    };
    await approve(bootstrapUrl);
    const approved = async (name: string, args: Record<string, unknown>, expectedAction?: string) => {
      let result = record((await client.callTool({ name, arguments: args })).structuredContent);
      if (expectedAction) {
        expect(result).toMatchObject({ status: "authority_required" });
        if (expectedAction.startsWith("tinycloud.sql/")) {
          expect(result.missing).toEqual([expect.objectContaining({ path: target.database, actions: [expectedAction] })]);
        } else {
          expect(JSON.stringify(result.missing)).toContain(expectedAction);
        }
        await approve(String(record(result.approval).url));
        result = record((await client.callTool({ name, arguments: args })).structuredContent);
      }
      expect(result.status).toBe("ok");
      return record(result.output);
    };
    expect((await approved(t("get_apps_context", "tinycloud_apps_context"), {}, "tinycloud.kv/list")).apps).toEqual([]);
    const discovered = await approved(t("list_knowledge", "tinycloud_knowledge_list"), {}, "tinycloud.kv/list");
    expect(discovered.apps).toContainEqual(expect.objectContaining({ app_id: appId, has_index: true }));
    const notes = await approved(t("read_knowledge", "tinycloud_knowledge_read"), { app_id: appId, concept: "app" }, "tinycloud.kv/get");
    expect(notes.body).toContain(target.database);
    if (resourcePath === "/chatgpt/mcp") {
      for (const forbidden of [
        { ...target, space: "account" }, { ...target, database: "xyz.tinycloud.tinyapps.books/index" },
        { ...target, database: "../other" }, { ...target, database: "private/data" },
      ]) {
        const denied = await client.callTool({ name: "tinycloud_sql_schema_inspect", arguments: forbidden });
        expect(denied.isError === true || record(denied.structuredContent).status === "error").toBe(true);
      }
      expect(sqlForSpace).not.toHaveBeenCalled();
    }
    const schema = resourcePath === "/mcp"
      ? await approved("query_sql", { ...target, inspectSchema: true }, "tinycloud.sql/read")
      : await approved("tinycloud_sql_schema_inspect", target, "tinycloud.sql/read");
    expect(schema.objects).toContainEqual(expect.objectContaining({ type: "table", name: "weight" }));
    expect((await approved(t("query_sql", "tinycloud_sql_query"), { ...target, sql: "SELECT weight_kg FROM weight ORDER BY day DESC LIMIT 1" })).rows).toEqual([[72.5]]);
    expect((await approved(t("query_sql", "tinycloud_sql_query"), { ...target, sql: "SELECT id FROM meal WHERE day = ? AND slot = ? AND name = ?", params: ["2026-11-03", "lunch", "Dal"] })).rows).toEqual([]);
    await approved(t("execute_sql", "tinycloud_sql_execute"), { ...target, sql: "INSERT INTO meal (op_id, day, slot, name, kcal, source, logged_at) VALUES (?, ?, ?, ?, ?, 'agent', ?)", params: ["meal-1", "2026-11-03", "lunch", "Dal", 650, "2026-11-03T12:30:00Z"], acknowledgeDatabaseWideAuthority: true }, "tinycloud.sql/write");
    expect((await approved(t("query_sql", "tinycloud_sql_query"), { ...target, sql: "SELECT name, kcal FROM meal WHERE op_id = ?", params: ["meal-1"] })).rows).toEqual([["Dal", 650]]);
    expect((await approved(t("get_apps_context", "tinycloud_apps_context"), {})).apps).toEqual([]);
    if (resourcePath === "/chatgpt/mcp") {
      hermetic.configureKv(hermetic.applicationsSpaceId, {});
      const stale = await client.callTool({ name: "tinycloud_sql_query", arguments: { ...target, sql: "SELECT * FROM meal" } });
      expect(stale.structuredContent).toMatchObject({ status: "error", error: { code: "INPUT_INVALID" } });
    }
  } finally { sqlForSpace.mockRestore(); db.close(); }
}, 60_000);
}

for (const resourcePath of ["/mcp", "/chatgpt/mcp", "/claude/mcp"]) {
for (const namedApp of [true, false]) {
test(`${resourcePath} apps approvals ${namedApp ? "bundled" : "per-call"} persist records and recover an expired session without losing grants`, async () => {
  // This loopback fixture is outside MCP's package build graph.
  const hermeticModule = await import(new URL(
    "./test-support/hermetic-node.mjs", import.meta.url,
  ).href) as { createHermeticEncryptedNode(): Promise<HermeticNode> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  hermetic.provisionKvSpace(await ownerSpace(hermetic.ownerPrivateKey, "applications"));
  hermetic.provisionKvSpace(await ownerSpace(hermetic.ownerPrivateKey, "default"));
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost: hermetic.host, ownerDids: [hermetic.ownerDid], resourcePath,
  });
  const t = (hosted: string, pub: string) => (resourcePath === "/mcp" ? hosted : pub);
  const first = record((await client.callTool({ name: t("get_apps_context", "tinycloud_apps_context"), arguments: {} })).structuredContent);
  expect(first).toMatchObject({ status: "error", error: { code: "SESSION_NOT_FOUND" } });
  const bootstrapUrl = String(record(record(first.error).details).approvalUrl);
  const tenantsDir = join(stateDir, resourcePath.slice(1, -"/mcp".length), "tenants");
  const [tenantId] = await readdir(tenantsDir);
  const tenantStateRoot = join(tenantsDir, tenantId!);
  const bootstrap = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, bootstrapUrl), tenantStateRoot, privateKey: hermetic.ownerPrivateKey,
  });
  await activateOnNode(hermetic.host, bootstrap);
  expect(await deliverApproval(app, bootstrapUrl, bootstrap)).toEqual({ status: "stored" });

  const required = record((await client.callTool({ name: t("get_apps_context", "tinycloud_apps_context"), arguments: namedApp ? { app: "fitness" } : {} })).structuredContent);
  expect(required).toMatchObject({ status: "authority_required" });
  const recordsUrl = String(record(required.approval).url);
  const approval = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, recordsUrl), tenantStateRoot, privateKey: hermetic.ownerPrivateKey,
  });
  expect(await deliverApproval(app, recordsUrl, approval)).toEqual({ status: "stored" });
  let approvalCount = 1;
  // A call that still needs approval is approved in rounds; every approval is counted.
  const approved = async (name: string, args: Record<string, unknown>) => {
    for (let round = 0; round < 4; round++) {
      const result = record((await client.callTool({ name, arguments: args })).structuredContent);
      if (result.status !== "authority_required") return result;
      approvalCount++;
      const url = String(record(result.approval).url);
      const body = await openKeyApprovalBody({
        redirect: await openKeyRedirect(app, url), tenantStateRoot, privateKey: hermetic.ownerPrivateKey,
      });
      expect(await deliverApproval(app, url, body)).toEqual({ status: "stored" });
    }
    throw new Error(`${name} kept asking for approval.`);
  };
  expect(await approved(t("write_app_records", "tinycloud_apps_context"), { timezone: "Europe/Berlin" })).toMatchObject({
    status: "ok", output: { timezone: "Europe/Berlin", apps: [] },
  });

  const root = "xyz.tinycloud.tinyapps.fitness/";
  const key = `${root}weight/2026-10/2026-10-14`;
  const ops = [
    { op: "put", key: `${root}catalog`, value: {
      app: "fitness", title: "Fitness", about: "Body measurements", created: "2026-10-14",
    } },
    { op: "put", key: `${root}catalog/weight`, value: {
      app: "fitness", kind: "weight", about: "Daily weight", shape: "log", per: "day", v: 1,
      fields: { kg: "number: weight in kilograms" }, created: "2026-10-14",
    } },
    { op: "put", key: "xyz.tinycloud.tinyapps.catalog/fitness/entry", value: {
      v: 1, app: "fitness", id: "xyz.tinycloud.tinyapps.fitness", title: "Fitness",
    } },
    { op: "put", key, value: { at: "2026-10-14T09:00", data: { kg: 80.5 } } },
  ];
  const written = await approved(t("write_app_records", "tinycloud_apps_write"), { ops });
  expect(approvalCount).toBe(namedApp ? 2 : 3);
  expect(written).toMatchObject({
    status: "ok", output: { ops: [
      { outcome: "ok" }, { outcome: "ok" }, { outcome: "ok" },
      { outcome: "ok", key, value: { v: 1, by: "tinycloud-mcp", at: "2026-10-14T09:00+02:00", data: { kg: 80.5 } } },
    ] },
  });
  expect(await approved(t("get_apps_context", "tinycloud_apps_context"), {})).toMatchObject({
    status: "ok", output: { apps: [{ app: "fitness", title: "Fitness" }] },
  });
  // Two keys exercise the SDK batch response rather than its one-key get fallback.
  const read = await client.callTool({
    name: t("read_app_records", "tinycloud_apps_read"), arguments: { keys: [key, `${root}catalog/weight`] },
  });
  expect(read.structuredContent).toMatchObject({ status: "ok", output: { records: [
    { key, value: { data: { kg: 80.5 }, by: "tinycloud-mcp" }, etag: expect.any(String) },
    { key: `${root}catalog/weight`, value: { kind: "weight" } },
  ] } });
  expect(JSON.stringify(read.content)).toContain("80.5");
  const range = { app: "fitness", kind: "weight", from: "2026-10-14", to: "2026-10-14" };
  expect((await client.callTool({ name: t("read_app_records", "tinycloud_apps_read"), arguments: range })).structuredContent)
    .toMatchObject({ status: "ok", output: {
      coverage: { ...range, layout: "new", complete: true }, records: [{ key, value: { data: { kg: 80.5 } } }],
    } });
  expect(approvalCount).toBe(namedApp ? 2 : 3);
  const beforeLaterApp = approvalCount;
  expect(await approved(t("get_apps_context", "tinycloud_apps_context"), { app: "books" })).toMatchObject({ status: "ok" });
  const later = await approved(t("write_app_records", "tinycloud_apps_write"), { ops: ops.map((op) => ({
    ...op, key: op.key.replaceAll("fitness", "books"),
    value: { ...op.value, ...("app" in op.value ? { app: "books" } : {}), ...("id" in op.value ? { id: "xyz.tinycloud.tinyapps.books" } : {}) },
  })) });
  expect(later).toMatchObject({ status: "ok", output: { ops: [{ outcome: "ok" }, { outcome: "ok" }, { outcome: "ok" }, { outcome: "ok" }] } });
  expect(approvalCount - beforeLaterApp).toBe(1);

  const outsideRecords = await client.callTool({
    name: t("read_app_records", "tinycloud_apps_read"), arguments: { keys: ["xyz.tinycloud.secrets/private-key"] },
  });
  expect(outsideRecords.structuredContent).toMatchObject({ status: "error", error: { code: "INPUT_INVALID" } });

  const sessionPath = join(tenantStateRoot, ".tinycloud/profiles/agent/session.json");
  const stored = JSON.parse(await readFile(sessionPath, "utf8")) as Record<string, unknown>;
  const expired = await openKeyDelegation({
    tenantStateRoot, privateKey: hermetic.ownerPrivateKey, space: "account",
    abilities: { kv: {
      "spaces/": ["tinycloud.kv/get", "tinycloud.kv/list"],
      "applications/": ["tinycloud.kv/get", "tinycloud.kv/list"],
    } },
    issuedAt: new Date(Date.now() - 120_000), expiresAt: new Date(Date.now() - 60_000),
  });
  await writeFile(sessionPath, JSON.stringify({ ...stored, ...expired }));
  const relogin = record((await client.callTool({ name: t("read_app_records", "tinycloud_apps_read"), arguments: { keys: [key] } })).structuredContent);
  expect(relogin).toMatchObject({ status: "error", error: { code: "AUTH_REQUIRED", retryable: false } });
  const reloginUrl = String(record(record(relogin.error).details).approvalUrl);
  const renewed = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, reloginUrl), tenantStateRoot, privateKey: hermetic.ownerPrivateKey,
  });
  await activateOnNode(hermetic.host, renewed);
  expect(await deliverApproval(app, reloginUrl, renewed)).toEqual({ status: "stored" });
  expect((await client.callTool({ name: t("read_app_records", "tinycloud_apps_read"), arguments: { keys: [key] } })).structuredContent)
    .toMatchObject({ status: "ok", output: { records: [{ key, value: { data: { kg: 80.5 } } }] } });
}, 60_000);
}
}

for (const resourcePath of ["/mcp", "/chatgpt/mcp"]) {
test(`${resourcePath} keeps a persisted legacy-only connection readable and writable without new-space approval`, async () => {
  const hermeticModule = await import(new URL(
    "./test-support/hermetic-node.mjs", import.meta.url,
  ).href) as { createHermeticEncryptedNode(): Promise<HermeticNode> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  const legacy = "xyz.tinycloud.agent-data/";
  const key = `${legacy}books/note/saved/existing`;
  const defaultSpace = await ownerSpace(hermetic.ownerPrivateKey, "default");
  hermetic.provisionKvSpace(defaultSpace);
  hermetic.configureKv(defaultSpace, {
    [`${legacy}catalog/books`]: { app: "books", title: "Books", about: "Reading notes", created: "2026-11-01" },
    [`${legacy}catalog/books/note`]: {
      app: "books", kind: "note", about: "Saved reading notes", shape: "item", states: ["saved"],
      v: 1, fields: { text: "string" }, created: "2026-11-01",
    },
    [key]: { v: 1, at: "2026-11-01T12:00+00:00", by: "existing-agent", data: { text: "Original note" } },
  });
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost: hermetic.host, ownerDids: [hermetic.ownerDid], resourcePath,
  });
  const t = (hosted: string, pub: string) => (resourcePath === "/mcp" ? hosted : pub);
  const first = record((await client.callTool({ name: t("connect_account", "tinycloud_connect"), arguments: {} })).structuredContent);
  const tenantsDir = join(stateDir, ...(resourcePath === "/chatgpt/mcp" ? ["chatgpt"] : []), "tenants");
  const [tenantId] = await readdir(tenantsDir);
  const tenantStateRoot = join(tenantsDir, tenantId!);
  const bootstrapUrl = String(first.approvalUrl);
  const bootstrap = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, bootstrapUrl), tenantStateRoot, privateKey: hermetic.ownerPrivateKey,
  });
  await activateOnNode(hermetic.host, bootstrap);
  expect(await deliverApproval(app, bootstrapUrl, bootstrap)).toEqual({ status: "stored" });

  // Model a connection saved before the cutoff, not a fresh grant in the new layout.
  const sessionPath = join(tenantStateRoot, ".tinycloud/profiles/agent/session.json");
  const stored = JSON.parse(await readFile(sessionPath, "utf8")) as Record<string, unknown>;
  const legacySession = await openKeyDelegation({
    tenantStateRoot, privateKey: hermetic.ownerPrivateKey, space: "default",
    abilities: { kv: { [legacy]: ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/put", "tinycloud.kv/del"] } },
  });
  await activateOnNode(hermetic.host, legacySession);
  await writeFile(sessionPath, JSON.stringify({ ...stored, ...legacySession }));

  if (resourcePath === "/mcp") {
    expect((await client.callTool({ name: "write_app_records", arguments: { timezone: "UTC" } })).structuredContent).toMatchObject({ status: "ok" });
  }
  expect((await client.callTool({
    name: t("get_apps_context", "tinycloud_apps_context"),
    arguments: resourcePath === "/mcp" ? { access: "read" } : { timezone: "UTC", access: "read" },
  })).structuredContent).toMatchObject({
    status: "ok", output: { apps: [{ app: "books", layout: "legacy", title: "Books" }] },
  });
  expect((await client.callTool({
    name: t("get_apps_context", "tinycloud_apps_context"), arguments: { app: "books", access: "read" },
  })).structuredContent).toMatchObject({ status: "ok" });
  const before = record((await client.callTool({
    name: t("read_app_records", "tinycloud_apps_read"), arguments: { prefixes: [`${legacy}catalog/`], keys: [key] },
  })).structuredContent);
  expect(before).toMatchObject({
    status: "ok", output: {
      lists: [{ prefix: `${legacy}catalog/`, keys: expect.arrayContaining([`${legacy}catalog/books`, `${legacy}catalog/books/note`]) }],
      records: [{ key, value: { data: { text: "Original note" }, by: "existing-agent" } }],
    },
  });
  const range = { app: "books", kind: "note", from: "2026-11-01", to: "2026-11-01" };
  expect((await client.callTool({ name: t("read_app_records", "tinycloud_apps_read"), arguments: range })).structuredContent)
    .toMatchObject({ status: "ok", output: {
      coverage: { ...range, layout: "legacy", complete: false, undated: 1 }, records: [],
    } });
  const addedKey = `${legacy}books/note/saved/recovered`;
  const update = { op: "put", key: addedKey, value: { v: 1, data: { text: "Written in the existing app" } } };
  expect((await client.callTool({
    name: t("write_app_records", "tinycloud_apps_write"), arguments: { ops: [update] },
  })).structuredContent).toMatchObject({
    status: "ok", output: { ops: [{ key: addedKey, outcome: "ok", value: { data: { text: "Written in the existing app" }, by: "tinycloud-mcp" } }] },
  });
  expect((await client.callTool({
    name: t("read_app_records", "tinycloud_apps_read"), arguments: { keys: [addedKey, key] },
  })).structuredContent).toMatchObject({
    status: "ok", output: { records: [
      { key: addedKey, value: { data: { text: "Written in the existing app" } } },
      { key, value: { data: { text: "Original note" } } },
    ] },
  });
  expect((await client.callTool({
    name: t("read_app_records", "tinycloud_apps_read"), arguments: { keys: ["xyz.tinycloud.secrets/private-key"] },
  })).structuredContent).toMatchObject({ status: "error", error: { code: "INPUT_INVALID" } });
}, 60_000);
}

test("a refused delegation approval names its stage, code and reason, and never echoes the approval", async () => {
  // The loopback node is outside this package's build graph, as above.
  const hermeticModule = await import(new URL(
    "./test-support/hermetic-node.mjs",
    import.meta.url,
  ).href) as { createHermeticEncryptedNode(): Promise<HermeticNode> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost: hermetic.host,
    ownerDids: [hermetic.ownerDid],
  });
  const connect = await client.callTool({ name: "connect_account", arguments: {} });
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const tenantStateRoot = join(stateDir, "tenants", tenantId!);
  const bootstrapUrl = String(record(connect.structuredContent).approvalUrl);
  const bootstrap = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, bootstrapUrl),
    tenantStateRoot,
    privateKey: hermetic.ownerPrivateKey,
  });
  await activateOnNode(hermetic.host, bootstrap);
  expect(await deliverApproval(app, bootstrapUrl, bootstrap)).toEqual({ status: "stored" });
  const kvGet = { space: "applications", key: "agents/demo/profile", representation: "json" };
  const required = record((await client.callTool({ name: "get_kv", arguments: kvGet })).structuredContent);
  const delegationUrl = String(record(required.approval).url);
  const redirect = await openKeyRedirect(app, delegationUrl);
  const approval = await openKeyApprovalBody({ redirect, tenantStateRoot, privateKey: hermetic.ownerPrivateKey });
  const broader = await openKeyDelegation({
    tenantStateRoot,
    privateKey: hermetic.ownerPrivateKey,
    space: "applications",
    abilities: { kv: { "agents/": ["tinycloud.kv/get"] } },
  });

  const canary = "approval-secret-canary";
  const secrets = [
    canary,
    String(record(approval.delegationHeader).Authorization),
    String(approval.signature),
    String(approval.siwe),
    String(record(connect.structuredContent).sessionDid),
  ];
  const refuse = async (body: Record<string, unknown>) => {
    const delivery = await deliverApproval(app, delegationUrl, { ...body, token: `eyJ.${canary}.jwt`, delegation: canary });
    for (const secret of secrets) expect(JSON.stringify(delivery)).not.toContain(secret);
    return delivery;
  };

  // The wallet proof no longer verifies when the delegation is projected.
  const verify = spyOn(TinyCloudNode.prototype, "verifySessionGrant").mockImplementation(() => {
    throw new Error(`verifier said ${canary}`);
  });
  const siwe = await refuse(approval).finally(() => verify.mockRestore());
  expect(siwe).toEqual({
    status: "rejected", stage: "siwe_runtime_delegation", code: "DELEGATION_REJECTED", reason: "proof_invalid", detail: "none",
  });

  // The node's `/delegate` re-activation refuses it, quoting the request in its response.
  const activate = spyOn(TinyCloudNode.prototype, "useRuntimeDelegation").mockRejectedValue(Object.assign(
    new Error(`Failed to activate runtime permission delegation: 403 ${canary}`),
    { cause: { success: false, status: 403, error: canary } },
  ));
  const activation = await refuse(approval).finally(() => activate.mockRestore());
  expect(activation).toEqual({
    status: "rejected", stage: "activation", code: "DELEGATION_REJECTED", reason: "activation_rejected", detail: "none",
  });

  // Correctly signed, but broader than the stored request.
  expect(await refuse(broader)).toEqual({
    status: "rejected", stage: "auth_import", code: "DELEGATION_REJECTED", detail: "none",
  });

  const diagnostics = fakeOpenKey().diagnostics.filter((line) => line.startsWith("[tinycloud-mcp-http]"));
  expect(diagnostics.filter((line) => line.includes("approval result rejected:"))).toEqual([
    "[tinycloud-mcp-http] approval result rejected: stage=siwe_runtime_delegation code=DELEGATION_REJECTED reason=proof_invalid detail=none",
    "[tinycloud-mcp-http] approval result rejected: stage=activation code=DELEGATION_REJECTED reason=activation_rejected detail=none",
    "[tinycloud-mcp-http] approval result rejected: stage=auth_import code=DELEGATION_REJECTED detail=none",
  ]);
  for (const secret of secrets) expect(diagnostics.join("")).not.toContain(secret);
  const additionalPath = join(tenantStateRoot, ".tinycloud/profiles/agent/additional-delegations.json");
  const storedDelegations = await exists(additionalPath) ? JSON.parse(await readFile(additionalPath, "utf8")) : [];
  expect(storedDelegations).toEqual([]);

  // The same approval, unrefused, still succeeds.
  expect(await deliverApproval(app, delegationUrl, approval)).toEqual({ status: "stored" });
}, 60_000);

for (const storedHost of ["https://node.tinycloud.xyz", "https://tee.node.tinycloud.xyz"]) {
test(`a tenant created on production name ${storedHost} is moved to TC_HOST, so its authority approval imports`, async () => {
  const outcome = await approveWithStoredHost(storedHost, storedHost === "https://node.tinycloud.xyz" ? "https://tee.node.tinycloud.xyz" : "https://node.tinycloud.xyz");
  expect(outcome.delivery).toEqual({ status: "stored" });
  expect(outcome.storedHost).toBe(outcome.nodeHost);
  expect(outcome.diagnostics).toEqual([
    `[tinycloud-mcp-http] tenant node host migrated: from=${storedHost} to=${new URL(outcome.nodeHost).origin}`,
    expect.stringMatching(/^\[tinycloud-mcp-http\] approval stored: duration_ms=\d+$/),
  ]);
  expect((await outcome.client.callTool({ name: "get_kv", arguments: outcome.kvGet })).structuredContent)
    .toMatchObject({ status: "ok", output: { value: { name: "Ada", role: "operator" } } });
}, 60_000);

}

for (const storedHost of ["https://node.example.com", "https://evil.example", "https://node.tinycloud.xyz.evil.example", "https://tee-node.tinycloud.xyz", "http://node.tinycloud.xyz", "https://node.tinycloud.xyz:444"]) {
test(`a tenant pinned to ${storedHost} still refuses its authority approval with DELEGATION_HOST_MISMATCH`, async () => {
  const outcome = await approveWithStoredHost(storedHost);
  expect(outcome.delivery).toEqual({
    status: "rejected", stage: "auth_import", code: "DELEGATION_HOST_MISMATCH", detail: "none",
  });
  expect(outcome.storedHost).toBe(storedHost);
  expect(outcome.diagnostics).toEqual([
    "[tinycloud-mcp-http] approval result rejected: stage=auth_import code=DELEGATION_HOST_MISMATCH detail=none",
  ]);
}, 60_000);

}

for (const storedHost of ["https://node.tinycloud.xyz", "https://tee.node.tinycloud.xyz"]) {
  for (const configuredHost of ["https://evil.example", "http://127.0.0.1:4444"]) {
    test(`production tenant ${storedHost} cannot migrate to unrelated TC_HOST ${configuredHost}`, async () => {
      const outcome = await approveWithStoredHost(storedHost, configuredHost);
      expect(outcome.delivery).toEqual({
        status: "rejected", stage: "auth_import", code: "DELEGATION_HOST_MISMATCH", detail: "none",
      });
      expect(outcome.storedHost).toBe(storedHost);
      expect(outcome.diagnostics.some(line => line.includes("tenant node host migrated"))).toBe(false);
    }, 60_000);
  }
}

for (const [nodeHost, grantHost] of [
  ["https://tee.node.tinycloud.xyz", "https://node.tinycloud.xyz"],
  ["https://node.tinycloud.xyz", "https://tee.node.tinycloud.xyz"],
] as const) {
  test(`native grant from ${grantHost} is accepted by ${nodeHost} while lookalikes are refused`, async () => {
    const { createHermeticEncryptedNode } = await import("./test-support/hermetic-node.mjs");
    const fixture = await createHermeticEncryptedNode({ ownerConnectorCapabilities: true });
    resources.push(async () => fixture.stop());
    const fixtureFetch = globalThis.fetch;
    const routeFetch = Object.assign((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin === nodeHost) {
        const target = fixture.host + url.pathname + url.search;
        return fixtureFetch(input instanceof Request ? new Request(target, input) : target, init);
      }
      return fixtureFetch(input, init);
    }, { preconnect: fixtureFetch.preconnect });
    const routed = spyOn(globalThis, "fetch").mockImplementation(routeFetch);
    resources.push(async () => routed.mockRestore());
    const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-native-alias-"));
    resources.push(() => rm(stateDir, { recursive: true, force: true }));
    const config = {
      stateDir, stateSecret: "test-secret-that-is-at-least-thirty-two-bytes",
      publicUrl: new URL("https://mcp.test/mcp"), nodeHost,
      openkeyHost: "https://openkey.test", approvalTtlSeconds: 300, delegationExpiry: "1h",
    };
    const identity = await new RemoteTenantStore(config).nativeServiceIdentity();
    const delegation = await fixture.mintDelegationForAudienceWithPermissions(identity.serviceDid, [
      { service: "tinycloud.sql", space: fixture.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors", actions: ["tinycloud.sql/read"] },
      { service: "tinycloud.kv", space: fixture.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
    ], { expiry: "2h" });
    const credential = "native-alias-test-credential-with-enough-entropy";
    const app = createHostedMcpApp({ ...config, nativeServiceCredential: credential,
      oauthMetadata: {
        issuer: "https://openkey.test/api/auth",
        authorization_endpoint: "https://openkey.test/api/auth/oauth2/authorize",
        token_endpoint: "https://openkey.test/api/auth/oauth2/token",
        jwks_uri: "https://openkey.test/api/auth/jwks",
        registration_endpoint: "https://openkey.test/api/auth/oauth2/register",
        response_types_supported: ["code"],
      },
    });
    resources.push(() => app.close());
    const submit = (host: string) => app.fetch(new Request("https://mcp.test/native/grant", {
      method: "POST", headers: { host: "mcp.test", "content-type": "application/json", "x-tinycloud-service-credential": credential },
      body: JSON.stringify({ delegation: serializeDelegation({ ...delegation, host }) }),
    }));
    for (const host of ["https://evil.example", "https://node.tinycloud.xyz.evil.example", "https://tee-node.tinycloud.xyz", "http://node.tinycloud.xyz", "https://node.tinycloud.xyz:444"]) {
      const response = await submit(host);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "native_grant_rejected" });
    }
    const response = await submit(grantHost);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ ownerDid: fixture.ownerDid.toLowerCase(), serviceDid: identity.serviceDid });
  }, 60_000);
}

/**
 * The production shape: TC_HOST names the MCP's node, while the tenant
 * profile on the state volume was created with `storedHost`. Runs bootstrap,
 * a KV authority request and its signed approval.
 */
async function approveWithStoredHost(storedHost: string, configuredHost?: string): Promise<{
  nodeHost: string;
  client: Client;
  kvGet: Record<string, string>;
  delivery: ApprovalDelivery;
  storedHost: unknown;
  diagnostics: string[];
}> {
  // The loopback node is outside this package's build graph, as above.
  const hermeticModule = await import(new URL(
    "./test-support/hermetic-node.mjs",
    import.meta.url,
  ).href) as { createHermeticEncryptedNode(): Promise<HermeticNode> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  const nodeHost = configuredHost ?? hermetic.host;
  const fixtureFetch = globalThis.fetch;
  const routeFetch = Object.assign((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === nodeHost) {
      const target = hermetic.host + url.pathname + url.search;
      return fixtureFetch(input instanceof Request ? new Request(target, input) : target, init);
    }
    return fixtureFetch(input, init);
  }, { preconnect: fixtureFetch.preconnect });
  const routed = spyOn(globalThis, "fetch").mockImplementation(routeFetch);
  resources.push(async () => routed.mockRestore());
  const previousHost = process.env.TC_HOST;
  process.env.TC_HOST = nodeHost;
  resources.push(async () => {
    if (previousHost === undefined) delete process.env.TC_HOST;
    else process.env.TC_HOST = previousHost;
  });
  const { app, client, stateDir } = await startHostedMcp({
    nodeHost,
    ownerDids: [hermetic.ownerDid],
  });
  const connect = await client.callTool({ name: "connect_account", arguments: {} });
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const tenantStateRoot = join(stateDir, "tenants", tenantId!);
  const profilePath = join(tenantStateRoot, ".tinycloud/profiles/agent/profile.json");
  const created = JSON.parse(await readFile(profilePath, "utf8")) as Record<string, unknown>;
  await writeFile(profilePath, JSON.stringify({ ...created, host: storedHost }));

  const bootstrapUrl = String(record(connect.structuredContent).approvalUrl);
  const bootstrap = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, bootstrapUrl),
    tenantStateRoot,
    privateKey: hermetic.ownerPrivateKey,
  });
  await activateOnNode(hermetic.host, bootstrap);
  expect(await deliverApproval(app, bootstrapUrl, bootstrap)).toEqual({ status: "stored" });

  const logged = fakeOpenKey().diagnostics.length;
  const kvGet = { space: "applications", key: "agents/demo/profile", representation: "json" };
  const required = record((await client.callTool({ name: "get_kv", arguments: kvGet })).structuredContent);
  expect(required).toMatchObject({ status: "authority_required", approval: { kind: "openkey" } });
  const delegationUrl = String(record(required.approval).url);
  const approval = await openKeyApprovalBody({
    redirect: await openKeyRedirect(app, delegationUrl),
    tenantStateRoot,
    privateKey: hermetic.ownerPrivateKey,
  });
  const delivery = await deliverApproval(app, delegationUrl, approval);
  return {
    nodeHost,
    client,
    kvGet,
    delivery,
    storedHost: (JSON.parse(await readFile(profilePath, "utf8")) as Record<string, unknown>).host,
    diagnostics: fakeOpenKey().diagnostics.slice(logged).filter((line) => line.startsWith("[tinycloud-mcp-http]")),
  };
}

interface HermeticNode {
  readonly host: string;
  readonly ownerDid: string;
  readonly ownerPrivateKey: string;
  readonly applicationsSpaceId: string;
  assertDelegatedKvResources(resources: readonly string[]): void;
  provisionKvSpace(spaceId: string): void;
  configureKv(spaceId: string, entries: Readonly<Record<string, unknown>>): void;
  stop(): void;
}

async function startHostedMcp(options: { nodeHost: string; ownerDids: string[]; resourcePath?: string }): Promise<{
  app: HostedMcpApp;
  client: Client;
  stateDir: string;
  createClient: (subject: string, ownerDids?: string[], connection?: { path: string; audience?: string }) => Promise<Client>;
}> {
  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-key";
  publicJwk.alg = "EdDSA";
  const jwksServer = await serveJwks(publicJwk);
  const stateDir = await mkdtemp(join(tmpdir(), "tinycloud-hosted-e2e-"));
  resources.push(() => rm(stateDir, { recursive: true, force: true }));
  installOpenKey();
  const app = createHostedMcpApp({
    stateDir,
    stateSecret: "test-secret-that-is-at-least-thirty-two-bytes",
    publicUrl: new URL("https://mcp.test/mcp"),
    nodeHost: options.nodeHost,
    openkeyHost: "https://openkey.test",
    openkeyApiHost: OPENKEY_API_ORIGIN,
    linksApiOrigin: LINKS_API_ORIGIN,
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
    oauthMetadata: {
      issuer: "https://openkey.test/api/auth",
      authorization_endpoint: "https://openkey.test/api/auth/oauth2/authorize",
      token_endpoint: "https://openkey.test/api/auth/oauth2/token",
      jwks_uri: jwksServer,
      registration_endpoint: "https://openkey.test/api/auth/oauth2/register",
      response_types_supported: ["code"],
    },
  });
  resources.push(() => app.close());
  const createClient = async (
    subject: string,
    ownerDids = options.ownerDids,
    connection: { path: string; audience?: string } = { path: options.resourcePath ?? "/mcp" },
  ): Promise<Client> => {
    const resourceUrl = new URL(connection.path, "https://mcp.test");
    const token = await new SignJWT({
      scope: "openid tinycloud:mcp",
      azp: "claude-test",
      "https://tinycloud.xyz/owner_dids": ownerDids,
    })
      .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
      .setIssuer("https://openkey.test/api/auth")
      .setSubject(subject)
      .setAudience(connection.audience ?? resourceUrl.toString())
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    const connected = new Client({ name: "hosted-mcp-test", version: "1.0.0" });
    await connected.connect(new StreamableHTTPClientTransport(resourceUrl, {
      authProvider: { token: async () => token },
      fetch: (input, init) => hostedFetch(app, input, init),
    }));
    resources.push(() => connected.close());
    return connected;
  };
  const client = await createClient("openkey-user-1");
  return { app, client, stateDir, createClient };
}

/** Follow the hosted approval link to its OpenKey approval link. */
async function openKeyRedirect(app: HostedMcpApp, approvalUrl: string): Promise<URL> {
  const response = await hostedFetch(app, approvalUrl, { redirect: "manual" });
  expect(response.status).toBe(302);
  return new URL(response.headers.get("location")!);
}

/** The delegation the owner signs in OpenKey for the request behind an OpenKey link. */
async function openKeyApprovalBody(options: {
  readonly redirect: URL;
  readonly tenantStateRoot: string;
  readonly privateKey: string;
}): Promise<Record<string, unknown>> {
  const { request } = await fakeOpenKey().requestFor(options.redirect);
  return openKeyApprovalDelegation({
    request,
    tenantStateRoot: options.tenantStateRoot,
    privateKey: options.privateKey,
  });
}

async function activateOnNode(host: string, body: Record<string, unknown>): Promise<void> {
  const authorization = record(body.delegationHeader).Authorization;
  if (typeof authorization !== "string") throw new Error("OpenKey session has no authorization.");
  const response = await fetch(`${host}/delegate`, { method: "POST", headers: { Authorization: authorization } });
  expect(response.status).toBe(200);
  const receipt: unknown = await response.json();
  const activated = record(receipt).activated;
  expect(activated).toBeArray();
  expect(
    (activated as unknown[]).includes(body.spaceId) || (activated as unknown[]).includes(body.delegationCid),
  ).toBe(true);
}

/**
 * Open a hosted approval link, approve its OpenKey request with `delegation`,
 * and wait until the server's background collection stores or refuses it.
 */
async function deliverApproval(
  app: HostedMcpApp,
  approvalUrl: string,
  delegation: Record<string, unknown>,
): Promise<ApprovalDelivery> {
  const openkeyLink = await openKeyRedirect(app, approvalUrl);
  const { id } = await fakeOpenKey().approve(openkeyLink, delegation);
  return fakeOpenKey().delivery(id);
}

/** Install this test's fake OpenKey once; it is removed after the servers close. */
function installOpenKey(): void {
  if (openkey !== undefined) return;
  const installed = installFakeOpenKey();
  openkey = installed;
  resources.push(async () => {
    installed.restore();
    openkey = undefined;
  });
}

function fakeOpenKey(): FakeOpenKey {
  if (openkey === undefined) throw new Error("No hosted server is running in this test.");
  return openkey;
}

/** The key DID of the one tenant under `tenantsDir`, as its OpenKey request names it. */
async function tenantKeyDid(tenantsDir: string): Promise<string> {
  const [tenantId] = await readdir(tenantsDir);
  const profile = record(JSON.parse(await readFile(
    join(tenantsDir, tenantId!, ".tinycloud/profiles/agent/profile.json"),
    "utf8",
  )));
  return String(profile.sessionDid).split("#")[0]!;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Expected an object.");
  }
  return value as Record<string, unknown>;
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(() => true, () => false);
}

async function hostedFetch(
  app: HostedMcpApp,
  input: Parameters<typeof fetch>[0],
  init?: RequestInit,
): Promise<Response> {
  const request = input instanceof Request
    ? new Request(input, init)
    : new Request(input.toString(), init);
  const headers = new Headers(request.headers);
  headers.set("host", "mcp.test");
  return app.fetch(new Request(request, { headers }));
}

async function serveJwks(jwk: object): Promise<string> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  resources.push(() => closeServer(server));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("JWKS server did not start.");
  const url = `http://127.0.0.1:${address.port}/jwks`;
  registerMcpFixtureServer(server);
  return url;
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

type NodeInvocation = { resource: string; action: string };

interface NodeProxy {
  host: string;
  readonly probes: () => number;
  onInvocation: ((actions: readonly NodeInvocation[]) => Promise<Response | undefined> | Response | undefined) | undefined;
  onDelegation: (() => Promise<void>) | undefined;
  stop(): Promise<void>;
}

/** Forward signed SDK traffic; replace only selected node replies. */
async function serveNodeProxy(upstream: string): Promise<NodeProxy> {
  let probes = 0;
  let closed = false;
  const proxy: NodeProxy = {
    host: "",
    probes: () => probes,
    onDelegation: undefined,
    onInvocation: undefined,
    stop: async () => {
      if (!closed) {
        closed = true;
        const stopping = closeServer(server);
        server.closeAllConnections();
        await stopping;
      }
    },
  };
  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url ?? "/", upstream);
      const chunks: Buffer[] = [];
      for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
      let replacement: Response | undefined;
      if (url.pathname === "/invoke" && typeof incoming.headers.authorization === "string") {
        const compact = incoming.headers.authorization.replace(/^Bearer /i, "").split(".");
        const payload = JSON.parse(Buffer.from(compact[1]!, "base64url").toString("utf8")) as {
          att?: Record<string, Record<string, unknown>>;
        };
        const actions = Object.entries(payload.att ?? {}).flatMap(([resource, capabilities]) =>
          Object.keys(capabilities).map((action) => ({ resource, action })));
        if (actions.some(({ resource, action }) =>
          action === "tinycloud.kv/list" && resource.includes("/kv/spaces/"))) probes++;
        replacement = await proxy.onInvocation?.(actions);
      }
      if (url.pathname === "/delegate") await proxy.onDelegation?.();
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (name === "host" || name === "connection" || name === "content-length" || name === "transfer-encoding") continue;
        if (typeof value === "string") headers.set(name, value);
        else if (Array.isArray(value)) for (const item of value) headers.append(name, item);
      }
      const response = replacement ?? await fetch(new URL(incoming.url ?? "/", upstream), {
        method: incoming.method,
        headers,
        ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}),
      });
      outgoing.statusCode = response.status;
      response.headers.forEach((value, name) => {
        if (name !== "content-length" && name !== "transfer-encoding" && name !== "connection") {
          outgoing.setHeader(name, value);
        }
      });
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.statusCode = 502;
      outgoing.end("node unavailable");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  resources.push(() => proxy.stop());
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Node proxy did not start.");
  proxy.host = `http://127.0.0.1:${address.port}`;
  registerMcpFixtureServer(server);
  return proxy;
}

function respondsTo(actions: readonly NodeInvocation[], action: string, path: string): boolean {
  return actions.some((entry) => entry.action === action && entry.resource.endsWith(`/kv/${path}`));
}

/** The 401 a node since 1.25.17 sends for a revoked chain: its refusal text beside a stable code. */
function revocationEnvelope(text: string): Response {
  return Response.json(
    { code: text.startsWith("delegation-revoked") ? "delegation_revoked" : "parent_revoked", error: text },
    { status: 401 },
  );
}

async function setupProxiedSession(): Promise<{
  hermetic: HermeticNode;
  proxy: NodeProxy;
  app: HostedMcpApp;
  client: Client;
  createClient: (subject: string, ownerDids?: string[]) => Promise<Client>;
  stateRoot: string;
  stateDir: string;
  bootstrap: Record<string, unknown>;
  approve: (url: string) => Promise<Record<string, unknown>>;
}> {
  // Fixture source is outside MCP's package build graph; load only in the test.
  const hermeticModule = await import(new URL(
    "./test-support/hermetic-node.mjs", import.meta.url,
  ).href) as { createHermeticEncryptedNode(): Promise<HermeticNode> };
  const hermetic = await hermeticModule.createHermeticEncryptedNode();
  resources.push(async () => hermetic.stop());
  const proxy = await serveNodeProxy(hermetic.host);
  const { app, client, stateDir, createClient } = await startHostedMcp({
    nodeHost: proxy.host, ownerDids: [hermetic.ownerDid],
  });
  const first = record((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent);
  const [tenantId] = await readdir(join(stateDir, "tenants"));
  const stateRoot = join(stateDir, "tenants", tenantId!);
  const approve = async (url: string) => {
    const body = await openKeyApprovalBody({
      redirect: await openKeyRedirect(app, url), tenantStateRoot: stateRoot,
      privateKey: hermetic.ownerPrivateKey,
    });
    await activateOnNode(proxy.host, body);
    expect(await deliverApproval(app, url, body)).toEqual({ status: "stored" });
    return body;
  };
  const bootstrap = await approve(String(first.approvalUrl));
  expect((await client.callTool({ name: "connect_account", arguments: {} })).structuredContent)
    .toMatchObject({ connected: true });
  return { hermetic, proxy, app, client, createClient, stateRoot, stateDir, bootstrap, approve };
}

function assertPublicReplyOmitsNodeData(reply: unknown, ...privateValues: string[]): void {
  const output = JSON.stringify(reply);
  for (const value of privateValues) expect(output.includes(value)).toBe(false);
}

async function startLocalNode(binary: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "tc1627-mcp-node-"));
  const portServer = createPortServer();
  const port = await new Promise<number>((resolve, reject) => {
    portServer.once("error", reject);
    portServer.listen(0, "127.0.0.1", () => {
      const address = portServer.address();
      if (address === null || typeof address === "string") {
        reject(new Error("Could not allocate a local node port."));
        return;
      }
      portServer.close(() => resolve(address.port));
    });
  });
  const child: ChildProcess = spawn(binary, [], {
    cwd: directory,
    env: {
      ...process.env,
      TINYCLOUD_STORAGE__DATADIR: join(directory, "data"),
      TINYCLOUD_PORT: String(port),
      TINYCLOUD_ADDRESS: "127.0.0.1",
      ROCKET_PORT: String(port),
      ROCKET_ADDRESS: "127.0.0.1",
      TINYCLOUD_KEYS__TYPE: "Static",
      TINYCLOUD_KEYS__SECRET: randomBytes(48).toString("base64url"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  resources.push(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill("SIGTERM");
      await exited;
    }
    await rm(directory, { recursive: true, force: true });
  });
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  let output = "";
  const onData = (chunk: Buffer) => {
    const text = output + chunk.toString();
    if (text.includes("Rocket has launched")) resolveReady();
    // Keep only enough tail to match a marker split across chunks.
    output = text.slice(-"Rocket has launched".length);
  };
  child.stdout!.on("data", onData);
  child.stderr!.on("data", onData);
  child.once("error", () => rejectReady(new Error("Local node could not start.")));
  child.once("exit", () => rejectReady(new Error("Local node exited before readiness.")));
  // Real process startup needs a bounded readiness failure, not a fixed sleep.
  const timer = setTimeout(() => rejectReady(new Error("Local node readiness timed out.")), 30_000);
  await ready.finally(() => clearTimeout(timer));
  return `http://127.0.0.1:${port}`;
}
