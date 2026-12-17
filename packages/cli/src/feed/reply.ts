import { createHash } from "node:crypto";
import {
  FEED_REPLY_TEXT_MAX,
  feedCardReplySchema,
  listFeedResponses,
  publishFeedCard,
  readFeedResponse,
  readFeedResponseHandling,
  recordFeedHandling,
} from "@tinycloud/sdk-services/feed";
import type { FeedCard, FeedCardReply, FeedDatabase, FeedReadDatabase, FeedResponse } from "@tinycloud/sdk-services/feed";
import { ExitCode } from "../config/constants.js";
import { CLIError, cliErrorFromService } from "../output/errors.js";
import { safeInline } from "../output/safe-text.js";
import { findFeedReplySecret } from "./secret-guard.js";
import { latestPublishedCard } from "./withdraw.js";

const OWNER_ACTION_TYPES = new Set(["feed.drop", "feed.acknowledge", "feed.snooze"]);
const SITREP_KINDS = new Set(["ask", "task", "approval", "incident", "work", "ship", "order", "claim", "hold", "progress"]);
const SITREP_THREAD_ID_RE = /^(\d{8}T\d{9}Z)-([0-9a-f]{32})$/;

export function isReservedOwnerAction(
  response: Pick<FeedResponse, "kind" | "payloadType" | "payloadVersion">,
): boolean {
  return response.kind === "message" && response.payloadVersion === 1 && OWNER_ACTION_TYPES.has(response.payloadType ?? "");
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const sorted: Record<string, unknown> = Object.create(null);
      for (const key of Object.keys(item).sort()) sorted[key] = (item as Record<string, unknown>)[key];
      return sorted;
    }
    return item;
  });
}

function validateReplyText(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new CLIError("INVALID_INPUT", "Reply text must not be empty.", ExitCode.USAGE_ERROR);
  }
  if (trimmed.length > FEED_REPLY_TEXT_MAX) {
    throw new CLIError(
      "INVALID_INPUT",
      `Reply text is ${trimmed.length} characters; the maximum is ${FEED_REPLY_TEXT_MAX}.`,
      ExitCode.USAGE_ERROR,
    );
  }
  const secretReason = findFeedReplySecret(trimmed);
  if (secretReason) {
    throw new CLIError(
      "INVALID_INPUT",
      `Reply text appears to contain ${secretReason}; remove it and try again.`,
      ExitCode.USAGE_ERROR,
    );
  }
  return trimmed;
}

async function resolveCommentTarget(
  responses: FeedReadDatabase,
  cardId: string,
  responseId: string,
): Promise<{ response: FeedResponse; sitrepMessageId?: string }> {
  if (!responseId || !responseId.trim()) {
    throw new CLIError("INVALID_INPUT", "A response ID is required.", ExitCode.USAGE_ERROR);
  }
  if (responseId.startsWith("me:")) {
    throw new CLIError("INVALID_INPUT", "Pass the raw responseId without the 'me:' prefix.", ExitCode.USAGE_ERROR);
  }
  const found = await readFeedResponse(responses, responseId);
  if (!found.ok) throw cliErrorFromService(found.error);
  if (!found.data) {
    throw new CLIError("NOT_FOUND", `No feed response has the ID ${JSON.stringify(responseId)}.`, ExitCode.NOT_FOUND);
  }
  const { response, payload } = found.data;
  if (response.cardId !== cardId) {
    throw new CLIError("INVALID_INPUT", `Response ${JSON.stringify(responseId)} belongs to a different card (${JSON.stringify(response.cardId)}).`, ExitCode.USAGE_ERROR);
  }
  if (isReservedOwnerAction(response)) {
    throw new CLIError("INVALID_INPUT", "Owner card actions (Drop, Acknowledge, Ask me later) do not take replies.", ExitCode.USAGE_ERROR);
  }
  let sitrepMessageId: string | undefined;
  if (payload?.type === "sitrep.thread" && payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)) {
    const candidate = (payload.data as Record<string, unknown>).messageId;
    if (typeof candidate === "string" && SITREP_THREAD_ID_RE.test(candidate)) {
      sitrepMessageId = candidate;
    }
  } else if (SITREP_THREAD_ID_RE.test(responseId)) {
    sitrepMessageId = responseId;
  }
  return { response, ...(sitrepMessageId ? { sitrepMessageId } : {}) };
}

