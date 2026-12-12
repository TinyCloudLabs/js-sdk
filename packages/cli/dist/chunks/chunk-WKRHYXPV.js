import {
  assertFolderPrefix2
} from "./chunk-DKEVHDDS.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode
} from "./chunk-QMWSDNPC.js";

// src/lib/replication-config.ts
import { join as join2 } from "path";
import { CLI_NAME as CLI_NAME2 } from "@tinycloud/operations/cli-name";
import { profilePath, withProfileLock } from "@tinycloud/operations/state";
import { REPLICA_LOGOUT_PENDING_FILE, sqliteReplicaStorage } from "@tinycloud/node-sdk";

// src/lib/replication-log.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { appendFileSync, chmodSync, mkdirSync, renameSync, statSync, writeFileSync } from "fs";
import { dirname, join } from "path";
var MAX_LOG_BYTES = 5 * 1024 * 1024;
var LOG_MODE = 384;
var DIR_MODE = 448;
var LOG_FILE = "events.jsonl";
var ROTATED_LOG_FILE = "events.jsonl.1";
var REPLICATION_DIAGNOSTIC_FILES = [LOG_FILE, ROTATED_LOG_FILE];
function appendReplicationEvent(root, event) {
  mkdirSync(root, { recursive: true, mode: DIR_MODE });
  chmodSync(root, DIR_MODE);
  const path = join(root, LOG_FILE);
  let size = 0;
  try {
    size = statSync(path).size;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const line = `${JSON.stringify(event)}
`;
  if (size + Buffer.byteLength(line) > MAX_LOG_BYTES) {
    const rotated = join(root, ROTATED_LOG_FILE);
    try {
      renameSync(path, rotated);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    writeFileSync(path, line, { mode: LOG_MODE });
  } else {
    appendFileSync(path, line, { mode: LOG_MODE });
  }
  chmodSync(path, LOG_MODE);
}
function replicationLogPath(profileRoot) {
  return join(profileRoot, "replication", LOG_FILE);
}
function createReplicationEventSink(profileRoot, options) {
  const pinnedNotices = /* @__PURE__ */ new Set();
  const missingGrantWarnings = /* @__PURE__ */ new Set();
  return (event) => {
    appendProfileReplicationEvent(profileRoot, event);
    if (event.type === "replication.state" && event.state === "grant_missing") {
      const prefix = event.replica ?? event.space ?? "configured prefix";
      const key = `${event.space ?? ""}\0${event.replica ?? ""}`;
      if (!missingGrantWarnings.has(key)) {
        missingGrantWarnings.add(key);
        process.stderr.write(`[replication] Warning: no usable kv/get+sync grant for ${prefix}; reads use the network (${event.code ?? "grant_missing"}).
`);
      }
    }
    if (options.debug) {
      if (event.type === "replication.read") {
        const detail = event.source === "replica" ? "replica hit" : `${event.source} ${event.reason}`;
        const syncStatus = event.syncedBeforeRead === void 0 ? "" : ` syncedBeforeRead:${event.syncedBeforeRead}`;
        const syncError = event.syncError === void 0 ? "" : ` syncError:${event.syncError}`;
        process.stderr.write(`[replication] ${event.op} ${event.key} \u2190 ${detail} ${event.latencyMs}ms${syncStatus}${syncError}${event.stalenessMs === null ? "" : ` (synced ${Math.round(event.stalenessMs / 1e3)}s ago)`}
`);
      } else if (event.type === "replication.write") {
        process.stderr.write(`[replication] ${event.op} ${event.keys.join(",")} ${event.outcome}${event.code ? ` ${event.code}` : ""}
`);
      } else if (event.type === "replication.sync") {
        const pending = event.pendingCleared === void 0 ? "" : ` pendingCleared:${event.pendingCleared}`;
        const origin = event.origin === void 0 ? "" : ` origin:${event.origin}`;
        process.stderr.write(`[replication] sync ${event.replica} ${event.outcome}${event.code ? ` ${event.code}` : ""}${pending}${origin}
`);
      } else if (event.type === "replication.grant") {
        process.stderr.write(`[replication] grant ${event.replicaId} ${event.action}${event.code ? ` ${event.code}` : ""}${event.effectiveExpiresAt ? ` effectiveExpiresAt:${event.effectiveExpiresAt}` : ""}
`);
      } else if (event.type === "replication.lifecycle") {
        process.stderr.write(`[replication] lifecycle ${event.action}${event.reason ? ` ${event.reason}` : ""}${event.gate ? ` gate:${event.gate}` : ""}${event.code ? ` ${event.code}` : ""}${event.remaining === void 0 ? "" : ` remaining:${event.remaining}`}
`);
      }
    }
    if (event.type === "replication.read" && (event.pendingState === "in_flight" || event.pendingState === "ambiguous") && !options.quiet && !pinnedNotices.has(event.key)) {
      pinnedNotices.add(event.key);
      process.stderr.write(`[replication] ${event.key} reads from the network: an earlier write's outcome is unknown (${event.pendingState}${event.code ? `, ${event.code}` : ""}). Review: ${CLI_NAME} replica report
`);
    }
  };
}
function appendProfileReplicationEvent(profileRoot, event) {
  appendReplicationEvent(dirname(replicationLogPath(profileRoot)), event);
}

// src/lib/replication-config.ts
import { DEFAULT_GRANT_TTL_MS, MAX_GRANT_TTL_MS } from "@tinycloud/sdk-services/kv/replication/contractConstants";
function readPositiveIntegerEnv(name, max) {
  const raw = process.env[name];
  if (raw === void 0) return void 0;
  const value = /^[1-9][0-9]*$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isSafeInteger(value) || value > max) {
    throw new CLIError(
      "INVALID_REPLICATION_ENV",
      `${name} must be a positive integer no greater than ${max}, got ${JSON.stringify(raw)}`,
      ExitCode.USAGE_ERROR
    );
  }
  return value;
}
function createCliReplicationConfig(profile, settings, output, enabled) {
  if (!enabled || !settings || settings.prefixes.length === 0) return void 0;
  for (const prefix of settings.prefixes) {
    try {
      assertFolderPrefix2(prefix);
    } catch (error) {
      const trimmed = prefix.replace(/^\/+/, "").replace(/\/+$/, "");
      const replacement = trimmed.length > 0 && !trimmed.includes("//") ? `${trimmed}/` : "/";
      throw new CLIError(
        "INVALID_REPLICATION_PREFIX",
        error instanceof Error ? error.message : String(error),
        ExitCode.USAGE_ERROR,
        { hint: `Replace the saved replication prefix with \`${CLI_NAME2} auth login --replication-prefix ${replacement}\`; purging a replica alone does not change this profile setting.` }
      );
    }
  }
  const root = profilePath(profile);
  return {
    enabled: true,
    prefixes: settings.prefixes,
    allowSecrets: settings.allowSecrets === true,
    mode: "foreground",
    verify: process.env.TC_REPLICATION_VERIFY === "1",
    maxStalenessMs: Number(process.env.TC_REPLICATION_MAX_STALENESS_MS ?? 6e4),
    staleSyncTimeoutMs: Number(process.env.TC_REPLICATION_SYNC_TIMEOUT_MS ?? 1e4),
    grantTtlMs: readPositiveIntegerEnv("TC_REPLICATION_GRANT_TTL_MS", MAX_GRANT_TTL_MS) ?? DEFAULT_GRANT_TTL_MS,
    maxBytes: readPositiveIntegerEnv("TC_REPLICATION_MAX_BYTES", Number.MAX_SAFE_INTEGER),
    storage: sqliteReplicaStorage({
      dir: join2(root, "replication"),
      logoutPendingFile: join2(root, REPLICA_LOGOUT_PENDING_FILE),
      diagnosticFiles: REPLICATION_DIAGNOSTIC_FILES,
      guard: (section) => withProfileLock(profile, section, { requireProfile: true, timeoutMs: 35e3 })
    }),
    onEvent: createReplicationEventSink(root, output)
  };
}

export {
  REPLICATION_DIAGNOSTIC_FILES,
  createCliReplicationConfig
};
//# sourceMappingURL=chunk-WKRHYXPV.js.map