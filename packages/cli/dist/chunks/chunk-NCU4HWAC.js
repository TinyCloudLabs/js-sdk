import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode
} from "./chunk-QMWSDNPC.js";

// src/watch/types.ts
var WATCH_SOURCES = ["feed", "courier", "auth"];
var VALID_SOURCES = new Set(WATCH_SOURCES);
function parseWatchSources(raw) {
  const parts = raw.split(",").map((part) => part.trim().toLowerCase()).filter((part) => part.length > 0);
  if (parts.length === 0) {
    throw new CLIError(
      "INVALID_INPUT",
      `--sources must include at least one of: ${WATCH_SOURCES.join(", ")}`,
      ExitCode.USAGE_ERROR
    );
  }
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const part of parts) {
    if (!VALID_SOURCES.has(part)) {
      throw new CLIError(
        "INVALID_INPUT",
        `Unknown watch source "${part}". Supported sources: ${WATCH_SOURCES.join(", ")}`,
        ExitCode.USAGE_ERROR
      );
    }
    const name = part;
    if (!seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}
function makeWatchEnvelope(params) {
  const now = params.now ?? (() => /* @__PURE__ */ new Date());
  const occurredAt = params.event.occurredAt && params.event.occurredAt.trim().length > 0 ? params.event.occurredAt : now().toISOString();
  return {
    schemaVersion: 1,
    id: params.event.id,
    source: params.source,
    type: params.event.type,
    occurredAt,
    profile: params.profile,
    data: params.event.data
  };
}

export {
  WATCH_SOURCES,
  parseWatchSources,
  makeWatchEnvelope
};
//# sourceMappingURL=chunk-NCU4HWAC.js.map