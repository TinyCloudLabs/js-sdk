import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode,
  safeClipped
} from "./chunk-3RSXBCGK.js";
import {
  __commonJS,
  __toESM
} from "./chunk-W7NC74ZX.js";

// ../../node_modules/ms/index.js
var require_ms = __commonJS({
  "../../node_modules/ms/index.js"(exports, module) {
    "use strict";
    var s = 1e3;
    var m = s * 60;
    var h = m * 60;
    var d = h * 24;
    var w = d * 7;
    var y = d * 365.25;
    module.exports = function(val, options) {
      options = options || {};
      var type = typeof val;
      if (type === "string" && val.length > 0) {
        return parse(val);
      } else if (type === "number" && isFinite(val)) {
        return options.long ? fmtLong(val) : fmtShort(val);
      }
      throw new Error(
        "val is not a non-empty string or a valid number. val=" + JSON.stringify(val)
      );
    };
    function parse(str) {
      str = String(str);
      if (str.length > 100) {
        return;
      }
      var match = /^(-?(?:\d+)?\.?\d+) *(milliseconds?|msecs?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)?$/i.exec(
        str
      );
      if (!match) {
        return;
      }
      var n = parseFloat(match[1]);
      var type = (match[2] || "ms").toLowerCase();
      switch (type) {
        case "years":
        case "year":
        case "yrs":
        case "yr":
        case "y":
          return n * y;
        case "weeks":
        case "week":
        case "w":
          return n * w;
        case "days":
        case "day":
        case "d":
          return n * d;
        case "hours":
        case "hour":
        case "hrs":
        case "hr":
        case "h":
          return n * h;
        case "minutes":
        case "minute":
        case "mins":
        case "min":
        case "m":
          return n * m;
        case "seconds":
        case "second":
        case "secs":
        case "sec":
        case "s":
          return n * s;
        case "milliseconds":
        case "millisecond":
        case "msecs":
        case "msec":
        case "ms":
          return n;
        default:
          return void 0;
      }
    }
    function fmtShort(ms2) {
      var msAbs = Math.abs(ms2);
      if (msAbs >= d) {
        return Math.round(ms2 / d) + "d";
      }
      if (msAbs >= h) {
        return Math.round(ms2 / h) + "h";
      }
      if (msAbs >= m) {
        return Math.round(ms2 / m) + "m";
      }
      if (msAbs >= s) {
        return Math.round(ms2 / s) + "s";
      }
      return ms2 + "ms";
    }
    function fmtLong(ms2) {
      var msAbs = Math.abs(ms2);
      if (msAbs >= d) {
        return plural(ms2, msAbs, d, "day");
      }
      if (msAbs >= h) {
        return plural(ms2, msAbs, h, "hour");
      }
      if (msAbs >= m) {
        return plural(ms2, msAbs, m, "minute");
      }
      if (msAbs >= s) {
        return plural(ms2, msAbs, s, "second");
      }
      return ms2 + " ms";
    }
    function plural(ms2, msAbs, n, name) {
      var isPlural = msAbs >= n * 1.5;
      return Math.round(ms2 / n) + " " + name + (isPlural ? "s" : "");
    }
  }
});

// ../sdk-core/src/manifest.ts
var import_ms = __toESM(require_ms(), 1);

