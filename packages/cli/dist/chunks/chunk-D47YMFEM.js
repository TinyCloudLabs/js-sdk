import {
  ReplicaError,
  ReplicaErrorCode
} from "./chunk-AMDXJYU4.js";
import {
  CLIError
} from "./chunk-TI2LCSFB.js";
import {
  ExitCode
} from "./chunk-3RSXBCGK.js";

// ../replica/dist/profile-gate.js
import { mkdir, open, readFile, rename, rm } from "fs/promises";
import { join } from "path";
var HOUR_MS = 60 * 60 * 1e3;
var DAY_MS = 24 * HOUR_MS;
var MAX_GRANT_TTL_MS = 7 * DAY_MS;
var CONSENT_WINDOW_MS = 7 * DAY_MS;
var DEFAULT_MIN_FREE_BYTES = 64 * 1024 * 1024;
var REPLICA_GATE_FILE = "replica-gate.json";
var ReplicaErrorCode2 = {
  /** Another process holds the sync lease. */
  BUSY: "REPLICA_BUSY",
  /** No replica with this name exists. */
  NOT_FOUND: "REPLICA_NOT_FOUND",
  /** The replica exists but its stored configuration differs from the request. */
  CONFIG_MISMATCH: "REPLICA_CONFIG_MISMATCH",
  /** The runtime has no supported durable store (e.g. Node < 22.13). */
  RUNTIME_UNSUPPORTED: "RUNTIME_UNSUPPORTED",
  /** A required open() argument is missing or malformed (e.g. `principal`). */
  INVALID_ARGUMENT: "REPLICA_INVALID_ARGUMENT",
  /** The local store failed (I/O, corruption, schema). */
  STORAGE_ERROR: "STORAGE_ERROR",
  /** The local disk is full. */
  STORAGE_FULL: "STORAGE_FULL",
  /** The key is outside the replica's prefix. */
  NOT_COVERED: "NOT_COVERED",
  /** Syncing the secrets space or the vault namespace needs an explicit opt-in. */
  SECRETS_OPT_IN_REQUIRED: "SECRETS_OPT_IN_REQUIRED",
  /** No grant is installed, or none covers the requested scope. */
  GRANT_MISSING: "GRANT_MISSING",
  /** The grant bytes are not a verifiable UCAN, or its signature is wrong. */
  GRANT_INVALID: "GRANT_INVALID",
  /** SIWE/CACAO and other non-UCAN grants cannot be used for a replica. */
  GRANT_FORMAT_UNSUPPORTED: "GRANT_FORMAT_UNSUPPORTED",
  /** The grant was issued to a different device. */
  GRANT_AUDIENCE_MISMATCH: "GRANT_AUDIENCE_MISMATCH",
  /** The grant lacks `tinycloud.kv/sync` or `tinycloud.kv/get` on the prefix. */
  GRANT_NOT_COVERING: "GRANT_NOT_COVERING",
  GRANT_NOT_YET_VALID: "GRANT_NOT_YET_VALID",
  GRANT_EXPIRED: "GRANT_EXPIRED",
  /** The configured node does not advertise whole-space KV sync support. */
  REPLICATION_ROOT_UNSUPPORTED: "REPLICATION_ROOT_UNSUPPORTED",
  GRANT_REVOKED: "GRANT_REVOKED",
  /** The node refused the invocation for a reason other than revocation. */
  GRANT_UNAUTHORIZED: "GRANT_UNAUTHORIZED",
  /** The node refused the retention grant. */
  RETENTION_GRANT_REFUSED: "RETENTION_GRANT_REFUSED",
  /** The node could not be reached. */
  NETWORK_ERROR: "NETWORK_ERROR",
  /** The node answered with an unexpected status. */
  NODE_ERROR: "NODE_ERROR",
  /** The node's answer violates the wire contract. */
  PROTOCOL_ERROR: "PROTOCOL_ERROR",
  /** The node asked for a fresh bootstrap (410). Handled inside sync. */
  RESET_REQUIRED: "RESET_REQUIRED",
  /** The feed now comes from a different node than the one pinned. */
  SOURCE_CHANGED: "SOURCE_CHANGED",
  /** The feed delivered a key outside the replica's prefix. */
  SCOPE_VIOLATION: "SCOPE_VIOLATION",
  /** Fetched bytes do not hash to the ETag the node attested for them. */
  CONTENT_MISMATCH: "CONTENT_MISMATCH",
  /** A stored blob no longer hashes to its name. */
  INTEGRITY_ERROR: "INTEGRITY_ERROR",
  /** The replica handle was closed; in-flight calls settle with this code. */
  CLOSED: "REPLICA_CLOSED",
  /** The lifecycle gate refused the operation (shared contract `REPLICA_GATED`); `detail.gate` says why. */
  GATED: "REPLICA_GATED",
  /** Quota admission refused a page (`maxBytes` or the free-space floor); nothing committed. */
  STORAGE_BUDGET: "STORAGE_BUDGET",
  /** The consent deadline passed: the grant is not served until the user consents again. */
  CONSENT_EXPIRED: "CONSENT_EXPIRED"
};
var REPLICA_ERROR = /* @__PURE__ */ Symbol.for("tinycloud.replica.error");
var ReplicaError2 = class extends Error {
  [REPLICA_ERROR] = true;
  code;
  detail;
  constructor(code, message, detail, options) {
    super(message, options);
    this.name = "ReplicaError";
    this.code = code;
    if (detail !== void 0) this.detail = detail;
  }
};
function gatedError(gate, message) {
  return Object.assign(new ReplicaError2(ReplicaErrorCode2.GATED, message, { gate }), { gate });
}
function base64UrlBytes(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new TypeError("The replica gate salt is not base64url.");
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  return Uint8Array.from(globalThis.atob(padded), (char) => char.charCodeAt(0));
}
var saltedHash = async (salt, material) => {
  const key = await globalThis.crypto.subtle.importKey("raw", base64UrlBytes(salt), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await globalThis.crypto.subtle.sign("HMAC", key, new TextEncoder().encode(material)));
  let hex = "";
  for (const byte of mac) hex += byte.toString(16).padStart(2, "0");
  return hex;
};
var GATE_FILE_VERSION = 1;
var REPLICA_DENY_FLOOR_FILE = "replica-deny-floor.json";
var DENY_FLOOR_FILE = REPLICA_DENY_FLOOR_FILE;
function gateRefusal(gate, message) {
  return gatedError(gate, message);
}
function principalHashOf(salt, principal) {
  return saltedHash(salt, principal.toLowerCase());
}
function parseState(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw gateRefusal("gate_unavailable", "The replica gate file is not valid JSON.");
  }
  if (typeof raw !== "object" || raw === null) throw gateRefusal("gate_unavailable", "The replica gate file is malformed.");
  const record = raw;
  if (record.v !== GATE_FILE_VERSION) throw gateRefusal("gate_unavailable", "The replica gate file has an unknown version.");
  if (typeof record.incarnation !== "string" || record.incarnation.length === 0) {
    throw gateRefusal("gate_unavailable", "The replica gate file has no incarnation.");
  }
  if (typeof record.salt !== "string" || Buffer.from(record.salt, "base64url").toString("base64url") !== record.salt || Buffer.from(record.salt, "base64url").length < 32) {
    throw gateRefusal("gate_unavailable", "The replica gate file has an invalid salt.");
  }
  if (record.principalHash !== null && (typeof record.principalHash !== "string" || !/^[0-9a-f]{64}$/.test(record.principalHash))) {
    throw gateRefusal("gate_unavailable", "The replica gate file has an invalid principal hash.");
  }
  if (typeof record.lifecycleEpoch !== "number" || !Number.isSafeInteger(record.lifecycleEpoch) || record.lifecycleEpoch < 0) {
    throw gateRefusal("gate_unavailable", "The replica gate file has an invalid lifecycle epoch.");
  }
  if (record.deniedAt !== null && (typeof record.deniedAt !== "number" || !Number.isSafeInteger(record.deniedAt) || record.deniedAt < 0)) {
    throw gateRefusal("gate_unavailable", "The replica gate file has an invalid deniedAt.");
  }
  if (!Array.isArray(record.intents)) throw gateRefusal("gate_unavailable", "The replica gate file has no intents list.");
  for (const intent of record.intents) {
    if (typeof intent !== "object" || intent === null || typeof intent.id !== "string" || !/^[0-9a-f]{64}$/.test(intent.principalHash) || !Number.isSafeInteger(intent.recordedAt) || intent.recordedAt < 0 || (intent.kind === "pending" ? !/^[0-9a-f]{64}$/.test(intent.identityKeyHash) || intent.id !== `pending:${intent.identityKeyHash}` : intent.kind !== "partition" || typeof intent.partitionId !== "string" || intent.partitionId.length === 0 || intent.id !== intent.partitionId)) {
      throw gateRefusal("gate_unavailable", "The replica gate file has an invalid purge intent.");
    }
  }
  const firstInstall = record.firstInstall;
  if (typeof firstInstall !== "object" || firstInstall === null || Array.isArray(firstInstall)) {
    throw gateRefusal("gate_unavailable", "The replica gate file has no valid firstInstall map.");
  }
  for (const [hash, value] of Object.entries(firstInstall)) {
    if (!/^[0-9a-f]{64}$/.test(hash) || typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
      throw gateRefusal("gate_unavailable", "The replica gate file has an invalid firstInstall entry.");
    }
  }
  const grantInstall = Object.prototype.hasOwnProperty.call(record, "grantInstall") ? record.grantInstall : {};
  if (typeof grantInstall !== "object" || grantInstall === null || Array.isArray(grantInstall)) {
    throw gateRefusal("gate_unavailable", "The replica gate has an invalid grantInstall map.");
  }
  for (const [hash, installedAt] of Object.entries(grantInstall)) {
    if (!/^[0-9a-f]{64}$/.test(hash) || !Number.isSafeInteger(installedAt) || installedAt < 0) {
      throw gateRefusal("gate_unavailable", "The replica gate has an invalid grant install time.");
    }
  }
  const pendingGenerations = record.pendingGenerations;
  if (typeof pendingGenerations !== "object" || pendingGenerations === null || Array.isArray(pendingGenerations)) {
    throw gateRefusal("gate_unavailable", "The replica gate file has an invalid pending generation map.");
  }
  for (const [hash, generation] of Object.entries(pendingGenerations)) {
    if (!/^[0-9a-f]{64}$/.test(hash) || typeof generation !== "number" || !Number.isSafeInteger(generation) || generation < 0) {
      throw gateRefusal("gate_unavailable", "The replica gate file has an invalid pending generation.");
    }
  }
  const eraseDeferred = Object.prototype.hasOwnProperty.call(record, "eraseDeferred") ? record.eraseDeferred : false;
  const deferredPrincipalHash = Object.prototype.hasOwnProperty.call(record, "deferredPrincipalHash") ? record.deferredPrincipalHash : null;
  if (typeof eraseDeferred !== "boolean" || deferredPrincipalHash !== null && (typeof deferredPrincipalHash !== "string" || !/^[0-9a-f]{64}$/.test(deferredPrincipalHash)) || eraseDeferred && (record.principalHash !== null || deferredPrincipalHash === null)) {
    throw gateRefusal("gate_unavailable", "The replica gate has an invalid deferred erase state.");
  }
  return {
    incarnation: record.incarnation,
    salt: record.salt,
    principalHash: record.principalHash,
    lifecycleEpoch: record.lifecycleEpoch,
    deniedAt: record.deniedAt,
    intents: record.intents,
    firstInstall,
    grantInstall,
    pendingGenerations,
    eraseDeferred,
    deferredPrincipalHash
  };
}
function isNotFound(error) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
async function readStoredState(profileDir) {
  let text;
  try {
    text = await readFile(join(profileDir, REPLICA_GATE_FILE), "utf8");
  } catch (error) {
    if (isNotFound(error)) return void 0;
    throw gateRefusal("gate_unavailable", "The replica gate file cannot be read.");
  }
  return parseState(text);
}
async function readDenyFloor(profileDir) {
  let record;
  try {
    record = JSON.parse(await readFile(join(profileDir, DENY_FLOOR_FILE), "utf8"));
  } catch (error) {
    if (isNotFound(error)) return void 0;
    throw gateRefusal("gate_unavailable", "The replica deny floor cannot be read.");
  }
  if (typeof record !== "object" || record === null || Array.isArray(record) || Object.keys(record).length !== 2 || !("epoch" in record) || !("deniedAt" in record) || !Number.isSafeInteger(record.epoch) || record.epoch < 1 || !Number.isSafeInteger(record.deniedAt) || record.deniedAt < 0) {
    throw gateRefusal("gate_unavailable", "The replica deny floor is malformed.");
  }
  return { epoch: record.epoch, deniedAt: record.deniedAt };
}
var LOST_GATE_RECOVERY = "Local replicas stay disabled for this profile; to start over, delete it (`tc profile delete <name>`; for the default profile, switch the default first with `tc profile switch <other>`) and sign in again.";
var INTERRUPTED_SIGN_OUT = "A previous sign-out was interrupted; re-running `tc auth logout` completes it.";
function behindFloor(state, floor) {
  return state.lifecycleEpoch < floor.epoch || state.deniedAt === null || state.deniedAt < floor.deniedAt;
}
async function readState(profileDir) {
  const state = await readStoredState(profileDir);
  const floor = await readDenyFloor(profileDir);
  if (floor === void 0) return state;
  if (state === void 0) {
    throw gateRefusal("gate_unavailable", `The replica gate is missing after a sign-out. ${LOST_GATE_RECOVERY}`);
  }
  if (behindFloor(state, floor)) {
    throw gateRefusal("gate_unavailable", `The replica gate is behind its last sign-out. ${INTERRUPTED_SIGN_OUT}`);
  }
  return state;
}
function readGateSnapshot(profileDir) {
  return readState(profileDir);
}
async function readLogoutGate(profileDir) {
  const state = await readStoredState(profileDir);
  const floor = await readDenyFloor(profileDir);
  if (state === void 0) {
    if (floor !== void 0) {
      throw gateRefusal("gate_unavailable", `The replica gate is missing after a sign-out. ${LOST_GATE_RECOVERY}`);
    }
    return void 0;
  }
  return { state, floorLagging: floor !== void 0 && behindFloor(state, floor) };
}
async function assertGateAccess(profileDir, access, salt) {
  if (access.stamp === void 0) {
    throw gateRefusal("not_established", "The replica session has no stamp.");
  }
  const state = await readState(profileDir);
  if (state === void 0 || state.salt !== salt) {
    throw gateRefusal("gate_unavailable", "The replica gate is unavailable or was replaced.");
  }
  if (state.incarnation !== access.incarnation) {
    throw gateRefusal("stamp_stale", "The replica gate was replaced.");
  }
  if (state.lifecycleEpoch !== access.stamp.lifecycleEpoch || state.incarnation !== access.stamp.incarnation) {
    throw gateRefusal("stamp_stale", "The replica session stamp has changed.");
  }
  if (state.principalHash === null || state.principalHash !== access.principalHash) {
    throw gateRefusal("principal_mismatch", "The replica belongs to a different account.");
  }
  if (state.intents.some(
    (intent) => intent.kind === "partition" && intent.partitionId === access.partitionId || intent.kind === "pending" && intent.identityKeyHash === access.identityKeyHash
  )) {
    throw gateRefusal("purge_pending", "This replica has a pending erase.");
  }
  return state;
}
async function restoreSessionStamp(profileDir, principal, persisted) {
  const state = await readState(profileDir);
  if (state !== void 0 && (state.eraseDeferred || state.intents.length > 0)) {
    throw gateRefusal("purge_pending", "A purge is pending for this profile.");
  }
  if (persisted === void 0) throw gateRefusal("not_established", "The session has no replica stamp.");
  if (typeof persisted !== "object" || persisted === null || Array.isArray(persisted) || Object.keys(persisted).length !== 2 || !Object.prototype.hasOwnProperty.call(persisted, "incarnation") || !Object.prototype.hasOwnProperty.call(persisted, "lifecycleEpoch") || typeof persisted.incarnation !== "string" || persisted.incarnation.length === 0 || !Number.isSafeInteger(persisted.lifecycleEpoch) || persisted.lifecycleEpoch < 0) {
    throw gateRefusal("stamp_stale", "The persisted replica stamp is malformed.");
  }
  if (state === void 0) throw gateRefusal("stamp_stale", "The replica gate no longer exists.");
  if (persisted.incarnation !== state.incarnation || persisted.lifecycleEpoch !== state.lifecycleEpoch) {
    throw gateRefusal("stamp_stale", "The session stamp is from an earlier sign-in.");
  }
  if (state.principalHash !== await principalHashOf(state.salt, principal)) {
    throw gateRefusal("principal_mismatch", "The profile belongs to another account.");
  }
  return { incarnation: persisted.incarnation, lifecycleEpoch: persisted.lifecycleEpoch };
}

