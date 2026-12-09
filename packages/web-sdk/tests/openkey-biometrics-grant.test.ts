import "./support/browserGlobalsShim";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { extractRecapAttenuations, parseCanonicalRecapResource } from "@tinycloud/sdk-core";
import { privateKeyToAccount } from "viem/accounts";
import { startUnregisteredLocationRegistry, type UnregisteredLocationRegistry } from "../../node-sdk/src/test-support/unregistered-location-registry";

// A manifest `biometrics` block is sent to OpenKey with the sign-in, and the grant OpenKey returns is surfaced as
// `tcw.biometricsGrant`. Real TinyCloudWeb (dist), TinyCloudNode and bridge; only the wallet and the OpenKey approval
// are simulated.

const address = "0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf";
const signer = privateKeyToAccount(`0x${"1".padStart(64, "0")}`);

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length() { return this.items.size; }
  clear() { this.items.clear(); }
  getItem(key: string) { return this.items.get(key) ?? null; }
  key(index: number) { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string) { this.items.delete(key); }
  setItem(key: string, value: string) { this.items.set(key, value); }
  values() { return [...this.items.values()]; }
}

let priorWindow: typeof globalThis.window | undefined;
let priorStorage: PropertyDescriptor | undefined;
let storage: MemoryStorage;
let originalFetch: typeof globalThis.fetch;
let registry: UnregisteredLocationRegistry;
beforeAll(() => {
  registry = startUnregisteredLocationRegistry();
});
afterAll(() => {
  registry?.stop(true);
});
beforeEach(() => {
  priorWindow = globalThis.window;
  globalThis.window = {
    location: { host: "home.tinycloud.xyz", hostname: "home.tinycloud.xyz", origin: "https://home.tinycloud.xyz" },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    open: () => ({}),
  } as unknown as Window & typeof globalThis;
  priorStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  storage = new MemoryStorage();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage, writable: true });
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: { method?: string }) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith(`${registry.url.origin}/`)) {
      return originalFetch(input as Parameters<typeof globalThis.fetch>[0], init);
    }
    if (url.endsWith("/info")) {
      return new Response(JSON.stringify({ protocol: 1, version: "1.0.0", features: [] }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/delegate") && init?.method === "POST") {
      return new Response(JSON.stringify({ activated: ["space"], skipped: [] }), {
        status: 200, headers: { "content-type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  }) as unknown as typeof globalThis.fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (priorWindow === undefined) delete (globalThis as { window?: unknown }).window;
  else globalThis.window = priorWindow;
  if (priorStorage) Object.defineProperty(globalThis, "localStorage", priorStorage);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
});

type Request = { siwe: string; biometrics?: Record<string, unknown> };

async function approval(request: Request) {
  const signedMessage = request.siwe;
  const selectedActionKeys: string[] = [];
  const permissions: Array<{ service: string; space: string; path: string; actions: string[] }> = [];
  for (const [resource, actions] of Object.entries(extractRecapAttenuations(signedMessage))) {
    const { space, path } = parseCanonicalRecapResource(resource);
    const grouped = new Map<string, string[]>();
    for (const ability of Object.keys(actions)) {
      const service = ability.split("/")[0]!;
      if (ability !== "tinycloud.capabilities/read" && ability !== "capabilities/read") {
        selectedActionKeys.push(`${service}\0${space}\0${path}\0${ability}`);
      }
      grouped.set(service, [...(grouped.get(service) ?? []), ability]);
    }
    for (const [service, abilities] of grouped) permissions.push({ service, space, path, actions: abilities });
  }
  return {
    protocolVersion: 1 as const,
    address,
    signature: await signer.signMessage({ message: signedMessage }),
    signedMessage,
    selectedActionKeys,
    permissions,
  };
}

const BIOMETRICS = {
  modality: "voiceprint",
  actions: ["match"],
  purpose: "Confirm it is you when you call support",
  retention: "Until you revoke it",
  exported: false,
  audioStored: false,
};

const GRANT = {
  status: "granted",
  delegationCid: "bafkreiawgyo2atuc7bupibampytyggb6ewzopynbsrgrwxjs7ic4shd7nu",
  delegation: Buffer.from(JSON.stringify({ siwe: "siwe", signature: "0x00" })).toString("base64url"),
  ownerDid: `did:pkh:eip155:1:${address}`,
  spaceId: `tinycloud:pkh:eip155:1:${address}:biometrics`,
  expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  actions: ["match"],
  invokeUrl: "https://biometrics.example.test/v1/voiceprint",
  storageHost: "https://node.example.test",
};

function create(withBiometrics: boolean, reply: unknown) {
  const requests: Request[] = [];
  const openkey = {
    async authorizeTinyCloud(request: Request) {
      requests.push(request);
      const result = await approval(request);
      return reply === undefined ? result : { ...result, biometrics: reply };
    },
  };
  const provider = {
    request: async ({ method }: { method: string }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [address];
      if (method === "eth_chainId") return "0x1";
      throw new Error(`Unexpected wallet method: ${method}`);
    },
  };
  return {
    requests,
    create: () => require("../dist/index.cjs").TinyCloudWeb.create({
      provider,
      openkey: { client: openkey },
      manifest: {
        app_id: "xyz.tinycloud.example.voice",
        name: "Voice",
        defaults: false,
        permissions: [{ service: "tinycloud.kv", path: "items/", actions: ["tinycloud.kv/get"] }],
        ...(withBiometrics ? { biometrics: BIOMETRICS } : {}),
      },
      tinycloudHosts: ["https://node.example.test"],
      tinycloudRegistryUrl: registry.url.origin,
      autoDiscoverLocalNode: false,
      persistSession: true,
      autoCreateSpace: false,
      autoBootstrapAccount: false,
      ui: false,
    }),
  };
}

for (const prepare of [false, true]) {
  test(`the request carries biometrics and the grant is surfaced${prepare ? " after prepareSignIn" : ""}`, async () => {
    const setup = create(true, GRANT);
    const web = await setup.create();
    if (prepare) await web.prepareSignIn();
    await web.signIn();
    expect(setup.requests).toHaveLength(1);
    expect(setup.requests[0]!.biometrics).toEqual({ ...BIOMETRICS, durationSeconds: 2_592_000 });
    expect(web.biometricsGrant).toEqual(GRANT);
    expect(web.biometrics().grant).toEqual(GRANT);
  });
}

test("a declined grant does not fail the sign-in", async () => {
  const setup = create(true, { status: "declined" });
  const web = await setup.create();
  const session = await web.signIn();
  expect(session.siwe).toBe(setup.requests[0]!.siwe);
  expect(web.biometricsGrant).toBeUndefined();
  expect(() => web.biometrics()).toThrow("No biometrics grant");
});

test("without a biometrics block nothing is sent and nothing is surfaced", async () => {
  const setup = create(false, GRANT);
  const web = await setup.create();
  await web.signIn();
  expect(Object.keys(setup.requests[0]!)).not.toContain("biometrics");
  expect(web.biometricsGrant).toBeUndefined();
});
