import { describe, expect, test } from "bun:test";
import { tcAppsApprovalReason, tcAppsPermissionKind } from "../tc-apps.js";
import { sqlOperationDefinitions } from "./sql.js";
import { DEFAULT_SPACE, definition, FakeSql, fixture, SPACE, withGrants, withSql, write } from "./apps.fixtures.js";

const readActions = ["tinycloud.kv/get", "tinycloud.kv/list"];
const changeActions = [...readActions, "tinycloud.kv/put", "tinycloud.kv/del"];
const list = { service: "tinycloud.kv", space: SPACE, path: "xyz.tinycloud.tinyapps.catalog/", actions: readActions };

describe("user-defined personal app catalogs", () => {
  for (const app of ["healthlog", "recipes", "radio-club"]) {
    test(`${app} uses ordinary record permissions and its own schema, discovery entry and searchable copy`, async () => {
      await fixture(async (_kv, context) => {
        const id = `xyz.tinycloud.tinyapps.${app}`;
        const root = `${id}/`;
        const entry = `${list.path}${app}/entry`;
        const read = { ...list, path: root };
        const change = { ...read, actions: changeActions };
        const readPlan = await definition("context").authority(context, { app, access: "read" });
        expect(readPlan).toEqual([list, read]);
        expect(tcAppsApprovalReason(readPlan)).toContain(`read, list your personal records for ${app}`);
        const plan = await definition("context").authority(context, { app, access: "change" });
        expect(plan).toEqual([list, { ...list, path: entry, actions: ["tinycloud.kv/get", "tinycloud.kv/put"] }, change]);
        expect(tcAppsPermissionKind(change)).toEqual({ kind: "app-records", app });
        expect(tcAppsApprovalReason(plan)).not.toMatch(/\b(for \d+ \w+|\d+ (minutes?|hours?|days?|weeks?)|an hour|one hour)\b/i);

        const active = withGrants(context, [...plan, { ...list, space: DEFAULT_SPACE, path: "xyz.tinycloud.agent-data/catalog/" }]);
        const title = "Receiver archive";
        const created = "2026-11-03";
        const kind = "signal-report";
        const schema = { app, kind, about: "Contact", created, shape: "item", states: ["received"], v: 1, fields: { due: "number", done: "boolean", bands: "array" } };
        const data = { due: 7, done: false, bands: ["HF", "VHF"] };
        const key = `${root}${kind}/received/station-1`;
        const result = await write(active, [
          { op: "put", key: `${root}catalog`, value: { app, title, about: "Signals", created } },
          { op: "put", key: `${root}catalog/${kind}`, value: schema },
          { op: "put", key: entry, value: { v: 1, app, id, title } },
          { op: "put", key, value: { data } },
        ]);
        expect(result.output.ops.map((op) => op.outcome)).toEqual(["ok", "ok", "ok", "ok"]);
        expect(result.output.ops[3]?.warnings).toEqual([]);

        const reader = withGrants(context, [...readPlan]);
        const listed = (await definition("context").execute(reader, { app, access: "read" })).output;
        expect(listed.apps).toContainEqual({ app, layout: "new", title, copy: "none" });
        expect(listed.legacy).toBe("not_approved");
        const input = { prefixes: [`${root}catalog/`, `${root}${kind}/`], keys: [`${root}catalog/${kind}`, key] };
        expect(await definition("read").authority(context, input)).toEqual([read]);
        const found = (await definition("read").execute(reader, input)).output;
        expect(found.lists.map((item) => item.keys)).toEqual([[`${root}catalog/${kind}`], [key]]);
        expect(found.records).toMatchObject([{ value: schema }, { key, value: { data } }]);
        const edit = { ops: [{ op: "put", key, etag: result.output.ops[3]!.etag, value: { data } }] };
        expect(await definition("write").authority(reader, edit)).toEqual([{ ...read, actions: ["tinycloud.kv/put", "tinycloud.kv/del"] }]);

        const sql = new FakeSql();
        const query = { kinds: [{ app, kind }], sql: "SELECT count(*) AS n FROM records WHERE instr(key, ?) = 1", params: [`${kind}/`] };
        const grants = await definition("query").authority(context, query);
        const copy = withGrants(withSql(context, sql, false), [...grants]);
        expect((await definition("query").execute(copy, query)).output).toMatchObject({ kinds: [{ app, kind, records: 1 }], rows: [[1]] });
        expect(sql.databases).toEqual([`${root}index`]);
        expect(sql.rows.get(`${kind}/received/station-1`)).toMatchObject({ data });
      });
    });
  }

  test("installed app databases and notes are not classified as personal-record grants", () => {
    expect(tcAppsPermissionKind({ ...list, service: "tinycloud.sql", path: "xyz.tinycloud.sample.healthlog/healthlog", actions: ["tinycloud.sql/read"] })).toBeUndefined();
    expect(tcAppsPermissionKind({ ...list, path: "xyz.tinycloud.sample.recipes/knowledge/" })).toBeUndefined();
  });
});

