import { afterEach, expect, test } from "bun:test";
import { initializeFeedDatabases, listFeedCards, publishFeedCard, appendFeedResponse } from "../../../sdk-services/src/feed";
import type { FeedCard, FeedDatabase } from "../../../sdk-services/src/feed";
import { sqliteHandle, unwrap } from "../../../sdk-services/src/feed/sqlite.test-helper";
import { CLIError } from "../output/errors.js";
import { latestPublishedCard, withdrawFeedCard } from "./withdraw.js";

const closers: Array<() => void> = [];
afterEach(() => { for (const close of closers.splice(0)) close(); });

async function feed() {
  const output = sqliteHandle();
  const responses = sqliteHandle();
  closers.push(output.close, responses.close);
  unwrap(await initializeFeedDatabases({ output: output.handle, responses: responses.handle }));
  return { output: output.handle, responses: responses.handle };
}

const decision: FeedCard = {
  cardId: "old", revision: 1, issuanceId: "old-r1", kind: "decision", needsResponse: true, title: "Pick", body: "One of two",
  choices: [{ id: "a", label: "A" }, { id: "b", label: "B" }], urgency: 2, createdAt: "2026-12-01T00:00:00Z",
  payload: { priority: 2, expiresAt: "2099-01-01T00:00:00Z" },
};
const now = new Date("2026-12-05T12:00:00Z");

async function current(output: FeedDatabase, cardId: string) {
  return unwrap(await listFeedCards(output)).find((card) => card.cardId === cardId)!;
}

test("withdraw writes a newer revision that is closed and expired, and leaves the earlier one readable", async () => {
  const { output } = await feed();
  unwrap(await publishFeedCard(output, decision));
  const result = await withdrawFeedCard(output, "old", { now });
  expect(result).toMatchObject({ cardId: "old", revision: 2, alreadyWithdrawn: false, withdrawnAt: "2026-12-05T12:00:00.000Z" });
  const latest = await current(output, "old");
  expect(latest).toMatchObject({ revision: 2, issuanceId: "old-r1-withdrawn", needsResponse: false, title: "Pick" });
  expect(latest.payload).toMatchObject({ priority: 2, expiresAt: "2026-12-05T11:55:00.000Z", withdrawn: { at: "2026-12-05T12:00:00.000Z" } });
  // The feed lists one card for the ID, and the first revision is still stored.
  expect(unwrap(await listFeedCards(output))).toHaveLength(1);
  const stored = unwrap(await output.query<string>("SELECT revision FROM feed_cards WHERE card_id = 'old' ORDER BY revision"));
  expect(stored.rows.map((row) => Number(row[0]))).toEqual([1, 2]);
});

test("withdrawing again reports the withdrawal and writes nothing", async () => {
  const { output } = await feed();
  unwrap(await publishFeedCard(output, decision));
  await withdrawFeedCard(output, "old", { now });
  const again = await withdrawFeedCard(output, "old", { now: new Date("2026-12-06T00:00:00Z") });
  expect(again).toMatchObject({ revision: 2, alreadyWithdrawn: true, withdrawnAt: "2026-12-05T12:00:00.000Z" });
  expect(unwrap(await output.query("SELECT 1 FROM feed_cards WHERE card_id = 'old'")).rows).toHaveLength(2);
});

test("withdraw builds on the newest revision, not the first", async () => {
  const { output } = await feed();
  unwrap(await publishFeedCard(output, decision));
  unwrap(await publishFeedCard(output, { ...decision, revision: 2, issuanceId: "old-r2", title: "Pick again" }));
  const result = await withdrawFeedCard(output, "old", { now });
  expect(result.revision).toBe(3);
  expect(await current(output, "old")).toMatchObject({ revision: 3, issuanceId: "old-r2-withdrawn", title: "Pick again" });
});

test("the withdrawn revision takes no answer", async () => {
  const { output, responses } = await feed();
  unwrap(await publishFeedCard(output, decision));
  await withdrawFeedCard(output, "old", { now });
  const answer = { cardId: "old", revision: 2, issuanceId: "old-r1-withdrawn", responseId: "r1", kind: "answer" as const, choiceId: "a", createdAt: "2026-12-05T13:00:00Z" };
  const refused = await appendFeedResponse(output, responses, answer);
  expect(refused.ok).toBe(false);
});

test("withdraw records what replaced the card", async () => {
  const { output } = await feed();
  unwrap(await publishFeedCard(output, decision));
  await withdrawFeedCard(output, "old", { now, supersededBy: "new" });
  expect((await current(output, "old")).payload?.withdrawn).toEqual({ at: "2026-12-05T12:00:00.000Z", supersededBy: "new" });
});

test("withdrawing a card that was never published is NOT_FOUND and writes nothing", async () => {
  const { output } = await feed();
  unwrap(await publishFeedCard(output, decision));
  const error = await withdrawFeedCard(output, "missing", { now }).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(CLIError);
  expect((error as CLIError).code).toBe("NOT_FOUND");
  expect(unwrap(await output.query("SELECT 1 FROM feed_cards")).rows).toHaveLength(1);
});

test("withdraw keeps a card whose editable choice settings live in payload.edit", async () => {
  const { output } = await feed();
  unwrap(await publishFeedCard(output, { ...decision, payload: { edit: { choiceId: "a", prefill: "draft" } } }));
  await withdrawFeedCard(output, "old", { now });
  expect((await current(output, "old")).payload?.edit).toEqual({ choiceId: "a", prefill: "draft" });
});

test("the replacement check and withdrawal read one exact card, with the last publication winning", async () => {
  const { output } = await feed();
  const id = "One_%'🌱";
  const last = { ...decision, cardId: id, issuanceId: "last" };
  for (const card of [decision, { ...last, revision: 9, issuanceId: "higher" }, last, { ...last, cardId: id + "-suffix" }]) {
    unwrap(await publishFeedCard(output, card));
  }
  const counts: number[] = [];
  const tracked: FeedDatabase = {
    ...output,
    async query<T>(...args: Parameters<FeedDatabase["query"]>) {
      const result = await output.query<T>(...args);
      counts.push(unwrap(result).rows.length);
      return result;
    },
  };
  expect(await latestPublishedCard(tracked, "ol")).toBeUndefined();
  expect(await latestPublishedCard(tracked, id.toLowerCase())).toBeUndefined();
  expect(await latestPublishedCard(tracked, id)).toEqual(last);
  const withdrawn = await withdrawFeedCard(tracked, id, { now, supersededBy: "new" });
  expect(withdrawn).toMatchObject({ revision: 2, issuanceId: "last-withdrawn" });
  // Missing IDs, preflight, fresh read before withdrawal, publication readback.
  expect(counts).toEqual([0, 0, 1, 1, 1]);
});

test("withdraw refuses malformed or mismatched stored cards without writing", async () => {
  const { output } = await feed();
  unwrap(await publishFeedCard(output, decision));
  for (const json of ["{", JSON.stringify({ ...decision, cardId: "other" }), JSON.stringify({ ...decision, revision: 9 })]) {
    unwrap(await output.execute("UPDATE feed_cards SET card_json = ?", [json]));
    await expect(withdrawFeedCard(output, "old", { now })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(unwrap(await output.query("SELECT 1 FROM feed_cards")).rows).toHaveLength(1);
  }
});
