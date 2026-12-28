/** Change notices at `/mcp` belong to one connected MCP app and end with its connection, however they are delivered. */
import { afterEach, expect, test } from "bun:test";

import { fromJsonSchema } from "@modelcontextprotocol/client";
import { InMemoryWebhookSubscriptionStore } from "@modelcontextprotocol/server/ext/events";
import { EventsClientExtension, generateWebhookSecret, verifyWebhookRequest } from "@modelcontextprotocol/client/ext/events";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/client/validators/ajv";

import { TINYCLOUD_EVENT_NAMES, type TinyCloudEventName } from "./events.js";
import { createWorld, PERSON } from "./test-support/mcp-apps-world.js";

/** A whole server and node per test; generous for a busy machine. */
const TIMEOUT_MS = 300_000;
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const CHECK_MS = 50;
/** Real time on purpose: several of the server's own checks pass in it, and none may send. */
const QUIET_MS = 1_500;
const DAY_MS = 86_400_000;
const FEED = "xyz.tinycloud.feed/responses/";
const anything = fromJsonSchema<Record<string, unknown>>({ type: "object" }, new AjvJsonSchemaValidator());
const ARGUMENTS: Record<TinyCloudEventName, Record<string, unknown>> = {
  "tinycloud.record.changed": { space: "applications", prefix: "notes/" },
  "tinycloud.feed.responded": {},
  "tinycloud.grant.expiring": { withinHours: 48 },
};
const MODES = ["webhook", "push", "poll"] as const;
type Way = `${TinyCloudEventName} by ${(typeof MODES)[number]}`;
const WAYS = TINYCLOUD_EVENT_NAMES.flatMap((name) => MODES.map((mode): Way => `${name} by ${mode}`));

/** One MCP app with every subscription it can have. */
interface Watcher {
  readonly token: string;
  /** What reached it, by way. */
  readonly told: Map<Way, number>;
  /** Ways whose stream or poll loop the server has ended. */
  readonly ended: Set<Way>;
  /** Every body posted to its webhook after the endpoint's verification. */
  readonly posted: string[];
}

