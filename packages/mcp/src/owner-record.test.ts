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
import {
  approvalNodeHost,
  everyRecordedNodeUsable,
  isPublicNodeOrigin,
  recordedSpaceNodes,
  retirementTargets,
  usableNodeAddress,
} from "./owner-record.js";

const REGISTRY = "https://registry.test";
const MAIN = "https://node.tinycloud.xyz";
const PERSONAL = "https://personal-node.test";
const MAIN_DID = nodeDid();
const PERSONAL_DID = nodeDid();
// A throwaway test key; never used outside this fixture.
const OWNER_KEY = "0x" + "11".repeat(32);
const owner = new PrivateKeySigner(OWNER_KEY);
const originalFetch = globalThis.fetch;
/** Every test host name resolves to a public address unless a test says otherwise. */
const publicLookup = async () => ["93.184.215.14"];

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
  const host = await approvalNodeHost(MAIN, [pkhDid(address, 1)], [kv("applications")], { registryUrl: REGISTRY, lookup: publicLookup });
  expect(host).toBe(PERSONAL);
});

test("an approval for an owner with no record names the server's node", async () => {
  await registry(() => []);
  const stranger = pkhDid(`0x${"ab".repeat(20)}`, 1);
  expect(await approvalNodeHost(MAIN, [stranger], [kv("applications")], { registryUrl: REGISTRY, lookup: publicLookup })).toBe(MAIN);
});

test("an approval that could come from several owners names the server's node without reading a record", async () => {
  const { address, seen } = await registry(() => []);
  const stranger = pkhDid(`0x${"ab".repeat(20)}`, 1);
  expect(await approvalNodeHost(MAIN, [pkhDid(address, 1), stranger], [kv("applications")], { registryUrl: REGISTRY, lookup: publicLookup })).toBe(MAIN);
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
  ], { registryUrl: REGISTRY, lookup: publicLookup })).toEqual([{ origin: PERSONAL, nodeDid: PERSONAL_DID }, { origin: MAIN, nodeDid: MAIN_DID }]);
});

test("a space the owner's record does not list adds no node; an owner with no record has none", async () => {
  const { address } = await registry((address) => [
    { space: makePkhSpaceId(address, 1, "applications").toLowerCase(), nodes: [{ did: PERSONAL_DID, mode: "read-write" }] },
  ]);
  expect(await recordedSpaceNodes([makePkhSpaceId(address, 1, "photos")], { registryUrl: REGISTRY, lookup: publicLookup })).toEqual([]);
  const stranger = `0x${"ab".repeat(20)}`;
  expect(await recordedSpaceNodes([makePkhSpaceId(stranger, 1, "applications")], { registryUrl: REGISTRY, lookup: publicLookup })).toBeUndefined();
});

test("a registry that cannot be read is an error, not an owner without a record", async () => {
  const { address } = await registry(() => []);
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  await expect(recordedSpaceNodes([makePkhSpaceId(address, 1, "applications")], { registryUrl: REGISTRY, lookup: publicLookup })).rejects.toThrow();
  await expect(retirementTargets(
    { nodeHost: MAIN, spaces: [makePkhSpaceId(address, 1, "applications")], activationHosts: [] },
    { registryUrl: REGISTRY, lookup: publicLookup },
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
  }, { registryUrl: REGISTRY, lookup: publicLookup });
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
  }, { registryUrl: REGISTRY, lookup: publicLookup });
  expect(targets).toEqual({ hosts: [PERSONAL, MAIN], knownNodeIds: new Map() });
});

