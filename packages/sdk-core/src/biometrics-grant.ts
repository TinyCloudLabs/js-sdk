/**
 * Voiceprint biometrics grant at sign-in.
 *
 * A site asks, in its manifest's `biometrics` block, for a voiceprint grant in
 * the same OpenKey approval that signs the user in. Biometric capabilities are
 * never part of the sign-in SIWE/ReCap: the request travels beside it as
 * `biometrics` on `authorizeTinyCloud`, and OpenKey returns a delegation from
 * the owner to the session key. The site then calls OpenKey's biometrics API
 * with ordinary TinyCloud invocations signed by that session key.
 *
 * This module holds:
 * - the manifest field type and its validator ({@link validateManifestBiometrics}),
 * - the split that pulls biometric permission entries out of a manifest's
 *   recap permissions ({@link splitManifestBiometrics}),
 * - the grant result type and its parser ({@link parseBiometricsGrantResult}), and
 * - a small client for enroll/match/status/revoke ({@link createBiometricsClient}).
 */

import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import { BIOMETRICS, BIOMETRICS_SPACE, BIOMETRICS_VOICEPRINT_KEY_PATH, VOICEPRINT_TEMPLATE_SCHEMA_V1 } from "@tinycloud/bootstrap";
import type { InvocationFacts, InvokeFunction, ServiceHeaders, ServiceSession } from "@tinycloud/sdk-services";
import type { Manifest, PermissionEntry } from "./manifest";

// ---------------------------------------------------------------------------
// Request (manifest field)
// ---------------------------------------------------------------------------

export type BiometricsGrantAction = "enroll" | "match";

export const BIOMETRICS_GRANT_ACTIONS: readonly BiometricsGrantAction[] = Object.freeze(["enroll", "match"]);

/** Default grant duration: 30 days. */
export const BIOMETRICS_GRANT_DEFAULT_DURATION_SECONDS = 2_592_000;
export const BIOMETRICS_GRANT_MIN_DURATION_SECONDS = 60;
/** 365 days. */
export const BIOMETRICS_GRANT_MAX_DURATION_SECONDS = 31_536_000;
export const BIOMETRICS_GRANT_MAX_TEXT_LENGTH = 280;
export const BIOMETRICS_GRANT_MAX_LEGAL_ENTITY_LENGTH = 200;

/** The `biometrics` block an app writes in its manifest. */
export interface ManifestBiometrics {
  modality: "voiceprint";
  /** Non-empty, no duplicates. */
  actions: BiometricsGrantAction[];
  /** Plain words shown to the user: why the site processes the voiceprint. 1..280 characters after trimming. */
  purpose: string;
  /** Plain words: how long it is kept. 1..280 characters after trimming. */
  retention: string;
  exported: false;
  audioStored: false;
  /** Integer seconds, 60..31536000. Default 2592000 (30 days). */
  durationSeconds?: number;
  /** 1..200 characters after trimming. */
  legalEntity?: string;
}

/** The validated request sent to OpenKey as `biometrics`: {@link ManifestBiometrics} with the duration resolved. */
export interface BiometricsGrantRequestV1 extends ManifestBiometrics {
  durationSeconds: number;
}

const MANIFEST_BIOMETRICS_KEYS: ReadonlySet<string> = new Set([
  "modality", "actions", "purpose", "retention", "exported", "audioStored", "durationSeconds", "legalEntity",
]);

/** Thrown for an invalid `biometrics` manifest block or biometric permission entry. */
export class BiometricsGrantValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BiometricsGrantValidationError";
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Control and format characters (bidi overrides and isolates, zero-width, BOM, soft hyphen) and line/paragraph separators. */
const CONTROL_OR_FORMAT_RE = /[\p{Cc}\p{Cf}\u2028\u2029]/u;

function boundedText(value: unknown, field: string, max: number): string {
  if (typeof value === "string" && CONTROL_OR_FORMAT_RE.test(value)) {
    throw new BiometricsGrantValidationError(`${field} must not contain control or format characters`);
  }
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < 1 || text.length > max) {
    throw new BiometricsGrantValidationError(`${field} must be a string of 1 to ${max} characters after trimming`);
  }
  return text;
}

