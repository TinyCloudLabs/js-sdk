/**
 * Reserved `:biometrics` space contract.
 *
 * The `biometrics` space holds per-account voiceprint templates. It is a
 * reserved space name, but it is NOT part of the bootstrap set: ordinary
 * sign-ins never provision it. It is created lazily, only when the account
 * explicitly opts in to enrollment.
 *
 * This module defines:
 * - the reserved space name and voiceprint key paths,
 * - capability constants that separate match-only invocation from raw
 *   template read/decrypt, and
 * - the `tinycloud.biometrics.voiceprint/v1` template record type and its
 *   strict runtime validator.
 *
 * Details: TC-4603
 */

// ---------------------------------------------------------------------------
// Space and key paths
// ---------------------------------------------------------------------------

/** Reserved space name. Never included in `BOOTSTRAP_SPACE_NAMES`. */
export const BIOMETRICS_SPACE = "biometrics" as const;

/** Dedicated encryption key path for voiceprint templates (v1). */
export const BIOMETRICS_VOICEPRINT_KEY_PATH = "biometrics/voiceprint/v1" as const;

/** KV key holding the active voiceprint template record (v1). */
export const BIOMETRICS_VOICEPRINT_KV_KEY =
  "biometrics/voiceprint/v1/active.json" as const;

/** Schema identifier carried by every v1 voiceprint template record. */
export const VOICEPRINT_TEMPLATE_SCHEMA_V1 =
  "tinycloud.biometrics.voiceprint/v1" as const;

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

/**
 * Biometric capability URNs.
 *
 * `VOICEPRINT_MATCH` / `VOICEPRINT_EXTRACT` are match-only invocations: the
 * holder can ask the node to compare or derive against the stored template
 * without ever receiving the template itself. These are hand-authored and not
 * (yet) present in the vendored node capability registry.
 */
const VOICEPRINT_MATCH = "tinycloud.biometrics.voiceprint/match" as const;
const VOICEPRINT_EXTRACT = "tinycloud.biometrics.voiceprint/extract" as const;
/**
 * Write-only enrollment: the holder stores a voiceprint template. It never
 * returns template material, so it is not a match-only action and is not in
 * {@link BIOMETRICS_MATCH_ONLY_ACTIONS}.
 */
const VOICEPRINT_ENROLL = "tinycloud.biometrics.voiceprint/enroll" as const;

export const BIOMETRICS = { VOICEPRINT_MATCH, VOICEPRINT_EXTRACT, VOICEPRINT_ENROLL } as const;

// The frozen lists below take plain bindings and literals, never property
// reads, and are marked pure: bundlers then drop them from consumers that do
// not use them (the replica worker and web-sdk size ratchets, TC-858).

/** Actions that permit match-only use of a voiceprint, never raw access. */
export const BIOMETRICS_MATCH_ONLY_ACTIONS: readonly string[] = /* @__PURE__ */ Object.freeze([
  VOICEPRINT_MATCH,
  VOICEPRINT_EXTRACT,
]);

/**
 * Actions that expose the raw template (ciphertext read + decrypt). Grants of
 * these on the biometrics space are equivalent to handing over the template
 * and must be treated as distinct from match-only access.
 */
export const BIOMETRICS_RAW_TEMPLATE_ACTIONS: readonly string[] = /* @__PURE__ */ Object.freeze([
  "tinycloud.kv/get", // KV.GET
  "tinycloud.encryption/decrypt", // ENCRYPTION.DECRYPT
]);

/** True when `action` is a match-only biometric invocation. */
export function isBiometricsMatchOnlyAction(action: string): boolean {
  return BIOMETRICS_MATCH_ONLY_ACTIONS.includes(action);
}

/** True when `action` grants raw template read or decrypt. */
export function isBiometricsRawTemplateAction(action: string): boolean {
  return BIOMETRICS_RAW_TEMPLATE_ACTIONS.includes(action);
}

// ---------------------------------------------------------------------------
// Template record
// ---------------------------------------------------------------------------

