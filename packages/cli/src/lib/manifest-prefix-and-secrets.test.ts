import { describe, expect, mock, test } from "bun:test";
import { resolveManifest } from "../../../sdk-core/src/manifest.js";

const OWNER_DID = "did:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412";
const activeProfile: Record<string, unknown> = {
  name: "agent",
  host: "https://node.tinycloud.test",
  chainId: 1,
  spaceName: "default",
  did: "did:key:z6MkSession",
  ownerDid: OWNER_DID,
  createdAt: "2026-06-01T00:00:00.000Z",
};

mock.module("../config/profiles.js", () => ({
  ProfileManager: { getProfile: async () => activeProfile, getSession: async () => null },
}));

const {
  appManifestPath,
  loadManifestPermissions,
} = await import("./permissions.js");
const { broadSecretDecryptNoticeFromManifest } = await import("./manifest-secret-hints.js");

function manifestSource(manifest: Record<string, unknown>): string {
  return `base64:${Buffer.from(JSON.stringify(manifest)).toString("base64")}`;
}

describe("manifest.prefix parity with sdk-core resolveManifest (TC-1389, TC-2806)", () => {
  test("prefix: \"\" leaves single- and multi-segment paths unprefixed", async () => {
    const permissions = await loadManifestPermissions(
      manifestSource({
        app_id: "xyz.tinycloud.qa.tc1384",
        name: "QA",
        space: "applications",
        prefix: "",
        permissions: [
          { service: "tinycloud.kv", path: "xyz.tinycloud.qa.tc1384/state/item.json", actions: ["get"] },
          { service: "tinycloud.delegation", path: "", actions: ["create", "list"] },
        ],
      }),
      "agent",
      { allowLogicalSpaces: true },
    );

    expect(permissions.map((entry) => [entry.service, entry.path])).toEqual([
      ["tinycloud.kv", "xyz.tinycloud.qa.tc1384/state/item.json"],
      ["tinycloud.delegation", ""],
    ]);
  });

  test("prefix: \"x\" prefixes paths with x/ and still honors skipPrefix: true", async () => {
    const manifest = {
      app_id: "xyz.tinycloud.agent",
      name: "Agent",
      space: "applications",
      prefix: "custom",
      defaults: false as const,
      permissions: [
        { service: "tinycloud.kv", path: "nested/dir/key", actions: ["get"] },
        { service: "tinycloud.kv", path: "shared/root", skipPrefix: true, actions: ["list"] },
      ],
    };

    const cliResolved = await loadManifestPermissions(manifestSource(manifest), "agent", { allowLogicalSpaces: true });
    const sdkResolved = resolveManifest(manifest, { includeImplicitCapabilitiesRead: false });

    expect(cliResolved.map((entry) => entry.path)).toEqual(["custom/nested/dir/key", "shared/root"]);
    expect(cliResolved.map((entry) => entry.path)).toEqual(sdkResolved.resources.map((entry) => entry.path));
    expect(appManifestPath(manifest.permissions[0]!, manifest.app_id, manifest.prefix, manifest.space)).toBe("custom/nested/dir/key");
    expect(appManifestPath(manifest.permissions[1]!, manifest.app_id, manifest.prefix, manifest.space)).toBe("shared/root");
  });

  test("omitted prefix keeps <app_id>/ prefixing and refuses non-string prefix", async () => {
    const permissions = await loadManifestPermissions(
      manifestSource({
        app_id: "xyz.tinycloud.agent",
        space: "applications",
        permissions: [{ service: "tinycloud.kv", path: "a/b/c", actions: ["get"] }],
      }),
      "agent",
      { allowLogicalSpaces: true },
    );
    expect(permissions[0]!.path).toBe("xyz.tinycloud.agent/a/b/c");

    await expect(loadManifestPermissions(
      manifestSource({
        app_id: "xyz.tinycloud.agent",
        prefix: 123,
        permissions: [{ service: "tinycloud.kv", path: "a/b", actions: ["get"] }],
      }),
      "agent",
      { allowLogicalSpaces: true },
    )).rejects.toMatchObject({ code: "INVALID_MANIFEST" });
  });
});

