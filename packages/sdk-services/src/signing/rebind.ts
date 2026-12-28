/**
 * Credential re-bind types, signing caveats, upfront timestamp clamping,
 * opaque app-alias helpers, and wire-contract builders/validators for
 * `tinycloud.credentials/rebind-*`.
 */

import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3";
import { sha256 } from "@noble/hashes/sha256";
import { pkhDid } from "@tinycloud/bootstrap";
import { canonicalize, hexDecode, hexEncode, utf8Encode, type Json } from "../encryption/canonical";
import {
  assertCanonicalSigningOwner,
  decodeBase64UrlBytes,
  encodeBase64UrlBytes,
  parseSigningDidKey,
  parseSigningEd25519Jwk,
  verifyStrictEd25519,
  type SigningEd25519PublicJwk,
} from "./resource";

export const REBIND_AUDIENCE = "https://witness.credentials.org" as const;
export const REBIND_CHALLENGE_ENDPOINT = "/v1/credentials/rebind/challenge" as const;
export const REBIND_ENDPOINT = "/v1/credentials/rebind" as const;

export const REBIND_CHALLENGE_TYPE = "tinycloud.credentials/rebind-challenge/v1" as const;
export const REBIND_SOURCE_PROOF_TYPE = "tinycloud.credentials/rebind-source-proof/v1" as const;
export const REBIND_OWNER_APPROVAL_TYPE = "tinycloud.credentials/rebind-owner-approval/v1" as const;
export const REBIND_TARGET_POP_TYPE = "tinycloud.credentials/rebind-target-pop/v1" as const;
export const REBIND_RESULT_TYPE = "tinycloud.credentials/rebind-result/v1" as const;
export const REBIND_ERROR_TYPE = "tinycloud.credentials/error/v1" as const;
export const REBIND_BATCH_APPROVAL_SCHEMA = "tinycloud.credentials/rebind-batch-approval/v1" as const;

export const EMAIL_HELD_PROFILE_ID = "tinycloud.email-held/v1" as const;
export const EMAIL_KEY_HELD_PROFILE_ID = "tinycloud.email-key-held/v1" as const;
export const EMAIL_CREDENTIAL_VCT = "opencredentials.email/v1" as const;
export const ACCOUNT_BINDING_DOMAIN = "tinycloud.credentials/account-binding/v1" as const;
export const KEY_BINDING_DOMAIN = "tinycloud.credentials/key-binding/v1" as const;
export const WITNESS_ISSUER_DID = "did:web:issuer.credentials.org" as const;

export const DEFAULT_WITNESS_ORIGINS: readonly string[] = Object.freeze([
  "https://witness.credentials.org",
  "https://staging-witness.credentials.org",
  "https://dev-witness.credentials.org",
  "https://issuer.credentials.org",
  "https://credentials.org",
]);

export const REBIND_CHALLENGE_TTL_SECONDS = 300;
export const MAX_OWNER_APPROVAL_TTL_SECONDS = 900;
export const OWNER_APPROVAL_FUTURE_SKEW_SECONDS = 60;
export const MAX_TARGETS_PER_APPROVAL = 32;
export const REBIND_TIME_BUCKET_SECONDS = 3600;
export const DEFAULT_EXP_BUCKET_SECONDS = 3600;
export const DEFAULT_IAT_BUCKET_SECONDS = 3600;
export const DEFAULT_SIGNING_CAVEAT_MAX_TTL_SECONDS = 300;
export const DEFAULT_SIGNING_CAVEAT_MAX_INVOCATIONS = 100;
export const MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS = 365 * 24 * 60 * 60;
export const MAX_REBIND_PRESENTATION_CHARS = 16384;
export const REBIND_CHALLENGE_NONCE_PATTERN = /^[0-9a-f]{48}$/;

const APP_ALIAS_RE = /^[a-z][a-z0-9_-]{7,63}$/;
const BINDING_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const KEY_PATH_RE = /^[a-z0-9][a-z0-9._-]{0,63}(?:\/[a-z0-9][a-z0-9._-]{0,63}){0,7}$/;
const DISCLOSURE_POINTER_RE = /^\/[A-Za-z0-9_]+$/;
const PROFILE_OR_VCT_RE = /^[a-z0-9][a-z0-9._/-]{0,127}$/;
const SHA256_B64U_RE = /^[A-Za-z0-9_-]{43}$/;
const UUID_V4_JTI_RE = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const AUTHORITY_RE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::([1-9][0-9]{0,4}))?$/;
const EVM_HEX_RE = /0x[0-9a-f]{4,}/i;
const RAW_40_HEX_RE = /[0-9a-f]{40}/i;
const RFC3339_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;
const EMAIL_LOCAL_RE = /^[^\s@]+@[^\s@]+$/;

const RESERVED_CREDENTIAL_CLAIMS = new Set([
  "iss",
  "sub",
  "iat",
  "nbf",
  "exp",
  "jti",
  "vct",
  "profile",
  "profileVersion",
  "holderBinding",
  "status",
  "_sd_alg",
  "_sd",
  "...",
  "cnf",
]);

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

export type WitnessRebindErrorCode =
  | "UNSUPPORTED_PROFILE"
  | "INVALID_APPROVAL"
  | "APPROVAL_EXPIRED"
  | "SOURCE_EXPIRING_TOO_SOON"
  | "REBIND_OWNER_NOT_RECORDED"
  | "OWNER_MISMATCH"
  | "NONCE_REPLAYED"
  | "REBIND_LINEAGE_NOT_FOUND"
  | "REBIND_CAP_EXCEEDED"
  | "RATE_LIMITED"
  | "REBIND_STORAGE_UNAVAILABLE"
  | "ISSUER_UNREADY"
  | "TARGET_NOT_APPROVED"
  | "INVALID_OWNER"
  | "INVALID_TARGET"
  | "INVALID_AUDIENCE"
  | "INVALID_NONCE"
  | "KB_JWT_NOT_ACCEPTED"
  | "INVALID_PROOF_TYPE"
  | "SIGNATURE_REJECTED"
  | "SOURCE_EXPIRED"
  | "SOURCE_NOT_YET_VALID"
  | "MISSING_SOURCE_CLAIMS"
  | "INVALID_SOURCE_CREDENTIAL"
  | "SAME_SUBJECT"
  | "UNSUPPORTED_REBIND_DIRECTION"
  | "ISSUER_NOT_YET_VALID"
  | "ISSUER_RETIRED"
  | "MALFORMED_REQUEST"
  | "MALFORMED_JSON"
  | "MALFORMED_DIGEST";

export interface WitnessRebindError {
  readonly status: number;
  readonly type: typeof REBIND_ERROR_TYPE;
  readonly code: WitnessRebindErrorCode;
  readonly recoverable: boolean;
  readonly state: string;
  readonly message?: string;
  readonly retryAfter?: number;
}

const KNOWN_WITNESS_ERROR_CODES: Readonly<Record<string, true>> = Object.assign(
  Object.create(null) as Record<string, true>,
  {
    UNSUPPORTED_PROFILE: true,
    INVALID_APPROVAL: true,
    APPROVAL_EXPIRED: true,
    SOURCE_EXPIRING_TOO_SOON: true,
    REBIND_OWNER_NOT_RECORDED: true,
    OWNER_MISMATCH: true,
    NONCE_REPLAYED: true,
    REBIND_LINEAGE_NOT_FOUND: true,
    REBIND_CAP_EXCEEDED: true,
    RATE_LIMITED: true,
    REBIND_STORAGE_UNAVAILABLE: true,
    ISSUER_UNREADY: true,
    TARGET_NOT_APPROVED: true,
    INVALID_OWNER: true,
    INVALID_TARGET: true,
    INVALID_AUDIENCE: true,
    INVALID_NONCE: true,
    KB_JWT_NOT_ACCEPTED: true,
    INVALID_PROOF_TYPE: true,
    SIGNATURE_REJECTED: true,
    SOURCE_EXPIRED: true,
    SOURCE_NOT_YET_VALID: true,
    MISSING_SOURCE_CLAIMS: true,
    INVALID_SOURCE_CREDENTIAL: true,
    SAME_SUBJECT: true,
    UNSUPPORTED_REBIND_DIRECTION: true,
    ISSUER_NOT_YET_VALID: true,
    ISSUER_RETIRED: true,
    MALFORMED_REQUEST: true,
    MALFORMED_JSON: true,
    MALFORMED_DIGEST: true,
  } satisfies Record<WitnessRebindErrorCode, true>,
);

