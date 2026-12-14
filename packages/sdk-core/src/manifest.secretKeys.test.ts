import { describe, expect, test } from "bun:test";
import { composeManifestRequest, type Manifest } from "./manifest";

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

// With the signed-in owner known, a manifest's `secrets` block asks decrypt on the own key of each secret it reads, so
// the owner approves the read in one request and the read asks nothing more.
describe("a secrets block with the owner asks decrypt on each read secret's own key", () => {
  function secretsManifest(secrets: Manifest["secrets"]): Manifest {
    return { manifest_version: 1, app_id: "xyz.tinycloud.reader", name: "Reader", defaults: false, secrets } as Manifest;
  }
  const encryption = (secrets: Manifest["secrets"], ownerDid?: string) =>
    composeManifestRequest([secretsManifest(secrets)], {
      includeAccountRegistryPermissions: false,
      ...(ownerDid === undefined ? {} : { ownerDid }),
    }).resources.filter((resource) => resource.service === "tinycloud.encryption");

  test("one exact key per read secret, global and scoped, on the EIP-55 owner's default network", () => {
    expect(encryption({ OPENAI_API_KEY: true, SLACK_TOKEN: { scope: "xyz-tinycloud-feed" } }, LOWER)).toEqual([
      {
        service: "tinycloud.encryption",
        space: "encryption",
        path: `urn:tinycloud:encryption:${CANONICAL}:default/secrets/openai_api_key`,
        actions: ["tinycloud.encryption/decrypt"],
      },
      {
        service: "tinycloud.encryption",
        space: "encryption",
        path: `urn:tinycloud:encryption:${CANONICAL}:default/secrets/scoped/xyz-tinycloud-feed/slack_token`,
        actions: ["tinycloud.encryption/decrypt"],
      },
    ]);
  });

  test("never the network root or a secrets/ prefix", () => {
    for (const resource of encryption({ OPENAI_API_KEY: true, SLACK_TOKEN: { scope: "feed" } }, CANONICAL)) {
      expect(resource.path).toMatch(/:default\/secrets\/(?:scoped\/[a-z0-9-]+\/)?[a-z0-9_]+$/);
    }
  });

  test("a write-only secret asks no decrypt", () => {
    expect(encryption({ OPENAI_API_KEY: ["write"] }, CANONICAL)).toEqual([]);
  });

  test("without the owner the block asks the vault entries only", () => {
    expect(encryption({ OPENAI_API_KEY: true })).toEqual([]);
  });
});
