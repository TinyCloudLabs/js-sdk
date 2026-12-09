import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, spyOn, test } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import { createRegistryVerdictCache } from "@tinycloud/sdk-core/registry-verdict-cache";
import { ownerFullAccess, pkhDid, registryOwnerKeyV2, signLocationRecordV2, type LocationRecordV2Payload } from "@tinycloud/sdk-core";
import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { PROOF_PRIVATE_KEY, signedRestorableSession } from "./test-support/signed-restorable-session";

// TC-4636: signed /invoke traffic reuses one verified node identity (GET /info + GET node-keys) for a short TTL per
// client. Everything else about routing, signing and failure handling stays as it was.

const REGISTRY = "https://registry.test";
const ROUTED = "https://registered-node.test";
const NODE_DID = `did:key:${base58btc.encode(Uint8Array.from([0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(7))]))}`;
const OTHER_DID = "did:key:z6MkjkxcrsuBXGxVYAZFC1hPUViiRXLC5Kup4G9aBkFoPimV";
const TTL_MS = 30_000;
const owner = new PrivateKeySigner(PROOF_PRIVATE_KEY);
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

type Counts = { registry: number; info: number; keys: number; invoke: number };

async function fixture(options: { verdictCache?: boolean } = {}) {
  const proof = await signedRestorableSession({
    abilities: { kv: { "": ["tinycloud.kv/get", "tinycloud.kv/put"] } },
  });
  const payload: LocationRecordV2Payload = {
    version: 2, subject: pkhDid(proof.address, 1), nodes: [{ did: NODE_DID, url: ROUTED }],
    spaces: [{ space: proof.spaceId.toLowerCase(), nodes: [{ did: NODE_DID, mode: "read-write" }] }],
    encryptionNode: NODE_DID, updated_at: "2026-10-18T00:00:00.000Z", sequence: 1,
  };
  const record = await signLocationRecordV2(payload, { type: "did:pkh", signMessage: (message) => owner.signMessage(message) });
  const recordKey = registryOwnerKeyV2(payload.subject).toLowerCase();
  const counts: Counts = { registry: 0, info: 0, keys: 0, invoke: 0 };
  const invocations: Array<{ method: string; audience: unknown }> = [];
  // What the node at ROUTED currently reports and does; tests change these between calls.
  const node = {
    infoDid: NODE_DID,
    keysDid: NODE_DID,
    keysBody: undefined as unknown,
    invoke: (): Response | Promise<Response> => new Response(JSON.stringify({ ok: true }), { status: 200 }),
  };
  const serve = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === REGISTRY) {
      counts.registry += 1;
      const key = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1)).toLowerCase();
      return key === recordKey ? Response.json({ record }) : Response.json({ error: "location record not found" }, { status: 404 });
    }
    if (url.origin !== ROUTED) throw new Error(`Unexpected fixture origin ${url.origin}`);
    if (url.pathname === "/info") {
      counts.info += 1;
      return Response.json({ protocol: 1, version: "1.0.0", features: [], nodeId: node.infoDid });
    }
    if (url.pathname === "/.well-known/tinycloud/node-keys") {
      counts.keys += 1;
      return Response.json(node.keysBody ?? { nodeDid: node.keysDid });
    }
    if (url.pathname === "/invoke") {
      counts.invoke += 1;
      const authorization = new Headers(init?.headers).get("authorization") ?? "";
      const claims = JSON.parse(Buffer.from(authorization.replace(/^Bearer\s+/i, "").split(".")[1]!, "base64url").toString());
      invocations.push({ method: init?.method ?? "GET", audience: claims.aud });
      return node.invoke();
    }
    throw new Error(`Unexpected fixture endpoint ${url.pathname}`);
  };
  globalThis.fetch = serve as typeof fetch;
  const create = async () => {
    const client = new TinyCloudNode({
      signer: owner, wasmBindings: new NodeWasmBindings(), tinycloudRegistryUrl: REGISTRY, ...ownerFullAccess(),
      autoDiscoverLocalNode: false,
      ...(options.verdictCache ? { registryVerdictCache: createRegistryVerdictCache() } : {}),
    });
    await client.restoreSession({ ...proof, tinycloudHosts: ["https://stale-node.test"] });
    return client;
  };
  return { create, counts, invocations, node };
}

