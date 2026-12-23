import { expect, test } from "bun:test";
import { KVService } from "@tinycloud/node-sdk";

import { toMcpToolResult } from "./results.js";
import { TOOL_BINDINGS } from "./tools.js";

test("hosted results expose readable canonical data while local stdio stays status-only", () => {
  const envelope = {
    status: "ok" as const,
    operation: { operationId: "tinycloud.kv.get", operationVersion: 1 },
    context: {},
    output: { value: { weight: 80.5 } },
  };
  const hosted = toMcpToolResult(envelope, [], {
    surface: "hosted", readOnly: true, operationId: "tinycloud.kv.get",
  });
  expect(JSON.parse(hosted.content[0].text.split("\n").slice(1).join("\n"))).toEqual(envelope);
  expect(toMcpToolResult(envelope).content[0].text).not.toContain("80.5");
});

test("hosted secrets remain structured-only but authority links remain readable", () => {
  const options = { surface: "hosted" as const, readOnly: true, operationId: "tinycloud.secrets.get" };
  const secret = toMcpToolResult({
    status: "ok", operation: {}, context: {}, output: { value: "secret-canary" },
  }, [], options);
  expect(secret.structuredContent.output).toEqual({ value: "secret-canary" });
  expect(secret.content[0].text).not.toContain("secret-canary");
  const approval = toMcpToolResult({
    status: "authority_required", operation: {}, context: {},
    approval: { url: "https://mcp.test/connect?state=approval" },
  }, [], options);
  expect(approval.content[0].text).toContain("https://mcp.test/connect?state=approval");
});

test("hosted read cap preserves the exact boundary and reports canonical narrowing errors", () => {
  for (const [operationId, readOnly, code] of [
    ["tinycloud.kv.get", true, "KV_RESPONSE_TOO_LARGE"],
    ["tinycloud.sql.query", true, "SQL_RESULT_LIMIT_EXCEEDED"],
    ["tinycloud.apps.context", false, "KV_RESPONSE_TOO_LARGE"],
    ["tinycloud.apps.query", false, "SQL_RESULT_LIMIT_EXCEEDED"],
    ["tinycloud.feed.responses", true, "SQL_RESULT_LIMIT_EXCEEDED"],
  ] as const) {
    const envelope = {
      status: "ok" as const, operation: { operationId, operationVersion: 1 }, context: {}, output: { value: "" },
    };
    envelope.output.value = "x".repeat(100_000 - JSON.stringify(envelope).length);
    const options = { surface: "hosted" as const, readOnly, operationId };
    expect(toMcpToolResult(envelope, [], options).structuredContent).toEqual(envelope);
    envelope.output.value += "x";
    const capped = toMcpToolResult(envelope, [], options);
    expect(capped.structuredContent).toMatchObject({
      status: "error", operation: envelope.operation, context: {},
      error: { code, retryable: false },
    });
    if (operationId === "tinycloud.feed.responses") {
      expect(capped.structuredContent).toMatchObject({ error: { message: "The result exceeds 100,000 characters. Use a smaller limit." } });
    }
    expect(capped.structuredContent.output).toBeUndefined();
    expect(JSON.parse(capped.content[0].text.split("\n").slice(1).join("\n"))).toEqual(capped.structuredContent);
    expect(toMcpToolResult(envelope).structuredContent).toEqual(envelope);
  }
});

