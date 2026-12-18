import { describe, expect, mock, test } from "bun:test";
import { DataVaultService } from "./DataVaultService";
import { authorizationVerdictOf } from "../errors";

const spaceId = "tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:default";
const networkId = "urn:tinycloud:encryption:did:key:z6MkPrincipal:default";

function makeVaultWithListError(serviceError: Record<string, unknown>) {
  const kv = {
    put: mock(async () => ({ ok: true as const, data: undefined })),
    get: mock(async () => ({ ok: false as const, error: { code: "NOT_FOUND", service: "kv", message: "missing" } })),
    delete: mock(async () => ({ ok: true as const, data: undefined })),
    list: mock(async () => ({ ok: false as const, error: serviceError })),
  };
  const encryption = {
    initialize: mock(() => {}),
    onSessionChange: mock(() => {}),
    onSignOut: mock(() => {}),
    discoverNetwork: mock(async () => ({ ok: false as const, error: { code: "NOT_FOUND", message: "none" } })),
  };
  const vault = new DataVaultService({
    spaceId,
    encryption: { networkId, service: encryption as any },
    tc: { kv },
  } as any);
  vault.initialize({
    hosts: ["https://tinycloud.test"],
    fetch: fetch as any,
    invoke: (() => ({ Authorization: "Bearer test" })) as any,
    emit: mock(() => {}),
    isAuthenticated: true,
    session: {
      delegationHeader: { Authorization: "Bearer test" },
      delegationCid: "bafy",
      spaceId,
      verificationMethod: "did:key:z6MkSession",
      jwk: {},
    },
  } as any);
  return vault;
}

describe("DataVaultService.list auth error propagation (TC-4765)", () => {
  test("preserves unauthenticated 401 AUTH_UNAUTHORIZED with meta and cause instead of STORAGE_ERROR", async () => {
    const meta = { status: 401, authorization: { reason: "token_missing" } };
    const vault = makeVaultWithListError({
      code: "AUTH_UNAUTHORIZED",
      service: "kv",
      message: "Authentication required",
      meta,
      status: 401,
      statusCode: 401,
    });

    const res = await vault.list({ prefix: "secrets/" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const detail = res.error as { code: string; meta?: unknown; cause?: unknown };
    expect(detail.code).toBe("AUTH_UNAUTHORIZED");
    expect(detail.meta).toEqual(meta);
    expect(authorizationVerdictOf(res.error)).toBe("unauthenticated");
    expect(detail.cause).toBeDefined();
  });

  test("preserves denied 403 PERMISSION_DENIED with meta and cause instead of STORAGE_ERROR", async () => {
    const meta = { status: 403, missingCapability: "tinycloud.kv/list" };
    const vault = makeVaultWithListError({
      code: "AUTH_UNAUTHORIZED",
      service: "kv",
      message: "Insufficient capability",
      meta,
      status: 403,
      statusCode: 403,
    });

    const res = await vault.list({ prefix: "secrets/" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const detail = res.error as { code: string; meta?: unknown; cause?: unknown };
    expect(detail.code).toBe("PERMISSION_DENIED");
    expect(detail.meta).toEqual(meta);
    expect(authorizationVerdictOf(res.error)).toBe("forbidden");
    expect(detail.cause).toBeDefined();
  });
});
