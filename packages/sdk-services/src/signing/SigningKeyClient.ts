/**
 * Client helpers for node-resident purpose-bound signing keys (`tinycloud.signing/*`):
 * `key.create`, `describeKey`, `sign.kb-jwt`, `rebindProof`, `key.block`, `key.unblock`, and `key.delete`.
 */

import {
  canonicalHashHex,
  canonicalize,
  hexEncode,
  utf8Encode,
  type Json,
} from "../encryption/canonical";
import {
  assertOpaqueAppAlias,
  assertValidSigningAudience,
  assertValidWitnessAudience,
  buildRebindSourceProofSigningInput,
  buildRebindTargetPopSigningInput,
  EMAIL_HELD_PROFILE_ID,
  EMAIL_KEY_HELD_PROFILE_ID,
  REBIND_SOURCE_PROOF_TYPE,
  REBIND_TARGET_POP_TYPE,
  SigningValidationError,
  validateSigningCaveats,
  verifyRebindEd25519Signature,
  type SigningCaveats,
} from "./rebind";
import {
  assertCanonicalSigningOwner,
  decodeBase64UrlBytes,
  encodeBase64UrlBytes,
  formatSigningKeyResource,
  nodeSupportsSigningKeys,
  parseSigningDidKey,
  parseSigningEd25519Jwk,
  parseSigningResource,
  SIGNING_KEY_BLOCK_ABILITY,
  SIGNING_KEY_CREATE_ABILITY,
  SIGNING_KEY_DELETE_ABILITY,
  SIGNING_KEY_PURPOSE,
  SIGNING_KEY_UNBLOCK_ABILITY,
  SIGNING_SIGN_KB_JWT_ABILITY,
  verifyStrictEd25519,
  type ParsedSigningKeyResource,
  type SigningEd25519PublicJwk,
} from "./resource";

export const SIGNING_KEY_ADMIN_FACT_TYPE = "tinycloud.signing.key-admin/v1" as const;
export const SIGNING_KEY_DESCRIBE_FACT_TYPE = "tinycloud.signing.key-describe/v1" as const;
export const SIGNING_KB_JWT_FACT_TYPE = "tinycloud.signing.sign-kb-jwt/v1" as const;
export const SIGNING_KEY_DELETE_FACT_TYPE = "tinycloud.signing.key-delete/v1" as const;
export const SIGNING_REBIND_FACT_TYPE = "signing-rebind/v1" as const;
export const SIGNING_REBIND_URI_PREFIX = "urn:tinycloud:signing:rebind:" as const;
export const MAX_SIGNING_REBIND_TTL_SECONDS = 300 as const;

const NONCE_RE = /^[0-9A-Za-z]{22,}$/;
const REBIND_NONCE_RE = /^[0-9A-Za-z]{22,256}$/;
const SD_HASH_RE = /^[A-Za-z0-9_-]{43}$/;
const NODE_ERROR_RE = /^([a-z][a-z0-9_]*):\s?([\s\S]*)$/;
const PKH_DID_IN_TEXT_RE = /did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}/g;
const ETH_ADDRESS_IN_TEXT_RE = /0x[0-9a-fA-F]{40}/g;
const MAX_NODE_CODE_CHARS = 64;
const MAX_ECHO_CHARS = 160;
const MAX_SD_JWT_CHARS = 16384;

export type SigningKeyErrorCode =
  | "SIGNING_KEYS_UNSUPPORTED"
  | "NODE_IDENTITY_MISMATCH"
  | "INVALID_KEY_TARGET"
  | "INVALID_INPUT"
  | "INVALID_AUDIENCE"
  | "WITNESS_AUDIENCE_FORBIDDEN"
  | "CAVEAT_VIOLATION"
  | "KEY_BLOCKED"
  | "KEY_NOT_FOUND"
  | "KEY_EXISTS"
  | "KEY_UNAVAILABLE"
  | "KEY_LIMIT_EXCEEDED"
  | "KEY_PATH_INVALID"
  | "NONCE_REPLAYED"
  | "OWNER_REQUIRED"
  | "SIGNING_FAILED"
  | "INVALID_RESPONSE"
  | "NODE_ERROR";

function redactSensitive(text: string): string {
  return text
    .replace(PKH_DID_IN_TEXT_RE, "[redacted-did]")
    .replace(ETH_ADDRESS_IN_TEXT_RE, "[redacted-address]");
}

function escapeNonPrintable(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    out += code >= 0x20 && code <= 0x7e ? ch : `\\u${code.toString(16).padStart(4, "0")}`;
  }
  return out;
}

function safeEcho(value: unknown): string {
  const text = redactSensitive(String(value));
  const chars = Array.from(text);
  const clipped = chars.length > MAX_ECHO_CHARS ? `${chars.slice(0, MAX_ECHO_CHARS).join("")}...` : text;
  return escapeNonPrintable(clipped);
}

export interface SigningKeyErrorInit {
  status?: number;
  nodeCode?: string;
  detail?: string;
  rawState?: string;
  input?: string;
  cause?: unknown;
}

export class SigningKeyError extends Error {
  readonly code: SigningKeyErrorCode;
  readonly status?: number;
  readonly nodeCode?: string;
  readonly detail?: string;
  readonly rawState?: string;
  declare readonly input?: string;

  constructor(code: SigningKeyErrorCode, message: string, init: SigningKeyErrorInit = {}) {
    super(
      escapeNonPrintable(redactSensitive(message)),
      init.cause === undefined ? undefined : { cause: init.cause },
    );
    this.name = "SigningKeyError";
    this.code = code;
    if (init.status !== undefined) this.status = init.status;
    if (init.nodeCode !== undefined) {
      this.nodeCode = escapeNonPrintable(redactSensitive(init.nodeCode)).slice(0, MAX_NODE_CODE_CHARS);
    }
    if (init.detail !== undefined) this.detail = safeEcho(init.detail);
    if (init.rawState !== undefined) this.rawState = safeEcho(init.rawState);
    if (init.input !== undefined) {
      Object.defineProperty(this, "input", {
        value: safeEcho(init.input),
        enumerable: false,
        configurable: false,
        writable: false,
      });
    }
  }
}

const NODE_CODE_MAP: Readonly<Record<string, SigningKeyErrorCode>> = Object.assign(
  Object.create(null) as Record<string, SigningKeyErrorCode>,
  {
    key_blocked: "KEY_BLOCKED",
    key_not_found: "KEY_NOT_FOUND",
    key_exists: "KEY_EXISTS",
    key_limit_exceeded: "KEY_LIMIT_EXCEEDED",
    key_path_invalid: "KEY_PATH_INVALID",
    caveat_violation: "CAVEAT_VIOLATION",
    witness_audience_forbidden: "WITNESS_AUDIENCE_FORBIDDEN",
    nonce_replayed: "NONCE_REPLAYED",
    owner_required: "OWNER_REQUIRED",
    signing_failed: "SIGNING_FAILED",
    invalid_input: "INVALID_INPUT",
  } satisfies Record<string, SigningKeyErrorCode>,
);

const UNAVAILABLE_NODE_CODES: Readonly<Record<string, true>> = Object.assign(
  Object.create(null) as Record<string, true>,
  { key_deleted: true as const },
);

