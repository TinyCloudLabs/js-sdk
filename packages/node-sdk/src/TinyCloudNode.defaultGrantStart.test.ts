import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { PermissionEntry } from "@tinycloud/sdk-core";
import { ownerFullAccess, principalDid } from "@tinycloud/sdk-core";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { TinyCloudNode, type DelegateToOptions } from "./TinyCloudNode";
import type { PortableDelegation } from "./delegation";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";
import { unregisteredLocationRegistryResponse } from "./test-support/unregistered-location-registry";

/** The start `delegateTo` signs by default, read from UCANs made by the real signer. Nothing reaches a node. */

const REGISTRY_ORIGIN = "https://registry.default-start.test";
const RECIPIENT = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const ENTRY: PermissionEntry = { service: "tinycloud.kv", space: "default", path: "items/", actions: ["tinycloud.kv/get"] };

let originalFetch: typeof globalThis.fetch;
beforeEach(() => {
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const metadata = unregisteredLocationRegistryResponse(input, REGISTRY_ORIGIN, init);
    if (metadata) return metadata;
    const url = String(input);
    if (url.endsWith("/info")) return Response.json({ protocol: 1, version: "1.0.0", features: [] });
    if (url.endsWith("/delegate") && init?.method === "POST") return Response.json({ activated: ["space"], skipped: [] });
    throw new Error(`Unexpected fetch: ${url}`);
  }) as unknown as typeof globalThis.fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function signedIn(key: string, access: Partial<ReturnType<typeof ownerFullAccess>> = ownerFullAccess()): Promise<TinyCloudNode> {
  const node = new TinyCloudNode({
    tinycloudRegistryUrl: REGISTRY_ORIGIN,
    signer: new PrivateKeySigner(key.padStart(64, "0")),
    wasmBindings: new NodeWasmBindings(),
    host: "https://tinycloud.test",
    autoCreateSpace: false,
    ...access,
  } as ConstructorParameters<typeof TinyCloudNode>[0]);
  await node.signIn();
  return node;
}

const signed = (delegation: PortableDelegation): { nbf?: number; exp: number; prf: string[] } =>
  JSON.parse(Buffer.from(delegation.delegationHeader.Authorization.split(".")[1]!, "base64url").toString());

async function grant(node: TinyCloudNode, to: string, entry: PermissionEntry, options?: DelegateToOptions) {
  const before = Math.floor(Date.now() / 1000);
  const { delegation } = await node.delegateTo(to, [entry], { expiry: "1h", ...options });
  return { delegation, before, after: Math.floor(Date.now() / 1000) };
}

describe("default grant start, as signed", () => {
  test("a grant carries nbf 60 seconds before it was made; an explicit start replaces it", async () => {
    const owner = await signedIn("1");
    const { delegation, before, after } = await grant(owner, RECIPIENT, ENTRY);
    const { nbf } = signed(delegation);
    expect(Number.isInteger(nbf)).toBe(true);
    expect(nbf!).toBeGreaterThanOrEqual(before - 60);
    expect(nbf!).toBeLessThanOrEqual(after - 60);

    const explicit = await grant(owner, RECIPIENT, ENTRY, { notBefore: new Date((before - 600) * 1000) });
    expect(signed(explicit.delegation).nbf).toBe(before - 600);
  });

  test("a grant passed on does not start before the grant received", async () => {
    const owner = await signedIn("1");
    // Its own session holds no KV access, so what it passes on can only come from the grant received.
    const middle = await signedIn("2", { prefix: "default", defaultActions: { capabilities: { "": ["tinycloud.capabilities/read"] } } });
    const start = Math.floor(Date.now() / 1000) - 5;
    const received = await grant(owner, principalDid(middle.sessionDid), ENTRY, { notBefore: new Date(start * 1000) });
    await middle.useRuntimeDelegation(received.delegation);
    const passedOn = await grant(middle, RECIPIENT, { ...ENTRY, space: received.delegation.spaceId }, { expiry: "10m" });
    expect(signed(passedOn.delegation).prf).toEqual([received.delegation.cid]);
    expect(signed(passedOn.delegation).nbf).toBe(start);
  });
});
