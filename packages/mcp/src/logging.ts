export const MCP_LOG_SURFACES = ["hosted", "chatgpt", "claude", "grok", "muse", "native"] as const;
export type McpLogSurface = (typeof MCP_LOG_SURFACES)[number];

/** Only code-owned tool names/codes/surfaces and numeric counters reach this sink. */
export function logToolCall(
  tool: string,
  code: string,
  startedAt: number,
  replayedGrants: number,
  surface?: McpLogSurface,
): void {
  process.stderr.write(`${JSON.stringify({
    tool,
    code,
    durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
    replayedGrants,
    ...(surface === undefined ? {} : { surface }),
  })}\n`);
}