/** Maps a plain-text node `<code>: <detail>` refusal to a typed {@link SigningKeyError}. */
export function mapNodeSigningError(
  status: number,
  text: string,
  context: string,
): SigningKeyError {
  const match = NODE_ERROR_RE.exec(text.trim());
  const rawNodeCode = match?.[1]?.slice(0, MAX_NODE_CODE_CHARS);
  const nodeCode = rawNodeCode ? escapeNonPrintable(redactSensitive(rawNodeCode)) : undefined;
  const rawDetail = match?.[2]?.trim();
  const detail = rawDetail && rawDetail.length > 0 ? safeEcho(rawDetail) : undefined;
  const base = {
    status,
    ...(nodeCode === undefined ? {} : { nodeCode }),
    ...(detail === undefined ? {} : { detail }),
  };
  if (nodeCode !== undefined) {
    const mapped = NODE_CODE_MAP[nodeCode];
    if (mapped !== undefined) {
      return new SigningKeyError(mapped, `${context}: ${nodeCode}`, base);
    }
    if (UNAVAILABLE_NODE_CODES[nodeCode] === true) {
      return new SigningKeyError("KEY_UNAVAILABLE", `${context}: key unavailable (${nodeCode})`, {
        ...base,
        rawState: nodeCode,
      });
    }
  }
  return new SigningKeyError("NODE_ERROR", `${context}: node responded ${status}`, base);
}

export interface SigningCrypto {
  sha256: (bytes: Uint8Array) => Uint8Array;
  randomBytes: (length: number) => Uint8Array;
}

export interface SigningRebindSiweAuthParams {
  readonly uri: string;
  readonly statement: string;
  readonly recapResource: string;
  readonly resource: string;
  readonly action: typeof SIGNING_KEY_CREATE_ABILITY;
  readonly proofs: readonly [];
  readonly maxLifetimeSeconds: typeof MAX_SIGNING_REBIND_TTL_SECONDS;
}

export interface SigningKeyInvocationInput {
  targetNode: string;
  resource: string;
  action: string;
  facts: Record<string, unknown>;
  directOwnerOnly?: boolean;
  siwe?: SigningRebindSiweAuthParams;
}

export interface SigningKeyClientConfig {
  host: string;
  resolveNode?: (ownerDid: string) => Promise<{ url: string; nodeDid: string }>;
  crypto: SigningCrypto;
  fetch: typeof fetch;
  defaultOwnerDid: () => string;
  signInvocation: (
    input: SigningKeyInvocationInput,
  ) => Promise<{ authorization: string; invocationCid: string }>;
  witnessOrigins?: readonly string[];
}

export interface SigningKeyCallOptions {
  ownerDid?: string;
}

export interface CreateSigningKeyOptions extends SigningKeyCallOptions {
  appAlias?: string;
}

export interface DescribeSigningKeyOptions extends SigningKeyCallOptions {
  ability?: string;
}

export interface DeleteSigningKeyOptions extends SigningKeyCallOptions {
  nonce?: string;
}

export interface SignKbJwtInput {
  aud: string;
  nonce: string;
  sdJwtWithoutKb: string;
  caveats: SigningCaveats;
  ttlSecs?: number;
}

export type SigningRebindProofType =
  | typeof REBIND_TARGET_POP_TYPE
  | typeof REBIND_SOURCE_PROOF_TYPE;

export interface SigningRebindWindow {
  readonly sourceIat: number;
  readonly sourceExp: number;
  readonly originalVerifiedAt: number;
  readonly issuerNotBeforeMs: number;
  readonly issuerRetiredAtMs?: number;
}

export interface SigningRebindProofInput {
  readonly proofType?: SigningRebindProofType;
  readonly targetDid: string;
  readonly witnessAudience: string;
  readonly nonce: string;
  readonly sourceCredentialHash: string;
  readonly ttlSecs: number;
  readonly rebindWindow?: SigningRebindWindow;
}

export interface SigningRebindProofResult {
  readonly proofType: SigningRebindProofType;
  readonly alg: "EdDSA";
  readonly signature: string;
  readonly signerDid: string;
  readonly targetDid: string;
  readonly keyVersion: number;
  readonly expiresAt: number;
  readonly expectedChildIat?: number;
  readonly expectedChildExp?: number;
}

export interface BuildSigningRebindFactsInput {
  readonly crypto: SigningCrypto;
  readonly targetNode: string;
  readonly keyResource: string;
  readonly proofType?: SigningRebindProofType;
  readonly targetDid: string;
  readonly witnessAudience: string;
  readonly nonce: string;
  readonly sourceCredentialHash: string;
  readonly ttlSecs: number;
  readonly rebindWindow?: SigningRebindWindow;
  readonly body: Json;
}

export interface BuildSigningRebindSiweInput {
  readonly targetNode: string;
  readonly keyResource: string;
  readonly proofType?: SigningRebindProofType;
  readonly targetDid: string;
  readonly witnessAudience: string;
  readonly nonce: string;
  readonly sourceCredentialHash: string;
  readonly ttlSecs: number;
  readonly rebindWindow?: SigningRebindWindow;
}

