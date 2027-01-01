/**
 * SDK Services - Core Types
 *
 * These types define the service architecture for TinyCloud SDK.
 * Services use dependency injection via IServiceContext for platform independence.
 */

// =============================================================================
// Result Type Pattern
// =============================================================================

/**
 * Result type for service operations.
 * Services return Result instead of throwing, making error handling explicit.
 *
 * @template T - The success data type
 * @template E - The error type (defaults to ServiceError)
 *
 * @example
 * ```typescript
 * const result = await kv.get('key');
 * if (result.ok) {
 *   console.log(result.data);
 * } else {
 *   console.error(result.error.code);
 * }
 * ```
 */
export type Result<T, E = ServiceError> =
  | { ok: true; data: T }
  | { ok: false; error: E };

/**
 * Service error with structured information.
 */
export interface ServiceError {
  /** Error code for programmatic handling (e.g., 'KV_NOT_FOUND', 'AUTH_EXPIRED') */
  code: string;
  /** Human-readable error message */
  message: string;
  /** Service that produced the error (e.g., 'kv', 'sql') */
  service: string;
  /** Original error if this wraps another error */
  cause?: Error;
  /** Additional metadata about the error */
  meta?: Record<string, unknown>;
  /**
   * The node, or a complete local replica, confirmed that the key does not
   * exist. An older node's "not found" comes without it: it says the same for
   * a key whose content it cannot read. Require it before anything that such a
   * key must not cause.
   */
  keyAbsent?: true;
}

/**
 * A node-supplied permission hint after strict SDK validation. This is
 * deliberately narrower than a general capability: no wildcards, caveats,
 * descriptions, or transport metadata can cross the service boundary.
 */
export interface PermissionHint {
  readonly service: "tinycloud.kv" | "tinycloud.encryption";
  readonly space?: string;
  readonly path: string;
  readonly actions: readonly string[];
}

/**
 * Storage quota information returned with quota-related errors.
 * @deprecated Read `usedBytes`, `limitBytes` and `account` from the error's
 * `meta`, or use `StorageFullEvent` from `tc.on("storage.full", handler)`.
 */
export interface StorageQuotaInfo {
  usedBytes: number;
  limitBytes: number;
  service: string;
}

/**
 * Standard error codes used across services.
 */
