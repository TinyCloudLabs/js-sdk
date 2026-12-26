import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createPrivateKey, randomBytes, sign } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { activateSessionWithHost, ownerFullAccess, parseSignedCompactUcanAttenuation } from "@tinycloud/sdk-core";
import { NodeWasmBindings, PrivateKeySigner, TinyCloudNode, type PortableDelegation } from "@tinycloud/node-sdk";
import { feedResourceNames } from "@tinycloud/sdk-services/feed";
import { startLocalNode, type LocalNode } from "../../../node-sdk/src/test-support/local-node";
import { startUnregisteredLocationRegistry, type UnregisteredLocationRegistry } from "../../../node-sdk/src/test-support/unregistered-location-registry";
import { unwrap } from "../../../sdk-services/src/feed/sqlite.test-helper";
import { onboardingPermissions } from "../auth/onboarding-scope";
import { scopedLoginPermissions } from "../auth/scoped-login";
import { connectFeedAgent, FEED_PREFIX, FEED_REGISTRY, feedAgentPermissions } from "./connection";

const binary = process.env.TC_REPLICATION_E2E_NODE_BIN;
const entry = join(import.meta.dir, "../index.ts");
const preload = join(import.meta.dir, "../../../operations/test-support/test-bootstrap.mjs");

type Listed = {
  cid: string; delegateDid: string; delegatorDid: string; status: string; expiresAt: string | null;
  resources: { resource: string; actions: string[]; caveats: unknown[] }[];
};

