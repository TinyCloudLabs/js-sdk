/**
 * Scope keys: one key for all the records under a path prefix, unwrapped once
 * and kept in memory, so reading many records takes one key request instead
 * of one per record. Opt-in; nothing in the SDK uses it unless asked.
 *
 * - A scope names the authority (delegation) its key was unwrapped with. Keys
 *   are never shared between two authorities, spaces or prefixes.
 * - Secrets have no scope key: each stays sealed to its own key.
 * - Keys carry an epoch. When access changes, `forget` the scope and seal new
 *   records under the next epoch; a record keeps its epoch in its header.
 */
import {
  openBinaryEnvelope,
  readBinaryEnvelope,
  sealBinaryEnvelope,
  type BinaryCiphertextEnvelope,
} from "./binaryEnvelope";

/** Default time an unwrapped scope key stays in memory: 15 minutes. */
export const DEFAULT_SCOPE_KEY_TTL_MS = 15 * 60 * 1000;
/** Longest time an unwrapped scope key may stay in memory: one hour. */
export const MAX_SCOPE_KEY_TTL_MS = 60 * 60 * 1000;
/** Default number of unwrapped scope keys kept. */
export const DEFAULT_MAX_SCOPE_KEYS = 64;

export type ScopeKeyErrorCode =
  /** The scope or path may not use a scope key. */
  | "SCOPE_NOT_ALLOWED"
  /** Not a binary envelope this version reads. */
  | "INVALID_ENVELOPE"
  /** `unwrapKey` did not return a 32-byte key. */
  | "KEY_INVALID"
  /** The cache was cleared while the key was being unwrapped. */
  | "CACHE_CLEARED"
  /** The record does not open with this scope, path and `aad`. */
  | "DECRYPT_FAILED";

export class ScopeKeyError extends Error {
  readonly code: ScopeKeyErrorCode;

  constructor(code: ScopeKeyErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "ScopeKeyError";
    this.code = code;
  }
}

/** A set of records that share a scope key, reached through one authority. */
export interface EncryptionScope {
  spaceId: string;
  /** Path prefix, ending in `/`. Every record's path starts with it. */
  prefix: string;
  /** The delegation that reaches these records, such as its CID. */
  authority: string;
}

export interface ScopeRecordOptions {
  /** Additional authenticated data. Opening needs the same bytes. */
  aad?: Uint8Array;
}

export interface ScopeKeyCacheConfig {
  /**
   * Unwrap one epoch of a scope's key, for example by decrypting its
   * named-key envelope with the scope's authority.
   */
  unwrapKey: (scope: EncryptionScope, epoch: number) => Promise<Uint8Array>;
  /** Default {@link DEFAULT_SCOPE_KEY_TTL_MS}, at most {@link MAX_SCOPE_KEY_TTL_MS}. */
  ttlMs?: number;
  /** Default {@link DEFAULT_MAX_SCOPE_KEYS}. The least recently used key goes first. */
  maxKeys?: number;
  /** Clock; defaults to `Date.now`. */
  now?: () => number;
}

interface CachedScopeKey {
  scopeId: string;
  /** Settles once `key` is set, or rejects. */
  unwrapped: Promise<void>;
  /** Owned by the cache and zeroed when it leaves it. Absent while unwrapping and after that. */
  key?: Uint8Array;
  expiresAt?: number;
  /** Forgotten on purpose, rather than evicted or expired. */
  cleared?: boolean;
}

/** A new random scope key. */
export function generateScopeKey(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(32));
}

const scopeIdOf = (scope: EncryptionScope): string =>
  JSON.stringify([scope.authority, scope.spaceId, scope.prefix]);

function assertSegments(path: string, what: string): void {
  for (const segment of path.split("/")) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new ScopeKeyError("SCOPE_NOT_ALLOWED", `${what} has an empty or relative segment`);
    }
    if (segment === "secrets") {
      throw new ScopeKeyError("SCOPE_NOT_ALLOWED", "secrets are sealed to their own keys, not a scope key");
    }
  }
}

function assertScope(scope: EncryptionScope): void {
  if (!scope.authority || !scope.spaceId) {
    throw new ScopeKeyError("SCOPE_NOT_ALLOWED", "a scope needs a space and the authority that reaches it");
  }
  // The space's name is its last `:` segment.
  if (/(?:^|:)secrets$/.test(scope.spaceId)) {
    throw new ScopeKeyError("SCOPE_NOT_ALLOWED", "secrets are sealed to their own keys, not a scope key");
  }
  if (!scope.prefix.endsWith("/")) {
    throw new ScopeKeyError("SCOPE_NOT_ALLOWED", "a scope prefix ends in `/`");
  }
  assertSegments(scope.prefix.slice(0, -1), "a scope prefix");
}

