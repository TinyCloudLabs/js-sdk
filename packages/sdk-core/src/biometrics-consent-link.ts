/**
 * Biometric consent links.
 *
 * A requester (a meeting app or a peer) asks an account holder, through a
 * hosted OpenKey `/a/<id>` link, for match-only use of the voiceprint held in
 * the reserved `biometrics` space. This module:
 *
 * - defines the scope presets and the 365-day duration cap,
 * - builds match-only capability requests against `biometricsSpaceId`,
 *   refusing any raw template read, write or decrypt action,
 * - builds and validates the consent-link request payload and URL, and
 * - parses the delegation callback, refusing any template or embedding data.
 *
 * Details: TC-4610
 */

import { CID } from "multiformats/cid";
import {
  BIOMETRICS,
  BIOMETRICS_MATCH_ONLY_ACTIONS,
  BIOMETRICS_SPACE,
  BIOMETRICS_VOICEPRINT_KEY_PATH,
  ENCRYPTION,
  KV,
  VOICEPRINT_FORBIDDEN_AUDIO_FIELDS,
  VOICEPRINT_TEMPLATE_RECORD_FIELDS,
  biometricsSpaceId,
  isBiometricsMatchOnlyAction,
} from "@tinycloud/bootstrap";
import type { ResourceCapability } from "./manifest";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const BIOMETRIC_CONSENT_LINK_REQUEST_SCHEMA =
  "tinycloud.biometrics.consent-link/request/v1" as const;

const DAY_SECONDS = 24 * 60 * 60;

/** Upper bound on any biometric consent duration: 365 days, in seconds. */
export const BIOMETRIC_CONSENT_MAX_DURATION_SECONDS = 365 * DAY_SECONDS;

/** Scope presets and their durations in seconds. All are within the cap. */
export const BIOMETRIC_CONSENT_SCOPE_PRESETS = Object.freeze({
  this_meeting: DAY_SECONDS,
  recurring_calls: 90 * DAY_SECONDS,
  annual_max: 365 * DAY_SECONDS,
} as const);

export type BiometricConsentScopePreset = keyof typeof BIOMETRIC_CONSENT_SCOPE_PRESETS;

export const BIOMETRIC_CONSENT_PURPOSES = Object.freeze([
  "voiceprint_peer_match",
  "voiceprint_app_match",
] as const);
export type BiometricConsentPurpose = (typeof BIOMETRIC_CONSENT_PURPOSES)[number];

export const BIOMETRIC_PROCESSING_SURFACES = Object.freeze([
  "attested_tee",
  "on_device",
] as const);
export type BiometricProcessingSurface = (typeof BIOMETRIC_PROCESSING_SURFACES)[number];

/** Service namespace of the match-only biometric actions. */
export const BIOMETRICS_VOICEPRINT_SERVICE = "tinycloud.biometrics.voiceprint" as const;

/**
 * Actions that read, write or decrypt raw template data. They are never
 * accepted by the match-only builder, in full or short form.
 */
export const BIOMETRIC_CONSENT_REJECTED_RAW_ACTIONS: readonly string[] = Object.freeze([
  KV.GET,
  KV.LIST,
  KV.METADATA,
  KV.PUT,
  KV.DEL,
  KV.DELETE,
  ENCRYPTION.DECRYPT,
]);

const RAW_SHORT_ACTIONS = new Set(["get", "list", "metadata", "put", "del", "delete", "decrypt"]);

const MAX_STRING_LENGTH = 256;
const MAX_DELEGATION_LENGTH = 64 * 1024;
/** Clock skew tolerated when checking callback expiry against the cap. */
const EXPIRY_SKEW_SECONDS = 300;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type BiometricConsentLinkErrorCode =
  | "biometric-consent-duration-invalid"
  | "biometric-consent-raw-action"
  | "biometric-consent-action-not-match-only"
  | "biometric-consent-request-invalid"
  | "biometric-consent-url-invalid"
  | "biometric-consent-callback-invalid"
  | "biometric-consent-callback-template-data";

export class BiometricConsentLinkError extends Error {
  readonly code: BiometricConsentLinkErrorCode;
  readonly errors: readonly string[];

