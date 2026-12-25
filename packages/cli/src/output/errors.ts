import { closeReplication, registeredReplications } from "../lib/replication-registry.js";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ExitCode, CONFIG_DIR, CONFIG_FILE, PROFILES_DIR, DEFAULT_PROFILE } from "../config/constants.js";
import { describeStateFolderError } from "../config/state-permission.js";
import { recordDiagnosticFailure } from "../lib/diagnostic-logs.js";
import { ProfileDeletedError, ProfileLockTimeoutError, ProfileSymlinkError } from "@tinycloud/operations/state";
import { isSafeRecovery } from "@tinycloud/operations/recovery";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { operationWarnings, outputError, outputJson, type ErrorOutputDetails } from "./formatter.js";
import { safeBlock } from "./safe-text.js";
import { describeStorageRejection, storageRejection } from "./storage.js";
import { drainWarnings, mergeWarnings } from "./warnings.js";

// Light copies of error-classification rules keep CLI startup free of SDK/WASM imports;
// parity against @tinycloud/sdk-core, @tinycloud/bootstrap, and @tinycloud/operations is tested in errors.test.ts.
const NAMED_KEYS_UNSUPPORTED = "NAMED_KEYS_UNSUPPORTED";
const NAMED_KEYS_UNSUPPORTED_MESSAGE =
  "This TinyCloud node can't save secrets, because it doesn't support per-secret keys (encryption-named-keys-v1). " +
  "Nothing was saved. Secrets already on it can be read, listed and deleted. " +
  "To save secrets here, whoever runs the node needs to upgrade it.";
const NAMED_KEYS_CHECK_FAILED = "NAMED_KEYS_CHECK_FAILED";
const NAMED_KEYS_CHECK_FAILED_MESSAGE =
  "Couldn't reach this TinyCloud node to check that it can save secrets. Nothing was saved. Try again in a moment.";

const SERVICE_LONG_TO_SHORT: Readonly<Record<string, string>> = Object.freeze({
  "tinycloud.kv": "kv",
  "tinycloud.space": "space",
  "tinycloud.sql": "sql",
  "tinycloud.duckdb": "duckdb",
  "tinycloud.capabilities": "capabilities",
  "tinycloud.hooks": "hooks",
  "tinycloud.encryption": "encryption",
  "tinycloud.delegation": "delegation",
});

const GRANTABLE_ACTIONS = new Set([
  "tinycloud.kv/get",
  "tinycloud.kv/list",
  "tinycloud.kv/metadata",
  "tinycloud.kv/put",
  "tinycloud.kv/del",
  "tinycloud.kv/delete",
  "tinycloud.kv/sync",
  "tinycloud.kv/retain",
  "tinycloud.sql/read",
  "tinycloud.sql/select",
  "tinycloud.sql/write",
  "tinycloud.sql/schema",
  "tinycloud.sql/admin",
  "tinycloud.duckdb/read",
  "tinycloud.duckdb/write",
  "tinycloud.duckdb/admin",
  "tinycloud.duckdb/import",
  "tinycloud.duckdb/export",
  "tinycloud.duckdb/select",
  "tinycloud.capabilities/read",
  "tinycloud.delegation/status",
  "tinycloud.delegation/list",
  "tinycloud.hooks/subscribe",
  "tinycloud.hooks/register",
  "tinycloud.hooks/list",
  "tinycloud.hooks/unregister",
  "tinycloud.encryption/decrypt",
  "tinycloud.encryption/network.create",
  "tinycloud.encryption/network.revoke",
  "tinycloud.encryption/member.admit",
  "tinycloud.encryption/key.create",
  "tinycloud.encryption/key.block",
  "tinycloud.encryption/key.unblock",
  "tinycloud.encryption/key.delete",
  "tinycloud.space/host",
  "tinycloud.space/create",
  "tinycloud.space/retire-owner",
  "tinycloud.space/delete",
  "tinycloud.space/list",
  "tinycloud.space/info",
  "tinycloud.resource/list",
  "tinycloud.resource/dependencies",
  "tinycloud.resource/delete",
  "tinycloud.vfs/get",
  "tinycloud.vfs/list",
  "tinycloud.vfs/metadata",
  "tinycloud.vfs/put",
  "tinycloud.vfs/delete",
]);

