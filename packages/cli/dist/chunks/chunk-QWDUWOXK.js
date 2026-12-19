import {
  parseRequestedExpiry
} from "./chunk-5XL5ROLJ.js";
import {
  ENCRYPTION_PERMISSION_SERVICE,
  expandPermissionEntry,
  isSecretsSpacePermission
} from "./chunk-IVBU4MJH.js";
import {
  normalizePkhIdentifier
} from "./chunk-TRFKC3LM.js";
import {
  CLIError
} from "./chunk-QV6LUIT6.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";

// src/auth/sensitive-renewal.ts
var KV_SERVICES = /* @__PURE__ */ new Set(["tinycloud.kv", "kv"]);
var SQL_SERVICES = /* @__PURE__ */ new Set(["tinycloud.sql", "sql"]);
var CAPABILITY_SERVICES = /* @__PURE__ */ new Set(["tinycloud.capabilities", "capabilities"]);
var SECRETS_SERVICES = /* @__PURE__ */ new Set(["tinycloud.secrets", "secrets"]);
var ENCRYPTION_SERVICES = /* @__PURE__ */ new Set(["tinycloud.encryption", "encryption"]);
var MUTATION_VERBS = /* @__PURE__ */ new Set(["put", "post", "write", "delete", "del", "admin", "grant", "revoke", "update", "create"]);
var KV_VERBS = /* @__PURE__ */ new Set(["get", "list", "metadata", "put", "del", "delete", "sync", "retain"]);
var SQL_DATABASE_VERBS = /* @__PURE__ */ new Set(["read", "select", "write", "schema"]);
var SECRETS_KNOWN_VERBS = /* @__PURE__ */ new Set(["read", "get", ...MUTATION_VERBS, "list", "metadata"]);
var WHOLE_VAULT_PATHS = /* @__PURE__ */ new Set(["", "vault", "vault/", "vault/secrets", "vault/secrets/", "secrets", "secrets/"]);
var verbOf = (action) => action.includes("/") ? action.slice(action.indexOf("/") + 1) : action;
var allVerbsIn = (actions, allowed) => actions.length > 0 && actions.every((action) => allowed.has(verbOf(action)));
var isMetadataOnlyAccess = (actions) => actions.length > 0 && actions.every((action) => ["list", "metadata"].includes(verbOf(action)));
var KEY_RESOURCE_PREFIX = "urn:tinycloud:encryption:";
var OWNER = "did:[a-z0-9]+:[A-Za-z0-9._:-]+";
var NETWORK = "[a-z0-9][a-z0-9-]*";
var SEGMENT = "[a-z0-9][a-z0-9._-]{0,63}";
var BARE_NETWORK_RE = new RegExp(`^(${OWNER}):(${NETWORK})$`);
var KEY_RE = new RegExp(`^(${OWNER}):(${NETWORK})/(${SEGMENT}(?:/${SEGMENT}){0,7})$`);
function parseEncryptionResource(uri) {
  if (!uri.startsWith(KEY_RESOURCE_PREFIX)) return null;
  const body = uri.slice(KEY_RESOURCE_PREFIX.length);
  if (!body.includes("/")) {
    const bare = BARE_NETWORK_RE.exec(body);
    return bare === null ? null : { kind: "network", ownerDid: bare[1], network: bare[2] };
  }
  const isPrefix = body.endsWith("/");
  const keyed = KEY_RE.exec(isPrefix ? body.slice(0, -1) : body);
  if (keyed === null || keyed[3].length > 255) return null;
  return { kind: isPrefix ? "prefix" : "key", ownerDid: keyed[1], network: keyed[2], keyPath: isPrefix ? `${keyed[3]}/` : keyed[3] };
}
function encryptionResourceOfEntry(entry) {
  const candidates = entry.path.length > 0 ? [entry.path, `${entry.space}/${entry.path}`] : [entry.space];
  return candidates.find((value) => value.slice(0, KEY_RESOURCE_PREFIX.length).toLowerCase() === KEY_RESOURCE_PREFIX) ?? null;
}
function entryVerdict(entry) {
  const resource = encryptionResourceOfEntry(entry);
  const encryption = resource !== null || ENCRYPTION_SERVICES.has(entry.service) || entry.actions.some((action) => action.toLowerCase().startsWith("tinycloud.encryption/"));
  if (!encryption) return "none";
  const parsed = resource === null ? null : parseEncryptionResource(resource);
  if (parsed === null) return "unreadable";
  if (parsed.kind === "network") return entry.actions.some((action) => ["decrypt", "*"].includes(verbOf(action).toLowerCase())) ? "confirm" : "none";
  return parsed.keyPath.startsWith("secrets/") ? "confirm" : "none";
}
var isSecretsSpace = (space) => space === "secrets" || /:secrets(?:\/|$)/.test(space) || /:secrets:/.test(space);
var isSecretsPath = (path) => path.startsWith("vault/secrets/") || path.startsWith("secrets/") || path === "vault/secrets" || path === "secrets";
function reachesSecretDataOrDecryption(entry) {
  const { service, space, path, actions } = entry;
  const mutating = actions.some((action) => MUTATION_VERBS.has(verbOf(action)) || verbOf(action) === "schema");
  const metadataOnly = isMetadataOnlyAccess(actions);
  if (isSecretsSpace(space) && (KV_SERVICES.has(service) || SQL_SERVICES.has(service))) {
    const known = allVerbsIn(actions, KV_SERVICES.has(service) ? KV_VERBS : SQL_DATABASE_VERBS);
    return !known || mutating || !metadataOnly;
  }
  if (KV_SERVICES.has(service) && allVerbsIn(actions, KV_VERBS) && isSecretsPath(path)) {
    return mutating || !metadataOnly;
  }
  if (SECRETS_SERVICES.has(service)) {
    return mutating || actions.some((action) => !SECRETS_KNOWN_VERBS.has(verbOf(action))) || !metadataOnly;
  }
  if (ENCRYPTION_SERVICES.has(service)) return actions.some((action) => ["decrypt", "unwrap"].includes(verbOf(action).toLowerCase()));
  if (isSecretsSpace(space)) {
    return !(CAPABILITY_SERVICES.has(service) && actions.length > 0 && actions.every((action) => ["tinycloud.capabilities/read", "capabilities/read"].includes(action)));
  }
  return false;
}
function encryptionUrn(entry) {
  if (!ENCRYPTION_SERVICES.has(entry.service)) return { kind: "none" };
  const inSpace = entry.space.startsWith(KEY_RESOURCE_PREFIX);
  const inPath = entry.path.startsWith(KEY_RESOURCE_PREFIX);
  if (!inSpace && !inPath) return { kind: "none" };
  const shapeOk = inSpace && !inPath || inPath && !inSpace && entry.space === "encryption";
  const parsed = shapeOk ? parseEncryptionResource(inSpace ? entry.space : entry.path) : null;
  if (parsed === null) return { kind: "invalid" };
  if (inSpace && entry.path !== "" && parsed.kind !== "network") return { kind: "invalid" };
  return { kind: "urn", parsed };
}
function isOwnShareFolder(entry, ownerDid) {
  if (ownerDid === void 0) return false;
  const view = encryptionUrn(entry);
  if (view.kind !== "urn" || view.parsed.kind !== "prefix") return false;
  const { parsed } = view;
  return normalizePkhIdentifier(parsed.ownerDid) === normalizePkhIdentifier(ownerDid) && parsed.network === "default" && parsed.keyPath.startsWith("share/");
}
var coversManySecrets = (parsed) => parsed.network === "default" && (parsed.kind === "prefix" ? parsed.keyPath.toLowerCase().startsWith("secrets/") : parsed.keyPath.toLowerCase() === "secrets");
function isBroadOnce(entry, ownerDid, serviceMismatch) {
  if (!reachesSecretDataOrDecryption(entry)) return false;
  if (serviceMismatch) return true;
  if (ENCRYPTION_SERVICES.has(entry.service)) {
    const view = encryptionUrn(entry);
    if (view.kind !== "urn") return true;
    const { parsed } = view;
    if (parsed.kind === "network") return true;
    if (parsed.kind === "key") return coversManySecrets(parsed);
    if (isOwnShareFolder(entry, ownerDid)) return false;
    const segments = parsed.keyPath.slice(0, -1).split("/");
    return segments.length < 2 || segments[0] !== "apps";
  }
  const known = SQL_SERVICES.has(entry.service) ? SQL_DATABASE_VERBS : KV_SERVICES.has(entry.service) ? KV_VERBS : SECRETS_SERVICES.has(entry.service) ? SECRETS_KNOWN_VERBS : null;
  if (known === null) return true;
  if (entry.actions.some((action) => !known.has(verbOf(action)))) return true;
  return !SQL_SERVICES.has(entry.service) && WHOLE_VAULT_PATHS.has(entry.path);
}
function hasServiceMismatch(entry) {
  const bare = (service) => service.replace(/^tinycloud\./, "");
  return entry.actions.some((action) => action.includes("/") && bare(action.slice(0, action.indexOf("/"))) !== bare(entry.service));
}
function renewalNeedsSensitiveConfirm(permissions, ownerDid) {
  for (const permission of permissions) {
    let expanded;
    try {
      expanded = expandPermissionEntry(permission);
    } catch {
      return true;
    }
    for (const { service, space, path, actions } of expanded) {
      const entry = { service, space: space ?? "", path, actions };
      const mismatch = hasServiceMismatch(entry);
      if (mismatch || isBroadOnce(entry, ownerDid, mismatch)) return true;
      if (!isOwnShareFolder(entry, ownerDid) && (reachesSecretDataOrDecryption(entry) || entryVerdict(entry) !== "none")) return true;
    }
  }
  return false;
}

