import type { IDatabaseHandle } from "../sql/ISQLService";
import type { HookSubscription } from "../hooks/types";
import type { IHooksService } from "../hooks/IHooksService";
import type { Result } from "../types";
import type { FeedRestoreRecords, FeedResponseDeliveryPage } from "./restore-types";
import type { FeedCardHistoryPage } from "./history-types";

export type FeedDatabase = Pick<IDatabaseHandle, "query" | "execute" | "batch">;
export type FeedReadDatabase = Pick<IDatabaseHandle, "query">;

export type JSONValue = null | boolean | number | string | JSONValue[] | { [key: string]: JSONValue };

export interface FeedResponsePayload {
  type: string;
  version: number;
  data: JSONValue;
}

export interface FeedCardIdentity {
  cardId: string;
  revision: number;
  issuanceId: string;
}

/**
 * Marks a choice as editable ("Request edits"): choosing it opens a text box, prefilled with
 * `prefill`, and the answer carries the edited words in `NewFeedResponse.text`.
 */
export interface FeedChoiceEdit {
  /** The draft the text box starts with, e.g. the post the agent wants to publish. */
  prefill?: string;
  /** The most characters the edited text may have; never more than `FEED_EDIT_TEXT_MAX`. */
  maxLength?: number;
  /** Hint shown in the empty text box. */
  placeholder?: string;
}

export interface FeedChoice {
  id: string;
  label: string;
  edit?: FeedChoiceEdit;
}

/**
 * The same edit settings carried in `payload.edit`, naming the editable choice. Older CLIs drop
 * unknown keys on `choices[]` but keep `payload`, so publishers can send this shape today.
 * `choices[].edit` wins when both are present.
 */
export interface FeedPayloadEdit extends FeedChoiceEdit {
  choiceId: string;
}

export interface FeedCard extends FeedCardIdentity {
  kind: string;
  needsResponse: boolean;
  title: string;
  body: string;
  choices?: FeedChoice[];
  urgency: number;
  createdAt: string;
  payload?: Record<string, unknown>;
}

export interface FeedResponseIdentity extends FeedCardIdentity {
  responseId: string;
}

export interface NewFeedResponse extends FeedResponseIdentity {
  kind: "answer" | "followup";
  choiceId?: string;
  text?: string;
  supersedesResponseId?: string;
  createdAt: string;
}

export interface NewFeedMessage extends FeedResponseIdentity {
  kind: "message";
  text: string;
  createdAt: string;
}

export type FeedRatingVote = "up" | "down" | "clear";

export interface FeedCardRatingPayloadData {
  vote: FeedRatingVote;
  reason?: string;
  /** Well-formed, trimmed, single-line normalized, <= 280 UTF-16 code units; disallowed when vote === "clear". */
  note?: string;
  /** Advisory reference to a previous feed.rating responseId (1..128 safe ID chars); active vote resolves by highest sequence. */
  supersedesResponseId?: string;
}

export interface FeedCardRatingPayload {
  type: "feed.rating";
  version: 1;
  data: FeedCardRatingPayloadData;
}

export interface ParsedFeedCardRating {
  vote: FeedRatingVote;
  reason?: string;
  note?: string;
}

export interface FeedResponse extends Omit<NewFeedResponse, "kind"> {
  kind: NewFeedResponse["kind"] | "message";
  sequence: number;
  payloadType?: string;
  payloadVersion?: number;
  /** Added only by verified imported delivery policy; undefined retains ordinary live behavior. */
  dispatchBefore?: string | null;
}

/** The owner label comes from the response space, not from signature metadata. */
export type FeedDirectMessage = {
  kind: "direct_message";
  messageId: string;
  text: string;
  sender: string;
  createdAt: string;
} & (FeedResponseIdentity | { [K in keyof FeedResponseIdentity]?: never });

export type FeedWatchEvent = FeedResponse | FeedDirectMessage;

export type FeedDeliveryState = "delivered" | "unconfirmed";

export interface FeedHandling extends FeedCardIdentity {
  handlingId: string;
  responseId: string;
  phase: "acknowledged" | "succeeded" | "failed";
  createdAt: string;
  detail?: Record<string, unknown>;
}

export interface FeedResponseHandling {
  acknowledgement: FeedHandling | null;
  outcome: FeedHandling | null;
}

export interface FeedCardState extends FeedResponseHandling {
  card: FeedCard;
  response: FeedResponse | null;
}

export interface FeedDatabases {
  output: FeedDatabase;
  responses: FeedDatabase;
}

export interface FeedHandoff {
  responseId: string;
  recipient: string;
  response: FeedResponse;
  state: "prepared" | "unconfirmed" | "delivered";
}

export interface FeedDeliveryOptions {
  handoff: FeedDatabase;
  recipient: string;
  response: FeedResponse;
  // The durable handoff is unconfirmed before this callback starts.
  // Throwing or returning unconfirmed never authorizes an automatic resend.
  deliver: (response: FeedResponse) => Promise<"delivered" | "unconfirmed">;
}

