import { randomUUID } from "node:crypto";
import type { TinyCloudNode } from "@tinycloud/node-sdk";
import {
  feedResourceNames,
  listFeedCards,
  listFeedResponses,
  publishFeedCard,
  recordFeedHandling,
  type FeedCard,
  type FeedChoice,
  type FeedHandling,
  type FeedResponse,
} from "@tinycloud/sdk-services/feed";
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
import { OperationInvocationError, operationError } from "../errors.js";
import { authorizationFailure } from "../kv-failure.js";
import { operationSpaceResolver } from "../secrets.js";
import { ObjectSchema } from "../tc-apps/records.js";

const FeedPayloadInputSchema = z.record(z.unknown());
const FEED_PREFIX = "xyz.tinycloud.tinychat/feed";
const AGENT_TOKEN_RE = /^[A-Za-z0-9_-]{1,128}$/;

const SpaceSchema = z.string().min(1).refine(
  (space) =>
    (/^[A-Za-z0-9_-]+$/.test(space) || space.startsWith("tinycloud:")) &&
    !space.includes("*"),
  "Invalid TinyCloud space.",
);

const AgentTokenSchema = z.string().regex(
  AGENT_TOKEN_RE,
  "Feed agent token must be 1 to 128 alphanumeric, underscore, or hyphen characters.",
);

const FeedChoiceEditSchema = z.object({
  prefill: z.string().max(4000).optional(),
  maxLength: z.number().int().positive().max(4000).optional(),
  placeholder: z.string().max(200).optional(),
}).strict();

const FeedChoiceSchema = z.object({
  id: z.string().min(1).max(128),
  label: z.string().min(1).max(200),
  edit: FeedChoiceEditSchema.optional(),
}).strict();

const FeedPublishInputSchema = z.object({
  agent: AgentTokenSchema.describe("Feed agent token."),
  space: SpaceSchema.optional(),
  cardId: z.string().min(1).max(256),
  revision: z.number().int().positive().optional(),
  issuanceId: z.string().min(1).max(256),
  kind: z.string().min(1).max(64).describe("decision, update, or page."),
  needsResponse: z.boolean(),
  title: z.string().min(1).max(300),
  body: z.string().max(16_384),
  urgency: z.number().int().min(0).max(3).optional().describe("0 (low) to 3 (urgent)."),
  choices: z.array(FeedChoiceSchema).max(12).optional(),
  createdAt: z.string().min(1).max(64).optional(),
  payload: FeedPayloadInputSchema.optional(),
}).strict();

const FeedResponsesInputSchema = z.object({
  agent: AgentTokenSchema.describe("Feed agent token."),
  space: SpaceSchema.optional(),
  afterSequence: z.number().int().nonnegative().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  cardId: z.string().min(1).max(256).optional(),
}).strict();

const FeedHandlingInputSchema = z.object({
  agent: AgentTokenSchema.describe("Feed agent token."),
  space: SpaceSchema.optional(),
  cardId: z.string().min(1).max(256),
  revision: z.number().int().positive(),
  issuanceId: z.string().min(1).max(256),
  responseId: z.string().min(1).max(256),
  handlingId: z.string().min(1).max(256),
  phase: z.enum(["acknowledged", "succeeded", "failed"]),
  createdAt: z.string().min(1).max(64).optional(),
  detail: FeedPayloadInputSchema.optional(),
}).strict();

const FeedReplyInputSchema = z.object({
  agent: AgentTokenSchema.describe("Feed agent token."),
  space: SpaceSchema.optional(),
  cardId: z.string().min(1).max(256),
  text: z.string().min(1).max(8192),
  replyTo: z.string().min(1).max(256).optional().describe("Owner responseId answered."),
  issuanceId: z.string().min(1).max(256).optional(),
  createdAt: z.string().min(1).max(64).optional(),
}).strict();

type FeedPublishInput = z.infer<typeof FeedPublishInputSchema>;
type FeedResponsesInput = z.infer<typeof FeedResponsesInputSchema>;
type FeedHandlingInput = z.infer<typeof FeedHandlingInputSchema>;
type FeedReplyInput = z.infer<typeof FeedReplyInputSchema>;