describe("vault/secrets paths in secrets space are never silently app-prefixed (TC-4707)", () => {
  test("refuses explicit vault/secrets/scoped/<scope>/<NAME> without skipPrefix before approval", async () => {
    const manifest = {
      app_id: "my.agent",
      space: "secrets",
      permissions: [
        { service: "tinycloud.kv", path: "vault/secrets/scoped/team/API_KEY", actions: ["get"] },
      ],
    };

    let caught: unknown;
    try {
      await loadManifestPermissions(manifestSource(manifest), "agent", { allowLogicalSpaces: true });
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: "INVALID_MANIFEST" });
    const message = (caught as Error).message;
    expect(message).toContain('"my.agent/"');
    expect(message).toContain('{"secrets":{"API_KEY":{"scope":"team","actions":["get"]}}}');
    expect(message).toContain("auth request --grant --manifest <manifest.json> --secrets-only");
    expect(message).toContain('"skipPrefix": true');
  });

  test("refuses explicit vault/secrets/<NAME> in an id manifest without skipPrefix", async () => {
    await expect(loadManifestPermissions(
      manifestSource({
        id: "my.agent",
        app_id: "my.agent",
        name: "My Agent",
        space: "secrets",
        permissions: [
          { service: "tinycloud.kv", path: "vault/secrets/OPENAI_API_KEY", actions: ["get"] },
        ],
      }),
      "agent",
      { allowLogicalSpaces: true },
    )).rejects.toMatchObject({
      code: "INVALID_MANIFEST",
      message: expect.stringContaining('{"secrets":{"OPENAI_API_KEY":{"actions":["get"]}}}'),
    });
  });

  test("allows explicit vault/secrets/... when prefix is empty or skipPrefix is true", async () => {
    const withEmptyPrefix = await loadManifestPermissions(
      manifestSource({
        app_id: "my.agent",
        space: "secrets",
        prefix: "",
        permissions: [
          { service: "tinycloud.kv", path: "vault/secrets/scoped/team/API_KEY", actions: ["get"] },
        ],
      }),
      "agent",
      { allowLogicalSpaces: true },
    );
    expect(withEmptyPrefix[0]!.path).toBe("vault/secrets/scoped/team/API_KEY");

    const withSkipPrefix = await loadManifestPermissions(
      manifestSource({
        app_id: "my.agent",
        space: "secrets",
        permissions: [
          { service: "tinycloud.kv", path: "vault/secrets/scoped/team/API_KEY", skipPrefix: true, actions: ["get"] },
        ],
      }),
      "agent",
      { allowLogicalSpaces: true },
    );
    expect(withSkipPrefix[0]!.path).toBe("vault/secrets/scoped/team/API_KEY");
  });

  test("id and app_id manifests both skip non-secret entries under secrets: \"only\" and refuse them otherwise", async () => {
    const shared = {
      app_id: "my.agent",
      name: "My Agent",
      space: "secrets",
      permissions: [
        { service: "tinycloud.kv", path: "vault/secrets/OTHER_KEY", actions: ["get"] },
      ],
      secrets: {
        API_KEY: { scope: "team", actions: ["get"] },
      },
    };
    const appOnly = await loadManifestPermissions(manifestSource(shared), "agent", {
      allowLogicalSpaces: true,
      secrets: "only",
    });
    const idOnly = await loadManifestPermissions(manifestSource({ id: "my.agent", ...shared }), "agent", {
      allowLogicalSpaces: true,
      secrets: "only",
    });

    expect(appOnly.some((entry) => entry.path === "vault/secrets/scoped/team/API_KEY")).toBe(true);
    expect(idOnly.some((entry) => entry.path === "vault/secrets/scoped/team/API_KEY")).toBe(true);
    expect(appOnly.some((entry) => entry.path.includes("OTHER_KEY"))).toBe(false);
    expect(idOnly.some((entry) => entry.path.includes("OTHER_KEY"))).toBe(false);

    for (const mode of ["include", "exclude"] as const) {
      await expect(loadManifestPermissions(manifestSource(shared), "agent", {
        allowLogicalSpaces: true,
        secrets: mode,
      })).rejects.toMatchObject({ code: "INVALID_MANIFEST" });
      await expect(loadManifestPermissions(manifestSource({ id: "my.agent", ...shared }), "agent", {
        allowLogicalSpaces: true,
        secrets: mode,
      })).rejects.toMatchObject({ code: "INVALID_MANIFEST" });
    }
  });
});

