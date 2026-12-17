/**
 * Compute over Data D2 credential re-bind types, signing caveats, upfront
 * timestamp clamping, and opaque app-alias helpers.
 */

import { sha256 } from "@noble/hashes/sha256";
import { hexEncode } from "../encryption/canonical";
import {
  assertCanonicalSigningOwner,
  encodeBase64UrlBytes,
  parseSigningDidKey,
  parseSigningEd25519Jwk,
  type SigningEd25519PublicJwk,
} from "./resource";

export const REBIND_PROOF_TYPE = "tinycloud.credentials/rebind-proof/v1" as const;
export const REBIND_OWNER_APPROVAL_SCHEMA = "tinycloud.credentials/rebind-owner-approval/v1" as const;
export const REBIND_REQUEST_SCHEMA = "tinycloud.credentials/rebind-request/v1" as const;
export const REBIND_RESPONSE_SCHEMA = "tinycloud.credentials/rebind-response/v1" as const;
export const REBIND_BATCH_APPROVAL_SCHEMA = "tinycloud.credentials/rebind-batch-approval/v1" as const;

export const EMAIL_HELD_PROFILE_ID = "tinycloud.email-held/v1" as const;
export const EMAIL_KEY_HELD_PROFILE_ID = "tinycloud.email-key-held/v1" as const;
export const EMAIL_CREDENTIAL_VCT = "opencredentials.email/v1" as const;

export const DEFAULT_WITNESS_ORIGINS: readonly string[] = Object.freeze([
  "https://issuer.credentials.org",
  "https://credentials.org",
]);

export const DEFAULT_EXP_BUCKET_SECONDS = 3600;
export const DEFAULT_IAT_BUCKET_SECONDS = 3600;
export const DEFAULT_SIGNING_CAVEAT_MAX_TTL_SECONDS = 300;
export const DEFAULT_SIGNING_CAVEAT_MAX_INVOCATIONS = 100;
export const MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS = 365 * 24 * 60 * 60;

const APP_ALIAS_RE = /^[a-z][a-z0-9_-]{7,63}$/;
const BINDING_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const KEY_PATH_RE = /^[a-z0-9][a-z0-9._-]{0,63}(?:\/[a-z0-9][a-z0-9._-]{0,63}){0,7}$/;
const DISCLOSURE_POINTER_RE = /^\/[A-Za-z0-9_]+$/;
const PROFILE_OR_VCT_RE = /^[a-z0-9][a-z0-9._/-]{0,127}$/;
const NONCE_RE = /^[0-9A-Za-z]{22,}$/;
const UUID_V4_JTI_RE = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const AUTHORITY_RE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::([1-9][0-9]{0,4}))?$/;
const EVM_HEX_RE = /0x[0-9a-f]{4,}/i;

export type SigningValidationErrorCode =
  | "INVALID_APP_ALIAS"
  | "INVALID_BINDING_ID"
  | "INVALID_AUDIENCE"
  | "WITNESS_AUDIENCE_FORBIDDEN"
  | "INVALID_CAVEATS"
  | "INVALID_TIMESTAMP"
  | "SOURCE_CREDENTIAL_EXPIRED"
  | "EXPIRY_CLAMPED_PAST_NOW"
  | "INVALID_REBIND_REQUEST"
  | "INVALID_REBIND_RESPONSE"
  | "INVALID_BATCH_RENEWAL";

export class SigningValidationError extends Error {
  readonly code: SigningValidationErrorCode;
  constructor(code: SigningValidationErrorCode, message: string) {
    super(message);
    this.name = "SigningValidationError";
    this.code = code;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isAscii(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x7f) return false;
  }
  return true;
}

function parseCanonicalHttpsOrigin(origin: unknown, label: string): string {
  if (typeof origin !== "string" || !origin.startsWith("https://")) {
    throw new SigningValidationError("INVALID_AUDIENCE", `${label} must be a canonical https:// origin`);
  }
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new SigningValidationError("INVALID_AUDIENCE", `${label} must be a canonical https:// origin`);
  }
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.origin !== origin
  ) {
    throw new SigningValidationError("INVALID_AUDIENCE", `${label} must be a canonical https:// origin`);
  }
  const authority = origin.slice("https://".length);
  const match = AUTHORITY_RE.exec(authority);
  if (!match || (match[1] !== undefined && (Number(match[1]) > 65535 || match[1] === "443"))) {
    throw new SigningValidationError(
      "INVALID_AUDIENCE",
      `${label} authority must be lowercase host[:port] without default port 443`,
    );
  }
  return origin;
}

/**
 * Validates an opaque per-app alias used in app-facing compute paths and receipts.
 * Refuses any raw `0x...` address substring or DID prefix.
 */
export function assertOpaqueAppAlias(alias: string): string {
  if (typeof alias !== "string" || !APP_ALIAS_RE.test(alias)) {
    throw new SigningValidationError(
      "INVALID_APP_ALIAS",
      "appAlias must match ^[a-z][a-z0-9_-]{7,63}$",
    );
  }
  if (
    EVM_HEX_RE.test(alias) ||
    alias.includes("did:") ||
    alias.includes("tinycloud:") ||
    alias.includes(":") ||
    alias.includes("/") ||
    alias.includes("%")
  ) {
    throw new SigningValidationError(
      "INVALID_APP_ALIAS",
      "appAlias must be an opaque identifier without address or DID fragments",
    );
  }
  return alias;
}

