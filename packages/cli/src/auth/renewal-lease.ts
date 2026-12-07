import type { PermissionEntry } from "@tinycloud/node-sdk";
import { ENCRYPTION_PERMISSION_SERVICE } from "../../../sdk-core/src/manifest.js";
import { ExitCode } from "../config/constants.js";
import { isSecretsSpacePermission } from "../lib/raw-encryption.js";
import { CLIError } from "../output/errors.js";
import { parseRequestedExpiry } from "./scoped-login.js";
import { renewalNeedsSensitiveConfirm } from "./sensitive-renewal.js";

/**
 * The renewal lease an OpenKey approval request asks for when the caller names none. A lease counts from the owner's
 * approval, so it adds time only past the end of the grant it renews.
 */
export const DEFAULT_RENEWAL_LEASE_SECONDS = 90 * 86_400;

/** The longest lease `--renew` may name: 365 days, OpenKey's one-year limit (TC-4597). */
export const MAX_RENEWAL_LEASE_SECONDS = 365 * 86_400;

/**
 * The longest lease `--renew` may name beside a sensitive sign-in (see `renewalNeedsSensitiveConfirm`): 30 days. This is
 * OpenKey's SENSITIVE_MAX_LEASE_SECONDS (openkey apps/api/src/services/renewal-lease.ts:125, TC-4599); OpenKey refuses a
 * longer lease on a sensitive grant with `renewal_refused`. Those sign-ins ask for no lease by default; a named one is kept short.
 */
export const SENSITIVE_MAX_RENEWAL_LEASE_SECONDS = 30 * 86_400;

/** `--renew <duration>`: whole seconds, at most MAX_RENEWAL_LEASE_SECONDS. */
export function parseRenewOption(value: string): number {
  let durationMs: number;
  try { durationMs = parseRequestedExpiry(value).durationMs; } catch {
    throw new CLIError("INVALID_RENEW", `Invalid --renew "${value}". Use a duration such as 30d or 12w.`, ExitCode.USAGE_ERROR);
  }
  const seconds = Math.floor(durationMs / 1000);
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > MAX_RENEWAL_LEASE_SECONDS) {
    throw new CLIError("INVALID_RENEW", `--renew must be a duration of at most ${MAX_RENEWAL_LEASE_SECONDS / 86_400} days (${MAX_RENEWAL_LEASE_SECONDS / 86_400}d).`, ExitCode.USAGE_ERROR);
  }
  return seconds;
}

/**
 * A request with any encryption entry (decrypt included) or any entry in a secrets space is never renewed by default;
 * only a named `--renew` asks for a lease beside it.
 */
export function withoutDefaultRenewal(permissions: readonly PermissionEntry[]): boolean {
  return permissions.some((entry) =>
    entry.service === ENCRYPTION_PERMISSION_SERVICE || entry.service === "encryption" || isSecretsSpacePermission(entry));
}

/**
 * The lease choice for a sign-in asking for `permissions`: unchanged, except that a sensitive one asks for no lease by
 * default and refuses a named one longer than SENSITIVE_MAX_RENEWAL_LEASE_SECONDS. Sensitive is the union of the CLI's
 * own rule (`withoutDefaultRenewal`: any encryption entry, any secrets-space entry) and the rule OpenKey applies (see
 * `renewalNeedsSensitiveConfirm`), so the CLI is only ever stricter than OpenKey, and never looser than before.
 * `ownerDid`: the owner the sign-in is for, when known.
 */
export function renewalChoiceFor(choice: number | false | undefined, permissions: readonly PermissionEntry[], ownerDid?: string): number | false | undefined {
  if (!withoutDefaultRenewal(permissions) && !renewalNeedsSensitiveConfirm(permissions, ownerDid)) return choice;
  if (typeof choice === "number" && choice > SENSITIVE_MAX_RENEWAL_LEASE_SECONDS) {
    const days = SENSITIVE_MAX_RENEWAL_LEASE_SECONDS / 86_400;
    throw new CLIError("INVALID_RENEW", `--renew beside secrets, encryption or other sensitive permissions can be at most ${days} days (${days}d).`, ExitCode.USAGE_ERROR);
  }
  return choice ?? false;
}

/**
 * The lease to ask for beside a grant of `grantSeconds`. `false` asks for none (`--no-renew`); `undefined` asks for
 * the default lease when it outlasts the grant, and for none otherwise. A named lease that ends no later than the
 * grant is refused.
 */
export function renewalLeaseFor(choice: number | false | undefined, grantSeconds: number): number | undefined {
  if (choice === false) return undefined;
  if (choice === undefined) return grantSeconds < DEFAULT_RENEWAL_LEASE_SECONDS ? DEFAULT_RENEWAL_LEASE_SECONDS : undefined;
  if (choice <= grantSeconds) {
    throw new CLIError("INVALID_RENEW", "--renew must be longer than the sign-in's --expiry: a renewal counts from the approval, so a shorter one adds no time.", ExitCode.USAGE_ERROR);
  }
  return choice;
}