const CAPABILITY_SERVICES = new Set([
  "kv",
  "sql",
  "duckdb",
  "capabilities",
  "delegation",
  "hooks",
  "encryption",
  "space",
  "resource",
  "vfs",
]);

const MAX_CAUSE_DEPTH = 8;
const SECRET_REQUEST_MAX_NAMES = 10;
const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
const ENCRYPTION_URN_PREFIX = "urn:tinycloud:encryption:";
const NETWORK_NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
const REVOKED_GRANT_BODY =
  /\b401 - (?:Invalid invocation: )?delegation-(?:revoked: [A-Za-z0-9]+|ancestor-revoked: ancestor=[A-Za-z0-9]+ invoked=[A-Za-z0-9]+)\s*$/;
const REVOKED_GRANT_CODES: ReadonlySet<unknown> = new Set([
  "AUTH_DELEGATION_REVOKED",
  "AUTH_DELEGATION_ANCESTOR_REVOKED",
]);
const NODE_REVOCATION_CODES: ReadonlySet<unknown> = new Set([
  "delegation_revoked",
  "parent_revoked",
  "ancestor_revoked",
]);
const REVOKED_GRANT_MESSAGE =
  `This grant was revoked. Ask the owner for a new grant (\`${CLI_NAME} auth request ...\`).`;

function isValidSecretName(name: string): boolean {
  return name.length <= 64 && SECRET_NAME_RE.test(name);
}

function isValidEncryptionNetworkId(networkId: string): boolean {
  if (!networkId.startsWith(ENCRYPTION_URN_PREFIX)) return false;
  const body = networkId.slice(ENCRYPTION_URN_PREFIX.length);
  const lastColon = body.lastIndexOf(":");
  if (lastColon <= 0 || lastColon === body.length - 1) return false;
  const ownerDid = body.slice(0, lastColon);
  const name = body.slice(lastColon + 1);
  if (!ownerDid.startsWith("did:")) return false;
  const didParts = ownerDid.split(":");
  if (didParts.length < 3 || didParts.some((p) => p.length === 0)) return false;
  return NETWORK_NAME_RE.test(name);
}

function parseCapabilityResource(
  resource: string,
  service: string,
): { space: string; path: string } | undefined {
  if (
    resource.length === 0 ||
    resource.length > 1024 ||
    !CAPABILITY_SERVICES.has(service) ||
    /[\s\p{C}*#]/u.test(resource) ||
    resource.includes("://")
  ) return undefined;

  const segments = resource.split("/");
  if (!/^tinycloud:[A-Za-z0-9][A-Za-z0-9:._-]*$/.test(segments[0])) return undefined;
  const serviceIndex = segments.findIndex((segment, index) =>
    index > 0 && CAPABILITY_SERVICES.has(segment),
  );
  if (serviceIndex < 1 || segments[serviceIndex] !== service) return undefined;
  if (segments.slice(1, serviceIndex).some((segment) =>
    segment.length === 0 || segment === "." || segment === "..",
  )) return undefined;
  const pathSegments = segments.slice(serviceIndex + 1);
  if (pathSegments.some((segment) => segment === "." || segment === "..")) return undefined;
  if (service !== "kv" && (pathSegments.length === 0 || pathSegments[pathSegments.length - 1] === "")) return undefined;

  return {
    space: segments.slice(0, serviceIndex).join("/"),
    path: pathSegments.join("/"),
  };
}

function safeCapabilityResource(value: unknown, service: string, action: string): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024) return false;
  if (service === "encryption" && value.startsWith(ENCRYPTION_URN_PREFIX)) {
    if (
      !/^[A-Za-z0-9_][A-Za-z0-9_.:/-]*$/.test(value) ||
      value.includes("//") ||
      value.split("/").some((segment) => segment === "." || segment === "..")
    ) return false;
    return isValidEncryptionNetworkId(value);
  }
  const parsed = parseCapabilityResource(value, service);
  return parsed !== undefined &&
    (!parsed.path.endsWith("/") || (service === "kv" && action === "tinycloud.kv/list")) &&
    (parsed.path !== "" || (service === "kv" && action === "tinycloud.kv/list"));
}

function errorStatusOf(node: Record<string, unknown>): number | undefined {
  const meta = node.meta;
  const candidates = [
    node.status,
    node.statusCode,
    typeof meta === "object" && meta !== null
      ? (meta as Record<string, unknown>).status
      : undefined,
  ];
  for (const candidate of candidates) {
    if (
      typeof candidate === "number" &&
      Number.isInteger(candidate) &&
      candidate >= 400 &&
      candidate <= 599
    ) {
      return candidate;
    }
  }
  return undefined;
}

