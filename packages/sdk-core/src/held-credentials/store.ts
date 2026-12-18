import type { IKVService } from "@tinycloud/sdk-services";
import { CredentialError, canonicalDigest } from "./store-core";
import { verifyHeldEmailCredential, type HeldEmailCredentialOptions, type VerifiedHeldEmailCredential } from "./credential";
import { parsePkhDid, pkhPrincipalsEqual, toChecksumAddress } from "./did";
import { isObject } from "./encoding";
import { HeldCredentialError, refuse } from "./errors";
import { IssuerSet } from "./issuer-set";

/**
 * Held-credential store: an account's verified email credentials, one record per key under `v1/held/<addrLower>/<recordId>`
 * in a KV space. Every function takes the KV service (or the records already read) as an argument; nothing here holds a
 * session, a clock or a network client of its own.
 */

/** A held record whose verified expiry is within this many milliseconds is not offered; the caller re-acquires. */
export const HELD_REUSE_MARGIN_MS = 600_000;

/**
 * Most record keys `readValidHeldRecords` reads, and `selectValidHeldRecords` considers, for one account. Later keys are not
 * read. With `HELD_READ_MAX_TOTAL_BYTES` it keeps one read inside a 64 KiB response body.
 */
export const HELD_READ_MAX_RECORDS = 16;

/**
 * Largest stored record, in UTF-8 bytes of its JSON, that `selectValidHeldRecords` considers. A larger record is skipped.
 * The verifier's own SD-JWT limits keep every record `storeHeldCredential` writes well below it.
 */
export const HELD_RECORD_MAX_BYTES = 16_384;

/**
 * Most record bytes (UTF-8 JSON, summed over the records within `HELD_RECORD_MAX_BYTES`) that `selectValidHeldRecords`
 * considers for one account. 48 KiB: the records fit in a 64 KiB response body with room for the key listing.
 */
export const HELD_READ_MAX_TOTAL_BYTES = 49_152;

/** True when `expiresAt` is more than `HELD_REUSE_MARGIN_MS` after `now`. Store, find, list and read share this one boundary. */
function clearsReuseMargin(expiresAt: Date, now: Date): boolean {
  return expiresAt.getTime() - now.getTime() > HELD_REUSE_MARGIN_MS;
}

/** Upper bound on KV list pages under one owner prefix. Beyond it the listing is refused, not partially read. */
const HELD_LIST_MAX_PAGES = 50;

/** Held owners are Ethereum mainnet accounts. Other chains are refused in every held path. */
const HELD_OWNER_CHAIN_ID = "1";

/** Namespace of every held key. */
const HELD_KEY_ROOT = "v1/held/";

/** A recordId is a canonicalDigest: 43 base64url characters. Anything else never reaches a key. */
const RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** The KV service's error code for a missing key (`ErrorCodes.KV_NOT_FOUND` in sdk-services). */
const KV_NOT_FOUND = "KV_NOT_FOUND";

// The node answers 401 both for a missing capability and for a stale session, and the SDK cannot tell them apart, so the text names both.
const READ_DENIED = "This app can't read held credentials: the session may lack kv get and list on v1/held/ (skipPrefix), or may need to sign in again.";
const DELETE_DENIED = "This app can't delete held credentials: the session may lack kv del on v1/held/ (skipPrefix), or may need to sign in again.";
const LIST_FAILED = "Held credentials could not be listed";

/**
 * Fixed, non-secret marker (`details.state`) on a `VERIFIED_NOT_SAVED` error whose write or read-back was refused by a typed kv 401 or 403: the
 * credential was issued and verified but the app session may not store it. The error keeps its code; nothing from the kv error (message, address,
 * space, token) is attached.
 */
export const HELD_STORE_PERMISSION_DENIED_STATE = "permission_denied";

/**
 * True when a failed kv result says the app session may not make the call: a typed HTTP 401 or 403 (`status`, `statusCode` or `meta.status`, 4xx/5xx
 * only, outermost first along `cause`), or the kv service's `AUTH_UNAUTHORIZED` code with no status at all. Same rule as sdk-services'
 * `authorizationVerdictOf`. The decision never reads message text, and any other status (a 5xx that carries the code too, a 404) is not a permission
 * failure. A real network failure has neither signal and stays `OFFLINE`.
 */
function isPermissionDenied(failed: unknown): boolean {
  let node: unknown = typeof failed === "object" && failed !== null && "error" in failed ? (failed as { error: unknown }).error : undefined;
  let unauthorizedCode = false;
  for (let depth = 0; depth < 8 && typeof node === "object" && node !== null; depth += 1) {
    const record = node as Record<string, unknown>;
    const meta = record.meta;
    const status = [record.status, record.statusCode, typeof meta === "object" && meta !== null ? (meta as Record<string, unknown>).status : undefined]
      .find((candidate): candidate is number => typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 400 && candidate <= 599);
    if (status !== undefined) return status === 401 || status === 403;
    if (record.code === "AUTH_UNAUTHORIZED") unauthorizedCode = true;
    node = record.cause;
  }
  return unauthorizedCode;
}

