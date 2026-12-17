import { ErrorCodes, err, ok } from "../types";
import type { Result } from "../types";
import type { QueryOptions, SqlStatement, SqlValue } from "../sql/types";
import type {
  FeedApi, FeedCard, FeedCardIdentity, FeedDatabase, FeedHandling, FeedReadDatabase, FeedResponse,
  FeedResponseHandling, FeedResponseIdentity, FeedResponsePayload, NewFeedMessage, NewFeedResponse,
} from "./types";
import { feedChoiceEdit, feedChoiceEditSchema, feedEditTextLimit, feedPayloadEditSchema, feedResponseHeaderSchema, feedResponsePayloadSchema, newFeedMessageSchema, newFeedResponseSchema } from "./schemas";
import { projectFeedResponseNotification } from "./notification";
import { isReplyOnlyRevision } from "./reply-only";

const PRIVATE_RESPONSE_OPTIONS: QueryOptions & { redactErrors: true } = { redactErrors: true };

export function feedError(code: string, message: string): Result<never> {
  return err({ code, message, service: "feed" });
}

// Canonical JSON makes identity replay independent of object-key insertion order.
export function feedJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const sorted: Record<string, unknown> = Object.create(null);
      for (const key of Object.keys(item).sort()) sorted[key] = (item as Record<string, unknown>)[key];
      return sorted;
    }
    return item;
  });
}

function validIdentity(identity: FeedCardIdentity): boolean {
  return typeof identity.cardId === "string" && identity.cardId.length > 0 &&
    Number.isSafeInteger(identity.revision) && identity.revision > 0 &&
    typeof identity.issuanceId === "string" && identity.issuanceId.length > 0;
}

export function sameFeedIdentity(a: FeedCardIdentity, b: FeedCardIdentity): boolean {
  return a.cardId === b.cardId && a.revision === b.revision && a.issuanceId === b.issuanceId;
}

async function jsonRows<T>(
  db: FeedReadDatabase, sql: string, params: SqlValue[] = [], options?: QueryOptions,
): Promise<Result<T[]>> {
  const result = await db.query<string>(sql, params, options);
  if (!result.ok) return result;
  try {
    return ok(result.data.rows.map((row) => JSON.parse(row[0]) as T));
  } catch {
    return feedError("INVALID_INPUT", "Feed record contains invalid JSON");
  }
}

export const RESPONSE_HEADER_SELECT = `SELECT r.sequence, r.response_json, p.payload_type, p.payload_version
  FROM feed_responses r LEFT JOIN feed_response_payloads p ON p.response_id = r.response_id`;

export function responseDataFailure(message: string, error?: unknown): Result<never> {
  let code: string = ErrorCodes.SQL_ERROR;
  if (error !== null && typeof error === "object" && "code" in error) {
    const candidate = error.code;
    if (typeof candidate === "string" && Object.values(ErrorCodes).some((known) => known === candidate)) code = candidate;
  }
  // Never retain raw payload-bearing SQL messages, causes, stacks, or metadata.
  return feedError(code, message);
}

export function responseFromRow(row: unknown[]): FeedResponse {
  return responseFromHeader(row, feedResponseHeaderSchema.parse(JSON.parse(String(row[1]))));
}

function responseFromHeader(row: unknown[], header: NewFeedResponse | NewFeedMessage): FeedResponse {
  const response: FeedResponse = { ...header, sequence: Number(row[0]) };
  if (row[2] !== null && row[2] !== undefined) {
    response.payloadType = String(row[2]);
    response.payloadVersion = Number(row[3]);
  }
  return projectFeedResponseNotification(response);
}

export async function storedResponse(db: FeedReadDatabase, responseId: string, options: QueryOptions = PRIVATE_RESPONSE_OPTIONS) {
  try {
    const result = await db.query<unknown>(`SELECT r.sequence, r.response_json, p.payload_type, p.payload_version, p.payload_json
      FROM feed_responses r LEFT JOIN feed_response_payloads p ON p.response_id = r.response_id
      WHERE r.response_id = ?`, [responseId], options);
    if (!result.ok) return responseDataFailure("Could not read the saved feed response", result.error);
    const row = result.data.rows[0];
    if (!row) return ok(undefined);
    const header = feedResponseHeaderSchema.parse(JSON.parse(String(row[1])));
    const response = responseFromHeader(row, header);
    const payload: FeedResponsePayload | undefined = row[2] === null || row[2] === undefined ? undefined
      : feedResponsePayloadSchema.parse({ type: row[2], version: Number(row[3]), data: JSON.parse(String(row[4])) });
    return ok({ response, rawHeaderJson: String(row[1]), headerJson: feedJson(header), payload });
  } catch (error) {
    return responseDataFailure("Could not read the saved feed response", error);
  }
}

