import { ErrorCodes } from "../types";
import { initializeFeedHandoff, deliverFeedResponse } from "./handoff";
import { listFeedResponseDeliveries } from "./delivery-policy";
import { isDispatchDeadlineFailure } from "./dispatch";
import { createFeedInbox } from "./direct-message";
import type { FeedApi, FeedListenerOptions } from "./types";

export type FeedDrainOptions = Pick<FeedListenerOptions, "responses" | "handoff" | "recipient" | "deliver" | "directMessages" | "signal">;

/** One pass over every response this recipient has not yet handed off, in order. */
async function deliverPendingFeedResponses(
  options: FeedDrainOptions,
  deliver: FeedListenerOptions["deliver"],
  inbox?: ReturnType<typeof createFeedInbox>,
): Promise<void> {
  const { signal } = options;
  await inbox?.drain();
  let afterSequence = 0;
  while (!signal.aborted) {
    const page = await listFeedResponseDeliveries(options.responses, { recipient: options.recipient, afterSequence, limit: 100, signal });
    if (!page.ok) {
      if (signal.aborted && page.error.code === ErrorCodes.ABORTED) return;
      throw page.error;
    }
    const responses = inbox ? await inbox.withoutEchoes(page.data.responses) : page.data.responses;
    for (const response of responses) {
      if (signal.aborted) return;
      const handoff = await deliverFeedResponse({
        handoff: options.handoff, recipient: options.recipient, response, deliver,
      });
      if (!handoff.ok && !isDispatchDeadlineFailure(handoff.error)) throw handoff.error;
    }
    if (page.data.hasMore && page.data.nextSequence <= afterSequence) throw new Error("Delivery page did not advance a verified cursor");
    afterSequence = page.data.nextSequence;
    if (!page.data.hasMore) break;
  }
}

/** Hand off pending responses without opening a hook stream or resending an unconfirmed delivery. */
export async function drainFeedResponses(options: FeedDrainOptions): Promise<void> {
  if (options.signal.aborted) return;
  const initialized = await initializeFeedHandoff(options.handoff);
  if (!initialized.ok) throw initialized.error;
  const inbox = options.directMessages && createFeedInbox(options, options.directMessages, () => {});
  await deliverPendingFeedResponses(options, options.deliver, inbox);
}

const DEFAULT_RETRY_BASE_MS = 1_000;
const DEFAULT_RETRY_MAX_MS = 60_000;
const DEFAULT_FALLBACK_DRAIN_MS = 15_000;

const TRANSIENT_ERROR_CODES = new Set<string>([
  ErrorCodes.NETWORK_ERROR,
  ErrorCodes.NODE_NOT_RESPONDING,
  ErrorCodes.TIMEOUT,
  ErrorCodes.NODE_BUSY,
  ErrorCodes.REQUEST_TIMEOUT,
  ErrorCodes.OUTCOME_UNKNOWN,
]);

const TRANSIENT_TYPE_ERROR_PATTERN = /\b(?:fetch failed|failed to fetch|load failed|network ?error|network\b.*\b(?:fail|error|lost|unavailable|timeout)|socket\b.*\b(?:closed|reset|hang ?up|ended|timed out)|econnreset|econnrefused|etimedout|eai_again|enotfound|connection (?:reset|refused|terminated|closed|aborted|timed out))\b/i;

export function equalJitterBackoff(attempt: number): number {
  const safeAttempt = Math.max(0, Math.min(6, Math.floor(attempt)));
  const cap = Math.min(DEFAULT_RETRY_MAX_MS, DEFAULT_RETRY_BASE_MS * 2 ** safeAttempt);
  const half = cap / 2;
  return Math.floor(half + Math.random() * half);
}

export function isTransientFeedListenerError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  if (error instanceof TypeError) return TRANSIENT_TYPE_ERROR_PATTERN.test(error.message);
  const candidate = error as {
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
    meta?: Record<string, unknown>;
  };
  if (candidate.meta?.retryable === true) return true;
  if (typeof candidate.code === "string" && TRANSIENT_ERROR_CODES.has(candidate.code)) return true;
  const status = typeof candidate.status === "number"
    ? candidate.status
    : typeof candidate.statusCode === "number"
      ? candidate.statusCode
      : typeof candidate.meta?.status === "number"
        ? candidate.meta.status
        : undefined;
  if (status !== undefined) {
    return status === 408 || status === 429 || (status >= 500 && status <= 599);
  }
  return false;
}

function errorTag(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string" && error.code) {
    return error.code;
  }
  if (error instanceof Error && error.name) return error.name;
  return "transient error";
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    signal.addEventListener("abort", done, { once: true });
  });
}

