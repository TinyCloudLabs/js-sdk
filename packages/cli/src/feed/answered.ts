import { isDeepStrictEqual } from "node:util";
import { publishFeedCard } from "@tinycloud/sdk-services/feed";
import type { FeedCard, FeedDatabase, FeedReadDatabase } from "@tinycloud/sdk-services/feed";
import { ExitCode } from "../config/constants.js";
import { CLIError, cliErrorFromService } from "../output/errors.js";
import { latestPublishedCard } from "./withdraw.js";

/** The answer as the agent reports it: one of the card's choices, or the owner's own words. */
export type ReportedAnswer = { choiceId: string } | { text: string };

export interface AnsweredFeedCard {
  cardId: string;
  /** The revision that carries the report. */
  revision: number;
  issuanceId: string;
  /** What is recorded on the card; when it was already recorded, that and not this run's options. */
  reportedAnswer: ReportedAnswer & { where: string };
  answeredAt: string;
  /** True when this answer was already recorded: nothing was written. */
  alreadyAnswered: boolean;
}

/** The owner's own answer in the Feed stands: nothing was written. */
export interface AnsweredInFeed {
  cardId: string;
  alreadyAnswered: true;
  answeredInFeed: { responseId: string; revision: number; choiceId?: string; text?: string; createdAt: string };
}

