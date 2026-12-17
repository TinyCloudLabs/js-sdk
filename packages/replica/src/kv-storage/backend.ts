import { ReplicaError, ReplicaErrorCode, gatedError, isReplicaError } from "../errors.js";

/** Error codes thrown by native replica storage plugins (`ReplicaStorageError.code`). */
export type ReplicaBackendErrorCode =
  | "NOT_OPEN"
  | "STORAGE_BUDGET"
  | "STORAGE_FULL"
  | "CORRUPT"
  | "INVALID_ARGUMENT"
  | "ACCOUNT_MISMATCH"
  | "IO";

export type ReplicaBackendWriteOp =
  | { op: "put"; store: string; key: string; value: Uint8Array }
  | { op: "delete"; store: string; key: string }
  | { op: "clear"; store: string };

export interface ReplicaBackendEstimate {
  usedBytes: number;
  freeBytes: number | null;
}

export interface ReplicaBackendEntry {
  key: string;
  value: Uint8Array;
}

/**
 * Bound handle to one opened, encrypted-at-rest account database. Native bridges
 * implement batched `getMany`, byte-exact UTF-8 prefix `list` with embedded NUL
 * support, and single-transaction atomic `write(ops)` with `PRAGMA secure_delete = ON`
 * (or the platform equivalent).
 */
export interface ReplicaStorageBackendHandle {
  readonly account: string;
  readonly schemaVersion: number;
  readonly created: boolean;
  get(store: string, key: string): Promise<Uint8Array | null>;
  getMany(store: string, keys: string[]): Promise<(Uint8Array | null)[]>;
  /**
   * List entries in `store` sorted in canonical UTF-8 byte order.
   *
   * Keys and `options.prefix` support arbitrary UTF-8 strings including embedded NUL
   * (`\u0000`) characters. Prefix matching is byte-exact over UTF-8 encoded key bytes
   * (never SQL `LIKE` wildcard matching or C-string NUL truncation), and `options.limit`
   * applies after UTF-8 byte ordering.
   */
  list(store: string, options?: { prefix?: string; limit?: number }): Promise<ReplicaBackendEntry[]>;
  /**
   * Apply `ops` in one atomic transaction. Deletions and store clears execute with
   * `PRAGMA secure_delete = ON` (or the platform equivalent) so freed pages are
   * overwritten immediately on commit.
   */
  write(ops: ReplicaBackendWriteOp[]): Promise<void>;
  estimate(): Promise<ReplicaBackendEstimate>;
  close(): Promise<void>;
}

/**
 * Encrypted-at-rest platform backend seam matching the Capacitor iOS/Android
 * SQLCipher plugin and desktop Tauri SQLCipher commands.
 *
 * Implementations enforce:
 * - Per-account full-database encryption at rest with a hardware-backed 256-bit key
 *   (such as SQLCipher backed by Keychain/Keystore), authenticated page/row
 *   integrity, backup exclusion, and `PRAGMA secure_delete = ON` (or the platform
 *   equivalent) so row deletions overwrite freed pages immediately on commit.
 * - One opened account at a time; opening a new account closes any prior handle.
 * - `wipe(account)` and `wipeAll()` permanently remove account database files
 *   together with their per-account encryption keys.
 */
export interface ReplicaStorageBackend {
  readonly kind: "native-sqlite";
  open(binding: { account: string; maxBytes?: number }): Promise<ReplicaStorageBackendHandle>;
  wipe(account: string): Promise<void>;
  wipeAll(): Promise<void>;
}

const BACKEND_CODES = new Set<string>([
  "NOT_OPEN",
  "STORAGE_BUDGET",
  "STORAGE_FULL",
  "CORRUPT",
  "INVALID_ARGUMENT",
  "ACCOUNT_MISMATCH",
  "IO",
]);

/** Extract a recognized native backend error code from an arbitrary thrown value. */
export function backendErrorCodeOf(error: unknown): ReplicaBackendErrorCode | undefined {
  if (typeof error !== "object" || error === null || !("code" in error) || typeof error.code !== "string") {
    return undefined;
  }
  return BACKEND_CODES.has(error.code) ? (error.code as ReplicaBackendErrorCode) : undefined;
}