export const listenFeedResponses: FeedApi["listenFeedResponses"] = async (options) => {
  const { signal } = options;
  const renewalSeconds = options.renewalSeconds ?? 300;
  if (!Number.isInteger(renewalSeconds) || renewalSeconds < 60 || renewalSeconds > 300) {
    throw new Error("Feed renewal must be between 60 and 300 seconds");
  }
  const fallbackDrainMs = options.fallbackDrainMs ?? DEFAULT_FALLBACK_DRAIN_MS;
  if (!Number.isFinite(fallbackDrainMs) || fallbackDrainMs < 0) {
    throw new Error("Feed fallbackDrainMs must be a non-negative finite number");
  }
  if (options.subscription.service !== "sql" || !options.subscription.pathPrefix) {
    throw new Error("Feed listener requires the exact response SQL resource subscription");
  }
  if (signal.aborted) return;
  const initialized = await initializeFeedHandoff(options.handoff);
  if (!initialized.ok) throw initialized.error;

  const retryDelayMs = options.retryDelayMs ?? equalJitterBackoff;
  let ready = false;
  let dirty = false;
  let draining: Promise<void> | undefined;
  let failed = false;
  let failure: unknown;
  let current: AbortController | undefined;
  let attempted = false;
  let done = false;
  let drainAttempt = 0;
  let reconnectAttempt = 0;
  let drainRetryTimer: ReturnType<typeof setTimeout> | undefined;

  const clearDrainRetry = () => {
    if (drainRetryTimer !== undefined) {
      clearTimeout(drainRetryTimer);
      drainRetryTimer = undefined;
    }
  };
  const onParentAbort = () => clearDrainRetry();
  signal.addEventListener("abort", onParentAbort, { once: true });

  const deliver: typeof options.deliver = options.once
    ? (response) => { attempted = true; return options.deliver(response); }
    : options.deliver;

  const inbox = options.directMessages && createFeedInbox(options, options.directMessages, () => {
    if (options.once) attempted = true;
  });

  const drain = async (): Promise<void> => {
    try { await options.onWake?.(); } catch { /* advisory only */ }
    do {
      dirty = false;
      await deliverPendingFeedResponses(options, deliver, inbox);
    } while (dirty && !signal.aborted && !attempted);
    drainAttempt = 0;
  };

  const schedule = (allowWithoutReady = false): void => {
    if ((!ready && !allowWithoutReady) || signal.aborted || failed || done) return;
    clearDrainRetry();
    dirty = true;
    if (draining) return;
    draining = drain().catch((error: unknown) => {
      if (!signal.aborted && isTransientFeedListenerError(error)) {
        const delay = retryDelayMs(drainAttempt++);
        options.onWarning?.(`feed watch: sync retry in ${delay}ms (${errorTag(error)})`);
        dirty = false;
        clearDrainRetry();
        drainRetryTimer = setTimeout(() => {
          drainRetryTimer = undefined;
          schedule(true);
        }, delay);
        drainRetryTimer.unref?.();
        return;
      }
      failed = true;
      failure = error;
      current?.abort();
    }).finally(() => {
      draining = undefined;
      if (attempted && !failed) {
        done = true;
        current?.abort();
      } else if (dirty && !failed && drainRetryTimer === undefined) {
        schedule(allowWithoutReady);
      }
    });
  };

  try {
    while (!signal.aborted && !failed && !done) {
      const connection = new AbortController();
      current = connection;
      let renewing = false;
      let unexpectedError: unknown;
      const stop = () => connection.abort();
      signal.addEventListener("abort", stop, { once: true });
      // Periodic subscription renewal and reconcile bound recovery of missed wakeups.
      const renewal = setTimeout(() => {
        renewing = true;
        stop();
      }, renewalSeconds * 1000);
      renewal.unref?.();
      const fallbackTimer = fallbackDrainMs > 0
        ? setTimeout(() => {
            if (current === connection && !ready && !connection.signal.aborted && !signal.aborted && !failed && !done) {
              schedule(true);
            }
          }, fallbackDrainMs)
        : undefined;
      fallbackTimer?.unref?.();
      const reconcileInterval = setInterval(() => {
        if (current === connection && !connection.signal.aborted && !signal.aborted && !failed && !done) {
          schedule(true);
        }
      }, renewalSeconds * 1000);
      reconcileInterval.unref?.();

      try {
        for await (const _event of options.hooks.subscribe([options.subscription], {
          signal: connection.signal,
          ttlSeconds: renewalSeconds,
          onReady: () => {
            if (current !== connection || connection.signal.aborted || signal.aborted) return;
            if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
            ready = true;
            reconnectAttempt = 0;
            schedule();
          },
        })) schedule(true);
      } catch (error) {
        if (!signal.aborted && !renewing && !connection.signal.aborted) {
          if (!isTransientFeedListenerError(error)) throw error;
          unexpectedError = error;
        }
      } finally {
        ready = false;
        clearTimeout(renewal);
        if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
        clearInterval(reconcileInterval);
        signal.removeEventListener("abort", stop);
        await draining;
      }

      if (failed) throw failure;
      if (signal.aborted || done) return;
      // Sign-out/terminal completion belongs to hooks when stream ends cleanly without abort or transient error.
      if (unexpectedError === undefined && !connection.signal.aborted) return;
      if (!renewing) {
        const delay = retryDelayMs(reconnectAttempt++);
        const reason = unexpectedError !== undefined ? errorTag(unexpectedError) : "stream closed";
        options.onWarning?.(`feed watch: reconnecting listener in ${delay}ms (${reason})`);
        await abortableSleep(delay, signal);
      }
    }
    if (failed) throw failure;
  } finally {
    clearDrainRetry();
    signal.removeEventListener("abort", onParentAbort);
  }
};
