import { mkdtempSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { secretReadPermissions } from "@tinycloud/sdk-services";
import { deserializeDelegation, serializeDelegation } from "./delegation";
import { NodeWasmBindings } from "./NodeWasmBindings";
import "./nodeDefaults";
import "./replication/node-loader";
import { TinyCloudNode } from "./TinyCloudNode";
import { startLocalNode, type LocalNode } from "./test-support/local-node";
import { startUnregisteredLocationRegistry, type UnregisteredLocationRegistry } from "./test-support/unregistered-location-registry";

// Never touch a real home: point HOME and tool homes at a throwaway dir first.
const testHome = mkdtempSync("/var/tmp/binding-compat.");
if (!testHome.startsWith("/var/tmp/binding-compat.")) throw new Error("test home guard failed");
for (const name of ["HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME", "COURIER_HOME", "TC_HOME"]) {
  process.env[name] = testHome;
}
afterAll(() => rmSync(testHome, { recursive: true, force: true }));

const nodeBinary = process.env.TC_REPLICATION_E2E_NODE_BIN;

// A secret written by today's writer (a named key, an `aad` stored beside the ciphertext, no `aadAuth`)
// must stay readable on its own key under `namedKeyOnly`, and report that its context was never authenticated.
describe.skipIf(!nodeBinary)("a secret written by today's writer reads as legacy_unverified on a real node", () => {
  let node: LocalNode | undefined;
  let registry: UnregisteredLocationRegistry;
  let owner: TinyCloudNode;
  let host: string;
  let secretsSpace: string;
  let networkId: string;

  beforeAll(async () => {
    registry = startUnregisteredLocationRegistry();
    node = await startLocalNode(nodeBinary!, "/var/tmp/binding-compat-node-");
    host = node.host;

    const privateKey = randomBytes(32).toString("hex");
    const { PrivateKeySigner } = await import("./signers/PrivateKeySigner");
    const { composeManifestRequest } = await import("@tinycloud/sdk-core");
    const ownerNetwork = `urn:tinycloud:encryption:did:pkh:eip155:1:${await new PrivateKeySigner(privateKey).getAddress()}:default`;
    const capabilityRequest = composeManifestRequest([{
      app_id: "binding-compat.test", name: "Binding compat e2e", prefix: "", space: "default", defaults: "all",
      permissions: [
        { service: "tinycloud.kv", space: "secrets", path: "vault/secrets/", actions: ["get", "put", "del", "list", "metadata"] },
      ],
    }]);
    capabilityRequest.resources.push(
      { service: "tinycloud.encryption", space: "encryption", path: ownerNetwork, actions: ["tinycloud.encryption/decrypt"], skipPrefix: true },
      { service: "tinycloud.encryption", space: "encryption", path: `${ownerNetwork}/secrets/`, actions: ["tinycloud.encryption/decrypt", "tinycloud.encryption/key.create"], skipPrefix: true },
    );
    owner = new TinyCloudNode({
      host,
      tinycloudRegistryUrl: registry.url.origin,
      privateKey,
      wasmBindings: new NodeWasmBindings(),
      domain: "binding-compat.test",
      autoCreateSpace: true,
      capabilityRequest,
    });
    await owner.signIn();
    await owner.waitForAccountRegistrySync();
    secretsSpace = await owner.ensureOwnedSpaceHosted("secrets");
    networkId = (await owner.ensureEncryptionNetwork()).networkId;
    const put = await owner.secretsForSpace(secretsSpace).put("API_KEY", "synthetic-value", { namedKey: true });
    expect(put.ok, JSON.stringify(put.ok ? undefined : put.error)).toBe(true);
  }, 120_000);

  afterAll(async () => {
    await node?.stop();
    registry?.stop(true);
  });

  const legacy = { status: "legacy_unverified", value: "synthetic-value", reason: "aad_unbound", keyBound: true };

  test("the owner reads it, and readSecret is unchanged", async () => {
    expect(await owner.readSecretWithBinding({ space: secretsSpace, name: "API_KEY" })).toEqual(legacy);
    expect(await owner.readSecret({ space: secretsSpace, name: "API_KEY" })).toEqual({ status: "ok", value: "synthetic-value" });
  });

  test("a delegated session-only child, which can open only that key (namedKeyOnly), reads it as legacy_unverified", async () => {
    const recipient = new TinyCloudNode({
      host,
      tinycloudRegistryUrl: registry.url.origin,
      wasmBindings: new NodeWasmBindings(),
      autoBootstrapAccount: false,
    });
    const issued = await owner.delegateTo(
      recipient.did.split("#")[0]!,
      [
        { service: "tinycloud.kv", space: secretsSpace, path: "vault/secrets/", actions: ["get"] },
        secretReadPermissions(networkId, "API_KEY")[1],
      ],
      { expiry: "1h", disableSubDelegation: true },
    );
    const access = await recipient.useDelegation(deserializeDelegation(serializeDelegation(issued.delegation)));

    // The writer is unchanged: the stored record names its key and carries an `aad`, with no `aadAuth` marker.
    const record = await access.kv.get<unknown>("vault/secrets/API_KEY");
    if (!record.ok) throw new Error(JSON.stringify(record.error));
    const raw = record.data.data;
    const stored = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
    expect({ v: stored.v, keyPath: stored.keyPath, aad: typeof stored.aad, aadAuth: stored.aadAuth }).toEqual({
      v: 2,
      keyPath: "secrets/api_key",
      aad: "string",
      aadAuth: undefined,
    });

    expect(await access.readSecretWithBinding({ name: "API_KEY" })).toEqual(legacy);
    expect(await access.readSecret({ name: "API_KEY" })).toEqual({ status: "ok", value: "synthetic-value" });
  }, 120_000);
});
