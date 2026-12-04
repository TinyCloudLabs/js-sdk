import "../../operations/test-support/test-bootstrap.mjs";
/**
 * Unit tests for {@link TinyCloudNode.delegateTo}.
 *
 * These tests stand up a TinyCloudNode in session-only mode with a fully
 * mocked {@link IWasmBindings} so no real WASM is loaded and no server is
 * contacted. A fake `tinyCloudSession` is attached directly to the
 * internal auth shim so we can exercise the subset-check / wallet-path /
 * expiry-check branches in isolation.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

import {
  CaveatedDelegationUnsupportedError,
  ManifestValidationError,
  PermissionNotInManifestError,
  SessionExpiredError,
  DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
  REGISTRY_NOT_FOUND_BODY,
  type PermissionEntry,
  type IWasmBindings,
  type ISessionManager,
} from "@tinycloud/sdk-core";

import { ed25519 } from "@noble/curves/ed25519";
import { base58btc } from "multiformats/bases/base58";
import { pkhDid } from "@tinycloud/bootstrap";
import { formatKeyResource, formatPrefixResource } from "@tinycloud/sdk-services/encryption/resource";

import { TinyCloudNode } from "./TinyCloudNode";
import { ownedNodeMetadata } from "./test-support/restored-policy-node";

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------
const REGISTRY_ORIGIN = new URL(DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL).origin;
const SESSION_SPACE = "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:default";
const NODE_DID = "did:key:z6MkfhoxdzVTa6fLWMgEJNiRJomE5grMqkWyHiRbU9Tt7mAq";
const fixtureHosts = new Set<string>();

function registryResponse(input: RequestInfo | URL, init?: RequestInit): Response | undefined {
  const url = new URL(input instanceof Request ? input.url : input);
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (fixtureHosts.has(url.origin)) {
    const metadata = ownedNodeMetadata(input, init, url.origin, NODE_DID);
    if (metadata) return metadata;
  }
  if (url.origin !== REGISTRY_ORIGIN || method !== "GET" || !/^\/v[12]\/locations\/[^/]+$/.test(url.pathname)) return;
  expect(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).has("authorization")).toBe(false);
  return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404, headers: { "Content-Type": "application/json" } });
}

/**
 * Build a signed SIWE message string with a specific `Expiration Time`.
 * Mirrors the fixture helper in delegateToHelpers.test.ts so both tests
 * avoid depending on siwe-library output formatting.
 */
function buildSiwe(expirationTime: string | null): string {
  const lines = [
    "example.com wants you to sign in with your Ethereum account:",
    "0x0000000000000000000000000000000000000001",
    "",
    "Sign-in statement",
    "",
    "URI: https://example.com",
    "Version: 1",
    "Chain ID: 1",
    "Nonce: abcdefghij",
    "Issued At: 2024-01-01T00:00:00.000Z",
  ];
  if (expirationTime !== null) {
    lines.push(`Expiration Time: ${expirationTime}`);
  }
  return lines.join("\n");
}

/**
 * Fake ISessionManager — enough for TinyCloudNode's constructor.
 *
 * The real WASM `TCWSessionManager.createSessionKey(id)` returns the same
 * `id` back (the id is the caller-provided handle), and `jwk(id)` /
 * `getDID(id)` are keyed off that id. The constructor code path is:
 *
 *   this.sessionKeyId = sessionManager.createSessionKey("default");
 *   jwkStr = sessionManager.jwk(this.sessionKeyId);
 *
 * so our fake returns the id from createSessionKey, not a DID.
 */
function makeFakeSessionManager(): ISessionManager {
  const keys = new Set<string>();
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
      if (keys.has(oldId)) {
        keys.delete(oldId);
        keys.add(newId);
      }
    },
    getDID(keyId: string): string {
      return `did:key:z6MkTest-${keyId}`;
    },
    jwk(keyId: string): string | undefined {
      if (!keys.has(keyId)) {
        return undefined;
      }
      return JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "test" });
    },
  };
}

/**
 * A mocked IWasmBindings. Test callers override specific fields via the
 * `overrides` param — we provide no-op defaults for everything the
 * TinyCloudNode constructor touches.
 */
