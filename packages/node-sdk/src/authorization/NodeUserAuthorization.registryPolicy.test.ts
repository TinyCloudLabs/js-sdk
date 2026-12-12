import { HOST_SIWE } from "../test-support/host-siwe";
/**
 * Default registry-first routing at sign-in and space hosting.
 *
 * The owner is a real EOA so each fixture serves a signed v2 location record.
 * Host identity and node-key endpoints are recorded before any activation.
 */
import { afterEach, expect, test } from "bun:test";
import {
  DEFAULT_TINYCLOUD_FALLBACK_HOST,
  NodeNotFoundError,
  LOCAL_LINK_PROBE_TIMEOUT_MS,
  NodeUnreachableError,
  REGISTRY_NOT_FOUND_BODY,
  RegistryUnavailableError,
  pkhDid,
  createInMemoryRegistrySequenceStore,
  signLocationRecord,
  signLocationRecordV2,
  type ISessionManager,
  type ISigner,
  type IWasmBindings,
  type LocationRecordV2Payload,
  type TinyCloudSession,
} from "@tinycloud/sdk-core";

import { PartialNodeWriteError } from "@tinycloud/sdk-services";
import { MemorySessionStorage } from "../storage/MemorySessionStorage";
import { PrivateKeySigner } from "../signers/PrivateKeySigner";
import { NodeUserAuthorization, type NodeUserAuthorizationConfig } from "./NodeUserAuthorization";

const ownerKey = new PrivateKeySigner(
  "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
);
const REGISTRY = "https://registry.test";
const HOST = "https://tinycloud.test";
const OTHER_HOST = "https://elsewhere.example";
const STALE_HOST = "https://stale.example";
const HOST_NODE_DID = "did:key:z6MkixsGj3MVGKMug2VMC2JbtzX3UjaAcfRs7G1RjbSnZJaH";
const OTHER_NODE_DID = "did:key:z6MkjkxcrsuBXGxVYAZFC1hPUViiRXLC5Kup4G9aBkFoPimV";
const THIRD_HOST = "https://third.example";
const THIRD_NODE_DID = "did:key:z6MkvDqGT54cXesYGvABpF1UapVNwjCqRcafi4Px6Thv5T3Z";

type RegistryNode = { did: string; url: string };
type RegistrySpace = {
  space: string;
  nodes: Array<{ did: string; mode: "read-write" | "read-only" }>;
};
interface V2Answer {
  nodes?: RegistryNode[];
  spaces?: RegistrySpace[];
  encryptionNode?: string | null;
  sequence?: number;
}
type RegistryAnswer = "not-found" | "down" | "v1-only" | V2Answer;

interface FakeNetwork {
  requests: string[];
  hostDelegations: string[];
  v2Lookups(): string[];
  v1Lookups(): string[];
}

let restoreFetch: (() => void) | undefined;
afterEach(() => {
  restoreFetch?.();
  restoreFetch = undefined;
});

function spaceId(address: string, chainId: number, name: string): string {
  return `tinycloud:pkh:eip155:${chainId}:${address}:${name}`;
}

function signedSpaceId(spaceIdValue: string): string {
  return spaceIdValue.toLowerCase();
}