/** Issuer policy for the held email verifier. The owner and the clock are supplied per call. */
export type HeldIssuerPolicy = Omit<HeldEmailCredentialOptions, "owner" | "now">;

/**
 * Stored shape. Only `credential` is trusted: every read re-verifies it, and no other stored field
 * (email, expiry, subject) is read.
 */
export interface HeldCredentialRecord {
  readonly type: "TinyCloudHeldCredential";
  readonly version: 1;
  readonly ownerDid: string;
  readonly recordId: string;
  readonly credentialDigest: string;
  readonly credential: string;
  readonly storedAt: string;
}

export interface HeldStorageReceipt {
  readonly type: "TinyCloudHeldStorageReceipt";
  readonly version: 1;
  readonly ownerDid: string;
  readonly recordId: string;
  readonly recordDigest: string;
  readonly storedAt: string;
}

/**
 * A stored record that re-verified under the caller's policy, with the verifier's output.
 * `record` is the raw stored value: only `verified` and the summary fields below are authoritative.
 * `recordId`, `email`, `issuedAt`, `expiresAt` and `issuer` are a summary for display. They come from the
 * re-verified credential and from the record key, never from any stored field other than `credential`.
 */
export interface HeldMatch {
  readonly record: HeldCredentialRecord;
  readonly verified: VerifiedHeldEmailCredential;
  /** The record key's id: the digest the store derives from the credential and the owner. */
  readonly recordId: string;
  /** The disclosed email as the credential carries it. */
  readonly email: string;
  /** The signed `iat`. */
  readonly issuedAt: Date;
  /** The signed `exp`. */
  readonly expiresAt: Date;
  /** The issuer DID that signed the credential. */
  readonly issuer: string;
}

/**
 * Canonical account owner: `did:pkh:eip155:1:<EIP-55 address>`.
 * Anything that is not a did:pkh (for example a did:key holder) is refused, and so is any chain other than 1.
 */
export function heldAccountOwner(ownerDid: unknown): string {
  const parsed = parsePkhDid(ownerDid);
  if (parsed === null) {
    throw new CredentialError("ACTIVE_SESSION_REQUIRED", "Held credentials require a did:pkh:eip155 account owner");
  }
  if (parsed.chainId !== HELD_OWNER_CHAIN_ID) {
    throw new CredentialError("ACTIVE_SESSION_REQUIRED", "Held credentials require an Ethereum mainnet (chain 1) account owner");
  }
  return `did:pkh:eip155:${HELD_OWNER_CHAIN_ID}:${toChecksumAddress(parsed.address)}`;
}

/** True for a well-formed recordId: a canonicalDigest, 43 base64url characters. */
export function isHeldRecordId(value: unknown): value is string {
  return typeof value === "string" && RECORD_ID_PATTERN.test(value);
}

/**
 * Key prefix for one owner: `v1/held/<addrLower>/`. Keyed by the lowercase address, so case variants of one owner share it.
 * The owner goes through `heldAccountOwner` first: anything but an Ethereum mainnet did:pkh is refused (`ACTIVE_SESSION_REQUIRED`).
 */
export function heldPrefix(ownerDid: unknown): string {
  const owner = parsePkhDid(heldAccountOwner(ownerDid)) as { address: string };
  return `${HELD_KEY_ROOT}${owner.address}/`;
}

/**
 * The exact key of one record: `v1/held/<addrLower>/<recordId>`. The owner is checked as in `heldPrefix`, then the
 * recordId: anything but a 43-character base64url digest is refused (`DESCRIPTOR_INVALID`), so it cannot address another key.
 */
export function heldRecordKey(ownerDid: unknown, recordId: string): string {
  const prefix = heldPrefix(ownerDid);
  if (!isHeldRecordId(recordId)) {
    throw new CredentialError("DESCRIPTOR_INVALID", "recordId must be a 43-character base64url digest");
  }
  return `${prefix}${recordId}`;
}

function isHeldRecord(value: unknown): value is HeldCredentialRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record.type === "TinyCloudHeldCredential" &&
    record.version === 1 &&
    typeof record.ownerDid === "string" &&
    typeof record.recordId === "string" &&
    typeof record.credentialDigest === "string" &&
    typeof record.credential === "string" &&
    typeof record.storedAt === "string"
  );
}

/** ASCII-only lowercase. Folding of any other kind (dots, plus tags) is deliberately absent. */
function asciiLowercase(value: string): string {
  return value.replace(/[A-Z]+/g, (run) => run.toLowerCase());
}

/**
 * Maps a verifier refusal to a store error. The verifier's subject-owner check surfaces as
 * `nonce-account-mismatch`; the store reports it as HOLDER_MISMATCH. Non-verifier errors pass through.
 */
function refusalFor(error: unknown): unknown {
  if (!(error instanceof HeldCredentialError)) return error;
  const code = error.code === "nonce-account-mismatch" ? "HOLDER_MISMATCH" : "VERIFICATION_FAILED";
  return new CredentialError(code, error.message, { cause: error });
}

