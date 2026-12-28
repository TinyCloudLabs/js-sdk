/**
 * KVService - Key-Value storage service implementation.
 *
 * Platform-agnostic KV service that works with both web-sdk and node-sdk.
 * Uses dependency injection via IServiceContext for platform dependencies.
 */

import { BaseService } from "../base/BaseService";
import {
  Result,
  ok,
  err,
  ErrorCodes,
  serviceError,
  FetchResponse,
  ServiceHeaders,
} from "../types";
import type { KVReadThrough, KVListPage } from "./replication/types";
import {
  authRequiredError,
  wrapError,
  storageRejectionError,
  parseStorageRejection,
  parseAuthError,
  parsePermissionHintFromErrorText,
  authUnauthorizedError,
  validatedCapabilityOf,
  isRequestTimeoutError,
  nodeRetryError,
} from "../errors";
import { invocationRefusalMeta, refusedInvocations } from "../invocationRefusal";
import { IKVService } from "./IKVService";
import { PrefixedKVService, IPrefixedKVService } from "./PrefixedKVService";
import {
  DEFAULT_SIGNED_READ_URL_EXPIRY_MS,
  KVServiceConfig,
  KVGetOptions,
  KVPutOptions,
  KVBatchPutItem,
  KVBatchPutOptions,
  KVBatchPutResponse,
  KVBatchReadResponse,
  KVListOptions,
  KVChange,
  KVChangesOptions,
  KVChangesResponse,
  KVDeleteOptions,
  KVHeadOptions,
  KVBatchHeadOptions,
  KVCreateSignedReadUrlOptions,
  KVResponse,
  KVListResponse,
  KVListEntry,
  KVResponseHeaders,
  KVSignedReadUrlResponse,
  KVAction,
} from "./types";

interface SignedKvUrlNodeResponse {
  url: string;
  ticketId: string;
  expiresAt: string;
}

/** A `kv/list` entry from a node asked for entries; `size` is null when unknown. */
interface KVListNodeEntry {
  key: string;
  size?: number | null;
  updatedAt?: string | null;
}

/** The entry for one listed item; a node that ignores the request lists bare keys. */
function listEntry(item: string | KVListNodeEntry): KVListEntry {
  if (typeof item === "string") return { key: item };
  return {
    key: item.key,
    ...(typeof item.size === "number" ? { size: item.size } : {}),
    ...(typeof item.updatedAt === "string" ? { updatedAt: item.updatedAt } : {}),
  };
}

interface KvBatchNodeItem {
  key: string;
  ok: boolean;
  dataBase64?: string;
  headers?: Record<string, string>;
  error?: { code: string; message: string };
}

interface KvBatchNodeResponse {
  results: KvBatchNodeItem[];
}

const MAX_KV_BATCH_READ_ITEMS = 100;

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const pathByteEncoder = new TextEncoder();

/**
 * Lexicographic UTF-8 byte comparison, matching the ordering of the node's
 * `BTreeMap` (Rust `String` ordering is by UTF-8 bytes). JS string comparison
 * is by UTF-16 code unit, which diverges outside the BMP.
 */
function comparePathsByBytes(a: string, b: string): number {
  const left = pathByteEncoder.encode(a);
  const right = pathByteEncoder.encode(b);
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index++) {
    if (left[index] !== right[index]) {
      return left[index]! - right[index]!;
    }
  }
  return left.length - right.length;
}


/**
 * The node's whole 401 body for a revoked chain: tinycloud-core's
 * `InvocationError::DelegationRevoked` (`delegation-revoked: <cid>`) or
 * `DelegationAncestorRevoked` (`delegation-ancestor-revoked: ancestor=<cid>
 * invoked=<cid>`), rendered as-is (older nodes prefixed `Invalid invocation: `).
 * Anchored: only CIDs follow the error kind, so a key, prefix or path in any
 * other 401 (e.g. `Unauthorized Action: <space>/kv/<prefix> / ...`) never matches.
 */
const REVOKED_BODY =
  /^(?:Invalid invocation: )?delegation-(?:(revoked): [A-Za-z0-9]+|(ancestor-revoked): ancestor=[A-Za-z0-9]+ invoked=[A-Za-z0-9]+)$/;

/** The codes a node since 1.25.17 puts beside the text of a revocation refusal (TC-2381). */
const NODE_REVOCATION_CODES: ReadonlySet<string> = new Set(["delegation_revoked", "parent_revoked", "ancestor_revoked"]);

/**
 * The refusal text of a 401 body. A node since 1.25.17 answers a revoked chain with
 * `{"code": "<revocation code>", "error": "<text>"}`; an older node answers the text alone.
 * Only that envelope is opened; any other body, JSON or not, is returned as it is.
 */
function refusalTextOf(body: string): string {
  const trimmed = body.trim();
  if (!trimmed.startsWith("{")) return trimmed;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (
      isJsonObject(parsed) &&
      typeof parsed.code === "string" &&
      NODE_REVOCATION_CODES.has(parsed.code) &&
      typeof parsed.error === "string"
    ) {
      return parsed.error;
    }
  } catch {
    // Not JSON: the text is the refusal.
  }
  return trimmed;
}

/**
 * Why a node answered 404 to a single `kv/get` or `kv/metadata`:
 * `kv_key_not_found` (no such key) or `kv_value_unavailable` (the key exists,
 * its content cannot be read). Undefined for any other body (TC-4895).
 */
function missingValueCodeOf(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    return isJsonObject(parsed) && typeof parsed.code === "string" ? parsed.code : undefined;
  } catch {
    return undefined;
  }
}

function revocationCodeOf(
  body: string
): typeof ErrorCodes.AUTH_DELEGATION_REVOKED | typeof ErrorCodes.AUTH_DELEGATION_ANCESTOR_REVOKED | undefined {
  const match = REVOKED_BODY.exec(refusalTextOf(body));
  if (match === null) return undefined;
  return match[1] !== undefined ? ErrorCodes.AUTH_DELEGATION_REVOKED : ErrorCodes.AUTH_DELEGATION_ANCESTOR_REVOKED;
}

