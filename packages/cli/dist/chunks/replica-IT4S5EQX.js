import {
  registerReplicaCommand
} from "./chunk-AZ25IPQS.js";
import {
  parseDuration
} from "./chunk-GHRMMBVK.js";
import {
  SqliteReplicaStore,
  assertGateAccess,
  loadSqlite,
  principalHashOf,
  readGateSnapshot,
  restoreSessionStamp,
  withPinnedReplicaForReset
} from "./chunk-Z76JU6QI.js";
import {
  Replica,
  ReplicaError,
  ReplicaErrorCode,
  assertFolderPrefix2,
  assertGrantInstallable,
  isReplicaError,
  kvSyncTransport,
  parseUcanGrant,
  requiresSecretsOptIn,
  syncGrantSpaces
} from "./chunk-JGJ5SWIB.js";
import "./chunk-GKF5TURW.js";
import "./chunk-CW7E22B3.js";
import "./chunk-TG5UCNGZ.js";
import {
  ProfileManager
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  CLIError,
  GRANT_REVOKED_EXIT_CODE,
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  DEFAULT_PROFILE,
  ExitCode,
  formatBytes,
  formatField,
  formatTable,
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/replica.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { randomBytes } from "crypto";
import { constants as fsConstants } from "fs";
import { mkdir, open, readdir, rename, unlink, lstat } from "fs/promises";
import { basename, dirname, join, resolve } from "path";

// src/lib/replication-report.ts
function percentile(values, fraction) {
  if (values.length === 0) return null;
  values.sort((left, right) => left - right);
  return values[Math.ceil(fraction * values.length) - 1] ?? values[values.length - 1];
}
function createReplicationReport(since, events, partitions) {
  const reads = events.filter((event) => event.type === "replication.read");
  const replicaReads = reads.filter((event) => event.source === "replica");
  const sourceLatency = /* @__PURE__ */ new Map();
  const readsBySourceReason = {};
  for (const event of reads) {
    const key = `${event.source}:${event.reason}`;
    readsBySourceReason[key] = (readsBySourceReason[key] ?? 0) + 1;
    const values = sourceLatency.get(event.source) ?? [];
    values.push(event.latencyMs);
    sourceLatency.set(event.source, values);
  }
  const latencyMs = Object.fromEntries([...sourceLatency].map(([source, values]) => [source, {
    p50: percentile([...values], 0.5),
    p95: percentile([...values], 0.95)
  }]));
  const staleness = reads.flatMap((event) => event.stalenessMs === null ? [] : [event.stalenessMs]);
  const syncs = {};
  const writes = {};
  const divergences = events.filter((event) => event.type === "replication.divergence").slice(-20);
  for (const event of events) {
    if (event.type === "replication.sync") {
      const key = `${event.class ?? "none"}:${event.code ?? event.outcome}`;
      syncs[key] = (syncs[key] ?? 0) + 1;
    } else if (event.type === "replication.write") {
      writes[event.outcome] = (writes[event.outcome] ?? 0) + 1;
    }
  }
  return {
    since,
    totals: {
      reads: reads.length,
      replicaReads: replicaReads.length,
      hitRatio: reads.length === 0 ? 0 : replicaReads.length / reads.length,
      writes: events.filter((event) => event.type === "replication.write").length,
      divergences: events.filter((event) => event.type === "replication.divergence").length
    },
    readsBySourceReason,
    latencyMs,
    stalenessMs: { p50: percentile([...staleness], 0.5), p95: percentile([...staleness], 0.95), max: staleness.length ? Math.max(...staleness) : null },
    syncs,
    writes,
    divergences,
    replicas: [],
    partitions,
    replicasUnavailable: true
  };
}
function renderReplicationReport(report) {
  const lines = [
    `Replication report (since ${report.since})`,
    `Reads: ${report.totals.reads}; replica: ${report.totals.replicaReads}; hit ratio: ${(report.totals.hitRatio * 100).toFixed(1)}%`,
    `Latency ms: ${Object.entries(report.latencyMs).map(([source, value]) => `${source} p50=${value.p50 ?? "\u2014"} p95=${value.p95 ?? "\u2014"}`).join("; ") || "none"}`,
    `Staleness ms: p50=${report.stalenessMs.p50 ?? "\u2014"} p95=${report.stalenessMs.p95 ?? "\u2014"} max=${report.stalenessMs.max ?? "\u2014"}`,
    `Syncs: ${Object.entries(report.syncs).map(([key, count]) => `${key}=${count}`).join(", ") || "none"}`,
    `Writes: ${Object.entries(report.writes).map(([key, count]) => `${key}=${count}`).join(", ") || "none"}`,
    `Read source/reason: ${Object.entries(report.readsBySourceReason).map(([key, count]) => `${key}=${count}`).join(", ") || "none"}`,
    `Divergences: ${report.totals.divergences}; showing ${report.divergences.length} of ${report.totals.divergences}`,
    "Replicas: unavailable (read-only report)"
  ];
  for (const divergence of report.divergences) {
    if (divergence.type === "replication.divergence") {
      lines.push(`  ${divergence.space} ${divergence.key}: ${divergence.kind} stalenessMs=${divergence.stalenessMs}`);
    }
  }
  for (const partition of report.partitions) {
    lines.push(`Partition ${partition.idHash}: host=${partition.host ?? "unknown"} space=${partition.space ?? "unknown"} pinned=${partition.pinned}`);
  }
  if (report.partitions.some((partition) => partition.pinned > 100)) lines.push("Warning: a partition holds more than 100 pinned records.");
  return lines.join("\n");
}

// src/commands/replica.ts
import {
  ProfileSymlinkError,
  ProfileDeletedError,
  profilePath,
  readAdditionalDelegations,
  readSession,
  withProfileLock,
  withPinnedProfileDirectory
} from "@tinycloud/operations/state";
import { ownerSessionLacksProof } from "@tinycloud/operations/profile";
import { assertProfileLogoutClear } from "@tinycloud/node-sdk";
var EXIT_BY_CODE = {
  [ReplicaErrorCode.INVALID_ARGUMENT]: ExitCode.USAGE_ERROR,
  [ReplicaErrorCode.CLOSED]: ExitCode.ERROR,
  [ReplicaErrorCode.BUSY]: ExitCode.ERROR,
  [ReplicaErrorCode.RUNTIME_UNSUPPORTED]: ExitCode.ERROR,
  [ReplicaErrorCode.STORAGE_ERROR]: ExitCode.ERROR,
  [ReplicaErrorCode.STORAGE_FULL]: ExitCode.STORAGE_FULL,
  [ReplicaErrorCode.STORAGE_BUDGET]: ExitCode.STORAGE_FULL,
  [ReplicaErrorCode.NOT_FOUND]: ExitCode.NOT_FOUND,
  [ReplicaErrorCode.CONFIG_MISMATCH]: ExitCode.USAGE_ERROR,
  [ReplicaErrorCode.NOT_COVERED]: ExitCode.USAGE_ERROR,
  [ReplicaErrorCode.SECRETS_OPT_IN_REQUIRED]: ExitCode.USAGE_ERROR,
  [ReplicaErrorCode.GRANT_MISSING]: ExitCode.AUTH_REQUIRED,
  [ReplicaErrorCode.GRANT_INVALID]: ExitCode.AUTH_REQUIRED,
  [ReplicaErrorCode.GRANT_FORMAT_UNSUPPORTED]: ExitCode.AUTH_REQUIRED,
  [ReplicaErrorCode.GRANT_AUDIENCE_MISMATCH]: ExitCode.AUTH_REQUIRED,
  [ReplicaErrorCode.GRANT_NOT_COVERING]: ExitCode.AUTH_REQUIRED,
  [ReplicaErrorCode.GRANT_NOT_YET_VALID]: ExitCode.PERMISSION_DENIED,
  [ReplicaErrorCode.GRANT_EXPIRED]: ExitCode.PERMISSION_DENIED,
  [ReplicaErrorCode.GRANT_REVOKED]: GRANT_REVOKED_EXIT_CODE,
  [ReplicaErrorCode.CONSENT_EXPIRED]: ExitCode.PERMISSION_DENIED,
  [ReplicaErrorCode.GATED]: ExitCode.PERMISSION_DENIED,
  [ReplicaErrorCode.GRANT_UNAUTHORIZED]: ExitCode.PERMISSION_DENIED,
  [ReplicaErrorCode.RETENTION_GRANT_REFUSED]: ExitCode.PERMISSION_DENIED,
  [ReplicaErrorCode.NETWORK_ERROR]: ExitCode.NETWORK_ERROR,
  [ReplicaErrorCode.NODE_ERROR]: ExitCode.NODE_ERROR,
  [ReplicaErrorCode.PROTOCOL_ERROR]: ExitCode.NODE_ERROR,
  [ReplicaErrorCode.RESET_REQUIRED]: ExitCode.NODE_ERROR,
  [ReplicaErrorCode.REPLICATION_ROOT_UNSUPPORTED]: ExitCode.NODE_ERROR,
  [ReplicaErrorCode.SOURCE_CHANGED]: ExitCode.NODE_ERROR,
  [ReplicaErrorCode.SCOPE_VIOLATION]: ExitCode.NODE_ERROR,
  [ReplicaErrorCode.CONTENT_MISMATCH]: ExitCode.NODE_ERROR,
  [ReplicaErrorCode.INTEGRITY_ERROR]: ExitCode.NODE_ERROR
};
var READ_FAILURE = {
  absent: { code: "KEY_ABSENT", exit: ExitCode.NOT_FOUND, what: "is not in the replica (the replica covers its whole prefix)" },
  deleted: { code: "KEY_DELETED", exit: ExitCode.NOT_FOUND, what: "was deleted at the source" },
  content_missing: { code: "CONTENT_MISSING", exit: ExitCode.NOT_FOUND, what: `is known but its content has not been fetched yet; run ${CLI_NAME} replica sync` },
  coverage_incomplete: {
    code: "COVERAGE_INCOMPLETE",
    exit: ExitCode.NOT_FOUND,
    what: `is not in the replica, which has not finished its first sync; run ${CLI_NAME} replica sync`
  },
  not_covered: { code: "NOT_COVERED", exit: ExitCode.USAGE_ERROR, what: "is outside the replica's prefix" }
};
var NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
function toCliError(error) {
  if (!isReplicaError(error)) return error;
  const hint = error.code === ReplicaErrorCode.GRANT_MISSING && typeof error.detail?.hint === "string" ? error.detail.hint : void 0;
  const message = error.code === ReplicaErrorCode.CONSENT_EXPIRED ? `${error.message} Sign in again to renew consent.` : error.message;
  return new CLIError(error.code, message, EXIT_BY_CODE[error.code], hint === void 0 ? void 0 : { hint });
}
async function run(action, needsSqlite = true) {
  try {
    if (needsSqlite) await loadSqlite();
    await action();
  } catch (error) {
    return handleError(toCliError(error));
  }
}
async function profileName(cmd) {
  const globals = cmd.optsWithGlobals();
  if (globals.profile) return globals.profile;
  if (process.env.TC_PROFILE) return process.env.TC_PROFILE;
  const config = await ProfileManager.getConfig().catch(() => void 0);
  return config?.defaultProfile ?? DEFAULT_PROFILE;
}
async function replicaNames(profile) {
  return await withReplicaRoot(profile, async (root) => {
    const names = [];
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw localPathChanged(profile);
      if (!NAME.test(entry.name) || !entry.isDirectory()) continue;
      const present = await withPinnedLocalDirectory(profile, root, entry.name, async (directory) => {
        const database = await lstat(join(directory, "replica.db"), { bigint: true }).catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (database && (database.isSymbolicLink() || !database.isFile())) throw localPathChanged(profile);
        return database !== null;
      });
      if (present === null) throw localPathChanged(profile);
      if (present) names.push(entry.name);
    }
    return names.sort();
  }) ?? [];
}
function assertName(name) {
  if (!NAME.test(name)) {
    throw new CLIError("USAGE_ERROR", `Replica names use letters, digits, '.', '_' and '-' (got ${JSON.stringify(name)}).`, ExitCode.USAGE_ERROR);
  }
  return name;
}
async function withReplicaRoot(profile, action, create = false) {
  const profileDirectory = profilePath(profile);
  const readRoot = async (directory, recheckProfile) => {
    if (create) {
      if (recheckProfile) await recheckProfile();
      await mkdir(join(directory, "replicas"), { mode: 448 }).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
    }
    return withPinnedLocalDirectory(
      profile,
      directory,
      "replicas",
      (root, _named, _identity, recheckRoot) => action(root, recheckRoot, recheckProfile)
    );
  };
  if (process.platform === "linux") return readRoot(profileDirectory);
  const checked = await withPinnedLocalDirectory(
    profile,
    dirname(profileDirectory),
    basename(profileDirectory),
    (directory, _named, _identity, recheckProfile) => readRoot(directory, recheckProfile)
  );
  if (checked === null) throw localPathChanged(profile);
  return checked;
}
async function withReplicaDirectory(profile, name, action, create = false) {
  assertName(name);
  const result = await withReplicaRoot(profile, async (root, recheckRoot, recheckProfile) => {
    if (create) {
      await recheckRoot();
      await mkdir(join(root, name), { mode: 448 }).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
    }
    const opened = await withPinnedLocalDirectory(
      profile,
      root,
      name,
      async (_directory, path, expectedDirectory, recheckChild) => {
        await recheckRoot();
        await recheckChild();
        const database = await lstat(join(_directory, "replica.db"), { bigint: true }).catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (database && (database.isSymbolicLink() || !database.isFile())) throw localPathChanged(profile);
        if (recheckProfile) {
          await recheckProfile();
          await recheckRoot();
          await recheckChild();
        }
        return action(path, expectedDirectory);
      }
    );
    if (opened === null) throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, `Replica "${name}" was not found.`);
    return opened;
  }, create);
  if (result === null) throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, `Profile "${profile}" has no replicas.`);
  return result;
}
async function existingReplicaName(profile, option) {
  if (option !== void 0) return assertName(option);
  const names = await replicaNames(profile);
  if (names.length === 1) return names[0];
  if (names.length === 0) {
    throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, `Profile "${profile}" has no replicas. Create one with: ${CLI_NAME} replica sync --prefix <prefix>`);
  }
  throw new CLIError("USAGE_ERROR", `Profile "${profile}" has several replicas (${names.join(", ")}); pass --replica <name>.`, ExitCode.USAGE_ERROR);
}
function profileGuard(profile) {
  return async (section) => {
    try {
      return await withProfileLock(profile, section, { requireProfile: true });
    } catch (error) {
      if (error instanceof ProfileDeletedError) {
        throw new ReplicaError(ReplicaErrorCode.NOT_FOUND, `Profile "${profile}" was deleted; its replicas are gone and nothing was written.`);
      }
      throw error;
    }
  };
}
async function withOpenReplica(profile, name, action, guard = profileGuard(profile)) {
  return withReplicaDirectory(profile, name, async (path, expectedDirectory) => {
    const store = await SqliteReplicaStore.open(path, { create: false, guard, expectedDirectory });
    try {
      return await action(store);
    } finally {
      await store.close();
    }
  });
}
function assertLegacyLogoutClear(dir) {
  try {
    assertProfileLogoutClear(dir);
  } catch {
    throw new CLIError(
      "REPLICA_GATED",
      "A logout is pending or its state cannot be checked for this profile.",
      ExitCode.PERMISSION_DENIED
    );
  }
}
async function withLegacyReplicaRead(profile, action) {
  await withProfileLock(profile, async () => {
    const dir = profilePath(profile);
    assertLegacyLogoutClear(dir);
    const session = await readSession(profile);
    let checkDelivery;
    if (typeof session?.ownerDid !== "string" || session.ownerDid.length === 0) {
      const noGate = async () => {
        if (await readGateSnapshot(dir) !== void 0) {
          throw new ReplicaError(ReplicaErrorCode.GATED, "The local replica needs an owner session.", { gate: "not_established" });
        }
      };
      await noGate();
      checkDelivery = async () => {
        assertLegacyLogoutClear(dir);
        await noGate();
        assertLegacyLogoutClear(dir);
      };
    } else {
      const stamp = await restoreSessionStamp(dir, session.ownerDid, session.replicaStamp);
      const snapshot = await readGateSnapshot(dir);
      if (snapshot === void 0) {
        throw new ReplicaError(ReplicaErrorCode.GATED, "The local replica gate is unavailable.", { gate: "gate_unavailable" });
      }
      const access = {
        stamp,
        incarnation: snapshot.incarnation,
        principalHash: await principalHashOf(snapshot.salt, session.ownerDid)
      };
      checkDelivery = async () => {
        assertLegacyLogoutClear(dir);
        await assertGateAccess(dir, access, snapshot.salt);
        assertLegacyLogoutClear(dir);
      };
    }
    await checkDelivery();
    await action(checkDelivery);
  }, { requireProfile: true });
}
async function createReplica(profile, config) {
  const guard = profileGuard(profile);
  return guard(() => withReplicaDirectory(profile, config.name, async (path, expectedDirectory) => {
    const store = await SqliteReplicaStore.open(path, { create: true, guard, expectedDirectory });
    try {
      if (await store.open() === null) await store.init(config);
      return store;
    } catch (error) {
      await store.close();
      throw error;
    }
  }, true));
}
async function storedGrants(profile) {
  const authorizations = [];
  const session = await readSession(profile).catch(() => null);
  const config = await ProfileManager.getProfile(profile).catch(() => null);
  if (typeof session?.delegationHeader?.Authorization === "string" && !ownerSessionLacksProof(session, config)) {
    authorizations.push(session.delegationHeader.Authorization);
  }
  const records = await readAdditionalDelegations(profile).catch(
    () => []
  );
  for (const record of records) {
    const authorization = record.delegation?.delegationHeader?.Authorization;
    if (typeof authorization === "string") authorizations.push(authorization);
  }
  const grants = [];
  const seen = /* @__PURE__ */ new Set();
  for (const authorization of authorizations) {
    let grant;
    try {
      grant = parseUcanGrant(authorization);
    } catch {
      continue;
    }
    if (seen.has(grant.cid)) continue;
    seen.add(grant.cid);
    grants.push(grant);
  }
  return grants;
}
function grantHint(space, prefix) {
  return [
    "A replica needs a device grant with get and sync on its prefix:",
    `  device: ${CLI_NAME} auth request --cap tinycloud.kv:${space}:${prefix}:get,list,metadata,sync --expiry 30d --emit req.json`,
    `  owner:  ${CLI_NAME} auth grant req.json > grant.json`,
    `  device: ${CLI_NAME} auth import grant.json`
  ].join("\n");
}
function resolveSpace(input, prefix, grants) {
  if (input?.startsWith("tinycloud:")) return input;
  const candidates = /* @__PURE__ */ new Set();
  for (const grant of grants) {
    for (const space of syncGrantSpaces(grant)) {
      if (input !== void 0 && !space.endsWith(`:${input}`)) continue;
      candidates.add(space);
    }
  }
  if (candidates.size === 1) return [...candidates][0];
  if (candidates.size === 0) {
    throw new ReplicaError(
      ReplicaErrorCode.GRANT_MISSING,
      input === void 0 ? `No imported grant carries tinycloud.kv/sync; pass --space with the full space id or import a device grant.` : `No imported grant carries tinycloud.kv/sync on a space named ${JSON.stringify(input)}; pass the full space id.`,
      { hint: grantHint(input ?? "<space>", prefix) }
    );
  }
  throw new CLIError(
    "USAGE_ERROR",
    `Several spaces have sync grants (${[...candidates].join(", ")}); pass --space with the full space id.`,
    ExitCode.USAGE_ERROR
  );
}
function chooseGrant(grants, deviceDid, space, prefix) {
  const now = Date.now();
  const usable = grants.filter((grant) => {
    try {
      assertGrantInstallable(grant, { deviceDid, space, prefix, now });
      return true;
    } catch {
      return false;
    }
  });
  usable.sort((a, b) => (b.expiresAt ?? Number.MAX_SAFE_INTEGER) - (a.expiresAt ?? Number.MAX_SAFE_INTEGER));
  const best = usable[0];
  if (best === void 0) {
    throw new ReplicaError(
      ReplicaErrorCode.GRANT_MISSING,
      `This device (${deviceDid}) holds no unexpired grant with tinycloud.kv/sync and tinycloud.kv/get on ${space}/kv/${prefix}.`,
      { hint: grantHint(space, prefix) }
    );
  }
  return best;
}
async function grantTransports(input) {
  const [{ KVService, ServiceContext }, wasm] = await Promise.all([import("@tinycloud/sdk-core"), import("@tinycloud/node-sdk-wasm")]);
  return (grant) => {
    const context = new ServiceContext({
      invoke: wasm.invoke,
      invokeAny: wasm.invokeAny,
      fetch: globalThis.fetch.bind(globalThis),
      hosts: [input.host]
    });
    const kv = new KVService({});
    kv.initialize(context);
    context.registerService("kv", kv);
    context.setSession({
      delegationHeader: { Authorization: new TextDecoder().decode(grant.bytes) },
      delegationCid: grant.cid,
      spaceId: input.space,
      verificationMethod: input.deviceDid,
      jwk: input.jwk
    });
    const client = kv;
    return kvSyncTransport(client);
  };
}
function syncOptionsDiffer(stored, requested) {
  if (requested.prefix !== void 0 && requested.prefix !== stored.prefix) return `prefix ${stored.prefix}`;
  if (requested.host !== void 0 && requested.host.replace(/\/+$/, "") !== stored.host) return `host ${stored.host}`;
  if (requested.space !== void 0 && requested.space !== stored.space && !stored.space.endsWith(`:${requested.space}`)) {
    return `space ${stored.space}`;
  }
  return void 0;
}
function describeStatus(status) {
  return [
    theme.heading(`Replica ${status.name}`),
    formatField("Source", `${status.source.host} ${status.source.space}/kv/${status.source.prefix}`),
    formatField("Node", status.source.nodeDid),
    formatField("Authority", `${status.authority.state}${status.authority.expiresAt ? ` (expires ${status.authority.expiresAt})` : ""}`),
    formatField("Retain until", status.authority.retainUntil),
    formatField("Coverage", status.coverage),
    formatField("Last sync", status.lastSyncAt),
    formatField("Keys", `${status.counts.keys} (${status.counts.contentMissing} content missing, ${status.counts.tombstones} deleted)`),
    formatField("Size", formatBytes(status.bytes)),
    formatField("Grant", status.device.delegationCid),
    formatField("Last error", status.lastError ? `${status.lastError.code}: ${status.lastError.message}` : null),
    formatField("Purge", status.purgePending ? `incomplete: content files remain; the next ${CLI_NAME} replica command retries` : null)
  ].join("\n");
}
async function writeFileAtomic(path, bytes) {
  const target = resolve(path);
  const temp = join(dirname(target), `.${basename(target)}.${randomBytes(6).toString("hex")}.tmp`);
  const handle = await open(temp, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY, 384);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => void 0);
    throw error;
  }
}
function jsonValue(bytes) {
  try {
    return { value: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf8" };
  } catch {
    return { value: Buffer.from(bytes).toString("base64"), encoding: "base64" };
  }
}
function replicaSecretsWarning(space, prefix, secretsAllowed) {
  if (!secretsAllowed || !requiresSecretsOptIn(space, prefix)) return void 0;
  return `This replica stores the ciphertext of every secret under "${prefix}". A tinycloud.encryption/decrypt grant covers the whole encryption network, not one secret (TC-755), so whoever holds decrypt can open every replicated secret.`;
}
function localFileId(value) {
  if (typeof value === "bigint") return value >= 0n ? value : null;
  return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
}
function sameLocalEntry(left, right) {
  const dev = localFileId(left.dev);
  const ino = localFileId(left.ino);
  return dev !== null && ino !== null && dev === localFileId(right.dev) && ino === localFileId(right.ino);
}
function localPathChanged(profile) {
  return new ProfileSymlinkError(profile, "its local replica files contain a symlink or changed while reading");
}
async function assertNamedLocalEntry(profile, path, expected, kind) {
  const current = await lstat(path, { bigint: true }).catch(() => null);
  if (!current || current.isSymbolicLink() || (kind === "directory" ? !current.isDirectory() : !current.isFile()) || !sameLocalEntry(expected, current)) throw localPathChanged(profile);
}
async function withPinnedLocalDirectory(profile, parent, name, action) {
  const path = join(parent, name);
  const before = await lstat(path, { bigint: true }).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!before) return null;
  if (before.isSymbolicLink() || !before.isDirectory()) throw localPathChanged(profile);
  const handle = await open(path, fsConstants.O_RDONLY | fsConstants.O_DIRECTORY | fsConstants.O_NOFOLLOW).catch((error) => {
    if (error.code === "ELOOP" || error.code === "ENOTDIR" || error.code === "ENOENT") throw localPathChanged(profile);
    throw error;
  });
  try {
    const opened = await handle.stat({ bigint: true });
    if (!opened.isDirectory() || !sameLocalEntry(before, opened)) throw localPathChanged(profile);
    const dev = localFileId(opened.dev);
    const ino = localFileId(opened.ino);
    if (dev === null || ino === null || dev > BigInt(Number.MAX_SAFE_INTEGER) || ino > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw localPathChanged(profile);
    }
    const pinned = process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : path;
    const recheck = () => assertNamedLocalEntry(profile, path, opened, "directory");
    const result = await action(pinned, path, { dev: Number(dev), ino: Number(ino) }, recheck);
    await recheck();
    return result;
  } finally {
    await handle.close();
  }
}
async function readReportFile(profile, parent, name) {
  const path = join(parent, name);
  const before = await lstat(path, { bigint: true }).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!before) return null;
  if (before.isSymbolicLink() || !before.isFile()) throw localPathChanged(profile);
  const handle = await open(path, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW).catch((error) => {
    if (error.code === "ELOOP" || error.code === "ENOTDIR" || error.code === "ENOENT") throw localPathChanged(profile);
    throw error;
  });
  try {
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile() || !sameLocalEntry(before, opened)) throw localPathChanged(profile);
    const data = await handle.readFile("utf8");
    await assertNamedLocalEntry(profile, path, opened, "file");
    return data;
  } finally {
    await handle.close();
  }
}
async function readReportJson(profile, parent, name) {
  const data = await readReportFile(profile, parent, name);
  if (data === null) return null;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}
