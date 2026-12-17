import { expect, test } from "bun:test";
import { CLIError } from "../output/errors.js";
import { CARD_MD_DEFAULT } from "./card-md-default.js";
import { prepareFeedCard } from "./card-check.js";

const base = {
  cardId: "c1", revision: 1, issuanceId: "c1-r1", kind: "update", needsResponse: false,
  title: "Title", body: "Body", urgency: 1, createdAt: "2026-12-01T00:00:00Z",
};
const page = { image: "https://example.org/a.jpg", questions: [{ id: "q", header: "Q", question: "Which?" }] };
const brief = { title: "Brief", markdown: "## Background\nWhy." };

function warningsFor(card: Record<string, unknown>): Array<{ field: string; message: string }> {
  return prepareFeedCard(JSON.stringify({ ...base, ...card })).warnings;
}

test("the known-good cards in card.md raise no warnings", () => {
  const blocks = [...CARD_MD_DEFAULT.matchAll(/```json\n([\s\S]*?)\n```/g)].map((match) => match[1]);
  expect(blocks.length).toBeGreaterThanOrEqual(4);
  for (const block of blocks) expect(prepareFeedCard(block).warnings).toEqual([]);
});

test("a page card without payload.page.image is reported as a plain card", () => {
  expect(warningsFor({ kind: "page", payload: { page: { questions: page.questions } } })).toEqual([{
    field: "payload.page.image",
    message: "published, but Home will show this as a plain card: payload.page.image is missing",
  }]);
});

test("a page card without payload.page.questions is reported as a plain card", () => {
  expect(warningsFor({ kind: "page", payload: { page: { image: page.image } } })).toEqual([{
    field: "payload.page.questions",
    message: "published, but Home will show this as a plain card: payload.page.questions is missing",
  }]);
});

test("a page card with no payload.page at all gets one warning, and a non-list questions is named", () => {
  expect(warningsFor({ kind: "page" }).map((warning) => warning.field)).toEqual(["payload.page"]);
  expect(warningsFor({ kind: "page", payload: { page: { image: page.image, questions: "none" } } }).map((warning) => warning.message))
    .toEqual(["published, but Home will show this as a plain card: payload.page.questions is not a list"]);
});

test("payload.page.image that is not https is reported", () => {
  const [warning] = warningsFor({ kind: "page", payload: { page: { ...page, image: "http://example.org/a.jpg" } } });
  expect(warning.field).toBe("payload.page.image");
  expect(warning.message).toContain("https://");
});

test("a payload.page on a card of another kind is held to the same rule", () => {
  expect(warningsFor({ payload: { page: { image: page.image } } }).map((warning) => warning.field)).toEqual(["payload.page.questions"]);
});

test("top-level fields the schema drops are named, with where they belong", () => {
  const warnings = warningsFor({ priority: 2, options: [{ id: "a", label: "A" }], flavour: "x" });
  expect(warnings.map((warning) => warning.field)).toEqual(["priority", "options", "flavour"]);
  expect(warnings[0].message).toBe("published, but priority is not a card field and was dropped: put it in payload.priority, a whole number from 0 to 5");
  expect(warnings[1].message).toContain("choices");
  // The stored card really has lost them.
  const { card } = prepareFeedCard(JSON.stringify({ ...base, priority: 2 }));
  expect("priority" in card).toBe(false);
});

test("a choice field the schema drops is named", () => {
  const warnings = warningsFor({ kind: "decision", needsResponse: true, choices: [{ id: "a", label: "A", description: "More" }], payload: { brief } });
  expect(warnings.map((warning) => warning.field)).toEqual(["choices[0].description"]);
});

test("payload.priority outside 0-5, fractional or not a number is reported; 0 and 5 are fine", () => {
  for (const priority of [6, -1, 2.5, "2"]) {
    const warnings = warningsFor({ payload: { priority } });
    expect(warnings.map((warning) => warning.field)).toEqual(["payload.priority"]);
    expect(warnings[0].message).toContain(`got ${JSON.stringify(priority)}`);
  }
  expect(warningsFor({ payload: { priority: 0 } })).toEqual([]);
  expect(warningsFor({ payload: { priority: 5 } })).toEqual([]);
});

test("an unknown payload.render is reported; each known one is fine", () => {
  const [warning] = warningsFor({ payload: { render: "carousel" } });
  expect(warning).toEqual({
    field: "payload.render",
    message: 'published, but payload.render "carousel" is not a known render (post, image, thread, article, link); Home shows it as a post',
  });
  for (const render of ["post", "image", "thread", "article", "link"]) expect(warningsFor({ payload: { render } })).toEqual([]);
});

