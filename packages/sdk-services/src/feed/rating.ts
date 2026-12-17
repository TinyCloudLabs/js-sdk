import type {
  FeedCardRatingPayload,
  FeedCardRatingPayloadData,
  FeedRatingVote,
  FeedResponseIdentity,
  FeedResponsePayload,
  JSONValue,
  NewFeedMessage,
  ParsedFeedCardRating,
} from "./types";

export const CARD_RATING_MESSAGE_TYPE = "feed.rating" as const;
export const CARD_RATING_VERSION = 1 as const;
export const FEED_RATING_NOTE_MAX = 280 as const;

export const FEED_RATING_REASONS = [
  { id: "unnecessary_ask", label: "Didn't need me" },
  { id: "too_technical", label: "Too technical" },
  { id: "missing_context", label: "Missing info" },
  { id: "wrong_timing", label: "Wrong timing" },
] as const;

export type FeedRatingReasonId = (typeof FEED_RATING_REASONS)[number]["id"];

export const FEED_RATING_REASON_RE = /^[a-z][a-z0-9_]{0,31}$/;
export const FEED_RATING_TEXT_RE = /^Rating: (up|down|clear)(?: \[([a-z][a-z0-9_]{0,31})\])?(?:: (.*))?$/s;

export type {
  FeedCardRatingPayload,
  FeedCardRatingPayloadData,
  FeedRatingVote,
  ParsedFeedCardRating,
} from "./types";

/** Collapses ASCII control characters and whitespace runs into single spaces and trims; returns undefined if empty. */
export function normalizeCardRatingNote(note: string): string | undefined {
  const normalized = note.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
  return normalized.length > 0 ? normalized : undefined;
}

/** Whether `note` is already trimmed, single-line normalized, non-empty, and within `FEED_RATING_NOTE_MAX`. */
export function isValidCardRatingNote(note: string): boolean {
  return (
    typeof note === "string" &&
    note.length >= 1 &&
    note.length <= FEED_RATING_NOTE_MAX &&
    normalizeCardRatingNote(note) === note
  );
}

/** Type guard for valid card rating votes (`up`, `down`, or `clear`). */
export function isCardRatingVote(value: unknown): value is FeedRatingVote {
  return value === "up" || value === "down" || value === "clear";
}

/** Type guard for valid lowercase card rating reason slugs. */
export function isCardRatingReason(value: unknown): value is string {
  return typeof value === "string" && FEED_RATING_REASON_RE.test(value);
}

function normalizeCardRatingData(data: FeedCardRatingPayloadData): {
  vote: FeedRatingVote;
  reason?: string;
  note?: string;
} {
  if (!isCardRatingVote(data.vote)) {
    throw new Error("Invalid card rating vote");
  }
  if (data.vote === "clear") {
    if (data.reason !== undefined || data.note !== undefined) {
      throw new Error("Clear card ratings cannot include a reason or note");
    }
    return { vote: "clear" };
  }
  if (data.reason !== undefined && !isCardRatingReason(data.reason)) {
    throw new Error("Invalid card rating reason");
  }
  let normalizedNote: string | undefined;
  if (data.note !== undefined) {
    if (typeof data.note !== "string") {
      throw new Error("Card rating note must be a string");
    }
    normalizedNote = normalizeCardRatingNote(data.note);
    if (normalizedNote === undefined || normalizedNote.length > FEED_RATING_NOTE_MAX) {
      throw new Error(`Card rating note must be non-empty and at most ${FEED_RATING_NOTE_MAX} characters`);
    }
  }
  const normalized: { vote: FeedRatingVote; reason?: string; note?: string } = { vote: data.vote };
  if (data.reason !== undefined) normalized.reason = data.reason;
  if (normalizedNote !== undefined) normalized.note = normalizedNote;
  return normalized;
}

/** Serializes a card rating payload into its canonical deterministic header `text`. */
export function formatCardRatingText(data: FeedCardRatingPayloadData): string {
  const normalized = normalizeCardRatingData(data);
  let text = `Rating: ${normalized.vote}`;
  if (normalized.reason !== undefined) {
    text += ` [${normalized.reason}]`;
  }
  if (normalized.note !== undefined) {
    text += `: ${normalized.note}`;
  }
  return text;
}

/** Parses a canonical card rating header `text`, returning `null` when the string is not strictly canonical. */
export function parseCardRatingText(text: string): ParsedFeedCardRating | null {
  if (typeof text !== "string") return null;
  const match = FEED_RATING_TEXT_RE.exec(text);
  if (!match) return null;
  const vote = match[1] as FeedRatingVote;
  const reason = match[2];
  const note = match[3];
  if (vote === "clear" && (reason !== undefined || note !== undefined)) {
    return null;
  }
  if (note !== undefined && !isValidCardRatingNote(note)) {
    return null;
  }
  const parsed: ParsedFeedCardRating = { vote };
  if (reason !== undefined) parsed.reason = reason;
  if (note !== undefined) parsed.note = note;
  return parsed;
}

/** Whether a stored or streamed feed response is a `feed.rating` v1 message rather than a conversation comment. */
export function isCardRating(response: { kind: string; payloadType?: string; payloadVersion?: number }): boolean {
  return (
    response.kind === "message" &&
    response.payloadType === CARD_RATING_MESSAGE_TYPE &&
    response.payloadVersion === CARD_RATING_VERSION
  );
}

/** Builds the `NewFeedMessage` header and `FeedResponsePayload` for a card rating on one exact card identity. */
export function cardRatingMessage(
  data: FeedCardRatingPayloadData,
  identity: FeedResponseIdentity,
  createdAt: string,
): { message: NewFeedMessage; payload: FeedResponsePayload } {
  const normalized = normalizeCardRatingData(data);
  if (
    data.supersedesResponseId !== undefined &&
    (typeof data.supersedesResponseId !== "string" || data.supersedesResponseId.length === 0)
  ) {
    throw new Error("Card rating supersedesResponseId must be a non-empty string");
  }

  const payloadData: Record<string, JSONValue> = { vote: normalized.vote };
  if (normalized.reason !== undefined) payloadData.reason = normalized.reason;
  if (normalized.note !== undefined) payloadData.note = normalized.note;
  if (data.supersedesResponseId !== undefined) payloadData.supersedesResponseId = data.supersedesResponseId;

  return {
    message: {
      responseId: identity.responseId,
      cardId: identity.cardId,
      revision: identity.revision,
      issuanceId: identity.issuanceId,
      kind: "message",
      text: formatCardRatingText(normalized),
      createdAt,
    },
    payload: {
      type: CARD_RATING_MESSAGE_TYPE,
      version: CARD_RATING_VERSION,
      data: payloadData,
    },
  };
}