// src/auth/renewal-lease.ts
var DEFAULT_RENEWAL_LEASE_SECONDS = 90 * 86400;
var MAX_RENEWAL_LEASE_SECONDS = 365 * 86400;
var SENSITIVE_MAX_RENEWAL_LEASE_SECONDS = 30 * 86400;
var SECRET_GRANT_DEFAULT_EXPIRY = "1h";
function isShareDecryptOnly(entry) {
  if (entry.service !== ENCRYPTION_PERMISSION_SERVICE && entry.service !== "encryption") return false;
  if (entry.actions.length !== 1 || entry.actions[0] !== "tinycloud.encryption/decrypt" || entry.caveats?.length) return false;
  const path = entry.path ?? "";
  return (entry.space === void 0 || entry.space === "default") && /^share\/(?:[0-9a-f]{32})?$/.test(path) || (entry.space === void 0 || entry.space === "encryption") && /^urn:tinycloud:encryption:did:[^/]+:default\/share\/(?:[0-9a-f]{32})?$/.test(path);
}
function reachesSecrets(permissions) {
  return permissions.some((entry) => isSecretsSpacePermission(entry) || (entry.service === ENCRYPTION_PERMISSION_SERVICE || entry.service === "encryption") && !isShareDecryptOnly(entry));
}
function withoutDefaultRenewal(permissions) {
  return permissions.some((entry) => entry.service === ENCRYPTION_PERMISSION_SERVICE || entry.service === "encryption" || isSecretsSpacePermission(entry));
}
function parseRenewOption(value) {
  let durationMs;
  try {
    durationMs = parseRequestedExpiry(value).durationMs;
  } catch {
    throw new CLIError("INVALID_RENEW", `Invalid --renew "${value}". Use a duration such as 30d or 12w.`, ExitCode.USAGE_ERROR);
  }
  const seconds = Math.floor(durationMs / 1e3);
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > MAX_RENEWAL_LEASE_SECONDS) {
    throw new CLIError("INVALID_RENEW", `--renew must be a duration of at most ${MAX_RENEWAL_LEASE_SECONDS / 86400} days (${MAX_RENEWAL_LEASE_SECONDS / 86400}d).`, ExitCode.USAGE_ERROR);
  }
  return seconds;
}
function parseRenewFlag(value) {
  if (value === void 0 || value === false || value === true) return value;
  if (typeof value === "string") return parseRenewOption(value);
  throw new CLIError("INVALID_RENEW", `Invalid --renew "${String(value)}". Use a duration such as 30d or 12w.`, ExitCode.USAGE_ERROR);
}
function renewalIsSensitive(permissions, ownerDid) {
  return withoutDefaultRenewal(permissions) || renewalNeedsSensitiveConfirm(permissions, ownerDid);
}
function renewalChoiceFor(choice, permissions, ownerDid) {
  if (!renewalIsSensitive(permissions, ownerDid)) {
    return choice === true ? DEFAULT_RENEWAL_LEASE_SECONDS : choice;
  }
  if (choice === true) return SENSITIVE_MAX_RENEWAL_LEASE_SECONDS;
  if (typeof choice === "number" && choice > SENSITIVE_MAX_RENEWAL_LEASE_SECONDS) {
    const days = SENSITIVE_MAX_RENEWAL_LEASE_SECONDS / 86400;
    throw new CLIError("INVALID_RENEW", `--renew beside secrets, encryption or other sensitive permissions can be at most ${days} days (${days}d).`, ExitCode.USAGE_ERROR);
  }
  return choice ?? false;
}
function renewalLeaseFor(choice, grantSeconds) {
  if (choice === false) return void 0;
  if (choice === void 0) return grantSeconds < DEFAULT_RENEWAL_LEASE_SECONDS ? DEFAULT_RENEWAL_LEASE_SECONDS : void 0;
  if (choice <= grantSeconds) {
    throw new CLIError("INVALID_RENEW", "--renew must be longer than the sign-in's --expiry: a renewal counts from the approval, so a shorter one adds no time.", ExitCode.USAGE_ERROR);
  }
  return choice;
}

export {
  SECRET_GRANT_DEFAULT_EXPIRY,
  reachesSecrets,
  withoutDefaultRenewal,
  parseRenewFlag,
  renewalIsSensitive,
  renewalChoiceFor,
  renewalLeaseFor
};
//# sourceMappingURL=chunk-QWDUWOXK.js.map