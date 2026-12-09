import { assertRequestedRestoreAccount, SessionAccountMismatchError } from "../modules/restoreAccount";
import {
  ISessionStorage,
  PersistedSessionData,
  validatePersistedSessionData,
  registerOwnedSessionStorage,
} from "@tinycloud/sdk-core";
import type { PortableDelegation } from "@tinycloud/node-sdk/core";

const STORAGE_PREFIX = "tinycloud:session:";
const ACTIVE_ADDRESS_SUFFIX = "active-address";
const GRANTS_SEGMENT = "runtime-grants:";
const FENCE_SEGMENT = "signed-out:";
const OPENKEY_SEGMENT = "openkey:";

/** A stored entry as a PortableDelegation, or undefined when it lacks the fields a restore needs. */
function toRuntimeGrant(entry: unknown): PortableDelegation | undefined {
  if (entry === null || typeof entry !== "object") return undefined;
  const record = entry as Record<string, unknown>;
  const header = record.delegationHeader as { Authorization?: unknown } | null | undefined;
  const expiry = typeof record.expiry === "string" ? new Date(record.expiry) : undefined;
  if (
    typeof record.cid !== "string" ||
    typeof record.delegateDID !== "string" ||
    typeof header?.Authorization !== "string" ||
    expiry === undefined ||
    !Number.isFinite(expiry.getTime())
  ) {
    return undefined;
  }
  return { ...record, expiry } as unknown as PortableDelegation;
}

export type BrowserSessionLoadStatus =
  | "loaded"
  | "renewal-candidate"
  | "missing"
  | "expired"
  | "corrupt"
  | "storage-unavailable";

export type BrowserSessionLoadResult =
  | { status: "loaded" | "renewal-candidate"; data: PersistedSessionData }
  | { status: Exclude<BrowserSessionLoadStatus, "loaded" | "renewal-candidate">; data: null };

export interface BrowserSessionStorageOptions {
  /** Storage backend. Defaults to globalThis.localStorage when available. */
  storage?: Storage;
  /** Prefix used to isolate sessions by app/origin/environment. */
  keyPrefix?: string;
}

export class BrowserSessionStorage implements ISessionStorage {
  private readonly storage?: Storage;
  private readonly keyPrefix: string;

  constructor(options: BrowserSessionStorageOptions = {}) {
    this.storage = options.storage ?? this.defaultStorage();
    this.keyPrefix = options.keyPrefix ?? STORAGE_PREFIX;
    if (new.target === BrowserSessionStorage) {
      registerOwnedSessionStorage(this, (address, signature) => this.invalidateSession(address, signature));
    }
  }

  private defaultStorage(): Storage | undefined {
    return typeof globalThis.localStorage !== "undefined"
      ? globalThis.localStorage
      : undefined;
  }

  private key(address: string): string {
    return this.keyPrefix + address.toLowerCase();
  }

  private activeAddressKey(): string {
    return this.keyPrefix + ACTIVE_ADDRESS_SUFFIX;
  }

  private fenceKey(address: string): string {
    return `${this.keyPrefix}${FENCE_SEGMENT}${address.toLowerCase()}`;
  }

  private openKeyKey(address: string): string {
    return `${this.keyPrefix}${OPENKEY_SEGMENT}${address.toLowerCase()}`;
  }

  private retirementKey(address: string, signature: string): string {
    return `${this.keyPrefix}retired:${address.toLowerCase()}:${encodeURIComponent(signature)}`;
  }

  private isRetired(address: string, signature: string): boolean {
    return this.storage !== undefined &&
      this.storage.getItem(this.retirementKey(address, signature)) !== null;
  }

  private invalidateSession(address: string, signature: string): void {
    if (!this.storage) throw new Error("Session storage is unavailable.");
    let failure: unknown;
    try {
      this.storage.setItem(this.retirementKey(address, signature), "1");
      if (this.storage.getItem(this.retirementKey(address, signature)) !== "1") {
        throw new Error("Session storage did not confirm sign-out.");
      }
    } catch (error) {
      failure = error;
    }
    try {
      const raw = this.storage.getItem(this.key(address));
      if (raw !== null && (JSON.parse(raw) as PersistedSessionData).signature === signature) {
        this.storage.removeItem(this.key(address));
        const remaining = this.storage.getItem(this.key(address));
        if (remaining !== null && (JSON.parse(remaining) as PersistedSessionData).signature === signature) {
          throw new Error("Session storage did not confirm removal.");
        }
        if (remaining === null) {
          this.storage.removeItem(this.grantsKey(address));
          this.clearActiveAddress(address);
          if (this.storage.getItem(this.grantsKey(address)) !== null ||
              this.storage.getItem(this.openKeyKey(address)) !== null ||
              this.storage.getItem(this.activeAddressKey()) === address.toLowerCase()) {
            throw new Error("Session storage did not confirm removal.");
          }
        }
      }
    } catch (error) {
      failure ??= error;
    }
    if (failure !== undefined) throw failure;
  }

