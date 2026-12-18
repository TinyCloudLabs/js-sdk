import { existsSync, lstatSync, readFileSync } from "node:fs";
import { ExitCode } from "../config/constants.js";
import { CLIError } from "../output/errors.js";
import { readLocalNodeState, resolveLocalNodePaths, type LocalNodePaths } from "./local-node.js";

export interface HlcStampJson {
  readonly l: number;
  readonly c: number;
  readonly h: string;
}

export interface HostHeadJson {
  readonly space: string;
  readonly hostDid: string;
  readonly hostSeq: number;
  readonly headHash: string;
  readonly stamp: HlcStampJson;
  readonly sig: string;
}

export interface PeerCursorJson {
  readonly space: string;
  readonly peerDid: string;
  readonly peerUrl: string;
  readonly lastHostSeq: number;
  readonly updatedAtUnix: number;
}

export interface ReplicationStatusResponse {
  readonly nodeDid: string;
  readonly enabled: boolean;
  readonly localHeads: readonly HostHeadJson[];
  readonly peerCursors: readonly PeerCursorJson[];
}

export interface PeerSyncOutcomeJson {
  readonly peerDid: string;
  readonly peerUrl: string;
  readonly fetched: number;
  readonly applied: number;
  readonly deferred: number;
  readonly lastHostSeq: number;
  readonly error?: string;
}

export interface SyncSpaceResponse {
  readonly space: string;
  readonly peers: readonly PeerSyncOutcomeJson[];
}

export interface NodeSyncOptions {
  readonly host?: string;
  readonly adminSecret?: string;
  readonly space?: string;
  readonly paths?: LocalNodePaths;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly fetchImpl?: typeof fetch;
  /** Per-request limit for the admin endpoints; defaults to {@link NODE_SYNC_TIMEOUT_MS}. */
  readonly timeoutMs?: number;
}

export const NODE_SYNC_TIMEOUT_MS = 10_000;

function unquoteEnvValue(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function readAdminSecretFromEnvFile(envFile: string): string | undefined {
  if (!existsSync(envFile)) return undefined;
  const stat = lstatSync(envFile);
  if (stat.isSymbolicLink() || !stat.isFile()) return undefined;
  const content = readFileSync(envFile, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key === "TINYCLOUD_ADMIN_SECRET") {
      const val = unquoteEnvValue(trimmed.slice(eq + 1));
      if (val.length > 0) return val;
    }
  }
  return undefined;
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function isLoopbackHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

export function resolveNodeSyncTarget(options: NodeSyncOptions = {}): {
  readonly baseUrl: string;
  readonly adminSecret: string;
} {
  const env = options.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths({ env });
  const localState = readLocalNodeState(paths.stateFile);

  const rawHost = options.host ?? localState?.url;
  if (!rawHost || rawHost.trim().length === 0) {
    throw new CLIError(
      "MISSING_CONFIG",
      "No node to ask. Pass --host <url> for the node to inspect, or run this on the computer with your local node.",
      ExitCode.USAGE_ERROR,
    );
  }
  const baseUrl = rawHost.trim().replace(/\/+$/, "");
  const parsed = parseUrl(baseUrl);
  if (parsed === undefined || (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHostname(parsed.hostname)))) {
    throw new CLIError(
      "INVALID_INPUT",
      "--host must be an https URL, or an http URL on this computer (localhost, 127.0.0.1 or [::1]).",
      ExitCode.USAGE_ERROR,
    );
  }

  // The local node's own admin secret is sent only to the local node itself.
  const localOrigin = localState ? parseUrl(localState.url)?.origin : undefined;
  const envFile = localState?.envFile ?? paths.envFile;
  const localSecret = localOrigin === parsed.origin ? readAdminSecretFromEnvFile(envFile) : undefined;
  const secret = options.adminSecret?.trim() || env.TINYCLOUD_ADMIN_SECRET?.trim() || localSecret;

  if (!secret) {
    throw new CLIError(
      "MISSING_CONFIG",
      localOrigin === parsed.origin
        ? `TINYCLOUD_ADMIN_SECRET is required for node replication admin endpoints. Set TINYCLOUD_ADMIN_SECRET, or add a line TINYCLOUD_ADMIN_SECRET=<value> (letters, digits and ._~+/=- only) to ${envFile}.`
        : `TINYCLOUD_ADMIN_SECRET is required for node replication admin endpoints. Set TINYCLOUD_ADMIN_SECRET to the admin secret of ${parsed.origin}.`,
      ExitCode.USAGE_ERROR,
    );
  }

  return { baseUrl, adminSecret: secret };
}

async function fetchAdminJson<T>(
  url: string,
  method: "GET" | "POST",
  adminSecret: string,
  fetchImpl: typeof fetch,
  timeoutMs: number = NODE_SYNC_TIMEOUT_MS,
): Promise<T> {
  const signal = AbortSignal.timeout(timeoutMs);
  const origin = new URL(url).origin;
  try {
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${adminSecret}`,
        Accept: "application/json",
      },
      redirect: "error",
      signal,
    });
    if (!response.ok) {
      const body = (await response.text().catch(() => "")).trim();
      const detail = body.length > 0 ? `: ${body}` : "";
      throw new CLIError(
        "NODE_ERROR",
        `Node admin replication endpoint returned HTTP ${response.status}${detail}`,
        ExitCode.NODE_ERROR,
      );
    }
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof CLIError) throw error;
    if (signal.aborted) {
      throw new CLIError(
        "NETWORK_ERROR",
        `${origin} did not answer within ${Math.round(timeoutMs / 1000)}s.`,
        ExitCode.NETWORK_ERROR,
      );
    }
    if (error instanceof SyntaxError) {
      throw new CLIError("NODE_ERROR", `${origin} returned a response that is not JSON.`, ExitCode.NODE_ERROR);
    }
    throw new CLIError("NETWORK_ERROR", `Could not reach ${origin}.`, ExitCode.NETWORK_ERROR);
  }
}

export async function getNodeSyncStatus(
  options: NodeSyncOptions = {},
): Promise<ReplicationStatusResponse> {
  const { baseUrl, adminSecret } = resolveNodeSyncTarget(options);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const query = options.space ? `?space=${encodeURIComponent(options.space)}` : "";
  return fetchAdminJson<ReplicationStatusResponse>(
    `${baseUrl}/admin/replication/status${query}`,
    "GET",
    adminSecret,
    fetchImpl,
    options.timeoutMs,
  );
}

export async function triggerNodeSyncNow(
  options: NodeSyncOptions & { readonly space: string },
): Promise<SyncSpaceResponse> {
  const space = options.space.trim();
  if (!space) {
    throw new CLIError("INVALID_INPUT", "--space must not be empty", ExitCode.USAGE_ERROR);
  }
  const { baseUrl, adminSecret } = resolveNodeSyncTarget(options);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return fetchAdminJson<SyncSpaceResponse>(
    `${baseUrl}/admin/replication/sync/${encodeURIComponent(space)}`,
    "POST",
    adminSecret,
    fetchImpl,
    options.timeoutMs,
  );
}