export const ErrorCodes = {
  // Common errors
  NOT_FOUND: "NOT_FOUND",
  AUTH_EXPIRED: "AUTH_EXPIRED",
  AUTH_REQUIRED: "AUTH_REQUIRED",
  AUTH_UNAUTHORIZED: "AUTH_UNAUTHORIZED",
  /** HTTP 401: the delegation the invocation cites was revoked. */
  AUTH_DELEGATION_REVOKED: "AUTH_DELEGATION_REVOKED",
  /** HTTP 401: a delegation the cited one rests on was revoked. */
  AUTH_DELEGATION_ANCESTOR_REVOKED: "AUTH_DELEGATION_ANCESTOR_REVOKED",
  NETWORK_ERROR: "NETWORK_ERROR",
  NODE_NOT_RESPONDING: "NODE_NOT_RESPONDING",
  NODE_IDENTITY_MISMATCH: "NODE_IDENTITY_MISMATCH",
  PARTIAL_NODE_WRITE: "PARTIAL_NODE_WRITE",
  RESOURCE_NOT_ROUTED: "RESOURCE_NOT_ROUTED",
  TIMEOUT: "TIMEOUT",
  ABORTED: "ABORTED",
  INVALID_INPUT: "INVALID_INPUT",
  PERMISSION_DENIED: "PERMISSION_DENIED",

  // Node retry signals (tinycloud-node #347). `meta.retryable` says whether a
  // retry is safe; `meta.retryAfterMs` carries the node's Retry-After.
  /** HTTP 503 `sql_busy:<stage>` / `unavailable_retryable`/`read_audit_busy`: nothing was applied; retry after `meta.retryAfterMs`. */
  NODE_BUSY: "NODE_BUSY",
  /** HTTP 503 `request_timeout`: the node's deadline passed before any write began; nothing was applied. */
  REQUEST_TIMEOUT: "REQUEST_TIMEOUT",
  /** HTTP 500 `outcome_unknown`: a write may have been applied; read back before retrying a non-idempotent operation. */
  OUTCOME_UNKNOWN: "OUTCOME_UNKNOWN",

  // KV-specific errors
  KV_NOT_FOUND: "KV_NOT_FOUND",
  KV_WRITE_FAILED: "KV_WRITE_FAILED",
  KV_PRECONDITION_FAILED: "KV_PRECONDITION_FAILED",
  KV_CONFLICT: "KV_CONFLICT",
  KV_RESPONSE_TOO_LARGE: "KV_RESPONSE_TOO_LARGE",
  /** HTTP 410 from the change feed: discard sync state and restart without a cursor; `meta.reason` says why. */
  KV_SYNC_RESET_REQUIRED: "KV_SYNC_RESET_REQUIRED",
  /** HTTP 403 from the change feed: the retention grant was refused; `meta.reason` says why. */
  KV_RETENTION_GRANT_REFUSED: "KV_RETENTION_GRANT_REFUSED",

  // SQL-specific errors
  SQL_ERROR: "SQL_ERROR",
  SQL_PERMISSION_DENIED: "SQL_PERMISSION_DENIED",
  SQL_DATABASE_NOT_FOUND: "SQL_DATABASE_NOT_FOUND",
  SQL_RESPONSE_TOO_LARGE: "SQL_RESPONSE_TOO_LARGE",
  SQL_QUOTA_EXCEEDED: "SQL_QUOTA_EXCEEDED",
  SQL_INVALID_STATEMENT: "SQL_INVALID_STATEMENT",
  SQL_SCHEMA_ERROR: "SQL_SCHEMA_ERROR",
  SQL_READONLY_VIOLATION: "SQL_READONLY_VIOLATION",

  // Storage quota errors
  STORAGE_QUOTA_EXCEEDED: "STORAGE_QUOTA_EXCEEDED",
  STORAGE_LIMIT_REACHED: "STORAGE_LIMIT_REACHED",
  /** The node answered the usage read without usage numbers (it predates the read). */
  STORAGE_STATUS_UNAVAILABLE: "STORAGE_STATUS_UNAVAILABLE",
  /**
   * HTTP 507 `sql_database_size_limit` (SQL and DuckDB): the database is at
   * the node's size limit for one database, so nothing was changed. Not
   * retryable: the same request fails again until the database is smaller.
   */
  DATABASE_SIZE_LIMIT: "DATABASE_SIZE_LIMIT",

  // DuckDB-specific errors
  DUCKDB_ERROR: "DUCKDB_ERROR",
  DUCKDB_PERMISSION_DENIED: "DUCKDB_PERMISSION_DENIED",
  DUCKDB_DATABASE_NOT_FOUND: "DUCKDB_DATABASE_NOT_FOUND",
  DUCKDB_RESPONSE_TOO_LARGE: "DUCKDB_RESPONSE_TOO_LARGE",
  DUCKDB_QUOTA_EXCEEDED: "DUCKDB_QUOTA_EXCEEDED",
  DUCKDB_INVALID_STATEMENT: "DUCKDB_INVALID_STATEMENT",
  DUCKDB_SCHEMA_ERROR: "DUCKDB_SCHEMA_ERROR",
  DUCKDB_READONLY_VIOLATION: "DUCKDB_READONLY_VIOLATION",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

// =============================================================================
// Service Session
// =============================================================================

/**
 * Session data required for authenticated service operations.
 * Both TinyCloudSession and web-sdk Session can be cast to this interface.
 */
export interface ServiceSession {
  /** The delegation header containing the UCAN */
  delegationHeader: { Authorization: string };
  /** The delegation CID */
  delegationCid: string;
  /** The space ID for this session */
  spaceId: string;
  /** The verification method DID */
  verificationMethod: string;
  /** The session key JWK (required for invoke) */
  jwk: object;
}

// =============================================================================
// Platform Dependencies (Injected)
// =============================================================================

/**
 * Headers type - compatible with both browser and Node.js.
 */
export type ServiceHeaders = Record<string, string> | [string, string][];

/**
 * A single fact object to include in the UCAN invocation.
 * Facts are key-value objects that the server reads from the UCAN facts field.
 */
export interface InvocationFact {
  [key: string]: unknown;
}

/**
 * Facts to include in the UCAN invocation.
 * This is an array of fact objects per the UCAN spec.
 * Used to pass additional parameters that the server reads from the UCAN facts field.
 */
export type InvocationFacts = InvocationFact[];

/**
 * Invoke function signature - platform-specific implementation injected via DI.
 * Both node-sdk-wasm and web-sdk-wasm export this with identical signature.
 *
 * @param session - The service session with delegation data
 * @param service - Service name (e.g., "kv")
 * @param path - Resource path or key
 * @param action - Action to perform (e.g., "tinycloud.kv/get")
 * @param facts - Optional facts to include in the UCAN (e.g., for capabilities/read params)
 * @returns Headers to include in the request
 */
export type InvokeFunction = (
  session: ServiceSession,
  service: string,
  path: string,
  action: string,
  facts?: InvocationFacts,
) => ServiceHeaders;

/**
 * Multi-resource invocation entry.
 */
export interface InvokeAnyEntry {
  /**
   * Legacy space-scoped resource. Optional when `resource` is provided.
   */
  spaceId?: string;
  service: string;
  path: string;
  action: string;
  /** Optional raw resource URI. When set, WASM signs this URI directly. */
  resource?: string;
  /** Capability caveats that must remain on this invocation attenuation. */
  caveats?: Record<string, unknown>[];
}

/**
 * Invoke function for minting a single authorization header that covers
 * multiple capabilities across one effective invoker.
 */
export type InvokeAnyFunction = (
  session: ServiceSession,
  entries: InvokeAnyEntry[],
  facts?: InvocationFacts,
) => ServiceHeaders;

/**
 * Fetch request options - compatible with standard fetch API.
 */
export interface FetchRequestInit {
  method?: string;
  headers?: ServiceHeaders;
  body?: Blob | FormData | string;
  signal?: AbortSignal;
  redirect?: "error";
  /** Internal SQL export: time allowed for the routed invocation's response headers. */
  headersTimeoutMs?: number;
}

/**
 * Fetch response interface - compatible with standard Response.
 */
export interface FetchResponse {
  ok: boolean;
  status: number;
  statusText: string;
  body?: unknown;
  headers: {
    get(name: string): string | null;
  };
  json(): Promise<unknown>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
  blob(): Promise<Blob>;
  /** Present on standard Responses; the retry reads a clone so the caller's body stays intact. */
  clone?(): FetchResponse;
  /** Set by `ServiceContext.invokeWithRetry` on the response it returns: how many requests it took. */
  retry?: RetryStats;
}

/** What automatic retry cost one request, so latency can be split from backoff. */
export interface RetryStats {
  /** Requests sent, including the first (1 means no retry). */
  attempts: number;
  /** Total milliseconds spent waiting between attempts. */
  backoffMs: number;
}

/**
 * Fetch function signature - allows for custom fetch implementations.
 * Compatible with both browser fetch and Node.js fetch.
 */
export type FetchFunction = (
  url: string,
  init?: FetchRequestInit,
) => Promise<FetchResponse>;

// =============================================================================
// Retry Policy
// =============================================================================

/**
 * Automatic retry of node responses that guarantee nothing was applied
 * (`NODE_BUSY`, `REQUEST_TIMEOUT`). Applied once, in the service context's
 * `invokeWithRetry`, which re-mints the signed invocation per attempt. Backoff
 * is full-jitter: each delay is uniform in `[0, step]`, where
 * `step` is the strategy's delay capped at `maxDelayMs`. A node `Retry-After`
 * replaces the delay. Opt out with `{ maxAttempts: 1 }`.
 */
export interface RetryPolicy {
  /** Maximum number of attempts (including initial) */
  maxAttempts: number;
  /** Backoff strategy between retries */
  backoff: "none" | "linear" | "exponential";
  /** Base delay in milliseconds for backoff calculation */
  baseDelayMs: number;
  /** Maximum delay in milliseconds between retries */
  maxDelayMs: number;
  /** Node error codes that trigger a retry. `OUTCOME_UNKNOWN` is never retried. */
  retryableErrors: string[];
  /** Total time budget for all attempts and waits, in milliseconds. Unset: no cap. */
  maxTotalMs?: number;
}

/**
 * Default retry policy.
 */
export const defaultRetryPolicy: RetryPolicy = {
  maxAttempts: 4,
  backoff: "exponential",
  baseDelayMs: 250,
  maxDelayMs: 4000,
  retryableErrors: [ErrorCodes.NODE_BUSY, ErrorCodes.REQUEST_TIMEOUT],
  maxTotalMs: 12000,
};

// =============================================================================
// Service Context
// =============================================================================

/**
 * Event handler function type.
 */
export type EventHandler = (data: unknown) => void;

/**
 * SDK telemetry event handler.
 */
export type TelemetryEventHandler = (event: string, data: unknown) => void;

/**
 * Default-off telemetry configuration.
 */
export type TelemetryConfig =
  | boolean
  | {
      enabled?: boolean;
      onEvent?: TelemetryEventHandler;
    };

/**
 * Service interface - base contract for all services.
 */
export interface IService {
  /** Initialize service with context */
  initialize(context: IServiceContext): void;

  /** Called when session changes (sign-in, sign-out, refresh) */
  onSessionChange(session: ServiceSession | null): void;

  /** Called when SDK signs out - should abort pending operations */
  onSignOut(): void;

  /** Service-specific configuration */
  readonly config: Record<string, unknown>;
}

/**
 * Context provided to services for accessing platform dependencies.
 * The SDK creates this context and passes it to services during initialization.
 */
export interface IServiceContext {
  // Session management
  /** Current active session, or null if not authenticated */
  readonly session: ServiceSession | null;
  /** Whether there is an active authenticated session */
  readonly isAuthenticated: boolean;

  // Platform dependencies (injected by SDK)
  /** Platform-specific invoke function from WASM binding */
  readonly invoke: InvokeFunction;
  /** Optional multi-resource invoke function */
  readonly invokeAny?: InvokeAnyFunction;
  /** Fetch function (defaults to globalThis.fetch) */
  readonly fetch: FetchFunction;
  /** Send a signed invocation, retrying a busy node; `build` re-signs per attempt. Absent: sends once. */
  invokeWithRetry?(
    url: string,
    build: () => FetchRequestInit | Promise<FetchRequestInit>,
  ): Promise<FetchResponse>;
  /** Available TinyCloud host URLs */
  readonly hosts: string[];

  // Cross-service access
  /** Get another registered service by name */
  getService<T extends IService>(name: string): T | undefined;

  // Telemetry/Events
  /** Emit a telemetry event */
  emit(event: string, data: unknown): void;
  /** Subscribe to events */
  on(event: string, handler: EventHandler): () => void;

  // Lifecycle
  /** Abort signal that fires when SDK signs out. */
  readonly abortSignal: AbortSignal;
  /** Additional abort signal for a scoped operation, when active. */
  readonly operationAbortSignal?: AbortSignal;
  /** Install an additional signal for the duration of a scoped operation. */
  setOperationAbortSignal?(signal: AbortSignal | undefined): void;
  // Retry policy
  /** Retry policy for failed requests */
  readonly retryPolicy: RetryPolicy;
}

// =============================================================================
// Telemetry Events
// =============================================================================

/**
 * Event emitted before a service request.
 */
export interface ServiceRequestEvent {
  service: string;
  action: string;
  span?: string;
  key?: string;
  timestamp: number;
}

/**
 * Event emitted after a service response.
 */
export interface ServiceResponseEvent {
  service: string;
  action: string;
  span?: string;
  ok: boolean;
  duration: number;
  durationMs?: number;
  status?: number;
}

/**
 * Event emitted on service error.
 */
export interface ServiceErrorEvent {
  service: string;
  span?: string;
  error: ServiceError;
}

/**
 * Event emitted on retry attempt.
 */
export interface ServiceRetryEvent {
  service: string;
  attempt: number;
  maxAttempts: number;
  error: ServiceError;
}

/**
 * Generic named span event for aggregating operation timings.
 */
export interface TelemetrySpanEvent {
  span: string;
  ok: boolean;
  durationMs: number;
  service?: string;
  action?: string;
  status?: number;
  error?: ServiceError;
}

/**
 * Telemetry event names.
 */
export const TelemetryEvents = {
  SPAN: "telemetry.span",
  SERVICE_REQUEST: "service.request",
  SERVICE_RESPONSE: "service.response",
  SERVICE_ERROR: "service.error",
  SERVICE_RETRY: "service.retry",
  SESSION_CHANGED: "session.changed",
  SESSION_EXPIRED: "session.expired",
  REPLICATION_READ: "replication.read",
  REPLICATION_WRITE: "replication.write",
  REPLICATION_SYNC: "replication.sync",
  REPLICATION_STATE: "replication.state",
  REPLICATION_DIVERGENCE: "replication.divergence",
  REPLICATION_GRANT: "replication.grant",
  REPLICATION_LIFECYCLE: "replication.lifecycle",
  /** Emitted once, on the first write rejected because storage is full. */
  STORAGE_FULL: "storage.full",
} as const;

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Create a success result.
 */
export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

/**
 * Create an error result.
 */
export function err<E = ServiceError>(error: E): Result<never, E> {
  return { ok: false, error };
}

/**
 * Create a ServiceError.
 */
export function serviceError(
  code: string,
  message: string,
  service: string,
  options?: { cause?: Error; meta?: Record<string, unknown>; keyAbsent?: true },
): ServiceError {
  return {
    code,
    message,
    service,
    cause: options?.cause,
    meta: options?.meta,
    ...(options?.keyAbsent && { keyAbsent: true }),
  };
}
