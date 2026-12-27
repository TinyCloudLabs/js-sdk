import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, request as httpRequest, type Server } from "node:http";
import {
  chmod, cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { promisify } from "node:util";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { serializeDelegation, TinyCloudNode } from "@tinycloud/node-sdk";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { ERASE_NAMESPACE, eraseSigningMessage } from "./erase-account.js";
import { createHostedMcpApp, type HostedMcpApp } from "./http.js";
import { RemoteTenantStore } from "./remote-store.js";
import { registerMcpFixtureServer, resetMcpRegistryFixture } from "./test-support/registry-fixture.mjs";
import {
  LINKS_API_ORIGIN,
  OPENKEY_API_ORIGIN,
  installFakeOpenKey,
  openKeyApprovalDelegation,
  type FakeOpenKey,
} from "./test-support/openkey-approval.js";
import { appOf } from "./test-support/mcp-app.js";

const run = promisify(execFile);
const resources: Array<() => Promise<void>> = [];
const STATE_SECRET = "test-secret-that-is-at-least-thirty-two-bytes";
const ORIGIN = "https://mcp.test";
const NATIVE_CREDENTIAL = "native-erase-test-credential-with-enough-entropy";
const PATHS = ["/mcp", "/chatgpt/mcp", "/claude/mcp", "/grok/mcp", "/muse/mcp"] as const;
const DID_A = "did:pkh:eip155:1:0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const DID_B = "did:pkh:eip155:1:0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SUBJECT_A = "person-a-subject";
const SUBJECT_B = "person-b-subject";

afterEach(async () => {
  try {
    await Promise.all(resources.splice(0).reverse().map((dispose) => dispose()));
  } finally {
    resetMcpRegistryFixture();
  }
});

interface HermeticNode {
  readonly host: string;
  readonly ownerDid: string;
  readonly ownerPrivateKey: string;
  readonly applicationsSpaceId: string;
  mintDelegationForAudienceWithPermissions(
    audience: string,
    permissions: unknown[],
    options?: { expiry?: string | number },
  ): Promise<Parameters<typeof serializeDelegation>[0]>;
  stop(): void;
}

interface World {
  app: HostedMcpApp;
  stateDir: string;
  port: number;
  store: RemoteTenantStore;
  fake: FakeOpenKey;
  keyPath: string;
  otherKeyPath: string;
  hermetic?: HermeticNode;
  client(subject: string, ownerDids: string[], path: string, clientId?: string): Promise<Client>;
  /** Every tenant root of a person: the five OAuth surfaces, then native. */
  roots(subject: string, did: string): string[];
}

async function world(options: { hermetic?: boolean; erase?: boolean } = {}): Promise<World> {
  const dir = await mkdtemp(join(tmpdir(), "tinycloud-erase-e2e-"));
  resources.push(() => rm(dir, { recursive: true, force: true }));
  const keyPath = join(dir, "operator");
  const otherKeyPath = join(dir, "other");
  for (const path of [keyPath, otherKeyPath]) await run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "fixture", "-f", path]);
  const operatorKey = (await readFile(`${keyPath}.pub`, "utf8")).trim();

  let hermetic: HermeticNode | undefined;
  let nodeHost = "https://node.tinycloud.test";
  if (options.hermetic === true) {
    const module = await import(new URL("./test-support/hermetic-node.mjs", import.meta.url).href) as {
      createHermeticEncryptedNode(options?: { ownerConnectorCapabilities?: boolean }): Promise<HermeticNode>;
    };
    hermetic = await module.createHermeticEncryptedNode({ ownerConnectorCapabilities: true });
    resources.push(async () => hermetic!.stop());
    nodeHost = hermetic.host;
    const previous = process.env.TC_HOST;
    process.env.TC_HOST = nodeHost;
    resources.push(async () => {
      if (previous === undefined) delete process.env.TC_HOST;
      else process.env.TC_HOST = previous;
    });
  }

  const { privateKey, publicKey } = await generateKeyPair("EdDSA");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test-key";
  jwk.alg = "EdDSA";
  const jwks = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ keys: [jwk] }));
  });
  await listen(jwks);
  registerMcpFixtureServer(jwks);
  resources.push(() => close(jwks));

  const stateDir = join(dir, "state");
  await mkdir(stateDir);
  const fake = installFakeOpenKey();
  resources.push(async () => fake.restore());
  const config = {
    stateDir,
    stateSecret: STATE_SECRET,
    publicUrl: new URL(`${ORIGIN}/mcp`),
    nodeHost,
    openkeyHost: "https://openkey.test",
    openkeyApiHost: OPENKEY_API_ORIGIN,
    linksApiOrigin: LINKS_API_ORIGIN,
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
  };
  const app = createHostedMcpApp({
    ...config,
    nativeServiceCredential: NATIVE_CREDENTIAL,
    ...(options.erase === false ? {} : { eraseOperatorPublicKey: operatorKey }),
    oauthMetadata: {
      issuer: "https://openkey.test/api/auth",
      authorization_endpoint: "https://openkey.test/api/auth/oauth2/authorize",
      token_endpoint: "https://openkey.test/api/auth/oauth2/token",
      jwks_uri: `http://127.0.0.1:${(jwks.address() as { port: number }).port}/jwks`,
      registration_endpoint: "https://openkey.test/api/auth/oauth2/register",
      response_types_supported: ["code"],
    },
  });
  resources.push(() => app.close());

  // The erase API is reached over a real loopback socket.
  const front = createServer((incoming, outgoing) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (typeof value === "string") headers.set(name, value);
      }
      const body = Buffer.concat(chunks);
      void app.fetch(new Request(`${ORIGIN}${incoming.url ?? "/"}`, {
        method: incoming.method,
        headers,
        ...(body.length > 0 ? { body } : {}),
      })).then(async (response) => {
        outgoing.writeHead(response.status, Object.fromEntries(response.headers));
        outgoing.end(Buffer.from(await response.arrayBuffer()));
      });
    });
  });
  await listen(front);
  resources.push(() => close(front));

  const store = new RemoteTenantStore(config);
  const client = async (subject: string, ownerDids: string[], path: string, clientId = "claude-test"): Promise<Client> => {
    const resource = new URL(path, ORIGIN);
    const token = await new SignJWT({
      scope: "openid tinycloud:mcp",
      azp: clientId,
      "https://tinycloud.xyz/owner_dids": ownerDids,
    })
      .setProtectedHeader({ alg: "EdDSA", kid: "test-key" })
      .setIssuer("https://openkey.test/api/auth")
      .setSubject(subject)
      .setAudience(resource.toString())
      .setIssuedAt()
      .setExpirationTime("30m")
      .sign(privateKey);
    const connected = new Client({ name: "erase-test", version: "1.0.0" });
    await connected.connect(new StreamableHTTPClientTransport(resource, {
      authProvider: { token: async () => token },
      fetch: (input, init) => {
        const request = input instanceof Request ? new Request(input, init) : new Request(input.toString(), init);
        const headers = new Headers(request.headers);
        headers.set("host", "mcp.test");
        return app.fetch(new Request(request, { headers }));
      },
    }));
    resources.push(() => connected.close());
    return connected;
  };
  const roots = (subject: string, did: string): string[] => [
    ...PATHS.map((path) => surfaceStore(stateDir, store, path, subject)),
    store.nativeTenantStateRoot(did),
  ];
  return {
    app, stateDir, port: (front.address() as { port: number }).port, store, fake, keyPath, otherKeyPath,
    ...(hermetic === undefined ? {} : { hermetic }), client, roots,
  };
}