describe("context time", () => {
  test("utc is a whole-second UTC time from the same clock as now", async () => {
    await fixture(async (_kv, context) => {
      const before = Date.now();
      const { output } = await definition("context").execute(context, {});
      expect(output.utc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      expect(Math.abs(Date.parse(output.utc) - before)).toBeLessThan(60_000);
      // `now` carries the owner's offset; the same instant in UTC is `utc`.
      expect(Math.abs(Date.parse(output.now) - Date.parse(output.utc))).toBeLessThan(60_000);
    });
  });
});

describe("distinguishing missing SQL data from access and availability errors", () => {
  async function failWith(error: unknown) {
    let outcome: Awaited<ReturnType<(typeof sqlOperationDefinitions)[number]["execute"]>> | undefined;
    await fixture(async (_kv, context) => {
      const node = { ...context.runtime.node as object, sqlForSpace: () => ({ db: () => ({ query: async () => ({ ok: false as const, error }) }) }) };
      const query = sqlOperationDefinitions.find((entry) => entry.id === "tinycloud.sql.query")!;
      outcome = await query.execute({ ...context, runtime: { ...context.runtime, node } } as never, {
        space: "applications", database: "xyz.example.radio/signals", sql: "SELECT * FROM reports",
      } as never);
    });
    return outcome!;
  }
  const missing = (outcome: Awaited<ReturnType<typeof failWith>>) => outcome.status === "error" && outcome.error.details?.reason === "sql_database_missing";

  test("a missing database or table gives one recognisable, non-retryable error the rules can act on", async () => {
    for (const error of [
      { code: "SQL_DATABASE_NOT_FOUND", message: "SQL query failed: 404 - database not found", meta: { status: 404 } },
      { code: "SQL_ERROR", message: "SQL query failed: 400 - SQLite error: no such table: reports" },
      { code: "SQL_ERROR", message: "SQL query failed: 400 - SQLite error: no such table: nosuchtable" },
    ]) {
      const outcome = await failWith(error);
      expect(missing(outcome)).toBe(true);
      expect(outcome).toMatchObject({ status: "error", error: { code: "NODE_ERROR", retryable: false } });
    }
  });
  test("permission, network and ordinary SQL errors are never reported as not installed", async () => {
    for (const error of [
      { code: "SQL_PERMISSION_DENIED", message: "SQL query failed: 403 - denied" },
      { code: "PERMISSION_DENIED", message: `SQL query failed: 401 - Unauthorized Action: ${SPACE}/sql/xyz.example.radio/signals / tinycloud.sql/read` },
      { code: "SQL_ERROR", message: `SQL query failed: 401 - Unauthorized Action: ${SPACE}/sql/xyz.example.radio/signals / tinycloud.sql/write` },
      { code: "AUTH_UNAUTHORIZED", message: "SQL query failed: 401" },
      { code: "NETWORK_ERROR", message: "fetch failed" },
      { code: "SQL_ERROR", message: "SQL query failed: 400 - near \"SELEC\": syntax error" },
      { code: "SQL_QUOTA_EXCEEDED", message: "SQL query failed: 429" },
      { code: "SQL_ERROR", message: "SQL query failed: 400 - no such column: bands" },
      { code: "SQL_DATABASE_NOT_FOUND", message: "SQL query failed: 404 - Space not found", meta: { status: 404 } },
      { code: "NETWORK_ERROR", message: "SQL query failed: 503" },
    ]) expect(missing(await failWith(error))).toBe(false);
  });
  test("a 404 'Space not found' is reported as an unset-up space, with its own reason", async () => {
    const outcome = await failWith({ code: "SQL_DATABASE_NOT_FOUND", message: "SQL query failed: 404 - Space not found", meta: { status: 404 } });
    expect(outcome).toMatchObject({ status: "error", error: { code: "NODE_ERROR", details: { reason: "space_not_hosted" }, retryable: false } });
  });
});
