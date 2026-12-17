import {
  CARD_MD_RESOURCE,
  DEFAULT_CARD_MD,
  cardMdChangedText,
  cardMdOrDefaultForPublish,
  copyCardMdToAgent,
  markDefault,
  rememberCardMdVersion,
  wrapDeliverWithAutoAck
} from "./chunk-2TUFY7KO.js";
import {
  resolveFeedSpace
} from "./chunk-RI3W7MFY.js";
import {
  parseFeedRunner,
  printFeedResponse,
  runFeedRunner
} from "./chunk-M637KKMI.js";
import {
  deliverFeedWebhook,
  resolveFeedWebhookConfig
} from "./chunk-XGEK6ZJT.js";
import {
  registerFeedCommand
} from "./chunk-BVIWYPC2.js";
import {
  FEED_WATCH_SERVICE_NAMESPACE,
  assertAbsoluteCleanPath,
  assertCleanValue,
  buildWatchServiceEnv,
  getWatchServiceStatus,
  installWatchService,
  linuxLingerNotice,
  resolveExecutableOnPath,
  resolveWatchServiceAction,
  sanitizeServiceName,
  uninstallWatchService,
  validateServiceName
} from "./chunk-RLIA2PNE.js";
import {
  revokeIssuedDelegation
} from "./chunk-TGWAANR3.js";
import {
  parseExpiry
} from "./chunk-GHRMMBVK.js";
import {
  external_exports
} from "./chunk-DPEB6NTC.js";
import {
  ensureAuthenticated
} from "./chunk-QE32MJE2.js";
import "./chunk-WUXQALN5.js";
import "./chunk-MY7CUJXD.js";
import "./chunk-DKEVHDDS.js";
import "./chunk-ZEZ2XNH6.js";
import "./chunk-GKF5TURW.js";
import "./chunk-CW7E22B3.js";
import "./chunk-PRAK6ZNZ.js";
import "./chunk-EKW73P7E.js";
import "./chunk-RZFWFI6K.js";
import "./chunk-56OH6RE7.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-3U543KD5.js";
import "./chunk-GWQ5AJFO.js";
import "./chunk-KI25FZKD.js";
import {
  ProfileManager
} from "./chunk-CSLBAIFQ.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  cliErrorFromService,
  handleError,
  wrapError
} from "./chunk-TI2LCSFB.js";
import {
  CONFIG_DIR,
  ExitCode,
  output,
  outputJson,
  safeInline
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/feed.ts
import { readFile as readFile2 } from "fs/promises";
import { dirname as dirname4, join as join2, resolve as resolve3 } from "path";
import { parseSpaceUri as parseSpaceUri2 } from "@tinycloud/sdk-core";
import { namedProfilePath } from "@tinycloud/operations/state";
import {
  appendFeedMessage,
  appendFeedResponse,
  feedHandlingSchema,
  feedResourceNames as feedResourceNames2,
  feedResponsePayloadSchema as feedResponsePayloadSchema2,
  getFeedCardState,
  initializeFeedDatabases as initializeFeedDatabases2,
  listFeedCards,
  listFeedResponses as listFeedResponses2,
  listenFeedResponses,
  newFeedMessageSchema as newFeedMessageSchema2,
  newFeedResponseSchema as newFeedResponseSchema2,
  publishFeedCard as publishFeedCard3,
  readFeedCardMd,
  readFeedResponsePayload,
  recordFeedHandling as recordFeedHandling2,
  resolveFeedCard
} from "@tinycloud/sdk-services/feed";

// src/feed/local.ts
import { chmod, mkdir } from "fs/promises";
import { dirname } from "path";
async function openFeedHandoff(path) {
  const bun = "Bun" in globalThis;
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (!bun && !(major > 22 || major === 22 && minor >= 13)) {
    throw new Error("Feed watch requires Bun or Node.js 22.13+ for its durable SQLite handoff");
  }
  await mkdir(dirname(path), { recursive: true, mode: 448 });
  const specifier = [bun ? "bun" : "node", "sqlite"].join(":");
  const module = await import(specifier);
  const Database = bun ? module.Database : module.DatabaseSync;
  const database = new Database(path);
  await chmod(path, 384);
  database.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000");
  const failure = (error) => ({
    ok: false,
    error: { code: "SQL_ERROR", message: error instanceof Error ? error.message : "Local handoff SQLite operation failed", service: "sql" }
  });
  const run = (sql, params = []) => {
    const result = database.prepare(sql).run(...params);
    return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
  };
  return {
    close: () => database.close(),
    handle: {
      query: async (sql, params = []) => {
        try {
          const records = database.prepare(sql).all(...params);
          const columns = records[0] ? Object.keys(records[0]) : [];
          return { ok: true, data: { columns, rows: records.map((row) => columns.map((column) => row[column])), rowCount: records.length } };
        } catch (error) {
          return failure(error);
        }
      },
      execute: async (sql, params) => {
        try {
          return { ok: true, data: run(sql, params) };
        } catch (error) {
          return failure(error);
        }
      },
      batch: async (statements) => {
        try {
          database.exec("BEGIN IMMEDIATE");
          const results = statements.map((statement) => run(statement.sql, statement.params));
          database.exec("COMMIT");
          return { ok: true, data: { results } };
        } catch (error) {
          if (database) {
            try {
              database.exec("ROLLBACK");
            } catch {
            }
          }
          return failure(error);
        }
      }
    }
  };
}

// src/feed/service.ts
import { dirname as dirname2, resolve } from "path";
var defaultFeedServiceName = (profile, agent) => sanitizeServiceName(profile, agent);
var resolveFeedServiceAction = resolveWatchServiceAction;
function buildFeedServiceEnv(env = process.env, tcHome = dirname2(CONFIG_DIR)) {
  const out = buildWatchServiceEnv(env, tcHome);
  delete out.COURIER_HOME;
  return out;
}
function buildFeedWatchArgv(input) {
  const execPath = assertAbsoluteCleanPath(input.execPath, "node executable");
  const entryScript = assertAbsoluteCleanPath(input.entryScript, "CLI entrypoint");
  const handoffPath = assertAbsoluteCleanPath(input.handoffPath, "--handoff path");
  const argv = [
    execPath,
    entryScript,
    "--profile",
    assertCleanValue(input.profile, "--profile")
  ];
  if (input.host) {
    argv.push("--host", assertCleanValue(input.host, "--host"));
  }
  if (input.retry === false) {
    argv.push("--no-retry");
  }
  argv.push(
    "feed",
    "watch",
    "--agent",
    assertCleanValue(input.agent, "--agent"),
    "--space",
    assertCleanValue(input.space, "--space"),
    "--recipient",
    assertCleanValue(input.recipient, "--recipient"),
    "--handoff",
    handoffPath
  );
  if (input.runnerArgv) {
    const [bin, ...rest] = input.runnerArgv;
    const pinned = [resolveExecutableOnPath(bin, input.pathEnv), ...rest];
    argv.push("--runner", assertCleanValue(JSON.stringify(pinned), "--runner"));
  }
  if (input.webhookUrl) {
    argv.push("--webhook", assertCleanValue(input.webhookUrl, "--webhook"));
    if (input.webhookSecretFile) {
      argv.push("--webhook-secret-file", assertAbsoluteCleanPath(resolve(input.webhookSecretFile), "--webhook-secret-file"));
    }
    if (input.webhookFormat) {
      argv.push("--webhook-format", assertCleanValue(input.webhookFormat, "--webhook-format"));
    }
  }
  if (input.autoAck) {
    argv.push("--auto-ack");
  }
  return argv;
}
function installFeedWatchService(options) {
  return installWatchService({ ...options, namespace: FEED_WATCH_SERVICE_NAMESPACE });
}
function uninstallFeedWatchService(options) {
  return uninstallWatchService({ ...options, namespace: FEED_WATCH_SERVICE_NAMESPACE });
}
function getFeedWatchServiceStatus(options) {
  return getWatchServiceStatus({ ...options, namespace: FEED_WATCH_SERVICE_NAMESPACE });
}

// src/feed/connection.ts
var FEED_PREFIX = "xyz.tinycloud.tinychat/feed";
var FEED_REGISTRY = "xyz.tinycloud.tinychat/home_feed";
function value(result) {
  if (!result.ok) throw cliErrorFromService(result.error);
  return result.data;
}
async function connectFeedAgent(registry, source, activate) {
  value(await registry.execute(`CREATE TABLE IF NOT EXISTS feed_agents (
    agent_id TEXT PRIMARY KEY, agent_did TEXT NOT NULL, label TEXT NOT NULL,
    output_resource TEXT NOT NULL UNIQUE, response_resource TEXT NOT NULL UNIQUE,
    authorization_json TEXT NOT NULL
  )`));
  value(await registry.execute(`CREATE TABLE IF NOT EXISTS feed_agent_bindings (
    agent_id TEXT PRIMARY KEY, agent_did TEXT NOT NULL,
    output_resource TEXT NOT NULL UNIQUE, response_resource TEXT NOT NULL UNIQUE
  )`));
  value(await registry.execute(`INSERT INTO feed_agent_bindings
    (agent_id, agent_did, output_resource, response_resource)
    SELECT agent_id, agent_did, output_resource, response_resource FROM feed_agents WHERE agent_id = ?
    ON CONFLICT DO NOTHING`, [source.sourceId]));
  value(await registry.execute(`INSERT INTO feed_agent_bindings
    (agent_id, agent_did, output_resource, response_resource) VALUES (?, ?, ?, ?)
    ON CONFLICT DO NOTHING`, [source.sourceId, source.agentDid, source.output.database, source.responses.database]));
  const binding = value(await registry.query(
    "SELECT agent_did, output_resource, response_resource FROM feed_agent_bindings WHERE agent_id = ?",
    [source.sourceId]
  )).rows[0];
  if (!binding || binding[0] !== source.agentDid || binding[1] !== source.output.database || binding[2] !== source.responses.database) {
    throw new Error("The owner feed token or resources are already bound to another agent identity");
  }
  const existing = value(await registry.query(
    "SELECT agent_did, output_resource, response_resource FROM feed_agents WHERE agent_id = ?",
    [source.sourceId]
  )).rows[0];
  if (existing && (existing[0] !== source.agentDid || existing[1] !== source.output.database || existing[2] !== source.responses.database)) {
    throw new Error("The owner feed registry does not match the reserved binding");
  }
  const grant = await activate();
  const provenance = JSON.stringify(grant);
  const saved = value(await registry.execute(
    `INSERT INTO feed_agents
    (agent_id, agent_did, label, output_resource, response_resource, authorization_json)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (agent_id) DO UPDATE SET
    label = excluded.label, authorization_json = excluded.authorization_json
    WHERE feed_agents.agent_did = excluded.agent_did AND feed_agents.output_resource = excluded.output_resource
    AND feed_agents.response_resource = excluded.response_resource`,
    [source.sourceId, source.agentDid, source.label, source.output.database, source.responses.database, provenance]
  ));
  if (saved.changes !== 1) throw new Error("The activated grant was not registered under its reserved feed binding");
  const confirmed = value(await registry.query(
    "SELECT agent_did, output_resource, response_resource, authorization_json FROM feed_agents WHERE agent_id = ?",
    [source.sourceId]
  )).rows[0];
  if (!confirmed || confirmed[0] !== source.agentDid || confirmed[1] !== source.output.database || confirmed[2] !== source.responses.database || confirmed[3] !== provenance) {
    throw new Error("The owner feed registry did not confirm the activated grant provenance");
  }
  return grant;
}
function feedAgentPermissions(space, resources) {
  return [
    { service: "tinycloud.sql", space, path: resources.outputResource, actions: ["tinycloud.sql/read", "tinycloud.sql/write"] },
    { service: "tinycloud.sql", space, path: resources.responseResource, actions: ["tinycloud.sql/read"] },
    { service: "tinycloud.hooks", space, path: `sql/${resources.responseResource}`, actions: ["tinycloud.hooks/subscribe"] }
  ];
}

// src/feed/disconnect.ts
async function disconnectFeedAgent(registry, agentId, revoke) {
  const found = await registry.query("SELECT authorization_json FROM feed_agents WHERE agent_id = ?", [agentId]);
  if (!found.ok && !/no such table/i.test(found.error.message)) throw cliErrorFromService(found.error);
  const row = found.ok ? found.data.rows[0] : void 0;
  if (!row) {
    throw new CLIError("FEED_AGENT_NOT_FOUND", `No agent is connected under the feed token "${agentId}". Nothing was changed.`, ExitCode.NOT_FOUND);
  }
  const authorization = row[0];
  let cid;
  try {
    const parsed = JSON.parse(authorization);
    if (parsed !== null && typeof parsed === "object" && "cid" in parsed) cid = parsed.cid;
  } catch {
    cid = void 0;
  }
  if (typeof cid !== "string" || cid === "") {
    throw new CLIError("FEED_GRANT_UNREADABLE", `The registry row for "${agentId}" has no readable grant ID, so the grant can't be revoked from it. Nothing was changed.`, ExitCode.ERROR);
  }
  let nodeHadNoGrant = false;
  try {
    await revoke(cid);
  } catch (error) {
    if (!(error instanceof CLIError) || error.code !== "TARGET_NOT_FOUND") throw error;
    nodeHadNoGrant = true;
  }
  const removed = await registry.execute("DELETE FROM feed_agents WHERE agent_id = ? AND authorization_json = ?", [agentId, authorization]);
  if (!removed.ok) throw cliErrorFromService(removed.error);
  return nodeHadNoGrant ? { agentId, cid, revoked: false, nodeHadNoGrant: true, removed: true } : { agentId, cid, revoked: true, removed: true };
}

// src/feed/export.ts
import { createHash, randomUUID } from "crypto";
import { isUtf8 } from "buffer";
import { constants } from "fs";
import { link, lstat, open, readFile, readlink, realpath, rm, unlink } from "fs/promises";
import { basename, dirname as dirname3, join, resolve as resolve2 } from "path";
var RawExportRefusal = class extends Error {
};
function refuse(message) {
  throw new RawExportRefusal(message);
}
function checkAbort(signal) {
  if (signal?.aborted) refuse("Raw snapshot export was cancelled.");
}
function strongETag(etag) {
  return typeof etag === "string" && /^"[\x21\x23-\x7e\x80-\xff]*"$/.test(etag);
}
function rawRow(sourceKey, sourceArea, value4) {
  return {
    sourceKey,
    sourceArea,
    encoding: "base64",
    rawBase64: Buffer.from(value4.buffer, value4.byteOffset, value4.byteLength).toString("base64"),
    sha256: createHash("sha256").update(value4).digest("hex")
  };
}
function pageProof(page, inputCursor) {
  return {
    ...inputCursor === void 0 ? {} : { inputCursor },
    cursor: page.cursor,
    more: page.more,
    source: { ...page.source },
    authority: { ...page.authority }
  };
}
function validateScope(page, options, nodeDid) {
  if (!page.source.nodeDid || page.source.space !== options.sourceSpace || page.source.prefix !== options.prefix || nodeDid !== void 0 && page.source.nodeDid !== nodeDid) {
    refuse("The raw source scope changed or did not match the requested space and prefix.");
  }
}
function claimSourceKey(keys, key) {
  if (!key || keys.has(key)) refuse("Raw capture contains duplicate or conflicting source identities.");
  keys.add(key);
}
async function assertUnusedOutput(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  refuse("Raw export output already exists; choose an unused output path.");
}
async function assertTrustedDirectoryChain(directory, uid, leaf = true, childUid, linkDepth = 0) {
  let path = directory;
  while (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  for (; ; ) {
    const entry = await lstat(path);
    if (!Number.isSafeInteger(entry.uid) || !Number.isSafeInteger(entry.mode) || entry.uid !== uid && entry.uid !== 0) {
      refuse("Raw export requires directories owned by the effective user or root.");
    }
    if (entry.isSymbolicLink()) {
      if (linkDepth >= 40) refuse("Raw export cannot verify cyclic or excessively nested directory aliases.");
      const targetBytes = await readlink(path, { encoding: "buffer" });
      if (!isUtf8(targetBytes)) refuse("Raw export cannot verify a directory alias with an invalid UTF-8 target.");
      const target = targetBytes.toString("utf8");
      await assertTrustedDirectoryChain(
        target.startsWith("/") ? target : `${dirname3(path)}/${target}`,
        uid,
        leaf,
        childUid,
        linkDepth + 1
      );
    } else {
      if (!entry.isDirectory() || leaf && entry.uid !== uid) {
        refuse("Raw export requires an output directory owned by the effective user.");
      }
      if ((entry.mode & 18) !== 0 && (leaf || (entry.mode & 512) === 0 || childUid !== uid && childUid !== 0)) {
        refuse("Raw export refuses an output path writable or replaceable by other users.");
      }
    }
    const parent = dirname3(path);
    if (parent === path) return;
    childUid = entry.uid;
    path = parent;
    leaf = false;
  }
}
async function assertTrustedOutputDirectory(directory) {
  if (typeof process.geteuid !== "function") refuse("Raw export requires verifiable POSIX ownership.");
  const uid = process.geteuid();
  if (!Number.isSafeInteger(uid) || uid < 0) refuse("Raw export cannot verify the effective filesystem owner.");
  await assertTrustedDirectoryChain(directory, uid);
  const physical = await realpath(directory);
  if (physical !== directory) await assertTrustedDirectoryChain(physical, uid);
}
async function sidecarRows(options, keys) {
  if (options.sidecarsFile === void 0) return [];
  const config = JSON.parse(await readFile(options.sidecarsFile, { encoding: "utf8", signal: options.signal }));
  if (!Array.isArray(config)) refuse("Raw export sidecar configuration must be an array of explicit source records.");
  const rows = [];
  for (const value4 of config) {
    checkAbort(options.signal);
    if (value4 === null || typeof value4 !== "object" || typeof value4.sourceKey !== "string" || typeof value4.path !== "string" || !value4.path || !["watch-state", "thread-watch-state", "expiry-state"].includes(value4.sourceArea)) {
      refuse("Raw export sidecar configuration contains an invalid explicit source record.");
    }
    const sidecar = value4;
    claimSourceKey(keys, sidecar.sourceKey);
    const path = resolve2(dirname3(options.sidecarsFile), sidecar.path);
    const data = await readFile(path, { signal: options.signal });
    rows.push(rawRow(sidecar.sourceKey, sidecar.sourceArea, data));
  }
  return rows;
}
async function publishSnapshot(outFile, snapshot, signal) {
  const parentPath = dirname3(outFile);
  await assertTrustedOutputDirectory(parentPath);
  const parent = await open(parentPath, constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0));
  const temporary = join(parentPath, `.${basename(outFile)}.${randomUUID()}.tmp`);
  let created = false;
  try {
    const identity2 = await parent.stat();
    const assertStableParent = async () => {
      const current = await lstat(parentPath);
      if (!current.isDirectory() || current.dev !== identity2.dev || current.ino !== identity2.ino) {
        refuse("The raw export output directory changed during publication.");
      }
    };
    await assertStableParent();
    const file = await open(temporary, "wx", 384);
    created = true;
    try {
      await file.chmod(384);
      await file.writeFile(`${JSON.stringify(snapshot)}
`);
      await file.sync();
    } finally {
      await file.close();
    }
    checkAbort(signal);
    await assertStableParent();
    await link(temporary, outFile);
    await unlink(temporary);
    await assertStableParent();
    await parent.sync();
  } finally {
    if (created) await rm(temporary, { force: true }).catch(() => void 0);
    await parent.close();
  }
}
async function exportFeedRawSnapshot(options) {
  try {
    if (!/^tinycloud:[^\s:]+(?::[^\s:]+)+$/.test(options.sourceSpace) || !options.prefix || options.prefix.startsWith("/") || !options.prefix.endsWith("/") || !options.outFile || options.outFile === "-") {
      refuse("Raw export requires an explicit full source-space URI, relative slash prefix and output file.");
    }
    checkAbort(options.signal);
    const outFile = resolve2(options.outFile);
    await assertTrustedOutputDirectory(dirname3(outFile));
    await assertUnusedOutput(outFile);
    const rows = [];
    const deletions = [];
    const pages = [];
    const keys = /* @__PURE__ */ new Set();
    const cursors = /* @__PURE__ */ new Set();
    let cursor;
    let nodeDid;
    for (; ; ) {
      checkAbort(options.signal);
      const result = await options.kv.changes({ prefix: options.prefix, cursor, limit: 500, signal: options.signal });
      checkAbort(options.signal);
      if (!result.ok) refuse("Could not read the raw change feed; explicit source read and sync authority are required.");
      const page = result.data;
      validateScope(page, options, nodeDid);
      nodeDid = page.source.nodeDid;
      pages.push(pageProof(page, cursor));
      for (const change of page.changes) {
        checkAbort(options.signal);
        if (!change.key.startsWith(options.prefix)) refuse("A raw change key falls outside the requested namespace.");
        claimSourceKey(keys, change.key);
        if (change.deleted) {
          deletions.push({ sourceKey: change.key, sourceArea: "kv", deleted: true });
          continue;
        }
        if (!strongETag(change.etag)) refuse("Raw capture requires strong source ETags.");
        const value4 = await options.kv.get(change.key, {
          prefix: "",
          binary: true,
          source: "network",
          signal: options.signal
        });
        checkAbort(options.signal);
        if (!value4.ok) refuse("Could not read a raw source value at its change-feed revision.");
        if (!(value4.data.data instanceof Uint8Array) || !strongETag(value4.data.headers.etag) || value4.data.headers.etag !== change.etag) {
          refuse("A raw source value changed during capture or did not provide matching strong ETags.");
        }
        rows.push({ ...rawRow(change.key, "kv", value4.data.data), etag: change.etag, metadata: { ...change.metadata } });
      }
      if (page.more && (page.cursor === cursor || cursors.has(page.cursor))) {
        refuse("Raw change-feed pagination did not advance its opaque cursor.");
      }
      cursor = page.cursor;
      if (!page.more) break;
      cursors.add(cursor);
    }
    rows.push(...await sidecarRows(options, keys));
    checkAbort(options.signal);
    const tailResult = await options.kv.changes({ prefix: options.prefix, cursor, limit: 500, signal: options.signal });
    checkAbort(options.signal);
    if (!tailResult.ok) refuse("Could not verify the final raw source cursor.");
    const tail = tailResult.data;
    validateScope(tail, options, nodeDid);
    if (tail.more || tail.changes.length !== 0 || tail.cursor !== cursor) {
      refuse("The raw source changed during capture; no complete snapshot was published.");
    }
    const snapshot = {
      format: "tinycloud.feed.raw-snapshot",
      formatVersion: 1,
      source: { spaceId: options.sourceSpace, namespace: options.prefix, snapshotId: randomUUID(), completePrefixSnapshot: true, cursor },
      frozenAt: (/* @__PURE__ */ new Date()).toISOString(),
      rows,
      deletions,
      proof: { pages, tail: pageProof(tail, cursor) }
    };
    await publishSnapshot(outFile, snapshot, options.signal);
    return { snapshotId: snapshot.source.snapshotId, outFile, rowCount: rows.length, deletionCount: deletions.length };
  } catch (error) {
    const message = error instanceof RawExportRefusal ? error.message : "Could not capture and durably publish the raw snapshot.";
    throw new CLIError("ERROR", message, ExitCode.ERROR);
  }
}

// src/feed/import.ts
import { createHash as createHash2 } from "crypto";
import { isDeepStrictEqual } from "util";
import { parseSpaceUri } from "@tinycloud/sdk-core";
import { ErrorCodes } from "@tinycloud/sdk-services";
import {
  feedCardSchema,
  feedResourceNames,
  feedResponsePayloadSchema,
  initializeFeedDatabases,
  newFeedMessageSchema,
  newFeedResponseSchema,
  restoreFeedRecords
} from "@tinycloud/sdk-services/feed";
var OWNER_RESOURCE = "xyz.tinycloud.tinychat/home_feed";
var FEED_PREFIX2 = "xyz.tinycloud.tinychat/feed";
var ARCHIVE_SCHEMA = `CREATE TABLE IF NOT EXISTS feed_owner_imports (
  source_space_id TEXT NOT NULL, namespace TEXT NOT NULL, snapshot_id TEXT NOT NULL,
  bundle_json TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(source_space_id,namespace,snapshot_id))`;
var text = external_exports.string().min(1);
var timestamp = external_exports.string().datetime({ offset: true });
var digest = external_exports.string().regex(/^[a-f0-9]{64}$/);
var identitySchema = external_exports.object({ cardId: text, revision: external_exports.number().int().positive().safe(), issuanceId: text }).strict();
var legacyRef = external_exports.object({ kind: text, id: text }).strict();
var classification = external_exports.enum(["card", "answer", "owner-state", "claim-decision", "group-preference", "thread", "receipt", "checkpoint", "quarantine"]);
function object(value4) {
  return value4 !== null && typeof value4 === "object" && !Array.isArray(value4);
}
function jsonValue(value4, active = /* @__PURE__ */ new Set()) {
  if (value4 === null || typeof value4 === "string" || typeof value4 === "boolean") return true;
  if (typeof value4 === "number") return Number.isFinite(value4);
  if (typeof value4 !== "object" || active.has(value4)) return false;
  if (!Array.isArray(value4) && Object.getPrototypeOf(value4) !== Object.prototype && Object.getPrototypeOf(value4) !== null) return false;
  active.add(value4);
  const valid = Array.isArray(value4) ? value4.every((item) => jsonValue(item, active)) : object(value4) && Object.keys(value4).every((key) => jsonValue(value4[key], active));
  active.delete(value4);
  return valid;
}
var opaque = external_exports.custom(jsonValue);
var opaqueObject = external_exports.custom((value4) => object(value4) && jsonValue(value4));
function identity(value4) {
  return identitySchema.safeParse(value4).success;
}
function onlyParsedKeys(value4, parsed) {
  return Object.keys(value4).every((key) => Object.prototype.hasOwnProperty.call(parsed, key));
}
var cardSchema = external_exports.custom((value4) => {
  const parsed = feedCardSchema.safeParse(value4);
  if (!parsed.success || !object(value4) || !identity({ cardId: parsed.data.cardId, revision: parsed.data.revision, issuanceId: parsed.data.issuanceId }) || !onlyParsedKeys(value4, parsed.data)) return false;
  return value4.choices === void 0 || Array.isArray(value4.choices) && value4.choices.every((choice) => object(choice) && Object.keys(choice).every((key) => key === "id" || key === "label"));
});
var headerParser = external_exports.union([newFeedMessageSchema, newFeedResponseSchema]);
var headerSchema = external_exports.custom((value4) => {
  const parsed = headerParser.safeParse(value4);
  return parsed.success && object(value4) && onlyParsedKeys(value4, parsed.data) && identity({ cardId: parsed.data.cardId, revision: parsed.data.revision, issuanceId: parsed.data.issuanceId });
});
var typedPayload = external_exports.object({
  sitrep: external_exports.object({ version: external_exports.literal(1), record: opaqueObject }).strict(),
  source: external_exports.object({ label: external_exports.string(), ref: text }).strict(),
  report: external_exports.object({ label: external_exports.string(), url: text }).strict().optional(),
  project: external_exports.string().optional()
}).strict();
var publisherSchema = external_exports.object({ publisherId: text, agentId: text, agentDid: text, outputResource: text, responseResource: text }).strict();
var bundleSchema = external_exports.object({
  formatVersion: external_exports.literal(1),
  modelVersion: external_exports.literal(1),
  frozenAt: timestamp,
  source: external_exports.object({ spaceId: text, namespace: text.endsWith("/"), snapshotId: text, completePrefixSnapshot: external_exports.boolean(), previousSnapshotId: text.optional(), cursor: opaque.optional(), revision: opaque.optional() }).strict(),
  origins: external_exports.array(external_exports.object({ path: text, sha256: digest }).strict()),
  sourceRows: external_exports.array(external_exports.object({ sourceKey: text, sourceArea: external_exports.enum(["kv", "watch-state", "thread-watch-state", "expiry-state"]), encoding: external_exports.literal("base64"), rawBase64: external_exports.string(), sha256: digest, classification }).strict()),
  publishers: external_exports.array(publisherSchema),
  recipients: external_exports.array(external_exports.object({ recipientKey: text, legacyName: text, runtimeTarget: external_exports.object({ agentId: text.refine((id) => id !== "*"), provider: text.optional() }).strict().optional() }).strict()),
  routes: external_exports.array(external_exports.object({ sourceKey: text, card: legacyRef, recipientKeys: external_exports.array(text), fallbackRecipientKeys: external_exports.array(text), unresolvedRecipients: external_exports.array(text) }).strict()),
  cards: external_exports.array(external_exports.object({ sourceKey: text, publisherId: text, identity: identitySchema, record: opaqueObject, canonicalCard: cardSchema, needsAction: external_exports.boolean(), currentAnswerSourceKey: text.optional(), foldedInto: legacyRef.optional(), attention: external_exports.enum(["needs-action", "information", "handled", "expired", "snoozed", "closed", "not-needed", "waiting-on-owner"]) }).strict()),
  ownerResponses: external_exports.array(external_exports.object({ sourceKey: text, eventKey: text, publisherId: text, card: legacyRef, response: headerSchema, payload: feedResponsePayloadSchema.optional(), ownerEventKind: external_exports.enum(["answer", "state", "claim", "thread", "note", "hold-notice"]), legacyAnswer: opaqueObject.optional(), restoreTarget: external_exports.enum(["agent-response", "owner-only"]), recipientKeys: external_exports.array(text), unresolvedRecipients: external_exports.array(text) }).strict()),
  ownerState: external_exports.array(external_exports.discriminatedUnion("type", [
    external_exports.object({ sourceKey: text, type: external_exports.literal("state"), value: opaqueObject }).strict(),
    external_exports.object({ sourceKey: text, type: external_exports.literal("claim-decision"), card: legacyRef, value: opaqueObject }).strict(),
    external_exports.object({ sourceKey: text, type: external_exports.literal("group-preference"), value: opaqueObject }).strict()
  ])),
  threads: external_exports.array(external_exports.object({ sourceKey: text, publisherId: text, identity: identitySchema, message: opaqueObject }).strict()),
  deliveries: external_exports.array(external_exports.object({ sourceKey: text, eventSourceKey: text, eventKey: text, publisherId: text, identity: identitySchema, responseId: text, recipientKey: text, recipient: text, state: external_exports.enum(["pending", "held", "delivered", "unconfirmed", "refused"]), routedTo: external_exports.enum(["owner", "xo"]), at: external_exports.string().optional(), reason: external_exports.string().optional(), evidence: external_exports.enum(["explicit", "sent-without-confirmation", "historical-cursor"]), dispatch: external_exports.enum(["never", "resolved-pending", "held"]), dispatchBefore: timestamp.nullable(), originalReceipt: opaque }).strict()),
  checkpoints: external_exports.array(external_exports.object({ sourceKey: text, type: external_exports.enum(["answer-cursor", "claim-cursor", "task-steps", "task-closed", "thread-cursor", "expiry-grace", "expiry-notice", "chat-receipt", "hold-actions"]), value: opaque }).strict()),
  deletions: external_exports.array(external_exports.object({ sourceKey: text, classification, previousSha256: digest.optional(), deletedAt: external_exports.string().optional() }).strict()),
  quarantine: external_exports.array(external_exports.object({ sourceKey: text, reason: external_exports.enum(["unknown", "invalid", "ambiguous-reference", "orphan-reference", "unmapped-publisher", "unresolved-issuance", "unsupported-receipt"]), detail: external_exports.string() }).strict())
}).strict();
function refuse2() {
  throw new CLIError(ErrorCodes.INVALID_INPUT, "Prepared feed bundle is structurally inconsistent");
}
function sameIdentity(a, b) {
  return a.cardId === b.cardId && a.revision === b.revision && a.issuanceId === b.issuanceId;
}
function sameJSON(a, b) {
  return isDeepStrictEqual(a, b);
}
function cardKey(publisher, value4) {
  return JSON.stringify([publisher, value4.cardId, value4.revision, value4.issuanceId]);
}
function unique(values, key) {
  const map = /* @__PURE__ */ new Map();
  for (const value4 of values) {
    const id = key(value4);
    if (map.has(id)) refuse2();
    map.set(id, value4);
  }
  return map;
}
function validateBundle(input) {
  try {
    const bundle = bundleSchema.parse(input);
    if (bundle.source.previousSnapshotId === bundle.source.snapshotId) refuse2();
    unique(bundle.origins, (origin) => origin.path);
    for (const origin of bundle.origins) if (origin.path.startsWith("/") || origin.path.split("/").includes("..")) refuse2();
    const rows = unique(bundle.sourceRows, (row) => row.sourceKey);
    const decoded = /* @__PURE__ */ new Map();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for (const row of rows.values()) {
      if (row.sourceArea === "kv" && !row.sourceKey.startsWith(bundle.source.namespace)) refuse2();
      const bytes = Buffer.from(row.rawBase64, "base64");
      if (bytes.toString("base64") !== row.rawBase64 || createHash2("sha256").update(bytes).digest("hex") !== row.sha256) refuse2();
      if (row.classification !== "quarantine") {
        const value4 = JSON.parse(decoder.decode(bytes));
        if (!jsonValue(value4)) refuse2();
        decoded.set(row.sourceKey, value4);
      }
    }
    const publishers = unique(bundle.publishers, (publisher) => publisher.publisherId);
    unique(bundle.publishers, (publisher) => publisher.agentId);
    const recipients = unique(bundle.recipients, (recipient) => recipient.recipientKey);
    const cards = unique(bundle.cards, (card) => card.sourceKey);
    unique(bundle.cards, (card) => cardKey(card.publisherId, card.identity));
    const keys = (values) => {
      unique(values, (value4) => value4);
      for (const key of values) if (!recipients.has(key)) refuse2();
    };
    for (const card of cards.values()) {
      const raw = decoded.get(card.sourceKey);
      if (!rows.has(card.sourceKey) || !publishers.has(card.publisherId) || !object(raw) || typeof card.record.kind !== "string" || typeof card.record.id !== "string" || raw.kind !== card.record.kind || raw.id !== card.record.id || card.sourceKey !== `${bundle.source.namespace}board/${card.record.kind}/${card.record.id}.json` || !sameIdentity(card.identity, card.canonicalCard) || card.canonicalCard.kind !== card.record.kind) refuse2();
      const payload = typedPayload.parse(card.canonicalCard.payload);
      if (payload.source.ref !== card.sourceKey || !sameJSON(payload.sitrep.record, card.record) || card.currentAnswerSourceKey !== void 0 && !rows.has(card.currentAnswerSourceKey)) refuse2();
    }
    unique(bundle.routes, (route) => route.sourceKey);
    for (const route of bundle.routes) {
      const card = cards.get(route.sourceKey);
      if (!card || card.record.kind !== route.card.kind || card.record.id !== route.card.id) refuse2();
      keys(route.recipientKeys);
      keys(route.fallbackRecipientKeys);
    }
    const responses = unique(bundle.ownerResponses, (event) => event.response.responseId);
    unique(bundle.ownerResponses, (event) => event.eventKey);
    for (const event of responses.values()) {
      if (!rows.has(event.sourceKey) || !publishers.has(event.publisherId)) refuse2();
      keys(event.recipientKeys);
      if (event.restoreTarget === "agent-response" && !event.recipientKeys.some((key) => recipients.get(key)?.runtimeTarget)) refuse2();
    }
    for (const delivery of bundle.deliveries) {
      const event = responses.get(delivery.responseId);
      const recipient = recipients.get(delivery.recipientKey);
      if (!rows.has(delivery.sourceKey) || !rows.has(delivery.eventSourceKey) || !event || !recipient || delivery.publisherId !== event.publisherId || delivery.eventSourceKey !== event.sourceKey || delivery.eventKey !== event.eventKey || !sameIdentity(delivery.identity, event.response) || !event.recipientKeys.includes(delivery.recipientKey)) refuse2();
      if (delivery.dispatch === "resolved-pending" && (!recipient.runtimeTarget || delivery.state !== "pending" || event.restoreTarget !== "agent-response")) refuse2();
      if (["delivered", "unconfirmed", "refused"].includes(delivery.state) && delivery.dispatch !== "never") refuse2();
    }
    for (const value4 of [...bundle.ownerState, ...bundle.checkpoints, ...bundle.quarantine]) if (!rows.has(value4.sourceKey)) refuse2();
    for (const thread of bundle.threads) if (!rows.has(thread.sourceKey) || !publishers.has(thread.publisherId)) refuse2();
    unique(bundle.deletions, (deletion) => deletion.sourceKey);
    return bundle;
  } catch {
    refuse2();
  }
}
function safeError(error) {
  const candidate = object(error) ? error.code : void 0;
  const code = typeof candidate === "string" && Object.prototype.hasOwnProperty.call(ErrorCodes, candidate) ? candidate : ErrorCodes.SQL_ERROR;
  const meta = object(error) && object(error.meta) ? error.meta : object(error) && object(error.metadata) ? error.metadata : void 0;
  const status = meta?.status;
  return cliErrorFromService({ code, message: "Could not import the prepared feed bundle", ...typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599 ? { meta: { status } } : {} });
}
function value2(result) {
  if (!result.ok) throw safeError(result.error);
  return result.data;
}
function privateDatabase(database) {
  return {
    query(sql, params, options) {
      return database.query(sql, params, { ...options, redactErrors: true });
    },
    execute: (sql, params, options) => database.execute(sql, params, { ...options, redactErrors: true }),
    batch: (statements, options) => database.batch(statements, { ...options, redactErrors: true })
  };
}
var registryRow = external_exports.tuple([text, text, text, text, text, text]);
async function verifyRegistry(owner, publishers) {
  const result = value2(await owner.query("SELECT agent_id, agent_did, label, output_resource, response_resource, authorization_json FROM feed_agents"));
  const registered = /* @__PURE__ */ new Map();
  const basenames = /* @__PURE__ */ new Set(["home_feed", "threads"]);
  for (const raw of result.rows) {
    const row = registryRow.parse(raw);
    if (registered.has(row[0])) refuse2();
    const expected = value2(feedResourceNames(FEED_PREFIX2, row[0]));
    if (row[3] !== expected.outputResource || row[4] !== expected.responseResource) refuse2();
    for (const resource of [row[3], row[4]]) {
      const basename2 = resource.split("/").at(-1);
      if (basenames.has(basename2)) refuse2();
      basenames.add(basename2);
    }
    registered.set(row[0], row);
  }
  for (const publisher of publishers) {
    const row = registered.get(publisher.agentId);
    if (!row || row[1] !== publisher.agentDid || row[3] !== publisher.outputResource || row[4] !== publisher.responseResource) refuse2();
  }
}
async function archiveRow(owner, bundle, snapshotId) {
  const rows = value2(await owner.query("SELECT bundle_json FROM feed_owner_imports WHERE source_space_id = ? AND namespace = ? AND snapshot_id = ?", [bundle.source.spaceId, bundle.source.namespace, snapshotId])).rows;
  if (rows.length > 1 || rows.length && typeof rows[0][0] !== "string") refuse2();
  return rows.length ? String(rows[0][0]) : void 0;
}
async function priorCards(owner, bundle, bytes) {
  const known = /* @__PURE__ */ new Map();
  const exists = value2(await owner.query("SELECT name FROM sqlite_schema WHERE type = 'table' AND name = ?", ["feed_owner_imports"])).rows.length > 0;
  if (!exists) {
    if (bundle.source.previousSnapshotId) refuse2();
    return known;
  }
  const current = await archiveRow(owner, bundle, bundle.source.snapshotId);
  if (current !== void 0 && current !== bytes) refuse2();
  const publishers = new Map(bundle.publishers.map((publisher) => [publisher.publisherId, publisher]));
  const visited = /* @__PURE__ */ new Set([bundle.source.snapshotId]);
  let predecessor = bundle.source.previousSnapshotId;
  while (predecessor) {
    if (visited.has(predecessor)) refuse2();
    visited.add(predecessor);
    const prior = await archiveRow(owner, bundle, predecessor);
    if (prior === void 0) refuse2();
    const parsed = JSON.parse(prior);
    const history = validateBundle(parsed);
    if (history.source.spaceId !== bundle.source.spaceId || history.source.namespace !== bundle.source.namespace || history.source.snapshotId !== predecessor) refuse2();
    for (const card of history.cards) {
      const publisher = history.publishers.find((item) => item.publisherId === card.publisherId);
      const currentPublisher = publishers.get(card.publisherId);
      if (!publisher || !currentPublisher || !sameJSON(publisher, currentPublisher)) continue;
      const key = cardKey(card.publisherId, card.identity);
      const previous = known.get(key);
      if (previous && !sameJSON(previous.canonicalCard, card.canonicalCard)) refuse2();
      known.set(key, card);
    }
    predecessor = history.source.previousSnapshotId;
  }
  return known;
}
function prepareRecords(bundle, known) {
  const records = /* @__PURE__ */ new Map();
  const included = /* @__PURE__ */ new Set();
  for (const publisher of bundle.publishers) records.set(publisher.publisherId, { cards: [], responses: [] });
  for (const card of bundle.cards) {
    const key = cardKey(card.publisherId, card.identity);
    const previous = known.get(key);
    if (previous && !sameJSON(previous.canonicalCard, card.canonicalCard)) refuse2();
    known.set(key, card);
    included.add(key);
    records.get(card.publisherId).cards.push(card.canonicalCard);
  }
  const recipients = new Map(bundle.recipients.map((recipient) => [recipient.recipientKey, recipient]));
  const evidence = /* @__PURE__ */ new Map();
  for (const row of bundle.deliveries) {
    const rows = evidence.get(row.responseId);
    if (rows) rows.push(row);
    else evidence.set(row.responseId, [row]);
  }
  for (const event of bundle.ownerResponses) {
    const key = cardKey(event.publisherId, event.response);
    const parent = known.get(key);
    if (event.restoreTarget === "owner-only") continue;
    if (!parent || parent.record.kind !== event.card.kind || parent.record.id !== event.card.id) refuse2();
    const group = records.get(event.publisherId);
    if (!included.has(key)) {
      group.cards.push(parent.canonicalCard);
      included.add(key);
    }
    const origin = { sourceSpaceId: bundle.source.spaceId, namespace: bundle.source.namespace, snapshotId: bundle.source.snapshotId, sourceKey: event.sourceKey, eventKey: event.eventKey };
    const deliveries = [];
    for (const delivery of evidence.get(event.response.responseId) ?? []) {
      const target = recipients.get(delivery.recipientKey)?.runtimeTarget;
      if (!target) continue;
      deliveries.push({ recipient: target.agentId, state: delivery.state, dispatch: delivery.dispatch, resolvedOwnerMapping: true, dispatchBefore: delivery.dispatchBefore, source: origin });
    }
    group.responses.push({ response: event.response, payload: event.payload, origin, deliveries });
  }
  return records;
}
async function saveArchive(owner, bundle, bytes) {
  value2(await owner.execute(ARCHIVE_SCHEMA));
  const existing = await archiveRow(owner, bundle, bundle.source.snapshotId);
  if (existing !== void 0 && existing !== bytes) refuse2();
  if (existing === void 0) {
    if (bundle.source.previousSnapshotId && await archiveRow(owner, bundle, bundle.source.previousSnapshotId) === void 0) refuse2();
    try {
      value2(await owner.execute("INSERT INTO feed_owner_imports (source_space_id, namespace, snapshot_id, bundle_json, created_at) VALUES (?, ?, ?, ?, ?)", [bundle.source.spaceId, bundle.source.namespace, bundle.source.snapshotId, bytes, (/* @__PURE__ */ new Date()).toISOString()]));
    } catch (error) {
      if (await archiveRow(owner, bundle, bundle.source.snapshotId) !== bytes) throw error;
    }
  }
  if (await archiveRow(owner, bundle, bundle.source.snapshotId) !== bytes) refuse2();
}
async function importFeedPreparedBundle(options) {
  try {
    if (typeof options.targetSpace !== "string" || !options.targetSpace.startsWith("tinycloud:") || !parseSpaceUri(options.targetSpace)?.owner) refuse2();
    const bundle = validateBundle(options.bundle);
    const bytes = JSON.stringify(options.bundle);
    const owner = privateDatabase(options.sql.db(OWNER_RESOURCE));
    await verifyRegistry(owner, bundle.publishers);
    const known = await priorCards(owner, bundle, bytes);
    const records = prepareRecords(bundle, known);
    await saveArchive(owner, bundle, bytes);
    for (const publisher of bundle.publishers) {
      const pair = { output: privateDatabase(options.sql.db(publisher.outputResource)), responses: privateDatabase(options.sql.db(publisher.responseResource)) };
      value2(await initializeFeedDatabases(pair));
      value2(await restoreFeedRecords(pair, records.get(publisher.publisherId)));
    }
    return { targetSpace: options.targetSpace, source: { spaceId: bundle.source.spaceId, namespace: bundle.source.namespace, snapshotId: bundle.source.snapshotId }, archiveResource: OWNER_RESOURCE, publishers: bundle.publishers.length, cards: bundle.cards.length, responses: bundle.ownerResponses.filter((event) => event.restoreTarget === "agent-response").length };
  } catch (error) {
    throw safeError(error);
  }
}

// src/feed/card-check.ts
import { FEED_REPLY_TEXT_MAX, feedCardSchema as feedCardSchema2 } from "@tinycloud/sdk-services/feed";
var CARD_FIELDS = {
  cardId: true,
  revision: true,
  issuanceId: true,
  kind: true,
  needsResponse: true,
  title: true,
  body: true,
  choices: true,
  urgency: true,
  createdAt: true,
  payload: true
};
var CHOICE_FIELDS = { id: true, label: true, edit: true };
var FEED_RENDERS = ["post", "image", "thread", "article", "link"];
var PRIORITY_MIN = 0;
var PRIORITY_MAX = 5;
var BRIEF_TITLE_MAX = 200;
var BRIEF_MARKDOWN_MAX = 1e5;
var BRIEF_URL_MAX = 2048;
var BRIEF_PAGE_PATH = /^\/(?!\/)[^?#]*\.(md|markdown|html?)(?:[?#].*)?$/i;
var PAYLOAD_FIELDS = {
  summary: true,
  agent: true,
  brief: true,
  render: true,
  url: true,
  deadline: true,
  expiresAt: true,
  page: true,
  image: true,
  body: true,
  source: true,
  report: true,
  project: true,
  replies: true
};
var REPLY_FIELDS = {
  id: true,
  text: true,
  at: true,
  replyTo: true,
  revisedCard: true,
  revision: true
};
function record(value4) {
  return value4 !== null && typeof value4 === "object" && !Array.isArray(value4) ? value4 : void 0;
}
function show(value4) {
  const text2 = JSON.stringify(value4) ?? String(value4);
  return text2.length > 40 ? `${text2.slice(0, 37)}...` : text2;
}
function droppedHint(key) {
  if (key === "priority") return "put it in payload.priority, a whole number from 0 to 5";
  if (key === "options") return 'decisions list their options in choices, as {"id", "label"}';
  if (Object.hasOwn(PAYLOAD_FIELDS, key)) return `put it in payload.${key}`;
  return "put it in payload to keep it";
}
function filled(value4) {
  return typeof value4 === "string" && value4.trim() !== "";
}
function shownMarkdown(value4) {
  return filled(value4) && value4.length <= BRIEF_MARKDOWN_MAX;
}
function shownBriefPage(value4) {
  return typeof value4 === "string" && value4.length <= BRIEF_URL_MAX && BRIEF_PAGE_PATH.test(value4);
}
function checkFeedCard(raw) {
  const card = record(raw);
  if (!card) return [];
  const warnings = [];
  const warn = (field, message) => warnings.push({ field, message: `published, but ${message}` });
  for (const key of Object.keys(card)) {
    if (!Object.hasOwn(CARD_FIELDS, key)) warn(key, `${key} is not a card field and was dropped: ${droppedHint(key)}`);
  }
  if (Array.isArray(card.choices)) {
    card.choices.forEach((choice, index) => {
      for (const key of Object.keys(record(choice) ?? {})) {
        if (!Object.hasOwn(CHOICE_FIELDS, key)) warn(`choices[${index}].${key}`, `choices[${index}].${key} is not a choice field and was dropped: a choice keeps only id, label and edit`);
      }
    });
  }
  const payload = record(card.payload) ?? {};
  if (payload.priority !== void 0) {
    const { priority } = payload;
    if (typeof priority !== "number" || !Number.isInteger(priority) || priority < PRIORITY_MIN || priority > PRIORITY_MAX) {
      warn("payload.priority", `payload.priority must be a whole number from ${PRIORITY_MIN} to ${PRIORITY_MAX} (got ${show(priority)}); Home ignores it`);
    }
  }
  if (payload.render !== void 0 && !FEED_RENDERS.includes(payload.render)) {
    warn("payload.render", `payload.render ${show(payload.render)} is not a known render (${FEED_RENDERS.join(", ")}); Home shows it as a post`);
  } else if (payload.render === "link" && card.kind !== "update") {
    warn("payload.render", 'payload.render "link" is only for update cards; Home shows it as a post on other kinds');
  }
  if (payload.url !== void 0) {
    let httpsOk = false;
    if (typeof payload.url === "string" && payload.url.trim() !== "") {
      try {
        httpsOk = new URL(payload.url).protocol === "https:";
      } catch {
        httpsOk = false;
      }
    }
    if (!httpsOk) {
      warn("payload.url", "payload.url must be an https:// URL; Home will not open any other");
    }
  }
  if (card.kind === "page" || payload.page !== void 0) {
    const plain = "Home will show this as a plain card:";
    const page = record(payload.page);
    if (!page) {
      warn("payload.page", `${plain} payload.page is ${payload.page === void 0 ? "missing" : "not an object"}`);
    } else {
      if (typeof page.image !== "string") {
        warn("payload.page.image", `${plain} payload.page.image is ${page.image === void 0 ? "missing" : "not a string"}`);
      } else if (!page.image.startsWith("https://")) {
        warn("payload.page.image", "payload.page.image must be a public https:// image URL; Home cannot load any other");
      }
      if (!Array.isArray(page.questions)) {
        warn("payload.page.questions", `${plain} payload.page.questions is ${page.questions === void 0 ? "missing" : "not a list"}`);
      } else {
        page.questions.forEach((question, index) => {
          const entry = record(question);
          if (!entry || !filled(entry.id) || !filled(entry.question)) {
            warn(`payload.page.questions[${index}]`, `Home may not draw this page: payload.page.questions[${index}] needs a text id and a text question`);
          }
        });
      }
    }
  }
  if (card.kind === "decision") {
    const brief = record(payload.brief);
    if (payload.brief === void 0) {
      warn("payload.brief", "this decision has no brief: payload.brief is missing");
    } else if (!brief || !filled(brief.title) || brief.title.length > BRIEF_TITLE_MAX || !(shownMarkdown(brief.markdown) || shownBriefPage(brief.url))) {
      warn("payload.brief", `Home will not show this decision's brief: payload.brief needs a title (at most ${BRIEF_TITLE_MAX} characters) and either markdown (at most ${BRIEF_MARKDOWN_MAX} characters) or a url that is a path on the Feed's own origin ending .md or .html, such as /briefs/x.md`);
    }
  }
  if (payload.replies !== void 0) {
    if (!Array.isArray(payload.replies)) {
      warn("payload.replies", "Home will ignore replies: payload.replies is not a list");
    } else {
      payload.replies.forEach((item, index) => {
        const entry = record(item);
        const prefix = `payload.replies[${index}]`;
        if (!entry) {
          warn(prefix, `Home will skip ${prefix}: each reply must be an object with text`);
          return;
        }
        for (const key of Object.keys(entry)) {
          if (!Object.hasOwn(REPLY_FIELDS, key)) {
            warn(`${prefix}.${key}`, `${prefix}.${key} is ignored by Home (allowed fields: id, text, at, replyTo, revisedCard, revision)`);
          }
        }
        if (typeof entry.text !== "string" || entry.text.trim() === "") {
          warn(`${prefix}.text`, `Home will skip ${prefix}: text must be a non-empty string`);
        } else if (entry.text.trim().length > FEED_REPLY_TEXT_MAX) {
          warn(`${prefix}.text`, `${prefix}.text exceeds ${FEED_REPLY_TEXT_MAX} characters`);
        }
        if (entry.at !== void 0 && (typeof entry.at !== "string" || !Number.isFinite(Date.parse(entry.at)))) {
          warn(`${prefix}.at`, `${prefix}.at is not a valid ISO-8601 timestamp`);
        }
        if (entry.replyTo !== void 0) {
          if (typeof entry.replyTo !== "string" || entry.replyTo.trim() === "") {
            warn(`${prefix}.replyTo`, `${prefix}.replyTo must be a non-empty responseId`);
          } else if (entry.replyTo.startsWith("me:")) {
            warn(`${prefix}.replyTo`, `${prefix}.replyTo must be the raw responseId without the 'me:' prefix`);
          }
        }
        if (entry.revisedCard !== void 0 && typeof entry.revisedCard !== "boolean") {
          warn(`${prefix}.revisedCard`, `${prefix}.revisedCard must be a boolean`);
        }
        if (entry.revision !== void 0 && (typeof entry.revision !== "number" || !Number.isInteger(entry.revision) || entry.revision <= 0)) {
          warn(`${prefix}.revision`, `${prefix}.revision must be a positive whole number`);
        }
      });
    }
  }
  return warnings;
}
function describeCardSchemaError(error) {
  return error.issues.map((issue) => `${issue.path.length === 0 ? "(card)" : issue.path.map(String).join(".")}: ${issue.message}`).join("; ");
}
function prepareFeedCard(text2) {
  let raw;
  try {
    raw = JSON.parse(text2);
  } catch (error) {
    throw new CLIError("INVALID_CARD", `The card file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, ExitCode.USAGE_ERROR);
  }
  const parsed = feedCardSchema2.safeParse(raw);
  if (!parsed.success) {
    throw new CLIError("INVALID_CARD", `The card is not valid, nothing was published. ${describeCardSchemaError(parsed.error)}`, ExitCode.USAGE_ERROR);
  }
  return { card: parsed.data, warnings: checkFeedCard(raw) };
}

// src/feed/withdraw.ts
import { publishFeedCard } from "@tinycloud/sdk-services/feed";
async function latestPublishedCard(output2, cardId) {
  const result = await output2.query(
    "SELECT revision, issuance_id, card_json FROM feed_cards WHERE card_id = ? ORDER BY sequence DESC LIMIT 1",
    [cardId]
  );
  if (!result.ok) throw cliErrorFromService(result.error);
  const row = result.data.rows[0];
  if (!row) return void 0;
  let card;
  try {
    card = JSON.parse(String(row[2]));
  } catch {
    throw new CLIError("INVALID_INPUT", "Feed record contains invalid JSON");
  }
  if (card?.cardId !== cardId || card.revision !== row[0] || card.issuanceId !== row[1]) {
    throw new CLIError("INVALID_INPUT", "Stored card identity does not match its key");
  }
  return card;
}
function withdrawal(card) {
  const withdrawn = card.payload?.withdrawn;
  if (withdrawn === null || typeof withdrawn !== "object") return void 0;
  const { at } = withdrawn;
  return typeof at === "string" ? { at } : void 0;
}
var EXPIRY_SKEW_MS = 5 * 6e4;
async function withdrawFeedCard(output2, cardId, options = {}) {
  const latest = await latestPublishedCard(output2, cardId);
  if (!latest) throw new CLIError("NOT_FOUND", `No published card has the ID ${JSON.stringify(cardId)}`, ExitCode.NOT_FOUND);
  const earlier = withdrawal(latest);
  if (earlier) {
    return { cardId, revision: latest.revision, issuanceId: latest.issuanceId, withdrawnAt: earlier.at, alreadyWithdrawn: true };
  }
  const at = (options.now ?? /* @__PURE__ */ new Date()).toISOString();
  const withdrawn = {
    ...latest,
    revision: latest.revision + 1,
    // Fixed from the card it replaces, so a retry that lost its reply finds the withdrawal instead of adding a second.
    issuanceId: `${latest.issuanceId}-withdrawn`,
    needsResponse: false,
    createdAt: at,
    payload: {
      ...latest.payload,
      expiresAt: new Date(Date.parse(at) - EXPIRY_SKEW_MS).toISOString(),
      withdrawn: { at, ...options.supersededBy === void 0 ? {} : { supersededBy: options.supersededBy } }
    }
  };
  const published = await publishFeedCard(output2, withdrawn);
  if (!published.ok) throw cliErrorFromService(published.error);
  return { cardId, revision: withdrawn.revision, issuanceId: withdrawn.issuanceId, withdrawnAt: at, alreadyWithdrawn: false };
}

// src/feed/reply.ts
import { createHash as createHash3 } from "crypto";
import {
  FEED_REPLY_TEXT_MAX as FEED_REPLY_TEXT_MAX2,
  feedCardReplySchema,
  listFeedResponses,
  publishFeedCard as publishFeedCard2,
  readFeedResponse,
  readFeedResponseHandling,
  recordFeedHandling
} from "@tinycloud/sdk-services/feed";

// src/feed/secret-guard.ts
var SECRET_PATTERNS = [
  ["a JWT", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/],
  ["a private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["an API key (sk-\u2026)", /\bsk-(?:ant-|proj-|live-)?[A-Za-z0-9_-]{16,}/],
  ["a Stripe key", /\b[rsp]k_(?:live|test)_[A-Za-z0-9]{16,}/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["an AWS access key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{35}/],
  ["a Linear API key", /\blin_(?:api|oauth)_[A-Za-z0-9]{20,}/],
  ["a GitLab token", /\bglpat-[A-Za-z0-9_-]{20,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{30,}/],
  ["a Tailscale key", /\btskey-[A-Za-z0-9-]{10,}/],
  ["a hex private key", /\b0x[0-9a-fA-F]{64}\b/],
  ["a bearer token", /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i],
  ["a credential assignment", /(?:\b|_)(?:api[_-]?key|secret|passw(?:or)?d|token|client[_-]?secret)\s*[:=]\s*["']?[^\s"']{8,}/i],
  ["a URL with an embedded password", /:\/\/[^/\s:@]+:[^/\s@]+@/],
  ["a Slack webhook URL", /\bhooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9_/-]{8,}/i],
  ["a Discord webhook URL", /\b(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[A-Za-z0-9_-]{8,}/i],
  ["a Telegram bot token URL", /\bapi\.telegram\.org\/(?:file\/)?bot\d+:[A-Za-z0-9_-]{20,}/i],
  ["a signed storage URL", /[?&#]x-goog-signature=/i],
  ["a URL carrying a code or token", /[?&#](?:code|token|access_token|id_token|refresh_token|client_secret|api_key|apikey|key|password|user_code|sig|signature|x-amz-signature)=/i],
  ["an OpenKey one-tap approval link", /\bopenkey\.so\/a\/[A-Za-z0-9]/i],
  ["a Share link carrying a bearer fragment", /#(?:tc1=|v=\d+&p=|v=\d+&(?:[^#\s&]+&)*k=|k=[^#\s&]+&(?:[^#\s&]+&)*v=\d+)/]
];
var LINK_IN_TEXT = /\bhttps?:[\\/]{2}[^\s<>"'`]+/gi;
function parsedLinks(text2) {
  const out = [];
  const add = (candidate) => {
    try {
      out.push(new URL(candidate).href);
    } catch {
    }
  };
  add(text2);
  for (const match of text2.matchAll(LINK_IN_TEXT)) {
    add(match[0].replace(/[.,;:!?)\]}]+$/, ""));
  }
  return out;
}
function isOneTapLink(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  const host = url.hostname.replace(/\.+$/, "");
  if (host !== "openkey.so" && !host.endsWith(".openkey.so")) return false;
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return true;
  }
  return path.split("/").find((segment) => segment !== "")?.toLowerCase() === "a";
}
function patternReason(text2) {
  for (const [reason, pattern] of SECRET_PATTERNS) {
    if (pattern.test(text2)) return reason;
  }
  return void 0;
}
var HTML_NAMED_ENTITIES = {
  amp: "&",
  sol: "/",
  colon: ":",
  period: ".",
  num: "#",
  quest: "?",
  equals: "=",
  percnt: "%",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'"
};
var DECODE_ROUNDS_MAX = 4;
function decodeOnce(text2) {
  const unentitied = text2.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));?/gi, (whole, hex, dec, name) => {
    if (hex || dec) {
      const code = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10);
      return code > 0 && code <= 1114111 ? String.fromCodePoint(code) : whole;
    }
    return name ? HTML_NAMED_ENTITIES[name.toLowerCase()] ?? whole : whole;
  });
  return unentitied.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%([0-9a-f]{2})/gi, (_m, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
    }
  });
}
function decodedLayers(text2) {
  const layers = [text2];
  let current = text2;
  for (let round = 0; round < DECODE_ROUNDS_MAX; round++) {
    const next = decodeOnce(current);
    if (next === current) break;
    layers.push(next);
    current = next;
  }
  return layers;
}
function findFeedReplySecret(text2) {
  for (const layer of decodedLayers(text2)) {
    const direct = patternReason(layer);
    if (direct) return direct;
    for (const href of parsedLinks(layer)) {
      const nested = patternReason(href);
      if (nested) return nested;
      if (isOneTapLink(href)) return "an OpenKey one-tap approval link";
    }
  }
  return void 0;
}