const WHERE_MAX = 40;
/** A place is a name ("Day Planner", "tinycloud.chat", "Slack #ops"), never a sentence: no quotation marks, and a dot only inside a word. */
const PLACE = /^(?=.*[\p{L}\p{N}])(?:[\p{L}\p{M}\p{N} &+/@_#()-]|\.(?=[\p{L}\p{N}]))+$/u;
/** The most the Feed itself takes as an answer's words. */
const TEXT_MAX = 10_000;
/** How far ahead of this computer's clock a reported time may be. */
const CLOCK_SKEW_MS = 5 * 60_000;
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;

const usage = (message: string) => new CLIError("INVALID_INPUT", message, ExitCode.USAGE_ERROR);
const refused = (message: string) => new CLIError("INVALID_INPUT", `${message} Nothing was written.`);
const object = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

/** One line of visible text: no invisible, direction-changing or control characters. */
const oneLine = (value: string) => value.replace(/\p{Default_Ignorable_Code_Point}/gu, "").replace(/[\s\p{Cc}\u2800]+/gu, " ").trim();
/** Quotation marks, and signs that look like them. */
const QUOTE_MARKS = /[\p{Quotation_Mark}`´ʹ-ʽ˝ˮ״′-‷⁗❛-❠〃🙶-🙸]+/gu;
/** Words from the card or the command, inside quotation marks that nothing in them can close. TinyCloud One quotes them the same way. */
const quoted = (value: string) => `“${oneLine(value).replace(QUOTE_MARKS, "'")}”`;

/** The command's options, checked before anything is read. */
export function parseReportedAnswer(
  options: { choice?: string; text?: string; where: string; at?: string }, now = new Date(),
): { answer: ReportedAnswer; where: string; at: string } {
  if ((options.choice === undefined) === (options.text === undefined)) throw usage("Give the owner's answer as either --choice <choiceId> or --text <words>.");
  const text = options.text?.trim();
  if (text !== undefined && (!oneLine(text) || text.length > TEXT_MAX)) throw usage(`--text must be 1 to ${TEXT_MAX} characters.`);
  const where = oneLine(options.where);
  if (where.length > WHERE_MAX || !PLACE.test(where)) throw usage(`--where must be the name of the place the owner answered, such as "Day Planner": at most ${WHERE_MAX} letters, numbers and spaces.`);
  const time = options.at === undefined ? now.getTime() : UTC_TIME.test(options.at) ? Date.parse(options.at) : Number.NaN;
  // A day the month doesn't have parses as a day in the next one.
  if (!Number.isFinite(time) || (options.at !== undefined && new Date(time).toISOString().slice(0, 10) !== options.at.slice(0, 10))) {
    throw usage("--at must be a UTC time such as 2026-11-03T09:00:00Z.");
  }
  if (time > now.getTime() + CLOCK_SKEW_MS) throw usage("--at is in the future.");
  return { answer: text === undefined ? { choiceId: options.choice! } : { text }, where, at: new Date(time).toISOString() };
}

/** Whether `next` is `previous` with replies added and nothing else: the same question, as TinyCloud One tells (isReplyOnlyRevision). */
function onlyAddsReplies(previous: FeedCard, next: FeedCard): boolean {
  const split = ({ revision: _revision, issuanceId: _issuance, createdAt: _created, payload = {}, ...card }: FeedCard) => {
    const { replies = [], render, ...rest } = payload;
    return { replies, render, rest: { ...card, payload: rest } };
  };
  const before = split(previous);
  const after = split(next);
  if (!Array.isArray(before.replies) || !Array.isArray(after.replies) || after.replies.length <= before.replies.length) return false;
  const firstReply = before.replies.length === 0 && (before.render ?? "post") === "post" && after.render === "thread";
  return (firstReply || before.render === after.render) && isDeepStrictEqual(before.rest, after.rest)
    && isDeepStrictEqual(before.replies, after.replies.slice(0, before.replies.length));
}

const issuanceKey = (revision: unknown, issuanceId: unknown) => JSON.stringify([Number(revision), issuanceId]);

/** Whether one of these dropped issuances is the question `latest` asks: a drop doesn't carry over to a question asked anew. */
async function droppedQuestion(output: FeedReadDatabase, latest: FeedCard, dropped: ReadonlySet<string>): Promise<boolean> {
  const result = await output.query<unknown>(
    `SELECT card_json FROM feed_cards WHERE sequence IN (SELECT MAX(sequence) FROM feed_cards WHERE card_id = ? AND revision < ? GROUP BY revision)
     ORDER BY revision DESC`, [latest.cardId, latest.revision]);
  if (!result.ok) throw cliErrorFromService(result.error);
  let card = latest;
  for (const [json] of result.data.rows as unknown[][]) {
    if (dropped.has(issuanceKey(card.revision, card.issuanceId))) return true;
    const previous = JSON.parse(String(json)) as FeedCard;
    if (!onlyAddsReplies(previous, card)) return false;
    card = previous;
  }
  return dropped.has(issuanceKey(card.revision, card.issuanceId));
}

/** What the owner did with this card in the Feed, on any of its revisions: their newest answer, else the issuances they dropped. */
async function ownerResponse(responses: FeedReadDatabase, cardId: string): Promise<{ answer?: AnsweredInFeed["answeredInFeed"]; dropped: Set<string> }> {
  const field = (name: string) => `json_extract(r.response_json, '$.${name}')`;
  const result = await responses.query<unknown>(
    `SELECT ${field("kind")}, p.payload_type, r.response_id, r.revision, ${field("choiceId")}, ${field("text")}, ${field("createdAt")}, r.issuance_id
     FROM feed_responses r LEFT JOIN feed_response_payloads p ON p.response_id = r.response_id
     WHERE r.card_id = ? ORDER BY r.sequence DESC`, [cardId], { redactErrors: true });
  if (!result.ok) throw cliErrorFromService(result.error);
  const rows = result.data.rows as unknown[][];
  const answer = rows.find(([kind]) => kind === "answer" || kind === "followup");
  const dropped = new Set(rows.filter(([, payloadType]) => payloadType === "feed.drop").map((row) => issuanceKey(row[3], row[7])));
  if (!answer) return { dropped };
  const [, , responseId, revision, choiceId, text, createdAt] = answer;
  return {
    dropped,
    answer: {
      responseId: String(responseId), revision: Number(revision),
      ...(typeof choiceId === "string" ? { choiceId } : {}), ...(typeof text === "string" ? { text } : {}), createdAt: String(createdAt),
    },
  };
}

/** The report a revision already carries, as this command wrote it; a withdrawal after it ended the card. */
function recorded(card: FeedCard): { answer: ReportedAnswer; where: string; at: string } | undefined {
  const resolution = object(card.payload?.resolution);
  const reported = object(resolution?.reportedAnswer);
  if (!reported || card.payload?.withdrawn !== undefined) return undefined;
  const answer = typeof reported.choiceId === "string" ? { choiceId: reported.choiceId } : { text: String(reported.text) };
  return { answer, where: String(reported.where), at: String(resolution!.at) };
}

const label = (card: FeedCard, choiceId: string) => card.choices?.find((choice) => choice.id === choiceId)?.label ?? choiceId;

function described(card: FeedCard, { answer, where }: { answer: ReportedAnswer; where: string }): string {
  return "choiceId" in answer ? `you chose ${quoted(label(card, answer.choiceId))} in ${quoted(where)}.` : `you answered in ${quoted(where)}: ${quoted(answer.text)}.`;
}

/** The outcome when the newest revision already carries a report: the same answer is done, another is refused. */
function already(card: FeedCard, answer: ReportedAnswer): AnsweredFeedCard | undefined {
  const earlier = recorded(card);
  if (!earlier) return undefined;
  if (JSON.stringify(earlier.answer) !== JSON.stringify(answer)) {
    const said = "choiceId" in earlier.answer ? `choice ${JSON.stringify(earlier.answer.choiceId)}` : `text ${JSON.stringify(earlier.answer.text)}`;
    throw refused(`A different answer is already recorded on this card: ${said}, in ${JSON.stringify(earlier.where)} at ${earlier.at}.`);
  }
  return {
    cardId: card.cardId, revision: card.revision, issuanceId: card.issuanceId,
    reportedAnswer: { ...earlier.answer, where: earlier.where }, answeredAt: earlier.at, alreadyAnswered: true,
  };
}

/** Why this card can't be closed as answered, or undefined for an open decision that has the choice. */
function refusal(card: FeedCard, answer: ReportedAnswer): string | undefined {
  if (card.payload?.withdrawn !== undefined) return "This card was withdrawn.";
  if (card.payload?.resolution !== undefined) return "This card is already closed.";
  if (card.kind !== "decision" || !card.needsResponse) return "This card doesn't ask for an answer: only an open decision can be closed as answered.";
  if (card.payload?.page !== undefined) return "This card has a page of questions: only a plain decision can be closed as answered.";
  if ("choiceId" in answer && !card.choices?.some((choice) => choice.id === answer.choiceId)) {
    return `This card has no choice ${JSON.stringify(answer.choiceId)}. Its choices are: ${card.choices?.map((choice) => choice.id).join(", ") || "none"}.`;
  }
  return undefined;
}

/**
 * Close the agent's own open decision because the owner answered it somewhere other than the Feed. Like a withdrawal, it
 * is a new revision of the same card: Home stops asking (`needsResponse: false`), and `payload.resolution` says why. What
 * was answered is the agent's report, kept in `resolution.reportedAnswer`; it is never an owner response, which only the
 * owner's own session can write. An answer the owner gave in the Feed, on any revision, stands: nothing is written. One
 * that lands after that check stands too, since the app shows a real answer over a report.
 */
export async function answerFeedCardElsewhere(
  databases: { output: FeedDatabase; responses: FeedReadDatabase }, cardId: string,
  report: { answer: ReportedAnswer; where: string; at: string }, now = new Date(),
): Promise<AnsweredFeedCard | AnsweredInFeed> {
  const { output, responses } = databases;
  const { answer, where, at } = report;
  const latest = await latestPublishedCard(output, cardId);
  if (!latest) throw new CLIError("NOT_FOUND", `No published card has the ID ${JSON.stringify(cardId)}`, ExitCode.NOT_FOUND);
  if (latest.payload?.sitrep !== undefined || latest.payload?.sitrepThread !== undefined) {
    throw refused("This is a typed card, such as an approval: only a plain decision can be closed as answered.");
  }
  const owner = await ownerResponse(responses, cardId);
  if (owner.answer) return { cardId, alreadyAnswered: true, answeredInFeed: owner.answer };
  const done = already(latest, answer);
  if (done) return done;
  const reason = refusal(latest, answer);
  if (reason) throw refused(reason);
  if (owner.dropped.size > 0 && await droppedQuestion(output, latest, owner.dropped)) throw refused("The owner dropped this card in the Feed.");
  const closed: FeedCard = {
    ...latest,
    revision: latest.revision + 1,
    // Fixed from the card it closes, so two runs at once, or a retry that lost its reply, leave one report.
    issuanceId: `${latest.issuanceId}-answered-elsewhere`,
    needsResponse: false,
    createdAt: now.toISOString(),
    payload: {
      ...latest.payload,
      // Apps that don't know reportedAnswer show "Resolved" and this reason, so it says who reported it.
      resolution: { state: "resolved", reason: `This card's agent says ${described(latest, report)}`, at, reportedAnswer: { ...answer, where } },
    },
  };
  const published = await publishFeedCard(output, closed);
  if (!published.ok) {
    // Another run may have closed the card first, under the same fixed issuance.
    const current = await latestPublishedCard(output, cardId);
    const first = current && already(current, answer);
    if (first) return first;
    throw cliErrorFromService(published.error);
  }
  return { cardId, revision: closed.revision, issuanceId: closed.issuanceId, reportedAnswer: { ...answer, where }, answeredAt: at, alreadyAnswered: false };
}
