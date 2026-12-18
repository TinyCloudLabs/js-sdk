import { appendFile, chmod, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  buildPermissionRequestArtifact,
  isPermissionRequestArtifact,
  type PermissionRequestArtifact,
} from "@tinycloud/operations/artifacts";
import type { OperationWarning } from "@tinycloud/operations/delegation-binding";
import { isLocalOwnerProfile } from "@tinycloud/operations/profile";
import { resolveSecretsOwner } from "@tinycloud/operations/secret-request";
import {
  additionalDelegationsPath as sharedAdditionalDelegationsPath,
  authRequestsPath as sharedAuthRequestsPath,
  profilePath,
  profileStoreMetadataPath,
  readAuthRequests,
  refuseWriteToDeletedProfile,
  updateProfileStore,
  withProfileLock,
  withPinnedProfileDirectory,
  writeJsonAtomic,
} from "@tinycloud/operations/state";
import { parseNetworkId } from "@tinycloud/sdk-services";
import { DELEGABLE_KEY_ABILITIES, parseEncryptionResource } from "@tinycloud/sdk-services/encryption/resource";
import {
  applyPrefix,
  ENCRYPTION_MANIFEST_SPACE,
  ENCRYPTION_PERMISSION_SERVICE,
  expandActionShortNames,
  expandPermissionEntry,
  ManifestValidationError,
  resolveManifest,
  VAULT_PERMISSION_SERVICE,
} from "../../../sdk-core/src/manifest.js";
import { secretKeyResourceForVaultPath } from "./secret-keys.js";
import { doublePrefixedVaultServiceError, isSecretsSpace, isVaultPath, parseVaultSecretPath, prefixedVaultPathError, prefixedVaultSecretsError } from "./manifest-secret-hints.js";
import { isCapabilitySubset } from "../../../sdk-core/src/capabilities.js";
import {
  type AuthRequestArtifact,
  type PermissionEntry,
  type PortableDelegation,
  type RuntimeDelegationActivator,
  type TinyCloudNode,
} from "@tinycloud/node-sdk";
import { fileExists, PRIVATE_FILE_MODE } from "../config/storage.js";
import { ProfileManager } from "../config/profiles.js";
import { CLIError } from "../output/errors.js";
import { ExitCode } from "../config/constants.js";
import { resolveSpaceUri } from "./space.js";
import { deviceRefusal, deviceRefusalMessage, isBiometricsKeyResource, isDeviceDefaultDecrypt, isRawEncryptionPermission, isSecretsKeyResource, isSharePublishingPrefixDecrypt } from "./raw-encryption.js";
import {
  compactPermission,
  loadAdditionalDelegations,
  permissionsFromDelegation,
  type StoredAdditionalDelegation,
} from "./permission-format.js";
import { canonicalOwnerDid } from "./owner-did.js";
import { assertNoCaveatLimits } from "./caveat-refusal.js";
import { SHARE_PUBLISHING_MANIFEST, SHARE_PUBLISHING_MANIFEST_REF } from "../share/publishing-manifest.js";
import {
  resolveProfileOperatorType,
  resolveProfilePosture,
  type ProfileConfig,
} from "../config/types.js";

export {
  compactPermission,
  isPermissionRequestArtifact,
  loadAdditionalDelegations,
  permissionsFromDelegation,
};
export type { PermissionRequestArtifact, StoredAdditionalDelegation };

/**
 * The public node-sdk request transport deliberately has fewer fields than
 * the canonical operations artifact. Keep accepting it in the CLI's legacy
 * request store without changing the canonical operations validator.
 */
type StoredPermissionRequestArtifact = PermissionRequestArtifact | AuthRequestArtifact;

export function isCompatiblePermissionRequestArtifact(
  value: unknown,
): value is StoredPermissionRequestArtifact {
  return isPermissionRequestArtifact(value) || isNodeSdkAuthRequestArtifact(value);
}

function isNodeSdkAuthRequestArtifact(value: unknown): value is AuthRequestArtifact {
  if (value === null || typeof value !== "object") return false;
  const candidate = value as Partial<AuthRequestArtifact>;
  return candidate.kind === "tinycloud.auth.request" &&
    candidate.version === 1 &&
    typeof candidate.requestId === "string" &&
    Array.isArray(candidate.requested);
}

export interface GrantHistoryEntry {
  ts: string;
  profile: string;
  addedCaps: PermissionEntry[];
  source: "cli" | "401-hint" | "manifest";
  delegationCid?: string;
  expiry?: string;
}

export interface LocalGrantArtifact {
  delegationCid: string;
  delegation: PortableDelegation;
}

export function additionalDelegationsPath(profile: string): string {
  // Sibling file keeps legacy session.json schema unchanged for existing readers.
  return sharedAdditionalDelegationsPath(profile);
}

export function permissionRequestsPath(profile: string): string {
  return sharedAuthRequestsPath(profile);
}

export function grantHistoryPath(profile: string): string {
  return join(profilePath(profile), "auth-grants.jsonl");
}
export function localGrantArtifactsPath(profile: string): string {
  return join(profilePath(profile), "auth-grant-artifacts.json");
}

export function createPermissionRequestArtifact(params: {
  profileName: string;
  profile: ProfileConfig;
  host: string;
  requested: PermissionEntry[];
  requestedExpiry?: string | number;
  argv?: string[];
  cwd?: string;
}): PermissionRequestArtifact {
  return buildPermissionRequestArtifact({
    profile: params.profileName,
    posture: resolveProfilePosture(params.profile),
    operatorType: resolveProfileOperatorType(params.profile),
    host: params.host,
    sessionDid: didWithoutFragment(params.profile.sessionDid ?? params.profile.did),
    ownerDid: params.profile.ownerDid,
    spaceId: params.profile.spaceId,
    requestedExpiry: params.requestedExpiry,
    missing: params.requested,
    command: {
      argv: params.argv ?? process.argv.slice(2),
      cwd: params.cwd ?? process.cwd(),
    },
  });
}

function didWithoutFragment(did: string): string {
  const fragment = did.indexOf("#");
  return fragment === -1 ? did : did.slice(0, fragment);
}

