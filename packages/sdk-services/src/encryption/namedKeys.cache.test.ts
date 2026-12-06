/**
 * TC-1441: the memory-only public-key descriptor cache `encrypt` uses, and
 * bounded-concurrency `decryptMany`. Hermetic: `fetch` is a recording stub
 * node, so every assertion is on the requests that would have been sent.
 */
import { describe, expect, it } from "bun:test";

import {
  base64Decode,
  base64Encode,
  canonicalHashHex,
  hexEncode,
  utf8Encode,
} from "./canonical";
import {
  DEFAULT_DECRYPT_MANY_CONCURRENCY,
  DEFAULT_DESCRIPTOR_CACHE_TTL_MS,
  NamedKeyClient,
  NamedKeyError,
  type NamedKeyClientConfig,
  type NamedKeyEnvelope,
} from "./namedKeys";
import { DECRYPT_RESULT_TYPE, type EncryptionCrypto, type InlineEncryptedEnvelope } from "./types";

const OWNER = "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const NETWORK_ID = `urn:tinycloud:encryption:${OWNER}:default`;
const OTHER_NETWORK_ID = `urn:tinycloud:encryption:${OWNER}:other`;
const HOST = "https://node.test";
const NODE = "did:key:z6MkNodeUnderTest";
const SEEDED = "secrets/software-factory";
const DETERMINISTIC = "agents/software-factory";
const KEY_PUB = new Uint8Array(32).fill(7);

function sha256(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(32);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, 0x01000193) >>> 0;
  for (let i = 0; i < 32; i++) {
    h = Math.imul(h ^ i, 0x01000193) >>> 0;
    out[i] = h & 0xff;
  }
  return out;
}
const xor = (key: Uint8Array, data: Uint8Array) => data.map((b, i) => b ^ key[i % key.length]!);

function makeCrypto(): EncryptionCrypto & { failSeal: number } {
  let rng = 1;
  const c = {
    failSeal: 0,
    sha256,
    randomBytes: (n: number) => {
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        out[i] = rng >>> 24;
      }
      return out;
    },
    x25519FromSeed: (seed: Uint8Array) => ({ publicKey: seed, privateKey: seed }),
    x25519Dh: (a: Uint8Array, b: Uint8Array) => xor(a, b),
    authEncrypt: (key: Uint8Array, plaintext: Uint8Array) => xor(key, plaintext),
    authDecrypt: (key: Uint8Array, ciphertext: Uint8Array) => xor(key, ciphertext),
    sealToNetworkKey: (pub: Uint8Array, sym: Uint8Array) => {
      if (c.failSeal > 0) {
        c.failSeal--;
        throw new Error("seal failed");
      }
      return xor(pub, sym);
    },
    openWithReceiverKey: (priv: Uint8Array, wrapped: Uint8Array) => xor(priv, wrapped),
    verifyNodeSignature: () => true,
  };
  return c;
}