export function isOpaqueAppAlias(alias: unknown): alias is string {
  if (typeof alias !== "string") return false;
  try {
    assertOpaqueAppAlias(alias);
    return true;
  } catch {
    return false;
  }
}

/** Generates a random opaque app alias (`app_<32 lowercase hex>`). */
export function createOpaqueAppAlias(randomBytes?: (length: number) => Uint8Array): string {
  const bytes = randomBytes
    ? randomBytes(16)
    : globalThis.crypto.getRandomValues(new Uint8Array(16));
  if (!(bytes instanceof Uint8Array) || bytes.length !== 16) {
    throw new SigningValidationError("INVALID_APP_ALIAS", "randomBytes(16) must return 16 bytes");
  }
  return assertOpaqueAppAlias(`app_${hexEncode(bytes)}`);
}

/** Formats an app-facing compute invoke path `/${appAlias}/compute/bindings/${bindingId}` without exposing owner addresses. */
export function formatOpaqueComputeInvokePath(appAlias: string, bindingId: string): string {
  const cleanAlias = assertOpaqueAppAlias(appAlias);
  if (typeof bindingId !== "string" || !BINDING_ID_RE.test(bindingId)) {
    throw new SigningValidationError(
      "INVALID_BINDING_ID",
      "bindingId must match ^[a-z0-9][a-z0-9._-]{0,63}$",
    );
  }
  return `/${cleanAlias}/compute/bindings/${bindingId}`;
}

/**
 * Validates a verifier audience for `tinycloud.signing/sign.kb-jwt`.
 * Requires a canonical `https://` origin and refuses witness origins.
 */
export function assertValidSigningAudience(
  audience: string,
  witnessOrigins: readonly string[] = DEFAULT_WITNESS_ORIGINS,
): string {
  const canonical = parseCanonicalHttpsOrigin(audience, "audience");
  for (const witness of witnessOrigins) {
    const cleanWitness = parseCanonicalHttpsOrigin(witness, "witnessOrigin");
    if (canonical === cleanWitness) {
      throw new SigningValidationError(
        "WITNESS_AUDIENCE_FORBIDDEN",
        `witness origin ${canonical} cannot be used as a kb+jwt signing audience`,
      );
    }
  }
  return canonical;
}

export interface SigningCaveats {
  readonly allowedDisclosures: readonly string[];
  readonly allowedAudiences: readonly string[];
  readonly credentialProfile: string;
  readonly credentialType: string;
  readonly maxTtlSeconds: number;
  readonly maxInvocations: number;
}

export interface ValidateSigningCaveatsOptions {
  readonly maxTtlSecondsCeiling?: number;
  readonly maxInvocationsCeiling?: number;
  readonly witnessOrigins?: readonly string[];
}

