import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FeedCard, FeedDatabase, FeedHooks, FeedResponse } from "@tinycloud/sdk-services/feed";
import { appendFeedResponse, initializeFeedDatabases, publishFeedCard } from "@tinycloud/sdk-services/feed";
import { sqliteHandle, unwrap } from "../../../sdk-services/src/feed/sqlite.test-helper";
import { projectCourierNotice } from "@tinycloud/courier";
import { CLIError } from "../output/errors.js";
import { resolveActiveWatchSources, runWatchCoordinator } from "./coordinator.js";
import { openWatchLedger } from "./ledger.js";
import {
  AUTH_SOON_MS,
  AUTH_URGENT_MS,
  buildAuthWarningFeedCard,
  classifyExpiryBucket,
  createAuthWatchSource,
  inspectLocalAuthCredentials,
} from "./sources/auth.js";
import { createCourierWatchSource, resolveCourierHomeDir } from "./sources/courier.js";
import { createFeedWatchSource } from "./sources/feed.js";
import { makeWatchEnvelope, parseWatchSources, type WatchEventEnvelope, type WatchSource } from "./types.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix = "tc2205-watch-sources-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("watch source parsing, auto-inclusion, and fail-fast preflight", () => {
  test("parses --sources CSV cleanly and rejects unknown or empty values", () => {
    expect(parseWatchSources("feed,courier,auth,feed")).toEqual(["feed", "courier", "auth"]);
    expect(parseWatchSources(" AUTH , Feed ")).toEqual(["auth", "feed"]);
    for (const bad of ["", " , ", "feed,unknown", "secrets"]) {
      expect(() => parseWatchSources(bad)).toThrow(CLIError);
    }
  });

  test("auto-includes configured sources when --sources is omitted and fails fast when explicit source is unconfigured", async () => {
    const feedUnconfigured: WatchSource = {
      name: "feed",
      preflight: async () => ({ configured: false, reason: "Feed source requires --agent <token>" }),
      start: async () => {},
    };
    const courierConfigured: WatchSource = {
      name: "courier",
      preflight: async () => ({ configured: true, summary: "courier" }),
      start: async () => {},
    };
    const authConfigured: WatchSource = {
      name: "auth",
      preflight: async () => ({ configured: true, summary: "auth" }),
      start: async () => {},
    };

    const auto = await resolveActiveWatchSources({
      sources: [feedUnconfigured, courierConfigured, authConfigured],
    });
    expect(auto.active.map((s) => s.name)).toEqual(["courier", "auth"]);
    expect(auto.summaries).toEqual(["courier", "auth"]);

    // Explicitly requesting an unconfigured source fails fast with INVALID_INPUT
    await expect(
      resolveActiveWatchSources({
        sources: [feedUnconfigured, courierConfigured, authConfigured],
        requested: ["feed", "auth"],
      }),
    ).rejects.toThrow(/requires --agent/);
  });

  test("stamps non-spoofable top-level source and isolates single-source failures without crashing sibling sources", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch.sqlite"), { stopAt: dir });
    try {
      const delivered: WatchEventEnvelope[] = [];
      const warnings: string[] = [];

      const crashingSource: WatchSource = {
        name: "feed",
        preflight: async () => ({ configured: true, summary: "feed(writer)" }),
        start: async () => {
          throw Object.assign(new Error("transient feed boom"), { code: "NETWORK_ERROR" });
        },
      };
      const healthySource: WatchSource = {
        name: "auth",
        preflight: async () => ({ configured: true, summary: "auth" }),
        start: async (ctx) => {
          // Even if data includes a misleading `source` field, top-level envelope.source is producer-stamped
          await ctx.emit({
            id: "auth:test:1",
            type: "auth.session_expiring",
            data: { source: "spoofed", domain: "session", bucket: "expiring_soon" },
          });
          // Duplicate emission with same event id must be deduplicated by ledger
          const dup = await ctx.emit({
            id: "auth:test:1",
            type: "auth.session_expiring",
            data: { domain: "session", bucket: "expiring_soon" },
          });
          expect(dup).toBe("already_handled");
        },
      };

      const controller = new AbortController();
      await runWatchCoordinator({
        profile: "agent-p",
        recipient: "r1",
        sources: [crashingSource, healthySource],
        ledger,
        sink: async (env) => {
          delivered.push(env);
          return "delivered";
        },
        once: true,
        signal: controller.signal,
        onWarning: (line) => warnings.push(line),
      });

      expect(warnings[0]).toBe("Watching sources: feed(writer), auth");
      expect(warnings.some((w) => w.includes("watch [feed]: stopped (NETWORK_ERROR)"))).toBe(true);
      expect(delivered).toHaveLength(1);
      expect(delivered[0]?.schemaVersion).toBe(1);
      expect(delivered[0]?.source).toBe("auth");
      expect(delivered[0]?.profile).toBe("agent-p");
    } finally {
      ledger.close();
    }
  });
});

