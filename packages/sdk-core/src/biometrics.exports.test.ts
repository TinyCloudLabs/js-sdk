import { expect, test } from "bun:test";

import * as direct from "@tinycloud/bootstrap";
import * as core from "@tinycloud/sdk-core";
import * as coreBootstrap from "./bootstrap/index";

const NAMES = [
  "BIOMETRICS",
  "BIOMETRICS_MATCH_ONLY_ACTIONS",
  "BIOMETRICS_RAW_TEMPLATE_ACTIONS",
  "BIOMETRICS_SPACE",
  "BIOMETRICS_VOICEPRINT_KEY_PATH",
  "BIOMETRICS_VOICEPRINT_KV_KEY",
  "VOICEPRINT_TEMPLATE_SCHEMA_V1",
  "VoiceprintTemplateValidationError",
  "biometricsSpaceId",
  "isBiometricsMatchOnlyAction",
  "isBiometricsRawTemplateAction",
  "parseVoiceprintTemplateRecord",
  "validateVoiceprintTemplateRecord",
] as const;

test("sdk-core re-exports the @tinycloud/bootstrap biometrics contract", () => {
  for (const name of NAMES) {
    expect(direct[name]).toBeDefined();
    expect(core[name]).toBe(direct[name] as never);
    expect(coreBootstrap[name]).toBe(direct[name] as never);
  }
});

test("sdk-core bootstrap space names exclude biometrics", () => {
  expect(core.BOOTSTRAP_SPACE_NAMES as readonly string[]).not.toContain(core.BIOMETRICS_SPACE);
  expect(core.BIOMETRICS.VOICEPRINT_MATCH).toBe("tinycloud.biometrics.voiceprint/match");
  expect(core.BIOMETRICS_RAW_TEMPLATE_ACTIONS).toEqual([core.KV.GET, core.ENCRYPTION.DECRYPT]);
});
