import { appRoot, newApp, parseKey, parsePrefix, stalePrefix, TC_APPS_DISCOVERY_ROOT, TC_APPS_ID_PREFIX, TC_APPS_LEGACY_DATABASE, TC_APPS_LEGACY_ROOT } from "./tc-apps/layout.js";

export { TC_APPS_DISCOVERY_ROOT, TC_APPS_LEGACY_DATABASE, TC_APPS_LEGACY_ROOT, type Layout } from "./tc-apps/layout.js";
export const TC_APPS_RECORDS_ACTIONS = ["tinycloud.kv/get", "tinycloud.kv/list", "tinycloud.kv/put", "tinycloud.kv/del"] as const;
export const TC_APPS_DISCOVERY_ENTRY_ACTIONS = ["tinycloud.kv/get", "tinycloud.kv/put"] as const;
export const TC_APPS_CATALOG_READ_ACTIONS = ["tinycloud.kv/get", "tinycloud.kv/list"] as const;
export const TC_APPS_COPY_ACTIONS = ["tinycloud.sql/read", "tinycloud.sql/write", "tinycloud.sql/schema"] as const;
export const TC_APPS_SEARCH_MARKER_ACTIONS = ["tinycloud.kv/list", "tinycloud.kv/put", "tinycloud.kv/del"] as const;

/** What one stored or requested permission entry is, when it is one of the connector's own. */
export type TcAppsPermissionKind =
  | { kind: "legacy-records" }
  | { kind: "legacy-read" }
  | { kind: "legacy-catalog-read" }
  | { kind: "legacy-copy" }
  | { kind: "legacy-app-read"; app: string }
  | { kind: "legacy-copy-markers"; app: string }
  | { kind: "app-records"; app: string }
  | { kind: "app-copy-markers"; app: string }
  | { kind: "discovery" }
  | { kind: "app-discovery"; app: string }
  | { kind: "app-copy"; app: string };

const SPACE_ID = /^tinycloud:[^\s*]+:applications$/;

/** Classify a permission entry; `undefined` when it is not exactly one of the connector's scopes. */
export function tcAppsPermissionKind(permission: unknown): TcAppsPermissionKind | undefined {
  if (typeof permission !== "object" || permission === null) return undefined;
  const entry = permission as Record<string, unknown>;
  if (typeof entry.space !== "string" || typeof entry.path !== "string" || !Array.isArray(entry.actions) || entry.actions.length === 0) return undefined;
  const inApplications = entry.space === "applications" || SPACE_ID.test(entry.space);
  const inside = (allowed: readonly string[]) => (entry.actions as unknown[]).every((action: unknown) => typeof action === "string" && allowed.includes(action));
  const path = entry.path;
  const inDefault = entry.space === "default" || /^tinycloud:[^\s*]+:default$/.test(entry.space);
  if (inDefault && entry.service === "tinycloud.kv") {
    if (path === TC_APPS_LEGACY_ROOT && inside(TC_APPS_CATALOG_READ_ACTIONS)) return { kind: "legacy-read" };
    if (path === TC_APPS_LEGACY_ROOT && inside(TC_APPS_RECORDS_ACTIONS)) return { kind: "legacy-records" };
    if (path === `${TC_APPS_LEGACY_ROOT}catalog/` && inside(TC_APPS_CATALOG_READ_ACTIONS)) return { kind: "legacy-catalog-read" };
    const app = parsePrefix(path)?.app;
    if (app && path === `${TC_APPS_LEGACY_ROOT}${app}/` && inside(TC_APPS_CATALOG_READ_ACTIONS)) return { kind: "legacy-app-read", app };
    if (app && path === stalePrefix(app, "legacy") && inside(TC_APPS_RECORDS_ACTIONS)) return { kind: "legacy-copy-markers", app };
  }
  if (inDefault && entry.service === "tinycloud.sql" && path === TC_APPS_LEGACY_DATABASE && inside(TC_APPS_COPY_ACTIONS)) return { kind: "legacy-copy" };
  if (!inApplications) return undefined;
  if (entry.service === "tinycloud.kv" && path === TC_APPS_DISCOVERY_ROOT && inside(TC_APPS_CATALOG_READ_ACTIONS)) return { kind: "discovery" };
  const discovery = parseKey(path);
  if (entry.service === "tinycloud.kv" && discovery?.area === "discovery" && newApp(discovery.app) && inside(TC_APPS_DISCOVERY_ENTRY_ACTIONS)) return { kind: "app-discovery", app: discovery.app };
  const match = new RegExp(`^${TC_APPS_ID_PREFIX.replace(/\./g, "\\.")}([a-z][a-z0-9-]*)/(index|index-stale/)?$`).exec(path);
  if (!match || !newApp(match[1]!)) return undefined;
  if (entry.service === "tinycloud.kv" && inside(TC_APPS_RECORDS_ACTIONS)) {
    if (match[2] === undefined) return { kind: "app-records", app: match[1]! };
    if (match[2] === "index-stale/") return { kind: "app-copy-markers", app: match[1]! };
  }
  // A SQL path with no trailing slash is matched exactly, so the copy's path is the database itself.
  if (entry.service === "tinycloud.sql" && path === `${appRoot(match[1]!)}index` && inside(TC_APPS_COPY_ACTIONS)) return { kind: "app-copy", app: match[1]! };
  return undefined;
}