// src/feed/reply.ts
var OWNER_ACTION_TYPES = /* @__PURE__ */ new Set(["feed.drop", "feed.acknowledge", "feed.snooze"]);
var SITREP_KINDS = /* @__PURE__ */ new Set(["ask", "task", "approval", "incident", "work", "ship", "order", "claim", "hold", "progress"]);
var SITREP_THREAD_ID_RE = /^(\d{8}T\d{9}Z)-([0-9a-f]{32})$/;
function isReservedOwnerAction(response) {
  return response.kind === "message" && response.payloadVersion === 1 && OWNER_ACTION_TYPES.has(response.payloadType ?? "");
}
function canonicalJson(value4) {
  return JSON.stringify(value4, (_key, item) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const sorted = /* @__PURE__ */ Object.create(null);
      for (const key of Object.keys(item).sort()) sorted[key] = item[key];
      return sorted;
    }
    return item;
  });
}
function validateReplyText(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new CLIError("INVALID_INPUT", "Reply text must not be empty.", ExitCode.USAGE_ERROR);
  }
  if (trimmed.length > FEED_REPLY_TEXT_MAX2) {
    throw new CLIError(
      "INVALID_INPUT",
      `Reply text is ${trimmed.length} characters; the maximum is ${FEED_REPLY_TEXT_MAX2}.`,
      ExitCode.USAGE_ERROR
    );
  }
  const secretReason = findFeedReplySecret(trimmed);
  if (secretReason) {
    throw new CLIError(
      "INVALID_INPUT",
      `Reply text appears to contain ${secretReason}; remove it and try again.`,
      ExitCode.USAGE_ERROR
    );
  }
  return trimmed;
}
async function resolveCommentTarget(responses, cardId, responseId) {
  if (!responseId || !responseId.trim()) {
    throw new CLIError("INVALID_INPUT", "A response ID is required.", ExitCode.USAGE_ERROR);
  }
  if (responseId.startsWith("me:")) {
    throw new CLIError("INVALID_INPUT", "Pass the raw responseId without the 'me:' prefix.", ExitCode.USAGE_ERROR);
  }
  const found = await readFeedResponse(responses, responseId);
  if (!found.ok) throw cliErrorFromService(found.error);
  if (!found.data) {
    throw new CLIError("NOT_FOUND", `No feed response has the ID ${JSON.stringify(responseId)}.`, ExitCode.NOT_FOUND);
  }
  const { response, payload } = found.data;
  if (response.cardId !== cardId) {
    throw new CLIError("INVALID_INPUT", `Response ${JSON.stringify(responseId)} belongs to a different card (${JSON.stringify(response.cardId)}).`, ExitCode.USAGE_ERROR);
  }
  if (isReservedOwnerAction(response)) {
    throw new CLIError("INVALID_INPUT", "Owner card actions (Drop, Acknowledge, Ask me later) do not take replies.", ExitCode.USAGE_ERROR);
  }
  let sitrepMessageId;
  if (payload?.type === "sitrep.thread" && payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)) {
    const candidate = payload.data.messageId;
    if (typeof candidate === "string" && SITREP_THREAD_ID_RE.test(candidate)) {
      sitrepMessageId = candidate;
    }
  } else if (SITREP_THREAD_ID_RE.test(responseId)) {
    sitrepMessageId = responseId;
  }
  return { response, ...sitrepMessageId ? { sitrepMessageId } : {} };
}
async function acknowledgeFeedResponse(output2, response, options = {}) {
  const identity2 = {
    responseId: response.responseId,
    cardId: response.cardId,
    revision: response.revision,
    issuanceId: response.issuanceId
  };
  const existing = await readFeedResponseHandling(output2, identity2);
  if (existing.ok) {
    if (existing.data.acknowledgement !== null || existing.data.outcome !== null) return true;
  } else if (existing.error.code !== "NOT_FOUND") {
    throw cliErrorFromService(existing.error);
  }
  const createdAt = (options.now ?? (() => /* @__PURE__ */ new Date()))().toISOString();
  const recorded = await recordFeedHandling(output2, {
    ...identity2,
    handlingId: `ack-${response.responseId}`,
    phase: "acknowledged",
    createdAt
  });
  if (recorded.ok) return true;
  if (recorded.error.code === "INVALID_INPUT") {
    const recheck = await readFeedResponseHandling(output2, identity2);
    if (recheck.ok && (recheck.data.acknowledgement !== null || recheck.data.outcome !== null)) return true;
  }
  throw cliErrorFromService(recorded.error);
}
function existingReplies(card) {
  return Array.isArray(card.payload?.replies) ? [...card.payload.replies] : [];
}
function matchExistingReply(replies, responseId, text2) {
  for (const item of replies) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const record2 = item;
    if (record2.replyTo === responseId && record2.text === text2) {
      return typeof record2.id === "string" ? { id: record2.id } : {};
    }
  }
  return void 0;
}
async function replyToFeedComment(input) {
  const { output: output2, responses, agent, cardId, responseId, from, noAck, now } = input;
  const latest = await latestPublishedCard(output2, cardId);
  if (!latest) {
    throw new CLIError("NOT_FOUND", `No published card has the ID ${JSON.stringify(cardId)}.`, ExitCode.NOT_FOUND);
  }
  const { response, sitrepMessageId } = await resolveCommentTarget(responses, cardId, responseId);
  const trimmed = validateReplyText(input.text);
  const stamp = () => (now ?? (() => /* @__PURE__ */ new Date()))().toISOString();
  const sitrep = latest.payload?.sitrep;
  if (sitrep && typeof sitrep === "object" && !Array.isArray(sitrep)) {
    const rawRecord = sitrep.record;
    if (!rawRecord || typeof rawRecord !== "object" || Array.isArray(rawRecord)) {
      throw new CLIError("INVALID_CARD", "Typed card is missing sitrep.record.", ExitCode.USAGE_ERROR);
    }
    const record2 = rawRecord;
    const recordKind = typeof record2.kind === "string" && SITREP_KINDS.has(record2.kind) ? record2.kind : void 0;
    const recordId = typeof record2.id === "string" && record2.id.trim() ? record2.id : void 0;
    if (!recordKind || !recordId) {
      throw new CLIError("INVALID_CARD", "Typed card sitrep.record is missing a valid kind or id.", ExitCode.USAGE_ERROR);
    }
    const nonce = createHash3("sha256").update(JSON.stringify([latest.cardId, latest.revision, latest.issuanceId, responseId, trimmed])).digest("hex").slice(0, 32);
    const wrapperCardId = `${latest.cardId}-reply-${nonce.slice(0, 12)}`;
    const existingWrapper = await latestPublishedCard(output2, wrapperCardId);
    if (existingWrapper) {
      const existingThread = existingWrapper.payload?.sitrepThread;
      const existingMsg = existingThread && typeof existingThread === "object" && !Array.isArray(existingThread) ? existingThread.message : void 0;
      const existingReplyId = existingMsg && typeof existingMsg === "object" && !Array.isArray(existingMsg) && typeof existingMsg.messageId === "string" ? existingMsg.messageId : existingWrapper.issuanceId;
      const acknowledged3 = noAck ? false : await acknowledgeFeedResponse(output2, response, { now });
      return {
        cardId: existingWrapper.cardId,
        revision: existingWrapper.revision,
        issuanceId: existingWrapper.issuanceId,
        replyTo: responseId,
        replyId: existingReplyId,
        acknowledged: acknowledged3,
        mode: "sitrep",
        alreadyReplied: true
      };
    }
    const at2 = stamp();
    const compactStamp = at2.replace(/[-:.]/g, "");
    const messageId = `${compactStamp}-${nonce}`;
    const sender = (from?.trim() || typeof record2.from === "string" && record2.from.trim() || agent).slice(0, 40);
    const wrapper = {
      cardId: wrapperCardId,
      revision: 1,
      issuanceId: `${wrapperCardId}-r1`,
      kind: "update",
      needsResponse: false,
      title: `Reply on ${latest.title}`,
      body: trimmed,
      urgency: 0,
      createdAt: at2,
      payload: {
        sitrepThread: {
          version: 1,
          parent: {
            cardId: latest.cardId,
            revision: latest.revision,
            issuanceId: latest.issuanceId
          },
          message: {
            side: "officer",
            messageId,
            kind: recordKind,
            id: recordId,
            at: at2,
            from: sender,
            text: trimmed,
            ...sitrepMessageId ? { replyTo: sitrepMessageId } : {}
          }
        }
      }
    };
    const published2 = await publishFeedCard2(output2, wrapper);
    if (!published2.ok) throw cliErrorFromService(published2.error);
    const acknowledged2 = noAck ? false : await acknowledgeFeedResponse(output2, response, { now });
    return {
      cardId: published2.data.cardId,
      revision: published2.data.revision,
      issuanceId: published2.data.issuanceId,
      replyTo: responseId,
      replyId: messageId,
      acknowledged: acknowledged2,
      mode: "sitrep"
    };
  }
  const prior = existingReplies(latest);
  const existing = matchExistingReply(prior, responseId, trimmed);
  if (existing) {
    const acknowledged2 = noAck ? false : await acknowledgeFeedResponse(output2, response, { now });
    return {
      cardId: latest.cardId,
      revision: latest.revision,
      issuanceId: latest.issuanceId,
      replyTo: responseId,
      replyId: existing.id ?? `reply-${responseId}-r${latest.revision}`,
      acknowledged: acknowledged2,
      mode: "plain",
      alreadyReplied: true
    };
  }
  const nextRevision = latest.revision + 1;
  const replyId = `reply-${responseId}-r${nextRevision}`;
  const hash = createHash3("sha256").update(JSON.stringify([responseId, trimmed])).digest("hex").slice(0, 12);
  const at = stamp();
  const entry = feedCardReplySchema.parse({
    id: replyId,
    text: trimmed,
    at,
    replyTo: responseId
  });
  const nextCard = {
    ...latest,
    revision: nextRevision,
    issuanceId: `${latest.issuanceId}-reply-${hash}`,
    createdAt: at,
    payload: {
      ...latest.payload ?? {},
      replies: [...prior, entry]
    }
  };
  const published = await publishFeedCard2(output2, nextCard);
  if (!published.ok) throw cliErrorFromService(published.error);
  const acknowledged = noAck ? false : await acknowledgeFeedResponse(output2, response, { now });
  return {
    cardId: published.data.cardId,
    revision: published.data.revision,
    issuanceId: published.data.issuanceId,
    replyTo: responseId,
    replyId,
    acknowledged,
    mode: "plain"
  };
}
function replyIdentityKey(reply) {
  if (reply && typeof reply === "object" && !Array.isArray(reply)) {
    const id = reply.id;
    if (typeof id === "string" && id.trim()) return `id:${id.trim()}`;
  }
  return `json:${canonicalJson(reply)}`;
}
function mergePriorReplies(prior, current) {
  const merged = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of [...prior, ...current]) {
    const key = replyIdentityKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}