function sessionSpelling(signedSpace: string, address: string): string {
  const match = /^(tinycloud:pkh:eip155:[1-9][0-9]*:)0x[0-9a-f]{40}(:[^/?#\s]+)$/.exec(signedSpace);
  return match === null ? signedSpace : `${match[1]}${address}${match[2]}`;
}

function wasmBindings(): IWasmBindings {
  const sessionManager: ISessionManager = {
    createSessionKey: (id: string) => id,
    replaceSessionKey: (_jwk: object, keyId: string) => keyId,
    renameSessionKeyId: () => {},
    getDID: (keyId: string) => `did:key:${keyId}`,
    jwk: () => JSON.stringify({ kty: "OKP", kid: "session-key" }),
  };
  return {
    invoke: async () => undefined,
    prepareSession: () => {
      throw new Error("not used");
    },
    completeSessionSetup: () => {
      throw new Error("not used");
    },
    ensureEip55: (address: string) => address,
    makeSpaceId: (address: string, chainId: number, prefix: string) =>
      spaceId(address, chainId, prefix),
    createDelegation: async () => {
      throw new Error("not used");
    },
    generateHostSIWEMessage: () => HOST_SIWE,
    siweToDelegationHeaders: () => ({ Authorization: "Bearer host" }),
    protocolVersion: () => 1,
    vault_encrypt: () => new Uint8Array(),
    vault_decrypt: () => new Uint8Array(),
    vault_derive_key: () => new Uint8Array(),
    vault_x25519_from_seed: () => ({ publicKey: new Uint8Array(), privateKey: new Uint8Array() }),
    vault_x25519_dh: () => new Uint8Array(),
    vault_random_bytes: () => new Uint8Array(),
    vault_sha256: () => new Uint8Array(),
    createSessionManager: () => sessionManager,
  };
}

function wallet(signatures: string[], chainId = 1): ISigner {
  return {
    getAddress: () => ownerKey.getAddress(),
    getChainId: async () => chainId,
    signMessage: async (message: string) => {
      signatures.push(message);
      return "0xsigned";
    },
  };
}

function restoredSession(address: string, chainId = 1): TinyCloudSession {
  return {
    address,
    chainId,
    sessionKey: "session-key",
    spaceId: spaceId(address, chainId, "default"),
    delegationCid: "bafy-restored",
    delegationHeader: { Authorization: "Bearer restored" },
    verificationMethod: "did:key:restored#restored",
    jwk: { kty: "OKP", kid: "session-key" },
    siwe: "example.com wants you to sign in...",
    signature: "0xrestored",
  };
}

function signedV2Payload(
  subject: string,
  primarySpaceId: string,
  answer: V2Answer,
): LocationRecordV2Payload {
  const nodes = answer.nodes ?? [{ did: HOST_NODE_DID, url: HOST }];
  const spaces = answer.spaces ?? (nodes[0] === undefined
    ? []
    : [{
      space: signedSpaceId(primarySpaceId),
      nodes: [{ did: nodes[0].did, mode: "read-write" as const }],
    }]);
  const encryptionNode = answer.encryptionNode === undefined
    ? nodes[0]?.did ?? null
    : answer.encryptionNode;
  return {
    version: 2,
    subject,
    nodes,
    spaces,
    encryptionNode,
    updated_at: "2026-10-18T00:00:00.000Z",
    sequence: answer.sequence ?? 1,
  };
}

interface Scenario {
  registry: RegistryAnswer[];
  host?: string;
  persistedHosts?: string[];
  chainId?: number;
  sessionActivation?: "skipped" | "not-found";
  config?: Partial<NodeUserAuthorizationConfig>;
  /** ReCap resources the restored session names; the default names none. */
  recapResources?: (spaceId: (name: string) => string, address: string) => string[];
  identities?: Record<string, string>;
  onRequest?: (url: string, init?: RequestInit) => Response | Error | Promise<Response | Error> | undefined;
}

async function restoredOwner(scenario: Scenario) {
  const address = await ownerKey.getAddress();
  const chainId = scenario.chainId ?? 1;
  const session = restoredSession(address, chainId);
  if (scenario.recapResources) {
    const att = Object.fromEntries(scenario.recapResources((name) => spaceId(address, chainId, name), address)
      .map((resource) => [resource, { "tinycloud.kv/get": [{}] }]));
    session.siwe = `Resources:\n- urn:recap:${Buffer.from(JSON.stringify({ att })).toString("base64url")}`;
  }
  const primarySpaceId = session.spaceId;
  const answers = [...scenario.registry];
  const network: FakeNetwork = {
    requests: [],
    hostDelegations: [],
    v2Lookups: () => network.requests.filter((url) => url.startsWith(`${REGISTRY}/v2/locations/`)),
    v1Lookups: () => network.requests.filter((url) => url.startsWith(`${REGISTRY}/v1/locations/`)),
  };
  const hostedByOrigin = new Map<string, Set<string>>();
  const identityByOrigin: Record<string, string> = {
    [HOST]: HOST_NODE_DID,
    [OTHER_HOST]: OTHER_NODE_DID,
    [THIRD_HOST]: THIRD_NODE_DID,
    ...scenario.identities,
  };
  const original = globalThis.fetch;
  restoreFetch = () => {
    globalThis.fetch = original;
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    network.requests.push(url);
    if (scenario.onRequest) {
      const override = await scenario.onRequest(url, init);
      if (override instanceof Error) throw override;
      if (override instanceof Response) return override;
    }
    const v2Prefix = `${REGISTRY}/v2/locations/`;
    if (url.startsWith(v2Prefix)) {
      const answer = answers.length > 1 ? answers.shift()! : answers[0] ?? "not-found";
      if (answer === "down") return new Response("down", { status: 503 });
      if (answer === "not-found" || answer === "v1-only") {
        return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404 });
      }
      const registryAddress = decodeURIComponent(url.slice(v2Prefix.length));
      const payload = signedV2Payload(pkhDid(registryAddress, 1), primarySpaceId, answer);
      const record = await signLocationRecordV2(payload, {
        type: "did:pkh",
        signMessage: (message) => ownerKey.signMessage(message),
      });
      for (const signedSpace of payload.spaces) {
        for (const membership of signedSpace.nodes) {
          const node = payload.nodes.find((candidate) => candidate.did === membership.did);
          if (!node) continue;
          const origin = new URL(node.url).origin;
          const hosted = hostedByOrigin.get(origin) ?? new Set<string>();
          hosted.add(sessionSpelling(signedSpace.space, address));
          hostedByOrigin.set(origin, hosted);
        }
      }
      return Response.json({ record });
    }
    const v1Prefix = `${REGISTRY}/v1/locations/`;
    if (url.startsWith(v1Prefix)) {
      const answer = answers[0] ?? "not-found";
      if (answer === "down") return new Response("down", { status: 503 });
      if (answer !== "v1-only") return new Response(REGISTRY_NOT_FOUND_BODY, { status: 404 });
      const subject = decodeURIComponent(url.slice(v1Prefix.length));
      const record = await signLocationRecord(
        {
          version: 1,
          subject,
          multiaddrs: ["/dns4/stale.example/tcp/443/https"],
          updated_at: "2026-10-18T00:00:00.000Z",
          sequence: 1,
        },
        { type: "did:pkh", signMessage: (message) => ownerKey.signMessage(message) },
      );
      return Response.json({ record });
    }

    const parsed = new URL(url);
    const origin = parsed.origin;
    const nodeDid = identityByOrigin[origin] ?? HOST_NODE_DID;
    if (parsed.pathname === "/info") {
      return Response.json({ protocol: 1, version: "1.0.0", features: [], nodeId: nodeDid });
    }
    if (parsed.pathname === "/.well-known/tinycloud/node-keys") {
      return Response.json({ nodeDid, shareInvitationPublicKey: "A".repeat(43) });
    }
    if (parsed.pathname.startsWith("/peer/generate/")) return new Response("peer-id");
    if (parsed.pathname === "/delegate" && init?.method === "POST") {
      const authorization = new Headers(init.headers).get("authorization");
      const hosted = hostedByOrigin.get(origin) ?? new Set<string>();
      if (authorization === "Bearer host") {
        network.hostDelegations.push(origin);
        hosted.add(primarySpaceId);
        hostedByOrigin.set(origin, hosted);
        return Response.json({ activated: [...hosted], skipped: [] });
      }
      if (scenario.sessionActivation === "not-found") {
        return new Response("not found", { status: 404 });
      }
      if (scenario.sessionActivation === "skipped") {
        return Response.json({ activated: [], skipped: [primarySpaceId] });
      }
      return hosted.has(primarySpaceId)
        ? Response.json({ activated: [...hosted], skipped: [] })
        : Response.json({ activated: [], skipped: [primarySpaceId] });
    }
    throw new Error(`unexpected request: ${url}`);
  }) as typeof fetch;

  const signatures: string[] = [];
  const auth = new NodeUserAuthorization({
    signer: wallet(signatures, chainId),
    wasmBindings: wasmBindings(),
    signStrategy: { type: "auto-sign" },
    domain: "example.com",
    sessionStorage: new MemorySessionStorage(),
    tinycloudRegistryUrl: REGISTRY,
    autoDiscoverLocalNode: false,
    ...(scenario.host === undefined ? {} : { tinycloudHosts: [scenario.host] }),
    spaceCreationHandler: {
      confirmSpaceCreation: async () => true,
      onSpaceCreationFailed: () => {},
    },
    ...scenario.config,
  });
  auth.setRestoredTinyCloudSession(session, scenario.persistedHosts);
  return {
    auth,
    address,
    spaceId: (name: string) => spaceId(address, chainId, name),
    network,
    signatures,
  };
}

