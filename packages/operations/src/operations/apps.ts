import { z } from "zod";
import type { PermissionEntry } from "@tinycloud/sdk-core";
import { evaluateOperationAuthority } from "../authority.js";
import { operationSpaceResolver } from "../secrets.js";
import { TC_APPS_CATALOG_READ_ACTIONS, TC_APPS_RECORDS_ACTIONS, TC_APPS_SEARCH_MARKER_ACTIONS } from "../tc-apps.js";
import type { OperationContext, OperationDefinition, OperationExecutionOutcome, OperationExposure, RuntimeOperationContext, TinyCloudPosture } from "../contract.js";
import { OPERATION_ERROR_CODES, operationError } from "../errors.js";
import { TC_APPS_RULES } from "../tc-apps/rules.generated.js";
import { appsDatabase, checkCopyKinds, copyPermission, hasCopyAuthority, queryCopy, syncCopyRows, type CopyRow } from "../tc-apps/copy.js";
import { decodeSqlInputValue, isSingleReadQuery, SqlOutputValueSchema, SqlParamsSchema } from "./sql.js";
import { appDiscoveryPermission, appRecordsPermission, type AppsPermission, type ReadRecord, appsFailure, appsKv, appsSpace, discoveryPermission, hasDiscoveryAccess, jsonBytes, listAppsKeys, markAppsKindStale, readAppsRecords, type AppsKv } from "../tc-apps/kv.js";
import { appRoot, catalogKey, catalogPrefix, copyKey, discoveryKey, legacyApp, newApp, parseKey, parsePrefix, recordPrefix, stalePrefix, TC_APPS_DISCOVERY_ROOT, TC_APPS_LEGACY_ROOT, type KeyParts, type Layout } from "../tc-apps/layout.js";
import { appsCopyState, appsNow, appsTimezone, validTimezone, withLocalOffset } from "../tc-apps/state.js";
import { catalogChangeAllowed, isObject, keyParts, KeySchema, newRecordFits, ObjectSchema, PrefixSchema, recordParts, recordWarnings, WriteInputSchema, type JsonObject, type WriteInput, type WriteOp } from "../tc-apps/records.js";