export interface SigningKeyDescriptor {
  ownerDid: string;
  keyPath: string;
  purpose: typeof SIGNING_KEY_PURPOSE;
  alg: "EdDSA";
  holderDid: string;
  jwk: SigningEd25519PublicJwk;
  keyVersion: number;
  state: string;
  deletable: boolean;
  appAlias?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SignKbJwtResult {
  presentation: string;
  kbJwt: string;
  holderDid: string;
  sdHash: string;
  keyVersion: number;
  issuedAt: number;
  expiresAt?: number;
}

export interface SigningKeyDeleteReceipt {
  deleted: true;
  ownerDid: string;
  keyPath: string;
  holderDid: string;
  deletedAt: string;
  ledgerSeq?: number;
}

const DESCRIBE_ABILITIES: Readonly<Record<string, true>> = Object.assign(
  Object.create(null) as Record<string, true>,
  {
    [SIGNING_KEY_CREATE_ABILITY]: true as const,
    [SIGNING_SIGN_KB_JWT_ABILITY]: true as const,
    [SIGNING_KEY_BLOCK_ABILITY]: true as const,
    [SIGNING_KEY_UNBLOCK_ABILITY]: true as const,
  },
);

/** Requires an exact signing key URN (`kind: "key"`), refusing prefixes or invalid strings. */
export function requireSigningKeyTarget(resource: string): ParsedSigningKeyResource {
  let parsed;
  try {
    parsed = parseSigningResource(resource);
  } catch (error) {
    throw new SigningKeyError(
      "INVALID_KEY_TARGET",
      `not a valid signing key resource: ${safeEcho(error instanceof Error ? error.message : error)}`,
      { cause: error },
    );
  }
  if (parsed.kind !== "key") {
    throw new SigningKeyError(
      "INVALID_KEY_TARGET",
      "a signing key prefix cannot be an invocation target; an exact key is required",
    );
  }
  return parsed;
}

export function buildSigningKeyAdminFacts(input: {
  crypto: SigningCrypto;
  targetNode: string;
  keyResource: string;
  action: string;
  body: Json;
}): Record<string, unknown> {
  const key = requireSigningKeyTarget(input.keyResource);
  return {
    type: SIGNING_KEY_ADMIN_FACT_TYPE,
    targetNode: input.targetNode,
    ownerDid: key.ownerDid,
    keyPath: key.path,
    action: input.action,
    bodyHash: canonicalHashHex(input.crypto.sha256, input.body),
  };
}

export function buildSigningKeyDescribeFacts(input: {
  targetNode: string;
  keyResource: string;
}): Record<string, unknown> {
  const key = requireSigningKeyTarget(input.keyResource);
  return {
    type: SIGNING_KEY_DESCRIBE_FACT_TYPE,
    targetNode: input.targetNode,
    ownerDid: key.ownerDid,
    keyPath: key.path,
  };
}

export function buildSigningKbJwtFacts(input: {
  crypto: SigningCrypto;
  targetNode: string;
  keyResource: string;
  aud: string;
  sdHash: string;
  body: Json;
}): Record<string, unknown> {
  const key = requireSigningKeyTarget(input.keyResource);
  return {
    type: SIGNING_KB_JWT_FACT_TYPE,
    targetNode: input.targetNode,
    ownerDid: key.ownerDid,
    keyPath: key.path,
    purpose: SIGNING_KEY_PURPOSE,
    aud: input.aud,
    sdHash: input.sdHash,
    bodyHash: canonicalHashHex(input.crypto.sha256, input.body),
  };
}

export function buildSigningKeyDeleteFacts(input: {
  crypto: SigningCrypto;
  targetNode: string;
  keyResource: string;
  nonce: string;
  body: Json;
}): Record<string, unknown> {
  const key = requireSigningKeyTarget(input.keyResource);
  return {
    type: SIGNING_KEY_DELETE_FACT_TYPE,
    targetNode: input.targetNode,
    ownerDid: key.ownerDid,
    keyPath: key.path,
    nonce: input.nonce,
    bodyHash: canonicalHashHex(input.crypto.sha256, input.body),
  };
}

function rebindWindowToJson(window: SigningRebindWindow): { [key: string]: Json } {
  const out: { [key: string]: Json } = {
    sourceIat: window.sourceIat,
    sourceExp: window.sourceExp,
    originalVerifiedAt: window.originalVerifiedAt,
    issuerNotBeforeMs: window.issuerNotBeforeMs,
  };
  if (window.issuerRetiredAtMs !== undefined) {
    out.issuerRetiredAtMs = window.issuerRetiredAtMs;
  }
  return out;
}

/** Builds the `signing-rebind/v1` UCAN invocation fact required by `POST /signing/key-actions/rebind-proof`. */
export function buildSigningRebindFacts(input: BuildSigningRebindFactsInput): Record<string, unknown> {
  const key = requireSigningKeyTarget(input.keyResource);
  const proofType = input.proofType ?? REBIND_TARGET_POP_TYPE;
  return {
    type: SIGNING_REBIND_FACT_TYPE,
    targetNode: input.targetNode,
    ownerDid: key.ownerDid,
    keyPath: key.path,
    proofType,
    targetDid: input.targetDid,
    witnessAudience: input.witnessAudience,
    nonce: input.nonce,
    sourceCredentialHash: input.sourceCredentialHash,
    ttlSecs: input.ttlSecs,
    ...(input.rebindWindow !== undefined ? { rebindWindow: rebindWindowToJson(input.rebindWindow) } : {}),
    bodyHash: canonicalHashHex(input.crypto.sha256, input.body),
  };
}

/** Builds the SIWE `uri` (`urn:tinycloud:signing:rebind:<nodeDid>`) for `POST /signing/key-actions/rebind-proof`. */
export function buildSigningRebindSiweUri(targetNode: string): string {
  if (typeof targetNode !== "string" || targetNode.length === 0) {
    throw new SigningKeyError("INVALID_INPUT", "targetNode must be a non-empty string");
  }
  return `${SIGNING_REBIND_URI_PREFIX}${targetNode}`;
}

/** Builds the single-capability zero-proof ReCap resource (`urn:recap:...`) for `POST /signing/key-actions/rebind-proof`. */
export function buildSigningRebindRecapResource(keyResource: string): string {
  const key = requireSigningKeyTarget(keyResource);
  const keyUrn = formatSigningKeyResource(key.ownerDid, key.path);
  const payload: Json = {
    att: {
      [keyUrn]: {
        [SIGNING_KEY_CREATE_ABILITY]: [{}],
      },
    },
    prf: [],
  };
  return `urn:recap:${encodeBase64UrlBytes(utf8Encode(canonicalize(payload)))}`;
}

/** Builds the exact EIP-4361 SIWE statement expected by `rebind_siwe_statement` on `tinycloud-node`. */
export function buildSigningRebindSiweStatement(input: BuildSigningRebindSiweInput): string {
  const key = requireSigningKeyTarget(input.keyResource);
  const keyUrn = formatSigningKeyResource(key.ownerDid, key.path);
  const proofType = input.proofType ?? REBIND_TARGET_POP_TYPE;
  let lead =
    `Authorize TinyCloud signing key re-bind ${proofType} on ${input.targetNode}` +
    ` at ${keyUrn} for ${input.targetDid} to ${input.witnessAudience}` +
    ` (nonce ${input.nonce}, source ${input.sourceCredentialHash}, ttl ${input.ttlSecs}s).`;
  if (input.rebindWindow !== undefined) {
    const w = input.rebindWindow;
    const retired = w.issuerRetiredAtMs !== undefined ? String(w.issuerRetiredAtMs) : "none";
    lead += ` [window ${w.sourceIat}/${w.sourceExp}/${w.originalVerifiedAt}/${w.issuerNotBeforeMs}/${retired}]`;
  }
  return (
    `${lead} I further authorize the stated URI to perform the following actions on my behalf:` +
    ` (1) 'tinycloud.signing': 'key.create' for '${keyUrn}'.`
  );
}

/** Builds complete direct-owner SIWE/ReCap authorization parameters for `POST /signing/key-actions/rebind-proof`. */
export function buildSigningRebindSiweAuth(
  input: BuildSigningRebindSiweInput,
): SigningRebindSiweAuthParams {
  const key = requireSigningKeyTarget(input.keyResource);
  const keyUrn = formatSigningKeyResource(key.ownerDid, key.path);
  return {
    uri: buildSigningRebindSiweUri(input.targetNode),
    statement: buildSigningRebindSiweStatement(input),
    recapResource: buildSigningRebindRecapResource(keyUrn),
    resource: keyUrn,
    action: SIGNING_KEY_CREATE_ABILITY,
    proofs: [],
    maxLifetimeSeconds: MAX_SIGNING_REBIND_TTL_SECONDS,
  };
}

function invalidResponse(detail: string): SigningKeyError {
  return new SigningKeyError("INVALID_RESPONSE", `node returned invalid ${detail}`);
}

function unwrapDescriptor(body: unknown): unknown {
  const outer = (typeof body === "object" && body !== null ? body : {}) as { descriptor?: unknown };
  return typeof outer.descriptor === "object" && outer.descriptor !== null ? outer.descriptor : body;
}

function parseSigningKeyDescriptor(
  body: unknown,
  expectedOwnerDid: string,
  expectedPath: string,
): SigningKeyDescriptor {
  const record = unwrapDescriptor(body) as Record<string, unknown>;
  if (typeof record !== "object" || record === null || Array.isArray(record)) {
    throw invalidResponse("signing key descriptor");
  }
  if (record.ownerDid !== expectedOwnerDid || record.keyPath !== expectedPath) {
    throw invalidResponse("signing key descriptor (ownerDid or keyPath mismatch)");
  }
  if (record.purpose !== SIGNING_KEY_PURPOSE || record.alg !== "EdDSA") {
    throw invalidResponse("signing key descriptor (purpose or alg mismatch)");
  }
  const parsedDid = parseSigningDidKey(record.holderDid);
  const parsedJwk = parseSigningEd25519Jwk(record.jwk);
  if (!parsedDid || !parsedJwk || parsedJwk.did !== parsedDid.did) {
    throw invalidResponse("signing key descriptor (holderDid/jwk mismatch)");
  }
  if (
    typeof record.keyVersion !== "number" ||
    !Number.isSafeInteger(record.keyVersion) ||
    record.keyVersion < 1 ||
    typeof record.state !== "string" ||
    record.state.length === 0 ||
    record.deletable !== true
  ) {
    throw invalidResponse("signing key descriptor (metadata)");
  }
  let appAlias: string | undefined;
  if (record.appAlias !== undefined) {
    if (typeof record.appAlias !== "string") {
      throw invalidResponse("signing key descriptor (appAlias)");
    }
    try {
      appAlias = assertOpaqueAppAlias(record.appAlias);
    } catch (error) {
      throw new SigningKeyError("INVALID_RESPONSE", "signing key descriptor carries non-opaque appAlias", {
        cause: error,
      });
    }
  }
  return {
    ownerDid: expectedOwnerDid,
    keyPath: expectedPath,
    purpose: SIGNING_KEY_PURPOSE,
    alg: "EdDSA",
    holderDid: parsedDid.did,
    jwk: parsedJwk.jwk,
    keyVersion: record.keyVersion,
    state: record.state,
    deletable: true,
    ...(appAlias !== undefined ? { appAlias } : {}),
    ...(typeof record.createdAt === "string" ? { createdAt: record.createdAt } : {}),
    ...(typeof record.updatedAt === "string" ? { updatedAt: record.updatedAt } : {}),
  };
}

function isAsciiString(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x7f) return false;
  }
  return true;
}

function isPlainObjectRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function decodeJwtObjectSegment(
  segment: string,
  errorCode: "INVALID_INPUT" | "INVALID_RESPONSE",
  label: string,
): Record<string, unknown> {
  const bytes = decodeBase64UrlBytes(segment);
  if (!bytes) {
    throw new SigningKeyError(errorCode, `${label} is not valid unpadded base64url`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new SigningKeyError(errorCode, `${label} is not valid UTF-8 JSON`);
  }
  if (!isPlainObjectRecord(parsed)) {
    throw new SigningKeyError(errorCode, `${label} must be a JSON object`);
  }
  return parsed;
}

function extractSdJwtInfo(sdJwtWithoutKb: string): {
  disclosedNames: string[];
  cnfDid: string;
} {
  if (typeof sdJwtWithoutKb !== "string" || sdJwtWithoutKb.length === 0 || !isAsciiString(sdJwtWithoutKb)) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb must be a non-empty ASCII string");
  }
  if (sdJwtWithoutKb.length > MAX_SD_JWT_CHARS) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb exceeds maximum presentation length");
  }
  const parts = sdJwtWithoutKb.split("~");
  if (parts.length < 2 || parts[parts.length - 1] !== "") {
    throw new SigningKeyError(
      "INVALID_INPUT",
      "sdJwtWithoutKb must end with ~ and omit any trailing kb+jwt",
    );
  }
  const jwtSegments = parts[0]!.split(".");
  if (jwtSegments.length !== 3 || jwtSegments.some((segment) => segment.length === 0)) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb issuer JWT must have three non-empty segments");
  }
  decodeJwtObjectSegment(jwtSegments[0]!, "INVALID_INPUT", "sdJwtWithoutKb header");
  const payload = decodeJwtObjectSegment(jwtSegments[1]!, "INVALID_INPUT", "sdJwtWithoutKb payload");
  if (!decodeBase64UrlBytes(jwtSegments[2]!)) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb signature segment is invalid base64url");
  }
  if (!isPlainObjectRecord(payload.cnf)) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb payload must include a cnf object");
  }
  const cnfKeys = Object.keys(payload.cnf);
  if (cnfKeys.length !== 1 || cnfKeys[0] !== "jwk") {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb payload cnf must contain only jwk");
  }
  const parsedCnf = parseSigningEd25519Jwk(payload.cnf.jwk);
  if (!parsedCnf) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb payload cnf.jwk must be a canonical Ed25519 OKP JWK");
  }
  if (typeof payload.sub !== "string" || payload.sub !== parsedCnf.did) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb payload must include sub matching cnf.jwk");
  }

  const disclosures = parts.slice(1, -1);
  if (disclosures.some((d) => d.length === 0)) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb contains an empty disclosure segment");
  }
  const names: string[] = [];
  for (const disclosure of disclosures) {
    const rawBytes = decodeBase64UrlBytes(disclosure);
    if (!rawBytes) {
      throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb contains invalid base64url disclosure");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBytes));
    } catch {
      throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb disclosure is not valid UTF-8 JSON");
    }
    if (!Array.isArray(parsed) || parsed.length !== 3 || typeof parsed[1] !== "string" || parsed[1].length === 0) {
      throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb disclosure must be [salt, name, value]");
    }
    names.push(parsed[1]);
  }
  return { disclosedNames: names, cnfDid: parsedCnf.did };
}

const REBIND_WINDOW_ALLOWED_KEYS: Readonly<Record<string, true>> = Object.assign(
  Object.create(null) as Record<string, true>,
  {
    sourceIat: true as const,
    sourceExp: true as const,
    originalVerifiedAt: true as const,
    issuerNotBeforeMs: true as const,
    issuerRetiredAtMs: true as const,
  },
);

function normalizeSigningRebindWindow(window: SigningRebindWindow): SigningRebindWindow {
  if (!isPlainObjectRecord(window)) {
    throw new SigningKeyError("INVALID_INPUT", "rebindWindow must be an object");
  }
  for (const key of Object.keys(window)) {
    if (REBIND_WINDOW_ALLOWED_KEYS[key] !== true) {
      throw new SigningKeyError("INVALID_INPUT", `rebindWindow contains unsupported field ${safeEcho(key)}`);
    }
  }
  if (
    typeof window.sourceIat !== "number" ||
    !Number.isSafeInteger(window.sourceIat) ||
    window.sourceIat <= 0
  ) {
    throw new SigningKeyError("INVALID_INPUT", "rebindWindow.sourceIat must be a positive integer");
  }
  if (
    typeof window.sourceExp !== "number" ||
    !Number.isSafeInteger(window.sourceExp) ||
    window.sourceExp <= window.sourceIat
  ) {
    throw new SigningKeyError("INVALID_INPUT", "rebindWindow.sourceExp must exceed sourceIat");
  }
  if (
    typeof window.originalVerifiedAt !== "number" ||
    !Number.isSafeInteger(window.originalVerifiedAt) ||
    window.originalVerifiedAt <= 0
  ) {
    throw new SigningKeyError("INVALID_INPUT", "rebindWindow.originalVerifiedAt must be a positive integer");
  }
  if (
    typeof window.issuerNotBeforeMs !== "number" ||
    !Number.isSafeInteger(window.issuerNotBeforeMs) ||
    window.issuerNotBeforeMs < 0
  ) {
    throw new SigningKeyError("INVALID_INPUT", "rebindWindow.issuerNotBeforeMs must be a non-negative integer");
  }
  if (
    window.issuerRetiredAtMs !== undefined &&
    (typeof window.issuerRetiredAtMs !== "number" ||
      !Number.isSafeInteger(window.issuerRetiredAtMs) ||
      window.issuerRetiredAtMs <= window.issuerNotBeforeMs)
  ) {
    throw new SigningKeyError(
      "INVALID_INPUT",
      "rebindWindow.issuerRetiredAtMs must be an integer greater than issuerNotBeforeMs",
    );
  }
  return {
    sourceIat: window.sourceIat,
    sourceExp: window.sourceExp,
    originalVerifiedAt: window.originalVerifiedAt,
    issuerNotBeforeMs: window.issuerNotBeforeMs,
    ...(window.issuerRetiredAtMs !== undefined
      ? { issuerRetiredAtMs: window.issuerRetiredAtMs }
      : {}),
  };
}

