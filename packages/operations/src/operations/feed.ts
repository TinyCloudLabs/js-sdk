import { randomUUID } from "node:crypto";
import type { TinyCloudNode } from "@tinycloud/node-sdk";
import {
  FEED_EDIT_TEXT_MAX,
  feedCardSchema,
  feedPayloadEditSchema,
  feedResourceNames,
  listFeedResponses,
  recordFeedHandling,
  type FeedCard,
  type FeedDatabase,
  type FeedHandling,
  type FeedReadDatabase,
  type FeedResponse,
} from "@tinycloud/sdk-services/feed";
import type { QueryOptions, SqlValue } from "@tinycloud/sdk-services/sql";
import { z } from "zod";

import type {
  CapabilityRequirement,
  OperationContext,
  OperationDefinition,
  OperationExecutionOutcome,
  OperationExposure,
  RuntimeOperationContext,
  TinyCloudPosture,
} from "../contract.js";
import {
  OperationInvocationError,
  nodeRetryOperationError,
  operationError,
  routingOperationError,
  storageFullOperationError,
} from "../errors.js";
import { authorizationFailure } from "../kv-failure.js";
import { operationSpaceResolver } from "../secrets.js";
import { JsonSchema, ObjectSchema, type Json } from "../tc-apps/records.js";

const FeedPayloadInputSchema = z.record(z.unknown());
const FEED_PREFIX = "xyz.tinycloud.tinychat/feed";
const AGENT_TOKEN_RE = /^[A-Za-z0-9_-]{1,128}$/;
/** card.md, the writing rules each Feed gives its agents, sets this limit for one reply. */
const REPLY_TEXT_MAX = 2500;
/** The largest stored card or handling record, counted as UTF-8 JSON. It leaves room for a full brief and its replies. */
const RECORD_MAX_BYTES = 256 * 1024;
/** Each lost round means another writer's card was stored, so this many writers can finish at the same time. */
const CARD_WRITE_ATTEMPTS = 10;
const RESPONSES_PAGE_SIZE = 50;

/**
 * A space name as the node accepts it, or a full space URI that ends in one: `tinycloud:<owner>:<name>` with no path,
 * query or fragment.
 */
