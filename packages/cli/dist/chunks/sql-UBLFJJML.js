import {
  unhostedSpaceError
} from "./chunk-Q4IS6MGW.js";
import {
  resolveSpaceUri
} from "./chunk-WCTCT5ZR.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  cliErrorFromService,
  handleError,
  storageFullError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode,
  formatBytes,
  formatTable,
  outputJson,
  shouldOutputJson,
  theme,
  withSpinner
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/sql.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { writeFile } from "fs/promises";
import { resolve } from "path";
var ensureAuthenticated = async (...args) => (await import("./sdk-REHEFZMG.js")).ensureAuthenticated(...args);
async function dbHandle(node, dbName, spaceInput, profileName) {
  const spaceUri = await resolveSpaceUri(spaceInput, profileName);
  const sql = spaceUri ? node.sqlForSpace(spaceUri) : node.sql;
  return { handle: sql.db(dbName), spaceUri };
}
async function throwSqlError(error, spaceUri, profileName, prefix) {
  const storageFull = storageFullError(error, prefix);
  if (storageFull) throw storageFull;
  const hosted = await unhostedSpaceError(error, spaceUri, profileName);
  if (hosted) throw hosted;
  const message = prefix ? `${prefix}${error.message}` : error.message;
  throw cliErrorFromService(error, message);
}
function registerSqlCommand(program) {
  const sql = program.command("sql").description("SQLite database operations for your TinyCloud space").addHelpText("after", `

TinyCloud SQL gives each space isolated SQLite databases. Use the default
database for simple apps, or pass --db to target a named database. Pass
--space to target a non-primary space (e.g. the manifest "applications" space).

Common workflows:
  $ ${CLI_NAME} sql execute "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT)"
  $ ${CLI_NAME} sql execute "INSERT INTO notes (body) VALUES (?)" --params '["ship docs"]'
  $ ${CLI_NAME} sql query "SELECT id, body FROM notes ORDER BY id"
  $ ${CLI_NAME} sql query "SELECT * FROM events WHERE type = ?" --db analytics --params '["signup"]'
  $ ${CLI_NAME} sql query "SELECT count(*) FROM conversation" --space applications --db xyz.tinycloud.listen/conversations
  $ ${CLI_NAME} sql export --db analytics --output analytics.db

Commands:
  query     Read rows with SELECT statements
  execute   Run writes and schema changes such as INSERT, UPDATE, DELETE, CREATE, DROP
  export    Download the raw SQLite database file
  copy      Copy rows between databases (optionally across spaces)

Tips:
  - SQL strings should usually be quoted so your shell passes them as one argument.
  - --params accepts a JSON array and binds values to ? placeholders.
  - --space accepts a short name ("applications") or full URI ("tinycloud:pkh:eip155:1:0x...:applications").
  - Add --json for scripting-friendly output.
`);
  sql.command("query <sql>").description("Run a read-only SELECT query").option("--db <name>", "SQLite database name within the current space", "default").option("--space <name|uri>", "Target a non-primary space (short name or full URI)").option("--params <json>", "Bind parameters as a JSON array for ? placeholders").addHelpText("after", `

Examples:
  $ ${CLI_NAME} sql query "SELECT * FROM notes ORDER BY id"
  $ ${CLI_NAME} sql query "SELECT * FROM notes WHERE id = ?" --params '[42]'
  $ ${CLI_NAME} sql query "SELECT count(*) AS total FROM events" --db analytics --json
  $ ${CLI_NAME} sql query "SELECT count(*) FROM conversation" --space applications --db xyz.tinycloud.listen/conversations

Output:
  Human output is formatted as a table. Piped output or --json returns
  { "columns": string[], "rows": unknown[][], "rowCount": number }.
`).action(async (sqlStr, options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const params = options.params ? JSON.parse(options.params) : void 0;
      const { handle, spaceUri } = await dbHandle(node, options.db, options.space, ctx.profile);
      const result = await withSpinner(
        "Running query...",
        () => handle.query(sqlStr, params)
      );
      if (!result.ok) {
        await throwSqlError(result.error, spaceUri, ctx.profile);
      }
      const { columns, rows, rowCount } = result.data;
      if (shouldOutputJson()) {
        outputJson({ columns, rows, rowCount });
      } else {
        if (rows.length === 0) {
          process.stdout.write(theme.muted("No rows returned.") + "\n");
        } else {
          const stringRows = rows.map(
            (row) => row.map((v) => v === null ? "NULL" : String(v))
          );
          process.stdout.write(formatTable(columns, stringRows) + "\n");
          process.stdout.write(theme.muted(`
${rowCount} row${rowCount === 1 ? "" : "s"} returned`) + "\n");
        }
      }
    } catch (error) {
      return handleError(error);
    }
  });
  sql.command("execute <sql>").description("Run a write or schema statement").option("--db <name>", "SQLite database name within the current space", "default").option("--space <name|uri>", "Target a non-primary space (short name or full URI)").option("--params <json>", "Bind parameters as a JSON array for ? placeholders").addHelpText("after", `

Examples:
  $ ${CLI_NAME} sql execute "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT)"
  $ ${CLI_NAME} sql execute "INSERT INTO notes (body) VALUES (?)" --params '["first note"]'
  $ ${CLI_NAME} sql execute "UPDATE notes SET body = ? WHERE id = ?" --params '["edited", 1]'
  $ ${CLI_NAME} sql execute "DROP TABLE old_notes" --db archive
  $ ${CLI_NAME} sql execute "DELETE FROM conversation WHERE id = ?" --space applications --db xyz.tinycloud.listen/conversations --params '["abc"]'

Output:
  Returns JSON with the changed row count and last inserted row id when available.
`).action(async (sqlStr, options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const params = options.params ? JSON.parse(options.params) : void 0;
      const { handle, spaceUri } = await dbHandle(node, options.db, options.space, ctx.profile);
      const result = await withSpinner(
        "Executing statement...",
        () => handle.execute(sqlStr, params)
      );
      if (!result.ok) {
        await throwSqlError(result.error, spaceUri, ctx.profile);
      }
      outputJson({
        changes: result.data.changes,
        lastInsertRowId: result.data.lastInsertRowId
      });
    } catch (error) {
      return handleError(error);
    }
  });
  sql.command("export").description("Export a SQLite database as a binary .db file").option("--db <name>", "SQLite database name within the current space", "default").option("--space <name|uri>", "Target a non-primary space (short name or full URI)").option("-o, --output <file>", "Output file path", "export.db").addHelpText("after", `

Examples:
  $ ${CLI_NAME} sql export
  $ ${CLI_NAME} sql export --db analytics --output analytics.db
  $ ${CLI_NAME} sql export --space applications --db xyz.tinycloud.listen/conversations --output listen.db

Output:
  Writes the database file locally and returns JSON with the path and size.
`).action(async (options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const { handle, spaceUri } = await dbHandle(node, options.db, options.space, ctx.profile);
      const result = await withSpinner(
        "Exporting database...",
        () => handle.export()
      );
      if (!result.ok) {
        await throwSqlError(result.error, spaceUri, ctx.profile);
      }
      const blob = result.data;
      const buffer = Buffer.from(await blob.arrayBuffer());
      const outputPath = resolve(options.output);
      await writeFile(outputPath, buffer);
      outputJson({
        file: outputPath,
        size: blob.size,
        sizeHuman: formatBytes(blob.size)
      });
    } catch (error) {
      return handleError(error);
    }
  });
  sql.command("copy").description("Copy rows between SQL databases (optionally across spaces)").requiredOption("--from-db <name>", "Source database name").requiredOption("--to-db <name>", "Destination database name").option("--from-space <name|uri>", "Source space (defaults to primary)").option("--to-space <name|uri>", "Destination space (defaults to primary)").option("--table <name...>", "Restrict copy to specific tables (repeat or comma-separated)").option("--dry-run", "Print the plan without writing", false).addHelpText("after", `

Examples:
  $ ${CLI_NAME} sql copy --from-db com.tinycloud.conversation-sync/conversations \\
                --to-db xyz.tinycloud.listen/conversations \\
                --space applications --dry-run
  $ ${CLI_NAME} sql copy --from-space applications --from-db com.foo/data \\
                --to-space applications --to-db com.bar/data \\
                --table conversation --table participant

Notes:
  - Refuses to run when (resolved space, db) is identical for source and destination.
  - Does NOT create destination tables. Run the target app once (or use \`${CLI_NAME} sql execute\`)
    to materialize the schema before copying.
  - One row at a time; suitable for small/medium datasets. Large copies should
    use \`${CLI_NAME} sql export\` + bulk import.
  - Authorization: the active session/delegation must cover sql/read on source
    AND sql/write on destination. Otherwise the relevant operation will fail.
`).action(async (options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts);
      const node = await ensureAuthenticated(ctx);
      const fromSpaceInput = options.fromSpace ?? options.space;
      const toSpaceInput = options.toSpace ?? options.space;
      const fromSpaceUri = await resolveSpaceUri(fromSpaceInput, ctx.profile) ?? "<primary>";
      const toSpaceUri = await resolveSpaceUri(toSpaceInput, ctx.profile) ?? "<primary>";
      if (fromSpaceUri === toSpaceUri && options.fromDb === options.toDb) {
        throw new CLIError(
          "SELF_COPY",
          `Refusing to copy: source and destination resolve to the same (space, db) \u2014 ${fromSpaceUri} / ${options.fromDb}.`,
          ExitCode.USAGE_ERROR
        );
      }
      const { handle: fromHandle, spaceUri: fromSpaceUriResolved } = await dbHandle(node, options.fromDb, fromSpaceInput, ctx.profile);
      const { handle: toHandle, spaceUri: toSpaceUriResolved } = await dbHandle(node, options.toDb, toSpaceInput, ctx.profile);
      let tables;
      if (options.table && options.table.length > 0) {
        tables = options.table.flatMap((t) => t.split(",").map((s) => s.trim()).filter(Boolean));
      } else {
        const listing = await fromHandle.query(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        );
        if (!listing.ok) {
          await throwSqlError(listing.error, fromSpaceUriResolved, ctx.profile, "Cannot list source tables: ");
        }
        tables = listing.data.rows.map((r) => String(r[0]));
      }
      if (tables.length === 0) {
        throw new CLIError(
          "EMPTY_PLAN",
          `No tables to copy. Use --table to specify tables, or check that the source database has user tables.`,
          ExitCode.USAGE_ERROR
        );
      }
      const plan = [];
      for (const table of tables) {
        const safe = quoteIdent(table);
        const countResult = await fromHandle.query(`SELECT count(*) AS n FROM ${safe}`);
        if (!countResult.ok) {
          await throwSqlError(countResult.error, fromSpaceUriResolved, ctx.profile, `Cannot count rows in source table "${table}": `);
        }
        const rows = Number(countResult.data.rows[0]?.[0] ?? 0);
        plan.push({ table, rows, copied: 0, skipped: 0 });
      }
      if (options.dryRun) {
        outputJson({
          dryRun: true,
          from: { space: fromSpaceUri, db: options.fromDb },
          to: { space: toSpaceUri, db: options.toDb },
          tables: plan.map((p) => ({ table: p.table, rows: p.rows }))
        });
        return;
      }
      for (const entry of plan) {
        const safe = quoteIdent(entry.table);
        const fetched = await fromHandle.query(`SELECT * FROM ${safe}`);
        if (!fetched.ok) {
          await throwSqlError(fetched.error, fromSpaceUriResolved, ctx.profile, `Failed to read "${entry.table}": `);
        }
        const columns = fetched.data.columns;
        const rows = fetched.data.rows;
        if (rows.length === 0) continue;
        const colList = columns.map(quoteIdent).join(", ");
        const placeholders = columns.map(() => "?").join(", ");
        const insertSql = `INSERT INTO ${safe} (${colList}) VALUES (${placeholders})`;
        for (const row of rows) {
          const writeResult = await toHandle.execute(insertSql, row);
          if (!writeResult.ok) {
            await throwSqlError(writeResult.error, toSpaceUriResolved, ctx.profile, `Insert into "${entry.table}" failed after ${entry.copied} row(s): `);
          }
          entry.copied += writeResult.data.changes ?? 1;
        }
      }
      outputJson({
        from: { space: fromSpaceUri, db: options.fromDb },
        to: { space: toSpaceUri, db: options.toDb },
        tables: plan.map((p) => ({ table: p.table, rowsRead: p.rows, rowsWritten: p.copied }))
      });
    } catch (error) {
      return handleError(error);
    }
  });
}
function quoteIdent(name) {
  return `"${name.replace(/"/g, '""')}"`;
}
export {
  registerSqlCommand
};
//# sourceMappingURL=sql-UBLFJJML.js.map