import type { Command } from "commander";
import { CLI_NAME } from "@tinycloud/operations/cli-name";
import { registerSecretsCommand } from "./secrets-command.js";
export { registerSecretsCommand };
import { readFile } from "node:fs/promises";
import { readStdin } from "@tinycloud/courier/stdin";
import { join } from "node:path";
import { constants as osConstants, homedir, hostname, userInfo } from "node:os";
import {
  type PermissionEntry,
  type PortableDelegation,
  type TinyCloudNode,
} from "@tinycloud/node-sdk";
// Namespace-shaped so tests that mock @tinycloud/node-sdk partially still load this module.
import * as nodeSdk from "@tinycloud/node-sdk";
import { appSecretScope, MAX_SECRET_NAME_LENGTH, SECRET_TYPES, secretNameTooLongRefusal } from "@tinycloud/sdk-core";
import { invokeOperation, invokeSecretsGetWithLocalAuthorityRetry } from "../lib/operations.js";
import { isLocalOwnerProfile, liveStoredLease, ownerSessionLacksProof } from "@tinycloud/operations/profile";
import {
  buildSecretManagerUrl,
  buildSecretRequestUrl,
  canonicalSecretRequestOwner,
  isValidSecretRequestScope,
  missingSecretRecovery,
  ownerOfSpace,
  resolveSecretsOwner,
  SecretRequestInputError,
  type SecretRequestLink,
  validSecretNames,
} from "@tinycloud/operations/secret-request";
import {
  SECRET_DECRYPT_CAPABILITY,
  secretCapabilityAction,
} from "@tinycloud/operations/secret-capabilities";
import { ProfileManager } from "../config/profiles.js";
import {
  formatCheck,
  formatSection,
  operationWarnings,
  outputJson,
  outputWarnings,
  shouldOutputJson,
  withSpinner,
} from "../output/formatter.js";
import { theme } from "../output/theme.js";
import { handleError, CLIError, cliErrorFromService, wrapError } from "../output/errors.js";
import { mergeWarnings } from "../output/warnings.js";
import { CLI_DEFAULT_SESSION_EXPIRY_MS, ExitCode } from "../config/constants.js";
import { validatePrivateOutput, writePrivateOutput } from "../lib/private-output.js";
import { ensureAuthenticated } from "../lib/sdk.js";
import { closeReplication } from "../lib/replication-registry.js";
import { sessionExpiredError, withSignInHint } from "../auth/session-expired.js";
import { sessionExpiresAt } from "../auth/scoped-login.js";
import { resolveSpaceUri } from "../lib/space.js";
import { assertSecretValueMatchesType, parseSecretTypeOption } from "../lib/secret-type.js";
import { tryOpenBrowser, warnBrowserNotOpened } from "../lib/browser.js";
import { currentCommandEntryMs } from "../lib/command-entry.js";
import { runProbeChild, type ProbeRequest } from "../lib/probe-child.js";
import { runCommand, type CommandOutcome } from "../lib/run-command.js";
import { safeInline } from "../output/safe-text.js";
import { abortableSleep, DEFAULT_WAIT_TIMEOUT, parseWaitTimeout, runSecretsWait } from "../lib/secrets-wait.js";
import { isBotHistoryScope, secretKeyPathForVaultPath, secretKeyResource, secretKeyResourceForVaultPath, isOverlongStoredScope, unreadableSecretNote } from "../lib/secret-keys.js";
import { canonicalNetworkUrn } from "../lib/owner-did.js";
import { migrateSecrets } from "@tinycloud/sdk-services/secrets/migrate";
import { secretReadPermissions } from "@tinycloud/sdk-services";
import { keyApprovalsLine, MOVE_APPROVAL_LEAD_BYTES, planKeyApprovals, type KeyApprovalPlan } from "../lib/key-approval-batches.js";
import { resolveProfilePosture, type CLIContext, type ProfileConfig } from "../config/types.js";
import {
  ensureDelegationAuthority,
  refreshOpenKeySession,
  runAuthRequest,
  type OpenKeyAcquisition,
} from "./auth.js";

// Mirrors `SECRETS_SPACE` in the secret-manager web app's tinycloud-manifest.ts.
// Secrets always live in the literal "secrets" space regardless of the active
// profile's default space; pass `--space` to target another secrets space.
const SECRETS_SPACE = "secrets";
type SecretAction = "get" | "put" | "del" | "list";
type SecretKvAbility =
  | ReturnType<typeof secretCapabilityAction>;
const SECRET_KV_ABILITIES: Record<SecretAction, SecretKvAbility> = {
  get: secretCapabilityAction("get"),
  put: secretCapabilityAction("put"),
  del: secretCapabilityAction("del"),
  list: secretCapabilityAction("list"),
};
type SecretResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; service?: string } };

export type CanonicalSecretGetResult = Awaited<ReturnType<typeof invokeOperation>>;

interface SecretScopeOptions {
  scope?: string;
  source?: "network";
}

interface DelegationCandidate {
  delegation: PortableDelegation;
  permissions: PermissionEntry[];
}

interface ResolvedDelegatedSecretSource extends DelegationCandidate {
  source: string;
}

type SecretDoctorCheck = {
  name: string;
  ok: boolean | "warn";
  detail?: string;
  hint?: string;
};

interface SecretDoctorResult {
  healthy: boolean;
  network: {
    name: string;
    networkId: string;
    exists: boolean;
    state?: string;
  };
  secret?: {
    name: string;
    path: string;
    scope?: string;
    exists: boolean | null;
    readable: boolean;
  };
  checks: SecretDoctorCheck[];
}

/** Monica S2j (TC-3284): `secrets network grant` from an OpenKey profile, which has no wallet key to sign with. */
export const NETWORK_GRANT_NEEDS_WALLET_KEY =
  "This profile signs in through OpenKey, and `secrets network grant` needs your wallet's own key to sign the grant. Set `TC_PRIVATE_KEY` and rerun it, or use a profile set up with `tc init --key-only` and `tc auth login --method local`.";

function authOptions(options: { privateKey?: string }): { privateKey?: string } | undefined {
  const privateKey = options.privateKey || process.env.TC_PRIVATE_KEY;
  return privateKey ? { privateKey } : undefined;
}

/**
 * D4: a local identity stores its own secrets and never gets a `/request`
 * link. Local means the shared profile predicate (local posture or auth
 * method, or a stored `privateKey`), or an explicit `--private-key` /
 * `TC_PRIVATE_KEY`.
 */
function effectiveLocal(profile: ProfileConfig | null, options: { privateKey?: string }): boolean {
  return (profile !== null && isLocalOwnerProfile(profile)) || authOptions(options) !== undefined;
}

/** A builder input error is a usage error (exit 2) under its own code. */
function secretRequestUsageError(error: unknown): unknown {
  return error instanceof SecretRequestInputError
    ? new CLIError(error.code, error.message, ExitCode.USAGE_ERROR)
    : error;
}

/**
 * The canonical scope of `--scope S` (CLI canonicalizer) or `--app ID`
 * (`appSecretScope`); both together is a usage error.
 */
function requestedSecretScope(options: { scope?: string; app?: string }): string | undefined {
  if (options.scope !== undefined && options.app !== undefined) {
    throw new CLIError("USAGE_ERROR", "Pass either --scope or --app, not both.", ExitCode.USAGE_ERROR);
  }
  if (options.app === undefined) return canonicalizeSecretScope(options.scope);
  try {
    return appSecretScope(options.app);
  } catch (error) {
    throw new CLIError("INVALID_SECRET_SCOPE", error instanceof Error ? error.message : String(error), ExitCode.USAGE_ERROR);
  }
}

const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;

/** `${user}@${short host}`, or none when the machine's names don't fit the link grammar. */
function defaultRequester(): string | undefined {
  try {
    const requester = `${userInfo().username}@${hostname().split(".")[0]}`;
    return requester.length <= 64 && !CONTROL_OR_FORMAT.test(requester) ? requester : undefined;
  } catch {
    return undefined;
  }
}

function resolveSecretScope(options: { scope?: string }): { scope?: string } | undefined {
  return options.scope ? { scope: options.scope } : undefined;
}

/**
 * Refuses TinyChat's reserved bot-history scope (and the other reserved scopes) before anything is signed in, asked,
 * read, written or deleted: every list, put, delete and migrate starts here. Compares the canonical scope, so a case
 * variant or a spaced spelling is the same scope.
 */
function refuseReservedSecretScope(options: { scope?: string }): void {
  canonicalizeSecretScope(resolveSecretScope(options)?.scope);
}

async function resolveSecretSpace(
  input: string | undefined,
  profileName: string,
): Promise<string | undefined> {
  return resolveSpaceUri(input, profileName, { useProfileDefault: false });
}

function secretsServiceForSpace(
  node: TinyCloudNode,
  spaceUri: string | undefined,
) {
  return spaceUri ? node.secretsForSpace(spaceUri) : node.secrets;
}

const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
const RESERVED_SECRET_SCOPES = new Set(["default", "global"]);

function canonicalizeSecretScope(scope: string | undefined): string | undefined {
  if (scope === undefined) return undefined;

  const trimmed = scope.trim();
  if (trimmed === "") {
    throw new CLIError(
      "INVALID_SECRET_SCOPE",
      "Secret scope must be non-empty; omit scope for global secrets.",
      ExitCode.USAGE_ERROR,
    );
  }

  const canonical = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  if (canonical === "") {
    throw new CLIError(
      "INVALID_SECRET_SCOPE",
      "Secret scope must contain at least one letter or number.",
      ExitCode.USAGE_ERROR,
    );
  }

  if (RESERVED_SECRET_SCOPES.has(canonical) || isBotHistoryScope(canonical)) {
    throw new CLIError(
      "INVALID_SECRET_SCOPE",
      `Secret scope ${JSON.stringify(scope)} is reserved; omit scope for global secrets.`,
      ExitCode.USAGE_ERROR,
    );
  }

  return canonical;
}

// Mirrors `resolveSecretPath()` in @tinycloud/sdk-services/src/secrets/paths.ts.
// The `vault/` prefix is the wire-level KV path that DataVaultService writes
// to (see DataVaultService.put), and is what `tinycloud.vault` permissions
// expand to via vaultActionExpansion() in sdk-core/src/manifest.ts. Keep this
// helper in sync with the SDK's `permissionPaths.vault` shape.
function resolveSecretPath(
  name: string,
  options: SecretScopeOptions = {},
): { name: string; scope?: string; vaultKey: string; permissionPaths: { vault: string } } {
  const normalizedName = name.trim();
  if (!SECRET_NAME_RE.test(normalizedName)) {
    throw new CLIError(
      "INVALID_SECRET_NAME",
      `Invalid secret name ${JSON.stringify(name)}. Secret names must match ${SECRET_NAME_RE.source}.`,
      ExitCode.USAGE_ERROR,
    );
  }

  const scope = canonicalizeSecretScope(options.scope);
  const vaultKey = scope === undefined
    ? `secrets/${normalizedName}`
    : `secrets/scoped/${scope}/${normalizedName}`;

  return {
    name: normalizedName,
    ...(scope !== undefined ? { scope } : {}),
    vaultKey,
    permissionPaths: {
      vault: `vault/${vaultKey}`,
    },
  };
}

function resolveSecretListPrefix(options: SecretScopeOptions = {}): string {
  const scope = canonicalizeSecretScope(options.scope);
  return scope === undefined
    ? "vault/secrets/"
    : `vault/secrets/scoped/${scope}/`;
}

function resolveProfilesDir(): string {
  const home = process.env.TC_HOME ?? process.env.HOME ?? process.env.USERPROFILE ?? homedir();
  return join(home, ".tinycloud", "profiles");
}