function policyOptions(policy: HeldIssuerPolicy, now: Date, owner: string): HeldEmailCredentialOptions {
  return {
    issuerSet: policy.issuerSet,
    acceptedIssuers: policy.acceptedIssuers,
    didMethods: policy.didMethods,
    now,
    owner,
  };
}

export async function createHeldStorageReceipt(record: HeldCredentialRecord): Promise<HeldStorageReceipt> {
  return {
    type: "TinyCloudHeldStorageReceipt",
    version: 1,
    ownerDid: record.ownerDid,
    recordId: record.recordId,
    recordDigest: await canonicalDigest(record),
    storedAt: record.storedAt,
  };
}

/** Owner and holder compares use principal equality, never string equality. */
export async function verifyHeldStorageReceipt(
  record: HeldCredentialRecord,
  receipt: HeldStorageReceipt,
  ownerDid: string,
): Promise<boolean> {
  return (
    receipt.type === "TinyCloudHeldStorageReceipt" &&
    receipt.version === 1 &&
    pkhPrincipalsEqual(receipt.ownerDid, ownerDid) &&
    pkhPrincipalsEqual(record.ownerDid, ownerDid) &&
    receipt.recordId === record.recordId &&
    receipt.storedAt === record.storedAt &&
    receipt.recordDigest === (await canonicalDigest(record))
  );
}

export interface CreateHeldCredentialRecordInput extends HeldIssuerPolicy {
  readonly ownerDid: unknown;
  readonly sdJwt: unknown;
  readonly now?: Date;
}

export interface CreatedHeldCredentialRecord {
  /** The exact key the record belongs under: `heldRecordKey(record.ownerDid, record.recordId)`. */
  readonly key: string;
  readonly record: HeldCredentialRecord;
  readonly verified: VerifiedHeldEmailCredential;
}

/**
 * Builds the record `storeHeldCredential` writes, and its exact key, without writing anything. Verifies the SD-JWT itself
 * and refuses unless the credential verifies, belongs to the owner, discloses an email and stays outside the reuse margin.
 * A caller that holds a put-only session for the exact key writes `record` under `key`.
 */
export async function createHeldCredentialRecord(input: CreateHeldCredentialRecordInput): Promise<CreatedHeldCredentialRecord> {
  const now = input.now ?? new Date();
  const owner = heldAccountOwner(input.ownerDid);
  let verified: VerifiedHeldEmailCredential;
  try {
    verified = verifyHeldEmailCredential(input.sdJwt, policyOptions(input, now, owner));
  } catch (error) {
    throw refusalFor(error);
  }
  const sdJwt = input.sdJwt;
  if (typeof sdJwt !== "string") {
    throw new CredentialError("VERIFICATION_FAILED", "Held credential must be an SD-JWT string");
  }
  if (typeof verified.claims.email !== "string") {
    throw new CredentialError("VERIFICATION_FAILED", "Held credential must disclose an email claim");
  }
  if (!clearsReuseMargin(verified.expiresAt, now)) {
    throw new CredentialError("VERIFICATION_FAILED", "Held credential expires within the reuse margin");
  }

  const credentialDigest = await canonicalDigest(sdJwt);
  const recordId = await canonicalDigest({ credentialDigest, holderDid: owner });
  const record: HeldCredentialRecord = {
    type: "TinyCloudHeldCredential",
    version: 1,
    ownerDid: owner,
    recordId,
    credentialDigest,
    credential: sdJwt,
    storedAt: now.toISOString(),
  };
  return { key: heldRecordKey(owner, recordId), record, verified };
}

export interface StoreHeldCredentialInput extends HeldIssuerPolicy {
  readonly kv: IKVService;
  readonly ownerDid: unknown;
  readonly sdJwt: unknown;
  readonly now?: Date;
}

export interface StoreHeldCredentialResult {
  readonly record: HeldCredentialRecord;
  readonly receipt: HeldStorageReceipt;
  readonly verified: VerifiedHeldEmailCredential;
}

/**
 * Store-on-issue. Verifies the SD-JWT itself, writes one record under the owner's prefix, and reads
 * it back. Refuses before any write unless the credential verifies, belongs to the owner, and stays
 * outside the reuse margin. `verified` is the verifier's output for the stored credential.
 */
export async function storeHeldCredential(
  input: StoreHeldCredentialInput,
): Promise<StoreHeldCredentialResult> {
  const { key, record: attempt, verified } = await createHeldCredentialRecord(input);
  const durable = await writeAndReadBack(input.kv, key, attempt);
  return { record: durable, receipt: await createHeldStorageReceipt(durable), verified };
}

/**
 * Writes the attempt and confirms the stored bytes. The comparison covers the identity of the
 * credential, not `storedAt`: a concurrent store of the same credential may have written its own
 * timestamp, and that record is equally valid.
 */