async function eventsWorld() {
  const secrets = new Map<string, string>();
  const watchers = new Map<string, Watcher>();
  let ahead = 0;
  const world = await createWorld(cleanups, {
    entries: { "notes/one": { n: 1 }, [`${FEED}card-0`]: { choice: "yes" } },
    config: {
      events: {
        trustedOrigins: ["https://webhook.test"], checkIntervalMs: CHECK_MS, defaultNextPollMs: CHECK_MS,
        now: () => Date.now() + ahead,
        webhookSender: async ({ url, headers, body }) => {
          const clientId = new URL(url).pathname.slice(1);
          const secret = secrets.get(clientId)!;
          const verified = await verifyWebhookRequest(new Request(url, { method: "POST", headers: { ...headers }, body }), {
            forSubscription: () => [secret], pending: () => [secret],
          });
          if (verified.kind === "verification" || verified.kind === "rejected") {
            return { status: verified.response.status, body: await verified.response.text() };
          }
          const watcher = watchers.get(clientId)!;
          watcher.posted.push(body);
          if (verified.kind === "event") count(watcher, `${verified.event.name as TinyCloudEventName} by webhook`);
          return { status: 204, body: "" };
        },
      },
    },
  });
  const count = (watcher: Watcher, way: Way) => watcher.told.set(way, (watcher.told.get(way) ?? 0) + 1);
  /** Subscribe to every event in every mode with this token. */
  const subscribe = async (clientId: string, token: string, approve: boolean): Promise<Watcher> => {
    const events = new EventsClientExtension({ pollIntervalFloorMs: CHECK_MS });
    const session = await world.session(token, "/mcp", events);
    if (approve) {
      await world.approve((await session.connect()).approvalUrl);
      const scope = await session.call("request_read_scope", { space: "applications", kvPrefixes: ["notes/", FEED] });
      await world.approve(scope.approval.url);
    }
    const watcher: Watcher = { token, told: new Map(), ended: new Set(), posted: [] };
    watchers.set(clientId, watcher);
    secrets.set(clientId, generateWebhookSecret());
    for (const name of TINYCLOUD_EVENT_NAMES) {
      await session.client.request({
        method: "events/subscribe" as never,
        params: { name, arguments: ARGUMENTS[name], delivery: { mode: "webhook", url: `https://webhook.test/${clientId}`, secret: secrets.get(clientId) } },
      }, anything);
      for (const mode of ["push", "poll"] as const) {
        const way: Way = `${name} by ${mode}`;
        const subscription = await events.subscribe({ name, arguments: ARGUMENTS[name], delivery: mode });
        void (async () => {
          for await (const _event of subscription) count(watcher, way);
        })().catch(() => undefined).finally(() => watcher.ended.add(way));
      }
    }
    return watcher;
  };
  const connect = async (clientId: string) =>
    subscribe(clientId, await world.token(clientId, "/mcp", { sid: world.connections.connect(PERSON, clientId) }), true);
  let changes = 0;
  /** Change a record and answer a Feed card; with `expiring`, approvals come within the asked hours of their end too. */
  const change = async (expiring = false) => {
    changes++;
    const entries: Record<string, unknown> = { "notes/one": { n: 1 }, [`${FEED}card-0`]: { choice: "yes" } };
    for (let index = 1; index <= changes; index++) {
      entries[`notes/n${index}`] = { n: index };
      entries[`${FEED}card-${index}`] = { choice: "yes" };
    }
    await world.node.put(entries);
    if (expiring) ahead = 29 * DAY_MS;
  };
  return { world, connect, subscribe, change, advanceEvents: (ms: number) => { ahead += ms; } };
}

async function until(condition: () => boolean, what: () => string): Promise<void> {
  for (let tries = 0; tries < 1_200 && !condition(); tries++) await Bun.sleep(25);
  expect(condition(), what()).toBe(true);
}

const toldBy = (watcher: Watcher, ways: readonly Way[]) =>
  until(() => ways.every((way) => (watcher.told.get(way) ?? 0) > 0), () => `told: ${[...watcher.told.keys()].join(", ")}`);

test("every notice goes to connected MCP apps only", async () => {
  const { world, connect, subscribe, change } = await eventsWorld();
  const [first, second] = [await connect("client-a"), await connect("client-b")];
  const changing = WAYS.filter((way) => !way.startsWith("tinycloud.grant.expiring"));
  await change();
  await toldBy(first, changing);
  await toldBy(second, changing);
  // Each change is one notice per way; let both finish before counting.
  await Bun.sleep(QUIET_MS);

  world.connections.disconnect(PERSON, "client-a");
  const before = { told: new Map(first.told), posted: first.posted.length };
  second.told.clear();
  await change(true);
  await toldBy(second, WAYS);
  await until(() => first.ended.size === 6, () => `ended: ${[...first.ended].join(", ")}`);
  await Bun.sleep(QUIET_MS);
  expect(first.told).toEqual(before.told);
  // Nothing at all is posted any more, not even that the subscription ended.
  expect(first.posted).toHaveLength(before.posted);
  expect(second.ended.size).toBe(0);

  // The server starts again: no webhook subscription outlives it, and only a connected MCP app can ask anew.
  await world.restart();
  const posted = second.posted.length;
  await change();
  await Bun.sleep(QUIET_MS);
  expect(first.told).toEqual(before.told);
  expect(first.posted).toHaveLength(before.posted);
  expect(second.posted).toHaveLength(posted);
  await expect(subscribe("client-a", first.token, false)).rejects.toThrow();
  const again = await subscribe("client-b", second.token, false);
  await change();
  await toldBy(again, changing);

  // Connected again, the first one starts over; no earlier subscription comes back.
  await world.signIn("client-a", "/mcp");
  await change();
  await Bun.sleep(QUIET_MS);
  expect(first.told).toEqual(before.told);
  expect(first.posted).toHaveLength(before.posted);
}, TIMEOUT_MS);

