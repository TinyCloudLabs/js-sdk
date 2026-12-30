/*
 * TC-1805: `TinyCloudWeb.requestPermissions` on a signer-less restored session
 * must fail fast with typed code `WALLET_REQUIRED` BEFORE opening the approval
 * modal, while restored sessions with a wallet provider, `connectWallet(provider)`,
 * `setRuntimePermissionSigner(...)`, or a configured OpenKey client continue
 * working normally.
 */
import "./support/browserGlobalsShim";
import { signedBrowserSession } from "./fixtures/signed-browser-session";
import { afterAll, describe, expect, mock, test } from "bun:test";
import {
  createInMemoryRegistryCacheStore,
  type LocationRecordV2,
  type PermissionEntry,
  type PersistedSessionData,
} from "@tinycloud/sdk-core";
import { NodeWasmBindings } from "../../node-sdk/src/NodeWasmBindings";
import { PrivateKeySigner } from "../../node-sdk/src/signers/PrivateKeySigner";
import { BrowserSessionStorage } from "../src/adapters/BrowserSessionStorage";
import type { TinyCloudWeb as TinyCloudWebType } from "../src/modules/tcw";

const { TinyCloudWeb } = require("../src/modules/tcw") as { TinyCloudWeb: typeof TinyCloudWebType };

const vectors = await Bun.file(
  `${import.meta.dir}/../../sdk-core/test-vectors/registry-v2/registry-v2.json`,
).json() as {
  records: Array<{ id: string; record: LocationRecordV2 }>;
};
const record = vectors.records.find(({ id }) => id === "split-data-and-encryption")!.record;
const OWNER_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const REGISTRY = "https://registry.fixture.invalid";
const box = record.nodes.find(({ did }) => did === record.spaces[0]!.nodes[0]!.did)!;
const ROUTED_SPACE = record.spaces[0]!.space;

const MANIFEST = {
  app_id: "com.test.app",
  name: "Test App",
  icon: "data:image/png;base64,iVBORw0KGgo=",
  permissions: [],
};
const COVERED_ENTRY: PermissionEntry = {
  service: "tinycloud.kv",
  space: "default",
  path: "",
  actions: ["get"],
};
const UNCOVERED_ENTRY: PermissionEntry = {
  service: "tinycloud.kv",
  space: ROUTED_SPACE,
  path: "notes/",
  actions: ["put"],
};

const ownerSigner = new PrivateKeySigner(OWNER_KEY);
const bindings = new NodeWasmBindings();
const persisted: PersistedSessionData = {
  ...(await signedBrowserSession(undefined, OWNER_KEY)),
  tinycloudHosts: [box.url],
};

const originalFetch = globalThis.fetch;
globalThis.fetch = mock(async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (url.origin === REGISTRY) return Response.json({ record });
  if (url.origin === box.url && url.pathname === "/info") {
    return Response.json({
      nodeId: box.did,
      protocol: bindings.protocolVersion(),
      version: "fixture",
      features: [],
    });
  }
  if (url.origin === box.url && url.pathname === "/.well-known/tinycloud/node-keys") {
    return Response.json({ nodeDid: box.did, shareInvitationPublicKey: "A".repeat(43) });
  }
  if (url.origin === box.url && method === "POST" && url.pathname === "/delegate") {
    return Response.json({ cid: "runtime-cid", activated: [ROUTED_SPACE], skipped: [] });
  }
  throw new Error(`Unexpected fixture request: ${method} ${url.href}`);
}) as unknown as typeof fetch;
afterAll(() => {
  globalThis.fetch = originalFetch;
});

function createMemoryStorage(): BrowserSessionStorage {
  const entries = new Map<string, string>();
  return new BrowserSessionStorage({
    storage: {
      get length() { return entries.size; },
      key: (index: number) => [...entries.keys()][index] ?? null,
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => { entries.set(key, value); },
      removeItem: (key: string) => { entries.delete(key); },
      clear: () => entries.clear(),
    },
  });
}

function createWalletProvider() {
  const personalSign = mock(async (message: string) => ownerSigner.signMessage(message));
  const provider = {
    request: async ({ method, params }: { method: string; params?: unknown[] }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [persisted.address];
      if (method === "eth_chainId") return "0x1";
      if (method === "personal_sign") return personalSign(String(params?.[0] ?? ""));
      throw new Error(`Unexpected wallet request: ${method}`);
    },
  };
  return { provider, personalSign };
}

async function createRestoredWeb(extraConfig: Record<string, unknown> = {}) {
  const storage = createMemoryStorage();
  await storage.save(persisted.address, persisted);
  const web = new TinyCloudWeb({
    host: box.url,
    tinycloudRegistryUrl: REGISTRY,
    registryCacheStore: createInMemoryRegistryCacheStore(),
    autoDiscoverLocalNode: false,
    sessionStorage: storage,
    ui: false,
    manifest: MANIFEST,
    ...extraConfig,
  } as never);
  Reflect.set(
    web,
    "wasmBindings",
    Object.assign(new NodeWasmBindings(), { ensureInitialized: async () => undefined }),
  );
  const restore = await web.restoreSession(persisted.address);
  expect(restore.status).toBe("restored");
  const showModal = mock(async () => ({ approved: true }));
  Reflect.set(web, "_testHooks", { showModal });
  return { web, showModal };
}

