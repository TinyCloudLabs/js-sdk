import { afterEach, describe, expect, test } from "bun:test";
import { ErrorCodes } from "../types";
import {
  appendFeedResponse, getFeedHandoff, initializeFeedDatabases,
  initializeFeedHandoff, listenFeedResponses, publishFeedCard,
} from "./index";
import { isTransientFeedListenerError } from "./listener";
import { sqliteHandle, unwrap } from "./sqlite.test-helper";
import type { FeedCard, FeedHooks, FeedListenerOptions, FeedResponse } from "./types";
import type { HookEvent } from "../hooks/types";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });
function database() {
  const fixture = sqliteHandle();
  cleanup.push(fixture.close);
  return fixture.handle;
}

const subscription = { space: "owner-space", service: "sql", pathPrefix: "app/feed_responses_agentone" } as const;
const card: FeedCard = {
  cardId: "card-once", revision: 1, issuanceId: "issuance-once",
  kind: "decision", needsResponse: true, title: "Draft", body: "Create draft only",
  urgency: 1, createdAt: "2026-12-01T12:00:00.000Z",
};

function hooksFixture() {
  const opened = Promise.withResolvers<void>();
  let ready: (() => void) | undefined;
  let subscribes = 0;
  let controller!: ReadableStreamDefaultController<HookEvent>;
  const stream = new ReadableStream<HookEvent>({ start(value) { controller = value; } });
  const hooks: FeedHooks = {
    async *subscribe(_subscriptions, options) {
      subscribes += 1;
      opened.resolve();
      ready = options?.onReady;
      const close = () => { try { controller.close(); } catch { /* already closed */ } };
      options?.signal?.addEventListener("abort", close, { once: true });
      try {
        for await (const event of stream) yield event;
      } finally {
        options?.signal?.removeEventListener("abort", close);
      }
    },
  };
  return {
    hooks, opened: opened.promise, ready: () => ready?.(), subscribes: () => subscribes,
    wake: () => controller.enqueue({
      type: "write", id: "wake-only", space: "owner-space", service: "sql",
      ability: "tinycloud.sql/write", path: subscription.pathPrefix, actor: "owner",
      epoch: "epoch", eventIndex: 1, timestamp: "2026-12-01T12:00:00.000Z",
    }),
  };
}

// No hook stream may be opened on the one-pass path.
const noSubscribe: FeedHooks = {
  // eslint-disable-next-line require-yield
  async *subscribe() { throw new Error("one-pass drain must not subscribe"); },
};

async function fixture() {
  const output = database();
  const responses = database();
  const handoff = database();
  unwrap(await initializeFeedDatabases({ output, responses }));
  unwrap(await initializeFeedHandoff(handoff));
  unwrap(await publishFeedCard(output, card));
  const append = (responseId: string) => appendFeedResponse(output, responses, {
    cardId: card.cardId, revision: card.revision, issuanceId: card.issuanceId,
    responseId, kind: "followup", text: responseId, createdAt: card.createdAt,
  }).then(unwrap);
  return { responses, handoff, append };
}

type Base = Omit<FeedListenerOptions, "deliver" | "signal" | "hooks">;

function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  promise.then(() => { done = true; }, () => { done = true; });
  return new Promise((resolve) => setTimeout(() => resolve(done), 0));
}

describe("isTransientFeedListenerError", () => {
  test("a typed HTTP status decides before a generic network code", () => {
    for (const status of [400, 401, 403, 404]) {
      expect(isTransientFeedListenerError({ code: ErrorCodes.NETWORK_ERROR, message: "refused", service: "hooks", meta: { status } })).toBe(false);
      expect(isTransientFeedListenerError({ code: ErrorCodes.NETWORK_ERROR, status })).toBe(false);
      expect(isTransientFeedListenerError({ code: ErrorCodes.NETWORK_ERROR, statusCode: status })).toBe(false);
    }
    for (const status of [408, 429, 500, 503]) {
      expect(isTransientFeedListenerError({ code: ErrorCodes.NETWORK_ERROR, message: "busy", service: "hooks", meta: { status } })).toBe(true);
    }
    expect(isTransientFeedListenerError({ code: ErrorCodes.NETWORK_ERROR, message: "offline", service: "hooks" })).toBe(true);
    expect(isTransientFeedListenerError({ code: ErrorCodes.NETWORK_ERROR, status: 0, meta: { status: 403 } })).toBe(false);
    expect(isTransientFeedListenerError({ code: ErrorCodes.NETWORK_ERROR, status: 0, statusCode: 503 })).toBe(true);
    expect(isTransientFeedListenerError({ code: ErrorCodes.NETWORK_ERROR, meta: { retryable: false } })).toBe(false);
    expect(isTransientFeedListenerError({ code: "SQL_ERROR", meta: { retryable: true } })).toBe(true);
    expect(isTransientFeedListenerError({ code: "SQL_ERROR" })).toBe(false);
    expect(isTransientFeedListenerError(new TypeError("fetch failed"))).toBe(true);
    expect(isTransientFeedListenerError(new TypeError("x is not a function"))).toBe(false);
  });

  for (const status of [401, 403]) {
    test(`listenFeedResponses fails fast on a hook refusal with HTTP ${status}`, async () => {
      const { responses, handoff } = await fixture();
      let subscribes = 0;
      const warnings: string[] = [];
      const refusal = { code: ErrorCodes.NETWORK_ERROR, message: `Hook ticket refused: ${status}`, service: "hooks", meta: { status } };
      const hooks: FeedHooks = {
        // eslint-disable-next-line require-yield
        async *subscribe() { subscribes += 1; throw refusal; },
      };
      await expect(listenFeedResponses({
        responses, handoff, recipient: "runtime-one", hooks, subscription, once: true,
        signal: new AbortController().signal, retryDelayMs: () => 1,
        onWarning: (line) => warnings.push(line),
        deliver: async () => "delivered",
      })).rejects.toBe(refusal);
      expect(subscribes).toBe(1);
      expect(warnings).toEqual([]);
    });
  }
});