export const initializeFeedDatabases: FeedApi["initializeFeedDatabases"] = async ({ output, responses }) => {
  const initialized = await output.batch([
    { sql: `CREATE TABLE IF NOT EXISTS feed_cards (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0), issuance_id TEXT NOT NULL,
      card_json TEXT NOT NULL, UNIQUE (card_id, revision, issuance_id)
    )` },
    { sql: `CREATE TABLE IF NOT EXISTS feed_handling (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, handling_id TEXT NOT NULL UNIQUE,
      response_id TEXT NOT NULL, card_id TEXT NOT NULL, revision INTEGER NOT NULL, issuance_id TEXT NOT NULL,
      phase TEXT NOT NULL CHECK (phase IN ('acknowledged', 'succeeded', 'failed')),
      handling_json TEXT NOT NULL
    )` },
    { sql: "CREATE INDEX IF NOT EXISTS feed_handling_response ON feed_handling (response_id, sequence)" },
  ]);
  if (!initialized.ok) return initialized;
  const responseSchema = await responses.batch([
    { sql: `CREATE TABLE IF NOT EXISTS feed_responses (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, response_id TEXT NOT NULL UNIQUE,
      card_id TEXT NOT NULL, revision INTEGER NOT NULL, issuance_id TEXT NOT NULL,
      response_json TEXT NOT NULL
    )` },
    { sql: "CREATE INDEX IF NOT EXISTS feed_responses_card ON feed_responses (card_id, revision, issuance_id, sequence)" },
    { sql: `CREATE TABLE IF NOT EXISTS feed_response_payloads (
      response_id TEXT PRIMARY KEY, payload_type TEXT NOT NULL, payload_version INTEGER NOT NULL, payload_json TEXT NOT NULL
    )` },
    { sql: `CREATE TABLE IF NOT EXISTS feed_response_imports (
      response_id TEXT PRIMARY KEY, card_id TEXT NOT NULL, revision INTEGER NOT NULL, issuance_id TEXT NOT NULL,
      content_sha256 TEXT NOT NULL
    )` },
    { sql: `CREATE TABLE IF NOT EXISTS feed_response_origins (
      response_id TEXT NOT NULL, source_json TEXT NOT NULL, PRIMARY KEY (response_id, source_json)
    )` },
    { sql: `CREATE TABLE IF NOT EXISTS feed_response_delivery_policies (
      response_id TEXT NOT NULL, recipient TEXT NOT NULL, policy_json TEXT NOT NULL,
      PRIMARY KEY (response_id, recipient, policy_json)
    )` },
  ]);
  return responseSchema.ok ? ok(undefined) : responseSchema;
};

export const publishFeedCard: FeedApi["publishFeedCard"] = (output, card) => storeFeedCard(output, card);

export async function storeFeedCard(output: FeedDatabase, card: FeedCard, options?: QueryOptions): Promise<Result<FeedCard>> {
  if (!validIdentity(card)) return feedError("INVALID_INPUT", "A card requires its full ID, positive revision and issuance ID");
  if (card.choices?.some((choice) => choice?.edit !== undefined && !feedChoiceEditSchema.safeParse(choice.edit).success)) {
    return feedError("INVALID_INPUT", "An editable choice needs a valid prefill, maxLength and placeholder");
  }
  if (card.payload?.edit !== undefined) {
    const edit = feedPayloadEditSchema.safeParse(card.payload.edit);
    if (!edit.success || !card.choices?.some((choice) => choice?.id === edit.data.choiceId)) {
      return feedError("INVALID_INPUT", "payload.edit must name one of the card's choices and carry a valid prefill, maxLength and placeholder");
    }
  }
  const encoded = feedJson(card);
  const inserted = await output.execute(
    `INSERT INTO feed_cards (card_id, revision, issuance_id, card_json) VALUES (?, ?, ?, ?)
     ON CONFLICT (card_id, revision, issuance_id) DO NOTHING`,
    [card.cardId, card.revision, card.issuanceId, encoded], options,
  );
  if (!inserted.ok) return inserted;
  const stored = await jsonRows<FeedCard>(output,
    "SELECT card_json FROM feed_cards WHERE card_id = ? AND revision = ? AND issuance_id = ?",
    [card.cardId, card.revision, card.issuanceId], options);
  if (!stored.ok) return stored;
  if (!stored.data[0] || feedJson(stored.data[0]) !== encoded) {
    return feedError("INVALID_INPUT", "A published card identity cannot be silently changed");
  }
  return ok(stored.data[0]);
}