async function writeAndReadBack(kv: IKVService, key: string, attempt: HeldCredentialRecord): Promise<HeldCredentialRecord> {
  const unsaved = (permission = false) =>
    new CredentialError("VERIFIED_NOT_SAVED", "Held credential could not be confirmed in storage", permission ? { state: HELD_STORE_PERMISSION_DENIED_STATE } : {});
  const written = await kv.batchPut([{ key, value: attempt }]).catch(() => undefined);
  if (written?.ok !== true) throw unsaved(written !== undefined && isPermissionDenied(written));
  const readback = await kv.get(key).catch(() => undefined);
  if (readback !== undefined && !readback.ok && isPermissionDenied(readback)) throw unsaved(true);
  const value: unknown = readback?.ok === true ? readback.data.data : undefined;
  if (
    !isHeldRecord(value) ||
    value.recordId !== attempt.recordId ||
    value.credentialDigest !== attempt.credentialDigest ||
    value.credential !== attempt.credential ||
    !pkhPrincipalsEqual(value.ownerDid, attempt.ownerDid)
  ) {
    throw unsaved();
  }
  return value;
}

type HeldReading =
  | { readonly kind: "verified"; readonly email: string; readonly match: HeldMatch }
  | { readonly kind: "expired" }
  | { readonly kind: "invalid" };

/**
 * Reads and judges one stored record. A `kv.get` that throws propagates. A get that resolves not-ok is
 * `invalid` and the record is left alone, unless the app may not read it: that is `PERMISSION_DENIED`. See `judgeHeld` for the rest.
 */
async function readHeld(
  kv: IKVService,
  key: string,
  owner: string,
  policy: HeldIssuerPolicy,
  now: Date,
): Promise<HeldReading> {
  const got = await kv.get(key);
  if (!got.ok && isPermissionDenied(got)) throw new CredentialError("PERMISSION_DENIED", READ_DENIED);
  return judgeHeld(got.ok ? got.data.data : undefined, key, owner, policy, now);
}

/**
 * Re-verifies one stored value. The stored `credential` is the only input trusted. The record must sit
 * under its own recordId key, bind to the owner, and re-verify under the caller's policy.
 * `expired` means the signature verified and the credential is past its expiry: prune may delete it.
 * Every other failure is `invalid` and is left alone.
 */
async function judgeHeld(
  value: unknown,
  key: string,
  owner: string,
  policy: HeldIssuerPolicy,
  now: Date,
): Promise<HeldReading> {
  if (!isHeldRecord(value)) return { kind: "invalid" };
  if (!pkhPrincipalsEqual(value.ownerDid, owner)) return { kind: "invalid" };
  const credentialDigest = await canonicalDigest(value.credential);
  const recordId = await canonicalDigest({ credentialDigest, holderDid: owner });
  if (value.credentialDigest !== credentialDigest || value.recordId !== recordId || key !== heldRecordKey(owner, recordId)) {
    return { kind: "invalid" };
  }
  let verified: VerifiedHeldEmailCredential;
  try {
    verified = verifyHeldEmailCredential(value.credential, policyOptions(policy, now, owner));
  } catch (error) {
    if (!(error instanceof HeldCredentialError) || error.code === "bad-config") throw error;
    return { kind: error.code === "expired" ? "expired" : "invalid" };
  }
  const email = verified.claims.email;
  if (typeof email !== "string") return { kind: "invalid" };
  const match: HeldMatch = {
    record: value,
    verified,
    recordId,
    email,
    issuedAt: verified.issuedAt,
    expiresAt: verified.expiresAt,
    issuer: verified.issuer,
  };
  return { kind: "verified", email, match };
}

/** Listing refused beyond the page limit. Keeps the VERIFICATION_FAILED wire code; recovery callers test for this subclass. */
export class HeldListingLimitError extends CredentialError {}

/**
 * Lists every key under the owner prefix by following cursors, each key once (a listing that repeats a key
 * must not make prune compare a record with itself, or the list return it twice). Returns undefined when the
 * KV list call fails, except that a list the app may not make is `PERMISSION_DENIED`. Refuses a truncated listing with no cursor, and any listing beyond the page limit.
 */
async function listHeldKeys(kv: IKVService, prefix: string): Promise<readonly string[] | undefined> {
  const keys: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < HELD_LIST_MAX_PAGES; page += 1) {
    const listing = await kv.list(cursor === undefined ? { prefix } : { prefix, cursor });
    if (!listing.ok) {
      if (isPermissionDenied(listing)) throw new CredentialError("PERMISSION_DENIED", READ_DENIED);
      return undefined;
    }
    keys.push(...listing.data.keys);
    if (!listing.data.truncated) return [...new Set(keys)];
    const next = listing.data.nextCursor;
    if (next === undefined || next === "") {
      throw new CredentialError("VERIFICATION_FAILED", "Held listing is truncated without a continuation cursor");
    }
    cursor = next;
  }
  throw new HeldListingLimitError("VERIFICATION_FAILED", "Held listing exceeds the page limit");
}

