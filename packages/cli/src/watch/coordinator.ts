import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { safeInline } from "../output/safe-text.js";
import type { WatchSinkDeliver } from "./delivery.js";
import type { WatchLedger } from "./ledger.js";
import {
  makeWatchEnvelope,
  type WatchDeliveryState,
  type WatchSource,
  type WatchSourceEventInput,
  type WatchSourceName,
} from "./types.js";

export interface ResolveActiveSourcesOptions {
  readonly sources: readonly WatchSource[];
  readonly requested?: readonly WatchSourceName[];
}

export interface ResolvedWatchSources {
  readonly active: readonly WatchSource[];
  readonly summaries: readonly string[];
}

/**
 * Preflight candidate sources:
 * - When `requested` is provided, every requested source MUST be configured or fail fast with `INVALID_INPUT`.
 * - When `requested` is omitted, auto-include every configured source.
 */
export async function resolveActiveWatchSources(
  options: ResolveActiveSourcesOptions,
): Promise<ResolvedWatchSources> {
  const byName = new Map<WatchSourceName, WatchSource>();
  for (const source of options.sources) {
    byName.set(source.name, source);
  }

  const ordered = options.requested
    ? options.requested.map((name) => {
        const found = byName.get(name);
        if (!found) {
          throw new CLIError("INVALID_INPUT", `Unknown watch source "${name}"`, ExitCode.USAGE_ERROR);
        }
        return found;
      })
    : [...options.sources];

  const active: WatchSource[] = [];
  const summaries: string[] = [];
  const unconfiguredReasons: string[] = [];

  for (const source of ordered) {
    const check = await source.preflight();
    if (check.configured) {
      active.push(source);
      summaries.push(check.summary ?? source.name);
    } else if (options.requested !== undefined) {
      throw new CLIError(
        "INVALID_INPUT",
        check.reason ?? `Requested watch source "${source.name}" is not configured.`,
        ExitCode.USAGE_ERROR,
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
      ExitCode.USAGE_ERROR,
    );
  }

  return { active, summaries };
}

export interface RunWatchCoordinatorOptions {
  readonly profile: string;
  readonly recipient: string;
  readonly sources: readonly WatchSource[];
  readonly requestedSources?: readonly WatchSourceName[];
  readonly ledger: WatchLedger;
  readonly sink: WatchSinkDeliver;
  readonly once: boolean;
  readonly signal: AbortSignal;
  /**
   * Stop every source after this many ms and return without error. Deliveries
   * already handed to the sink keep the caller's `signal` and finish.
   */
  readonly timeoutMs?: number;
  readonly onWarning?: (line: string) => void;
  readonly now?: () => Date;
}

/**
 * Coordinate isolated watch sources, stamp non-spoofable v1 envelopes, deduplicate
 * through the durable `0600` SQLite ledger, and isolate per-source failures.
 */
export async function runWatchCoordinator(options: RunWatchCoordinatorOptions): Promise<{
  readonly sources: readonly WatchSourceName[];
}> {
  const warn = options.onWarning ?? ((line: string) => { process.stderr.write(`${line}\n`); });
  const now = options.now ?? (() => new Date());

  const { active, summaries } = await resolveActiveWatchSources({
    sources: options.sources,
    requested: options.requestedSources,
  });

  warn(`Watching sources: ${summaries.join(", ")}`);

  // Events this run handed to the sink that did not confirm (never retried).
  let unconfirmedCount = 0;

  const emitForSource = (sourceName: WatchSourceName) => async (
    event: WatchSourceEventInput,
  ): Promise<WatchDeliveryState> => {
    const envelope = makeWatchEnvelope({
      source: sourceName,
      profile: options.profile,
      event,
      now,
    });
    const preparedState = options.ledger.prepareEvent({
      recipient: options.recipient,
      eventId: envelope.id,
      source: sourceName,
      type: envelope.type,
      thresholdBucket: event.thresholdBucket,
      nowIso: envelope.occurredAt,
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
      unconfirmedCount += 1;
      return "unconfirmed";
    } catch {
      unconfirmedCount += 1;
      return "unconfirmed";
    }
  };

  let failures = 0;
  let lastError: unknown;

  // A zero timeout means one full catch-up pass across sources, like `--once`, rather
  // than stopping sources before their async setup has run.
  const immediatePass = options.timeoutMs === 0;
  const effectiveOnce = options.once || immediatePass;

  // Sources stop on the caller's signal or the bounded timeout; the sink keeps the caller's signal.
  const sourcesStop = new AbortController();
  const stopSources = () => sourcesStop.abort();
  options.signal.addEventListener("abort", stopSources, { once: true });
  if (options.signal.aborted) stopSources();
  const timeout = !immediatePass && options.timeoutMs !== undefined
    ? setTimeout(stopSources, options.timeoutMs)
    : undefined;
  timeout?.unref?.();

  try {
    await Promise.all(
      active.map(async (source) => {
        try {
          await source.start({
            profile: options.profile,
            recipient: options.recipient,
            once: effectiveOnce,
            signal: sourcesStop.signal,
            emit: emitForSource(source.name),
            onWarning: warn,
          });
        } catch (error) {
          if (sourcesStop.signal.aborted) return;
          failures += 1;
          lastError = error;
          const code = typeof error === "object" && error !== null && "code" in error
            ? safeInline(String((error as { code?: unknown }).code))
            : "error";
          // Fail closed for this source alone without crashing sibling sources or leaking secrets.
          warn(`watch [${source.name}]: stopped (${code})`);
        }
      }),
    );
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
    options.signal.removeEventListener("abort", stopSources);
  }

  if (!options.signal.aborted && failures === active.length && lastError !== undefined) {
    throw lastError;
  }
  if (!options.signal.aborted && effectiveOnce && unconfirmedCount > 0) {
    throw new CLIError(
      "DELIVERY_UNCONFIRMED",
      `Watch delivery unconfirmed for ${unconfirmedCount} event(s); marked unconfirmed in the watch ledger and will not be automatically retried.`,
      ExitCode.ERROR,
    );
  }

  return { sources: active.map((source) => source.name) };
}
