/**
 * `@tinycloud/replica/kv-storage/native`: main-thread `ReplicaGatedStorage` over
 * an encrypted-at-rest platform `ReplicaStorageBackend` (SQLCipher plugin on
 * iOS/Android/macOS). Implements the full Phase 2 lifecycle gate, batched
 * `getMany`, byte-exact UTF-8 prefix `list`, single-atomic `write(ops)` commits
 * with `secure_delete`, durable `pendingWrites`, quota ledger accounting, and
 * redacted `inspectStatus`.
 */
import type { InvokeAnyFunction, InvokeFunction } from "@tinycloud/sdk-services";
import { ServiceContext } from "@tinycloud/sdk-services/context";
import { KVService } from "@tinycloud/sdk-services/kv";
import {
  canonicalReplicationIdentity,
  replicationIdentityKey,
  type KVReplicaSpec,
  type LocalGetResult,
  type LocalListResult,
  type LocalReplicaStatus,
  type LocalSyncResult,
  type PendingWriteStore,
  type PurgeTarget,
  type ReplicaDevice,
  type ReplicaGatedHandle,
  type ReplicaGatedSpec,
  type ReplicaGatedStorage,
  type ReplicaGrantInfo,
  type ReplicaInspectedStatus,
  type ReplicaLifecycleGate,
  type ReplicaPartitionIndexEntry,
  type ReplicaPeerCommit,
  type ReplicaSessionStamp,
  type ReplicationIdentity,
} from "@tinycloud/sdk-services/kv/replication";
import { REPLICA_KV_STORES as KV_STORES } from "@tinycloud/sdk-services/kv/replication/contractConstants";

import { principalOf } from "../did.js";
import { Replica, type ReadMeta } from "../engine.js";
import { ReplicaError, ReplicaErrorCode, gatedError } from "../errors.js";
import { assertGrantInstallable, grantUnconstrained, parseUcanGrant } from "../grant.js";
import { assertBrowserReadThroughScope, assertFolderPrefix } from "../scope.js";
import { kvSyncTransport } from "../transport.js";
import type { GrantRecord, ReplicaTransport } from "../types.js";
import {
  AsyncMutex,
  NativeBackendSession,
  backendErrorCodeOf,
  mapBackendError,
  type ReplicaBackendEntry,
  type ReplicaBackendErrorCode,
  type ReplicaBackendEstimate,
  type ReplicaBackendWriteOp,
  type ReplicaStorageBackend,
  type ReplicaStorageBackendHandle,
} from "./backend.js";
import { decodeJson } from "./codec.js";
import { grantInfoOf } from "./grantInfo.js";
import {
  NATIVE_LIFECYCLE_BRAND,
  createNativeReplicaLifecycle,
  buildErasePartitionOps,
  readGatePointer,
  readNativeGateRecord,
  validNativeGateHmac,
  type NativeGateContext,
  type NativeGateGuard,
  type NativeGateHmacRecord,
  type NativeGatePointer,
  type NativeGateRecord,
  type NativeGateSnapshot,
  type NativeReplicaLifecycle,
  type NativeReplicaLifecycleOptions,
} from "./nativeLifecycle.js";
import {
  NativePendingWriteStore,
  NativeReplicaStore,
  ensureNativeOwnerDevice,
  inspectNativeMetaRow,
  type NativeReplicaStoreOptions,
} from "./nativeStore.js";
import {
  assertValidGrantPolicy,
  browserMarkerStore,
  createEd25519ReplicaDevice,
  createMemoryMarkerStore,
  denyFloor,
  errorCodeOf,
  logoutMarkerSet,
  nativeGateHash,
  nativePrincipalDigest,
  purgePendingFor,
  randomHex,
  readTombstone,
  recoverLifecycleWithTimeout,
  type DenyTombstone,
  type NativeLifecycleMarkerStore,
} from "./shared.js";

export { ReplicaError, ReplicaErrorCode, isReplicaError } from "../errors.js";
export {
  AsyncMutex,
  NativeBackendSession,
  backendErrorCodeOf,
  mapBackendError,
  type ReplicaBackendEntry,
  type ReplicaBackendErrorCode,
  type ReplicaBackendEstimate,
  type ReplicaBackendWriteOp,
  type ReplicaStorageBackend,
  type ReplicaStorageBackendHandle,
} from "./backend.js";
export {
  createNativeReplicaLifecycle,
  type NativeGateContext,
  type NativeGateGuard,
  type NativeGateHmacRecord,
  type NativeGatePointer,
  type NativeGateRecord,
  type NativeGateSnapshot,
  type NativeReplicaLifecycle,
  type NativeReplicaLifecycleOptions,
} from "./nativeLifecycle.js";
export {
  NativePendingWriteStore,
  NativeReplicaStore,
  type NativeReplicaStoreOptions,
} from "./nativeStore.js";
export {
  browserMarkerStore,
  createEd25519ReplicaDevice,
  createMemoryMarkerStore,
  type NativeLifecycleMarkerStore,
} from "./shared.js";

