import { describe, expect, mock, test } from "bun:test";
import { DataVaultService } from "./DataVaultService";
import { authorizationVerdictOf, validatedCapabilityOf } from "../errors";
import { KVService } from "../kv/KVService";
import type { IServiceContext, Result } from "../types";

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

function createNetworkVault(options?: {
  decryptCapabilityProof?: { proofs: string[] };
  namedKeys?: () => Promise<{ encrypt: any; decrypt: any }>;
  fetch?: IServiceContext["fetch"];
}) {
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
          error: { code: "KV_NOT_FOUND", service: "kv", message: "missing", keyAbsent: true },
        };
      }
      return { ok: true as const, data: { data: value } };
    }),
    delete: mock(async (key: string): Promise<Result<void>> => {
      const existed = store.delete(key);
      return existed
        ? { ok: true as const, data: undefined }
        : {
            ok: false as const,
            error: { code: "KV_NOT_FOUND", service: "kv", message: "missing", keyAbsent: true },
          };
    }),
    list: mock(async (listOptions?: { prefix?: string; removePrefix?: boolean; limit?: number; cursor?: string }) => {
      const prefix = listOptions?.prefix ?? "";
      const allKeys = [...store.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) =>
          listOptions?.removePrefix ? key.slice(prefix.length) : key,
        );
      const start = listOptions?.cursor ? Number(listOptions.cursor) : 0;
      const end = listOptions?.limit !== undefined ? start + listOptions.limit : allKeys.length;
      const keys = allKeys.slice(start, end);
      const truncated = end < allKeys.length;
      return {
        ok: true as const,
        data: {
          keys,
          truncated,
          ...(truncated ? { nextCursor: String(end) } : {}),
        },
      };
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
      encOptions?: { metadata?: Record<string, string>; aad?: Uint8Array },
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
        ...(encOptions?.aad ? { aad: base64Encode(encOptions.aad) } : {}),
        ...(encOptions?.metadata ? { metadata: encOptions.metadata } : {}),
      },
    })),
    decryptEnvelope: mock(async (envelope: Partial<{ v: number; networkId: string; ciphertext: string }> | null) => {
      if (
        !envelope ||
        typeof envelope !== "object" ||
        Array.isArray(envelope) ||
        envelope.v !== 1 ||
        typeof envelope.networkId !== "string" ||
        typeof envelope.ciphertext !== "string"
      ) {
        return {
          ok: false as const,
          error: { code: "INVALID_ENVELOPE", message: "Envelope must be a valid v1 envelope" },
        };
      }
      return {
        ok: true as const,
        data: base64Decode(envelope.ciphertext),
      };
    }),
  };

  const networkKv = options?.fetch ? new KVService({}) : undefined;
  const vault = new DataVaultService({
    spaceId,
    encryption: {
      networkId,
      service: encryption as any,
      ...(options?.decryptCapabilityProof !== undefined
        ? { decryptCapabilityProof: options.decryptCapabilityProof }
        : {}),
      ...(options?.namedKeys !== undefined
        ? { namedKeys: options.namedKeys }
        : {}),
    },
    tc: { kv: networkKv ?? kv },
  } as any);
  const context = {
    hosts: ["https://tinycloud.test"],
    fetch: options?.fetch ?? fetch,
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
  } as unknown as IServiceContext;
  networkKv?.initialize(context);
  vault.initialize(context);
  return { vault, store, encryption, kv, networkKv };
}

describe("DataVaultService configuration", () => {
  test("requires an encryption network", () => {
    expect(
      () => new DataVaultService({ spaceId, tc: { kv: {} } } as any),
    ).toThrow(TypeError);
    expect(
      () => new DataVaultService({ spaceId, encryption: null, tc: { kv: {} } } as any),
    ).toThrow(TypeError);
  });
});