test("default routing uses signed full-space membership and verifies both node identity surfaces", async () => {
  const owner = await restoredOwner({
    chainId: 137,
    host: STALE_HOST,
    persistedHosts: [STALE_HOST],
    registry: [{
      nodes: [
        { did: HOST_NODE_DID, url: HOST },
        { did: OTHER_NODE_DID, url: OTHER_HOST },
      ],
      spaces: [{
        space: signedSpaceId(spaceId(await ownerKey.getAddress(), 137, "default")),
        nodes: [
          { did: HOST_NODE_DID, mode: "read-write" },
          { did: OTHER_NODE_DID, mode: "read-write" },
        ],
      }],
      encryptionNode: OTHER_NODE_DID,
    }],
  });

  await owner.auth.ensureSpaceExists();

  const hostActivation = owner.network.requests.indexOf(`${HOST}/delegate`);
  const replicaActivation = owner.network.requests.indexOf(`${OTHER_HOST}/delegate`);
  expect(owner.auth.hosts).toEqual([HOST, OTHER_HOST]);
  expect(owner.network.v2Lookups()).toContain(
    `${REGISTRY}/v2/locations/${encodeURIComponent(owner.address)}`,
  );
  expect(owner.network.v1Lookups()).toEqual([]);
  for (const [url, activation] of [
    [`${HOST}/info`, hostActivation],
    [`${HOST}/.well-known/tinycloud/node-keys`, hostActivation],
    [`${OTHER_HOST}/info`, replicaActivation],
    [`${OTHER_HOST}/.well-known/tinycloud/node-keys`, replicaActivation],
  ] as const) {
    expect(owner.network.requests.indexOf(url)).toBeGreaterThanOrEqual(0);
    expect(owner.network.requests.indexOf(url)).toBeLessThan(activation);
  }
  expect(owner.network.requests.some((url) => url.startsWith(`${STALE_HOST}/`))).toBe(false);
  expect(owner.signatures).toEqual([]);
  expect(owner.network.hostDelegations).toEqual([]);
});

