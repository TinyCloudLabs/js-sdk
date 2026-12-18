import { parseEd25519DidKey } from "./did";
import { refuse } from "./errors";
import { isValidSessionAccount } from "./nonce-store";

export type KeyPinOutcome =
  | { readonly status: "pinned" }
  | { readonly status: "matched" }
  | { readonly status: "conflict"; readonly reason: "account-pinned-other-key" | "key-pinned-other-account" };

/**
 * Atomic 1:1 durable `accountId`-to-`did:key` binding store for per-app key presentations.
 *
 * Pinning is keyed on the verifier's durable `accountId` (distinct from the ephemeral `sessionId`
 * that binds single-use presentation challenge nonces):
 * - `pinOrVerify` is fail-closed and never overwrites an existing conflicting pin.
 * - `repin` is invoked only during an explicit authenticated key-rotation or recovery flow for
 *   `accountId`: it refuses (`key-pinned-other-account`) if `newHolderDid` is already bound to
 *   another account, returns `matched` if `accountId` is already bound to `newHolderDid`, and
 *   otherwise atomically clears `accountId`'s prior key mapping and binds `accountId <-> newHolderDid`.
 * - `unpin` atomically removes both the account-to-key and reverse key-to-account entries for
 *   `(audience, accountId)`.
 */
export interface AccountKeyPinStore {
  pinOrVerify(audience: string, accountId: string, holderDid: string): Promise<KeyPinOutcome>;
  repin?(audience: string, accountId: string, newHolderDid: string): Promise<KeyPinOutcome>;
  unpin?(audience: string, accountId: string): Promise<boolean>;
}

function validatePinInputs(audience: string, accountId: string): void {
  if (typeof audience !== "string" || audience.length === 0 || audience.includes("\n")) {
    refuse("bad-config", "audience must be a non-empty string without newlines");
  }
  if (!isValidSessionAccount(accountId)) {
    refuse("bad-config", "accountId must be a non-empty printable ASCII identifier");
  }
}

/**
 * In-memory bidirectional pin store for tests and single-process verifiers.
 * Deployments back `pinOrVerify`, `repin`, and `unpin` with unique-constrained transactions
 * in durable storage.
 */
export class InMemoryAccountKeyPinStore implements AccountKeyPinStore {
  private readonly byAccount = new Map<string, string>();
  private readonly byKey = new Map<string, string>();

  async pinOrVerify(audience: string, accountId: string, holderDid: string): Promise<KeyPinOutcome> {
    validatePinInputs(audience, accountId);
    const parsedKey = parseEd25519DidKey(holderDid);
    if (!parsedKey) {
      refuse("bad-subject", "holderDid must be a canonical Ed25519 did:key");
    }
    const accountKey = `${audience}\n${accountId}`;
    const didKey = `${audience}\n${parsedKey.did}`;
    const existingDid = this.byAccount.get(accountKey);
    const existingAccount = this.byKey.get(didKey);

    if (existingDid !== undefined && existingDid !== parsedKey.did) {
      return { status: "conflict", reason: "account-pinned-other-key" };
    }
    if (existingAccount !== undefined && existingAccount !== accountId) {
      return { status: "conflict", reason: "key-pinned-other-account" };
    }
    if (existingDid === parsedKey.did && existingAccount === accountId) {
      return { status: "matched" };
    }
    this.byAccount.set(accountKey, parsedKey.did);
    this.byKey.set(didKey, accountId);
    return { status: "pinned" };
  }

  /**
   * Atomically rotates `accountId`'s pinned `did:key` to `newHolderDid` after an explicit
   * authenticated key-rotation or recovery flow. Refuses if `newHolderDid` is already bound
   * to another account.
   */
  async repin(audience: string, accountId: string, newHolderDid: string): Promise<KeyPinOutcome> {
    validatePinInputs(audience, accountId);
    const parsedKey = parseEd25519DidKey(newHolderDid);
    if (!parsedKey) {
      refuse("bad-subject", "newHolderDid must be a canonical Ed25519 did:key");
    }
    const accountKey = `${audience}\n${accountId}`;
    const newDidKey = `${audience}\n${parsedKey.did}`;
    const existingAccountForNewKey = this.byKey.get(newDidKey);
    if (existingAccountForNewKey !== undefined && existingAccountForNewKey !== accountId) {
      return { status: "conflict", reason: "key-pinned-other-account" };
    }
    const previousDid = this.byAccount.get(accountKey);
    if (previousDid === parsedKey.did && existingAccountForNewKey === accountId) {
      return { status: "matched" };
    }
    if (previousDid !== undefined) {
      this.byKey.delete(`${audience}\n${previousDid}`);
    }
    this.byAccount.set(accountKey, parsedKey.did);
    this.byKey.set(newDidKey, accountId);
    return { status: "pinned" };
  }

  /** Atomically removes the bidirectional pin for `(audience, accountId)`. */
  async unpin(audience: string, accountId: string): Promise<boolean> {
    validatePinInputs(audience, accountId);
    const accountKey = `${audience}\n${accountId}`;
    const existingDid = this.byAccount.get(accountKey);
    if (existingDid === undefined) {
      return false;
    }
    this.byAccount.delete(accountKey);
    this.byKey.delete(`${audience}\n${existingDid}`);
    return true;
  }

  getPinnedKey(audience: string, accountId: string): string | undefined {
    return this.byAccount.get(`${audience}\n${accountId}`);
  }

  getPinnedAccount(audience: string, holderDid: string): string | undefined {
    return this.byKey.get(`${audience}\n${holderDid}`);
  }
}