test("open streams close when the MCP app is disconnected, also when nothing changes and when it connects again at once", async () => {
  const { world, connect, advanceEvents } = await eventsWorld();
  const watcher = await connect("client-a");
  const other = await connect("client-b");
  const list = await world.request("https://mcp.test/mcp", listen(watcher.token));
  expect(list.headers.get("content-type")).toContain("text/event-stream");
  let listEnded = false;
  void list.text().then(() => { listEnded = true; });
  world.connections.disconnect(PERSON, "client-a");
  // Without a change the connection is asked about once a minute.
  advanceEvents(61_000);
  await until(() => watcher.ended.size === 6, () => `ended: ${[...watcher.ended].join(", ")}`);
  await until(() => listEnded, () => "the disconnected list stream");
  // Coming back starts with no responses or subscriptions from that generation.
  await Bun.sleep(1_100);
  const again = await world.signIn("client-a", "/mcp");
  expect((await again.connect()).connected).toBe(false);
  expect(other.ended.size).toBe(0);
}, TIMEOUT_MS);

test("same-consent sessions keep independent notices until their sign-in or their shared consent ends", async () => {
  const webhookStore = new InMemoryWebhookSubscriptionStore();
  const secret = generateWebhookSecret();
  let ahead = 0;
  const world = await createWorld(cleanups, { config: { events: {
    webhookStore, trustedOrigins: ["https://webhook.test"], checkIntervalMs: CHECK_MS, now: () => Date.now() + ahead,
    webhookSender: async ({ url, headers, body }) => {
      const result = await verifyWebhookRequest(new Request(url, { method: "POST", headers, body }), {
        forSubscription: () => [secret], pending: () => [secret],
      });
      return result.kind === "verification" || result.kind === "rejected" ?
        { status: result.response.status, body: await result.response.text() } : { status: 204, body: "" };
    },
  } } });
  const session = async () => {
    const sid = world.connections.connect(PERSON, "events");
    return { sid, ...await world.session(await world.token("events", "/mcp", { sid }), "/mcp", new EventsClientExtension()) };
  };
  const first = await session();
  await world.approve((await first.connect()).approvalUrl);
  expect((await first.connect()).connected).toBe(true);
  const name = "tinycloud.grant.expiring";
  const poll = (client: typeof first.client) => client.request({ method: "events/poll" as never, params: { name } }, anything);
  const baseline = await poll(first.client);
  const subscribe = (client: typeof first.client) => client.request({
    method: "events/subscribe" as never, params: { name, delivery: { mode: "webhook", url: "https://webhook.test/", secret } },
  }, anything);
  const webhook = await subscribe(first.client);
  expect(await webhookStore.get(String(webhook.id))).toBeDefined();
  const closed = new Set<string>();
  const watchStream = async ({ token, sid }: typeof first) => {
    const stream = await world.request("https://mcp.test/mcp", listen(token));
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    void stream.text().then(() => closed.add(sid));
  };
  await watchStream(first);

  const second = await session();
  expect((await second.connect()).connected).toBe(true);
  const secondPoll = await poll(second.client);
  expect(secondPoll.events).toEqual([]);
  expect(secondPoll.cursor).not.toBe(baseline.cursor);
  const secondWebhook = await subscribe(second.client);
  expect(secondWebhook.id).not.toBe(webhook.id);
  await watchStream(second);
  expect(await webhookStore.get(String(webhook.id))).toBeDefined();
  expect(closed.size).toBe(0);

  const connections = world.connections.rows.connections;
  connections.splice(connections.findIndex(({ sessionId }) => sessionId === first.sid), 1);
  ahead += 61_000;
  await until(() => closed.has(first.sid), () => "first stream did not end after sign-out");
  expect(closed.has(second.sid)).toBe(false);
  expect(await webhookStore.get(String(webhook.id))).toBeUndefined();
  expect(await webhookStore.get(String(secondWebhook.id))).toBeDefined();

  const expiring = await session();
  const expiringWebhook = await subscribe(expiring.client);
  await watchStream(expiring);
  const index = connections.findIndex(({ sessionId }) => sessionId === expiring.sid);
  connections[index] = { ...connections[index]!, expiresAt: new Date(0) };
  ahead += 61_000;
  await until(() => closed.has(expiring.sid), () => "expired session stream did not end");
  expect(await webhookStore.get(String(expiringWebhook.id))).toBeUndefined();
  expect(closed.has(second.sid)).toBe(false);
  expect(await webhookStore.get(String(secondWebhook.id))).toBeDefined();

  // A consent change observed by the second session also closes its sibling's stream.
  const third = await session();
  await watchStream(third);
  world.connections.disconnect(PERSON, "events");
  world.connections.connect(PERSON, "events");
  ahead += 61_000;
  await until(() => closed.has(second.sid) && closed.has(third.sid), () => "old consent streams did not end");
  expect(await webhookStore.get(String(secondWebhook.id))).toBeUndefined();
}, 20_000);

