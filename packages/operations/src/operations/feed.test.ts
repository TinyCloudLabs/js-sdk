import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { makePkhSpaceId } from "@tinycloud/node-sdk";
import { appendFeedResponse, initializeFeedDatabases, publishFeedCard, type FeedDatabase } from "@tinycloud/sdk-services/feed";
import type { IDatabaseHandle, SqlValue } from "@tinycloud/sdk-services/sql";

import type { RuntimeOperationContext } from "../contract.js";
import { lookupOperation } from "../registry.js";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
});

function createSqliteHandle(): FeedDatabase {
  const db = new Database(":memory:");
  cleanups.push(() => db.close());
  const execute: IDatabaseHandle["execute"] = async (sql, params = []) => {
    const res = db.query(sql).run(...(params as any[]));
    return { ok: true, data: { changes: res.changes, lastInsertRowId: Number(res.lastInsertRowid) } };
  };
  return {
    query: async <T>(sql: string, params: SqlValue[] = []) => {
      const stmt = db.query(sql);
      const rows = stmt.values(...(params as any[])) as T[][];
      return { ok: true, data: { columns: stmt.columnNames, rows, rowCount: rows.length } };
    },
    execute,
    batch: async (statements) => {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const s of statements) {
          const r = await execute(s.sql, s.params);
          if (!r.ok) throw new Error(r.error.message);
          results.push(r.data);
        }
        db.exec("COMMIT");
        return { ok: true, data: { results } };
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

async function createFeedFixture(agent = "holden_test") {
  const outputDb = createSqliteHandle();
  const responsesDb = createSqliteHandle();
  const init = await initializeFeedDatabases({ output: outputDb, responses: responsesDb });
  expect(init.ok).toBe(true);

  const ownerAddress = "0x1111111111111111111111111111111111111111";
  const ownerDid = `did:pkh:eip155:1:${ownerAddress}`;
  const appsSpace = makePkhSpaceId(ownerAddress, 1, "applications");
  const outputPath = `xyz.tinycloud.tinychat/feed/feed_output_${agent}`;
  const responsePath = `xyz.tinycloud.tinychat/feed/feed_responses_${agent}`;

  const dbs: Record<string, FeedDatabase> = {
    [outputPath]: outputDb,
    [responsePath]: responsesDb,
  };

  const node = {
    did: ownerDid,
    spaceId: appsSpace,
    resolveSpaceId: (name: string) =>
      name.startsWith("tinycloud:") ? name : makePkhSpaceId(ownerAddress, 1, name),
    sqlForSpace: (space: string) => ({
      db: (database: string) => {
        if (space !== appsSpace || !(database in dbs)) {
          throw new Error(`Unexpected SQL db access: ${space}/${database}`);
        }
        return dbs[database]!;
      },
    }),
  };

  const context: RuntimeOperationContext = {
    summary: {
      profile: "agent",
      host: "https://node.tinycloud.test",
      posture: "delegate-session",
      ownerDid,
      space: appsSpace,
    },
    runtime: {
      node,
      granted: [],
    },
  };

  return { agent, appsSpace, outputPath, responsePath, outputDb, responsesDb, context };
}

function getOp(id: string) {
  const found = lookupOperation(id, 1);
  if (found.status !== "found") throw new Error(`Missing operation ${id}`);
  return found.definition;
}

describe("TinyCloud Feed operations (TC-3127)", () => {
  test("authority planning targets exact Feed output and response SQL databases and refuses protected spaces", async () => {
    const { agent, appsSpace, outputPath, responsePath, context } = await createFeedFixture();

    const pubAuth = await getOp("tinycloud.feed.publish").authority!(context, {
      agent, cardId: "c1", revision: 1, issuanceId: "iss-1", kind: "decision",
      needsResponse: true, title: "Ship release?", body: "Ready to merge.", urgency: 2,
    });
    expect(pubAuth).toEqual([{
      service: "tinycloud.sql",
      space: appsSpace,
      path: outputPath,
      actions: ["tinycloud.sql/read", "tinycloud.sql/write"],
    }]);

    const respAuth = await getOp("tinycloud.feed.responses").authority!(context, {
      agent, afterSequence: 0, limit: 20,
    });
    expect(respAuth).toEqual([{
      service: "tinycloud.sql",
      space: appsSpace,
      path: responsePath,
      actions: ["tinycloud.sql/read"],
    }]);

    await expect(getOp("tinycloud.feed.publish").authority!(context, {
      agent, space: "secrets", cardId: "c1", revision: 1, issuanceId: "iss-1", kind: "update",
      needsResponse: false, title: "Nope", body: "Nope", urgency: 1,
    })).rejects.toThrow(/account or secrets/);
  });

  test("publish, list responses, record handling, and in-thread reply work end-to-end", async () => {
    const { agent, outputDb, responsesDb, context } = await createFeedFixture();

    // 1. Publish a decision card.
    const pubRes = await getOp("tinycloud.feed.publish").execute(context, {
      agent,
      cardId: "card-deploy-1",
      revision: 1,
      issuanceId: "iss-deploy-1",
      kind: "decision",
      needsResponse: true,
      title: "Ship MCP v0.17 to production?",
      body: "All checks passed.",
      urgency: 2,
      choices: [
        { id: "ship", label: "Ship now" },
        { id: "hold", label: "Hold" },
      ],
      createdAt: "2026-12-23T14:00:00.000Z",
      payload: {
        brief: { markdown: "All 28 checks are green." },
      },
    });
    expect(pubRes.status).toBe("ok");
    if (pubRes.status !== "ok") throw new Error("expected ok");
    expect(pubRes.output.card.cardId).toBe("card-deploy-1");
    expect(pubRes.output.card.revision).toBe(1);

    // 2. Simulate owner answering and commenting on the card.
    const ownerAns = await appendFeedResponse(outputDb, responsesDb, {
      responseId: "resp-1",
      cardId: "card-deploy-1",
      revision: 1,
      issuanceId: "iss-deploy-1",
      kind: "answer",
      choiceId: "ship",
      text: "Looks good, go ahead!",
      createdAt: "2026-12-23T14:01:00.000Z",
    });
    expect(ownerAns.ok).toBe(true);

    // 3. List responses with sequence pagination and card filter.
    const listed = await getOp("tinycloud.feed.responses").execute(context, {
      agent,
      afterSequence: 0,
      limit: 50,
      cardId: "card-deploy-1",
    });
    expect(listed.status).toBe("ok");
    if (listed.status !== "ok") throw new Error("expected ok");
    expect(listed.output.count).toBe(1);
    expect(listed.output.lastSequence).toBe(1);
    expect(listed.output.responses[0]).toMatchObject({
      responseId: "resp-1",
      cardId: "card-deploy-1",
      choiceId: "ship",
      text: "Looks good, go ahead!",
    });

    // 4. Record handling (acknowledged -> succeeded).
    const ack = await getOp("tinycloud.feed.handling").execute(context, {
      agent,
      cardId: "card-deploy-1",
      revision: 1,
      issuanceId: "iss-deploy-1",
      responseId: "resp-1",
      handlingId: "handle-ack-1",
      phase: "acknowledged",
      createdAt: "2026-12-23T14:01:05.000Z",
    });
    expect(ack.status).toBe("ok");
    if (ack.status !== "ok") throw new Error("expected ok");
    expect(ack.output.handling.phase).toBe("acknowledged");

    // 5. Append two in-thread replies and verify prior replies & brief are preserved across revisions.
    const reply1 = await getOp("tinycloud.feed.reply").execute(context, {
      agent,
      cardId: "card-deploy-1",
      text: "Starting rollout now.",
      replyTo: "resp-1",
      createdAt: "2026-12-23T14:01:10.000Z",
    });
    expect(reply1.status).toBe("ok");
    if (reply1.status !== "ok") throw new Error("expected ok");
    expect(reply1.output.card.revision).toBe(2);
    expect(reply1.output.replyCount).toBe(1);

    const reply2 = await getOp("tinycloud.feed.reply").execute(context, {
      agent,
      cardId: "card-deploy-1",
      text: "Rollout finished cleanly.",
      replyTo: "resp-1",
      createdAt: "2026-12-23T14:02:00.000Z",
    });
    expect(reply2.status).toBe("ok");
    if (reply2.status !== "ok") throw new Error("expected ok");
    expect(reply2.output.card.revision).toBe(3);
    expect(reply2.output.replyCount).toBe(2);
    expect(reply2.output.card.payload).toMatchObject({
      brief: { markdown: "All 28 checks are green." },
      replies: [
        { text: "Starting rollout now.", at: "2026-12-23T14:01:10.000Z", replyTo: "resp-1" },
        { text: "Rollout finished cleanly.", at: "2026-12-23T14:02:00.000Z", replyTo: "resp-1" },
      ],
    });

    // 6. Replying to a missing card fails cleanly with INPUT_INVALID (reason: feed_card_not_found).
    const missing = await getOp("tinycloud.feed.reply").execute(context, {
      agent,
      cardId: "does-not-exist",
      text: "Hello?",
    });
    expect(missing.status).toBe("error");
    if (missing.status === "error") {
      expect(missing.error.code).toBe("INPUT_INVALID");
      expect(missing.error.details).toEqual({ reason: "feed_card_not_found" });
    }
  });

  const card = {
    cardId: "c1", revision: 1, issuanceId: "c1-r1", kind: "update", needsResponse: false,
    title: "Weekly report", body: "All good.", urgency: 1,
  };

  async function run(id: string, context: RuntimeOperationContext, input: Record<string, unknown>) {
    const operation = getOp(id);
    return operation.execute(context, operation.input.parse(input)) as Promise<any>;
  }

  async function storedCards(db: FeedDatabase) {
    const rows = await db.query<string>("SELECT card_json FROM feed_cards ORDER BY sequence");
    if (!rows.ok) throw new Error("expected rows");
    return rows.data.rows.map(([json]) => JSON.parse(json!));
  }

  test("replies written at the same time are all kept, one revision each", async () => {
    const { agent, outputDb, context } = await createFeedFixture();
    await run("tinycloud.feed.publish", context, { agent, ...card });
    const texts = Array.from({ length: 8 }, (_, index) => `Reply ${index}`);
    const results = await Promise.all(texts.map((text) =>
      run("tinycloud.feed.reply", context, { agent, cardId: "c1", text })));
    expect(results.map((result) => result.status)).toEqual(texts.map(() => "ok"));

    const stored = await storedCards(outputDb);
    expect(stored.map((item) => item.revision)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(stored.at(-1).payload.replies.map((reply: { text: string }) => reply.text).sort()).toEqual(texts);
  });

  test("a revision and a reply written at the same time never drop the reply", async () => {
    const { agent, outputDb, context } = await createFeedFixture();
    await run("tinycloud.feed.publish", context, { agent, ...card });
    const revision = { agent, ...card, revision: 2, issuanceId: "c1-r2", body: "Changed." };
    const [published, replied] = await Promise.all([
      run("tinycloud.feed.publish", context, revision),
      run("tinycloud.feed.reply", context, { agent, cardId: "c1", text: "Noted." }),
    ]);
    expect(replied.status).toBe("ok");
    // Whichever came second either built on the first or was told the current revision.
    if (published.status === "error") {
      expect(published.error).toMatchObject({ code: "INPUT_INVALID", message: "This card is already at revision 2; publish a higher revision." });
    }
    const next = await run("tinycloud.feed.publish", context, { ...revision, revision: 9, issuanceId: "c1-r9" });
    expect(next.output.card).toMatchObject({ body: "Changed.", payload: { replies: [{ text: "Noted." }] } });
    expect((await storedCards(outputDb)).at(-1)).toEqual(next.output.card);
  });

  test("a revision keeps earlier replies unless it sets its own", async () => {
    const { agent, context } = await createFeedFixture();
    await run("tinycloud.feed.publish", context, { agent, ...card });
    await run("tinycloud.feed.reply", context, { agent, cardId: "c1", text: "First." });
    const kept = await run("tinycloud.feed.publish", context, { agent, ...card, revision: 3, issuanceId: "c1-r3", payload: { priority: 2 } });
    expect(kept.output.card.payload).toMatchObject({ priority: 2, replies: [{ text: "First." }] });
    const again = await run("tinycloud.feed.publish", context, { agent, ...card, revision: 3, issuanceId: "c1-r3", payload: { priority: 2 } });
    expect(again).toEqual(kept);
    const own = await run("tinycloud.feed.publish", context, { agent, ...card, revision: 4, issuanceId: "c1-r4", payload: { replies: [] } });
    expect(own.output.card.payload.replies).toEqual([]);
  });

  test("repeating a publish, a handling record or a named reply writes nothing new", async () => {
    const { agent, outputDb, context } = await createFeedFixture();
    const first = await run("tinycloud.feed.publish", context, { agent, ...card });
    await Bun.sleep(2);
    expect(await run("tinycloud.feed.publish", context, { agent, ...card })).toEqual(first);
    const changed = await run("tinycloud.feed.publish", context, { agent, ...card, title: "Other" });
    expect(changed.error).toMatchObject({ code: "INPUT_INVALID", message: expect.stringContaining("cannot be changed") });
    const stale = await run("tinycloud.feed.publish", context, { agent, ...card, issuanceId: "other" });
    expect(stale.error).toMatchObject({ code: "INPUT_INVALID", message: expect.stringContaining("already at revision 1") });

    const handling = { agent, cardId: "c1", revision: 1, issuanceId: "c1-r1", responseId: "r1", handlingId: "h1", phase: "acknowledged" };
    const recorded = await run("tinycloud.feed.handling", context, handling);
    await Bun.sleep(2);
    expect(await run("tinycloud.feed.handling", context, handling)).toEqual(recorded);
    expect((await run("tinycloud.feed.handling", context, { ...handling, phase: "failed" })).error.code).toBe("INPUT_INVALID");

    const reply = { agent, cardId: "c1", text: "Done.", issuanceId: "reply-1" };
    const [replied, repeated] = await Promise.all([
      run("tinycloud.feed.reply", context, reply), run("tinycloud.feed.reply", context, reply),
    ]);
    expect(replied.output.replyCount).toBe(1);
    expect(repeated.output).toEqual(replied.output);
    expect((await run("tinycloud.feed.reply", context, { ...reply, text: "Else." })).error.code).toBe("INPUT_INVALID");
    expect(await storedCards(outputDb)).toHaveLength(2);
  });

  test("a reply keeps a card that another client published with wider values", async () => {
    const { agent, outputDb, context } = await createFeedFixture();
    const wide = {
      ...card, title: "", urgency: 4.5, needsResponse: true, createdAt: "2026-12-23T14:00:00.000Z",
      choices: [{ id: "a", label: "x".repeat(300), edit: { prefill: "y".repeat(9000) } }],
    };
    expect((await publishFeedCard(outputDb, wide)).ok).toBe(true);
    const operation = getOp("tinycloud.feed.reply");
    const replied = await run("tinycloud.feed.reply", context, { agent, cardId: "c1", text: "Hi." });
    expect(replied.status).toBe("ok");
    expect(operation.output.parse(replied.output)).toEqual(replied.output);
    expect(replied.output.card).toMatchObject({ title: "", urgency: 4.5, choices: wide.choices });
  });

  test("the card filter reports when more responses follow the page", async () => {
    const { agent, outputDb, responsesDb, context } = await createFeedFixture();
    for (const cardId of ["c1", "c2"]) {
      await run("tinycloud.feed.publish", context, { agent, ...card, cardId, needsResponse: true });
    }
    for (const [responseId, cardId] of [["r1", "c1"], ["r2", "c1"], ["r3", "c2"]] as const) {
      expect((await appendFeedResponse(outputDb, responsesDb, {
        responseId, cardId, revision: 1, issuanceId: "c1-r1", kind: "answer", text: responseId, createdAt: "2026-12-23T14:00:00.000Z",
      })).ok).toBe(true);
    }
    const page = await run("tinycloud.feed.responses", context, { agent, cardId: "c2", limit: 2 });
    expect(page.output).toMatchObject({ count: 0, lastSequence: 2, hasMore: true });
    const rest = await run("tinycloud.feed.responses", context, { agent, cardId: "c2", limit: 2, afterSequence: 2 });
    expect(rest.output).toMatchObject({ count: 1, lastSequence: 3, hasMore: false });
  });

  test("writes leave the owner's responses database untouched", async () => {
    const { agent, outputDb, responsesDb, context } = await createFeedFixture();
    await run("tinycloud.feed.publish", context, { agent, ...card, needsResponse: true });
    const answer = {
      responseId: "r1", cardId: "c1", revision: 1, issuanceId: "c1-r1", kind: "answer" as const, text: "Yes", createdAt: "2026-12-23T14:00:00.000Z",
    };
    await appendFeedResponse(outputDb, responsesDb, answer);
    const calls: string[] = [];
    for (const method of ["query", "execute", "batch"] as const) {
      const original = responsesDb[method] as (...args: unknown[]) => unknown;
      responsesDb[method] = ((...args: unknown[]) => { calls.push(method); return original(...args); }) as never;
    }
    await run("tinycloud.feed.handling", context, { agent, cardId: "c1", revision: 1, issuanceId: "c1-r1", responseId: "r1", handlingId: "h1", phase: "succeeded" });
    await run("tinycloud.feed.reply", context, { agent, cardId: "c1", text: "Done.", replyTo: "r1" });
    expect(calls).toEqual([]);
    const listed = await run("tinycloud.feed.responses", context, { agent });
    expect(listed.output.responses).toEqual([{ ...answer, sequence: 1 }]);
    expect(calls).toEqual(["query"]);
  });

  test("names and sizes outside the Feed's limits are refused", async () => {
    const { agent, outputDb, context } = await createFeedFixture();
    const input = getOp("tinycloud.feed.publish").input;
    const accepts = (extra: Record<string, unknown>) => input.safeParse({ agent, ...card, ...extra }).success;
    expect(accepts({})).toBe(true);
    for (const name of ["", "a/b", "../x", "a b", "a?b", "a#b", "a%2Fb", "*", "x".repeat(129)]) expect(accepts({ agent: name })).toBe(false);
    const uri = "tinycloud:pkh:eip155:1:0x1111111111111111111111111111111111111111:";
    expect(accepts({ space: `${uri}applications` })).toBe(true);
    for (const space of ["a/b", `${uri}secrets/sql`, `${uri}secrets?x`, `${uri}secrets#x`, `${uri}secrets `, `${uri}*`]) {
      expect(accepts({ space })).toBe(false);
    }
    for (const space of ["account", "Secrets", `${uri}account`, `${uri}secrets`]) {
      for (const id of ["publish", "responses", "handling", "reply"]) {
        await expect(getOp(`tinycloud.feed.${id}`).authority!(context, { agent, space } as never)).rejects.toThrow(/account or secrets/);
      }
    }
    // Text that looks like SQL is stored as text.
    const quoted = `c'); DROP TABLE feed_cards; --`;
    expect((await run("tinycloud.feed.publish", context, { agent, ...card, cardId: quoted })).output.card.cardId).toBe(quoted);

    const large = { note: "x".repeat(300_000) };
    expect((await run("tinycloud.feed.publish", context, { agent, ...card, payload: large })).error).toMatchObject({ code: "INPUT_INVALID", message: expect.stringContaining("larger than") });
    expect((await run("tinycloud.feed.handling", context, { agent, cardId: "c1", revision: 1, issuanceId: "i", responseId: "r", handlingId: "h", phase: "failed", detail: large })).error.code).toBe("INPUT_INVALID");
    expect(getOp("tinycloud.feed.reply").input.safeParse({ agent, cardId: "c1", text: "x".repeat(2501) }).success).toBe(false);
    expect(await storedCards(outputDb)).toHaveLength(1);
  });

  test("failures say whether anything was written and never repeat the node's text", async () => {
    const { agent, outputDb, context } = await createFeedFixture();
    await run("tinycloud.feed.publish", context, { agent, ...card });
    const original = outputDb.execute;
    const failWith = (code: string, message = "private text", meta?: Record<string, unknown>) => {
      outputDb.execute = async () => ({ ok: false, error: { code, message, service: "sql", ...(meta ? { meta } : {}) } });
    };
    const publish = () => run("tinycloud.feed.publish", context, { agent, ...card, cardId: "c2" });
    const reply = () => run("tinycloud.feed.reply", context, { agent, cardId: "c1", text: "Hi.", issuanceId: "reply-1" });

    failWith("STORAGE_QUOTA_EXCEEDED");
    expect((await publish()).error).toMatchObject({ code: "STORAGE_QUOTA_EXCEEDED", retryable: false });
    expect((await reply()).error).toMatchObject({ code: "STORAGE_QUOTA_EXCEEDED", retryable: false });
    failWith("INVALID_INPUT");
    expect((await publish()).error).toMatchObject({ code: "NODE_ERROR", retryable: true });
    failWith("SQL_REQUEST_TOO_LARGE");
    expect((await publish()).error).toMatchObject({ code: "INPUT_INVALID", retryable: false });
    failWith("SQL_ERROR", "SQL execute failed: 400 - no such table: feed_cards");
    expect((await publish()).error).toMatchObject({ code: "NODE_ERROR", retryable: false, details: { reason: "sql_database_missing" } });
    failWith("OUTCOME_UNKNOWN");
    expect((await publish()).error).toMatchObject({ code: "NODE_ERROR", retryable: false });
    for (const code of ["OUTCOME_UNKNOWN", "NETWORK_ERROR"]) {
      failWith(code);
      const failed = await reply();
      expect(failed.error).toMatchObject({ code: "NODE_ERROR", retryable: false });
      expect(failed.error.message).toContain('issuanceId "reply-1"');
      expect(JSON.stringify(failed)).not.toContain("private text");
    }

    // The write was stored but its answer was lost: repeating it with the same issuanceId finds it.
    outputDb.execute = async (sql, params) => {
      await original(sql, params);
      return { ok: false, error: { code: "OUTCOME_UNKNOWN", message: "private text", service: "sql" } };
    };
    expect((await reply()).status).toBe("error");
    outputDb.execute = original;
    expect((await reply()).output.replyCount).toBe(1);
    expect(await storedCards(outputDb)).toHaveLength(2);
  });
});
