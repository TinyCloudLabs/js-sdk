/*
 * Focused coverage for OpenKey session persistence and prompt skipping across restoreSession,
 * restoreSessionWithRenewal, signOut, connectWallet, custom ISessionStorage, and establishOpenKeySession.
 */
import "./support/browserGlobalsShim";
import { signedBrowserSession } from "./fixtures/signed-browser-session";
import { describe, expect, mock, test } from "bun:test";
import { getAddress } from "viem";
import type { ISessionStorage, PermissionEntry, PersistedSessionData } from "@tinycloud/sdk-core";
import type { RuntimePermissionGrantOptions } from "@tinycloud/node-sdk/core";
import { BrowserSessionStorage } from "../src/adapters/BrowserSessionStorage";
import { establishOpenKeySession } from "../src/openkey-session";
import type { TinyCloudWeb as TinyCloudWebType } from "../src/modules/tcw";

const { TinyCloudWeb } = require("../src/modules/tcw") as { TinyCloudWeb: typeof TinyCloudWebType };

const SIGNED_SESSION = await signedBrowserSession();
const ADDRESS = SIGNED_SESSION.address;
const MANIFEST = { app_id: "com.test.app", name: "Test App", icon: "data:image/png;base64,iVBORw0KGgo=", permissions: [] };
const ENTRY: PermissionEntry = { service: "tinycloud.delegation", space: "applications", path: "", actions: ["list"] };
const SIWE = "prepared-siwe";

class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length(): number { return this.items.size; }
  clear(): void { this.items.clear(); }
  getItem(key: string): string | null { return this.items.get(key) ?? null; }
  key(index: number): string | null { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string): void { this.items.delete(key); }
  setItem(key: string, value: string): void { this.items.set(key, value); }
}

function persistedSession(overrides: Partial<PersistedSessionData> = {}): PersistedSessionData {
  return { ...structuredClone(SIGNED_SESSION), ...overrides };
}

function stubNode(persisted: PersistedSessionData) {
  const personalSign = mock(async (_message: string): Promise<string> => "0xwallet");
  const grantRuntimePermissions = mock(async (_entries: PermissionEntry[], options?: RuntimePermissionGrantOptions) => {
    await (options?.signMessage ?? personalSign)(SIWE);
    return [];
  });
  let activeSession:
    | { address: string; chainId: number; sessionKey: string; siwe: string; signature: string }
    | undefined;
  const node = {
    get address(): string | undefined { return activeSession?.address; },
    get session() { return activeSession; },
    get restorableSession() { return activeSession; },
    spaceId: persisted.tinycloudSession?.spaceId,
    hosts: ["https://node.example.test"],
    spaceHosting: "hosted" as const,
    isSessionOnly: false,
    hasRuntimePermissions: () => false,
    getRuntimePermissionDelegations: () => [],
    checkSpaceHosting: mock(async () => undefined),
    grantRuntimePermissions,
    signInWithOpenKey: mock(async () => {
      activeSession = {
        address: persisted.address,
        chainId: persisted.chainId,
        sessionKey: persisted.sessionKey,
        siwe: persisted.siwe,
        signature: persisted.signature,
      };
      return undefined;
    }),
    signIn: mock(async () => {
      activeSession = {
        address: persisted.address,
        chainId: persisted.chainId,
        sessionKey: persisted.sessionKey,
        siwe: persisted.siwe,
        signature: persisted.signature,
      };
      return undefined;
    }),
    restoreSession: mock(async (data: { address: string; chainId: number; siwe: string; signature: string }) => {
      activeSession = {
        address: data.address,
        chainId: data.chainId,
        sessionKey: persisted.sessionKey,
        siwe: data.siwe,
        signature: data.signature,
      };
    }),
    restoreSessionWithRenewal: mock(async (data: { address: string; chainId: number; siwe: string; signature: string }) => {
      activeSession = {
        address: data.address,
        chainId: data.chainId,
        sessionKey: persisted.sessionKey,
        siwe: data.siwe,
        signature: data.signature,
      };
    }),
    signOut: mock(async () => {
      activeSession = undefined;
    }),
    connectSigner: mock(() => undefined),
  };
  return { node, personalSign, grantRuntimePermissions };
}