  constructor(code: BiometricConsentLinkErrorCode, errors: readonly string[]) {
    super(`${code}: ${errors.join("; ")}`);
    this.name = "BiometricConsentLinkError";
    this.code = code;
    this.errors = Object.freeze([...errors]);
  }
}

// ---------------------------------------------------------------------------
// Duration
// ---------------------------------------------------------------------------

export interface BiometricConsentDurationOptions {
  /** Named preset. Defaults to `this_meeting` when no duration is given. */
  scopePreset?: BiometricConsentScopePreset;
  /** Custom duration in seconds; must be an integer in `(0, 365 days]`. */
  durationSeconds?: number;
}

export interface ResolvedBiometricConsentDuration {
  scopePreset: BiometricConsentScopePreset | "custom";
  durationSeconds: number;
}

function isPreset(value: unknown): value is BiometricConsentScopePreset {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(BIOMETRIC_CONSENT_SCOPE_PRESETS, value)
  );
}

/**
 * Resolve a preset and/or custom duration to seconds. A custom duration
 * overrides the preset. Throws when the result is not in `(0, 365 days]`.
 */
export function resolveBiometricConsentDuration(
  options: BiometricConsentDurationOptions = {},
): ResolvedBiometricConsentDuration {
  const { scopePreset, durationSeconds } = options;
  if (scopePreset !== undefined && !isPreset(scopePreset)) {
    throw new BiometricConsentLinkError("biometric-consent-duration-invalid", [
      `scopePreset must be one of ${Object.keys(BIOMETRIC_CONSENT_SCOPE_PRESETS).join(", ")}`,
    ]);
  }
  if (durationSeconds !== undefined) {
    if (
      typeof durationSeconds !== "number" ||
      !Number.isSafeInteger(durationSeconds) ||
      durationSeconds <= 0 ||
      durationSeconds > BIOMETRIC_CONSENT_MAX_DURATION_SECONDS
    ) {
      throw new BiometricConsentLinkError("biometric-consent-duration-invalid", [
        `durationSeconds must be an integer in (0, ${BIOMETRIC_CONSENT_MAX_DURATION_SECONDS}]`,
      ]);
    }
    return { scopePreset: "custom", durationSeconds };
  }
  const preset = scopePreset ?? "this_meeting";
  return { scopePreset: preset, durationSeconds: BIOMETRIC_CONSENT_SCOPE_PRESETS[preset] };
}

// ---------------------------------------------------------------------------
// Match-only capabilities
// ---------------------------------------------------------------------------

export interface BiometricMatchCapabilityOptions extends BiometricConsentDurationOptions {
  /** Match-only actions to request. Defaults to `[BIOMETRICS.VOICEPRINT_MATCH]`. */
  actions?: readonly string[];
}

export interface BiometricMatchCapabilityRequest extends ResourceCapability {
  service: typeof BIOMETRICS_VOICEPRINT_SERVICE;
  path: typeof BIOMETRICS_VOICEPRINT_KEY_PATH;
  expiryMs: number;
}

function isRawAction(action: string): boolean {
  if (BIOMETRIC_CONSENT_REJECTED_RAW_ACTIONS.includes(action)) return true;
  if (RAW_SHORT_ACTIONS.has(action)) return true;
  return /^tinycloud\.(kv|encryption)\//.test(action);
}

/**
 * Build match-only capability requests on the owner's `biometrics` space.
 * Every action must be in `BIOMETRICS_MATCH_ONLY_ACTIONS`; raw KV and
 * decrypt actions are refused with `biometric-consent-raw-action`.
 */
