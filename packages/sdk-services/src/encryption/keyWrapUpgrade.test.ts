import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { gcm } from "@noble/ciphers/aes";
import { x25519 } from "@noble/curves/ed25519";
import { randomBytes } from "@noble/hashes/utils";
import { KEY_WRAP_V2_ALG, isKeyWrapV3, sealKeyV2, type KeyWrapContext } from "./keyWrap";
import {
  KEY_WRAP_V3_ALG, keyWrapV3KemPublicKey, sealKeyV3,
} from "./keyWrapV3";
import {
  KEY_WRAP_V1_ALG, KEY_WRAP_V3_UPGRADE_DEFAULT_ENABLED, openStoredKeyWrap, rewrapKeyToV3, upgradeKeyWrapToV3,
  type KeyWrapStore, type StoredKeyWrap,
} from "./keyWrapUpgrade";

const owner = { x25519PrivateKey: new Uint8Array(32).fill(3), kemSeed: new Uint8Array(64).fill(5) };
const ownerPublic = { x25519PublicKey: x25519.getPublicKey(owner.x25519PrivateKey), kemPublicKey: keyWrapV3KemPublicKey(owner.kemSeed) };
const other = { x25519PrivateKey: new Uint8Array(32).fill(4), kemSeed: new Uint8Array(64).fill(6) };
const context: KeyWrapContext = { purpose: "network-key", networkId: "", keyPath: "share/upgrade", keyVersion: 1, metadata: { contentType: "text/plain" } };
const key = new Uint8Array(32).fill(0x5a);

/** A legacy v1 wrap, built as the old format was: ephemeral || 0x01 || nonce || AES-256-GCM under the raw X25519 secret. */
function sealV1(recipientPublicKey: Uint8Array, plaintext: Uint8Array): Uint8Array {
  const ephemeral = randomBytes(32);
  const shared = x25519.getSharedSecret(ephemeral, recipientPublicKey);
  const nonce = randomBytes(12);
  const sealed = gcm(shared, nonce).encrypt(plaintext);
  return new Uint8Array([...x25519.getPublicKey(ephemeral), 1, ...nonce, ...sealed]);
}
const v1 = (): StoredKeyWrap => ({ alg: KEY_WRAP_V1_ALG, wrapped: sealV1(ownerPublic.x25519PublicKey, key) });
const v2 = (): StoredKeyWrap => ({ alg: KEY_WRAP_V2_ALG, wrapped: sealKeyV2(ownerPublic.x25519PublicKey, key, context) });

/** An in-memory store that records every call and can fail one step, as a crash there would. */
function memoryStore(primary: StoredKeyWrap, options: { failAt?: "stage" | "commit"; readBackCorrupt?: boolean } = {}) {
  const state: { primary: StoredKeyWrap; staged: StoredKeyWrap | null } = { primary, staged: null };
  const calls: string[] = [];
  let failAt = options.failAt;
  const copy = (wrap: StoredKeyWrap) => ({ alg: wrap.alg, wrapped: new Uint8Array(wrap.wrapped) });
  const same = (a: StoredKeyWrap, b: StoredKeyWrap) => a.alg === b.alg && Buffer.from(a.wrapped).equals(Buffer.from(b.wrapped));
  const store: KeyWrapStore = {
    async read() {
      calls.push("read");
      const staged = state.staged ? copy(state.staged) : null;
      if (staged && options.readBackCorrupt) staged.wrapped[staged.wrapped.length - 1]! ^= 1;
      return { primary: copy(state.primary), staged };
    },
    async stage(next) {
      calls.push("stage");
      if (failAt === "stage") { failAt = undefined; throw new Error("crash during stage"); }
      state.staged = copy(next);
    },
    async commit(expected, next) {
      calls.push("commit");
      if (failAt === "commit") { failAt = undefined; throw new Error("crash before commit"); }
      if (!same(state.primary, expected)) return false;
      state.primary = copy(next); state.staged = null;
      return true;
    },
    async discardStaged() { calls.push("discard"); state.staged = null; },
  };
  return { store, state, calls };
}
const opens = (wrap: StoredKeyWrap) => openStoredKeyWrap(owner, wrap, context);