/** Parses a witness JSON error body (`tinycloud.credentials/error/v1`), returning `null` if not a witness error. */
export function parseWitnessRebindError(status: number, raw: unknown): WitnessRebindError | null {
  if (!isPlainObject(raw) || raw.type !== REBIND_ERROR_TYPE) return null;
  if (typeof raw.code !== "string" || KNOWN_WITNESS_ERROR_CODES[raw.code] !== true) return null;
  if (typeof raw.recoverable !== "boolean" || typeof raw.state !== "string" || raw.state.length === 0) {
    return null;
  }
  return Object.freeze({
    status,
    type: REBIND_ERROR_TYPE,
    code: raw.code as WitnessRebindErrorCode,
    recoverable: raw.recoverable,
    state: raw.state,
    ...(typeof raw.message === "string" && raw.message.length > 0 ? { message: raw.message } : {}),
    ...(typeof raw.retryAfter === "number" && Number.isSafeInteger(raw.retryAfter) && raw.retryAfter >= 0
      ? { retryAfter: raw.retryAfter }
      : {}),
  });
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

function exactKeys(record: Record<string, unknown>, expectedSortedKeys: string, errCode: SigningValidationErrorCode, label: string): void {
  if (Object.keys(record).sort().join() !== expectedSortedKeys) {
    throw new SigningValidationError(errCode, `${label} has unexpected or missing fields`);
  }
}

function isBuiltinWitnessHost(host: string): boolean {
  return host === "credentials.org" || host.endsWith(".credentials.org");
}

function decodeDidWebHostSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function extractNormalizedHost(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /[\s*]/.test(trimmed)) return null;
  if (trimmed.slice(0, 8).toLowerCase() === "did:web:") {
    const rest = trimmed.slice(8).split(/[?#/\\]/, 1)[0] ?? "";
    const firstSeg = rest.split(":", 1)[0] ?? "";
    const decodedSeg = decodeDidWebHostSegment(firstSeg);
    if (!decodedSeg) return null;
    const beforePath = decodedSeg.split(/[?#/\\]/, 1)[0] ?? "";
    const atIdx = beforePath.lastIndexOf("@");
    const hostPort = atIdx >= 0 ? beforePath.slice(atIdx + 1) : beforePath;
    const colonIdx = hostPort.lastIndexOf(":");
    const hostOnly =
      colonIdx >= 0 && /^\d+$/.test(hostPort.slice(colonIdx + 1)) ? hostPort.slice(0, colonIdx) : hostPort;
    const lower = hostOnly.toLowerCase().replace(/\.+$/, "");
    return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(lower) ? lower : null;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return null;
    }
    const lower = url.hostname.toLowerCase().replace(/\.+$/, "");
    return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(lower) ? lower : null;
  }
  if (!/[\/\\?#:\@]/.test(trimmed)) {
    const lower = trimmed.toLowerCase().replace(/\.+$/, "");
    return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(lower) ? lower : null;
  }
  return null;
}

function normalizeWitnessOriginEntry(raw: unknown): { canonicalOrigin: string | null; host: string | null } {
  if (typeof raw !== "string") return { canonicalOrigin: null, host: null };
  const trimmed = raw.trim();
  if (!trimmed) return { canonicalOrigin: null, host: null };
  const host = extractNormalizedHost(trimmed);
  if (!host) return { canonicalOrigin: null, host: null };
  let canonicalOrigin: string | null = null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.protocol === "https:") {
        const portPart = url.port && url.port !== "443" ? `:${url.port}` : "";
        const authority = `${host}${portPart}`;
        const match = AUTHORITY_RE.exec(authority);
        if (match && (match[1] === undefined || (Number(match[1]) <= 65535 && match[1] !== "443"))) {
          canonicalOrigin = `https://${authority}`;
        }
      }
    } catch {
      canonicalOrigin = null;
    }
  }
  return { canonicalOrigin, host };
}

function isWitnessAudience(audience: string, witnessOrigins?: readonly string[]): boolean {
  const trimmed = audience.trim();
  if (!trimmed || trimmed.toLowerCase().startsWith("urn:tinycloud:witness:")) {
    return true;
  }
  const candidateHost = extractNormalizedHost(trimmed);
  if (!candidateHost) return false;
  if (isBuiltinWitnessHost(candidateHost)) return true;
  const entries = witnessOrigins ? [...DEFAULT_WITNESS_ORIGINS, ...witnessOrigins] : DEFAULT_WITNESS_ORIGINS;
  for (const entry of entries) {
    const normalized = normalizeWitnessOriginEntry(entry);
    if (normalized.host !== null && normalized.host === candidateHost) {
      return true;
    }
  }
  return false;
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

/** Parses strict RFC 3339 timestamp strings into Unix integer seconds. */
export function parseRfc3339Seconds(
  value: unknown,
  label: string,
  errCode: SigningValidationErrorCode = "INVALID_TIMESTAMP",
): number {
  if (typeof value !== "string") {
    throw new SigningValidationError(errCode, `${label} must be an RFC 3339 string`);
  }
  const m = RFC3339_RE.exec(value);
  if (!m) {
    throw new SigningValidationError(errCode, `${label} must be a valid RFC 3339 timestamp`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const offset = m[8]!;
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) {
    throw new SigningValidationError(errCode, `${label} contains an out-of-range calendar field`);
  }
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new SigningValidationError(errCode, `${label} contains an invalid calendar date`);
  }
  let offsetSeconds = 0;
  if (offset !== "Z") {
    const sign = offset[0] === "+" ? 1 : -1;
    const offHour = Number(offset.slice(1, 3));
    const offMin = Number(offset.slice(4, 6));
    if (offHour > 23 || offMin > 59) {
      throw new SigningValidationError(errCode, `${label} contains an invalid timezone offset`);
    }
    offsetSeconds = sign * (offHour * 3600 + offMin * 60);
  }
  const utcSeconds = Math.floor(check.getTime() / 1000) - offsetSeconds;
  if (!Number.isSafeInteger(utcSeconds) || utcSeconds < 0) {
    throw new SigningValidationError(errCode, `${label} is outside supported timestamp bounds`);
  }
  return utcSeconds;
}

function assertCanonicalOwnerRootDid(did: unknown, errCode: SigningValidationErrorCode): string {
  if (typeof did !== "string" || !did.startsWith("did:pkh:eip155:1:")) {
    throw new SigningValidationError(errCode, "ownerRootDid must be a canonical chain-1 did:pkh:eip155 account");
  }
  try {
    return assertCanonicalSigningOwner(did);
  } catch (error) {
    throw new SigningValidationError(errCode, error instanceof Error ? error.message : "invalid ownerRootDid");
  }
}

function assertCanonicalRebindTargetDid(
  did: unknown,
  errCode: SigningValidationErrorCode,
): { kind: "pkh" | "key"; did: string; jwk?: SigningEd25519PublicJwk } {
  if (typeof did !== "string") {
    throw new SigningValidationError(errCode, "targetDid must be a string");
  }
  if (did.startsWith("did:key:")) {
    const parsed = parseSigningDidKey(did);
    if (!parsed) {
      throw new SigningValidationError(errCode, "targetDid must be a canonical Ed25519 did:key");
    }
    return { kind: "key", did: parsed.did, jwk: parsed.jwk };
  }
  if (did.startsWith("did:pkh:eip155:1:")) {
    try {
      return { kind: "pkh", did: assertCanonicalSigningOwner(did) };
    } catch (error) {
      throw new SigningValidationError(errCode, error instanceof Error ? error.message : "invalid targetDid");
    }
  }
  throw new SigningValidationError(errCode, "targetDid must be a canonical Ed25519 did:key or chain-1 did:pkh:eip155 account");
}

function hasDisallowedIdentifierFragments(value: string): boolean {
  return (
    EVM_HEX_RE.test(value) ||
    RAW_40_HEX_RE.test(value) ||
    value.includes("did:") ||
    value.includes("tinycloud:") ||
    value.includes(":") ||
    value.includes("/") ||
    value.includes("%")
  );
}

/**
 * Validates an opaque per-app alias used in app-facing compute paths and receipts.
 * Refuses any `0x...` address substring, any 40-hex run, or DID/URN fragments.
 */
export function assertOpaqueAppAlias(alias: string): string {
  if (typeof alias !== "string" || !APP_ALIAS_RE.test(alias)) {
    throw new SigningValidationError(
      "INVALID_APP_ALIAS",
      "appAlias must match ^[a-z][a-z0-9_-]{7,63}$",
    );
  }
  if (hasDisallowedIdentifierFragments(alias)) {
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

/** Validates an opaque binding identifier, refusing any `0x...` or 40-hex run or DID fragment. */
export function assertOpaqueBindingId(bindingId: string): string {
  if (typeof bindingId !== "string" || !BINDING_ID_RE.test(bindingId)) {
    throw new SigningValidationError(
      "INVALID_BINDING_ID",
      "bindingId must match ^[a-z0-9][a-z0-9._-]{0,63}$",
    );
  }
  if (hasDisallowedIdentifierFragments(bindingId)) {
    throw new SigningValidationError(
      "INVALID_BINDING_ID",
      "bindingId must be an opaque identifier without address or DID fragments",
    );
  }
  return bindingId;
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
  const cleanBindingId = assertOpaqueBindingId(bindingId);
  return `/${cleanAlias}/compute/bindings/${cleanBindingId}`;
}

/**
 * Validates a verifier audience for `tinycloud.signing/sign.kb-jwt`.
 * Requires a canonical `https://` origin and ALWAYS refuses default witness origins
 * in addition to any custom `witnessOrigins`.
 */
export function assertValidSigningAudience(
  audience: string,
  witnessOrigins?: readonly string[],
): string {
  if (typeof audience === "string" && isWitnessAudience(audience, witnessOrigins)) {
    throw new SigningValidationError(
      "WITNESS_AUDIENCE_FORBIDDEN",
      `witness audience ${audience.trim()} cannot be used as a kb+jwt signing audience`,
    );
  }
  return parseCanonicalHttpsOrigin(audience, "audience");
}

/**
 * Validates a witness audience for `tinycloud.signing/key-actions/rebind-proof`.
 * Requires a canonical `https://` origin present in {@link DEFAULT_WITNESS_ORIGINS}
 * or caller-configured `witnessOrigins`.
 */
export function assertValidWitnessAudience(
  audience: string,
  witnessOrigins?: readonly string[],
): string {
  const canonical = parseCanonicalHttpsOrigin(audience, "witnessAudience");
  const allowed = witnessOrigins
    ? [...DEFAULT_WITNESS_ORIGINS, ...witnessOrigins]
    : DEFAULT_WITNESS_ORIGINS;
  for (const witness of allowed) {
    const normalized = normalizeWitnessOriginEntry(witness);
    if (normalized.canonicalOrigin !== null && normalized.canonicalOrigin === canonical) {
      return canonical;
    }
  }
  throw new SigningValidationError(
    "INVALID_AUDIENCE",
    `witnessAudience ${canonical} is not a configured or built-in witness origin`,
  );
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

export type RebindTargetProfile = typeof EMAIL_KEY_HELD_PROFILE_ID | typeof EMAIL_HELD_PROFILE_ID;
export type RebindProofAlg = "EIP191" | "EdDSA";

export interface RebindOwnerApprovalPayload {
  readonly type: typeof REBIND_OWNER_APPROVAL_TYPE;
  readonly audience: string;
  readonly ownerRootDid: string;
  readonly sourceDid: string;
  readonly sourceCredentialHash: string;
  readonly allowedTargetDids: readonly string[];
  readonly issuedAt: number;
  readonly expiresAt: number;
}

export interface RebindOwnerApproval {
  readonly payload: RebindOwnerApprovalPayload;
  readonly alg: "EIP191";
  readonly signature: string;
}

export interface RebindSourceProofPayload {
  readonly type: typeof REBIND_SOURCE_PROOF_TYPE;
  readonly audience: string;
  readonly nonce: string;
  readonly ownerRootDid: string;
  readonly sourceCredentialHash: string;
  readonly sourceDid: string;
  readonly sourceProfile: RebindTargetProfile;
  readonly targetDid: string;
  readonly targetProfile: RebindTargetProfile;
}

export interface RebindTargetPopPayload {
  readonly type: typeof REBIND_TARGET_POP_TYPE;
  readonly audience: string;
  readonly nonce: string;
  readonly ownerRootDid: string;
  readonly sourceCredentialHash: string;
  readonly targetDid: string;
  readonly targetProfile: RebindTargetProfile;
}

export interface WitnessRebindSourceProof {
  readonly proofType: typeof REBIND_SOURCE_PROOF_TYPE;
  readonly alg: RebindProofAlg;
  readonly signature: string;
}

export interface WitnessRebindTargetProof {
  readonly proofType: typeof REBIND_TARGET_POP_TYPE;
  readonly alg: RebindProofAlg;
  readonly signature: string;
}

export interface BuildWitnessRebindChallengeRequestInput {
  readonly sourceCredential?: string;
  readonly sourceCredentialHash?: string;
  readonly targetDid: string;
  readonly ownerRootDid: string;
}

export interface WitnessRebindChallengeRequest {
  readonly sourceCredentialHash: string;
  readonly targetDid: string;
  readonly ownerRootDid: string;
}

export interface ExpectedWitnessRebindChallengeResponse {
  readonly sourceCredentialHash: string;
  readonly targetDid: string;
  readonly ownerRootDid: string;
  readonly audience?: string;
  readonly nowSeconds: number;
  readonly maxTtlSeconds?: number;
}

export interface WitnessRebindChallengeResponse {
  readonly type: typeof REBIND_CHALLENGE_TYPE;
  readonly nonce: string;
  readonly audience: string;
  readonly sourceCredentialHash: string;
  readonly targetDid: string;
  readonly ownerRootDid: string;
  readonly expiresAt: string;
  readonly expiresAtSeconds: number;
}

export interface BuildWitnessRebindRequestInput {
  readonly nonce: string;
  readonly audience?: string;
  readonly sourceCredential: string;
  readonly sourceCredentialHash?: string;
  readonly targetDid: string;
  readonly ownerRootDid: string;
  readonly sourceProof: WitnessRebindSourceProof;
  readonly ownerApproval: RebindOwnerApproval;
  readonly targetProof: WitnessRebindTargetProof;
  readonly nowSeconds: number;
}

export interface WitnessRebindRequest {
  readonly nonce: string;
  readonly audience: string;
  readonly sourceCredential: string;
  readonly targetDid: string;
  readonly ownerRootDid: string;
  readonly sourceProof: WitnessRebindSourceProof;
  readonly ownerApproval: RebindOwnerApproval;
  readonly targetProof: WitnessRebindTargetProof;
}

export interface WitnessRebindValidity {
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly originalVerifiedAt: string;
}

export interface WitnessRebindHolderBinding {
  readonly did: string;
  readonly signingDomain: typeof ACCOUNT_BINDING_DOMAIN | typeof KEY_BINDING_DOMAIN;
}

export interface WitnessRebindResponse {
  readonly type: typeof REBIND_RESULT_TYPE;
  readonly format: "vc+sd-jwt";
  readonly profile: RebindTargetProfile;
  readonly profileVersion: 1;
  readonly issuer: string;
  readonly issuerKid: string;
  readonly subject: string;
  readonly holderBinding: WitnessRebindHolderBinding;
  readonly validity: WitnessRebindValidity;
  readonly credential: string;
  readonly credentialDigest: string;
}

export interface WitnessRebindIssuerKeyExpectation {
  readonly issuerDid: string;
  readonly issuerKid: string;
  readonly publicKey: Uint8Array;
  readonly notBeforeSeconds: number;
  readonly retiredAtSeconds?: number | null;
  readonly notAfterSeconds?: number | null;
}

export interface VerifiedReboundCredentialSummary {
  readonly issuer: string;
  readonly subject: string;
  readonly holderJwk?: SigningEd25519PublicJwk;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
  readonly credentialId: string;
  readonly profile: string;
  readonly profileVersion: number;
  readonly vct: string;
  readonly claims: Record<string, Json>;
}

export interface ExpectedWitnessRebindResponse {
  readonly targetProfile: RebindTargetProfile;
  readonly targetDid: string;
  readonly sourceExp: number;
  readonly nowSeconds: number;
  readonly issuerNotBeforeSeconds: number;
  readonly bucketSeconds?: number;
  readonly issuerDid?: string;
  readonly issuerKid?: string;
  /**
   * The one issuer key that counts at `nowSeconds`. An issuer may replace its key and keep the kid, so look the key up for each
   * call instead of keeping it: `credentialsOrgKeyAt` in `@tinycloud/sdk-core`, or pass `verifyCredential`.
   */
  readonly issuerKey?: WitnessRebindIssuerKeyExpectation;
  readonly verifyCredential?: (sdJwt: string) => VerifiedReboundCredentialSummary;
}

export interface VerifiedWitnessRebindResponse extends WitnessRebindResponse {
  readonly credentialId: string;
  readonly issuedAtSeconds: number;
  readonly expiresAtSeconds: number;
  readonly originalVerifiedAtSeconds: number;
  readonly claims: Record<string, Json>;
  readonly holderJwk?: SigningEd25519PublicJwk;
}

export interface RebindBatchRenewalTarget {
  readonly appAlias: string;
  readonly keyPath: string;
  readonly targetDid: string;
  readonly targetJwk: SigningEd25519PublicJwk;
  readonly challengeNonce: string;
  readonly targetProof: {
    readonly proofType: typeof REBIND_TARGET_POP_TYPE;
    readonly alg: "EdDSA";
    readonly signature: string;
  };
}

export interface ValidateRebindBatchRenewalOptions {
  readonly nowSeconds: number;
  readonly audience: string;
}

export interface RebindBatchRenewalRequest {
  readonly schema: typeof REBIND_BATCH_APPROVAL_SCHEMA;
  readonly ownerRootDid: string;
  readonly rootCredentialHash: string;
  readonly rootExp: number;
  readonly requestedExp: number;
  readonly audience: string;
  readonly targets: readonly RebindBatchRenewalTarget[];
  readonly ownerApproval: RebindOwnerApproval;
}

function validateSdJwtWithoutKb(sdJwt: unknown, label: string, errCode: SigningValidationErrorCode): string {
  if (typeof sdJwt !== "string" || sdJwt.length === 0 || !isAscii(sdJwt)) {
    throw new SigningValidationError(errCode, `${label} must be a non-empty ASCII SD-JWT`);
  }
  if (sdJwt.length > MAX_REBIND_PRESENTATION_CHARS) {
    throw new SigningValidationError(errCode, `${label} exceeds maximum SD-JWT length`);
  }
  const parts = sdJwt.split("~");
  if (parts.length < 2 || parts[parts.length - 1] !== "") {
    throw new SigningValidationError(errCode, `${label} must end with ~ and omit any kb+jwt`);
  }
  if (parts.slice(1, -1).some((d) => d.length === 0)) {
    throw new SigningValidationError(errCode, `${label} contains an empty disclosure`);
  }
  return sdJwt;
}

/** Computes the canonical SHA-256 base64url digest over an ASCII SD-JWT (without trailing `kb+jwt`). */
export function computeRebindCredentialHash(sdJwtWithoutKb: string): string {
  validateSdJwtWithoutKb(sdJwtWithoutKb, "sdJwtWithoutKb", "INVALID_REBIND_REQUEST");
  return encodeBase64UrlBytes(sha256(utf8Encode(sdJwtWithoutKb)));
}

function assertSha256B64u(value: unknown, label: string, errCode: SigningValidationErrorCode): string {
  if (typeof value !== "string" || !SHA256_B64U_RE.test(value)) {
    throw new SigningValidationError(errCode, `${label} must be a 43-character base64url SHA-256 digest`);
  }
  const decoded = decodeBase64UrlBytes(value);
  if (!decoded || decoded.length !== 32) {
    throw new SigningValidationError(errCode, `${label} must decode to 32 bytes`);
  }
  return value;
}

/** Builds the canonical re-bind signing string `type || 0x00 || canonical JSON` (sorted keys, no whitespace). */
export function buildRebindSigningInput(type: string, payload: Json): string {
  return `${type}\u0000${canonicalize(payload)}`;
}

/** UTF-8 bytes of `buildRebindSigningInput(type, payload)`. */
export function buildRebindSigningInputBytes(type: string, payload: Json): Uint8Array {
  return utf8Encode(buildRebindSigningInput(type, payload));
}

export function buildRebindOwnerApprovalSigningInput(payload: RebindOwnerApprovalPayload): string {
  return buildRebindSigningInput(REBIND_OWNER_APPROVAL_TYPE, {
    type: payload.type,
    audience: payload.audience,
    ownerRootDid: payload.ownerRootDid,
    sourceDid: payload.sourceDid,
    sourceCredentialHash: payload.sourceCredentialHash,
    allowedTargetDids: [...payload.allowedTargetDids],
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
  });
}

export function buildRebindSourceProofSigningInput(payload: RebindSourceProofPayload): string {
  return buildRebindSigningInput(REBIND_SOURCE_PROOF_TYPE, {
    type: payload.type,
    audience: payload.audience,
    nonce: payload.nonce,
    ownerRootDid: payload.ownerRootDid,
    sourceCredentialHash: payload.sourceCredentialHash,
    sourceDid: payload.sourceDid,
    sourceProfile: payload.sourceProfile,
    targetDid: payload.targetDid,
    targetProfile: payload.targetProfile,
  });
}

export function buildRebindTargetPopSigningInput(payload: RebindTargetPopPayload): string {
  return buildRebindSigningInput(REBIND_TARGET_POP_TYPE, {
    type: payload.type,
    audience: payload.audience,
    nonce: payload.nonce,
    ownerRootDid: payload.ownerRootDid,
    sourceCredentialHash: payload.sourceCredentialHash,
    targetDid: payload.targetDid,
    targetProfile: payload.targetProfile,
  });
}

/** Verifies an EIP-191 `personal_sign` hex signature over `signingInput` against a canonical chain-1 `did:pkh`. */
export function verifyRebindEip191Signature(
  signingInput: string | Uint8Array,
  signatureHex: string,
  expectedPkhDid: string,
): boolean {
  if (
    typeof signatureHex !== "string" ||
    signatureHex.includes(".") ||
    !/^0x[0-9a-fA-F]{130}$/.test(signatureHex)
  ) {
    return false;
  }
  const body = typeof signingInput === "string" ? utf8Encode(signingInput) : signingInput;
  const sigBytes = hexDecode(signatureHex.slice(2));
  const v = sigBytes[64]!;
  const recovery = v >= 27 ? v - 27 : v;
  if (recovery !== 0 && recovery !== 1) return false;
  try {
    const prefix = utf8Encode(`\x19Ethereum Signed Message:\n${body.length}`);
    const message = new Uint8Array(prefix.length + body.length);
    message.set(prefix, 0);
    message.set(body, prefix.length);
    const digest = keccak_256(message);
    const publicKey = secp256k1.Signature.fromCompact(sigBytes.subarray(0, 64))
      .addRecoveryBit(recovery)
      .recoverPublicKey(digest)
      .toRawBytes(false);
    const address = `0x${hexEncode(keccak_256(publicKey.subarray(1)).subarray(12))}`;
    return pkhDid(address, 1) === expectedPkhDid;
  } catch {
    return false;
  }
}

/** Verifies a strict RFC 8032 Ed25519 base64url signature over `signingInput` against a canonical `did:key`. */
export function verifyRebindEd25519Signature(
  signingInput: string | Uint8Array,
  signatureB64Url: string,
  expectedDidKey: string,
): boolean {
  if (typeof signatureB64Url !== "string" || signatureB64Url.includes(".")) return false;
  const parsedKey = parseSigningDidKey(expectedDidKey);
  const sig = decodeBase64UrlBytes(signatureB64Url);
  if (!parsedKey || !sig || sig.length !== 64) return false;
  const body = typeof signingInput === "string" ? utf8Encode(signingInput) : signingInput;
  return verifyStrictEd25519(sig, body, parsedKey.publicKey);
}

function decodeJwtObjectSegment(
  segment: string,
  errCode: SigningValidationErrorCode,
  label: string,
): Record<string, unknown> {
  const raw = decodeBase64UrlBytes(segment);
  if (!raw) {
    throw new SigningValidationError(errCode, `${label} is not valid unpadded base64url`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    throw new SigningValidationError(errCode, `${label} is not valid UTF-8 JSON`);
  }
  if (!isPlainObject(parsed)) {
    throw new SigningValidationError(errCode, `${label} must be a JSON object`);
  }
  return parsed;
}

function parseSdJwtStructure(
  sdJwtWithoutKb: string,
  errCode: SigningValidationErrorCode,
  label: string,
): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  headerB64: string;
  payloadB64: string;
  sigB64: string;
  disclosures: string[];
} {
  validateSdJwtWithoutKb(sdJwtWithoutKb, label, errCode);
  const parts = sdJwtWithoutKb.split("~");
  const jwt = parts[0]!;
  const segments = jwt.split(".");
  if (segments.length !== 3 || segments.some((s) => s.length === 0)) {
    throw new SigningValidationError(errCode, `${label} JWT must have three non-empty segments`);
  }
  const [headerB64, payloadB64, sigB64] = segments as [string, string, string];
  const header = decodeJwtObjectSegment(headerB64, errCode, `${label} header`);
  const payload = decodeJwtObjectSegment(payloadB64, errCode, `${label} payload`);
  if (!decodeBase64UrlBytes(sigB64)) {
    throw new SigningValidationError(errCode, `${label} signature is not valid base64url`);
  }
  return {
    header,
    payload,
    headerB64,
    payloadB64,
    sigB64,
    disclosures: parts.slice(1, -1),
  };
}

function validateOwnerApproval(
  approval: unknown,
  opts: {
    expectedAudience: string;
    expectedOwnerRootDid: string;
    expectedSourceDid: string;
    expectedSourceCredentialHash: string;
    requiredTargets: readonly string[];
    requireExactTargets: boolean;
    nowSeconds: number;
    errCode: SigningValidationErrorCode;
  },
): RebindOwnerApproval {
  const {
    expectedAudience,
    expectedOwnerRootDid,
    expectedSourceDid,
    expectedSourceCredentialHash,
    requiredTargets,
    requireExactTargets,
    nowSeconds,
    errCode,
  } = opts;
  if (!isPlainObject(approval)) {
    throw new SigningValidationError(errCode, "ownerApproval must be an object");
  }
  exactKeys(approval, "alg,payload,signature", errCode, "ownerApproval");
  if (approval.alg !== "EIP191") {
    throw new SigningValidationError(errCode, "ownerApproval.alg must be EIP191");
  }
  if (typeof approval.signature !== "string" || approval.signature.length === 0) {
    throw new SigningValidationError(errCode, "ownerApproval.signature is required");
  }
  if (!isPlainObject(approval.payload)) {
    throw new SigningValidationError(errCode, "ownerApproval.payload must be an object");
  }
  const payload = approval.payload;
  exactKeys(
    payload,
    "allowedTargetDids,audience,expiresAt,issuedAt,ownerRootDid,sourceCredentialHash,sourceDid,type",
    errCode,
    "ownerApproval.payload",
  );
  if (payload.type !== REBIND_OWNER_APPROVAL_TYPE) {
    throw new SigningValidationError(errCode, "ownerApproval.payload.type mismatch");
  }
  const payloadAudience = parseCanonicalHttpsOrigin(payload.audience, "ownerApproval.payload.audience");
  if (payloadAudience !== expectedAudience) {
    throw new SigningValidationError(errCode, "ownerApproval.payload.audience mismatch");
  }
  const payloadOwner = assertCanonicalOwnerRootDid(payload.ownerRootDid, errCode);
  if (payloadOwner !== expectedOwnerRootDid) {
    throw new SigningValidationError(errCode, "ownerApproval.payload.ownerRootDid mismatch");
  }
  if (payload.sourceDid !== expectedSourceDid) {
    throw new SigningValidationError(errCode, "ownerApproval.payload.sourceDid mismatch");
  }
  if (payload.sourceCredentialHash !== expectedSourceCredentialHash) {
    throw new SigningValidationError(errCode, "ownerApproval.payload.sourceCredentialHash mismatch");
  }
  if (
    !Array.isArray(payload.allowedTargetDids) ||
    payload.allowedTargetDids.length === 0 ||
    payload.allowedTargetDids.length > MAX_TARGETS_PER_APPROVAL
  ) {
    throw new SigningValidationError(
      errCode,
      `ownerApproval.payload.allowedTargetDids must contain 1 to ${MAX_TARGETS_PER_APPROVAL} entries`,
    );
  }
  const seenTargets = new Set<string>();
  const cleanTargets: string[] = [];
  for (const item of payload.allowedTargetDids) {
    const parsedTarget = assertCanonicalRebindTargetDid(item, errCode);
    if (parsedTarget.kind === "pkh" && parsedTarget.did !== expectedOwnerRootDid) {
      throw new SigningValidationError(errCode, "ownerApproval cannot target a different wallet owner");
    }
    if (seenTargets.has(parsedTarget.did)) {
      throw new SigningValidationError(errCode, "ownerApproval.payload.allowedTargetDids must be unique");
    }
    seenTargets.add(parsedTarget.did);
    cleanTargets.push(parsedTarget.did);
  }
  for (const requiredTarget of requiredTargets) {
    if (!seenTargets.has(requiredTarget)) {
      throw new SigningValidationError(errCode, "ownerApproval does not authorize requested target");
    }
  }
  if (requireExactTargets && cleanTargets.length !== requiredTargets.length) {
    throw new SigningValidationError(errCode, "ownerApproval.allowedTargetDids must match batch targets exactly");
  }
  if (
    typeof payload.issuedAt !== "number" ||
    !Number.isSafeInteger(payload.issuedAt) ||
    typeof payload.expiresAt !== "number" ||
    !Number.isSafeInteger(payload.expiresAt) ||
    payload.issuedAt <= 0 ||
    payload.expiresAt <= payload.issuedAt
  ) {
    throw new SigningValidationError(errCode, "ownerApproval timestamps are invalid");
  }
  const ttl = payload.expiresAt - payload.issuedAt;
  if (ttl <= 0 || ttl > MAX_OWNER_APPROVAL_TTL_SECONDS) {
    throw new SigningValidationError(
      errCode,
      `ownerApproval TTL must not exceed ${MAX_OWNER_APPROVAL_TTL_SECONDS}s`,
    );
  }
  if (payload.issuedAt > nowSeconds + OWNER_APPROVAL_FUTURE_SKEW_SECONDS) {
    throw new SigningValidationError(
      errCode,
      `ownerApproval issuedAt exceeds +${OWNER_APPROVAL_FUTURE_SKEW_SECONDS}s skew limit`,
    );
  }
  if (nowSeconds >= payload.expiresAt) {
    throw new SigningValidationError(errCode, "ownerApproval has expired");
  }

  const normalizedPayload: RebindOwnerApprovalPayload = Object.freeze({
    type: REBIND_OWNER_APPROVAL_TYPE,
    audience: payloadAudience,
    ownerRootDid: payloadOwner,
    sourceDid: expectedSourceDid,
    sourceCredentialHash: expectedSourceCredentialHash,
    allowedTargetDids: Object.freeze(cleanTargets),
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
  });
  const signingInput = buildRebindOwnerApprovalSigningInput(normalizedPayload);
  if (!verifyRebindEip191Signature(signingInput, approval.signature, expectedOwnerRootDid)) {
    throw new SigningValidationError(errCode, "ownerApproval EIP-191 signature verification failed");
  }
  return Object.freeze({
    payload: normalizedPayload,
    alg: "EIP191" as const,
    signature: approval.signature,
  });
}

function validateDedicatedProof<T extends typeof REBIND_SOURCE_PROOF_TYPE | typeof REBIND_TARGET_POP_TYPE>(
  rawProof: unknown,
  expectedProofType: T,
  expectedAlg: RebindProofAlg,
  signingInput: string,
  signerDid: string,
  errCode: SigningValidationErrorCode,
  label: string,
): { readonly proofType: T; readonly alg: RebindProofAlg; readonly signature: string } {
  if (!isPlainObject(rawProof)) {
    throw new SigningValidationError(errCode, `${label} must be an object`);
  }
  exactKeys(rawProof, "alg,proofType,signature", errCode, label);
  if (rawProof.proofType !== expectedProofType) {
    throw new SigningValidationError(errCode, `${label}.proofType must be ${expectedProofType}`);
  }
  if (rawProof.alg !== expectedAlg) {
    throw new SigningValidationError(errCode, `${label}.alg must be ${expectedAlg}`);
  }
  if (typeof rawProof.signature !== "string" || rawProof.signature.length === 0 || rawProof.signature.includes(".")) {
    throw new SigningValidationError(errCode, `${label}.signature is invalid`);
  }
  const ok =
    expectedAlg === "EIP191"
      ? verifyRebindEip191Signature(signingInput, rawProof.signature, signerDid)
      : verifyRebindEd25519Signature(signingInput, rawProof.signature, signerDid);
  if (!ok) {
    throw new SigningValidationError(errCode, `${label} signature verification failed`);
  }
  return Object.freeze({
    proofType: expectedProofType,
    alg: expectedAlg,
    signature: rawProof.signature,
  });
}

/**
 * Builds and validates a `POST /v1/credentials/rebind/challenge` request matching `OpenCredentials#312`.
 */
export function buildWitnessRebindChallengeRequest(
  input: BuildWitnessRebindChallengeRequestInput,
): WitnessRebindChallengeRequest {
  const ownerRootDid = assertCanonicalOwnerRootDid(input.ownerRootDid, "INVALID_REBIND_REQUEST");
  const target = assertCanonicalRebindTargetDid(input.targetDid, "INVALID_REBIND_REQUEST");
  if (target.kind === "pkh" && target.did !== ownerRootDid) {
    throw new SigningValidationError(
      "INVALID_REBIND_REQUEST",
      "did:pkh targetDid must equal ownerRootDid",
    );
  }
  let sourceCredentialHash: string;
  if (input.sourceCredential !== undefined) {
    sourceCredentialHash = computeRebindCredentialHash(input.sourceCredential);
    if (input.sourceCredentialHash !== undefined && input.sourceCredentialHash !== sourceCredentialHash) {
      throw new SigningValidationError(
        "INVALID_REBIND_REQUEST",
        "sourceCredentialHash does not match SHA-256 of sourceCredential",
      );
    }
  } else {
    sourceCredentialHash = assertSha256B64u(
      input.sourceCredentialHash,
      "sourceCredentialHash",
      "INVALID_REBIND_REQUEST",
    );
  }
  return {
    sourceCredentialHash,
    targetDid: target.did,
    ownerRootDid,
  };
}

/**
 * Validates a `201 Created` response from `POST /v1/credentials/rebind/challenge`.
 */
export function validateWitnessRebindChallengeResponse(
  raw: unknown,
  expected: ExpectedWitnessRebindChallengeResponse,
): WitnessRebindChallengeResponse {
  if (!Number.isSafeInteger(expected.nowSeconds) || expected.nowSeconds < 0) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "nowSeconds must be a non-negative integer");
  }
  if (!isPlainObject(raw)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "rebind challenge response must be an object");
  }
  exactKeys(
    raw,
    "audience,expiresAt,nonce,ownerRootDid,sourceCredentialHash,targetDid,type",
    "INVALID_REBIND_RESPONSE",
    "rebind challenge response",
  );
  if (raw.type !== REBIND_CHALLENGE_TYPE) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "rebind challenge type mismatch");
  }
  if (typeof raw.nonce !== "string" || !REBIND_CHALLENGE_NONCE_PATTERN.test(raw.nonce)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "rebind challenge nonce must be 48 lowercase hex chars");
  }
  const expectedAudience = parseCanonicalHttpsOrigin(expected.audience ?? REBIND_AUDIENCE, "expected.audience");
  const audience = parseCanonicalHttpsOrigin(raw.audience, "challengeResponse.audience");
  if (audience !== expectedAudience) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "rebind challenge audience mismatch");
  }
  if (raw.sourceCredentialHash !== expected.sourceCredentialHash) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "rebind challenge sourceCredentialHash mismatch");
  }
  if (raw.targetDid !== expected.targetDid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "rebind challenge targetDid mismatch");
  }
  if (raw.ownerRootDid !== expected.ownerRootDid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "rebind challenge ownerRootDid mismatch");
  }
  const expiresAtSeconds = parseRfc3339Seconds(
    raw.expiresAt,
    "challengeResponse.expiresAt",
    "INVALID_REBIND_RESPONSE",
  );
  const maxTtl = expected.maxTtlSeconds ?? REBIND_CHALLENGE_TTL_SECONDS;
  if (expiresAtSeconds <= expected.nowSeconds || expiresAtSeconds > expected.nowSeconds + maxTtl) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "rebind challenge expiresAt is expired or exceeds TTL");
  }
  return {
    type: REBIND_CHALLENGE_TYPE,
    nonce: raw.nonce,
    audience,
    sourceCredentialHash: raw.sourceCredentialHash as string,
    targetDid: raw.targetDid as string,
    ownerRootDid: raw.ownerRootDid as string,
    expiresAt: raw.expiresAt as string,
    expiresAtSeconds,
  };
}