interface Recorded {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

const text = (body: string, status: number) => new Response(body, { status });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const descriptor = (over: Record<string, unknown> = {}) => ({
  networkId: NETWORK_ID,
  keyPath: DETERMINISTIC,
  alg: "x25519-aes256gcm/v1",
  keyVersion: 1,
  publicEncryptionKey: base64Encode(KEY_PUB),
  state: "active",
  kind: "deterministic",
  ...over,
});

const kindFor = (path: string) => (/^(?:apps|secrets)(?:\/|$)/.test(path) ? "deletable" : "deterministic");

interface NodeState {
  /** Keys that exist, by `${networkId} ${path}`. Deterministic keys always answer a public GET. */
  existing: Set<string>;
  keyVersion: number;
  /** Next `/invoke` answers with this error instead of decrypting. */
  invokeError?: () => Response;
  /** Next key GET answers with this instead of the descriptor. */
  keyError?: () => Response;
  /** Per-call `/invoke` delay in ms, by request number. */
  invokeDelay?: (n: number) => number;
  /** Key reads wait for this before answering. */
  keyGate?: Promise<void>;
  /** Kind reported to authenticated (describe) reads, overriding the path's kind. */
  describedKind?: string;
}

function harness(over: Partial<NamedKeyClientConfig> = {}, state: Partial<NodeState> = {}) {
  const node: NodeState = { existing: new Set(), keyVersion: 1, ...state };
  const requests: Recorded[] = [];
  const crypto = makeCrypto();
  let clock = 1_000_000;
  let invokes = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const req: Recorded = {
      method: (init?.method ?? "GET").toUpperCase(),
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      ...(typeof init?.body === "string" ? { body: init.body } : {}),
    };
    requests.push(req);
    const origin = new URL(url).origin;
    if (url === `${origin}/info`) return json({ nodeId: NODE, features: ["encryption-named-keys-v1"] });
    if (url === `${origin}/invoke`) {
      const n = invokes++;
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        const delay = node.invokeDelay?.(n) ?? 0;
        await new Promise((resolve) => setTimeout(resolve, delay));
        const body = JSON.parse(req.body!) as Record<string, string>;
        if (body.keyPath === "agents/blocked") return text("key_blocked: blocked", 403);
        if (body.keyPath === "agents/gone-network") return text("network_not_found: gone", 404);
        if (node.invokeError) {
          const error = node.invokeError;
          node.invokeError = undefined;
          return error();
        }
        const sym = xor(KEY_PUB, base64Decode(body.encryptedSymmetricKey!));
        const receiver = base64Decode(body.receiverPublicKey!);
        const invocationCid = `cid${/Bearer (\d+)/.exec(req.headers.Authorization!)![1]}`;
        const bodyHash = hexEncode(sha256(utf8Encode(req.body!)));
        return json({
          type: DECRYPT_RESULT_TYPE,
          targetNode: NODE,
          networkId: body.networkId,
          invocationCid,
          encryptedSymmetricKeyHash: body.encryptedSymmetricKeyHash,
          receiverPublicKeyHash: body.receiverPublicKeyHash,
          wrappedKey: base64Encode(xor(receiver, sym)),
          alg: body.alg,
          keyVersion: body.keyVersion,
          requestHash: hexEncode(sha256(utf8Encode(`${invocationCid}${bodyHash}`))),
          nodeId: NODE,
          nodeSignature: "AA==",
        });
      } finally {
        inFlight--;
      }
    }
    const keys = /^(.*)\/encryption\/networks\/([^/]+)\/(keys|key-actions\/block|key-actions\/unblock)(?:\/(.*))?$/.exec(url);
    if (keys) {
      const [, , networkId, route, rawPath] = keys;
      if (node.keyGate) await node.keyGate;
      if (node.keyError) {
        const error = node.keyError;
        node.keyError = undefined;
        return error();
      }
      if (req.method === "POST") {
        const path = (JSON.parse(req.body!) as { keyPath: string }).keyPath;
        if (route === "keys") node.existing.add(`${networkId} ${path}`);
        return json({
          descriptor: descriptor({
            networkId, keyPath: path, kind: kindFor(path), keyVersion: node.keyVersion,
            state: route === "key-actions/block" ? "blocked" : "active",
          }),
        });
      }
      const path = rawPath!;
      const authenticated = req.headers.Authorization !== undefined;
      const exists = node.existing.has(`${networkId} ${path}`) || (!authenticated && kindFor(path) === "deterministic");
      if (!exists) return text("key_not_found: missing", 404);
      const kind = authenticated && node.describedKind !== undefined ? node.describedKind : kindFor(path);
      return json(descriptor({ networkId, keyPath: path, kind, keyVersion: node.keyVersion }));
    }
    throw new Error(`unexpected fetch ${req.method} ${url}`);
  }) as typeof fetch;

  let signCount = 0;
  const config: NamedKeyClientConfig = {
    host: HOST,
    crypto,
    fetch: fetchImpl,
    defaultNetworkId: () => NETWORK_ID,
    signInvocation: async () => {
      signCount++;
      return { authorization: `Bearer ${signCount}`, invocationCid: `cid${signCount}` };
    },
    decryptRoot: async () => ({ ok: true, data: utf8Encode("root-plaintext") }),
    now: () => clock,
    ...over,
  };
  return {
    client: new NamedKeyClient(config),
    node,
    crypto,
    requests,
    keyReads: () => requests.filter((r) => r.method === "GET" && r.url.includes("/keys/")),
    creates: () => requests.filter((r) => r.method === "POST" && r.url.endsWith("/keys")),
    invokes: () => requests.filter((r) => r.url.endsWith("/invoke")),
    advance: (ms: number) => { clock += ms; },
    maxInFlight: () => maxInFlight,
  };
}

const plaintext = utf8Encode("hello");