describe("on by default, with a switch", () => {
  test("the default is on: an upgrade without enabled runs", async () => {
    expect(KEY_WRAP_V3_UPGRADE_DEFAULT_ENABLED).toBe(true);
    const { store, state } = memoryStore(v1());
    expect(await upgradeKeyWrapToV3({ store, context, recipient: owner })).toEqual({ status: "upgraded" });
    expect(state.primary.alg).toBe(KEY_WRAP_V3_ALG);
  });

  test("nothing is read or written when enabled is given and not exactly true", async () => {
    for (const enabled of [false, "true" as never, 1 as never]) {
      const { store, state, calls } = memoryStore(v1());
      const before = state.primary;
      expect(await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled })).toEqual({ status: "disabled" });
      expect(calls).toEqual([]);
      expect(state.primary).toBe(before);
    }
  });
});

describe("upgrade", () => {
  for (const [name, make] of [["v1", v1], ["v2", v2]] as const) {
    test(`a ${name} wrap becomes a v3 wrap of the same key; running again does nothing`, async () => {
      const { store, state, calls } = memoryStore(make());
      expect(await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).toEqual({ status: "upgraded" });
      expect(state.primary.alg).toBe(KEY_WRAP_V3_ALG);
      expect(isKeyWrapV3(state.primary.wrapped)).toBe(true);
      expect(state.staged).toBeNull();
      expect(opens(state.primary)).toEqual(key);
      const upgraded = state.primary;
      calls.length = 0;
      expect(await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).toEqual({ status: "already-v3" });
      expect(calls).toEqual(["read"]);
      expect(state.primary).toBe(upgraded);
    });
  }

  test("a wrap that does not open (wrong owner or wrong context) is left alone and nothing is staged", async () => {
    for (const [recipient, ctx] of [[other, context], [owner, { ...context, keyPath: "share/elsewhere" }]] as const) {
      const { store, state, calls } = memoryStore(v2());
      const before = state.primary;
      expect((await upgradeKeyWrapToV3({ store, context: ctx, recipient, enabled: true })).status).toBe("failed");
      expect(state.primary).toBe(before);
      expect(state.staged).toBeNull();
      expect(calls).toEqual(["read"]);
    }
  });

  test("a v2 declaration on v1 bytes (or the reverse) is refused, never guessed", async () => {
    const { store, state } = memoryStore({ alg: KEY_WRAP_V2_ALG, wrapped: v1().wrapped });
    expect((await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).status).toBe("failed");
    expect(state.primary.alg).toBe(KEY_WRAP_V2_ALG);
    expect(() => openStoredKeyWrap(owner, { alg: KEY_WRAP_V1_ALG, wrapped: v2().wrapped }, context)).toThrow();
    expect(() => openStoredKeyWrap(owner, { alg: "x25519-aes256gcm/v9" as never, wrapped: v2().wrapped }, context)).toThrow("Unsupported key wrap algorithm");
  });

  test("rewrapKeyToV3 is pure, refuses a v3 input, and its result opens to the same key", () => {
    const wrap = v2();
    const next = rewrapKeyToV3(owner, wrap, context);
    expect(next.alg).toBe(KEY_WRAP_V3_ALG);
    expect(opens(next)).toEqual(key);
    expect(() => rewrapKeyToV3(owner, next, context)).toThrow("Already v3");
  });
});

