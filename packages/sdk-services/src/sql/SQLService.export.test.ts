import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ServiceContext } from "../context";
import { createResourceRoutingFetch } from "../resourceRouting";
import { SQLService } from "./SQLService";

const bytes = Buffer.concat([Buffer.from("SQLite format 3\0"), Buffer.from([0, 255, 17, 128, 42])]);
const space = "tinycloud:fixture:default";
const signed = ["header", btoa(JSON.stringify({ att: { [`${space}/sql/default`]: { "tinycloud.sql/read": [{}] } } })), "signature"].join(".");
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const action of cleanup.splice(0).reverse()) await action(); });

function fixture(reply: (request: Request) => Response | Promise<Response>) {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: reply });
  cleanup.push(() => server.stop(true));
  const ctx = new ServiceContext({
    hosts: [server.url.origin],
    invoke: () => ({ Authorization: signed }),
    fetch: createResourceRoutingFetch(globalThis.fetch.bind(globalThis), {
      resolveResource: async () => [{ url: server.url.origin }],
      bindAudience: async (authorization) => authorization,
    }),
  });
  ctx.setSession({ spaceId: space, delegationCid: "fixture", delegationHeader: { Authorization: signed }, verificationMethod: "did:key:fixture", jwk: {} });
  const sql = new SQLService();
  sql.initialize(ctx);
  return sql.db();
}

async function verifiedFile(blob: Blob) {
  const directory = await mkdtemp(join(tmpdir(), "sql-export-fixture-"));
  cleanup.push(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "export.db");
  await writeFile(path, Buffer.from(await blob.arrayBuffer()));
  expect(await readFile(path)).toEqual(bytes);
}

// Compress the old five-second routed cutoff to 20 ms, leaving export-specific limits intact.
function shortenOldCutoff() {
  const original = AbortSignal.timeout;
  const spy = spyOn(AbortSignal, "timeout").mockImplementation((ms) => original(ms === 5_000 ? 20 : ms));
  cleanup.push(async () => { spy.mockRestore(); });
}
// The local HTTP exchange deliberately uses the platform clock: fetch's abort and
// streamed body behavior cannot be reproduced by fake timers.
test("routed SQL export completes when headers arrive after the ordinary invocation cutoff", async () => {
  shortenOldCutoff();
  const db = fixture(async () => { await Bun.sleep(45); return new Response(bytes); });
  const result = await db.export({ headersTimeoutMs: 200, idleTimeoutMs: 100 });
  expect(result.ok).toBe(true);
  if (result.ok) await verifiedFile(result.data);
});

test("routed SQL export finishes and writes every byte after the ordinary invocation cutoff", async () => {
  shortenOldCutoff();
  let timer: ReturnType<typeof setTimeout>;
  const db = fixture(() => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 12));
      timer = setTimeout(() => { controller.enqueue(bytes.subarray(12)); controller.close(); }, 45);
    },
    cancel() { clearTimeout(timer); },
  })));
  const result = await db.export({ headersTimeoutMs: 200, idleTimeoutMs: 100 });
  expect(result.ok).toBe(true);
  if (result.ok) await verifiedFile(result.data);
});

test("routed SQL export fails on body inactivity and never publishes partial bytes", async () => {
  const db = fixture(() => new Response(new ReadableStream({
    start(controller) { controller.enqueue(bytes.subarray(0, 12)); },
  })));
  const result = await db.export({ headersTimeoutMs: 200, idleTimeoutMs: 25 });
  expect(result).toMatchObject({ ok: false, error: { code: "TIMEOUT" } });
});

test("caller abort cancels routed SQL export during body consumption", async () => {
  const controller = new AbortController();
  const db = fixture(() => new Response(new ReadableStream({
    start(stream) { stream.enqueue(bytes.subarray(0, 12)); },
  })));
  setTimeout(() => controller.abort(), 20);
  const result = await db.export({ signal: controller.signal, headersTimeoutMs: 200, idleTimeoutMs: 100 });
  expect(result).toMatchObject({ ok: false, error: { code: "ABORTED" } });
});
