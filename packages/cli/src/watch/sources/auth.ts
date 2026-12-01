import { createHash } from "node:crypto";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { liveStoredLease } from "@tinycloud/operations/profile";
import { signedCompactUcanExpiry } from "@tinycloud/node-sdk";
import { publishFeedCard, type FeedCard, type FeedDatabase } from "@tinycloud/sdk-services/feed";
import { ProfileManager } from "../../config/profiles.js";
import { loadAdditionalDelegations } from "../../lib/permissions.js";
import { safeInline } from "../../output/safe-text.js";
import type { WatchLedger } from "../ledger.js";
import type { WatchSource, WatchSourceRunContext } from "../types.js";

export const DEFAULT_AUTH_POLL_MS = 15 * 60_000;
export const AUTH_SOON_MS = 24 * 3600 * 1000;
export const AUTH_URGENT_MS = 2 * 3600 * 1000;

export type AuthExpiryBucket = "expiring_soon" | "expiring_urgent" | "expired";
export type AuthCredentialDomain = "session" | "delegation";

export interface AuthCredentialRecord {
  readonly domain: AuthCredentialDomain;
  readonly credentialId: string;
  readonly cid?: string;
  readonly expiresAtMs: number;
  readonly initialLifetimeMs: number | null;
}

export interface AuthExpiryEventData extends Record<string, unknown> {
  readonly domain: AuthCredentialDomain;
  readonly profile: string;
  readonly cid?: string;
  readonly expiresAt: string;
  readonly remainingSec: number;
  readonly bucket: AuthExpiryBucket;
  readonly reauthCommand: string;
}

export interface RemoteDelegationRecord {
  readonly cid?: unknown;
  readonly expiresAt?: unknown;
  readonly expiry?: unknown;
  readonly issuedAt?: unknown;
  readonly createdAt?: unknown;
  readonly status?: unknown;
  readonly revokedAt?: unknown;
}

export interface CreateAuthWatchSourceOptions {
  readonly profile: string;
  readonly ledger: WatchLedger;
  readonly pollIntervalMs?: number;
  readonly now?: () => number;
  readonly profileExistsImpl?: (profile: string) => Promise<boolean>;
  readonly loadCredentialsImpl?: () => Promise<readonly AuthCredentialRecord[]>;
  readonly queryRemoteDelegations?: () => Promise<readonly RemoteDelegationRecord[]>;
  readonly resolveFeedOutput?: () => Promise<FeedDatabase | null>;
  readonly publishCardImpl?: typeof publishFeedCard;
}

/**
 * Determine which expiry milestone bucket applies right now.
 * - `<= 0`: `"expired"` (terminal)
 * - `<= 2h`: `"expiring_urgent"`
 * - `<= 24h`: `"expiring_soon"` (skipped if initial lifetime is known and `< 24h`)
 * - otherwise: `null`
 */
export function classifyExpiryBucket(
  expiresAtMs: number,
  nowMs: number,
  initialLifetimeMs: number | null = null,
): AuthExpiryBucket | null {
  if (!Number.isFinite(expiresAtMs)) return null;
  const remainingMs = expiresAtMs - nowMs;
  if (remainingMs <= 0) return "expired";
  if (remainingMs <= AUTH_URGENT_MS) return "expiring_urgent";
  if (remainingMs <= AUTH_SOON_MS) {
    if (initialLifetimeMs !== null && Number.isFinite(initialLifetimeMs) && initialLifetimeMs < AUTH_SOON_MS) {
      return null;
    }
    return "expiring_soon";
  }
  return null;
}

