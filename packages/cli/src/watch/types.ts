import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";

export const WATCH_SOURCES = ["feed", "courier", "auth"] as const;
export type WatchSourceName = (typeof WATCH_SOURCES)[number];

export type WatchEventType =
  | "feed.response"
  | "feed.card_md_changed"
  | "courier.message"
  | "courier.approval"
  | "courier.notice"
  | "auth.session_expiring"
  | "auth.session_expired"
  | "auth.delegation_expiring"
  | "auth.delegation_expired";

export interface WatchEventEnvelope<TData extends Record<string, unknown> = Record<string, unknown>> {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly source: WatchSourceName;
  readonly type: WatchEventType;
  readonly occurredAt: string;
  readonly profile: string;
  readonly data: TData;
}

export interface WatchSourceEventInput<TData extends Record<string, unknown> = Record<string, unknown>> {
  readonly id: string;
  readonly type: WatchEventType;
  readonly occurredAt?: string;
  readonly thresholdBucket?: string;
  readonly data: TData;
}

export type WatchDeliveryState = "delivered" | "unconfirmed" | "already_handled";

export interface WatchSourcePreflight {
  readonly configured: boolean;
  readonly reason?: string;
  readonly summary?: string;
}

export interface WatchSourceRunContext {
  readonly profile: string;
  readonly recipient: string;
  readonly once: boolean;
  readonly signal: AbortSignal;
  readonly emit: (event: WatchSourceEventInput) => Promise<WatchDeliveryState>;
  readonly onWarning: (line: string) => void;
}

export interface WatchSource {
  readonly name: WatchSourceName;
  preflight(): Promise<WatchSourcePreflight>;
  start(ctx: WatchSourceRunContext): Promise<void>;
}

const VALID_SOURCES = new Set<string>(WATCH_SOURCES);

/** Parse a comma-separated `--sources` option into deduplicated canonical source names. */
export function parseWatchSources(raw: string): WatchSourceName[] {
  const parts = raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    throw new CLIError(
      "INVALID_INPUT",
      `--sources must include at least one of: ${WATCH_SOURCES.join(", ")}`,
      ExitCode.USAGE_ERROR,
    );
  }
  const seen = new Set<WatchSourceName>();
  const out: WatchSourceName[] = [];
  for (const part of parts) {
    if (!VALID_SOURCES.has(part)) {
      throw new CLIError(
        "INVALID_INPUT",
        `Unknown watch source "${part}". Supported sources: ${WATCH_SOURCES.join(", ")}`,
        ExitCode.USAGE_ERROR,
      );
    }
    const name = part as WatchSourceName;
    if (!seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

/**
 * Construct a v1 WatchEventEnvelope with producer-stamped top-level `source`
 * so source payload data can never spoof or overwrite `schemaVersion`, `source`, or `profile`.
 */
export function makeWatchEnvelope<TData extends Record<string, unknown>>(params: {
  readonly source: WatchSourceName;
  readonly profile: string;
  readonly event: WatchSourceEventInput<TData>;
  readonly now?: () => Date;
}): WatchEventEnvelope<TData> {
  const now = params.now ?? (() => new Date());
  const occurredAt = params.event.occurredAt && params.event.occurredAt.trim().length > 0
    ? params.event.occurredAt
    : now().toISOString();
  return {
    schemaVersion: 1,
    id: params.event.id,
    source: params.source,
    type: params.event.type,
    occurredAt,
    profile: params.profile,
    data: params.event.data,
  };
}