function authorizationVerdictOf(error: unknown): "unauthenticated" | "forbidden" | "other" | undefined {
  const seen = new Set<unknown>();
  let sawUnauthorizedCode = false;
  let node: unknown = error;
  for (
    let depth = 0;
    depth < MAX_CAUSE_DEPTH && typeof node === "object" && node !== null && !seen.has(node);
    depth += 1
  ) {
    seen.add(node);
    const record = node as Record<string, unknown>;
    const status = errorStatusOf(record);
    if (status === 401) return "unauthenticated";
    if (status === 403) return "forbidden";
    if (status !== undefined) return "other";
    if (record.code === "AUTH_UNAUTHORIZED") sawUnauthorizedCode = true;
    node = record.cause;
  }
  return sawUnauthorizedCode ? "forbidden" : undefined;
}

function validatedCapabilityOf(
  error: unknown,
): { resource: string; requiredAction: string } | undefined {
  const verdict = authorizationVerdictOf(error);
  if (verdict !== "unauthenticated" && verdict !== "forbidden") return undefined;

  const seen = new Set<unknown>();
  let node: unknown = error;
  for (
    let depth = 0;
    depth < MAX_CAUSE_DEPTH && typeof node === "object" && node !== null && !seen.has(node);
    depth += 1
  ) {
    seen.add(node);
    const record = node as Record<string, unknown>;
    const status = errorStatusOf(record);
    const meta = record.meta;
    if (
      (status === 401 || status === 403 || (status === undefined && record.code === "AUTH_UNAUTHORIZED")) &&
      typeof meta === "object" && meta !== null && !Array.isArray(meta)
    ) {
      const metadata = meta as Record<string, unknown>;
      const { resource, requiredAction } = metadata;
      if (typeof requiredAction === "string" && GRANTABLE_ACTIONS.has(requiredAction)) {
        const actionService = requiredAction.slice("tinycloud.".length, requiredAction.indexOf("/"));
        const explicitService = record.service === undefined ? metadata.service : record.service;
        if (
          safeCapabilityResource(resource, actionService, requiredAction) &&
          (explicitService === undefined ||
            explicitService === actionService ||
            explicitService === `tinycloud.${actionService}`)
        ) {
          return { resource, requiredAction };
        }
      }
    }
    node = record.cause;
  }
  return undefined;
}

function nodeRefusalText(body: string): string {
  const trimmed = body.trim();
  if (!trimmed.startsWith("{")) return body;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return body;
  }
  return typeof parsed === "object" && parsed !== null &&
    "code" in parsed && NODE_REVOCATION_CODES.has(parsed.code) &&
    "error" in parsed && typeof parsed.error === "string"
    ? parsed.error
    : body;
}

function isRevokedGrantRefusal(error: unknown): boolean {
  if (authorizationVerdictOf(error) !== "unauthenticated") return false;
  const seen = new Set<unknown>();
  let node: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && typeof node === "object" && node !== null && !seen.has(node); depth += 1) {
    seen.add(node);
    const { code, message, cause } = node as { code?: unknown; message?: unknown; cause?: unknown };
    if (REVOKED_GRANT_CODES.has(code)) return true;
    if (typeof message === "string") {
      const sep = "401 - ";
      const start = message.indexOf(sep);
      const end = start + sep.length;
      const readable = start < 0 ? message : message.slice(0, end) + nodeRefusalText(message.slice(end));
      if (REVOKED_GRANT_BODY.test(readable)) return true;
    }
    node = cause;
  }
  return false;
}

let activeProfileName: string | undefined;

/** Recorded by ProfileManager.resolveContext so hints can name the right profile. */
export function setActiveProfileName(name: string): void {
  activeProfileName = name;
}

/** Every command that reports `GRANT_REVOKED` exits with this (documented: 5, a refused grant). */
export const GRANT_REVOKED_EXIT_CODE = ExitCode.PERMISSION_DENIED;

/** What an agent needs while an OpenKey approval is still outstanding: the link to send and when it stops working. */
export interface ApprovalPending {
  readonly step: number;
  readonly of: number;
  readonly approvalUrl: string;
  readonly expiresAt: string;
}

