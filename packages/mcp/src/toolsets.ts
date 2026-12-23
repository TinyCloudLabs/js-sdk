export const MCP_TOOLSETS = [
  "auth",
  "account",
  "kv",
  "sql",
  "knowledge",
  "secrets",
  "apps",
  "feed",
  "share",
] as const;

export type McpToolset = (typeof MCP_TOOLSETS)[number];

const TOOLSET_SET: ReadonlySet<string> = new Set(MCP_TOOLSETS);

/** Parse a comma-separated toolset list (query string or CLI flag). Returns undefined when omitted. */
export function parseToolsets(raw: string | null | undefined): readonly McpToolset[] | undefined {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error(`toolsets must name one or more of: ${MCP_TOOLSETS.join(", ")}.`);
  }
  const seen = new Set<McpToolset>();
  for (const part of trimmed.split(",")) {
    const name = part.trim().toLowerCase();
    if (name.length === 0 || !TOOLSET_SET.has(name)) {
      throw new Error(`Unknown toolset "${part.trim()}". Valid toolsets: ${MCP_TOOLSETS.join(", ")}.`);
    }
    seen.add(name as McpToolset);
  }
  return [...seen];
}

/** Parse a boolean read-only query value (`true`/`1` or `false`/`0`). */
export function parseReadOnlyParam(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined || raw === "") return false;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new Error("read_only must be true or false.");
}

export interface McpInstructionsInput {
  readonly surface: "local" | "hosted" | "public";
  readonly native?: boolean;
  readonly toolNames: ReadonlySet<string>;
}

/** Build concise server instructions referencing only tools registered for this session. */
export function buildMcpInstructions({ surface, native = false, toolNames }: McpInstructionsInput): string {
  const parts: string[] = [];

  if (native) {
    parts.push("Use only the user's requested connector-transcript data.");
    parts.push("The signed TinyCloud grant authorizes read-only SQL and transcript KV reads.");
    if (toolNames.has("tinycloud_read")) {
      parts.push("Use tinycloud_read for large values, keeping the original resource and returned continuation.");
    }
    return parts.join(" ");
  }

  const connectTool = toolNames.has("connect_account")
    ? "connect_account"
    : toolNames.has("tinycloud_connect")
      ? "tinycloud_connect"
      : undefined;
  const appsContextTool = toolNames.has("get_apps_context")
    ? "get_apps_context"
    : toolNames.has("tinycloud_apps_context")
      ? "tinycloud_apps_context"
      : undefined;
  const readScopeTool = toolNames.has("request_read_scope")
    ? "request_read_scope"
    : toolNames.has("tinycloud_auth_read_scope")
      ? "tinycloud_auth_read_scope"
      : undefined;
  const readPageTool = toolNames.has("read_page")
    ? "read_page"
    : toolNames.has("tinycloud_read")
      ? "tinycloud_read"
      : undefined;
  const knowledgeTool = toolNames.has("list_knowledge")
    ? "list_knowledge"
    : toolNames.has("tinycloud_knowledge_list")
      ? "tinycloud_knowledge_list"
      : undefined;
  const sqlTool = toolNames.has("query_sql")
    ? "query_sql"
    : toolNames.has("tinycloud_sql_query")
      ? "tinycloud_sql_query"
      : undefined;

  if (surface === "public") {
    parts.push("Use TinyCloud only for the user's requested task.");
  }
  if (connectTool !== undefined) {
    parts.push(`Call ${connectTool} first.`);
  }
  if (surface !== "local") {
    parts.push(
      "If an operation returns authority_required, show approval.url and wait for user approval before retrying unchanged; stop if declined.",
    );
  } else {
    parts.push(
      "If an operation returns authority_required, follow its approval action and retry after the grant is imported.",
    );
  }
  if (appsContextTool !== undefined) {
    parts.push(`For personal records, call ${appsContextTool} first and follow its rules.`);
  }
  if (surface === "public") {
    if (knowledgeTool !== undefined && sqlTool !== undefined) {
      parts.push(`Use ${sqlTool} only for an installed app after checking ${knowledgeTool}.`);
    }
    parts.push(
      "Never request, retrieve, or store passwords, API keys, auth codes, government IDs, payment cards, or protected health information.",
    );
  } else {
    if (readScopeTool !== undefined) {
      parts.push(`Use ${readScopeTool} for reusable read access; never silently broaden a key read.`);
    }
    if (readPageTool !== undefined) {
      parts.push(`Use ${readPageTool} for large KV/SQL values and replay its continuation with the same resource.`);
    }
  }

  return parts.join(" ");
}
