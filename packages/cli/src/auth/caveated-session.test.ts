import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createCipheriv, createHmac, randomBytes, type JsonWebKey } from "node:crypto";
import { Command } from "commander";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeWasmBindings, PrivateKeySigner, type PermissionEntry } from "@tinycloud/node-sdk";
import { withRecapCaveat } from "./test-support/recap-caveat.js";

// Sessions saved by scoped login must keep serving the CLI. Restore
// re-verifies the signed SIWE, so the WASM verifier's caveat encoding (Maps,
// `undefined` for JSON null) has to survive node-sdk's restore.

const home = await mkdtemp(join(tmpdir(), "tc-caveated-session-"));
process.env.TC_HOME = home;
const { ProfileManager } = await import("../config/profiles.js");
const { refreshOpenKeySession } = await import("../commands/auth.js");
const { ensureAuthenticated } = await import("../lib/sdk.js");
const { createShareAuthorityAdapters } = await import("../share/adapters.js");
const { sharePublishingPermissions } = await import("../share/publishing-manifest.js");
const { registerAuthCommand } = await import("../commands/auth.js");
const { keyToDID } = await import("./local-key.js");
const { readAdditionalDelegations } = await import("@tinycloud/operations/state");
const { DEFAULT_OPENKEY_DEVICE_API_HOST, DEFAULT_SHARE_ORIGIN } = await import("../config/constants.js");

const host = "https://node.example.test";
const shareOrigin = "https://share.example.test";
const wasm = new NodeWasmBindings();
const signer = new PrivateKeySigner("4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f");
const address = await signer.getAddress();
const spaceId = wasm.makeSpaceId(address, 1, "default");
const manager = wasm.createSessionManager();
const key = JSON.parse(manager.jwk("default")!);
const did = manager.getDID("default");
const nodeDid = wasm.createSessionManager().getDID("default").split("#")[0]!;
const requested = sharePublishingPermissions();
const originalFetch = globalThis.fetch;

/**
 * An owner-signed session over the share-publishing manifest; `caveat`, when
 * given, is signed onto every action, or only onto resources ending with
 * `resourceSuffix`.
 */
async function signedProof(caveat?: Record<string, unknown>, resourceSuffix?: string) {
  const abilities: Record<string, Record<string, string[]>> = {};
  for (const permission of requested) {
    (abilities[permission.service.slice("tinycloud.".length)] ??= {})[permission.path] = permission.actions;
  }
  const prepared = wasm.prepareSession({
    abilities, address, chainId: 1, domain: "cli.example.test", spaceId, jwk: key,
    issuedAt: new Date(Date.now() - 60_000).toISOString(),
    expirationTime: new Date(Date.now() + 3600_000).toISOString(),
  });
  if (caveat) prepared.siwe = withRecapCaveat(prepared.siwe, caveat, resourceSuffix);
  const signature = await signer.signMessage(prepared.siwe);
  return { ...wasm.completeSessionSetup({ ...prepared, signature }), jwk: { kty: key.kty, crv: key.crv, x: key.x }, verificationMethod: did, address, chainId: 1, spaceId, siwe: prepared.siwe, signature };
}

async function login(caveat?: Record<string, unknown>, resourceSuffix?: string): Promise<void> {
  const proof = await signedProof(caveat, resourceSuffix);
  await refreshOpenKeySession("publisher", host, { permissions: requested, openKeyAcquisition: async () => proof });
}

/** A TinyCloud node and Share service double: KV and sharing calls succeed. */
function nodeAndShareDouble(requests?: string[]): typeof globalThis.fetch {
  return Object.assign(async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    requests?.push(url.pathname);
    if (/^\/v[12]\/locations\//.test(url.pathname)) return Response.json({ error: "location record not found" }, { status: 404 });
    if (url.pathname === "/.well-known/tinycloud-share/config.json") {
      return Response.json({ version: "tinycloud.share/config-v2", shareOrigin, registryOrigin: shareOrigin, credentialsOrigin: shareOrigin });
    }
    if (url.pathname === "/info") return Response.json({ nodeId: nodeDid });
    if (url.pathname === "/.well-known/tinycloud/node-keys") return Response.json({ nodeDid });
    return Response.json({});
  }, { preconnect: () => undefined }) as typeof globalThis.fetch;
}

/** Publish a bearer share; `nodeRequests` records the paths the node SDK fetches (KV writes go to `/invoke`). */
async function publishBearer(nodeRequests: string[] = []) {
  globalThis.fetch = nodeAndShareDouble(nodeRequests);
  const { targetAdapter } = createShareAuthorityAdapters({ origin: shareOrigin, nodeOrigin: host, profileName: async () => "publisher", fetchFn: nodeAndShareDouble() });
  return targetAdapter.publish({
    source: new TextEncoder().encode("hello"), filename: "hello.txt", mediaType: "text/plain",
    target: { kind: "bearer" }, expiresAt: new Date(Date.now() + 600_000), origin: shareOrigin,
  });
}