/** The `pending` object of an APPROVAL_PENDING error, rebuilt field by field, or undefined for any other error. */
export function approvalPendingOf(error: { code: string; metadata?: Record<string, unknown> }): ApprovalPending | undefined {
  const pending = error.code === "APPROVAL_PENDING" ? error.metadata?.pending : undefined;
  if (typeof pending !== "object" || pending === null) return undefined;
  const { step, of, approvalUrl, expiresAt } = pending as Record<string, unknown>;
  if (typeof step !== "number" || !Number.isInteger(step) || typeof of !== "number" || !Number.isInteger(of) ||
    typeof approvalUrl !== "string" || typeof expiresAt !== "string") return undefined;
  return { step, of, approvalUrl, expiresAt };
}

export class CLIError extends Error {
  readonly status?: number;

  constructor(
    public code: string,
    message: string,
    public exitCode: number = ExitCode.ERROR,
    public metadata?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CLIError";
    if (typeof metadata?.status === "number" && Number.isInteger(metadata.status) &&
      metadata.status >= 400 && metadata.status <= 599) this.status = metadata.status;
  }
}

/** Keep registry failures uniform and value-free across service and thrown errors. */
function registryUnavailableError(error: unknown): CLIError | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const record = error as { code?: unknown; message?: unknown; meta?: unknown; cause?: unknown };
  let failure: { code?: unknown; meta?: unknown } | undefined;
  if (record.code === "registry_unavailable" && typeof record.message === "string") {
    failure = record;
  } else if (typeof record.cause === "object" && record.cause !== null) {
    const cause = record.cause as { code?: unknown; message?: unknown; meta?: unknown };
    if (cause.code === "registry_unavailable" && typeof cause.message === "string") {
      failure = cause;
    }
  }
  if (!failure) return undefined;
  const meta = typeof failure.meta === "object" && failure.meta !== null && !Array.isArray(failure.meta)
    ? failure.meta as Record<string, unknown>
    : undefined;
  return new CLIError(
    "REGISTRY_UNAVAILABLE",
    meta?.reason === "no-saved-settings"
      ? "Couldn't reach your storage settings, and none are saved on this computer yet, so this didn't run. Try again in a few minutes."
      : "Couldn't get your storage settings. Try again in a few minutes.",
    ExitCode.ERROR,
  );
}

/**
 * Convert a service or operation result once, before the CLI's own errors
 * become immutable decisions. A typed HTTP status decides first. Without one,
 * an operation's own typed decision (`AUTH_REQUIRED`, `PERMISSION_DENIED`,
 * for example an expired stored session or a node refusal operations already
 * classified) keeps its exit code.
 */
export function cliErrorFromService(
  error: { code: string; message: string; meta?: Record<string, unknown>; status?: number; statusCode?: number },
  message = error.message,
): CLIError {
  if (error instanceof CLIError) return error;
  if (error.code === NAMED_KEYS_UNSUPPORTED) {
    return new CLIError(NAMED_KEYS_UNSUPPORTED, NAMED_KEYS_UNSUPPORTED_MESSAGE, ExitCode.NAMED_KEYS_UNSUPPORTED);
  }
  if (error.code === NAMED_KEYS_CHECK_FAILED) {
    // Retryable: the node could not be asked. Nothing was saved, so it is a network-class exit.
    return new CLIError(NAMED_KEYS_CHECK_FAILED, NAMED_KEYS_CHECK_FAILED_MESSAGE, ExitCode.NETWORK_ERROR);
  }
  const nodeRetry = nodeRetryError(error);
  if (nodeRetry) return nodeRetry;
  const storageFull = storageFullError(error);
  if (storageFull) return storageFull;
  const meta = { ...error.meta };
  // Service metadata is not allowed to supply an arbitrary displayed command hint.
  delete meta.hint;
  const status = error.status ?? error.statusCode;
  if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) meta.status = status;
  const verdict = authorizationVerdictOf({ ...error, meta });
  if (verdict === undefined) {
    const unavailable = registryUnavailableError(error);
    if (unavailable) return unavailable;
  }
  if (verdict === undefined && message.includes("Missing private key parameter in JWK")) {
    return missingPrivateKeyError();
  }
  const missingCapability = validatedCapabilityOf({ ...error, meta }) !== undefined;
  const denied = verdict === "forbidden" || (verdict === "unauthenticated" && missingCapability) ||
    (verdict === undefined && error.code === "PERMISSION_DENIED");
  const unauthenticated = !denied &&
    (verdict === "unauthenticated" || (verdict === undefined && error.code === "AUTH_REQUIRED"));
  // The node names a revoked grant in its 401 body; say so instead of asking for a new sign-in.
  if (unauthenticated && isRevokedGrantRefusal({ ...error, meta, message })) {
    return new CLIError("GRANT_REVOKED", REVOKED_GRANT_MESSAGE, GRANT_REVOKED_EXIT_CODE, { status: 401 });
  }
  return new CLIError(
    denied ? "PERMISSION_DENIED" : unauthenticated ? "AUTH_REQUIRED" : error.code,
    message,
    denied ? ExitCode.PERMISSION_DENIED : unauthenticated ? ExitCode.AUTH_REQUIRED : ExitCode.ERROR,
    meta,
  );
}

