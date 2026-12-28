/** The approval given on OpenKey's sign-in page: the key asked for before it, and the grant collected after it. */
import { afterEach, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { NodeWasmBindings, PrivateKeySigner } from "@tinycloud/node-sdk";

import { activate, createWorld, PERSON, type Answer, type Session, type World } from "./test-support/mcp-apps-world.js";

/** A whole server and node per test; generous for a busy machine. */
const TIMEOUT_MS = 300_000;
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const CLIENT = "client-a";
const RECORD = "notes/first";
const ENTRIES = { [RECORD]: { note: "walked-past-the-old-mill" } };

interface Ask {
  readonly sessionDid: string;
  readonly sessionJwk: { kty: string; crv: string; x: string };
  readonly permissions: Array<{ service: string; space: string; path: string; actions: string[] }>;
}

/** OpenKey opens its page: it asks for the key this approval is for. */
async function openPage(world: World, clientId = CLIENT, path = "/mcp"): Promise<Ask> {
  const response = await world.sessionKey(path, { client_id: clientId });
  expect(response.status).toBe(200);
  const ask = await response.json() as Ask & Answer;
  expect(ask).toMatchObject({ sub: PERSON, client_id: clientId, aud: new URL(path, "https://mcp.test").toString() });
  expect(ask.sessionJwk).not.toHaveProperty("d");
  return ask;
}

/** The person presses Allow: the grant is signed for that key and stored, then the consent row is written. */
async function allow(world: World, ask: Ask, clientId = CLIENT): Promise<string> {
  const wasm = new NodeWasmBindings();
  const signer = new PrivateKeySigner(world.node.ownerKey);
  const [address, chainId] = [await signer.getAddress(), await signer.getChainId()];
  const spaceAbilities: Record<string, Record<string, Record<string, string[]>>> = {};
  for (const { service, space, path, actions } of ask.permissions) {
    const abilities = spaceAbilities[wasm.makeSpaceId(address, chainId, space)] ??= {};
    (abilities[service.replace(/^tinycloud\./, "")] ??= {})[path] = [...actions];
  }
  const spaceId = wasm.makeSpaceId(address, chainId, "account");
  const prepared = wasm.prepareSession({
    abilities: spaceAbilities[spaceId]!, spaceAbilities, address, chainId, domain: "openkey.test", spaceId,
    issuedAt: new Date().toISOString(), expirationTime: new Date(Date.now() + 30 * 86_400_000).toISOString(), jwk: ask.sessionJwk,
  });
  const signature = await signer.signMessage(prepared.siwe);
  const signed = wasm.completeSessionSetup({ ...prepared, signature });
  const delegation = {
    delegationHeader: signed.delegationHeader, delegationCid: signed.delegationCid, spaceId,
    verificationMethod: signed.verificationMethod, address, chainId, siwe: prepared.siwe, signature,
  };
  await activate(world.node.host, delegation);
  const { grants } = world.connections.rows;
  const previous = grants.findIndex((row) => row.userId === PERSON && row.clientId === clientId);
  if (previous !== -1) grants.splice(previous, 1);
  grants.push({ userId: PERSON, clientId, sessionDid: ask.sessionDid, body: { ownerDid: world.node.ownerDid, delegation } });
  return world.connections.connect(PERSON, clientId);
}

const signedIn = async (world: World, sid: string, clientId = CLIENT): Promise<Session> =>
  world.session(await world.token(clientId, "/mcp", { sid }), "/mcp");

const didOf = async (world: World, clientId = CLIENT): Promise<string> =>
  (JSON.parse(await readFile(join((await world.tenant(clientId, "/mcp"))!, ".tinycloud/profiles/agent/profile.json"), "utf8")) as { sessionDid: string }).sessionDid;

const read = (session: Session) => session.call("get_kv", { space: "applications", key: RECORD, representation: "json" });

/** Sign in through the page and approve reading one record besides. */
async function reader(world: World): Promise<{ session: Session; did: string }> {
  const ask = await openPage(world);
  const session = await signedIn(world, await allow(world, ask));
  expect((await session.connect()).connected).toBe(true);
  await world.approve((await read(session)).approval.url);
  expect((await read(session)).status).toBe("ok");
  return { session, did: ask.sessionDid };
}

test("one approval on the page connects that MCP app, and no other", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const { did } = await reader(world);
  expect(await didOf(world)).toBe(did);
  // Another MCP app of the same person whose consent exists already: no page, no grant, and nothing of the first app's.
  const other = await signedIn(world, world.connections.connect(PERSON, "client-b"), "client-b");
  expect((await other.connect())).toMatchObject({ connected: false, approvalUrl: expect.stringContaining("/connect?state=") });
  const answer = await read(other);
  expect(answer.status).toBe("error");
  expect(answer.error.details.approvalUrl).toContain("/connect?state=");
  expect(await didOf(world, "client-b")).not.toBe(did);
}, TIMEOUT_MS);

