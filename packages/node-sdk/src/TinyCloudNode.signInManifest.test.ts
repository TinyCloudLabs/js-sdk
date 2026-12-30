import "../../operations/test-support/test-bootstrap.mjs";
/**
 * Unit tests for manifest-driven `signIn`.
 *
 * The headline behavior we're verifying: when a manifest is passed in
 * the TinyCloudNode config, `signIn()` resolves it via
 * `resolveManifest` + `manifestAbilitiesUnion` and uses the resulting
 * abilities map as the SIWE recap — instead of the legacy
 * `defaultActions` table.
 *
 * Coverage:
 * - Manifest with own permissions only → recap reflects those entries
 * - Manifest with `delegations[]` → recap covers BOTH the app's caps
 *   AND every delegation target's permissions (the union)
 * - No manifest installed → falls back to `defaultActions` (legacy)
 * - Manifest installed via `setManifest()` post-construction takes
 *   effect on the next signIn
 *
 * The WASM `prepareSession` call is mocked so we can inspect the
 * `abilities` argument directly without standing up a real session.
 */

import { afterAll, describe, expect, mock, spyOn, test } from "bun:test";

import {
  REGISTRY_NOT_FOUND_BODY,
  ownerFullAccess,
  type IWasmBindings,
  type ISessionManager,
  type Manifest,
} from "@tinycloud/sdk-core";

import { TinyCloudNode } from "./TinyCloudNode";
import { NodeWasmBindings } from "./NodeWasmBindings";
import { PrivateKeySigner } from "./signers/PrivateKeySigner";

// ---------------------------------------------------------------------------
// Test fixtures (subset of delegateTo.test.ts; intentionally duplicated to
// keep this file self-contained and easy to read in isolation)
// ---------------------------------------------------------------------------
const registryServer = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "GET" || !/^\/v[12]\/locations\/[^/]+$/.test(url.pathname) || request.headers.has("authorization")) {
      throw new Error(`Unexpected registry fixture request: ${request.method} ${url.pathname}`);
    }
    return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { "Content-Type": "application/json" } });
  },
});
const REGISTRY_URL = registryServer.url.origin;
afterAll(async () => { await registryServer.stop(); });

function registryResponse(input: RequestInfo | URL, init?: RequestInit): Response | undefined {
  const url = new URL(input instanceof Request ? input.url : input);
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (url.origin !== REGISTRY_URL || method !== "GET" || !/^\/v[12]\/locations\/[^/]+$/.test(url.pathname)) return;
  expect(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).has("authorization")).toBe(false);
  return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { "Content-Type": "application/json" } });
}


function makeFakeSessionManager(): ISessionManager {
  // Pre-seed with "default" since that's the key name the
  // TinyCloudNode constructor uses on the WASM side; the real
  // WASM session manager creates it eagerly. Without this, signIn's
  // `renameSessionKeyId("default", keyId)` is a no-op and the
  // subsequent `jwk(keyId)` returns undefined → "Failed to create
  // session key" error.
  const keys = new Set<string>(["default"]);
  return {
    createSessionKey(id: string): string {
      keys.add(id);
      return id;
    },
    replaceSessionKey(_jwk: object, keyId: string): string {
      keys.add(keyId);
      return keyId;
    },
    renameSessionKeyId(oldId: string, newId: string): void {
      if (!keys.has(oldId)) throw new Error(`Key ${oldId} does not exist.`);
      keys.delete(oldId);
      keys.add(newId);
    },
    getDID(keyId: string): string {
      if (!keys.has(keyId)) throw new Error(`Key ${keyId} does not exist.`);
      return `did:key:z6MkTest-${keyId}`;
    },
    jwk(keyId: string): string | undefined {
      if (!keys.has(keyId)) return undefined;
      return JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "test" });
    },
  };
}

// Each fake WASM-bindings instance gets a unique, file-scoped activation
// delegation header (`Bearer signInManifest-<n>`) instead of a constant
// "Bearer fake". The prefix is file-specific — not just "fake-N" — so it
// can't collide with another test file's own counter if bun ever runs
// multiple files in one process. Per-instance uniqueness makes cross-test
// single-flight joins in `activateSessionWithHost`
// (sdk-core/src/space.ts, keyed on host + the full delegation header)
// impossible for this file's sessions: two different headers can never
// coalesce into the same in-flight request. See TC-372.
let signInManifestAuthorizationSeq = 0;

// Tracks the activation Authorization header each fake bindings instance
// will present, so `withFetchResponses` can confirm an incoming
// `POST .../delegate` actually belongs to the test that installed the
// current fetch mock — not a same-shaped request leaked from an earlier
// test's detached account-registry-sync retry.
const expectedActivationAuthorizationByBindings = new WeakMap<IWasmBindings, string>();

function expectedActivationAuthorizationFor(wasm: IWasmBindings): string {
  const authorization = expectedActivationAuthorizationByBindings.get(wasm);
  if (authorization === undefined) {
    throw new Error(
      "expectedActivationAuthorizationFor: these wasm bindings were not created by " +
        "makeFakeWasmBindings, so withFetchResponses has no expected header to match",
    );
  }
  return authorization;
}

function makeFakeWasmBindings(
  overrides: Partial<IWasmBindings> = {},
): IWasmBindings {
  const authorization = `Bearer signInManifest-${++signInManifestAuthorizationSeq}`;
  const base: IWasmBindings = {
    invoke: mock(() => Promise.resolve({} as any)) as any,
    invokeAny: mock(() => Promise.resolve({} as any)) as any,
    prepareSession: mock(() => ({
      siwe: "fake-siwe",
      jwk: { kty: "OKP" },
      spaceId: "space://test",
      verificationMethod: "did:key:z6MkTestSession",
    })),
    completeSessionSetup: mock(() => ({
      delegationHeader: { Authorization: authorization },
      delegationCid: "bafyfake",
      jwk: { kty: "OKP" },
      spaceId: "space://test",
      verificationMethod: "did:key:z6MkTestSession",
    })),
    ensureEip55: (a: string) => a,
    makeSpaceId: (a: string, c: number, p: string) => `tinycloud:pkh:eip155:${c}:${a}:${p}`,
    createDelegation: mock(() => ({})),
    parseRecapFromSiwe: mock(() => [] as any[]),
    generateHostSIWEMessage: mock(() => ""),
    siweToDelegationHeaders: mock(() => ({})),
    protocolVersion: () => 1,
    vault_encrypt: mock(() => new Uint8Array()),
    vault_decrypt: mock(() => new Uint8Array()),
    vault_x25519_from_seed: mock(() => ({
      publicKey: new Uint8Array(),
      privateKey: new Uint8Array(),
    })),
    vault_x25519_dh: mock(() => new Uint8Array()),
    vault_random_bytes: mock(() => new Uint8Array()),
    vault_sha256: mock(() => new Uint8Array()),
    createSessionManager: makeFakeSessionManager,
  };
  const bindings = { ...base, ...overrides };
  expectedActivationAuthorizationByBindings.set(bindings, authorization);
  return bindings;
}