export function buildBiometricMatchCapabilities(
  ownerAddress: string,
  chainId: number,
  options: BiometricMatchCapabilityOptions = {},
): BiometricMatchCapabilityRequest[] {
  const requested = options.actions ?? [BIOMETRICS.VOICEPRINT_MATCH];
  if (!Array.isArray(requested) || requested.length === 0) {
    throw new BiometricConsentLinkError("biometric-consent-action-not-match-only", [
      "actions must be a non-empty array",
    ]);
  }
  const raw = requested.filter((a) => typeof a === "string" && isRawAction(a));
  if (raw.length > 0) {
    throw new BiometricConsentLinkError("biometric-consent-raw-action", [
      `raw template actions are not permitted: ${raw.join(", ")}`,
    ]);
  }
  const other = requested.filter(
    (a) => typeof a !== "string" || !isBiometricsMatchOnlyAction(a),
  );
  if (other.length > 0) {
    throw new BiometricConsentLinkError("biometric-consent-action-not-match-only", [
      `only ${BIOMETRICS_MATCH_ONLY_ACTIONS.join(", ")} are permitted; got ${other.map(String).join(", ")}`,
    ]);
  }
  const { durationSeconds } = resolveBiometricConsentDuration(options);
  const space = biometricsSpaceId(ownerAddress, chainId);
  const actions = BIOMETRICS_MATCH_ONLY_ACTIONS.filter((a) => requested.includes(a));
  return [
    {
      service: BIOMETRICS_VOICEPRINT_SERVICE,
      space,
      path: BIOMETRICS_VOICEPRINT_KEY_PATH,
      actions,
      expiryMs: durationSeconds * 1000,
    },
  ];
}

// ---------------------------------------------------------------------------
// Shared validation helpers
// ---------------------------------------------------------------------------

const DID_RE = /^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/;
const RFC3339_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const LOCALHOST_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function checkText(
  value: unknown,
  field: string,
  errors: string[],
  optional = false,
): string | undefined {
  if (value === undefined && optional) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    errors.push(`${field} must be a non-empty string`);
    return undefined;
  }
  if (value.length > MAX_STRING_LENGTH) {
    errors.push(`${field} must be at most ${MAX_STRING_LENGTH} characters`);
    return undefined;
  }
  if (CONTROL_RE.test(value)) {
    errors.push(`${field} must not contain control characters`);
    return undefined;
  }
  return value;
}

function checkDid(value: unknown, field: string, errors: string[]): string | undefined {
  if (typeof value !== "string" || value.length > MAX_STRING_LENGTH || !DID_RE.test(value)) {
    errors.push(`${field} must be a DID`);
    return undefined;
  }
  return value;
}

function checkEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
  errors: string[],
): T | undefined {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    errors.push(`${field} must be one of ${allowed.join(", ")}`);
    return undefined;
  }
  return value as T;
}

export interface BiometricConsentUrlOptions {
  /**
   * Accept `http:` for `localhost`, `127.0.0.1` and `[::1]`. For development
   * and tests only.
   */
  allowInsecureLocalhost?: boolean;
}

/**
 * Validate a URL used by a consent link. HTTPS only, unless
 * `allowInsecureLocalhost` permits a plain-HTTP loopback URL. Embedded
 * credentials and fragments are refused. Returns the normalized URL.
 */
export function validateBiometricConsentUrl(
  value: unknown,
  field: string,
  options: BiometricConsentUrlOptions = {},
): string {
  const fail = (msg: string): never => {
    throw new BiometricConsentLinkError("biometric-consent-url-invalid", [`${field} ${msg}`]);
  };
  if (typeof value !== "string" || value === "" || value.length > 2048) {
    return fail("must be a URL string of at most 2048 characters");
  }
  let url: URL;
  try {
    url = new URL(value as string);
  } catch {
    return fail("is not a valid URL");
  }
  if (url.username !== "" || url.password !== "") fail("must not contain credentials");
  if (url.hash !== "") fail("must not contain a fragment");
  if (url.protocol === "https:") return url.toString();
  if (
    url.protocol === "http:" &&
    options.allowInsecureLocalhost === true &&
    LOCALHOST_NAMES.has(url.hostname)
  ) {
    return url.toString();
  }
  return fail(
    options.allowInsecureLocalhost === true
      ? "must use https (http is allowed only for localhost)"
      : "must use https",
  );
}

// ---------------------------------------------------------------------------
// Consent-link request
// ---------------------------------------------------------------------------

export interface BiometricConsentLinkRequestOptions
  extends BiometricConsentDurationOptions,
    BiometricConsentUrlOptions {
  requesterDid: string;
  requesterName: string;
  requesterLegalEntity: string;
  purpose: BiometricConsentPurpose;
  processingSurface: BiometricProcessingSurface;
  meetingId?: string;
  groupName?: string;
  /** Where the account holder's browser returns after consent. */
  callbackUrl?: string;
  /** Where the delegation callback is delivered server-to-server. */
  webhookUrl?: string;
  /** Hosted OpenKey origin, e.g. `https://openkey.so`. Needed for `url`. */
  openKeyBaseUrl?: string;
  /** Link id issued by hosted OpenKey. With `openKeyBaseUrl`, yields `url`. */
  linkId?: string;
}

