import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIError } from "../output/errors.js";
import { importLegacyFeedLedger, openWatchLedger, sanitizeWatchFilenameToken } from "./ledger.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix = "tc2205-watch-ledger-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

describe("watch ledger permissions, symlink hardening, and CAS state machine", () => {
  test("creates 0700 directory and 0600 WAL SQLite file storing metadata keys only", async () => {
    const root = makeTempDir();
    const ledgerDir = join(root, "profile-a");
    const ledgerPath = join(ledgerDir, "watch-default.sqlite");
    const ledger = await openWatchLedger(ledgerPath, {
      profile: "agent-a",
      spaceId: "space-01",
      stopAt: root,
    });
    try {
      if (process.platform !== "win32") {
        expect(statSync(ledgerDir).mode & 0o777).toBe(0o700);
        expect(statSync(ledgerPath).mode & 0o777).toBe(0o600);
      }
      expect(ledger.getMeta("profile")).toBe("agent-a");
      expect(ledger.getMeta("space_id")).toBe("space-01");

      // At-most-once prepare -> claim -> markDelivered CAS transitions
      expect(ledger.getEventState("r1", "auth:session:session:2026-12-01T00:00:00.000Z:expiring_soon")).toBeNull();
      expect(
        ledger.prepareEvent({
          recipient: "r1",
          eventId: "auth:session:session:2026-12-01T00:00:00.000Z:expiring_soon",
          source: "auth",
          type: "auth.session_expiring",
          thresholdBucket: "expiring_soon",
        }),
      ).toBe("prepared");
      expect(ledger.claimEvent("r1", "auth:session:session:2026-12-01T00:00:00.000Z:expiring_soon")).toBe(true);
      // Second claim must fail (already unconfirmed)
      expect(ledger.claimEvent("r1", "auth:session:session:2026-12-01T00:00:00.000Z:expiring_soon")).toBe(false);
      expect(ledger.getEventState("r1", "auth:session:session:2026-12-01T00:00:00.000Z:expiring_soon")).toBe("unconfirmed");

      ledger.markDelivered("r1", "auth:session:session:2026-12-01T00:00:00.000Z:expiring_soon");
      expect(ledger.getEventState("r1", "auth:session:session:2026-12-01T00:00:00.000Z:expiring_soon")).toBe("delivered");
      // Preparing an already-delivered event returns delivered and never resets it
      expect(
        ledger.prepareEvent({
          recipient: "r1",
          eventId: "auth:session:session:2026-12-01T00:00:00.000Z:expiring_soon",
          source: "auth",
          type: "auth.session_expiring",
          thresholdBucket: "expiring_soon",
        }),
      ).toBe("delivered");

      // Source cursor round-trip
      expect(ledger.getCursor("feed", "writer")).toBeNull();
      ledger.setCursor("feed", "writer", "42");
      expect(ledger.getCursor("feed", "writer")).toBe("42");
      ledger.setCursor("feed", "writer", "99");
      expect(ledger.getCursor("feed", "writer")).toBe("99");
    } finally {
      ledger.close();
    }

    // Verify schema contains metadata columns only (no payload/body/token/secret columns)
    const inspect = new Database(ledgerPath, { readonly: true });
    try {
      const cols = inspect.prepare("PRAGMA table_info(delivered_events)").all() as { name: string }[];
      expect(cols.map((c) => c.name).sort()).toEqual([
        "delivered_at",
        "event_id",
        "recipient",
        "source",
        "state",
        "threshold_bucket",
        "type",
      ]);
    } finally {
      inspect.close();
    }
  });

  test("refuses symlinked ledger paths and symlinked parent directories", async () => {
    const root = makeTempDir();
    const realFile = join(root, "real.sqlite");
    writeFileSync(realFile, "", { mode: 0o600 });
    const linkFile = join(root, "link.sqlite");
    symlinkSync(realFile, linkFile);

    await expect(openWatchLedger(linkFile, { stopAt: root })).rejects.toThrow(CLIError);

    const realDir = join(root, "real-dir");
    mkdirSync(realDir, { mode: 0o700 });
    const linkDir = join(root, "link-dir");
    symlinkSync(realDir, linkDir);

    await expect(openWatchLedger(join(linkDir, "watch.sqlite"), { stopAt: root })).rejects.toThrow(CLIError);
  });

  test("imports delivered and unconfirmed rows from legacy feed-<agent>.sqlite once without modifying it", async () => {
    const root = makeTempDir();
    const legacyPath = join(root, "feed-writer.sqlite");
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
        .run("resp-delivered", "r1", '{"text":"sensitive-legacy-body"}', "delivered");
      legacyDb
        .prepare("INSERT INTO feed_handoffs (response_id, recipient, response_json, state) VALUES (?, ?, ?, ?)")
        .run("resp-unconfirmed", "r1", '{"text":"sensitive-unconfirmed-body"}', "unconfirmed");
      legacyDb
        .prepare("INSERT INTO feed_handoffs (response_id, recipient, response_json, state) VALUES (?, ?, ?, ?)")
        .run("resp-prepared", "r1", '{"text":"should-not-import-prepared"}', "prepared");
      legacyDb
        .prepare("INSERT INTO feed_handoffs (response_id, recipient, response_json, state) VALUES (?, ?, ?, ?)")
        .run("resp-other-recipient", "r2", '{"text":"other-recipient"}', "delivered");
    } finally {
      legacyDb.close();
    }
    chmodSync(legacyPath, 0o600);
    const legacyBytesBefore = readFileSync(legacyPath);

    const ledgerPath = join(root, "watch-r1.sqlite");
    const ledger = await openWatchLedger(ledgerPath, { stopAt: root });
    try {
      const first = await importLegacyFeedLedger({
        ledger,
        legacyPath,
        agent: "writer",
        recipient: "r1",
        stopAt: root,
      });
      expect(first).toEqual({ imported: 2, skipped: false });
      expect(ledger.getEventState("r1", "feed:writer:resp-delivered")).toBe("delivered");
      expect(ledger.getEventState("r1", "feed:writer:resp-unconfirmed")).toBe("unconfirmed");
      expect(ledger.getEventState("r1", "feed:writer:resp-prepared")).toBeNull();
      expect(ledger.getEventState("r1", "feed:writer:resp-other-recipient")).toBeNull();
      expect(ledger.hasImportedLedger("feed:writer:r1")).toBe(true);

      // Second call is idempotent and skipped
      const second = await importLegacyFeedLedger({
        ledger,
        legacyPath,
        agent: "writer",
        recipient: "r1",
        stopAt: root,
      });
      expect(second).toEqual({ imported: 0, skipped: true });
    } finally {
      ledger.close();
    }

    // Legacy file must remain intact and byte-for-byte unchanged
    expect(existsSync(legacyPath)).toBe(true);
    expect(readFileSync(legacyPath).equals(legacyBytesBefore)).toBe(true);

    // Unified ledger must not contain legacy response bodies
    const unifiedRaw = readFileSync(ledgerPath).toString("latin1");
    expect(unifiedRaw).not.toContain("sensitive-legacy-body");
    expect(unifiedRaw).not.toContain("sensitive-unconfirmed-body");
  });

  test("reports other recipients (count only) when the legacy ledger has no rows for this recipient", async () => {
    const root = makeTempDir();
    const legacyPath = join(root, "feed-writer.sqlite");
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
      const insert = legacyDb.prepare(
        "INSERT INTO feed_handoffs (response_id, recipient, response_json, state) VALUES (?, ?, ?, ?)",
      );
      insert.run("resp-a", "r2", "{}", "delivered");
      insert.run("resp-b", "r2", "{}", "unconfirmed");
      insert.run("resp-c", "r3", "{}", "delivered");
      insert.run("resp-d", "r4", "{}", "prepared");
    } finally {
      legacyDb.close();
    }

    const ledger = await openWatchLedger(join(root, "watch-r1.sqlite"), { stopAt: root });
    try {
      const mismatch = await importLegacyFeedLedger({ ledger, legacyPath, agent: "writer", recipient: "r1", stopAt: root });
      // r4 only has a prepared row, which never counts as a delivery.
      expect(mismatch).toEqual({ imported: 0, skipped: false, otherRecipients: 2 });

      // The matching recipient is a separate (agent, recipient) import key and imports its rows.
      const matched = await importLegacyFeedLedger({ ledger, legacyPath, agent: "writer", recipient: "r2", stopAt: root });
      expect(matched).toEqual({ imported: 2, skipped: false });
      expect(ledger.getEventState("r2", "feed:writer:resp-a")).toBe("delivered");
    } finally {
      ledger.close();
    }
  });

  test("sanitizes filename tokens safely", () => {
    expect(sanitizeWatchFilenameToken("Agent/One:Two")).toBe("agent-one-two");
    expect(sanitizeWatchFilenameToken("../../../etc/passwd")).toBe("..-..-..-etc-passwd");
    expect(sanitizeWatchFilenameToken("   ")).toBe("default");
  });
});