function caveatsOf(entries: readonly { caveats?: unknown }[]): string[] {
  return [...new Set(entries.map((entry) => JSON.stringify(entry.caveats ?? [])))];
}

beforeEach(async () => {
  await ProfileManager.ensureConfigDir();
  await ProfileManager.setKey("publisher", key);
  await ProfileManager.setProfile("publisher", { name: "publisher", host, tinycloudRegistryUrl: host, did, sessionDid: did, chainId: 1, spaceName: "default", createdAt: new Date().toISOString() });
  await ProfileManager.clearSession("publisher");
  globalThis.fetch = nodeAndShareDouble();
});
afterEach(() => { globalThis.fetch = originalFetch; });
afterAll(async () => { await rm(home, { recursive: true, force: true }); });

describe("a scoped session with signed caveats", () => {
  test("restores with its caveats and reads KV; Share refuses to sub-delegate caveated authority", async () => {
    await login({ tenant: "alpha" });
    const saved = await ProfileManager.getSession("publisher") as { permissions: PermissionEntry[] };
    expect(caveatsOf(saved.permissions)).toEqual([JSON.stringify([{ tenant: "alpha" }])]);

    const node = await ensureAuthenticated(await ProfileManager.resolveContext({ profile: "publisher" }));
    expect(caveatsOf(node.getVerifiedSessionCapabilities())).toEqual([JSON.stringify([{ tenant: "alpha" }])]);
    const read = await node.kv.get("xyz.tinycloud.share/shares/existing");
    expect(read.ok).toBe(true);

    // A caveated session cannot mint the link's child delegation; the
    // adapter refuses before the KV upload.
    const nodeRequests: string[] = [];
    await expect(publishBearer(nodeRequests)).rejects.toMatchObject({ failure: { kind: "caveated-session", profileName: "publisher" } });
    expect(nodeRequests).not.toContain("/invoke");
  });

  test("a caveat only on the bearer share prefix refuses before uploading", async () => {
    await login({ tenant: "alpha" }, "/kv/xyz.tinycloud.share/shares/");
    const nodeRequests: string[] = [];
    await expect(publishBearer(nodeRequests)).rejects.toMatchObject({ failure: { kind: "caveated-session" } });
    expect(nodeRequests).not.toContain("/invoke");
  });

  test("a caveat only on authority the bearer link does not use still publishes", async () => {
    for (const suffix of [":default/capabilities", "/kv/shares/"]) {
      await ProfileManager.clearSession("publisher");
      await login({ tenant: "alpha" }, suffix);
      const published = await publishBearer();
      expect(published).toMatchObject({ protocol: "tinycloud-share", metadata: { target: { kind: "bearer", spaceId } } });
    }
  });

  test("an unrestricted OpenKey session restored without a signer publishes a bearer share", async () => {
    await login();
    const nodeRequests: string[] = [];
    const published = await publishBearer(nodeRequests);
    expect(published).toMatchObject({ protocol: "tinycloud-share", metadata: { target: { kind: "bearer", spaceId } } });
    // The recorder sees the upload, so the refusals above prove none happened.
    expect(nodeRequests).toContain("/invoke");
  });

  test("a signed JSON null inside a caveat logs in, persists, restores and renews", async () => {
    const caveat = { nested: { value: null } };
    await login(caveat);
    const saved = await ProfileManager.getSession("publisher") as { permissions: PermissionEntry[] };
    expect(caveatsOf(saved.permissions)).toEqual([JSON.stringify([caveat])]);

    const node = await ensureAuthenticated(await ProfileManager.resolveContext({ profile: "publisher" }));
    expect(caveatsOf(node.getVerifiedSessionCapabilities())).toEqual([JSON.stringify([caveat])]);
    expect((await node.kv.get("xyz.tinycloud.share/shares/existing")).ok).toBe(true);

    // Same signed restriction: a renewal, not a narrowing.
    await login(caveat);
    expect(caveatsOf((await ProfileManager.getSession("publisher") as { permissions: PermissionEntry[] }).permissions)).toEqual([JSON.stringify([caveat])]);
  });
});

/** OpenKey's relay encryption (WebCrypto ECDH, HKDF-style key, AES-256-GCM). */
async function encryptRelay(relayPublicJwk: JsonWebKey, transactionId: string, value: unknown) {
  const p256 = { name: "ECDH", namedCurve: "P-256" } as const;
  const ephemeral = await crypto.subtle.generateKey(p256, true, ["deriveBits"]);
  const relayKey = await crypto.subtle.importKey("jwk", relayPublicJwk, p256, false, []);
  const sharedSecret = Buffer.from(await crypto.subtle.deriveBits({ name: "ECDH", public: relayKey }, ephemeral.privateKey, 256));
  const extracted = createHmac("sha256", Buffer.from(transactionId)).update(sharedSecret).digest();
  const key = createHmac("sha256", extracted).update(Buffer.from("openkey-device-relay-v1")).update(Buffer.from([1])).digest();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(transactionId));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()]);
  return { version: 1, algorithm: "ECDH-P256-A256GCM", ephemeralPublicJwk: await crypto.subtle.exportKey("jwk", ephemeral.publicKey), nonce: nonce.toString("base64url"), ciphertext: ciphertext.toString("base64url") };
}

