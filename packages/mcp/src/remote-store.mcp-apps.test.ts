/** Connected MCP apps in the tenant store: whose tenant is whose, and how one is closed. */
import "../../operations/test-support/test-bootstrap.mjs";
import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createMcpAppConnectionChecker, type McpAppConnectionAnswer } from "./mcp-app-connection.js";
import { RemoteTenantStore, type ConnectedMcpApp, type RemoteStoreConfig } from "./remote-store.js";
import { tenantFence } from "./tenant-fence.js";
import { appOf } from "./test-support/mcp-app.js";
import { LINKS_API_ORIGIN, OPENKEY_API_ORIGIN, OPENKEY_ORIGIN } from "./test-support/openkey-approval.js";
import { installMcpRegistryFixture, resetMcpRegistryFixture } from "./test-support/registry-fixture.mjs";

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  resetMcpRegistryFixture();
});

const APP = appOf("person-1", "client-a");
const NONE = { consent: null, active: false } as const;
const sweep = RemoteTenantStore.prototype.sweepClosedTenants;

/** A node that answers `/session/retire` with `status`, and counts the requests. */
function retireNode(status = 200, answer?: () => Response | Promise<Response>) {
  const state = { status, retires: 0, origin: "" };
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/info") return Response.json({ nodeId: "did:key:z6MkjHi79SMX4doJyo2w7jDTM6Fa7iX6EVZWXNbJ6RzBm3Wi" });
      if (pathname !== "/session/retire") return new Response(null, { status: 404 });
      state.retires++;
      return answer?.() ?? (state.status === 200 ? Response.json({ recorded: true }) : new Response("no", {
        status: state.status, headers: state.status === 429 ? { "Retry-After": "0" } : {},
      }));
    },
  });
  cleanups.push(() => server.stop(true));
  state.origin = server.url.origin;
  installMcpRegistryFixture(state.origin);
  return state;
}

async function open(options: {
  readonly node?: { origin: string };
  readonly stateDir?: string;
  readonly retireStateDir?: string;
  readonly retireSpacingMs?: number;
  readonly automaticClosing?: boolean;
  readonly allowPrivateNodeHosts?: boolean;
  readonly ask?: (app: ConnectedMcpApp) => McpAppConnectionAnswer | Promise<McpAppConnectionAnswer>;
  readonly beforeKeyRetired?: RemoteStoreConfig["beforeKeyRetired"];
} = {}) {
  const stateDir = options.stateDir ?? await mkdtemp(join(tmpdir(), "mcp-apps-store-"));
  if (options.stateDir === undefined) cleanups.push(() => rm(stateDir, { recursive: true, force: true }));
  const asked: ConnectedMcpApp[] = [];
  const answer = { ask: options.ask ?? (() => ({ consent: "value-1", active: true })) };
  const config: RemoteStoreConfig = {
    stateDir, stateSecret: "test-secret-that-is-at-least-thirty-two-bytes", publicUrl: new URL("https://mcp.test/mcp"),
    nodeHost: options.node?.origin ?? "http://127.0.0.1:9", openkeyHost: OPENKEY_ORIGIN, openkeyApiHost: OPENKEY_API_ORIGIN,
    linksApiOrigin: LINKS_API_ORIGIN, approvalTtlSeconds: 300, delegationExpiry: "30d", retireSpacingMs: options.retireSpacingMs ?? 0,
    ...(options.retireStateDir === undefined ? {} : { retireStateDir: options.retireStateDir }),
    ...(options.allowPrivateNodeHosts === undefined ? {} : { allowPrivateNodeHosts: options.allowPrivateNodeHosts }),
    ...(options.beforeKeyRetired === undefined ? {} : { beforeKeyRetired: options.beforeKeyRetired }),
    mcpAppConnection: {
      ask: async (subject, clientId) => {
        asked.push({ subject, clientId });
        return answer.ask({ subject, clientId });
      },
    },
  };
  // The store closes what an earlier start left as soon as it is made; tests say when.
  if (!options.automaticClosing) {
    const held = spyOn(RemoteTenantStore.prototype, "sweepClosedTenants").mockResolvedValue(0);
    cleanups.push(() => held.mockRestore());
  }
  const store = new RemoteTenantStore(config);
  cleanups.push(() => store.close());
  return { store, stateDir, asked, answer, sweepClosed: () => sweep.call(store) };
}

