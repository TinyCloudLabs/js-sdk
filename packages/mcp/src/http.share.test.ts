import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

import { createHostedMcpApp, type HostedMcpApp } from "./http.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()!();
  }
});

async function startHostedShareClient() {
  const dir = await mkdtemp(join(tmpdir(), "tc1469-hosted-share-"));
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "share-key";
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
    stateSecret: "share-test-secret-with-at-least-32-bytes",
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
    client_id: "claude-desktop-test",
    "https://tinycloud.xyz/owner_dids": ["did:pkh:eip155:1:0x1111111111111111111111111111111111111111"],
  })
    .setProtectedHeader({ alg: "ES256", kid: "share-key" })
    .setIssuer("https://openkey.test/api/auth")
    .setSubject("share-subject-1")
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

  const connect = async (pathAndQuery = "/mcp?toolsets=share") => {
    const url = new URL(pathAndQuery, "https://mcp.test");
    const transport = new StreamableHTTPClientTransport(url, {
      authProvider: { token: async () => token },
      fetch: (input: string | URL | Request, init?: RequestInit) => app.fetch(withHost(input, init)),
    });
    const client = new Client({ name: "share-e2e-client", version: "1.0.0" });
    await client.connect(transport);
    cleanups.push(() => client.close());
    return client;
  };

  return { connect };
}

describe("hosted MCP share toolset (TC-1469)", () => {
  test("?toolsets=share exposes publish_share, open_share, manage_shares and ?read_only=true keeps only open_share", async () => {
    const { connect } = await startHostedShareClient();

    const fullClient = await connect("/mcp?toolsets=share");
    const fullTools = await fullClient.listTools();
    expect(fullTools.tools.map((t) => t.name)).toEqual([
      "publish_share",
      "open_share",
      "manage_shares",
    ]);

    const readOnlyClient = await connect("/mcp?toolsets=share&read_only=true");
    const readOnlyTools = await readOnlyClient.listTools();
    expect(readOnlyTools.tools.map((t) => t.name)).toEqual(["open_share"]);

    // Strict schema rejects unknown properties before execution
    const rejected = await fullClient.callTool({
      name: "publish_share",
      arguments: { content: "hi", filename: "a.md", unknownParam: true },
    });
    expect(rejected.isError).toBe(true);

    // Unconnected hosted tenant calling publish_share gets a structured setup/auth error cleanly
    const unconnected = await fullClient.callTool({
      name: "publish_share",
      arguments: { content: "# Hello", filename: "hello.md" },
    });
    expect(unconnected.structuredContent).toMatchObject({
      status: expect.stringMatching(/^(error|authority_required)$/),
    });
  });
});