describe.skipIf(!binary)("Feed disconnect on a local node", () => {
  const wasm = new NodeWasmBindings();
  const privateKey = randomBytes(32).toString("hex");
  const signer = new PrivateKeySigner(privateKey);
  let registry: UnregisteredLocationRegistry;
  let local: LocalNode;
  let gateway: Bun.Server<undefined>;
  let refuseRevoke = false;
  let editListing: ((items: Listed[]) => void | Promise<void>) | undefined;
  let paginatedListing: { items: Listed[]; nextCursor: string } | undefined;
  let listingPages = 0;
  let observedProofs: string[] | undefined;
  let root: string;
  let space: string;
  let address: string;
  let issuing: TinyCloudNode;
  const profileDir = (device: string) => join(root, device, ".tinycloud", "profiles", "fixture");

  function sdk() {
    return new TinyCloudNode({ host: local.host, tinycloudRegistryUrl: registry.url.origin, wasmBindings: wasm, autoBootstrapAccount: false });
  }

  async function cli(device: string, ...args: string[]) {
    const home = join(root, device);
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("TC_")));
    const child = Bun.spawn([process.execPath, "--preload", preload, entry, "--host", gateway.url.origin, "--profile", "fixture", "--json", ...args], {
      env: { ...env, HOME: home, TC_HOME: home, USERPROFILE: home, TC_REGISTRY_URL: registry.url.origin, TINYCLOUD_CLI_LOGS: "0" },
      stdin: "ignore", stdout: "pipe", stderr: "pipe",
    });
    const [exitCode, stdout, stderr] = await Promise.all([child.exited, child.stdout.text(), child.stderr.text()]);
    return { exitCode, stdout, stderr, json: () => JSON.parse(stdout) };
  }

  async function profile(device: string, key: object, did: string, session?: object) {
    const directory = profileDir(device);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const config = {
      name: "fixture", host: local.host, chainId: 1, spaceName: "applications", did, sessionDid: did,
      posture: session ? "owner-openkey" : "delegate-session", createdAt: new Date().toISOString(),
    };
    await Promise.all([
      writeFile(join(directory, "profile.json"), JSON.stringify(config), { mode: 0o600 }),
      writeFile(join(directory, "key.json"), JSON.stringify(key), { mode: 0o600 }),
      ...(session ? [writeFile(join(directory, "session.json"), JSON.stringify(session), { mode: 0o600 })] : []),
    ]);
  }

  async function owner(device: string, withList = false, withServiceRoots = false) {
    const node = sdk();
    const manager = wasm.createSessionManager();
    const key = JSON.parse(manager.jwk("default")!);
    const did = manager.getDID("default");
    const abilities: Record<string, Record<string, Record<string, string[]>>> = {};
    for (const p of scopedLoginPermissions(onboardingPermissions("feed"))) {
      ((abilities[wasm.makeSpaceId(address, 1, p.space!)] ??= {})[p.service.slice(10)] ??= {})[p.path] = p.actions;
    }
    if (withList) abilities[space]!.delegation = { "": ["tinycloud.delegation/list"] };
    if (withServiceRoots) {
      abilities[space]!.sql![""] = ["tinycloud.sql/*"];
      abilities[space]!.hooks![""] = ["tinycloud.hooks/subscribe", "tinycloud.hooks/*"];
    }
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
    const prepared = wasm.prepareSession({ address, chainId: 1, domain: "feed.test", spaceId: space, jwk: key,
      spaceAbilities: abilities, abilities: abilities[space], issuedAt: new Date().toISOString(), expirationTime: expiresAt });
    const signature = await signer.signMessage(prepared.siwe);
    const session = { ...wasm.completeSessionSetup({ ...prepared, signature }), jwk: key, verificationMethod: did,
      address, chainId: 1, spaceId: space, siwe: prepared.siwe, signature, expiresAt };
    expect((await activateSessionWithHost(local.host, session.delegationHeader)).success).toBe(true);
    await profile(device, key, did, session);
    await node.restoreSession(session);
    return node;
  }

  async function copyOwner(from: string, to: string) {
    const dir = profileDir(from);
    const key = JSON.parse(await readFile(join(dir, "key.json"), "utf8"));
    const session = JSON.parse(await readFile(join(dir, "session.json"), "utf8"));
    await profile(to, key, session.verificationMethod, session);
  }

  async function connect(device: string, token: string, did: string, expiry: string): Promise<PortableDelegation> {
    const result = await cli(device, "feed", "connect", "--agent", token, "--to", did, "--label", token, "--expiry", expiry);
    if (result.exitCode !== 0) {
      const error = JSON.parse(result.stderr).error;
      throw new Error(`Feed connect exited ${result.exitCode}: ${error?.code} (${String(error?.message).match(/^[a-zA-Z ]+/)?.[0]})`);
    }
    const grant = result.json().delegation;
    return { ...grant, expiry: new Date(grant.expiry) };
  }

  async function access(node: TinyCloudNode, grant: PortableDelegation, token: string) {
    const delegated = await node.useDelegation(grant);
    const resources = unwrap(feedResourceNames(FEED_PREFIX, token));
    return {
      read: () => delegated.sql.db(resources.responseResource).query(
        "SELECT r.response_json, p.payload_json FROM feed_responses r LEFT JOIN feed_response_payloads p USING (response_id) LIMIT 1",
      ),
      write: () => delegated.sql.db(resources.outputResource).execute(
        "INSERT INTO feed_cards (card_id, revision, issuance_id, card_json) VALUES (?, 1, ?, ?)",
        [token, randomBytes(8).toString("hex"), "{}"],
      ),
      subscribe: (onReady: () => void, signal: AbortSignal) => delegated.hooks.subscribe(
        [{ space, service: "sql", pathPrefix: resources.responseResource }], { onReady, signal, ttlSeconds: 50 },
      ),
    };
  }

  async function renew(token: string, did: string, expiry: string | number) {
    const resources = unwrap(feedResourceNames(FEED_PREFIX, token));
    const source = {
      sourceId: token, agentDid: did.split("#", 1)[0]!, label: token,
      output: { spaceId: space, database: resources.outputResource }, responses: { spaceId: space, database: resources.responseResource },
    };
    return connectFeedAgent(issuing.sqlForSpace(space).db(FEED_REGISTRY), source, async () =>
      (await issuing.delegateTo(source.agentDid, feedAgentPermissions(space, resources), { expiry, requireActivation: true })).delegation);
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "tc-feed-disconnect-"));
    registry = startUnregisteredLocationRegistry();
    local = await startLocalNode(binary!, join(root, "node-"));
    gateway = Bun.serve({
      hostname: "127.0.0.1", port: 0, idleTimeout: 120,
      async fetch(request) {
        const { pathname, search } = new URL(request.url);
        if (pathname === "/revoke" && refuseRevoke) {
          refuseRevoke = false;
          return new Response("Temporarily unavailable", { status: 502 });
        }
        if (observedProofs && pathname === "/invoke") {
          const claims = request.headers.get("authorization")?.split(".")[1];
          if (claims) {
            const { prf } = JSON.parse(Buffer.from(claims, "base64url").toString("utf8"));
            if (prf?.length === 1) observedProofs.push(prf[0]);
          }
        }
        if (pathname === "/delegation/query" && paginatedListing) {
          return Response.json({ ...paginatedListing, nextCursor: String(++listingPages) });
        }
        const response = await fetch(new Request(`${local.host}${pathname}${search}`, request), { keepalive: false });
        if (pathname !== "/delegation/query" || !editListing || !response.ok) return response;
        const listed = await response.json() as { items: Listed[] };
        await editListing(listed.items);
        return Response.json(listed);
      },
    });
    address = await signer.getAddress();
    const setup = new TinyCloudNode({
      host: local.host, tinycloudRegistryUrl: registry.url.origin, privateKey, ...ownerFullAccess(), autoCreateSpace: true, autoBootstrapAccount: false,
    });
    await setup.signIn();
    space = await setup.ensureOwnedSpaceHosted("applications");
    issuing = await owner("owner");
    await copyOwner("owner", "other-device");
  }, 30_000);

  afterAll(async () => {
    await gateway?.stop(true);
    await local?.stop();
    await registry?.stop(true);
    if (root) await rm(root, { recursive: true, force: true });
  });

  test("disconnect ends every Feed grant to an agent, including renewals from another device", async () => {
    const agent = sdk();
    const token = "fixture-feed";
    const first = await connect("other-device", token, agent.did, "1h");
    const grants = [first, await connect("owner", token, agent.did, "2h"), await connect("other-device", token, agent.did, "3h")];
    const { jwk, verificationMethod } = (await agent.useDelegation(first)).restorable;
    await profile("agent", jwk, verificationMethod);
    for (const grant of [first, grants[2]!]) {
      const file = join(root, "feed-grant.json");
      await writeFile(file, JSON.stringify(grant), { mode: 0o600 });
      expect((await cli("agent", "auth", "import", file)).exitCode).toBe(0);
    }
    const saved = JSON.parse(await readFile(join(profileDir("agent"), "session.json"), "utf8"));
    expect(saved.delegationCid).toBe(grants[2]!.cid);
    const issued = unwrap(await issuing.delegationManager.queryAllIssued({ space }))
      .filter(({ cid }) => grants.some((grant) => grant.cid === cid));
    expect(issued.map(({ status, parents }) => [status, parents])).toEqual(
      grants.map(() => ["active", issued[0]?.parents ?? []]),
    );
    expect(issued[0]?.parents).toHaveLength(1);
    const accesses = await Promise.all(grants.map(grant => access(agent, grant, token)));
    for (const a of accesses) {
      expect((await a.read()).ok).toBe(true);
      expect((await a.write()).ok).toBe(true);
    }
    const live = accesses[2]!;
    const stop = new AbortController();
    const ready = Promise.withResolvers<void>();
    const events = live.subscribe(ready.resolve, stop.signal)[Symbol.asyncIterator]();
    const next = events.next();
    try {
      await Promise.race([ready.promise, next.then(() => { throw new Error("Feed subscription closed before it was ready"); })]);
      const disconnected = await cli("other-device", "feed", "disconnect", "--agent", token);
      expect(disconnected.exitCode).toBe(0);
      expect(disconnected.json()).toMatchObject({ cid: grants[2]!.cid, revoked: true, removed: true, grants: expect.arrayContaining(
        grants.map(({ cid }) => expect.objectContaining({ cid, status: "revoked" })),
      ) });
      for (const a of accesses) {
        expect((await a.read()).ok).toBe(false);
        expect((await a.write()).ok).toBe(false);
      }
      const { responseResource } = unwrap(feedResourceNames(FEED_PREFIX, token));
      unwrap(await issuing.sqlForSpace(space).db(responseResource).execute("UPDATE card_md SET updated_at = ? WHERE id = 1", [new Date().toISOString()]));
      expect((await next).done).toBe(false);
      const fresh = await access(agent, grants[2]!, token);
      await expect(fresh.subscribe(() => {}, stop.signal)[Symbol.asyncIterator]().next()).rejects.toThrow();
    } finally {
      stop.abort();
      await next.catch(() => undefined);
      await events.return?.();
    }
    const repeated = await cli("owner", "feed", "disconnect", "--agent", token);
    expect(repeated.exitCode).toBe(0);
    expect(repeated.json()).toMatchObject({ removed: true, grants: expect.arrayContaining(
      grants.map(({ cid }) => expect.objectContaining({ cid, status: "already_revoked" })),
    ) });
  }, 90_000);

  test("one agent chooses the latest import for each Feed and tries another valid grant after cancellation", async () => {
    const agent = sdk();
    const a = "choice-a";
    const b = "choice-b";
    const a1 = await connect("owner", a, agent.did, "30m");
    const b1 = await connect("owner", b, agent.did, "30m");
    const a2 = await renew(a, agent.did, "2h");
    const b2 = await renew(b, agent.did, "2h");
    const { jwk, verificationMethod } = (await agent.useDelegation(a1)).restorable;
    await profile("chooser", jwk, verificationMethod);
    for (const grant of [a1, b1, a2, b2]) {
      const file = join(root, "chooser-grant.json");
      await writeFile(file, JSON.stringify({ ...grant, host: gateway.url.origin }), { mode: 0o600 });
      const imported = await cli("chooser", "auth", "import", file);
      if (imported.exitCode !== 0) {
        const { code, message } = JSON.parse(imported.stderr).error;
        throw new Error(`Feed grant import failed: ${code} ${String(message).match(/\([a-z_]+\)/)?.[0] ?? ""}`);
      }
    }
    const selected = async (token: string) => {
      observedProofs = [];
      try {
        expect((await cli("chooser", "feed", "responses", "--agent", token)).exitCode).toBe(0);
        return observedProofs;
      } finally { observedProofs = undefined; }
    };
    expect(await selected(a)).toEqual([a2.cid]);
    expect(await selected(b)).toEqual([b2.cid]);
    unwrap(await issuing.delegationManager.revokeIssued(a2.cid));
    unwrap(await issuing.delegationManager.revokeIssued(b2.cid));
    expect(await selected(a)).toEqual([a2.cid, a1.cid]);
    expect(await selected(b)).toEqual([b2.cid, b1.cid]);
  }, 90_000);

  test("a listing with an unreadable identity does not prevent cancellation of readable grants", async () => {
    const agent = sdk();
    const token = "readable-feed";
    const malformed = await connect("owner", token, agent.did, "1h");
    const grant = await renew(token, agent.did, "2h");
    editListing = items => {
      for (const item of items) if (item.cid === malformed.cid) item.delegatorDid = "unreadable";
    };
    try {
      const result = await cli("owner", "feed", "disconnect", "--agent", token);
      expect(result.exitCode).toBe(1);
      expect(result.json()).toMatchObject({ complete: false, removed: false, grants: expect.arrayContaining([
        expect.objectContaining({ cid: malformed.cid, status: "unreadable" }),
        expect.objectContaining({ cid: grant.cid, status: "revoked" }),
      ]) });
    } finally { editListing = undefined; }
    expect((await (await access(agent, grant, token)).read()).ok).toBe(false);
  }, 90_000);

  test("the recorded grant keeps its signed expiry and is cancelled despite listing discrepancies", async () => {
    const agent = sdk();
    const token = "recorded-feed";
    const grant = await connect("owner", token, agent.did, "1h");
    const live = await access(agent, grant, token);
    editListing = items => {
      for (const item of items) if (item.cid === grant.cid) item.delegatorDid = "unreadable";
    };
    try {
      refuseRevoke = true;
      const refused = await cli("owner", "feed", "disconnect", "--agent", token);
      expect(refused.exitCode).toBe(1);
      expect(refused.json()).toMatchObject({ complete: false, removed: false, grants: [
        { cid: grant.cid, status: "not_revoked", expiresAt: grant.expiry.toISOString() },
      ] });

      editListing = items => {
        for (const item of items) if (item.cid === grant.cid) item.expiresAt = null;
      };
      refuseRevoke = true;
      const noListedExpiry = await cli("owner", "feed", "disconnect", "--agent", token);
      expect(noListedExpiry.json()).toMatchObject({ complete: false, removed: false, grants: [
        { cid: grant.cid, status: "not_revoked", expiresAt: grant.expiry.toISOString() },
      ] });

      editListing = items => {
        for (const item of items) if (item.cid === grant.cid) item.resources[0]!.resource = `${space}/sql/unrelated`;
      };
      const cancelled = await cli("owner", "feed", "disconnect", "--agent", token);
      expect(cancelled.exitCode).toBe(1);
      expect(cancelled.json()).toMatchObject({ complete: false, removed: false, grants: [
        { cid: grant.cid, status: "revoked", expiresAt: grant.expiry.toISOString() },
      ] });
    } finally {
      editListing = undefined;
      refuseRevoke = false;
    }
    expect((await live.read()).ok).toBe(false);
    expect((await live.write()).ok).toBe(false);
  }, 90_000);

  test("separate Feed permissions are reported with expiry and not cancelled", async () => {
    const agent = sdk();
    const token = "demo";
    const grant = await connect("owner", token, agent.did, "1h");
    const pair = unwrap(feedResourceNames(FEED_PREFIX, token));
    const recipient = agent.did.split("#", 1)[0]!;
    const issue = async (path: string, actions: string[]) =>
      (await issuing.delegateTo(recipient, [{ service: "tinycloud.sql", space, path, actions }],
        { expiry: "30m", requireActivation: true })).delegation;
    const prefix = await issue(`${FEED_PREFIX}/`, ["tinycloud.sql/read", "tinycloud.sql/write"]);
    const schema = await issue(pair.outputResource, ["tinycloud.sql/schema"]);
    const responses = await issue(pair.responseResource, ["tinycloud.sql/write"]);
    const neighbours = [];
    for (const name of ["demo2", "demo_1", "dem"]) {
      const { outputResource } = unwrap(feedResourceNames(FEED_PREFIX, name));
      neighbours.push(await issue(outputResource, ["tinycloud.sql/read"]));
    }

    const result = await cli("owner", "feed", "disconnect", "--agent", token);
    expect(result.exitCode).toBe(1);
    expect(result.json()).toMatchObject({ complete: false, removed: false, grants: expect.arrayContaining([
      expect.objectContaining({ cid: grant.cid, status: "revoked" }),
      ...[prefix, schema, responses].map(grant => expect.objectContaining({
        cid: grant.cid, status: "separate", expiresAt: grant.expiry.toISOString(),
      })),
    ]) });
    expect(result.json().grants).toHaveLength(4);
    const outcomes = unwrap(await issuing.delegationManager.queryAllIssued({ space }));
    for (const { cid } of [prefix, schema, responses, ...neighbours]) {
      expect(outcomes.find(grant => grant.cid === cid)?.status).toBe("active");
    }
    const retained = await access(agent, prefix, token);
    expect((await retained.read()).ok).toBe(true);
    expect((await retained.write()).ok).toBe(true);
  }, 90_000);

  async function hookAccess(agent: TinyCloudNode, grant: PortableDelegation, database: string) {
    const { restorable } = await agent.useDelegation(grant);
    const headers = new Headers(wasm.invoke(restorable, "hooks", `sql/${database}`, "tinycloud.hooks/subscribe"));
    headers.set("Content-Type", "application/json");
    const result = await fetch(`${local.host}/hooks/tickets`, {
      method: "POST", headers, body: JSON.stringify({ subscriptions: [{ space, service: "sql", pathPrefix: database }], ttlSeconds: 30 }),
    });
    await result.arrayBuffer();
    expect([200, 401]).toContain(result.status);
    return result.ok;
  }

  test("separate service roots and actions match the node's Feed access", async () => {
    const issuer = await owner("service-roots", false, true);
    const agent = sdk();
    const token = "service-scope";
    await connect("service-roots", token, agent.did, "30m");
    const { responseResource } = unwrap(feedResourceNames(FEED_PREFIX, token));
    const recipient = agent.did.split("#", 1)[0]!;
    const fixtures = [
      { service: "sql", path: "", action: "read", allowed: true },
      { service: "sql", path: "/", action: "read", allowed: false },
      { service: "sql", path: "/", action: "read", allowed: false, singleSlash: true },
      { service: "hooks", path: "", action: "subscribe", allowed: true },
      { service: "hooks", path: "/", action: "subscribe", allowed: false },
      { service: "hooks", path: "/", action: "subscribe", allowed: false, singleSlash: true },
      { service: "hooks", path: `sql/${responseResource}`, action: "*", allowed: false },
    ];
    const expected = [];
    const templates = new Map<string, PortableDelegation>();
    for (const { service, path, action, allowed, singleSlash } of fixtures) {
      const urn = `tinycloud.${service}/${action}`;
      const delegation = singleSlash ? templates.get(service)! : (await issuer.delegateTo(recipient, [
        { service: `tinycloud.${service}`, space, path, actions: [urn] },
      ], { expiry: "30m", requireActivation: true })).delegation;
      if (path === "/" && !singleSlash) templates.set(service, delegation);
      // Keep exactly one slash in the explicit empty-path fixture.
      const resource = `${space}/${service}${singleSlash ? "/" : path ? `/${path}` : ""}`;
      let grant = delegation;
      if (singleSlash) {
        const [header, claims] = delegation.delegationHeader.Authorization.split(".");
        const payload = JSON.parse(Buffer.from(claims!, "base64url").toString("utf8"));
        payload.att = { [resource]: { [urn]: [{}] } };
        const message = `${header}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
        const key = createPrivateKey({ key: issuer.restorableSession!.jwk, format: "jwk" });
        const authorization = `${message}.${sign(null, Buffer.from(message), key).toString("base64url")}`;
        const { cid } = parseSignedCompactUcanAttenuation(authorization);
        const delegationHeader = { Authorization: authorization };
        expect((await activateSessionWithHost(local.host, delegationHeader)).success).toBe(true);
        grant = { ...delegation, cid, delegationHeader };
      }
      const reported = unwrap(await issuer.delegationManager.queryAllIssued({ space })).find(item => item.cid === grant.cid);
      expect(reported?.resources[0]?.resource).toBe(resource);
      const works = service === "sql" ? (await (await access(agent, grant, token)).read()).ok
        : await hookAccess(agent, grant, responseResource);
      expect({ resource, action, works }).toEqual({ resource, action, works: allowed });
      expected.push({ cid: grant.cid, allowed: works });
    }
    const result = await cli("service-roots", "feed", "disconnect", "--agent", token);
    expect(result.exitCode).toBe(1);
    expect(result.json().grants.filter((grant: { status: string }) => grant.status === "separate").map(({ cid }: { cid: string }) => cid).sort())
      .toEqual(expected.filter(grant => grant.allowed).map(({ cid }) => cid).sort());
  }, 90_000);

  test("separate Feed output subscriptions are reported and stay usable", async () => {
    const agent = sdk();
    const token = "output-hook";
    await connect("owner", token, agent.did, "30m");
    const { outputResource } = unwrap(feedResourceNames(FEED_PREFIX, token));
    const { delegation } = await issuing.delegateTo(agent.did.split("#", 1)[0]!, [
      { service: "tinycloud.hooks", space, path: `sql/${outputResource}`, actions: ["tinycloud.hooks/subscribe"] },
    ], { expiry: "30m", requireActivation: true });
    const result = await cli("owner", "feed", "disconnect", "--agent", token);
    expect(result.exitCode).toBe(1);
    expect(result.json()).toMatchObject({ complete: false, removed: false, grants: expect.arrayContaining([
      expect.objectContaining({ cid: delegation.cid, status: "separate", expiresAt: delegation.expiry.toISOString() }),
    ]) });
    expect(await hookAccess(agent, delegation, outputResource)).toBe(true);
  }, 90_000);

  test("separate access is retained in the receipt when listing statuses disagree", async () => {
    const agent = sdk();
    const token = "separate-status";
    await connect("owner", token, agent.did, "30m");
    const { outputResource } = unwrap(feedResourceNames(FEED_PREFIX, token));
    const separate = [];
    for (const expiry of ["20m", "25m", "30m", 4000]) {
      separate.push((await issuing.delegateTo(agent.did.split("#", 1)[0]!, [
        { service: "tinycloud.sql", space, path: outputResource, actions: ["tinycloud.sql/write"] },
      ], { expiry, requireActivation: true })).delegation);
    }
    const expired = separate.pop()!;
    await Bun.sleep(Math.max(0, expired.expiry.getTime() - Date.now() + 100));
    expect((await (await access(agent, expired, token)).write()).ok).toBe(false);
    editListing = items => {
      const [future, activeFirst, activeLast] = separate.map(({ cid }) => items.find(grant => grant.cid === cid)!);
      future!.status = "expired";
      items.push({ ...activeFirst!, status: "revoked" });
      items.unshift({ ...activeLast!, status: "revoked" });
    };
    try {
      const result = await cli("owner", "feed", "disconnect", "--agent", token);
      expect(result.exitCode).toBe(1);
      expect(result.json()).toMatchObject({ complete: false, removed: false, grants: expect.arrayContaining(
        separate.map(({ cid, expiry }) => expect.objectContaining({ cid, status: "separate", expiresAt: expiry.toISOString() })),
      ) });
      expect(result.json().grants).not.toContainEqual(expect.objectContaining({ cid: expired.cid }));
    } finally { editListing = undefined; }
    for (const grant of separate) expect((await (await access(agent, grant, token)).write()).ok).toBe(true);
  }, 90_000);

  test("cancellation is confirmed for older grants as well as the recorded grant", async () => {
    const agent = sdk();
    const token = "confirmed-feed";
    const older = await connect("owner", token, agent.did, "30m");
    const latest = await renew(token, agent.did, "1h");
    editListing = items => {
      for (const item of items) if (item.cid === older.cid) item.status = "revoked";
    };
    try {
      expect((await cli("owner", "feed", "disconnect", "--agent", token)).exitCode).toBe(0);
    } finally { editListing = undefined; }
    const outcomes = unwrap(await issuing.delegationManager.queryAllIssued({ space }));
    for (const { cid } of [older, latest]) {
      expect(outcomes.find(grant => grant.cid === cid)?.status).toBe("revoked");
    }
  }, 90_000);

  test("an unfinished paginated listing leaves the registry intact after cancelling the listed grant", async () => {
    const agent = sdk();
    const token = "paged-feed";
    const grant = await connect("owner", token, agent.did, "1h");
    const page = unwrap(await issuing.delegationManager.query({ direction: "issued", space }));
    paginatedListing = { ...JSON.parse(JSON.stringify(page)), nextCursor: "" };
    listingPages = 0;
    try {
      const result = await cli("owner", "feed", "disconnect", "--agent", token);
      expect(result.exitCode).toBe(7);
      expect(result.json()).toMatchObject({ complete: false, removed: false, grants: expect.arrayContaining([
        expect.objectContaining({ cid: grant.cid, status: "revoked" }),
      ]) });
      expect(listingPages).toBe(16);
    } finally { paginatedListing = undefined; }
    expect((await (await access(agent, grant, token)).read()).ok).toBe(false);
  }, 90_000);

  test("disconnect reconciles one new connection and reports a connection that keeps changing", async () => {
    const agent = sdk();
    const token = "reconnecting-feed";
    await connect("owner", token, agent.did, "1h");
    expect((await cli("owner", "feed", "disconnect", "--agent", token)).exitCode).toBe(0);
    let next: PortableDelegation | undefined;
    editListing = async () => { if (!next) next = await renew(token, agent.did, "1h"); };
    try {
      const settled = await cli("owner", "feed", "disconnect", "--agent", token);
      expect(settled.exitCode).toBe(0);
      expect(settled.json()).toMatchObject({ removed: true, grants: expect.arrayContaining([
        expect.objectContaining({ cid: next!.cid, status: "revoked" }),
      ]) });
    } finally { editListing = undefined; }
    const pair = unwrap(feedResourceNames(FEED_PREFIX, token));
    const recipient = agent.did.split("#", 1)[0]!;
    const db = issuing.sqlForSpace(space).db(FEED_REGISTRY);
    let count = 0;
    editListing = async () => {
      const { delegation } = await issuing.delegateTo(recipient, feedAgentPermissions(space, pair),
        { expiry: ++count * 1000 + 1_800_000, requireActivation: true });
      unwrap(await db.execute(`INSERT INTO feed_agents (agent_id, agent_did, label, output_resource, response_resource, authorization_json)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (agent_id) DO UPDATE SET authorization_json = excluded.authorization_json`,
      [token, recipient, token, pair.outputResource, pair.responseResource, JSON.stringify(delegation)]));
    };
    try {
      const busy = await cli("owner", "feed", "disconnect", "--agent", token);
      expect(busy.exitCode).toBe(1);
      expect(busy.json()).toMatchObject({ complete: false, removed: false });
      expect(JSON.parse(busy.stderr).error.message).toBe("A new connection for this agent is being made right now. Stop whatever is running feed connect for it, then run feed disconnect again.");
      expect(count).toBe(4);
      const current = unwrap(await issuing.sqlForSpace(space).db(FEED_REGISTRY)
        .query<string>("SELECT agent_id FROM feed_agents WHERE agent_id = ?", [token]));
      expect(current.rows).toEqual([[token]]);
    } finally { editListing = undefined; }
  }, 90_000);

  test("a refused cancellation leaves only that grant for a retry", async () => {
    const agent = sdk();
    const token = "retry-feed";
    const older = await connect("owner", token, agent.did, "1h");
    const newer = await renew(token, agent.did, "2h");
    const oldAccess = await access(agent, older, token);
    const newAccess = await access(agent, newer, token);
    refuseRevoke = true;
    const partial = await cli("owner", "feed", "disconnect", "--agent", token);
    expect(partial.exitCode).not.toBe(0);
    expect(partial.json()).toMatchObject({ cid: newer.cid, revoked: false, removed: false, grants: expect.arrayContaining([
      expect.objectContaining({ cid: older.cid, status: "revoked" }),
      expect.objectContaining({ cid: newer.cid, status: "not_revoked", expiresAt: newer.expiry.toISOString() }),
    ]) });
    expect((await oldAccess.read()).ok).toBe(false);
    expect((await oldAccess.write()).ok).toBe(false);
    expect((await newAccess.read()).ok).toBe(true);
    expect((await newAccess.write()).ok).toBe(true);
    const retry = await cli("owner", "feed", "disconnect", "--agent", token);
    expect(retry.exitCode).toBe(0);
    expect((await newAccess.read()).ok).toBe(false);
    expect((await newAccess.write()).ok).toBe(false);
  }, 90_000);

  test("an expired grant is reported separately from a cancellation", async () => {
    const agent = sdk();
    const token = "expired-feed";
    const active = await connect("owner", token, agent.did, "1h");
    const live = await access(agent, active, token);
    expect((await live.read()).ok).toBe(true);
    expect((await live.write()).ok).toBe(true);
    const expired = await renew(token, agent.did, 4000);
    // The Rust node, not Bun, evaluates the signed expiry against its wall clock.
    await Bun.sleep(Math.max(0, expired.expiry.getTime() - Date.now() + 100));
    const ended = await access(agent, expired, token);
    expect((await ended.read()).ok).toBe(false);
    expect((await ended.write()).ok).toBe(false);
    const result = await cli("owner", "feed", "disconnect", "--agent", token);
    expect(result.exitCode).toBe(0);
    expect(result.json()).toMatchObject({ cid: expired.cid, revoked: false, removed: true, grants: expect.arrayContaining([
      expect.objectContaining({ cid: active.cid, status: "revoked" }),
      expect.objectContaining({ cid: expired.cid, status: "expired" }),
    ]) });
    expect((await live.read()).ok).toBe(false);
    expect((await live.write()).ok).toBe(false);
  }, 90_000);

  test("a registry grant from another key ends at its signed expiry", async () => {
    const agent = sdk();
    const token = "prior-key-expired";
    await owner("replacement-key");
    const prior = await connect("owner", token, agent.did, "30m");
    unwrap(await issuing.delegationManager.revokeIssued(prior.cid));
    const grant = await renew(token, agent.did, 4000);
    // Wait for the real node's clock to cross the signed expiry.
    await Bun.sleep(Math.max(0, grant.expiry.getTime() - Date.now() + 100));
    expect((await (await access(agent, grant, token)).read()).ok).toBe(false);
    const result = await cli("replacement-key", "feed", "disconnect", "--agent", token);
    expect(result.exitCode).toBe(0);
    expect(result.json()).toMatchObject({ cid: grant.cid, complete: true, removed: true, revoked: false, grants: [
      { cid: grant.cid, status: "expired", expiresAt: grant.expiry.toISOString() },
    ] });
  }, 90_000);

  test("registry provenance identifies the issuer even without an account listing", async () => {
    const agent = sdk();
    const token = "prior-key-feed";
    const otherOwner = await owner("fresh-key");
    const previous = await connect("owner", token, agent.did, "1h");
    const db = issuing.sqlForSpace(space).db(FEED_REGISTRY);
    const [stored] = unwrap(await db.query<string>("SELECT authorization_json FROM feed_agents WHERE agent_id = ?", [token])).rows[0]!;
    const provenance = JSON.parse(stored!);
    expect(provenance.delegatorDID).toBe(issuing.sessionDid.split("#", 1)[0]);
    delete provenance.delegatorDID;
    unwrap(await db.execute("UPDATE feed_agents SET authorization_json = ? WHERE agent_id = ?", [JSON.stringify(provenance), token]));
    const other = await cli("fresh-key", "feed", "disconnect", "--agent", token);
    expect(other.exitCode).toBe(5);
    expect(other.json()).toMatchObject({ complete: false, grants: [
      expect.objectContaining({ cid: previous.cid, reason: "Issued with a different sign-in key." }),
    ] });
    expect(otherOwner.sessionDid).not.toBe(issuing.sessionDid);
    await connect("fresh-key", token, agent.did, "1h");
    const current = await cli("fresh-key", "feed", "disconnect", "--agent", token);
    expect(current.exitCode).toBe(0);
    expect(current.json().notes.join("\n")).toMatch(/replaced sign-in key.*no fixed lifetime limit/);
  }, 90_000);

  test("a grant issued with another sign-in key remains reported until the issuing key cancels it", async () => {
    const agent = sdk();
    const token = "different-key-feed";
    await owner("old-key", true);
    await owner("new-key", true);
    const other = await connect("old-key", token, agent.did, "1h");
    const current = await connect("new-key", token, agent.did, "2h");
    const currentAccess = await access(agent, current, token);
    const otherAccess = await access(agent, other, token);
    for (const grant of [currentAccess, otherAccess]) {
      expect((await grant.read()).ok).toBe(true);
      expect((await grant.write()).ok).toBe(true);
    }
    const partial = await cli("new-key", "feed", "disconnect", "--agent", token);
    expect(partial.exitCode).toBe(5);
    expect(partial.json()).toMatchObject({ removed: false, grants: expect.arrayContaining([
      expect.objectContaining({ cid: current.cid, status: "revoked" }),
      expect.objectContaining({ cid: other.cid, status: "not_revoked", expiresAt: other.expiry.toISOString(), code: "REVOKE_UNAUTHORIZED" }),
    ]) });
    expect((await currentAccess.read()).ok).toBe(false);
    expect((await currentAccess.write()).ok).toBe(false);
    expect((await otherAccess.read()).ok).toBe(true);
    expect((await otherAccess.write()).ok).toBe(true);
    const ended = await cli("old-key", "feed", "disconnect", "--agent", token);
    expect(ended.exitCode).toBe(0);
    expect((await otherAccess.read()).ok).toBe(false);
    expect((await otherAccess.write()).ok).toBe(false);
  }, 90_000);
});
