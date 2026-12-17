import "./support/browserGlobalsShim";
import "../../operations/test-support/test-bootstrap.mjs";
import { expect, spyOn, test } from "bun:test";
import { signLocationRecordV2 } from "@tinycloud/sdk-core";
import { TinyCloudWeb } from "../src/modules/tcw";
import { NodeWasmBindings } from "../../node-sdk/src/NodeWasmBindings";
import { PrivateKeySigner } from "../../node-sdk/src/signers/PrivateKeySigner";
import { createHermeticEncryptedNode } from "../../node-sdk/src/test-support/hermetic-encrypted-node";

async function createRegisteredWebFixture() {
  const nodeA = await createHermeticEncryptedNode();
  const nodeB = await createHermeticEncryptedNode({ nodePrivateKey: new Uint8Array(32).fill(31) });
  const realFetch = globalThis.fetch;
  const key = "notes/registered-read-cache";
  const space = nodeA.ownerRestorableSession.spaceId;
  const wasm = new NodeWasmBindings();
  const manager = wasm.createSessionManager();
  const signer = new PrivateKeySigner(nodeA.ownerPrivateKey);
  const address = await signer.getAddress();
  const jwk = JSON.parse(manager.jwk("default")!);
  const prepared = wasm.prepareSession({
    address,
    chainId: 1,
    spaceId: space,
    jwk,
    domain: "registered-read.test",
    abilities: { kv: { [key]: ["tinycloud.kv/get", "tinycloud.kv/put"] } },
    issuedAt: new Date().toISOString(),
    expirationTime: new Date(Date.now() + 60_000).toISOString(),
  });
  const signature = await signer.signMessage(prepared.siwe);
  const session = wasm.completeSessionSetup({ ...prepared, signature });
  nodeA.allowInvocationProof(session.delegationCid);
  nodeB.allowInvocationProof(session.delegationCid);
  nodeA.configureKv(space, { [key]: { value: "from-a" } });
  nodeB.configureKv(space, { [key]: { value: "from-b" } });

  const infoA = await (await realFetch(`${nodeA.host}/info`)).json() as { nodeId: string };
  const infoB = await (await realFetch(`${nodeB.host}/info`)).json() as { nodeId: string };
  const makeRecord = async (seq: number, info: { nodeId: string }, host: string) =>
    JSON.stringify({
      record: await signLocationRecordV2({
        version: 2,
        subject: nodeA.ownerDid,
        sequence: seq,
        updated_at: new Date().toISOString(),
        nodes: [{ did: info.nodeId, url: host }],
        spaces: [{ space, nodes: [{ did: info.nodeId, mode: "read-write" }] }],
        encryptionNode: info.nodeId,
      }, { type: "did:pkh", signMessage: (m) => signer.signMessage(m) }),
    });

  const recordA = await makeRecord(1, infoA, nodeA.host);
  const recordB = await makeRecord(2, infoB, nodeB.host);
  let registryBody = recordA;
  let registryRequests = 0;
  let infoRequestsA = 0;
  let failNodeAWith: Response | undefined;
  let now = 1_000;
  const clock = spyOn(performance, "now").mockImplementation(() => now);

  globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === "registry.test") {
      registryRequests++;
      return new Response(registryBody);
    }
    if (url.origin === nodeA.host) {
      if (url.pathname === "/info") infoRequestsA++;
      if (url.pathname === "/invoke" && failNodeAWith) {
        return failNodeAWith.clone();
      }
    }
    if (url.origin !== nodeA.host && url.origin !== nodeB.host) {
      throw new Error(`Unexpected fetch to ${url.href}`);
    }
    return realFetch(input, init);
  }, { preconnect: realFetch.preconnect });

  const restoreOn = async (web: TinyCloudWeb) => {
    const internals = web as unknown as { _node: { restoreSession(value: unknown): Promise<void> } };
    await internals._node.restoreSession({
      ...session,
      address,
      chainId: 1,
      spaceId: space,
      jwk,
      siwe: prepared.siwe,
      signature,
      verificationMethod: manager.getDID("default"),
      tinycloudHosts: [nodeA.host],
    });
  };

  const web = await TinyCloudWeb.create({
    ui: false,
    autoBootstrapAccount: false,
    persistSession: false,
    tinycloudHosts: [nodeA.host],
    tinycloudRegistryUrl: "https://registry.test",
    autoDiscoverLocalNode: false,
  });
  await restoreOn(web);

  return {
    web,
    key,
    nodeA,
    nodeB,
    recordA,
    recordB,
    restoreOn,
    setRegistryBody: (body: string) => { registryBody = body; },
    setFailNodeAWith: (res?: Response) => { failNodeAWith = res; },
    registryRequests: () => registryRequests,
    infoRequestsA: () => infoRequestsA,
    advance: (ms: number) => { now += ms; },
    stop() {
      globalThis.fetch = realFetch;
      clock.mockRestore();
      nodeA.stop();
      nodeB.stop();
    },
  };
}