async function readReplicationEvents(profile, root, sinceMs) {
  const events = [];
  for (const name of ["events.jsonl.1", "events.jsonl"]) {
    const data = await readReportFile(profile, root, name) ?? "";
    for (const line of data.split("\n")) {
      if (!line) continue;
      try {
        const event = JSON.parse(line);
        if (Number.isFinite(Date.parse(event.at)) && Date.parse(event.at) >= sinceMs) events.push(event);
      } catch {
      }
    }
  }
  return events;
}
async function replicationPartitions(profile, root) {
  const entries = await readdir(root, { withFileTypes: true });
  const partitions = [];
  for (const entry of entries) {
    if (!/^[a-z2-7]{26}$/.test(entry.name)) continue;
    if (entry.isSymbolicLink()) throw localPathChanged(profile);
    if (!entry.isDirectory()) continue;
    const partition = await withPinnedLocalDirectory(profile, root, entry.name, async (pinned) => {
      const identity = await readReportJson(profile, pinned, "identity.json");
      const pending = await readReportJson(profile, pinned, "pending.json");
      const pinnedCount = pending?.records?.filter((record) => record.state === "in_flight" || record.state === "ambiguous").length ?? 0;
      return {
        idHash: entry.name,
        host: typeof identity?.host === "string" ? identity.host : null,
        space: typeof identity?.space === "string" ? identity.space : null,
        pinned: pinnedCount
      };
    });
    if (!partition) throw localPathChanged(profile);
    partitions.push(partition);
  }
  return partitions.sort((left, right) => left.idHash.localeCompare(right.idHash));
}
function runReplicaReport(options, cmd) {
  return run(async () => {
    const profile = await profileName(cmd);
    if (options.purge) {
      throw new CLIError("REPORT_READ_ONLY", `Replica report is read-only. To remove a named local replica, run ${CLI_NAME} replica reset --replica <name> --purge; flag-owned purge has no equivalent yet (TC-1309).`, ExitCode.USAGE_ERROR);
    }
    if (options.clearPending) {
      throw new CLIError("REPORT_READ_ONLY", "Clearing pending replica writes has no equivalent yet; see TC-1309 for a safe replacement command.", ExitCode.USAGE_ERROR);
    }
    let durationMs;
    try {
      durationMs = parseDuration(options.since);
    } catch (error) {
      throw new CLIError("USAGE_ERROR", error instanceof Error ? error.message : String(error), ExitCode.USAGE_ERROR);
    }
    const report = await withPinnedProfileDirectory(profile, async (directory) => {
      if (directory === null) throw new CLIError("PROFILE_NOT_FOUND", `Profile "${profile}" does not exist.`, ExitCode.ERROR);
      const readPersistedReport = async (root) => {
        await replicaNames(profile);
        const sinceMs = Date.now() - durationMs;
        const persisted = await withPinnedLocalDirectory(profile, root, "replication", async (directory2) => ({
          events: await readReplicationEvents(profile, directory2, sinceMs),
          partitions: await replicationPartitions(profile, directory2)
        }));
        return createReplicationReport(options.since, persisted?.events ?? [], persisted?.partitions ?? []);
      };
      if (process.platform === "linux") return readPersistedReport(directory);
      const checked = await withPinnedLocalDirectory(profile, dirname(directory), basename(directory), readPersistedReport);
      if (checked === null) throw localPathChanged(profile);
      return checked;
    });
    if (shouldOutputJson()) outputJson(report);
    else process.stdout.write(`${renderReplicationReport(report)}
`);
  }, false);
}
function runReplicaSync(options, cmd) {
  return run(async () => {
    const profile = await profileName(cmd);
    if (options.prefix !== void 0) {
      try {
        assertFolderPrefix2(options.prefix);
      } catch (error) {
        throw new CLIError("INVALID_REPLICATION_PREFIX", error instanceof Error ? error.message : String(error), ExitCode.USAGE_ERROR);
      }
    }
    await withPinnedProfileDirectory(profile, async (directory) => {
      if (directory === null) throw new CLIError("PROFILE_NOT_FOUND", `Profile "${profile}" does not exist.`, ExitCode.ERROR);
      const globals = cmd.optsWithGlobals();
      const config = await ProfileManager.getProfile(profile);
      const deviceDid = config.sessionDid ?? config.did;
      const jwk = await ProfileManager.getKey(profile);
      if (jwk === null) {
        throw new CLIError("AUTH_REQUIRED", `Profile "${profile}" has no device key.`, ExitCode.AUTH_REQUIRED);
      }
      if (options.limit !== void 0 && (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 1e3)) {
        throw new CLIError("USAGE_ERROR", "--limit must be an integer from 1 through 1000.", ExitCode.USAGE_ERROR);
      }
      const existing = await replicaNames(profile);
      const name = options.replica !== void 0 ? assertName(options.replica) : options.prefix !== void 0 ? assertName(options.prefix.replace(/\/+$/, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "") || "default") : await existingReplicaName(profile, void 0);
      const grants = await storedGrants(profile);
      const initialConfig = existing.includes(name) ? null : (() => {
        const prefix = options.prefix;
        if (prefix === void 0) {
          throw new CLIError("USAGE_ERROR", "The first sync of a replica needs --prefix (and a device grant covering it).", ExitCode.USAGE_ERROR);
        }
        const space = resolveSpace(options.space, prefix, grants);
        if (requiresSecretsOptIn(space, prefix) && options.allowSecrets !== true) {
          throw new ReplicaError(
            ReplicaErrorCode.SECRETS_OPT_IN_REQUIRED,
            `Replicating ${space}/kv/${prefix} copies encrypted secret material to this disk; pass --allow-secrets to opt in.`
          );
        }
        const host = (globals.host ?? process.env.TC_HOST ?? config.host)?.replace(/\/+$/, "");
        if (!host) throw new CLIError("USAGE_ERROR", "Pass --host: the profile has no host to pin.", ExitCode.USAGE_ERROR);
        chooseGrant(grants, deviceDid, space, prefix);
        return {
          name,
          replicaId: randomBytes(16).toString("hex"),
          host,
          space,
          prefix,
          deviceDid,
          allowSecrets: options.allowSecrets === true,
          localReadPolicy: "whileGrantValid",
          retentionGrantCid: null
        };
      })();
      const { replica, report, status, warning } = await withReplicaDirectory(profile, name, async (path, expectedDirectory) => {
        const store = await SqliteReplicaStore.open(path, {
          create: initialConfig !== null,
          guard: profileGuard(profile),
          expectedDirectory
        });
        try {
          if (initialConfig !== null && await store.open() === null) await store.init(initialConfig);
          const state = await store.open();
          if (initialConfig === null) {
            const differs = syncOptionsDiffer(state.config, {
              ...options.space === void 0 ? {} : { space: options.space },
              ...options.prefix === void 0 ? {} : { prefix: options.prefix },
              ...globals.host === void 0 ? {} : { host: globals.host }
            });
            if (differs !== void 0) {
              throw new ReplicaError(
                ReplicaErrorCode.CONFIG_MISMATCH,
                `Replica ${name} already follows ${differs}. Use another --replica name, or ${CLI_NAME} replica reset --replica ${name} --purge first.`
              );
            }
          }
          const { space, prefix, host } = state.config;
          if (requiresSecretsOptIn(space, prefix) && !state.config.allowSecrets && options.allowSecrets !== true) {
            throw new ReplicaError(ReplicaErrorCode.SECRETS_OPT_IN_REQUIRED, `Replicating ${space}/kv/${prefix} needs --allow-secrets.`);
          }
          let grant;
          try {
            grant = chooseGrant(grants, state.config.deviceDid, space, prefix);
          } catch (error) {
            if (!isReplicaError(error, ReplicaErrorCode.GRANT_MISSING) || (state.grant ?? state.pendingGrant) === null) throw error;
          }
          if (grant !== void 0) await store.installGrant(grant);
          if (options.retentionGrant !== void 0 && options.retentionGrant !== state.config.retentionGrantCid) {
            await store.setRetentionGrant(options.retentionGrant === "" ? null : options.retentionGrant);
          }
          const current = await store.open();
          const transportFor = await grantTransports({ host, space, deviceDid: current.config.deviceDid, jwk });
          const warning2 = replicaSecretsWarning(space, prefix, options.allowSecrets === true || state.config.allowSecrets);
          const report2 = await new Replica({ store, transportFor }).sync(options.limit === void 0 ? {} : { limit: options.limit });
          const status2 = await store.status();
          return { replica: current.config.name, report: report2, status: status2, warning: warning2 };
        } finally {
          await store.close();
        }
      }, initialConfig !== null);
      if (warning !== void 0) process.stderr.write(`Warning: ${warning}
`);
      if (shouldOutputJson()) {
        outputJson({ replica, sync: report, status, ...warning === void 0 ? {} : { warning } });
      } else {
        process.stdout.write(
          `${theme.success("\u2713")} Synced ${report.changes} change(s) in ${report.pages} page(s), fetched ${report.fetched} value(s).
${describeStatus(status)}
`
        );
      }
    });
  });
}
function runReplicaGet(key, options, cmd) {
  return run(async () => {
    const profile = await profileName(cmd);
    await withLegacyReplicaRead(profile, async (checkDelivery) => {
      const result = await withOpenReplica(
        profile,
        await existingReplicaName(profile, options.replica),
        (store) => new Replica({ store }).get(key, { verify: options.verify !== false })
      );
      await checkDelivery();
      if (result.status !== "present") {
        const failure = READ_FAILURE[result.status];
        throw new CLIError(failure.code, `Key ${JSON.stringify(key)} ${failure.what}.`, failure.exit);
      }
      if (options.output) {
        await writeFileAtomic(options.output, result.value);
        outputJson({ key, written: options.output, etag: result.etag, meta: result.meta });
        return;
      }
      if (options.raw) {
        process.stdout.write(result.value);
        return;
      }
      if (shouldOutputJson()) {
        outputJson({ key, status: result.status, ...jsonValue(result.value), etag: result.etag, metadata: result.metadata, meta: result.meta });
        return;
      }
      process.stdout.write(result.value);
      process.stdout.write("\n");
    });
  });
}
function runReplicaList(prefix, options, cmd) {
  return run(async () => {
    if (options.limit !== void 0 && (!Number.isInteger(options.limit) || options.limit < 1)) {
      throw new CLIError("USAGE_ERROR", "--limit must be a positive integer.", ExitCode.USAGE_ERROR);
    }
    const profile = await profileName(cmd);
    await withLegacyReplicaRead(profile, async (checkDelivery) => {
      const { entries, meta } = await withOpenReplica(
        profile,
        await existingReplicaName(profile, options.replica),
        (store) => new Replica({ store }).list({
          ...prefix === void 0 ? {} : { prefix },
          ...options.after === void 0 ? {} : { after: options.after },
          ...options.limit === void 0 ? {} : { limit: options.limit }
        })
      );
      await checkDelivery();
      if (shouldOutputJson()) {
        outputJson({ keys: entries, count: entries.length, prefix: prefix ?? null, meta });
      } else if (entries.length === 0) {
        process.stdout.write(theme.muted("No keys.") + "\n");
      } else {
        process.stdout.write(
          formatTable(
            ["Key", "Content"],
            entries.map((entry) => [entry.key, entry.content ? "local" : "missing"])
          ) + "\n"
        );
      }
    });
  });
}
function runReplicaStatus(options, cmd) {
  return run(async () => {
    const profile = await profileName(cmd);
    await withLegacyReplicaRead(profile, async (checkDelivery) => {
      const names = options.replica === void 0 ? await replicaNames(profile) : [assertName(options.replica)];
      const statuses = [];
      for (const name of names) {
        statuses.push(await withOpenReplica(profile, name, (store) => new Replica({ store }).status()));
      }
      await checkDelivery();
      if (shouldOutputJson()) {
        outputJson(options.replica === void 0 ? { replicas: statuses } : statuses[0]);
      } else if (statuses.length === 0) {
        process.stdout.write(theme.muted(`Profile "${profile}" has no replicas.`) + "\n");
      } else {
        process.stdout.write(statuses.map(describeStatus).join("\n\n") + "\n");
      }
    });
  });
}
function runReplicaReset(options, cmd) {
  return run(async () => {
    const profile = await profileName(cmd);
    await withProfileLock(profile, async () => {
      const name = await existingReplicaName(profile, options.replica);
      if (options.purge) {
        await withPinnedReplicaForReset(profile, name, async (path, recheck, expectedDirectory) => {
          const profileLock = profileGuard(profile);
          const safeGuard = (section) => profileLock(async () => {
            await recheck();
            return section();
          });
          const store = await SqliteReplicaStore.open(path, { create: false, guard: safeGuard, expectedDirectory });
          try {
            await recheck();
            const lease = await store.acquireSyncLease(6e4);
            if (lease === null) throw new ReplicaError(ReplicaErrorCode.BUSY, "Another process is syncing this replica.");
            await recheck();
            await store.destroy(lease);
          } finally {
            await store.close();
          }
        });
      } else {
        await withOpenReplica(profile, name, (store) => new Replica({ store }).reset("manual"));
      }
      outputJson({ replica: name, reset: true, purged: options.purge === true });
    }, { requireProfile: true });
  });
}
export {
  createReplica,
  profileGuard,
  registerReplicaCommand,
  replicaSecretsWarning,
  runReplicaGet,
  runReplicaList,
  runReplicaReport,
  runReplicaReset,
  runReplicaStatus,
  runReplicaSync
};
//# sourceMappingURL=replica-IT4S5EQX.js.map