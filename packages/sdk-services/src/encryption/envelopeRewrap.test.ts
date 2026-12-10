import { describe, expect, test } from "bun:test";
import { ErrorCodes, type Result } from "../types";
import {
  ENVELOPE_REWRAP_DEFAULT_ENABLED, isEnvelope, kvEnvelopeRewrapStore, rewrapEnvelopeToV3, rewrapEnvelopesToV3,
  type EnvelopeRewrapCheckpoint, type EnvelopeRewrapStore,
} from "./envelopeRewrap";
import { KEY_WRAP_V2_ALG } from "./keyWrap";
import { KEY_WRAP_V3_ALG } from "./keyWrapV3";
import type { NamedKeyClient, NamedKeyEnvelope } from "./namedKeys";
import type { EncryptionError, InlineEncryptedEnvelope } from "./types";

const NETWORK = "urn:tinycloud:encryption:did:key:z6Mk:default";

function envelope(alg: string, id: string): InlineEncryptedEnvelope {
  return {
    v: 1, networkId: NETWORK, alg, keyVersion: 1, encryptedSymmetricKey: `wrapped-${id}`, encryptedSymmetricKeyHash: `h-${id}`,
    ciphertext: `ct-${id}`,
  } as InlineEncryptedEnvelope;
}

function namedEnvelope(alg: string, id: string, keyPath = "apps/notes"): NamedKeyEnvelope {
  return {
    v: 2, networkId: NETWORK, keyPath, alg, keyVersion: 1, encryptedSymmetricKey: `wrapped-${id}`, encryptedSymmetricKeyHash: `h-${id}`,
    ciphertext: `ct-${id}`,
  };
}

interface Row { value: unknown; etag: number }

/** A store with KV semantics: versioned values, compare-and-swap writes, cursor pages over sorted keys. */
function memoryStore(values: Record<string, unknown>) {
  const rows = new Map<string, Row>(Object.entries(values).map(([key, value]) => [key, { value, etag: 1 }]));
  const hooks: { beforeWrite?: (key: string) => void; failList?: (cursor: string | undefined) => boolean; failWrite?: (key: string) => boolean } = {};
  const writes: string[] = [];
  const store: EnvelopeRewrapStore = {
    async list(cursor, limit) {
      if (hooks.failList?.(cursor)) throw new Error("list failed");
      const keys = [...rows.keys()].sort().filter((key) => cursor === undefined || key > cursor);
      const page = keys.slice(0, limit);
      return { keys: page, ...(keys.length > limit ? { nextCursor: page[page.length - 1] } : {}) };
    },
    async read(key) {
      const row = rows.get(key);
      return row ? { value: row.value, etag: String(row.etag) } : null;
    },
    async write(key, value, etag) {
      hooks.beforeWrite?.(key);
      if (hooks.failWrite?.(key)) throw new Error("write failed");
      const row = rows.get(key);
      if (!row || String(row.etag) !== etag) return false;
      rows.set(key, { value, etag: row.etag + 1 });
      writes.push(key);
      return true;
    },
  };
  return { store, rows, hooks, writes };
}

function memoryCheckpoint(): EnvelopeRewrapCheckpoint & { saved: Array<string | undefined>; value?: string } {
  const checkpoint = {
    saved: [] as Array<string | undefined>,
    value: undefined as string | undefined,
    async load() { return checkpoint.value; },
    async save(cursor: string | undefined) { checkpoint.value = cursor; checkpoint.saved.push(cursor); },
  };
  return checkpoint;
}

function rewrapper() {
  const calls: string[] = [];
  const rewrap = async (env: InlineEncryptedEnvelope | NamedKeyEnvelope): Promise<Result<InlineEncryptedEnvelope | NamedKeyEnvelope, EncryptionError>> => {
    calls.push(env.encryptedSymmetricKey);
    return { ok: true, data: { ...env, alg: KEY_WRAP_V3_ALG, encryptedSymmetricKey: `v3-${env.encryptedSymmetricKey}` } };
  };
  return { rewrap, calls };
}

const algOf = (rows: Map<string, Row>, key: string) => (rows.get(key)!.value as InlineEncryptedEnvelope).alg;

