import "./support/browserGlobalsShim";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import {
  DEFAULT_TINYCLOUD_FALLBACK_HOST,
  type NodeNotFoundError,
  REGISTRY_NOT_FOUND_BODY,
  extractRecapAttenuations,
  parseCanonicalRecapResource,
  registryOwnerKeyV2,
  signLocationRecordV2,
  unregisteredSpaceNameFromError,
} from "@tinycloud/sdk-core";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

const NODE = "https://node.example.test";
const nodeDid = "did:key:z6MktLHQwkV2x8WKZhmyB8qEShgvcMHfJbNjb2k21pVJQvfB";

const credentialsManifest = {
  app_id: "xyz.tinycloud.creds",
  name: "Credentials App",
  defaults: false,
  permissions: [
    { service: "tinycloud.kv", space: "credentials", path: "items/", actions: ["get", "put"] },
  ],
};

const mixedCredentialsManifest = {
  app_id: "xyz.tinycloud.creds.mixed",
  name: "Mixed Credentials App",
  defaults: false,
  permissions: [
    { service: "tinycloud.kv", space: "applications", path: "xyz.tinycloud.creds.mixed/", actions: ["get", "list"] },
    { service: "tinycloud.kv", space: "credentials", path: "items/", actions: ["get", "put"] },
  ],
};

const applicationsOnlyManifest = {
  app_id: "xyz.tinycloud.apps",
  name: "Apps Only App",
  defaults: false,
  permissions: [
    { service: "tinycloud.kv", space: "applications", path: "xyz.tinycloud.apps/", actions: ["get", "list"] },
  ],
};

type Mode = "iframe" | "popup" | "redirect" | undefined;
type SignedRecord = Awaited<ReturnType<typeof signLocationRecordV2>>;

function startMutableSpaceRegistry() {
  const records = new Map<string, {
    record: SignedRecord;
    sequence: number;
    spaces: string[];
    nodes: Array<{ did: string; url: string }>;
  }>();
  const fetchCounts = new Map<string, number>();

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const headers = { "content-type": "application/json", "access-control-allow-origin": "*" };
      if (request.method === "GET" && /^\/v[12]\/locations\/[^/]+$/.test(url.pathname)) {
        const key = decodeURIComponent(url.pathname.split("/").at(-1)!).toLowerCase();
        if (url.pathname.startsWith("/v2/")) {
          fetchCounts.set(key, (fetchCounts.get(key) ?? 0) + 1);
          const entry = records.get(key);
          return entry
            ? Response.json({ record: entry.record }, { headers })
            : new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers });
        }
        return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers });
      }
      return new Response("unexpected registry request", { status: 400 });
    },
  });

  async function publishSpaces(
    privateKey: `0x${string}`,
    host: string,
    did: string,
    spaceNames: string[],
    sequence: number,
  ): Promise<void> {
    const wallet = privateKeyToAccount(privateKey);
    const subject = `did:pkh:eip155:1:${wallet.address}`;
    const ownerKey = registryOwnerKeyV2(subject).toLowerCase();
    const spaceIds = [...new Set(spaceNames)].map((name) =>
      `tinycloud:pkh:eip155:1:${wallet.address}:${name}`.toLowerCase(),
    );
    const nodes = [{ did, url: host }];
    const record = await signLocationRecordV2(
      {
        version: 2,
        subject,
        sequence,
        updated_at: new Date().toISOString(),
        nodes,
        spaces: spaceIds.map((space) => ({ space, nodes: [{ did, mode: "read-write" }] })),
        encryptionNode: did,
      },
      { type: "did:pkh", signMessage: (message) => wallet.signMessage({ message }) },
    );
    records.set(ownerKey, { record, sequence, spaces: [...spaceNames], nodes });
  }

  return {
    url: server.url,
    stop: (force?: boolean) => server.stop(force),
    async registerWithoutCredentials(privateKey: `0x${string}`, host = NODE, did = nodeDid) {
      await publishSpaces(privateKey, host, did, ["default", "account", "public", "applications"], 0);
    },
    async addSpace(privateKey: `0x${string}`, spaceName: string, host = NODE, did = nodeDid) {
      const wallet = privateKeyToAccount(privateKey);
      const ownerKey = registryOwnerKeyV2(`did:pkh:eip155:1:${wallet.address}`).toLowerCase();
      const existing = records.get(ownerKey);
      const nextSpaces = [...new Set([...(existing?.spaces ?? []), spaceName])];
      const nextSeq = (existing?.sequence ?? -1) + 1;
      await publishSpaces(privateKey, host, did, nextSpaces, nextSeq);
    },
    fetchCountFor(address: string): number {
      const ownerKey = registryOwnerKeyV2(`did:pkh:eip155:1:${address}`).toLowerCase();
      return fetchCounts.get(ownerKey) ?? 0;
    },
  };
}

