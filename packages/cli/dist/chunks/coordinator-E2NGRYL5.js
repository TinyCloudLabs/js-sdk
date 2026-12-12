import {
  makeWatchEnvelope
} from "./chunk-NCU4HWAC.js";
import {
  CLIError
} from "./chunk-CGKZ3QXJ.js";
import {
  ExitCode,
  safeInline
} from "./chunk-QMWSDNPC.js";
import "./chunk-W7NC74ZX.js";

// src/watch/coordinator.ts
async function resolveActiveWatchSources(options) {
  const byName = /* @__PURE__ */ new Map();
  for (const source of options.sources) {
    byName.set(source.name, source);
  }
  const ordered = options.requested ? options.requested.map((name) => {
    const found = byName.get(name);
    if (!found) {
      throw new CLIError("INVALID_INPUT", `Unknown watch source "${name}"`, ExitCode.USAGE_ERROR);
    }
    return found;
  }) : [...options.sources];
  const active = [];
  const summaries = [];
  const unconfiguredReasons = [];
  for (const source of ordered) {
    const check = await source.preflight();
    if (check.configured) {
      active.push(source);
      summaries.push(check.summary ?? source.name);
    } else if (options.requested !== void 0) {
      throw new CLIError(
        "INVALID_INPUT",
        check.reason ?? `Requested watch source "${source.name}" is not configured.`,
        ExitCode.USAGE_ERROR
      );
    } else if (check.reason) {
      unconfiguredReasons.push(`${source.name}: ${check.reason}`);
    }
  }
  if (active.length === 0) {
    const details = unconfiguredReasons.length > 0 ? ` (${unconfiguredReasons.join("; ")})` : "";
    throw new CLIError(
      "INVALID_INPUT",
      `No configured watch sources found for this profile${details}`,
      ExitCode.USAGE_ERROR
    );
  }
  return { active, summaries };
}
async function runWatchCoordinator(options) {
  const warn = options.onWarning ?? ((line) => {
    process.stderr.write(`${line}
`);
  });
  const now = options.now ?? (() => /* @__PURE__ */ new Date());
  const { active, summaries } = await resolveActiveWatchSources({
    sources: options.sources,
    requested: options.requestedSources
  });
  warn(`Watching sources: ${summaries.join(", ")}`);
  const emitForSource = (sourceName) => async (event) => {
    const envelope = makeWatchEnvelope({
      source: sourceName,
      profile: options.profile,
      event,
      now
    });
    const preparedState = options.ledger.prepareEvent({
      recipient: options.recipient,
      eventId: envelope.id,
      source: sourceName,
      type: envelope.type,
      thresholdBucket: event.thresholdBucket,
      nowIso: envelope.occurredAt
    });
    if (preparedState !== "prepared") {
      return "already_handled";
    }
    if (!options.ledger.claimEvent(options.recipient, envelope.id)) {
      return "already_handled";
    }
    try {
      const result = await options.sink(envelope, options.signal);
      if (result === "delivered") {
        options.ledger.markDelivered(options.recipient, envelope.id, now().toISOString());
        return "delivered";
      }
      return "unconfirmed";
    } catch {
      return "unconfirmed";
    }
  };
  let failures = 0;
  let lastError;
  await Promise.all(
    active.map(async (source) => {
      try {
        await source.start({
          profile: options.profile,
          recipient: options.recipient,
          once: options.once,
          signal: options.signal,
          emit: emitForSource(source.name),
          onWarning: warn
        });
      } catch (error) {
        if (options.signal.aborted) return;
        failures += 1;
        lastError = error;
        const code = typeof error === "object" && error !== null && "code" in error ? safeInline(String(error.code)) : "error";
        warn(`watch [${source.name}]: stopped (${code})`);
      }
    })
  );
  if (!options.signal.aborted && failures === active.length && lastError !== void 0) {
    throw lastError;
  }
  return { sources: active.map((source) => source.name) };
}
export {
  resolveActiveWatchSources,
  runWatchCoordinator
};
//# sourceMappingURL=coordinator-E2NGRYL5.js.map