/** Give a tenant a stored grant. The store looks at the file, not at what it grants. */
async function approved(store: RemoteTenantStore, app: ConnectedMcpApp): Promise<string> {
  const root = await store.initializeTenant(app);
  await writeFile(join(root, ".tinycloud/profiles/agent/additional-delegations.json"), "[]");
  return root;
}

const names = (directory: string) => readdir(directory).catch(() => [] as string[]);
const connectionFile = (root: string) => join(root, ".tinycloud/connection.json");

test("every connected MCP app has a tenant of its own, and one person's tenants share a prefix", async () => {
  const { store } = await open();
  const apps = [
    APP, appOf("person-1", "client-b"), appOf("person-2", "client-a"),
    // Neither field can stand in for the other.
    appOf("person-1\",\"client-a", "x"), appOf("person-1", "client-a\",\"x"), appOf("person-1client-a", "x"),
  ];
  const roots = apps.map((app) => store.tenantStateRoot(app));
  expect(new Set(roots).size).toBe(apps.length);
  const [person] = store.tenantNamePrefixes("person-1");
  expect(roots.map((root) => root.split("/").at(-1)!.startsWith(person!))).toEqual([true, true, false, false, true, false]);
  for (const app of [appOf("", "client-a"), appOf("person-1", "")]) expect(() => store.tenantStateRoot(app)).toThrow();
});

test("stored, read again after a restart and asked about in the background, both IDs reach OpenKey unchanged", async () => {
  const apps = [
    // As OpenKey makes them, and the same in other letter case.
    appOf("Vk3pQz-Xy_7Ab", "ok_9f8e7d6c5b4a"), appOf("vk3pqz-xy_7ab", "ok_9f8e7d6c5b4a"), appOf("Vk3pQz-Xy_7Ab", "OK_9F8E7D6C5B4A"),
    appOf("Vk3pQz-Xy_7Ab", "https://Client.example:8443/~app/metadata.json?v=1&env=Prod"),
    appOf("Vk3pQz-Xy_7Ab", `https://client.example/${"Long-".repeat(400)}`),
    // Never cleaned up either.
    appOf("person+1@example.test", "a+b"), appOf(" person ", "100%"), appOf("a&b=c", "%2B"), appOf("雪", "x y#f"),
  ];
  const sent: string[] = [];
  const checker = createMcpAppConnectionChecker({
    endpoint: "https://openkey.test/api/oauth/resource/mcp-connection", clientId: "server", clientSecret: "secret", authMethod: "basic",
    fetch: Object.assign(async (_input: string | URL | Request, init?: RequestInit) => {
      sent.push(String(init?.body));
      return Response.json({ consent: "value-1", active: true });
    }, { preconnect: globalThis.fetch.preconnect }),
  });
  const ask = ({ subject, clientId }: ConnectedMcpApp) => checker.ask(subject, clientId);
  const first = await open({ ask });
  const directories: string[] = [];
  for (const app of apps) {
    expect(await first.store.admitMcpApp(app, "token")).toBe("admitted");
    directories.push(await approved(first.store, app));
  }
  expect(new Set(directories).size).toBe(apps.length);
  await first.store.close();
  sent.length = 0;
  const second = await open({ stateDir: first.stateDir, ask });
  await second.store.reviewConnections();
  const expected = apps.map(({ subject, clientId }) => `sub=${formEncoded(subject)}&app_client_id=${formEncoded(clientId)}`);
  expect(sent.sort()).toEqual(expected.sort());
  expect(apps.map((app) => second.store.tenantStateRoot(app))).toEqual(directories);
});

/** `application/x-www-form-urlencoded`, spelled out so the test does not lean on the encoder under test. */
function formEncoded(value: string): string {
  return [...Buffer.from(value)].map((byte) => {
    const character = String.fromCharCode(byte);
    return character === " " ? "+" : /[A-Za-z0-9*\-._]/.test(character) ? character : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }).join("");
}