let registry: ReturnType<typeof startMutableSpaceRegistry>;
let oldWindow: typeof window | undefined;
let oldLocation: typeof location | undefined;
let oldFetch: typeof fetch;
let activeWeb: { signOut(): Promise<void> } | undefined;
let nextKey = 0x9100;

beforeAll(() => {
  registry = startMutableSpaceRegistry();
});

afterAll(() => {
  registry.stop(true);
});

beforeEach(() => {
  oldWindow = globalThis.window;
  oldLocation = globalThis.location;
  oldFetch = globalThis.fetch;
  globalThis.window = {
    location: { host: "example.test", hostname: "example.test", origin: "https://example.test" },
    addEventListener() {},
    removeEventListener() {},
    open: () => ({}),
  } as unknown as Window & typeof globalThis;
  globalThis.location = window.location;
  globalThis.fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith(`${registry.url.origin}/`)) return oldFetch(input, init);
      if (url.startsWith(`${DEFAULT_TINYCLOUD_FALLBACK_HOST}/`)) {
        const path = new URL(url).pathname;
        if (path === "/info") return Response.json({ nodeId: nodeDid, protocol: 1, version: "1.0.0", features: [] });
        if (path === "/.well-known/tinycloud/node-keys") return Response.json({ nodeDid });
        if (path === "/delegate" && init?.method === "POST") return Response.json({ activated: [], skipped: [] });
        return Response.json({});
      }
      if (!url.startsWith(`${NODE}/`)) throw new Error(`Unexpected fetch: ${url}`);
      const path = new URL(url).pathname;
      if (path === "/info") return Response.json({ nodeId: nodeDid, protocol: 1, version: "1.0.0", features: [] });
      if (path === "/.well-known/tinycloud/node-keys") return Response.json({ nodeDid });
      if (path === "/delegate" && init?.method === "POST") return Response.json({ activated: ["space"], skipped: [] });
      if (path === "/invoke") return Response.json({ ok: true });
      throw new Error(`Unexpected node fetch: ${path}`);
    },
    { preconnect: oldFetch.preconnect },
  );
});

afterEach(async () => {
  await activeWeb?.signOut();
  activeWeb = undefined;
  if (oldWindow === undefined) delete (globalThis as { window?: unknown }).window;
  else globalThis.window = oldWindow;
  if (oldLocation === undefined) delete (globalThis as { location?: unknown }).location;
  else globalThis.location = oldLocation;
  globalThis.fetch = oldFetch;
});

async function signedResult(owner: PrivateKeyAccount, siwe: string) {
  const selectedActionKeys: string[] = [];
  const permissions: Array<{ service: string; space: string; path: string; actions: string[] }> = [];
  for (const [resource, actions] of Object.entries(extractRecapAttenuations(siwe))) {
    const { space, path } = parseCanonicalRecapResource(resource);
    const grouped = new Map<string, string[]>();
    for (const ability of Object.keys(actions)) {
      const service = ability.split("/")[0]!;
      if (ability !== "tinycloud.capabilities/read") {
        selectedActionKeys.push(`${service}\0${space}\0${path}\0${ability}`);
      }
      grouped.set(service, [...(grouped.get(service) ?? []), ability]);
    }
    for (const [service, abilities] of grouped) permissions.push({ service, space, path, actions: abilities });
  }
  return {
    protocolVersion: 1,
    address: owner.address,
    signature: await owner.signMessage({ message: siwe }),
    signedMessage: siwe,
    selectedActionKeys,
    permissions,
  };
}