/**
 * Validate a manifest `biometrics` block. Throws {@link BiometricsGrantValidationError}
 * with the offending field; returns a new object with trimmed text and
 * `durationSeconds` defaulted to {@link BIOMETRICS_GRANT_DEFAULT_DURATION_SECONDS}.
 */
export function validateManifestBiometrics(value: unknown): BiometricsGrantRequestV1 {
  const field = "manifest.biometrics";
  if (!isPlainObject(value)) throw new BiometricsGrantValidationError(`${field} must be an object`);
  for (const key of Object.keys(value)) {
    if (!MANIFEST_BIOMETRICS_KEYS.has(key)) {
      throw new BiometricsGrantValidationError(`${field} has unknown field "${key}"`);
    }
  }
  if (value.modality !== "voiceprint") {
    throw new BiometricsGrantValidationError(`${field}.modality must be "voiceprint"`);
  }
  const actions = value.actions;
  if (!Array.isArray(actions) || actions.length === 0) {
    throw new BiometricsGrantValidationError(`${field}.actions must be a non-empty array of "enroll" or "match"`);
  }
  for (const action of actions) {
    if (!(BIOMETRICS_GRANT_ACTIONS as readonly unknown[]).includes(action)) {
      throw new BiometricsGrantValidationError(`${field}.actions has unknown action ${JSON.stringify(action)}; expected "enroll" or "match"`);
    }
  }
  if (new Set(actions).size !== actions.length) {
    throw new BiometricsGrantValidationError(`${field}.actions must not contain duplicates`);
  }
  const purpose = boundedText(value.purpose, `${field}.purpose`, BIOMETRICS_GRANT_MAX_TEXT_LENGTH);
  const retention = boundedText(value.retention, `${field}.retention`, BIOMETRICS_GRANT_MAX_TEXT_LENGTH);
  if (value.exported !== false) throw new BiometricsGrantValidationError(`${field}.exported must be false`);
  if (value.audioStored !== false) throw new BiometricsGrantValidationError(`${field}.audioStored must be false`);
  let durationSeconds = BIOMETRICS_GRANT_DEFAULT_DURATION_SECONDS;
  if (value.durationSeconds !== undefined) {
    const d = value.durationSeconds;
    if (typeof d !== "number" || !Number.isInteger(d) ||
        d < BIOMETRICS_GRANT_MIN_DURATION_SECONDS || d > BIOMETRICS_GRANT_MAX_DURATION_SECONDS) {
      throw new BiometricsGrantValidationError(
        `${field}.durationSeconds must be an integer from ${BIOMETRICS_GRANT_MIN_DURATION_SECONDS} to ${BIOMETRICS_GRANT_MAX_DURATION_SECONDS}`,
      );
    }
    durationSeconds = d;
  }
  const legalEntity = value.legalEntity === undefined
    ? undefined
    : boundedText(value.legalEntity, `${field}.legalEntity`, BIOMETRICS_GRANT_MAX_LEGAL_ENTITY_LENGTH);
  return {
    modality: "voiceprint",
    actions: [...actions] as BiometricsGrantAction[],
    purpose,
    retention,
    exported: false,
    audioStored: false,
    durationSeconds,
    ...(legalEntity === undefined ? {} : { legalEntity }),
  };
}

// ---------------------------------------------------------------------------
// Recap split
// ---------------------------------------------------------------------------

const BIOMETRIC_NAME_RE = /^(?:tinycloud\.)?biometrics(?:[./]|$)/;

/** True when a manifest permission entry names the biometrics space, or a biometrics service or action. */
export function isBiometricPermissionEntry(entry: PermissionEntry, defaultSpace?: string): boolean {
  const space = entry.space ?? (entry.service === "tinycloud.encryption" ? undefined : defaultSpace);
  if (space !== undefined && (space === BIOMETRICS_SPACE || space.endsWith(`:${BIOMETRICS_SPACE}`))) return true;
  if (BIOMETRIC_NAME_RE.test(entry.service)) return true;
  return entry.actions.some((action) => typeof action === "string" && BIOMETRIC_NAME_RE.test(action));
}

const ACTION_BY_URN: Readonly<Record<string, BiometricsGrantAction>> = Object.freeze({
  [BIOMETRICS.VOICEPRINT_MATCH]: "match",
  [BIOMETRICS.VOICEPRINT_ENROLL]: "enroll",
});

