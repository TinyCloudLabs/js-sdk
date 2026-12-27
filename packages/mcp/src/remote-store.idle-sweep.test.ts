import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, test } from "bun:test";
import { access, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { PrivateKeySigner } from "@tinycloud/node-sdk";
import { TCWSessionManager } from "@tinycloud/node-sdk-wasm";
import { makePkhSpaceId, pkhDid, registryOwnerKeyV2, signLocationRecordV2 } from "@tinycloud/sdk-core";

import { RemoteTenantStore, TENANT_IDLE_MS } from "./remote-store.js";
import { resetMcpRegistryFixture } from "./test-support/registry-fixture.mjs";
import {
  LINKS_API_ORIGIN,
  OPENKEY_API_ORIGIN,
  OPENKEY_ORIGIN,
  REQUESTER_KEY,
  installFakeOpenKey,
  ownerDid,
  type FakeOpenKey,
} from "./test-support/openkey-approval.js";
import { appOf } from "./test-support/mcp-app.js";

// The node answers POST /session/retire at 10 a minute per client IP. These tests run the same shape of limit
// 150 times faster: a bucket of 10, refilled one request per 6 s / 150, with the store's spacing set to 6.5 s / 150.
const SPACING_MS = 6_500 / 150;
const REFILL_MS = 6_000 / 150;
const LINE = "[tinycloud-mcp-http] ";

const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  try {
    await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
  } finally {
    resetMcpRegistryFixture();
  }
});

test("a sweep of 33 idle tenants stays under the node's retire limit and removes every one", async () => {
  const node = retireNode(tokenBucket(10, REFILL_MS).answer);
  const stateDir = await seedIdleTenants(33, node.origin);
  const store = await sweepingStore(node.origin, stateDir, SPACING_MS);
  const diagnostics = captureDiagnostics();

  expect(await store.sweepIdleTenants()).toBe(33);

  expect(node.statuses).toEqual(Array(33).fill(200));
  expect(diagnostics.lines.filter((line) => line === `${LINE}idle tenant removed`)).toHaveLength(33);
  expect(diagnostics.lines.filter((line) => line.includes("not confirmed"))).toEqual([]);
  expect(await readdir(join(stateDir, "tenants"))).toEqual([]);
}, 60_000);

test("the first 429 ends this destination's retires without retrying; the next sweep finishes the rest", async () => {
  // A bucket that does not refill during the test, so an unpaced sweep must hit the limit.
  const bucket = tokenBucket(10, 3_600_000);
  const node = retireNode(bucket.answer);
  const stateDir = await seedIdleTenants(33, node.origin);
  const unpaced = await sweepingStore(node.origin, stateDir, 0);
  const diagnostics = captureDiagnostics();

  const removed = await unpaced.sweepIdleTenants();

  // Ten answers, then exactly one refusal: no retry, and no request for any later tenant.
  expect(removed).toBe(10);
  expect(node.statuses).toEqual([...Array(10).fill(200), 429]);
  expect(diagnostics.lines.filter((line) => line.includes("not confirmed"))).toEqual([`${LINE}idle tenant retirement not confirmed: reason=rate_limited`]);
  expect(await readdir(join(stateDir, "tenants"))).toHaveLength(23);
  await unpaced.close();

  bucket.resume(REFILL_MS);
  const paced = await sweepingStore(node.origin, stateDir, SPACING_MS);
  expect(await paced.sweepIdleTenants()).toBe(23);
  expect(node.statuses.slice(11)).toEqual(Array(23).fill(200));
  expect(await readdir(join(stateDir, "tenants"))).toEqual([]);
}, 60_000);

test("idle retirement reaches a healthy activation node while the configured node is backed off", async () => {
  const paused = retireNode(() => new Response(null, { status: 429, headers: { "Retry-After": "600" } }));
  const healthy = retireNode(() => Response.json({ recorded: true }));
  const stateDir = await seedIdleTenants(3, paused.origin);
  const directory = join(stateDir, "tenants");
  const [, second, third] = await readdir(directory);
  await writeFile(join(directory, second!, ".tinycloud/profiles/agent/additional-delegations.json"), JSON.stringify([
    { delegation: { delegationHeader: { Authorization: "synthetic-root" }, host: healthy.origin } },
  ]));
  const { store } = await storeWith({ nodeHost: paused.origin, retireSpacingMs: 0, allowPrivateNodeHosts: true }, stateDir);

  expect(await store.sweepIdleTenants()).toBe(0);
  expect(paused.statuses).toEqual([429]);
  expect(healthy.statuses).toEqual([200]);
  // The tenant whose only destination is paused can still be used while it waits.
  expect(await exists(join(directory, third!, ".tinycloud/retiring"))).toBe(false);
});