/** A clock the cache reads through `performance.now`, advanced by the test. */
function clock() {
  let at = 1_000;
  spyOn(performance, "now").mockImplementation(() => at);
  return { advance: (ms: number) => { at += ms; } };
}

const snapshot = (counts: Counts) => ({ ...counts });

test("repeated signed reads verify the node once; each one is still signed for the verified node", async () => {
  const { create, counts, invocations } = await fixture();
  const client = await create();
  expect((await client.kv.get("a")).ok).toBe(true);
  expect(snapshot(counts)).toEqual({ registry: 1, info: 1, keys: 1, invoke: 1 });
  expect((await client.kv.get("b")).ok).toBe(true);
  expect((await client.kv.get("c")).ok).toBe(true);
  // Registry lookups are unchanged (no verdict cache configured); only the identity checks are reused.
  expect(snapshot(counts)).toEqual({ registry: 3, info: 1, keys: 1, invoke: 3 });
  expect(invocations.map((invocation) => invocation.audience)).toEqual([NODE_DID, NODE_DID, NODE_DID]);
});

test("with the registry verdict cache a warm signed read is one request to the node and none elsewhere", async () => {
  const { create, counts } = await fixture({ verdictCache: true });
  const client = await create();
  await client.kv.get("a");
  expect(snapshot(counts)).toEqual({ registry: 1, info: 1, keys: 1, invoke: 1 });
  await client.kv.get("b");
  await client.kv.get("c");
  expect(snapshot(counts)).toEqual({ registry: 1, info: 1, keys: 1, invoke: 3 });
});

test("a verified identity expires after 30 seconds and is verified again", async () => {
  const { create, counts } = await fixture();
  const time = clock();
  const client = await create();
  await client.kv.get("a");
  time.advance(TTL_MS - 1);
  await client.kv.get("b");
  expect([counts.info, counts.keys]).toEqual([1, 1]);
  time.advance(1);
  await client.kv.get("c");
  expect([counts.info, counts.keys]).toEqual([2, 2]);
});

test("a node that rotated its identity is refused at expiry and nothing is signed or sent to it", async () => {
  const { create, counts, node } = await fixture();
  const time = clock();
  const client = await create();
  await client.kv.get("a");
  node.infoDid = OTHER_DID;
  node.keysDid = OTHER_DID;
  time.advance(TTL_MS);
  const refused = await client.kv.get("b");
  expect(refused.ok).toBe(false);
  if (!refused.ok) expect(refused.error.code).toBe("NODE_IDENTITY_MISMATCH");
  expect(counts.invoke).toBe(1);
});

test("a node-keys mismatch alone refuses the cold verification, and a failed verification is not kept", async () => {
  const { create, counts, node } = await fixture();
  const client = await create();
  node.keysDid = OTHER_DID;
  const refused = await client.kv.get("a");
  expect(refused.ok).toBe(false);
  if (!refused.ok) expect(refused.error.code).toBe("NODE_IDENTITY_MISMATCH");
  expect(snapshot(counts)).toMatchObject({ info: 1, keys: 1, invoke: 0 });
  node.keysDid = NODE_DID;
  expect((await client.kv.get("a")).ok).toBe(true);
  expect(snapshot(counts)).toMatchObject({ info: 2, keys: 2, invoke: 1 });
});

test("a transport failure drops the verified identity; the next call verifies again before sending", async () => {
  const { create, counts, node } = await fixture();
  const client = await create();
  await client.kv.get("a");
  node.invoke = () => { throw new TypeError("connection reset"); };
  const failed = await client.kv.get("b");
  expect(failed.ok).toBe(false);
  if (!failed.ok) expect(failed.error.code).toBe("NODE_NOT_RESPONDING");
  node.invoke = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  const before = counts.invoke;
  expect((await client.kv.get("c")).ok).toBe(true);
  expect([counts.info, counts.keys]).toEqual([2, 2]);
  expect(counts.invoke).toBe(before + 1);
});