/** The protocol's own stream for list changes. The server publishes none, so it only stays open. */
function listen(token: string): RequestInit {
  return {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28", "mcp-method": "subscriptions/listen",
    },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "subscriptions/listen",
      params: {
        notifications: { toolsListChanged: true },
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2026-07-28",
          "io.modelcontextprotocol/clientInfo": { name: "listen-test", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  };
}

test("the assistants' addresses offer no notices, and no address offers a standing GET stream", async () => {
  const world = await createWorld(cleanups);
  for (const path of ["/chatgpt/mcp", "/claude/mcp", "/grok/mcp", "/muse/mcp"]) {
    const session = await world.signIn("client-a", path);
    for (const method of ["events/list", "events/subscribe", "events/poll", "events/stream"]) {
      await expect(session.client.request({ method: method as never, params: {} }, anything), `${path} ${method}`).rejects.toThrow(/Method not found/);
    }
  }
  for (const path of ["/mcp", "/claude/mcp"]) {
    const { token } = await world.signIn("client-b", path);
    const response = await world.request(`https://mcp.test${path}`, { headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" } });
    expect(response.status).toBe(405);
  }
}, TIMEOUT_MS);

test("signing out everywhere ends the notices and keeps the approvals", async () => {
  const { world, connect, change } = await eventsWorld();
  const watcher = await connect("client-a");
  world.connections.endConnections(PERSON);
  await change(true);
  await until(() => watcher.ended.size === 6, () => `ended: ${[...watcher.ended].join(", ")}`);
  await Bun.sleep(QUIET_MS);
  expect(watcher.told.size).toBe(0);
  expect(watcher.posted).toEqual([]);
  expect((await (await world.signIn("client-a", "/mcp")).connect()).connected).toBe(true);
}, TIMEOUT_MS);

test("notices wait while OpenKey does not answer, and are sent once it does", async () => {
  const { world, connect, change } = await eventsWorld();
  const watcher = await connect("client-a");
  const byWebhook = WAYS.filter((way) => way.endsWith("webhook"));
  for (const outage of ["missing", () => Response.json({ error: "temporarily_unavailable" }, { status: 503 })] as const) {
    world.connections.connectionAnswer = outage;
    await change(true);
    await Bun.sleep(QUIET_MS);
    expect(watcher.told.size).toBe(0);
    expect(watcher.posted).toEqual([]);
    expect(watcher.ended.size).toBe(0);
  }
  world.connections.connectionAnswer = "route";
  await toldBy(watcher, byWebhook);
}, TIMEOUT_MS);