function validateRebindTargetDid(
  ownerDid: string,
  proofType: SigningRebindProofType,
  targetDid: string,
): string {
  if (typeof targetDid !== "string" || targetDid.length === 0) {
    throw new SigningKeyError("INVALID_INPUT", "targetDid must be a non-empty DID string");
  }
  if (proofType === REBIND_TARGET_POP_TYPE) {
    const parsed = parseSigningDidKey(targetDid);
    if (!parsed) {
      throw new SigningKeyError(
        "INVALID_INPUT",
        "targetDid must be a canonical Ed25519 did:key for rebind-target-pop/v1",
      );
    }
    return parsed.did;
  }
  if (targetDid.startsWith("did:pkh:eip155:")) {
    let canonicalTarget: string;
    try {
      canonicalTarget = assertCanonicalSigningOwner(targetDid);
    } catch (error) {
      throw new SigningKeyError(
        "INVALID_INPUT",
        safeEcho(error instanceof Error ? error.message : error),
        { cause: error },
      );
    }
    if (canonicalTarget !== ownerDid) {
      throw new SigningKeyError("OWNER_REQUIRED", "did:pkh targetDid must match owner", {
        nodeCode: "owner_required",
      });
    }
    return canonicalTarget;
  }
  if (targetDid.startsWith("did:key:z")) {
    const parsed = parseSigningDidKey(targetDid);
    if (!parsed) {
      throw new SigningKeyError("INVALID_INPUT", "did:key targetDid is not a valid Ed25519 key");
    }
    return parsed.did;
  }
  throw new SigningKeyError("INVALID_INPUT", "targetDid must be a valid did:key or same-owner did:pkh");
}

function mapValidationError(error: unknown): never {
  if (error instanceof SigningValidationError) {
    if (error.code === "WITNESS_AUDIENCE_FORBIDDEN") {
      throw new SigningKeyError("WITNESS_AUDIENCE_FORBIDDEN", error.message, {
        cause: error,
        nodeCode: "witness_audience_forbidden",
      });
    }
    if (error.code === "INVALID_CAVEATS") {
      throw new SigningKeyError("CAVEAT_VIOLATION", error.message, {
        cause: error,
        nodeCode: "caveat_violation",
      });
    }
    if (error.code === "INVALID_AUDIENCE") {
      throw new SigningKeyError("INVALID_AUDIENCE", error.message, { cause: error });
    }
    throw new SigningKeyError("INVALID_INPUT", error.message, { cause: error });
  }
  throw error;
}

async function safeText(response: Response): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

export class SigningKeyClient {
  private readonly nodeInfo = new Map<string, Promise<string>>();

  constructor(private readonly config: SigningKeyClientConfig) {}

  private ownerFor(options?: SigningKeyCallOptions): string {
    const raw = options?.ownerDid ?? this.config.defaultOwnerDid();
    try {
      return assertCanonicalSigningOwner(raw);
    } catch (error) {
      throw new SigningKeyError(
        "INVALID_KEY_TARGET",
        safeEcho(error instanceof Error ? error.message : error),
        { cause: error },
      );
    }
  }

  private keyUrn(ownerDid: string, path: string): string {
    try {
      return formatSigningKeyResource(ownerDid, path);
    } catch (error) {
      throw new SigningKeyError(
        "INVALID_KEY_TARGET",
        safeEcho(error instanceof Error ? error.message : error),
        { cause: error },
      );
    }
  }

  private async requireNode(ownerDid: string): Promise<{ url: string; nodeDid: string }> {
    const route = this.config.resolveNode === undefined ? undefined : await this.config.resolveNode(ownerDid);
    const url = route?.url ?? this.config.host;
    const cacheKey = `${url} ${route?.nodeDid ?? ""}`;
    let pending = this.nodeInfo.get(cacheKey);
    if (pending === undefined) {
      const read = this.readNodeInfo(url, route?.nodeDid);
      pending = read;
      this.nodeInfo.set(cacheKey, read);
      read.catch(() => {
        if (this.nodeInfo.get(cacheKey) === read) this.nodeInfo.delete(cacheKey);
      });
    }
    return { url, nodeDid: await pending };
  }

  private async readNodeInfo(url: string, expectedDid: string | undefined): Promise<string> {
    const response = await this.config.fetch(`${url}/info`);
    if (!response.ok) {
      throw mapNodeSigningError(response.status, await safeText(response), "failed to read node info");
    }
    const info = (await response.json()) as { nodeId?: unknown; features?: unknown };
    if (!nodeSupportsSigningKeys(info)) {
      throw new SigningKeyError(
        "SIGNING_KEYS_UNSUPPORTED",
        "this node does not support signing keys",
      );
    }
    if (typeof info.nodeId !== "string" || info.nodeId.length === 0) {
      throw invalidResponse("/info response (nodeId missing)");
    }
    if (expectedDid !== undefined && info.nodeId !== expectedDid) {
      throw new SigningKeyError(
        "NODE_IDENTITY_MISMATCH",
        "the node's /info identity does not match its verified identity",
      );
    }
    return info.nodeId;
  }

  /** Clears cached `/info` feature reads so later calls re-read node capabilities. */
  refreshNodeInfo(): void {
    this.nodeInfo.clear();
  }