describe("envelope re-wrap job", () => {
  test("on by default; v1 and v2 envelopes become v3, v3 and other values are left; a second run does nothing", async () => {
    expect(ENVELOPE_REWRAP_DEFAULT_ENABLED).toBe(true);
    const { store, rows, writes } = memoryStore({
      a: envelope("x25519-aes256gcm/v1", "a"),
      b: envelope(KEY_WRAP_V2_ALG, "b"),
      c: envelope(KEY_WRAP_V3_ALG, "c"),
      d: { not: "an envelope" },
    });
    const { rewrap, calls } = rewrapper();
    const items: Array<[string, string]> = [];
    const report = await rewrapEnvelopesToV3({ store, rewrap, pageSize: 2, onItem: (key, status) => items.push([key, status]) });
    expect(report).toEqual({ status: "done", scanned: 4, rewrapped: 2, alreadyV3: 1, skipped: 1, conflicts: 0, failed: 0 });
    expect(items).toEqual([["a", "rewrapped"], ["b", "rewrapped"], ["c", "already-v3"], ["d", "skipped"]]);
    for (const key of ["a", "b", "c"]) expect(algOf(rows, key)).toBe(KEY_WRAP_V3_ALG);
    expect(writes).toEqual(["a", "b"]);

    const again = await rewrapEnvelopesToV3({ store, rewrap });
    expect(again).toMatchObject({ status: "done", rewrapped: 0, alreadyV3: 3 });
    expect(calls).toEqual(["wrapped-a", "wrapped-b"]);
    expect(writes).toEqual(["a", "b"]);
  });

  test("enabled: false reads and writes nothing", async () => {
    const { store, writes } = memoryStore({ a: envelope(KEY_WRAP_V2_ALG, "a") });
    const checkpoint = memoryCheckpoint();
    let listed = false;
    const report = await rewrapEnvelopesToV3({
      store: { ...store, list: async (...args) => { listed = true; return store.list(...args); } },
      rewrap: rewrapper().rewrap, checkpoint, enabled: false,
    });
    expect(report.status).toBe("disabled");
    expect(listed).toBe(false);
    expect(writes).toEqual([]);
    expect(checkpoint.saved).toEqual([]);
  });

  test("a restart resumes from the checkpoint and redoes only the unfinished page", async () => {
    const values: Record<string, unknown> = {};
    for (const key of ["a", "b", "c", "d", "e", "f"]) values[key] = envelope(KEY_WRAP_V2_ALG, key);
    const { store, rows, hooks, writes } = memoryStore(values);
    const checkpoint = memoryCheckpoint();
    const { rewrap, calls } = rewrapper();
    // The process dies writing "d": the first page (a, b) and "c" of the second are done.
    hooks.failWrite = (key) => key === "d";
    await expect(rewrapEnvelopesToV3({ store, rewrap, checkpoint, pageSize: 2 })).rejects.toThrow("write failed");
    expect(checkpoint.value).toBe("b");
    expect(algOf(rows, "c")).toBe(KEY_WRAP_V3_ALG);
    expect(algOf(rows, "d")).toBe(KEY_WRAP_V2_ALG);

    hooks.failWrite = undefined;
    const report = await rewrapEnvelopesToV3({ store, rewrap, checkpoint, pageSize: 2 });
    // The second page is redone: "c" is already v3.
    expect(report).toEqual({ status: "done", scanned: 4, rewrapped: 3, alreadyV3: 1, skipped: 0, conflicts: 0, failed: 0 });
    for (const key of Object.keys(values)) expect(algOf(rows, key)).toBe(KEY_WRAP_V3_ALG);
    expect(writes).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(checkpoint.value).toBeUndefined();
    // "d" was opened twice (the failed write and the restart), every other envelope once.
    expect(calls.filter((call) => call === "wrapped-d")).toHaveLength(2);
    expect(calls).toHaveLength(7);
  });

  test("a failed list keeps the checkpoint on the page it could not read", async () => {
    const { store, hooks } = memoryStore({ a: envelope(KEY_WRAP_V2_ALG, "a"), b: envelope(KEY_WRAP_V2_ALG, "b") });
    const checkpoint = memoryCheckpoint();
    hooks.failList = (cursor) => cursor === "a";
    await expect(rewrapEnvelopesToV3({ store, rewrap: rewrapper().rewrap, checkpoint, pageSize: 1 })).rejects.toThrow("list failed");
    expect(checkpoint.value).toBe("a");
    hooks.failList = undefined;
    expect(await rewrapEnvelopesToV3({ store, rewrap: rewrapper().rewrap, checkpoint, pageSize: 1 })).toMatchObject({ status: "done", rewrapped: 1 });
  });

  test("a value changed between read and write is read again and never overwritten", async () => {
    const { store, rows, hooks } = memoryStore({ a: envelope(KEY_WRAP_V2_ALG, "a"), b: envelope(KEY_WRAP_V2_ALG, "b") });
    const replacement = envelope(KEY_WRAP_V3_ALG, "a-new");
    hooks.beforeWrite = (key) => {
      if (key === "a" && rows.get("a")!.value !== replacement) rows.set("a", { value: replacement, etag: 9 });
    };
    const report = await rewrapEnvelopesToV3({ store, rewrap: rewrapper().rewrap });
    expect(report).toMatchObject({ rewrapped: 1, alreadyV3: 1, conflicts: 0 });
    expect(rows.get("a")!.value).toBe(replacement);
  });

  test("a value that keeps changing is reported as a conflict and left as it is", async () => {
    const { store, rows, hooks } = memoryStore({ a: envelope(KEY_WRAP_V2_ALG, "a") });
    hooks.beforeWrite = () => { const row = rows.get("a")!; rows.set("a", { value: row.value, etag: row.etag + 1 }); };
    const report = await rewrapEnvelopesToV3({ store, rewrap: rewrapper().rewrap });
    expect(report).toMatchObject({ status: "done", conflicts: 1, rewrapped: 0 });
    expect(algOf(rows, "a")).toBe(KEY_WRAP_V2_ALG);
  });

  test("an envelope that does not re-encrypt is left as it is, checkpoint does not advance, and the run continues", async () => {
    const { store, rows } = memoryStore({ a: envelope(KEY_WRAP_V2_ALG, "a"), b: envelope(KEY_WRAP_V2_ALG, "b"), c: envelope(KEY_WRAP_V2_ALG, "c") });
    const checkpoint = memoryCheckpoint();
    const { rewrap } = rewrapper();
    const report = await rewrapEnvelopesToV3({
      store,
      checkpoint,
      pageSize: 2,
      rewrap: async (env) => {
        if (env.encryptedSymmetricKey === "wrapped-a") return { ok: false, error: { code: "NETWORK_NOT_FOUND" } as unknown as EncryptionError };
        return rewrap(env);
      },
    });
    expect(report).toMatchObject({ rewrapped: 2, failed: 1 });
    expect(algOf(rows, "a")).toBe(KEY_WRAP_V2_ALG);
    expect(algOf(rows, "b")).toBe(KEY_WRAP_V3_ALG);
    expect(algOf(rows, "c")).toBe(KEY_WRAP_V3_ALG);
    expect(checkpoint.saved).toEqual([]);
  });

  test("a conflict keeps the checkpoint on or before the conflicted page", async () => {
    const { store, rows, hooks } = memoryStore({ a: envelope(KEY_WRAP_V2_ALG, "a"), b: envelope(KEY_WRAP_V2_ALG, "b"), c: envelope(KEY_WRAP_V2_ALG, "c") });
    const checkpoint = memoryCheckpoint();
    hooks.beforeWrite = (key) => {
      if (key === "b") {
        const row = rows.get("b")!;
        rows.set("b", { value: row.value, etag: row.etag + 1 });
      }
    };
    const report = await rewrapEnvelopesToV3({ store, checkpoint, pageSize: 1, rewrap: rewrapper().rewrap });
    expect(report).toMatchObject({ status: "done", rewrapped: 2, conflicts: 1 });
    expect(checkpoint.saved).toEqual(["a"]);
  });

  test("an abort stops the run without moving the checkpoint past the page", async () => {
    const { store } = memoryStore({ a: envelope(KEY_WRAP_V2_ALG, "a"), b: envelope(KEY_WRAP_V2_ALG, "b") });
    const checkpoint = memoryCheckpoint();
    const controller = new AbortController();
    const report = await rewrapEnvelopesToV3({
      store, checkpoint, signal: controller.signal, pageSize: 10,
      rewrap: rewrapper().rewrap, onItem: () => controller.abort(),
    });
    expect(report).toMatchObject({ status: "stopped", rewrapped: 1 });
    expect(checkpoint.saved).toEqual([]);
  });

  test("a stored value wrapping the envelope is rewritten through envelopeOf/withEnvelope", async () => {
    const { store, rows } = memoryStore({ a: { kind: "entry", envelope: envelope(KEY_WRAP_V2_ALG, "a") } });
    await rewrapEnvelopesToV3({
      store, rewrap: rewrapper().rewrap,
      envelopeOf: (value) => (value as { envelope: InlineEncryptedEnvelope | NamedKeyEnvelope }).envelope,
      withEnvelope: (value, env) => ({ ...(value as object), envelope: env }),
    });
    const value = rows.get("a")!.value as { kind: string; envelope: InlineEncryptedEnvelope };
    expect(value.kind).toBe("entry");
    expect(value.envelope.alg).toBe(KEY_WRAP_V3_ALG);
  });

  test("isEnvelope accepts root v1 without keyPath and v2 with non-empty keyPath, and rejects v1 with keyPath", () => {
    expect(isEnvelope(envelope(KEY_WRAP_V2_ALG, "root"))).toBe(true);
    expect(isEnvelope(namedEnvelope(KEY_WRAP_V2_ALG, "named"))).toBe(true);
    expect(isEnvelope({ ...envelope(KEY_WRAP_V2_ALG, "bad"), keyPath: "apps/notes" })).toBe(false);
    expect(isEnvelope({ ...namedEnvelope(KEY_WRAP_V2_ALG, "bad"), keyPath: "" })).toBe(false);
  });
});