export interface BiometricConsentLinkRequestPayload {
  schema: typeof BIOMETRIC_CONSENT_LINK_REQUEST_SCHEMA;
  requesterDid: string;
  requesterName: string;
  requesterLegalEntity: string;
  purpose: BiometricConsentPurpose;
  scopePreset: BiometricConsentScopePreset | "custom";
  durationSeconds: number;
  meetingId?: string;
  groupName?: string;
  processingSurface: BiometricProcessingSurface;
  callbackUrl?: string;
  webhookUrl?: string;
  /** What the link asks for: match-only actions on the `biometrics` space. */
  capability: {
    space: typeof BIOMETRICS_SPACE;
    path: typeof BIOMETRICS_VOICEPRINT_KEY_PATH;
    actions: string[];
  };
  displayNameOnly: true;
  noAppInstall: true;
  biometricOnly: true;
}

export interface BiometricConsentLinkRequest {
  payload: BiometricConsentLinkRequestPayload;
  /** Canonical JSON body for submitting `payload` to hosted OpenKey. */
  body: string;
  /** `<openKeyBaseUrl>/a/<linkId>`, when both were given. */
  url?: string;
}

const LINK_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

/** Build `<openKeyBaseUrl>/a/<linkId>`. */
export function biometricConsentLinkUrl(
  openKeyBaseUrl: string,
  linkId: string,
  options: BiometricConsentUrlOptions = {},
): string {
  const base = new URL(validateBiometricConsentUrl(openKeyBaseUrl, "openKeyBaseUrl", options));
  if (base.search !== "") {
    throw new BiometricConsentLinkError("biometric-consent-url-invalid", [
      "openKeyBaseUrl must not contain a query",
    ]);
  }
  if (typeof linkId !== "string" || !LINK_ID_RE.test(linkId)) {
    throw new BiometricConsentLinkError("biometric-consent-request-invalid", [
      "linkId must be 1-128 characters of [A-Za-z0-9_-]",
    ]);
  }
  const prefix = base.pathname.replace(/\/+$/, "");
  return `${base.origin}${prefix}/a/${linkId}`;
}

/**
 * Build the hosted OpenKey consent-link request for match-only voiceprint
 * use. Throws {@link BiometricConsentLinkError} on any invalid input.
 */
export function createBiometricConsentLinkRequest(
  options: BiometricConsentLinkRequestOptions,
): BiometricConsentLinkRequest {
  if (!isPlainObject(options)) {
    throw new BiometricConsentLinkError("biometric-consent-request-invalid", [
      "options must be an object",
    ]);
  }
  const errors: string[] = [];
  const requesterDid = checkDid(options.requesterDid, "requesterDid", errors);
  const requesterName = checkText(options.requesterName, "requesterName", errors);
  const requesterLegalEntity = checkText(
    options.requesterLegalEntity,
    "requesterLegalEntity",
    errors,
  );
  const purpose = checkEnum(options.purpose, BIOMETRIC_CONSENT_PURPOSES, "purpose", errors);
  const processingSurface = checkEnum(
    options.processingSurface,
    BIOMETRIC_PROCESSING_SURFACES,
    "processingSurface",
    errors,
  );
  const meetingId = checkText(options.meetingId, "meetingId", errors, true);
  const groupName = checkText(options.groupName, "groupName", errors, true);
  if (errors.length > 0) {
    throw new BiometricConsentLinkError("biometric-consent-request-invalid", errors);
  }

  const duration = resolveBiometricConsentDuration(options);
  const urlOptions = { allowInsecureLocalhost: options.allowInsecureLocalhost === true };
  const callbackUrl =
    options.callbackUrl === undefined
      ? undefined
      : validateBiometricConsentUrl(options.callbackUrl, "callbackUrl", urlOptions);
  const webhookUrl =
    options.webhookUrl === undefined
      ? undefined
      : validateBiometricConsentUrl(options.webhookUrl, "webhookUrl", urlOptions);

  let url: string | undefined;
  if (options.linkId !== undefined || options.openKeyBaseUrl !== undefined) {
    if (options.linkId === undefined || options.openKeyBaseUrl === undefined) {
      throw new BiometricConsentLinkError("biometric-consent-request-invalid", [
        "openKeyBaseUrl and linkId must be given together",
      ]);
    }
    url = biometricConsentLinkUrl(options.openKeyBaseUrl, options.linkId, urlOptions);
  }

  const payload: BiometricConsentLinkRequestPayload = {
    schema: BIOMETRIC_CONSENT_LINK_REQUEST_SCHEMA,
    requesterDid: requesterDid!,
    requesterName: requesterName!,
    requesterLegalEntity: requesterLegalEntity!,
    purpose: purpose!,
    scopePreset: duration.scopePreset,
    durationSeconds: duration.durationSeconds,
    ...(meetingId !== undefined ? { meetingId } : {}),
    ...(groupName !== undefined ? { groupName } : {}),
    processingSurface: processingSurface!,
    ...(callbackUrl !== undefined ? { callbackUrl } : {}),
    ...(webhookUrl !== undefined ? { webhookUrl } : {}),
    capability: {
      space: BIOMETRICS_SPACE,
      path: BIOMETRICS_VOICEPRINT_KEY_PATH,
      actions: [BIOMETRICS.VOICEPRINT_MATCH],
    },
    displayNameOnly: true,
    noAppInstall: true,
    biometricOnly: true,
  };
  return { payload, body: JSON.stringify(payload), ...(url !== undefined ? { url } : {}) };
}