async function attachStubNode(tcw: TinyCloudWebType, stub: ReturnType<typeof stubNode>) {
  const showModal = mock(async () => ({ approved: true }));
  const state = tcw as unknown as Record<string, unknown>;
  await (state._initPromise as Promise<unknown>);
  state._node = stub.node;
  state._initPromise = Promise.resolve();
  state._testHooks = { showModal };
  return { showModal };
}

describe("BrowserSessionStorage OpenKey side marker", () => {
  test("tracks OpenKey marker by address and signature and clears on signature change, clear, expiry, and corruption", async () => {
    const backend = new MemoryStorage();
    const storage = new BrowserSessionStorage({ storage: backend });
    const session = persistedSession();

    await storage.save(ADDRESS, session);
    expect(storage.isOpenKeySession(ADDRESS, session.signature)).toBe(false);

    storage.markOpenKeySession(ADDRESS, session.signature);
    expect(storage.isOpenKeySession(ADDRESS.toLowerCase(), session.signature)).toBe(true);
    expect(storage.isOpenKeySession(ADDRESS, "0xother")).toBe(false);

    // Same-signature save (e.g., activatedHosts update) preserves the OpenKey marker.
    await storage.save(ADDRESS, { ...session, activatedHosts: ["https://node.example.test"] });
    expect(storage.isOpenKeySession(ADDRESS, session.signature)).toBe(true);

    // Saving a new session with a different signature clears the old OpenKey marker.
    const nextSession = persistedSession({ signature: "0xnext-non-openkey-sig" });
    await storage.save(ADDRESS, nextSession);
    expect(storage.isOpenKeySession(ADDRESS, session.signature)).toBe(false);
    expect(storage.isOpenKeySession(ADDRESS, nextSession.signature)).toBe(false);

    // clear() removes the OpenKey marker.
    storage.markOpenKeySession(ADDRESS, nextSession.signature);
    await storage.clear(ADDRESS);
    expect(storage.isOpenKeySession(ADDRESS, nextSession.signature)).toBe(false);
    expect(backend.length).toBe(0);

    // Expired loadWithStatus cleans up the OpenKey marker too.
    const expired = persistedSession({ expiresAt: new Date(Date.now() - 1_000).toISOString() });
    backend.setItem(`tinycloud:session:${ADDRESS.toLowerCase()}`, JSON.stringify(expired));
    storage.markOpenKeySession(ADDRESS, expired.signature);
    await expect(storage.loadWithStatus(ADDRESS)).resolves.toEqual({ status: "expired", data: null });
    expect(storage.isOpenKeySession(ADDRESS, expired.signature)).toBe(false);
    expect(backend.length).toBe(0);

    // Corrupt loadWithStatus cleans up the OpenKey marker too.
    backend.setItem(`tinycloud:session:${ADDRESS.toLowerCase()}`, "{not-json");
    storage.markOpenKeySession(ADDRESS, session.signature);
    await expect(storage.loadWithStatus(ADDRESS)).resolves.toEqual({ status: "corrupt", data: null });
    expect(backend.length).toBe(0);
  });

  test("storage errors on markOpenKeySession and isOpenKeySession are non-fatal", () => {
    const failing = {
      length: 0,
      clear: () => {},
      key: () => null,
      removeItem: () => {},
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("quota"); },
    } satisfies Storage;
    const storage = new BrowserSessionStorage({ storage: failing });

    expect(() => storage.markOpenKeySession(ADDRESS, "0xsig")).not.toThrow();
    expect(storage.isOpenKeySession(ADDRESS, "0xsig")).toBe(false);
  });
});