test("a request for the key names its client, person and address", async () => {
  const world = await createWorld(cleanups);
  for (const claims of [{}, { client_id: "" }, { client_id: 7 }, { client_id: null }]) {
    expect((await world.sessionKey("/mcp", claims)).status).toBe(401);
  }
  const [root, claude, other] = [await openPage(world), await openPage(world, CLIENT, "/claude/mcp"), await openPage(world, "client-b")];
  expect(new Set([root.sessionDid, claude.sessionDid, other.sessionDid]).size).toBe(3);
}, TIMEOUT_MS);

test("the key stays while the page is open: left, opened again, opened twice at once, and through a background check", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const first = await openPage(world);
  await world.store("/mcp").reviewConnections();
  const again = await Promise.all([openPage(world), openPage(world)]);
  expect(again.map((ask) => ask.sessionDid)).toEqual([first.sessionDid, first.sessionDid]);
  const sid = await allow(world, first);
  // Asked for once more before the grant is collected.
  expect((await openPage(world)).sessionDid).toBe(first.sessionDid);
  await world.store("/mcp").reviewConnections();
  const session = await signedIn(world, sid);
  expect((await session.connect()).connected).toBe(true);
  expect(await didOf(world)).toBe(first.sessionDid);
}, TIMEOUT_MS);

test("between Allow and the first token the connection does not stand yet, and nothing is ended", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const ask = await openPage(world);
  await allow(world, ask);
  world.connections.endConnections(PERSON);
  expect((await openPage(world)).sessionDid).toBe(ask.sessionDid);
  await world.store("/mcp").reviewConnections();
  const session = await signedIn(world, world.connections.connect(PERSON, CLIENT));
  expect((await session.connect()).connected).toBe(true);
  expect(await didOf(world)).toBe(ask.sessionDid);
}, TIMEOUT_MS);

test("the page opened after a disconnect gets a new key, and the new approval brings nothing old back", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const { session: old, did } = await reader(world);
  world.connections.disconnect(PERSON, CLIENT);
  const ask = await openPage(world);
  expect(ask.sessionDid).not.toBe(did);
  // The old token comes in once more while the page is open: it gets nothing, and the new key stays.
  await expect(read(old)).rejects.toThrow();
  await world.store("/mcp").reviewConnections();
  expect((await openPage(world)).sessionDid).toBe(ask.sessionDid);
  await Bun.sleep(1_100);
  const session = await signedIn(world, await allow(world, ask));
  expect((await session.connect()).connected).toBe(true);
  expect(await didOf(world)).toBe(ask.sessionDid);
  // Connected, and reading the record is approved anew.
  expect((await read(session)).status).toBe("authority_required");
}, TIMEOUT_MS);

