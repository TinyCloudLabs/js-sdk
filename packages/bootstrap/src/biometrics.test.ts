import { describe, expect, test } from "bun:test";

import {
  BIOMETRICS,
  BIOMETRICS_MATCH_ONLY_ACTIONS,
  BIOMETRICS_RAW_TEMPLATE_ACTIONS,
  BIOMETRICS_SPACE,
  BIOMETRICS_VOICEPRINT_KEY_PATH,
  BIOMETRICS_VOICEPRINT_KV_KEY,
  BOOTSTRAP_ALLOWLIST,
  BOOTSTRAP_MANIFEST,
  BOOTSTRAP_SESSION_REQUESTS,
  BOOTSTRAP_SPACE_MANIFESTS,
  BOOTSTRAP_SPACE_NAMES,
  CAPABILITY_REGISTRY,
  ENCRYPTION,
  KV,
  VOICEPRINT_MIN_DIM,
  VOICEPRINT_TEMPLATE_SCHEMA_V1,
  VoiceprintTemplateValidationError,
  biometricsSpaceId,
  bootstrapSteps,
  isBiometricsMatchOnlyAction,
  isBiometricsRawTemplateAction,
  parseVoiceprintTemplateRecord,
  validateVoiceprintTemplateRecord,
} from "./index";

const ADDRESS_LOWER = "0x1234567890abcdef1234567890abcdef12345678";
const ADDRESS_EIP55 = "0x1234567890AbcdEF1234567890aBcdef12345678";

function embeddingB64(values: number[]): string {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((v, i) => view.setFloat32(i * 4, v, true));
  return btoa(String.fromCharCode(...bytes));
}

function validRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const dim = 192;
  return {
    schema: VOICEPRINT_TEMPLATE_SCHEMA_V1,
    embedding_fp32_b64: embeddingB64(Array.from({ length: dim }, (_, i) => i / dim - 0.5)),
    dim,
    model_id: "ecapa-tdnn",
    model_version: "1.0.0",
    channel_type: "microphone",
    enrolled_speech_secs: 12.5,
    calibration_version: "cal-1",
    consent_record_id: "consent-abc",
    created_at: "2026-12-01T00:00:00Z",
    last_used_at: null,
    expires_at: "2027-12-01T00:00:00Z",
    ...overrides,
  };
}

function errorsOf(input: unknown): string[] {
  const result = validateVoiceprintTemplateRecord(input);
  return result.ok ? [] : result.errors;
}

describe("biometrics space is reserved but never bootstrapped", () => {
  test("BOOTSTRAP_SPACE_NAMES does not include biometrics", () => {
    expect(BIOMETRICS_SPACE).toBe("biometrics");
    expect(BOOTSTRAP_SPACE_NAMES as readonly string[]).not.toContain("biometrics");
  });

  test("no default bootstrap manifest, request, allowlist entry, or step targets biometrics", () => {
    expect(Object.keys(BOOTSTRAP_SPACE_MANIFESTS)).not.toContain(BIOMETRICS_SPACE);
    expect(Object.keys(BOOTSTRAP_SESSION_REQUESTS)).not.toContain(BIOMETRICS_SPACE);
    expect(BOOTSTRAP_MANIFEST.spaces.map((s) => s.name)).not.toContain(BIOMETRICS_SPACE);
    for (const descriptor of BOOTSTRAP_MANIFEST.spaces) {
      expect(descriptor.manifest.space).not.toBe(BIOMETRICS_SPACE);
      for (const permission of descriptor.manifest.permissions ?? []) {
        expect(permission.space).not.toBe(BIOMETRICS_SPACE);
      }
    }
    for (const request of Object.values(BOOTSTRAP_SESSION_REQUESTS)) {
      expect(request.resources.map((r) => r.space)).not.toContain(BIOMETRICS_SPACE);
    }
    expect(BOOTSTRAP_ALLOWLIST.map((e) => e.space)).not.toContain(BIOMETRICS_SPACE);
    expect(JSON.stringify(bootstrapSteps(ADDRESS_LOWER, 1))).not.toContain(":biometrics");
  });

  test("biometricsSpaceId uses the EIP-55 pkh space URI", () => {
    expect(biometricsSpaceId(ADDRESS_LOWER, 1)).toBe(
      `tinycloud:pkh:eip155:1:${ADDRESS_EIP55}:biometrics`,
    );
    expect(biometricsSpaceId(ADDRESS_LOWER, 8453)).toBe(
      `tinycloud:pkh:eip155:8453:${ADDRESS_EIP55}:biometrics`,
    );
    expect(() => biometricsSpaceId("0xnope", 1)).toThrow();
    expect(() => biometricsSpaceId(ADDRESS_LOWER, 0)).toThrow();
  });

  test("voiceprint key paths", () => {
    expect(BIOMETRICS_VOICEPRINT_KEY_PATH).toBe("biometrics/voiceprint/v1");
    expect(BIOMETRICS_VOICEPRINT_KV_KEY).toBe("biometrics/voiceprint/v1/active.json");
    expect(BIOMETRICS_VOICEPRINT_KV_KEY.startsWith(`${BIOMETRICS_VOICEPRINT_KEY_PATH}/`)).toBe(true);
  });
});

