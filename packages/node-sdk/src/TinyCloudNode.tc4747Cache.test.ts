import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, spyOn, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import { createRegistryVerdictCache } from "@tinycloud/sdk-core/registry-verdict-cache";
import { ownerFullAccess, pkhDid, registryOwnerKeyV2, signLocationRecordV2, type LocationRecordV2Payload } from "@tinycloud/sdk-core";
import { TinyCloudNode } from "./index";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { PROOF_PRIVATE_KEY, signedRestorableSession } from "./test-support/signed-restorable-session";

const REGISTRY_A = "https://registry-a.test";
const REGISTRY_B = "https://registry-b.test";
const NODE_A = "https://node-a.test";
const NODE_B = "https://node-b.test";
const NODE_A_DID = `did:key:${base58btc.encode(Uint8Array.from([0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(11))]))}`;
const NODE_B_DID = `did:key:${base58btc.encode(Uint8Array.from([0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(12))]))}`;
const WRONG_DID = `did:key:${base58btc.encode(Uint8Array.from([0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(13))]))}`;
const owner = new PrivateKeySigner(PROOF_PRIVATE_KEY);
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function makeRecord(subject: string, spaceId: string, node: { did: string; url: string }, sequence: number) {
  const payload: LocationRecordV2Payload = {
    version: 2,
    subject,
    nodes: [node],
    spaces: [{ space: spaceId.toLowerCase(), nodes: [{ did: node.did, mode: "read-write" }] }],
    encryptionNode: node.did,
    updated_at: "2026-12-17T00:00:00.000Z",
    sequence,
  };
  return signLocationRecordV2(payload, { type: "did:pkh", signMessage: (message) => owner.signMessage(message) });
}

async function setup() {
  const proof = await signedRestorableSession({
    abilities: { kv: { "": ["tinycloud.kv/get", "tinycloud.kv/put"] } },
  });
  const subject = pkhDid(proof.address, 1);
  const recordKey = registryOwnerKeyV2(subject).toLowerCase();
  const recordA = await makeRecord(subject, proof.spaceId, { did: NODE_A_DID, url: NODE_A }, 1);
  const recordB = await makeRecord(subject, proof.spaceId, { did: NODE_B_DID, url: NODE_B }, 2);
  const recordA3 = await makeRecord(subject, proof.spaceId, { did: NODE_A_DID, url: NODE_A }, 3);

  const counts = {
    registryA: 0,
    registryB: 0,
    infoA: 0,
    keysA: 0,
    infoB: 0,
    keysB: 0,
    invokeA: 0,
    invokeB: 0,
    encryptionA: 0,
  };
  let activeRecord = recordA;
  let infoDidA = NODE_A_DID;
  let keysDidA = NODE_A_DID;
  let invokeA: () => Response | Promise<Response> = () => new Response(JSON.stringify({ value: "from-a" }), { status: 200 });
  let invokeB: () => Response | Promise<Response> = () => new Response(JSON.stringify({ value: "from-b" }), { status: 200 });
  let delayIdentityA: Promise<void> | undefined;
  let delayRegistryA: Promise<void> | undefined;

  const serve = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === REGISTRY_A || url.origin === REGISTRY_B) {
      if (url.origin === REGISTRY_A) {
        counts.registryA++;
        if (delayRegistryA) await delayRegistryA;
      } else {
        counts.registryB++;
      }
      const key = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1)).toLowerCase();
      return key === recordKey ? Response.json({ record: activeRecord }) : Response.json({ error: "location record not found" }, { status: 404 });
    }
    if (url.origin === NODE_A) {
      if (url.pathname === "/info") {
        counts.infoA++;
        if (delayIdentityA) await delayIdentityA;
        return Response.json({ protocol: 1, version: "1.0.0", features: [], nodeId: infoDidA });
      }
      if (url.pathname === "/.well-known/tinycloud/node-keys") {
        counts.keysA++;
        if (delayIdentityA) await delayIdentityA;
        return Response.json({ nodeDid: keysDidA });
      }
      if (url.pathname === "/invoke") {
        counts.invokeA++;
        return invokeA();
      }
      if (url.pathname.startsWith("/encryption/networks/")) {
        counts.encryptionA++;
        return Response.json({ networkId: "urn:tinycloud:encryption:default", threshold: { n: 1, t: 1 } });
      }
    }
    if (url.origin === NODE_B) {
      if (url.pathname === "/info") {
        counts.infoB++;
        return Response.json({ protocol: 1, version: "1.0.0", features: [], nodeId: NODE_B_DID });
      }
      if (url.pathname === "/.well-known/tinycloud/node-keys") {
        counts.keysB++;
        return Response.json({ nodeDid: NODE_B_DID });
      }
      if (url.pathname === "/invoke") {
        counts.invokeB++;
        return invokeB();
      }
    }
    throw new Error(`Unexpected request to ${url.href}`);
  };
  globalThis.fetch = serve as typeof fetch;

  let now = 1_000;
  const clockSpy = spyOn(performance, "now").mockImplementation(() => now);
  const verdictCache = createRegistryVerdictCache({ mode: "reads", now: () => now });
  const client = new TinyCloudNode({
    signer: owner,
    wasmBindings: new NodeWasmBindings(),
    tinycloudRegistryUrl: REGISTRY_A,
    ...ownerFullAccess(),
    autoDiscoverLocalNode: false,
    registryVerdictCache: verdictCache,
  });
  await client.restoreSession({ ...proof, tinycloudHosts: ["https://stale-node.test"] });

  return {
    client,
    proof,
    subject,
    counts,
    recordA,
    recordB,
    recordA3,
    verdictCache,
    setActiveRecord: (record: typeof recordA) => { activeRecord = record; },
    setInfoDidA: (did: string) => { infoDidA = did; },
    setKeysDidA: (did: string) => { keysDidA = did; },
    setInvokeA: (fn: () => Response | Promise<Response>) => { invokeA = fn; },
    setInvokeB: (fn: () => Response | Promise<Response>) => { invokeB = fn; },
    setDelayIdentityA: (p?: Promise<void>) => { delayIdentityA = p; },
    setDelayRegistryA: (p?: Promise<void>) => { delayRegistryA = p; },
    advance: (ms: number) => { now += ms; },
    cleanup: () => { clockSpy.mockRestore(); },
  };
}

