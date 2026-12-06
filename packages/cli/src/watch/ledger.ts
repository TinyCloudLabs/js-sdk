import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
} from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { CONFIG_DIR, ExitCode } from "../config/constants.js";
import { assertAbsoluteCleanPath, assertNoSymlinkPath } from "../lib/watch-service.js";
import { CLIError } from "../output/errors.js";
import type { WatchSourceName } from "./types.js";

type SqlParam = string | number | bigint | Uint8Array | null;
type Statement = {
  all(...params: SqlParam[]): Record<string, unknown>[];
  run(...params: SqlParam[]): { changes: number | bigint; lastInsertRowid: number | bigint };
};
type NativeDatabase = {
  exec(sql: string): void;
  prepare(sql: string): Statement;
  close(): void;
};

export type LedgerDeliveryState = "prepared" | "unconfirmed" | "delivered";

export interface WatchLedgerOptions {
  readonly profile?: string;
  readonly spaceId?: string;
  readonly stopAt?: string;
}

export interface WatchLedger {
  readonly path: string;
  getEventState(recipient: string, eventId: string): LedgerDeliveryState | null;
  prepareEvent(params: {
    readonly recipient: string;
    readonly eventId: string;
    readonly source: WatchSourceName;
    readonly type: string;
    readonly thresholdBucket?: string;
    readonly nowIso?: string;
  }): LedgerDeliveryState;
  claimEvent(recipient: string, eventId: string): boolean;
  markDelivered(recipient: string, eventId: string, nowIso?: string): void;
  getCursor(source: WatchSourceName, scope: string): string | null;
  setCursor(source: WatchSourceName, scope: string, cursor: string, nowIso?: string): void;
  hasImportedLedger(ledgerKey: string): boolean;
  recordImportedEvents(params: {
    readonly ledgerKey: string;
    readonly sourcePath: string;
    readonly recipient: string;
    readonly source: WatchSourceName;
    readonly type: string;
    readonly events: readonly { readonly eventId: string; readonly state: "delivered" | "unconfirmed" }[];
    readonly nowIso?: string;
  }): number;
  getMeta(key: string): string | null;
  close(): void;
}

function invalidInput(message: string): CLIError {
  return new CLIError("INVALID_INPUT", message, ExitCode.USAGE_ERROR);
}

async function loadSqliteConstructor(): Promise<{
  readonly bun: boolean;
  readonly Database: new (path: string, options?: Record<string, unknown>) => NativeDatabase;
}> {
  const bun = "Bun" in globalThis;
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (!bun && !(major > 22 || (major === 22 && minor >= 13))) {
    throw new CLIError(
      "RUNTIME_UNSUPPORTED",
      "Unified watch requires Bun or Node.js 22.13+ for its durable SQLite ledger",
      ExitCode.ERROR,
    );
  }
  const specifier = [bun ? "bun" : "node", "sqlite"].join(":");
  const mod = await import(specifier);
  const Database = (bun ? mod.Database : mod.DatabaseSync) as new (
    path: string,
    options?: Record<string, unknown>,
  ) => NativeDatabase;
  return { bun, Database };
}

function ensurePrivateLedgerFile(filePath: string, stopAt?: string): string {
  const absFile = assertAbsoluteCleanPath(filePath, "watch ledger path");
  const absDir = dirname(absFile);
  const resolvedConfigDir = resolve(CONFIG_DIR);
  const resolvedStop = stopAt !== undefined
    ? resolve(stopAt)
    : absDir === resolvedConfigDir || absDir.startsWith(`${resolvedConfigDir}${sep}`)
      ? resolvedConfigDir
      : dirname(absDir);

  assertNoSymlinkPath(absDir, resolvedStop);
  mkdirSync(absDir, { recursive: true, mode: 0o700 });
  const dirInfo = lstatSync(absDir);
  if (dirInfo.isSymbolicLink() || !dirInfo.isDirectory()) {
    throw invalidInput(`Watch ledger directory is invalid: ${absDir}`);
  }
  if (process.platform !== "win32") {
    chmodSync(absDir, 0o700);
  }

  assertNoSymlinkPath(absFile, absDir);
  const flags = fsConstants.O_CREAT | fsConstants.O_RDWR
    | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);
  let fd: number;
  try {
    fd = openSync(absFile, flags, 0o600);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === "ELOOP") {
      throw invalidInput(`Refusing symlink for watch ledger path: ${absFile}`);
    }
    if (code === "ENXIO") {
      throw invalidInput(`Watch ledger path must be a regular file: ${absFile}`);
    }
    throw error;
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) {
      throw invalidInput(`Watch ledger path must be a regular file: ${absFile}`);
    }
    if (process.platform !== "win32") {
      const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
      if (uid !== undefined && info.uid !== uid) {
        throw invalidInput(`Watch ledger file must be owned by the current user: ${absFile}`);
      }
      fchmodSync(fd, 0o600);
    }
  } finally {
    closeSync(fd);
  }
  return absFile;
}