/**
 * Record an idempotent `acknowledged` handling receipt for a response when no receipt or outcome exists yet.
 */
export async function acknowledgeFeedResponse(
  output: FeedDatabase,
  response: FeedResponse,
  options: { now?: () => Date } = {},
): Promise<boolean> {
  const identity = {
    responseId: response.responseId,
    cardId: response.cardId,
    revision: response.revision,
    issuanceId: response.issuanceId,
  };
  const existing = await readFeedResponseHandling(output, identity);
  if (existing.ok) {
    if (existing.data.acknowledgement !== null || existing.data.outcome !== null) return true;
  } else if (existing.error.code !== "NOT_FOUND") {
    throw cliErrorFromService(existing.error);
  }

  const createdAt = (options.now ?? (() => new Date()))().toISOString();
  const recorded = await recordFeedHandling(output, {
    ...identity,
    handlingId: `ack-${response.responseId}`,
    phase: "acknowledged",
    createdAt,
  });
  if (recorded.ok) return true;

  if (recorded.error.code === "INVALID_INPUT") {
    const recheck = await readFeedResponseHandling(output, identity);
    if (recheck.ok && (recheck.data.acknowledgement !== null || recheck.data.outcome !== null)) return true;
  }
  throw cliErrorFromService(recorded.error);
}

export interface ReplyToFeedCommentInput {
  output: FeedDatabase;
  responses: FeedReadDatabase;
  agent: string;
  cardId: string;
  responseId: string;
  text: string;
  from?: string;
  noAck?: boolean;
  now?: () => Date;
}

export interface FeedReplyResult {
  cardId: string;
  revision: number;
  issuanceId: string;
  replyTo: string;
  replyId: string;
  acknowledged: boolean;
  mode: "plain" | "sitrep";
  alreadyReplied?: boolean;
}

function existingReplies(card: FeedCard): unknown[] {
  return Array.isArray(card.payload?.replies) ? [...card.payload.replies] : [];
}

function matchExistingReply(replies: readonly unknown[], responseId: string, text: string): { id?: string } | undefined {
  for (const item of replies) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (record.replyTo === responseId && record.text === text) {
      return typeof record.id === "string" ? { id: record.id } : {};
    }
  }
  return undefined;
}