describe("crash safety", () => {
  test("a crash after staging leaves the old wrap in use; the next run reuses the staged wrap and finishes", async () => {
    const { store, state, calls } = memoryStore(v1(), { failAt: "commit" });
    const before = state.primary;
    await expect(upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).rejects.toThrow("crash before commit");
    expect(state.primary).toBe(before);
    expect(opens(state.primary)).toEqual(key);
    const staged = state.staged!;
    expect(staged.alg).toBe(KEY_WRAP_V3_ALG);
    calls.length = 0;
    expect(await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).toEqual({ status: "upgraded" });
    expect(calls).not.toContain("stage");
    expect(Buffer.from(state.primary.wrapped).equals(Buffer.from(staged.wrapped))).toBe(true);
    expect(opens(state.primary)).toEqual(key);
  });

  test("a crash while staging leaves the old wrap in use; the next run redoes it", async () => {
    const { store, state } = memoryStore(v2(), { failAt: "stage" });
    const before = state.primary;
    await expect(upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).rejects.toThrow("crash during stage");
    expect(state.primary).toBe(before);
    expect(await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).toEqual({ status: "upgraded" });
    expect(opens(state.primary)).toEqual(key);
  });

  test("a staged wrap that does not verify (garbage, another key, another owner) is discarded and redone", async () => {
    const otherKey = new Uint8Array(32).fill(1);
    const otherOwner = { x25519PublicKey: x25519.getPublicKey(other.x25519PrivateKey), kemPublicKey: keyWrapV3KemPublicKey(other.kemSeed) };
    for (const staged of [
      { alg: KEY_WRAP_V3_ALG, wrapped: new Uint8Array([84, 67, 87, 51, 0, 0, 0, 1, 0]) },
      { alg: KEY_WRAP_V3_ALG, wrapped: sealKeyV3(ownerPublic, otherKey, context) },
      { alg: KEY_WRAP_V3_ALG, wrapped: sealKeyV3(otherOwner, key, context) },
      { alg: KEY_WRAP_V2_ALG, wrapped: sealKeyV2(ownerPublic.x25519PublicKey, key, context) },
    ] as StoredKeyWrap[]) {
      const { store, state, calls } = memoryStore(v1());
      state.staged = staged;
      expect(await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).toEqual({ status: "upgraded" });
      expect(calls).toContain("discard");
      expect(calls).toContain("stage");
      expect(opens(state.primary)).toEqual(key);
    }
  });

  test("a staged wrap that reads back changed is never committed", async () => {
    const { store, state, calls } = memoryStore(v2(), { readBackCorrupt: true });
    const before = state.primary;
    expect((await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).status).toBe("failed");
    expect(calls).not.toContain("commit");
    expect(state.primary).toBe(before);
  });

  test("a primary that changed meanwhile is not replaced (compare-and-swap)", async () => {
    const { store, state } = memoryStore(v2());
    const commit = store.commit.bind(store);
    const replaced = v2();
    store.commit = async (expected, next) => { state.primary = replaced; return commit(expected, next); };
    expect(await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).toEqual({ status: "conflict", reason: "the stored wrap changed" });
    expect(state.primary).toBe(replaced);
  });
});

/** A KeyWrapStore over a real SQLite table: commit is one UPDATE that matches the expected primary (compare-and-swap). */
function sqliteStore(db: Database, id: string, hooks: { beforeCommit?: () => void } = {}): KeyWrapStore {
  const row = () => db.query("SELECT primary_alg, primary_wrap, staged_alg, staged_wrap FROM key_wraps WHERE id = ?").get(id) as
    { primary_alg: string; primary_wrap: Uint8Array; staged_alg: string | null; staged_wrap: Uint8Array | null };
  return {
    async read() {
      const value = row();
      return {
        primary: { alg: value.primary_alg as StoredKeyWrap["alg"], wrapped: new Uint8Array(value.primary_wrap) },
        staged: value.staged_alg && value.staged_wrap ? { alg: value.staged_alg as StoredKeyWrap["alg"], wrapped: new Uint8Array(value.staged_wrap) } : null,
      };
    },
    async stage(next) { db.query("UPDATE key_wraps SET staged_alg = ?, staged_wrap = ? WHERE id = ?").run(next.alg, next.wrapped, id); },
    async commit(expected, next) {
      hooks.beforeCommit?.();
      const result = db.query(`UPDATE key_wraps SET primary_alg = ?, primary_wrap = ?, staged_alg = NULL, staged_wrap = NULL
        WHERE id = ? AND primary_alg = ? AND primary_wrap = ?`).run(next.alg, next.wrapped, id, expected.alg, expected.wrapped);
      return result.changes === 1;
    },
    async discardStaged() { db.query("UPDATE key_wraps SET staged_alg = NULL, staged_wrap = NULL WHERE id = ?").run(id); },
  };
}