/** Normalize a native backend exception into the SDK's typed `ReplicaError` / `REPLICA_GATED` contract. */
export function mapBackendError(error: unknown, action: string): Error {
  if (isReplicaError(error)) return error;
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === ReplicaErrorCode.GATED &&
    "gate" in error &&
    typeof error.gate === "string"
  ) {
    return error as unknown as Error;
  }
  const code = backendErrorCodeOf(error);
  switch (code) {
    case "STORAGE_BUDGET":
      return new ReplicaError(
        ReplicaErrorCode.STORAGE_BUDGET,
        `${action}: native replica storage budget exceeded.`,
        { backendCode: code },
        { cause: error },
      );
    case "STORAGE_FULL":
      return new ReplicaError(
        ReplicaErrorCode.STORAGE_FULL,
        `${action}: native replica storage is full.`,
        { backendCode: code },
        { cause: error },
      );
    case "INVALID_ARGUMENT":
      return new ReplicaError(
        ReplicaErrorCode.INVALID_ARGUMENT,
        `${action}: invalid native replica storage argument.`,
        { backendCode: code },
        { cause: error },
      );
    case "ACCOUNT_MISMATCH":
      return gatedError("principal_mismatch", `${action}: native replica storage account mismatch.`);
    case "CORRUPT":
      return new ReplicaError(
        ReplicaErrorCode.STORAGE_ERROR,
        `${action}: native replica storage is corrupt.`,
        { backendCode: code, corrupt: true },
        { cause: error },
      );
    case "NOT_OPEN":
      return new ReplicaError(
        ReplicaErrorCode.STORAGE_ERROR,
        `${action}: native replica storage handle is not open.`,
        { backendCode: code, transient: true },
        { cause: error },
      );
    case "IO":
      return new ReplicaError(
        ReplicaErrorCode.STORAGE_ERROR,
        `${action}: native replica storage is temporarily unavailable.`,
        { backendCode: code, transient: true },
        { cause: error },
      );
    default:
      return new ReplicaError(
        ReplicaErrorCode.STORAGE_ERROR,
        `${action}: native replica storage failed.`,
        undefined,
        { cause: error },
      );
  }
}

function lockAbortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : gatedError("gate_unavailable", "Operation aborted before lock acquisition.");
}

/** FIFO asynchronous mutex without ES2024 `Promise.withResolvers` or DOM locks. */
export class AsyncMutex {
  #tail: Promise<void> = Promise.resolve();

  run<T>(fn: () => Promise<T> | T, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(lockAbortError(signal));
    }
    const previous = this.#tail;
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.#tail = previous.then(
      () => current,
      () => current,
    );
    return previous
      .then(() => {
        if (signal?.aborted) throw lockAbortError(signal);
        return fn();
      })
      .finally(release);
  }
}

/**
 * Serializes access to a single active-account backend handle. Partition handles
 * and pending-write stores share this session so multiple prefixes never fight
 * over process-wide single-account native handles, while account changes or
 * wipes close prior handles cleanly.
 */
export class NativeBackendSession {
  readonly backend: ReplicaStorageBackend;
  readonly #mutex = new AsyncMutex();
  readonly #defaultMaxBytes: number | undefined;
  #handle: ReplicaStorageBackendHandle | null = null;
  #account: string | null = null;

  constructor(backend: ReplicaStorageBackend, options: { defaultMaxBytes?: number } = {}) {
    if (backend.kind !== "native-sqlite") {
      throw new ReplicaError(
        ReplicaErrorCode.INVALID_ARGUMENT,
        'Native replica storage requires an encrypted "native-sqlite" backend.',
      );
    }
    this.backend = backend;
    this.#defaultMaxBytes = options.defaultMaxBytes;
  }

  currentAccount(): string | null {
    return this.#account;
  }

  async #closeLocked(): Promise<void> {
    const handle = this.#handle;
    this.#handle = null;
    this.#account = null;
    if (handle !== null) {
      await handle.close().catch(() => undefined);
    }
  }

  withHandle<T>(
    account: string,
    fn: (handle: ReplicaStorageBackendHandle) => Promise<T>,
    options: { maxBytes?: number; signal?: AbortSignal; action?: string } = {},
  ): Promise<T> {
    const normalized = account.toLowerCase();
    const action = options.action ?? "Accessing native replica storage";
    return this.#mutex.run(async () => {
      if (this.#handle !== null && this.#account !== normalized) {
        await this.#closeLocked();
      }
      if (this.#handle === null) {
        const maxBytes = options.maxBytes ?? this.#defaultMaxBytes;
        let opened: ReplicaStorageBackendHandle;
        try {
          opened = await this.backend.open({
            account: normalized,
            ...(maxBytes === undefined ? {} : { maxBytes }),
          });
        } catch (error) {
          throw mapBackendError(error, action);
        }
        if (opened.account.toLowerCase() !== normalized) {
          await opened.close().catch(() => undefined);
          throw gatedError("principal_mismatch", `${action}: opened account does not match the requested principal.`);
        }
        this.#handle = opened;
        this.#account = normalized;
      }
      try {
        return await fn(this.#handle);
      } catch (error) {
        const code = backendErrorCodeOf(error);
        if (code === "NOT_OPEN" || code === "ACCOUNT_MISMATCH" || code === "CORRUPT") {
          await this.#closeLocked();
        }
        throw mapBackendError(error, action);
      }
    }, options.signal);
  }

  wipe(account: string): Promise<void> {
    const normalized = account.toLowerCase();
    return this.#mutex.run(async () => {
      if (this.#account === normalized) {
        await this.#closeLocked();
      }
      try {
        await this.backend.wipe(normalized);
      } catch (error) {
        throw mapBackendError(error, "Wiping account replica database");
      }
    });
  }

  wipeAll(): Promise<void> {
    return this.#mutex.run(async () => {
      await this.#closeLocked();
      try {
        await this.backend.wipeAll();
      } catch (error) {
        throw mapBackendError(error, "Wiping all replica databases");
      }
    });
  }

  close(): Promise<void> {
    return this.#mutex.run(() => this.#closeLocked());
  }
}
