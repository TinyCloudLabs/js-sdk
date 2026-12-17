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
import { approvalNodeHost, isPublicNodeOrigin, recordedSpaceNodes, retirementTargets } from "./owner-record.js";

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
async function registry(
  spaces: (address: string) => LocationRecordV2Payload["spaces"],
  urls: { readonly main?: string; readonly personal?: string } = {},
): Promise<{ address: string; seen: string[] }> {
  const address = await owner.getAddress();
  const payload: LocationRecordV2Payload = {
    version: 2,
    subject: pkhDid(address, 1),
    nodes: [{ did: MAIN_DID, url: urls.main ?? MAIN }, { did: PERSONAL_DID, url: urls.personal ?? PERSONAL }],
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
  expect(await recordedSpaceNodes([
    makePkhSpaceId(address, 1, "secrets"),
    makePkhSpaceId(address, 1, "applications"),
  ], { registryUrl: REGISTRY })).toEqual([{ origin: PERSONAL, nodeDid: PERSONAL_DID }, { origin: MAIN, nodeDid: MAIN_DID }]);
});

test("a space the owner's record does not list adds no node; an owner with no record has none", async () => {
  const { address } = await registry((address) => [
    { space: makePkhSpaceId(address, 1, "applications").toLowerCase(), nodes: [{ did: PERSONAL_DID, mode: "read-write" }] },
  ]);
  expect(await recordedSpaceNodes([makePkhSpaceId(address, 1, "photos")], { registryUrl: REGISTRY })).toEqual([]);
  const stranger = `0x${"ab".repeat(20)}`;
  expect(await recordedSpaceNodes([makePkhSpaceId(stranger, 1, "applications")], { registryUrl: REGISTRY })).toBeUndefined();
});

test("a registry that cannot be read is an error, not an owner without a record", async () => {
  const { address } = await registry(() => []);
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  await expect(recordedSpaceNodes([makePkhSpaceId(address, 1, "applications")], { registryUrl: REGISTRY })).rejects.toThrow();
  await expect(retirementTargets(
    { nodeHost: MAIN, spaces: [makePkhSpaceId(address, 1, "applications")], activationHosts: [] },
    { registryUrl: REGISTRY },
  )).rejects.toThrow();
});

test("retirement targets the record's nodes, each grant's activation node and the server's node, once each", async () => {
  const { address } = await registry((address) => [
    { space: makePkhSpaceId(address, 1, "applications").toLowerCase(), nodes: [{ did: PERSONAL_DID, mode: "read-write" }] },
  ]);
  const ACTIVATED = "https://activated-node.test";
  const targets = await retirementTargets({
    nodeHost: `${MAIN}/`,
    spaces: [makePkhSpaceId(address, 1, "applications"), makePkhSpaceId(address, 1, "applications")],
    activationHosts: [`${PERSONAL}/`, ACTIVATED, `${ACTIVATED}/`, MAIN, "not a url"],
  }, { registryUrl: REGISTRY });
  expect(targets.hosts).toEqual([PERSONAL, ACTIVATED, MAIN]);
  // The record names the node DID for its node; the others are learned from the node itself.
  expect([...targets.knownNodeIds]).toEqual([[PERSONAL, PERSONAL_DID]]);
});

test("an owner with no record retires on the activation nodes and the server's node", async () => {
  await registry(() => []);
  const stranger = `0x${"ab".repeat(20)}`;
  const targets = await retirementTargets({
    nodeHost: MAIN,
    spaces: [makePkhSpaceId(stranger, 1, "applications")],
    activationHosts: [PERSONAL],
  }, { registryUrl: REGISTRY });
  expect(targets).toEqual({ hosts: [PERSONAL, MAIN], knownNodeIds: new Map() });
});

test("a recorded or activation node that is not a public host is not used; the server's own node always is", async () => {
  const PRIVATE = "https://10.1.2.3:8443";
  const { address } = await registry((address) => [{
    space: makePkhSpaceId(address, 1, "applications").toLowerCase(),
    nodes: [{ did: PERSONAL_DID, mode: "read-write" }, { did: MAIN_DID, mode: "read-write" }],
  }], { personal: PRIVATE });
  const space = makePkhSpaceId(address, 1, "applications");
  expect(await recordedSpaceNodes([space], { registryUrl: REGISTRY })).toEqual([{ origin: MAIN, nodeDid: MAIN_DID }]);
  // The approval falls back to the server's node rather than naming the private one the record lists first.
  expect(await approvalNodeHost(MAIN, [pkhDid(address, 1)], [kv("applications")], { registryUrl: REGISTRY })).toBe(MAIN);
  const LOCAL = "http://127.0.0.1:8000";
  const targets = await retirementTargets(
    { nodeHost: LOCAL, spaces: [space], activationHosts: ["http://[fd00::1]:8000", "http://169.254.169.254", PRIVATE] },
    { registryUrl: REGISTRY },
  );
  expect(targets.hosts).toEqual([MAIN, LOCAL]);
  expect([...targets.knownNodeIds]).toEqual([[MAIN, MAIN_DID]]);
  // Local development and tests may opt in.
  expect(await recordedSpaceNodes([space], { registryUrl: REGISTRY, allowPrivateHosts: true }))
    .toEqual([{ origin: PRIVATE, nodeDid: PERSONAL_DID }, { origin: MAIN, nodeDid: MAIN_DID }]);
  expect(await approvalNodeHost(MAIN, [pkhDid(address, 1)], [kv("applications")], { registryUrl: REGISTRY, allowPrivateHosts: true }))
    .toBe(PRIVATE);
});

test("only public hosts count as public node addresses", () => {
  const notPublic = [
    "http://localhost:8000", "http://LOCALHOST.", "https://node.localhost", "http://127.0.0.1", "http://127.1.2.3:8081",
    "http://2130706433", "http://0x7f.1", "http://0.0.0.0", "http://0", "http://10.0.0.1", "http://172.16.0.1",
    "http://172.31.255.255", "http://192.168.1.1", "http://100.64.0.1", "http://100.127.255.255", "http://169.254.169.254",
    "http://224.0.0.1", "http://255.255.255.255", "http://[::]", "http://[::1]", "http://[0:0:0:0:0:0:0:1]",
    "http://[fc00::1]", "http://[fd12:3456::1]", "http://[fe80::1]", "http://[febf::1]", "http://[ff02::1]",
    "http://[::ffff:127.0.0.1]", "http://[::ffff:7f00:1]", "http://[::ffff:10.0.0.1]", "http://[::ffff:169.254.1.1]",
    "http://[::ffff:0.0.0.0]", "http://[::127.0.0.1]", "http://[64:ff9b::a00:1]", "http://[2002:c0a8:101::1]",
    "ftp://node.test", "not a url",
  ];
  const isPublic = [
    "https://node.tinycloud.xyz", "http://node.test:8000", "https://8.8.8.8", "http://172.32.0.1", "http://100.128.0.1",
    "http://169.253.1.1", "http://192.169.0.1", "http://[2001:4860:4860::8888]", "http://[::ffff:8.8.8.8]",
    "http://[64:ff9b::808:808]", "http://[2002:808:808::1]", "https://localhost.example.com",
  ];
  expect(notPublic.filter(isPublicNodeOrigin)).toEqual([]);
  expect(isPublic.filter((url) => !isPublicNodeOrigin(url))).toEqual([]);
});