/**
 * The SDK's node retry codes (`NODE_BUSY`, `REQUEST_TIMEOUT`, `OUTCOME_UNKNOWN`)
 * as one plain message each. The SDK's `meta.retryAfterMs` (the node's
 * Retry-After) names the wait; the CLI never retries by itself. Read from the
 * SDK error's `meta` or a CLIError's `metadata`, so every command's shape maps
 * the same way.
 */
function nodeRetryError(error: unknown): CLIError | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { code, meta, metadata } = error as { code?: unknown; meta?: unknown; metadata?: unknown };
  if (code !== "NODE_BUSY" && code !== "REQUEST_TIMEOUT" && code !== "OUTCOME_UNKNOWN") return undefined;
  const details = (typeof meta === "object" && meta !== null ? meta : typeof metadata === "object" && metadata !== null ? metadata : {}) as Record<string, unknown>;
  const retryAfterMs = details.retryAfterMs;
  const wait = typeof retryAfterMs === "number" && Number.isFinite(retryAfterMs) && retryAfterMs >= 0
    ? `in ${Math.max(1, Math.ceil(retryAfterMs / 1000))} s`
    : "shortly";
  if (code === "OUTCOME_UNKNOWN") {
    return new CLIError(
      code,
      "Outcome unknown: the node may have applied the write. Check before retrying.",
      ExitCode.NODE_ERROR,
      { ...details, hint: "Read the data back before running the command again; repeating a write that already applied can duplicate it." },
    );
  }
  return new CLIError(
    code,
    code === "NODE_BUSY" ? `The node is busy, try again ${wait}.` : `The node timed out before applying anything, try again ${wait}.`,
    ExitCode.NODE_ERROR,
    details,
  );
}