test("a recorded or activation node that is not a public host is not used; the server's own node always is", async () => {
  const PRIVATE = "https://10.1.2.3:8443";
  const { address } = await registry((address) => [{
    space: makePkhSpaceId(address, 1, "applications").toLowerCase(),
    nodes: [{ did: PERSONAL_DID, mode: "read-write" }, { did: MAIN_DID, mode: "read-write" }],
  }], { personal: PRIVATE });
  const space = makePkhSpaceId(address, 1, "applications");
  expect(await recordedSpaceNodes([space], { registryUrl: REGISTRY, lookup: publicLookup })).toEqual([{ origin: MAIN, nodeDid: MAIN_DID }]);
  // The approval falls back to the server's node rather than naming the private one the record lists first.
  expect(await approvalNodeHost(MAIN, [pkhDid(address, 1)], [kv("applications")], { registryUrl: REGISTRY, lookup: publicLookup })).toBe(MAIN);
  const LOCAL = "http://127.0.0.1:8000";
  const targets = await retirementTargets(
    { nodeHost: LOCAL, spaces: [space], activationHosts: ["http://[fd00::1]:8000", "http://169.254.169.254", PRIVATE] },
    { registryUrl: REGISTRY, lookup: publicLookup },
  );
  expect(targets.hosts).toEqual([MAIN, LOCAL]);
  expect([...targets.knownNodeIds]).toEqual([[MAIN, MAIN_DID]]);
  // Local development and tests may opt in.
  expect(await recordedSpaceNodes([space], { registryUrl: REGISTRY, lookup: publicLookup, allowPrivateHosts: true }))
    .toEqual([{ origin: PRIVATE, nodeDid: PERSONAL_DID }, { origin: MAIN, nodeDid: MAIN_DID }]);
  expect(await approvalNodeHost(MAIN, [pkhDid(address, 1)], [kv("applications")], { registryUrl: REGISTRY, lookup: publicLookup, allowPrivateHosts: true }))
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
    // Benchmarking, IETF protocol assignments, IPv4-translated, local-use NAT64 and Teredo.
    "http://198.18.0.1", "http://198.19.255.255", "http://192.0.0.8", "http://192.0.0.170", "http://[::ffff:0:808:808]",
    "http://[::ffff:0:0a00:1]", "http://[64:ff9b:1::808:808]", "http://[64:ff9b:1:ffff::1]", "http://[2001::1]",
    "http://[2001:0:4136:e378:8000:63bf:3fff:fdd2]",
    "ftp://node.test", "not a url",
  ];
  const isPublic = [
    "https://node.tinycloud.xyz", "http://node.test:8000", "https://8.8.8.8", "http://172.32.0.1", "http://100.128.0.1",
    "http://169.253.1.1", "http://192.169.0.1", "http://[2001:4860:4860::8888]", "http://[::ffff:8.8.8.8]",
    "http://[64:ff9b::808:808]", "http://[2002:808:808::1]", "https://localhost.example.com",
    "http://198.17.255.255", "http://198.20.0.1", "http://192.0.1.1", "http://[64:ff9b:2::808:808]", "http://[2001:1::1]",
  ];
  expect(notPublic.filter(isPublicNodeOrigin)).toEqual([]);
  expect(isPublic.filter((url) => !isPublicNodeOrigin(url))).toEqual([]);
});

test("a recorded or activation host whose name resolves to an address that is not public is not used", async () => {
  const ALIAS = "https://loopback-alias.test";
  const { address } = await registry((address) => [{
    space: makePkhSpaceId(address, 1, "applications").toLowerCase(),
    nodes: [{ did: PERSONAL_DID, mode: "read-write" }, { did: MAIN_DID, mode: "read-write" }],
  }], { personal: ALIAS });
  const space = makePkhSpaceId(address, 1, "applications");
  const looked: string[] = [];
  const resolving = (addresses: readonly string[]) => async (hostname: string) => {
    looked.push(hostname);
    return hostname === "loopback-alias.test" ? addresses : ["93.184.215.14"];
  };
  for (const addresses of [
    ["127.0.0.1"], ["10.0.0.7"], ["169.254.169.254"], ["0.0.0.0"], ["100.64.1.1"], ["224.0.0.251"], ["::1"],
    ["fd00::1"], ["fe80::1%eth0"], ["::ffff:192.168.1.1"], ["64:ff9b::a9fe:a9fe"], ["93.184.215.14", "127.0.0.1"], [],
    ["198.18.0.1"], ["192.0.0.170"], ["::ffff:0:a00:1"], ["64:ff9b:1::a00:1"], ["2001:0:4136:e378:8000:63bf:3fff:fdd2"],
  ]) {
    const lookup = resolving(addresses);
    expect(await recordedSpaceNodes([space], { registryUrl: REGISTRY, lookup })).toEqual([{ origin: MAIN, nodeDid: MAIN_DID }]);
    expect(await approvalNodeHost(MAIN, [pkhDid(address, 1)], [kv("applications")], { registryUrl: REGISTRY, lookup })).toBe(MAIN);
    const targets = await retirementTargets(
      { nodeHost: MAIN, spaces: [space], activationHosts: [ALIAS, "https://activated-node.test"] },
      { registryUrl: REGISTRY, lookup },
    );
    expect(targets.hosts).toEqual([MAIN, "https://activated-node.test"]);
  }
  // A public answer keeps the node; the server's own node and literal addresses are not looked up.
  looked.length = 0;
  expect(await recordedSpaceNodes([space], { registryUrl: REGISTRY, lookup: resolving(["2606:4700::1"]), nodeHost: MAIN }))
    .toEqual([{ origin: ALIAS, nodeDid: PERSONAL_DID }, { origin: MAIN, nodeDid: MAIN_DID }]);
  expect(looked).toEqual(["loopback-alias.test"]);
  expect(await usableNodeAddress("https://8.8.8.8", MAIN, { lookup: resolving(["127.0.0.1"]) })).toBe(true);
  expect(await usableNodeAddress("http://127.0.0.1:8000", "http://127.0.0.1:8000", { lookup: resolving(["127.0.0.1"]) })).toBe(true);
  // Local development and tests may opt in.
  expect(await usableNodeAddress(ALIAS, MAIN, { allowPrivateHosts: true, lookup: resolving(["127.0.0.1"]) })).toBe(true);
  expect(looked).toEqual(["loopback-alias.test"]);
});