export type FeedHooks = Pick<IHooksService, "subscribe">;

export interface FeedListenerOptions {
  responses: FeedReadDatabase;
  handoff: FeedDatabase;
  recipient: string;
  hooks: FeedHooks;
  subscription: HookSubscription;
  deliver: FeedDeliveryOptions["deliver"];
  directMessages?: {
    sender: string;
    deliver: (message: FeedDirectMessage) => Promise<FeedDeliveryState>;
  };
  signal: AbortSignal;
  // Low-frequency ticket renewal, not an idle response SELECT loop.
  renewalSeconds?: number;
  // Return after the first drain that attempted at least one new handoff,
  // so a caller whose runtime wakes on process exit gets one batch per run.
  once?: boolean;
  // Runs at the start of every drain (the first one, each wake, each reconnect), before responses are listed.
  // For advice that lives beside the responses, such as the owner's card.md. A throw or rejection is ignored:
  // it never delays or stops delivery.
  onWake?: () => void | Promise<void>;
  // Delay in ms before a startup catch-up drain runs if hook readiness stalls (default 15000; 0 disables).
  fallbackDrainMs?: number;
  // Backoff delay (ms) between transient drain or stream-reconnect attempts (default 1000..60000 equal jitter).
  retryDelayMs?: (attempt: number) => number;
  // Metadata-only operational notice (never includes response bodies, tokens, or secrets).
  onWarning?: (message: string) => void;
}

// Registry, view state, and preferences belong to the owner's separate store.
// Source IDs and card labels are references, never authorization claims.
export interface FeedSource {
  sourceId: string;
  agentDid: string;
  label: string;
  output: { spaceId: string; database: string };
  responses: { spaceId: string; database: string };
}

export type FeedSelector = "information" | "both" | "needs-action";

export interface FeedOwnerView extends FeedCardIdentity {
  sourceId: string;
  seenAt?: string;
  snoozedUntil?: string;
}

export interface FeedOwnerSettings {
  defaultSelector: FeedSelector;
}

export interface FeedApi {
  feedResourceNames(prefix: string, stableToken: string): Result<{ outputResource: string; responseResource: string }>;
  initializeFeedDatabases(databases: FeedDatabases): Promise<Result<void>>;
  publishFeedCard(output: FeedDatabase, card: FeedCard): Promise<Result<FeedCard>>;
  appendFeedResponse(
    output: FeedReadDatabase,
    responses: FeedDatabase,
    response: NewFeedResponse,
    payload?: FeedResponsePayload,
  ): Promise<Result<FeedResponse>>;
  appendFeedMessage(
    output: FeedReadDatabase,
    responses: FeedDatabase,
    input: NewFeedMessage,
    payload?: FeedResponsePayload,
  ): Promise<Result<FeedResponse>>;
  readFeedResponsePayload(
    responses: FeedReadDatabase,
    identity: FeedResponseIdentity,
  ): Promise<Result<FeedResponsePayload | undefined>>;
  projectFeedResponseNotification(response: FeedResponse): FeedResponse;
  listFeedCards(output: FeedReadDatabase): Promise<Result<FeedCard[]>>;
  listFeedCardHistory(
    output: FeedReadDatabase,
    options?: { afterIdentity?: FeedCardIdentity; limit?: number; signal?: AbortSignal },
  ): Promise<Result<FeedCardHistoryPage>>;
  listFeedResponses(
    responses: FeedReadDatabase,
    options?: { afterSequence?: number; limit?: number; signal?: AbortSignal },
  ): Promise<Result<FeedResponse[]>>;
  restoreFeedRecords(
    ownerPair: FeedDatabases,
    records: FeedRestoreRecords,
    options?: { signal?: AbortSignal },
  ): Promise<Result<void>>;
  listFeedResponseDeliveries(
    responses: FeedReadDatabase,
    options: { recipient: string; afterSequence?: number; limit?: number; signal?: AbortSignal },
  ): Promise<Result<FeedResponseDeliveryPage>>;
  recordFeedHandling(output: FeedDatabase, handling: FeedHandling): Promise<Result<FeedHandling>>;
  readFeedResponseHandling(output: FeedReadDatabase, identity: FeedResponseIdentity): Promise<Result<FeedResponseHandling>>;
  getFeedCardState(
    output: FeedReadDatabase,
    responses: FeedReadDatabase,
    identity: FeedCardIdentity,
  ): Promise<Result<FeedCardState>>;
  resolveFeedCard(output: FeedReadDatabase, reference: string): Promise<Result<FeedCardIdentity>>;
  initializeFeedHandoff(handoff: FeedDatabase): Promise<Result<void>>;
  getFeedHandoff(
    handoff: FeedReadDatabase,
    responseId: string,
    recipient: string,
  ): Promise<Result<FeedHandoff | null>>;
  deliverFeedResponse(options: FeedDeliveryOptions): Promise<Result<FeedHandoff>>;
  listenFeedResponses(options: FeedListenerOptions): Promise<void>;
}
