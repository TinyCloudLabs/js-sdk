import {
  compactPermission,
  loadAdditionalDelegations,
  permissionsFromDelegation
} from "./chunk-56OH6RE7.js";
import {
  ProfileManager,
  resolveProfileOperatorType,
  resolveProfilePosture
} from "./chunk-IGVE7NF4.js";
import "./chunk-RZA2BIBK.js";
import {
  handleError
} from "./chunk-TI2LCSFB.js";
import {
  outputJson,
  shouldOutputJson,
  theme
} from "./chunk-3RSXBCGK.js";
import "./chunk-W7NC74ZX.js";

// src/commands/status.ts
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { liveStoredLease, ownerSessionLacksProof } from "@tinycloud/operations/profile";
var wasmBindings = null;
function registerStatusCommand(program) {
  program.command("status").description("Show local TinyCloud profile, session, delegation, and permission state").action(async (_options, cmd) => {
    try {
      const globalOpts = cmd.optsWithGlobals();
      const ctx = await ProfileManager.resolveContext(globalOpts, { storedSession: "unused" });
      const config = await ProfileManager.getConfig();
      const names = (await ProfileManager.listProfiles()).sort(
        (a, b) => a.localeCompare(b)
      );
      const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const profiles = await Promise.all(
        names.map(
          (name) => inspectProfile({
            name,
            activeProfile: ctx.profile,
            defaultProfile: config.defaultProfile
          })
        )
      );
      const summary = {
        generatedAt,
        activeProfile: ctx.profile,
        defaultProfile: config.defaultProfile,
        profileCount: profiles.length,
        authenticatedProfileCount: profiles.filter((p) => p.authenticated).length,
        activeDelegationCount: profiles.reduce(
          (sum, profile) => sum + profile.activeDelegationCount,
          0
        ),
        profiles
      };
      if (shouldOutputJson()) {
        outputJson(summary);
        return;
      }
      process.stdout.write(formatStatus(summary));
    } catch (error) {
      return handleError(error);
    }
  });
}
async function inspectProfile(params) {
  const issues = [];
  const profile = await readProfile(params.name, issues);
  const session = await readSession(params.name, issues);
  const hasKey = await readHasKey(params.name, issues);
  const storedDelegations = await readDelegations(params.name, issues);
  const sessionPermissions = session ? await sessionPermissionsFromRecap(session) : [];
  const signedExpiry = session ? extractSessionExpiry(session) : null;
  const liveLease = session ? liveStoredLease(session) : void 0;
  const lease = signedExpiry !== null && signedExpiry.getTime() <= Date.now() ? liveLease : void 0;
  const sessionExpiry = lease !== void 0 ? new Date(lease.expiresAt) : signedExpiry;
  const sessionExpired = sessionExpiry === null ? null : sessionExpiry.getTime() <= Date.now();
  const statusSession = {
    present: session !== null,
    expired: session === null ? null : sessionExpired,
    expiresAt: sessionExpiry?.toISOString() ?? null,
    renewsUntil: liveLease === void 0 ? null : new Date(liveLease.expiresAt).toISOString(),
    permissions: sessionPermissions,
    permissionsCompact: compactPermissions(sessionPermissions)
  };
  const delegations = storedDelegations.map(inspectDelegation);
  const activeDelegationPermissions = delegations.filter((delegation) => delegation.active).flatMap((delegation) => delegation.permissions);
  const permissions = uniquePermissions([
    ...sessionPermissions,
    ...activeDelegationPermissions
  ]);
  const hasPrivateKey = typeof profile?.privateKey === "string" && profile.privateKey.length > 0;
  const localKeyAuthenticated = profile?.authMethod === "local" && hasPrivateKey;
  const sessionAuthenticated = session !== null && sessionExpired !== true && !ownerSessionLacksProof(session, profile);
  const authenticated = localKeyAuthenticated || sessionAuthenticated;
  const status = resolveStatus({
    exists: profile !== null,
    authenticated,
    localKeyAuthenticated,
    sessionExpired
  });
  return {
    name: params.name,
    active: params.name === params.activeProfile,
    default: params.name === params.defaultProfile,
    exists: profile !== null,
    status,
    host: profile?.host ?? null,
    did: profile?.did ?? null,
    sessionDid: profile?.sessionDid ?? null,
    ownerDid: profile?.ownerDid ?? null,
    address: profile?.address ?? null,
    spaceId: profile?.spaceId ?? null,
    authMethod: profile?.authMethod ?? null,
    posture: profile ? resolveProfilePosture(profile) : null,
    operatorType: profile ? resolveProfileOperatorType(profile) : null,
    hasKey,
    hasPrivateKey,
    authenticated,
    session: statusSession,
    delegations,
    permissions,
    permissionsCompact: compactPermissions(permissions),
    permissionCount: permissions.length,
    activeDelegationCount: delegations.filter((delegation) => delegation.active).length,
    delegationCount: delegations.length,
    issues
  };
}
async function readProfile(name, issues) {
  try {
    return await ProfileManager.getProfile(name);
  } catch (error) {
    issues.push(`profile: ${messageFromError(error)}`);
    return null;
  }
}
async function readSession(name, issues) {
  try {
    return asRecord(await ProfileManager.getSession(name));
  } catch (error) {
    issues.push(`session: ${messageFromError(error)}`);
    return null;
  }
}
async function readHasKey(name, issues) {
  try {
    return await ProfileManager.getKey(name) !== null;
  } catch (error) {
    issues.push(`key: ${messageFromError(error)}`);
    return false;
  }
}
async function readDelegations(name, issues) {
  try {
    const entries = await loadAdditionalDelegations(name);
    if (entries.length === 0) return [];
    const { storedDelegationKind } = await import("@tinycloud/operations/delegation-binding");
    const readable = entries.filter((entry) => storedDelegationKind(entry) !== "refused");
    if (readable.length < entries.length) {
      issues.push(`delegations: ${entries.length - readable.length} unreadable stored record(s) skipped`);
    }
    return readable;
  } catch (error) {
    issues.push(`delegations: ${messageFromError(error)}`);
    return [];
  }
}
function inspectDelegation(entry) {
  const expiry = parseDate(entry.delegation.expiry);
  const expired = expiry === null ? null : expiry.getTime() <= Date.now();
  const permissions = normalizePermissions(
    Array.isArray(entry.permissions) && entry.permissions.length > 0 ? entry.permissions : permissionsFromDelegation(entry.delegation)
  );
  return {
    cid: entry.delegation.cid,
    active: expired !== true,
    expired,
    expiresAt: expiry?.toISOString() ?? null,
    permissions,
    permissionsCompact: compactPermissions(permissions)
  };
}
function resolveStatus(params) {
  if (!params.exists) return "missing";
  if (params.localKeyAuthenticated) return "local-key";
  if (params.authenticated) return "logged-in";
  if (params.sessionExpired === true) return "expired";
  return "signed-out";
}
async function sessionPermissionsFromRecap(session) {
  if (typeof session.siwe !== "string" || session.siwe.length === 0) return [];
  try {
    const bindings = await getWasmBindings();
    const rawEntries = bindings.parseRecapFromSiwe(session.siwe);
    if (!Array.isArray(rawEntries)) return [];
    return normalizePermissions(rawEntries.map(permissionFromRawRecap));
  } catch {
    return [];
  }
}
function permissionFromRawRecap(value) {
  const record = asRecord(value);
  if (!record) return null;
  const service = stringValue(record.service);
  const space = stringValue(record.space);
  const path = stringValue(record.path);
  const actions = Array.isArray(record.actions) ? record.actions.map(String).filter(Boolean) : [];
  if (!service || !space || path === null || actions.length === 0) return null;
  return {
    service: normalizeService(service),
    space,
    path,
    actions
  };
}
function normalizePermissions(entries) {
  const permissions = [];
  for (const entry of entries) {
    const permission = permissionFromUnknown(entry);
    if (permission) permissions.push(permission);
  }
  return uniquePermissions(permissions);
}
function permissionFromUnknown(value) {
  const record = asRecord(value);
  if (!record) return null;
  const service = stringValue(record.service);
  const space = stringValue(record.space);
  const path = stringValue(record.path);
  const actions = Array.isArray(record.actions) ? record.actions.map(String).filter(Boolean) : [];
  if (!service || !space || path === null || actions.length === 0) return null;
  return {
    service: normalizeService(service),
    space,
    path,
    actions
  };
}
function uniquePermissions(entries) {
  const seen = /* @__PURE__ */ new Set();
  const unique = [];
  for (const entry of entries) {
    const key = compactPermission(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(entry);
  }
  return unique;
}
function compactPermissions(entries) {
  return entries.map(compactPermission);
}
function extractSessionExpiry(session) {
  for (const key of ["expiresAt", "expiry", "expirationTime"]) {
    const parsed = parseDate(session[key]);
    if (parsed) return parsed;
  }
  if (typeof session.siwe !== "string") return null;
  const match = session.siwe.match(/^Expiration Time:\s*(.+)$/im);
  return match ? parseDate(match[1].trim()) : null;
}
function parseDate(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const millis = value > 0 && value < 1e12 ? value * 1e3 : value;
    const date2 = new Date(millis);
    return Number.isNaN(date2.getTime()) ? null : date2;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
async function getWasmBindings() {
  if (!wasmBindings) {
    const { NodeWasmBindings: Bindings } = await import("@tinycloud/node-sdk");
    wasmBindings ??= new Bindings();
  }
  return wasmBindings;
}
function normalizeService(service) {
  return service.startsWith("tinycloud.") ? service : `tinycloud.${service}`;
}
function asRecord(value) {
  return value !== null && typeof value === "object" ? value : null;
}
function stringValue(value) {
  return typeof value === "string" ? value : null;
}
function messageFromError(error) {
  return error instanceof Error ? error.message : String(error);
}
function formatStatus(summary) {
  const lines = [];
  lines.push(theme.heading("TinyCloud Status"));
  lines.push(`Active profile: ${theme.value(summary.activeProfile)}`);
  lines.push(`Default profile: ${theme.value(summary.defaultProfile)}`);
  lines.push("");
  if (summary.profiles.length === 0) {
    lines.push(theme.muted(`No profiles configured. Run: ${CLI_NAME} init`));
    return `${lines.join("\n")}
`;
  }
  lines.push(theme.label("Profiles"));
  for (const profile of summary.profiles) {
    lines.push(formatProfile(profile));
  }
  return `${lines.join("\n")}
`;
}
function formatProfile(profile) {
  const marker = profile.active ? theme.success("*") : " ";
  const name = profile.default ? `${profile.name} (default)` : profile.name;
  const host = profile.host ? theme.muted(profile.host) : theme.muted("no host");
  const summary = [
    `${marker} ${profile.active ? theme.brand(name) : name}`,
    formatProfileStatus(profile.status),
    profile.posture ?? "no posture",
    plural(profile.permissionCount, "permission"),
    `${profile.activeDelegationCount}/${profile.delegationCount} delegations`,
    host
  ].join("  ");
  const lines = [summary];
  lines.push(`  session: ${formatSession(profile.session)}`);
  if (profile.permissionsCompact.length > 0) {
    lines.push("  permissions:");
    for (const permission of profile.permissionsCompact) {
      lines.push(`    ${permission}`);
    }
  }
  if (profile.delegations.length > 0) {
    lines.push("  delegations:");
    for (const delegation of profile.delegations) {
      lines.push(`    ${formatDelegation(delegation)}`);
    }
  }
  if (profile.issues.length > 0) {
    lines.push("  issues:");
    for (const issue of profile.issues) {
      lines.push(`    ${theme.warn(issue)}`);
    }
  }
  return lines.join("\n");
}
function formatProfileStatus(status) {
  switch (status) {
    case "logged-in":
      return theme.success("logged in");
    case "local-key":
      return theme.success("local key");
    case "expired":
      return theme.warn("expired");
    case "missing":
      return theme.warn("missing");
    case "signed-out":
      return theme.muted("signed out");
  }
}
function formatSession(session) {
  if (!session.present) return theme.muted("none");
  if (session.expired === true) {
    return `${theme.warn("expired")}${formatExpiresAt(session.expiresAt)}`;
  }
  if (session.expired === false) {
    return `${theme.success("active")}${formatExpiresAt(session.expiresAt)}${formatRenewsUntil(session)}`;
  }
  return `${theme.success("present")}${formatExpiresAt(session.expiresAt)}${formatRenewsUntil(session)}`;
}
function formatRenewsUntil(session) {
  return session.renewsUntil !== null && session.renewsUntil !== session.expiresAt ? `, renews until ${session.renewsUntil}` : "";
}
function formatDelegation(delegation) {
  const state = delegation.expired === true ? theme.warn("expired") : theme.success("active");
  return [
    delegation.cid,
    state,
    formatExpiresAt(delegation.expiresAt).trim(),
    plural(delegation.permissions.length, "permission")
  ].filter(Boolean).join("  ");
}
function formatExpiresAt(expiresAt) {
  return expiresAt ? ` until ${expiresAt}` : "";
}
function plural(count, label) {
  return `${count} ${label}${count === 1 ? "" : "s"}`;
}
export {
  registerStatusCommand
};
//# sourceMappingURL=status-WT6X7BV7.js.map