describe("courier watch source metadata allowlist and trust-domain isolation", () => {
  test("projectCourierNotice strips bodies/secrets and maps kinds to strict metadata events", () => {
    const msg = projectCourierNotice({
      kind: "new-message",
      peer: "alice",
      threadId: "t-123",
      count: "2",
      eventId: "ev-7",
      detail: "internal-detail-must-not-appear",
    });
    expect(msg).toEqual({
      type: "courier.message",
      kind: "new-message",
      peer: "alice",
      thread: "t-123",
      count: 2,
      eventId: "ev-7",
    });
    expect(JSON.stringify(msg)).not.toContain("internal-detail-must-not-appear");

    const approval = projectCourierNotice({
      kind: "new-approval",
      peer: "bob",
      threadId: "t-999",
      count: "1",
      eventId: "ev-3",
      detail: "approval-detail",
    });
    expect(approval.type).toBe("courier.approval");
    expect(approval.kind).toBe("new-approval");
    expect(approval.thread).toBe("t-999");

    const notice = projectCourierNotice({
      kind: "paused",
      peer: "bob",
      threadId: "t-999",
      repeats: "3",
      eventId: "ev-4",
      detail: "paused-detail",
    });
    expect(notice.type).toBe("courier.notice");
    expect(notice.count).toBe(3);
  });

  test("preflights COURIER_HOME independently of TC_HOME and emits strict metadata only", async () => {
    const dir = makeTempDir();
    const courierHome = join(dir, "courier-home");
    mkdirSync(courierHome, { mode: 0o700 });

    const unconfigured = createCourierWatchSource({ courierHome });
    expect((await unconfigured.preflight()).configured).toBe(false);

    writeFileSync(join(courierHome, "profile.json"), JSON.stringify({ handle: "alice" }), { mode: 0o600 });
    expect(resolveCourierHomeDir(undefined, { COURIER_HOME: courierHome, HOME: "/unused" })).toBe(courierHome);

    const emitted: WatchEventEnvelope[] = [];
    const warnings: string[] = [];
    const ledger = await openWatchLedger(join(dir, "watch.sqlite"), { stopAt: dir });
    try {
      const source = createCourierWatchSource({
        courierHome,
        watchCourierImpl: async (opts) => {
          expect(opts.courierHome).toBe(courierHome);
          opts.onWarning?.("watch [courier]: error (bob\x1b[31m\nfake)");
          await opts.onEvent({
            type: "courier.message",
            kind: "new-message",
            peer: "alice",
            thread: "thread-01",
            count: 1,
            eventId: "message:11",
          });
        },
      });
      expect(await source.preflight()).toEqual({ configured: true, summary: "courier" });

      await runWatchCoordinator({
        profile: "agent-p",
        recipient: "r1",
        sources: [source],
        ledger,
        sink: async (env) => {
          emitted.push(env);
          return "delivered";
        },
        once: true,
        signal: new AbortController().signal,
        onWarning: (line) => warnings.push(line),
      });

      expect(emitted).toHaveLength(1);
      expect(emitted[0]?.source).toBe("courier");
      expect(emitted[0]?.type).toBe("courier.message");
      expect(emitted[0]?.id).toBe("courier:alice:thread-01:message:11");
      expect(emitted[0]?.data).toEqual({
        kind: "new-message",
        peer: "alice",
        thread: "thread-01",
        count: 1,
        eventId: "message:11",
      });
      const courierWarning = warnings.find((w) => w.includes("watch [courier]: error"));
      expect(courierWarning).toBeDefined();
      expect(courierWarning).not.toContain("\x1b");
      expect(courierWarning).not.toContain("\n");
      expect(courierWarning).toContain("\\u{1b}");
    } finally {
      ledger.close();
    }
  });
});

