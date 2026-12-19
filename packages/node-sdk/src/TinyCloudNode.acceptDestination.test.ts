import { afterEach, expect, spyOn, test } from "bun:test";
import {
  makePkhSpaceId,
  pkhDid,
  registryOwnerKeyV2,
  signLocationRecordV2,
  type LocationRecordV2Payload,
} from "@tinycloud/sdk-core";
import { ResourceNotRoutedError } from "@tinycloud/sdk-services";
import { TCWSessionManager } from "@tinycloud/node-sdk-wasm";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { TinyCloudNode } from "./TinyCloudNode";

const REGISTRY = "https://registry.accept-destination.test";
const FIRST = "https://first-node.test";
const SECOND = "https://second-node.test";
// A throwaway test key; never used outside this fixture.
const OWNER_KEY = "0x" + "22".repeat(32);
const owner = new PrivateKeySigner(OWNER_KEY);

afterEach(() => {
  (globalThis.fetch as unknown as { mockRestore?: () => void }).mockRestore?.();
});

function nodeDid(): string {
  const manager = new TCWSessionManager();
  return manager.getDID(manager.createSessionKey("node")).split("#", 1)[0]!;
}

/**
 * Serves an owner record listing FIRST then SECOND for the owner's applications space. Every other request is
 * recorded in `contacted`; with `answerInvocations` a node's `/invoke` is answered, else every such request fails.
 */
async function recordedSpace(answerInvocations = false): Promise<{ space: string; contacted: string[] }> {
  const address = await owner.getAddress();
  const space = makePkhSpaceId(address, 1, "applications");
  const [first, second] = [nodeDid(), nodeDid()];
  const payload: LocationRecordV2Payload = {
    version: 2,
    subject: pkhDid(address, 1),
    nodes: [{ did: first, url: FIRST }, { did: second, url: SECOND }],
    spaces: [{ space: space.toLowerCase(), nodes: [{ did: first, mode: "read-write" }, { did: second, mode: "read-write" }] }],
    encryptionNode: first,
    updated_at: "2026-12-01T00:00:00.000Z",
    sequence: 1,
  };
  const record = await signLocationRecordV2(payload, { type: "did:pkh", signMessage: (message) => owner.signMessage(message) });
  const contacted: string[] = [];
  spyOn(globalThis, "fetch").mockImplementation((async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== REGISTRY) {
      contacted.push(url.origin + url.pathname);
      if (answerInvocations && url.pathname === "/invoke") return Response.json({ keys: [] });
      throw new Error(`Unexpected request ${url.href}`);
    }
    const key = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1)).toLowerCase();
    return key === registryOwnerKeyV2(payload.subject).toLowerCase()
      ? Response.json({ record })
      : Response.json({ error: "location record not found" }, { status: 404 });
  }) as typeof fetch);
  return { space, contacted };
}

function routed(acceptDestination?: (url: string) => boolean | Promise<boolean>): TinyCloudNode {
  return new TinyCloudNode({
    host: FIRST,
    tinycloudRegistryUrl: REGISTRY,
    wasmBindings: new NodeWasmBindings(),
    autoDiscoverLocalNode: false,
    ...(acceptDestination === undefined ? {} : { acceptDestination }),
  });
}

const kv = (space: string) => [{ service: "tinycloud.kv", space, path: "notes/", actions: ["tinycloud.kv/get"] }];

test("without acceptDestination every recorded node is routed to, in record order", async () => {
  const { space } = await recordedSpace();
  expect(await routed().resolveRegisteredDelegationHost(kv(space), FIRST)).toBe(FIRST);
});

test("acceptDestination is asked about every recorded node and leaves out the ones it refuses", async () => {
  const { space, contacted } = await recordedSpace();
  const asked: string[] = [];
  const node = routed(async (url) => {
    asked.push(url);
    return url !== FIRST;
  });
  expect(await node.resolveRegisteredDelegationHost(kv(space), FIRST)).toBe(SECOND);
  expect(asked).toEqual([FIRST, SECOND]);
  expect(contacted).toEqual([]);
});

test("a route acceptDestination leaves without a node is refused, and its error fails the route", async () => {
  const { space, contacted } = await recordedSpace();
  await expect(routed(() => false).resolveRegisteredDelegationHost(kv(space), FIRST)).rejects.toBeInstanceOf(ResourceNotRoutedError);
  await expect(routed(async () => {
    throw new Error("address lookup failed");
  }).resolveRegisteredDelegationHost(kv(space), FIRST)).rejects.toThrow("address lookup failed");
  expect(contacted).toEqual([]);
});

/** An unsigned stand-in for a signed invocation: routing reads only its attenuation. */
function invocation(space: string): string {
  const payload = Buffer.from(JSON.stringify({ att: { [`${space}/kv/notes/`]: { "tinycloud.kv/list": [{}] } } })).toString("base64url");
  return `e30.${payload}.sig`;
}

/** The node's routed `/invoke` fetch, with node identity checks and audience binding stubbed out. */
function routedFetch(node: TinyCloudNode): (url: string, init: { method: string; headers: Record<string, string> }) => Promise<Response> {
  const internals = node as unknown as {
    bindRoutedAudience: (authorization: string) => Promise<string>;
    createRoutedFetch(identities: unknown): (url: string, init: unknown) => Promise<Response>;
  };
  internals.bindRoutedAudience = async (authorization) => authorization;
  return internals.createRoutedFetch({ verify: async () => ({ mode: "read-write" }), evict: () => undefined });
}

test("a routed /invoke is sent only to a recorded node acceptDestination allows", async () => {
  const { space, contacted } = await recordedSpace(true);
  const send = routedFetch(routed((url) => url !== FIRST));
  const response = await send(`${FIRST}/invoke`, { method: "POST", headers: { Authorization: invocation(space) } });
  expect(response.status).toBe(200);
  expect(contacted).toEqual([`${SECOND}/invoke`]);

  contacted.length = 0;
  await expect(routedFetch(routed(() => false))(`${FIRST}/invoke`, {
    method: "POST", headers: { Authorization: invocation(space) },
  })).rejects.toBeInstanceOf(ResourceNotRoutedError);
  expect(contacted).toEqual([]);
});