export async function replyToFeedComment(input: ReplyToFeedCommentInput): Promise<FeedReplyResult> {
  const { output, responses, agent, cardId, responseId, from, noAck, now } = input;
  const latest = await latestPublishedCard(output, cardId);
  if (!latest) {
    throw new CLIError("NOT_FOUND", `No published card has the ID ${JSON.stringify(cardId)}.`, ExitCode.NOT_FOUND);
  }
  const { response, sitrepMessageId } = await resolveCommentTarget(responses, cardId, responseId);
  const trimmed = validateReplyText(input.text);
  const stamp = () => (now ?? (() => new Date()))().toISOString();

  const sitrep = latest.payload?.sitrep;
  if (sitrep && typeof sitrep === "object" && !Array.isArray(sitrep)) {
    const rawRecord = (sitrep as Record<string, unknown>).record;
    if (!rawRecord || typeof rawRecord !== "object" || Array.isArray(rawRecord)) {
      throw new CLIError("INVALID_CARD", "Typed card is missing sitrep.record.", ExitCode.USAGE_ERROR);
    }
    const record = rawRecord as Record<string, unknown>;
    const recordKind = typeof record.kind === "string" && SITREP_KINDS.has(record.kind) ? record.kind : undefined;
    const recordId = typeof record.id === "string" && record.id.trim() ? record.id : undefined;
    if (!recordKind || !recordId) {
      throw new CLIError("INVALID_CARD", "Typed card sitrep.record is missing a valid kind or id.", ExitCode.USAGE_ERROR);
    }

    const nonce = createHash("sha256")
      .update(JSON.stringify([latest.cardId, latest.revision, latest.issuanceId, responseId, trimmed]))
      .digest("hex")
      .slice(0, 32);
    const wrapperCardId = `${latest.cardId}-reply-${nonce.slice(0, 12)}`;
    const existingWrapper = await latestPublishedCard(output, wrapperCardId);
    if (existingWrapper) {
      const existingThread = existingWrapper.payload?.sitrepThread;
      const existingMsg = existingThread && typeof existingThread === "object" && !Array.isArray(existingThread)
        ? (existingThread as Record<string, unknown>).message
        : undefined;
      const existingReplyId = existingMsg && typeof existingMsg === "object" && !Array.isArray(existingMsg)
        && typeof (existingMsg as Record<string, unknown>).messageId === "string"
        ? (existingMsg as Record<string, unknown>).messageId as string
        : existingWrapper.issuanceId;
      const acknowledged = noAck ? false : await acknowledgeFeedResponse(output, response, { now });
      return {
        cardId: existingWrapper.cardId,
        revision: existingWrapper.revision,
        issuanceId: existingWrapper.issuanceId,
        replyTo: responseId,
        replyId: existingReplyId,
        acknowledged,
        mode: "sitrep",
        alreadyReplied: true,
      };
    }

    const at = stamp();
    const compactStamp = at.replace(/[-:.]/g, "");
    const messageId = `${compactStamp}-${nonce}`;
    const sender = (from?.trim() || (typeof record.from === "string" && record.from.trim()) || agent).slice(0, 40);
    const wrapper: FeedCard = {
      cardId: wrapperCardId,
      revision: 1,
      issuanceId: `${wrapperCardId}-r1`,
      kind: "update",
      needsResponse: false,
      title: `Reply on ${latest.title}`,
      body: trimmed,
      urgency: 0,
      createdAt: at,
      payload: {
        sitrepThread: {
          version: 1,
          parent: {
            cardId: latest.cardId,
            revision: latest.revision,
            issuanceId: latest.issuanceId,
          },
          message: {
            side: "officer",
            messageId,
            kind: recordKind,
            id: recordId,
            at,
            from: sender,
            text: trimmed,
            ...(sitrepMessageId ? { replyTo: sitrepMessageId } : {}),
          },
        },
      },
    };
    const published = await publishFeedCard(output, wrapper);
    if (!published.ok) throw cliErrorFromService(published.error);
    const acknowledged = noAck ? false : await acknowledgeFeedResponse(output, response, { now });
    return {
      cardId: published.data.cardId,
      revision: published.data.revision,
      issuanceId: published.data.issuanceId,
      replyTo: responseId,
      replyId: messageId,
      acknowledged,
      mode: "sitrep",
    };
  }

  const prior = existingReplies(latest);
  const existing = matchExistingReply(prior, responseId, trimmed);
  if (existing) {
    const acknowledged = noAck ? false : await acknowledgeFeedResponse(output, response, { now });
    return {
      cardId: latest.cardId,
      revision: latest.revision,
      issuanceId: latest.issuanceId,
      replyTo: responseId,
      replyId: existing.id ?? `reply-${responseId}-r${latest.revision}`,
      acknowledged,
      mode: "plain",
      alreadyReplied: true,
    };
  }

  const nextRevision = latest.revision + 1;
  const replyId = `reply-${responseId}-r${nextRevision}`;
  const hash = createHash("sha256")
    .update(JSON.stringify([responseId, trimmed]))
    .digest("hex")
    .slice(0, 12);
  const at = stamp();
  const entry: FeedCardReply = feedCardReplySchema.parse({
    id: replyId,
    text: trimmed,
    at,
    replyTo: responseId,
  });

  // Preserve payload.render unchanged so post, page, and link cards stay intact across replies.
  const nextCard: FeedCard = {
    ...latest,
    revision: nextRevision,
    issuanceId: `${latest.issuanceId}-reply-${hash}`,
    createdAt: at,
    payload: {
      ...(latest.payload ?? {}),
      replies: [...prior, entry],
    },
  };
  const published = await publishFeedCard(output, nextCard);
  if (!published.ok) throw cliErrorFromService(published.error);
  const acknowledged = noAck ? false : await acknowledgeFeedResponse(output, response, { now });
  return {
    cardId: published.data.cardId,
    revision: published.data.revision,
    issuanceId: published.data.issuanceId,
    replyTo: responseId,
    replyId,
    acknowledged,
    mode: "plain",
  };
}

function replyIdentityKey(reply: unknown): string {
  if (reply && typeof reply === "object" && !Array.isArray(reply)) {
    const id = (reply as Record<string, unknown>).id;
    if (typeof id === "string" && id.trim()) return `id:${id.trim()}`;
  }
  return `json:${canonicalJson(reply)}`;
}

