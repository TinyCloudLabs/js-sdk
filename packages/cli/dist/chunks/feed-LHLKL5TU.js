import {
  CARD_MD_RESOURCE,
  DEFAULT_CARD_MD,
  cardMdChangedText,
  cardMdOrDefaultForPublish,
  copyCardMdToAgent,
  markDefault,
  rememberCardMdVersion,
  wrapDeliverWithAutoAck
} from "./chunk-LZPTOOHB.js";
import {
  registerFeedCommand
} from "./chunk-WNUU7KAN.js";
import {
  resolveFeedSpace
} from "./chunk-DWMJLGBG.js";
import {
  parseFeedRunner,
  printFeedResponse,
  runFeedRunner
} from "./chunk-M637KKMI.js";
import {
  deliverFeedWebhook,
  resolveFeedWebhookConfig
} from "./chunk-IWZKFFDO.js";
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
} from "./chunk-OABWYBPI.js";
import {
  revokeIssuedDelegation
} from "./chunk-6EVJ3QIK.js";
import {
  parseExpiry
} from "./chunk-GHRMMBVK.js";
import {
  external_exports
} from "./chunk-DPEB6NTC.js";
import {
  ensureAuthenticated
} from "./chunk-KFHTLM3X.js";
import "./chunk-HK2UV2GS.js";
import "./chunk-P2B7L2VY.js";
import "./chunk-D2SJFIIY.js";
import "./chunk-6UMZWABG.js";
import "./chunk-ZEZ2XNH6.js";
import "./chunk-GKF5TURW.js";
import "./chunk-CW7E22B3.js";
import "./chunk-NB5I537V.js";
import "./chunk-56OH6RE7.js";
import "./chunk-UEBFBKBZ.js";
import "./chunk-AQZ2QISU.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-3U543KD5.js";
import "./chunk-FDB6BESK.js";
import "./chunk-L2LE6OFG.js";
import {
  ProfileManager
} from "./chunk-XJDDKQ6V.js";
import "./chunk-RV3VTREU.js";
import {
  CLIError,
  cliErrorFromService,
  handleError,
  wrapError
} from "./chunk-XTT4UTGB.js";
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
  listFeedResponses,
  listenFeedResponses,
  newFeedMessageSchema as newFeedMessageSchema2,
  newFeedResponseSchema as newFeedResponseSchema2,
  publishFeedCard as publishFeedCard3,
  readFeedCardMd,
  readFeedResponsePayload,
  recordFeedHandling,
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
var DID_SHAPE = /^did:[a-z0-9]+:[^\s]+$/;
async function connectFeedAgent(registry, source, activate) {
  if (!DID_SHAPE.test(source.agentDid)) {
    throw new CLIError("INVALID_ARGUMENT", `Invalid agent DID "${source.agentDid}": pass the agent's DID with --to (for example did:key:...). No token was reserved.`, ExitCode.USAGE_ERROR);
  }
  value(await registry.execute(`CREATE TABLE IF NOT EXISTS feed_agents (
    agent_id TEXT PRIMARY KEY, agent_did TEXT NOT NULL, label TEXT NOT NULL,
    output_resource TEXT NOT NULL UNIQUE, response_resource TEXT NOT NULL UNIQUE,
    authorization_json TEXT NOT NULL
  )`));
  value(await registry.execute(`CREATE TABLE IF NOT EXISTS feed_agent_bindings (
    agent_id TEXT PRIMARY KEY, agent_did TEXT NOT NULL,
    output_resource TEXT NOT NULL UNIQUE, response_resource TEXT NOT NULL UNIQUE
  )`));
  value(await registry.execute("DELETE FROM feed_agent_bindings WHERE agent_id = ? AND agent_did = ''", [source.sourceId]));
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
import { CAPABILITY_REGISTRY, isCapabilitySubset, parsePkhDid, parseSignedCompactUcanAttenuation, principalDid, spaceIdsEqual } from "@tinycloud/sdk-core";
import { signedCompactUcanExpiry } from "@tinycloud/node-sdk";
var MAX_PAGES = 16;
var MAX_CANCELLATION_ROUNDS = 3;
var RECONNECTING = "A new connection for this agent is being made right now. Stop whatever is running feed connect for it, then run feed disconnect again.";
var USE_CONNECT_PROFILE = "Run feed disconnect with the profile that ran feed connect.";
var REPLACED_KEY_NOTE = "Access given with a replaced sign-in key may not appear in these checks. This key can't cancel it. It can still work until its grant expires; there is no fixed lifetime limit in days.";
function readableDid(did) {
  if (typeof did !== "string" || new RegExp("\\s|\\p{C}", "u").test(did)) return;
  try {
    const principal = principalDid(did);
    if (principal.startsWith("did:pkh:eip155:") && !parsePkhDid(principal)) return;
    return principal;
  } catch {
    return void 0;
  }
}
function readFeedGrantIssuer(cid, authorization) {
  const { payload } = parseSignedCompactUcanAttenuation(authorization, cid);
  const issuer = readableDid(payload.iss);
  const audience = readableDid(payload.aud);
  if (!issuer || !audience) throw new Error("Unreadable Feed grant identity");
  return { issuer, audience, attenuation: payload.att };
}
function readAuthorization(value4) {
  try {
    const parsed = JSON.parse(value4);
    if (!parsed || typeof parsed !== "object" || !("cid" in parsed) || typeof parsed.cid !== "string" || !parsed.cid) return;
    if ("delegationHeader" in parsed) {
      const header = parsed.delegationHeader;
      if (!header || typeof header !== "object" || !("Authorization" in header) || typeof header.Authorization !== "string") return;
      return {
        cid: parsed.cid,
        ...readFeedGrantIssuer(parsed.cid, header.Authorization),
        expiresAt: signedCompactUcanExpiry(header.Authorization)?.toISOString() ?? null
      };
    }
    const expires = "expiry" in parsed && typeof parsed.expiry === "string" ? Date.parse(parsed.expiry) : NaN;
    return { cid: parsed.cid, expiresAt: Number.isFinite(expires) ? new Date(expires).toISOString() : null };
  } catch {
    return void 0;
  }
}
async function readRow(registry, table, agentId) {
  const columns = table === "feed_agents" ? ", authorization_json" : "";
  const found = await registry.query(`SELECT agent_did, output_resource, response_resource${columns} FROM ${table} WHERE agent_id = ?`, [agentId]);
  if (found.ok) return found.data.rows[0];
  if (!/no such table/i.test(found.error.message)) throw cliErrorFromService(found.error);
  return void 0;
}
async function disconnectFeedAgent(registry, agentId, signerDid, { space, query, accountList, revoke }) {
  let row = await readRow(registry, "feed_agents", agentId);
  const binding = row ?? await readRow(registry, "feed_agent_bindings", agentId);
  if (!binding) {
    throw new CLIError("FEED_AGENT_NOT_FOUND", `No agent is connected under the feed token "${safeInline(agentId)}". Nothing was changed.`, ExitCode.NOT_FOUND);
  }
  const did = readableDid(binding[0]);
  const signer = readableDid(signerDid);
  const resources = feedAgentPermissions(space, { outputResource: binding[1], responseResource: binding[2] });
  const expected = new Map(resources.map(({ service, path, actions }) => [`${service.slice("tinycloud.".length)}/${path}`, new Set(actions)]));
  const feedOperations = [...resources, { service: "tinycloud.hooks", path: `sql/${binding[1]}` }].flatMap(({ service, path }) => CAPABILITY_REGISTRY.filter((entry) => entry.service === service && !entry.urn.endsWith("/*")).map(({ urn }) => ({ service, path, actions: [urn] })));
  const relativeResource = (resource) => {
    const slash = resource.indexOf("/");
    return slash >= 0 && spaceIdsEqual(space, resource.slice(0, slash)) ? resource.slice(slash + 1) : void 0;
  };
  const outcomes = /* @__PURE__ */ new Map();
  const unreadableListings = /* @__PURE__ */ new Map();
  const candidates = /* @__PURE__ */ new Map();
  const recorded2 = /* @__PURE__ */ new Map();
  const separate = /* @__PURE__ */ new Map();
  const notes = /* @__PURE__ */ new Set([REPLACED_KEY_NOTE, "Separate grants are not changed."]);
  const matchesBundle = (permissions) => {
    if (permissions.length !== expected.size) return false;
    const seen = /* @__PURE__ */ new Set();
    for (const { resource, actions } of permissions) {
      const relative = relativeResource(resource);
      if (relative === void 0 || seen.has(relative)) return false;
      const allowed = expected.get(relative);
      if (allowed === void 0 || allowed.size !== new Set(actions).size || !actions.every((action) => allowed.has(action))) return false;
      seen.add(relative);
    }
    return true;
  };
  const coversFeed = (grant) => grant.resources.some(({ resource, actions }) => {
    const relative = resource.includes("#") ? void 0 : relativeResource(resource.split("?", 1)[0]);
    if (relative === void 0) return false;
    const slash = relative.indexOf("/");
    const service = `tinycloud.${slash < 0 ? relative : relative.slice(0, slash)}`;
    const path = slash < 0 ? "" : relative.slice(slash + 1);
    if (slash >= 0 && (path === "" || path === "/")) return false;
    const grantActions = service === "tinycloud.hooks" ? actions.filter((action) => action !== "tinycloud.hooks/*") : actions;
    return feedOperations.some((operation) => operation.service === service && isCapabilitySubset([operation], [{
      service,
      actions: grantActions,
      // Hook capability paths can name a whole segment (for example `hooks/sql`).
      path: service === "tinycloud.hooks" && path && path !== operation.path && !path.endsWith("/") ? `${path}/` : path
    }]).subset);
  });
  let failure;
  let latest;
  let removed = !row;
  const unreadable = (cid) => {
    const message = cid ? `Grant ${safeInline(cid)} couldn't be read.` : "The Feed registry entry couldn't be read.";
    notes.add(message);
    failure ??= new CLIError("FEED_GRANT_UNREADABLE", message);
    if (cid) unreadableListings.set(cid, { cid, expiresAt: null, status: "unreadable", reason: message });
  };
  let lastAuthorization;
  let lastRegistryCid;
  const rememberRegistryGrant = (current) => {
    if (!current) return;
    if (current[3] === lastAuthorization && current[0] === binding[0] && current[1] === binding[1] && current[2] === binding[2]) return lastRegistryCid;
    lastAuthorization = current[3];
    lastRegistryCid = void 0;
    const grant = readAuthorization(current[3]);
    if (!did || readableDid(current[0]) !== did || current[1] !== binding[1] || current[2] !== binding[2] || !grant || grant.audience !== void 0 && grant.audience !== did || grant.attenuation && !matchesBundle(Object.entries(grant.attenuation).map(([resource, actions]) => ({ resource, actions: Object.keys(actions) })))) {
      unreadable(grant?.cid);
      return;
    }
    latest ??= grant.cid;
    recorded2.set(grant.cid, grant);
    candidates.set(grant.cid, grant);
    separate.delete(grant.cid);
    lastRegistryCid = grant.cid;
    return grant.cid;
  };
  rememberRegistryGrant(row);
  if (!did || !signer) unreadable();
  const directions = accountList ? ["issued", "granted"] : ["issued"];
  let listingBoundReached = false;
  for (let round = 0; ; round++) {
    const pages = [];
    for (const direction of listingBoundReached ? [] : directions) {
      const seen = /* @__PURE__ */ new Set();
      let cursor;
      for (let pageNumber = 1; ; pageNumber++) {
        const page = await query({ direction, space, limit: 100, cursor });
        if (page.ok) {
          pages.push(page.data.items);
          cursor = page.data.nextCursor;
          if (cursor === void 0) break;
          if (pageNumber < MAX_PAGES && !seen.has(cursor)) {
            seen.add(cursor);
            continue;
          }
          listingBoundReached = true;
        }
        const source = direction === "issued" ? "this sign-in key's" : "the account's";
        const reason = !page.ok ? page.error.code : seen.has(cursor) ? "INVALID_CURSOR" : "PAGE_LIMIT";
        notes.add(`Couldn't finish checking ${source} grants (${reason}). Other grants may remain.`);
        failure ??= new CLIError(
          "FEED_GRANT_LIST_INCOMPLETE",
          `Couldn't finish checking ${source} grants.`,
          !page.ok && page.error.code !== "UNSUPPORTED_OPERATION" ? cliErrorFromService(page.error).exitCode : ExitCode.NODE_ERROR
        );
        break;
      }
    }
    try {
      row = await readRow(registry, "feed_agents", agentId);
      removed = !row;
    } catch (error) {
      row = void 0;
      removed = null;
      failure ??= wrapError(error);
      notes.add("Couldn't read the final Feed registry entry.");
    }
    const currentCid = rememberRegistryGrant(row);
    for (const page of pages) {
      for (const grant of page) {
        const { cid, status } = grant;
        const registryGrant = recorded2.get(cid);
        const issuer = readableDid(grant.delegatorDid);
        const audience = readableDid(grant.delegateDid);
        const expiresAt = grant.expiresAt?.toISOString() ?? null;
        const feedBundle = audience === did && matchesBundle(grant.resources);
        if (!issuer || !audience || registryGrant && (!feedBundle || registryGrant.issuer !== void 0 && registryGrant.issuer !== issuer)) {
          unreadable(cid);
          continue;
        }
        if (feedBundle) {
          candidates.set(cid, { cid, issuer, status, expiresAt: registryGrant?.issuer ? registryGrant.expiresAt : expiresAt });
        } else if (audience === did && status !== "revoked" && status !== "ancestor_revoked" && !(status === "expired" && grant.expiresAt !== null && grant.expiresAt.getTime() <= Date.now()) && coversFeed(grant)) {
          const reason = "This grant also gives Feed access but is not a Feed connection grant. It wasn't changed.";
          separate.set(cid, { cid, expiresAt, status: "separate", reason });
        }
      }
    }
    const pending = [...candidates.values()].filter(({ cid }) => !outcomes.has(cid) && (recorded2.has(cid) || !unreadableListings.has(cid)));
    if (round > 0 && pending.length === 0 && (!row || failure || separate.size > 0)) break;
    if (round === MAX_CANCELLATION_ROUNDS) {
      failure ??= new CLIError("FEED_CONNECTION_CHANGED", RECONNECTING);
      notes.add(RECONNECTING);
      for (const { cid, expiresAt } of pending) {
        outcomes.set(cid, { cid, expiresAt, status: "not_revoked", code: "FEED_CONNECTION_CHANGED", reason: "The connection changed during disconnect." });
      }
      break;
    }
    if (currentCid) pending.sort((a, b) => Number(b.cid === currentCid) - Number(a.cid === currentCid));
    for (const candidate of pending) {
      const { cid } = candidate;
      const registryGrant = recorded2.get(cid);
      const { issuer, expiresAt } = registryGrant?.issuer ? registryGrant : candidate;
      const status = unreadableListings.has(cid) ? void 0 : candidate.status;
      const pastExpiry = expiresAt !== null && Date.parse(expiresAt) <= Date.now();
      const replacedKeyExpired = pastExpiry && registryGrant?.issuer !== void 0 && signer !== void 0 && registryGrant.issuer !== signer;
      const elapsed = replacedKeyExpired || status === "expired" && pastExpiry;
      const ended = elapsed ? "expired" : status === "revoked" || status === "ancestor_revoked" ? "already_revoked" : void 0;
      const outcome = { cid, expiresAt };
      if (!registryGrant && ended && issuer !== void 0 && issuer !== signer) {
        outcomes.set(cid, { ...outcome, status: ended });
        continue;
      }
      try {
        await revoke(cid);
        outcomes.set(cid, { ...outcome, status: ended ?? "revoked" });
      } catch (error) {
        const cause = wrapError(error);
        if (cause.code === "REVOKE_UNAUTHORIZED" && issuer !== void 0 && issuer !== signer && ended) {
          outcomes.set(cid, { ...outcome, status: ended });
          continue;
        }
        if (cause.code === "TARGET_NOT_FOUND" && (replacedKeyExpired || candidate.status === void 0 && !unreadableListings.has(cid))) {
          outcomes.set(cid, { ...outcome, status: replacedKeyExpired ? "expired" : "not_found" });
          continue;
        }
        const reason = cause.code === "REVOKE_UNAUTHORIZED" ? issuer && issuer !== signer ? "Issued with a different sign-in key." : "This sign-in key couldn't cancel the grant." : `The node didn't confirm cancellation (${cause.code}).`;
        outcomes.set(cid, { ...outcome, status: "not_revoked", code: cause.code, reason });
        failure ??= new CLIError(cause.code, reason, cause.exitCode, { hint: cause.code === "REVOKE_UNAUTHORIZED" ? issuer && issuer !== signer ? "Use the issuing profile if it still has that key. Otherwise the grant ends at its expiry." : USE_CONNECT_PROFILE : "Run feed disconnect again with the same profile." });
      }
    }
    if (row && !failure && separate.size === 0) {
      const deleted = await registry.execute("DELETE FROM feed_agents WHERE agent_id = ? AND authorization_json = ?", [agentId, row[3]]);
      if (!deleted.ok) {
        failure = cliErrorFromService(deleted.error);
        notes.add("Couldn't remove the Feed registry entry.");
      }
    }
  }
  if (separate.size > 0) failure ??= new CLIError("FEED_SEPARATE_ACCESS", "A separate grant still gives Feed access. It wasn't changed.");
  const grants = [...outcomes.values(), ...[...unreadableListings.values()].filter(({ cid }) => !outcomes.has(cid) && !separate.has(cid)), ...separate.values()];
  if (grants.some(({ status }) => status === "revoked" || status === "already_revoked")) {
    notes.add("Already-open notifications may signal until their tickets expire (at most the node's limit, five minutes by default). They don't carry Feed data or allow writes.");
  }
  const latestStatus = latest && outcomes.get(latest)?.status;
  return {
    result: {
      agentId,
      ...latest ? { cid: latest } : {},
      revoked: latestStatus === "revoked" || latestStatus === "already_revoked",
      ...latestStatus === "not_found" ? { nodeHadNoGrant: true } : {},
      removed,
      complete: failure === void 0,
      grants,
      notes: [...notes]
    },
    failure
  };
}
function formatFeedDisconnect({ agentId, complete, removed, grants, notes }) {
  const labels = { revoked: "Cancelled", already_revoked: "Cancellation confirmed", expired: "Expired", not_found: "Not on this node" };
  const remaining = grants.filter((grant) => grant.status === "not_revoked" || grant.status === "unreadable" || grant.status === "separate");
  const reconnecting = notes.includes(RECONNECTING);
  const differentKey = remaining.some((grant) => grant.reason === "Issued with a different sign-in key.");
  const useConnectProfile = remaining.some((grant) => grant.reason === "This sign-in key couldn't cancel the grant.");
  const reviewSeparate = remaining.some((grant) => grant.status === "separate");
  const retry = notes.some((note) => note.startsWith("Couldn't ") || note.endsWith("couldn't be read.")) || remaining.some((grant) => grant.status === "not_revoked" && grant.code !== "FEED_CONNECTION_CHANGED" && grant.code !== "REVOKE_UNAUTHORIZED");
  return [
    complete ? `Known Feed access ended for ${safeInline(agentId)}.` : `Disconnect is incomplete for ${safeInline(agentId)}.`,
    complete ? "No grant found by these checks still gives access." : "Some Feed access may still work.",
    ...new Set(remaining.map(({ expiresAt, reason }) => `${expiresAt ? `Access may continue until ${expiresAt}.` : "An expiry date couldn't be confirmed."}${reason ? ` ${reason}` : ""}`)),
    ...notes,
    complete ? "No action is needed for the grants checked." : null,
    differentKey ? "Use the issuing profile if it still has that key. Otherwise wait for the grant to expire." : null,
    useConnectProfile ? USE_CONNECT_PROFILE : null,
    reviewSeparate ? "Review the separate grant before cancelling it." : null,
    !complete && (retry || !(reconnecting || differentKey || useConnectProfile || reviewSeparate)) ? "Run feed disconnect again with the same profile." : null,
    removed === null ? "The registry entry couldn't be checked." : removed ? "The registry entry is absent." : "The registry entry is still present.",
    ...grants.length === 0 ? [] : ["Grants:", ...grants.map(({ cid, status, expiresAt }) => `  ${safeInline(cid)}: ${status === "unreadable" ? "Couldn't be read" : status === "not_revoked" ? "Cancellation not confirmed" : status === "separate" ? "Separate grant, not changed" : labels[status]}` + (expiresAt && (status === "expired" || status === "not_revoked" || status === "separate") ? ` (${expiresAt})` : "") + ".")]
  ].filter((line) => line !== null).join("\n");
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
import { feedCardSchema as feedCardSchema2 } from "@tinycloud/sdk-services/feed";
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
  project: true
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

// src/feed/answered.ts
import { isDeepStrictEqual as isDeepStrictEqual2 } from "util";
import { publishFeedCard as publishFeedCard2 } from "@tinycloud/sdk-services/feed";
var WHERE_MAX = 40;
var PLACE = /^(?=.*[\p{L}\p{N}])(?:[\p{L}\p{M}\p{N} &+/@_#()-]|\.(?=[\p{L}\p{N}]))+$/u;
var TEXT_MAX = 1e4;
var CLOCK_SKEW_MS = 5 * 6e4;
var UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;
var usage = (message) => new CLIError("INVALID_INPUT", message, ExitCode.USAGE_ERROR);
var refused = (message) => new CLIError("INVALID_INPUT", `${message} Nothing was written.`);
var object2 = (value4) => value4 !== null && typeof value4 === "object" && !Array.isArray(value4) ? value4 : void 0;
var oneLine = (value4) => value4.replace(new RegExp("\\p{Default_Ignorable_Code_Point}", "gu"), "").replace(/[\s\p{Cc}\u2800]+/gu, " ").trim();
var QUOTE_MARKS = /[\p{Quotation_Mark}`´ʹ-ʽ˝ˮ״′-‷⁗❛-❠〃🙶-🙸]+/gu;
var quoted = (value4) => `\u201C${oneLine(value4).replace(QUOTE_MARKS, "'")}\u201D`;
function parseReportedAnswer(options, now = /* @__PURE__ */ new Date()) {
  if (options.choice === void 0 === (options.text === void 0)) throw usage("Give the owner's answer as either --choice <choiceId> or --text <words>.");
  const text2 = options.text?.trim();
  if (text2 !== void 0 && (!oneLine(text2) || text2.length > TEXT_MAX)) throw usage(`--text must be 1 to ${TEXT_MAX} characters.`);
  const where = oneLine(options.where);
  if (where.length > WHERE_MAX || !PLACE.test(where)) throw usage(`--where must be the name of the place the owner answered, such as "Day Planner": at most ${WHERE_MAX} letters, numbers and spaces.`);
  const time = options.at === void 0 ? now.getTime() : UTC_TIME.test(options.at) ? Date.parse(options.at) : Number.NaN;
  if (!Number.isFinite(time) || options.at !== void 0 && new Date(time).toISOString().slice(0, 10) !== options.at.slice(0, 10)) {
    throw usage("--at must be a UTC time such as 2026-11-03T09:00:00Z.");
  }
  if (time > now.getTime() + CLOCK_SKEW_MS) throw usage("--at is in the future.");
  return { answer: text2 === void 0 ? { choiceId: options.choice } : { text: text2 }, where, at: new Date(time).toISOString() };
}
function onlyAddsReplies(previous, next) {
  const split = ({ revision: _revision, issuanceId: _issuance, createdAt: _created, payload = {}, ...card }) => {
    const { replies = [], render, ...rest } = payload;
    return { replies, render, rest: { ...card, payload: rest } };
  };
  const before = split(previous);
  const after = split(next);
  if (!Array.isArray(before.replies) || !Array.isArray(after.replies) || after.replies.length <= before.replies.length) return false;
  const firstReply = before.replies.length === 0 && (before.render ?? "post") === "post" && after.render === "thread";
  return (firstReply || before.render === after.render) && isDeepStrictEqual2(before.rest, after.rest) && isDeepStrictEqual2(before.replies, after.replies.slice(0, before.replies.length));
}
var issuanceKey = (revision, issuanceId) => JSON.stringify([Number(revision), issuanceId]);
async function droppedQuestion(output2, latest, dropped) {
  const result = await output2.query(
    `SELECT card_json FROM feed_cards WHERE sequence IN (SELECT MAX(sequence) FROM feed_cards WHERE card_id = ? AND revision < ? GROUP BY revision)
     ORDER BY revision DESC`,
    [latest.cardId, latest.revision]
  );
  if (!result.ok) throw cliErrorFromService(result.error);
  let card = latest;
  for (const [json] of result.data.rows) {
    if (dropped.has(issuanceKey(card.revision, card.issuanceId))) return true;
    const previous = JSON.parse(String(json));
    if (!onlyAddsReplies(previous, card)) return false;
    card = previous;
  }
  return dropped.has(issuanceKey(card.revision, card.issuanceId));
}
async function ownerResponse(responses, cardId) {
  const field = (name) => `json_extract(r.response_json, '$.${name}')`;
  const result = await responses.query(
    `SELECT ${field("kind")}, p.payload_type, r.response_id, r.revision, ${field("choiceId")}, ${field("text")}, ${field("createdAt")}, r.issuance_id
     FROM feed_responses r LEFT JOIN feed_response_payloads p ON p.response_id = r.response_id
     WHERE r.card_id = ? ORDER BY r.sequence DESC`,
    [cardId],
    { redactErrors: true }
  );
  if (!result.ok) throw cliErrorFromService(result.error);
  const rows = result.data.rows;
  const answer = rows.find(([kind]) => kind === "answer" || kind === "followup");
  const dropped = new Set(rows.filter(([, payloadType]) => payloadType === "feed.drop").map((row) => issuanceKey(row[3], row[7])));
  if (!answer) return { dropped };
  const [, , responseId, revision, choiceId, text2, createdAt] = answer;
  return {
    dropped,
    answer: {
      responseId: String(responseId),
      revision: Number(revision),
      ...typeof choiceId === "string" ? { choiceId } : {},
      ...typeof text2 === "string" ? { text: text2 } : {},
      createdAt: String(createdAt)
    }
  };
}
function recorded(card) {
  const resolution = object2(card.payload?.resolution);
  const reported = object2(resolution?.reportedAnswer);
  if (!reported || card.payload?.withdrawn !== void 0) return void 0;
  const answer = typeof reported.choiceId === "string" ? { choiceId: reported.choiceId } : { text: String(reported.text) };
  return { answer, where: String(reported.where), at: String(resolution.at) };
}
var label = (card, choiceId) => card.choices?.find((choice) => choice.id === choiceId)?.label ?? choiceId;
function described(card, { answer, where }) {
  return "choiceId" in answer ? `you chose ${quoted(label(card, answer.choiceId))} in ${quoted(where)}.` : `you answered in ${quoted(where)}: ${quoted(answer.text)}.`;
}
function already(card, answer) {
  const earlier = recorded(card);
  if (!earlier) return void 0;
  if (JSON.stringify(earlier.answer) !== JSON.stringify(answer)) {
    const said = "choiceId" in earlier.answer ? `choice ${JSON.stringify(earlier.answer.choiceId)}` : `text ${JSON.stringify(earlier.answer.text)}`;
    throw refused(`A different answer is already recorded on this card: ${said}, in ${JSON.stringify(earlier.where)} at ${earlier.at}.`);
  }
  return {
    cardId: card.cardId,
    revision: card.revision,
    issuanceId: card.issuanceId,
    reportedAnswer: { ...earlier.answer, where: earlier.where },
    answeredAt: earlier.at,
    alreadyAnswered: true
  };
}
function refusal(card, answer) {
  if (card.payload?.withdrawn !== void 0) return "This card was withdrawn.";
  if (card.payload?.resolution !== void 0) return "This card is already closed.";
  if (card.kind !== "decision" || !card.needsResponse) return "This card doesn't ask for an answer: only an open decision can be closed as answered.";
  if (card.payload?.page !== void 0) return "This card has a page of questions: only a plain decision can be closed as answered.";
  if ("choiceId" in answer && !card.choices?.some((choice) => choice.id === answer.choiceId)) {
    return `This card has no choice ${JSON.stringify(answer.choiceId)}. Its choices are: ${card.choices?.map((choice) => choice.id).join(", ") || "none"}.`;
  }
  return void 0;
}
async function answerFeedCardElsewhere(databases, cardId, report, now = /* @__PURE__ */ new Date()) {
  const { output: output2, responses } = databases;
  const { answer, where, at } = report;
  const latest = await latestPublishedCard(output2, cardId);
  if (!latest) throw new CLIError("NOT_FOUND", `No published card has the ID ${JSON.stringify(cardId)}`, ExitCode.NOT_FOUND);
  if (latest.payload?.sitrep !== void 0 || latest.payload?.sitrepThread !== void 0) {
    throw refused("This is a typed card, such as an approval: only a plain decision can be closed as answered.");
  }
  const owner = await ownerResponse(responses, cardId);
  if (owner.answer) return { cardId, alreadyAnswered: true, answeredInFeed: owner.answer };
  const done = already(latest, answer);
  if (done) return done;
  const reason = refusal(latest, answer);
  if (reason) throw refused(reason);
  if (owner.dropped.size > 0 && await droppedQuestion(output2, latest, owner.dropped)) throw refused("The owner dropped this card in the Feed.");
  const closed = {
    ...latest,
    revision: latest.revision + 1,
    // Fixed from the card it closes, so two runs at once, or a retry that lost its reply, leave one report.
    issuanceId: `${latest.issuanceId}-answered-elsewhere`,
    needsResponse: false,
    createdAt: now.toISOString(),
    payload: {
      ...latest.payload,
      // Apps that don't know reportedAnswer show "Resolved" and this reason, so it says who reported it.
      resolution: { state: "resolved", reason: `This card's agent says ${described(latest, report)}`, at, reportedAnswer: { ...answer, where } }
    }
  };
  const published = await publishFeedCard2(output2, closed);
  if (!published.ok) {
    const current = await latestPublishedCard(output2, cardId);
    const first = current && already(current, answer);
    if (first) return first;
    throw cliErrorFromService(published.error);
  }
  return { cardId, revision: closed.revision, issuanceId: closed.issuanceId, reportedAnswer: { ...answer, where }, answeredAt: at, alreadyAnswered: false };
}

// src/commands/feed.ts
function value3(result) {
  if (!result.ok) throw cliErrorFromService(result.error);
  return result.data;
}
async function context(command, preferNewestDelegations = true) {
  const opts = command.optsWithGlobals();
  const profile = await ProfileManager.resolveContext(opts);
  const node = await ensureAuthenticated(profile, { preferNewestDelegations });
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
    const { node, space, sql, resources, output: output2, responses } = await context(command, false);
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
      const { issuer } = readFeedGrantIssuer(delegation2.cid, delegation2.delegationHeader.Authorization);
      return { ...delegation2, delegatorDID: issuer };
    });
    outputJson({ source, delegation });
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedDisconnect(options, command) {
  try {
    const { node, sql, profile, space } = await context(command, false);
    const accountList = [node.accountSpaceId, node.spaceId].some((spaceId) => spaceId !== void 0 && node.hasRuntimePermissions([{ service: "tinycloud.delegation", space: spaceId, path: "", actions: ["tinycloud.delegation/list"] }]));
    const { result, failure } = await disconnectFeedAgent(sql.db(FEED_REGISTRY), options.agent, node.sessionDid, {
      space,
      accountList,
      query: (options2) => node.delegationManager.query(options2),
      revoke: async (cid) => {
        await revokeIssuedDelegation(node, profile, cid);
      }
    });
    output(result, () => formatFeedDisconnect(result));
    if (failure) {
      await new Promise((resolve4) => process.stdout.write("", () => resolve4()));
      return handleError(failure);
    }
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedPublish(options, command) {
  try {
    const { card, warnings } = prepareFeedCard(await readFile2(options.file, "utf8"));
    if (options.supersedes === card.cardId) {
      throw new CLIError("INVALID_INPUT", "--supersedes names this card's own ID: publish a higher revision of it instead.", ExitCode.USAGE_ERROR);
    }
    const { output: output2, responses, profile } = await context(command);
    if (options.supersedes !== void 0 && !await latestPublishedCard(output2, options.supersedes)) {
      throw new CLIError("NOT_FOUND", `--supersedes: no published card has the ID ${JSON.stringify(options.supersedes)}. Nothing was published.`, ExitCode.NOT_FOUND);
    }
    const published = value3(await publishFeedCard3(output2, card));
    for (const { message } of warnings) process.stderr.write(`${message}
`);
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
      ...cardMd === void 0 ? {} : { cardMd },
      ...warnings.length === 0 ? {} : { warnings },
      ...superseded === void 0 ? {} : { superseded }
    });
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
async function runFeedAnswered(options, command) {
  try {
    const report = parseReportedAnswer(options);
    const { output: output2, responses } = await context(command);
    const result = await answerFeedCardElsewhere({ output: output2, responses }, options.card, report);
    if ("answeredInFeed" in result) process.stderr.write("The owner already answered this card in the Feed. That answer stands; nothing was written.\n");
    outputJson(result);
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
    outputJson(value3(await recordFeedHandling(output2, handling)));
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
    outputJson(value3(await getFeedCardState(output2, responses, identity2)));
  } catch (error) {
    return handleError(error);
  }
}
async function runFeedResponses(options, command) {
  try {
    const { responses } = await context(command);
    outputJson(value3(await listFeedResponses(responses, { afterSequence: Number(options.after), limit: Number(options.limit) })));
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
    const send = webhook !== void 0 ? (response) => deliverFeedWebhook(webhook, response, { signal: abort.signal }) : runner !== void 0 ? (response) => runFeedRunner(runner, response, abort.signal) : printFeedResponse;
    let handedOver = 0;
    const baseDeliver = async (response) => {
      const state = await send(response);
      if (state === "delivered") handedOver += 1;
      return state;
    };
    let readFailed = false;
    const reads = {
      query: (async (...args) => {
        readFailed = true;
        const result = await responses.query(...args);
        readFailed = !result.ok;
        return result;
      })
    };
    const deliver = options.autoAck === true ? wrapDeliverWithAutoAck({ output: feedOutput, recipient: options.recipient, deliver: baseDeliver }) : baseDeliver;
    await listenFeedResponses({
      responses: reads,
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
    if (options.once === true) {
      const early = readFailed && !abort.signal.aborted ? " early because a request to the node failed" : "";
      process.stderr.write(`feed watch --once handed over ${handedOver} ${handedOver === 1 ? "reply" : "replies"}. It has stopped${early} and is no longer watching. Start the watch again for further replies.
`);
    }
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
  runFeedAnswered,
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
  runFeedRespond,
  runFeedResponses,
  runFeedShow,
  runFeedWatch,
  runFeedWithdraw
};
//# sourceMappingURL=feed-LHLKL5TU.js.map