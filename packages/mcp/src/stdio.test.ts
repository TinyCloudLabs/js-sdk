import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertPrivateTestEnvironment } from "../../operations/test-support/private-home.mjs";

import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { McpServer } from "@modelcontextprotocol/server";
import { NodeWasmBindings, PrivateKeySigner } from "@tinycloud/node-sdk";

import { createJsonSchemaValidator, registerTinyCloudTools } from "./tools.js";

const packageDirectory = new URL("..", import.meta.url).pathname;
const cliPath = join(packageDirectory, "dist/cli.js");
const tinycloudCliPath = join(packageDirectory, "../cli/dist/index.js");
const nodeBinary = process.env.NODE_BINARY ?? "node";
const homes: string[] = [];

function privateClientEnvironment(home: string, nodeOrigin?: string) {
  const bootstrap = new URL("../../operations/test-support/test-bootstrap.mjs", import.meta.url).href;
  const registryPreload = nodeOrigin
    ? ` --import=${new URL("./test-support/registry-fixture.mjs", import.meta.url).href}`
    : "";
  const environment = {
    ...process.env,
    HOME: home,
    TC_HOME: home,
    USERPROFILE: home,
    TC_TEST_MCP_NODE_ORIGIN: nodeOrigin ?? "",
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${bootstrap}${registryPreload}`.trim(),
  };
  assertPrivateTestEnvironment(environment, home);
  return environment;
}

afterEach(async () => {
  await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })));
});

test("official v2 client enforces operation schemas and owner opt-in over stdio", async () => {
  const home = await fixtureHome();
  const transport = new StdioClientTransport({
    command: nodeBinary,
    args: [cliPath, "--profile", "default"],
    env: privateClientEnvironment(home),
    stderr: "pipe",
  });
  const client = new Client({ name: "tinycloud-mcp-i4-test", version: "0.0.0" });
  let stderr = "";
  transport.stderr?.on("data", (chunk) => { stderr += String(chunk); });

  try {
    await client.connect(transport);
    const listed = await client.listTools();
    // Tuple order: name, readOnlyHint, destructiveHint, idempotentHint, openWorldHint.
    // Local/stdio exposes 23 consolidated verb_noun tools; hosted /mcp adds personal apps.
    expect(listed.tools.map(({ name, annotations }) => [
      name, annotations?.readOnlyHint, annotations?.destructiveHint,
      annotations?.idempotentHint, annotations?.openWorldHint,
    ])).toEqual([
      ["get_auth_status", true, false, true, false],
      // TC-2469 F5: preserve today's read-only hint despite saving a pending request.
      ["request_read_scope", true, false, true, false],
      ["import_auth_grant", false, false, true, false],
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
      ["check_secrets_status", true, false, true, true],
      ["share_email", false, false, false, true],
      ["publish_share", false, false, false, true],
      ["open_share", true, false, true, true],
      ["manage_shares", false, true, false, true],
      ["publish_feed_card", false, false, true, true],
      ["list_feed_responses", true, false, true, true],
      ["record_feed_handling", false, false, true, true],
      // Every call without an issuanceId adds another reply.
      ["reply_feed_card", false, false, false, true],
    ]);

    const status = await client.callTool({ name: "get_auth_status", arguments: { include: ["profile"] } });
    expect(status.structuredContent).toMatchObject({
      status: "ok",
      operation: { operationId: "tinycloud.status.get", operationVersion: 1 },
      context: { profile: "default" },
    });

    const expectedToolResults = [
      ["get_auth_status", { include: ["session"] }, { status: "ok", operation: { operationId: "tinycloud.auth.status", operationVersion: 1 } }],
      ["get_auth_status", { include: ["capabilities"] }, { status: "error", operation: { operationId: "tinycloud.auth.capabilities", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["request_read_scope", { space: "applications", kvPrefixes: ["notes/"] }, { status: "error", error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["import_auth_grant", validImportProbe(), { status: "error", operation: { operationId: "tinycloud.auth.import", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["list_account", { kind: "spaces" }, { status: "error", operation: { operationId: "tinycloud.account.spaces.list", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["list_account", { kind: "applications" }, { status: "error", operation: { operationId: "tinycloud.account.applications.list", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["list_kv", { space: "applications" }, { status: "error", operation: { operationId: "tinycloud.kv.list", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["get_kv", { space: "applications", key: "agents/example" }, { status: "error", operation: { operationId: "tinycloud.kv.get", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["read_page", { kind: "kv", space: "applications", key: "notes/example" }, { status: "error", error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["get_kv", { space: "applications", key: "agents/example", metadataOnly: true }, { status: "error", operation: { operationId: "tinycloud.kv.head", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["put_kv", { space: "applications", key: "agents/example", mode: "create", encoding: "utf8", value: "hello" }, { status: "error", operation: { operationId: "tinycloud.kv.put", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["delete_kv", { space: "applications", key: "agents/example" }, { status: "error", operation: { operationId: "tinycloud.kv.delete", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["list_knowledge", {}, { status: "error", operation: { operationId: "tinycloud.knowledge.list", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["read_knowledge", { app_id: "xyz.example.app" }, { status: "error", operation: { operationId: "tinycloud.knowledge.read", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["query_sql", { space: "applications", database: "notes", inspectSchema: true }, { status: "error", operation: { operationId: "tinycloud.sql.schema.inspect", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["query_sql", { space: "applications", database: "notes", sql: "SELECT 1" }, { status: "error", operation: { operationId: "tinycloud.sql.query", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["execute_sql", { space: "applications", database: "notes", sql: "DELETE FROM notes WHERE id = ?", params: [1], acknowledgeDatabaseWideAuthority: true }, { status: "error", operation: { operationId: "tinycloud.sql.execute", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["get_secret", { name: "MCP_TEST_SECRET" }, { status: "error", operation: { operationId: "tinycloud.secrets.get", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
      ["check_secrets_status", { names: ["MCP_TEST_SECRET"] }, { status: "error", operation: { operationId: "tinycloud.secrets.status", operationVersion: 1 }, error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" } }],
    ] as const;
    for (const [name, arguments_, expected] of expectedToolResults) {
      const result = await client.callTool({ name, arguments: arguments_ });
      expect(contentOf(result)).toMatchObject(expected);
    }

    const unknownField = await client.callTool({
      name: "get_auth_status",
      arguments: { unexpected: "fixture-secret-canary" },
    });
    expect(unknownField.isError).toBe(true);
    expect(JSON.stringify(unknownField)).not.toContain("fixture-secret-canary");

    await writeFile(join(home, ".tinycloud/config.json"), JSON.stringify({ defaultProfile: "missing-after-startup" }));
    const stillPinned = await client.callTool({ name: "get_auth_status", arguments: { include: ["profile"] } });
    expect(stillPinned.structuredContent).toMatchObject({
      status: "ok",
      context: { profile: "default" },
    });
    expect(stderr).toBe("");
  } finally {
    await client.close();
  }
});

test("owner data requires opt-in and explicit opt-in passes the gate for both owner postures", async () => {
  const defaultHome = await fixtureHome();
  const defaultClient = await connectClient(defaultHome, []);
  try {
    const status = await defaultClient.client.callTool({ name: "get_auth_status", arguments: { include: ["session"] } });
    expect(status.structuredContent).toMatchObject({ status: "ok" });
    const secret = await defaultClient.client.callTool({
      name: "get_secret",
      arguments: { name: "MCP_TEST_SECRET" },
    });
    expect(secret.structuredContent).toMatchObject({
      status: "error",
      error: { code: "PROFILE_OWNER_OPT_IN_REQUIRED" },
    });
  } finally {
    await defaultClient.client.close();
  }

  for (const posture of ["owner-openkey", "local-owner-key"] as const) {
    const home = await fixtureHome({
      profile: posture,
      posture,
      ...(posture === "local-owner-key"
        ? { authMethod: "local", privateKey: `0x${"1".repeat(64)}` }
        : {}),
    });
    const connected = await connectClient(home, ["--profile", posture, "--allow-owner-profile"]);
    try {
      const result = await connected.client.callTool({
        name: "get_secret",
        arguments: { name: "MCP_TEST_SECRET" },
      });
      const envelope = contentOf(result);
      expect(envelope).toBeDefined();
      expect(envelope?.error?.code).not.toBe("PROFILE_OWNER_OPT_IN_REQUIRED");
      expect(connected.stderr()).not.toContain("MCP_TEST_SECRET");
      expect(connected.stderr().length).toBeLessThanOrEqual(4096);
    } finally {
      await connected.client.close();
      await rm(home, { recursive: true, force: true });
    }
  }
  // Three MCP server processes; 4.8 s on master CI already sat at bun's 5 s default.
}, 15_000);

test("an explicitly pinned missing profile never falls back to config.defaultProfile", async () => {
  const home = await fixtureHome();
  const transport = new StdioClientTransport({
    command: nodeBinary,
    args: [cliPath, "--profile", "missing"],
    env: privateClientEnvironment(home),
  });
  const client = new Client({ name: "tinycloud-mcp-pinned-profile-test", version: "0.0.0" });
  try {
    await client.connect(transport);
    const status = await client.callTool({ name: "get_auth_status", arguments: { include: ["profile"] } });
    expect(status.structuredContent).toMatchObject({
      status: "error",
      error: { code: "PROFILE_NOT_FOUND" },
    });
  } finally {
    await client.close();
  }
});

test("three real MCP processes request, import, restart, and retry the original secret", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-hermetic-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const authSupport = await import(new URL(
    "../../operations/test-support/auth-runtime.ts",
    import.meta.url,
  ).href) as {
    createAuthRuntimeFixture: (options?: Record<string, unknown>) => Promise<any>;
  };
  const stateSupport = await import(new URL(
    "../../operations/src/state.ts",
    import.meta.url,
  ).href) as {
    readAuthRequests: (profile: string) => Promise<unknown[]>;
    readAdditionalDelegations: (profile: string) => Promise<unknown[]>;
  };
  const canary = "hermetic encrypted delegation proof";
  const fixture = await authSupport.createAuthRuntimeFixture({ secretPayloadValue: canary, secretSealedToKey: true });
  let client: ConnectedClient | undefined;
  let importedClient: ConnectedClient | undefined;
  let retryClient: ConnectedClient | undefined;

  try {
    client = await connectClient(home, ["--profile", fixture.profile]);
    const invalid = await client.client.callTool({
      name: "get_secret",
      arguments: { name: 42 },
    });
    expect(invalid.isError).toBe(true);
    expect(await stateSupport.readAuthRequests(fixture.profile)).toEqual([]);

    const authority = await client.client.callTool({
      name: "get_secret",
      arguments: { name: "HERMETIC_DELEGATION_CANARY" },
    });
    expect(contentOf(authority)).toMatchObject({
      status: "authority_required",
      context: { posture: "delegate-session" },
    });
    if (contentOf(authority)?.status !== "authority_required") {
      throw new Error("expected a canonical authority result");
    }
    const requestId = (contentOf(authority)!.request as { requestId: string }).requestId;
    expect((contentOf(authority)!.request as Record<string, unknown>).kind).toBe("tinycloud.auth.request");
    await client.client.close();
    client = undefined;

    const delegation = await fixture.hermetic.mintDelegation();
    importedClient = await connectClient(home, ["--profile", fixture.profile]);
    const imported = await importedClient.client.callTool({
      name: "import_auth_grant",
      arguments: {
        kind: "tinycloud.auth.delegation",
        version: 1,
        requestId,
        delegationCid: delegation.cid,
        delegation,
      },
    });
    expect(contentOf(imported)).toMatchObject({
      status: "ok",
      operation: { operationId: "tinycloud.auth.import", operationVersion: 1 },
      output: { cid: delegation.cid, activated: true },
    });
    expect(await stateSupport.readAdditionalDelegations(fixture.profile)).toEqual([
      expect.objectContaining({ delegation: expect.objectContaining({ cid: delegation.cid }) }),
    ]);
    await importedClient.client.close();
    importedClient = undefined;

    retryClient = await connectClient(home, ["--profile", fixture.profile]);
    const afterRestart = await retryClient.client.callTool({
      name: "get_secret",
      arguments: { name: "HERMETIC_DELEGATION_CANARY" },
    });
    expect(contentOf(afterRestart)).toMatchObject({
      status: "ok",
      output: { value: canary },
    });
    expect(JSON.stringify(afterRestart.content)).not.toContain(canary);
    expect(JSON.stringify({ ...afterRestart, structuredContent: undefined })).not.toContain(canary);
    expect(retryClient.stderr()).not.toContain(canary);
    expect(retryClient.stderr().length).toBeLessThanOrEqual(4096);
    fixture.hermetic.assertNarrowDelegatedReadAndDecrypt(delegation, fixture.sessionDid);
    for (const file of ["profile.json", "session.json", "auth-requests.json", "additional-delegations.json"]) {
      const persisted = await readFile(join(home, ".tinycloud/profiles", fixture.profile, file), "utf8");
      expect(persisted).not.toContain(canary);
    }
    await retryClient.client.close();
    retryClient = undefined;

    // An artifact minted for another session audience must fail closed before
    // persistence, as a stale artifact does after session rotation.
    const rotatedDelegation = await fixture.hermetic.mintDelegationForAudience(
      fixture.hermetic.unrelatedAudience,
    );
    const rotatedClient = await connectClient(home, ["--profile", fixture.profile]);
    const beforeRotatedImport = JSON.stringify(await stateSupport.readAdditionalDelegations(fixture.profile));
    const rotated = await rotatedClient.client.callTool({
      name: "import_auth_grant",
      arguments: {
        kind: "tinycloud.auth.delegation",
        version: 1,
        requestId,
        delegationCid: rotatedDelegation.cid,
        delegation: rotatedDelegation,
      },
    });
    expect(contentOf(rotated)).toMatchObject({
      status: "error",
      error: { code: "DELEGATION_AUDIENCE_MISMATCH" },
    });
    expect(JSON.stringify(await stateSupport.readAdditionalDelegations(fixture.profile))).toBe(beforeRotatedImport);
    expect(JSON.stringify(contentOf(rotated))).not.toContain(canary);
    expect(rotatedClient.stderr()).not.toContain(canary);
    await rotatedClient.client.close();

  } finally {
    await client?.client.close().catch(() => undefined);
    await importedClient?.client.close().catch(() => undefined);
    await retryClient?.client.close().catch(() => undefined);
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 15_000);

test("a fresh delegate bootstraps through the real CLI, then explores through MCP", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-owner-grant-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const authSupport = await import(new URL(
    "../../operations/test-support/auth-runtime.ts",
    import.meta.url,
  ).href) as {
    createAuthRuntimeFixture: () => Promise<any>;
  };
  const fixture = await authSupport.createAuthRuntimeFixture();
  const freshProfile = "fresh-delegate";
  let importer: ConnectedClient | undefined;
  let retry: ConnectedClient | undefined;
  let stage = "create fresh delegate profile";
  try {
    const ownerProfilePath = join(home, ".tinycloud/profiles", fixture.ownerProfile, "profile.json");
    const ownerProfileConfig = JSON.parse(await readFile(ownerProfilePath, "utf8")) as Record<string, unknown>;
    await writeFile(ownerProfilePath, JSON.stringify({
      ...ownerProfileConfig,
      autoDiscoverLocalNode: false,
    }, null, 2));
    await runTinyCloudCli(home, [
      "profile", "create", freshProfile,
      "--host", fixture.hermetic.host,
      "--posture", "delegate-session",
      "--operator", "agent",
    ]);
    const freshProfilePath = join(home, ".tinycloud/profiles", freshProfile, "profile.json");
    const freshProfileConfig = JSON.parse(await readFile(freshProfilePath, "utf8")) as Record<string, unknown>;
    await writeFile(freshProfilePath, JSON.stringify({
      ...freshProfileConfig,
      autoDiscoverLocalNode: false,
      tinycloudRegistryUrl: fixture.hermetic.host,
    }, null, 2));
    stage = "create bootstrap account request";
    const accountRequest = await runTinyCloudCli(home, [
      "--profile", freshProfile,
      "auth", "request",
      "--cap", "tinycloud.kv:account:spaces/:get,list",
      "--emit",
    ]);
    expect(accountRequest).toMatchObject({
      kind: "tinycloud.auth.request",
      profile: freshProfile,
      posture: "delegate-session",
      requested: [{
        service: "tinycloud.kv",
        space: "account",
        path: "spaces/",
        actions: ["tinycloud.kv/get", "tinycloud.kv/list"],
      }],
    });
    const accountPermissions = [{
      service: "tinycloud.kv",
      space: fixture.hermetic.accountSpaceId,
      path: "spaces/",
      actions: ["tinycloud.kv/get", "tinycloud.kv/list"],
    }];

    stage = "owner grants account spaces";
    const accountGrant = await runOwnerGrant(home, fixture.ownerProfile, accountRequest);
    expect(accountGrant).toMatchObject({
      kind: "tinycloud.auth.delegation",
      requestId: accountRequest.requestId,
      permissions: accountPermissions,
      delegation: { delegateDID: accountRequest.sessionDid },
    });
    stage = "bootstrap delegate through CLI import";
    expect(await runTinyCloudCli(home, [
      "--profile", freshProfile,
      "auth", "import", "--stdin",
    ], accountGrant)).toMatchObject({ imported: true, activated: true });

    stage = "retry account spaces";
    retry = await connectClient(home, ["--profile", freshProfile], fixture.hermetic.host);
    expect(contentOf(await timedTool(retry.client, {
      name: "list_account",
      arguments: { kind: "spaces" },
    }))).toMatchObject({
      status: "ok",
      output: { spaces: [{ spaceId: fixture.hermetic.applicationsSpaceId, name: "applications" }] },
    });
    stage = "request KV get";
    const kvFirst = contentOf(await timedTool(retry.client, {
      name: "get_kv",
      arguments: { space: "applications", key: "agents/demo/profile", representation: "json" },
    }));
    expect(kvFirst).toMatchObject({ status: "authority_required" });
    if (kvFirst?.status !== "authority_required") throw new Error("expected exact KV authority request");
    const kvRequest = kvFirst.request as Record<string, any>;
    const kvPermissions = [{
      service: "tinycloud.kv",
      space: fixture.hermetic.applicationsSpaceId,
      path: "agents/demo/profile",
      actions: ["tinycloud.kv/get"],
    }];
    expect(kvRequest.requested).toEqual(kvPermissions);
    await retry.client.close();
    retry = undefined;

    stage = "owner grants KV get";
    const kvGrant = await runOwnerGrant(home, fixture.ownerProfile, kvRequest);
    expect(kvGrant).toMatchObject({
      kind: "tinycloud.auth.delegation",
      requestId: kvRequest.requestId,
      permissions: kvPermissions,
      delegation: { delegateDID: accountRequest.sessionDid },
    });

    stage = "import KV get grant";
    importer = await connectClient(home, ["--profile", freshProfile], fixture.hermetic.host);
    expect(contentOf(await timedTool(importer.client, {
      name: "import_auth_grant",
      arguments: kvGrant,
    }))).toMatchObject({ status: "ok", output: { activated: true } });
    await importer.client.close();
    importer = undefined;

    stage = "retry KV get";
    retry = await connectClient(home, ["--profile", freshProfile], fixture.hermetic.host);
    expect(contentOf(await timedTool(retry.client, {
      name: "get_kv",
      arguments: { space: "applications", key: "agents/demo/profile", representation: "json" },
    }))).toMatchObject({
      status: "ok",
      output: { value: { name: "Ada", role: "operator" }, encoding: "json" },
    });
    stage = "deny sibling KV get";
    expect(contentOf(await timedTool(retry.client, {
      name: "get_kv",
      arguments: { space: "applications", key: "agents/demo/settings", representation: "json" },
    }))).toMatchObject({ status: "authority_required" });
    stage = "assert loopback resources";
    fixture.hermetic.assertDelegatedKvResources([
      `tinycloud.kv/list:${fixture.hermetic.accountSpaceId}/kv/spaces/`,
      `tinycloud.kv/get:${fixture.hermetic.accountSpaceId}/kv/spaces/applications`,
      `tinycloud.kv/get:${fixture.hermetic.applicationsSpaceId}/kv/agents/demo/profile`,
    ]);
  } catch (error) {
    throw new Error(`${stage}: ${error instanceof Error ? error.message : String(error)}; MCP stderr: ${[importer?.stderr(), retry?.stderr()].filter(Boolean).join(" | ")}`);
  } finally {
    await closeWithinDeadline(importer?.client);
    await closeWithinDeadline(retry?.client);
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

// Two real Node process startups and signed fixture setup need an integration deadline.
test("an authorized missing secret returns only the value-free setup action", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-setup-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const authSupport = await import(new URL(
    "../../operations/test-support/auth-runtime.ts",
    import.meta.url,
  ).href) as {
    createAuthRuntimeFixture: (options?: Record<string, unknown>) => Promise<any>;
  };
  const fixture = await authSupport.createAuthRuntimeFixture({ secretPresent: false, secretSealedToKey: true });
  let requestClient: ConnectedClient | undefined;
  let importClient: ConnectedClient | undefined;
  try {
    requestClient = await connectClient(home, ["--profile", fixture.profile]);
    const authority = await requestClient.client.callTool({
      name: "get_secret",
      arguments: { name: "HERMETIC_DELEGATION_CANARY" },
    });
    expect(contentOf(authority)?.status).toBe("authority_required");
    const requestId = (contentOf(authority)!.request as { requestId: string }).requestId;
    const delegation = await fixture.hermetic.mintDelegation();
    await requestClient.client.close();
    requestClient = undefined;

    importClient = await connectClient(home, ["--profile", fixture.profile]);
    const imported = await importClient.client.callTool({
      name: "import_auth_grant",
      arguments: {
        kind: "tinycloud.auth.delegation",
        version: 1,
        requestId,
        delegationCid: delegation.cid,
        delegation,
      },
    });
    expect(contentOf(imported)).toMatchObject({ status: "ok", output: { cid: delegation.cid } });
    const absent = await importClient.client.callTool({
      name: "get_secret",
      arguments: { name: "HERMETIC_DELEGATION_CANARY" },
    });
    expect(contentOf(absent)).toMatchObject({
      status: "setup_required",
      setup: {
        kind: "secret_manager",
        url: expect.stringMatching(/^https:\/\//),
        message: expect.any(String),
      },
    });
    const setup = contentOf(absent)!.setup as Record<string, any>;
    expect(JSON.stringify(setup)).toContain("HERMETIC_DELEGATION_CANARY");
    expect(JSON.stringify(setup)).not.toContain("value");
    expect(JSON.stringify(absent.content)).not.toContain("HERMETIC_DELEGATION_CANARY");
    expect(importClient.stderr()).not.toContain("HERMETIC_DELEGATION_CANARY");
  } finally {
    await requestClient?.client.close().catch(() => undefined);
    await importClient?.client.close().catch(() => undefined);
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 15_000);

test("stdio with its own state root reads artifacts from its session's space and keeps its errors; the hosted surface reads default", async () => {
  const stateRoot = await mkdtemp(join(tmpdir(), "tinycloud-mcp-state-root-"));
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-empty-home-"));
  homes.push(stateRoot, home);
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = stateRoot;
  const fixture = await hermeticFixture();
  const artifactId = "art_0123456789abcdef";
  const version = `artifacts/${artifactId}/versions/1`;
  const defaultVersion = `artifacts/${artifactId}/versions/2`;
  const sessionSpace = fixture.hermetic.accountSpaceId as string;
  const defaultSpace = sessionSpace.replace(/:[^:]+$/, ":default");
  let stdio: Client | undefined;
  let hosted: Client | undefined;
  const server = new McpServer({ name: "tinycloud-mcp", version: "test" });
  try {
    for (const [space, prefix, text] of [[sessionSpace, version, "session"], [defaultSpace, defaultVersion, "default"]] as const) {
      const bytes = new TextEncoder().encode(text);
      fixture.hermetic.configureKv(space, {
        [`${prefix}/plan.md`]: bytes,
        [`${prefix}/manifest.json`]: {
          v: 1, files: [{ path: "plan.md", sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.byteLength }],
          createdAt: "2026-12-26T00:00:00.000Z", parent: null,
        },
      });
    }
    // An owner's OpenKey sign-in for the account space that may also read artifacts in default.
    const wasm = new NodeWasmBindings();
    const stored = fixture.hermetic.ownerRestorableSession;
    const abilities = { kv: { "artifacts/": ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/metadata"] } };
    const prepared = wasm.prepareSession({
      abilities, spaceAbilities: { [sessionSpace]: abilities, [defaultSpace]: abilities },
      address: wasm.ensureEip55(stored.address), chainId: stored.chainId, domain: "openkey.test", spaceId: sessionSpace, jwk: stored.jwk,
      issuedAt: new Date().toISOString(), expirationTime: new Date(Date.now() + 60 * 60_000).toISOString(),
    });
    const signature = await new PrivateKeySigner(fixture.hermetic.ownerPrivateKey).signMessage(prepared.siwe);
    const session = wasm.completeSessionSetup({ ...prepared, signature });
    fixture.hermetic.allowInvocationProof(session.delegationCid);
    const profileDirectory = join(stateRoot, ".tinycloud/profiles", fixture.ownerProfile);
    await writeFile(join(profileDirectory, "session.json"), JSON.stringify({
      ...stored, spaceId: sessionSpace, siwe: prepared.siwe, signature,
      delegationCid: session.delegationCid, delegationHeader: session.delegationHeader,
    }));
    const { privateKey: _privateKey, ...profile } = JSON.parse(await readFile(join(profileDirectory, "profile.json"), "utf8"));
    await writeFile(join(profileDirectory, "profile.json"), JSON.stringify({
      ...profile, posture: "owner-openkey", authMethod: "openkey", ownerDid: fixture.hermetic.ownerDid, spaceId: sessionSpace,
    }));

    const selection = { profile: fixture.ownerProfile, explicitProfile: true, allowOwnerProfile: true, stateRoot };
    stdio = new Client({ name: "tinycloud-mcp-state-root-test", version: "0.0.0" });
    await stdio.connect(new StdioClientTransport({
      command: nodeBinary,
      args: ["--input-type=module", "-e",
        `import { serveTinyCloudMcp } from ${JSON.stringify(new URL("../dist/server.js", import.meta.url).href)}; serveTinyCloudMcp(${JSON.stringify(selection)});`],
      env: privateClientEnvironment(home),
      stderr: "pipe",
    }));
    registerTinyCloudTools(server, { ...selection, surface: "hosted" }, createJsonSchemaValidator());
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    hosted = new Client({ name: "tinycloud-mcp-state-root-test", version: "0.0.0" });
    await hosted.connect(clientTransport);

    const open = async (client: Client) => contentOf(await client.callTool({ name: "open_share", arguments: { artifactId } }));
    const versions = async (client: Client) =>
      contentOf(await client.callTool({ name: "manage_shares", arguments: { action: "versions", artifactId } }));

    expect(await open(stdio)).toMatchObject({ status: "ok", output: { content: "session" } });
    expect(await open(hosted)).toMatchObject({ status: "ok", output: { content: "default" } });
    expect(await versions(stdio)).toMatchObject({ status: "ok", output: { versions: [{ version: 1 }] } });
    expect(await versions(hosted)).toMatchObject({ status: "ok", output: { versions: [{ version: 2 }] } });

    fixture.hermetic.denyKvReads([`${version}/plan.md`, `${defaultVersion}/plan.md`]);
    expect(await open(stdio)).toMatchObject({
      status: "error",
      error: { code: "INTERNAL_ERROR", message: "The operation could not be completed.", retryable: false },
    });
    expect(await open(hosted)).toMatchObject({ status: "error", error: { code: "NODE_ERROR", retryable: true } });
    fixture.hermetic.denyKvReads([`${version}/manifest.json`, `${defaultVersion}/manifest.json`]);
    for (const client of [stdio, hosted]) {
      for (const read of [open, versions]) {
        expect(await read(client)).toMatchObject({ status: "error", error: { code: "NODE_ERROR", retryable: true } });
      }
    }
  } finally {
    await stdio?.close().catch(() => undefined);
    await hosted?.close().catch(() => undefined);
    await server.close();
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
  }
}, 30_000);

test("secrets status on an unreadable name is ok consent_required and saves no request", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-status-consent-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture();
  let client: ConnectedClient | undefined;
  try {
    // A granted session whose read the node refuses (403): the name is unreadable.
    await writeFile(
      join(home, ".tinycloud/profiles", fixture.profile, "additional-delegations.json"),
      JSON.stringify([{
        delegation: await fixture.hermetic.mintDelegation(),
        permissions: [],
        authorityRequest: { requestId: "req_status_fixture", requested: fixture.hermetic.permissions },
      }]),
    );
    fixture.hermetic.denyKvReads(["vault/secrets/HERMETIC_DELEGATION_CANARY"]);
    const requestsPath = join(home, ".tinycloud/profiles", fixture.profile, "auth-requests.json");
    const requestsBefore = await readFile(requestsPath, "utf8").catch(() => undefined);
    client = await connectClient(home, ["--profile", fixture.profile]);
    const result = await timedTool(client.client, {
      name: "check_secrets_status",
      arguments: { names: ["HERMETIC_DELEGATION_CANARY"] },
    });
    expect(contentOf(result)).toMatchObject({
      status: "ok",
      operation: { operationId: "tinycloud.secrets.status", operationVersion: 1 },
      output: { status: "consent_required", present: [], pending: [], denied: ["HERMETIC_DELEGATION_CANARY"] },
    });
    expect(contentOf(result)).not.toHaveProperty("request");
    expect(await readFile(requestsPath, "utf8").catch(() => undefined)).toEqual(requestsBefore);
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}; MCP stderr: ${client?.stderr() ?? ""}`);
  } finally {
    await closeWithinDeadline(client?.client);
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

test("secrets status never signs in a local owner without a stored session", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-status-nosession-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture();
  let client: ConnectedClient | undefined;
  try {
    const sessionFile = join(home, ".tinycloud/profiles", fixture.ownerProfile, "session.json");
    await rm(sessionFile);
    const requestStart = fixture.hermetic.requests().length;
    client = await connectClient(home, ["--profile", fixture.ownerProfile, "--allow-owner-profile"]);
    const result = await timedTool(client.client, {
      name: "check_secrets_status",
      arguments: { names: ["HERMETIC_DELEGATION_CANARY"] },
    });
    expect(contentOf(result)).toMatchObject({
      status: "error",
      operation: { operationId: "tinycloud.secrets.status", operationVersion: 1 },
      error: { code: "SESSION_NOT_FOUND" },
    });
    expect(contentOf(result)!.error.details).toEqual({
      recovery: { action: "sign_in", command: "tc --profile owner auth login --method local" },
    });
    expect(fixture.hermetic.requests().slice(requestStart)).toEqual([]);
    expect(await Bun.file(sessionFile).exists()).toBe(false);
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}; MCP stderr: ${client?.stderr() ?? ""}`);
  } finally {
    await closeWithinDeadline(client?.client);
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

test("secrets status on an unmigrated profile names tinycloud_auth_capabilities, which unblocks it", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-status-migration-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture();
  let client: ConnectedClient | undefined;
  try {
    const delegation = await fixture.hermetic.mintDelegation();
    await writeFile(
      join(home, ".tinycloud/profiles", fixture.profile, "additional-delegations.json"),
      JSON.stringify([{ delegation, permissions: [] }]),
    );
    client = await connectClient(home, ["--profile", fixture.profile]);
    const statusCall = { name: "check_secrets_status", arguments: { names: ["HERMETIC_DELEGATION_CANARY"] } };
    const blocked = contentOf(await timedTool(client.client, statusCall));
    expect(blocked).toMatchObject({ status: "error", error: { code: "PROFILE_MIGRATION_REQUIRED" } });
    expect(blocked!.error.details).toEqual({
      recovery: {
        action: "complete_migration",
        command: "tc --profile delegate auth caps",
        operationId: "tinycloud.auth.capabilities",
        tool: "get_auth_status",
      },
    });

    const tool = blocked!.error.details.recovery.tool as string;
    expect(contentOf(await timedTool(client.client, { name: tool, arguments: {} }))).toMatchObject({ status: "ok" });
    expect(contentOf(await timedTool(client.client, statusCall))).toMatchObject({
      status: "ok",
      output: { status: "ready", present: ["HERMETIC_DELEGATION_CANARY"] },
    });
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}; MCP stderr: ${client?.stderr() ?? ""}`);
  } finally {
    await closeWithinDeadline(client?.client);
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

test("an unbound `tc auth import` keeps serving `tc secrets get` and MCP across the binding migration", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-unbound-import-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture({ secretPayloadValue: "hermetic encrypted delegation proof" });
  const canary = "hermetic encrypted delegation proof";
  const delegationsPath = join(home, ".tinycloud/profiles", fixture.profile, "additional-delegations.json");
  const readRecords = async () => JSON.parse(await readFile(delegationsPath, "utf8")) as Array<Record<string, any>>;
  const secretGet = ["--profile", fixture.profile, "secrets", "get", "HERMETIC_DELEGATION_CANARY"];
  const mcpSecretGet = { name: "get_secret", arguments: { name: "HERMETIC_DELEGATION_CANARY" } };
  let client: ConnectedClient | undefined;
  let stage = "configure delegate profile";
  try {
    await disableLocalNodeDiscovery(home, fixture.profile);

    stage = "replay a record an older release stored unbound";
    const stored = await fixture.hermetic.mintDelegation();
    await writeFile(delegationsPath, JSON.stringify([{ delegation: stored, permissions: fixture.hermetic.permissions }]));
    expect(await runTinyCloudCli(home, secretGet)).toEqual({ name: "HERMETIC_DELEGATION_CANARY", value: canary });
    expect((await readRecords())[0]).toMatchObject({
      authorityRequest: { requestId: `migrated:${stored.cid}` },
      authorityRequestAudit: { source: "migration" },
    });
    client = await connectClient(home, ["--profile", fixture.profile]);
    expect(contentOf(await timedTool(client.client, mcpSecretGet))).toMatchObject({ status: "ok", output: { value: canary } });
    await closeWithinDeadline(client.client);
    client = undefined;

    stage = "import an unbound artifact after the migration";
    await writeFile(delegationsPath, "[]");
    const imported = await fixture.hermetic.mintDelegation();
    expect(await runTinyCloudCli(home, ["--profile", fixture.profile, "auth", "import", "--stdin"], imported))
      .toMatchObject({ imported: true, activated: true, delegationCid: imported.cid });
    const [record] = await readRecords();
    expect(record).toMatchObject({
      authorityRequest: { requestId: `unbound-import:${imported.cid}` },
      authorityRequestAudit: { source: "unbound-import" },
    });
    expect(await runTinyCloudCli(home, secretGet)).toEqual({ name: "HERMETIC_DELEGATION_CANARY", value: canary });
    client = await connectClient(home, ["--profile", fixture.profile]);
    expect(contentOf(await timedTool(client.client, mcpSecretGet))).toMatchObject({ status: "ok", output: { value: canary } });
    expect(contentOf(await timedTool(client.client, { name: "get_auth_status", arguments: { include: ["capabilities"] } })))
      .toMatchObject({
        status: "ok",
        output: { capabilities: expect.arrayContaining([expect.objectContaining({ actions: ["tinycloud.kv/get"] })]) },
      });
    await closeWithinDeadline(client.client);
    client = undefined;

    stage = "re-import the same CID over a request binding";
    const requestBound = { ...record, authorityRequest: { requestId: "req_owner_grant", requested: fixture.hermetic.permissions } };
    await writeFile(delegationsPath, JSON.stringify([requestBound]));
    await runTinyCloudCli(home, ["--profile", fixture.profile, "auth", "import", "--stdin"], imported);
    expect(await readRecords()).toEqual([JSON.parse(JSON.stringify(requestBound))]);
  } catch (error) {
    throw new Error(`${stage}: ${error instanceof Error ? error.message : String(error)}; MCP stderr: ${client?.stderr() ?? ""}`);
  } finally {
    await closeWithinDeadline(client?.client);
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

test("`tc kv get` never activates a stored compact delegation broader than its request binding", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-cli-replay-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture();
  try {
    await disableLocalNodeDiscovery(home, fixture.profile);
    const kvOnly = (fixture.hermetic.permissions as Array<{ service: string }>)
      .filter((permission) => permission.service === "tinycloud.kv");
    // Signs KV get and network decrypt; the narrower binding covers only KV get.
    const delegation = await fixture.hermetic.mintDelegation();
    const activationsDuring = (records: readonly unknown[]) => kvGetActivations(home, fixture, records);

    // The first run also records the (empty) profile's binding migration.
    const baseline = await activationsDuring([]);
    expect(await activationsDuring([{
      delegation,
      permissions: kvOnly,
      authorityRequest: { requestId: "req_kv_only", requested: kvOnly },
    }])).toBe(baseline);
    // Unbound after the migration, with a correct header and with
    // case-folded, upper-case and duplicated header names.
    const authorization = delegation.delegationHeader.Authorization as string;
    for (const delegationHeader of [
      { Authorization: authorization },
      { authorization },
      { AUTHORIZATION: authorization },
      { Authorization: authorization, authorization },
    ]) {
      expect(await activationsDuring([{ delegation: { ...delegation, delegationHeader }, permissions: [] }]))
        .toBe(baseline);
    }
    // Not contained in its binding, with the header value in an array.
    expect(await activationsDuring([{
      delegation: { ...delegation, delegationHeader: { Authorization: [authorization] } },
      permissions: kvOnly,
      authorityRequest: { requestId: "req_kv_only", requested: kvOnly },
    }])).toBe(baseline);
    expect(await activationsDuring([{
      delegation,
      permissions: fixture.hermetic.permissions,
      authorityRequest: { requestId: "req_plan", requested: fixture.hermetic.permissions },
    }])).toBe(baseline + 1);
  } finally {
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

test("CLI replay refuses a missing proof and installs a verified, bound signed-login grant", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-cli-legacy-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture();
  try {
    await disableLocalNodeDiscovery(home, fixture.ownerProfile);
    await disableLocalNodeDiscovery(home, fixture.profile);
    // A CACAO signed by the owner for the owner's persisted session. A copy
    // without its SIWE proof cannot be verified from stored bytes.
    const { NodeWasmBindings, PrivateKeySigner } = await import("@tinycloud/node-sdk");
    const wasm = new NodeWasmBindings();
    const signer = new PrivateKeySigner(fixture.hermetic.ownerPrivateKey);
    const address = await signer.getAddress();
    const spaceId = fixture.hermetic.ownerRestorableSession.spaceId as string;
    const issuedAt = new Date();
    const expiry = new Date(issuedAt.getTime() + 60 * 60_000);
    const prepared = wasm.prepareSession({
      abilities: { kv: { "vault/secrets/HERMETIC_DELEGATION_CANARY": ["tinycloud.kv/get"] } },
      address,
      chainId: 1,
      domain: "openkey.test",
      issuedAt: issuedAt.toISOString(),
      expirationTime: expiry.toISOString(),
      spaceId,
      jwk: fixture.hermetic.ownerRestorableSession.jwk as object,
    });
    const signature = await signer.signMessage(prepared.siwe);
    const session = wasm.completeSessionSetup({ ...prepared, signature });
    const grant = {
      cid: session.delegationCid,
      delegationHeader: { Authorization: session.delegationHeader.Authorization },
      spaceId,
      path: "vault/secrets/HERMETIC_DELEGATION_CANARY",
      actions: ["tinycloud.kv/get"],
      delegateDID: (fixture.hermetic.ownerRestorableSession.verificationMethod as string).split("#", 1)[0]!,
      ownerAddress: address,
      chainId: 1,
      expiry: expiry.toISOString(),
      host: fixture.hermetic.host,
    };
    const activationsDuring = async (records: readonly unknown[]): Promise<number> => {
      await writeFile(join(home, ".tinycloud/profiles", fixture.ownerProfile, "additional-delegations.json"), JSON.stringify(records));
      const before = fixture.hermetic.nativeBearerStats().delegationAttempts as number;
      await runTinyCloudCliExit(home, ["--profile", fixture.ownerProfile, "kv", "get", grant.path]);
      return (fixture.hermetic.nativeBearerStats().delegationAttempts as number) - before;
    };

    const withoutProof = { delegation: grant, permissions: [] };
    const withProof = {
      delegation: {
        ...grant,
        siweProof: { siwe: prepared.siwe, signature },
      },
      permissions: [],
      authorityRequest: {
        requestId: `cli-grant:${grant.cid}`,
        requested: [{ service: "tinycloud.kv", space: spaceId, path: grant.path, actions: grant.actions }],
      },
    };
    const baseline = await activationsDuring([]);
    const attemptsBeforeProofless = fixture.hermetic.nativeBearerStats().delegationAttempts as number;
    await writeFile(join(home, ".tinycloud/profiles", fixture.ownerProfile, "additional-delegations.json"), JSON.stringify([withoutProof]));
    const missing = await runTinyCloudCliExit(home, ["--profile", fixture.ownerProfile, "kv", "get", grant.path]);
    expect((fixture.hermetic.nativeBearerStats().delegationAttempts as number) - attemptsBeforeProofless).toBe(baseline);
    const missingEnvelope = JSON.parse(missing.stderr) as { warnings?: unknown[]; error?: { warnings?: unknown[] } };
    expect(missingEnvelope.warnings ?? missingEnvelope.error?.warnings).toEqual([{
      code: "STORED_GRANT_SKIPPED", reason: "proof_missing", grantCid: grant.cid,
    }]);
    expect(await activationsDuring([withProof])).toBe(baseline + 1);
    for (const authorityRequest of [{ requestId: "req_empty", requested: [] }, { requestId: "req_malformed" }]) {
      expect(await activationsDuring([{ ...withProof, authorityRequest }])).toBe(baseline);
    }
    const compact = await fixture.hermetic.mintDelegation();
    const parts = compact.delegationHeader.Authorization.split(".");
    const compactSignature = parts[2]!;
    parts[2] = `${compactSignature[0] === "A" ? "B" : "A"}${compactSignature.slice(1)}`;
    const corruptedAuthorization = parts.join(".");
    const corrupted = {
      ...compact,
      cid: wasm.computeCid(new TextEncoder().encode(corruptedAuthorization), 0x55n),
      delegationHeader: { Authorization: corruptedAuthorization },
    };
    const beforeCorrupted = fixture.hermetic.nativeBearerStats().delegationAttempts as number;
    await writeFile(join(home, ".tinycloud/profiles", fixture.profile, "additional-delegations.json"), JSON.stringify([{
      delegation: corrupted,
      permissions: [],
      authorityRequest: { requestId: "req_compact", requested: fixture.hermetic.permissions },
    }]));
    const rejected = await runTinyCloudCliExit(home, ["--profile", fixture.profile, "kv", "get", grant.path]);
    expect(fixture.hermetic.nativeBearerStats().delegationAttempts).toBe(beforeCorrupted);
    const rejectedEnvelope = JSON.parse(rejected.stderr) as { warnings?: unknown[]; error?: { warnings?: unknown[] } };
    expect(rejectedEnvelope.warnings ?? rejectedEnvelope.error?.warnings).toEqual([{
      code: "STORED_GRANT_SKIPPED", reason: "proof_invalid", grantCid: corrupted.cid,
    }]);
  } finally {
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

test("an unbound compact grant waits for local-profile migration even with --private-key", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-local-migration-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture();
  const marker = join(home, ".tinycloud/profiles", fixture.ownerProfile, "delegation-binding-migration.json");
  const migrated = () => readFile(marker, "utf8").then(() => true, () => false);
  try {
    await disableLocalNodeDiscovery(home, fixture.ownerProfile);
    const grant = await fixture.hermetic.mintDelegationForAudience(
      (fixture.hermetic.ownerRestorableSession.verificationMethod as string).split("#", 1)[0]!,
    );
    const store = join(home, ".tinycloud/profiles", fixture.ownerProfile, "additional-delegations.json");
    await writeFile(store, "[]");
    const baselineBefore = fixture.hermetic.nativeBearerStats().delegationAttempts as number;
    await runTinyCloudCliExit(home, [
      "--profile", fixture.ownerProfile, "secrets", "list", "--private-key", fixture.hermetic.ownerPrivateKey,
    ]);
    const baselineAttempts = (fixture.hermetic.nativeBearerStats().delegationAttempts as number) - baselineBefore;
    await writeFile(store, JSON.stringify([{ delegation: grant, permissions: fixture.hermetic.permissions }]));
    const attemptsBefore = fixture.hermetic.nativeBearerStats().delegationAttempts as number;
    const explicit = await runTinyCloudCliExit(home, [
      "--profile", fixture.ownerProfile, "secrets", "list", "--private-key", fixture.hermetic.ownerPrivateKey,
    ]);
    expect((fixture.hermetic.nativeBearerStats().delegationAttempts as number) - attemptsBefore).toBe(baselineAttempts);
    const envelope = JSON.parse(explicit.stderr) as { warnings?: unknown[]; error?: { warnings?: unknown[] } };
    expect(envelope.warnings ?? envelope.error?.warnings).toContainEqual({
      code: "STORED_GRANT_SKIPPED", reason: "unbound", grantCid: grant.cid,
    });
    expect(await migrated()).toBe(false);

    const caps = await runTinyCloudCliExit(home, ["--profile", fixture.ownerProfile, "auth", "caps"]);
    expect(caps.exitCode, caps.stderr).toBe(0);
    expect(await migrated()).toBe(true);
    expect(fixture.hermetic.nativeBearerStats().delegationAttempts).toBeGreaterThan(attemptsBefore);
  } finally {
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

test("an explicit private key on an OpenKey profile never replays its stored grants", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-explicit-key-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture();
  try {
    await disableLocalNodeDiscovery(home, fixture.profile);
    const grant = await fixture.hermetic.mintDelegation();
    await writeFile(join(home, ".tinycloud/profiles", fixture.profile, "additional-delegations.json"), JSON.stringify([
      { delegation: { ...grant, delegationHeader: { Authorization: "unverified" } }, permissions: [] },
    ]));
    const result = await runTinyCloudCliExit(home, [
      "--profile", fixture.profile, "secrets", "list", "--private-key", fixture.hermetic.ownerPrivateKey,
    ]);
    expect(result.stderr).not.toContain("STORED_GRANT_SKIPPED");
    expect(result.stderr).not.toContain("proof_missing");
  } finally {
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

test("the CLI's replay skips stored elements that are not objects and still migrates and installs the rest", async () => {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-cli-elements-"));
  const previousTcHome = process.env.TC_HOME;
  process.env.TC_HOME = home;
  const fixture = await hermeticFixture();
  const profileDirectory = join(home, ".tinycloud/profiles", fixture.profile);
  try {
    await disableLocalNodeDiscovery(home, fixture.profile);
    const delegation = await fixture.hermetic.mintDelegation();
    const malformed = [42, "not a record", null];

    // The first CLI run on this profile migrates it.
    await kvGetActivations(home, fixture, [...malformed, { delegation, permissions: [] }]);
    expect(JSON.parse(await readFile(join(profileDirectory, "delegation-binding-migration.json"), "utf8")))
      .toMatchObject({ bound: [delegation.cid], unbound: [] });
    const stored = JSON.parse(await readFile(join(profileDirectory, "additional-delegations.json"), "utf8")) as unknown[];
    expect(stored.slice(0, 3)).toEqual(malformed);
    expect(stored[3]).toMatchObject({ authorityRequest: { requestId: `migrated:${delegation.cid}` } });

    // The migrated record still installs next to the malformed elements.
    expect(await kvGetActivations(home, fixture, stored)).toBe(await kvGetActivations(home, fixture, malformed) + 1);
  } finally {
    fixture.hermetic.stop();
    if (previousTcHome === undefined) delete process.env.TC_HOME;
    else process.env.TC_HOME = previousTcHome;
    await rm(home, { recursive: true, force: true });
  }
}, 300_000);

/**
 * `/delegate` activations one `tc kv get` makes with `records` stored. The
 * loopback node does not hold reads to the delegation chain, so activations
 * are what shows which stored records the CLI installed; the command's own
 * result is not (a read through an installed login grant fails on this node).
 */
async function kvGetActivations(home: string, fixture: any, records: readonly unknown[]): Promise<number> {
  await writeFile(
    join(home, ".tinycloud/profiles", fixture.profile, "additional-delegations.json"),
    JSON.stringify(records),
  );
  const before = fixture.hermetic.nativeBearerStats().delegations as number;
  await runTinyCloudCliExit(home, [
    "--profile", fixture.profile, "kv", "get", "vault/secrets/HERMETIC_DELEGATION_CANARY",
  ]);
  return (fixture.hermetic.nativeBearerStats().delegations as number) - before;
}

async function hermeticFixture(options?: Record<string, unknown>): Promise<any> {
  const authSupport = await import(new URL(
    "../../operations/test-support/auth-runtime.ts",
    import.meta.url,
  ).href) as {
    createAuthRuntimeFixture: (options?: Record<string, unknown>) => Promise<any>;
  };
  return authSupport.createAuthRuntimeFixture(options);
}

async function disableLocalNodeDiscovery(home: string, profile: string): Promise<void> {
  const path = join(home, ".tinycloud/profiles", profile, "profile.json");
  const config = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  await writeFile(path, JSON.stringify({ ...config, autoDiscoverLocalNode: false }, null, 2));
}

async function runTinyCloudCliExit(
  home: string,
  args: readonly string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const child = Bun.spawn({
    cmd: [nodeBinary, tinycloudCliPath, "--json", "--quiet", ...args],
    env: privateClientEnvironment(home),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

function contentOf(result: { structuredContent?: unknown | null }): Record<string, any> | undefined {
  return result.structuredContent as Record<string, any> | undefined;
}

interface ConnectedClient {
  readonly client: Client;
  readonly stderr: () => string;
}

async function connectClient(home: string, args: readonly string[], nodeOrigin?: string): Promise<ConnectedClient> {
  const transport = new StdioClientTransport({
    command: nodeBinary,
    args: [cliPath, ...args],
    env: privateClientEnvironment(home, nodeOrigin),
    stderr: "pipe",
  });
  const client = new Client({ name: "tinycloud-mcp-hermetic-test", version: "0.0.0" });
  let stderr = "";
  transport.stderr?.on("data", (chunk) => { stderr += String(chunk); });
  await withDeadline(client.connect(transport), 60_000, "MCP connection");
  return { client, stderr: () => stderr };
}

async function runOwnerGrant(
  home: string,
  profile: string,
  request: Record<string, unknown>,
): Promise<Record<string, any>> {
  const process = Bun.spawn({
    cmd: [nodeBinary, tinycloudCliPath, "--profile", profile, "--json", "--quiet", "auth", "grant", "--stdin", "--yes"],
    env: privateClientEnvironment(home),
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  process.stdin.write(JSON.stringify(request));
  process.stdin.end();
  const [exitCode, stdout, stderr] = await Promise.all([
    process.exited,
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
  ]);
  if (exitCode !== 0) throw new Error(`tc auth grant failed: ${stderr}`);
  return JSON.parse(stdout) as Record<string, any>;
}

async function runTinyCloudCli(
  home: string,
  args: readonly string[],
  input?: Record<string, unknown>,
): Promise<Record<string, any>> {
  const process = Bun.spawn({
    cmd: [nodeBinary, tinycloudCliPath, "--json", "--quiet", ...args],
    env: privateClientEnvironment(home),
    stdin: input === undefined ? "ignore" : "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  if (input !== undefined && process.stdin) {
    process.stdin.write(JSON.stringify(input));
    process.stdin.end();
  }
  const [exitCode, stdout, stderr] = await Promise.all([
    process.exited,
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
  ]);
  if (exitCode !== 0) throw new Error(`tc ${args.join(" ")} failed: ${stderr}`);
  return JSON.parse(stdout) as Record<string, any>;
}

async function timedTool(
  client: Client,
  request: Parameters<Client["callTool"]>[0],
): ReturnType<Client["callTool"]> {
  return withDeadline(client.callTool(request), 30_000, "MCP tool call") as ReturnType<Client["callTool"]>;
}

async function closeWithinDeadline(client: Client | undefined): Promise<void> {
  if (!client) return;
  await withDeadline(client.close(), 5_000, "MCP close").catch(() => undefined);
}

function withDeadline<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function validImportProbe(): Record<string, unknown> {
  return {
    kind: "tinycloud.auth.delegation",
    version: 1,
    requestId: "missing-request",
    delegationCid: "bafy-probe",
    delegation: {
      cid: "bafy-probe",
      spaceId: "tinycloud:space",
      path: "vault/secrets/MCP_TEST_SECRET",
      actions: ["tinycloud.kv/get"],
      delegateDID: "did:key:z6MkiSession",
      ownerAddress: "0x0000000000000000000000000000000000000001",
      chainId: 1,
      expiry: "2030-01-01T00:00:00.000Z",
      delegationHeader: { Authorization: "Bearer probe" },
    },
  };
}

async function fixtureHome(options: Readonly<{
  profile?: string;
  posture?: "owner-openkey" | "local-owner-key";
  authMethod?: "openkey" | "local";
  privateKey?: string;
}> = {}): Promise<string> {
  const home = await mkdtemp(join(tmpdir(), "tinycloud-mcp-i4-"));
  homes.push(home);
  const profile = options.profile ?? "default";
  const profileDirectory = join(home, ".tinycloud/profiles", profile);
  await Bun.write(join(profileDirectory, "profile.json"), JSON.stringify({
    name: profile,
    host: "https://node.example",
    chainId: 1,
    spaceName: "secrets",
    did: "did:key:z6MkjMCPFixture",
    createdAt: "2026-07-16T00:00:00.000Z",
    posture: options.posture ?? "owner-openkey",
    operatorType: "agent",
    ...(options.authMethod === undefined ? {} : { authMethod: options.authMethod }),
    ...(options.privateKey === undefined ? {} : { privateKey: options.privateKey }),
  }, null, 2));
  await writeFile(join(home, ".tinycloud/config.json"), JSON.stringify({ defaultProfile: profile }));
  return home;
}