/**
 * Minimal signing bindings needed when constructing the default `KVService`
 * sync transport without coupling package types to `@tinycloud/web-sdk-wasm`.
 */
export interface NativeReplicaWasmBindings {
  invoke: InvokeFunction;
  invokeAny?: InvokeAnyFunction;
}

export interface NativeReplicaStorageOptions {
  /** Encrypted-at-rest native persistence backend (`kind: "native-sqlite"`, with `secure_delete`). */
  backend: ReplicaStorageBackend;
  /** Optional shared session serializer; created from `backend` when omitted. */
  session?: NativeBackendSession;
  /** Out-of-DB marker storage; defaults to `browserMarkerStore()` (`localStorage`). */
  markers?: NativeLifecycleMarkerStore;
  /** Optional pre-created native lifecycle gate sharing `backend` and `markers`. */
  lifecycle?: NativeReplicaLifecycle;
  /** Optional owner device key generator; defaults to pure-JS Ed25519 `createEd25519ReplicaDevice`. */
  createDevice?: () => Promise<ReplicaDevice> | ReplicaDevice;
  /** Custom sync transport factory; overrides `wasm`/`loadWasm` when supplied. */
  transportFor?: (grant: GrantRecord, spec: ReplicaGatedSpec, device: ReplicaDevice) => ReplicaTransport;
  /** Synchronous signing bindings used by the default `KVService` sync transport. */
  wasm?: NativeReplicaWasmBindings;
  /** Async loader for signing bindings, invoked lazily on first `sync()`. */
  loadWasm?: () => Promise<NativeReplicaWasmBindings>;
  /** Optional callback invoked after committed consent expiry deletes gate key rows or wipes the account store. */
  onConsentExpired?: (stamp: ReplicaSessionStamp) => void;
  /** Millisecond clock shared with lifecycle and store; defaults to `Date.now`. */
  now?: () => number;
  /** Optional default `maxBytes` passed when opening the backend account handle. */
  defaultMaxBytes?: number;
}

export interface NativeReplicaStorage extends ReplicaGatedStorage {
  readonly kind: "indexeddb";
  readonly backendKind: ReplicaStorageBackend["kind"];
  readonly lifecycle: NativeReplicaLifecycle;
  close(): Promise<void>;
}

const INSPECT_TIMEOUT_MS = 3_000;

function isNativeLifecycle(value: unknown): value is NativeReplicaLifecycle {
  return (
    value !== null &&
    typeof value === "object" &&
    NATIVE_LIFECYCLE_BRAND in value &&
    (value as Record<PropertyKey, unknown>)[NATIVE_LIFECYCLE_BRAND] === true &&
    "guard" in value &&
    "session" in value &&
    "markers" in value &&
    "kind" in value &&
    value.kind === "indexeddb"
  );
}

class NativeReplicaHandle implements ReplicaGatedHandle {
  readonly spec: ReplicaGatedSpec;
  readonly deviceDid: string;
  readonly replicaId: string;
  readonly #storage: NativeReplicaStorageImpl;
  readonly #lifecycle: NativeReplicaLifecycle;
  readonly #stamp: ReplicaSessionStamp;
  readonly #device: ReplicaDevice;
  readonly #store: NativeReplicaStore;
  readonly #closeAbort = new AbortController();
  readonly #syncs = new Set<Promise<unknown>>();
  #closed = false;

  constructor(options: {
    storage: NativeReplicaStorageImpl;
    lifecycle: NativeReplicaLifecycle;
    stamp: ReplicaSessionStamp;
    spec: ReplicaGatedSpec;
    device: ReplicaDevice;
    replicaId: string;
    store: NativeReplicaStore;
  }) {
    this.#storage = options.storage;
    this.#lifecycle = options.lifecycle;
    this.#stamp = options.stamp;
    this.spec = options.spec;
    this.#device = options.device;
    this.deviceDid = options.spec.device?.did ?? principalOf(options.device.did);
    this.replicaId = options.replicaId;
    this.#store = options.store;
  }

