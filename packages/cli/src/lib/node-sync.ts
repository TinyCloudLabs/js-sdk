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
}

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

export function resolveNodeSyncTarget(options: NodeSyncOptions = {}): {
  readonly baseUrl: string;
  readonly adminSecret: string;
} {
  const env = options.env ?? process.env;
  const paths = options.paths ?? resolveLocalNodePaths({ env });
  const localState = readLocalNodeState(paths.stateFile);

  const rawHost = options.host ?? localState?.url ?? env.TINYCLOUD_HOST;
  if (!rawHost || rawHost.trim().length === 0) {
    throw new CLIError(
      "MISSING_CONFIG",
      "Could not determine node URL. Pass --host <url> or configure a profile/local node.",
      ExitCode.USAGE_ERROR,
    );
  }
  const baseUrl = rawHost.trim().replace(/\/+$/, "");

  const envFile = localState?.envFile ?? paths.envFile;
  const secret =
    options.adminSecret?.trim() ||
    env.TINYCLOUD_ADMIN_SECRET?.trim() ||
    readAdminSecretFromEnvFile(envFile);

  if (!secret) {
    throw new CLIError(
      "MISSING_CONFIG",
      "TINYCLOUD_ADMIN_SECRET is required for node replication admin endpoints. Set TINYCLOUD_ADMIN_SECRET or add it to your node env file.",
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
): Promise<T> {
  const response = await fetchImpl(url, {
    method,
    headers: {
      Authorization: `Bearer ${adminSecret}`,
      Accept: "application/json",
    },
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
  );
}