describe("descriptor cache: hits", () => {
  it("a deterministic key is read once for repeated encrypts", async () => {
    const h = harness();
    for (let i = 0; i < 5; i++) await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(1);
    expect(h.keyReads()[0]!.headers.Authorization).toBeUndefined();
  });

  it("a seeded key is described once for repeated encrypts", async () => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    for (let i = 0; i < 3; i++) {
      const env = await h.client.encrypt(SEEDED, plaintext);
      expect(env.keyPath).toBe(SEEDED);
    }
    expect(h.keyReads()).toHaveLength(1);
    expect(h.keyReads()[0]!.headers.Authorization).toBeDefined();
  });

  it("cached envelopes still decrypt: the cache changes no envelope bytes", async () => {
    const h = harness();
    const first = await h.client.encrypt(DETERMINISTIC, plaintext);
    const second = await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(second.keyVersion).toBe(first.keyVersion);
    expect(second.alg).toBe(first.alg);
    expect(await h.client.decrypt(second)).toEqual(plaintext);
  });

  it("ensureKey creates a missing key once, then encrypts with no node request", async () => {
    const h = harness();
    await h.client.encrypt(SEEDED, plaintext, { ensureKey: true });
    expect(h.creates()).toHaveLength(1);
    const before = h.requests.length;
    await h.client.encrypt(SEEDED, plaintext, { ensureKey: true });
    await h.client.encrypt(SEEDED, plaintext, { ensureKey: true });
    // A plain encrypt is satisfied by the ensured entry too.
    await h.client.encrypt(SEEDED, plaintext);
    expect(h.requests.length).toBe(before);
    expect(h.creates()).toHaveLength(1);
  });

  it("ensureKey on an existing key reads it once and never creates", async () => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${DETERMINISTIC}`]) });
    for (let i = 0; i < 3; i++) await h.client.encrypt(DETERMINISTIC, plaintext, { ensureKey: true });
    expect(h.keyReads()).toHaveLength(1);
    expect(h.creates()).toHaveLength(0);
  });

  it("a public read does not satisfy ensureKey", async () => {
    const h = harness();
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.creates()).toHaveLength(0);
    await h.client.encrypt(DETERMINISTIC, plaintext, { ensureKey: true });
    // The authenticated describe found nothing, so ensureKey created the key.
    expect(h.creates()).toHaveLength(1);
    expect(h.keyReads()).toHaveLength(2);
  });

  it("ensureKey still refuses a blocked key and caches nothing for it", async () => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${DETERMINISTIC}`]) });
    h.node.keyError = () => json(descriptor({ state: "blocked" }));
    await expect(h.client.encrypt(DETERMINISTIC, plaintext, { ensureKey: true })).rejects.toMatchObject({ code: "KEY_BLOCKED" });
    await h.client.encrypt(DETERMINISTIC, plaintext, { ensureKey: true });
    expect(h.keyReads()).toHaveLength(2);
  });

  it("entries are separate per network and per key", async () => {
    const h = harness();
    await h.client.encrypt(DETERMINISTIC, plaintext);
    await h.client.encrypt("agents/other", plaintext);
    await h.client.encrypt(DETERMINISTIC, plaintext, { networkId: OTHER_NETWORK_ID });
    await h.client.encrypt(DETERMINISTIC, plaintext);
    await h.client.encrypt("agents/other", plaintext);
    await h.client.encrypt(DETERMINISTIC, plaintext, { networkId: OTHER_NETWORK_ID });
    expect(h.keyReads()).toHaveLength(3);
  });

  it("entries are separate per node origin", async () => {
    let origin = "https://one.test";
    const h = harness({ resolveNode: async () => ({ url: origin, nodeDid: NODE }) });
    await h.client.encrypt(DETERMINISTIC, plaintext);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    origin = "https://two.test";
    await h.client.encrypt(DETERMINISTIC, plaintext);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads().map((r) => new URL(r.url).origin)).toEqual(["https://one.test", "https://two.test"]);
  });

  it("a pinned descriptor bypasses the cache", async () => {
    const h = harness();
    await h.client.encrypt(DETERMINISTIC, plaintext, { descriptor: descriptor() });
    expect(h.requests).toHaveLength(0);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(1);
  });
});

