import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { privateKeyToAccount } from "viem/accounts";

import type * as PolicyModule from "./registry-policy";
import { installTestWebLocks } from "./test-support/web-locks";

import {
  DEFAULT_TINYCLOUD_FALLBACK_HOST,
  multiaddrToHttpUrl,
  signLocationRecordV2,
  type LocationRecordV2Payload,
  type WebStorageLike,
} from "./location";
import {
  DEFAULT_NEW_USER_HOST,
  NodeNotFoundError,
  NodeRegistryEntryExistsError,
  NodeUnreachableError,
  RegistryUnavailableError,
  assertSpaceCreationAllowed,
  createInMemoryRegistrySequenceStore,
  createLocalStorageRegistrySequenceStore,
  lookupOwnerRegistryVerdict,
  registryOwnerSubjectV1,
  resolveFailClosedTinyCloudHosts,
  resolveOwnerHosts,
  resolveRegistryResource,
  unregisteredSpaceNameFromError,
  type NodeNotFoundContext,
} from "./registry-policy";
import {
  REGISTRY_LOOKUP_MAX_BODY_BYTES,
  REGISTRY_NOT_FOUND_BODY,
  RegistryLookupInputError,
  type RegistryVerdict,
} from "./registry-verdict";

const REGISTRY = "https://registry.test";
// Test-only key, also used by location.test.ts and the frozen registry vectors.
const owner = privateKeyToAccount(
  "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
);
const SUBJECT = registryOwnerSubjectV1(owner.address);
const OWNER_KEY = owner.address;
const V2_LOOKUP_URL = `${REGISTRY}/v2/locations/${encodeURIComponent(OWNER_KEY)}`;
const V1_LOOKUP_URL = `${REGISTRY}/v1/locations/${encodeURIComponent(SUBJECT)}`;
const LOOKUP_URL = V2_LOOKUP_URL;
const vectors = await Bun.file(
  `${import.meta.dir}/../test-vectors/registry-v2/registry-v2.json`,
).json() as { records: Array<{ id: string; record: { nodes: Array<{ did: string }> } }> };
const NODE_DIDS = vectors.records.find(({ id }) => id === "split-data-and-encryption")!.record.nodes.map(({ did }) => did);

async function recordBody(multiaddrs: string[], sequence: number): Promise<string> {
  const nodes = multiaddrs.map((multiaddr, index) => ({
    did: NODE_DIDS[index]!,
    url: multiaddrToHttpUrl(multiaddr),
  }));
  const payload: LocationRecordV2Payload = {
    version: 2,
    subject: SUBJECT,
    nodes,
    spaces: [],
    encryptionNode: nodes[0]?.did ?? null,
    updated_at: "2026-10-18T00:00:00.000Z",
    sequence,
  };
  const record = await signLocationRecordV2(
    payload,
    { type: "did:pkh", signMessage: (message) => owner.signMessage({ message }) },
  );
  return JSON.stringify({ record });
}

const notFound = (): Response => new Response(REGISTRY_NOT_FOUND_BODY, { status: 404 });

/** A registry that answers each lookup with the next response; every request is recorded. */
function registry(
  answers: Array<() => Response | Promise<Response>>,
  requests: string[] = [],
): typeof fetch {
  return (async (input: string | URL | Request) => {
    requests.push(String(input));
    const next = answers.shift();
    if (!next) throw new Error(`unexpected request: ${String(input)}`);
    return next();
  }) as typeof fetch;
}

