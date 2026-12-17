import { describe, expect, test } from "bun:test";
import { PrivateKeySigner, type PermissionEntry } from "@tinycloud/node-sdk";
import { pkhDid, registryOwnerKeyV2, signLocationRecordV2, type LocationRecordV2Payload } from "@tinycloud/sdk-core";
import { NodeIdentityMismatchError, NodeNotRespondingError, type ResourceDestination } from "@tinycloud/sdk-services";
import { deviceLoginSpace, resolveDeviceNodeOrigin } from "./device-node.js";

const OWNER_KEY = "4f3edf983ac636a65a842ce7c78d9aa706d3b113bce036f4d9c5c1b5605dce6f";
const REGISTRY = "https://registry.test";
const CONFIGURED = "https://node.tinycloud.xyz";
const PERSONAL = "https://personal-node.test";
const HOSTED = "https://hosted-node.test";
// Ed25519 did:keys of the 32-byte seeds filled with 31 and 32.
const PERSONAL_DID = "did:key:z6MkixsGj3MVGKMug2VMC2JbtzX3UjaAcfRs7G1RjbSnZJaH";
const HOSTED_DID = "did:key:z6MkjkxcrsuBXGxVYAZFC1hPUViiRXLC5Kup4G9aBkFoPimV";

const signer = new PrivateKeySigner(OWNER_KEY);

async function ownerFixture(listedSpace: (address: string) => string = (address) => `tinycloud:pkh:eip155:1:${address}:default`) {
  const address = (await signer.getAddress()).toLowerCase();
  const ownerDid = pkhDid(address, 1);
  const payload: LocationRecordV2Payload = {
    version: 2,
    subject: ownerDid,
    nodes: [{ did: PERSONAL_DID, url: PERSONAL }, { did: HOSTED_DID, url: HOSTED }],
    spaces: [{
      space: listedSpace(address),
      nodes: [{ did: PERSONAL_DID, mode: "read-write" }, { did: HOSTED_DID, mode: "read-write" }],
    }],
    encryptionNode: HOSTED_DID,
    updated_at: "2026-12-01T00:00:00.000Z",
    sequence: 1,
  };
  const record = await signLocationRecordV2(payload, { type: "did:pkh", signMessage: (message) => signer.signMessage(message) });
  const key = registryOwnerKeyV2(ownerDid).toLowerCase();
  const registryRequests: string[] = [];
  const fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== REGISTRY) throw new Error(`Unexpected origin ${url.origin}`);
    registryRequests.push(url.pathname);
    const requested = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1)).toLowerCase();
    return requested === key ? Response.json({ record }) : Response.json({ error: "location record not found" }, { status: 404 });
  }) as typeof globalThis.fetch;
  return { address, ownerDid, fetch, registryRequests, space: `tinycloud:pkh:eip155:1:${address}:default` };
}

function kvPermission(space: string): PermissionEntry {
  return { service: "tinycloud.kv", space, path: "notes/", actions: ["tinycloud.kv/get"] };
}

function verifier(reachable: readonly string[]) {
  const checked: string[] = [];
  const verify = async (target: ResourceDestination) => {
    checked.push(target.url);
    if (!reachable.includes(target.url)) throw new NodeNotRespondingError([target.url]);
    return undefined;
  };
  return { verify, checked };
}

describe("deviceLoginSpace", () => {
  test("takes the owner from a full space id, and places a logical name under a known owner", () => {
    const address = "0x" + "ab".repeat(20);
    expect(deviceLoginSpace([kvPermission(`tinycloud:pkh:eip155:1:0x${"AB".repeat(20)}:default`)])).toEqual({
      subject: pkhDid(address, 1),
      space: `tinycloud:pkh:eip155:1:0x${"AB".repeat(20)}:default`,
    });
    expect(deviceLoginSpace([kvPermission("photos")], `did:pkh:eip155:1:${address}`)).toEqual({
      subject: pkhDid(address, 1),
      space: `tinycloud:pkh:eip155:1:${address}:photos`,
    });
    expect(deviceLoginSpace([kvPermission("photos")])).toBeUndefined();
    expect(deviceLoginSpace([kvPermission("photos"), kvPermission("other")], `did:pkh:eip155:1:${address}`)).toBeUndefined();
  });
});