  acceptsPeerCommit(replicaId: string, sourceHandle: NativeReplicaHandle): boolean {
    return (
      !this.#closed &&
      sourceHandle !== this &&
      this.replicaId === replicaId &&
      this.#lifecycle.deliverable(this.#stamp)
    );
  }

  #assertLive(): void {
    if (this.#closed) throw new ReplicaError(ReplicaErrorCode.CLOSED, "The replica handle is closed.");
    if (!this.#lifecycle.deliverable(this.#stamp)) throw gatedError("stamp_stale", "The replica session ended.");
  }

  async #readMeta(meta: ReadMeta): Promise<LocalGetResult["meta"]> {
    const { syncedThroughEpoch } = await this.#store.syncFence();
    return {
      asOf: meta.asOf,
      coverage: meta.coverage,
      authority: meta.authority,
      syncedThroughEpoch,
    };
  }

  async get(key: string): Promise<LocalGetResult> {
    this.#assertLive();
    const result = await new Replica({ store: this.#store, now: this.#storage.now }).get(key);
    this.#assertLive();
    const meta = await this.#readMeta(result.meta);
    this.#assertLive();
    switch (result.status) {
      case "present":
        return {
          status: "present",
          key,
          value: new Uint8Array(result.value),
          etag: result.etag,
          metadata: result.metadata,
          meta,
        };
      case "content_missing":
        return { status: "content_missing", key, etag: result.etag, metadata: result.metadata, meta };
      default:
        return { status: result.status, key, meta };
    }
  }

  async list(options: { prefix: string; after?: string; limit?: number }): Promise<LocalListResult> {
    this.#assertLive();
    const result = await new Replica({ store: this.#store, now: this.#storage.now }).list({
      prefix: options.prefix,
      ...(options.after === undefined ? {} : { after: options.after }),
      ...(options.limit === undefined ? {} : { limit: options.limit }),
    });
    this.#assertLive();
    const meta = await this.#readMeta(result.meta);
    this.#assertLive();
    return { keys: result.entries.map((entry) => entry.key), meta };
  }

  async grant(): Promise<ReplicaGrantInfo | null> {
    this.#assertLive();
    const state = await this.#store.open();
    this.#assertLive();
    return state === null ? null : grantInfoOf(state, this.spec);
  }

  async installGrant(ucan: string): Promise<ReplicaGrantInfo> {
    this.#assertLive();
    const parsed = parseUcanGrant(ucan);
    assertGrantInstallable(parsed, {
      deviceDid: principalOf(this.#device.did),
      space: this.spec.space,
      prefix: this.spec.prefix,
      now: this.#storage.now(),
    });
    if (!grantUnconstrained(parsed, this.spec.space, this.spec.prefix)) {
      throw new ReplicaError(
        ReplicaErrorCode.GRANT_NOT_COVERING,
        "The grant's get or sync coverage carries caveats; re-mint instead of installing it.",
      );
    }
    await this.#store.installGrant(parsed);
    const info = await this.grant();
    if (info === null) throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, "The replica has not been created.");
    return info;
  }

  sync(options: { signal: AbortSignal; syncStartEpoch: number }): Promise<LocalSyncResult> {
    const running = this.#sync(options);
    const settled = running.then(
      () => undefined,
      () => undefined,
    );
    this.#syncs.add(settled);
    void settled.then(() => this.#syncs.delete(settled));
    return running;
  }

  async #sync(options: { signal: AbortSignal; syncStartEpoch: number }): Promise<LocalSyncResult> {
    options.signal.throwIfAborted();
    this.#assertLive();

    const resolver = await this.#storage.resolveTransportFactory();
    this.#assertLive();

    if (!this.#storage.tryBeginSync(this.replicaId)) {
      return { status: "busy" };
    }

    const combinedAbort = new AbortController();
    const forwardCallerAbort = (): void => combinedAbort.abort(options.signal.reason);
    const forwardCloseAbort = (): void =>
      combinedAbort.abort(new ReplicaError(ReplicaErrorCode.CLOSED, "The replica handle is closed."));
    if (options.signal.aborted) forwardCallerAbort();
    else options.signal.addEventListener("abort", forwardCallerAbort, { once: true });
    if (this.#closeAbort.signal.aborted) forwardCloseAbort();
    else this.#closeAbort.signal.addEventListener("abort", forwardCloseAbort, { once: true });

    let pages = 0;
    let outcome: LocalSyncResult | undefined;
    try {
      await this.#store.claimWriterLock();
      const engine = new Replica({
        store: this.#store,
        now: this.#storage.now,
        transportFor: (record) => resolver(record, this.spec, this.#device),
        ...(this.spec.contentFetch === undefined ? {} : { contentFetch: this.spec.contentFetch }),
        onCommit: () => {
          pages += 1;
        },
      });
      const report = await engine.sync({
        signal: combinedAbort.signal,
        finish: async (lease) => {
          this.#assertLive();
          await this.#store.completeSync(lease, options.syncStartEpoch);
        },
      });
      this.#assertLive();
      const synced: LocalSyncResult = {
        status: "synced",
        pages: report.pages,
        changes: report.changes,
        deleted: report.deleted,
        fetched: report.fetched,
        contentMissing: report.contentMissing,
        coverage: report.coverage,
        syncedThroughEpoch: options.syncStartEpoch,
      };
      outcome = synced;
      return synced;
    } finally {
      options.signal.removeEventListener("abort", forwardCallerAbort);
      this.#closeAbort.signal.removeEventListener("abort", forwardCloseAbort);
      this.#storage.endSync(this.replicaId);
      if (pages > 0 && !this.#closed) {
        const fence = await this.#store.syncFence().catch(() => undefined);
        if (fence !== undefined) {
          const info: ReplicaPeerCommit = {
            at: this.#storage.now(),
            syncedThroughEpoch: fence.syncedThroughEpoch,
            ...(outcome?.status === "synced" ? { changes: outcome.changes, coverage: outcome.coverage } : {}),
          };
          this.#storage.notifyPeerCommit(this.replicaId, this, info);
        }
      }
    }
  }

  async status(): Promise<LocalReplicaStatus> {
    this.#assertLive();
    const engine = new Replica({ store: this.#store, now: this.#storage.now });
    const [report, fence, state, purgePending] = await Promise.all([
      engine.status(),
      this.#store.syncFence(),
      this.#store.open(),
      purgePendingFor(this.#lifecycle, this.replicaId, null),
    ]);
    this.#assertLive();
    return {
      coverage: report.coverage,
      lastSyncAt: report.lastSyncAt,
      syncedThroughEpoch: fence.syncedThroughEpoch,
      authority: { state: report.authority.state, expiresAt: report.authority.expiresAt },
      grant: state === null ? null : grantInfoOf(state, this.spec),
      counts: report.counts,
      bytes: report.bytes,
      lastError: report.lastError,
      persisted: true,
      purgePending,
    };
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#storage.forget(this);
    this.#closeAbort.abort();
    await Promise.allSettled([...this.#syncs]);
    await this.#store.close();
  }
}

class NativeReplicaStorageImpl implements NativeReplicaStorage {
  readonly kind = "indexeddb" as const;
  readonly backendKind: ReplicaStorageBackend["kind"];
  readonly lifecycle: NativeReplicaLifecycle;
  readonly now: () => number;
  readonly #options: NativeReplicaStorageOptions;
  readonly #createDevice: () => Promise<ReplicaDevice> | ReplicaDevice;
  readonly #handles = new Set<NativeReplicaHandle>();
  readonly #activeSyncs = new Set<string>();
  readonly #pendingMutex = new AsyncMutex();
  readonly #holder: string;
  #recovery: Promise<void> | undefined;
  #cachedWasm: NativeReplicaWasmBindings | undefined;
  #loadingWasm: Promise<NativeReplicaWasmBindings> | undefined;

  constructor(options: NativeReplicaStorageOptions, lifecycle: NativeReplicaLifecycle) {
    this.#options = options;
    this.backendKind = options.backend.kind;
    this.lifecycle = lifecycle;
    this.now = options.now ?? Date.now;
    this.#createDevice = options.createDevice ?? createEd25519ReplicaDevice;
    this.#holder = `n${randomHex(4)}`;
    this.#cachedWasm = options.wasm;
  }

  tryBeginSync(partitionId: string): boolean {
    if (this.#activeSyncs.has(partitionId)) return false;
    this.#activeSyncs.add(partitionId);
    return true;
  }

  endSync(partitionId: string): void {
    this.#activeSyncs.delete(partitionId);
  }

  notifyPeerCommit(partitionId: string, source: NativeReplicaHandle, info: ReplicaPeerCommit): void {
    for (const handle of this.#handles) {
      if (!handle.acceptsPeerCommit(partitionId, source)) continue;
      try {
        handle.spec.onPeerCommit?.(info);
      } catch {
        // Listener failures must not propagate into sync completion.
      }
    }
  }

  forget(handle: NativeReplicaHandle): void {
    this.#handles.delete(handle);
  }

  async resolveTransportFactory(): Promise<
    (grant: GrantRecord, spec: ReplicaGatedSpec, device: ReplicaDevice) => ReplicaTransport
  > {
    if (this.#options.transportFor !== undefined) {
      return this.#options.transportFor;
    }
    let wasm = this.#cachedWasm;
    if (wasm === undefined) {
      if (this.#options.loadWasm === undefined) {
        throw new ReplicaError(
          ReplicaErrorCode.INVALID_ARGUMENT,
          "nativeReplicaStorage requires either transportFor or wasm/loadWasm to sync.",
        );
      }
      const loadWasm = this.#options.loadWasm;
      this.#loadingWasm ??= Promise.resolve()
        .then(() => loadWasm())
        .then(
          (loaded) => {
            this.#cachedWasm = loaded;
            this.#loadingWasm = undefined;
            return loaded;
          },
          (error: unknown) => {
            this.#loadingWasm = undefined;
            throw error;
          },
        );
      wasm = await this.#loadingWasm;
    }
    const bindings = wasm;
    return (grant, spec, device) => {
      const fetchFn = spec.fetch ?? globalThis.fetch.bind(globalThis);
      const context = new ServiceContext({
        invoke: bindings.invoke,
        ...(bindings.invokeAny === undefined ? {} : { invokeAny: bindings.invokeAny }),
        fetch: fetchFn,
        hosts: [spec.identity.host],
      });
      const kv = new KVService({});
      kv.initialize(context);
      context.registerService("kv", kv);
      context.setSession({
        delegationHeader: { Authorization: new TextDecoder().decode(grant.bytes) },
        delegationCid: grant.cid,
        spaceId: spec.space,
        verificationMethod: device.did,
        jwk: device.jwk,
      });
      return kvSyncTransport(kv, { host: spec.identity.host, fetch: fetchFn as unknown as typeof globalThis.fetch });
    };
  }

  async #recoverBeforeOpen(): Promise<void> {
    this.#recovery ??= recoverLifecycleWithTimeout(this.lifecycle).catch((error: unknown) => {
      this.#recovery = undefined;
      throw error;
    });
    return this.#recovery;
  }

  async open(spec: ReplicaGatedSpec): Promise<ReplicaGatedHandle> {
    assertFolderPrefix(spec.prefix);
    assertBrowserReadThroughScope(spec.space, spec.prefix, spec.allowSecrets);
    assertValidGrantPolicy(spec.grantPolicy);
    const identity = canonicalReplicationIdentity(spec.identity);
    const stamp = spec.stamp;
    if (stamp === undefined) throw gatedError("not_established", "The session has no replica stamp.");

    await this.#recoverBeforeOpen();
    if (!this.lifecycle.deliverable(stamp)) {
      throw gatedError("stamp_stale", "The replica session ended.");
    }

    const account = identity.principal.toLowerCase();
    const snapshot = await this.lifecycle.guard.snapshot(account, { stamp });
    if (snapshot === null) {
      throw gatedError("not_established", "No replica gate exists on this origin yet.");
    }
    if (snapshot.incarnation !== stamp.incarnation || snapshot.lifecycleEpoch !== stamp.lifecycleEpoch) {
      throw gatedError("stamp_stale", "The replica gate moved before open.");
    }

    const principalHash = nativeGateHash(snapshot.hmacSecret, "principal", account);
    const identityKey = replicationIdentityKey(identity);
    const identityKeyHash = nativeGateHash(snapshot.hmacSecret, "identity", identityKey);
    const baseAccess = {
      stamp: { incarnation: stamp.incarnation, lifecycleEpoch: stamp.lifecycleEpoch },
      incarnation: snapshot.incarnation,
      keyId: snapshot.keyId,
      principalHash,
      identityKeyHash,
    };

    const device =
      spec.device !== undefined
        ? { did: spec.device.did, jwk: spec.device.jwk }
        : await ensureNativeOwnerDevice({
            guard: this.lifecycle.guard,
            account,
            access: baseAccess,
            createDevice: this.#createDevice,
            quota: spec.quota,
          });

    const partitionId = nativeGateHash(
      snapshot.hmacSecret,
      "partition",
      `${identityKey}\n${spec.prefix}\n${principalOf(device.did)}`,
    );
    const lookupId = nativeGateHash(snapshot.hmacSecret, "lookup", `${identityKey}\n${spec.prefix}`);
    const index: ReplicaPartitionIndexEntry = {
      partitionId,
      principalHash,
      identityKeyHash,
      lookupId,
      ownerDevice: spec.device === undefined,
      createdAt: this.now(),
    };

    const store = await NativeReplicaStore.openIn({
      partitionId,
      account,
      holder: this.#holder,
      now: this.now,
      guard: this.lifecycle.guard,
      access: { ...baseAccess, partitionId },
      identityKeyHash,
      policy: spec.grantPolicy,
      quota: spec.quota,
      index,
    });

    try {
      const config = {
        name: spec.prefix.replace(/\/+$/, "") || "replica",
        replicaId: partitionId,
        host: identity.host,
        space: spec.space,
        prefix: spec.prefix,
        deviceDid: principalOf(device.did),
        allowSecrets: spec.allowSecrets,
        localReadPolicy: "whileGrantValid" as const,
        retentionGrantCid: null,
      };
      const existing = await store.open();
      if (existing === null) {
        await store.init(config);
      } else if (
        existing.config.host !== config.host ||
        existing.config.space !== config.space ||
        existing.config.prefix !== config.prefix ||
        principalOf(existing.config.deviceDid) !== config.deviceDid
      ) {
        throw new ReplicaError(
          ReplicaErrorCode.CONFIG_MISMATCH,
          "The stored replica does not match its partition; purge it to start over.",
        );
      }
    } catch (error) {
      await store.close();
      throw error;
    }

    if (!this.lifecycle.deliverable(stamp)) {
      await store.close();
      throw gatedError("stamp_stale", "The replica session ended while the replica opened.");
    }

    const handle = new NativeReplicaHandle({
      storage: this,
      lifecycle: this.lifecycle,
      stamp,
      spec,
      device,
      replicaId: partitionId,
      store,
    });
    this.#handles.add(handle);
    return handle;
  }

  async inspectStatus(
    spec: KVReplicaSpec,
    { signal }: { signal: AbortSignal },
  ): Promise<ReplicaInspectedStatus | undefined> {
    signal.throwIfAborted();
    const controller = new AbortController();
    const onAbort = (): void => controller.abort(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(
      () => controller.abort(new DOMException("Replica status inspection timed out.", "TimeoutError")),
      INSPECT_TIMEOUT_MS,
    );
    const aborted = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
    });
    try {
      if (signal.aborted) onAbort();
      return await Promise.race([this.#inspectRedacted(spec, controller.signal), aborted]);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
  }

  async #inspectRedacted(spec: KVReplicaSpec, signal: AbortSignal): Promise<ReplicaInspectedStatus | undefined> {
    signal.throwIfAborted();
    if (logoutMarkerSet(this.lifecycle.markers)) return undefined;
    const identity = canonicalReplicationIdentity(spec.identity);
    const account = identity.principal.toLowerCase();
    const pointer = readGatePointer(this.lifecycle.markers);
    if (pointer === null || pointer.principalDigest === null) return undefined;
    if (nativePrincipalDigest(pointer.incarnation, account) !== pointer.principalDigest) return undefined;

    let snapshot: NativeGateSnapshot | null;
    try {
      snapshot = await this.lifecycle.guard.snapshot(account);
    } catch (error) {
      if (errorCodeOf(error) === "principal_mismatch") return undefined;
      throw error;
    }
    if (snapshot === null) return undefined;
    const identityKey = replicationIdentityKey(identity);
    const principalHash = nativeGateHash(snapshot.hmacSecret, "principal", account);
    const identityKeyHash = nativeGateHash(snapshot.hmacSecret, "identity", identityKey);
    const lookupId = nativeGateHash(snapshot.hmacSecret, "lookup", `${identityKey}\n${spec.prefix}`);
    const injectedId =
      spec.device === undefined
        ? undefined
        : nativeGateHash(snapshot.hmacSecret, "partition", `${identityKey}\n${spec.prefix}\n${principalOf(spec.device.did)}`);
    signal.throwIfAborted();

    return this.lifecycle.session.withHandle(
      account,
      async (handle) => {
        const [gateRaw, hmacRaw] = await Promise.all([
          handle.get(KV_STORES.gate, "account"),
          handle.get(KV_STORES.device, "gateHmac"),
        ]);
        const gate = readNativeGateRecord(gateRaw);
        if (
          gate === undefined ||
          gate.incarnation !== snapshot.incarnation ||
          gate.lifecycleEpoch !== snapshot.lifecycleEpoch ||
          gate.keyId !== snapshot.keyId ||
          gate.principalHash !== principalHash
        ) {
          return undefined;
        }
        if (validNativeGateHmac(hmacRaw, gate) === undefined) return undefined;
        signal.throwIfAborted();

        let partitionId = injectedId;
        if (partitionId === undefined) {
          const rows = await handle.list(KV_STORES.partitions);
          const owners = rows
            .map((row) => decodeJson<ReplicaPartitionIndexEntry>(row.value))
            .filter((entry) => entry.ownerDevice === true && entry.lookupId === lookupId);
          if (owners.length > 1) {
            throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica has multiple owner partitions.");
          }
          partitionId = owners[0]?.partitionId;
        }
        if (partitionId === undefined) return undefined;

        const metaRaw = await handle.get(KV_STORES.meta, partitionId);
        if (metaRaw === null) return undefined;
        const row = inspectNativeMetaRow(metaRaw, partitionId);
        if (row.purged) return undefined;

        const intents = await handle.getMany(KV_STORES.purgeIntents, [partitionId, `pending:${identityKeyHash}`]);
        signal.throwIfAborted();
        return {
          redacted: true,
          coverage: row.coverageCode === 0 ? "empty" : row.coverageCode === 1 ? "bootstrapping" : "complete",
          syncedThroughEpoch: row.syncedThroughEpoch,
          counts: { keys: row.keys, contentMissing: row.contentMissing, tombstones: row.tombstones },
          bytes: row.contentBytes,
          persisted: true,
          purgePending: (intents[0] ?? null) !== null || (intents[1] ?? null) !== null,
        };
      },
      { signal, action: "Inspecting native replica status" },
    );
  }

  #assertPurgeGate(
    gate: NativeGateRecord | undefined,
    hmacRaw: Uint8Array | null,
    snapshot: NativeGateSnapshot,
    principalHash: string,
    tombstone: DenyTombstone | null,
  ): void {
    if (
      gate === undefined ||
      gate.principalHash === null ||
      gate.incarnation !== snapshot.incarnation ||
      gate.lifecycleEpoch !== snapshot.lifecycleEpoch ||
      gate.keyId !== snapshot.keyId ||
      validNativeGateHmac(hmacRaw, gate) === undefined
    ) {
      throw gatedError("stamp_stale", "The replica gate moved before purge.");
    }
    denyFloor(gate, tombstone);
    if (gate.principalHash !== principalHash) {
      throw gatedError("principal_mismatch", "Purge belongs to another account.");
    }
  }

  async purge(target: PurgeTarget): Promise<void> {
    if (logoutMarkerSet(this.lifecycle.markers)) {
      throw gatedError("logout_pending", "A logout is still pending on this origin.");
    }
    const identity = canonicalReplicationIdentity(target.identity);
    const account = identity.principal.toLowerCase();
    const tombstone = readTombstone(this.lifecycle.markers);
    const pointer = readGatePointer(this.lifecycle.markers);
    if (pointer === null) {
      throw gatedError("not_established", "No replica gate exists on this origin; there is nothing purge can address.");
    }
    denyFloor(pointer, tombstone);
    if (pointer.principalDigest === null) {
      throw gatedError("stamp_stale", "The replica gate moved before purge.");
    }
    if (nativePrincipalDigest(pointer.incarnation, account) !== pointer.principalDigest) {
      throw gatedError("principal_mismatch", "Purge belongs to another account.");
    }

    const snapshot = await this.lifecycle.guard.snapshot(account);
    if (snapshot === null) {
      throw gatedError("stamp_stale", "The replica gate moved before purge.");
    }
    const identityKey = replicationIdentityKey(identity);
    const principalHash = nativeGateHash(snapshot.hmacSecret, "principal", account);
    const lookupId = nativeGateHash(snapshot.hmacSecret, "lookup", `${identityKey}\n${target.prefix}`);
    const sessionPartitionId =
      target.sessionDeviceDid === undefined
        ? undefined
        : nativeGateHash(
            snapshot.hmacSecret,
            "partition",
            `${identityKey}\n${target.prefix}\n${principalOf(target.sessionDeviceDid)}`,
          );

    await this.lifecycle.session.withHandle(
      account,
      async (handle) => {
        if (logoutMarkerSet(this.lifecycle.markers)) {
          throw gatedError("logout_pending", "A logout is still pending on this origin.");
        }
        const initialTombstone = readTombstone(this.lifecycle.markers);
        const [gateRaw, hmacRaw, partitionRows] = await Promise.all([
          handle.get(KV_STORES.gate, "account"),
          handle.get(KV_STORES.device, "gateHmac"),
          handle.list(KV_STORES.partitions),
        ]);
        this.#assertPurgeGate(readNativeGateRecord(gateRaw), hmacRaw, snapshot, principalHash, initialTombstone);

        const owners = partitionRows
          .map((row) => decodeJson<ReplicaPartitionIndexEntry>(row.value))
          .filter((entry) => entry.lookupId === lookupId && entry.ownerDevice === true);
        if (owners.length > 1) {
          throw new ReplicaError(ReplicaErrorCode.STORAGE_ERROR, "The replica has multiple owner partitions.");
        }
        const partitions = [
          ...new Set([owners[0]?.partitionId, sessionPartitionId].filter((id): id is string => id !== undefined)),
        ];

        let firstError: unknown;
        for (const partitionId of partitions) {
          try {
            if (logoutMarkerSet(this.lifecycle.markers)) {
              throw gatedError("logout_pending", "A logout is still pending on this origin.");
            }
            const activeTombstone = readTombstone(this.lifecycle.markers);
            const [recheckGateRaw, recheckHmacRaw] = await Promise.all([
              handle.get(KV_STORES.gate, "account"),
              handle.get(KV_STORES.device, "gateHmac"),
            ]);
            this.#assertPurgeGate(readNativeGateRecord(recheckGateRaw), recheckHmacRaw, snapshot, principalHash, activeTombstone);
            const { ops } = await buildErasePartitionOps(handle, partitionId);
            await handle.write(ops);
          } catch (error) {
            firstError ??= error;
          }
        }
        if (firstError !== undefined) throw firstError;
      },
      { action: "Purging the native replica" },
    );
  }

  pendingWrites(identity: ReplicationIdentity, options: { stamp?: ReplicaSessionStamp } = {}): PendingWriteStore {
    return new NativePendingWriteStore(identity, {
      guard: this.lifecycle.guard,
      ...(options.stamp === undefined ? {} : { stamp: options.stamp }),
      mutex: this.#pendingMutex,
    });
  }

  async close(): Promise<void> {
    const closing = [...this.#handles];
    await Promise.allSettled(closing.map((handle) => handle.close()));
    this.lifecycle.dispose();
    await this.lifecycle.session.close();
  }
}

/**
 * Create a gated `ReplicaGatedStorage` adapter backed by a platform
 * `ReplicaStorageBackend` (SQLCipher plugin on iOS/Android/macOS).
 */
export function nativeReplicaStorage(options: NativeReplicaStorageOptions): NativeReplicaStorage {
  if (options.backend.kind !== "native-sqlite") {
    throw new ReplicaError(
      ReplicaErrorCode.INVALID_ARGUMENT,
      'nativeReplicaStorage requires an encrypted "native-sqlite" backend.',
    );
  }
  let lifecycle: NativeReplicaLifecycle;
  if (options.lifecycle !== undefined) {
    if (!isNativeLifecycle(options.lifecycle)) {
      throw gatedError("gate_unavailable", "nativeReplicaStorage requires a native lifecycle gate.");
    }
    if (options.lifecycle.session.backend !== options.backend) {
      throw new ReplicaError(
        ReplicaErrorCode.INVALID_ARGUMENT,
        "nativeReplicaStorage requires options.lifecycle to share options.backend.",
      );
    }
    if (options.session !== undefined && options.lifecycle.session !== options.session) {
      throw new ReplicaError(
        ReplicaErrorCode.INVALID_ARGUMENT,
        "nativeReplicaStorage requires options.lifecycle to share options.session.",
      );
    }
    if (options.markers !== undefined && options.lifecycle.markers !== options.markers) {
      throw new ReplicaError(
        ReplicaErrorCode.INVALID_ARGUMENT,
        "nativeReplicaStorage requires options.lifecycle to share options.markers.",
      );
    }
    lifecycle = options.lifecycle;
  } else {
    lifecycle = createNativeReplicaLifecycle({
      backend: options.backend,
      ...(options.session === undefined ? {} : { session: options.session }),
      ...(options.markers === undefined ? {} : { markers: options.markers }),
      ...(options.onConsentExpired === undefined ? {} : { onConsentExpired: options.onConsentExpired }),
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.defaultMaxBytes === undefined ? {} : { defaultMaxBytes: options.defaultMaxBytes }),
    });
  }
  return new NativeReplicaStorageImpl(options, lifecycle);
}
