import {
  SHARE_ORIGIN,
  pinnedApp
} from "./chunk-7QGDGXMA.js";
import "./chunk-W7NC74ZX.js";

// src/lib/apps-install.ts
import { createHash } from "crypto";
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}
var MAX_FILE_BYTES = 1e6;
var AppsInstallError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "AppsInstallError";
  }
};
function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
function bytesEqual(a, b) {
  return a.length === b.length && Buffer.from(a).equals(Buffer.from(b));
}
async function fetchVerified(app, io) {
  const verified = /* @__PURE__ */ new Map();
  for (const file of app.files) {
    const url = `${SHARE_ORIGIN}/apps/b/${app.bundleDigest}/${file.path}`;
    let bytes;
    try {
      bytes = await io.fetchBytes(url);
    } catch (error) {
      throw new AppsInstallError("FETCH_FAILED", `Could not fetch ${file.path}: ${errorMessage(error)}`);
    }
    verifyBytes(file, bytes);
    verified.set(file.path, bytes);
  }
  return verified;
}
function verifyBytes(file, bytes) {
  if (bytes.length > MAX_FILE_BYTES) {
    throw new AppsInstallError("INTEGRITY_FAILED", `${file.path} is ${bytes.length} bytes, above the ${MAX_FILE_BYTES} byte limit`);
  }
  if (bytes.length !== file.size || sha256Hex(bytes) !== file.sha256) {
    throw new AppsInstallError("INTEGRITY_FAILED", `${file.path} does not match the pinned sha256 and size`);
  }
}
function splitStatements(sql) {
  let stripped = "";
  let inQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") inQuote = !inQuote;
    if (!inQuote && ch === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      stripped += "\n";
      continue;
    }
    stripped += ch;
  }
  return stripped.split(";").map((statement) => statement.replace(/\s+/g, " ").trim()).filter((statement) => statement.length > 0);
}
var TABLE_FORM = /^CREATE TABLE IF NOT EXISTS ([A-Za-z_][A-Za-z0-9_]*) \(.*\)$/i;
var INDEX_FORM = /^CREATE INDEX IF NOT EXISTS ([A-Za-z_][A-Za-z0-9_]*) ON [A-Za-z_][A-Za-z0-9_]*\([A-Za-z_][A-Za-z0-9_, ]*\)$/i;
var VIEW_FORM = /^CREATE VIEW IF NOT EXISTS ([A-Za-z_][A-Za-z0-9_]*) AS SELECT .+$/i;
function planDdl(schemaSql) {
  const tables = [];
  const views = [];
  const statements = [];
  for (const statement of splitStatements(schemaSql)) {
    const table = TABLE_FORM.exec(statement);
    const index = INDEX_FORM.exec(statement);
    const view = VIEW_FORM.exec(statement);
    if (table) {
      tables.push(table[1]);
      statements.push(statement);
    } else if (index) {
      statements.push(statement);
    } else if (view) {
      views.push(view[1]);
      statements.push(`DROP VIEW IF EXISTS ${view[1]}`, statement);
    } else {
      throw new AppsInstallError("DDL_REFUSED", `Pinned schema statement is not an allowed form: ${statement.slice(0, 80)}`);
    }
  }
  return { tables, views, statements };
}
async function applySchema(plan, io) {
  let existing;
  try {
    existing = new Set(await io.sqlTableNames());
  } catch (error) {
    throw new AppsInstallError("SQL_FAILED", `Could not list tables: ${errorMessage(error)}`);
  }
  for (const statement of plan.statements) {
    try {
      await io.sqlExecute(statement);
    } catch (error) {
      throw new AppsInstallError("SQL_FAILED", `Schema statement failed: ${errorMessage(error)}`);
    }
  }
  return {
    tablesCreated: plan.tables.filter((name) => !existing.has(name)),
    viewsRecreated: [...plan.views]
  };
}
function knowledgePaths(app) {
  const paths = app.files.map((file) => file.path).filter((path) => path.startsWith("knowledge/"));
  return [...paths.filter((path) => path !== "knowledge/index.md"), ...paths.filter((path) => path === "knowledge/index.md")];
}
async function inspectKnowledge(appId, app, verified, io) {
  const missing = [];
  const unchanged = [];
  const conflicts = [];
  for (const path of knowledgePaths(app)) {
    const current = await readKv(`${appId}/${path}`, io);
    if (current === void 0) missing.push(path);
    else if (bytesEqual(current, verified.get(path))) unchanged.push(path);
    else conflicts.push(path);
  }
  return { missing, unchanged, conflicts };
}
async function createMissing(appId, missing, verified, io) {
  const written = [];
  const unchanged = [];
  const conflicts = [];
  for (const path of missing) {
    const key = `${appId}/${path}`;
    const bytes = verified.get(path);
    const outcome = await createKv(key, bytes, io);
    if (outcome === "created") {
      written.push(path);
      continue;
    }
    const raced = await readKv(key, io);
    if (raced !== void 0 && bytesEqual(raced, bytes)) unchanged.push(path);
    else conflicts.push(path);
  }
  return { written, unchanged, conflicts };
}
async function readKv(key, io) {
  try {
    return await io.kvGet(key);
  } catch (error) {
    throw new AppsInstallError("KV_FAILED", `Could not read ${key}: ${errorMessage(error)}`);
  }
}
async function checkInstallRecord(appId, app, io) {
  const key = `${appId}/app/install.json`;
  const bytes = await readKv(key, io);
  if (bytes === void 0) return;
  const digest = installRecordDigest(bytes);
  if (digest === void 0) {
    throw new AppsInstallError("INSTALL_RECORD_INVALID", `${key} is not an install record with a digest`);
  }
  if (digest !== app.bundleDigest) {
    throw new AppsInstallError(
      "INSTALL_RECORD_MISMATCH",
      `${key} names bundle ${digest}, but this CLI pins ${app.bundleDigest}; update the CLI before installing`
    );
  }
}
function installRecordDigest(bytes) {
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return void 0;
  }
  if (typeof parsed !== "object" || parsed === null || !("digest" in parsed)) return void 0;
  return typeof parsed.digest === "string" ? parsed.digest : void 0;
}
async function createKv(key, bytes, io) {
  try {
    return await io.kvCreate(key, bytes);
  } catch (error) {
    throw new AppsInstallError("KV_FAILED", `Could not write ${key}: ${errorMessage(error)}`);
  }
}
async function installApp(appId, io, lookup = pinnedApp) {
  const app = lookup(appId);
  if (!app) throw new AppsInstallError("UNKNOWN_APP", `No pinned catalog entry for ${appId}`);
  const verified = await fetchVerified(app, io);
  await checkInstallRecord(appId, app, io);
  const schemaSql = new TextDecoder("utf-8", { fatal: true }).decode(verified.get("schema.sql"));
  const plan = planDdl(schemaSql);
  const inspected = await inspectKnowledge(appId, app, verified, io);
  const created = await createMissing(appId, inspected.missing, verified, io);
  let schema;
  try {
    schema = await applySchema(plan, io);
  } catch (error) {
    if (error instanceof AppsInstallError) {
      throw new AppsInstallError(error.code, `notes saved; tables not set up: run again. ${error.message}`);
    }
    throw error;
  }
  return {
    appId,
    status: created.written.length > 0 ? "installed" : "already",
    database: app.database,
    filesWritten: created.written,
    filesUnchanged: [...inspected.unchanged, ...created.unchanged],
    conflicts: [...inspected.conflicts, ...created.conflicts],
    tablesCreated: schema.tablesCreated,
    viewsRecreated: schema.viewsRecreated
  };
}
export {
  AppsInstallError,
  MAX_FILE_BYTES,
  applySchema,
  fetchVerified,
  installApp,
  planDdl,
  sha256Hex,
  splitStatements
};
//# sourceMappingURL=apps-install-D2CFWLMI.js.map