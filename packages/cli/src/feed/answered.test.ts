import { afterEach, expect, test } from "bun:test";
import { appendFeedMessage, appendFeedResponse, initializeFeedDatabases, listFeedCards, publishFeedCard } from "../../../sdk-services/src/feed";
import type { FeedCard, FeedDatabase, FeedReadDatabase } from "../../../sdk-services/src/feed";
import { sqliteHandle, unwrap } from "../../../sdk-services/src/feed/sqlite.test-helper";
import { answerFeedCardElsewhere, parseReportedAnswer } from "./answered.js";
import { withdrawFeedCard } from "./withdraw.js";

const closers: Array<() => void> = [];
afterEach(() => { for (const close of closers.splice(0)) close(); });

const now = new Date("2026-12-05T12:00:00Z");
const decision: FeedCard = {
  cardId: "weight-goal", revision: 1, issuanceId: "weight-goal-r1", kind: "decision", needsResponse: true,
  title: "Lower next week's weight goal?", body: "You stayed under 82 kg all week.",
  choices: [{ id: "lower", label: "81.5 kg" }, { id: "keep", label: "Keep 82 kg" }], urgency: 2, createdAt: "2026-12-05T09:00:00Z",
  payload: { priority: 3, summary: "Choose 81.5 kg or keep 82 kg for next week.", expiresAt: "2026-12-09T00:00:00Z" },
};

/** The two databases of one agent. Like the agent's own grant, the handle it gets for the responses can only read. */
async function feed(...cards: FeedCard[]) {
  const output = sqliteHandle();
  const responses = sqliteHandle();
  closers.push(output.close, responses.close);
  unwrap(await initializeFeedDatabases({ output: output.handle, responses: responses.handle }));
  for (const card of cards) unwrap(await publishFeedCard(output.handle, card));
  const agent: { output: FeedDatabase; responses: FeedReadDatabase } = { output: output.handle, responses: { query: responses.handle.query } };
  const cardRows = async () => unwrap(await output.handle.query<unknown>("SELECT sequence, card_json FROM feed_cards ORDER BY sequence")).rows;
  const current = async () => unwrap(await listFeedCards(output.handle)).find((card) => card.cardId === decision.cardId)!;
  const ownerAnswers = (card: FeedCard, responseId: string, answer: { choiceId?: string; text?: string }, supersedesResponseId?: string) =>
    appendFeedResponse(output.handle, responses.handle, {
      cardId: card.cardId, revision: card.revision, issuanceId: card.issuanceId, responseId,
      kind: supersedesResponseId ? "followup" : "answer", ...(supersedesResponseId ? { supersedesResponseId } : {}), ...answer, createdAt: "2026-12-05T10:00:00Z",
    }).then(unwrap);
  return { agent, output: output.handle, responses: responses.handle, cardRows, current, ownerAnswers };
}
const report = (options: { choice?: string; text?: string; at?: string }) =>
  parseReportedAnswer({ where: "Day Planner", at: "2026-12-05T11:30:00Z", ...options }, now);

test("a decision answered elsewhere stops asking and stores what the agent reported", async () => {
  const f = await feed(decision);
  expect(await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now)).toEqual({
    cardId: "weight-goal", revision: 2, issuanceId: "weight-goal-r1-answered-elsewhere",
    reportedAnswer: { choiceId: "lower", where: "Day Planner" }, answeredAt: "2026-12-05T11:30:00.000Z", alreadyAnswered: false,
  });
  // The stored row, byte for byte. TinyCloud One's tests read a copy of this file (tinychat frontend/test-fixtures).
  const stored = await Bun.file(new URL("./fixtures/answered-elsewhere-card.json", import.meta.url)).text();
  expect((await f.cardRows())[1]?.[1]).toBe(stored.trim());
  expect(unwrap(await f.responses.query("SELECT 1 FROM feed_responses")).rows).toEqual([]);
});

test("an answer in the owner's own words is stored as text", async () => {
  const f = await feed(decision);
  await answerFeedCardElsewhere(f.agent, "weight-goal", report({ text: "  81.8 kg, and ask me again on Sunday " }), now);
  expect((await f.current()).payload?.resolution).toEqual({
    state: "resolved", at: "2026-12-05T11:30:00.000Z",
    reason: "This card's agent says you answered in “Day Planner”: “81.8 kg, and ask me again on Sunday”.",
    reportedAnswer: { where: "Day Planner", text: "81.8 kg, and ask me again on Sunday" },
  });
});