export async function loadLocalGrantArtifacts(profile: string): Promise<LocalGrantArtifact[]> {
  return withPinnedProfileDirectory(profile, async (directory) => {
    if (!directory) return [];
    const path = localGrantArtifactsPath(profile);
    if (!(await fileExists(path))) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(path, "utf8"));
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    const records: unknown[] = parsed;
    return records.filter((value): value is LocalGrantArtifact => {
      if (value === null || typeof value !== "object" ||
        !("delegationCid" in value) || typeof value.delegationCid !== "string" ||
        !("delegation" in value) || value.delegation === null || typeof value.delegation !== "object") return false;
      const delegation = value.delegation;
      if (!("cid" in delegation) || delegation.cid !== value.delegationCid ||
        !("delegationHeader" in delegation) || delegation.delegationHeader === null ||
        typeof delegation.delegationHeader !== "object") return false;
      const header = delegation.delegationHeader;
      return "Authorization" in header && typeof header.Authorization === "string";
    });
  });
}

export async function appendLocalGrantArtifact(
  profile: string,
  delegation: PortableDelegation,
): Promise<void> {
  await withProfileLock(profile, async () => {
    await ProfileManager.ensureProfileDir(profile);
    await refuseWriteToDeletedProfile(profile);
    const records = await loadLocalGrantArtifacts(profile);
    if (records.some((record) => record.delegationCid === delegation.cid)) return;
    await writeJsonAtomic(localGrantArtifactsPath(profile), [
      ...records,
      { delegationCid: delegation.cid, delegation },
    ]);
  });
}

/**
 * Stores delegations that were not checked against a stored request, in one
 * locked write. A stored record for the same CID that carries a request
 * binding is kept as it is.
 */
export async function appendAdditionalDelegations(
  profile: string,
  entries: readonly StoredAdditionalDelegation[],
): Promise<void> {
  // Loaded on use: a static import would evaluate node-sdk in every command
  // that only reads profile state through this module.
  const { mergeDelegationsWithoutRequest } = await import("@tinycloud/operations/delegation-binding");
  // The write goes through this module's state primitives so it takes the
  // same (reentrant) profile lock as callers that already hold it.
  await updateProfileStore<unknown, void>(profile, "additional-delegations", (stored) => ({
    records: mergeDelegationsWithoutRequest(stored, entries.map((entry) => ({ ...entry }))),
    result: undefined,
  }));
}

/** {@link appendAdditionalDelegations} for one delegation. */
export async function appendAdditionalDelegation(
  profile: string,
  entry: StoredAdditionalDelegation,
): Promise<void> {
  await appendAdditionalDelegations(profile, [entry]);
}
/**
 * Stores an imported delegation, restoring the previous store if its signed
 * expiry passes while the atomic write is in progress.
 */
export async function appendAdditionalDelegationIfUnexpired(
  profile: string,
  entry: StoredAdditionalDelegation,
  expiresAt: Date | undefined,
): Promise<boolean> {
  let accepted = true;
  await withProfileLock(profile, async () => {
    const before = await loadAdditionalDelegations(profile);
    await appendAdditionalDelegation(profile, entry);
    if (expiresAt !== undefined && expiresAt.getTime() <= Date.now()) {
      await writeSharedRecords(profile, "additional-delegations", before);
      accepted = false;
    }
  });
  return accepted;
}

/** Remove every exact-CID row atomically, without rewriting a missing grant. */
export async function removeStoredDelegations(profile: string, cid: string): Promise<number> {
  return updateProfileStore<unknown, number>(profile, "additional-delegations", (records) => {
    const remaining = records.filter((entry) => {
      if (entry === null || typeof entry !== "object" || !("delegation" in entry)) return true;
      const delegation = entry.delegation;
      return delegation === null || typeof delegation !== "object" || !("cid" in delegation) ||
        delegation.cid !== cid;
    });
    const removed = records.length - remaining.length;
    if (removed === 0) {
      throw new CLIError("GRANT_NOT_FOUND", `No stored grant with CID ${cid} exists for this profile.`, ExitCode.NOT_FOUND);
    }
    return { records: remaining, result: removed };
  });
}

export async function loadPermissionRequestArtifacts(
  profile: string,
): Promise<StoredPermissionRequestArtifact[]> {
  const raw = await readAuthRequests<unknown>(profile);
  return raw.filter(isCompatiblePermissionRequestArtifact);
}

export async function savePermissionRequestArtifacts(
  profile: string,
  entries: StoredPermissionRequestArtifact[],
): Promise<void> {
  await replaceSharedRecords(profile, "auth-requests", entries);
}

export async function appendPermissionRequestArtifact(
  profile: string,
  artifact: StoredPermissionRequestArtifact,
): Promise<void> {
  // Retain the legacy parser's behavior of dropping malformed historical
  // records, while performing that read-modify-write sequence under the
  // operations-owned profile lock.
  await withProfileLock(profile, async () => {
    const existing = (await readAuthRequests<unknown>(profile))
      .filter(isCompatiblePermissionRequestArtifact);
    const next = existing.filter((item) => item.requestId !== artifact.requestId);
    next.push(artifact);
    await writeSharedRecords(profile, "auth-requests", next);
  });
}

async function replaceSharedRecords<T>(
  profile: string,
  store: "additional-delegations" | "auth-requests",
  entries: T[],
): Promise<void> {
  await withProfileLock(profile, () => writeSharedRecords(profile, store, entries));
}

/** The caller holds the profile lock. */
async function writeSharedRecords<T>(
  profile: string,
  store: "additional-delegations" | "auth-requests",
  entries: T[],
): Promise<void> {
  await refuseWriteToDeletedProfile(profile);
  const path = store === "additional-delegations"
    ? additionalDelegationsPath(profile)
    : permissionRequestsPath(profile);
  await writeJsonAtomic(path, entries);
  await writeJsonAtomic(profileStoreMetadataPath(profile, store), { formatVersion: 1 });
}

export async function getPermissionRequestArtifact(
  profile: string,
  requestId: string,
): Promise<StoredPermissionRequestArtifact | null> {
  const existing = await loadPermissionRequestArtifacts(profile);
  return existing.find((item) => item.requestId === requestId) ?? null;
}

export async function getLastPermissionRequestArtifact(
  profile: string,
): Promise<StoredPermissionRequestArtifact | null> {
  const existing = await loadPermissionRequestArtifacts(profile);
  return existing.at(-1) ?? null;
}

