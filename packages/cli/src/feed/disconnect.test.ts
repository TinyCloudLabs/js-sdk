import { expect, test } from "bun:test";
import { connectFeedAgent } from "./connection";
import { disconnectFeedAgent, formatFeedDisconnect } from "./disconnect";
import { ExitCode } from "../config/constants";
import { CLIError } from "../output/errors";
import { revokeIssuedDelegation } from "../commands/delegation";
import { sqliteHandle, unwrap } from "../../../sdk-services/src/feed/sqlite.test-helper";
import type { FeedDatabase, FeedSource } from "../../../sdk-services/src/feed";

const source: FeedSource = {
  sourceId: "demo", agentDid: "did:key:agent-A", label: "Demo",
  output: { spaceId: "owner-space", database: "app/feed/feed_output_demo" },
  responses: { spaceId: "owner-space", database: "app/feed/feed_responses_demo" },
};
const rows = async (registry: FeedDatabase, table: string) =>
  unwrap(await registry.query<string>(`SELECT agent_id FROM ${table}`)).rows;

const disconnect = (registry: FeedDatabase, agentId: string, revoke: (cid: string) => Promise<void>) =>
  disconnectFeedAgent(registry, agentId, "did:key:issuer", {
    space: source.output.spaceId, accountList: false, revoke,
    query: async () => ({ ok: true, data: { schemaVersion: 2, items: [] } }),
  });

test("disconnect revokes the grant recorded at connect, then removes the registry row", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    const revoked: string[] = [];
    const { result } = await disconnect(handle, "demo", async (cid) => {
      // The row still exists while the revoke runs: revoke first, delete after.
      expect(await rows(handle, "feed_agents")).toEqual([["demo"]]);
      revoked.push(cid);
    });
    expect(revoked).toEqual(["bafy-grant-1"]);
    expect(result).toMatchObject({ agentId: "demo", cid: "bafy-grant-1", revoked: true, removed: true, complete: true });
    expect(await rows(handle, "feed_agents")).toEqual([]);
  } finally { close(); }
});

test("a failed revoke leaves the row, so the owner can retry", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    const { failure, result } = await disconnect(handle, "demo", async () => { throw new Error("node refused"); });
    expect(failure).toBeInstanceOf(CLIError);
    expect(result).toMatchObject({ removed: false, complete: false });
    expect(await rows(handle, "feed_agents")).toEqual([["demo"]]);
    const retried: string[] = [];
    await disconnect(handle, "demo", async (cid) => { retried.push(cid); });
    expect(retried).toEqual(["bafy-grant-1"]);
    expect(await rows(handle, "feed_agents")).toEqual([]);
  } finally { close(); }
});

test("the token stays reserved for the same agent after disconnect: the same DID reconnects, another DID cannot take it", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    await disconnect(handle, "demo", async () => undefined);
    await expect(connectFeedAgent(handle, { ...source, agentDid: "did:key:agent-B" }, async () => ({ cid: "bafy-grant-B" })))
      .rejects.toThrow("already bound to another agent identity");
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-2" }));
    expect(await rows(handle, "feed_agents")).toEqual([["demo"]]);
  } finally { close(); }
});

test("an unknown token changes nothing and revokes nothing", async () => {
  const { handle, close } = sqliteHandle();
  const never = async () => { throw new Error("revoke must not run"); };
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    await expect(disconnect(handle, "other", never)).rejects.toMatchObject({ code: "FEED_AGENT_NOT_FOUND" });
    expect(await rows(handle, "feed_agents")).toEqual([["demo"]]);
  } finally { close(); }
});

test("a registry that was never created reads as not connected, not as a database failure", async () => {
  const { handle, close } = sqliteHandle();
  // The SQL service reports a missing table as an error result.
  const neverCreated = { ...handle, query: async () => ({ ok: false as const, error: { code: "SQL_ERROR", message: "no such table: feed_agents", service: "sql" } }) };
  try {
    await expect(disconnect(neverCreated, "demo", async () => { throw new Error("revoke must not run"); }))
      .rejects.toMatchObject({ code: "FEED_AGENT_NOT_FOUND" });
  } finally { close(); }
});

