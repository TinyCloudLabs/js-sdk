import { ErrorCodes } from "../types";
import type { SqlValue } from "../sql/types";
import { deliverFeedDirectMessage } from "./handoff";
import { responseDataFailure } from "./store";
import type { FeedDirectMessage, FeedListenerOptions, FeedResponse } from "./types";

export function createFeedInbox(
  { responses, handoff, recipient, signal }: Pick<FeedListenerOptions, "responses" | "handoff" | "recipient" | "signal">,
  { sender, deliver }: NonNullable<FeedListenerOptions["directMessages"]>,
  onAttempt: () => void,
) {
  const query = async (sql: string, params?: SqlValue[]) => {
    const result = await responses.query<unknown>(sql, params, { signal, redactErrors: true }).catch((error: unknown) =>
      responseDataFailure("Could not read the feed inbox", error));
    if (!result.ok) {
      if (signal.aborted && result.error.code === ErrorCodes.ABORTED) return [];
      throw result.error;
    }
    return result.data.rows;
  };
  const deliverInboxMessage = (message: FeedDirectMessage) => {
    onAttempt();
    return deliver(message);
  };
  let foundTable = false;
  let cursor = 0;
  async function hasInbox() {
    // Older connections don't have this table until the first direct message arrives.
    return foundTable ||= (await query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'feed_inbox'")).length > 0;
  }
  return {
    async drain() {
      if (signal.aborted || !await hasInbox()) return;
      while (!signal.aborted) {
        const rows = await query(`SELECT i.sequence, i.message_id, i.text, i.created_at, r.card_id, r.revision, r.issuance_id
          FROM feed_inbox i
          LEFT JOIN feed_response_payloads p ON p.response_id = i.message_id AND p.payload_type = 'feed.direct_message'
          LEFT JOIN feed_responses r ON r.response_id = p.response_id
          WHERE i.sequence > ? ORDER BY i.sequence LIMIT 100`, [cursor]);
        for (const [sequence, messageId, text, createdAt, cardId, revision, issuanceId] of rows) {
          if (signal.aborted) return;
          if (typeof sequence !== "number" || !Number.isSafeInteger(sequence) || sequence <= cursor ||
            typeof messageId !== "string" || !messageId || typeof text !== "string" || typeof createdAt !== "string") {
            throw new Error("Invalid feed inbox row");
          }
          const message: FeedDirectMessage = { kind: "direct_message", messageId, text, sender, createdAt,
            ...(typeof cardId === "string" && typeof revision === "number" && typeof issuanceId === "string"
              ? { responseId: messageId, cardId, revision, issuanceId } : {}),
          };
          const result = await deliverFeedDirectMessage(handoff, recipient, message, deliverInboxMessage);
          if (!result.ok) throw result.error;
          cursor = sequence;
        }
        if (rows.length < 100) return;
      }
    },
    async withoutEchoes(page: FeedResponse[]) {
      const echoIds = page.filter(({ kind, payloadType }) => kind === "message" && payloadType === "feed.direct_message")
        .map(({ responseId }) => responseId);
      if (!echoIds.length || !await hasInbox()) return page;
      const rows = await query(`SELECT message_id FROM feed_inbox WHERE message_id IN (${echoIds.map(() => "?").join(",")})`, echoIds);
      const found = new Set(rows.map(([id]) => id));
      return page.filter(({ kind, payloadType, responseId }) => !(kind === "message" && payloadType === "feed.direct_message" && found.has(responseId)));
    },
  };
}
