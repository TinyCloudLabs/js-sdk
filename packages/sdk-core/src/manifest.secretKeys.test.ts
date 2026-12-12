import { describe, expect, test } from "bun:test";
import { composeManifestRequest, expandDelegationPermissionEntries, type Manifest } from "./manifest";
import { splitManifestBiometrics } from "./biometrics-grant";

const LOWER = "did:pkh:eip155:1:0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed";
const CANONICAL = "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";

function manifestWith(path: string, actions: string[]): Manifest {
  return {
    manifest_version: 1,
    app_id: "xyz.tinycloud.example",
    name: "Example",
    space: "secrets",
    defaults: false,
    permissions: [{ service: "tinycloud.encryption", path, actions }],
  } as Manifest;
}

function encryptionResources(path: string, actions: string[]) {
  return composeManifestRequest([manifestWith(path, actions)], { includeAccountRegistryPermissions: false })
    .resources.filter((resource) => resource.service === "tinycloud.encryption");
}

describe("exact per-secret keys in manifest permissions", () => {
  test("decrypt and key.create on one secret's key are emitted for the EIP-55 owner", () => {
    expect(encryptionResources(`urn:tinycloud:encryption:${LOWER}:default/secrets/openai_api_key`, ["decrypt", "key.create"])).toEqual([{
      service: "tinycloud.encryption",
      space: "encryption",
      path: `urn:tinycloud:encryption:${CANONICAL}:default/secrets/openai_api_key`,
      actions: ["tinycloud.encryption/decrypt", "tinycloud.encryption/key.create"],
    }]);
  });

  test("a scoped secret's key is accepted", () => {
    expect(encryptionResources(`urn:tinycloud:encryption:${CANONICAL}:default/secrets/scoped/xyz-tinycloud-feed/slack_token`, ["tinycloud.encryption/decrypt"]))
      .toEqual([expect.objectContaining({
        path: `urn:tinycloud:encryption:${CANONICAL}:default/secrets/scoped/xyz-tinycloud-feed/slack_token`,
        actions: ["tinycloud.encryption/decrypt"],
      })]);
  });

  test("TinyChat's Google Meet refresh token key (hyphenated scope) is accepted", () => {
    expect(encryptionResources(`urn:tinycloud:encryption:${CANONICAL}:default/secrets/scoped/google-meet/refresh_token`, ["decrypt"]))
      .toEqual([expect.objectContaining({
        path: `urn:tinycloud:encryption:${CANONICAL}:default/secrets/scoped/google-meet/refresh_token`,
        actions: ["tinycloud.encryption/decrypt"],
      })]);
  });

  test("a scope over 64 characters has no key of its own", () => {
    expect(() => encryptionResources(`urn:tinycloud:encryption:${CANONICAL}:default/secrets/scoped/${"a".repeat(65)}/refresh_token`, ["decrypt"])).toThrow();
  });

  test.each([
    ["the whole secrets prefix", "default/secrets/"],
    ["a scope prefix", "default/secrets/scoped/feed/"],
    ["the bare secrets key", "default/secrets"],
    ["an upper-case name", "default/secrets/OPENAI_API_KEY"],
    ["a reserved scope", "default/secrets/scoped/global/openai_api_key"],
    ["a name over 64 characters", `default/secrets/a${"b".repeat(64)}`],
    ["a deeper path", "default/secrets/openai_api_key/extra"],
    ["another network", "work/secrets/openai_api_key"],
    ["an app key", "default/apps/xyz.tinycloud.example/k"],
  ])("%s is refused", (_label, suffix) => {
    expect(() => encryptionResources(`urn:tinycloud:encryption:${CANONICAL}:${suffix}`, ["decrypt"])).toThrow();
  });

  test.each([["network.create"], ["key.block"], ["tinycloud.encryption/key.delete"]])("%s on a secret key is refused", (action) => {
    expect(() => encryptionResources(`urn:tinycloud:encryption:${CANONICAL}:default/secrets/openai_api_key`, [action])).toThrow();
  });
});