const LayoutSchema = z.enum(["legacy", "new"]);
const CopyStateSchema = z.enum(["present", "expired", "none"]);
const ContextInputSchema = z.object({
  timezone: z.string().refine(validTimezone, "An IANA timezone is required.").optional(),
  includeLegacy: z.boolean().optional().describe("Set true to discover both the current and original app lists, requesting missing read access one space at a time. Omit app to request only the lists."),
  app: z.string().refine(legacyApp, "A valid app id is required.").optional().describe("Pass one personal app id to request access to its records and app list together."),
  access: z.enum(["read", "change"]).default("change").describe("Use read for a question that changes nothing; change requests the app's supported write access too."),
}).strict();
const DaySchema = z.string().date();
const RangeSchema = z.object({
  app: z.string().refine(legacyApp).describe("Personal app id from context."),
  kind: z.string().regex(/^[a-z0-9-]+$/).describe("Exact record kind from the app's catalog."),
  from: DaySchema.describe("First local day, YYYY-MM-DD (inclusive)."),
  to: DaySchema.describe("Last local day, YYYY-MM-DD (inclusive). Use the same date for one day."),
  after: z.string().min(1).optional().describe("For continuation only: pass nextAfter from the previous page of this range."),
});
type RecordRange = z.infer<typeof RangeSchema>;
const KeyReadSchema = z.object({ prefixes: z.array(PrefixSchema).optional(), keys: z.array(KeySchema).max(100).optional() });
const monthNumber = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
// MCP requires a single object schema. Keep the two read modes mutually exclusive.
const ReadInputSchema = KeyReadSchema.extend(RangeSchema.partial().shape).strict().refine(
  (input): input is RecordRange | z.infer<typeof KeyReadSchema> => {
    const { app, kind, from, to, after } = input;
    if (app === undefined && kind === undefined && from === undefined && to === undefined && after === undefined) return true;
    return app !== undefined && kind !== undefined && from !== undefined && to !== undefined &&
      input.prefixes === undefined && input.keys === undefined && from <= to;
  }, "Use app, kind, from and to for an ordered date range, or use keys and prefixes separately.",
);
const RecordSchema = z.object({ key: z.string(), value: ObjectSchema, etag: z.string().min(1) }).strict();
const ReadRecordSchema = z.union([RecordSchema, z.object({ key: z.string(), outcome: z.enum(["NOT_FOUND", "MALFORMED"]) }).strict()]);
const AppSchema = z.object({ app: z.string(), layout: LayoutSchema, title: z.string().optional(), copy: CopyStateSchema }).strict();
const ContextOutputSchema = z.object({
  rules: z.string(), now: z.string(), utc: z.string().describe("The same instant in UTC, e.g. 2026-11-03T12:30:00Z."), timezone: z.string().nullable(),
  apps: z.array(AppSchema),
  legacy: z.enum(["listed", "not_approved"]),
  discovery: z.enum(["listed", "not_approved"]),
  catalog: z.object({ keys: z.array(z.string()), records: z.array(ReadRecordSchema) }).strict(),
}).strict();
const ReadOutputSchema = z.object({
  lists: z.array(z.object({ prefix: z.string(), keys: z.array(z.string()) }).strict()),
  records: z.array(ReadRecordSchema),
  truncated: z.literal(true).optional(),
  remainingKeys: z.array(z.string()).optional(),
  coverage: RangeSchema.extend({ layout: LayoutSchema, complete: z.boolean(), undated: z.number().int().nonnegative() }).strict().optional(),
  nextAfter: z.string().optional(),
}).strict();
const OpOutcomeSchema = z.object({
  key: z.string(), outcome: z.enum(["ok", "EXISTS", "CHANGED", "CATALOG_CHANGE", "INVALID", "NOT_FOUND", "TIMEZONE_REQUIRED", ...OPERATION_ERROR_CODES]),
  etag: z.string().optional(), value: ObjectSchema.optional(), steps: z.array(z.enum(["written", "deleted"])).optional(), warnings: z.array(z.string()).optional(),
}).strict();
const WriteOutputSchema = z.object({ ops: z.array(OpOutcomeSchema) }).strict();
const CopyKindSchema = z.object({ app: z.string().refine(legacyApp), kind: z.string().regex(/^[a-z0-9-]+$/) }).strict();
const QueryInputSchema = z.object({
  layout: LayoutSchema.default("new").describe("Use the app's layout from context; omitted means new."),
  kinds: z.array(CopyKindSchema).min(1), sql: z.string().min(1).max(64 * 1024).refine(isSingleReadQuery, "SQL must be one SELECT or WITH query."), params: SqlParamsSchema.optional(),
}).strict().superRefine((input, context) => {
  if (input.kinds.some((kind) => kind.app !== input.kinds[0]!.app)) context.addIssue({ code: "custom", path: ["kinds"], message: "One query covers one app; query each app separately." });
  if (input.layout === "new" && !newApp(input.kinds[0]!.app)) context.addIssue({ code: "custom", path: ["kinds", 0, "app"], message: "That app name is reserved or invalid." });
  if (input.layout === "new" && input.kinds.some((kind) => kind.kind === "catalog" || kind.kind === "index-stale")) context.addIssue({ code: "custom", path: ["kinds"], message: "catalog and index-stale are not kinds." });
});
const QueryOutputSchema = z.union([
  z.object({ kinds: z.array(CopyKindSchema.extend({ records: z.number().int().nonnegative() })), columns: z.array(z.string()), rows: z.array(z.array(SqlOutputValueSchema)), rowCount: z.number().int().nonnegative() }).strict(),
  z.object({ outcome: z.literal("COPY_PARTIAL"), remaining: z.array(CopyKindSchema) }).strict(),
]);
type QueryInput = z.input<typeof QueryInputSchema>;
export type QueryOutput = z.infer<typeof QueryOutputSchema>;
type ContextInput = z.input<typeof ContextInputSchema>;
export type ContextOutput = z.infer<typeof ContextOutputSchema>;
type ReadInput = z.infer<typeof ReadInputSchema>;
export type ReadOutput = z.infer<typeof ReadOutputSchema>;
export type WriteOutput = z.infer<typeof WriteOutputSchema>;
type OpOutcome = z.infer<typeof OpOutcomeSchema>;
/** Leave room for rules, app names and the envelope under the hosted 100,000-character cap. */
const CONTEXT_CATALOG_BUDGET = 60_000;
const POSTURES: readonly TinyCloudPosture[] = ["owner-openkey", "delegate-session", "local-owner-key"];
const EXPOSURE: OperationExposure = {
  cli: { status: "excluded", reason: "Personal apps use the hosted connector; the CLI skill keeps its existing commands." },
  mcp: { status: "required" }, skill: { status: "required" }, docs: { status: "required" },
};

/** One entry per distinct scope. Discovery mutations are exact-key grants; writing one also reads the app's own catalog. */
function scopesFor(context: RuntimeOperationContext, targets: readonly string[], forWrite = false) {
  const entries = new Map<string, AppsPermission>();
  const actions = forWrite ? undefined : TC_APPS_CATALOG_READ_ACTIONS;
  const add = (entry: AppsPermission) => entries.set(`${entry.space}|${entry.path}|${entry.service}`, entry);
  for (const target of targets) {
    const parts = parseKey(target);
    const prefix = parts === undefined ? parsePrefix(target) : undefined;
    if (parts?.area === "discovery") {
      add(forWrite ? appDiscoveryPermission(context, parts.app) : discoveryPermission(context));
      if (forWrite) add(appRecordsPermission(context, parts.app));
    }
    else if (parts?.layout === "legacy" || prefix?.layout === "legacy") {
      add(!forWrite && target.startsWith(`${TC_APPS_LEGACY_ROOT}catalog/`)
        ? discoveryPermission(context, "legacy")
        : appRecordsPermission(context, parts?.app ?? prefix?.app ?? "", actions, "legacy"));
    }
    else if (prefix?.discovery) add(discoveryPermission(context));
    else if (parts !== undefined || prefix?.app !== undefined) add(appRecordsPermission(context, (parts?.app ?? prefix!.app)!, actions));
  }
  if (!forWrite) return [...entries.values()];
  const resolve = operationSpaceResolver(context.runtime!.node, context.summary.space);
  return [...entries.values()].map((entry) => {
    // A folder grant must include list. Upgrade a reader to the app's complete
    // change scope; only an exact discovery key can request put by itself.
    if (entry.path.endsWith("/")) return entry;
    const actions = entry.actions.filter((action) => !evaluateOperationAuthority(context.runtime!.granted as unknown as readonly PermissionEntry[], [{ ...entry, actions: [action] }], resolve).satisfied);
    return actions.length > 0 ? { ...entry, actions } : entry;
  });
}
/**
 * OpenKey signs one space per approval, and the two app lists live in different spaces (applications; default for the
 * original layout), so the original layout's list cannot ride along with a call's own scopes. It is asked for as a second
 * step: once `wanted` is granted and the original list is still not readable, the next call asks for that list alone.
 * A connection that already reads it (including a legacy-only one) is unchanged.
 */
