import { CREDENTIALS_ORG_KEYS } from "./credentials-org-keys";
import { decodeBase64Url } from "./digest";
import { CredentialError } from "./errors";
import type { IssuerVerificationKey } from "./types";
import { isStrictEd25519Point } from "../held-credentials/crypto";
import { isCanonicalIssuerDid, isWellFormedKid, parseTime } from "../held-credentials/issuer-set";

const KEY_FIELDS = "alg,jwk,kid,validFrom,validUntil";
const RETIRED_KEY_FIELDS = "alg,jwk,kid,retiredAt,validFrom,validUntil";
const fields = (value: unknown): string => typeof value === "object" && value !== null ? Object.keys(value).sort().join() : "";
const invalid = () => new CredentialError("VERIFICATION_FAILED", "Issuer metadata key is invalid");

/** Checks one key entry and returns its window `[from, until)` in epoch milliseconds. */
function keyWindow(key: IssuerVerificationKey): { readonly from: number; readonly until: number } {
  try {
    const names = fields(key);
    if ((names !== KEY_FIELDS && names !== RETIRED_KEY_FIELDS) || fields(key.jwk) !== "crv,kty,x") throw invalid();
    const issuerDid = typeof key.kid === "string" ? key.kid.split("#", 1)[0]! : "";
    if (!isCanonicalIssuerDid(issuerDid) || !isWellFormedKid(key.kid, issuerDid)) throw invalid();
    if (key.alg !== "EdDSA" || key.jwk.kty !== "OKP" || key.jwk.crv !== "Ed25519" || !isStrictEd25519Point(decodeBase64Url(key.jwk.x))) throw invalid();
    const from = parseTime(key.validFrom, "validFrom"), until = parseTime(key.validUntil, "validUntil");
    if (from >= until) throw invalid();
    if (key.retiredAt !== undefined) {
      const retiredAt = parseTime(key.retiredAt, "retiredAt");
      if (retiredAt < from || retiredAt > until) throw invalid();
    }
    return { from, until };
  } catch {
    throw invalid();
  }
}

/**
 * The key that counts under `kid` at `now`, or undefined when none does. This is the one place that decides it.
 *
 * Pass the verifier's own clock. Never pass a date from the credential (`iat`, `nbf`, `issuedAt`): whoever signs a credential
 * chooses those. Replaying a past event that is recorded elsewhere, at the time of that event, is the one exception.
 *
 * An issuer may replace its key and keep the name: each entry then has its own window, from `validFrom` up to but not including
 * `validUntil`. The whole list is refused when an entry is malformed or when two windows of one name overlap, so at most one key
 * counts at any instant. A key with `retiredAt` never counts, whatever the date; to end a key at a set time, use `validUntil`.
 */
export function issuerKeyAt(keys: readonly IssuerVerificationKey[], kid: string, now: Date): IssuerVerificationKey | undefined {
  const instant = now instanceof Date ? now.getTime() : Number.NaN;
  if (!Number.isFinite(instant)) throw new CredentialError("VERIFICATION_FAILED", "The verification time is invalid");
  if (!Array.isArray(keys) || keys.length === 0) throw invalid();
  const windows = keys.map((key: IssuerVerificationKey) => ({ key, ...keyWindow(key) }));
  windows.forEach((a, index) => {
    if (windows.slice(index + 1).some((b) => a.key.kid === b.key.kid && a.from < b.until && b.from < a.until)) throw invalid();
  });
  return windows.find(({ key, from, until }) => key.kid === kid && key.retiredAt === undefined && instant >= from && instant < until)?.key;
}

/**
 * The credentials.org key that counts at `now`, or undefined when none does. Everything here that checks a credentials.org
 * credential uses `CREDENTIALS_ORG_KEYS`, so ask this function instead of pinning a key a second time.
 *
 * `now` is the verifier's own clock. Never pass a date from the credential: see `issuerKeyAt`. A check of a past event takes
 * the list instead.
 */
export function credentialsOrgKeyAt(now: Date = new Date()): IssuerVerificationKey | undefined {
  return issuerKeyAt(CREDENTIALS_ORG_KEYS, CREDENTIALS_ORG_KEYS[0]!.kid, now);
}