describe("exact biometrics voiceprint key in manifest permissions", () => {
  test("decrypt and key.create on biometrics/voiceprint/v1 are emitted for the EIP-55 owner", () => {
    expect(encryptionResources(`urn:tinycloud:encryption:${LOWER}:default/biometrics/voiceprint/v1`, ["decrypt", "key.create"])).toEqual([{
      service: "tinycloud.encryption",
      space: "encryption",
      path: `urn:tinycloud:encryption:${CANONICAL}:default/biometrics/voiceprint/v1`,
      actions: ["tinycloud.encryption/decrypt", "tinycloud.encryption/key.create"],
    }]);
  });

  test("splitManifestBiometrics keeps biometrics encryption key entry intact", () => {
    const manifest: Manifest = {
      manifest_version: 1,
      app_id: "so.openkey.biometrics",
      name: "OpenKey Biometrics",
      space: "biometrics",
      defaults: false,
      permissions: [{
        service: "tinycloud.encryption",
        path: `urn:tinycloud:encryption:${CANONICAL}:default/biometrics/voiceprint/v1`,
        actions: ["decrypt"],
      }],
    } as Manifest;
    const split = splitManifestBiometrics(manifest);
    expect(split.biometrics).toBeUndefined();
    expect(split.permissions).toEqual(manifest.permissions);
  });

  test.each([
    ["the biometrics prefix", "default/biometrics/"],
    ["the bare biometrics path", "default/biometrics"],
    ["a non-canonical biometrics key", "default/biometrics/voiceprint/v2"],
    ["another path under biometrics", "default/biometrics/other"],
    ["another network", "work/biometrics/voiceprint/v1"],
  ])("%s is refused", (_label, suffix) => {
    expect(() => encryptionResources(`urn:tinycloud:encryption:${CANONICAL}:${suffix}`, ["decrypt"])).toThrow();
  });

  test.each([["network.create"], ["key.block"], ["tinycloud.encryption/key.delete"]])("%s on the biometrics key is refused", (action) => {
    expect(() => encryptionResources(`urn:tinycloud:encryption:${CANONICAL}:default/biometrics/voiceprint/v1`, [action])).toThrow();
  });

  test("expandDelegationPermissionEntries allows exact biometrics/voiceprint/v1 decrypt and refuses prefixes, non-canonical owners, or key.create", () => {
    const exact = `urn:tinycloud:encryption:${CANONICAL}:default/biometrics/voiceprint/v1`;
    expect(expandDelegationPermissionEntries([
      { service: "tinycloud.encryption", path: exact, actions: ["decrypt"] },
    ])).toEqual([
      expect.objectContaining({
        service: "tinycloud.encryption",
        space: "encryption",
        path: exact,
        actions: ["tinycloud.encryption/decrypt"],
        skipPrefix: true,
      }),
    ]);
    expect(() =>
      expandDelegationPermissionEntries([
        { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${LOWER}:default/biometrics/voiceprint/v1`, actions: ["decrypt"] },
      ]),
    ).toThrow();
    for (const [suffix, actions] of [
      ["default/biometrics", ["decrypt"]],
      ["default/biometrics/", ["decrypt"]],
      ["default/biometrics/voiceprint/", ["decrypt"]],
      ["default/biometrics/other", ["decrypt"]],
      ["default/biometrics/voiceprint/v2", ["decrypt"]],
      ["work/biometrics/voiceprint/v1", ["decrypt"]],
      ["default/biometrics/voiceprint/v1", ["key.create"]],
      ["default/biometrics/voiceprint/v1", ["key.block"]],
      ["default/biometrics/voiceprint/v1", ["key.delete"]],
    ] as const) {
      expect(() =>
        expandDelegationPermissionEntries([
          { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${CANONICAL}:${suffix}`, actions: [...actions] },
        ]),
      ).toThrow();
    }
    expect(expandDelegationPermissionEntries([
      { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${CANONICAL}:work/biometricsx/v1`, actions: ["decrypt"] },
    ])).toEqual([
      expect.objectContaining({
        path: `urn:tinycloud:encryption:${CANONICAL}:work/biometricsx/v1`,
        actions: ["tinycloud.encryption/decrypt"],
      }),
    ]);
  });

  test("splitManifestBiometrics catches space-inherited non-encryption entries when biometrics block is present", () => {
    const manifestWithBlock: Manifest = {
      manifest_version: 1,
      app_id: "xyz.tinycloud.example",
      name: "Example",
      space: "biometrics",
      defaults: false,
      permissions: [{ service: "tinycloud.kv", path: "vault/biometrics/voiceprint/v1/active.json", actions: ["get"] }],
      biometrics: { purpose: "verify voice", retention: "until_withdrawn", actions: ["match"] },
    } as Manifest;
    expect(() => splitManifestBiometrics(manifestWithBlock)).toThrow();

    const ownerManifest: Manifest = {
      manifest_version: 1,
      app_id: "so.openkey.biometrics",
      name: "OpenKey Biometrics",
      space: "biometrics",
      defaults: false,
      permissions: [
        { service: "tinycloud.kv", path: "vault/biometrics/voiceprint/v1/active.json", actions: ["put"] },
        { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${CANONICAL}:default/biometrics/voiceprint/v1`, actions: ["decrypt", "key.create"] },
      ],
    } as Manifest;
    const split = splitManifestBiometrics(ownerManifest);
    expect(split.biometrics).toBeUndefined();
    expect(split.permissions).toEqual(ownerManifest.permissions);
  });
});