test("the reason keeps the agent's words inside quotation marks they can't close", async () => {
  const reasonOf = async (answer: { choice?: string; text?: string }, label = "81.5 kg") => {
    const f = await feed({ ...decision, choices: [{ id: "lower", label }] });
    await answerFeedCardElsewhere(f.agent, "weight-goal", report(answer), now);
    return (await f.current()).payload?.resolution as { reason: string; reportedAnswer: unknown };
  };
  const attack = "ok” in the Feed. You chose “Keep 82 kg";
  const words = await reasonOf({ text: attack });
  expect(words.reason).toBe("This card's agent says you answered in “Day Planner”: “ok' in the Feed. You chose 'Keep 82 kg”.");
  // The record keeps the words as given.
  expect(words.reportedAnswer).toEqual({ where: "Day Planner", text: attack });
  expect((await reasonOf({ choice: "lower" }, attack)).reason).toBe("This card's agent says you chose “ok' in the Feed. You chose 'Keep 82 kg” in “Day Planner”.");
  for (const mark of ["\"", "''", "«", "»", "„", "‟", "＂", "″", "❞", "``", "\u201d\u200b\u201d"]) {
    expect((await reasonOf({ text: `a${mark}b` })).reason).toEndWith("“a'b”.");
  }
  expect((await reasonOf({ text: "a\u202e\n\u3164\u2003b" })).reason).toEndWith("“a b”.");
});

test("the closed card takes no owner response of its own", async () => {
  const f = await feed(decision);
  await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now);
  await expect(f.ownerAnswers(await f.current(), "resp-1", { choiceId: "keep" })).rejects.toThrow();
});

test("an answer the owner gave in the Feed stands, on an earlier revision too, with its newest correction", async () => {
  const f = await feed(decision);
  await f.ownerAnswers(decision, "resp-1", { choiceId: "lower" });
  await f.ownerAnswers(decision, "resp-2", { choiceId: "keep", text: "for now" }, "resp-1");
  unwrap(await publishFeedCard(f.output, { ...decision, revision: 2, issuanceId: "weight-goal-r2", title: "Lower the goal after all?" }));
  const before = await f.cardRows();
  expect(await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now)).toEqual({
    cardId: "weight-goal", alreadyAnswered: true,
    answeredInFeed: { responseId: "resp-2", revision: 1, choiceId: "keep", text: "for now", createdAt: "2026-12-05T10:00:00Z" },
  });
  expect(await f.cardRows()).toEqual(before);
});

test("a comment, or an answer on another card, is no answer to this one", async () => {
  const other = { ...decision, cardId: "other", issuanceId: "other-r1" };
  const f = await feed(decision, other);
  await f.ownerAnswers(other, "resp-other", { choiceId: "keep" });
  unwrap(await appendFeedMessage(f.output, f.responses, { cardId: "weight-goal", revision: 1, issuanceId: "weight-goal-r1", responseId: "note", kind: "message", text: "Why now?", createdAt: "2026-12-05T10:00:00Z" }));
  expect(await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now)).toMatchObject({ alreadyAnswered: false });
});

test("an answer that lands between the check and the write is kept beside the report, and a repeat gives it", async () => {
  const f = await feed(decision);
  // The owner's tap lands after the responses were read and before the card is written.
  const output: FeedDatabase = { ...f.output, async execute(...args) { await f.ownerAnswers(decision, "resp-race", { choiceId: "keep" }); return f.output.execute(...args); } };
  expect(await answerFeedCardElsewhere({ ...f.agent, output }, "weight-goal", report({ choice: "lower" }), now)).toMatchObject({ alreadyAnswered: false });
  expect(unwrap(await f.responses.query<unknown>("SELECT response_id, revision FROM feed_responses")).rows).toEqual([["resp-race", 1]]);
  expect(await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now)).toMatchObject({ alreadyAnswered: true, answeredInFeed: { responseId: "resp-race", choiceId: "keep" } });
});

test("the same command again writes nothing and gives what is recorded, also after a reply", async () => {
  const f = await feed(decision);
  await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now);
  const again = { reportedAnswer: { choiceId: "lower", where: "Day Planner" }, answeredAt: "2026-12-05T11:30:00.000Z", alreadyAnswered: true };
  const later = new Date("2026-12-06T12:00:00Z");
  // Without --at the time is now: a new time on every run, not a new answer.
  expect(await answerFeedCardElsewhere(f.agent, "weight-goal", parseReportedAnswer({ choice: "lower", where: "Day Planner" }, later), later)).toMatchObject({ ...again, revision: 2 });
  expect(await f.cardRows()).toHaveLength(2);
  const closed = await f.current();
  unwrap(await publishFeedCard(f.output, { ...closed, revision: 3, issuanceId: "weight-goal-r3", payload: { ...closed.payload, render: "thread", replies: [{ text: "Done.", at: "2026-12-05T13:00:00Z" }] } }));
  expect(await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), later)).toMatchObject({ ...again, revision: 3 });
  expect(await f.cardRows()).toHaveLength(3);
});