test("a registry row with no readable grant ID is reported and left alone", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    unwrap(await handle.execute("UPDATE feed_agents SET authorization_json = ? WHERE agent_id = ?", ["not json", "demo"]));
    const { failure, result } = await disconnect(handle, "demo", async () => { throw new Error("revoke must not run"); });
    expect(failure).toMatchObject({ code: "FEED_GRANT_UNREADABLE" });
    expect(result).toMatchObject({ complete: false, removed: false });
    expect(await rows(handle, "feed_agents")).toEqual([["demo"]]);
  } finally { close(); }
});

test("a node that has no such delegation means there is nothing left to revoke: the row is removed and the result says so", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    const { result } = await disconnect(handle, "demo", async (cid) => {
      throw new CLIError("TARGET_NOT_FOUND", `The node has no delegation "${cid}".`, ExitCode.NOT_FOUND);
    });
    expect(result).toMatchObject({ agentId: "demo", cid: "bafy-grant-1", revoked: false, nodeHadNoGrant: true, removed: true });
    expect(await rows(handle, "feed_agents")).toEqual([]);
  } finally { close(); }
});

test("any other node refusal, including an unauthorized revoke, still leaves the row", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    const { failure } = await disconnect(handle, "demo", async () => {
      throw new CLIError("REVOKE_UNAUTHORIZED", "The node refused this revocation.", ExitCode.PERMISSION_DENIED);
    });
    expect(failure).toMatchObject({ code: "REVOKE_UNAUTHORIZED", exitCode: 5 });
    expect(await rows(handle, "feed_agents")).toEqual([["demo"]]);
  } finally { close(); }
});

// The node's own answer to a revocation it cannot place is `404 Space not found`; the SDK reports it as NOT_FOUND. A 404 from anything
// else (a proxy, an older node's route) comes back as a failed request: it must never be read as "the grant is gone".
const nodeAnswering = (error: { code: string; message: string; meta?: Record<string, unknown> }) =>
  ({ delegationManager: { revokeIssued: async () => ({ ok: false as const, error }) } }) as never;
const revokeVia = (node: never) => (cid: string) => revokeIssuedDelegation(node, { profile: "owner", host: "https://node.example" }, cid).then(() => undefined);

test("the node's `Space not found` answer to the revoke removes the row", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    const node = nodeAnswering({ code: "NOT_FOUND", message: "Delegation not found: bafy-grant-1", meta: { cid: "bafy-grant-1", status: 404 } });
    expect((await disconnect(handle, "demo", revokeVia(node))).result).toMatchObject({ revoked: false, nodeHadNoGrant: true, removed: true });
    expect(await rows(handle, "feed_agents")).toEqual([]);
  } finally { close(); }
});

test("a bare 404 (a proxy or an older node) keeps the row and reports a failure", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "bafy-grant-1" }));
    const node = nodeAnswering({ code: "NETWORK_ERROR", message: "Failed to revoke delegation: 404 - <html>Not Found</html>", meta: { cid: "bafy-grant-1", status: 404 } });
    const { failure } = await disconnect(handle, "demo", revokeVia(node));
    expect(failure).toBeInstanceOf(CLIError);
    expect(failure).not.toMatchObject({ code: "TARGET_NOT_FOUND" });
    expect(await rows(handle, "feed_agents")).toEqual([["demo"]]);
  } finally { close(); }
});

