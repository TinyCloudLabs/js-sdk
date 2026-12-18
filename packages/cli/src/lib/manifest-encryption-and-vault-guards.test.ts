import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PROFILES_DIR } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import {
  loadManifestPermissions,
  parseCapSpec,
  resolveAppPermissionForPreview,
} from "./permissions.js";

const OWNER_DID = "did:pkh:eip155:1:0x1111111111111111111111111111111111111111";
const APP_SPACE_URI = "tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:applications";
const SECRETS_SPACE_URI = "tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:secrets";
const DEFAULT_NET = `urn:tinycloud:encryption:${OWNER_DID}:default`;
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

  test("rejects unsupported raw encryption actions and empty action lists across app_id, id, --cap, and manifest resolve", async () => {
    const netErr = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          permissions: [{ service: "tinycloud.encryption", path: DEFAULT_NET, actions: ["network.create"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(netErr.code).toBe("INVALID_MANIFEST");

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

    const shareErr = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          permissions: [{ service: "tinycloud.encryption", path: `${DEFAULT_NET}/share/`, actions: ["tinycloud.encryption/encrypt"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(shareErr.code).toBe("INVALID_MANIFEST");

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

    for (const idActions of [["tinycloud.encryption/encrypt"], ["network.create"]]) {
      const idErr = await catchCliError(() =>
        loadManifestPermissions(
          b64Manifest({
            id: "sdk.repro.app",
            name: "Repro SDK App",
            permissions: [{ service: "tinycloud.encryption", path: DEFAULT_NET, actions: idActions }],
          }),
          TEST_PROFILE,
          { allowLogicalSpaces: true },
        ),
      );
      expect(idErr.code).toBe("INVALID_MANIFEST");
    }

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
              name: "Repro SDK App",
              ...(space === undefined ? {} : { space }),
              permissions: [{ service: "tinycloud.kv", path, actions: ["list"] }],
            }),
            TEST_PROFILE,
            { allowLogicalSpaces: true },
          ),
        );
        expect(idErr.code).toBe("INVALID_MANIFEST");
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

  test("expands tinycloud.vault consistently in app_id manifests and manifest resolve preview, and guards secrets/ and leading vault/", async () => {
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
        skipPrefix: true,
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

    const prefixedSecretVault = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          space: "secrets",
          permissions: [{ service: "tinycloud.vault", path: "secrets/API_KEY", actions: ["read"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(prefixedSecretVault.code).toBe("INVALID_MANIFEST");
    expect(prefixedSecretVault.message).toContain('"API_KEY"');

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
        skipPrefix: true,
      },
    ]);

    const doubleVault = await catchCliError(() =>
      loadManifestPermissions(
        b64Manifest({
          app_id: "repro.app",
          permissions: [{ service: "tinycloud.vault", path: "vault/profiles/current", actions: ["read"] }],
        }),
        TEST_PROFILE,
        { allowLogicalSpaces: true },
      ),
    );
    expect(doubleVault.code).toBe("INVALID_MANIFEST");
    expect(doubleVault.message).toContain("tinycloud.vault");
  });
});
