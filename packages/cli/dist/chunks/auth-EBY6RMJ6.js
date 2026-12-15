import "./chunk-7RQFDTX7.js";
import "./chunk-7GW32CHO.js";
import "./chunk-2FZ6FRP6.js";
import "./chunk-P5WEZCQP.js";
import "./chunk-ZCNPPHH7.js";
import "./chunk-TG5UCNGZ.js";
import "./chunk-GHRMMBVK.js";
import {
  loadAdditionalDelegations
} from "./chunk-56OH6RE7.js";
import "./chunk-BOP74OOE.js";
import {
  ProfileManager
} from "./chunk-U5T4FU5G.js";
import "./chunk-RZA2BIBK.js";
import "./chunk-RJR6ABIO.js";
import "./chunk-RAMPWZXR.js";
import "./chunk-3U543KD5.js";
import "./chunk-TI2LCSFB.js";
import {
  safeInline
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/watch/sources/auth.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { liveStoredLease } from "@tinycloud/operations/profile";
import { signedCompactUcanExpiry } from "@tinycloud/node-sdk";
var DEFAULT_AUTH_POLL_MS = 15 * 6e4;
var AUTH_SOON_MS = 24 * 3600 * 1e3;
var AUTH_URGENT_MS = 2 * 3600 * 1e3;
function classifyExpiryBucket(expiresAtMs, nowMs, initialLifetimeMs = null) {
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
function parseTimestampMs(value) {
  if (value instanceof Date) {
    const ms2 = value.getTime();
    return Number.isNaN(ms2) ? null : ms2;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 0 && value < 1e12 ? value * 1e3 : value;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}
function asRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
}
function extractSessionSignedExpiryMs(session) {
  for (const key of ["expiresAt", "expiry", "expirationTime"]) {
    const parsed = parseTimestampMs(session[key]);
    if (parsed !== null) return parsed;
  }
  if (typeof session.siwe !== "string") return null;
  const match = session.siwe.match(/^Expiration Time:\s*(.+)$/im);
  return match ? parseTimestampMs(match[1].trim()) : null;
}
function extractSessionIssuedAtMs(session) {
  for (const key of ["issuedAt", "createdAt"]) {
    const parsed = parseTimestampMs(session[key]);
    if (parsed !== null) return parsed;
  }
  if (typeof session.siwe !== "string") return null;
  const match = session.siwe.match(/^Issued At:\s*(.+)$/im);
  return match ? parseTimestampMs(match[1].trim()) : null;
}
async function inspectLocalAuthCredentials(profile, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const credentials = [];
  const seenDelegations = /* @__PURE__ */ new Map();
  try {
    const rawSession = asRecord(await ProfileManager.getSession(profile));
    if (rawSession) {
      const lease = liveStoredLease(rawSession, nowMs);
      const renewalReceipt = asRecord(asRecord(rawSession.renewal)?.receipt);
      const hasLeaseAuthorization = typeof renewalReceipt?.leaseAuthorization === "string" && renewalReceipt.leaseAuthorization.trim().length > 0;
      const leaseExpiryMs = lease !== void 0 ? parseTimestampMs(lease.expiresAt) : hasLeaseAuthorization ? parseTimestampMs(renewalReceipt?.leaseExpiresAt) : null;
      const signedExpiryMs = extractSessionSignedExpiryMs(rawSession);
      const effectiveExpiryMs = leaseExpiryMs ?? signedExpiryMs;
      if (effectiveExpiryMs !== null) {
        const leaseIssuedMs = leaseExpiryMs !== null ? parseTimestampMs(renewalReceipt?.issuedAt ?? renewalReceipt?.createdAt) : null;
        const issuedMs = leaseIssuedMs ?? extractSessionIssuedAtMs(rawSession);
        const initialLifetimeMs = issuedMs !== null && effectiveExpiryMs > issuedMs ? effectiveExpiryMs - issuedMs : null;
        credentials.push({
          domain: "session",
          credentialId: "session",
          expiresAtMs: effectiveExpiryMs,
          initialLifetimeMs
        });
      }
    }
  } catch {
  }
  try {
    const entries = await loadAdditionalDelegations(profile);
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
        const auth = typeof header?.Authorization === "string" ? header.Authorization : void 0;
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
        initialLifetimeMs
      });
    }
  } catch {
  }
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
            initialLifetimeMs
          });
        }
      }
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
      if (code !== "PERMISSION_DENIED" && code !== "AUTH_REQUIRED") {
        options.onWarning?.("watch [auth]: skipped remote delegation check (unavailable)");
      }
    }
  }
  credentials.push(...seenDelegations.values());
  return credentials;
}
function sleepAbortable(ms, signal) {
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
function createAuthWatchSource(options) {
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_AUTH_POLL_MS;
  const now = options.now ?? (() => Date.now());
  const checkProfileExists = options.profileExistsImpl ?? ((name) => ProfileManager.profileExists(name));
  const pollOnce = async (ctx) => {
    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();
    const credentials = options.loadCredentialsImpl ? await options.loadCredentialsImpl() : await inspectLocalAuthCredentials(options.profile, {
      nowMs,
      queryRemoteDelegations: options.queryRemoteDelegations,
      onWarning: ctx.onWarning
    });
    for (const credential of credentials) {
      if (ctx.signal.aborted) break;
      const bucket = classifyExpiryBucket(credential.expiresAtMs, nowMs, credential.initialLifetimeMs);
      if (bucket === null) continue;
      const expiresAtIso = new Date(credential.expiresAtMs).toISOString();
      const remainingSec = Math.max(0, Math.floor((credential.expiresAtMs - nowMs) / 1e3));
      const quotedProfile = `'${safeInline(options.profile).replace(/'/g, "'\\''")}'`;
      const reauthCommand = credential.domain === "session" ? `${CLI_NAME} --profile ${quotedProfile} auth login` : `${CLI_NAME} --profile ${quotedProfile} auth grants list`;
      const type = credential.domain === "session" ? bucket === "expired" ? "auth.session_expired" : "auth.session_expiring" : bucket === "expired" ? "auth.delegation_expired" : "auth.delegation_expiring";
      const data = {
        domain: credential.domain,
        profile: options.profile,
        ...credential.cid ? { cid: credential.cid } : {},
        expiresAt: expiresAtIso,
        remainingSec,
        bucket,
        reauthCommand
      };
      await ctx.emit({
        id: `auth:${credential.domain}:${credential.credentialId}:${expiresAtIso}:${bucket}`,
        type,
        occurredAt: nowIso,
        thresholdBucket: bucket,
        data
      });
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
          reason: `Profile "${options.profile}" is not initialized. Run \`${CLI_NAME} init\` first.`
        };
      }
      return { configured: true, summary: "auth" };
    },
    async start(ctx) {
      await pollOnce(ctx);
      if (ctx.once) return;
      while (!ctx.signal.aborted) {
        await sleepAbortable(pollIntervalMs, ctx.signal);
        if (ctx.signal.aborted) break;
        await pollOnce(ctx);
      }
    }
  };
}
export {
  AUTH_SOON_MS,
  AUTH_URGENT_MS,
  DEFAULT_AUTH_POLL_MS,
  classifyExpiryBucket,
  createAuthWatchSource,
  inspectLocalAuthCredentials
};
//# sourceMappingURL=auth-EBY6RMJ6.js.map