function isSitrepCard(card) {
  return card.payload?.sitrep !== void 0 || card.payload?.sitrepThread !== void 0;
}
async function prepareRevisionInReplyTo(input) {
  const { output: output2, responses, card, inReplyTo, replyText, now } = input;
  if (card.revision <= 1) {
    throw new CLIError("INVALID_INPUT", "--in-reply-to requires a revised card (revision > 1).", ExitCode.USAGE_ERROR);
  }
  if (isSitrepCard(card)) {
    throw new CLIError(
      "INVALID_INPUT",
      `Typed sitrep cards use sitrep thread replies instead of payload.replies. Publish the card without --in-reply-to, then run \`tinycloud feed reply --agent <token> --card ${safeInline(card.cardId)} --to ${safeInline(inReplyTo)} --text "<what changed>"\`.`,
      ExitCode.USAGE_ERROR
    );
  }
  const { response } = await resolveCommentTarget(responses, card.cardId, inReplyTo);
  const latest = await latestPublishedCard(output2, card.cardId);
  if (latest && isSitrepCard(latest)) {
    throw new CLIError(
      "INVALID_INPUT",
      `Typed sitrep cards use sitrep thread replies instead of payload.replies. Publish the card without --in-reply-to, then run \`tinycloud feed reply --agent <token> --card ${safeInline(card.cardId)} --to ${safeInline(inReplyTo)} --text "<what changed>"\`.`,
      ExitCode.USAGE_ERROR
    );
  }
  const prior = latest ? existingReplies(latest) : [];
  const priorKeys = new Set(prior.map(replyIdentityKey));
  const current = existingReplies(card);
  const merged = mergePriorReplies(prior, current);
  if (replyText !== void 0) {
    const trimmed = validateReplyText(replyText);
    const at = Number.isFinite(Date.parse(card.createdAt)) ? card.createdAt : (now ?? (() => /* @__PURE__ */ new Date()))().toISOString();
    const replyEntry = feedCardReplySchema.parse({
      id: `reply-${inReplyTo}-r${card.revision}`,
      text: trimmed,
      at,
      replyTo: inReplyTo,
      revisedCard: true,
      revision: card.revision
    });
    const key = replyIdentityKey(replyEntry);
    const nextReplies = merged.some((item) => replyIdentityKey(item) === key) ? merged : [...merged, replyEntry];
    return {
      card: { ...card, payload: { ...card.payload ?? {}, replies: nextReplies } },
      response
    };
  }
  const isSameIssuance = latest !== void 0 && latest.revision === card.revision && latest.issuanceId === card.issuanceId;
  if (isSameIssuance) {
    let currentMatchIndex = -1;
    for (let i = 0; i < current.length; i += 1) {
      const item = current[i];
      if (item && typeof item === "object" && !Array.isArray(item) && item.replyTo === inReplyTo) {
        currentMatchIndex = i;
      }
    }
    if (currentMatchIndex !== -1) {
      const rawEntry2 = current[currentMatchIndex];
      const parsed2 = feedCardReplySchema.safeParse(rawEntry2);
      if (!parsed2.success) {
        throw new CLIError("INVALID_CARD", `The reply in payload.replies is invalid: ${parsed2.error.issues[0]?.message ?? "invalid reply"}`, ExitCode.USAGE_ERROR);
      }
      validateReplyText(parsed2.data.text);
      const normalized = feedCardReplySchema.parse({
        ...parsed2.data,
        id: parsed2.data.id ?? `reply-${inReplyTo}-r${card.revision}`,
        revisedCard: true,
        revision: parsed2.data.revision ?? card.revision
      });
      const currentCopy2 = [...current];
      currentCopy2[currentMatchIndex] = normalized;
      const priorCopy = [...prior];
      const normalizedKey = replyIdentityKey(normalized);
      const priorMatchIndex = priorCopy.findIndex((item) => replyIdentityKey(item) === normalizedKey);
      if (priorMatchIndex !== -1 && canonicalJson(priorCopy[priorMatchIndex]) !== canonicalJson(normalized)) {
        priorCopy[priorMatchIndex] = normalized;
      }
      return {
        card: { ...card, payload: { ...card.payload ?? {}, replies: mergePriorReplies(priorCopy, currentCopy2) } },
        response
      };
    }
    const alreadyRecordedInPrior = prior.some((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const rec = item;
      return rec.replyTo === inReplyTo && rec.revisedCard === true && (rec.revision === void 0 || rec.revision === card.revision);
    });
    if (alreadyRecordedInPrior) {
      return {
        card: { ...card, payload: { ...card.payload ?? {}, replies: merged } },
        response
      };
    }
    throw new CLIError(
      "INVALID_INPUT",
      "--in-reply-to requires --reply <text>, --reply-file <path>, or a new payload.replies entry referencing that responseId.",
      ExitCode.USAGE_ERROR
    );
  }
  let matchedNewIndex = -1;
  for (let i = 0; i < current.length; i += 1) {
    const item = current[i];
    if (priorKeys.has(replyIdentityKey(item))) continue;
    if (item && typeof item === "object" && !Array.isArray(item) && item.replyTo === inReplyTo) {
      matchedNewIndex = i;
    }
  }
  if (matchedNewIndex === -1) {
    throw new CLIError(
      "INVALID_INPUT",
      "--in-reply-to requires --reply <text>, --reply-file <path>, or a new payload.replies entry referencing that responseId.",
      ExitCode.USAGE_ERROR
    );
  }
  const rawEntry = current[matchedNewIndex];
  const parsed = feedCardReplySchema.safeParse(rawEntry);
  if (!parsed.success) {
    throw new CLIError("INVALID_CARD", `The reply in payload.replies is invalid: ${parsed.error.issues[0]?.message ?? "invalid reply"}`, ExitCode.USAGE_ERROR);
  }
  validateReplyText(parsed.data.text);
  const currentCopy = [...current];
  currentCopy[matchedNewIndex] = feedCardReplySchema.parse({
    ...parsed.data,
    id: parsed.data.id ?? `reply-${inReplyTo}-r${card.revision}`,
    revisedCard: true,
    revision: parsed.data.revision ?? card.revision
  });
  return {
    card: { ...card, payload: { ...card.payload ?? {}, replies: mergePriorReplies(prior, currentCopy) } },
    response
  };
}
async function findUnrepliedCommentHint(responses, card) {
  if (card.revision <= 1) return void 0;
  if (card.payload?.sitrep !== void 0 || card.payload?.sitrepThread !== void 0) return void 0;
  try {
    const repliedIds = /* @__PURE__ */ new Set();
    for (const item of existingReplies(card)) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const replyTo = item.replyTo;
        if (typeof replyTo === "string" && replyTo.trim()) repliedIds.add(replyTo.trim());
      }
    }
    let afterSequence = 0;
    let latestUnreplied;
    for (; ; ) {
      const page = await listFeedResponses(responses, { afterSequence, limit: 1e3 });
      if (!page.ok) return void 0;
      for (const item of page.data) {
        if (item.cardId === card.cardId && item.kind === "message" && item.revision < card.revision && !isReservedOwnerAction(item) && !repliedIds.has(item.responseId)) {
          latestUnreplied = item;
        }
      }
      if (page.data.length < 1e3) break;
      afterSequence = page.data[page.data.length - 1].sequence;
    }
    if (!latestUnreplied) return void 0;
    return `Note: card ${safeInline(card.cardId)} has an unreplied owner comment (${safeInline(latestUnreplied.responseId)}). Pass --in-reply-to ${safeInline(latestUnreplied.responseId)} --reply "<what changed>" (or use payload.replies with replyTo and revisedCard: true) so the owner sees what you updated.`;
  } catch {
    return void 0;
  }
}

