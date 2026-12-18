import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PROFILES_DIR } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import {
  loadManifestPermissions,
  parseCapSpec,
  resolveAppPermissionForPreview,
  resolvePermissionSpaces,
} from "./permissions.js";

const OWNER_DID = "did:pkh:eip155:1:0x1111111111111111111111111111111111111111";
const APP_SPACE_URI = "tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:applications";
const SECRETS_SPACE_URI = "tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:secrets";
const DEFAULT_NET = `urn:tinycloud:encryption:${OWNER_DID}:default`;
const OTHER_NET = `urn:tinycloud:encryption:${OWNER_DID}:other`;
const SHARE_ID = "0123456789abcdef0123456789abcdef";
const TEST_PROFILE = `guard-test-${process.pid}`;
const TEST_PROFILE_DIR = join(PROFILES_DIR, TEST_PROFILE);

beforeAll(() => {
  mkdirSync(TEST_PROFILE_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(
    join(TEST_PROFILE_DIR, "profile.json"),
    JSON.stringify({
      host: "https://node.tinycloud.test",
      chainId: 1,
      spaceName: "default",
      did: "did:key:z6MkSession",
      ownerDid: OWNER_DID,
      createdAt: "2026-06-01T00:00:00.000Z",
    }),
    { mode: 0o600 },
  );
});

afterAll(() => {
  rmSync(TEST_PROFILE_DIR, { recursive: true, force: true });
});

function b64Manifest(manifest: Record<string, unknown>): string {
  return `base64:${Buffer.from(JSON.stringify(manifest), "utf8").toString("base64")}`;
}

async function catchCliError(fn: () => Promise<unknown>): Promise<CLIError> {
  try {
    await fn();
  } catch (error) {
    expect(error).toBeInstanceOf(CLIError);
    return error as CLIError;
  }
  throw new Error("Expected function to throw CLIError");
}

function catchCliErrorSync(fn: () => unknown): CLIError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(CLIError);
    return error as CLIError;
  }
  throw new Error("Expected function to throw CLIError");
}