/**
 * Replay a profile's stored grants through the same verified operations path
 * as canonical calls. The caller supplies only the profile's restored session.
 */
export async function replayAdditionalDelegations(
  node: TinyCloudNode,
  profile: string,
  options: { host: string; ownerSpace?: string; migrate: boolean },
): Promise<readonly OperationWarning[]> {
  // Loaded on use, as in appendAdditionalDelegation.
  const { operationSpaceResolver, replayProfileDelegations } = await import(
    "@tinycloud/operations/delegation-binding"
  );
  const { warnings } = await replayProfileDelegations(profile, node as unknown as RuntimeDelegationActivator, {
    host: options.host,
    migrate: options.migrate,
    resolveSpace: operationSpaceResolver(node, options.ownerSpace),
  });
  return warnings;
}

/**
 * Helper for `tc auth request` to construct the persisted record that
 * follows the runtime grant. Keeps the "PortableDelegation + originating
 * permissions" pair together so future `tc auth caps` output can show the
 * caller-friendly entries we agreed to grant.
 */
export function storedAdditionalDelegation(
  delegation: PortableDelegation,
  permissions: PermissionEntry[],
): StoredAdditionalDelegation {
  return { delegation, permissions };
}

/**
 * The persisted record of one of the CLI's own grants (`tc auth request
 * --grant`, permission escalation), once checked against the request it
 * answers. Its signed-login record carries a `siweProof`, so replay holds it
 * to a binding; the binding is exactly its signed capabilities as validated
 * activation reads them for `node`'s session. Throws when they cannot be read.
 */
export async function cliGrantRecord(
  node: TinyCloudNode,
  delegation: PortableDelegation,
  permissions: PermissionEntry[],
  host: string,
): Promise<StoredAdditionalDelegation> {
  // Loaded on use, as in appendAdditionalDelegations.
  const { bindCliGrant } = await import("@tinycloud/operations/delegation-binding");
  return bindCliGrant(
    node as unknown as RuntimeDelegationActivator,
    storedAdditionalDelegation(delegation, permissions),
    host,
  );
}

export async function appendGrantHistory(
  profile: string,
  entry: Omit<GrantHistoryEntry, "ts" | "profile">,
): Promise<void> {
  await withProfileLock(profile, async () => {
    await ProfileManager.ensureProfileDir(profile);
    await refuseWriteToDeletedProfile(profile);
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      profile,
      ...entry,
    }) + "\n";
    const path = grantHistoryPath(profile);
    await appendFile(path, line, { encoding: "utf8", mode: PRIVATE_FILE_MODE });
    // `mode` only applies on creation; tighten history written by older releases.
    await chmod(path, PRIVATE_FILE_MODE);
  });
}

export async function readGrantHistory(
  profile: string,
): Promise<GrantHistoryEntry[]> {
  return withPinnedProfileDirectory(profile, async (directory) => {
    if (!directory) return [];
    const path = grantHistoryPath(profile);
    if (!(await fileExists(path))) return [];
    const raw = await readFile(path, "utf8");
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as GrantHistoryEntry);
  });
}

export async function parseCapSpec(
  spec: string,
  profile: string,
  options: { allowLogicalSpaces?: boolean } = {},
): Promise<PermissionEntry> {
  const firstColon = spec.indexOf(":");
  const lastColon = spec.lastIndexOf(":");
  if (firstColon <= 0 || lastColon <= firstColon) {
    throw new CLIError(
      "INVALID_CAP",
      `Invalid --cap "${spec}". Expected tinycloud.<service>:<space>:<path>:<actions-csv>.`,
      ExitCode.USAGE_ERROR,
    );
  }

  const service = normalizeService(spec.slice(0, firstColon));
  const actionsCsv = spec.slice(lastColon + 1);
  const spaceAndPath = spec.slice(firstColon + 1, lastColon);
  const { space, path } = splitSpaceAndPath(spaceAndPath);
  const actions = expandActionShortNames(
    service,
    actionsCsv.split(",").map((action) => action.trim()).filter(Boolean),
  );

  if (actions.length === 0) {
    throw new CLIError("INVALID_CAP", `Capability "${spec}" has no actions.`, ExitCode.USAGE_ERROR);
  }

  return (await resolvePermissionSpaces([
    { service, space, path, actions },
  ], profile, options))[0]!;
}

export async function loadPermissionRequest(
  source: string,
  profile: string,
  options: { allowLogicalSpaces?: boolean } = {},
): Promise<PermissionEntry[]> {
  const raw = JSON.parse(await readFile(source, "utf8")) as { permissions?: PermissionEntry[] };
  if (!Array.isArray(raw.permissions)) {
    throw new CLIError(
      "INVALID_PERMISSION_REQUEST",
      `Permission request ${source} must contain { "permissions": [...] }.`,
      ExitCode.USAGE_ERROR,
    );
  }
  return resolvePermissionSpaces(raw.permissions, profile, options);
}

/** Whether a manifest (file, `base64:` or a built-in ref) declares a `secrets` block. */
export async function manifestDeclaresSecrets(source: string): Promise<boolean> {
  const manifest = JSON.parse(await loadManifestText(source)) as Record<string, unknown>;
  return manifest.secrets !== undefined;
}

