/**
 * TC-1441: fresh named-key reads, in-flight dedupe and bounded-concurrency
 * `decryptMany`. Hermetic: `fetch` is a recording stub
 * node, so every assertion is on the requests that would have been sent.
 */
import { describe, expect, it } from "bun:test";

import { vaultDecrypt, vaultEncrypt } from "../vault/vaultFunctions";
import { aeadDecrypt, aeadEncrypt } from "./aead";
import {
  base64Decode,
  base64Encode,
  canonicalHashHex,
  hexEncode,
  utf8Encode,
} from "./canonical";
import {
  DEFAULT_DECRYPT_MANY_CONCURRENCY,
  MAX_CACHED_KEY_DESCRIPTORS,
  MAX_ENCRYPT_DESCRIPTOR_CACHE_TTL_MS,
  NamedKeyClient,
  NamedKeyError,
  type NamedKeyClientConfig,
  type NamedKeyEnvelope,
} from "./namedKeys";
import { DECRYPT_RESULT_TYPE, type EncryptionCrypto, type InlineEncryptedEnvelope } from "./types";
import { makeHybridTestKey, openEnvelopeKeyV3, wrapForHybridReceiver, type HybridTestKey } from "./test-support/hybridKey";

const OWNER = "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const NETWORK_ID = `urn:tinycloud:encryption:${OWNER}:default`;
const OTHER_NETWORK_ID = `urn:tinycloud:encryption:${OWNER}:other`;
const HOST = "https://node.test";
const NODE = "did:key:z6MkNodeUnderTest";
const SEEDED = "secrets/software-factory";
const DETERMINISTIC = "agents/software-factory";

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

const testKeys = new Map<string, HybridTestKey>();
/** The attested test key for one network, path and version; all share the same secret halves. */
function testKey(networkId: string, keyPath: string, keyVersion: number): HybridTestKey {
  const id = `${networkId} ${keyPath} ${keyVersion}`;
  let key = testKeys.get(id);
  if (key === undefined) {
    key = makeHybridTestKey({ sha256, networkId, keyPath, keyVersion, nodeId: NODE, fill: 7 });
    testKeys.set(id, key);
  }
  return key;
}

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
    authEncrypt: (key: Uint8Array, plaintext: Uint8Array) => {
      if (c.failSeal > 0) {
        c.failSeal--;
        throw new Error("seal failed");
      }
      return xor(key, plaintext);
    },
    authDecrypt: (key: Uint8Array, ciphertext: Uint8Array) => xor(key, ciphertext),
    sealToNetworkKey: (pub: Uint8Array, sym: Uint8Array) => xor(pub, sym),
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
  ...testKey(
    typeof over.networkId === "string" ? over.networkId : NETWORK_ID,
    typeof over.keyPath === "string" ? over.keyPath : DETERMINISTIC,
    typeof over.keyVersion === "number" ? over.keyVersion : 1,
  ).fields,
  state: "active",
  kind: "deterministic",
  ...over,
});

const kindFor = (path: string) => (/^(?:apps|secrets)(?:\/|$)/.test(path) ? "deletable" : "deterministic");

interface NodeState {
  /** Keys that exist, by `${networkId} ${path}`. Deterministic keys always answer a public GET. */
  existing: Set<string>;
  keyVersion: number;
  /** Shared server state for the cross-client blocking test. */
  blocked?: Set<string>;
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
        const sym = openEnvelopeKeyV3(testKey(NETWORK_ID, DETERMINISTIC, 1), body.encryptedSymmetricKey!);
        const invocationCid = `cid${/Bearer (\d+)/.exec(req.headers.Authorization!)![1]}`;
        const bodyHash = hexEncode(sha256(utf8Encode(req.body!)));
        return json({
          type: DECRYPT_RESULT_TYPE,
          targetNode: NODE,
          networkId: body.networkId,
          invocationCid,
          encryptedSymmetricKeyHash: body.encryptedSymmetricKeyHash,
          receiverPublicKeyHash: body.receiverPublicKeyHash,
          ...wrapForHybridReceiver(sha256, body as never, sym),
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
        if (route === "key-actions/block") node.blocked?.add(`${networkId} ${path}`);
        if (route === "key-actions/unblock") node.blocked?.delete(`${networkId} ${path}`);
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
      const state = node.blocked?.has(`${networkId} ${path}`) ? "blocked" : "active";
      return json(descriptor({ networkId, keyPath: path, kind, keyVersion: node.keyVersion, state }));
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
    ...over,
  };
  return {
    client: new NamedKeyClient(config),
    siblingClient: () => new NamedKeyClient(config),
    node,
    crypto,
    requests,
    keyReads: () => requests.filter((r) => r.method === "GET" && r.url.includes("/keys/")),
    creates: () => requests.filter((r) => r.method === "POST" && r.url.endsWith("/keys")),
    invokes: () => requests.filter((r) => r.url.endsWith("/invoke")),
    maxInFlight: () => maxInFlight,
  };
}

const plaintext = utf8Encode("hello");

it.each([false, true])("named encrypt re-reads after a different client blocks the key (ensureKey: %s)", async (ensureKey) => {
  const h = harness({}, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]), blocked: new Set() });
  const options = { ensureKey };
  await h.client.encrypt(SEEDED, plaintext, options);
  await h.siblingClient().blockKey(SEEDED);

  await expect(h.client.encrypt(SEEDED, plaintext, options)).rejects.toMatchObject({ code: "KEY_BLOCKED" });
});