/** The tenant root a subject has on one surface, by the same derivation the server uses. */
function surfaceStore(stateDir: string, store: RemoteTenantStore, path: string, subject: string): string {
  const root = store.tenantStateRoot(appOf(subject));
  const prefix = path === "/mcp" ? "" : path.split("/")[1]!;
  if (prefix === "") return root;
  // Surface stores differ only in the directory above `tenants`.
  return join(stateDir, prefix, "tenants", root.split("/").pop()!);
}

/** A person's tenants on every surface: created by a real connect on each address. */
async function connectEverywhere(w: World, subject: string, did: string): Promise<void> {
  for (const path of PATHS) {
    const client = await w.client(subject, [did], path);
    const result = await client.callTool({ name: path === "/mcp" ? "connect_account" : "tinycloud_connect", arguments: {} });
    expect(result.isError).toBeUndefined();
  }
}

/** Synthetic extra files, so every kind the erase names exists in each OAuth tenant. */
async function seedExtras(roots: string[]): Promise<void> {
  for (const root of roots.slice(0, PATHS.length)) {
    const agent = join(root, ".tinycloud/profiles/agent");
    await mkdir(agent, { recursive: true });
    for (const [name, text] of [
      ["tc-apps.json", '{"timezone":"UTC"}'],
      ["additional-delegations.json", "[]"],
      ["auth-requests.json", "[]"],
    ] as const) await writeFile(join(agent, name), text, { flag: "wx" }).catch(() => undefined);
    await writeFile(join(root, ".tinycloud/last-call"), "1");
  }
}

/** A native tenant for a person, written directly (the other person's native grant). */
async function seedNative(w: World, did: string): Promise<string> {
  const root = w.store.nativeTenantStateRoot(did);
  await mkdir(join(root, ".tinycloud/profiles/agent"), { recursive: true });
  await writeFile(join(root, ".tinycloud/native-grant.json"), JSON.stringify({ ownerDid: did }));
  await writeFile(join(root, ".tinycloud/profiles/agent/key.json"), "{}");
  return root;
}

interface Reply { status: number; text: string; json: Record<string, unknown> }

function post(port: number, headers: Record<string, string>, body: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      host: "127.0.0.1", port, path: "/operator/erase-account", method: "POST",
      headers: { host: "mcp.test", "content-length": String(Buffer.byteLength(body)), ...headers },
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({ status: response.statusCode ?? 0, text, json: parse(text) });
      });
    });
    request.on("error", reject);
    request.end(body);
  });
}

