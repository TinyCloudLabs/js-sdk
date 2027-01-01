import { afterEach, describe, expect, test } from "bun:test";
import * as feed from "./index";
import { sqliteHandle, unwrap } from "./sqlite.test-helper";
import type {
  FeedCard,
  FeedCardRatingPayloadData,
  FeedHandling,
  FeedResponse,
  FeedResponseIdentity,
  NewFeedMessage,
  NewFeedResponse,
} from "./types";

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close();
});

const decisionCard: FeedCard = {
  cardId: "card-rating-decision",
  revision: 1,
  issuanceId: "issuance-rating-decision-1",
  kind: "decision",
  needsResponse: true,
  title: "Ship this change?",
  body: "Ready for release.",
  choices: [{ id: "ship", label: "Ship" }],
  urgency: 1,
  createdAt: "2026-12-17T10:00:00Z",
};

const infoCard: FeedCard = {
  cardId: "card-rating-info",
  revision: 1,
  issuanceId: "issuance-rating-info-1",
  kind: "information",
  needsResponse: false,
  title: "Deploy finished",
  body: "Service updated cleanly.",
  urgency: 0,
  createdAt: "2026-12-17T10:05:00Z",
};

async function setupDatabases(card: FeedCard = decisionCard) {
  const output = sqliteHandle();
  const responses = sqliteHandle();
  cleanup.push(output.close, responses.close);
  unwrap(await feed.initializeFeedDatabases({ output: output.handle, responses: responses.handle }));
  unwrap(await feed.publishFeedCard(output.handle, card));
  return { output: output.handle, responses: responses.handle };
}

function identityFor(card: FeedCard, responseId = "resp-rating-1"): FeedResponseIdentity {
  return {
    cardId: card.cardId,
    revision: card.revision,
    issuanceId: card.issuanceId,
    responseId,
  };
}