describe("auth request --grant --device", () => {
  test("keeps a signed caveat on the granted resources, the stored delegation and the runtime grant", async () => {
    await login();
    const caveat = { tenant: "acme" };
    const notes: PermissionEntry = { service: "tinycloud.kv", space: spaceId, path: "notes/", actions: ["tinycloud.kv/get"] };
    const sessionDid = keyToDID(key);
    const transactionId = randomBytes(18).toString("base64url");
    const site = new URL(DEFAULT_OPENKEY_DEVICE_API_HOST);
    site.hostname = site.hostname.replace(/^api\./, "");
    let start: { relayPublicJwk: JsonWebKey; publicJwk: object } | undefined;
    const node = nodeAndShareDouble();
    globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.origin !== DEFAULT_OPENKEY_DEVICE_API_HOST) return node(input, init);
      if (url.pathname === "/api/device-authorizations") {
        start = JSON.parse(String(init?.body));
        return Response.json({ transactionId, userCode: "ABCD-EFGH", verificationUri: `${site.origin}/device`, verificationUriComplete: `${site.origin}/device?user_code=ABCD-EFGH`, expiresIn: 600, interval: 1 }, { status: 201 });
      }
      // The owner approves `notes/` with a signed tenant caveat.
      const expiresAt = new Date(Math.floor(Date.now() / 1000) * 1000 + 3600_000).toISOString();
      const prepared = wasm.prepareSession({
        abilities: { kv: { "notes/": ["tinycloud.kv/get"] } }, address, chainId: 1, domain: "openkey.so", spaceId, jwk: key,
        issuedAt: new Date(Date.now() - 60_000).toISOString(), expirationTime: expiresAt,
      });
      prepared.siwe = withRecapCaveat(prepared.siwe, caveat);
      const signature = await signer.signMessage(prepared.siwe);
      const delegation = { ...wasm.completeSessionSetup({ ...prepared, signature }), jwk: start!.publicJwk, verificationMethod: sessionDid, address, chainId: 1, spaceId, siwe: prepared.siwe, signature, expiresAt, permissions: [notes], hostActivated: true };
      return Response.json({
        status: "approved",
        relay: await encryptRelay(start!.relayPublicJwk, transactionId, delegation),
        binding: { transactionId, sessionDid, nodeOrigin: host, shareOrigin: DEFAULT_SHARE_ORIGIN, permissions: [notes], delegationExpiresAt: expiresAt },
      });
    }, { preconnect: () => undefined }) as typeof globalThis.fetch;

    const outputs: string[] = [];
    const stdout = spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => { outputs.push(String(chunk)); return true; });
    const exit = spyOn(process, "exit").mockImplementation((code?: number) => { throw new Error(`exit ${code}`); });
    const errors: string[] = [];
    const stderr = spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => { errors.push(String(chunk)); return true; });
    process.env.TC_PROFILE = "publisher";
    try {
      const program = new Command();
      registerAuthCommand(program);
      await program.parseAsync(["node", "tc", "auth", "request", "--grant", "--device", "--cap", "tinycloud.kv:default:notes/:get"], { from: "node" });
    } finally {
      delete process.env.TC_PROFILE;
      stdout.mockRestore();
      exit.mockRestore();
      stderr.mockRestore();
    }

    const result = JSON.parse(outputs.join("")) as { added: PermissionEntry[] };
    expect(result.added).toEqual([expect.objectContaining({ path: "notes/", actions: ["tinycloud.kv/get"], caveats: [caveat] })]);
    // TC-3328: the device prompt names the wallet this profile belongs to, once.
    const prompt = errors.join("");
    expect(prompt.split(`  This link is for the OpenKey account that holds wallet ${address} (profile "publisher").`).length).toBe(2);
    expect(prompt).toContain("init --name <new-profile> --key-only");
    const stored = await readAdditionalDelegations<{ delegation: { resources: { path: string; caveats?: unknown }[] } }>("publisher");
    expect(stored.at(-1)!.delegation.resources).toEqual([expect.objectContaining({ path: "notes/", caveats: [caveat] })]);
    // A later command replays the stored grant: still restricted to the tenant.
    const replayed = await ensureAuthenticated(await ProfileManager.resolveContext({ profile: "publisher" }));
    expect(replayed.getEffectiveRuntimePermissionEntries()).toEqual([expect.objectContaining({ path: "notes/", caveats: [caveat] })]);
  }, 20_000);
});