/**
 * Build a TinyCloudNode wired to a fake signer + the supplied wasm.
 *
 * The signer is the minimal duck-typed shape NodeUserAuthorization.signIn
 * needs: getAddress, getChainId, signMessage. We don't reach the network
 * calls (checkNodeInfo, ensureSpaceExists) because we override those via
 * monkey-patching the auth instance after construction.
 *
 * `scheduleAccountRegistrySync` is stubbed to a no-op by default — the same
 * idiom the `bootstrapGate`/`accountRegistrySync` test fixtures already use.
 * A full `signIn()` in this file otherwise ends with a *detached* background
 * registry sync (retries at 250ms/1s/3s) that easily outlives the calling
 * test's own `withFetchResponses` window and leaks into whichever test runs
 * next (TC-372). Pass `{ realRegistrySync: true }` for the one test that
 * asserts on the sync's own effects.
 */
function makeNodeWithSigner(
  wasm: IWasmBindings,
  config: Partial<ConstructorParameters<typeof TinyCloudNode>[0]> = {},
  opts: { realRegistrySync?: boolean } = {},
): TinyCloudNode {
  const fakeSigner = {
    signMessage: async () => "0x" + "ff".repeat(65),
    getAddress: async () => "0x0000000000000000000000000000000000000001",
    getChainId: async () => 1,
  };
  const node = new TinyCloudNode({
    wasmBindings: wasm,
    signer: fakeSigner as any,
    host: "https://tinycloud.test",
    tinycloudRegistryUrl: REGISTRY_URL,
    ...config,
  });
  if (!opts.realRegistrySync) {
    (node as any).scheduleAccountRegistrySync = () => {};
  }
  return node;
}

/**
 * Serve fixed `Response`s to fetch calls made during `fn`, but only to the
 * calls this test actually expects.
 *
 * Every signIn / ensureOwnedSpaceHostedById flow in this file makes at most
 * two kinds of business request, always in this order: an unauthenticated
 * `GET .../info` (checkNodeInfo) and an authenticated `POST .../delegate`
 * (activateSessionWithHost). Two queued responses means [info, activate];
 * one means [activate] alone — every call site below uses one of those two
 * shapes, so the expected sequence can be derived from `responses.length`.
 *
 * Matching is deliberately strict and *positional* rather than "shift the
 * queue for anything that shows up": a leaked fetch from an earlier test's
 * detached account-registry-sync retry (TC-372) must never silently consume
 * this test's queued response — whether it's a differently-shaped request
 * (e.g. a SQL `/invoke` from `indexHasApplicationHash`) or a same-shaped
 * `POST /delegate` whose Authorization header proves it belongs to a
 * *different* session. `expectedAuthorization` is normally
 * `expectedActivationAuthorizationFor(wasm)` for the wasm bindings this
 * test's node was built with (unique per instance — see
 * `makeFakeWasmBindings`); tests that install a delegation header directly
 * (bypassing `completeSessionSetup`) pass the literal string instead.
 *
 * An unmatched request throws synchronously with the URL/method/position it
 * failed to match, rather than falling through to the real network — a leak
 * fails loudly at its source instead of silently hitting the network or
 * stealing a neighboring test's response.
 */