  /**
   * Fences the session with `signature` stored for `address`, for when removing its record fails: a restore
   * checks {@link isSignedOut} and refuses it. A successful `clear` lifts the fence, and so does saving a
   * different session.
   */
  markSignedOut(address: string, signature: string): void {
    this.storage?.setItem(this.fenceKey(address), signature);
  }

  isSignedOut(address: string, signature: string): boolean {
    return this.isRetired(address, signature) ||
      this.storage?.getItem(this.fenceKey(address)) === signature;
  }

  /** Marks the persisted session with `signature` for `address` as established through OpenKey. */
  markOpenKeySession(address: string, signature: string): void {
    try {
      this.storage?.setItem(this.openKeyKey(address), signature);
    } catch { /* Marker storage failures do not affect the session. */ }
  }

  /** Whether the persisted session with `signature` for `address` was established through OpenKey. */
  isOpenKeySession(address: string, signature: string): boolean {
    try {
      return this.storage?.getItem(this.openKeyKey(address)) === signature;
    } catch {
      return false;
    }
  }

  private clearActiveAddress(address: string): void {
    this.storage?.removeItem(this.openKeyKey(address));
    if (this.storage?.getItem(this.activeAddressKey()) === address.toLowerCase()) {
      this.storage.removeItem(this.activeAddressKey());
    }
  }

  private assertPersistable(data: PersistedSessionData): void {
    const result = validatePersistedSessionData(data);
    if (!result.ok) {
      throw new Error("Invalid session data.");
    }
    if (!result.data.tinycloudSession?.spaceId) {
      throw new Error("Session data is missing TinyCloud delegation data.");
    }
    try {
      const jwk = JSON.parse(result.data.sessionKey);
      if (jwk === null || typeof jwk !== "object") {
        throw new Error("not an object");
      }
    } catch {
      throw new Error("Session data has an invalid session key.");
    }
    if (new Date(result.data.expiresAt).getTime() <= Date.now()) {
      throw new Error("Session data is expired.");
    }
  }

  save(address: string, data: PersistedSessionData): Promise<void> {
    if (!this.storage) return Promise.resolve();
    this.assertPersistable(data);
    if (this.isRetired(address, data.signature)) throw new Error("Session was cancelled by sign-out.");
    const normalizedAddress = address.toLowerCase();
    this.storage.setItem(this.key(normalizedAddress), JSON.stringify(data));
    // A new session record has a new key; grants made to the previous key do not carry over.
    this.storage.removeItem(this.grantsKey(normalizedAddress));
    if (this.storage.getItem(this.openKeyKey(normalizedAddress)) !== data.signature) {
      this.storage.removeItem(this.openKeyKey(normalizedAddress));
    }
    if (!this.isSignedOut(normalizedAddress, data.signature)) this.storage.removeItem(this.fenceKey(normalizedAddress));
    this.storage.setItem(this.activeAddressKey(), normalizedAddress);
    return Promise.resolve();
  }

  /** Most recently saved, still-valid session address for provider-free reloads. */
  activeAddress(): string | undefined {
    if (!this.storage) return undefined;
    const address = this.storage.getItem(this.activeAddressKey());
    if (address === null || !this.exists(address)) {
      this.storage.removeItem(this.activeAddressKey());
      return undefined;
    }
    return address;
  }

  /**
   * Returns the saved address for a renewal restore without discarding an expired candidate.
   * The session and renewal authority still require full verification before restore.
   */
  activeAddressForRenewal(): string | undefined {
    const address = this.storage?.getItem(this.activeAddressKey());
    return address || undefined;
  }

  load(address: string): Promise<PersistedSessionData | null> {
    return this.loadWithStatus(address).then((result) =>
      result.status === "loaded" ? result.data : null,
    );
  }

  private validateForNetworkRestore(parsed: unknown) {
    const result = validatePersistedSessionData(parsed);
    if (result.ok || parsed === null || typeof parsed !== "object" ||
      Array.isArray(parsed) || !Object.prototype.hasOwnProperty.call(parsed, "replicaStamp")) {
      return result;
    }
    // An invalid replica stamp cannot authorize local reads, but must not erase
    // an otherwise valid network session. Leave the stored bytes untouched.
    const { replicaStamp: _stamp, ...networkData } = parsed as Record<string, unknown>;
    return validatePersistedSessionData(networkData);
  }

  loadWithStatus(address: string): Promise<BrowserSessionLoadResult> {
    return this.loadForRestore(address, false);
  }

  loadRenewalCandidate(address: string): Promise<BrowserSessionLoadResult> {
    return this.loadForRestore(address, true);
  }