/** Validates mandatory non-empty exact signing caveats (no wildcards, no witness audiences). */
export function validateSigningCaveats(
  caveats: SigningCaveats,
  options?: ValidateSigningCaveatsOptions,
): SigningCaveats {
  if (!isPlainObject(caveats)) {
    throw new SigningValidationError("INVALID_CAVEATS", "caveats must be an object");
  }
  const raw = caveats as unknown as Record<string, unknown>;
  if (!Array.isArray(raw.allowedDisclosures) || raw.allowedDisclosures.length === 0) {
    throw new SigningValidationError("INVALID_CAVEATS", "allowedDisclosures must be a non-empty list");
  }
  const disclosures: string[] = [];
  const seenDisclosures = new Set<string>();
  for (const pointer of raw.allowedDisclosures) {
    if (typeof pointer !== "string" || !DISCLOSURE_POINTER_RE.test(pointer)) {
      throw new SigningValidationError(
        "INVALID_CAVEATS",
        "allowedDisclosures entries must be exact JSON pointer names like /emailDomain",
      );
    }
    if (seenDisclosures.has(pointer)) {
      throw new SigningValidationError("INVALID_CAVEATS", `duplicate allowedDisclosures entry ${pointer}`);
    }
    seenDisclosures.add(pointer);
    disclosures.push(pointer);
  }

  if (!Array.isArray(raw.allowedAudiences) || raw.allowedAudiences.length === 0) {
    throw new SigningValidationError("INVALID_CAVEATS", "allowedAudiences must be a non-empty list");
  }
  const audiences: string[] = [];
  const seenAudiences = new Set<string>();
  for (const aud of raw.allowedAudiences) {
    if (typeof aud !== "string") {
      throw new SigningValidationError("INVALID_CAVEATS", "allowedAudiences entries must be strings");
    }
    const cleanAud = assertValidSigningAudience(aud, options?.witnessOrigins);
    if (seenAudiences.has(cleanAud)) {
      throw new SigningValidationError("INVALID_CAVEATS", `duplicate allowedAudiences entry ${cleanAud}`);
    }
    seenAudiences.add(cleanAud);
    audiences.push(cleanAud);
  }

  if (typeof raw.credentialProfile !== "string" || !PROFILE_OR_VCT_RE.test(raw.credentialProfile)) {
    throw new SigningValidationError("INVALID_CAVEATS", "credentialProfile must be a non-empty profile id");
  }
  if (typeof raw.credentialType !== "string" || !PROFILE_OR_VCT_RE.test(raw.credentialType)) {
    throw new SigningValidationError("INVALID_CAVEATS", "credentialType must be a non-empty vct string");
  }
  if (typeof raw.maxTtlSeconds !== "number" || !Number.isSafeInteger(raw.maxTtlSeconds) || raw.maxTtlSeconds < 1) {
    throw new SigningValidationError("INVALID_CAVEATS", "maxTtlSeconds must be a positive integer");
  }
  if (
    options?.maxTtlSecondsCeiling !== undefined &&
    raw.maxTtlSeconds > options.maxTtlSecondsCeiling
  ) {
    throw new SigningValidationError(
      "INVALID_CAVEATS",
      `maxTtlSeconds (${raw.maxTtlSeconds}) exceeds ceiling (${options.maxTtlSecondsCeiling})`,
    );
  }
  if (typeof raw.maxInvocations !== "number" || !Number.isSafeInteger(raw.maxInvocations) || raw.maxInvocations < 1) {
    throw new SigningValidationError("INVALID_CAVEATS", "maxInvocations must be a positive integer");
  }
  if (
    options?.maxInvocationsCeiling !== undefined &&
    raw.maxInvocations > options.maxInvocationsCeiling
  ) {
    throw new SigningValidationError(
      "INVALID_CAVEATS",
      `maxInvocations (${raw.maxInvocations}) exceeds ceiling (${options.maxInvocationsCeiling})`,
    );
  }

  return Object.freeze({
    allowedDisclosures: Object.freeze(disclosures),
    allowedAudiences: Object.freeze(audiences),
    credentialProfile: raw.credentialProfile,
    credentialType: raw.credentialType,
    maxTtlSeconds: raw.maxTtlSeconds,
    maxInvocations: raw.maxInvocations,
  });
}

export interface ClampSigningCaveatsCeilings {
  readonly maxTtlSeconds: number;
  readonly maxInvocations: number;
  readonly credentialExpiresAtSeconds?: number;
  readonly nowSeconds?: number;
  readonly witnessOrigins?: readonly string[];
}

/**
 * Principle #22 upfront clamping: clamps requested caveats down to the tightest active
 * ceiling (policy ceiling and remaining credential lifetime) before authorization or signing.
 */
export function clampSigningCaveats(
  requested: SigningCaveats,
  ceilings: ClampSigningCaveatsCeilings,
): SigningCaveats {
  if (!Number.isSafeInteger(ceilings.maxTtlSeconds) || ceilings.maxTtlSeconds < 1) {
    throw new SigningValidationError("INVALID_CAVEATS", "ceiling maxTtlSeconds must be a positive integer");
  }
  if (!Number.isSafeInteger(ceilings.maxInvocations) || ceilings.maxInvocations < 1) {
    throw new SigningValidationError("INVALID_CAVEATS", "ceiling maxInvocations must be a positive integer");
  }
  const base = validateSigningCaveats(requested, { witnessOrigins: ceilings.witnessOrigins });
  let effectiveTtl = Math.min(base.maxTtlSeconds, ceilings.maxTtlSeconds);
  if (ceilings.credentialExpiresAtSeconds !== undefined) {
    if (
      ceilings.nowSeconds === undefined ||
      !Number.isSafeInteger(ceilings.credentialExpiresAtSeconds) ||
      !Number.isSafeInteger(ceilings.nowSeconds) ||
      ceilings.nowSeconds < 0
    ) {
      throw new SigningValidationError(
        "INVALID_TIMESTAMP",
        "credentialExpiresAtSeconds and nowSeconds must be safe integers",
      );
    }
    const remaining = ceilings.credentialExpiresAtSeconds - ceilings.nowSeconds;
    if (remaining <= 0) {
      throw new SigningValidationError("SOURCE_CREDENTIAL_EXPIRED", "credential has expired");
    }
    effectiveTtl = Math.min(effectiveTtl, remaining);
  }
  const effectiveInvocations = Math.min(base.maxInvocations, ceilings.maxInvocations);
  return validateSigningCaveats(
    {
      ...base,
      maxTtlSeconds: effectiveTtl,
      maxInvocations: effectiveInvocations,
    },
    {
      maxTtlSecondsCeiling: ceilings.maxTtlSeconds,
      maxInvocationsCeiling: ceilings.maxInvocations,
      witnessOrigins: ceilings.witnessOrigins,
    },
  );
}

export interface ClampRebindExpiryInput {
  readonly sourceExp: number;
  readonly requestedExp?: number;
  readonly nowSeconds: number;
  readonly bucketSeconds?: number;
  readonly maxLifetimeSeconds?: number;
}