// ../replica/dist/sqlite.js
import { AsyncLocalStorage } from "async_hooks";
import { randomBytes } from "crypto";
import { closeSync, constants as fsConstants2, fstatSync, lstatSync, openSync, readdirSync, readlinkSync } from "fs";
import { chmod, link, lstat as lstat2, mkdir as mkdir2, open as open2, readFile as readFile2, readdir as readdir2, rm as rm2, rmdir as rmdir2, stat, unlink as unlink2 } from "fs/promises";
import { dirname, join as join2, resolve as resolve2 } from "path";
import { constants as fsConstants } from "fs";
import { lstat, open as open3, readdir, rmdir, unlink } from "fs/promises";
import { join as join3, parse, resolve, sep } from "path";
var ReplicaErrorCode3 = {
  /** Another process holds the sync lease. */
  BUSY: "REPLICA_BUSY",
  /** No replica with this name exists. */
  NOT_FOUND: "REPLICA_NOT_FOUND",
  /** The replica exists but its stored configuration differs from the request. */
  CONFIG_MISMATCH: "REPLICA_CONFIG_MISMATCH",
  /** The runtime has no supported durable store (e.g. Node < 22.13). */
  RUNTIME_UNSUPPORTED: "RUNTIME_UNSUPPORTED",
  /** A required open() argument is missing or malformed (e.g. `principal`). */
  INVALID_ARGUMENT: "REPLICA_INVALID_ARGUMENT",
  /** The local store failed (I/O, corruption, schema). */
  STORAGE_ERROR: "STORAGE_ERROR",
  /** The local disk is full. */
  STORAGE_FULL: "STORAGE_FULL",
  /** The key is outside the replica's prefix. */
  NOT_COVERED: "NOT_COVERED",
  /** Syncing the secrets space or the vault namespace needs an explicit opt-in. */
  SECRETS_OPT_IN_REQUIRED: "SECRETS_OPT_IN_REQUIRED",
  /** No grant is installed, or none covers the requested scope. */
  GRANT_MISSING: "GRANT_MISSING",
  /** The grant bytes are not a verifiable UCAN, or its signature is wrong. */
  GRANT_INVALID: "GRANT_INVALID",
  /** SIWE/CACAO and other non-UCAN grants cannot be used for a replica. */
  GRANT_FORMAT_UNSUPPORTED: "GRANT_FORMAT_UNSUPPORTED",
  /** The grant was issued to a different device. */
  GRANT_AUDIENCE_MISMATCH: "GRANT_AUDIENCE_MISMATCH",
  /** The grant lacks `tinycloud.kv/sync` or `tinycloud.kv/get` on the prefix. */
  GRANT_NOT_COVERING: "GRANT_NOT_COVERING",
  GRANT_NOT_YET_VALID: "GRANT_NOT_YET_VALID",
  GRANT_EXPIRED: "GRANT_EXPIRED",
  /** The configured node does not advertise whole-space KV sync support. */
  REPLICATION_ROOT_UNSUPPORTED: "REPLICATION_ROOT_UNSUPPORTED",
  GRANT_REVOKED: "GRANT_REVOKED",
  /** The node refused the invocation for a reason other than revocation. */
  GRANT_UNAUTHORIZED: "GRANT_UNAUTHORIZED",
  /** The node refused the retention grant. */
  RETENTION_GRANT_REFUSED: "RETENTION_GRANT_REFUSED",
  /** The node could not be reached. */
  NETWORK_ERROR: "NETWORK_ERROR",
  /** The node answered with an unexpected status. */
  NODE_ERROR: "NODE_ERROR",
  /** The node's answer violates the wire contract. */
  PROTOCOL_ERROR: "PROTOCOL_ERROR",
  /** The node asked for a fresh bootstrap (410). Handled inside sync. */
  RESET_REQUIRED: "RESET_REQUIRED",
  /** The feed now comes from a different node than the one pinned. */
  SOURCE_CHANGED: "SOURCE_CHANGED",
  /** The feed delivered a key outside the replica's prefix. */
  SCOPE_VIOLATION: "SCOPE_VIOLATION",
  /** Fetched bytes do not hash to the ETag the node attested for them. */
  CONTENT_MISMATCH: "CONTENT_MISMATCH",
  /** A stored blob no longer hashes to its name. */
  INTEGRITY_ERROR: "INTEGRITY_ERROR",
  /** The replica handle was closed; in-flight calls settle with this code. */
  CLOSED: "REPLICA_CLOSED",
  /** The lifecycle gate refused the operation (shared contract `REPLICA_GATED`); `detail.gate` says why. */
  GATED: "REPLICA_GATED",
  /** Quota admission refused a page (`maxBytes` or the free-space floor); nothing committed. */
  STORAGE_BUDGET: "STORAGE_BUDGET",
  /** The consent deadline passed: the grant is not served until the user consents again. */
  CONSENT_EXPIRED: "CONSENT_EXPIRED"
};
var REPLICA_ERROR2 = /* @__PURE__ */ Symbol.for("tinycloud.replica.error");
var ReplicaError3 = class extends Error {
  [REPLICA_ERROR2] = true;
  code;
  detail;
  constructor(code, message, detail, options) {
    super(message, options);
    this.name = "ReplicaError";
    this.code = code;
    if (detail !== void 0) this.detail = detail;
  }
};
function isReplicaError(error, code) {
  return typeof error === "object" && error !== null && error[REPLICA_ERROR2] === true && (code === void 0 || error.code === code);
}
function assertFolderPrefix(prefix) {
  const validFolder = typeof prefix === "string" && prefix.length > 0 && !prefix.startsWith("/") && !prefix.includes("//") && prefix.endsWith("/");
  if (prefix !== "/" && !validFolder) {
    const folderHint = typeof prefix === "string" ? prefix.replace(/^\/+/, "").replace(/\/+$/, "") : "";
    const suggestion = folderHint.length > 0 && !folderHint.includes("//") ? ` Use ${JSON.stringify(`${folderHint}/`)}.` : ' Use "/" or a slash-terminated folder path such as "notes/".';
    throw new TypeError(`Replication prefix must be "/" or a non-empty slash-terminated folder path without empty segments.${suggestion}`);
  }
}
function assertFolderPrefix2(prefix) {
  try {
    assertFolderPrefix(prefix);
  } catch {
    const folderHint = typeof prefix === "string" ? prefix.replace(/^\/+/, "").replace(/\/+$/, "") : "";
    const suggestion = prefix === "" ? 'use "/" for the whole space' : folderHint.length > 0 && !folderHint.includes("//") ? `use ${JSON.stringify(`${folderHint}/`)}` : 'use "/" for the whole space or a folder path such as "notes/"';
    throw new ReplicaError3(
      ReplicaErrorCode3.INVALID_ARGUMENT,
      `Replication prefix ${JSON.stringify(prefix)} must be "/" or a non-empty folder path ending in / without empty segments; ${suggestion}. Run \`tc replica reset --replica <name> --purge\` and recreate it with the folder prefix.`
    );
  }
}
function minIso(a, bSeconds) {
  if (bSeconds === null) return a;
  const b = new Date(bSeconds * 1e3).toISOString();
  if (a === null) return b;
  return Date.parse(a) <= Date.parse(b) ? a : b;
}
function maxIso(a, bSeconds) {
  if (bSeconds === null) return a;
  const b = new Date(bSeconds * 1e3).toISOString();
  if (a === null) return b;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}