test("true absence in v2 and v1 keeps default onboarding and host-SIWE creation", async () => {
  const owner = await restoredOwner({ registry: ["not-found"] });

  await owner.auth.ensureSpaceExists();

  expect(owner.auth.hosts).toEqual([DEFAULT_TINYCLOUD_FALLBACK_HOST]);
  expect(owner.network.v2Lookups().length).toBeGreaterThan(0);
  expect(owner.network.v1Lookups().length).toBeGreaterThan(0);
  expect(owner.network.hostDelegations).toContain(DEFAULT_TINYCLOUD_FALLBACK_HOST);
  expect(owner.signatures.length).toBeGreaterThan(0);
});

test("true absence uses the explicit host hint only after both registry namespaces return not-found", async () => {
  const owner = await restoredOwner({ registry: ["not-found"], host: HOST });

  await owner.auth.ensureSpaceExists();

  expect(owner.auth.hosts).toEqual([HOST]);
  expect(owner.network.v2Lookups().length).toBeGreaterThan(0);
  expect(owner.network.v1Lookups().length).toBeGreaterThan(0);
  expect(owner.network.hostDelegations).toContain(HOST);
  expect(owner.signatures.length).toBeGreaterThan(0);
});

test("a v1-only entry is unavailable and cannot use explicit or persisted stale hosts", async () => {
  const owner = await restoredOwner({
    registry: ["v1-only"],
    host: STALE_HOST,
    persistedHosts: [STALE_HOST],
  });

  await expect(owner.auth.ensureSpaceExists()).rejects.toBeInstanceOf(RegistryUnavailableError);

  expect(owner.network.v2Lookups().length).toBeGreaterThan(0);
  expect(owner.network.v1Lookups().length).toBeGreaterThan(0);
  expect(owner.network.requests.every((url) => url.startsWith(`${REGISTRY}/`))).toBe(true);
  expect(owner.network.hostDelegations).toEqual([]);
  expect(owner.signatures).toEqual([]);
});

test("a known-owner registry outage cannot be bypassed with use-host", async () => {
  const sequenceStore = createInMemoryRegistrySequenceStore();
  await sequenceStore.set(await ownerKey.getAddress(), 0);
  const owner = await restoredOwner({
    registry: ["down"],
    host: STALE_HOST,
    persistedHosts: [STALE_HOST],
    config: { registrySequenceStore: sequenceStore, onNodeNotFound: () => ({ action: "use-host", host: HOST }) },
  });

  await expect(owner.auth.ensureSpaceExists()).rejects.toBeInstanceOf(RegistryUnavailableError);

  expect(owner.network.requests.every((url) => url.startsWith(`${REGISTRY}/`))).toBe(true);
  expect(owner.network.hostDelegations).toEqual([]);
  expect(owner.signatures).toEqual([]);
});