/**
 * Clamps a re-bound credential's `exp` strictly DOWN (Principle #22): never exceeds
 * `sourceExp`, never exceeds `nowSeconds + maxLifetimeSeconds`, and floors down to
 * `bucketSeconds` without ever exceeding `sourceExp`.
 */
export function clampRebindExpiryDown(input: ClampRebindExpiryInput): number {
  const {
    sourceExp,
    requestedExp,
    nowSeconds,
    bucketSeconds = DEFAULT_EXP_BUCKET_SECONDS,
    maxLifetimeSeconds = MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS,
  } = input;
  if (!Number.isSafeInteger(sourceExp) || sourceExp <= 0) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "sourceExp must be a positive integer");
  }
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 0) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "nowSeconds must be a non-negative integer");
  }
  if (!Number.isSafeInteger(bucketSeconds) || bucketSeconds < 1) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "bucketSeconds must be a positive integer");
  }
  if (!Number.isSafeInteger(maxLifetimeSeconds) || maxLifetimeSeconds < 1) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "maxLifetimeSeconds must be a positive integer");
  }
  if (sourceExp <= nowSeconds) {
    throw new SigningValidationError("SOURCE_CREDENTIAL_EXPIRED", "source credential has expired");
  }
  if (requestedExp !== undefined && (!Number.isSafeInteger(requestedExp) || requestedExp <= nowSeconds)) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "requestedExp must be after nowSeconds");
  }
  const upperBound = Math.min(
    requestedExp ?? sourceExp,
    sourceExp,
    nowSeconds + maxLifetimeSeconds,
  );
  const clamped = Math.floor(upperBound / bucketSeconds) * bucketSeconds;
  if (clamped <= nowSeconds) {
    throw new SigningValidationError(
      "EXPIRY_CLAMPED_PAST_NOW",
      "rounded expiry is not after nowSeconds",
    );
  }
  return clamped;
}

export interface BucketRebindIssuedAtInput {
  readonly nowSeconds: number;
  readonly issuerNotBeforeSeconds: number;
  readonly bucketSeconds?: number;
}

/**
 * Buckets a re-bound credential's `iat` down without crossing the issuer key's `notBefore`.
 */
export function bucketRebindIssuedAt(input: BucketRebindIssuedAtInput): number {
  const {
    nowSeconds,
    issuerNotBeforeSeconds,
    bucketSeconds = DEFAULT_IAT_BUCKET_SECONDS,
  } = input;
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 0) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "nowSeconds must be a non-negative integer");
  }
  if (!Number.isSafeInteger(issuerNotBeforeSeconds) || issuerNotBeforeSeconds < 0) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "issuerNotBeforeSeconds must be a non-negative integer");
  }
  if (!Number.isSafeInteger(bucketSeconds) || bucketSeconds < 1) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "bucketSeconds must be a positive integer");
  }
  if (nowSeconds < issuerNotBeforeSeconds) {
    throw new SigningValidationError(
      "INVALID_TIMESTAMP",
      "nowSeconds precedes issuer key notBefore",
    );
  }
  const bucketed = Math.floor(nowSeconds / bucketSeconds) * bucketSeconds;
  return Math.max(bucketed, issuerNotBeforeSeconds);
}

export type RebindDirection = "pkh-to-key" | "key-to-pkh" | "key-to-key";
export type RebindTargetProfile = typeof EMAIL_KEY_HELD_PROFILE_ID | typeof EMAIL_HELD_PROFILE_ID;

export interface RebindOwnerApproval {
  readonly schema: typeof REBIND_OWNER_APPROVAL_SCHEMA;
  readonly ownerDid: string;
  readonly approvedTargetDids: readonly string[];
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly proofSignature: string;
}

export interface RebindTargetProofOfPossession {
  readonly type: typeof REBIND_PROOF_TYPE;
  readonly targetDid: string;
  readonly nonce: string;
  readonly audience: string;
  readonly signature: string;
}

export interface WitnessRebindChallengeRequest {
  readonly direction: RebindDirection;
  readonly sourceCredentialHash: string;
  readonly targetDid: string;
  readonly audience: string;
}

export interface WitnessRebindChallengeResponse {
  readonly nonce: string;
  readonly audience: string;
  readonly expiresAt: number;
}

export interface BuildWitnessRebindRequestInput {
  readonly direction: RebindDirection;
  readonly sourceProfile: RebindTargetProfile;
  readonly targetProfile: RebindTargetProfile;
  readonly sourceCredential: string;
  readonly sourceCredentialHash?: string;
  readonly sourceExp: number;
  readonly requestedExp?: number;
  readonly nowSeconds: number;
  readonly bucketSeconds?: number;
  readonly maxLifetimeSeconds?: number;
  readonly targetDid: string;
  readonly targetJwk?: SigningEd25519PublicJwk;
  readonly challengeNonce: string;
  readonly audience: string;
  readonly ownerApproval: RebindOwnerApproval;
  readonly targetProofOfPossession: RebindTargetProofOfPossession;
  readonly appAlias?: string;
}