export interface ManifestBiometricsSplit {
  /** `manifest.permissions` without the biometric entries (undefined when the manifest had none). */
  permissions: PermissionEntry[] | undefined;
  /** The validated grant request, with actions from biometric permission entries merged in. */
  biometrics?: BiometricsGrantRequestV1;
}

/**
 * Pull biometric permission entries out of a manifest's recap permissions.
 * Biometric capabilities never go into the sign-in SIWE/ReCap; OpenKey grants
 * them separately. `tinycloud.biometrics.voiceprint/match` maps to `"match"`
 * and `/enroll` to `"enroll"` (short `match`/`enroll` on the
 * `tinycloud.biometrics.voiceprint` service too); they are merged into
 * `biometrics.actions`. Any other biometric action, or a biometric entry
 * without a `biometrics` block, throws {@link BiometricsGrantValidationError}.
 * Pure: the manifest is not changed.
 */
export function splitManifestBiometrics(
  manifest: Pick<Manifest, "permissions" | "biometrics" | "space">,
): ManifestBiometricsSplit {
  const base = manifest.biometrics === undefined ? undefined : validateManifestBiometrics(manifest.biometrics);
  if (manifest.permissions === undefined) return { permissions: undefined, ...(base ? { biometrics: base } : {}) };
  const inheritedSpace = base !== undefined ? manifest.space : undefined;
  const kept: PermissionEntry[] = [];
  const extra: BiometricsGrantAction[] = [];
  for (const [index, entry] of manifest.permissions.entries()) {
    if (!isBiometricPermissionEntry(entry, inheritedSpace)) {
      kept.push(entry);
      continue;
    }
    for (const action of entry.actions) {
      const urn = action.includes("/") ? action : `${entry.service}/${action}`;
      const mapped = ACTION_BY_URN[urn];
      if (mapped === undefined) {
        throw new BiometricsGrantValidationError(
          `manifest.permissions[${index}] has biometric action ${JSON.stringify(action)}; only ${BIOMETRICS.VOICEPRINT_MATCH} and ${BIOMETRICS.VOICEPRINT_ENROLL} are allowed`,
        );
      }
      extra.push(mapped);
    }
  }
  if (kept.length === manifest.permissions.length) {
    return { permissions: manifest.permissions, ...(base ? { biometrics: base } : {}) };
  }
  if (base === undefined) {
    throw new BiometricsGrantValidationError(
      "manifest.permissions asks for biometrics; add a manifest.biometrics block with purpose and retention",
    );
  }
  const actions = [...base.actions];
  for (const action of extra) if (!actions.includes(action)) actions.push(action);
  return { permissions: kept, biometrics: { ...base, actions } };
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------

export interface BiometricsGrant {
  status: "granted";
  /** CID of the owner's delegation to the session key. */
  delegationCid: string;
  /** base64url JSON `{siwe, signature}`. */
  delegation: string;
  ownerDid: string;
  /** `tinycloud:pkh:eip155:<chain>:<EIP-55 address>:biometrics`. */
  spaceId: string;
  /** ISO time. */
  expiresAt: string;
  actions: BiometricsGrantAction[];
  /** Base URL of the biometrics API, e.g. `https://api.openkey.so/api/biometrics/invoke`. */
  invokeUrl: string;
  /** Host of the node that keeps the Biometrics space, or null when none is configured. */
  storageHost: string | null;
}

/** OpenKey could not offer the grant (for example `popup_required`, `external_key`, `unsupported`). Sign-in still succeeds. */
export interface BiometricsGrantErrorResult {
  status: "error";
  code: string;
}

export type BiometricsGrantResultV1 = BiometricsGrant | { status: "declined" } | BiometricsGrantErrorResult;

const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;
const BIOMETRICS_SPACE_ID_RE = /^tinycloud:pkh:eip155:\d+:(0x[0-9a-fA-F]{40}):biometrics$/;
const CID_RE = /^[a-z0-9]+$/i;
const LOCALHOST_NAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** OpenKey's default host, the one `@openkey/sdk` uses when no `host` is configured. */
export const BIOMETRICS_DEFAULT_OPENKEY_HOST = "https://openkey.so";

/**
 * The origin of the OpenKey API that serves the biometrics invoke endpoints, for an OpenKey host.
 * Mirrors `@openkey/sdk`: `https://openkey.so` gives `https://api.openkey.so`; a localhost host is used as is.
 */
export function openKeyBiometricsInvokeOrigin(openKeyHost: string = BIOMETRICS_DEFAULT_OPENKEY_HOST): string {
  let url: URL;
  try {
    url = new URL(openKeyHost);
  } catch {
    throw new BiometricsGrantValidationError("OpenKey host is not a valid URL");
  }
  if (!LOCALHOST_NAMES.has(url.hostname)) url.hostname = `api.${url.hostname}`;
  return url.origin;
}

/**
 * Parse a biometrics invoke base URL: https, or http on localhost; no credentials, query or fragment.
 * With `expectedOrigin`, the URL must be on that origin.
 */
export function parseBiometricsInvokeUrl(value: string, expectedOrigin?: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BiometricsGrantValidationError("invokeUrl is not a valid URL");
  }
  const local = LOCALHOST_NAMES.has(url.hostname);
  if (!(url.protocol === "https:" || (url.protocol === "http:" && local))) {
    throw new BiometricsGrantValidationError("invokeUrl must use https (http is allowed only for localhost)");
  }
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") {
    throw new BiometricsGrantValidationError("invokeUrl must not contain credentials, a query or a fragment");
  }
  if (expectedOrigin !== undefined && url.origin !== new URL(expectedOrigin).origin) {
    throw new BiometricsGrantValidationError(`invokeUrl must be on ${new URL(expectedOrigin).origin}`);
  }
  return url;
}

