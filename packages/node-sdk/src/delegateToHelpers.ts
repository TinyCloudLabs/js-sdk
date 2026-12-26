/**
 * Internal helpers for TinyCloudNode.delegateTo and the legacy
 * createDelegation compatibility shim. Exported from their own module so
 * they are easy to unit-test without spinning up a full TinyCloudNode.
 *
 * None of these are part of the public API — the module path is not
 * re-exported from `@tinycloud/node-sdk` or `@tinycloud/node-sdk/core`.
 *
 * @packageDocumentation
 */

import {
  type PermissionEntry,
  parseExpiry,
  SiweMessage,
  EXPIRY,
} from "@tinycloud/sdk-core";
import { PartialNodeWriteError } from "@tinycloud/sdk-services";

/**
 * Convert legacy `createDelegation` params into one {@link PermissionEntry}
 * per service. Groups action URNs by their `tinycloud.<service>` prefix and
 * emits one entry per group. Actions whose prefix is not `tinycloud.*` are
 * dropped (preserving the wallet-path behaviour, which also ignores
 * unrecognised URN prefixes).
 *
 * Used by the legacy compatibility shim in `createDelegation` to hand off
 * to `delegateTo` on the fast (subset) path.
 */
export function legacyParamsToPermissionEntries(
  actions: readonly string[],
  path: string,
  spaceIdOverride: string | undefined,
): PermissionEntry[] {
  const byService = new Map<string, string[]>();
  for (const a of actions) {
    // Action URNs look like `tinycloud.kv/get`, `tinycloud.sql/read`, etc.
    // Split on the first `/` to get the service namespace.
    const slashIdx = a.indexOf("/");
    if (slashIdx === -1) {
      continue;
    }
    const service = a.slice(0, slashIdx);
    if (!service.startsWith("tinycloud.")) {
      continue;
    }
    const list = byService.get(service);
    if (list === undefined) {
      byService.set(service, [a]);
    } else {
      list.push(a);
    }
  }
  const space = spaceIdOverride ?? "default";
  const entries: PermissionEntry[] = [];
  for (const [service, actionList] of byService) {
    entries.push({
      service,
      space,
      path,
      actions: actionList,
    });
  }
  return entries;
}

/**
 * Default lifetime for a delegation when no explicit expiry is provided.
 * Sourced from the SESSION tier — runtime grants are always capped at the
 * parent session's expiry, so they can't usefully be longer than SESSION
 * even if a caller asks. See `@tinycloud/sdk-core/expiry.ts`.
 */
export const DEFAULT_DELEGATION_EXPIRY_MS = EXPIRY.SESSION_MS;

/** N1 (TC-3801): a grant on any secret's own key (or under `secrets`) lasts 1 h unless asked, and never over 7 d. */
export const SECRET_KEY_GRANT_DEFAULT_MS = 60 * 60_000;
export const SECRET_KEY_GRANT_MAX_MS = 7 * 24 * 60 * 60_000;
const SECRET_KEY_RESOURCE = /^urn:tinycloud:encryption:[^/]+\/secrets(?:\/|$)/;
const BOT_HISTORY_KEY_RESOURCE =
  /^urn:tinycloud:encryption:did:pkh:eip155:\d+:0x[0-9a-fA-F]{40}:default\/secrets\/scoped\/tinychat-bot-history\/bot-history$/;
const BOT_HISTORY_ALLOWED_ACTIONS = new Set([
  "decrypt",
  "key.create",
  "tinycloud.encryption/decrypt",
  "tinycloud.encryption/key.create",
]);

/** Whether an expanded entry is an encryption grant on a secret's key, or on keys under `secrets`. */
export function isSecretKeyEntry(entry: PermissionEntry): boolean {
  if (entry.service !== "tinycloud.encryption") return false;
  if (
    BOT_HISTORY_KEY_RESOURCE.test(entry.path) &&
    entry.actions.length > 0 &&
    entry.actions.every((action) => BOT_HISTORY_ALLOWED_ACTIONS.has(action))
  ) {
    return false;
  }
  return SECRET_KEY_RESOURCE.test(entry.path);
}

/**
 * A secret-key grant's lifetime in ms: {@link SECRET_KEY_GRANT_DEFAULT_MS} when `expiry` is absent, else `expiry`
 * (parsed as {@link resolveExpiryMs} does), capped at {@link SECRET_KEY_GRANT_MAX_MS}. Never longer, never refused.
 */
export function secretKeyGrantExpiryMs(expiry: string | number | undefined): number {
  return Math.min(expiry === undefined ? SECRET_KEY_GRANT_DEFAULT_MS : resolveExpiryMs(expiry), SECRET_KEY_GRANT_MAX_MS);
}

/**
 * Resolve the `expiry` option of {@link DelegateToOptions} into a concrete
 * millisecond duration from now. Default is {@link DEFAULT_DELEGATION_EXPIRY_MS}
 * (7 days, the SESSION tier).
 *
 * Accepts:
 *  - `undefined` → {@link DEFAULT_DELEGATION_EXPIRY_MS}
 *  - `number` → raw milliseconds (must be positive + finite)
 *  - `string` → parsed via {@link parseExpiry} (ms-format, e.g. `"7d"`)
 */