function parse(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

async function challenge(w: World): Promise<string> {
  const reply = await post(w.port, { "content-type": "application/json" }, '{"mode":"challenge"}');
  expect(reply.status).toBe(200);
  return String(reply.json.challenge);
}

async function sign(w: World, message: string, key = w.keyPath): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "tinycloud-erase-sign-"));
  try {
    await writeFile(join(dir, "message"), message);
    await run("ssh-keygen", ["-Y", "sign", "-q", "-f", key, "-n", ERASE_NAMESPACE, join(dir, "message")]);
    return (await readFile(join(dir, "message.sig"))).toString("base64");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** One signed call; `sent` is the body actually sent when it differs from the signed one. */
async function call(
  w: World,
  body: Record<string, unknown>,
  options: { challenge?: string; sent?: string; key?: string; headers?: Record<string, string>; namespaceSigned?: boolean } = {},
): Promise<Reply> {
  const text = JSON.stringify(body);
  const nonce = options.challenge ?? await challenge(w);
  const message = eraseSigningMessage({
    origin: ORIGIN,
    mode: String(body.mode),
    caseRef: String(body.caseRef),
    challenge: nonce,
    bodySha256: createHash("sha256").update(text).digest("hex"),
  });
  const signature = await sign(w, message, options.key);
  return post(w.port, {
    "content-type": "application/json",
    "x-erase-challenge": nonce,
    "x-erase-signature": signature,
    ...options.headers,
  }, options.sent ?? text);
}

const caseFor = (mode: string, extra: Record<string, unknown> = {}) => ({
  mode, caseRef: "case-4420", identity: "openkey", subjects: [SUBJECT_A], ownerDids: [DID_A], ...extra,
});

async function snapshot(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (path: string): Promise<void> => {
    const info = await lstat(path).catch(() => undefined);
    if (info === undefined) return;
    if (info.isDirectory()) {
      out.push(`${relative(dir, path)}/`);
      for (const name of await readdir(path)) await walk(join(path, name));
    } else if (info.isSymbolicLink()) out.push(`${relative(dir, path)} -> link`);
    else out.push(`${relative(dir, path)} ${info.size} ${info.mtimeMs} ${createHash("sha1").update(await readFile(path)).digest("hex")}`);
  };
  await walk(dir);
  return out.sort();
}

const present = (path: string) => lstat(path).then(() => true, () => false);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean | Promise<boolean>, what: string, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!await condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await sleep(25);
  }
}