function nextOwnerKey(): `0x${string}` {
  return `0x${(nextKey++).toString(16).padStart(64, "0")}`;
}

async function setupOpenKeyClientScenario(options: {
  keyType?: "MANAGED" | "EXTERNAL";
  authAddressOverride?: string;
  registerOutcome?: "published" | "present" | "skipped" | "cancelled";
  publishOnRegister?: boolean;
  approvals?: Array<"blocked">;
  mode?: "iframe" | "popup";
  continuation?: boolean;
  manifest?: typeof credentialsManifest | typeof applicationsOnlyManifest | typeof mixedCredentialsManifest;
} = {}) {
  const ownerKey = nextOwnerKey();
  const owner = privateKeyToAccount(ownerKey);
  await registry.registerWithoutCredentials(ownerKey);

  const calls = {
    registerSpace: [] as Array<{ spaceName: string; keyId?: string }>,
    approvals: [] as Mode[],
    events: [] as string[],
  };
  const walletProvider = {
    request: async ({ method }: { method: string }) => {
      if (method === "eth_chainId") return "0x1";
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [owner.address];
      throw new Error(`Unexpected wallet method ${method}`);
    },
  };

  const client = {
    lastAuth: {
      keyId: "key_1",
      address: options.authAddressOverride ?? owner.address,
      keyType: options.keyType ?? "MANAGED",
    },
    getContinuationProvider: () => walletProvider,
    authorizeTinyCloud: async (request: { siwe: string }, opts?: { mode?: Mode }) => {
      calls.approvals.push(opts?.mode);
      calls.events.push(`authorize:${opts?.mode ?? "default"}`);
      if (options.approvals?.[calls.approvals.length - 1] === "blocked") {
        throw { code: "POPUP_BLOCKED", message: "Popup was blocked. Please allow popups or use redirect mode." };
      }
      return signedResult(owner, request.siwe);
    },
    registerSpace: async (opts: { spaceName: string; keyId?: string }) => {
      calls.registerSpace.push(opts);
      calls.events.push("registerSpace");
      if (options.registerOutcome === "cancelled") {
        throw { code: "USER_CANCELLED", message: "The owner closed space registration." };
      }
      if (options.registerOutcome === "skipped") {
        return { outcome: "skipped" as const };
      }
      if (options.publishOnRegister ?? true) {
        await registry.addSpace(ownerKey, opts.spaceName);
      }
      return { outcome: (options.registerOutcome ?? "published") as "published" | "present" };
    },
    ...(options.continuation
      ? {
          supportsTinyCloudSignIn: async () => true,
          beginTinyCloudSignIn: () => ({
            cancel: () => {
              calls.events.push("cancel");
            },
            authorize: async (prepare: (identity: Record<string, unknown>) => Promise<{ siwe: string }>) => {
              calls.events.push("continuation");
              const identity = {
                address: options.authAddressOverride ?? owner.address,
                chainId: 1,
                keyId: "key_1",
                keyType: options.keyType ?? "MANAGED",
                requestId: "request",
              };
              const request = await prepare(identity);
              return signedResult(owner, request.siwe);
            },
          }),
        }
      : {}),
  };

  const web = await require("../dist/index.cjs").TinyCloudWeb.create({
    openkey: { client, ...(options.mode ? { mode: options.mode } : {}) },
    manifest: options.manifest ?? credentialsManifest,
    tinycloudHosts: [NODE],
    tinycloudRegistryUrl: registry.url.origin,
    autoDiscoverLocalNode: false,
    persistSession: false,
    autoCreateSpace: false,
    autoBootstrapAccount: false,
    ui: false,
  });
  activeWeb = web;
  return { web, calls, owner, ownerKey };
}

