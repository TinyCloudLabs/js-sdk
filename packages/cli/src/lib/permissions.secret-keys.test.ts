import { describe, expect, mock, test } from "bun:test";
import { rawEncryptionOwnerMatches } from "./owner-did.js";

const OWNER_DID = "did:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412";
const OWNER_LOWER = "did:pkh:eip155:1:0xd559ccd9eb87c530a9a349262669386de93cf412";
const OTHER_DID = "did:pkh:eip155:1:0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const activeProfile: Record<string, unknown> = {
  name: "agent", host: "https://node.tinycloud.test", chainId: 1, spaceName: "default",
  did: "did:key:z6MkSession", ownerDid: OWNER_DID, createdAt: "2026-06-01T00:00:00.000Z",
};

mock.module("../config/profiles.js", () => ({
  ProfileManager: { getProfile: async () => activeProfile, getSession: async () => null },
}));

// Imported after mock.module so permissions.ts sees the mocked ProfileManager.
const { loadManifestPermissions, resolvePermissionSpaces } = await import("./permissions.js");

function manifestSource(manifest: Record<string, unknown>): string {
  return `base64:${Buffer.from(JSON.stringify(manifest)).toString("base64")}`;
}

const encryption = <T extends { service: string }>(permissions: T[]) =>
  permissions.filter((permission) => permission.service === "tinycloud.encryption");

describe("per-secret keys in CLI manifests", () => {
  test("a secrets block reads each secret with its own key, plus the network decrypt until the flip", async () => {
    const permissions = await loadManifestPermissions(
      manifestSource({ app_id: "xyz.tinycloud.agent", secrets: { OPENAI_API_KEY: true, ELEVENLABS_API_KEY: ["get"] } }),
      "agent", { allowLogicalSpaces: true },
    );
    expect(encryption(permissions).map((permission) => permission.path).sort()).toEqual([
      `urn:tinycloud:encryption:${OWNER_DID}:default`,
      `urn:tinycloud:encryption:${OWNER_DID}:default/secrets/elevenlabs_api_key`,
      `urn:tinycloud:encryption:${OWNER_DID}:default/secrets/openai_api_key`,
    ]);
    expect(encryption(permissions).every((permission) =>
      permission.space === "encryption" && permission.actions.join() === "tinycloud.encryption/decrypt")).toBe(true);
  });

  // TC-4600: `auth login --manifest` leaves the secrets block out; `auth request --secrets-only` asks for only it.
  test("a secrets block can be left out of, or be all of, the request; the manifest's own encryption entries are not secrets", async () => {
    const source = manifestSource({
      app_id: "xyz.tinycloud.agent", space: "default",
      permissions: [
        { service: "tinycloud.kv", path: "notes/", actions: ["get"] },
        { service: "tinycloud.encryption", space: "default", path: "share/", skipPrefix: true, actions: ["decrypt"] },
      ],
      secrets: { OPENAI_API_KEY: true },
    });
    const all = await loadManifestPermissions(source, "agent", { allowLogicalSpaces: true });
    const general = await loadManifestPermissions(source, "agent", { allowLogicalSpaces: true, secrets: "exclude" });
    const secrets = await loadManifestPermissions(source, "agent", { allowLogicalSpaces: true, secrets: "only" });
    const inSecrets = (permission: { space?: string }) => permission.space === "secrets" || permission.space?.endsWith(":secrets") === true;
    expect(general.some(inSecrets)).toBe(false);
    expect(general.map((permission) => permission.path)).toContain("xyz.tinycloud.agent/notes/");
    // The Share prefix decrypt stays with the sign-in.
    expect(encryption(general)).toHaveLength(1);
    expect(encryption(general)[0]!.path).toEndWith("share/");
    expect(secrets.every((permission) => inSecrets(permission) ||
      (permission.service === "tinycloud.encryption" && !permission.path.endsWith("share/")))).toBe(true);
    expect(secrets.some(inSecrets)).toBe(true);
    expect([...general, ...secrets].length).toBe(all.length);
    await expect(loadManifestPermissions(manifestSource({ app_id: "xyz.tinycloud.agent", permissions: [] }), "agent",
      { allowLogicalSpaces: true, secrets: "only" })).rejects.toMatchObject({ code: "NO_MANIFEST_SECRETS" });
  });

  test("a secret name over 64 characters is refused by the manifest, never given the network decrypt", async () => {
    const long = `A${"B".repeat(64)}`;
    await expect(loadManifestPermissions(
      manifestSource({ app_id: "xyz.tinycloud.agent", secrets: { [long]: true } }),
      "agent", { allowLogicalSpaces: true },
    )).rejects.toThrow(/must match/);
  });

  test("an explicit exact-key entry (the tc-secrets skill's manifest) is requested with its owner in EIP-55 form", async () => {
    const permissions = await loadManifestPermissions(manifestSource({
      app_id: "xyz.tinycloud.agent",
      space: "secrets",
      permissions: [
        { service: "tinycloud.kv", path: "vault/secrets/OPENAI_API_KEY", skipPrefix: true, actions: ["get"] },
        { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${OWNER_LOWER}:default/secrets/openai_api_key`, actions: ["decrypt"] },
      ],
    }), "agent", { allowLogicalSpaces: true });
    expect(encryption(permissions)).toEqual([{
      service: "tinycloud.encryption",
      space: "encryption",
      path: `urn:tinycloud:encryption:${OWNER_DID}:default/secrets/openai_api_key`,
      actions: ["tinycloud.encryption/decrypt"],
    }]);
  });

  test.each([
    ["the secrets prefix", `urn:tinycloud:encryption:${OWNER_DID}:default/secrets/`],
    ["an app key", `urn:tinycloud:encryption:${OWNER_DID}:default/apps/xyz.tinycloud.agent/k`],
    ["another network's secret key", `urn:tinycloud:encryption:${OWNER_DID}:work/secrets/openai_api_key`],
    ["the biometrics prefix", `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics/`],
    ["the bare biometrics path", `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics`],
    ["a non-canonical biometrics key", `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics/other`],
  ])("%s is refused before sign-in", async (_label, path) => {
    await expect(loadManifestPermissions(manifestSource({
      app_id: "xyz.tinycloud.agent",
      permissions: [{ service: "tinycloud.encryption", path, actions: ["decrypt"] }],
    }), "agent", { allowLogicalSpaces: true })).rejects.toMatchObject({ code: "INVALID_MANIFEST" });
  });

  test("an explicit exact biometrics/voiceprint/v1 entry is requested in EIP-55 form, and key.delete is refused", async () => {
    const permissions = await loadManifestPermissions(manifestSource({
      app_id: "so.openkey.biometrics",
      space: "biometrics",
      permissions: [
        { service: "tinycloud.kv", path: "vault/biometrics/voiceprint/v1/active.json", skipPrefix: true, actions: ["put"] },
        { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${OWNER_LOWER}:default/biometrics/voiceprint/v1`, actions: ["decrypt", "key.create"] },
      ],
    }), "agent", { allowLogicalSpaces: true });
    expect(encryption(permissions)).toEqual([{
      service: "tinycloud.encryption",
      space: "encryption",
      path: `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics/voiceprint/v1`,
      actions: ["tinycloud.encryption/decrypt", "tinycloud.encryption/key.create"],
    }]);

    await expect(loadManifestPermissions(manifestSource({
      app_id: "so.openkey.biometrics",
      permissions: [{
        service: "tinycloud.encryption",
        path: `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics/voiceprint/v1`,
        actions: ["key.delete"],
      }],
    }), "agent", { allowLogicalSpaces: true })).rejects.toMatchObject({ code: "INVALID_MANIFEST" });
  });

  test("resolvePermissionSpaces allows exact biometrics/voiceprint/v1 and refuses prefixes or non-canonical keys", async () => {
    const resolved = await resolvePermissionSpaces([
      {
        service: "tinycloud.encryption",
        space: "encryption",
        path: `urn:tinycloud:encryption:${OWNER_LOWER}:default/biometrics/voiceprint/v1`,
        actions: ["decrypt"],
      },
    ], "agent", { allowLogicalSpaces: true });
    expect(resolved).toEqual([{
      service: "tinycloud.encryption",
      space: "encryption",
      path: `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics/voiceprint/v1`,
      actions: ["tinycloud.encryption/decrypt"],
    }]);

    for (const badPath of [
      `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics/`,
      `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics`,
      `urn:tinycloud:encryption:${OWNER_DID}:default/biometrics/other`,
    ]) {
      await expect(resolvePermissionSpaces([
        {
          service: "tinycloud.encryption",
          space: "encryption",
          path: badPath,
          actions: ["decrypt"],
        },
      ], "agent", { allowLogicalSpaces: true })).rejects.toMatchObject({ code: "INVALID_MANIFEST" });
    }
  });
});

