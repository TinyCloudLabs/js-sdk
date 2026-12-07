import { afterEach, expect, test } from "bun:test";
import { appendFeedMessage, appendFeedResponse, deliverFeedResponse, initializeFeedDatabases, initializeFeedHandoff, listenFeedResponses, publishFeedCard } from "./index";
import { ErrorCodes, err } from "../types";
import { sqliteHandle, unwrap } from "./sqlite.test-helper";
import type { HookEvent } from "../hooks/types";
import type { QueryOptions, SqlValue } from "../sql/types";
import type { FeedCard, FeedDirectMessage, FeedHooks, FeedResponse } from "./types";

const close: Array<() => void> = [];
afterEach(() => { for (const dispose of close.splice(0).reverse()) dispose(); });

const owner = "did:pkh:eip155:1:0x1234567890123456789012345678901234567890";
const subscription = { space: `tinycloud:${owner.slice("did:".length)}:applications`, service: "sql" as const, pathPrefix: "app/feed_responses_agentone" };
const card: FeedCard = { cardId: "card", revision: 1, issuanceId: "first", kind: "ask", needsResponse: true, title: "A card", body: "", urgency: 0, createdAt: "2026-12-07T16:00:00.000Z" };
const createdAt = card.createdAt;
const text = "Can you answer this?";

function db() {
  const fixture = sqliteHandle();
  close.push(fixture.close);
  return fixture.handle;
}

async function fixture() {
  const output = db(), responses = db(), handoff = db();
  unwrap(await initializeFeedDatabases({ output, responses }));
  return {
    output, responses, handoff,
    async inbox(id: string) {
      unwrap(await responses.batch([
        { sql: "CREATE TABLE IF NOT EXISTS feed_inbox (sequence INTEGER PRIMARY KEY AUTOINCREMENT, message_id TEXT NOT NULL UNIQUE, text TEXT NOT NULL, created_at TEXT NOT NULL)" },
        { sql: "INSERT INTO feed_inbox (message_id, text, created_at) VALUES (?, ?, ?)", params: [id, text, createdAt] },
      ]));
    },
    async echo(id: string) {
      return unwrap(await appendFeedMessage(output, responses, {
        cardId: card.cardId, revision: card.revision, issuanceId: card.issuanceId,
        responseId: id, kind: "message", createdAt, text,
      }, { type: "feed.direct_message", version: 1, data: { messageId: id, text, createdAt } }));
    },
  };
}

function drain(f: Awaited<ReturnType<typeof fixture>>, receive?: (message: FeedDirectMessage) => "unconfirmed") {
  const messages: FeedDirectMessage[] = [];
  const responses: FeedResponse[] = [];
  const hooks: FeedHooks = {
    async *subscribe(_subscriptions, options) {
      options?.onReady?.();
    },
  };
  return listenFeedResponses({
    responses: f.responses, handoff: f.handoff, recipient: "agent", hooks, subscription,
    signal: AbortSignal.timeout(1_000), once: true,
    deliver: async (response) => { responses.push(response); return "delivered"; },
    directMessages: { sender: owner, deliver: async (message) => { messages.push(message); return receive?.(message) ?? "delivered"; } },
  }).then(() => ({ messages, responses }));
}

function message(messageId: string): FeedDirectMessage {
  return { kind: "direct_message", messageId, text, sender: owner, createdAt };
}

test("cardless inbox hands off once, and a delayed echo never wakes the recipient again", async () => {
  const f = await fixture();
  await f.inbox("standalone");
  expect(await drain(f)).toEqual({ messages: [message("standalone")], responses: [] });
  unwrap(await publishFeedCard(f.output, card));
  await f.echo("standalone");
  expect(await drain(f)).toEqual({ messages: [], responses: [] });
});