test("a node that holds no live grant for the key (recorded: false) has the tenant removed like a confirmed retirement, with its own event", async () => {
  const requester = await ownerDid(REQUESTER_KEY);
  const node = retireNode(() => Response.json({ recorded: false }));
  const stateDir = await seedIdleTenants(1, node.origin);
  const store = await sweepingStore(node.origin, stateDir, 0);
  const subject = "openkey-user-0";
  const diagnostics = captureDiagnostics();

  expect(await store.sweepIdleTenants()).toBe(1);

  expect(node.statuses).toEqual([200]);
  expect(diagnostics.lines).toEqual([`${LINE}idle tenant removed nothing live`]);
  expect(await readdir(join(stateDir, "tenants"))).toEqual([]);
  // The next call starts over with a new delegate.
  expect(await store.connectStatus(appOf(subject), [requester])).toMatchObject({ connected: false, approvalUrl: expect.any(String) });
}, 30_000);

test("a 503 keeps the tenant and the sweep goes on to the next one", async () => {
  const node = retireNode(() => new Response("unavailable", { status: 503 }));
  const stateDir = await seedIdleTenants(2, node.origin);
  const store = await sweepingStore(node.origin, stateDir, SPACING_MS);
  const diagnostics = captureDiagnostics();

  expect(await store.sweepIdleTenants()).toBe(0);

  // Three tries for each of the two tenants: a 503 is the node's trouble, not a spent limit.
  expect(node.statuses).toEqual(Array(6).fill(503));
  expect(diagnostics.lines).toEqual(Array(2).fill(`${LINE}idle tenant retirement not confirmed: reason=unavailable`));
  expect(await readdir(join(stateDir, "tenants"))).toHaveLength(2);
}, 30_000);

test("a tenant used while the sweep waits for its retire slot is kept", async () => {
  const firstRetire = Promise.withResolvers<void>();
  const node = retireNode(() => {
    firstRetire.resolve();
    return Response.json({ recorded: true });
  });
  const stateDir = await seedIdleTenants(2, node.origin);
  // The wait is real time on purpose: it is the pacing under test.
  const store = await sweepingStore(node.origin, stateDir, 600);
  // The sweep goes through the tenants in this order; the second waits out the spacing after the first's retire.
  const [, second] = await readdir(join(stateDir, "tenants"));
  const subject = ["openkey-user-0", "openkey-user-1"].find((name) => store.tenantStateRoot(appOf(name)).endsWith(second!))!;
  const diagnostics = captureDiagnostics();

  const sweeping = store.sweepIdleTenants();
  await firstRetire.promise;
  // Real time on purpose: the sweep must be inside its wait for the second tenant, which only the clock gets it to.
  await sleep(150);
  // A call succeeds for the waiting tenant before its turn comes.
  await store.decorateAuthorityResult(appOf(subject), [], { status: "ok" }, undefined, true);

  expect(await sweeping).toBe(1);
  expect(node.statuses).toEqual([200]);
  expect(await readdir(join(stateDir, "tenants"))).toEqual([second!]);
  expect(diagnostics.lines).toEqual([`${LINE}idle tenant removed`]);
}, 30_000);

for (const [name, answer, reason] of [
  ["a 500", () => new Response("boom", { status: 500 }), "server_error"],
  ["a 401", () => new Response("session_retire_invalid: nope", { status: 401 }), "refused"],
  ["a 404", () => new Response("not found", { status: 404 }), "unsupported"],
  ["a 2xx that does not say whether it recorded", () => Response.json({ ok: true }), "bad_response"],
  ["a 2xx that is not JSON", () => new Response("<html>gateway</html>", { status: 200 }), "bad_response"],
] as const) {
  test(`${name} keeps the tenant and logs reason=${reason}`, async () => {
    const node = retireNode(answer);
    const stateDir = await seedIdleTenants(1, node.origin);
    const store = await sweepingStore(node.origin, stateDir, 0);
    const diagnostics = captureDiagnostics();

    expect(await store.sweepIdleTenants()).toBe(0);

    expect(diagnostics.lines).toEqual([`${LINE}idle tenant retirement not confirmed: reason=${reason}`]);
    expect(await readdir(join(stateDir, "tenants"))).toHaveLength(1);
  }, 30_000);
}

