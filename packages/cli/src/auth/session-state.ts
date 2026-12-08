import { liveStoredLease, ownerSessionLacksProof } from "@tinycloud/operations/profile";
import type { ProfileConfig } from "../config/types.js";

function decodeCanonicalBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) {
    throw new TypeError("value is not canonical base64url");
  }
  const bytes = new Uint8Array(Buffer.from(value, "base64url"));
  if (Buffer.from(bytes).toString("base64url") !== value) {
    throw new TypeError("value is not canonical base64url");
  }
  return bytes;
}

function signedCompactUcanExpiry(authorization: string): Date | undefined {
  const compact = authorization.replace(/^Bearer /i, "");
  const parts = compact.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) return undefined;
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodeCanonicalBase64Url(parts[1]!)));
  } catch {
    return undefined;
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const exp = (payload as Record<string, unknown>).exp;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return undefined;
  const expiry = new Date(exp * 1000);
  return Number.isNaN(expiry.getTime()) ? undefined : expiry;
}

/** Expiry for proof-free imports comes only from signed compact UCAN `exp`; proof-bearing sessions use their SIWE/explicit expiry. */
export function sessionExpiresAt(session: Record<string, unknown> | null): string | null {
  if (session === null) return null;
  const hasProof = ["siwe", "signature", "address", "chainId"].some((field) => session[field] !== undefined);
  const header = session.delegationHeader;
  const hasDelegationHeader = typeof header === "object" && header !== null;
  const authorization = hasDelegationHeader ? (header as { Authorization?: unknown }).Authorization : undefined;
  // Imported records have no SIWE proof. Their expiry must come from the compact UCAN's signed payload,
  // never from mutable local metadata such as `expiresAt`.
  if (!hasProof && hasDelegationHeader) {
    return typeof authorization === "string" ? signedCompactUcanExpiry(authorization)?.toISOString() ?? null : null;
  }
  const candidates = [session.expiresAt, session.expiry, session.expirationTime,
    typeof session.siwe === "string" ? session.siwe.match(/^Expiration Time:\s*(.+)$/m)?.[1] : undefined];
  const value = candidates.find((candidate) => typeof candidate === "string" && Number.isFinite(Date.parse(candidate)));
  if (typeof value === "string") return new Date(value).toISOString();
  return null;
}

export type StoredSessionState = "missing" | "expired" | "present" | "renewed" | "unknown-expiry" | "unverified";

/**
 * A stored session's state and expiry, judged the way commands restore it: a
 * signed SIWE `Expiration Time` wins over unsigned expiry metadata, otherwise
 * {@link sessionExpiresAt}. Past that, a session saved with an owner renewal
 * lease is `renewed` until the lease's signed end, and that end is reported.
 * Local metadata only; never contacts the node, so a stopped lease still shows
 * as renewed until a command restores it.
 */
export function storedSessionState(
  session: Record<string, unknown> | null,
  profile: Pick<ProfileConfig, "posture" | "authMethod"> | null,
): { state: StoredSessionState; expiresAt: string | null } {
  if (session === null) return { state: "missing", expiresAt: null };
  if (ownerSessionLacksProof(session, profile)) return { state: "unverified", expiresAt: null };
  const siweExpiry = typeof session.siwe === "string" ? session.siwe.match(/^Expiration Time:\s*(.+)$/m)?.[1] : undefined;
  const expiresAt = siweExpiry !== undefined && Number.isFinite(Date.parse(siweExpiry))
    ? new Date(siweExpiry).toISOString()
    : sessionExpiresAt(session);
  if (expiresAt === null) return { state: "unknown-expiry", expiresAt };
  if (Date.parse(expiresAt) > Date.now()) return { state: "present", expiresAt };
  const lease = liveStoredLease(session);
  return lease !== undefined
    ? { state: "renewed", expiresAt: new Date(lease.expiresAt).toISOString() }
    : { state: "expired", expiresAt };
}

/** Whether commands still use a session in this state: unexpired, renewed, or with no recorded expiry to check. */
export function sessionStateIsUsable(state: StoredSessionState): boolean {
  return state === "present" || state === "renewed" || state === "unknown-expiry";
}