function effectiveAuthority(input) {
  const notBefore = maxIso(input.window?.notBefore ?? null, input.grant?.notBefore ?? null);
  const expiresAt = minIso(input.window?.expiresAt ?? null, input.grant?.expiresAt ?? null);
  const retainUntil = input.policy === "retainAfterExpiry" ? input.window?.retainUntil ?? null : null;
  let state = "valid";
  if (input.revoked !== null) state = "revoked";
  else if (notBefore !== null && input.now < Date.parse(notBefore)) state = "not-yet-valid";
  else if (expiresAt !== null && input.now >= Date.parse(expiresAt)) state = "expired";
  return { state, notBefore, expiresAt, retainUntil, retentionRevoked: (input.retentionRevoked ?? null) !== null };
}
function compareHlcStamps(a, b) {
  if (a.l !== b.l) return a.l < b.l ? -1 : 1;
  if (a.c !== b.c) return a.c < b.c ? -1 : 1;
  if (a.h === b.h) return 0;
  return a.h < b.h ? -1 : 1;
}
function shouldApplyStampedChange(previous, incoming) {
  if (previous === void 0 || previous.stamp === void 0) return true;
  if (incoming.stamp === void 0) return false;
  const cmp = compareHlcStamps(incoming.stamp, previous.stamp);
  if (cmp > 0) return true;
  if (cmp === 0) {
    return !incoming.deleted && !previous.deleted && incoming.hash !== void 0 && incoming.hash === previous.hash && incoming.content === true && previous.content === false;
  }
  return false;
}
function wrap(native) {
  const statements = /* @__PURE__ */ new Map();
  const prepared = (sql) => {
    let statement = statements.get(sql);
    if (statement === void 0) {
      statement = native.prepare(sql);
      statements.set(sql, statement);
    }
    return statement;
  };
  return {
    exec: (sql) => native.exec(sql),
    run: (sql, ...params) => void prepared(sql).run(...params),
    // bun:sqlite answers a missing row with null, node:sqlite with undefined.
    get: (sql, ...params) => prepared(sql).get(...params) ?? void 0,
    all: (sql, ...params) => prepared(sql).all(...params),
    close: () => {
      let failure;
      try {
        for (const statement of statements.values()) {
          try {
            statement.finalize?.();
          } catch (error) {
            failure ??= error;
          }
        }
      } finally {
        statements.clear();
        native.close();
      }
      if (failure !== void 0) throw failure;
    }
  };
}
function nodeSqliteSupported(version) {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major > 22 || major === 22 && minor >= 13;
}
async function loadSqlite() {
  const runtime = globalThis;
  const load = (specifier) => import(specifier);
  if (runtime.Bun !== void 0) {
    const module2 = await load(["bun", "sqlite"].join(":"));
    const Database = module2.Database;
    return (path, options) => wrap(new Database(path, { create: !options?.readonly, ...options?.readonly ? { readonly: true } : {} }));
  }
  const version = runtime.process?.versions?.node ?? "0.0.0";
  if (!nodeSqliteSupported(version)) {
    throw new ReplicaError3(
      ReplicaErrorCode3.RUNTIME_UNSUPPORTED,
      `tc replica needs Node.js 22.13 or newer (built-in SQLite); this is Node.js ${version}.`,
      { node: version }
    );
  }
  const process2 = runtime.process;
  const emitWarning = process2.emitWarning;
  process2.emitWarning = function(warning, ...rest) {
    const message = typeof warning === "string" ? warning : warning.message;
    const type = typeof rest[0] === "string" ? rest[0] : rest[0]?.type ?? warning.name;
    if (type === "ExperimentalWarning" && /SQLite/i.test(message)) return;
    return emitWarning.call(this, warning, ...rest);
  };
  let module;
  try {
    module = await load(["node", "sqlite"].join(":"));
  } finally {
    process2.emitWarning = emitWarning;
  }
  const DatabaseSync = module.DatabaseSync;
  return (path, options) => wrap(options?.readonly ? new DatabaseSync(path, { readOnly: true }) : new DatabaseSync(path));
}
var SCHEMA_VERSION = 3;
var SCHEMA = `
CREATE TABLE IF NOT EXISTS replica (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  replica_id TEXT NOT NULL,
  host TEXT NOT NULL,
  space TEXT NOT NULL,
  prefix TEXT NOT NULL,
  device_did TEXT NOT NULL,
  allow_secrets INTEGER NOT NULL CHECK (allow_secrets IN (0, 1)),
  local_read_policy TEXT NOT NULL CHECK (local_read_policy IN ('whileGrantValid', 'retainAfterExpiry')),
  retention_grant_cid TEXT,
  grant_cid TEXT,
  grant_bytes BLOB,
  grant_audience TEXT,
  grant_issuer TEXT,
  grant_nbf INTEGER,
  grant_exp INTEGER,
  pending_grant_cid TEXT,
  pending_grant_bytes BLOB,
  pending_grant_audience TEXT,
  pending_grant_issuer TEXT,
  pending_grant_nbf INTEGER,
  pending_grant_exp INTEGER,
  node_did TEXT,
  attested INTEGER NOT NULL DEFAULT 0 CHECK (attested IN (0, 1)),
  not_before TEXT,
  expires_at TEXT,
  retain_until TEXT,
  revoked_detail TEXT,
  purge_pending INTEGER NOT NULL DEFAULT 0 CHECK (purge_pending IN (0, 1)),
  retention_revoked TEXT,
  pending_grant_error TEXT,
  cursor TEXT,
  coverage TEXT NOT NULL CHECK (coverage IN ('empty', 'bootstrapping', 'complete')),
  generation INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_sync_at TEXT,
  last_complete_at TEXT,
  last_error TEXT,
  last_reset TEXT,
  lease_token INTEGER NOT NULL DEFAULT 0,
  lease_holder TEXT,
  lease_expires_at INTEGER,
  cursors_by_host TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS entry (
  key TEXT PRIMARY KEY,
  deleted INTEGER NOT NULL CHECK (deleted IN (0, 1)),
  etag TEXT,
  hash TEXT,
  metadata TEXT NOT NULL,
  content INTEGER NOT NULL CHECK (content IN (0, 1)),
  size INTEGER,
  stamp_l INTEGER,
  stamp_c INTEGER,
  stamp_h TEXT,
  CHECK (
    (deleted = 1 AND etag IS NULL AND hash IS NULL AND content = 0 AND size IS NULL) OR
    (deleted = 0 AND etag IS NOT NULL AND hash IS NOT NULL)
  )
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS entry_hash ON entry (hash) WHERE hash IS NOT NULL;
CREATE TABLE IF NOT EXISTS grant_install (
  cid TEXT PRIMARY KEY,
  installed_at INTEGER NOT NULL,
  effective_expires_at INTEGER NOT NULL,
  consent_deadline INTEGER NOT NULL,
  consent_anchor_at INTEGER NOT NULL,
  consent_anchor_source TEXT NOT NULL
) STRICT, WITHOUT ROWID;
`;
var POLICY_COLUMNS = [
  "grant_installed_at REAL",
  "grant_effective_expires_at REAL",
  "grant_consent_deadline REAL",
  "grant_consent_anchor_at REAL",
  "grant_consent_anchor_source TEXT",
  "pending_grant_installed_at REAL",
  "pending_grant_effective_expires_at REAL",
  "pending_grant_consent_deadline REAL",
  "pending_grant_consent_anchor_at REAL",
  "pending_grant_consent_anchor_source TEXT"
];
var normalizeSchema = (sql) => sql.replace(" IF NOT EXISTS", "").replace(/\s+/g, " ").trim();
var SOURCE_SCHEMA = SCHEMA.trim().split(";").map((sql) => sql.trim()).filter(Boolean).map((sql) => {
  const match = /^CREATE (TABLE|INDEX) IF NOT EXISTS ([a-z_]+)/.exec(sql);
  if (match === null) throw new Error("Invalid source replica schema.");
  return { type: match[1].toLowerCase(), name: match[2], sql: normalizeSchema(sql) };
});
var V2_SCHEMA = SOURCE_SCHEMA.map((entry) => {
  if (entry.name === "replica") {
    return { ...entry, sql: entry.sql.replace(", cursors_by_host TEXT ) STRICT", " ) STRICT") };
  }
  if (entry.name === "entry") {
    return {
      ...entry,
      sql: entry.sql.replace(", stamp_l INTEGER, stamp_c INTEGER, stamp_h TEXT, CHECK", ", CHECK")
    };
  }
  return entry;
});
var V1_SCHEMA = V2_SCHEMA.filter((entry) => entry.name !== "grant_install");
var POLICY_REPLICA = V1_SCHEMA.find((entry) => entry.name === "replica").sql.replace(/\) STRICT$/, `, ${POLICY_COLUMNS.join(", ")}) STRICT`);
var POLICY_SCHEMA = V1_SCHEMA.map((entry) => entry.name === "replica" ? { ...entry, sql: POLICY_REPLICA } : entry);
var UPGRADED_REPLICA = V2_SCHEMA.find((entry) => entry.name === "replica").sql.replace(/\) STRICT$/, ", cursors_by_host TEXT) STRICT");
var UPGRADED_ENTRY = SOURCE_SCHEMA.find((entry) => entry.name === "entry").sql;
var GRANT_INSTALL_SCHEMA = SOURCE_SCHEMA.find((entry) => entry.name === "grant_install");
var UPGRADED_V3_SCHEMA = [
  ...V1_SCHEMA.map(
    (entry) => entry.name === "replica" ? { ...entry, sql: UPGRADED_REPLICA } : entry.name === "entry" ? { ...entry, sql: UPGRADED_ENTRY } : entry
  ),
  GRANT_INSTALL_SCHEMA
];
var POLICY_V3_SCHEMA = [
  ...POLICY_SCHEMA.map(
    (entry) => entry.name === "replica" ? { ...entry, sql: POLICY_REPLICA.replace(/\) STRICT$/, ", cursors_by_host TEXT) STRICT") } : entry.name === "entry" ? { ...entry, sql: UPGRADED_ENTRY } : entry
  ),
  GRANT_INSTALL_SCHEMA
];
async function sourceMirrorSchema(path) {
  let db;
  try {
    db = (await loadSqlite())(path, { readonly: true });
    db.exec("BEGIN");
    const version = db.get("PRAGMA user_version")?.user_version;
    if (version !== 1 && version !== 2 && version !== SCHEMA_VERSION) return false;
    const rows = db.all(
      "SELECT type, name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name"
    );
    const matches = (schema) => rows.length === schema.length && rows.every((row) => {
      const source = schema.find((entry) => entry.name === row.name);
      return source?.type === row.type && source.sql === normalizeSchema(row.sql);
    });
    if (version === 1) return matches(V1_SCHEMA);
    if (version === 2) return matches(V2_SCHEMA) || matches(POLICY_SCHEMA);
    return matches(SOURCE_SCHEMA) || matches(UPGRADED_V3_SCHEMA) || matches(POLICY_V3_SCHEMA);
  } catch {
    return false;
  } finally {
    try {
      db?.close();
    } catch {
    }
  }
}
var SQLITE_FILE = /^(?:replica\.db|replica\.db-(?:wal|shm|journal))$/;
var SHARD = /^[0-9a-f]{2}$/;
var HASH = /^[0-9a-f]{64}$/;
var TEMP = /^[0-9a-f]{64}\.[0-9a-f]{12}$/;
function sourceKind(parent, name, allowAdapterFence) {
  if (parent === "") {
    if (SQLITE_FILE.test(name) || allowAdapterFence && (name === "fence.json" || /^fence[.]json[.][0-9a-f]{12}[.]tmp$/.test(name))) return "file";
    return name === "blobs" ? "directory" : "unknown";
  }
  if (parent === "blobs") return name === ".tmp" || SHARD.test(name) ? "directory" : "unknown";
  if (parent === "blobs/.tmp") return TEMP.test(name) ? "file" : "unknown";
  if (parent.startsWith("blobs/") && SHARD.test(parent.slice(6))) {
    return HASH.test(name) && name.startsWith(parent.slice(6)) ? "file" : "unknown";
  }
  return "unknown";
}
function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}
function identityOf(path, kind, details) {
  return { path, kind, dev: details.dev.toString(), ino: details.ino.toString() };
}
function fileKind(details) {
  if (details.isFile()) return "file";
  if (details.isDirectory()) return "directory";
  if (details.isSymbolicLink()) return "symlink";
  throw new Error("Unsupported replica entry type.");
}
async function pathComponents(path) {
  const absolute = resolve(path);
  const parts = absolute.slice(parse(absolute).root.length).split(sep).filter(Boolean);
  let current = parse(absolute).root;
  const components = [];
  for (const part of ["", ...parts]) {
    if (part) current = join3(current, part);
    const details = await lstat(current, { bigint: true });
    if (details.isSymbolicLink()) throw new Error(`Symlink in replica path: ${current}`);
    if (!details.isDirectory()) throw new Error(`Replica path component is not a directory: ${current}`);
    components.push({ path: current, identity: details });
  }
  return components;
}
async function pinnedDirectory(path, parent, relative = "") {
  const components = process.platform === "linux" ? void 0 : parent?.components ?? await pathComponents(path);
  const before = await lstat(path, { bigint: true });
  if (before.isSymbolicLink()) throw new Error(`Symlink in replica path: ${path}`);
  if (!before.isDirectory()) throw new Error("Replica directory is not a real directory.");
  const handle = await open3(path, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY | fsConstants.O_NOFOLLOW);
  try {
    if (!sameFile(before, await handle.stat({ bigint: true }))) {
      throw new Error("Replica directory changed during inspection.");
    }
    return {
      handle,
      identity: before,
      parent,
      components,
      children: [],
      relative,
      name: path,
      path: process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : path
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}
async function checkDirectory(directory) {
  const details = await lstat(directory.name, { bigint: true });
  if (!details.isDirectory() || !sameFile(directory.identity, details)) {
    throw new Error(`Replica directory changed: ${directory.relative || directory.name}`);
  }
  if (directory.parent) await checkDirectory(directory.parent);
  else if (directory.components) {
    for (const component of directory.components) {
      const current = await lstat(component.path, { bigint: true });
      if (current.isSymbolicLink() || !current.isDirectory() || !sameFile(component.identity, current)) {
        throw new Error(`Replica path component changed: ${component.path}`);
      }
    }
  }
}
async function inspect(dir, allowAdapterFence) {
  const root = await pinnedDirectory(dir);
  const directories = [root];
  const unknownPaths = [];
  const knownEntries = [];
  const unknownEntries = [];
  let hasDatabase = false;
  try {
    async function walk(parent) {
      await checkDirectory(parent);
      for (const name of (await readdir(parent.path)).sort()) {
        await checkDirectory(parent);
        const relative = parent.relative ? `${parent.relative}/${name}` : name;
        const path = join3(parent.path, name);
        const details = await lstat(path, { bigint: true });
        if (process.platform !== "linux" && details.isSymbolicLink()) {
          throw new Error(`Symlink in replica path: ${relative}`);
        }
        const kind = fileKind(details);
        const child = { path, relative, kind, identity: details, parent };
        parent.children.push(child);
        if (parent.relative === "" && name === "replica.db" && kind === "file") hasDatabase = true;
        if (sourceKind(parent.relative, name, allowAdapterFence) !== kind) {
          unknownPaths.push(relative);
          unknownEntries.push(identityOf(relative, kind, details));
        } else {
          knownEntries.push(identityOf(relative, kind, details));
        }
        if (kind === "directory") {
          const directory = await pinnedDirectory(path, parent, relative);
          if (!sameFile(details, directory.identity)) {
            await directory.handle.close();
            throw new Error(`Replica directory changed during inspection: ${relative}`);
          }
          child.directory = directory;
          directories.push(directory);
          await walk(directory);
        }
      }
    }
    await walk(root);
    if (!hasDatabase) {
      unknownPaths.push("replica.db");
    } else if (!await sourceMirrorSchema(join3(root.path, "replica.db"))) {
      const index = knownEntries.findIndex((entry) => entry.path === "replica.db");
      if (index >= 0) unknownEntries.push(knownEntries.splice(index, 1)[0]);
      unknownPaths.push("replica.db");
    }
    await checkDirectory(root);
    const names = new Set(await readdir(root.path));
    for (let index = root.children.length - 1; index >= 0; index--) {
      const child = root.children[index];
      if (!names.has(child.relative)) {
        if (child.directory) throw new Error(`Replica directory vanished: ${child.relative}`);
        root.children.splice(index, 1);
        for (const list of [knownEntries, unknownEntries]) {
          const entryIndex = list.findIndex((entry) => entry.path === child.relative);
          if (entryIndex >= 0) list.splice(entryIndex, 1);
        }
        const pathIndex = unknownPaths.indexOf(child.relative);
        if (pathIndex >= 0) unknownPaths.splice(pathIndex, 1);
        continue;
      }
      const current = await lstat(child.path, { bigint: true });
      if (!sameFile(child.identity, current) || fileKind(current) !== child.kind) {
        throw new Error(`Replica child changed during schema inspection: ${child.relative}`);
      }
    }
    for (const name of names) {
      if (root.children.some((child) => child.relative === name)) continue;
      const path = join3(root.path, name);
      const details = await lstat(path, { bigint: true });
      if (!/^replica\.db-(?:wal|shm|journal)$/.test(name) || !details.isFile()) {
        throw new Error(`Unexpected replica child during schema inspection: ${name}`);
      }
      root.children.push({ path, relative: name, kind: "file", identity: details, parent: root });
      knownEntries.push(identityOf(name, "file", details));
    }
    return { root, directories, knownEntries, unknownPaths, unknownEntries };
  } catch (error) {
    await closeDirectories(directories);
    throw error;
  }
}
async function closeDirectories(directories) {
  for (const directory of directories.reverse()) await directory.handle.close();
}
async function inspectSqliteReplicaLayout(dir, options = {}) {
  const inventory = await inspect(dir, options.allowAdapterFence === true);
  try {
    return {
      knownEntries: inventory.knownEntries,
      unknownPaths: inventory.unknownPaths,
      unknownEntries: inventory.unknownEntries,
      rootIdentity: { dev: inventory.root.identity.dev.toString(), ino: inventory.root.identity.ino.toString() }
    };
  } finally {
    await closeDirectories(inventory.directories);
  }
}
function approvedEntries(entries) {
  const approved = /* @__PURE__ */ new Map();
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null || Object.keys(entry).sort().join(",") !== "dev,ino,kind,path" || typeof entry.path !== "string" || !entry.path || entry.path.split("/").some((part) => !part || part === "." || part === ".." || part.includes("\\")) || !["file", "directory", "symlink"].includes(entry.kind) || typeof entry.dev !== "string" || !/^(0|[1-9][0-9]*)$/.test(entry.dev) || typeof entry.ino !== "string" || !/^(0|[1-9][0-9]*)$/.test(entry.ino) || approved.has(entry.path)) {
      throw new Error("Invalid or duplicate replica approval.");
    }
    approved.set(entry.path, entry);
  }
  return approved;
}
var LAYOUT_FAULTS = /* @__PURE__ */ Symbol("tinycloud.replica.layout-faults");
async function removeSqliteReplicaLayout(dir, options = {}) {
  const inventory = await inspect(dir, options.allowAdapterFence === true);
  try {
    if (options.expectedRoot && (options.expectedRoot.dev !== inventory.root.identity.dev.toString() || options.expectedRoot.ino !== inventory.root.identity.ino.toString())) {
      throw new Error("Replica root identity changed since approval.");
    }
    const approved = approvedEntries(options.approvedUnknown ?? []);
    for (const entry of inventory.unknownEntries) {
      const match = approved.get(entry.path);
      if (!match || match.kind !== entry.kind || match.dev !== entry.dev || match.ino !== entry.ino) {
        throw new Error(`Unknown replica child or approval identity mismatch: ${entry.path}`);
      }
    }
    if (options.expectedKnown) {
      const expected = approvedEntries(options.expectedKnown);
      for (const entry of inventory.knownEntries) {
        const match = expected.get(entry.path);
        if (!match || match.kind !== entry.kind || match.dev !== entry.dev || match.ino !== entry.ino) {
          throw new Error(`Known replica child changed since preflight: ${entry.path}`);
        }
      }
    }
    if (options.allowMissingDatabase && inventory.knownEntries.some((entry) => entry.path === "replica.db")) {
      throw new Error("Replica database appeared after approval of its absence.");
    }
    if (inventory.unknownPaths.length !== inventory.unknownEntries.length && inventory.root.children.length > 0 && !options.allowMissingDatabase) {
      throw new Error("Replica database is missing; cannot approve removal.");
    }
    async function removeDirectory(directory) {
      for (const child of directory.children.sort((a, b) => a.relative === "replica.db" ? 1 : b.relative === "replica.db" ? -1 : 0)) {
        if (child.directory) {
          await removeDirectory(child.directory);
        }
        await options[LAYOUT_FAULTS]?.beforeUnlink?.(child.relative);
        await checkDirectory(directory);
        const details = await lstat(child.path, { bigint: true });
        if (process.platform !== "linux" && details.isSymbolicLink()) {
          throw new Error(`Symlink in replica path: ${child.relative}`);
        }
        if (fileKind(details) !== child.kind || !sameFile(child.identity, details)) {
          throw new Error(`Replica child identity changed: ${child.relative}`);
        }
        if (child.directory) await rmdir(child.path);
        else await unlink(child.path);
      }
    }
    await removeDirectory(inventory.root);
    await checkDirectory(inventory.root);
    await rmdir(inventory.root.name);
  } finally {
    await closeDirectories(inventory.directories);
  }
}
var sqliteOpenQueue = Promise.resolve();
async function acquireSqliteOpen() {
  const previous = sqliteOpenQueue;
  let release;
  sqliteOpenQueue = new Promise((resolve32) => {
    release = resolve32;
  });
  await previous;
  return release;
}
async function captureNamedPath(path) {
  const names = [];
  for (let current = resolve2(path); ; current = dirname(current)) {
    names.push(current);
    if (dirname(current) === current) break;
  }
  const identities = [];
  for (const name of names.reverse()) {
    const stats = await lstat2(name, { bigint: true });
    identities.push({ path: name, dev: stats.dev, ino: stats.ino });
  }
  return identities;
}
async function openVerifiedDatabase(path, opener, options = {}) {
  const leaf = await open2(path, fsConstants2.O_RDONLY | fsConstants2.O_NOFOLLOW);
  let db;
  try {
    const identity = await leaf.stat();
    const named = await lstat2(path);
    if (!identity.isFile() || !named.isFile() || named.dev !== identity.dev || named.ino !== identity.ino || options.expected !== void 0 && (options.expected.dev !== identity.dev || options.expected.ino !== identity.ino)) {
      throw new Error("The replica database changed before SQLite opened it.");
    }
    const previousFds = process.platform === "linux" && options.discoverDescriptors !== false ? new Map(readdirSync("/proc/self/fd").map((fd) => {
      try {
        return [fd, readlinkSync(`/proc/self/fd/${fd}`)];
      } catch {
        return [fd, ""];
      }
    })) : null;
    db = options.readonly ? opener(path, { readonly: true }) : opener(path);
    const afterOpen = lstatSync(path);
    if (!afterOpen.isFile() || afterOpen.dev !== identity.dev || afterOpen.ino !== identity.ino) {
      throw new Error("The replica database changed while SQLite opened it.");
    }
    if (previousFds) db.get("SELECT count(*) FROM sqlite_master");
    if (previousFds) {
      const databases = readdirSync("/proc/self/fd").filter((fd) => {
        try {
          const target = readlinkSync(`/proc/self/fd/${fd}`);
          return target.endsWith("/replica.db") && previousFds.get(fd) !== target;
        } catch {
          return false;
        }
      });
      const sharedPager = options.readonly && databases.length === 0 && [...previousFds].some(([fd, target]) => {
        if (Number(fd) === leaf.fd || !target.endsWith("/replica.db")) return false;
        try {
          const actual = fstatSync(Number(fd));
          return actual.dev === identity.dev && actual.ino === identity.ino;
        } catch {
          return false;
        }
      });
      if (!databases.length && !sharedPager || databases.some((fd) => {
        try {
          const actual = fstatSync(Number(fd));
          return actual.dev !== identity.dev || actual.ino !== identity.ino;
        } catch {
          return true;
        }
      })) {
        throw new Error("SQLite opened a different replica database.");
      }
    }
    const after = lstatSync(path);
    if (!after.isFile() || after.dev !== identity.dev || after.ino !== identity.ino) {
      throw new Error("The replica database changed while SQLite opened it.");
    }
    const checked = db;
    db = void 0;
    return { db: checked, identity };
  } finally {
    try {
      db?.close();
    } finally {
      await leaf.close();
    }
  }
}
var DURABILITY = "sqlite-wal-synchronous-full+fsynced-blobs";
function parseCursorsByHost(raw) {
  if (raw === null || raw === void 0) return void 0;
  const parsed = JSON.parse(raw);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return void 0;
  const out = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}