const SpaceSchema = z.string().refine(
  (space) => /^(?:tinycloud:[^\s\p{Cc}/\\?#*]+:)?[a-z0-9][a-z0-9._-]{0,127}$/u.test(space),
  "Invalid TinyCloud space.",
).describe("Defaults to applications.");

const AgentTokenSchema = z.string().regex(
  AGENT_TOKEN_RE,
  "Feed agent token must be 1 to 128 alphanumeric, underscore, or hyphen characters.",
).describe("The --agent name from `tinycloud feed connect`.");

const CreatedAtSchema = z.string().max(64).datetime({ offset: true });

const FeedChoiceEditSchema = z.object({
  prefill: z.string().max(FEED_EDIT_TEXT_MAX).optional(),
  maxLength: z.number().int().positive().max(FEED_EDIT_TEXT_MAX).optional(),
  placeholder: z.string().max(200).optional(),
}).strict();

const FeedChoiceSchema = z.object({
  id: z.string().min(1).max(128),
  label: z.string().min(1).max(200),
  edit: FeedChoiceEditSchema.optional(),
}).strict();

const FeedPublishInputSchema = z.object({
  agent: AgentTokenSchema,
  space: SpaceSchema.optional(),
  cardId: z.string().min(1).max(256),
  revision: z.number().int().positive().optional().describe("1 for a new card; to revise, one above the newest."),
  issuanceId: z.string().min(1).max(256).describe("New value for each revision."),
  kind: z.string().min(1).max(64).describe("decision, update, or page."),
  needsResponse: z.boolean(),
  title: z.string().min(1).max(300),
  body: z.string().max(16_384),
  urgency: z.number().int().min(0).max(3).optional().describe("0 (low) to 3 (urgent)."),
  choices: z.array(FeedChoiceSchema).max(12).optional(),
  createdAt: CreatedAtSchema.optional(),
  payload: FeedPayloadInputSchema.optional().describe("Earlier replies stay unless payload.replies is set."),
}).strict();

const FeedResponsesInputSchema = z.object({
  agent: AgentTokenSchema,
  space: SpaceSchema.optional(),
  afterSequence: z.number().int().nonnegative().optional().describe("Exclusive; pass the previous lastSequence."),
  limit: z.number().int().min(1).max(100).optional(),
  cardId: z.string().min(1).max(256).optional().describe("Filters after limit: keep paging while hasMore, even at count 0."),
}).strict();

const FeedHandlingInputSchema = z.object({
  agent: AgentTokenSchema,
  space: SpaceSchema.optional(),
  cardId: z.string().min(1).max(256),
  revision: z.number().int().positive(),
  issuanceId: z.string().min(1).max(256),
  responseId: z.string().min(1).max(256),
  handlingId: z.string().min(1).max(256).describe("Your own unique ID; reuse it to retry."),
  phase: z.enum(["acknowledged", "succeeded", "failed"]),
  createdAt: CreatedAtSchema.optional(),
  detail: FeedPayloadInputSchema.optional(),
}).strict();

const FeedReplyInputSchema = z.object({
  agent: AgentTokenSchema,
  space: SpaceSchema.optional(),
  cardId: z.string().min(1).max(256),
  text: z.string().min(1).max(REPLY_TEXT_MAX),
  replyTo: z.string().min(1).max(256).optional().describe("Owner responseId answered."),
  issuanceId: z.string().min(1).max(256).optional().describe("Reuse the same value to retry safely."),
  createdAt: CreatedAtSchema.optional(),
}).strict();

type FeedPublishInput = z.infer<typeof FeedPublishInputSchema>;
type FeedResponsesInput = z.infer<typeof FeedResponsesInputSchema>;
type FeedHandlingInput = z.infer<typeof FeedHandlingInputSchema>;
type FeedReplyInput = z.infer<typeof FeedReplyInputSchema>;

// Cards already in the Feed follow the SDK's card shape, which is wider than this tool's input.
const FeedCardOutputSchema = z.object({
  cardId: z.string().min(1),
  revision: z.number().int().positive(),
  issuanceId: z.string().min(1),
  kind: z.string().min(1),
  needsResponse: z.boolean(),
  title: z.string(),
  body: z.string(),
  urgency: z.number(),
  createdAt: z.string().min(1),
  choices: z.array(z.object({ id: z.string().min(1), label: z.string(), edit: JsonSchema.optional() }).strict()).optional(),
  payload: ObjectSchema.optional(),
}).strict();

const FeedPublishOutputSchema = z.object({
  space: z.string().min(1),
  database: z.string().min(1),
  card: FeedCardOutputSchema,
}).strict();

const FeedResponseOutputSchema = z.object({
  sequence: z.number().int().positive(),
  responseId: z.string().min(1),
  cardId: z.string().min(1),
  revision: z.number().int().positive(),
  issuanceId: z.string().min(1),
  kind: z.enum(["answer", "followup", "message"]),
  choiceId: z.string().optional(),
  text: z.string().optional(),
  supersedesResponseId: z.string().optional(),
  createdAt: z.string().min(1),
  payloadType: z.string().optional(),
  payloadVersion: z.number().int().positive().optional(),
}).strict();

const FeedResponsesOutputSchema = z.object({
  space: z.string().min(1),
  database: z.string().min(1),
  responses: z.array(FeedResponseOutputSchema),
  count: z.number().int().nonnegative(),
  lastSequence: z.number().int().nonnegative(),
  hasMore: z.boolean(),
}).strict();

const FeedHandlingOutputSchema = z.object({
  space: z.string().min(1),
  database: z.string().min(1),
  handling: z.object({
    cardId: z.string().min(1),
    revision: z.number().int().positive(),
    issuanceId: z.string().min(1),
    responseId: z.string().min(1),
    handlingId: z.string().min(1),
    phase: z.enum(["acknowledged", "succeeded", "failed"]),
    createdAt: z.string().min(1),
    detail: ObjectSchema.optional(),
  }).strict(),
}).strict();

const FeedReplyOutputSchema = z.object({
  space: z.string().min(1),
  database: z.string().min(1),
  card: FeedCardOutputSchema,
  replyCount: z.number().int().positive(),
}).strict();

type FeedPublishOutput = z.infer<typeof FeedPublishOutputSchema>;
type FeedResponsesOutput = z.infer<typeof FeedResponsesOutputSchema>;
type FeedHandlingOutput = z.infer<typeof FeedHandlingOutputSchema>;
type FeedReplyOutput = z.infer<typeof FeedReplyOutputSchema>;

const AUTHENTICATED_POSTURES: readonly TinyCloudPosture[] = [
  "owner-openkey",
  "delegate-session",
  "local-owner-key",
];

const FEED_EXPOSURE: OperationExposure = {
  cli: {
    status: "excluded",
    reason: "Existing feed Commander commands remain the CLI surface.",
  },
  mcp: { status: "required" },
  skill: { status: "required" },
  docs: { status: "required" },
};

function runtimeContext(context: OperationContext): RuntimeOperationContext {
  if (context.runtime === undefined) {
    throw new OperationInvocationError(operationError(
      "AUTH_REQUIRED",
      "An authenticated TinyCloud runtime is required for Feed operations.",
    ));
  }
  return context as RuntimeOperationContext;
}

function runtimeNode(context: RuntimeOperationContext): TinyCloudNode {
  return context.runtime.node as TinyCloudNode;
}

function resolveFeedSpace(context: RuntimeOperationContext, requested?: string): string {
  const resolved = operationSpaceResolver(
    context.runtime.node,
    context.summary.space,
  )(requested ?? "applications");
  const name = resolved.split(":").at(-1)?.toLowerCase();
  if (name === "secrets" || name === "account") {
    throw new OperationInvocationError(operationError(
      "INPUT_INVALID",
      "Feed operations cannot access protected TinyCloud account or secrets spaces.",
    ));
  }
  return resolved;
}

function resolveFeedResources(agent: string): { readonly outputResource: string; readonly responseResource: string } {
  const res = feedResourceNames(FEED_PREFIX, agent);
  if (!res.ok) {
    throw new OperationInvocationError(operationError("INPUT_INVALID", res.error.message));
  }
  return res.data;
}

async function planFeedOutputWrite(
  context: RuntimeOperationContext,
  input: { readonly agent: string; readonly space?: string },
): Promise<readonly CapabilityRequirement[]> {
  const space = resolveFeedSpace(context, input.space);
  const { outputResource } = resolveFeedResources(input.agent);
  return [{
    service: "tinycloud.sql",
    space,
    path: outputResource,
    actions: ["tinycloud.sql/read", "tinycloud.sql/write"],
  }];
}

async function planFeedResponsesRead(
  context: RuntimeOperationContext,
  input: { readonly agent: string; readonly space?: string },
): Promise<readonly CapabilityRequirement[]> {
  const space = resolveFeedSpace(context, input.space);
  const { responseResource } = resolveFeedResources(input.agent);
  return [{
    service: "tinycloud.sql",
    space,
    path: responseResource,
    actions: ["tinycloud.sql/read"],
  }];
}

function feedServiceFailure(error: unknown, action: string): OperationExecutionOutcome<never> {
  if (error instanceof OperationInvocationError) {
    return { status: "error", error: error.operationError };
  }
  const auth = authorizationFailure(error, action);
  if (auth !== undefined) return auth;
  const known = storageFullOperationError(error) ?? nodeRetryOperationError(error) ?? routingOperationError(error);
  if (known !== undefined) return { status: "error", error: known };
  const { code, message, service } = (error ?? {}) as { code?: unknown; message?: unknown; service?: unknown };
  const text = typeof message === "string" ? message : "";
  // Only the Feed store's own messages are fixed text; a node message may quote the request.
  if (code === "INVALID_INPUT" && service === "feed") {
    return { status: "error", error: operationError("INPUT_INVALID", text) };
  }
  if (code === "SQL_REQUEST_TOO_LARGE") {
    return { status: "error", error: operationError("INPUT_INVALID", "The Feed record is too large to store.") };
  }
  if (code === "SQL_RESPONSE_TOO_LARGE") {
    return {
      status: "error",
      error: operationError("SQL_RESULT_LIMIT_EXCEEDED", "The Feed result is too large; use a smaller limit."),
    };
  }
  if (/space not found/i.test(text)) {
    return {
      status: "error",
      error: operationError("NODE_ERROR", "The TinyCloud space for this Feed is not set up.", {
        details: { reason: "space_not_hosted" },
      }),
    };
  }
  if (code === "SQL_DATABASE_NOT_FOUND" || /no such table/i.test(text)) {
    return {
      status: "error",
      error: operationError("NODE_ERROR", "This agent has no Feed database yet. Check the agent token, or connect the agent to the Feed first.", {
        details: { reason: "sql_database_missing" },
      }),
    };
  }
  return {
    status: "error",
    error: operationError("NODE_ERROR", `The TinyCloud node could not ${action}.`, { retryable: true }),
  };
}

function invalidInput(message: string, reason?: string): OperationInvocationError {
  return new OperationInvocationError(operationError("INPUT_INVALID", message,
    reason === undefined ? {} : { details: { reason } }));
}

/** Key order never matters, so equal content compares equal and is stored the way the Feed SDK stores it. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!isPlainObject(item)) return item;
    const sorted: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(item).sort()) sorted[key] = item[key];
    return sorted;
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function encodeRecord(value: unknown, name: string): string {
  const encoded = canonicalJson(value);
  if (Buffer.byteLength(encoded, "utf8") > RECORD_MAX_BYTES) {
    throw invalidInput(`${name} is larger than ${RECORD_MAX_BYTES} bytes.`);
  }
  return encoded;
}

interface StoredCard {
  readonly sequence: number;
  readonly card: FeedCard;
}

/** Which stored entry of a card to read. The last publication wins, as it does in the Feed. */
const NEWEST = "card_id = ? ORDER BY sequence DESC";
const NEWEST_BEFORE = "card_id = ? AND sequence < ? ORDER BY sequence DESC";
const FIRST_OF_ISSUANCE = "card_id = ? AND issuance_id = ? ORDER BY sequence";
const EXACT = "card_id = ? AND issuance_id = ? AND revision = ?";
type CardEntry = typeof NEWEST | typeof NEWEST_BEFORE | typeof FIRST_OF_ISSUANCE | typeof EXACT;

async function readStoredCard(
  db: FeedDatabase,
  entry: CardEntry,
  cardId: string,
  ...params: ReadonlyArray<string | number>
): Promise<StoredCard | undefined> {
  const result = await db.query<unknown>(
    `SELECT sequence, card_json FROM feed_cards WHERE ${entry} LIMIT 1`,
    [cardId, ...params],
  );
  if (!result.ok) throw result.error;
  const row = result.data.rows[0];
  if (row === undefined) return undefined;
  try {
    const card = JSON.parse(String(row[1])) as FeedCard;
    // Checked before anything is written, so a card this tool cannot return is never revised.
    if (FeedCardOutputSchema.parse(projectCard(card)).cardId === cardId) return { sequence: Number(row[0]), card };
  } catch {
    // Reported below without the stored text.
  }
  throw new OperationInvocationError(operationError("NODE_ERROR", "The stored Feed card is not readable."));
}

/**
 * Store `card` only while `after` is still the newest entry for its card ID. The condition is part of the insert, so two
 * writers that read the same card cannot both build on it. `newIssuance` also requires that no revision of the card has
 * this issuance ID yet. The caller reads the card back to learn whether it was stored.
 */
async function insertCardAfter(db: FeedDatabase, card: FeedCard, after: number, newIssuance = false): Promise<void> {
  const inserted = await db.execute(
    `INSERT INTO feed_cards (card_id, revision, issuance_id, card_json)
     SELECT ?, ?, ?, ?
     WHERE (SELECT COALESCE(MAX(sequence), 0) FROM feed_cards WHERE card_id = ?) = ?${
       newIssuance ? " AND NOT EXISTS (SELECT 1 FROM feed_cards WHERE card_id = ? AND issuance_id = ?)" : ""}
     ON CONFLICT (card_id, revision, issuance_id) DO NOTHING`,
    [
      card.cardId, card.revision, card.issuanceId, encodeRecord(card, "The Feed card"), card.cardId, after,
      ...(newIssuance ? [card.cardId, card.issuanceId] : []),
    ],
  );
  if (!inserted.ok) throw inserted.error;
}

function cardBusy(): OperationExecutionOutcome<never> {
  return {
    status: "error",
    error: operationError("NODE_ERROR", "Other writers kept changing this Feed card, so nothing was written. Try again.", { retryable: true }),
  };
}

function cardReplies(card: FeedCard | undefined): readonly unknown[] {
  return isPlainObject(card?.payload) && Array.isArray(card.payload.replies) ? card.payload.replies : [];
}

function projectCard(card: FeedCard): FeedPublishOutput["card"] {
  const choices = Array.isArray(card.choices) ? card.choices : undefined;
  return {
    cardId: card.cardId,
    revision: card.revision,
    issuanceId: card.issuanceId,
    kind: card.kind,
    needsResponse: card.needsResponse,
    title: card.title,
    body: card.body,
    urgency: card.urgency,
    createdAt: card.createdAt,
    ...(choices === undefined ? {} : {
      choices: choices.map((choice) => ({
        id: choice.id,
        label: choice.label,
        ...(choice.edit === undefined ? {} : { edit: choice.edit as Json }),
      })),
    }),
    ...(card.payload === undefined ? {} : { payload: card.payload as FeedPublishOutput["card"]["payload"] }),
  };
}

function projectResponse(response: FeedResponse): FeedResponsesOutput["responses"][number] {
  return {
    sequence: response.sequence,
    responseId: response.responseId,
    cardId: response.cardId,
    revision: response.revision,
    issuanceId: response.issuanceId,
    kind: response.kind,
    ...(response.choiceId === undefined ? {} : { choiceId: response.choiceId }),
    ...(response.text === undefined ? {} : { text: response.text }),
    ...(response.supersedesResponseId === undefined ? {} : { supersedesResponseId: response.supersedesResponseId }),
    createdAt: response.createdAt,
    ...(response.payloadType === undefined ? {} : { payloadType: response.payloadType }),
    ...(response.payloadVersion === undefined ? {} : { payloadVersion: response.payloadVersion }),
  };
}

function buildCard(input: FeedPublishInput, createdAt: string, previous: FeedCard | undefined): FeedCard {
  // The Feed shows only the newest revision, so a revision that says nothing about replies keeps the ones already there.
  const replies = input.payload !== undefined && "replies" in input.payload ? [] : cardReplies(previous);
  const payload = replies.length === 0 ? input.payload : { ...input.payload, replies };
  return {
    cardId: input.cardId,
    revision: input.revision ?? 1,
    issuanceId: input.issuanceId,
    kind: input.kind,
    needsResponse: input.needsResponse,
    title: input.title,
    body: input.body,
    urgency: input.urgency ?? 1,
    createdAt,
    ...(input.choices === undefined ? {} : { choices: input.choices }),
    ...(payload === undefined ? {} : { payload }),
  };
}

/** The same edit rules the Feed SDK applies when it publishes a card. */
function assertPublishableCard(card: FeedCard): void {
  if (!feedCardSchema.safeParse(card).success) {
    throw invalidInput("An editable choice needs a prefill that fits within its maxLength.");
  }
  if (card.payload?.edit === undefined) return;
  const edit = feedPayloadEditSchema.safeParse(card.payload.edit);
  if (!edit.success || !card.choices?.some((choice) => choice.id === edit.data.choiceId)) {
    throw invalidInput("payload.edit must name one of the card's choices and carry a valid prefill, maxLength and placeholder.");
  }
}

async function executeFeedPublish(
  context: OperationContext,
  input: FeedPublishInput,
): Promise<OperationExecutionOutcome<FeedPublishOutput>> {
  try {
    const runtime = runtimeContext(context);
    const space = resolveFeedSpace(runtime, input.space);
    const { outputResource } = resolveFeedResources(input.agent);
    const db = runtimeNode(runtime).sqlForSpace(space).db(outputResource);
    const createdAt = input.createdAt ?? new Date().toISOString();
    const revision = input.revision ?? 1;
    assertPublishableCard(buildCard(input, createdAt, undefined));
    for (let attempt = 0; ; attempt += 1) {
      // The newest entry is read first, so a card stored after that read is found here or stops the insert below.
      const latest = await readStoredCard(db, NEWEST, input.cardId);
      const stored = (await readStoredCard(db, EXACT, input.cardId, input.issuanceId, revision))?.card;
      if (stored !== undefined) {
        if (canonicalJson(buildCard(input, input.createdAt ?? stored.createdAt, stored)) !== canonicalJson(stored)) {
          throw invalidInput("A published card identity cannot be changed; publish the next revision with a new issuanceId.");
        }
        return { status: "ok", output: { space, database: outputResource, card: projectCard(stored) } };
      }
      if (attempt === CARD_WRITE_ATTEMPTS) return cardBusy();
      if (latest !== undefined && latest.card.revision >= revision) {
        throw invalidInput(`This card is already at revision ${latest.card.revision}; publish a higher revision.`);
      }
      await insertCardAfter(db, buildCard(input, createdAt, latest?.card), latest?.sequence ?? 0);
    }
  } catch (error) {
    return feedServiceFailure(error, "publish the Feed card");
  }
}

/**
 * The Feed store reports a failed read without the node's answer. This keeps that answer, so the failure is mapped like
 * those of the other Feed operations. Only `feedServiceFailure` reads it, and it never repeats the node's text.
 */
function keepReadError(db: FeedReadDatabase): { readonly db: FeedReadDatabase; readonly readError: () => unknown } {
  let readError: unknown;
  return {
    readError: () => readError,
    db: {
      query: async <T>(sql: string, params?: SqlValue[], options?: QueryOptions) => {
        try {
          const result = await db.query<T>(sql, params, options?.signal === undefined ? undefined : { signal: options.signal });
          if (!result.ok) readError = result.error;
          return result;
        } catch (error) {
          readError = error;
          throw error;
        }
      },
    },
  };
}

async function executeFeedResponses(
  context: OperationContext,
  input: FeedResponsesInput,
): Promise<OperationExecutionOutcome<FeedResponsesOutput>> {
  try {
    const runtime = runtimeContext(context);
    const space = resolveFeedSpace(runtime, input.space);
    const { responseResource } = resolveFeedResources(input.agent);
    const { db, readError } = keepReadError(runtimeNode(runtime).sqlForSpace(space).db(responseResource));
    const afterSequence = input.afterSequence ?? 0;
    const limit = input.limit ?? RESPONSES_PAGE_SIZE;
    const listed = await listFeedResponses(db, {
      afterSequence,
      limit,
    });
    if (!listed.ok) return feedServiceFailure(readError() ?? listed.error, "list Feed responses");
    const lastSequence = listed.data.reduce(
      (max, item) => (item.sequence > max ? item.sequence : max),
      afterSequence,
    );
    const filtered = input.cardId === undefined
      ? listed.data
      : listed.data.filter((item) => item.cardId === input.cardId);
    const responses = filtered.map(projectResponse);
    return {
      status: "ok",
      output: {
        space,
        database: responseResource,
        responses,
        count: responses.length,
        lastSequence,
        // Counted before the card filter: a page with no match for one card can still have more after it.
        hasMore: listed.data.length === limit,
      },
    };
  } catch (error) {
    return feedServiceFailure(error, "list Feed responses");
  }
}

/** When a handling record was first saved, so repeating a call that gave no `createdAt` matches it. */
async function storedHandlingTime(db: FeedDatabase, handlingId: string): Promise<string | undefined> {
  const result = await db.query<unknown>("SELECT handling_json FROM feed_handling WHERE handling_id = ?", [handlingId]);
  if (!result.ok) throw result.error;
  const row = result.data.rows[0];
  if (row === undefined) return undefined;
  try {
    const { createdAt } = JSON.parse(String(row[0])) as { createdAt?: unknown };
    return typeof createdAt === "string" ? createdAt : undefined;
  } catch {
    return undefined;
  }
}

async function executeFeedHandling(
  context: OperationContext,
  input: FeedHandlingInput,
): Promise<OperationExecutionOutcome<FeedHandlingOutput>> {
  try {
    const runtime = runtimeContext(context);
    const space = resolveFeedSpace(runtime, input.space);
    const { outputResource } = resolveFeedResources(input.agent);
    const db = runtimeNode(runtime).sqlForSpace(space).db(outputResource);
    const handling: FeedHandling = {
      cardId: input.cardId,
      revision: input.revision,
      issuanceId: input.issuanceId,
      responseId: input.responseId,
      handlingId: input.handlingId,
      phase: input.phase,
      createdAt: input.createdAt ?? await storedHandlingTime(db, input.handlingId) ?? new Date().toISOString(),
      ...(input.detail === undefined ? {} : { detail: input.detail }),
    };
    encodeRecord(handling, "The Feed handling record");
    let recorded = await recordFeedHandling(db, handling);
    if (!recorded.ok && recorded.error.code === "INVALID_INPUT" && input.createdAt === undefined) {
      // The same record may have been saved since its time was read above.
      const createdAt = await storedHandlingTime(db, input.handlingId);
      if (createdAt !== undefined && createdAt !== handling.createdAt) {
        recorded = await recordFeedHandling(db, { ...handling, createdAt });
      }
    }
    if (!recorded.ok) return feedServiceFailure(recorded.error, "record Feed handling");
    return {
      status: "ok",
      output: {
        space,
        database: outputResource,
        handling: {
          cardId: recorded.data.cardId,
          revision: recorded.data.revision,
          issuanceId: recorded.data.issuanceId,
          responseId: recorded.data.responseId,
          handlingId: recorded.data.handlingId,
          phase: recorded.data.phase,
          createdAt: recorded.data.createdAt,
          ...(recorded.data.detail === undefined
            ? {}
            : { detail: recorded.data.detail as FeedHandlingOutput["handling"]["detail"] }),
        },
      },
    };
  } catch (error) {
    return feedServiceFailure(error, "record Feed handling");
  }
}

/** The revision that adds this reply to `previous`. */
function buildReply(input: FeedReplyInput, issuanceId: string, at: string, previous: FeedCard): FeedCard {
  return {
    ...previous,
    revision: previous.revision + 1,
    issuanceId,
    createdAt: at,
    payload: {
      ...(isPlainObject(previous.payload) ? previous.payload : {}),
      replies: [
        ...cardReplies(previous),
        { text: input.text, at, ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }) },
      ],
    },
  };
}