test("an MCP app whose ID OpenKey does not take works on its token's status, and keeps nothing it had under a value", async () => {
  const { store, asked, answer } = await open({ ask: () => "refused" });
  expect(await store.admitMcpApp(APP, "token-1")).toBe("admitted");
  const { sessionDid } = await store.prepareOAuthBootstrap(APP);
  await approved(store, APP);
  expect(await store.admitMcpApp(APP, "token-2")).toBe("admitted");
  expect((await store.prepareOAuthBootstrap(APP)).sessionDid).toBe(sessionDid);
  expect(await store.mcpAppMayBeNotified(APP)).toBe("unknown");
  // Once OpenKey answered for it, a refusal is no answer.
  answer.ask = () => ({ consent: "value-1", active: true });
  expect(await store.admitMcpApp(APP, "token-3")).toBe("admitted");
  expect((await store.prepareOAuthBootstrap(APP)).sessionDid).not.toBe(sessionDid);
  answer.ask = () => "refused";
  expect(await store.admitMcpApp(APP, "token-4")).toBe("unavailable");
  await expect(store.prepareOAuthBootstrap(APP)).rejects.toThrow();
  expect(asked.every((app) => app.subject === APP.subject && app.clientId === APP.clientId)).toBe(true);
});

test("a damaged or foreign stored record leads to no question and ends nothing", async () => {
  const { store, asked, answer, stateDir } = await open();
  await store.admitMcpApp(APP, "token");
  const root = await approved(store, APP);
  const record = JSON.parse(await readFile(connectionFile(root), "utf8")) as Record<string, unknown>;
  answer.ask = () => NONE;
  const without = (name: string) => JSON.stringify({ ...record, [name]: undefined });
  for (const damaged of [
    "", "{", "null", "[]", "{}", without("subject"), without("clientId"), without("version"),
    JSON.stringify({ ...record, subject: "person-2" }), JSON.stringify({ ...record, clientId: "client-a " }),
    JSON.stringify({ ...record, consent: 7 }), JSON.stringify({ ...record, clientId: "" }),
  ]) {
    await writeFile(connectionFile(root), damaged);
    asked.length = 0;
    await store.reviewConnections();
    expect(asked, damaged).toEqual([]);
    expect(await names(join(stateDir, "tenants")), damaged).toEqual([root.split("/").at(-1)!]);
  }
  await rm(connectionFile(root));
  await store.reviewConnections();
  expect(asked).toEqual([]);
  // Whole again, OpenKey is asked and its answer counts.
  await writeFile(connectionFile(root), JSON.stringify(record));
  await store.reviewConnections();
  expect(asked).toEqual([APP]);
  expect(await names(join(stateDir, "tenants"))).toEqual([]);
});

test("a question OpenKey refuses for one MCP app does not keep the round from the others", async () => {
  const { store, stateDir, answer } = await open();
  const [refused, ended] = [APP, appOf("person-1", "client-b")];
  for (const app of [refused, ended]) {
    await store.admitMcpApp(app, "token");
    await approved(store, app);
  }
  answer.ask = ({ clientId }) => clientId === "client-a" ? "refused" : NONE;
  await store.reviewConnections();
  expect(await names(join(stateDir, "tenants"))).toEqual([store.tenantStateRoot(refused).split("/").at(-1)!]);
  // No answer at all ends the round after one question.
  await approved(store, appOf("person-1", "client-c"));
  answer.ask = () => "unavailable";
  const { length } = (await names(join(stateDir, "tenants")));
  await store.reviewConnections();
  expect(await names(join(stateDir, "tenants"))).toHaveLength(length);
});

