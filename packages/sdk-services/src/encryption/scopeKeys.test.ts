/** Scope keys: one unwrap per scope and epoch, the scope's boundaries, and when keys leave memory. */
import { describe, expect, test } from "bun:test";

import { BINARY_ENVELOPE_OVERHEAD, readBinaryEnvelope } from "./binaryEnvelope";
import { utf8Encode } from "./canonical";
import { MAX_SCOPE_KEY_TTL_MS, ScopeKeyCache, generateScopeKey, type EncryptionScope, type ScopeKeyCacheConfig } from "./scopeKeys";

const SCOPE: EncryptionScope = {
  spaceId: "tinycloud:pkh:eip155:1:0xabc:applications",
  prefix: "xyz.tinycloud.notes/",
  authority: "bafyOwner",
};
const PATH = "xyz.tinycloud.notes/one";
const PLAINTEXT = utf8Encode("a note");

/** A cache whose keys depend on the epoch only, as one wrapped key read by every authority would. */
function make(config: Partial<ScopeKeyCacheConfig> = {}) {
  const unwraps: Array<{ authority: string; prefix: string; epoch: number }> = [];
  const state = { now: 0 };
  const cache = new ScopeKeyCache({
    now: () => state.now,
    unwrapKey: async ({ authority, prefix }, epoch) => {
      unwraps.push({ authority, prefix, epoch });
      return new Uint8Array(32).fill(epoch);
    },
    ...config,
  });
  return { cache, unwraps, state };
}

const codeOf = (promise: Promise<unknown>) => promise.then(() => "ok", (error) => (error as { code?: string }).code);

describe("one unwrap per scope and epoch", () => {
  test("500 records take one unwrap", async () => {
    const { cache, unwraps } = make();
    const sealed = await Promise.all(Array.from({ length: 500 }, (_, i) => cache.seal(SCOPE, 1, `${PATH}/${i}`, utf8Encode(`note ${i}`))));
    const opened = await Promise.all(sealed.map((bytes, i) => cache.open(SCOPE, `${PATH}/${i}`, bytes)));
    expect(new TextDecoder().decode(opened[499])).toBe("note 499");
    expect(unwraps).toHaveLength(1);
    expect(sealed[0]!.length).toBe(6 + BINARY_ENVELOPE_OVERHEAD);
  });

  test("after a rotation each record opens under the epoch that sealed it", async () => {
    const { cache, unwraps } = make();
    const before = await cache.seal(SCOPE, 1, PATH, PLAINTEXT);
    const after = await cache.seal(SCOPE, 2, PATH, PLAINTEXT);
    expect([before, after].map((bytes) => readBinaryEnvelope(bytes).epoch)).toEqual([1, 2]);
    for (const bytes of [before, after]) expect(await cache.open(SCOPE, PATH, bytes)).toEqual(PLAINTEXT);
    expect(unwraps.map(({ epoch }) => epoch)).toEqual([1, 2]);
  });

  test("a failed unwrap is not kept", async () => {
    let fail = true;
    const { cache } = make({
      unwrapKey: async () => {
        if (fail) throw new Error("node unavailable");
        return new Uint8Array(32);
      },
    });
    await expect(cache.seal(SCOPE, 1, PATH, PLAINTEXT)).rejects.toThrow("node unavailable");
    fail = false;
    expect(await codeOf(cache.seal(SCOPE, 1, PATH, PLAINTEXT))).toBe("ok");
  });

  test("a key of another length is refused", async () => {
    const { cache } = make({ unwrapKey: async () => new Uint8Array(16) });
    expect(await codeOf(cache.seal(SCOPE, 1, PATH, PLAINTEXT))).toBe("KEY_INVALID");
  });

  test("AAD is bound", async () => {
    const { cache } = make();
    const bytes = await cache.seal(SCOPE, 1, PATH, PLAINTEXT, { aad: utf8Encode("a") });
    expect(await cache.open(SCOPE, PATH, bytes, { aad: utf8Encode("a") })).toEqual(PLAINTEXT);
    expect(await codeOf(cache.open(SCOPE, PATH, bytes, { aad: utf8Encode("b") }))).toBe("DECRYPT_FAILED");
    expect(await codeOf(cache.open(SCOPE, PATH, bytes))).toBe("DECRYPT_FAILED");
    expect(await codeOf(cache.open(SCOPE, PATH, utf8Encode("{}")))).toBe("INVALID_ENVELOPE");
  });
});