function makeFakeWasmBindings(
  overrides: Partial<IWasmBindings> = {},
): IWasmBindings {
  const base: IWasmBindings = {
    invoke: mock(() => Promise.resolve({} as any)) as any,
    invokeAny: mock(() => Promise.resolve({} as any)) as any,
    prepareSession: mock(() => ({})),
    completeSessionSetup: mock(() => ({})),
    ensureEip55: (a: string) => a,
    makeSpaceId: (a: string, c: number, p: string) => `tinycloud:pkh:eip155:${c}:${a}:${p}`,
    createDelegation: mock(() => ({
      delegation: "fake-serialized-delegation",
      cid: "bafyfake",
      delegateDid: "did:pkh:eip155:1:0xDEAD",
      expiry: Math.floor(Date.now() / 1000) + 3600,
      resources: [
        {
          service: "kv",
          space: SESSION_SPACE,
          path: "items/",
          actions: ["tinycloud.kv/get"],
        },
      ],
    })),
    parseRecapFromSiwe: mock(() => [] as any[]),
    generateHostSIWEMessage: mock(() => ""),
    siweToDelegationHeaders: mock(() => ({})),
    protocolVersion: () => 1,
    vault_encrypt: mock(() => new Uint8Array()),
    vault_decrypt: mock(() => new Uint8Array()),
    vault_derive_key: mock(() => new Uint8Array()),
    vault_x25519_from_seed: mock(() => ({
      publicKey: new Uint8Array(),
      privateKey: new Uint8Array(),
    })),
    vault_x25519_dh: mock(() => new Uint8Array()),
    vault_random_bytes: mock(() => new Uint8Array()),
    vault_sha256: mock(() => new Uint8Array()),
    createSessionManager: makeFakeSessionManager,
  };
  return { ...base, ...overrides };
}

/**
 * Install a fake session on a newly-constructed session-only TinyCloudNode
 * so delegateTo can reach it via `this.auth?.tinyCloudSession`. The node
 * starts session-only (no signer), so `this.auth` is null; we assign a
 * minimal duck-typed stub that matches the `auth` shape delegateTo reads.
 */