test("concurrent startup reads coalesce to one registry lookup and one node identity verification", async () => {
  const f = await setup();
  try {
    const regGate = Promise.withResolvers<void>();
    const idGate = Promise.withResolvers<void>();
    f.setDelayRegistryA(regGate.promise);
    f.setDelayIdentityA(idGate.promise);

    const pending = Array.from({ length: 8 }, (_, i) => f.client.kv.get(`k-${i}`));
    await Promise.resolve();
    regGate.resolve();
    await new Promise((r) => setTimeout(r, 10));
    idGate.resolve();

    const results = await Promise.all(pending);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(f.counts.registryA).toBe(1);
    expect(f.counts.infoA).toBe(1);
    expect(f.counts.keysA).toBe(1);
    expect(f.counts.invokeA).toBe(8);
  } finally {
    f.cleanup();
  }
});

test("resolveNodeDestination and encryptionDestination reuse nodeIdentityCache while encryption stays uncached in registry", async () => {
  const f = await setup();
  try {
    expect((await f.client.kv.get("warm")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.infoA, f.counts.keysA]).toEqual([1, 1, 1]);

    // activeNodeIdentity uses resolveNodeDestination -> reuses cached node identity, does fresh unmarked registry lookup.
    const identity = await f.client.activeNodeIdentity();
    expect(identity).toEqual({ origin: NODE_A, nodeDid: NODE_A_DID });
    expect([f.counts.infoA, f.counts.keysA]).toEqual([1, 1]);
    expect(f.counts.registryA).toBe(2);

    // getEncryptionNetwork uses encryptionDestination -> reuses cached node identity, always does fresh encryption registry lookup.
    await f.client.getEncryptionNetwork();
    expect([f.counts.infoA, f.counts.keysA]).toEqual([1, 1]);
    expect(f.counts.registryA).toBe(3);
    expect(f.counts.encryptionA).toBe(1);
  } finally {
    f.cleanup();
  }
});