// A throwaway test key; never used outside this fixture.
const RECORD_OWNER_KEY = "0x" + "22".repeat(32);

interface RecordingNode {
  readonly origin: string;
  /** Each request as `METHOD /path`. */
  readonly requests: string[];
  /** The `aud` of each retire request's bearer token. */
  readonly audiences: string[];
}

/** A loopback node that answers `/info` with `nodeId` and every retire with `recorded: true`, recording what it saw. */
function recordingNode(nodeId: string, answer: () => Response = () => Response.json({ recorded: true })): RecordingNode {
  const requests: string[] = [];
  const audiences: string[] = [];
  const node = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push(`${request.method} ${path}`);
      if (path === "/info") return Response.json({ nodeId });
      if (path === "/session/retire" && request.method === "POST") {
        const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
        const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8") || "{}") as { aud?: string };
        audiences.push(String(payload.aud));
        return answer();
      }
      return new Response("not found", { status: 404 });
    },
  });
  cleanups.push(() => node.stop(true));
  return { origin: node.url.origin, requests, audiences };
}

function freshNodeDid(): string {
  const manager = new TCWSessionManager();
  return manager.getDID(manager.createSessionKey("node")).split("#", 1)[0]!;
}

/** Serve the record owner's signed location record, listing `node` for their applications space, as the registry. */
async function recordRegistry(node: { origin: string; did: string }): Promise<{ applicationsSpace: string }> {
  const owner = new PrivateKeySigner(RECORD_OWNER_KEY);
  const address = await owner.getAddress();
  const subject = pkhDid(address, 1);
  const applicationsSpace = makePkhSpaceId(address, 1, "applications");
  const record = await signLocationRecordV2({
    version: 2,
    subject,
    nodes: [{ did: node.did, url: node.origin }],
    spaces: [{ space: applicationsSpace.toLowerCase(), nodes: [{ did: node.did, mode: "read-write" }] }],
    encryptionNode: node.did,
    updated_at: "2026-12-01T00:00:00.000Z",
    sequence: 1,
  }, { type: "did:pkh", signMessage: (message) => owner.signMessage(message) });
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const key = decodeURIComponent(new URL(request.url).pathname.split("/").pop() ?? "").toLowerCase();
      return key === registryOwnerKeyV2(subject).toLowerCase()
        ? Response.json({ record })
        : Response.json({ error: "location record not found" }, { status: 404 });
    },
  });
  const previous = process.env.TC_REGISTRY_URL;
  process.env.TC_REGISTRY_URL = registry.url.origin;
  cleanups.push(() => {
    if (previous === undefined) delete process.env.TC_REGISTRY_URL;
    else process.env.TC_REGISTRY_URL = previous;
    return registry.stop(true);
  });
  return { applicationsSpace };
}

/** One idle tenant holding a connection activated on `sessionHost` and a grant for `space` activated on `grantHost`. */
async function seedIdleTenantWithGrants(nodeHost: string, space: string, sessionHost: string, grantHost: string): Promise<string> {
  const stateDir = await seedIdleTenants(1, nodeHost);
  const [tenant] = await readdir(join(stateDir, "tenants"));
  const profile = join(stateDir, "tenants", tenant!, ".tinycloud", "profiles", "agent");
  await writeFile(join(profile, "session.json"), JSON.stringify({
    authMethod: "openkey",
    delegationHeader: { Authorization: "session-root" },
    delegationCid: "session-cid",
    spaceId: space,
    activatedHosts: [sessionHost],
  }));
  await writeFile(join(profile, "additional-delegations.json"), JSON.stringify([
    { delegation: { delegationHeader: { Authorization: "grant-root" }, cid: "grant-cid", spaceId: space, host: grantHost } },
  ]));
  const old = new Date(Date.now() - TENANT_IDLE_MS - 60_000);
  for (const entry of await readdir(join(stateDir, "tenants"), { recursive: true })) {
    await utimes(join(stateDir, "tenants", entry), old, old);
  }
  return stateDir;
}

