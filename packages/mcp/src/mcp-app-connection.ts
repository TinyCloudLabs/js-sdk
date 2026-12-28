/**
 * Asks OpenKey how one person's connection of one MCP app (an OAuth client) stands (`POST /api/oauth/resource/mcp-connection`),
 * with the resource-server credentials already used for token introspection.
 *
 * `consent` is an opaque value made from the person's current approval of that MCP app, or null when there is none;
 * it changes only when the approval is withdrawn and given again. `active` says whether a sign-in of it still
 * stands. Approvals stored here are ended for good on null or another value, so only a complete, well-formed 200
 * answer counts as one. `refused` is OpenKey not taking the question for these IDs. A missing route or any other
 * failure is `unavailable`, never an answer about the connection.
 */
import { boundedResponseBytes } from "@tinycloud/sdk-core/registry-publication";

import type { TokenStatusConfig } from "./token-status.js";

export interface McpAppConnection {
  readonly consent: string | null;
  readonly active: boolean;
}

export type McpAppConnectionAnswer = McpAppConnection | "refused" | "unavailable";

export interface McpAppConnectionChecker {
  /** Ask OpenKey now; nothing is cached here. Never throws. */
  readonly ask: (subject: string, clientId: string) => Promise<McpAppConnectionAnswer>;
}

export type McpAppConnectionConfig = Pick<TokenStatusConfig, "endpoint" | "clientId" | "clientSecret" | "authMethod" | "timeoutMs" | "fetch">;

const DEFAULT_TIMEOUT_MS = 3_000;
const MAX_ANSWER_BYTES = 4 * 1024;
const MAX_CONSENT_LENGTH = 256;

export function deriveMcpAppConnectionEndpoint(introspectionEndpoint: string): string {
  return new URL("./mcp-connection", introspectionEndpoint).toString();
}

export function createMcpAppConnectionChecker(config: McpAppConnectionConfig): McpAppConnectionChecker {
  const doFetch = config.fetch ?? fetch;
  return {
    async ask(subject, clientId) {
      const headers: Record<string, string> = {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
      };
      const body = new URLSearchParams({ sub: subject, app_client_id: clientId });
      if (config.authMethod === "basic") {
        const encode = (value: string) => encodeURIComponent(value).replace(/%20/g, "+");
        headers.authorization = `Basic ${Buffer.from(`${encode(config.clientId)}:${encode(config.clientSecret)}`).toString("base64")}`;
      } else {
        body.set("client_id", config.clientId);
        body.set("client_secret", config.clientSecret);
      }
      try {
        const response = await doFetch(config.endpoint, {
          method: "POST",
          headers,
          body,
          redirect: "error",
          signal: AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
        });
        if (response.status === 400 || response.status === 422) return "refused";
        if (response.status !== 200) return "unavailable";
        if (!/^application\/json\s*(?:;|$)/i.test(response.headers.get("content-type") ?? "")) return "unavailable";
        const bytes = await boundedResponseBytes(response, MAX_ANSWER_BYTES);
        if (bytes === null) return "unavailable";
        const answer: unknown = JSON.parse(Buffer.from(bytes).toString("utf8"));
        return connectionOf(answer);
      } catch {
        return "unavailable";
      }
    },
  };
}

function connectionOf(answer: unknown): McpAppConnectionAnswer {
  if (typeof answer !== "object" || answer === null || !("consent" in answer) || !("active" in answer)) return "unavailable";
  const { consent, active } = answer;
  if (typeof active !== "boolean") return "unavailable";
  if (consent === null) return active ? "unavailable" : { consent, active };
  if (typeof consent !== "string" || consent.length === 0 || consent.length > MAX_CONSENT_LENGTH) return "unavailable";
  return { consent, active };
}