  private async loadForRestore(
    address: string,
    preserveExpiredCandidate: boolean,
  ): Promise<BrowserSessionLoadResult> {
    if (!this.storage) return { status: "storage-unavailable", data: null };

    const key = this.key(address);
    const raw = this.storage.getItem(key);
    if (!raw) return { status: "missing", data: null };

    try {
      const parsed = JSON.parse(raw);
      const result = this.validateForNetworkRestore(parsed);
      if (!result.ok) {
        this.storage.removeItem(key);
        this.clearActiveAddress(address);
        return { status: "corrupt", data: null };
      }
      await assertRequestedRestoreAccount(address, result.data);
      if (this.isRetired(address, result.data.signature)) return { status: "missing", data: null };

      if (!result.data.tinycloudSession?.spaceId) {
        this.storage.removeItem(key);
        this.clearActiveAddress(address);
        return { status: "corrupt", data: null };
      }

      try {
        const jwk = JSON.parse(result.data.sessionKey);
        if (jwk === null || typeof jwk !== "object") {
          throw new Error("not an object");
        }
      } catch {
        this.storage.removeItem(key);
        this.clearActiveAddress(address);
        return { status: "corrupt", data: null };
      }

      const expiresAt = new Date(result.data.expiresAt);
      if (preserveExpiredCandidate && Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() <= Date.now()) {
        return { status: "renewal-candidate", data: result.data };
      }
      if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
        this.storage.removeItem(key);
        this.clearActiveAddress(address);
        return { status: "expired", data: null };
      }

      return { status: "loaded", data: result.data };
    } catch (error) {
      this.storage.removeItem(key);
      this.clearActiveAddress(address);
      if (error instanceof SessionAccountMismatchError) throw error;
      return { status: "corrupt", data: null };
    }
  }

  clear(address: string): Promise<void> {
    this.storage?.removeItem(this.key(address));
    this.storage?.removeItem(this.grantsKey(address));
    this.clearActiveAddress(address);
    this.storage?.removeItem(this.fenceKey(address));
    return Promise.resolve();
  }

  private grantsKey(address: string): string {
    return `${this.keyPrefix}${GRANTS_SEGMENT}${address.toLowerCase()}`;
  }

  /**
   * Stores `grants` (runtime delegations to the stored session's key) beside the session record, in the same storage.
   * They are bearer proofs for that key, so they live and die with the session record: `save` of a new session,
   * `clear` and sign-out remove them, and `loadRuntimeGrants` returns none once the session is missing or expired.
   * An empty list removes the entry. A storage that refuses the write (quota, blocked) leaves the grants unsaved:
   * the grant then lasts until the page reloads. Never rejects.
   */
  saveRuntimeGrants(address: string, grants: readonly PortableDelegation[]): Promise<void> {
    try {
      this.writeRuntimeGrants(address, grants);
    } catch {
      // Grants that cannot be stored are lost on reload; the session is unaffected.
    }
    return Promise.resolve();
  }

  private writeRuntimeGrants(address: string, grants: readonly PortableDelegation[]): void {
    if (!this.storage) return;
    if (grants.length === 0) {
      this.storage.removeItem(this.grantsKey(address));
      return;
    }
    const stored = grants.map((grant) => ({ ...grant, expiry: grant.expiry.toISOString() }));
    this.storage.setItem(this.grantsKey(address), JSON.stringify(stored));
  }

  /**
   * The unexpired, well-formed grants saved for `address` while its session record is valid. Expired or malformed ones
   * are removed. Never rejects: an unreadable storage answers none.
   */
  loadRuntimeGrants(address: string): Promise<PortableDelegation[]> {
    try {
      return Promise.resolve(this.readRuntimeGrants(address));
    } catch {
      return Promise.resolve([]);
    }
  }

  private readRuntimeGrants(address: string): PortableDelegation[] {
    if (!this.storage) return [];
    const key = this.grantsKey(address);
    const raw = this.storage.getItem(key);
    if (raw === null) return [];
    if (!this.exists(address)) {
      this.storage.removeItem(key);
      return [];
    }
    const kept: PortableDelegation[] = [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    const entries = Array.isArray(parsed) ? parsed : [];
    for (const entry of entries) {
      const grant = toRuntimeGrant(entry);
      if (grant !== undefined && grant.expiry.getTime() > Date.now()) kept.push(grant);
    }
    if (kept.length !== entries.length || !Array.isArray(parsed)) {
      void this.saveRuntimeGrants(address, kept);
    }
    return kept;
  }

  exists(address: string): boolean {
    if (!this.storage) return false;
    const raw = this.storage.getItem(this.key(address));
    if (!raw) return false;

    try {
      const parsed = JSON.parse(raw);
      const result = this.validateForNetworkRestore(parsed);
      if (!result.ok) return false;
      if (this.isRetired(address, result.data.signature)) return false;
      return new Date(result.data.expiresAt).getTime() > Date.now();
    } catch {
      return false;
    }
  }

  isAvailable(): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem('__tc_test', '1');
      this.storage.removeItem('__tc_test');
      return true;
    } catch {
      return false;
    }
  }
}