function parseTimestampMs(value: unknown): number | null {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 0 && value < 1_000_000_000_000 ? value * 1000 : value;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractSessionSignedExpiryMs(session: Record<string, unknown>): number | null {
  for (const key of ["expiresAt", "expiry", "expirationTime"]) {
    const parsed = parseTimestampMs(session[key]);
    if (parsed !== null) return parsed;
  }
  if (typeof session.siwe !== "string") return null;
  const match = session.siwe.match(/^Expiration Time:\s*(.+)$/im);
  return match ? parseTimestampMs(match[1]!.trim()) : null;
}

function extractSessionIssuedAtMs(session: Record<string, unknown>): number | null {
  for (const key of ["issuedAt", "createdAt"]) {
    const parsed = parseTimestampMs(session[key]);
    if (parsed !== null) return parsed;
  }
  if (typeof session.siwe !== "string") return null;
  const match = session.siwe.match(/^Issued At:\s*(.+)$/im);
  return match ? parseTimestampMs(match[1]!.trim()) : null;
}

/**
 * Read local session and delegation expiry timestamps without signing, renewing, or exposing secrets.
 * For renewable sessions, uses the lease's `renewsUntil` (`liveStoredLease`) so short-lived
 * auto-renewing access tokens do not produce false alarms.
 */
export async function inspectLocalAuthCredentials(
  profile: string,
  options: {
    readonly nowMs?: number;
    readonly queryRemoteDelegations?: () => Promise<readonly RemoteDelegationRecord[]>;
    readonly onWarning?: (line: string) => void;
  } = {},
): Promise<AuthCredentialRecord[]> {
  const nowMs = options.nowMs ?? Date.now();
  const credentials: AuthCredentialRecord[] = [];
  const seenDelegations = new Map<string, AuthCredentialRecord>();

  // 1. Local session metadata
  try {
    const rawSession = asRecord(await ProfileManager.getSession(profile));
    if (rawSession) {
      const lease = liveStoredLease(rawSession, nowMs);
      const renewalReceipt = asRecord(asRecord(rawSession.renewal)?.receipt);
      const hasLeaseAuthorization = typeof renewalReceipt?.leaseAuthorization === "string"
        && renewalReceipt.leaseAuthorization.trim().length > 0;
      const leaseExpiryMs = lease !== undefined
        ? parseTimestampMs(lease.expiresAt)
        : hasLeaseAuthorization
          ? parseTimestampMs(renewalReceipt?.leaseExpiresAt)
          : null;
      const signedExpiryMs = extractSessionSignedExpiryMs(rawSession);
      const effectiveExpiryMs = leaseExpiryMs ?? signedExpiryMs;
      if (effectiveExpiryMs !== null) {
        const leaseIssuedMs = leaseExpiryMs !== null
          ? parseTimestampMs(renewalReceipt?.issuedAt ?? renewalReceipt?.createdAt)
          : null;
        const issuedMs = leaseIssuedMs ?? extractSessionIssuedAtMs(rawSession);
        const initialLifetimeMs = issuedMs !== null && effectiveExpiryMs > issuedMs
          ? effectiveExpiryMs - issuedMs
          : null;
        credentials.push({
          domain: "session",
          credentialId: "session",
          expiresAtMs: effectiveExpiryMs,
          initialLifetimeMs,
        });
      }
    }
  } catch {
    // Missing or unreadable session file is handled gracefully by this read-only monitor.
  }

  // 2. Local stored delegations
  try {
    const entries: readonly unknown[] = await loadAdditionalDelegations(profile);
    const { storedDelegationKind } = await import("@tinycloud/operations/delegation-binding");
    for (const raw of entries) {
      if (storedDelegationKind(raw) === "refused") continue;
      const entry = asRecord(raw);
      const delegation = asRecord(entry?.delegation);
      const cid = typeof delegation?.cid === "string" ? delegation.cid.trim() : "";
      if (!cid) continue;
      let expiresAtMs = parseTimestampMs(delegation?.expiry ?? delegation?.expiresAt);
      if (expiresAtMs === null) {
        const header = asRecord(delegation?.delegationHeader);
        const auth = typeof header?.Authorization === "string" ? header.Authorization : undefined;
        if (auth) {
          const parsed = signedCompactUcanExpiry(auth);
          if (parsed) expiresAtMs = parsed.getTime();
        }
      }
      if (expiresAtMs === null) continue;
      const issuedMs = parseTimestampMs(entry?.addedAt ?? delegation?.issuedAt ?? delegation?.createdAt);
      const initialLifetimeMs = issuedMs !== null && expiresAtMs > issuedMs ? expiresAtMs - issuedMs : null;
      seenDelegations.set(cid, {
        domain: "delegation",
        credentialId: cid,
        cid,
        expiresAtMs,
        initialLifetimeMs,
      });
    }
  } catch {
    // Local delegation inspection never crashes the monitor.
  }

  // 3. Optional remote delegation query (skip gracefully on PERMISSION_DENIED or error)
  if (options.queryRemoteDelegations) {
    try {
      const remote = await options.queryRemoteDelegations();
      for (const item of remote) {
        const cid = typeof item.cid === "string" ? item.cid.trim() : "";
        if (!cid) continue;
        if (item.status === "revoked" || item.revokedAt) continue;
        const expiresAtMs = parseTimestampMs(item.expiresAt ?? item.expiry);
        if (expiresAtMs === null) continue;
        const issuedMs = parseTimestampMs(item.issuedAt ?? item.createdAt);
        const initialLifetimeMs = issuedMs !== null && expiresAtMs > issuedMs ? expiresAtMs - issuedMs : null;
        if (!seenDelegations.has(cid)) {
          seenDelegations.set(cid, {
            domain: "delegation",
            credentialId: cid,
            cid,
            expiresAtMs,
            initialLifetimeMs,
          });
        }
      }
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";
      if (code !== "PERMISSION_DENIED" && code !== "AUTH_REQUIRED") {
        options.onWarning?.("watch [auth]: skipped remote delegation check (unavailable)");
      }
    }
  }

  credentials.push(...seenDelegations.values());
  return credentials;
}

/** Build a metadata-only, non-interactive Feed warning card for a 24-hour expiry milestone. */
export function buildAuthWarningFeedCard(data: AuthExpiryEventData, nowIso: string): FeedCard {
  const hash = createHash("sha256")
    .update(`${data.domain}:${data.profile}:${data.cid ?? "session"}:${data.expiresAt}`)
    .digest("hex")
    .slice(0, 16);
  const title = data.domain === "session"
    ? `Session expires within 24 hours (${data.profile})`
    : `Delegation expires within 24 hours (${data.profile})`;
  const targetLine = data.domain === "delegation" && data.cid
    ? `Delegation ${data.cid} for profile "${data.profile}" expires at ${data.expiresAt}.`
    : `The active session for profile "${data.profile}" expires at ${data.expiresAt}.`;
  const actionLabel = data.domain === "session" ? "Renew with:" : "Inspect with:";
  return {
    cardId: `auth-expiry-${data.domain}-${hash}`,
    revision: 1,
    issuanceId: `auth-expiry-24h-${hash}`,
    kind: "information",
    needsResponse: false,
    title,
    body: `${targetLine}\n\n${actionLabel} \`${data.reauthCommand}\``,
    urgency: 2,
    createdAt: nowIso,
    payload: {
      summary: title,
      expiresAt: data.expiresAt,
      type: "alert",
    },
  };
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    signal.addEventListener("abort", done, { once: true });
  });
}