describe("DataVaultService KV failures", () => {
  test.each([
    [503, "unavailable_retryable: the data store did not answer", "NODE_BUSY"],
    [503, "request_timeout: invocation deadline elapsed", "REQUEST_TIMEOUT"],
    [401, "dispatch failure", "AUTH_UNAUTHORIZED"],
    [403, "Forbidden", "PERMISSION_DENIED"],
    [401, "Invocation expired or not yet valid", "AUTH_UNAUTHORIZED"],
    [401, "delegation-revoked: bafkr4iaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "AUTH_UNAUTHORIZED"],
    [404, "Space not found", "STORAGE_ERROR"],
  ])("read and delete classify %i %s as %s", async (status, body, code) => {
    const { vault, networkKv } = createNetworkVault({
      fetch: async () => new Response(body, { status, headers: { "Retry-After": "1" } }),
    });

    for (const run of [
      () => vault.get("a"),
      () => vault.head("a"),
      () => vault.delete("a"),
      () => vault.getShared("did:key:z6MkGrantor", "a", { kv: networkKv! }),
    ]) {
      const result = await run();
      expect(result).toMatchObject({ ok: false, error: { code } });
      if (code === "NODE_BUSY") {
        expect(result).toMatchObject({ error: { meta: { retryAfterMs: 1000 } } });
      }
      if (code === "NETWORK_ERROR" || code === "TIMEOUT") {
        expect(authorizationVerdictOf(!result.ok && result.error)).not.toBe("unauthenticated");
      }
    }
    if (status === 404 || code === "TIMEOUT" || code === "NETWORK_ERROR") {
      expect(await vault.readNetworkEncrypted("a")).toEqual({ status: "read_failed" });
    }
  });

  test("vault get and head preserve the node's value-unavailable reason", async () => {
    const body = JSON.stringify({ code: "kv_value_unavailable" });
    const { vault } = createNetworkVault({ fetch: async () => new Response(body, { status: 404 }) });
    for (const result of [await vault.get("a"), await vault.head("a")]) {
      expect(result).toMatchObject({
        ok: false,
        error: { code: "NETWORK_ERROR", meta: { nodeStatus: 404, nodeCode: "kv_value_unavailable" } },
      });
    }
  });

  test("an older node's own 404 reads as missing without proof, and proves no delete", async () => {
    const page = "{\n  \"error\": {\n    \"code\": 404,\n    \"reason\": \"Not Found\",\n    \"description\": \"The requested resource could not be found.\"\n  }\n}";
    const { vault } = createNetworkVault({ fetch: async () => new Response(page, { status: 404 }) });
    for (const result of [await vault.get("a"), await vault.head("a"), await vault.delete("a")]) {
      expect(result).toMatchObject({ ok: false, error: { code: "KEY_NOT_FOUND" } });
      expect(!result.ok && "keyAbsent" in result.error).toBe(false);
    }
    expect(await vault.readNetworkEncrypted("a")).toEqual({ status: "not_found" });
  });

  test("old-node delete confirms absence of the requested vault key", async () => {
    const { vault } = createNetworkVault({
      fetch: async () => new Response("No Such Key: vault/a", { status: 404 }),
    });
    expect(await vault.delete("a")).toMatchObject({
      ok: false, error: { code: "KEY_NOT_FOUND", keyAbsent: true },
    });
    const unconfirmed = await vault.delete("b");
    expect(unconfirmed).toMatchObject({ ok: false, error: { code: "KEY_NOT_FOUND" } });
    expect(!unconfirmed.ok && "keyAbsent" in unconfirmed.error).toBe(false);
  });

  test("a failed delete does not report that the stored entry is gone", async () => {
    const { vault, store, kv } = createNetworkVault();
    await vault.put("a", "secret");
    kv.delete.mockResolvedValueOnce({
      ok: false,
      error: { code: "NETWORK_ERROR", service: "kv", message: "connection failed" },
    });

    expect(await vault.delete("a")).toMatchObject({ ok: false, error: { code: "NETWORK_ERROR" } });
    expect(store.has("vault/a")).toBe(true);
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

  test("decrypts a shared network envelope via getShared", async () => {
    const owner = createNetworkVault();
    const proof = { proofs: ["bafy-shared-grant"] };
    const recipient = createNetworkVault({ decryptCapabilityProof: proof });

    const put = await owner.vault.put(
      "shared/note",
      { title: "hello", count: 2 },
      { metadata: { label: "note" } },
    );
    expect(put.ok).toBe(true);

    const grantorKV = {
      get: mock(async (key: string, _options?: { raw?: boolean; source?: "network" }) =>
        owner.kv.get(key),
      ),
    };

    const shared = await recipient.vault.getShared<{ title: string; count: number }>(
      "did:key:z6MkAlice",
      "shared/note",
      { kv: grantorKV as any },
    );

    expect(shared.ok).toBe(true);
    if (!shared.ok) return;
    expect(shared.data).toEqual({
      value: { title: "hello", count: 2 },
      metadata: {
        "x-vault-version": "2",
        "x-vault-cipher": "tinycloud-network-envelope",
        "x-vault-content-type": "application/json",
        label: "note",
      },
      keyId: "a".repeat(16),
    });
    expect(grantorKV.get).toHaveBeenCalledWith("vault/shared/note", { raw: true });
    expect(recipient.encryption.decryptEnvelope).toHaveBeenCalledWith(
      JSON.parse(owner.store.get("vault/shared/note")!),
      proof,
    );
  });

  test("get with expectAad and keyPath on a { data, metadata } entry returns UNSUPPORTED_FORMAT before AAD or decrypt", async () => {
    const namedDecrypt = mock(async () => {
      throw new Error("named key decrypt must not run");
    });
    const { vault, store, encryption } = createNetworkVault({
      namedKeys: async () => ({
        encrypt: mock(async () => {
          throw new Error("unused");
        }),
        decrypt: namedDecrypt,
      }),
    });
    store.set(
      "vault/secrets/LEGACY",
      JSON.stringify({ data: "AQID", metadata: { "x-vault-cipher": "aes-256-gcm" } }),
    );

    const get = await vault.get("secrets/LEGACY", {
      expectAad: true,
      keyPath: "secrets/LEGACY",
    });

    expect(get.ok).toBe(false);
    if (get.ok) return;
    expect(get.error.code).toBe("UNSUPPORTED_FORMAT");
    expect(get.error.message).toContain('"secrets/LEGACY"');
    expect(encryption.decryptEnvelope).not.toHaveBeenCalled();
    expect(namedDecrypt).not.toHaveBeenCalled();
  });

  test("head reads envelope metadata in network mode without decrypting", async () => {
    const { vault, encryption } = createNetworkVault();
    expect((await vault.put("profile/prefs", { theme: "dark" }, { metadata: { tag: "ui" } })).ok).toBe(true);

    const head = await vault.head("profile/prefs");
    expect(head).toEqual({
      ok: true,
      data: {
        "x-vault-version": "2",
        "x-vault-cipher": "tinycloud-network-envelope",
        "x-vault-content-type": "application/json",
        tag: "ui",
      },
    });
    expect(encryption.decryptEnvelope).not.toHaveBeenCalled();

    const missing = await vault.head("profile/missing");
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.code).toBe("KEY_NOT_FOUND");
    }
  });

  test("list and listPage return keys without vault/ prefix and support pagination", async () => {
    const { vault, kv } = createNetworkVault();
    await vault.put("notes/a", { v: 1 });
    await vault.put("notes/b", { v: 2 });
    await vault.put("notes/c", { v: 3 });
    await vault.put("other/x", { v: 4 });

    const all = await vault.list();
    expect(all).toEqual({
      ok: true,
      data: ["notes/a", "notes/b", "notes/c", "other/x"],
    });

    const stripped = await vault.list({ prefix: "notes/", removePrefix: true });
    expect(stripped).toEqual({
      ok: true,
      data: ["a", "b", "c"],
    });

    const page1 = await vault.listPage({ prefix: "notes/", limit: 2, source: "network" });
    expect(page1).toEqual({
      ok: true,
      data: {
        keys: ["a", "b"],
        truncated: true,
        nextCursor: "2",
      },
    });
    expect(kv.list).toHaveBeenLastCalledWith({
      prefix: "vault/notes/",
      removePrefix: true,
      limit: 2,
      source: "network",
    });

    if (!page1.ok) return;
    const page2 = await vault.listPage({
      prefix: "notes/",
      limit: 2,
      cursor: page1.data.nextCursor,
    });
    expect(page2).toEqual({
      ok: true,
      data: {
        keys: ["c"],
        truncated: false,
      },
    });

    const rootPage1 = await vault.listPage({ limit: 2, source: "network" });
    expect(rootPage1).toEqual({
      ok: true,
      data: {
        keys: ["notes/a", "notes/b"],
        truncated: true,
        nextCursor: "2",
      },
    });
  });

  test("delete removes stored entries and reports KEY_NOT_FOUND when missing", async () => {
    const { vault, store } = createNetworkVault();
    await vault.put("temp/key", { ok: true });
    expect(store.has("vault/temp/key")).toBe(true);

    const del = await vault.delete("temp/key");
    expect(del.ok).toBe(true);
    expect(store.has("vault/temp/key")).toBe(false);

    const missing = await vault.delete("temp/key");
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.error.code).toBe("KEY_NOT_FOUND");
    }
  });

  test("putMany and getMany store and decrypt batches", async () => {
    const { vault } = createNetworkVault();

    const putResults = await vault.putMany([
      { key: "batch/1", value: { n: 1 } },
      { key: "batch/2", value: { n: 2 } },
    ]);
    expect(putResults).toEqual([
      { ok: true, data: undefined },
      { ok: true, data: undefined },
    ]);

    const getResults = await vault.getMany<{ n: number }>([
      "batch/1",
      "batch/missing",
      "batch/2",
    ]);
    expect(getResults[0].ok && getResults[0].data.value).toEqual({ n: 1 });
    expect(!getResults[1].ok && getResults[1].error.code).toBe("KEY_NOT_FOUND");
    expect(getResults[2].ok && getResults[2].data.value).toEqual({ n: 2 });
  });

  test.each([
    ["JSON null", "null", "DECRYPTION_FAILED"],
    ["invalid JSON", "not-json", "STORAGE_ERROR"],
    ["JSON array", "[]", "DECRYPTION_FAILED"],
    [
      "malformed object with ciphertext field",
      JSON.stringify({ ciphertext: "CIPHERTEXT_CANARY_SECRET" }),
      "DECRYPTION_FAILED",
    ],
  ] as const)("handles malformed non-legacy stored value (%s) without crashing or leaking ciphertext", async (_label, stored, expectedGetCode) => {
    const { vault, store } = createNetworkVault();
    store.set("vault/bad/entry", stored);

    const get = await vault.get("bad/entry");
    expect(get.ok).toBe(false);
    if (!get.ok) {
      expect(get.error.code).toBe(expectedGetCode);
      expect(JSON.stringify(get)).not.toContain("CIPHERTEXT_CANARY_SECRET");
    }

    const head = await vault.head("bad/entry");
    expect(JSON.stringify(head)).not.toContain("CIPHERTEXT_CANARY_SECRET");

    const read = await vault.readNetworkEncrypted("bad/entry");
    expect(read).toEqual({ status: "corrupt_envelope" });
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
