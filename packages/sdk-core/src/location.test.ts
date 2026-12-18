import { describe, expect, it } from "bun:test";
import { authorizationVerdictOf } from "@tinycloud/sdk-services";
import { ed25519 } from "@noble/curves/ed25519";
import { bases } from "multiformats/basics";
import { privateKeyToAccount } from "viem/accounts";
import {
  DEFAULT_LOCAL_LINK_PORT,
  DEFAULT_LOCAL_NODE_PIN_STORAGE_KEY,
  CloudLocationResolutionError,
  DEFAULT_LOCAL_NODE_URL,
  DEFAULT_TINYCLOUD_FALLBACK_HOST,
  DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL,
  canonicalLocationPayload,
  classifyNodeTransport,
  createInMemoryLocalNodeIdentityStore,
  createLocalStorageLocalNodeIdentityStore,
  deriveLocalLinkCandidatesFromRemoteUrl,
  discoverLocalTinyCloudNode,
  extractLocalLinkCandidatesFromRecordV2,
  fetchLocationRecord,
  httpUrlToMultiaddr,
  LocationRecordValidationError,
  LocationRegistryHttpError,
  locationPayloadForRecord,
  multiaddrToHttpUrl,
  publishLocationRecord,
  rankReachableDestinations,
  resolveCloudLocation,
  resolveTinyCloudHosts,
  signLocationRecord,
  signLocationRecordV2,
  validateLocationRecord,
  verifyLocationRecord,
  verifyOwnerNodeBinding,
  type LocationRecordPayload,
  type LocationRecordV2Payload,
  type WebStorageLike,
} from "./location";

const HTTP_FAILURES = [
  [401, "", "unauthenticated"],
  [401, "Forbidden", "unauthenticated"],
  [401, "Unauthorized Action: host", "unauthenticated"],
  [401, "session expired", "unauthenticated"],
  [403, "", "forbidden"],
  [403, "Forbidden", "forbidden"],
  [403, "Unauthorized Action: host", "forbidden"],
  [403, "session expired", "forbidden"],
  [404, "session expired", "other"],
  [408, "Forbidden", "other"],
  [429, "Unauthorized Action: host", "other"],
  [500, "session expired", "other"],
] as const;

const TEST_SUBJECT =
  "did:pkh:eip155:1:0x0000000000000000000000000000000000000000";
const NODE_DID = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const OTHER_NODE_DID = "did:key:z6MkfDifferentNodeEntirely11111111111111111111";

interface FakeNodeRoute {
  healthy?: boolean;
  nodeDid?: string;
}

/**
 * Mock fetch serving /healthz + /info per URL prefix. Unrouted URLs get
 * `onMiss` (default: connection-refused-style TypeError, like a dead port).
 */
function fakeFetch(
  routes: Record<string, FakeNodeRoute>,
  requests: string[] = [],
  onMiss: (url: string) => Response | Error = () =>
    new TypeError("fetch failed: connection refused"),
): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    requests.push(url);
    for (const [prefix, route] of Object.entries(routes)) {
      if (!url.startsWith(prefix)) continue;
      const healthy = route.healthy ?? true;
      if (url === `${prefix}/healthz`) {
        return new Response(healthy ? "ok" : "no", {
          status: healthy ? 200 : 503,
        });
      }
      if (url === `${prefix}/info`) {
        return Response.json(
          route.nodeDid !== undefined ? { nodeId: route.nodeDid } : {},
        );
      }
    }
    const miss = onMiss(url);
    if (miss instanceof Error) throw miss;
    return miss;
  }) as typeof fetch;
}

/** In-memory stand-in for the DOM `Storage` interface, for testing the localStorage-backed store. */
function fakeWebStorage(initial: Record<string, string> = {}): WebStorageLike & {
  raw: Record<string, string>;
} {
  const raw: Record<string, string> = { ...initial };
  return {
    raw,
    getItem: (key) => (key in raw ? raw[key] : null),
    setItem: (key, value) => {
      raw[key] = value;
    },
    removeItem: (key) => {
      delete raw[key];
    },
  };
}