describe("once delivery outcome", () => {
  for (const mode of ["returns unconfirmed", "throws"] as const) {
    test(`a handoff that ${mode} stays unconfirmed, rejects DELIVERY_UNCONFIRMED, and is not retried next run`, async () => {
      const { responses, handoff, append } = await fixture();
      await append("resp-fails");
      const base: Base = { responses, handoff, recipient: "runtime-one", subscription, once: true };
      const transport = hooksFixture();
      const attempts: string[] = [];
      const listening = listenFeedResponses({
        ...base, hooks: transport.hooks, signal: new AbortController().signal,
        deliver: async (item) => {
          attempts.push(item.responseId);
          if (mode === "throws") throw new Error("runtime exited 1");
          return "unconfirmed";
        },
      });
      await transport.opened;
      transport.ready();
      await expect(listening).rejects.toMatchObject({
        code: "DELIVERY_UNCONFIRMED",
        service: "feed",
        message: "Feed delivery unconfirmed for 1 response(s); marked unconfirmed in the handoff ledger and will not be automatically retried.",
      });
      expect(attempts).toEqual(["resp-fails"]);
      expect(unwrap(await getFeedHandoff(handoff, "resp-fails", "runtime-one"))?.state).toBe("unconfirmed");

      // The earlier unconfirmed row is skipped before delivery, so it never counts again.
      await listenFeedResponses({
        ...base, hooks: noSubscribe, noWait: true, signal: new AbortController().signal,
        deliver: async (item) => { attempts.push(item.responseId); return "delivered"; },
      });
      expect(attempts).toEqual(["resp-fails"]);
    });
  }

  test("a cancelled run returns without DELIVERY_UNCONFIRMED", async () => {
    const { responses, handoff, append } = await fixture();
    await append("resp-cancelled");
    const transport = hooksFixture();
    const abort = new AbortController();
    const listening = listenFeedResponses({
      responses, handoff, recipient: "runtime-one", subscription, once: true, hooks: transport.hooks, signal: abort.signal,
      deliver: async () => { abort.abort(); return "unconfirmed"; },
    });
    await transport.opened;
    transport.ready();
    await listening;
    expect(unwrap(await getFeedHandoff(handoff, "resp-cancelled", "runtime-one"))?.state).toBe("unconfirmed");
  });

  test("continuous mode warns with the response ID only and keeps running", async () => {
    const { responses, handoff, append } = await fixture();
    await append("resp-unconfirmed");
    const transport = hooksFixture();
    const abort = new AbortController();
    const warned = Promise.withResolvers<void>();
    const warnings: string[] = [];
    const listening = listenFeedResponses({
      responses, handoff, recipient: "runtime-one", subscription, hooks: transport.hooks, signal: abort.signal,
      onWarning: (line) => { warnings.push(line); warned.resolve(); },
      deliver: async () => "unconfirmed",
    });
    await transport.opened;
    transport.ready();
    await warned.promise;
    expect(await settled(listening)).toBe(false);
    expect(warnings).toEqual([
      "feed watch: delivery unconfirmed for response resp-unconfirmed; it will not be retried automatically",
    ]);
    expect(warnings.join("\n")).not.toContain(card.body);
    abort.abort();
    await listening;
  });
});

