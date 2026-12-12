import {
  isRawEncryptionPermission
} from "./chunk-URQ3F5QW.js";
import {
  normalizePkhIdentifier
} from "./chunk-QACEPG2R.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  CLI_DEFAULT_SESSION_EXPIRY_MS,
  ExitCode,
  safeClipped,
  safeClippedList,
  safeInline
} from "./chunk-QMWSDNPC.js";

// src/lib/apps-agent-preset.ts
import { parseExpiry, SERVICE_LONG_TO_SHORT, VAULT_PERMISSION_SERVICE } from "@tinycloud/sdk-core";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
var APPS_AGENT_PRESET = "apps-agent";
var APPS_AGENT_SPACE = "applications";
var APPS_AGENT_EXPIRY_DAYS = 7;
var APPS_AGENT_EXPIRY = `${APPS_AGENT_EXPIRY_DAYS}d`;
var DAY_MS = 864e5;
var APPS_AGENT_WRITE_FOLDERS = ["knowledge/", "prefs/"];
var APPS_AGENT_VARIANTS = {
  read: {
    grants: [
      { service: "tinycloud.kv", actions: ["tinycloud.kv/get", "tinycloud.kv/list"], within: [""] },
      { service: "tinycloud.sql", actions: ["tinycloud.sql/read"], within: [""] }
    ],
    perAppOnly: false,
    schemaForCatalogApps: false
  },
  write: {
    grants: [
      { service: "tinycloud.kv", actions: ["tinycloud.kv/get", "tinycloud.kv/list"], within: [""] },
      { service: "tinycloud.kv", actions: ["tinycloud.kv/put"], within: APPS_AGENT_WRITE_FOLDERS },
      { service: "tinycloud.sql", actions: ["tinycloud.sql/read", "tinycloud.sql/write"], within: [""] }
    ],
    perAppOnly: true,
    schemaForCatalogApps: true
  }
};
var APPS_AGENT_SCHEMA_DATABASES = {
  "xyz.tinycloud.sample.healthlog": "healthlog"
};
var SCHEMA_ACTION = "tinycloud.sql/schema";
var ACTION_WORDS = {
  "tinycloud.kv/get": "read files",
  "tinycloud.kv/list": "list files",
  "tinycloud.kv/put": "create and overwrite files",
  "tinycloud.kv/del": "delete files",
  "tinycloud.kv/metadata": "read file metadata",
  "tinycloud.sql/read": "read table rows",
  "tinycloud.sql/write": "add, change and delete table rows",
  "tinycloud.sql/schema": "create, change and drop tables",
  "tinycloud.sql/admin": "do anything in the database",
  "tinycloud.delegation/create": "can give other people or agents access on your behalf",
  "tinycloud.delegation/revoke": "can cancel access you gave",
  "tinycloud.delegation/*": "can do everything the delegation permissions allow, including giving access on to others",
  "tinycloud.kv/*": "do anything with files (read, write, delete)",
  "tinycloud.sql/*": "do anything in the database",
  "tinycloud.capabilities/read": "see which permissions this key holds"
};
var STRUCTURE_ACTIONS = {
  "tinycloud.sql/schema": true,
  "tinycloud.sql/admin": true,
  "tinycloud.sql/*": true
};
var APP_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
var APP_ID_RULE = "an app id looks like xyz.example.app: letters, digits, dots, hyphens and underscores, no slashes or spaces";
function isAppId(value) {
  return value.length <= 200 && APP_ID.test(value);
}
function appsAgentPermissions(mode, appIds = []) {
  const bases = appIds.length === 0 ? [""] : appIds.map((appId) => `${appId}/`);
  const grants = APPS_AGENT_VARIANTS[mode].grants.flatMap(({ service, actions, within }) => within.flatMap((folder) => bases.map((base) => ({ service, space: APPS_AGENT_SPACE, path: `${base}${folder}`, actions: [...actions] }))));
  const schema = APPS_AGENT_VARIANTS[mode].schemaForCatalogApps ? schemaPathsFor(appIds).map((path) => ({ service: "tinycloud.sql", space: APPS_AGENT_SPACE, path, actions: [SCHEMA_ACTION] })) : [];
  return [...grants, ...schema];
}
function schemaPathsFor(appIds) {
  return appIds.flatMap((appId) => {
    if (!Object.hasOwn(APPS_AGENT_SCHEMA_DATABASES, appId)) return [];
    return [`${appId}/${APPS_AGENT_SCHEMA_DATABASES[appId]}`];
  });
}
function quoteApps(appIds) {
  return appIds.map((appId) => `\`${appId}\``).join(", ");
}
function lifetimePhrase(ms) {
  if (ms >= DAY_MS) {
    const days = Math.ceil(ms / DAY_MS);
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  const hours = Math.max(1, Math.ceil(ms / 36e5));
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}
function revokeSentence(lifetimeMs2) {
  return `It lasts up to ${lifetimePhrase(lifetimeMs2)}; revoke it any time with \`${CLI_NAME} delegation revoke <id>\`.`;
}
function appsAgentScopeNotice(mode, appIds = []) {
  const variant = APPS_AGENT_VARIANTS[mode];
  const writes = variant.grants.some(({ actions }) => actions.includes("tinycloud.kv/put"));
  const writableFolders = appIds.flatMap((appId) => APPS_AGENT_WRITE_FOLDERS.map((folder) => `\`${appId}/${folder}\``)).join(", ");
  const reads = writes ? `read everything there, write knowledge and data files (${writableFolders}), and add, change and delete table rows` : "list and read its files and read its table rows";
  const scope = appIds.length === 0 ? `ALL your installed apps' data in the \`${APPS_AGENT_SPACE}\` space` : `the data of ${quoteApps(appIds)} (everything under ${appIds.map((appId) => `\`${appId}/\``).join(", ")}) in the \`${APPS_AGENT_SPACE}\` space`;
  const lines = [
    writes ? `This gives the agent access to ${scope}: it can ${reads}.` : `This gives the agent READ-ONLY access to ${scope}: it can ${reads}.`
  ];
  if (writes) {
    const schemaPaths = schemaPathsFor(appIds).map((path) => `\`${path}\``);
    lines.push(
      `It cannot change ${appIds.length === 1 ? "the app's" : "the apps'"} code, manifest or install record: files outside those folders are read-only for it.`,
      `SQL write is separate from that: it can add, change and delete ${appIds.length === 1 ? "this app's" : "these apps'"} table rows.`,
      variant.schemaForCatalogApps && schemaPaths.length > 0 ? `It can also create, change and drop the tables in ${schemaPaths.join(", ")}, which the app needs to set itself up. That grant names no other database for table changes. Nodes before 1.21.6 do not enforce that database limit, so the write grant may still let it change tables elsewhere there.` : "This grant does not include permission to create, change or drop tables (tinycloud.sql/schema). Nodes before 1.21.6 do not enforce that split, so the write grant may still let it do so there.",
      "It cannot touch other apps, other spaces or secrets."
    );
  } else {
    lines.push("It cannot create, change or delete anything, and it cannot touch other spaces or secrets.");
  }
  lines.push(revokeSentence(APPS_AGENT_EXPIRY_DAYS * DAY_MS));
  return lines.join("\n");
}
function usage(message) {
  return new CLIError("INVALID_ARGUMENT", message, ExitCode.USAGE_ERROR);
}
function resolveAppsAgentRequest(options) {
  const apps = options.app ?? [];
  if (options.preset === void 0) {
    if (apps.length > 0 || options.write === true) {
      throw usage(`--app and --write require --preset ${APPS_AGENT_PRESET}.`);
    }
    return void 0;
  }
  if (options.preset !== APPS_AGENT_PRESET) {
    throw usage(`Unknown --preset "${safeClipped(options.preset)}". Available: ${APPS_AGENT_PRESET}.`);
  }
  if ((options.cap?.length ?? 0) > 0 || options.permission !== void 0 || options.manifest !== void 0 || options.expiry !== void 0) {
    throw usage(
      `--preset ${APPS_AGENT_PRESET} is the whole request (${APPS_AGENT_EXPIRY}); it cannot be combined with --cap, --permission, --manifest or --expiry.`
    );
  }
  if (options.device === true) {
    throw usage(`--preset ${APPS_AGENT_PRESET} includes SQL, which device approval cannot grant. Use browser or --paste approval.`);
  }
  const mode = options.write === true ? "write" : "read";
  const appIds = [...new Set(apps)];
  for (const appId of appIds) {
    if (!isAppId(appId)) throw usage(`Invalid --app "${safeClipped(appId)}": ${APP_ID_RULE}.`);
  }
  if (APPS_AGENT_VARIANTS[mode].perAppOnly && appIds.length === 0) {
    throw usage("--write needs --app <app_id>: write access is only given for named apps, never for the whole space.");
  }
  return { mode, appIds };
}
function lifetimeMs(value) {
  try {
    if (value === void 0) return CLI_DEFAULT_SESSION_EXPIRY_MS;
    if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : void 0;
    return /^\d+$/.test(value.trim()) ? Number(value.trim()) : parseExpiry(value);
  } catch {
    return void 0;
  }
}
function inApplicationsSpace(entry, applicationsSpace) {
  return normalizePkhIdentifier(entry.space ?? "") === normalizePkhIdentifier(applicationsSpace);
}
function sameActions(have, want) {
  return have.length === want.length && want.every((action) => have.includes(action));
}
function matchAppsAgentRequest(requested, requestedExpiry, applicationsSpace) {
  if (lifetimeMs(requestedExpiry) !== APPS_AGENT_EXPIRY_DAYS * DAY_MS) return void 0;
  if (requested.some((entry) => entry.expiry !== void 0 || entry.caveats !== void 0)) return void 0;
  const kvPaths = requested.filter((entry) => entry.service === "tinycloud.kv").map((entry) => entry.path);
  const appIds = [];
  for (const path of kvPaths) {
    if (path === "") continue;
    const slash = path.indexOf("/");
    const appId = path.slice(0, slash);
    if (slash < 1 || !isAppId(appId)) return void 0;
    if (!appIds.includes(appId)) appIds.push(appId);
  }
  if (appIds.length > 0 && kvPaths.includes("")) return void 0;
  for (const mode of ["read", "write"]) {
    if (APPS_AGENT_VARIANTS[mode].perAppOnly && appIds.length === 0) continue;
    const expected = appsAgentPermissions(mode, appIds);
    const exact = requested.length === expected.length && expected.every((want) => requested.some((have) => have.service === want.service && inApplicationsSpace(have, applicationsSpace) && have.path === want.path && sameActions(have.actions, want.actions)));
    if (exact) return { mode, appIds };
  }
  return void 0;
}
var RAW_ENCRYPTION_SPACE = "encryption";
function badRequest(message) {
  return new CLIError("INVALID_AUTH_REQUEST", `${message} Nothing was signed.`, ExitCode.USAGE_ERROR);
}
var DID_SHAPE = /^did:[a-z0-9]+:[A-Za-z0-9._:%#-]+$/;
function assertRequestFields(request) {
  if (typeof request.sessionDid !== "string" || request.sessionDid.length > 300 || !DID_SHAPE.test(request.sessionDid)) {
    throw badRequest("The request's sessionDid is not a valid DID.");
  }
  if (request.requestedExpiry !== void 0 && (typeof request.requestedExpiry !== "string" && typeof request.requestedExpiry !== "number" || lifetimeMs(request.requestedExpiry) === void 0)) {
    throw badRequest("The request's requestedExpiry is not a duration such as 7d or 12h.");
  }
}
function entriesForSigning(requested) {
  return requested.map((entry, index) => {
    const label = `Entry ${index + 1} of the request`;
    if (typeof entry !== "object" || entry === null || typeof entry.service !== "string" || entry.service === "" || typeof entry.path !== "string" || !Array.isArray(entry.actions) || entry.actions.length === 0 || entry.actions.some((action) => typeof action !== "string" || action === "")) {
      throw badRequest(`${label} is malformed: it needs a service, a path and at least one action.`);
    }
    if (entry.service === VAULT_PERMISSION_SERVICE || entry.service === "vault") {
      throw badRequest(`${label} asks for the vault (\`tinycloud.vault\`). This command does not sign vault access from a request file: the signer turns it into KV access on \`vault/\` for the vault actions you listed, so the printed list would not show what is signed.`);
    }
    if (entry.space !== void 0 && (typeof entry.space !== "string" || entry.space === "")) {
      throw badRequest(`${label} has an empty space: name the space, or leave it out to mean your \`${APPS_AGENT_SPACE}\` space.`);
    }
    return entry.space === void 0 && !isRawEncryptionPermission(entry) ? { ...entry, space: APPS_AGENT_SPACE } : entry;
  });
}
function finalizeSigningEntries(resolved) {
  const merged = /* @__PURE__ */ new Map();
  const spaces = /* @__PURE__ */ new Set();
  const spellings = /* @__PURE__ */ new Map();
  resolved.forEach((entry, index) => {
    const label = `Entry ${index + 1} of the request`;
    if (SERVICE_LONG_TO_SHORT[entry.service] === void 0) {
      throw badRequest(`${label} names the service "${safeClipped(entry.service)}", which the signer cannot sign.`);
    }
    const space = entry.space;
    const raw = isRawEncryptionPermission(entry);
    const concrete = typeof space === "string" && (space.startsWith("tinycloud:") || space === RAW_ENCRYPTION_SPACE && raw);
    if (!concrete) {
      throw badRequest(`${label} does not resolve to a concrete space (got "${safeClipped(String(space))}").`);
    }
    const normalized = normalizePkhIdentifier(space);
    if (!raw) spaces.add(normalized);
    const spelled = spellings.get(normalized) ?? space;
    spellings.set(normalized, spelled);
    const unified = { ...entry, space: spelled };
    const key = JSON.stringify([entry.service, normalized, entry.path, entry.expiry ?? null, entry.caveats ?? null]);
    const existing = merged.get(key);
    merged.set(key, existing === void 0 ? unified : { ...existing, actions: [...existing.actions, ...entry.actions] });
  });
  if (spaces.size > 1) {
    throw badRequest(`The request names ${spaces.size} different spaces (${safeClippedList([...spaces])}); a grant covers one space, so make one request per space.`);
  }
  return [...merged.values()].map((entry) => ({ ...entry, actions: [...new Set(entry.actions)].sort() }));
}
function describeAction(action) {
  if (Object.prototype.hasOwnProperty.call(ACTION_WORDS, action)) return ACTION_WORDS[action];
  return action.endsWith("/*") ? `ALL abilities of ${safeInline(action.slice(0, -2))} (unrecognised: grants ${safeInline(action)})` : `unrecognised: grants ${safeInline(action)}`;
}
function describeEntry(entry, applicationsSpace) {
  const inApplications = inApplicationsSpace(entry, applicationsSpace);
  const space = inApplications ? "your `applications` space" : `space \`${safeInline(entry.space ?? "")}\``;
  const wholeSpace = entry.path === "" || entry.path === "/";
  const where = wholeSpace ? inApplications ? `ALL apps in ${space}` : `everything in ${space}` : `\`${safeInline(entry.path)}\` in ${space}`;
  const known = entry.service === "tinycloud.kv" || entry.service === "tinycloud.sql" || entry.service === "tinycloud.delegation" || entry.service === "tinycloud.capabilities";
  const service = known ? safeInline(entry.service) : `unrecognised service ${safeInline(entry.service)}`;
  return `${entry.actions.map(describeAction).join(", ")} on ${where} (${service})`;
}
function withinPresetSet(entry, applicationsSpace) {
  if (!inApplicationsSpace(entry, applicationsSpace) || entry.caveats !== void 0) return false;
  if (entry.path.split("/").some((segment) => segment === "." || segment === "..")) return false;
  if (entry.actions.includes(SCHEMA_ACTION)) return false;
  const slash = entry.path.indexOf("/");
  const folder = slash > 0 && isAppId(entry.path.slice(0, slash)) ? entry.path.slice(slash + 1) : void 0;
  const grants = Object.values(APPS_AGENT_VARIANTS).flatMap(({ grants: variantGrants }) => variantGrants.filter((grant) => grant.service === entry.service));
  return entry.actions.length > 0 && entry.actions.every((action) => grants.some((grant) => grant.actions.includes(action) && (!(action.endsWith("/put") || action.endsWith("/write")) || folder !== void 0 && grant.within.some((within) => folder.startsWith(within)))));
}
function describeGrantScope(requested, requestedExpiry, applicationsSpace, maxLifetimeMs) {
  const preset = matchAppsAgentRequest(requested, requestedExpiry, applicationsSpace);
  if (preset !== void 0) {
    return { text: appsAgentScopeNotice(preset.mode, preset.appIds), entries: requested, extras: [] };
  }
  const touchesApplications = requested.some((entry) => (entry.space ?? "").split(":").at(-1) === APPS_AGENT_SPACE);
  const extras = touchesApplications ? requested.filter((entry) => !withinPresetSet(entry, applicationsSpace)) : [];
  const others = requested.filter((entry) => !extras.includes(entry));
  const lines = [
    extras.length > 0 ? "This request asks for MORE than the apps-agent preset. Entries marked ! go beyond it:" : touchesApplications ? "This request is not the standard apps-agent grant (other paths or lifetime). It asks for:" : "This request asks for:",
    ...extras.map((entry) => `! ${describeEntry(entry, applicationsSpace)}`),
    ...others.map((entry) => `- ${describeEntry(entry, applicationsSpace)}`)
  ];
  if (requested.some((entry) => entry.service === "tinycloud.sql" && entry.actions.some((action) => Object.hasOwn(STRUCTURE_ACTIONS, action)))) {
    lines.push("This request can create, change and drop tables (an SQL schema, admin or wildcard entry).");
  }
  const entryLifetimes = requested.filter((entry) => entry.expiry !== void 0).map((entry) => lifetimeMs(entry.expiry));
  const durations = [lifetimeMs(requestedExpiry), ...entryLifetimes].filter((ms) => ms !== void 0).map((ms) => Math.min(ms, maxLifetimeMs ?? Number.POSITIVE_INFINITY));
  const longest = Math.max(...durations);
  lines.push(
    durations.length === 0 || !Number.isFinite(longest) ? "Its lifetime could not be read from the request." : `It lasts up to ${lifetimePhrase(longest)}${requestedExpiry === void 0 ? " (no lifetime was requested; this is the default)" : ""}; revoke it any time with \`${CLI_NAME} delegation revoke <id>\`.`
  );
  return { text: lines.join("\n"), entries: requested, extras };
}

export {
  APPS_AGENT_SPACE,
  APPS_AGENT_EXPIRY,
  APP_ID_RULE,
  isAppId,
  appsAgentPermissions,
  appsAgentScopeNotice,
  resolveAppsAgentRequest,
  assertRequestFields,
  entriesForSigning,
  finalizeSigningEntries,
  describeGrantScope
};
//# sourceMappingURL=chunk-6GDIWKV7.js.map