function memoryStorage(initial: Record<string, string> = {}): WebStorageLike {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

function unavailableReason(verdict: RegistryVerdict): string | undefined {
  return verdict.status === "unavailable" ? verdict.reason : undefined;
}

describe("registryOwnerSubjectV1", () => {
  it("keys on the checksummed signer address and the configured chain only", () => {
    expect(registryOwnerSubjectV1(owner.address.toLowerCase())).toBe(
      `did:pkh:eip155:1:${owner.address}`,
    );
    expect(registryOwnerSubjectV1(owner.address, 8453)).toBe(
      `did:pkh:eip155:8453:${owner.address}`,
    );
  });
});

describe("resolveOwnerHosts", () => {
  it("reads the registry's not-found as unregistered and remembers nothing", async () => {
    const sequenceStore = createInMemoryRegistrySequenceStore();
    const requests: string[] = [];
    const verdict = await resolveOwnerHosts(SUBJECT, {
      registryUrl: REGISTRY,
      sequenceStore,
      fetch: registry([notFound, notFound], requests),
    });

    expect(verdict).toEqual({ status: "unregistered", subject: SUBJECT, source: "offchain", hosts: [] });
    expect(requests).toEqual([V2_LOOKUP_URL, V1_LOOKUP_URL]);
    expect(await sequenceStore.get(OWNER_KEY)).toBeUndefined();
  });

  it("remembers a registered owner: a later not-found or older record is unavailable", async () => {
    const sequenceStore = createInMemoryRegistrySequenceStore();
    const body5 = await recordBody(["/dns4/my.node.example/tcp/443/https"], 5);
    const body4 = await recordBody(["/dns4/old.node.example/tcp/443/https"], 4);
    const fetchFn = registry([
      () => new Response(body5),
      notFound,
      () => new Response(body4),
      () => new Response(body5),
    ]);
    const lookup = () => resolveOwnerHosts(SUBJECT, { registryUrl: REGISTRY, sequenceStore, fetch: fetchFn });

    const first = await lookup();
    expect(first.status).toBe("registered");
    expect(first.hosts).toEqual([{ nodeDid: NODE_DIDS[0], urls: ["https://my.node.example"], source: "offchain" }]);
    expect(await sequenceStore.get(OWNER_KEY)).toBe(5);
    expect(unavailableReason(await lookup())).toBe("not-found-after-registered");
    expect(unavailableReason(await lookup())).toBe("rollback");
    expect((await lookup()).status).toBe("registered");
  });

  it.each([
    ["a 404 that is not the registry's", () => new Response("<html>not found</html>", { status: 404 }), "malformed-response"],
    [
      "a declared oversize body",
      () => new Response("{}", { headers: { "content-length": String(REGISTRY_LOOKUP_MAX_BODY_BYTES + 1) } }),
      "oversize-response",
    ],
    ["a streamed oversize body", () => new Response(" ".repeat(REGISTRY_LOOKUP_MAX_BODY_BYTES + 1)), "oversize-response"],
    ["a body that is not UTF-8", () => new Response(Uint8Array.of(0xff, 0xfe), { status: 404 }), "malformed-response"],
  ] as const)("fails closed on %s", async (_label, answer, reason) => {
    const verdict = await resolveOwnerHosts(SUBJECT, {
      registryUrl: REGISTRY,
      fetch: registry([answer]),
    });
    expect(unavailableReason(verdict)).toBe(reason);
  });


  it.each([
    ["a lowercase address", `did:pkh:eip155:1:${owner.address.toLowerCase()}`],
    ["a did:key that is not an Ed25519 key", `did:key:z${"6".repeat(48)}`],
    ["an unbounded subject", `did:key:z${"1".repeat(32_000)}`],
  ])("rejects %s before any request", async (_label, subject) => {
    const requests: string[] = [];
    await expect(
      resolveOwnerHosts(subject, { registryUrl: REGISTRY, fetch: registry([notFound], requests) }),
    ).rejects.toBeInstanceOf(RegistryLookupInputError);
    expect(requests).toEqual([]);
  });
});

describe("createLocalStorageRegistrySequenceStore", () => {
  let platform: ReturnType<typeof installTestWebLocks>;
  beforeEach(() => { platform = installTestWebLocks(); });
  afterEach(() => platform.restore());
  it("keeps a registration across store instances on the same storage", async () => {
    const storage = memoryStorage();
    const body = await recordBody(["/dns4/my.node.example/tcp/443/https"], 2);
    await resolveOwnerHosts(SUBJECT, {
      registryUrl: REGISTRY,
      sequenceStore: createLocalStorageRegistrySequenceStore(storage),
      fetch: registry([() => new Response(body)]),
    });

    const reloaded = await resolveOwnerHosts(SUBJECT, {
      registryUrl: REGISTRY,
      sequenceStore: createLocalStorageRegistrySequenceStore(storage),
      fetch: registry([notFound]),
    });
    expect(unavailableReason(reloaded)).toBe("not-found-after-registered");
  });

  it("fails closed on corrupt storage instead of forgetting registrations", async () => {
    const store = createLocalStorageRegistrySequenceStore(
      memoryStorage({ "tinycloud.registrySequences.v2": "{not json" }),
    );
    const requests: string[] = [];
    const lookup = lookupOwnerRegistryVerdict(SUBJECT, {
      registryUrl: REGISTRY,
      sequenceStore: store,
      fetch: registry([notFound], requests),
    });
    await expect(lookup).rejects.toBeInstanceOf(RegistryUnavailableError);
    expect(requests).toEqual([]);
  });

  it("a failed write keeps a registered owner signed in and remembered for the page, warning once", async () => {
    // Fresh module instance (a query makes Bun load it again): the warning is once per process.
    const fresh = "write-failure";
    const policy: typeof PolicyModule = await import(`./registry-policy.ts?${fresh}`);
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    const sequenceStore = policy.createLocalStorageRegistrySequenceStore(storage);
    const body = await recordBody(["/dns4/my.node.example/tcp/443/https"], 4);
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const fetchFn = registry([() => new Response(body), notFound, () => new Response(body)]);
      const lookup = () => policy.resolveOwnerHosts(SUBJECT, { registryUrl: REGISTRY, sequenceStore, fetch: fetchFn });

      expect((await lookup()).status).toBe("registered");
      expect(unavailableReason(await lookup())).toBe("not-found-after-registered");
      expect((await lookup()).status).toBe("registered");
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("a failed read fails the lookup closed, before any request", async () => {
    const storage = memoryStorage();
    storage.getItem = () => {
      throw new Error("SecurityError");
    };
    const requests: string[] = [];
    const lookup = lookupOwnerRegistryVerdict(SUBJECT, {
      registryUrl: REGISTRY,
      sequenceStore: createLocalStorageRegistrySequenceStore(storage),
      fetch: registry([notFound], requests),
    });
    await expect(lookup).rejects.toBeInstanceOf(RegistryUnavailableError);
    expect(requests).toEqual([]);
  });
});

describe("resolveFailClosedTinyCloudHosts", () => {
  const base = { registryUrl: REGISTRY, autoDiscoverLocalNode: false } as const;

  it("routes a registered owner to the record's hosts in order", async () => {
    const requests: string[] = [];
    const body = await recordBody(
      ["/dns4/a.node.example/tcp/443/https", "/dns4/b.node.example/tcp/8443/https"],
      1,
    );
    const resolved = await resolveFailClosedTinyCloudHosts(owner.address.toLowerCase(), {
      ...base,
      fetch: registry([() => new Response(body)], requests),
    });

    expect(resolved.hosts).toEqual(["https://a.node.example", "https://b.node.example:8443"]);
    expect(resolved.verdict?.status).toBe("registered");
    expect(requests).toEqual([LOOKUP_URL]);
  });

  it("routes only unregistered owners to newUserHost", async () => {
    const byDefault = await resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      fetch: registry([notFound, notFound]),
    });
    expect(byDefault.hosts).toEqual([DEFAULT_NEW_USER_HOST]);

    const configured = await resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      newUserHost: "https://new-users.example/",
      fetch: registry([notFound, notFound]),
    });
    expect(configured.hosts).toEqual(["https://new-users.example"]);

    const refused = resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      newUserHost: null,
      fetch: registry([notFound, notFound]),
    });
    await expect(refused).rejects.toBeInstanceOf(NodeNotFoundError);
  });

  it("never routes a registered owner without a usable host anywhere else", async () => {
    const requests: string[] = [];
    const tombstone = await recordBody([], 3);
    const error = await resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      fetch: registry([() => new Response(tombstone)], requests),
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NodeNotFoundError);
    expect(error).toMatchObject({ code: "node_not_found", verdict: { status: "registered" } });
    expect(requests).toEqual([LOOKUP_URL]);
  });

  it("refuses a fresh registry outage and a missing registry URL", async () => {
    const warnings: string[] = [];
    const down = resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      fetch: registry([() => new Response("down", { status: 502 }), () => new Response("down", { status: 502 })]),
      onRegistryFallback: (reason) => { warnings.push(reason); },
    });
    await expect(down).rejects.toMatchObject({ code: "registry_unavailable", meta: { reason: "no-saved-settings" } });
    expect(warnings).toEqual([]);

    const requests: string[] = [];
    const none = resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      registryUrl: null,
      fetch: registry([notFound], requests),
    });
    await expect(none).rejects.toBeInstanceOf(RegistryUnavailableError);
    expect(requests).toEqual([]);
  });

  it("lets onNodeNotFound retry the lookup", async () => {
    const contexts: NodeNotFoundContext[] = [];
    const sequenceStore = createInMemoryRegistrySequenceStore();
    await sequenceStore.set(OWNER_KEY, 0);
    const recovered = await recordBody(["/dns4/recovered.node.example/tcp/443/https"], 1);
    const resolved = await resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      sequenceStore,
      fetch: registry([() => new Response("down", { status: 503 }), () => new Response(recovered)]),
      onNodeNotFound: (context) => {
        contexts.push(context);
        return { action: "retry" };
      },
    });

    expect(resolved.hosts).toEqual(["https://recovered.node.example"]);
    expect(contexts.map((context) => context.attempt)).toEqual([1]);
    expect(contexts[0]!.error).toBeInstanceOf(RegistryUnavailableError);
  });

  it("allows callback hosts only for genuine absence and validates their origin", async () => {
    const resolved = await resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      newUserHost: null,
      fetch: registry([notFound, notFound]),
      onNodeNotFound: () => ({ action: "use-host", host: "https://my.node.example" }),
    });
    expect(resolved.hosts).toEqual(["https://my.node.example"]);
    expect(resolved.verdict?.status).toBe("unregistered");

    const sequenceStore = createInMemoryRegistrySequenceStore();
    await sequenceStore.set(OWNER_KEY, 0);
    const unavailable = resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      sequenceStore,
      fetch: registry([() => new Response("down", { status: 503 })]),
      onNodeNotFound: () => ({ action: "use-host", host: "https://my.node.example" }),
    });
    await expect(unavailable).rejects.toBeInstanceOf(RegistryUnavailableError);

    const insecure = resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      newUserHost: null,
      fetch: registry([notFound, notFound]),
      onNodeNotFound: () => ({ action: "use-host", host: "http://my.node.example" }),
    });
    await expect(insecure).rejects.toThrow("must use HTTPS");
  });

  it("lets onNodeNotFound abort with the original error", async () => {
    let reported: unknown;
    const error = await resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      newUserHost: null,
      fetch: registry([notFound, notFound]),
      onNodeNotFound: ({ error: failure }) => {
        reported = failure;
        return { action: "abort" };
      },
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NodeNotFoundError);
    expect(error).toBe(reported);
  });

  it("uses loopback HTTP but rejects non-loopback HTTP in a signed v2 record", async () => {
    const mixed = await recordBody(
      ["/ip4/127.0.0.1/tcp/8081/http", "/dns4/a.node.example/tcp/443/https"],
      1,
    );
    const resolved = await resolveFailClosedTinyCloudHosts(owner.address, {
      ...base,
      fetch: registry([() => new Response(mixed)]),
    });
    expect(resolved.hosts).toEqual(["http://127.0.0.1:8081", "https://a.node.example"]);

    await expect(recordBody(["/dns4/plain.example/tcp/80/http"], 1)).rejects.toThrow();
  });

  describe("local discovery", () => {
    const LINK = "https://mynode.local.tinycloud.link";
    const linkRecord = (sequence: number) =>
      recordBody(["/dns4/mynode.local.tinycloud.link/tcp/443/https", "/dns4/a.node.example/tcp/443/https"], sequence);
    /** The registry answers in order; LINK is a healthy local node. */
    const network = (answers: Array<() => Response>, requests: string[]): typeof fetch =>
      (async (input: string | URL | Request) => {
        const url = String(input);
        requests.push(url);
        if (url === `${LINK}/healthz`) return new Response("ok");
        if (url === `${LINK}/info`) return Response.json({ nodeId: "did:key:z6MkLocalNode" });
        const next = answers.shift();
        if (!url.startsWith(`${REGISTRY}/`) || !next) throw new TypeError(`unreachable: ${url}`);
        return next();
      }) as typeof fetch;

    it("does not probe a registered local link or replace the signed host list", async () => {
      const requests: string[] = [];
      const body = await linkRecord(1);
      const resolved = await resolveFailClosedTinyCloudHosts(owner.address, {
        registryUrl: REGISTRY,
        fetch: network([() => new Response(body)], requests),
      });
      expect(resolved.hosts).toEqual([LINK, "https://a.node.example"]);
      expect(resolved.verdict?.status).toBe("registered");
      expect(requests.filter((url) => url.startsWith(`${REGISTRY}/`))).toEqual([LOOKUP_URL]);
      expect(requests.some((url) => url.startsWith(LINK))).toBe(false);
    });

    it("never routes to a local link from a record older than the remembered one", async () => {
      const sequenceStore = createInMemoryRegistrySequenceStore();
      await sequenceStore.set(OWNER_KEY, 5);
      const requests: string[] = [];
      const older = await linkRecord(3);
      const resolving = resolveFailClosedTinyCloudHosts(owner.address, {
        registryUrl: REGISTRY,
        sequenceStore,
        fetch: network([() => new Response(older)], requests),
      });
      await expect(resolving).rejects.toMatchObject({ code: "registry_unavailable", verdict: { reason: "rollback" } });
      expect(requests.some((url) => url.startsWith(LINK))).toBe(false);
    });
  });
});