async function setupOpenKeyProviderScenario(options: {
  keyType?: "MANAGED" | "EXTERNAL";
  authAddressOverride?: string;
  viaClientFallback?: boolean;
  registerOutcome?: "published" | "present" | "skipped" | "cancelled";
  publishOnRegister?: boolean;
  manifest?: typeof credentialsManifest | typeof applicationsOnlyManifest | typeof mixedCredentialsManifest;
} = {}) {
  const ownerKey = nextOwnerKey();
  const owner = privateKeyToAccount(ownerKey);
  await registry.registerWithoutCredentials(ownerKey);

  const calls = {
    registerSpace: [] as Array<{ spaceName: string; keyId?: string }>,
    personalSign: 0,
  };

  const client = {
    lastAuth: {
      keyId: "key_1",
      address: options.authAddressOverride ?? owner.address,
      keyType: options.keyType ?? "MANAGED",
    },
    registerSpace: async (opts: { spaceName: string; keyId?: string }) => {
      calls.registerSpace.push(opts);
      if (options.registerOutcome === "cancelled") {
        throw new Error("User closed registration modal");
      }
      if (options.registerOutcome === "skipped") {
        return { outcome: "skipped" as const };
      }
      if (options.publishOnRegister ?? true) {
        await registry.addSpace(ownerKey, opts.spaceName);
      }
      return { outcome: (options.registerOutcome ?? "published") as "published" | "present" };
    },
  };

  const provider = {
    isOpenKeyProvider: true as const,
    getAuth: () => ({
      address: options.authAddressOverride ?? owner.address,
      keyId: "key_1",
      keyType: options.keyType ?? ("MANAGED" as const),
    }),
    getOpenKeyClient: () => client,
    ...(options.viaClientFallback
      ? {}
      : {
          registerSpace: async (opts: { spaceName: string }) => {
            calls.registerSpace.push(opts);
            if (options.registerOutcome === "cancelled") {
              throw new Error("User closed registration modal");
            }
            if (options.registerOutcome === "skipped") {
              return { outcome: "skipped" as const };
            }
            if (options.publishOnRegister ?? true) {
              await registry.addSpace(ownerKey, opts.spaceName);
            }
            return { outcome: (options.registerOutcome ?? "published") as "published" | "present" };
          },
        }),
    request: async ({ method, params }: { method: string; params?: unknown[] }) => {
      if (method === "eth_chainId") return "0x1";
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [owner.address];
      if (method === "personal_sign") {
        calls.personalSign += 1;
        const raw = Array.isArray(params) ? String(params[0]) : "";
        const message = raw.startsWith("0x")
          ? new TextDecoder().decode(Buffer.from(raw.slice(2), "hex"))
          : raw;
        return owner.signMessage({ message });
      }
      throw new Error(`Unexpected provider method ${method}`);
    },
  };

  const web = await require("../dist/index.cjs").TinyCloudWeb.create({
    provider,
    manifest: options.manifest ?? credentialsManifest,
    tinycloudHosts: [NODE],
    tinycloudRegistryUrl: registry.url.origin,
    autoDiscoverLocalNode: false,
    persistSession: false,
    autoCreateSpace: false,
    autoBootstrapAccount: false,
    ui: false,
  });
  activeWeb = web;
  return { web, calls, owner, ownerKey };
}

test("signIn with config.openkey.client catches NodeNotFoundError for credentials, registers space, invalidates caches, retries once, and succeeds", async () => {
  const { web, calls, owner } = await setupOpenKeyClientScenario();
  const session = await web.signIn();

  expect(session.address).toBe(owner.address);
  expect(calls.registerSpace).toEqual([{ spaceName: "credentials", keyId: "key_1" }]);
  expect(calls.approvals).toEqual(["popup"]);
  // Registry must have been queried at least twice (initial seq 0 without credentials, and retry seq 1 after cache invalidation).
  expect(registry.fetchCountFor(owner.address)).toBeGreaterThanOrEqual(2);
});

test("signIn with config.openkey.client in continuation mode cancels reserved window before calling registerSpace, then succeeds", async () => {
  const { web, calls, owner } = await setupOpenKeyClientScenario({ continuation: true });
  const session = await web.signIn();

  expect(session.address).toBe(owner.address);
  expect(calls.registerSpace).toEqual([{ spaceName: "credentials", keyId: "key_1" }]);
  expect(calls.events.slice(0, 3)).toEqual(["continuation", "cancel", "registerSpace"]);
  expect(calls.approvals).toEqual(["popup"]);
});