describe("raw encryption permission upfront validation (TC-4765)", () => {
  test("rejects tinycloud.encryption/encrypt and short encrypt on app_id bare network URN", async () => {
    for (const actions of [["tinycloud.encryption/encrypt"], ["encrypt"]]) {
      const err = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            app_id: "repro.app",
            space: "secrets",
            permissions: [{ service: "tinycloud.encryption", path: DEFAULT_NET, actions }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(err.code).toBe("INVALID_MANIFEST");
      expect(err.message).toContain("public key");
      expect(err.message).toContain("tinycloud.encryption/decrypt");
    }
  });

  test("aligns bare network URNs with sdk-core (allows decrypt, network.create, network.revoke) and rejects unsupported actions across app_id, id, --cap, and manifest resolve", async () => {
    for (const action of ["network.create", "network.revoke"] as const) {
      const appNet = await loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          permissions: [{ service: "tinycloud.encryption", path: DEFAULT_NET, actions: [action] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      );
      expect(appNet).toEqual([
        { service: "tinycloud.encryption", space: "encryption", path: DEFAULT_NET, actions: [`tinycloud.encryption/${action}`] },
      ]);

      const idNet = await loadManifestPermissions(
        b64Manifest({
          id: "sdk.repro.app",
          app_id: "sdk.repro.app",
          name: "Repro SDK App",
          defaults: false,
          permissions: [{ service: "tinycloud.encryption", path: DEFAULT_NET, actions: [action] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      );
      expect(idNet).toEqual([
        { service: "tinycloud.encryption", space: "encryption", path: DEFAULT_NET, actions: [`tinycloud.encryption/${action}`] },
      ]);

      const capNet = await parseCapSpec(`tinycloud.encryption:encryption:${DEFAULT_NET}:${action}`, TEST_PROFILE, { allowLogicalSpaces: true });
      expect(capNet).toEqual({
        service: "tinycloud.encryption",
        space: "encryption",
        path: DEFAULT_NET,
        actions: [`tinycloud.encryption/${action}`],
      });
    }

    const emptyErr = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          permissions: [{ service: "tinycloud.encryption", path: DEFAULT_NET, actions: [] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(emptyErr.code).toBe("INVALID_MANIFEST");
    expect(emptyErr.message).toContain("at least one allowed action");

    for (const shareActions of [["tinycloud.encryption/encrypt"], ["network.create"]]) {
      const shareErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            app_id: "repro.app",
            permissions: [{ service: "tinycloud.encryption", path: `${DEFAULT_NET}/share/`, actions: shareActions }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(shareErr.code).toBe("INVALID_MANIFEST");
    }

    for (const nonDefaultSharePath of [`${OTHER_NET}/share/`, `${OTHER_NET}/share/${SHARE_ID}`]) {
      const nonDefaultShareErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            app_id: "repro.app",
            permissions: [{ service: "tinycloud.encryption", path: nonDefaultSharePath, actions: ["decrypt"] }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(nonDefaultShareErr.code).toBe("INVALID_MANIFEST");

      const nonDefaultIdErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            id: "sdk.repro.app",
            app_id: "sdk.repro.app",
            name: "Repro SDK App",
            defaults: false,
            permissions: [{ service: "tinycloud.encryption", path: nonDefaultSharePath, actions: ["decrypt"] }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(nonDefaultIdErr.code).toBe("INVALID_MANIFEST");

      const nonDefaultCapErr = await catchCliError(() =>
        parseCapSpec(`tinycloud.encryption:encryption:${nonDefaultSharePath}:decrypt`, TEST_PROFILE, { allowLogicalSpaces: true }),
      );
      expect(nonDefaultCapErr.code).toBe("INVALID_MANIFEST");

      const nonDefaultPreviewErr = catchCliErrorSync(() =>
        resolveAppPermissionForPreview(
          { service: "tinycloud.encryption", path: nonDefaultSharePath, actions: ["decrypt"] },
          "repro.app",
          undefined,
          "applications",
        ),
      );
      expect(nonDefaultPreviewErr.code).toBe("INVALID_MANIFEST");
    }

    const badUrnErr = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          permissions: [{ service: "tinycloud.encryption", path: "urn:tinycloud:encryption:not-a-did:default", actions: ["decrypt"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(badUrnErr.code).toBe("INVALID_MANIFEST");

    const idNetworkEncryptErr = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          id: "sdk.repro.app",
          app_id: "sdk.repro.app",
          name: "Repro SDK App",
          defaults: false,
          permissions: [{ service: "tinycloud.encryption", path: DEFAULT_NET, actions: ["tinycloud.encryption/encrypt"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(idNetworkEncryptErr.code).toBe("INVALID_MANIFEST");
    expect(idNetworkEncryptErr.message).toContain("unknown encryption action");
    expect(idNetworkEncryptErr.message).toContain("public key");

    const idSecretEncryptErr = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          id: "sdk.repro.app",
          app_id: "sdk.repro.app",
          name: "Repro SDK App",
          defaults: false,
          permissions: [{ service: "tinycloud.encryption", path: `${DEFAULT_NET}/secrets/api_key`, actions: ["tinycloud.encryption/encrypt"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(idSecretEncryptErr.code).toBe("INVALID_MANIFEST");
    expect(idSecretEncryptErr.message).toContain("unknown secret key action");
    expect(idSecretEncryptErr.message).toContain("public key");

    const idMixedEncryptErr = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          id: "sdk.repro.app",
          app_id: "sdk.repro.app",
          name: "Repro SDK App",
          defaults: false,
          permissions: [{ service: "tinycloud.encryption", path: `${DEFAULT_NET}/secrets/api_key`, actions: ["read", "encrypt"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(idMixedEncryptErr.code).toBe("INVALID_MANIFEST");
    expect(idMixedEncryptErr.message).toContain("unknown secret key action");
    expect(idMixedEncryptErr.message).toContain("public key");

    const capErr = await catchCliError(() =>
      parseCapSpec(`tinycloud.encryption:encryption:${DEFAULT_NET}:encrypt`, TEST_PROFILE, { allowLogicalSpaces: true }),
    );
    expect(capErr.code).toBe("INVALID_MANIFEST");
    expect(capErr.message).toContain("public key");

    const previewErr = catchCliErrorSync(() =>
      resolveAppPermissionForPreview(
        { service: "tinycloud.encryption", path: DEFAULT_NET, actions: ["tinycloud.encryption/encrypt"] },
        "repro.app",
        undefined,
        "applications",
      ),
    );
    expect(previewErr.code).toBe("INVALID_MANIFEST");
    expect(previewErr.message).toContain("public key");
  });

  test("triggers public-key explanation whenever encrypt appears anywhere in invalid actions", async () => {
    for (const path of [DEFAULT_NET, `${DEFAULT_NET}/share/`, `${DEFAULT_NET}/share/${SHARE_ID}`, `${DEFAULT_NET}/secrets/api_key`]) {
      const appErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            app_id: "repro.app",
            permissions: [{ service: "tinycloud.encryption", path, actions: ["read", "encrypt"] }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(appErr.code).toBe("INVALID_MANIFEST");
      expect(appErr.message).toContain("public key");
      expect(appErr.message).not.toContain('cannot request "tinycloud.encryption/read"');
    }
  });

  test("rejects non-URN tinycloud.encryption entries (empty or default path with encrypt or non-default decrypt)", async () => {
    for (const nonUrn of [
      { service: "tinycloud.encryption", path: "", actions: ["encrypt"] },
      { service: "tinycloud.encryption", path: "default", actions: ["encrypt"] },
      { service: "tinycloud.encryption", space: "default", path: "", actions: ["read", "encrypt"] },
    ]) {
      const manifestErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({ app_id: "repro.app", permissions: [nonUrn] }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(manifestErr.code).toBe("INVALID_MANIFEST");
      expect(manifestErr.message).toContain("public key");

      const previewErr = catchCliErrorSync(() =>
        resolveAppPermissionForPreview(nonUrn, "repro.app", undefined, "applications"),
      );
      expect(previewErr.code).toBe("INVALID_MANIFEST");
      expect(previewErr.message).toContain("public key");
    }

    const capErr = await catchCliError(() =>
      parseCapSpec("tinycloud.encryption:default::encrypt", TEST_PROFILE, { allowLogicalSpaces: true }),
    );
    expect(capErr.code).toBe("INVALID_MANIFEST");
    expect(capErr.message).toContain("public key");

    const nonDefaultSpaceDecryptErr = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          space: "applications",
          permissions: [{ service: "tinycloud.encryption", path: "", actions: ["decrypt"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(nonDefaultSpaceDecryptErr.code).toBe("INVALID_MANIFEST");
  });

  test("allows delegated non-secret named-key decrypt/delegable paths in resolvePermissionSpaces while still refusing them in manifests", async () => {
    const appPrefixPath = `${DEFAULT_NET}/apps/xyz.tinycloud.courier/`;
    const appKeyPath = `${DEFAULT_NET}/apps/xyz.tinycloud.courier/token`;

    for (const path of [appPrefixPath, appKeyPath]) {
      const capResolved = await parseCapSpec(`tinycloud.encryption:encryption:${path}:decrypt`, TEST_PROFILE, { allowLogicalSpaces: true });
      expect(capResolved).toEqual({
        service: "tinycloud.encryption",
        space: "encryption",
        path,
        actions: ["tinycloud.encryption/decrypt"],
      });

      const spaceResolved = await resolvePermissionSpaces(
        [{ service: "tinycloud.encryption", space: "encryption", path, actions: ["decrypt"] }],
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      );
      expect(spaceResolved).toEqual([
        { service: "tinycloud.encryption", space: "encryption", path, actions: ["tinycloud.encryption/decrypt"] },
      ]);

      const capEncryptErr = await catchCliError(() =>
        parseCapSpec(`tinycloud.encryption:encryption:${path}:encrypt`, TEST_PROFILE, { allowLogicalSpaces: true }),
      );
      expect(capEncryptErr.code).toBe("INVALID_MANIFEST");
      expect(capEncryptErr.message).toContain("public key");

      const manifestErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            app_id: "repro.app",
            permissions: [{ service: "tinycloud.encryption", path, actions: ["decrypt"] }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(manifestErr.code).toBe("INVALID_MANIFEST");
      expect(manifestErr.message).toContain("named keys go in manifest.keys");
    }
  });

  test("continues to allow valid decrypt grants on bare, /share/, and exact secret-key URNs", async () => {
    const bare = await loadManifestPermissions(
      b64Manifest({
        app_id: "repro.app",
        permissions: [{ service: "tinycloud.encryption", path: DEFAULT_NET, actions: ["decrypt"] }],
      }),
      TEST_PROFILE,
      { allowLogicalSpaces: true },
    );
    expect(bare).toEqual([
      { service: "tinycloud.encryption", space: "encryption", path: DEFAULT_NET, actions: ["tinycloud.encryption/decrypt"] },
    ]);

    const share = await loadManifestPermissions(
      b64Manifest({
        app_id: "repro.app",
        permissions: [
          { service: "tinycloud.encryption", path: `${DEFAULT_NET}/share/${SHARE_ID}`, actions: ["tinycloud.encryption/decrypt"] },
          { service: "tinycloud.encryption", path: `${DEFAULT_NET}/secrets/api_key`, actions: ["key.create", "decrypt"] },
        ],
      }),
      TEST_PROFILE,
      { allowLogicalSpaces: true },
    );
    expect(share).toHaveLength(2);
    expect(share[0]).toMatchObject({ path: `${DEFAULT_NET}/share/${SHARE_ID}`, actions: ["tinycloud.encryption/decrypt"] });
    expect(share[1]).toMatchObject({
      path: `${DEFAULT_NET}/secrets/api_key`,
      actions: ["tinycloud.encryption/key.create", "tinycloud.encryption/decrypt"],
    });
  });
});

describe("vault/ prefix guards and tinycloud.vault expansion (TC-4765, TC-1389, TC-4707)", () => {
  test("refuses un-skipped tinycloud.kv vault/ paths across spaces (applications, omitted, default, secrets) in app_id and id manifests", async () => {
    for (const space of [undefined, "applications", "default", "secrets"]) {
      for (const path of ["vault/", "/vault/"]) {
        const appErr = await catchCliError(() =>
          loadManifestPermissions(
            b64Manifest({
              app_id: "repro.app",
              ...(space === undefined ? {} : { space }),
              permissions: [{ service: "tinycloud.kv", path, actions: ["list"] }],
            }),
            TEST_PROFILE,
            { allowLogicalSpaces: true },
          ),
        );
        expect(appErr.code).toBe("INVALID_MANIFEST");
        expect(appErr.message).toContain("skipPrefix");
        expect(appErr.message).toContain('prefix": ""');

        const idErr = await catchCliError(() =>
          loadManifestPermissions(
            b64Manifest({
              id: "sdk.repro.app",
              app_id: "sdk.repro.app",
              name: "Repro SDK App",
              defaults: false,
              ...(space === undefined ? {} : { space }),
              permissions: [{ service: "tinycloud.kv", path, actions: ["list"] }],
            }),
            TEST_PROFILE,
            { allowLogicalSpaces: true },
          ),
        );
        expect(idErr.code).toBe("INVALID_MANIFEST");
        expect(idErr.message).toContain("skipPrefix");
        expect(idErr.message).toContain('prefix": ""');
      }
    }

    const secretInDefaultSpace = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          permissions: [{ service: "tinycloud.kv", path: "vault/secrets/API_KEY", actions: ["get"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(secretInDefaultSpace.code).toBe("INVALID_MANIFEST");
    expect(secretInDefaultSpace.message).toContain('"space": "secrets"');
  });

  test("allows explicit root tinycloud.kv vault/ when prefix is empty or skipPrefix is true", async () => {
    const withEmptyPrefix = await loadManifestPermissions(
      b64Manifest({
        app_id: "repro.app",
        prefix: "",
        permissions: [{ service: "tinycloud.kv", path: "vault/", actions: ["list"] }],
      }),
      TEST_PROFILE,
      { allowLogicalSpaces: true },
    );
    expect(withEmptyPrefix).toEqual([
      { service: "tinycloud.kv", space: APP_SPACE_URI, path: "vault/", actions: ["tinycloud.kv/list"] },
    ]);

    const withSkip = await loadManifestPermissions(
      b64Manifest({
        app_id: "repro.app",
        permissions: [{ service: "tinycloud.kv", path: "vault/", skipPrefix: true, actions: ["list"] }],
      }),
      TEST_PROFILE,
      { allowLogicalSpaces: true },
    );
    expect(withSkip).toEqual([
      { service: "tinycloud.kv", space: APP_SPACE_URI, path: "vault/", actions: ["tinycloud.kv/list"] },
    ]);
  });

  test("unconditionally refuses leading vault/ on tinycloud.vault even with skipPrefix: true or prefix: \"\"", async () => {
    for (const variant of [
      { path: "vault/profiles/current", skipPrefix: true },
      { path: "/vault/profiles/current", prefix: "" },
      { path: "vault/secrets/API_KEY", skipPrefix: true, space: "secrets" },
      { path: "vault/secrets/", prefix: "", space: "secrets" },
    ]) {
      const appErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            app_id: "repro.app",
            ...(variant.prefix !== undefined ? { prefix: variant.prefix } : {}),
            ...(variant.space !== undefined ? { space: variant.space } : {}),
            permissions: [{
              service: "tinycloud.vault",
              path: variant.path,
              ...(variant.skipPrefix ? { skipPrefix: true } : {}),
              actions: ["read"],
            }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(appErr.code).toBe("INVALID_MANIFEST");
      expect(appErr.message).toContain("already starts with \"vault/\"");
      expect(appErr.message).toContain("tinycloud.vault");
      expect(appErr.message).not.toContain('set "skipPrefix": true on the entry if you need');

      const idErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            id: "sdk.repro.app",
            app_id: "sdk.repro.app",
            name: "Repro SDK App",
            defaults: false,
            ...(variant.prefix !== undefined ? { prefix: variant.prefix } : {}),
            ...(variant.space !== undefined ? { space: variant.space } : {}),
            permissions: [{
              service: "tinycloud.vault",
              path: variant.path,
              ...(variant.skipPrefix ? { skipPrefix: true } : {}),
              actions: ["read"],
            }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(idErr.code).toBe("INVALID_MANIFEST");
      expect(idErr.message).toContain("already starts with \"vault/\"");
      expect(idErr.message).not.toContain('set "skipPrefix": true on the entry if you need');

      const previewErr = catchCliErrorSync(() =>
        resolveAppPermissionForPreview(
          {
            service: "tinycloud.vault",
            path: variant.path,
            ...(variant.skipPrefix ? { skipPrefix: true } : {}),
            actions: ["read"],
          },
          "repro.app",
          variant.prefix,
          variant.space ?? "applications",
        ),
      );
      expect(previewErr.code).toBe("INVALID_MANIFEST");
      expect(previewErr.message).toContain("already starts with \"vault/\"");
    }
  });

  test("expands tinycloud.vault consistently in app_id manifests and manifest resolve preview (without skipPrefix), and aligns space guards", async () => {
    const expandedApp = await loadManifestPermissions(
      b64Manifest({
        app_id: "com.listen.app",
        permissions: [{ service: "tinycloud.vault", path: "profiles/current", actions: ["read", "write"] }],
      }),
      TEST_PROFILE,
      { allowLogicalSpaces: true },
    );
    expect(expandedApp).toEqual([
      {
        service: "tinycloud.kv",
        space: APP_SPACE_URI,
        path: "vault/com.listen.app/profiles/current",
        actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
      },
    ]);

    const preview = resolveAppPermissionForPreview(
      { service: "tinycloud.vault", path: "profiles/current", actions: ["read", "write"] },
      "com.listen.app",
      undefined,
      "applications",
    );
    expect(preview).toEqual([
      {
        service: "tinycloud.kv",
        path: "vault/com.listen.app/profiles/current",
        actions: ["tinycloud.kv/get", "tinycloud.kv/put"],
      },
    ]);

    // Normalized service + expanded actions in resolveAppPermissionForPreview for standard services too.
    expect(
      resolveAppPermissionForPreview(
        { service: "kv", path: "notes/", actions: ["get"] },
        "com.listen.app",
        undefined,
        "applications",
      ),
    ).toEqual([
      {
        service: "tinycloud.kv",
        path: "com.listen.app/notes/",
        actions: ["tinycloud.kv/get"],
      },
    ]);

    // appManifestEntry ignores entry.space for non-encryption entries; the guard must inspect manifestSpace too.
    const prefixedSecretWithEntrySpaceOverride = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          space: "secrets",
          permissions: [{ service: "tinycloud.vault", space: "applications", path: "secrets/API_KEY", actions: ["read"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(prefixedSecretWithEntrySpaceOverride.code).toBe("INVALID_MANIFEST");
    expect(prefixedSecretWithEntrySpaceOverride.message).toContain('"API_KEY"');

    const unprefixedSecretVault = await loadManifestPermissions(
      b64Manifest({
        app_id: "repro.app",
        space: "secrets",
        permissions: [{ service: "tinycloud.vault", path: "secrets/API_KEY", skipPrefix: true, actions: ["read"] }],
      }),
      TEST_PROFILE,
      { allowLogicalSpaces: true },
    );
    expect(unprefixedSecretVault).toEqual([
      {
        service: "tinycloud.kv",
        space: SECRETS_SPACE_URI,
        path: "vault/secrets/API_KEY",
        actions: ["tinycloud.kv/get"],
      },
    ]);
  });
});