describe("biometrics capabilities", () => {
  test("match-only and raw-template action sets are disjoint", () => {
    expect(BIOMETRICS_MATCH_ONLY_ACTIONS).toEqual([
      BIOMETRICS.VOICEPRINT_MATCH,
      BIOMETRICS.VOICEPRINT_EXTRACT,
    ]);
    expect(BIOMETRICS_RAW_TEMPLATE_ACTIONS).toEqual([KV.GET, ENCRYPTION.DECRYPT]);
    for (const action of BIOMETRICS_MATCH_ONLY_ACTIONS) {
      expect(BIOMETRICS_RAW_TEMPLATE_ACTIONS).not.toContain(action);
      expect(isBiometricsMatchOnlyAction(action)).toBe(true);
      expect(isBiometricsRawTemplateAction(action)).toBe(false);
    }
    expect(isBiometricsRawTemplateAction("tinycloud.kv/get")).toBe(true);
    expect(isBiometricsRawTemplateAction("tinycloud.encryption/decrypt")).toBe(true);
    expect(isBiometricsMatchOnlyAction("tinycloud.kv/get")).toBe(false);
  });

  test("match-only URNs are hand-authored, not in the vendored registry", () => {
    expect(BIOMETRICS.VOICEPRINT_MATCH).toBe("tinycloud.biometrics.voiceprint/match");
    expect(BIOMETRICS.VOICEPRINT_EXTRACT).toBe("tinycloud.biometrics.voiceprint/extract");
    const urns = CAPABILITY_REGISTRY.map((e) => e.urn as string);
    expect(urns).not.toContain(BIOMETRICS.VOICEPRINT_MATCH);
    expect(urns).not.toContain(BIOMETRICS.VOICEPRINT_EXTRACT);
  });

  test("enroll is a write-only action outside the match-only set", () => {
    expect(BIOMETRICS.VOICEPRINT_ENROLL).toBe("tinycloud.biometrics.voiceprint/enroll");
    expect(isBiometricsMatchOnlyAction(BIOMETRICS.VOICEPRINT_ENROLL)).toBe(false);
    expect(isBiometricsRawTemplateAction(BIOMETRICS.VOICEPRINT_ENROLL)).toBe(false);
  });
});