test("a tenant's key is retired on the record's node, each grant's activation node and the server's node", async () => {
  const recordedDid = freshNodeDid();
  // The recorded node's /info names another DID: the retire must be addressed to the DID the record names.
  const recorded = recordingNode(freshNodeDid());
  const own = recordingNode(freshNodeDid());
  const sessionNode = recordingNode(freshNodeDid());
  const grantNode = recordingNode(freshNodeDid());
  const { applicationsSpace } = await recordRegistry({ origin: recorded.origin, did: recordedDid });
  const stateDir = await seedIdleTenantWithGrants(own.origin, applicationsSpace, sessionNode.origin, grantNode.origin);
  const store = (await storeWith({ nodeHost: own.origin, retireSpacingMs: 0, allowPrivateNodeHosts: true }, stateDir)).store;
  const diagnostics = captureDiagnostics();

  expect(await store.sweepIdleTenants()).toBe(1);

  expect(diagnostics.lines).toEqual([`${LINE}idle tenant removed`]);
  for (const node of [recorded, own, sessionNode, grantNode]) {
    expect(node.requests.filter((request) => request === "POST /session/retire")).toHaveLength(1);
  }
  expect(recorded.requests).not.toContain("GET /info");
  expect(recorded.audiences).toEqual([recordedDid]);
  expect(await readdir(join(stateDir, "tenants"))).toEqual([]);
}, 30_000);

test("a node that has not confirmed keeps the tenant, though the record's node did", async () => {
  const recordedDid = freshNodeDid();
  const recorded = recordingNode(recordedDid);
  const own = recordingNode(freshNodeDid(), () => new Response("boom", { status: 500 }));
  const grantNode = recordingNode(freshNodeDid());
  const { applicationsSpace } = await recordRegistry({ origin: recorded.origin, did: recordedDid });
  const stateDir = await seedIdleTenantWithGrants(own.origin, applicationsSpace, grantNode.origin, grantNode.origin);
  const store = (await storeWith({ nodeHost: own.origin, retireSpacingMs: 0, allowPrivateNodeHosts: true }, stateDir)).store;
  const diagnostics = captureDiagnostics();

  expect(await store.sweepIdleTenants()).toBe(0);

  expect(recorded.requests).toContain("POST /session/retire");
  expect(diagnostics.lines).toEqual([`${LINE}idle tenant retirement not confirmed: reason=server_error`]);
  expect(await readdir(join(stateDir, "tenants"))).toHaveLength(1);
}, 30_000);

test("recorded and activation nodes on loopback are not contacted unless the store allows private node hosts", async () => {
  const recordedDid = freshNodeDid();
  const recorded = recordingNode(recordedDid);
  const own = recordingNode(freshNodeDid());
  const grantNode = recordingNode(freshNodeDid());
  const { applicationsSpace } = await recordRegistry({ origin: recorded.origin, did: recordedDid });
  const stateDir = await seedIdleTenantWithGrants(own.origin, applicationsSpace, grantNode.origin, grantNode.origin);
  const store = (await storeWith({ nodeHost: own.origin, retireSpacingMs: 0 }, stateDir)).store;
  captureDiagnostics();

  expect(await store.sweepIdleTenants()).toBe(1);

  // The server's own node is used even on loopback; the others are left alone.
  expect(own.requests).toContain("POST /session/retire");
  expect(recorded.requests).toEqual([]);
  expect(grantNode.requests).toEqual([]);
}, 30_000);

test("a retire answered with a redirect is not followed and keeps the tenant", async () => {
  const target = recordingNode(freshNodeDid());
  const own = recordingNode(freshNodeDid(), () => new Response(null, {
    status: 307,
    headers: { location: `${target.origin}/session/retire` },
  }));
  const stateDir = await seedIdleTenants(1, own.origin);
  const store = await sweepingStore(own.origin, stateDir, 0);
  const diagnostics = captureDiagnostics();

  expect(await store.sweepIdleTenants()).toBe(0);

  expect(own.requests).toContain("POST /session/retire");
  expect(target.requests).toEqual([]);
  expect(diagnostics.lines).toEqual([`${LINE}idle tenant retirement not confirmed: reason=unreachable`]);
  expect(await readdir(join(stateDir, "tenants"))).toHaveLength(1);
}, 30_000);

