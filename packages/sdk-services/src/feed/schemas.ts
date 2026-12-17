import { z } from "zod";
import type { FeedCard, FeedCardReply, FeedChoiceEdit, FeedHandling, FeedResponsePayload, JSONValue, NewFeedMessage, NewFeedResponse } from "./types";

function isJSONValue(value: unknown, active = new Set<object>()): value is JSONValue {
  if (value === null || typeof value === "boolean" || typeof value === "string") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || active.has(value)) return false;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return false;
  active.add(value);
  let valid = true;
  for (const child of Array.isArray(value) ? value : Object.values(value)) {
    if (!isJSONValue(child, active)) { valid = false; break; }
  }
  active.delete(value);
  return valid;
}

// Validate without cloning or dropping literal JSON keys such as "__proto__".
const jsonValueSchema = z.custom<JSONValue>((value) => isJSONValue(value));

export const feedResponsePayloadSchema: z.ZodType<FeedResponsePayload> = z.object({
  type: z.string().min(1), version: z.number().int().positive(), data: jsonValueSchema,
}).strict();

/** The most characters an agent reply (`payload.replies[].text`) may carry. */
export const FEED_REPLY_TEXT_MAX = 2500;

const isoTimestampSchema = z.string().refine((value) => Number.isFinite(Date.parse(value)), {
  message: "must be a valid ISO-8601 timestamp",
});

export const feedCardReplySchema: z.ZodType<FeedCardReply> = z.object({
  id: z.string().trim().min(1).max(128).optional(),
  text: z.string().trim().min(1).max(FEED_REPLY_TEXT_MAX),
  at: isoTimestampSchema,
  replyTo: z.string().trim().min(1).optional(),
  revisedCard: z.boolean().optional(),
  revision: z.number().int().positive().optional(),
}).strict();

/** The most characters an edited answer (`text` on an editable choice) may carry. */
export const FEED_EDIT_TEXT_MAX = 10_000;
const FEED_EDIT_PLACEHOLDER_MAX = 200;

export const feedChoiceEditSchema = z.object({
  prefill: z.string().max(FEED_EDIT_TEXT_MAX).optional(),
  maxLength: z.number().int().min(1).max(FEED_EDIT_TEXT_MAX).optional(),
  placeholder: z.string().max(FEED_EDIT_PLACEHOLDER_MAX).optional(),
}).refine((edit) => edit.prefill === undefined || edit.maxLength === undefined || edit.prefill.length <= edit.maxLength, {
  message: "prefill must fit within maxLength",
});

export const feedPayloadEditSchema = z.object({
  choiceId: z.string().min(1),
  prefill: z.string().max(FEED_EDIT_TEXT_MAX).optional(),
  maxLength: z.number().int().min(1).max(FEED_EDIT_TEXT_MAX).optional(),
  placeholder: z.string().max(FEED_EDIT_PLACEHOLDER_MAX).optional(),
}).refine((edit) => edit.prefill === undefined || edit.maxLength === undefined || edit.prefill.length <= edit.maxLength, {
  message: "prefill must fit within maxLength",
});

/**
 * The edit settings for one choice: `choices[].edit`, else a `payload.edit` naming that choice.
 * `undefined` when the choice is not editable; `null` when its edit settings are malformed.
 */
export function feedChoiceEdit(card: Pick<FeedCard, "choices" | "payload">, choiceId: string): FeedChoiceEdit | null | undefined {
  const choice = card.choices?.find((candidate) => candidate?.id === choiceId);
  if (!choice) return undefined;
  if (choice.edit !== undefined) {
    const parsed = feedChoiceEditSchema.safeParse(choice.edit);
    return parsed.success ? parsed.data : null;
  }
  const raw = card.payload?.edit;
  if (raw === undefined || raw === null || typeof raw !== "object" || (raw as { choiceId?: unknown }).choiceId !== choiceId) return undefined;
  const parsed = feedPayloadEditSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { choiceId: _choiceId, ...edit } = parsed.data;
  return edit;
}

/** The edited text limit for one editable choice. */
export function feedEditTextLimit(edit: { maxLength?: number }): number {
  return Math.min(edit.maxLength ?? FEED_EDIT_TEXT_MAX, FEED_EDIT_TEXT_MAX);
}

const feedChoiceSchema = z.object({ id: z.string().min(1), label: z.string(), edit: feedChoiceEditSchema.optional() });

function isHttpsUrl(value: unknown): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const identity = {
  cardId: z.string().min(1), revision: z.number().int().positive(), issuanceId: z.string().min(1),
};
export const feedCardSchema: z.ZodType<FeedCard> = z.object({
  ...identity, kind: z.string().min(1), needsResponse: z.boolean(), title: z.string(), body: z.string(),
  choices: z.array(feedChoiceSchema).optional(),
  urgency: z.number().finite(), createdAt: z.string().min(1), payload: z.record(z.unknown()).optional(),
}).superRefine((card, ctx) => {
  if (card.payload?.render === "link" && card.kind !== "update") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["payload", "render"],
      message: 'payload.render "link" is only allowed when kind is "update"',
    });
  }
  if (card.payload?.url !== undefined && !isHttpsUrl(card.payload.url)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["payload", "url"],
      message: "payload.url must be an https:// URL when provided",
    });
  }
});
/**
 * A card as read back from storage. Writes refuse malformed edit settings (storeFeedCard), but a row written by an
 * older SDK or a raw write may still carry one: reading it must not fail the whole page. The edit is kept as stored and
 * `feedChoiceEdit` reports it as malformed (null), so no reader treats that choice as editable.
 */
export const feedStoredCardSchema: z.ZodType<FeedCard> = z.object({
  ...identity, kind: z.string().min(1), needsResponse: z.boolean(), title: z.string(), body: z.string(),
  choices: z.array(z.object({ id: z.string().min(1), label: z.string(), edit: z.unknown().optional() })).optional(),
  urgency: z.number().finite(), createdAt: z.string().min(1), payload: z.record(z.unknown()).optional(),
}) as z.ZodType<FeedCard>;
export const newFeedResponseSchema: z.ZodType<NewFeedResponse> = z.object({
  ...identity, responseId: z.string().min(1), kind: z.enum(["answer", "followup"]),
  choiceId: z.string().min(1).optional(), text: z.string().optional(),
  supersedesResponseId: z.string().min(1).optional(), createdAt: z.string().min(1),
});
export const newFeedMessageSchema: z.ZodType<NewFeedMessage> = z.object({
  ...identity, responseId: z.string().min(1), kind: z.literal("message"),
  text: z.string(), createdAt: z.string().min(1),
}).strict();
export const feedResponseHeaderSchema = z.union([newFeedResponseSchema, newFeedMessageSchema]);
export const feedHandlingSchema: z.ZodType<FeedHandling> = z.object({
  ...identity, handlingId: z.string().min(1), responseId: z.string().min(1),
  phase: z.enum(["acknowledged", "succeeded", "failed"]), createdAt: z.string().min(1),
  detail: z.record(z.unknown()).optional(),
});