describe("once waiting, noWait and timeoutMs", () => {
  test("once without noWait or timeoutMs keeps waiting on zero unread responses until one arrives", async () => {
    const { responses, handoff, append } = await fixture();
    const transport = hooksFixture();
    const delivered: string[] = [];
    let wakes = 0;
    const firstDrain = Promise.withResolvers<void>();
    const listening = listenFeedResponses({
      responses, handoff, recipient: "runtime-one", subscription, once: true, hooks: transport.hooks,
      signal: new AbortController().signal,
      onWake: () => { if (++wakes === 1) firstDrain.resolve(); },
      deliver: async (item) => { delivered.push(item.responseId); return "delivered"; },
    });
    await transport.opened;
    transport.ready();
    await firstDrain.promise;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(await settled(listening)).toBe(false);
    expect(delivered).toEqual([]);

    await append("resp-arrives-later");
    transport.wake();
    await listening;
    expect(delivered).toEqual(["resp-arrives-later"]);
  });

  test("noWait returns on zero unread rows, skips delivered rows, delivers unread rows, and rejects unconfirmed", async () => {
    const { responses, handoff, append } = await fixture();
    const base: Base = { responses, handoff, recipient: "runtime-one", subscription, once: true, noWait: true };
    const delivered: string[] = [];
    let wakes = 0;
    const run = (result: "delivered" | "unconfirmed" = "delivered") => listenFeedResponses({
      ...base, hooks: noSubscribe, signal: new AbortController().signal,
      onWake: () => { wakes += 1; },
      deliver: async (item) => { delivered.push(item.responseId); return result; },
    });

    await run();
    expect(delivered).toEqual([]);
    expect(wakes).toBe(1);

    await append("resp-one");
    await append("resp-two");
    await run();
    expect(delivered).toEqual(["resp-one", "resp-two"]);

    await run();
    expect(delivered).toEqual(["resp-one", "resp-two"]);

    await append("resp-three");
    await expect(run("unconfirmed")).rejects.toMatchObject({ code: "DELIVERY_UNCONFIRMED" });
    expect(delivered).toEqual(["resp-one", "resp-two", "resp-three"]);
    expect(unwrap(await getFeedHandoff(handoff, "resp-three", "runtime-one"))?.state).toBe("unconfirmed");
  });

  test("timeoutMs 0 runs the same single pass without subscribing", async () => {
    const { responses, handoff, append } = await fixture();
    await append("resp-zero-timeout");
    const delivered: string[] = [];
    await listenFeedResponses({
      responses, handoff, recipient: "runtime-one", subscription, once: true, timeoutMs: 0, hooks: noSubscribe,
      signal: new AbortController().signal,
      deliver: async (item) => { delivered.push(item.responseId); return "delivered"; },
    });
    expect(delivered).toEqual(["resp-zero-timeout"]);
  });

  test("timeoutMs returns cleanly when nothing arrives and early when a response arrives first", async () => {
    const { responses, handoff, append } = await fixture();
    const quiet = hooksFixture();
    const started = Date.now();
    const waiting = listenFeedResponses({
      responses, handoff, recipient: "runtime-one", subscription, once: true, timeoutMs: 60, hooks: quiet.hooks,
      signal: new AbortController().signal,
      deliver: async () => "delivered",
    });
    await quiet.opened;
    quiet.ready();
    await waiting;
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);

    const busy = hooksFixture();
    const delivered: string[] = [];
    const early = Date.now();
    const listening = listenFeedResponses({
      responses, handoff, recipient: "runtime-one", subscription, once: true, timeoutMs: 30_000, hooks: busy.hooks,
      signal: new AbortController().signal,
      deliver: async (item) => { delivered.push(item.responseId); return "delivered"; },
    });
    await busy.opened;
    await append("resp-before-timeout");
    busy.ready();
    await listening;
    expect(delivered).toEqual(["resp-before-timeout"]);
    expect(Date.now() - early).toBeLessThan(10_000);
  });

  for (const outcome of ["delivered", "unconfirmed"] as const) {
    test(`a timeout lets an in-progress handoff finish (${outcome})`, async () => {
      const { responses, handoff, append } = await fixture();
      await append("resp-in-flight");
      const transport = hooksFixture();
      const parent = new AbortController();
      const entered = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      let deliverySignalAborted: boolean | undefined;
      const listening = listenFeedResponses({
        responses, handoff, recipient: "runtime-one", subscription, once: true, timeoutMs: 20, hooks: transport.hooks,
        signal: parent.signal,
        deliver: async () => {
          entered.resolve();
          await release.promise;
          deliverySignalAborted = parent.signal.aborted;
          return outcome;
        },
      });
      await transport.opened;
      transport.ready();
      await entered.promise;
      await new Promise((resolve) => setTimeout(resolve, 50));
      release.resolve();
      if (outcome === "delivered") {
        await listening;
      } else {
        await expect(listening).rejects.toMatchObject({ code: "DELIVERY_UNCONFIRMED" });
      }
      expect(deliverySignalAborted).toBe(false);
      expect(unwrap(await getFeedHandoff(handoff, "resp-in-flight", "runtime-one"))?.state).toBe(outcome);
    });
  }

  test("rejects noWait without once and invalid timeouts", async () => {
    const { responses, handoff } = await fixture();
    const base = {
      responses, handoff, recipient: "runtime-one", subscription, hooks: noSubscribe,
      signal: new AbortController().signal, deliver: async (_: FeedResponse) => "delivered" as const,
    };
    await expect(listenFeedResponses({ ...base, noWait: true })).rejects.toThrow("Feed noWait requires once");
    for (const timeoutMs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(listenFeedResponses({ ...base, once: true, timeoutMs })).rejects.toThrow("Feed timeoutMs must be a non-negative finite number");
    }
  });
});
