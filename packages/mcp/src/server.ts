import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio, type StdioServerHandle } from "@modelcontextprotocol/server/stdio";

import { createTinyCloudEventsExtension } from "./events.js";
import {
  createJsonSchemaValidator,
  invocationTargetForMcp,
  registerTinyCloudTools,
  selectToolBindings,
  type McpStartupSelection,
} from "./tools.js";
import { buildMcpInstructions } from "./toolsets.js";
import { MCP_VERSION } from "./version.js";

export const MCP_SERVER_NAME = "tinycloud-mcp";
export { MCP_VERSION } from "./version.js";
/** The stdio server is always the local surface. */
export type LocalMcpSelection = Omit<McpStartupSelection, "surface">;

export function createTinyCloudMcpServer(selection: LocalMcpSelection): McpServer {
  const validator = createJsonSchemaValidator();
  const fullSelection: McpStartupSelection = { ...selection, surface: "local" };
  const active = selectToolBindings(fullSelection);
  const instructions = buildMcpInstructions({
    surface: "local",
    toolNames: new Set(active.map((binding) => binding.name)),
  });
  const target = invocationTargetForMcp(selection);
  const events = createTinyCloudEventsExtension({
    resolveTarget: () => target,
    enableWebhooks: false,
    onerror: () => writeBoundedDiagnostic("MCP events error"),
  });
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_VERSION },
    { jsonSchemaValidator: validator, instructions, extensions: [events] },
  );
  registerTinyCloudTools(server, fullSelection, validator);
  return server;
}

/** Start the only supported MCP transport: local stdio. */
export function serveTinyCloudMcp(selection: LocalMcpSelection): StdioServerHandle {
  return serveStdio(
    () => createTinyCloudMcpServer(selection),
    { onerror: () => writeBoundedDiagnostic("MCP transport error") },
  );
}

function writeBoundedDiagnostic(message: string): void {
  process.stderr.write(`[tinycloud-mcp] ${message}\n`);
}