export function createAuthWatchSource(options: CreateAuthWatchSourceOptions): WatchSource {
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_AUTH_POLL_MS;
  const now = options.now ?? (() => Date.now());
  const checkProfileExists = options.profileExistsImpl ?? ((name: string) => ProfileManager.profileExists(name));
  const publishCard = options.publishCardImpl ?? publishFeedCard;

  const publishWarningCardOnce = async (
    ctx: WatchSourceRunContext,
    credential: AuthCredentialRecord,
    data: AuthExpiryEventData,
    nowIso: string,
  ): Promise<void> => {
    if (!options.resolveFeedOutput) return;
    const markerId = `auth-feed-card:${credential.domain}:${credential.credentialId}:${data.expiresAt}:expiring_soon`;
    const existing = options.ledger.getEventState(ctx.recipient, markerId);
    if (existing === "delivered" || existing === "unconfirmed") return;

    let feedOutput: FeedDatabase | null;
    try {
      feedOutput = await options.resolveFeedOutput();
    } catch {
      ctx.onWarning("watch [auth]: skipped 24h feed warning card (feed output unavailable)");
      return;
    }
    if (!feedOutput) return;

    const prepared = options.ledger.prepareEvent({
      recipient: ctx.recipient,
      eventId: markerId,
      source: "auth",
      type: "auth.feed_warning_card",
      thresholdBucket: "expiring_soon",
      nowIso,
    });
    if (prepared !== "prepared") return;
    if (!options.ledger.claimEvent(ctx.recipient, markerId)) return;

    try {
      const card = buildAuthWarningFeedCard(data, nowIso);
      const published = await publishCard(feedOutput, card);
      if (published.ok) {
        options.ledger.markDelivered(ctx.recipient, markerId, nowIso);
      } else {
        ctx.onWarning(`watch [auth]: skipped 24h feed warning card (${published.error.code})`);
      }
    } catch {
      ctx.onWarning("watch [auth]: skipped 24h feed warning card (publish failed)");
    }
  };

  const pollOnce = async (ctx: WatchSourceRunContext): Promise<void> => {
    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();
    const credentials = options.loadCredentialsImpl
      ? await options.loadCredentialsImpl()
      : await inspectLocalAuthCredentials(options.profile, {
          nowMs,
          queryRemoteDelegations: options.queryRemoteDelegations,
          onWarning: ctx.onWarning,
        });

    for (const credential of credentials) {
      if (ctx.signal.aborted) break;
      const bucket = classifyExpiryBucket(credential.expiresAtMs, nowMs, credential.initialLifetimeMs);
      if (bucket === null) continue;

      const expiresAtIso = new Date(credential.expiresAtMs).toISOString();
      const remainingSec = Math.max(0, Math.floor((credential.expiresAtMs - nowMs) / 1000));
      const quotedProfile = `'${safeInline(options.profile).replace(/'/g, "'\\''")}'`;
      const reauthCommand = credential.domain === "session"
        ? `${CLI_NAME} --profile ${quotedProfile} auth login`
        : `${CLI_NAME} --profile ${quotedProfile} auth grants list`;
      const type = credential.domain === "session"
        ? (bucket === "expired" ? "auth.session_expired" : "auth.session_expiring")
        : (bucket === "expired" ? "auth.delegation_expired" : "auth.delegation_expiring");
      const data: AuthExpiryEventData = {
        domain: credential.domain,
        profile: options.profile,
        ...(credential.cid ? { cid: credential.cid } : {}),
        expiresAt: expiresAtIso,
        remainingSec,
        bucket,
        reauthCommand,
      };
      await ctx.emit({
        id: `auth:${credential.domain}:${credential.credentialId}:${expiresAtIso}:${bucket}`,
        type,
        occurredAt: nowIso,
        thresholdBucket: bucket,
        data,
      });

      if (bucket === "expiring_soon") {
        await publishWarningCardOnce(ctx, credential, data, nowIso);
      }
    }
    options.ledger.setCursor("auth", options.profile, nowIso, nowIso);
  };

  return {
    name: "auth",
    async preflight() {
      const exists = await checkProfileExists(options.profile);
      if (!exists) {
        return {
          configured: false,
          reason: `Profile "${options.profile}" is not initialized. Run \`${CLI_NAME} init\` first.`,
        };
      }
      return { configured: true, summary: "auth" };
    },
    async start(ctx: WatchSourceRunContext) {
      await pollOnce(ctx);
      if (ctx.once) return;
      while (!ctx.signal.aborted) {
        await sleepAbortable(pollIntervalMs, ctx.signal);
        if (ctx.signal.aborted) break;
        await pollOnce(ctx);
      }
    },
  };
}
