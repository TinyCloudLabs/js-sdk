import { createRequire } from "node:module";
import { join } from "node:path";

import { fromJsonSchema, type McpServer, type ToolAnnotations } from "@modelcontextprotocol/server";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/server/validators/ajv";
import { invokeOperation } from "@tinycloud/operations";
import { withNodeDestinationCheck, type NodeDestinationCheck } from "@tinycloud/operations/state";
import { TC_APPS_CATALOG_APPS } from "@tinycloud/operations/tc-apps";
import type { RegistryVerdictCache } from "@tinycloud/sdk-core/registry-verdict-cache";

import { toMcpToolResult, type CanonicalOperationResult, type McpToolResult } from "./results.js";
import { logToolCall, type McpLogSurface } from "./logging.js";
import { toMcpJsonSchema } from "./schemas.js";
import { rateLimitedToolResult, type RateRefusal } from "./rate-limit.js";

/** Repeats of one call after refused stored grants are dropped; the last result is returned as it is. */
export const MAX_GRANT_REPEATS = 16;

export const TOOL_NAMES = [
  "tinycloud_status",
  "tinycloud_auth_status",
  "tinycloud_auth_capabilities",
  "tinycloud_auth_request",
  "tinycloud_auth_read_scope",
  "tinycloud_auth_import",
  "tinycloud_account_spaces_list",
  "tinycloud_account_applications_list",
  "tinycloud_kv_list",
  "tinycloud_kv_get",
  "tinycloud_read",
  "tinycloud_kv_head",
  "tinycloud_kv_put",
  "tinycloud_kv_delete",
  "tinycloud_knowledge_list",
  "tinycloud_knowledge_read",
  "tinycloud_sql_schema_inspect",
  "tinycloud_sql_query",
  "tinycloud_sql_execute",
  "tinycloud_secrets_get",
  "tinycloud_secrets_status",
  "tinycloud_share_email",
  "tinycloud_apps_context",
  "tinycloud_apps_read",
  "tinycloud_apps_write",
  "tinycloud_apps_query",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];

/** Private stdio/hosted surfaces and the restricted public plugin. */
export type McpSurface = "local" | "hosted" | "public";

export interface McpStartupSelection {
  /** Which server registers the tools; bindings not on this surface are skipped. */
  readonly surface: McpSurface;
  readonly profile: string;
  readonly explicitProfile: boolean;
  readonly allowOwnerProfile: boolean;
  /** Absolute TinyCloud home used to isolate one hosted principal. */
  readonly stateRoot?: string;
  /** Optional allowlist for surfaces whose grant is narrower than hosted OAuth. */
  readonly allowedTools?: readonly ToolName[];
  /** Check node authority only when an operation needs the account. */
  readonly beforeOperation?: () => Promise<void>;
  /** Refuse a call before it runs when its caller is over a rate limit (hosted only). */
  readonly rateLimit?: (tool: { readonly name: ToolName; readonly destructive: boolean }) => RateRefusal | undefined;
  /**
   * Called with each operation result: forgets a stored grant the node refused as revoked and answers true when
   * the call should run again on the grants that remain (hosted native tenants only). The repeat runs the whole
   * operation again, which is safe only because a node's revoked refusal arrives before any write of that operation.
   */
  readonly dropRefusedGrant?: (result: unknown) => Promise<boolean>;
  /** Hosted transports may attach a browser approval URL to canonical results. */
  readonly transformOperationResult?: (result: unknown, invocation: McpOperationInvocation, acceptedNodeInvocation: boolean) => Promise<unknown>;
  /** Repeat each tool's title as `annotations.title`, for a directory that takes the listing name from there. */
  readonly annotationTitles?: boolean;
  /** Hosted only: every node an operation routes to must pass this check before it is contacted. */
  readonly nodeDestinationCheck?: NodeDestinationCheck;
  /** Optional process-scoped cache of verified registry verdicts shared across requests. */
  readonly registryVerdictCache?: RegistryVerdictCache;
  /** Hosted only: code-owned connector surface label for structured tool-call telemetry. */
  readonly logSurface?: McpLogSurface;
}

export interface McpOperationInvocation {
  readonly operationId: string;
  readonly operationVersion: number;
  readonly input: unknown;
}

export interface McpInvocationTarget {
  readonly profile: string;
  readonly allowOwnerProfile?: true;
  readonly stateRoot?: string;
}

/** Project one startup selection into the only owner-sensitive target shape. */
export function invocationTargetForMcp(
  selection: Omit<McpStartupSelection, "surface">,
): McpInvocationTarget {
  return {
    profile: selection.profile,
    ...(selection.explicitProfile && selection.allowOwnerProfile
      ? { allowOwnerProfile: true }
      : {}),
    ...(selection.stateRoot === undefined ? {} : { stateRoot: selection.stateRoot }),
  };
}

