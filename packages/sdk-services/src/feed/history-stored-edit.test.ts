import { afterEach, expect, test } from "bun:test";
import * as feed from "./index";
import { sqliteHandle, unwrap } from "./sqlite.test-helper";
import type { FeedCard } from "./types";

// A stored card with malformed edit settings (written by an older SDK or a raw write) must not fail a history read:
// edits are refused on write and read leniently.
const cleanup: Array<() => void> = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });

const good: FeedCard = {
  cardId: "good-card", revision: 1, issuanceId: "good-card-r1", kind: "decision", needsResponse: true,
  title: "A card", body: "", choices: [{ id: "approve", label: "Approve" }], urgency: 1, createdAt: "2026-12-01T12:00:00Z",
};
const bad = { ...good, cardId: "bad-card", issuanceId: "bad-card-r1", choices: [{ id: "approve", label: "Approve", edit: { maxLength: 0 } }] } as unknown as FeedCard;

async function withRawRow() {
  const output = sqliteHandle();
  const responses = sqliteHandle();
  cleanup.push(output.close, responses.close);
  unwrap(await feed.initializeFeedDatabases({ output: output.handle, responses: responses.handle }));
  unwrap(await feed.publishFeedCard(output.handle, good));
  unwrap(await output.handle.execute("INSERT INTO feed_cards (card_id, revision, issuance_id, card_json) VALUES (?, ?, ?, ?)",
    [bad.cardId, bad.revision, bad.issuanceId, JSON.stringify(bad)]));
  return { output: output.handle, responses: responses.handle };
}

test("history reads a page holding a stored card with a malformed choices[].edit", async () => {
  const { output } = await withRawRow();
  const history = await feed.listFeedCardHistory(output, { limit: 100 });
  expect(history.ok).toBe(true);
  if (!history.ok) return;
  expect(history.data.cards.map((card) => card.cardId)).toEqual(["bad-card", "good-card"]);
  // Kept as stored, and no reader treats that choice as editable.
  expect(history.data.cards[0]).toEqual(bad);
  expect(feed.feedChoiceEdit(history.data.cards[0]!, "approve")).toBeNull();
  expect((await feed.listFeedCards(output)).ok).toBe(true);
});

test("the same malformed edit is still refused on write", async () => {
  const { output } = await withRawRow();
  const refused = await feed.publishFeedCard(output, { ...bad, cardId: "new-bad", issuanceId: "new-bad-r1" });
  expect(refused.ok).toBe(false);
  for (const edit of [{ maxLength: 0 }, { maxLength: 1.5 }, { prefill: "too long", maxLength: 3 }, "edit", null]) {
    const card = { ...good, cardId: "w", issuanceId: "w-r1", choices: [{ id: "approve", label: "Approve", edit }] } as unknown as FeedCard;
    expect((await feed.publishFeedCard(output, card)).ok).toBe(false);
  }
});

test("an answer on the malformed choice can't carry edited text", async () => {
  const { output, responses } = await withRawRow();
  const base = { cardId: bad.cardId, revision: 1, issuanceId: bad.issuanceId, kind: "answer" as const, choiceId: "approve", createdAt: "2026-12-01T12:01:00Z" };
  expect((await feed.appendFeedResponse(output, responses, { ...base, responseId: "r-text", text: "words" })).ok).toBe(false);
  expect((await feed.appendFeedResponse(output, responses, { ...base, responseId: "r-plain" })).ok).toBe(true);
});