describe("descriptor cache: TTL", () => {
  it("defaults to five minutes", () => {
    expect(DEFAULT_DESCRIPTOR_CACHE_TTL_MS).toBe(300_000);
  });

  it("re-reads after the TTL and not before", async () => {
    const h = harness();
    await h.client.encrypt(DETERMINISTIC, plaintext);
    h.advance(DEFAULT_DESCRIPTOR_CACHE_TTL_MS - 1);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(1);
    h.advance(1);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(2);
  });

  it("honors a configured TTL", async () => {
    const h = harness({ descriptorCacheTtlMs: 1_000 });
    await h.client.encrypt(DETERMINISTIC, plaintext);
    h.advance(999);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    h.advance(1);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(2);
  });

  it("a TTL of 0 disables the cache", async () => {
    const h = harness({ descriptorCacheTtlMs: 0 });
    for (let i = 0; i < 3; i++) await h.client.encrypt(DETERMINISTIC, plaintext);
    for (let i = 0; i < 2; i++) await h.client.encrypt(SEEDED, plaintext, { ensureKey: true });
    expect(h.keyReads().filter((r) => r.url.endsWith(DETERMINISTIC))).toHaveLength(3);
    // The second ensureKey describes again (and finds the key the first one created).
    expect(h.keyReads().filter((r) => r.url.endsWith(SEEDED))).toHaveLength(2);
    expect(h.creates()).toHaveLength(1);
  });
});

