import { describe, expect, mock, test } from "bun:test";

import { TinyCloudNode } from "./TinyCloudNode";

const TARGET_SPACE =
  "tinycloud:pkh:eip155:1:0x0000000000000000000000000000000000000001:target-secrets";

function makeNode(read: unknown) {
  const node = Object.create(TinyCloudNode.prototype) as TinyCloudNode;
  const getBaseVault = mock((_space: string) => ({
    readNetworkEncrypted: mock(async () => read),
  }));
  Object.assign(node, {
    _spaceService: {},
    getBaseVault,
  });
  return { node, getBaseVault };
}

describe("TinyCloudNode.readSecret", () => {
  test("returns value and uses the explicit target space and canonical vault key", async () => {
    const { node, getBaseVault } = makeNode({
      status: "ok",
      entry: {
        value: {
          value: "secret value",
          createdAt: "2026-07-15T00:00:00.000Z",
          updatedAt: "2026-07-15T00:00:00.000Z",
        },
      },
    });

    await expect(node.readSecret({
      space: TARGET_SPACE,
      name: "API_KEY",
      scope: "Production App",
    })).resolves.toEqual({ status: "ok", value: "secret value" });

    expect(getBaseVault).toHaveBeenCalledWith(TARGET_SPACE);
    // The secret's own key, AAD-bound; with no network decrypt authority held,
    // only a copy sealed to that key opens (TC-3801).
    expect(getBaseVault.mock.results[0]?.value.readNetworkEncrypted)
      .toHaveBeenCalledWith("secrets/scoped/production-app/API_KEY", {
        expectAad: true,
        keyPath: "secrets/scoped/production-app/api_key",
        namedKeyOnly: true,
      });
  });

  test.each([
    ["not_found", { status: "not_found" }],
    ["node_unreachable", { status: "node_unreachable", message: "transport canary" }],
    ["read_failed", { status: "read_failed", message: "read canary" }],
    ["corrupt_envelope", { status: "corrupt_envelope" }],
    ["decrypt_failed", { status: "decrypt_failed", message: "decrypt canary" }],
  ] as const)("preserves the safe %s classification", async (status, read) => {
    const { node } = makeNode(read);

    const result = await node.readSecret({ space: TARGET_SPACE, name: "API_KEY" });

    expect(result).toEqual({ status });
    expect(JSON.stringify(result)).not.toContain("canary");
  });

  test("classifies a decrypted non-secret payload without exposing it", async () => {
    const { node } = makeNode({
      status: "ok",
      entry: { value: { value: "plaintext canary" } },
    });

    const result = await node.readSecret({ space: TARGET_SPACE, name: "API_KEY" });

    expect(result).toEqual({ status: "invalid_payload" });
    expect(JSON.stringify(result)).not.toContain("plaintext canary");
  });

  test("preserves only a validated structured permission hint", async () => {
    const hint = {
      service: "tinycloud.kv" as const,
      space: TARGET_SPACE,
      path: "vault/secrets/API_KEY",
      actions: ["tinycloud.kv/get"],
    };
    const { node } = makeNode({ status: "permission_required", hint });

    await expect(node.readSecret({ space: TARGET_SPACE, name: "API_KEY" })).resolves.toEqual({
      status: "permission_required",
      hint,
    });
    expect(JSON.stringify(await node.readSecret({ space: TARGET_SPACE, name: "API_KEY" })))
      .not.toContain("node error");
  });

  test("does not expose malformed permission hints as authority", async () => {
    const { node } = makeNode({
      status: "permission_required",
      hint: {
        service: "tinycloud.kv",
        space: TARGET_SPACE,
        path: "vault/secrets/*",
        actions: ["tinycloud.kv/*"],
        caveats: [{ tenant: "raw-node-error" }],
      },
    });

    await expect(node.readSecret({ space: TARGET_SPACE, name: "API_KEY" })).resolves.toEqual({
      status: "read_failed",
    });
  });
});

describe("TinyCloudNode.readSecretWithBinding", () => {
  const entry = { value: { value: "secret value", createdAt: "t", updatedAt: "t" } };

  test("an authenticated secret is ok with its binding; readSecret is unchanged", async () => {
    const { node } = makeNode({ status: "ok", entry, binding: { binding: "authenticated" } });

    await expect(node.readSecretWithBinding({ space: TARGET_SPACE, name: "API_KEY" })).resolves.toEqual({
      status: "ok",
      value: "secret value",
      binding: "authenticated",
    });
    await expect(node.readSecret({ space: TARGET_SPACE, name: "API_KEY" })).resolves.toEqual({
      status: "ok",
      value: "secret value",
    });
  });

  test("a legacy secret keeps its value and says why it is unverified", async () => {
    const { node } = makeNode({
      status: "ok",
      entry,
      binding: { binding: "legacy_unverified", reason: "aad_unbound", keyBound: true },
    });

    await expect(node.readSecretWithBinding({ space: TARGET_SPACE, name: "API_KEY" })).resolves.toEqual({
      status: "legacy_unverified",
      value: "secret value",
      reason: "aad_unbound",
      keyBound: true,
    });
  });

  test.each([
    ["not_found", { status: "not_found" }],
    ["decrypt_failed", { status: "decrypt_failed", message: "decrypt canary" }],
    ["legacy_envelope", { status: "legacy_envelope" }],
    ["invalid_payload", { status: "ok", entry: { value: { value: "plaintext canary" } }, binding: { binding: "authenticated" } }],
  ] as const)("a failed or invalid read stays %s, never legacy_unverified", async (status, read) => {
    const { node } = makeNode(read);

    const result = await node.readSecretWithBinding({ space: TARGET_SPACE, name: "API_KEY" });

    expect(result).toEqual({ status });
    expect(JSON.stringify(result)).not.toContain("canary");
  });
});