test.each([
  ["HTTP 401", () => new Response("Unauthorized", { status: 401 }), false],
  ["HTTP 401 audience refusal", () => new Response("Invocation audience mismatch", { status: 401 }), true],
  ["HTTP 403", () => new Response("Forbidden", { status: 403 }), false],
  ["HTTP 403 registry_hosting_denied", () => new Response("registry_hosting_denied: moved", { status: 403 }), true],
  ["HTTP 404 Space not found", () => new Response("Space not found", { status: 404 }), false],
  ["HTTP 404 not hosted here", () => new Response("not hosted here", { status: 404 }), false],
  ["HTTP 421 misdirect", () => new Response("Misdirected", { status: 421 }), true],
  ["HTTP 302 redirect response", () => new Response("", { status: 302, headers: { location: "https://evil.test" } }), true],
  ["redirect transport error", () => { throw new TypeError("redirect error"); }, true],
])("routed read failure (%s) invalidates cached verdict and retries once against updated node", async (_label, failA, retiresNode) => {
  const f = await setup();
  try {
    // Warm cached registered verdict pointing to NODE_A.
    expect((await f.client.kv.get("a")).ok).toBe(true);
    expect(f.counts.registryA).toBe(1);

    // Owner migrates to NODE_B in registry while NODE_A is still cached.
    f.setActiveRecord(f.recordB);
    f.setInvokeA(failA);

    const retried = await f.client.kv.get("b");
    expect(retried.ok).toBe(true);
    if (retried.ok) expect(retried.data.data).toEqual({ value: "from-b" });
    expect(f.counts.registryA).toBe(2);
    expect(f.counts.invokeA).toBe(2);
    expect(f.counts.invokeB).toBe(1);

    // Verify node identity eviction for node errors.
    if (retiresNode) {
      f.setActiveRecord(f.recordA3);
      f.setInvokeA(() => new Response(JSON.stringify({ value: "back" }), { status: 200 }));
      f.verdictCache.clear();
      expect((await f.client.kv.get("c")).ok).toBe(true);
      expect(f.counts.infoA).toBe(2);
      expect(f.counts.keysA).toBe(2);
    }
  } finally {
    f.cleanup();
  }
});

test("routed read failure retries at most once and never loops when the refreshed route also fails", async () => {
  const f = await setup();
  try {
    expect((await f.client.kv.get("a")).ok).toBe(true);
    expect(f.counts.registryA).toBe(1);

    f.setInvokeA(() => new Response("Unauthorized", { status: 401 }));
    const result = await f.client.kv.get("b");
    expect(result.ok).toBe(false);
    // Initial cached attempt (invokeA=2) + exactly 1 fresh retry (registryA=2, invokeA=3). No loop.
    expect(f.counts.registryA).toBe(2);
    expect(f.counts.invokeA).toBe(3);
  } finally {
    f.cleanup();
  }
});

test("node identity mismatch at /info or node-keys invalidates verdict and evicts node identity", async () => {
  const f = await setup();
  try {
    expect((await f.client.kv.get("a")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.infoA, f.counts.keysA]).toEqual([1, 1, 1]);

    // Expire node identity TTL so the next read re-verifies while the registry verdict (30 s) is still hit via fresh test window.
    // Simulate a rotated node where registry already updated to NODE_B and NODE_A's identity mismatches.
    f.setActiveRecord(f.recordB);
    f.setKeysDidA(WRONG_DID);
    f.client.retireNodeDiscovery();
    const res = await f.client.kv.get("b");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.data).toEqual({ value: "from-b" });
    expect(f.counts.registryA).toBe(2);
    expect(f.counts.invokeB).toBe(1);
    expect(f.counts.invokeA).toBe(1);
  } finally {
    f.cleanup();
  }
});