function stampOf(row) {
  if (typeof row.stamp_l === "number" && typeof row.stamp_c === "number" && typeof row.stamp_h === "string") {
    return { l: row.stamp_l, c: row.stamp_c, h: row.stamp_h };
  }
  return void 0;
}
function grantOf(cid, bytes, audience, issuer, nbf, exp) {
  if (cid === null || bytes === null || audience === null || issuer === null) return null;
  return { cid, bytes: new Uint8Array(bytes), audience, issuer, notBefore: nbf, expiresAt: exp };
}
function entryOf(row) {
  const stamp = stampOf(row);
  if (row.deleted === 1) return { key: row.key, deleted: true, ...stamp === void 0 ? {} : { stamp } };
  return {
    key: row.key,
    deleted: false,
    etag: row.etag,
    hash: row.hash,
    metadata: JSON.parse(row.metadata),
    content: row.content === 1,
    ...stamp === void 0 ? {} : { stamp }
  };
}
function storageError(error, action) {
  if (isReplicaError(error)) return error;
  const code = errnoOf(error);
  const message = error instanceof Error ? error.message : String(error);
  if (code === "ENOSPC" || code === "EDQUOT" || /SQLITE_FULL|database or disk is full/i.test(`${String(code)} ${message}`)) {
    return new ReplicaError3(ReplicaErrorCode3.STORAGE_FULL, `${action}: the local disk is full.`, void 0, { cause: error });
  }
  return new ReplicaError3(ReplicaErrorCode3.STORAGE_ERROR, `${action}: ${message}`, void 0, { cause: error });
}
var isHash = (name) => /^[0-9a-f]{64}$/.test(name);
function errnoOf(error) {
  return typeof error === "object" && error !== null && "code" in error ? error.code : void 0;
}
var isShard = (name) => /^[0-9a-f]{2}$/.test(name);
var isTempName = (name) => /^[0-9a-f]{64}\.[0-9a-f]{12}$/.test(name);
async function writerBlobFiles(root) {
  const out = [];
  let shards;
  try {
    shards = await readdir2(root, { withFileTypes: true });
  } catch (error) {
    if (errnoOf(error) === "ENOENT" || errnoOf(error) === "ENOTDIR") return out;
    throw error;
  }
  for (const shard of shards) {
    const temp = shard.name === ".tmp";
    if (!shard.isDirectory() || !(temp || isShard(shard.name))) continue;
    const shardPath = join2(root, shard.name);
    let files;
    try {
      files = await readdir2(shardPath, { withFileTypes: true });
    } catch (error) {
      if (errnoOf(error) === "ENOENT" || errnoOf(error) === "ENOTDIR") continue;
      throw error;
    }
    for (const file of files) {
      if (!file.isFile()) continue;
      const ok = temp ? isTempName(file.name) : isHash(file.name) && file.name.startsWith(shard.name);
      if (!ok) continue;
      const path = join2(shardPath, file.name);
      const info = await lstat2(path).catch(() => void 0);
      if (!info?.isFile()) continue;
      out.push({ path, hash: temp ? null : file.name, size: info.size });
    }
  }
  return out;
}
async function unlinkWriterOrphans(root, keep) {
  let removed = 0;
  const touched = /* @__PURE__ */ new Set();
  for (const file of await writerBlobFiles(root)) {
    if (file.hash !== null && keep.has(file.hash)) continue;
    await rm2(file.path, { force: true });
    touched.add(dirname(file.path));
    removed += 1;
  }
  for (const dir of touched) if (!dir.endsWith(".tmp")) await rmdir2(dir).catch(() => void 0);
  return removed;
}
async function unlinkBlobsIn(root, keep) {
  let removed = 0;
  for (const shard of await entriesOf(root)) {
    const shardPath = join2(root, shard);
    if (shard === ".tmp") {
      for (const name of await entriesOf(shardPath)) {
        await rm2(join2(shardPath, name), { force: true });
        removed += 1;
      }
      continue;
    }
    let kept = 0;
    for (const name of await entriesOf(shardPath)) {
      if (isHash(name) && keep.has(name)) {
        kept += 1;
        continue;
      }
      await rm2(join2(shardPath, name), { force: true });
      removed += 1;
    }
    if (kept === 0) await rmdir2(shardPath).catch(() => void 0);
  }
  return removed;
}
async function entriesOf(path) {
  try {
    return await readdir2(path);
  } catch (error) {
    if (errnoOf(error) === "ENOENT") return [];
    throw error;
  }
}
var FAULTS = /* @__PURE__ */ Symbol("tinycloud.replica.faults");
var pinnedDirectories = new FinalizationRegistry((fd) => {
  try {
    closeSync(fd);
  } catch {
  }
});
var writableStores = /* @__PURE__ */ new Map();
function releaseWritable(shared) {
  if (shared.references === 0 || --shared.references !== 0) return;
  if (writableStores.get(shared.key) === shared) writableStores.delete(shared.key);
  try {
    shared.db.close();
  } finally {
    if (shared.directoryFd !== void 0) closeSync(shared.directoryFd);
  }
}
var sharedStores = new FinalizationRegistry((shared) => {
  try {
    releaseWritable(shared);
  } catch {
  }
});
async function acquireWritableMutation(shared) {
  const previous = shared.mutationTail;
  let release;
  shared.mutationTail = new Promise((resolve32) => {
    release = resolve32;
  });
  await previous;
  return release;
}
var activeReadSection = new AsyncLocalStorage();
var SqliteReplicaStore = class _SqliteReplicaStore {
  dir;
  #database;
  get #db() {
    if (this.#closed) throw new ReplicaError3(ReplicaErrorCode3.CLOSED, "The replica store is closed.");
    return this.#database;
  }
  #closed = false;
  #closing = false;
  #closePromise;
  #activeMutations = 0;
  #drained;
  #shared;
  #readonlySnapshot;
  #pinnedDir;
  #directoryFd;
  #holder;
  #now;
  #faults;
  #guard;
  /** Identity of the database file this store opened: a deleted-and-recreated replica is a different file. */
  #ino;
  #admit;
  #partitionId;
  #dev;
  #namedAncestors;
  #hasStampColumns;
  constructor(dir, db, identity, options, directoryFd, namedAncestors = [], shared, readonlySnapshot = false) {
    this.dir = dir;
    this.#pinnedDir = shared?.pinnedDir ?? (directoryFd !== void 0 && process.platform === "linux" ? `/proc/self/fd/${directoryFd}` : dir);
    this.#directoryFd = directoryFd;
    this.#shared = shared;
    this.#readonlySnapshot = readonlySnapshot;
    if (shared) {
      shared.references++;
      sharedStores.register(this, shared, this);
    } else if (directoryFd !== void 0) {
      pinnedDirectories.register(this, directoryFd, this);
    }
    this.#database = db;
    this.#ino = identity.ino;
    this.#dev = identity.dev;
    this.#now = options.now ?? Date.now;
    this.#faults = options[FAULTS] ?? {};
    this.#admit = options.admit;
    this.#partitionId = options.partitionId ?? "";
    this.#guard = options.guard ?? ((section) => section());
    this.#namedAncestors = namedAncestors;
    this.#hasStampColumns = db.all("PRAGMA table_info(entry)").some((col) => col.name === "stamp_l");
  }
  get #entryColumns() {
    return this.#hasStampColumns ? "key, deleted, etag, hash, metadata, content, stamp_l, stamp_c, stamp_h" : "key, deleted, etag, hash, metadata, content";
  }
  /**
   * Read-only status snapshot; does not create a replica, migrate, recover
   * revocation cleanup, or enter the mutation guard. An existing database is
   * opened normally in read-only WAL mode so committed WAL state is visible.
   */
  static async inspect(dir, options = {}) {
    const checkAbort = () => {
      if (options.signal?.aborted) throw options.signal.reason ?? new ReplicaError3(ReplicaErrorCode3.CLOSED, "Replica status inspection was cancelled.");
    };
    checkAbort();
    const dbPath = join2(dir, "replica.db");
    let identity;
    try {
      identity = await lstat2(dbPath);
      if (!identity.isFile()) return null;
    } catch (error) {
      if (errnoOf(error) === "ENOENT") return null;
      throw storageError(error, "Inspecting the replica");
    }
    checkAbort();
    const opener = await loadSqlite();
    checkAbort();
    let db;
    let releaseOpen;
    try {
      releaseOpen = await acquireSqliteOpen();
      const checked = await openVerifiedDatabase(dbPath, opener, { readonly: true, expected: identity });
      db = checked.db;
      releaseOpen();
      releaseOpen = void 0;
      db.exec("PRAGMA busy_timeout = 0");
      checkAbort();
      const store = new _SqliteReplicaStore(dir, db, checked.identity, { create: false, ...options.now ? { now: options.now } : {} });
      for (let attempt = 0; attempt < 2; attempt++) {
        const before = db.get("PRAGMA data_version").data_version;
        const state = await store.open();
        checkAbort();
        if (state === null) return null;
        const status = await store.status();
        const latest = state.pendingGrant ?? state.grant;
        const version = db.get("PRAGMA user_version")?.user_version ?? 0;
        const grantInstall = latest === null || version < 2 ? null : await store.getGrantInstall(latest.cid);
        const activeGrantInstall = state.grant === null || version < 2 ? null : state.grant === latest ? grantInstall : await store.getGrantInstall(state.grant.cid);
        await new Promise((resolve32) => setImmediate(resolve32));
        checkAbort();
        const after = db.get("PRAGMA data_version").data_version;
        if (before === after) return { state, status, grantInstall, activeGrantInstall };
      }
      throw new ReplicaError3(ReplicaErrorCode3.BUSY, "The replica changed during status inspection.");
    } catch (error) {
      if (/SQLITE_BUSY|database is locked/i.test(error instanceof Error ? error.message : String(error))) {
        throw new ReplicaError3(ReplicaErrorCode3.BUSY, "The replica is busy during status inspection.", void 0, { cause: error });
      }
      throw storageError(error, "Inspecting the replica");
    } finally {
      releaseOpen?.();
      if (db) {
        const releaseClose = await acquireSqliteOpen();
        try {
          db.close();
        } finally {
          releaseClose();
        }
      }
    }
  }
  /**
   * Blob content bytes on disk in the replica at `dir` (0 when absent): the writer's blob files under `blobs/`,
   * including writer temp files and blobs no entry references any more, so garbage a failed sync
   * left behind still counts. Counts exactly what `collectOrphans` may delete: foreign entries
   * (stray files, symlinks, unknown names) are neither counted nor touched. Only blob content is counted: not the database, its WAL, rows or the
   * pending store. Filesystem-only: it opens no
   * database, so it can sum a profile's replicas under the caller's own mutation hold.
   */
  static async contentBytes(dir) {
    try {
      let bytes = 0;
      for (const file of await writerBlobFiles(join2(dir, "blobs"))) bytes += file.size;
      return bytes;
    } catch (error) {
      throw storageError(error, "Measuring replica content");
    }
  }
  /**
   * Remove blobs and temp files in the replica at `dir` that no committed row references: what a
   * crash between writing blobs and committing (or between committing and collecting) leaves.
   * Returns the number of files removed; 0 when the replica is absent or unreadable.
   *
   * The caller MUST hold the profile mutation guard, which every writer of this replica holds
   * across its blob write and commit; that is what makes an unreferenced blob safe to delete
   * (it cannot belong to an in-flight write). Never call it without that hold. The database is
   * read only, so nothing here can take a lease or change committed state.
   */
  static async collectOrphans(dir) {
    const dbPath = join2(dir, "replica.db");
    const identity = await lstat2(dbPath).catch(() => void 0);
    if (!identity?.isFile()) return 0;
    const opener = await loadSqlite();
    let keep;
    let db;
    try {
      db = opener(dbPath, { readonly: true });
      db.exec("PRAGMA busy_timeout = 0");
      keep = new Set(db.all("SELECT DISTINCT hash FROM entry WHERE content = 1").map((row) => row.hash));
    } catch {
      return 0;
    } finally {
      db?.close();
    }
    try {
      return await unlinkWriterOrphans(join2(dir, "blobs"), keep);
    } catch (error) {
      throw storageError(error, "Collecting orphaned content");
    }
  }
  /**
   * Open the replica store in `dir`. With `create: false` a missing replica is
   * REPLICA_NOT_FOUND and nothing is written to disk.
   */
  static async open(dir, options) {
    const namedDbPath = join2(dir, "replica.db");
    if (!options.create) {
      const exists = await lstat2(namedDbPath).then(
        (stats) => stats.isFile(),
        () => false
      );
      if (!exists) throw new ReplicaError3(ReplicaErrorCode3.NOT_FOUND, `No regular replica database at ${dir}.`);
    }
    const releaseOpen = await acquireSqliteOpen();
    let store;
    let directoryFd;
    try {
      if (options.create) await mkdir2(dir, { recursive: true, mode: 448 });
      if (process.platform === "linux") {
        directoryFd = openSync(dir, fsConstants2.O_RDONLY | fsConstants2.O_DIRECTORY | fsConstants2.O_NOFOLLOW);
      }
      const opened = directoryFd === void 0 ? lstatSync(dir, { bigint: true }) : fstatSync(directoryFd, { bigint: true });
      if (!opened.isDirectory() || opened.isSymbolicLink() || options.expectedDirectory && (opened.dev !== BigInt(options.expectedDirectory.dev) || opened.ino !== BigInt(options.expectedDirectory.ino))) {
        throw new Error("The replica directory changed before SQLite opened it.");
      }
      const namedAncestors = process.platform === "linux" ? [] : await captureNamedPath(dir);
      if (namedAncestors.length && (namedAncestors[namedAncestors.length - 1].dev !== opened.dev || namedAncestors[namedAncestors.length - 1].ino !== opened.ino)) {
        throw new Error("The replica directory changed while checking its ancestry.");
      }
      const pinnedDir = directoryFd === void 0 ? dir : `/proc/self/fd/${directoryFd}`;
      const dbPath = join2(pinnedDir, "replica.db");
      if (options.create) {
        await mkdir2(join2(pinnedDir, "blobs", ".tmp"), { recursive: true, mode: 448 });
        await Promise.all([chmod(pinnedDir, 448), chmod(join2(pinnedDir, "blobs"), 448), chmod(join2(pinnedDir, "blobs", ".tmp"), 448)]);
        const handle = await open2(dbPath, fsConstants2.O_CREAT | fsConstants2.O_EXCL | fsConstants2.O_RDWR | fsConstants2.O_NOFOLLOW, 384).catch((error) => {
          if (errnoOf(error) === "EEXIST") return null;
          throw error;
        });
        if (handle) {
          try {
            await handle.chmod(384);
          } finally {
            await handle.close();
          }
        }
      }
      const leaf = await open2(dbPath, fsConstants2.O_RDONLY | fsConstants2.O_NOFOLLOW);
      let db;
      try {
        const identity = await leaf.stat();
        const named = await lstat2(dbPath);
        if (!identity.isFile() || !named.isFile() || named.dev !== identity.dev || named.ino !== identity.ino) {
          throw new Error("The replica database changed before SQLite opened it.");
        }
        const key = `${opened.dev}:${opened.ino}`;
        const active = writableStores.get(key);
        if (active && (active.dev !== identity.dev || active.ino !== identity.ino)) {
          throw new Error("The replica database changed while another controller holds it open.");
        }
        if (active && !options.sqlite) {
          const namedDirectory = lstatSync(dir, { bigint: true });
          if (!namedDirectory.isDirectory() || namedDirectory.dev !== opened.dev || namedDirectory.ino !== opened.ino) {
            throw new Error("The replica directory changed before its checked SQLite handle could be shared.");
          }
          const pinned = active.directoryFd === void 0 ? lstatSync(active.pinnedDir, { bigint: true }) : fstatSync(active.directoryFd, { bigint: true });
          const activeLeaf = lstatSync(join2(active.pinnedDir, "replica.db"));
          if (!pinned.isDirectory() || pinned.dev !== opened.dev || pinned.ino !== opened.ino || !activeLeaf.isFile() || activeLeaf.dev !== identity.dev || activeLeaf.ino !== identity.ino || active.directoryFd === void 0 && active.namedPath !== dir) {
            throw new Error("The live replica changed before its checked SQLite handle could be shared.");
          }
          if (directoryFd !== void 0) {
            closeSync(directoryFd);
            directoryFd = void 0;
          }
          store = new _SqliteReplicaStore(dir, active.db, identity, options, active.directoryFd, namedAncestors, active);
        }
        if (!store) {
          const opener = options.sqlite ?? await loadSqlite();
          const previousFds = process.platform === "linux" && !options.sqlite ? new Map(readdirSync("/proc/self/fd").map((fd) => {
            try {
              return [fd, readlinkSync(`/proc/self/fd/${fd}`)];
            } catch {
              return [fd, ""];
            }
          })) : null;
          db = opener(dbPath);
          const afterOpen = lstatSync(dbPath);
          if (!afterOpen.isFile() || afterOpen.dev !== identity.dev || afterOpen.ino !== identity.ino) {
            throw new Error("The replica database changed while SQLite opened it.");
          }
          if (previousFds) db.get("SELECT count(*) FROM sqlite_master");
          if (previousFds) {
            const databases = readdirSync("/proc/self/fd").filter((fd) => {
              try {
                const target = readlinkSync(`/proc/self/fd/${fd}`);
                return target.endsWith("/replica.db") && previousFds.get(fd) !== target;
              } catch {
                return false;
              }
            });
            if (databases.length === 0 || databases.some((fd) => {
              try {
                const actual = fstatSync(Number(fd));
                return actual.dev !== identity.dev || actual.ino !== identity.ino;
              } catch {
                return true;
              }
            })) {
              throw new Error("SQLite opened a different replica database.");
            }
          }
          const after = lstatSync(dbPath);
          if (!after.isFile() || after.dev !== identity.dev || after.ino !== identity.ino) {
            throw new Error("The replica database changed while SQLite opened it.");
          }
          db.exec("PRAGMA busy_timeout = 5000");
          db.exec("PRAGMA journal_mode = WAL");
          db.exec("PRAGMA synchronous = FULL");
          db.exec("PRAGMA secure_delete = ON");
          db.exec("PRAGMA foreign_keys = ON");
          const version = db.get("PRAGMA user_version")?.user_version ?? 0;
          if (version > SCHEMA_VERSION) {
            throw new ReplicaError3(
              ReplicaErrorCode3.STORAGE_ERROR,
              `The replica at ${dir} was written by a newer tc (schema ${version}); upgrade tc to read it.`
            );
          }
          if (version < SCHEMA_VERSION) {
            db.exec("BEGIN IMMEDIATE");
            db.exec(SCHEMA);
            const replicaCols = new Set(db.all("PRAGMA table_info(replica)").map((c) => c.name));
            if (!replicaCols.has("cursors_by_host")) {
              db.exec("ALTER TABLE replica ADD COLUMN cursors_by_host TEXT");
            }
            const entryCols = new Set(db.all("PRAGMA table_info(entry)").map((c) => c.name));
            if (!entryCols.has("stamp_l")) db.exec("ALTER TABLE entry ADD COLUMN stamp_l INTEGER");
            if (!entryCols.has("stamp_c")) db.exec("ALTER TABLE entry ADD COLUMN stamp_c INTEGER");
            if (!entryCols.has("stamp_h")) db.exec("ALTER TABLE entry ADD COLUMN stamp_h TEXT");
            db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
            db.exec("COMMIT");
          }
          const shared = {
            key,
            db,
            directoryFd,
            pinnedDir,
            namedPath: dir,
            dev: identity.dev,
            ino: identity.ino,
            references: 0,
            mutationTail: Promise.resolve()
          };
          store = new _SqliteReplicaStore(dir, db, identity, options, directoryFd, namedAncestors, shared);
          if (!options.sqlite) writableStores.set(key, shared);
          db = void 0;
        }
      } finally {
        try {
          db?.close();
        } finally {
          await leaf.close();
        }
      }
    } catch (error) {
      if (store) await store.close().catch(() => void 0);
      else if (directoryFd !== void 0) closeSync(directoryFd);
      throw storageError(error, `Opening the replica at ${dir}`);
    } finally {
      releaseOpen();
    }
    try {
      const row = store.#row();
      if (row?.revoked_detail != null && (row.purge_pending === 1 || await store.#holdsContentFiles().catch(() => true))) {
        await store.#finishRevocationPurge().catch(() => void 0);
      }
      return store;
    } catch (error) {
      await store.close().catch(() => void 0);
      throw error;
    }
  }
  /**
   * A gated read borrows this controller's already-verified writable handle.
   * Borrow before the first await: the parent may close in the callback, but
   * its pin and native handle remain live until the snapshot releases them.
   * Serialize BEGIN through COMMIT/ROLLBACK with writes on the shared handle.
   */
  async readTransaction(generation, checkGate, section) {
    this.#assertAccepting();
    const shared = this.#shared;
    if (!shared) throw new ReplicaError3(ReplicaErrorCode3.CLOSED, "The replica handle is closed.");
    const snapshot = new _SqliteReplicaStore(
      this.dir,
      shared.db,
      { dev: this.#dev, ino: this.#ino },
      { create: false, now: this.#now },
      shared.directoryFd,
      this.#namedAncestors,
      shared,
      true
    );
    let release;
    let active = false;
    let callbackFailed = false;
    try {
      release = await acquireWritableMutation(shared);
      await snapshot.#assertReadIdentity();
      snapshot.#db.exec("BEGIN");
      active = true;
      const tombstone = snapshot.#db.get("SELECT generation FROM replica WHERE id = 1");
      try {
        await checkGate();
      } catch (error) {
        callbackFailed = true;
        throw error;
      }
      if (tombstone === void 0 || tombstone.generation !== generation) {
        throw new ReplicaError3(ReplicaErrorCode3.RESET_REQUIRED, "The replica generation changed; reopen it to continue.");
      }
      let result;
      const context = { controller: this, active: true };
      try {
        try {
          result = await activeReadSection.run(context, () => section(snapshot));
        } catch (error) {
          callbackFailed = true;
          throw error;
        }
      } finally {
        context.active = false;
      }
      try {
        await checkGate();
      } catch (error) {
        callbackFailed = true;
        throw error;
      }
      await snapshot.#assertReadIdentity();
      snapshot.#db.exec("COMMIT");
      active = false;
      return result;
    } catch (error) {
      if (callbackFailed) throw error;
      if (isReplicaError(error) || typeof error === "object" && error !== null && "code" in error && error.code === "REPLICA_GATED") throw error;
      if (["ENOENT", "ELOOP", "ENOTDIR"].includes(String(errnoOf(error))) || /replica database changed|SQLite opened a different replica database/i.test(error instanceof Error ? error.message : String(error))) {
        throw new ReplicaError3(ReplicaErrorCode3.RESET_REQUIRED, "The replica was replaced; reopen it to continue.", void 0, { cause: error });
      }
      throw storageError(error, "Reading the replica snapshot");
    } finally {
      if (active) {
        try {
          snapshot.#db.exec("ROLLBACK");
        } catch {
        }
      }
      try {
        await snapshot.close();
      } finally {
        release?.();
      }
    }
  }
  async #assertReadIdentity() {
    const shared = this.#shared;
    const pinned = shared.directoryFd === void 0 ? lstatSync(shared.pinnedDir) : fstatSync(shared.directoryFd);
    const namedDir = lstatSync(this.dir);
    const namedDb = lstatSync(join2(this.dir, "replica.db"));
    const pinnedDb = lstatSync(join2(shared.pinnedDir, "replica.db"));
    if (!pinned.isDirectory() || !namedDir.isDirectory() || pinned.dev !== namedDir.dev || pinned.ino !== namedDir.ino || !namedDb.isFile() || !pinnedDb.isFile() || namedDb.dev !== this.#dev || namedDb.ino !== this.#ino || pinnedDb.dev !== this.#dev || pinnedDb.ino !== this.#ino) {
      throw new ReplicaError3(ReplicaErrorCode3.RESET_REQUIRED, "The replica was replaced during its read; reopen it to continue.");
    }
    if (this.#namedAncestors.length) {
      const ancestors = await captureNamedPath(this.dir);
      if (ancestors.length !== this.#namedAncestors.length || ancestors.some((entry, index) => entry.dev !== this.#namedAncestors[index].dev || entry.ino !== this.#namedAncestors[index].ino)) {
        throw new ReplicaError3(ReplicaErrorCode3.RESET_REQUIRED, "The replica directory was replaced; reopen it to continue.");
      }
    }
  }
  #row() {
    return this.#db.get("SELECT * FROM replica WHERE id = 1");
  }
  /** Refuse to touch the filesystem for a replica that was deleted (or replaced) under us. */
  async #assertPresent() {
    const identity = await lstat2(join2(this.#pinnedDir, "replica.db")).catch(() => null);
    if (!identity?.isFile() || identity.dev !== this.#dev || identity.ino !== this.#ino) {
      throw new ReplicaError3(
        ReplicaErrorCode3.NOT_FOUND,
        `The replica at ${this.dir} was deleted while this command ran (its profile was deleted or the replica purged); nothing more was written.`
      );
    }
  }
  /** New calls stop at close; accepted mutation sections may still finish their transactions. */
  #assertAccepting() {
    if (this.#closing || this.#closed) {
      throw new ReplicaError3(ReplicaErrorCode3.CLOSED, "The replica store is closed.");
    }
  }
  /** A short mutation section: guarded (profile lock) and checked against the database this store opened. */
  #mutate(section) {
    this.#assertAccepting();
    if (this.#readonlySnapshot) {
      throw new ReplicaError3(ReplicaErrorCode3.STORAGE_ERROR, "A read-only replica snapshot cannot mutate the shared database.");
    }
    const read = activeReadSection.getStore();
    if (read?.active && read.controller === this) {
      throw new ReplicaError3(
        ReplicaErrorCode3.STORAGE_ERROR,
        "mutation attempted on the same controller while its readTransaction section is active; this would deadlock"
      );
    }
    this.#activeMutations++;
    return (async () => {
      try {
        return await this.#guard(async () => {
          await this.#assertPresent();
          return section();
        });
      } finally {
        if (--this.#activeMutations === 0) {
          const drained = this.#drained;
          this.#drained = void 0;
          drained?.();
        }
      }
    })();
  }
  /** Run `body` in a write transaction (BEGIN IMMEDIATE). Callers outside a mutation section use `#guardedWrite`. */
  async #write(action, body) {
    const release = this.#shared ? await acquireWritableMutation(this.#shared) : void 0;
    try {
      try {
        this.#db.exec("BEGIN IMMEDIATE");
      } catch (error) {
        throw storageError(error, action);
      }
      try {
        const result = body();
        this.#db.exec("COMMIT");
        return result;
      } catch (error) {
        try {
          this.#db.exec("ROLLBACK");
        } catch {
        }
        throw storageError(error, action);
      }
    } finally {
      release?.();
    }
  }
  /** One write transaction as its own mutation section. */
  #guardedWrite(action, body) {
    return this.#mutate(async () => this.#write(action, body));
  }
  /**
   * The caller still holds a live lease (its token, not expired), and the
   * replica is not revoked (unless `allowRevoked`). Inside a write
   * transaction this fences the write; before one it refuses early.
   */
  #checkLease(t, options = {}) {
    const row = this.#db.get(
      "SELECT lease_token, lease_holder, lease_expires_at, revoked_detail FROM replica WHERE id = 1"
    );
    if (row?.revoked_detail != null && options.allowRevoked !== true) {
      throw new ReplicaError3(ReplicaErrorCode3.GRANT_REVOKED, `The replica's grant was revoked: ${row.revoked_detail}`);
    }
    if (row === void 0 || row.lease_token !== t.token || row.lease_holder !== t.holder) {
      throw new ReplicaError3(ReplicaErrorCode3.BUSY, "Another process took over this replica's sync lease.");
    }
    if (row.lease_expires_at === null || row.lease_expires_at <= this.#now()) {
      throw new ReplicaError3(ReplicaErrorCode3.BUSY, "This process's sync lease expired; nothing was written.");
    }
  }
  async open() {
    this.#assertAccepting();
    let row;
    try {
      row = this.#row();
    } catch (error) {
      throw storageError(error, "Reading the replica");
    }
    if (row === void 0) return null;
    assertFolderPrefix2(row.prefix);
    const cursorsByHost = parseCursorsByHost(row.cursors_by_host);
    return {
      config: {
        name: row.name,
        replicaId: row.replica_id,
        host: row.host,
        space: row.space,
        prefix: row.prefix,
        deviceDid: row.device_did,
        allowSecrets: row.allow_secrets === 1,
        localReadPolicy: row.local_read_policy,
        retentionGrantCid: row.retention_grant_cid
      },
      grant: grantOf(row.grant_cid, row.grant_bytes, row.grant_audience, row.grant_issuer, row.grant_nbf, row.grant_exp),
      pendingGrant: grantOf(
        row.pending_grant_cid,
        row.pending_grant_bytes,
        row.pending_grant_audience,
        row.pending_grant_issuer,
        row.pending_grant_nbf,
        row.pending_grant_exp
      ),
      nodeDid: row.node_did,
      authority: row.attested === 1 ? { notBefore: row.not_before, expiresAt: row.expires_at, retainUntil: row.retain_until } : null,
      revoked: row.revoked_detail,
      retentionRevoked: row.retention_revoked,
      pendingGrantError: row.pending_grant_error === null ? null : JSON.parse(row.pending_grant_error),
      cursor: row.cursor,
      ...cursorsByHost === void 0 ? {} : { cursorsByHost },
      coverage: row.coverage,
      generation: row.generation,
      createdAt: row.created_at,
      lastSyncAt: row.last_sync_at,
      lastCompleteAt: row.last_complete_at,
      lastError: row.last_error === null ? null : JSON.parse(row.last_error),
      lastReset: row.last_reset === null ? null : JSON.parse(row.last_reset)
    };
  }
  async init(c) {
    assertFolderPrefix2(c.prefix);
    await this.#guardedWrite("Creating the replica", () => {
      if (this.#row() !== void 0) {
        throw new ReplicaError3(ReplicaErrorCode3.CONFIG_MISMATCH, `Replica ${c.name} already exists.`);
      }
      this.#db.run(
        `INSERT INTO replica (id, name, replica_id, host, space, prefix, device_did, allow_secrets, local_read_policy,
           retention_grant_cid, coverage, created_at)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'empty', ?)`,
        c.name,
        c.replicaId,
        c.host,
        c.space,
        c.prefix,
        c.deviceDid,
        c.allowSecrets ? 1 : 0,
        c.localReadPolicy,
        c.retentionGrantCid,
        new Date(this.#now()).toISOString()
      );
    });
  }
  /** Update the retention opt-in; it takes effect at the next sync. */
  async setRetentionGrant(cid) {
    await this.#guardedWrite("Updating the retention grant", () => {
      this.#db.run(
        "UPDATE replica SET retention_grant_cid = ?, local_read_policy = ?, retain_until = NULL WHERE id = 1 AND retention_grant_cid IS NOT ?",
        cid,
        cid === null ? "whileGrantValid" : "retainAfterExpiry",
        cid
      );
    });
  }
  /** Per-CID first-install anchor and policy bound share the pending-grant transaction. */
  #grantInstall(cid) {
    const row = this.#db.get(
      "SELECT installed_at, effective_expires_at, consent_deadline, consent_anchor_at, consent_anchor_source FROM grant_install WHERE cid = ?",
      cid
    );
    if (row === void 0) return null;
    if (!(row.consent_anchor_source === "siwe" || row.consent_anchor_source === "delegation_iat" || row.consent_anchor_source === "delegation_nbf" || row.consent_anchor_source === "first_install") || !Number.isSafeInteger(row.installed_at) || row.installed_at < 0 || !Number.isSafeInteger(row.effective_expires_at) || row.effective_expires_at < 0 || !Number.isSafeInteger(row.consent_deadline) || row.consent_deadline < 0 || !Number.isSafeInteger(row.consent_anchor_at) || row.consent_anchor_at < 0) {
      throw new ReplicaError3(ReplicaErrorCode3.GRANT_EXPIRED, "The stored grant expiry or consent anchor is invalid.");
    }
    return {
      installedAt: row.installed_at,
      effectiveExpiresAt: row.effective_expires_at,
      consentDeadline: row.consent_deadline,
      consentAnchor: { at: row.consent_anchor_at, source: row.consent_anchor_source }
    };
  }
  async getGrantInstall(cid) {
    return this.#grantInstall(cid);
  }
  /** Every installed CID, including superseded ones, for an origin-wide purge floor. */
  async grantInstallTimes() {
    const rows = this.#db.all(
      "SELECT cid, installed_at FROM grant_install"
    );
    return rows.map((row) => {
      if (typeof row.cid !== "string" || row.cid.length === 0 || !Number.isSafeInteger(row.installed_at) || row.installed_at < 0) {
        throw new ReplicaError3(ReplicaErrorCode3.GRANT_EXPIRED, "The stored grant install time is invalid.");
      }
      return { cid: row.cid, installedAt: row.installed_at };
    });
  }
  /** Phase 2 installed grants cannot commit a page after their shorter local TTL. */
  #assertInstalledGrantTime() {
    const row = this.#row();
    const cid = row?.pending_grant_cid ?? row?.grant_cid;
    if (cid === void 0 || cid === null) return;
    const installed = this.#grantInstall(cid);
    const now = this.#now();
    if (installed !== null && (now >= installed.effectiveExpiresAt || now >= installed.consentDeadline)) {
      throw new ReplicaError3(ReplicaErrorCode3.GRANT_EXPIRED, "The installed grant expired before this page committed.");
    }
  }
  #storeGrantPolicy(g, policy, existing) {
    const installedAt = existing?.installedAt ?? policy.at;
    const keepExisting = existing !== null && existing.consentDeadline < policy.consentDeadline;
    const consentDeadline = keepExisting ? existing.consentDeadline : policy.consentDeadline;
    const consentAnchor = keepExisting ? existing.consentAnchor : policy.consentAnchor;
    const effectiveExpiresAt = Math.min(
      g.expiresAt === null ? Infinity : g.expiresAt * 1e3,
      installedAt + policy.ttlMs,
      consentDeadline
    );
    if (!Number.isSafeInteger(installedAt) || installedAt < 0 || !Number.isSafeInteger(effectiveExpiresAt) || effectiveExpiresAt < 0 || !Number.isSafeInteger(consentDeadline) || consentDeadline < 0 || !Number.isSafeInteger(consentAnchor.at) || consentAnchor.at < 0 || !Number.isSafeInteger(policy.ttlMs) || policy.ttlMs <= 0) {
      throw new ReplicaError3(ReplicaErrorCode3.GRANT_EXPIRED, "The replica grant has no finite effective expiry.");
    }
    this.#db.run(
      `INSERT INTO grant_install (cid, installed_at, effective_expires_at, consent_deadline, consent_anchor_at, consent_anchor_source)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (cid) DO UPDATE SET effective_expires_at = excluded.effective_expires_at,
         consent_deadline = excluded.consent_deadline, consent_anchor_at = excluded.consent_anchor_at,
         consent_anchor_source = excluded.consent_anchor_source`,
      g.cid,
      installedAt,
      effectiveExpiresAt,
      consentDeadline,
      consentAnchor.at,
      consentAnchor.source
    );
    return { installedAt, effectiveExpiresAt, consentDeadline, consentAnchor };
  }
  async installGatedGrant(g, policy) {
    return this.#guardedWrite("Installing the gated grant", () => {
      const row = this.#row();
      if (row === void 0) throw new ReplicaError3(ReplicaErrorCode3.NOT_FOUND, "The replica has not been created.");
      const previous = this.#grantInstall(g.cid);
      if (previous === null && (row.grant_cid === g.cid || row.pending_grant_cid === g.cid)) {
        throw new ReplicaError3(ReplicaErrorCode3.GRANT_EXPIRED, "The installed grant has no durable first-install time.");
      }
      const next = this.#storeGrantPolicy(g, policy, previous);
      if (next.effectiveExpiresAt <= this.#now()) {
        throw new ReplicaError3(ReplicaErrorCode3.GRANT_EXPIRED, "The replica grant expired under the current policy.");
      }
      if (row.grant_cid !== g.cid && row.pending_grant_cid !== g.cid) {
        this.#db.run(
          `UPDATE replica SET pending_grant_cid = ?, pending_grant_bytes = ?, pending_grant_audience = ?,
             pending_grant_issuer = ?, pending_grant_nbf = ?, pending_grant_exp = ?, pending_grant_error = NULL WHERE id = 1`,
          g.cid,
          g.bytes,
          g.audience,
          g.issuer,
          g.notBefore,
          g.expiresAt
        );
      }
      return next;
    });
  }
  async recomputeGrantInstall(g, policy) {
    return this.#guardedWrite("Recomputing the gated grant", () => {
      const previous = this.#grantInstall(g.cid);
      return previous === null ? null : this.#storeGrantPolicy(g, policy, previous);
    });
  }
  async installGrant(g) {
    await this.#guardedWrite("Installing the grant", () => {
      const row = this.#row();
      if (row === void 0) throw new ReplicaError3(ReplicaErrorCode3.NOT_FOUND, "The replica has not been created.");
      if (row.grant_cid === g.cid || row.pending_grant_cid === g.cid) return;
      this.#db.run(
        `UPDATE replica SET pending_grant_cid = ?, pending_grant_bytes = ?, pending_grant_audience = ?,
           pending_grant_issuer = ?, pending_grant_nbf = ?, pending_grant_exp = ?, pending_grant_error = NULL WHERE id = 1`,
        g.cid,
        g.bytes,
        g.audience,
        g.issuer,
        g.notBefore,
        g.expiresAt
      );
    });
  }
  async discardPendingGrant(cid, detail) {
    await this.#guardedWrite("Discarding the revoked pending grant", () => {
      this.#db.run(
        `UPDATE replica SET pending_grant_cid = NULL, pending_grant_bytes = NULL, pending_grant_audience = NULL,
           pending_grant_issuer = NULL, pending_grant_nbf = NULL, pending_grant_exp = NULL, pending_grant_error = NULL,
           last_error = ? WHERE id = 1 AND pending_grant_cid = ?`,
        JSON.stringify({
          at: new Date(this.#now()).toISOString(),
          code: ReplicaErrorCode3.GRANT_REVOKED,
          message: `The pending grant ${cid} was revoked and discarded: ${detail}`
        }),
        cid
      );
    });
  }
  async recordPendingGrantError(cid, e) {
    await this.#guardedWrite("Recording the pending grant's refusal", () => {
      this.#db.run("UPDATE replica SET pending_grant_error = ? WHERE id = 1 AND pending_grant_cid = ?", JSON.stringify(e), cid);
    });
  }
  async markRetentionRevoked(cid, detail) {
    await this.#guardedWrite("Recording the retention grant's revocation", () => {
      this.#db.run(
        `UPDATE replica SET retention_grant_cid = NULL, local_read_policy = 'whileGrantValid', retain_until = NULL,
           retention_revoked = ? WHERE id = 1 AND retention_grant_cid = ?`,
        detail,
        cid
      );
      this.#db.run(
        "UPDATE replica SET last_error = ? WHERE id = 1",
        JSON.stringify({ at: new Date(this.#now()).toISOString(), code: ReplicaErrorCode3.RETENTION_GRANT_REFUSED, message: detail })
      );
    });
  }
  async acquireSyncLease(ttlMs) {
    return this.#guardedWrite("Taking the sync lease", () => {
      const row = this.#row();
      if (row === void 0) throw new ReplicaError3(ReplicaErrorCode3.NOT_FOUND, "The replica has not been created.");
      const now = this.#now();
      if (row.lease_holder !== null && row.lease_expires_at !== null && row.lease_expires_at > now) return null;
      const token = row.lease_token + 1;
      const holder = this.#holder ??= `${process.pid}-${randomBytes(6).toString("hex")}`;
      this.#db.run(
        "UPDATE replica SET lease_token = ?, lease_holder = ?, lease_expires_at = ? WHERE id = 1",
        token,
        holder,
        now + ttlMs
      );
      return { token, holder };
    });
  }
  async renewLease(t, ttlMs) {
    await this.#guardedWrite("Renewing the sync lease", () => {
      this.#checkLease(t);
      this.#db.run("UPDATE replica SET lease_expires_at = ? WHERE id = 1", this.#now() + ttlMs);
    });
  }
  async releaseLease(t) {
    await this.#guardedWrite("Releasing the sync lease", () => {
      this.#db.run(
        "UPDATE replica SET lease_holder = NULL, lease_expires_at = NULL WHERE id = 1 AND lease_token = ? AND lease_holder = ?",
        t.token,
        t.holder
      );
    });
  }
  async hasContent(hashes) {
    this.#assertAccepting();
    const held = /* @__PURE__ */ new Set();
    for (let start = 0; start < hashes.length; start += 500) {
      const chunk = hashes.slice(start, start + 500);
      const rows = this.#db.all(
        `SELECT DISTINCT hash FROM entry WHERE content = 1 AND hash IN (${chunk.map(() => "?").join(",")})`,
        ...chunk
      );
      for (const row of rows) held.add(row.hash);
    }
    return held;
  }
  #blobPath(hash) {
    return join2(this.#pinnedDir, "blobs", hash.slice(0, 2), hash);
  }
  /**
   * Make every blob durable before any row references it: write to a fresh
   * temp file (O_EXCL, 0600), fsync, link to its content address (an existing
   * blob wins), unlink the temp, then fsync each touched directory once.
   * Never creates the replica's own directories: a deleted replica fails.
   */
  async #writeBlobs(blobs) {
    const dirs = /* @__PURE__ */ new Set();
    for (const [hash, bytes] of blobs) {
      const final = this.#blobPath(hash);
      const exists = await stat(final).then(
        () => true,
        () => false
      );
      if (exists) continue;
      const shard = join2(this.#pinnedDir, "blobs", hash.slice(0, 2));
      await mkdir2(shard, { mode: 448 }).catch((error) => {
        if (errnoOf(error) !== "EEXIST") throw error;
      });
      const temp = join2(this.#pinnedDir, "blobs", ".tmp", `${hash}.${randomBytes(6).toString("hex")}`);
      const handle = await open2(temp, fsConstants2.O_CREAT | fsConstants2.O_EXCL | fsConstants2.O_WRONLY, 384);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      try {
        await link(temp, final);
      } catch (error) {
        if (errnoOf(error) !== "EEXIST") throw error;
      } finally {
        await unlink2(temp);
      }
      dirs.add(shard);
      dirs.add(join2(this.#pinnedDir, "blobs"));
    }
    for (const dir of dirs) {
      const handle = await open2(dir, fsConstants2.O_RDONLY);
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
  }
  async applyPage(t, p) {
    await this.#mutate(async () => {
      this.#checkLease(t);
      this.#assertInstalledGrantTime();
      const entryCols = this.#entryColumns;
      const previewByKey = /* @__PURE__ */ new Map();
      const readCurrentEntry = (key) => {
        if (previewByKey.has(key)) return previewByKey.get(key);
        const row = this.#db.get(`SELECT ${entryCols} FROM entry WHERE key = ?`, key);
        const parsed = row === void 0 ? void 0 : entryOf(row);
        previewByKey.set(key, parsed);
        return parsed;
      };
      const winningByKey = /* @__PURE__ */ new Map();
      for (const change of p.changes) {
        const previous = readCurrentEntry(change.key);
        if (!shouldApplyStampedChange(previous, change)) continue;
        winningByKey.set(change.key, change);
        previewByKey.set(
          change.key,
          change.deleted ? { key: change.key, deleted: true, ...change.stamp === void 0 ? {} : { stamp: change.stamp } } : {
            key: change.key,
            deleted: false,
            etag: change.etag,
            hash: change.hash,
            metadata: change.metadata,
            content: change.content,
            ...change.stamp === void 0 ? {} : { stamp: change.stamp }
          }
        );
      }
      const winningChanges = [...winningByKey.values()];
      const winningBlobs = /* @__PURE__ */ new Map();
      for (const change of winningChanges) {
        if (change.deleted || !change.content) continue;
        const bytes = p.blobs.get(change.hash);
        if (bytes !== void 0) winningBlobs.set(change.hash, bytes);
      }
      const reused = /* @__PURE__ */ new Map();
      for (const change of winningChanges) {
        if (change.deleted || !change.content || winningBlobs.has(change.hash) || reused.has(change.hash)) continue;
        const size = this.#db.get(
          "SELECT size FROM entry WHERE hash = ? AND content = 1 AND size IS NOT NULL LIMIT 1",
          change.hash
        )?.size;
        if (size === void 0 || size === null) {
          throw new ReplicaError3(ReplicaErrorCode3.STORAGE_ERROR, `No stored content backs ${JSON.stringify(change.key)}.`);
        }
        reused.set(change.hash, size);
      }
      if (this.#admit) {
        await this.#collectLocked(t);
        const changed = new Set(winningChanges.map((change) => change.key));
        const kept = /* @__PURE__ */ new Set();
        for (const change of winningChanges) if (!change.deleted && change.content) kept.add(change.hash);
        let blobBytes = 0;
        for (const [hash, bytes] of winningBlobs) {
          const stored = this.#db.get(
            "SELECT 1 AS hit FROM entry WHERE hash = ? AND content = 1 AND deleted = 0 LIMIT 1",
            hash
          );
          if (stored === void 0) blobBytes += bytes.byteLength;
        }
        const released = /* @__PURE__ */ new Map();
        for (const key of changed) {
          const old = this.#db.get(
            "SELECT hash, size FROM entry WHERE key = ? AND deleted = 0 AND content = 1 AND hash IS NOT NULL AND size IS NOT NULL",
            key
          );
          if (old === void 0 || kept.has(old.hash) || released.has(old.hash)) continue;
          const holders = this.#db.all(
            "SELECT key FROM entry WHERE hash = ? AND content = 1 AND deleted = 0",
            old.hash
          );
          if (holders.every((holder) => changed.has(holder.key))) released.set(old.hash, old.size);
        }
        let freed = 0;
        for (const size of released.values()) freed += size;
        await this.#admit({
          partitionId: this.#partitionId,
          blobBytes: blobBytes - freed,
          entries: winningChanges.length,
          freeBytes: null
        });
      }
      try {
        await this.#writeBlobs(winningBlobs);
      } catch (error) {
        throw storageError(error, "Writing replica content");
      }
      await this.#faults.afterBlobs?.();
      try {
        await this.#write("Committing a sync page", () => {
          this.#checkLease(t);
          this.#assertInstalledGrantTime();
          const now = this.#now();
          if (p.window.notBefore !== null && now < Date.parse(p.window.notBefore)) {
            throw new ReplicaError3(ReplicaErrorCode3.GRANT_NOT_YET_VALID, `The grant is not valid before ${p.window.notBefore}; nothing was committed.`);
          }
          if (p.window.expiresAt !== null && now >= Date.parse(p.window.expiresAt)) {
            throw new ReplicaError3(ReplicaErrorCode3.GRANT_EXPIRED, `The grant expired at ${p.window.expiresAt}; nothing was committed.`);
          }
          for (const change of winningChanges) {
            const stampL = change.stamp?.l ?? null;
            const stampC = change.stamp?.c ?? null;
            const stampH = change.stamp?.h ?? null;
            if (change.deleted) {
              this.#db.run(
                `INSERT INTO entry (key, deleted, etag, hash, metadata, content, size, stamp_l, stamp_c, stamp_h) VALUES (?, 1, NULL, NULL, '{}', 0, NULL, ?, ?, ?)
                 ON CONFLICT (key) DO UPDATE SET deleted = 1, etag = NULL, hash = NULL, metadata = '{}', content = 0, size = NULL,
                   stamp_l = excluded.stamp_l, stamp_c = excluded.stamp_c, stamp_h = excluded.stamp_h`,
                change.key,
                stampL,
                stampC,
                stampH
              );
              continue;
            }
            const size = change.content ? winningBlobs.get(change.hash)?.length ?? reused.get(change.hash) : null;
            this.#db.run(
              `INSERT INTO entry (key, deleted, etag, hash, metadata, content, size, stamp_l, stamp_c, stamp_h) VALUES (?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT (key) DO UPDATE SET deleted = 0, etag = excluded.etag, hash = excluded.hash,
                 metadata = excluded.metadata, content = excluded.content, size = excluded.size,
                 stamp_l = excluded.stamp_l, stamp_c = excluded.stamp_c, stamp_h = excluded.stamp_h`,
              change.key,
              change.etag,
              change.hash,
              JSON.stringify(change.metadata),
              change.content ? 1 : 0,
              size,
              stampL,
              stampC,
              stampH
            );
          }
          const existingRow = this.#row();
          const hostCursors = parseCursorsByHost(existingRow.cursors_by_host) ?? {};
          if (p.cursor === null) delete hostCursors[p.source.nodeDid];
          else hostCursors[p.source.nodeDid] = p.cursor;
          const sets = ["cursor = ?", "cursors_by_host = ?", "coverage = ?"];
          const params = [p.cursor, JSON.stringify(hostCursors), p.coverage];
          if (p.authority !== null) {
            sets.push("node_did = ?", "attested = 1", "not_before = ?", "expires_at = ?", "last_sync_at = ?");
            params.push(p.source.nodeDid, p.authority.notBefore, p.authority.expiresAt, p.at);
            if (this.#row().retention_grant_cid === p.retentionGrantCid) {
              sets.push("retain_until = ?");
              params.push(p.authority.retainUntil);
              if (p.authority.retainUntil !== null) sets.push("retention_revoked = NULL");
            }
          }
          if (p.complete) {
            sets.push("last_complete_at = ?", "last_error = NULL");
            params.push(p.at);
          }
          if (p.promoteGrant !== null) {
            const g = p.promoteGrant;
            sets.push("grant_cid = ?", "grant_bytes = ?", "grant_audience = ?", "grant_issuer = ?", "grant_nbf = ?", "grant_exp = ?");
            params.push(g.cid, g.bytes, g.audience, g.issuer, g.notBefore, g.expiresAt);
            if (this.#row().pending_grant_cid === g.cid) {
              sets.push(
                "pending_grant_cid = NULL",
                "pending_grant_bytes = NULL",
                "pending_grant_audience = NULL",
                "pending_grant_issuer = NULL",
                "pending_grant_nbf = NULL",
                "pending_grant_exp = NULL",
                "pending_grant_error = NULL"
              );
            }
          }
          this.#db.run(`UPDATE replica SET ${sets.join(", ")} WHERE id = 1`, ...params);
          this.#faults.beforeCommit?.();
        });
      } catch (error) {
        if (isReplicaError(error, ReplicaErrorCode3.GRANT_REVOKED)) await this.#purgeContent().catch(() => void 0);
        else if (this.#admit) await this.#collectLocked(t).catch(() => void 0);
        throw error;
      }
      this.#faults.afterCommit?.();
      if (this.#admit) await this.#collectLocked(t);
    });
  }
  /** Unlink every blob not in `keep`, and every temp file. Only a missing directory counts as empty. */
  #unlinkBlobs(keep) {
    return unlinkBlobsIn(join2(this.#pinnedDir, "blobs"), keep);
  }
  /** Whether any content file (a blob or a temp file) is on disk. */
  async #holdsContentFiles() {
    const root = join2(this.#pinnedDir, "blobs");
    for (const shard of await entriesOf(root)) {
      if ((await entriesOf(join2(root, shard))).length > 0) return true;
    }
    return false;
  }
  async collectGarbage(t) {
    return this.#mutate(() => this.#collectLocked(t));
  }
  /** `collectGarbage` for callers already inside the mutation hold (it cannot re-enter `#mutate`). */
  async #collectLocked(t) {
    const release = this.#shared ? await acquireWritableMutation(this.#shared) : void 0;
    try {
      this.#db.exec("BEGIN IMMEDIATE");
    } catch (error) {
      release?.();
      throw storageError(error, "Collecting unused content");
    }
    try {
      this.#checkLease(t);
      await this.#faults.afterGarbageCollectionBegin?.();
      const keep = new Set(
        this.#db.all("SELECT DISTINCT hash FROM entry WHERE content = 1").map((row) => row.hash)
      );
      const removed = await this.#unlinkBlobs(keep);
      this.#db.exec("COMMIT");
      return removed;
    } catch (error) {
      try {
        this.#db.exec("ROLLBACK");
      } catch {
      }
      throw storageError(error, "Collecting unused content");
    } finally {
      release?.();
    }
  }
  async reset(t, reason, options = {}) {
    await this.#mutate(async () => {
      await this.#write("Resetting the replica", () => {
        this.#checkLease(t);
        this.#db.run("DELETE FROM entry");
        this.#db.run(
          `UPDATE replica SET cursor = NULL, cursors_by_host = NULL, ${options.keepSource ? "" : "node_did = NULL, "}coverage = 'empty', last_sync_at = NULL,
             last_complete_at = NULL, last_error = NULL, last_reset = ?, generation = generation + 1 WHERE id = 1`,
          JSON.stringify({ at: new Date(this.#now()).toISOString(), reason })
        );
      });
    });
    await this.collectGarbage(t);
    if (!this.#checkpoint()) {
      throw new ReplicaError3(
        ReplicaErrorCode3.BUSY,
        "The replica was reset, but another process is reading it, so its old pages are still in the write-ahead log. Run the reset again when that process ends."
      );
    }
  }
  /**
   * Remove the source-created mirror layout under a live lease. Unknown files
   * are removed only when their exact preflight identities were approved.
   */
  async destroy(t, options = {}) {
    await this.#mutate(async () => {
      const release = this.#shared ? await acquireWritableMutation(this.#shared) : void 0;
      try {
        this.#db.exec("BEGIN IMMEDIATE");
      } catch (error) {
        release?.();
        throw storageError(error, "Removing the replica");
      }
      try {
        this.#checkLease(t, { allowRevoked: true });
        const expected = this.#directoryFd === void 0 ? this.#namedAncestors.at(-1) : fstatSync(this.#directoryFd, { bigint: true });
        if (!expected) {
          throw new ReplicaError3(ReplicaErrorCode3.RUNTIME_UNSUPPORTED, "Replica removal requires an opened or identity-checked directory.");
        }
        const assertDirectory = async () => {
          const current = await lstat2(this.dir, { bigint: true });
          if (!current.isDirectory() || current.dev !== expected.dev || current.ino !== expected.ino) {
            throw new ReplicaError3(ReplicaErrorCode3.NOT_FOUND, "The replica directory changed during removal.");
          }
          return current;
        };
        const pinned = await assertDirectory();
        const assertNamedPath = async () => {
          for (const ancestor of this.#namedAncestors) {
            const current = await lstat2(ancestor.path, { bigint: true });
            if (current.dev !== ancestor.dev || current.ino !== ancestor.ino) {
              throw new ReplicaError3(ReplicaErrorCode3.NOT_FOUND, "The replica ancestry changed during removal.");
            }
          }
          await assertDirectory();
        };
        await this.#assertPresent();
        try {
          await removeSqliteReplicaLayout(this.dir, {
            ...options,
            expectedRoot: options.expectedRoot ?? { dev: pinned.dev.toString(), ino: pinned.ino.toString() }
          });
        } catch (error) {
          await assertNamedPath();
          throw error;
        }
      } catch (error) {
        throw storageError(error, "Removing the replica");
      } finally {
        try {
          this.#db.exec("ROLLBACK");
        } catch {
        }
        release?.();
      }
    });
  }
  /**
   * Truncate the WAL so purged pages do not linger in it. TRUNCATE waits on
   * readers through busy_timeout; false when one still held it.
   */
  #checkpoint() {
    try {
      const result = this.#db.get("PRAGMA wal_checkpoint(TRUNCATE)");
      return result === void 0 || Number(result.busy) === 0;
    } catch (error) {
      throw storageError(error, "Checkpointing the replica");
    }
  }
  /**
   * Record the revocation (durable before this returns: reads are blocked
   * from here on, also after a restart), then purge. A purge that fails
   * keeps purge_pending set: status reports it and every open retries it.
   */
  async markRevoked(detail) {
    await this.#guardedWrite("Recording the revocation", () => {
      this.#db.run("DELETE FROM entry");
      this.#db.run(
        `UPDATE replica SET revoked_detail = ?, cursor = NULL, cursors_by_host = NULL, coverage = 'empty', purge_pending = 1,
           lease_token = lease_token + 1, lease_holder = NULL, lease_expires_at = NULL, generation = generation + 1,
           last_error = ? WHERE id = 1`,
        detail,
        JSON.stringify({ at: new Date(this.#now()).toISOString(), code: ReplicaErrorCode3.GRANT_REVOKED, message: detail })
      );
    });
    this.#faults.afterPurgeMark?.();
    await this.#finishRevocationPurge().catch(() => void 0);
  }
  #finishRevocationPurge() {
    return this.#mutate(() => this.#purgeContent());
  }
  /**
   * Inside a mutation section of a revoked replica: unlink every content
   * file and truncate the WAL. purge_pending is set first and cleared only
   * when both are done.
   */
  async #purgeContent() {
    await this.#write("Starting the revocation purge", () => {
      this.#db.run("UPDATE replica SET purge_pending = 1 WHERE id = 1 AND revoked_detail IS NOT NULL");
    });
    try {
      await this.#unlinkBlobs(/* @__PURE__ */ new Set());
    } catch (error) {
      throw storageError(error, "Purging revoked content");
    }
    if (!this.#checkpoint()) {
      throw new ReplicaError3(ReplicaErrorCode3.BUSY, "A reader holds the replica's write-ahead log; the purge finishes on the next open.");
    }
    await this.#write("Finishing the revocation purge", () => {
      this.#db.run("UPDATE replica SET purge_pending = 0 WHERE id = 1 AND revoked_detail IS NOT NULL");
    });
  }
  async recordError(e) {
    await this.#guardedWrite("Recording the sync error", () => {
      this.#db.run("UPDATE replica SET last_error = ? WHERE id = 1", JSON.stringify(e));
    });
  }
  async get(key) {
    this.#assertAccepting();
    try {
      const row = this.#db.get(`SELECT ${this.#entryColumns} FROM entry WHERE key = ?`, key);
      return row === void 0 ? void 0 : entryOf(row);
    } catch (error) {
      throw storageError(error, "Reading the replica");
    }
  }
  async list(o) {
    this.#assertAccepting();
    const where = ["deleted = 0"];
    const params = [];
    if (o.prefix !== void 0 && o.prefix !== "") {
      where.push("key >= ?", "substr(key, 1, length(?)) = ?");
      params.push(o.prefix, o.prefix, o.prefix);
    }
    if (o.after !== void 0) {
      where.push("key > ?");
      params.push(o.after);
    }
    params.push(o.limit ?? -1);
    try {
      return this.#db.all(
        `SELECT ${this.#entryColumns} FROM entry WHERE ${where.join(" AND ")} ORDER BY key LIMIT ?`,
        ...params
      ).map(entryOf);
    } catch (error) {
      throw storageError(error, "Listing the replica");
    }
  }
  async pendingRepairs(limit) {
    return this.#db.all(
      `SELECT ${this.#entryColumns} FROM entry WHERE deleted = 0 AND content = 0 ORDER BY key LIMIT ?`,
      limit
    ).map(entryOf);
  }
  async readContent(hash) {
    if (!isHash(hash)) return void 0;
    try {
      return new Uint8Array(await readFile2(this.#blobPath(hash)));
    } catch (error) {
      if (errnoOf(error) === "ENOENT") return void 0;
      throw storageError(error, "Reading replica content");
    }
  }
  async status(now = this.#now()) {
    const state = await this.open();
    if (state === null) throw new ReplicaError3(ReplicaErrorCode3.NOT_FOUND, "The replica has not been created.");
    const row = this.#row();
    const counts = this.#db.get(
      `SELECT
         COALESCE(SUM(deleted = 0), 0) AS keys,
         COALESCE(SUM(deleted = 0 AND content = 0), 0) AS missing,
         COALESCE(SUM(deleted = 1), 0) AS tombstones,
         COALESCE(SUM(CASE WHEN deleted = 0 AND content = 1 THEN size ELSE 0 END), 0) AS bytes
       FROM entry`
    );
    const { retentionRevoked: _retentionRevoked, ...authority } = effectiveAuthority({
      window: state.authority,
      grant: state.grant,
      revoked: state.revoked,
      retentionRevoked: state.retentionRevoked,
      policy: state.config.localReadPolicy,
      now
    });
    return {
      name: state.config.name,
      replicaId: state.config.replicaId,
      source: { host: state.config.host, nodeDid: state.nodeDid, space: state.config.space, prefix: state.config.prefix },
      device: {
        did: state.config.deviceDid,
        delegationCid: state.grant?.cid ?? null,
        pendingDelegationCid: state.pendingGrant?.cid ?? null,
        pendingDelegationError: state.pendingGrantError
      },
      authority: {
        ...authority,
        localReadPolicy: state.config.localReadPolicy,
        retentionGrantCid: state.config.retentionGrantCid,
        revokedDetail: state.revoked,
        retentionRevokedDetail: state.retentionRevoked
      },
      consistency: "observed",
      coverage: state.coverage,
      lastSyncAt: state.lastSyncAt,
      lastCompleteAt: state.lastCompleteAt,
      counts: { keys: Number(counts.keys), contentMissing: Number(counts.missing), tombstones: Number(counts.tombstones) },
      bytes: Number(counts.bytes),
      durability: DURABILITY,
      syncing: row.lease_holder !== null && row.lease_expires_at !== null && row.lease_expires_at > now,
      purgePending: row.purge_pending === 1,
      lastError: state.lastError,
      lastReset: state.lastReset
    };
  }
  close() {
    if (this.#closePromise) return this.#closePromise;
    this.#closing = true;
    this.#closePromise = (async () => {
      if (this.#activeMutations !== 0) {
        await new Promise((resolve32) => {
          this.#drained = resolve32;
        });
      }
      this.#closed = true;
      const fd = this.#directoryFd;
      this.#directoryFd = void 0;
      if (this.#shared) {
        sharedStores.unregister(this);
        releaseWritable(this.#shared);
      } else {
        if (fd !== void 0) pinnedDirectories.unregister(this);
        try {
          this.#database.close();
        } finally {
          if (fd !== void 0) closeSync(fd);
        }
      }
    })();
    return this.#closePromise;
  }
};