function withLegacyDiscoveryNext(context: RuntimeOperationContext, wanted: readonly AppsPermission[]): AppsPermission[] {
  if (hasDiscoveryAccess(context, "legacy", true)) return [...wanted];
  const resolve = operationSpaceResolver(context.runtime!.node, context.summary.space);
  if (!evaluateOperationAuthority(context.runtime!.granted as unknown as readonly PermissionEntry[], wanted as never, resolve).satisfied) return [...wanted];
  return [discoveryPermission(context, "legacy")];
}
const contextAuthority = async (context: RuntimeOperationContext, input: ContextInput) => {
  const { app, access } = input;
  if (input.includeLegacy) {
    // OpenKey signs one space at a time. Discover both layouts before requesting a named app's records.
    for (const candidate of ["new", "legacy"] as const) {
      if (!hasDiscoveryAccess(context, candidate, true)) return [discoveryPermission(context, candidate)];
    }
  }
  const layout = app === undefined ? undefined : await existingLayout(context, app);
  const actions = access === "read" ? TC_APPS_CATALOG_READ_ACTIONS : undefined;
  if (app === undefined || layout === "legacy") {
    const layouts = (["new", "legacy"] as const).filter((candidate) => hasDiscoveryAccess(context, candidate, true));
    const discovery = layouts.length ? layouts.map((candidate) => discoveryPermission(context, candidate)) : [discoveryPermission(context)];
    if (app === undefined) return discovery;
    return [...discovery, appRecordsPermission(context, app, actions, "legacy")];
  }
  const wanted = [discoveryPermission(context),
    ...(access === "read" ? [] : [appDiscoveryPermission(context, app)]),
    appRecordsPermission(context, app, actions)];
  // A missing entry cannot rule out a same-named app in the original layout.
  return layout === "new" ? wanted : withLegacyDiscoveryNext(context, wanted);
};
// The kernel passes the same freshly parsed input to planning and execution.
// Bind the read to the approved layout even if discovery changes between them.
const plannedLayouts = new WeakMap<OperationContext, { input: RecordRange; layout: Layout | undefined }>();
const readAuthority = async (context: RuntimeOperationContext, input: ReadInput) => {
  if (!("app" in input)) return scopesFor(context, [...(input.prefixes ?? []), ...(input.keys ?? [])]);
  const layout = await existingLayout(context, input.app);
  plannedLayouts.set(context, { input, layout });
  if (layout) return [appRecordsPermission(context, input.app, TC_APPS_CATALOG_READ_ACTIONS, layout)];
  // Discover before requesting records. Never default an unseen app to an empty new folder.
  if (newApp(input.app) && !hasDiscoveryAccess(context)) return [discoveryPermission(context)];
  if (!hasDiscoveryAccess(context, "legacy")) return [discoveryPermission(context, "legacy")];
  return [];
};
/** Creating an app (its catalog or discovery entry, no ETag) first reads the original layout's list, so a same-named older app is found and kept. */
const writeAuthority = async (context: RuntimeOperationContext, input: WriteInput) => {
  const scopes = scopesFor(
    context,
    input.ops.flatMap((op) => op.op === "move" ? [op.from, op.to] : [op.key]),
    true,
  );
  const createsApp = input.ops.some((op) => {
    if (op.op !== "put" || op.etag !== undefined) return false;
    const parts = parseKey(op.key);
    return parts?.layout === "new" && (parts.area === "discovery" || (parts.area === "catalog" && parts.kind === undefined));
  });
  return createsApp ? withLegacyDiscoveryNext(context, scopes) : scopes;
};
const queryAuthority = async (context: RuntimeOperationContext, input: QueryInput) => {
  const app = input.kinds[0]!.app;
  const { layout } = input;
  const records = appRecordsPermission(context, app, TC_APPS_CATALOG_READ_ACTIONS, layout);
  if (layout === "legacy") records.path = `${TC_APPS_LEGACY_ROOT}${app}/`;
  return [
    records,
    {
      ...records,
      path: stalePrefix(app, layout),
      // A folder approval includes list. In the legacy layout the record folder doesn't cover marker reads.
      actions: [...(layout === "legacy" ? TC_APPS_RECORDS_ACTIONS : TC_APPS_SEARCH_MARKER_ACTIONS)],
    },
    copyPermission(context, app, layout),
  ];
};

/** A readable discovery entry takes precedence, just as in the CLI; otherwise retain an existing legacy catalog. */
async function existingLayout(context: OperationContext, app: string): Promise<Layout | undefined> {
  if (newApp(app)) {
    const permission = { ...appDiscoveryPermission(context, app), actions: ["tinycloud.kv/get"] };
    if (evaluateOperationAuthority(context.runtime!.granted as unknown as readonly PermissionEntry[], [permission], operationSpaceResolver(context.runtime!.node, context.summary.space)).satisfied) {
      const entry = (await readAppsRecords(appsKv(context), [discoveryKey(app)]))[0]!;
      if ("value" in entry || entry.outcome === "MALFORMED") return "new";
    }
  }
  if (hasDiscoveryAccess(context, "legacy")) {
    const entry = (await readAppsRecords(appsKv(context, "legacy"), [catalogKey(app, undefined, "legacy")]))[0]!;
    if ("value" in entry || entry.outcome === "MALFORMED") return "legacy";
  }
  return undefined;
}