describe("location records", () => {
  it("signs and verifies did:pkh records", async () => {
    const account = privateKeyToAccount(
      "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    );
    const payload: LocationRecordPayload = {
      version: 1,
      subject: `did:pkh:eip155:1:${account.address}`,
      multiaddrs: ["/dns4/node.tinycloud.xyz/tcp/443/https"],
      updated_at: "2026-04-28T16:00:00.000Z",
      sequence: 1,
    };

    const record = await signLocationRecord(payload, {
      type: "did:pkh",
      signMessage: (message) => account.signMessage({ message }),
    });

    expect(validateLocationRecord(record)).toEqual(record);
    expect(await verifyLocationRecord(record)).toBe(true);
    expect(
      canonicalLocationPayload(locationPayloadForRecord(record)),
    ).not.toContain("signature");
  });

  it("signs and verifies did:key records", async () => {
    const privateKey = new Uint8Array(32).fill(9);
    const publicKey = ed25519.getPublicKey(privateKey);
    const subject = `did:key:${bases.base58btc.encode(
      Uint8Array.of(0xed, 0x01, ...publicKey),
    )}`;
    const payload: LocationRecordPayload = {
      version: 1,
      subject,
      multiaddrs: ["/dns4/node.tinycloud.xyz/tcp/443/https"],
      updated_at: "2026-04-28T16:00:00.000Z",
      sequence: 1,
    };

    const record = await signLocationRecord(payload, {
      type: "did:key",
      signBytes: async (bytes) => ed25519.sign(bytes, privateKey),
    });

    expect(await verifyLocationRecord(record)).toBe(true);
  });

  it("converts http URLs and multiaddrs", () => {
    const ma = httpUrlToMultiaddr("https://node.tinycloud.xyz/");
    expect(ma).toBe("/dns/node.tinycloud.xyz/tcp/443/tls/http");
    expect(multiaddrToHttpUrl(ma)).toBe("https://node.tinycloud.xyz");
  });

  it("binds a share target to the owner's signed registry record and live node DID", async () => {
    const privateKey = new Uint8Array(32).fill(9);
    const ownerDid = `did:key:${bases.base58btc.encode(
      Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(privateKey)),
    )}`;
    const record = await signLocationRecord({
      version: 1,
      subject: ownerDid,
      multiaddrs: [httpUrlToMultiaddr("https://owner-node.example")],
      updated_at: "2026-04-28T16:00:00.000Z",
      sequence: 1,
    }, {
      type: "did:key",
      signBytes: async (bytes) => ed25519.sign(bytes, privateKey),
    });
    const requests: string[] = [];
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      requests.push(url);
      if (url.startsWith("https://registry.example/v1/locations/")) return Response.json({ record });
      if (url === "https://owner-node.example/info") {
        expect(init?.redirect).toBe("error");
        return Response.json({ nodeId: NODE_DID });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    await expect(verifyOwnerNodeBinding({
      registryUrl: "https://registry.example",
      ownerDid,
      nodeOrigin: "https://owner-node.example",
      nodeDid: NODE_DID,
      fetch: fetchFn,
    })).resolves.toMatchObject({ nodeOrigin: "https://owner-node.example", nodeDid: NODE_DID });
    expect(requests).toEqual([
      `https://registry.example/v1/locations/${encodeURIComponent(ownerDid)}`,
      "https://owner-node.example/info",
    ]);

    await expect(verifyOwnerNodeBinding({
      registryUrl: "https://registry.example",
      ownerDid,
      nodeOrigin: "https://unpublished-node.example",
      nodeDid: NODE_DID,
      fetch: fetchFn,
    })).rejects.toThrow("not in the owner's signed location record");
  });

  it("ignores non-HTTP transports when an exact published HTTPS node matches", async () => {
    const privateKey = new Uint8Array(32).fill(12);
    const ownerDid = `did:key:${bases.base58btc.encode(
      Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(privateKey)),
    )}`;
    const record = await signLocationRecord({
      version: 1,
      subject: ownerDid,
      multiaddrs: [
        "/ip4/1.2.3.4/tcp/4001",
        httpUrlToMultiaddr("https://owner-node.example"),
      ],
      updated_at: "2026-04-28T16:00:00.000Z",
      sequence: 1,
    }, { type: "did:key", signBytes: async (bytes) => ed25519.sign(bytes, privateKey) });
    const fetchFn = (async (input: string | URL | Request) => String(input).includes("/v1/locations/")
      ? Response.json({ record })
      : Response.json({ nodeId: NODE_DID })) as typeof fetch;

    await expect(verifyOwnerNodeBinding({
      registryUrl: "https://registry.example",
      ownerDid,
      nodeOrigin: "https://owner-node.example",
      nodeDid: NODE_DID,
      fetch: fetchFn,
    })).resolves.toMatchObject({ nodeOrigin: "https://owner-node.example" });
  });

  it("cancels a chunked Node identity response as soon as the byte bound is crossed", async () => {
    const privateKey = new Uint8Array(32).fill(13);
    const ownerDid = `did:key:${bases.base58btc.encode(
      Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(privateKey)),
    )}`;
    const record = await signLocationRecord({
      version: 1,
      subject: ownerDid,
      multiaddrs: [httpUrlToMultiaddr("https://owner-node.example")],
      updated_at: "2026-04-28T16:00:00.000Z",
      sequence: 1,
    }, {
      type: "did:key",
      signBytes: async (bytes) => ed25519.sign(bytes, privateKey),
    });
    let cancelled = false;
    let chunks = 0;
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://registry.example/v1/locations/")) return Response.json({ record });
      if (url === "https://owner-node.example/info") {
        expect(init?.signal).toBeDefined();
        return new Response(new ReadableStream<Uint8Array>({
          pull(controller) {
            chunks += 1;
            controller.enqueue(new Uint8Array(10 * 1024));
          },
          cancel() { cancelled = true; },
        }));
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    await expect(verifyOwnerNodeBinding({
      registryUrl: "https://registry.example",
      ownerDid,
      nodeOrigin: "https://owner-node.example",
      nodeDid: NODE_DID,
      fetch: fetchFn,
    })).rejects.toThrow("target node /info response is too large");
    expect(chunks).toBeGreaterThanOrEqual(2);
    expect(chunks).toBeLessThanOrEqual(3);
    expect(cancelled).toBe(true);
  });

  it("publishes an idempotent session-signed active node record", async () => {
    const privateKey = new Uint8Array(32).fill(13);
    const ownerDid = `did:key:${bases.base58btc.encode(
      Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(privateKey)),
    )}`;
    let stored: unknown;
    const requests: Array<{ url: string; method: string }> = [];
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      requests.push({ url, method });
      if (method === "GET") return new Response("{}", { status: 404 });
      expect(method).toBe("PUT");
      expect(init?.redirect).toBe("error");
      stored = JSON.parse(String(init?.body));
      return Response.json({ record: stored }, { status: 201 });
    }) as typeof fetch;

    const published = await publishLocationRecord({
      registryUrl: "https://registry.example",
      subject: ownerDid,
      nodeOrigin: "https://owner-node.example",
      signer: { type: "did:key", signBytes: async (bytes) => ed25519.sign(bytes, privateKey) },
      fetch: fetchFn,
      now: () => new Date("2026-08-22T10:00:00.000Z"),
    });

    expect(published).toEqual(stored);
    expect(published).toMatchObject({
      subject: ownerDid,
      multiaddrs: [httpUrlToMultiaddr("https://owner-node.example")],
      updated_at: "2026-08-22T10:00:00.000Z",
      sequence: 0,
    });
    expect(await verifyLocationRecord(published)).toBe(true);
    expect(requests).toEqual([
      { url: `https://registry.example/v1/locations/${encodeURIComponent(ownerDid)}`, method: "GET" },
      { url: `https://registry.example/v1/locations/${encodeURIComponent(ownerDid)}`, method: "PUT" },
    ]);

    let signedAgain = false;
    const unchanged = await publishLocationRecord({
      registryUrl: "https://registry.example",
      subject: ownerDid,
      nodeOrigin: "https://owner-node.example",
      signer: { type: "did:key", signBytes: async () => { signedAgain = true; return new Uint8Array(64); } },
      fetch: (async (_input: string | URL | Request, init?: RequestInit) => {
        expect(init?.method).toBeUndefined();
        return Response.json({ record: published });
      }) as typeof fetch,
    });
    expect(unchanged).toEqual(published);
    expect(signedAgain).toBe(false);
  });

  it("rejects a registry-bound target when the live node DID does not match", async () => {
    const privateKey = new Uint8Array(32).fill(10);
    const ownerDid = `did:key:${bases.base58btc.encode(
      Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(privateKey)),
    )}`;
    const record = await signLocationRecord({
      version: 1,
      subject: ownerDid,
      multiaddrs: [httpUrlToMultiaddr("https://owner-node.example")],
      updated_at: "2026-04-28T16:00:00.000Z",
      sequence: 1,
    }, { type: "did:key", signBytes: async (bytes) => ed25519.sign(bytes, privateKey) });
    const fetchFn = (async (input: string | URL | Request) => String(input).includes("/v1/locations/")
      ? Response.json({ record })
      : Response.json({ nodeId: OTHER_NODE_DID })) as typeof fetch;
    await expect(verifyOwnerNodeBinding({
      registryUrl: "https://registry.example",
      ownerDid,
      nodeOrigin: "https://owner-node.example",
      nodeDid: NODE_DID,
      fetch: fetchFn,
    })).rejects.toThrow("does not match the share attestation");
  });
});

describe("location HTTP failures", () => {
  it("classifies registry GET statuses without interpreting server text or changing 404 lookup", async () => {
    for (const [status, body, verdict] of HTTP_FAILURES) {
      const fetchFn = (async () => new Response(body, { status })) as unknown as typeof fetch;
      if (status === 404) {
        expect(await fetchLocationRecord("https://registry.example", TEST_SUBJECT, fetchFn)).toBeNull();
        continue;
      }
      const error: unknown = await fetchLocationRecord("https://registry.example", TEST_SUBJECT, fetchFn)
        .catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(LocationRegistryHttpError);
      expect(error).toMatchObject({
        status,
        message: `location registry returned HTTP ${status}`,
      });
      expect(authorizationVerdictOf(error)).toBe(verdict);
    }
  });

  it("classifies registry PUT statuses while retaining the publish error", async () => {
    const privateKey = new Uint8Array(32).fill(13);
    const ownerDid = `did:key:${bases.base58btc.encode(
      Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(privateKey)),
    )}`;
    for (const [status, body, verdict] of HTTP_FAILURES) {
      const fetchFn = (async (_input: string | URL | Request, init?: RequestInit) =>
        init?.method === "PUT"
          ? new Response(body, { status })
          : new Response(null, { status: 404 })) as unknown as typeof fetch;
      const error: unknown = await publishLocationRecord({
        registryUrl: "https://registry.example",
        subject: ownerDid,
        nodeOrigin: "https://owner-node.example",
        signer: { type: "did:key", signBytes: async (bytes) => ed25519.sign(bytes, privateKey) },
        fetch: fetchFn,
      }).catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(LocationRegistryHttpError);
      expect(error).toMatchObject({
        status,
        message: `location registry publish returned HTTP ${status}`,
      });
      expect(authorizationVerdictOf(error)).toBe(verdict);
    }
  });

  it("classifies target /info statuses without consuming an unbounded error body", async () => {
    const privateKey = new Uint8Array(32).fill(9);
    const ownerDid = `did:key:${bases.base58btc.encode(
      Uint8Array.of(0xed, 0x01, ...ed25519.getPublicKey(privateKey)),
    )}`;
    const record = await signLocationRecord({
      version: 1,
      subject: ownerDid,
      multiaddrs: [httpUrlToMultiaddr("https://owner-node.example")],
      updated_at: "2026-04-28T16:00:00.000Z",
      sequence: 1,
    }, { type: "did:key", signBytes: async (bytes) => ed25519.sign(bytes, privateKey) });
    for (const [status, body, verdict] of HTTP_FAILURES) {
      let bodyRead = false;
      const fetchFn = (async (input: string | URL | Request) => {
        if (String(input).includes("/v1/locations/")) return Response.json({ record });
        const response = new Response(body, { status });
        Object.defineProperty(response, "text", {
          value: async () => {
            bodyRead = true;
            throw new Error("unbounded error response must not be read");
          },
        });
        return response;
      }) as unknown as typeof fetch;
      const error: unknown = await verifyOwnerNodeBinding({
        registryUrl: "https://registry.example",
        ownerDid,
        nodeOrigin: "https://owner-node.example",
        nodeDid: NODE_DID,
        fetch: fetchFn,
      }).catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(LocationRecordValidationError);
      expect(error).toMatchObject({
        status,
        message: `Location record validation failed: target node /info returned HTTP ${status}`,
      });
      expect(authorizationVerdictOf(error)).toBe(verdict);
      expect(bodyRead).toBe(false);
    }
  });
});

describe("resolveTinyCloudHosts", () => {
  it("uses the default registry and hosted node fallback", async () => {
    const subject =
      "did:pkh:eip155:1:0x0000000000000000000000000000000000000000";
    const requests: string[] = [];

    const resolved = await resolveTinyCloudHosts(subject, {
      autoDiscoverLocalNode: false,
      fetch: async (input) => {
        requests.push(String(input));
        return new Response("{}", { status: 404 });
      },
    });

    expect(requests).toEqual([
      `${DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL}/v1/locations/${encodeURIComponent(subject)}`,
    ]);
    expect(resolved.location.source).toBe("fallback");
    expect(resolved.hosts).toEqual([DEFAULT_TINYCLOUD_FALLBACK_HOST]);
  });

  it("lets explicit hosts override registry and fallback defaults", async () => {
    const subject =
      "did:pkh:eip155:1:0x0000000000000000000000000000000000000000";
    const resolved = await resolveTinyCloudHosts(subject, {
      explicitHosts: ["https://local.node.test"],
      fetch: async () => new Response("{}", { status: 404 }),
    });

    expect(resolved.location.source).toBe("explicit");
    expect(resolved.hosts).toEqual(["https://local.node.test"]);
  });

  it("allows a custom registry URL", async () => {
    const subject =
      "did:pkh:eip155:1:0x0000000000000000000000000000000000000000";
    const registryUrl = "https://registry.example";
    const record = {
      version: 1,
      subject,
      multiaddrs: ["/dns4/registry.node.test/tcp/443/https"],
      updated_at: "2026-04-28T16:00:00.000Z",
      sequence: 1,
      signature: "test-signature",
    };
    const requests: string[] = [];

    const resolved = await resolveTinyCloudHosts(subject, {
      registryUrl,
      verifyRecords: false,
      autoDiscoverLocalNode: false,
      fetch: async (input) => {
        requests.push(String(input));
        return Response.json({ record });
      },
    });

    expect(requests).toEqual([
      `${registryUrl}/v1/locations/${encodeURIComponent(subject)}`,
    ]);
    expect(resolved.location.source).toBe("centralized");
    expect(resolved.hosts).toEqual(["https://registry.node.test"]);
  });
});

describe("resolveCloudLocation", () => {
  it("queries sources concurrently but ranks explicit first", async () => {
    const subject =
      "did:pkh:eip155:1:0x0000000000000000000000000000000000000000";
    const resolved = await resolveCloudLocation(subject, {
      explicitMultiaddrs: ["/dns4/explicit.tinycloud.xyz/tcp/443/https"],
      blockchain: async (requestedSubject) => {
        expect(requestedSubject).toBe(subject);
        return ["/dns4/chain.tinycloud.xyz/tcp/443/https"];
      },
      fallbackMultiaddrs: ["/dns4/fallback.tinycloud.xyz/tcp/443/https"],
    });

    expect(resolved.source).toBe("explicit");
    expect(resolved.multiaddrs).toEqual([
      "/dns4/explicit.tinycloud.xyz/tcp/443/https",
    ]);
    expect(resolved.attempts.map((attempt) => attempt.source)).toEqual([
      "explicit",
      "blockchain",
      "centralized",
      "fallback",
    ]);
  });

  it("falls through when a higher-priority source fails", async () => {
    const subject =
      "did:pkh:eip155:1:0x0000000000000000000000000000000000000000";
    const resolved = await resolveCloudLocation(subject, {
      blockchain: async () => {
        throw new Error("chain unavailable");
      },
      fallbackMultiaddrs: ["/dns4/fallback.tinycloud.xyz/tcp/443/https"],
    });

    expect(resolved.source).toBe("fallback");
    expect(resolved.attempts[1].error?.message).toBe("chain unavailable");
  });

  it("retains a single registry HTTP failure as the resolution error cause", async () => {
    for (const [status, body, verdict] of HTTP_FAILURES) {
      if (status === 404) continue; // Registry lookup treats 404 as no record.
      const error: unknown = await resolveCloudLocation(TEST_SUBJECT, {
        centralizedRegistryUrl: "https://registry.example",
        fetch: (async () => new Response(body, { status })) as unknown as typeof fetch,
      }).catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(CloudLocationResolutionError);
      const resolutionError = error as CloudLocationResolutionError;
      expect(resolutionError.message).toBe(`Unable to resolve TinyCloud location for ${TEST_SUBJECT}`);
      expect(resolutionError.attempts[2].error).toBeInstanceOf(LocationRegistryHttpError);
      expect(resolutionError.cause).toBe(resolutionError.attempts[2].error);
      expect(authorizationVerdictOf(error)).toBe(verdict);
    }
  });

  it("keeps ambiguous independent failures in attempts without attributing a single verdict", async () => {
    const error: unknown = await resolveCloudLocation(TEST_SUBJECT, {
      blockchain: async () => { throw new Error("chain unavailable"); },
      centralizedRegistryUrl: "https://registry.example",
      fetch: (async () => new Response("Forbidden", { status: 401 })) as unknown as typeof fetch,
    }).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(CloudLocationResolutionError);
    const resolutionError = error as CloudLocationResolutionError;
    expect(resolutionError.message).toBe(`Unable to resolve TinyCloud location for ${TEST_SUBJECT}`);
    expect(resolutionError.cause).toBeUndefined();
    expect(authorizationVerdictOf(error)).toBeUndefined();
    expect(authorizationVerdictOf(resolutionError.attempts[2].error)).toBe("unauthenticated");
    expect(resolutionError.attempts[1].error?.message).toBe("chain unavailable");
  });
});

describe("discoverLocalTinyCloudNode candidate ordering", () => {
  it("adopts an explicitly configured loopback candidate and pins its DID", async () => {
    const requests: string[] = [];
    const store = createInMemoryLocalNodeIdentityStore();
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } }, requests),
      identityStore: store,
    });

    expect(discovered).toEqual({
      source: "local-loopback",
      url: DEFAULT_LOCAL_NODE_URL,
      nodeDid: NODE_DID,
    });
    expect(requests).toEqual([
      `${DEFAULT_LOCAL_NODE_URL}/healthz`,
      `${DEFAULT_LOCAL_NODE_URL}/info`,
    ]);
    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBe(NODE_DID);
  });

  it("probes loopback before the explicit local-link candidate", async () => {
    const linkUrl = "https://myname.local.tinycloud.link";
    const requests: string[] = [];
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      localLinkName: "myname",
      fetch: fakeFetch({ [linkUrl]: { nodeDid: NODE_DID } }, requests),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(discovered).toEqual({
      source: "local-link",
      url: linkUrl,
      nodeDid: NODE_DID,
    });
    // Loopback was tried (and refused) before the link candidate.
    expect(requests).toEqual([
      `${DEFAULT_LOCAL_NODE_URL}/healthz`,
      `${linkUrl}/healthz`,
      `${linkUrl}/info`,
    ]);
  });

  it("respects a custom localNodeUrl", async () => {
    const customUrl = "http://127.0.0.1:9111";
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: customUrl,
      fetch: fakeFetch({ [customUrl]: { nodeDid: NODE_DID } }),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(discovered?.url).toBe(customUrl);
    expect(discovered?.source).toBe("local-loopback");
  });

  it("only consults the registry after the static candidates fail", async () => {
    const requests: string[] = [];
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      subject: TEST_SUBJECT,
      registryUrl: "https://registry.example",
      verifyRecords: false,
      registryVersion: 1,
      fetch: fakeFetch({}, requests, (url) =>
        url.startsWith("https://registry.example")
          ? new Response("{}", { status: 404 })
          : new TypeError("fetch failed: connection refused"),
      ),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(discovered).toBeNull();
    expect(requests).toEqual([
      `${DEFAULT_LOCAL_NODE_URL}/healthz`,
      `https://registry.example/v1/locations/${encodeURIComponent(TEST_SUBJECT)}`,
    ]);
  });
});

