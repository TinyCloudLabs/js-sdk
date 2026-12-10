import { ok } from "../types";
import { feedError, feedJson } from "./store";
import { projectFeedResponseNotification } from "./notification";
import { dispatchDeadlineDenied, dispatchDeadlineFailure, validDispatchBefore } from "./dispatch";
import type { FeedApi, FeedDatabase, FeedDeliveryState, FeedDirectMessage, FeedHandoff, FeedReadDatabase, FeedResponse } from "./types";

export const initializeFeedHandoff: FeedApi["initializeFeedHandoff"] = async (handoff) => {
  const result = await handoff.execute(`CREATE TABLE IF NOT EXISTS feed_handoffs (
    response_id TEXT NOT NULL, recipient TEXT NOT NULL, response_json TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('prepared', 'unconfirmed', 'delivered')),
    PRIMARY KEY (response_id, recipient)
  )`);
  return result.ok ? ok(undefined) : result;
};

async function readHandoff(handoff: FeedReadDatabase, responseId: string, recipient: string) {
  const result = await handoff.query<string>(
    "SELECT response_json, state FROM feed_handoffs WHERE response_id = ? AND recipient = ?", [responseId, recipient]);
  if (!result.ok) return result;
  const row = result.data.rows[0];
  if (!row) return ok(null);
  try {
    const response: FeedResponse | FeedDirectMessage = JSON.parse(row[0]);
    if ("dispatchBefore" in response && response.dispatchBefore !== undefined && !validDispatchBefore(response.dispatchBefore)) {
      return feedError("INVALID_INPUT", "Handoff contains invalid dispatch metadata");
    }
    return ok({ responseId, recipient, response, state: row[1] as FeedHandoff["state"] });
  } catch {
    return feedError("INVALID_INPUT", "Handoff contains invalid response JSON");
  }
}

export const getFeedHandoff: FeedApi["getFeedHandoff"] = async (handoff, responseId, recipient) => {
  const result = await readHandoff(handoff, responseId, recipient);
  if (!result.ok) return result;
  if (!result.data) return ok(null);
  const { response, ...handoffState } = result.data;
  return ok(response.kind === "direct_message" ? null : { ...handoffState, response: projectFeedResponseNotification(response) });
};

function isEchoOf(response: FeedResponse, message: FeedDirectMessage): boolean {
  return response.kind === "message" && response.payloadType === "feed.direct_message"
    && response.responseId === message.messageId && response.text === message.text && response.createdAt === message.createdAt;
}

export const deliverFeedResponse: FeedApi["deliverFeedResponse"] = ({ handoff, recipient, response: input, deliver }) => {
  // An invalid supplied cutoff must not disappear during projection.
  if (dispatchDeadlineDenied(input)) return Promise.resolve(dispatchDeadlineFailure());
  const response = projectFeedResponseNotification(input);
  return deliverHandoff(handoff, recipient, response.responseId, response, deliver, (saved) =>
    saved.kind === "direct_message" ? isEchoOf(response, saved) : feedJson(projectFeedResponseNotification(saved)) === feedJson(response),
    () => dispatchDeadlineDenied(response));
};

export function deliverFeedDirectMessage(
  handoff: FeedDatabase, recipient: string, message: FeedDirectMessage, deliver: (message: FeedDirectMessage) => Promise<FeedDeliveryState>,
) {
  // Use the writer's shared ID, so upgrading a watcher doesn't re-deliver a legacy echo.
  return deliverHandoff(handoff, recipient, message.messageId, message, deliver, (saved) =>
    saved.kind === "direct_message"
      ? saved.messageId === message.messageId && saved.sender === message.sender && saved.text === message.text && saved.createdAt === message.createdAt
      : isEchoOf(saved, message));
}

async function deliverHandoff<T extends FeedResponse | FeedDirectMessage>(
  handoff: FeedDatabase, recipient: string, responseId: string, response: T,
  deliver: (response: T) => Promise<FeedDeliveryState>, matches: (saved: FeedResponse | FeedDirectMessage) => boolean,
  deadlineDenied?: () => boolean,
) {
  if (!recipient || !responseId) return feedError("INVALID_INPUT", "Handoff requires a recipient and full response ID");
  if (deadlineDenied?.()) return dispatchDeadlineFailure();
  const inserted = await handoff.execute(
    `INSERT INTO feed_handoffs (response_id, recipient, response_json, state) VALUES (?, ?, ?, 'prepared')
     ON CONFLICT (response_id, recipient) DO NOTHING`, [responseId, recipient, feedJson(response)]);
  if (!inserted.ok) return inserted;
  const existing = await readHandoff(handoff, responseId, recipient);
  if (!existing.ok) return existing;
  if (!existing.data || !matches(existing.data.response)) {
    return feedError("INVALID_INPUT", "A response handoff identity cannot change its payload");
  }
  const receipt = { responseId, recipient, response, state: existing.data.state };
  if (receipt.state !== "prepared") return ok(receipt);
  if (deadlineDenied?.()) return dispatchDeadlineFailure();

  // This durable compare-and-set is the only permission to attempt the send.
  // Crash after this point is ambiguous, even if the callback never started.
  const claimed = await handoff.execute(
    "UPDATE feed_handoffs SET state = 'unconfirmed' WHERE response_id = ? AND recipient = ? AND state = 'prepared'",
    [responseId, recipient]);
  if (!claimed.ok) return claimed;
  if (claimed.data.changes === 0) {
    const current = await readHandoff(handoff, responseId, recipient);
    return current.ok && current.data ? ok({ ...receipt, state: current.data.state }) : current.ok
      ? feedError("NOT_FOUND", "Handoff disappeared before delivery") : current;
  }
  if (deadlineDenied?.()) return dispatchDeadlineFailure();
  let state: FeedHandoff["state"] = "unconfirmed";
  try {
    const delivered = await deliver(response);
    if (delivered === "delivered") state = "delivered";
  } catch {
    // The runtime may already have accepted it. Keep the response ID and do not resend.
  }
  if (state === "delivered") {
    const saved = await handoff.execute(
      "UPDATE feed_handoffs SET state = 'delivered' WHERE response_id = ? AND recipient = ? AND state = 'unconfirmed'",
      [responseId, recipient]);
    if (!saved.ok) return saved;
  }
  return ok({ ...receipt, state });
}