const contextDefinition: OperationDefinition<ContextInput, ContextOutput> = {
  id: "tinycloud.apps.context", version: 1, title: "Personal apps context",
  description: "Read the connected user's list of personal apps, local time and record-handling rules. Call first when the user requests a personal-record task. Supplying an IANA timezone saves or replaces their timezone setting for later calls. Do not use personal records to store credentials, payment-card data, government identifiers or protected health information.",
  input: ContextInputSchema, output: ContextOutputSchema, effects: ["read", "local_write"], runtime: "authenticated", postures: POSTURES, exposure: EXPOSURE,
  sensitivity: { input: ["/timezone"], output: ["/apps", "/catalog", "/timezone", "/now"] }, authority: contextAuthority, execute: executeContext,
};
const readDefinition: OperationDefinition<ReadInput, ReadOutput> = {
  id: "tinycloud.apps.read", version: 1, title: "Read personal records", description: "For dates or totals use app, kind, from and to (inclusive local log dates or item creation dates), not folder guesses. Continue with nextAfter as after. Incomplete coverage is not zero. Otherwise list prefixes or read up to 100 keys with ETags; follow remainingKeys if truncated. Read fresh before answering or editing.",
  input: ReadInputSchema, output: ReadOutputSchema, effects: ["read"], runtime: "authenticated", postures: POSTURES, exposure: EXPOSURE,
  sensitivity: { input: ["/prefixes", "/keys", "/app", "/kind", "/from", "/to", "/after"], output: ["/lists", "/records", "/coverage", "/nextAfter", "/remainingKeys"] }, authority: readAuthority, execute: executeRead,
};
const writeDefinition: OperationDefinition<WriteInput, WriteOutput> = {
  id: "tinycloud.apps.write", version: 1, title: "Write personal records", description: "Run 1–10 personal-record puts, moves or requested deletes in order. Every value must omit top-level by, including when editing or moving a read-back record; the server supplies it. Omit an ETag to create; supply the read ETag to replace. Catalog writes may precede their records in the same call. Inspect every outcome and any completed move steps before retrying.",
  input: WriteInputSchema, output: WriteOutputSchema, effects: ["destructive"], runtime: "authenticated", postures: POSTURES, exposure: EXPOSURE,
  sensitivity: { input: ["/ops"], output: ["/ops"] }, authority: writeAuthority, execute: executeWrite,
};
const queryDefinition: OperationDefinition<QueryInput, QueryOutput> = {
  id: "tinycloud.apps.query", version: 1, title: "Query personal records", description: "Answer the user's question over one app's personal records using an optional searchable copy. Approval covers reading records and maintaining the copy and its status markers, not changing records. Name the app and every kind covered. The server refreshes the derived SQL copy as needed before running one SELECT or WITH query with bound params. COPY_PARTIAL means the answer is incomplete; continue with the remaining kinds before answering.",
  input: QueryInputSchema, output: QueryOutputSchema, effects: ["read", "write"], runtime: "authenticated", postures: POSTURES, exposure: EXPOSURE,
  sensitivity: { input: ["/kinds", "/sql", "/params"], output: ["/kinds", "/rows", "/remaining"] }, authority: queryAuthority, execute: executeQuery,
};

export const appsOperationDefinitions = [contextDefinition, readDefinition, writeDefinition, queryDefinition] as const;

async function readAppsRecordsChunked(kv: AppsKv, keys: readonly string[]): Promise<ReadRecord[]> {
  if (keys.length === 0) return [];
  const chunks: string[][] = [];
  for (let offset = 0; offset < keys.length; offset += 100) chunks.push(keys.slice(offset, offset + 100));
  return (await Promise.all(chunks.map((chunk) => readAppsRecords(kv, chunk)))).flat();
}