/**
 * Validate the `biometrics` member of an `authorizeTinyCloud` result. Throws
 * {@link BiometricsGrantValidationError} on a malformed value. With `expected`,
 * a granted result must name the signed-in owner and only requested actions.
 * Only the known fields are kept.
 */
export function parseBiometricsGrantResult(
  value: unknown,
  expected?: { address?: string; actions?: readonly BiometricsGrantAction[]; invokeOrigin?: string },
): BiometricsGrantResultV1 {
  if (!isPlainObject(value)) throw new BiometricsGrantValidationError("biometrics result must be an object");
  if (value.status === "declined") return { status: "declined" };
  if (value.status === "error") {
    const code = value.code;
    if (typeof code !== "string" || code.length === 0 || code.length > 200) {
      throw new BiometricsGrantValidationError("biometrics error result code must be a non-empty string");
    }
    return { status: "error", code };
  }
  if (value.status !== "granted") {
    throw new BiometricsGrantValidationError('biometrics result status must be "granted", "declined" or "error"');
  }
  const str = (key: string): string => {
    const v = value[key];
    if (typeof v !== "string" || v.length === 0 || v.length > 65_536) {
      throw new BiometricsGrantValidationError(`biometrics result ${key} must be a non-empty string`);
    }
    return v;
  };
  const delegationCid = str("delegationCid");
  if (!CID_RE.test(delegationCid)) throw new BiometricsGrantValidationError("biometrics result delegationCid is not a CID");
  const delegation = str("delegation");
  if (!BASE64URL_RE.test(delegation)) throw new BiometricsGrantValidationError("biometrics result delegation must be base64url");
  const ownerDid = str("ownerDid");
  const spaceId = str("spaceId");
  const spaceMatch = BIOMETRICS_SPACE_ID_RE.exec(spaceId);
  if (!spaceMatch) throw new BiometricsGrantValidationError("biometrics result spaceId is not a biometrics space");
  if (!ownerDid.startsWith("did:pkh:eip155:") || !ownerDid.toLowerCase().endsWith(`:${spaceMatch[1].toLowerCase()}`)) {
    throw new BiometricsGrantValidationError("biometrics result ownerDid does not match its spaceId");
  }
  if (expected?.address !== undefined && spaceMatch[1].toLowerCase() !== expected.address.toLowerCase()) {
    throw new BiometricsGrantValidationError("biometrics result is for another owner");
  }
  const expiresAt = str("expiresAt");
  if (!Number.isFinite(Date.parse(expiresAt))) throw new BiometricsGrantValidationError("biometrics result expiresAt is not a date");
  const actions = value.actions;
  if (!Array.isArray(actions) || actions.length === 0 || new Set(actions).size !== actions.length ||
      actions.some((a) => !(BIOMETRICS_GRANT_ACTIONS as readonly unknown[]).includes(a))) {
    throw new BiometricsGrantValidationError('biometrics result actions must be distinct "enroll" or "match"');
  }
  if (expected?.actions !== undefined && actions.some((a) => !expected.actions!.includes(a as BiometricsGrantAction))) {
    throw new BiometricsGrantValidationError("biometrics result has an action that was not requested");
  }
  const invokeUrl = str("invokeUrl");
  parseBiometricsInvokeUrl(invokeUrl, expected?.invokeOrigin);
  const storageHost = value.storageHost ?? null;
  if (storageHost !== null && (typeof storageHost !== "string" || storageHost.length === 0 || storageHost.length > 2048)) {
    throw new BiometricsGrantValidationError("biometrics result storageHost must be a non-empty string or null");
  }
  return {
    status: "granted",
    delegationCid,
    delegation,
    ownerDid,
    spaceId,
    expiresAt,
    actions: [...actions] as BiometricsGrantAction[],
    invokeUrl,
    storageHost,
  };
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/** Service and path the wasm `invoke` signs for biometrics calls. */
export const BIOMETRICS_INVOKE_SERVICE = "biometrics.voiceprint" as const;
export const BIOMETRICS_INVOKE_PATH = BIOMETRICS_VOICEPRINT_KEY_PATH;

export type BiometricsOperation = "enroll" | "match" | "status" | "revoke";

/** Wire template for `enroll`. */
export interface VoiceprintEnrollTemplate {
  schema: typeof VOICEPRINT_TEMPLATE_SCHEMA_V1;
  /** Standard base64 of `dim` little-endian float32 values. */
  embedding_fp32_b64: string;
  dim: number;
  model_id: string;
  model_version: string;
  channel_type?: string;
  enrolled_speech_secs: number;
  calibration_version?: string;
}

/** Wire probe for `match`. */
export interface VoiceprintMatchProbe {
  embedding_fp32_b64: string;
  dim: number;
  model_id: string;
}

/** An embedding as base64 (with `dim`) or as a Float32Array (`dim` defaults to its length). */
export type VoiceprintEmbeddingInput<T extends { embedding_fp32_b64: string; dim: number }> =
  | T
  | (Omit<T, "embedding_fp32_b64" | "dim"> & { embedding_fp32_b64: Float32Array; dim?: number });

export interface BiometricsClient {
  readonly grant: BiometricsGrant;
  /** POST `{template}`; resolves when the server answers `{enrolled: true}`. */
  enroll(template: VoiceprintEmbeddingInput<VoiceprintEnrollTemplate>): Promise<void>;
  /** POST the probe; resolves to the server's `match`. */
  match(probe: VoiceprintEmbeddingInput<VoiceprintMatchProbe>): Promise<boolean>;
  /** POST `{}`; `storageHost` is the node keeping the Biometrics space, or null. */
  status(): Promise<{ enrolled: boolean; live: boolean; storageHost: string | null }>;
  /** Resolves when the server answers `{revoked: true}`. */
  revoke(): Promise<void>;
}

export interface BiometricsClientOptions {
  grant: BiometricsGrant;
  /** The signed-in session (its key signs every call). `spaceId` and `delegationCid` are replaced with the grant's. */
  session: Pick<ServiceSession, "jwk" | "verificationMethod" | "delegationHeader"> & Partial<ServiceSession>;
  /** The TinyCloud wasm `invoke`. */
  invoke: InvokeFunction;
  /**
   * The origin the grant's `invokeUrl` must be on: the OpenKey API the grant came from.
   * Default {@link openKeyBiometricsInvokeOrigin}() (`https://api.openkey.so`).
   */
  invokeOrigin?: string;
  fetch?: typeof fetch;
}

/** A non-2xx answer from the biometrics API. `code` is the server's `error`, or `http_<status>`. */
export class BiometricsRequestError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message?: string) {
    super(message ?? `Biometrics request failed: ${status} ${code}`);
    this.name = "BiometricsRequestError";
    this.status = status;
    this.code = code;
  }
}

