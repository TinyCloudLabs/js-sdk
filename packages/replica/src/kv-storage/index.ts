/**
 * `@tinycloud/replica/kv-storage`: the browser `KVReplicaStorage` for
 * read-through replication (`replication.storage`). ESM only — the worker is
 * resolved through `new URL("./kv-storage.worker.js", import.meta.url)`.
 */
export { indexedDbReplicaStorage } from "./client.js";
export type { IndexedDbReplicaStorageOptions } from "./client.js";
export type {
  NativeLifecycleMarkerStore,
  NativeReplicaLifecycle,
  NativeReplicaLifecycleOptions,
  NativeReplicaStorage,
  NativeReplicaStorageOptions,
  NativeReplicaWasmBindings,
  ReplicaBackendEntry,
  ReplicaBackendErrorCode,
  ReplicaBackendEstimate,
  ReplicaBackendWriteOp,
  ReplicaStorageBackend,
  ReplicaStorageBackendHandle,
} from "./native.js";
export { ReplicaError, ReplicaErrorCode, isReplicaError } from "../errors.js";