async function executeContext(context: OperationContext, input: ContextInput): Promise<OperationExecutionOutcome<ContextOutput>> {
  const parsed = ContextInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: operationError("INPUT_INVALID", "Provide a valid app id, access mode and IANA timezone.") };
  try {
    const timezone = await appsTimezone(context.summary.profile, parsed.data.timezone);
    const legacy = hasDiscoveryAccess(context, "legacy", true);
    const discovery = hasDiscoveryAccess(context, "new", true);
    const [legacyData, discovered] = await Promise.all([
      (async () => {
        if (!legacy) return { keys: [] as string[], read: [] as ReadRecord[] };
        const legacyKv = appsKv(context, "legacy");
        const keys = (await listAppsKeys(legacyKv, `${TC_APPS_LEGACY_ROOT}catalog/`)).filter((key) => parseKey(key)?.area === "catalog");
        const read = await readAppsRecordsChunked(legacyKv, keys);
        return { keys, read };
      })(),
      discovery ? discoveredApps(appsKv(context)) : Promise.resolve(new Map<string, string | undefined>()),
    ]);
    const { keys, read } = legacyData;
    const appCatalogs = read.filter((record) => { const parts = keyParts(record.key); return parts.area === "catalog" && parts.kind === undefined; });
    // Past the budget only app catalogs are inlined; kind catalogs stay listed in keys for tinycloud_apps_read.
    const records = JSON.stringify(read).length <= CONTEXT_CATALOG_BUDGET ? read : appCatalogs;
    const apps = new Map<string, { layout: Layout; title?: string }>();
    for (const record of appCatalogs) {
      const title = "value" in record ? record.value.title : undefined;
      apps.set(keyParts(record.key).app, { layout: "legacy", ...(typeof title === "string" ? { title } : {}) });
    }
    for (const [app, title] of discovered) {
      apps.set(app, { layout: "new", ...(title === undefined ? {} : { title }) });
    }
    const listed = await Promise.all([...apps].sort(([a], [b]) => a.localeCompare(b)).map(async ([app, entry]) => ({
      app, ...entry, copy: await appsCopyState(context.summary.profile, app, appsSpace(context, entry.layout), entry.layout),
    })));
    const instant = new Date();
    return { status: "ok", output: { rules: TC_APPS_RULES, now: appsNow(timezone, instant), utc: instant.toISOString().replace(/\.\d{3}Z$/, "Z"), timezone, apps: listed, legacy: legacy ? "listed" : "not_approved", discovery: discovery ? "listed" : "not_approved", catalog: { keys, records } } };
  } catch (error) { return { status: "error", error: appsFailure(error) }; }
}
/** Every app with a discovery entry, with its title when the entry is well formed. */
async function discoveredApps(kv: AppsKv): Promise<Map<string, string | undefined>> {
  const apps = new Map<string, string | undefined>();
  const keys = (await listAppsKeys(kv, TC_APPS_DISCOVERY_ROOT)).filter((key) => parseKey(key)?.area === "discovery");
  for (const record of await readAppsRecordsChunked(kv, keys)) {
    const parts = parseKey(record.key) as KeyParts;
    apps.set(parts.app, "value" in record && typeof record.value.title === "string" ? record.value.title : undefined);
  }
  return apps;
}
// For short log ranges list only the months involved. Items span states, and a
// long range should cost one paginated kind listing, not years of empty calls.
function* rangePrefixes(prefix: string, range: RecordRange, log: boolean) {
  const first = monthNumber(range.from);
  const last = monthNumber(range.to);
  if (!log || last - first >= 12) {
    yield prefix;
    return;
  }
  for (let m = first; m <= last; m++) {
    const folder = `${prefix}${String(Math.floor(m / 12)).padStart(4, "0")}-${String(m % 12 + 1).padStart(2, "0")}/`;
    if (!range.after || folder > range.after || range.after.startsWith(folder)) yield folder;
  }
}

async function readRange(context: OperationContext, range: RecordRange, layout: Layout | undefined): Promise<OperationExecutionOutcome<ReadOutput>> {
  const { app, kind, from, to, after } = range;
  if (!layout) return { status: "error", error: operationError("INPUT_INVALID", "App not found. Check the app list in tinycloud_apps_context.") };
  const kv = appsKv(context, layout);
  const [catalog] = await readAppsRecords(kv, [catalogKey(app, kind, layout)]);
  if (!catalog || !("value" in catalog) || catalog.value.app !== app || catalog.value.kind !== kind ||
      (catalog.value.shape !== "log" && catalog.value.shape !== "item")) {
    return { status: "error", error: operationError("INPUT_INVALID", "No matching kind catalog. Check the app and kind before answering.") };
  }

  // The ID carries the owner's local day. `at` can be a UTC timestamp on another day.
  const prefix = recordPrefix(app, kind, layout);
  const log = catalog.value.shape === "log";
  const recordDay = (key: string) => {
    const parts = parseKey(key);
    if (parts?.area !== "record" || !key.startsWith(prefix)) return undefined;
    const day = parts.id.slice(0, 10);
    if (log && parts.folder !== day.slice(0, 7)) return undefined;
    return DaySchema.safeParse(day).success ? day : undefined;
  };
  if (after) {
    const day = recordDay(after);
    if (!day || day < from || day > to) {
      return { status: "error", error: operationError("INPUT_INVALID", "Use nextAfter from the same app, kind and date range.") };
    }
  }

  const keys: string[] = [];
  let undated = 0;
  pages: for (const folder of rangePrefixes(prefix, range, log)) {
    const listed = await listAppsKeys(kv, folder);
    for (const key of listed.sort()) {
      if (after && key <= after) continue;
      const day = recordDay(key);
      if (!day) { undated++; continue; }
      if (day < from || day > to) continue;
      keys.push(key);
      if (keys.length > 100) break pages;
    }
  }
  const more = keys.length > 100;
  if (more) keys.pop();
  const records = await readAppsRecords(kv, keys);
  const complete = !more && !undated && records.every((record) => "value" in record && isObject(record.value.data));
  return { status: "ok", output: {
    lists: [], records, coverage: { ...range, layout, complete, undated },
    ...(more ? { truncated: true, nextAfter: keys[keys.length - 1]! } : {}),
  } };
}

async function executeRead(context: OperationContext, input: ReadInput): Promise<OperationExecutionOutcome<ReadOutput>> {
  const parsed = ReadInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: operationError("INPUT_INVALID", parsed.error.issues[0]!.message) };
  try {
    if ("app" in parsed.data) {
      const plan = plannedLayouts.get(context);
      const layout = plan?.input === input ? plan.layout : await existingLayout(context, parsed.data.app);
      return await readRange(context, parsed.data, layout);
    }
    const prefixes = parsed.data.prefixes ?? [];
    const requested = parsed.data.keys ?? [];
    // A batch needs one grant covering all its keys. The app list and each app can be approved separately, so each
    // gets its own batch; the original layout's records grant also covers its catalog, so those keys share one.
    const batches = new Map<string, { layout: Layout; keys: string[] }>();
    for (const key of requested) {
      const { layout, area, app } = keyParts(key);
      const scope = layout === "legacy" ? TC_APPS_LEGACY_ROOT : area === "discovery" ? TC_APPS_DISCOVERY_ROOT : appRoot(app);
      const batch = batches.get(scope);
      if (batch) batch.keys.push(key);
      else batches.set(scope, { layout, keys: [key] });
    }
    const [lists, batchRecords] = await Promise.all([
      Promise.all(prefixes.map(async (prefix) => ({
        prefix,
        keys: await listAppsKeys(appsKv(context, parsePrefix(prefix)!.layout), prefix),
      }))),
      Promise.all([...batches.values()].map(({ layout, keys }) => readAppsRecords(appsKv(context, layout), keys))),
    ]);
    const found = new Map<string, ReadRecord>();
    for (const records of batchRecords) {
      for (const record of records) found.set(record.key, record);
    }
    return { status: "ok", output: { lists, records: requested.map((key) => found.get(key)!) } };
  } catch (error) { return { status: "error", error: appsFailure(error) }; }
}

