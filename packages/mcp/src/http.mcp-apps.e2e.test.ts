import { afterEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { NodeWasmBindings, TinyCloudNode, type TinyCloudSession } from "@tinycloud/node-sdk";

import {
  createWorld, nodeBinary, PERSON, stateOf, STATE_SECRET, type Answer, type Session, type World,
} from "./test-support/mcp-apps-world.js";

/** A whole server and node per test; generous for a busy machine. */
const TIMEOUT_MS = 300_000;
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const CANARY = "walked-past-the-old-mill";
const RECORD = "xyz.tinycloud.tinyapps.walks/walk/2026-12/2026-12-26-park";
const ENTRIES = {
  "xyz.tinycloud.tinyapps.catalog/walks": { v: 1, app: "walks" },
  [RECORD]: { v: 1, at: "2026-12-26", data: { minutes: 42, note: CANARY } },
};
const PATHS = ["/mcp", "/claude/mcp"];

/** Connect an MCP app and approve its connection. */
async function connected(world: World, clientId: string, path: string): Promise<Session> {
  const session = await world.signIn(clientId, path);
  const status = await session.connect();
  expect(status.connected).toBe(false);
  await world.approve(status.approvalUrl);
  expect((await session.connect()).connected).toBe(true);
  return session;
}

/** Read and write one record the way each address offers it. */
const read = (session: Session, path: string): Promise<Answer> => path === "/mcp"
  ? session.call("get_kv", { space: "applications", key: RECORD, representation: "json" })
  : session.call("tinycloud_apps_read", { keys: [RECORD] });
const write = (session: Session, path: string): Promise<Answer> => path === "/mcp"
  ? session.call("put_kv", { space: "applications", key: RECORD, value: { minutes: 1 } })
  : session.call("tinycloud_apps_write", { ops: [{ op: "put", key: RECORD.replace("park", "lake"), value: { at: "2026-12-26", data: { minutes: 1 } } }] });

/** Connect an MCP app and approve reading the record. */
async function reader(world: World, clientId: string, path: string): Promise<Session> {
  const session = await connected(world, clientId, path);
  const asked = await read(session, path);
  expect(asked.status, JSON.stringify(asked)).toBe("authority_required");
  await world.approve(asked.approval.url);
  await reads(session, path);
  return session;
}

async function reads(session: Session, path: string): Promise<void> {
  const answer = await read(session, path);
  expect(answer.status, JSON.stringify(answer)).toBe("ok");
  expect(JSON.stringify(answer)).toContain(CANARY);
}

/** The MCP app holds nothing: every call asks for an approval of its own and shows none of the data. */
async function startsWithoutApprovals(session: Session, path: string): Promise<void> {
  for (const answer of [await read(session, path), await write(session, path)]) {
    expect(answer.status).toBe("error");
    expect(answer.error.details.approvalUrl).toContain("/connect?state=");
    expect(JSON.stringify(answer)).not.toContain(CANARY);
  }
  const status = await session.connect();
  expect(status.connected).toBe(false);
  expect(status.approvalUrl).toContain("/connect?state=");
}

async function keyOf(world: World, clientId: string, path: string): Promise<string> {
  const root = await world.tenant(clientId, path);
  return (JSON.parse(await readFile(join(root!, ".tinycloud/profiles/agent/key.json"), "utf8")) as { x: string }).x;
}

const closedIn = (world: World, path: string) =>
  readdir(join(stateOf(world.stateDir, path), "closed-tenants")).catch(() => [] as string[]);

/** A copy of an MCP app's stored session, used directly at the node as its key's holder could. */
async function holder(world: World, clientId: string, path: string) {
  const root = await world.tenant(clientId, path);
  const session = JSON.parse(await readFile(join(root!, ".tinycloud/profiles/agent/session.json"), "utf8")) as TinyCloudSession;
  const node = new TinyCloudNode({ host: world.node.host, wasmBindings: new NodeWasmBindings() });
  await node.restoreSession(session);
  return () => node.kvForSpace(session.spaceId).list({ prefix: "spaces/" });
}

/** On a real node: the closed key is retired there and its custody is gone. */
async function retired(world: World, path: string, use: Awaited<ReturnType<typeof holder>>): Promise<void> {
  if (nodeBinary === undefined) return;
  for (let tries = 0; tries < 100 && (await closedIn(world, path)).length > 0; tries++) await Bun.sleep(100);
  expect(await closedIn(world, path)).toEqual([]);
  const refused = await use();
  expect(refused.ok).toBe(false);
  expect(JSON.stringify(refused)).toContain("session_retired");
}

/** Put a tenant in the layout of versions up to 0.21. */
async function toEarlierLayout(world: World, clientId: string, path: string): Promise<string> {
  const root = (await world.tenant(clientId, path))!;
  const earlier = join(root, "..", createHmac("sha256", STATE_SECRET).update(`tenant:${PERSON}`).digest("hex"));
  await rm(join(root, ".tinycloud/connection.json"));
  await rename(root, earlier);
  return earlier;
}

for (const path of PATHS) {
  describe(path, () => {
    test("each connected MCP app has its own session key and its own approvals", async () => {
      const world = await createWorld(cleanups, { entries: ENTRIES });
      const first = await reader(world, "client-a", path);
      const second = await world.signIn("client-b", path);
      await startsWithoutApprovals(second, path);
      expect(await keyOf(world, "client-b", path)).not.toBe(await keyOf(world, "client-a", path));
      await reads(first, path);
    }, TIMEOUT_MS);

    test("an MCP app keeps working while another connects, is approved and disconnects", async () => {
      const world = await createWorld(cleanups, { entries: ENTRIES });
      const first = await reader(world, "client-a", path);
      const key = await keyOf(world, "client-a", path);
      const second = await reader(world, "client-b", path);
      await reads(first, path);
      const use = await holder(world, "client-b", path);
      world.connections.disconnect(PERSON, "client-b");
      world.advance(31_000);
      await expect(read(second, path)).rejects.toThrow();
      await world.store(path).reviewConnections();
      expect(await world.tenant("client-b", path)).toBeUndefined();
      await retired(world, path, use);
      await reads(first, path);
      expect(await keyOf(world, "client-a", path)).toBe(key);
    }, TIMEOUT_MS);

    test("an MCP app connected after another was disconnected starts without approvals", async () => {
      const world = await createWorld(cleanups, { entries: ENTRIES });
      await reader(world, "client-a", path);
      const key = await keyOf(world, "client-a", path);
      world.connections.disconnect(PERSON, "client-a");
      const third = await world.signIn("client-c", path);
      await startsWithoutApprovals(third, path);
      expect(await keyOf(world, "client-c", path)).not.toBe(key);
    }, TIMEOUT_MS);

    test("an MCP app connected again after a disconnect starts without approvals, also when it never called in between", async () => {
      const world = await createWorld(cleanups, { entries: ENTRIES });
      await reader(world, "client-a", path);
      const key = await keyOf(world, "client-a", path);
      const use = await holder(world, "client-a", path);
      expect((await use()).ok).toBe(true);
      world.connections.disconnect(PERSON, "client-a");
      const again = await world.signIn("client-a", path);
      await startsWithoutApprovals(again, path);
      expect(await keyOf(world, "client-a", path)).not.toBe(key);
      await retired(world, path, use);
      // The new connection is approved like any other.
      await world.approve((await again.connect()).approvalUrl);
      expect((await again.connect()).connected).toBe(true);
    }, TIMEOUT_MS);

    test("approvals stay after a restart, after signing out everywhere and signing in again, and when approved again", async () => {
      const world = await createWorld(cleanups, { entries: ENTRIES });
      const first = await reader(world, "client-a", path);
      const key = await keyOf(world, "client-a", path);
      await world.restart();
      await reads(await world.session(first.token, path), path);
      world.connections.endConnections(PERSON);
      world.advance(31_000);
      await world.store(path).reviewConnections();
      const again = await world.signIn("client-a", path);
      await reads(again, path);
      expect(await keyOf(world, "client-a", path)).toBe(key);
      expect(await closedIn(world, path)).toEqual([]);
    }, TIMEOUT_MS);

    test("a tenant of an earlier version is closed at startup and used by nobody", async () => {
      const world = await createWorld(cleanups, { entries: ENTRIES });
      const first = await reader(world, "client-a", path);
      const use = await holder(world, "client-a", path);
      const oldLink = (await (await world.signIn("client-x", path)).connect()).approvalUrl as string;
      await rm((await world.tenant("client-x", path))!, { recursive: true });
      await world.stop();
      const earlier = await toEarlierLayout(world, "client-a", path);
      const key = JSON.parse(await readFile(join(earlier, ".tinycloud/profiles/agent/key.json"), "utf8")) as { x: string };
      await world.start();
      // The server answers at once, whatever is left to close.
      const again = await world.session(first.token, path);
      await startsWithoutApprovals(again, path);
      expect(await keyOf(world, "client-a", path)).not.toBe(key.x);
      expect((await world.request(oldLink)).status).toBe(400);
      // Only the background move is asynchronous. Do not wait for node retirement or trigger another sweep.
      const tenants = join(stateOf(world.stateDir, path), "tenants");
      const legacyName = earlier.split("/").at(-1)!;
      const deadline = Date.now() + 10_000;
      let active = await readdir(tenants);
      while (active.includes(legacyName) && Date.now() < deadline) {
        await Bun.sleep(25);
        active = await readdir(tenants);
      }
      expect(active).not.toContain(legacyName);
      await retired(world, path, use);
      // Closing it touched nothing of the person's.
      await world.approve((await again.connect()).approvalUrl);
      const asked = await read(again, path);
      await world.approve(asked.approval.url);
      await reads(again, path);
    }, TIMEOUT_MS);

    test("a restart in the middle of closing finishes it and harms nothing", async () => {
      const world = await createWorld(cleanups, { entries: ENTRIES });
      const kept = await reader(world, "client-b", path);
      const gone = await reader(world, "client-a", path);
      const use = await holder(world, "client-a", path);
      await world.stop();
      const earlier = await toEarlierLayout(world, "client-a", path);
      const parent = stateOf(world.stateDir, path);
      const name = earlier.split("/").at(-1)!;
      const at = String(Date.now());
      // Stopped at each step: before the move, after it, after the node's fence, and after the key went.
      const fenced = `${"b".repeat(64)}.${at}.0000000b`;
      const keyless = `${"c".repeat(64)}.${at}.0000000c`;
      await mkdir(join(parent, "closed-tenants"), { recursive: true });
      await cp(earlier, join(parent, "closed-tenants", `${name}.${at}.0000000a`), { recursive: true });
      for (const step of [fenced, keyless]) {
        await cp(earlier, join(parent, "closed-tenants", step), { recursive: true });
        await writeFile(join(parent, "closed-tenants", step, ".tinycloud/retiring"), "true\n");
      }
      await rm(join(parent, "closed-tenants", keyless, ".tinycloud/profiles/agent/key.json"));
      await world.start();
      await startsWithoutApprovals(await world.session(gone.token, path), path);
      await reads(await world.session(kept.token, path), path);
      await retired(world, path, use);
      expect(await closedIn(world, path)).not.toContain(keyless);
      await world.restart();
      await reads(await world.session(kept.token, path), path);
    }, TIMEOUT_MS);
  });
}

test("a token that names no client, or two, is refused", async () => {
  const world = await createWorld(cleanups);
  const sid = world.connections.connect(PERSON, "client-a");
  for (const claims of [{ azp: undefined }, { azp: "" }, { azp: undefined, client_id: "client-a" }, { azp: "client-a", client_id: "client-b" }]) {
    const response = await world.request("https://mcp.test/mcp", {
      method: "POST", headers: { authorization: `Bearer ${await world.token("client-a", "/mcp", { sid, ...claims })}` }, body: "{}",
    });
    expect(response.status, JSON.stringify(claims)).toBe(401);
  }
  expect(await readdir(join(world.stateDir, "tenants")).catch(() => [])).toEqual([]);
}, TIMEOUT_MS);

test("no failed or malformed answer from OpenKey ends an approval", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const path = "/mcp";
  const session = await reader(world, "client-a", path);
  const root = (await world.tenant("client-a", path))!;
  const before = await readFile(join(root, ".tinycloud/profiles/agent/key.json"), "utf8");
  const json = (body: unknown, status = 200) => () => Response.json(body, { status });
  const text = (body: string, type: string, status = 200) => () => new Response(body, { status, headers: { "content-type": type } });
  const answers: Record<string, () => Response | Promise<Response>> = {
    "network error": () => { throw new TypeError("fetch failed"); },
    timeout: () => { throw new DOMException("timed out", "TimeoutError"); },
    "400": json({ error: "invalid_request" }, 400),
    "401": json({ error: "invalid_client" }, 401),
    "403": json({ error: "access_denied" }, 403),
    "429": json({ error: "too_many_requests" }, 429),
    "500": json({ consent: null, active: false }, 500),
    "503": json({ error: "temporarily_unavailable" }, 503),
    "404 page": text("<html>Not found</html>", "text/html", 404),
    "404 other JSON": json({ error: "not_found" }, 404),
    "404 with more": json({ error: "Not found", consent: null, active: false }, 404),
    "404 text": text('{"error":"Not found"}', "text/plain", 404),
    "204": () => new Response(null, { status: 204 }),
    empty: text("", "application/json"),
    "cut short": text('{"consent":null,"active":fal', "application/json"),
    "a page": text('{"consent":null,"active":false}', "text/html"),
    "null": json(null),
    list: json([]),
    "no consent field": json({ active: false }),
    "no active field": json({ consent: null }),
    "active without consent": json({ consent: null, active: true }),
    "empty consent": json({ consent: "", active: true }),
    "number consent": json({ consent: 1, active: true }),
    "long consent": json({ consent: "x".repeat(257), active: true }),
    "text active": json({ consent: null, active: "false" }),
    "too large": json({ consent: null, active: false, filler: "x".repeat(5_000) }),
  };
  for (const [name, answer] of Object.entries(answers)) {
    world.connections.connectionAnswer = "route";
    world.advance(31_000);
    await reads(session, path);
    world.connections.connectionAnswer = answer;
    await world.store(path).reviewConnections();
    expect((await world.sessionKey(path, { client_id: "client-a" })).status, name).toBe(503);
    // For a minute after OpenKey's last answer a token still works; after that the call is to be repeated.
    world.advance(31_000);
    await reads(session, path);
    world.advance(31_000);
    const refused = await world.request("https://mcp.test/mcp", {
      method: "POST", headers: { authorization: `Bearer ${session.token}` }, body: "{}",
    });
    expect(refused.status, name).toBe(500);
    // A token not seen before is not let in on an earlier token's answer.
    const other = await world.token("client-a", path, { sid: world.connections.connect(PERSON, "client-a"), jti: name });
    expect((await world.request("https://mcp.test/mcp", {
      method: "POST", headers: { authorization: `Bearer ${other}` }, body: "{}",
    })).status, name).toBe(500);
  }
  world.connections.connectionAnswer = "route";
  world.advance(31_000);
  await reads(session, path);
  expect(await readFile(join(root, ".tinycloud/profiles/agent/key.json"), "utf8")).toBe(before);
  expect(await closedIn(world, path)).toEqual([]);
}, TIMEOUT_MS);