export function resolveExpiryMs(expiry: string | number | undefined): number {
  if (expiry === undefined) {
    return DEFAULT_DELEGATION_EXPIRY_MS;
  }
  if (typeof expiry === "number") {
    if (!Number.isFinite(expiry) || expiry <= 0) {
      throw new Error(
        `delegateTo expiry must be a positive finite number (got ${expiry})`,
      );
    }
    return expiry;
  }
  // string — parseExpiry throws ManifestValidationError on bad input.
  return parseExpiry(expiry);
}

/**
 * Extract the `expirationTime` field of a signed SIWE message as a `Date`.
 *
 * Returns `undefined` only when the SIWE genuinely has no `Expiration Time`
 * line (RFC-4501 permits it). Propagates parse errors — the SDK always
 * produces signed SIWEs during sign-in, so an unparseable `session.siwe`
 * means something is actively wrong and we do not want to silently skip
 * the expiry check.
 */
export function extractSiweExpiration(siwe: string): Date | undefined {
  const parsed = new SiweMessage(siwe);
  if (parsed.expirationTime === undefined || parsed.expirationTime === null) {
    return undefined;
  }
  const d = new Date(parsed.expirationTime);
  if (Number.isNaN(d.getTime())) {
    throw new Error(
      `Session SIWE has unparseable expirationTime: ${parsed.expirationTime}`,
    );
  }
  return d;
}

/**
 * The latest expiry a child session or delegation may carry under a parent that expires at `parentExpiry`,
 * held to whole seconds. A parent's expiry is read as seconds by the node (a compact UCAN `exp` is whole
 * seconds; a SIWE session grant may carry milliseconds), so a child that keeps the parent's milliseconds
 * can sit after the parent's whole second and be refused as outliving it. Rounding down never extends the
 * child past the parent under either reading and costs less than one second.
 */
export function wholeSecondExpiry(parentExpiry: Date): Date {
  return new Date(Math.floor(parentExpiry.getTime() / 1000) * 1000);
}

/** How far before now `delegateTo` starts a delegation when the caller gives no `notBefore`. */
export const DEFAULT_NOT_BEFORE_BACKDATE_SECS = 60;

/**
 * The start a grant was signed with, in seconds since the epoch (fractions kept): a compact UCAN's `nbf`, or the
 * `Not Before` of `siwe`, the message of a wallet-signed grant. `undefined` when the grant carries no start or cannot be
 * read here; the node, which reads the signed bytes itself, then has the last word.
 */
export function signedGrantStartSecs(authorization: string, siwe?: string): number | undefined {
  const parts = authorization.replace(/^Bearer\s+/i, "").split(".");
  try {
    if (parts.length === 3) {
      const payload: unknown = JSON.parse(
        new TextDecoder().decode(Uint8Array.from(atob(parts[1]!.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))),
      );
      const nbf = (payload as { nbf?: unknown } | null)?.nbf;
      return typeof nbf === "number" && Number.isFinite(nbf) ? nbf : undefined;
    }
    const notBefore = siwe === undefined ? undefined : new SiweMessage(siwe).notBefore;
    const ms = notBefore === undefined ? Number.NaN : Date.parse(notBefore);
    return Number.isNaN(ms) ? undefined : ms / 1000;
  } catch {
    return undefined;
  }
}

/**
 * The start `delegateTo` signs when the caller gives none: {@link DEFAULT_NOT_BEFORE_BACKDATE_SECS} before now, but
 * never before a start its parent was signed with (rounded up, so whole seconds never fall before it). A parent whose
 * start is ahead of this clock is followed, not refused: this clock may be the slow one, and the node decides.
 */
export function defaultNotBeforeSecs(parentStarts: readonly (number | undefined)[], expiration: Date, nowMs: number): number {
  const start = parentStarts.reduce<number>(
    (latest, parent) => parent === undefined ? latest : Math.max(latest, Math.ceil(parent)),
    Math.floor(nowMs / 1000) - DEFAULT_NOT_BEFORE_BACKDATE_SECS,
  );
  if (start >= Math.floor(expiration.getTime() / 1000)) {
    throw new Error(
      `delegateTo: the grant it delegates from starts at ${new Date(start * 1000).toISOString()}, which is not before the delegation's expiry (${expiration.toISOString()})`,
    );
  }
  return start;
}

/**
 * Whether activation failed because every node asked refused the delegation as outside its signed period, so that no
 * node holds it. The node answers the same for one that has ended and one that has not started.
 */
export function refusedAsNotYetValid(error: unknown): boolean {
  const refused = (cause: unknown): boolean => {
    const { status, error: text } = (cause ?? {}) as { status?: unknown; error?: unknown };
    return status === 401 && typeof text === "string" && text.trim() === "Delegation expired or not yet valid";
  };
  if (error instanceof PartialNodeWriteError) {
    return error.succeeded.length === 0 && error.failed.length > 0 && error.failed.every(({ cause }) => refused(cause));
  }
  return error instanceof Error && refused((error as { cause?: unknown }).cause);
}
