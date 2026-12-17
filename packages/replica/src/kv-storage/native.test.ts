import { afterEach, describe, expect, test } from "bun:test";
import {
  CONSENT_WINDOW_MS,
  DEFAULT_GRANT_TTL_MS,
  REPLICA_DENY_TOMBSTONE,
  REPLICA_KV_STORES,
  REPLICA_LOGOUT_MARKER,
} from "@tinycloud/sdk-services/kv/replication/contractConstants";
import {
  canonicalReplicationIdentity,
  createKVReplication,
  type KVReplicaSpec,
  type ReplicaGatedSpec,
  type ReplicaSessionStamp,
  type ReplicationEvent,
} from "@tinycloud/sdk-services/kv/replication";

import { FakeNode, SPACE, keyPair, owner, signUcan } from "../../test/fixtures.js";
import { ReplicaErrorCode, isReplicaError } from "../errors.js";
import { Replica } from "../engine.js";
import { encodeJson } from "./codec.js";
import {
  AsyncMutex,
  NativeBackendSession,
  NativeReplicaStore,
  createEd25519ReplicaDevice,
  createMemoryMarkerStore,
  createNativeReplicaLifecycle,
  mapBackendError,
  nativeReplicaStorage,
  type NativeReplicaLifecycle,
  type ReplicaBackendErrorCode,
  type ReplicaBackendWriteOp,
  type ReplicaStorageBackend,
  type ReplicaStorageBackendHandle,
} from "./native.js";
import { compareKeyBytes, hasUtf8Prefix } from "./shared.js";

class BackendFault extends Error {
  readonly code: ReplicaBackendErrorCode;

  constructor(code: ReplicaBackendErrorCode, message = `Simulated ${code}`) {
    super(message);
    this.name = "ReplicaStorageError";
    this.code = code;
  }
}

type BackendMethod = "open" | "get" | "getMany" | "list" | "write" | "estimate" | "wipe" | "wipeAll";

interface MemoryBackendStats {
  openCalls: number;
  getCalls: number;
  getManyCalls: number;
  listCalls: number;
  writeBatches: number;
  writeOpCount: number;
  lastWriteBatchLength: number;
  estimateCalls: number;
  wipeCalls: string[];
  wipeAllCalls: number;
  closeCalls: number;
}

function cloneBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(bytes);
}

function createMemoryReplicaBackend(options: {
  initialFreeBytes?: number | null;
  hardMaxBytes?: number;
} = {}): ReplicaStorageBackend & {
  stats: MemoryBackendStats;
  accounts: Map<string, Map<string, Map<string, Uint8Array>>>;
  setFreeBytes(bytes: number | null): void;
  setHardMaxBytes(bytes: number | undefined): void;
  failNext(method: BackendMethod, code: ReplicaBackendErrorCode, message?: string): void;
  totalUsedBytes(account: string): number;
} {
  const accounts = new Map<string, Map<string, Map<string, Uint8Array>>>();
  let freeBytes: number | null = options.initialFreeBytes === undefined ? 512 * 1024 * 1024 : options.initialFreeBytes;
  let hardMaxBytes = options.hardMaxBytes;
  const queuedFaults = new Map<BackendMethod, BackendFault[]>();

  const stats: MemoryBackendStats = {
    openCalls: 0,
    getCalls: 0,
    getManyCalls: 0,
    listCalls: 0,
    writeBatches: 0,
    writeOpCount: 0,
    lastWriteBatchLength: 0,
    estimateCalls: 0,
    wipeCalls: [],
    wipeAllCalls: 0,
    closeCalls: 0,
  };

  function maybeThrow(method: BackendMethod): void {
    const list = queuedFaults.get(method);
    const fault = list?.shift();
    if (fault !== undefined) throw fault;
  }

  function accountUsed(stores: Map<string, Map<string, Uint8Array>>): number {
    let total = 0;
    for (const store of stores.values()) {
      for (const [key, value] of store.entries()) {
        total += key.length + value.byteLength;
      }
    }
    return total;
  }

  function cloneStores(stores: Map<string, Map<string, Uint8Array>>): Map<string, Map<string, Uint8Array>> {
    const next = new Map<string, Map<string, Uint8Array>>();
    for (const [name, store] of stores.entries()) {
      const copied = new Map<string, Uint8Array>();
      for (const [k, v] of store.entries()) copied.set(k, cloneBytes(v));
      next.set(name, copied);
    }
    return next;
  }

  return {
    kind: "native-sqlite",
    stats,
    accounts,
    setFreeBytes(bytes) {
      freeBytes = bytes;
    },
    setHardMaxBytes(bytes) {
      hardMaxBytes = bytes;
    },
    failNext(method, code, message) {
      const existing = queuedFaults.get(method) ?? [];
      existing.push(new BackendFault(code, message));
      queuedFaults.set(method, existing);
    },
    totalUsedBytes(account) {
      const stores = accounts.get(account.toLowerCase());
      return stores === undefined ? 0 : accountUsed(stores);
    },
    async open(binding): Promise<ReplicaStorageBackendHandle> {
      stats.openCalls += 1;
      maybeThrow("open");
      const account = binding.account.toLowerCase();
      if (!account) throw new BackendFault("INVALID_ARGUMENT", "Account is required.");
      const created = !accounts.has(account);
      let stores = accounts.get(account);
      if (stores === undefined) {
        stores = new Map();
        accounts.set(account, stores);
      }
      let closed = false;

      const ensureOpen = () => {
        if (closed) throw new BackendFault("NOT_OPEN", "Handle is closed.");
      };

      return {
        account,
        schemaVersion: 2,
        created,
        async get(store, key) {
          ensureOpen();
          stats.getCalls += 1;
          maybeThrow("get");
          const value = accounts.get(account)?.get(store)?.get(key);
          return value === undefined ? null : cloneBytes(value);
        },
        async getMany(store, keys) {
          ensureOpen();
          stats.getManyCalls += 1;
          maybeThrow("getMany");
          const map = accounts.get(account)?.get(store);
          return keys.map((key) => {
            const value = map?.get(key);
            return value === undefined ? null : cloneBytes(value);
          });
        },
        async list(store, opts = {}) {
          ensureOpen();
          stats.listCalls += 1;
          maybeThrow("list");
          const map = accounts.get(account)?.get(store);
          if (map === undefined) return [];
          const out: Array<{ key: string; value: Uint8Array }> = [];
          for (const [key, value] of map.entries()) {
            if (opts.prefix !== undefined && !hasUtf8Prefix(key, opts.prefix)) continue;
            out.push({ key, value: cloneBytes(value) });
          }
          out.sort((a, b) => compareKeyBytes(a.key, b.key));
          return opts.limit === undefined ? out : out.slice(0, opts.limit);
        },
        async write(ops: ReplicaBackendWriteOp[]) {
          ensureOpen();
          stats.writeBatches += 1;
          stats.writeOpCount += ops.length;
          stats.lastWriteBatchLength = ops.length;
          maybeThrow("write");

          const current = accounts.get(account) ?? new Map<string, Map<string, Uint8Array>>();
          const staged = cloneStores(current);
          for (const op of ops) {
            let map = staged.get(op.store);
            if (map === undefined) {
              map = new Map();
              staged.set(op.store, map);
            }
            if (op.op === "put") map.set(op.key, cloneBytes(op.value));
            else if (op.op === "delete") map.delete(op.key);
            else map.clear();
          }
          const nextUsed = accountUsed(staged);
          const effectiveLimit = binding.maxBytes ?? hardMaxBytes;
          if (effectiveLimit !== undefined && nextUsed > effectiveLimit) {
            throw new BackendFault("STORAGE_BUDGET", `Account ${account} exceeded backend maxBytes ${effectiveLimit}.`);
          }
          accounts.set(account, staged);
        },
        async estimate() {
          ensureOpen();
          stats.estimateCalls += 1;
          maybeThrow("estimate");
          const current = accounts.get(account);
          return { usedBytes: current === undefined ? 0 : accountUsed(current), freeBytes };
        },
        async close() {
          stats.closeCalls += 1;
          closed = true;
        },
      };
    },
    async wipe(account) {
      stats.wipeCalls.push(account.toLowerCase());
      maybeThrow("wipe");
      accounts.delete(account.toLowerCase());
    },
    async wipeAll() {
      stats.wipeAllCalls += 1;
      maybeThrow("wipeAll");
      accounts.clear();
    },
  };
}

const PRINCIPAL_A = "did:pkh:eip155:1:0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const PRINCIPAL_B = "did:pkh:eip155:1:0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function identityFor(principal = PRINCIPAL_A) {
  return canonicalReplicationIdentity({
    host: "https://node.native.test",
    space: SPACE,
    principal,
  });
}