// ---------------------------------------------------------------------------
// Consent-link callback
// ---------------------------------------------------------------------------

export interface BiometricConsentLinkCallback {
  /** CID of the delegation. At least one of `delegationCid`/`delegation`. */
  delegationCid?: string;
  /** Serialized delegation. At least one of `delegationCid`/`delegation`. */
  delegation?: string;
  ownerDid: string;
  /** Display name the owner chose to share, or `null`. */
  optionalDisplayName: string | null;
  /** RFC 3339 timestamp. */
  expiresAt: string;
  purpose: BiometricConsentPurpose;
  biometricOnly: true;
  /** Echo of the `/a/<id>` link id, when hosted OpenKey sends it. */
  linkId?: string;
}

export const BIOMETRIC_CONSENT_CALLBACK_FIELDS = Object.freeze([
  "delegationCid",
  "delegation",
  "ownerDid",
  "optionalDisplayName",
  "expiresAt",
  "purpose",
  "biometricOnly",
  "linkId",
] as const satisfies readonly (keyof BiometricConsentLinkCallback)[]);

export interface ParseBiometricConsentLinkCallbackOptions {
  /** Reference time for the expiry checks. Defaults to the current time. */
  now?: Date;
  /** Refuse a callback whose purpose differs. */
  expectedPurpose?: BiometricConsentPurpose;
  /**
   * Requested duration. `expiresAt` may not exceed `now` + this (plus a
   * 5-minute clock skew). Defaults to, and may not exceed, 365 days.
   */
  maxDurationSeconds?: number;
}

const TEMPLATE_KEY_RE =
  /embedding|template|voiceprint|vector|feature|fp32|b64|base64|audio|wav|pcm|waveform|recording|sample/i;

function isTemplateField(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    (VOICEPRINT_TEMPLATE_RECORD_FIELDS as readonly string[]).includes(key) ||
    VOICEPRINT_FORBIDDEN_AUDIO_FIELDS.includes(lower) ||
    TEMPLATE_KEY_RE.test(key)
  );
}

/**
 * Parse and validate the delegation callback from a biometric consent link.
 * Accepts a parsed object or JSON text. Unknown fields are refused; template,
 * embedding and audio fields are refused with
 * `biometric-consent-callback-template-data`.
 */
