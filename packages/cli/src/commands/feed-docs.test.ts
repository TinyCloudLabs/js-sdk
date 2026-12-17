import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { Command } from "commander";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SqlValue } from "@tinycloud/node-sdk";
import { feedResourceNames, type FeedDatabase } from "@tinycloud/sdk-services/feed";

const recorded = {
  outputs: [] as unknown[],
  errors: [] as unknown[],
  delegations: [] as unknown[],
};

let profileDir = "";
const openDbs: Database[] = [];
const databases = new Map<string, FeedDatabase>();

function getDb(name: string): FeedDatabase {
  let db = databases.get(name);
  if (!db) {
    const database = new Database(":memory:");
    openDbs.push(database);
    const execute: FeedDatabase["execute"] = async (sql, params: SqlValue[] = []) => {
      const result = database.query(sql).run(...(params as never[]));
      return { ok: true, data: { changes: result.changes, lastInsertRowId: Number(result.lastInsertRowid) } };
    };
    db = {
      query: async <T>(sql: string, params: SqlValue[] = []) => {
        try {
          const statement = database.query(sql);
          const rows = statement.values(...(params as never[])) as T[][];
          return { ok: true, data: { columns: statement.columnNames, rows, rowCount: rows.length } };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message.includes("no such table")) {
            return { ok: false, error: { code: "SQL_ERROR", message, service: "sql" } };
          }
          throw error;
        }
      },
      execute,
      batch: async (statements) => {
        database.exec("BEGIN");
        try {
          const results = [];
          for (const statement of statements) {
            const res = await execute(statement.sql, statement.params);
            if (!res.ok) throw new Error(res.error.message);
            results.push(res.data);
          }
          database.exec("COMMIT");
          return { ok: true, data: { results } };
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        }
      },
    };
    databases.set(name, db);
  }
  return db;
}

const node = {
  spaceId: "tinycloud:pkh:eip155:1:0xabc:default",
  sqlForSpace: () => ({
    db: (name: string) => getDb(name),
  }),
  delegateTo: async (did: string, permissions: unknown[], options: unknown) => {
    const delegation = { cid: "bafy-feed-delegation", did, permissions, options };
    recorded.delegations.push(delegation);
    return { delegation };
  },
};

mock.module("../config/profiles.js", () => ({
  ProfileManager: {
    resolveContext: async () => ({ profile: "owner", host: "https://node.tinycloud.xyz" }),
    ensureProfileDir: async () => profileDir,
  },
}));

mock.module("../lib/sdk.js", () => ({
  ensureAuthenticated: async () => node,
}));

mock.module("../feed/space.js", () => ({
  resolveFeedSpace: async () => "tinycloud:pkh:eip155:1:0xabc:applications",
}));

mock.module("../output/formatter.js", () => ({
  output: (payload: unknown) => {
    recorded.outputs.push(payload);
  },
  outputJson: (payload: unknown) => {
    recorded.outputs.push(payload);
  },
  outputError: (code: string, message: string) => {
    recorded.errors.push({ code, message });
  },
  isInteractive: () => false,
  withSpinner: async (_label: string, fn: () => unknown) => await fn(),
  shouldOutputJson: () => true,
  formatTable: () => "",
  formatField: () => "",
  formatBytes: () => "",
  formatTimeAgo: () => "",
  formatCheck: () => "",
  formatSection: () => "",
}));

mock.module("../output/errors.js", () => ({
  CLIError: class CLIError extends Error {
    constructor(
      public code: string,
      message: string,
      public exitCode: number,
    ) {
      super(message);
    }
  },
  cliErrorFromService: (error: { code: string; message: string }) =>
    Object.assign(new Error(error.message), { code: error.code }),
  handleError: (error: unknown) => {
    recorded.errors.push(error);
  },
  wrapError: (error: unknown) => error,
}));

const { FEED_SKILL_DOC } = await import("../feed/connection.js");
const { registerFeedCommand } = await import("./feed.js");

async function runFeed(args: string[]): Promise<void> {
  const program = new Command();
  registerFeedCommand(program);
  await program.parseAsync(["node", "tc", ...args], { from: "node" });
}

describe("tc feed docs progressive disclosure", () => {
  beforeEach(async () => {
    recorded.outputs = [];
    recorded.errors = [];
    recorded.delegations = [];
    databases.clear();
    profileDir = await mkdtemp(join(tmpdir(), "tc-feed-docs-"));
  });

  afterEach(async () => {
    while (openDbs.length > 0) openDbs.pop()?.close();
    if (profileDir) {
      await rm(profileDir, { recursive: true, force: true });
      profileDir = "";
    }
  });

  test("feed connect returns the Feed skill doc pointer", async () => {
    await runFeed([
      "feed",
      "connect",
      "--agent",
      "agent_one",
      "--to",
      "did:key:z6MkAgentOne",
      "--label",
      "Agent One",
    ]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs).toHaveLength(1);
    expect(recorded.outputs[0]).toMatchObject({
      source: { sourceId: "agent_one", agentDid: "did:key:z6MkAgentOne", label: "Agent One" },
      delegation: { cid: "bafy-feed-delegation" },
      docs: [FEED_SKILL_DOC],
    });
    expect(FEED_SKILL_DOC.url).toBe("https://agents.tinycloud.xyz/skills/feed.md");
  });

  test("feed card-md returns the Feed skill doc pointer alongside default and custom card.md", async () => {
    await runFeed(["feed", "card-md", "--agent", "agent_one"]);

    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs).toHaveLength(1);
    expect(recorded.outputs[0]).toMatchObject({
      default: true,
      docs: [FEED_SKILL_DOC],
    });
    expect(typeof (recorded.outputs[0] as { text?: unknown }).text).toBe("string");

    const resources = feedResourceNames("xyz.tinycloud.tinychat/feed", "agent_one");
    if (!resources.ok) throw new Error(resources.error.message);
    const responsesDb = getDb(resources.data.responseResource);
    await responsesDb.execute(
      "CREATE TABLE IF NOT EXISTS card_md (id INTEGER PRIMARY KEY, text TEXT NOT NULL, version TEXT NOT NULL, updated_at TEXT NOT NULL)",
    );
    await responsesDb.execute(
      "INSERT INTO card_md VALUES (1, ?, ?, ?)",
      ["Lead with one plain sentence.", "custom123456", "2026-12-17T00:00:00Z"],
    );

    recorded.outputs = [];
    await runFeed(["feed", "card-md", "--agent", "agent_one"]);
    expect(recorded.errors).toEqual([]);
    expect(recorded.outputs[0]).toEqual({
      text: "Lead with one plain sentence.",
      version: "custom123456",
      updatedAt: "2026-12-17T00:00:00Z",
      docs: [FEED_SKILL_DOC],
    });
  });

  test("feed help references the Feed agent docs URL without setup commands", () => {
    const program = new Command();
    registerFeedCommand(program);
    const feedCmd = program.commands.find((cmd) => cmd.name() === "feed");
    expect(feedCmd).toBeDefined();

    let help = "";
    const originalWrite = process.stdout.write;
    process.stdout.write = ((chunk: unknown) => {
      help += String(chunk);
      return true;
    }) as typeof originalWrite;
    try {
      feedCmd!.outputHelp();
    } finally {
      process.stdout.write = originalWrite;
    }

    expect(help).toContain("https://agents.tinycloud.xyz/skills/feed.md");
    expect(help).not.toMatch(/\bsudo\b|npm install|curl\s*\|/i);
  });
});