describe("auth expiry monitor milestones, deduplication, and 24h Feed warning card", () => {
  test("classifies 24h, 2h, and expired milestones and skips 24h when initial lifetime < 24h", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    // > 24h remaining -> null
    expect(classifyExpiryBucket(now + AUTH_SOON_MS + 60_000, now, 7 * 24 * 3600_000)).toBeNull();
    // <= 24h remaining on 7d credential -> expiring_soon
    expect(classifyExpiryBucket(now + 12 * 3600_000, now, 7 * 24 * 3600_000)).toBe("expiring_soon");
    // <= 24h remaining on short 6h credential -> skip 24h bucket!
    expect(classifyExpiryBucket(now + 4 * 3600_000, now, 6 * 3600_000)).toBeNull();
    // <= 2h remaining on short 6h credential -> expiring_urgent still fires
    expect(classifyExpiryBucket(now + AUTH_URGENT_MS - 1000, now, 6 * 3600_000)).toBe("expiring_urgent");
    // <= 0 -> expired
    expect(classifyExpiryBucket(now, now, 6 * 3600_000)).toBe("expired");
    expect(classifyExpiryBucket(now - 5000, now, null)).toBe("expired");
  });

  test("emits 24h -> 2h -> expired milestones once each and publishes ONE metadata-only 24h Feed warning card", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch.sqlite"), { stopAt: dir });
    const publishedCards: FeedCard[] = [];
    const emitted: WatchEventEnvelope[] = [];
    const warnings: string[] = [];

    const expiresAtMs = Date.parse("2026-12-02T12:00:00Z");
    const sevenDaysMs = 7 * 24 * 3600_000;
    let currentNow = expiresAtMs - 18 * 3600_000; // 18h left -> expiring_soon

    const fakeOutputDb = {} as FeedDatabase;

    const runPoll = async () => {
      const source = createAuthWatchSource({
        profile: "agent-alpha",
        ledger,
        now: () => currentNow,
        profileExistsImpl: async () => true,
        loadCredentialsImpl: async () => [
          {
            domain: "session",
            credentialId: "session",
            expiresAtMs,
            initialLifetimeMs: sevenDaysMs,
          },
        ],
        resolveFeedOutput: async () => fakeOutputDb,
        publishCardImpl: async (_db, card) => {
          publishedCards.push(card);
          return { ok: true as const, data: card };
        },
      });
      await runWatchCoordinator({
        profile: "agent-alpha",
        recipient: "r1",
        sources: [source],
        ledger,
        sink: async (env) => {
          emitted.push(env);
          return "delivered";
        },
        once: true,
        signal: new AbortController().signal,
        onWarning: (line) => warnings.push(line),
      });
    };

    try {
      // Poll 1: 18h left -> emits 24h sink event + publishes 1 information Feed card
      await runPoll();
      // Poll 2: 10h left -> same 24h milestone, fully deduplicated (0 new events, 0 new cards)
      currentNow = expiresAtMs - 10 * 3600_000;
      await runPoll();
      expect(emitted).toHaveLength(1);
      expect(emitted[0]?.type).toBe("auth.session_expiring");
      expect(emitted[0]?.data.bucket).toBe("expiring_soon");
      expect(emitted[0]?.data.reauthCommand).toContain("--profile 'agent-alpha' auth login");
      expect(publishedCards).toHaveLength(1);
      expect(publishedCards[0]?.kind).toBe("information");
      expect(publishedCards[0]?.needsResponse).toBe(false);
      expect(JSON.stringify(publishedCards[0])).not.toMatch(/privateKey|jwk|ucan|bearer/i);

      // Poll 3: 1h left -> emits 2h urgent event, NO second Feed card
      currentNow = expiresAtMs - 3600_000;
      await runPoll();
      expect(emitted).toHaveLength(2);
      expect(emitted[1]?.type).toBe("auth.session_expiring");
      expect(emitted[1]?.data.bucket).toBe("expiring_urgent");
      expect(publishedCards).toHaveLength(1);

      // Poll 4: past expiry -> emits terminal expired event
      currentNow = expiresAtMs + 60_000;
      await runPoll();
      expect(emitted).toHaveLength(3);
      expect(emitted[2]?.type).toBe("auth.session_expired");
      expect(emitted[2]?.data.bucket).toBe("expired");
      expect(publishedCards).toHaveLength(1);

      // Poll 5: still expired -> deduplicated
      currentNow = expiresAtMs + 3600_000;
      await runPoll();
      expect(emitted).toHaveLength(3);
    } finally {
      ledger.close();
    }
  });

  test("degrades cleanly when 24h Feed warning card publish is denied or unavailable", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch.sqlite"), { stopAt: dir });
    const warnings: string[] = [];
    const emitted: WatchEventEnvelope[] = [];
    const expiresAtMs = Date.parse("2026-12-02T12:00:00Z");

    try {
      const source = createAuthWatchSource({
        profile: "agent-beta",
        ledger,
        now: () => expiresAtMs - 12 * 3600_000,
        profileExistsImpl: async () => true,
        loadCredentialsImpl: async () => [
          {
            domain: "delegation",
            credentialId: "bafy-deleg-01",
            cid: "bafy-deleg-01",
            expiresAtMs,
            initialLifetimeMs: 7 * 24 * 3600_000,
          },
        ],
        resolveFeedOutput: async () => ({} as FeedDatabase),
        publishCardImpl: async () => ({
          ok: false as const,
          error: { code: "PERMISSION_DENIED", message: "denied", retryable: false },
        }),
      });

      await runWatchCoordinator({
        profile: "agent-beta",
        recipient: "r1",
        sources: [source],
        ledger,
        sink: async (env) => {
          emitted.push(env);
          return "delivered";
        },
        once: true,
        signal: new AbortController().signal,
        onWarning: (line) => warnings.push(line),
      });

      // Sink event still delivered; Feed card failure degrades cleanly with metadata-only warning
      expect(emitted).toHaveLength(1);
      expect(emitted[0]?.type).toBe("auth.delegation_expiring");
      expect(emitted[0]?.data.cid).toBe("bafy-deleg-01");
      expect(warnings.some((w) => w.includes("skipped 24h feed warning card (PERMISSION_DENIED)"))).toBe(true);
    } finally {
      ledger.close();
    }
  });

  test("inspectLocalAuthCredentials skips remote PERMISSION_DENIED gracefully", async () => {
    const warnings: string[] = [];
    const records = await inspectLocalAuthCredentials("nonexistent-profile-for-unit-test", {
      nowMs: Date.parse("2026-12-01T12:00:00Z"),
      queryRemoteDelegations: async () => {
        throw Object.assign(new Error("forbidden"), { code: "PERMISSION_DENIED" });
      },
      onWarning: (line) => warnings.push(line),
    });
    expect(records).toEqual([]);
    expect(warnings).toEqual([]);
  });

  test("buildAuthWarningFeedCard builds deterministic metadata-only information card", () => {
    const sessionCard = buildAuthWarningFeedCard(
      {
        domain: "session",
        profile: "agent-a",
        expiresAt: "2026-12-02T12:00:00.000Z",
        remainingSec: 36000,
        bucket: "expiring_soon",
        reauthCommand: "tinycloud --profile agent-a auth login",
      },
      "2026-12-01T12:00:00.000Z",
    );
    expect(sessionCard.kind).toBe("information");
    expect(sessionCard.needsResponse).toBe(false);
    expect(sessionCard.body).toContain("Renew with: `tinycloud --profile agent-a auth login`");

    const delegationCard = buildAuthWarningFeedCard(
      {
        domain: "delegation",
        profile: "agent-a",
        cid: "bafy-deleg-01",
        expiresAt: "2026-12-02T12:00:00.000Z",
        remainingSec: 36000,
        bucket: "expiring_soon",
        reauthCommand: "tinycloud --profile agent-a auth grants list",
      },
      "2026-12-01T12:00:00.000Z",
    );
    expect(delegationCard.kind).toBe("information");
    expect(delegationCard.needsResponse).toBe(false);
    expect(delegationCard.body).toContain("Inspect with: `tinycloud --profile agent-a auth grants list`");
    expect(delegationCard.body).not.toContain("Renew with:");
  });

  test("shell-quotes profile names containing quotes or metacharacters in reauthCommand", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch.sqlite"), { stopAt: dir });
    const emitted: WatchEventEnvelope[] = [];
    const expiresAtMs = Date.parse("2026-12-02T12:00:00Z");
    try {
      const source = createAuthWatchSource({
        profile: "odd'profile;rm -rf /",
        ledger,
        now: () => expiresAtMs - 12 * 3600_000,
        profileExistsImpl: async () => true,
        loadCredentialsImpl: async () => [
          {
            domain: "session",
            credentialId: "session",
            expiresAtMs,
            initialLifetimeMs: 7 * 24 * 3600_000,
          },
        ],
      });
      await runWatchCoordinator({
        profile: "odd'profile;rm -rf /",
        recipient: "r1",
        sources: [source],
        ledger,
        sink: async (env) => {
          emitted.push(env);
          return "delivered";
        },
        once: true,
        signal: new AbortController().signal,
        onWarning: () => {},
      });
      expect(emitted).toHaveLength(1);
      expect(emitted[0]?.data.reauthCommand).toContain("--profile 'odd'\\''profile;rm -rf /' auth login");
    } finally {
      ledger.close();
    }
  });
});