/**
 * Builds and cryptographically validates a `POST /v1/credentials/rebind` request
 * matching `OpenCredentials#312`: canonical `did:pkh` `ownerRootDid`, same-owner checks,
 * EIP-191 `ownerApproval`, and dedicated `sourceProof` / `targetProof` over `type || 0x00 || canonical JSON`.
 */
export function buildWitnessRebindRequest(input: BuildWitnessRebindRequestInput): WitnessRebindRequest {
  if (!Number.isSafeInteger(input.nowSeconds) || input.nowSeconds < 0) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "nowSeconds must be a non-negative integer");
  }
  const audience = parseCanonicalHttpsOrigin(input.audience ?? REBIND_AUDIENCE, "audience");
  if (typeof input.nonce !== "string" || !REBIND_CHALLENGE_NONCE_PATTERN.test(input.nonce)) {
    throw new SigningValidationError("INVALID_REBIND_REQUEST", "nonce must be 48 lowercase hex characters");
  }
  const ownerRootDid = assertCanonicalOwnerRootDid(input.ownerRootDid, "INVALID_REBIND_REQUEST");
  const sourceCredential = validateSdJwtWithoutKb(
    input.sourceCredential,
    "sourceCredential",
    "INVALID_REBIND_REQUEST",
  );
  const sourceCredentialHash = computeRebindCredentialHash(sourceCredential);
  if (input.sourceCredentialHash !== undefined && input.sourceCredentialHash !== sourceCredentialHash) {
    throw new SigningValidationError(
      "INVALID_REBIND_REQUEST",
      "sourceCredentialHash does not match SHA-256 of sourceCredential",
    );
  }

  const parsedSource = parseSdJwtStructure(sourceCredential, "INVALID_REBIND_REQUEST", "sourceCredential");
  const rawSourceProfile = parsedSource.payload.profile;
  if (rawSourceProfile !== EMAIL_HELD_PROFILE_ID && rawSourceProfile !== EMAIL_KEY_HELD_PROFILE_ID) {
    throw new SigningValidationError("INVALID_REBIND_REQUEST", "unsupported sourceCredential profile");
  }
  const sourceExp = parsedSource.payload.exp;
  if (typeof sourceExp !== "number" || !Number.isSafeInteger(sourceExp) || sourceExp <= input.nowSeconds) {
    throw new SigningValidationError("SOURCE_CREDENTIAL_EXPIRED", "sourceCredential has expired");
  }

  const target = assertCanonicalRebindTargetDid(input.targetDid, "INVALID_REBIND_REQUEST");
  let sourceDid: string;
  let sourceAlg: RebindProofAlg;
  let targetProfile: RebindTargetProfile;

  if (rawSourceProfile === EMAIL_HELD_PROFILE_ID) {
    sourceDid = assertCanonicalOwnerRootDid(parsedSource.payload.sub, "INVALID_REBIND_REQUEST");
    if (sourceDid !== ownerRootDid) {
      throw new SigningValidationError("INVALID_REBIND_REQUEST", "root sourceCredential sub must equal ownerRootDid");
    }
    if (target.kind !== "key") {
      throw new SigningValidationError("INVALID_REBIND_REQUEST", "did:pkh root credential can only re-bind to a did:key");
    }
    sourceAlg = "EIP191";
    targetProfile = EMAIL_KEY_HELD_PROFILE_ID;
  } else {
    const parsedSourceKey = parseSigningDidKey(parsedSource.payload.sub);
    if (!parsedSourceKey) {
      throw new SigningValidationError("INVALID_REBIND_REQUEST", "key-bound sourceCredential sub must be a canonical did:key");
    }
    sourceDid = parsedSourceKey.did;
    sourceAlg = "EdDSA";
    if (target.kind === "pkh") {
      if (target.did !== ownerRootDid) {
        throw new SigningValidationError(
          "INVALID_REBIND_REQUEST",
          "did:key -> did:pkh re-bind requires targetDid === ownerRootDid",
        );
      }
      targetProfile = EMAIL_HELD_PROFILE_ID;
    } else {
      if (target.did === sourceDid) {
        throw new SigningValidationError("INVALID_REBIND_REQUEST", "did:key -> did:key requires a distinct targetDid");
      }
      targetProfile = EMAIL_KEY_HELD_PROFILE_ID;
    }
  }

  const ownerApproval = validateOwnerApproval(input.ownerApproval, {
    expectedAudience: audience,
    expectedOwnerRootDid: ownerRootDid,
    expectedSourceDid: sourceDid,
    expectedSourceCredentialHash: sourceCredentialHash,
    requiredTargets: [target.did],
    requireExactTargets: false,
    nowSeconds: input.nowSeconds,
    errCode: "INVALID_REBIND_REQUEST",
  });

  const sourceSigningInput = buildRebindSourceProofSigningInput({
    type: REBIND_SOURCE_PROOF_TYPE,
    audience,
    nonce: input.nonce,
    ownerRootDid,
    sourceCredentialHash,
    sourceDid,
    sourceProfile: rawSourceProfile,
    targetDid: target.did,
    targetProfile,
  });
  const sourceProof = validateDedicatedProof(
    input.sourceProof,
    REBIND_SOURCE_PROOF_TYPE,
    sourceAlg,
    sourceSigningInput,
    sourceDid,
    "INVALID_REBIND_REQUEST",
    "sourceProof",
  );

  const targetAlg: RebindProofAlg = target.kind === "key" ? "EdDSA" : "EIP191";
  const targetSigningInput = buildRebindTargetPopSigningInput({
    type: REBIND_TARGET_POP_TYPE,
    audience,
    nonce: input.nonce,
    ownerRootDid,
    sourceCredentialHash,
    targetDid: target.did,
    targetProfile,
  });
  const targetProof = validateDedicatedProof(
    input.targetProof,
    REBIND_TARGET_POP_TYPE,
    targetAlg,
    targetSigningInput,
    target.did,
    "INVALID_REBIND_REQUEST",
    "targetProof",
  );

  return {
    nonce: input.nonce,
    audience,
    sourceCredential,
    targetDid: target.did,
    ownerRootDid,
    sourceProof,
    ownerApproval,
    targetProof,
  };
}