test("a missing connection route pauses calls without closing approvals", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const path = "/mcp";
  const first = await reader(world, "client-a", path);
  const key = () => world.sessionKey(path, { client_id: "client-a" });
  const { sessionDid } = await (await key()).json() as { sessionDid: string };
  const call = (token: string) => world.request("https://mcp.test/mcp", {
    method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}",
  });
  const fresh = await world.token("client-a", path, { sid: world.connections.connect(PERSON, "client-a") });
  world.connections.connectionAnswer = "missing";
  await world.store(path).reviewConnections();
  expect((await key()).status).toBe(503);
  expect((await world.sessionKey(path, { client_id: "client-b" })).status).toBe(503);
  expect(await world.tenant("client-b", path)).toBeUndefined();
  world.advance(31_000);
  expect((await call(fresh)).status).toBe(500);
  await reads(first, path);
  world.advance(30_000);
  expect((await call(first.token)).status).toBe(500);
  expect(await world.store(path).sweepClosedTenants()).toBe(0);
  world.connections.connectionAnswer = "route";
  world.advance(5_001);
  await reads(first, path);
  expect(await (await key()).json()).toMatchObject({ sessionDid });
  expect(await closedIn(world, path)).toEqual([]);
}, TIMEOUT_MS);

test("a secret kept in any space asks for one hour, without renewal, and names its key", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const session = await connected(world, "client-a", "/mcp");
  const { owner } = world.node;
  if (owner !== undefined) {
    await owner.ensureEncryptionNetwork();
    for (const space of ["secrets", "applications"]) {
      const id = await owner.ensureOwnedSpaceHosted(space);
      const put = await owner.secretsForSpace(id).put("API_KEY", `value-in-${space}`, { namedKey: true });
      expect(put.ok, JSON.stringify(put)).toBe(true);
    }
  }
  for (const space of [undefined, "applications", "default"]) {
    const asked = await session.call("get_secret", { name: "API_KEY", ...(space === undefined ? {} : { space }) });
    expect(asked.status, JSON.stringify(asked)).toBe("authority_required");
    const opened = await world.request(asked.approval.url, { redirect: "manual" });
    const { request } = await world.approvals.requestFor(opened.headers.get("location")!);
    expect(request.grantLifetimeSeconds).toBe(3_600);
    expect(request.renewal).toBeUndefined();
    expect(request.purpose).toBeUndefined();
    expect(request.permissions.map((entry) => entry.service).sort()).toEqual(["tinycloud.encryption", "tinycloud.kv"]);
    expect(request.permissions.find((entry) => entry.service === "tinycloud.encryption")).toMatchObject({
      space: "encryption", path: expect.stringContaining("/secrets/api_key"), actions: ["tinycloud.encryption/decrypt"],
    });
  }
  if (owner === undefined) return;
  // On a real node the one approval opens the secret for this MCP app, and for no other.
  const other = await connected(world, "client-b", "/mcp");
  for (const space of [undefined, "applications"]) {
    const args = { name: "API_KEY", ...(space === undefined ? {} : { space }) };
    await world.approve((await session.call("get_secret", args)).approval.url);
    expect(await session.call("get_secret", args)).toMatchObject({ status: "ok", output: { value: `value-in-${space ?? "secrets"}` } });
    const refused = await other.call("get_secret", args);
    expect(refused.status).toBe("authority_required");
    expect(JSON.stringify(refused)).not.toContain("value-in-");
  }
}, TIMEOUT_MS);

test.skipIf(nodeBinary === undefined)("the node under test is the configured one", async () => {
  const world = await createWorld(cleanups);
  const { version } = await (await fetch(`${world.node.host}/version`)).json() as { version: string };
  expect(version).toBe(process.env.TC_MCP_TEST_NODE_VERSION ?? version);
}, TIMEOUT_MS);
