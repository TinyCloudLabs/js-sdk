import { describe, expect, test } from "bun:test";
import { CID } from "multiformats/cid";
import { create as createDigest } from "multiformats/hashes/digest";

import * as core from "@tinycloud/sdk-core";
import * as consentLink from "./biometrics-consent-link";
import {
  BIOMETRICS,
  BIOMETRICS_VOICEPRINT_KEY_PATH,
  ENCRYPTION,
  KV,
  biometricsSpaceId,
} from "@tinycloud/bootstrap";
import {
  BIOMETRIC_CONSENT_MAX_DURATION_SECONDS,
  BIOMETRIC_CONSENT_SCOPE_PRESETS,
  BiometricConsentLinkError,
  biometricConsentLinkUrl,
  buildBiometricMatchCapabilities,
  createBiometricConsentLinkRequest,
  parseBiometricConsentLinkCallback,
  resolveBiometricConsentDuration,
  validateBiometricConsentUrl,
  type BiometricConsentLinkErrorCode,
  type BiometricConsentLinkRequestOptions,
} from "./biometrics-consent-link";

const DAY = 24 * 60 * 60;
const ADDRESS = "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed";
const CID_STR = CID.create(1, 0x71, createDigest(0x12, new Uint8Array(32).fill(7))).toString();
const NOW = new Date("2026-12-06T12:00:00Z");

function expectCode(fn: () => unknown, code: BiometricConsentLinkErrorCode): BiometricConsentLinkError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(BiometricConsentLinkError);
    expect((err as BiometricConsentLinkError).code).toBe(code);
    return err as BiometricConsentLinkError;
  }
  throw new Error(`expected ${code}`);
}