export function parseBiometricConsentLinkCallback(
  input: unknown,
  options: ParseBiometricConsentLinkCallbackOptions = {},
): BiometricConsentLinkCallback {
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      throw new BiometricConsentLinkError("biometric-consent-callback-invalid", [
        "callback is not valid JSON",
      ]);
    }
  }
  if (!isPlainObject(value)) {
    throw new BiometricConsentLinkError("biometric-consent-callback-invalid", [
      "callback must be a JSON object",
    ]);
  }

  const allowed = new Set<string>(BIOMETRIC_CONSENT_CALLBACK_FIELDS);
  const templateFields = Object.keys(value).filter((k) => !allowed.has(k) && isTemplateField(k));
  if (templateFields.length > 0) {
    throw new BiometricConsentLinkError("biometric-consent-callback-template-data", [
      `template or embedding fields are not permitted: ${templateFields.join(", ")}`,
    ]);
  }

  const errors: string[] = [];
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) errors.push(`unexpected field "${key}"`);
  }

  const hasCid = value.delegationCid !== undefined;
  const hasDelegation = value.delegation !== undefined;
  if (!hasCid && !hasDelegation) errors.push("delegationCid or delegation is required");
  if (hasCid) {
    const cid = value.delegationCid;
    let ok = typeof cid === "string" && cid.length <= MAX_STRING_LENGTH;
    if (ok) {
      try {
        CID.parse(cid as string);
      } catch {
        ok = false;
      }
    }
    if (!ok) errors.push("delegationCid must be a CID string");
  }
  if (hasDelegation) {
    const d = value.delegation;
    if (typeof d !== "string" || d.trim() === "" || d.length > MAX_DELEGATION_LENGTH) {
      errors.push(`delegation must be a non-empty string of at most ${MAX_DELEGATION_LENGTH} characters`);
    }
  }

  checkDid(value.ownerDid, "ownerDid", errors);
  if (value.optionalDisplayName !== undefined && value.optionalDisplayName !== null) {
    checkText(value.optionalDisplayName, "optionalDisplayName", errors);
  }
  const purpose = checkEnum(value.purpose, BIOMETRIC_CONSENT_PURPOSES, "purpose", errors);
  if (
    purpose !== undefined &&
    options.expectedPurpose !== undefined &&
    purpose !== options.expectedPurpose
  ) {
    errors.push(`purpose must be "${options.expectedPurpose}"`);
  }
  if (value.biometricOnly !== true) errors.push("biometricOnly must be true");
  if (value.linkId !== undefined && (typeof value.linkId !== "string" || !LINK_ID_RE.test(value.linkId))) {
    errors.push("linkId must be 1-128 characters of [A-Za-z0-9_-]");
  }

  const maxDuration = options.maxDurationSeconds ?? BIOMETRIC_CONSENT_MAX_DURATION_SECONDS;
  if (
    !Number.isSafeInteger(maxDuration) ||
    maxDuration <= 0 ||
    maxDuration > BIOMETRIC_CONSENT_MAX_DURATION_SECONDS
  ) {
    throw new BiometricConsentLinkError("biometric-consent-duration-invalid", [
      `maxDurationSeconds must be an integer in (0, ${BIOMETRIC_CONSENT_MAX_DURATION_SECONDS}]`,
    ]);
  }
  const expiresAt = value.expiresAt;
  const expiresMs =
    typeof expiresAt === "string" && RFC3339_RE.test(expiresAt) ? Date.parse(expiresAt) : NaN;
  if (Number.isNaN(expiresMs)) {
    errors.push("expiresAt must be an RFC 3339 timestamp");
  } else {
    const nowMs = (options.now ?? new Date()).getTime();
    if (expiresMs <= nowMs) errors.push("expiresAt must be in the future");
    if (expiresMs > nowMs + (maxDuration + EXPIRY_SKEW_SECONDS) * 1000) {
      errors.push(`expiresAt must be within ${maxDuration} seconds`);
    }
  }

  if (errors.length > 0) {
    throw new BiometricConsentLinkError("biometric-consent-callback-invalid", errors);
  }

  const v = value as Record<string, unknown>;
  return {
    ...(hasCid ? { delegationCid: v.delegationCid as string } : {}),
    ...(hasDelegation ? { delegation: v.delegation as string } : {}),
    ownerDid: v.ownerDid as string,
    optionalDisplayName: (v.optionalDisplayName as string | null | undefined) ?? null,
    expiresAt: v.expiresAt as string,
    purpose: purpose!,
    biometricOnly: true,
    ...(v.linkId !== undefined ? { linkId: v.linkId as string } : {}),
  };
}