function validateReboundDisclosedEmail(claims: Record<string, Json>): void {
  const { email, emailDomain } = claims;
  if (typeof email === "string") {
    if (
      !isAscii(email) ||
      email !== email.toLowerCase() ||
      !EMAIL_LOCAL_RE.test(email) ||
      email.split("@").length !== 2 ||
      email.length < 3 ||
      email.length > 320 ||
      /[\s\u0000-\u001f]/.test(email)
    ) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "disclosed email is invalid");
    }
  }
  if (typeof emailDomain === "string") {
    if (!isAscii(emailDomain) || emailDomain.length === 0 || emailDomain !== emailDomain.toLowerCase() || emailDomain.includes("@")) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "disclosed emailDomain is invalid");
    }
  }
  if (typeof email === "string" && typeof emailDomain === "string" && email.slice(email.lastIndexOf("@") + 1) !== emailDomain) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "disclosed emailDomain does not match email");
  }
  if (typeof email !== "string" && typeof emailDomain !== "string") {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bound credential must disclose email or emailDomain");
  }
}

function verifyReboundSdJwtWithIssuerKey(
  sdJwt: string,
  issuerKey: WitnessRebindIssuerKeyExpectation,
  targetProfile: RebindTargetProfile,
  targetDid: string,
  nowSeconds: number,
): VerifiedReboundCredentialSummary {
  const { header, payload, headerB64, payloadB64, sigB64, disclosures } = parseSdJwtStructure(
    sdJwt,
    "INVALID_REBIND_RESPONSE",
    "credential",
  );
  if (Object.keys(header).sort().join() !== "alg,kid,typ") {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential header must contain only alg, kid, typ");
  }
  if (header.alg !== "EdDSA" || header.typ !== "vc+sd-jwt") {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential header alg/typ mismatch");
  }
  if (header.kid !== issuerKey.issuerKid || !String(header.kid).startsWith(`${issuerKey.issuerDid}#`)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential header kid mismatch");
  }
  if (nowSeconds < issuerKey.notBeforeSeconds) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "issuer key is not yet valid");
  }
  if (issuerKey.notAfterSeconds !== undefined && issuerKey.notAfterSeconds !== null && nowSeconds >= issuerKey.notAfterSeconds) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "issuer key is past hard stop");
  }

  const sigBytes = decodeBase64UrlBytes(sigB64);
  if (!sigBytes || !verifyStrictEd25519(sigBytes, utf8Encode(`${headerB64}.${payloadB64}`), issuerKey.publicKey)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential issuer signature did not verify");
  }

  if (payload.iss !== issuerKey.issuerDid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential iss mismatch");
  }
  const { iat, nbf, exp, jti, profile, profileVersion, vct, status, sub, holderBinding } = payload;
  if (
    typeof iat !== "number" ||
    !Number.isSafeInteger(iat) ||
    typeof nbf !== "number" ||
    !Number.isSafeInteger(nbf) ||
    typeof exp !== "number" ||
    !Number.isSafeInteger(exp) ||
    nbf !== iat
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential iat/nbf/exp are invalid");
  }
  if (iat < issuerKey.notBeforeSeconds) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential precedes issuer key notBefore");
  }
  if (issuerKey.retiredAtSeconds !== undefined && issuerKey.retiredAtSeconds !== null && iat >= issuerKey.retiredAtSeconds) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential issued at or after issuer key retirement");
  }
  if (nowSeconds < nbf || nowSeconds >= exp) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential is expired or not yet valid");
  }
  const lifetime = exp - iat;
  if (lifetime <= 0 || lifetime > MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential lifetime out of bounds");
  }
  if (profile !== targetProfile || profileVersion !== 1 || vct !== EMAIL_CREDENTIAL_VCT) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential profile/vct mismatch");
  }
  if (typeof jti !== "string" || !UUID_V4_JTI_RE.test(jti)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential jti must be a urn:uuid v4");
  }
  if (!isPlainObject(status) || Object.keys(status).join() !== "method" || status.method !== "none") {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential status must be { method: 'none' }");
  }
  if (payload._sd_alg !== "sha-256" || !Array.isArray(payload._sd) || payload._sd.some((d) => typeof d !== "string")) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential _sd_alg or _sd is invalid");
  }
  if (new Set(payload._sd as string[]).size !== (payload._sd as string[]).length) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential _sd contains duplicate digests");
  }

  let holderJwk: SigningEd25519PublicJwk | undefined;
  const expectedDomain = targetProfile === EMAIL_KEY_HELD_PROFILE_ID ? KEY_BINDING_DOMAIN : ACCOUNT_BINDING_DOMAIN;
  if (!isPlainObject(holderBinding) || Object.keys(holderBinding).sort().join() !== "did,signingDomain") {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential holderBinding shape mismatch");
  }
  if (holderBinding.did !== targetDid || holderBinding.signingDomain !== expectedDomain) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential holderBinding does not match target");
  }
  if (sub !== targetDid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential sub does not match targetDid");
  }
  if (targetProfile === EMAIL_KEY_HELD_PROFILE_ID) {
    const parsedSub = parseSigningDidKey(sub);
    if (!parsedSub || !isPlainObject(payload.cnf) || Object.keys(payload.cnf).join() !== "jwk") {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "key-bound credential must carry cnf.jwk");
    }
    const parsedCnf = parseSigningEd25519Jwk(payload.cnf.jwk);
    if (!parsedCnf || parsedCnf.did !== parsedSub.did || parsedCnf.jwk.x !== parsedSub.jwk.x) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential cnf.jwk does not match sub");
    }
    holderJwk = parsedCnf.jwk;
  } else if (payload.cnf !== undefined) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "account-bound credential must not carry cnf");
  }

  const sdDigests = new Set(payload._sd as string[]);
  const seenDigests = new Set<string>();
  const claims: Record<string, Json> = {};
  for (const disclosure of disclosures) {
    const digest = encodeBase64UrlBytes(sha256(utf8Encode(disclosure)));
    if (!sdDigests.has(digest) || seenDigests.has(digest)) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential disclosure digest mismatch");
    }
    seenDigests.add(digest);
    const rawBytes = decodeBase64UrlBytes(disclosure);
    if (!rawBytes) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential disclosure is not valid base64url");
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBytes));
    } catch {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential disclosure is not valid UTF-8 JSON");
    }
    if (!Array.isArray(decoded) || decoded.length !== 3 || typeof decoded[0] !== "string" || typeof decoded[1] !== "string") {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential disclosure must be [salt, name, value]");
    }
    const [, name, value] = decoded as [string, string, unknown];
    if (RESERVED_CREDENTIAL_CLAIMS.has(name) || (name !== "email" && name !== "emailDomain")) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential disclosure claim is disallowed");
    }
    if (typeof value !== "string" || Object.prototype.hasOwnProperty.call(claims, name)) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential disclosure value is invalid or duplicated");
    }
    claims[name] = value;
  }
  validateReboundDisclosedEmail(claims);

  return {
    issuer: issuerKey.issuerDid,
    subject: targetDid,
    ...(holderJwk !== undefined ? { holderJwk } : {}),
    issuedAt: new Date(iat * 1000),
    expiresAt: new Date(exp * 1000),
    credentialId: jti,
    profile: targetProfile,
    profileVersion: 1,
    vct: EMAIL_CREDENTIAL_VCT,
    claims,
  };
}

