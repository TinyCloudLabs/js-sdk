import { describe, expect, it } from "bun:test";
import { ed25519 } from "@noble/curves/ed25519";
import { bases } from "multiformats/basics";
import {
  createInMemoryLocalNodeIdentityStore,
  discoverLocalTinyCloudNode,
  signLocationRecordV2,
  verifyOwnerNodeBinding,
  verifyRegisteredOwnerNode,
  type LocationRecordV2,
} from "./location";

const REGISTRY = "https://registry.example";
const NODE_ORIGIN = "https://tc-abc123456789.tinycloud.link";
const NODE_DID = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const OTHER_NODE_DID = `did:key:${bases.base58btc.encode(Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(new Uint8Array(32).fill(5))))}`;

function didKeyOwner(fill: number) {
  const privateKey = new Uint8Array(32).fill(fill);
  const did = `did:key:${bases.base58btc.encode(Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(privateKey)))}`;
  return {
    did,
    sign: (subject: string, nodes: Array<{ did: string; url: string }>) => signLocationRecordV2({
      version: 2,
      subject,
      nodes,
      spaces: [],
      encryptionNode: null,
      updated_at: "2026-12-01T00:00:00.000Z",
      sequence: 1,
    }, { type: "did:key", signBytes: async (bytes) => ed25519.sign(bytes, privateKey) }),
  };
}

function registryFetch(records: { v1?: unknown; v2?: LocationRecordV2 }, requests: string[], nodes: Record<string, string> = {}) {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    requests.push(url);
    if (url.startsWith(`${REGISTRY}/v1/locations/`)) {
      return records.v1 ? Response.json({ record: records.v1 }) : Response.json({ error: "not found" }, { status: 404 });
    }
    if (url.startsWith(`${REGISTRY}/v2/locations/`)) {
      return records.v2 ? Response.json({ record: records.v2 }) : Response.json({ error: "not found" }, { status: 404 });
    }
    for (const [origin, nodeId] of Object.entries(nodes)) {
      if (url === `${origin}/healthz`) return new Response("ok");
      if (url === `${origin}/info`) return Response.json({ nodeId });
    }
    throw new TypeError("fetch failed: connection refused");
  }) as typeof fetch;
}