/**
 * Open or create a durable `0600` WAL SQLite watch ledger inside a `0700` `O_NOFOLLOW`-checked directory.
 * Stores metadata keys only (never delegation tokens, webhook secrets, signatures, or message/card bodies).
 */
export async function openWatchLedger(path: string, options: WatchLedgerOptions = {}): Promise<WatchLedger> {
  const absPath = ensurePrivateLedgerFile(path, options.stopAt);
  const { Database } = await loadSqliteConstructor();
  const db = new Database(absPath);
  if (process.platform !== "win32") {
    chmodSync(absPath, 0o600);
  }
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS delivered_events (
      recipient TEXT NOT NULL,
      event_id TEXT NOT NULL,
      source TEXT NOT NULL,
      type TEXT NOT NULL,
      threshold_bucket TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL CHECK (state IN ('prepared', 'unconfirmed', 'delivered')),
      delivered_at TEXT NOT NULL,
      PRIMARY KEY (recipient, event_id)
    );
    CREATE TABLE IF NOT EXISTS source_cursors (
      source TEXT NOT NULL,
      scope TEXT NOT NULL,
      cursor TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (source, scope)
    );
    CREATE TABLE IF NOT EXISTS imported_ledgers (
      ledger_key TEXT PRIMARY KEY,
      source_path TEXT NOT NULL,
      imported_count INTEGER NOT NULL,
      imported_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ledger_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const setMetaIfUnset = (key: string, value: string | undefined) => {
    if (!value) return;
    db.prepare("INSERT OR IGNORE INTO ledger_meta (key, value) VALUES (?, ?)").run(key, value);
  };
  setMetaIfUnset("profile", options.profile);
  setMetaIfUnset("space_id", options.spaceId);

  const getEventState = (recipient: string, eventId: string): LedgerDeliveryState | null => {
    const rows = db
      .prepare("SELECT state FROM delivered_events WHERE recipient = ? AND event_id = ?")
      .all(recipient, eventId);
    const state = rows[0]?.state;
    if (state === "prepared" || state === "unconfirmed" || state === "delivered") return state;
    return null;
  };

  return {
    path: absPath,
    getEventState,
    prepareEvent(params) {
      const nowIso = params.nowIso ?? new Date().toISOString();
      db.prepare(
        `INSERT INTO delivered_events (recipient, event_id, source, type, threshold_bucket, state, delivered_at)
         VALUES (?, ?, ?, ?, ?, 'prepared', ?)
         ON CONFLICT (recipient, event_id) DO NOTHING`,
      ).run(
        params.recipient,
        params.eventId,
        params.source,
        params.type,
        params.thresholdBucket ?? "",
        nowIso,
      );
      return getEventState(params.recipient, params.eventId) ?? "prepared";
    },
    claimEvent(recipient, eventId) {
      const result = db
        .prepare(
          "UPDATE delivered_events SET state = 'unconfirmed' WHERE recipient = ? AND event_id = ? AND state = 'prepared'",
        )
        .run(recipient, eventId);
      return Number(result.changes) === 1;
    },
    markDelivered(recipient, eventId, nowIso = new Date().toISOString()) {
      db.prepare(
        "UPDATE delivered_events SET state = 'delivered', delivered_at = ? WHERE recipient = ? AND event_id = ? AND state = 'unconfirmed'",
      ).run(nowIso, recipient, eventId);
    },
    getCursor(source, scope) {
      const rows = db
        .prepare("SELECT cursor FROM source_cursors WHERE source = ? AND scope = ?")
        .all(source, scope);
      return typeof rows[0]?.cursor === "string" ? rows[0].cursor : null;
    },
    setCursor(source, scope, cursor, nowIso = new Date().toISOString()) {
      db.prepare(
        `INSERT INTO source_cursors (source, scope, cursor, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (source, scope) DO UPDATE SET cursor = excluded.cursor, updated_at = excluded.updated_at`,
      ).run(source, scope, cursor, nowIso);
    },
    hasImportedLedger(ledgerKey) {
      const rows = db
        .prepare("SELECT 1 AS ok FROM imported_ledgers WHERE ledger_key = ?")
        .all(ledgerKey);
      return rows.length > 0;
    },
    recordImportedEvents(params) {
      const nowIso = params.nowIso ?? new Date().toISOString();
      let inserted = 0;
      db.exec("BEGIN IMMEDIATE");
      try {
        const existing = db
          .prepare("SELECT 1 AS ok FROM imported_ledgers WHERE ledger_key = ?")
          .all(params.ledgerKey);
        if (existing.length > 0) {
          db.exec("COMMIT");
          return 0;
        }
        const stmt = db.prepare(
          `INSERT INTO delivered_events (recipient, event_id, source, type, threshold_bucket, state, delivered_at)
           VALUES (?, ?, ?, ?, '', ?, ?)
           ON CONFLICT (recipient, event_id) DO NOTHING`,
        );
        for (const item of params.events) {
          const res = stmt.run(
            params.recipient,
            item.eventId,
            params.source,
            params.type,
            item.state,
            nowIso,
          );
          inserted += Number(res.changes);
        }
        db.prepare(
          "INSERT INTO imported_ledgers (ledger_key, source_path, imported_count, imported_at) VALUES (?, ?, ?, ?)",
        ).run(params.ledgerKey, params.sourcePath, inserted, nowIso);
        db.exec("COMMIT");
        return inserted;
      } catch (error) {
        try { db.exec("ROLLBACK"); } catch { /* ignore rollback errors */ }
        throw error;
      }
    },
    getMeta(key) {
      const rows = db.prepare("SELECT value FROM ledger_meta WHERE key = ?").all(key);
      return typeof rows[0]?.value === "string" ? rows[0].value : null;
    },
    close() {
      db.close();
    },
  };
}

/**
 * Non-destructively import delivered/unconfirmed rows from a legacy `feed-<agent>.sqlite`
 * handoff database into the unified watch ledger once per `(agent, recipient)`.
 * Stores metadata keys only (`feed:<agent>:<responseId>`) and never modifies or deletes the legacy file.
 */
export async function importLegacyFeedLedger(params: {
  readonly ledger: WatchLedger;
  readonly legacyPath: string;
  readonly agent: string;
  readonly recipient: string;
  readonly stopAt?: string;
}): Promise<{
  readonly imported: number;
  readonly skipped: boolean;
  /** Distinct other recipients with handed-off rows, reported only when none match this recipient. */
  readonly otherRecipients?: number;
}> {
  const ledgerKey = `feed:${params.agent}:${params.recipient}`;
  if (params.ledger.hasImportedLedger(ledgerKey)) {
    return { imported: 0, skipped: true };
  }
  const absLegacy = assertAbsoluteCleanPath(params.legacyPath, "legacy feed ledger path");
  if (!existsSync(absLegacy)) {
    return { imported: 0, skipped: true };
  }
  assertNoSymlinkPath(absLegacy, params.stopAt ?? dirname(absLegacy));
  const info = lstatSync(absLegacy);
  if (info.isSymbolicLink() || !info.isFile()) {
    throw invalidInput(`Legacy feed ledger must be a regular file: ${absLegacy}`);
  }

  const { bun, Database } = await loadSqliteConstructor();
  const legacyDb = bun
    ? new Database(absLegacy, { readonly: true })
    : new Database(absLegacy, { readOnly: true });
  try {
    const tables = legacyDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'feed_handoffs'")
      .all();
    if (tables.length === 0) {
      return { imported: 0, skipped: true };
    }
    const rows = legacyDb
      .prepare(
        "SELECT response_id, state FROM feed_handoffs WHERE recipient = ? AND state IN ('delivered', 'unconfirmed')",
      )
      .all(params.recipient);
    const events: { eventId: string; state: "delivered" | "unconfirmed" }[] = [];
    for (const row of rows) {
      if (typeof row.response_id !== "string" || row.response_id.length === 0) continue;
      if (row.state !== "delivered" && row.state !== "unconfirmed") continue;
      events.push({
        eventId: `feed:${params.agent}:${row.response_id}`,
        state: row.state,
      });
    }
    let otherRecipients = 0;
    if (events.length === 0) {
      const others = legacyDb
        .prepare(
          "SELECT COUNT(DISTINCT recipient) AS n FROM feed_handoffs WHERE recipient <> ? AND state IN ('delivered', 'unconfirmed')",
        )
        .all(params.recipient);
      otherRecipients = Number(others[0]?.n ?? 0) || 0;
    }
    const imported = params.ledger.recordImportedEvents({
      ledgerKey,
      sourcePath: absLegacy,
      recipient: params.recipient,
      source: "feed",
      type: "feed.response",
      events,
    });
    return { imported, skipped: false, ...(otherRecipients > 0 ? { otherRecipients } : {}) };
  } finally {
    legacyDb.close();
  }
}

export function sanitizeWatchFilenameToken(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return cleaned.length > 0 ? cleaned : "default";
}