test("signed preview and execute erase one person on five surfaces and native, and nobody else", async () => {
  const w = await world({ hermetic: true });
  const hermetic = w.hermetic!;
  const didA = hermetic.ownerDid.toLowerCase();
  await connectEverywhere(w, SUBJECT_A, didA);
  await connectEverywhere(w, SUBJECT_B, DID_B);

  // Person A approves on /mcp: key, profile and session exist there.
  const rootA = w.roots(SUBJECT_A, didA)[0]!;
  const clientA = await w.client(SUBJECT_A, [didA], "/mcp");
  const connect = await clientA.callTool({ name: "connect_account", arguments: {} });
  const approvalUrl = String((connect.structuredContent as Record<string, unknown>).approvalUrl);
  const redirect = await redirectOf(w, approvalUrl);
  const { request } = await w.fake.requestFor(redirect);
  const body = await openKeyApprovalDelegation({ request, tenantStateRoot: rootA, privateKey: hermetic.ownerPrivateKey });
  await activateOnNode(hermetic.host, body);
  const { id } = await w.fake.approve(redirect, body);
  expect(await w.fake.delivery(id)).toEqual({ status: "stored" });
  expect(await present(join(rootA, ".tinycloud/profiles/agent/session.json"))).toBe(true);

  // A's native grant, accepted by the real service path against the loopback node.
  const identity = await w.store.nativeServiceIdentity();
  const delegation = await hermetic.mintDelegationForAudienceWithPermissions(identity.serviceDid, [
    { service: "tinycloud.sql", space: hermetic.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors", actions: ["tinycloud.sql/read"] },
    { service: "tinycloud.kv", space: hermetic.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
  ], { expiry: "2h" });
  const grant = await w.app.fetch(new Request(`${ORIGIN}/native/grant`, {
    method: "POST",
    headers: { host: "mcp.test", "content-type": "application/json", "x-tinycloud-service-credential": NATIVE_CREDENTIAL },
    body: JSON.stringify({ delegation: serializeDelegation({ ...delegation, host: hermetic.host }) }),
  }));
  expect(grant.status).toBe(201);

  const rootsA = w.roots(SUBJECT_A, didA);
  await seedExtras(rootsA);
  await seedExtras(w.roots(SUBJECT_B, DID_B));
  const nativeB = await seedNative(w, DID_B);
  for (const root of [...rootsA, nativeB]) expect(await present(root)).toBe(true);
  const rootsB = [...w.roots(SUBJECT_B, DID_B).slice(0, PATHS.length), nativeB];
  const parents = [join(w.stateDir, "tenants"), join(w.stateDir, "native-tenants"), ...["chatgpt", "claude", "grok", "muse"].map((p) => join(w.stateDir, p, "tenants"))];
  const serviceKey = join(w.stateDir, ".tinycloud/native-service-key.json");
  expect(await present(serviceKey)).toBe(true);
  const keyBefore = await readFile(serviceKey, "utf8");
  const bBefore = await Promise.all(rootsB.map(snapshot));
  const whole = await snapshot(w.stateDir);

  const request1 = { mode: "preview", caseRef: "case-4420", identity: "openkey", subjects: [SUBJECT_A], ownerDids: [didA] };
  const preview = await call(w, request1);
  expect(preview.status).toBe(200);
  const targets = preview.json.targets as Array<Record<string, unknown>>;
  expect(targets.map((t) => `${t.kind}:${t.surface}:${t.present}`)).toEqual([
    "oauth:root:true", "oauth:chatgpt:true", "oauth:claude:true", "oauth:grok:true", "oauth:muse:true", "native:native:true",
  ]);
  const rootTarget = targets[0]!.categories as Record<string, number>;
  expect(Object.keys(rootTarget)).toEqual(expect.arrayContaining(["key", "profile", "session", "tc-apps", "additional-delegations", "auth-requests"]));
  expect((targets[5]!.categories as Record<string, number>)["native-grant"]).toBe(1);
  // No identifier, tenant id or content in the answer.
  const tenantIds = rootsA.map((root) => root.split("/").pop()!);
  for (const secret of [SUBJECT_A, didA, hermetic.ownerDid, ...tenantIds, "UTC"]) expect(preview.text).not.toContain(secret);
  // Preview changed nothing.
  expect(await snapshot(w.stateDir)).toEqual(whole);

  const executed = await call(w, { ...request1, mode: "execute", planDigest: preview.json.planDigest });
  expect(executed.status).toBe(200);
  expect(executed.json.status).toBe("erased");
  expect((executed.json.verifiedAbsent as unknown[]).length).toBe(6);
  for (const root of rootsA) expect(await present(root)).toBe(false);
  // Other person, parents, native service key untouched.
  expect(await Promise.all(rootsB.map(snapshot))).toEqual(bBefore);
  for (const parent of parents) expect(await present(parent)).toBe(true);
  expect(await readFile(serviceKey, "utf8")).toBe(keyBefore);

  // Nothing was blocked: A's still-valid token starts a new, empty tenant with a new link.
  const again = await clientA.callTool({ name: "connect_account", arguments: {} });
  expect((again.structuredContent as Record<string, unknown>).approvalUrl).toEqual(expect.stringContaining("/connect?state="));
  expect(await present(join(rootsA[0]!, ".tinycloud/profiles/agent/session.json"))).toBe(false);
}, 240_000);

test("an erase request without the pinned operator's signature over this exact request does nothing", async () => {
  const w = await world();
  await connectEverywhere(w, SUBJECT_A, DID_A);
  const before = await snapshot(w.stateDir);
  const preview = await call(w, caseFor("preview"));
  expect(preview.status).toBe(200);
  const execute = { ...caseFor("execute"), planDigest: preview.json.planDigest };
  const json = { "content-type": "application/json" };
  const expectUnauthorized = (reply: Reply) => {
    expect(reply.status).toBe(401);
    expect(reply.json).toEqual({ error: "erase_unauthorized" });
  };

  // No credential, a native credential, an OAuth bearer: not accepted in place of the signature.
  expectUnauthorized(await post(w.port, json, JSON.stringify(execute)));
  expectUnauthorized(await post(w.port, { ...json, "x-tinycloud-service-credential": NATIVE_CREDENTIAL, authorization: "Bearer abc" }, JSON.stringify(execute)));
  // Signed by a key that is not the pinned one.
  expectUnauthorized(await call(w, execute, { key: w.otherKeyPath }));
  // Signed body differs from the body sent.
  expectUnauthorized(await call(w, execute, { sent: JSON.stringify({ ...execute, subjects: [SUBJECT_B] }) }));
  expectUnauthorized(await call(w, execute, { sent: `${JSON.stringify(execute)} ` }));
  // Signed for a different challenge than the one presented.
  const first = await challenge(w);
  const second = await challenge(w);
  const text = JSON.stringify(execute);
  const message = eraseSigningMessage({ origin: ORIGIN, mode: "execute", caseRef: "case-4420", challenge: first, bodySha256: createHash("sha256").update(text).digest("hex") });
  expectUnauthorized(await post(w.port, { ...json, "x-erase-challenge": second, "x-erase-signature": await sign(w, message) }, text));
  // A forged challenge, and a signature for another origin.
  expectUnauthorized(await call(w, execute, { challenge: `v1.${"9".repeat(13)}.${"a".repeat(32)}.${"b".repeat(64)}` }));
  const foreign = eraseSigningMessage({ origin: "https://other.test", mode: "execute", caseRef: "case-4420", challenge: first, bodySha256: createHash("sha256").update(text).digest("hex") });
  expectUnauthorized(await post(w.port, { ...json, "x-erase-challenge": first, "x-erase-signature": await sign(w, foreign) }, text));
  // A case reference that is a path.
  expectUnauthorized(await call(w, { ...execute, caseRef: "../x" }));

  // Browser-origin calls, other media and oversize bodies are refused.
  expect((await call(w, caseFor("preview"), { headers: { origin: "https://evil.test" } })).status).toBe(403);
  expect((await post(w.port, { "content-type": "text/plain" }, "x")).status).toBe(415);
  expect((await post(w.port, json, JSON.stringify({ mode: "preview", pad: "x".repeat(5000) }))).status).toBe(413);

  // A used challenge is refused the second time, with a valid signature over it.
  const nonce = await challenge(w);
  expect((await call(w, caseFor("preview"), { challenge: nonce })).status).toBe(200);
  expectUnauthorized(await call(w, caseFor("preview"), { challenge: nonce }));

  expect(await snapshot(w.stateDir)).toEqual(before);
}, 240_000);

test("the endpoint does not exist unless an operator key is pinned", async () => {
  const w = await world({ erase: false });
  const reply = await post(w.port, { "content-type": "application/json" }, '{"mode":"challenge"}');
  expect(reply.status).toBe(404);
});

test("execute with a plan that changed since the preview, or a preview's challenge, deletes nothing", async () => {
  const w = await world();
  await connectEverywhere(w, SUBJECT_A, DID_A);
  const roots = w.roots(SUBJECT_A, DID_A);
  const preview = await call(w, caseFor("preview"));
  // A file appears in a target after the preview.
  const pending = join(roots[2]!, ".tinycloud/profiles/agent/pending");
  await mkdir(pending, { recursive: true });
  await writeFile(join(pending, "late.json"), "{}");
  const before = await snapshot(w.stateDir);
  const stale = await call(w, caseFor("execute", { planDigest: preview.json.planDigest }));
  expect(stale.status).toBe(409);
  expect(stale.json).toEqual({ error: "erase_plan_stale" });
  expect(await snapshot(w.stateDir)).toEqual(before);
  // A digest from another case's preview is no digest at all.
  expect((await call(w, caseFor("execute", { planDigest: "0".repeat(64) }))).status).toBe(409);
  expect((await call(w, caseFor("execute"))).status).toBe(400);
  expect(await snapshot(w.stateDir)).toEqual(before);
}, 240_000);

test("a tenant path that is, or contains, a symlink is refused and nothing outside is touched", async () => {
  const w = await world();
  await connectEverywhere(w, SUBJECT_A, DID_A);
  const roots = w.roots(SUBJECT_A, DID_A);
  const outside = join(w.stateDir, "..", "outside");
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, "keep.txt"), "keep");
  const outsideBefore = await snapshot(outside);

  // A symlink inside the tenant.
  await symlink(outside, join(roots[1]!, "escape"));
  for (const mode of ["preview", "execute"]) {
    const reply = await call(w, caseFor(mode, mode === "execute" ? { planDigest: "0".repeat(64) } : {}));
    expect(reply.status).toBe(mode === "preview" ? 409 : 409);
    expect(reply.json.error).toMatch(/^erase_path_unsafe|erase_plan_stale$/);
  }
  await rm(join(roots[1]!, "escape"));

  // The tenant directory itself replaced by a symlink.
  await rm(roots[3]!, { recursive: true });
  await symlink(outside, roots[3]!);
  const preview = await call(w, caseFor("preview"));
  expect(preview.status).toBe(409);
  expect(preview.json).toEqual({ error: "erase_path_unsafe" });
  expect(await snapshot(outside)).toEqual(outsideBefore);
  expect(await present(roots[0]!)).toBe(true);
}, 240_000);

