import { describe, expect, test } from "bun:test";
import type {
  FetchRequestInit,
  FetchResponse,
  IServiceContext,
  ServiceHeaders,
} from "../types";
import { KVService } from "./KVService";
import { classifyInvocationRefusal, refusedInvocations } from "../invocationRefusal";

function response(
  ok: boolean,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
  forbidBodyRead = false
): FetchResponse {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const failRead = () => {
    throw new Error(`unexpected body read on HTTP ${status}`);
  };
  return {
    ok,
    status,
    statusText: status === 304 ? "Not Modified" : ok ? "OK" : "Error",
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: forbidBodyRead ? async () => failRead() : async () => body,
    text: forbidBodyRead ? async () => failRead() : async () => text,
    arrayBuffer: forbidBodyRead
      ? async () => failRead()
      : async () => new TextEncoder().encode(text).buffer as ArrayBuffer,
    blob: forbidBodyRead ? async () => failRead() : async () => new Blob([text]),
  };
}

function headerValue(
  headers: ServiceHeaders | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  const entries = Array.isArray(headers) ? headers : Object.entries(headers);
  return entries.find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
}

function createContext(fetchImpl: IServiceContext["fetch"]): IServiceContext {
  return {
    session: {
      delegationHeader: { Authorization: "Bearer test" },
      delegationCid: "bafybeitest",
      spaceId: "tinycloud:pkh:eip155:1:0xabc:default",
      verificationMethod: "did:key:test",
      jwk: {},
    },
    isAuthenticated: true,
    invoke: () => ({ Authorization: "Bearer signed-invocation" }),
    invokeAny: () => ({ Authorization: "Bearer signed-batch" }),
    fetch: fetchImpl,
    hosts: ["https://node.tinycloud.xyz"],
    getService: () => undefined,
    emit: () => undefined,
    on: () => () => undefined,
    abortSignal: new AbortController().signal,
    retryPolicy: {
      maxAttempts: 1,
      backoff: "exponential",
      baseDelayMs: 1,
      maxDelayMs: 1,
      retryableErrors: [],
    },
  };
}