// ../bootstrap/dist/index.js
var CAPABILITIES = [
  { urn: "tinycloud.kv/get", service: "tinycloud.kv", status: "active" },
  { urn: "tinycloud.kv/list", service: "tinycloud.kv", status: "active" },
  { urn: "tinycloud.kv/metadata", service: "tinycloud.kv", status: "active" },
  { urn: "tinycloud.kv/put", service: "tinycloud.kv", status: "active" },
  { urn: "tinycloud.kv/del", service: "tinycloud.kv", status: "active" },
  { urn: "tinycloud.kv/delete", service: "tinycloud.kv", status: "deprecated-alias", aliasOf: "tinycloud.kv/del" },
  { urn: "tinycloud.kv/sync", service: "tinycloud.kv", status: "active" },
  { urn: "tinycloud.kv/retain", service: "tinycloud.kv", status: "active" },
  { urn: "tinycloud.sql/read", service: "tinycloud.sql", status: "active" },
  { urn: "tinycloud.sql/select", service: "tinycloud.sql", status: "deprecated-alias", aliasOf: "tinycloud.sql/read" },
  { urn: "tinycloud.sql/write", service: "tinycloud.sql", status: "active" },
  { urn: "tinycloud.sql/schema", service: "tinycloud.sql", status: "active" },
  { urn: "tinycloud.sql/admin", service: "tinycloud.sql", status: "active", implies: ["tinycloud.sql/schema"] },
  { urn: "tinycloud.sql/*", service: "tinycloud.sql", status: "active", implies: ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/schema", "tinycloud.sql/admin"] },
  { urn: "tinycloud.duckdb/read", service: "tinycloud.duckdb", status: "active" },
  { urn: "tinycloud.duckdb/write", service: "tinycloud.duckdb", status: "active" },
  { urn: "tinycloud.duckdb/admin", service: "tinycloud.duckdb", status: "active" },
  { urn: "tinycloud.duckdb/import", service: "tinycloud.duckdb", status: "active" },
  { urn: "tinycloud.duckdb/export", service: "tinycloud.duckdb", status: "active" },
  { urn: "tinycloud.duckdb/select", service: "tinycloud.duckdb", status: "deprecated-alias", aliasOf: "tinycloud.duckdb/read" },
  { urn: "tinycloud.duckdb/*", service: "tinycloud.duckdb", status: "active", implies: ["tinycloud.duckdb/read", "tinycloud.duckdb/write", "tinycloud.duckdb/admin", "tinycloud.duckdb/import", "tinycloud.duckdb/export"] },
  { urn: "tinycloud.capabilities/read", service: "tinycloud.capabilities", status: "active" },
  { urn: "tinycloud.delegation/status", service: "tinycloud.delegation", status: "active" },
  { urn: "tinycloud.delegation/list", service: "tinycloud.delegation", status: "active" },
  { urn: "tinycloud.hooks/subscribe", service: "tinycloud.hooks", status: "active" },
  { urn: "tinycloud.hooks/register", service: "tinycloud.hooks", status: "active" },
  { urn: "tinycloud.hooks/list", service: "tinycloud.hooks", status: "active" },
  { urn: "tinycloud.hooks/unregister", service: "tinycloud.hooks", status: "active" },
  { urn: "tinycloud.encryption/decrypt", service: "tinycloud.encryption", status: "active" },
  { urn: "tinycloud.encryption/network.create", service: "tinycloud.encryption", status: "active" },
  { urn: "tinycloud.encryption/network.revoke", service: "tinycloud.encryption", status: "active" },
  { urn: "tinycloud.encryption/member.admit", service: "tinycloud.encryption", status: "reserved" },
  { urn: "tinycloud.encryption/key.create", service: "tinycloud.encryption", status: "active" },
  { urn: "tinycloud.encryption/key.block", service: "tinycloud.encryption", status: "active" },
  { urn: "tinycloud.encryption/key.unblock", service: "tinycloud.encryption", status: "active" },
  { urn: "tinycloud.encryption/key.delete", service: "tinycloud.encryption", status: "active" },
  { urn: "tinycloud.space/host", service: "tinycloud.space", status: "active" },
  { urn: "tinycloud.space/create", service: "tinycloud.space", status: "active" },
  { urn: "tinycloud.space/retire-owner", service: "tinycloud.space", status: "active" },
  { urn: "tinycloud.space/delete", service: "tinycloud.space", status: "active" },
  { urn: "tinycloud.space/list", service: "tinycloud.space", status: "active" },
  { urn: "tinycloud.resource/list", service: "tinycloud.resource", status: "active" },
  { urn: "tinycloud.resource/dependencies", service: "tinycloud.resource", status: "active" },
  { urn: "tinycloud.resource/delete", service: "tinycloud.resource", status: "active" },
  { urn: "tinycloud.space/info", service: "tinycloud.space", status: "active" },
  { urn: "tinycloud.vfs/get", service: "tinycloud.vfs", status: "reserved" },
  { urn: "tinycloud.vfs/list", service: "tinycloud.vfs", status: "reserved" },
  { urn: "tinycloud.vfs/metadata", service: "tinycloud.vfs", status: "reserved" },
  { urn: "tinycloud.vfs/put", service: "tinycloud.vfs", status: "reserved" },
  { urn: "tinycloud.vfs/delete", service: "tinycloud.vfs", status: "reserved" }
];
function actionKey(action) {
  if (action === "*") return "ALL";
  return action.toUpperCase().replace(/[^A-Z0-9]/g, "_");
}
function serviceOf(urn) {
  return urn.slice("tinycloud.".length, urn.indexOf("/"));
}
function actionOf(urn) {
  return urn.slice(urn.indexOf("/") + 1);
}
function deriveServiceConstants(service) {
  const out = {};
  for (const entry of CAPABILITIES) {
    if (serviceOf(entry.urn) !== service) continue;
    out[actionKey(actionOf(entry.urn))] = entry.urn;
  }
  return out;
}
var KV = deriveServiceConstants("kv");
var SQL = {
  ...deriveServiceConstants("sql"),
  EXECUTE: "tinycloud.sql/execute",
  EXPORT: "tinycloud.sql/export"
};
var DUCKDB = {
  ...deriveServiceConstants("duckdb"),
  DESCRIBE: "tinycloud.duckdb/describe",
  EXECUTE: "tinycloud.duckdb/execute"
};
var CAPABILITIES2 = deriveServiceConstants("capabilities");
var HOOKS = deriveServiceConstants("hooks");
var ENCRYPTION = deriveServiceConstants("encryption");
var SPACE = deriveServiceConstants("space");
var BIOMETRICS_SPACE = "biometrics";
var BIOMETRICS_VOICEPRINT_KEY_PATH = "biometrics/voiceprint/v1";
var VOICEPRINT_MATCH = "tinycloud.biometrics.voiceprint/match";
var VOICEPRINT_EXTRACT = "tinycloud.biometrics.voiceprint/extract";
var VOICEPRINT_ENROLL = "tinycloud.biometrics.voiceprint/enroll";
var BIOMETRICS = { VOICEPRINT_MATCH, VOICEPRINT_EXTRACT, VOICEPRINT_ENROLL };
var FIRST_PARTY_PAGES_SUBDOMAINS = [
  "tinychat-4jq",
  "share-2fz",
  "tinycloud-secrets",
  "openkey-tinycloud-demo"
];
var label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
var pages = FIRST_PARTY_PAGES_SUBDOMAINS.map(
  (name) => new RegExp(`^https://(?:${label}\\.)?${name}\\.pages\\.dev$`)
);
var DEFAULT_MANIFEST_SPACE = "applications";
var ACCOUNT_REGISTRY_SPACE = "account";
var ACCOUNT_REGISTRY_PATH = "applications/";
var SECRETS_SPACE = "secrets";
var BOOTSTRAP_DEFAULT_SPACE = "default";
var BOOTSTRAP_PUBLIC_SPACE = "public";
var AGENTS_SPACE = "agents";
var CREDENTIALS_SPACE = "credentials";
var FILES_FOR_YOU_SPACE = "files-for-you";
var MESSAGES_SPACE = "messages";
var BOOTSTRAP_ENCRYPTION_NETWORK_NAME = "default";
var BOOTSTRAP_ENCRYPTION_NETWORK_RESOURCE_TEMPLATE = `urn:tinycloud:encryption:{ownerDid}:${BOOTSTRAP_ENCRYPTION_NETWORK_NAME}`;
var DEFAULT_EXPIRY_MS = 7 * 24 * 60 * 60 * 1e3;
var VAULT_PERMISSION_SERVICE = "tinycloud.vault";
var ENCRYPTION_PERMISSION_SERVICE = "tinycloud.encryption";
var ENCRYPTION_MANIFEST_SPACE = "encryption";
var NETWORK_CREATE_ACTION = ENCRYPTION.NETWORK_CREATE;
var BOOTSTRAP_SPACE_NAMES = [
  BOOTSTRAP_DEFAULT_SPACE,
  DEFAULT_MANIFEST_SPACE,
  ACCOUNT_REGISTRY_SPACE,
  SECRETS_SPACE,
  BOOTSTRAP_PUBLIC_SPACE,
  AGENTS_SPACE,
  CREDENTIALS_SPACE,
  FILES_FOR_YOU_SPACE,
  MESSAGES_SPACE
  // BIOMETRICS_SPACE is intentionally excluded: it is provisioned only on
  // explicit enrollment, never by ordinary sign-in. Details: TC-4603
];
var TINYCLOUD_DEFAULT_SPACE_MANIFEST = {
  app_id: "xyz.tinycloud.default",
  name: "TinyCloud Default Space",
  space: BOOTSTRAP_DEFAULT_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.kv",
      space: BOOTSTRAP_DEFAULT_SPACE,
      // Empty path = whole service on this space. Do NOT use "/": the recap
      // encoder joins it as `<space>/<service>//`, which the node's byte-prefix
      // resource matching can never extend (real paths start `<service>/x…`).
      path: "",
      actions: ["get", "put", "del", "list", "metadata"]
    },
    {
      service: "tinycloud.sql",
      space: BOOTSTRAP_DEFAULT_SPACE,
      path: "",
      actions: ["read", "write"]
    }
  ]
};
var TINYCLOUD_APPLICATIONS_SPACE_MANIFEST = {
  app_id: "xyz.tinycloud.applications",
  name: "TinyCloud Applications Space",
  space: DEFAULT_MANIFEST_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.kv",
      space: DEFAULT_MANIFEST_SPACE,
      // Empty path = whole service on this space. Do NOT use "/": the recap
      // encoder joins it as `<space>/<service>//`, which the node's byte-prefix
      // resource matching can never extend (real paths start `<service>/x…`).
      path: "",
      actions: ["get", "put", "del", "list", "metadata"]
    },
    {
      service: "tinycloud.sql",
      space: DEFAULT_MANIFEST_SPACE,
      path: "",
      actions: ["read", "write"]
    }
  ]
};
var TINYCLOUD_ACCOUNT_SPACE_MANIFEST = {
  app_id: "xyz.tinycloud.account",
  name: "TinyCloud Account Registry",
  space: ACCOUNT_REGISTRY_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.kv",
      space: ACCOUNT_REGISTRY_SPACE,
      path: "applications/",
      actions: ["get", "put", "list"]
    },
    {
      service: "tinycloud.kv",
      space: ACCOUNT_REGISTRY_SPACE,
      path: "spaces/",
      actions: ["get", "put", "list"]
    },
    {
      service: "tinycloud.sql",
      space: ACCOUNT_REGISTRY_SPACE,
      path: "account",
      actions: ["read", "write", "schema"]
    }
  ]
};
var TINYCLOUD_SECRETS_BOOTSTRAP_MANIFEST = {
  app_id: "xyz.tinycloud.secrets",
  name: "TinyCloud Secrets",
  space: SECRETS_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.vault",
      space: SECRETS_SPACE,
      path: "secrets/",
      actions: ["read"],
      skipPrefix: true
    },
    {
      service: "tinycloud.kv",
      space: SECRETS_SPACE,
      path: "variables",
      actions: ["list", "metadata"],
      skipPrefix: true
    },
    {
      service: "tinycloud.kv",
      space: SECRETS_SPACE,
      path: "variables/",
      actions: ["get", "put", "del", "list", "metadata"],
      skipPrefix: true
    },
    {
      service: "tinycloud.sql",
      space: SECRETS_SPACE,
      path: "default",
      actions: ["read", "write", "schema"],
      skipPrefix: true
    },
    {
      service: "tinycloud.capabilities",
      space: SECRETS_SPACE,
      path: "",
      actions: ["read"],
      skipPrefix: true
    }
  ]
};
var TINYCLOUD_PUBLIC_SPACE_MANIFEST = {
  app_id: "xyz.tinycloud.public",
  name: "TinyCloud Public Space",
  space: BOOTSTRAP_PUBLIC_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.kv",
      space: BOOTSTRAP_PUBLIC_SPACE,
      path: "",
      actions: ["get", "list", "metadata"]
    }
  ]
};
var TINYCLOUD_AGENTS_SPACE_MANIFEST = {
  app_id: "xyz.tinycloud.agents",
  name: "TinyCloud Agents Space",
  space: AGENTS_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.kv",
      space: AGENTS_SPACE,
      path: "",
      actions: ["get", "put", "del", "list", "metadata"]
    }
  ]
};
var TINYCLOUD_CREDENTIALS_SPACE_MANIFEST = {
  app_id: "xyz.tinycloud.credentials",
  name: "TinyCloud Credentials Space",
  space: CREDENTIALS_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.kv",
      space: CREDENTIALS_SPACE,
      path: "",
      actions: ["get", "put", "del", "list", "metadata"]
    },
    {
      service: "tinycloud.sql",
      space: CREDENTIALS_SPACE,
      path: "",
      actions: ["read", "write"]
    }
  ]
};
var TINYCLOUD_FILES_FOR_YOU_SPACE_MANIFEST = {
  app_id: "xyz.tinycloud.files-for-you",
  name: "TinyCloud Files For You Space",
  space: FILES_FOR_YOU_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.kv",
      space: FILES_FOR_YOU_SPACE,
      path: "",
      actions: ["get", "put", "del", "list", "metadata"]
    }
  ]
};
var TINYCLOUD_MESSAGES_SPACE_MANIFEST = {
  app_id: "xyz.tinycloud.messages",
  name: "TinyCloud Messages Space",
  space: MESSAGES_SPACE,
  prefix: "",
  defaults: false,
  includePublicSpace: false,
  permissions: [
    {
      service: "tinycloud.kv",
      space: MESSAGES_SPACE,
      path: "",
      actions: ["get", "put", "del", "list", "metadata"]
    },
    {
      service: "tinycloud.sql",
      space: MESSAGES_SPACE,
      path: "",
      actions: ["read", "write"]
    }
  ]
};
var BOOTSTRAP_SPACE_MANIFESTS = {
  [BOOTSTRAP_DEFAULT_SPACE]: TINYCLOUD_DEFAULT_SPACE_MANIFEST,
  [DEFAULT_MANIFEST_SPACE]: TINYCLOUD_APPLICATIONS_SPACE_MANIFEST,
  [ACCOUNT_REGISTRY_SPACE]: TINYCLOUD_ACCOUNT_SPACE_MANIFEST,
  [SECRETS_SPACE]: TINYCLOUD_SECRETS_BOOTSTRAP_MANIFEST,
  [BOOTSTRAP_PUBLIC_SPACE]: TINYCLOUD_PUBLIC_SPACE_MANIFEST,
  [AGENTS_SPACE]: TINYCLOUD_AGENTS_SPACE_MANIFEST,
  [CREDENTIALS_SPACE]: TINYCLOUD_CREDENTIALS_SPACE_MANIFEST,
  [FILES_FOR_YOU_SPACE]: TINYCLOUD_FILES_FOR_YOU_SPACE_MANIFEST,
  [MESSAGES_SPACE]: TINYCLOUD_MESSAGES_SPACE_MANIFEST
};
var BOOTSTRAP_PERSISTED_APPLICATION_MANIFESTS = [
  TINYCLOUD_SECRETS_BOOTSTRAP_MANIFEST
];
var ACCOUNT_INDEX_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS applications (
    app_id TEXT PRIMARY KEY,
    name TEXT,
    description TEXT,
    updated_at TEXT,
    manifest_json TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS application_state (
    app_id TEXT PRIMARY KEY,
    manifest_hash TEXT NOT NULL,
    indexed_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS spaces (
    space_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_did TEXT NOT NULL,
    type TEXT NOT NULL,
    permissions_json TEXT NOT NULL,
    status TEXT NOT NULL,
    registered_at TEXT,
    updated_at TEXT NOT NULL,
    expires_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS delegations (
    cid TEXT PRIMARY KEY,
    direction TEXT NOT NULL,
    space_id TEXT NOT NULL,
    space_name TEXT,
    counterparty_did TEXT NOT NULL,
    delegate_did TEXT NOT NULL,
    delegator_did TEXT,
    path TEXT NOT NULL,
    actions_json TEXT NOT NULL,
    expiry TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sync_state (
    source TEXT PRIMARY KEY,
    synced_at TEXT NOT NULL,
    count INTEGER NOT NULL
  )`,
  "CREATE INDEX IF NOT EXISTS idx_delegations_direction ON delegations(direction)",
  "CREATE INDEX IF NOT EXISTS idx_delegations_space ON delegations(space_id)",
  "CREATE INDEX IF NOT EXISTS idx_delegations_counterparty ON delegations(counterparty_did)",
  "CREATE INDEX IF NOT EXISTS idx_spaces_owner ON spaces(owner_did)",
  "CREATE INDEX IF NOT EXISTS idx_spaces_type ON spaces(type)"
];
var SECRET_RECORDS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS secret_records (
    scope TEXT NOT NULL,
    name TEXT NOT NULL,
    provider_id TEXT,
    custom_note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_tested TEXT,
    test_status TEXT,
    test_message TEXT,
    PRIMARY KEY(scope, name)
  )`
];
var BOOTSTRAP_MANIFEST = {
  spaces: BOOTSTRAP_SPACE_NAMES.map((name) => ({
    name,
    manifest: BOOTSTRAP_SPACE_MANIFESTS[name],
    persistedAsApplication: name === SECRETS_SPACE
  })),
  applications: BOOTSTRAP_PERSISTED_APPLICATION_MANIFESTS,
  accountIndexSchema: ACCOUNT_INDEX_SCHEMA,
  secretRecordsSchema: SECRET_RECORDS_SCHEMA,
  encryptionNetwork: {
    name: BOOTSTRAP_ENCRYPTION_NETWORK_NAME
  }
};
function cloneManifest(manifest) {
  return {
    ...manifest,
    permissions: manifest.permissions?.map((permission) => ({
      ...permission,
      actions: [...permission.actions]
    }))
  };
}
function actionUrn(service, action) {
  return action.includes("/") ? action : `${service}/${action}`;
}
function applyPrefix(prefix, path, skipPrefix) {
  if (skipPrefix === true || prefix === "" || path === "") {
    return path;
  }
  if (path === "/") {
    return `${prefix}/`;
  }
  const trimmedPrefix = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  const trimmedPath = path.startsWith("/") ? path.slice(1) : path;
  return `${trimmedPrefix}/${trimmedPath}`;
}
function expandVaultPermission(entry) {
  return entry.actions.map((action) => {
    const normalized = action.startsWith("tinycloud.vault/") ? action.slice("tinycloud.vault/".length) : action.startsWith("tinycloud.kv/") ? action.slice("tinycloud.kv/".length) : action;
    const mapped = normalized === "read" || normalized === "get" ? KV.GET : normalized === "write" || normalized === "put" ? KV.PUT : normalized === "delete" || normalized === "del" ? KV.DEL : normalized === "list" ? KV.LIST : normalized === "metadata" ? KV.METADATA : void 0;
    if (mapped === void 0) {
      throw new Error(`unknown vault action ${JSON.stringify(action)}`);
    }
    const normalizedPath = entry.path.startsWith("/") ? entry.path.slice(1) : entry.path;
    return {
      ...entry,
      service: "tinycloud.kv",
      path: `vault/${normalizedPath}`,
      actions: [mapped],
      skipPrefix: true
    };
  });
}
function expandPermissionEntry(entry, prefix, inheritedSpace) {
  if (entry.service === VAULT_PERMISSION_SERVICE) {
    return expandVaultPermission(entry).flatMap(
      (expanded) => expandPermissionEntry(expanded, prefix, inheritedSpace)
    );
  }
  const skipPrefix = entry.skipPrefix === true || entry.service === ENCRYPTION_PERMISSION_SERVICE;
  return [
    {
      service: entry.service,
      space: entry.service === ENCRYPTION_PERMISSION_SERVICE ? ENCRYPTION_MANIFEST_SPACE : entry.space ?? inheritedSpace,
      path: applyPrefix(prefix, entry.path, skipPrefix),
      actions: entry.actions.map((action) => actionUrn(entry.service, action)),
      ...entry.description !== void 0 ? { description: entry.description } : {}
    }
  ];
}
function dedupeResources(resources) {
  const byKey = /* @__PURE__ */ new Map();
  for (const resource of resources) {
    const key = `${resource.service}\0${resource.space}\0${resource.path}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...resource, actions: [...resource.actions] });
      continue;
    }
    for (const action of resource.actions) {
      if (!existing.actions.includes(action)) {
        existing.actions.push(action);
      }
    }
  }
  return [...byKey.values()];
}
function withCapabilitiesReadForSpaces(resources) {
  const spaces = new Set(
    resources.filter((resource) => resource.service !== ENCRYPTION_PERMISSION_SERVICE).map((resource) => resource.space)
  );
  return dedupeResources([
    ...resources,
    ...[...spaces].map((space) => ({
      service: "tinycloud.capabilities",
      space,
      path: "",
      actions: [CAPABILITIES2.READ]
    }))
  ]);
}
function composeManifestRequest(inputs, options = {}) {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error("composeManifestRequest requires at least one manifest");
  }
  const includeAccountRegistryPermissions = options.includeAccountRegistryPermissions ?? true;
  const manifests = inputs.map(cloneManifest);
  const resources = manifests.flatMap((manifest) => {
    const prefix = manifest.prefix ?? manifest.app_id;
    const space = manifest.space ?? DEFAULT_MANIFEST_SPACE;
    const explicit = manifest.permissions ?? [];
    return explicit.flatMap((entry) => expandPermissionEntry(entry, prefix, space));
  });
  if (includeAccountRegistryPermissions) {
    resources.push(
      ...ACCOUNT_MANIFEST_PERMISSIONS.map((resource) => ({
        ...resource,
        actions: [...resource.actions]
      }))
    );
  }
  const manifestsByAppId = /* @__PURE__ */ new Map();
  for (const manifest of manifests) {
    const current = manifestsByAppId.get(manifest.app_id) ?? [];
    current.push(cloneManifest(manifest));
    manifestsByAppId.set(manifest.app_id, current);
  }
  return {
    manifests,
    resources: withCapabilitiesReadForSpaces(resources),
    delegationTargets: [],
    registryRecords: includeAccountRegistryPermissions ? [...manifestsByAppId.entries()].map(([app_id, appManifests]) => ({
      key: `${ACCOUNT_REGISTRY_PATH}${app_id}`,
      app_id,
      manifests: appManifests
    })) : [],
    expiryMs: DEFAULT_EXPIRY_MS,
    includePublicSpace: manifests.some(
      (manifest) => manifest.includePublicSpace ?? true
    )
  };
}
function composeBootstrapSpaceManifest(space) {
  return composeManifestRequest([BOOTSTRAP_SPACE_MANIFESTS[space]], {
    includeAccountRegistryPermissions: false
  });
}
var ACCOUNT_MANIFEST_PERMISSIONS = Object.freeze([
  {
    service: "tinycloud.kv",
    space: ACCOUNT_REGISTRY_SPACE,
    path: ACCOUNT_REGISTRY_PATH,
    actions: [KV.GET, KV.PUT, KV.LIST]
  },
  {
    service: "tinycloud.kv",
    space: ACCOUNT_REGISTRY_SPACE,
    path: "spaces/",
    actions: [KV.GET, KV.PUT, KV.LIST]
  },
  {
    service: "tinycloud.kv",
    space: ACCOUNT_REGISTRY_SPACE,
    path: "system/bootstrap/complete",
    actions: [KV.GET, KV.PUT]
  },
  {
    service: "tinycloud.delegation",
    space: ACCOUNT_REGISTRY_SPACE,
    path: "",
    actions: ["tinycloud.delegation/list"]
  },
  {
    service: "tinycloud.sql",
    space: ACCOUNT_REGISTRY_SPACE,
    path: "account",
    actions: [SQL.READ, SQL.WRITE, SQL.SCHEMA]
  },
  {
    service: "tinycloud.capabilities",
    space: ACCOUNT_REGISTRY_SPACE,
    path: "",
    actions: [CAPABILITIES2.READ]
  }
]);
var BOOTSTRAP_DEFAULT_ONLY_SESSION_REQUEST = composeBootstrapSpaceManifest(BOOTSTRAP_DEFAULT_SPACE);
var BOOTSTRAP_WIDENED_DEFAULT_SESSION_REQUEST = {
  ...BOOTSTRAP_DEFAULT_ONLY_SESSION_REQUEST,
  resources: [
    ...BOOTSTRAP_DEFAULT_ONLY_SESSION_REQUEST.resources,
    ...ACCOUNT_MANIFEST_PERMISSIONS.map((resource) => ({
      ...resource,
      actions: [...resource.actions]
    }))
  ]
};
var BOOTSTRAP_SESSION_REQUESTS = Object.freeze(
  Object.fromEntries(
    BOOTSTRAP_SPACE_NAMES.map((space) => [
      space,
      space === BOOTSTRAP_DEFAULT_SPACE ? BOOTSTRAP_WIDENED_DEFAULT_SESSION_REQUEST : composeBootstrapSpaceManifest(space)
    ])
  )
);
var ACCOUNT_SESSION_RAW_ALLOWLIST = Object.freeze([
  {
    service: "tinycloud.encryption",
    resource: BOOTSTRAP_ENCRYPTION_NETWORK_RESOURCE_TEMPLATE,
    actions: [NETWORK_CREATE_ACTION]
  }
]);
var BOOTSTRAP_ALLOWLIST = Object.freeze(
  BOOTSTRAP_SPACE_NAMES.flatMap((space) => [
    {
      kind: "session",
      service: "tinycloud.session",
      space,
      actions: ["siwe"],
      resources: BOOTSTRAP_SESSION_REQUESTS[space].resources,
      ...space === ACCOUNT_REGISTRY_SPACE ? { rawAbilities: ACCOUNT_SESSION_RAW_ALLOWLIST } : {}
    },
    {
      kind: "space/host",
      service: "tinycloud.space",
      space,
      actions: [SPACE.HOST]
    }
  ])
);

// ../sdk-core/src/manifest.ts
import { isReservedSecretSpaceKeyPath, resolveSecretPath, SECRET_NAME_RE, parseNetworkId, parseSecretCatalogKey } from "@tinycloud/sdk-services";
import { formatKeyResource, parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";

// ../sdk-core/src/biometrics-grant.ts
var BIOMETRICS_GRANT_ACTIONS = Object.freeze(["enroll", "match"]);
var BIOMETRICS_GRANT_DEFAULT_DURATION_SECONDS = 2592e3;
var BIOMETRICS_GRANT_MIN_DURATION_SECONDS = 60;
var BIOMETRICS_GRANT_MAX_DURATION_SECONDS = 31536e3;
var BIOMETRICS_GRANT_MAX_TEXT_LENGTH = 280;
var BIOMETRICS_GRANT_MAX_LEGAL_ENTITY_LENGTH = 200;
var MANIFEST_BIOMETRICS_KEYS = /* @__PURE__ */ new Set([
  "modality",
  "actions",
  "purpose",
  "retention",
  "exported",
  "audioStored",
  "durationSeconds",
  "legalEntity"
]);
var BiometricsGrantValidationError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "BiometricsGrantValidationError";
  }
};
function isPlainObject(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
var CONTROL_OR_FORMAT_RE = /[\p{Cc}\p{Cf}\u2028\u2029]/u;
function boundedText(value, field, max) {
  if (typeof value === "string" && CONTROL_OR_FORMAT_RE.test(value)) {
    throw new BiometricsGrantValidationError(`${field} must not contain control or format characters`);
  }
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length < 1 || text.length > max) {
    throw new BiometricsGrantValidationError(`${field} must be a string of 1 to ${max} characters after trimming`);
  }
  return text;
}
function validateManifestBiometrics(value) {
  const field = "manifest.biometrics";
  if (!isPlainObject(value)) throw new BiometricsGrantValidationError(`${field} must be an object`);
  for (const key of Object.keys(value)) {
    if (!MANIFEST_BIOMETRICS_KEYS.has(key)) {
      throw new BiometricsGrantValidationError(`${field} has unknown field "${key}"`);
    }
  }
  if (value.modality !== "voiceprint") {
    throw new BiometricsGrantValidationError(`${field}.modality must be "voiceprint"`);
  }
  const actions = value.actions;
  if (!Array.isArray(actions) || actions.length === 0) {
    throw new BiometricsGrantValidationError(`${field}.actions must be a non-empty array of "enroll" or "match"`);
  }
  for (const action of actions) {
    if (!BIOMETRICS_GRANT_ACTIONS.includes(action)) {
      throw new BiometricsGrantValidationError(`${field}.actions has unknown action ${JSON.stringify(action)}; expected "enroll" or "match"`);
    }
  }
  if (new Set(actions).size !== actions.length) {
    throw new BiometricsGrantValidationError(`${field}.actions must not contain duplicates`);
  }
  const purpose = boundedText(value.purpose, `${field}.purpose`, BIOMETRICS_GRANT_MAX_TEXT_LENGTH);
  const retention = boundedText(value.retention, `${field}.retention`, BIOMETRICS_GRANT_MAX_TEXT_LENGTH);
  if (value.exported !== false) throw new BiometricsGrantValidationError(`${field}.exported must be false`);
  if (value.audioStored !== false) throw new BiometricsGrantValidationError(`${field}.audioStored must be false`);
  let durationSeconds = BIOMETRICS_GRANT_DEFAULT_DURATION_SECONDS;
  if (value.durationSeconds !== void 0) {
    const d = value.durationSeconds;
    if (typeof d !== "number" || !Number.isInteger(d) || d < BIOMETRICS_GRANT_MIN_DURATION_SECONDS || d > BIOMETRICS_GRANT_MAX_DURATION_SECONDS) {
      throw new BiometricsGrantValidationError(
        `${field}.durationSeconds must be an integer from ${BIOMETRICS_GRANT_MIN_DURATION_SECONDS} to ${BIOMETRICS_GRANT_MAX_DURATION_SECONDS}`
      );
    }
    durationSeconds = d;
  }
  const legalEntity = value.legalEntity === void 0 ? void 0 : boundedText(value.legalEntity, `${field}.legalEntity`, BIOMETRICS_GRANT_MAX_LEGAL_ENTITY_LENGTH);
  return {
    modality: "voiceprint",
    actions: [...actions],
    purpose,
    retention,
    exported: false,
    audioStored: false,
    durationSeconds,
    ...legalEntity === void 0 ? {} : { legalEntity }
  };
}
var BIOMETRIC_NAME_RE = /^(?:tinycloud\.)?biometrics(?:[./]|$)/;
function isBiometricPermissionEntry(entry, defaultSpace) {
  const space = entry.space ?? (entry.service === "tinycloud.encryption" ? void 0 : defaultSpace);
  if (space !== void 0 && (space === BIOMETRICS_SPACE || space.endsWith(`:${BIOMETRICS_SPACE}`))) return true;
  if (BIOMETRIC_NAME_RE.test(entry.service)) return true;
  return entry.actions.some((action) => typeof action === "string" && BIOMETRIC_NAME_RE.test(action));
}
var ACTION_BY_URN = Object.freeze({
  [BIOMETRICS.VOICEPRINT_MATCH]: "match",
  [BIOMETRICS.VOICEPRINT_ENROLL]: "enroll"
});
function splitManifestBiometrics(manifest) {
  const base = manifest.biometrics === void 0 ? void 0 : validateManifestBiometrics(manifest.biometrics);
  if (manifest.permissions === void 0) return { permissions: void 0, ...base ? { biometrics: base } : {} };
  const inheritedSpace = base !== void 0 ? manifest.space : void 0;
  const kept = [];
  const extra = [];
  for (const [index, entry] of manifest.permissions.entries()) {
    if (!isBiometricPermissionEntry(entry, inheritedSpace)) {
      kept.push(entry);
      continue;
    }
    for (const action of entry.actions) {
      const urn = action.includes("/") ? action : `${entry.service}/${action}`;
      const mapped = ACTION_BY_URN[urn];
      if (mapped === void 0) {
        throw new BiometricsGrantValidationError(
          `manifest.permissions[${index}] has biometric action ${JSON.stringify(action)}; only ${BIOMETRICS.VOICEPRINT_MATCH} and ${BIOMETRICS.VOICEPRINT_ENROLL} are allowed`
        );
      }
      extra.push(mapped);
    }
  }
  if (kept.length === manifest.permissions.length) {
    return { permissions: manifest.permissions, ...base ? { biometrics: base } : {} };
  }
  if (base === void 0) {
    throw new BiometricsGrantValidationError(
      "manifest.permissions asks for biometrics; add a manifest.biometrics block with purpose and retention"
    );
  }
  const actions = [...base.actions];
  for (const action of extra) if (!actions.includes(action)) actions.push(action);
  return { permissions: kept, biometrics: { ...base, actions } };
}

// ../sdk-core/src/manifest.ts
var DEFAULT_KNOWLEDGE_ROOT = "knowledge/index.md";
var MAX_MANIFEST_DOCS = 16;
var MAX_MANIFEST_DOC_URL_LENGTH = 2048;
var MAX_MANIFEST_DOC_TEXT_LENGTH = 280;
var ManifestValidationError = class extends Error {
  constructor(message) {
    super(`Manifest validation failed: ${message}`);
    this.name = "ManifestValidationError";
  }
};
var DEFAULT_EXPIRY = "7d";
var DEFAULT_DEFAULTS = true;
var DEFAULT_MANIFEST_VERSION = 1;
var DEFAULT_MANIFEST_SPACE2 = "applications";
var SECRETS_SPACE2 = "secrets";
var VAULT_PERMISSION_SERVICE2 = "tinycloud.vault";
var SERVICE_SHORT_TO_LONG = Object.freeze({
  kv: "tinycloud.kv",
  space: "tinycloud.space",
  sql: "tinycloud.sql",
  duckdb: "tinycloud.duckdb",
  capabilities: "tinycloud.capabilities",
  hooks: "tinycloud.hooks",
  encryption: "tinycloud.encryption",
  delegation: "tinycloud.delegation"
});
var ENCRYPTION_PERMISSION_SERVICE2 = "tinycloud.encryption";
var ENCRYPTION_MANIFEST_SPACE2 = "encryption";
var SERVICE_LONG_TO_SHORT = Object.freeze(
  Object.fromEntries(
    Object.entries(SERVICE_SHORT_TO_LONG).map(([s, l]) => [l, s])
  )
);
var DEFAULT_STANDARD_ENTRIES = [
  {
    service: "tinycloud.kv",
    space: DEFAULT_MANIFEST_SPACE2,
    path: "/",
    actions: ["get", "put", "del", "list", "metadata"]
  },
  {
    service: "tinycloud.sql",
    space: DEFAULT_MANIFEST_SPACE2,
    path: "/",
    actions: ["read", "write"]
  }
];
var DEFAULT_ADMIN_ENTRIES = [
  {
    service: "tinycloud.kv",
    space: DEFAULT_MANIFEST_SPACE2,
    path: "/",
    actions: ["get", "put", "del", "list", "metadata"]
  },
  {
    service: "tinycloud.sql",
    space: DEFAULT_MANIFEST_SPACE2,
    path: "/",
    actions: ["read", "write", "schema"]
  }
];
var DEFAULT_ALL_ENTRIES = [
  {
    service: "tinycloud.kv",
    space: DEFAULT_MANIFEST_SPACE2,
    path: "/",
    actions: ["get", "put", "del", "list", "metadata"]
  },
  {
    service: "tinycloud.sql",
    space: DEFAULT_MANIFEST_SPACE2,
    path: "/",
    actions: ["read", "write", "schema"]
  },
  {
    service: "tinycloud.duckdb",
    space: DEFAULT_MANIFEST_SPACE2,
    path: "/",
    actions: ["read", "write"]
  }
];
function parseExpiry(duration) {
  if (typeof duration !== "string" || duration.length === 0) {
    throw new ManifestValidationError(
      `expiry must be a non-empty duration string (got ${JSON.stringify(duration)})`
    );
  }
  const parsed = (0, import_ms.default)(duration);
  if (typeof parsed !== "number" || !Number.isFinite(parsed) || parsed <= 0) {
    throw new ManifestValidationError(
      `invalid expiry duration: ${JSON.stringify(duration)}`
    );
  }
  return parsed;
}
function expandActionShortNames(service, actions) {
  return actions.map((a) => {
    if (a.includes("/")) {
      return a;
    }
    return `${service}/${a}`;
  });
}
function expandPermissionEntry2(entry) {
  if (entry.service === ENCRYPTION_PERMISSION_SERVICE2) {
    return expandEncryptionPermissionEntry(entry);
  }
  if (entry.service !== VAULT_PERMISSION_SERVICE2) {
    return [
      {
        ...entry,
        actions: expandActionShortNames(entry.service, entry.actions)
      }
    ];
  }
  return expandVaultPermissionEntry(entry);
}
function expandEncryptionPermissionEntry(entry) {
  if (typeof entry.path !== "string" || !entry.path.startsWith("urn:tinycloud:encryption:")) {
    throw new ManifestValidationError(
      `tinycloud.encryption entries require path to be a networkId URN (got ${JSON.stringify(entry.path)})`
    );
  }
  const sharePrefix = entry.path.endsWith("/share/");
  const slash = entry.path.indexOf("/");
  if (slash !== -1 && !sharePrefix) {
    return [expandSecretKeyPermissionEntry(entry, entry.path.slice(0, slash), entry.path.slice(slash + 1))];
  }
  try {
    const network = parseNetworkId(sharePrefix ? entry.path.slice(0, -"/share/".length) : entry.path);
    if (sharePrefix && network.name !== "default") throw new Error("share prefix requires default network");
  } catch {
    throw new ManifestValidationError("tinycloud.encryption entries require a valid networkId URN");
  }
  const normalizedActions = [];
  for (const action of entry.actions) {
    if (action === "decrypt" || action === "tinycloud.encryption/decrypt") {
      normalizedActions.push("tinycloud.encryption/decrypt");
      continue;
    }
    if (action === "network.create" || action === "tinycloud.encryption/network.create") {
      normalizedActions.push("tinycloud.encryption/network.create");
      continue;
    }
    if (action === "network.revoke" || action === "tinycloud.encryption/network.revoke") {
      normalizedActions.push("tinycloud.encryption/network.revoke");
      continue;
    }
    if (action.includes("/")) {
      throw new ManifestValidationError(
        `unknown encryption action ${JSON.stringify(action)}; expected decrypt, network.create, or network.revoke`
      );
    }
    throw new ManifestValidationError(
      `unknown encryption action ${JSON.stringify(action)}; expected decrypt, network.create, or network.revoke`
    );
  }
  const dedupedActions = [];
  const seen = /* @__PURE__ */ new Set();
  for (const a of normalizedActions) {
    if (!seen.has(a)) {
      dedupedActions.push(a);
      seen.add(a);
    }
  }
  if (sharePrefix && dedupedActions.some((action) => action !== "tinycloud.encryption/decrypt")) {
    throw new ManifestValidationError("share prefix only supports decrypt");
  }
  return [
    {
      service: ENCRYPTION_PERMISSION_SERVICE2,
      space: ENCRYPTION_MANIFEST_SPACE2,
      path: entry.path,
      actions: dedupedActions,
      skipPrefix: true,
      ...entry.expiry !== void 0 ? { expiry: entry.expiry } : {},
      ...entry.description !== void 0 ? { description: entry.description } : {}
    }
  ];
}
var SECRET_KEY_NAME_SEGMENT = /^[a-z][a-z0-9_]{0,63}$/;
function isSecretKeyPath(keyPath) {
  const segments = keyPath.split("/");
  const name = segments[segments.length - 1];
  if (segments.length < 2 || segments[0] !== "secrets" || !SECRET_KEY_NAME_SEGMENT.test(name)) return false;
  if (segments.some((segment) => segment.length > 64)) return false;
  return parseSecretCatalogKey([...segments.slice(1, -1), name.toUpperCase()].join("/")) !== void 0;
}
function expandSecretKeyPermissionEntry(entry, networkUrn, keyPath) {
  if (!isReservedSecretSpaceKeyPath(keyPath) && !isSecretKeyPath(keyPath) && keyPath !== BIOMETRICS_VOICEPRINT_KEY_PATH) {
    if (keyPath === "secrets" || keyPath.startsWith("secrets/")) {
      throw new ManifestValidationError(
        "secret keys must be exact: secrets/<name> or secrets/scoped/<scope>/<name>, with the name in lower case"
      );
    }
    if (keyPath === "biometrics" || keyPath.startsWith("biometrics/")) {
      throw new ManifestValidationError(
        `biometrics key must be exact: ${BIOMETRICS_VOICEPRINT_KEY_PATH}`
      );
    }
    throw new ManifestValidationError("named keys go in manifest.keys");
  }
  let resource;
  try {
    const network = parseEncryptionResource(networkUrn);
    if (network.kind !== "network" || network.network !== "default") throw new Error("not the default network");
    resource = formatKeyResource(network.networkId, keyPath);
  } catch {
    throw new ManifestValidationError("secret key entries require the owner's default network");
  }
  const actions = [];
  for (const action of entry.actions) {
    const full = action.startsWith("tinycloud.encryption/") ? action : `tinycloud.encryption/${action}`;
    if (full !== "tinycloud.encryption/decrypt" && full !== "tinycloud.encryption/key.create") {
      throw new ManifestValidationError(
        `unknown secret key action ${JSON.stringify(action)}; expected decrypt or key.create`
      );
    }
    if (!actions.includes(full)) actions.push(full);
  }
  if (actions.length === 0) {
    throw new ManifestValidationError("secret key entries need decrypt or key.create");
  }
  return {
    service: ENCRYPTION_PERMISSION_SERVICE2,
    space: ENCRYPTION_MANIFEST_SPACE2,
    path: resource,
    actions,
    skipPrefix: true,
    ...entry.expiry !== void 0 ? { expiry: entry.expiry } : {},
    ...entry.description !== void 0 ? { description: entry.description } : {}
  };
}
function applyPrefix2(prefix, path, skipPrefix) {
  if (skipPrefix) {
    return path;
  }
  if (prefix === "") {
    return path;
  }
  if (path.startsWith("/")) {
    return `${prefix}${path}`;
  }
  return `${prefix}/${path}`;
}
function validateManifest(input) {
  if (input === null || typeof input !== "object") {
    throw new ManifestValidationError("manifest must be an object");
  }
  const m = input;
  if (m.manifest_version !== void 0 && m.manifest_version !== DEFAULT_MANIFEST_VERSION) {
    throw new ManifestValidationError(
      `manifest.manifest_version must be ${DEFAULT_MANIFEST_VERSION}`
    );
  }
  if (typeof m.app_id !== "string" || m.app_id.length === 0) {
    throw new ManifestValidationError(
      "manifest.app_id is required and must be a non-empty string"
    );
  }
  if (typeof m.name !== "string" || m.name.length === 0) {
    throw new ManifestValidationError(
      "manifest.name is required and must be a non-empty string"
    );
  }
  if (m.did !== void 0 && (typeof m.did !== "string" || m.did.length === 0)) {
    throw new ManifestValidationError(
      "manifest.did must be a non-empty DID string"
    );
  }
  if (m.space !== void 0 && (typeof m.space !== "string" || m.space.length === 0)) {
    throw new ManifestValidationError(
      "manifest.space must be a non-empty string"
    );
  }
  if (m.expiry !== void 0) {
    parseExpiry(m.expiry);
  }
  if (m.knowledge !== void 0) {
    resolveManifestKnowledgeRoot(m.knowledge);
  }
  if (m.docs !== void 0) {
    resolveManifestDocs(m.docs);
  }
  if (m.permissions !== void 0) {
    if (!Array.isArray(m.permissions)) {
      throw new ManifestValidationError(
        "manifest.permissions must be an array"
      );
    }
    m.permissions.forEach(
      (p, i) => validatePermissionEntry(p, `permissions[${i}]`)
    );
  }
  if (m.secrets !== void 0) {
    validateManifestSecrets(m.secrets);
  }
  if (Object.prototype.hasOwnProperty.call(m, "keys_app_id") && (typeof m.keys_app_id !== "string" || !KEY_APP_ID.test(m.keys_app_id))) {
    throw new ManifestValidationError("manifest.keys_app_id is invalid");
  }
  validateManifestKeys(m.keys_app_id ?? m.app_id, m.keys);
  manifestBiometricsSplit(m);
  return m;
}
function manifestBiometricsSplit(manifest) {
  try {
    return splitManifestBiometrics(manifest);
  } catch (error) {
    throw new ManifestValidationError(error instanceof Error ? error.message : String(error));
  }
}
var KEY_SEGMENT = "[a-z0-9][a-z0-9._-]{0,63}";
var KEY_APP_ID = new RegExp(`^${KEY_SEGMENT}$`);
var KEY_PATH = new RegExp(`^${KEY_SEGMENT}(?:/${KEY_SEGMENT}){2,7}$`);
var KEY_ABILITIES = ["key.create", "decrypt", "key.block", "key.unblock"];
function validateManifestKeys(appId, keys) {
  if (keys === void 0) return;
  if (!Array.isArray(keys) || keys.length > 32) {
    throw new ManifestValidationError("manifest.keys must contain at most 32 entries");
  }
  if (keys.length === 0) return;
  if (!KEY_APP_ID.test(appId)) {
    throw new ManifestValidationError("manifest.keys requires a valid app_id");
  }
  const paths = /* @__PURE__ */ new Set();
  let prefixSeen = false;
  for (const [index, value] of keys.entries()) {
    const label2 = `manifest.keys[${index}]`;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new ManifestValidationError(`${label2} must be an object`);
    }
    const entry = value;
    const fields = Object.keys(entry);
    const hasPath = Object.prototype.hasOwnProperty.call(entry, "path");
    const hasPrefix = Object.prototype.hasOwnProperty.call(entry, "prefix");
    if (hasPath === hasPrefix || fields.some((field) => !["path", "prefix", "abilities"].includes(field))) {
      throw new ManifestValidationError(`${label2} must have one path or prefix and abilities`);
    }
    if (!Array.isArray(entry.abilities) || entry.abilities.length === 0 || new Set(entry.abilities).size !== entry.abilities.length || entry.abilities.some((ability) => typeof ability !== "string" || !KEY_ABILITIES.includes(ability))) {
      throw new ManifestValidationError(`${label2}.abilities is invalid`);
    }
    if (hasPath) {
      const path = entry.path;
      if (typeof path !== "string" || path.length > 255 || !KEY_PATH.test(path) || !path.startsWith(`apps/${appId}/`) || paths.has(path)) {
        throw new ManifestValidationError(`${label2}.path is invalid`);
      }
      paths.add(path);
    } else {
      if (entry.prefix !== `apps/${appId}/` || prefixSeen) {
        throw new ManifestValidationError(`${label2}.prefix is invalid`);
      }
      prefixSeen = true;
    }
  }
}
function resolveManifestKnowledgeRoot(knowledge) {
  if (knowledge === void 0) {
    return void 0;
  }
  if (knowledge === true) {
    return DEFAULT_KNOWLEDGE_ROOT;
  }
  if (typeof knowledge !== "string" || knowledge.length === 0) {
    throw new ManifestValidationError(
      "manifest.knowledge must be true or a knowledge/*.md root path"
    );
  }
  if (!/^knowledge\/.+\.md$/.test(knowledge)) {
    throw new ManifestValidationError(
      "manifest.knowledge must be true or a knowledge/*.md root path"
    );
  }
  return knowledge;
}
var MANIFEST_DOC_FORBIDDEN_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2028\u2029\u2060-\u2069\uFEFF]/;
var MANIFEST_DOC_FORBIDDEN_TEMPLATE_RE = /[{}]|%7[bd]/i;
function validateManifestDocUrl(raw, label2) {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new ManifestValidationError(`${label2} must be a non-empty https:// URL`);
  }
  if (raw.length > MAX_MANIFEST_DOC_URL_LENGTH) {
    throw new ManifestValidationError(
      `${label2} must be at most ${MAX_MANIFEST_DOC_URL_LENGTH} characters`
    );
  }
  if (MANIFEST_DOC_FORBIDDEN_CHARS_RE.test(raw)) {
    throw new ManifestValidationError(
      `${label2} must not contain control or invisible formatting characters`
    );
  }
  if (MANIFEST_DOC_FORBIDDEN_TEMPLATE_RE.test(raw)) {
    throw new ManifestValidationError(
      `${label2} must not contain template placeholders or braces`
    );
  }
  if (raw !== raw.trim() || /\s/.test(raw) || !/^https:\/\//i.test(raw)) {
    throw new ManifestValidationError(`${label2} must be a valid https:// URL without whitespace`);
  }
  const afterScheme = raw.slice("https://".length);
  const authority = afterScheme.split(/[/?#\\]/, 1)[0] ?? "";
  if (afterScheme.startsWith("/") || afterScheme.startsWith("\\") || authority.length === 0) {
    throw new ManifestValidationError(`${label2} must have a valid https:// host`);
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ManifestValidationError(`${label2} must be a valid https:// URL`);
  }
  if (parsed.protocol !== "https:") {
    throw new ManifestValidationError(`${label2} must use https://`);
  }
  if (parsed.href.length > MAX_MANIFEST_DOC_URL_LENGTH) {
    throw new ManifestValidationError(
      `${label2} must be at most ${MAX_MANIFEST_DOC_URL_LENGTH} characters`
    );
  }
  if (MANIFEST_DOC_FORBIDDEN_TEMPLATE_RE.test(parsed.href)) {
    throw new ManifestValidationError(
      `${label2} must not contain template placeholders or braces`
    );
  }
  if (parsed.username !== "" || parsed.password !== "" || authority.includes("@")) {
    throw new ManifestValidationError(`${label2} must not contain embedded credentials`);
  }
  const rawHostname = parsed.hostname.toLowerCase();
  const hostname = rawHostname.endsWith(".") ? rawHostname.slice(0, -1) : rawHostname;
  const labels = hostname.split(".");
  const lastLabel = labels[labels.length - 1] ?? "";
  if (hostname.length === 0 || !hostname.includes(".") || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.startsWith("[") || hostname.includes(":") || labels.some((part) => part.length === 0) || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || /^\d+$/.test(lastLabel)) {
    throw new ManifestValidationError(`${label2} must target a public HTTPS host`);
  }
  return parsed.href;
}
function validateManifestDocText(value, label2) {
  if (value === void 0) return void 0;
  if (typeof value !== "string") {
    throw new ManifestValidationError(`${label2} must be a non-empty string`);
  }
  if (MANIFEST_DOC_FORBIDDEN_CHARS_RE.test(value)) {
    throw new ManifestValidationError(
      `${label2} must not contain control or invisible formatting characters`
    );
  }
  if (MANIFEST_DOC_FORBIDDEN_TEMPLATE_RE.test(value)) {
    throw new ManifestValidationError(
      `${label2} must not contain template placeholders or braces`
    );
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || value.length > MAX_MANIFEST_DOC_TEXT_LENGTH) {
    throw new ManifestValidationError(
      `${label2} must be between 1 and ${MAX_MANIFEST_DOC_TEXT_LENGTH} characters`
    );
  }
  return trimmed;
}
function resolveManifestDocs(docs) {
  if (docs === void 0) {
    return [];
  }
  if (!Array.isArray(docs)) {
    throw new ManifestValidationError("manifest.docs must be an array");
  }
  if (docs.length > MAX_MANIFEST_DOCS) {
    throw new ManifestValidationError(
      `manifest.docs must contain at most ${MAX_MANIFEST_DOCS} entries`
    );
  }
  const resolved = [];
  const seen = /* @__PURE__ */ new Set();
  for (const [index, entry] of docs.entries()) {
    const label2 = `manifest.docs[${index}]`;
    let url;
    let title;
    let description;
    if (typeof entry === "string") {
      url = validateManifestDocUrl(entry, label2);
    } else if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
      const candidate = entry;
      url = validateManifestDocUrl(candidate.url, `${label2}.url`);
      title = validateManifestDocText(candidate.title, `${label2}.title`);
      description = validateManifestDocText(candidate.description, `${label2}.description`);
    } else {
      throw new ManifestValidationError(
        `${label2} must be an https:// URL string or { url, title?, description? }`
      );
    }
    if (seen.has(url)) continue;
    seen.add(url);
    resolved.push({
      url,
      ...title !== void 0 ? { title } : {},
      ...description !== void 0 ? { description } : {}
    });
  }
  return resolved;
}
function validateManifestSecrets(secrets) {
  if (secrets === null || typeof secrets !== "object" || Array.isArray(secrets)) {
    throw new ManifestValidationError("manifest.secrets must be an object");
  }
  for (const [name, spec] of Object.entries(secrets)) {
    if (!SECRET_NAME_RE.test(name)) {
      throw new ManifestValidationError(
        `manifest.secrets.${name} must match ${SECRET_NAME_RE.source}`
      );
    }
    try {
      resolveSecretPath(
        secretNameFromSpec(name, spec),
        { scope: secretScopeFromSpec(spec) }
      );
    } catch (error) {
      throw new ManifestValidationError(
        `manifest.secrets.${name}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    const actions = secretActionsFromSpec(name, spec);
    if (actions.length === 0) {
      throw new ManifestValidationError(
        `manifest.secrets.${name} actions must be non-empty`
      );
    }
    for (const action of actions) {
      if (typeof action !== "string" || action.length === 0) {
        throw new ManifestValidationError(
          `manifest.secrets.${name} actions must be non-empty strings`
        );
      }
    }
    if (spec !== null && typeof spec === "object" && !Array.isArray(spec) && spec.expiry !== void 0) {
      parseExpiry(spec.expiry);
    }
  }
}
function validatePermissionEntry(p, path) {
  if (p === null || typeof p !== "object") {
    throw new ManifestValidationError(`${path} must be an object`);
  }
  const entry = p;
  if (typeof entry.service !== "string" || entry.service.length === 0) {
    throw new ManifestValidationError(`${path}.service is required`);
  }
  if (entry.space !== void 0 && (typeof entry.space !== "string" || entry.space.length === 0)) {
    throw new ManifestValidationError(
      `${path}.space must be a non-empty string`
    );
  }
  if (typeof entry.path !== "string") {
    throw new ManifestValidationError(
      `${path}.path is required (use "" or "/" for root)`
    );
  }
  if (!Array.isArray(entry.actions) || entry.actions.length === 0) {
    throw new ManifestValidationError(
      `${path}.actions must be a non-empty array`
    );
  }
  for (const action of entry.actions) {
    if (typeof action !== "string" || action.length === 0) {
      throw new ManifestValidationError(
        `${path}.actions must contain non-empty strings`
      );
    }
    if (entry.service === VAULT_PERMISSION_SERVICE2) {
      vaultActionExpansion(action);
    }
  }
  if (entry.caveats !== void 0 && (!Array.isArray(entry.caveats) || entry.caveats.some(
    (caveat) => caveat === null || typeof caveat !== "object" || Array.isArray(caveat)
  ))) {
    throw new ManifestValidationError(`${path}.caveats must be an array of objects`);
  }
  if (entry.expiry !== void 0) {
    parseExpiry(entry.expiry);
  }
}
function normalizeDefaults(value) {
  if (value === void 0) {
    return DEFAULT_DEFAULTS;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    return true;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "admin" || normalized === "all") {
    return normalized;
  }
  return true;
}
function defaultEntriesForTier(tier) {
  if (tier === false) {
    return [];
  }
  const source = tier === "admin" ? DEFAULT_ADMIN_ENTRIES : tier === "all" ? DEFAULT_ALL_ENTRIES : DEFAULT_STANDARD_ENTRIES;
  return source.map((e) => ({
    service: e.service,
    space: e.space,
    path: e.path,
    actions: [...e.actions],
    ...e.skipPrefix !== void 0 ? { skipPrefix: e.skipPrefix } : {}
  }));
}
function resolveManifest(input, options = {}) {
  const manifest = validateManifest(input);
  const prefix = manifest.prefix !== void 0 ? manifest.prefix : manifest.app_id;
  const space = manifest.space ?? DEFAULT_MANIFEST_SPACE2;
  const expiryMs = parseExpiry(manifest.expiry ?? DEFAULT_EXPIRY);
  const includePublicSpace = manifest.includePublicSpace ?? true;
  const tier = normalizeDefaults(manifest.defaults);
  const defaultEntries = defaultEntriesForTier(tier);
  const { permissions: recapPermissions, biometrics } = manifestBiometricsSplit(manifest);
  const explicitEntries = recapPermissions ?? [];
  const secretEntries = secretEntriesForManifest(manifest.secrets, options.ownerDid);
  const allEntries = [
    ...defaultEntries,
    ...explicitEntries,
    ...secretEntries
  ];
  const entries = allEntries.flatMap((entry) => resolveEntry(entry, prefix, expiryMs, space));
  const resources = options.includeImplicitCapabilitiesRead === false ? dedupeResources2(entries) : withCapabilitiesReadForSpaces2(entries);
  const additionalDelegates = manifest.did === void 0 ? [] : [
    {
      did: manifest.did,
      name: manifest.name,
      expiryMs,
      permissions: resources.map(cloneResourceCapability)
    }
  ];
  return {
    app_id: manifest.app_id,
    ...manifest.did !== void 0 ? { did: manifest.did } : {},
    space,
    resources,
    expiryMs,
    includePublicSpace,
    additionalDelegates,
    ...biometrics === void 0 ? {} : { biometrics }
  };
}
function normalizeSecretActions(actions) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (action) => {
    if (!seen.has(action)) {
      out.push(action);
      seen.add(action);
    }
  };
  for (const action of actions) {
    if (action === "read") {
      add("get");
      continue;
    }
    if (action === "write") {
      add("put");
      continue;
    }
    if (action === "delete") {
      add("del");
      continue;
    }
    if (action === "get" || action === "put" || action === "del" || action === "list" || action === "metadata") {
      add(action);
      continue;
    }
    if (action === "tinycloud.kv/get" || action === "tinycloud.kv/put" || action === "tinycloud.kv/del" || action === "tinycloud.kv/list" || action === "tinycloud.kv/metadata") {
      add(action);
      continue;
    }
    throw new ManifestValidationError(
      `unknown secret action ${JSON.stringify(action)}; expected read, write, delete, list, or metadata`
    );
  }
  return out;
}
function secretNameFromSpec(fallbackName, spec) {
  if (spec !== null && typeof spec === "object" && !Array.isArray(spec)) {
    return spec.name ?? fallbackName;
  }
  return fallbackName;
}
function secretScopeFromSpec(spec) {
  if (spec !== null && typeof spec === "object" && !Array.isArray(spec)) {
    return spec.scope;
  }
  return void 0;
}
function secretActionsFromSpec(name, spec) {
  if (spec === true) {
    return ["read"];
  }
  if (typeof spec === "string") {
    return [spec];
  }
  if (Array.isArray(spec)) {
    return spec;
  }
  if (spec === null || typeof spec !== "object") {
    throw new ManifestValidationError(
      `manifest.secrets.${name} must be true, a string action, an actions array, or an object`
    );
  }
  if (spec.actions === void 0) {
    return ["read"];
  }
  if (typeof spec.actions === "string") {
    return [spec.actions];
  }
  if (Array.isArray(spec.actions)) {
    return spec.actions;
  }
  throw new ManifestValidationError(
    `manifest.secrets.${name}.actions must be a string or array`
  );
}
function secretEntriesForManifest(secrets, ownerDid) {
  if (secrets === void 0) {
    return [];
  }
  const entries = [];
  for (const [name, spec] of Object.entries(secrets)) {
    const actions = secretActionsFromSpec(name, spec);
    const secretPath = resolveSecretPath(
      secretNameFromSpec(name, spec),
      { scope: secretScopeFromSpec(spec) }
    );
    const extra = spec !== true && typeof spec === "object" && !Array.isArray(spec) ? spec : {};
    const vaultActions = normalizeSecretActions(actions);
    entries.push({
      service: VAULT_PERMISSION_SERVICE2,
      space: SECRETS_SPACE2,
      path: secretPath.vaultKey,
      actions: vaultActions,
      skipPrefix: true,
      ...extra.expiry !== void 0 ? { expiry: extra.expiry } : {},
      ...extra.description !== void 0 ? { description: extra.description } : {}
    });
    if (ownerDid !== void 0 && vaultActions.some((action) => action === "get" || action === "tinycloud.kv/get")) {
      entries.push({
        service: ENCRYPTION_PERMISSION_SERVICE2,
        space: ENCRYPTION_MANIFEST_SPACE2,
        path: `urn:tinycloud:encryption:${ownerDid}:default/${secretPath.keyPath}`,
        actions: ["decrypt"],
        skipPrefix: true,
        ...extra.expiry !== void 0 ? { expiry: extra.expiry } : {}
      });
    }
  }
  return entries;
}
function resolveEntry(entry, prefix, _inheritedExpiryMs, inheritedSpace) {
  const skipPrefixForEntry = entry.skipPrefix === true || entry.service === ENCRYPTION_PERMISSION_SERVICE2;
  const resolvedPath = applyPrefix2(prefix, entry.path, skipPrefixForEntry);
  const entryExpiryMs = entry.expiry !== void 0 ? parseExpiry(entry.expiry) : void 0;
  return expandPermissionEntry2({
    ...entry,
    space: entry.space ?? inheritedSpace,
    path: resolvedPath,
    skipPrefix: true
  }).map((expanded) => ({
    service: expanded.service,
    space: expanded.space ?? inheritedSpace,
    path: expanded.path,
    actions: expanded.actions,
    // Only populate `expiryMs` when the entry had its own expiry override.
    // When absent, callers use the parent (delegation or manifest) expiry
    // which is carried on ResolvedDelegate.expiryMs / ResolvedCapabilities.expiryMs.
    ...entryExpiryMs !== void 0 ? { expiryMs: entryExpiryMs } : {},
    ...entry.description !== void 0 ? { description: entry.description } : {}
  }));
}
function expandVaultPermissionEntry(entry) {
  const byBase = /* @__PURE__ */ new Map();
  for (const action of entry.actions) {
    const expansion = vaultActionExpansion(action);
    for (const base of expansion.bases) {
      const actions = byBase.get(base) ?? [];
      if (!actions.includes(expansion.action)) {
        actions.push(expansion.action);
      }
      byBase.set(base, actions);
    }
  }
  return [...byBase.entries()].map(([base, actions]) => ({
    ...entry,
    service: "tinycloud.kv",
    path: vaultKVPath(base, entry.path),
    actions,
    skipPrefix: true
  }));
}
function vaultActionExpansion(action) {
  const normalized = normalizeVaultAction(action);
  if (normalized === "read" || normalized === "get") {
    return { bases: ["vault"], action: "tinycloud.kv/get" };
  }
  if (normalized === "write" || normalized === "put") {
    return { bases: ["vault"], action: "tinycloud.kv/put" };
  }
  if (normalized === "delete" || normalized === "del") {
    return { bases: ["vault"], action: "tinycloud.kv/del" };
  }
  if (normalized === "list") {
    return { bases: ["vault"], action: "tinycloud.kv/list" };
  }
  if (normalized === "head") {
    return { bases: ["vault"], action: "tinycloud.kv/get" };
  }
  if (normalized === "metadata") {
    return { bases: ["vault"], action: "tinycloud.kv/metadata" };
  }
  throw new ManifestValidationError(
    `unknown vault action ${JSON.stringify(action)}; expected read, write, delete, get, put, del, list, head, or metadata`
  );
}
function normalizeVaultAction(action) {
  if (action.startsWith(`${VAULT_PERMISSION_SERVICE2}/`)) {
    return action.slice(`${VAULT_PERMISSION_SERVICE2}/`.length);
  }
  if (action.startsWith("tinycloud.kv/")) {
    return action.slice("tinycloud.kv/".length);
  }
  if (action.includes("/")) {
    throw new ManifestValidationError(
      `unknown vault action ${JSON.stringify(action)}; expected a tinycloud.vault or tinycloud.kv action`
    );
  }
  return action;
}
function vaultKVPath(base, path) {
  const normalized = path.startsWith("/") ? path.slice(1) : path;
  return `${base}/${normalized}`;
}
function cloneResourceCapability(entry) {
  return {
    service: entry.service,
    space: entry.space,
    path: entry.path,
    actions: [...entry.actions],
    ...entry.expiryMs !== void 0 ? { expiryMs: entry.expiryMs } : {},
    ...entry.description !== void 0 ? { description: entry.description } : {}
  };
}
function dedupeResources2(resources) {
  const byKey = /* @__PURE__ */ new Map();
  for (const resource of resources) {
    const key = `${resource.service}\0${resource.space}\0${resource.path}\0${resource.expiryMs ?? ""}`;
    const existing = byKey.get(key);
    if (existing === void 0) {
      byKey.set(key, cloneResourceCapability(resource));
      continue;
    }
    const seen = new Set(existing.actions);
    for (const action of resource.actions) {
      if (!seen.has(action)) {
        existing.actions.push(action);
        seen.add(action);
      }
    }
    if (existing.description === void 0 && resource.description !== void 0) {
      existing.description = resource.description;
    }
  }
  return [...byKey.values()];
}
function capabilitiesReadPermission(space) {
  return {
    service: "tinycloud.capabilities",
    space,
    path: "",
    actions: ["tinycloud.capabilities/read"]
  };
}
function withCapabilitiesReadForSpaces2(resources) {
  if (resources.length === 0) {
    return [];
  }
  const spaces = new Set(
    resources.filter((resource) => resource.service !== ENCRYPTION_PERMISSION_SERVICE2).map((resource) => resource.space)
  );
  return dedupeResources2([
    ...resources,
    ...[...spaces].map(capabilitiesReadPermission)
  ]);
}

// src/lib/raw-encryption.ts
import { BOT_HISTORY_KEY_PATH } from "@tinycloud/sdk-services";
function isRawEncryptionPermission(permission) {
  return (permission.service === ENCRYPTION_PERMISSION_SERVICE2 || permission.service === "encryption") && typeof permission.path === "string" && permission.path.startsWith("urn:tinycloud:encryption:");
}
function isVerifiedRawEncryptionPermission(permission) {
  return isRawEncryptionPermission(permission) && (permission.space === void 0 || permission.space === "encryption");
}
function isSecretsKeyResource(path) {
  return /^urn:tinycloud:encryption:did:[^/]+\/secrets(?:\/|$)/.test(path);
}
function isBiometricsKeyResource(path) {
  return /^urn:tinycloud:encryption:did:[^/]+\/biometrics(?:\/|$)/.test(path);
}
var EXACT_SECRET_KEY_RESOURCE = /^urn:tinycloud:encryption:did:[^/]+:default\/secrets\/[a-z0-9][a-z0-9._-]{0,63}(?:\/[a-z0-9][a-z0-9._-]{0,63}){0,6}$/;
var BOT_HISTORY_KEY_FOLDER = BOT_HISTORY_KEY_PATH.slice(0, BOT_HISTORY_KEY_PATH.lastIndexOf("/"));
var BOT_HISTORY_SCOPE = BOT_HISTORY_KEY_FOLDER.slice(BOT_HISTORY_KEY_FOLDER.lastIndexOf("/") + 1);
function isBotHistoryKeyResource(path) {
  const slash = path.indexOf("/");
  if (slash === -1) return false;
  const key = path.slice(slash + 1).toLowerCase();
  const folder = BOT_HISTORY_KEY_FOLDER.toLowerCase();
  return key === folder || key.startsWith(`${folder}/`);
}
function assertNoBotHistoryKey(permissions) {
  if (permissions.some((permission) => isRawEncryptionPermission(permission) && isBotHistoryKeyResource(permission.path))) {
    throw new CLIError(
      "INVALID_SECRET_SCOPE",
      `Secret scope ${JSON.stringify(BOT_HISTORY_SCOPE)} is reserved; omit scope for global secrets.`,
      ExitCode.USAGE_ERROR
    );
  }
}
function isExactSecretKeyPermission(permission) {
  return isRawEncryptionPermission(permission) && EXACT_SECRET_KEY_RESOURCE.test(permission.path) && !isBotHistoryKeyResource(permission.path) && permission.actions.length > 0 && permission.actions.every((action) => action === "tinycloud.encryption/decrypt" || action === "tinycloud.encryption/key.create") && !permission.caveats?.length;
}
function isDecryptOnlyExactSecretKey(permission) {
  return isExactSecretKeyPermission(permission) && permission.actions.every((action) => action === "tinycloud.encryption/decrypt");
}
function isSharePublishingPrefixDecrypt(permission) {
  return permission.service === ENCRYPTION_PERMISSION_SERVICE2 && permission.space === "default" && permission.path === "share/" && permission.actions.length === 1 && permission.actions[0] === "tinycloud.encryption/decrypt" && !permission.caveats?.length;
}
function isDeviceDefaultDecrypt(permission) {
  return permission.service === ENCRYPTION_PERMISSION_SERVICE2 && permission.space === "default" && permission.path === "" && permission.actions.length === 1 && permission.actions[0] === "tinycloud.encryption/decrypt" && !permission.caveats?.length;
}
function isSecretsSpacePermission(permission) {
  return permission.space === "secrets" || permission.space?.endsWith(":secrets") === true;
}
function deviceRefusal(entries) {
  for (const entry of entries) {
    if (isSecretsSpacePermission(entry)) return "secrets";
    if (entry.service === ENCRYPTION_PERMISSION_SERVICE2 && !isDeviceDefaultDecrypt(entry)) return entry;
  }
  return void 0;
}
var DEVICE_DECRYPT_ALLOWED = 'tinycloud.encryption/decrypt on the default network (space "default", path "")';
var DEVICE_SECRETS_REFUSAL = "--device can't read secrets yet. Use tinycloud auth login --paste instead.";
function deviceRefusalMessage(refused, next) {
  if (refused === "secrets") return DEVICE_SECRETS_REFUSAL;
  const allowed = `The only encryption permission --device can ask for is ${DEVICE_DECRYPT_ALLOWED}.`;
  const actions = refused.actions.slice(0, 5).map((action) => safeClipped(action)).join(", ") || "no actions";
  return `--device can't ask for ${actions} on space "${safeClipped(refused.space ?? "")}", path "${safeClipped(refused.path)}"${refused.caveats?.length ? " with extra limits" : ""}. ${allowed} ${next}`;
}

export {
  ManifestValidationError,
  DEFAULT_MANIFEST_SPACE2 as DEFAULT_MANIFEST_SPACE,
  ENCRYPTION_PERMISSION_SERVICE2 as ENCRYPTION_PERMISSION_SERVICE,
  ENCRYPTION_MANIFEST_SPACE2 as ENCRYPTION_MANIFEST_SPACE,
  expandActionShortNames,
  expandPermissionEntry2 as expandPermissionEntry,
  isSecretKeyPath,
  applyPrefix2 as applyPrefix,
  resolveManifest,
  isRawEncryptionPermission,
  isVerifiedRawEncryptionPermission,
  isSecretsKeyResource,
  isBiometricsKeyResource,
  assertNoBotHistoryKey,
  isExactSecretKeyPermission,
  isDecryptOnlyExactSecretKey,
  isSharePublishingPrefixDecrypt,
  isDeviceDefaultDecrypt,
  isSecretsSpacePermission,
  deviceRefusal,
  deviceRefusalMessage
};
//# sourceMappingURL=chunk-UY6AL5NC.js.map