function mergePriorReplies(prior: readonly unknown[], current: readonly unknown[]): unknown[] {
  const merged: unknown[] = [];
  const seen = new Set<string>();
  for (const item of [...prior, ...current]) {
    const key = replyIdentityKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

function isSitrepCard(card: FeedCard): boolean {
  return card.payload?.sitrep !== undefined || card.payload?.sitrepThread !== undefined;
}

export async function prepareRevisionInReplyTo(input: {
  output: FeedReadDatabase;
  responses: FeedReadDatabase;
  card: FeedCard;
  inReplyTo: string;
  replyText?: string;
  now?: () => Date;
}): Promise<{ card: FeedCard; response: FeedResponse }> {
  const { output, responses, card, inReplyTo, replyText, now } = input;
  if (card.revision <= 1) {
    throw new CLIError("INVALID_INPUT", "--in-reply-to requires a revised card (revision > 1).", ExitCode.USAGE_ERROR);
  }
  if (isSitrepCard(card)) {
    throw new CLIError(
      "INVALID_INPUT",
      `Typed sitrep cards use sitrep thread replies instead of payload.replies. Publish the card without --in-reply-to, then run \`tinycloud feed reply --agent <token> --card ${safeInline(card.cardId)} --to ${safeInline(inReplyTo)} --text "<what changed>"\`.`,
      ExitCode.USAGE_ERROR,
    );
  }
  const { response } = await resolveCommentTarget(responses, card.cardId, inReplyTo);
  const latest = await latestPublishedCard(output, card.cardId);
  if (latest && isSitrepCard(latest)) {
    throw new CLIError(
      "INVALID_INPUT",
      `Typed sitrep cards use sitrep thread replies instead of payload.replies. Publish the card without --in-reply-to, then run \`tinycloud feed reply --agent <token> --card ${safeInline(card.cardId)} --to ${safeInline(inReplyTo)} --text "<what changed>"\`.`,
      ExitCode.USAGE_ERROR,
    );
  }
  const prior = latest ? existingReplies(latest) : [];
  const priorKeys = new Set(prior.map(replyIdentityKey));
  const current = existingReplies(card);
  const merged = mergePriorReplies(prior, current);

  if (replyText !== undefined) {
    const trimmed = validateReplyText(replyText);
    const at = Number.isFinite(Date.parse(card.createdAt))
      ? card.createdAt
      : (now ?? (() => new Date()))().toISOString();
    const replyEntry = feedCardReplySchema.parse({
      id: `reply-${inReplyTo}-r${card.revision}`,
      text: trimmed,
      at,
      replyTo: inReplyTo,
      revisedCard: true,
      revision: card.revision,
    });
    const key = replyIdentityKey(replyEntry);
    const nextReplies = merged.some((item) => replyIdentityKey(item) === key)
      ? merged
      : [...merged, replyEntry];
    return {
      card: { ...card, payload: { ...(card.payload ?? {}), replies: nextReplies } },
      response,
    };
  }

  const isSameIssuance = latest !== undefined
    && latest.revision === card.revision
    && latest.issuanceId === card.issuanceId;

  if (isSameIssuance) {
    let currentMatchIndex = -1;
    for (let i = 0; i < current.length; i += 1) {
      const item = current[i];
      if (item && typeof item === "object" && !Array.isArray(item) && (item as Record<string, unknown>).replyTo === inReplyTo) {
        currentMatchIndex = i;
      }
    }
    if (currentMatchIndex !== -1) {
      const rawEntry = current[currentMatchIndex] as Record<string, unknown>;
      const parsed = feedCardReplySchema.safeParse(rawEntry);
      if (!parsed.success) {
        throw new CLIError("INVALID_CARD", `The reply in payload.replies is invalid: ${parsed.error.issues[0]?.message ?? "invalid reply"}`, ExitCode.USAGE_ERROR);
      }
      validateReplyText(parsed.data.text);
      const normalized = feedCardReplySchema.parse({
        ...parsed.data,
        id: parsed.data.id ?? `reply-${inReplyTo}-r${card.revision}`,
        revisedCard: true,
        revision: parsed.data.revision ?? card.revision,
      });
      const currentCopy = [...current];
      currentCopy[currentMatchIndex] = normalized;
      const priorCopy = [...prior];
      const normalizedKey = replyIdentityKey(normalized);
      const priorMatchIndex = priorCopy.findIndex((item) => replyIdentityKey(item) === normalizedKey);
      if (priorMatchIndex !== -1 && canonicalJson(priorCopy[priorMatchIndex]) !== canonicalJson(normalized)) {
        priorCopy[priorMatchIndex] = normalized;
      }
      return {
        card: { ...card, payload: { ...(card.payload ?? {}), replies: mergePriorReplies(priorCopy, currentCopy) } },
        response,
      };
    }

    const alreadyRecordedInPrior = prior.some((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const rec = item as Record<string, unknown>;
      return rec.replyTo === inReplyTo
        && rec.revisedCard === true
        && (rec.revision === undefined || rec.revision === card.revision);
    });
    if (alreadyRecordedInPrior) {
      return {
        card: { ...card, payload: { ...(card.payload ?? {}), replies: merged } },
        response,
      };
    }
    throw new CLIError(
      "INVALID_INPUT",
      "--in-reply-to requires --reply <text>, --reply-file <path>, or a new payload.replies entry referencing that responseId.",
      ExitCode.USAGE_ERROR,
    );
  }

  let matchedNewIndex = -1;
  for (let i = 0; i < current.length; i += 1) {
    const item = current[i];
    if (priorKeys.has(replyIdentityKey(item))) continue;
    if (item && typeof item === "object" && !Array.isArray(item) && (item as Record<string, unknown>).replyTo === inReplyTo) {
      matchedNewIndex = i;
    }
  }
  if (matchedNewIndex === -1) {
    throw new CLIError(
      "INVALID_INPUT",
      "--in-reply-to requires --reply <text>, --reply-file <path>, or a new payload.replies entry referencing that responseId.",
      ExitCode.USAGE_ERROR,
    );
  }
  const rawEntry = current[matchedNewIndex] as Record<string, unknown>;
  const parsed = feedCardReplySchema.safeParse(rawEntry);
  if (!parsed.success) {
    throw new CLIError("INVALID_CARD", `The reply in payload.replies is invalid: ${parsed.error.issues[0]?.message ?? "invalid reply"}`, ExitCode.USAGE_ERROR);
  }
  validateReplyText(parsed.data.text);
  const currentCopy = [...current];
  currentCopy[matchedNewIndex] = feedCardReplySchema.parse({
    ...parsed.data,
    id: parsed.data.id ?? `reply-${inReplyTo}-r${card.revision}`,
    revisedCard: true,
    revision: parsed.data.revision ?? card.revision,
  });
  return {
    card: { ...card, payload: { ...(card.payload ?? {}), replies: mergePriorReplies(prior, currentCopy) } },
    response,
  };
}

/**
 * Best-effort progressive-disclosure hint when revising a card (`revision > 1`) without `--in-reply-to`
 * while an earlier owner comment on the card has not been referenced in `payload.replies`.
 */
export async function findUnrepliedCommentHint(
  responses: FeedReadDatabase,
  card: FeedCard,
): Promise<string | undefined> {
  if (card.revision <= 1) return undefined;
  if (card.payload?.sitrep !== undefined || card.payload?.sitrepThread !== undefined) return undefined;
  try {
    const repliedIds = new Set<string>();
    for (const item of existingReplies(card)) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const replyTo = (item as Record<string, unknown>).replyTo;
        if (typeof replyTo === "string" && replyTo.trim()) repliedIds.add(replyTo.trim());
      }
    }
    let afterSequence = 0;
    let latestUnreplied: FeedResponse | undefined;
    for (;;) {
      const page = await listFeedResponses(responses, { afterSequence, limit: 1000 });
      if (!page.ok) return undefined;
      for (const item of page.data) {
        if (
          item.cardId === card.cardId
          && item.kind === "message"
          && item.revision < card.revision
          && !isReservedOwnerAction(item)
          && !repliedIds.has(item.responseId)
        ) {
          latestUnreplied = item;
        }
      }
      if (page.data.length < 1000) break;
      afterSequence = page.data[page.data.length - 1]!.sequence;
    }
    if (!latestUnreplied) return undefined;
    return `Note: card ${safeInline(card.cardId)} has an unreplied owner comment (${safeInline(latestUnreplied.responseId)}). Pass --in-reply-to ${safeInline(latestUnreplied.responseId)} --reply "<what changed>" (or use payload.replies with replyTo and revisedCard: true) so the owner sees what you updated.`;
  } catch {
    return undefined;
  }
}