/**
 * Validates a `200 OK` witness re-bind response (`tinycloud.credentials/rebind-result/v1`),
 * verifies `response.credential` cryptographically, cross-checks all signed claims (`sub`,
 * `cnf`, `iat`, `exp`, `jti`, `subject`, `holderBinding`, `validity`), and enforces same-hour
 * `originalVerifiedAt` bounds (`<= nowSeconds` and `<= issuedAt + bucketSeconds`).
 */
export function validateWitnessRebindResponse(
  raw: unknown,
  expected: ExpectedWitnessRebindResponse,
): VerifiedWitnessRebindResponse {
  if (
    !Number.isSafeInteger(expected.nowSeconds) ||
    expected.nowSeconds < 0 ||
    !Number.isSafeInteger(expected.sourceExp) ||
    expected.sourceExp <= 0 ||
    !Number.isSafeInteger(expected.issuerNotBeforeSeconds) ||
    expected.issuerNotBeforeSeconds < 0
  ) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "expected timestamps must be valid safe integers");
  }
  const bucketSeconds = expected.bucketSeconds ?? REBIND_TIME_BUCKET_SECONDS;
  if (!Number.isSafeInteger(bucketSeconds) || bucketSeconds < 1) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "bucketSeconds must be a positive integer");
  }
  if (!expected.verifyCredential && !expected.issuerKey) {
    throw new SigningValidationError(
      "INVALID_REBIND_RESPONSE",
      "expected.verifyCredential or expected.issuerKey is required to verify returned credential",
    );
  }
  if (!isPlainObject(raw)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response must be an object");
  }
  exactKeys(
    raw,
    "credential,credentialDigest,format,holderBinding,issuer,issuerKid,profile,profileVersion,subject,type,validity",
    "INVALID_REBIND_RESPONSE",
    "re-bind response",
  );
  if (raw.type !== REBIND_RESULT_TYPE || raw.format !== "vc+sd-jwt") {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response type or format mismatch");
  }
  if (raw.profile !== expected.targetProfile || raw.profileVersion !== 1) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response profile mismatch");
  }
  const expectedIssuerDid = expected.issuerDid ?? expected.issuerKey?.issuerDid ?? WITNESS_ISSUER_DID;
  if (raw.issuer !== expectedIssuerDid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response issuer mismatch");
  }
  if (
    typeof raw.issuerKid !== "string" ||
    !raw.issuerKid.startsWith(`${expectedIssuerDid}#`) ||
    raw.issuerKid.length <= expectedIssuerDid.length + 1
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response issuerKid is invalid");
  }
  if (expected.issuerKid !== undefined && raw.issuerKid !== expected.issuerKid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response issuerKid mismatch");
  }
  if (expected.issuerKey !== undefined && raw.issuerKid !== expected.issuerKey.issuerKid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response issuerKid does not match issuerKey");
  }
  if (raw.subject !== expected.targetDid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response subject mismatch");
  }
  const expectedSigningDomain =
    expected.targetProfile === EMAIL_KEY_HELD_PROFILE_ID ? KEY_BINDING_DOMAIN : ACCOUNT_BINDING_DOMAIN;
  if (!isPlainObject(raw.holderBinding)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response holderBinding must be an object");
  }
  exactKeys(raw.holderBinding, "did,signingDomain", "INVALID_REBIND_RESPONSE", "holderBinding");
  if (raw.holderBinding.did !== expected.targetDid || raw.holderBinding.signingDomain !== expectedSigningDomain) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response holderBinding mismatch");
  }

  if (!isPlainObject(raw.validity)) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response validity must be an object");
  }
  exactKeys(raw.validity, "expiresAt,issuedAt,originalVerifiedAt", "INVALID_REBIND_RESPONSE", "validity");
  const issuedAtSeconds = parseRfc3339Seconds(raw.validity.issuedAt, "validity.issuedAt", "INVALID_REBIND_RESPONSE");
  const expiresAtSeconds = parseRfc3339Seconds(raw.validity.expiresAt, "validity.expiresAt", "INVALID_REBIND_RESPONSE");
  const originalVerifiedAtSeconds = parseRfc3339Seconds(
    raw.validity.originalVerifiedAt,
    "validity.originalVerifiedAt",
    "INVALID_REBIND_RESPONSE",
  );

  const credential = validateSdJwtWithoutKb(raw.credential, "credential", "INVALID_REBIND_RESPONSE");
  const expectedDigest = computeRebindCredentialHash(credential);
  if (raw.credentialDigest !== expectedDigest) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bind response credentialDigest mismatch");
  }

  const issuerVerified = expected.issuerKey
    ? verifyReboundSdJwtWithIssuerKey(
        credential,
        expected.issuerKey,
        expected.targetProfile,
        expected.targetDid,
        expected.nowSeconds,
      )
    : undefined;
  let customVerified: VerifiedReboundCredentialSummary | undefined;
  if (expected.verifyCredential) {
    try {
      customVerified = expected.verifyCredential(credential);
    } catch (error) {
      throw new SigningValidationError(
        "INVALID_REBIND_RESPONSE",
        error instanceof Error ? error.message : "re-bound credential verification failed",
      );
    }
  }
  const verified = customVerified ?? issuerVerified;
  if (!verified) {
    throw new SigningValidationError(
      "INVALID_REBIND_RESPONSE",
      "expected.verifyCredential or expected.issuerKey is required to verify returned credential",
    );
  }

  // Cross-check decoded signed SD-JWT claims (`header.kid`, `iss`, `sub`, `cnf`, `iat`, `exp`, `jti`, `holderBinding`)
  const parsedCred = parseSdJwtStructure(credential, "INVALID_REBIND_RESPONSE", "credential");
  if (parsedCred.header.kid !== raw.issuerKid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential header.kid does not match response issuerKid");
  }
  if (parsedCred.payload.iss !== verified.issuer || verified.issuer !== raw.issuer) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential iss does not match response issuer");
  }
  if (parsedCred.payload.sub !== expected.targetDid || verified.subject !== expected.targetDid) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential sub does not match expected targetDid");
  }
  if (
    parsedCred.payload.profile !== expected.targetProfile ||
    parsedCred.payload.profileVersion !== 1 ||
    parsedCred.payload.vct !== EMAIL_CREDENTIAL_VCT ||
    verified.profile !== expected.targetProfile ||
    verified.profileVersion !== 1 ||
    verified.vct !== EMAIL_CREDENTIAL_VCT
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential profile or vct mismatch");
  }
  if (
    parsedCred.payload.iat !== issuedAtSeconds ||
    Math.floor(verified.issuedAt.getTime() / 1000) !== issuedAtSeconds
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential iat does not match validity.issuedAt");
  }
  if (
    parsedCred.payload.exp !== expiresAtSeconds ||
    Math.floor(verified.expiresAt.getTime() / 1000) !== expiresAtSeconds
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential exp does not match validity.expiresAt");
  }
  if (
    typeof parsedCred.payload.jti !== "string" ||
    !UUID_V4_JTI_RE.test(parsedCred.payload.jti) ||
    parsedCred.payload.jti !== verified.credentialId
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential jti mismatch");
  }
  if (
    !isPlainObject(parsedCred.payload.holderBinding) ||
    parsedCred.payload.holderBinding.did !== expected.targetDid ||
    parsedCred.payload.holderBinding.signingDomain !== expectedSigningDomain
  ) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential holderBinding does not match response");
  }
  if (expected.targetProfile === EMAIL_KEY_HELD_PROFILE_ID) {
    const parsedTarget = parseSigningDidKey(expected.targetDid);
    const parsedCnf = isPlainObject(parsedCred.payload.cnf) ? parseSigningEd25519Jwk(parsedCred.payload.cnf.jwk) : null;
    if (
      !parsedTarget ||
      !parsedCnf ||
      parsedCnf.did !== parsedTarget.did ||
      parsedCnf.jwk.x !== parsedTarget.jwk.x ||
      !verified.holderJwk ||
      verified.holderJwk.x !== parsedTarget.jwk.x
    ) {
      throw new SigningValidationError("INVALID_REBIND_RESPONSE", "credential cnf.jwk does not match targetDid");
    }
  } else if (parsedCred.payload.cnf !== undefined || verified.holderJwk !== undefined) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "account-pkh credential must not carry cnf.jwk");
  }

  // Enforce timestamp clamping and same-hour originalVerifiedAt bounds
  if (expiresAtSeconds > expected.sourceExp) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bound expiresAt must not exceed sourceExp");
  }
  if (issuedAtSeconds < expected.issuerNotBeforeSeconds) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bound issuedAt precedes issuer notBefore");
  }
  if (issuedAtSeconds >= expiresAtSeconds || expiresAtSeconds <= expected.nowSeconds) {
    throw new SigningValidationError("INVALID_REBIND_RESPONSE", "re-bound credential validity window is invalid or expired");
  }
  if (
    originalVerifiedAtSeconds <= 0 ||
    originalVerifiedAtSeconds > expected.nowSeconds ||
    originalVerifiedAtSeconds > issuedAtSeconds + bucketSeconds
  ) {
    throw new SigningValidationError(
      "INVALID_REBIND_RESPONSE",
      "originalVerifiedAt must be positive, not in the future, and within the issuance time bucket",
    );
  }
  if (expiresAtSeconds > originalVerifiedAtSeconds + MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS) {
    throw new SigningValidationError(
      "INVALID_REBIND_RESPONSE",
      "re-bound expiresAt exceeds maximum lifetime from originalVerifiedAt",
    );
  }

  return {
    type: REBIND_RESULT_TYPE,
    format: "vc+sd-jwt",
    profile: expected.targetProfile,
    profileVersion: 1,
    issuer: raw.issuer as string,
    issuerKid: raw.issuerKid as string,
    subject: expected.targetDid,
    holderBinding: Object.freeze({
      did: expected.targetDid,
      signingDomain: expectedSigningDomain,
    }),
    validity: Object.freeze({
      issuedAt: raw.validity.issuedAt as string,
      expiresAt: raw.validity.expiresAt as string,
      originalVerifiedAt: raw.validity.originalVerifiedAt as string,
    }),
    credential,
    credentialDigest: raw.credentialDigest as string,
    credentialId: verified.credentialId,
    issuedAtSeconds,
    expiresAtSeconds,
    originalVerifiedAtSeconds,
    claims: verified.claims,
    ...(verified.holderJwk !== undefined ? { holderJwk: verified.holderJwk } : {}),
  };
}