interface CatalogOperation {
  readonly id: string;
  readonly version: number;
  readonly title: string;
  readonly description: string;
  readonly input: Record<string, unknown>;
  readonly result: Record<string, unknown>;
}

interface OperationsCatalog {
  readonly stableErrors: readonly string[];
  readonly operations: readonly CatalogOperation[];
}

// The require anchor is this module, never the consumer entrypoint. In ESM
// tsup preserves import.meta.url; in CJS it rewrites the same module-relative
// anchor to the generated __filename, so both formats stay in MCP's package
// dependency boundary.
const packageRequire = createRequire(
  typeof __dirname === "string" ? join(__dirname, "tools.cjs") : import.meta.url,
);
const generatedCatalog = packageRequire(
  "@tinycloud/operations/operations.json",
) as OperationsCatalog;
const stableErrorCodes: Readonly<Record<string, true>> = Object.fromEntries(
  generatedCatalog.stableErrors.map((code) => [code, true as const]),
);

export interface ToolBinding {
  readonly name: ToolName;
  readonly operationId: string;
  readonly operationVersion: number;
  readonly readOnlyHint: boolean;
  readonly idempotentHint: boolean;
  readonly destructiveHint: boolean;
  readonly openWorldHint: boolean;
  /** Surfaces that register this tool; omitted means private local and hosted surfaces only. */
  readonly surfaces?: readonly McpSurface[];
}

const PRIVATE_SURFACES: readonly McpSurface[] = ["local", "hosted"];

/** The surfaces a binding is registered on. */
export function bindingSurfaces(binding: ToolBinding): readonly McpSurface[] {
  return binding.surfaces ?? PRIVATE_SURFACES;
}