describe("a scope's boundaries", () => {
  test("each authority, space and prefix unwraps its own key", async () => {
    const { cache, unwraps } = make();
    await cache.seal(SCOPE, 1, PATH, PLAINTEXT);
    await cache.seal({ ...SCOPE, authority: "bafyDelegate" }, 1, PATH, PLAINTEXT);
    await cache.seal({ ...SCOPE, spaceId: `${SCOPE.spaceId}2` }, 1, PATH, PLAINTEXT);
    await cache.seal({ ...SCOPE, prefix: "xyz.tinycloud.notes/sub/" }, 1, "xyz.tinycloud.notes/sub/one", PLAINTEXT);
    expect(unwraps).toHaveLength(4);
  });

  test("two authorities over the same records read each other's", async () => {
    const { cache } = make();
    const bytes = await cache.seal(SCOPE, 1, PATH, PLAINTEXT);
    expect(await cache.open({ ...SCOPE, authority: "bafyDelegate" }, PATH, bytes)).toEqual(PLAINTEXT);
  });

  test("a record does not open in another space or prefix, or at another path", async () => {
    const { cache } = make();
    const path = "xyz.tinycloud.notes/sub/one";
    const bytes = await cache.seal(SCOPE, 1, path, PLAINTEXT);
    expect(await codeOf(cache.open({ ...SCOPE, spaceId: `${SCOPE.spaceId}2` }, path, bytes))).toBe("DECRYPT_FAILED");
    expect(await codeOf(cache.open({ ...SCOPE, prefix: "xyz.tinycloud.notes/sub/" }, path, bytes))).toBe("DECRYPT_FAILED");
    expect(await codeOf(cache.open(SCOPE, `${path}2`, bytes))).toBe("DECRYPT_FAILED");
  });

  const secretsSpace = "tinycloud:pkh:eip155:1:0xabc:secrets";
  for (const [name, scope, path] of [
    ["a secrets prefix", { prefix: "secrets/" }, "secrets/one"],
    ["a vault secrets prefix", { prefix: "vault/secrets/" }, "vault/secrets/one"],
    ["a secrets path", { prefix: "vault/" }, "vault/secrets/one"],
    ["the secrets space", { spaceId: secretsSpace }, PATH],
    ["a path outside the prefix", {}, "xyz.tinycloud.chat/one"],
    ["a sibling that only shares the prefix text", { prefix: "xyz.tinycloud.notes" }, "xyz.tinycloud.notes2/one"],
    ["the whole space", { prefix: "" }, "one"],
    ["the root prefix", { prefix: "/" }, "/one"],
    ["a relative path", {}, "xyz.tinycloud.notes/../secret"],
    ["the prefix itself", {}, "xyz.tinycloud.notes/"],
    ["no authority", { authority: "" }, PATH],
  ] as ReadonlyArray<[string, Partial<EncryptionScope>, string]>) {
    test(`${name} has no scope key`, async () => {
      const { cache, unwraps } = make();
      expect(await codeOf(cache.seal({ ...SCOPE, ...scope }, 1, path, PLAINTEXT))).toBe("SCOPE_NOT_ALLOWED");
      expect(await codeOf(cache.open({ ...SCOPE, ...scope }, path, new Uint8Array(100)))).toBe("SCOPE_NOT_ALLOWED");
      expect(unwraps).toEqual([]);
    });
  }
});

describe("when keys leave memory", () => {
  test("at the end of the configured time, at most an hour", async () => {
    for (const [ttlMs, limit] of [[undefined, 15 * 60_000], [1000, 1000], [Infinity, MAX_SCOPE_KEY_TTL_MS]] as const) {
      const { cache, unwraps, state } = make(ttlMs === undefined ? {} : { ttlMs });
      await cache.seal(SCOPE, 1, PATH, PLAINTEXT);
      state.now = limit - 1;
      await cache.seal(SCOPE, 1, PATH, PLAINTEXT);
      expect(unwraps).toHaveLength(1);
      state.now = limit;
      await cache.seal(SCOPE, 1, PATH, PLAINTEXT);
      expect(unwraps).toHaveLength(2);
    }
  });

  test("the least recently used goes first", async () => {
    const { cache, unwraps } = make({ maxKeys: 2 });
    for (const epoch of [1, 2, 1, 3, 1, 2]) await cache.seal(SCOPE, epoch, PATH, PLAINTEXT);
    expect(unwraps.map(({ epoch }) => epoch)).toEqual([1, 2, 3, 2]);
  });

  test("more scopes at once than the cache holds all get their own key", async () => {
    const { cache } = make({ maxKeys: 1 });
    const epochs = [1, 2, 3, 4, 1, 2, 3, 4];
    const sealed = await Promise.all(epochs.map((epoch) => cache.seal(SCOPE, epoch, PATH, PLAINTEXT)));
    const { cache: reader } = make();
    for (const bytes of sealed) expect(await reader.open(SCOPE, PATH, bytes)).toEqual(PLAINTEXT);
  });

  test("forget drops one scope, clear drops all", async () => {
    const other = { ...SCOPE, authority: "bafyOther" };
    const { cache, unwraps } = make();
    await cache.seal(SCOPE, 1, PATH, PLAINTEXT);
    await cache.seal(other, 1, PATH, PLAINTEXT);
    cache.forget(SCOPE);
    await cache.seal(other, 1, PATH, PLAINTEXT);
    expect(unwraps).toHaveLength(2);
    await cache.seal(SCOPE, 1, PATH, PLAINTEXT);
    expect(unwraps).toHaveLength(3);
    cache.clear();
    await cache.seal(other, 1, PATH, PLAINTEXT);
    expect(unwraps).toHaveLength(4);
  });

  test("a key still being unwrapped when the cache is cleared is not used", async () => {
    let release!: (key: Uint8Array) => void;
    const { cache } = make({ unwrapKey: () => new Promise((resolve) => { release = resolve; }) });
    const pending = cache.seal(SCOPE, 1, PATH, PLAINTEXT);
    cache.clear();
    release(new Uint8Array(32));
    expect(await codeOf(pending)).toBe("CACHE_CLEARED");
  });
});

test("a new scope key is 32 random bytes", () => {
  const [a, b] = [generateScopeKey(), generateScopeKey()];
  expect(a).toHaveLength(32);
  expect(a).not.toEqual(b);
});
