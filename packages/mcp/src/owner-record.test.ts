import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { TCWSessionManager } from "@tinycloud/node-sdk-wasm";
import { PrivateKeySigner } from "@tinycloud/node-sdk";
import {
  makePkhSpaceId,
  pkhDid,
  registryOwnerKeyV2,
  signLocationRecordV2,
  type LocationRecordV2Payload,
} from "@tinycloud/sdk-core";
import { approvalNodeHost, recordedSpaceHosts } from "./owner-record.js";

const REGISTRY = "https://registry.test";
const MAIN = "https://node.tinycloud.xyz";
const PERSONAL = "https://personal-node.test";
const MAIN_DID = nodeDid();
const PERSONAL_DID = nodeDid();
// A throwaway test key; never used outside this fixture.
const OWNER_KEY = "0x" + "11".repeat(32);
const owner = new PrivateKeySigner(OWNER_KEY);
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function nodeDid(): string {
  const manager = new TCWSessionManager();
  return manager.getDID(manager.createSessionKey("node")).split("#", 1)[0]!;
}

/** Serves the owner's signed v2 record from `REGISTRY`; every other owner, and every other origin, has none. */
async function registry(spaces: (address: string) => LocationRecordV2Payload["spaces"]): Promise<{ address: string; seen: string[] }> {
  const address = await owner.getAddress();
  const payload: LocationRecordV2Payload = {
    version: 2,
    subject: pkhDid(address, 1),
    nodes: [{ did: MAIN_DID, url: MAIN }, { did: PERSONAL_DID, url: PERSONAL }],
    spaces: spaces(address),
    encryptionNode: MAIN_DID,
    updated_at: "2026-12-01T00:00:00.000Z",
    sequence: 1,
  };
  const record = await signLocationRecordV2(payload, { type: "did:pkh", signMessage: (message) => owner.signMessage(message) });
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    seen.push(url.origin);
    if (url.origin !== REGISTRY) throw new Error(`Unexpected fixture request ${url.href}`);
    const key = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1)).toLowerCase();
    return key === registryOwnerKeyV2(payload.subject).toLowerCase()
      ? Response.json({ record })
      : Response.json({ error: "location record not found" }, { status: 404 });
  }) as unknown as typeof fetch;
  return { address, seen };
}

const kv = (space: string) => ({ service: "tinycloud.kv", space, path: "notes/", actions: ["tinycloud.kv/get"] });

test("an approval names the node the owner's record lists first for the space", async () => {
  const { address } = await registry((address) => [{
    space: makePkhSpaceId(address, 1, "applications").toLowerCase(),
    nodes: [{ did: PERSONAL_DID, mode: "read-write" }, { did: MAIN_DID, mode: "read-write" }],
  }]);
  const host = await approvalNodeHost(MAIN, [pkhDid(address, 1)], [kv("applications")], { registryUrl: REGISTRY });
  expect(host).toBe(PERSONAL);
});

test("an approval for an owner with no record names the server's node", async () => {
  await registry(() => []);
  const stranger = pkhDid(`0x${"ab".repeat(20)}`, 1);
  expect(await approvalNodeHost(MAIN, [stranger], [kv("applications")], { registryUrl: REGISTRY })).toBe(MAIN);
});

test("an approval that could come from several owners names the server's node without reading a record", async () => {
  const { address, seen } = await registry(() => []);
  const stranger = pkhDid(`0x${"ab".repeat(20)}`, 1);
  expect(await approvalNodeHost(MAIN, [pkhDid(address, 1), stranger], [kv("applications")], { registryUrl: REGISTRY })).toBe(MAIN);
  expect(seen).toEqual([]);
});

test("every node the record lists for a space is returned, in record order", async () => {
  const { address } = await registry((address) => [
    {
      space: makePkhSpaceId(address, 1, "applications").toLowerCase(),
      nodes: [{ did: MAIN_DID, mode: "read-write" }, { did: PERSONAL_DID, mode: "read-write" }],
    },
    { space: makePkhSpaceId(address, 1, "secrets").toLowerCase(), nodes: [{ did: PERSONAL_DID, mode: "read-write" }] },
  ]);
  expect(await recordedSpaceHosts([
    makePkhSpaceId(address, 1, "secrets"),
    makePkhSpaceId(address, 1, "applications"),
  ], { registryUrl: REGISTRY })).toEqual([PERSONAL, MAIN]);
});

test("a space the owner's record does not list adds no node; an owner with no record has none", async () => {
  const { address } = await registry((address) => [
    { space: makePkhSpaceId(address, 1, "applications").toLowerCase(), nodes: [{ did: PERSONAL_DID, mode: "read-write" }] },
  ]);
  expect(await recordedSpaceHosts([makePkhSpaceId(address, 1, "photos")], { registryUrl: REGISTRY })).toEqual([]);
  const stranger = `0x${"ab".repeat(20)}`;
  expect(await recordedSpaceHosts([makePkhSpaceId(stranger, 1, "applications")], { registryUrl: REGISTRY })).toBeUndefined();
});

test("a registry that cannot be read is an error, not an owner without a record", async () => {
  const { address } = await registry(() => []);
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  await expect(recordedSpaceHosts([makePkhSpaceId(address, 1, "applications")], { registryUrl: REGISTRY })).rejects.toThrow();
});