describe("scope presets and duration cap", () => {
  test("presets have the documented durations", () => {
    expect(BIOMETRIC_CONSENT_SCOPE_PRESETS).toEqual({
      this_meeting: DAY,
      recurring_calls: 90 * DAY,
      annual_max: 365 * DAY,
    });
    expect(BIOMETRIC_CONSENT_MAX_DURATION_SECONDS).toBe(365 * DAY);
    for (const secs of Object.values(BIOMETRIC_CONSENT_SCOPE_PRESETS)) {
      expect(secs).toBeLessThanOrEqual(BIOMETRIC_CONSENT_MAX_DURATION_SECONDS);
    }
    expect(Object.isFrozen(BIOMETRIC_CONSENT_SCOPE_PRESETS)).toBe(true);
  });

  test("resolves presets, defaulting to this_meeting", () => {
    expect(resolveBiometricConsentDuration()).toEqual({ scopePreset: "this_meeting", durationSeconds: DAY });
    expect(resolveBiometricConsentDuration({ scopePreset: "recurring_calls" })).toEqual({
      scopePreset: "recurring_calls",
      durationSeconds: 90 * DAY,
    });
    expect(resolveBiometricConsentDuration({ scopePreset: "annual_max" }).durationSeconds).toBe(365 * DAY);
  });

  test("custom seconds override the preset", () => {
    expect(resolveBiometricConsentDuration({ scopePreset: "annual_max", durationSeconds: 3600 })).toEqual({
      scopePreset: "custom",
      durationSeconds: 3600,
    });
    expect(resolveBiometricConsentDuration({ durationSeconds: 365 * DAY }).durationSeconds).toBe(365 * DAY);
    expect(resolveBiometricConsentDuration({ durationSeconds: 1 }).durationSeconds).toBe(1);
  });

  test("custom seconds outside (0, 365 days] are refused", () => {
    for (const bad of [0, -1, 365 * DAY + 1, 400 * DAY, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectCode(() => resolveBiometricConsentDuration({ durationSeconds: bad }), "biometric-consent-duration-invalid");
    }
    expectCode(
      () => resolveBiometricConsentDuration({ durationSeconds: "60" as unknown as number }),
      "biometric-consent-duration-invalid",
    );
  });

  test("unknown presets are refused", () => {
    for (const bad of ["forever", "toString", "__proto__"]) {
      expectCode(
        () => resolveBiometricConsentDuration({ scopePreset: bad as never }),
        "biometric-consent-duration-invalid",
      );
    }
  });
});

describe("buildBiometricMatchCapabilities", () => {
  test("defaults to voiceprint match on the owner's biometrics space", () => {
    const caps = buildBiometricMatchCapabilities(ADDRESS, 1);
    expect(caps).toEqual([
      {
        service: "tinycloud.biometrics.voiceprint",
        space: biometricsSpaceId(ADDRESS, 1),
        path: BIOMETRICS_VOICEPRINT_KEY_PATH,
        actions: [BIOMETRICS.VOICEPRINT_MATCH],
        expiryMs: DAY * 1000,
      },
    ]);
    expect(caps[0]!.space.endsWith(":biometrics")).toBe(true);
  });

  test("accepts every match-only action, deduplicated, with duration", () => {
    const [cap] = buildBiometricMatchCapabilities(ADDRESS, 8453, {
      actions: [BIOMETRICS.VOICEPRINT_EXTRACT, BIOMETRICS.VOICEPRINT_MATCH, BIOMETRICS.VOICEPRINT_MATCH],
      scopePreset: "recurring_calls",
    });
    expect(cap!.actions).toEqual([BIOMETRICS.VOICEPRINT_MATCH, BIOMETRICS.VOICEPRINT_EXTRACT]);
    expect(cap!.expiryMs).toBe(90 * DAY * 1000);
    expect(cap!.space).toBe(biometricsSpaceId(ADDRESS, 8453));
  });

  test("refuses raw KV and decrypt actions in full and short form", () => {
    const raw = [
      KV.GET, KV.LIST, KV.PUT, KV.DEL, KV.DELETE, KV.METADATA, ENCRYPTION.DECRYPT,
      "get", "list", "put", "del", "decrypt", "tinycloud.kv/sync", "tinycloud.encryption/network.create",
    ];
    for (const action of raw) {
      const err = expectCode(
        () => buildBiometricMatchCapabilities(ADDRESS, 1, { actions: [BIOMETRICS.VOICEPRINT_MATCH, action] }),
        "biometric-consent-raw-action",
      );
      expect(err.message).toContain(action);
    }
  });

  test("refuses other non-match actions and empty lists", () => {
    for (const actions of [["tinycloud.sql/read"], ["match"], [], [42 as unknown as string]]) {
      expectCode(
        () => buildBiometricMatchCapabilities(ADDRESS, 1, { actions }),
        "biometric-consent-action-not-match-only",
      );
    }
  });

  test("enforces the duration cap and owner validity", () => {
    expectCode(
      () => buildBiometricMatchCapabilities(ADDRESS, 1, { durationSeconds: 365 * DAY + 1 }),
      "biometric-consent-duration-invalid",
    );
    expect(() => buildBiometricMatchCapabilities("0xnope", 1)).toThrow();
    expect(() => buildBiometricMatchCapabilities(ADDRESS, 0)).toThrow();
  });
});

describe("validateBiometricConsentUrl", () => {
  test("accepts https and normalizes", () => {
    expect(validateBiometricConsentUrl("https://app.example/cb", "callbackUrl")).toBe("https://app.example/cb");
  });

  test("refuses non-https unless localhost is explicitly allowed", () => {
    for (const bad of ["http://app.example/cb", "ftp://app.example", "javascript:alert(1)", "data:text/plain,x"]) {
      expectCode(() => validateBiometricConsentUrl(bad, "callbackUrl"), "biometric-consent-url-invalid");
      expectCode(
        () => validateBiometricConsentUrl(bad, "callbackUrl", { allowInsecureLocalhost: true }),
        "biometric-consent-url-invalid",
      );
    }
    for (const local of ["http://localhost:3000/cb", "http://127.0.0.1/cb", "http://[::1]:8080/cb"]) {
      expectCode(() => validateBiometricConsentUrl(local, "callbackUrl"), "biometric-consent-url-invalid");
      expect(validateBiometricConsentUrl(local, "callbackUrl", { allowInsecureLocalhost: true })).toBe(local);
    }
    expectCode(
      () => validateBiometricConsentUrl("http://localhost.evil.example/", "callbackUrl", { allowInsecureLocalhost: true }),
      "biometric-consent-url-invalid",
    );
  });

  test("refuses credentials, fragments and malformed values", () => {
    for (const bad of ["https://u:p@app.example/", "https://app.example/#x", "not a url", "", 7, "https://x/" + "a".repeat(2100)]) {
      expectCode(() => validateBiometricConsentUrl(bad, "webhookUrl"), "biometric-consent-url-invalid");
    }
  });
});

const BASE_REQUEST: BiometricConsentLinkRequestOptions = {
  requesterDid: "did:web:meet.example",
  requesterName: "Meet Example",
  requesterLegalEntity: "Meet Example Ltd.",
  purpose: "voiceprint_app_match",
  processingSurface: "attested_tee",
};

describe("createBiometricConsentLinkRequest", () => {
  test("builds the minimal payload with fixed metadata", () => {
    const { payload, body, url } = createBiometricConsentLinkRequest(BASE_REQUEST);
    expect(payload).toEqual({
      schema: "tinycloud.biometrics.consent-link/request/v1",
      requesterDid: "did:web:meet.example",
      requesterName: "Meet Example",
      requesterLegalEntity: "Meet Example Ltd.",
      purpose: "voiceprint_app_match",
      scopePreset: "this_meeting",
      durationSeconds: DAY,
      processingSurface: "attested_tee",
      capability: {
        space: "biometrics",
        path: BIOMETRICS_VOICEPRINT_KEY_PATH,
        actions: [BIOMETRICS.VOICEPRINT_MATCH],
      },
      displayNameOnly: true,
      noAppInstall: true,
      biometricOnly: true,
    });
    expect(JSON.parse(body)).toEqual(payload);
    expect(url).toBeUndefined();
    expect("meetingId" in payload).toBe(false);
  });

  test("includes optional fields and builds the /a/<id> URL", () => {
    const { payload, url } = createBiometricConsentLinkRequest({
      ...BASE_REQUEST,
      purpose: "voiceprint_peer_match",
      processingSurface: "on_device",
      scopePreset: "recurring_calls",
      meetingId: "mtg-123",
      groupName: "Weekly sync",
      callbackUrl: "https://meet.example/consent/done",
      webhookUrl: "https://api.meet.example/hooks/consent",
      openKeyBaseUrl: "https://openkey.example/",
      linkId: "abc_DEF-123",
    });
    expect(url).toBe("https://openkey.example/a/abc_DEF-123");
    expect(payload.scopePreset).toBe("recurring_calls");
    expect(payload.durationSeconds).toBe(90 * DAY);
    expect(payload.meetingId).toBe("mtg-123");
    expect(payload.groupName).toBe("Weekly sync");
    expect(payload.callbackUrl).toBe("https://meet.example/consent/done");
    expect(payload.webhookUrl).toBe("https://api.meet.example/hooks/consent");
    expect(payload.processingSurface).toBe("on_device");
  });

  test("custom duration is capped at 365 days", () => {
    expect(createBiometricConsentLinkRequest({ ...BASE_REQUEST, durationSeconds: 7 * DAY }).payload).toMatchObject({
      scopePreset: "custom",
      durationSeconds: 7 * DAY,
    });
    for (const bad of [0, -5, 365 * DAY + 1]) {
      expectCode(
        () => createBiometricConsentLinkRequest({ ...BASE_REQUEST, durationSeconds: bad }),
        "biometric-consent-duration-invalid",
      );
    }
  });

  test("refuses non-https callback and webhook URLs unless localhost is allowed", () => {
    expectCode(
      () => createBiometricConsentLinkRequest({ ...BASE_REQUEST, callbackUrl: "http://meet.example/cb" }),
      "biometric-consent-url-invalid",
    );
    expectCode(
      () => createBiometricConsentLinkRequest({ ...BASE_REQUEST, webhookUrl: "http://localhost:4000/hook" }),
      "biometric-consent-url-invalid",
    );
    const dev = createBiometricConsentLinkRequest({
      ...BASE_REQUEST,
      webhookUrl: "http://localhost:4000/hook",
      openKeyBaseUrl: "http://localhost:5173",
      linkId: "dev1",
      allowInsecureLocalhost: true,
    });
    expect(dev.payload.webhookUrl).toBe("http://localhost:4000/hook");
    expect(dev.url).toBe("http://localhost:5173/a/dev1");
  });

  test("refuses invalid requester fields, enums and link parameters", () => {
    const cases: Array<Partial<BiometricConsentLinkRequestOptions> & Record<string, unknown>> = [
      { requesterDid: "meet.example" },
      { requesterDid: "" },
      { requesterName: "  " },
      { requesterLegalEntity: undefined },
      { requesterName: "x".repeat(257) },
      { requesterName: "line\nbreak" },
      { purpose: "voiceprint_identify" as never },
      { processingSurface: "cloud" as never },
      { meetingId: "" },
      { groupName: 5 as never },
      { linkId: "abc" },
      { openKeyBaseUrl: "https://openkey.example", linkId: "../etc" },
      { openKeyBaseUrl: "https://openkey.example", linkId: "" },
    ];
    for (const override of cases) {
      expectCode(
        () => createBiometricConsentLinkRequest({ ...BASE_REQUEST, ...override } as BiometricConsentLinkRequestOptions),
        "biometric-consent-request-invalid",
      );
    }
    expectCode(
      () => createBiometricConsentLinkRequest(null as never),
      "biometric-consent-request-invalid",
    );
    expectCode(
      () => createBiometricConsentLinkRequest({ ...BASE_REQUEST, openKeyBaseUrl: "http://openkey.example", linkId: "a" }),
      "biometric-consent-url-invalid",
    );
  });

  test("caller-supplied overrides cannot weaken fixed metadata", () => {
    const { payload } = createBiometricConsentLinkRequest({
      ...BASE_REQUEST,
      displayNameOnly: false,
      noAppInstall: false,
      biometricOnly: false,
      capability: { actions: [KV.GET] },
    } as unknown as BiometricConsentLinkRequestOptions);
    expect(payload.displayNameOnly).toBe(true);
    expect(payload.noAppInstall).toBe(true);
    expect(payload.biometricOnly).toBe(true);
    expect(payload.capability.actions).toEqual([BIOMETRICS.VOICEPRINT_MATCH]);
  });
});

describe("biometricConsentLinkUrl", () => {
  test("keeps a base path and refuses queries", () => {
    expect(biometricConsentLinkUrl("https://openkey.example/hosted/", "id1")).toBe("https://openkey.example/hosted/a/id1");
    expectCode(() => biometricConsentLinkUrl("https://openkey.example/?x=1", "id1"), "biometric-consent-url-invalid");
  });
});

function callback(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    delegationCid: CID_STR,
    ownerDid: "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
    optionalDisplayName: "Alex",
    expiresAt: "2026-12-07T12:00:00Z",
    purpose: "voiceprint_app_match",
    biometricOnly: true,
    ...overrides,
  };
}