describe("resolveDeviceNodeOrigin", () => {
  test("signs in to a node the owner's record lists for the space when the configured host is not one", async () => {
    const owner = await ownerFixture();
    const { verify, checked } = verifier([PERSONAL, HOSTED]);
    const origin = await resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: false, permissions: [kvPermission(owner.space)],
      registry: { registryUrl: REGISTRY, fetch: owner.fetch }, verify,
    });
    expect(origin).toBe(PERSONAL);
    expect(checked).toEqual([PERSONAL]);
    expect(owner.registryRequests.length).toBeGreaterThan(0);
  });

  test("uses the next listed node when the first does not respond", async () => {
    const owner = await ownerFixture();
    const { verify, checked } = verifier([HOSTED]);
    const origin = await resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: false, permissions: [kvPermission(owner.space)],
      registry: { registryUrl: REGISTRY, fetch: owner.fetch }, verify,
    });
    expect(origin).toBe(HOSTED);
    expect(checked).toEqual([PERSONAL, HOSTED]);
  });

  test("keeps the configured host first when the record lists it", async () => {
    const owner = await ownerFixture();
    const { verify, checked } = verifier([PERSONAL, HOSTED]);
    const origin = await resolveDeviceNodeOrigin({
      host: HOSTED, explicitHost: false, permissions: [kvPermission(owner.space)],
      registry: { registryUrl: REGISTRY, fetch: owner.fetch }, verify,
    });
    expect(origin).toBe(HOSTED);
    expect(checked).toEqual([HOSTED]);
  });

  test("resolves a logical space name under --owner", async () => {
    const owner = await ownerFixture();
    const { verify } = verifier([HOSTED]);
    const origin = await resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: false, permissions: [kvPermission("default")], ownerDid: owner.ownerDid,
      registry: { registryUrl: REGISTRY, fetch: owner.fetch }, verify,
    });
    expect(origin).toBe(HOSTED);
  });

  test("an explicit --host is used as given, without a registry lookup", async () => {
    const owner = await ownerFixture();
    const origin = await resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: true, permissions: [kvPermission(owner.space)],
      registry: { registryUrl: REGISTRY, fetch: owner.fetch },
      verify: async () => { throw new Error("must not verify"); },
    });
    expect(origin).toBe(CONFIGURED);
    expect(owner.registryRequests).toEqual([]);
  });

  test("keeps the configured host when the owner is unknown before approval", async () => {
    const owner = await ownerFixture();
    const origin = await resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: false, permissions: [kvPermission("default")],
      registry: { registryUrl: REGISTRY, fetch: owner.fetch },
    });
    expect(origin).toBe(CONFIGURED);
    expect(owner.registryRequests).toEqual([]);
  });

  test("keeps the configured host for an owner without a record or a space the record does not list", async () => {
    const unregistered = await ownerFixture();
    const otherOwner = `tinycloud:pkh:eip155:1:0x${"cd".repeat(20)}:default`;
    expect(await resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: false, permissions: [kvPermission(otherOwner)],
      registry: { registryUrl: REGISTRY, fetch: unregistered.fetch },
    })).toBe(CONFIGURED);

    const listedOther = await ownerFixture((address) => `tinycloud:pkh:eip155:1:${address}:other`);
    expect(await resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: false, permissions: [kvPermission(listedOther.space)],
      registry: { registryUrl: REGISTRY, fetch: listedOther.fetch },
      verify: async () => { throw new Error("must not verify"); },
    })).toBe(CONFIGURED);
  });

  test("reports a network error when no listed node responds", async () => {
    const owner = await ownerFixture();
    const { verify } = verifier([]);
    await expect(resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: false, permissions: [kvPermission(owner.space)],
      registry: { registryUrl: REGISTRY, fetch: owner.fetch }, verify,
    })).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });

  test("refuses listed nodes that answer with another identity", async () => {
    const owner = await ownerFixture();
    await expect(resolveDeviceNodeOrigin({
      host: CONFIGURED, explicitHost: false, permissions: [kvPermission(owner.space)],
      registry: { registryUrl: REGISTRY, fetch: owner.fetch },
      verify: async (target) => { throw new NodeIdentityMismatchError(target.url, target.nodeDid!); },
    })).rejects.toMatchObject({ code: "NODE_IDENTITY_MISMATCH" });
  });
});