test("disconnect cancels scoped grants from readable pages without claiming a complete listing", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "latest" }));
    const entry = {
      cid: "other-feed-grant", direction: "granted" as const, delegateDid: source.agentDid, delegatorDid: "did:key:issuer",
      parents: [], issuedAt: null, notBefore: null, expiresAt: null, status: "active" as const,
      resources: [
        { resource: `${source.output.spaceId}/sql/${source.output.database}`, actions: ["tinycloud.sql/read", "tinycloud.sql/write"], caveats: [] },
        { resource: `${source.output.spaceId}/sql/${source.responses.database}`, actions: ["tinycloud.sql/read"], caveats: [] },
        { resource: `${source.output.spaceId}/hooks/sql/${source.responses.database}`, actions: ["tinycloud.hooks/subscribe"], caveats: [] },
      ],
    };
    const { result, failure } = await disconnectFeedAgent(handle, source.sourceId, "did:key:issuer", {
      space: source.output.spaceId, accountList: false, revoke: async () => undefined,
      query: async ({ cursor }) => cursor === undefined
        ? { ok: true, data: { schemaVersion: 2, nextCursor: "second", items: [
          entry,
          { ...entry, cid: "different-agent", delegateDid: "did:key:agent-B" },
          { ...entry, cid: "bundled-with-other-resources", resources: [...entry.resources, { ...entry.resources[0]!, resource: "another-resource" }] },
        ] } }
        : { ok: false, error: { code: "NETWORK_ERROR", message: "No response" } },
    });
    expect(failure).toMatchObject({ code: "FEED_GRANT_LIST_INCOMPLETE" });
    expect(result).toMatchObject({ complete: false, removed: false, grants: [
      { cid: "latest", status: "revoked" },
      { cid: "other-feed-grant", status: "revoked" },
      { cid: "bundled-with-other-resources", status: "separate" },
    ] });
    expect(await rows(handle, "feed_agents")).toEqual([["demo"]]);
  } finally { close(); }
});

test("separate access is scoped to the agent's Feed, space and owner", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "latest" }));
    const address = "0xaBcdAbCdABcDabcDaBCDAbcdABcdAbCdABcDABCd";
    const space = `tinycloud:pkh:eip155:1:${address}:applications`;
    const lower = `tinycloud:pkh:eip155:1:${address.toLowerCase()}:applications`;
    const expiry = new Date("2099-01-02T03:04:05.000Z");
    const grant = (cid: string, resource: string, action: string) => ({
      cid, direction: "granted" as const, delegateDid: source.agentDid, delegatorDid: "did:key:issuer",
      parents: [], issuedAt: null, notBefore: null, expiresAt: expiry, status: "active" as const,
      resources: [{ resource, actions: [action], caveats: [] }],
    });
    const output = source.output.database;
    const items = [
      grant("space-wide", `${lower}/sql`, "tinycloud.sql/read"),
      grant("wildcard", `${space}/sql/${output}`, "tinycloud.sql/*"),
      grant("hook", `${space}/hooks/sql`, "tinycloud.hooks/list"),
      ...["subscribe", "list", "register", "unregister"].map(action =>
        grant(`output-hook-${action}`, `${space}/hooks/sql/${output}`, `tinycloud.hooks/${action}`)),
      grant("neighbour", `${space}/sql/${output}2`, "tinycloud.sql/*"),
      grant("neighbour-with-underscore", `${space}/sql/${output}_1`, "tinycloud.sql/*"),
      grant("partial-name", `${space}/sql/${output.slice(0, -1)}`, "tinycloud.sql/*"),
      grant("another-space", `${space.replace(/:applications$/, ":private")}/sql/`, "tinycloud.sql/*"),
      grant("another-owner", `tinycloud:pkh:eip155:1:0x${"a".repeat(40)}:applications/sql/`, "tinycloud.sql/*"),
    ];
    const { result, failure } = await disconnectFeedAgent(handle, source.sourceId, "did:key:issuer", {
      space, accountList: false, revoke: async () => undefined,
      query: async () => ({ ok: true, data: { schemaVersion: 2, items } }),
    });
    expect(failure).toMatchObject({ code: "FEED_SEPARATE_ACCESS" });
    expect(result).toMatchObject({ complete: false, removed: false, grants: [
      { cid: "latest", status: "revoked" },
      ...["space-wide", "wildcard", "hook", "output-hook-subscribe", "output-hook-list", "output-hook-register", "output-hook-unregister"]
        .map(cid => ({ cid, status: "separate", expiresAt: expiry.toISOString() })),
    ] });
  } finally { close(); }
});