export interface WitnessRebindRequest {
  readonly schema: typeof REBIND_REQUEST_SCHEMA;
  readonly direction: RebindDirection;
  readonly sourceProfile: RebindTargetProfile;
  readonly targetProfile: RebindTargetProfile;
  readonly sourceCredential: string;
  readonly sourceCredentialHash: string;
  readonly sourceExp: number;
  readonly targetDid: string;
  readonly targetJwk?: SigningEd25519PublicJwk;
  readonly requestedExp: number;
  readonly challengeNonce: string;
  readonly audience: string;
  readonly ownerApproval: RebindOwnerApproval;
  readonly targetProofOfPossession: RebindTargetProofOfPossession;
  readonly appAlias?: string;
}

export interface WitnessRebindResponse {
  readonly schema: typeof REBIND_RESPONSE_SCHEMA;
  readonly direction: RebindDirection;
  readonly profile: RebindTargetProfile;
  readonly profileVersion: 1;
  readonly vct: string;
  readonly targetDid: string;
  readonly targetJwk?: SigningEd25519PublicJwk;
  readonly sdJwt: string;
  readonly credentialId: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly mailboxVerifiedAt: number;
  readonly remainingRebinds?: number;
  readonly appAlias?: string;
}

export interface ExpectedWitnessRebindResponse {
  readonly direction: RebindDirection;
  readonly targetProfile: RebindTargetProfile;
  readonly targetDid: string;
  readonly sourceExp: number;
  readonly issuerNotBeforeSeconds: number;
}

export interface RebindBatchRenewalTarget {
  readonly appAlias: string;
  readonly keyPath: string;
  readonly targetDid: string;
  readonly targetJwk: SigningEd25519PublicJwk;
  readonly targetProofOfPossession: RebindTargetProofOfPossession;
}

export interface RebindBatchRenewalRequest {
  readonly schema: typeof REBIND_BATCH_APPROVAL_SCHEMA;
  readonly ownerDid: string;
  readonly rootCredentialHash: string;
  readonly rootExp: number;
  readonly requestedExp: number;
  readonly targets: readonly RebindBatchRenewalTarget[];
  readonly ownerApproval: RebindOwnerApproval;
}

function validateSdJwtWithoutKb(sdJwt: unknown, label: string, errCode: SigningValidationErrorCode): string {
  if (typeof sdJwt !== "string" || sdJwt.length === 0 || !isAscii(sdJwt)) {
    throw new SigningValidationError(errCode, `${label} must be a non-empty ASCII SD-JWT`);
  }
  const parts = sdJwt.split("~");
  if (parts.length < 2 || parts[parts.length - 1] !== "") {
    throw new SigningValidationError(errCode, `${label} must end with ~ and omit any kb+jwt`);
  }
  return sdJwt;
}

function computeCredentialHash(sdJwt: string): string {
  const ascii = new Uint8Array(sdJwt.length);
  for (let i = 0; i < sdJwt.length; i += 1) ascii[i] = sdJwt.charCodeAt(i);
  return encodeBase64UrlBytes(sha256(ascii));
}

function assertDirectionMatchesProfiles(
  direction: RebindDirection,
  sourceProfile: RebindTargetProfile,
  targetProfile: RebindTargetProfile,
): void {
  const expected: Record<RebindDirection, [RebindTargetProfile, RebindTargetProfile]> = {
    "pkh-to-key": [EMAIL_HELD_PROFILE_ID, EMAIL_KEY_HELD_PROFILE_ID],
    "key-to-pkh": [EMAIL_KEY_HELD_PROFILE_ID, EMAIL_HELD_PROFILE_ID],
    "key-to-key": [EMAIL_KEY_HELD_PROFILE_ID, EMAIL_KEY_HELD_PROFILE_ID],
  };
  const pair = expected[direction];
  if (!pair || sourceProfile !== pair[0] || targetProfile !== pair[1]) {
    throw new SigningValidationError(
      "INVALID_REBIND_REQUEST",
      `direction ${direction} does not match profiles ${sourceProfile} -> ${targetProfile}`,
    );
  }
}