async function ensureSecretsNode(
  ctx: CLIContext,
  options: { privateKey?: string; space?: string },
  openKeyAcquisition?: OpenKeyAcquisition,
  selectedProfile?: ProfileConfig,
): Promise<TinyCloudNode> {
  const auth = authOptions(options);
  if (auth?.privateKey) {
    return ensureAuthenticated(ctx, auth);
  }

  const profile = selectedProfile ?? await ProfileManager.getProfile(ctx.profile).catch(() => null);
  if (profile?.authMethod === "openkey" && canRequestOwnerPermissions(profile)) {
    const session = await ProfileManager.getSession(ctx.profile);
    if (!session || isStoredSessionExpired(session) || ownerSessionLacksProof(session, profile)) {
      if (!process.stdin.isTTY && !process.stderr.isTTY) {
        throw new CLIError(
          "AUTH_REQUIRED",
          `Profile "${ctx.profile}" has ${session ? "an expired or unverified" : "no"} OpenKey session; headless secret access cannot open a browser login.`,
          ExitCode.AUTH_REQUIRED,
          { hint: scopedSecretSessionHint(ctx.profile) },
        );
      }
      // The refresh replaces the refused session; it targets the node discovery picks.
      const { completeDeferredLocalDiscovery } = await import("../lib/host.js");
      await completeDeferredLocalDiscovery(ctx);
      // A replica sign-in can restore a different scope. The plain refresh requests only the default space.
      const reason = profile.replication?.prefixes.length
        ? undefined
        : "Sign in so your agent can use your TinyCloud.";
      if (reason && !ctx.quiet && !shouldOutputJson()) {
        // An explicit space may need the refreshed session to resolve. If it can't be resolved yet, don't make a scope claim.
        const space = options.space ? await resolveSecretSpace(options.space, ctx.profile).catch(() => undefined) : undefined;
        const excludesSecrets = !options.space || (space !== undefined && !space.endsWith(":default"));
        process.stderr.write(`${reason}${excludesSecrets ? " This doesn't include your secrets." : ""}\n`);
      }
      await withSpinner(
        session ? "Refreshing TinyCloud session..." : "Creating TinyCloud session...",
        () => refreshOpenKeySession(ctx.profile, ctx.host, { openKeyAcquisition, reason }),
      );
    }
  }

  return ensureAuthenticated(ctx, auth);
}

function secretCommandReason(action: SecretAction, name?: string): string {
  switch (action) {
    case "list": return "See the names of your secrets.";
    case "get": return name ? `Read the secret ${name}.` : "Read your secrets.";
    case "put": return name ? `Save the secret ${name}.` : "Save secrets.";
    case "del": return name ? `Delete the secret ${name}.` : "Delete secrets.";
  }
}

async function runSecretOperation<T>(params: {
  ctx: CLIContext;
  node: TinyCloudNode;
  action: SecretAction;
  name?: string;
  scopeOptions?: SecretScopeOptions;
  space?: string;
  label: string;
  operation: () => Promise<SecretResult<T>>;
  /** Test seam for the owner OpenKey acquisition boundary. */
  openKeyAcquisition?: OpenKeyAcquisition;
}): Promise<SecretResult<T>> {
  const first = await runSecretOperationAttempt(params.label, params.operation);
  if (first.ok || !shouldRequestSecretPermissions(first.error)) {
    return first;
  }

  const profile = await ProfileManager.getProfile(params.ctx.profile);
  if (!canRequestOwnerPermissions(profile)) {
    return first;
  }
  assertOwnerApprovalPossible(
    params.ctx.profile,
    profile,
    params.action,
    params.name,
    [],
    params.scopeOptions?.scope,
    params.space,
    secretEncryptionNetworkId(params.node, params.space),
  );

  const requested = secretPermissionEntries({
    action: params.action,
    name: params.name,
    options: params.scopeOptions,
    space: params.space,
    node: params.node,
  });
  await withSpinner("Requesting secret permissions...", () =>
    ensureDelegationAuthority({
      ctx: params.ctx,
      profile,
      node: params.node,
      requested,
      expiryOption: undefined,
      reason: secretCommandReason(params.action, params.name),
      force: true,
      anchorSpace: params.space ?? SECRETS_SPACE,
      openKeyAcquisition: params.openKeyAcquisition,
    }),
  );

  return runSecretOperationAttempt(params.label, params.operation);
}


/** Browser approval is possible when the person can see stderr or answer on stdin. */
function assertOwnerApprovalPossible(
  profileName: string,
  profile: ProfileConfig,
  action: SecretAction,
  name?: string,
  missing: readonly Readonly<Record<string, unknown>>[] = [],
  scope?: string,
  space?: string,
  networkId?: string,
): void {
  if (profile.authMethod !== "openkey" || process.stdin.isTTY || process.stderr.isTTY) return;
  const command = `${CLI_NAME} secrets ${action === "del" ? "delete" : action}${name ? ` ${name}` : ""}`;
  throw new CLIError(
    "PERMISSION_DENIED",
    action === "get"
      ? missing.length > 0 && missing.every((permission) =>
          permission.service === "tinycloud.encryption" &&
          Array.isArray(permission.actions) &&
          permission.actions.length > 0 &&
          permission.actions.every((capability: string) => capability === SECRET_DECRYPT_CAPABILITY))
        ? `Profile "${profileName}" lacks the scoped decrypt authority (${SECRET_DECRYPT_CAPABILITY}) needed to read secret "${name}", and requesting it needs an interactive browser approval.`
        : `Profile "${profileName}" lacks a scoped read or decrypt grant needed to read secret "${name}", and requesting it needs an interactive browser approval.`
      : `Profile "${profileName}" holds no grant for \`${command}\`, and requesting one needs an interactive browser approval.`,
    ExitCode.PERMISSION_DENIED,
    {
      hint: scopedSecretGrantHint(profileName, {
        ...(name === undefined ? {} : { name }),
        ...(scope === undefined ? {} : { scope }),
        ...(space === undefined ? {} : { space }),
        ...(networkId === undefined ? {} : { networkId }),
        ...(profile.ownerDid === undefined ? {} : { ownerDid: profile.ownerDid }),
        action,
      }),
    },
  );
}

/** CLI recovery uses explicit KV and named-key entries, not the broad `app_id` secrets shorthand. */
export function scopedSecretGrantHint(
  profileName: string,
  options: {
    name?: string;
    scope?: string;
    action?: SecretAction;
    space?: string;
    ownerDid?: string;
    networkId?: string;
  } = {},
): string {
  const action = options.action ?? "get";
  const space = options.space ?? SECRETS_SPACE;

  if (action === "list") {
    const listPrefix = resolveSecretListPrefix(options.scope ? { scope: options.scope } : {});
    return `Request a list grant with: ${CLI_NAME} --profile ${profileName} auth request --grant --cap tinycloud.kv:${space}:${listPrefix}:list`;
  }

  const resolved = options.name
    ? resolveSecretPath(options.name, options.scope ? { scope: options.scope } : {})
    : undefined;
  const scope = resolved ? resolved.scope : options.scope ? canonicalizeSecretScope(options.scope) : undefined;
  const folder = scope === undefined ? "secrets/" : `secrets/scoped/${scope}/`;
  const vaultPath = resolved?.permissionPaths.vault ?? `vault/${folder}<NAME>`;
  const request = `${CLI_NAME} --profile ${profileName} auth request --grant --cap tinycloud.kv:${space}:${vaultPath}`;
  if (action === "del") return `Request a delete grant with: ${request}:del`;

  const ownerDid = ownerOfSpace(space) ?? options.ownerDid;
  const networkId = options.networkId ??
    (ownerDid ? canonicalNetworkUrn(`urn:tinycloud:encryption:${ownerDid.split("#")[0]}:default`) : undefined);
  const keyResource = secretGrantKeyResource(networkId, vaultPath, resolved ? undefined : `${folder}<name>`);
  const decryptCap = keyResource ? ` --cap tinycloud.encryption:encryption:${keyResource}:` : "";
  if (action === "put") {
    return `Request a write grant with: ${request}:put,get${decryptCap ? `${decryptCap}key.create,decrypt` : ""}`;
  }
  const name = resolved?.name ?? "<NAME>";
  const add = isSecretManagerSpace(space)
    ? `If the secret may be missing, ask the owner to add it using: ${secretRequestExample(name, scope, profileName, ownerDid)}`
    : otherSpaceSecretHint(name, scope, space);
  if (!decryptCap) return `Use a secret with its own key; do not request network-wide decrypt.\n${add}`;
  return `Request the named read and its own key with: ${request}:get${decryptCap}decrypt\n${add}`;
}

function secretGrantKeyResource(networkId: string | undefined, vaultPath: string, placeholder?: string): string | undefined {
  if (networkId && !networkId.endsWith(":default")) return undefined;
  if (networkId && placeholder === undefined) return secretKeyResourceForVaultPath(networkId, vaultPath);
  const keyPath = placeholder ?? secretKeyPathForVaultPath(vaultPath);
  return keyPath === undefined ? undefined : `${networkId ?? "urn:tinycloud:encryption:<OWNER_DID>:default"}/${keyPath}`;
}

/** Hint when an OpenKey profile has no valid session in headless mode (`AUTH_REQUIRED`). */
function scopedSecretSessionHint(profileName: string): string {
  return `Have the owner approve a sign-in (${CLI_NAME} --profile ${profileName} auth login --method openkey --paste --manifest <manifest.json>; pass the code on stdin, newline-terminated). For secrets, use explicit named KV reads and each secret's own decrypt key, not the manifest's secrets shorthand. ${CLI_NAME} secrets --help shows how to ask the owner to add a missing name.`;
}

/** What a network grant lets the recipient do, printed once the grant is made; `expiry` is the signed end, when the node-sdk reports one. */
function networkGrantNotice(recipientDid: string, networkName: string, expiry: Date | undefined): string {
  const until = expiry instanceof Date && Number.isFinite(expiry.getTime())
    ? `until ${expiry.toISOString().slice(0, 16).replace("T", " ")} UTC`
    : "for as long as this grant lasts";
  return `${safeInline(recipientDid)} can read every secret in the "${safeInline(networkName)}" network, including secrets added later, ${until}.`;
}


async function runSecretOperationAttempt<T>(
  label: string,
  operation: () => Promise<SecretResult<T>>,
): Promise<SecretResult<T>> {
  try {
    return await withSpinner(label, operation);
  } catch (error) {
    const permissionError = thrownPermissionError(error);
    if (permissionError) return permissionError;
    throw error;
  }
}

type CanonicalSecretGetWarning = NonNullable<CanonicalSecretGetResult["warnings"]>[number];

/**
 * Carry an operation's warnings on the CLI error that reports the failure, so
 * handleError renders them in the same envelope. Any thrown value (a browser
 * approval can throw a plain Error) is first classified as handleError would.
 */
function withOperationWarnings(error: unknown, warnings: readonly CanonicalSecretGetWarning[] | undefined): unknown {
  if (warnings === undefined || warnings.length === 0) return error;
  const cliError = wrapError(error);
  cliError.metadata = { ...cliError.metadata, warnings };
  return cliError;
}

/**
 * The canonical read, possibly after a session refresh or an approved
 * escalation. Keep the largest multiplicity of each warning across replay
 * attempts, whether the command succeeds or an approval throws.
 */
async function invokeCanonicalSecretGet(params: CanonicalSecretGetParams): Promise<CanonicalSecretGetResult> {
  let warnings: CanonicalSecretGetWarning[] = [];
  const collect = (result: CanonicalSecretGetResult): CanonicalSecretGetResult => {
    warnings = mergeWarnings(warnings, result.warnings ?? []);
    return result;
  };
  try {
    const result = await canonicalSecretGet(params, collect);
    return warnings.length === 0 ? result : { ...result, warnings };
  } catch (error) {
    throw withOperationWarnings(error, warnings);
  }
}

interface CanonicalSecretGetParams {
  ctx: CLIContext;
  node?: TinyCloudNode;
  name: string;
  scope?: string;
  space?: string;
  options: { privateKey?: string };
  label: string;
  openKeyAcquisition?: OpenKeyAcquisition;
}