test("suppresses only the exact echo and exposes the stored issuance, even if a newer card exists", async () => {
  const f = await fixture();
  unwrap(await publishFeedCard(f.output, card));
  await f.inbox("linked");
  await f.echo("linked");
  const unrelated = await f.echo("unrelated-same-text-and-time");
  unwrap(await publishFeedCard(f.output, { ...card, revision: 2, issuanceId: "latest" }));
  expect(await drain(f)).toEqual({
    messages: [{ ...message("linked"), responseId: "linked", cardId: "card", revision: 1, issuanceId: "first" }],
    responses: [unrelated],
  });
});

test("an ambiguous handoff is not replayed on restart; two identical prompts with different IDs still deliver", async () => {
  const f = await fixture();
  await f.inbox("first");
  await f.inbox("second");
  expect((await drain(f, () => "unconfirmed")).messages).toEqual([message("first"), message("second")]);
  expect((await drain(f)).messages).toEqual([]);
});

test("a previously delivered legacy echo does not get replayed during an upgrade", async () => {
  const f = await fixture();
  unwrap(await initializeFeedHandoff(f.handoff));
  unwrap(await publishFeedCard(f.output, card));
  await f.inbox("migrated");
  const response = await f.echo("migrated");
  unwrap(await deliverFeedResponse({ handoff: f.handoff, recipient: "agent", response, deliver: async () => "delivered" }));
  expect(await drain(f)).toEqual({ messages: [], responses: [] });
});

test("a live watch catches the first inbox write on its existing SQL subscription", async () => {
  const f = await fixture();
  const synced = Promise.withResolvers<void>();
  const delivered = Promise.withResolvers<FeedDirectMessage>();
  const abort = new AbortController();
  let hook!: ReadableStreamDefaultController<HookEvent>;
  const stream = new ReadableStream<HookEvent>({ start(controller) { hook = controller; } });
  const hooks: FeedHooks = {
    async *subscribe(_subscriptions, options) {
      options?.onReady?.();
      options?.signal?.addEventListener("abort", () => hook.close(), { once: true });
      yield* stream;
    },
  };
  const watching = listenFeedResponses({
    responses: f.responses, handoff: f.handoff, recipient: "agent", hooks, subscription, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(1_000)]),
    onWake: () => { synced.resolve(); },
    deliver: async () => { throw new Error("unexpected response"); },
    directMessages: { sender: owner, deliver: async (event) => { delivered.resolve(event); return "delivered"; } },
  });
  try {
    await synced.promise;
    await f.inbox("new");
    hook.enqueue({ type: "write", id: "wake", ...subscription, path: subscription.pathPrefix,
      actor: owner, ability: "tinycloud.sql/write", epoch: "epoch", eventIndex: 1, timestamp: createdAt });
    expect(await Promise.race([delivered.promise, watching])).toEqual(message("new"));
  } finally {
    abort.abort();
    await watching;
  }
});

test("cancelling an in-flight inbox read ends watch without a failed handoff", async () => {
  const f = await fixture();
  await f.inbox("pending");
  const entered = Promise.withResolvers<void>();
  const abort = new AbortController();
  const responses: typeof f.responses = {
    ...f.responses,
    async query<T>(sql: string, params?: SqlValue[], options?: QueryOptions) {
      if (!sql.includes("FROM feed_inbox")) return f.responses.query<T>(sql, params, options);
      entered.resolve();
      await new Promise<void>((resolve) => options?.signal?.addEventListener("abort", () => resolve(), { once: true }));
      return err({ code: ErrorCodes.ABORTED, message: "Aborted by caller", service: "sql" });
    },
  };
  const hooks: FeedHooks = { async *subscribe(_subscriptions, options) { options?.onReady?.(); } };
  let delivered = false;
  const watching = listenFeedResponses({
    responses, handoff: f.handoff, recipient: "agent", hooks, subscription, signal: abort.signal,
    deliver: async () => "delivered",
    directMessages: { sender: owner, deliver: async () => { delivered = true; return "delivered"; } },
  });
  await Promise.race([entered.promise, watching]);
  abort.abort();
  await watching;
  expect(delivered).toBe(false);
  expect((await drain(f)).messages).toEqual([message("pending")]);
});