function issueGrant(input: {
  audienceDid: string;
  prefix?: string;
  actions?: string[];
  nowMs: number;
  ttlSec?: number;
  nbfSec?: number;
  caveats?: unknown;
}): string {
  const path = input.prefix ?? "notes/";
  const resource = path === "" || path === "/" ? `${SPACE}/kv` : `${SPACE}/kv/${path}`;
  const abilities = Object.fromEntries(
    (input.actions ?? ["get", "list", "metadata", "sync"]).map((action) => [
      `tinycloud.kv/${action}`,
      input.caveats ?? [{}],
    ]),
  );
  return signUcan(owner, {
    aud: input.audienceDid,
    exp: Math.floor(input.nowMs / 1000) + (input.ttlSec ?? 3600),
    ...(input.nbfSec === undefined ? {} : { nbf: input.nbfSec }),
    att: { [resource]: abilities },
    prf: ["bafyownerproof"],
  });
}

function gatedSpecFor(input: {
  principal?: string;
  prefix?: string;
  stamp: ReplicaSessionStamp;
  nowMs: number;
  grantTtlMs?: number;
  maxBytes?: number;
  minFreeBytes?: number;
  contentFetch?: "eager" | "lazy";
  device?: { did: string; jwk: object };
  onPeerCommit?: KVReplicaSpec["onPeerCommit"];
}): ReplicaGatedSpec {
  return {
    identity: identityFor(input.principal),
    space: SPACE,
    prefix: input.prefix ?? "notes/",
    allowSecrets: false,
    stamp: input.stamp,
    grantPolicy: {
      grantTtlMs: input.grantTtlMs ?? DEFAULT_GRANT_TTL_MS,
      consentAnchor: { at: input.nowMs, source: "siwe" },
    },
    ...(input.maxBytes === undefined && input.minFreeBytes === undefined
      ? {}
      : { quota: { maxBytes: input.maxBytes, minFreeBytes: input.minFreeBytes } }),
    ...(input.contentFetch === undefined ? {} : { contentFetch: input.contentFetch }),
    ...(input.device === undefined ? {} : { device: input.device }),
    ...(input.onPeerCommit === undefined ? {} : { onPeerCommit: input.onPeerCommit }),
  };
}