export const listFeedCards: FeedApi["listFeedCards"] = async (output) => {
  return jsonRows<FeedCard>(output, `SELECT card_json FROM feed_cards
    WHERE sequence IN (SELECT MAX(sequence) FROM feed_cards GROUP BY card_id) ORDER BY sequence DESC`);
};

export const appendFeedResponse: FeedApi["appendFeedResponse"] = async (output, responses, input, payload) => {
  try {
    const header = newFeedResponseSchema.safeParse(input);
    if (!header.success) return feedError("INVALID_INPUT", "Invalid feed response header");
    return appendResponse(output, responses, header.data, payload);
  } catch {
    return feedError("INVALID_INPUT", "Invalid feed response header");
  }
};

export const appendFeedMessage: FeedApi["appendFeedMessage"] = async (output, responses, input, payload) => {
  try {
    const header = newFeedMessageSchema.safeParse(input);
    if (!header.success) return feedError("INVALID_INPUT", "Invalid feed message header");
    return appendResponse(output, responses, header.data, payload);
  } catch {
    return feedError("INVALID_INPUT", "Invalid feed message header");
  }
};

async function appendResponse(
  output: FeedReadDatabase,
  responses: FeedDatabase,
  response: NewFeedResponse | NewFeedMessage,
  inputPayload?: FeedResponsePayload,
): Promise<Result<FeedResponse>> {
  let payload: FeedResponsePayload | undefined;
  try {
    if (inputPayload !== undefined) {
      const parsed = feedResponsePayloadSchema.safeParse(inputPayload);
      if (!parsed.success) return feedError("INVALID_INPUT", "Invalid private feed response payload");
      payload = parsed.data;
    }
  } catch {
    return feedError("INVALID_INPUT", "Invalid feed response or private payload");
  }
  try {
    const cards = await jsonRows<FeedCard>(output,
      "SELECT card_json FROM feed_cards WHERE card_id = ? AND revision = ? AND issuance_id = ?",
      [response.cardId, response.revision, response.issuanceId], PRIVATE_RESPONSE_OPTIONS);
    if (!cards.ok) return responseDataFailure("Could not verify the response card issuance", cards.error);
    const card = cards.data[0];
    if (!card || !sameFeedIdentity(card, response)) {
      return feedError("INVALID_INPUT", "The response does not identify a published card issuance");
    }
    if (response.kind !== "message") {
      if (!card.needsResponse) {
        return feedError("INVALID_INPUT", "The response does not identify a published actionable card issuance");
      }
      const choice = response.choiceId === undefined ? undefined : card.choices?.find((candidate) => candidate.id === response.choiceId);
      if (response.choiceId !== undefined && !choice) {
        return feedError("INVALID_INPUT", "The response choice is not part of this card issuance");
      }
      // Edited text on an editable choice is held to that choice's limit; other answers keep their behavior.
      const edit = response.choiceId === undefined ? undefined : feedChoiceEdit(card, response.choiceId);
      if (edit !== undefined && response.text !== undefined && (edit === null || response.text.length > feedEditTextLimit(edit))) {
        return feedError("INVALID_INPUT", "The edited text is longer than this choice allows");
      }
      if (response.supersedesResponseId) {
        const previous = await jsonRows<FeedResponse>(responses,
          "SELECT response_json FROM feed_responses WHERE response_id = ?", [response.supersedesResponseId], PRIVATE_RESPONSE_OPTIONS);
        if (!previous.ok) return responseDataFailure("Could not verify the corrected response", previous.error);
        if (!previous.data[0] || !sameFeedIdentity(previous.data[0], response)) {
          return feedError("INVALID_INPUT", "A correction must reference a response to the same card issuance");
        }
      }
    }
    const encoded = feedJson(response);
    const match = (stored: { response: FeedResponse; headerJson: string; payload?: FeedResponsePayload }) => {
      const samePayload = payload === undefined ? stored.payload === undefined
        : stored.payload !== undefined && feedJson(stored.payload) === feedJson(payload);
      return stored.headerJson === encoded && samePayload ? ok(stored.response)
        : feedError("INVALID_INPUT", "A response ID cannot be reused for different header or private payload content");
    };
    const existing = await storedResponse(responses, response.responseId);
    if (!existing.ok) return existing;
    if (existing.data) return match(existing.data);
    const statements: SqlStatement[] = [{
      sql: "INSERT INTO feed_responses (response_id, card_id, revision, issuance_id, response_json) VALUES (?, ?, ?, ?, ?)",
      params: [response.responseId, response.cardId, response.revision, response.issuanceId, encoded],
    }];
    if (payload !== undefined) statements.push({
      sql: "INSERT INTO feed_response_payloads (response_id, payload_type, payload_version, payload_json) VALUES (?, ?, ?, ?)",
      params: [response.responseId, payload.type, payload.version, feedJson(payload.data)],
    });
    let failed = false;
    let failure: unknown;
    try {
      // A duplicate header aborts this entire transaction; it cannot attach a late payload.
      const saved = await responses.batch(statements, PRIVATE_RESPONSE_OPTIONS);
      if (!saved.ok) { failed = true; failure = saved.error; }
    } catch (error) { failed = true; failure = error; }
    const committed = await storedResponse(responses, response.responseId);
    if (!committed.ok) return failed
      ? responseDataFailure("Could not save the feed response and private payload", failure) : committed;
    if (!committed.data) return responseDataFailure("Could not save the feed response and private payload", failure);
    // Concurrent identical creation is an idempotent replay only after both records match.
    return match(committed.data);
  } catch (error) {
    return responseDataFailure("Could not save the feed response and private payload", error);
  }
}