export const TOOL_BINDINGS: readonly ToolBinding[] = [
  {
    name: "tinycloud_status",
    operationId: "tinycloud.status.get",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  {
    name: "tinycloud_auth_status",
    operationId: "tinycloud.auth.status",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  {
    name: "tinycloud_auth_capabilities",
    operationId: "tinycloud.auth.capabilities",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  {
    name: "tinycloud_auth_request",
    operationId: "tinycloud.auth.request",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  {
    name: "tinycloud_auth_read_scope",
    operationId: "tinycloud.auth.read_scope",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  {
    name: "tinycloud_auth_import",
    operationId: "tinycloud.auth.import",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
    // Hosted delegations must arrive through the owner/request-bound OpenKey callback,
    // not a caller-supplied import artifact.
    surfaces: ["local"],
  },
  {
    name: "tinycloud_account_spaces_list",
    operationId: "tinycloud.account.spaces.list",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_account_applications_list",
    operationId: "tinycloud.account.applications.list",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_kv_list",
    operationId: "tinycloud.kv.list",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_kv_get",
    operationId: "tinycloud.kv.get",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_read",
    operationId: "tinycloud.read",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_kv_head",
    operationId: "tinycloud.kv.head",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_kv_put",
    operationId: "tinycloud.kv.put",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: true,
    destructiveHint: true,
    openWorldHint: true,
  },
  {
    name: "tinycloud_kv_delete",
    operationId: "tinycloud.kv.delete",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: true,
    destructiveHint: true,
    openWorldHint: true,
  },
  {
    name: "tinycloud_knowledge_list",
    operationId: "tinycloud.knowledge.list",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_knowledge_read",
    operationId: "tinycloud.knowledge.read",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_sql_schema_inspect",
    operationId: "tinycloud.sql.schema.inspect",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_sql_query",
    operationId: "tinycloud.sql.query",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_sql_execute",
    operationId: "tinycloud.sql.execute",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: false,
    destructiveHint: true,
    openWorldHint: true,
  },
  {
    name: "tinycloud_secrets_get",
    operationId: "tinycloud.secrets.get",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  {
    name: "tinycloud_secrets_status",
    operationId: "tinycloud.secrets.status",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: true,
    // Hosted has no persistent reauthorization path for a revoked session
    // yet (TC-896), so status is local/stdio only.
    surfaces: ["local"],
  },
  {
    name: "tinycloud_share_email",
    operationId: "tinycloud.share.publish_email",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: false,
    destructiveHint: false,
    openWorldHint: true,
    // It emails a person in the owner's name from shared infrastructure, and a hosted principal has no
    // per-tenant pending-approval state yet, so this is local/stdio only.
    surfaces: ["local"],
  },
  {
    name: "tinycloud_apps_context",
    operationId: "tinycloud.apps.context",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
    surfaces: ["hosted", "public"],
  },
  {
    name: "tinycloud_apps_read",
    operationId: "tinycloud.apps.read",
    operationVersion: 1,
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
    surfaces: ["hosted", "public"],
  },
  {
    name: "tinycloud_apps_write",
    operationId: "tinycloud.apps.write",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: false,
    destructiveHint: true,
    openWorldHint: false,
    surfaces: ["hosted", "public"],
  },
  {
    name: "tinycloud_apps_query",
    operationId: "tinycloud.apps.query",
    operationVersion: 1,
    readOnlyHint: false,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
    surfaces: ["hosted", "public"],
  },
] as const;

// Project once per process; never mutate the catalog shared with non-MCP consumers.
const definitions = new Map(generatedCatalog.operations.map((operation) => [
  `${operation.id}@${operation.version}`,
  {
    ...operation,
    input: toMcpJsonSchema(operation.input),
    result: toMcpJsonSchema(operation.result),
  },
]));

/** The generic tools a catalog app (Health Log, Recipes) is worked through, as the personal-app rules direct. */
const CATALOG_APP_TOOLS: readonly ToolName[] = [
  "tinycloud_knowledge_list", "tinycloud_knowledge_read", "tinycloud_sql_query", "tinycloud_sql_execute",
];
/** `tinycloud_apps_context`'s `app` where catalog apps cannot be served: the catalog's sentence without their slugs. */
const APP_WITHOUT_CATALOG_APPS = "Pass one existing personal app id to request its task access together.";

/** A copy of an object schema with one property's description replaced; the shared catalog schema is never mutated. */
function withPropertyDescription(
  schema: Record<string, unknown>,
  property: string,
  description: string,
): Record<string, unknown> {
  const properties = schema.properties as Record<string, Record<string, unknown>> | undefined;
  const current = properties?.[property];
  if (current === undefined) throw new Error(`Generated operations catalog has no ${property} input to describe.`);
  return { ...schema, properties: { ...properties, [property]: { ...current, description } } };
}

/**
 * The answer to `tinycloud_apps_context` naming a catalog app on a surface without that app's tools: where the
 * app is, in the envelope of an input the kernel refuses. Nothing is planned, so no approval is requested.
 */
function catalogAppRefusal(
  binding: ToolBinding,
  profile: string,
  input: unknown,
): CanonicalOperationResult | undefined {
  const app = typeof input === "object" && input !== null ? (input as { app?: unknown }).app : undefined;
  if (typeof app !== "string" || !Object.hasOwn(TC_APPS_CATALOG_APPS, app)) return undefined;
  const { title, link } = TC_APPS_CATALOG_APPS[app]!;
  return {
    status: "error",
    operation: { operationId: binding.operationId, operationVersion: binding.operationVersion },
    context: { profile, host: "unresolved", posture: "unauthenticated" },
    error: {
      code: "INPUT_INVALID",
      message: `${title} is not available through this connector. Its page is ${link}. If the user asked for ${title}, tell them so and give them that link. For any other personal records, call tinycloud_apps_context without app.`,
      retryable: false,
      details: { reason: "catalog_app_unavailable", app, link },
    },
  };
}

const sharedJsonSchemaValidator = new AjvJsonSchemaValidator();
const compiledToolSchemas = new WeakMap<
  AjvJsonSchemaValidator,
  Map<string, { readonly inputSchema: ReturnType<typeof fromJsonSchema>; readonly outputSchema: ReturnType<typeof fromJsonSchema> }>
>();

export function createJsonSchemaValidator(): AjvJsonSchemaValidator {
  return sharedJsonSchemaValidator;
}

function cachedToolSchemas(
  validator: AjvJsonSchemaValidator,
  operation: CatalogOperation,
  offersCatalogApps: boolean,
): { readonly inputSchema: ReturnType<typeof fromJsonSchema>; readonly outputSchema: ReturnType<typeof fromJsonSchema> } {
  let byKey = compiledToolSchemas.get(validator);
  if (byKey === undefined) {
    byKey = new Map();
    compiledToolSchemas.set(validator, byKey);
  }
  const cacheKey = `${operation.id}@${operation.version}:${offersCatalogApps ? "catalog" : "plain"}`;
  let entry = byKey.get(cacheKey);
  if (entry === undefined) {
    const inputJsonSchema = offersCatalogApps
      ? operation.input
      : withPropertyDescription(operation.input, "app", APP_WITHOUT_CATALOG_APPS);
    entry = {
      inputSchema: fromJsonSchema(inputJsonSchema as Parameters<typeof fromJsonSchema>[0], validator),
      outputSchema: fromJsonSchema(operation.result as unknown as Parameters<typeof fromJsonSchema>[0], validator),
    };
    byKey.set(cacheKey, entry);
  }
  return entry;
}

export function registerTinyCloudTools(
  server: McpServer,
  selection: McpStartupSelection,
  validator: AjvJsonSchemaValidator,
): void {
  const bindings = TOOL_BINDINGS.filter((binding) =>
    bindingSurfaces(binding).includes(selection.surface) &&
    (selection.allowedTools === undefined || selection.allowedTools.includes(binding.name)));
  // A surface that does not register the catalog apps' tools neither offers those apps nor asks to approve them.
  const servesCatalogApps = CATALOG_APP_TOOLS.every((name) => bindings.some((binding) => binding.name === name));
  for (const binding of bindings) {
    const operation = definitions.get(`${binding.operationId}@${binding.operationVersion}`);
    if (operation === undefined) {
      throw new Error(`Generated operations catalog is missing ${binding.operationId}@${binding.operationVersion}.`);
    }

    const offersCatalogApps = servesCatalogApps || binding.operationId !== "tinycloud.apps.context";
    const { inputSchema, outputSchema } = cachedToolSchemas(validator, operation, offersCatalogApps);
    const annotations: ToolAnnotations = {
      ...(selection.annotationTitles === true ? { title: operation.title } : {}),
      readOnlyHint: binding.readOnlyHint,
      idempotentHint: binding.idempotentHint,
      destructiveHint: binding.destructiveHint,
      openWorldHint: binding.openWorldHint,
    };

    server.registerTool(
      binding.name,
      {
        title: operation.title,
        description: operation.description,
        inputSchema,
        outputSchema,
        annotations,
      },
      async (input: unknown): Promise<McpToolResult> => {
        const startedAt = performance.now();
        const metrics = { replayedGrants: 0, acceptedNodeInvocation: selection.transformOperationResult === undefined ? undefined : false };
        let code = "INTERNAL_ERROR";
        try {
          const refused = selection.rateLimit?.({ name: binding.name, destructive: binding.destructiveHint });
          if (refused !== undefined) {
            code = "rate_limited";
            return rateLimitedToolResult(refused, {
              operationId: binding.operationId,
              operationVersion: binding.operationVersion,
            });
          }
          let projected: unknown = offersCatalogApps
            ? undefined
            : catalogAppRefusal(binding, selection.profile, input);
          if (projected === undefined) {
            await selection.beforeOperation?.();
            const invoke = () => invokeOperation(
              binding.operationId,
              binding.operationVersion,
              invocationTargetForMcp(selection),
              input,
              metrics,
              selection.registryVerdictCache,
            );
            const check = selection.nodeDestinationCheck;
            const run = () => check === undefined ? invoke() : withNodeDestinationCheck(check, invoke);
            let result = await run();
            for (let repeats = 0; repeats < MAX_GRANT_REPEATS; repeats += 1) {
              const refused = refusedGrantCid(result);
              if (!(await selection.dropRefusedGrant?.(result))) break;
              result = await run();
              // The same grant refused again: a second drop would change nothing.
              if (refusedGrantCid(result) === refused) break;
            }
            projected = selection.transformOperationResult === undefined
              ? result
              : await selection.transformOperationResult(result, {
                operationId: binding.operationId,
                operationVersion: binding.operationVersion,
                input,
              }, metrics.acceptedNodeInvocation === true);
          }
          const response = toMcpToolResult(projected, bindings, {
            surface: selection.surface === "local" ? "local" : "hosted",
            readOnly: binding.readOnlyHint,
            operationId: binding.operationId,
          });
          code = outcomeCode(response.structuredContent);
          return response;
        } finally {
          if (selection.surface !== "local") {
            logToolCall(binding.name, code, startedAt, metrics.replayedGrants, selection.logSurface);
          }
        }
      },
    );
  }
}

function outcomeCode(result: McpToolResult["structuredContent"]): string {
  if (result.status === "error") {
    const error = result.error as { code?: unknown } | undefined;
    return typeof error?.code === "string" && Object.hasOwn(stableErrorCodes, error.code) ? error.code : "INTERNAL_ERROR";
  }
  if (result.status !== "ok") return result.status;
  const output = result.output as { outcome?: unknown; ops?: readonly { outcome?: unknown }[] } | undefined;
  if (output?.outcome === "COPY_PARTIAL") return "COPY_PARTIAL";
  if (Array.isArray(output?.ops) && output.ops.some((op) => op.outcome !== "ok")) return "PARTIAL";
  return "ok";
}

/** The CID a node refused as revoked in an operation result (`error.details.revokedCid`), if it names one. */
function refusedGrantCid(result: unknown): string | undefined {
  const error = typeof result === "object" && result !== null ? (result as { error?: unknown }).error : undefined;
  const details = typeof error === "object" && error !== null ? (error as { details?: unknown }).details : undefined;
  const cid = typeof details === "object" && details !== null ? (details as { revokedCid?: unknown }).revokedCid : undefined;
  return typeof cid === "string" ? cid : undefined;
}

export function toolBindingsForTest(): readonly ToolBinding[] {
  return TOOL_BINDINGS;
}