describe("parseBiometricConsentLinkCallback", () => {
  test("parses a valid callback object or JSON text", () => {
    const parsed = parseBiometricConsentLinkCallback(callback(), { now: NOW });
    expect(parsed).toEqual({
      delegationCid: CID_STR,
      ownerDid: "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
      optionalDisplayName: "Alex",
      expiresAt: "2026-12-07T12:00:00Z",
      purpose: "voiceprint_app_match",
      biometricOnly: true,
    });
    expect(parseBiometricConsentLinkCallback(JSON.stringify(callback()), { now: NOW })).toEqual(parsed);
  });

  test("accepts a serialized delegation, null/absent display name and linkId", () => {
    const parsed = parseBiometricConsentLinkCallback(
      callback({ delegationCid: undefined, delegation: "eyJhbGciOi.payload.sig", optionalDisplayName: null, linkId: "abc" }),
      { now: NOW },
    );
    expect(parsed.delegation).toBe("eyJhbGciOi.payload.sig");
    expect(parsed.delegationCid).toBeUndefined();
    expect(parsed.optionalDisplayName).toBeNull();
    expect(parsed.linkId).toBe("abc");
    const { optionalDisplayName: _omit, ...rest } = callback();
    expect(parseBiometricConsentLinkCallback(rest, { now: NOW }).optionalDisplayName).toBeNull();
  });

  test("refuses template, embedding and audio fields", () => {
    for (const field of [
      "embedding_fp32_b64", "embedding", "template", "voiceprintTemplate", "dim", "model_id",
      "vector", "features", "raw_audio", "audio_b64", "wav", "pcm",
    ]) {
      const err = expectCode(
        () => parseBiometricConsentLinkCallback(callback({ [field]: "AAAA" }), { now: NOW }),
        "biometric-consent-callback-template-data",
      );
      expect(err.message).toContain(field);
    }
  });

  test("refuses unknown fields and missing delegation", () => {
    expectCode(() => parseBiometricConsentLinkCallback(callback({ extra: 1 }), { now: NOW }), "biometric-consent-callback-invalid");
    expectCode(
      () => parseBiometricConsentLinkCallback(callback({ delegationCid: undefined }), { now: NOW }),
      "biometric-consent-callback-invalid",
    );
  });

  test("validates each field", () => {
    const bad: Record<string, unknown>[] = [
      { delegationCid: "not-a-cid" },
      { delegationCid: 5 },
      { delegation: "" },
      { delegation: "x".repeat(64 * 1024 + 1) },
      { ownerDid: "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed" },
      { optionalDisplayName: "" },
      { optionalDisplayName: "x".repeat(257) },
      { purpose: "voiceprint_identify" },
      { biometricOnly: false },
      { biometricOnly: "true" },
      { biometricOnly: undefined },
      { expiresAt: "tomorrow" },
      { expiresAt: 1_800_000_000 },
      { linkId: "../x" },
    ];
    for (const override of bad) {
      expectCode(
        () => parseBiometricConsentLinkCallback(callback(override), { now: NOW }),
        "biometric-consent-callback-invalid",
      );
    }
    for (const input of ["{", "null", "[]", 42, null]) {
      expectCode(() => parseBiometricConsentLinkCallback(input, { now: NOW }), "biometric-consent-callback-invalid");
    }
  });

  test("enforces expiry in the future and within the cap", () => {
    expectCode(
      () => parseBiometricConsentLinkCallback(callback({ expiresAt: "2026-12-06T11:59:59Z" }), { now: NOW }),
      "biometric-consent-callback-invalid",
    );
    const atCap = new Date(NOW.getTime() + 365 * DAY * 1000).toISOString();
    expect(parseBiometricConsentLinkCallback(callback({ expiresAt: atCap }), { now: NOW }).expiresAt).toBe(atCap);
    const overCap = new Date(NOW.getTime() + 366 * DAY * 1000).toISOString();
    expectCode(
      () => parseBiometricConsentLinkCallback(callback({ expiresAt: overCap }), { now: NOW }),
      "biometric-consent-callback-invalid",
    );
    const threeDays = new Date(NOW.getTime() + 3 * DAY * 1000).toISOString();
    expectCode(
      () => parseBiometricConsentLinkCallback(callback({ expiresAt: threeDays }), { now: NOW, maxDurationSeconds: DAY }),
      "biometric-consent-callback-invalid",
    );
    expectCode(
      () => parseBiometricConsentLinkCallback(callback(), { now: NOW, maxDurationSeconds: 366 * DAY }),
      "biometric-consent-duration-invalid",
    );
  });

  test("checks the expected purpose", () => {
    expectCode(
      () => parseBiometricConsentLinkCallback(callback(), { now: NOW, expectedPurpose: "voiceprint_peer_match" }),
      "biometric-consent-callback-invalid",
    );
    expect(
      parseBiometricConsentLinkCallback(callback(), { now: NOW, expectedPurpose: "voiceprint_app_match" }).purpose,
    ).toBe("voiceprint_app_match");
  });
});

test("@tinycloud/sdk-core dist exports the consent-link module", () => {
  const names = [
    "BIOMETRIC_CONSENT_MAX_DURATION_SECONDS",
    "BIOMETRIC_CONSENT_SCOPE_PRESETS",
    "BiometricConsentLinkError",
    "buildBiometricMatchCapabilities",
    "createBiometricConsentLinkRequest",
    "parseBiometricConsentLinkCallback",
    "resolveBiometricConsentDuration",
    "validateBiometricConsentUrl",
  ] as const;
  for (const name of names) {
    expect(typeof core[name]).toBe(typeof consentLink[name]);
  }
  expect(core.BIOMETRIC_CONSENT_SCOPE_PRESETS).toEqual(BIOMETRIC_CONSENT_SCOPE_PRESETS);
  expect(core.buildBiometricMatchCapabilities(ADDRESS, 1)).toEqual(buildBiometricMatchCapabilities(ADDRESS, 1));
  expect(core.createBiometricConsentLinkRequest(BASE_REQUEST)).toEqual(createBiometricConsentLinkRequest(BASE_REQUEST));
  expect(() => core.buildBiometricMatchCapabilities(ADDRESS, 1, { actions: [KV.GET] })).toThrow(core.BiometricConsentLinkError);
});