  /** Creates a non-exportable `sd-jwt-kb/v1` key under `urn:tinycloud:signing:<owner>:credentials/<path>`. */
  async createKey(path: string, options?: CreateSigningKeyOptions): Promise<SigningKeyDescriptor> {
    const ownerDid = this.ownerFor(options);
    const keyResource = this.keyUrn(ownerDid, path);
    let appAlias: string | undefined;
    if (options?.appAlias !== undefined) {
      try {
        appAlias = assertOpaqueAppAlias(options.appAlias);
      } catch (error) {
        mapValidationError(error);
      }
    }
    const body: Json = {
      keyPath: path,
      purpose: SIGNING_KEY_PURPOSE,
      deletable: true,
      ...(appAlias !== undefined ? { appAlias } : {}),
    };
    const { url, nodeDid: targetNode } = await this.requireNode(ownerDid);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action: SIGNING_KEY_CREATE_ABILITY,
      facts: buildSigningKeyAdminFacts({
        crypto: this.config.crypto,
        targetNode,
        keyResource,
        action: SIGNING_KEY_CREATE_ABILITY,
        body,
      }),
    });
    const response = await this.config.fetch(`${url}/signing/keys`, {
      method: "POST",
      headers: {
        Authorization: signed.authorization,
        "Content-Type": "application/json",
      },
      body: canonicalize(body),
    });
    if (!response.ok) {
      throw mapNodeSigningError(response.status, await safeText(response), `failed to ${SIGNING_KEY_CREATE_ABILITY}`);
    }
    return parseSigningKeyDescriptor(await response.json(), ownerDid, path);
  }

  /** Authenticated GET for a signing key's public descriptor, or `null` on `key_not_found`. */
  async describeKey(
    path: string,
    options?: DescribeSigningKeyOptions,
  ): Promise<SigningKeyDescriptor | null> {
    const ownerDid = this.ownerFor(options);
    const keyResource = this.keyUrn(ownerDid, path);
    const ability = options?.ability ?? SIGNING_SIGN_KB_JWT_ABILITY;
    if (DESCRIBE_ABILITIES[ability] !== true) {
      throw new SigningKeyError("INVALID_KEY_TARGET", `${safeEcho(ability)} cannot describe a signing key`, {
        input: ability,
      });
    }
    const { url, nodeDid: targetNode } = await this.requireNode(ownerDid);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action: ability,
      facts: buildSigningKeyDescribeFacts({ targetNode, keyResource }),
    });
    const response = await this.config.fetch(`${url}/signing/keys/${ownerDid}/credentials/${path}`, {
      method: "GET",
      headers: { Authorization: signed.authorization },
    });
    if (response.status === 404) {
      const error = mapNodeSigningError(404, await safeText(response), "failed to describe signing key");
      if (error.code === "KEY_NOT_FOUND") return null;
      throw error;
    }
    if (!response.ok) {
      throw mapNodeSigningError(response.status, await safeText(response), "failed to describe signing key");
    }
    return parseSigningKeyDescriptor(await response.json(), ownerDid, path);
  }

  /**
   * Signs an RFC 9901 `kb+jwt` after checking mandatory `allowedDisclosures`, `allowedAudiences`,
   * and refusing any witness origin as an audience.
   */
  async signKbJwt(
    path: string,
    input: SignKbJwtInput,
    options?: SigningKeyCallOptions,
  ): Promise<SignKbJwtResult> {
    const ownerDid = this.ownerFor(options);
    const keyResource = this.keyUrn(ownerDid, path);

    let cleanAud: string;
    let cleanCaveats: SigningCaveats;
    try {
      cleanAud = assertValidSigningAudience(input.aud, this.config.witnessOrigins);
      cleanCaveats = validateSigningCaveats(input.caveats, { witnessOrigins: this.config.witnessOrigins });
    } catch (error) {
      mapValidationError(error);
    }

    if (!cleanCaveats.allowedAudiences.includes(cleanAud)) {
      throw new SigningKeyError(
        "CAVEAT_VIOLATION",
        `audience ${cleanAud} is not permitted by allowedAudiences`,
        { nodeCode: "caveat_violation" },
      );
    }
    if (typeof input.nonce !== "string" || !NONCE_RE.test(input.nonce)) {
      throw new SigningKeyError("INVALID_INPUT", "nonce must be at least 22 base62 characters");
    }
    if (input.ttlSecs !== undefined) {
      if (typeof input.ttlSecs !== "number" || !Number.isSafeInteger(input.ttlSecs) || input.ttlSecs <= 0) {
        throw new SigningKeyError("INVALID_INPUT", "ttlSecs must be a positive integer");
      }
      if (input.ttlSecs > cleanCaveats.maxTtlSeconds) {
        throw new SigningKeyError(
          "CAVEAT_VIOLATION",
          `ttlSecs (${input.ttlSecs}) exceeds caveats.maxTtlSeconds (${cleanCaveats.maxTtlSeconds})`,
          { nodeCode: "caveat_violation" },
        );
      }
    }

    const { disclosedNames, cnfDid } = extractSdJwtInfo(input.sdJwtWithoutKb);
    for (const claimName of disclosedNames) {
      const pointer = `/${claimName}`;
      if (!cleanCaveats.allowedDisclosures.includes(pointer)) {
        throw new SigningKeyError(
          "CAVEAT_VIOLATION",
          `disclosure ${pointer} is not permitted by allowedDisclosures`,
          { nodeCode: "caveat_violation" },
        );
      }
    }

    const sdHash = encodeBase64UrlBytes(this.config.crypto.sha256(utf8Encode(input.sdJwtWithoutKb)));
    if (!SD_HASH_RE.test(sdHash)) {
      throw new SigningKeyError("INVALID_INPUT", "computed sdHash must be a base64url SHA-256 digest");
    }
    const body: Json = {
      keyPath: path,
      aud: cleanAud,
      nonce: input.nonce,
      sdJwtWithoutKb: input.sdJwtWithoutKb,
      sdHash,
      caveats: {
        allowedDisclosures: [...cleanCaveats.allowedDisclosures],
        allowedAudiences: [...cleanCaveats.allowedAudiences],
        credentialProfile: cleanCaveats.credentialProfile,
        credentialType: cleanCaveats.credentialType,
        maxTtlSeconds: cleanCaveats.maxTtlSeconds,
        maxInvocations: cleanCaveats.maxInvocations,
      },
      ...(input.ttlSecs !== undefined ? { ttlSecs: input.ttlSecs } : {}),
    };

    const { url, nodeDid: targetNode } = await this.requireNode(ownerDid);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action: SIGNING_SIGN_KB_JWT_ABILITY,
      facts: buildSigningKbJwtFacts({
        crypto: this.config.crypto,
        targetNode,
        keyResource,
        aud: cleanAud,
        sdHash,
        body,
      }),
    });
    const response = await this.config.fetch(`${url}/signing/sign/kb-jwt`, {
      method: "POST",
      headers: {
        Authorization: signed.authorization,
        "Content-Type": "application/json",
      },
      body: canonicalize(body),
    });
    if (!response.ok) {
      throw mapNodeSigningError(response.status, await safeText(response), "failed to sign kb+jwt");
    }

    const result = (await response.json()) as Record<string, unknown>;
    if (typeof result !== "object" || result === null || Array.isArray(result)) {
      throw invalidResponse("sign.kb-jwt result");
    }
    const parsedDid = parseSigningDidKey(result.holderDid);
    if (!parsedDid) {
      throw invalidResponse("sign.kb-jwt holderDid");
    }
    if (parsedDid.did !== cnfDid) {
      throw invalidResponse("sign.kb-jwt holderDid (does not match credential cnf.jwk)");
    }
    if (typeof result.kbJwt !== "string" || result.kbJwt.length === 0) {
      throw invalidResponse("sign.kb-jwt token");
    }
    const kbSegments = result.kbJwt.split(".");
    if (kbSegments.length !== 3 || kbSegments.some((s) => s.length === 0)) {
      throw invalidResponse("sign.kb-jwt token");
    }
    const [kbHeaderB64, kbPayloadB64, kbSigB64] = kbSegments as [string, string, string];
    const kbHeader = decodeJwtObjectSegment(kbHeaderB64, "INVALID_RESPONSE", "sign.kb-jwt header");
    if (Object.keys(kbHeader).sort().join() !== "alg,typ" || kbHeader.alg !== "EdDSA" || kbHeader.typ !== "kb+jwt") {
      throw invalidResponse("sign.kb-jwt header");
    }
    const kbPayload = decodeJwtObjectSegment(kbPayloadB64, "INVALID_RESPONSE", "sign.kb-jwt payload");
    if (Object.keys(kbPayload).sort().join() !== "aud,iat,nonce,sd_hash") {
      throw invalidResponse("sign.kb-jwt payload");
    }
    if (kbPayload.aud !== cleanAud || kbPayload.nonce !== input.nonce || kbPayload.sd_hash !== sdHash) {
      throw invalidResponse("sign.kb-jwt payload claims mismatch");
    }
    if (
      typeof result.keyVersion !== "number" ||
      !Number.isSafeInteger(result.keyVersion) ||
      result.keyVersion < 1 ||
      typeof result.issuedAt !== "number" ||
      !Number.isSafeInteger(result.issuedAt) ||
      result.issuedAt <= 0
    ) {
      throw invalidResponse("sign.kb-jwt metadata");
    }
    if (
      typeof kbPayload.iat !== "number" ||
      !Number.isSafeInteger(kbPayload.iat) ||
      kbPayload.iat <= 0 ||
      kbPayload.iat !== result.issuedAt
    ) {
      throw invalidResponse("sign.kb-jwt iat mismatch");
    }
    const effectiveTtlSecs = input.ttlSecs ?? cleanCaveats.maxTtlSeconds;
    let expiresAt: number | undefined;
    if (result.expiresAt !== undefined) {
      if (
        typeof result.expiresAt !== "number" ||
        !Number.isSafeInteger(result.expiresAt) ||
        result.expiresAt <= result.issuedAt ||
        result.expiresAt > result.issuedAt + effectiveTtlSecs
      ) {
        throw invalidResponse("sign.kb-jwt expiresAt");
      }
      expiresAt = result.expiresAt;
    }
    const kbSig = decodeBase64UrlBytes(kbSigB64);
    if (!kbSig || !verifyStrictEd25519(kbSig, utf8Encode(`${kbHeaderB64}.${kbPayloadB64}`), parsedDid.publicKey)) {
      throw invalidResponse("sign.kb-jwt signature");
    }

    const expectedPresentation = `${input.sdJwtWithoutKb}${result.kbJwt}`;
    if (expectedPresentation.length > MAX_SD_JWT_CHARS) {
      throw invalidResponse("sign.kb-jwt presentation (exceeds max length)");
    }
    if (result.presentation !== expectedPresentation) {
      throw invalidResponse("sign.kb-jwt presentation mismatch");
    }
    if (result.sdHash !== sdHash) {
      throw invalidResponse("sign.kb-jwt sdHash mismatch");
    }

    return {
      presentation: expectedPresentation,
      kbJwt: result.kbJwt,
      holderDid: parsedDid.did,
      sdHash,
      keyVersion: result.keyVersion,
      issuedAt: result.issuedAt,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
    };
  }

  /**
   * Requests a domain-separated Ed25519 credential re-bind proof (`rebind-target-pop/v1` or
   * `rebind-source-proof/v1`) from `POST /signing/key-actions/rebind-proof` using direct owner-root
   * authorization (`tinycloud.signing/key.create`, 0 proofs, `signing-rebind/v1` facts or SIWE ReCap).
   */
  async rebindProof(
    path: string,
    input: SigningRebindProofInput,
    options?: SigningKeyCallOptions,
  ): Promise<SigningRebindProofResult> {
    const ownerDid = this.ownerFor(options);
    const keyResource = this.keyUrn(ownerDid, path);
    const proofType = input.proofType ?? REBIND_TARGET_POP_TYPE;
    if (proofType !== REBIND_TARGET_POP_TYPE && proofType !== REBIND_SOURCE_PROOF_TYPE) {
      throw new SigningKeyError(
        "INVALID_INPUT",
        "proofType must be tinycloud.credentials/rebind-target-pop/v1 or tinycloud.credentials/rebind-source-proof/v1",
      );
    }

    let witnessAudience: string;
    try {
      witnessAudience = assertValidWitnessAudience(input.witnessAudience, this.config.witnessOrigins);
    } catch (error) {
      mapValidationError(error);
    }
    if (typeof input.nonce !== "string" || !REBIND_NONCE_RE.test(input.nonce)) {
      throw new SigningKeyError("INVALID_INPUT", "nonce must be 22 to 256 alphanumeric characters");
    }
    if (
      typeof input.sourceCredentialHash !== "string" ||
      !SD_HASH_RE.test(input.sourceCredentialHash) ||
      decodeBase64UrlBytes(input.sourceCredentialHash)?.length !== 32
    ) {
      throw new SigningKeyError(
        "INVALID_INPUT",
        "sourceCredentialHash must be a canonical 43-character base64url SHA-256 digest",
      );
    }
    if (
      typeof input.ttlSecs !== "number" ||
      !Number.isSafeInteger(input.ttlSecs) ||
      input.ttlSecs < 1 ||
      input.ttlSecs > MAX_SIGNING_REBIND_TTL_SECONDS
    ) {
      throw new SigningKeyError(
        "INVALID_INPUT",
        `ttlSecs must be an integer between 1 and ${MAX_SIGNING_REBIND_TTL_SECONDS}`,
      );
    }
    const targetDid = validateRebindTargetDid(ownerDid, proofType, input.targetDid);
    const rebindWindow =
      input.rebindWindow !== undefined ? normalizeSigningRebindWindow(input.rebindWindow) : undefined;

    const body: Json = {
      keyPath: path,
      proofType,
      targetDid,
      witnessAudience,
      nonce: input.nonce,
      sourceCredentialHash: input.sourceCredentialHash,
      ttlSecs: input.ttlSecs,
      ...(rebindWindow !== undefined ? { rebindWindow: rebindWindowToJson(rebindWindow) } : {}),
    };

    const { url, nodeDid: targetNode } = await this.requireNode(ownerDid);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action: SIGNING_KEY_CREATE_ABILITY,
      directOwnerOnly: true,
      facts: buildSigningRebindFacts({
        crypto: this.config.crypto,
        targetNode,
        keyResource,
        proofType,
        targetDid,
        witnessAudience,
        nonce: input.nonce,
        sourceCredentialHash: input.sourceCredentialHash,
        ttlSecs: input.ttlSecs,
        ...(rebindWindow !== undefined ? { rebindWindow } : {}),
        body,
      }),
      siwe: buildSigningRebindSiweAuth({
        targetNode,
        keyResource,
        proofType,
        targetDid,
        witnessAudience,
        nonce: input.nonce,
        sourceCredentialHash: input.sourceCredentialHash,
        ttlSecs: input.ttlSecs,
        ...(rebindWindow !== undefined ? { rebindWindow } : {}),
      }),
    });

    const response = await this.config.fetch(`${url}/signing/key-actions/rebind-proof`, {
      method: "POST",
      headers: {
        Authorization: signed.authorization,
        "Content-Type": "application/json",
      },
      body: canonicalize(body),
    });
    if (!response.ok) {
      throw mapNodeSigningError(response.status, await safeText(response), "failed to sign rebind proof");
    }

    const result = (await response.json()) as Record<string, unknown>;
    if (!isPlainObjectRecord(result)) {
      throw invalidResponse("rebind-proof result");
    }
    if (result.proofType !== proofType || result.alg !== "EdDSA") {
      throw invalidResponse("rebind-proof metadata (proofType or alg)");
    }
    if (
      typeof result.signature !== "string" ||
      result.signature.includes(".") ||
      decodeBase64UrlBytes(result.signature)?.length !== 64
    ) {
      throw invalidResponse("rebind-proof signature format");
    }
    const parsedSignerDid = parseSigningDidKey(result.signerDid);
    if (!parsedSignerDid || result.targetDid !== targetDid) {
      throw invalidResponse("rebind-proof signerDid or targetDid");
    }
    if (proofType === REBIND_TARGET_POP_TYPE && parsedSignerDid.did !== targetDid) {
      throw invalidResponse("rebind-proof signerDid (does not match targetDid)");
    }
    if (
      proofType === REBIND_SOURCE_PROOF_TYPE &&
      targetDid.startsWith("did:key:") &&
      parsedSignerDid.did === targetDid
    ) {
      throw invalidResponse("rebind-proof signerDid (source and target did:key must differ)");
    }
    if (
      typeof result.keyVersion !== "number" ||
      !Number.isSafeInteger(result.keyVersion) ||
      result.keyVersion < 1 ||
      typeof result.expiresAt !== "number" ||
      !Number.isSafeInteger(result.expiresAt) ||
      result.expiresAt <= 0
    ) {
      throw invalidResponse("rebind-proof metadata");
    }

    let expectedChildIat: number | undefined;
    let expectedChildExp: number | undefined;
    if (rebindWindow !== undefined) {
      if (
        typeof result.expectedChildIat !== "number" ||
        !Number.isSafeInteger(result.expectedChildIat) ||
        result.expectedChildIat <= 0 ||
        typeof result.expectedChildExp !== "number" ||
        !Number.isSafeInteger(result.expectedChildExp) ||
        result.expectedChildExp <= result.expectedChildIat ||
        result.expectedChildExp > rebindWindow.sourceExp
      ) {
        throw invalidResponse("rebind-proof expectedChild timestamps");
      }
      expectedChildIat = result.expectedChildIat;
      expectedChildExp = result.expectedChildExp;
    } else {
      if (result.expectedChildIat !== undefined) {
        if (
          typeof result.expectedChildIat !== "number" ||
          !Number.isSafeInteger(result.expectedChildIat) ||
          result.expectedChildIat <= 0
        ) {
          throw invalidResponse("rebind-proof expectedChildIat");
        }
        expectedChildIat = result.expectedChildIat;
      }
      if (result.expectedChildExp !== undefined) {
        if (
          typeof result.expectedChildExp !== "number" ||
          !Number.isSafeInteger(result.expectedChildExp) ||
          result.expectedChildExp <= 0 ||
          (expectedChildIat !== undefined && result.expectedChildExp <= expectedChildIat)
        ) {
          throw invalidResponse("rebind-proof expectedChildExp");
        }
        expectedChildExp = result.expectedChildExp;
      }
    }

    const signingInput =
      proofType === REBIND_TARGET_POP_TYPE
        ? buildRebindTargetPopSigningInput({
            type: REBIND_TARGET_POP_TYPE,
            audience: witnessAudience,
            nonce: input.nonce,
            ownerRootDid: ownerDid,
            sourceCredentialHash: input.sourceCredentialHash,
            targetDid,
            targetProfile: EMAIL_KEY_HELD_PROFILE_ID,
          })
        : buildRebindSourceProofSigningInput({
            type: REBIND_SOURCE_PROOF_TYPE,
            audience: witnessAudience,
            nonce: input.nonce,
            ownerRootDid: ownerDid,
            sourceCredentialHash: input.sourceCredentialHash,
            sourceDid: parsedSignerDid.did,
            sourceProfile: EMAIL_KEY_HELD_PROFILE_ID,
            targetDid,
            targetProfile: targetDid.startsWith("did:pkh:eip155:")
              ? EMAIL_HELD_PROFILE_ID
              : EMAIL_KEY_HELD_PROFILE_ID,
          });
    if (!verifyRebindEd25519Signature(signingInput, result.signature, parsedSignerDid.did)) {
      throw invalidResponse("rebind-proof signature");
    }

    return {
      proofType,
      alg: "EdDSA",
      signature: result.signature,
      signerDid: parsedSignerDid.did,
      targetDid,
      keyVersion: result.keyVersion,
      expiresAt: result.expiresAt,
      ...(expectedChildIat !== undefined ? { expectedChildIat } : {}),
      ...(expectedChildExp !== undefined ? { expectedChildExp } : {}),
    };
  }

  private async adminAction(
    route: "key-actions/block" | "key-actions/unblock",
    action: string,
    path: string,
    options?: SigningKeyCallOptions,
    directOwnerOnly?: boolean,
  ): Promise<SigningKeyDescriptor> {
    const ownerDid = this.ownerFor(options);
    const keyResource = this.keyUrn(ownerDid, path);
    const body: Json = { keyPath: path };
    const { url, nodeDid: targetNode } = await this.requireNode(ownerDid);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action,
      ...(directOwnerOnly === true ? { directOwnerOnly: true } : {}),
      facts: buildSigningKeyAdminFacts({
        crypto: this.config.crypto,
        targetNode,
        keyResource,
        action,
        body,
      }),
    });
    const response = await this.config.fetch(`${url}/signing/${route}`, {
      method: "POST",
      headers: {
        Authorization: signed.authorization,
        "Content-Type": "application/json",
      },
      body: canonicalize(body),
    });
    if (!response.ok) {
      throw mapNodeSigningError(response.status, await safeText(response), `failed to ${action}`);
    }
    return parseSigningKeyDescriptor(await response.json(), ownerDid, path);
  }

  /** Blocks a signing key so subsequent `sign.kb-jwt` calls fail closed. */
  blockKey(path: string, options?: SigningKeyCallOptions): Promise<SigningKeyDescriptor> {
    return this.adminAction("key-actions/block", SIGNING_KEY_BLOCK_ABILITY, path, options);
  }

  /** Unblocks a previously blocked signing key (direct owner authorization with zero proofs; cannot be delegated). */
  unblockKey(path: string, options?: SigningKeyCallOptions): Promise<SigningKeyDescriptor> {
    return this.adminAction("key-actions/unblock", SIGNING_KEY_UNBLOCK_ABILITY, path, options, true);
  }

  /** Deletes a signing key (direct owner authorization with single-use replay nonce). */
  async deleteKey(
    path: string,
    options?: DeleteSigningKeyOptions,
  ): Promise<SigningKeyDeleteReceipt> {
    const ownerDid = this.ownerFor(options);
    const keyResource = this.keyUrn(ownerDid, path);
    const nonce = options?.nonce ?? hexEncode(this.config.crypto.randomBytes(16));
    if (typeof nonce !== "string" || !NONCE_RE.test(nonce)) {
      throw new SigningKeyError("INVALID_INPUT", "delete nonce must be at least 22 base62 characters");
    }
    const body: Json = { keyPath: path, nonce };
    const { url, nodeDid: targetNode } = await this.requireNode(ownerDid);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action: SIGNING_KEY_DELETE_ABILITY,
      directOwnerOnly: true,
      facts: buildSigningKeyDeleteFacts({
        crypto: this.config.crypto,
        targetNode,
        keyResource,
        nonce,
        body,
      }),
    });
    const response = await this.config.fetch(`${url}/signing/key-actions/delete`, {
      method: "POST",
      headers: {
        Authorization: signed.authorization,
        "Content-Type": "application/json",
      },
      body: canonicalize(body),
    });
    if (!response.ok) {
      throw mapNodeSigningError(response.status, await safeText(response), `failed to ${SIGNING_KEY_DELETE_ABILITY}`);
    }
    const receipt = (await response.json()) as Record<string, unknown>;
    if (
      typeof receipt !== "object" ||
      receipt === null ||
      Array.isArray(receipt) ||
      receipt.deleted !== true ||
      receipt.ownerDid !== ownerDid ||
      receipt.keyPath !== path ||
      parseSigningDidKey(receipt.holderDid) === null ||
      typeof receipt.deletedAt !== "string" ||
      receipt.deletedAt.length === 0
    ) {
      throw invalidResponse("signing key delete receipt");
    }
    if (
      receipt.ledgerSeq !== undefined &&
      (typeof receipt.ledgerSeq !== "number" || !Number.isSafeInteger(receipt.ledgerSeq) || receipt.ledgerSeq < 0)
    ) {
      throw invalidResponse("signing key delete receipt (ledgerSeq)");
    }
    return {
      deleted: true,
      ownerDid,
      keyPath: path,
      holderDid: receipt.holderDid as string,
      deletedAt: receipt.deletedAt,
      ...(receipt.ledgerSeq !== undefined ? { ledgerSeq: receipt.ledgerSeq as number } : {}),
    };
  }
}