describe("verifyRegisteredOwnerNode", () => {
  it("accepts a v2 record that lists the share target as the node audience", async () => {
    const owner = didKeyOwner(21);
    const v2 = await owner.sign(owner.did, [{ did: NODE_DID, url: NODE_ORIGIN }]);
    const requests: string[] = [];
    const verified = await verifyRegisteredOwnerNode({
      registryUrl: REGISTRY,
      ownerDid: owner.did,
      nodeOrigin: NODE_ORIGIN,
      nodeDid: NODE_DID,
      fetch: registryFetch({ v2 }, requests, { [NODE_ORIGIN]: NODE_DID }),
    });
    expect(verified).toMatchObject({ registryVersion: 2, nodeOrigin: NODE_ORIGIN, nodeDid: NODE_DID, record: v2 });
    expect(requests).toEqual([
      `${REGISTRY}/v1/locations/${encodeURIComponent(owner.did)}`,
      `${REGISTRY}/v2/locations/${encodeURIComponent(owner.did)}`,
      `${NODE_ORIGIN}/info`,
    ]);
  });

  it("refuses a v2 record whose listed node at that url has another DID", async () => {
    const owner = didKeyOwner(22);
    const v2 = await owner.sign(owner.did, [{ did: OTHER_NODE_DID, url: NODE_ORIGIN }]);
    await expect(verifyRegisteredOwnerNode({
      registryUrl: REGISTRY, ownerDid: owner.did, nodeOrigin: NODE_ORIGIN, nodeDid: NODE_DID,
      fetch: registryFetch({ v2 }, [], { [NODE_ORIGIN]: NODE_DID }),
    })).rejects.toThrow("not in the owner's signed location record");
  });

  it("refuses a v2 record that does not list the share target origin", async () => {
    const owner = didKeyOwner(23);
    const v2 = await owner.sign(owner.did, [{ did: NODE_DID, url: "https://elsewhere.example" }]);
    await expect(verifyRegisteredOwnerNode({
      registryUrl: REGISTRY, ownerDid: owner.did, nodeOrigin: NODE_ORIGIN, nodeDid: NODE_DID,
      fetch: registryFetch({ v2 }, [], { [NODE_ORIGIN]: NODE_DID }),
    })).rejects.toThrow("not in the owner's signed location record");
  });

  it("refuses a v2 record signed for another owner", async () => {
    const owner = didKeyOwner(24);
    const other = didKeyOwner(25);
    const v2 = await other.sign(other.did, [{ did: NODE_DID, url: NODE_ORIGIN }]);
    await expect(verifyRegisteredOwnerNode({
      registryUrl: REGISTRY, ownerDid: owner.did, nodeOrigin: NODE_ORIGIN, nodeDid: NODE_DID,
      fetch: registryFetch({ v2 }, [], { [NODE_ORIGIN]: NODE_DID }),
    })).rejects.toThrow("signature is invalid");
  });

  it("still checks the live node identity for a v2 binding", async () => {
    const owner = didKeyOwner(26);
    const v2 = await owner.sign(owner.did, [{ did: NODE_DID, url: NODE_ORIGIN }]);
    await expect(verifyRegisteredOwnerNode({
      registryUrl: REGISTRY, ownerDid: owner.did, nodeOrigin: NODE_ORIGIN, nodeDid: NODE_DID,
      fetch: registryFetch({ v2 }, [], { [NODE_ORIGIN]: OTHER_NODE_DID }),
    })).rejects.toThrow("target node identity does not match");
  });

  it("reports the v1 failure when the owner has neither record", async () => {
    const owner = didKeyOwner(27);
    await expect(verifyRegisteredOwnerNode({
      registryUrl: REGISTRY, ownerDid: owner.did, nodeOrigin: NODE_ORIGIN, nodeDid: NODE_DID,
      fetch: registryFetch({}, [], { [NODE_ORIGIN]: NODE_DID }),
    })).rejects.toThrow("owner has no published location record");
  });

  it("leaves verifyOwnerNodeBinding on the v1 record", async () => {
    const owner = didKeyOwner(28);
    const v2 = await owner.sign(owner.did, [{ did: NODE_DID, url: NODE_ORIGIN }]);
    const requests: string[] = [];
    await expect(verifyOwnerNodeBinding({
      registryUrl: REGISTRY, ownerDid: owner.did, nodeOrigin: NODE_ORIGIN, nodeDid: NODE_DID,
      fetch: registryFetch({ v2 }, requests, { [NODE_ORIGIN]: NODE_DID }),
    })).rejects.toThrow("owner has no published location record");
    expect(requests.every((url) => !url.includes("/v2/"))).toBe(true);
  });
});

describe("discoverLocalTinyCloudNode registry version", () => {
  const LOCAL = "https://tc-abc123456789.local.tinycloud.link";

  it("reads the owner's v2 record by default", async () => {
    const owner = didKeyOwner(31);
    const v2 = await owner.sign(owner.did, [{ did: NODE_DID, url: NODE_ORIGIN }]);
    const requests: string[] = [];
    const discovered = await discoverLocalTinyCloudNode({
      subject: owner.did,
      registryUrl: REGISTRY,
      fetch: registryFetch({ v2 }, requests, { [LOCAL]: NODE_DID }),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });
    expect(discovered).toEqual({ source: "local-link", url: LOCAL, nodeDid: NODE_DID });
    expect(requests).toContain(`${REGISTRY}/v2/locations/${encodeURIComponent(owner.did)}`);
    expect(requests.some((url) => url.includes("/v1/locations/"))).toBe(false);
  });

  it("ignores a v2 record served for another owner", async () => {
    const owner = didKeyOwner(32);
    const other = didKeyOwner(33);
    const v2 = await other.sign(other.did, [{ did: NODE_DID, url: NODE_ORIGIN }]);
    const requests: string[] = [];
    const discovered = await discoverLocalTinyCloudNode({
      subject: owner.did,
      registryUrl: REGISTRY,
      fetch: registryFetch({ v2 }, requests, { [LOCAL]: NODE_DID }),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });
    expect(discovered).toBeNull();
    expect(requests.some((url) => url.startsWith(LOCAL))).toBe(false);
  });

  it("keeps the v1 lookup available", async () => {
    const owner = didKeyOwner(34);
    const requests: string[] = [];
    const discovered = await discoverLocalTinyCloudNode({
      subject: owner.did,
      registryUrl: REGISTRY,
      registryVersion: 1,
      fetch: registryFetch({}, requests),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });
    expect(discovered).toBeNull();
    expect(requests).toEqual([`${REGISTRY}/v1/locations/${encodeURIComponent(owner.did)}`]);
  });
});