describe("KVService conditional If-None-Match (HTTP 304)", () => {
  test("single-key get forwards if-none-match, bypasses replica, and returns 304 without reading body", async () => {
    const requests: FetchRequestInit[] = [];
    let replicaCalled = false;
    const service = new KVService({ prefix: "app" });
    service.initialize(
      createContext(async (_url, init) => {
        requests.push(init ?? {});
        return response(
          false,
          304,
          "",
          {
            etag: '"blake3-abc123"',
            "cache-control": "private, no-cache",
          },
          true
        );
      })
    );
    service.setReadThrough({
      get: async () => {
        replicaCalled = true;
        throw new Error("replica must be bypassed for ifNoneMatch");
      },
      list: async () => {
        throw new Error("unexpected replica list");
      },
      write: async () => {
        throw new Error("unexpected replica write");
      },
      observeNetworkRequested: () => undefined,
    });

    const result = await service.get("notes/a", {
      ifNoneMatch: '"blake3-abc123"',
    });

    expect(replicaCalled).toBe(false);
    expect(headerValue(requests[0]?.headers, "if-none-match")).toBe(
      '"blake3-abc123"'
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.notModified).toBe(true);
    expect(result.data.status).toBe(304);
    expect(result.data.data).toBeUndefined();
    expect(result.data.headers.etag).toBe('"blake3-abc123"');
  });

  test("single-key get returns parsed body and etag when node replies 200", async () => {
    const service = new KVService({});
    service.initialize(
      createContext(async () =>
        response(
          true,
          200,
          { hello: "world" },
          {
            "content-type": "application/json",
            etag: '"blake3-new"',
          }
        )
      )
    );

    const result = await service.get<{ hello: string }>("notes/a", {
      ifNoneMatch: '"blake3-old"',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.notModified).toBeUndefined();
    expect(result.data.status).toBeUndefined();
    expect(result.data.data).toEqual({ hello: "world" });
    expect(result.data.headers.etag).toBe('"blake3-new"');
  });

  test("batchGet forwards if-none-match, returns batch etag on 200, and handles 304 without response.json()", async () => {
    const requests: FetchRequestInit[] = [];
    let call = 0;
    const service = new KVService({ prefix: "app" });
    service.initialize(
      createContext(async (_url, init) => {
        requests.push(init ?? {});
        call += 1;
        if (call === 1) {
          return response(
            true,
            200,
            {
              results: ["a", "b"].map((key) => ({
                key: `app/${key}`,
                ok: true,
                dataBase64: btoa(JSON.stringify({ key })),
                headers: { "content-type": "application/json" },
              })),
            },
            {
              etag: '"kv-batch-0011"',
              "cache-control": "private, no-cache",
            }
          );
        }
        return response(
          false,
          304,
          "",
          {
            etag: '"kv-batch-0011"',
            "cache-control": "private, no-cache",
          },
          true
        );
      })
    );

    const first = await service.batchGet<{ key: string }>(["a", "b"]);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.etag).toBe('"kv-batch-0011"');
    expect(first.data.notModified).toBeUndefined();
    expect(headerValue(requests[0]?.headers, "if-none-match")).toBeUndefined();

    const second = await service.batchGet<{ key: string }>(["a", "b"], {
      ifNoneMatch: first.data.etag,
    });
    expect(headerValue(requests[1]?.headers, "if-none-match")).toBe(
      '"kv-batch-0011"'
    );
    expect(second).toEqual({
      ok: true,
      data: {
        results: [],
        count: 0,
        notModified: true,
        status: 304,
        etag: '"kv-batch-0011"',
      },
    });
  });

  test("batchHead forwards if-none-match for 2+ keys and handles 304 without response.json()", async () => {
    const requests: FetchRequestInit[] = [];
    const service = new KVService({ prefix: "app" });
    service.initialize(
      createContext(async (_url, init) => {
        requests.push(init ?? {});
        return response(
          false,
          304,
          "",
          {
            etag: '"kv-batch-head-99"',
            "cache-control": "private, no-cache",
          },
          true
        );
      })
    );

    const result = await service.batchHead(["a", "b"], {
      ifNoneMatch: '"kv-batch-head-99"',
    });

    expect(headerValue(requests[0]?.headers, "if-none-match")).toBe(
      '"kv-batch-head-99"'
    );
    expect(result).toEqual({
      ok: true,
      data: {
        results: [],
        count: 0,
        notModified: true,
        status: 304,
        etag: '"kv-batch-head-99"',
      },
    });
  });

  test("1-key batchHead omits if-none-match so tinycloud-node does not reject single-key kv/metadata", async () => {
    const requests: FetchRequestInit[] = [];
    const service = new KVService({ prefix: "app" });
    service.initialize(
      createContext(async (_url, init) => {
        requests.push(init ?? {});
        return response(true, 200, "", { etag: '"blake3-only"' });
      })
    );

    const result = await service.batchHead(["only"], {
      ifNoneMatch: '"kv-batch-stale"',
    });

    expect(headerValue(requests[0]?.headers, "if-none-match")).toBeUndefined();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.count).toBe(1);
    expect(result.data.notModified).toBeUndefined();
    expect(result.data.results[0]?.result.ok).toBe(true);
    if (result.data.results[0]?.result.ok) {
      expect(result.data.results[0].result.data.headers.etag).toBe(
        '"blake3-only"'
      );
    }
  });

  test("1-key batchGet hoists 304 status, notModified, and etag", async () => {
    const service = new KVService({ prefix: "app" });
    service.initialize(
      createContext(async () =>
        response(false, 304, "", { etag: '"blake3-single"' }, true)
      )
    );

    const result = await service.withPrefix("nested").batchGet(["only"], {
      ifNoneMatch: '"blake3-single"',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.notModified).toBe(true);
    expect(result.data.status).toBe(304);
    expect(result.data.etag).toBe('"blake3-single"');
    expect(result.data.results[0]?.key).toBe("only");
  });

  test("1-key batchGet hoists etag on 200 responses", async () => {
    const service = new KVService({ prefix: "app" });
    service.initialize(
      createContext(async () =>
        response(true, 200, { ok: true }, { etag: '"blake3-single-200"' })
      )
    );

    const result = await service.batchGet<{ ok: boolean }>(["only"]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.notModified).toBeUndefined();
    expect(result.data.etag).toBe('"blake3-single-200"');
    expect(result.data.results[0]?.result.ok).toBe(true);
  });

  test("get and batchRead reject unexpected 304 when ifNoneMatch was not sent", async () => {
    for (const okFlag of [false, true]) {
      const service = new KVService({ prefix: "app" });
      service.initialize(
        createContext(async () =>
          response(okFlag, 304, "", { etag: '"unexpected"' }, true)
        )
      );

      const single = await service.get("notes/a");
      expect(single.ok).toBe(false);
      if (!single.ok) {
        expect(single.error.meta?.status).toBe(304);
      }

      const batch = await service.batchGet(["a", "b"]);
      expect(batch.ok).toBe(false);
      if (!batch.ok) {
        expect(batch.error.meta?.status).toBe(304);
      }

      const batchHead = await service.batchHead(["a", "b"]);
      expect(batchHead.ok).toBe(false);
      if (!batchHead.ok) {
        expect(batchHead.error.meta?.status).toBe(304);
      }

      const singleBatch = await service.batchGet(["only"]);
      expect(singleBatch.ok).toBe(true);
      if (singleBatch.ok) {
        expect(singleBatch.data.results[0]?.result.ok).toBe(false);
        if (!singleBatch.data.results[0]!.result.ok) {
          expect(singleBatch.data.results[0]!.result.error.meta?.status).toBe(304);
        }
      }
    }
  });

  test("changes() preserves invocationProofCid metadata on revocation refusals", async () => {
    const makeSigned = (cid: string) => {
      const payload = btoa(
        JSON.stringify({ prf: [cid], exp: Math.floor(Date.now() / 1000) + 600 })
      )
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      return `Bearer hdr.${payload}.sig`;
    };
    const cases = [
      {
        body: "delegation-revoked: cid123",
        code: "AUTH_DELEGATION_REVOKED",
        cid: "cid123",
      },
      {
        body: "delegation-ancestor-revoked: ancestor=anc456 invoked=cid789",
        code: "AUTH_DELEGATION_ANCESTOR_REVOKED",
        cid: "cid789",
      },
    ];

    for (const tc of cases) {
      const signed = makeSigned(tc.cid);
      const ctx = createContext(async () => {
        const resp = response(false, 401, tc.body);
        const refusal = classifyInvocationRefusal(resp.status, signed);
        if (refusal !== undefined) refusedInvocations.set(resp, refusal);
        return resp;
      });
      ctx.invoke = () => ({ Authorization: signed });
      const service = new KVService({});
      service.initialize(ctx);

      const res = await service.changes({ prefix: "xyz.tinycloud.courier/to/" });
      expect(res.ok).toBe(false);
      if (res.ok) continue;
      expect(res.error.code).toBe(tc.code);
      expect(res.error.meta?.status).toBe(401);
      expect(res.error.meta?.invocationProofCid).toBe(tc.cid);
    }
  });
});
