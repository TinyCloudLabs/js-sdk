import type {
  KVReplicaSpec,
  ReplicaGatedHandle,
  ReplicaGatedSpec,
  ReplicaGatedStorage,
} from "@tinycloud/sdk-services/kv/replication";

import { indexedDbReplicaStorage } from "./client.js";
import { nativeReplicaStorage, type ReplicaStorageBackend, type ReplicaStorageBackendHandle } from "./native.js";

declare const adapter: ReturnType<typeof indexedDbReplicaStorage>;
declare const nativeAdapter: ReturnType<typeof nativeReplicaStorage>;
declare const legacySpec: KVReplicaSpec;
declare const gatedSpec: ReplicaGatedSpec;

// The concrete browser factory must expose the strict Phase 2 contract.
const gatedStorage: ReplicaGatedStorage = adapter;
const opened: Promise<ReplicaGatedHandle> = adapter.open(gatedSpec);
// @ts-expect-error A Phase 1 spec has neither a required stamp nor grant policy.
adapter.open(legacySpec);

// The native storage-backend factory must expose the same strict Phase 2 contract.
const nativeGatedStorage: ReplicaGatedStorage = nativeAdapter;
const nativeOpened: Promise<ReplicaGatedHandle> = nativeAdapter.open(gatedSpec);
// @ts-expect-error A Phase 1 spec has neither a required stamp nor grant policy.
nativeAdapter.open(legacySpec);

// Exact structural shape of tinychat's nativeReplicaStore.ts (`ReplicaStorage` / `ReplicaStorageHandle`).
interface TinychatNativeReplicaHandle {
  readonly account: string;
  readonly schemaVersion: number;
  readonly created: boolean;
  get(store: string, key: string): Promise<Uint8Array | null>;
  getMany(store: string, keys: string[]): Promise<(Uint8Array | null)[]>;
  list(store: string, options?: { prefix?: string; limit?: number }): Promise<{ key: string; value: Uint8Array }[]>;
  write(
    ops: (
      | { op: "put"; store: string; key: string; value: Uint8Array }
      | { op: "delete"; store: string; key: string }
      | { op: "clear"; store: string }
    )[],
  ): Promise<void>;
  estimate(): Promise<{ usedBytes: number; freeBytes: number | null }>;
  close(): Promise<void>;
}
interface TinychatNativeReplicaStorage {
  readonly kind: "native-sqlite";
  open(binding: { account: string; maxBytes?: number }): Promise<TinychatNativeReplicaHandle>;
  wipe(account: string): Promise<void>;
  wipeAll(): Promise<void>;
}

interface UnencryptedStorageStub extends Omit<TinychatNativeReplicaStorage, "kind"> {
  readonly kind: "plain-sqlite";
}

declare const tinychatHandle: TinychatNativeReplicaHandle;
declare const tinychatBackend: TinychatNativeReplicaStorage;
declare const unencryptedStub: UnencryptedStorageStub;
const backendHandleContract: ReplicaStorageBackendHandle = tinychatHandle;
const backendContract: ReplicaStorageBackend = tinychatBackend;
// @ts-expect-error Only encrypted-at-rest "native-sqlite" backends satisfy ReplicaStorageBackend.
const rejectedBackendContract: ReplicaStorageBackend = unencryptedStub;
void rejectedBackendContract;

void gatedStorage;
void opened;
void nativeGatedStorage;
void nativeOpened;
void backendHandleContract;
void backendContract;