test("hosted apps_read paginates oversized multi-record batches instead of failing with KV_RESPONSE_TOO_LARGE", () => {
  const records = Array.from({ length: 6 }, (_, index) => ({
    key: `apps/notes/item-${index}`,
    value: { body: "a".repeat(25_000) },
    etag: `etag-${index}`,
  }));
  const envelope = {
    status: "ok" as const,
    operation: { operationId: "tinycloud.apps.read", operationVersion: 1 },
    context: {},
    output: { lists: [], records },
  };
  const options = { surface: "hosted" as const, readOnly: true, operationId: "tinycloud.apps.read" };
  const projected = toMcpToolResult(envelope, [], options);
  expect(projected.structuredContent.status).toBe("ok");
  expect(JSON.stringify(projected.structuredContent).length).toBeLessThanOrEqual(100_000);
  const output = projected.structuredContent.output as {
    records: Array<{ key: string }>;
    truncated?: boolean;
    remainingKeys?: string[];
  };
  expect(output.truncated).toBe(true);
  expect(output.records.length).toBeGreaterThanOrEqual(1);
  expect(output.records.length).toBeLessThan(records.length);
  expect([...output.records.map((r) => r.key), ...(output.remainingKeys ?? [])]).toEqual(records.map((r) => r.key));
  expect(JSON.parse(projected.content[0].text.split("\n").slice(1).join("\n"))).toEqual(projected.structuredContent);

  // The byte cap can cut a date page before its operation-level continuation.
  for (const paging of [{ complete: true }, { complete: false, nextAfter: records[5]!.key }]) {
    const range = toMcpToolResult({
      ...envelope, output: {
        ...envelope.output, coverage: { app: "archive", complete: paging.complete },
        nextAfter: paging.nextAfter,
      },
    }, [], options);
    const page = JSON.parse(range.content[0].text.split("\n").slice(1).join("\n")).output;
    expect(page.coverage).toEqual({ app: "archive", complete: false });
    expect(page.nextAfter).toBe(page.records.at(-1).key);
    expect(page.nextAfter).not.toBe(records[5]!.key);
    expect(page.remainingKeys).toBeUndefined();
  }

  // A single record that already exceeds 100,000 characters still reports KV_RESPONSE_TOO_LARGE.
  const singleOversized = {
    status: "ok" as const,
    operation: { operationId: "tinycloud.apps.read", operationVersion: 1 },
    context: {},
    output: { lists: [], records: [{ key: "apps/notes/huge", value: { body: "b".repeat(100_001) }, etag: "e1" }] },
  };
  expect(toMcpToolResult(singleOversized, [], options).structuredContent).toMatchObject({
    status: "error",
    error: { code: "KV_RESPONSE_TOO_LARGE", retryable: false },
  });
});

test("large write outcomes are never replaced with a retry-inducing size error", () => {
  const envelope = {
    status: "ok" as const, operation: { operationId: "tinycloud.apps.write", operationVersion: 1 }, context: {},
    output: { ops: [{ key: "record", outcome: "ok", value: "x".repeat(100_001) }] },
  };
  for (const readOnly of [false, undefined]) {
    const projected = toMcpToolResult(envelope, [], {
      surface: "hosted", readOnly, operationId: "tinycloud.apps.write",
    });
    expect(projected.structuredContent).toEqual(envelope);
    expect(projected.content[0].text).toContain(JSON.stringify(envelope.output));
  }
});

const space = "tinycloud:pkh:eip155:1:0xabc:default";

function kvRefusal(body: string | object): KVService {
  const service = new KVService({});
  const text = typeof body === "string" ? body : JSON.stringify(body);
  service.initialize({
    session: {
      delegationHeader: { Authorization: "Bearer test" },
      delegationCid: "bafybeitest",
      spaceId: space,
      verificationMethod: "did:key:test",
      jwk: {},
    },
    isAuthenticated: true,
    invoke: () => ({ Authorization: "Bearer invocation" }),
    fetch: async () => ({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: { get: () => null },
      json: async () => body,
      text: async () => text,
      arrayBuffer: async () => new TextEncoder().encode(text).buffer,
      blob: async () => new Blob([text]),
    }),
    hosts: ["https://node.tinycloud.test"],
    getService: () => undefined,
    emit: () => undefined,
    on: () => () => undefined,
    abortSignal: new AbortController().signal,
    retryPolicy: {
      maxAttempts: 1,
      backoff: "exponential",
      baseDelayMs: 1000,
      maxDelayMs: 1000,
      retryableErrors: [],
    },
  });
  return service;
}