async function executeQuery(context: OperationContext, input: QueryInput): Promise<OperationExecutionOutcome<QueryOutput>> {
  const parsed = QueryInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: operationError("INPUT_INVALID", "Name one app and its kinds and supply one read-only SELECT or WITH query with bound parameters.") };
  try {
    const app = parsed.data.kinds[0]!.app;
    const { layout } = parsed.data;
    const db = appsDatabase(context, app, layout);
    const unique = [...new Map(parsed.data.kinds.map((kind) => [`${kind.app}/${kind.kind}`, kind])).values()];
    const checked = await checkCopyKinds(appsKv(context, layout), db, unique, Date.now, layout);
    if ("outcome" in checked) return { status: "ok", output: checked };
    const result = await queryCopy(db, parsed.data.sql, (parsed.data.params ?? []).map(decodeSqlInputValue), layout);
    return { status: "ok", output: { ...checked, ...result, columns: [...result.columns], rows: result.rows.map((row) => [...row]) } };
  } catch (error) { return { status: "error", error: appsFailure(error) }; }
}

interface Touched { layout: Layout; app: string; kind: string; owners: OpOutcome[] }
interface CopyBatch { layout: Layout; app: string; rows: Map<string, CopyRow> }

async function executeWrite(context: OperationContext, input: WriteInput): Promise<OperationExecutionOutcome<WriteOutput>> {
  // Validate the entire batch before obtaining a handle or executing its first op.
  const parsed = WriteInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: operationError("INPUT_INVALID", "Every op must have a valid personal-record key and JSON record, catalog or discovery value.", { details: { issues: parsed.error.issues.map(({ path, message }) => ({ path, message })) } }) };
  // Without read access to the app list the entry check is skipped rather than asking for another approval.
  const listReadable = hasDiscoveryAccess(context);
  let timezone: string | null;
  try { timezone = await appsTimezone(context.summary.profile); }
  catch (error) { return { status: "error", error: appsFailure(error) }; }
  const ops: OpOutcome[] = [];
  const touched = new Map<string, Touched>();
  const batches = new Map<string, CopyBatch>();
  const refresh: { layout: Layout; app: string; key: string }[] = [];
  for (const op of parsed.data.ops) {
    const key = op.op === "move" ? op.to : op.key;
    const parts = keyParts(key);
    let outcome: OpOutcome;
    try {
      const createsNewApp = parts.layout === "new" && op.op === "put" && op.etag === undefined &&
        (parts.area === "discovery" || (parts.area === "catalog" && parts.kind === undefined));
      outcome = createsNewApp && await existingLayout(context, parts.app) === "legacy"
        ? { key, outcome: "INVALID", warnings: ["This app already exists in the legacy layout; keep its existing keys."] }
        : await writeOne(appsKv(context, parts.layout), op, timezone, listReadable);
    }
    catch (error) { outcome = { key, outcome: appsFailure(error).code }; }
    ops.push(outcome);
    if (parts.area === "discovery" || !(outcome.outcome === "ok" || outcome.steps?.includes("written"))) continue;
    const changedKeys = op.op === "move" ? [outcome.key, op.from] : [outcome.key];
    if (op.op === "move" && !outcome.steps?.includes("deleted")) refresh.push({ layout: parts.layout, app: parts.app, key: op.from });
    for (const changed of changedKeys) {
      const changedParts = keyParts(changed);
      if (changedParts.area === "record") {
        const name = `${changedParts.layout}/${changedParts.app}`;
        const batch = batches.get(name) ?? { layout: changedParts.layout, app: changedParts.app, rows: new Map() };
        batch.rows.set(changed, { k: copyKey(changedParts.app, changed, changedParts.layout), ...(changed === outcome.key && op.op !== "delete" && outcome.value ? { r: outcome.value } : {}) });
        batches.set(name, batch);
      }
      if (changedParts.area === "stale" || changedParts.area === "discovery" || changedParts.kind === undefined) continue;
      const marker = `${changedParts.layout}/${changedParts.app}/${changedParts.kind}`;
      const entry = touched.get(marker) ?? { layout: changedParts.layout, app: changedParts.app, kind: changedParts.kind, owners: [] };
      if (!entry.owners.includes(outcome)) entry.owners.push(outcome);
      touched.set(marker, entry);
    }
  }
  // Upkeep must never erase committed outcomes or turn a refusal into an approval loop.
  const synced = new Set<string>();
  let upkeepWarning: string | undefined;
  try {
    for (const [name, batch] of batches) {
      const { app, layout } = batch;
      if (!hasCopyAuthority(context, app, layout)) continue;
      const sources = refresh.filter((entry) => entry.app === app && entry.layout === layout).map((entry) => entry.key);
      for (const record of await readAppsRecords(appsKv(context, layout), sources)) {
        const k = copyKey(app, record.key, layout);
        if ("value" in record) batch.rows.set(record.key, { k, r: record.value });
        else if (record.outcome === "NOT_FOUND") batch.rows.set(record.key, { k });
        else throw new Error("A move source is malformed.");
      }
      await syncCopyRows(appsDatabase(context, app, layout), [...batch.rows.values()]);
      synced.add(name);
    }
  } catch (error) {
    const failure = appsFailure(error);
    upkeepWarning = failure.details?.reason === "copy_unavailable"
      ? "The record changed, but the fast copy needs the node team. Answer from records; do not retry or ask for another approval."
      : `The record changed, but fast-copy upkeep failed (${failure.code}); its kind is marked stale.`;
  }
  for (const { layout, app, kind, owners } of touched.values()) {
    if (upkeepWarning) for (const owner of owners) (owner.warnings ??= []).push(upkeepWarning);
    if (synced.has(`${layout}/${app}`) && batches.get(`${layout}/${app}`)!.rows.size > 0) continue;
    try { await markAppsKindStale(appsKv(context, layout), app, kind, appsNow(timezone), layout); }
    catch (error) {
      const code = appsFailure(error).code;
      for (const owner of owners) (owner.warnings ??= []).push(`The record changed, but its fast-copy stale mark failed (${code}); rebuild this kind before relying on the copy.`);
    }
  }
  return { status: "ok", output: { ops } };
}