test("an MCP app OpenKey answered for and now refuses is logged once a day, and leaves by the idle sweep", async () => {
  const node = retireNode();
  const { store, stateDir, answer, asked } = await open({ node });
  await store.admitMcpApp(APP, "token");
  const root = await approved(store, APP);
  const lines: string[] = [];
  const write = spyOn(process.stderr, "write").mockImplementation((chunk) => lines.push(String(chunk)) > 0);
  cleanups.push(() => write.mockRestore());
  const refusals = () => lines.filter((line) => line.includes("connection check refused"));
  answer.ask = () => "refused";
  const clock = performance.now.bind(performance);
  let ahead = 0;
  const ticking = spyOn(performance, "now").mockImplementation(() => clock() + ahead);
  cleanups.push(() => ticking.mockRestore());
  for (let round = 0; round < 3; round++) await store.reviewConnections();
  expect(refusals()).toHaveLength(1);
  ahead += 86_400_000;
  await store.reviewConnections();
  expect(refusals()).toHaveLength(2);
  for (const id of [APP.subject, APP.clientId, root.split("/").at(-1)!]) expect(refusals().join("")).not.toContain(id);
  expect(asked).toHaveLength(5);
  expect(await names(join(stateDir, "tenants"))).toHaveLength(1);

  // Unused for six days, as any other. Its last use is the newest of these files.
  const old = new Date(Date.now() - 6 * 86_400_000 - 60_000);
  for (const file of await readdir(root, { recursive: true })) await utimes(join(root, file), old, old);
  expect(await store.sweepIdleTenants()).toBe(1);
  expect(node.retires).toBe(1);
  expect(await names(join(stateDir, "tenants"))).toEqual([]);
}, 20_000);

test("an unanswered question is not repeated by every call", async () => {
  const { store, asked, answer } = await open();
  answer.ask = () => "unavailable";
  for (let call = 0; call < 5; call++) expect(await store.admitMcpApp(APP, `token-${call}`)).toBe("unavailable");
  expect(asked).toHaveLength(1);
});

test("observing a new or withdrawn consent invalidates every cached admission for that app", async () => {
  for (const observed of [{ consent: "value-2", active: true }, NONE]) {
    const { store, answer } = await open();
    for (const token of ["first", "second"]) expect(await store.admitMcpApp(APP, token)).toBe("admitted");
    const other = appOf(APP.subject, "client-b");
    expect(await store.admitMcpApp(other, "third")).toBe("admitted");
    answer.ask = () => observed;
    expect(await store.mcpAppMayBeNotified(APP, { consent: "value-1" })).toBe("ended");
    answer.ask = () => "unavailable";
    for (const token of ["first", "second"]) expect(await store.admitMcpApp(APP, token)).toBe("unavailable");
    expect(await store.admitMcpApp(other, "third")).toBe("admitted");
  }
});

test("another value or none closes the tenant before the call goes on; the same value keeps it", async () => {
  const { store, stateDir, answer } = await open();
  await store.admitMcpApp(APP, "token-1");
  const root = await approved(store, APP);
  const keyPath = join(root, ".tinycloud/profiles/agent/key.json");
  const did = (await store.prepareOAuthBootstrap(APP)).sessionDid;
  answer.ask = () => ({ consent: "value-1", active: false });
  expect(await store.admitMcpApp(APP, "token-2")).toBe("admitted");
  expect((await store.prepareOAuthBootstrap(APP)).sessionDid).toBe(did);
  answer.ask = () => ({ consent: "value-2", active: true });
  expect(await store.admitMcpApp(APP, "token-3")).toBe("admitted");
  const next = (await store.prepareOAuthBootstrap(APP)).sessionDid;
  expect(next).not.toBe(did);
  expect(await names(join(root, ".tinycloud/profiles/agent"))).not.toContain("additional-delegations.json");
  expect(await names(join(stateDir, "closed-tenants"))).toHaveLength(1);
  answer.ask = () => NONE;
  expect(await store.admitMcpApp(APP, "token-4")).toBe("ended");
  await expect(readFile(keyPath)).rejects.toThrow();
  expect(await names(join(stateDir, "closed-tenants"))).toHaveLength(2);
});

test("work still writing to a tenant keeps it from closing until it ends", async () => {
  const { store, stateDir, answer } = await open();
  await store.admitMcpApp(APP, "token-1");
  const root = await approved(store, APP);
  answer.ask = () => ({ consent: "value-2", active: true });
  const request = tenantFence.open();
  await request.run(async () => tenantFence.touch(root));
  let admitted: string | undefined;
  const admitting = store.admitMcpApp(APP, "token-2").then((result) => { admitted = result; });
  // Closing has begun once new work on the tenant is refused.
  while (await tenantFence.scope(async () => tenantFence.touch(root)).then(() => true, () => false)) await Bun.sleep(1);
  expect(admitted).toBeUndefined();
  expect(await names(join(stateDir, "closed-tenants"))).toEqual([]);
  request.close();
  await admitting;
  expect(admitted).toBe("admitted");
  expect(await names(join(stateDir, "closed-tenants"))).toHaveLength(1);
}, 20_000);