test("a replacement registered during disconnect is cancelled before the registry entry is removed", async () => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "first" }));
    const { result, failure } = await disconnect(handle, source.sourceId, async (cid) => {
      if (cid === "first") await connectFeedAgent(handle, source, async () => ({ cid: "replacement", expiry: "2030-01-02T03:04:05.000Z" }));
    });
    expect(failure).toBeUndefined();
    expect(result).toMatchObject({ complete: true, removed: true, grants: [
      { cid: "first", status: "revoked" },
      { cid: "replacement", status: "revoked", expiresAt: "2030-01-02T03:04:05.000Z" },
    ] });
    expect(await rows(handle, "feed_agents")).toEqual([]);
  } finally { close(); }
});

test.each([
  { name: "distinct cursors", requestLimit: 16 },
  { name: "a repeated cursor", requestLimit: 2 },
])("disconnect stops listing at the bound for $name", async ({ requestLimit }) => {
  const { handle, close } = sqliteHandle();
  try {
    await connectFeedAgent(handle, source, async () => ({ cid: "latest" }));
    let requests = 0;
    const { result, failure } = await disconnectFeedAgent(handle, source.sourceId, "did:key:issuer", {
      space: source.output.spaceId, accountList: false, revoke: async () => undefined,
      query: async ({ cursor }) => {
        requests++;
        const page = Number(cursor ?? 0) + 1;
        const nextCursor = requestLimit === 2 ? "1" : String(page);
        return { ok: true, data: { schemaVersion: 2, items: [], ...(requests < 40 && { nextCursor }) } };
      },
    });
    expect(failure).toMatchObject({ code: "FEED_GRANT_LIST_INCOMPLETE", exitCode: 7 });
    expect(requests).toBe(requestLimit);
    expect(result).toMatchObject({ removed: false, complete: false, grants: [{ cid: "latest", status: "revoked" }] });
  } finally { close(); }
});

test("human disconnect output leads with checked access and escapes display values", () => {
  const text = formatFeedDisconnect({
    agentId: "demo\u001b[0m", complete: true, removed: true, revoked: true, notes: ["Separate grants are not changed."],
    grants: [{ cid: "fixture-grant", expiresAt: null, status: "revoked" }],
  });
  expect(text.startsWith("Known Feed access ended for demo\\u{1b}[0m.")).toBe(true);
  expect(text).not.toContain("\u001b");
  expect(text.indexOf("Separate grants")).toBeLessThan(text.indexOf("fixture-grant"));
});

test("human disconnect output gives each applicable next step", () => {
  const text = formatFeedDisconnect({
    agentId: "demo", complete: false, removed: false, revoked: true,
    notes: ["A new connection for this agent is being made right now. Stop whatever is running feed connect for it, then run feed disconnect again."],
    grants: [
      { cid: "refused", expiresAt: null, status: "not_revoked", code: "REVOKE_UNAUTHORIZED", reason: "This sign-in key couldn't cancel the grant." },
      { cid: "separate", expiresAt: null, status: "separate" },
      { cid: "pending", expiresAt: null, status: "not_revoked", code: "FEED_CONNECTION_CHANGED" },
    ],
  });
  expect(text).toStartWith("Disconnect is incomplete for demo.");
  expect(text).toContain("Stop whatever is running feed connect for it, then run feed disconnect again.");
  expect(text).toContain("Run feed disconnect with the profile that ran feed connect.");
  expect(text).toContain("Review the separate grant before cancelling it.");
});
