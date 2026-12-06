import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FeedDatabase, FeedResponse } from "@tinycloud/sdk-services/feed";
import { projectCourierNotice } from "@tinycloud/courier";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { CLIError } from "../output/errors.js";
import { resolveActiveWatchSources, runWatchCoordinator } from "./coordinator.js";
import { openWatchLedger } from "./ledger.js";
import {
  AUTH_SOON_MS,
  AUTH_URGENT_MS,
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

describe("auth expiry monitor milestones, deduplication, and sink-only delivery", () => {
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

  test("emits 24h -> 2h -> expired milestones once each, only to the sink", async () => {
    const dir = makeTempDir();
    const ledgerPath = join(dir, "watch.sqlite");
    const ledger = await openWatchLedger(ledgerPath, { stopAt: dir });
    const emitted: WatchEventEnvelope[] = [];
    const warnings: string[] = [];

    const expiresAtMs = Date.parse("2026-12-02T12:00:00Z");
    const sevenDaysMs = 7 * 24 * 3600_000;
    let currentNow = expiresAtMs - 18 * 3600_000; // 18h left -> expiring_soon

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
      // Poll 1: 18h left -> one 24h sink event
      await runPoll();
      // Poll 2: 10h left -> same 24h milestone, fully deduplicated
      currentNow = expiresAtMs - 10 * 3600_000;
      await runPoll();
      expect(emitted).toHaveLength(1);
      expect(emitted[0]?.type).toBe("auth.session_expiring");
      expect(emitted[0]?.data.bucket).toBe("expiring_soon");
      expect(emitted[0]?.data.reauthCommand).toBe(`${CLI_NAME} --profile 'agent-alpha' auth login`);
      expect(emitted[0]?.id).toBe("auth:session:session:2026-12-02T12:00:00.000Z:expiring_soon");

      // Poll 3: 1h left -> 2h urgent event
      currentNow = expiresAtMs - 3600_000;
      await runPoll();
      expect(emitted).toHaveLength(2);
      expect(emitted[1]?.type).toBe("auth.session_expiring");
      expect(emitted[1]?.data.bucket).toBe("expiring_urgent");

      // Poll 4: past expiry -> terminal expired event
      currentNow = expiresAtMs + 60_000;
      await runPoll();
      expect(emitted).toHaveLength(3);
      expect(emitted[2]?.type).toBe("auth.session_expired");
      expect(emitted[2]?.data.bucket).toBe("expired");
      expect(emitted[2]?.data.remainingSec).toBe(0);

      // Poll 5: still expired -> deduplicated; at most three milestones per (credentialId, expiresAt)
      currentNow = expiresAtMs + 3600_000;
      await runPoll();
      expect(emitted).toHaveLength(3);
    } finally {
      ledger.close();
    }

    // The ledger holds exactly the three sink milestones: no Feed card side-channel rows.
    const db = new Database(ledgerPath, { readonly: true });
    try {
      const rows = db.query("SELECT event_id, type, threshold_bucket, state FROM delivered_events ORDER BY delivered_at").all() as {
        event_id: string; type: string; threshold_bucket: string; state: string;
      }[];
      expect(rows.map((row) => row.threshold_bucket)).toEqual(["expiring_soon", "expiring_urgent", "expired"]);
      expect(rows.every((row) => row.event_id.startsWith("auth:session:session:") && row.state === "delivered")).toBe(true);
      expect(rows.some((row) => /feed_warning_card|auth-feed-card/.test(`${row.event_id}${row.type}`))).toBe(false);
    } finally {
      db.close();
    }
  });

  test("short-lived grants skip the 24h milestone; a new expiresAt starts a new milestone series", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch.sqlite"), { stopAt: dir });
    const emitted: WatchEventEnvelope[] = [];
    let expiresAtMs = Date.parse("2026-12-02T12:00:00Z");
    let currentNow = expiresAtMs - 5 * 3600_000; // 5h left on a 6h grant

    const runPoll = async () => {
      const source = createAuthWatchSource({
        profile: "agent-short",
        ledger,
        now: () => currentNow,
        profileExistsImpl: async () => true,
        loadCredentialsImpl: async () => [
          {
            domain: "delegation",
            credentialId: "bafy-short",
            cid: "bafy-short",
            expiresAtMs,
            initialLifetimeMs: 6 * 3600_000,
          },
        ],
      });
      await runWatchCoordinator({
        profile: "agent-short",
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
    };

    try {
      await runPoll(); // 5h left, initial lifetime 6h -> 24h milestone skipped
      expect(emitted).toHaveLength(0);
      currentNow = expiresAtMs - 30 * 60_000;
      await runPoll();
      currentNow = expiresAtMs + 1000;
      await runPoll();
      expect(emitted.map((env) => env.data.bucket)).toEqual(["expiring_urgent", "expired"]);
      expect(emitted.map((env) => env.type)).toEqual(["auth.delegation_expiring", "auth.delegation_expired"]);
      expect(emitted[0]?.data.reauthCommand).toBe(`${CLI_NAME} --profile 'agent-short' auth grants list`);

      // A re-issued grant with a new expiresAt is a new (credentialId, expiresAt) series.
      expiresAtMs += 6 * 3600_000;
      currentNow = expiresAtMs - 60 * 60_000;
      await runPoll();
      expect(emitted).toHaveLength(3);
      expect(emitted[2]?.id).toBe(`auth:delegation:bafy-short:${new Date(expiresAtMs).toISOString()}:expiring_urgent`);
    } finally {
      ledger.close();
    }
  });

  test("auth envelopes carry allowlisted metadata only and the source exposes no Feed publishing hook", async () => {
    const dir = makeTempDir();
    const ledger = await openWatchLedger(join(dir, "watch.sqlite"), { stopAt: dir });
    const emitted: WatchEventEnvelope[] = [];
    const expiresAtMs = Date.parse("2026-12-02T12:00:00Z");
    const leakyOptions = {
      profile: "agent-beta",
      ledger,
      now: () => expiresAtMs - 12 * 3600_000,
      profileExistsImpl: async () => true,
      loadCredentialsImpl: async () => [
        {
          domain: "delegation" as const,
          credentialId: "bafy-deleg-01",
          cid: "bafy-deleg-01",
          expiresAtMs,
          initialLifetimeMs: 7 * 24 * 3600_000,
          // Extra fields a buggy loader might carry must never reach the envelope.
          delegationHeader: { Authorization: "Bearer ucan-secret" },
          jwk: { d: "private" },
        },
      ],
      // Former Feed card hooks are ignored; nothing may publish to Feed.
      resolveFeedOutput: async () => { throw new Error("must not resolve feed output"); },
      publishCardImpl: async () => { throw new Error("must not publish a feed card"); },
    };
    try {
      await runWatchCoordinator({
        profile: "agent-beta",
        recipient: "r1",
        sources: [createAuthWatchSource(leakyOptions as Parameters<typeof createAuthWatchSource>[0])],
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
      const env = emitted[0]!;
      expect(Object.keys(env).sort()).toEqual(["data", "id", "occurredAt", "profile", "schemaVersion", "source", "type"]);
      expect(env.source).toBe("auth");
      expect(env.type).toBe("auth.delegation_expiring");
      expect(Object.keys(env.data).sort()).toEqual(["bucket", "cid", "domain", "expiresAt", "profile", "reauthCommand", "remainingSec"]);
      expect(JSON.stringify(env)).not.toMatch(/privateKey|jwk|ucan|bearer|"d":/i);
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

describe("feed watch cutover recipient guidance", () => {
  test("warns without echoing recipient ids when the legacy ledger only has other recipients' deliveries", async () => {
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
        .run("resp-old-1", "legacy-runtime-id", "{}", "delivered");
    } finally {
      legacyDb.close();
    }

    const ledger = await openWatchLedger(join(dir, "watch-default.sqlite"), { stopAt: dir });
    const warnings: string[] = [];
    try {
      const source = createFeedWatchSource({
        profileDir: dir,
        agent: "writer",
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
        listenImpl: async () => {},
      });
      await runWatchCoordinator({
        profile: "agent-p",
        recipient: "default",
        sources: [source],
        ledger,
        sink: async () => "delivered",
        once: true,
        signal: new AbortController().signal,
        onWarning: (line) => warnings.push(line),
      });
      const hint = warnings.find((line) => line.includes("other recipient(s)"));
      expect(hint).toContain("1 other recipient(s)");
      expect(hint).toContain("--recipient");
      expect(warnings.join("\n")).not.toContain("legacy-runtime-id");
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