/** Lower bound on embedding dimension. */
export const VOICEPRINT_MIN_DIM = 64;
/** Upper bound on embedding dimension (bounds decode size). */
export const VOICEPRINT_MAX_DIM = 4096;
/** Upper bound on free-form string fields. */
const MAX_STRING_LENGTH = 256;

export interface VoiceprintTemplateRecord {
  schema: typeof VOICEPRINT_TEMPLATE_SCHEMA_V1;
  /** Standard base64 of `dim` little-endian float32 values (`dim * 4` bytes). */
  embedding_fp32_b64: string;
  /** Embedding dimension, e.g. 192..512. */
  dim: number;
  model_id: string;
  model_version: string;
  channel_type: string;
  /** Seconds of speech used for enrollment; strictly positive. */
  enrolled_speech_secs: number;
  calibration_version: string;
  consent_record_id: string;
  /** RFC 3339 timestamp. */
  created_at: string;
  /** RFC 3339 timestamp, or `null` if never used. */
  last_used_at: string | null;
  /** RFC 3339 timestamp; must be after `created_at`. */
  expires_at: string;
}

export const VOICEPRINT_TEMPLATE_RECORD_FIELDS = /* @__PURE__ */ Object.freeze([
  "schema",
  "embedding_fp32_b64",
  "dim",
  "model_id",
  "model_version",
  "channel_type",
  "enrolled_speech_secs",
  "calibration_version",
  "consent_record_id",
  "created_at",
  "last_used_at",
  "expires_at",
] as const satisfies readonly (keyof VoiceprintTemplateRecord)[]);

/**
 * Field names that indicate raw audio. Records carrying any of these are
 * rejected with a dedicated error, in addition to the general unknown-field
 * rejection.
 */
export const VOICEPRINT_FORBIDDEN_AUDIO_FIELDS: readonly string[] = /* @__PURE__ */ Object.freeze([
  "raw_audio",
  "audio",
  "audio_b64",
  "audio_base64",
  "audio_data",
  "audio_url",
  "wav",
  "wav_b64",
  "pcm",
  "pcm_b64",
  "mp3",
  "ogg",
  "opus",
  "flac",
  "samples",
  "waveform",
  "recording",
]);

export type VoiceprintTemplateValidationResult =
  | { ok: true; value: VoiceprintTemplateRecord }
  | { ok: false; errors: string[] };

export class VoiceprintTemplateValidationError extends Error {
  readonly errors: readonly string[];

  constructor(errors: readonly string[]) {
    super(`Invalid voiceprint template record: ${errors.join("; ")}`);
    this.name = "VoiceprintTemplateValidationError";
    this.errors = errors;
  }
}