async function conflict(kv: AppsKv, key: string, outcome: "EXISTS" | "CHANGED" | "CATALOG_CHANGE"): Promise<OpOutcome> {
  const current = (await readAppsRecords(kv, [key]))[0]!;
  if ("outcome" in current) return { key, outcome: current.outcome === "NOT_FOUND" ? "NOT_FOUND" : "INVALID", ...(current.outcome === "MALFORMED" ? { warnings: ["The stored value is not a JSON object."] } : {}) };
  return { ...current, outcome };
}
async function writeOne(kv: AppsKv, op: WriteOp, timezone: string | null, listReadable: boolean): Promise<OpOutcome> {
  const key = op.op === "move" ? op.to : op.key;
  const parts = keyParts(key);
  if (parts.area === "discovery") return writeDiscovery(kv, op, parts.app);
  const catalog = parts.area === "catalog" ? parts : undefined;
  if (!catalog && timezone === null) return { key, outcome: "TIMEZONE_REQUIRED" };
  let prefetchedAppCatalog: ReadRecord | undefined;
  let prefetchedKindCatalog: ReadRecord | undefined;
  if (parts.area === "record") {
    const appCatalogKey = catalogKey(parts.app, undefined, parts.layout);
    const needsDiscovery = parts.layout === "new" && op.op === "put" && op.etag === undefined && listReadable;
    const needsKindCatalog = op.op !== "delete";
    // Discovery and app records can be covered by separate approvals. A batch
    // needs one grant covering all its keys, so keep discovery in its own read.
    const [prefetched, discovery] = await Promise.all([
      readAppsRecords(kv, [
        appCatalogKey,
        ...(needsKindCatalog ? [catalogKey(parts.app, recordParts(key).kind, parts.layout)] : []),
      ]),
      needsDiscovery ? readAppsRecords(kv, [discoveryKey(parts.app)]) : undefined,
    ]);
    prefetchedAppCatalog = prefetched[0]!;
    prefetchedKindCatalog = needsKindCatalog ? prefetched[1]! : undefined;
    const prefetchedDiscovery = discovery?.[0];
    // Every change to a record (create, replace, move, delete) needs the app's own catalog record, so a folder that holds
    // another app's files can never be edited as a generic app.
    if (!("value" in prefetchedAppCatalog)) {
      return { key, outcome: "INVALID", warnings: ["Records can only be changed in an app that has a catalog record."] };
    }
    // An app is switched on by its discovery entry: a record written before it would be missing from the app list and from the CLI's view of the app.
    if (prefetchedDiscovery !== undefined && !("value" in prefetchedDiscovery)) {
      return { key, outcome: "INVALID", warnings: [`${parts.app} has no discovery entry yet: write its entry (after its first kind) before its first record.`] };
    }
  }
  if (op.op === "delete") {
    const deleted = await kv.delete(key, op.etag === undefined ? {} : { ifMatch: op.etag });
    if (deleted.ok) return { key, outcome: "ok" };
    if (deleted.error.code === "KV_PRECONDITION_FAILED") return conflict(kv, key, "CHANGED");
    if (deleted.error.code === "KV_NOT_FOUND") return { key, outcome: "NOT_FOUND" };
    return { key, outcome: appsFailure(deleted.error).code };
  }
  let value: JsonObject = { ...op.value, by: "tinycloud-mcp" };
  let kind: JsonObject | undefined;
  if (catalog) {
    if (catalog.kind !== undefined) {
      const app = (await readAppsRecords(kv, [catalogKey(parts.app, undefined, parts.layout)]))[0]!;
      if (!("value" in app)) return { key, outcome: "INVALID", warnings: ["A kind requires its app's catalog record."] };
    } else if (parts.layout === "new" && op.op === "put" && op.etag === undefined) {
      const manifest = (await readAppsRecords(kv, [`${appRoot(parts.app)}manifest.json`]))[0]!;
      if ("value" in manifest || manifest.outcome !== "NOT_FOUND") {
        return { key, outcome: "INVALID", warnings: [`${appRoot(parts.app)} already holds another app's own files (manifest.json). Use a different app name.`] };
      }
    }
    if (op.op === "put" && op.etag !== undefined) {
      const current = (await readAppsRecords(kv, [key]))[0]!;
      if (!("value" in current)) return { key, outcome: current.outcome === "NOT_FOUND" ? "NOT_FOUND" : "INVALID" };
      if (current.etag !== op.etag) return { ...current, outcome: "CHANGED" };
      if (!catalogChangeAllowed(current.value, value)) return { ...current, outcome: "CATALOG_CHANGE" };
    }
  } else {
    const app = prefetchedAppCatalog!;
    const kindRecord = prefetchedKindCatalog!;
    if ("value" in kindRecord) kind = kindRecord.value;
    if (op.op === "put" && op.etag === undefined) {
      if (!("value" in app) || !kind) return { key, outcome: "INVALID", warnings: ["A new record requires its app and kind catalog records."] };
      if (!newRecordFits(key, kind)) return { key, outcome: "INVALID", warnings: ["The new record key does not fit its kind's shape."] };
    }
    if (value.v === undefined && kind?.v === undefined) {
      const existing = (await readAppsRecords(kv, [op.op === "move" ? op.from : key]))[0]!;
      if ("value" in existing && typeof existing.value.v === "number") value.v = existing.value.v;
      else return { key, outcome: "INVALID", warnings: ["The record's version cannot be defaulted without a kind catalog or existing record version."] };
    }
    value = { ...value, v: value.v ?? kind!.v!, at: typeof value.at === "string" ? withLocalOffset(value.at, timezone!) : appsNow(timezone) };
  }
  const warnings = catalog ? catalogWarnings(value) : recordWarnings(key, value, kind);
  const bytes = jsonBytes(value);
  if (op.op === "move") {
    const steps: ("written" | "deleted")[] = [];
    let etag: string | undefined;
    try {
      const written = await kv.put(op.to, bytes, { ifNoneMatch: "*" });
      if (!written.ok) {
        if (written.error.code === "KV_PRECONDITION_FAILED") return { ...await conflict(kv, op.to, "EXISTS"), steps, warnings };
        return { key, outcome: appsFailure(written.error).code, steps, warnings };
      }
      steps.push("written");
      etag = written.data.headers.etag;
      const deleted = await kv.delete(op.from, { ifMatch: op.etag });
      if (!deleted.ok) return { key, value, etag, steps, warnings, outcome: deleted.error.code === "KV_PRECONDITION_FAILED" ? "CHANGED" : deleted.error.code === "KV_NOT_FOUND" ? "NOT_FOUND" : appsFailure(deleted.error).code };
      steps.push("deleted");
      return { key, outcome: "ok", value, etag, steps, warnings };
    } catch (error) { return { key, outcome: appsFailure(error).code, ...(steps.length ? { value, etag } : {}), steps, warnings }; }
  }
  const timedCreate = op.etag === undefined && !catalog && kind?.shape === "log" && kind.per === "time";
  let destination = key;
  let suffix = 2;
  for (;;) {
    const result = await kv.put(destination, bytes, op.etag === undefined ? { ifNoneMatch: "*" } : { ifMatch: op.etag });
    if (result.ok) return { key: destination, outcome: "ok", value, etag: result.data.headers.etag, warnings };
    if (result.error.code !== "KV_PRECONDITION_FAILED") return { key: destination, outcome: appsFailure(result.error).code, warnings };
    if (!timedCreate) return { ...await conflict(kv, destination, op.etag === undefined ? "EXISTS" : "CHANGED"), warnings };
    destination = `${key}-${suffix++}`;
  }
}