/** Newest `issuedAt` first; equal `issuedAt` by ascending `recordId`. */
function byNewestIssued(a: HeldMatch, b: HeldMatch): number {
  const newestFirst = b.issuedAt.getTime() - a.issuedAt.getTime();
  if (newestFirst !== 0) return newestFirst;
  return a.recordId < b.recordId ? -1 : a.recordId > b.recordId ? 1 : 0;
}

export interface FindHeldCredentialInput extends HeldIssuerPolicy {
  readonly kv: IKVService;
  readonly ownerDid: unknown;
  readonly email: string;
  readonly now?: Date;
}

/**
 * Owner-scoped read. Lists only `v1/held/<addrLower>/`, so `v1/records/` is never considered.
 * Returns the verified record with the latest expiry that still clears the reuse margin, or undefined. A failed list is "not found" (looser than
 * `listHeldEmailCredentials`), EXCEPT a list or get the app may not make: that throws `PERMISSION_DENIED`, because "not found" there would send the
 * caller to acquire a credential (a mailed code) that its session then cannot store.
 */
export async function findHeldCredential(input: FindHeldCredentialInput): Promise<HeldMatch | undefined> {
  const now = input.now ?? new Date();
  const owner = heldAccountOwner(input.ownerDid);
  const keys = await listHeldKeys(input.kv, heldPrefix(owner));
  if (keys === undefined) return undefined;
  const wanted = asciiLowercase(input.email);
  let best: HeldMatch | undefined;
  for (const key of keys) {
    const reading = await readHeld(input.kv, key, owner, input, now);
    if (reading.kind !== "verified" || reading.email !== wanted) continue;
    const expiresAt = reading.match.verified.expiresAt.getTime();
    if (!clearsReuseMargin(reading.match.verified.expiresAt, now)) continue;
    if (best === undefined || expiresAt > best.verified.expiresAt.getTime()) best = reading.match;
  }
  return best;
}

export type ListHeldEmailCredentialsInput = Omit<FindHeldCredentialInput, "email"> & {
  /** Accepted so a `FindHeldCredentialInput` can be passed as is. Ignored: the listing is never filtered by email. */
  readonly email?: string;
};

/**
 * Lists the account's own VALID held email credentials. Owner-only: it reads `v1/held/<addrLower>/` for the
 * canonical `ownerDid` and nothing else, and refuses any owner that is not an Ethereum mainnet did:pkh.
 *
 * Returns every valid record, not one per email: no email filter and no "latest" pick. Expired records and
 * records the verifier refuses (status other than none, issuer retired or not accepted, bad signature) are
 * EXCLUDED. Validity is what `findHeldCredential` applies: re-verification plus the reuse margin. A record is
 * listed only if it is valid for more than 10 more minutes, meaning its expiry is more than `HELD_REUSE_MARGIN_MS`
 * after `now`. A record with exactly 10 minutes left is excluded, as in `findHeldCredential`, so the screen never
 * offers a record that `findHeldCredential` or a presentation would refuse.
 *
 * Order: newest `issuedAt` first; equal `issuedAt` by ascending `recordId`. Returns `[]` when there are none.
 *
 * Throws if the store cannot be read; skips records that fail verification. A record that is corrupt,
 * malformed or fails verification is skipped silently, never reported and never thrown. A store failure is
 * not a bad record, so the screen can tell "none" from "unreachable": a `kv.get` or `kv.list` that throws
 * propagates, and one that resolves not-ok is an `OFFLINE` CredentialError (a key that is gone by the time it
 * is read, `KV_NOT_FOUND`, is skipped). A call the app session may not make (a typed 401 or 403 from kv) is `PERMISSION_DENIED`, not `OFFLINE`. A refused owner, or a listing that is truncated or beyond the page
 * limit, also throws. `findHeldCredential` is looser: it reads a failed `kv.list` as "not found" (but not a permission failure).
 * Every returned summary field comes from the re-verified credential, never from other stored fields.
 * `record` is the raw stored value; only the `verified` fields and the summary above are authoritative.
 * `readValidHeldRecords` is the bounded, never-throwing read of the same records.
 */
export async function listHeldEmailCredentials(input: ListHeldEmailCredentialsInput): Promise<readonly HeldMatch[]> {
  const now = input.now ?? new Date();
  const owner = heldAccountOwner(input.ownerDid);
  const keys = await listHeldKeys(input.kv, heldPrefix(owner));
  if (keys === undefined) throw new CredentialError("OFFLINE", LIST_FAILED);
  const matches: HeldMatch[] = [];
  for (const key of keys) {
    const got = await input.kv.get(key);
    if (!got.ok) {
      if ("error" in got && got.error.code === KV_NOT_FOUND) continue;
      if (isPermissionDenied(got)) throw new CredentialError("PERMISSION_DENIED", READ_DENIED);
      throw new CredentialError("OFFLINE", "A held credential could not be read");
    }
    let reading: HeldReading;
    try {
      reading = await judgeHeld(got.data.data, key, owner, input, now);
    } catch (error) {
      // A config error (bad-config) is the caller's bug, not a bad record: it must not read as "no credentials".
      if (error instanceof HeldCredentialError && error.code === "bad-config") throw error;
      continue;
    }
    if (reading.kind === "verified" && clearsReuseMargin(reading.match.verified.expiresAt, now)) matches.push(reading.match);
  }
  return matches.sort(byNewestIssued);
}