export async function loadManifestPermissions(
  source: string,
  profile: string,
  options: {
    allowLogicalSpaces?: boolean;
    /** `--owner`: names the secrets owner when the profile has not recorded one. */
    ownerDid?: string;
    /** Reject device-ineligible secrets before an owner network is resolved. */
    device?: boolean;
    /**
     * The manifest's `secrets` block (its vault reads and their decrypt): `include` (default) with the rest, `exclude`
     * to leave it out, as `auth login --manifest` does so one secret never turns renewal off for the whole sign-in, or
     * `only` for just that block (`auth request --secrets-only`). Encryption entries in `permissions` are not secrets.
     */
    secrets?: "include" | "exclude" | "only";
  } = {},
): Promise<PermissionEntry[]> {
  const raw = await loadManifestText(source);
  const manifest = JSON.parse(raw) as Record<string, unknown>;
  const secrets = options.secrets ?? "include";
  if (secrets === "only" && manifest.secrets === undefined) {
    throw new CLIError("NO_MANIFEST_SECRETS", "This manifest declares no secrets to request.", ExitCode.USAGE_ERROR);
  }
  // OpenKey's device sign-in refuses encryption grants, so the built-in Share publishing manifest goes through it
  // without its default-key decrypt entry. A paste sign-in keeps the entry.
  if (options.device && source === SHARE_PUBLISHING_MANIFEST_REF && Array.isArray(manifest.permissions)) {
    manifest.permissions = manifest.permissions.filter((entry: unknown) =>
      !(entry !== null && typeof entry === "object" &&
        normalizeService(String((entry as Record<string, unknown>).service ?? "")) === "tinycloud.encryption"));
  }
  // Checked on the manifest as written, before resolution rewrites its entries.
  if (Array.isArray(manifest.permissions)) assertNoCaveatLimits(manifest.permissions);
  if (options.device && typeof manifest.app_id === "string") {
    const refused = (manifest.secrets !== undefined && secrets !== "exclude") || manifest.space === "secrets" ||
        (typeof manifest.space === "string" && manifest.space.endsWith(":secrets"))
      ? "secrets"
      : deviceRefusal(appManifestEntries(manifest));
    if (refused !== undefined) {
      throw new CLIError("DEVICE_AUTH_UNSUPPORTED_SCOPE", deviceRefusalMessage(refused, DEVICE_MANIFEST_NEXT), ExitCode.USAGE_ERROR);
    }
  }

  if (typeof manifest.id === "string") {
    if (secrets !== "only") assertNoPrefixedVaultSecretEntries(manifest);
    // A secrets block that reads a secret also asks decrypt on that secret's own key, so the owner approves once.
    const ownerDid = secrets !== "exclude" && manifestReadsSecrets(manifest)
      ? await defaultSecretsOwner(profile, options.ownerDid)
      : undefined;
    let resolved: ReturnType<typeof resolveManifest>;
    let resources: PermissionEntry[];
    try {
      resolved = resolveManifest(
        manifest as unknown as Parameters<typeof resolveManifest>[0],
        ownerDid === undefined ? {} : { ownerDid },
      );
      resources = resolved.resources;
      if (secrets !== "include" && manifest.secrets !== undefined) {
        const { secrets: _secrets, ...rest } = manifest;
        const general = resolveManifest(rest as unknown as Parameters<typeof resolveManifest>[0]).resources;
        const generalKeys = new Set(general.map((entry) => JSON.stringify(entry)));
        resources = secrets === "exclude" ? general : resources.filter((entry) => !generalKeys.has(JSON.stringify(entry)));
      }
    } catch (error) {
      if (!(error instanceof ManifestValidationError)) throw error;
      const hasEncryptInManifest = Array.isArray(manifest.permissions) && manifest.permissions.some((raw) => {
        if (raw === null || typeof raw !== "object") return false;
        const entry = raw as Record<string, unknown>;
        const rawService = typeof entry.service === "string" ? entry.service : "";
        const entryService = rawService ? normalizeService(rawService) : "";
        if (entryService !== ENCRYPTION_PERMISSION_SERVICE) return false;
        return Array.isArray(entry.actions) && hasEncryptAction(expandActionShortNames(entryService, entry.actions.map(String)));
      });
      const hint = /unknown (?:encryption|secret key) action/i.test(error.message) &&
          (/encrypt/i.test(error.message) || hasEncryptInManifest)
        ? ENCRYPT_PUBLIC_KEY_HINT
        : "";
      throw new CLIError("INVALID_MANIFEST", `${error.message}${hint}`, ExitCode.USAGE_ERROR);
    }
    const refused = options.device ? deviceRefusal(resources) : undefined;
    if (refused !== undefined) {
      throw new CLIError("DEVICE_AUTH_UNSUPPORTED_SCOPE", deviceRefusalMessage(refused, DEVICE_MANIFEST_NEXT), ExitCode.USAGE_ERROR);
    }
    return resolvePermissionSpaces(resources, profile, options);
  }

  if (typeof manifest.app_id === "string") {
    const permissions = secrets === "only" ? [] : appManifestEntries(manifest);
    if (secrets !== "exclude") permissions.push(...await secretPermissionsFromAppManifest(manifest, profile, options.ownerDid));
    return resolvePermissionSpaces(permissions, profile, options);
  }

  throw new CLIError(
    "INVALID_MANIFEST",
    "Manifest must contain either SDK field \"id\" or app manifest field \"app_id\".",
    ExitCode.USAGE_ERROR,
  );
}

const DEVICE_MANIFEST_NEXT = "Use browser or --paste login for this manifest.";

function manifestPrefixOption(manifest: Record<string, unknown>): string | undefined {
  if (manifest.prefix === undefined) return undefined;
  if (typeof manifest.prefix !== "string") {
    throw new CLIError("INVALID_MANIFEST", "Manifest prefix must be a string.", ExitCode.USAGE_ERROR);
  }
  return manifest.prefix;
}

function assertVaultEntryPathAllowed(
  service: string,
  rawPath: string,
  effectivePrefix: string,
  skipPrefix: boolean,
  effectiveSpace: string | undefined,
  actions: readonly string[] | undefined,
): void {
  if (service === VAULT_PERMISSION_SERVICE && isVaultPath(rawPath)) {
    throw doublePrefixedVaultServiceError(rawPath, skipPrefix ? "" : effectivePrefix, effectiveSpace, actions);
  }
  if (skipPrefix || effectivePrefix === "") return;
  if (service === "tinycloud.kv" && isVaultPath(rawPath)) {
    if (isSecretsSpace(effectiveSpace) && parseVaultSecretPath(rawPath).isVaultSecrets) {
      throw prefixedVaultSecretsError(rawPath, effectivePrefix, actions);
    }
    throw prefixedVaultPathError(rawPath, effectivePrefix, effectiveSpace, actions);
  }
  if (service === VAULT_PERMISSION_SERVICE) {
    const clean = rawPath.replace(/^\/+/, "");
    if (isSecretsSpace(effectiveSpace) && (clean === "secrets" || clean.startsWith("secrets/"))) {
      throw prefixedVaultSecretsError(`vault/${clean}`, effectivePrefix, actions);
    }
  }
}