export function wrapError(error: unknown): CLIError {
  // A node retry signal (busy, deadline, unknown outcome) is not a network problem.
  const nodeRetry = nodeRetryError(error);
  if (nodeRetry) return nodeRetry;
  // A write refused for storage reads the same for every command: one exit
  // code, the account totals when known, and the manage link. It is never a
  // network problem, so it never gets the switch-hosts hint.
  const storageFull = storageFullError(error);
  if (storageFull) return storageFull;
  if (error instanceof CLIError) return error;
  // The CLI's own folder can't be used: name it, the cause and the next step. A refused symlink check keeps its code.
  const folder = describeStateFolderError(error);
  if (folder) return new CLIError(error instanceof ProfileSymlinkError ? error.code : "STATE_FOLDER_NOT_WRITABLE", folder.message, ExitCode.ERROR, { hint: folder.hint });
  const message = error instanceof Error ? error.message : String(error);

  // A typed HTTP refusal wins over misleading response text, including text
  // that describes a different auth or local signing failure.
  const verdict = authorizationVerdictOf(error);
  if (verdict === "unauthenticated") {
    return new CLIError("AUTH_REQUIRED", message, ExitCode.AUTH_REQUIRED);
  }
  if (verdict === "forbidden") {
    return new CLIError("PERMISSION_DENIED", message, ExitCode.PERMISSION_DENIED);
  }
  const unavailable = registryUnavailableError(error);
  if (unavailable) return unavailable;

  // A genuinely untyped signer restore failure is local auth state. Never
  // interpret HTTP response text (or a command's deliberate CLIError) as JWK state.
  if (verdict === undefined && message.includes("Missing private key parameter in JWK")) {
    return missingPrivateKeyError();
  }

  // Any profile write (session, key, profile settings, stores) waits on the
  // profile lock; a timeout means another tc/MCP process held it, not that
  // the profile is broken.
  if (error instanceof ProfileLockTimeoutError) {
    return new CLIError(
      "PROFILE_LOCK_TIMEOUT",
      `${message} Another tc or MCP process held this profile's lock, so the change that needed it was not written.`,
      ExitCode.ERROR,
      { hint: "Wait for the other command to finish and retry. A crashed process's lock is reclaimed automatically after 30 s." },
    );
  }

  // A store write that waited out a `tc profile delete` of its profile.
  if (error instanceof ProfileDeletedError) {
    return new CLIError("PROFILE_NOT_FOUND", message);
  }
  if (error instanceof ProfileSymlinkError) {
    return new CLIError("PROFILE_SYMLINK", message, ExitCode.ERROR);
  }

  // Map known error patterns to exit codes
  if (verdict === undefined && (message.includes("Not signed in") || message.includes("AUTH_EXPIRED") || message.includes("Session expired"))) {
    return new CLIError("AUTH_REQUIRED", message, ExitCode.AUTH_REQUIRED);
  }
  if (message.includes("NOT_FOUND") || message.includes("KV_NOT_FOUND")) {
    return new CLIError("NOT_FOUND", message, ExitCode.NOT_FOUND);
  }
  if (verdict === undefined && message.includes("PERMISSION_DENIED")) {
    return new CLIError("PERMISSION_DENIED", message, ExitCode.PERMISSION_DENIED);
  }
  if (message.includes("ECONNREFUSED") || message.includes("ETIMEDOUT") || message.includes("fetch failed")) {
    return new CLIError("NETWORK_ERROR", message, ExitCode.NETWORK_ERROR);
  }

  return new CLIError("ERROR", message, ExitCode.ERROR);
}

function missingPrivateKeyError(): CLIError {
  const profileName = activeProfileName ?? process.env.TC_PROFILE ?? DEFAULT_PROFILE;
  return new CLIError(
    "AUTH_REQUIRED",
    `Profile "${profileName}" cannot restore its session because its private key material is missing.`,
    ExitCode.AUTH_REQUIRED,
    { hint: `Sign in again with: ${CLI_NAME} --profile ${profileName} auth login --method openkey` },
  );
}

/**
 * The CLI error for a write refused because the owner's TinyCloud storage is
 * full. `progress` replaces "nothing was written" when earlier writes in the
 * same command already landed (e.g. `Insert into "t" failed after 3 row(s): `).
 */
export function storageFullError(error: unknown, progress?: string): CLIError | undefined {
  if (error instanceof CLIError && error.exitCode === ExitCode.STORAGE_FULL) return error;
  const rejection = storageRejection(error);
  if (!rejection) return undefined;
  const { message, hint } = describeStorageRejection(rejection, progress);
  return new CLIError(rejection.code, message, ExitCode.STORAGE_FULL, { hint });
}