export interface DeleteHeldCredentialInput {
  readonly kv: IKVService;
  readonly ownerDid: unknown;
  /** The record's id (a 43-character base64url digest), as listed by `listHeldEmailCredentials`. */
  readonly recordId: string;
}

/**
 * Deletes the named record key only. The recordId is validated first, so a caller-supplied value cannot
 * address another key. Copies outside this store remain valid until their own expiry. Needs `kv del` on `v1/held/`.
 * Returns true when the record is gone from the store, false for a failed delete that is not a permission failure; a delete the app session
 * may not make (a typed 401 or 403 from kv) throws `PERMISSION_DENIED`.
 */
export async function deleteHeldCredential(input: DeleteHeldCredentialInput): Promise<boolean> {
  const key = heldRecordKey(input.ownerDid, input.recordId);
  const result = await input.kv.delete(key);
  if (!result.ok && isPermissionDenied(result)) throw new CredentialError("PERMISSION_DENIED", DELETE_DENIED);
  return result.ok;
}

export interface ProbeHeldStoreAccessInput {
  readonly kv: IKVService;
  readonly ownerDid: unknown;
}

/**
 * Asks whether this session may LIST the owner's held credentials, with ONE `kv.list` of `v1/held/<addrLower>/` and nothing else: no cursor is
 * followed, no record is read (`kv.get`), nothing is verified, written or deleted. Resolves when the list is ok (an empty store, entries, or a
 * truncated page all resolve). A typed 401 or 403 from kv is `PERMISSION_DENIED` (the same text as the read functions); any other failure, or a
 * kv that throws, is `OFFLINE`. A non-mainnet or non-did:pkh owner is refused (`ACTIVE_SESSION_REQUIRED`) before any kv call.
 *
 * It checks LIST access only. A session that can list but not `get` passes the probe and fails later, when a record is read. The permission text
 * names both because the usual missing grant lacks both `get` and `list` on `v1/held/`.
 */
export async function probeHeldStoreAccess(input: ProbeHeldStoreAccessInput): Promise<void> {
  const owner = heldAccountOwner(input.ownerDid);
  let listing: Awaited<ReturnType<IKVService["list"]>>;
  try {
    listing = await input.kv.list({ prefix: heldPrefix(owner) });
  } catch {
    throw new CredentialError("OFFLINE", LIST_FAILED);
  }
  if (listing.ok) return;
  if (isPermissionDenied(listing)) throw new CredentialError("PERMISSION_DENIED", READ_DENIED);
  throw new CredentialError("OFFLINE", LIST_FAILED);
}

export interface PruneHeldCredentialsInput extends HeldIssuerPolicy {
  readonly kv: IKVService;
  readonly ownerDid: unknown;
  readonly now?: Date;
}

/**
 * Refresh housekeeping for one owner. Deletes records whose signature verifies but whose expiry has
 * passed, and for each email keeps only the verified record with the newest expiry. Unverifiable records
 * are left in place: prune cannot tell a forgery from a policy mismatch, so it never deletes on that basis.
 * Returns the keys actually removed.
 */
export async function pruneHeldCredentials(input: PruneHeldCredentialsInput): Promise<readonly string[]> {
  const now = input.now ?? new Date();
  const owner = heldAccountOwner(input.ownerDid);
  const keys = await listHeldKeys(input.kv, heldPrefix(owner));
  if (keys === undefined) return [];
  const doomed: string[] = [];
  const newestByEmail = new Map<string, { readonly key: string; readonly recordId: string; readonly expiresAt: number }>();
  for (const key of keys) {
    const reading = await readHeld(input.kv, key, owner, input, now);
    if (reading.kind === "invalid") continue;
    if (reading.kind === "expired") {
      doomed.push(key);
      continue;
    }
    const candidate = {
      key,
      recordId: reading.match.record.recordId,
      expiresAt: reading.match.verified.expiresAt.getTime(),
    };
    const current = newestByEmail.get(reading.email);
    if (current === undefined) {
      newestByEmail.set(reading.email, candidate);
      continue;
    }
    const candidateWins =
      candidate.expiresAt > current.expiresAt ||
      (candidate.expiresAt === current.expiresAt && candidate.recordId > current.recordId);
    newestByEmail.set(reading.email, candidateWins ? candidate : current);
    doomed.push(candidateWins ? current.key : candidate.key);
  }
  const removed: string[] = [];
  for (const key of doomed) {
    const result = await input.kv.delete(key);
    if (!result.ok && isPermissionDenied(result)) throw new CredentialError("PERMISSION_DENIED", DELETE_DENIED);
    if (result.ok) removed.push(key);
  }
  return removed;
}