test("signIn with config.openkey.client in iframe mode keeps iframe mode after space registration", async () => {
  const { web, calls, owner } = await setupOpenKeyClientScenario({ mode: "iframe" });
  const session = await web.signIn();

  expect(session.address).toBe(owner.address);
  expect(calls.registerSpace).toEqual([{ spaceName: "credentials", keyId: "key_1" }]);
  expect(calls.approvals).toEqual(["iframe"]);
});

test("signIn with config.openkey.client in popup mode falls back to iframe if approval popup is blocked after space registration", async () => {
  const { web, calls, owner } = await setupOpenKeyClientScenario({ mode: "popup", approvals: ["blocked"] });
  const session = await web.signIn();

  expect(session.address).toBe(owner.address);
  expect(calls.registerSpace).toEqual([{ spaceName: "credentials", keyId: "key_1" }]);
  expect(calls.approvals).toEqual(["popup", "iframe"]);
});

test("signIn with OpenKeyProvider-shaped provider (no config.openkey) triggers provider.registerSpace({ spaceName: 'credentials' }), invalidates caches, and succeeds", async () => {
  const { web, calls, owner } = await setupOpenKeyProviderScenario();
  const session = await web.signIn();

  expect(session.address).toBe(owner.address);
  expect(calls.registerSpace).toEqual([{ spaceName: "credentials" }]);
  expect(calls.personalSign).toBe(1);
  expect(registry.fetchCountFor(owner.address)).toBeGreaterThanOrEqual(2);
});

test("signIn with OpenKeyProvider-shaped provider falls back to getOpenKeyClient().registerSpace when outcome is 'present'", async () => {
  const { web, calls, owner } = await setupOpenKeyProviderScenario({
    viaClientFallback: true,
    registerOutcome: "present",
  });
  const session = await web.signIn();

  expect(session.address).toBe(owner.address);
  expect(calls.registerSpace).toEqual([{ spaceName: "credentials", keyId: "key_1" }]);
  expect(calls.personalSign).toBe(1);
});

