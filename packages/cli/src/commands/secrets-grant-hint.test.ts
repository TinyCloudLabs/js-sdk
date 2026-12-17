import { describe, expect, mock, test } from "bun:test";
import type { TinyCloudNode } from "@tinycloud/node-sdk";
import { isCapabilitySubset } from "../../../sdk-core/src/capabilities.js";

const OWNER_DID = "did:pkh:eip155:1:0xd559CCd9EB87c530A9a349262669386dE93cf412";
const NETWORK_ID = `urn:tinycloud:encryption:${OWNER_DID}:default`;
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

const { scopedSecretGrantHint, secretPermissionEntries } = await import("./secrets.js");
const { loadManifestPermissions, parseCapSpec, resolvePermissionSpaces } = await import("../lib/permissions.js");

const nodeOn = (networkId = NETWORK_ID) => ({
  getEncryptionNetworkIdForSpace: () => networkId,
  getDefaultEncryptionNetworkId: () => networkId,
}) as unknown as TinyCloudNode;

function extractCapSpecs(hint: string): string[] {
  return [...hint.matchAll(/--cap\s+(\S+)/g)].map((match) => match[1]!);
}

function extractManifestSnippet(hint: string): Record<string, unknown> {
  const match = hint.match(/\((\{.*\})\)/);
  if (!match) throw new Error(`No manifest snippet found in hint: ${hint}`);
  return JSON.parse(match[1]!) as Record<string, unknown>;
}

describe("scopedSecretGrantHint (TC-4707)", () => {
  test("get and del emit standalone valid manifest secrets shorthand whose --secrets-only grant satisfies secretPermissionEntries", async () => {
    for (const [action, name, scope] of [
      ["get", "API_KEY", "team"],
      ["get", "OPENAI_API_KEY", undefined],
      ["del", "API_KEY", "team"],
    ] as const) {
      const hint = scopedSecretGrantHint("agent", { name, ...(scope ? { scope } : {}), action });
      expect(hint).toContain("--profile agent auth request --grant --manifest <manifest.json> --secrets-only");
      expect(hint).not.toContain("auth login");

      const snippet = extractManifestSnippet(hint);
      expect(snippet.app_id).toBe("<your-app-id>");
      const granted = await loadManifestPermissions(
        `base64:${Buffer.from(JSON.stringify(snippet)).toString("base64")}`,
        "agent",
        { allowLogicalSpaces: true, secrets: "only" },
      );
      const required = await resolvePermissionSpaces(
        secretPermissionEntries({ action, name, options: scope ? { scope } : {}, node: nodeOn() }),
        "agent",
        { allowLogicalSpaces: true },
      );
      expect(isCapabilitySubset(required, granted)).toEqual({ subset: true, missing: [] });
    }
  });

  test("list emits a directory-prefix --cap grant (global and scoped) that actually satisfies secrets list", async () => {
    for (const [scope, expectedPrefix] of [
      [undefined, "vault/secrets/"],
      ["team", "vault/secrets/scoped/team/"],
    ] as const) {
      const hint = scopedSecretGrantHint("agent", { action: "list", ...(scope ? { scope } : {}) });
      expect(hint).toContain(`--profile agent auth request --grant --cap tinycloud.kv:secrets:${expectedPrefix}:list`);
      expect(hint).not.toContain("<NAME>");
      expect(hint).not.toContain("auth login");

      const caps = extractCapSpecs(hint);
      expect(caps).toEqual([`tinycloud.kv:secrets:${expectedPrefix}:list`]);
      const granted = await Promise.all(
        caps.map((spec) => parseCapSpec(spec, "agent", { allowLogicalSpaces: true })),
      );
      const required = await resolvePermissionSpaces(
        secretPermissionEntries({ action: "list", options: scope ? { scope } : {}, node: nodeOn() }),
        "agent",
        { allowLogicalSpaces: true },
      );
      expect(isCapabilitySubset(required, granted)).toEqual({ subset: true, missing: [] });
    }
  });

  test("put emits kv/put,get and per-secret key.create,decrypt --cap grants that actually satisfy secrets put", async () => {
    for (const [name, scope, expectedKv, expectedKeyPath] of [
      ["OPENAI_API_KEY", undefined, "vault/secrets/OPENAI_API_KEY", "secrets/openai_api_key"],
      ["API_KEY", "team", "vault/secrets/scoped/team/API_KEY", "secrets/scoped/team/api_key"],
    ] as const) {
      const hint = scopedSecretGrantHint("agent", {
        action: "put",
        name,
        ...(scope ? { scope } : {}),
        ownerDid: OWNER_DID.toLowerCase(),
      });
      expect(hint).not.toContain("auth login");
      expect(hint).not.toContain("--secrets-only");

      const caps = extractCapSpecs(hint);
      expect(caps).toEqual([
        `tinycloud.kv:secrets:${expectedKv}:put,get`,
        `tinycloud.encryption:encryption:${NETWORK_ID}/${expectedKeyPath}:key.create,decrypt`,
      ]);
      const granted = await Promise.all(
        caps.map((spec) => parseCapSpec(spec, "agent", { allowLogicalSpaces: true })),
      );
      const required = await resolvePermissionSpaces(
        secretPermissionEntries({ action: "put", name, options: scope ? { scope } : {}, node: nodeOn() }),
        "agent",
        { allowLogicalSpaces: true },
      );
      expect(isCapabilitySubset(required, granted)).toEqual({ subset: true, missing: [] });
    }

    // Non-default network omits the per-secret encryption key cap, matching secretPermissionEntries.
    const workNetwork = `urn:tinycloud:encryption:${OWNER_DID}:work`;
    const workHint = scopedSecretGrantHint("agent", {
      action: "put",
      name: "API_KEY",
      networkId: workNetwork,
    });
    const workCaps = extractCapSpecs(workHint);
    expect(workCaps).toEqual(["tinycloud.kv:secrets:vault/secrets/API_KEY:put,get"]);
    const workGranted = await Promise.all(
      workCaps.map((spec) => parseCapSpec(spec, "agent", { allowLogicalSpaces: true })),
    );
    const workRequired = await resolvePermissionSpaces(
      secretPermissionEntries({ action: "put", name: "API_KEY", node: nodeOn(workNetwork) }),
      "agent",
      { allowLogicalSpaces: true },
    );
    expect(isCapabilitySubset(workRequired, workGranted)).toEqual({ subset: true, missing: [] });

    // Without ownerDid/networkId, emits the <OWNER_DID> placeholder for the per-secret key.
    const placeholderHint = scopedSecretGrantHint("agent", { action: "put", name: "API_KEY", scope: "team" });
    expect(extractCapSpecs(placeholderHint)).toEqual([
      "tinycloud.kv:secrets:vault/secrets/scoped/team/API_KEY:put,get",
      "tinycloud.encryption:encryption:urn:tinycloud:encryption:<OWNER_DID>:default/secrets/scoped/team/api_key:key.create,decrypt",
    ]);
  });
});