/** Little-endian float32 values as standard base64. */
export function encodeFloat32Base64(values: Float32Array): string {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((v, i) => view.setFloat32(i * 4, v, true));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function withEncodedEmbedding<T extends { embedding_fp32_b64: string; dim: number }>(input: VoiceprintEmbeddingInput<T>): T {
  const embedding = input.embedding_fp32_b64;
  if (!(embedding instanceof Float32Array)) return input as T;
  if (input.dim !== undefined && input.dim !== embedding.length) {
    throw new BiometricsGrantValidationError(`dim ${input.dim} does not match the embedding length ${embedding.length}`);
  }
  return { ...input, embedding_fp32_b64: encodeFloat32Base64(embedding), dim: embedding.length } as unknown as T;
}

function authorizationOf(headers: ServiceHeaders): string {
  const entries = Array.isArray(headers) ? headers : Object.entries(headers);
  const found = entries.find(([name]) => name.toLowerCase() === "authorization");
  if (!found || !found[1]) throw new Error("invoke returned no Authorization header");
  return found[1];
}

/**
 * Client for OpenKey's biometrics API. Each call POSTs JSON to
 * `${grant.invokeUrl}/<op>` with `Authorization: <UCAN>` from the wasm
 * `invoke`, signed by the session key under the grant's delegation. The
 * invocation's facts carry the method, the request path, the SHA-256 of
 * the exact body bytes and the API origin (`audience`). Redirects are refused.
 */
export function createBiometricsClient(options: BiometricsClientOptions): BiometricsClient {
  const { grant, invoke } = options;
  const base = parseBiometricsInvokeUrl(grant.invokeUrl, options.invokeOrigin ?? openKeyBiometricsInvokeOrigin());
  const basePath = base.pathname.replace(/\/+$/, "");
  const session: ServiceSession = {
    jwk: options.session.jwk,
    verificationMethod: options.session.verificationMethod,
    delegationHeader: options.session.delegationHeader,
    spaceId: grant.spaceId,
    delegationCid: grant.delegationCid,
  };

  const call = async (op: BiometricsOperation, action: BiometricsGrantAction, body: unknown): Promise<Record<string, unknown>> => {
    if (!grant.actions.includes(action)) {
      throw new BiometricsGrantValidationError(`the biometrics grant does not include "${action}"`);
    }
    const url = new URL(base.toString());
    url.pathname = `${basePath}/${op}`;
    const text = JSON.stringify(body);
    const facts: InvocationFacts = [{
      method: "POST",
      path: url.pathname,
      bodySha256: bytesToHex(sha256(new TextEncoder().encode(text))),
      // The API that serves the call; the invocation's own audience is the session key.
      audience: url.origin,
    }];
    const authorization = authorizationOf(
      invoke(session, BIOMETRICS_INVOKE_SERVICE, BIOMETRICS_INVOKE_PATH, `tinycloud.biometrics.voiceprint/${action}`, facts),
    );
    const fetchFn = options.fetch ?? globalThis.fetch;
    const response = await fetchFn(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: authorization },
      body: text,
      redirect: "error",
    });
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      json = undefined;
    }
    const record = isPlainObject(json) ? json : {};
    if (!response.ok) {
      const code = typeof record.error === "string" && record.error ? record.error : `http_${response.status}`;
      throw new BiometricsRequestError(response.status, code);
    }
    return record;
  };

  const invalid = (op: BiometricsOperation, status: number): never => {
    throw new BiometricsRequestError(status, "invalid_response", `Biometrics ${op} returned an unexpected response`);
  };
  const statusAction = (): BiometricsGrantAction => grant.actions[0];

  return {
    grant,
    async enroll(template) {
      const res = await call("enroll", "enroll", { template: withEncodedEmbedding(template) });
      if (res.enrolled !== true) invalid("enroll", 200);
    },
    async match(probe) {
      const { embedding_fp32_b64, dim, model_id } = withEncodedEmbedding(probe);
      const res = await call("match", "match", { embedding_fp32_b64, dim, model_id });
      if (typeof res.match !== "boolean") invalid("match", 200);
      return res.match as boolean;
    },
    async status() {
      const res = await call("status", statusAction(), {});
      const storageHost = res.storageHost ?? null;
      if (typeof res.enrolled !== "boolean" || typeof res.live !== "boolean" ||
          (storageHost !== null && typeof storageHost !== "string")) invalid("status", 200);
      return { enrolled: res.enrolled as boolean, live: res.live as boolean, storageHost: storageHost as string | null };
    },
    async revoke() {
      const res = await call("revoke", statusAction(), {});
      if (res.revoked !== true) invalid("revoke", 200);
    },
  };
}
