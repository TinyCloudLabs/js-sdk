/** MCP preserves the canonical envelope; hosted clients also receive readable JSON. */
export interface CanonicalOperationResult {
  readonly status: "ok" | "authority_required" | "setup_required" | "error";
  readonly [key: string]: unknown;
}

export interface McpToolResult extends CallToolResult {
  readonly content: [{ readonly type: "text"; readonly text: string }];
  readonly structuredContent: CanonicalOperationResult;
}

/** The binding fields needed to name the tool that runs an operation. */
export interface RecoveryToolBinding {
  readonly name: string;
  readonly operationId: string;
  readonly operationIds?: readonly string[];
}

function bindingMatchesOperation(binding: RecoveryToolBinding, operationId: string): boolean {
  return binding.operationId === operationId || (binding.operationIds?.includes(operationId) ?? false);
}

export interface McpToolResultOptions {
  readonly surface?: "hosted" | "local";
  readonly readOnly?: boolean;
  /** Trusted operation identity from the tool binding, not operation output. */
  readonly operationId?: string;
}

export function toMcpToolResult(
  result: unknown,
  bindings: readonly RecoveryToolBinding[] = [],
  options: McpToolResultOptions = {},
): McpToolResult {
  let canonical: CanonicalOperationResult = isCanonicalOperationResult(result)
    ? withRecoveryTool(result, bindings)
    : {
      status: "error",
      operation: {},
      context: {},
      error: { code: "INTERNAL_ERROR" },
    };
  let serialized: string | undefined;
  if (options.surface === "hosted") {
    serialized = JSON.stringify(canonical);
    if (
      options.operationId === "tinycloud.apps.read" &&
      canonical.status === "ok" &&
      serialized.length > 100_000
    ) {
      const paged = paginateHostedAppsRead(canonical, 100_000);
      if (paged !== undefined) {
        canonical = paged.canonical;
        serialized = paged.serialized;
      }
    }
    if (
      (options.readOnly === true ||
        options.operationId === "tinycloud.apps.context" ||
        options.operationId === "tinycloud.apps.query") &&
      serialized.length > 100_000
    ) {
      const feed = options.operationId === "tinycloud.feed.responses";
      const sql = feed || options.operationId?.startsWith("tinycloud.sql.") ||
        options.operationId === "tinycloud.apps.query";
      const readTool = (options.operationId === "tinycloud.kv.get" || options.operationId === "tinycloud.sql.query")
        ? bindings.find((binding) => bindingMatchesOperation(binding, "tinycloud.read"))
        : undefined;
      canonical = {
        status: "error",
        operation: canonical.operation,
        context: canonical.context,
        error: {
          code: sql ? "SQL_RESULT_LIMIT_EXCEEDED" : "KV_RESPONSE_TOO_LARGE",
          message: readTool !== undefined
            ? `The serialized result exceeds the hosted 100,000-character limit. Use ${readTool.name} with the original ${sql ? "SQL query and parameters" : "space and key"} as a ${sql ? "sql" : "kv"} resource for complete, digest-bound pages.`
            : options.operationId === "tinycloud.read"
              ? "The serialized page exceeds the hosted 100,000-character limit. Reduce pageBytes while retaining the same resource and expected binding."
              : feed
                ? "The result exceeds 100,000 characters. Use a smaller limit."
              : sql
                ? "The result exceeds 100,000 characters. Select fewer columns or rows, add a WHERE filter or a smaller LIMIT, or aggregate the data."
                : "The result exceeds 100,000 characters. Request fewer keys, narrow the prefix, or use a smaller page size.",
          retryable: false,
          ...(readTool === undefined ? {} : {
            details: {
              recovery: {
                action: "read_in_chunks",
                tool: readTool.name,
                operationId: "tinycloud.read",
                operationVersion: 1,
                resourceKind: sql ? "sql" : "kv",
                requiresCallerInput: true,
              },
            },
          }),
        },
      };
      serialized = JSON.stringify(canonical);
    }
  }

  return {
    content: [{
      type: "text",
      text: resultSummary(canonical.status) +
        (serialized !== undefined && !(options.operationId === "tinycloud.secrets.get" && canonical.status === "ok")
          ? `\n${serialized}` : ""),
    }],
    structuredContent: canonical,
  };
}

function paginateHostedAppsRead(
  canonical: CanonicalOperationResult,
  limit: number,
): { readonly canonical: CanonicalOperationResult; readonly serialized: string } | undefined {
  const output = canonical.output;
  if (typeof output !== "object" || output === null) return undefined;
  if (!("records" in output) || !Array.isArray(output.records) || output.records.length < 2) return undefined;
  const keys: string[] = [];
  for (const record of output.records) {
    if (!record || typeof record.key !== "string") return undefined;
    keys.push(record.key);
  }
  const { records } = output;
  const coverage = "coverage" in output && typeof output.coverage === "object" ? output.coverage : undefined;
  const build = (count: number) => {
    const next: CanonicalOperationResult = {
      ...canonical,
      output: {
        ...output,
        records: records.slice(0, count),
        truncated: true,
        ...(coverage
          ? { coverage: { ...coverage, complete: false }, nextAfter: keys[count - 1] }
          : { remainingKeys: keys.slice(count) }),
      },
    };
    return { canonical: next, serialized: JSON.stringify(next) };
  };

  // Binary search for the largest non-empty prefix of complete records that fits within the hosted cap.
  let lo = 1;
  let hi = records.length - 1;
  let best: { readonly canonical: CanonicalOperationResult; readonly serialized: string } | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const candidate = build(mid);
    if (candidate.serialized.length <= limit) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/**
 * A redacted `complete_migration` recovery names an operation; MCP clients
 * call tools, so name the bound tool. `tool` comes from the code-owned binding
 * table only, never from operation data, and is added after redaction. An
 * operationId with no binding gets no `tool`.
 */
function withRecoveryTool(
  result: CanonicalOperationResult,
  bindings: readonly RecoveryToolBinding[],
): CanonicalOperationResult {
  if (result.status !== "error") return result;
  // The kernel's redaction already constrained `error.details.recovery` to a
  // safe recovery object; only its discriminant and operationId are read here.
  const error = result.error as
    | { readonly details?: { readonly recovery?: { readonly action?: unknown; readonly operationId?: unknown } } }
    | undefined;
  const recovery = error?.details?.recovery;
  if (recovery?.action !== "complete_migration") return result;
  const binding = bindings.find((candidate) => bindingMatchesOperation(candidate, String(recovery.operationId)));
  if (binding === undefined) return result;
  return {
    ...result,
    error: { ...error, details: { ...error?.details, recovery: { ...recovery, tool: binding.name } } },
  };
}

/** The canonical envelope immediately before MCP protocol serialization. */
export function canonicalMcpAdapterResult(result: unknown): CanonicalOperationResult {
  return toMcpToolResult(result).structuredContent;
}

function isCanonicalOperationResult(value: unknown): value is CanonicalOperationResult {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const status = (value as { status?: unknown }).status;
  return status === "ok" ||
    status === "authority_required" ||
    status === "setup_required" ||
    status === "error";
}

function resultSummary(status: CanonicalOperationResult["status"]): string {
  switch (status) {
    case "ok":
      return "TinyCloud operation completed; use the structured result.";
    case "authority_required":
      return "TinyCloud authority is required; use the structured request and approval action.";
    case "setup_required":
      return "TinyCloud setup is required; use the structured setup action.";
    case "error":
      return "TinyCloud operation failed; use the structured error.";
  }
}
import type { CallToolResult } from "@modelcontextprotocol/server";