const FeedCardOutputSchema = z.object({
  cardId: z.string().min(1),
  revision: z.number().int().positive(),
  issuanceId: z.string().min(1),
  kind: z.string().min(1),
  needsResponse: z.boolean(),
  title: z.string().min(1),
  body: z.string(),
  urgency: z.number().int().min(0).max(3),
  createdAt: z.string().min(1),
  choices: z.array(FeedChoiceSchema).optional(),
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
  if (error !== null && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    const message = (error as { message?: unknown }).message;
    if (code === "INVALID_INPUT") {
      return {
        status: "error",
        error: operationError("INPUT_INVALID", typeof message === "string" ? message : `Invalid input while attempting to ${action}.`),
      };
    }
    if (code === "NOT_FOUND") {
      return {
        status: "error",
        error: operationError(
          "INPUT_INVALID",
          typeof message === "string" ? message : `Feed record not found while attempting to ${action}.`,
          { details: { reason: "feed_not_found" } },
        ),
      };
    }
  }
  return {
    status: "error",
    error: operationError("NODE_ERROR", `The TinyCloud node could not ${action}.`, { retryable: true }),
  };
}

function projectCard(card: FeedCard): FeedPublishOutput["card"] {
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
    ...(card.choices === undefined ? {} : { choices: card.choices as FeedChoice[] }),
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

async function executeFeedPublish(
  context: OperationContext,
  input: FeedPublishInput,
): Promise<OperationExecutionOutcome<FeedPublishOutput>> {
  try {
    const runtime = runtimeContext(context);
    const space = resolveFeedSpace(runtime, input.space);
    const { outputResource } = resolveFeedResources(input.agent);
    const db = runtimeNode(runtime).sqlForSpace(space).db(outputResource);
    const card: FeedCard = {
      cardId: input.cardId,
      revision: input.revision ?? 1,
      issuanceId: input.issuanceId,
      kind: input.kind,
      needsResponse: input.needsResponse,
      title: input.title,
      body: input.body,
      urgency: input.urgency ?? 1,
      createdAt: input.createdAt ?? new Date().toISOString(),
      ...(input.choices === undefined ? {} : { choices: input.choices }),
      ...(input.payload === undefined ? {} : { payload: input.payload }),
    };
    const published = await publishFeedCard(db, card);
    if (!published.ok) return feedServiceFailure(published.error, "publish the Feed card");
    return {
      status: "ok",
      output: { space, database: outputResource, card: projectCard(published.data) },
    };
  } catch (error) {
    return feedServiceFailure(error, "publish the Feed card");
  }
}

async function executeFeedResponses(
  context: OperationContext,
  input: FeedResponsesInput,
): Promise<OperationExecutionOutcome<FeedResponsesOutput>> {
  try {
    const runtime = runtimeContext(context);
    const space = resolveFeedSpace(runtime, input.space);
    const { responseResource } = resolveFeedResources(input.agent);
    const db = runtimeNode(runtime).sqlForSpace(space).db(responseResource);
    const afterSequence = input.afterSequence ?? 0;
    const limit = input.limit ?? 50;
    const listed = await listFeedResponses(db, {
      afterSequence,
      limit,
    });
    if (!listed.ok) return feedServiceFailure(listed.error, "list Feed responses");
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
      },
    };
  } catch (error) {
    return feedServiceFailure(error, "list Feed responses");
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
      createdAt: input.createdAt ?? new Date().toISOString(),
      ...(input.detail === undefined ? {} : { detail: input.detail }),
    };
    const recorded = await recordFeedHandling(db, handling);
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

async function executeFeedReply(
  context: OperationContext,
  input: FeedReplyInput,
): Promise<OperationExecutionOutcome<FeedReplyOutput>> {
  try {
    const runtime = runtimeContext(context);
    const space = resolveFeedSpace(runtime, input.space);
    const { outputResource } = resolveFeedResources(input.agent);
    const db = runtimeNode(runtime).sqlForSpace(space).db(outputResource);
    const listed = await listFeedCards(db);
    if (!listed.ok) return feedServiceFailure(listed.error, "read existing Feed cards");
    const latest = listed.data.find((candidate) => candidate.cardId === input.cardId);
    if (latest === undefined) {
      return {
        status: "error",
        error: operationError(
          "INPUT_INVALID",
          `No published Feed card found with cardId "${input.cardId}".`,
          { details: { reason: "feed_card_not_found" } },
        ),
      };
    }
    const existingPayload = latest.payload !== undefined && typeof latest.payload === "object" && !Array.isArray(latest.payload)
      ? latest.payload
      : {};
    const existingReplies = Array.isArray(existingPayload.replies) ? [...existingPayload.replies] : [];
    const at = input.createdAt ?? new Date().toISOString();
    const nextReply = {
      text: input.text,
      at,
      ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }),
    };
    const replies = [...existingReplies, nextReply];
    const nextCard: FeedCard = {
      ...latest,
      revision: latest.revision + 1,
      issuanceId: input.issuanceId ?? `reply-${randomUUID()}`,
      createdAt: at,
      payload: {
        ...existingPayload,
        replies,
      },
    };
    const published = await publishFeedCard(db, nextCard);
    if (!published.ok) return feedServiceFailure(published.error, "publish the Feed card reply");
    return {
      status: "ok",
      output: {
        space,
        database: outputResource,
        card: projectCard(published.data),
        replyCount: replies.length,
      },
    };
  } catch (error) {
    return feedServiceFailure(error, "publish the Feed card reply");
  }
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
    sensitivity: { input: ["/title", "/body", "/choices", "/payload"], output: ["/card"] },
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
    description: "Record acknowledged, succeeded, or failed handling for an owner's Feed response in this agent's Feed output database.",
    input: FeedHandlingInputSchema,
    output: FeedHandlingOutputSchema,
    effects: ["write"],
    runtime: "authenticated",
    postures: AUTHENTICATED_POSTURES,
    exposure: FEED_EXPOSURE,
    sensitivity: { input: ["/detail"], output: ["/handling"] },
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
    sensitivity: { input: ["/text"], output: ["/card"] },
    authority: planFeedOutputWrite,
    execute: executeFeedReply,
  },
];