test("a decision without a brief is reported; a malformed brief is reported; a url brief is fine", () => {
  const decision = { kind: "decision", needsResponse: true, choices: [{ id: "a", label: "A" }, { id: "b", label: "B" }] };
  expect(warningsFor(decision)).toEqual([{ field: "payload.brief", message: "published, but this decision has no brief: payload.brief is missing" }]);
  expect(warningsFor({ ...decision, payload: { brief: { markdown: "no title" } } }).map((warning) => warning.field)).toEqual(["payload.brief"]);
  expect(warningsFor({ ...decision, payload: { brief } })).toEqual([]);
  expect(warningsFor({ ...decision, payload: { brief: { title: "T", url: "/briefs/choice.md" } } })).toEqual([]);
  // Home keeps only a path on its own origin ending .md or .html, and markdown up to 100,000 characters.
  for (const url of ["https://example.org/brief", "//example.org/x.md", "/briefs/choice", "/briefs/choice.pdf"]) {
    expect(warningsFor({ ...decision, payload: { brief: { title: "T", url } } }).map((warning) => warning.field)).toEqual(["payload.brief"]);
  }
  expect(warningsFor({ ...decision, payload: { brief: { title: "T", markdown: "x".repeat(100_001) } } }).map((warning) => warning.field)).toEqual(["payload.brief"]);
  expect(warningsFor({ ...decision, payload: { brief: { title: "T", markdown: "x".repeat(100_000) } } })).toEqual([]);
  // Only decisions need one.
  expect(warningsFor({})).toEqual([]);
});

test("a schema failure names each failing field and the reason, and publishes nothing", () => {
  const { urgency: _urgency, ...withoutUrgency } = base;
  let error: unknown;
  try { prepareFeedCard(JSON.stringify({ ...withoutUrgency, title: 5, choices: [{ id: "", label: "A" }] })); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(CLIError);
  const { code, message } = error as CLIError;
  expect(code).toBe("INVALID_CARD");
  expect(message).toContain("title: Expected string, received number");
  expect(message).toContain("urgency: Required");
  expect(message).toContain("choices.0.id:");
  expect(message).toContain("nothing was published");
});

test("a card file that is not JSON is refused", () => {
  expect(() => prepareFeedCard("{ nope")).toThrow(/not valid JSON/);
});

test("a payload.page.questions item without a text id and question is reported by index", () => {
  const questions = [{ id: "a", question: "Fine?" }, null, { question: "No id" }, { id: "c" }];
  const warnings = warningsFor({ kind: "page", payload: { page: { image: page.image, questions } } });
  expect(warnings.map((warning) => warning.field)).toEqual(["payload.page.questions[1]", "payload.page.questions[2]", "payload.page.questions[3]"]);
});

test("valid payload.replies including links pass without warnings; malformed entries, >2500 chars, me: prefix, and unknown author keys warn", () => {
  expect(warningsFor({
    payload: {
      replies: [{
        id: "reply-r1-r2",
        text: "Updated options; see https://github.com/TinyCloudLabs/js-sdk/pull/123 for context.",
        at: "2026-12-17T10:00:00Z",
        replyTo: "resp-1",
        revisedCard: true,
        revision: 2,
      }],
    },
  })).toEqual([]);

  expect(warningsFor({ replies: [] }).map((w) => w.message)).toEqual([
    "published, but replies is not a card field and was dropped: put it in payload.replies",
  ]);

  const bad = warningsFor({
    payload: {
      replies: [
        { text: "x".repeat(2501), at: "not-a-date", replyTo: "me:resp-1", from: "Spoof", revisedCard: "yes", revision: 0 },
        { text: "   " },
      ],
    },
  });
  expect(bad.map((w) => w.field)).toEqual([
    "payload.replies[0].from",
    "payload.replies[0].text",
    "payload.replies[0].at",
    "payload.replies[0].replyTo",
    "payload.replies[0].revisedCard",
    "payload.replies[0].revision",
    "payload.replies[1].text",
  ]);
});

test("prepareFeedCard restricts render: link to update cards and enforces https: when payload.url is provided", () => {
  for (const kind of ["decision", "page"] as const) {
    let caught: unknown;
    try {
      prepareFeedCard(JSON.stringify({
        ...base,
        kind,
        needsResponse: true,
        ...(kind === "decision" ? { choices: [{ id: "a", label: "A" }, { id: "b", label: "B" }] } : {}),
        payload: { render: "link", url: "https://example.org/item" },
      }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CLIError);
    expect((caught as CLIError).code).toBe("INVALID_CARD");
    expect((caught as CLIError).message).toContain("payload.render");
  }

  for (const badUrl of ["http://example.org/item", "javascript:alert(1)", "not-a-url"]) {
    for (const render of ["link", "post"] as const) {
      let caught: unknown;
      try {
        prepareFeedCard(JSON.stringify({
          ...base,
          payload: { render, url: badUrl },
        }));
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(CLIError);
      expect((caught as CLIError).code).toBe("INVALID_CARD");
      expect((caught as CLIError).message).toContain("payload.url");
    }
  }

  expect(prepareFeedCard(JSON.stringify({
    ...base,
    kind: "update",
    needsResponse: false,
    payload: { render: "link", url: "https://example.org/report" },
  })).warnings).toEqual([]);

  expect(prepareFeedCard(JSON.stringify({
    ...base,
    kind: "decision",
    needsResponse: true,
    choices: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    payload: { render: "post", url: "https://example.org/context", brief },
  })).warnings).toEqual([]);
});