/** Whether `stored` is the revision this reply made: exactly the entry before it plus the reply. */
async function isStoredReply(db: FeedDatabase, input: FeedReplyInput, stored: StoredCard): Promise<boolean> {
  const previous = await readStoredCard(db, NEWEST_BEFORE, input.cardId, stored.sequence);
  if (previous === undefined) return false;
  const { issuanceId, createdAt } = stored.card;
  return canonicalJson(buildReply(input, issuanceId, input.createdAt ?? createdAt, previous.card)) === canonicalJson(stored.card);
}

async function executeFeedReply(
  context: OperationContext,
  input: FeedReplyInput,
): Promise<OperationExecutionOutcome<FeedReplyOutput>> {
  const issuanceId = input.issuanceId ?? `reply-${randomUUID()}`;
  let writing = false;
  try {
    const runtime = runtimeContext(context);
    const space = resolveFeedSpace(runtime, input.space);
    const { outputResource } = resolveFeedResources(input.agent);
    const db = runtimeNode(runtime).sqlForSpace(space).db(outputResource);
    const at = input.createdAt ?? new Date().toISOString();
    for (let attempt = 0; ; attempt += 1) {
      // A reply is only stored under an unused issuanceId, so its revision is the first one that has it.
      const stored = await readStoredCard(db, FIRST_OF_ISSUANCE, input.cardId, issuanceId);
      if (stored !== undefined) {
        if (!await isStoredReply(db, input, stored)) {
          throw invalidInput("This issuanceId already belongs to other content on this card; use a new one.");
        }
        return {
          status: "ok",
          output: {
            space,
            database: outputResource,
            card: projectCard(stored.card),
            replyCount: cardReplies(stored.card).length,
          },
        };
      }
      writing = false;
      if (attempt === CARD_WRITE_ATTEMPTS) return cardBusy();
      const latest = await readStoredCard(db, NEWEST, input.cardId);
      if (latest === undefined) {
        throw invalidInput(`No published Feed card found with cardId "${input.cardId}".`, "feed_card_not_found");
      }
      const next = buildReply(input, issuanceId, at, latest.card);
      encodeRecord(next, "The Feed card");
      writing = true;
      await insertCardAfter(db, next, latest.sequence, true);
    }
  } catch (error) {
    const failure = feedServiceFailure(error, "publish the Feed card reply");
    return writing ? replyOutcomeUnknown(failure, issuanceId) : failure;
  }
}

