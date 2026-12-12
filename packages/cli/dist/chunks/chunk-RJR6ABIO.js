// src/auth/session-state.ts
import { liveStoredLease, ownerSessionLacksProof } from "@tinycloud/operations/profile";
function decodeCanonicalBase64Url(value) {
  if (!/^[A-Za-z0-9_-]*$/.test(value) || value.length % 4 === 1) {
    throw new TypeError("value is not canonical base64url");
  }
  const bytes = new Uint8Array(Buffer.from(value, "base64url"));
  if (Buffer.from(bytes).toString("base64url") !== value) {
    throw new TypeError("value is not canonical base64url");
  }
  return bytes;
}
function signedCompactUcanExpiry(authorization) {
  const compact = authorization.replace(/^Bearer /i, "");
  const parts = compact.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) return void 0;
  let payload;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodeCanonicalBase64Url(parts[1])));
  } catch {
    return void 0;
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return void 0;
  const exp = payload.exp;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return void 0;
  const expiry = new Date(exp * 1e3);
  return Number.isNaN(expiry.getTime()) ? void 0 : expiry;
}
function sessionExpiresAt(session) {
  if (session === null) return null;
  const hasProof = ["siwe", "signature", "address", "chainId"].some((field) => session[field] !== void 0);
  const header = session.delegationHeader;
  const hasDelegationHeader = typeof header === "object" && header !== null;
  const authorization = hasDelegationHeader ? header.Authorization : void 0;
  if (!hasProof && hasDelegationHeader) {
    return typeof authorization === "string" ? signedCompactUcanExpiry(authorization)?.toISOString() ?? null : null;
  }
  const candidates = [
    session.expiresAt,
    session.expiry,
    session.expirationTime,
    typeof session.siwe === "string" ? session.siwe.match(/^Expiration Time:\s*(.+)$/m)?.[1] : void 0
  ];
  const value = candidates.find((candidate) => typeof candidate === "string" && Number.isFinite(Date.parse(candidate)));
  if (typeof value === "string") return new Date(value).toISOString();
  return null;
}
function storedSessionState(session, profile) {
  if (session === null) return { state: "missing", expiresAt: null };
  if (ownerSessionLacksProof(session, profile)) return { state: "unverified", expiresAt: null };
  const siweExpiry = typeof session.siwe === "string" ? session.siwe.match(/^Expiration Time:\s*(.+)$/m)?.[1] : void 0;
  const expiresAt = siweExpiry !== void 0 && Number.isFinite(Date.parse(siweExpiry)) ? new Date(siweExpiry).toISOString() : sessionExpiresAt(session);
  if (expiresAt === null) return { state: "unknown-expiry", expiresAt };
  if (Date.parse(expiresAt) > Date.now()) return { state: "present", expiresAt };
  const lease = liveStoredLease(session);
  return lease !== void 0 ? { state: "renewed", expiresAt: new Date(lease.expiresAt).toISOString() } : { state: "expired", expiresAt };
}
function sessionStateIsUsable(state) {
  return state === "present" || state === "renewed" || state === "unknown-expiry";
}

export {
  sessionExpiresAt,
  storedSessionState,
  sessionStateIsUsable
};
//# sourceMappingURL=chunk-RJR6ABIO.js.map