export async function handleError(error: unknown): Promise<never> {
  const cliError = wrapError(error);
  await recordDiagnosticFailure(cliError, CONFIG_DIR).catch(() => undefined);
  const pending = approvalPendingOf(cliError);
  if (pending) {
    // Not a failure: the owner has not answered yet. stdout carries the one JSON object an agent acts on.
    outputJson({ pending });
    process.stderr.write(`${safeBlock(cliError.message)}\n`);
    if (registeredReplications().size === 0) return process.exit(cliError.exitCode);
    return closeReplication().then(() => process.exit(cliError.exitCode));
  }
  // A pre-built hint on the error (e.g. the identity-aware SPACE_NOT_HOSTED
  // hint) takes precedence over the derived auth/network hints.
  const prebuilt = typeof cliError.metadata?.hint === "string"
    ? (cliError.metadata.hint as string)
    : undefined;
  const hint = prebuilt ?? buildAuthHint(cliError) ??
    (cliError.code === "NETWORK_ERROR" ? buildNetworkHint() : undefined);
  // Never expose arbitrary SDK/server metadata (or share adapter secrets).
  // Only the KV authorization fields used by the capability hint are public.
  const authMeta = cliError.code === "AUTH_REQUIRED" || cliError.code === "PERMISSION_DENIED"
    ? cliError.metadata
    : undefined;
  const meta: Record<string, unknown> = {};
  if (cliError.code === "GRANT_REVOKED_LOCAL_REMOVE_FAILED" &&
    typeof cliError.metadata?.causeCode === "string" &&
    /^[A-Z][A-Z0-9_]{0,63}$/.test(cliError.metadata.causeCode)) {
    meta.causeCode = cliError.metadata.causeCode;
  }
  if (cliError.status !== undefined && authMeta !== undefined) meta.status = cliError.status;
  const capability = validatedCapabilityOf({ meta: authMeta });
  if (capability) {
    meta.resource = capability.resource;
    meta.requiredAction = capability.requiredAction;
  }
  const deniedNames = cliError.metadata?.deniedNames;
  const rawRecovery = cliError.metadata?.recovery;
  const rawSetup = cliError.code === "NOT_FOUND" || cliError.code === "PERMISSION_DENIED"
    ? cliError.metadata?.setup
    : undefined;
  const needsSecretRequestOps = rawSetup !== undefined ||
    (typeof rawRecovery === "object" && rawRecovery !== null && "action" in rawRecovery && rawRecovery.action === "request_access");
  const secretRequestOps = needsSecretRequestOps ? await import("@tinycloud/operations/secret-request") : undefined;
  const recovery = safeCliRecovery(rawRecovery, {
    deniedNames: Array.isArray(deniedNames) && deniedNames.every((name) => typeof name === "string") ? deniedNames : [],
  }, secretRequestOps?.isSafeRequestAccessRecovery);
  const setup = rawSetup !== undefined && secretRequestOps
    ? safeCliSetup(rawSetup, secretRequestOps.buildSecretRequestUrl)
    : undefined;
  const progress = cliError.code === "NETWORK_ERROR" || cliError.code === "CANCELLED"
    ? safeCliProgress(cliError.metadata?.progress)
    : undefined;
  outputError(cliError.code, cliError.message, hint, {
    ...(recovery ? { recovery } : {}),
    ...(setup ? { setup } : {}),
    ...(progress ? { progress } : {}),
    ...(Object.keys(meta).length ? { meta } : {}),
    warnings: mergeWarnings(drainWarnings(), operationWarnings(cliError.metadata?.warnings)),
  });
  if (registeredReplications().size === 0) return process.exit(cliError.exitCode);
  return closeReplication().then(() => process.exit(cliError.exitCode));
}

/**
 * The `error.recovery` a CLI error may print, validated by its `action`
 * (R7-1). `sign_in` and `complete_migration` use the operations redaction
 * policy; `request_access` must name only denied names from the status
 * output that produced it (`context.deniedNames`; `[]` for every other
 * caller, so they can never emit it). Anything else is dropped.
 */
export function safeCliRecovery(
  value: unknown,
  context: { readonly deniedNames: readonly string[] },
  isSafeRequestAccess?: (value: unknown, deniedNames: readonly string[]) => value is { action: "request_access"; names: readonly string[]; owner: string; scope?: string },
): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value) || !("action" in value)) return undefined;
  const action = value.action;
  switch (action) {
    case "sign_in":
    case "complete_migration":
      return isSafeRecovery(value, action) ? { ...value } : undefined;
    case "request_access":
      return isSafeRequestAccess?.(value, context.deniedNames)
        ? { ...value, names: [...value.names] }
        : undefined;
    default:
      return undefined;
  }
}

const SETUP_KEYS: Record<string, true> = { url: true, names: true, scope: true, owner: true, action: true };

/**
 * Exactly `{url, names, scope?, owner, action: "add_secret"}`, where `url` is
 * the canonical `/request` link the builder produces for those fields.
 */
function safeCliSetup(
  value: unknown,
  buildUrl: (input: { owner: string; names: readonly string[]; scope?: string }) => { url: string; owner: string; names: readonly string[] },
): ErrorOutputDetails["setup"] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  // Plain JSON-like metadata object: the checks below validate every key read.
  const setup: Record<string, unknown> = { ...value };
  if (!Object.keys(setup).every((key) => SETUP_KEYS[key] === true)) return undefined;
  const { url, names, scope, owner, action } = setup;
  if (action !== "add_secret" || typeof url !== "string" || typeof owner !== "string") return undefined;
  if (!Array.isArray(names) || !names.every((name) => typeof name === "string")) return undefined;
  if (scope !== undefined && typeof scope !== "string") return undefined;
  try {
    const link = buildUrl({ owner, names, ...(scope !== undefined ? { scope } : {}) });
    if (link.url !== url || link.owner !== owner || link.names.length !== names.length) return undefined;
  } catch {
    return undefined;
  }
  return { url, names: [...names], ...(scope !== undefined ? { scope } : {}), owner, action };
}

