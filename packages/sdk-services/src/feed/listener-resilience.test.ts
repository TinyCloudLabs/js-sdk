import { afterEach, expect, test } from "bun:test";
import { ErrorCodes } from "../types";
import type { SqlValue, QueryOptions } from "../sql/types";
import {
  appendFeedResponse,
  initializeFeedDatabases,
  initializeFeedHandoff,
  listenFeedResponses,
  publishFeedCard,
} from "./index";
import { sqliteHandle, unwrap } from "./sqlite.test-helper";
import type { FeedCard, FeedHooks, FeedReadDatabase, FeedResponse } from "./types";

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close();
});

function database() {
  const fixture = sqliteHandle();
  cleanup.push(fixture.close);
  return fixture.handle;
}

const card: FeedCard = {
  cardId: "card-resilience-01",
  revision: 1,
  issuanceId: "issuance-resilience-01",
  kind: "decision",
  needsResponse: true,
  title: "Confirm resilience",
  body: "Verify transient recovery and terminal fail-fast.",
  urgency: 1,
  createdAt: "2026-11-01T12:00:00.000Z",
};

test("retries transient drain errors with bounded backoff and delivers once recovered", async () => {
  const output = database();
  const responses = database();
  const handoff = database();
  unwrap(await initializeFeedDatabases({ output, responses }));
  unwrap(await initializeFeedHandoff(handoff));
  unwrap(await publishFeedCard(output, card));
  unwrap(await appendFeedResponse(output, responses, {
    cardId: card.cardId,
    revision: card.revision,
    issuanceId: card.issuanceId,
    responseId: "resp-transient-01",
    kind: "answer",
    text: "Delivered after transient failure",
    createdAt: card.createdAt,
  }));

  let headerReads = 0;
  const reader: FeedReadDatabase = {
    query: async <T>(sql: string, params?: SqlValue[], options?: QueryOptions) => {
      if (sql.includes("FROM feed_responses")) {
        headerReads += 1;
        if (headerReads === 1) {
          return {
            ok: false,
            error: { code: ErrorCodes.NETWORK_ERROR, message: "temporary network error", service: "sql" },
          };
        }
        if (headerReads === 2) {
          return {
            ok: false,
            error: { code: ErrorCodes.NODE_BUSY, message: "busy", service: "sql", meta: { status: 503, retryable: true } },
          };
        }
      }
      return responses.query<T>(sql, params, options);
    },
  };

  let ready: (() => void) | undefined;
  const opened = Promise.withResolvers<void>();
  const hooks: FeedHooks = {
    async *subscribe(_subscriptions, options) {
      ready = options?.onReady;
      opened.resolve();
      const stopped = Promise.withResolvers<void>();
      options?.signal?.addEventListener("abort", () => stopped.resolve(), { once: true });
      if (!options?.signal?.aborted) await stopped.promise;
    },
  };

  const abort = new AbortController();
  const delays: number[] = [];
  const warnings: string[] = [];
  const delivered: FeedResponse[] = [];
  const done = Promise.withResolvers<void>();

  const listening = listenFeedResponses({
    responses: reader,
    handoff,
    recipient: "runtime-retry",
    hooks,
    subscription: { space: "owner-space", service: "sql", pathPrefix: "app/feed_responses_agentone" },
    signal: abort.signal,
    retryDelayMs: (attempt) => {
      const delay = 5 + attempt * 5;
      delays.push(delay);
      return delay;
    },
    onWarning: (line) => warnings.push(line),
    deliver: async (item) => {
      delivered.push(item);
      done.resolve();
      return "delivered";
    },
  });

  try {
    await opened.promise;
    ready?.();
    await done.promise;
    expect(headerReads).toBe(3);
    expect(delays).toEqual([5, 10]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("NETWORK_ERROR");
    expect(warnings[1]).toContain("NODE_BUSY");
    expect(delivered.map((r) => r.responseId)).toEqual(["resp-transient-01"]);
  } finally {
    abort.abort();
    await listening;
  }
});

test("fails fast on terminal auth or permission errors without retrying", async () => {
  const responses = database();
  const handoff = database();
  unwrap(await initializeFeedHandoff(handoff));

  let attempts = 0;
  const reader: FeedReadDatabase = {
    query: async () => {
      attempts += 1;
      return {
        ok: false,
        error: { code: ErrorCodes.PERMISSION_DENIED, message: "grant revoked", service: "sql", meta: { status: 403 } },
      };
    },
  };

  let ready: (() => void) | undefined;
  const opened = Promise.withResolvers<void>();
  const hooks: FeedHooks = {
    async *subscribe(_subscriptions, options) {
      ready = options?.onReady;
      opened.resolve();
      const stopped = Promise.withResolvers<void>();
      options?.signal?.addEventListener("abort", () => stopped.resolve(), { once: true });
      if (!options?.signal?.aborted) await stopped.promise;
    },
  };

  const abort = new AbortController();
  let retries = 0;
  const listening = listenFeedResponses({
    responses: reader,
    handoff,
    recipient: "runtime-terminal",
    hooks,
    subscription: { space: "owner-space", service: "sql", pathPrefix: "app/feed_responses_agentone" },
    signal: abort.signal,
    retryDelayMs: () => {
      retries += 1;
      return 5;
    },
    deliver: async () => "delivered",
  });

  await opened.promise;
  ready?.();
  await expect(listening).rejects.toMatchObject({ code: ErrorCodes.PERMISSION_DENIED });
  expect(attempts).toBe(1);
  expect(retries).toBe(0);
});

test("reconnects with backoff after unexpected stream failures and resets after onReady", async () => {
  const output = database();
  const responses = database();
  const handoff = database();
  unwrap(await initializeFeedDatabases({ output, responses }));
  unwrap(await initializeFeedHandoff(handoff));
  unwrap(await publishFeedCard(output, card));
  unwrap(await appendFeedResponse(output, responses, {
    cardId: card.cardId,
    revision: card.revision,
    issuanceId: card.issuanceId,
    responseId: "resp-reconnect-01",
    kind: "answer",
    text: "Delivered after stream reconnect",
    createdAt: card.createdAt,
  }));

  let subscriptions = 0;
  const hooks: FeedHooks = {
    async *subscribe(_subscriptions, options) {
      subscriptions += 1;
      if (subscriptions === 1) {
        throw Object.assign(new Error("transient socket reset"), { code: ErrorCodes.NETWORK_ERROR });
      }
      options?.onReady?.();
      const stopped = Promise.withResolvers<void>();
      options?.signal?.addEventListener("abort", () => stopped.resolve(), { once: true });
      if (!options?.signal?.aborted) await stopped.promise;
    },
  };

  const abort = new AbortController();
  const delays: number[] = [];
  const delivered: string[] = [];
  const done = Promise.withResolvers<void>();

  const listening = listenFeedResponses({
    responses,
    handoff,
    recipient: "runtime-reconnect",
    hooks,
    subscription: { space: "owner-space", service: "sql", pathPrefix: "app/feed_responses_agentone" },
    signal: abort.signal,
    retryDelayMs: (attempt) => {
      const delay = 5 + attempt * 5;
      delays.push(delay);
      return delay;
    },
    deliver: async (item) => {
      delivered.push(item.responseId);
      done.resolve();
      return "delivered";
    },
  });

  try {
    await done.promise;
    expect(subscriptions).toBe(2);
    expect(delays).toEqual([5]);
    expect(delivered).toEqual(["resp-reconnect-01"]);
  } finally {
    abort.abort();
    await listening;
  }
});

test("runs fallback catch-up drain when hook readiness stalls at startup", async () => {
  const output = database();
  const responses = database();
  const handoff = database();
  unwrap(await initializeFeedDatabases({ output, responses }));
  unwrap(await initializeFeedHandoff(handoff));
  unwrap(await publishFeedCard(output, card));
  unwrap(await appendFeedResponse(output, responses, {
    cardId: card.cardId,
    revision: card.revision,
    issuanceId: card.issuanceId,
    responseId: "resp-fallback-01",
    kind: "answer",
    text: "Delivered via degraded-hooks fallback catch-up",
    createdAt: card.createdAt,
  }));

  const hooks: FeedHooks = {
    async *subscribe(_subscriptions, options) {
      // Never calls onReady to simulate degraded hook transport.
      const stopped = Promise.withResolvers<void>();
      options?.signal?.addEventListener("abort", () => stopped.resolve(), { once: true });
      if (!options?.signal?.aborted) await stopped.promise;
    },
  };

  const abort = new AbortController();
  const delivered: string[] = [];
  const done = Promise.withResolvers<void>();

  const listening = listenFeedResponses({
    responses,
    handoff,
    recipient: "runtime-fallback",
    hooks,
    subscription: { space: "owner-space", service: "sql", pathPrefix: "app/feed_responses_agentone" },
    signal: abort.signal,
    fallbackDrainMs: 25,
    deliver: async (item) => {
      delivered.push(item.responseId);
      done.resolve();
      return "delivered";
    },
  });

  try {
    await done.promise;
    expect(delivered).toEqual(["resp-fallback-01"]);
  } finally {
    abort.abort();
    await listening;
  }
});

test("fails fast on non-network TypeError bugs while still retrying fetch network TypeErrors", async () => {
  const responses = database();
  const handoff = database();
  unwrap(await initializeFeedHandoff(handoff));

  let bugSubscriptions = 0;
  const bugHooks: FeedHooks = {
    async *subscribe() {
      bugSubscriptions += 1;
      throw new TypeError("Cannot read properties of undefined (reading 'fetch')");
    },
  };

  const abort = new AbortController();
  let retries = 0;
  const listening = listenFeedResponses({
    responses,
    handoff,
    recipient: "runtime-typeerror-bug",
    hooks: bugHooks,
    subscription: { space: "owner-space", service: "sql", pathPrefix: "app/feed_responses_agentone" },
    signal: abort.signal,
    retryDelayMs: () => {
      retries += 1;
      return 5;
    },
    deliver: async () => "delivered",
  });

  await expect(listening).rejects.toThrow("Cannot read properties of undefined");
  expect(bugSubscriptions).toBe(1);
  expect(retries).toBe(0);

  const output = database();
  const fetchResponses = database();
  const fetchHandoff = database();
  unwrap(await initializeFeedDatabases({ output, responses: fetchResponses }));
  unwrap(await initializeFeedHandoff(fetchHandoff));
  unwrap(await publishFeedCard(output, card));
  unwrap(await appendFeedResponse(output, fetchResponses, {
    cardId: card.cardId,
    revision: card.revision,
    issuanceId: card.issuanceId,
    responseId: "resp-fetch-typeerror-01",
    kind: "answer",
    text: "Delivered after fetch TypeError reconnect",
    createdAt: card.createdAt,
  }));

  let fetchSubscriptions = 0;
  const fetchHooks: FeedHooks = {
    async *subscribe(_subscriptions, options) {
      fetchSubscriptions += 1;
      if (fetchSubscriptions === 1) throw new TypeError("fetch failed");
      options?.onReady?.();
      const stopped = Promise.withResolvers<void>();
      options?.signal?.addEventListener("abort", () => stopped.resolve(), { once: true });
      if (!options?.signal?.aborted) await stopped.promise;
    },
  };
  const fetchAbort = new AbortController();
  const fetchWarnings: string[] = [];
  const delivered: string[] = [];
  const fetchDone = Promise.withResolvers<void>();
  const fetchListening = listenFeedResponses({
    responses: fetchResponses,
    handoff: fetchHandoff,
    recipient: "runtime-typeerror-fetch",
    hooks: fetchHooks,
    subscription: { space: "owner-space", service: "sql", pathPrefix: "app/feed_responses_agentone" },
    signal: fetchAbort.signal,
    retryDelayMs: () => 5,
    onWarning: (line) => fetchWarnings.push(line),
    deliver: async (item) => {
      delivered.push(item.responseId);
      fetchDone.resolve();
      return "delivered";
    },
  });
  try {
    await fetchDone.promise;
    expect(fetchSubscriptions).toBe(2);
    expect(fetchWarnings).toHaveLength(1);
    expect(fetchWarnings[0]).toContain("TypeError");
    expect(delivered).toEqual(["resp-fetch-typeerror-01"]);
  } finally {
    fetchAbort.abort();
    await fetchListening;
  }
});