export async function readFeedResponse(
  responses: FeedReadDatabase,
  responseId: string,
): Promise<Result<{ response: FeedResponse; payload?: FeedResponsePayload } | null>> {
  if (typeof responseId !== "string" || !responseId) {
    return feedError("INVALID_INPUT", "A response ID is required");
  }
  const found = await storedResponse(responses, responseId);
  if (!found.ok) return found;
  return ok(found.data ? { response: found.data.response, ...(found.data.payload === undefined ? {} : { payload: found.data.payload }) } : null);
}

export const readFeedResponsePayload: FeedApi["readFeedResponsePayload"] = async (responses, identity) => {
  if (!validIdentity(identity) || typeof identity.responseId !== "string" || !identity.responseId) {
    return feedError("INVALID_INPUT", "A private payload read requires the full response and card identity");
  }
  try {
    const result = await responses.query<unknown>(`SELECT p.payload_type, p.payload_version, p.payload_json
      FROM feed_responses r LEFT JOIN feed_response_payloads p ON p.response_id = r.response_id
      WHERE r.response_id = ? AND r.card_id = ? AND r.revision = ? AND r.issuance_id = ?`,
    [identity.responseId, identity.cardId, identity.revision, identity.issuanceId], PRIVATE_RESPONSE_OPTIONS);
    if (!result.ok) return responseDataFailure("Could not read the private feed response payload", result.error);
    const row = result.data.rows[0];
    if (!row) return feedError("NOT_FOUND", "The response identity does not match a saved response");
    if (row[0] === null || row[0] === undefined) return ok(undefined);
    const parsed = feedResponsePayloadSchema.safeParse({ type: row[0], version: Number(row[1]), data: JSON.parse(String(row[2])) });
    return parsed.success ? ok(parsed.data) : feedError("INVALID_INPUT", "The saved private response payload is invalid");
  } catch (error) {
    return responseDataFailure("Could not read the private feed response payload", error);
  }
};

export const listFeedResponses: FeedApi["listFeedResponses"] = async (responses, options = {}) => {
  const after = options.afterSequence ?? 0;
  const limit = options.limit ?? 100;
  if (!Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    return feedError("INVALID_INPUT", "Response pagination requires a nonnegative sequence and limit between 1 and 1000");
  }
  try {
    const result = await responses.query<unknown>(
      `${RESPONSE_HEADER_SELECT} WHERE r.sequence > ? ORDER BY r.sequence LIMIT ?`, [after, limit],
      { ...PRIVATE_RESPONSE_OPTIONS, signal: options.signal });
    if (!result.ok) return responseDataFailure("Could not list feed responses", result.error);
    return ok(result.data.rows.map(responseFromRow));
  } catch (error) {
    return responseDataFailure("Could not list feed responses", error);
  }
};