function safeNameList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > SECRET_REQUEST_MAX_NAMES) return undefined;
  if (!value.every((name) => typeof name === "string" && isValidSecretName(name))) return undefined;
  if (new Set(value).size !== value.length) return undefined;
  return [...value];
}

/** Exactly `{present, pending}`, two disjoint lists of valid secret names. */
function safeCliProgress(value: unknown): ErrorOutputDetails["progress"] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  if (!("present" in value) || !("pending" in value) || Object.keys(value).length !== 2) return undefined;
  const present = safeNameList(value.present);
  const pending = safeNameList(value.pending);
  if (!present || !pending || present.some((name) => pending.includes(name))) return undefined;
  return { present, pending };
}

function buildAuthHint(error: CLIError): string | undefined {
  const capability = validatedCapabilityOf({ meta: error.metadata });
  if (!capability) return undefined;

  const spec = capSpecFromAuthMeta(capability.resource, capability.requiredAction);
  if (!spec) return undefined;
  return [
    "The active session is missing a TinyCloud capability.",
    `Request it with: ${CLI_NAME} auth request --cap '${spec.replaceAll("'", "'\\''")}'`,
    "Then retry the original command.",
  ].join("\n");
}

function capSpecFromAuthMeta(resource: string, action: string): string | undefined {
  const slash = action.indexOf("/");
  if (slash < 0) return undefined;
  const longService = action.slice(0, slash);
  const serviceShort = SERVICE_LONG_TO_SHORT[longService];
  if (!serviceShort) return undefined;
  const parsed = parseCapabilityResource(resource, serviceShort);
  if (!parsed) return undefined;
  const spaceName = parsed.space.slice(parsed.space.lastIndexOf(":") + 1);
  return `${longService}:${spaceName}:${parsed.path}:${action.slice(slash + 1)}`;
}

/**
 * Suggests alternate profiles when the active profile's host is unreachable.
 * Sync fs reads keep handleError synchronous so call sites don't need to await.
 *
 * Silent fallback to a default host is intentionally NOT done: different hosts
 * back different data stores, so an automatic switch could split or clobber
 * user data without their knowledge.
 */
function buildNetworkHint(): string | undefined {
  const readHost = (name: string): string | undefined => {
    try {
      const raw = readFileSync(join(PROFILES_DIR, name, "profile.json"), "utf8");
      return (JSON.parse(raw) as { host?: string }).host;
    } catch {
      return undefined;
    }
  };

  let activeName = activeProfileName ?? process.env.TC_PROFILE ?? DEFAULT_PROFILE;
  if (!activeProfileName) {
    try {
      const cfg = JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as { defaultProfile?: string };
      activeName = process.env.TC_PROFILE ?? cfg.defaultProfile ?? DEFAULT_PROFILE;
    } catch {
      // Config file not present yet — fall through with env/default.
    }
  }

  let names: string[];
  try {
    names = readdirSync(PROFILES_DIR);
  } catch {
    return undefined;
  }

  const activeHost = readHost(activeName);
  const others = names
    .filter((n) => n !== activeName)
    .map((n) => ({ name: n, host: readHost(n) }))
    .filter((p): p is { name: string; host: string } => Boolean(p.host));

  const lines: string[] = [];
  lines.push(activeHost ? `Active profile "${activeName}" → ${activeHost}` : `Active profile "${activeName}"`);

  if (others.length === 0) {
    lines.push(`No other profiles configured. Run \`${CLI_NAME} profile create <name>\` or \`${CLI_NAME} init\`.`);
  } else {
    lines.push(`Switch to a reachable profile:`);
    const longest = Math.max(...others.map((p) => p.name.length));
    for (const { name, host } of others) {
      lines.push(`  ${CLI_NAME} profile switch ${name.padEnd(longest)}   # ${host}`);
    }
  }
  lines.push(`Or override per-command with --host or TC_HOST.`);
  return lines.join("\n");
}