/** A tenant directory in the layout of versions up to 0.21. */
async function earlierTenant(store: RemoteTenantStore, stateDir: string, subject: string): Promise<string> {
  const root = await approved(store, appOf(subject, "any"));
  await rm(connectionFile(root));
  await writeFile(join(root, ".tinycloud/profiles/agent/tc-apps.json"), "{}");
  const earlier = join(stateDir, "tenants", store.tenantNamePrefixes(subject)[1]!);
  await rename(root, earlier);
  return earlier;
}

test("tenants in the earlier layout are closed, retired at the node and removed; everything else stays", async () => {
  const node = retireNode();
  const { store, stateDir, sweepClosed } = await open({ node });
  const kept = await approved(store, APP);
  const native = join(stateDir, "native-tenants", "a".repeat(64), ".tinycloud");
  await mkdir(native, { recursive: true });
  await writeFile(join(native, "native-grant.json"), "{}");
  const earlier = await earlierTenant(store, stateDir, "person-1");
  await earlierTenant(store, stateDir, "person-2");
  expect(await sweepClosed()).toBe(2);
  expect(node.retires).toBe(2);
  await expect(readdir(earlier)).rejects.toThrow();
  // A file this server does not own as custody is left where it is; no key or grant is.
  const left = await readdir(join(stateDir, "closed-tenants"), { recursive: true });
  expect(left.filter((entry) => entry.endsWith(".json")).map((entry) => entry.split("/").at(-1))).toEqual(["tc-apps.json", "tc-apps.json"]);
  expect(await names(join(kept, ".tinycloud/profiles/agent"))).toContain("key.json");
  expect(await names(native)).toEqual(["native-grant.json"]);
  // Repeating it does nothing more.
  expect(await sweepClosed()).toBe(0);
  expect(node.retires).toBe(2);
});

test("a keyless closed tenant only loses empty custody directories, never remaining files", async () => {
  const node = retireNode();
  const { store, sweepClosed } = await open({ node });
  const dir = (id: string) => join(store.closedTenantsDirectory, `${id.repeat(64)}.1700000000000.12345678`);
  const profile = ".tinycloud/profiles/agent";
  await mkdir(join(dir("a"), profile), { recursive: true });
  await mkdir(join(dir("b"), profile), { recursive: true });
  // Missing key is not a receipt for the remaining state.
  await writeFile(join(dir("b"), profile, "session.json"), "damaged");
  await writeFile(join(dir("b"), profile, "tc-apps.json"), '{"timezone":"UTC"}');
  await sweepClosed();
  expect(await names(store.closedTenantsDirectory)).toEqual([dir("b").split("/").at(-1)!]);
  expect(await readFile(join(dir("b"), profile, "session.json"), "utf8")).toBe("damaged");
  expect(await readFile(join(dir("b"), profile, "tc-apps.json"), "utf8")).toBe('{"timezone":"UTC"}');
  expect(node.retires).toBe(0);
});

test("a closed tenant stays closed until retirement is confirmed, regardless of its age", async () => {
  const node = retireNode(500);
  const first = await open({ node });
  await earlierTenant(first.store, first.stateDir, "person-1");
  expect(await first.sweepClosed()).toBe(0);
  const [name] = await names(join(first.stateDir, "closed-tenants"));
  const key = join(first.stateDir, "closed-tenants", name!, ".tinycloud/profiles/agent/key.json");
  await readFile(key);
  await first.store.close();
  // The server starts again: still closed, and tried again.
  const second = await open({ node, stateDir: first.stateDir });
  expect(await second.sweepClosed()).toBe(0);
  expect(await names(join(first.stateDir, "tenants"))).toEqual([]);
  await readFile(key);
  // Age is not evidence that the node finished.
  const [id, , suffix] = name!.split(".");
  await rename(
    join(first.stateDir, "closed-tenants", name!),
    join(first.stateDir, "closed-tenants", `${id}.${Date.now() - 7 * 86_400_000}.${suffix}`),
  );
  expect(await second.sweepClosed()).toBe(0);
  expect((await readdir(join(first.stateDir, "closed-tenants"), { recursive: true })).some((entry) => entry.endsWith("key.json"))).toBe(true);
  node.status = 200;
  expect(await second.sweepClosed()).toBe(1);
}, 20_000);

