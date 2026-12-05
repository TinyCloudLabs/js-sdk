import { readFeedResponseHandling, recordFeedHandling } from "@tinycloud/sdk-services/feed";
import type { FeedDatabase, FeedResponse, FeedResponseIdentity } from "@tinycloud/sdk-services/feed";
import { safeInline } from "../output/safe-text.js";

export type AutoAckOutcome =
  | { readonly status: "acknowledged"; readonly handlingId: string }
  | { readonly status: "already_acknowledged" }
  | { readonly status: "failed"; readonly code: string };

export interface AutoAckOptions {
  readonly now?: () => Date;
  readonly onWarning?: (line: string) => void;
}

export function autoAckHandlingId(recipient: string, responseId: string): string {
  return `auto-ack:${recipient}:${responseId}`;
}

function defaultWarning(line: string): void {
  process.stderr.write(`${line}\n`);
}

function responseIdentity(response: FeedResponse): FeedResponseIdentity {
  return {
    responseId: response.responseId,
    cardId: response.cardId,
    revision: response.revision,
    issuanceId: response.issuanceId,
  };
}

/**
 * Record an idempotent `acknowledged` handling receipt for a response that has
 * already been durably delivered. Never throws: transient write failures emit a
 * metadata-only warning so the handoff remains `"delivered"`.
 */
export async function autoAckFeedResponse(
  output: FeedDatabase,
  recipient: string,
  response: FeedResponse,
  options: AutoAckOptions = {},
): Promise<AutoAckOutcome> {
  const now = options.now ?? (() => new Date());
  const warn = options.onWarning ?? defaultWarning;
  const identity = responseIdentity(response);
  const handlingId = autoAckHandlingId(recipient, response.responseId);

  try {
    const existing = await readFeedResponseHandling(output, identity);
    if (existing.ok) {
      if (existing.data.acknowledgement !== null || existing.data.outcome !== null) {
        return { status: "already_acknowledged" };
      }
    } else if (existing.error.code !== "NOT_FOUND") {
      warn(`feed watch: auto-ack failed for response ${safeInline(response.responseId)} (${safeInline(existing.error.code)})`);
      return { status: "failed", code: existing.error.code };
    }

    const recorded = await recordFeedHandling(output, {
      ...identity,
      handlingId,
      phase: "acknowledged",
      createdAt: now().toISOString(),
    });
    if (recorded.ok) {
      return { status: "acknowledged", handlingId };
    }

    // If a concurrent watcher acknowledged the same response between our pre-check and write, treat it as idempotent.
    if (recorded.error.code === "INVALID_INPUT") {
      const recheck = await readFeedResponseHandling(output, identity);
      if (recheck.ok && (recheck.data.acknowledgement !== null || recheck.data.outcome !== null)) {
        return { status: "already_acknowledged" };
      }
    }

    warn(`feed watch: auto-ack failed for response ${safeInline(response.responseId)} (${safeInline(recorded.error.code)})`);
    return { status: "failed", code: recorded.error.code };
  } catch {
    warn(`feed watch: auto-ack failed for response ${safeInline(response.responseId)} (unexpected_error)`);
    return { status: "failed", code: "UNEXPECTED_ERROR" };
  }
}

/**
 * Wrap a feed delivery callback so that an idempotent `acknowledged` handling
 * receipt is recorded only after delivery returns `"delivered"`.
 */
export function wrapDeliverWithAutoAck(options: {
  readonly output: FeedDatabase;
  readonly recipient: string;
  readonly deliver: (response: FeedResponse) => Promise<"delivered" | "unconfirmed">;
  readonly now?: () => Date;
  readonly onWarning?: (line: string) => void;
}): (response: FeedResponse) => Promise<"delivered" | "unconfirmed"> {
  return async (response) => {
    const state = await options.deliver(response);
    if (state !== "delivered") return state;
    await autoAckFeedResponse(options.output, options.recipient, response, {
      now: options.now,
      onWarning: options.onWarning,
    });
    return "delivered";
  };
}