test("a recorded host name that cannot be resolved is an error, not a host to leave out", async () => {
  const { address } = await registry((address) => [{
    space: makePkhSpaceId(address, 1, "applications").toLowerCase(),
    nodes: [{ did: PERSONAL_DID, mode: "read-write" }],
  }]);
  const space = makePkhSpaceId(address, 1, "applications");
  const lookup = async () => {
    throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
  };
  await expect(recordedSpaceNodes([space], { registryUrl: REGISTRY, lookup })).rejects.toThrow("ENOTFOUND");
  await expect(retirementTargets({ nodeHost: MAIN, spaces: [space], activationHosts: [] }, { registryUrl: REGISTRY, lookup }))
    .rejects.toThrow("ENOTFOUND");
  expect(await usableNodeAddress("not a url", MAIN, { lookup })).toBe(false);
});

test("on a server a host name is resolved with the system resolver", async () => {
  // `localhost` is refused by name; a numeric host is an address literal. Both are judged without a lookup.
  expect(await usableNodeAddress("http://localhost:8000", undefined)).toBe(false);
  expect(await usableNodeAddress("http://2130706433", undefined)).toBe(false);
  // A name the resolver cannot find is an error.
  await expect(usableNodeAddress("https://no-such-node.invalid", undefined)).rejects.toThrow();
});

test("a grant's space passes only when every node the record lists for it may be used, in any position", async () => {
  const LOCAL = "http://127.0.0.1:8000";
  const ALIAS = "https://loopback-alias.test";
  const listing = (personal: string) => registry((address) => [{
    space: makePkhSpaceId(address, 1, "applications").toLowerCase(),
    // A public node first, then the personal node (read-only nodes count too).
    nodes: [{ did: MAIN_DID, mode: "read-write" }, { did: PERSONAL_DID, mode: "read-only" }],
  }], { personal });
  const looked: string[] = [];
  const lookup = async (hostname: string) => {
    looked.push(hostname);
    return hostname === "loopback-alias.test" ? ["127.0.0.1"] : ["93.184.215.14"];
  };

  let { address } = await listing(PERSONAL);
  const space = makePkhSpaceId(address, 1, "applications");
  expect(await everyRecordedNodeUsable([space], { registryUrl: REGISTRY, lookup, nodeHost: MAIN })).toBe(true);
  expect(looked).toEqual(["personal-node.test"]);

  // A private literal listed after a public node, and a name that resolves to loopback.
  ({ address } = await listing(LOCAL));
  expect(await everyRecordedNodeUsable([space], { registryUrl: REGISTRY, lookup, nodeHost: MAIN })).toBe(false);
  ({ address } = await listing(ALIAS));
  expect(await everyRecordedNodeUsable([space], { registryUrl: REGISTRY, lookup, nodeHost: MAIN })).toBe(false);
  // recordedSpaceNodes would quietly leave the private node out; the grant check does not.
  expect(await recordedSpaceNodes([space], { registryUrl: REGISTRY, lookup, nodeHost: MAIN }))
    .toEqual([{ origin: MAIN, nodeDid: MAIN_DID }]);

  // The server's own node, and any node when private hosts are allowed, may be used.
  ({ address } = await listing(LOCAL));
  expect(await everyRecordedNodeUsable([space], { registryUrl: REGISTRY, lookup, nodeHost: LOCAL })).toBe(true);
  expect(await everyRecordedNodeUsable([space], { registryUrl: REGISTRY, lookup, nodeHost: MAIN, allowPrivateHosts: true }))
    .toBe(true);
  // A space the record does not list, and an owner with no record, list no node.
  expect(await everyRecordedNodeUsable([makePkhSpaceId(address, 1, "photos")], { registryUrl: REGISTRY, lookup, nodeHost: MAIN }))
    .toBe(true);
  const stranger = `0x${"ab".repeat(20)}`;
  expect(await everyRecordedNodeUsable([makePkhSpaceId(stranger, 1, "applications")], { registryUrl: REGISTRY, lookup, nodeHost: MAIN }))
    .toBe(true);
});

test("a grant's space whose record or node name cannot be read is an error, not a pass", async () => {
  const { address } = await registry((address) => [{
    space: makePkhSpaceId(address, 1, "applications").toLowerCase(),
    nodes: [{ did: MAIN_DID, mode: "read-write" }, { did: PERSONAL_DID, mode: "read-write" }],
  }]);
  const space = makePkhSpaceId(address, 1, "applications");
  const failing = async () => {
    throw Object.assign(new Error("getaddrinfo EAI_AGAIN"), { code: "EAI_AGAIN" });
  };
  await expect(everyRecordedNodeUsable([space], { registryUrl: REGISTRY, lookup: failing, nodeHost: MAIN }))
    .rejects.toThrow("EAI_AGAIN");
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  await expect(everyRecordedNodeUsable([space], { registryUrl: REGISTRY, lookup: publicLookup, nodeHost: MAIN })).rejects.toThrow();
});