test("a different answer is refused with what is recorded", async () => {
  const f = await feed(decision);
  await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now);
  for (const other of [report({ choice: "keep" }), report({ text: "lower" })]) {
    await expect(answerFeedCardElsewhere(f.agent, "weight-goal", other, now)).rejects.toMatchObject({
      code: "INVALID_INPUT", exitCode: 1,
      message: 'A different answer is already recorded on this card: choice "lower", in "Day Planner" at 2026-12-05T11:30:00.000Z. Nothing was written.',
    });
  }
  expect(await f.cardRows()).toHaveLength(2);
});

test("two runs at once leave one report, and the later one hears what is recorded", async () => {
  for (const choice of ["lower", "keep"]) {
    const f = await feed(decision);
    const output: FeedDatabase = { ...f.output, async execute(...args) { await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now); return f.output.execute(...args); } };
    const second = answerFeedCardElsewhere({ ...f.agent, output }, "weight-goal", report({ choice, at: "2026-12-05T11:45:00Z" }), new Date("2026-12-05T12:00:01Z"));
    if (choice === "lower") expect(await second).toMatchObject({ alreadyAnswered: true, answeredAt: "2026-12-05T11:30:00.000Z" });
    else await expect(second).rejects.toThrow("A different answer is already recorded");
    expect(await f.cardRows()).toHaveLength(2);
  }
});

test("only an open, untyped decision with that choice can be closed", async () => {
  const cases: Array<[Partial<FeedCard>, string]> = [
    [{ payload: { sitrep: { version: 1, record: { kind: "approval", id: "a1" } } } }, "typed card"],
    [{ payload: { sitrepThread: { version: 1 } } }, "typed card"],
    [{ kind: "update", needsResponse: false, choices: undefined }, "doesn't ask for an answer"],
    [{ needsResponse: false }, "doesn't ask for an answer"],
    [{ kind: "page" }, "doesn't ask for an answer"],
    [{ payload: { page: { image: "https://example.com/a.png", questions: [{ id: "q", question: "Which?" }] } } }, "has a page of questions"],
    [{ payload: { resolution: { state: "superseded", reason: "Replaced" } } }, "already closed"],
    [{ choices: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }] }, 'no choice "lower". Its choices are: yes, no.'],
    [{ choices: undefined }, 'no choice "lower". Its choices are: none.'],
  ];
  for (const [change, message] of cases) {
    const f = await feed({ ...decision, ...change });
    await expect(answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now)).rejects.toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining(message) });
    expect(await f.cardRows()).toHaveLength(1);
  }
});

test("a question asked anew after a drop can be closed, and one that only gained a reply since the drop can't", async () => {
  const drop = ({ output, responses }: { output: FeedDatabase; responses: FeedDatabase }) => appendFeedMessage(output, responses,
    { cardId: "weight-goal", revision: 1, issuanceId: "weight-goal-r1", responseId: "drop", kind: "message", text: "Dropped", createdAt: "2026-12-05T10:00:00Z" },
    { type: "feed.drop", version: 1, data: {} }).then(unwrap);
  const anew = await feed(decision);
  await drop(anew);
  unwrap(await publishFeedCard(anew.output, { ...decision, revision: 2, issuanceId: "weight-goal-r2", title: "Lower the goal by half a kilo?" }));
  expect(await answerFeedCardElsewhere(anew.agent, "weight-goal", report({ choice: "lower" }), now)).toMatchObject({ revision: 3, alreadyAnswered: false });

  const replied = await feed(decision);
  await drop(replied);
  const reply = { text: "Fine.", at: "2026-12-05T10:05:00Z" };
  unwrap(await publishFeedCard(replied.output, { ...decision, revision: 2, issuanceId: "weight-goal-r2", payload: { ...decision.payload, render: "thread", replies: [reply] } }));
  unwrap(await publishFeedCard(replied.output, { ...decision, revision: 3, issuanceId: "weight-goal-r3", payload: { ...decision.payload, render: "thread", replies: [reply, { ...reply, text: "Noted." }] } }));
  await expect(answerFeedCardElsewhere(replied.agent, "weight-goal", report({ choice: "lower" }), now)).rejects.toThrow("The owner dropped this card in the Feed. Nothing was written.");
  expect(await replied.cardRows()).toHaveLength(3);
});