describe("TinyCloudWeb restored OpenKey sessions and lifecycle", () => {
  test("OpenKey signIn marks storage so a restored session without config.openkey skips PermissionRequestModal, and signOut clears it", async () => {
    const backend = new MemoryStorage();
    const storage = new BrowserSessionStorage({ storage: backend });
    const session = persistedSession();

    // 1. Sign in on an OpenKey-configured instance.
    const openkeyClient = {
      authorizeTinyCloud: mock(),
      signMessage: mock(async () => ({ signature: "0xopenkey" })),
      lastAuth: { address: ADDRESS, keyId: "key-1", keyType: "MANAGED" },
    };
    const signInTcw = new TinyCloudWeb({
      manifest: MANIFEST,
      sessionStorage: storage,
      ui: false,
      openkey: { client: openkeyClient as never },
    });
    const signInStub = stubNode(session);
    signInStub.node.signInWithOpenKey.mockImplementation(async () => {
      await storage.save(ADDRESS, session);
      await signInStub.node.restoreSession(session);
      return undefined;
    });
    await attachStubNode(signInTcw, signInStub);

    await signInTcw.signIn();
    expect(storage.isOpenKeySession(ADDRESS, session.signature)).toBe(true);

    // 2. Reload onto a fresh TinyCloudWeb with NO config.openkey, NO OpenKey provider, and NO OpenKey signStrategy.
    const restoredTcw = new TinyCloudWeb({
      manifest: MANIFEST,
      sessionStorage: storage,
      ui: false,
    });
    const restoredStub = stubNode(session);
    const { showModal } = await attachStubNode(restoredTcw, restoredStub);

    const restore = await restoredTcw.restoreSession(ADDRESS);
    expect(restore.status).toBe("restored");

    const granted = await restoredTcw.requestPermissions([ENTRY]);
    expect(granted.approved).toBe(true);
    expect(showModal).not.toHaveBeenCalled();
    expect(restoredStub.personalSign).toHaveBeenCalledTimes(1);

    // 3. signOut clears both the persisted OpenKey marker and the in-memory session marker.
    await restoredTcw.signOut();
    expect(storage.isOpenKeySession(ADDRESS, session.signature)).toBe(false);

    // 4. Signing in later with a plain non-OpenKey wallet shows PermissionRequestModal again.
    const walletSession = persistedSession({ signature: "0xwallet-only-sig" });
    const walletTcw = new TinyCloudWeb({
      manifest: MANIFEST,
      sessionStorage: storage,
      ui: false,
      provider: { isMetaMask: true, request: mock(async () => [ADDRESS]) },
    });
    const walletStub = stubNode(walletSession);
    walletStub.node.signIn.mockImplementation(async () => {
      await storage.save(ADDRESS, walletSession);
      await walletStub.node.restoreSession(walletSession);
      return undefined;
    });
    const walletModal = (await attachStubNode(walletTcw, walletStub)).showModal;

    await walletTcw.signIn();
    expect(storage.isOpenKeySession(ADDRESS, walletSession.signature)).toBe(false);
    await walletTcw.requestPermissions([ENTRY]);
    expect(walletModal).toHaveBeenCalledTimes(1);
  });

  test("restoreSessionWithRenewal on an expired persisted OpenKey session without config.openkey skips PermissionRequestModal", async () => {
    const backend = new MemoryStorage();
    const storage = new BrowserSessionStorage({ storage: backend });
    const expired = persistedSession({ expiresAt: new Date(Date.now() - 1_000).toISOString() });
    backend.setItem(`tinycloud:session:${ADDRESS.toLowerCase()}`, JSON.stringify(expired));
    storage.markOpenKeySession(ADDRESS, expired.signature);

    const tcw = new TinyCloudWeb({
      manifest: MANIFEST,
      sessionStorage: storage,
      ui: false,
    });
    const stub = stubNode(expired);
    const { showModal } = await attachStubNode(tcw, stub);

    const restore = await tcw.restoreSessionWithRenewal("owner-signed-lease", ADDRESS);
    expect(restore.status).toBe("restored");

    const result = await tcw.requestPermissions([ENTRY]);
    expect(result.approved).toBe(true);
    expect(showModal).not.toHaveBeenCalled();
  });

  test("clearPersistedSession removes the OpenKey side marker", async () => {
    const backend = new MemoryStorage();
    const storage = new BrowserSessionStorage({ storage: backend });
    const session = persistedSession();
    await storage.save(ADDRESS, session);
    storage.markOpenKeySession(ADDRESS, session.signature);

    const tcw = new TinyCloudWeb({
      manifest: MANIFEST,
      sessionStorage: storage,
      ui: false,
    });
    await attachStubNode(tcw, stubNode(session));

    await tcw.clearPersistedSession(ADDRESS);
    expect(storage.isOpenKeySession(ADDRESS, session.signature)).toBe(false);
  });

  test("custom ISessionStorage without OpenKey marker helpers works cleanly", async () => {
    const session = persistedSession();
    const map = new Map<string, PersistedSessionData>([[ADDRESS.toLowerCase(), session]]);
    const customStorage: ISessionStorage = {
      save: async (address, data) => { map.set(address.toLowerCase(), data); },
      load: async (address) => map.get(address.toLowerCase()) ?? null,
      clear: async (address) => { map.delete(address.toLowerCase()); },
      exists: (address) => map.has(address.toLowerCase()),
      isAvailable: () => true,
    };

    const tcw = new TinyCloudWeb({
      manifest: MANIFEST,
      sessionStorage: customStorage,
      ui: false,
    });
    const stub = stubNode(session);
    const { showModal } = await attachStubNode(tcw, stub);

    const restore = await tcw.restoreSession(ADDRESS);
    expect(restore.status).toBe("restored");

    await tcw.requestPermissions([ENTRY]);
    expect(showModal).toHaveBeenCalledTimes(1);
    await expect(tcw.signOut()).resolves.toBeUndefined();
  });

  test("connectWallet with an OpenKey provider skips PermissionRequestModal while a MetaMask provider keeps it", async () => {
    class OpenKeyProvider {
      request = mock(async () => [ADDRESS]);
    }
    const session = persistedSession();
    const tcw = new TinyCloudWeb({ manifest: MANIFEST, persistSession: false, ui: false });
    const stub = stubNode(session);
    await stub.node.restoreSession(session);
    const { showModal } = await attachStubNode(tcw, stub);

    tcw.connectWallet(new OpenKeyProvider());
    await tcw.requestPermissions([ENTRY]);
    expect(showModal).not.toHaveBeenCalled();

    tcw.connectWallet({ isMetaMask: true, request: mock(async () => [ADDRESS]) } as never);
    await tcw.requestPermissions([ENTRY]);
    expect(showModal).toHaveBeenCalledTimes(1);
  });

  test("client created by establishOpenKeySession skips PermissionRequestModal on requestPermissions", async () => {
    const keyId = "key_personal_1";
    const bytes = new TextEncoder().encode(`coordinationos-openkey-v1:${keyId}`);
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
    const namespace = btoa(String.fromCharCode(...digest))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/u, "")
      .slice(0, 22);
    const coordinationManifest = {
      manifest_version: 1,
      app_id: "xyz.tinycloud.coordinationos",
      name: "CoordinationOS",
      space: "applications",
      prefix: "",
      defaults: false,
      expiry: "1h",
      permissions: [
        {
          service: "tinycloud.kv",
          space: "applications",
          path: `coordinationos/integration/v1/${namespace}/canary`,
          actions: ["get", "put"],
        },
      ],
    };
    const result = await establishOpenKeySession({
      signingEndpoint: "https://openkey.example.test/api/delegate/sign",
      key: { keyId, address: getAddress(ADDRESS), chainId: 1 },
      manifest: coordinationManifest as never,
      origin: "https://coordination.example.test",
      sessionExpirationMs: 3600000,
      sessionStorageKeyPrefix: "coordinationos:tinycloud:session:v1:",
      tinycloud: { ui: false },
      fetch: mock(async () => new Response(JSON.stringify({ approved: true, signature: "0xdelegate" }), { status: 200 })),
    });
    const stub = stubNode(persistedSession());
    await stub.node.restoreSession(persistedSession());
    const { showModal } = await attachStubNode(result.client, stub);

    const perm = await result.client.requestPermissions([ENTRY]);

    expect(perm.approved).toBe(true);
    expect(showModal).not.toHaveBeenCalled();
  });
});
