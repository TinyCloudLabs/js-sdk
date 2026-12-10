import { afterEach, describe, expect, test } from "bun:test";
import * as feed from "./index";
import { sqliteHandle, unwrap } from "./sqlite.test-helper";
import type { FeedCard, FeedResponse, NewFeedResponse } from "./types";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });

const base: FeedCard = {
  cardId: "card-edit", revision: 1, issuanceId: "issuance-edit",
  kind: "decision", needsResponse: true, title: "Post this update?", body: "A short post for the project channel.",
  choices: [
    { id: "post", label: "Post it" },
    { id: "edit", label: "Request edits", edit: { prefill: "Shipped the new sync engine.", maxLength: 40, placeholder: "Your version" } },
  ],
  urgency: 1, createdAt: "2026-12-03T12:00:00Z",
};

async function databases(card: FeedCard = base) {
  const output = sqliteHandle();
  const responses = sqliteHandle();
  cleanup.push(output.close, responses.close);
  unwrap(await feed.initializeFeedDatabases({ output: output.handle, responses: responses.handle }));
  const published = await feed.publishFeedCard(output.handle, card);
  return { output: output.handle, responses: responses.handle, published };
}

const answer = (overrides: Partial<NewFeedResponse>): NewFeedResponse => ({
  cardId: base.cardId, revision: base.revision, issuanceId: base.issuanceId,
  responseId: "response-edit", kind: "answer", createdAt: "2026-12-03T12:01:00Z", ...overrides,
});

describe("editable choices", () => {
  test("the card schema keeps choices[].edit instead of stripping it", () => {
    const parsed = feed.feedCardSchema.parse(base);
    expect(parsed.choices?.[1]?.edit).toEqual({ prefill: "Shipped the new sync engine.", maxLength: 40, placeholder: "Your version" });
  });

  test("an edited answer carries choiceId and text, within the choice's limit", async () => {
    const { output, responses, published } = await databases();
    expect(published.ok).toBe(true);
    const saved = unwrap(await feed.appendFeedResponse(output, responses, answer({ choiceId: "edit", text: "Shipped the sync engine today." })));
    expect(saved).toMatchObject({ choiceId: "edit", text: "Shipped the sync engine today." });
  });

  test("edited text over the choice's maxLength is refused", async () => {
    const { output, responses } = await databases();
    const refused = await feed.appendFeedResponse(output, responses, answer({ choiceId: "edit", text: "x".repeat(41) }));
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error.code).toBe("INVALID_INPUT");
      expect(refused.error.message).not.toContain("xxxx");
    }
  });

  test("without maxLength the hard cap FEED_EDIT_TEXT_MAX applies", async () => {
    const card: FeedCard = { ...base, choices: [{ id: "post", label: "Post it" }, { id: "edit", label: "Request edits", edit: {} }] };
    const { output, responses } = await databases(card);
    expect((await feed.appendFeedResponse(output, responses, answer({ choiceId: "edit", text: "y".repeat(feed.FEED_EDIT_TEXT_MAX) }))).ok).toBe(true);
    const over = await feed.appendFeedResponse(output, responses, answer({ responseId: "response-edit-2", choiceId: "edit", text: "y".repeat(feed.FEED_EDIT_TEXT_MAX + 1) }));
    expect(over.ok).toBe(false);
  });

  test("answers without edits keep their earlier behavior", async () => {
    const { output, responses } = await databases();
    expect((await feed.appendFeedResponse(output, responses, answer({ choiceId: "post" }))).ok).toBe(true);
    // Text on a choice that is not editable was accepted before and still is.
    expect((await feed.appendFeedResponse(output, responses, answer({ responseId: "response-plain-text", kind: "followup", choiceId: "post", text: "z".repeat(200), supersedesResponseId: "response-edit" }))).ok).toBe(true);
  });

  test("publishing refuses malformed edit settings", async () => {
    for (const edit of [{ maxLength: 0 }, { maxLength: feed.FEED_EDIT_TEXT_MAX + 1 }, { prefill: "too long", maxLength: 3 }, { placeholder: "p".repeat(201) }, { maxLength: 1.5 }]) {
      const { published } = await databases({ ...base, choices: [{ id: "post", label: "Post it" }, { id: "edit", label: "Request edits", edit: edit as never }] });
      expect(published.ok).toBe(false);
    }
  });

  test("payload.edit names the editable choice for publishers whose CLI strips choices[].edit", async () => {
    const card: FeedCard = {
      ...base,
      choices: [{ id: "post", label: "Post it" }, { id: "edit", label: "Request edits" }],
      payload: { edit: { choiceId: "edit", prefill: "Draft", maxLength: 10 } },
    };
    expect(feed.feedChoiceEdit(card, "edit")).toEqual({ prefill: "Draft", maxLength: 10 });
    expect(feed.feedChoiceEdit(card, "post")).toBeUndefined();
    const { output, responses, published } = await databases(card);
    expect(published.ok).toBe(true);
    expect((await feed.appendFeedResponse(output, responses, answer({ choiceId: "edit", text: "0123456789" }))).ok).toBe(true);
    expect((await feed.appendFeedResponse(output, responses, answer({ responseId: "response-edit-long", choiceId: "edit", text: "01234567890" }))).ok).toBe(false);
  });

  test("choices[].edit wins over payload.edit, and payload.edit must name a choice", async () => {
    const both: FeedCard = { ...base, payload: { edit: { choiceId: "edit", maxLength: 5 } } };
    expect(feed.feedChoiceEdit(both, "edit")?.maxLength).toBe(40);
    const { published } = await databases({ ...base, payload: { edit: { choiceId: "missing" } } });
    expect(published.ok).toBe(false);
  });

  test("the runner and webhook projection pass edited text through with the choice", () => {
    const response: FeedResponse = { ...answer({ choiceId: "edit", text: "Edited words" }), sequence: 3 };
    expect(feed.projectFeedResponseNotification(response)).toMatchObject({ choiceId: "edit", text: "Edited words" });
  });
});