async function canonicalSecretGet(
  params: CanonicalSecretGetParams,
  collect: (result: CanonicalSecretGetResult) => CanonicalSecretGetResult,
): Promise<CanonicalSecretGetResult> {
  const auth = authOptions(params.options);
  let ownerNode: TinyCloudNode | undefined;
  if (!auth?.privateKey) {
    const profile = await ProfileManager.getProfile(params.ctx.profile).catch(() => null);
    if (profile) {
      const posture = resolveProfilePosture(profile);
      const session = await ProfileManager.getSession(params.ctx.profile);
      if (posture === "delegate-session" && session && isStoredSessionExpired(session)) {
        throw sessionExpiredError(params.ctx.profile, posture);
      }
      if (profile.authMethod === "openkey" && canRequestOwnerPermissions(profile)) {
        if (!session || isStoredSessionExpired(session) || ownerSessionLacksProof(session, profile)) {
          ownerNode = await ensureSecretsNode(params.ctx, params.options, params.openKeyAcquisition, profile);
        }
      }
    }
  }
  const target = {
    profile: params.ctx.profile,
    host: params.ctx.host,
    allowOwnerProfile: true,
    ...(auth ?? {}),
  };
  const input = {
    name: params.name,
    ...(params.scope === undefined ? {} : { scope: params.scope }),
    ...(params.space === undefined ? {} : { space: params.space }),
  };

  const invoke = async () => collect(await withSpinner(
    params.label,
    () => auth?.privateKey
      ? invokeSecretsGetWithLocalAuthorityRetry(target, input)
      : invokeOperation("tinycloud.secrets.get", 1, target, input),
  ));
  let first = await invoke();
  if (first.status === "error" &&
    first.error.code === "SESSION_NOT_FOUND" &&
    auth?.privateKey === undefined) {
    const profile = await ProfileManager.getProfile(params.ctx.profile);
    if (profile.authMethod === "openkey" && canRequestOwnerPermissions(profile)) {
      ownerNode = await ensureSecretsNode(
        params.ctx,
        params.options,
        params.openKeyAcquisition,
        profile,
      );
      first = await invoke();
    }
  }
  // The operations-owned explicit-key path should never return an authority
  // request. Keep this guard for the legacy no-key path only.
  if (auth?.privateKey !== undefined) return first;

  // Only an authority_required result can ask for approval. A legacy envelope is an error, not a request
  // to broaden the read. A read that still lacks what was just approved is not asked for again.
  let result = first;
  let approved: string | undefined;
  for (let approvals = 0; approvals < 2; approvals++) {
    if (result.status !== "authority_required") return result;
    const { missing } = result;
    const asked = JSON.stringify(missing);
    if (asked === approved) return result;
    approved = asked;
    if (result.context.posture !== "owner-openkey" && result.context.posture !== "local-owner-key") {
      return result;
    }

    const profile = await ProfileManager.getProfile(params.ctx.profile);
    if (!canRequestOwnerPermissions(profile)) return result;
    assertOwnerApprovalPossible(params.ctx.profile, profile, "get", params.name, missing, params.scope, params.space);
    const node = params.node ?? ownerNode ?? await ensureSecretsNode(
      params.ctx,
      params.options,
      params.openKeyAcquisition,
    );
    ownerNode ??= node;

    if (approvals === 0 && profile.authMethod === "openkey" && !shouldOutputJson() && isSecretManagerSpace(params.space)) {
      const owner = ownerOfSpace(params.space) ?? result.context.ownerDid ?? profile.ownerDid;
      process.stderr.write(`If the secret is missing: ${secretRequestExample(params.name.trim(), canonicalizeSecretScope(params.scope), params.ctx.profile, owner)}\n`);
    }
    await withSpinner("Requesting secret permissions...", () =>
      ensureDelegationAuthority({
        ctx: params.ctx,
        profile,
        node,
        requested: missing as unknown as PermissionEntry[],
        expiryOption: undefined,
        reason: secretCommandReason("get", params.name),
        force: true,
        anchorSpace: params.space ?? SECRETS_SPACE,
        openKeyAcquisition: params.openKeyAcquisition,
      }),
    );
    result = await invoke();
  }
  return result;
}

function legacySecretReadError(name: string, scope?: string, space?: string): CLIError {
  const resolved = resolveSecretPath(name, scope ? { scope } : {});
  const scopeFlag = formatSecretScopeFlag(resolved);
  const spaceFlag = space === undefined ? "" : ` --space ${JSON.stringify(space)}`;
  const dryRun = resolved.scope === undefined ? " --dry-run" : "";
  const followup = dryRun ? " Remove `--dry-run` only if it selects the intended entry alone; otherwise stop." : "";
  return new CLIError(
    "SECRET_LEGACY_ENVELOPE",
    `Secret "${resolved.name}" uses the older format. Ask the owner to run \`${CLI_NAME} secrets migrate ${resolved.name}${scopeFlag}${spaceFlag}${dryRun}\` in their own profile on their own machine.${followup}`,
    ExitCode.PERMISSION_DENIED,
  );
}

/** Return the canonical envelope produced by the Commander projection before rendering. */
export function invokeCommanderSecretGetAdapter(params: {
  readonly profile: string;
  readonly host?: string;
  readonly input: { readonly name: string; readonly scope?: string; readonly space?: string };
}): Promise<CanonicalSecretGetResult> {
  return invokeCanonicalSecretGet({
    ctx: {
      profile: params.profile,
      host: params.host ?? "https://node.example",
      verbose: false,
      noCache: false,
      quiet: true,
      replication: false,
      replicationDebug: false,
    },
    name: params.input.name,
    ...(params.input.scope === undefined ? {} : { scope: params.input.scope }),
    ...(params.input.space === undefined ? {} : { space: params.input.space }),
    options: {},
    label: "",
  });
}

function throwCanonicalSecretGetError(
  result: CanonicalSecretGetResult,
  name: string,
  scope?: string,
  space?: string,
): never {
  switch (result.status) {
    case "authority_required":
      throw new CLIError(
        "PERMISSION_DENIED",
        "Permission denied while reading secret",
        ExitCode.PERMISSION_DENIED,
        {
          hint: scopedSecretGrantHint(result.context.profile, {
            name,
            ...(scope === undefined ? {} : { scope }),
            ...(space === undefined ? {} : { space }),
            ...(result.context.ownerDid === undefined ? {} : { ownerDid: result.context.ownerDid }),
            action: "get",
          }),
        },
      );
    case "setup_required": {
      // handleError re-validates the projected setup against the builder.
      if (space !== undefined && !isSecretManagerSpace(space)) {
        throw new CLIError("NOT_FOUND", `Secret "${name}" not found.`, ExitCode.NOT_FOUND, {
          hint: otherSpaceSecretHint(name, scope, space),
        });
      }
      const { url, names, scope: setupScope, owner, action } = result.setup;
      const message = typeof result.setup.message === "string" ? result.setup.message : `Secret "${name}" is not set.`;
      throw new CLIError(
        "NOT_FOUND",
        message,
        ExitCode.NOT_FOUND,
        {
          hint: `Send the owner this add link: ${url}\nTo make the link: ${secretRequestExample(name, typeof setupScope === "string" ? setupScope : undefined, result.context.profile, owner)}`,
          setup: { url, names, ...(setupScope === undefined ? {} : { scope: setupScope }), owner, action },
        },
      );
    }
    case "error":
      if (result.error.code === "SECRET_LEGACY_ENVELOPE") throw legacySecretReadError(name, scope, space);
      if (result.error.code === "SESSION_NOT_FOUND" ||
        (result.error.code === "PROFILE_POSTURE_NOT_ALLOWED" && result.context.posture === "unauthenticated")) {
        throw new CLIError(
          "AUTH_REQUIRED",
          "Not signed in to TinyCloud.",
          ExitCode.AUTH_REQUIRED,
          { hint: scopedSecretSessionHint(result.context.profile) },
        );
      }
      if (result.error.code === "NODE_NOT_RESPONDING" || result.error.code === "DECRYPTION_DEPENDENCY_UNAVAILABLE") {
        throw new CLIError(result.error.code, result.error.message, ExitCode.NETWORK_ERROR);
      }
      if (result.error.code === "NODE_UNREACHABLE") {
        throw new CLIError("NETWORK_ERROR", result.error.message, ExitCode.NETWORK_ERROR);
      }
      if (result.error.code === "KV_NOT_FOUND") {
        // A local identity, or a secret no link can express: the operation's
        // message is the value-free put/not-requestable hint.
        throw new CLIError("NOT_FOUND", `Secret "${name}" not found.`, ExitCode.NOT_FOUND, {
          hint: space !== undefined && !isSecretManagerSpace(space) ? otherSpaceSecretHint(name, scope, space) : result.error.message,
        });
      }
      if (result.error.code === "PERMISSION_HINT_INVALID") {
        throw new CLIError(result.error.code, result.error.message, ExitCode.PERMISSION_DENIED);
      }
      throw withSignInHint(cliErrorFromService(result.error), result.context.profile, result.context.posture);
    case "ok":
      throw new Error("Expected a failed canonical secret result.");
  }
}

function canRequestOwnerPermissions(profile: ProfileConfig): boolean {
  const posture = resolveProfilePosture(profile);
  return posture === "owner-openkey" || posture === "local-owner-key";
}

function shouldRequestSecretPermissions(error: { code: string; message: string }): boolean {
  if (error.code !== "PERMISSION_DENIED") return false;
  return /permission|session expired|autosign|capabilit/i.test(error.message);
}

function thrownPermissionError<T>(error: unknown): SecretResult<T> | null {
  const record = error as { code?: unknown; message?: unknown };
  const message = typeof record?.message === "string" ? record.message : String(error);
  const code = typeof record?.code === "string" ? record.code : "PERMISSION_DENIED";
  if (code !== "PERMISSION_DENIED" && !/permission|session expired|autosign|capabilit/i.test(message)) {
    return null;
  }

  return {
    ok: false,
    error: {
      code: "PERMISSION_DENIED",
      message,
    },
  };
}


function hasPermissionAction(actions: string[], action: string): boolean {
  return actions.some(
    (entry) =>
      entry === action ||
      entry.endsWith(`/${action.split("/").at(-1)}`) ||
      entry === action.split("/").at(-1),
  );
}

function delegationCoversPath(
  permissions: PermissionEntry[],
  path: string,
  space: string = SECRETS_SPACE,
): boolean {
  return permissions.some((permission) => {
    if (permission.service !== "tinycloud.kv") return false;
    if (!permissionTargetsSpace(permission, space)) return false;
    if (!hasPermissionAction(permission.actions, secretCapabilityAction("get"))) return false;
    return permission.path === path || (permission.path.endsWith("/") && path.startsWith(permission.path));
  });
}

function spaceMatches(granted: string, requested: string): boolean {
  return granted === requested;
}

function permissionTargetsSpace(permission: PermissionEntry, expectedSpace: string): boolean {
  if (permission.service !== "tinycloud.kv") return false;
  if (typeof permission.space !== "string") return false;
  const space = permission.space.trim();
  if (space === "") return false;
  return spaceMatches(space, expectedSpace);
}

function delegationCoversDecrypt(
  permissions: PermissionEntry[],
  networkId: string,
): boolean {
  return permissions.some((permission) => {
    if (permission.service !== "tinycloud.encryption") return false;
    if (!hasPermissionAction(permission.actions, SECRET_DECRYPT_CAPABILITY)) return false;
    return permission.path === networkId;
  });
}

function parseDelegationExpiry(expiry: unknown): Date {
  const parsed =
    expiry instanceof Date
      ? expiry
      : typeof expiry === "number"
        ? new Date(expiry)
        : new Date(String(expiry));
  if (Number.isNaN(parsed.getTime())) {
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      "Delegation must include a valid expiry.",
      ExitCode.USAGE_ERROR,
    );
  }
  return parsed;
}

function normalizePortableDelegation(value: unknown): PortableDelegation {
  if (value === null || typeof value !== "object") {
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      "Delegation source must contain a PortableDelegation object.",
      ExitCode.USAGE_ERROR,
    );
  }

  const candidate = value as Partial<PortableDelegation> & {
    expiry?: unknown;
    delegationHeader?: unknown;
  };
  const authorization = candidate.delegationHeader as { Authorization?: unknown } | undefined;
  if (
    typeof candidate.cid !== "string" ||
    typeof candidate.spaceId !== "string" ||
    typeof candidate.path !== "string" ||
    !Array.isArray(candidate.actions) ||
    typeof candidate.delegateDID !== "string" ||
    typeof candidate.ownerAddress !== "string" ||
    typeof candidate.chainId !== "number" ||
    typeof authorization !== "object" ||
    authorization === null ||
    typeof authorization.Authorization !== "string"
  ) {
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      "Delegation source must contain a PortableDelegation object.",
      ExitCode.USAGE_ERROR,
    );
  }

  return {
    ...candidate,
    actions: [...candidate.actions],
    expiry: parseDelegationExpiry(candidate.expiry),
    delegationHeader: { Authorization: authorization.Authorization },
  } as PortableDelegation;
}