test("an absent person is reported absent; a target that cannot be removed is never reported erased", async () => {
  const w = await world();
  const absent = await call(w, caseFor("preview", { subjects: ["nobody"], ownerDids: [DID_A] }));
  expect(absent.status).toBe(200);
  expect((absent.json.totals as Record<string, number>).present).toBe(0);
  const done = await call(w, caseFor("execute", { subjects: ["nobody"], ownerDids: [DID_A], planDigest: absent.json.planDigest }));
  expect(done.status).toBe(200);
  expect(done.json.status).toBe("erased");

  await connectEverywhere(w, SUBJECT_A, DID_A);
  const roots = w.roots(SUBJECT_A, DID_A);
  const preview = await call(w, caseFor("preview"));
  const parent = join(w.stateDir, "grok", "tenants");
  await chmod(parent, 0o500);
  resources.push(() => chmod(parent, 0o700));
  const partial = await call(w, caseFor("execute", { planDigest: preview.json.planDigest }));
  expect(partial.status).toBe(500);
  expect(partial.json.status).toBe("partial");
  expect(partial.json.interrupted).toBe(true);
  expect(partial.json.remaining).toEqual([{ surface: "grok", kind: "oauth" }]);
  expect(await present(roots[3]!)).toBe(true);
  expect(await present(roots[0]!)).toBe(false);
  await chmod(parent, 0o700);
  // The fence is lifted after a partial result: the leftover can be previewed and erased.
  const retry = await call(w, caseFor("preview"));
  expect((retry.json.totals as Record<string, number>).present).toBe(1);
  expect((await call(w, caseFor("execute", { planDigest: retry.json.planDigest }))).json.status).toBe("erased");
}, 240_000);

test("a wallet case finds only tenants that record exactly that owner, and leaves conflicting ones", async () => {
  const w = await world();
  await connectEverywhere(w, SUBJECT_A, DID_A);
  await connectEverywhere(w, SUBJECT_B, DID_B);
  // One of A's tenants also records B: that binding conflicts and is never inferred.
  const grok = w.roots(SUBJECT_A, DID_A)[3]!;
  const pendingDir = join(grok, ".tinycloud/profiles/agent/pending");
  const [file] = await readdir(pendingDir);
  const pending = JSON.parse(await readFile(join(pendingDir, file!), "utf8")) as Record<string, unknown>;
  await writeFile(join(pendingDir, file!), JSON.stringify({ ...pending, ownerDids: [DID_A, DID_B] }));
  await seedNative(w, DID_A);

  const wallet = { mode: "preview", caseRef: "case-4420", identity: "wallet", subjects: [] as string[], ownerDids: [DID_A] };
  const preview = await call(w, wallet);
  expect(preview.status).toBe(200);
  const surfaces = (preview.json.targets as Array<Record<string, unknown>>).filter((t) => t.present).map((t) => t.surface);
  expect(surfaces).toEqual(["root", "chatgpt", "claude", "muse", "native"]);
  expect((preview.json.unresolved as Record<string, number>).ambiguous).toBe(1);
  expect(preview.text).toContain("cannot be attributed from a wallet");
  const done = await call(w, { ...wallet, mode: "execute", planDigest: preview.json.planDigest });
  // The conflicting tenant was left alone, so the case is not reported as satisfied.
  expect(done.json.status).toBe("targets_erased");
  expect(done.json.complete).toBe(false);
  expect(await present(grok)).toBe(true);
  for (const root of w.roots(SUBJECT_B, DID_B).slice(0, PATHS.length)) expect(await present(root)).toBe(true);
  // A wallet case may not carry subjects.
  expect((await call(w, { ...wallet, subjects: [SUBJECT_A] })).status).toBe(400);
}, 240_000);