test("changing tinycloudRegistryUrl clears both registryVerdictCache and nodeIdentities", async () => {
  const f = await setup();
  try {
    expect((await f.client.kv.get("a")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.infoA, f.counts.keysA]).toEqual([1, 1, 1]);

    // Change registry URL at runtime.
    (f.client as unknown as { config: { tinycloudRegistryUrl?: string | null } }).config.tinycloudRegistryUrl = REGISTRY_B;
    expect((await f.client.kv.get("b")).ok).toBe(true);
    expect(f.counts.registryB).toBe(1);
    expect(f.counts.infoA).toBe(2);
    expect(f.counts.keysA).toBe(2);
  } finally {
    f.cleanup();
  }
});

test("signOut and session restore clear both registryVerdictCache and nodeIdentities", async () => {
  const f = await setup();
  try {
    expect((await f.client.kv.get("a")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.infoA, f.counts.keysA]).toEqual([1, 1, 1]);

    await f.client.signOut();
    const proof2 = await signedRestorableSession({
      abilities: { kv: { "": ["tinycloud.kv/get", "tinycloud.kv/put"] } },
    });
    await f.client.restoreSession({ ...proof2, tinycloudHosts: ["https://stale-node.test"] });
    expect((await f.client.kv.get("b")).ok).toBe(true);
    expect(f.counts.registryA).toBe(2);
    expect(f.counts.infoA).toBe(2);
    expect(f.counts.keysA).toBe(2);
  } finally {
    f.cleanup();
  }
});

test("routine 404 Key not found and Database not found preserve cached verdict and do not retry", async () => {
  const f = await setup();
  try {
    expect((await f.client.kv.get("warm")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.invokeA]).toEqual([1, 1]);

    for (const body of ["Key not found: missing-key", "Database not found"]) {
      const beforeInvoke = f.counts.invokeA;
      f.setInvokeA(() => new Response(body, { status: 404 }));
      const res = await f.client.kv.get("missing-key");
      expect(res.ok).toBe(false);
      expect(f.counts.registryA).toBe(1);
      expect(f.counts.invokeA).toBe(beforeInvoke + 1);
    }

    // Cached 30 s verdict is still intact for subsequent reads.
    f.setInvokeA(() => new Response(JSON.stringify({ value: "from-a" }), { status: 200 }));
    expect((await f.client.kv.get("still-cached")).ok).toBe(true);
    expect(f.counts.registryA).toBe(1);
  } finally {
    f.cleanup();
  }
});

test("runtime tinycloudRegistryUrl change syncs before refreshRegistryOwner and clears caches", async () => {
  const f = await setup();
  try {
    expect((await f.client.kv.get("warm")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.registryB, f.counts.infoA]).toEqual([1, 0, 1]);

    // Update registry URL at runtime and trigger background refresh before any routingDestinations call.
    (f.client as unknown as { config: { tinycloudRegistryUrl?: string | null } }).config.tinycloudRegistryUrl = REGISTRY_B;
    f.client.refreshRegistryForCapabilities([
      { service: "tinycloud.kv", space: f.proof.spaceId, path: "", actions: ["tinycloud.kv/get"] },
    ]);
    await new Promise((r) => setTimeout(r, 20));
    expect(f.counts.registryB).toBe(1);

    // Subsequent read re-verifies node identity (cleared by syncRegistryUrlChange) and hits REGISTRY_B's warmed verdict.
    expect((await f.client.kv.get("after-refresh")).ok).toBe(true);
    expect(f.counts.registryB).toBe(1);
    expect(f.counts.infoA).toBe(2);
    expect(f.counts.keysA).toBe(2);
  } finally {
    f.cleanup();
  }
});