test("unfinished work retains its key through restart and is retried before retirement", async () => {
  const node = retireNode();
  const runs: string[] = [];
  let work: (signal: AbortSignal) => Promise<void> = () => Promise.reject(new Error("The node does not answer."));
  const beforeKeyRetired = async (stateRoot: string, signal: AbortSignal) => {
    runs.push(await readFile(join(stateRoot, ".tinycloud/profiles/agent/key.json"), "utf8"));
    expect(await readFile(join(stateRoot, ".tinycloud/profiles/agent/additional-delegations.json"), "utf8")).toBe("[]");
    expect(node.retires).toBe(0);
    await work(signal);
  };
  const first = await open({ node, beforeKeyRetired });
  await earlierTenant(first.store, first.stateDir, "person-1");
  expect(await first.sweepClosed()).toBe(0);
  await first.store.close();

  const second = await open({ node, stateDir: first.stateDir, beforeKeyRetired });
  // Work that never ends is left behind at its time limit.
  const limit = new AbortController();
  const timeout = spyOn(AbortSignal, "timeout").mockReturnValueOnce(limit.signal);
  work = () => { limit.abort(); return new Promise(() => undefined); };
  expect(await second.sweepClosed()).toBe(0);
  timeout.mockRestore();
  expect(runs).toHaveLength(2);
  expect(runs[1]).toBe(runs[0]!);
  expect(node.retires).toBe(0);
  work = () => Promise.resolve();
  expect(await second.sweepClosed()).toBe(1);
  expect(runs).toHaveLength(3);
  expect(node.retires).toBe(1);

  // Passing a day cannot complete failed work.
  node.retires = 0;
  work = () => Promise.reject(new Error("The node does not answer."));
  await earlierTenant(second.store, second.stateDir, "person-2");
  expect(await second.sweepClosed()).toBe(0);
  const name = (await names(second.store.closedTenantsDirectory)).find((entry) => entry.startsWith(second.store.tenantNamePrefixes("person-2")[1]!))!;
  const yesterday = new Date(Date.now() - 86_400_000);
  await utimes(join(second.store.closedTenantsDirectory, name, ".tinycloud/retiring"), yesterday, yesterday);
  expect(await second.sweepClosed()).toBe(0);
  expect(runs).toHaveLength(5);
  expect(node.retires).toBe(0);
}, 20_000);

test("five closing surfaces pace actual sends and retries while foreground authorization remains available", async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const arrivals: number[] = [];
  const statuses: number[] = [];
  const spacing = 50;
  const node = retireNode(200, async () => {
    const now = performance.now();
    const inWindow = arrivals.filter((at) => now - at < 3 * spacing - 10).length;
    arrivals.push(now);
    let status = inWindow >= 3 ? 429 : 200;
    if (arrivals.length === 1) {
      started.resolve();
      await release.promise;
      status = 503; // An SDK retry also needs its own slot.
    }
    statuses.push(status);
    return status === 200 ? Response.json({ recorded: true }) : new Response(null, { status });
  });
  const root = await mkdtemp(join(tmpdir(), "mcp-retire-pacing-"));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const stores = [];
  for (const prefix of ["", "chatgpt", "claude", "grok", "muse"]) {
    const surface = await open({ node, stateDir: join(root, prefix), retireStateDir: root, retireSpacingMs: spacing });
    stores.push(surface);
    for (let i = 0; i < 2; i++) await earlierTenant(surface.store, surface.stateDir, `earlier-${i}`);
  }
  const sweeping = Promise.all(stores.map(({ sweepClosed }) => sweepClosed()));
  await started.promise;
  try {
    for (const { store } of stores) {
      expect(await store.admitMcpApp(APP, "foreground")).toBe("admitted");
      expect((await store.prepareOAuthBootstrap(APP)).sessionDid).toStartWith("did:key:");
    }
    expect(arrivals).toHaveLength(1);
  } finally {
    release.resolve();
  }
  expect(await sweeping).toEqual([2, 2, 2, 2, 2]);
  expect(statuses.filter((status) => status === 200)).toHaveLength(10);
  expect(statuses).not.toContain(429);
  const minimumGap = Math.min(...arrivals.slice(1).map((at, i) => at - arrivals[i]!));
  expect(minimumGap).toBeGreaterThanOrEqual(spacing - 3);
  console.info(`synthetic retire limiter: sends=${arrivals.length} accepted=10 retries=1 rate_limited=0 min_gap_ms=${minimumGap.toFixed(1)}`);
}, 15_000);

