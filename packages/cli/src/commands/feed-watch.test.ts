import { afterEach, expect, test } from "bun:test";
import {
  appendFeedResponse, initializeFeedDatabases, publishFeedCard, type FeedCard, type FeedHooks,
} from "@tinycloud/sdk-services/feed";
import { feedCli, unwrap } from "../test-support/feed-cli.js";

let cli: Awaited<ReturnType<typeof feedCli>> | undefined;
afterEach(() => { cli?.close(); cli = undefined; });

const card: FeedCard = {
  cardId: "card-watch", revision: 1, issuanceId: "issuance-watch", kind: "decision", needsResponse: true,
  title: "Create draft?", body: "A reversible draft only.", urgency: 1, createdAt: "2026-12-25T12:00:00Z",
};

/** A stream that is ready at once and stays open until the watch closes it. */
const open = (onOpen?: () => void): FeedHooks => ({
  async *subscribe(_subscriptions, options) {
    const closed = Promise.withResolvers<void>();
    options?.signal?.addEventListener("abort", () => closed.resolve(), { once: true });
    options?.onReady?.();
    onOpen?.();
    await closed.promise;
  },
});

async function watch(hooks: FeedHooks, answers: number, ...args: string[]) {
  cli ??= await feedCli(hooks);
  const { output, responses, run } = cli;
  unwrap(await initializeFeedDatabases({ output, responses }));
  unwrap(await publishFeedCard(output, card));
  for (let n = 1; n <= answers; n += 1) {
    unwrap(await appendFeedResponse(output, responses, {
      cardId: card.cardId, revision: card.revision, issuanceId: card.issuanceId,
      responseId: `answer-${n}`, kind: "answer", text: "Yes", createdAt: card.createdAt,
    }));
  }
  return run("watch", "--recipient", "runtime-one", ...args);
}
const line = (count: string, early = "") =>
  `feed watch --once handed over ${count}. It has stopped${early} and is no longer watching. Start the watch again for further replies.\n`;

// TC-4523: agents waited for replies from a `--once` watch that had already ended.
test("feed watch --once says on stderr that it has ended, and stdout stays one JSON line per reply", async () => {
  const result = await watch(open(), 2, "--once");
  expect(result.exitCode).toBeUndefined();
  expect(result.stdout.trim().split("\n").map((line) => JSON.parse(line).responseId)).toEqual(["answer-1", "answer-2"]);
  expect(result.stderr).toEndWith(line("2 replies"));
});

test("feed watch --once says that it stopped early when a read fails after the first message", async () => {
  cli = await feedCli(open());
  const { responses } = cli;
  unwrap(await responses.execute("CREATE TABLE feed_inbox (sequence INTEGER PRIMARY KEY, message_id TEXT, text TEXT, created_at TEXT)"));
  unwrap(await responses.execute("INSERT INTO feed_inbox VALUES (1, 'message-1', 'Hello', '2026-12-25T12:00:00Z')"));
  const { query } = responses;
  responses.query = (async (sql: string, ...rest: []) => sql.includes("r.sequence > ?")
    ? { ok: false, error: { code: "NETWORK_ERROR", message: "connection lost", service: "sql" } }
    : query.call(responses, sql, ...rest)) as typeof query;
  const result = await watch(open(), 1, "--once");
  expect(result.exitCode).toBeUndefined();
  expect(JSON.parse(result.stdout)).toMatchObject({ messageId: "message-1" });
  expect(result.stderr).toEndWith(line("1 reply", " early because a request to the node failed"));
});

test("feed watch --once stopped before any reply says so, and a watch without --once says nothing", async () => {
  const stopped = open(() => { process.emit("SIGTERM"); });
  expect((await watch(stopped, 0, "--once")).stderr).toEndWith(line("0 replies"));
  cli?.close();
  cli = undefined;
  expect((await watch(stopped, 0)).stderr).not.toContain("--once");
});

test("feed watch --once counts only replies its runner accepted, and doesn't echo the runner", async () => {
  for (const [runner, count] of [
    [["/nonexistent/runner", "private-value"], "0 replies"],
    [[process.execPath, "-e", "process.exit(1)", "private-value"], "0 replies"],
    [[process.execPath, "-e", "process.exit(0)", "private-value"], "1 reply"],
  ] as const) {
    const result = await watch(open(), 1, "--once", "--runner", JSON.stringify(runner));
    expect(result.exitCode).toBeUndefined();
    expect(result.stderr).toEndWith(line(count));
    expect(result.stderr).not.toContain("private-value");
    cli?.close();
    cli = undefined;
  }
});