export const recordFeedHandling: FeedApi["recordFeedHandling"] = async (output, handling) => {
  if (!validIdentity(handling) || !handling.handlingId || !handling.responseId ||
    !["acknowledged", "succeeded", "failed"].includes(handling.phase)) {
    return feedError("INVALID_INPUT", "Handling requires full response and card identities and a known phase");
  }
  const previous = await jsonRows<FeedHandling>(output,
    "SELECT handling_json FROM feed_handling WHERE response_id = ? ORDER BY sequence", [handling.responseId]);
  if (!previous.ok) return previous;
  if (previous.data.some((item) => !sameFeedIdentity(item, handling))) {
    return feedError("INVALID_INPUT", "Handling cannot move a response to another card issuance");
  }
  const encoded = feedJson(handling);
  const duplicate = previous.data.find((item) => item.handlingId === handling.handlingId);
  if (duplicate) {
    return feedJson(duplicate) === encoded ? ok(duplicate) : feedError("INVALID_INPUT", "A handling ID cannot change content");
  }
  const knownOutcome = previous.data.find((item) => item.phase !== "acknowledged");
  if (knownOutcome && handling.phase !== "acknowledged") {
    return feedError("INVALID_INPUT", "An existing outcome requires an explicit follow-up response, not a replacement");
  }
  // The predicate runs inside the write statement, not before its lock is acquired.
  const inserted = await output.execute(
    `INSERT INTO feed_handling (handling_id, response_id, card_id, revision, issuance_id, phase, handling_json)
     SELECT ?, ?, ?, ?, ?, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM feed_handling WHERE response_id = ? AND (card_id <> ? OR revision <> ? OR issuance_id <> ?)
     ) AND (? = 'acknowledged' OR NOT EXISTS (
       SELECT 1 FROM feed_handling WHERE response_id = ? AND phase IN ('succeeded', 'failed')
     )) ON CONFLICT (handling_id) DO NOTHING`,
    [handling.handlingId, handling.responseId, handling.cardId, handling.revision, handling.issuanceId, handling.phase, encoded,
      handling.responseId, handling.cardId, handling.revision, handling.issuanceId, handling.phase, handling.responseId],
  );
  if (!inserted.ok) return inserted;
  const stored = await jsonRows<FeedHandling>(output,
    "SELECT handling_json FROM feed_handling WHERE handling_id = ?", [handling.handlingId]);
  if (!stored.ok) return stored;
  if (!stored.data[0]) return feedError("INVALID_INPUT", "Handling conflicts with an existing outcome or response issuance");
  return feedJson(stored.data[0]) === encoded
    ? ok(stored.data[0]) : feedError("INVALID_INPUT", "A handling ID cannot change content");
};

async function selectResponseHandling(
  output: FeedReadDatabase,
  identity: FeedResponseIdentity,
): Promise<Result<FeedResponseHandling | undefined>> {
  const records = await jsonRows<FeedHandling>(output,
    `SELECT handling_json FROM feed_handling WHERE response_id = ? AND card_id = ? AND revision = ? AND issuance_id = ?
     ORDER BY sequence`, [identity.responseId, identity.cardId, identity.revision, identity.issuanceId]);
  if (!records.ok) return records;
  if (records.data.length === 0) return ok(undefined);
  const handling: FeedResponseHandling = { acknowledgement: null, outcome: null };
  for (const item of records.data) {
    if (item.responseId !== identity.responseId || !sameFeedIdentity(item, identity)) {
      return feedError("INVALID_INPUT", "Stored handling does not match the response identity");
    }
    if (item.phase === "acknowledged") handling.acknowledgement = item;
    else if (item.phase === "succeeded" || item.phase === "failed") handling.outcome = item;
    else return feedError("INVALID_INPUT", "Stored handling has an unknown phase");
  }
  return ok(handling);
}

export const readFeedResponseHandling: FeedApi["readFeedResponseHandling"] = async (output, identity) => {
  if (!validIdentity(identity) || typeof identity.responseId !== "string" || !identity.responseId) {
    return feedError("INVALID_INPUT", "Handling reads require full response and card identities");
  }
  const handling = await selectResponseHandling(output, identity);
  if (!handling.ok) return handling;
  return handling.data ? ok(handling.data) : feedError("NOT_FOUND", "Matching response handling not found");
};