describe("feed watch source adapter with legacy import, auto-ack, and card.md", () => {
  test("skips legacy-imported responses, delivers new responses, runs auto-ack only on delivered, and emits card_md_changed", async () => {
    const dir = makeTempDir();
    const legacyPath = join(dir, "feed-writer.sqlite");
    const legacyDb = new Database(legacyPath);
    try {
      legacyDb.exec(`
        CREATE TABLE feed_handoffs (
          response_id TEXT NOT NULL,
          recipient TEXT NOT NULL,
          response_json TEXT NOT NULL,
          state TEXT NOT NULL,
          PRIMARY KEY (response_id, recipient)
        );
      `);
      legacyDb
        .prepare("INSERT INTO feed_handoffs (response_id, recipient, response_json, state) VALUES (?, ?, ?, ?)")
        .run("resp-old-1", "r1", "{}", "delivered");
    } finally {
      legacyDb.close();
    }

    const ledger = await openWatchLedger(join(dir, "watch-r1.sqlite"), { stopAt: dir });
    const delivered: WatchEventEnvelope[] = [];
    const acked: string[] = [];

    const oldResponse: FeedResponse = {
      responseId: "resp-old-1",
      sequence: 1,
      cardId: "card-1",
      revision: 1,
      issuanceId: "iss-1",
      kind: "answer",
      choiceId: "yes",
      createdAt: "2026-12-01T10:00:00Z",
    };
    const newResponse: FeedResponse = {
      responseId: "resp-new-2",
      sequence: 2,
      cardId: "card-2",
      revision: 1,
      issuanceId: "iss-2",
      kind: "answer",
      choiceId: "approve",
      createdAt: "2026-12-01T11:00:00Z",
    };

    try {
      const source = createFeedWatchSource({
        profileDir: dir,
        agent: "writer",
        autoAck: true,
        ledger,
        legacyLedgerPath: legacyPath,
        resolveContext: async () => ({
          space: "space-01",
          resources: {
            outputResource: "xyz.tinycloud.tinychat/feed/feed_output_writer",
            responseResource: "xyz.tinycloud.tinychat/feed/feed_responses_writer",
          },
          output: {} as FeedDatabase,
          responses: {} as FeedDatabase,
          hooks: {} as never,
        }),
        cardMdImpl: async () => ({
          cardMd: { version: "v2" },
          changed: { version: "v2", text: "Updated card instructions" },
        }),
        autoAckImpl: async (_db, _recipient, response) => {
          acked.push(response.responseId);
          return { status: "acknowledged" as const, handlingId: `auto-ack:r1:${response.responseId}` };
        },
        listenImpl: async (opts) => {
          await opts.onWake?.();
          await opts.deliver(oldResponse);
          await opts.deliver(newResponse);
        },
      });

      await runWatchCoordinator({
        profile: "agent-p",
        recipient: "r1",
        sources: [source],
        ledger,
        sink: async (env) => {
          delivered.push(env);
          return "delivered";
        },
        once: true,
        signal: new AbortController().signal,
        onWarning: () => {},
      });

      // Only card_md_changed and resp-new-2 delivered; resp-old-1 skipped due to legacy import
      expect(delivered.map((e) => e.id)).toEqual([
        "feed:writer:card-md:v2",
        "feed:writer:resp-new-2",
      ]);
      expect(delivered[0]?.type).toBe("feed.card_md_changed");
      expect(delivered[1]?.type).toBe("feed.response");
      expect(acked).toEqual(["resp-new-2"]);
      expect(ledger.getCursor("feed", "writer")).toBe("2");
    } finally {
      ledger.close();
    }
  });
});