/** One stored record as read: its key and its value (the parsed JSON, or the raw JSON text). */
export interface HeldRecordEntry {
  readonly key: string;
  readonly value: unknown;
}

export interface SelectValidHeldRecordsInput extends HeldIssuerPolicy {
  /** The selected account. Only records held by it, under its own prefix, are returned. */
  readonly ownerDid: unknown;
  /** Records already read, in read order. Order decides which records the caps keep. */
  readonly entries: readonly HeldRecordEntry[];
  /** Explicit clock for the verifier and the reuse margin. */
  readonly now: Date;
}

/** The two KV calls `readValidHeldRecords` makes. An `IKVService` satisfies it. */
export interface HeldStoreReader {
  list(options?: { prefix?: string; limit?: number }): Promise<
    | { readonly ok: true; readonly data?: { readonly keys?: readonly unknown[] } }
    | { readonly ok: false; readonly error?: unknown }
  >;
  get(
    key: string,
    options?: { maxResponseBytes?: number },
  ): Promise<
    | { readonly ok: true; readonly data?: { readonly data?: unknown } }
    | { readonly ok: false; readonly error?: unknown }
  >;
}

export interface ReadValidHeldRecordsInput extends HeldIssuerPolicy {
  /** Needs `kv list` and `kv get` on `heldPrefix(ownerDid)` only. */
  readonly kv: HeldStoreReader;
  /** The selected account. Only its prefix is listed and read. */
  readonly ownerDid: unknown;
  /** Explicit clock for the verifier and the reuse margin. */
  readonly now: Date;
}

const UTF8_ENCODER = new TextEncoder();
const ACCEPTED_ISSUER_DID = /^did:[a-z0-9]+:\S+$/;

/**
 * Configuration checks shared by the bounded readers, made before anything is read, so a configuration mistake throws
 * instead of reading as "no records". Returns the canonical owner.
 */
function checkedReadConfig(input: { readonly ownerDid: unknown; readonly now: unknown } & HeldIssuerPolicy): string {
  const owner = heldAccountOwner(input.ownerDid);
  const { now, issuerSet, acceptedIssuers, didMethods } = input;
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) refuse("bad-config", "now must be a valid Date");
  if (!IssuerSet.is(issuerSet)) refuse("bad-config", "issuerSet must come from parseIssuerSet");
  if (!didMethods || typeof didMethods !== "object" || !Array.isArray(didMethods.issuer)) refuse("bad-config", "didMethods is required");
  if (!Array.isArray(acceptedIssuers) || acceptedIssuers.length === 0) refuse("bad-config", "acceptedIssuers must not be empty");
  for (const rawEntry of acceptedIssuers) {
    const entry: unknown = rawEntry;
    if (
      !isObject(entry) ||
      typeof entry.issuerDid !== "string" ||
      !ACCEPTED_ISSUER_DID.test(entry.issuerDid) ||
      (entry.kid !== undefined && (typeof entry.kid !== "string" || entry.kid.length === 0))
    ) {
      refuse("bad-config", "each acceptedIssuers entry must have a valid issuerDid");
    }
  }
  return owner;
}

/**
 * UTF-8 byte length of the stored JSON (the text itself, or the value serialised), or `undefined` when it cannot be
 * serialised or exceeds `HELD_RECORD_MAX_BYTES`. Short-circuits on string length before UTF-8 encoding because UTF-8
 * byte length is always at least UTF-16 `.length`.
 */
function storedBytes(value: unknown): number | undefined {
  try {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    if (typeof text !== "string" || text.length > HELD_RECORD_MAX_BYTES) return undefined;
    const bytes = UTF8_ENCODER.encode(text).length;
    return bytes > HELD_RECORD_MAX_BYTES ? undefined : bytes;
  } catch {
    return undefined;
  }
}

/** The stored value as an object: raw JSON text is parsed. Undefined for text that is not JSON. */
function storedValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

/** Record keys under `prefix`, each once, in listing order, at most `HELD_READ_MAX_RECORDS`. Other keys are dropped. */
function candidateKeys(keys: readonly unknown[], prefix: string): string[] {
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.size >= HELD_READ_MAX_RECORDS) break;
    if (typeof key !== "string" || !key.startsWith(prefix) || !isHeldRecordId(key.slice(prefix.length))) continue;
    seen.add(key);
  }
  return [...seen];
}

async function selectCandidates(
  keys: readonly string[],
  load: (key: string) => Promise<{ readonly present: true; readonly raw: unknown } | { readonly present: false }>,
  owner: string,
  policy: HeldIssuerPolicy,
  now: Date,
): Promise<readonly HeldMatch[]> {
  const matches: HeldMatch[] = [];
  let totalBytes = 0;
  for (const key of keys) {
    if (totalBytes >= HELD_READ_MAX_TOTAL_BYTES) break;
    const loaded = await load(key);
    if (!loaded.present) continue;
    const bytes = storedBytes(loaded.raw);
    if (bytes === undefined || bytes > HELD_RECORD_MAX_BYTES) continue;
    if (totalBytes + bytes > HELD_READ_MAX_TOTAL_BYTES) break;
    totalBytes += bytes;
    try {
      const reading = await judgeHeld(storedValue(loaded.raw), key, owner, policy, now);
      if (reading.kind === "verified" && clearsReuseMargin(reading.match.verified.expiresAt, now)) matches.push(reading.match);
    } catch {
      // The configuration was checked before any record was read, so a refusal here is this record's: it is skipped.
    }
  }
  return matches.sort(byNewestIssued);
}

