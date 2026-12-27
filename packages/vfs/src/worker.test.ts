import { expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import * as workerThreads from "node:worker_threads";
import type { WorkerRequest, WorkerResponse } from "./types";

// Stored text by key. Like the SDK's KV, `get` parses a value stored as JSON unless `raw` is asked for.
const stored = new Map<string, string>();
const parentPort = new EventEmitter();
mock.module("node:worker_threads", () => ({ ...workerThreads, parentPort }));
mock.module("@tinycloud/node-sdk", () => ({
  TinyCloudNode: class {
    kv = {
      get: async (key: string, options?: { raw?: boolean }) => {
        if (key === "blocked.json") {
          return { ok: false, error: {
            code: "AUTH_UNAUTHORIZED",
            message: 'Failed to get key "blocked.json": 401 - delegation-revoked: bafysynthetic',
            meta: { status: 401 },
          } };
        }
        const text = stored.get(key);
        if (text === undefined) return { ok: false, error: { code: "KV_NOT_FOUND" } };
        return { ok: true, data: { data: options?.raw ? text : JSON.parse(text) } };
      },
    };
    async restoreSession() {}
  },
}));
await import("./worker");

const ask = (request: WorkerRequest) =>
  new Promise<WorkerResponse>((resolve) => {
    parentPort.emit("message", {
      request,
      replyPort: { postMessage: resolve, close: () => undefined },
      waitBuffer: new SharedArrayBuffer(4),
    });
  });

// TC-1001: `kv.put(key, object)` is stored as application/json, so a parsed read is an object, not file text.
test("a record an app saved with kv.put reads as its JSON text", async () => {
  await ask({ type: "init", init: { source: { kind: "node", host: "https://node.test", session: {} }, mountPrefix: "" } as never });
  stored.set("settings.json", '{"theme":"dark"}');

  const read = await ask({ type: "readFile", path: "/settings.json" });

  if (!read.ok) throw new Error(read.error.message);
  expect(Buffer.from((read.result as { content: Buffer }).content).toString()).toBe('{"theme":"dark"}');
});

test("a revoked grant makes a file unreadable with EACCES, not EIO or ENOENT", async () => {
  await ask({ type: "init", init: { source: { kind: "node", host: "https://node.test", session: {} }, mountPrefix: "" } as never });
  expect(await ask({ type: "readFile", path: "/blocked.json" })).toMatchObject({
    ok: false,
    error: { code: "EACCES" },
  });
});
