/**
 * DataVaultService - Encrypted key-value storage service implementation.
 *
 * Platform-agnostic encrypted KV service that wraps KVService internally.
 * Every entry is an `InlineEncryptedEnvelope` stored at `vault/<key>`, sealed
 * to the account's encryption network (or to a record's own named key) and
 * opened through node-mediated decrypt with the session's delegation proof.
 */

import { BaseService } from "../base/BaseService";
import {
  Result,
  ok,
  ErrorCodes,
  ServiceError,
} from "../types";
import { authorizationVerdictOf, parsePermissionHint } from "../errors";
import { routingFailure } from "../resourceRouting";
import type { IKVService } from "../kv/IKVService";
import type {
  DecryptCapabilityProof,
  InlineEncryptedEnvelope,
} from "../encryption";
import type { NamedKeyEnvelope } from "../encryption/namedKeys";
import type { PermissionHint } from "../types";
import { base64Decode as envelopeBase64Decode } from "../encryption/canonical";
import { parseSecretCatalogKey, secretKeyPath } from "../secrets/paths";
import type { IDataVaultService } from "./IDataVaultService";
import {
  DataVaultConfig,
  VaultPutOptions,
  VaultGetOptions,
  VaultListOptions,
  VaultEntry,
  VaultNetworkReadResult,
  VaultResealResult,
  VaultError,
  VaultErrorInput,
  VaultHeaders,
  VaultListPage,
  type VaultNamedKeys,
} from "./types";

// =============================================================================
// Extended Config
// =============================================================================

/**
 * Extended config used internally by DataVaultService.
 * Includes the KV service the vault stores its envelopes in.
 */
interface DataVaultServiceConfig extends DataVaultConfig {
  [key: string]: unknown;
  /** TinyCloud instance for KV operations */
  tc: {
    kv: IKVService;
  };
}

// =============================================================================
// Helper Functions
// =============================================================================

/** Convert a caught value to an Error. WASM throws plain objects, not Error instances. */
function toError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (typeof error === "object" && error !== null) {
    return new Error(JSON.stringify(error));
  }
  return new Error(String(error));
}

function toBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function fromBytes(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function unwrapKVData<T = unknown>(value: unknown): T {
  if (value !== null && typeof value === "object" && "data" in value) {
    return (value as { data: T }).data;
  }
  return value as T;
}

function hasHttpResponse(error: ServiceError): boolean {
  return typeof error.meta?.status === "number" || typeof error.meta?.nodeStatus === "number";
}

/** A missing key, not an unhosted space, whose error carries the status. `keyAbsent` tells whether that is proven. */
function isMissingKvKey(error: ServiceError): boolean {
  return error.code === ErrorCodes.KV_NOT_FOUND && error.meta?.status === undefined;
}

function defaultVaultMessage(input: VaultErrorInput): string {
  switch (input.code) {
    case "DECRYPTION_FAILED": return input.message ?? "Decryption failed";
    case "KEY_NOT_FOUND": return input.message ?? `Key not found: ${input.key}`;
    case "INTEGRITY_ERROR": return input.message ?? "Integrity check failed";
    case "VAULT_LOCKED": return input.message ?? "Vault is locked";
    case "STORAGE_ERROR": return input.message ?? input.cause.message;
    case "ALREADY_EXISTS": return input.message ?? `A value already exists at ${input.key}`;
    case "AUTH_UNAUTHORIZED": return input.message;
    case "PERMISSION_DENIED": return input.message;
    case "AAD_MISMATCH":
    case "UNSUPPORTED_FORMAT":
    case "ETAG_MISMATCH":
    case "INVALID_ETAG":
    case "OUTCOME_UNKNOWN":
    case "NODE_BUSY":
    case "STORAGE_QUOTA_EXCEEDED":
    case "STORAGE_LIMIT_REACHED":
      return input.message;
    default:
      return input.message ?? input.code;
  }
}

function vaultError(input: VaultErrorInput): Result<never, VaultError> {
  const error: VaultError = {
    ...input,
    service: "vault",
    message: defaultVaultMessage(input),
  };
  return { ok: false, error };
}

/**
 * Carry a KV `ServiceError` as an `Error` cause without losing its typed
 * fields (`code`, `service`, `meta`, nested `cause`), so a `VaultError` stays
 * assignable to `ServiceError` and capability walkers can still read it.
 */
function typedKvCause(error: ServiceError): ServiceError & Error {
  return Object.assign(new Error(error.message), {
    name: "ServiceError",
    code: error.code,
    service: error.service,
    ...(error.meta !== undefined ? { meta: error.meta } : {}),
    ...(error.cause !== undefined ? { cause: error.cause } : {}),
  });
}

/**
 * Space ids spell their EVM address as lowercase or EIP-55 checksummed
 * depending on the capability boundary that produced them. The two spellings
 * name the same space, so compare them with every `0x<40 hex>` lowercased.
 */
function canonicalAadSpaceId(spaceId: string): string {
  return spaceId.replace(/0x[0-9a-fA-F]{40}/g, (address) => address.toLowerCase());
}

/**
 * Check a parsed KV value for `expectAad`. `corrupt`: not an envelope (null, a
 * number, a string, an array, or an object missing the fields every envelope
 * carries), so it is reported exactly as without `expectAad`. `mismatch`: an
 * envelope whose AAD is not `tinycloud.vault:<spaceId>:<key>` for this vault's
 * space (spelling-insensitive) and this exact key, or has none.
 *
 * The AAD is authenticated by the cipher, so a tampered value fails decryption
 * too; this rejects a genuine envelope written for another key. It is decoded
 * with the decoder the decrypt itself uses.
 */
function checkEnvelopeAad(
  value: unknown,
  spaceId: string,
  key: string,
): "ok" | "corrupt" | "mismatch" {
  const e = value as Record<string, unknown> | null;
  if (
    typeof e !== "object" ||
    e === null ||
    Array.isArray(e) ||
    !["networkId", "alg", "encryptedSymmetricKey", "encryptedSymmetricKeyHash", "ciphertext"].every(
      (field) => typeof e[field] === "string" && e[field] !== "",
    ) ||
    !Number.isInteger(e.keyVersion) ||
    (e.aad !== undefined && typeof e.aad !== "string")
  ) {
    return "corrupt";
  }
  let aad = "";
  try {
    if (typeof e.aad === "string") aad = fromBytes(envelopeBase64Decode(e.aad));
  } catch {
    // Not decodable: no AAD to match.
  }
  const suffix = `:${key}`;
  return aad.endsWith(suffix) &&
    canonicalAadSpaceId(aad.slice(0, -suffix.length)) === canonicalAadSpaceId(`tinycloud.vault:${spaceId}`)
    ? "ok"
    : "mismatch";
}

/**
 * The AAD check a read asks for. A secret read (`keyPath` given) still accepts
 * a v1 envelope carrying no AAD until migrate reseals it (TC-3801); a v1 one
 * carrying AAD, every v2 one, and a plain `expectAad` read stay strict.
 */
function checkReadAad(
  envelope: unknown,
  spaceId: string,
  key: string,
  options: VaultGetOptions<unknown> | undefined,
): "ok" | "corrupt" | "mismatch" {
  if (options?.expectAad !== true && options?.keyPath === undefined) return "ok";
  const verdict = checkEnvelopeAad(envelope, spaceId, key);
  if (verdict !== "mismatch" || options?.keyPath === undefined) return verdict;
  const { keyPath, aad } = envelope as Record<string, unknown>;
  return keyPath === undefined && aad === undefined ? "ok" : verdict;
}

/**
 * HTTP statuses after which a write may still have been applied. Same set as
 * the account index's `AMBIGUOUS_WRITE_STATUSES` (sdk-core `AccountService`):
 * a gateway or proxy can answer for a write the node committed.
 */
const AMBIGUOUS_WRITE_STATUSES = [500, 502, 503, 504, 520, 522, 524];

/**
 * Classify a failed `ifMatch` write into a distinct vault code. Returns
 * `undefined` for anything else, which keeps its existing mapping.
 *
 * `OUTCOME_UNKNOWN` covers the node's `outcome_unknown`, gateway answers that
 * may follow a commit (502, 504, 52x, or a 503 without the node's busy body),
 * and a connection that failed after the request may have been sent.
 * `NODE_BUSY` is only the node's own busy/timeout body (nothing was written).
 */
function ifMatchWriteError(
  key: string,
  error: ServiceError,
): Result<never, VaultError> | undefined {
  const status = error.meta?.status;
  const code =
    error.code === ErrorCodes.KV_PRECONDITION_FAILED
      ? "ETAG_MISMATCH"
      : error.code === ErrorCodes.KV_WRITE_FAILED && status === 400
        ? "INVALID_ETAG"
        : error.code === ErrorCodes.OUTCOME_UNKNOWN ||
            (error.code === ErrorCodes.KV_WRITE_FAILED &&
              typeof status === "number" &&
              AMBIGUOUS_WRITE_STATUSES.includes(status)) ||
            ((error.code === ErrorCodes.NETWORK_ERROR || error.code === ErrorCodes.TIMEOUT) &&
              status === undefined &&
              error.meta?.requestMayHaveDispatched !== false)
          ? "OUTCOME_UNKNOWN"
          : error.code === ErrorCodes.NODE_BUSY || error.code === ErrorCodes.REQUEST_TIMEOUT
            ? "NODE_BUSY"
            : undefined;
  if (code === undefined) return undefined;
  return vaultError({
    code,
    key,
    message: error.message,
    ...(error.meta !== undefined ? { meta: error.meta } : {}),
    cause: typedKvCause(error),
  });
}

/**
 * Wrap a failed KV operation. A storage rejection keeps its code, message and
 * byte counts so callers can tell "storage full" from other failures. An
 * authorization refusal is split by the SDK's own verdict: a 401 stays
 * `AUTH_UNAUTHORIZED` (sign in again); a 403, or a refusal without a status,
 * becomes `PERMISSION_DENIED`. Both keep the KV `meta` and the typed KV error
 * as `cause`, so capability hints survive the vault layer.
 */
function kvError(
  context: string,
  error: ServiceError
): Result<never, VaultError> {
  const routing = routingFailure(error);
  if (routing) return vaultError(routing);
  if (
    error.code === ErrorCodes.STORAGE_QUOTA_EXCEEDED ||
    error.code === ErrorCodes.STORAGE_LIMIT_REACHED
  ) {
    return vaultError({ code: error.code, message: error.message, meta: error.meta });
  }
  const message = `${context}: ${error.message}`;
  if (error.code === ErrorCodes.AUTH_UNAUTHORIZED || error.code === ErrorCodes.PERMISSION_DENIED) {
    const code = error.code === ErrorCodes.AUTH_UNAUTHORIZED && authorizationVerdictOf(error) === "unauthenticated"
      ? "AUTH_UNAUTHORIZED"
      : "PERMISSION_DENIED";
    return vaultError({
      code,
      message,
      ...(error.meta !== undefined ? { meta: error.meta } : {}),
      cause: typedKvCause(error),
    });
  }
  return vaultError({
    code: "STORAGE_ERROR",
    cause: new Error(message, { cause: typedKvCause(error) }),
    ...(error.meta !== undefined ? { meta: error.meta } : {}),
  });
}

function kvEntryError(key: string, context: string, error: ServiceError): Result<never, VaultError> {
  if (isMissingKvKey(error)) return vaultError({ code: "KEY_NOT_FOUND", key, ...(error.keyAbsent && { keyAbsent: true }) });
  switch (error.code) {
    case ErrorCodes.NODE_BUSY:
    case ErrorCodes.OUTCOME_UNKNOWN:
    case ErrorCodes.NETWORK_ERROR:
    case ErrorCodes.TIMEOUT:
    case ErrorCodes.REQUEST_TIMEOUT:
    case ErrorCodes.ABORTED:
    case ErrorCodes.AUTH_REQUIRED:
    case ErrorCodes.AUTH_EXPIRED:
    case ErrorCodes.KV_RESPONSE_TOO_LARGE:
    case ErrorCodes.KV_PRECONDITION_FAILED:
      return vaultError({
        code: error.code,
        key,
        message: error.message,
        ...(error.meta !== undefined ? { meta: error.meta } : {}),
        cause: typedKvCause(error),
      });
    default:
      return kvError(context, error);
  }
}

// =============================================================================
// DataVaultService
// =============================================================================

/** Plaintext of a stored envelope, or why it was not opened. */
type StoredDecrypt =
  | { ok: true; data: Uint8Array }
  | { ok: false; error: { code: string; message: string; permissionHint?: PermissionHint } };

/** A failed network read, message-free. */
type VaultNetworkReadFailure = Exclude<VaultNetworkReadResult<never>, { status: "ok" }>;

/** Why a reseal skipped a record it could not read or open. */
function resealReadReason(status: VaultNetworkReadFailure["status"]): "not_found" | "permission_required" | "read_failed" | "aad_mismatch" {
  return status === "not_found" || status === "permission_required" || status === "aad_mismatch" ? status : "read_failed";
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

/**
 * Whether a parsed `vault/<key>` value is a stored record in another format: a
 * `{ data, metadata }` object that names no encryption network and carries no
 * ciphertext. Such an entry is reported as `UNSUPPORTED_FORMAT`. Any other
 * value that is not a network envelope stays a corrupt envelope.
 */
function isUnsupportedFormat(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "data" in value &&
    !("networkId" in value) &&
    !("ciphertext" in value)
  );
}

function unsupportedFormat(key: string): Result<never, VaultError> {
  return vaultError({
    code: "UNSUPPORTED_FORMAT",
    key,
    message: `Vault entry "${key}" is in an unsupported format: it is not an encryption network envelope. Delete it and store the value again with vault.put.`,
  });
}

/**
 * Data Vault service implementation.
 *
 * Provides encrypted key-value storage sealed to the account's encryption
 * network. Reads are opened by the node with the session's delegation proof;
 * there is no local key material to unlock.
 *
 * @example
 * ```typescript
 * // Store encrypted data
 * await vault.put('secret/notes', { content: 'Hello' });
 *
 * // Retrieve and decrypt
 * const entry = await vault.get<{ content: string }>('secret/notes');
 * if (entry.ok) {
 *   console.log(entry.data.value.content); // 'Hello'
 * }
 * ```
 */
export class DataVaultService extends BaseService implements IDataVaultService {
  /**
   * Service identifier for registration.
   */
  static readonly serviceName = "vault";

  /**
   * Service configuration.
   */
  declare protected _config: DataVaultServiceConfig;

  private vaultConfig: DataVaultServiceConfig;

  /**
   * Create a new DataVaultService instance.
   *
   * @param config - Service configuration including the encryption network and KV
   */
  constructor(config: DataVaultServiceConfig) {
    super();
    if (config.encryption == null) {
      throw new TypeError("DataVaultService requires config.encryption: the encryption network its entries are sealed to");
    }
    this.vaultConfig = config;
    this._config = config;
  }

  /**
   * Get the service configuration.
   */
  get config(): DataVaultServiceConfig {
    return this._config;
  }

  /**
   * Convenience accessor for TinyCloud instance.
   */
  private get tc() {
    return this.vaultConfig.tc;
  }

  private get networkEncryption() {
    return this.vaultConfig.encryption;
  }

  private async decryptCapabilityProof(): Promise<DecryptCapabilityProof> {
    const proof = this.networkEncryption.decryptCapabilityProof;
    if (typeof proof === "function") {
      return await proof();
    }
    return proof ?? { proofs: [] };
  }

  private async namedKeys(): Promise<VaultNamedKeys> {
    const load = this.networkEncryption.namedKeys;
    if (load === undefined) throw new Error("Named-key encryption is not configured");
    return load();
  }

  /**
   * Open a stored envelope. Its own `keyPath` picks the key, never KV metadata
   * (TC-3284). None: the network root key, unless `namedKeyOnly`. Present:
   * only a v2 envelope on this vault's network naming exactly
   * `options.keyPath`, opened with one decrypt on that key; a node refusal
   * carries a hint for exactly that key.
   */
  private async decryptStored(
    envelope: InlineEncryptedEnvelope,
    options: VaultGetOptions<unknown> | undefined,
  ): Promise<StoredDecrypt> {
    const config = this.networkEncryption;
    // Object(): a stored `null` reaches the v1 validator as before (corrupt).
    const { keyPath, networkId } = Object(envelope) as Partial<InlineEncryptedEnvelope>;
    if (keyPath === undefined) {
      return options?.namedKeyOnly
        ? { ok: false, error: { code: "LEGACY_ENVELOPE", message: "Envelope is sealed to the network key, not this record's own key" } }
        : config.service.decryptEnvelope(envelope, await this.decryptCapabilityProof());
    }
    if ((envelope.v as number) !== 2 || keyPath !== options?.keyPath ||
        canonicalAadSpaceId(String(networkId)) !== canonicalAadSpaceId(config.networkId)) {
      return { ok: false, error: { code: "INVALID_ENVELOPE", message: "Envelope is sealed to another key" } };
    }
    try {
      return { ok: true, data: await (await this.namedKeys()).decrypt(envelope as unknown as NamedKeyEnvelope) };
    } catch (error) {
      if (routingFailure(error)) throw error;
      const { code, status, message } = error as { code?: unknown; status?: unknown; message?: unknown };
      const keyStateUnavailable =
        code === "KEY_UNAVAILABLE" || code === "KEY_BLOCKED" || code === "KEY_DELETED" || code === "KEY_UNWRAP_FAILED";
      return {
        ok: false,
        error: !keyStateUnavailable && (status === 401 || status === 403)
          ? {
            code: "DECRYPT_DENIED",
            message: String(message),
            permissionHint: { service: "tinycloud.encryption", path: `${networkId}/${keyPath}`, actions: ["tinycloud.encryption/decrypt"] },
          }
          : { code: code === "INVALID_ENVELOPE" ? code : "DECRYPT_FAILED", message: String(message) },
      };
    }
  }

  private serializeValue(
    value: unknown,
    options?: VaultPutOptions,
  ): { plaintext: Uint8Array; contentType: string } {
    let plaintext: Uint8Array;
    if (value instanceof Uint8Array) {
      plaintext = value;
    } else if (options?.serialize) {
      plaintext = options.serialize(value);
    } else if (typeof value === "string") {
      plaintext = toBytes(value);
    } else {
      plaintext = toBytes(JSON.stringify(value));
    }

    const contentType =
      options?.contentType ??
      (value instanceof Uint8Array ? "application/octet-stream" : "application/json");
    return { plaintext, contentType };
  }

  private deserializeValue<T>(
    plaintext: Uint8Array,
    contentType: string,
    options?: VaultGetOptions<T>,
  ): T {
    if (options?.raw) {
      return plaintext as unknown as T;
    }
    if (options?.deserialize) {
      return options.deserialize(plaintext);
    }
    if (contentType === "application/json") {
      return JSON.parse(fromBytes(plaintext)) as T;
    }
    return plaintext as unknown as T;
  }

  private async putNetworkEncrypted(
    key: string,
    value: unknown,
    options?: VaultPutOptions,
  ): Promise<Result<void, VaultError>> {
    const config = this.networkEncryption;
    if (!this.requireAuth()) {
      return vaultError({
        code: "VAULT_LOCKED",
        message: "Authentication required",
      });
    }

    if (options?.ifMatch !== undefined) {
      if (options.ifNoneMatch !== undefined) {
        return vaultError({
          code: "STORAGE_ERROR",
          cause: new Error("ifMatch cannot be combined with ifNoneMatch"),
        });
      }
      if (!/^"[^"\s]+"$/.test(options.ifMatch)) {
        return vaultError({
          code: "INVALID_ETAG",
          key,
          message: options.ifMatch.startsWith("W/")
            ? "ifMatch is a weak etag (W/\"...\"): the node only issues strong etags, so the etag was weakened in transit (a proxy or CDN rewrote it). Read it from a connection that preserves strong ETags"
            : "ifMatch must be the strong, quoted ETag returned by a network read (VaultEntry.etag), passed exactly as returned",
        });
      }
    }

    try {
      const { plaintext, contentType } = this.serializeValue(value, options);
      const metadata: Record<string, string> = {
        [VaultHeaders.VERSION]: "2",
        [VaultHeaders.CIPHER]: "tinycloud-network-envelope",
        [VaultHeaders.CONTENT_TYPE]: contentType,
        ...(options?.metadata ?? {}),
      };
      const aad = toBytes(`tinycloud.vault:${this.vaultConfig.spaceId}:${key}`);
      const envelopeResult = options?.keyPath === undefined
        ? await config.service.encryptToNetwork(config.networkId, plaintext, { aad, metadata })
        : {
          ok: true as const,
          data: await (await this.namedKeys()).encrypt(options.keyPath, plaintext, {
            networkId: config.networkId, aad, metadata, ensureKey: true,
          }),
        };
      if (!envelopeResult.ok) {
        const routing = routingFailure(envelopeResult.error);
        if (routing) return vaultError(routing);
        return vaultError({
          code: "STORAGE_ERROR",
          cause: new Error(envelopeResult.error.message),
        });
      }

      const valuePath = `vault/${key}`;
      const valueBody = JSON.stringify(envelopeResult.data);
      const putOptions = options?.ifMatch !== undefined
        ? { ifMatch: options.ifMatch }
        : options?.ifNoneMatch !== undefined
          ? { ifNoneMatch: options.ifNoneMatch }
          : undefined;
      const valuePutResult = putOptions !== undefined
        ? await this.tc.kv.put(valuePath, valueBody, putOptions)
        : await this.tc.kv.put(valuePath, valueBody);
      if (!valuePutResult.ok) {
        // The next write reads the key or network again.
        const sealer = options?.keyPath === undefined ? config.service : await this.namedKeys();
        sealer.clearDescriptorCache?.();
        if (
          options?.ifNoneMatch !== undefined &&
          valuePutResult.error.code === ErrorCodes.KV_PRECONDITION_FAILED
        ) {
          return vaultError({
            code: "ALREADY_EXISTS",
            key,
            ...(valuePutResult.error.meta !== undefined
              ? { meta: valuePutResult.error.meta }
              : {}),
            cause: typedKvCause(valuePutResult.error),
          });
        }
        if (options?.ifMatch !== undefined) {
          const classified = ifMatchWriteError(key, valuePutResult.error);
          if (classified !== undefined) return classified;
        }
        return kvError("Failed to store encrypted value", valuePutResult.error);
      }

      return { ok: true, data: undefined };
    } catch (error) {
      const routing = routingFailure(error);
      if (routing) return vaultError(routing);
      return vaultError({
        code: "STORAGE_ERROR",
        cause: toError(error),
      });
    }
  }

  private async getNetworkEncrypted<T = unknown>(
    key: string,
    options?: VaultGetOptions<T>,
  ): Promise<Result<VaultEntry<T>, VaultError>> {
    if (!this.requireAuth()) {
      return vaultError({
        code: "VAULT_LOCKED",
        message: "Authentication required",
      });
    }

    try {
      const valueResult = await this.tc.kv.get<string>(`vault/${key}`, {
        raw: true,
        ...(options?.source === undefined ? {} : { source: options.source }),
      });
      if (!valueResult.ok) {
        return kvEntryError(key, "Failed to read encrypted value", valueResult.error);
      }

      const rawEnvelope = unwrapKVData<string>(valueResult.data);
      const envelope = (
        typeof rawEnvelope === "string" ? JSON.parse(rawEnvelope) : rawEnvelope
      ) as InlineEncryptedEnvelope;
      if (isUnsupportedFormat(envelope)) return unsupportedFormat(key);
      const verdict = checkReadAad(envelope, this.vaultConfig.spaceId, key, options);
      if (verdict === "corrupt") {
        return vaultError({ code: "DECRYPTION_FAILED", message: "envelope is malformed" });
      }
      if (verdict === "mismatch") {
        return vaultError({
          code: "AAD_MISMATCH",
          key,
          message: `Envelope at ${key} is not bound to this space and key`,
        });
      }
      const plaintextResult = await this.decryptStored(envelope, options);
      if (!plaintextResult.ok) {
        const routing = routingFailure(plaintextResult.error);
        if (routing) return vaultError(routing);
        const { code, message, permissionHint } = plaintextResult.error;
        return vaultError(code === "LEGACY_ENVELOPE"
          ? { code, key, message }
          : code === "DECRYPT_DENIED" && permissionHint !== undefined
            ? { code, key, message, permissionHint }
            : { code: "DECRYPTION_FAILED", message });
      }

      const metadata: Record<string, string> = envelope.metadata ?? {};
      const contentType =
        metadata[VaultHeaders.CONTENT_TYPE] ?? "application/json";
      const keyId =
        metadata[VaultHeaders.KEY_ID] ??
        envelope.encryptedSymmetricKeyHash.slice(0, 16);
      const value = this.deserializeValue<T>(
        plaintextResult.data,
        contentType,
        options,
      );

      const etag =
        options?.source === "network" ? valueResult.data.headers?.etag : undefined;
      return {
        ok: true,
        data: { value, metadata, keyId, ...(etag === undefined ? {} : { etag }) },
      };
    } catch (error) {
      const routing = routingFailure(error);
      if (routing) return vaultError(routing);
      return vaultError({
        code: "STORAGE_ERROR",
        cause: toError(error),
      });
    }
  }

  /**
   * Read a network-encrypted entry while preserving safe failure phases.
   *
   * Unlike {@link getNetworkEncrypted}, this is intentionally message-free so
   * an operation layer can distinguish an authorized absence from a failed
   * read without receiving node, envelope, plaintext, or key material.
   * Typed routing failures reject unchanged rather than becoming an ordinary
   * read/decrypt failure; the operation boundary projects their safe code.
   */
  async readNetworkEncrypted<T = unknown>(
    key: string,
    options?: VaultGetOptions<T>,
  ): Promise<VaultNetworkReadResult<T>> {
    const fetched = await this.fetchNetworkEnvelope(key);
    if (fetched.status !== "fetched") return fetched;
    const { envelope, etag } = fetched;

    const verdict = checkReadAad(envelope, this.vaultConfig.spaceId, key, options);
    if (verdict !== "ok") {
      return { status: verdict === "corrupt" ? "corrupt_envelope" : "aad_mismatch" };
    }

    const opened = await this.openStored(envelope, options);
    if (opened.status !== "opened") return opened;

    try {
      const metadata: Record<string, string> = envelope.metadata ?? {};
      const contentType =
        metadata[VaultHeaders.CONTENT_TYPE] ?? "application/json";
      const keyId =
        metadata[VaultHeaders.KEY_ID] ??
        envelope.encryptedSymmetricKeyHash.slice(0, 16);
      const value = this.deserializeValue<T>(
        opened.plaintext,
        contentType,
        options,
      );
      return {
        status: "ok",
        entry: { value, metadata, keyId, ...(etag === undefined ? {} : { etag }) },
      };
    } catch {
      return { status: "invalid_payload" };
    }
  }

  async resealToKey(
    key: string,
    keyPath: string,
    options?: { dryRun?: boolean },
  ): Promise<VaultResealResult> {
    // Only the secret's own key: `key` must be a secret's record and `keyPath`
    // exactly the key `secretKeyPath` derives for it (TC-3801).
    const secret = key.startsWith("secrets/") ? parseSecretCatalogKey(key.slice("secrets/".length)) : undefined;
    if (secret === undefined || secretKeyPath(secret.name, secret.scope) !== keyPath) {
      throw new Error(`resealToKey: ${JSON.stringify(keyPath)} is not the own key of ${JSON.stringify(key)}`);
    }
    const config = this.networkEncryption;
    if (!this.requireAuth()) return { status: "skipped", reason: "read_failed" };
    const aad = `tinycloud.vault:${this.vaultConfig.spaceId}:${key}`;

    // One reread after a lost `ifMatch` race; a second loss is a conflict.
    for (let attempt = 0; ; attempt++) {
      const fetched = await this.fetchNetworkEnvelope(key);
      if (fetched.status !== "fetched") return { status: "skipped", reason: resealReadReason(fetched.status) };
      const { envelope, etag } = fetched;

      // A secret read's AAD rule: a v1 copy written without AAD still moves.
      const verdict = checkReadAad(envelope, this.vaultConfig.spaceId, key, { keyPath });
      if (verdict !== "ok") {
        return { status: "skipped", reason: verdict === "corrupt" ? "read_failed" : "aad_mismatch" };
      }
      if (envelope.keyPath === keyPath && (envelope.v as number) === 2 &&
          canonicalAadSpaceId(String(envelope.networkId)) === canonicalAadSpaceId(config.networkId)) {
        return { status: "already" };
      }
      if (options?.dryRun === true) return { status: "pending" };
      if (etag === undefined) return { status: "skipped", reason: "write_failed" };

      const opened = await this.openStored(envelope, { keyPath });
      if (opened.status !== "opened") return { status: "skipped", reason: resealReadReason(opened.status) };

      let keys: VaultNamedKeys;
      let resealed: NamedKeyEnvelope;
      try {
        keys = await this.namedKeys();
        resealed = await keys.encrypt(keyPath, opened.plaintext, {
          networkId: config.networkId, aad: toBytes(aad), metadata: envelope.metadata ?? {}, ensureKey: true,
        });
      } catch (error) {
        if (routingFailure(error)) throw error;
        const { status } = error as { status?: unknown };
        return { status: "skipped", reason: status === 401 || status === 403 ? "permission_required" : "write_failed" };
      }
      try {
        if (!bytesEqual(await keys.decrypt(resealed), opened.plaintext)) return { status: "skipped", reason: "verify_failed" };
      } catch (error) {
        if (routingFailure(error)) throw error;
        return { status: "skipped", reason: "verify_failed" };
      }

      let written: Awaited<ReturnType<IKVService["put"]>>;
      try {
        written = await this.tc.kv.put(`vault/${key}`, JSON.stringify(resealed), { ifMatch: etag });
      } catch (error) {
        if (routingFailure(error)) throw error;
        return { status: "skipped", reason: "write_failed" };
      }
      if (written.ok) return { status: "moved" };
      if (routingFailure(written.error)) throw written.error;
      if (written.error.code !== ErrorCodes.KV_PRECONDITION_FAILED) return { status: "skipped", reason: "write_failed" };
      if (attempt > 0) return { status: "skipped", reason: "conflict" };
    }
  }

  /** Fetch a record's envelope from the network, with its ETag; message-free failures. */
  private async fetchNetworkEnvelope(key: string): Promise<
    | { status: "fetched"; envelope: InlineEncryptedEnvelope; etag: string | undefined }
    | VaultNetworkReadFailure
  > {
    if (!this.requireAuth()) {
      return { status: "read_failed" };
    }

    let valueResult: Awaited<ReturnType<IKVService["get"]>>;
    try {
      valueResult = await this.tc.kv.get<string>(`vault/${key}`, { raw: true, source: "network" });
    } catch (error) {
      if (routingFailure(error)) throw error;
      return { status: "node_unreachable" };
    }

    if (!valueResult.ok) {
      if (routingFailure(valueResult.error)) throw valueResult.error;
      const permissionHint = parsePermissionHint(valueResult.error.meta?.permissionHint);
      if (valueResult.error.code === "AUTH_UNAUTHORIZED" && permissionHint !== undefined) {
        return { status: "permission_required", hint: permissionHint };
      }
      if (isMissingKvKey(valueResult.error)) {
        return { status: "not_found", ...(valueResult.error.keyAbsent && { keyAbsent: true }) };
      }
      if (
        valueResult.error.code === "NODE_NOT_RESPONDING" ||
        valueResult.error.code === "NETWORK_ERROR" ||
        valueResult.error.code === "TIMEOUT" ||
        valueResult.error.code === "ABORTED"
      ) {
        return hasHttpResponse(valueResult.error)
          ? { status: "read_failed" }
          : { status: "node_unreachable" };
      }
      return { status: "read_failed" };
    }

    try {
      const rawEnvelope = unwrapKVData<string>(valueResult.data);
      const envelope = (
        typeof rawEnvelope === "string" ? JSON.parse(rawEnvelope) : rawEnvelope
      ) as InlineEncryptedEnvelope;
      // Message-free: an entry in an unsupported format reads as a corrupt envelope.
      if (isUnsupportedFormat(envelope)) return { status: "corrupt_envelope" };
      return { status: "fetched", envelope, etag: valueResult.data.headers?.etag };
    } catch {
      return { status: "corrupt_envelope" };
    }
  }

  /** {@link decryptStored} with message-free failures; typed routing failures reject. */
  private async openStored(
    envelope: InlineEncryptedEnvelope,
    options: VaultGetOptions<unknown> | undefined,
  ): Promise<{ status: "opened"; plaintext: Uint8Array } | VaultNetworkReadFailure> {
    let plaintextResult: StoredDecrypt;
    try {
      plaintextResult = await this.decryptStored(envelope, options);
    } catch (error) {
      if (routingFailure(error)) throw error;
      return { status: "decrypt_failed" };
    }

    if (plaintextResult.ok) return { status: "opened", plaintext: plaintextResult.data };
    if (routingFailure(plaintextResult.error)) throw plaintextResult.error;
    const permissionHint = parsePermissionHint(
      (plaintextResult.error as { permissionHint?: unknown }).permissionHint,
    );
    if (plaintextResult.error.code === "DECRYPT_DENIED" && permissionHint !== undefined) {
      return { status: "permission_required", hint: permissionHint };
    }
    if (plaintextResult.error.code === "INVALID_ENVELOPE") {
      return { status: "corrupt_envelope" };
    }
    if (plaintextResult.error.code === "LEGACY_ENVELOPE") {
      return { status: "legacy_envelope" };
    }
    if (plaintextResult.error.code === "NODE_NOT_RESPONDING" || plaintextResult.error.code === "TRANSPORT_ERROR") {
      return { status: "node_unreachable" };
    }
    return { status: "decrypt_failed" };
  }

  private async headNetworkEncrypted(
    key: string,
  ): Promise<Result<Record<string, string>, VaultError>> {
    if (!this.requireAuth()) {
      return vaultError({
        code: "VAULT_LOCKED",
        message: "Authentication required",
      });
    }

    try {
      const valueResult = await this.tc.kv.get<string>(`vault/${key}`, {
        raw: true,
        source: "network",
      });
      if (!valueResult.ok) {
        return kvEntryError(key, "Failed to read encrypted metadata", valueResult.error);
      }
      const rawEnvelope = unwrapKVData<string>(valueResult.data);
      const envelope = (
        typeof rawEnvelope === "string" ? JSON.parse(rawEnvelope) : rawEnvelope
      ) as InlineEncryptedEnvelope;
      if (isUnsupportedFormat(envelope)) return unsupportedFormat(key);
      return { ok: true, data: envelope.metadata ?? {} };
    } catch (error) {
      const routing = routingFailure(error);
      if (routing) return vaultError(routing);
      return vaultError({
        code: "STORAGE_ERROR",
        cause: toError(error),
      });
    }
  }

  /**
   * Encrypt and store a value at the given key.
   *
   * @param key - The key to store under
   * @param value - The value to encrypt and store
   * @param options - Optional put configuration
   */
  async put(
    key: string,
    value: unknown,
    options?: VaultPutOptions
  ): Promise<Result<void, VaultError>> {
    return this.withTelemetry("put", key, async () => {
      return this.putNetworkEncrypted(key, value, options);
    }) as Promise<Result<void, VaultError>>;
  }

  /**
   * Retrieve and decrypt a value by key.
   *
   * @param key - The key to retrieve
   * @param options - Optional get configuration
   * @returns Result with the decrypted entry
   */
  async get<T = unknown>(
    key: string,
    options?: VaultGetOptions<T>
  ): Promise<Result<VaultEntry<T>, VaultError>> {
    return this.withTelemetry("get", key, async () => {
      return this.getNetworkEncrypted<T>(key, options);
    }) as Promise<Result<VaultEntry<T>, VaultError>>;
  }

  /**
   * Delete an encrypted key.
   *
   * @param key - The key to delete
   */
  async delete(key: string): Promise<Result<void, VaultError>> {
    return this.withTelemetry("delete", key, async () => {
      if (!this.requireAuth()) {
        return vaultError({
          code: "VAULT_LOCKED",
          message: "Authentication required",
        });
      }

      try {
        const valueDelResult = await this.tc.kv.delete(`vault/${key}`);
        if (!valueDelResult.ok) {
          return kvEntryError(key, "Failed to delete encrypted value", valueDelResult.error);
        }
        return ok(undefined);
      } catch (error) {
        const routing = routingFailure(error);
        if (routing) return vaultError(routing);
        return vaultError({
          code: "STORAGE_ERROR",
          cause:
            toError(error),
        });
      }
    }) as Promise<Result<void, VaultError>>;
  }

  /**
   * List vault keys with optional prefix filtering.
   *
   * @param options - Optional list configuration
   * @returns Result with array of key names (vault/ prefix stripped)
   */
  async list(
    options?: VaultListOptions
  ): Promise<Result<string[], VaultError>> {
    const page = await this.listPage(options);
    return page.ok ? { ok: true, data: page.data.keys } : page;
  }

  async listPage(
    options?: VaultListOptions
  ): Promise<Result<VaultListPage, VaultError>> {
    return this.withTelemetry("list", options?.prefix, async () => {
      if (!this.requireAuth()) {
        return vaultError({
          code: "VAULT_LOCKED",
          message: "Authentication required",
        });
      }

      try {
        const listPrefix = options?.prefix
          ? `vault/${options.prefix}`
          : "vault/";

        const listResult = await this.tc.kv.list({
          prefix: listPrefix,
          removePrefix: true,
          ...(options?.limit === undefined ? {} : { limit: options.limit }),
          ...(options?.source === undefined ? {} : { source: options.source }),
          ...(options?.cursor === undefined ? {} : { cursor: options.cursor }),
        });

        if (!listResult.ok) {
          const routing = routingFailure(listResult.error);
          if (routing) return vaultError(routing);
          return vaultError({
            code: "STORAGE_ERROR",
            cause: new Error(
              `Failed to list vault keys: ${listResult.error.message}`
            ),
          });
        }

        // Keys are already stripped of the "vault/" prefix by removePrefix
        let keys = listResult.data.keys;

        // If a user prefix was provided, strip it too if requested
        if (options?.removePrefix && options.prefix) {
          const userPrefix = options.prefix.endsWith("/")
            ? options.prefix
            : `${options.prefix}/`;
          keys = keys.map((k) =>
            k.startsWith(userPrefix) ? k.slice(userPrefix.length) : k
          );
        }

        return ok({
          keys,
          truncated: listResult.data.truncated === true,
          ...(listResult.data.nextCursor === undefined ? {} : { nextCursor: listResult.data.nextCursor }),
        });
      } catch (error) {
        const routing = routingFailure(error);
        if (routing) return vaultError(routing);
        return vaultError({
          code: "STORAGE_ERROR",
          cause:
            toError(error),
        });
      }
    }) as Promise<Result<VaultListPage, VaultError>>;
  }

  /**
   * Get envelope metadata for a key without decrypting the value.
   *
   * @param key - The key to inspect
   * @returns Result with metadata headers
   */
  async head(
    key: string
  ): Promise<Result<Record<string, string>, VaultError>> {
    return this.withTelemetry("head", key, async () => {
      return this.headNetworkEncrypted(key);
    }) as Promise<Result<Record<string, string>, VaultError>>;
  }

  // =========================================================================
  // Batch Operations
  // =========================================================================

  /**
   * Encrypt and store multiple entries.
   *
   * @param entries - Array of key/value pairs with optional per-entry options
   * @returns Array of results, one per entry
   */
  async putMany(
    entries: Array<{ key: string; value: unknown; options?: VaultPutOptions }>
  ): Promise<Result<void, VaultError>[]> {
    return Promise.all(
      entries.map((entry) => this.put(entry.key, entry.value, entry.options))
    );
  }

  /**
   * Retrieve and decrypt multiple keys.
   *
   * @param keys - Array of keys to retrieve
   * @param options - Optional get configuration applied to all entries
   * @returns Array of results, one per key
   */
  async getMany<T = unknown>(
    keys: string[],
    options?: VaultGetOptions<T>
  ): Promise<Result<VaultEntry<T>, VaultError>[]> {
    return Promise.all(keys.map((key) => this.get<T>(key, options)));
  }

  /**
   * Retrieve and decrypt a value shared by another user.
   *
   * @param grantorDID - The DID of the user who shared the data
   * @param key - The key that was shared
   * @param options - Optional get configuration
   * @returns Result with the decrypted entry
   */
  async getShared<T = unknown>(
    grantorDID: string,
    key: string,
    options?: VaultGetOptions<T>
  ): Promise<Result<VaultEntry<T>, VaultError>> {
    return this.withTelemetry("getShared", key, async () => {
      if (options?.expectAad === true) {
        return vaultError({
          code: "STORAGE_ERROR",
          cause: new Error(
            "expectAad is not supported by getShared: the AAD binds the grantor's space, which this vault does not know",
          ),
        });
      }
      const grantorKV = options?.kv;
      if (!grantorKV) {
        return vaultError({
          code: "STORAGE_ERROR",
          cause: new Error(
            "getShared requires a delegated KV service via options.kv.",
          ),
        });
      }

      if (!this.requireAuth()) {
        return vaultError({
          code: "VAULT_LOCKED",
          message: "Authentication required",
        });
      }

      try {
        const valueResult = await grantorKV.get<string>(`vault/${key}`, {
          raw: true,
        });
        if (!valueResult.ok) {
          const error = valueResult.error;
          if (error?.code !== undefined) {
            return kvEntryError(key, "Failed to read shared encrypted value", {
              ...error, code: error.code, service: error.service ?? "kv",
            });
          }
          return vaultError({
            code: "STORAGE_ERROR",
            cause: new Error(error?.message ?? "Failed to read shared encrypted value"),
          });
        }
        const rawEnvelope = unwrapKVData<string>(valueResult.data);
        const envelope = (
          typeof rawEnvelope === "string" ? JSON.parse(rawEnvelope) : rawEnvelope
        ) as InlineEncryptedEnvelope;
        if (isUnsupportedFormat(envelope)) return unsupportedFormat(key);
        const proof = await this.decryptCapabilityProof();
        const plaintextResult = await this.networkEncryption.service.decryptEnvelope(
          envelope,
          proof,
        );
        if (!plaintextResult.ok) {
          return vaultError({
            code: "DECRYPTION_FAILED",
            message: plaintextResult.error.message,
          });
        }

        const metadata: Record<string, string> = envelope.metadata ?? {};
        const contentType =
          metadata[VaultHeaders.CONTENT_TYPE] ?? "application/json";
        const keyId =
          metadata[VaultHeaders.KEY_ID] ??
          envelope.encryptedSymmetricKeyHash.slice(0, 16);
        const value = this.deserializeValue<T>(
          plaintextResult.data,
          contentType,
          options,
        );
        void grantorDID;
        return { ok: true, data: { value, metadata, keyId } };
      } catch (error) {
        const routing = routingFailure(error);
        if (routing) return vaultError(routing);
        return vaultError({
          code: "STORAGE_ERROR",
          cause: toError(error),
        });
      }
    }) as Promise<Result<VaultEntry<T>, VaultError>>;
  }
}
