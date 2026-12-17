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
export const FEED_RATING_SUPERSEDES_ID_MAX = 128 as const;

export const FEED_RATING_REASONS = [
  { id: "unnecessary_ask", label: "Didn't need me" },
  { id: "too_technical", label: "Too technical" },
  { id: "missing_context", label: "Missing info" },
  { id: "wrong_timing", label: "Wrong timing" },
] as const;

export type FeedRatingReasonId = (typeof FEED_RATING_REASONS)[number]["id"];

export const FEED_RATING_REASON_RE = /^[a-z][a-z0-9_]{0,31}$/;
export const FEED_RATING_SUPERSEDES_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
export const FEED_RATING_TEXT_RE = /^Rating: (up|down|clear)(?: \[([a-z][a-z0-9_]{0,31})\])?(?:: (.*))?$/s;

// Strip bidi controls, invisible formatting characters, and Unicode tag characters while preserving ZWJ (U+200D), ZWNJ (U+200C), and variation selectors (U+FE0F).
const FEED_RATING_STRIP_RE = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b\u2060-\u2064\u00ad\ufeff\u{E0000}-\u{E007F}]/gu;
// Collapse C0/DEL/C1 control characters and whitespace into a single ASCII space.
const FEED_RATING_SPACE_RE = /[\u0000-\u001f\u007f-\u009f\s]+/g;

type WellFormedString = string & {
  toWellFormed?: () => string;
  isWellFormed?: () => boolean;
};

function toWellFormedString(value: string): string {
  const fn = (value as WellFormedString).toWellFormed;
  if (typeof fn === "function") return fn.call(value);
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value[i]! + value[i + 1]!;
        i++;
      } else {
        out += "\ufffd";
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += "\ufffd";
    } else {
      out += value[i]!;
    }
  }
  return out;
}

function isWellFormedString(value: string): boolean {
  const fn = (value as WellFormedString).isWellFormed;
  if (typeof fn === "function") return fn.call(value);
  return toWellFormedString(value) === value;
}

export interface CardRatingResponseLike {
  kind?: string | null;
  text?: string | null;
  payloadType?: string | null;
  payloadVersion?: number | null;
  payload?: { type?: string | null; version?: number | null; data?: unknown } | null;
}

export type {
  FeedCardRatingPayload,
  FeedCardRatingPayloadData,
  FeedRatingVote,
  ParsedFeedCardRating,
} from "./types";

/**
 * Normalizes a card rating note to a single-line, trimmed UTF-16 string:
 * replaces lone surrogates with U+FFFD, strips bidi/invisible/tag characters
 * (preserving ZWJ, ZWNJ, and variation selectors), collapses C0/DEL/C1 control
 * characters and whitespace to single ASCII spaces, and trims. Returns `""` for
 * non-string or blank inputs.
 */
export function normalizeCardRatingNote(note: string): string {
  if (typeof note !== "string") return "";
  return toWellFormedString(note)
    .replace(FEED_RATING_STRIP_RE, "")
    .replace(FEED_RATING_SPACE_RE, " ")
    .trim();
}

/** Whether `note` is well-formed, trimmed, single-line normalized, non-empty, and within `FEED_RATING_NOTE_MAX` UTF-16 code units. */
export function isValidCardRatingNote(note: string): boolean {
  return (
    typeof note === "string" &&
    note.length > 0 &&
    note.length <= FEED_RATING_NOTE_MAX &&
    isWellFormedString(note) &&
    normalizeCardRatingNote(note) === note
  );
}

function isValidSupersedesResponseId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= FEED_RATING_SUPERSEDES_ID_MAX &&
    FEED_RATING_SUPERSEDES_ID_RE.test(value)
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
    const cleaned = normalizeCardRatingNote(data.note);
    if (cleaned.length === 0 || cleaned.length > FEED_RATING_NOTE_MAX) {
      throw new Error(`Card rating note must be non-empty and at most ${FEED_RATING_NOTE_MAX} characters`);
    }
    normalizedNote = cleaned;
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
export function isCardRating(response: CardRatingResponseLike | null | undefined): boolean {
  if (response === null || response === undefined || typeof response !== "object") return false;
  if (response.kind !== "message") return false;
  if (response.payloadType === CARD_RATING_MESSAGE_TYPE && response.payloadVersion === CARD_RATING_VERSION) {
    return true;
  }
  const payload = response.payload;
  return (
    response.payloadType == null &&
    response.payloadVersion == null &&
    payload !== null &&
    payload !== undefined &&
    typeof payload === "object" &&
    payload.type === CARD_RATING_MESSAGE_TYPE &&
    payload.version === CARD_RATING_VERSION
  );
}

const RATING_PAYLOAD_KEYS: ReadonlySet<string> = new Set(["vote", "reason", "note", "supersedesResponseId"]);

/**
 * Parses a stored or streamed feed response as a `feed.rating` v1 vote.
 * Gated strictly on {@link isCardRating}; returns `null` for plain comments,
 * other payload versions, or invalid header/payload content.
 */
export function parseCardRating(response: CardRatingResponseLike | null | undefined): ParsedFeedCardRating | null {
  if (!isCardRating(response) || response === null || response === undefined) return null;
  if (typeof response.text !== "string") return null;
  const fromText = parseCardRatingText(response.text);
  if (fromText === null) return null;
  if (response.payload !== null && response.payload !== undefined) {
    const payload = response.payload;
    if (
      typeof payload !== "object" ||
      payload.type !== CARD_RATING_MESSAGE_TYPE ||
      payload.version !== CARD_RATING_VERSION ||
      payload.data === null ||
      payload.data === undefined ||
      typeof payload.data !== "object" ||
      Array.isArray(payload.data)
    ) {
      return null;
    }
    const data = payload.data as Record<string, unknown>;
    for (const key of Object.keys(data)) {
      if (!RATING_PAYLOAD_KEYS.has(key)) return null;
    }
    if (!isCardRatingVote(data.vote)) return null;
    if (data.vote === "clear" && (data.reason !== undefined || data.note !== undefined)) return null;
    if (data.reason !== undefined && !isCardRatingReason(data.reason)) return null;
    if (data.note !== undefined && (typeof data.note !== "string" || !isValidCardRatingNote(data.note))) return null;
    if (data.supersedesResponseId !== undefined && !isValidSupersedesResponseId(data.supersedesResponseId)) {
      return null;
    }
    try {
      if (formatCardRatingText(data as unknown as FeedCardRatingPayloadData) !== response.text) return null;
    } catch {
      return null;
    }
  }
  return fromText;
}

/** Builds the `NewFeedMessage` header and `FeedResponsePayload` for a card rating on one exact card identity. */
export function cardRatingMessage(
  data: FeedCardRatingPayloadData,
  identity: FeedResponseIdentity,
  createdAt: string,
): { message: NewFeedMessage; payload: FeedResponsePayload } {
  const normalized = normalizeCardRatingData(data);
  if (data.supersedesResponseId !== undefined) {
    if (!isValidSupersedesResponseId(data.supersedesResponseId)) {
      throw new Error("Card rating supersedesResponseId must match the response ID format");
    }
    if (data.supersedesResponseId === identity.responseId) {
      throw new Error("Card rating cannot supersede its own response ID");
    }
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
