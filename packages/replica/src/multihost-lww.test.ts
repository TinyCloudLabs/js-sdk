import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from "fake-indexeddb";

import { contentHash, Replica } from "./engine.js";
import { ReplicaErrorCode } from "./errors.js";
import { checkPage } from "./transport.js";
import {
  compareHlcStamps,
  shouldApplyStampedChange,
  type AuthorityWindow,
  type Change,
  type FetchedContent,
  type HlcStamp,
  type ReplicaTransport,
  type SyncPage,
} from "./types.js";
import { IndexedDbReplicaStore } from "./browser/store.js";
import { SqliteReplicaStore } from "./sqlite/store.js";
import { config, deviceGrant, removeTempDirs, SPACE, tempDir } from "../test/fixtures.js";

const HOST_A = "did:key:z6MkhostA111111111111111111111111111111111111111";
const HOST_B = "did:key:z6MkhostB222222222222222222222222222222222222222";
const dec = new TextDecoder();
const enc = new TextEncoder();
const hashHex = (text: string) => contentHash(enc.encode(text));

beforeAll(() => {
  (globalThis as { indexedDB?: unknown }).indexedDB = fakeIndexedDB;
  (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = fakeIDBKeyRange;
});

afterAll(async () => {
  await removeTempDirs();
});

class StampedHost implements ReplicaTransport {
  readonly values = new Map<string, { value: string; stamp?: HlcStamp; originHost: string }>();
  readonly cursorsSeen: Array<string | undefined> = [];
  seq = 0;
  readonly entries = new Map<string, { seq: number; change: Change }>();
  readonly authority: AuthorityWindow = {
    notBefore: null,
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    retainUntil: null,
  };

  constructor(readonly nodeDid: string) {}

  put(key: string, value: string, stamp: HlcStamp | undefined, originHost = this.nodeDid): void {
    const stamped = stamp === undefined ? {} : { stamp };
    this.values.set(key, { value, ...stamped, originHost });
    const etag = `"blake3-${hashHex(value)}"`;
    this.entries.set(key, {
      seq: ++this.seq,
      change: { key, deleted: false, etag, metadata: {}, ...stamped, originHost },
    });
  }

  delete(key: string, stamp: HlcStamp | undefined, originHost = this.nodeDid): void {
    this.values.delete(key);
    this.entries.set(key, {
      seq: ++this.seq,
      change: { key, deleted: true, ...(stamp === undefined ? {} : { stamp }), originHost },
    });
  }

  async syncPage(a: { prefix: string; cursor?: string; limit: number }): Promise<SyncPage> {
    this.cursorsSeen.push(a.cursor);
    const from = a.cursor === undefined ? 0 : Number(a.cursor);
    const pending = [...this.entries.values()]
      .filter((entry) => entry.seq > from && entry.change.key.startsWith(a.prefix))
      .sort((aEntry, bEntry) => aEntry.seq - bEntry.seq);
    const page = pending.slice(0, a.limit);
    const last = page.at(-1)?.seq ?? from;
    return {
      changes: page.map((item) => item.change),
      more: pending.length > page.length,
      cursor: String(last),
      source: { nodeDid: this.nodeDid, space: SPACE, prefix: a.prefix },
      authority: this.authority,
    };
  }

  async fetchContent(keys: string[]): Promise<Map<string, FetchedContent>> {
    const out = new Map<string, FetchedContent>();
    for (const key of keys) {
      const held = this.values.get(key);
      if (held === undefined) {
        out.set(key, { missing: true });
      } else {
        const bytes = enc.encode(held.value);
        out.set(key, { bytes, etag: `"blake3-${contentHash(bytes)}"` });
      }
    }
    return out;
  }
}

class SwitchableTransport implements ReplicaTransport {
  constructor(public current: StampedHost) {}
  nodeDid = () => this.current.nodeDid;
  syncPage(a: Parameters<ReplicaTransport["syncPage"]>[0]) {
    return this.current.syncPage(a);
  }
  fetchContent(keys: string[]) {
    return this.current.fetchContent(keys);
  }
}

describe("HLC stamp ordering and multi-host failover", () => {
  test("compareHlcStamps and shouldApplyStampedChange enforce strict (l, c, h) LWW and repairs", () => {
    const hLow = "0".repeat(63) + "1";
    const hHigh = "0".repeat(63) + "2";

    expect(compareHlcStamps({ l: 10, c: 0, h: hLow }, { l: 20, c: 0, h: hLow })).toBe(-1);
    expect(compareHlcStamps({ l: 20, c: 1, h: hLow }, { l: 20, c: 0, h: hHigh })).toBe(1);
    expect(compareHlcStamps({ l: 20, c: 1, h: hLow }, { l: 20, c: 1, h: hHigh })).toBe(-1);
    expect(compareHlcStamps({ l: 20, c: 1, h: hHigh }, { l: 20, c: 1, h: hHigh })).toBe(0);

    // Unstamped follows feed order; stamped beats older stamp; equal stamp only repairs missing content.
    expect(shouldApplyStampedChange({ deleted: false, stamp: { l: 5, c: 0, h: hLow } }, { deleted: false, stamp: undefined })).toBe(true);
    expect(shouldApplyStampedChange({ deleted: false, stamp: { l: 5, c: 0, h: hLow } }, { deleted: true })).toBe(true);
    expect(shouldApplyStampedChange({ deleted: false, stamp: undefined }, { deleted: false, stamp: { l: 5, c: 0, h: hLow } })).toBe(true);
    expect(shouldApplyStampedChange({ deleted: false, stamp: { l: 10, c: 1, h: hHigh } }, { deleted: false, stamp: { l: 10, c: 1, h: hLow } })).toBe(false);
    expect(
      shouldApplyStampedChange(
        { deleted: false, hash: "a".repeat(64), content: false, stamp: { l: 10, c: 0, h: hLow } },
        { deleted: false, hash: "a".repeat(64), content: true, stamp: { l: 10, c: 0, h: hLow } },
      ),
    ).toBe(true);
  });

  test("checkPage parses optional stamp and originHost and normalizes hex hash", () => {
    const hUpper = "AB".repeat(32);
    const page = checkPage(
      {
        changes: [
          {
            key: "notes/x",
            deleted: false,
            etag: `"blake3-${hashHex("x")}"`,
            metadata: {},
            stamp: { l: 1234, c: 2, h: hUpper },
            originHost: HOST_A,
          },
        ],
        more: false,
        cursor: "1",
        source: { nodeDid: HOST_A, space: SPACE, prefix: "notes/" },
        authority: { notBefore: null, expiresAt: null, retainUntil: null },
      },
      "notes/",
      SPACE,
    );
    expect(page.changes[0]).toMatchObject({
      stamp: { l: 1234, c: 2, h: hUpper.toLowerCase() },
      originHost: HOST_A,
    });

    expect(() =>
      checkPage(
        {
          changes: [{ key: "notes/x", deleted: true, stamp: { l: 1, c: 0, h: "not-hex" } }],
          more: false,
          cursor: "1",
          source: { nodeDid: HOST_A, space: SPACE, prefix: "notes/" },
          authority: { notBefore: null, expiresAt: null, retainUntil: null },
        },
        "notes/",
        SPACE,
      ),
    ).toThrow(/wire contract/i);
  });

  for (const kind of ["sqlite", "indexeddb"] as const) {
    test(`multi-host failover switches cursors per host and refuses older stamps (${kind})`, async () => {
      const hostA = new StampedHost(HOST_A);
      const hostB = new StampedHost(HOST_B);
      const transport = new SwitchableTransport(hostA);

      hostA.put("notes/k", "newer-from-a", { l: 2000, c: 0, h: "22".repeat(32) });
      hostA.put("notes/only-a", "val-a", { l: 1500, c: 0, h: "11".repeat(32) });

      // Host B lags on notes/k (stale timestamp) and holds a fresh key notes/b plus later tombstone.
      hostB.put("notes/k", "stale-from-b", { l: 1000, c: 0, h: "ff".repeat(32) });
      hostB.put("notes/b", "fresh-from-b", { l: 2100, c: 0, h: "33".repeat(32) });

      const store =
        kind === "sqlite"
          ? await SqliteReplicaStore.open(await tempDir(), { create: true })
          : await IndexedDbReplicaStore.open(`r-multihost-${Date.now()}-${Math.random()}`, { holder: "h1" });
      try {
        await store.init(config({ replicaId: `mh-${kind}`, multiHostFailover: true }));
        await store.installGrant(deviceGrant({ prefix: "notes/" }));

        const replica = new Replica({ store, transport, multiHostFailover: true });
        await replica.sync();

        expect(dec.decode(((await replica.get("notes/k")) as { status: "present"; value: Uint8Array }).value)).toBe("newer-from-a");
        expect((await store.open())?.cursorsByHost).toEqual({ [HOST_A]: "2" });

        // Switch active transport to Host B -> resumes at Host B's cursor (undefined first time) without reset.
        transport.current = hostB;
        const r2 = await replica.sync();
        expect(r2.resets).toBe(0);
        expect(hostB.cursorsSeen).toEqual([undefined]);

        // Stale notes/k from Host B must NOT overwrite newer-from-a, while notes/b lands.
        const readK = await replica.get("notes/k");
        expect(readK.status).toBe("present");
        if (readK.status !== "present") throw new Error("expected present");
        expect(dec.decode(readK.value)).toBe("newer-from-a");

        const readB = await replica.get("notes/b");
        expect(readB.status).toBe("present");
        if (readB.status !== "present") throw new Error("expected present");
        expect(dec.decode(readB.value)).toBe("fresh-from-b");

        expect((await store.open())?.cursorsByHost).toEqual({
          [HOST_A]: "2",
          [HOST_B]: "2",
        });

        // Switch back to Host A after a new write there: resumes with Host A cursor "2", not "0"/undefined!
        hostA.put("notes/k", "third-from-a", { l: 3000, c: 0, h: "44".repeat(32) });
        transport.current = hostA;
        await replica.sync();
        expect(hostA.cursorsSeen).toEqual([undefined, "2"]);
        const readK2 = await replica.get("notes/k");
        expect(readK2.status === "present" && dec.decode(readK2.value)).toBe("third-from-a");

        // Newer delete tombstone on Host B deletes notes/only-a even though Host B didn't hold prior write.
        hostB.delete("notes/only-a", { l: 3500, c: 0, h: "55".repeat(32) });
        transport.current = hostB;
        await replica.sync();
        expect(hostB.cursorsSeen).toEqual([undefined, "2"]);
        expect((await replica.get("notes/only-a")).status).toBe("deleted");
      } finally {
        await store.close();
      }
    });
  }

  for (const kind of ["sqlite", "indexeddb"] as const) {
    test(`single-host mode applies unstamped changes after a stamped entry (${kind})`, async () => {
      const host = new StampedHost(HOST_A);
      host.put("notes/k", "stamped", { l: 1000, c: 0, h: "11".repeat(32) });
      host.put("notes/d", "stamped", { l: 1000, c: 0, h: "22".repeat(32) });
      const store =
        kind === "sqlite"
          ? await SqliteReplicaStore.open(await tempDir(), { create: true })
          : await IndexedDbReplicaStore.open(`r-unstamped-${Date.now()}-${Math.random()}`, { holder: "h1" });
      try {
        await store.init(config({ replicaId: `unstamped-${kind}` }));
        await store.installGrant(deviceGrant({ prefix: "notes/" }));
        const replica = new Replica({ store, transport: host });
        await replica.sync();

        host.put("notes/k", "unstamped", undefined);
        host.delete("notes/d", undefined);
        await replica.sync();

        const read = await replica.get("notes/k");
        expect(read.status === "present" && dec.decode(read.value)).toBe("unstamped");
        expect((await replica.get("notes/d")).status).toBe("deleted");

        // A later unstamped change keeps following feed order.
        host.put("notes/k", "unstamped-2", undefined);
        await replica.sync();
        const again = await replica.get("notes/k");
        expect(again.status === "present" && dec.decode(again.value)).toBe("unstamped-2");
      } finally {
        await store.close();
      }
    });
  }

  const openStore = (kind: "sqlite" | "indexeddb", name: string) =>
    kind === "sqlite"
      ? tempDir().then((dir) => SqliteReplicaStore.open(dir, { create: true }))
      : IndexedDbReplicaStore.open(`r-${name}-${Date.now()}-${Math.random()}`, { holder: "h1" });

  for (const kind of ["sqlite", "indexeddb"] as const) {
    for (const deleted of [false, true]) {
      test(`multi-host mode skips an unstamped ${deleted ? "delete" : "write"} over a stamped entry and applies the rest of the page (${kind})`, async () => {
        const host = new StampedHost(HOST_A);
        host.put("notes/k", "stamped", { l: 1000, c: 0, h: "11".repeat(32) });
        const store = await openStore(kind, "mh-unstamped");
        try {
          await store.init(config({ replicaId: `mh-unstamped-${kind}-${deleted}`, multiHostFailover: true }));
          await store.installGrant(deviceGrant({ prefix: "notes/" }));
          const skips: Array<{ nodeDid: string; keys: string[] }> = [];
          const replica = new Replica({
            store,
            transport: new SwitchableTransport(host),
            multiHostFailover: true,
            onSkippedUnstamped: (skip) => skips.push(skip),
          });
          await replica.sync();
          expect((await store.open())?.cursorsByHost).toEqual({ [HOST_A]: "1" });

          // A host that does not stamp sends the key again, with another key after it.
          if (deleted) host.delete("notes/k", undefined);
          else host.put("notes/k", "unstamped", undefined);
          host.put("notes/other", "other", undefined);
          const report = await replica.sync();

          expect(report.skippedUnstamped).toBe(1);
          expect(skips).toEqual([{ nodeDid: HOST_A, keys: ["notes/k"] }]);
          expect((await store.open())?.cursorsByHost).toEqual({ [HOST_A]: "3" });
          const read = await replica.get("notes/k");
          expect(read.status === "present" && dec.decode(read.value)).toBe("stamped");
          const other = await replica.get("notes/other");
          expect(other.status === "present" && dec.decode(other.value)).toBe("other");

          // Later changes from the same host keep syncing.
          host.put("notes/later", "later", undefined);
          expect((await replica.sync()).skippedUnstamped).toBe(0);
          expect((await replica.get("notes/later")).status).toBe("present");
          expect(skips).toHaveLength(1);
        } finally {
          await store.close();
        }
      });
    }

    test(`multi-host mode keeps a stamped change over an unstamped one later in the same page (${kind})`, async () => {
      const stamped = { l: 1000, c: 0, h: "11".repeat(32) };
      const etag = (value: string) => `"blake3-${hashHex(value)}"`;
      const values = new Map([["notes/k", "stamped"], ["notes/j", "unstamped-j"]]);
      const transport: ReplicaTransport = {
        nodeDid: HOST_A,
        async syncPage() {
          return {
            changes: [
              { key: "notes/k", deleted: false, etag: etag("stamped"), metadata: {}, stamp: stamped },
              { key: "notes/k", deleted: false, etag: etag("unstamped"), metadata: {} },
              { key: "notes/d", deleted: false, etag: etag("stamped-d"), metadata: {}, stamp: stamped },
              { key: "notes/d", deleted: true },
              { key: "notes/j", deleted: false, etag: etag("unstamped-j"), metadata: {} },
            ],
            more: false,
            cursor: "5",
            source: { nodeDid: HOST_A, space: SPACE, prefix: "notes/" },
            authority: { notBefore: null, expiresAt: new Date(Date.now() + 3600_000).toISOString(), retainUntil: null },
          };
        },
        async fetchContent(keys) {
          const out = new Map<string, FetchedContent>();
          for (const key of keys) {
            const value = key === "notes/d" ? "stamped-d" : values.get(key);
            out.set(key, value === undefined ? { missing: true } : { bytes: enc.encode(value), etag: etag(value) });
          }
          return out;
        },
      };
      const store = await openStore(kind, "mh-in-page");
      try {
        await store.init(config({ replicaId: `mh-in-page-${kind}`, multiHostFailover: true }));
        await store.installGrant(deviceGrant({ prefix: "notes/" }));
        const skips: Array<{ nodeDid: string; keys: string[] }> = [];
        const replica = new Replica({ store, transport, multiHostFailover: true, onSkippedUnstamped: (skip) => skips.push(skip) });
        const report = await replica.sync();

        expect(report.skippedUnstamped).toBe(2);
        expect(skips).toEqual([{ nodeDid: HOST_A, keys: ["notes/k", "notes/d"] }]);
        const read = await replica.get("notes/k");
        expect(read.status === "present" && dec.decode(read.value)).toBe("stamped");
        const readD = await replica.get("notes/d");
        expect(readD.status === "present" && dec.decode(readD.value)).toBe("stamped-d");
        const readJ = await replica.get("notes/j");
        expect(readJ.status === "present" && dec.decode(readJ.value)).toBe("unstamped-j");
        expect((await store.open())?.cursorsByHost).toEqual({ [HOST_A]: "5" });
      } finally {
        await store.close();
      }
    });
  }

  test("single-host mode keeps rejecting host DID switches with SOURCE_CHANGED", async () => {
    const hostA = new StampedHost(HOST_A);
    const hostB = new StampedHost(HOST_B);
    const transport = new SwitchableTransport(hostA);
    hostA.put("notes/k", "v1", { l: 1000, c: 0, h: "11".repeat(32) });
    hostB.put("notes/k", "v2", { l: 2000, c: 0, h: "22".repeat(32) });

    const store = await SqliteReplicaStore.open(await tempDir(), { create: true });
    try {
      await store.init(config({ replicaId: "single-host-strict" }));
      await store.installGrant(deviceGrant({ prefix: "notes/" }));
      const replica = new Replica({ store, transport });
      await replica.sync();

      transport.current = hostB;
      await expect(replica.sync()).rejects.toMatchObject({ code: ReplicaErrorCode.SOURCE_CHANGED });
    } finally {
      await store.close();
    }
  });
});