async function withFetchResponses(
  responses: Response[],
  fn: (fetchMock: any) => Promise<void>,
  expectedAuthorization: string,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const expectedSequence: Array<"info" | "delegate"> =
    responses.length >= 2 ? ["info", "delegate"] : ["delegate"];
  let position = 0;

  const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const expectedKind = expectedSequence[position];
    const authorization = new Headers(init?.headers).get("authorization");

    const matches =
      expectedKind === "info"
        ? method === "GET" && url.endsWith("/info")
        : method === "POST" && url.endsWith("/delegate") && authorization === expectedAuthorization;

    if (!matches) {
      throw new Error(
        `unexpected fetch: ${method} ${url} (expected this test's ${expectedKind} ` +
          `request at position ${position}${
            expectedKind === "delegate" ? `, authorization "${authorization}"` : ""
          })`,
      );
    }

    position += 1;
    const response = responses.shift();
    if (!response) {
      throw new Error(`unexpected fetch: ${method} ${url} (response queue already empty)`);
    }
    return response;
  });

  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => registryResponse(input, init) ?? fetchMock(input, init),
    { preconnect: originalFetch.preconnect },
  );
  try {
    await fn(fetchMock);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function withActivationResponses(
  responses: Response[],
  fn: (fetchMock: any) => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  const expectedAuthorization = "Bearer manifest-activation-fixture";
  const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const authorization = new Headers(init?.headers).get("authorization");
    if (authorization !== expectedAuthorization) {
      return originalFetch(input, init);
    }
    if (!url.endsWith("/delegate") || init?.method !== "POST") {
      throw new Error(`unexpected activation fetch: ${url}`);
    }
    const response = responses.shift();
    if (!response) {
      throw new Error("unexpected activation fetch");
    }
    return response;
  });

  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => registryResponse(input, init) ?? fetchMock(input, init),
    { preconnect: originalFetch.preconnect },
  );
  try {
    await fn(fetchMock);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

/**
 * Stub out the post-prepareSession network calls so signIn can complete
 * without contacting a real server. We monkey-patch the inner auth
 * handler's methods directly because they're not part of any public
 * interface — this is a unit test, not an integration test.
 */
function stubAuthNetworkCalls(node: TinyCloudNode): void {
  const auth = (node as any).auth;
  if (!auth) throw new Error("expected auth handler to be present");
  // checkNodeInfo is imported at module level inside NodeUserAuthorization;
  // we can't easily replace it. Instead we replace the methods that wrap
  // it: ensureSpaceExists is the post-signIn hook, and the import call
  // happens via `checkNodeInfo(this.tinycloudHosts[0], ...)` which we
  // intercept by overriding the `tinycloudHosts` array via reflection.
  // Simpler: replace `signIn` with a thin wrapper that catches the
  // post-prepareSession network errors. But the cleanest approach is
  // to mock the global fetch the WASM/server layer uses.
  //
  // Replace ensureSpaceExists with a no-op so we don't hit
  // activateSessionWithHost. checkNodeInfo is already mockable via the
  // global fetch which Bun's test runner doesn't intercept by default.
  // We'll instead just stub the entire auth.ensureSpaceExists.
  auth.ensureSpaceExists = async () => {};
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TinyCloudNode.signIn — manifest-driven recap", () => {
  test("sign-in ensures only declared creatable key paths when named keys are available", async () => {
    const wasm = makeFakeWasmBindings();
    const node = makeNodeWithSigner(wasm, {
      autoBootstrapAccount: false, includeAccountRegistryPermissions: false,
      domain: "healthlog.tinycloud.xyz",
      manifest: {
        app_id: "billing", keys_app_id: "xyz.tinycloud.healthlog", name: "Healthlog",
        defaults: false, includePublicSpace: false,
        keys: [
          { path: "apps/xyz.tinycloud.healthlog/token", abilities: ["key.create", "decrypt"] },
          { path: "apps/xyz.tinycloud.healthlog/read-only", abilities: ["decrypt"] },
          { prefix: "apps/xyz.tinycloud.healthlog/", abilities: ["key.create", "decrypt"] },
        ],
      },
    });
    const auth = (node as any).auth;
    auth.refreshNodeInfo = async () => { auth._nodeFeatures = ["encryption-named-keys-v1"]; };
    auth.ensureSpaceExists = async () => {};
    const ensureKey = mock(async () => ({}));
    Object.defineProperty(node, "keys", { get: () => ({ ensureKey }) });

    await node.signIn();

    expect(ensureKey).toHaveBeenCalledTimes(1);
    expect(ensureKey).toHaveBeenCalledWith("apps/xyz.tinycloud.healthlog/token");
  });

  test("sign-in keeps key declarations inactive when named keys are unavailable", async () => {
    const node = makeNodeWithSigner(makeFakeWasmBindings(), {
      autoBootstrapAccount: false, includeAccountRegistryPermissions: false,
      manifest: { app_id: "billing", name: "Billing", defaults: false, includePublicSpace: false,
        keys: [{ path: "apps/billing/token", abilities: ["key.create", "decrypt"] }] },
    });
    const auth = (node as any).auth;
    auth.refreshNodeInfo = async () => { auth._nodeFeatures = []; };
    auth.ensureSpaceExists = async () => {};
    const ensureKey = mock(async () => ({}));
    Object.defineProperty(node, "keys", { get: () => ({ ensureKey }) });

    await node.signIn();

    expect(ensureKey).not.toHaveBeenCalled();
    expect(node.keysUnavailable).toEqual(["apps/billing/token"]);
  });

  test("key-path encryption permissions are refused before sign-in", async () => {
    const wasm = makeFakeWasmBindings();
    const owner = "did:pkh:eip155:1:0x0000000000000000000000000000000000000001";
    const node = makeNodeWithSigner(wasm, {
      autoBootstrapAccount: false, includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "billing", name: "Billing", defaults: false, includePublicSpace: false,
        permissions: [{ service: "tinycloud.encryption",
          path: `urn:tinycloud:encryption:${owner}:default/apps/billing/token`, actions: ["decrypt"] }],
      },
    });
    const auth = (node as any).auth;
    auth.refreshNodeInfo = async () => { auth._nodeFeatures = ["encryption-named-keys-v1"]; };
    auth.ensureSpaceExists = async () => {};
    const ensureNetwork = mock(async () => ({}));
    (node as any).ensureEncryptionNetwork = ensureNetwork;

    await expect(node.signIn()).rejects.toThrow("named keys go in manifest.keys");
    expect(ensureNetwork).not.toHaveBeenCalled();
  });

  test("failed key setup keeps the signed-in session and reports the path", async () => {
    const warnings: string[] = [];
    const node = makeNodeWithSigner(makeFakeWasmBindings(), {
      autoBootstrapAccount: false, includeAccountRegistryPermissions: false,
      domain: "billing.tinycloud.xyz",
      manifest: { app_id: "xyz.tinycloud.billing", name: "Billing", defaults: false,
        keys: [{ path: "apps/xyz.tinycloud.billing/token", abilities: ["key.create"] }] },
      notificationHandler: { success: () => {}, error: () => {}, warning: (message) => { warnings.push(message); } },
    });
    const auth = (node as any).auth;
    auth.refreshNodeInfo = async () => { auth._nodeFeatures = ["encryption-named-keys-v1"]; };
    auth.ensureSpaceExists = async () => {};
    Object.defineProperty(node, "keys", { get: () => ({ ensureKey: async () => {
      throw Object.assign(new Error("key unavailable"), { code: "KEY_UNAVAILABLE" });
    } }) });

    await node.signIn();

    expect(node.session).toBeDefined();
    expect(node.keysUnavailable).toEqual(["apps/xyz.tinycloud.billing/token"]);
    expect(warnings.some((message) => message.includes("apps/xyz.tinycloud.billing/token"))).toBe(true);
    expect(warnings.some((message) => message.includes("(KEY_UNAVAILABLE)"))).toBe(true);
  });

  test("localhost omits manifest keys and completes sign-in", async () => {
    const node = makeNodeWithSigner(makeFakeWasmBindings(), {
      autoBootstrapAccount: false, includeAccountRegistryPermissions: false,
      domain: "localhost",
      manifest: { app_id: "xyz.tinycloud.billing", name: "Billing", defaults: false,
        keys: [{ path: "apps/xyz.tinycloud.billing/token", abilities: ["key.create"] }] },
    });
    const auth = (node as any).auth;
    auth.refreshNodeInfo = async () => { auth._nodeFeatures = ["encryption-named-keys-v1"]; };
    auth.ensureSpaceExists = async () => {};
    const ensureKey = mock(async () => ({}));
    Object.defineProperty(node, "keys", { get: () => ({ ensureKey }) });

    await node.signIn();

    expect(node.session).toBeDefined();
    expect(node.keysUnavailable).toEqual(["apps/xyz.tinycloud.billing/token"]);
    expect(ensureKey).not.toHaveBeenCalled();
  });

  test("network sign-in without replication does not inspect absent replica SIWE metadata", async () => {
    const wasm = makeFakeWasmBindings({
      prepareSession: mock((params: Record<string, unknown>) => ({
        jwk: params.jwk,
        spaceId: params.spaceId,
        verificationMethod: "did:key:z6MkTestSession",
      })) as never,
    });
    const node = makeNodeWithSigner(wasm, {
      autoBootstrapAccount: false,
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "xyz.tinycloud.feed.host",
        name: "Feed Host",
        defaults: false,
        permissions: [],
      },
    });
    await withFetchResponses(
      [
        new Response(JSON.stringify({ protocol: 1, version: "test", features: [], nodeId: "did:key:z6MkNode" }), {
          status: 200, headers: { "Content-Type": "application/json" },
        }),
        new Response(JSON.stringify({ activated: ["space://test"], skipped: [] }), {
          status: 200, headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => { await node.signIn(); },
      expectedActivationAuthorizationFor(wasm),
    );
    expect(node.address).toBe("0x0000000000000000000000000000000000000001");
    expect(node.replication).toBeUndefined();
  });

  test("sessionDid follows the active key across repeated signIn calls", async () => {
    const wasm = makeFakeWasmBindings();
    const node = makeNodeWithSigner(wasm, {
      autoBootstrapAccount: false,
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "xyz.tinycloud.feed.host",
        name: "Feed Host",
        defaults: false,
        permissions: [],
      },
    });

    await withFetchResponses(
      [
        new Response(
          JSON.stringify({
            protocol: 1,
            version: "test",
            features: [],
            nodeId: "did:key:z6MkNode",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
        new Response(JSON.stringify({ activated: ["space://test"], skipped: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => {
        await node.signIn();
      },
      expectedActivationAuthorizationFor(wasm),
    );

    const firstKeyId = node.session?.sessionKey;
    expect(firstKeyId).toStartWith("session-");
    expect(node.sessionDid).toBe(`did:key:z6MkTest-${firstKeyId}`);
    const capturedEncryption = node.encryption;

    await new Promise((resolve) => setTimeout(resolve, 2));
    await withFetchResponses(
      [
        new Response(
          JSON.stringify({
            protocol: 1,
            version: "test",
            features: [],
            nodeId: "did:key:z6MkNode",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
        new Response(JSON.stringify({ activated: ["space://test"], skipped: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => {
        await node.signIn();
      },
      expectedActivationAuthorizationFor(wasm),
    );

    const secondKeyId = node.session?.sessionKey;
    expect(secondKeyId).toStartWith("session-");
    expect(secondKeyId).not.toBe(firstKeyId);
    expect(node.sessionDid).toBe(`did:key:z6MkTest-${secondKeyId}`);
    await expect((capturedEncryption as any).config.node.fetchByNetworkId(
      "urn:tinycloud:encryption:did:key:z6MkTest:default",
    )).rejects.toThrow("Service graph has been retired");
    await expect((capturedEncryption as any).config.signer.signDecryptInvocation({
      targetNode: "did:key:z6MkNode",
      networkId: "urn:tinycloud:encryption:did:key:z6MkTest:default",
      body: {},
      facts: [],
    })).rejects.toThrow("Service graph has been retired");
  });

  test("rejects captured encryption discovery after a later wallet sign-in retires its graph", async () => {
    const originalFetch = globalThis.fetch;
    let discoveryRequested = false;
    let requestSignal: AbortSignal | undefined;
    let releaseDiscovery!: (response: Response) => void;
    let markDiscoveryStarted!: () => void;
    const discoveryStarted = new Promise<void>((resolve) => { markDiscoveryStarted = resolve; });
    const info = () => new Response(JSON.stringify({
      protocol: 1,
      version: "test",
      features: [],
      nodeId: "did:key:z6MkNode",
    }), { status: 200, headers: { "Content-Type": "application/json" } });
    const activation = () => new Response(JSON.stringify({
      activated: ["space://test"],
      skipped: [],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
    globalThis.fetch = mock((url: string, init?: RequestInit) => {
      const metadata = registryResponse(url, init);
      if (metadata) return Promise.resolve(metadata);
      if (url.includes("/encryption/networks/")) {
        if (discoveryRequested) return Promise.resolve(new Response(null, { status: 404 }));
        discoveryRequested = true;
        requestSignal = init?.signal;
        markDiscoveryStarted();
        return new Promise<Response>((resolve) => { releaseDiscovery = resolve; });
      }
      if (url.includes("/info")) return Promise.resolve(info());
      return Promise.resolve(activation());
    }) as typeof fetch;

    try {
      const node = makeNodeWithSigner(makeFakeWasmBindings(), {
        autoBootstrapAccount: false,
        includeAccountRegistryPermissions: false,
        manifest: {
          app_id: "xyz.tinycloud.feed.host",
          name: "Feed Host",
          defaults: false,
          permissions: [],
        },
      });
      await node.signIn();

      const captured = node.encryption;
      const networkId = "urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000001:network";
      const inFlight = captured.discoverNetwork(
        networkId,
      );
      await discoveryStarted;

      await node.signIn();
      expect(requestSignal?.aborted).toBe(true);
      releaseDiscovery(new Response(null, { status: 404 }));

      await expect(inFlight).rejects.toThrow("Service graph has been retired");
      await expect(captured.discoverNetwork(
        networkId,
      )).rejects.toThrow("Service graph has been retired");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  test("no manifest → uses defaultActions (legacy fallback)", async () => {
    const prepareSessionSpy = mock((cfg: any) => ({
      siwe: "fake-siwe",
      jwk: cfg.jwk,
      spaceId: cfg.spaceId,
      verificationMethod: "did:key:z6MkTestSession",
    }));
    const wasm = makeFakeWasmBindings({
      prepareSession: prepareSessionSpy as any,
    });

    const node = makeNodeWithSigner(wasm, ownerFullAccess());
    stubAuthNetworkCalls(node);

    // Replace checkNodeInfo via the global fetch — the simplest path
    // is to override the prototype method on the auth handler.
    const auth = (node as any).auth;
    const originalSignIn = auth.signIn.bind(auth);
    auth.signIn = async () => {
      // Reach into the auth's `wasm.prepareSession` path by simulating
      // just the part we need to assert: call signIn but stub out the
      // network bits via a try/catch that swallows the post-prepareSession
      // errors. We rebuild the assertions on the prepareSession spy.
      try {
        return await originalSignIn();
      } catch {
        // checkNodeInfo network failure is expected in unit-test mode;
        // we already captured what we care about via prepareSessionSpy.
        return undefined as any;
      }
    };

    await auth.signIn();

    expect(prepareSessionSpy).toHaveBeenCalled();
    const cfg = (prepareSessionSpy as any).mock.calls[0][0];
    // defaultActions table: kv/sql/duckdb/capabilities/hooks under "" path
    expect(cfg.abilities).toBeDefined();
    expect(Object.keys(cfg.abilities).sort()).toEqual([
      "capabilities",
      "duckdb",
      "hooks",
      "kv",
      "sql",
    ]);
    // Empty path means "no path segment" — same convention as the
    // legacy default table.
    expect(cfg.abilities.kv).toHaveProperty("");
    expect(cfg.abilities.kv[""]).toContain("tinycloud.kv/get");
    expect(cfg.abilities.sql[""]).toContain("tinycloud.sql/schema");
    expect(cfg.spaceAbilities[cfg.spaceId]).toEqual(cfg.abilities);
    const secretsSpaceId = Object.keys(cfg.spaceAbilities).find((spaceId) =>
      spaceId.endsWith(":secrets"),
    );
    expect(secretsSpaceId).toBeDefined();
    expect(cfg.spaceAbilities[secretsSpaceId!].kv["vault/secrets/"]).toContain(
      "tinycloud.kv/get",
    );
    const accountSpaceId = Object.keys(cfg.spaceAbilities).find((spaceId) =>
      spaceId.endsWith(":account"),
    );
    expect(accountSpaceId).toBeDefined();
    expect(cfg.spaceAbilities[accountSpaceId!]).toEqual({
      kv: {
        "applications/": [
          "tinycloud.kv/get",
          "tinycloud.kv/put",
          "tinycloud.kv/list",
        ],
        "spaces/": [
          "tinycloud.kv/get",
          "tinycloud.kv/put",
          "tinycloud.kv/list",
        ],
        "system/bootstrap/complete": ["tinycloud.kv/get", "tinycloud.kv/put"],
      },
      delegation: {
        "": ["tinycloud.delegation/list"],
      },
      sql: {
        account: [
          "tinycloud.sql/read",
          "tinycloud.sql/write",
          "tinycloud.sql/schema",
        ],
      },
      capabilities: {
        "": ["tinycloud.capabilities/read"],
      },
    });
  });

  test("manifest with app permissions → recap reflects manifest", async () => {
    const prepareSessionSpy = mock((cfg: any) => ({
      siwe: "fake-siwe",
      jwk: cfg.jwk,
      spaceId: cfg.spaceId,
      verificationMethod: "did:key:z6MkTestSession",
    }));
    const wasm = makeFakeWasmBindings({
      prepareSession: prepareSessionSpy as any,
    });

    const manifest: Manifest = {
      app_id: "com.listen.app",
      name: "Listen",
      // Standard tier defaults: kv/sql/capabilities under the
      // manifest prefix. No DuckDB. No hooks.
      defaults: true,
    };

    const node = makeNodeWithSigner(wasm, {
      manifest,
      includeAccountRegistryPermissions: false,
    });
    stubAuthNetworkCalls(node);

    const auth = (node as any).auth;
    try {
      await auth.signIn();
    } catch {
      /* checkNodeInfo network call expected to fail in unit-test mode */
    }

    expect(prepareSessionSpy).toHaveBeenCalled();
    const cfg = (prepareSessionSpy as any).mock.calls[0][0];
    expect(cfg.spaceId).toBe(
      "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:applications",
    );

    // Manifest standard tier produces kv + sql + capabilities entries,
    // each scoped to the manifest prefix path "com.listen.app/".
    // No DuckDB (only "all" tier includes it). No hooks (not in defaults).
    expect(Object.keys(cfg.abilities).sort()).toEqual([
      "capabilities",
      "kv",
      "sql",
    ]);
    expect(cfg.abilities.kv).toEqual({
      "com.listen.app/": [
        "tinycloud.kv/get",
        "tinycloud.kv/put",
        "tinycloud.kv/del",
        "tinycloud.kv/list",
        "tinycloud.kv/metadata",
      ],
    });
    expect(cfg.abilities.sql).toEqual({
      "com.listen.app/": ["tinycloud.sql/read", "tinycloud.sql/write"],
    });
    expect(cfg.abilities.capabilities).toEqual({
      "": ["tinycloud.capabilities/read"],
    });
  });

  test("manifest sign-in includes account registry permission by default", async () => {
    const prepareSessionSpy = mock((cfg: any) => ({
      siwe: "fake-siwe",
      jwk: cfg.jwk,
      spaceId: cfg.spaceId,
      verificationMethod: "did:key:z6MkTestSession",
    }));
    const wasm = makeFakeWasmBindings({
      prepareSession: prepareSessionSpy as any,
    });

    const node = makeNodeWithSigner(wasm, {
      manifest: {
        app_id: "com.listen.app",
        name: "Listen",
        defaults: false,
      },
    });
    stubAuthNetworkCalls(node);

    const auth = (node as any).auth;
    try {
      await auth.signIn();
    } catch {
      /* network failure expected */
    }

    const cfg = (prepareSessionSpy as any).mock.calls[0][0];
    expect(cfg.spaceAbilities).toEqual({
      "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:account": {
        capabilities: {
          "": ["tinycloud.capabilities/read"],
        },
        delegation: {
          "": ["tinycloud.delegation/list"],
        },
        kv: {
          "applications/": [
            "tinycloud.kv/get",
            "tinycloud.kv/put",
            "tinycloud.kv/list",
          ],
          "spaces/": [
            "tinycloud.kv/get",
            "tinycloud.kv/put",
            "tinycloud.kv/list",
          ],
          "system/bootstrap/complete": [
            "tinycloud.kv/get",
            "tinycloud.kv/put",
          ],
        },
        sql: {
          account: [
            "tinycloud.sql/read",
            "tinycloud.sql/write",
            "tinycloud.sql/schema",
          ],
        },
      },
    });
  });

  test("explicit false preserves caller-supplied account capabilityRequest resources", async () => {
    const prepareSessionSpy = mock((cfg: any) => ({
      siwe: "fake-siwe",
      jwk: cfg.jwk,
      spaceId: cfg.spaceId,
      verificationMethod: "did:key:z6MkTestSession",
    }));
    const wasm = makeFakeWasmBindings({
      prepareSession: prepareSessionSpy as any,
    });

    const node = makeNodeWithSigner(wasm, {
      includeAccountRegistryPermissions: false,
      capabilityRequest: {
        manifests: [],
        resources: [{
          service: "tinycloud.kv",
          space: "account",
          path: "caller-owned",
          actions: ["tinycloud.kv/get"],
        }],
        delegationTargets: [],
        registryRecords: [],
        expiryMs: 60_000,
        includePublicSpace: false,
      },
    });
    stubAuthNetworkCalls(node);

    const auth = (node as any).auth;
    try {
      await auth.signIn();
    } catch {
      /* network failure expected */
    }

    const cfg = (prepareSessionSpy as any).mock.calls[0][0];
    const accountSpaceId = Object.keys(cfg.spaceAbilities).find((spaceId) =>
      spaceId.endsWith(":account"),
    );
    expect(accountSpaceId).toBeDefined();
    expect(cfg.spaceAbilities[accountSpaceId!]).toEqual({
      kv: {
        "caller-owned": ["tinycloud.kv/get"],
      },
    });
  });

  test("manifest secrets shorthand is scoped to the secrets space", async () => {
    const prepareSessionSpy = mock((cfg: any) => ({
      siwe: "fake-siwe",
      jwk: cfg.jwk,
      spaceId: cfg.spaceId,
      verificationMethod: "did:key:z6MkTestSession",
    }));
    const wasm = makeFakeWasmBindings({
      prepareSession: prepareSessionSpy as any,
    });

    const node = makeNodeWithSigner(wasm, {
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "com.listen.app",
        name: "Listen",
        defaults: false,
        secrets: {
          ANTHROPIC_API_KEY: true,
        },
      },
    });
    stubAuthNetworkCalls(node);

    const auth = (node as any).auth;
    auth.refreshNodeInfo = async () => { auth._nodeFeatures = ["encryption-named-keys-v1"]; };
    await auth.signIn();

    const cfg = (prepareSessionSpy as any).mock.calls[0][0];
    expect(cfg.rawAbilities).toEqual({
      "urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000001:default/secrets/anthropic_api_key": ["tinycloud.encryption/decrypt"],
    });
    expect(cfg.spaceAbilities).toEqual({
      "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:secrets": {
        capabilities: {
          "": ["tinycloud.capabilities/read"],
        },
        kv: {
          "vault/secrets/ANTHROPIC_API_KEY": ["tinycloud.kv/get"],
        },
      },
    });
    expect(cfg.spaceId).toBe(
      "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:secrets",
    );
  });

  test("signIn adds a create grant and ensures requested owner encryption networks exist", async () => {
    const networkId =
      "urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";
    const wasm = makeFakeWasmBindings();
    const node = makeNodeWithSigner(wasm, {
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "com.listen.app",
        name: "Listen",
        defaults: false,
        permissions: [
          {
            service: "tinycloud.encryption",
            path: networkId,
            actions: ["decrypt"],
          },
        ],
      },
    });
    const ensureEncryptionNetwork = mock(async () => ({
      networkId,
      name: "default",
      ownerDid: "did:pkh:eip155:1:0x0000000000000000000000000000000000000001",
      threshold: { n: 1, t: 1 },
      participants: [],
      publicEncryptionKey: "",
      state: "active",
      createdAt: new Date().toISOString(),
    }));
    (node as any).ensureEncryptionNetwork = ensureEncryptionNetwork;

    await withFetchResponses(
      [
        new Response(
          JSON.stringify({
            protocol: 1,
            version: "test",
            features: ["encryption"],
            nodeId: "did:key:z6MkNode",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
        new Response(JSON.stringify({ activated: ["space://test"], skipped: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => {
        await node.signIn();
      },
      expectedActivationAuthorizationFor(wasm),
    );

    expect(ensureEncryptionNetwork).toHaveBeenCalledTimes(1);
    expect(ensureEncryptionNetwork).toHaveBeenCalledWith(networkId);
    expect((wasm.prepareSession as any).mock.calls[0][0].rawAbilities).toEqual({
      [networkId]: [
        "tinycloud.encryption/decrypt",
        "tinycloud.encryption/network.create",
      ],
    });
  });

  /**
   * Narrow property: signIn's *implicit* create-grant synthesis (the
   * `didPrincipalMatches` owner check in
   * NodeUserAuthorization.resolveSignInCapabilities, guarded again by the
   * same check in TinyCloudNode.ensureRequestedEncryptionNetworks before
   * ensureEncryptionNetwork runs) does not auto-add
   * `tinycloud.encryption/network.create` for a network owned by someone
   * else.
   *
   * This does NOT prove the broader "signIn never composes a foreign
   * network.create" invariant. An explicitly-requested foreign
   * `network.create` permission is copied into `rawAbilities` before either
   * owner guard runs (both guards only gate the *implicit* add), and
   * manifests can request `network.create` explicitly — that path is
   * untested here and tracked separately as TC-391.
   */
  test("signIn does not add a create grant for another owner's encryption network", async () => {
    const networkId =
      "urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000002:default";
    const wasm = makeFakeWasmBindings();
    const node = makeNodeWithSigner(wasm, {
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "com.listen.app",
        name: "Listen",
        defaults: false,
        permissions: [
          {
            service: "tinycloud.encryption",
            path: networkId,
            actions: ["decrypt"],
          },
        ],
      },
    });
    const ensureEncryptionNetwork = mock(async () => {
      throw new Error("should not create another owner's network");
    });
    (node as any).ensureEncryptionNetwork = ensureEncryptionNetwork;

    await withFetchResponses(
      [
        new Response(
          JSON.stringify({
            protocol: 1,
            version: "test",
            features: ["encryption"],
            nodeId: "did:key:z6MkNode",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
        new Response(JSON.stringify({ activated: ["space://test"], skipped: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => {
        await node.signIn();
      },
      expectedActivationAuthorizationFor(wasm),
    );

    expect(ensureEncryptionNetwork).not.toHaveBeenCalled();
    expect((wasm.prepareSession as any).mock.calls[0][0].rawAbilities).toEqual({
      [networkId]: ["tinycloud.encryption/decrypt"],
    });
  });

  test("paste sign-in preserves share key-prefix decrypt without requesting network creation", async () => {
    const networkId =
      "urn:tinycloud:encryption:did:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";
    const keyPrefix = `${networkId}/share/`;
    const wasm = makeFakeWasmBindings();
    const node = makeNodeWithSigner(wasm, {
      includeAccountRegistryPermissions: false,
      manifest: {
        app_id: "com.tinycloud.share-publishing",
        name: "Share publishing",
        defaults: false,
        permissions: [
          { service: "tinycloud.encryption", path: keyPrefix, actions: ["decrypt"] },
        ],
      },
    });
    const ensureEncryptionNetwork = mock(async () => {
      throw new Error("path-scoped grant must not create a network");
    });
    (node as any).ensureEncryptionNetwork = ensureEncryptionNetwork;

    await withFetchResponses(
      [
        new Response(JSON.stringify({
          protocol: 1,
          version: "test",
          features: ["encryption"],
          nodeId: "did:key:z6MkNode",
        }), { status: 200, headers: { "Content-Type": "application/json" } }),
        new Response(JSON.stringify({ activated: ["space://test"], skipped: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => {
        await node.signIn();
      },
      expectedActivationAuthorizationFor(wasm),
    );

    expect(ensureEncryptionNetwork).not.toHaveBeenCalled();
    expect((wasm.prepareSession as any).mock.calls[0][0].rawAbilities).toEqual({
      [keyPrefix]: ["tinycloud.encryption/decrypt"],
    });
  });

  test("manifest registry write does not re-host existing account space", async () => {
    const node = makeNodeWithSigner(makeFakeWasmBindings());
    const auth = (node as any).auth;
    auth._tinyCloudSession = {
      delegationHeader: { Authorization: "Bearer fake" },
      address: "0x0000000000000000000000000000000000000001",
      chainId: 1,
      spaceId: "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:account",
    };
    auth.hostOwnedSpaceResult = mock(async () => ({ success: true, status: 200 }));

    await withFetchResponses(
      [
        new Response(JSON.stringify({ activated: ["space://test"], skipped: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => {
        await (node as any).ensureOwnedSpaceHostedById(
          "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:account",
        );
      },
      // This test bypasses completeSessionSetup and installs the delegation
      // header directly, so the expected header is this literal rather than
      // expectedActivationAuthorizationFor(wasm).
      "Bearer fake",
    );

    expect(auth.hostOwnedSpaceResult).not.toHaveBeenCalled();
  });

  test("manifest registry write hosts account space only when activation skips it", async () => {
    const accountSpaceId =
      "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:account";
    const node = makeNodeWithSigner(makeFakeWasmBindings());
    const auth = (node as any).auth;
    auth._tinyCloudSession = {
      delegationHeader: { Authorization: "Bearer manifest-activation-fixture" },
      address: "0x0000000000000000000000000000000000000001",
      chainId: 1,
      spaceId: accountSpaceId,
    };
    auth.hostOwnedSpaceResult = mock(async () => ({ success: true, status: 200 }));

    await withActivationResponses(
      [
        new Response(JSON.stringify({ activated: [], skipped: [accountSpaceId] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
        new Response(JSON.stringify({ activated: [accountSpaceId], skipped: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => {
        await (node as any).ensureOwnedSpaceHostedById(accountSpaceId);
      },
    );

    expect(auth.hostOwnedSpaceResult).toHaveBeenCalledTimes(1);
    expect(auth.hostOwnedSpaceResult).toHaveBeenCalledWith(accountSpaceId, undefined, expect.any(AbortSignal));
  });

  test("signIn writes manifest records into the account applications registry", async () => {
    const manifest: Manifest = {
      app_id: "com.listen.app",
      name: "Listen",
      description: "Conversation memory",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          space: "applications",
          path: "com.listen.app/",
          actions: ["get", "list"],
        },
      ],
    };
    const wasm = new NodeWasmBindings();
    const signer = new PrivateKeySigner("11".repeat(32));
    const nodeKeys = wasm.createSessionManager();
    nodeKeys.createSessionKey("manifest-node");
    const nodeDid = nodeKeys.getDID("manifest-node");
    // This is the one test in the file that asserts on the account-registry
    // sync's own effects, so it opts back into the real (non-stubbed)
    // scheduleAccountRegistrySync — see makeNodeWithSigner.
    const node = makeNodeWithSigner(wasm, {
      manifest,
      signer,
      autoBootstrapAccount: true,
    }, { realRegistrySync: true });
    Reflect.set(node, "bootstrapAccountIfNeeded", async () => false);
    const accountSpaceId = wasm.makeSpaceId(await signer.getAddress(), await signer.getChainId(), "account");
    const ensureOwnedSpaceHostedById = mock(async () => {});
    const kvPaths: string[] = [];
    const originalInvoke = wasm.invoke.bind(wasm);
    wasm.invoke = (session, service, path, action, facts) => {
      if (service === "kv") kvPaths.push(path);
      return originalInvoke(session, service, path, action, facts);
    };
    const writes: Array<{ url: string; body: Record<string, unknown> }> = [];
    const sqlRequests: Array<Record<string, unknown>> = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const metadata = registryResponse(input, init);
      if (metadata) return metadata;
      if (url.endsWith("/info")) {
        return Response.json({ protocol: 1, version: "test", features: [], nodeId: nodeDid });
      }
      if (url.endsWith("/delegate")) {
        return Response.json({ activated: [accountSpaceId], skipped: [] });
      }
      const body = await new Response(init?.body ?? "{}").json() as Record<string, unknown>;
      if (typeof body.action === "string") sqlRequests.push(body);
      if (body.app_id === manifest.app_id) writes.push({ url, body });
      return Response.json({ columns: [], rows: [], rowCount: 0, changes: 1, results: [] });
    }) as unknown as typeof fetch;
    Reflect.set(node, "ensureOwnedSpaceHostedById", ensureOwnedSpaceHostedById);

    try {
      await node.signIn();
      await node.waitForAccountRegistrySync();
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(ensureOwnedSpaceHostedById).toHaveBeenCalledWith(
      accountSpaceId,
      expect.any(AbortSignal),
    );
    expect(writes).toHaveLength(1);
    expect(writes[0]?.url).toBe("https://tinycloud.test/invoke");
    expect(writes[0]?.body).toMatchObject({
      app_id: "com.listen.app",
      manifests: [manifest],
      manifest_hash: expect.any(String),
      updated_at: expect.any(String),
    });
    expect(kvPaths).toContain("applications/com.listen.app");
    expect(sqlRequests.some(
      (request) => request.action !== "query" && JSON.stringify(request).includes("applications"),
    )).toBe(true);
    expect(sqlRequests.some(
      (request) => request.action !== "query" && JSON.stringify(request).includes("application_state"),
    )).toBe(true);
    expect(JSON.stringify(sqlRequests.filter(
      (request) => request.action !== "query",
    ))).toContain("com.listen.app");
  });

  test("multiple manifests → recap unions app caps + delegation caps", async () => {
    // This is the headline test for the listen use case: an app
    // declares its own permissions AND a backend delegation target,
    // and the resulting SIWE recap covers both so the session key
    // can later issue the backend delegation without a wallet
    // prompt.
    const prepareSessionSpy = mock((cfg: any) => ({
      siwe: "fake-siwe",
      jwk: cfg.jwk,
      spaceId: cfg.spaceId,
      verificationMethod: "did:key:z6MkTestSession",
    }));
    const wasm = makeFakeWasmBindings({
      prepareSession: prepareSessionSpy as any,
    });

    const appManifest: Manifest = {
      app_id: "com.listen.app",
      name: "Listen",
      // App-side: only KV (turn off the broader defaults table).
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          path: "/",
          actions: ["get", "put"],
        },
      ],
    };
    const backendManifest: Manifest = {
      app_id: "com.listen.app",
      name: "Listen Backend",
      did: "did:pkh:eip155:1:0xBACKEND00000000000000000000000000000000",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.sql",
          path: "data.sqlite",
          actions: ["read", "write"],
        },
      ],
    };

    const node = makeNodeWithSigner(wasm, {
      manifest: [appManifest, backendManifest],
      includeAccountRegistryPermissions: false,
    });
    stubAuthNetworkCalls(node);

    const auth = (node as any).auth;
    try {
      await auth.signIn();
    } catch {
      /* network failure expected */
    }

    expect(prepareSessionSpy).toHaveBeenCalled();
    const cfg = (prepareSessionSpy as any).mock.calls[0][0];

    // The recap union must contain BOTH services. KV from the app's
    // own permissions; SQL from the delegation's permissions.
    expect(Object.keys(cfg.abilities).sort()).toEqual([
      "capabilities",
      "kv",
      "sql",
    ]);

    // KV path inherits the manifest prefix.
    expect(cfg.abilities.kv).toEqual({
      "com.listen.app/": ["tinycloud.kv/get", "tinycloud.kv/put"],
    });
    expect(cfg.abilities.capabilities).toEqual({
      "": ["tinycloud.capabilities/read"],
    });

    // SQL path also inherits the manifest prefix —
    // "data.sqlite" → "com.listen.app/data.sqlite". This is the
    // test that proves the delegation's permissions go through the
    // same prefix-application logic as the app's own.
    expect(cfg.abilities.sql).toEqual({
      "com.listen.app/data.sqlite": ["tinycloud.sql/read", "tinycloud.sql/write"],
    });
  });

  test("setManifest() post-construction takes effect on next signIn", async () => {
    const prepareSessionSpy = mock((cfg: any) => ({
      siwe: "fake-siwe",
      jwk: cfg.jwk,
      spaceId: cfg.spaceId,
      verificationMethod: "did:key:z6MkTestSession",
    }));
    const wasm = makeFakeWasmBindings({
      prepareSession: prepareSessionSpy as any,
    });

    // Construct without a manifest, then install one and confirm the
    // installed manifest drives the next signIn's recap.
    const node = makeNodeWithSigner(wasm);
    stubAuthNetworkCalls(node);

    node.setManifest({
      app_id: "com.demo.app",
      name: "Demo",
      defaults: false,
      permissions: [
        {
          service: "tinycloud.kv",
          space: "default",
          path: "config",
          actions: ["get"],
        },
      ],
    });

    const auth = (node as any).auth;
    try {
      await auth.signIn();
    } catch {
      /* network failure expected */
    }

    expect(prepareSessionSpy).toHaveBeenCalled();
    const cfg = (prepareSessionSpy as any).mock.calls[0][0];
    expect(cfg.abilities).toEqual({
      capabilities: {
        "": ["tinycloud.capabilities/read"],
      },
      kv: {
        "com.demo.app/config": ["tinycloud.kv/get"],
      },
    });
  });
});

// ---------------------------------------------------------------------------
// SIWE uri precedence (TC-1488)
// ---------------------------------------------------------------------------

describe("TinyCloudNode SIWE uri precedence (TC-1488)", () => {
  const baseConfig = {
    autoBootstrapAccount: false,
    includeAccountRegistryPermissions: false,
    manifest: {
      app_id: "xyz.tinycloud.feed.host",
      name: "Feed Host",
      defaults: false,
      permissions: [],
    },
  };

  function makeCapturingWasm(captured: Record<string, unknown>[]): IWasmBindings {
    return makeFakeWasmBindings({
      prepareSession: mock((params: Record<string, unknown>) => {
        captured.push(params);
        return {
          jwk: params.jwk,
          spaceId: params.spaceId,
          verificationMethod: "did:key:z6MkTestSession",
        };
      }) as never,
    });
  }

  async function runSignIn(node: TinyCloudNode, wasm: IWasmBindings): Promise<void> {
    await withFetchResponses(
      [
        new Response(
          JSON.stringify({ protocol: 1, version: "test", features: [], nodeId: "did:key:z6MkNode" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
        new Response(JSON.stringify({ activated: ["space://test"], skipped: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ],
      async () => {
        await node.signIn();
      },
      expectedActivationAuthorizationFor(wasm),
    );
  }

  test("signIn sign-in SIWE uses the configured uri", async () => {
    const captured: Record<string, unknown>[] = [];
    const wasm = makeCapturingWasm(captured);
    const node = makeNodeWithSigner(wasm, { ...baseConfig, uri: "http://localhost:5173" });

    await runSignIn(node, wasm);

    expect(captured[0]?.uri).toBe("http://localhost:5173");
  });

  test("siweConfig.uri overrides the configured uri on signIn", async () => {
    const captured: Record<string, unknown>[] = [];
    const wasm = makeCapturingWasm(captured);
    const node = makeNodeWithSigner(wasm, {
      ...baseConfig,
      uri: "http://localhost:5173",
      siweConfig: { uri: "https://custom.example" },
    });
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      await runSignIn(node, wasm);
      expect(captured[0]?.uri).toBe("https://custom.example");
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  test("signIn falls back to https://<default domain> when no uri is configured", async () => {
    const captured: Record<string, unknown>[] = [];
    const wasm = makeCapturingWasm(captured);
    const node = makeNodeWithSigner(wasm, { ...baseConfig });

    await runSignIn(node, wasm);

    expect(captured[0]?.uri).toBe("https://app.tinycloud.xyz");
  });

  test("prepareSessionForSigning (delegation path) uses the configured uri", async () => {
    const captured: Record<string, unknown>[] = [];
    const wasm = makeCapturingWasm(captured);
    const node = makeNodeWithSigner(wasm, { ...baseConfig, uri: "http://localhost:5173" });

    // `auth` is private; the delegation path has no public entry point.
    // Read it reflectively and narrow at runtime rather than casting.
    const auth: unknown = Reflect.get(node, "auth");
    if (
      !auth ||
      typeof auth !== "object" ||
      !("prepareSessionForSigning" in auth) ||
      typeof auth.prepareSessionForSigning !== "function"
    ) {
      throw new Error("expected auth handler with prepareSessionForSigning");
    }
    await auth.prepareSessionForSigning();

    expect(captured[0]?.uri).toBe("http://localhost:5173");
  });
});