describe("signed per-secret key grants", () => {
  const key = (owner: string, rest: string) => `urn:tinycloud:encryption:${owner}:${rest}`;

  test("one secret's key on the signer's default network is the signer's", () => {
    expect(rawEncryptionOwnerMatches(key(OWNER_LOWER, "default/secrets/openai_api_key"), OWNER_DID)).toBe(true);
    expect(rawEncryptionOwnerMatches(key(OWNER_DID, "default/secrets/scoped/google-meet/refresh_token"), OWNER_DID)).toBe(true);
    expect(rawEncryptionOwnerMatches(key(OTHER_DID, "default/secrets/openai_api_key"), OWNER_DID)).toBe(false);
    expect(rawEncryptionOwnerMatches(key(OWNER_DID, "work/secrets/openai_api_key"), OWNER_DID)).toBe(false);
    expect(rawEncryptionOwnerMatches(key(OWNER_DID, "default/apps/x/k"), OWNER_DID)).toBe(false);
  });

  test("a signed secrets/ prefix is never the signer's: no CLI flow asks for one", () => {
    expect(rawEncryptionOwnerMatches(key(OWNER_DID, "default/secrets/"), OWNER_DID)).toBe(false);
    expect(rawEncryptionOwnerMatches(key(OWNER_DID, "default/secrets/scoped/feed/"), OWNER_DID)).toBe(false);
  });
});