/** A loopback node that answers `POST /session/retire` with `answer()` and records each status it gave. */
function retireNode(answer: () => Response): { origin: string; statuses: number[] } {
  const statuses: number[] = [];
  const node = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/info") return Response.json({ nodeId: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK" });
      if (path === "/session/retire" && request.method === "POST") {
        const response = answer();
        statuses.push(response.status);
        return response;
      }
      return new Response("not found", { status: 404 });
    },
  });
  cleanups.push(() => node.stop(true));
  return { origin: node.url.origin, statuses };
}

/** The node's limiter: a bucket of `burst` that refills one request per `refillMs`; an empty one answers 429. */
function tokenBucket(burst: number, initialRefillMs: number): { answer: () => Response; resume: (refillMs: number) => void } {
  let refillMs = initialRefillMs;
  let tokens = burst;
  let last = performance.now();
  return {
    answer() {
      const now = performance.now();
      tokens = Math.min(burst, tokens + (now - last) / refillMs);
      last = now;
      if (tokens < 1) return new Response("Rate limit exceeded", { status: 429, headers: { "Retry-After": "0" } });
      tokens -= 1;
      return Response.json({ recorded: true });
    },
    /** A full bucket again, refilling at `refillMs` from now on. */
    resume(next) {
      refillMs = next;
      tokens = burst;
      last = performance.now();
    },
  };
}

/** `count` tenants with a delegate key and no activity for longer than the idle threshold; returns their state directory. */
async function seedIdleTenants(count: number, nodeHost: string): Promise<string> {
  const requester = await ownerDid(REQUESTER_KEY);
  const { store, stateDir } = await storeWith({ nodeHost });
  for (let index = 0; index < count; index++) await store.connectStatus(appOf(`openkey-user-${index}`), [requester]);
  await store.close();
  const old = new Date(Date.now() - TENANT_IDLE_MS - 60_000);
  const tenants = join(stateDir, "tenants");
  for (const entry of await readdir(tenants, { recursive: true })) await utimes(join(tenants, entry), old, old);
  return stateDir;
}

async function sweepingStore(nodeHost: string, stateDir: string, retireSpacingMs: number): Promise<RemoteTenantStore> {
  return (await storeWith({ nodeHost, retireSpacingMs }, stateDir)).store;
}

/** The server's diagnostic lines written while this runs; they are held back from the test output. */
function captureDiagnostics(): { lines: string[] } {
  const lines: string[] = [];
  const write = process.stderr.write;
  process.stderr.write = ((chunk: string | Uint8Array): boolean => {
    for (const line of String(chunk).split("\n")) if (line.startsWith(LINE)) lines.push(line);
    return true;
  }) as typeof process.stderr.write;
  cleanups.push(() => {
    process.stderr.write = write;
  });
  return { lines };
}

let currentOpenKey: FakeOpenKey | undefined;

async function storeWith(
  config: { nodeHost: string; retireSpacingMs?: number; allowPrivateNodeHosts?: boolean },
  existingStateDir?: string,
): Promise<{ store: RemoteTenantStore; stateDir: string }> {
  const stateDir = existingStateDir ?? await mkdtemp(join(tmpdir(), "tinycloud-hosted-mcp-"));
  const openkey = existingStateDir === undefined ? installFakeOpenKey() : currentOpenKey!;
  currentOpenKey = openkey;
  const store = new RemoteTenantStore({
    stateDir,
    stateSecret: "test-secret-that-is-at-least-thirty-two-bytes",
    publicUrl: new URL("https://mcp.test/mcp"),
    openkeyHost: OPENKEY_ORIGIN,
    openkeyApiHost: OPENKEY_API_ORIGIN,
    linksApiOrigin: LINKS_API_ORIGIN,
    approvalTtlSeconds: 300,
    delegationExpiry: "1h",
    ...config,
  });
  cleanups.push(() => store.close());
  if (existingStateDir === undefined) {
    cleanups.push(() => openkey.restore(), () => rm(stateDir, { recursive: true, force: true }));
  }
  return { store, stateDir };
}

export async function exists(path: string): Promise<boolean> {
  return access(path).then(() => true, () => false);
}
