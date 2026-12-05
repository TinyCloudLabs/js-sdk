import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appendFeedResponse,
  deliverFeedResponse,
  getFeedCardState,
  getFeedHandoff,
  initializeFeedDatabases,
  initializeFeedHandoff,
  publishFeedCard,
  readFeedResponseHandling,
  recordFeedHandling,
} from "@tinycloud/sdk-services/feed";
import type { FeedCard, FeedDatabase, FeedResponse } from "@tinycloud/sdk-services/feed";
import { autoAckFeedResponse, autoAckHandlingId, wrapDeliverWithAutoAck } from "./auto-ack.js";
import { openFeedHandoff, type LocalFeedHandoff } from "./local.js";
import { deliverFeedWebhook } from "./webhook.js";

const directories: string[] = [];
const handles: LocalFeedHandoff[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0).reverse()) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const handle of handles.splice(0).reverse()) handle.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

async function setupFeedDatabases() {
  const dir = mkdtempSync(join(tmpdir(), "tc2205-auto-ack-"));
  directories.push(dir);
  const output = await openFeedHandoff(join(dir, "output.sqlite"));
  const responses = await openFeedHandoff(join(dir, "responses.sqlite"));
  const handoff = await openFeedHandoff(join(dir, "handoff.sqlite"));
  handles.push(output, responses, handoff);
  expect((await initializeFeedDatabases({ output: output.handle, responses: responses.handle })).ok).toBe(true);
  expect((await initializeFeedHandoff(handoff.handle)).ok).toBe(true);

  const card: FeedCard = {
    cardId: "card-ack-01",
    revision: 1,
    issuanceId: "issuance-ack-01",
    kind: "decision",
    needsResponse: true,
    title: "Approve action?",
    body: "Confirm reversible draft.",
    choices: [{ id: "approve", label: "Approve" }],
    urgency: 1,
    createdAt: "2026-11-01T10:00:00Z",
  };
  expect((await publishFeedCard(output.handle, card)).ok).toBe(true);
  const appended = await appendFeedResponse(output.handle, responses.handle, {
    responseId: "resp-ack-01",
    cardId: card.cardId,
    revision: card.revision,
    issuanceId: card.issuanceId,
    kind: "answer",
    choiceId: "approve",
    text: "sensitive-owner-answer-content",
    createdAt: "2026-11-01T10:01:00Z",
  });
  if (!appended.ok) throw new Error(`appendFeedResponse failed: ${appended.error.message}`);
  return { dir, output: output.handle, responses: responses.handle, handoff: handoff.handle, card, response: appended.data };
}