describe("descriptor cache: in-flight dedupe", () => {
  it("concurrent encrypts share one read", async () => {
    const h = harness();
    const envelopes = await Promise.all(Array.from({ length: 10 }, () => h.client.encrypt(DETERMINISTIC, plaintext)));
    expect(envelopes).toHaveLength(10);
    expect(h.keyReads()).toHaveLength(1);
  });

  it("concurrent ensureKey encrypts of a missing key create it once", async () => {
    const h = harness();
    await Promise.all(Array.from({ length: 6 }, () => h.client.encrypt(SEEDED, plaintext, { ensureKey: true })));
    expect(h.creates()).toHaveLength(1);
    expect(h.keyReads()).toHaveLength(1);
  });

  it("a plain encrypt does not join an in-flight ensureKey that fails its stricter checks", async () => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${DETERMINISTIC}`]), describedKind: "deletable" });
    const [ensured, plain] = await Promise.allSettled([
      h.client.encrypt(DETERMINISTIC, plaintext, { ensureKey: true }),
      h.client.encrypt(DETERMINISTIC, plaintext),
    ]);
    expect(ensured).toMatchObject({ status: "rejected", reason: { code: "KEY_KIND_MISMATCH" } });
    expect(plain.status).toBe("fulfilled");
    expect(h.keyReads()).toHaveLength(2);
  });

  it("a failed read is shared by its waiters and not cached", async () => {
    const h = harness();
    h.node.keyError = () => text("boom", 500);
    const results = await Promise.allSettled(Array.from({ length: 3 }, () => h.client.encrypt(DETERMINISTIC, plaintext)));
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(h.keyReads()).toHaveLength(1);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(2);
  });

  it("an invalidation during a read keeps that read out of the cache", async () => {
    let open!: () => void;
    const h = harness({}, { keyGate: new Promise<void>((resolve) => { open = resolve; }) });
    const pending = h.client.encrypt(DETERMINISTIC, plaintext);
    while (h.keyReads().length === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    h.client.clearDescriptorCache();
    h.node.keyGate = undefined;
    open();
    await pending;
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(2);
  });
});

describe("descriptor cache: invalidation", () => {
  async function warm(h: ReturnType<typeof harness>, path = DETERMINISTIC, networkId = NETWORK_ID) {
    await h.client.encrypt(path, plaintext, { networkId });
    return h.keyReads().length;
  }

  it("clearDescriptorCache and refreshNodeInfo drop every entry", async () => {
    const h = harness();
    let reads = await warm(h);
    h.client.clearDescriptorCache();
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(++reads);
    h.client.refreshNodeInfo();
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(++reads);
  });

  it("a failed decrypt for the key drops its entry only", async () => {
    const h = harness();
    await warm(h);
    await warm(h, "agents/other");
    const env = await h.client.encrypt(DETERMINISTIC, plaintext);
    h.node.invokeError = () => text("key_unwrap_failed: nope", 400);
    await expect(h.client.decrypt(env)).rejects.toMatchObject({ code: "KEY_UNWRAP_FAILED" });
    const reads = h.keyReads().length;
    await h.client.encrypt(DETERMINISTIC, plaintext);
    await h.client.encrypt("agents/other", plaintext);
    expect(h.keyReads().length).toBe(reads + 1);
  });

  it("a blocked key on decrypt drops its entry", async () => {
    const h = harness();
    const reads = await warm(h, "agents/blocked");
    const env = await h.client.encrypt("agents/blocked", plaintext);
    await expect(h.client.decrypt(env)).rejects.toMatchObject({ code: "KEY_BLOCKED" });
    await h.client.encrypt("agents/blocked", plaintext);
    expect(h.keyReads()).toHaveLength(reads + 1);
  });

  it("a network error on decrypt drops every entry in that network, not other networks", async () => {
    const h = harness();
    await warm(h);
    await warm(h, DETERMINISTIC, OTHER_NETWORK_ID);
    const env = await h.client.encrypt("agents/gone-network", plaintext);
    await expect(h.client.decrypt(env)).rejects.toMatchObject({ code: "NETWORK_NOT_FOUND" });
    const reads = h.keyReads().length;
    await h.client.encrypt(DETERMINISTIC, plaintext);
    await h.client.encrypt(DETERMINISTIC, plaintext, { networkId: OTHER_NETWORK_ID });
    expect(h.keyReads().length).toBe(reads + 1);
    expect(h.keyReads().at(-1)!.url).toContain(`/networks/${NETWORK_ID}/`);
  });

  it("a failed root (v1) decrypt drops that network's entries", async () => {
    const h = harness({ decryptRoot: async () => ({ ok: false, error: { message: "no" } }) });
    const reads = await warm(h);
    const v1: InlineEncryptedEnvelope = {
      v: 1, networkId: NETWORK_ID, alg: "a", keyVersion: 1,
      encryptedSymmetricKey: "AA==", encryptedSymmetricKeyHash: "h", ciphertext: "AA==",
    };
    await expect(h.client.decrypt(v1)).rejects.toMatchObject({ code: "DECRYPT_FAILED" });
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(reads + 1);
  });

  it("an envelope under a newer key version drops the older cached descriptor", async () => {
    const h = harness();
    const reads = await warm(h);
    h.node.keyVersion = 2;
    const rotated = await h.client.encrypt(DETERMINISTIC, plaintext, { descriptor: descriptor({ keyVersion: 2 }) });
    // Still served from cache: nothing has told this client about the rotation yet.
    expect((await h.client.encrypt(DETERMINISTIC, plaintext)).keyVersion).toBe(1);
    expect(await h.client.decrypt(rotated)).toEqual(plaintext);
    const next = await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(next.keyVersion).toBe(2);
    expect(h.keyReads()).toHaveLength(reads + 1);
  });

  it("a successful decrypt at the cached version keeps the entry", async () => {
    const h = harness();
    const reads = await warm(h);
    const env = await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(await h.client.decrypt(env)).toEqual(plaintext);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(reads);
  });

  it("a malformed envelope does not touch the cache", async () => {
    const h = harness();
    const reads = await warm(h);
    await expect(h.client.decrypt({ v: 2, keyPath: DETERMINISTIC } as unknown as NamedKeyEnvelope)).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(reads);
  });

  it.each([
    ["blockKey", (c: NamedKeyClient) => c.blockKey(SEEDED)],
    ["unblockKey", (c: NamedKeyClient) => c.unblockKey(SEEDED)],
    ["createKey", (c: NamedKeyClient) => c.createKey(SEEDED)],
  ] as const)("%s drops the key's entry", async (_name, call) => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    const reads = await warm(h, SEEDED);
    await call(h.client).catch(() => undefined);
    await h.client.encrypt(SEEDED, plaintext);
    expect(h.keyReads()).toHaveLength(reads + 1);
  });

  it("a failed admin call still drops the key's entry", async () => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    const reads = await warm(h, SEEDED);
    h.node.keyError = () => text("key_not_found: x", 404);
    await expect(h.client.blockKey(SEEDED)).rejects.toBeInstanceOf(NamedKeyError);
    await h.client.encrypt(SEEDED, plaintext);
    expect(h.keyReads()).toHaveLength(reads + 1);
  });

  it("a local seal failure drops the entry it used", async () => {
    const h = harness();
    const reads = await warm(h);
    h.crypto.failSeal = 1;
    await expect(h.client.encrypt(DETERMINISTIC, plaintext)).rejects.toThrow("seal failed");
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(reads + 1);
  });
});

describe("decryptMany", () => {
  async function envelopes(h: ReturnType<typeof harness>, count: number) {
    const out: NamedKeyEnvelope[] = [];
    for (let i = 0; i < count; i++) out.push(await h.client.encrypt(DETERMINISTIC, utf8Encode(`message ${i}`)));
    return out;
  }

  it("returns an empty array for no envelopes without any request", async () => {
    const h = harness();
    expect(await h.client.decryptMany([])).toEqual([]);
    expect(h.requests).toHaveLength(0);
  });

  it("runs up to 8 decrypts at once by default and keeps input order", async () => {
    const h = harness({}, { invokeDelay: (n) => (n * 7) % 13 });
    const batch = await envelopes(h, 24);
    const results = await h.client.decryptMany(batch);
    expect(DEFAULT_DECRYPT_MANY_CONCURRENCY).toBe(8);
    expect(h.maxInFlight()).toBe(8);
    expect(results.map((r) => (r.ok ? new TextDecoder().decode(r.data) : r.error.code)))
      .toEqual(batch.map((_, i) => `message ${i}`));
  });

  it("honors a configured concurrency", async () => {
    const h = harness({}, { invokeDelay: () => 2 });
    const batch = await envelopes(h, 10);
    await h.client.decryptMany(batch, { concurrency: 3 });
    expect(h.maxInFlight()).toBe(3);
  });

  it("concurrency below 1 runs serially; above the batch size runs the whole batch", async () => {
    const serial = harness({}, { invokeDelay: () => 1 });
    await serial.client.decryptMany(await envelopes(serial, 4), { concurrency: 0 });
    expect(serial.maxInFlight()).toBe(1);

    const wide = harness({}, { invokeDelay: () => 1 });
    await wide.client.decryptMany(await envelopes(wide, 5), { concurrency: Number.POSITIVE_INFINITY });
    expect(wide.maxInFlight()).toBe(5);
  });

  it("one failure never stops the others and each error stays at its index", async () => {
    const h = harness(
      { decryptRoot: async () => { throw new Error("raw root failure"); } },
      { invokeDelay: (n) => (n % 3) * 3 },
    );
    const good = await envelopes(h, 3);
    const blocked = await h.client.encrypt("agents/blocked", plaintext);
    const v1: InlineEncryptedEnvelope = {
      v: 1, networkId: NETWORK_ID, alg: "a", keyVersion: 1,
      encryptedSymmetricKey: "AA==", encryptedSymmetricKeyHash: "h", ciphertext: "AA==",
    };
    const malformed = { v: 3 } as unknown as NamedKeyEnvelope;
    const badHash = { ...good[0]!, encryptedSymmetricKeyHash: canonicalHashHex(sha256, "other") };

    const results = await h.client.decryptMany([good[0]!, blocked, v1, good[1]!, malformed, badHash, good[2]!]);
    expect(results).toHaveLength(7);
    expect(results[0]).toEqual({ ok: true, data: utf8Encode("message 0") });
    expect(results[1]).toMatchObject({ ok: false, error: { code: "KEY_BLOCKED" } });
    expect(results[2]).toMatchObject({ ok: false, error: { code: "DECRYPT_FAILED" } });
    // A non-NamedKeyError is wrapped with the original as `cause`.
    if (!results[2]!.ok) expect((results[2]!.error.cause as Error).message).toBe("raw root failure");
    expect(results[3]).toEqual({ ok: true, data: utf8Encode("message 1") });
    expect(results[4]).toMatchObject({ ok: false, error: { code: "INVALID_ENVELOPE" } });
    expect(results[5]).toMatchObject({ ok: false, error: { code: "INVALID_ENVELOPE" } });
    expect(results[6]).toEqual({ ok: true, data: utf8Encode("message 2") });
    for (const r of results) if (!r.ok) expect(r.error).toBeInstanceOf(NamedKeyError);
  });

  it("each envelope is still its own single-capability invocation", async () => {
    const h = harness();
    const batch = await envelopes(h, 12);
    await h.client.decryptMany(batch);
    expect(h.invokes()).toHaveLength(12);
    const receivers = new Set(h.invokes().map((r) => (JSON.parse(r.body!) as { receiverPublicKey: string }).receiverPublicKey));
    expect(receivers.size).toBe(12);
  });
});