function encodeKvBatchPartName(path: string): string {
  return encodeURIComponent(path).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * KV service implementation.
 *
 * Provides key-value storage operations using TinyCloud's KV API.
 * Uses the Result type pattern for explicit error handling.
 *
 * @example
 * ```typescript
 * // Register with SDK
 * const sdk = new TinyCloud({
 *   services: { kv: KVService },
 *   serviceConfigs: { kv: { prefix: 'myapp' } },
 * });
 *
 * // Use the service
 * const result = await sdk.kv.get('settings');
 * if (result.ok) {
 *   console.log(result.data.data);
 * }
 * ```
 */
export class KVService extends BaseService implements IKVService {
  /**
   * Service identifier for registration.
   */
  static readonly serviceName = "kv";

  /**
   * Service configuration.
   */
  declare protected _config: KVServiceConfig;
  private readThrough: KVReadThrough | null = null;
  private readThroughReady: (() => Promise<void>) | null = null;

  /** Delay KV routing until an asynchronously loaded read-through is attached. */
  setReadThroughReady(ready: Promise<unknown> | (() => Promise<unknown>)): void {
    const start = () => {
      if (typeof ready === "function") ready = Promise.resolve().then(ready);
      const finish = () => {
        if (this.readThroughReady === start) this.readThroughReady = null;
      };
      return ready.then(finish, finish);
    };
    this.readThroughReady = start;
    if (typeof ready !== "function") void start();
  }

  /**
   * Create a new KVService instance.
   *
   * @param config - Service configuration
   */
  constructor(config: KVServiceConfig = {}) {
    super();
    this._config = config;
  }

  /**
   * Get the service configuration.
   */
  get config(): KVServiceConfig {
    return this._config;
  }
  /** Install or remove the optional replication read-through policy. */
  setReadThrough(readThrough: KVReadThrough | null): void {
    this.readThrough = readThrough;
  }


  private handleQuotaErrorResponse(
    response: FetchResponse,
    errorText: string,
    key: string
  ): Result<never> | undefined {
    if (response.status !== 402 && response.status !== 413) {
      return undefined;
    }
    // A 413 is about storage only when the node says so. A proxy's own
    // request-size limit (Cloudflare's HTML 413) is not.
    if (response.status === 413 && !parseStorageRejection(errorText)) {
      return undefined;
    }
    return err(
      storageRejectionError(
        "kv",
        response.status,
        { status: response.status, statusText: response.statusText, key },
        errorText
      )
    );
  }

  /** Preserve the legacy 404 result unless the node supplies more specific evidence. */
  private classifyNotFound(
    response: FetchResponse,
    key: string,
    errorText: string
  ): Result<never> {
    if (/space not found/i.test(errorText)) {
      return err(
        serviceError(
          ErrorCodes.KV_NOT_FOUND,
          `KV ${response.status} - ${errorText}`,
          "kv",
          { meta: { status: response.status, statusText: response.statusText } }
        )
      );
    }
    return err(serviceError(ErrorCodes.KV_NOT_FOUND, `Key not found: ${key}`, "kv"));
  }

  /**
   * Get the full path with optional prefix.
   *
   * @param key - The key
   * @param prefixOverride - Optional prefix override
   * @returns The full path
   */
  private getFullPath(key: string, prefixOverride?: string): string {
    const prefix = prefixOverride ?? this._config.prefix ?? "";
    // A delegated share may scope this service to one exact key.  In that
    // case `get("")` means that key itself, not a synthetic child with a
    // trailing slash.  This also keeps the service's prefix semantics useful
    // for exact (rather than prefix) capabilities.
    return prefix ? (key === "" ? prefix : `${prefix}/${key}`) : key;
  }

  /**
   * Get the host URL.
   */
  private get host(): string {
    return this.context.hosts[0];
  }

  /**
   * Execute an invoke operation.
   *
   * @param path - Resource path
   * @param action - KV action
   * @param body - Optional request body
   * @param signal - Request signal from createRequestSignal()
   * @returns Fetch response
   */
  private async invokeOperation(
    path: string,
    action: string,
    body: Blob | string | undefined,
    signal: AbortSignal,
    extraHeaders?: Readonly<Record<string, string>>
  ): Promise<FetchResponse> {
    return this.invokeWithRetry(
      `${this.host}/invoke`,
      () => this.context.invoke(this.context.session!, "kv", path, action),
      { headers: extraHeaders, body, signal }
    );
  }

  /**
   * Serialize a single put value into a fetch body.
   *
   * Binary values (Blob/ArrayBuffer/typed-array, incl. Node Buffer) are sent as
   * raw bytes (as a Blob) so they round-trip byte-identically — without this a
   * Buffer would be JSON.stringify'd into `{"type":"Buffer","data":[...]}`.
   * Strings are returned unchanged (preserving prior behavior); other values are
   * JSON-encoded and typed `application/json`, so `get` parses them back: fetch
   * labels a bare string `text/plain`. `contentType` overrides the inferred type.
   */
  private serializePutValue(
    value: unknown,
    contentType?: string
  ): Blob | string {
    if (value instanceof Blob) {
      if (!contentType || value.type === contentType) {
        return value;
      }
      return new Blob([value], { type: contentType });
    }

    if (value instanceof ArrayBuffer) {
      return new Blob([value], {
        type: contentType ?? "application/octet-stream",
      });
    }

    if (ArrayBuffer.isView(value)) {
      // Pass a ranged view (honors byteOffset/byteLength so a Node Buffer backed
      // by a shared pool isn't over-read); Blob snapshots the bytes at
      // construction, so no defensive copy is needed.
      const view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      return new Blob([view], {
        type: contentType ?? "application/octet-stream",
      });
    }

    if (typeof value === "string") {
      return contentType ? new Blob([value], { type: contentType }) : value;
    }

    const json = JSON.stringify(value);
    // `undefined` has no JSON; it keeps writing an empty value.
    return json === undefined ? json : new Blob([json], { type: contentType ?? "application/json" });
  }

  private serializeBatchPutValue(item: KVBatchPutItem): Blob {
    const contentType = item.contentType;

    if (item.value instanceof Blob) {
      if (!contentType || item.value.type === contentType) {
        return item.value;
      }
      return new Blob([item.value], { type: contentType });
    }

    if (item.value instanceof ArrayBuffer) {
      return new Blob([item.value], {
        type: contentType ?? "application/octet-stream",
      });
    }

    if (ArrayBuffer.isView(item.value)) {
      const value = item.value;
      const bytes = new Uint8Array(value.byteLength);
      bytes.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      return new Blob([bytes], {
        type: contentType ?? "application/octet-stream",
      });
    }

    if (typeof item.value === "string") {
      return new Blob([item.value], {
        type: contentType ?? "text/plain;charset=UTF-8",
      });
    }

    const json = JSON.stringify(item.value);
    if (json === undefined) {
      throw new Error(`Cannot JSON serialize KV batch value for key "${item.key}"`);
    }

    return new Blob([json], {
      type: contentType ?? "application/json",
    });
  }

  private normalizeBatchPutResponse(data: unknown): KVBatchPutResponse | undefined {
    if (!data || typeof data !== "object") {
      return undefined;
    }

    const response = data as Partial<KVBatchPutResponse>;
    if (
      !Array.isArray(response.written) ||
      !response.written.every((key) => typeof key === "string") ||
      typeof response.count !== "number"
    ) {
      return undefined;
    }

    return {
      written: response.written,
      count: response.count,
    };
  }

  /**
   * Create KVResponseHeaders from fetch response headers.
   *
   * @param headers - Fetch response headers
   * @param bodyIsValue - Whether the response body is the stored value, so
   *   its `content-length` is the value's size. A head's empty body is not.
   * @returns KVResponseHeaders object
   */
  private createResponseHeaders(
    headers: {
      get(name: string): string | null;
    },
    bodyIsValue = true
  ): KVResponseHeaders {
    const storedSize =
      headers.get("x-tinycloud-content-length") ??
      (bodyIsValue ? headers.get("content-length") : null);
    return {
      etag: headers.get("etag") ?? undefined,
      contentType: headers.get("content-type") ?? undefined,
      lastModified: headers.get("last-modified") ?? undefined,
      contentLength: storedSize ? parseInt(storedSize, 10) : undefined,
      get: (name: string) => headers.get(name),
    };
  }

  private createBatchResponseHeaders(
    values: Record<string, string>
  ): KVResponseHeaders {
    const normalized = new Map(
      Object.entries(values).map(([name, value]) => [name.toLowerCase(), value])
    );
    return this.createResponseHeaders({
      get: (name) => normalized.get(name.toLowerCase()) ?? null,
    });
  }

  private parseBatchValue<T>(
    dataBase64: string,
    headers: Record<string, string>,
    raw: boolean = false,
    binary: boolean = false
  ): T {
    const encoded = globalThis.atob(dataBase64);
    const bytes = Uint8Array.from(encoded, (character) => character.charCodeAt(0));
    if (binary) return bytes as unknown as T;

    const text = new TextDecoder().decode(bytes);
    if (raw) return text as unknown as T;
    const contentType = Object.entries(headers).find(
      ([name]) => name.toLowerCase() === "content-type"
    )?.[1];
    return (contentType?.includes("application/json")
      ? JSON.parse(text)
      : text) as T;
  }

  /**
   * Validate a batch read response and return its items in the caller's
   * request order. The node flattens invocation abilities from a `BTreeMap`,
   * so results arrive sorted by UTF-8 byte order of the path, not in request
   * order. Items that carry their path in `key` are matched by path; if no
   * item carries a key, items are assumed to be in the node's byte-sorted
   * order and the request is aligned the same way. Any mix of keyed and
   * keyless items, a missing requested path, an unrequested path, or a
   * malformed item fails closed (returns undefined).
   */
  private normalizeBatchReadResponse(
    data: unknown,
    paths: string[],
    requireData: boolean
  ): KvBatchNodeItem[] | undefined {
    if (!data || typeof data !== "object") return undefined;
    const response = data as Partial<KvBatchNodeResponse>;
    const items = response.results;
    if (!Array.isArray(items) || items.length !== paths.length) {
      return undefined;
    }

    for (const item of items) {
      if (!item || typeof item !== "object" || typeof item.ok !== "boolean") {
        return undefined;
      }
      if (
        item.ok &&
        (!item.headers ||
          typeof item.headers !== "object" ||
          Object.values(item.headers).some((value) => typeof value !== "string") ||
          (requireData && typeof item.dataBase64 !== "string"))
      ) {
        return undefined;
      }
      if (
        !item.ok &&
        (!item.error ||
          typeof item.error.code !== "string" ||
          typeof item.error.message !== "string")
      ) {
        return undefined;
      }
    }

    if (items.every((item) => typeof item.key === "string")) {
      const byPath = new Map(items.map((item) => [item.key, item]));
      if (byPath.size !== items.length) return undefined;
      const aligned: KvBatchNodeItem[] = [];
      for (const path of paths) {
        const item = byPath.get(path);
        if (!item) return undefined;
        aligned.push(item);
      }
      return aligned;
    }

    if (items.some((item) => item.key !== undefined)) return undefined;

    // No keys carried: the node's order is byte-sorted by path, so align by
    // sorting the request the same way. Request paths are unique (duplicates
    // are rejected before the request is signed).
    const requestOrder = paths
      .map((_, index) => index)
      .sort((a, b) => comparePathsByBytes(paths[a]!, paths[b]!));
    const aligned = new Array<KvBatchNodeItem>(items.length);
    for (let position = 0; position < requestOrder.length; position++) {
      aligned[requestOrder[position]!] = items[position]!;
    }
    return aligned;
  }

  private async batchRead<T>(
    keys: string[],
    action: typeof KVAction.GET | typeof KVAction.HEAD,
    options?: KVGetOptions | KVBatchHeadOptions
  ): Promise<Result<KVBatchReadResponse<T>>> {
    if (!this.requireAuth()) return err(authRequiredError("kv"));
    if (keys.length === 0) return ok({ results: [], count: 0 });
    if (keys.length > MAX_KV_BATCH_READ_ITEMS) {
      return err(serviceError(
        ErrorCodes.INVALID_INPUT,
        `KV batch reads accept at most ${MAX_KV_BATCH_READ_ITEMS} keys`,
        "kv"
      ));
    }
    if (keys.length === 1) {
      const key = keys[0]!;
      let result: Result<KVResponse<T>>;
      if (action === KVAction.GET) {
        result = await this.get<T>(key, options as KVGetOptions);
      } else {
        const { ifNoneMatch: _ignored, ...headOptions } = (options ?? {}) as KVBatchHeadOptions;
        result = (await this.head(key, headOptions)) as Result<KVResponse<T>>;
      }
      return ok({
        results: [{ key, result: result as Result<KVResponse<T>> }],
        count: 1,
        ...(result.ok && result.data.notModified
          ? {
              notModified: true,
              status: result.data.status,
              ...(result.data.headers.etag === undefined ? {} : { etag: result.data.headers.etag }),
            }
          : action === KVAction.GET && result.ok && result.data.headers.etag !== undefined
            ? { etag: result.data.headers.etag }
            : {}),
      });
    }
    if (!this.context.invokeAny) {
      return err(serviceError(
        ErrorCodes.INVALID_INPUT,
        "KV batch reads require SDK runtime support for multi-resource invocations",
        "kv"
      ));
    }

    const getOptions = action === KVAction.GET ? options as KVGetOptions : undefined;
    if (
      getOptions?.maxResponseBytes !== undefined &&
      (!Number.isSafeInteger(getOptions.maxResponseBytes) ||
        getOptions.maxResponseBytes <= 0)
    ) {
      return err(serviceError(
        ErrorCodes.INVALID_INPUT,
        "KV maxResponseBytes must be a positive safe integer",
        "kv"
      ));
    }

    const paths = keys.map((key) => this.getFullPath(key, options?.prefix));
    if (new Set(paths).size !== paths.length) {
      return err(serviceError(
        ErrorCodes.INVALID_INPUT,
        "KV batch read received duplicate keys after prefix resolution",
        "kv"
      ));
    }

    const request = this.createRequestSignal(options?.signal, options?.timeout);
    try {
      const extraHeaders: Record<string, string> = {};
      if (getOptions?.maxResponseBytes !== undefined) {
        extraHeaders["x-tinycloud-max-response-bytes"] = String(
          getOptions.maxResponseBytes
        );
      }
      if (options?.ifNoneMatch !== undefined) {
        extraHeaders["if-none-match"] = options.ifNoneMatch;
      }
      const response = await this.invokeWithRetry(
        `${this.host}/invoke`,
        () => {
          const session = this.context.session!;
          return this.context.invokeAny!(
            session,
            paths.map((path) => ({
              spaceId: session.spaceId,
              service: "kv",
              path,
              action,
            }))
          );
        },
        { headers: extraHeaders, signal: request.signal }
      );

      const batchEtag = response.headers.get("etag") ?? undefined;
      if (response.status === 304) {
        if (options?.ifNoneMatch === undefined) {
          return err(serviceError(
            ErrorCodes.NETWORK_ERROR,
            `Failed to batch read ${keys.length} key(s): unexpected 304 Not Modified without If-None-Match`,
            "kv",
            { meta: { status: response.status, statusText: response.statusText } }
          ));
        }
        return ok({
          results: [],
          count: 0,
          notModified: true,
          status: 304,
          ...(batchEtag === undefined ? {} : { etag: batchEtag }),
        });
      }

      if (!response.ok) {
        const errorText = response.status === 401 || response.status === 403
          ? await this.readAuthorizationText(response)
          : await response.text();
        if (response.status === 401 || response.status === 403) {
          return this.authorizationFailure(
            `Failed to batch read ${keys.length} key(s)`,
            response,
            errorText,
            paths,
            action
          );
        }
        if (response.status === 413) {
          return err(serviceError(
            ErrorCodes.KV_RESPONSE_TOO_LARGE,
            "A KV batch value exceeds the requested response limit",
            "kv",
            { meta: { status: response.status, statusText: response.statusText } }
          ));
        }
        return err(serviceError(
          ErrorCodes.NETWORK_ERROR,
          `Failed to batch read ${keys.length} key(s): ${response.status} - ${errorText}`,
          "kv",
          { meta: { status: response.status, statusText: response.statusText } }
        ));
      }

      const items = this.normalizeBatchReadResponse(
        await response.json(),
        paths,
        action === KVAction.GET
      );
      if (!items) {
        return err(serviceError(
          ErrorCodes.NETWORK_ERROR,
          "KV batch read response did not match the requested keys",
          "kv"
        ));
      }

      const results = items.map((item, index) => {
        if (!item.ok) {
          return {
            key: keys[index]!,
            result: err(serviceError(item.error!.code, item.error!.message, "kv")),
          };
        }
        const headers = item.headers!;
        const data = action === KVAction.HEAD
          ? undefined
          : this.parseBatchValue<T>(
              item.dataBase64!,
              headers,
              getOptions?.raw,
              getOptions?.binary
            );
        return {
          key: keys[index]!,
          result: ok({
            data: data as T,
            headers: this.createBatchResponseHeaders(headers),
          }),
        };
      });
      return ok({
        results,
        count: results.length,
        ...(batchEtag === undefined ? {} : { etag: batchEtag }),
      });
    } catch (error) {
      return err(wrapError("kv", error));
    } finally {
      request.dispose();
    }
  }

  /**
   * Parse response body based on content type.
   *
   * @param response - Fetch response
   * @param raw - Whether to return raw text
   * @returns Parsed data
   */
  private async parseResponse<T>(
    response: FetchResponse,
    raw: boolean = false,
    binary: boolean = false
  ): Promise<T | undefined> {
    if (!response.ok) {
      return undefined;
    }

    if (binary) {
      return new Uint8Array(await response.arrayBuffer()) as unknown as T;
    }

    if (raw) {
      return (await response.text()) as unknown as T;
    }

    const contentType = response.headers.get("content-type");
    if (contentType?.includes("application/json")) {
      return (await response.json()) as T;
    } else if (contentType?.startsWith("text/")) {
      return (await response.text()) as unknown as T;
    }

    // No content-type header - try to parse as JSON, fall back to text
    const text = await response.text();
    if (!text) {
      return undefined;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }

  private async createSignedReadUrlError(
    response: FetchResponse,
    key: string,
    path: string
  ): Promise<Result<never>> {
    let errorText = response.statusText;
    try {
      const text = await response.text();
      if (text) {
        errorText = text;
      }
    } catch {
      // Ignore secondary body read failure.
    }

    if (response.status === 401 || response.status === 403) {
      return this.authorizationFailure(
        `Failed to create signed read URL for key ${JSON.stringify(key)}`,
        response,
        errorText,
        [path],
        KVAction.GET
      );
    }

    const code =
      response.status === 400 ? ErrorCodes.INVALID_INPUT : ErrorCodes.NETWORK_ERROR;
    return err(
      serviceError(
        code,
        `Failed to create signed read URL for key ${JSON.stringify(key)}: ${response.status} - ${errorText}`,
        "kv",
        { meta: { status: response.status, statusText: response.statusText } }
      )
    );
  }

  /** A known 401/403 keeps its typed status even if reading its body fails. */
  private async readAuthorizationText(response: FetchResponse): Promise<string> {
    try {
      return await response.text();
    } catch {
      return "";
    }
  }

  /**
   * AUTH_UNAUTHORIZED for a 401/403 response. The message keeps the HTTP
   * status and the server text (`<context>: <status> - <text>`, the same
   * shape as every other KV failure) so callers that rethrow only the message
   * still see the status; `meta.status` carries it for typed callers.
   * Server hints must match the requested path/action (whether the node sends
   * a relative path or full resource); metadata uses only the request-derived
   * canonical resource under the authenticated session's space.
   */
  private authorizationFailure(
    context: string,
    response: FetchResponse,
    errorText: string,
    paths: readonly string[],
    expectedAction: string,
    extraMeta: Record<string, unknown> = {}
  ): Result<never> {
    const { resource, action } = parseAuthError(errorText);
    const requestedPath = paths.find((path) =>
      resource === path ||
      resource === `${this.context.session!.spaceId}/kv/${path}`
    );
    const capability = requestedPath !== undefined && action === expectedAction
      ? validatedCapabilityOf({
          service: "kv",
          code: ErrorCodes.AUTH_UNAUTHORIZED,
          meta: {
            status: response.status,
            resource: `${this.context.session!.spaceId}/kv/${requestedPath}`,
            requiredAction: action,
          },
        })
      : undefined;
    const detail = errorText.trim().length > 0
      ? errorText
      : response.statusText || "authorization failed";
    const invocationMeta = invocationRefusalMeta(refusedInvocations.get(response), errorText);
    return err(authUnauthorizedError("kv", `${context}: ${response.status} - ${detail}`, {
      status: response.status,
      ...extraMeta,
      ...capability,
      ...invocationMeta,
    }));
  }

  private normalizeSignedReadUrlResponse(
    data: unknown
  ): KVSignedReadUrlResponse | undefined {
    if (!data || typeof data !== "object") {
      return undefined;
    }

    const response = data as Partial<SignedKvUrlNodeResponse>;
    if (
      typeof response.url !== "string" ||
      typeof response.ticketId !== "string" ||
      typeof response.expiresAt !== "string"
    ) {
      return undefined;
    }

    return {
      url: new URL(response.url, this.host).toString(),
      relativeUrl: response.url,
      ticketId: response.ticketId,
      expiresAt: response.expiresAt,
    };
  }

  /**
   * Get a value by key.
   */
  async get<T = unknown>(
    key: string,
    options?: KVGetOptions
  ): Promise<Result<KVResponse<T>>> {
    return this.withTelemetry("get", key, async () => {
      if (options?.source !== "network" && options?.ifNoneMatch === undefined && this.readThroughReady !== null) await this.readThroughReady();
      if (!this.requireAuth()) {
        return err(authRequiredError("kv"));
      }

      if (
        options?.maxResponseBytes !== undefined &&
        (!Number.isSafeInteger(options.maxResponseBytes) || options.maxResponseBytes <= 0)
      ) {
        return err(serviceError(
          ErrorCodes.INVALID_INPUT,
          "KV maxResponseBytes must be a positive safe integer",
          "kv"
        ));
      }

      const path = this.getFullPath(key, options?.prefix);

      const request = this.createRequestSignal(options?.signal, options?.timeout);
      try {
        const network = () => this.getFromNetwork<T>(key, path, options, request.signal);
        if (options?.source === "network") {
          const observer = this.readThrough;
          if (observer === null) return await network();
          let outcome: "found" | "not_found" | "error" = "error";
          const startedAt = Date.now();
          try {
            const result = await network();
            outcome = result.ok ? "found" : result.error.code === ErrorCodes.KV_NOT_FOUND ? "not_found" : "error";
            return result;
          } finally {
            try {
              observer.observeNetworkRequested({
                op: "get",
                space: this.context.session!.spaceId,
                path,
                reason: "NETWORK_REQUESTED",
                outcome,
                latencyMs: Date.now() - startedAt,
              });
            } catch {
              // Observation is best-effort and must not affect the network read.
            }
          }

        }
        if (this.readThrough === null || options?.ifNoneMatch !== undefined) return await network();
        return await this.readThrough.get({
          space: this.context.session!.spaceId,
          key,
          path,
          options,
          signal: request.signal,
          network,
        });
      } catch (error) {
        return err(wrapError("kv", error));
      } finally {
        request.dispose();
      }
    });
  }
  private async classifyEntryNotFound(
    response: FetchResponse,
    key: string,
    deletedPath?: string,
  ): Promise<Result<never>> {
    const errorText = await response.text();
    const body = errorText.trim();
    const reason = deletedPath === undefined ? missingValueCodeOf(body) : undefined;
    // A DELETE names the absent path; a read carries a code.
    if (deletedPath === undefined ? reason === "kv_key_not_found" : body === `No Such Key: ${deletedPath}`) {
      return err(serviceError(ErrorCodes.KV_NOT_FOUND, `Key not found: ${key}`, "kv", { keyAbsent: true }));
    }
    if (reason === "kv_value_unavailable") {
      return err(serviceError(ErrorCodes.NETWORK_ERROR, "The node has this key but could not read its value.", "kv", {
        meta: { nodeStatus: response.status, nodeCode: reason },
      }));
    }
    return this.classifyNotFound(response, key, errorText);
  }

  private async getFromNetwork<T>(
    key: string,
    path: string,
    options: KVGetOptions | undefined,
    signal: AbortSignal
  ): Promise<Result<KVResponse<T>>> {
    const extraHeaders: Record<string, string> = {};
    if (options?.maxResponseBytes !== undefined) {
      extraHeaders["x-tinycloud-max-response-bytes"] = String(options.maxResponseBytes);
    }
    if (options?.ifNoneMatch !== undefined) {
      extraHeaders["if-none-match"] = options.ifNoneMatch;
    }
    const response = await this.invokeOperation(
      path,
      KVAction.GET,
      undefined,
      signal,
      Object.keys(extraHeaders).length > 0 ? extraHeaders : undefined
    );
    if (response.status === 304) {
      if (options?.ifNoneMatch === undefined) {
        return err(serviceError(
          ErrorCodes.NETWORK_ERROR,
          `Failed to get key ${JSON.stringify(key)}: unexpected 304 Not Modified without If-None-Match`,
          "kv",
          { meta: { status: response.status, statusText: response.statusText } }
        ));
      }
      return ok({
        data: undefined as T,
        notModified: true,
        status: 304,
        headers: this.createResponseHeaders(response.headers),
        ...(response.retry && { retry: response.retry }),
      });
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        const errorText = await this.readAuthorizationText(response);
        const permissionHint = parsePermissionHintFromErrorText(errorText);
        const structuredCapability = permissionHint?.service === "tinycloud.kv" &&
          permissionHint.space === this.context.session!.spaceId &&
          permissionHint.path === path
          ? validatedCapabilityOf({
              service: "kv",
              code: ErrorCodes.AUTH_UNAUTHORIZED,
              meta: {
                status: response.status,
                resource: `${this.context.session!.spaceId}/kv/${path}`,
                requiredAction: KVAction.GET,
              },
            })
          : undefined;
        return this.authorizationFailure(
          `Failed to get key ${JSON.stringify(key)}`,
          response,
          errorText,
          [path],
          KVAction.GET,
          structuredCapability ? { permissionHint, ...structuredCapability } : {}
        );
      }
      if (response.status === 404) return this.classifyEntryNotFound(response, key);
      const errorText = await response.text();
      if (response.status === 413) {
        return err(serviceError(
          ErrorCodes.KV_RESPONSE_TOO_LARGE,
          `KV value at key ${JSON.stringify(key)} exceeds the requested response limit`,
          "kv",
          { meta: { status: response.status, statusText: response.statusText } }
        ));
      }
      const message = `Failed to get key ${JSON.stringify(key)}: ${response.status} - ${errorText}`;
      const retryError = nodeRetryError("kv", message, response, errorText);
      if (retryError) return err(retryError);
      return err(serviceError(
        ErrorCodes.NETWORK_ERROR,
        message,
        "kv",
        { meta: { status: response.status, statusText: response.statusText } }
      ));
    }
    const data = await this.parseResponse<T>(response, options?.raw, options?.binary);
    return ok({ data: data as T, headers: this.createResponseHeaders(response.headers), ...(response.retry && { retry: response.retry }) });
  }

  async batchGet<T = unknown>(
    keys: string[],
    options?: KVGetOptions
  ): Promise<Result<KVBatchReadResponse<T>>> {
    return this.withTelemetry("batchGet", String(keys.length), () =>
      this.batchRead<T>(keys, KVAction.GET, options)
    );
  }

  /**
   * Store a value at a key.
   */
  async put(
    key: string,
    value: unknown,
    options?: KVPutOptions
  ): Promise<Result<KVResponse<void>>> {
    return this.withTelemetry("put", key, async () => {
      if (this.readThroughReady !== null) await this.readThroughReady();
      if (!this.requireAuth()) {
        return err(authRequiredError("kv"));
      }

      if (options?.ifMatch !== undefined && options.ifNoneMatch !== undefined) {
        return err(serviceError(
          ErrorCodes.INVALID_INPUT,
          "KV put cannot combine ifMatch and ifNoneMatch",
          "kv"
        ));
      }

      const path = this.getFullPath(key, options?.prefix);

      // Serialize the value. Binary values (Blob/ArrayBuffer/typed-array/Buffer)
      // are sent as raw bytes so they round-trip byte-identically; strings are
      // sent as-is; everything else is JSON. Mirrors serializeBatchPutValue.
      const body = this.serializePutValue(value, options?.contentType);

      const request = this.createRequestSignal(options?.signal, options?.timeout);
      try {
        const network = () => this.putToNetwork(key, path, body, options, request.signal);
        if (this.readThrough === null) return await network();
        return await this.readThrough.write({
          op: "put",
          space: this.context.session!.spaceId,
          entries: [{ path, body }],
          signal: request.signal,
          conditional: options?.ifMatch !== undefined || options?.ifNoneMatch !== undefined,
          network,
        });
      } catch (error) {
        return err(wrapError("kv", error));
      } finally {
        request.dispose();
      }
    });
  }
  private async putToNetwork(
    key: string,
    path: string,
    body: Blob | string,
    options: KVPutOptions | undefined,
    signal: AbortSignal
  ): Promise<Result<KVResponse<void>>> {
    const response = await this.invokeOperation(
      path,
      KVAction.PUT,
      body,
      signal,
      {
        ...(options?.ifMatch === undefined ? {} : { "if-match": options.ifMatch }),
        ...(options?.ifNoneMatch === undefined ? {} : { "if-none-match": options.ifNoneMatch }),
      }
    );
    if (response.status === 401 || response.status === 403) {
      return this.authorizationFailure(
        `Failed to put key ${JSON.stringify(key)}`,
        response,
        await this.readAuthorizationText(response),
        [path],
        KVAction.PUT
      );
    }
    if (!response.ok) {
      const errorText = await response.text();
      if (response.status === 412) {
        return err(serviceError(
          ErrorCodes.KV_PRECONDITION_FAILED,
          `KV precondition failed for key ${JSON.stringify(key)}`,
          "kv",
          { meta: { status: response.status, statusText: response.statusText } }
        ));
      }
      // A 503 is never a precondition failure (that is the 412 above): it is
      // the node's busy/timeout signal, or an unclassified outage.
      const message = `Failed to put key ${JSON.stringify(key)}: ${response.status} - ${errorText}`;
      const retryError = nodeRetryError("kv", message, response, errorText);
      if (retryError) return err(retryError);
      const quotaError = this.handleQuotaErrorResponse(response, errorText, key);
      if (quotaError) return quotaError;
      return err(serviceError(
        ErrorCodes.KV_WRITE_FAILED,
        message,
        "kv",
        { meta: { status: response.status, statusText: response.statusText } }
      ));
    }
    return ok({
      data: undefined as void,
      headers: this.createResponseHeaders(response.headers),
      ...(response.retry && { retry: response.retry }),
    });
  }

  /**
   * Store multiple values in one TinyCloud KV invocation.
   */
  async batchPut(
    items: KVBatchPutItem[],
    options?: KVBatchPutOptions
  ): Promise<Result<KVBatchPutResponse>> {
    return this.withTelemetry("batchPut", String(items.length), async () => {
      if (this.readThroughReady !== null) await this.readThroughReady();
      if (!this.requireAuth()) {
        return err(authRequiredError("kv"));
      }

      if (items.length === 0) {
        return ok({ written: [], count: 0 });
      }

      if (!this.context.invokeAny) {
        return err(
          serviceError(
            ErrorCodes.INVALID_INPUT,
            "KV batchPut requires SDK runtime support for multi-resource invocations",
            "kv"
          )
        );
      }

      const session = this.context.session!;
      const paths = items.map((item) => this.getFullPath(item.key, options?.prefix));
      const seen = new Set<string>();
      for (const path of paths) {
        if (seen.has(path)) {
          return err(
            serviceError(
              ErrorCodes.INVALID_INPUT,
              `KV batchPut received duplicate key after prefix resolution: ${path}`,
              "kv"
            )
          );
        }
        seen.add(path);
      }

      const request = this.createRequestSignal(options?.signal, options?.timeout);
      try {
        const network = () => this.batchPutToNetwork(items, paths, request.signal);
        if (this.readThrough === null) return await network();
        const entries = items.map((item, index) => ({
          path: paths[index]!,
          body: this.serializeBatchPutValue(item),
        }));
        return await this.readThrough.write({
          op: "batchPut",
          space: session.spaceId,
          entries,
          signal: request.signal,
          network: () => this.batchPutToNetwork(items, paths, request.signal, entries),
        });
      } catch (error) {
        const wrapped = wrapError("kv", error);
        return err({ ...wrapped, meta: { ...wrapped.meta, requestMayHaveDispatched: false } });
      } finally {
        request.dispose();
      }
    });
  }
  private async batchPutToNetwork(
    items: KVBatchPutItem[],
    paths: string[],
    signal: AbortSignal,
    entries?: Array<{ path: string; body: Blob }>
  ): Promise<Result<KVBatchPutResponse>> {
    const session = this.context.session!;
    // Conservative: `true` means we handed a fully-constructed request to
    // fetch(). It does NOT prove bytes reached the node — DNS/connect
    // failures and synchronous fetch rejections are included. Proving
    // actual dispatch requires lower-level transport instrumentation (out
    // of scope). The over-approximation is intentional and bounded: it can
    // only cause a reconciliation of at most N idempotent, byte-identical
    // overwrites — never a corrupted or differently-timestamped record.
    let requestMayHaveDispatched = false;
    try {
        const body = new FormData();
        for (let index = 0; index < items.length; index++) {
          body.append(
            encodeKvBatchPartName(paths[index]!),
            entries?.[index]?.body ?? this.serializeBatchPutValue(items[index]!)
          );
        }

        // The invocation is re-minted per attempt (the node answers a repeated
        // one with 409). The flag flips only after minting succeeded and the
        // context accepted the call: a throw before that never reached a
        // transport, so it must not be labeled "may have dispatched" (Sol B2).
        const response = await this.invokeWithRetry(
          `${this.host}/invoke`,
          () => {
            const headers = this.context.invokeAny!(
              session,
              paths.map((path) => ({
                spaceId: session.spaceId,
                service: "kv",
                path,
                action: KVAction.PUT,
              }))
            );
            requestMayHaveDispatched = true;
            return headers;
          },
          { body, signal }
        );

        if (!response.ok) {
          let errorText: string;
          try {
            errorText = await response.text();
          } catch (textError) {
            // A response was received — the status is known and
            // authoritative — but its body could not be read. Falling
            // through to the generic catch below would report
            // NETWORK_ERROR + requestMayHaveDispatched: true, which the
            // allow-list treats as ambiguous regardless of status. That
            // would turn a deterministic 4xx (nothing written) into a false
            // ambiguity (Sol B4). Classify by status alone instead; whether
            // this is later reconciled is still governed solely by
            // AMBIGUOUS_WRITE_STATUSES, exactly like the body-readable path.
            //
            // Sol B2 (round 2): preserve the underlying rejection instead of
            // discarding it — a bare `catch {}` here would make a
            // body-read failure silently invisible, which is exactly the
            // debugging trap the no-swallowed-errors rule exists to
            // prevent.
            const cause = textError instanceof Error ? textError : new Error(String(textError));
            return err(
              serviceError(
                ErrorCodes.KV_WRITE_FAILED,
                `Failed to batch put ${items.length} key(s): ${response.status} - <response body could not be read: ${cause.message}>`,
                "kv",
                { cause, meta: { status: response.status, statusText: response.statusText } }
              )
            );
          }

          if (response.status === 401 || response.status === 403) {
            return this.authorizationFailure(
              `Failed to batch put ${items.length} key(s)`,
              response,
              errorText,
              paths,
              KVAction.PUT
            );
          }

          const quotaError = this.handleQuotaErrorResponse(
            response,
            errorText,
            "batch"
          );
          if (quotaError) {
            return quotaError;
          }

          return err(
            serviceError(
              ErrorCodes.KV_WRITE_FAILED,
              `Failed to batch put ${items.length} key(s): ${response.status} - ${errorText}`,
              "kv",
              { meta: { status: response.status, statusText: response.statusText } }
            )
          );
        }

        let rawBody: unknown;
        try {
          rawBody = await response.json();
        } catch (jsonError) {
          // A 2xx response whose body isn't valid JSON is precisely the
          // unconfirmed-2xx case — the node answered success but the write
          // set can't be confirmed. Falling through to the generic catch
          // below would carry only `requestMayHaveDispatched`, omitting
          // `responseReceived`/`status`/`outcome`, so this must be classified
          // here with the identical metadata block used by the two sibling
          // unconfirmed branches (Sol B3).
          //
          // Sol B2 (round 2): preserve the underlying rejection instead of
          // discarding it — a bare `catch {}` here would make a
          // JSON-parse failure silently invisible, which is exactly the
          // debugging trap the no-swallowed-errors rule exists to
          // prevent.
          const cause = jsonError instanceof Error ? jsonError : new Error(String(jsonError));
          // The configured timeout can also elapse while the 2xx body is
          // still streaming: report TIMEOUT, with the same unconfirmed meta.
          const timedOut = isRequestTimeoutError(cause);
          return err(
            serviceError(
              timedOut ? ErrorCodes.TIMEOUT : ErrorCodes.NETWORK_ERROR,
              timedOut
                ? `KV batchPut response body did not arrive in time: ${cause.message}`
                : `KV batchPut response was not valid JSON: ${cause.message}`,
              "kv",
              {
                cause,
                meta: {
                  ...(timedOut ? { timeoutMs: cause.timeoutMs } : {}),
                  requestMayHaveDispatched: true,
                  responseReceived: true,
                  status: response.status,
                  outcome: "batch-unconfirmed",
                },
              }
            )
          );
        }

        const batchResponse = this.normalizeBatchPutResponse(rawBody);
        if (!batchResponse) {
          // The code stays NETWORK_ERROR deliberately: adding a member to
          // ErrorCodes (types.ts:73-115) widens the exported ErrorCode union
          // (:117) and would break consumers with exhaustive switches. The
          // node answered 2xx (the write very likely landed) but the body
          // could not confirm it, so the ambiguity is carried in metadata
          // instead of a dedicated code.
          return err(
            serviceError(
              ErrorCodes.NETWORK_ERROR,
              "KV batchPut response did not include matching written keys and count",
              "kv",
              {
                meta: {
                  requestMayHaveDispatched: true,
                  responseReceived: true,
                  status: response.status,
                  outcome: "batch-unconfirmed",
                },
              }
            )
          );
        }

        // Validate against the exact requested path set, not just internal
        // self-consistency (count === written.length would accept a
        // malformed response that reports the right count for the wrong
        // keys, e.g. a partial write padded to look complete).
        const requestedPaths = new Set(paths);
        const writtenPaths = new Set(batchResponse.written);
        const matchesRequest =
          batchResponse.count === paths.length &&
          batchResponse.written.length === paths.length &&
          writtenPaths.size === paths.length &&
          batchResponse.written.every((key) => requestedPaths.has(key));

        if (!matchesRequest) {
          // Same rationale as above: NETWORK_ERROR is kept and the
          // ambiguity is carried in meta rather than a new ErrorCodes member.
          return err(
            serviceError(
              ErrorCodes.NETWORK_ERROR,
              `KV batchPut response did not confirm all ${paths.length} requested key(s) were written`,
              "kv",
              {
                meta: {
                  requestMayHaveDispatched: true,
                  responseReceived: true,
                  status: response.status,
                  outcome: "batch-unconfirmed",
                },
              }
            )
          );
        }

        return ok(batchResponse);
      } catch (error) {
        const wrapped = wrapError("kv", error);
        return err({
          ...wrapped,
          meta: { ...wrapped.meta, requestMayHaveDispatched },
        });
    }
  }

  /**
   * List keys with optional prefix filtering.
   */
  async list(options?: KVListOptions): Promise<Result<KVListResponse>> {
    return this.withTelemetry("list", options?.prefix, async () => {
      if (options?.source !== "network" && this.readThroughReady !== null) await this.readThroughReady();
      if (!this.requireAuth()) {
        return err(authRequiredError("kv"));
      }

      if (
        options?.limit !== undefined &&
        (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 1000)
      ) {
        return err(serviceError(
          ErrorCodes.INVALID_INPUT,
          "KV list limit must be an integer from 1 through 1000",
          "kv"
        ));
      }

      // Build the path from prefix and optional path
      let listPath = options?.prefix ?? this._config.prefix ?? "";
      if (options?.path) {
        listPath = listPath ? `${listPath}/${options.path}` : options.path;
      }

      const request = this.createRequestSignal(options?.signal, options?.timeout);
      try {
        const network = () => this.listFromNetwork(listPath, options, request.signal);
        let page: Result<KVListPage>;
        if (options?.source === "network") {
          const observer = this.readThrough;
          if (observer === null) {
            page = await network();
          } else {
            let outcome: "found" | "not_found" | "error" = "error";
            const startedAt = Date.now();
            try {
              page = await network();
              outcome = page.ok ? "found" : "error";
            } finally {
              try {
                observer.observeNetworkRequested({
                  op: "list",
                  space: this.context.session!.spaceId,
                  path: listPath,
                  reason: "NETWORK_REQUESTED",
                  outcome,
                  latencyMs: Date.now() - startedAt,
                });
              } catch {
                // Observation is best-effort and must not affect the network read.
              }
            }
          }
        } else if (this.readThrough === null) {
          page = await network();
        } else if (options?.entries) {
          // A replica holds keys and values, not sizes or write times, so
          // entries come from the node. Offline, list the replica's keys
          // without entries; the failed read is not sent again.
          const listed = await network().catch((error) => err(wrapError("kv", error)));
          page = listed.ok || (listed.error.code !== ErrorCodes.NETWORK_ERROR && listed.error.code !== ErrorCodes.TIMEOUT)
            ? listed
            : await this.readThrough.list({
              space: this.context.session!.spaceId,
              listPath,
              options: { ...options, entries: false },
              signal: request.signal,
              network: async () => listed,
            });
        } else {
          page = await this.readThrough.list({
            space: this.context.session!.spaceId,
            listPath,
            options,
            signal: request.signal,
            network,
          });
        }
        return page.ok
          ? this.finishList(page.data, listPath, options?.removePrefix)
          : page;
      } catch (error) {
        return err(wrapError("kv", error));
      } finally {
        request.dispose();
      }
    });
  }
  private async listFromNetwork(
    listPath: string,
    options: KVListOptions | undefined,
    signal: AbortSignal
  ): Promise<Result<KVListPage>> {
    const response = await this.invokeOperation(
      listPath,
      KVAction.LIST,
      undefined,
      signal,
      options?.limit === undefined && options?.cursor === undefined && !options?.entries
        ? undefined
        : {
            ...(options?.limit === undefined ? {} : { "x-tinycloud-limit": String(options.limit) }),
            ...(options?.cursor === undefined ? {} : { "x-tinycloud-cursor": options.cursor }),
            ...(options?.entries ? { "x-tinycloud-list-entries": "true" } : {}),
          }
    );
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return this.authorizationFailure(
          "Failed to list keys",
          response,
          await this.readAuthorizationText(response),
          [listPath],
          KVAction.LIST
        );
      }
      const errorText = await response.text();
      const message = `Failed to list keys: ${response.status} - ${errorText}`;
      const retryError = nodeRetryError("kv", message, response, errorText);
      if (retryError) return err(retryError);
      return err(serviceError(
        ErrorCodes.NETWORK_ERROR,
        message,
        "kv",
        { meta: { status: response.status, statusText: response.statusText } }
      ));
    }
    const listed =
      (await this.parseResponse<Array<string | KVListNodeEntry>>(response, options?.raw)) ?? [];
    // `raw` returns the body text unparsed, as before. An item that is
    // neither a key nor an entry with a string key is dropped.
    const items = Array.isArray(listed)
      ? listed.filter((item) => typeof item === "string" || typeof item?.key === "string")
      : undefined;
    const keys = items
      ? items.map((item) => (typeof item === "string" ? item : item.key))
      : (listed as unknown as string[]);
    return ok({
      keys,
      ...(options?.entries && items ? { entries: items.map(listEntry) } : {}),
      ...(response.headers.get("x-tinycloud-truncated") === null
        ? {}
        : { truncated: response.headers.get("x-tinycloud-truncated") === "true" }),
      ...(response.headers.get("x-tinycloud-next-cursor") === null
        ? {}
        : { nextCursor: response.headers.get("x-tinycloud-next-cursor") ?? undefined }),
    });
  }

  private finishList(
    page: KVListPage,
    listPath: string,
    removePrefix: boolean | undefined
  ): Result<KVListResponse> {
    let keys = page.keys;
    let entries = page.entries;
    if (removePrefix && listPath) {
      const prefixWithSlash = listPath.endsWith("/") ? listPath : `${listPath}/`;
      const relative = (key: string) =>
        key.startsWith(prefixWithSlash) ? key.slice(prefixWithSlash.length) : key;
      keys = keys.map(relative);
      entries = entries?.map((entry) => ({ ...entry, key: relative(entry.key) }));
    }
    return ok({ keys, ...(entries === undefined ? {} : { entries }),
      ...(page.truncated === undefined ? {} : { truncated: page.truncated }),
      ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }) });
  }

  /**
   * Read one page of the `tinycloud.kv/sync` change feed for a prefix.
   */
  async changes(options: KVChangesOptions): Promise<Result<KVChangesResponse>> {
    return this.withTelemetry("changes", options?.prefix, async () => {
      if (!this.requireAuth()) {
        return err(authRequiredError("kv"));
      }

      // Plain-JS callers can omit the options; TypeScript requires them.
      if (typeof options?.prefix !== "string" || options.prefix.length === 0) {
        return err(serviceError(
          ErrorCodes.INVALID_INPUT,
          "KV changes prefix must be a non-empty string",
          "kv"
        ));
      }
      if (
        options.limit !== undefined &&
        (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 1000)
      ) {
        return err(serviceError(
          ErrorCodes.INVALID_INPUT,
          "KV changes limit must be an integer from 1 through 1000",
          "kv"
        ));
      }

      const requestPrefix = options.prefix === "/" ? "" : options.prefix;
      const headers: Record<string, string> = {};
      if (options.limit !== undefined) headers["x-tinycloud-limit"] = String(options.limit);
      if (options.cursor !== undefined) headers["x-tinycloud-cursor"] = options.cursor;
      if (options.retentionGrant !== undefined) {
        headers["x-tinycloud-retention-grant"] = options.retentionGrant;
      }

      const request = this.createRequestSignal(options.signal, options.timeout);
      try {
        const response = await this.invokeOperation(
          requestPrefix,
          KVAction.SYNC,
          undefined,
          request.signal,
          headers
        );

        if (!response.ok) {
          // Awaited so the timeout and abort listeners stay live while the
          // error body is read; `finally` disposes them only afterwards.
          return await this.changesFailure(response, options.prefix, request.signal);
        }

        const text = await response.text();
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          body = undefined;
        }
        const page = this.normalizeChangesResponse(body, options.prefix);
        if (!page) {
          return err(serviceError(
            ErrorCodes.NETWORK_ERROR,
            "KV changes response was not a tinycloud.kv/sync page",
            "kv",
            { meta: { status: response.status, statusText: response.statusText } }
          ));
        }
        return ok(page);
      } catch (error) {
        return err(wrapError("kv", error));
      } finally {
        request.dispose();
      }
    });
  }

  /**
   * Map a failed `kv/sync` response. 410 and the retention 403 carry
   * `{"error":{"code","reason"}}`; a revoked grant is a 401 whose whole body
   * is the node's revocation error (see REVOKED_BODY). A body read that
   * fails because the request was cancelled or timed out rethrows, so the
   * caller sees `ABORTED`/`TIMEOUT` rather than a mapped status.
   */
  private async changesFailure(
    response: FetchResponse,
    prefix: string,
    signal: AbortSignal
  ): Promise<Result<never>> {
    if (response.status === 404) {
      return this.classifyNotFound(response, prefix, await response.text());
    }
    let errorText: string;
    try {
      errorText = await response.text();
    } catch (error) {
      if (signal.aborted) throw error;
      errorText = "";
    }
    const meta = { status: response.status, statusText: response.statusText };
    let reason: string | undefined;
    let bodyCode: string | undefined;
    try {
      const body: unknown = JSON.parse(errorText);
      const error = isJsonObject(body) ? body.error : undefined;
      if (isJsonObject(error)) {
        if (typeof error.code === "string") bodyCode = error.code;
        if (typeof error.reason === "string") reason = error.reason;
      }
    } catch {
      // Plain-text body.
    }
    const context = `Failed to read KV changes for ${JSON.stringify(prefix)}`;

    if (response.status === 410) {
      return err(serviceError(
        ErrorCodes.KV_SYNC_RESET_REQUIRED,
        `${context}: the node requires a reset (${reason ?? "reason not given"}); discard sync state and restart without a cursor`,
        "kv",
        { meta: { ...meta, reason } }
      ));
    }
    if (response.status === 403 && bodyCode === "RETENTION_GRANT_REFUSED") {
      return err(serviceError(
        ErrorCodes.KV_RETENTION_GRANT_REFUSED,
        `${context}: the retention grant was refused (${reason ?? "reason not given"})`,
        "kv",
        { meta: { ...meta, reason } }
      ));
    }
    if (response.status === 401) {
      const revoked = revocationCodeOf(errorText);
      if (revoked !== undefined) {
        return err(serviceError(revoked, `${context}: 401 - ${errorText}`, "kv", {
          meta: {
            ...meta,
            ...invocationRefusalMeta(refusedInvocations.get(response), errorText),
          },
        }));
      }
    }
    if (response.status === 401 || response.status === 403) {
      return this.authorizationFailure(context, response, errorText, [prefix], KVAction.SYNC);
    }
    return err(serviceError(
      response.status === 400 ? ErrorCodes.INVALID_INPUT : ErrorCodes.NETWORK_ERROR,
      `${context}: ${response.status} - ${errorText}`,
      "kv",
      { meta }
    ));
  }

  private normalizeChangesResponse(data: unknown, requestedPrefix: string): KVChangesResponse | undefined {
    if (!isJsonObject(data)) return undefined;
    const { changes, more, cursor, source, authority } = data;
    if (
      !Array.isArray(changes) ||
      typeof more !== "boolean" ||
      typeof cursor !== "string" ||
      !isJsonObject(source) ||
      typeof source.nodeDid !== "string" ||
      typeof source.space !== "string" ||
      typeof source.prefix !== "string" ||
      !isJsonObject(authority)
    ) {
      return undefined;
    }
    const { notBefore, expiresAt, retainUntil } = authority;
    if (
      (notBefore !== null && typeof notBefore !== "string") ||
      (expiresAt !== null && typeof expiresAt !== "string") ||
      (retainUntil !== null && typeof retainUntil !== "string")
    ) {
      return undefined;
    }

    const parsed: KVChange[] = [];
    for (const change of changes) {
      if (!isJsonObject(change) || typeof change.key !== "string") return undefined;
      if (change.deleted === true) {
        parsed.push({ key: change.key, deleted: true });
        continue;
      }
      const { metadata } = change;
      if (
        change.deleted !== false ||
        typeof change.etag !== "string" ||
        !isJsonObject(metadata) ||
        !Object.values(metadata).every((value) => typeof value === "string")
      ) {
        return undefined;
      }
      parsed.push({
        key: change.key,
        deleted: false,
        etag: change.etag,
        metadata: metadata as Record<string, string>,
      });
    }

    return {
      changes: parsed,
      more,
      cursor,
      source: {
        nodeDid: source.nodeDid,
        space: source.space,
        prefix: requestedPrefix === "/" && source.prefix === "" ? "/" : source.prefix,
      },
      authority: { notBefore, expiresAt, retainUntil },
    };
  }

  /**
   * Delete a key.
   */
  async delete(
    key: string,
    options?: KVDeleteOptions
  ): Promise<Result<KVResponse<void>>> {
    return this.withTelemetry("delete", key, async () => {
      if (this.readThroughReady !== null) await this.readThroughReady();
      if (!this.requireAuth()) {
        return err(authRequiredError("kv"));
      }

      const path = this.getFullPath(key, options?.prefix);

      const request = this.createRequestSignal(options?.signal, options?.timeout);
      try {
        const network = () => this.deleteFromNetwork(key, path, options, request.signal);
        if (this.readThrough === null) return await network();
        return await this.readThrough.write({
          op: "delete",
          space: this.context.session!.spaceId,
          entries: [{ path }],
          signal: request.signal,
          conditional: options?.ifMatch !== undefined,
          network,
        });
      } catch (error) {
        return err(wrapError("kv", error));
      } finally {
        request.dispose();
      }
    });
  }
  private async deleteFromNetwork(
    key: string,
    path: string,
    options: KVDeleteOptions | undefined,
    signal: AbortSignal
  ): Promise<Result<KVResponse<void>>> {
    const response = await this.invokeOperation(
      path,
      KVAction.DELETE,
      undefined,
      signal,
      options?.ifMatch === undefined ? undefined : { "if-match": options.ifMatch }
    );
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return this.authorizationFailure(
          `Failed to delete key ${JSON.stringify(key)}`,
          response,
          await this.readAuthorizationText(response),
          [path],
          KVAction.DELETE
        );
      }
      if (response.status === 404) return this.classifyEntryNotFound(response, key, path);
      const errorText = await response.text();
      if (response.status === 412) {
        return err(serviceError(
          ErrorCodes.KV_PRECONDITION_FAILED,
          `KV precondition failed for key ${JSON.stringify(key)}`,
          "kv",
          { meta: { status: response.status, statusText: response.statusText } }
        ));
      }
      const message = `Failed to delete key ${JSON.stringify(key)}: ${response.status} - ${errorText}`;
      const retryError = nodeRetryError("kv", message, response, errorText);
      if (retryError) return err(retryError);
      return err(serviceError(
        ErrorCodes.NETWORK_ERROR,
        message,
        "kv",
        { meta: { status: response.status, statusText: response.statusText } }
      ));
    }
    return ok({
      data: undefined as void,
      headers: this.createResponseHeaders(response.headers),
      ...(response.retry && { retry: response.retry }),
    });
  }

  /**
   * Get metadata for a key without retrieving the value.
   */
  async head(
    key: string,
    options?: KVHeadOptions
  ): Promise<Result<KVResponse<void>>> {
    return this.withTelemetry("head", key, async () => {
      if (!this.requireAuth()) {
        return err(authRequiredError("kv"));
      }

      const path = this.getFullPath(key, options?.prefix);

      const request = this.createRequestSignal(options?.signal, options?.timeout);
      try {
        const response = await this.invokeOperation(
          path,
          KVAction.HEAD,
          undefined,
          request.signal
        );

        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            return this.authorizationFailure(
              `Failed to get metadata for key ${JSON.stringify(key)}`,
              response,
              await this.readAuthorizationText(response),
              [path],
              KVAction.HEAD
            );
          }

          if (response.status === 404) {
            return await this.classifyEntryNotFound(response, key);
          }

          const errorText = await response.text();
          const message = `Failed to get metadata for key ${JSON.stringify(key)}: ${response.status} - ${errorText}`;
          const retryError = nodeRetryError("kv", message, response, errorText);
          if (retryError) return err(retryError);
          return err(
            serviceError(
              ErrorCodes.NETWORK_ERROR,
              message,
              "kv",
              { meta: { status: response.status, statusText: response.statusText } }
            )
          );
        }

        return ok({
          data: undefined as void,
          headers: this.createResponseHeaders(response.headers, false),
        });
      } catch (error) {
        return err(wrapError("kv", error));
      } finally {
        request.dispose();
      }
    });
  }

  async batchHead(
    keys: string[],
    options?: KVBatchHeadOptions
  ): Promise<Result<KVBatchReadResponse<void>>> {
    return this.withTelemetry("batchHead", String(keys.length), () =>
      this.batchRead<void>(keys, KVAction.HEAD, options)
    );
  }

  /**
   * Create a short-lived signed URL for reading a KV object.
   */
  async createSignedReadUrl(
    key: string,
    options?: KVCreateSignedReadUrlOptions
  ): Promise<Result<KVSignedReadUrlResponse>> {
    return this.withTelemetry("createSignedReadUrl", key, async () => {
      if (!this.requireAuth()) {
        return err(authRequiredError("kv"));
      }

      const path = this.getFullPath(key, options?.prefix);
      const session = this.context.session!;
      const body: {
        space: string;
        path: string;
        ttl_seconds: number;
        content_hash?: string;
        etag?: string;
      } = {
        space: session.spaceId,
        path,
        ttl_seconds:
          options?.expiresInSeconds ??
          Math.ceil(DEFAULT_SIGNED_READ_URL_EXPIRY_MS / 1000),
      };

      if (options?.contentHash !== undefined) {
        body.content_hash = options.contentHash;
      }
      if (options?.etag !== undefined) {
        body.etag = options.etag;
      }

      const request = this.createRequestSignal(options?.signal, options?.timeout);
      try {
        const response = await this.invokeWithRetry(
          `${this.host}/signed/kv`,
          () => this.context.invoke(session, "kv", path, KVAction.GET),
          {
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
            signal: request.signal,
          }
        );

        if (!response.ok) {
          return await this.createSignedReadUrlError(response, key, path);
        }

        const signedUrl = this.normalizeSignedReadUrlResponse(
          await response.json()
        );
        if (!signedUrl) {
          return err(
            serviceError(
              ErrorCodes.NETWORK_ERROR,
              "Signed read URL response did not include url, ticketId, and expiresAt",
              "kv"
            )
          );
        }

        return ok(signedUrl);
      } catch (error) {
        return err(wrapError("kv", error));
      } finally {
        request.dispose();
      }
    });
  }

  /**
   * Create a prefix-scoped view of this KV service.
   *
   * Returns a PrefixedKVService that automatically prefixes all
   * key operations with the specified prefix. This enables apps
   * to isolate their data within a shared space.
   *
   * @param prefix - The prefix to apply to all operations
   * @returns A PrefixedKVService scoped to the prefix
   *
   * ## Prefix Conventions
   *
   * | Pattern | Use Case | Example |
   * | -- | -- | -- |
   * | `/app.{domain}/` | App-private data | `/app.photos.xyz/settings.json` |
   * | `/{type}/` | Shared data type | `/photos/vacation.jpg` |
   * | `/.{name}/` | Hidden/system data | `/.cache/thumbnails/` |
   * | `/public/` | Explicitly shareable | `/public/profile.json` |
   *
   * @example
   * ```typescript
   * const space = sdk.space('default');
   *
   * // Create prefix-scoped views
   * const myApp = space.kv.withPrefix('/app.myapp.com');
   * const sharedPhotos = space.kv.withPrefix('/photos');
   *
   * // Operations are automatically prefixed
   * await myApp.put('settings.json', { theme: 'dark' });
   * // -> Actually writes to: /app.myapp.com/settings.json
   *
   * await myApp.get('settings.json');
   * // -> Actually reads from: /app.myapp.com/settings.json
   *
   * await sharedPhotos.list();
   * // -> Lists: /photos/*
   *
   * // Nested prefixes
   * const settings = myApp.withPrefix('/settings');
   * await settings.get('theme.json');  // -> /app.myapp.com/settings/theme.json
   * ```
   */
  withPrefix(prefix: string): IPrefixedKVService {
    return new PrefixedKVService(this, prefix);
  }
}