describe("named encrypt reads the key for each write", () => {
  it("reads a deterministic key anew for repeated encrypts", async () => {
    const h = harness();
    for (let i = 0; i < 5; i++) await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(5);
    expect(h.keyReads().every((r) => r.headers.Authorization === undefined)).toBe(true);
  });

  it("describes a seeded key anew for repeated encrypts", async () => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    for (let i = 0; i < 3; i++) {
      const env = await h.client.encrypt(SEEDED, plaintext);
      expect(env.keyPath).toBe(SEEDED);
    }
    expect(h.keyReads()).toHaveLength(3);
    expect(h.keyReads().every((r) => r.headers.Authorization !== undefined)).toBe(true);
  });

  it("fresh reads keep the same envelope format and decrypt successfully", async () => {
    const h = harness();
    const first = await h.client.encrypt(DETERMINISTIC, plaintext);
    const second = await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(second.keyVersion).toBe(first.keyVersion);
    expect(second.alg).toBe(first.alg);
    expect(await h.client.decrypt(second)).toEqual(plaintext);
  });

  it("ensureKey creates a missing key once and checks it on each write", async () => {
    const h = harness();
    await h.client.encrypt(SEEDED, plaintext, { ensureKey: true });
    expect(h.creates()).toHaveLength(1);
    await h.client.encrypt(SEEDED, plaintext, { ensureKey: true });
    await h.client.encrypt(SEEDED, plaintext, { ensureKey: true });
    await h.client.encrypt(SEEDED, plaintext);
    expect(h.keyReads()).toHaveLength(4);
    expect(h.keyReads().every((r) => r.headers.Authorization !== undefined)).toBe(true);
    expect(h.creates()).toHaveLength(1);
  });

  it("ensureKey checks an existing key on each write without creating it", async () => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${DETERMINISTIC}`]) });
    for (let i = 0; i < 3; i++) await h.client.encrypt(DETERMINISTIC, plaintext, { ensureKey: true });
    expect(h.keyReads()).toHaveLength(3);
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

  it("only coalesces pending reads for the same network and key", async () => {
    const { promise: keyGate, resolve } = Promise.withResolvers<void>();
    const h = harness({}, { keyGate });
    const calls = [
      () => h.client.encrypt(DETERMINISTIC, plaintext),
      () => h.client.encrypt("agents/other", plaintext),
      () => h.client.encrypt(DETERMINISTIC, plaintext, { networkId: OTHER_NETWORK_ID }),
    ];
    const pending = Promise.all([...calls, ...calls].map((call) => call()));
    try {
      await new Promise(setImmediate);
      expect(h.keyReads()).toHaveLength(3);
    } finally {
      resolve();
      await pending;
    }
  });

  it("does not share a pending read across node origins", async () => {
    let origin = "https://one.test";
    const { promise: keyGate, resolve } = Promise.withResolvers<void>();
    const h = harness({ resolveNode: async () => ({ url: origin, nodeDid: NODE }) }, { keyGate });
    const first = h.client.encrypt(DETERMINISTIC, plaintext);
    let second: Promise<NamedKeyEnvelope> | undefined;
    try {
      await new Promise(setImmediate);
      origin = "https://two.test";
      second = h.client.encrypt(DETERMINISTIC, plaintext);
      await new Promise(setImmediate);
      expect(h.keyReads().map((r) => new URL(r.url).origin)).toEqual(["https://one.test", "https://two.test"]);
    } finally {
      resolve();
      await Promise.all([first, second]);
    }
  });

  it("a pinned descriptor bypasses the cache", async () => {
    const h = harness();
    await h.client.encrypt(DETERMINISTIC, plaintext, { descriptor: descriptor() });
    expect(h.requests).toHaveLength(0);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(1);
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

  it.each([
    ["clearDescriptorCache", (c: NamedKeyClient) => c.clearDescriptorCache()],
    ["refreshNodeInfo", (c: NamedKeyClient) => c.refreshNodeInfo()],
    ["blockKey", (c: NamedKeyClient) => c.blockKey(SEEDED)],
    ["unblockKey", (c: NamedKeyClient) => c.unblockKey(SEEDED)],
    ["createKey", (c: NamedKeyClient) => c.createKey(SEEDED)],
  ] as const)("%s detaches a pending key read before the next write", async (_name, invalidate) => {
    const { promise: keyGate, resolve } = Promise.withResolvers<void>();
    const h = harness({}, { keyGate, existing: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    const first = h.client.encrypt(SEEDED, plaintext);
    let second: Promise<NamedKeyEnvelope> | undefined;
    try {
      await new Promise(setImmediate);
      expect(h.keyReads()).toHaveLength(1);
      h.node.keyGate = undefined;
      await invalidate(h.client);
      second = h.client.encrypt(SEEDED, plaintext);
      await new Promise(setImmediate);
      expect(h.keyReads()).toHaveLength(2);
    } finally {
      resolve();
      await Promise.all([first, second]);
    }
  });
});

describe("typed key failures", () => {
  it("reports a refused unwrap on the named envelope", async () => {
    const h = harness();
    const env = await h.client.encrypt(DETERMINISTIC, plaintext);
    h.node.invokeError = () => text("key_unwrap_failed: nope", 400);
    await expect(h.client.decrypt(env)).rejects.toMatchObject({ code: "KEY_UNWRAP_FAILED" });
  });

  it("reports a blocked key on decrypt", async () => {
    const h = harness();
    const env = await h.client.encrypt("agents/blocked", plaintext);
    await expect(h.client.decrypt(env)).rejects.toMatchObject({ code: "KEY_BLOCKED" });
  });

  it("reports a missing network on decrypt", async () => {
    const h = harness();
    const env = await h.client.encrypt("agents/gone-network", plaintext);
    await expect(h.client.decrypt(env)).rejects.toMatchObject({ code: "NETWORK_NOT_FOUND" });
  });

  it("reports a failed root envelope decrypt", async () => {
    const h = harness({ decryptRoot: async () => ({ ok: false, error: { message: "no" } }) });
    const v1: InlineEncryptedEnvelope = {
      v: 1, networkId: NETWORK_ID, alg: "a", keyVersion: 1,
      encryptedSymmetricKey: "AA==", encryptedSymmetricKeyHash: "h", ciphertext: "AA==",
    };
    await expect(h.client.decrypt(v1)).rejects.toMatchObject({ code: "DECRYPT_FAILED" });
  });

  it("refuses a malformed envelope", async () => {
    const h = harness();
    await expect(h.client.decrypt({ v: 2, keyPath: DETERMINISTIC } as unknown as NamedKeyEnvelope)).rejects.toMatchObject({ code: "INVALID_ENVELOPE" });
  });

  it("reports a failed admin call", async () => {
    const h = harness({}, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    h.node.keyError = () => text("key_not_found: x", 404);
    await expect(h.client.blockKey(SEEDED)).rejects.toBeInstanceOf(NamedKeyError);
  });

  it("reports a local seal failure and allows a fresh write", async () => {
    const h = harness();
    h.crypto.failSeal = 1;
    await expect(h.client.encrypt(DETERMINISTIC, plaintext)).rejects.toThrow("seal failed");
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(2);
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

describe("encryptDescriptorCacheTtlMs: reusing a key descriptor", () => {
  const cached = (ttl: number, state: Partial<NodeState> = {}) => {
    const clock = { now: 1_000 };
    return { clock, ...harness({ encryptDescriptorCacheTtlMs: ttl, now: () => clock.now }, state) };
  };

  it("a run of ensureKey writes to one key reads it once", async () => {
    const h = cached(30_000, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    for (let i = 0; i < 50; i++) await h.client.encrypt(SEEDED, plaintext, { ensureKey: true });
    expect(h.keyReads()).toHaveLength(1);
  });

  it("reads again when the time is up, at most one minute", async () => {
    for (const [ttl, limit] of [[5_000, 5_000], [Infinity, MAX_ENCRYPT_DESCRIPTOR_CACHE_TTL_MS]] as const) {
      const h = cached(ttl);
      await h.client.encrypt(DETERMINISTIC, plaintext);
      h.clock.now += limit - 1;
      await h.client.encrypt(DETERMINISTIC, plaintext);
      expect(h.keyReads()).toHaveLength(1);
      h.clock.now += 1;
      await h.client.encrypt(DETERMINISTIC, plaintext);
      expect(h.keyReads()).toHaveLength(2);
    }
    expect(MAX_ENCRYPT_DESCRIPTOR_CACHE_TTL_MS).toBe(60_000);
  });

  it.each([0, -1, NaN])("is off at %p", async (ttl) => {
    const h = cached(ttl);
    for (let i = 0; i < 2; i++) await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(2);
  });

  it("is separate per network, key, and ensure mode", async () => {
    const h = cached(30_000);
    const calls = [
      () => h.client.encrypt(DETERMINISTIC, plaintext),
      () => h.client.encrypt("agents/other", plaintext),
      () => h.client.encrypt(DETERMINISTIC, plaintext, { networkId: OTHER_NETWORK_ID }),
      () => h.client.encrypt(DETERMINISTIC, plaintext, { ensureKey: true }),
    ];
    for (const call of [...calls, ...calls]) await call();
    expect(h.keyReads()).toHaveLength(4);
  });

  it("a refused key is read again", async () => {
    const h = cached(30_000, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]), blocked: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    await expect(h.client.encrypt(SEEDED, plaintext)).rejects.toMatchObject({ code: "KEY_BLOCKED" });
    h.node.blocked!.clear();
    expect((await h.client.encrypt(SEEDED, plaintext)).keyPath).toBe(SEEDED);
  });

  it.each(["blockKey", "unblockKey", "createKey"] as const)("%s reads the key again", async (change) => {
    const h = cached(30_000, { existing: new Set([`${NETWORK_ID} ${SEEDED}`]) });
    await h.client.encrypt(SEEDED, plaintext);
    await h.client[change](SEEDED);
    await h.client.encrypt(SEEDED, plaintext);
    expect(h.keyReads()).toHaveLength(2);
  });

  it.each(["clearDescriptorCache", "refreshNodeInfo"] as const)("%s reads the key again", async (reset) => {
    const h = cached(30_000);
    await h.client.encrypt(DETERMINISTIC, plaintext);
    h.client[reset]();
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(2);
  });

  it("a failed decrypt under the key reads it again", async () => {
    const h = cached(30_000);
    const envelope = await h.client.encrypt(DETERMINISTIC, plaintext);
    h.node.invokeError = () => text("key_blocked: blocked", 403);
    await expect(h.client.decrypt(envelope)).rejects.toMatchObject({ code: "KEY_BLOCKED" });
    await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(h.keyReads()).toHaveLength(2);
  });

  it("an envelope under a newer key version reads the key again", async () => {
    const h = cached(30_000);
    const envelope = await h.client.encrypt(DETERMINISTIC, plaintext);
    await h.client.decrypt(envelope);
    expect((await h.client.encrypt(DETERMINISTIC, plaintext)).keyVersion).toBe(1);
    h.node.keyVersion = 2;
    await h.client.decrypt({ ...envelope, keyVersion: 2 });
    expect((await h.client.encrypt(DETERMINISTIC, plaintext)).keyVersion).toBe(2);
  });

  it("keeps a bounded number of keys", async () => {
    const h = cached(30_000);
    for (let i = 0; i <= MAX_CACHED_KEY_DESCRIPTORS; i++) await h.client.encrypt(`agents/${i}`, plaintext);
    await h.client.encrypt(`agents/${MAX_CACHED_KEY_DESCRIPTORS}`, plaintext);
    expect(h.keyReads()).toHaveLength(MAX_CACHED_KEY_DESCRIPTORS + 1);
    await h.client.encrypt("agents/0", plaintext);
    expect(h.keyReads()).toHaveLength(MAX_CACHED_KEY_DESCRIPTORS + 2);
  });
});

describe("an envelope's aad", () => {
  const aad = utf8Encode("space:key");
  const gcm = () => harness({ crypto: { ...makeCrypto(), authEncrypt: vaultEncrypt, authDecrypt: vaultDecrypt, authEncryptAsync: aeadEncrypt, authDecryptAsync: aeadDecrypt } });

  it("is authenticated: a changed or removed aad does not decrypt", async () => {
    const h = gcm();
    const envelope = await h.client.encrypt(DETERMINISTIC, plaintext, { aad });
    expect(await h.client.decrypt(envelope)).toEqual(plaintext);
    const { aad: _aad, ...removed } = envelope;
    for (const changed of [{ ...envelope, aad: base64Encode(utf8Encode("space:other")) }, removed]) {
      await expect(h.client.decrypt(changed as NamedKeyEnvelope)).rejects.toMatchObject({ code: "DECRYPT_FAILED" });
    }
  });

  it("a stored envelope sealed without it still decrypts", async () => {
    const h = gcm();
    const envelope = await h.client.encrypt(DETERMINISTIC, plaintext);
    expect(await h.client.decrypt({ ...envelope, aad: base64Encode(aad) })).toEqual(plaintext);
  });
});