function installFakeSession(
  node: TinyCloudNode,
  opts: {
    siwe: string;
    spaceId?: string;
    address?: string;
    chainId?: number;
    verificationMethod?: string;
  },
): void {
  const fakeSession = {
    address: opts.address ?? "0x0000000000000000000000000000000000000001",
    chainId: opts.chainId ?? 1,
    sessionKey: "default",
    spaceId: opts.spaceId ?? SESSION_SPACE,
    delegationCid: "bafyparent",
    delegationHeader: { Authorization: "Bearer parent" },
    verificationMethod: opts.verificationMethod ?? "did:key:z6MkTestSession",
    jwk: { kty: "OKP", crv: "Ed25519", x: "test" },
    siwe: opts.siwe,
    signature: "0xfake",
  };
  const host: string = Reflect.get(node, "config").host;
  fixtureHosts.add(new URL(host).origin);
  Reflect.set(node, "auth", {
    tinyCloudSession: fakeSession,
    resolveResourceDestinations: async () => [{ url: host }],
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TinyCloudNode.delegateTo", () => {
  const ALICE_DID = "did:pkh:eip155:1:0x0000000000000000000000000000000000000001";
  const BOB_DID = "did:pkh:eip155:1:0x00000000000000000000000000000000000000BB";

  const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  // Stub global fetch so the derivable fast path's `activateSessionWithHost`
  // call resolves locally without hitting node.tinycloud.xyz. Each test that
  // exercises the WASM delegation path expects a successful activation; the
  // SessionExpired / derivability / validation tests never reach fetch.
  let originalFetch: typeof globalThis.fetch;
  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) =>
      registryResponse(input, init) ?? new Response(JSON.stringify({ activated: [], skipped: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }), { preconnect: originalFetch.preconnect });
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("no session → SessionExpiredError with epoch", async () => {
    const wasm = makeFakeWasmBindings();
    const node = new TinyCloudNode({ wasmBindings: wasm });
    // Leave `auth` null — session-only with no attached session.

    await expect(
      node.delegateTo(BOB_DID, [
        {
          service: "tinycloud.kv",
          space: "default",
          path: "items/",
          actions: ["tinycloud.kv/get"],
        },
      ]),
    ).rejects.toBeInstanceOf(SessionExpiredError);
  });

  test("expired session → SessionExpiredError with the expired date", async () => {
    const wasm = makeFakeWasmBindings();
    const node = new TinyCloudNode({ wasmBindings: wasm });
    // Expiry in the past — clearly expired, well outside the 60s margin.
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    installFakeSession(node, { siwe: buildSiwe(pastIso) });

    await expect(
      node.delegateTo(BOB_DID, [
        {
          service: "tinycloud.kv",
          space: "default",
          path: "items/",
          actions: ["tinycloud.kv/get"],
        },
      ]),
    ).rejects.toBeInstanceOf(SessionExpiredError);
  });

  test("subset match → WASM path, no wallet prompt (prompted=false)", async () => {
    // parseRecapFromSiwe returns the granted set (entire KV space); the
    // test asserts delegateTo never touches prepareSession or the signer.
    const grantedRaw = [
      {
        service: "kv", // short form — parseRecapCapabilities normalizes
        space: "default",
        path: "/",
        actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
      },
    ];

    const parseSpy = mock(() => grantedRaw);
    const createDelegationSpy = mock(() => ({
      delegation: "fake-ucan-delegation",
      cid: "bafyfakeucan",
      delegateDid: BOB_DID,
      expiry: Math.floor((Date.now() + 3600_000) / 1000),
      resources: [
        {
          service: "kv",
          space: SESSION_SPACE,
          path: "items/",
          actions: ["tinycloud.kv/get"],
        },
      ],
    }));
    const prepareSessionSpy = mock(() => ({}));

    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: parseSpy as any,
      createDelegation: createDelegationSpy as any,
      prepareSession: prepareSessionSpy as any,
    });

    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, {
      siwe: buildSiwe(futureExpiry),
      verificationMethod: "did:key:z6MkTestSession#z6MkTestSession",
    });

    const result = await node.delegateTo(BOB_DID, [
      {
        service: "tinycloud.kv",
        space: "default",
        path: "items/",
        actions: ["tinycloud.kv/get"],
      },
    ]);

    expect(result.prompted).toBe(false);
    expect(result.delegation.delegateDID).toBe(BOB_DID);
    // WASM path was used.
    expect(createDelegationSpy).toHaveBeenCalledTimes(1);
    expect((createDelegationSpy as any).mock.calls[0][0].verificationMethod).toBe(
      "did:key:z6MkTestSession",
    );
    // Wallet path was NOT used.
    expect(prepareSessionSpy).not.toHaveBeenCalled();
  });

  test("missing caps → PermissionNotInManifestError, no WASM or wallet call", async () => {
    // Granted set covers kv/get only. Requesting kv/put should miss.
    const parseSpy = mock(() => [
      {
        service: "kv",
        space: "default",
        path: "/",
        actions: ["tinycloud.kv/get"],
      },
    ]);
    const createDelegationSpy = mock(() => ({}));
    const prepareSessionSpy = mock(() => ({}));

    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: parseSpy as any,
      createDelegation: createDelegationSpy as any,
      prepareSession: prepareSessionSpy as any,
    });

    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, { siwe: buildSiwe(futureExpiry) });

    await expect(
      node.delegateTo(BOB_DID, [
        {
          service: "tinycloud.kv",
          space: "default",
          path: "items/",
          actions: ["tinycloud.kv/put"],
        },
      ]),
    ).rejects.toBeInstanceOf(PermissionNotInManifestError);

    expect(createDelegationSpy).not.toHaveBeenCalled();
    expect(prepareSessionSpy).not.toHaveBeenCalled();
  });

  test("fails closed rather than serializing exact caveat branches as action-only authority", async () => {
    const caveats = [{ tenant: "alpha", nested: { region: "us-east-1" } }];
    const createDelegationSpy = mock(() => ({}));
    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: mock(() => [{
        service: "kv",
        space: "default",
        path: "items/",
        actions: ["tinycloud.kv/get"],
        caveats,
      }]) as any,
      createDelegation: createDelegationSpy as any,
    });
    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, { siwe: buildSiwe(futureExpiry) });

    const result = node.delegateTo(BOB_DID, [{
      service: "tinycloud.kv",
      space: "default",
      path: "items/",
      actions: ["tinycloud.kv/get"],
      caveats,
    }]);

    await expect(result).rejects.toBeInstanceOf(CaveatedDelegationUnsupportedError);
    await expect(result).rejects.toMatchObject({ entries: [{ caveats }] });
    expect(createDelegationSpy).not.toHaveBeenCalled();
  });

  test("multi-entry input → ONE UCAN with merged abilities map", async () => {
    // Multi-entry delegation is now first-class: the SDK folds every
    // (service, path, actions) tuple into a single abilities map and
    // calls WASM createDelegation once. The resulting PortableDelegation
    // is a single signed blob whose `.resources` array lists every
    // grant. This is the core fix that lets listen-style apps
    // pre-declare backend delegations across KV + SQL in one
    // manifest and have them issue from the session key in a single
    // wallet-prompt-free operation.
    const grantedRaw = [
      {
        // KV actions granted on the app prefix
        service: "kv",
        space: "default",
        path: "com.listen.app/",
        actions: [
          "tinycloud.kv/get",
          "tinycloud.kv/put",
          "tinycloud.kv/del",
          "tinycloud.kv/list",
          "tinycloud.kv/metadata",
        ],
      },
      {
        // SQL actions granted on the app's database file
        service: "sql",
        space: "default",
        path: "com.listen.app/data.sqlite",
        actions: ["tinycloud.sql/read", "tinycloud.sql/write"],
      },
    ];

    const parseSpy = mock(() => grantedRaw);
    const createDelegationSpy = mock(() => ({
      delegation: "fake-multi-resource-ucan",
      cid: "bafymulti",
      delegateDid: BOB_DID,
      expiry: Math.floor((Date.now() + 3600_000) / 1000),
      // Rust emits sorted by (service, path); for these entries kv < sql.
      resources: [
        {
          service: "kv",
          space: SESSION_SPACE,
          path: "com.listen.app/",
          actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
        },
        {
          service: "sql",
          space: SESSION_SPACE,
          path: "com.listen.app/data.sqlite",
          actions: ["tinycloud.sql/read"],
        },
      ],
    }));
    const prepareSessionSpy = mock(() => ({}));

    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: parseSpy as any,
      createDelegation: createDelegationSpy as any,
      prepareSession: prepareSessionSpy as any,
    });

    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, { siwe: buildSiwe(futureExpiry) });

    const entries: PermissionEntry[] = [
      {
        service: "tinycloud.kv",
        space: "default",
        path: "com.listen.app/",
        actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
      },
      {
        service: "tinycloud.sql",
        space: "default",
        path: "com.listen.app/data.sqlite",
        actions: ["tinycloud.sql/read"],
      },
    ];

    const result = await node.delegateTo(BOB_DID, entries);

    expect(result.prompted).toBe(false);
    expect(result.delegation.delegateDID).toBe(BOB_DID);
    // Flat path/actions mirror the first (sorted) resource
    expect(result.delegation.path).toBe("com.listen.app/");
    expect(result.delegation.actions).toEqual([
      "tinycloud.kv/get",
      "tinycloud.kv/put",
    ]);
    // Exactly ONE underlying WASM call for the entire multi-entry
    // request — not N.
    expect(createDelegationSpy).toHaveBeenCalledTimes(1);
    expect(prepareSessionSpy).not.toHaveBeenCalled();

    // Sanity: the abilities map we passed to WASM has both services
    // grouped correctly. createDelegation is mocked so we can inspect
    // call.mock.calls for the actual shape.
    const call = (createDelegationSpy as any).mock.calls[0];
    // call = [session, delegateDID, spaceId, abilities, expirationSecs, notBeforeSecs]
    const abilitiesSent = call[3];
    expect(abilitiesSent).toEqual({
      kv: {
        "com.listen.app/": ["tinycloud.kv/get", "tinycloud.kv/put"],
      },
      sql: {
        "com.listen.app/data.sqlite": ["tinycloud.sql/read"],
      },
    });
  });

  test("multi-entry with one missing cap → PermissionNotInManifestError surfaces ALL missing", async () => {
    // One entry is a subset; the other is NOT. delegateTo must reject
    // the whole call, not partially issue — partial issuance would
    // produce a delegation the caller didn't ask for.
    const parseSpy = mock(() => [
      {
        service: "kv",
        space: "default",
        path: "/",
        actions: ["tinycloud.kv/get"],
      },
    ]);
    const createDelegationSpy = mock(() => ({}));

    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: parseSpy as any,
      createDelegation: createDelegationSpy as any,
    });

    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, { siwe: buildSiwe(futureExpiry) });

    const entries: PermissionEntry[] = [
      {
        service: "tinycloud.kv",
        space: "default",
        path: "items/",
        actions: ["tinycloud.kv/get"], // covered
      },
      {
        service: "tinycloud.sql",
        space: "default",
        path: "/",
        actions: ["tinycloud.sql/read"], // NOT covered
      },
    ];

    await expect(node.delegateTo(BOB_DID, entries)).rejects.toBeInstanceOf(
      PermissionNotInManifestError,
    );
    expect(createDelegationSpy).not.toHaveBeenCalled();
  });

  test("empty permissions array throws", async () => {
    const wasm = makeFakeWasmBindings();
    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, { siwe: buildSiwe(futureExpiry) });

    await expect(node.delegateTo(BOB_DID, [])).rejects.toThrow(
      /non-empty permissions array/,
    );
  });

  test("forceWalletSign: true bypasses derivability check", async () => {
    // No signer on the node → the wallet path will fail, but before it
    // does we can assert the derivability check never fired. This is the
    // cleanest way to verify the branch without mocking the full wallet
    // activation stack (SIWE sign + activateSessionWithHost network call).
    const parseSpy = mock(() => [
      // Granting the full KV space — derivable, so the non-forced path
      // would absolutely take the WASM route. forceWalletSign should
      // still short-circuit past this.
      {
        service: "kv",
        space: "default",
        path: "/",
        actions: ["tinycloud.kv/get"],
      },
    ]);
    const createDelegationSpy = mock(() => ({
      delegation: "fake",
      cid: "bafy",
      delegateDid: BOB_DID,
      expiry: Math.floor(Date.now() / 1000) + 3600,
      resources: [
        {
          service: "kv",
          space: SESSION_SPACE,
          path: "items/",
          actions: ["tinycloud.kv/get"],
        },
      ],
    }));

    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: parseSpy as any,
      createDelegation: createDelegationSpy as any,
    });

    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, { siwe: buildSiwe(futureExpiry) });

    // Wallet path will fail at the session-only guard inside
    // createDelegationWalletPath ("Cannot createDelegation() in session-
    // only mode. Requires wallet mode."), which proves the forced path
    // was taken.
    await expect(
      node.delegateTo(
        BOB_DID,
        [
          {
            service: "tinycloud.kv",
            space: "default",
            path: "items/",
            actions: ["tinycloud.kv/get"],
          },
        ],
        { forceWalletSign: true },
      ),
    ).rejects.toThrow(/session-only mode/);

    // Derivability was never checked (parseRecapFromSiwe not called) and
    // WASM createDelegation was not called either — we went straight to
    // the wallet path.
    expect(parseSpy).not.toHaveBeenCalled();
    expect(createDelegationSpy).not.toHaveBeenCalled();
  });

  test("legacy createDelegation: derivable caps route through delegateTo fast path", async () => {
    // Construct a session-only node, install a session granting full KV
    // access, and call the legacy createDelegation method with a single
    // service request. It should go through delegateTo → WASM path,
    // returning a PortableDelegation without ever touching the wallet
    // path (which would throw "session-only mode").
    const parseSpy = mock(() => [
      {
        service: "kv",
        space: "default",
        path: "/",
        actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
      },
    ]);
    const createDelegationSpy = mock(() => ({
      delegation: "fake-legacy-routed",
      cid: "bafylegacy",
      delegateDid: BOB_DID,
      expiry: Math.floor(Date.now() / 1000) + 3600,
      resources: [
        {
          service: "kv",
          space: SESSION_SPACE,
          path: "items/",
          actions: ["tinycloud.kv/get"],
        },
      ],
    }));

    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: parseSpy as any,
      createDelegation: createDelegationSpy as any,
    });

    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, { siwe: buildSiwe(futureExpiry) });

    // Legacy method bails in session-only mode before any routing, so we
    // simulate the "signer present" state by attaching a minimal stub.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (node as any).signer = {
      signMessage: async () => "0xfake",
      getAddress: async () => "0x0000000000000000000000000000000000000001",
      getChainId: async () => 1,
    };

    const result = await node.createDelegation({
      path: "items/",
      actions: ["tinycloud.kv/get"],
      delegateDID: BOB_DID,
    });

    expect(result.delegateDID).toBe(BOB_DID);
    // Subset check happened and WASM path was taken.
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(createDelegationSpy).toHaveBeenCalledTimes(1);
  });
});