test("a write that failed in transport is sent once and never replayed", async () => {
  const { create, counts, node } = await fixture();
  const client = await create();
  await client.kv.get("a");
  node.invoke = () => { throw new TypeError("connection reset"); };
  const before = counts.invoke;
  const failed = await client.kv.put("b", "value");
  expect(failed.ok).toBe(false);
  expect(counts.invoke).toBe(before + 1);
});

test("a registry refusal naming the chosen node drops its verified identity", async () => {
  const { create, counts, node } = await fixture();
  const client = await create();
  await client.kv.get("a");
  node.invoke = () => new Response("registry_hosting_denied: this node is not registered for the space", { status: 403 });
  const refused = await client.kv.get("b");
  expect(refused.ok).toBe(false);
  if (!refused.ok) expect(refused.error.code).toBe("node_registry_entry_exists");
  node.invoke = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  await client.kv.get("c");
  expect([counts.info, counts.keys]).toEqual([2, 2]);
});

test.each([
  ["a refused delegation", 403, "Delegation not found"],
  ["an unauthorized invocation", 401, "Unauthorized"],
  ["a missing key", 404, ""],
  ["a server error", 500, "boom"],
])("%s does not say the node is wrong and keeps its verified identity", async (_label, status, body) => {
  const { create, counts, node } = await fixture();
  const client = await create();
  await client.kv.get("a");
  node.invoke = () => new Response(body, { status });
  await client.kv.get("b");
  node.invoke = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  await client.kv.get("c");
  expect([counts.info, counts.keys]).toEqual([1, 1]);
});

test("cancelling a request is not evidence against the node", async () => {
  const { create, counts, node } = await fixture();
  const client = await create();
  await client.kv.get("a");
  const controller = new AbortController();
  node.invoke = () => { controller.abort(); throw new DOMException("aborted", "AbortError"); };
  await client.kv.get("b", { signal: controller.signal });
  node.invoke = () => new Response(JSON.stringify({ ok: true }), { status: 200 });
  await client.kv.get("c");
  expect([counts.info, counts.keys]).toEqual([1, 1]);
});

test("a renewal key that does not verify drops every verified identity of the client", async () => {
  const { create, counts, node } = await fixture();
  const client = await create();
  await client.kv.get("a");
  node.keysBody = { nodeDid: NODE_DID, renewerDid: "did:key:not-a-key", renewerPublicKey: "AAAA", renewerEpoch: 0 };
  await expect(client.renewalNodeIdentity()).rejects.toThrow();
  node.keysBody = undefined;
  const before = [counts.info, counts.keys];
  await client.kv.get("b");
  expect([counts.info, counts.keys]).toEqual([before[0]! + 1, before[1]! + 1]);
});

test("renewal discovery is fetched fresh every time, never from the identity cache", async () => {
  const { create, counts, node } = await fixture();
  const client = await create();
  await client.kv.get("a");
  node.keysBody = { nodeDid: NODE_DID, renewerDid: "did:key:not-a-key", renewerPublicKey: "AAAA", renewerEpoch: 0 };
  const before = counts.keys;
  await client.renewalNodeIdentity().catch(() => undefined);
  await client.renewalNodeIdentity().catch(() => undefined);
  expect(counts.keys).toBeGreaterThanOrEqual(before + 2);
});

test("clients never share verified identities", async () => {
  const { create, counts } = await fixture();
  const first = await create();
  const second = await create();
  await first.kv.get("a");
  await first.kv.get("b");
  expect([counts.info, counts.keys]).toEqual([1, 1]);
  await second.kv.get("a");
  expect([counts.info, counts.keys]).toEqual([2, 2]);
  await second.kv.get("b");
  await first.kv.get("c");
  expect([counts.info, counts.keys]).toEqual([2, 2]);
});

test("a client that signed out and restored its session verifies again", async () => {
  const { create, counts } = await fixture();
  const client = await create();
  await client.kv.get("a");
  await client.signOut();
  const proof = await signedRestorableSession({ abilities: { kv: { "": ["tinycloud.kv/get", "tinycloud.kv/put"] } } });
  await client.restoreSession({ ...proof, tinycloudHosts: ["https://stale-node.test"] });
  await client.kv.get("b");
  expect([counts.info, counts.keys]).toEqual([2, 2]);
});