function validateOwnerApproval(
  approval: unknown,
  requiredTargets: readonly string[],
  nowSeconds: number,
  errCode: SigningValidationErrorCode,
): RebindOwnerApproval {
  if (!isPlainObject(approval)) {
    throw new SigningValidationError(errCode, "ownerApproval must be an object");
  }
  if (approval.schema !== REBIND_OWNER_APPROVAL_SCHEMA) {
    throw new SigningValidationError(errCode, "ownerApproval schema mismatch");
  }
  if (typeof approval.ownerDid !== "string") {
    throw new SigningValidationError(errCode, "ownerApproval.ownerDid must be a canonical DID");
  }
  try {
    assertCanonicalSigningOwner(approval.ownerDid);
  } catch (error) {
    throw new SigningValidationError(errCode, error instanceof Error ? error.message : "invalid ownerDid");
  }
  if (!Array.isArray(approval.approvedTargetDids) || approval.approvedTargetDids.length === 0) {
    throw new SigningValidationError(errCode, "ownerApproval.approvedTargetDids must be non-empty");
  }
  for (const target of approval.approvedTargetDids) {
    if (typeof target !== "string" || target.length === 0) {
      throw new SigningValidationError(errCode, "ownerApproval.approvedTargetDids entries must be strings");
    }
  }
  for (const requiredTarget of requiredTargets) {
    if (!approval.approvedTargetDids.includes(requiredTarget)) {
      throw new SigningValidationError(
        errCode,
        `ownerApproval must explicitly authorize target ${requiredTarget}`,
      );
    }
  }
  if (
    typeof approval.issuedAt !== "number" ||
    !Number.isSafeInteger(approval.issuedAt) ||
    typeof approval.expiresAt !== "number" ||
    !Number.isSafeInteger(approval.expiresAt) ||
    approval.expiresAt <= approval.issuedAt ||
    approval.expiresAt <= nowSeconds
  ) {
    throw new SigningValidationError(errCode, "ownerApproval validity window is invalid or expired");
  }
  if (typeof approval.proofSignature !== "string" || approval.proofSignature.length === 0) {
    throw new SigningValidationError(errCode, "ownerApproval.proofSignature is required");
  }
  return Object.freeze({
    schema: REBIND_OWNER_APPROVAL_SCHEMA,
    ownerDid: approval.ownerDid,
    approvedTargetDids: Object.freeze([...(approval.approvedTargetDids as string[])]),
    issuedAt: approval.issuedAt,
    expiresAt: approval.expiresAt,
    proofSignature: approval.proofSignature,
  });
}

function validateTargetPop(
  pop: unknown,
  expectedTargetDid: string,
  expectedNonce: string | undefined,
  expectedAudience: string | undefined,
  errCode: SigningValidationErrorCode,
): RebindTargetProofOfPossession {
  if (!isPlainObject(pop)) {
    throw new SigningValidationError(errCode, "targetProofOfPossession must be an object");
  }
  if (pop.type !== REBIND_PROOF_TYPE) {
    throw new SigningValidationError(errCode, `targetProofOfPossession.type must be ${REBIND_PROOF_TYPE}`);
  }
  if (pop.targetDid !== expectedTargetDid) {
    throw new SigningValidationError(errCode, "targetProofOfPossession.targetDid mismatch");
  }
  if (typeof pop.nonce !== "string" || !NONCE_RE.test(pop.nonce)) {
    throw new SigningValidationError(errCode, "targetProofOfPossession.nonce must be at least 22 base62 characters");
  }
  if (expectedNonce !== undefined && pop.nonce !== expectedNonce) {
    throw new SigningValidationError(errCode, "targetProofOfPossession.nonce does not match challengeNonce");
  }
  const cleanAudience = parseCanonicalHttpsOrigin(pop.audience, "targetProofOfPossession.audience");
  if (expectedAudience !== undefined && cleanAudience !== expectedAudience) {
    throw new SigningValidationError(errCode, "targetProofOfPossession.audience mismatch");
  }
  if (typeof pop.signature !== "string" || pop.signature.length === 0) {
    throw new SigningValidationError(errCode, "targetProofOfPossession.signature is required");
  }
  return Object.freeze({
    type: REBIND_PROOF_TYPE,
    targetDid: expectedTargetDid,
    nonce: pop.nonce,
    audience: cleanAudience,
    signature: pop.signature,
  });
}

/**
 * Builds and validates a D2 witness re-bind request (`did:pkh` <-> `did:key` or `did:key` -> `did:key`)
 * with upfront Principle #22 `exp` clamping, exact target approval, and target PoP binding.
 */