describe("TinyCloudWeb.requestPermissions on restored sessions (TC-1805)", () => {
  test("signer-less restored session fails fast with WALLET_REQUIRED BEFORE opening the approval modal", async () => {
    const { web, showModal } = await createRestoredWeb();
    expect(web.isSessionOnly).toBe(true);

    const error = await web
      .requestPermissions([UNCOVERED_ENTRY])
      .then(() => undefined, (err: unknown) => err as Error & { code?: string });

    expect(showModal).not.toHaveBeenCalled();
    expect(error).toBeInstanceOf(Error);
    expect(error?.code).toBe("WALLET_REQUIRED");
    expect(error?.message).toContain("connectWallet(provider)");
    expect(error?.message).toContain("setRuntimePermissionSigner");
    expect(error?.message).toContain("OpenKey");
  });

  test("signer-less restored session still succeeds without prompting when permissions are already covered", async () => {
    const { web, showModal } = await createRestoredWeb();
    expect(web.isSessionOnly).toBe(true);

    const result = await web.requestPermissions([COVERED_ENTRY]);

    expect(result.approved).toBe(true);
    expect(showModal).not.toHaveBeenCalled();
  });

  test("restored session constructed with a wallet provider opens the approval modal and grants normally", async () => {
    const { provider, personalSign } = createWalletProvider();
    const { web, showModal } = await createRestoredWeb({ provider });
    expect(web.isSessionOnly).toBe(false);

    const result = await web.requestPermissions([UNCOVERED_ENTRY]);

    expect(result.approved).toBe(true);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(personalSign).toHaveBeenCalledTimes(1);
    expect(web.hasPermissions([UNCOVERED_ENTRY])).toBe(true);
  });

  test("restored session after connectWallet(provider) opens the approval modal and grants normally", async () => {
    const { web, showModal } = await createRestoredWeb();
    const { provider, personalSign } = createWalletProvider();

    web.connectWallet(provider as never);
    expect(web.isSessionOnly).toBe(false);

    const result = await web.requestPermissions([UNCOVERED_ENTRY]);

    expect(result.approved).toBe(true);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(personalSign).toHaveBeenCalledTimes(1);
    expect(web.hasPermissions([UNCOVERED_ENTRY])).toBe(true);
  });

  test("restored session with setRuntimePermissionSigner opens the approval modal and grants normally; clearing it fails fast again", async () => {
    const { web, showModal } = await createRestoredWeb();
    const signMessage = mock((siwe: string) => ownerSigner.signMessage(siwe));

    web.setRuntimePermissionSigner({ signMessage });
    const result = await web.requestPermissions([UNCOVERED_ENTRY]);

    expect(result.approved).toBe(true);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(signMessage).toHaveBeenCalledTimes(1);
    expect(web.hasPermissions([UNCOVERED_ENTRY])).toBe(true);

    // Clearing the runtime signer on a session-only restore returns to fail-fast WALLET_REQUIRED before the modal.
    web.setRuntimePermissionSigner(undefined);
    showModal.mockClear();
    const anotherEntry: PermissionEntry = {
      service: "tinycloud.kv",
      space: ROUTED_SPACE,
      path: "other/",
      actions: ["put"],
    };
    const error = await web
      .requestPermissions([anotherEntry])
      .then(() => undefined, (err: unknown) => err as Error & { code?: string });

    expect(showModal).not.toHaveBeenCalled();
    expect(error?.code).toBe("WALLET_REQUIRED");
  });

  test("restored session with configured OpenKey client skips the SDK modal and grants through OpenKey", async () => {
    const openKeySign = mock(async ({ message }: { message: string; keyId: string }) => ({
      signature: await ownerSigner.signMessage(message),
    }));
    const openkeyClient = {
      authorizeTinyCloud: mock(),
      signMessage: openKeySign,
      lastAuth: { address: persisted.address, keyId: "key-1", keyType: "MANAGED" },
    };

    const { web, showModal } = await createRestoredWeb({
      openkey: { client: openkeyClient },
    });
    expect(web.isSessionOnly).toBe(true);

    const result = await web.requestPermissions([UNCOVERED_ENTRY]);

    expect(result.approved).toBe(true);
    expect(showModal).not.toHaveBeenCalled();
    expect(openKeySign).toHaveBeenCalledTimes(1);
    expect(web.hasPermissions([UNCOVERED_ENTRY])).toBe(true);
  });

  test("restored session with an OpenKey client lacking signMessage and no wallet fails fast with WALLET_REQUIRED before the modal", async () => {
    const { web, showModal } = await createRestoredWeb({
      openkey: { client: { authorizeTinyCloud: mock() } },
    });
    expect(web.isSessionOnly).toBe(true);

    const error = await web
      .requestPermissions([UNCOVERED_ENTRY])
      .then(() => undefined, (err: unknown) => err as Error & { code?: string });

    expect(showModal).not.toHaveBeenCalled();
    expect(error?.code).toBe("WALLET_REQUIRED");
  });
});