test("a known-owner unavailable callback can retry and resolve the current signed route", async () => {
  const attempts: number[] = [];
  const address = await ownerKey.getAddress();
  const defaultSpace = spaceId(address, 1, "default");
  const sequenceStore = createInMemoryRegistrySequenceStore();
  await sequenceStore.set(address, 0);
  const owner = await restoredOwner({
    registry: [
      "down",
      {
        nodes: [{ did: HOST_NODE_DID, url: HOST }],
        spaces: [{ space: signedSpaceId(defaultSpace), nodes: [{ did: HOST_NODE_DID, mode: "read-write" }] }],
      },
    ],
    config: {
      registrySequenceStore: sequenceStore,
      onNodeNotFound: ({ attempt }) => {
        attempts.push(attempt);
        return { action: "retry" };
      },
    },
  });

  await owner.auth.ensureSpaceExists();

  expect(attempts).toEqual([1]);
  expect(owner.auth.hosts).toEqual([HOST]);
  expect(owner.network.v2Lookups().length).toBeGreaterThan(1);
  expect(owner.signatures).toEqual([]);
});

test("registered resources without exact full-space membership are not routed for hosting or writes", async () => {
  const address = await ownerKey.getAddress();
  const defaultSpace = spaceId(address, 1, "default");
  const owner = await restoredOwner({
    registry: [{
      nodes: [{ did: HOST_NODE_DID, url: HOST }],
      spaces: [{
        space: signedSpaceId(defaultSpace),
        nodes: [{ did: HOST_NODE_DID, mode: "read-only" }],
      }],
    }],
    host: HOST,
  });

  await expect(owner.auth.resolveResourceDestinations(owner.spaceId("secrets"), "host"))
    .rejects.toBeInstanceOf(NodeNotFoundError);
  await expect(owner.auth.resolveResourceDestinations(defaultSpace, "write"))
    .rejects.toBeInstanceOf(NodeNotFoundError);
  expect(owner.network.hostDelegations).toEqual([]);
  expect(owner.signatures).toEqual([]);
});

test("a registered primary activation failure does not fall back to host-SIWE approval", async () => {
  const address = await ownerKey.getAddress();
  const defaultSpace = spaceId(address, 1, "default");
  const owner = await restoredOwner({
    registry: [{
      nodes: [{ did: HOST_NODE_DID, url: HOST }],
      spaces: [{ space: signedSpaceId(defaultSpace), nodes: [{ did: HOST_NODE_DID, mode: "read-write" }] }],
    }],
    host: HOST,
    sessionActivation: "skipped",
  });

  await expect(owner.auth.ensureSpaceExists()).rejects.toThrow();

  expect(owner.network.hostDelegations).toEqual([]);
  expect(owner.signatures).toEqual([]);
});

test("a registered 404 activation does not fall back to host-SIWE approval", async () => {
  const address = await ownerKey.getAddress();
  const defaultSpace = spaceId(address, 1, "default");
  const owner = await restoredOwner({
    registry: [{
      nodes: [{ did: HOST_NODE_DID, url: HOST }],
      spaces: [{ space: signedSpaceId(defaultSpace), nodes: [{ did: HOST_NODE_DID, mode: "read-write" }] }],
    }],
    host: HOST,
    sessionActivation: "not-found",
  });

  await expect(owner.auth.ensureSpaceExists()).rejects.toThrow();

  expect(owner.network.hostDelegations).toEqual([]);
  expect(owner.signatures).toEqual([]);
});

test("multi-host sign-in succeeds when at least one registered host is reachable", async () => {
  const defaultSpace = spaceId(await ownerKey.getAddress(), 1, "default");
  const owner = await restoredOwner({
    host: STALE_HOST,
    persistedHosts: [STALE_HOST],
    registry: [{
      nodes: [
        { did: HOST_NODE_DID, url: HOST },
        { did: OTHER_NODE_DID, url: OTHER_HOST },
      ],
      spaces: [{
        space: signedSpaceId(defaultSpace),
        nodes: [
          { did: HOST_NODE_DID, mode: "read-write" },
          { did: OTHER_NODE_DID, mode: "read-write" },
        ],
      }],
    }],
    onRequest: (url) => {
      if (url.startsWith(HOST)) return new TypeError("host 1 offline");
      return undefined;
    },
  });

  await owner.auth.ensureSpaceExists();

  expect(owner.auth.hosts).toEqual([OTHER_HOST]);
  expect(owner.auth.activeNodeInfo?.url).toBe(OTHER_HOST);
  expect(owner.auth.activeNodeInfo?.nodeDid).toBe(OTHER_NODE_DID);
});