function assertRecord(scope: EncryptionScope, path: string): void {
  assertScope(scope);
  if (!path.startsWith(scope.prefix)) {
    throw new ScopeKeyError("SCOPE_NOT_ALLOWED", "the record is outside the scope's prefix");
  }
  assertSegments(path.slice(scope.prefix.length), "a record path");
}

export class ScopeKeyCache {
  private readonly keys = new Map<string, CachedScopeKey>();
  private readonly ttlMs: number;
  private readonly maxKeys: number;
  private readonly now: () => number;

  constructor(private readonly config: ScopeKeyCacheConfig) {
    this.ttlMs = Math.min(config.ttlMs ?? DEFAULT_SCOPE_KEY_TTL_MS, MAX_SCOPE_KEY_TTL_MS);
    this.maxKeys = Math.max(1, config.maxKeys ?? DEFAULT_MAX_SCOPE_KEYS);
    this.now = config.now ?? Date.now;
  }

  /** Seal one record under `epoch` of the scope's key. */
  async seal(
    scope: EncryptionScope,
    epoch: number,
    path: string,
    plaintext: Uint8Array,
    options?: ScopeRecordOptions,
  ): Promise<Uint8Array> {
    assertRecord(scope, path);
    const { spaceId, prefix } = scope;
    const key = await this.key(scope, epoch);
    try {
      return await sealBinaryEnvelope({ key, epoch, spaceId, prefix }, { ...options, path }, plaintext);
    } finally {
      key.fill(0);
    }
  }

  /** Open one record, under whichever epoch sealed it. */
  async open(
    scope: EncryptionScope,
    path: string,
    bytes: Uint8Array,
    options?: ScopeRecordOptions,
  ): Promise<Uint8Array> {
    assertRecord(scope, path);
    const { spaceId, prefix } = scope;
    let envelope: BinaryCiphertextEnvelope;
    try {
      envelope = readBinaryEnvelope(bytes);
    } catch (error) {
      throw new ScopeKeyError("INVALID_ENVELOPE", "not a supported binary envelope", error);
    }
    const { epoch } = envelope;
    const key = await this.key(scope, epoch);
    try {
      return await openBinaryEnvelope({ key, epoch, spaceId, prefix }, { ...options, path }, bytes);
    } catch (error) {
      throw new ScopeKeyError("DECRYPT_FAILED", "the record could not be opened", error);
    } finally {
      key.fill(0);
    }
  }

  /** Forget every epoch of a scope's key, for example when its delegation is revoked. */
  forget(scope: EncryptionScope): void {
    const scopeId = scopeIdOf(scope);
    for (const [id, entry] of this.keys) if (entry.scopeId === scopeId) this.drop(id, true);
  }

  /** Forget every key (on sign-out or lock). */
  clear(): void {
    for (const id of [...this.keys.keys()]) this.drop(id, true);
  }

  private drop(id: string, cleared = false): void {
    const entry = this.keys.get(id);
    if (entry === undefined) return;
    this.keys.delete(id);
    entry.key?.fill(0);
    entry.key = undefined;
    entry.cleared = cleared;
  }

  private unwrap(scope: EncryptionScope, scopeId: string, epoch: number, id: string): CachedScopeKey {
    const load = async (): Promise<void> => {
      const key = await this.config.unwrapKey({ ...scope }, epoch);
      if (key.length !== 32) throw new ScopeKeyError("KEY_INVALID", "a scope key is 32 bytes");
      if (entry.cleared) return;
      entry.key = Uint8Array.from(key);
      entry.expiresAt = this.now() + this.ttlMs;
    };
    const entry: CachedScopeKey = { scopeId, unwrapped: Promise.resolve() };
    entry.unwrapped = load().catch((error) => {
      if (this.keys.get(id) === entry) this.keys.delete(id);
      throw error;
    });
    return entry;
  }

  /** A copy of the scope's key, which the caller zeroes. */
  private async key(scope: EncryptionScope, epoch: number): Promise<Uint8Array> {
    const scopeId = scopeIdOf(scope);
    const id = `${epoch} ${scopeId}`;
    let entry = this.keys.get(id);
    if (entry?.expiresAt !== undefined && entry.expiresAt <= this.now()) {
      this.drop(id);
      entry = undefined;
    }
    entry ??= this.unwrap(scope, scopeId, epoch, id);
    // Re-inserted, so Map order is least to most recently used.
    this.keys.delete(id);
    this.keys.set(id, entry);
    for (const [oldId, old] of this.keys) {
      if (this.keys.size <= this.maxKeys) break;
      // A key still being unwrapped has callers waiting for it.
      if (old.key !== undefined && oldId !== id) this.drop(oldId);
    }
    await entry.unwrapped;
    if (entry.cleared) throw new ScopeKeyError("CACHE_CLEARED", "the scope key is no longer available");
    // Evicted between unwrapping and here: unwrap it again.
    return entry.key === undefined ? this.key(scope, epoch) : Uint8Array.from(entry.key);
  }
}