test("different configured nodes share slots on a common activation node, including every chunk", async () => {
  const started = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const own = started.map((ready) => retireNode(200, () => {
    ready.resolve();
    return Response.json({ recorded: true });
  }));
  const received: number[] = [];
  const shared = retireNode(200, async () => {
    received.push(performance.now());
    // Waiting on this destination must not consume the other two nodes' turns.
    await Promise.all(started.map((ready) => ready.promise));
    return Response.json({ recorded: true });
  });
  const root = await mkdtemp(join(tmpdir(), "mcp-retire-targets-"));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const surfaces = await Promise.all(own.map(async (node, i) => {
    const surface = await open({
      node, stateDir: join(root, String(i)), retireStateDir: root, retireSpacingMs: 40, allowPrivateNodeHosts: true,
    });
    const earlier = await earlierTenant(surface.store, surface.stateDir, "previous");
    // The node accepts eight roots per POST; the ninth requires a separate send on both destinations.
    await writeFile(join(earlier, ".tinycloud/profiles/agent/additional-delegations.json"), JSON.stringify(
      Array.from({ length: 9 }, (_, n) => ({ delegation: { delegationHeader: { Authorization: `root-${n}` }, host: shared.origin } })),
    ));
    return surface;
  }));
  expect(await Promise.all(surfaces.map((surface) => surface.sweepClosed()))).toEqual([1, 1]);
  expect(received).toHaveLength(4);
  for (let i = 1; i < received.length; i++) expect(received[i]! - received[i - 1]!).toBeGreaterThanOrEqual(37);
}, 10_000);

test("one activation node's Retry-After leaves the next closed tenant free to finish", async () => {
  const paused = retireNode(503, () => new Response(null, { status: 503, headers: { "Retry-After": "600" } }));
  const healthy = retireNode();
  const { store, stateDir, sweepClosed } = await open({ node: healthy, allowPrivateNodeHosts: true });
  const closed = store.closedTenantsDirectory;
  await mkdir(closed, { recursive: true });
  for (const subject of ["previous-a", "previous-b"]) {
    const root = await earlierTenant(store, stateDir, subject);
    await rename(root, join(closed, `${store.tenantNamePrefixes(subject)[1]}.1700000000000.12345678`));
  }
  const [first] = await readdir(closed);
  await writeFile(join(closed, first!, ".tinycloud/profiles/agent/additional-delegations.json"), JSON.stringify([
    { delegation: { delegationHeader: { Authorization: "synthetic-root" }, host: paused.origin } },
  ]));

  expect(await sweepClosed()).toBe(1);
  expect(healthy.retires).toBe(2);
  expect(paused.retires).toBe(1);
  const remaining = await readdir(store.closedTenantsDirectory, { recursive: true });
  expect(remaining.filter((name) => name.endsWith("key.json"))).toHaveLength(1);
  expect(await sweepClosed()).toBe(0);
  expect(paused.retires).toBe(1);
});

