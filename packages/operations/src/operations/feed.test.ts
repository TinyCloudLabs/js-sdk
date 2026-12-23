import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { makePkhSpaceId } from "@tinycloud/node-sdk";
import { appendFeedResponse, initializeFeedDatabases, type FeedDatabase } from "@tinycloud/sdk-services/feed";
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
});