/**
 * Fail-closed validator for batch renewal requests covering active per-app paired keys.
 * Requires explicit `nowSeconds` and `audience`, exact target authorization in
 * `ownerApproval.payload.allowedTargetDids`, `rootCredentialHash` binding, and per-target PoP verification.
 */
export function validateRebindBatchRenewalRequest(
  raw: unknown,
  options: ValidateRebindBatchRenewalOptions,
): RebindBatchRenewalRequest {
  if (!isPlainObject(options)) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "options with nowSeconds and audience are required");
  }
  if (!Number.isSafeInteger(options.nowSeconds) || options.nowSeconds < 0) {
    throw new SigningValidationError("INVALID_TIMESTAMP", "nowSeconds must be a non-negative integer");
  }
  const cleanAudience = parseCanonicalHttpsOrigin(options.audience, "options.audience");
  if (!isPlainObject(raw)) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "batch renewal request must be an object");
  }
  exactKeys(
    raw,
    "audience,ownerApproval,ownerRootDid,requestedExp,rootCredentialHash,rootExp,schema,targets",
    "INVALID_BATCH_RENEWAL",
    "batch renewal request",
  );
  if (raw.schema !== REBIND_BATCH_APPROVAL_SCHEMA) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "batch renewal schema mismatch");
  }
  let rawAudience: string;
  try {
    rawAudience = parseCanonicalHttpsOrigin(raw.audience, "audience");
  } catch (err) {
    throw new SigningValidationError(
      "INVALID_BATCH_RENEWAL",
      err instanceof Error ? err.message : "batch renewal audience is invalid",
    );
  }
  if (rawAudience !== cleanAudience) {
    throw new SigningValidationError("INVALID_BATCH_RENEWAL", "batch renewal audience does not match options.audience");
  }
  const ownerRootDid = assertCanonicalOwnerRootDid(raw.ownerRootDid, "INVALID_BATCH_RENEWAL");
  const rootCredentialHash = assertSha256B64u(
    raw.rootCredentialHash,
    "rootCredentialHash",
    "INVALID_BATCH_RENEWAL",
  );
  if (
    typeof raw.rootExp !== "number" ||
    !Number.isSafeInteger(raw.rootExp) ||
    typeof raw.requestedExp !== "number" ||
    !Number.isSafeInteger(raw.requestedExp) ||
    raw.requestedExp > raw.rootExp ||
    raw.requestedExp <= options.nowSeconds ||
    raw.requestedExp > options.nowSeconds + MAX_EMAIL_CREDENTIAL_LIFETIME_SECONDS
  ) {
    throw new SigningValidationError(
      "INVALID_BATCH_RENEWAL",
      "requestedExp must be clamped at or below rootExp and within valid lifetime",
    );
  }
  if (!Array.isArray(raw.targets) || raw.targets.length === 0 || raw.targets.length > MAX_TARGETS_PER_APPROVAL) {
    throw new SigningValidationError(
      "INVALID_BATCH_RENEWAL",
      `targets must contain 1 to ${MAX_TARGETS_PER_APPROVAL} entries`,
    );
  }

  const seenDids = new Set<string>();
  const seenAliases = new Set<string>();
  const seenPaths = new Set<string>();
  const seenNonces = new Set<string>();
  const validatedTargets: RebindBatchRenewalTarget[] = [];
  for (const item of raw.targets) {
    if (!isPlainObject(item)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "target entry must be an object");
    }
    exactKeys(
      item,
      "appAlias,challengeNonce,keyPath,targetDid,targetJwk,targetProof",
      "INVALID_BATCH_RENEWAL",
      "batch renewal target",
    );
    const appAlias = assertOpaqueAppAlias(item.appAlias as string);
    if (typeof item.keyPath !== "string" || !KEY_PATH_RE.test(item.keyPath)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "target keyPath is invalid");
    }
    const parsedDid = parseSigningDidKey(item.targetDid);
    const parsedJwk = parseSigningEd25519Jwk(item.targetJwk);
    if (!parsedDid || !parsedJwk || parsedJwk.did !== parsedDid.did) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "targetDid and targetJwk must match a canonical did:key");
    }
    if (typeof item.challengeNonce !== "string" || !REBIND_CHALLENGE_NONCE_PATTERN.test(item.challengeNonce)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "target challengeNonce must be 48 lowercase hex chars");
    }
    if (seenDids.has(parsedDid.did)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "duplicate targetDid in batch renewal");
    }
    if (seenAliases.has(appAlias)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", `duplicate appAlias ${appAlias}`);
    }
    if (seenPaths.has(item.keyPath)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", `duplicate keyPath ${item.keyPath}`);
    }
    if (seenNonces.has(item.challengeNonce)) {
      throw new SigningValidationError("INVALID_BATCH_RENEWAL", "duplicate challengeNonce in batch renewal");
    }
    seenDids.add(parsedDid.did);
    seenAliases.add(appAlias);
    seenPaths.add(item.keyPath);
    seenNonces.add(item.challengeNonce);

    const targetSigningInput = buildRebindTargetPopSigningInput({
      type: REBIND_TARGET_POP_TYPE,
      audience: cleanAudience,
      nonce: item.challengeNonce,
      ownerRootDid,
      sourceCredentialHash: rootCredentialHash,
      targetDid: parsedDid.did,
      targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
    });
    const verifiedProof = validateDedicatedProof(
      item.targetProof,
      REBIND_TARGET_POP_TYPE,
      "EdDSA",
      targetSigningInput,
      parsedDid.did,
      "INVALID_BATCH_RENEWAL",
      "targetProof",
    );

    validatedTargets.push(
      Object.freeze({
        appAlias,
        keyPath: item.keyPath,
        targetDid: parsedDid.did,
        targetJwk: parsedJwk.jwk,
        challengeNonce: item.challengeNonce,
        targetProof: {
          proofType: REBIND_TARGET_POP_TYPE,
          alg: "EdDSA" as const,
          signature: verifiedProof.signature,
        },
      }),
    );
  }

  const ownerApproval = validateOwnerApproval(raw.ownerApproval, {
    expectedAudience: cleanAudience,
    expectedOwnerRootDid: ownerRootDid,
    expectedSourceDid: ownerRootDid,
    expectedSourceCredentialHash: rootCredentialHash,
    requiredTargets: validatedTargets.map((t) => t.targetDid),
    requireExactTargets: true,
    nowSeconds: options.nowSeconds,
    errCode: "INVALID_BATCH_RENEWAL",
  });

  return {
    schema: REBIND_BATCH_APPROVAL_SCHEMA,
    ownerRootDid,
    rootCredentialHash,
    rootExp: raw.rootExp,
    requestedExp: raw.requestedExp,
    audience: cleanAudience,
    targets: Object.freeze(validatedTargets),
    ownerApproval,
  };
}