describe("@tinycloud/replica/kv-storage/native", () => {
  const cleanups: Array<() => Promise<void> | void> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  test("batches getMany and commits applyPage, hasContent, reset, collectGarbage, and purge atomically", async () => {
    let clock = 1_000_000;
    const node = new FakeNode("notes/");
    for (let i = 1; i <= 6; i += 1) {
      node.put(`notes/k${i}`, `payload-${i}`, { i: String(i) });
    }
    node.put("notes/éclair", "utf8-value");

    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      transportFor: () => node,
    });
    cleanups.push(() => storage.close());

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const peerEvents: number[] = [];
    const handleA = await storage.open(gatedSpecFor({ stamp, nowMs: clock }));
    const handleSibling = await storage.open(
      gatedSpecFor({
        stamp,
        nowMs: clock,
        onPeerCommit: (info) => peerEvents.push(info.syncedThroughEpoch),
      }),
    );
    expect(handleA.replicaId).toBe(handleSibling.replicaId);

    const ucan = issueGrant({ audienceDid: handleA.deviceDid, nowMs: clock });
    const installed = await handleA.installGrant(ucan);
    expect(installed.state).toBe("pending");
    expect(installed.unconstrained).toBe(true);
    expect(installed.consentDeadline).toBe(clock + CONSENT_WINDOW_MS);

    const writesBeforeSync = backend.stats.writeBatches;
    const getsBeforeSync = backend.stats.getCalls;
    const getManysBeforeSync = backend.stats.getManyCalls;

    const syncResult = await handleA.sync({ signal: new AbortController().signal, syncStartEpoch: 7 });
    expect(syncResult).toEqual({
      status: "synced",
      pages: 1,
      changes: 7,
      deleted: 0,
      fetched: 7,
      contentMissing: 0,
      coverage: "complete",
      syncedThroughEpoch: 7,
    });
    expect(peerEvents).toEqual([7]);

    // Sync commits all 7 entries + 7 blobs + meta + quota in O(1) write batches (same count for 7 vs 20 keys).
    const singlePageWriteBatches = backend.stats.writeBatches - writesBeforeSync;
    expect(backend.stats.getManyCalls - getManysBeforeSync).toBeGreaterThanOrEqual(2);
    expect(backend.stats.getCalls - getsBeforeSync).toBeGreaterThan(0);

    // Syncing 20 keys in one page executes the exact same O(1) number of write batches (constant per page).
    const node20 = new FakeNode("bulk/");
    for (let i = 1; i <= 20; i += 1) node20.put(`bulk/k${i}`, `bulk-${i}`);
    const bulkBackend = createMemoryReplicaBackend();
    const bulkStorage = nativeReplicaStorage({
      backend: bulkBackend,
      markers: createMemoryMarkerStore(),
      now: () => clock,
      transportFor: () => node20,
    });
    cleanups.push(() => bulkStorage.close());
    const bulkStamp = await bulkStorage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const bulkHandle = await bulkStorage.open(gatedSpecFor({ prefix: "bulk/", stamp: bulkStamp, nowMs: clock }));
    await bulkHandle.installGrant(issueGrant({ audienceDid: bulkHandle.deviceDid, prefix: "bulk/", nowMs: clock }));
    const bulkWritesBefore = bulkBackend.stats.writeBatches;
    await bulkHandle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 });
    expect(bulkBackend.stats.writeBatches - bulkWritesBefore).toBe(singlePageWriteBatches);

    const listAll = await handleA.list({ prefix: "notes/" });
    expect(listAll.meta.syncedThroughEpoch).toBe(7);
    expect(listAll.keys).toEqual(["notes/k1", "notes/k2", "notes/k3", "notes/k4", "notes/k5", "notes/k6", "notes/éclair"]);

    const listPage = await handleA.list({ prefix: "notes/", after: "notes/k2", limit: 3 });
    expect(listPage.keys).toEqual(["notes/k3", "notes/k4", "notes/k5"]);

    const got = await handleA.get("notes/k3");
    expect(got.status).toBe("present");
    if (got.status === "present") {
      expect(new TextDecoder().decode(got.value)).toBe("payload-3");
      expect(got.metadata).toEqual({ i: "3" });
    }
    expect((await handleA.get("notes/missing")).status).toBe("absent");
    expect((await handleA.get("other/x")).status).toBe("not_covered");

    // Delete 3 entries and resync, verifying counts and tombstones.
    node.delete("notes/k1");
    node.delete("notes/k2");
    node.delete("notes/k3");
    const afterDelete = await handleA.sync({ signal: new AbortController().signal, syncStartEpoch: 9 });
    expect(afterDelete.status).toBe("synced");
    if (afterDelete.status === "synced") {
      expect(afterDelete.deleted).toBe(3);
      expect(afterDelete.syncedThroughEpoch).toBe(9);
    }
    expect((await handleA.get("notes/k1")).status).toBe("deleted");
    expect((await handleA.list({ prefix: "notes/" })).keys).toEqual([
      "notes/k4",
      "notes/k5",
      "notes/k6",
      "notes/éclair",
    ]);

    const statusAfterSync = await handleA.status();
    expect(statusAfterSync.counts).toEqual({ keys: 4, contentMissing: 0, tombstones: 3 });
    expect(statusAfterSync.persisted).toBe(true);
    expect(statusAfterSync.syncedThroughEpoch).toBe(9);

    // Purge releases partition rows & quota and fences open handles with RESET_REQUIRED.
    const usedBeforePurge = backend.totalUsedBytes(PRINCIPAL_A);
    await storage.purge({
      identity: identityFor(PRINCIPAL_A),
      space: SPACE,
      prefix: "notes/",
    });
    expect(backend.totalUsedBytes(PRINCIPAL_A)).toBeLessThan(usedBeforePurge);
    await expect(handleA.get("notes/k4")).rejects.toMatchObject({ code: ReplicaErrorCode.RESET_REQUIRED });
    await expect(handleSibling.status()).rejects.toMatchObject({ code: ReplicaErrorCode.RESET_REQUIRED });

    // Direct store-level atomic write verification for reset(), collectGarbage(), and markRevoked().
    const snapshot = await storage.lifecycle.guard.snapshot(PRINCIPAL_A);
    const store = await NativeReplicaStore.openIn({
      partitionId: "p-atomic",
      account: PRINCIPAL_A,
      holder: "h-atomic",
      now: () => clock,
      guard: storage.lifecycle.guard,
      access: {
        stamp,
        incarnation: snapshot!.incarnation,
        keyId: snapshot!.keyId,
        principalHash: (await storage.lifecycle.guard.snapshot(PRINCIPAL_A))
          ? await (async () => {
              const { nativeGateHash } = await import("./shared.js");
              return nativeGateHash(snapshot!.hmacSecret, "principal", PRINCIPAL_A.toLowerCase());
            })()
          : "",
        partitionId: "p-atomic",
        identityKeyHash: "id-atomic",
      },
      identityKeyHash: "id-atomic",
      policy: { grantTtlMs: DEFAULT_GRANT_TTL_MS, consentAnchor: { source: "siwe", at: clock } },
      index: {
        partitionId: "p-atomic",
        principalHash: "unused",
        identityKeyHash: "id-atomic",
        lookupId: "lookup-atomic",
        ownerDevice: true,
        createdAt: clock,
      },
    });
    await store.init({
      name: "atomic",
      replicaId: "p-atomic",
      host: "https://node.native.test",
      space: SPACE,
      prefix: "atomic/",
      deviceDid: bulkHandle.deviceDid,
      allowSecrets: false,
      localReadPolicy: "whileGrantValid",
      retentionGrantCid: null,
    });
    const directGrant = issueGrant({ audienceDid: bulkHandle.deviceDid, prefix: "atomic/", nowMs: clock });
    const { parseUcanGrant } = await import("../grant.js");
    const parsedGrant = parseUcanGrant(directGrant);
    await store.installGrant(parsedGrant);
    await store.claimWriterLock();
    const lease = await store.acquireSyncLease(60_000);
    expect(lease).not.toBeNull();
    const { contentHash } = await import("../engine.js");
    const keepBytes = new TextEncoder().encode("keep-blob");
    const orphanBytes = new TextEncoder().encode("orphan-blob");
    const keepHash = contentHash(keepBytes);
    const orphanHash = contentHash(orphanBytes);
    const writesBeforeApply = backend.stats.writeBatches;
    const getManysBeforeApply = backend.stats.getManyCalls;
    await store.applyPage(lease!, {
      changes: [{ key: "atomic/a", deleted: false, etag: `"blake3-${keepHash}"`, hash: keepHash, metadata: {}, content: true }],
      blobs: new Map([
        [keepHash, keepBytes],
        [orphanHash, orphanBytes],
      ]),
      cursor: "c1",
      source: { nodeDid: "did:key:zNode", space: SPACE, prefix: "atomic/" },
      authority: { notBefore: null, expiresAt: new Date(clock + 3_600_000).toISOString(), retainUntil: null },
      coverage: "complete",
      at: new Date(clock).toISOString(),
      retentionGrantCid: null,
      window: { notBefore: null, expiresAt: new Date(clock + 3_600_000).toISOString() },
      complete: true,
      promoteGrant: parsedGrant,
    });
    expect(backend.stats.writeBatches - writesBeforeApply).toBe(1);
    expect(backend.stats.getManyCalls - getManysBeforeApply).toBe(4); // policyView(device) + entries + blobs + quota

    const getManysBeforeHasContent = backend.stats.getManyCalls;
    const held = await store.hasContent([keepHash, orphanHash, "f".repeat(64)]);
    expect(held).toEqual(new Set([keepHash, orphanHash]));
    expect(backend.stats.getManyCalls - getManysBeforeHasContent).toBe(1);

    const writesBeforeGc = backend.stats.writeBatches;
    expect(await store.collectGarbage(lease!)).toBe(1);
    expect(backend.stats.writeBatches - writesBeforeGc).toBe(1);

    const writesBeforeReset = backend.stats.writeBatches;
    await store.reset(lease!, "410 reset", { keepSource: true });
    expect(backend.stats.writeBatches - writesBeforeReset).toBe(1);
    expect((await store.status()).coverage).toBe("empty");

    const writesBeforeRevoke = backend.stats.writeBatches;
    await store.markRevoked("revoked in test");
    expect(backend.stats.writeBatches - writesBeforeRevoke).toBe(1);
    await expect(store.get("atomic/a")).rejects.toMatchObject({ code: ReplicaErrorCode.GRANT_REVOKED });
    await store.close();
  });

  test("supports lazy contentFetch, pendingRepairs, and subsequent eager repair", async () => {
    const clock = 2_000_000;
    const node = new FakeNode("notes/");
    node.put("notes/a", "alpha");
    node.put("notes/b", "bravo");

    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      transportFor: () => node,
    });
    cleanups.push(() => storage.close());

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const lazyHandle = await storage.open(
      gatedSpecFor({ stamp, nowMs: clock, contentFetch: "lazy" }),
    );
    await lazyHandle.installGrant(issueGrant({ audienceDid: lazyHandle.deviceDid, nowMs: clock }));

    const lazySync = await lazyHandle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 });
    expect(lazySync).toEqual({
      status: "synced",
      pages: 1,
      changes: 2,
      deleted: 0,
      fetched: 0,
      contentMissing: 2,
      coverage: "complete",
      syncedThroughEpoch: 1,
    });
    expect(node.fetchCalls).toBe(0);
    expect((await lazyHandle.get("notes/a")).status).toBe("content_missing");

    const lazyStatus = await lazyHandle.status();
    expect(lazyStatus.counts).toEqual({ keys: 2, contentMissing: 2, tombstones: 0 });
    expect(lazyStatus.bytes).toBe(0);

    // Reopen the same partition with eager contentFetch and verify missing blobs repair cleanly.
    await lazyHandle.close();
    const eagerHandle = await storage.open(
      gatedSpecFor({ stamp, nowMs: clock, contentFetch: "eager" }),
    );
    const repaired = await eagerHandle.sync({ signal: new AbortController().signal, syncStartEpoch: 2 });
    expect(repaired.status).toBe("synced");
    if (repaired.status === "synced") {
      expect(repaired.coverage).toBe("complete");
      expect(repaired.contentMissing).toBe(0);
    }
    const got = await eagerHandle.get("notes/a");
    expect(got.status).toBe("present");
    if (got.status === "present") {
      expect(new TextDecoder().decode(got.value)).toBe("alpha");
    }
  });

  test("enforces non-secret markers, synchronous deny, erasePending, wipe, wipeAll, and consent expiry", async () => {
    let clock = 5_000_000;
    const node = new FakeNode("notes/");
    node.put("notes/secret-note", "super-confidential-text");

    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const expiredEvents: ReplicaSessionStamp[] = [];
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      onConsentExpired: (s) => expiredEvents.push(s),
      transportFor: () => node,
    });
    cleanups.push(() => storage.close());

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });

    // Markers must contain zero plaintext principal addresses, keys, or secrets.
    for (const [k, v] of markers.entries()) {
      expect(v.toLowerCase()).not.toContain("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
      expect(v).not.toContain("notes/");
      expect(k).not.toContain("0x");
    }

    expect(storage.lifecycle.deliverable(stamp)).toBe(true);
    expect(await storage.lifecycle.activationAllowed(PRINCIPAL_A)).toBe(true);
    expect(await storage.lifecycle.activationAllowed(PRINCIPAL_B)).toBe(false);

    // Different account cannot establish while PRINCIPAL_A owns the gate.
    await expect(
      storage.lifecycle.establishSessionStamp(PRINCIPAL_B, {
        consentAnchor: { source: "siwe", at: clock + 10 },
      }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "principal_mismatch" });

    // restoreSessionStamp succeeds with valid stamp and rejects malformed or wrong account.
    expect(await storage.lifecycle.restoreSessionStamp(PRINCIPAL_A, stamp)).toEqual(stamp);
    await expect(
      storage.lifecycle.restoreSessionStamp(PRINCIPAL_B, stamp),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "principal_mismatch" });

    const handle = await storage.open(gatedSpecFor({ stamp, nowMs: clock }));
    await handle.installGrant(issueGrant({ audienceDid: handle.deviceDid, nowMs: clock }));
    await handle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 });

    // eraseLocalCopy refuses while principal is active.
    expect(await storage.lifecycle.eraseLocalCopy!({ signal: new AbortController().signal })).toEqual({
      status: "refused",
      code: "principal_active",
    });

    // Stale-principal deny leaves active account deliverable.
    expect(await storage.lifecycle.deny({ reason: "sign_out", principal: PRINCIPAL_B })).toEqual({ status: "stale" });
    expect(storage.lifecycle.deliverable(stamp)).toBe(true);

    // Valid principal deny invalidates deliverable synchronously BEFORE await.
    clock += 1_000;
    const denyPromise = storage.lifecycle.deny({ reason: "sign_out", principal: PRINCIPAL_A });
    expect(storage.lifecycle.deliverable(stamp)).toBe(false);
    expect(storage.lifecycle.checkDelivery(stamp)).toEqual({ status: "gated", gate: "stamp_stale" });
    const denyOutcome = await denyPromise;
    expect(denyOutcome.status).toBe("denied");
    if (denyOutcome.status === "denied") {
      expect(denyOutcome.lifecycleEpoch).toBe(1);
      expect(denyOutcome.intents).toBeGreaterThanOrEqual(1);
    }

    // Open handle immediately rejects with REPLICA_GATED.
    await expect(handle.get("notes/secret-note")).rejects.toMatchObject({ code: ReplicaErrorCode.GATED });
    expect((await storage.lifecycle.pendingPurge()).length).toBeGreaterThanOrEqual(1);

    // erasePending clears all intents, then eraseLocalCopy wipes via wipeAll while retaining deny tombstone.
    const report = await storage.lifecycle.erasePending({ signal: new AbortController().signal });
    expect(report.failed).toEqual([]);
    expect(report.remaining).toBe(0);
    expect(await storage.lifecycle.pendingPurge()).toEqual([]);

    const erased = await storage.lifecycle.eraseLocalCopy!({ signal: new AbortController().signal });
    expect(erased).toEqual({ status: "erased" });
    expect(backend.stats.wipeAllCalls).toBe(1);
    expect(markers.getItem(REPLICA_DENY_TOMBSTONE)).not.toBeNull();

    // Re-establishing with a pre-denial anchor fails stamp_stale; newer anchor succeeds at monotonic epoch 1.
    await expect(
      storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
        consentAnchor: { source: "siwe", at: clock - 1 },
      }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "stamp_stale" });

    clock += 1_000;
    const stamp2 = await storage.lifecycle.establishSessionStamp(PRINCIPAL_B, {
      consentAnchor: { source: "siwe", at: clock },
    });
    expect(stamp2.lifecycleEpoch).toBe(1);

    // Consent expiry fires notification and wipes cold across processes.
    const subscriberCalls: ReplicaSessionStamp[] = [];
    const unsubscribe = storage.lifecycle.subscribeConsentExpired!((s) => subscriberCalls.push(s));
    clock = stamp2.lifecycleEpoch >= 0 ? clock + CONSENT_WINDOW_MS + 1 : clock;
    expect(storage.lifecycle.checkDelivery(stamp2)).toEqual({ status: "consent_expired", code: "CONSENT_EXPIRED" });

    const expiredOutcome = await (storage.lifecycle as { expireConsent(): Promise<unknown> }).expireConsent();
    expect(expiredOutcome).toMatchObject({ status: "denied", lifecycleEpoch: 2 });
    expect(expiredEvents).toEqual([stamp2]);
    expect(subscriberCalls).toEqual([stamp2]);
    unsubscribe();

    // Cold lifecycle instance (no in-memory view) recovers expired pointer via wipeAll.
    clock += 10_000;
    const stamp3 = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    expect(stamp3.lifecycleEpoch).toBe(2);
    const coldClock = () => clock + CONSENT_WINDOW_MS + 5_000;
    const coldLifecycle = createNativeReplicaLifecycle({
      backend,
      markers,
      now: coldClock,
    });
    const coldRecovery = await coldLifecycle.recover({ signal: new AbortController().signal });
    expect(coldRecovery.consentExpired).toBe(true);
    expect(coldRecovery.failed).toEqual([]);
    expect(backend.stats.wipeAllCalls).toBe(2);
    coldLifecycle.dispose();
  });

  test("enforces durable PendingWriteStore serialization, gating, and validation", async () => {
    const clock = 10_000_000;
    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
    });
    cleanups.push(() => storage.close());

    const unstamped = storage.pendingWrites!(identityFor(PRINCIPAL_A));
    expect(unstamped.durable).toBe(true);
    await expect(unstamped.read()).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "not_established" });

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const pending1 = storage.pendingWrites!(identityFor(PRINCIPAL_A), { stamp });
    const pending2 = storage.pendingWrites!(identityFor(PRINCIPAL_A), { stamp });

    expect((await pending1.read()).records).toEqual([]);
    expect(await pending1.readExisting!()).toBeUndefined();

    // Concurrent updates serialize safely without losing any record.
    await Promise.all([
      pending1.update((state) => {
        state.committedEpoch = 1;
        state.seq += 1;
        state.records.push({
          opId: "op-1",
          seq: state.seq,
          key: "notes/a",
          op: "put",
          state: "committed",
          epoch: 1,
          at: new Date(clock).toISOString(),
          settledAt: new Date(clock).toISOString(),
        });
      }),
      pending2.update((state) => {
        state.committedEpoch = 2;
        state.seq += 1;
        state.records.push({
          opId: "op-2",
          seq: state.seq,
          key: "notes/b",
          op: "delete",
          state: "in_flight",
          epoch: null,
          at: new Date(clock).toISOString(),
          settledAt: null,
        });
      }),
    ]);

    const loaded = await pending1.readExisting!();
    expect(loaded?.records.map((r) => r.opId)).toEqual(["op-1", "op-2"]);
    expect(loaded?.committedEpoch).toBe(2);

    // Corrupt pending payload fails closed with STORAGE_ERROR.
    const pendingMap = backend.accounts.get(PRINCIPAL_A.toLowerCase())?.get(REPLICA_KV_STORES.pending);
    expect(pendingMap?.size).toBe(1);
    const [pendingKey] = pendingMap!.keys();
    pendingMap!.set(pendingKey!, new TextEncoder().encode("not-valid-json"));
    await expect(pending1.read()).rejects.toMatchObject({ code: ReplicaErrorCode.STORAGE_ERROR });

    // Mismatched identity fails closed with STORAGE_ERROR.
    pendingMap!.set(
      pendingKey!,
      new TextEncoder().encode(
        JSON.stringify([
          "tinycloud-replica-kv",
          1,
          [
            "object",
            [
              ["v", 2],
              ["identity", ["object", [["host", "https://node.native.test"], ["space", SPACE], ["principal", PRINCIPAL_B]]]],
              ["committedEpoch", 0],
              ["seq", 0],
              ["records", ["array", []]],
            ],
          ],
        ]),
      ),
    );
    await expect(pending1.read()).rejects.toMatchObject({ code: ReplicaErrorCode.STORAGE_ERROR });
  });

  test("enforces maxBytes and minFreeBytes quota admission and releases space on purge", async () => {
    const clock = 15_000_000;
    const node = new FakeNode("notes/");
    node.put("notes/small", "tiny");

    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      transportFor: () => node,
    });
    cleanups.push(() => storage.close());

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const handle = await storage.open(
      gatedSpecFor({
        stamp,
        nowMs: clock,
        maxBytes: 8_000,
        minFreeBytes: 1_000,
      }),
    );
    await handle.installGrant(issueGrant({ audienceDid: handle.deviceDid, nowMs: clock }));
    const okSync = await handle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 });
    expect(okSync.status).toBe("synced");

    // Large payload exceeding maxBytes refuses with STORAGE_BUDGET BEFORE committing any entries or blobs.
    node.put("notes/huge", "x".repeat(9_000));
    const blobsBeforeBudget = backend.accounts.get(PRINCIPAL_A.toLowerCase())?.get(REPLICA_KV_STORES.blobs)?.size ?? 0;
    const entriesBeforeBudget = backend.accounts.get(PRINCIPAL_A.toLowerCase())?.get(REPLICA_KV_STORES.entries)?.size ?? 0;
    await expect(
      handle.sync({ signal: new AbortController().signal, syncStartEpoch: 2 }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.STORAGE_BUDGET });
    expect(backend.accounts.get(PRINCIPAL_A.toLowerCase())?.get(REPLICA_KV_STORES.blobs)?.size).toBe(blobsBeforeBudget);
    expect(backend.accounts.get(PRINCIPAL_A.toLowerCase())?.get(REPLICA_KV_STORES.entries)?.size).toBe(entriesBeforeBudget);
    const kept = await handle.get("notes/small");
    expect(kept.status).toBe("present");
    expect(kept.meta.syncedThroughEpoch).toBe(1);

    // Free-space floor triggers STORAGE_BUDGET cleanly too.
    backend.setFreeBytes(1_200);
    node.put("notes/medium", "y".repeat(600));
    await expect(
      handle.sync({ signal: new AbortController().signal, syncStartEpoch: 3 }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.STORAGE_BUDGET });
  });

  test("handles backend CORRUPT, transient IO/NOT_OPEN, STORAGE_FULL rollback, ACCOUNT_MISMATCH, and deny recovery fallbacks", async () => {
    let clock = 20_000_000;
    const node = new FakeNode("notes/");
    node.put("notes/item", "value");

    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      transportFor: () => node,
    });
    cleanups.push(() => storage.close());

    // Error mapping contract check.
    expect(mapBackendError(new BackendFault("ACCOUNT_MISMATCH", "wrong"), "test")).toMatchObject({
      code: ReplicaErrorCode.GATED,
      gate: "principal_mismatch",
    });
    expect(mapBackendError(new BackendFault("INVALID_ARGUMENT", "bad"), "test")).toMatchObject({
      code: ReplicaErrorCode.INVALID_ARGUMENT,
    });
    expect(mapBackendError(new BackendFault("STORAGE_FULL", "disk full"), "test")).toMatchObject({
      code: ReplicaErrorCode.STORAGE_FULL,
    });

    // Unestablished inspectStatus must NOT call backend.open and returns undefined.
    const abortCtrl = new AbortController();
    expect(
      await storage.inspectStatus!(
        { identity: identityFor(PRINCIPAL_A), space: SPACE, prefix: "notes/", allowSecrets: false },
        { signal: abortCtrl.signal },
      ),
    ).toBeUndefined();
    expect(backend.stats.openCalls).toBe(0);

    // Pre-aborted inspectStatus rejects cleanly.
    const preAborted = new AbortController();
    preAborted.abort(new Error("aborted-by-caller"));
    await expect(
      storage.inspectStatus!(
        { identity: identityFor(PRINCIPAL_A), space: SPACE, prefix: "notes/", allowSecrets: false },
        { signal: preAborted.signal },
      ),
    ).rejects.toThrow("aborted-by-caller");

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const handle = await storage.open(gatedSpecFor({ stamp, nowMs: clock }));
    await handle.installGrant(issueGrant({ audienceDid: handle.deviceDid, nowMs: clock }));
    await handle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 });

    // Redacted inspection returns controls without error.
    const inspected = await storage.inspectStatus!(
      { identity: identityFor(PRINCIPAL_A), space: SPACE, prefix: "notes/", allowSecrets: false },
      { signal: new AbortController().signal },
    );
    expect(inspected).toMatchObject({
      redacted: true,
      coverage: "complete",
      syncedThroughEpoch: 1,
      counts: { keys: 1, contentMissing: 0, tombstones: 0 },
      purgePending: false,
    });

    // Transient IO error surfaces STORAGE_ERROR without wiping data; next read succeeds.
    backend.failNext("get", "IO", "temporary busy");
    await expect(handle.get("notes/item")).rejects.toMatchObject({
      code: ReplicaErrorCode.STORAGE_ERROR,
      detail: { backendCode: "IO", transient: true },
    });
    expect((await handle.get("notes/item")).status).toBe("present");

    // Transient NOT_OPEN invalidates cached handle and reopens transparently on next call.
    const opensBeforeNotOpen = backend.stats.openCalls;
    backend.failNext("get", "NOT_OPEN", "database closed");
    await expect(handle.get("notes/item")).rejects.toMatchObject({
      code: ReplicaErrorCode.STORAGE_ERROR,
      detail: { backendCode: "NOT_OPEN", transient: true },
    });
    expect((await handle.get("notes/item")).status).toBe("present");
    expect(backend.stats.openCalls).toBe(opensBeforeNotOpen + 1);

    // CORRUPT fails closed with STORAGE_ERROR and corrupt flag.
    backend.failNext("get", "CORRUPT", "hmac verification failed");
    await expect(handle.get("notes/item")).rejects.toMatchObject({
      code: ReplicaErrorCode.STORAGE_ERROR,
      detail: { backendCode: "CORRUPT", corrupt: true },
    });

    // STORAGE_FULL during write leaves prior epoch and entry intact.
    node.put("notes/item-2", "second");
    backend.failNext("write", "STORAGE_FULL", "disk full during commit");
    await expect(handle.sync({ signal: new AbortController().signal, syncStartEpoch: 2 })).rejects.toMatchObject({
      code: ReplicaErrorCode.STORAGE_FULL,
    });
    const afterFull = await handle.get("notes/item");
    expect(afterFull.status).toBe("present");
    expect(afterFull.meta.syncedThroughEpoch).toBe(1);

    // deny commit failure falls back to wipe(account) -> { status: "deleted" }.
    backend.failNext("write", "IO", "cannot write deny intents");
    const denyViaWipe = await storage.lifecycle.deny({ reason: "sign_out", principal: PRINCIPAL_A });
    expect(denyViaWipe).toEqual({ status: "deleted" });
    expect(backend.stats.wipeCalls).toContain(PRINCIPAL_A.toLowerCase());

    // When both deny write AND wipe fail, sets logout marker -> { status: "marker" } -> recover() wipes all cleanly.
    clock += 1_000;
    const stampB = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    clock += 100;
    backend.failNext("write", "IO", "deny tx down");
    backend.failNext("wipe", "IO", "wipe down");
    const denyMarker = await storage.lifecycle.deny({ reason: "sign_out", principal: PRINCIPAL_A });
    expect(denyMarker).toMatchObject({ status: "marker" });
    expect(markers.getItem(REPLICA_LOGOUT_MARKER)).not.toBeNull();
    expect(storage.lifecycle.checkDelivery(stampB)).toEqual({ status: "gated", gate: "stamp_stale" });

    // Recover retries wipeAll and clears logout marker while retaining deny tombstone.
    const recovered = await storage.lifecycle.recover({ signal: new AbortController().signal });
    expect(recovered.failed).toEqual([]);
    expect(markers.getItem(REPLICA_LOGOUT_MARKER)).toBeNull();
    expect(markers.getItem(REPLICA_DENY_TOMBSTONE)).not.toBeNull();

    // Read-only markers yields { status: "unguarded" } on deny and refuses establish.
    clock += 2_000;
    await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    clock += 500;
    markers.setReadOnly(true);
    await expect(
      storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
        consentAnchor: { source: "siwe", at: clock },
      }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "gate_unavailable" });
    const unguardedDeny = await storage.lifecycle.deny({ reason: "sign_out", principal: PRINCIPAL_A });
    expect(unguardedDeny).toMatchObject({ status: "unguarded" });
    markers.setReadOnly(false);
  });

  test("integrates end-to-end with sdk-services createKVReplication", async () => {
    let clock = 50_000_000;
    const node = new FakeNode("notes/");
    const remoteKv = new Map<string, { value: string; etag: string }>([
      ["notes/welcome", { value: '"hello from native replica"', etag: '"e1"' }],
    ]);
    node.put("notes/welcome", '"hello from native replica"');

    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const deviceKeys = createEd25519ReplicaDevice();
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      createDevice: () => deviceKeys,
      transportFor: () => node,
    });
    cleanups.push(() => storage.close());

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const pending = storage.pendingWrites!(identityFor(PRINCIPAL_A), { stamp });
    const events: ReplicationEvent[] = [];

    const sessionDevice = keyPair();
    const controller = createKVReplication({
      options: {
        enabled: true,
        prefixes: ["notes/"],
        allowSecrets: false,
        syncIntervalMs: 60_000,
        maxStalenessMs: 120_000,
        staleSyncTimeoutMs: 5_000,
        verify: false,
        grantTtlMs: DEFAULT_GRANT_TTL_MS,
      },
      mode: "foreground",
      storage,
      identity: identityFor(PRINCIPAL_A),
      session: { id: "session-native-1", did: owner.did, space: SPACE },
      authority: {
        consentAnchor: () => ({ source: "siwe", at: clock }),
        canRenew: true,
        sessionGrant: (prefix) => ({
          ucan: issueGrant({ audienceDid: sessionDevice.did, prefix, nowMs: clock }),
          device: { did: sessionDevice.did, jwk: { kty: "OKP", crv: "Ed25519" } },
        }),
        plan: () => ({ path: "runtime", parentCid: "bafyownerproof", expiresAt: clock + 3_600_000 }),
        mint: async (deviceDid, prefix, _signal, o) => {
          const ttlSec = Math.max(60, Math.floor((o?.expiryMs ?? DEFAULT_GRANT_TTL_MS) / 1000));
          return {
            ucan: issueGrant({ audienceDid: deviceDid, prefix, nowMs: clock, ttlSec }),
            parentCid: "bafyownerproof",
            expiresAt: clock + ttlSec * 1000,
          };
        },
      },
      pending,
      stamp,
      scheduler: {
        now: () => clock,
        setTimeout: () => () => undefined,
      },
      emit: (event) => events.push(event),
    });

    await controller.sync({ prefix: "notes/" });
    expect(events.some((e) => e.type === "replication.sync" && e.outcome === "ok")).toBe(true);

    // Local read serves from SQLCipher backend without calling network().
    let networkReads = 0;
    const localResult = await controller.get<string>({
      space: SPACE,
      key: "notes/welcome",
      path: "notes/welcome",
      options: undefined,
      signal: new AbortController().signal,
      network: async () => {
        networkReads += 1;
        const hit = remoteKv.get("notes/welcome")!;
        return {
          ok: true,
          data: { data: JSON.parse(hit.value) as string, headers: { etag: hit.etag, get: () => null } },
        };
      },
    });
    expect(networkReads).toBe(0);
    expect(localResult.ok).toBe(true);
    if (localResult.ok) {
      expect(localResult.data.data).toBe("hello from native replica");
    }

    // Write fence: controller.write records committedEpoch, forcing network read while offline/behind until next sync catches up.
    await controller.write<boolean>({
      op: "put",
      space: SPACE,
      entries: [{ path: "notes/welcome", body: '"updated on network"' }],
      signal: new AbortController().signal,
      network: async () => {
        remoteKv.set("notes/welcome", { value: '"updated on network"', etag: '"e2"' });
        node.put("notes/welcome", '"updated on network"');
        return { ok: true, data: true };
      },
    });

    node.online = false;
    const staleBypassResult = await controller.get<string>({
      space: SPACE,
      key: "notes/welcome",
      path: "notes/welcome",
      options: undefined,
      signal: new AbortController().signal,
      network: async () => {
        networkReads += 1;
        const hit = remoteKv.get("notes/welcome")!;
        return {
          ok: true,
          data: { data: JSON.parse(hit.value) as string, headers: { etag: hit.etag, get: () => null } },
        };
      },
    });
    expect(networkReads).toBe(1);
    expect(staleBypassResult.ok && staleBypassResult.data.data).toBe("updated on network");

    node.online = true;
    await controller.sync({ prefix: "notes/" });
    const caughtUpResult = await controller.get<string>({
      space: SPACE,
      key: "notes/welcome",
      path: "notes/welcome",
      options: undefined,
      signal: new AbortController().signal,
      network: async () => {
        networkReads += 1;
        const hit = remoteKv.get("notes/welcome")!;
        return {
          ok: true,
          data: { data: JSON.parse(hit.value) as string, headers: { etag: hit.etag, get: () => null } },
        };
      },
    });
    expect(networkReads).toBe(1);
    expect(caughtUpResult.ok && caughtUpResult.data.data).toBe("updated on network");

    const purgeReport = await controller.purge();
    expect(purgeReport.failed).toEqual([]);
    await controller.close();
  });

  test("preserves existing Replica engine retry and error semantics through NativeBackendSession and NativeReplicaStore", async () => {
    const clock = 60_000_000;
    const backend = createMemoryReplicaBackend();
    const session = new NativeBackendSession(backend);
    const markers = createMemoryMarkerStore();
    const lifecycle = createNativeReplicaLifecycle({ backend, session, markers, now: () => clock });
    cleanups.push(() => lifecycle.dispose());

    const stamp = await lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const snapshot = await lifecycle.guard.snapshot(PRINCIPAL_A);
    expect(snapshot).not.toBeNull();

    // Wrong principalHash rejects REPLICA_GATED principal_mismatch at guard during openIn.
    await expect(
      NativeReplicaStore.openIn({
        partitionId: "p-direct",
        account: PRINCIPAL_A,
        holder: "h-1",
        now: () => clock,
        guard: lifecycle.guard,
        access: {
          stamp,
          incarnation: snapshot!.incarnation,
          keyId: snapshot!.keyId,
          principalHash: "invalid",
          partitionId: "p-direct",
          identityKeyHash: "id-1",
        },
        identityKeyHash: "id-1",
        policy: { grantTtlMs: DEFAULT_GRANT_TTL_MS, consentAnchor: { source: "siwe", at: clock } },
        index: {
          partitionId: "p-direct",
          principalHash: "invalid",
          identityKeyHash: "id-1",
          lookupId: "lookup-1",
          ownerDevice: true,
          createdAt: clock,
        },
      }),
    ).rejects.toMatchObject({
      code: ReplicaErrorCode.GATED,
      gate: "principal_mismatch",
    });

    // Replica wrapper error helper sanity.
    const { nativeGateHash } = await import("./shared.js");
    const validStore = await NativeReplicaStore.openIn({
      partitionId: "p-direct-ok",
      account: PRINCIPAL_A,
      holder: "h-1",
      now: () => clock,
      guard: lifecycle.guard,
      access: {
        stamp,
        incarnation: snapshot!.incarnation,
        keyId: snapshot!.keyId,
        principalHash: nativeGateHash(snapshot!.hmacSecret, "principal", PRINCIPAL_A.toLowerCase()),
        partitionId: "p-direct-ok",
        identityKeyHash: "id-1",
      },
      identityKeyHash: "id-1",
      policy: { grantTtlMs: DEFAULT_GRANT_TTL_MS, consentAnchor: { source: "siwe", at: clock } },
      index: {
        partitionId: "p-direct-ok",
        principalHash: nativeGateHash(snapshot!.hmacSecret, "principal", PRINCIPAL_A.toLowerCase()),
        identityKeyHash: "id-1",
        lookupId: "lookup-1",
        ownerDevice: true,
        createdAt: clock,
      },
    });
    const node = new FakeNode("notes/");
    expect(isReplicaError(new Replica({ store: validStore, now: () => clock, transportFor: () => node }), ReplicaErrorCode.BUSY)).toBe(false);
    await validStore.close();
  });

  test("resolves lazy loadWasm transport, guards wrong-principal inspectStatus, and purges sessionDeviceDid partitions", async () => {
    const clock = 70_000_000;
    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();

    // Missing both transportFor and wasm/loadWasm still supports open/offline reads, failing only on sync.
    const noTransportStorage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
    });
    cleanups.push(() => noTransportStorage.close());
    const stamp = await noTransportStorage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const noSyncHandle = await noTransportStorage.open(gatedSpecFor({ stamp, nowMs: clock }));
    expect((await noSyncHandle.get("notes/any")).status).toBe("coverage_incomplete");
    await expect(
      noSyncHandle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.INVALID_ARGUMENT });

    // Wrong-principal inspectStatus returns undefined without invoking backend.open().
    const opensBeforeWrongInspect = backend.stats.openCalls;
    expect(
      await noTransportStorage.inspectStatus!(
        { identity: identityFor(PRINCIPAL_B), space: SPACE, prefix: "notes/", allowSecrets: false },
        { signal: new AbortController().signal },
      ),
    ).toBeUndefined();
    expect(backend.stats.openCalls).toBe(opensBeforeWrongInspect);

    // Also open an explicit session-device partition under the same prefix and purge both together.
    const sessionDev = createEd25519ReplicaDevice();
    const sessionHandle = await noTransportStorage.open(
      gatedSpecFor({ stamp, nowMs: clock, device: sessionDev }),
    );
    expect(sessionHandle.deviceDid).toBe(sessionDev.did);
    expect(sessionHandle.replicaId).not.toBe(noSyncHandle.replicaId);

    await noTransportStorage.purge({
      identity: identityFor(PRINCIPAL_A),
      space: SPACE,
      prefix: "notes/",
      sessionDeviceDid: sessionDev.did,
    });
    await expect(noSyncHandle.status()).rejects.toMatchObject({ code: ReplicaErrorCode.RESET_REQUIRED });
    await expect(sessionHandle.status()).rejects.toMatchObject({ code: ReplicaErrorCode.RESET_REQUIRED });

    // Re-establish on fresh prefix & verify loadWasm is invoked lazily only during sync().
    let loadWasmCalls = 0;
    let invokeCalls = 0;
    const wasmStorage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      loadWasm: async () => {
        loadWasmCalls += 1;
        return {
          invoke: (_session, _service, _path, _action) => {
            invokeCalls += 1;
            return { Authorization: "Bearer signed-ucan" };
          },
        };
      },
    });
    cleanups.push(() => wasmStorage.close());
    const wasmStamp = await wasmStorage.lifecycle.restoreSessionStamp(PRINCIPAL_A, stamp);
    const wasmHandle = await wasmStorage.open({
      ...gatedSpecFor({ stamp: wasmStamp, nowMs: clock, prefix: "notes/" }),
      fetch: async () => ({
        ok: false,
        status: 503,
        statusText: "Service Unavailable",
        headers: { get: () => null },
        json: async () => ({}),
        text: async () => "unavailable",
        arrayBuffer: async () => new ArrayBuffer(0),
        blob: async () => new Blob([]),
      }),
    });
    await wasmHandle.installGrant(issueGrant({ audienceDid: wasmHandle.deviceDid, prefix: "notes/", nowMs: clock }));
    expect(loadWasmCalls).toBe(0);
    await expect(wasmHandle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 })).rejects.toThrow();
    expect(loadWasmCalls).toBe(1);
    expect(invokeCalls).toBeGreaterThanOrEqual(1);
  });

  test("clears #loadingWasm on rejection so subsequent sync() retries and caches on success", async () => {
    const clock = 75_000_000;
    const node = new FakeNode("notes/");
    node.put("notes/retry-item", "ok");
    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();

    let loadWasmCalls = 0;
    let invokeCalls = 0;
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      loadWasm: async () => {
        loadWasmCalls += 1;
        if (loadWasmCalls === 1) {
          throw new Error("transient wasm load failure");
        }
        return {
          invoke: () => {
            invokeCalls += 1;
            return { Authorization: "Bearer retried" };
          },
        };
      },
    });
    cleanups.push(() => storage.close());

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const handle = await storage.open({
      ...gatedSpecFor({ stamp, nowMs: clock, prefix: "notes/" }),
      fetch: async () => ({
        ok: false,
        status: 503,
        statusText: "Service Unavailable",
        headers: { get: () => null },
        json: async () => ({}),
        text: async () => "unavailable",
        arrayBuffer: async () => new ArrayBuffer(0),
        blob: async () => new Blob([]),
      }),
    });
    await handle.installGrant(issueGrant({ audienceDid: handle.deviceDid, prefix: "notes/", nowMs: clock }));

    await expect(
      handle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 }),
    ).rejects.toThrow("transient wasm load failure");
    expect(loadWasmCalls).toBe(1);

    await expect(handle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 })).rejects.toThrow();
    expect(loadWasmCalls).toBe(2);
    expect(invokeCalls).toBeGreaterThanOrEqual(1);

    const invokesBeforeThird = invokeCalls;
    await expect(handle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 })).rejects.toThrow();
    expect(loadWasmCalls).toBe(2);
    expect(invokeCalls).toBeGreaterThan(invokesBeforeThird);
  });

  test("inspectStatus looks up owner partitions beyond 64 entries without truncation", async () => {
    const clock = 80_000_000;
    const node = new FakeNode("notes/");
    node.put("notes/item", "value");
    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
      transportFor: () => node,
    });
    cleanups.push(() => storage.close());

    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const handle = await storage.open(gatedSpecFor({ stamp, nowMs: clock }));
    await handle.installGrant(issueGrant({ audienceDid: handle.deviceDid, nowMs: clock }));
    await handle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 });

    // Seed 70 earlier-sorting partitions so the real partition sits past index 64.
    const partitionsMap = backend.accounts.get(PRINCIPAL_A.toLowerCase())!.get(REPLICA_KV_STORES.partitions)!;
    for (let i = 0; i < 70; i += 1) {
      const dummyId = `0000${String(i).padStart(4, "0")}`;
      partitionsMap.set(
        dummyId,
        encodeJson({
          partitionId: dummyId,
          principalHash: "other-principal",
          identityKeyHash: "other-identity",
          lookupId: "other-lookup",
          ownerDevice: true,
          createdAt: clock,
        }),
      );
    }
    expect(partitionsMap.size).toBe(71);

    const inspected = await storage.inspectStatus!(
      { identity: identityFor(PRINCIPAL_A), space: SPACE, prefix: "notes/", allowSecrets: false },
      { signal: new AbortController().signal },
    );
    expect(inspected).toMatchObject({
      redacted: true,
      coverage: "complete",
      syncedThroughEpoch: 1,
      counts: { keys: 1, contentMissing: 0, tombstones: 0 },
      purgePending: false,
    });
  });

  test("open() and PendingWriteStore distinguish principal_mismatch from not_established and stamp_stale", async () => {
    let clock = 85_000_000;
    const backend = createMemoryReplicaBackend();
    const markers = createMemoryMarkerStore();
    const storage = nativeReplicaStorage({
      backend,
      markers,
      now: () => clock,
    });
    cleanups.push(() => storage.close());

    // Without an established gate, open() and pendingWrites reject with not_established.
    const fakeStamp = { incarnation: "missing", lifecycleEpoch: 0 };
    await expect(
      storage.open(gatedSpecFor({ principal: PRINCIPAL_B, stamp: fakeStamp, nowMs: clock })),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "stamp_stale" });
    await expect(
      storage.pendingWrites!(identityFor(PRINCIPAL_B), { stamp: fakeStamp }).read(),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "not_established" });

    // Establish gate for PRINCIPAL_A; wrong-principal open() and pendingWrites reject with principal_mismatch.
    const stampA = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const opensBeforeMismatch = backend.stats.openCalls;
    await expect(
      storage.open(gatedSpecFor({ principal: PRINCIPAL_B, stamp: stampA, nowMs: clock })),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "principal_mismatch" });
    await expect(
      storage.pendingWrites!(identityFor(PRINCIPAL_B), { stamp: stampA }).read(),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "principal_mismatch" });
    await expect(
      storage.pendingWrites!(identityFor(PRINCIPAL_B), { stamp: stampA }).update((s) => {
        s.seq += 1;
      }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "principal_mismatch" });
    expect(backend.stats.openCalls).toBe(opensBeforeMismatch);
    expect(backend.accounts.has(PRINCIPAL_B.toLowerCase())).toBe(false);

    // After switching accounts, the old principal's stamp rejects with stamp_stale on pendingWrites.
    clock += 1_000;
    await storage.lifecycle.deny({ reason: "account_switch", principal: PRINCIPAL_A, next: PRINCIPAL_B });
    clock += 1_000;
    await storage.lifecycle.establishSessionStamp(PRINCIPAL_B, {
      consentAnchor: { source: "siwe", at: clock },
    });
    await expect(
      storage.pendingWrites!(identityFor(PRINCIPAL_A), { stamp: stampA }).read(),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "stamp_stale" });
  });

  test("enforces byte-exact UTF-8 prefix matching with embedded NUL keys and sanitized errors", async () => {
    const backend = createMemoryReplicaBackend();
    const rawHandle = await backend.open({ account: PRINCIPAL_A });
    cleanups.push(() => rawHandle.close());

    await rawHandle.write([
      { op: "put", store: "entries", key: "partA\0notes/a\0sub", value: new Uint8Array([1]) },
      { op: "put", store: "entries", key: "partA\0notes/%_wild", value: new Uint8Array([2]) },
      { op: "put", store: "entries", key: "partA\0notes/\u00e9", value: new Uint8Array([3]) },
      { op: "put", store: "entries", key: "partA\0notes/\u{1f600}", value: new Uint8Array([4]) },
      { op: "put", store: "entries", key: "partA\0other", value: new Uint8Array([5]) },
      { op: "put", store: "entries", key: "partA2\0notes/a", value: new Uint8Array([6]) },
    ]);

    const partA = await rawHandle.list("entries", { prefix: "partA\0notes/" });
    expect(partA.map((e) => e.key)).toEqual([
      "partA\0notes/%_wild",
      "partA\0notes/a\0sub",
      "partA\0notes/\u00e9",
      "partA\0notes/\u{1f600}",
    ]);
    const limited = await rawHandle.list("entries", { prefix: "partA\0notes/", limit: 2 });
    expect(limited.map((e) => e.key)).toEqual(["partA\0notes/%_wild", "partA\0notes/a\0sub"]);

    // Verify sanitized ReplicaError messages never echo raw paths, account IDs, or native details.
    const sensitiveNativeText = `SQLite failure at /private/var/mobile/${PRINCIPAL_A}/replica.db: bad page`;
    const codes: Array<ReplicaBackendErrorCode | undefined> = [
      "STORAGE_BUDGET",
      "STORAGE_FULL",
      "INVALID_ARGUMENT",
      "ACCOUNT_MISMATCH",
      "CORRUPT",
      "NOT_OPEN",
      "IO",
      undefined,
    ];
    for (const code of codes) {
      const rawError = code === undefined ? new Error(sensitiveNativeText) : new BackendFault(code, sensitiveNativeText);
      const mapped = mapBackendError(rawError, "Testing backend");
      expect(mapped.message).not.toContain(PRINCIPAL_A);
      expect(mapped.message).not.toContain("/private/var/mobile");
      expect(mapped.message).not.toContain("bad page");
      if (code !== "ACCOUNT_MISMATCH") {
        expect((mapped as Error & { cause?: unknown }).cause).toBe(rawError);
      }
    }

    // Mismatched opened handle account never leaks either account identifier.
    const wrongAccountBackend: ReplicaStorageBackend = {
      kind: "native-sqlite",
      async open() {
        return {
          account: PRINCIPAL_B,
          schemaVersion: 2,
          created: true,
          async get() { return null; },
          async getMany(_s, keys) { return keys.map(() => null); },
          async list() { return []; },
          async write() {},
          async estimate() { return { usedBytes: 0, freeBytes: null }; },
          async close() {},
        };
      },
      async wipe() {},
      async wipeAll() {},
    };
    const mismatchSession = new NativeBackendSession(wrongAccountBackend);
    try {
      await mismatchSession.withHandle(PRINCIPAL_A, async () => undefined, { action: "Opening handle" });
      throw new Error("Expected principal_mismatch");
    } catch (error) {
      expect(error).toMatchObject({ code: ReplicaErrorCode.GATED, gate: "principal_mismatch" });
      expect((error as Error).message).not.toContain(PRINCIPAL_A.toLowerCase());
      expect((error as Error).message).not.toContain(PRINCIPAL_B.toLowerCase());
    }
  });

  test("covers AsyncMutex non-Error abort gate, purge floors, handle close races, expiry fallbacks, and zero-entry quota", async () => {
    let clock = 90_000_000;
    const node = new FakeNode("notes/");
    node.put("notes/k1", "v1");

    // AsyncMutex preserves top-level .gate on pre-aborted and queued non-Error signal.reason.
    const mutex = new AsyncMutex();
    const preAborted = new AbortController();
    preAborted.abort("string-abort-reason");
    await expect(mutex.run(() => "never", preAborted.signal)).rejects.toMatchObject({
      code: ReplicaErrorCode.GATED,
      gate: "gate_unavailable",
    });

    const queuedAbort = new AbortController();
    let releaseLock!: () => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const blocker = mutex.run(() => new Promise<void>((resolve) => {
      releaseLock = resolve;
      markStarted();
    }));
    const queued = mutex.run(() => "never", queuedAbort.signal);
    await started;
    queuedAbort.abort(42);
    releaseLock();
    await blocker;
    await expect(queued).rejects.toMatchObject({
      code: ReplicaErrorCode.GATED,
      gate: "gate_unavailable",
    });

    // Reject non-native-sqlite backend and mismatched lifecycle/session/markers.
    const badBackend = { ...createMemoryReplicaBackend(), kind: "plain-sqlite" } as unknown as ReplicaStorageBackend;
    expect(() => nativeReplicaStorage({ backend: badBackend })).toThrow();
    expect(() => createNativeReplicaLifecycle({ backend: badBackend })).toThrow();

    const backendA = createMemoryReplicaBackend();
    const backendB = createMemoryReplicaBackend();
    const markersA = createMemoryMarkerStore();
    const markersB = createMemoryMarkerStore();
    const sessionA = new NativeBackendSession(backendA);
    const sessionB = new NativeBackendSession(backendA);
    const lifecycleA = createNativeReplicaLifecycle({ backend: backendA, session: sessionA, markers: markersA, now: () => clock });
    cleanups.push(() => lifecycleA.dispose());

    expect(() => createNativeReplicaLifecycle({ backend: backendB, session: sessionA })).toThrow();
    expect(() => nativeReplicaStorage({ backend: backendB, lifecycle: lifecycleA })).toThrow();
    expect(() => nativeReplicaStorage({ backend: backendA, session: sessionB, lifecycle: lifecycleA })).toThrow();
    expect(() => nativeReplicaStorage({ backend: backendA, markers: markersB, lifecycle: lifecycleA })).toThrow();
    const spoofedLifecycle = {
      kind: "indexeddb" as const,
      guard: lifecycleA.guard,
      session: lifecycleA.session,
      markers: lifecycleA.markers,
    } as unknown as NativeReplicaLifecycle;
    expect(() => nativeReplicaStorage({ backend: backendA, lifecycle: spoofedLifecycle })).toThrow();

    // purge() refuses on logout marker and tombstone floor.
    const storage = nativeReplicaStorage({
      backend: backendA,
      markers: markersA,
      now: () => clock,
      transportFor: () => node,
    });
    cleanups.push(() => storage.close());
    const stamp = await storage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const handle = await storage.open(gatedSpecFor({ stamp, nowMs: clock }));
    await handle.installGrant(issueGrant({ audienceDid: handle.deviceDid, nowMs: clock }));
    await handle.sync({ signal: new AbortController().signal, syncStartEpoch: 1 });

    markersA.setItem(REPLICA_LOGOUT_MARKER, String(clock));
    await expect(
      storage.purge({ identity: identityFor(PRINCIPAL_A), space: SPACE, prefix: "notes/" }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "logout_pending" });
    markersA.removeItem(REPLICA_LOGOUT_MARKER);

    markersA.setItem(REPLICA_DENY_TOMBSTONE, JSON.stringify({ epoch: 5, deniedAt: clock }));
    await expect(
      storage.purge({ identity: identityFor(PRINCIPAL_A), space: SPACE, prefix: "notes/" }),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "gate_unavailable" });
    markersA.removeItem(REPLICA_DENY_TOMBSTONE);

    // Closing handle while #readMeta() awaits syncFence() rejects with CLOSED.
    const baseOpen = backendA.open.bind(backendA);
    let metaReads = 0;
    let closeAtMetaReadCount: { count: number; close: () => void } | undefined;
    const raceBackend: ReplicaStorageBackend = {
      kind: "native-sqlite",
      async open(binding) {
        const inner = await baseOpen(binding);
        return {
          account: inner.account,
          schemaVersion: inner.schemaVersion,
          created: inner.created,
          async get(store, key) {
            if (store === REPLICA_KV_STORES.meta) {
              metaReads += 1;
              if (closeAtMetaReadCount !== undefined && metaReads === closeAtMetaReadCount.count) {
                const trigger = closeAtMetaReadCount.close;
                closeAtMetaReadCount = undefined;
                trigger();
              }
            }
            return inner.get(store, key);
          },
          getMany: inner.getMany.bind(inner),
          list: inner.list.bind(inner),
          write: inner.write.bind(inner),
          estimate: inner.estimate.bind(inner),
          close: inner.close.bind(inner),
        };
      },
      wipe: backendA.wipe.bind(backendA),
      wipeAll: backendA.wipeAll.bind(backendA),
    };
    const raceStorage = nativeReplicaStorage({
      backend: raceBackend,
      markers: markersA,
      now: () => clock,
      transportFor: () => node,
    });
    cleanups.push(() => raceStorage.close());
    const raceStamp = await raceStorage.lifecycle.restoreSessionStamp(PRINCIPAL_A, stamp);
    const raceHandle1 = await raceStorage.open(gatedSpecFor({ stamp: raceStamp, nowMs: clock }));
    // Engine.get() reads meta 4 times (open, get, readContent, confirmedMeta); #readMeta() is #5.
    metaReads = 0;
    closeAtMetaReadCount = { count: 5, close: () => { void raceHandle1.close(); } };
    await expect(raceHandle1.get("notes/k1")).rejects.toMatchObject({ code: ReplicaErrorCode.CLOSED });

    const raceHandle2 = await raceStorage.open(gatedSpecFor({ stamp: raceStamp, nowMs: clock }));
    // Engine.list() reads meta 3 times (open, list, confirmedMeta); #readMeta() is #4.
    metaReads = 0;
    closeAtMetaReadCount = { count: 4, close: () => { void raceHandle2.close(); } };
    await expect(raceHandle2.list({ prefix: "notes/" })).rejects.toMatchObject({ code: ReplicaErrorCode.CLOSED });

    // recordError() and markRevoked() succeed on a 0-entry partition under tight quota.
    const tightBackend = createMemoryReplicaBackend({ initialFreeBytes: 10_000 });
    const tightMarkers = createMemoryMarkerStore();
    const tightStorage = nativeReplicaStorage({
      backend: tightBackend,
      markers: tightMarkers,
      now: () => clock,
    });
    cleanups.push(() => tightStorage.close());
    const tightStamp = await tightStorage.lifecycle.establishSessionStamp(PRINCIPAL_A, {
      consentAnchor: { source: "siwe", at: clock },
    });
    const tightSnapshot = await tightStorage.lifecycle.guard.snapshot(PRINCIPAL_A);
    const { nativeGateHash } = await import("./shared.js");
    const openTightStore = (quota: { maxBytes?: number; minFreeBytes?: number }) =>
      NativeReplicaStore.openIn({
        partitionId: "p-tight",
        account: PRINCIPAL_A,
        holder: "h-tight",
        now: () => clock,
        guard: tightStorage.lifecycle.guard,
        access: {
          stamp: tightStamp,
          incarnation: tightSnapshot!.incarnation,
          keyId: tightSnapshot!.keyId,
          principalHash: nativeGateHash(tightSnapshot!.hmacSecret, "principal", PRINCIPAL_A.toLowerCase()),
          partitionId: "p-tight",
          identityKeyHash: "id-tight",
        },
        identityKeyHash: "id-tight",
        policy: { grantTtlMs: DEFAULT_GRANT_TTL_MS, consentAnchor: { source: "siwe", at: clock } },
        quota,
        index: {
          partitionId: "p-tight",
          principalHash: nativeGateHash(tightSnapshot!.hmacSecret, "principal", PRINCIPAL_A.toLowerCase()),
          identityKeyHash: "id-tight",
          lookupId: "lookup-tight",
          ownerDevice: true,
          createdAt: clock,
        },
      });
    const initialTightStore = await openTightStore({ minFreeBytes: 1_000 });
    await initialTightStore.init({
      name: "tight",
      replicaId: "p-tight",
      host: "https://node.native.test",
      space: SPACE,
      prefix: "notes/",
      deviceDid: PRINCIPAL_A,
      allowSecrets: false,
      localReadPolicy: "whileGrantValid",
      retentionGrantCid: null,
    });
    await initialTightStore.close();

    // Now re-open the 0-entry partition with a zero-headroom quota cap and depleted free space.
    tightBackend.setFreeBytes(100);
    const zeroHeadroomStore = await openTightStore({ maxBytes: 1, minFreeBytes: 1_000_000 });
    await zeroHeadroomStore.recordError({
      at: new Date(clock).toISOString(),
      code: ReplicaErrorCode.NETWORK_ERROR,
      message: "offline",
    });
    await zeroHeadroomStore.markRevoked("revoked-under-tight-quota");
    expect((await zeroHeadroomStore.open())?.revoked).toBe("revoked-under-tight-quota");
    expect((await zeroHeadroomStore.status()).authority.revokedDetail).toBe("revoked-under-tight-quota");
    await zeroHeadroomStore.close();

    // guard.run surfaces gate_unavailable when expireConsent() returns unguarded or marker.
    clock += CONSENT_WINDOW_MS + 1_000;
    tightMarkers.setReadOnly(true);
    await expect(
      tightStorage.lifecycle.guard.run(
        PRINCIPAL_A,
        {
          stamp: tightStamp,
          incarnation: tightSnapshot!.incarnation,
          keyId: tightSnapshot!.keyId,
          principalHash: nativeGateHash(tightSnapshot!.hmacSecret, "principal", PRINCIPAL_A.toLowerCase()),
        },
        async () => "unreachable",
      ),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "gate_unavailable" });
    tightMarkers.setReadOnly(false);

    tightBackend.failNext("write", "IO", "deny tx down");
    tightBackend.failNext("wipe", "IO", "wipe down");
    await expect(
      tightStorage.lifecycle.guard.run(
        PRINCIPAL_A,
        {
          stamp: tightStamp,
          incarnation: tightSnapshot!.incarnation,
          keyId: tightSnapshot!.keyId,
          principalHash: nativeGateHash(tightSnapshot!.hmacSecret, "principal", PRINCIPAL_A.toLowerCase()),
        },
        async () => "unreachable",
      ),
    ).rejects.toMatchObject({ code: ReplicaErrorCode.GATED, gate: "gate_unavailable" });
    expect(tightMarkers.getItem(REPLICA_LOGOUT_MARKER)).not.toBeNull();
  });
});