test("registered owner fails closed with NodeUnreachableError when all registered hosts are offline", async () => {
  const defaultSpace = spaceId(await ownerKey.getAddress(), 1, "default");
  const owner = await restoredOwner({
    host: STALE_HOST,
    persistedHosts: [STALE_HOST],
    registry: [{
      nodes: [
        { did: HOST_NODE_DID, url: HOST },
        { did: OTHER_NODE_DID, url: OTHER_HOST },
      ],
      spaces: [{
        space: signedSpaceId(defaultSpace),
        nodes: [
          { did: HOST_NODE_DID, mode: "read-write" },
          { did: OTHER_NODE_DID, mode: "read-write" },
        ],
      }],
    }],
    onRequest: (url) => {
      if (url.startsWith(HOST) || url.startsWith(OTHER_HOST) || url.startsWith(DEFAULT_TINYCLOUD_FALLBACK_HOST)) {
        return new TypeError("connection refused");
      }
      return undefined;
    },
  });

  await expect(owner.auth.ensureSpaceExists()).rejects.toBeInstanceOf(NodeUnreachableError);
  expect(owner.network.requests.some((url) => url.startsWith(DEFAULT_TINYCLOUD_FALLBACK_HOST))).toBe(false);
  expect(owner.auth.activeNodeInfo).toBeNull();
});

test("prefers verified *.local.tinycloud.link LAN HTTPS over remote *.tinycloud.link and evicts on failure", async () => {
  const remoteLink = "https://tc-abc123456789.tinycloud.link";
  const lanLink = "https://tc-abc123456789.local.tinycloud.link:8443";
  const defaultSpace = spaceId(await ownerKey.getAddress(), 1, "default");
  const owner = await restoredOwner({
    host: remoteLink,
    persistedHosts: [remoteLink],
    config: { autoDiscoverLocalNode: true },
    registry: [{
      nodes: [{ did: HOST_NODE_DID, url: remoteLink }],
      spaces: [{
        space: signedSpaceId(defaultSpace),
        nodes: [{ did: HOST_NODE_DID, mode: "read-write" }],
      }],
    }],
    onRequest: (url) => {
      if (url.startsWith(`${lanLink}/healthz`)) return new Response("ok", { status: 200 });
      if (url.startsWith(`${remoteLink}/healthz`)) return new Response("ok", { status: 200 });
      if (url === `${lanLink}/delegate`) {
        return Response.json({ activated: [defaultSpace], skipped: [] });
      }
      return undefined;
    },
  });

  await owner.auth.ensureSpaceExists();

  expect(owner.auth.activeNodeInfo?.url).toBe(lanLink);
  expect(owner.auth.activeNodeInfo?.transport).toBe("lan-https");
  expect((await owner.auth.resolveResourceDestinations(defaultSpace, "write")).map((d) => d.url)).toEqual([lanLink]);

  owner.auth.evictVerifiedLanShortcut(lanLink);
  expect((await owner.auth.resolveResourceDestinations(defaultSpace, "write")).map((d) => d.url)).toEqual([remoteLink]);
  expect(owner.auth.activeNodeInfo?.url).toBe(remoteLink);
  expect(owner.auth.activeNodeInfo?.transport).toBe("remote-https");
});

test("unregistered owner with explicit localNodeUrl fails closed instead of falling back to node.tinycloud.xyz", async () => {
  const owner = await restoredOwner({
    registry: ["not-found"],
    config: {
      localNodeUrl: "http://127.0.0.1:8081",
      autoDiscoverLocalNode: true,
    },
    onRequest: (url) => {
      if (url.startsWith("http://127.0.0.1:8081")) {
        return new TypeError("local node stopped");
      }
      return undefined;
    },
  });

  await expect(owner.auth.ensureSpaceExists()).rejects.toBeInstanceOf(NodeUnreachableError);
  expect(owner.network.requests.some((url) => url.startsWith(DEFAULT_TINYCLOUD_FALLBACK_HOST))).toBe(false);
});

