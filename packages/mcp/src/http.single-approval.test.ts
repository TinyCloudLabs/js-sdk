import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { completeSessionSetup, makeSpaceId, prepareSession } from "@tinycloud/node-sdk-wasm";
import { decodeJwt, exportJWK, generateKeyPair, SignJWT } from "jose";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { createHostedMcpApp } from "./http.js";
import { MCP_OAUTH_SESSION_KEY_JWT_TYP } from "./oauth-grant.js";
import { installMcpRegistryFixture, resetMcpRegistryFixture } from "./test-support/registry-fixture.mjs";

const cleanupDirs: string[] = [];
const cleanupServers: Server[] = [];

afterEach(async () => {
  resetMcpRegistryFixture();
  while (cleanupServers.length > 0) {
    const srv = cleanupServers.pop()!;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  while (cleanupDirs.length > 0) {
    await rm(cleanupDirs.pop()!, { recursive: true, force: true });
  }
});

async function startHttpServer(handler: (req: Request) => Promise<Response>): Promise<string> {
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const url = `http://127.0.0.1:${(server.address() as { port: number }).port}${req.url ?? "/"}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) headers.set(k, v.join(", "));
        else if (typeof v === "string") headers.set(k, v);
      }
      const method = req.method ?? "GET";
      const response = await handler(new Request(url, {
        method,
        headers,
        body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks),
      }));
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      const body = Buffer.from(await response.arrayBuffer());
      res.end(body);
    } catch (error) {
      res.statusCode = 500;
      res.end(error instanceof Error ? error.message : "internal error");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  cleanupServers.push(server);
  return `http://127.0.0.1:${(server.address() as { port: number }).port}`;
}

async function signBootstrapDelegation(input: {
  ownerPrivateKey: `0x${string}`;
  sessionJwk: { kty: "OKP"; crv: "Ed25519"; x: string };
  permissions: Array<{ service: string; space: string; path: string; actions: string[] }>;
}): Promise<{ ownerDid: string; delegation: Record<string, unknown> }> {
  const account = privateKeyToAccount(input.ownerPrivateKey);
  const address = account.address;
  const accountSpaceId = makeSpaceId(address, 1, "account");
  const appsSpaceId = makeSpaceId(address, 1, "applications");
  const spaceAbilities: Record<string, Record<string, Record<string, string[]>>> = {};
  for (const perm of input.permissions) {
    const spaceId = perm.space === "account" ? accountSpaceId : appsSpaceId;
    spaceAbilities[spaceId] ??= {};
    const service = perm.service.replace(/^tinycloud\./, "");
    spaceAbilities[spaceId]![service] ??= {};
    spaceAbilities[spaceId]![service]![perm.path] = [...perm.actions];
  }
  const now = new Date();
  const prepared = prepareSession({
    abilities: {},
    spaceAbilities,
    address,
    chainId: 1,
    domain: "openkey.so",
    issuedAt: now.toISOString(),
    expirationTime: new Date(now.getTime() + 30 * 86_400 * 1000).toISOString(),
    spaceId: appsSpaceId,
    jwk: input.sessionJwk,
  });
  const signature = await account.signMessage({ message: prepared.siwe });
  const completed = completeSessionSetup({ ...prepared, signature });
  return {
    ownerDid: `did:pkh:eip155:1:${address}`,
    delegation: {
      delegationHeader: completed.delegationHeader,
      delegationCid: completed.delegationCid,
      spaceId: completed.spaceId,
      verificationMethod: completed.verificationMethod,
      address,
      chainId: 1,
      siwe: prepared.siwe,
      signature,
    },
  };
}

describe("hosted MCP single-approval OAuth (TC-2170)", () => {
  test("POST /oauth/session-key authenticates OpenKey JWKS JWT and first tools/list automatically claims the pre-approved grant", async () => {
    const stateDir = await mkdtemp(join(tmpdir(), "tc-mcp-single-approval-"));
    cleanupDirs.push(stateDir);

    const { privateKey: okPriv, publicKey: okPub } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
    const okPublicJwk = { ...(await exportJWK(okPub)), kid: "ok-1", alg: "EdDSA", use: "sig" };

    const ownerPrivateKey = generatePrivateKey();
    const ownerAccount = privateKeyToAccount(ownerPrivateKey);
    const ownerDid = `did:pkh:eip155:1:${ownerAccount.address}`;

    const otherPrivateKey = generatePrivateKey();

    installMcpRegistryFixture();
    const registry = `${makeSpaceId(ownerAccount.address, 1, "account")}/kv/spaces/`;
    let probedResource: string | undefined;
    const nodeHost = await startHttpServer(async (req) => {
      if (new URL(req.url).pathname !== "/invoke") return new Response(null, { status: 404 });
      const { att } = decodeJwt(req.headers.get("authorization")!.replace(/^Bearer /i, ""));
      const [resource, actions] = Object.entries(att as Record<string, Record<string, unknown>>)[0]!;
      probedResource = resource;
      return resource === registry && Object.hasOwn(actions, "tinycloud.kv/list")
        ? Response.json([])
        : new Response("Unauthorized Action", { status: 401 });
    });

    let grantResponse: { status: number; body: unknown } = { status: 404, body: { error: "not_found" } };
    let introspectActive = true;
    const approved = new Set<string>();
    const issuer = "https://api.openkey.test/api/auth";

    const openkeyOrigin = await startHttpServer(async (req) => {
      const url = new URL(req.url);
      if (url.pathname === "/api/auth/jwks") {
        return Response.json({ keys: [okPublicJwk] });
      }
      if (url.pathname === "/api/oauth/resource/introspect") {
        const text = await req.text();
        const form = new URLSearchParams(text);
        const token = form.get("token") ?? "";
        const payloadPart = token.split(".")[1]!;
        const claims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as Record<string, unknown>;
        return Response.json(introspectActive
          ? { active: true, sub: claims.sub, client_id: claims.azp ?? "client-1", aud: claims.aud, scope: claims.scope, exp: claims.exp, iat: claims.iat, iss: issuer }
          : { active: false });
      }
      if (url.pathname === "/api/oauth/resource/mcp-connection") {
        const { sub, app_client_id } = Object.fromEntries(new URLSearchParams(await req.text()));
        const active = app_client_id === "client-1" && sub !== undefined && approved.has(sub);
        return Response.json({ consent: active ? `consent-${sub}` : null, active });
      }
      if (url.pathname === "/api/oauth/resource/mcp-grant") {
        return Response.json(grantResponse.body, { status: grantResponse.status });
      }
      return Response.json({ error: "Not found" }, { status: 404 });
    });

    let appRef!: ReturnType<typeof createHostedMcpApp>;
    const mcpOrigin = await startHttpServer(async (req) => appRef.fetch(req));
    const publicUrl = new URL(`${mcpOrigin}/mcp`);
    const chatgptUrl = new URL(`${mcpOrigin}/chatgpt/mcp`);

    appRef = createHostedMcpApp({
      stateDir,
      stateSecret: "single-approval-test-secret-0123456789abcdef",
      publicUrl,
      nodeHost,
      allowPrivateNodeHosts: true,
      openkeyHost: "https://openkey.so",
      openkeyApiHost: "https://api.openkey.so",
      delegationExpiry: "30d",
      approvalTtlSeconds: 900,
      oauthMetadata: {
        issuer,
        authorization_endpoint: `${openkeyOrigin}/api/auth/oauth2/authorize`,
        token_endpoint: `${openkeyOrigin}/api/auth/oauth2/token`,
        jwks_uri: `${openkeyOrigin}/api/auth/jwks`,
        response_types_supported: ["code"],
      },
      introspection: {
        endpoint: `${openkeyOrigin}/api/oauth/resource/introspect`,
        clientId: "mcp-rs",
        clientSecret: "mcp-rs-secret",
        authMethod: "basic",
      },
    });

    const signSessionKeyJwt = async (aud: string, sub: string, typ: string | undefined = MCP_OAUTH_SESSION_KEY_JWT_TYP) => {
      const iat = Math.floor(Date.now() / 1000);
      return new SignJWT({ sub, client_id: "client-1", ...(typ ? { typ } : {}) })
        .setProtectedHeader({ alg: "EdDSA", kid: "ok-1" })
        .setIssuer(issuer)
        .setAudience(aud)
        .setIssuedAt(iat)
        .setExpirationTime(iat + 60)
        .sign(okPriv);
    };

    const signAccessToken = async (aud: string, sub: string) => {
      const iat = Math.floor(Date.now() / 1000);
      return new SignJWT({
        sub,
        azp: "client-1",
        scope: "openid email offline_access tinycloud:mcp",
        "https://tinycloud.xyz/owner_dids": [ownerDid],
      })
        .setProtectedHeader({ alg: "EdDSA", kid: "ok-1" })
        .setIssuer(issuer)
        .setAudience(aud)
        .setIssuedAt(iat)
        .setExpirationTime(iat + 3600)
        .sign(okPriv);
    };

    try {
      // 1. Rejects unauthenticated, wrong method, wrong audience, and ordinary access tokens on /oauth/session-key
      expect((await fetch(`${mcpOrigin}/oauth/session-key`, { method: "GET" })).status).toBe(405);
      expect((await fetch(`${mcpOrigin}/oauth/session-key`, { method: "POST" })).status).toBe(401);

      const normalToken = await signAccessToken(publicUrl.toString(), "user-1");
      expect((await fetch(`${mcpOrigin}/oauth/session-key`, {
        method: "POST",
        headers: { authorization: `Bearer ${normalToken}` },
      })).status).toBe(401);

      const wrongAudJwt = await signSessionKeyJwt(chatgptUrl.toString(), "user-1");
      expect((await fetch(`${mcpOrigin}/oauth/session-key`, {
        method: "POST",
        headers: { authorization: `Bearer ${wrongAudJwt}` },
      })).status).toBe(401);

      // 2. Valid OpenKey JWT on /oauth/session-key returns public Ed25519 JWK only (never 'd')
      const rootJwt = await signSessionKeyJwt(publicUrl.toString(), "user-1");
      const rootKeyRes = await fetch(`${mcpOrigin}/oauth/session-key`, {
        method: "POST",
        headers: { authorization: `Bearer ${rootJwt}` },
      });
      expect(rootKeyRes.status).toBe(200);
      const rootAsk = await rootKeyRes.json() as {
        sessionDid: string;
        sessionJwk: { kty: "OKP"; crv: "Ed25519"; x: string; d?: string };
        nodeHost: string;
        permissions: Array<{ service: string; space: string; path: string; actions: string[] }>;
        grantLifetimeSeconds: number;
        leaseLifetimeSeconds: number;
      };
      expect(rootAsk.sessionDid).toMatch(/^did:key:z/);
      expect(rootAsk.sessionJwk.kty).toBe("OKP");
      expect(rootAsk.sessionJwk.crv).toBe("Ed25519");
      expect(rootAsk.sessionJwk.d).toBeUndefined();
      expect(rootAsk.permissions.length).toBe(3);

      // 3. Restricted /chatgpt/oauth/session-key gets its own isolated tenant session key
      const chatgptKeyRes = await fetch(`${mcpOrigin}/chatgpt/oauth/session-key`, {
        method: "POST",
        headers: { authorization: `Bearer ${wrongAudJwt}` },
      });
      expect(chatgptKeyRes.status).toBe(200);
      const chatgptAsk = await chatgptKeyRes.json() as { sessionDid: string };
      expect(chatgptAsk.sessionDid).toMatch(/^did:key:z/);
      expect(chatgptAsk.sessionDid).not.toBe(rootAsk.sessionDid);

      // 4. Forged grant signed by another owner DID is rejected; connect_account remains visible
      const forged = await signBootstrapDelegation({
        ownerPrivateKey: otherPrivateKey,
        sessionJwk: rootAsk.sessionJwk,
        permissions: rootAsk.permissions,
      });
      grantResponse = { status: 200, body: { granted: true, sub: "user-1", client_id: "client-1", aud: publicUrl.toString(), ownerDid: forged.ownerDid, delegation: forged.delegation } };

      approved.add("user-1");
      const forgedClient = new Client({ name: "single-approval-test", version: "1.0.0" });
      await forgedClient.connect(new StreamableHTTPClientTransport(publicUrl, {
        requestInit: { headers: { authorization: `Bearer ${normalToken}` } },
      }));
      const forgedTools = (await forgedClient.listTools()).tools.map((t) => t.name);
      expect(forgedTools).toContain("connect_account");
      await forgedClient.close();

      // 5. Real signed grant for ownerDid is automatically claimed on first tools/list -> connect_account hidden!
      const user2Jwt = await signSessionKeyJwt(publicUrl.toString(), "user-2");
      const user2Ask = await (await fetch(`${mcpOrigin}/oauth/session-key`, {
        method: "POST",
        headers: { authorization: `Bearer ${user2Jwt}` },
      })).json() as typeof rootAsk;
      const genuineUser2 = await signBootstrapDelegation({
        ownerPrivateKey,
        sessionJwk: user2Ask.sessionJwk,
        permissions: user2Ask.permissions,
      });
      grantResponse = { status: 200, body: { granted: true, sub: "user-2", client_id: "client-1", aud: publicUrl.toString(), ownerDid: genuineUser2.ownerDid, delegation: genuineUser2.delegation } };

      approved.add("user-2");
      const user2Token = await signAccessToken(publicUrl.toString(), "user-2");
      const client2 = new Client({ name: "single-approval-test", version: "1.0.0" });
      await client2.connect(new StreamableHTTPClientTransport(publicUrl, {
        requestInit: { headers: { authorization: `Bearer ${user2Token}` } },
      }));
      const toolsAfterSingleApproval = (await client2.listTools()).tools.map((t) => t.name);
      expect(toolsAfterSingleApproval).not.toContain("connect_account");
      const connected = await client2.callTool({ name: "connect_account", arguments: {} });
      expect(probedResource).toBe(registry);
      expect(connected.structuredContent).toMatchObject({ connected: true });
      await client2.close();

      // 6. Fallback when OpenKey returns 404: connect_account stays visible
      grantResponse = { status: 404, body: { error: "not_found" } };
      approved.add("user-3");
      const user3Token = await signAccessToken(publicUrl.toString(), "user-3");
      const client3 = new Client({ name: "single-approval-test", version: "1.0.0" });
      await client3.connect(new StreamableHTTPClientTransport(publicUrl, {
        requestInit: { headers: { authorization: `Bearer ${user3Token}` } },
      }));
      const toolsOnFallback = (await client3.listTools()).tools.map((t) => t.name);
      expect(toolsOnFallback).toContain("connect_account");
      await client3.close();
    } finally {
      await appRef.close();
    }
  });
});