function normalizeDelegationCandidates(
  value: unknown,
  source: string,
): DelegationCandidate[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => normalizeDelegationCandidates(entry, source));
  }

  if (value === null || typeof value !== "object") {
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      `Delegation source "${source}" must be a delegation file or imported profile reference.`,
      ExitCode.USAGE_ERROR,
    );
  }

  const candidate = value as Record<string, unknown> & {
    delegation?: unknown;
    permissions?: PermissionEntry[];
  };

  if (candidate.delegation !== undefined) {
    const delegation = normalizePortableDelegation(candidate.delegation);
    return [{
      delegation,
      permissions: Array.isArray(candidate.permissions) && candidate.permissions.length > 0
        ? candidate.permissions
        : permissionsFromDelegation(delegation),
    }];
  }

  const delegation = normalizePortableDelegation(candidate);
  return [{
    delegation,
    permissions: permissionsFromDelegation(delegation),
  }];
}

function permissionsFromDelegation(delegation: PortableDelegation): PermissionEntry[] {
  if (delegation.resources?.length) {
    return delegation.resources.map((resource) => ({
      service: resource.service.startsWith("tinycloud.")
        ? resource.service
        : `tinycloud.${resource.service}`,
      space: resource.space,
      path: resource.path,
      actions: [...resource.actions],
    }));
  }

  const service = delegation.actions[0]?.includes("/")
    ? delegation.actions[0].slice(0, delegation.actions[0].indexOf("/"))
    : "tinycloud.unknown";

  return [{
    service,
    space: delegation.spaceId,
    path: delegation.path,
    actions: [...delegation.actions],
  }];
}

async function loadDelegationCandidates(source: string): Promise<DelegationCandidate[]> {
  try {
    const raw = JSON.parse(await readFile(source, "utf8")) as unknown;
    return normalizeDelegationCandidates(raw, source);
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") {
      if (error instanceof SyntaxError) {
        throw new CLIError(
          "INVALID_DELEGATION_SOURCE",
          `Delegation source "${source}" must be valid JSON.`,
          ExitCode.USAGE_ERROR,
        );
      }
      throw new CLIError(
        "INVALID_DELEGATION_SOURCE",
        `Delegation source "${source}" could not be read.`,
        ExitCode.USAGE_ERROR,
      );
    }
  }

  try {
    const importedPath = join(resolveProfilesDir(), source, "additional-delegations.json");
    const raw = JSON.parse(await readFile(importedPath, "utf8")) as unknown;
    return normalizeDelegationCandidates(raw, source);
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
      return [];
    }
    if (error instanceof SyntaxError) {
      throw new CLIError(
        "INVALID_DELEGATION_SOURCE",
        `Delegation source "${source}" must be valid JSON.`,
        ExitCode.USAGE_ERROR,
      );
    }
    throw new CLIError(
      "INVALID_DELEGATION_SOURCE",
      `Delegation source "${source}" could not be read.`,
      ExitCode.USAGE_ERROR,
    );
  }
}

function selectDelegationCandidate(
  candidates: DelegationCandidate[],
  source: string,
  secretPath: string,
  space: string = SECRETS_SPACE,
): DelegationCandidate {
  const liveCandidates = candidates.filter((candidate) => candidate.delegation.expiry.getTime() > Date.now());
  if (liveCandidates.length === 0) {
    throw new CLIError(
      "DELEGATION_EXPIRED",
      `Delegation source "${source}" has no live delegations.`,
      ExitCode.PERMISSION_DENIED,
    );
  }

  const secretsSpaceCandidates = liveCandidates.filter((candidate) =>
    candidate.permissions.some((permission) => permissionTargetsSpace(permission, space))
  );
  if (secretsSpaceCandidates.length === 0) {
    throw new CLIError(
      "PERMISSION_DENIED",
      `Delegation source "${source}" does not target secrets space "${space}".`,
      ExitCode.PERMISSION_DENIED,
    );
  }

  const exact = secretsSpaceCandidates.find((candidate) =>
    delegationCoversPath(candidate.permissions, secretPath, space)
  );
  if (exact) {
    return exact;
  }

  throw new CLIError(
    "PERMISSION_DENIED",
    `Delegation source "${source}" does not cover secret "${secretPath}".`,
    ExitCode.PERMISSION_DENIED,
  );
}

async function resolveDelegatedSecretSource(
  source: string,
  secretPath: string,
  space: string = SECRETS_SPACE,
): Promise<ResolvedDelegatedSecretSource> {
  const candidates = await loadDelegationCandidates(source);
  if (candidates.length === 0) {
    throw new CLIError(
      "DELEGATION_NOT_FOUND",
      `Delegation source "${source}" did not resolve to any imported delegations.`,
      ExitCode.PERMISSION_DENIED,
    );
  }

  const selected = selectDelegationCandidate(candidates, source, secretPath, space);
  return { ...selected, source };
}

function mapEncryptionResultError(error: { code: string; message: string }): CLIError {
  const code = error.code || "DECRYPTION_FAILED";
  const exitCode =
    code === "PERMISSION_DENIED" ? ExitCode.PERMISSION_DENIED :
    code === "NOT_FOUND" ? ExitCode.NOT_FOUND :
    code === "NETWORK_ERROR" || code === "TRANSPORT_ERROR" ? ExitCode.NETWORK_ERROR :
    ExitCode.ERROR;

  return new CLIError(code, error.message, exitCode);
}

function parseDecryptedSecretPayload(
  data: Uint8Array,
  secretPath: string,
): string {
  const text = new TextDecoder().decode(data);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CLIError(
      "INVALID_SECRET_PAYLOAD",
      `Delegated secret "${secretPath}" did not decrypt to valid JSON.`,
      ExitCode.ERROR,
    );
  }

  if (parsed === null || typeof parsed !== "object" || typeof (parsed as { value?: unknown }).value !== "string") {
    throw new CLIError(
      "INVALID_SECRET_PAYLOAD",
      `Delegated secret "${secretPath}" did not decrypt to { value: string }.`,
      ExitCode.ERROR,
    );
  }

  return (parsed as { value: string }).value;
}

async function readDelegatedSecretValue(params: {
  node: TinyCloudNode;
  delegation: PortableDelegation;
  delegationCid: string;
  permissions: PermissionEntry[];
  secretPath: string;
  space?: string;
  name: string;
  scope?: string;
  /** D4: computed before the node exists, from the profile and the explicit key. */
  local: boolean;
  profile: string;
}): Promise<string> {
  if (!delegationCoversPath(params.permissions, params.secretPath, params.space ?? SECRETS_SPACE)) {
    throw new CLIError(
      "PERMISSION_DENIED",
      `Delegation "${params.delegationCid}" does not cover secret "${params.secretPath}".`,
      ExitCode.PERMISSION_DENIED,
    );
  }

  const access = await params.node.useDelegation(params.delegation);
  if (typeof access?.kv?.get !== "function") {
    throw new CLIError(
      "DELEGATION_INVALID",
      `Delegation "${params.delegationCid}" did not resolve delegated KV access.`,
      ExitCode.ERROR,
    );
  }

  const envelopeResult = await access.kv.get<unknown>(params.secretPath, {
    raw: true,
    prefix: "",
  });

  if (!envelopeResult.ok) {
    if (
      envelopeResult.error.code === "KV_NOT_FOUND" &&
      envelopeResult.error.meta?.status === undefined
    ) {
      if (params.space !== undefined && !isSecretManagerSpace(params.space)) {
        throw new CLIError("NOT_FOUND", `Secret "${params.name}" not found`, ExitCode.NOT_FOUND, {
          hint: otherSpaceSecretHint(params.name, params.scope, params.space),
        });
      }
      const recovery = missingSecretRecovery({
        owner: ownerOfSpace(params.space?.startsWith("tinycloud:") ? params.space : params.delegation.spaceId),
        local: params.local,
        names: [params.name],
        ...(params.scope === undefined ? {} : { scope: params.scope }),
      });
      throw new CLIError(
        "NOT_FOUND",
        `Secret "${params.name}" not found`,
        ExitCode.NOT_FOUND,
        recovery.kind === "add_secret"
          ? { hint: `Send the owner this add link: ${recovery.setup.url}\nTo make the link: ${secretRequestExample(params.name, params.scope, params.profile, recovery.setup.owner)}`, setup: recovery.setup }
          : { hint: recovery.hint },
      );
    }
    // A delegation the node refuses (403, or a 401 for a capability or an
    // unauthorized vault read) does not cover the secret: exit 5 with the
    // validated capability meta.
    const classified = cliErrorFromService(envelopeResult.error);
    if (
      envelopeResult.error.code === "AUTH_UNAUTHORIZED" ||
      classified.code === "PERMISSION_DENIED" ||
      classified.code === "AUTH_REQUIRED"
    ) {
      throw new CLIError(
        "PERMISSION_DENIED",
        `Delegation "${params.delegationCid}" does not cover secret "${params.secretPath}".`,
        ExitCode.PERMISSION_DENIED,
        classified.metadata,
      );
    }
    throw new CLIError(
      envelopeResult.error.code,
      envelopeResult.error.message,
      ExitCode.ERROR,
    );
  }

  const rawEnvelope = envelopeResult.data.data;
  if (typeof rawEnvelope !== "string") {
    throw new CLIError(
      "INVALID_ENVELOPE",
      `Secret "${params.secretPath}" did not contain an encrypted envelope.`,
      ExitCode.ERROR,
    );
  }

  let envelope: Record<string, unknown>;
  try {
    envelope = JSON.parse(rawEnvelope) as Record<string, unknown>;
  } catch {
    throw new CLIError(
      "INVALID_ENVELOPE",
      `Secret "${params.secretPath}" did not contain an encrypted envelope.`,
      ExitCode.ERROR,
    );
  }

  const networkId = envelope.networkId;
  if (typeof networkId !== "string") {
    throw new CLIError(
      "INVALID_ENVELOPE",
      `Secret "${params.secretPath}" did not contain an encrypted envelope.`,
      ExitCode.ERROR,
    );
  }

  if (!delegationCoversDecrypt(params.permissions, networkId)) {
    throw new CLIError(
      "PERMISSION_DENIED",
      `Delegation "${params.delegationCid}" does not include ${SECRET_DECRYPT_CAPABILITY} for ${networkId}.`,
      ExitCode.PERMISSION_DENIED,
    );
  }

  const decrypted = await params.node.encryption.decryptEnvelope(
    envelope as never,
    { proofs: [params.delegationCid] },
  );
  if (!decrypted.ok) {
    throw mapEncryptionResultError(decrypted.error);
  }

  return parseDecryptedSecretPayload(decrypted.data, params.secretPath);
}

/** Past its original grant; a session saved with an owner renewal lease counts as live until the lease's signed end. */
function isStoredSessionExpired(session: object): boolean {
  const record = session as Record<string, unknown>;
  const direct = parseDate(record.expiresAt ?? record.expiry ?? record.expirationTime);
  const signedOrSiweExpiry = direct ? direct.toISOString() : sessionExpiresAt(record);
  if (signedOrSiweExpiry === null || Date.parse(signedOrSiweExpiry) > Date.now()) return false;
  return liveStoredLease(record) === undefined;
}

function parseDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    const date = new Date(value < 10_000_000_000 ? value * 1000 : value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function secretKvAbility(action: SecretAction): SecretKvAbility {
  return SECRET_KV_ABILITIES[action];
}

function secretEncryptionNetworkId(node: TinyCloudNode | undefined, space: string | undefined): string | undefined {
  if (!node) return undefined;
  if ("getEncryptionNetworkIdForSpace" in node && typeof node.getEncryptionNetworkIdForSpace === "function") {
    return node.getEncryptionNetworkIdForSpace(space ?? SECRETS_SPACE);
  }
  if ("getDefaultEncryptionNetworkId" in node && typeof node.getDefaultEncryptionNetworkId === "function") {
    return node.getDefaultEncryptionNetworkId();
  }
  return undefined;
}

/**
 * What an owner approves for one secret command. A read decrypts with the secret's own key on the default network, and
 * with the network root on any other network. A write seals the value to the secret's own key: it asks to create that
 * key (the key's descriptor carries the public key the value is sealed to) and, so the owner's put→get round trip needs
 * one approval, to read that same secret and decrypt that same key.
 * `resolveSecretPath` refuses a name or scope over 64 characters, so no key is built for one. Never a `secrets/` prefix.
 */
export function secretPermissionEntries(params: {
  action: SecretAction;
  name?: string;
  options?: SecretScopeOptions;
  space?: string;
  node: TinyCloudNode;
}): PermissionEntry[] {
  const path = params.action === "list"
    ? resolveSecretListPrefix(params.options)
    : resolveSecretPath(params.name ?? "", params.options).permissionPaths.vault;
  const put = params.action === "put";
  const permissions: PermissionEntry[] = [{
    service: "tinycloud.kv",
    space: params.space ?? SECRETS_SPACE,
    path,
    actions: put ? [secretKvAbility("put"), secretKvAbility("get")] : [secretKvAbility(params.action)],
    skipPrefix: true,
  }];
  if (params.action !== "get" && !put) return permissions;

  const networkId = secretEncryptionNetworkId(params.node, params.space) ?? params.node.getDefaultEncryptionNetworkId();
  const key = networkId.endsWith(":default") ? secretKeyResourceForVaultPath(networkId, path) : undefined;
  if (params.action === "get") {
    permissions.push({
      service: "tinycloud.encryption",
      path: key ?? networkId,
      actions: [SECRET_DECRYPT_CAPABILITY],
      skipPrefix: true,
    });
    return permissions;
  }
  if (key !== undefined) {
    permissions.push({
      service: "tinycloud.encryption",
      path: key,
      actions: [SECRET_KEY_CREATE_CAPABILITY, SECRET_DECRYPT_CAPABILITY],
      skipPrefix: true,
    });
  }
  return permissions;
}

const SECRET_KEY_CREATE_CAPABILITY = "tinycloud.encryption/key.create";

/** The default encryption network of `space`: the only one whose secrets have keys of their own. */
function secretMigrateNetworkId(node: TinyCloudNode, space: string | undefined): string {
  const networkId = node.getEncryptionNetworkIdForSpace(space ?? SECRETS_SPACE);
  if (!networkId.endsWith(":default")) {
    throw new CLIError(
      "USAGE_ERROR",
      "Only secrets on the default encryption network can have their own key, so there's nothing to migrate here.",
      ExitCode.USAGE_ERROR,
    );
  }
  return networkId;
}

/**
 * An owner `secrets migrate` reads with list and read on every secret in the space; its one approval to move adds
 * write there and decrypt with the network (secrets in the older format). A dry run asks only to list and read.
 * Never a `secrets/` key prefix.
 */
export function secretMigratePermissions(space: string | undefined, networkId: string, dryRun: boolean): PermissionEntry[] {
  const kv: PermissionEntry = {
    service: "tinycloud.kv",
    space: space ?? SECRETS_SPACE,
    path: resolveSecretListPrefix(),
    actions: [secretKvAbility("list"), secretKvAbility("get"), ...(dryRun ? [] : [secretKvAbility("put")])],
    skipPrefix: true,
  };
  return dryRun
    ? [kv]
    : [kv, { service: "tinycloud.encryption", path: networkId, actions: [SECRET_DECRYPT_CAPABILITY], skipPrefix: true }];
}

/** Decrypt and key creation on exactly the own key of each secret it moves (TC-3284). */
export function secretMigrateKeyPermissions(networkId: string, keyPaths: readonly string[]): PermissionEntry[] {
  return keyPaths.map((keyPath) => ({
    service: "tinycloud.encryption",
    path: secretKeyResource(networkId, keyPath),
    actions: [SECRET_DECRYPT_CAPABILITY, SECRET_KEY_CREATE_CAPABILITY],
    skipPrefix: true,
  }));
}

/** How long each approval of a move lasts: one hour, asked once, never renewed (TC-4246). */
export const SECRET_MIGRATE_APPROVAL_EXPIRY_MS = 60 * 60 * 1000;

/**
 * The approvals of a move (TC-4246): the first asks for write on every secret, decrypt with the network and the
 * first batch of keys in one request; the rest, only when the keys don't fit one request, ask for keys alone.
 */
export function secretMigrateApprovalPermissions(
  space: string | undefined,
  networkId: string,
  batches: readonly string[][],
): PermissionEntry[][] {
  return batches.map((batch, index) => [
    ...(index === 0 ? secretMigratePermissions(space, networkId, false) : []),
    ...secretMigrateKeyPermissions(networkId, batch),
  ]);
}

/** The reason on each approval of a move; numbered only when the keys need more than one. */
export function secretMigrateApprovalReason(index: number, count: number): string {
  const numbered = count === 1 ? "" : ` (approval ${index} of ${count})`;
  return index === 1
    ? `Create a key for each of your older-format secrets and encrypt the secret with it${numbered}. This needs access to all your encrypted data, because only that access can read the older format.`
    : `Create a key for each secret being moved and encrypt the secret with it${numbered}. This reaches only those secrets, not the rest of your encrypted data.`;
}

/** The earliest expiry among the approvals already granted for these requests; undefined if any is not held. */
function heldApprovalExpiry(node: TinyCloudNode, requests: readonly PermissionEntry[][]): Date | undefined {
  let earliest: Date | undefined;
  for (const permissions of requests) {
    const expiries = node.getRuntimePermissionDelegations(permissions).map((delegation) => delegation.expiry.getTime());
    if (expiries.length === 0) return undefined;
    const expiry = new Date(Math.min(...expiries));
    if (earliest === undefined || expiry < earliest) earliest = expiry;
  }
  return earliest;
}

/**
 * Approval `index` of a split move failed, so nothing moved: say so, and until when the earlier approvals stay held.
 * Code and exit status stay the failure's own; a network failure keeps its own message, as does a failure whose held
 * approvals can't be dated.
 */
export function secretMigrateApprovalDeclined(error: unknown, index: number, count: number, heldUntil: Date | undefined): unknown {
  if (!(error instanceof CLIError) || error.exitCode === ExitCode.NETWORK_ERROR) return error;
  if (index > 1 && heldUntil === undefined) return error;
  const until = heldUntil?.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const held = index === 1 ? ""
    : index === 2 ? ` Approval 1 stays valid until ${until}.`
    : ` Approvals 1 to ${index - 1} stay valid until ${until}.`;
  return Object.assign(
    new CLIError(error.code, `Approval ${index} of ${count} was declined, so no secret was moved.${held} To move the secrets, run \`${CLI_NAME} secrets migrate\`.`, error.exitCode, error.metadata),
    { cause: error },
  );
}

/**
 * The origin the key approvals are activated on: the registry's route for the network when it has one, else the
 * profile's host. Undefined when routing fails, so the plan falls back to the 32k budget.
 */
async function secretMigrateActivationOrigin(
  node: TinyCloudNode,
  networkId: string,
  keyPaths: readonly string[],
  host: string,
): Promise<string | undefined> {
  if (keyPaths.length === 0) return undefined;
  try {
    return (await node.resolveRegisteredDelegationHost(secretMigrateKeyPermissions(networkId, keyPaths.slice(0, 1)), host)) ?? host;
  } catch {
    return undefined;
  }
}

function formatSecretScopeFlag(options: SecretScopeOptions | undefined): string {
  return options?.scope ? ` --scope ${JSON.stringify(options.scope)}` : "";
}

function isSecretManagerSpace(space?: string): boolean {
  return space === undefined || space === SECRETS_SPACE || nodeSdk.parseSpaceUri(space)?.name === SECRETS_SPACE;
}

function otherSpaceSecretHint(name: string, scope: string | undefined, space: string): string {
  const scopeHint = scope === undefined ? "" : ` with scope ${JSON.stringify(scope)}`;
  return `Secret Manager's add link only targets the owner's default secrets space. Ask the owner to store ${name} in ${space}${scopeHint}.`;
}

function secretRequestExample(name: string, scope?: string, profile?: string, ownerDid?: string): string {
  const profileFlag = profile && profile !== "default" ? ` --profile '${profile.replaceAll("'", "'\\''")}'` : "";
  const owner = ownerDid?.split("#")[0];
  const ownerFlag = owner && /^did:pkh:eip155:[1-9]\d*:0x[0-9a-fA-F]{40}$/.test(owner)
    ? ` --owner '${owner}'`
    : ` --owner "$OWNER"\nSet OWNER to the owner's did:pkh:…`;
  return `${CLI_NAME}${profileFlag} secrets request ${name}${formatSecretScopeFlag({ scope })}${ownerFlag}`;
}

function outputSecretDoctor(result: SecretDoctorResult): void {
  if (shouldOutputJson()) {
    outputJson(result);
    return;
  }

  process.stderr.write(formatSection("Secrets") + "\n");
  for (const check of result.checks) {
    process.stdout.write(formatCheck(check.ok, check.name, check.detail) + "\n");
    if (check.hint) {
      process.stdout.write(`  ${theme.hint(check.hint)}\n`);
    }
  }
  process.stdout.write("\n");
  if (result.healthy) {
    process.stdout.write(theme.success("Secrets checks passed.") + "\n");
  } else {
    const failed = result.checks.filter((check) => check.ok === false).length;
    process.stdout.write(theme.warn(`${failed} secrets check${failed > 1 ? "s" : ""} need attention.`) + "\n");
  }
}

/** What `secrets get` and `secrets run` take to select and read a secret. */
interface SecretReadOptions {
  scope?: string;
  space?: string;
  delegation?: string;
  privateKey?: string;
}

/** One secret to read, checked before anything is read. */
interface SecretReadTarget {
  name: string;
  scopeOptions?: { scope?: string };
  scope?: string;
  legacySpaceUri?: string;
  secretPath: string;
}

async function resolveSecretReadTarget(
  ctx: CLIContext,
  name: string,
  options: SecretReadOptions,
): Promise<SecretReadTarget> {
  const scopeOptions = resolveSecretScope(options);
  const legacySpaceUri = await resolveSecretSpace(options.space, ctx.profile);
  const resolved = resolveSecretPath(name, scopeOptions);
  return { name, scopeOptions, scope: resolved.scope, legacySpaceUri, secretPath: resolved.permissionPaths.vault };
}

/**
 * Read one secret as `tc secrets get` does. A failure throws the CLI error
 * `get` reports for it; a canonical read returns its warnings with the value.
 */
async function readSecret(params: {
  ctx: CLIContext;
  /** `--host` from the command line; it wins over a delegation's host. */
  host?: string;
  target: SecretReadTarget;
  options: SecretReadOptions;
  openKeyAcquisition?: OpenKeyAcquisition;
}): Promise<{ value: string; warnings?: CanonicalSecretGetResult["warnings"] }> {
  const { ctx, target, options } = params;
  const { name } = target;
  if (options.delegation) {
    const delegated = await resolveDelegatedSecretSource(
      options.delegation,
      target.secretPath,
      target.legacySpaceUri ?? SECRETS_SPACE,
    );
    const effectiveHost = params.host ?? delegated.delegation.host ?? ctx.host;
    const delegatedCtx = { ...ctx, host: effectiveHost };
    // Decide D4 before the node exists: the profile or an explicit key.
    const local = effectiveLocal(await ProfileManager.getProfile(ctx.profile).catch(() => null), options);
    const node = await ensureSecretsNode(delegatedCtx, options);
    const value = await withSpinner(
      `Getting secret ${name}...`,
      () => readDelegatedSecretValue({
        node,
        delegation: delegated.delegation,
        delegationCid: delegated.delegation.cid,
        permissions: delegated.permissions,
        secretPath: target.secretPath,
        space: target.legacySpaceUri ?? SECRETS_SPACE,
        name,
        ...(target.scope === undefined ? {} : { scope: target.scope }),
        local,
        profile: ctx.profile,
      }),
    );
    return { value };
  }

  // An explicit local key changes the authenticated owner. Keep a short
  // CLI space unresolved so the registered operation resolves it against
  // that live owner; full URIs remain explicit cross-owner inputs.
  const privateKey = authOptions(options)?.privateKey;
  const spaceUri = privateKey !== undefined &&
      options.space !== undefined &&
      !options.space.startsWith("tinycloud:")
    ? options.space
    : target.legacySpaceUri;

  const result = await invokeCanonicalSecretGet({
    ctx,
    name,
    ...(target.scopeOptions?.scope === undefined ? {} : { scope: target.scopeOptions.scope }),
    ...(spaceUri === undefined ? {} : { space: spaceUri }),
    options,
    label: `Getting secret ${name}...`,
    openKeyAcquisition: params.openKeyAcquisition,
  });

  if (result.status !== "ok") {
    try {
      throwCanonicalSecretGetError(result, name, target.scope, spaceUri);
    } catch (error) {
      throw withOperationWarnings(error, result.warnings);
    }
  }
  return { value: result.output.value, warnings: result.warnings };
}

/** Environment variable names `secrets run` sets: the portable POSIX form. */
const ENV_VAR_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The arguments after the first `--` tc's root command left literal, or none
 * without one. Commander keeps that `--` out of the operands when no unknown
 * option precedes it, so it is found in the argv the root command parsed
 * (Commander keeps it, untyped, as `rawArgs`), skipping the values of tc's
 * global options as Commander does.
 */
function argvAfterSeparator(cmd: Command): string[] | undefined {
  let root = cmd;
  while (root.parent) root = root.parent;
  const raw: unknown = "rawArgs" in root ? root.rawArgs : undefined;
  if (!Array.isArray(raw)) return undefined;
  const args = raw.map(String);
  const withValue = (flag: string): boolean =>
    root.options.some((option) => option.required && (option.long === flag || option.short === flag));
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--") return args.slice(index + 1);
    if (arg.startsWith("--")) {
      if (withValue(arg)) index += 1;
      continue;
    }
    if (arg.length < 2 || !arg.startsWith("-")) continue;
    // A short cluster (-vp NAME): the first flag that takes a value ends it.
    for (let char = 1; char < arg.length; char += 1) {
      const option = root.options.find((candidate) => candidate.short === `-${arg[char]}`);
      if (option === undefined) break;
      if (option.required) {
        if (char === arg.length - 1) index += 1;
        break;
      }
    }
  }
  return undefined;
}

