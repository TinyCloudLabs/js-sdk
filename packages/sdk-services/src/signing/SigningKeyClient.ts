/**
 * Client helpers for node-resident purpose-bound signing keys (`tinycloud.signing/*`):
 * `key.create`, `describeKey`, `sign.kb-jwt`, `key.block`, `key.unblock`, and `key.delete`.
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
  SigningValidationError,
  validateSigningCaveats,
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
  type ParsedSigningKeyResource,
  type SigningEd25519PublicJwk,
} from "./resource";

export const SIGNING_KEY_ADMIN_FACT_TYPE = "tinycloud.signing.key-admin/v1" as const;
export const SIGNING_KEY_DESCRIBE_FACT_TYPE = "tinycloud.signing.key-describe/v1" as const;
export const SIGNING_KB_JWT_FACT_TYPE = "tinycloud.signing.sign-kb-jwt/v1" as const;
export const SIGNING_KEY_DELETE_FACT_TYPE = "tinycloud.signing.key-delete/v1" as const;

const NONCE_RE = /^[0-9A-Za-z]{22,}$/;
const NODE_ERROR_RE = /^([a-z][a-z0-9_]*):\s?([\s\S]*)$/;
const MAX_NODE_CODE_CHARS = 64;
const MAX_ECHO_CHARS = 160;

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

function escapeNonPrintable(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    out += code >= 0x20 && code <= 0x7e ? ch : `\\u${code.toString(16).padStart(4, "0")}`;
  }
  return out;
}

function safeEcho(value: unknown): string {
  const text = String(value);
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
  readonly input?: string;

  constructor(code: SigningKeyErrorCode, message: string, init: SigningKeyErrorInit = {}) {
    super(escapeNonPrintable(message), init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "SigningKeyError";
    this.code = code;
    if (init.status !== undefined) this.status = init.status;
    if (init.nodeCode !== undefined) this.nodeCode = init.nodeCode;
    if (init.detail !== undefined) this.detail = init.detail;
    if (init.rawState !== undefined) this.rawState = init.rawState;
    if (init.input !== undefined) this.input = init.input;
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
  const nodeCode = match?.[1]?.slice(0, MAX_NODE_CODE_CHARS);
  const detail = match?.[2]?.trim();
  const base = {
    status,
    ...(nodeCode === undefined ? {} : { nodeCode }),
    ...(detail === undefined || detail.length === 0 ? {} : { detail }),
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

export interface SigningKeyInvocationInput {
  targetNode: string;
  resource: string;
  action: string;
  facts: Record<string, unknown>;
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
  issuedAtSeconds?: number;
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
      { cause: error, input: resource },
    );
  }
  if (parsed.kind !== "key") {
    throw new SigningKeyError(
      "INVALID_KEY_TARGET",
      "a signing key prefix cannot be an invocation target; an exact key is required",
      { input: resource },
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

function extractDisclosureNames(sdJwtWithoutKb: string): string[] {
  if (typeof sdJwtWithoutKb !== "string" || sdJwtWithoutKb.length === 0 || !isAsciiString(sdJwtWithoutKb)) {
    throw new SigningKeyError("INVALID_INPUT", "sdJwtWithoutKb must be a non-empty ASCII string");
  }
  const parts = sdJwtWithoutKb.split("~");
  if (parts.length < 2 || parts[parts.length - 1] !== "") {
    throw new SigningKeyError(
      "INVALID_INPUT",
      "sdJwtWithoutKb must end with ~ and omit any trailing kb+jwt",
    );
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
  return names;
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
        { cause: error, input: raw },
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
        { cause: error, input: `${ownerDid}/${path}` },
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
    if (
      input.issuedAtSeconds !== undefined &&
      (!Number.isSafeInteger(input.issuedAtSeconds) || input.issuedAtSeconds <= 0)
    ) {
      throw new SigningKeyError("INVALID_INPUT", "issuedAtSeconds must be a positive integer");
    }

    const disclosedNames = extractDisclosureNames(input.sdJwtWithoutKb);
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
      ...(input.issuedAtSeconds !== undefined ? { iat: input.issuedAtSeconds } : {}),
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
    if (
      typeof result.kbJwt !== "string" ||
      result.kbJwt.split(".").length !== 3 ||
      result.kbJwt.split(".").some((s) => s.length === 0)
    ) {
      throw invalidResponse("sign.kb-jwt token");
    }
    const expectedPresentation = `${input.sdJwtWithoutKb}${result.kbJwt}`;
    if (result.presentation !== expectedPresentation) {
      throw invalidResponse("sign.kb-jwt presentation mismatch");
    }
    if (result.sdHash !== sdHash) {
      throw invalidResponse("sign.kb-jwt sdHash mismatch");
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

    return {
      presentation: expectedPresentation,
      kbJwt: result.kbJwt,
      holderDid: parsedDid.did,
      sdHash,
      keyVersion: result.keyVersion,
      issuedAt: result.issuedAt,
    };
  }

  private async adminAction(
    route: "key-actions/block" | "key-actions/unblock",
    action: string,
    path: string,
    options?: SigningKeyCallOptions,
  ): Promise<SigningKeyDescriptor> {
    const ownerDid = this.ownerFor(options);
    const keyResource = this.keyUrn(ownerDid, path);
    const body: Json = { keyPath: path };
    const { url, nodeDid: targetNode } = await this.requireNode(ownerDid);
    const signed = await this.config.signInvocation({
      targetNode,
      resource: keyResource,
      action,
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

  /** Unblocks a previously blocked signing key. */
  unblockKey(path: string, options?: SigningKeyCallOptions): Promise<SigningKeyDescriptor> {
    return this.adminAction("key-actions/unblock", SIGNING_KEY_UNBLOCK_ABILITY, path, options);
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