describe("assertSpaceCreationAllowed", () => {
  const listed: RegistryVerdict = {
    status: "registered",
    subject: SUBJECT,
    source: "offchain",
    sequence: 1,
    hosts: [{ urls: ["https://my.node.example"], source: "offchain" }],
  };

  it("allows unregistered owners anywhere and registered owners on a listed host", () => {
    expect(() =>
      assertSpaceCreationAllowed(
        { status: "unregistered", subject: SUBJECT, source: "offchain", hosts: [] },
        DEFAULT_TINYCLOUD_FALLBACK_HOST,
      ),
    ).not.toThrow();
    expect(() => assertSpaceCreationAllowed(listed, "https://my.node.example/")).not.toThrow();
  });

  it("refuses a registered owner on any host the record does not list", () => {
    const error = (() => {
      try {
        assertSpaceCreationAllowed(listed, DEFAULT_TINYCLOUD_FALLBACK_HOST);
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(NodeRegistryEntryExistsError);
    expect(error).toMatchObject({
      code: "node_registry_entry_exists",
      registeredHosts: ["https://my.node.example"],
    });
    expect(() =>
      assertSpaceCreationAllowed({ ...listed, hosts: [] }, "https://my.node.example"),
    ).toThrow(NodeRegistryEntryExistsError);
  });

  it("refuses creation on a plaintext host even when the record lists it", () => {
    const plaintext: RegistryVerdict = {
      ...listed,
      hosts: [{ urls: ["http://plain.example", "http://127.0.0.1:8081"], source: "offchain" }],
    };
    expect(() => assertSpaceCreationAllowed(plaintext, "http://plain.example")).toThrow(
      NodeRegistryEntryExistsError,
    );
    expect(() => assertSpaceCreationAllowed(plaintext, "http://127.0.0.1:8081")).not.toThrow();
  });

  it("refuses when the registry gave no verdict", () => {
    expect(() =>
      assertSpaceCreationAllowed(
        {
          status: "unavailable",
          subject: SUBJECT,
          source: "offchain",
          reason: "timeout",
          message: "location registry lookup timed out",
          hosts: [],
        },
        DEFAULT_TINYCLOUD_FALLBACK_HOST,
      ),
    ).toThrow(RegistryUnavailableError);
  });
});

describe("onChainResolver and NodeUnreachableError", () => {
  it("constructs NodeUnreachableError with plain copy, attemptedUrls, and hosts", () => {
    const verdict: RegistryVerdict = {
      status: "registered",
      subject: SUBJECT,
      source: "offchain",
      sequence: 1,
      hosts: [{ nodeDid: NODE_DIDS[0], urls: ["https://my.node.example"], source: "offchain" }],
    };
    const error = new NodeUnreachableError(
      SUBJECT,
      ["https://my.local.tinycloud.link:8443", "https://my.node.example"],
      verdict,
    );
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("NodeUnreachableError");
    expect(error.code).toBe("node_unreachable");
    expect(error.attemptedUrls).toEqual([
      "https://my.local.tinycloud.link:8443",
      "https://my.node.example",
    ]);
    expect(error.hosts).toEqual([
      "https://my.local.tinycloud.link:8443",
      "https://my.node.example",
    ]);
  });

  it("prefers a valid signed record from onChainResolver over off-chain registry", async () => {
    const chainPayload: LocationRecordV2Payload = {
      version: 2,
      subject: SUBJECT,
      nodes: [{ did: NODE_DIDS[0]!, url: "https://chain.node.example" }],
      spaces: [],
      encryptionNode: NODE_DIDS[0]!,
      updated_at: "2026-10-18T00:00:00.000Z",
      sequence: 3,
    };
    const chainRecord = await signLocationRecordV2(chainPayload, {
      type: "did:pkh",
      signMessage: (message) => owner.signMessage({ message }),
    });
    const requests: string[] = [];
    const verdict = await resolveOwnerHosts(SUBJECT, {
      registryUrl: REGISTRY,
      fetch: registry([], requests),
      onChainResolver: async () => chainRecord,
    });

    expect(requests).toEqual([]);
    expect(verdict.status).toBe("registered");
    expect(verdict.source).toBe("chain");
    expect(verdict.hosts).toEqual([
      { nodeDid: NODE_DIDS[0]!, urls: ["https://chain.node.example"], source: "chain" },
    ]);
  });

  it("falls back to the off-chain registry only when onChainResolver returns null", async () => {
    const offchainBody = await recordBody(["/dns4/offchain.example/tcp/443/https"], 2);
    const verdict = await resolveOwnerHosts(SUBJECT, {
      registryUrl: REGISTRY,
      fetch: registry([() => new Response(offchainBody)]),
      onChainResolver: async () => null,
    });

    expect(verdict.status).toBe("registered");
    expect(verdict.source).toBe("offchain");
    expect(verdict.hosts).toEqual([
      { nodeDid: NODE_DIDS[0]!, urls: ["https://offchain.example"], source: "offchain" },
    ]);
  });

  it("fails closed when onChainResolver returns an invalid signature", async () => {
    const payload: LocationRecordV2Payload = {
      version: 2,
      subject: SUBJECT,
      nodes: [{ did: NODE_DIDS[0]!, url: "https://authentic.example" }],
      spaces: [],
      encryptionNode: NODE_DIDS[0]!,
      updated_at: "2026-10-18T00:00:00.000Z",
      sequence: 1,
    };
    const signed = await signLocationRecordV2(payload, {
      type: "did:pkh",
      signMessage: (message) => owner.signMessage({ message }),
    });
    const tampered = {
      ...signed,
      nodes: [{ did: NODE_DIDS[0]!, url: "https://tampered.example" }],
    };
    const offchainBody = await recordBody(["/dns4/offchain.example/tcp/443/https"], 2);
    const verdict = await resolveOwnerHosts(SUBJECT, {
      registryUrl: REGISTRY,
      fetch: registry([() => new Response(offchainBody)]),
      onChainResolver: async () => tampered,
    });

    expect(verdict.status).toBe("unavailable");
    if (verdict.status === "unavailable") {
      expect(verdict.reason).toBe("invalid-signature");
    }
  });

  it("resolves via lookupOwnerRegistryVerdict when registryUrl is null and onChainResolver returns a record", async () => {
    const chainPayload: LocationRecordV2Payload = {
      version: 2,
      subject: SUBJECT,
      nodes: [{ did: NODE_DIDS[0]!, url: "https://chain-only.example" }],
      spaces: [],
      encryptionNode: NODE_DIDS[0]!,
      updated_at: "2026-10-18T00:00:00.000Z",
      sequence: 1,
    };
    const chainRecord = await signLocationRecordV2(chainPayload, {
      type: "did:pkh",
      signMessage: (message) => owner.signMessage({ message }),
    });

    const verdict = await lookupOwnerRegistryVerdict(SUBJECT, {
      registryUrl: null,
      onChainResolver: async () => chainRecord,
    });

    expect(verdict.status).toBe("registered");
    expect(verdict.source).toBe("chain");
    expect(verdict.hosts.flatMap((h) => h.urls)).toEqual(["https://chain-only.example"]);
  });
});

describe("NodeNotFoundError metadata and unregisteredSpaceNameFromError", () => {
  async function v2Verdict(options: {
    nodes: Array<{ did: string; url: string }>;
    spaces?: Array<{ space: string; nodes: Array<{ did: string; mode: "read-write" | "read-only" }> }>;
    encryptionNode?: string | null;
    sequence?: number;
  }) {
    const payload: LocationRecordV2Payload = {
      version: 2,
      subject: SUBJECT,
      nodes: options.nodes,
      spaces: options.spaces ?? [],
      encryptionNode: options.encryptionNode ?? null,
      updated_at: "2026-10-18T00:00:00.000Z",
      sequence: options.sequence ?? 1,
    };
    const record = await signLocationRecordV2(payload, {
      type: "did:pkh",
      signMessage: (message) => owner.signMessage({ message }),
    });
    return {
      status: "registered" as const,
      subject: SUBJECT,
      source: "offchain" as const,
      sequence: record.sequence,
      record,
      hosts: record.nodes.map(({ did, url }) => ({ nodeDid: did, urls: [url], source: "offchain" as const })),
    };
  }

  it("supports backwards-compatible 2-arg and 3-arg NodeNotFoundError construction", async () => {
    const verdict = await v2Verdict({ nodes: [{ did: NODE_DIDS[0]!, url: DEFAULT_TINYCLOUD_FALLBACK_HOST }] });
    const legacy = new NodeNotFoundError(SUBJECT, verdict);
    expect(legacy.resource).toBeUndefined();
    expect(legacy.access).toBeUndefined();

    const credentialsSpace = `tinycloud:pkh:eip155:1:${owner.address}:credentials`;
    const detailed = new NodeNotFoundError(SUBJECT, verdict, { resource: credentialsSpace, access: "host" });
    expect(detailed.resource).toBe(credentialsSpace);
    expect(detailed.access).toBe("host");
  });

  it("populates resource and access when resolveRegistryResource denies routing", async () => {
    const credentialsSpace = `tinycloud:pkh:eip155:1:${owner.address}:credentials`;
    const defaultSpace = `tinycloud:pkh:eip155:1:${owner.address}:default`;
    const payload: LocationRecordV2Payload = {
      version: 2,
      subject: SUBJECT,
      nodes: [{ did: NODE_DIDS[0]!, url: DEFAULT_TINYCLOUD_FALLBACK_HOST }],
      spaces: [{ space: defaultSpace, nodes: [{ did: NODE_DIDS[0]!, mode: "read-write" }] }],
      encryptionNode: null,
      updated_at: "2026-10-18T00:00:00.000Z",
      sequence: 1,
    };
    const record = await signLocationRecordV2(payload, {
      type: "did:pkh",
      signMessage: (message) => owner.signMessage({ message }),
    });
    const body = JSON.stringify({ record });

    const missingSpaceErr = await resolveRegistryResource(SUBJECT, credentialsSpace, "read", {
      registryUrl: REGISTRY,
      fetch: registry([() => new Response(body)]),
    }).catch((caught: unknown) => caught);

    expect(missingSpaceErr).toBeInstanceOf(NodeNotFoundError);
    expect(missingSpaceErr).toMatchObject({
      code: "node_not_found",
      subject: SUBJECT,
      resource: credentialsSpace,
      access: "read",
    });
    expect(unregisteredSpaceNameFromError(missingSpaceErr)).toEqual({
      subject: SUBJECT,
      spaceId: credentialsSpace,
      spaceName: "credentials",
      isDefaultHostOnly: true,
    });

    const encryptionUrn = `urn:tinycloud:encryption:${SUBJECT}:default`;
    const missingEncryptionErr = await resolveRegistryResource(SUBJECT, encryptionUrn, "encryption", {
      registryUrl: REGISTRY,
      fetch: registry([() => new Response(body)]),
    }).catch((caught: unknown) => caught);

    expect(missingEncryptionErr).toBeInstanceOf(NodeNotFoundError);
    expect(missingEncryptionErr).toMatchObject({
      resource: encryptionUrn,
      access: "encryption",
    });
    expect(unregisteredSpaceNameFromError(missingEncryptionErr)).toBeNull();
  });

  it("extracts unregistered owner-scoped space name and detects default-only vs multi-host", async () => {
    const customHost = "https://my.node.example";
    const defaultOnlyVerdict = await v2Verdict({
      nodes: [{ did: NODE_DIDS[0]!, url: DEFAULT_TINYCLOUD_FALLBACK_HOST }],
    });
    const teeOnlyVerdict = await v2Verdict({
      nodes: [{ did: NODE_DIDS[0]!, url: "https://tee.node.tinycloud.xyz" }],
    });
    const customHostVerdict = await v2Verdict({
      nodes: [{ did: NODE_DIDS[0]!, url: customHost }],
    });
    const multiHostVerdict = await v2Verdict({
      nodes: [
        { did: NODE_DIDS[0]!, url: DEFAULT_TINYCLOUD_FALLBACK_HOST },
        { did: NODE_DIDS[1]!, url: customHost },
      ],
    });
    const emptyNodesVerdict = await v2Verdict({ nodes: [] });

    const spaceMixedCaseOwner = `tinycloud:pkh:eip155:8453:${owner.address.toLowerCase()}:files-for-you`;
    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, defaultOnlyVerdict, { resource: spaceMixedCaseOwner, access: "host" }),
      ),
    ).toEqual({
      subject: SUBJECT,
      spaceId: spaceMixedCaseOwner,
      spaceName: "files-for-you",
      isDefaultHostOnly: true,
    });

    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, teeOnlyVerdict, { resource: spaceMixedCaseOwner, access: "read" }),
      ),
    ).toMatchObject({ spaceName: "files-for-you", isDefaultHostOnly: true });

    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, customHostVerdict, { resource: spaceMixedCaseOwner, access: "read" }),
      ),
    ).toMatchObject({ spaceName: "files-for-you", isDefaultHostOnly: false });

    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, multiHostVerdict, { resource: spaceMixedCaseOwner, access: "read" }),
      ),
    ).toMatchObject({ spaceName: "files-for-you", isDefaultHostOnly: false });

    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, emptyNodesVerdict, { resource: spaceMixedCaseOwner, access: "read" }),
      ),
    ).toMatchObject({ spaceName: "files-for-you", isDefaultHostOnly: false });

    // Supports duck-typed errors from separate bundle copies.
    expect(
      unregisteredSpaceNameFromError({
        code: "node_not_found",
        subject: SUBJECT,
        verdict: defaultOnlyVerdict,
        resource: `tinycloud:pkh:eip155:1:${owner.address}:credentials`,
        access: "read",
      }),
    ).toEqual({
      subject: SUBJECT,
      spaceId: `tinycloud:pkh:eip155:1:${owner.address}:credentials`,
      spaceName: "credentials",
      isDefaultHostOnly: true,
    });
  });

  it("returns null for encryption access, unregistered owners, foreign spaces, invalid slugs, and hosted spaces", async () => {
    const credentialsSpace = `tinycloud:pkh:eip155:1:${owner.address}:credentials`;
    const hostedVerdict = await v2Verdict({
      nodes: [{ did: NODE_DIDS[0]!, url: DEFAULT_TINYCLOUD_FALLBACK_HOST }],
      spaces: [{ space: credentialsSpace, nodes: [{ did: NODE_DIDS[0]!, mode: "read-only" }] }],
    });

    // Encryption access ignored even if resource looks like a space.
    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, hostedVerdict, { resource: credentialsSpace, access: "encryption" }),
      ),
    ).toBeNull();

    // Unregistered owner ignored.
    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(
          SUBJECT,
          { status: "unregistered", subject: SUBJECT, source: "offchain", hosts: [] },
          { resource: credentialsSpace, access: "read" },
        ),
      ),
    ).toBeNull();

    // Legacy v1-only registered verdict without v2 record ignored.
    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(
          SUBJECT,
          {
            status: "registered",
            subject: SUBJECT,
            source: "offchain",
            sequence: 0,
            hosts: [{ urls: [DEFAULT_TINYCLOUD_FALLBACK_HOST], source: "offchain" }],
            legacy: "v1-default-node",
          },
          { resource: credentialsSpace, access: "read" },
        ),
      ),
    ).toBeNull();

    // Foreign owner space ignored.
    const foreign = "0x000000000000000000000000000000000000dEaD";
    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, hostedVerdict, {
          resource: `tinycloud:pkh:eip155:1:${foreign}:credentials`,
          access: "read",
        }),
      ),
    ).toBeNull();

    // Invalid slugs ignored.
    for (const badSlug of ["BadCase", "-leading", "_leading", "a".repeat(64)]) {
      expect(
        unregisteredSpaceNameFromError(
          new NodeNotFoundError(SUBJECT, hostedVerdict, {
            resource: `tinycloud:pkh:eip155:1:${owner.address}:${badSlug}`,
            access: "read",
          }),
        ),
      ).toBeNull();
    }

    // Hosted space with usable host for read returns null; read-only for write has no usable write host.
    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, hostedVerdict, { resource: credentialsSpace, access: "read" }),
      ),
    ).toBeNull();
    expect(
      unregisteredSpaceNameFromError(
        new NodeNotFoundError(SUBJECT, hostedVerdict, { resource: credentialsSpace, access: "write" }),
      ),
    ).toEqual({
      subject: SUBJECT,
      spaceId: credentialsSpace,
      spaceName: "credentials",
      isDefaultHostOnly: true,
    });

    // Non-matching inputs return null.
    expect(unregisteredSpaceNameFromError(null)).toBeNull();
    expect(unregisteredSpaceNameFromError(new Error("boom"))).toBeNull();
    expect(unregisteredSpaceNameFromError({ code: "other" })).toBeNull();
  });
});