interface ApprovalScope {
  kind: TcAppsPermissionKind;
  space: string;
  path: string;
  actions: Set<string>;
}

/** Aggregate only identical scopes, preserving partial and mixed action sets. */
function approval(permissions: readonly unknown[]) {
  const scopes = new Map<string, ApprovalScope>();
  if (permissions.length === 0) return undefined;
  for (const permission of permissions) {
    const kind = tcAppsPermissionKind(permission);
    if (!kind) return undefined;
    const entry = permission as { space: string; service: string; path: string; actions: string[] };
    const key = `${entry.space}|${entry.service}|${entry.path}`;
    const scope = scopes.get(key) ?? { kind, space: entry.space, path: entry.path, actions: new Set<string>() };
    for (const action of entry.actions) scope.actions.add(action);
    scopes.set(key, scope);
  }
  return [...scopes.values()];
}

function searchApprovalReason(scopes: readonly ApprovalScope[]): string | undefined {
  let app: string | undefined;
  let records = false;
  let markers = false;
  let database: "app-copy" | "legacy-copy" | undefined;
  for (const { kind, space, actions } of scopes) {
    // The classified space also fixes the layout. The legacy database is shared, so it has no app name.
    if (space !== scopes[0]!.space) return undefined;
    if ("app" in kind) {
      if (app !== undefined && app !== kind.app) return undefined;
      app = kind.app;
    }
    let expected: readonly string[];
    switch (kind.kind) {
      case "app-records":
      case "legacy-app-read":
        records = true;
        expected = TC_APPS_CATALOG_READ_ACTIONS;
        break;
      case "app-copy-markers":
      case "legacy-copy-markers":
        markers = true;
        expected = kind.kind === "legacy-copy-markers" ? TC_APPS_RECORDS_ACTIONS : TC_APPS_SEARCH_MARKER_ACTIONS;
        break;
      case "app-copy":
      case "legacy-copy":
        database = kind.kind;
        expected = TC_APPS_COPY_ACTIONS;
        break;
      default:
        return undefined;
    }
    // A partial search approval can omit already-granted scopes, not actions within a scope.
    if (actions.size !== expected.length || !expected.every((action) => actions.has(action))) return undefined;
  }
  const target = app !== undefined && app.length <= 64 ? `the "${app}" TinyCloud app` : "this TinyCloud app";
  const copy = database === "legacy-copy" ? "the shared searchable copy for all older TinyCloud apps"
    : records ? "their searchable copy" : `the searchable copy for ${target}`;
  let reason = records ? `Lets this MCP app read your records in ${target}. ` : "";
  const upkeep = database ? `read and change ${copy}` : markers ? `update the search status for ${target}` : undefined;
  if (upkeep !== undefined) reason += `${records ? "It can also" : "Lets this MCP app"} ${upkeep}. `;
  return `${reason}This approval doesn't let it change or delete your original records.`;
}

export function tcAppsApprovalReason(permissions: readonly unknown[]): string | undefined {
  const scopes = approval(permissions);
  if (!scopes) return undefined;
  const search = searchApprovalReason(scopes);
  if (search !== undefined) return search;
  return scopes.map(({ kind, path, actions }) => {
    const authority: string[] = [];
    if (actions.has("tinycloud.kv/get") || actions.has("tinycloud.sql/read")) authority.push("read");
    if (actions.has("tinycloud.kv/list")) authority.push("list");
    if (actions.has("tinycloud.kv/put")) authority.push("add or change");
    if (actions.has("tinycloud.kv/del")) authority.push("delete");
    if (actions.has("tinycloud.sql/write")) authority.push("add, change or delete");
    if (actions.has("tinycloud.sql/schema")) authority.push("change the database schema for");
    const target = kind.kind === "legacy-copy" ? "the searchable copy of your personal records"
      : kind.kind === "legacy-catalog-read" ? "your existing app catalog"
      : kind.kind === "legacy-records" || kind.kind === "legacy-read" ? "your personal records"
      : kind.kind === "discovery" ? "your app list"
      : kind.kind === "app-discovery" ? `the app-list entry for ${kind.app}`
      : kind.kind === "app-records" || kind.kind === "legacy-app-read" ? `your personal records for ${kind.app}`
      : kind.kind === "app-copy-markers" || kind.kind === "legacy-copy-markers" ? `status markers for the searchable copy of your records for ${kind.app}`
      : `the searchable copy of your records for ${kind.app}`;
    return `Lets this MCP app ${authority.join(", ")} ${target} (${path}) in your TinyCloud ${kind.kind.startsWith("legacy-") ? "default" : "applications"} space.`;
  }).join(" ");
}

export function tcAppsApprovalMessage(permissions: readonly unknown[]): string | undefined {
  const reason = tcAppsApprovalReason(permissions);
  return reason === undefined ? undefined : `Open the approval link and approve the request on OpenKey. ${reason} I'll carry on after you approve.`;
}
