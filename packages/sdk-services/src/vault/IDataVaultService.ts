/**
 * IDataVaultService - Interface for the Data Vault (encrypted KV) service.
 *
 * Platform-agnostic interface for encrypted key-value storage sealed to the
 * account's encryption network.
 */

import type { IService, Result } from "../types";
import type {
  VaultEntry,
  VaultError,
  VaultPutOptions,
  VaultGetOptions,
  VaultListOptions,
  VaultListPage,
  VaultNetworkReadResult,
  VaultResealResult,
} from "./types";

/**
 * Data Vault service interface.
 *
 * Provides encrypted key-value storage with:
 * - Client-side encryption (data is encrypted before leaving the device)
 * - Envelopes sealed to the encryption network, opened by the node with the
 *   session's delegation proof (no wallet signature or unlock step)
 * - Result type pattern (no throwing)
 * - Sharing through KV and `tinycloud.encryption/decrypt` delegations
 *
 * @example
 * ```typescript
 * // Store encrypted data
 * const result = await vault.put('medical/records', { bloodType: 'O+' });
 *
 * // Retrieve and decrypt
 * const entry = await vault.get<{ bloodType: string }>('medical/records');
 * if (entry.ok) {
 *   console.log(entry.data.value.bloodType); // 'O+'
 * }
 * ```
 */
export interface IDataVaultService extends IService {
  // =========================================================================
  // Core Operations
  // =========================================================================

  /**
   * Encrypt and store a value at the given key.
   *
   * @param key - The key to store under
   * @param value - The value to encrypt and store
   * @param options - Optional put configuration
   */
  put(
    key: string,
    value: unknown,
    options?: VaultPutOptions
  ): Promise<Result<void, VaultError>>;

  /**
   * Retrieve and decrypt a value by key.
   *
   * @param key - The key to retrieve
   * @param options - Optional get configuration
   * @returns Result with the decrypted entry
   */
  get<T = unknown>(
    key: string,
    options?: VaultGetOptions<T>
  ): Promise<Result<VaultEntry<T>, VaultError>>;

  /** Read with safe failure phases; typed routing failures reject instead of losing their code. */
  readNetworkEncrypted<T = unknown>(
    key: string,
    options?: VaultGetOptions<T>,
  ): Promise<VaultNetworkReadResult<T>>;

  /**
   * Move one record onto its own key, verifying before it writes: read it from
   * the network with its ETag, seal it to `keyPath` (creating the key), open
   * the new copy and compare bytes, then write only if the record is
   * unchanged (`ifMatch`). A failure at any step keeps the old copy. Throws
   * unless `key` is a secret's record and `keyPath` is exactly its own key.
   * Optional so vaults implemented outside the SDK still type-check.
   */
  resealToKey?(key: string, keyPath: string, options?: { dryRun?: boolean }): Promise<VaultResealResult>;

  /**
   * Delete an encrypted key.
   *
   * @param key - The key to delete
   */
  delete(key: string): Promise<Result<void, VaultError>>;

  /**
   * List vault keys with optional prefix filtering.
   *
   * @param options - Optional list configuration
   * @returns Result with array of key names
   */
  list(options?: VaultListOptions): Promise<Result<string[], VaultError>>;

  /** List one bounded, cursor-aware page of vault keys. */
  listPage(options?: VaultListOptions): Promise<Result<VaultListPage, VaultError>>;

  /**
   * Get envelope metadata for a key without decrypting the value.
   *
   * @param key - The key to inspect
   * @returns Result with metadata headers
   */
  head(key: string): Promise<Result<Record<string, string>, VaultError>>;

  // =========================================================================
  // Batch Operations
  // =========================================================================

  /**
   * Encrypt and store multiple entries.
   *
   * @param entries - Array of key/value pairs with optional per-entry options
   * @returns Array of results, one per entry
   */
  putMany(
    entries: Array<{ key: string; value: unknown; options?: VaultPutOptions }>
  ): Promise<Result<void, VaultError>[]>;

  /**
   * Retrieve and decrypt multiple keys.
   *
   * @param keys - Array of keys to retrieve
   * @param options - Optional get configuration applied to all entries
   * @returns Array of results, one per key
   */
  getMany<T = unknown>(
    keys: string[],
    options?: VaultGetOptions<T>
  ): Promise<Result<VaultEntry<T>, VaultError>[]>;

  // =========================================================================
  // Sharing
  // =========================================================================

  /**
   * Retrieve and decrypt a value shared by another user.
   *
   * @param grantorDID - The DID of the user who shared the data
   * @param key - The key that was shared
   * @param options - Optional get configuration
   * @returns Result with the decrypted entry
   */
  getShared<T = unknown>(
    grantorDID: string,
    key: string,
    options?: VaultGetOptions<T>
  ): Promise<Result<VaultEntry<T>, VaultError>>;
}