describe("unified watch --once with the real feed listener", () => {
  const card: FeedCard = {
    cardId: "card-watch-once", revision: 1, issuanceId: "issuance-watch-once",
    kind: "decision", needsResponse: true, title: "Draft", body: "Create draft only",
    urgency: 1, createdAt: "2026-12-01T12:00:00.000Z",
  };
  // A unified --once pass reads unread responses without opening a hook stream.
  const noSubscribe: FeedHooks = {
    // eslint-disable-next-line require-yield
    async *subscribe() { throw new Error("watch --once must not subscribe"); },
  };
  const closers: Array<() => void> = [];
  afterEach(() => { for (const close of closers.splice(0).reverse()) close(); });

  async function feedFixture() {
    const out = sqliteHandle();
    const resp = sqliteHandle();
    closers.push(out.close, resp.close);
    unwrap(await initializeFeedDatabases({ output: out.handle, responses: resp.handle }));
    unwrap(await publishFeedCard(out.handle, card));
    const append = async (responseId: string) => unwrap(await appendFeedResponse(out.handle, resp.handle, {
      cardId: card.cardId, revision: card.revision, issuanceId: card.issuanceId,
      responseId, kind: "followup", text: "synthetic", createdAt: card.createdAt,
    }));
    return { output: out.handle, responses: resp.handle, append };
  }

  function feedSource(
    dir: string,
    ledger: Awaited<ReturnType<typeof openWatchLedger>>,
    output: FeedDatabase,
    responses: FeedDatabase,
    hooks: FeedHooks = noSubscribe,
  ) {
    return createFeedWatchSource({
      profileDir: dir,
      agent: "writer",
      ledger,
      legacyLedgerPath: join(dir, "no-legacy.sqlite"),
      resolveContext: async () => ({
        space: "space-01",
        resources: {
          outputResource: "xyz.tinycloud.tinychat/feed/feed_output_writer",
          responseResource: "xyz.tinycloud.tinychat/feed/feed_responses_writer",
        },
        output,
        responses,
        hooks: hooks as never,
      }),
      cardMdImpl: async () => ({ cardMd: { version: "v1" } }) as never,
    });
  }

  const idleSource = (name: "auth" | "courier"): WatchSource => ({
    name,
    preflight: async () => ({ configured: true }),
    start: async () => {},
  });

  test("exits cleanly on zero rows and on already-delivered rows, delivers unread rows, and never re-delivers", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch-r1.sqlite"), { stopAt: dir });
    const { output, responses, append } = await feedFixture();
    const delivered: string[] = [];
    const run = (sink: "delivered" | "unconfirmed" = "delivered") => runWatchCoordinator({
      profile: "agent-p",
      recipient: "r1",
      sources: [feedSource(dir, ledger, output, responses)],
      ledger,
      sink: async (env) => { delivered.push(env.id); return sink; },
      once: true,
      signal: new AbortController().signal,
      onWarning: () => {},
    });
    try {
      await run();
      expect(delivered).toEqual([]);

      await append("resp-one");
      await append("resp-two");
      await run();
      expect(delivered).toEqual(["feed:writer:resp-one", "feed:writer:resp-two"]);

      await run();
      expect(delivered).toEqual(["feed:writer:resp-one", "feed:writer:resp-two"]);

      await append("resp-three");
      let caught: unknown;
      try { await run("unconfirmed"); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(CLIError);
      expect(caught).toMatchObject({ code: "DELIVERY_UNCONFIRMED", exitCode: 1 });
      expect((caught as Error).message).not.toContain("[object Object]");
      expect(ledger.getEventState("r1", "feed:writer:resp-three")).toBe("unconfirmed");

      await run();
      expect(delivered).toEqual(["feed:writer:resp-one", "feed:writer:resp-two", "feed:writer:resp-three"]);
    } finally {
      ledger.close();
    }
  });

  test("exits non-zero on an unconfirmed feed event even when sibling sources succeed", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch-r1.sqlite"), { stopAt: dir });
    const { output, responses, append } = await feedFixture();
    await append("resp-unconfirmed");
    const warnings: string[] = [];
    try {
      let caught: unknown;
      try {
        await runWatchCoordinator({
          profile: "agent-p",
          recipient: "r1",
          sources: [feedSource(dir, ledger, output, responses), idleSource("auth")],
          ledger,
          sink: async () => { throw new Error("runner exited 1"); },
          once: true,
          signal: new AbortController().signal,
          onWarning: (line) => warnings.push(line),
        });
      } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(CLIError);
      expect(caught).toMatchObject({ code: "DELIVERY_UNCONFIRMED", exitCode: 1 });
      expect(ledger.getEventState("r1", "feed:writer:resp-unconfirmed")).toBe("unconfirmed");
      expect(warnings.join("\n")).not.toContain("synthetic");
    } finally {
      ledger.close();
    }
  });

  test("fails fast with PERMISSION_DENIED when the response hook is refused with HTTP 403", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch-r1.sqlite"), { stopAt: dir });
    const { output, responses } = await feedFixture();
    let subscribes = 0;
    const warnings: string[] = [];
    const refusedHooks: FeedHooks = {
      // eslint-disable-next-line require-yield
      async *subscribe() {
        subscribes += 1;
        throw { code: "NETWORK_ERROR", message: "Hook ticket refused: 403 Forbidden", service: "hooks", meta: { status: 403 } };
      },
    };
    try {
      let caught: unknown;
      try {
        await runWatchCoordinator({
          profile: "agent-p",
          recipient: "r1",
          sources: [feedSource(dir, ledger, output, responses, refusedHooks)],
          ledger,
          sink: async () => "delivered",
          once: false,
          signal: new AbortController().signal,
          onWarning: (line) => warnings.push(line),
        });
      } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(CLIError);
      expect(caught).toMatchObject({ code: "PERMISSION_DENIED", exitCode: 5 });
      expect((caught as Error).message).toBe("Hook ticket refused: 403 Forbidden");
      expect(subscribes).toBe(1);
      expect(warnings.some((line) => line.includes("reconnecting"))).toBe(false);
    } finally {
      ledger.close();
    }
  });

  test("a refused response read in --once fails fast with its real code instead of an object string", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch-r1.sqlite"), { stopAt: dir });
    const { output } = await feedFixture();
    let reads = 0;
    const refused = {
      query: async () => {
        reads += 1;
        return { ok: false, error: { code: "SQL_PERMISSION_DENIED", message: "403 Forbidden", service: "sql", meta: { status: 403 } } };
      },
    } as unknown as FeedDatabase;
    try {
      let caught: unknown;
      try {
        await runWatchCoordinator({
          profile: "agent-p",
          recipient: "r1",
          sources: [feedSource(dir, ledger, output, refused)],
          ledger,
          sink: async () => "delivered",
          once: true,
          signal: new AbortController().signal,
          onWarning: () => {},
        });
      } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(CLIError);
      expect(caught).toMatchObject({ code: "SQL_PERMISSION_DENIED", message: "Could not read feed response delivery headers" });
      expect(reads).toBe(1);
    } finally {
      ledger.close();
    }
  });

  test("timeoutMs 0 runs one full catch-up pass with the real feed listener instead of stopping at 0ms", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch-r1.sqlite"), { stopAt: dir });
    const { output, responses, append } = await feedFixture();
    const delivered: string[] = [];
    const run = (sink: "delivered" | "unconfirmed" = "delivered") => runWatchCoordinator({
      profile: "agent-p",
      recipient: "r1",
      sources: [feedSource(dir, ledger, output, responses)],
      ledger,
      sink: async (env) => { delivered.push(env.id); return sink; },
      once: false,
      timeoutMs: 0,
      signal: new AbortController().signal,
      onWarning: () => {},
    });
    try {
      await run();
      expect(delivered).toEqual([]);

      await append("resp-zero");
      await run();
      expect(delivered).toEqual(["feed:writer:resp-zero"]);
      expect(ledger.getEventState("r1", "feed:writer:resp-zero")).toBe("delivered");

      await append("resp-zero-unconfirmed");
      let caught: unknown;
      try { await run("unconfirmed"); } catch (error) { caught = error; }
      expect(caught).toBeInstanceOf(CLIError);
      expect(caught).toMatchObject({ code: "DELIVERY_UNCONFIRMED", exitCode: 1 });
      expect(ledger.getEventState("r1", "feed:writer:resp-zero-unconfirmed")).toBe("unconfirmed");
      expect(delivered).toEqual(["feed:writer:resp-zero", "feed:writer:resp-zero-unconfirmed"]);
    } finally {
      ledger.close();
    }
  });

  test("timeoutMs stops continuous sources and returns without error", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch-r1.sqlite"), { stopAt: dir });
    let stoppedBy: boolean | undefined;
    const waiting: WatchSource = {
      name: "courier",
      preflight: async () => ({ configured: true }),
      start: (ctx) => new Promise<void>((done) => {
        ctx.signal.addEventListener("abort", () => { stoppedBy = true; done(); }, { once: true });
      }),
    };
    const parent = new AbortController();
    try {
      const started = Date.now();
      await runWatchCoordinator({
        profile: "agent-p",
        recipient: "r1",
        sources: [waiting],
        ledger,
        sink: async () => "delivered",
        once: false,
        timeoutMs: 40,
        signal: parent.signal,
        onWarning: () => {},
      });
      expect(stoppedBy).toBe(true);
      expect(parent.signal.aborted).toBe(false);
      expect(Date.now() - started).toBeGreaterThanOrEqual(30);
    } finally {
      ledger.close();
    }
  });
});

describe("makeWatchEnvelope invariants", () => {
  test("always stamps schemaVersion=1, source, and profile", () => {
    const env = makeWatchEnvelope({
      source: "courier",
      profile: "p1",
      event: {
        id: "courier:alice:t1:message:1",
        type: "courier.message",
        occurredAt: "2026-12-01T12:00:00Z",
        data: { kind: "message", peer: "alice", thread: "t1", count: 1, eventId: "message:1" },
      },
    });
    expect(env).toEqual({
      schemaVersion: 1,
      id: "courier:alice:t1:message:1",
      source: "courier",
      type: "courier.message",
      occurredAt: "2026-12-01T12:00:00Z",
      profile: "p1",
      data: { kind: "message", peer: "alice", thread: "t1", count: 1, eventId: "message:1" },
    });
  });
});