describe("discoverLocalTinyCloudNode probe failures", () => {
  const failureModes: Array<[string, Error]> = [
    ["connection refused", new TypeError("fetch failed: connection refused")],
    ["timeout", new DOMException("The operation timed out.", "TimeoutError")],
    ["nxdomain", new TypeError("fetch failed: getaddrinfo ENOTFOUND")],
  ];

  for (const [label, error] of failureModes) {
    it(`silently returns null on ${label}`, async () => {
      const discovered = await discoverLocalTinyCloudNode({
        localNodeUrl: DEFAULT_LOCAL_NODE_URL,
        fetch: fakeFetch({}, [], () => error),
        identityStore: createInMemoryLocalNodeIdentityStore(),
      });
      expect(discovered).toBeNull();
    });
  }

  it("skips a candidate whose /healthz is unhealthy", async () => {
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { healthy: false } }),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });
    expect(discovered).toBeNull();
  });

  it("skips a healthy candidate whose /info reports no nodeId", async () => {
    const store = createInMemoryLocalNodeIdentityStore();
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: {} }),
      identityStore: store,
    });
    expect(discovered).toBeNull();
    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBeUndefined();
  });
});

describe("discoverLocalTinyCloudNode identity pinning", () => {
  it("adopts a node whose DID matches expectedNodeDid", async () => {
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      expectedNodeDid: NODE_DID,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } }),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });
    expect(discovered?.nodeDid).toBe(NODE_DID);
  });

  it("rejects a node whose DID does not match expectedNodeDid", async () => {
    const store = createInMemoryLocalNodeIdentityStore();
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      expectedNodeDid: NODE_DID,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: OTHER_NODE_DID } }),
      identityStore: store,
    });
    expect(discovered).toBeNull();
    // A rejected node must never overwrite expectations.
    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBeUndefined();
  });

  it("pins on first use, then rejects a later DID change (TOFU)", async () => {
    const store = createInMemoryLocalNodeIdentityStore();

    const first = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } }),
      identityStore: store,
    });
    expect(first?.nodeDid).toBe(NODE_DID);
    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBe(NODE_DID);

    const second = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: OTHER_NODE_DID } }),
      identityStore: store,
    });
    expect(second).toBeNull();
    // The original pin survives the mismatch.
    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBe(NODE_DID);
  });

  it("accepts a returning node that matches its existing pin", async () => {
    const store = createInMemoryLocalNodeIdentityStore();
    await store.set(DEFAULT_LOCAL_NODE_URL, NODE_DID);

    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } }),
      identityStore: store,
    });
    expect(discovered?.nodeDid).toBe(NODE_DID);
  });

  it("lets expectedNodeDid override a stale pin", async () => {
    const store = createInMemoryLocalNodeIdentityStore();
    await store.set(DEFAULT_LOCAL_NODE_URL, OTHER_NODE_DID);

    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      expectedNodeDid: NODE_DID,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } }),
      identityStore: store,
    });
    expect(discovered?.nodeDid).toBe(NODE_DID);
  });

  it("refreshes the stored pin on a confirmed expectedNodeDid match, so a later call without expectedNodeDid doesn't re-break", async () => {
    const store = createInMemoryLocalNodeIdentityStore();
    await store.set(DEFAULT_LOCAL_NODE_URL, OTHER_NODE_DID);

    // First call: expectedNodeDid confirms the node's real DID.
    const first = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      expectedNodeDid: NODE_DID,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } }),
      identityStore: store,
    });
    expect(first?.nodeDid).toBe(NODE_DID);
    // The stale OTHER_NODE_DID pin must have been overwritten, not left in place.
    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBe(NODE_DID);

    // Second call: caller drops expectedNodeDid entirely. It must succeed
    // against the refreshed pin rather than falling back to the stale one.
    const second = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } }),
      identityStore: store,
    });
    expect(second?.nodeDid).toBe(NODE_DID);
  });
});