// src/lib/profile-replicas.ts
import { lstat as lstat3, open as open4, readdir as readdir3, realpath, rmdir as rmdir3, stat as stat2, unlink as unlink3 } from "fs/promises";
import { constants as fsConstants3 } from "fs";
import { dirname as dirname2, join as join4, resolve as resolve3, sep as sep2 } from "path";
import { ProfileDeletedError, profilePath, withProfileLock } from "@tinycloud/operations/state";
var SYNC_LEASE_MS = 6e4;
function refuseUnsafeReplicaPath(profile, detail, operation = "logout") {
  return new CLIError(
    "REPLICA_PURGE_FAILED",
    operation === "logout" ? `Logout for profile "${profile}" cleared the session, but ${detail}; the replicas were left untouched.` : `Cannot reset a replica in profile "${profile}": ${detail}; no replica was removed.`,
    ExitCode.ERROR
  );
}
async function safeReplicaRoot(profile, root, operation = "logout") {
  let rootStats;
  try {
    rootStats = root.startsWith("/proc/self/fd/") ? await stat2(root) : await lstat3(root);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  if (rootStats.isSymbolicLink()) {
    throw refuseUnsafeReplicaPath(profile, `the replicas directory "${root}" is a symlink`, operation);
  }
  if (!rootStats.isDirectory()) {
    throw refuseUnsafeReplicaPath(profile, `the replicas path "${root}" is not a real directory`, operation);
  }
  const [profileRealPath, rootRealPath] = await Promise.all([realpath(profilePath(profile)), realpath(root)]);
  if (!rootRealPath.startsWith(profileRealPath + sep2)) {
    throw refuseUnsafeReplicaPath(profile, `the replicas directory "${root}" resolves outside the selected profile`, operation);
  }
  return rootRealPath;
}
async function safeReplicaEntry(profile, root, entry, operation = "logout") {
  const entryPath = join4(root, entry.name);
  const rootRealPath = await safeReplicaRoot(profile, root, operation);
  if (rootRealPath === null) {
    throw refuseUnsafeReplicaPath(profile, `the replicas directory "${root}" disappeared`, operation);
  }
  const entryStats = await lstat3(entryPath);
  if (entry.isSymbolicLink() || entryStats.isSymbolicLink()) {
    throw refuseUnsafeReplicaPath(profile, `replica entry "${entry.name}" is a symlink`, operation);
  }
  if (!entry.isDirectory() || !entryStats.isDirectory()) {
    throw refuseUnsafeReplicaPath(profile, `replica entry "${entry.name}" is not a real directory`, operation);
  }
  const entryRealPath = await realpath(entryPath);
  if (!entryRealPath.startsWith(rootRealPath + sep2)) {
    throw refuseUnsafeReplicaPath(profile, `replica entry "${entry.name}" resolves outside the replicas directory`, operation);
  }
  return { path: entryPath, identity: { dev: entryStats.dev, ino: entryStats.ino } };
}
async function inspectLegacyReplica(profile, root, entry, allowUnrecognizedDatabase = false) {
  const { path, identity } = await safeReplicaEntry(profile, root, entry);
  const handle = await open4(path, fsConstants3.O_RDONLY | fsConstants3.O_DIRECTORY | fsConstants3.O_NOFOLLOW);
  try {
    const pinnedEntry = await handle.stat();
    if (pinnedEntry.dev !== identity.dev || pinnedEntry.ino !== identity.ino) {
      throw refuseUnsafeReplicaPath(profile, `replica entry "${entry.name}" changed during inspection`);
    }
    const children = await readdir3(process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : path, { withFileTypes: true });
    if (children.length > 0 && !allowUnrecognizedDatabase && !children.some((child) => child.name === "replica.db" && child.isFile())) {
      throw refuseUnsafeReplicaPath(profile, `replica entry "${entry.name}" has files but no regular replica database`);
    }
    return { path, identity, empty: children.length === 0 };
  } finally {
    await handle.close();
  }
}
async function pinReplicaRoot(profile, named, operation, allowNamedLogout = false) {
  const initial = await lstat3(named, { bigint: true }).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (await safeReplicaRoot(profile, named, operation) === null) return null;
  if (process.platform !== "linux" && !allowNamedLogout) {
    throw refuseUnsafeReplicaPath(profile, "pinned replica removal is unavailable on this platform", operation);
  }
  const ancestors = [];
  if (process.platform !== "linux") {
    for (let path = resolve3(named); ; path = dirname2(path)) {
      const details = await lstat3(path, { bigint: true });
      if (!details.isDirectory() || details.isSymbolicLink()) {
        throw refuseUnsafeReplicaPath(profile, `replica path component "${path}" is not a real directory`, operation);
      }
      ancestors.push({ path, dev: details.dev, ino: details.ino });
      if (dirname2(path) === path) break;
    }
  }
  const handle = await open4(named, fsConstants3.O_RDONLY | fsConstants3.O_DIRECTORY | fsConstants3.O_NOFOLLOW);
  try {
    const pinned = await handle.stat({ bigint: true });
    const assertNamed = async () => {
      for (const component of ancestors) {
        const details = await lstat3(component.path, { bigint: true });
        if (!details.isDirectory() || details.isSymbolicLink() || details.dev !== component.dev || details.ino !== component.ino) {
          throw refuseUnsafeReplicaPath(profile, `replica path component "${component.path}" changed during cleanup`, operation);
        }
      }
      const current = await lstat3(named, { bigint: true });
      if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== initial?.dev || current.ino !== initial?.ino || current.dev !== pinned.dev || current.ino !== pinned.ino) {
        throw refuseUnsafeReplicaPath(profile, "the replicas directory changed during cleanup", operation);
      }
    };
    await assertNamed();
    return {
      path: process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : named,
      identity: { dev: pinned.dev.toString(), ino: pinned.ino.toString() },
      assertNamed,
      close: () => handle.close()
    };
  } catch (error) {
    await handle.close();
    throw error;
  }
}
async function withPinnedReplicaForReset(profile, name, action) {
  return withProfileLock(profile, async () => {
    const root = join4(profilePath(profile), "replicas");
    const pinned = await pinReplicaRoot(profile, root, "reset");
    if (!pinned) throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, `Profile "${profile}" has no replicas.`);
    try {
      const fdRoot = pinned.path;
      const entry = (await readdir3(fdRoot, { withFileTypes: true })).find((item) => item.name === name);
      if (!entry) throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, `Replica "${name}" was not found.`);
      const { path, identity: initial } = await safeReplicaEntry(profile, fdRoot, entry, "reset");
      const recheck = async () => {
        const current = await lstat3(path);
        if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== initial.dev || current.ino !== initial.ino) {
          throw refuseUnsafeReplicaPath(profile, `replica entry "${name}" changed during removal`, "reset");
        }
      };
      await recheck();
      return await action(path, recheck, { dev: initial.dev, ino: initial.ino });
    } finally {
      await pinned.close();
    }
  });
}
function legacyInventory(profile, options) {
  const supplied = options.approvedUnknown !== void 0 || options.knownRoots !== void 0 || options.knownEntries !== void 0 || options.missingDatabases !== void 0;
  if (!supplied) return null;
  if (!Array.isArray(options.approvedUnknown) || !Array.isArray(options.knownRoots) || !Array.isArray(options.knownEntries) || !Array.isArray(options.missingDatabases)) {
    throw refuseUnsafeReplicaPath(profile, "the recorded legacy inventory is incomplete");
  }
  const roots = /* @__PURE__ */ new Map();
  for (const root of options.knownRoots) {
    if (root.path !== "replicas" && !/^replicas\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(root.path) || !/^(0|[1-9][0-9]*)$/.test(root.dev) || !/^(0|[1-9][0-9]*)$/.test(root.ino) || roots.has(root.path)) {
      throw refuseUnsafeReplicaPath(profile, "the recorded legacy root identity is invalid");
    }
    roots.set(root.path, root);
  }
  for (const [entries, minimumParts] of [
    [options.approvedUnknown, 2],
    [options.knownEntries, 3]
  ]) {
    const paths = /* @__PURE__ */ new Set();
    for (const entry of entries) {
      const parts = entry.path.split("/");
      if (parts.length < minimumParts || parts[0] !== "replicas" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(parts[1]) || parts.slice(2).some((part) => !part || part === "." || part === ".." || part.includes("\\")) || paths.has(entry.path)) {
        throw refuseUnsafeReplicaPath(profile, "the recorded legacy child path is invalid");
      }
      paths.add(entry.path);
    }
  }
  const missingDatabases = /* @__PURE__ */ new Set();
  for (const path of options.missingDatabases) {
    if (!/^replicas\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/replica\.db$/.test(path) || missingDatabases.has(path)) {
      throw refuseUnsafeReplicaPath(profile, "the recorded missing database path is invalid");
    }
    missingDatabases.add(path);
  }
  return { roots, approvedUnknown: options.approvedUnknown, knownEntries: options.knownEntries, missingDatabases };
}
function childEntries(name, entries) {
  const prefix = `replicas/${name}/`;
  return entries.filter((entry) => entry.path.startsWith(prefix)).map((entry) => ({ ...entry, path: entry.path.slice(prefix.length) }));
}
function assertApprovedEntry(profile, path, actual, recorded) {
  const prior = recorded.find((entry) => entry.path === path);
  if (!prior || prior.kind !== actual.kind || prior.dev !== actual.dev || prior.ino !== actual.ino) {
    throw refuseUnsafeReplicaPath(profile, `legacy path "${path}" changed since the recorded inventory`);
  }
}
function assertRecordedChild(profile, name, layout, inventory, empty) {
  const prefix = `replicas/${name}/`;
  const root = inventory.roots.get(`replicas/${name}`);
  if (!root || root.dev !== layout.rootIdentity.dev || root.ino !== layout.rootIdentity.ino) {
    throw refuseUnsafeReplicaPath(profile, `replica entry "${name}" changed since the recorded inventory`);
  }
  const databaseEntry = layout.knownEntries.find((entry) => entry.path === "replica.db");
  const approvedDatabase = inventory.knownEntries.find((entry) => entry.path === prefix + "replica.db");
  const stableDatabase = databaseEntry?.kind === "file" && approvedDatabase?.kind === "file" && databaseEntry.dev === approvedDatabase.dev && databaseEntry.ino === approvedDatabase.ino;
  for (const entry of layout.knownEntries) {
    const recorded = inventory.knownEntries.find((item) => item.path === prefix + entry.path);
    if (stableDatabase && entry.kind === "file" && /^replica\.db-(?:wal|shm|journal)$/.test(entry.path) && (recorded === void 0 || recorded.kind === "file") && !inventory.approvedUnknown.some((item) => item.path === prefix + entry.path)) continue;
    assertApprovedEntry(profile, prefix + entry.path, entry, inventory.knownEntries);
  }
  for (const entry of layout.unknownEntries) {
    assertApprovedEntry(profile, prefix + entry.path, entry, inventory.approvedUnknown);
  }
  const database = [...layout.knownEntries, ...layout.unknownEntries].some((entry) => entry.path === "replica.db");
  const missingWasApproved = inventory.missingDatabases.has(prefix + "replica.db");
  if (missingWasApproved && database || !database && !empty && !missingWasApproved) {
    throw refuseUnsafeReplicaPath(profile, `replica entry "${name}" has a different database than was approved`);
  }
}
async function inspectApprovedUnknownRoot(profile, root, entry, inventory) {
  const relative = `replicas/${entry.name}`;
  if (inventory.roots.has(relative)) {
    throw refuseUnsafeReplicaPath(profile, `legacy entry "${entry.name}" has conflicting recorded identities`);
  }
  const path = join4(root, entry.name);
  const info = await lstat3(path, { bigint: true });
  const kind = info.isDirectory() ? "directory" : info.isSymbolicLink() ? "symlink" : info.isFile() ? "file" : null;
  if (kind === null || process.platform !== "linux" && kind === "symlink") {
    throw refuseUnsafeReplicaPath(profile, `legacy entry "${entry.name}" cannot be removed safely`);
  }
  const identity = { path: relative, kind, dev: info.dev.toString(), ino: info.ino.toString() };
  assertApprovedEntry(profile, relative, identity, inventory.approvedUnknown);
  const layout = kind === "directory" ? await inspectSqliteReplicaLayout(path) : null;
  if (layout) {
    if (layout.rootIdentity.dev !== identity.dev || layout.rootIdentity.ino !== identity.ino) {
      throw refuseUnsafeReplicaPath(profile, `legacy entry "${entry.name}" changed during inspection`);
    }
    for (const child of [...layout.knownEntries, ...layout.unknownEntries]) {
      assertApprovedEntry(profile, `${relative}/${child.path}`, child, inventory.approvedUnknown);
    }
  }
  return { entry, path, identity, layout };
}
async function removeProfileReplicas(profile, options = {}) {
  const inventory = legacyInventory(profile, options);
  return withProfileLock(profile, async () => {
    const namedRoot = join4(profilePath(profile), "replicas");
    const pinned = await pinReplicaRoot(profile, namedRoot, "logout", true);
    if (!pinned) return [];
    const expectedRoot = inventory?.roots.get("replicas");
    if (inventory && (!expectedRoot || expectedRoot.dev !== pinned.identity.dev || expectedRoot.ino !== pinned.identity.ino)) {
      throw refuseUnsafeReplicaPath(profile, "the replicas directory changed since the recorded inventory");
    }
    const removeEmptyRoot = async (removed) => {
      try {
        await pinned.assertNamed();
        await rmdir3(namedRoot);
      } catch (error) {
        throw new CLIError(
          "REPLICA_PURGE_FAILED",
          `Logout cleared the session, but the legacy replicas directory could not be removed after ${removed.length} replica(s) were erased. ${error instanceof Error ? error.message : String(error)}`,
          ExitCode.ERROR,
          { replicasRemoved: removed, replicasRemaining: [] }
        );
      }
    };
    try {
      const root = pinned.path;
      const replicas = (await readdir3(root, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
      if (replicas.length === 0) {
        await removeEmptyRoot([]);
        return [];
      }
      const unknownNames = new Set(replicas.filter((entry) => inventory?.approvedUnknown.some((item) => item.path === `replicas/${entry.name}`)).map((entry) => entry.name));
      const unknownRoots = await Promise.all(replicas.filter((entry) => unknownNames.has(entry.name)).map((entry) => inspectApprovedUnknownRoot(profile, root, entry, inventory)));
      const checked = await Promise.all(replicas.filter((entry) => !unknownNames.has(entry.name)).map(async (entry) => {
        const databasePath = `replicas/${entry.name}/replica.db`;
        const allowUnrecognized = inventory?.missingDatabases.has(databasePath) || inventory?.approvedUnknown.some((item) => item.path === databasePath) || false;
        const inspected = await inspectLegacyReplica(profile, root, entry, allowUnrecognized);
        const layout = inspected.empty ? null : await inspectSqliteReplicaLayout(inspected.path);
        if (inventory) {
          if (layout) assertRecordedChild(profile, entry.name, layout, inventory, false);
          else {
            const child = await lstat3(inspected.path, { bigint: true });
            const recorded = inventory.roots.get(`replicas/${entry.name}`);
            if (!recorded || child.dev.toString() !== recorded.dev || child.ino.toString() !== recorded.ino) {
              throw refuseUnsafeReplicaPath(profile, `empty replica entry "${entry.name}" changed since the recorded inventory`);
            }
          }
        } else if (layout?.unknownEntries.length) {
          throw refuseUnsafeReplicaPath(profile, `replica entry "${entry.name}" contains unapproved files`);
        }
        return { entry, ...inspected, layout };
      }));
      const removed = [];
      const opened = [];
      try {
        for (const { entry, identity, empty } of checked) {
          if (!empty) continue;
          await pinned.assertNamed();
          const current = await safeReplicaEntry(profile, root, entry);
          if (current.identity.dev !== identity.dev || current.identity.ino !== identity.ino) {
            throw refuseUnsafeReplicaPath(profile, `empty replica entry "${entry.name}" changed during cleanup`);
          }
          const handle = await open4(current.path, fsConstants3.O_RDONLY | fsConstants3.O_DIRECTORY | fsConstants3.O_NOFOLLOW);
          try {
            const pinnedEntry = await handle.stat();
            if (pinnedEntry.dev !== identity.dev || pinnedEntry.ino !== identity.ino || (await readdir3(process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : current.path)).length !== 0) {
              throw refuseUnsafeReplicaPath(profile, `empty replica entry "${entry.name}" changed during cleanup`);
            }
            await pinned.assertNamed();
            const namedEntry = await lstat3(current.path);
            if (!namedEntry.isDirectory() || namedEntry.dev !== pinnedEntry.dev || namedEntry.ino !== pinnedEntry.ino) {
              throw refuseUnsafeReplicaPath(profile, `empty replica entry "${entry.name}" changed at removal`);
            }
            await rmdir3(current.path);
          } finally {
            await handle.close();
          }
          removed.push(entry.name);
        }
        if (removed.length === replicas.length) {
          await removeEmptyRoot(removed);
          return removed;
        }
        for (const { entry, empty, identity, layout } of checked) {
          if (empty || !layout?.knownEntries.some((item) => item.path === "replica.db")) continue;
          await pinned.assertNamed();
          const { path: entryPath, identity: expectedDirectory } = await safeReplicaEntry(profile, root, entry);
          if (expectedDirectory.dev !== identity.dev || expectedDirectory.ino !== identity.ino) {
            throw refuseUnsafeReplicaPath(profile, `replica entry "${entry.name}" changed before its lease`);
          }
          const store = await SqliteReplicaStore.open(entryPath, {
            create: false,
            expectedDirectory,
            guard: async (action) => {
              try {
                return await withProfileLock(profile, async () => {
                  await safeReplicaEntry(profile, root, entry);
                  return action();
                }, { requireProfile: true });
              } catch (error) {
                if (error instanceof ProfileDeletedError) {
                  throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, `Profile "${profile}" was deleted; its replicas are gone and nothing was written.`);
                }
                throw error;
              }
            }
          });
          opened.push({ name: entry.name, store, lease: null, closed: false });
          if (await store.open() === null) {
            throw new CLIError("REPLICA_PURGE_FAILED", `Replica "${entry.name}" has no initialized store; logout cleared the session but removed no replicas.`, ExitCode.ERROR);
          }
          const lease = await store.acquireSyncLease(SYNC_LEASE_MS);
          if (lease === null) {
            throw new CLIError("REPLICA_BUSY", `Logout cleared the session, but replica "${entry.name}" is syncing; no legacy replicas were removed. Re-run \`auth logout\` when the sync ends.`, ExitCode.ERROR);
          }
          opened[opened.length - 1].lease = lease;
        }
        for (const { entry, empty, path, layout } of checked) {
          if (empty) continue;
          await pinned.assertNamed();
          const replica = opened.find(({ name }) => name === entry.name);
          try {
            if (replica && process.platform !== "linux") {
              await replica.store.close();
              replica.closed = true;
            }
            const current = inventory && replica ? await inspectSqliteReplicaLayout(path) : null;
            if (current && inventory) assertRecordedChild(profile, entry.name, current, inventory, false);
            const layoutOptions = {
              approvedUnknown: inventory ? childEntries(entry.name, inventory.approvedUnknown) : [],
              expectedKnown: current?.knownEntries ?? (inventory ? childEntries(entry.name, inventory.knownEntries) : void 0),
              expectedRoot: inventory?.roots.get(`replicas/${entry.name}`),
              allowMissingDatabase: inventory?.missingDatabases.has(`replicas/${entry.name}/replica.db`) === true || layout?.unknownEntries.some((item) => item.path === "replica.db") === true,
              allowAdapterFence: false
            };
            if (replica && process.platform === "linux") {
              await replica.store.destroy(replica.lease, layoutOptions);
            } else {
              await removeSqliteReplicaLayout(path, layoutOptions);
            }
            removed.push(entry.name);
          } catch (error) {
            const replicaStillExists = await lstat3(join4(root, entry.name)).then(
              () => true,
              (statError) => statError.code !== "ENOENT"
            );
            if (!replicaStillExists) removed.push(entry.name);
            const remaining = replicas.filter((child) => !removed.includes(child.name)).map((child) => child.name);
            throw new CLIError(
              "REPLICA_PURGE_FAILED",
              `Logout cleared the session, but replica removal failed. Removed: ${removed.length ? removed.join(", ") : "none"}. Not removed: ${remaining.join(", ") || "none"}. ${error instanceof Error ? error.message : String(error)}`,
              ExitCode.ERROR,
              { replicasRemoved: removed, replicasRemaining: remaining }
            );
          }
        }
        for (const { entry, path, identity, layout } of unknownRoots) {
          await pinned.assertNamed();
          const current = await lstat3(path, { bigint: true });
          const kind = current.isDirectory() ? "directory" : current.isSymbolicLink() ? "symlink" : current.isFile() ? "file" : null;
          if (kind !== identity.kind || current.dev.toString() !== identity.dev || current.ino.toString() !== identity.ino || process.platform !== "linux" && kind === "symlink") {
            throw refuseUnsafeReplicaPath(profile, `approved legacy entry "${entry.name}" changed at removal`);
          }
          if (layout) {
            await removeSqliteReplicaLayout(path, {
              approvedUnknown: layout.unknownEntries,
              expectedKnown: layout.knownEntries,
              expectedRoot: { dev: identity.dev, ino: identity.ino },
              allowMissingDatabase: !layout.knownEntries.some((child) => child.path === "replica.db"),
              allowAdapterFence: false
            });
          } else {
            await unlink3(path);
          }
        }
        await removeEmptyRoot(removed);
        return removed;
      } catch (error) {
        if (error instanceof CLIError) throw error;
        throw new CLIError(
          "REPLICA_PURGE_FAILED",
          `Logout cleared the session, but replica cleanup could not finish. Removed: ${removed.length ? removed.join(", ") : "none"}. ${error instanceof Error ? error.message : String(error)}`,
          ExitCode.ERROR
        );
      } finally {
        await Promise.all(opened.map(async ({ name, store, lease, closed }) => {
          if (!closed) {
            if (lease !== null) await store.releaseLease(lease).catch(() => void 0);
            await store.close().catch(() => void 0);
          }
        }));
      }
    } finally {
      await pinned.close();
    }
  });
}

export {
  REPLICA_DENY_FLOOR_FILE,
  principalHashOf,
  readGateSnapshot,
  readLogoutGate,
  assertGateAccess,
  restoreSessionStamp,
  loadSqlite,
  SqliteReplicaStore,
  withPinnedReplicaForReset,
  removeProfileReplicas
};
//# sourceMappingURL=chunk-D47YMFEM.js.map