function assertNoPrefixedVaultSecretEntries(manifest: Record<string, unknown>): void {
  if (!Array.isArray(manifest.permissions)) return;
  const manifestPrefix = manifestPrefixOption(manifest);
  const fallbackPrefix = typeof manifest.app_id === "string" && manifest.app_id.length > 0
    ? manifest.app_id
    : typeof manifest.id === "string"
      ? manifest.id
      : "";
  const effectivePrefix = manifestPrefix !== undefined ? manifestPrefix : fallbackPrefix;
  const manifestSpace = typeof manifest.space === "string" ? manifest.space : "applications";
  for (const raw of manifest.permissions) {
    if (raw === null || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const service = normalizeService(String(entry.service ?? ""));
    const space = typeof entry.space === "string" ? entry.space : manifestSpace;
    const path = String(entry.path ?? "");
    const actions = Array.isArray(entry.actions) ? entry.actions.map(String) : undefined;
    assertVaultEntryPathAllowed(service, path, effectivePrefix, entry.skipPrefix === true, space, actions);
  }
}

/** An app manifest's permissions, each as it will be requested (see `appManifestEntry`). */
function appManifestEntries(manifest: Record<string, unknown>): PermissionEntry[] {
  return ((manifest.permissions as unknown[]) ?? [])
    .filter((entry): entry is Record<string, unknown> => entry !== null && typeof entry === "object")
    .flatMap((entry) => appManifestEntry(entry, manifest));
}

/**
 * The path an app-manifest permission is requested at: `<prefix>/<path>` (where `prefix` defaults to `app_id`, and
 * `""` leaves paths unprefixed, matching sdk-core `resolveManifest` / `applyPrefix`), unless `skipPrefix` or an
 * encryption entry (a network, never a path under the app). Explicit `vault/...` entries for `tinycloud.kv` (and
 * un-skipped `secrets/...` entries on `tinycloud.vault` in `secrets` space) that would be prefixed, as well as any
 * leading `vault/...` path on `tinycloud.vault`, are refused before the owner is asked. `tinycloud manifest resolve`
 * uses this same function, so what it prints is what the sign-in asks for.
 */
export function appManifestPath(
  entry: { service: string; path?: string; skipPrefix?: boolean; space?: string; actions?: readonly string[] },
  appId: string,
  prefix?: string,
  manifestSpace?: string,
): string {
  const service = normalizeService(entry.service);
  const skip = entry.skipPrefix === true || service === ENCRYPTION_PERMISSION_SERVICE;
  if (prefix !== undefined && typeof prefix !== "string") {
    throw new CLIError("INVALID_MANIFEST", "Manifest prefix must be a string.", ExitCode.USAGE_ERROR);
  }
  if (!skip && prefix === undefined && appId === "") {
    // applyPrefix leaves a path unprefixed under an empty prefix, which would ask for it outside the app's folder.
    throw new CLIError("INVALID_MANIFEST", "Manifest app_id must not be empty.", ExitCode.USAGE_ERROR);
  }
  const effectivePrefix = prefix !== undefined ? prefix : appId;
  const rawPath = entry.path ?? "";
  const effectiveSpace = typeof entry.space === "string" ? entry.space : manifestSpace;
  assertVaultEntryPathAllowed(service, rawPath, effectivePrefix, skip, effectiveSpace, entry.actions);
  return applyPrefix(effectivePrefix, rawPath, skip);
}

/**
 * One app-manifest permission as it will be requested. Paths get the manifest prefix (`manifest.prefix ?? app_id`, or
 * unprefixed when `prefix` is `""`) unless `skipPrefix`. An encryption entry names a network, not a path in a space,
 * so the prefix never applies (as in sdk-core resolveManifest), and its network is its own `space`, else the
 * manifest's. `tinycloud.vault` entries expand to canonical `tinycloud.kv` permissions after prefixing. The device
 * check and the login resolve the same entry.
 */
function expandVaultPermissionEntry(
  resolvedPath: string,
  rawActions: string[],
  caveats: unknown,
): PermissionEntry[] {
  try {
    return expandPermissionEntry({
      service: VAULT_PERMISSION_SERVICE,
      path: resolvedPath,
      actions: rawActions,
      skipPrefix: true,
      ...(Array.isArray(caveats) ? { caveats: caveats as PermissionEntry["caveats"] } : {}),
    }).map(({ skipPrefix: _skipPrefix, ...item }) => item);
  } catch (error) {
    if (!(error instanceof ManifestValidationError)) throw error;
    throw new CLIError("INVALID_MANIFEST", error.message, ExitCode.USAGE_ERROR);
  }
}

function appManifestEntry(entry: Record<string, unknown>, manifest: Record<string, unknown>): PermissionEntry[] {
  const service = normalizeService(String(entry.service ?? ""));
  const path = String(entry.path ?? "");
  const rawActions = Array.isArray(entry.actions) ? entry.actions.map(String) : [];
  const actions = expandActionShortNames(service, rawActions);
  // A raw encryption network URN is owner-scoped, not a path in the
  // manifest's space (sdk-core resolveManifest keeps it the same way).
  if (isRawEncryptionPermission({ service, path })) {
    return [{ service, space: ENCRYPTION_MANIFEST_SPACE, ...validateRawEncryptionEntry(path, actions) }];
  }
  const encryption = service === ENCRYPTION_PERMISSION_SERVICE;
  const ownSpace = encryption && typeof entry.space === "string" ? entry.space : undefined;
  const manifestPrefix = manifestPrefixOption(manifest);
  const manifestSpace = typeof manifest.space === "string" ? manifest.space : "applications";
  const targetSpace = ownSpace ?? manifestSpace;
  const resolvedPath = appManifestPath(
    {
      service,
      path,
      skipPrefix: entry.skipPrefix === true,
      actions,
    },
    manifest.app_id as string,
    manifestPrefix,
    targetSpace,
  );
  if (service === VAULT_PERMISSION_SERVICE) {
    return expandVaultPermissionEntry(resolvedPath, rawActions, entry.caveats)
      .map((item) => ({ ...item, space: targetSpace }));
  }
  return [{
    service,
    space: targetSpace,
    path: resolvedPath,
    actions,
    ...(Array.isArray(entry.caveats) ? { caveats: entry.caveats as PermissionEntry["caveats"] } : {}),
  }];
}

/**
 * Resolve one app-manifest permission for `tinycloud manifest resolve` preview, applying the same raw-encryption
 * validation, non-URN encryption checks, `vault/` prefix guards, and `tinycloud.vault` -> `tinycloud.kv` expansion used
 * at sign-in time.
 */
export function resolveAppPermissionForPreview(
  entry: { service: string; path?: string; skipPrefix?: boolean; space?: string; actions?: readonly string[]; caveats?: readonly unknown[] },
  appId: string,
  prefix: string | undefined,
  manifestSpace: string,
): Array<{ service: string; path: string; actions: readonly string[] }> {
  const service = normalizeService(entry.service);
  const rawPath = entry.path ?? "";
  const rawActions = Array.isArray(entry.actions) ? entry.actions.map(String) : [];
  if (isRawEncryptionPermission({ service, path: rawPath })) {
    const checked = validateRawEncryptionEntry(rawPath, rawActions);
    return [{ service, path: checked.path, actions: checked.actions }];
  }
  const ownSpace = service === ENCRYPTION_PERMISSION_SERVICE && typeof entry.space === "string" ? entry.space : undefined;
  const targetSpace = ownSpace ?? manifestSpace;
  if (service === ENCRYPTION_PERMISSION_SERVICE) {
    const actions = expandActionShortNames(service, rawActions);
    const candidate = {
      service,
      space: targetSpace,
      path: rawPath,
      actions,
      ...(Array.isArray(entry.caveats) ? { caveats: entry.caveats as PermissionEntry["caveats"] } : {}),
    };
    if (isSharePublishingPrefixDecrypt(candidate) || isDeviceDefaultDecrypt(candidate)) {
      return [{ service, path: rawPath, actions }];
    }
    rejectInvalidNonUrnEncryptionEntry(rawPath, rawActions);
  }
  const resolvedPath = appManifestPath(
    {
      service,
      path: rawPath,
      ...(entry.skipPrefix === undefined ? {} : { skipPrefix: entry.skipPrefix }),
      actions: rawActions,
    },
    appId,
    prefix,
    targetSpace,
  );
  if (service === VAULT_PERMISSION_SERVICE) {
    return expandVaultPermissionEntry(resolvedPath, rawActions, entry.caveats)
      .map((item) => ({ service: item.service, path: item.path, actions: item.actions }));
  }
  return [{ service, path: resolvedPath, actions: expandActionShortNames(service, rawActions) }];
}

const ENCRYPT_PUBLIC_KEY_HINT = ` Encryption uses the public key without a permission grant; remove "encrypt" from actions (use "${ENCRYPTION_PERMISSION_SERVICE}/decrypt" for decryption).`;

function hasEncryptAction(actions: readonly string[]): boolean {
  return actions.some((action) => action === `${ENCRYPTION_PERMISSION_SERVICE}/encrypt` || action === "encrypt");
}

function rejectInvalidNonUrnEncryptionEntry(path: string, actions: readonly string[]): never {
  const expanded = expandActionShortNames(ENCRYPTION_PERMISSION_SERVICE, actions);
  const encryptHint = hasEncryptAction(expanded) ? ENCRYPT_PUBLIC_KEY_HINT : "";
  const invalidAction = expanded.find((action) =>
    action !== `${ENCRYPTION_PERMISSION_SERVICE}/decrypt` &&
    action !== `${ENCRYPTION_PERMISSION_SERVICE}/network.create` &&
    action !== `${ENCRYPTION_PERMISSION_SERVICE}/network.revoke`,
  );
  if (invalidAction !== undefined) {
    throw new CLIError(
      "INVALID_MANIFEST",
      `Manifest encryption entry ${JSON.stringify(path)} is not allowed: unknown encryption action ${JSON.stringify(invalidAction)} and path must be a valid encryption network URN ("urn:tinycloud:encryption:<ownerDid>:<networkName>").${encryptHint}`,
      ExitCode.USAGE_ERROR,
    );
  }
  throw new CLIError(
    "INVALID_MANIFEST",
    `Manifest encryption entry ${JSON.stringify(path)} must be a valid encryption network URN ("urn:tinycloud:encryption:<ownerDid>:<networkName>").`,
    ExitCode.USAGE_ERROR,
  );
}

/**
 * Validate a raw encryption URN or exact secret/biometrics key resource and its actions upfront so CLI rejects invalid
 * actions (such as "tinycloud.encryption/encrypt") before opening OpenKey. Bare network URNs and `/share/` prefixes
 * delegate to `@tinycloud/sdk-core` `expandPermissionEntry`, exact 32-hex `/share/<id>` entries require the `:default`
 * network and `decrypt` only, and manifest secret/biometrics entries delegate to `expandPermissionEntry`. When
 * `allowNamedKeyPaths` is enabled (for `--cap`, `--permission`, and `auth grant`), non-secret/non-biometrics named keys
 * and prefixes are validated against `parseEncryptionResource` and `DELEGABLE_KEY_ABILITIES`.
 */
export function validateRawEncryptionEntry(
  path: string,
  actions: string[],
  options: { allowNamedKeyPaths?: boolean } = {},
): { path: string; actions: string[] } {
  const expanded = expandActionShortNames(ENCRYPTION_PERMISSION_SERVICE, actions);
  const slash = path.indexOf("/");
  const networkPart = slash === -1 ? path : path.slice(0, slash);
  const rest = slash === -1 ? "" : path.slice(slash);
  if (rest === "" || rest === "/share/") {
    if (expanded.length === 0) {
      const allowed = rest === "/share/"
        ? `"${ENCRYPTION_PERMISSION_SERVICE}/decrypt"`
        : `"${ENCRYPTION_PERMISSION_SERVICE}/decrypt", "${ENCRYPTION_PERMISSION_SERVICE}/network.create", or "${ENCRYPTION_PERMISSION_SERVICE}/network.revoke"`;
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} must include at least one allowed action (${allowed}).`,
        ExitCode.USAGE_ERROR,
      );
    }
    try {
      const [entry] = expandPermissionEntry({
        service: ENCRYPTION_PERMISSION_SERVICE,
        path,
        actions: expanded,
        skipPrefix: true,
      });
      return { path: entry!.path, actions: entry!.actions };
    } catch (error) {
      if (!(error instanceof ManifestValidationError)) throw error;
      const hint = hasEncryptAction(expanded) ? ENCRYPT_PUBLIC_KEY_HINT : "";
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} is not allowed: ${error.message}.${hint}`,
        ExitCode.USAGE_ERROR,
      );
    }
  }
  if (/^\/share\/[0-9a-f]{32}$/.test(rest)) {
    if (expanded.length === 0) {
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} must include "${ENCRYPTION_PERMISSION_SERVICE}/decrypt".`,
        ExitCode.USAGE_ERROR,
      );
    }
    const invalid = expanded.filter((action) => action !== `${ENCRYPTION_PERMISSION_SERVICE}/decrypt`);
    if (invalid.length > 0) {
      const hint = hasEncryptAction(invalid) ? ENCRYPT_PUBLIC_KEY_HINT : "";
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} does not allow action ${JSON.stringify(invalid[0])}: share encryption entries only support "${ENCRYPTION_PERMISSION_SERVICE}/decrypt".${hint}`,
        ExitCode.USAGE_ERROR,
      );
    }
    let parsedNetwork: ReturnType<typeof parseNetworkId> | null = null;
    try {
      parsedNetwork = parseNetworkId(networkPart);
    } catch {
      parsedNetwork = null;
    }
    if (!parsedNetwork || parsedNetwork.name !== "default") {
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} must be a valid default encryption network URN ("urn:tinycloud:encryption:<ownerDid>:default/share/<shareId>").`,
        ExitCode.USAGE_ERROR,
      );
    }
    return { path, actions: [...new Set(expanded)] };
  }
  if (
    options.allowNamedKeyPaths === true &&
    !isSecretsKeyResource(path) &&
    !isBiometricsKeyResource(path) &&
    !/^\/share(?:\/|$)/.test(rest)
  ) {
    try {
      parseEncryptionResource(path);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} is not allowed: ${detail}.`,
        ExitCode.USAGE_ERROR,
      );
    }
    if (expanded.length === 0) {
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} must include at least one allowed key action.`,
        ExitCode.USAGE_ERROR,
      );
    }
    const invalid = expanded.filter((action) => !DELEGABLE_KEY_ABILITIES.includes(action));
    if (invalid.length > 0) {
      const hint = hasEncryptAction(invalid) ? ENCRYPT_PUBLIC_KEY_HINT : "";
      throw new CLIError(
        "INVALID_MANIFEST",
        `Manifest encryption entry ${JSON.stringify(path)} does not allow action ${JSON.stringify(invalid[0])}: named key entries only support ${DELEGABLE_KEY_ABILITIES.join(", ")}.${hint}`,
        ExitCode.USAGE_ERROR,
      );
    }
    return { path, actions: [...new Set(expanded)] };
  }
  try {
    const [entry] = expandPermissionEntry({ service: ENCRYPTION_PERMISSION_SERVICE, path, actions: expanded, skipPrefix: true });
    return { path: entry!.path, actions: entry!.actions };
  } catch (error) {
    if (!(error instanceof ManifestValidationError)) throw error;
    const hint = hasEncryptAction(expanded) ? ENCRYPT_PUBLIC_KEY_HINT : "";
    throw new CLIError("INVALID_MANIFEST", `Manifest encryption entry ${JSON.stringify(path)} is not allowed: ${error.message}.${hint}`, ExitCode.USAGE_ERROR);
  }
}

async function secretPermissionsFromAppManifest(
  manifest: Record<string, unknown>,
  profile: string,
  requestedOwner: string | undefined,
): Promise<PermissionEntry[]> {
  if (manifest.secrets === undefined) {
    return [];
  }

  const resolved = resolveManifest({
    app_id: String(manifest.app_id),
    name: typeof manifest.name === "string" ? manifest.name : String(manifest.app_id),
    defaults: false,
    prefix: "",
    secrets: manifest.secrets as Parameters<typeof resolveManifest>[0]["secrets"],
  });
  const permissions = resolved.resources.filter((resource) =>
    resource.service === "tinycloud.kv" &&
    resource.space === "secrets" &&
    resource.path.startsWith("vault/secrets/")
  );

  // Each readable secret gets its own key's decrypt. Until the per-secret flip the block also keeps the network
  // decrypt, so secrets not yet migrated stay readable; the first CLI release after the flip gate drops it.
  const reads = permissions.filter((permission) => permission.actions.includes("tinycloud.kv/get"));
  if (reads.length > 0) {
    const network = await defaultSecretsNetworkId(profile, requestedOwner);
    const keys = reads.flatMap((permission) => secretKeyResourceForVaultPath(network, permission.path) ?? []);
    for (const path of [network, ...new Set(keys)]) {
      permissions.push({
        service: ENCRYPTION_PERMISSION_SERVICE,
        space: ENCRYPTION_MANIFEST_SPACE,
        path,
        actions: ["tinycloud.encryption/decrypt"],
      });
    }
  }

  return permissions;
}

/**
 * The owner's default secrets network, for the owner `resolveSecretsOwner`
 * picks: a local key's own account, the recorded owner, a delegate session's
 * space owner, a pkh principal, then `--owner`. A key-only profile's `did` is
 * its session did:key, which owns no secrets network.
 */
async function defaultSecretsNetworkId(profileName: string, requestedOwner: string | undefined): Promise<string> {
  return `urn:tinycloud:encryption:${await defaultSecretsOwner(profileName, requestedOwner)}:default`;
}

/** The secrets owner {@link defaultSecretsNetworkId} names the network of. */
async function defaultSecretsOwner(profileName: string, requestedOwner: string | undefined): Promise<string> {
  const profile = await ProfileManager.getProfile(profileName);
  const requested = requestedOwner === undefined ? undefined : canonicalOwnerDid(requestedOwner.split("#")[0]!);
  const resolution = resolveSecretsOwner({
    local: isLocalOwnerProfile(profile),
    posture: resolveProfilePosture(profile),
    ...(profile.ownerDid === undefined ? {} : { ownerDid: profile.ownerDid.split("#")[0] }),
    ...(profile.did === undefined ? {} : { principalDid: profile.did.split("#")[0] }),
    ...(profile.spaceId === undefined ? {} : { space: profile.spaceId }),
  }, requested);
  if (!resolution.ok) {
    throw resolution.code === "OWNER_MISMATCH"
      ? new CLIError(
        "OWNER_MISMATCH",
        `--owner does not match the secrets owner of profile "${profileName}". ${resolution.message}`,
        ExitCode.USAGE_ERROR,
      )
      : new CLIError(
        "OWNER_DID_UNKNOWN",
        `Cannot determine the secrets owner for profile "${profileName}". Pass --owner did:pkh:eip155:CHAIN:ADDRESS with --manifest.`,
        ExitCode.AUTH_REQUIRED,
      );
  }
  return resolution.owner;
}

/** Whether a manifest `secrets` block reads at least one secret, by the SDK's own resolution of the block. */
function manifestReadsSecrets(manifest: Record<string, unknown>): boolean {
  if (manifest.secrets === undefined) return false;
  const id = String(manifest.id ?? manifest.app_id);
  return resolveManifest({
    app_id: id,
    name: typeof manifest.name === "string" ? manifest.name : id,
    defaults: false,
    prefix: "",
    secrets: manifest.secrets as Parameters<typeof resolveManifest>[0]["secrets"],
  }).resources.some((resource) =>
    resource.service === "tinycloud.kv" &&
    resource.path.startsWith("vault/secrets/") &&
    resource.actions.includes("tinycloud.kv/get"));
}

export function diffPermissions(
  requested: PermissionEntry[],
  granted: PermissionEntry[],
): PermissionEntry[] {
  return isCapabilitySubset(requested, granted).missing;
}

export async function resolvePermissionSpaces(
  entries: PermissionEntry[],
  profile: string,
  options: { allowLogicalSpaces?: boolean; ownerDid?: string; device?: boolean } = {},
): Promise<PermissionEntry[]> {
  const profileConfig = await ProfileManager.getProfile(profile);
  // First login (and delegates) may not know the owner's address yet. Keep
  // logical space names; the approving owner binds them to their own space.
  const allowLogicalSpaces = options.allowLogicalSpaces === true ||
    resolveProfilePosture(profileConfig) === "delegate-session";
  const resolved: PermissionEntry[] = [];
  for (const entry of entries) {
    const service = normalizeService(entry.service);
    const actions = expandActionShortNames(service, entry.actions);
    // Raw encryption network entries keep the `encryption` pseudo-space; an
    // owner space prefix would make the node refuse the decrypt grant.
    if (isRawEncryptionPermission({ service, path: entry.path })) {
      // A network URN is never prefixed; send OpenKey the contract shape and validate actions/URN upfront.
      const { skipPrefix: _skipPrefix, ...raw } = entry;
      const checked = validateRawEncryptionEntry(entry.path, actions, { allowNamedKeyPaths: true });
      resolved.push({ ...raw, service, space: ENCRYPTION_MANIFEST_SPACE, ...checked });
      continue;
    }
    // The built-in Share manifest's default/share/ decrypt is a raw encryption prefix,
    // the shape every raw encryption entry has. Without a known owner the login is refused: a profile without
    // this entry cannot publish email shares.
    if (isSharePublishingPrefixDecrypt({ ...entry, service, actions })) {
      resolved.push({ service, space: ENCRYPTION_MANIFEST_SPACE, path: `${await defaultSecretsNetworkId(profile, options.ownerDid)}/share/`, actions });
      continue;
    }
    if (isDeviceDefaultDecrypt({ ...entry, service, actions })) {
      // OpenKey's device flow takes this entry as written and signs the approving owner's own network.
      if (options.device) {
        resolved.push({ service, space: "default", path: "", actions });
        continue;
      }
      resolved.push({ service, space: ENCRYPTION_MANIFEST_SPACE, path: await defaultSecretsNetworkId(profile, options.ownerDid), actions });
      continue;
    }
    if (service === ENCRYPTION_PERMISSION_SERVICE) {
      rejectInvalidNonUrnEncryptionEntry(entry.path, actions);
    }
    let space: string;
    try {
      space = await resolveSpaceUri(entry.space, profile) ?? entry.space;
    } catch (error) {
      if (
        !allowLogicalSpaces ||
        entry.space.startsWith("tinycloud:") ||
        !(error instanceof CLIError) ||
        error.code !== "ADDRESS_UNKNOWN"
      ) {
        throw error;
      }
      // A new delegate does not know the owner's address yet. Keep the logical
      // space name in the request; the granting owner resolves it below.
      space = entry.space;
    }
    resolved.push({
      ...entry,
      service,
      space,
      actions,
    });
  }
  return resolved;
}

async function loadManifestText(source: string): Promise<string> {
  if (source === SHARE_PUBLISHING_MANIFEST_REF) {
    return JSON.stringify(SHARE_PUBLISHING_MANIFEST);
  }
  if (source.startsWith("base64:")) {
    return Buffer.from(source.slice("base64:".length), "base64").toString("utf8");
  }
  if (await fileExists(source)) {
    return readFile(source, "utf8");
  }
  try {
    const decoded = Buffer.from(source, "base64").toString("utf8");
    JSON.parse(decoded);
    return decoded;
  } catch {
    return readFile(source, "utf8");
  }
}

function normalizeService(service: string): string {
  if (!service) {
    throw new CLIError("INVALID_CAP", "Capability service is required.", ExitCode.USAGE_ERROR);
  }
  return service.startsWith("tinycloud.") ? service : `tinycloud.${service}`;
}

function splitSpaceAndPath(input: string): { space: string; path: string } {
  if (input.startsWith("tinycloud:")) {
    const parts = input.split(":");
    if (parts.length < 7) {
      throw new CLIError(
        "INVALID_CAP",
        `Full tinycloud space specs must include a path after the space URI.`,
        ExitCode.USAGE_ERROR,
      );
    }
    return {
      space: parts.slice(0, 6).join(":"),
      path: parts.slice(6).join(":"),
    };
  }

  const colon = input.indexOf(":");
  if (colon <= 0) {
    throw new CLIError(
      "INVALID_CAP",
      `Capability must include both space and path.`,
      ExitCode.USAGE_ERROR,
    );
  }
  return {
    space: input.slice(0, colon),
    path: input.slice(colon + 1),
  };
}