const ENCRYPTION_NETWORK = (address: string) => `urn:tinycloud:encryption:did:pkh:eip155:1:${address}:default`;

async function multiSpaceRecord(answer: {
  primary: string[];
  photos: string[];
  encryptionNode?: string | null;
  nodes?: RegistryNode[];
}): Promise<V2Answer> {
  const address = await ownerKey.getAddress();
  return {
    nodes: answer.nodes ?? [
      { did: HOST_NODE_DID, url: HOST },
      { did: OTHER_NODE_DID, url: OTHER_HOST },
      { did: THIRD_NODE_DID, url: THIRD_HOST },
    ],
    spaces: [
      { space: signedSpaceId(spaceId(address, 1, "default")), nodes: answer.primary.map((did) => ({ did, mode: "read-write" as const })) },
      { space: signedSpaceId(spaceId(address, 1, "photos")), nodes: answer.photos.map((did) => ({ did, mode: "read-write" as const })) },
    ],
    encryptionNode: answer.encryptionNode ?? null,
  };
}

const delegations = (requests: string[]) => requests.filter((url) => url.endsWith("/delegate"));

test("redundant hosts of the primary and of another requested space fail over to each other", async () => {
  const owner = await restoredOwner({
    registry: [await multiSpaceRecord({
      primary: [HOST_NODE_DID, OTHER_NODE_DID],
      photos: [OTHER_NODE_DID, THIRD_NODE_DID],
    })],
    recapResources: (space) => [`${space("default")}/kv/`, `${space("photos")}/kv/`],
    onRequest: (url) => url.startsWith(HOST) ? new TypeError("host 1 offline") : undefined,
  });

  await owner.auth.ensureSpaceExists();

  expect(owner.auth.hosts).toEqual([OTHER_HOST]);
  expect(owner.auth.activeNodeInfo?.url).toBe(OTHER_HOST);
  // OTHER_HOST serves both spaces and is activated once.
  expect(delegations(owner.network.requests)).toEqual([`${OTHER_HOST}/delegate`, `${THIRD_HOST}/delegate`]);
});

test("another requested space whose sole host is offline surfaces PartialNodeWriteError", async () => {
  const owner = await restoredOwner({
    registry: [await multiSpaceRecord({ primary: [HOST_NODE_DID], photos: [OTHER_NODE_DID] })],
    recapResources: (space) => [`${space("default")}/kv/`, `${space("photos")}/kv/`],
    onRequest: (url) => url.startsWith(OTHER_HOST) ? new TypeError("connection refused") : undefined,
  });

  const error = await owner.auth.ensureSpaceExists().then(() => undefined, (caught: unknown) => caught);

  expect(error).toBeInstanceOf(PartialNodeWriteError);
  expect((error as PartialNodeWriteError).succeeded).toEqual([HOST]);
  expect((error as PartialNodeWriteError).failed.map(({ url }) => url)).toEqual([OTHER_HOST]);
  expect(owner.auth.hosts).toEqual([HOST]);
  expect(owner.auth.activeNodeInfo?.url).toBe(HOST);
});

test("an offline encryption node surfaces PartialNodeWriteError", async () => {
  const owner = await restoredOwner({
    registry: [await multiSpaceRecord({ primary: [HOST_NODE_DID], photos: [HOST_NODE_DID], encryptionNode: THIRD_NODE_DID })],
    recapResources: (space, address) => [`${space("default")}/kv/`, ENCRYPTION_NETWORK(address)],
    onRequest: (url) => url.startsWith(THIRD_HOST) ? new TypeError("connection refused") : undefined,
  });

  const error = await owner.auth.ensureSpaceExists().then(() => undefined, (caught: unknown) => caught);

  expect(error).toBeInstanceOf(PartialNodeWriteError);
  expect((error as PartialNodeWriteError).succeeded).toEqual([HOST]);
  expect((error as PartialNodeWriteError).failed.map(({ url }) => url)).toEqual([THIRD_HOST]);
  expect(owner.auth.hosts).toEqual([HOST]);
});