const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const RFC3339_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const AUDIO_KEY_RE = /(^|_)(audio|wav|pcm|waveform|recording)(_|$)/i;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function decodeBase64(input: string): Uint8Array {
  const binary = atob(input);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function checkString(
  record: Record<string, unknown>,
  field: string,
  errors: string[],
): void {
  const value = record[field];
  if (typeof value !== "string" || value.trim() === "") {
    errors.push(`${field} must be a non-empty string`);
  } else if (value.length > MAX_STRING_LENGTH) {
    errors.push(`${field} must be at most ${MAX_STRING_LENGTH} characters`);
  }
}

function checkTimestamp(
  record: Record<string, unknown>,
  field: string,
  errors: string[],
  nullable = false,
): number | undefined {
  const value = record[field];
  if (nullable && value === null) return undefined;
  if (typeof value !== "string" || !RFC3339_RE.test(value)) {
    errors.push(
      `${field} must be an RFC 3339 timestamp${nullable ? " or null" : ""}`,
    );
    return undefined;
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    errors.push(`${field} is not a valid date`);
    return undefined;
  }
  return ms;
}

/**
 * Validate an untrusted value against the v1 voiceprint template contract.
 * Never throws. Unknown fields — and raw-audio fields in particular — are
 * rejected.
 */
export function validateVoiceprintTemplateRecord(
  input: unknown,
): VoiceprintTemplateValidationResult {
  if (!isPlainObject(input)) {
    return { ok: false, errors: ["record must be a JSON object"] };
  }
  const errors: string[] = [];
  const allowed = new Set<string>(VOICEPRINT_TEMPLATE_RECORD_FIELDS);

  for (const key of Object.keys(input)) {
    if (allowed.has(key)) continue;
    if (VOICEPRINT_FORBIDDEN_AUDIO_FIELDS.includes(key.toLowerCase()) || AUDIO_KEY_RE.test(key)) {
      errors.push(`raw audio field "${key}" is not permitted`);
    } else {
      errors.push(`unexpected field "${key}"`);
    }
  }
  for (const field of VOICEPRINT_TEMPLATE_RECORD_FIELDS) {
    if (!(field in input)) errors.push(`missing field "${field}"`);
  }

  if (input.schema !== VOICEPRINT_TEMPLATE_SCHEMA_V1) {
    errors.push(`schema must be "${VOICEPRINT_TEMPLATE_SCHEMA_V1}"`);
  }

  const dim = input.dim;
  const dimValid =
    typeof dim === "number" &&
    Number.isSafeInteger(dim) &&
    dim >= VOICEPRINT_MIN_DIM &&
    dim <= VOICEPRINT_MAX_DIM;
  if (!dimValid) {
    errors.push(
      `dim must be an integer in [${VOICEPRINT_MIN_DIM}, ${VOICEPRINT_MAX_DIM}]`,
    );
  }

  const embedding = input.embedding_fp32_b64;
  if (typeof embedding !== "string" || embedding === "") {
    errors.push("embedding_fp32_b64 must be a non-empty base64 string");
  } else if (!BASE64_RE.test(embedding)) {
    errors.push("embedding_fp32_b64 must be standard padded base64");
  } else if (dimValid) {
    const bytes = decodeBase64(embedding);
    const expected = (dim as number) * 4;
    if (bytes.length !== expected) {
      errors.push(
        `embedding_fp32_b64 must decode to dim * 4 = ${expected} bytes (got ${bytes.length})`,
      );
    } else {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let i = 0; i < (dim as number); i++) {
        if (!Number.isFinite(view.getFloat32(i * 4, true))) {
          errors.push(`embedding_fp32_b64 contains a non-finite value at index ${i}`);
          break;
        }
      }
    }
  }

  for (const field of [
    "model_id",
    "model_version",
    "channel_type",
    "calibration_version",
    "consent_record_id",
  ]) {
    checkString(input, field, errors);
  }

  const secs = input.enrolled_speech_secs;
  if (typeof secs !== "number" || !Number.isFinite(secs) || secs <= 0) {
    errors.push("enrolled_speech_secs must be a finite number > 0");
  }

  const createdAt = checkTimestamp(input, "created_at", errors);
  const lastUsedAt = checkTimestamp(input, "last_used_at", errors, true);
  const expiresAt = checkTimestamp(input, "expires_at", errors);
  if (createdAt !== undefined && expiresAt !== undefined && expiresAt <= createdAt) {
    errors.push("expires_at must be after created_at");
  }
  if (createdAt !== undefined && lastUsedAt !== undefined && lastUsedAt < createdAt) {
    errors.push("last_used_at must not be before created_at");
  }

  if (errors.length > 0) return { ok: false, errors };

  const value = {} as Record<string, unknown>;
  for (const field of VOICEPRINT_TEMPLATE_RECORD_FIELDS) value[field] = input[field];
  return { ok: true, value: value as unknown as VoiceprintTemplateRecord };
}

/**
 * Parse and validate a v1 voiceprint template record. Accepts either a parsed
 * value or the JSON text stored at {@link BIOMETRICS_VOICEPRINT_KV_KEY}.
 * Throws {@link VoiceprintTemplateValidationError} on any violation.
 */
export function parseVoiceprintTemplateRecord(input: unknown): VoiceprintTemplateRecord {
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      throw new VoiceprintTemplateValidationError(["record is not valid JSON"]);
    }
  }
  const result = validateVoiceprintTemplateRecord(value);
  if (!result.ok) throw new VoiceprintTemplateValidationError(result.errors);
  return result.value;
}