test("an erase finds every connected MCP app of a person, and earlier and closed tenants, without knowing any of them", async () => {
  const w = await world();
  const tenants = join(w.stateDir, "claude", "tenants");
  const closed = join(w.stateDir, "claude", "closed-tenants");
  const suffix = `.${Date.now()}.0123abcd`;
  for (const [subject, did] of [[SUBJECT_A, DID_A], [SUBJECT_B, DID_B]] as const) {
    for (const clientId of ["claude-test", "https://client.example/metadata.json"]) {
      const client = await w.client(subject, [did], "/claude/mcp", clientId);
      await client.callTool({ name: "tinycloud_connect", arguments: {} });
    }
    // The layout before this one: one closed at start, and one that could not be moved.
    const [person, earlier] = w.store.tenantNamePrefixes(subject);
    const template = join(tenants, (await readdir(tenants)).find((name) => name.startsWith(person!))!);
    await mkdir(closed, { recursive: true });
    for (const root of [join(tenants, earlier!), join(closed, `${earlier}${suffix}`), join(closed, `${person}${"0".repeat(64)}${suffix}`)]) {
      await cp(template, root, { recursive: true });
      await rm(join(root, ".tinycloud/connection.json"));
    }
  }
  const kept = async (subject: string): Promise<string[]> => {
    const prefixes = w.store.tenantNamePrefixes(subject);
    return (await Promise.all([tenants, closed].map((directory) => readdir(directory)))).flat()
      .filter((name) => prefixes.some((prefix) => name.startsWith(prefix))).sort();
  };
  expect(await kept(SUBJECT_A)).toHaveLength(5);
  const other = await kept(SUBJECT_B);
  expect(other).toHaveLength(5);

  // A wallet case names no subject, and finds the same ones.
  const wallet = await call(w, { mode: "preview", caseRef: "case-4420", identity: "wallet", subjects: [], ownerDids: [DID_A] });
  expect((wallet.json.totals as Record<string, number>).present).toBe(5);
  const preview = await call(w, caseFor("preview"));
  expect((preview.json.totals as Record<string, number>).present).toBe(5);
  const done = await call(w, caseFor("execute", { planDigest: preview.json.planDigest }));
  expect(done.json.status).toBe("erased");
  expect(await kept(SUBJECT_A)).toEqual([]);
  expect(await kept(SUBJECT_B)).toEqual(other);
}, 240_000);

test("an approval collection that started before an erase cannot write after it", async () => {
  const w = await world({ hermetic: true });
  const hermetic = w.hermetic!;
  const did = hermetic.ownerDid.toLowerCase();
  const client = await w.client(SUBJECT_A, [did], "/mcp");
  const root = w.roots(SUBJECT_A, did)[0]!;
  const connect = await client.callTool({ name: "connect_account", arguments: {} });
  const redirect = await redirectOf(w, String((connect.structuredContent as Record<string, unknown>).approvalUrl));
  const { request } = await w.fake.requestFor(redirect);
  const body = await openKeyApprovalDelegation({ request, tenantStateRoot: root, privateKey: hermetic.ownerPrivateKey });
  await activateOnNode(hermetic.host, body);

  // Hold OpenKey's result replies; the approval is stored only once they are released.
  const gate = hold((url) => url.origin === OPENKEY_API_ORIGIN && url.pathname.endsWith("/result"));
  resources.push(async () => gate.restore());
  const { id } = await w.fake.approve(redirect, body);
  await until(() => gate.held > 0, "a collection in flight");
  const preview = await call(w, caseFor("preview", { subjects: [SUBJECT_A], ownerDids: [did] }));
  const done = await call(w, caseFor("execute", { subjects: [SUBJECT_A], ownerDids: [did], planDigest: preview.json.planDigest }));
  expect(done.json.status).toBe("erased");
  expect(await present(root)).toBe(false);
  const mark = w.fake.diagnostics.length;

  gate.release();
  await until(() => w.fake.diagnostics.slice(mark).some((line) => line.includes("approval collection failed")), "the old collection to be refused");
  expect(w.fake.acknowledged(id)).toBe(false);
  await sleep(300);
  expect(await present(root)).toBe(false);
  expect(await readdir(join(w.stateDir, "tenants"))).toEqual([]);
}, 240_000);