/** These answers mean the node stored nothing. */
const REFUSED_WRITE_CODES: ReadonlySet<string> = new Set([
  "INPUT_INVALID", "AUTH_REQUIRED", "PERMISSION_DENIED", "STORAGE_QUOTA_EXCEEDED",
]);

/** A reply is only safe to repeat under the same issuance ID, so a failure that may have stored it names that ID. */
function replyOutcomeUnknown(
  failure: OperationExecutionOutcome<never>,
  issuanceId: string,
): OperationExecutionOutcome<never> {
  if (failure.status !== "error" || REFUSED_WRITE_CODES.has(failure.error.code) || failure.error.details?.reason !== undefined) {
    return failure;
  }
  return {
    status: "error",
    error: operationError(
      failure.error.code,
      `The reply may have been saved. To finish without adding it twice, repeat the call with issuanceId "${issuanceId}".`,
    ),
  };
}

type FeedDefinition =
  | OperationDefinition<FeedPublishInput, FeedPublishOutput>
  | OperationDefinition<FeedResponsesInput, FeedResponsesOutput>
  | OperationDefinition<FeedHandlingInput, FeedHandlingOutput>
  | OperationDefinition<FeedReplyInput, FeedReplyOutput>;

export const feedOperationDefinitions: readonly FeedDefinition[] = [
  {
    id: "tinycloud.feed.publish",
    version: 1,
    title: "Publish a TinyCloud One Feed card",
    description: "Publish or revise a TinyCloud One Feed decision, update, or page card in this agent's Feed output database.",
    input: FeedPublishInputSchema,
    output: FeedPublishOutputSchema,
    effects: ["write"],
    runtime: "authenticated",
    postures: AUTHENTICATED_POSTURES,
    exposure: FEED_EXPOSURE,
    sensitivity: { input: ["/cardId", "/title", "/body", "/choices", "/payload"], output: ["/card"] },
    authority: planFeedOutputWrite,
    execute: executeFeedPublish,
  },
  {
    id: "tinycloud.feed.responses",
    version: 1,
    title: "List TinyCloud One Feed responses",
    description: "Read owner answers, comments, and follow-ups from this agent's Feed responses database with sequence pagination.",
    input: FeedResponsesInputSchema,
    output: FeedResponsesOutputSchema,
    effects: ["read"],
    runtime: "authenticated",
    postures: AUTHENTICATED_POSTURES,
    exposure: FEED_EXPOSURE,
    sensitivity: { input: ["/cardId"], output: ["/responses"] },
    authority: planFeedResponsesRead,
    execute: executeFeedResponses,
  },
  {
    id: "tinycloud.feed.handling",
    version: 1,
    title: "Record TinyCloud One Feed response handling",
    description: "Record acknowledged, succeeded, or failed handling for an owner's Feed response in this agent's Feed output database. The card identity must be the one in the response, because the first record for a responseId is kept.",
    input: FeedHandlingInputSchema,
    output: FeedHandlingOutputSchema,
    effects: ["write"],
    runtime: "authenticated",
    postures: AUTHENTICATED_POSTURES,
    exposure: FEED_EXPOSURE,
    sensitivity: { input: ["/cardId", "/detail"], output: ["/handling"] },
    authority: planFeedOutputWrite,
    execute: executeFeedHandling,
  },
  {
    id: "tinycloud.feed.reply",
    version: 1,
    title: "Reply in-thread on a TinyCloud One Feed card",
    description: "Append a visible in-thread reply to a published Feed card while preserving all prior replies and bumping its revision.",
    input: FeedReplyInputSchema,
    output: FeedReplyOutputSchema,
    effects: ["write"],
    runtime: "authenticated",
    postures: AUTHENTICATED_POSTURES,
    exposure: FEED_EXPOSURE,
    sensitivity: { input: ["/cardId", "/text"], output: ["/card"] },
    authority: planFeedOutputWrite,
    execute: executeFeedReply,
  },
];