// src/commands/feed.ts
function value3(result) {
  if (!result.ok) throw cliErrorFromService(result.error);
  return result.data;
}
async function context(command) {
  const opts = command.optsWithGlobals();
  const profile = await ProfileManager.resolveContext(opts);
  const node = await ensureAuthenticated(profile);
  const space = await resolveFeedSpace(node.spaceId, opts.space ?? "applications", profile.profile);
  if (!space) throw new Error("Feed requires an explicit owner space");
  const resources = value3(feedResourceNames2(FEED_PREFIX, opts.agent));
  const sql = node.sqlForSpace(space);
  return {
    profile,
    node,
    space,
    resources,
    sql,
    output: sql.db(resources.outputResource),
    responses: sql.db(resources.responseResource)
  };
}
async function readPrivatePayload(file) {
  if (file === void 0) return void 0;
  try {
    const parsed = feedResponsePayloadSchema2.safeParse(JSON.parse(await readFile2(file, "utf8")));
    if (!parsed.success) throw new Error("Invalid payload envelope");
    return parsed.data;
  } catch {
    throw new Error("Could not read a valid private feed response payload file");
  }
}
async function runFeedExport(options, command) {
  try {
    const profile = await ProfileManager.resolveContext(command.optsWithGlobals());
    const node = await ensureAuthenticated(profile);
    const receipt = await exportFeedRawSnapshot({
      kv: node.kvForSpace(options.sourceSpace),
      sourceSpace: options.sourceSpace,
      prefix: options.prefix,
      outFile: options.out,
      sidecarsFile: options.sidecars
    });
    outputJson(receipt);
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedImport(options, command) {
  try {
    if (!options.space.startsWith("tinycloud:") || !parseSpaceUri2(options.space)?.owner) {
      throw cliErrorFromService({ code: "INVALID_INPUT", message: "Feed import requires an explicit full target-space URI" });
    }
    let bundle;
    try {
      bundle = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readFile2(options.file)));
    } catch {
      throw cliErrorFromService({ code: "INVALID_INPUT", message: "Could not read a valid prepared feed bundle file" });
    }
    const profile = await ProfileManager.resolveContext(command.optsWithGlobals());
    const node = await ensureAuthenticated(profile);
    outputJson(await importFeedPreparedBundle({ sql: node.sqlForSpace(options.space), targetSpace: options.space, bundle }));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedConnect(options, command) {
  try {
    const { node, space, sql, resources, output: output2, responses } = await context(command);
    const did = options.to.split("#")[0];
    const source = {
      sourceId: options.agent,
      agentDid: did,
      label: options.label,
      output: { spaceId: space, database: resources.outputResource },
      responses: { spaceId: space, database: resources.responseResource }
    };
    const delegation = await connectFeedAgent(sql.db(FEED_REGISTRY), source, async () => {
      value3(await initializeFeedDatabases2({ output: output2, responses }));
      await copyCardMdToAgent(sql.db(CARD_MD_RESOURCE), responses);
      const expiry = parseExpiry(options.expiry).getTime() - Date.now();
      const { delegation: delegation2 } = await node.delegateTo(did, feedAgentPermissions(space, resources), { expiry, requireActivation: true });
      return delegation2;
    });
    outputJson({ source, delegation });
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedDisconnect(options, command) {
  try {
    const { node, sql, profile } = await context(command);
    outputJson(await disconnectFeedAgent(sql.db(FEED_REGISTRY), options.agent, async (cid) => {
      await revokeIssuedDelegation(node, profile, cid);
    }));
  } catch (error) {
    return handleError(error);
  }
}
async function readOptionalReplyText(inlineText, filePath, names) {
  if (inlineText !== void 0 && filePath !== void 0) {
    throw new CLIError("INVALID_INPUT", `Pass either ${names.inline} or ${names.file}, not both.`, ExitCode.USAGE_ERROR);
  }
  if (inlineText !== void 0) return inlineText;
  if (filePath !== void 0) return readFile2(filePath, "utf8");
  if (names.required) {
    throw new CLIError("INVALID_INPUT", `Pass ${names.inline} <text> or ${names.file} <path>.`, ExitCode.USAGE_ERROR);
  }
  return void 0;
}
async function runFeedPublish(options, command) {
  try {
    const replyText = await readOptionalReplyText(options.reply, options.replyFile, {
      inline: "--reply",
      file: "--reply-file",
      required: false
    });
    if (replyText !== void 0 && options.inReplyTo === void 0) {
      throw new CLIError("INVALID_INPUT", "--reply and --reply-file require --in-reply-to <responseId>.", ExitCode.USAGE_ERROR);
    }
    const preparedInput = prepareFeedCard(await readFile2(options.file, "utf8"));
    let card = preparedInput.card;
    const warnings = preparedInput.warnings;
    if (options.supersedes === card.cardId) {
      throw new CLIError("INVALID_INPUT", "--supersedes names this card's own ID: publish a higher revision of it instead.", ExitCode.USAGE_ERROR);
    }
    const { output: output2, responses, profile } = await context(command);
    let inReplyToResponse;
    if (options.inReplyTo !== void 0) {
      const preparedRevision = await prepareRevisionInReplyTo({
        output: output2,
        responses,
        card,
        inReplyTo: options.inReplyTo,
        ...replyText === void 0 ? {} : { replyText }
      });
      card = preparedRevision.card;
      inReplyToResponse = preparedRevision.response;
    }
    if (options.supersedes !== void 0 && !await latestPublishedCard(output2, options.supersedes)) {
      throw new CLIError("NOT_FOUND", `--supersedes: no published card has the ID ${JSON.stringify(options.supersedes)}. Nothing was published.`, ExitCode.NOT_FOUND);
    }
    const published = value3(await publishFeedCard3(output2, card));
    for (const { message } of warnings) process.stderr.write(`${message}
`);
    let acknowledged;
    if (inReplyToResponse !== void 0) {
      acknowledged = await acknowledgeFeedResponse(output2, inReplyToResponse);
    } else {
      const hint = await findUnrepliedCommentHint(responses, published);
      if (hint) process.stderr.write(`${hint}
`);
    }
    let superseded;
    if (options.supersedes !== void 0) {
      try {
        superseded = await withdrawFeedCard(output2, options.supersedes, { supersededBy: card.cardId });
      } catch (error) {
        const cause = wrapError(error);
        throw new CLIError(cause.code, `Published ${card.cardId}, but could not withdraw ${options.supersedes}: ${cause.message}. Run feed withdraw --agent ${options.agent} --space ${options.space} --card ${options.supersedes} to retry.`, cause.exitCode);
      }
    }
    const directory = await ProfileManager.ensureProfileDir(profile.profile).catch(() => void 0);
    const { cardMd, changed } = directory === void 0 ? {} : await cardMdOrDefaultForPublish(responses, directory, options.agent);
    if (changed) process.stderr.write(`${cardMdChangedText(changed)}
`);
    outputJson({
      ...published,
      ...inReplyToResponse === void 0 ? {} : { replyTo: inReplyToResponse.responseId, acknowledged },
      ...cardMd === void 0 ? {} : { cardMd },
      ...warnings.length === 0 ? {} : { warnings },
      ...superseded === void 0 ? {} : { superseded }
    });
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedReply(options, command) {
  try {
    const text2 = await readOptionalReplyText(options.text, options.textFile, {
      inline: "--text",
      file: "--text-file",
      required: true
    });
    const { output: output2, responses } = await context(command);
    outputJson(await replyToFeedComment({
      output: output2,
      responses,
      agent: options.agent,
      cardId: options.card,
      responseId: options.to,
      text: text2,
      ...options.from === void 0 ? {} : { from: options.from },
      noAck: options.ack === false
    }));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedWithdraw(options, command) {
  try {
    const { output: output2 } = await context(command);
    outputJson(await withdrawFeedCard(output2, options.card));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedCardMd(options, command) {
  try {
    const { responses, profile } = await context(command);
    const stored = value3(await readFeedCardMd(responses));
    const cardMd = stored === null ? DEFAULT_CARD_MD : markDefault(stored);
    await rememberCardMdVersion(await ProfileManager.ensureProfileDir(profile.profile), options.agent, cardMd.version);
    outputJson(cardMd);
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedRespond(options, command) {
  try {
    const { output: output2, responses } = await context(command);
    let response;
    try {
      const parsed = newFeedResponseSchema2.safeParse(JSON.parse(await readFile2(options.file, "utf8")));
      if (!parsed.success) throw new Error("Invalid response header");
      response = parsed.data;
    } catch {
      throw new Error("Could not read a valid feed response header file");
    }
    const payload = await readPrivatePayload(options.payloadFile);
    outputJson(value3(await appendFeedResponse(output2, responses, response, payload)));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedMessage(options, command) {
  try {
    const { output: output2, responses } = await context(command);
    let message;
    try {
      const parsed = newFeedMessageSchema2.safeParse(JSON.parse(await readFile2(options.file, "utf8")));
      if (!parsed.success) throw new Error("Invalid message header");
      message = parsed.data;
    } catch {
      throw new Error("Could not read a valid feed message header file");
    }
    const payload = await readPrivatePayload(options.payloadFile);
    outputJson(value3(await appendFeedMessage(output2, responses, message, payload)));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedHandling(options, command) {
  try {
    const { output: output2 } = await context(command);
    const handling = feedHandlingSchema.parse(JSON.parse(await readFile2(options.file, "utf8")));
    outputJson(value3(await recordFeedHandling2(output2, handling)));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedList(command) {
  try {
    outputJson(value3(await listFeedCards((await context(command)).output)));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedShow(reference, command) {
  try {
    const { output: output2, responses } = await context(command);
    const identity2 = value3(await resolveFeedCard(output2, reference));
    outputJson(value3(await getFeedCardState(output2, responses, identity2, { carryReplyOnlyAnswer: true })));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedResponses(options, command) {
  try {
    const { responses } = await context(command);
    outputJson(value3(await listFeedResponses2(responses, { afterSequence: Number(options.after), limit: Number(options.limit) })));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedPayload(options, command) {
  try {
    const { responses } = await context(command);
    const payload = value3(await readFeedResponsePayload(responses, {
      responseId: options.response,
      cardId: options.card,
      revision: Number(options.revision),
      issuanceId: options.issuance
    }));
    outputJson(payload ?? null);
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedWatch(options, command) {
  let local;
  const abort = new AbortController();
  const stop = () => abort.abort();
  const alive = setInterval(() => {
  }, 6e4);
  try {
    const serviceAction = resolveFeedServiceAction({
      installService: options.installService,
      uninstallService: options.uninstallService,
      serviceStatus: options.serviceStatus,
      dryRun: options.dryRun,
      once: options.once,
      runner: options.runner,
      webhook: options.webhook
    });
    if ((serviceAction === void 0 || serviceAction === "install") && (!options.recipient || !String(options.recipient).trim())) {
      throw new CLIError("INVALID_INPUT", "--recipient <id> is required", ExitCode.USAGE_ERROR);
    }
    const webhook = await resolveFeedWebhookConfig({
      runner: options.runner,
      webhook: options.webhook,
      webhookSecretFile: options.webhookSecretFile,
      webhookFormat: options.webhookFormat
    });
    const runner = options.runner === void 0 ? void 0 : parseFeedRunner(options.runner);
    if (serviceAction !== void 0) {
      clearInterval(alive);
      value3(feedResourceNames2(FEED_PREFIX, options.agent));
      const globals = command.optsWithGlobals();
      const resolvedProfile = await ProfileManager.resolveContext(globals, { storedSession: "unused" });
      const profileDir = namedProfilePath(resolvedProfile.profile);
      const serviceName = options.serviceName !== void 0 ? validateServiceName(String(options.serviceName)) : defaultFeedServiceName(resolvedProfile.profile, options.agent);
      const handoffPath = resolve3(options.handoff ?? join2(profileDir, `feed-${options.agent}.sqlite`));
      const logFile = join2(profileDir, `feed-watch-${serviceName}.log`);
      const deliveryMode = webhook !== void 0 ? "webhook" : runner !== void 0 ? "runner" : void 0;
      if (serviceAction === "install") {
        if (!await ProfileManager.profileExists(resolvedProfile.profile)) {
          throw new CLIError(
            "PROFILE_NOT_FOUND",
            `Profile "${resolvedProfile.profile}" is not initialized. Run \`tinycloud init\` first.`
          );
        }
        const entryScript = process.argv[1];
        if (!entryScript) {
          throw new CLIError("INVALID_INPUT", "Cannot resolve CLI entrypoint path for service installation", ExitCode.USAGE_ERROR);
        }
        const argv = buildFeedWatchArgv({
          execPath: process.execPath,
          entryScript: resolve3(entryScript),
          profile: resolvedProfile.profile,
          host: globals.host,
          retry: globals.retry,
          agent: options.agent,
          space: options.space ?? "applications",
          recipient: options.recipient,
          handoffPath,
          runnerArgv: runner,
          webhookUrl: webhook?.url,
          webhookSecretFile: options.webhookSecretFile ? resolve3(options.webhookSecretFile) : void 0,
          webhookFormat: options.webhookFormat,
          autoAck: options.autoAck === true
        });
        const result = installFeedWatchService({
          spec: {
            argv,
            cwd: profileDir,
            // tinycloudHomePath() joins ".tinycloud" onto TC_HOME, so pass dirname(CONFIG_DIR).
            env: buildFeedServiceEnv(process.env, dirname4(CONFIG_DIR)),
            logFile,
            name: serviceName
          },
          profileDir,
          handoffPath,
          deliveryMode,
          dryRun: options.dryRun === true
        });
        output(
          result,
          () => result.dryRun ? result.plan ?? "" : `Installed service ${result.serviceName} (${result.file}). Logs: ${result.logFile}`
        );
        if (!result.dryRun && result.platform === "linux" && result.lingerEnabled === false) {
          process.stderr.write(`${linuxLingerNotice()}
`);
        }
        return;
      }
      if (serviceAction === "uninstall") {
        const result = uninstallFeedWatchService({
          serviceName,
          handoffPath,
          logFile,
          dryRun: options.dryRun === true
        });
        output(
          result,
          () => result.dryRun ? result.plan ?? "" : result.removed ? `Removed service ${result.serviceName} (${result.file}). Kept local handoff ledger at ${result.handoffPath}.` : `Service ${result.serviceName} was not installed. Kept local handoff ledger at ${result.handoffPath}.`
        );
        return;
      }
      const status = getFeedWatchServiceStatus({
        serviceName,
        handoffPath,
        logFile,
        ...deliveryMode ? { deliveryMode } : {}
      });
      output(status, () => [
        `Service: ${status.serviceName} (${status.unit})`,
        `Installed: ${status.installed ? "yes" : "no"} (${status.file})`,
        `Running: ${status.running ? "yes" : "no"} (${status.activeState}${status.pid ? `, pid ${status.pid}` : ""})`,
        `Handoff: ${status.handoffPath}`,
        `Log: ${status.logFile}`,
        ...status.lingerEnabled !== void 0 ? [`Linger: ${status.lingerEnabled === null ? "unknown" : status.lingerEnabled ? "enabled" : "disabled"}`] : []
      ].join("\n"));
      if (status.installed && status.platform === "linux" && status.lingerEnabled === false) {
        process.stderr.write(`${linuxLingerNotice()}
`);
      }
      return;
    }
    const { profile, node, space, output: feedOutput, responses, resources } = await context(command);
    const sender = parseSpaceUri2(space)?.owner;
    const directory = await ProfileManager.ensureProfileDir(profile.profile);
    local = await openFeedHandoff(options.handoff ?? join2(directory, `feed-${options.agent}.sqlite`));
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    const baseDeliver = webhook !== void 0 ? (response) => deliverFeedWebhook(webhook, response, { signal: abort.signal }) : runner !== void 0 ? (response) => runFeedRunner(runner, response, abort.signal) : printFeedResponse;
    const deliver = options.autoAck === true ? wrapDeliverWithAutoAck({ output: feedOutput, recipient: options.recipient, deliver: baseDeliver }) : baseDeliver;
    await listenFeedResponses({
      responses,
      handoff: local.handle,
      recipient: options.recipient,
      hooks: node.hooks,
      once: options.once === true,
      subscription: { space, service: "sql", pathPrefix: resources.responseResource },
      signal: abort.signal,
      deliver,
      ...sender ? { directMessages: { sender, deliver: baseDeliver } } : {},
      onWarning: (line) => process.stderr.write(`${line}
`),
      // The owner's card.md write wakes the watch with no response; show it once per version, on stderr.
      onWake: async () => {
        const { changed } = await cardMdOrDefaultForPublish(responses, directory, options.agent);
        if (changed) process.stderr.write(`${cardMdChangedText(changed)}
`);
      }
    });
  } catch (error) {
    return handleError(error);
  } finally {
    clearInterval(alive);
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    local?.close();
  }
}
export {
  registerFeedCommand,
  runFeedCardMd,
  runFeedConnect,
  runFeedDisconnect,
  runFeedExport,
  runFeedHandling,
  runFeedImport,
  runFeedList,
  runFeedMessage,
  runFeedPayload,
  runFeedPublish,
  runFeedReply,
  runFeedRespond,
  runFeedResponses,
  runFeedShow,
  runFeedWatch,
  runFeedWithdraw
};
//# sourceMappingURL=feed-GRRO4BWB.js.map