describe("integration: SQLite store", () => {
  function database(wraps: Record<string, StoredKeyWrap>) {
    const db = new Database(":memory:");
    db.run("CREATE TABLE key_wraps (id TEXT PRIMARY KEY, primary_alg TEXT NOT NULL, primary_wrap BLOB NOT NULL, staged_alg TEXT, staged_wrap BLOB)");
    for (const [id, wrap] of Object.entries(wraps)) db.query("INSERT INTO key_wraps (id, primary_alg, primary_wrap) VALUES (?, ?, ?)").run(id, wrap.alg, wrap.wrapped);
    return db;
  }

  test("v1 and v2 rows upgrade; a crash mid-way and a second run converge; every row still opens", async () => {
    const db = database({ a: v1(), b: v2(), c: v2() });
    // Row b crashes just before its commit (the process dies after staging).
    let crash = true;
    const results: Record<string, string> = {};
    for (const id of ["a", "b", "c"]) {
      const store = sqliteStore(db, id, { beforeCommit: () => { if (id === "b" && crash) { crash = false; throw new Error("killed"); } } });
      try { results[id] = (await upgradeKeyWrapToV3({ store, context, recipient: owner, enabled: true })).status; }
      catch { results[id] = "crashed"; }
    }
    expect(results).toEqual({ a: "upgraded", b: "crashed", c: "upgraded" });
    const crashed = await sqliteStore(db, "b").read();
    expect(crashed.primary.alg).toBe(KEY_WRAP_V2_ALG);
    expect(opens(crashed.primary)).toEqual(key);
    expect(crashed.staged?.alg).toBe(KEY_WRAP_V3_ALG);

    for (const id of ["a", "b", "c"]) results[id] = (await upgradeKeyWrapToV3({ store: sqliteStore(db, id), context, recipient: owner, enabled: true })).status;
    expect(results).toEqual({ a: "already-v3", b: "upgraded", c: "already-v3" });
    for (const id of ["a", "b", "c"]) {
      const value = await sqliteStore(db, id).read();
      expect(value.primary.alg).toBe(KEY_WRAP_V3_ALG);
      expect(value.staged).toBeNull();
      expect(opens(value.primary)).toEqual(key);
    }
    db.close();
  });

  test("two upgraders racing on one row: one wins, the other reports a conflict or nothing to do, and the row opens", async () => {
    const db = database({ a: v2() });
    const results = await Promise.all([0, 1].map(() => upgradeKeyWrapToV3({ store: sqliteStore(db, "a"), context, recipient: owner, enabled: true })));
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toContain("upgraded");
    for (const status of statuses) expect(["upgraded", "conflict", "already-v3"]).toContain(status);
    const value = await sqliteStore(db, "a").read();
    expect(value.primary.alg).toBe(KEY_WRAP_V3_ALG);
    expect(opens(value.primary)).toEqual(key);
    db.close();
  });

  test("disabled: the table is not touched", async () => {
    const db = database({ a: v1() });
    const before = await sqliteStore(db, "a").read();
    expect((await upgradeKeyWrapToV3({ store: sqliteStore(db, "a"), context, recipient: owner, enabled: false })).status).toBe("disabled");
    const after = await sqliteStore(db, "a").read();
    expect(after.primary.alg).toBe(before.primary.alg);
    expect(Buffer.from(after.primary.wrapped).equals(Buffer.from(before.primary.wrapped))).toBe(true);
    db.close();
  });
});