/** The discovery entry is the switch other clients read, so it only follows its app's catalog record and a first kind record. */
async function writeDiscovery(kv: AppsKv, op: WriteOp, app: string): Promise<OpOutcome> {
  const key = discoveryKey(app);
  if (op.op !== "put") return { key, outcome: "INVALID", warnings: ["A discovery entry is only created or replaced."] };
  const record = (await readAppsRecords(kv, [catalogKey(app)]))[0]!;
  if (!("value" in record)) return { key, outcome: "INVALID", warnings: ["Write the app's catalog record and a kind record before its discovery entry."] };
  if ((await listAppsKeys(kv, catalogPrefix(app))).length === 0) return { key, outcome: "INVALID", warnings: ["Write a kind record before the app's discovery entry."] };
  if (op.value.title !== record.value.title) return { key, outcome: "INVALID", warnings: ["The discovery title must be the title in the app's catalog record."] };
  const result = await kv.put(key, jsonBytes(op.value as JsonObject), op.etag === undefined ? { ifNoneMatch: "*" } : { ifMatch: op.etag });
  if (result.ok) return { key, outcome: "ok", value: op.value as JsonObject, etag: result.data.headers.etag };
  if (result.error.code === "KV_PRECONDITION_FAILED") return conflict(kv, key, op.etag === undefined ? "EXISTS" : "CHANGED");
  return { key, outcome: appsFailure(result.error).code };
}

function catalogWarnings(value: JsonObject): string[] {
  const warnings: string[] = [];
  if (isObject(value.fields)) for (const field of Object.keys(value.fields)) if (!/^[a-z0-9_]+$/.test(field)) warnings.push(`Field ${field} does not use lowercase letters, digits and underscores.`);
  for (const field of ["created", "updated"]) if (typeof value[field] === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(value[field] as string)) warnings.push(`${field} should be YYYY-MM-DD.`);
  return warnings;
}