/** The saved answer for one exact card issuance, with its acknowledgement and outcome. */
async function answerStateOf(
  output: FeedReadDatabase,
  responses: FeedReadDatabase,
  identity: FeedCardIdentity,
): Promise<Result<{ response: FeedResponse | null } & FeedResponseHandling>> {
  const saved = await responses.query<unknown>(
    `${RESPONSE_HEADER_SELECT} WHERE r.card_id = ? AND r.revision = ? AND r.issuance_id = ?
       AND json_extract(r.response_json, '$.kind') IN ('answer', 'followup')
     ORDER BY r.sequence DESC LIMIT 1`,
    [identity.cardId, identity.revision, identity.issuanceId],
    PRIVATE_RESPONSE_OPTIONS,
  );
  if (!saved.ok) return responseDataFailure("Could not read the card's saved response", saved.error);
  const row = saved.data.rows[0];
  let response: FeedResponse | null;
  try { response = row ? responseFromRow(row) : null; }
  catch (error) { return responseDataFailure("Could not read the card's saved response", error); }
  const handling = response ? await selectResponseHandling(output, response) : ok(undefined);
  if (!handling.ok) return handling;
  return ok({
    response,
    acknowledgement: handling.data?.acknowledgement ?? null,
    outcome: handling.data?.outcome ?? null,
  });
}

export const getFeedCardState: FeedApi["getFeedCardState"] = async (output, responses, identity, options) => {
  const cards = await jsonRows<FeedCard>(output,
    "SELECT card_json FROM feed_cards WHERE card_id = ? AND revision = ? AND issuance_id = ?",
    [identity.cardId, identity.revision, identity.issuanceId]);
  if (!cards.ok) return cards;
  const card = cards.data[0];
  if (!card) return feedError("NOT_FOUND", "Card issuance not found");
  const own = await answerStateOf(output, responses, identity);
  if (!own.ok) return own;
  // Home never carries an answer onto a typed (sitrep) card either: its board record is the request, not the replies.
  const typed = card.payload?.sitrep !== undefined || card.payload?.sitrepThread !== undefined;
  if (own.data.response !== null || options?.carryReplyOnlyAnswer !== true || typed) return ok({ card, ...own.data });

  // No answer on this revision: walk back through earlier revisions while each step only appended replies (Home's rule).
  const earlier = await jsonRows<FeedCard>(output,
    "SELECT card_json FROM feed_cards WHERE card_id = ? AND revision < ? ORDER BY revision DESC, sequence DESC",
    [identity.cardId, identity.revision]);
  if (!earlier.ok) return earlier;
  let later = card;
  for (const previous of earlier.data) {
    if (previous.revision === later.revision) continue; // another issuance of a revision already stepped past
    if (!isReplyOnlyRevision(previous, later)) break;
    const answered = await answerStateOf(output, responses, previous);
    if (!answered.ok) return answered;
    if (answered.data.response !== null) return ok({ card, ...answered.data, answeredAtRevision: previous.revision });
    later = previous;
  }
  return ok({ card, ...own.data });
};

export const resolveFeedCard: FeedApi["resolveFeedCard"] = async (output, reference) => {
  if (!reference) return feedError("INVALID_INPUT", "A card reference is required");
  const rows = await output.query<unknown>(
    `SELECT card_id, revision, issuance_id FROM feed_cards
     WHERE card_id = ? ORDER BY sequence DESC LIMIT 1`, [reference]);
  if (!rows.ok) return rows;
  let row = rows.data.rows[0];
  if (!row) {
    // The unique index starts with card_id (SQLite BINARY). For simple IDs
    // the next ASCII character gives an exclusive upper bound on the prefix.
    // Group only matching IDs, stopping as soon as the alias is ambiguous.
    const indexed = /^[A-Za-z0-9_-]+$/.test(reference);
    const filter = indexed ? "card_id >= ? AND card_id < ?" : "substr(card_id, 1, length(?)) = ?";
    const upper = indexed
      ? reference.slice(0, -1) + String.fromCharCode(reference.charCodeAt(reference.length - 1) + 1)
      : reference;
    const matches = await output.query<unknown>(
      `SELECT card_id, revision, issuance_id FROM feed_cards
       WHERE sequence IN (SELECT MAX(sequence) FROM feed_cards
                          WHERE ${filter} GROUP BY card_id LIMIT 2)`, [reference, upper]);
    if (!matches.ok) return matches;
    if (matches.data.rows.length !== 1) return feedError("NOT_FOUND", "Card reference is absent or ambiguous; use its full ID");
    row = matches.data.rows[0];
  }
  return ok({ cardId: String(row[0]), revision: Number(row[1]), issuanceId: String(row[2]) });
};