async function selectFrom(entries: readonly HeldRecordEntry[], owner: string, policy: HeldIssuerPolicy, now: Date): Promise<readonly HeldMatch[]> {
  const prefix = heldPrefix(owner);
  const byKey = new Map<string, unknown>();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (typeof entry !== "object" || entry === null || typeof entry.key !== "string" || byKey.has(entry.key)) continue;
    byKey.set(entry.key, entry.value);
  }
  return selectCandidates(
    candidateKeys([...byKey.keys()], prefix),
    async (key) => ({ present: true, raw: byKey.get(key) }),
    owner,
    policy,
    now,
  );
}

/**
 * The valid held records among records already read, for one selected account. Never throws for anything stored: a record
 * is returned only if all of these hold, and is otherwise skipped without an error.
 *
 * - Its key is `heldRecordKey(ownerDid, recordId)` (exact `v1/held/<addrLower>/<recordId>` layout); other keys are ignored.
 * - Its value is well-formed: a `TinyCloudHeldCredential` version 1 record (an object, or JSON text that parses to one)
 *   whose `ownerDid` is the selected account and whose `recordId` and `credentialDigest` are the ones derived from its credential.
 * - Its credential re-verifies with `verifyHeldEmailCredential`: the issuer is in `issuerSet` (kid and public key) and in
 *   `acceptedIssuers`, which can only narrow the set; the subject is the selected account; the profile is the held email profile.
 * - Its expiry is more than `HELD_REUSE_MARGIN_MS` after `now`.
 *
 * Caps, in entry order (first entry per key): at most `HELD_READ_MAX_RECORDS` record keys are considered; a record over
 * `HELD_RECORD_MAX_BYTES` is skipped; once the considered records would pass `HELD_READ_MAX_TOTAL_BYTES` in total, no
 * further record is considered. Order of the result: newest `issuedAt` first, equal `issuedAt` by ascending `recordId`.
 *
 * Throws only for the caller's configuration, before any record is judged: an owner that is not an Ethereum mainnet
 * did:pkh (`CredentialError` `ACTIVE_SESSION_REQUIRED`), or an invalid `now`, `issuerSet`, `didMethods`, or
 * empty/malformed `acceptedIssuers` (`HeldCredentialError` `bad-config`).
 */
export async function selectValidHeldRecords(input: SelectValidHeldRecordsInput): Promise<readonly HeldMatch[]> {
  const owner = checkedReadConfig(input);
  return selectFrom(input.entries, owner, input, input.now);
}

/**
 * Reads and returns the valid held records of one selected account with a bounded number of KV calls: one `kv.list` of
 * `heldPrefix(ownerDid)` (limit `HELD_READ_MAX_RECORDS`, no cursor followed) and one `kv.get`
 * (`{ maxResponseBytes: HELD_RECORD_MAX_BYTES }`) per record key, at most `HELD_READ_MAX_RECORDS`, stopping once the
 * `HELD_READ_MAX_TOTAL_BYTES` read budget is reached. Each record is judged as in `selectValidHeldRecords`, with the same caps.
 *
 * Never throws for the store: a list or get that throws or resolves not-ok, a key that is gone, and any record that is
 * unreadable or invalid are skipped silently; a listing that cannot be read is `[]`. It throws only for the caller's
 * configuration (`kv` or the options checked by `selectValidHeldRecords`), before any KV call.
 */
export async function readValidHeldRecords(input: ReadValidHeldRecordsInput): Promise<readonly HeldMatch[]> {
  const owner = checkedReadConfig(input);
  if (
    typeof input.kv !== "object" ||
    input.kv === null ||
    typeof input.kv.list !== "function" ||
    typeof input.kv.get !== "function"
  ) {
    refuse("bad-config", "kv must provide list and get functions");
  }
  const prefix = heldPrefix(owner);
  let keys: string[];
  try {
    const listing = await input.kv.list({ prefix, limit: HELD_READ_MAX_RECORDS });
    if (!listing?.ok || !Array.isArray(listing.data?.keys)) return [];
    keys = candidateKeys(listing.data.keys, prefix);
  } catch {
    return [];
  }
  return selectCandidates(
    keys,
    async (key) => {
      try {
        const got = await input.kv.get(key, { maxResponseBytes: HELD_RECORD_MAX_BYTES });
        return got?.ok ? { present: true, raw: got.data?.data } : { present: false };
      } catch {
        // An unreadable record is skipped like an invalid one.
        return { present: false };
      }
    },
    owner,
    input,
    input.now,
  );
}
