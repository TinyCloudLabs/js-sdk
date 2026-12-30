import "./support/browserGlobalsShim";
import { expect, test } from "bun:test";
import { extractRecapAttenuations } from "@tinycloud/sdk-core";
import { privateKeyToAccount } from "viem/accounts";
import { MemorySessionStorage } from "../../node-sdk/src/storage/MemorySessionStorage";
import { createHermeticEncryptedNode } from "../../node-sdk/src/test-support/hermetic-encrypted-node";
import { signedLocationRecordForTest, signedRegistryResponseForTest } from "../../node-sdk/src/test-support/restored-policy-node";
import type { TinyCloudWeb as Web } from "../src/modules/tcw";

const { TinyCloudWeb } = require("../dist/index.cjs") as { TinyCloudWeb: typeof Web };
const secret = "HERMETIC_DELEGATION_CANARY";
const value = "legacy secret fixture";

const cases = ["get", "put", "named", "legacy", "unsupported", "unsupported-root", "upgrade", "unknown"] as const;

test.each(cases)("secret %s uses only the signed manifest permissions", async (action) => {
  const kvOnly = action === "upgrade" || action === "unknown";
  const namedRead = action === "named" || action === "legacy" || kvOnly;
  const unsupported = action === "unsupported" || action === "unsupported-root";
  const fixture = await createHermeticEncryptedNode({
    secretPayloadValue: value, secretSealedToKey: action === "named" || kvOnly, namedKeysSupported: namedRead,
  });
  fixture.provisionSecret();
  if (action === "put") fixture.provisionKvSpace(fixture.ownerRestorableSession.spaceId);
  const account = privateKeyToAccount(`0x${fixture.ownerPrivateKey.replace(/^0x/, "")}`);
  const { nodeId: nodeDid } = await fetch(`${fixture.host}/info`).then((response) => response.json() as Promise<{ nodeId: string }>);
  const record = await signedLocationRecordForTest({
    host: fixture.host, ownerDid: fixture.ownerDid, ownerPrivateKey: fixture.ownerPrivateKey, nodeDid,
    spaces: [fixture.ownerRestorableSession.spaceId], sequence: 1,
  });
  const registry = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request, server) {
    return signedRegistryResponseForTest(request, undefined, server.url.origin, record) ?? new Response(null, { status: 404 });
  } });
  let signatures = 0;
  let web: Web | undefined;
  const reader = { app_id: "xyz.tinycloud.reader", name: "Reader", defaults: false, secrets: { [secret]: true } };
  const root = { service: "tinycloud.encryption", path: "urn:tinycloud:encryption:{owner}:default", actions: ["decrypt"] };
  try {
    web = await TinyCloudWeb.create({
      provider: { async request({ method, params }: { method: string; params?: unknown[] }) {
        if (method === "eth_accounts" || method === "eth_requestAccounts") return [account.address];
        if (method === "eth_chainId") return "0x1";
        if (method === "personal_sign") {
          signatures++;
          const message = String(params?.[0]);
          return account.signMessage({ message: message.startsWith("0x") ? Buffer.from(message.slice(2), "hex").toString() : message });
        }
        throw new Error(`Unexpected wallet method ${method}`);
      } },
      manifest: kvOnly ? {
        app_id: reader.app_id, name: reader.name, defaults: false, space: "secrets",
        permissions: [{ service: "tinycloud.kv", path: `vault/secrets/${secret}`, actions: ["get"], skipPrefix: true }],
      } : namedRead || unsupported ? {
        ...reader, permissions: action === "unsupported-root" ? [root] : [],
      } : {
        manifest_version: 1, app_id: "xyz.tinycloud.owner-template-secret-test", name: "Owner-template secrets fixture",
        space: "secrets", defaults: false, permissions: [
          { service: "tinycloud.kv", path: `vault/secrets/${secret}`, actions: [action], skipPrefix: true },
          root,
        ],
      },
      tinycloudHosts: [fixture.host], tinycloudRegistryUrl: registry.url.origin,
      autoDiscoverLocalNode: false, sessionStorage: new MemorySessionStorage(), autoCreateSpace: false, autoBootstrapAccount: false,
      includeAccountRegistryPermissions: false, ui: false,
    });
    await web.signIn();
    expect(signatures).toBe(1);
    if (kvOnly) {
      // Start with a real KV-only signature, then require the manifest's named decrypt.
      expect(Object.keys(extractRecapAttenuations(web.session()!.siwe)).some(k => k.startsWith("urn:tinycloud:encryption:"))).toBe(false);
      web.setManifest(reader);
      if (action === "unknown") web["node"].namedKeysSupported = async () => undefined;
      await web.signIn();
      expect(signatures).toBe(2);
    }
    const signed = web.session()!;
    const recap = extractRecapAttenuations(signed.siwe);
    const network = `urn:tinycloud:encryption:${fixture.ownerDid}:default`;
    if (namedRead || unsupported) {
      for (let i = 0; i < 2; i++) {
        const restored = await web.signIn();
        expect(signatures).toBe(kvOnly ? 2 : 1);
        expect(web.sessionRestoreStatus).toBe("restored");
        expect(restored.siwe).toBe(signed.siwe);
      }
    }
    if (unsupported) {
      expect(Object.keys(recap).filter(k => k.startsWith("urn:tinycloud:encryption:")))
        .toEqual(action === "unsupported-root" ? [network] : []);
      if (action === "unsupported-root") expect(await web.secrets.get(secret)).toEqual({ ok: true, data: value });
      expect(signatures).toBe(1);
      return;
    }
    if (namedRead) {
      const key = `${network}/secrets/${secret.toLowerCase()}`;
      expect(Object.keys(recap).filter(k => k.startsWith("urn:tinycloud:encryption:"))).toEqual([key]);
      expect(Object.keys(recap[key]!)).toEqual(["tinycloud.encryption/decrypt"]);
      const before = fixture.nativeBearerStats().kvWrites;
      const result = await web.secrets.get(secret);
      if (action === "named" || kvOnly) expect(result).toEqual({ ok: true, data: value });
      else {
        expect(result).toMatchObject({ ok: false, error: { code: "LEGACY_ENVELOPE" } });
        expect(await web.secrets.getEntry(secret)).toMatchObject({ ok: false, error: { code: "LEGACY_ENVELOPE" } });
      }
      // Named decrypt goes through /invoke, never the network /decrypt endpoint.
      expect(fixture.decryptRequests()).toBe(0);
      expect(fixture.nativeBearerStats().kvWrites).toBe(before);
      expect(signatures).toBe(kvOnly ? 2 : 1);
      return;
    }
    expect(recap[network]?.["tinycloud.encryption/decrypt"]).toBeDefined();
    expect(Object.keys(recap).some((path) => path.startsWith(`${network}/`))).toBe(false);
    if (action === "get") {
      expect(await web.secrets.get(secret)).toEqual({ ok: true, data: value });
      expect(fixture.decryptRequests()).toBe(1);
    } else {
      const before = fixture.nativeBearerStats().kvWrites;
      expect(await web.secrets.put(secret, value)).toMatchObject({ ok: true });
      expect(fixture.nativeBearerStats().kvWrites).toBe(before + 1);
    }
    expect(signatures).toBe(1);
  } finally {
    registry.stop(true);
    web?.cleanup();
    fixture.stop();
  }
});