export function buildWitnessRebindRequest(input: BuildWitnessRebindRequestInput): WitnessRebindRequest {
  assertDirectionMatchesProfiles(input.direction, input.sourceProfile, input.targetProfile);
  const sourceCredential = validateSdJwtWithoutKb(
    input.sourceCredential,
    "sourceCredential",
    "INVALID_REBIND_REQUEST",
  );
  const sourceCredentialHash = computeCredentialHash(sourceCredential);
  if (input.sourceCredentialHash !== undefined && input.sourceCredentialHash !== sourceCredentialHash) {
    throw new SigningValidationError(
      "INVALID_REBIND_REQUEST",
      "sourceCredentialHash does not match SHA-256 of sourceCredential",
    );
  }
  if (typeof input.challengeNonce !== "string" || !NONCE_RE.test(input.challengeNonce)) {
    throw new SigningValidationError("INVALID_REBIND_REQUEST", "challengeNonce must be at least 22 base62 characters");
  }
  const audience = parseCanonicalHttpsOrigin(input.audience, "audience");

  let targetJwk: SigningEd25519PublicJwk | undefined;
  if (input.targetProfile === EMAIL_KEY_HELD_PROFILE_ID) {
    const parsedTarget = parseSigningDidKey(input.targetDid);
    if (!parsedTarget) {
      throw new SigningValidationError("INVALID_REBIND_REQUEST", "targetDid must be a canonical Ed25519 did:key");
    }
    if (input.targetJwk !== undefined) {
      const parsedJwk = parseSigningEd25519Jwk(input.targetJwk);
      if (!parsedJwk || parsedJwk.did !== parsedTarget.did) {
        throw new SigningValidationError("INVALID_REBIND_REQUEST", "targetJwk must match targetDid");
      }
      targetJwk = parsedJwk.jwk;
    } else {
      targetJwk = parsedTarget.jwk;
    }
  } else {
    try {
      assertCanonicalSigningOwner(input.targetDid);
    } catch (error) {
      throw new SigningValidationError("INVALID_REBIND_REQUEST", error instanceof Error ? error.message : "invalid targetDid");
    }
    if (!input.targetDid.startsWith("did:pkh:eip155:1:")) {
      throw new SigningValidationError("INVALID_REBIND_REQUEST", "targetDid must be a chain-1 did:pkh:eip155 account");
    }
    if (input.targetJwk !== undefined) {
      throw new SigningValidationError("INVALID_REBIND_REQUEST", "targetJwk must be omitted for account-pkh targetProfile");
    }
  }

  const requestedExp = clampRebindExpiryDown({
    sourceExp: input.sourceExp,
    requestedExp: input.requestedExp,
    nowSeconds: input.nowSeconds,
    bucketSeconds: input.bucketSeconds,
    maxLifetimeSeconds: input.maxLifetimeSeconds,
  });

  const ownerApproval = validateOwnerApproval(
    input.ownerApproval,
    [input.targetDid],
    input.nowSeconds,
    "INVALID_REBIND_REQUEST",
  );
  const targetProofOfPossession = validateTargetPop(
    input.targetProofOfPossession,
    input.targetDid,
    input.challengeNonce,
    audience,
    "INVALID_REBIND_REQUEST",
  );
  const appAlias = input.appAlias !== undefined ? assertOpaqueAppAlias(input.appAlias) : undefined;

  return {
    schema: REBIND_REQUEST_SCHEMA,
    direction: input.direction,
    sourceProfile: input.sourceProfile,
    targetProfile: input.targetProfile,
    sourceCredential,
    sourceCredentialHash,
    sourceExp: input.sourceExp,
    targetDid: input.targetDid,
    ...(targetJwk !== undefined ? { targetJwk } : {}),
    requestedExp,
    challengeNonce: input.challengeNonce,
    audience,
    ownerApproval,
    targetProofOfPossession,
    ...(appAlias !== undefined ? { appAlias } : {}),
  };
}

/** Validates a witness re-bind response against source expiry, issuer `notBefore`, and target key rules. */
export function validateWitnessRebindResponse(
  raw: unknown,
  expected: ExpectedWitnessRebindResponse,
): WitnessRebindResponse {
  if (!isPlainObject(raw)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response must be an object");
  }
  if (raw.schema !== REBIND_RESPONSE_SCHEMA) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response schema mismatch");
  }
  if (raw.direction !== expected.direction) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response direction mismatch");
  }
  if (raw.profile !== expected.targetProfile || raw.profileVersion !== 1 || raw.vct !== EMAIL_CREDENTIAL_VCT) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response profile or vct mismatch");
  }
  if (raw.targetDid !== expected.targetDid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response targetDid mismatch");
  }
  let targetJwk: SigningEd25519PublicJwk | undefined;
  if (expected.targetProfile === EMAIL_KEY_HELD_PROFILE_ID) {
    const parsedTarget = parseSigningDidKey(expected.targetDid);
    const parsedJwk = parseSigningEd25519Jwk(raw.targetJwk);
    if (!parsedTarget || !parsedJwk || parsedJwk.did !== parsedTarget.did) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response targetJwk does not match targetDid");
    }
    targetJwk = parsedJwk.jwk;
  } else if (raw.targetJwk !== undefined) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "targetJwk must be omitted for account-pkh response");
  }

  const sdJwt = validateSdJwtWithoutKb(raw.sdJwt, "sdJwt", "INVALID_REBIND_RESPONSE");
  if (typeof raw.credentialId !== "string" || !UUID_V4_JTI_RE.test(raw.credentialId)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credentialId must be a lowercase urn:uuid v4");
  }
  if (
    typeof raw.issuedAt !== "number" ||
    !Number.isSafeInteger(raw.issuedAt) ||
    typeof raw.expiresAt !== "number" ||
    !Number.isSafeInteger(raw.expiresAt) ||
    typeof raw.mailboxVerifiedAt !== "number" ||
    !Number.isSafeInteger(raw.mailboxVerifiedAt)
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "timestamps must be safe integers");
  }
  if (raw.expiresAt > expected.sourceExp) {
    throw new SigningValidationError(
      "INVALID_REBIND_RESPONSE",
      "re-bound expiresAt must not exceed sourceExp",
    );
  }
  if (raw.issuedAt < expected.issuerNotBeforeSeconds) {
    throw new SigningValidationError(
      "INVALID_REBIND_RESPONSE",
      "re-bound issuedAt must not precede issuer notBefore",
    );
  }
  if (raw.issuedAt >= raw.expiresAt) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bound issuedAt must be before expiresAt");
  }
  if (raw.mailboxVerifiedAt > raw.issuedAt || raw.mailboxVerifiedAt <= 0) {
    throw new SigningValidationError(
      "INVALID_REBIND_RESPONSE",
      "mailboxVerifiedAt must be a positive timestamp at or before issuedAt",
    );
  }
  if (
    raw.remainingRebinds !== undefined &&
    (typeof raw.remainingRebinds !== "number" || !Number.isSafeInteger(raw.remainingRebinds) || raw.remainingRebinds < 0)
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "remainingRebinds must be a non-negative integer");
  }
  const appAlias = raw.appAlias !== undefined ? assertOpaqueAppAlias(raw.appAlias as string) : undefined;

  return {
    schema: REBIND_RESPONSE_SCHEMA,
    direction: expected.direction,
    profile: expected.targetProfile,
    profileVersion: 1,
    vct: EMAIL_CREDENTIAL_VCT,
    targetDid: expected.targetDid,
    ...(targetJwk !== undefined ? { targetJwk } : {}),
    sdJwt,
    credentialId: raw.credentialId,
    issuedAt: raw.issuedAt,
    expiresAt: raw.expiresAt,
    mailboxVerifiedAt: raw.mailboxVerifiedAt,
    ...(raw.remainingRebinds !== undefined ? { remainingRebinds: raw.remainingRebinds } : {}),
    ...(appAlias !== undefined ? { appAlias } : {}),
  };
}