test("a request in flight finishes before the erase deletes, and one that arrives during it is refused", async () => {
  const w = await world({ hermetic: true });
  const hermetic = w.hermetic!;
  const did = hermetic.ownerDid.toLowerCase();
  await connectEverywhere(w, SUBJECT_A, did);
  const roots = w.roots(SUBJECT_A, did);
  const client = await w.client(SUBJECT_A, [did], "/mcp");
  await approveBootstrap(w, SUBJECT_A, did);
  // Held inside the request, after it started: the request stays in flight.
  const gate = holdCalls(RemoteTenantStore.prototype, "decorateAuthorityResult");
  resources.push(async () => gate.restore());
  const inFlight = client.callTool({ name: "get_kv", arguments: { space: "applications", key: "x", representation: "json" } })
    .catch(() => undefined);
  await until(() => gate.held > 0, "the request to be in flight");
  const preview = await call(w, caseFor("preview", { ownerDids: [did] }));
  let settled = false;
  const erase = call(w, caseFor("execute", { ownerDids: [did], planDigest: preview.json.planDigest })).then((reply) => {
    settled = true;
    return reply;
  });
  await sleep(500);
  expect(settled).toBe(false);
  // A request for the same person that arrives while the erase holds the fence is refused.
  await expect(w.client(SUBJECT_A, [did], "/mcp")).rejects.toThrow();
  expect(await present(roots[0]!)).toBe(true);
  gate.release();
  await inFlight;
  // The request finished first, and what it wrote changed the plan: nothing was deleted on a stale plan.
  const stale = await erase;
  expect(stale.status).toBe(409);
  expect(stale.json).toEqual({ error: "erase_plan_stale" });
  expect(await present(roots[0]!)).toBe(true);
  const again = await call(w, caseFor("preview", { ownerDids: [did] }));
  const done = await call(w, caseFor("execute", { ownerDids: [did], planDigest: again.json.planDigest }));
  expect(done.json.status).toBe("erased");
  for (const root of roots) expect(await present(root)).toBe(false);
  // The fence is lifted: the person's still-valid token starts a fresh tenant.
  await w.client(SUBJECT_A, [did], "/mcp");
}, 240_000);