test("the page opened while the MCP app is connected keeps its key and approvals, also when it is left", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const { session, did } = await reader(world);
  expect((await openPage(world)).sessionDid).toBe(did);
  // An ordinary call between the request for the key and the new grant.
  expect((await read(session)).status).toBe("ok");
  const again = await signedIn(world, await allow(world, await openPage(world)));
  expect((await read(again)).status).toBe("ok");
  expect((await read(session)).status).toBe("ok");
  expect(await didOf(world)).toBe(did);
}, TIMEOUT_MS);

test("a grant is stored only while its consent stands, and only for the connection it names", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const sid = await allow(world, await openPage(world));
  const missing = ["sub", "aud", "client_id"].map((name) => ({ [name]: undefined }));
  const others = [{ sub: "someone-else" }, { client_id: "client-b" }, { aud: "https://mcp.test/claude/mcp" }];
  for (const change of [...missing, ...others]) {
    world.connections.grantChange = change;
    const pulls = world.connections.count("mcp-grant");
    world.advance(31_000);
    expect((await (await signedIn(world, sid)).connect()).connected, JSON.stringify(change)).toBe(false);
    expect(world.connections.count("mcp-grant")).toBeGreaterThan(pulls);
  }
  // Withdrawn between the call's own check and the moment the grant would be stored.
  world.connections.grantChange = {};
  world.advance(31_000);
  const { consent } = JSON.parse(await readFile(join((await world.tenant(CLIENT, "/mcp"))!, ".tinycloud/connection.json"), "utf8")) as { consent: string };
  let asked = 0;
  world.connections.connectionAnswer = () => Response.json(asked++ === 0
    ? { consent, active: true }
    : { consent: null, active: false });
  const withdrawn = await world.request("https://mcp.test/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${await world.token(CLIENT, "/mcp", { sid })}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
  expect(withdrawn.status).toBe(200);
  expect(await withdrawn.text()).toContain("connect_account");
  expect(asked).toBe(2);
  await expect(readFile(join((await world.tenant(CLIENT, "/mcp"))!, ".tinycloud/profiles/agent/session.json"))).rejects.toThrow();
  // Untouched otherwise: with the consent standing, the same grant is stored.
  world.connections.connectionAnswer = "route";
  world.advance(31_000);
  expect((await (await signedIn(world, sid)).connect()).connected).toBe(true);
}, TIMEOUT_MS);

test("a missing connection check postpones collecting the approved grant", async () => {
  const world = await createWorld(cleanups);
  const ask = await openPage(world);
  const sid = await allow(world, ask);
  const token = await world.token(CLIENT, "/mcp", { sid });
  // The token is admitted under its consent. Status disappears just before collection.
  expect(await world.store("/mcp").admitMcpApp({ subject: PERSON, clientId: CLIENT }, token)).toBe("admitted");
  world.connections.connectionAnswer = "missing";
  const root = (await world.tenant(CLIENT, "/mcp"))!;
  const sessionPath = join(root, ".tinycloud/profiles/agent/session.json");
  const list = () => world.request("https://mcp.test/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
  });
  const response = await list();
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("connect_account");
  expect(world.connections.count("mcp-grant")).toBe(1);
  await expect(readFile(sessionPath)).rejects.toMatchObject({ code: "ENOENT" });
  world.connections.connectionAnswer = "route";
  expect((await (await world.session(token, "/mcp")).connect()).connected).toBe(true);
  expect(await didOf(world)).toBe(ask.sessionDid);
}, TIMEOUT_MS);

test("an account without a standing connection row keeps its calls and approvals", async () => {
  const world = await createWorld(cleanups, { entries: ENTRIES });
  const { session, did } = await reader(world);
  world.connections.endConnections(PERSON);
  // The token check decides about calls; for these accounts it goes by the sign-in instead.
  world.connections.introspectAnswer = () => Response.json({
    active: true, sub: PERSON, client_id: CLIENT, aud: "https://mcp.test/mcp",
  });
  world.advance(31_000);
  await world.store("/mcp").reviewConnections();
  expect((await read(session)).status).toBe("ok");
  expect(await didOf(world)).toBe(did);
}, TIMEOUT_MS);