describe("feed.rating v1 contract", () => {
  test("exports expected protocol constants and reason presets", () => {
    expect(feed.CARD_RATING_MESSAGE_TYPE).toBe("feed.rating");
    expect(feed.CARD_RATING_VERSION).toBe(1);
    expect(feed.FEED_RATING_NOTE_MAX).toBe(280);
    expect(feed.FEED_RATING_REASONS).toEqual([
      { id: "unnecessary_ask", label: "Didn't need me" },
      { id: "too_technical", label: "Too technical" },
      { id: "missing_context", label: "Missing info" },
      { id: "wrong_timing", label: "Wrong timing" },
    ]);
    for (const reason of feed.FEED_RATING_REASONS) {
      expect(feed.FEED_RATING_REASON_RE.test(reason.id)).toBe(true);
      expect(feed.isCardRatingReason(reason.id)).toBe(true);
    }
  });

  test("serializes and parses canonical header texts cleanly", () => {
    const cases: Array<{ data: FeedCardRatingPayloadData; text: string; parsed: feed.ParsedFeedCardRating }> = [
      { data: { vote: "up" }, text: "Rating: up", parsed: { vote: "up" } },
      {
        data: { vote: "up", note: "Clear and helpful" },
        text: "Rating: up: Clear and helpful",
        parsed: { vote: "up", note: "Clear and helpful" },
      },
      {
        data: { vote: "up", reason: "custom_reason", note: "Nice" },
        text: "Rating: up [custom_reason]: Nice",
        parsed: { vote: "up", reason: "custom_reason", note: "Nice" },
      },
      { data: { vote: "down" }, text: "Rating: down", parsed: { vote: "down" } },
      {
        data: { vote: "down", reason: "unnecessary_ask" },
        text: "Rating: down [unnecessary_ask]",
        parsed: { vote: "down", reason: "unnecessary_ask" },
      },
      {
        data: { vote: "down", reason: "unnecessary_ask", note: "Should have auto-shipped" },
        text: "Rating: down [unnecessary_ask]: Should have auto-shipped",
        parsed: { vote: "down", reason: "unnecessary_ask", note: "Should have auto-shipped" },
      },
      {
        data: { vote: "down", note: "Needs more context" },
        text: "Rating: down: Needs more context",
        parsed: { vote: "down", note: "Needs more context" },
      },
      {
        data: { vote: "clear", supersedesResponseId: "resp-prev" },
        text: "Rating: clear",
        parsed: { vote: "clear" },
      },
      {
        data: { vote: "down", note: "Note with: colon and [brackets]" },
        text: "Rating: down: Note with: colon and [brackets]",
        parsed: { vote: "down", note: "Note with: colon and [brackets]" },
      },
      {
        data: { vote: "down", note: "[brackets] first" },
        text: "Rating: down: [brackets] first",
        parsed: { vote: "down", note: "[brackets] first" },
      },
      {
        data: { vote: "down", reason: "wrong_timing", note: "[brackets] first" },
        text: "Rating: down [wrong_timing]: [brackets] first",
        parsed: { vote: "down", reason: "wrong_timing", note: "[brackets] first" },
      },
      {
        data: { vote: "down", reason: "a" },
        text: "Rating: down [a]",
        parsed: { vote: "down", reason: "a" },
      },
      {
        data: { vote: "down", reason: "a" + "b".repeat(31), note: "n".repeat(280) },
        text: `Rating: down [${"a" + "b".repeat(31)}]: ${"n".repeat(280)}`,
        parsed: { vote: "down", reason: "a" + "b".repeat(31), note: "n".repeat(280) },
      },
    ];

    for (const item of cases) {
      expect(feed.formatCardRatingText(item.data)).toBe(item.text);
      expect(feed.parseCardRatingText(item.text)).toEqual(item.parsed);
    }
  });

  test("normalizes control characters and whitespace in notes, and rejects non-canonical text", () => {
    expect(feed.normalizeCardRatingNote("  line1\nline2\t\r\u0000\u001b\u001f\u007f  end  ")).toBe("line1 line2 end");
    expect(feed.normalizeCardRatingNote("  Café 👍 ok  ")).toBe("Café 👍 ok");
    expect(feed.normalizeCardRatingNote("   \n\t\r\u0000\u007f  ")).toBe("");
    expect(feed.normalizeCardRatingNote("")).toBe("");
    expect(feed.normalizeCardRatingNote(null as unknown as string)).toBe("");
    expect(feed.normalizeCardRatingNote(undefined as unknown as string)).toBe("");
    expect(feed.normalizeCardRatingNote(123 as unknown as string)).toBe("");

    expect(
      feed.formatCardRatingText({ vote: "down", reason: "missing_context", note: "  line1\n\tline2\u0007  " }),
    ).toBe("Rating: down [missing_context]: line1 line2");

    const built = feed.cardRatingMessage(
      { vote: "down", reason: "too_technical", note: "  too\nmany\t\u001fwords  ", supersedesResponseId: "resp-0" },
      identityFor(decisionCard),
      "2026-12-17T10:01:00Z",
    );
    expect(built.message.text).toBe("Rating: down [too_technical]: too many words");
    expect(built.payload).toEqual({
      type: "feed.rating",
      version: 1,
      data: {
        vote: "down",
        reason: "too_technical",
        note: "too many words",
        supersedesResponseId: "resp-0",
      },
    });

    for (const blankNote of ["", "   ", "\n\t\u0000\u007f"]) {
      expect(() => feed.formatCardRatingText({ vote: "down", note: blankNote })).toThrow();
      expect(() => feed.cardRatingMessage({ vote: "down", note: blankNote }, identityFor(decisionCard), "2026-12-17T10:01:00Z")).toThrow();
    }

    for (const nonCanonical of [
      "",
      "Rating:",
      "Rating: maybe",
      "Rating: up ",
      "Rating: down: ",
      "Rating: down:   ",
      "Rating: down:  hi ",
      "Rating: down: a  b",
      "Rating: down: line1\nline2",
      "Rating: down: a\u0000b",
      "Rating: down: a\u007fb",
      `Rating: down: ${"x".repeat(281)}`,
      "Rating: down [wrong_timing] extra",
      "Rating: down [BadSlug]",
      "Rating: clear: note",
      "Rating: clear [wrong_timing]",
      "Rating: clear [wrong_timing]: note",
    ]) {
      expect(feed.parseCardRatingText(nonCanonical)).toBeNull();
    }
  });

  test("rejects reason or note on vote=clear across parser, formatter, builder, schema, and store", async () => {
    const { output, responses } = await setupDatabases();

    const badClears: FeedCardRatingPayloadData[] = [
      { vote: "clear", reason: "wrong_timing" },
      { vote: "clear", note: "Should not be here" },
      { vote: "clear", reason: "wrong_timing", note: "Both present" },
    ];

    for (const [index, bad] of badClears.entries()) {
      expect(() => feed.formatCardRatingText(bad)).toThrow();
      expect(() => feed.cardRatingMessage(bad, identityFor(decisionCard, `resp-bad-clear-${index}`), "2026-12-17T10:01:00Z")).toThrow();
      expect(feed.feedCardRatingPayloadDataSchema.safeParse(bad).success).toBe(false);
      expect(
        feed.feedCardRatingPayloadSchema.safeParse({ type: "feed.rating", version: 1, data: bad }).success,
      ).toBe(false);

      const message: NewFeedMessage = {
        ...identityFor(decisionCard, `resp-store-clear-${index}`),
        kind: "message",
        text: "Rating: clear",
        createdAt: "2026-12-17T10:01:00Z",
      };
      const result = await feed.appendFeedMessage(output, responses, message, {
        type: "feed.rating",
        version: 1,
        data: bad as unknown as Record<string, string>,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("INVALID_INPUT");
    }

    const validClear = feed.cardRatingMessage(
      { vote: "clear", supersedesResponseId: "resp-prior" },
      identityFor(decisionCard, "resp-valid-clear"),
      "2026-12-17T10:02:00Z",
    );
    const saved = unwrap(await feed.appendFeedMessage(output, responses, validClear.message, validClear.payload));
    expect(saved.text).toBe("Rating: clear");
    expect(feed.isCardRating(saved)).toBe(true);
  });

  test("rejects notes longer than 280 chars without leaking note text in errors", async () => {
    const { output, responses } = await setupDatabases();
    const secretMarker = "SYNTHETIC-NOTE-SECRET-9988";
    const overNote = `${secretMarker}-${"a".repeat(281 - secretMarker.length - 1)}`;
    expect(overNote.length).toBe(281);

    expect(() => feed.formatCardRatingText({ vote: "down", note: overNote })).toThrow();
    expect(() =>
      feed.cardRatingMessage({ vote: "down", note: overNote }, identityFor(decisionCard), "2026-12-17T10:01:00Z"),
    ).toThrow();
    expect(feed.parseCardRatingText(`Rating: down: ${overNote}`)).toBeNull();
    expect(feed.feedCardRatingPayloadDataSchema.safeParse({ vote: "down", note: overNote }).success).toBe(false);

    const rejected = await feed.appendFeedMessage(
      output,
      responses,
      {
        ...identityFor(decisionCard, "resp-over-note"),
        kind: "message",
        text: `Rating: down: ${overNote}`,
        createdAt: "2026-12-17T10:01:00Z",
      },
      { type: "feed.rating", version: 1, data: { vote: "down", note: overNote } },
    );
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error.code).toBe("INVALID_INPUT");
      expect(rejected.error.message).not.toContain(secretMarker);
    }
    expect(unwrap(await feed.listFeedResponses(responses))).toEqual([]);
  });

  test("rejects malformed reason slugs across helpers, schema, and store", async () => {
    const { output, responses } = await setupDatabases();
    const badReasons = ["", "Too_Technical", "too-technical", "too technical", "1bad", "_bad", "a".repeat(33)];

    for (const [index, reason] of badReasons.entries()) {
      expect(feed.isCardRatingReason(reason)).toBe(false);
      expect(() => feed.formatCardRatingText({ vote: "down", reason })).toThrow();
      expect(feed.parseCardRatingText(`Rating: down [${reason}]`)).toBeNull();
      expect(feed.feedCardRatingPayloadDataSchema.safeParse({ vote: "down", reason }).success).toBe(false);

      const rejected = await feed.appendFeedMessage(
        output,
        responses,
        {
          ...identityFor(decisionCard, `resp-bad-reason-${index}`),
          kind: "message",
          text: `Rating: down [${reason}]`,
          createdAt: "2026-12-17T10:01:00Z",
        },
        { type: "feed.rating", version: 1, data: { vote: "down", reason } },
      );
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.error.code).toBe("INVALID_INPUT");
    }
    expect(unwrap(await feed.listFeedResponses(responses))).toEqual([]);
  });

  test("appendFeedMessage rejects mismatched canonical text, unnormalized payload notes, bad versions, and extra keys", async () => {
    const { output, responses } = await setupDatabases();
    const secretMarker = "SYNTHETIC-MISMATCH-NOTE-77";

    const invalidCases: Array<{ text: string; payload: unknown }> = [
      {
        text: "Rating: down",
        payload: { type: "feed.rating", version: 1, data: { vote: "up" } },
      },
      {
        text: "Rating: down",
        payload: { type: "feed.rating", version: 1, data: { vote: "down", reason: "too_technical" } },
      },
      {
        text: "Rating: down: Different",
        payload: { type: "feed.rating", version: 1, data: { vote: "down", note: secretMarker } },
      },
      {
        text: "Rating: down: line1 line2",
        payload: { type: "feed.rating", version: 1, data: { vote: "down", note: "line1\nline2" } },
      },
      {
        text: "Rating: down: padded",
        payload: { type: "feed.rating", version: 1, data: { vote: "down", note: " padded " } },
      },
      {
        text: "Rating: up",
        payload: { type: "feed.rating", version: 2, data: { vote: "up" } },
      },
      {
        text: "Rating: up",
        payload: { type: "feed.rating", version: 1, data: { vote: "up", extra: true } },
      },
      {
        text: "Rating: up",
        payload: {
          type: "feed.rating",
          version: 1,
          data: JSON.parse('{"vote":"up","__proto__":{"polluted":true}}'),
        },
      },
      {
        text: "Rating: up",
        payload: { type: "feed.rating", version: 1, data: { vote: "up", supersedesResponseId: "" } },
      },
    ];

    for (const [index, entry] of invalidCases.entries()) {
      const result = await feed.appendFeedMessage(
        output,
        responses,
        {
          ...identityFor(decisionCard, `resp-invalid-${index}`),
          kind: "message",
          text: entry.text,
          createdAt: "2026-12-17T10:01:00Z",
        },
        entry.payload as feed.FeedResponsePayload,
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_INPUT");
        expect(result.error.message).not.toContain(secretMarker);
      }
    }

    expect(unwrap(await feed.listFeedResponses(responses))).toEqual([]);
  });

  test("isCardRating matches only message responses with feed.rating v1 metadata", () => {
    const base: FeedResponse = {
      ...identityFor(decisionCard),
      kind: "message",
      text: "Rating: up",
      createdAt: "2026-12-17T10:01:00Z",
      sequence: 1,
      payloadType: "feed.rating",
      payloadVersion: 1,
    };
    expect(feed.isCardRating(base)).toBe(true);
    expect(feed.isCardRating({ ...base, kind: "answer" })).toBe(false);
    expect(feed.isCardRating({ ...base, kind: "followup" })).toBe(false);
    expect(feed.isCardRating({ ...base, kind: "direct_message" })).toBe(false);
    expect(feed.isCardRating({ ...base, payloadVersion: 2 })).toBe(false);
    expect(feed.isCardRating({ ...base, payloadType: "feed.drop" })).toBe(false);
    expect(feed.isCardRating({ ...base, payloadType: undefined })).toBe(false);
    expect(feed.isCardRating(null)).toBe(false);
    expect(feed.isCardRating(undefined)).toBe(false);
    expect(feed.isCardRating({ kind: "message", payloadType: null, payloadVersion: null })).toBe(false);
    expect(
      feed.isCardRating({
        kind: "message",
        payloadType: null,
        payloadVersion: null,
        payload: { type: "feed.rating", version: 1, data: { vote: "up" } },
      }),
    ).toBe(true);
  });

  test("normalizes C1 controls, bidi controls, invisible formatting, tag characters, and lone surrogates while preserving ZWJ and ZWNJ", async () => {
    const { output, responses } = await setupDatabases();

    // C1 controls collapse to single ASCII spaces.
    expect(feed.normalizeCardRatingNote("a\u0080b\u0085c\u009bd\u009fe")).toBe("a b c d e");

    // Bidi controls (ALM, LRM, RLM, LRE..RLO, LRI..PDI) are removed before whitespace collapse.
    expect(
      feed.normalizeCardRatingNote("a \u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069 b"),
    ).toBe("a b");

    // Invisible formatting (ZWSP, WJ, U+2061..U+2064, soft hyphen, BOM) and Unicode tag characters are removed without leaving double spaces.
    expect(
      feed.normalizeCardRatingNote("a \u200b\u2060\u2061\u2062\u2063\u2064\u00ad\ufeff\u{E0041} b"),
    ).toBe("a b");

    // Lone surrogate becomes U+FFFD in the normalizer, and raw lone surrogate is rejected as unnormalized.
    expect(feed.normalizeCardRatingNote("ok\uD800end")).toBe("ok\uFFFDend");
    expect(feed.isValidCardRatingNote("ok\uFFFDend")).toBe(true);
    expect(feed.isValidCardRatingNote("ok\uD800end")).toBe(false);

    // ZWJ emoji sequences, ZWNJ script text, and variation selectors are preserved.
    const zwjEmoji = "Family 👨‍👩‍👧‍👦 and ❤️";
    const zwnjText = "می\u200cخواهم";
    expect(feed.normalizeCardRatingNote(zwjEmoji)).toBe(zwjEmoji);
    expect(feed.isValidCardRatingNote(zwjEmoji)).toBe(true);
    expect(feed.normalizeCardRatingNote(zwnjText)).toBe(zwnjText);
    expect(feed.isValidCardRatingNote(zwnjText)).toBe(true);

    // Invisible-only notes normalize to empty and are rejected.
    expect(feed.normalizeCardRatingNote("\u200b\u202e\u2066\u00ad\ufeff\u{E0041}\u0085")).toBe("");
    expect(() => feed.formatCardRatingText({ vote: "down", note: "\u200b\u202e\u00ad" })).toThrow();

    // Unnormalized characters are rejected across validator, parser, schema, and store.
    const unnormalizedNotes = [
      "a\u0080b",
      "a\u0085b",
      "a\u009bb",
      "a\u009fb",
      "a\u202eb",
      "a\u202ab",
      "a\u2066b",
      "a\u2069b",
      "a\u200eb",
      "a\u200fb",
      "a\u061cb",
      "a\u200bb",
      "a\u2060b",
      "a\u2061b",
      "a\u2064b",
      "a\u00adb",
      "a\ufeffb",
      "a\u{E0041}b",
      "a\uD800b",
    ];
    for (const [index, badNote] of unnormalizedNotes.entries()) {
      expect(feed.isValidCardRatingNote(badNote)).toBe(false);
      expect(feed.parseCardRatingText(`Rating: down: ${badNote}`)).toBeNull();
      expect(feed.feedCardRatingPayloadDataSchema.safeParse({ vote: "down", note: badNote }).success).toBe(false);
      const res = await feed.appendFeedMessage(
        output,
        responses,
        {
          ...identityFor(decisionCard, `resp-unnorm-${index}`),
          kind: "message",
          text: `Rating: down: ${badNote}`,
          createdAt: "2026-12-17T10:01:00Z",
        },
        { type: "feed.rating", version: 1, data: { vote: "down", note: badNote } },
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("INVALID_INPUT");
    }
  });

  test("validates supersedesResponseId bounds, charset, and self-supersession", async () => {
    const { output, responses } = await setupDatabases();
    const validId = "resp_01:abc-123.v1";
    const maxLenId = "r".repeat(128);
    expect(feed.feedCardRatingPayloadDataSchema.safeParse({ vote: "up", supersedesResponseId: validId }).success).toBe(true);
    expect(feed.feedCardRatingPayloadDataSchema.safeParse({ vote: "up", supersedesResponseId: maxLenId }).success).toBe(true);

    const invalidIds = [
      "",
      "   ",
      "r".repeat(129),
      "resp\nid",
      "resp\u202eid",
      "-leading-dash",
      ".leading-dot",
      "has space",
      "bad/slash",
    ];
    for (const [index, badId] of invalidIds.entries()) {
      expect(feed.feedCardRatingPayloadDataSchema.safeParse({ vote: "up", supersedesResponseId: badId }).success).toBe(false);
      expect(() =>
        feed.cardRatingMessage(
          { vote: "up", supersedesResponseId: badId },
          identityFor(decisionCard, `resp-bad-sup-${index}`),
          "2026-12-17T10:01:00Z",
        ),
      ).toThrow();
      const res = await feed.appendFeedMessage(
        output,
        responses,
        {
          ...identityFor(decisionCard, `resp-store-sup-${index}`),
          kind: "message",
          text: "Rating: up",
          createdAt: "2026-12-17T10:01:00Z",
        },
        { type: "feed.rating", version: 1, data: { vote: "up", supersedesResponseId: badId } },
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe("INVALID_INPUT");
    }

    // Self-supersession is rejected by both builder and store.
    expect(() =>
      feed.cardRatingMessage(
        { vote: "up", supersedesResponseId: "resp-self" },
        identityFor(decisionCard, "resp-self"),
        "2026-12-17T10:01:00Z",
      ),
    ).toThrow();
    const selfRes = await feed.appendFeedMessage(
      output,
      responses,
      {
        ...identityFor(decisionCard, "resp-self"),
        kind: "message",
        text: "Rating: up",
        createdAt: "2026-12-17T10:01:00Z",
      },
      { type: "feed.rating", version: 1, data: { vote: "up", supersedesResponseId: "resp-self" } },
    );
    expect(selfRes.ok).toBe(false);
    if (!selfRes.ok) expect(selfRes.error.code).toBe("INVALID_INPUT");

    // Valid advisory supersedesResponseId succeeds.
    const validMsg = feed.cardRatingMessage(
      { vote: "up", supersedesResponseId: validId },
      identityFor(decisionCard, "resp-valid-sup"),
      "2026-12-17T10:01:00Z",
    );
    const saved = unwrap(await feed.appendFeedMessage(output, responses, validMsg.message, validMsg.payload));
    expect(saved.responseId).toBe("resp-valid-sup");
  });

  test("parseCardRating gates strictly on isCardRating and ignores plain comments", () => {
    expect(feed.parseCardRating(null)).toBeNull();
    expect(feed.parseCardRating(undefined)).toBeNull();
    expect(feed.parseCardRating({ kind: "message", text: "Rating: down" })).toBeNull();
    expect(
      feed.parseCardRating({ kind: "answer", text: "Rating: down", payloadType: "feed.rating", payloadVersion: 1 }),
    ).toBeNull();
    expect(
      feed.parseCardRating({ kind: "message", text: "Rating: down", payloadType: "feed.rating", payloadVersion: 2 }),
    ).toBeNull();

    // Valid header-only streamed/listed feed.rating v1 message.
    expect(
      feed.parseCardRating({
        kind: "message",
        text: "Rating: down [too_technical]: Use plain words",
        payloadType: "feed.rating",
        payloadVersion: 1,
      }),
    ).toEqual({ vote: "down", reason: "too_technical", note: "Use plain words" });

    // Valid message with attached payload matching header text.
    expect(
      feed.parseCardRating({
        kind: "message",
        text: "Rating: up: Clear",
        payloadType: null,
        payloadVersion: null,
        payload: { type: "feed.rating", version: 1, data: { vote: "up", note: "Clear" } },
      }),
    ).toEqual({ vote: "up", note: "Clear" });

    // Mismatched header and payload returns null.
    expect(
      feed.parseCardRating({
        kind: "message",
        text: "Rating: up",
        payloadType: "feed.rating",
        payloadVersion: 1,
        payload: { type: "feed.rating", version: 1, data: { vote: "down" } },
      }),
    ).toBeNull();
  });

  test("persists valid ratings across card kinds without altering getFeedCardState or answer/handling state", async () => {
    // 1. Informational card (needsResponse: false)
    {
      const { output, responses } = await setupDatabases(infoCard);
      const up = feed.cardRatingMessage(
        { vote: "up", note: "Crisp update" },
        identityFor(infoCard, "resp-info-up"),
        "2026-12-17T10:06:00Z",
      );
      const saved = unwrap(await feed.appendFeedMessage(output, responses, up.message, up.payload));
      expect(saved).toMatchObject({
        responseId: "resp-info-up",
        kind: "message",
        text: "Rating: up: Crisp update",
        payloadType: "feed.rating",
        payloadVersion: 1,
      });
      expect(feed.isCardRating(saved)).toBe(true);
      expect(unwrap(await feed.readFeedResponsePayload(responses, up.message))).toEqual(up.payload);
      expect(unwrap(await feed.getFeedCardState(output, responses, infoCard))).toEqual({
        card: infoCard,
        response: null,
        acknowledgement: null,
        outcome: null,
      });
    }

    // 2. Actionable card: unanswered -> rated -> answered + handled -> rated again -> idempotent replay
    const { output, responses } = await setupDatabases(decisionCard);

    const firstDown = feed.cardRatingMessage(
      { vote: "down", reason: "too_technical", note: "Use plain words" },
      identityFor(decisionCard, "resp-dec-down"),
      "2026-12-17T10:01:00Z",
    );
    const savedDown = unwrap(await feed.appendFeedMessage(output, responses, firstDown.message, firstDown.payload));
    expect(feed.isCardRating(savedDown)).toBe(true);

    // Idempotent replay succeeds; mismatched replay fails.
    expect(unwrap(await feed.appendFeedMessage(output, responses, firstDown.message, firstDown.payload))).toEqual(savedDown);
    const changedHeader = await feed.appendFeedMessage(
      output,
      responses,
      { ...firstDown.message, text: "Rating: down" },
      firstDown.payload,
    );
    expect(changedHeader.ok).toBe(false);

    // Still unanswered in getFeedCardState.
    expect(unwrap(await feed.getFeedCardState(output, responses, decisionCard))).toEqual({
      card: decisionCard,
      response: null,
      acknowledgement: null,
      outcome: null,
    });

    // appendFeedResponse must reject feed.rating payloads.
    const answerRating = await feed.appendFeedResponse(
      output,
      responses,
      {
        ...identityFor(decisionCard, "resp-answer-rating"),
        kind: "answer",
        choiceId: "ship",
        text: "Rating: up",
        createdAt: "2026-12-17T10:02:00Z",
      },
      { type: "feed.rating", version: 1, data: { vote: "up" } },
    );
    expect(answerRating.ok).toBe(false);
    if (!answerRating.ok) expect(answerRating.error.code).toBe("INVALID_INPUT");

    // Real answer + handling
    const realAnswer: NewFeedResponse = {
      ...identityFor(decisionCard, "resp-real-answer"),
      kind: "answer",
      choiceId: "ship",
      createdAt: "2026-12-17T10:03:00Z",
    };
    const savedAnswer = unwrap(await feed.appendFeedResponse(output, responses, realAnswer));
    const acknowledgement: FeedHandling = {
      cardId: decisionCard.cardId,
      revision: decisionCard.revision,
      issuanceId: decisionCard.issuanceId,
      responseId: realAnswer.responseId,
      handlingId: "handling-ack-1",
      phase: "acknowledged",
      createdAt: "2026-12-17T10:03:10Z",
    };
    const outcome: FeedHandling = {
      ...acknowledgement,
      handlingId: "handling-ok-1",
      phase: "succeeded",
      createdAt: "2026-12-17T10:03:20Z",
    };
    unwrap(await feed.recordFeedHandling(output, acknowledgement));
    unwrap(await feed.recordFeedHandling(output, outcome));

    // Later rating superseding previous rating + plain message without feed.rating payload
    const followUpUp = feed.cardRatingMessage(
      { vote: "up", supersedesResponseId: firstDown.message.responseId },
      identityFor(decisionCard, "resp-dec-up"),
      "2026-12-17T10:04:00Z",
    );
    const savedUp = unwrap(await feed.appendFeedMessage(output, responses, followUpUp.message, followUpUp.payload));
    expect(unwrap(await feed.readFeedResponsePayload(responses, followUpUp.message))).toEqual(followUpUp.payload);

    const plainTextLookingLikeRating: NewFeedMessage = {
      ...identityFor(decisionCard, "resp-plain-comment"),
      kind: "message",
      text: "Rating: up",
      createdAt: "2026-12-17T10:04:30Z",
    };
    const savedPlain = unwrap(await feed.appendFeedMessage(output, responses, plainTextLookingLikeRating));
    expect(feed.isCardRating(savedPlain)).toBe(false);

    expect(unwrap(await feed.getFeedCardState(output, responses, decisionCard))).toEqual({
      card: decisionCard,
      response: savedAnswer,
      acknowledgement,
      outcome,
    });
    expect(unwrap(await feed.listFeedResponses(responses)).map((item) => item.responseId)).toEqual([
      savedDown.responseId,
      savedAnswer.responseId,
      savedUp.responseId,
      savedPlain.responseId,
    ]);
  });
});