test("a native grant being admitted when the erase runs does not write after it", async () => {
  const w = await world({ hermetic: true });
  const hermetic = w.hermetic!;
  const did = hermetic.ownerDid.toLowerCase();
  const identity = await w.store.nativeServiceIdentity();
  const delegation = await hermetic.mintDelegationForAudienceWithPermissions(identity.serviceDid, [
    { service: "tinycloud.sql", space: hermetic.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors", actions: ["tinycloud.sql/read"] },
    { service: "tinycloud.kv", space: hermetic.applicationsSpaceId, path: "xyz.tinycloud.tinychat/connectors/", actions: ["tinycloud.kv/get", "tinycloud.kv/list"] },
  ], { expiry: "2h" });
  const nativeRoot = w.store.nativeTenantStateRoot(did);
  // Held while the delegation is verified against the node, before the grant's owner lock.
  const gate = holdCalls(TinyCloudNode.prototype, "restoreSession");
  resources.push(async () => gate.restore());
  const admission = w.app.fetch(new Request(`${ORIGIN}/native/grant`, {
    method: "POST",
    headers: { host: "mcp.test", "content-type": "application/json", "x-tinycloud-service-credential": NATIVE_CREDENTIAL },
    body: JSON.stringify({ delegation: serializeDelegation({ ...delegation, host: hermetic.host }) }),
  }));
  await until(() => gate.held > 0, "the admission to reach the node");

  const wallet = { mode: "preview", caseRef: "case-4420", identity: "wallet", subjects: [] as string[], ownerDids: [did] };
  const preview = await call(w, wallet);
  expect(preview.status).toBe(200);
  const done = await call(w, { ...wallet, mode: "execute", planDigest: preview.json.planDigest });
  expect(done.json.status).toBe("erased");
  gate.release();
  const response = await admission;
  expect(response.status).not.toBe(201);
  await sleep(300);
  expect(await present(nativeRoot)).toBe(false);
}, 240_000);

async function redirectOf(w: World, approvalUrl: string): Promise<URL> {
  const response = await w.app.fetch(new Request(approvalUrl, { redirect: "manual", headers: { host: "mcp.test" } }));
  expect(response.status).toBe(302);
  return new URL(response.headers.get("location")!);
}

/** Approve a person's bootstrap on /mcp with the loopback node's owner key; returns the tenant root. */
async function approveBootstrap(w: World, subject: string, did: string): Promise<string> {
  const root = w.roots(subject, did)[0]!;
  const client = await w.client(subject, [did], "/mcp");
  const connect = await client.callTool({ name: "connect_account", arguments: {} });
  const redirect = await redirectOf(w, String((connect.structuredContent as Record<string, unknown>).approvalUrl));
  const { request } = await w.fake.requestFor(redirect);
  const body = await openKeyApprovalDelegation({ request, tenantStateRoot: root, privateKey: w.hermetic!.ownerPrivateKey });
  await activateOnNode(w.hermetic!.host, body);
  const { id } = await w.fake.approve(redirect, body);
  expect(await w.fake.delivery(id)).toEqual({ status: "stored" });
  return root;
}

/** Hold calls to `object[method]` until `release`; the original then runs. */
function holdCalls<T extends object>(object: T, method: keyof T & string): { held: number; release(): void; restore(): void } {
  const original = object[method] as (...args: unknown[]) => Promise<unknown>;
  let open!: () => void;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  const state = { held: 0, release: () => open(), restore: () => { (object as Record<string, unknown>)[method] = original; } };
  (object as Record<string, unknown>)[method] = async function held(this: unknown, ...args: unknown[]) {
    state.held++;
    await gate;
    return original.apply(this, args);
  };
  return state;
}

async function activateOnNode(host: string, body: Record<string, unknown>): Promise<void> {
  const header = body.delegationHeader as { Authorization?: string } | undefined;
  const response = await fetch(`${host}/delegate`, { method: "POST", headers: { Authorization: String(header?.Authorization) } });
  expect(response.status).toBe(200);
}

/** Hold matching fetches until `release`; everything else passes. */
function hold(matches: (url: URL) => boolean): { held: number; release(): void; restore(): void } {
  const inner = globalThis.fetch;
  let open!: () => void;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  const state = { held: 0, release: () => open(), restore: () => { if (globalThis.fetch === wrapped) globalThis.fetch = inner; } };
  const wrapped = Object.assign(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (matches(url)) {
      state.held++;
      await gate;
    }
    return inner(input, init);
  }, inner);
  globalThis.fetch = wrapped;
  return state;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

test("a challenge issued by another instance is refused", async () => {
  const first = await world();
  const second = await world();
  await connectEverywhere(second, SUBJECT_A, DID_A);
  const issued = await challenge(first);
  // Same origin and state secret, different running instance: the challenge does not carry over.
  const reply = await call(second, caseFor("preview"), { challenge: issued });
  expect(reply.status).toBe(401);
  expect(reply.json).toEqual({ error: "erase_unauthorized" });
}, 240_000);

test("a tenant replaced by a same-named copy, or a same-named file rewritten, makes the preview stale", async () => {
  const w = await world();
  await connectEverywhere(w, SUBJECT_A, DID_A);
  const roots = w.roots(SUBJECT_A, DID_A);
  const snapshotBefore = await snapshot(w.stateDir);

  // Recreated: identical names and contents, new directory and files.
  const preview = await call(w, caseFor("preview"));
  const copy = `${roots[1]!}.copy`;
  await cp(roots[1]!, copy, { recursive: true });
  await rm(roots[1]!, { recursive: true });
  await rename(copy, roots[1]!);
  const recreated = await call(w, caseFor("execute", { planDigest: preview.json.planDigest }));
  expect(recreated.status).toBe(409);
  expect(recreated.json).toEqual({ error: "erase_plan_stale" });
  for (const root of roots.slice(0, PATHS.length)) expect(await present(root)).toBe(true);
  expect((await snapshot(w.stateDir)).length).toBe(snapshotBefore.length);

  // Rewritten in place with the same bytes: same names, same sizes.
  const second = await call(w, caseFor("preview"));
  const profile = join(roots[2]!, ".tinycloud/profiles/agent/profile.json");
  await sleep(20); // so the file's change time moves on filesystems with coarse clocks
  await writeFile(profile, await readFile(profile));
  const rewritten = await call(w, caseFor("execute", { planDigest: second.json.planDigest }));
  expect(rewritten.status).toBe(409);
  for (const root of roots.slice(0, PATHS.length)) expect(await present(root)).toBe(true);

  // A fresh preview of the new state executes.
  const third = await call(w, caseFor("preview"));
  expect((await call(w, caseFor("execute", { planDigest: third.json.planDigest }))).json.status).toBe("erased");
}, 240_000);

test("signed subjects without any verified owner DID are refused on both routes and erase nothing", async () => {
  const w = await world();
  await connectEverywhere(w, SUBJECT_A, DID_A);
  const roots = w.roots(SUBJECT_A, DID_A);
  const before = await snapshot(w.stateDir);
  for (const mode of ["preview", "execute"]) {
    for (const identity of ["openkey", "wallet"]) {
      const reply = await call(w, caseFor(mode, {
        identity, ownerDids: [], subjects: identity === "openkey" ? [SUBJECT_A] : [],
        ...(mode === "execute" ? { planDigest: "0".repeat(64) } : {}),
      }));
      expect(reply.status).toBe(400);
      expect(reply.json).toEqual({ error: "erase_request_invalid" });
    }
  }
  expect(await snapshot(w.stateDir)).toEqual(before);
  for (const root of roots.slice(0, 5)) expect(await present(root)).toBe(true);
}, 120_000);

test("an approval collection still running after its request ended does not block a later erase", async () => {
  const w = await world({ hermetic: true });
  const hermetic = w.hermetic!;
  const did = hermetic.ownerDid.toLowerCase();
  const client = await w.client(SUBJECT_A, [did], "/mcp");
  const root = w.roots(SUBJECT_A, did)[0]!;
  const connect = await client.callTool({ name: "connect_account", arguments: {} });
  const redirect = await redirectOf(w, String((connect.structuredContent as Record<string, unknown>).approvalUrl));
  const { request } = await w.fake.requestFor(redirect);
  const body = await openKeyApprovalDelegation({ request, tenantStateRoot: root, privateKey: hermetic.ownerPrivateKey });
  await activateOnNode(hermetic.host, body);

  const gate = hold((url) => url.origin === OPENKEY_API_ORIGIN && url.pathname.endsWith("/result"));
  resources.push(async () => gate.restore());
  const { id } = await w.fake.approve(redirect, body);
  await until(() => gate.held > 0, "a collection in flight");
  // This request gives up waiting for the collection after its budget and returns; the collection goes on.
  await client.callTool({ name: "connect_account", arguments: {} });
  gate.release();
  const session = join(root, ".tinycloud/profiles/agent/session.json");
  await until(() => w.fake.acknowledged(id), "the old collection to finish");
  await sleep(300);
  expect(await present(session)).toBe(true);

  const preview = await call(w, caseFor("preview", { ownerDids: [did] }));
  const done = await call(w, caseFor("execute", { ownerDids: [did], planDigest: preview.json.planDigest }));
  expect(done.status).toBe(200);
  expect(done.json.status).toBe("erased");
  expect(await present(root)).toBe(false);
}, 240_000);