describe("rewrapEnvelopeToV3", () => {
  test("re-encrypts root v1 plaintext with aad and metadata without keyPath, and wipes it", async () => {
    const plaintext = new Uint8Array([1, 2, 3]);
    const seen: unknown[] = [];
    const service = {
      decryptEnvelope: async () => ({ ok: true as const, data: plaintext }),
      encryptToNetwork: async (networkId: string, bytes: Uint8Array, options?: unknown) => {
        seen.push(networkId, [...bytes], options);
        return { ok: true as const, data: envelope(KEY_WRAP_V3_ALG, "new") };
      },
    };
    const source = { ...envelope(KEY_WRAP_V2_ALG, "old"), aad: "BAU=", metadata: { m: "1" } };
    const result = await rewrapEnvelopeToV3(service, source, { delegationCid: "x" } as never);
    expect(result.ok).toBe(true);
    expect(seen[0]).toBe(NETWORK);
    expect(seen[1]).toEqual([1, 2, 3]);
    expect(seen[2]).toEqual({ aad: new Uint8Array([4, 5]), metadata: { m: "1" } });
    expect([...plaintext]).toEqual([0, 0, 0]);
  });

  test("rejects v1 envelope with keyPath as INVALID_ENVELOPE", async () => {
    let called = false;
    const service = {
      decryptEnvelope: async () => { called = true; throw new Error("unreachable"); },
      encryptToNetwork: async () => { called = true; throw new Error("unreachable"); },
    };
    const malformed = { ...envelope(KEY_WRAP_V2_ALG, "bad"), keyPath: "apps/notes" };
    const result = await rewrapEnvelopeToV3(service, malformed, { proofs: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INVALID_ENVELOPE");
    expect(called).toBe(false);
  });

  test("rejects v2 named-key envelope without namedKeys with INVALID_INPUT", async () => {
    let called = false;
    const service = {
      decryptEnvelope: async () => { called = true; throw new Error("unreachable"); },
      encryptToNetwork: async () => { called = true; throw new Error("unreachable"); },
    };
    const result = await rewrapEnvelopeToV3(service, namedEnvelope(KEY_WRAP_V2_ALG, "k"), { proofs: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INVALID_INPUT");
    expect(called).toBe(false);
  });

  test("re-wraps v2 named-key envelope through namedKeys as v2 and wipes plaintext", async () => {
    const plaintext = new Uint8Array([9, 8, 7]);
    const calls: unknown[] = [];
    const service = {
      decryptEnvelope: async () => { throw new Error("root decrypt unreachable"); },
      encryptToNetwork: async () => { throw new Error("root encrypt unreachable"); },
    };
    const namedKeys: Pick<NamedKeyClient, "decrypt" | "encrypt"> = {
      decrypt: async (env) => {
        calls.push(["decrypt", env]);
        return plaintext;
      },
      encrypt: async (keyPath, bytes, options) => {
        calls.push(["encrypt", keyPath, [...bytes], options]);
        return namedEnvelope(KEY_WRAP_V3_ALG, "new", keyPath);
      },
    };
    const source: NamedKeyEnvelope = { ...namedEnvelope(KEY_WRAP_V2_ALG, "old", "apps/notes"), aad: "BAU=", metadata: { m: "1" } };
    const result = await rewrapEnvelopeToV3(service, source, { proofs: [] }, namedKeys);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.v).toBe(2);
      expect(result.data.keyPath).toBe("apps/notes");
      expect(result.data.alg).toBe(KEY_WRAP_V3_ALG);
    }
    expect(calls).toEqual([
      ["decrypt", source],
      ["encrypt", "apps/notes", [9, 8, 7], { networkId: NETWORK, aad: new Uint8Array([4, 5]), metadata: { m: "1" } }],
    ]);
    expect([...plaintext]).toEqual([0, 0, 0]);
  });

  test("a failed decrypt is returned and nothing is encrypted", async () => {
    let encrypted = false;
    const failure = { ok: false as const, error: { code: "ACCESS_DENIED" } as unknown as EncryptionError };
    const result = await rewrapEnvelopeToV3({
      decryptEnvelope: async () => failure,
      encryptToNetwork: async () => { encrypted = true; throw new Error("unreachable"); },
    }, envelope(KEY_WRAP_V2_ALG, "a"), {} as never);
    expect(result).toBe(failure);
    expect(encrypted).toBe(false);
  });
});

describe("kvEnvelopeRewrapStore", () => {
  const failure = (code: string) => ({ ok: false as const, error: { code } });

  test("pages, reads with ETags and writes with ifMatch", async () => {
    const calls: unknown[] = [];
    const store = kvEnvelopeRewrapStore({
      list: async (options) => { calls.push(["list", options]); return { ok: true, data: { keys: ["a"], truncated: true, nextCursor: "n" } }; },
      get: async (key, options) => { calls.push(["get", key, options]); return { ok: true, data: { data: { v: 1 }, headers: { etag: "\"e1\"" } } }; },
      put: async (key, value, options) => { calls.push(["put", key, value, options]); return { ok: true, data: undefined }; },
    }, "vault/");
    expect(await store.list(undefined, 5)).toEqual({ keys: ["a"], nextCursor: "n" });
    expect(await store.read("a")).toEqual({ value: { v: 1 }, etag: "\"e1\"" });
    expect(await store.write("a", { v: 2 }, "\"e1\"")).toBe(true);
    expect(calls).toEqual([
      ["list", { prefix: "vault/", limit: 5, source: "network" }],
      ["get", "a", { prefix: "vault/", source: "network" }],
      ["put", "a", { v: 2 }, { prefix: "vault/", ifMatch: "\"e1\"" }],
    ]);
  });

  test("a missing key reads as gone, a precondition failure as not written, other errors throw", async () => {
    const store = kvEnvelopeRewrapStore({
      list: async () => failure("NETWORK_ERROR"),
      get: async (key) => failure(key === "gone" ? ErrorCodes.KV_NOT_FOUND : "NETWORK_ERROR"),
      put: async (key) => failure(key === "moved" ? ErrorCodes.KV_PRECONDITION_FAILED : "NETWORK_ERROR"),
    });
    expect(await store.read("gone")).toBeNull();
    await expect(store.read("other")).rejects.toThrow("KV read failed");
    expect(await store.write("moved", {}, "e")).toBe(false);
    await expect(store.write("other", {}, "e")).rejects.toThrow("KV write failed");
    await expect(store.list(undefined, 1)).rejects.toThrow("KV list failed");
  });
});
