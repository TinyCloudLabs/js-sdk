import { parseEd25519DidKey } from "./did";
import { refuse } from "./errors";
import { isValidSessionAccount } from "./nonce-store";

export type KeyPinOutcome =
  | { readonly status: "pinned" }
  | { readonly status: "matched" }
  | { readonly status: "conflict"; readonly reason: "account-pinned-other-key" | "key-pinned-other-account" };

/**
 * Atomic 1:1 account-to-`did:key` binding store for per-app key presentations.
 * Enforces that each authenticated login session pins to a single `did:key` on first use
 * and each `did:key` remains bound to that single account at that verifier audience.
 */
export interface AccountKeyPinStore {
  pinOrVerify(audience: string, sessionAccount: string, holderDid: string): Promise<KeyPinOutcome>;
}

/**
 * In-memory bidirectional pin store for tests and single-process verifiers.
 * Deployments back `pinOrVerify` with a unique-constrained transaction in durable storage.
 */
export class InMemoryAccountKeyPinStore implements AccountKeyPinStore {
  private readonly byAccount = new Map<string, string>();
  private readonly byKey = new Map<string, string>();

  async pinOrVerify(audience: string, sessionAccount: string, holderDid: string): Promise<KeyPinOutcome> {
    if (typeof audience !== "string" || audience.length === 0 || audience.includes("\n")) {
      refuse("bad-config", "audience must be a non-empty string without newlines");
    }
    if (!isValidSessionAccount(sessionAccount)) {
      refuse("bad-config", "sessionAccount must be a non-empty printable ASCII identifier");
    }
    const parsedKey = parseEd25519DidKey(holderDid);
    if (!parsedKey) {
      refuse("bad-subject", "holderDid must be a canonical Ed25519 did:key");
    }
    const accountKey = `${audience}\n${sessionAccount}`;
    const didKey = `${audience}\n${parsedKey.did}`;
    const existingDid = this.byAccount.get(accountKey);
    const existingAccount = this.byKey.get(didKey);

    if (existingDid !== undefined && existingDid !== parsedKey.did) {
      return { status: "conflict", reason: "account-pinned-other-key" };
    }
    if (existingAccount !== undefined && existingAccount !== sessionAccount) {
      return { status: "conflict", reason: "key-pinned-other-account" };
    }
    if (existingDid === parsedKey.did && existingAccount === sessionAccount) {
      return { status: "matched" };
    }
    this.byAccount.set(accountKey, parsedKey.did);
    this.byKey.set(didKey, sessionAccount);
    return { status: "pinned" };
  }

  getPinnedKey(audience: string, sessionAccount: string): string | undefined {
    return this.byAccount.get(`${audience}\n${sessionAccount}`);
  }

  getPinnedAccount(audience: string, holderDid: string): string | undefined {
    return this.byKey.get(`${audience}\n${holderDid}`);
  }
}