/** Validates an explicit yearly batch renewal request covering active per-app paired keys. */
export function validateRebindBatchRenewalRequest(
  raw: unknown,
  nowSeconds = 0,
): RebindBatchRenewalRequest {
  if (!isPlainObject(raw)) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "batch renewal request must be an object");
  }
  if (raw.schema !== REBIND_BATCH_APPROVAL_SCHEMA) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "batch renewal schema mismatch");
  }
  if (typeof raw.ownerDid !== "string") {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "ownerDid must be a string");
  }
  try {
    assertCanonicalSigningOwner(raw.ownerDid);
  } catch (error) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", error instanceof Error ? error.message : "invalid ownerDid");
  }
  if (typeof raw.rootCredentialHash !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(raw.rootCredentialHash)) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "rootCredentialHash must be a base64url SHA-256 digest");
  }
  if (
    typeof raw.rootExp !== "number" ||
    !Number.isSafeInteger(raw.rootExp) ||
    typeof raw.requestedExp !== "number" ||
    !Number.isSafeInteger(raw.requestedExp) ||
    raw.requestedExp > raw.rootExp ||
    raw.requestedExp <= nowSeconds
  ) {
    throw new SigningValidationError(
      "INVALID_BATCH_RENEWAL",
      "requestedExp must be clamped at or below rootExp and after nowSeconds",
    );
  }
  if (!Array.isArray(raw.targets) || raw.targets.length === 0) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "targets must be a non-empty list");
  }

  const seenDids = new Set<string>();
  const seenAliases = new Set<string>();
  const seenPaths = new Set<string>();
  const validatedTargets: RebindBatchRenewalTarget[] = [];
  for (const item of raw.targets) {
    if (!isPlainObject(item)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "target entry must be an object");
    }
    const appAlias = assertOpaqueAppAlias(item.appAlias as string);
    if (typeof item.keyPath !== "string" || !KEY_PATH_RE.test(item.keyPath)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "target keyPath is invalid");
    }
    const parsedDid = parseSigningDidKey(item.targetDid);
    const parsedJwk = parseSigningEd25519Jwk(item.targetJwk);
    if (!parsedDid || !parsedJwk || parsedJwk.did !== parsedDid.did) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "targetDid and targetJwk must match a canonical did:key");
    }
    if (seenDids.has(parsedDid.did)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", `duplicate targetDid ${parsedDid.did}`);
    }
    if (seenAliases.has(appAlias)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", `duplicate appAlias ${appAlias}`);
    }
    if (seenPaths.has(item.keyPath)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", `duplicate keyPath ${item.keyPath}`);
    }
    seenDids.add(parsedDid.did);
    seenAliases.add(appAlias);
    seenPaths.add(item.keyPath);
    const pop = validateTargetPop(
      item.targetProofOfPossession,
      parsedDid.did,
      undefined,
      undefined,
      "INVALID_BATCH_RENEWAL",
    );
    validatedTargets.push(
      Object.freeze({
        appAlias,
        keyPath: item.keyPath,
        targetDid: parsedDid.did,
        targetJwk: parsedJwk.jwk,
        targetProofOfPossession: pop,
      }),
    );
  }

  const ownerApproval = validateOwnerApproval(
    raw.ownerApproval,
    validatedTargets.map((t) => t.targetDid),
    nowSeconds,
    "INVALID_BATCH_RENEWAL",
  );
  if (ownerApproval.ownerDid !== raw.ownerDid) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "ownerApproval.ownerDid must match ownerDid");
  }

  return {
    schema: REBIND_BATCH_APPROVAL_SCHEMA,
    ownerDid: raw.ownerDid,
    rootCredentialHash: raw.rootCredentialHash,
    rootExp: raw.rootExp,
    requestedExp: raw.requestedExp,
    targets: Object.freeze(validatedTargets),
    ownerApproval,
  };
}