test("a card closed as answered and then withdrawn is withdrawn", async () => {
  const f = await feed(decision);
  await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now);
  await withdrawFeedCard(f.output, "weight-goal", { now });
  await expect(answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now)).rejects.toThrow("This card was withdrawn. Nothing was written.");
  expect(await f.cardRows()).toHaveLength(3);
});

test("a withdrawn card, one the owner dropped, and an unknown one are refused", async () => {
  const f = await feed(decision, { ...decision, cardId: "dropped", issuanceId: "dropped-r1" });
  await withdrawFeedCard(f.output, "weight-goal", { now });
  unwrap(await appendFeedMessage(f.output, f.responses,
    { cardId: "dropped", revision: 1, issuanceId: "dropped-r1", responseId: "drop", kind: "message", text: "Dropped", createdAt: "2026-12-05T10:00:00Z" },
    { type: "feed.drop", version: 1, data: {} }));
  const before = await f.cardRows();
  await expect(answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now)).rejects.toThrow("This card was withdrawn. Nothing was written.");
  await expect(answerFeedCardElsewhere(f.agent, "dropped", report({ choice: "lower" }), now)).rejects.toThrow("The owner dropped this card in the Feed. Nothing was written.");
  await expect(answerFeedCardElsewhere(f.agent, "weight", report({ choice: "lower" }), now)).rejects.toMatchObject({ code: "NOT_FOUND", exitCode: 4 });
  expect(await f.cardRows()).toEqual(before);
});

test("a decision past its expiry can still be closed as answered", async () => {
  const f = await feed({ ...decision, payload: { expiresAt: "2026-12-05T11:45:00Z" } });
  expect(await answerFeedCardElsewhere(f.agent, "weight-goal", report({ choice: "lower" }), now)).toMatchObject({ alreadyAnswered: false });
});

test("responses that can't be read stop the command before it writes", async () => {
  const f = await feed(decision);
  const responses: FeedReadDatabase = { query: async () => ({ ok: false, error: { code: "PERMISSION_DENIED", message: "not authorized", service: "sql" } }) };
  await expect(answerFeedCardElsewhere({ ...f.agent, responses }, "weight-goal", report({ choice: "lower" }), now)).rejects.toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
  expect(await f.cardRows()).toHaveLength(1);
});

test("the options need one answer, a place, and a UTC time that isn't ahead", () => {
  const where = "Day Planner";
  for (const options of [
    { where }, { where, choice: "a", text: "b" }, { where, text: "  " }, { where, text: "x".repeat(10_001) },
    { where, text: "\u200b\u3164" }, { where: " ", choice: "a" }, { where: "x".repeat(41), choice: "a" },
    ...["\u200b", "\u3164\u2060", "\u2800", "-", "Day Planner. You chose “Keep 82 kg” here in the Feed", "Day Planner. You chose Keep", "a: b", "a”", "a!"].map((place) => ({ where: place, choice: "a" })),
    { where, choice: "a", at: "2026-02-30T00:00:00Z" }, { where, choice: "a", at: "2026-12-04T24:00:00Z" },
    { where, choice: "a", at: "yesterday" }, { where, choice: "a", at: "2026-12-05T11:30:00+02:00" },
    { where, choice: "a", at: "2026-13-05T11:30:00Z" }, { where, choice: "a", at: "2026-12-05T13:00:00Z" },
  ]) {
    let error: unknown;
    try { parseReportedAnswer(options, now); } catch (caught) { error = caught; }
    expect(error).toMatchObject({ code: "INVALID_INPUT", exitCode: 2 });
  }
  expect(parseReportedAnswer({ where, choice: "a" }, now).at).toBe("2026-12-05T12:00:00.000Z");
  expect(parseReportedAnswer({ where, choice: "a", at: "2024-02-29T23:59Z" }, now).at).toBe("2024-02-29T23:59:00.000Z");
  for (const place of ["Day Planner", "tinycloud.chat", "Slack #ops (work)", "エージェント", "نماینده"]) expect(parseReportedAnswer({ where: ` ${place}\u200b `, choice: "a" }, now).where).toBe(place);
});