interface SecretRunPlan {
  command: [string, ...string[]];
  /** Secret `name` is exported as `variable`. */
  exports: { name: string; variable: string }[];
}

/** `secrets run`'s command and exports, or a usage error; nothing is read here. */
function secretRunPlan(cmd: Command, operands: readonly string[], maps: readonly string[]): SecretRunPlan {
  const usage = `${CLI_NAME} secrets run NAME... [--map NAME=ENV_VAR] -- <command> [args...]`;
  const after = argvAfterSeparator(cmd);
  if (after === undefined || after.length > operands.length) {
    throw new CLIError("USAGE_ERROR", `Put the command after \`--\`: ${usage}`, ExitCode.USAGE_ERROR);
  }
  const [program, ...args] = after;
  if (program === undefined) {
    throw new CLIError("USAGE_ERROR", `Add the command to run after \`--\`: ${usage}`, ExitCode.USAGE_ERROR);
  }
  const exports: SecretRunPlan["exports"] = [];
  for (const name of operands.slice(0, operands.length - after.length)) {
    if (!ENV_VAR_RE.test(name)) {
      throw new CLIError(
        "USAGE_ERROR",
        `${JSON.stringify(name)} can't be used as an environment variable name. Use \`--map ${name}=ENV_VAR\` to choose one.`,
        ExitCode.USAGE_ERROR,
      );
    }
    exports.push({ name, variable: name });
  }
  for (const map of maps) {
    const equals = map.indexOf("=");
    const variable = map.slice(equals + 1);
    if (equals <= 0 || !ENV_VAR_RE.test(variable)) {
      throw new CLIError(
        "USAGE_ERROR",
        `Invalid \`--map ${JSON.stringify(map)}\`: use NAME=ENV_VAR, where ENV_VAR starts with a letter or _ and uses only letters, digits and _.`,
        ExitCode.USAGE_ERROR,
      );
    }
    exports.push({ name: map.slice(0, equals), variable });
  }
  if (exports.length === 0) {
    throw new CLIError("USAGE_ERROR", `Name at least one secret: ${usage}`, ExitCode.USAGE_ERROR);
  }
  const variables = new Set<string>();
  for (const { variable } of exports) {
    if (variables.has(variable)) {
      throw new CLIError("USAGE_ERROR", `Two secrets are mapped to ${variable}. Give each its own variable.`, ExitCode.USAGE_ERROR);
    }
    variables.add(variable);
  }
  return { command: [program, ...args], exports };
}

/**
 * Signals tc raises on itself to end as the command ended; their default
 * action ends a process without a core dump. Any other signal exits 128 + its
 * number: SIGQUIT, SIGABRT, SIGSEGV and others dump core by default and would
 * write tc's memory, which holds the values, to disk, and Node itself handles
 * SIGUSR1 (inspector) and ignores SIGPIPE.
 */
const RERAISED_SIGNALS: Partial<Record<NodeJS.Signals, true>> = {
  SIGINT: true,
  SIGTERM: true,
  SIGHUP: true,
  SIGKILL: true,
  SIGALRM: true,
  SIGUSR2: true,
};

/** Environment variables tc reads as its own credentials; the command never inherits them. */
const TC_CREDENTIAL_VARIABLES = ["TC_PRIVATE_KEY"] as const;

/**
 * End tc as the command ended: with its exit code, by its signal for the
 * signals in {@link RERAISED_SIGNALS} (else, or if that signal does not end
 * tc, 128 + the signal number), or 127 / 126 when it could not start. Only
 * the program name is printed, never its arguments.
 */
function exitAsCommand(outcome: CommandOutcome, program: string): never {
  if (outcome.kind === "exited") return process.exit(outcome.code);
  if (outcome.kind === "signaled") {
    if (RERAISED_SIGNALS[outcome.signal]) process.kill(process.pid, outcome.signal);
    return process.exit(128 + (osConstants.signals[outcome.signal] ?? 0));
  }
  const reason = outcome.errno === "ENOENT"
    ? "command not found"
    : outcome.errno === "EACCES" ? "permission denied" : `cannot run (${outcome.errno ?? "unknown error"})`;
  process.stderr.write(`${CLI_NAME} secrets run: ${safeInline(program)}: ${reason}\n`);
  return process.exit(outcome.errno === "ENOENT" ? 127 : 126);
}