describe("TinyCloudNode.delegateTo onPrepared (session-key path)", () => {
  const BOB_DID = "did:pkh:eip155:1:0x00000000000000000000000000000000000000BB";
  const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const permission: PermissionEntry = {
    service: "tinycloud.kv",
    space: "default",
    path: "items/",
    actions: ["tinycloud.kv/get"],
  };

  // Hook and activation events stay ordered; public registry and identity
  // metadata is handled by the counterpart separately.
  let events: string[];
  let originalFetch: typeof globalThis.fetch;
  beforeEach(() => {
    events = [];
    originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const metadata = registryResponse(input, init);
      if (metadata) return metadata;
      events.push(`fetch:${String(input)}`);
      return new Response(JSON.stringify({ activated: [], skipped: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function makeDerivableNode(): { node: TinyCloudNode; wasm: IWasmBindings } {
    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: mock(() => [
        {
          service: "kv",
          space: "default",
          path: "/",
          actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
        },
      ]),
      createDelegation: mock(() => {
        events.push("sign");
        return {
          delegation: "fake-ucan-delegation",
          cid: "bafyprepared",
          delegateDid: BOB_DID,
          expiry: Math.floor((Date.now() + 3600_000) / 1000),
          resources: [
            {
              service: "kv",
              space: SESSION_SPACE,
              path: "items/",
              actions: ["tinycloud.kv/get"],
            },
          ],
        };
      }),
    });
    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, { siwe: buildSiwe(futureExpiry) });
    return { node, wasm };
  }

  test("hook receives the returned delegation, CID included, before activation", async () => {
    const { node } = makeDerivableNode();
    let prepared: unknown;
    let preparedCid: string | undefined;

    const result = await node.delegateTo(BOB_DID, [permission], {
      onPrepared: async (delegation) => {
        events.push("hook");
        prepared = delegation;
        preparedCid = delegation.cid;
      },
    });

    expect(prepared).toBe(result.delegation);
    expect(preparedCid).toBe("bafyprepared");
    expect(result.delegation.cid).toBe("bafyprepared");
    expect(events).toHaveLength(3);
    expect(events.slice(0, 2)).toEqual(["sign", "hook"]);
    expect(events[2]).toMatch(/^fetch:.*\/delegate$/);
  });

  test("rejecting hook propagates the same error and sends no activation request", async () => {
    const { node, wasm } = makeDerivableNode();
    const failure = new Error("inventory write failed");

    const outcome = node.delegateTo(BOB_DID, [permission], {
      onPrepared: async () => {
        events.push("hook");
        throw failure;
      },
    });

    await expect(outcome).rejects.toBe(failure);
    expect(wasm.createDelegation).toHaveBeenCalledTimes(1);
    expect(events).toEqual(["sign", "hook"]);
  });

  test("onPrepared with forceWalletSign throws before anything is signed", async () => {
    const { node, wasm } = makeDerivableNode();
    const signMessage = mock(async () => "0xfake");
    // A wallet-capable node, so only the guard stands between the call and
    // the wallet-signed path.
    Object.assign(node, {
      signer: {
        signMessage,
        getAddress: async () => "0x0000000000000000000000000000000000000001",
        getChainId: async () => 1,
      },
    });
    const onPrepared = mock(async () => {});

    await expect(
      node.delegateTo(BOB_DID, [permission], {
        forceWalletSign: true,
        onPrepared,
      }),
    ).rejects.toThrow(/onPrepared cannot be combined with forceWalletSign/);

    expect(onPrepared).not.toHaveBeenCalled();
    expect(signMessage).not.toHaveBeenCalled();
    expect(wasm.prepareSession).not.toHaveBeenCalled();
    expect(wasm.createDelegation).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});

describe("TinyCloudNode.delegateTo terminal grants and recipient kind", () => {
  const WALLET_DID = "did:pkh:eip155:1:0x00000000000000000000000000000000000000BB";
  const permission: PermissionEntry = {
    service: "tinycloud.kv",
    space: "default",
    path: "items/",
    actions: ["tinycloud.kv/get"],
  };
  const b64u = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
  let originalFetch: typeof globalThis.fetch;
  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) =>
      registryResponse(input, init) ?? new Response(JSON.stringify({ activated: [], skipped: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }), { preconnect: originalFetch.preconnect });
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  /** A session whose recap covers `permission`; the WASM builder signs with the session's real key. */
  function makeNode(
    recipient: string,
    grants?: Array<{ service: string; space: string; path: string; actions: string[] }>,
    resources?: Array<{ service: string; space: string; path: string; actions: string[] }>,
  ) {
    const privateKey = ed25519.utils.randomPrivateKey();
    const publicKey = ed25519.getPublicKey(privateKey);
    const sessionDid = `did:key:${base58btc.encode(Uint8Array.of(0xed, 0x01, ...publicKey))}`;
    const input = [
      { alg: "EdDSA", typ: "JWT", ucv: "0.10.0" },
      { iss: `${sessionDid}#${sessionDid.slice(8)}`, aud: recipient, exp: 1_900_000_000, prf: ["bafyparent"], att: {} },
    ].map((part) => b64u(Buffer.from(JSON.stringify(part)))).join(".");
    const wasm = makeFakeWasmBindings({
      parseRecapFromSiwe: mock(() => grants ?? [
        { service: "kv", space: "default", path: "/", actions: ["tinycloud.kv/get"] },
      ]),
      createDelegation: mock(() => ({
        delegation: `${input}.${b64u(ed25519.sign(Buffer.from(input), privateKey))}`,
        cid: "bafywasm",
        delegateDid: recipient,
        expiry: Math.floor(Date.now() / 1000) + 3600,
        resources: resources ?? [
          { service: "kv", space: SESSION_SPACE, path: "items/", actions: ["tinycloud.kv/get"] },
        ],
      })),
    });
    const node = new TinyCloudNode({ wasmBindings: wasm });
    installFakeSession(node, {
      siwe: buildSiwe(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()),
      verificationMethod: `${sessionDid}#${sessionDid.slice(8)}`,
    });
    Object.assign((node as any).auth.tinyCloudSession, {
      jwk: { kty: "OKP", crv: "Ed25519", x: b64u(publicKey), d: b64u(privateKey) },
    });
    return { node, wasm, sessionDid };
  }

  const guard = /to a did:key \(not did:pkh\); use the session-key DID or drop the flag/;

  test("refuses a terminal grant to a did:pkh recipient before anything is signed", async () => {
    const { node, wasm } = makeNode(WALLET_DID);
    await expect(
      node.delegateTo(WALLET_DID, [permission], { disableSubDelegation: true }),
    ).rejects.toThrow(guard);
    expect(wasm.createDelegation).not.toHaveBeenCalled();
    expect(wasm.prepareSession).not.toHaveBeenCalled();
  });

  test("createDelegation refuses it too, without falling back to the wallet path", async () => {
    const { node, wasm } = makeNode(WALLET_DID);
    Object.assign(node, {
      signer: {
        signMessage: mock(async () => "0xfake"),
        getAddress: async () => "0x0000000000000000000000000000000000000001",
        getChainId: async () => 1,
      },
    });
    await expect(
      node.createDelegation({
        path: "items/",
        actions: ["tinycloud.kv/get"],
        delegateDID: WALLET_DID,
        disableSubDelegation: true,
      }),
    ).rejects.toThrow(guard);
    expect(wasm.createDelegation).not.toHaveBeenCalled();
    expect(wasm.prepareSession).not.toHaveBeenCalled();
  });

  test("a non-terminal grant to a did:pkh recipient is issued", async () => {
    const { node, wasm } = makeNode(WALLET_DID);
    const result = await node.delegateTo(WALLET_DID, [permission]);
    expect(result.delegation.delegateDID).toBe(WALLET_DID);
    expect(result.delegation.disableSubDelegation).toBe(false);
    expect(wasm.createDelegation).toHaveBeenCalledTimes(1);
  });

  test("a terminal grant to a session-key did:key recipient is issued with the terminal marker", async () => {
    const recipient = "did:key:z6MkRecipientSessionKey";
    const { node } = makeNode(recipient);
    const result = await node.delegateTo(recipient, [permission], { disableSubDelegation: true });
    expect(result.delegation.disableSubDelegation).toBe(true);
    const payload = result.delegation.delegationHeader.Authorization.split(".")[1]!;
    expect(JSON.parse(Buffer.from(payload, "base64url").toString()).fct).toEqual([
      { "xyz.tinycloud.policy/delegationMode": "terminal" },
    ]);
  });

  test("issues one terminal child with exact Fireflies KV get and named-key decrypt", async () => {
    const recipient = "did:key:z6MkRecipientSessionKey";
    const owner = pkhDid("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed", 1);
    const network = `urn:tinycloud:encryption:${owner}:default`;
    const key = formatKeyResource(network, "apps/chat.tinycloud.tinychat/connectors/fireflies");
    const prefix = formatPrefixResource(network, "apps/chat.tinycloud.tinychat/connectors");
    const kvPath = "xyz.tinycloud.tinychat/connectors/credentials/fireflies";
    const grants = [
      { service: "kv", space: "default", path: kvPath, actions: ["tinycloud.kv/get"] },
      { service: "encryption", space: "encryption", path: prefix, actions: ["tinycloud.encryption/decrypt"] },
    ];
    const resources = [
      { service: "kv", space: SESSION_SPACE, path: kvPath, actions: ["tinycloud.kv/get"] },
      { service: "encryption", space: "encryption", path: key, actions: ["tinycloud.encryption/decrypt"] },
    ];
    const { node, wasm } = makeNode(recipient, grants, resources);
    const entries: PermissionEntry[] = [
      { service: "tinycloud.kv", space: "default", path: kvPath, actions: ["get"] },
      { service: "tinycloud.encryption", path: key, actions: ["decrypt"] },
    ];
    const result = await node.delegateTo(recipient, entries, { disableSubDelegation: true, expiry: "30d" });
    expect(result.delegation.resources).toEqual(resources);
    expect(result.delegation.disableSubDelegation).toBe(true);
    expect(result.delegation.expiry.getTime()).toBeLessThanOrEqual(new Date((node as any).auth.tinyCloudSession.siwe.match(/Expiration Time: (.+)/)![1]).getTime());
    expect((wasm.createDelegation as any).mock.calls[0][3]).toEqual({
      kv: { [kvPath]: ["tinycloud.kv/get"] },
      encryption: { [key]: ["tinycloud.encryption/decrypt"] },
    });
    const payload = result.delegation.delegationHeader.Authorization.split(".")[1]!;
    expect(JSON.parse(Buffer.from(payload, "base64url").toString()).fct).toEqual([
      { "xyz.tinycloud.policy/delegationMode": "terminal" },
    ]);
  });

  test("refuses named-key child requests outside the signed exact or prefix grant", async () => {
    const recipient = "did:key:z6MkRecipientSessionKey";
    const owner = pkhDid("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed", 1);
    const network = `urn:tinycloud:encryption:${owner}:default`;
    const key = formatKeyResource(network, "apps/chat.tinycloud.tinychat/connectors/fireflies");
    const prefix = formatPrefixResource(network, "apps/chat.tinycloud.tinychat/connectors");
    const named = (path: string, actions = ["decrypt"]): PermissionEntry => ({ service: "tinycloud.encryption", path, actions });
    for (const grantedPath of [network, formatPrefixResource(network, "apps/another-app"), formatKeyResource(network, "apps/chat.tinycloud.tinychat/connectors/google-meet")]) {
      const { node, wasm } = makeNode(recipient, [{ service: "encryption", space: "encryption", path: grantedPath, actions: ["tinycloud.encryption/decrypt"] }]);
      await expect(node.delegateTo(recipient, [named(key)])).rejects.toBeInstanceOf(PermissionNotInManifestError);
      expect(wasm.createDelegation).not.toHaveBeenCalled();
    }
    const { node, wasm } = makeNode(recipient, [{ service: "encryption", space: "encryption", path: prefix, actions: ["tinycloud.encryption/decrypt"] }]);
    for (const invalid of [named(prefix), named(key, ["key.create"]), named(key.replace(owner, owner.toLowerCase()))]) {
      await expect(node.delegateTo(recipient, [invalid])).rejects.toBeInstanceOf(ManifestValidationError);
    }
    await expect(node.delegateTo(recipient, [named(key), named(network)])).rejects.toBeInstanceOf(ManifestValidationError);
    await expect(node.delegateTo(recipient, [named(key)], { forceWalletSign: true })).rejects.toBeInstanceOf(ManifestValidationError);
    expect(wasm.createDelegation).not.toHaveBeenCalled();
  });

  describe("secret-key grant lifetime (TC-3801 N1)", () => {
    const recipient = "did:key:z6MkRecipientSessionKey";
    const owner = pkhDid("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed", 1);
    const network = `urn:tinycloud:encryption:${owner}:default`;
    const secretKey = formatKeyResource(network, "secrets/api_key");
    const HOUR = 60 * 60_000;
    const DAY = 24 * HOUR;

    /** A 60-day session holding `secrets/` decrypt, the network root and kv; WASM signs the expiry it is given. */
    function longSession() {
      const { node, wasm } = makeNode(recipient, [
        { service: "encryption", space: "encryption", path: formatPrefixResource(network, "secrets"), actions: ["tinycloud.encryption/decrypt"] },
        { service: "encryption", space: "encryption", path: network, actions: ["tinycloud.encryption/decrypt"] },
        { service: "kv", space: "default", path: "/", actions: ["tinycloud.kv/get"] },
      ]);
      (node as any).auth.tinyCloudSession.siwe = buildSiwe(new Date(Date.now() + 60 * DAY).toISOString());
      const sign = (wasm.createDelegation as any).getMockImplementation();
      (wasm.createDelegation as any).mockImplementation((...args: any[]) => ({ ...sign(...args), expiry: args[4] }));
      return node;
    }

    async function lifetimeMs(entry: PermissionEntry, expiry?: string) {
      const before = Date.now();
      const { delegation } = await longSession().delegateTo(recipient, [entry], expiry === undefined ? undefined : { expiry });
      return { ms: delegation.expiry.getTime() - before, before };
    }

    const secret: PermissionEntry = { service: "tinycloud.encryption", path: secretKey, actions: ["decrypt"] };
    const near = (ms: number, want: number) => expect(Math.abs(ms - want)).toBeLessThan(5_000);

    test("defaults to 1 h", async () => {
      near((await lifetimeMs(secret)).ms, HOUR);
    });

    test("keeps an asked-for 7 d", async () => {
      near((await lifetimeMs(secret, "7d")).ms, 7 * DAY);
    });

    test("caps an asked-for 30 d at 7 d, and the returned delegation says so", async () => {
      const { ms, before } = await lifetimeMs(secret, "30d");
      near(ms, 7 * DAY);
      expect(ms + before).toBeLessThanOrEqual(Date.now() + 7 * DAY);
    });

    test("leaves kv and network-root grants on the 24 h session default, and an asked-for 30 d on 30 d", async () => {
      const kv: PermissionEntry = { service: "tinycloud.kv", space: "default", path: "items/", actions: ["get"] };
      const root: PermissionEntry = { service: "tinycloud.encryption", path: network, actions: ["decrypt"] };
      for (const entry of [kv, root]) {
        near((await lifetimeMs(entry)).ms, DAY);
        near((await lifetimeMs(entry, "30d")).ms, 30 * DAY);
      }
    });

    test("planDelegation predicts the expiry delegateTo signs", async () => {
      for (const [expiry, want] of [[undefined, HOUR], ["7d", 7 * DAY], ["30d", 7 * DAY]] as const) {
        const node = longSession();
        const before = Date.now();
        const plan = node.planDelegation([secret], expiry === undefined ? undefined : { expiry });
        if (!("effectiveExpiration" in plan)) throw new Error(`refused: ${JSON.stringify(plan)}`);
        near(plan.effectiveExpiration.getTime() - before, want);
        const { delegation } = await node.delegateTo(recipient, [secret], expiry === undefined ? undefined : { expiry });
        near(delegation.expiry.getTime(), plan.effectiveExpiration.getTime());
      }
    });
  });
});