test("connectSigner and connectWallet clear both registryVerdictCache and nodeIdentities", async () => {
  const f = await setup();
  try {
    const verdictCache = createRegistryVerdictCache({ mode: "reads" });
    const sessionOnly = new TinyCloudNode({
      wasmBindings: new NodeWasmBindings(),
      tinycloudRegistryUrl: REGISTRY_A,
      autoDiscoverLocalNode: false,
      registryVerdictCache: verdictCache,
    });
    await sessionOnly.restoreSession({ ...f.proof, tinycloudHosts: ["https://stale-node.test"] });

    expect((await sessionOnly.kv.get("warm")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.infoA, f.counts.keysA]).toEqual([1, 1, 1]);

    sessionOnly.connectSigner(owner);
    expect((await sessionOnly.kv.get("after-connect-signer")).ok).toBe(true);
    expect(f.counts.registryA).toBe(2);
    expect(f.counts.infoA).toBe(2);
    expect(f.counts.keysA).toBe(2);

    const verdictCache2 = createRegistryVerdictCache({ mode: "reads" });
    const sessionOnlyWallet = new TinyCloudNode({
      wasmBindings: new NodeWasmBindings(),
      tinycloudRegistryUrl: REGISTRY_A,
      autoDiscoverLocalNode: false,
      registryVerdictCache: verdictCache2,
    });
    await sessionOnlyWallet.restoreSession({ ...f.proof, tinycloudHosts: ["https://stale-node.test"] });
    expect((await sessionOnlyWallet.kv.get("warm-2")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.infoA, f.counts.keysA]).toEqual([3, 3, 3]);

    sessionOnlyWallet.connectWallet(PROOF_PRIVATE_KEY);
    expect((await sessionOnlyWallet.kv.get("after-connect-wallet")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.infoA, f.counts.keysA]).toEqual([4, 4, 4]);
  } finally {
    f.cleanup();
  }
});

test("resourceTransport evicts node identity and retries once on 403 registry_hosting_denied", async () => {
  const f = await setup();
  try {
    expect((await f.client.kv.get("warm")).ok).toBe(true);
    expect([f.counts.registryA, f.counts.infoA, f.counts.keysA]).toEqual([1, 1, 1]);

    // Migrate to NODE_B and have NODE_A reply with 403 registry_hosting_denied through resourceTransport.
    f.setActiveRecord(f.recordB);
    f.setInvokeA(() => new Response("registry_hosting_denied: moved", { status: 403 }));
    const response = await f.client.resourceTransport(
      [{ resource: f.proof.spaceId, access: "read" }],
      (target) => target.fetch(`${target.url}/invoke`, { method: "POST" }),
      { dataRead: true },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ value: "from-b" });
    expect(f.counts.registryA).toBe(2);
    expect(f.counts.invokeB).toBe(1);

    // Confirm NODE_A identity was evicted by returning to NODE_A.
    f.setActiveRecord(f.recordA3);
    f.setInvokeA(() => new Response(JSON.stringify({ value: "back" }), { status: 200 }));
    f.verdictCache.clear();
    expect((await f.client.kv.get("back")).ok).toBe(true);
    expect(f.counts.infoA).toBe(2);
    expect(f.counts.keysA).toBe(2);
  } finally {
    f.cleanup();
  }
});

test("throwRegistryRefusal matches both HTTP status and refusal body prefix", async () => {
  const f = await setup();
  try {
    const check = (status: number, body: string) => {
      try {
        (f.client as unknown as { throwRegistryRefusal(s: number, t: string): void }).throwRegistryRefusal(status, body);
        return undefined;
      } catch (error) {
        return error as { code?: string; meta?: { status?: number } };
      }
    };

    expect(check(403, "registry_hosting_denied: unlisted")).toMatchObject({ code: "node_registry_entry_exists", meta: { status: 403 } });
    expect(check(503, "registry_unavailable: timeout")).toMatchObject({ code: "registry_unavailable", meta: { status: 503 } });
    expect(check(403, "registry_unavailable: mismatch")).toBeUndefined();
    expect(check(503, "registry_hosting_denied: mismatch")).toBeUndefined();
    expect(check(403, "Forbidden")).toBeUndefined();

    // End-to-end check: mismatched 403 with registry_unavailable prefix returns a generic HTTP error rather than node_registry_entry_exists.
    f.setInvokeA(() => new Response("registry_unavailable: mismatch", { status: 403 }));
    const res = await f.client.kv.get("mismatch");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).not.toBe("node_registry_entry_exists");
      expect(res.error.code).not.toBe("registry_unavailable");
    }
  } finally {
    f.cleanup();
  }
});