describe("feed watch --auto-ack", () => {
  test("records deterministic acknowledged handling only after delivery confirms", async () => {
    const { output, responses, handoff, card, response } = await setupFeedDatabases();
    const warnings: string[] = [];

    const deliver = wrapDeliverWithAutoAck({
      output,
      recipient: "runtime-a",
      deliver: async () => "delivered",
      now: () => new Date("2026-11-01T10:02:00.000Z"),
      onWarning: (line) => warnings.push(line),
    });

    const result = await deliverFeedResponse({ handoff, recipient: "runtime-a", response, deliver });
    expect(result).toMatchObject({ ok: true, data: { state: "delivered" } });
    expect(warnings).toEqual([]);

    const handling = await readFeedResponseHandling(output, response);
    expect(handling).toEqual({
      ok: true,
      data: {
        acknowledgement: {
          handlingId: autoAckHandlingId("runtime-a", response.responseId),
          responseId: response.responseId,
          cardId: card.cardId,
          revision: card.revision,
          issuanceId: card.issuanceId,
          phase: "acknowledged",
          createdAt: "2026-11-01T10:02:00.000Z",
        },
        outcome: null,
      },
    });
    const state = await getFeedCardState(output, responses, card);
    expect(state).toMatchObject({
      ok: true,
      data: {
        acknowledgement: { handlingId: "auto-ack:runtime-a:resp-ack-01", phase: "acknowledged" },
        outcome: null,
      },
    });
  });

  test("never acknowledges when delivery is unconfirmed or throws", async () => {
    const { output, handoff, response } = await setupFeedDatabases();

    const unconfirmedDeliver = wrapDeliverWithAutoAck({
      output,
      recipient: "runtime-a",
      deliver: async () => "unconfirmed",
    });
    expect(await deliverFeedResponse({ handoff, recipient: "runtime-a", response, deliver: unconfirmedDeliver }))
      .toMatchObject({ ok: true, data: { state: "unconfirmed" } });
    expect(await readFeedResponseHandling(output, response)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });

    const throwingDeliver = wrapDeliverWithAutoAck({
      output,
      recipient: "runtime-b",
      deliver: async () => { throw new Error("boom"); },
    });
    expect(await deliverFeedResponse({ handoff, recipient: "runtime-b", response, deliver: throwingDeliver }))
      .toMatchObject({ ok: true, data: { state: "unconfirmed" } });
    expect(await readFeedResponseHandling(output, response)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  test("re-running auto-ack with a newer timestamp is idempotent and never conflicts", async () => {
    const { output, response } = await setupFeedDatabases();
    const warnings: string[] = [];

    const first = await autoAckFeedResponse(output, "runtime-a", response, {
      now: () => new Date("2026-11-01T10:02:00.000Z"),
      onWarning: (line) => warnings.push(line),
    });
    expect(first).toEqual({ status: "acknowledged", handlingId: "auto-ack:runtime-a:resp-ack-01" });

    // Even with a different timestamp, pre-check sees the existing acknowledgement and avoids a content conflict.
    const second = await autoAckFeedResponse(output, "runtime-a", response, {
      now: () => new Date("2026-11-01T10:09:00.000Z"),
      onWarning: (line) => warnings.push(line),
    });
    expect(second).toEqual({ status: "already_acknowledged" });
    expect(warnings).toEqual([]);

    const stored = await readFeedResponseHandling(output, response);
    expect(stored).toMatchObject({
      ok: true,
      data: { acknowledgement: { handlingId: "auto-ack:runtime-a:resp-ack-01", createdAt: "2026-11-01T10:02:00.000Z" } },
    });
  });

  test("handles concurrent duplicate handlingId write gracefully without warning", async () => {
    const { output, response } = await setupFeedDatabases();
    // Simulate another watcher racing in right after our initial pre-check returns empty.
    let queries = 0;
    const racedOutput: FeedDatabase = {
      query: async (sql, params) => {
        queries += 1;
        if (queries === 1) {
          // First read sees no rows; immediately insert an existing auto-ack with an earlier timestamp.
          await recordFeedHandling(output, {
            handlingId: autoAckHandlingId("runtime-a", response.responseId),
            responseId: response.responseId,
            cardId: response.cardId,
            revision: response.revision,
            issuanceId: response.issuanceId,
            phase: "acknowledged",
            createdAt: "2026-11-01T10:01:30.000Z",
          });
          return { ok: true, data: { columns: ["handling_json"], rows: [], rowCount: 0 } };
        }
        return output.query(sql, params);
      },
      execute: (sql, params) => output.execute(sql, params),
      batch: (statements) => output.batch(statements),
    };

    const warnings: string[] = [];
    const outcome = await autoAckFeedResponse(racedOutput, "runtime-a", response, {
      now: () => new Date("2026-11-01T10:02:00.000Z"),
      onWarning: (line) => warnings.push(line),
    });
    expect(outcome).toEqual({ status: "already_acknowledged" });
    expect(warnings).toEqual([]);
  });

  test("transient handling failure after delivery warns safely and still marks handoff delivered", async () => {
    const { handoff, response } = await setupFeedDatabases();
    const brokenOutput: FeedDatabase = {
      query: async () => ({
        ok: false,
        error: { code: "NETWORK_ERROR", message: "transient failure mentioning secret-context", service: "sql" },
      }),
      execute: async () => ({
        ok: false,
        error: { code: "NETWORK_ERROR", message: "transient failure", service: "sql" },
      }),
      batch: async () => ({
        ok: false,
        error: { code: "NETWORK_ERROR", message: "transient failure", service: "sql" },
      }),
    };

    const warnings: string[] = [];
    const deliver = wrapDeliverWithAutoAck({
      output: brokenOutput,
      recipient: "runtime-a",
      deliver: async () => "delivered",
      onWarning: (line) => warnings.push(line),
    });

    const result = await deliverFeedResponse({ handoff, recipient: "runtime-a", response, deliver });
    expect(result).toMatchObject({ ok: true, data: { state: "delivered" } });
    expect(await getFeedHandoff(handoff, response.responseId, "runtime-a"))
      .toMatchObject({ ok: true, data: { state: "delivered" } });
    expect(warnings).toEqual([`feed watch: auto-ack failed for response ${response.responseId} (NETWORK_ERROR)`]);
    expect(warnings[0]).not.toContain(response.text!);
    expect(warnings[0]).not.toContain("secret-context");
  });

  test("composes webhook delivery and auto-ack: acks on 2xx, skips ack on 5xx", async () => {
    const { output, handoff, response } = await setupFeedDatabases();
    let statusCode = 500;
    const server = createServer((_req, res) => {
      res.writeHead(statusCode);
      res.end();
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected TCP server address");
    const url = `http://127.0.0.1:${address.port}/hook`;
    const warnings: string[] = [];

    const makeDeliver = (recipient: string) => wrapDeliverWithAutoAck({
      output,
      recipient,
      deliver: (item: FeedResponse) => deliverFeedWebhook(
        { url, secret: "combo-secret", format: "standard" },
        item,
        { onWarning: (line) => warnings.push(line) },
      ),
      onWarning: (line) => warnings.push(line),
    });

    // 500 -> unconfirmed, no ack recorded.
    expect(await deliverFeedResponse({ handoff, recipient: "r-fail", response, deliver: makeDeliver("r-fail") }))
      .toMatchObject({ ok: true, data: { state: "unconfirmed" } });
    expect(await readFeedResponseHandling(output, response)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });

    // 200 -> delivered, ack recorded.
    statusCode = 200;
    expect(await deliverFeedResponse({ handoff, recipient: "r-ok", response, deliver: makeDeliver("r-ok") }))
      .toMatchObject({ ok: true, data: { state: "delivered" } });
    expect(await readFeedResponseHandling(output, response)).toMatchObject({
      ok: true,
      data: { acknowledgement: { handlingId: "auto-ack:r-ok:resp-ack-01", phase: "acknowledged" } },
    });
  });
});