describe("broad default-network decrypt next to a named-secret read notice (TC-4707)", () => {
  test("points to the secrets shorthand when explicit :default decrypt sits beside a named secret read", () => {
    const notice = broadSecretDecryptNoticeFromManifest({
      app_id: "my.agent",
      space: "secrets",
      permissions: [
        { service: "tinycloud.kv", path: "vault/secrets/scoped/team/API_KEY", skipPrefix: true, actions: ["get"] },
        { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${OWNER_DID}:default`, actions: ["decrypt"] },
      ],
    });
    expect(notice).toBeDefined();
    expect(notice).toContain('{"secrets":{"API_KEY":{"scope":"team","actions":["get"]}}}');
    expect(notice).toContain("auth request --grant --manifest <manifest.json> --secrets-only");
    expect(notice).toContain("secret's own key");
    expect(notice).toContain("`:default`");
    expect(notice).not.toContain("own key instead");
  });

  test("detects expanded vault/wildcard read actions and still warns when per-secret decrypt sits beside broad :default decrypt", () => {
    for (const [service, path, actions] of [
      ["tinycloud.vault", "vault/secrets/API_KEY", ["tinycloud.vault/get"]],
      ["tinycloud.vault", "secrets/scoped/team/API_KEY", ["head"]],
      ["tinycloud.kv", "vault/secrets/API_KEY", ["*"]],
      ["tinycloud.kv", "vault/secrets/API_KEY", ["tinycloud.kv/*"]],
    ] as const) {
      const notice = broadSecretDecryptNoticeFromManifest({
        app_id: "my.agent",
        space: "secrets",
        permissions: [
          { service, path, skipPrefix: true, actions: [...actions] },
          { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${OWNER_DID}:default`, actions: ["decrypt"] },
        ],
      });
      expect(notice).toBeDefined();
      expect(notice).toContain("API_KEY");
    }

    // Broad :default decrypt alongside an exact per-secret decrypt still warns.
    const mixedNotice = broadSecretDecryptNoticeFromManifest({
      app_id: "my.agent",
      space: "secrets",
      permissions: [
        { service: "tinycloud.kv", path: "vault/secrets/scoped/team/API_KEY", skipPrefix: true, actions: ["get"] },
        { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${OWNER_DID}:default`, actions: ["decrypt"] },
        { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${OWNER_DID}:default/secrets/scoped/team/api_key`, actions: ["decrypt"] },
      ],
    });
    expect(mixedNotice).toBeDefined();
    expect(mixedNotice).toContain('{"secrets":{"API_KEY":{"scope":"team","actions":["get"]}}}');
  });

  test("stays silent when using the secrets shorthand or an exact per-secret key decrypt", () => {
    expect(broadSecretDecryptNoticeFromManifest({
      app_id: "my.agent",
      secrets: { API_KEY: { scope: "team", actions: ["get"] } },
    })).toBeUndefined();

    expect(broadSecretDecryptNoticeFromManifest({
      app_id: "my.agent",
      space: "secrets",
      permissions: [
        { service: "tinycloud.kv", path: "vault/secrets/scoped/team/API_KEY", skipPrefix: true, actions: ["get"] },
        { service: "tinycloud.encryption", path: `urn:tinycloud:encryption:${OWNER_DID}:default/secrets/scoped/team/api_key`, actions: ["decrypt"] },
      ],
    })).toBeUndefined();
  });
});