async function projectedRefusal(error: unknown): Promise<Record<string, unknown>> {
  const { authorizationFailure } = await import(new URL(
    "../../operations/src/kv-failure.ts",
    import.meta.url,
  ).href) as {
    authorizationFailure: (error: unknown, action: string) => { status: string; error: { code: string } } | undefined;
  };
  const outcome = authorizationFailure(error, "list keys");
  if (outcome?.status !== "error") throw new Error("expected an authorization refusal");
  return toMcpToolResult({
    status: "error",
    operation: { operationId: "tinycloud.kv.list", operationVersion: 1 },
    context: { profile: "delegate" },
    error: outcome.error,
  }).structuredContent;
}

test("MCP classifies root and trailing-prefix KV list refusals as missing capability", async () => {
  for (const prefix of ["", "vault/"]) {
    const resource = `${space}/kv/${prefix}`;
    const service = kvRefusal(`Unauthorized Action: ${resource} / tinycloud.kv/list`);
    const result = await service.list(prefix ? { prefix } : {});
    expect(result.ok).toBe(false);
    if (result.ok) continue;
    expect(result.error.meta).toMatchObject({
      resource,
      requiredAction: "tinycloud.kv/list",
    });
    expect(await projectedRefusal(result.error)).toMatchObject({
      status: "error",
      error: { code: "PERMISSION_DENIED" },
    });
  }
});

test("MCP classifies matching structured and textual KV permission hints identically", async () => {
  const path = "vault/record";
  const permissionHint = {
    service: "tinycloud.kv",
    space,
    path,
    actions: ["tinycloud.kv/get"],
  };
  for (const body of [
    { permissionHint },
    `Unauthorized Action: ${path} / tinycloud.kv/get`,
  ]) {
    const result = await kvRefusal(body).get(path);
    expect(result.ok).toBe(false);
    if (result.ok) continue;
    expect(result.error.meta).toMatchObject({
      resource: `${space}/kv/${path}`,
      requiredAction: "tinycloud.kv/get",
    });
    expect(await projectedRefusal(result.error)).toMatchObject({
      status: "error",
      error: { code: "PERMISSION_DENIED" },
    });
  }
});

function migrationError(operationId: string) {
  return {
    status: "error" as const,
    operation: { operationId: "tinycloud.secrets.status", operationVersion: 1 },
    context: { profile: "agent" },
    error: {
      code: "PROFILE_MIGRATION_REQUIRED",
      message: "Profile migration is required.",
      retryable: false,
      details: {
        recovery: { action: "complete_migration", command: "tc --profile agent auth caps", operationId },
      },
    },
  };
}

test("complete_migration recovery names the bound tool from the binding table", () => {
  const projected = toMcpToolResult(migrationError("tinycloud.auth.capabilities"), TOOL_BINDINGS);
  expect(projected.structuredContent.error).toEqual({
    code: "PROFILE_MIGRATION_REQUIRED",
    message: "Profile migration is required.",
    retryable: false,
    details: {
      recovery: {
        action: "complete_migration",
        command: "tc --profile agent auth caps",
        operationId: "tinycloud.auth.capabilities",
        tool: "get_auth_status",
      },
    },
  });
});

test("complete_migration recovery for an unbound operationId gets no tool", () => {
  const input = migrationError("tinycloud.unknown.operation");
  const projected = toMcpToolResult(input, TOOL_BINDINGS);
  expect(projected.structuredContent).toEqual(input);
  expect(JSON.stringify(projected)).not.toContain('"tool"');
});

test("sign_in recovery is never given a tool", () => {
  const input = {
    status: "error" as const,
    operation: { operationId: "tinycloud.secrets.status", operationVersion: 1 },
    context: { profile: "agent" },
    error: {
      code: "SESSION_NOT_FOUND",
      details: { recovery: { action: "sign_in", command: "tc --profile agent auth login --method local" } },
    },
  };
  expect(toMcpToolResult(input, TOOL_BINDINGS).structuredContent).toEqual(input);
});