describe("voiceprint template validator", () => {
  test("accepts a valid record and returns only contract fields", () => {
    const record = validRecord({ last_used_at: "2026-12-02T10:00:00.123+01:00" });
    const parsed = parseVoiceprintTemplateRecord(record);
    expect(parsed).toEqual(record as never);
    expect(parsed).not.toBe(record);
    expect(parseVoiceprintTemplateRecord(JSON.stringify(record))).toEqual(record as never);
  });

  test("accepts dims across the typical range", () => {
    for (const dim of [192, 256, 512]) {
      const record = validRecord({
        dim,
        embedding_fp32_b64: embeddingB64(new Array(dim).fill(0.25)),
      });
      expect(validateVoiceprintTemplateRecord(record).ok).toBe(true);
    }
  });

  test.each([
    "raw_audio",
    "audio",
    "audio_b64",
    "wav",
    "pcm",
    "mp3",
    "waveform",
    "enrollment_audio",
    "pcm_samples",
  ])("rejects raw audio field %s", (field) => {
    const errors = errorsOf(validRecord({ [field]: "AAAA" }));
    expect(errors).toContain(`raw audio field "${field}" is not permitted`);
    expect(() => parseVoiceprintTemplateRecord(validRecord({ [field]: "AAAA" }))).toThrow(
      VoiceprintTemplateValidationError,
    );
  });

  test("rejects any other unexpected field", () => {
    expect(errorsOf(validRecord({ note: "x" }))).toEqual(['unexpected field "note"']);
  });

  test("rejects missing fields and non-objects", () => {
    const { consent_record_id: _omit, ...rest } = validRecord();
    expect(errorsOf(rest)).toContain('missing field "consent_record_id"');
    expect(errorsOf(null)).toEqual(["record must be a JSON object"]);
    expect(errorsOf([])).toEqual(["record must be a JSON object"]);
    expect(errorsOf("{}")).toEqual(["record must be a JSON object"]);
    expect(() => parseVoiceprintTemplateRecord("{not json")).toThrow(
      VoiceprintTemplateValidationError,
    );
  });

  test("rejects wrong schema", () => {
    expect(errorsOf(validRecord({ schema: "tinycloud.biometrics.voiceprint/v2" }))).toContain(
      `schema must be "${VOICEPRINT_TEMPLATE_SCHEMA_V1}"`,
    );
  });

  test("dim lower bound is 64", () => {
    expect(VOICEPRINT_MIN_DIM).toBe(64);
    const record = (dim: number) => validRecord({ dim, embedding_fp32_b64: embeddingB64(new Array(dim).fill(0.25)) });
    expect(validateVoiceprintTemplateRecord(record(64)).ok).toBe(true);
    expect(errorsOf(record(63))).toContain("dim must be an integer in [64, 4096]");
    expect(errorsOf(record(1))).toContain("dim must be an integer in [64, 4096]");
  });

  test.each([0, -1, 1.5, Number.NaN, "192", 5000])("rejects dim %p", (dim) => {
    expect(errorsOf(validRecord({ dim })).some((e) => e.startsWith("dim must be"))).toBe(true);
  });

  test("rejects malformed or mis-sized embeddings", () => {
    expect(errorsOf(validRecord({ embedding_fp32_b64: "" }))).toContain(
      "embedding_fp32_b64 must be a non-empty base64 string",
    );
    expect(errorsOf(validRecord({ embedding_fp32_b64: "AAA*" }))).toContain(
      "embedding_fp32_b64 must be standard padded base64",
    );
    expect(errorsOf(validRecord({ embedding_fp32_b64: "AAAA AAAA" }))).toContain(
      "embedding_fp32_b64 must be standard padded base64",
    );
    expect(errorsOf(validRecord({ embedding_fp32_b64: "AAA" }))).toContain(
      "embedding_fp32_b64 must be standard padded base64",
    );
    expect(
      errorsOf(validRecord({ embedding_fp32_b64: embeddingB64(new Array(191).fill(0)) })),
    ).toContain("embedding_fp32_b64 must decode to dim * 4 = 768 bytes (got 764)");
  });

  test.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "rejects non-finite float32 %p",
    (bad) => {
      const values = new Array(192).fill(0.1);
      values[7] = bad;
      expect(errorsOf(validRecord({ embedding_fp32_b64: embeddingB64(values) }))).toContain(
        "embedding_fp32_b64 contains a non-finite value at index 7",
      );
    },
  );

  test.each([0, -3, Number.POSITIVE_INFINITY, "10"])(
    "rejects enrolled_speech_secs %p",
    (secs) => {
      expect(errorsOf(validRecord({ enrolled_speech_secs: secs }))).toContain(
        "enrolled_speech_secs must be a finite number > 0",
      );
    },
  );

  test("rejects empty string metadata", () => {
    for (const field of [
      "model_id",
      "model_version",
      "channel_type",
      "calibration_version",
      "consent_record_id",
    ]) {
      expect(errorsOf(validRecord({ [field]: " " }))).toContain(
        `${field} must be a non-empty string`,
      );
      expect(errorsOf(validRecord({ [field]: 1 }))).toContain(
        `${field} must be a non-empty string`,
      );
    }
  });

  test("rejects bad timestamps and orderings", () => {
    expect(errorsOf(validRecord({ created_at: "2026-12-01" }))).toContain(
      "created_at must be an RFC 3339 timestamp",
    );
    expect(errorsOf(validRecord({ expires_at: null }))).toContain(
      "expires_at must be an RFC 3339 timestamp",
    );
    expect(errorsOf(validRecord({ last_used_at: 0 }))).toContain(
      "last_used_at must be an RFC 3339 timestamp or null",
    );
    expect(errorsOf(validRecord({ expires_at: "2026-11-01T00:00:00Z" }))).toContain(
      "expires_at must be after created_at",
    );
    expect(errorsOf(validRecord({ last_used_at: "2026-11-01T00:00:00Z" }))).toContain(
      "last_used_at must not be before created_at",
    );
  });
});