test("signIn rethrows original NodeNotFoundError without looping when registerSpace returns 'skipped' (config.openkey.client)", async () => {
  const { web, calls } = await setupOpenKeyClientScenario({ registerOutcome: "skipped" });

  let caught: unknown;
  try {
    await web.signIn();
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(Error);
  expect((caught as Error).name).toBe("NodeNotFoundError");
  expect((caught as NodeNotFoundError).code).toBe("node_not_found");
  expect((caught as NodeNotFoundError).access).toBe("read");
  expect(unregisteredSpaceNameFromError(caught)?.spaceName).toBe("credentials");
  expect(calls.registerSpace).toHaveLength(1);
  expect(calls.approvals).toHaveLength(0);
});

test("signIn rethrows original NodeNotFoundError without looping when user cancels registerSpace (OpenKeyProvider)", async () => {
  const { web, calls } = await setupOpenKeyProviderScenario({ registerOutcome: "cancelled" });

  let caught: unknown;
  try {
    await web.signIn();
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(Error);
  expect((caught as Error).name).toBe("NodeNotFoundError");
  expect((caught as NodeNotFoundError).code).toBe("node_not_found");
  expect((caught as NodeNotFoundError).access).toBe("read");
  expect(unregisteredSpaceNameFromError(caught)?.spaceName).toBe("credentials");
  expect(calls.registerSpace).toHaveLength(1);
  expect(calls.personalSign).toBe(0);
});

test("signIn stops after 1 retry when a second NodeNotFoundError happens after outcome 'published'", async () => {
  const { web, calls } = await setupOpenKeyClientScenario({
    registerOutcome: "published",
    publishOnRegister: false,
  });

  await expect(web.signIn()).rejects.toMatchObject({ code: "node_not_found" });
  expect(calls.registerSpace).toHaveLength(1);
  expect(calls.approvals).toHaveLength(0);
});

test("external wallet provider without OpenKey does not prompt and rethrows NodeNotFoundError", async () => {
  const ownerKey = nextOwnerKey();
  const owner = privateKeyToAccount(ownerKey);
  await registry.registerWithoutCredentials(ownerKey);

  let personalSignCalls = 0;
  const externalProvider = {
    request: async ({ method, params }: { method: string; params?: unknown[] }) => {
      if (method === "eth_chainId") return "0x1";
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [owner.address];
      if (method === "personal_sign") {
        personalSignCalls += 1;
        const raw = Array.isArray(params) ? String(params[0]) : "";
        return owner.signMessage({ message: raw });
      }
      throw new Error(`Unexpected method ${method}`);
    },
  };

  const web = await require("../dist/index.cjs").TinyCloudWeb.create({
    provider: externalProvider,
    manifest: credentialsManifest,
    tinycloudHosts: [NODE],
    tinycloudRegistryUrl: registry.url.origin,
    autoDiscoverLocalNode: false,
    persistSession: false,
    autoCreateSpace: false,
    autoBootstrapAccount: false,
    ui: false,
  });
  activeWeb = web;

  await expect(web.signIn()).rejects.toMatchObject({ code: "node_not_found" });
  expect(personalSignCalls).toBe(0);
});

test("OpenKey client or OpenKeyProvider with keyType 'EXTERNAL' does not prompt registerSpace and rethrows NodeNotFoundError", async () => {
  const clientScenario = await setupOpenKeyClientScenario({ keyType: "EXTERNAL" });
  await expect(clientScenario.web.signIn()).rejects.toMatchObject({ code: "node_not_found" });
  expect(clientScenario.calls.registerSpace).toHaveLength(0);
  await clientScenario.web.signOut();

  const providerScenario = await setupOpenKeyProviderScenario({ keyType: "EXTERNAL" });
  await expect(providerScenario.web.signIn()).rejects.toMatchObject({ code: "node_not_found" });
  expect(providerScenario.calls.registerSpace).toHaveLength(0);
});

test("OpenKey client with mismatched managed owner address does not prompt registerSpace and rethrows NodeNotFoundError", async () => {
  const otherOwner = privateKeyToAccount(nextOwnerKey());
  const { web, calls } = await setupOpenKeyClientScenario({ authAddressOverride: otherOwner.address });

  await expect(web.signIn()).rejects.toMatchObject({ code: "node_not_found" });
  expect(calls.registerSpace).toHaveLength(0);
});

test("post-sign-in ensureOwnedSpaceHosted recovers from NodeNotFoundError via OpenKey registerSpace and coalesces concurrent calls", async () => {
  const { web, calls, owner } = await setupOpenKeyProviderScenario({
    manifest: applicationsOnlyManifest,
  });
  await web.signIn();
  expect(calls.registerSpace).toHaveLength(0);

  const fetchesBefore = registry.fetchCountFor(owner.address);
  await Promise.all([
    web.ensureOwnedSpaceHosted("credentials"),
    web.ensureOwnedSpaceHosted("credentials"),
  ]);

  expect(calls.registerSpace).toEqual([{ spaceName: "credentials" }]);
  expect(registry.fetchCountFor(owner.address)).toBeGreaterThan(fetchesBefore);
});

test("post-sign-in ensureOwnedSpaceHosted stops after 1 retry when second NodeNotFoundError occurs after 'published'", async () => {
  const { web, calls } = await setupOpenKeyClientScenario({
    manifest: applicationsOnlyManifest,
    registerOutcome: "published",
    publishOnRegister: false,
  });
  await web.signIn();
  expect(calls.registerSpace).toHaveLength(0);

  await expect(web.ensureOwnedSpaceHosted("credentials")).rejects.toMatchObject({ code: "node_not_found" });
  expect(calls.registerSpace).toHaveLength(1);
});

test("post-sign-in ensureOwnedSpaceHosted recovers when signIn used mixed manifest (applications registered, credentials unregistered)", async () => {
  const { web, calls } = await setupOpenKeyProviderScenario({
    manifest: mixedCredentialsManifest,
  });
  await web.signIn();
  expect(calls.registerSpace).toHaveLength(0);

  const spaceId = await web.ensureOwnedSpaceHosted("credentials");
  expect(spaceId).toContain(":credentials");
  expect(calls.registerSpace).toEqual([{ spaceName: "credentials" }]);
});