test("web-sdk caches registered dataRead verdicts for 30 s (non-sliding), keeps non-reads fresh, and isolates instances", async () => {
  const f = await createRegisteredWebFixture();
  try {
    // Concurrent reads coalesce into 1 registry lookup and 1 node identity verify.
    const batch = await Promise.all([f.web.kv.get(f.key), f.web.kv.get(f.key), f.web.kv.get(f.key)]);
    expect(batch.every((r) => r.ok)).toBe(true);
    expect(f.registryRequests()).toBe(1);
    expect(f.infoRequestsA()).toBe(1);

    // Non-sliding 30 s TTL: hits at +15 s and +29.999 s do not extend expiry; +30 s refreshes.
    f.advance(15_000);
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    f.advance(14_999);
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(1);
    f.advance(1);
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(2);

    // Non-dataRead (write) skips and drops cached registered verdict.
    expect((await f.web.kv.put(f.key, { value: "updated" })).ok).toBe(true);
    expect(f.registryRequests()).toBe(3);

    // Separate TinyCloudWeb instance has its own memory-only cache.
    const other = await TinyCloudWeb.create({
      ui: false,
      autoBootstrapAccount: false,
      tinycloudHosts: [f.nodeA.host],
      tinycloudRegistryUrl: "https://registry.test",
      autoDiscoverLocalNode: false,
    });
    await f.restoreOn(other);
    expect((await other.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(4);
  } finally {
    f.stop();
  }
});

test("web-sdk invalidates cached registered verdict and retries once on routed read failure", async () => {
  const f = await createRegisteredWebFixture();
  try {
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(1);

    // Migrate registry to nodeB and make nodeA refuse with 404 Space not found.
    f.setRegistryBody(f.recordB);
    f.setFailNodeAWith(new Response("Space not found", { status: 404 }));
    const migrated = await f.web.kv.get(f.key);
    expect(migrated.ok).toBe(true);
    if (migrated.ok) expect(migrated.data.data).toEqual({ value: "from-b" });
    expect(f.registryRequests()).toBe(2);
  } finally {
    f.stop();
  }
});

test("web-sdk clears both registryVerdictCache and nodeIdentities on setRuntimePermissionSigner and signOut", async () => {
  const f = await createRegisteredWebFixture();
  try {
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(1);
    expect(f.infoRequestsA()).toBe(1);

    // Changing runtime permission signer clears both caches.
    f.web.setRuntimePermissionSigner(async () => "0x00");
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(2);
    expect(f.infoRequestsA()).toBe(2);

    // Clearing runtime permission signer clears both caches.
    f.web.setRuntimePermissionSigner(undefined);
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(3);
    expect(f.infoRequestsA()).toBe(3);

    // Sign-out clears both caches.
    await f.web.signOut();
    await f.restoreOn(f.web);
    const infoBeforeRead = f.infoRequestsA();
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(4);
    expect(f.infoRequestsA()).toBe(infoBeforeRead + 1);
  } finally {
    f.stop();
  }
});

test("web-sdk preserves cached verdict on routine 404 Key not found and clears caches on connectWallet", async () => {
  const f = await createRegisteredWebFixture();
  try {
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect([f.registryRequests(), f.infoRequestsA()]).toEqual([1, 1]);

    // Routine missing-key 404 keeps the cached 30 s verdict and does not trigger a fresh registry lookup.
    f.setFailNodeAWith(new Response("Key not found: notes/registered-read-cache", { status: 404 }));
    const missing = await f.web.kv.get(f.key);
    expect(missing.ok).toBe(false);
    expect(f.registryRequests()).toBe(1);

    // Restoring 200 still hits the cached verdict.
    f.setFailNodeAWith(undefined);
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(1);

    // connectWallet clears both registryVerdictCache and nodeIdentities.
    f.web.connectWallet({ request: async () => "0x1" });
    expect((await f.web.kv.get(f.key)).ok).toBe(true);
    expect(f.registryRequests()).toBe(2);
    expect(f.infoRequestsA()).toBe(2);
  } finally {
    f.stop();
  }
});