test("closing another tenant wakes retirement before an unrelated Retry-After expires", async () => {
  const refused = Promise.withResolvers<void>();
  const paused = retireNode(429, () => {
    refused.resolve();
    return new Response(null, { status: 429, headers: { "Retry-After": "600" } });
  });
  const reached = Promise.withResolvers<void>();
  const healthy = retireNode(200, () => {
    reached.resolve();
    return Response.json({ recorded: true });
  });
  const prepared: string[] = [];
  const { store, answer } = await open({
    node: paused, allowPrivateNodeHosts: true, automaticClosing: true,
    beforeKeyRetired: async (root) => { prepared.push(root); },
  });
  const next = appOf("another-person");
  for (const app of [APP, next]) {
    expect(await store.admitMcpApp(app, "open")).toBe("admitted");
    await approved(store, app);
  }
  await writeFile(join(store.tenantStateRoot(next), ".tinycloud/profiles/agent/additional-delegations.json"), JSON.stringify([
    { delegation: { delegationHeader: { Authorization: "synthetic-root" }, host: healthy.origin } },
  ]));
  answer.ask = () => NONE;
  expect(await store.admitMcpApp(APP, "closed")).toBe("ended");
  await refused.promise;
  await store.sweepClosedTenants(); // Join the pass so the next closure arrives during the pause.
  expect(await store.admitMcpApp(next, "closed")).toBe("ended");
  await reached.promise; // Only the background scheduler drives this tenant's retirement.
  await store.close();
  expect(prepared).toHaveLength(2); // No repeated work on the tenant whose only destination is paused.
  expect(paused.retires).toBe(1);
  expect(healthy.retires).toBe(1);
});

for (const status of [429, 503]) {
  test(`HTTP ${status} Retry-After survives process restart and applies on a different surface`, async () => {
    let retryAt = 0;
    const node = retireNode(status, () => {
      if (retryAt && Date.now() >= retryAt) return Response.json({ recorded: true });
      const now = Date.now();
      const after = status === 429 ? "2" : new Date(now + 3_000).toUTCString();
      retryAt = status === 429 ? now + 2_000 : Date.parse(after);
      return new Response(null, { status, headers: { "Retry-After": after } });
    });
    const first = await open({ node });
    const second = await open({ node, stateDir: join(first.stateDir, "grok"), retireStateDir: first.stateDir });
    await earlierTenant(first.store, first.stateDir, "earlier-a");
    await earlierTenant(second.store, second.stateDir, "earlier-b");
    // Run the writer in a separate process: no module cache or in-memory pacing survives it.
    const child = Bun.spawn([process.execPath, "-e", `
      import { RemoteTenantStore } from ${JSON.stringify(new URL("./remote-store.ts", import.meta.url).href)};
      const store = new RemoteTenantStore({
        stateDir: ${JSON.stringify(first.stateDir)}, stateSecret: "test-secret-that-is-at-least-thirty-two-bytes",
        publicUrl: new URL("https://mcp.test/mcp"), nodeHost: ${JSON.stringify(node.origin)}, openkeyHost: "https://openkey.test",
        approvalTtlSeconds: 300, delegationExpiry: "30d", retireSpacingMs: 0,
      });
      try { await store.sweepClosedTenants() } finally { await store.close() }
    `], { stdout: "ignore", stderr: "pipe" });
    const diagnostics = await new Response(child.stderr).text();
    expect(await child.exited, diagnostics).toBe(0);
    const reason = status === 429 ? "rate_limited" : "unavailable";
    expect(diagnostics).toContain(`closed tenant retirement not confirmed: reason=${reason}`);
    expect(node.retires).toBe(1);
    expect(await second.sweepClosed()).toBe(0);
    expect(node.retires).toBe(1);
    expect(await second.store.admitMcpApp(APP, "fresh")).toBe("admitted");
    expect(await names(second.store.closedTenantsDirectory)).toHaveLength(1);
    // The writer is gone; both the reopened store and synthetic node now share this clock.
    const clock = spyOn(Date, "now").mockReturnValue(retryAt + 1_000);
    try {
      expect(await second.sweepClosed()).toBe(1);
      expect(node.retires).toBe(2);
    } finally {
      clock.mockRestore();
    }
  }, 15_000);
}

test("a spent retire limit at the node ends the pass and leaves the tenant closed", async () => {
  const node = retireNode(429);
  const { store, stateDir, sweepClosed } = await open({ node });
  await earlierTenant(store, stateDir, "person-1");
  expect(await sweepClosed()).toBe(0);
  expect(await names(join(stateDir, "closed-tenants"))).toHaveLength(1);
  node.status = 200;
  expect(await sweepClosed()).toBe(1);
}, 20_000);
