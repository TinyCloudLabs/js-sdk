import { describe, expect, mock, test } from "bun:test";
import { DataVaultService } from "./DataVaultService";
import { authorizationVerdictOf, validatedCapabilityOf } from "../errors";

const spaceId = "tinycloud:pkh:eip155:1:0xabc:default";

function base64Encode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64Decode(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

const networkId = "urn:tinycloud:encryption:did:key:z6MkPrincipal:default";

function createNetworkVault() {
  const store = new Map<string, string>();
  const kv = {
    put: mock(async (key: string, value: string) => {
      store.set(key, value);
      return { ok: true as const, data: undefined };
    }),
    get: mock(async (key: string) => {
      const value = store.get(key);
      if (value === undefined) {
        return {
          ok: false as const,
          error: { code: "NOT_FOUND", service: "kv", message: "missing" },
        };
      }
      return { ok: true as const, data: { data: value } };
    }),
    delete: mock(async (key: string) => {
      const existed = store.delete(key);
      return existed
        ? { ok: true as const, data: undefined }
        : {
            ok: false as const,
            error: { code: "NOT_FOUND", service: "kv", message: "missing" },
          };
    }),
    list: mock(async (options?: { prefix?: string; removePrefix?: boolean }) => {
      const prefix = options?.prefix ?? "";
      const keys = [...store.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) =>
          options?.removePrefix ? key.slice(prefix.length) : key,
        );
      return { ok: true as const, data: { keys } };
    }),
  };
  const encryption = {
    initialize: mock(() => {}),
    onSessionChange: mock(() => {}),
    onSignOut: mock(() => {}),
    discoverNetwork: mock(async () => ({
      ok: true as const,
      data: {
        networkId,
        ownerDid: "did:key:z6MkPrincipal",
        name: "default",
        members: [],
        threshold: { n: 1, t: 1 },
        state: "active",
        publicEncryptionKey: "AQID",
        alg: "x25519-aes256gcm/v1",
        keyVersion: 1,
        keyBackend: "local-one-of-one",
        createdAt: "2026-06-02T00:00:00.000Z",
        updatedAt: "2026-06-02T00:00:00.000Z",
      },
    })),
    encryptToNetwork: mock(async (
      targetNetworkId: string,
      plaintext: Uint8Array,
      options?: { metadata?: Record<string, string>; aad?: Uint8Array },
    ) => ({
      ok: true as const,
      data: {
        v: 1,
        networkId: targetNetworkId,
        alg: "x25519-aes256gcm/v1",
        keyVersion: 1,
        encryptedSymmetricKey: "AQID",
        encryptedSymmetricKeyHash: "a".repeat(64),
        ciphertext: base64Encode(plaintext),
        ...(options?.aad ? { aad: base64Encode(options.aad) } : {}),
        ...(options?.metadata ? { metadata: options.metadata } : {}),
      },
    })),
    decryptEnvelope: mock(async (envelope: { ciphertext: string }) => ({
      ok: true as const,
      data: base64Decode(envelope.ciphertext),
    })),
  };

  const vault = new DataVaultService({
    spaceId,
    encryption: {
      networkId,
      service: encryption as any,
    },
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
  return { vault, store, encryption, kv };
}

describe("DataVaultService configuration", () => {
  test("requires an encryption network", () => {
    expect(
      () => new DataVaultService({ spaceId, tc: { kv: {} } } as any),
    ).toThrow(TypeError);
  });
});

describe("DataVaultService network envelopes", () => {
  test("stores inline envelopes under vault/ without writing keys/", async () => {
    const { vault, store, encryption } = createNetworkVault();

    const put = await vault.put("secrets/API_KEY", { value: "secret" });
    expect(put.ok).toBe(true);
    expect(store.has("vault/secrets/API_KEY")).toBe(true);
    expect([...store.keys()].some((key) => key.startsWith("keys/"))).toBe(false);
    expect(encryption.encryptToNetwork).toHaveBeenCalledWith(
      networkId,
      expect.any(Uint8Array),
      expect.objectContaining({
        metadata: expect.objectContaining({
          "x-vault-version": "2",
          "x-vault-cipher": "tinycloud-network-envelope",
          "x-vault-content-type": "application/json",
        }),
      }),
    );

    const get = await vault.get<{ value: string }>("secrets/API_KEY");
    expect(get.ok).toBe(true);
    expect(get.ok && get.data.value.value).toBe("secret");
    expect(encryption.decryptEnvelope).toHaveBeenCalledTimes(1);
  });

  test("keeps the storage-full code and byte counts when the KV write is rejected", async () => {
    const { vault, kv } = createNetworkVault();
    const meta = { status: 402, usedBytes: 155744, limitBytes: 0 };
    kv.put.mockImplementation(async () => ({
      ok: false as const,
      error: {
        code: "STORAGE_QUOTA_EXCEEDED",
        service: "kv",
        message: "TinyCloud storage is full, so this change was not saved.",
        meta,
      },
    }) as any);

    const put = await vault.put("secrets/API_KEY", { value: "secret" });

    expect(put.ok).toBe(false);
    if (put.ok) return;
    expect(put.error).toMatchObject({
      code: "STORAGE_QUOTA_EXCEEDED",
      service: "vault",
      message: "TinyCloud storage is full, so this change was not saved.",
      meta,
    });
  });

  test("reports an entry without a network envelope as an unsupported format", async () => {
    const { vault, store, encryption } = createNetworkVault();
    store.set(
      "vault/old/entry",
      JSON.stringify({ data: "AQID", metadata: { "x-vault-cipher": "aes-256-gcm" } }),
    );

    const get = await vault.get("old/entry");
    expect(get.ok).toBe(false);
    if (get.ok) return;
    expect(get.error.code).toBe("UNSUPPORTED_FORMAT");
    expect(get.error.message).toContain('"old/entry"');
    expect(get.error.message).toContain("unsupported format");

    const head = await vault.head("old/entry");
    expect(head.ok).toBe(false);
    if (head.ok) return;
    expect(head.error.code).toBe("UNSUPPORTED_FORMAT");

    const read = await vault.readNetworkEncrypted("old/entry");
    expect(read).toEqual({ status: "corrupt_envelope" });

    expect(encryption.decryptEnvelope).not.toHaveBeenCalled();
  });

  test("reports a shared entry without a network envelope as an unsupported format", async () => {
    const { vault, store } = createNetworkVault();
    store.set("vault/old/entry", JSON.stringify({ data: "AQID", metadata: {} }));
    const { kv: grantorKV } = createNetworkVault();
    (grantorKV.get as any).mockImplementation(async (key: string) => ({
      ok: true as const,
      data: { data: store.get(key) },
    }));

    const shared = await vault.getShared("did:key:z6MkGrantor", "old/entry", {
      kv: grantorKV as any,
    });
    expect(shared.ok).toBe(false);
    if (shared.ok) return;
    expect(shared.error.code).toBe("UNSUPPORTED_FORMAT");
  });

});

describe("DataVaultService write errors (TC-834)", () => {
  const resource = `${spaceId}/kv/vault/secrets/API_KEY`;

  function rejectPut(
    kv: ReturnType<typeof createNetworkVault>["kv"],
    error: { code: string; message: string; meta?: Record<string, unknown> },
  ) {
    kv.put.mockImplementation(async () => ({
      ok: false as const,
      error: { service: "kv", ...error },
    }) as any);
  }

  test("ifNoneMatch forwards to KV and a 412 becomes ALREADY_EXISTS with the typed KV cause", async () => {
    const { vault, kv } = createNetworkVault();
    rejectPut(kv, {
      code: "KV_PRECONDITION_FAILED",
      message: "KV precondition failed for key",
      meta: { status: 412, statusText: "Precondition Failed" },
    });

    const put = await vault.put("secrets/API_KEY", { value: "secret" }, { ifNoneMatch: "*" });

    expect(kv.put).toHaveBeenCalledWith("vault/secrets/API_KEY", expect.any(String), { ifNoneMatch: "*" });
    expect(put.ok).toBe(false);
    if (put.ok) return;
    expect(put.error.code).toBe("ALREADY_EXISTS");
    expect(put.error).toMatchObject({ service: "vault", key: "secrets/API_KEY", meta: { status: 412 } });
    if (put.error.code !== "ALREADY_EXISTS") return;
    expect(put.error.cause.code).toBe("KV_PRECONDITION_FAILED");
    expect(put.error.cause.service).toBe("kv");
  });

  test("a put without ifNoneMatch sends no precondition", async () => {
    const { vault, kv } = createNetworkVault();
    const put = await vault.put("secrets/API_KEY", { value: "secret" });
    expect(put.ok).toBe(true);
    expect(kv.put.mock.calls[0]).toHaveLength(2);
  });

  test("a capability 401 stays AUTH_UNAUTHORIZED and keeps the grantable capability", async () => {
    const { vault, kv } = createNetworkVault();
    rejectPut(kv, {
      code: "AUTH_UNAUTHORIZED",
      message: "Failed to put: 401 - Unauthorized",
      meta: { status: 401, resource, requiredAction: "tinycloud.kv/put" },
    });

    const put = await vault.put("secrets/API_KEY", { value: "secret" });

    expect(put.ok).toBe(false);
    if (put.ok) return;
    expect(put.error).toMatchObject({ code: "AUTH_UNAUTHORIZED", service: "vault", meta: { status: 401 } });
    if (put.error.code !== "AUTH_UNAUTHORIZED") return;
    expect(put.error.cause.code).toBe("AUTH_UNAUTHORIZED");
    expect(validatedCapabilityOf(put.error)).toEqual({ resource, requiredAction: "tinycloud.kv/put" });
  });

  test("a 403 is PERMISSION_DENIED, never the expiry code, and keeps status and the typed cause", async () => {
    const { vault, kv } = createNetworkVault();
    rejectPut(kv, {
      code: "AUTH_UNAUTHORIZED",
      message: "Failed to put: 403 - Forbidden",
      meta: { status: 403 },
    });

    const put = await vault.put("secrets/API_KEY", { value: "secret" });

    expect(put.ok).toBe(false);
    if (put.ok) return;
    expect(put.error).toMatchObject({ code: "PERMISSION_DENIED", service: "vault", meta: { status: 403 } });
    if (put.error.code !== "PERMISSION_DENIED") return;
    expect(put.error.cause.code).toBe("AUTH_UNAUTHORIZED");
    expect(authorizationVerdictOf(put.error)).toBe("forbidden");
  });

  test("a status-less AUTH_UNAUTHORIZED becomes PERMISSION_DENIED (only a definite 401 means sign in)", async () => {
    const { vault, kv } = createNetworkVault();
    rejectPut(kv, { code: "AUTH_UNAUTHORIZED", message: "Failed to put: Unauthorized" });

    const put = await vault.put("secrets/API_KEY", { value: "secret" });

    expect(put.ok).toBe(false);
    if (put.ok) return;
    expect(put.error.code).toBe("PERMISSION_DENIED");
    expect(put.error).not.toHaveProperty("meta");
    if (put.error.code !== "PERMISSION_DENIED") return;
    expect(put.error.cause.code).toBe("AUTH_UNAUTHORIZED");
  });

  test("a 500 stays STORAGE_ERROR with meta and a chained cause", async () => {
    const { vault, kv } = createNetworkVault();
    rejectPut(kv, {
      code: "KV_WRITE_FAILED",
      message: "Failed to put key: 500 - boom",
      meta: { status: 500, statusText: "Internal Server Error" },
    });

    const put = await vault.put("secrets/API_KEY", { value: "secret" });

    expect(put.ok).toBe(false);
    if (put.ok) return;
    expect(put.error).toMatchObject({ code: "STORAGE_ERROR", meta: { status: 500 } });
    if (put.error.code !== "STORAGE_ERROR") return;
    expect(put.error.cause.cause).toMatchObject({ code: "KV_WRITE_FAILED", service: "kv" });
  });
});