describe("discoverLocalTinyCloudNode localLinkName validation", () => {
  it("rejects a localLinkName that isn't a single DNS label", async () => {
    const requests: string[] = [];
    const discovered = await discoverLocalTinyCloudNode({
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      localLinkName: "evil.com/",
      fetch: fakeFetch({}, requests),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(discovered).toBeNull();
    // Only the loopback candidate was ever probed; the malicious name was
    // never interpolated into a URL and fetched.
    expect(requests).toEqual([`${DEFAULT_LOCAL_NODE_URL}/healthz`]);
  });

  it("accepts a well-formed single-label localLinkName", async () => {
    const linkUrl = "https://myname.local.tinycloud.link";
    const discovered = await discoverLocalTinyCloudNode({
      localLinkName: "myname",
      fetch: fakeFetch({ [linkUrl]: { nodeDid: NODE_DID } }),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(discovered).toEqual({
      source: "local-link",
      url: linkUrl,
      nodeDid: NODE_DID,
    });
  });
});

describe("discoverLocalTinyCloudNode local-link registry extraction", () => {
  const linkUrl = "https://mynode.local.tinycloud.link";
  const record = {
    version: 1,
    subject: TEST_SUBJECT,
    multiaddrs: [
      "/dns/node.tinycloud.xyz/tcp/443/tls/http",
      "/dns/mynode.local.tinycloud.link/tcp/443/tls/http",
      // http (not https) local-link entries must be ignored.
      "/dns/insecure.local.tinycloud.link/tcp/80/http",
    ],
    updated_at: "2026-04-28T16:00:00.000Z",
    sequence: 1,
    signature: "test-signature",
  };

  it("extracts and probes https *.local.tinycloud.link multiaddrs only", async () => {
    const requests: string[] = [];
    const discovered = await discoverLocalTinyCloudNode({
      subject: TEST_SUBJECT,
      registryUrl: "https://registry.example",
      verifyRecords: false,
      registryVersion: 1,
      fetch: fakeFetch({ [linkUrl]: { nodeDid: NODE_DID } }, requests, (url) =>
        url.startsWith("https://registry.example")
          ? Response.json({ record })
          : new TypeError("fetch failed: connection refused"),
      ),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(discovered).toEqual({
      source: "local-link",
      url: linkUrl,
      nodeDid: NODE_DID,
    });
    // Hosted node.tinycloud.xyz and the insecure link entry were never probed.
    expect(requests).toEqual([
      `https://registry.example/v1/locations/${encodeURIComponent(TEST_SUBJECT)}`,
      `${linkUrl}/healthz`,
      `${linkUrl}/info`,
    ]);
  });

  it("skips registry local-link candidates when the record signature is invalid", async () => {
    const discovered = await discoverLocalTinyCloudNode({
      subject: TEST_SUBJECT,
      registryUrl: "https://registry.example",
      // verifyRecords defaults to true; "test-signature" cannot verify.
      fetch: fakeFetch({ [linkUrl]: { nodeDid: NODE_DID } }, [], (url) =>
        url.startsWith("https://registry.example")
          ? Response.json({ record })
          : new TypeError("fetch failed: connection refused"),
      ),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });
    expect(discovered).toBeNull();
  });

  it("skips the registry lookup entirely without a subject", async () => {
    const requests: string[] = [];
    const discovered = await discoverLocalTinyCloudNode({
      registryUrl: "https://registry.example",
      fetch: fakeFetch({}, requests),
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });
    expect(discovered).toBeNull();
    expect(requests).toEqual([]);
  });
});

describe("resolveTinyCloudHosts local discovery integration", () => {
  it("prefers an explicitly configured, verified loopback node over registry and fallback", async () => {
    const requests: string[] = [];
    const resolved = await resolveTinyCloudHosts(TEST_SUBJECT, {
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch({ [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } }, requests),
      localNodeIdentityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(resolved.hosts).toEqual([DEFAULT_LOCAL_NODE_URL]);
    expect(resolved.location.source).toBe("local-loopback");
    // The registry was never consulted once the local node won.
    expect(
      requests.some((url) =>
        url.startsWith(DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL),
      ),
    ).toBe(false);
  });

  it("does not probe loopback by default before registry resolution", async () => {
    const requests: string[] = [];
    const resolved = await resolveTinyCloudHosts(TEST_SUBJECT, {
      fetch: fakeFetch({}, requests, (url) =>
        url.startsWith(DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL)
          ? new Response("{}", { status: 404 })
          : new TypeError("fetch failed: connection refused"),
      ),
      localNodeIdentityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(resolved.location.source).toBe("fallback");
    expect(resolved.hosts).toEqual([DEFAULT_TINYCLOUD_FALLBACK_HOST]);
    expect(requests).not.toContain(`${DEFAULT_LOCAL_NODE_URL}/healthz`);
    expect(requests[0]).toBe(
      `${DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL}/v1/locations/${encodeURIComponent(TEST_SUBJECT)}`,
    );
  });

  it("fetches the subject's registry LocationRecord only once, even though local discovery and centralized resolution both need it", async () => {
    const requests: string[] = [];
    const registryUrl = `${DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL}/v1/locations/${encodeURIComponent(TEST_SUBJECT)}`;
    const resolved = await resolveTinyCloudHosts(TEST_SUBJECT, {
      fetch: fakeFetch({}, requests, (url) =>
        url.startsWith(DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL)
          ? new Response("{}", { status: 404 })
          : new TypeError("fetch failed: connection refused"),
      ),
      localNodeIdentityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(resolved.location.source).toBe("fallback");
    // Local discovery's registry lookup (for *.local.tinycloud.link
    // candidates) and the centralized resolution attempt both want this
    // exact URL — it must only be fetched once per resolveTinyCloudHosts call.
    expect(requests.filter((url) => url === registryUrl)).toHaveLength(1);
  });

  it("falls back when the local node fails identity verification", async () => {
    const resolved = await resolveTinyCloudHosts(TEST_SUBJECT, {
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      expectedNodeDid: NODE_DID,
      fetch: fakeFetch(
        { [DEFAULT_LOCAL_NODE_URL]: { nodeDid: OTHER_NODE_DID } },
        [],
        (url) =>
          url.startsWith(DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL)
            ? new Response("{}", { status: 404 })
            : new TypeError("fetch failed: connection refused"),
      ),
      localNodeIdentityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(resolved.location.source).toBe("fallback");
    expect(resolved.hosts).toEqual([DEFAULT_TINYCLOUD_FALLBACK_HOST]);
  });

  it("autoDiscoverLocalNode: false restores legacy resolution (no probes)", async () => {
    const requests: string[] = [];
    const resolved = await resolveTinyCloudHosts(TEST_SUBJECT, {
      autoDiscoverLocalNode: false,
      localNodeUrl: DEFAULT_LOCAL_NODE_URL,
      fetch: fakeFetch(
        { [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } },
        requests,
        () => new Response("{}", { status: 404 }),
      ),
      localNodeIdentityStore: createInMemoryLocalNodeIdentityStore(),
    });

    // Even with a healthy local node listening, opt-out never touches it.
    expect(requests).toEqual([
      `${DEFAULT_TINYCLOUD_LOCATION_REGISTRY_URL}/v1/locations/${encodeURIComponent(TEST_SUBJECT)}`,
    ]);
    expect(resolved.location.source).toBe("fallback");
    expect(resolved.hosts).toEqual([DEFAULT_TINYCLOUD_FALLBACK_HOST]);
  });

  it("explicit hosts skip local discovery entirely", async () => {
    const requests: string[] = [];
    const resolved = await resolveTinyCloudHosts(TEST_SUBJECT, {
      explicitHosts: ["https://mynode.example"],
      fetch: fakeFetch(
        { [DEFAULT_LOCAL_NODE_URL]: { nodeDid: NODE_DID } },
        requests,
      ),
      localNodeIdentityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(resolved.location.source).toBe("explicit");
    expect(resolved.hosts).toEqual(["https://mynode.example"]);
    // Sources are still queried concurrently (pre-TC-106 behavior), but no
    // local candidate is ever probed.
    expect(requests.some((url) => url.includes("/healthz"))).toBe(false);
    expect(requests.some((url) => url.includes("127.0.0.1"))).toBe(false);
  });
});

describe("createLocalStorageLocalNodeIdentityStore", () => {
  it("persists a pin across a fresh store instance backed by the same storage", async () => {
    const backing = fakeWebStorage();
    const first = createLocalStorageLocalNodeIdentityStore(backing);
    await first.set(DEFAULT_LOCAL_NODE_URL, NODE_DID);

    // Simulate re-instantiation (e.g. a new page load / new TinyCloudWeb
    // instance) by wrapping the SAME underlying storage in a brand new store.
    const second = createLocalStorageLocalNodeIdentityStore(backing);
    expect(await second.get(DEFAULT_LOCAL_NODE_URL)).toBe(NODE_DID);
  });

  it("namespaces pins under a single JSON blob at the storage key", async () => {
    const backing = fakeWebStorage();
    const store = createLocalStorageLocalNodeIdentityStore(backing);
    await store.set(DEFAULT_LOCAL_NODE_URL, NODE_DID);

    const raw = backing.raw[DEFAULT_LOCAL_NODE_PIN_STORAGE_KEY];
    expect(raw).toBeDefined();
    expect(JSON.parse(raw!)).toEqual({ [DEFAULT_LOCAL_NODE_URL]: NODE_DID });
  });

  it("resets rather than crashes on corrupt stored JSON", async () => {
    const backing = fakeWebStorage({
      [DEFAULT_LOCAL_NODE_PIN_STORAGE_KEY]: "{not valid json",
    });
    const store = createLocalStorageLocalNodeIdentityStore(backing);

    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBeUndefined();
    // A subsequent write still works after the corrupt value is reset.
    await store.set(DEFAULT_LOCAL_NODE_URL, NODE_DID);
    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBe(NODE_DID);
  });

  it("falls back to an in-memory store when no storage is available", async () => {
    const store = createLocalStorageLocalNodeIdentityStore(undefined);
    await store.set(DEFAULT_LOCAL_NODE_URL, NODE_DID);
    expect(await store.get(DEFAULT_LOCAL_NODE_URL)).toBe(NODE_DID);
  });
});

describe("tinycloud-link LAN discovery and destination ranking", () => {
  it("uses port 8081 as the default local loopback node port and 8443 for local HTTPS", () => {
    expect(DEFAULT_LOCAL_NODE_URL).toBe("http://127.0.0.1:8081");
    expect(DEFAULT_LOCAL_LINK_PORT).toBe(8443);
  });

  it("classifies node transports into loopback, lan-https, remote-https, and hosted", () => {
    expect(classifyNodeTransport("http://127.0.0.1:8081")).toBe("loopback");
    expect(classifyNodeTransport("http://localhost:8081")).toBe("loopback");
    expect(classifyNodeTransport("https://tc-abc123456789.local.tinycloud.link:8443")).toBe("lan-https");
    expect(classifyNodeTransport("https://tc-abc123456789.local.tinycloud.link")).toBe("lan-https");
    expect(classifyNodeTransport("https://tc-abc123456789.tinycloud.link")).toBe("remote-https");
    expect(classifyNodeTransport("https://node.tinycloud.xyz")).toBe("hosted");
  });

  it("derives *.local.tinycloud.link:8443 and :443 candidates from remote *.tinycloud.link URLs", () => {
    expect(deriveLocalLinkCandidatesFromRemoteUrl("https://tc-abc123456789.tinycloud.link")).toEqual([
      "https://tc-abc123456789.local.tinycloud.link:8443",
      "https://tc-abc123456789.local.tinycloud.link",
    ]);
    expect(deriveLocalLinkCandidatesFromRemoteUrl("http://tc-abc123456789.tinycloud.link")).toEqual([]);
    expect(deriveLocalLinkCandidatesFromRemoteUrl("https://tc-abc123456789.local.tinycloud.link:8443")).toEqual([]);
    expect(deriveLocalLinkCandidatesFromRemoteUrl("https://node.tinycloud.xyz")).toEqual([]);
  });

  it("extracts LAN HTTPS candidates from a v2 location record", async () => {
    const account = privateKeyToAccount(
      "0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    );
    const payload: LocationRecordV2Payload = {
      version: 2,
      subject: `did:pkh:eip155:1:${account.address}`,
      nodes: [{ did: NODE_DID, url: "https://tc-abc123456789.tinycloud.link" }],
      spaces: [],
      encryptionNode: NODE_DID,
      updated_at: "2026-10-18T00:00:00.000Z",
      sequence: 1,
    };
    const record = await signLocationRecordV2(payload, {
      type: "did:pkh",
      signMessage: (message) => account.signMessage({ message }),
    });

    expect(extractLocalLinkCandidatesFromRecordV2(record)).toEqual([
      { url: "https://tc-abc123456789.local.tinycloud.link:8443", nodeDid: NODE_DID },
      { url: "https://tc-abc123456789.local.tinycloud.link", nodeDid: NODE_DID },
    ]);
  });

  it("discovers a local node on *.local.tinycloud.link:8443 without hitting loopback unless opted in", async () => {
    const requests: string[] = [];
    const fetchFn = fakeFetch(
      {
        "https://tc-abc123456789.local.tinycloud.link:8443": { nodeDid: NODE_DID },
      },
      requests,
    );

    const discovered = await discoverLocalTinyCloudNode({
      localLinkName: "tc-abc123456789",
      fetch: fetchFn,
      identityStore: createInMemoryLocalNodeIdentityStore(),
    });

    expect(discovered?.url).toBe("https://tc-abc123456789.local.tinycloud.link:8443");
    expect(discovered?.nodeDid).toBe(NODE_DID);
    expect(requests.some((url) => url.startsWith("http://127.0.0.1:"))).toBe(false);
  });

  it("deduplicates same-DID destinations in favor of verified LAN HTTPS over remote and loopback", async () => {
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://slow.tinycloud.link")) {
        if (url.endsWith("/healthz")) return new Response("ok", { status: 200 });
        return Response.json({ nodeId: NODE_DID });
      }
      if (url.startsWith("https://slow.local.tinycloud.link:8443")) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (url.endsWith("/healthz")) return new Response("ok", { status: 200 });
        return Response.json({ nodeId: NODE_DID });
      }
      if (url.startsWith("http://127.0.0.1:8081")) {
        if (url.endsWith("/healthz")) return new Response("ok", { status: 200 });
        return Response.json({ nodeId: NODE_DID });
      }
      throw new TypeError("connection refused");
    }) as typeof fetch;

    const ranked = await rankReachableDestinations(
      [
        { url: "https://slow.tinycloud.link", nodeDid: NODE_DID },
        { url: "https://slow.local.tinycloud.link:8443", nodeDid: NODE_DID, remoteUrl: "https://slow.tinycloud.link" },
        { url: "http://127.0.0.1:8081", nodeDid: NODE_DID },
      ],
      { fetch: fetchFn, secureOrigin: true },
    );

    expect(ranked.map((entry) => entry.url)).toEqual(["https://slow.local.tinycloud.link:8443"]);
    expect(ranked[0]?.transport).toBe("lan-https");
  });

  it("ranks distinct destinations by DID verification, secure-origin policy, and latency", async () => {
    const thirdNodeDid = "did:key:z6MkpThirdNode1111111111111111111111111111111111";
    const fetchedUrls: string[] = [];
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input);
      fetchedUrls.push(url);
      if (url.startsWith("https://wrongdid.example")) {
        if (url.endsWith("/healthz")) return new Response("ok", { status: 200 });
        return Response.json({ nodeId: OTHER_NODE_DID });
      }
      if (url.startsWith("https://slow.tinycloud.link")) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        if (url.endsWith("/healthz")) return new Response("ok", { status: 200 });
        return Response.json({ nodeId: NODE_DID });
      }
      if (url.startsWith("https://fast.remote.example")) {
        if (url.endsWith("/healthz")) return new Response("ok", { status: 200 });
        return Response.json({ nodeId: OTHER_NODE_DID });
      }
      if (url.startsWith("http://127.0.0.1:8081")) {
        if (url.endsWith("/healthz")) return new Response("ok", { status: 200 });
        return Response.json({ nodeId: thirdNodeDid });
      }
      throw new TypeError("connection refused");
    }) as typeof fetch;

    const ranked = await rankReachableDestinations(
      [
        { url: "https://wrongdid.example", nodeDid: NODE_DID },
        { url: "http://insecure.example", nodeDid: NODE_DID },
        { url: "https://slow.tinycloud.link", nodeDid: NODE_DID },
        { url: "https://fast.remote.example", nodeDid: OTHER_NODE_DID },
        { url: "http://127.0.0.1:8081", nodeDid: thirdNodeDid },
      ],
      { fetch: fetchFn, secureOrigin: true },
    );

    const urls = ranked.map((entry) => entry.url);
    expect(fetchedUrls.some((url) => url.startsWith("http://insecure.example"))).toBe(false);
    expect(urls).not.toContain("https://wrongdid.example");
    expect(urls).not.toContain("http://insecure.example");
    expect(urls).toEqual([
      "https://fast.remote.example",
      "https://slow.tinycloud.link",
      "http://127.0.0.1:8081",
    ]);
  });
});