test("a failed LAN shortcut on another space's host or the encryption node falls back to its remote origin", async () => {
  const photosRemote = "https://tc-photos12345.tinycloud.link";
  const photosLan = "https://tc-photos12345.local.tinycloud.link:8443";
  const encryptionRemote = "https://tc-crypto12345.tinycloud.link";
  const encryptionLan = "https://tc-crypto12345.local.tinycloud.link:8443";
  const owner = await restoredOwner({
    registry: [await multiSpaceRecord({
      nodes: [
        { did: HOST_NODE_DID, url: HOST },
        { did: OTHER_NODE_DID, url: photosRemote },
        { did: THIRD_NODE_DID, url: encryptionRemote },
      ],
      primary: [HOST_NODE_DID],
      photos: [OTHER_NODE_DID],
      encryptionNode: THIRD_NODE_DID,
    })],
    identities: {
      [photosRemote]: OTHER_NODE_DID,
      [photosLan]: OTHER_NODE_DID,
      [encryptionRemote]: THIRD_NODE_DID,
      [encryptionLan]: THIRD_NODE_DID,
    },
    recapResources: (space, address) => [`${space("default")}/kv/`, `${space("photos")}/kv/`, ENCRYPTION_NETWORK(address)],
    onRequest: (url) => url.includes(".local.tinycloud.link") ? new TypeError("off the LAN") : undefined,
  });
  const shortcuts = (owner.auth as unknown as {
    verifiedLanByNodeDid: Map<string, { url: string; remoteUrl: string; latencyMs: number }>;
  }).verifiedLanByNodeDid;
  shortcuts.set(OTHER_NODE_DID, { url: photosLan, remoteUrl: photosRemote, latencyMs: 1 });
  shortcuts.set(THIRD_NODE_DID, { url: encryptionLan, remoteUrl: encryptionRemote, latencyMs: 1 });

  await owner.auth.ensureSpaceExists();

  expect(delegations(owner.network.requests)).toEqual([
    `${HOST}/delegate`,
    `${photosRemote}/delegate`,
    `${encryptionRemote}/delegate`,
  ]);
  expect(owner.network.requests.some((url) => url.startsWith(`${photosLan}/`))).toBe(true);
  expect(owner.network.requests.some((url) => url.startsWith(`${encryptionLan}/`))).toBe(true);
  expect(shortcuts.size).toBe(0);
  expect(owner.auth.hosts).toEqual([HOST]);
});

test("a derived LAN probe during session activation is bounded by LOCAL_LINK_PROBE_TIMEOUT_MS", async () => {
  const remoteLink = "https://tc-slow12345678.tinycloud.link";
  const defaultSpace = spaceId(await ownerKey.getAddress(), 1, "default");
  const abortedProbes: string[] = [];
  const abortReasons: unknown[] = [];
  const owner = await restoredOwner({
    config: { autoDiscoverLocalNode: true },
    registry: [{
      nodes: [{ did: HOST_NODE_DID, url: remoteLink }],
      spaces: [{ space: signedSpaceId(defaultSpace), nodes: [{ did: HOST_NODE_DID, mode: "read-write" }] }],
    }],
    onRequest: (url, init) => {
      if (!url.includes(".local.tinycloud.link")) return undefined;
      // An off-LAN address that never answers: only an abort ends the request.
      return new Promise<Error>((resolve) => {
        init?.signal?.addEventListener("abort", () => {
          abortedProbes.push(url);
          abortReasons.push(init?.signal?.reason);
          resolve(new DOMException("aborted", "AbortError"));
        }, { once: true });
      });
    },
  });

  // A monotonic OS clock, independent of `performance.now` and `setSystemTime` in other test files.
  const startedNs = process.hrtime.bigint();
  await owner.auth.ensureSpaceExists();
  const elapsed = Number(process.hrtime.bigint() - startedNs) / 1e6;

  expect(abortedProbes.length).toBeGreaterThan(0);
  expect(abortReasons.length).toBeGreaterThan(0);
  for (const reason of abortReasons) {
    expect(reason).toBeInstanceOf(DOMException);
    expect((reason as DOMException).name).toBe("TimeoutError");
  }
  expect(elapsed).toBeGreaterThanOrEqual(LOCAL_LINK_PROBE_TIMEOUT_MS - 50);
  expect(elapsed).toBeLessThan(LOCAL_LINK_PROBE_TIMEOUT_MS + 2_000);
  expect(owner.auth.activeNodeInfo?.url).toBe(remoteLink);
  expect(delegations(owner.network.requests)).toEqual([`${remoteLink}/delegate`]);
});