export async function runSecretsNetworkShow(
  nameOrNetworkId: string | undefined,
  options: Record<string, any>,
  cmd: Command,
): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx, authOptions(options));
        const requested = nameOrNetworkId ?? "default";
        const networkId = requested.startsWith("urn:tinycloud:encryption:")
          ? requested
          : node.getDefaultEncryptionNetworkId(requested);
        const descriptor = await withSpinner(
          "Fetching encryption network...",
          () => node.getEncryptionNetwork(requested),
        );
        outputJson({
          networkId,
          exists: descriptor !== null,
          ...(descriptor ? { descriptor } : {}),
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsNetworkInit(
  name: string | undefined,
  options: Record<string, any>,
  cmd: Command,
): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureAuthenticated(ctx, authOptions(options));
        const descriptor = await withSpinner(
          "Ensuring encryption network...",
          () => node.ensureEncryptionNetwork(name ?? "default"),
        );
        outputJson({
          networkId: descriptor.networkId,
          state: descriptor.state,
          descriptor,
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsDoctor(
  name: string | undefined,
  options: Record<string, any>,
  cmd: Command,
  openKeyAcquisition?: OpenKeyAcquisition,
): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureSecretsNode(ctx, options, openKeyAcquisition);
        const networkName = options.network ?? "default";
        const networkId = networkName.startsWith("urn:tinycloud:encryption:")
          ? networkName
          : node.getDefaultEncryptionNetworkId(networkName);
        const descriptor = await withSpinner(
          "Checking secrets encryption network...",
          () => node.getEncryptionNetwork(networkName),
        );
        const checks: SecretDoctorCheck[] = [
          descriptor
            ? {
                name: "Encryption network",
                ok: descriptor.state === "active" ? true : "warn",
                detail: `${networkName} (${descriptor.state})`,
              }
            : {
                name: "Encryption network",
                ok: false,
                detail: `${networkName} not found`,
                hint: `${CLI_NAME} secrets network init ${networkName}`,
              },
        ];
        let secret: SecretDoctorResult["secret"];

        if (name) {
          const scopeOptions = resolveSecretScope(options);
          const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
          const secrets = secretsServiceForSpace(node, spaceUri);
          const resolved = resolveSecretPath(name, scopeOptions);
          const result = await runSecretOperation({
            ctx,
            openKeyAcquisition,
            node,
            action: "get",
            name,
            scopeOptions,
            space: spaceUri,
            label: `Checking secret ${name}...`,
            // The user ran doctor on this secret: a missing read grant is asked for, as for `secrets get` (TC-3801).
            operation: () => secrets.get(name, { ...scopeOptions, source: "network", requestPermission: true }),
          });

          if (result.ok) {
            secret = {
              name: resolved.name,
              path: resolved.permissionPaths.vault,
              ...(resolved.scope ? { scope: resolved.scope } : {}),
              exists: true,
              readable: true,
            };
            checks.push({
              name: "Secret access",
              ok: true,
              detail: `${resolved.permissionPaths.vault} readable`,
            });
          } else {
            const notFound = result.error.code === "NOT_FOUND" || result.error.code === "KEY_NOT_FOUND" || result.error.code === "KV_NOT_FOUND";
            const profile = notFound ? await ProfileManager.getProfile(ctx.profile).catch(() => null) : null;
            const local = notFound && effectiveLocal(profile, options);
            secret = {
              name: resolved.name,
              path: resolved.permissionPaths.vault,
              ...(resolved.scope ? { scope: resolved.scope } : {}),
              exists: notFound ? false : null,
              readable: false,
            };
            checks.push({
              name: "Secret access",
              ok: false,
              detail: notFound ? `${resolved.permissionPaths.vault} not found` : `${result.error.message} (existence unknown)`,
              hint: notFound
                ? spaceUri !== undefined && !isSecretManagerSpace(spaceUri)
                  ? otherSpaceSecretHint(resolved.name, resolved.scope, spaceUri)
                  : local
                    ? `${CLI_NAME} secrets put ${resolved.name}${formatSecretScopeFlag(scopeOptions)} --stdin`
                    : secretRequestExample(resolved.name, resolved.scope, ctx.profile, ownerOfSpace(spaceUri) ?? profile?.ownerDid)
                : shouldRequestSecretPermissions(result.error)
                  ? scopedSecretGrantHint(ctx.profile, {
                      name: resolved.name,
                      ...(resolved.scope === undefined ? {} : { scope: resolved.scope }),
                      ...(spaceUri === undefined ? {} : { space: spaceUri }),
                      networkId: secretEncryptionNetworkId(node, spaceUri),
                    })
                  : undefined,
            });
          }
        } else {
          checks.push({
            name: "Secret access",
            ok: "warn",
            detail: "skipped; pass a secret name to verify read access",
          });
        }

        outputSecretDoctor({
          healthy: checks.every((check) => check.ok !== false),
          network: {
            name: networkName,
            networkId,
            exists: descriptor !== null,
            ...(descriptor?.state ? { state: descriptor.state } : {}),
          },
          ...(secret ? { secret } : {}),
          checks,
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsList(
  options: Record<string, any>,
  cmd: Command,
  openKeyAcquisition?: OpenKeyAcquisition,
): Promise<void> {
      try {
        refuseReservedSecretScope(options);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureSecretsNode(ctx, options, openKeyAcquisition);
        const scopeOptions = resolveSecretScope(options);
        const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
        const secrets = secretsServiceForSpace(node, spaceUri);
        const result = await runSecretOperation({
          ctx,
          openKeyAcquisition,
          node,
          action: "list",
          scopeOptions,
          space: spaceUri,
          label: "Listing secrets...",
          operation: () => secrets.list({ ...scopeOptions, source: "network" }),
        });

        if (!result.ok) {
          throw cliErrorFromService(result.error);
        }

        const secretNames = Array.isArray(result.data) ? result.data : [];
        // A name or scope stored before the 64-character cap is listed, never hidden, with a note that says why this
        // version can't read or delete it.
        const scopeTooLong = isOverlongStoredScope(scopeOptions?.scope);
        const unreadable = secretNames.flatMap((name) => {
          const note = unreadableSecretNote({ nameTooLong: name.length > MAX_SECRET_NAME_LENGTH, scopeTooLong });
          return note === undefined ? [] : [{ name, note }];
        });

        outputJson({
          secrets: secretNames,
          count: secretNames.length,
          ...(unreadable.length > 0 ? { unreadable } : {}),
          ...(options.scope ? { scope: options.scope } : {}),
          ...(spaceUri ? { space: spaceUri } : {}),
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsGet(
  name: string,
  options: Record<string, any>,
  cmd: Command,
  openKeyAcquisition?: OpenKeyAcquisition,
): Promise<void> {
      try {
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const target = await resolveSecretReadTarget(ctx, name, options);
        if (options.output) await validatePrivateOutput(options.output, "Secret output");
        const secret = await readSecret({ ctx, host: globalOpts.host, target, options, openKeyAcquisition });
        const value = secret.value;

        if (options.delegation) {
          if (options.output) {
            await writePrivateOutput(options.output, value, "Secret output");
            outputJson({ name, written: options.output });
            return;
          }

          if (options.raw) {
            process.stdout.write(value);
            return;
          }

          outputJson({ name, value });
          return;
        }

        // Success warnings go out only once the command's output has; a
        // failed write reports them inside its error instead.
        try {
          if (options.output) {
            await writePrivateOutput(options.output, value, "Secret output");
            outputJson({ name, written: options.output });
          } else if (options.raw || options.valueOnly) {
            process.stdout.write(value);
          } else {
            outputJson({ name, value });
          }
        } catch (error) {
          throw withOperationWarnings(error, secret.warnings);
        }
        outputWarnings(operationWarnings(secret.warnings));
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsRun(
  operands: string[],
  options: Record<string, any>,
  cmd: Command,
  openKeyAcquisition?: OpenKeyAcquisition,
): Promise<void> {
      try {
        const plan = secretRunPlan(cmd, operands, options.map ?? []);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        // Every name is checked before any secret is read.
        const targets: SecretReadTarget[] = [];
        for (const name of new Set(plan.exports.map((entry) => entry.name))) {
          targets.push(await resolveSecretReadTarget(ctx, name, options));
        }
        // All secrets are read before the command starts; any failure ends tc as `secrets get` would.
        const values = new Map<string, string>();
        let warnings: CanonicalSecretGetWarning[] = [];
        for (const target of targets) {
          const secret = await readSecret({ ctx, host: globalOpts.host, target, options, openKeyAcquisition });
          // Node refuses such an environment with an error that quotes the value.
          if (secret.value.includes("\u0000")) {
            throw new CLIError(
              "SECRET_NOT_EXPORTABLE",
              `Secret "${target.name}" contains a NUL character, so it can't be put in an environment variable. The command wasn't started.`,
              ExitCode.ERROR,
            );
          }
          values.set(target.name, secret.value);
          warnings = mergeWarnings(warnings, secret.warnings ?? []);
        }
        outputWarnings(operationWarnings(warnings));
        // tc reads nothing more: stop its replication, and that replication's
        // signal handlers, before the command runs.
        await closeReplication();
        const env: NodeJS.ProcessEnv = { ...process.env };
        for (const variable of TC_CREDENTIAL_VARIABLES) delete env[variable];
        for (const entry of plan.exports) env[entry.variable] = values.get(entry.name);
        values.clear();
        exitAsCommand(await runCommand(plan.command, env), plan.command[0]);
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsPut(
  name: string,
  value: string | undefined,
  options: Record<string, any>,
  cmd: Command,
  openKeyAcquisition?: OpenKeyAcquisition,
): Promise<void> {
      try {
        const secretType = parseSecretTypeOption(options.type);
        // A name that only fails on length gets the SDK's words, before any sign-in or prompt. A name that fails the
        // pattern keeps the pattern message from `resolveSecretPath`.
        const tooLong = SECRET_NAME_RE.test(name.trim()) ? secretNameTooLongRefusal(name) : undefined;
        if (tooLong) throw new CLIError("INVALID_SECRET_NAME", tooLong.error.message, ExitCode.USAGE_ERROR);
        refuseReservedSecretScope(options);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureSecretsNode(ctx, options, openKeyAcquisition);
        const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
        const secrets = secretsServiceForSpace(node, spaceUri);

        // Determine value source
        let secretValue: string;
        const sources = [value !== undefined, !!options.file, !!options.stdin].filter(Boolean);

        if (sources.length === 0) {
          throw new CLIError("USAGE_ERROR", "Must provide a value, --file, or --stdin", ExitCode.USAGE_ERROR);
        }
        if (sources.length > 1) {
          throw new CLIError("USAGE_ERROR", "Provide only one of: value argument, --file, or --stdin", ExitCode.USAGE_ERROR);
        }

        if (options.file) {
          secretValue = (await readFile(options.file, "utf-8")) as string;
        } else if (options.stdin) {
          secretValue = (await readStdin()).toString("utf-8");
        } else {
          secretValue = value!;
        }

        const scopeOptions = resolveSecretScope(options);
        assertSecretValueMatchesType(secretType, secretValue);
        const putOptions = { ...scopeOptions, ...(secretType === undefined ? {} : { type: secretType }), namedKey: true };
        const result = await runSecretOperation({
          ctx,
          openKeyAcquisition,
          node,
          action: "put",
          name,
          scopeOptions,
          space: spaceUri,
          label: `Storing secret ${name}...`,
          operation: () => secrets.put(name, secretValue, putOptions),
        });

        if (!result.ok) {
          throw cliErrorFromService(result.error);
        }

        outputJson({ name, written: true, ...(secretType === undefined ? {} : { type: secretType }) });
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsDelete(
  name: string,
  options: Record<string, any>,
  cmd: Command,
  openKeyAcquisition?: OpenKeyAcquisition,
): Promise<void> {
      try {
        refuseReservedSecretScope(options);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureSecretsNode(ctx, options, openKeyAcquisition);
        const scopeOptions = resolveSecretScope(options);
        const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
        const secrets = secretsServiceForSpace(node, spaceUri);
        const result = await runSecretOperation({
          ctx,
          openKeyAcquisition,
          node,
          action: "del",
          name,
          scopeOptions,
          space: spaceUri,
          label: `Deleting secret ${name}...`,
          operation: () => secrets.delete(name, scopeOptions),
        });

        if (!result.ok) {
          throw cliErrorFromService(result.error);
        }

        outputJson({ name, deleted: true });
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsNetworkGrant(
  recipientDid: string,
  name: string | undefined,
  options: Record<string, any>,
  cmd: Command,
): Promise<void> {
      try {
        // The same lifetime as a grant on a secret's key (N1): 1 h by default, capped at 7 d. Parsed before anything
        // is signed; delegateTo also caps it at the session's end, and the output shows the expiry signed.
        const expiryMs = nodeSdk.secretKeyGrantExpiryMs(options.expiry);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        // The wallet signs the grant (below), and an OpenKey profile holds no wallet key: refuse before any network call.
        const profile = await ProfileManager.getProfile(ctx.profile).catch(() => null);
        if (profile?.authMethod === "openkey" && !effectiveLocal(profile, options)) {
          throw new CLIError("AUTH_REQUIRED", NETWORK_GRANT_NEEDS_WALLET_KEY, ExitCode.AUTH_REQUIRED);
        }
        const node = await ensureAuthenticated(ctx, authOptions(options));
        const networkName = name ?? "default";
        const descriptor = await withSpinner(
          "Ensuring encryption network...",
          () => node.ensureEncryptionNetwork(networkName),
        );
        const permission = {
          service: "tinycloud.encryption",
          path: descriptor.networkId,
          actions: ["decrypt"],
        };
        // Wallet-signed, so its delegator is the owner and `account revoke` can end it: the node lets an owner revoke
        // an encryption-only delegation only when the owner signed it (TC-3284).
        const result = await withSpinner(
          `Granting ${safeInline(recipientDid)} access to read secrets...`,
          () => node.delegateTo(recipientDid, [permission], { expiry: expiryMs, forceWalletSign: true }),
        );
        process.stderr.write(networkGrantNotice(recipientDid, networkName, result.delegation.expiry) + "\n");

        outputJson({
          networkId: descriptor.networkId,
          recipientDid,
          cid: result.delegation.cid,
          prompted: result.prompted,
          path: result.delegation.path,
          actions: result.delegation.actions,
          scope: "whole-network",
          ...(result.delegation.expiry === undefined ? {} : { expiresAt: result.delegation.expiry.toISOString() }),
        });
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsMigrate(
  names: string[],
  options: Record<string, any>,
  cmd: Command,
): Promise<void> {
      try {
        refuseReservedSecretScope(options);
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const node = await ensureSecretsNode(ctx, options);
        const spaceUri = await resolveSecretSpace(options.space, ctx.profile);
        const networkId = secretMigrateNetworkId(node, spaceUri);
        const dryRun = options.dryRun === true;
        let authorizeKeys: ((keyPaths: readonly string[]) => Promise<void>) | undefined;
        let previewKeys: ((keyPaths: readonly string[]) => Promise<void>) | undefined;
        let keyApprovals: { requests: number; budgetBytes: number; budgetSource: KeyApprovalPlan["budgetSource"] } | undefined;
        if (!authOptions(options)?.privateKey) {
          const profile = await ProfileManager.getProfile(ctx.profile);
          if (!canRequestOwnerPermissions(profile)) {
            throw new CLIError(
              "PERMISSION_DENIED",
              `Only the owner can migrate secrets, and profile "${ctx.profile}" isn't an owner profile. Run this from your owner profile.`,
              ExitCode.PERMISSION_DENIED,
            );
          }
          const approve = (requested: PermissionEntry[], reason: string, expiryOption?: number) =>
            withSpinner("Requesting secret permissions...", () =>
              ensureDelegationAuthority({
                ctx,
                profile,
                node,
                requested,
                expiryOption,
                reason,
                anchorSpace: spaceUri ?? SECRETS_SPACE,
              }));
          // The list comes first, with read access only: no prompt when the sign-in already holds it (TC-4246).
          await approve(secretMigratePermissions(spaceUri, networkId, true), secretCommandReason("list"));
          // Then one approval to move: write, decrypt with the network and each moved secret's own key, named one by
          // one once the list is known (never the whole `secrets/` prefix). It is split only when the request would not
          // fit the node's header limit (TC-4248); the requests then follow one another with nothing in between, and
          // nothing moves until the last is approved.
          const plan = async (keyPaths: readonly string[]) => {
            const planned = await planKeyApprovals(keyPaths, (keyPath) => secretKeyResource(networkId, keyPath),
              await secretMigrateActivationOrigin(node, networkId, keyPaths, ctx.host), undefined, MOVE_APPROVAL_LEAD_BYTES);
            keyApprovals = { requests: planned.batches.length, budgetBytes: planned.budgetBytes, budgetSource: planned.budgetSource };
            process.stderr.write(keyApprovalsLine(keyApprovals) + "\n");
            return planned.batches;
          };
          previewKeys = async (keyPaths) => { await plan(keyPaths); };
          authorizeKeys = async (keyPaths) => {
            const requests = secretMigrateApprovalPermissions(spaceUri, networkId, await plan(keyPaths));
            for (const [index, requested] of requests.entries()) {
              try {
                await approve(requested, secretMigrateApprovalReason(index + 1, requests.length), SECRET_MIGRATE_APPROVAL_EXPIRY_MS);
              } catch (error) {
                if (requests.length === 1) throw error;
                throw secretMigrateApprovalDeclined(error, index + 1, requests.length, heldApprovalExpiry(node, requests.slice(0, index)));
              }
            }
          };
        }
        // No spinner around the run: the key approval inside it may open a browser and print to stderr.
        const result = await migrateSecrets(secretsServiceForSpace(node, spaceUri), {
          ...(names.length > 0 ? { names } : {}),
          ...(options.scope ? { scope: options.scope } : {}),
          dryRun,
          ...(authorizeKeys === undefined ? {} : { authorizeKeys }),
          ...(previewKeys === undefined ? {} : { previewKeys }),
        });
        if (!result.ok) {
          throw cliErrorFromService(result.error);
        }
        outputJson({ ...result.data, ...(spaceUri ? { space: spaceUri } : {}), ...(keyApprovals ? { keyApprovals } : {}) });
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsRequest(
  names: string[],
  options: Record<string, any>,
  cmd: Command,
): Promise<void> {
      try {
        const startedAtMs = currentCommandEntryMs() ?? Date.now();
        const globalOpts = cmd.optsWithGlobals();
        const ctx = await ProfileManager.resolveContext(globalOpts);
        const scope = requestedSecretScope(options);
        const profile = await ProfileManager.getProfile(ctx.profile).catch(() => null);
        if (effectiveLocal(profile, options)) {
          throw new CLIError(
            "LOCAL_OWNER_PROFILE",
            `Profile "${ctx.profile}" uses a local key, which owns its secrets: store them with ${CLI_NAME} secrets put NAME --stdin instead of requesting them.`,
            ExitCode.USAGE_ERROR,
          );
        }
        let link: SecretRequestLink;
        try {
          const requestedOwner = options.owner === undefined ? undefined : canonicalSecretRequestOwner(options.owner);
          const resolution = resolveSecretsOwner({
            local: false,
            posture: resolveProfilePosture(profile ?? {}),
            ...(profile?.ownerDid === undefined ? {} : { ownerDid: profile.ownerDid.split("#")[0] }),
            ...(profile?.did === undefined ? {} : { principalDid: profile.did.split("#")[0] }),
            ...(profile?.spaceId === undefined ? {} : { space: profile.spaceId }),
          }, requestedOwner);
          if (!resolution.ok) {
            throw new CLIError(
              resolution.code,
              resolution.message,
              resolution.code === "OWNER_MISMATCH" ? ExitCode.USAGE_ERROR : ExitCode.AUTH_REQUIRED,
            );
          }
          const requester = options.requester ?? defaultRequester();
          link = buildSecretRequestUrl({
            owner: resolution.owner,
            names,
            ...(scope === undefined ? {} : { scope }),
            ...(requester === undefined ? {} : { requester }),
          });
        } catch (error) {
          throw secretRequestUsageError(error);
        }
        if (options.timeout !== undefined && !options.withAccess) {
          throw new CLIError("INVALID_ARGUMENT", "--timeout requires --with-access.", ExitCode.USAGE_ERROR);
        }
        if (options.withAccess && (link.names.length !== 1 || scope !== undefined)) {
          throw new CLIError("INVALID_ARGUMENT", "--with-access requests one unscoped secret.", ExitCode.USAGE_ERROR);
        }
        if (options.withAccess) {
          if (!profile || resolveProfilePosture(profile) !== "owner-openkey" || profile.authSignedOut) {
            throw new CLIError("AUTH_REQUIRED", "Initialize an OpenKey profile with init --key-only to request access.", ExitCode.AUTH_REQUIRED);
          }
          const defaultTimeout = "30s";
          const timeout = options.timeout ?? defaultTimeout;
          if (/^(?:0|0+[sm])$/.test(timeout)) {
            throw new CLIError("INVALID_TIMEOUT", `--timeout must be longer than zero. Omit it for a ${defaultTimeout} wait, or use a duration up to 9m.`, ExitCode.USAGE_ERROR);
          }
          const saveOnly = async () => {
            const message = "Access was not requested. This link saves the secret; request access separately in OpenKey.";
            outputJson({ url: link.url, names: link.names, owner: link.owner, accessRequested: false, message });
            if (!shouldOutputJson()) process.stderr.write(`${message}\n`);
            if (options.open && !(await tryOpenBrowser(link.url))) warnBrowserNotOpened();
            process.exitCode = ExitCode.USAGE_ERROR;
          };
          const host = combinedSecretNodeOrigin(ctx.host);
          if (host === undefined) return saveOnly();
          const name = link.names[0]!;
          const space = `tinycloud:${link.owner.slice("did:".length)}:${SECRETS_SPACE}`;
          const requested = secretReadPermissions(`urn:tinycloud:encryption:${link.owner}:default`, name, { space });
          return runAuthRequest({ grant: true, expiry: "1h", popup: false, timeout }, cmd, {
            context: { ...ctx, host }, owner: link.owner, requested, open: Boolean(options.open), coordinatePending: true, startedAtMs, saveOnly,
            async beforeCreate(host) {
              if (!(await secretManagerSupportsAccess(link.url, host))) {
                throw new CLIError("SECRET_REQUEST_SAVE_ONLY", "Secret Manager does not offer combined access for this node.", ExitCode.USAGE_ERROR);
              }
            },
            async reportAccess(node, grant) {
              // This probe uses only the agent's installed grant. Never include the value or raw node errors.
              const status = await node.readSecret({ name, space }).then(result => result.status, () => "read_failed" as const);
              const granted = grant.changed ? "Access was granted" : "Access was already granted";
              if (status === "ok") {
                outputJson({ ...grant, accessGranted: true, secretStatus: "readable", message: `${granted}, and ${name} can be read now.` });
                return;
              }
              if (status === "not_found") {
                const message = `${granted}, but ${name} hasn’t been saved. Send this link to the owner to save it.`;
                outputJson({ ...grant, accessGranted: true, secretStatus: "missing", message, url: link.url, names: link.names, owner: link.owner });
                if (!shouldOutputJson()) process.stderr.write(`${message}\n`);
                if (options.open && !(await tryOpenBrowser(link.url))) warnBrowserNotOpened();
                return;
              }
              if (status === "legacy_envelope") {
                const message = `${granted}, but ${name} uses the older format. Ask the owner to run \`${CLI_NAME} secrets migrate ${name} --dry-run\` in their own profile on their own machine. Remove \`--dry-run\` only if exactly one entry is selected; otherwise stop. Then retry with the same approval.`;
                outputJson({ ...grant, accessGranted: true, secretStatus: "legacy_format", message });
                if (!shouldOutputJson()) process.stderr.write(`${message}\n`);
                process.exitCode = ExitCode.PERMISSION_DENIED;
                return;
              }
              const message = status === "permission_required"
                ? `The approval was saved, but the TinyCloud node denied reading ${name}. Retry, or check access with ${CLI_NAME} secrets get ${name}.`
                : `The approval was saved, but ${name} couldn’t be verified as readable. Retry, or check access with ${CLI_NAME} secrets get ${name}.`;
              outputJson({ ...grant, accessGranted: false, secretStatus: "unreadable", message });
              if (!shouldOutputJson()) process.stderr.write(`${message}\n`);
              process.exitCode = ExitCode.ERROR;
            },
            presentUrl(approvalUrl, agent) {
              const url = new URL(link.url);
              const approval = new URL(approvalUrl);
              url.searchParams.delete("requester");
              url.hash = new URLSearchParams({ approval: approval.pathname + approval.hash, agent }).toString();
              return url.href;
            },
          });
        }
        outputJson({ url: link.url, names: link.names, ...(link.scope === undefined ? {} : { scope: link.scope }), owner: link.owner });
        if (options.open && !(await tryOpenBrowser(link.url))) warnBrowserNotOpened();
      } catch (error) {
        return handleError(error);
      }
}

function combinedSecretNodeOrigin(host: string): string | undefined {
  // Check the raw URL first: the parser can erase a dot path or empty credentials.
  if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(host)) return undefined;
  try { return new URL(host).origin; } catch { return undefined; }
}

async function secretManagerSupportsAccess(url: string, host: string): Promise<boolean> {
  try {
    const response = await fetch(new URL("/request/access.json", url), {
      redirect: "error", signal: AbortSignal.timeout(2500), cache: "no-store",
    });
    if (response.ok && /^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")) {
      const marker = await response.json() as { secretRequestAccess?: unknown; nodeOrigin?: unknown } | null;
      return marker?.secretRequestAccess === 1 && typeof marker.nodeOrigin === "string" &&
        new URL(marker.nodeOrigin).origin === host;
    }
  } catch { /* Older or unreachable Secret Manager: keep the save-only flow. */ }
  return false;
}

export async function runSecretsManage(
  names: string[],
  options: Record<string, any>,
): Promise<void> {
      try {
        const scope = requestedSecretScope(options);
        let url: string;
        try {
          url = buildSecretManagerUrl({ names, ...(scope === undefined ? {} : { scope }) });
        } catch (error) {
          throw secretRequestUsageError(error);
        }
        const opened = options.open === false ? false : await tryOpenBrowser(url);
        outputJson({ url, opened });
        if (options.open !== false && !opened) warnBrowserNotOpened();
      } catch (error) {
        return handleError(error);
      }
}

export async function runSecretsWaitCommand(
  names: string[],
  options: Record<string, any>,
  cmd: Command,
): Promise<void> {
      const controller = new AbortController();
      const cancel = (): void => controller.abort();
      process.once("SIGINT", cancel);
      process.once("SIGTERM", cancel);
      try {
        const timeoutMs = parseWaitTimeout(options.timeout);
        const scope = requestedSecretScope(options);
        let validNames: string[];
        let owner: string | undefined;
        try {
          validNames = validSecretNames(names);
          if (scope !== undefined && !isValidSecretRequestScope(scope)) {
            throw new CLIError("INVALID_SECRET_SCOPE", `Invalid secret scope ${JSON.stringify(scope)}.`, ExitCode.USAGE_ERROR);
          }
          owner = options.owner === undefined ? undefined : canonicalSecretRequestOwner(options.owner);
        } catch (error) {
          throw secretRequestUsageError(error);
        }
        const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals());
        const probe: ProbeRequest = {
          profile: ctx.profile,
          host: ctx.host,
          names: validNames,
          ...(scope === undefined ? {} : { scope }),
          ...(owner === undefined ? {} : { owner }),
        };
        const result = await runSecretsWait(
          {
            profile: ctx.profile,
            timeoutMs,
            consentHint: scopedSecretGrantHint(ctx.profile, {
              ...(validNames.length === 1 ? { name: validNames[0] } : {}),
              ...(scope === undefined ? {} : { scope }),
              ...(owner === undefined ? {} : { ownerDid: owner }),
              action: "get",
            }),
          },
          {
            now: Date.now,
            sleep: abortableSleep,
            runProbe: (signal) => runProbeChild(probe, { signal }),
            signal: controller.signal,
          },
        );
        outputJson(result.stdout);
        outputWarnings(operationWarnings(result.warnings));
        process.exitCode = result.exitCode;
      } catch (error) {
        return handleError(error);
      } finally {
        process.off("SIGINT", cancel);
        process.off("SIGTERM", cancel);
      }
}

export async function runSecretsProbe(
  names: string[],
  options: Record<string, any>,
  cmd: Command,
): Promise<void> {
      try {
        const ctx = await ProfileManager.resolveContext(cmd.optsWithGlobals());
        const privateKey = process.env.TC_PRIVATE_KEY;
        const result = await invokeOperation("tinycloud.secrets.status", 1, {
          profile: ctx.profile,
          host: ctx.host,
          allowOwnerProfile: true,
          ...(privateKey ? { privateKey } : {}),
        }, {
          names,
          ...(options.scope === undefined ? {} : { scope: options.scope }),
          ...(options.owner === undefined ? {} : { owner: options.owner }),
        });
        process.stdout.write(`${JSON.stringify(result)}\n`, () => process.exit(0));
      } catch (error) {
        return handleError(error);
      }
}
